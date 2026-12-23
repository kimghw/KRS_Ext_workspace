// 본인이 켠 프로필끼리만 공유한다 — 같은 PC는 로컬 저장소, PC 사이는 내 OneDrive(personalcloud.js).
// 저장소마다 기준점이 따로다. SharePoint의 과제별 요약과 별도다.
import { savedConsults } from '../gmconsultcards.js';
import { BOOK_VERSION, normalizeBook } from '../mailtrack/model.js';
import { createChunks, fingerprint } from './personalchunks.js';

export const CHECKPOINT = 'personalSyncState';
export const CLOUD_CHECKPOINT = 'personalCloudState';
const DATA_KEYS = ['myName','mailtrackBook','gongmunDraft','gongmunMail'];
export const LOCAL_KEYS = [...DATA_KEYS,CHECKPOINT];
const changed = () => Object.assign(new Error('동기화 중 변경이 있어 잠시 뒤 다시 시도합니다.'), {code:'BUSY'});
const damaged = () => new Error('개인 동기화 항목이 손상되었습니다. 원본을 확인하세요.');
const split = key => [key.slice(0,4),key.slice(5)];
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const list = v => Array.isArray(v) ? v : [];
const mailItems = book => book?.v >= BOOK_VERSION ? list(book.items) : normalizeBook(book).items;

function records(local) {
  const result = new Map();
  const cards = savedConsults(local.gongmunDraft || {});
  for (const work of cards) {
    const key = work.card.id;
    result.set('card:' + key, {work, slot:local.gongmunMail?.[key] ?? null});
  }
  for (const it of mailItems(local.mailtrackBook)) {
    if (!it?.id || typeof it.id !== 'string' || result.has('mail:' + it.id)) throw damaged();
    // downloads의 숫자는 해당 프로필에서만 의미가 있고 완료 시 실파일 삭제에 쓰인다.
    const { downloads, ...item } = it;
    result.set('mail:' + it.id, item);
  }
  return result;
}

async function identify(local, remote) {
  const name = local.myName?.trim();
  if (!name) throw new Error('설정 › 일반에서 내 이름을 먼저 확인하세요.');
  const owner = await fingerprint(name);
  if (remote.owner && remote.owner !== owner) throw new Error('개인 저장소와 이 프로필의 사용자 이름이 다릅니다.');
  const book = local.mailtrackBook;
  let account = remote.account;
  for (const mail of [book?.me, book?.settings?.userEmail]) {
    if (!mail?.trim()) continue;
    const hash = await fingerprint(mail.trim().toLowerCase());
    if (account && account !== hash) throw new Error('메일 계정이 다릅니다. 설정 › 연결에서 확인하세요.');
    account = hash;
  }
  return {owner,account};
}

function checkValue(key,value) {
  const [kind,id] = split(key);
  if (kind === 'card') {
    if (savedConsults({consult:value?.work})[0]?.card.id !== id || !value.work.card) throw damaged();
  } else if (value?.id !== id || 'downloads' in value) throw damaged();
}

// 장부가 그대로여도 IndexedDB만 비워질 수 있다. 완료 처리된 메일과 추적에서 뗀
// 메일을 제외하고, 같은 메일에 받은 본문·첨부에서 누락된 행을 원본으로 메운다.
function repairMail(item, bundle, previous) {
  const ids = new Set([item.id, ...['replies','followups','sentReplies'].flatMap(k=>list(item[k]).map(r=>r.id))]);
  const key = row => row.messageId + '\x01' + (row.attachmentId || '');
  let repaired = false;
  for (const store of ['bodies','files']) {
    const keys = new Set(bundle[store].map(key));
    for (const row of previous[store]) {
      if (!ids.has(row.messageId) || keys.has(key(row))) continue;
      bundle[store].push(row);
      repaired = true;
    }
    if (repaired) bundle[store].sort((a,b)=>key(a)<key(b)?-1:key(a)>key(b)?1:0);
  }
  return repaired;
}

