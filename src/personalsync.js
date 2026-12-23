// 개인 동기화는 본인의 OneDrive를 사용한다. 이전 로컬 기준점은 OneDrive에 섞지 않는다.
import { cardTitle, savedConsults } from '../gmconsultcards.js';
import { BOOK_VERSION, normalizeBook } from '../mailtrack/model.js';
import { createChunks, fingerprint } from './personalchunks.js';
import { MAIL_KINDS, mailTemplateProblem } from './gmmail.js';

export const CHECKPOINT = 'personalSyncState';
export const CLOUD_CHECKPOINT = 'personalCloudState';
export const DELETED_CARDS = 'personalDeletedCards';
export const SYNC_ON = 'personalOneDriveOn';
export const SYNC_FLAGS = [SYNC_ON,'personalSyncOn','personalCloudOn'];
// 예전 로컬 전용 동의만으로 개인 자료를 OneDrive에 올리지 않는다.
export function oneDriveEnabled(data) {
  return Object.hasOwn(data,SYNC_ON) ? data[SYNC_ON] === true :
    data.personalSyncOn === true && data.personalCloudOn === true;
}
const DATA_KEYS = ['myName','mailtrackBook','gongmunDraft','gongmunMail','gongmunMailTemplates'];
export const LOCAL_KEYS = [...DATA_KEYS,CHECKPOINT];
const changed = () => Object.assign(new Error('동기화 중 변경이 있어 잠시 뒤 다시 시도합니다.'), {code:'BUSY'});
const damaged = () => new Error('개인 동기화 항목이 손상되었습니다. 원본을 확인하세요.');
const split = key => [key.slice(0,4),key.slice(5)];
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const list = v => Array.isArray(v) ? v : [];
const mailItems = book => book?.v >= BOOK_VERSION ? list(book.items) : normalizeBook(book).items;

// 카드 관리에서 직접 지운 ID만 전파한다. 빈 초안이나 목록에서 빠진 카드로 삭제를 추정하지 않는다.
function deletedIds(ids = []) {
  if (!Array.isArray(ids) || ids.some(id=>typeof id !== 'string' || !/^consult(?::[\w-]+)?$/.test(id))) throw damaged();
  return new Set(ids);
}

function cardRecords(local) {
  const result = new Map();
  const cards = savedConsults(local.gongmunDraft || {});
  for (const work of cards) {
    const key = work.card.id;
    result.set('card:' + key, {work, slot:local.gongmunMail?.[key] ?? null});
  }
  return result;
}

// 초안과 IndexedDB는 따로 저장한다. 구버전에는 초안에만 판 번호가 있고, v2부터 두 곳에 같은 번호를 쓴다.
const stamped = work => String(work.fileRevision).startsWith('v2:');
export function consultFilesMatch(work, bundle) {
  if (!bundle?.files?.length) return !work.hasFiles;
  if (work.hasFiles === false) return false;
  if (bundle.fileRevision != null) return bundle.fileRevision === work.fileRevision;
  return !stamped(work);
}

function addMailRecords(result, local) {
  for (const it of mailItems(local.mailtrackBook)) {
    if (!it?.id || typeof it.id !== 'string' || result.has('mail:' + it.id)) throw damaged();
    // downloads의 숫자는 해당 프로필에서만 의미가 있고 완료 시 실파일 삭제에 쓰인다.
    const { downloads, ...item } = it;
    result.set('mail:' + it.id, item);
  }
}

