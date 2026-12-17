import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blankDraft } from '../src/gongmun.js';
import { addExpert, addWork, blankConsult, casesFrom } from '../src/consult.js';
import { consultMailAssignments } from '../src/gmmail.js';
import { normalizeBook } from '../mailtrack/model.js';
import { consultsOf, isConsultFile, normalizeDoc, normalizeMemo, pendingWork, planConsult, runConsult } from '../src/consultshare.js';

const SITE = 'https://example.sharepoint.com/personal/me';
const BASE = '/personal/me/Documents/shared';
const NOW = Date.parse('2026-12-16T03:00:00Z');
const KIM = 'kim@example.org', LEE = 'lee@example.org';

function work(id = 'consult', patch = {}) {
  const consult = { ...blankConsult(), edited: true };
  const w = addWork(consult, { report: '[자문1-1] 본문 - 화재 예방 검토.pdf', fee: 777000 });
  for (const [name, org, email] of [['김위원', '가상대학교', KIM], ['이위원', '가상연구원', LEE]]) {
    const e = addExpert(consult, { name, org, email });
    e.works = [w.id];
  }
  return { draft: { ...blankDraft('consult'), from: '2026-12-01', to: '2026-12-31', method: '서면', cases: casesFrom(consult) }, consult, card: { id, no: 1, name: '', done: false }, project: '가상 과제', ...patch };
}
const mail = (id, w, to = KIM, patch = {}) => normalizeBook({ items: [{
  id, subject: `자문 요청 ${to}`, sentAt: '2026-12-14T01:00:00Z', to: [to],
  consult: { requestedAt: NOW, assignments: consultMailAssignments([to], w.draft.cases, w.consult) },
  expect: [{ key: 'addr:' + to, addresses: [to], state: 'open' }], replies: [], ...patch,
}] }).items[0];
const plan = (o) => planConsult({ on: true, works: [], items: [], memo: null, projectKey: (n) => (n === '가상 과제' ? 'P1' : n === '다른 과제' ? 'P2' : ''), shared: () => true, known: (k) => k === 'P1' || k === 'P2', now: NOW, by: '작성자', ...o });

/** 메모리 공유 폴더 — 쓰고 지운 것과 연 작업 창을 센다. */
function drive(t) {
  const d = { tree: { [`${BASE}/A`]: { '1차년도.json': '{}' }, [`${BASE}/B`]: {} }, opens: 0, writes: 0, fail: null, v: 0, ver: {} };
  const cfg = (folder) => ({ siteUrl: SITE, folderPath: `${BASE}/${folder}` });
  const files = (c) => { if (d.fail) throw d.fail; const f = d.tree[c.folderPath]; if (!f) throw Object.assign(new Error('폴더 없음'), { kind: 'nofolder' }); return f; };
  const writer = (c) => ({
    at: writer, close: async () => {},
    modify: async (name, fn) => { const f = files(c); const r = fn(name in f ? f[name] : null); if (r.changed) { f[name] = r.text; d.ver[name] = ++d.v; d.writes++; } return r; },
    remove: async (name) => { delete files(c)[name]; },
  });
  d.index = { P1: { folder: 'A' }, P2: { folder: 'B' } };
  let n = 0;
  d.run = (memo, works, o = {}) => runConsult({
    memo, works, projects: ['P1', 'P2'], index: d.index, cfgOf: async (_, e) => cfg(e.folder), describe: (e) => ({ kind: e.kind || 'error', message: e.message }),
    store: { listFiles: async (c) => Object.keys(files(c)).map((name) => ({ name, version: d.ver[name], uniqueId: name, modified: '' })), readFile: async (c, name) => ({ text: files(c)[name] }), openWriter: async (c) => { d.opens++; return writer(c); } },
    save: async (m) => { d.saved = structuredClone(m); }, pull: true, now: NOW, suffix: () => `abc${t}${++n}`, ...o,
  });
  d.names = (folder) => Object.keys(d.tree[`${BASE}/${folder}`]).filter(isConsultFile);
  return d;
}

