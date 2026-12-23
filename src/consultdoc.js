// 자문 메일의 공문 — 썼는지(결재 상태)와 문서 보기 링크(2026-12-24 사용자 지정: "여기 표지에서도 공문 링크가 있었으면 좋겠어. 공문 섰는지도 잘 모르겠네").
// 자문 카드의 공문 기록이 먼저이고, 기록이 없으면 기안함의 자문 품의를 본문까지 대조해 찾는다(consultprior.js). 그래도 없으면 후보만 보여 사람이 잇는다.
// 메일 탭(mailtrack/)은 이 파일을 import 하지 않는다 — sidepanel.js 가 createConsultDocs(...) 를 consultDocs 로 꽂는다. 기안함은 읽기만 한다.
import { listMine, RESEARCH_FORM, stateOf, viewUrl } from './gmlist.js';
import { BOOK_KEY as RND_KEY, normalizeBook } from './rnd.js';
import { consultProject } from './consultadmin.js';
import { findConsultPrior } from './consultprior.js';

const DAY = 86_400_000;
const KEEP_MS = 5 * 60_000;
const LABEL = { before: '자문 전 공문', after: '자문 후 공문' };
const STATE = { going: '결재 중', done: '결재 완료', back: '반려', kept: '임시보관' };
const day = (ms) => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
const key = (s) => String(s || '').trim().toUpperCase();
const squash = (s) => String(s || '').replace(/\s/g, '').toLowerCase();

/** 기안함의 문서 키(DOCID)인가. 품의서 머리의 문서번호(HER8100-387-2026)와 다르다. */
export const isDocId = (no) => /^[A-Z]+-\d{4}-\d{6}$/i.test(String(no || '').trim());
/** 받는 사람도 여는 주소라 내 목록 줄의 Params 는 쓰지 않는다. */
export const docUrl = (id) => (isDocId(id) ? viewUrl({ form: RESEARCH_FORM, id: key(id) }) : '');
/** 제목으로 자문 전·후를 가른다. */
export const stageOfTitle = (title) => (/자문(?:완료|결과|후)|자문[료비]|지급품의|지출품의|정산품의/.test(squash(title)) ? 'after' : 'before');

/**
 * @param {{ cardOf: (item: object) => object|null, link: Function, storage?: Function, list?: Function, prior?: Function, now?: () => number }} deps
 *   cardOf 는 그 메일을 보낸 자문 카드({ id, project, docs, names, assignments, taken }), link(cardId, assignments, stage, rec) 는 카드에 공문을 적는다.
 */