async function identify(local, remote) {
  const name = local.myName?.trim();
  if (!name) throw new Error('설정 › 일반에서 내 이름을 먼저 확인하세요.');
  const owner = await fingerprint(name);
  if (remote.owner && remote.owner !== owner) throw new Error('저장된 사용자 이름과 설정 › 일반의 내 이름이 다릅니다.');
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

// 공통 메일 틀은 카드가 없어도 이어 쓴다. 목록 안에 원문을 두어 구버전도 보존하며,
// 기본값으로 되돌린 것은 null로 남겨 다른 PC의 옛 틀이 다시 살아나지 않게 한다.
async function syncTemplates(local, remote, before, direction, skip, publishOnly) {
  const values = {...remote.mailTemplates}, base = {...before.templates};
  const result = {values,base,patch:{},pushed:0,pulled:0,conflicts:[]};
  if (skip) return result;
  if (remote.mailTemplates != null && (typeof remote.mailTemplates !== 'object' || Array.isArray(remote.mailTemplates))) throw damaged();
  const mine = local.gongmunMailTemplates || {};
  let incoming;
  for (const kind of MAIL_KINDS) {
    const old = base[kind], hasLocal = Object.hasOwn(mine,kind), hasRemote = Object.hasOwn(values,kind);
    if (!hasLocal && !hasRemote && !old) continue;
    if (old && !hasRemote) throw damaged();
    const clean = value => {
      if (value === null) return null;
      if (mailTemplateProblem(kind,value)) throw damaged();
      // 기본 본문에서 회신 기한만 뺀 표시(gmmailbox.js omitReplyBy)도 함께 넘겨야 받는 쪽이 새 기본 본문으로 되돌리지 않는다.
      return {subject:value.subject,body:value.body,...(value.omitReplyBy ? {omitReplyBy:true} : {})};
    };
    const value = clean(mine[kind] ?? null), other = hasRemote ? clean(values[kind]) : null;
    const here = await fingerprint(value), there = hasRemote ? await fingerprint(other) : null;
    if (here === there) { base[kind] = {tag:here}; continue; }
    const key = 'template:'+kind;
    const choice = !hasLocal && !old ? 'remote' : direction(key,old,here,there);
    if (choice === 'local') {
      values[kind] = value;
      base[kind] = {tag:here};
      result.pushed++;
    } else if (choice === 'remote') {
      // 수신할 템플릿과 그 기준점은 패널이 함께 바꾼다.
      if (publishOnly) continue;
      incoming ||= {...mine};
      if (other === null) delete incoming[kind];
      else incoming[kind] = other;
      base[kind] = {tag:there};
      result.pulled++;
    } else {
      result.conflicts.push({key,here,there,title:(kind === 'consult' ? '자문' : kind)+' 메일 템플릿'});
    }
  }
  if (incoming) result.patch.gongmunMailTemplates = incoming;
  return result;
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
  if (!incoming.size) return patch;
  let mails;
  const cards = new Map(savedConsults(local.gongmunDraft || {}).map(x=>[x.card.id,x]));
  for (const [key,value] of incoming) {
    const [kind,id] = split(key);
    if (kind === 'card') {
      if (value === null) {
        if (!cards.delete(id) && !Object.hasOwn(local.gongmunMail || {},id)) continue;
      } else cards.set(id,value.work);
      patch.gongmunMail ||= {...local.gongmunMail};
      if (value?.slot) patch.gongmunMail[id] = value.slot;
      else delete patch.gongmunMail[id];
    } else {
      mails ||= new Map(mailItems(local.mailtrackBook).map(x=>[x.id,x]));
      const known = mails.has(id);
      const downloads = mails.get(id)?.downloads;
      mails.set(id, downloads ? {...value,downloads} : value);
      patch.mailtrackBook ||= {...local.mailtrackBook, v:BOOK_VERSION};
      // 받은 항목의 조회 시작점이 이 프로필의 최근 조회보다 앞설 수 있다. PC마다 따로 조회하는 저장소에서 이미 추적하던 것은 그대로 이어 간다.
      if (!independent || !known) patch.mailtrackBook.syncedUntil = '';
    }
  }
  if (patch.mailtrackBook) patch.mailtrackBook.items = [...mails.values()];
  if (patch.gongmunMail) {
    const [consult,...consultOthers] = cards.values();
    patch.gongmunDraft = {...local.gongmunDraft,consult,consultOthers,by:'personalSync',syncStamp:Date.now()};
    if (!consult) delete patch.gongmunDraft.consult;
  }
  return patch;
}

// 원본에 남은 다운로드, 진행 중인 Outlook 조회, 다른 공문은 이 프로필의 것을 유지한다.
// 수신 파일부터 반영하고 두 장부와 기준점을 한 번에 쓴다. 실패 시 이미 쓴 보관함도 되돌린다.
async function apply({storage,files,local,guard,incoming,rows,chunks,checkpoint,stateKey,extra}) {
  const undo = [];
  try {
    for (const [key,value] of incoming) {
      const [kind,id] = split(key);
      const bundle = value === null ? null : await chunks.unpack(rows[key]);
      if (kind === 'card' && value && !consultFilesMatch(value.work,bundle)) throw damaged();
      const previous = await files.read(kind,id);
      if (value === null && previous == null) continue;
      await guard();
      await files.replace(kind,id,bundle,value);
      undo.push({kind,id,previous,key});
    }
    const patch = patchFor(local,incoming,stateKey === CLOUD_CHECKPOINT);
    await guard();
    await storage.set({...patch,...extra, [stateKey]:checkpoint});
  } catch (err) {
    const failed = [];
    for (const {kind,id,previous,key} of undo.reverse()) {
      try {
        // 다른 창이 이미 고친 파일을 예전 것으로 되돌리지 않는다.
        const data = await files.read(kind,id);
        if (incoming.get(key) === null) {
          if (data == null) await files.replace(kind,id,previous);
          continue;
        }
        const current = await chunks.pack(incoming.get(key),data);
        if (same(current.files,rows[key].files) && same(current.parts,rows[key].parts)) {
          await files.replace(kind,id,previous);
        }
      } catch { failed.push(kind); }
    }
    if (failed.length) throw new Error('파일 복구가 중단됐습니다. 원본 프로필을 보존하고 저장 공간을 확인하세요.');
    throw err;
  }
}

/** 같은 항목의 마지막으로 합의한 지문과 두 사본을 비교한다. OneDrive에서는 명시적인 카드 삭제를 먼저 반영한다.
 * merge(base,local,remote): 메일 기록이 양쪽에서 바뀌었을 때 묻지 않고 합친다. 합칠 때 견줄 마지막 기록도 기준점에 둔다.
 * fresh: 저장소가 비워졌으면(사용자가 폴더를 지움) 기준점을 버리고 처음부터 다시 올린다.
 * publishOnly: 서비스 워커가 이 PC에서 저장한 항목을 올린다. 수신·병합은 패널이 맡는다.
 * preferNewCards: 처음 보는 OneDrive 카드를 다른 자료보다 먼저 저장한다. 나머지는 패널이 이어서 맞춘다. */
export async function syncPersonal({storage, files, send, ready = ()=>true, full = false, resolve, restore = false, progress,
  stateKey = CHECKPOINT, fresh = false, merge, restoreCard, deleteCard, publishOnly = false, preferNewCards = false}) {
  if (!ready()) throw changed();
  const cloud = stateKey === CLOUD_CHECKPOINT;
  const single = deleteCard || restoreCard;
  if (single && (!cloud || typeof single.key !== 'string' || !/^card:consult(?::[\w-]+)?$/.test(single.key))) throw changed();
  const keys = [...DATA_KEYS,stateKey];
  if (cloud) keys.push(DELETED_CARDS);
  if (publishOnly) {
    if (!cloud || fresh || single || restore || resolve) throw changed();
    keys.push(...SYNC_FLAGS);
  }
  const local = await storage.get(keys);
  if (publishOnly && !oneDriveEnabled(local)) throw changed();
  const {rev,root,cleanupDue} = await send({op:'head'});
  const before = (!(fresh && !rev) && local[stateKey]) || {};
  const base = before.base || {};
  if (before.rev > rev || (before.root && before.rev === rev && before.root !== root)) {
    throw new Error('동기화 자료의 버전이 이전보다 오래되었습니다. 원본을 확인하세요.');
  }
  const chunks = createChunks(publishOnly ? msg=>{
    if (!ready()) throw changed();
    return send(msg);
  } : send,progress);
  const remote = await chunks.load(root);
  const identity = await identify(local,remote);
  const readMail = async row => {
    const data = await chunks.unpack(row);
    return files.project ? files.project('mail',data) : data;
  };
  const rows = {...remote.rows}, next = {...base};
  const entries = cardRecords(local), incoming = new Map(), merged = new Set();
  const receivedKeys = new Set(before.received || []);
  // 삭제한 카드의 사본은 새 카드 우선 수신·복원·워커 전송 대상에서 모두 뺀다.
  // 워커도 원격 목록과 기준점을 정리하고, 이 PC의 초안·메일 칸·파일 정리는 패널이 맡는다.
  const hereDeleted = deletedIds(cloud ? local[DELETED_CARDS] : undefined);
  const thereDeleted = deletedIds(cloud ? remote.deletedCards : undefined);
  const deletions = new Set([...hereDeleted,...thereDeleted,...deletedIds(cloud ? before.deletedCards : undefined)]);
  // 보관 목록에서 선택한 바로 그 판만 처리한다. 다른 PC가 이미 고쳤거나 여기서 복원한 카드는 삭제하지 않는다.
  if (single && !deletions.has(single.key.slice(5))) {
    const {key,tag} = single;
    if (!rows[key] || entries.has(key) || await fingerprint(rows[key]) !== tag) throw changed();
    if (deleteCard) {
      if (!base[key] || restoreCard || restore || fresh || resolve) throw changed();
      deletions.add(key.slice(5));
    }
  }
  const deletedCards = [...deletions].sort();
  const removed = [];
  let sentDeletes = 0;
  for (const id of deletedCards) {
    const key = 'card:'+id;
    const sendDelete = !thereDeleted.has(id) || Object.hasOwn(rows,key);
    // 초안을 지운 뒤 패널이 닫혀 IndexedDB에 원본만 남은 경우도 정리한다.
    const receiveDelete = !publishOnly && (!hereDeleted.has(id) || entries.has(key) ||
      Object.hasOwn(local.gongmunMail || {},id) || await files.read('card',id) != null);
    if (sendDelete) sentDeletes++;
    if (receiveDelete) incoming.set(key,null);
    if (sendDelete || receiveDelete) removed.push(id);
    entries.delete(key);
    delete rows[key];
    delete next[key];
    receivedKeys.delete(key);
  }
  const newKeys = cloud && preferNewCards && !publishOnly && !single && !restore && !resolve
    ? Object.keys(rows).filter(key=>key.startsWith('card:') && !entries.has(key) && !base[key]) : [];
  const cardsOnly = newKeys.length > 0;
  if (!cardsOnly) addMailRecords(entries,local);
  // 서로 다른 두 사본을 항목별로 비교한다. OneDrive는 혼자 쓰므로 마지막 동기화 뒤
  // 여기서 편집했으면 저장하고, 처음 연결했거나 여기서 그대로면 저장된 판을 받는다.
  function direction(key,old,here,there) {
    if (!there || old?.tag === there) return 'local';
    if (old?.tag === here) return 'remote';
    if (merge && key.startsWith('mail:')) return 'merge';
    if (cloud) return old ? 'local' : 'remote';
    // 예전 로컬 저장소에서만 양쪽 사본이 선택 당시와 같은지 확인한다.
    if (resolve?.key === key && resolve.here === here && resolve.there === there &&
        ['local','remote'].includes(resolve.choice)) return resolve.choice;
    return 'conflict';
  }
  // 새 카드만 주고받는 차례에는 공통 틀도 손대지 않는다 — 원격 사본과 기준점을 그대로 넘긴다.
  const templates = await syncTemplates(local,remote,before,direction,single || cardsOnly,publishOnly);
  const conflicts = [...templates.conflicts];
  const guard = async () => {
    const now = await storage.get(keys);
    // 새 카드만 주고받을 때도 본인·계정은 다시 확인하되 메일 자동 조회로 전송을 취소하지 않는다.
    if (cardsOnly && !same(await identify(now,remote),identity)) throw changed();
    if (!ready() || keys.some(k=>!(cardsOnly && k === 'mailtrackBook') && !same(now[k],local[k]))) throw changed();
  };
  const missingCards = [], receivedCards = [];
  const agreed = (kind,tag,meta,value) => ({tag,meta,...((merge || publishOnly) && kind === 'mail' ? {value} : {}),
    ...(cloud && kind === 'card' ? {title:cardTitle(value.work)} : {})});
  let pushed = templates.pushed + sentDeletes, skipped = 0, retry = false;
  async function receive(key,tag,value) {
    const [kind] = split(key);
    checkValue(key,value);
    if (cloud && kind === 'card') receivedCards.push({key,title:cardTitle(value.work)});
    incoming.set(key,value);
    next[key] = agreed(kind,tag,await fingerprint(value),value);
  }

  const targets = publishOnly ? entries.keys() : newKeys.length ? newKeys : [...entries.keys(), ...Object.keys(rows)];
  for (const key of new Set(targets)) {
    const [kind,id] = split(key);
    const value = entries.get(key), old = base[key], other = rows[key];
    if (!other && old) throw damaged();
    const there = other && await fingerprint(other);
    const selected = restoreCard?.key === key;
    let received;
    if (!value && old && !restore && !selected) {
      if (cloud && kind === 'card') {
        // 이 프로필에서 지운 뒤 다른 PC에서 작업을 이어간 카드만 다시 받는다.
        // 같은 판과 완료 건은 보존하고, 제목과 다시 받기 단추를 보여 준다.
        let title = old.tag === there && old.title;
        if (!title) {
          received = await chunks.metadata(other);
          checkValue(key,received);
          title = cardTitle(received.work);
          if (old.tag === there) next[key] = {...old,title};
        }
        if (single || old.tag === there || received.work.card.done) {
          missingCards.push({key,title,tag:there});
          skipped++;
          continue;
        }
      } else { skipped++; continue; }
    }
    if (single && !selected) continue;
    if (value) {
      const meta = await fingerprint(value);
      const sameLocal = old?.meta === meta;
      const unchanged = !full && sameLocal && old.tag === there;
      // 워커는 발행만 한다. 패널은 초안이 그대로여도 이 PC의 자문 자료·의견서가 남아 있는지 확인한다.
      if (unchanged && (publishOnly || kind !== 'card' || !value.work.hasFiles)) continue;
      if (other && old?.tag !== there) {
        // 워커는 수신·메일 병합을 하지 않는다. 다른 항목을 올려도 읽지 않은 판의 기준점을 보존한다.
        if (publishOnly && (kind !== 'card' || !old || sameLocal)) continue;
        // 첫 연결 또는 판 번호까지 같은 초안은 오래된 로컬 파일을 올리지 않고 저장된 카드와 원본을 함께 받는다.
        if (kind === 'card' && ((cloud && !old) || (sameLocal && stamped(value.work)))) {
          await receive(key,there,await chunks.metadata(other));
          continue;
        }
      }
      const bundle = await files.read(kind,id);
      if (kind === 'card' && !consultFilesMatch(value.work,bundle)) {
        // 초안 저장과 원본 파일 저장이 끝나는 순서는 일정하지 않다. 온전한 다른 카드는 먼저 보낸다.
        if (publishOnly) { retry = true; continue; }
        if (!there || old?.meta !== meta) throw new Error('초안과 일치하는 자문 원본 파일을 찾지 못해 동기화를 멈췄습니다.');
        // 이쪽에서 고친 내용이 없으면 원격의 같은 판 문항과 첨부를 함께 복원한다.
        await receive(key,there,old.tag === there ? value : await chunks.metadata(other));
        continue;
      }
      if (unchanged) continue;
      let packed = await chunks.pack(value,bundle);
      if (kind === 'mail' && !value.cleanedAt && other && old?.tag === there &&
          (!same(packed.files,other.files) || !same(packed.parts,other.parts))) {
        if (repairMail(value,bundle,await readMail(other))) {
          if (publishOnly) continue; // 복원할 파일이 있으면 패널에서 기록과 함께 반영한다.
          packed = await chunks.pack(value,bundle);
          incoming.set(key,value);
        }
      }
      const here = await fingerprint(packed);
      if (here === there) { next[key] = agreed(kind,here,meta,value); continue; }
      const choice = direction(key,old,here,there);
      if (choice === 'merge') {
        const both = merge(old?.value,value,await chunks.metadata(other));
        const theirs = await readMail(other), row = r => r.messageId + '\x01' + (r.attachmentId || '');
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
      if (choice === 'conflict') {
        const title = kind === 'card' ? value.work.draft.subject || '자문 '+value.work.card.no : value.subject;
        conflicts.push({key,here,there,title});
        continue;
      }
      if (choice === 'local') {
        rows[key] = packed;
        next[key] = agreed(kind,here,meta,value);
        pushed++;
        continue;
      }
    }
    if (!publishOnly) await receive(key,there,received ?? await chunks.metadata(other));
  }

  let head = {rev,root};
  const cleanup = cloud && cleanupDue && deletedCards.length;
  if (pushed || (!publishOnly && !cardsOnly && !single && root && (cleanup || identity.account && !remote.account))) {
    if (!ready()) throw changed();
    head = await chunks.commit(rev, {...remote,...identity,rows,
      ...(deletedCards.length ? {deletedCards} : {}),
      ...(Object.keys(templates.values).length ? {mailTemplates:templates.values} : {})},guard,sentDeletes > 0);
  } else if ((incoming.size || templates.pulled) && (await send({op:'head'})).rev !== rev) throw changed();

  const result = {rev:head.rev, pushed, pulled:incoming.size+templates.pulled, skipped, conflicts, missingCards, receivedCards};
  if (cloud) result.cardCount = Object.keys(rows).filter(key=>key.startsWith('card:')).length;
  if (removed.length) result.deletedCards = removed;
  if (newKeys.length) result.newCardsFirst = true;
  if (retry) result.retry = true;
  if (publishOnly && !pushed && !deletedCards.length) return result;
  for (const [key,value] of incoming) if (value && !base[key] && !merged.has(key)) receivedKeys.add(key);
  const checkpoint = {rev:head.rev, root:head.root, base:next, received:[...receivedKeys],
    ...(deletedCards.length ? {deletedCards} : {}),
    ...(Object.keys(templates.base).length ? {templates:templates.base} : {})};
  const extra = templates.patch;
  if (!publishOnly && deletedCards.length && !same(local[DELETED_CARDS],deletedCards)) extra[DELETED_CARDS] = deletedCards;
  if (incoming.size || Object.keys(extra).length || await fingerprint(before) !== await fingerprint(checkpoint)) {
    await apply({storage,files,local,guard,incoming,rows,chunks,checkpoint,stateKey,extra});
  }
  return result;
}