test('진행 중인 자문을 과제 폴더에 파일 하나로 올린다 — 자문료·메일 주소는 어디에도 없고, 그대로면 다시 쓰지 않는다', async () => {
  const d = drive('a'), w = work();
  const items = [mail('m1', w), mail('m2', w, LEE)];
  const r = await d.run(plan({ works: [w], items }).memo, [w]);
  assert.deepEqual([r.written, r.errors, d.names('A').length], [1, [], 1]);
  const raw = d.tree[`${BASE}/A`][d.names('A')[0]];
  assert.doesNotMatch(raw, /@|777|fee|email/);
  const doc = JSON.parse(raw);
  assert.deepEqual([doc.works, doc.from, doc.to, doc.method, doc.updatedBy], [['화재 예방 검토'], '2026-12-01', '2026-12-31', '서면', '작성자']);
  assert.deepEqual(doc.experts.map((e) => [e.name, e.org, e.state, e.received, e.total]), [['김위원', '가상대학교', 'open', 0, 5], ['이위원', '가상연구원', 'open', 0, 5]]);
  assert.deepEqual(doc.mails.map((m) => [m.subject, m.to]), [['자문 요청', ['김위원']], ['자문 요청', ['이위원']]]);
  assert.equal(d.tree[`${BASE}/A`]['1차년도.json'], '{}');
  const again = plan({ works: [w], items, memo: r.memo, now: NOW + 60_000 }).memo;
  assert.equal(pendingWork(again), false);
  await d.run(again, [w]);
  assert.deepEqual([d.opens, d.writes], [1, 1], '바뀐 것이 없으면 작업 창도 열지 않는다');
});

test('마지막 메일까지 완료되면 그 파일만 지우고, 다시 추적하면 새로 올린다', async () => {
  const d = drive('b'), w = work();
  const items = [mail('m1', w), mail('m2', w, LEE)];
  let { memo } = await d.run(plan({ works: [w], items }).memo, [w]);
  items[0] = { ...items[0], closed: true };
  ({ memo } = await d.run(plan({ works: [w], items, memo }).memo, [w]));
  assert.equal(d.names('A').length, 1, '한 통이 남았으면 그대로');
  items[1] = { ...items[1], closed: true };
  const r = await d.run(plan({ works: [w], items, memo }).memo, [w]);
  assert.deepEqual([r.removed, d.names('A'), Object.keys(d.tree[`${BASE}/A`])], [1, [], ['1차년도.json']]);
  assert.deepEqual(consultsOf(r.memo, 'P1'), []);
  // 끝난 자문은 다음 맞춤에도, 메일 등록을 지워도 올라가지 않는다.
  ({ memo } = await d.run(plan({ works: [w], items, memo: r.memo }).memo, [w]));
  ({ memo } = await d.run(plan({ works: [w], items: [], memo }).memo, [w]));
  assert.deepEqual(d.names('A'), []);
  items[1] = { ...items[1], closed: false };
  await d.run(plan({ works: [w], items, memo }).memo, [w]);
  assert.equal(d.names('A').length, 1);
});

test('카드를 고쳐 배정이 달라져도 이어진 메일은 그대로다. 카드를 지우거나 과제를 바꾸거나 공유를 끄면 파일을 거둔다', async () => {
  const d = drive('c'), w = work();
  const items = [mail('m1', w)];
  let { memo } = await d.run(plan({ works: [w], items }).memo, [w]);
  w.consult.works[0].report = '고친 제목.pdf';
  w.draft.cases = casesFrom(w.consult);
  ({ memo } = await d.run(plan({ works: [w], items, memo }).memo, [w]));
  assert.equal(JSON.parse(d.tree[`${BASE}/A`][d.names('A')[0]]).mails.length, 1);
  const moved = { ...w, project: '다른 과제' };
  ({ memo } = await d.run(plan({ works: [moved], items, memo }).memo, [moved]));
  assert.deepEqual([d.names('A').length, d.names('B').length], [0, 1]);
  ({ memo } = await d.run(plan({ works: [], items, memo }).memo, []));
  assert.equal(d.names('B').length, 0);
  ({ memo } = await d.run(plan({ works: [w], items, memo }).memo, [w]));
  assert.equal(d.names('A').length, 1);
  ({ memo } = await d.run(plan({ on: false, works: [w], items, memo }).memo, [w], { pull: false }));
  assert.deepEqual([d.names('A').length, memo.mine, memo.trash], [0, {}, []]);
});

test('다른 PC 는 받아 보기만 하고, 파일이 없어지면 사본도 버린다', async () => {
  const d = drive('d'), w = work();
  const items = [mail('m1', w)];
  const a = await d.run(plan({ works: [w], items }).memo, [w]);
  const opens = d.opens;
  d.tree[`${BASE}/A`]['자문_9_broken.json'] = '{';
  let b = await d.run(normalizeMemo(null), []);
  assert.deepEqual(consultsOf(b.memo, 'P1').map((x) => [x.mine, x.doc.title]), [[false, '화재 예방 검토']]);
  assert.equal(d.opens, opens, '읽기만 한다');
  await d.run(plan({ works: [w], items: [{ ...items[0], closed: true }], memo: a.memo }).memo, [w]);
  b = await d.run(b.memo, []);
  assert.deepEqual([consultsOf(b.memo, 'P1'), d.names('A')], [[], ['자문_9_broken.json']]);
});

