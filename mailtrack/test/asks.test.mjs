// 일반 메일의 받을 것(mailtrack/asks.js · model.js normalizeAsks · sync.js saveAsks/markAsk/saveAskReview · register 의 메일마다 실패)
// — 2026-12-17 사용자 지정: "메일을 선택하고 메일을 읽고 받아야 하는 파일과 내용과 어떤 내용을 수신시 … 수신내용을 확인해야 하는 UI가 없는거 같아".
// 받을 곳마다 같은 목록(fable·astra 와 정함), 판정은 근거가 있어야 받음, 사람의 받음·안 옴은 다시 확인해도 그대로. Claude 는 흉내(ask)다. 네트워크 없음.
import assert from 'node:assert/strict';

import { askCounts, askPeople, askStates, askSummary, askText, checkAsks, nextAskId, ownText, readDocs, redact, suggestAsks, toAsks } from '../asks.js';
import { armAskAuto, askAutoDue, hasAsks, mergeAsks, normalizeAskAuto, normalizeAsks, normalizeBook, normalizeItem, sinceOf } from '../model.js';
import { createSync } from '../sync.js';
import { docxOf, pack } from './fixtures/office.mjs';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };
const at = (d) => `${d}T12:00:00Z`;
const enc = (s) => new TextEncoder().encode(s);

const LIST = [
  { id: 'k1', kind: 'file', label: '사업자등록증 사본', check: '최근 3개월 안에 발급' },
  { id: 'k2', kind: 'content', label: '참석 여부', check: '' },
];
const reply = (id, key, from, extra = {}) => ({
  id, key, from: { name: '', address: from }, receivedAt: at('2026-12-17'), subject: 'RE: 자료 요청', conversationId: 'c1', hasAttachments: false,
  kind: 'reply', score: 3, counted: true, manual: false, attachments: [], bodyStored: true, webLink: '', review: 'pending', reviewedAt: '', ...extra,
});
const att = (id, name, extra = {}) => ({ id, name, contentType: 'application/octet-stream', size: 100, isInline: false, odataType: '#microsoft.graph.fileAttachment', stored: true, missing: false, ...extra });
function item(extra = {}) {
  return normalizeItem({
    id: 'M1', subject: '[요청] 자료 요청', sentAt: at('2026-12-16'), from: { address: 'me@krs.co.kr' },
    to: [{ address: 'a@foo.com' }, { address: 'b@bar.com' }, { address: 'c@qux.com' }],
    expect: [
      { key: 'foo.com', label: 'foo.com', addresses: ['a@foo.com'], state: 'done', by: 'a@foo.com' },
      { key: 'bar.com', label: 'bar.com', addresses: ['b@bar.com'], state: 'open' },
      { key: 'qux.com', label: 'qux.com', addresses: ['c@qux.com'], state: 'excluded', manual: true },
    ],
    replies: [reply('r1', 'foo.com', 'a@foo.com', { hasAttachments: true, attachments: [att('x1', '사업자등록증.docx')] })],
    asks: { list: LIST, savedAt: at('2026-12-17'), source: 'claude' },
    ...extra,
  });
}