export function createConsultDocs({ cardOf, link, storage = (k) => chrome.storage.local.get(k), list = listMine, prior = findConsultPrior, now = () => Date.now() }) {
  let rows = [], at = 0, from = '', error = '', running = null;
  const found = new Map();      // 카드 id → 본문까지 맞은 품의
  const alias = new Map();      // 카드 id → 과제 별칭
  const rowOf = (id) => rows.find((r) => key(r.id) === key(id)) || null;
  const cardsOf = (items) => items.map(cardOf).filter(Boolean);
  const sentMs = (items) => Math.min(...items.map((it) => Date.parse(it.sentAt)).filter(Number.isFinite));

  function shown(stage, rec) {
    const row = rowOf(rec.docNo);
    const state = row ? STATE[stateOf(row)] || row.status : at && rec.by === 'panel' ? '상신 미확인' : '';
    return { stage, label: LABEL[stage], id: rec.docNo, title: row?.title || rec.title || '', no: rec.no || '', date: rec.at || row?.date || '', state, url: docUrl(rec.docNo) };
  }

  /** 한 카드(위원별 메일 묶음)의 공문. 자문 카드를 모르면 null. 새로 읽지 않는다. */
  function of(items) {
    const cards = cardsOf(items);
    if (!cards.length || new Set(cards.map((c) => c.id)).size !== 1) return null;
    const docs = new Map();
    for (const c of cards) for (const stage of ['before', 'after']) if (c.docs?.[stage]) docs.set(stage + key(c.docs[stage].docNo), shown(stage, c.docs[stage]));
    const hit = found.get(cards[0].id);
    if (!docs.size && hit) docs.set('auto', shown('before', { docNo: hit.id, no: hit.docNo, title: hit.title, at: hit.at }));
    if (docs.size) return { state: 'linked', docs: [...docs.values()], candidates: [] };
    if (!at) return { state: error ? 'error' : 'loading', error, docs: [], candidates: [] };
    const sent = sentMs(items);
    const taken = new Set([...(cards[0].taken || []), ...[...found].filter(([id]) => id !== cards[0].id).map(([, m]) => m.id)].map(key));
    const near = rows.filter((r) => r.form === RESEARCH_FORM && /자문/.test(r.title) && !taken.has(key(r.id)) && (!Number.isFinite(sent) || r.date >= day(sent - 31 * DAY)));
    const name = squash(alias.get(cards[0].id));
    const mine = name ? near.filter((r) => squash(r.title).includes(name)) : [];
    const gap = (r) => Math.abs(Date.parse(r.date) - sent) || 0;
    const candidates = (mine.length ? mine : near).sort((a, b) => gap(a) - gap(b)).slice(0, 3)
      .map((r) => shown(stageOfTitle(r.title), { docNo: r.id, at: r.date }));
    return { state: 'none', docs: [], candidates };
  }

  async function load(units, start) {
    const got = await list({ from: start, to: day(now()), keyword: '자문' });
    // 못 읽은 함이 있으면 '공문 없음'이라고 말할 수 없다.
    if (got.notes?.length) throw new Error(got.notes[0]);
    rows = got.rows;
    from = start;
    const projects = normalizeBook((await storage(RND_KEY))?.[RND_KEY] || {}).projects;
    for (const items of units) {
      const [card] = cardsOf(items);
      if (!card) continue;
      const project = consultProject(projects, card);
      alias.set(card.id, project?.alias || '');
      if (!project || cardsOf(items).some((c) => c.docs)) { found.delete(card.id); continue; }
      const match = await Promise.resolve(prior({ project, assignments: card.assignments, names: card.names, sentAt: new Date(sentMs(items)).toISOString(), docs: null })).catch(() => null);
      if (match) found.set(card.id, match);
      else found.delete(card.id);
    }
    at = now();
    error = '';
  }

  /** 기안함을 읽는다. 5분 안에 읽었으면 그대로 둔다. 던지지 않는다 — 못 읽은 까닭은 of 가 보인다. */
  function read(units, { force = false } = {}) {
    const known = units.filter((items) => cardsOf(items).length);
    const first = Math.min(...known.map(sentMs));
    if (!known.length || !Number.isFinite(first)) return Promise.resolve();
    const start = day(Math.max(first - 31 * DAY, now() - 365 * DAY));
    if (running) return running;
    if (!force && at && now() - at < KEEP_MS && from <= start) return Promise.resolve();
    running = load(known, start).catch((e) => { at = 0; error = String(e?.message || e).slice(0, 160); }).finally(() => { running = null; });
    return running;
  }

  /** 사람이 후보를 골라 자문 카드에 적는다. */
  async function pick(items, id) {
    const row = rowOf(id);
    const [card] = cardsOf(items);
    if (!row || !card) throw new Error('공문이나 자문 카드를 다시 확인해 주세요.');
    await link(card.id, items.flatMap((it) => it.consult?.assignments || []), stageOfTitle(row.title), { at: row.date, docNo: row.id, by: 'user' });
  }

  /** 송부 글에 쓸 제목 — 읽어 둔 줄이 없으면 그 문서 하나를 찾으려 최근 1년을 읽는다. 못 찾으면 ''. */
  async function titleOf(id) {
    if (!isDocId(id)) return '';
    const kept = rowOf(id)?.title;
    if (kept) return kept;
    const got = await list({ from: day(now() - 365 * DAY), to: day(now()), keyword: '자문' }).catch(() => null);
    return got?.rows.find((r) => key(r.id) === key(id))?.title || '';
  }

  return { of, read, link: pick, titleOf };
}
