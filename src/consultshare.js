// 자문·메일 내역 공유 — 공문 탭의 자문 카드와 메일 탭의 회신 형편을 요약해 과제 공유 폴더에 자문마다 파일 하나(자문_<번호>_<꼬리>.json)로 두고, 그 자문의 메일이
// 모두 완료되면 그 파일을 지운다(2026-12-16 사용자 지정: "거기에 자문/메일 내역도 관리할 수 있도록 해줘, 정보를 동기화 r&d 연구내역도 공유되잖아" ·
// "나중에 종료하면 그때 이것도 같이 삭제 … 별도 파일에 관리하고 삭제 하는게 좋을거 같긴한데").
//
// 연차 파일(<n>차년도.json)에 넣지 않는 까닭: 그 파일은 모르는 칸을 양쪽에서 보존하며 합쳐 지운 내용이 되살아난다. 이 파일은 병합하지 않는다 — 만든 PC 만 쓰고 지우고,
// 다른 PC·동료는 읽기만 한다. 폴더에서 없어진 파일은 끝난 자문이라 받아 둔 사본을 버리고, 만든 PC 도 다시 올리지 않는다.
// kr_ext_rerp 와 rerp/prjdocsync.js 는 이름을 아는 파일(<n>차년도.json·예상비용.json)만 읽어 이 파일에 영향을 받지 않는다.
//
// 싣는 것: 자문 주제·기간·방식·문건 제목, 위원 성명·소속, 메일 제목·보낸 때, 위원별 상태와 받은 서류 수. 싣지 않는 것: 자문료, 메일 주소, 메일 본문, 첨부, 의견서 내용
// (과제 폴더는 참여연구원과 공유된다 — 같은 날 확인받음).
//
// 화면·설정·언제 돌릴지는 rndpanel.js 가 맡는다. 여기는 무엇을 올리고 지울지(planConsult — 순수)와 폴더를 맞추는 차례(runConsult — 저장소 store 를 주입받음).
// 기억은 chrome.storage.local.rndConsultShare = { v, mine: { [카드 id]: Mine }, trash: [{ prj, entry, name }], got: { [과제]: [{ name, stamp, doc }] }, at, error }.
//   Mine = { prj, project, entry(올린 폴더의 shareIndex 항목), name(올린 파일), hash(올린 내용), pending(이름만 정하고 아직 못 올림), mails(이어진 메일 id), ended, gone, doc }

import { consultReportTitle, consultSubject } from './gongmun.js';
import { addrsOf, sameAssignments } from './gmmail.js';
import { consultProgress } from '../mailtrack/status.js';
import { liveAssignments } from '../mailtrack/consult.js';
import { savedConsults } from '../gmconsultcards.js';
import { consultMethod } from './consultterms.js';

// 개인 동기화 수신 사본을 별도의 과제 공유 파일로 다시 발행하지 않는다.
// 과제 공유를 관리하는 곳은 카드를 만든 프로필이다.
export function projectSources(kept) {
  const received = new Set([...(kept?.personalSyncState?.received || []), ...(kept?.personalCloudState?.received || [])]);
  // 워커가 원격 삭제를 확인하고 패널이 로컬 초안을 정리하기 전에도 다시 공유하지 않는다.
  for (const id of arr(kept?.personalCloudState?.deletedCards)) received.add('card:' + id);
  return {
    works: savedConsults(kept?.gongmunDraft || {}).filter(w => !received.has('card:' + w.card.id)),
    items: arr(kept?.mailtrackBook?.items).filter(it => !received.has('mail:' + it?.id)),
  };
}