console.log('장부 꼴 — 받을 것은 더하기만(model.js)');
t('normalizeAsks — 이름이 빈 줄·겹친 id·모르는 종류를 고치고, 남는 것이 없으면 null(받을 것 없음)', () => {
  const a = normalizeAsks({
    list: [{ id: 'k1', kind: 'file', label: '  견적서  ' }, { id: 'k1', kind: 'file', label: '겹침' }, { id: 'k2', kind: 'zzz', label: '참석 여부', check: ' 날짜 ' }, { id: 'k3', label: '' }, { id: 'bad id', label: 'x' }],
    source: 'claude', savedAt: 'T', marks: { 'foo.com\u0001k1': 'received', 'foo.com\u0001k2': 'maybe', nokey: 'received' }, review: { people: [{ key: 'foo.com', stamp: 's' }, null, { stamp: 'no key' }] },
  });
  assert.deepEqual(a.list, [{ id: 'k1', kind: 'file', label: '견적서', check: '' }, { id: 'k2', kind: 'file', label: '참석 여부', check: '날짜' }]);
  assert.equal(a.source, 'claude');
  assert.deepEqual(a.marks, { 'foo.com\u0001k1': 'received' });
  assert.deepEqual(a.review.people, [{ key: 'foo.com', stamp: 's' }]);
  assert.equal(normalizeAsks({ list: [{ id: 'k1', label: ' ' }] }), null);
  assert.equal(normalizeAsks(null), null);
});
t('normalizeItem 은 일반 메일의 받을 것을 남기고, 자문 메일에는 붙이지 않는다(자문의 받을 서류는 자문 카드가 정본)', () => {
  assert.ok(hasAsks(item()));
  const c = normalizeItem({ id: 'C', to: [{ address: 'x@y.com' }], consult: { assignments: [{ address: 'x@y.com', topics: ['자문 1'] }] }, asks: { list: LIST } });
  assert.equal(c.asks, undefined);
  assert.equal(hasAsks(c), false);
  assert.equal(normalizeItem({ id: 'N' }).asks, undefined, '없으면 칸도 없다');
});
t('받을 것을 정한 메일은 받을 곳이 다 회신해도 갱신 창에 남는다(파일을 나중에 따로 보낸다 — sinceOf)', () => {
  const done = normalizeItem({ id: 'D', sentAt: at('2026-12-10'), to: [{ address: 'a@foo.com' }], expect: [{ key: 'foo.com', addresses: ['a@foo.com'], state: 'done' }] });
  const book = normalizeBook({ v: 2, items: [done] });
  assert.equal(sinceOf(book, Date.parse(at('2026-12-18'))), null, '받을 것이 없으면 다 받은 메일은 보지 않는다');
  const asked = normalizeBook({ v: 2, items: [{ ...done, asks: { list: LIST } }] });
  assert.equal(sinceOf(asked, Date.parse(at('2026-12-18'))), '2026-12-10T11:00:00Z');
});

console.log('글 다듬기 — 인용 떼기 · 가리기');
t('ownText — 회신이 인용한 내 원문(Original Message · From: · 보낸 사람: · On … wrote: · > 줄)은 뗀다', () => {
  assert.equal(ownText('참석합니다.\n\n-----Original Message-----\nFrom: 나\n참석 여부를 알려 주세요'), '참석합니다.');
  assert.equal(ownText('첨부합니다\n________________________________\n보낸 사람: 나'), '첨부합니다');
  assert.equal(ownText('네 가능합니다\nOn Mon, Dec 16, 2026 at 9:00 AM 나 <me@krs.co.kr> wrote:\n> 가능한 날짜'), '네 가능합니다');
  assert.equal(ownText('좋습니다\n> 인용\n끝'), '좋습니다\n끝');
  assert.equal(ownText('김철수님이 작성:\n원문'), '');
});
t('redact — 메일 주소와 여섯 자리가 넘는 번호는 가리고 날짜 꼴은 남긴다', () => {
  assert.equal(redact('연락처 010-1234-5678, a@b.com, 사업자 123-45-67890, 날짜 2026-12-20 14:00, 금액 1,500,000원'),
    '연락처 ***, ***, 사업자 ***, 날짜 2026-12-20 14:00, 금액 1,500,000원');
});
t('toAsks · nextAskId — 이름이 빈 것·같은 이름은 버리고 쓴 적 없는 id(k<n>)', () => {
  assert.equal(nextAskId(['k1', 'k7', 'x']), 'k8');
  assert.equal(nextAskId([]), 'k1');
  const list = toAsks([{ kind: 'content', label: '참석 여부' }, { label: '참석  여부' }, { kind: 'file', label: '견적서', check: '부가세 포함' }, { label: '' }], ['k3']);
  assert.deepEqual(list, [{ id: 'k4', kind: 'content', label: '참석 여부', check: '' }, { id: 'k5', kind: 'file', label: '견적서', check: '부가세 포함' }]);
});