function patchFor(local, incoming, independent) {
  const patch = {};
  const mails = new Map(mailItems(local.mailtrackBook).map(x=>[x.id,x]));
  const known = new Set(mails.keys());
  const cards = new Map(savedConsults(local.gongmunDraft || {}).map(x=>[x.card.id,x]));
  for (const [key,value] of incoming) {
    const [kind,id] = split(key);
    if (kind === 'card') {
      cards.set(id,value.work);
      patch.gongmunMail ||= {...local.gongmunMail};
      if (value.slot) patch.gongmunMail[id] = value.slot;
      else delete patch.gongmunMail[id];
    } else {
      const downloads = mails.get(id)?.downloads;
      mails.set(id, downloads ? {...value,downloads} : value);
      patch.mailtrackBook ||= {...local.mailtrackBook, v:BOOK_VERSION};
      // 받은 항목의 조회 시작점이 이 프로필의 최근 조회보다 앞설 수 있다. PC마다 따로 조회하는 저장소에서 이미 추적하던 것은 그대로 이어 간다.
      if (!independent || !known.has(id)) patch.mailtrackBook.syncedUntil = '';
    }
  }
  if (patch.mailtrackBook) patch.mailtrackBook.items = [...mails.values()];
  if (patch.gongmunMail) {
    const [consult,...consultOthers] = cards.values();
    patch.gongmunDraft = {...local.gongmunDraft,consult,consultOthers,by:'personalSync',syncStamp:Date.now()};
  }
  return patch;
}

// 원본에 남은 다운로드, 진행 중인 Outlook 조회, 다른 공문은 이 프로필의 것을 유지한다.
// 수신 파일부터 반영하고 두 장부와 기준점을 한 번에 쓴다. 실패 시 이미 쓴 보관함도 되돌린다.
async function apply({storage,files,local,guard,incoming,rows,chunks,checkpoint,stateKey}) {
  const undo = [];
  try {
    for (const key of incoming.keys()) {
      const [kind,id] = split(key);
      const bundle = await chunks.unpack(rows[key]);
      const previous = await files.read(kind,id);
      await guard();
      await files.replace(kind,id,bundle,incoming.get(key));
      undo.push({kind,id,previous,key});
    }
    const patch = patchFor(local,incoming,stateKey === CLOUD_CHECKPOINT);
    await guard();
    await storage.set({...patch, [stateKey]:checkpoint});
  } catch (err) {
    const failed = [];
    for (const {kind,id,previous,key} of undo.reverse()) {
      try {
        // 다른 창이 이미 고친 파일을 예전 것으로 되돌리지 않는다.
        const current = await chunks.pack(incoming.get(key),await files.read(kind,id));
        if (same(current.files,rows[key].files) && same(current.parts,rows[key].parts)) {
          await files.replace(kind,id,previous);
        }
      } catch { failed.push(kind); }
    }
    if (failed.length) throw new Error('파일 복구가 중단됐습니다. 원본 프로필을 보존하고 저장 공간을 확인하세요.');
    throw err;
  }
}

/** 같은 항목의 마지막으로 합의한 지문과 두 사본을 비교한다. 삭제는 다른 프로필로 전파하지 않는다.
 * merge(base,local,remote): 메일 기록이 양쪽에서 바뀌었을 때 묻지 않고 합친다. 합칠 때 견줄 마지막 기록도 기준점에 둔다.
 * fresh: 저장소가 비워졌으면(사용자가 폴더를 지움) 기준점을 버리고 처음부터 다시 올린다. */