export const CONSULT_SHARE_KEY = 'rndConsultShare';
const FILE = /^자문_\d{1,4}_[0-9a-z]{4,12}\.json$/;
export const isConsultFile = (name) => FILE.test(String(name || ''));
const STATES = ['unsent', 'open', 'held', 'bounced', 'ready', 'failed', 'review', 'missing', 'done', 'excluded'];
export const STATE_TEXT = Object.freeze({
  unsent: '보내기 전', open: '기다림', held: '인증', bounced: '배달 실패', ready: '검사 전', failed: '검사 실패', review: '확인 필요', missing: '서류 부족', done: '완료', excluded: '제외',
});

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const arr = (x) => (Array.isArray(x) ? x : []);
/** 공유하는 글 — 한 줄로 줄이고, 제목 등에 섞인 메일 주소는 지운다. */
const text = (s, n = 200) => String(s ?? '').replace(/[^\s<>,;"'()]+@[^\s<>,;"'()]+/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const day = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '');
const count = (n) => (Number.isInteger(n) && n > 0 ? Math.min(n, 999) : 0);
const uniq = (list) => [...new Set(list.filter(Boolean))];

export function normalizeMemo(raw) {
  const o = obj(raw);
  return { v: 1, mine: { ...obj(o.mine) }, trash: arr(o.trash).filter((t) => t?.entry && isConsultFile(t.name)), got: { ...obj(o.got) }, at: Number(o.at) || 0, error: String(o.error || '') };
}

/** 파일의 내용 — 만들 때와 받을 때 모두 아는 칸만 남긴다(동료가 손댄 파일이 화면을 어지럽히지 않게). 자문 파일이 아니면 null. */
export function normalizeDoc(raw) {
  const o = obj(raw);
  if (o.v !== 1 || o.kind !== 'consult') return null;
  return {
    v: 1, kind: 'consult', title: text(o.title), from: day(o.from), to: day(o.to), method: text(o.method, 40),
    works: arr(o.works).slice(0, 60).map((w) => text(w)).filter(Boolean),
    experts: arr(o.experts).slice(0, 100).map((e) => ({
      name: text(e?.name, 40), org: text(e?.org, 80), state: STATES.includes(e?.state) ? e.state : 'open', received: count(e?.received), total: count(e?.total),
    })).filter((e) => e.name),
    mails: arr(o.mails).slice(0, 100).map((m) => ({ subject: text(m?.subject), sentAt: text(m?.sentAt, 30), to: arr(m?.to).slice(0, 60).map((n) => text(n, 40)).filter(Boolean), closed: m?.closed === true })),
    updatedAt: Number(o.updatedAt) || 0, updatedBy: text(o.updatedBy, 40),
  };
}

/** 자문 카드 하나와 이어진 메일들 → 공유할 내용. items 는 장부의 메일 모두(메일 보안 알림이 다른 자문 메일에 이어진 것도 보려고). */
export function consultDoc(work, mails, items, { now = 0, by = '' } = {}) {
  const { draft: d, consult: m } = work;
  const rows = [...arr(m?.experts), ...arr(d.cases)];
  const people = new Map();
  for (const p of rows) {
    const name = text(p?.name, 40);
    if (!name) continue;
    const key = name + '|' + text(p.org, 80);
    const hit = people.get(key) || { name, org: text(p.org, 80), addresses: new Set() };
    for (const a of addrsOf(p.email).list) hit.addresses.add(a.toLowerCase());
    people.set(key, hit);
  }
  // 같은 위원에게 여러 번 보냈으면 나중에 보낸 메일의 형편.
  const sorted = [...mails].sort((a, b) => String(a.sentAt || '').localeCompare(String(b.sentAt || '')));
  const progress = new Map();
  for (const it of sorted) for (const p of consultProgress(it, items)) progress.set(p.address, p);
  const who = (it) => [...people.values()].filter((p) => arr(it.to).some((a) => p.addresses.has(String(a?.address || '').toLowerCase()))).map((p) => p.name);
  const subject = String(d.subject || '').trim() || consultSubject(arr(m?.works).length ? m.works : d.cases) || d.purpose || '';
  const topics = subject.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return normalizeDoc({
    v: 1, kind: 'consult',
    title: work.card.name || (topics.length ? topics[0] + (topics.length > 1 ? ` 외 ${topics.length - 1}건` : '') : `자문 ${work.card.no}`),
    from: d.from, to: d.to, method: consultMethod(work),
    works: uniq((arr(m?.works).length ? m.works : arr(d.cases)).map((w) => consultReportTitle(w?.report) || w?.topic)),
    experts: [...people.values()].map((p) => {
      const got = [...p.addresses].map((a) => progress.get(a)).find(Boolean);
      return { name: p.name, org: p.org, state: got?.state || 'unsent', received: got?.received, total: got?.total };
    }),
    mails: sorted.map((it) => ({ subject: it.subject, sentAt: it.sentAt, to: who(it), closed: !!it.closed })),
    updatedAt: now, updatedBy: by,
  });
}

/** 올린 내용이 달라졌는가 — 고친 때·고친 사람은 빼고 견준다(새로고침만으로 다시 쓰지 않게). */
export const docHash = (doc) => JSON.stringify({ ...doc, updatedAt: 0, updatedBy: '' });

/**
 * 무엇을 올리고 지울지 정한다(순수). 올리는 것은 진행 중인 자문 — 이어진 메일이 하나라도 열려 있거나 아직 메일을 보내지 않은 카드.
 * 메일이 모두 완료되거나 등록이 지워졌거나 카드가 없어졌거나 공유하지 않게 된 것(끔 · 공유하지 않는 과제)은 파일을 trash 로 옮긴다.
 * 카드 ↔ 메일은 배정이 꼭 같은 카드가 하나일 때 잇고(src/gmmail.js sameAssignments), 한 번 이으면 카드를 고쳐도 그대로다.
 * @param {{ on: boolean, works: object[], items: object[], memo: object, projectKey: (name: string) => string, shared: (key: string) => boolean, known: (key: string) => boolean, now: number, by: string }} o
 *   projectKey 는 과제명 → 공유 열쇠(없으면 ''), shared 는 공유하는 과제인가, known 은 장부에 있는 열쇠인가(과제명을 바꿔도 이어 쓰게)
 * @returns {{ memo: object, noProject: number }}
 */
export function planConsult({ on, works, items, memo: raw, projectKey, shared, known, now, by }) {
  const memo = normalizeMemo(raw);
  const drop = (m) => { if (m.name) memo.trash.push({ prj: m.prj, entry: m.entry, name: m.name }); };
  let noProject = 0;
  if (!on) {
    for (const m of Object.values(memo.mine)) drop(m);
    return { memo: { ...memo, mine: {}, got: {} }, noProject };
  }
  const tracked = items.filter((it) => it?.consult);
  const byId = new Map(tracked.map((it) => [it.id, it]));
  const ids = new Set(works.map((w) => w.card.id));
  for (const [id, m] of Object.entries(memo.mine)) if (!ids.has(id)) { drop(m); delete memo.mine[id]; }
  const links = new Map(works.map((w) => [w.card.id, new Set(arr(memo.mine[w.card.id]?.mails))]));
  const taken = new Set([...links.values()].flatMap((s) => [...s]));
  for (const it of tracked) {
    if (taken.has(it.id)) continue;
    const hit = works.filter((w) => sameAssignments(liveAssignments(it), w.draft.cases, w.consult));
    if (hit.length === 1) links.get(hit[0].card.id).add(it.id);
  }
  for (const w of works) {
    const id = w.card.id;
    const was = obj(memo.mine[id]);
    const mailIds = [...links.get(id)];
    const mails = mailIds.map((x) => byId.get(x)).filter(Boolean);
    const open = mails.filter((it) => !it.closed);
    const prj = projectKey(w.project) || (was.prj && was.project === w.project && known(was.prj) ? was.prj : '');
    const doc = consultDoc(w, mails, tracked, { now, by });
    const blank = !doc.works.length && !doc.experts.length;
    // 폴더에서 지운 파일은 그 뒤에 새로 보낸 메일이 있을 때만 다시 올린다.
    const gone = !!was.gone && !open.some((it) => !arr(was.mails).includes(it.id));
    const active = !gone && !blank && (open.length > 0 || (!mailIds.length && !was.ended));
    const next = { prj, project: String(w.project || ''), mails: mailIds, ended: !active && (mailIds.length > 0 || !!was.ended), gone };
    if (active && !prj) noProject++;
    if (active && prj && shared(prj)) {
      next.doc = doc;
      if (was.name && (!was.prj || was.prj === prj || !known(was.prj))) Object.assign(next, { entry: was.entry, name: was.name, hash: was.hash, pending: was.pending });
      else drop(was);   // 과제를 바꿨다 — 옛 과제 폴더의 파일은 지우고 새 폴더에 올린다
    } else drop(was);
    memo.mine[id] = next;
  }
  return { memo, noProject };
}

/** 올리거나 지울 것이 남았는가. */
export const pendingWork = (memo) => memo.trash.length > 0 || Object.values(memo.mine).some((m) => m.doc && (!m.name || m.pending || m.hash !== docHash(m.doc)));

const suffix = () => globalThis.crypto.randomUUID().slice(0, 6);
const fileText = (doc) => JSON.stringify(doc, null, 2) + '\n';

/**
 * 폴더를 맞춘다 — 지울 파일을 지우고, 달라진 자문을 올리고, pull 이면 과제 폴더의 다른 자문 파일을 받는다. 지우고 쓸 것이 있을 때만 작업 창을 연다(사이트마다 하나).
 * 파일 이름은 쓰기 전에 save 로 남긴다 — 쓰는 도중 패널이 닫혀도 어느 파일이 내 것인지 잊지 않게.
 * 한 과제의 실패는 errors 에 모으고 나머지를 계속한다. 로그인이 풀렸으면(auth) 거기서 멈춘다.
 * @param {{ memo: object, works: object[], projects: string[], index: object, cfgOf: (prj: string, entry: object) => Promise<object|null>,
 *   store: { listFiles: Function, readFile: Function, openWriter: Function }, describe: (e: any) => { kind: string, message: string }, save: (memo: object) => Promise<void>, pull: boolean, now: number, suffix?: () => string }} o
 *   projects 는 공유하는 과제의 열쇠들, index 는 과제 → 폴더 캐시(shareIndex)
 * @returns {Promise<{ memo: object, written: number, removed: number, waiting: number, errors: string[], kind: string }>}
 */
export async function runConsult({ memo: raw, works, projects, index, cfgOf, store, describe, save, pull, now, suffix: tail = suffix }) {
  const memo = normalizeMemo(raw);
  const out = { memo, written: 0, removed: 0, waiting: 0, errors: [], kind: '' };
  const lists = new Map(), jobs = [];
  const fail = (prj, e) => {
    const d = describe(e);
    out.kind ||= d.kind;
    if (!out.errors.includes(d.message)) out.errors.push(d.message);
  };
  const stopped = () => out.kind === 'auth' || out.kind === 'offline';
  const filesIn = (cfg) => {
    if (!lists.has(cfg.folderPath)) lists.set(cfg.folderPath, store.listFiles(cfg).then((files) => new Map(files.map((f) => [f.name, f]))));
    return lists.get(cfg.folderPath);
  };

  // 지울 파일 — 올렸던 폴더와 지금 색인의 폴더(이름을 바꿨을 수 있다)에서 찾는다. 파일 이름의 꼬리가 달라 다른 자문의 것과 섞이지 않는다.
  const keepTrash = [];
  for (const t of memo.trash) {
    if (stopped()) { keepTrash.push(t); continue; }
    try {
      for (const entry of [t.entry, index[t.prj]]) {
        const cfg = entry && await cfgOf(t.prj, entry);
        const files = cfg && await filesIn(cfg).catch((e) => { if (e?.kind === 'nofolder') return null; throw e; });
        if (files?.has(t.name)) { jobs.push({ cfg, trash: t }); break; }
      }
    } catch (e) {
      keepTrash.push(t);
      fail(t.prj, e);
    }
  }

  for (const w of works) {
    const m = memo.mine[w.card.id];
    if (!m?.doc) continue;
    const entry = index[m.prj];
    if (!entry) { out.waiting++; continue; }
    const hash = docHash(m.doc);
    const dirty = !m.name || m.pending || m.hash !== hash;
    if ((!dirty && !pull) || stopped()) continue;
    try {
      const cfg = await cfgOf(m.prj, entry);
      const files = await filesIn(cfg);
      if (m.name && !m.pending && !files.has(m.name)) {
        const old = m.entry ? await cfgOf(m.prj, m.entry) : null;
        if (!old || old.folderPath === cfg.folderPath) {
          // 누가 폴더에서 지웠다 — 끝난 자문으로 보고 다시 올리지 않는다.
          memo.mine[w.card.id] = { prj: m.prj, project: m.project, mails: m.mails, ended: true, gone: true };
          continue;
        }
        keepTrash.push({ prj: m.prj, entry: m.entry, name: m.name });   // 과제 폴더가 바뀌었다 — 새 자리에 다시 올리고 옛 파일은 다음에 지운다
        m.name = '';
      }
      if (m.name && m.hash === hash && !m.pending) { m.entry = entry; continue; }
      const created = !m.name;
      Object.assign(m, { entry, name: m.name || `자문_${w.card.no}_${tail()}.json`, pending: created || !!m.pending });
      jobs.push({ cfg, mine: m, id: w.card.id, hash });
    } catch (e) {
      fail(m.prj, e);
    }
  }
  memo.trash = [...keepTrash, ...jobs.filter((j) => j.trash).map((j) => j.trash)];

  if (jobs.length && !stopped()) {
    await save(memo);
    const sites = new Map();
    for (const j of jobs) sites.set(j.cfg.siteUrl, [...(sites.get(j.cfg.siteUrl) || []), j]);
    for (const list of sites.values()) {
      let writer = null;
      try {
        writer = await store.openWriter(list[0].cfg);
        for (const j of list) {
          try {
            const at = writer.at(j.cfg);
            if (j.trash) {
              await at.remove(j.trash.name);
              memo.trash = memo.trash.filter((t) => t !== j.trash);
              out.removed++;
              continue;
            }
            const body = fileText(j.mine.doc);
            let lost = false;
            await at.modify(j.mine.name, (cur) => {
              lost = cur === null && !j.mine.pending;   // 목록을 본 뒤에 지워졌다
              return { changed: !lost && cur !== body, text: body };
            }, { comment: '자문·메일 내역' });
            if (lost) memo.mine[j.id] = { prj: j.mine.prj, project: j.mine.project, mails: j.mine.mails, ended: true, gone: true };
            else {
              Object.assign(j.mine, { hash: j.hash, pending: false });
              out.written++;
            }
          } catch (e) {
            fail('', e);
          }
        }
      } catch (e) {
        fail('', e);
      } finally {
        await writer?.close();
      }
    }
  }

  if (pull && !stopped()) {
    const mine = new Set([...Object.values(memo.mine).map((m) => m.name), ...memo.trash.map((t) => t.name)]);
    const got = {};
    for (const prj of projects) {
      if (!index[prj]) continue;
      try {
        const cfg = await cfgOf(prj, index[prj]);
        const prev = new Map(arr(memo.got[prj]).map((g) => [g.name, g]));
        const rows = [];
        for (const f of [...(await filesIn(cfg)).values()].filter((x) => isConsultFile(x.name) && !mine.has(x.name)).slice(0, 30)) {
          const stamp = [f.uniqueId, f.version, f.modified].join('|');
          const kept = prev.get(f.name);
          if (kept?.stamp === stamp) { rows.push(kept); continue; }
          const file = await store.readFile(cfg, f.name);
          let doc = null;
          try { doc = file && normalizeDoc(JSON.parse(file.text)); } catch { /* 깨진 파일은 보이지 않는다 */ }
          if (doc) rows.push({ name: f.name, stamp, doc });
        }
        if (rows.length) got[prj] = rows;
      } catch (e) {
        if (memo.got[prj] && e?.kind !== 'nofolder') got[prj] = memo.got[prj];
        if (e?.kind !== 'nofolder') fail(prj, e);
        if (stopped()) { for (const p of projects) if (memo.got[p] && !got[p]) got[p] = memo.got[p]; break; }
      }
    }
    memo.got = got;
    if (!out.errors.length) memo.at = now;
  }
  memo.error = out.errors.join(' · ');
  await save(memo);
  return out;
}

/** 과제 하나에 보일 자문들 — 이 PC 의 것이 먼저, 그다음 폴더에서 받은 것. */
export function consultsOf(memo, prj) {
  return [
    ...Object.values(obj(memo?.mine)).filter((m) => m.doc && m.prj === prj).map((m) => ({ doc: m.doc, mine: true, shared: !!m.name && !m.pending })),
    ...arr(memo?.got?.[prj]).map((g) => ({ doc: g.doc, mine: false, shared: true })),
  ];
}