console.log('세기 — 받을 곳마다 같은 목록(asks.js)');
t('askPeople — 제외한 곳은 빼고, 회신 전은 회신 대기, 회신이 왔는데 첨부가 없으면 파일은 미수신 · 내용은 검사 전', () => {
  const it = item({ replies: [reply('r2', 'bar.com', 'b@bar.com')], expect: [
    { key: 'foo.com', addresses: ['a@foo.com'], state: 'open' }, { key: 'bar.com', addresses: ['b@bar.com'], state: 'done', by: 'b@bar.com' },
    { key: 'qux.com', addresses: ['c@qux.com'], state: 'excluded', manual: true }] });
  const people = askPeople(it);
  assert.deepEqual(people.map((p) => p.key), ['foo.com', 'bar.com']);
  assert.deepEqual(people[0].rows.map((r) => r.state), ['waiting', 'waiting']);
  assert.deepEqual(people[1].rows.map((r) => r.state), ['missing', 'ready']);
  assert.equal(askText(askCounts(it)), '받을 것 0/4');
});
t('판정은 회신·첨부·목록이 같을 때만 보이고(stamp), 사람의 표시(marks)가 판정을 덮는다', () => {
  const base = item();
  const [p] = askPeople(base);
  const review = { people: [{ key: 'foo.com', stamp: p.stamp, checks: [{ id: 'k1', state: 'received', name: '사업자등록증.docx' }, { id: 'k2', state: 'missing' }], checkedAt: 1 }] };
  const checked = item({ asks: { list: LIST, review } });
  const [q] = askPeople(checked);
  assert.deepEqual(q.rows.map((r) => [r.state, r.name]), [['received', '사업자등록증.docx'], ['missing', '']]);
  assert.equal(q.received, 1);
  // 목록을 고치면 옛 판정은 보이지 않는다.
  const edited = item({ asks: { list: [...LIST, { id: 'k3', kind: 'file', label: '견적서' }], review } });
  assert.equal(askPeople(edited)[0].result, null);
  assert.equal(askPeople(edited)[0].stale, true);
  // 사람이 '받음' 으로 덮으면 그대로.
  const marked = item({ asks: { list: LIST, review, marks: { 'foo.com\u0001k2': 'received' } } });
  const [m] = askPeople(marked);
  assert.deepEqual(m.rows.map((r) => [r.state, r.manual, r.auto]), [['received', false, 'received'], ['received', true, 'missing']]);
  assert.equal(m.received, 2);
});
t('askStates — 회신이 온 곳은 받을 것을 다 받아야 완료, 그 전에는 검사 전·확인 필요·부족(자문 서류와 같은 stageOf), 손으로 완료로 표시한 곳은 완료', () => {
  const it = item();
  assert.deepEqual([...askStates(it)], [['foo.com', 'ready'], ['bar.com', 'open'], ['qux.com', 'excluded']]);
  const [p] = askPeople(it);
  const rv = (checks) => item({ asks: { list: LIST, review: { people: [{ key: 'foo.com', stamp: p.stamp, checks }] } } });
  assert.equal(askStates(rv([{ id: 'k1', state: 'received' }, { id: 'k2', state: 'review' }])).get('foo.com'), 'review');
  assert.equal(askStates(rv([{ id: 'k1', state: 'received' }, { id: 'k2', state: 'missing' }])).get('foo.com'), 'missing');
  assert.equal(askStates(rv([{ id: 'k1', state: 'received' }, { id: 'k2', state: 'received' }])).get('foo.com'), 'done');
  assert.equal(askStates(it, { checking: () => true }).get('foo.com'), 'checking');
  assert.equal(askStates(it, { failed: () => true }).get('foo.com'), 'failed');
  // 메일의 완료 — 받을 곳 모두가 받을 것을 다 받았거나 손으로 완료로 표시했을 때.
  assert.equal(askSummary(it).done, false);
  const manual = item({ expect: [
    { key: 'foo.com', addresses: ['a@foo.com'], state: 'done', manual: true }, { key: 'bar.com', addresses: ['b@bar.com'], state: 'done', manual: true }] });
  assert.deepEqual(askSummary(manual), { done: true, text: '받을 것 0/4' });
});