test('폴더에서 지운 파일은 다시 올리지 않는다 — 새로 보낸 메일이 있을 때만', async () => {
  const d = drive('e'), w = work();
  const items = [mail('m1', w)];
  let { memo } = await d.run(plan({ works: [w], items }).memo, [w]);
  delete d.tree[`${BASE}/A`][d.names('A')[0]];
  ({ memo } = await d.run(plan({ works: [w], items, memo }).memo, [w]));
  ({ memo } = await d.run(plan({ works: [w], items, memo }).memo, [w]));
  assert.deepEqual([d.names('A'), d.writes], [[], 1]);
  items.push(mail('m2', w, LEE));
  await d.run(plan({ works: [w], items, memo }).memo, [w]);
  assert.equal(d.names('A').length, 1);
});

test('지우지 못하면 남겨 두었다가 다시 지운다. 로그인이 풀렸으면 작업 창을 열지 않는다', async () => {
  const d = drive('f'), w = work();
  const items = [mail('m1', w)];
  let { memo } = await d.run(plan({ works: [w], items }).memo, [w]);
  d.fail = Object.assign(new Error('로그인하세요'), { kind: 'auth' });
  const opens = d.opens;
  let r = await d.run(plan({ works: [w], items: [{ ...items[0], closed: true }], memo }).memo, [w]);
  assert.deepEqual([r.memo.trash.length, r.memo.error, d.opens], [1, '로그인하세요', opens]);
  d.fail = null;
  d.tree[`${BASE}/바꾼 이름`] = d.tree[`${BASE}/A`];
  delete d.tree[`${BASE}/A`];
  d.index.P1 = { folder: '바꾼 이름' };
  r = await d.run(plan({ works: [w], items: [{ ...items[0], closed: true }], memo: r.memo }).memo, [w]);
  assert.deepEqual([r.removed, r.memo.trash, d.names('바꾼 이름'), r.memo.error], [1, [], [], ''], '폴더 이름을 바꿨어도 찾아 지운다');
});

test('쓰는 도중 닫혔으면 정해 둔 이름으로 다시 쓴다. 과제가 없거나 폴더가 없으면 기다린다', async () => {
  const d = drive('g'), w = work();
  const items = [mail('m1', w)];
  await d.run(plan({ works: [w], items }).memo, [w], { save: async (m) => { d.first ||= structuredClone(m); } });
  const name = d.names('A')[0];
  assert.deepEqual([d.first.mine.consult.name, d.first.mine.consult.pending], [name, true]);
  await d.run(plan({ works: [w], items, memo: d.first }).memo, [w]);
  assert.deepEqual(d.names('A'), [name]);
  delete d.index.P1;
  const r = await d.run(plan({ works: [w], items }).memo, [w]);
  assert.deepEqual([r.waiting, r.written], [1, 0]);
  assert.equal(plan({ works: [{ ...w, project: '' }], items }).noProject, 1);
  assert.equal(plan({ works: [work('consult:x', { consult: blankConsult(), draft: blankDraft('consult') })] }).memo.mine['consult:x'].doc, undefined, '빈 카드는 올리지 않는다');
});

test('메일 보안에 붙잡힌 위원은 인증, 배달 실패 통지면 배달 실패로 싣는다', () => {
  const w = work();
  const block = (kind) => [{ id: 'h', key: 'addr:' + KIM, from: { address: KIM }, kind, via: 'block', subject: '회신', receivedAt: '2026-12-15T01:00:00Z' }];
  for (const [kind, state] of [['reply', 'held'], ['ndr', 'bounced']]) {
    const { memo } = plan({ works: [w], items: [mail('m1', w, KIM, { replies: block(kind) })] });
    assert.deepEqual(memo.mine.consult.doc.experts.map((e) => e.state), [state, 'unsent']);
  }
  assert.equal(normalizeDoc({ v: 2, kind: 'consult' }), null);
});

test('틀린 주소를 제외하고 카드의 주소를 고친 뒤에도 메일이 그 자문 카드에 이어진다', () => {
  const w = work();
  const it = mail('m1', w, LEE);
  const WRONG = 'kin@example.org';
  const both = { ...it, to: [...it.to, { name: '', address: WRONG }], expect: [...it.expect, { key: 'addr:' + WRONG, addresses: [WRONG], state: 'open' }], consult: { ...it.consult, assignments: [...it.consult.assignments, { address: WRONG, topics: [...it.consult.assignments[0].topics] }] } };
  const mailsOf = (x) => Object.values(plan({ works: [w], items: normalizeBook({ items: [x] }).items }).memo.mine)[0].mails;
  assert.deepEqual(mailsOf(both), [], '카드에 없는 주소가 남으면 이어지지 않는다');
  both.expect[1] = { ...both.expect[1], state: 'excluded', manual: true };
  assert.deepEqual(mailsOf(both), ['m1']);
});