export async function syncPersonal({storage, files, send, ready = ()=>true, full = false, resolve, restore = false, progress,
  stateKey = CHECKPOINT, fresh = false, merge}) {
  if (!ready()) throw changed();
  const keys = [...DATA_KEYS,stateKey];
  const local = await storage.get(keys);
  const guard = async () => {
    const now = await storage.get(keys);
    if (!ready() || keys.some(k=>!same(now[k],local[k]))) throw changed();
  };
  const {rev,root} = await send({op:'head'});
  const before = (!(fresh && !rev) && local[stateKey]) || {};
  const base = before.base || {};
  if (before.rev > rev || (before.root && before.rev === rev && before.root !== root)) {
    throw new Error('개인 저장소의 버전이 이전보다 오래되었습니다. 원본을 확인하세요.');
  }
  const chunks = createChunks(send,progress);
  const remote = await chunks.load(root);
  const identity = await identify(local,remote);
  const rows = {...remote.rows}, next = {...base};
  const entries = records(local), incoming = new Map(), conflicts = [], merged = new Set();
  const agreed = (kind,tag,meta,value) => ({tag,meta,...(merge && kind === 'mail' ? {value} : {})});
  let pushed = 0, skipped = 0;

  for (const key of new Set([...entries.keys(), ...Object.keys(rows)])) {
    const [kind,id] = split(key);
    const value = entries.get(key), old = base[key], other = rows[key];
    if (!value && old && !restore) { skipped++; continue; }
    if (!other && old) throw damaged();
    const there = other && await fingerprint(other);
    let here, packed;
    if (value) {
      const meta = await fingerprint(value);
      if (!full && old?.meta === meta && old.tag === there) continue;
      const bundle = await files.read(kind,id);
      if (kind === 'card' && value.work.hasFiles && !bundle?.files?.length) {
        if (there && old?.meta === meta && old.tag === there) {
          incoming.set(key,value);
          continue;
        }
        throw new Error('자문 원본 파일을 찾지 못해 동기화를 멈췄습니다.');
      }
      packed = await chunks.pack(value,bundle);
      if (kind === 'mail' && !value.cleanedAt && other && old?.tag === there &&
          (!same(packed.files,other.files) || !same(packed.parts,other.parts))) {
        if (repairMail(value,bundle,await chunks.unpack(other))) {
          packed = await chunks.pack(value,bundle);
          incoming.set(key,value);
        }
      }
      here = await fingerprint(packed);
      if (here === there) { next[key] = agreed(kind,here,meta,value); continue; }
      let upload = !other || old?.tag === there;
      if (!upload && old?.tag !== here && merge && kind === 'mail') {
        const both = merge(old?.value,value,await chunks.metadata(other));
        const theirs = await chunks.unpack(other), row = r => r.messageId + '\x01' + (r.attachmentId || '');
        for (const store of ['bodies','files']) {
          const mine = new Set(bundle[store].map(row));
          const all = [...bundle[store],...theirs[store].filter(r=>!mine.has(row(r)))];
          bundle[store] = both.cleanedAt ? [] : all.sort((a,b)=>row(a)<row(b)?-1:1);
        }
        rows[key] = await chunks.pack(both,bundle);
        const tag = await fingerprint(rows[key]);
        next[key] = agreed(kind,tag,await fingerprint(both),both);
        incoming.set(key,both);
        merged.add(key);
        if (tag !== there) pushed++;
        continue;
      }
      if (!upload && old?.tag !== here) {
        // 선택 창을 연 뒤 다시 바뀐 사본에는 앞선 결정을 적용하지 않는다.
        const match = resolve?.key === key && resolve.here === here && resolve.there === there;
        if (!match || !['local','remote'].includes(resolve.choice)) {
          const title = kind === 'card' ? value.work.draft.subject || '자문 '+value.work.card.no : value.subject;
          conflicts.push({key,here,there,title});
          continue;
        }
        upload = resolve.choice === 'local';
      }
      if (upload) {
        rows[key] = packed;
        next[key] = agreed(kind,here,meta,value);
        pushed++;
        continue;
      }
    }
    const received = await chunks.metadata(other);
    checkValue(key,received);
    incoming.set(key,received);
    next[key] = agreed(kind,there,await fingerprint(received),received);
  }

  let head = {rev,root};
  if (pushed || (root && identity.account && !remote.account)) {
    if (!ready()) throw changed();
    head = await chunks.commit(rev, {...remote,...identity,rows},guard);
  } else if (incoming.size && (await send({op:'head'})).rev !== rev) throw changed();

  const result = {rev:head.rev, pushed, pulled:incoming.size, skipped, conflicts};
  const received = new Set(before.received || []);
  for (const key of incoming.keys()) if (!base[key] && !merged.has(key)) received.add(key);
  const checkpoint = {rev:head.rev, root:head.root, base:next, received:[...received]};
  if (incoming.size || await fingerprint(before) !== await fingerprint(checkpoint)) {
    await apply({storage,files,local,guard,incoming,rows,chunks,checkpoint,stateKey});
  }
  return result;
}