console.log('첨부 글 읽기 — 일반 문서(readDocs)');
await ta('docx·txt 는 글을, ZIP 은 한 겹 풀어 그 안의 것을, PDF·그림은 readText 로 — 못 읽은 것은 unread 와 알림, 번호는 가린다', async () => {
  const docx = docxOf({ blocks: [{ p: '사업자등록증' }, { p: '등록번호 123-45-67890' }] });
  const zip = pack([['안/견적서.txt', enc('견적 금액 1,000,000원')], ['__MACOSX/._x', enc('x')]]);
  const seen = [];
  const { documents, warnings } = await readDocs([
    { name: '사업자등록증.docx', bytes: docx },
    { name: '묶음.zip', bytes: zip },
    { name: '스캔.pdf', bytes: enc('%PDF') },
    { name: '깨진.docx', bytes: enc('not a zip') },
    { name: '없음.pdf', bytes: null },
  ], async (f) => { seen.push(f.name); return f.name === '스캔.pdf' ? '참석 확인서 2026-12-20' : ''; });
  assert.deepEqual(documents.map((d) => d.name), ['사업자등록증.docx', '견적서.txt', '스캔.pdf', '깨진.docx', '없음.pdf']);
  assert.match(documents[0].text, /사업자등록증 등록번호 \*\*\*/);
  assert.equal(documents[1].text, '견적 금액 1,000,000원');
  assert.equal(documents[2].text, '참석 확인서 2026-12-20');
  assert.deepEqual([documents[3].unread, documents[4].unread], [true, undefined], '바이트가 없던 것은 판독 불가가 아니다');
  assert.deepEqual(seen, ['스캔.pdf']);
  assert.deepEqual(warnings, ['깨진.docx — 내용을 읽지 못했습니다.']);
});

console.log('Claude 에 묻기 — 흉내');
await ta('suggestAsks — 제목·본문(인용 뗌·가림)·첨부 이름만 보내고, 답은 id 를 붙인 목록. 요청이 없는 메일은 빈 목록', async () => {
  let input = '';
  const list = await suggestAsks({
    subject: '[요청] 자료 요청', body: '사업자등록증 사본과 참석 여부를 알려 주세요. 문의 010-1234-5678\n-----Original Message-----\n지난 메일 원문',
    attachments: [{ name: '양식.xlsx' }, { name: 'logo.png', isInline: true }],
  }, { ask: async (x) => { input = x; return { asks: [{ kind: 'file', label: '사업자등록증 사본', check: null }, { kind: 'content', label: '참석 여부' }] }; }, used: ['k1'] });
  const sent = JSON.parse(input);
  assert.deepEqual(sent, { subject: '[요청] 자료 요청', body: '사업자등록증 사본과 참석 여부를 알려 주세요. 문의 ***', attachments: ['양식.xlsx'] });
  assert.deepEqual(list, [{ id: 'k2', kind: 'file', label: '사업자등록증 사본', check: '' }, { id: 'k3', kind: 'content', label: '참석 여부', check: '' }]);
  assert.deepEqual(await suggestAsks({ subject: '공지' }, { ask: async () => ({ asks: null }) }), []);
  await assert.rejects(suggestAsks({}, { ask: async () => 'x' }), /제안을 읽지 못했습니다/);
  await assert.rejects(suggestAsks({}, {}), /Claude 를 쓸 수 없습니다/);
});
await ta('checkAsks — 본문(id 1)·첨부(id 2~)를 보내고, 받음은 근거가 있을 때만(파일은 첨부, 내용은 본문·첨부), 읽지 못한 첨부로 받음이면 판독 불가', async () => {
  const [person] = askPeople(item());
  const docx = docxOf({ blocks: [{ p: '사업자등록증 2026-12-01 발급' }] });
  const files = [{ messageId: 'r1', attachmentId: 'x1', bytes: docx }];
  let input = null;
  const ask = (checks) => async (x) => { input = JSON.parse(x); return { checks }; };
  const r = await checkAsks(person, { files, body: '참석합니다.\n-----Original Message-----\n참석 여부를 알려 주세요' },
    { ask: ask([{ slot: 1, state: 'received', source: 2 }, { slot: 2, state: 'received', source: 1 }]), now: () => 5 });
  assert.deepEqual(input.requests, [{ slot: 1, kind: 'file', label: '사업자등록증 사본', check: '최근 3개월 안에 발급' }, { slot: 2, kind: 'content', label: '참석 여부', check: null }]);
  assert.deepEqual(input.documents.map((d) => [d.id, d.name]), [[1, '회신 본문'], [2, '사업자등록증.docx']]);
  assert.equal(input.documents[0].text, '참석합니다.', '인용한 원문(내 요청 문구)은 보내지 않는다');
  assert.deepEqual(r, { key: 'foo.com', stamp: person.stamp, checks: [{ id: 'k1', state: 'received', name: '사업자등록증.docx' }, { id: 'k2', state: 'received' }], checkedAt: 5, warnings: [] });
  // 근거 없는 받음(파일인데 본문을 근거로)은 확인 필요, 모르겠다는 확인 필요.
  const weak = await checkAsks(person, { files, body: '보냅니다' }, { ask: ask([{ slot: 1, state: 'received', source: 1 }, { slot: 2, state: 'review', source: 0 }]) });
  assert.deepEqual(weak.checks.map((c) => c.state), ['review', 'review']);
  // 읽지 못한 첨부를 근거로 받음이면 판독 불가, 덜 읽은 것이 있으면 미수신 대신 확인 필요.
  const unread = await checkAsks(person, { files: [{ messageId: 'r1', attachmentId: 'x1', bytes: enc('broken') }], body: '' },
    { ask: ask([{ slot: 1, state: 'received', source: 2 }, { slot: 2, state: 'missing', source: 0 }]) });
  assert.deepEqual(unread.checks.map((c) => c.state), ['unreadable', 'review']);
  assert.deepEqual(unread.warnings, ['사업자등록증.docx — 내용을 읽지 못했습니다.']);
  await assert.rejects(checkAsks(person, { files, body: 'x' }, { ask: ask([{ slot: 1, state: 'received', source: 9 }, { slot: 2, state: 'missing', source: 0 }]) }), /잘못된 항목/);
  await assert.rejects(checkAsks(person, { files, body: 'x' }, { ask: ask([{ slot: 1, state: 'received', source: 2 }]) }), /항목 수/);
});
await ta('checkAsks — 첨부가 없으면 파일은 이 PC 에서 미수신, 물을 것(내용)이 없으면 Claude 를 부르지 않는다', async () => {
  const it = item({ asks: { list: [LIST[0]] }, replies: [reply('r1', 'foo.com', 'a@foo.com')] });
  const [person] = askPeople(it);
  let called = 0;
  const r = await checkAsks(person, { files: [], body: '내일 보내겠습니다' }, { ask: async () => { called++; return { checks: [] }; } });
  assert.equal(called, 0);
  assert.deepEqual(r.checks, [{ id: 'k1', state: 'missing' }]);
});

console.log('sync — 받을 것 저장 · 사람 표시 · 등록의 메일마다 실패');
function fakeBook(initial) {
  let state = structuredClone(initial);
  let tail = Promise.resolve();
  return {
    get state() { return state; },
    async load() { return normalizeBook(structuredClone(state)); },
    update(fn) {
      const run = tail.then(async () => {
        const cur = normalizeBook(structuredClone(state));
        const out = await fn(cur);
        state = structuredClone(normalizeBook(out == null ? cur : out));
        return normalizeBook(structuredClone(state));
      });
      tail = run.catch(() => {});
      return run;
    },
  };
}
const nullVault = { putBody: async () => {}, putFile: async () => {}, bodies: async () => [], files: async () => [], removeItem: async () => ({}) };
await ta('saveAsks — 일반 메일에만, 빈 목록이면 받을 것을 지우고, 목록에서 빠진 항목의 사람 표시는 지운다. markAsk·saveAskReview', async () => {
  const consultItem = { id: 'C', to: [{ address: 'x@y.com' }], expect: [{ key: 'addr:x@y.com', addresses: ['x@y.com'] }], consult: { assignments: [{ address: 'x@y.com', topics: ['자문 1'] }] } };
  const book = fakeBook({ v: 2, items: [item(), consultItem] });
  const sync = createSync({ outlook: {}, book, vault: nullVault, now: () => Date.parse(at('2026-12-18')) });
  let it = await sync.markAsk('M1', 'foo.com', 'k2', 'received');
  assert.deepEqual(it.asks.marks, { 'foo.com\u0001k2': 'received' });
  assert.equal((await sync.markAsk('M1', 'nope.com', 'k2', 'received')).asks.marks['nope.com\u0001k2'], undefined, '없는 받을 곳은 받지 않는다');
  it = await sync.saveAsks('M1', [LIST[0], { id: 'k3', kind: 'content', label: '가능한 날짜', check: '' }], { source: 'manual' });
  assert.deepEqual(it.asks.list.map((a) => a.id), ['k1', 'k3']);
  assert.equal(it.asks.source, 'manual');
  assert.equal(it.asks.savedAt, '2026-12-18T12:00:00Z');
  assert.equal(it.asks.marks, undefined, '빠진 k2 의 표시는 지운다');
  it = await sync.markAsk('M1', 'foo.com', 'k1', 'missing');
  it = await sync.markAsk('M1', 'foo.com', 'k1', null);
  assert.equal(it.asks.marks, undefined, '풀면 판정대로');
  it = await sync.saveAskReview('M1', { people: [{ key: 'foo.com', stamp: 's', checks: [] }] });
  assert.deepEqual(it.asks.review, { people: [{ key: 'foo.com', stamp: 's', checks: [] }] });
  const c = await sync.saveAsks('C', LIST);
  assert.equal(c.asks, undefined, '자문 메일의 받을 서류는 메일 탭에서 정하지 않는다');
  it = await sync.saveAsks('M1', []);
  assert.equal(it.asks, undefined, '빈 목록이면 받을 것 없음');
  assert.equal(await sync.saveAsks('없음', LIST), null);
});
t('askAuto — 꼴(읽은 메일 · 결과 · 까닭은 실패에만 · 사람), 자문에는 붙지 않는다; askAutoDue · armAskAuto · mergeAsks(2026-12-18)', () => {
  assert.equal(normalizeAskAuto(null), null);
  assert.deepEqual(normalizeAskAuto({ read: ['a', 'a', '', null], state: 'made', at: 'x', error: '실패가 아니면 남지 않음', human: 'yes' }), { read: ['a'], state: 'made', at: 'x' });
  assert.deepEqual(normalizeAskAuto({ read: ['a'], state: 'failed', error: '  CLI   없음 ', human: true }), { read: ['a'], state: 'failed', error: 'CLI 없음', human: true });
  assert.deepEqual(normalizeAskAuto({ state: '모름' }), { read: [] });
  assert.equal(normalizeItem({ id: 'C', consult: { assignments: [] }, askAuto: { read: [] } }).askAuto, undefined, '자문 메일의 받을 서류는 자문에서 정한다');
  // 읽을 차례 — 읽지 않은 원 메일·더한 메일. 사람이 정했거나·실패했거나·닫았거나·표시가 없으면 없음.
  const m = item({ askAuto: { read: [] }, followups: [{ id: 'F1' }] });
  assert.deepEqual(askAutoDue(m), ['M1', 'F1']);
  assert.deepEqual(askAutoDue({ ...m, askAuto: { read: ['M1'] } }), ['F1']);
  assert.deepEqual(askAutoDue({ ...m, askAuto: { read: [], human: true } }), []);
  assert.deepEqual(askAutoDue({ ...m, askAuto: { read: [], state: 'failed' } }), [], '실패는 저절로 다시 묻지 않는다');
  assert.deepEqual(askAutoDue({ ...m, closed: true }), []);
  assert.deepEqual(askAutoDue(item()), [], '표시 없는 옛 항목');
  // 메일을 더하면 — 실패 표시는 풀고(더한 메일과 함께 다시 묻는다), 사람이 정한 목록이면 그대로.
  assert.deepEqual(armAskAuto({ ...m, askAuto: { read: ['M1'], state: 'failed', error: 'x' } }).askAuto, { read: ['M1'] });
  assert.deepEqual(armAskAuto({ ...m, askAuto: { read: ['M1'], state: 'made' } }).askAuto, { read: ['M1'], state: 'made' });
  const human = { ...m, askAuto: { read: [], human: true } };
  assert.equal(armAskAuto(human), human);
  const old = item();
  assert.equal(armAskAuto(old), old, '표시 없이 받을 것이 있는 옛 항목은 사람이 저장한 것');
  const { asks: _a, ...bare } = item();
  assert.deepEqual(armAskAuto(bare).askAuto, { read: [] }, '표시도 받을 것도 없는 옛 항목은 메일을 더하면 읽는다');
  assert.deepEqual(askAutoDue(armAskAuto(normalizeItem({ ...bare, followups: [{ id: 'F1' }] }))), ['M1', 'F1'],
    '아직 목록이 없으니 원 메일과 더한 메일을 함께 읽는다(fable·astra 협의 2026-12-18 — 옛 항목은 한꺼번에 만들지 않고 메일을 더할 때만)');
  assert.deepEqual(askAutoDue(normalizeItem({ ...bare, followups: [{ id: 'F1' }] })), [], '메일을 더하기 전의 옛 항목은 저절로 만들지 않는다');
  // 더하기만 — 있던 줄은 그대로, 같은 이름(빈칸 무시)은 건너뛰고, 겹치거나 틀린 id 는 새로.
  const merged = mergeAsks(LIST, [{ id: 'k1', kind: 'content', label: '참석  여부' }, { id: 'k1', kind: 'file', label: '견적서' }, { id: 'bad id', kind: 'x', label: '통장 사본' }, { label: '' }]);
  assert.equal(merged.added, 2);
  assert.deepEqual(merged.list.slice(0, 2), LIST);
  assert.deepEqual(merged.list.slice(2), [{ id: 'k3', kind: 'file', label: '견적서', check: '' }, { id: 'k4', kind: 'file', label: '통장 사본', check: '' }]);
});
await ta('autoAsks — Claude 가 만든 목록을 저장을 누르지 않아도 바로 둔다(source claude, 있던 줄에 더하기만) · 받을 것 없음 · 실패와 까닭 · 사람이 저장한 뒤에는 쓰지 않는다; saveAsks 는 사람의 목록(askAuto.human · edited)', async () => {
  const { asks: _a, ...bare } = item();
  const book = fakeBook({ v: 2, items: [{ ...bare, askAuto: { read: [] } }, { ...bare, id: 'M2', askAuto: { read: [] } }, { ...bare, id: 'M3' }] });
  const sync = createSync({ outlook: {}, book, vault: nullVault, now: () => Date.parse(at('2026-12-18')) });
  const AT = '2026-12-18T12:00:00Z';
  let it = await sync.autoAsks('M1', { list: [LIST[0]], read: ['M1'] });
  assert.deepEqual([it.asks.list, it.asks.source, it.asks.savedAt], [[LIST[0]], 'claude', AT]);
  assert.deepEqual(it.askAuto, { read: ['M1'], state: 'made', at: AT });
  // 더한 메일을 읽은 것 — 같은 이름은 건너뛰고 없는 것만 더한다.
  it = await sync.autoAsks('M1', { list: [{ id: 'k2', kind: 'file', label: '사업자등록증  사본' }, LIST[1]], read: ['F1'] });
  assert.deepEqual(it.asks.list, LIST);
  assert.deepEqual(it.askAuto.read, ['M1', 'F1']);
  // 받을 것 없음 — 빈 목록 그대로, 그렇다는 표시.
  it = await sync.autoAsks('M2', { list: [], read: ['M2'] });
  assert.equal(it.asks, undefined);
  assert.deepEqual(it.askAuto, { read: ['M2'], state: 'none', at: AT });
  // 실패 — 목록은 그대로, 읽은 메일로 치지 않는다.
  it = await sync.autoAsks('M2', { read: ['F2'], error: 'Claude CLI 없음' });
  assert.deepEqual(it.askAuto, { read: ['M2'], state: 'failed', at: AT, error: 'Claude CLI 없음' });
  // 표시 없는 옛 항목에는 쓰지 않는다.
  it = await sync.autoAsks('M3', { list: [LIST[0]], read: ['M3'] });
  assert.deepEqual([it.asks, it.askAuto], [undefined, undefined]);
  // 사람이 저장하면 그 뒤로는 Claude 가 쓰지 않는다 — 비워도 그대로.
  it = await sync.saveAsks('M1', [LIST[1]], { source: 'claude', edited: true });
  assert.deepEqual([it.asks.list, it.asks.edited, it.askAuto.human], [[LIST[1]], true, true]);
  it = await sync.autoAsks('M1', { list: [LIST[0]], read: ['F9'] });
  assert.deepEqual([it.asks.list, it.askAuto.read], [[LIST[1]], ['M1', 'F1']]);
  it = await sync.saveAsks('M1', []);
  assert.deepEqual([it.asks, it.askAuto.human], [undefined, true]);
  assert.equal((await sync.autoAsks('M1', { list: [LIST[0]], read: ['F9'] })).asks, undefined);
  // 직접 적은 목록(source manual)에는 edited 가 붙지 않는다.
  it = await sync.saveAsks('M2', [LIST[0]], { source: 'manual', edited: true });
  assert.deepEqual([it.asks.source, it.asks.edited, it.askAuto.human], ['manual', undefined, true]);
  assert.equal(await sync.autoAsks('없음', { list: [LIST[0]] }), null);
});
await ta('register — 보낸 편지함에서 찾지 못한 메일·통째 실패는 메일마다 까닭(failed)으로 돌려준다(등록 대화가 줄마다 보인다)', async () => {
  const book = fakeBook({ v: 2, items: [] });
  const sent = { id: 'S1', subject: '자료 요청', sentAt: at('2026-12-16'), from: { address: 'me@krs.co.kr' }, to: [{ address: 'a@foo.com' }] };
  const api = { fetchDetails: async (ids) => ids.filter((id) => id === 'S1').map(() => sent), attachmentMeta: async () => [], downloadAll: async () => ({ files: [] }) };
  let down = false;
  const outlook = { run: async (fn) => { if (down) throw Object.assign(new Error('서버가 꺼져 있습니다'), { kind: 'offline' }); return fn(api); } };
  const sync = createSync({ outlook, book, vault: nullVault, now: () => Date.parse(at('2026-12-18')) });
  const r = await sync.register(['S1', 'GONE']);
  assert.deepEqual(r.added.map((x) => x.id), ['S1']);
  assert.deepEqual(r.added[0].askAuto, { read: [] }, '등록한 일반 메일은 Claude 가 받을 것을 저절로 만들 차례(2026-12-18)');
  assert.deepEqual(r.failed, [{ id: 'GONE', message: '보낸 편지함에서 이 메일을 찾지 못했습니다(지웠거나 임시 보관 메일)' }]);
  assert.deepEqual(r.errors, ['보낸 메일을 찾지 못했습니다: GONE']);
  down = true;
  const r2 = await sync.register(['S1', 'S2']);
  assert.deepEqual(r2.skipped, ['S1']);
  assert.deepEqual(r2.failed, [{ id: 'S2', message: '서버가 꺼져 있습니다' }]);
  assert.equal(r2.error.kind, 'offline');
});

console.log(`\n${pass} passed`);
