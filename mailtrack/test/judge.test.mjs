// 회신의 수락·거부 판정(judge.js · match.js judgeReply)과 여러 통으로 나눠 받은 자문 서류(consult.js) — 2026-12-18 사용자 지정:
// "확인 필요는 수신하면 열어서 사용자의 필요 요구사항을 만족했는지 확인 하고 LLM이 결정하도록 해줘" · "2건 이성의 메일을 수락해서 자료를 나눠받는 경우도 고려해줘".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip } from '../../src/zip.js';
import { normalizeBook } from '../model.js';
import { judgeReply, setReview } from '../match.js';
import { createJudge, judgeInput, judgeLine, judgeable, readVerdict, ruleVerdict, wantedOf, JUDGE_FAILED, JUDGE_UNREAD } from '../judge.js';
import { checkConsult, consultPeople, consultStates, consultSummary } from '../consult.js';
import { opinionDocx } from './fixtures/opinion.mjs';

const ME = 'me@krs.co.kr';
const A = 'park@example.org';
const topics = ['선적 전 점검', '화재 예방', '소화 설비', '해상 실증'];
const sentAt = '2026-12-10T01:00:00Z';
const reply = (id, receivedAt, extra = {}) => ({
  id, from: { name: '가상 위원', address: A }, key: `addr:${A}`, receivedAt, subject: 'RE: [서면 자문 요청] 화재 예방 외 3건', conversationId: 'c1',
  hasAttachments: true, kind: 'reply', score: 3, counted: true, manual: false, attachments: [], bodyStored: true, webLink: '', review: 'pending', reviewedAt: '', ...extra,
});
const consultBook = (replies = []) => normalizeBook({ me: ME, items: [{
  id: 'S', subject: '[서면 자문 요청] 화재 예방 외 3건', sentAt, from: { address: ME }, to: [{ name: '', address: A }],
  consult: { requestedAt: 1, assignments: [{ address: A, topics }] },
  expect: [{ key: `addr:${A}`, kind: 'address', label: A, addresses: [A], state: replies.length ? 'done' : 'open' }],
  replies,
}] });
const mailBook = (extra = {}) => normalizeBook({ me: ME, items: [{
  id: 'M', subject: '견적서 회신 부탁', sentAt, from: { address: ME }, to: [{ name: '', address: 'kim@foo.com' }],
  expect: [{ key: 'foo.com', kind: 'domain', label: 'foo.com', addresses: ['kim@foo.com'], state: 'done' }],
  replies: [{ ...reply('r1', '2026-12-11T01:00:00Z'), from: { address: 'kim@foo.com' }, key: 'foo.com', subject: 'RE: 견적서 회신 부탁' }],
  ...extra,
}] });

test('judgeReply — 정한 것을 judge 에 적고 확인 상태를 정한다. 사람이 정한 것·이미 정한 것은 덮지 않고, requireAccept 면 제안만, 사람은 뒤집을 수 있다', () => {
  const it = mailBook().items[0];
  const ok = { decision: 'accepted', reason: 'asked', covers: ['견적서'], by: 'claude', rules: 1 };
  const a = judgeReply(it, 'r1', ok, { now: Date.parse('2026-12-11T02:00:00Z') });
  const r = a.replies[0];
  assert.equal(r.review, 'accepted');
  assert.equal(r.counted, true);
  assert.equal(r.manual, false, '사람이 뒤집을 수 있게 수동 표시는 하지 않는다');
  assert.deepEqual(r.judge, { decision: 'accepted', reason: 'asked', covers: ['견적서'], by: 'claude', at: '2026-12-11T02:00:00Z', rules: 1, applied: true, error: '' });
  assert.equal(judgeReply(a, 'r1', { decision: 'rejected', reason: 'unrelated' }), a, '이미 정한 회신은 그대로');
  // 거부 — 세지 않고 그 받을 곳은 다시 기다림.
  const b = judgeReply(it, 'r1', { decision: 'rejected', reason: 'unrelated', by: 'claude', rules: 1 });
  assert.equal(b.replies[0].review, 'rejected');
  assert.equal(b.replies[0].counted, false);
  assert.equal(b.expect[0].state, 'open');
  // 사람이 뒤집는다 — 수동으로 정한 것이 되고 판정 기록은 남는다. 다시 판정해도 덮지 않는다.
  const c = setReview(b, 'r1', 'accepted');
  assert.equal(c.replies[0].review, 'accepted');
  assert.equal(c.replies[0].manual, true);
  assert.equal(c.replies[0].judge.decision, 'rejected');
  const manual = { ...it, replies: it.replies.map((x) => ({ ...x, manual: true })) };
  assert.equal(judgeReply(manual, 'r1', ok), manual, '사람이 손댄 회신은 덮지 않는다');
  // requireAccept — 제안만 적고 확인 필요로 둔다.
  const d = judgeReply({ ...it, replies: it.replies.map((x) => ({ ...x, counted: false })) }, 'r1', ok, { apply: false });
  assert.equal(d.replies[0].review, 'pending');
  assert.equal(d.replies[0].counted, false);
  assert.equal(d.replies[0].judge.applied, false);
  assert.equal(judgeLine(d.replies[0]).state, 'suggested');
  // 정하지 못함 — 까닭만 적고 확인 필요로 남는다.
  const e = judgeReply(it, 'r1', { decision: '', error: JUDGE_FAILED });
  assert.equal(e.replies[0].review, 'pending');
  assert.equal(judgeLine(e.replies[0]).text, `Claude 판정 — 정하지 못함: ${JUDGE_FAILED}`);
  // 메일 보안 알림은 정하지 않는다.
  const held = { ...it, replies: it.replies.map((x) => ({ ...x, via: 'block' })) };
  assert.equal(judgeReply(held, 'r1', ok), held);
  // 후보를 수락하면 회신으로 센다.
  const cand = judgeReply({ ...it, replies: it.replies.map((x) => ({ ...x, kind: 'candidate', counted: false })) }, 'r1', ok);
  assert.equal(cand.replies[0].kind, 'reply');
  assert.equal(cand.replies[0].counted, true);
});

test('judgeInput — 자문은 위원의 받을 서류, 받을 것이 있으면 받을 것, 없으면 보낸 메일의 요청. 인용·주소·긴 숫자는 보내지 않는다', () => {
  const c = consultBook([reply('one', '2026-12-11T01:00:00Z', { attachments: [{ id: 'a', name: '이력서_가상인.pdf' }] })]).items[0];
  const input = JSON.parse(judgeInput(c, c.replies[0], { body: '서류 보냅니다. 연락처 010-1234-5678 park@example.org\n-----Original Message-----\nFrom: me\n신분증 사본을 보내 주세요', sent: '보낸 본문' }));
  assert.deepEqual(input.wanted.map((w) => w.label), ['자문의견서 1 · 선적 전 점검', '자문의견서 2 · 화재 예방', '자문의견서 3 · 소화 설비', '자문의견서 4 · 해상 실증', '신분증 사본', '통장 사본', '개인정보 이용 동의서', '이력서']);
  assert.equal(input.request.body, undefined, '바란 것이 있으면 보낸 본문은 보내지 않는다');
  assert.equal(input.reply.body, '서류 보냅니다. 연락처 *** ***', '내가 보낸 인용은 떼고 번호·주소는 가린다');
  assert.deepEqual(input.reply.attachments, ['이력서_가상인.pdf']);
  assert.equal(input.earlier, 0);
  assert.doesNotMatch(JSON.stringify(input), /example\.org|5678|신분증 사본을 보내/);
  const m = mailBook().items[0];
  const plain = JSON.parse(judgeInput(m, m.replies[0], { body: '견적서 첨부합니다', sent: '견적서를 12월 20일까지 보내 주세요. 문의 02-123-45678' }));
  assert.deepEqual(plain.wanted, []);
  assert.equal(plain.request.body, '견적서를 12월 20일까지 보내 주세요. 문의 ***');
  const withAsks = mailBook({ asks: { list: [{ id: 'k1', kind: 'file', label: '견적서', check: '부가세 포함' }] } }).items[0];
  assert.deepEqual(wantedOf(withAsks, withAsks.replies[0]), [{ kind: 'file', label: '견적서', check: '부가세 포함' }]);
});

test('readVerdict·ruleVerdict — 판정 코드와 까닭이 맞아야 받고, 담은 것은 우리 목록의 이름으로. 자동 회신·배달 실패는 묻지 않고 거부', () => {
  const wanted = [{ label: '이력서' }, { label: '동의서' }, { label: '통장 사본' }];
  assert.deepEqual(readVerdict({ decision: 'accept', reason: 'partial', covers: [{ slot: 3 }, { slot: 1 }, { slot: 1 }] }, wanted),
    { decision: 'accepted', reason: 'partial', covers: ['이력서', '통장 사본'], by: 'claude', rules: 1, error: '' });
  assert.equal(readVerdict({ decision: 'unsure', reason: 'unclear' }, wanted).decision, '');
  assert.equal(readVerdict({ decision: 'reject', reason: 'empty', covers: [] }, wanted).decision, 'rejected');
  for (const bad of [{ decision: 'accept', reason: 'auto' }, { decision: 'reject', reason: 'ndr' }, { decision: 'yes', reason: 'asked' }, { decision: 'accept', reason: 'asked', covers: [{ slot: 4 }] }, null]) {
    assert.throws(() => readVerdict(bad, wanted), (e) => e.message === JUDGE_UNREAD, JSON.stringify(bad));
  }
  assert.equal(ruleVerdict({ kind: 'auto' }).reason, 'auto');
  assert.equal(ruleVerdict({ kind: 'ndr' }).decision, 'rejected');
  assert.equal(ruleVerdict({ kind: 'reply' }), null);
  const it = mailBook().items[0];
  assert.equal(judgeable(it, it.replies[0]), true);
  assert.equal(judgeable(it, { ...it.replies[0], key: null }), false, '받을 곳을 모르는 회신은 사람이 연결한다');
  assert.equal(judgeable(it, { ...it.replies[0], key: null, kind: 'auto' }), true, '자동 회신은 받을 곳이 없어도 규칙으로');
  assert.equal(judgeable({ ...it, closed: true }, it.replies[0]), false);
});

/** 장부 흉내 — sync.judge·bodies 만. */
function fakeSync(book) {
  let b = book;
  return {
    book: () => b,
    items: () => b.items,
    bodies: async () => [{ messageId: 'r1', contentType: 'html', content: '<p>견적서 첨부합니다</p>' }],
    judge: async (itemId, replyId, verdict) => {
      b = { ...b, items: b.items.map((it) => (it.id === itemId ? judgeReply(it, replyId, verdict, { now: 0 }) : it)) };
      return b.items.find((it) => it.id === itemId);
    },
  };
}
const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(ok()); };

test('createJudge — 그릴 때 정할 회신을 Claude 에 한 번씩 묻고(자동 회신은 규칙으로), 실패하면 까닭을 적고 되풀이하지 않는다. Claude 가 없으면 아무것도 하지 않는다', async () => {
  const base = mailBook().items[0];
  const s = fakeSync(normalizeBook({ me: ME, items: [{ ...base, replies: [...base.replies, { ...base.replies[0], id: 'r2', kind: 'auto', counted: false, subject: '자동 회신: 부재 중' }] }] }));
  const asked = [];
  let fail = false;
  const lock = { active: '' };
  const logs = [];
  const j = createJudge({ sync: s, items: s.items, lock, htmlToText: (h) => h.replace(/<[^>]+>/g, ''), log: (...a) => logs.push(a),
    ask: async (input) => { asked.push(JSON.parse(input)); if (fail) throw new Error('원문'); return { decision: 'accept', reason: 'answer', covers: [] }; } });
  assert.equal(j.judging(s.items()[0], s.items()[0].replies[0]), true, '정할 회신은 정하는 중으로 보인다');
  j.auto();
  await until(() => !lock.active && s.items()[0].replies.every((r) => r.review !== 'pending'));
  const [r1, r2] = s.items()[0].replies;
  assert.equal(r1.review, 'accepted');
  assert.equal(judgeLine(r1).text, 'Claude 판정 — 수락: 요청에 답한 회신');
  assert.equal(r2.review, 'rejected');
  assert.equal(judgeLine(r2).text, '자동 판정 — 거부: 자동 응답·부재 안내');
  assert.equal(asked.length, 1, '자동 회신은 묻지 않는다');
  assert.equal(asked[0].reply.body, '견적서 첨부합니다', '본문은 HTML 을 뗀 글자');
  assert.deepEqual(logs[0].slice(0, 3), ['mail', true, '회신 저절로 판정']);
  // 실패 — 확인 필요로 남기고 까닭(이 PC 의 글)을 적는다. 같은 세션에서 저절로 다시 묻지 않는다.
  const s2 = fakeSync(mailBook());
  fail = true;
  const j2 = createJudge({ sync: s2, items: s2.items, lock, ask: async () => { asked.push('x'); throw new Error('원문 오류'); } });
  j2.auto();
  await until(() => !lock.active && s2.items()[0].replies[0].judge);
  assert.equal(s2.items()[0].replies[0].review, 'pending');
  assert.equal(s2.items()[0].replies[0].judge.error, JUDGE_FAILED);
  const n = asked.length;
  j2.auto();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(asked.length, n, '실패한 회신을 저절로 되풀이하지 않는다');
  // Claude 가 없으면 정하지 않는다(사람이 지금처럼 수락·거부).
  const s3 = fakeSync(mailBook());
  const j3 = createJudge({ sync: s3, items: s3.items, lock });
  j3.auto();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(s3.items()[0].replies[0].judge, undefined);
  assert.equal(j3.judging(s3.items()[0], s3.items()[0].replies[0]), false);
});

/* ------------------------------------------------------------ 여러 통으로 나눠 받기 */

const readText = async (f) => new TextDecoder().decode(f.bytes);
const personal = {
  '신분증 사본_가상인.pdf': '주민등록증 가상인 010101-1234567',
  '통장 사본_가상인.pdf': '은행 예금주 가상인 계좌번호 111-123-456789',
  '개인정보 이용 동의서_가상인.txt': '개인정보 이용 동의서 성명:가상인 동의합니다.',
  '이력서_가상인.txt': '전문가 이력서 성명:가상인 소속:가상회사',
};

test('두 통으로 나눠 보낸 서류 — 첫 통 2/8, 둘째 통 나머지. 둘 다 수락되고 자문 서류 8/8·완료, 첫 통의 수신 서류는 미수신으로 돌아가지 않는다', async () => {
  // 첫 통: 동의서·이력서만(백준식 캡처처럼 서류 2/8).
  const first = reply('one', '2026-12-17T01:00:00Z', { attachments: [{ id: 'a1', name: '자문 서류_가상인.zip', stored: true }] });
  let item = consultBook([first]).items[0];
  const files = [{ messageId: 'one', attachmentId: 'a1', bytes: buildZip(['개인정보 이용 동의서_가상인.txt', '이력서_가상인.txt'].map((name) => ({ name, data: personal[name] }))) }];
  // Claude 판정 — 동의서·이력서를 담은 회신(일부)이라 수락.
  const verdict1 = readVerdict({ decision: 'accept', reason: 'partial', covers: [{ slot: 7 }, { slot: 8 }] }, wantedOf(item, item.replies[0]));
  item = judgeReply(item, 'one', verdict1, { now: Date.parse('2026-12-17T01:05:00Z') });
  assert.equal(item.replies[0].review, 'accepted');
  assert.deepEqual(item.replies[0].judge.covers, ['개인정보 이용 동의서', '이력서']);
  const [p1] = consultPeople(item);
  const r1 = await checkConsult(p1, files, { readText, now: () => 1, ask: async (input) => {
    const { documents } = JSON.parse(input);
    assert.equal(documents.length, 2);
    return { checks: Array.from({ length: 8 }, (_, i) => ({ slot: i + 1, state: i === 6 || i === 7 ? 'received' : 'missing', source: i === 6 ? 1 : i === 7 ? 2 : 0 })) };
  } });
  item = { ...item, consult: { ...item.consult, review: { people: [r1] } } };
  assert.equal(consultSummary(item).text, '자문 서류 2/8');
  assert.equal(consultStates(item).get(`addr:${A}`), 'missing', '서류 부족');
  assert.deepEqual(r1.origins.slice(6), [{ messageId: 'one', attachmentId: 'a1' }, { messageId: 'one', attachmentId: 'a1' }], '줄마다 어느 회신의 첨부인지');

  // 둘째 통: 의견서 넷 + 신분증·통장 사본(같은 대화의 두 번째 회신 — 이미 완료인 곳에도 이어진다).
  const second = reply('two', '2026-12-18T01:00:00Z', { attachments: [{ id: 'b1', name: '나머지 서류.zip', stored: true }] });
  item = { ...item, replies: [...item.replies, second] };
  // 다시 검사하기 전에도 첫 통의 수신 서류는 수신 그대로(재확인 필요 표시와 함께).
  const stale = consultPeople(item)[0];
  assert.ok(stale.stale);
  assert.deepEqual(stale.rows.slice(6).map((r) => r.state), ['received', 'received']);
  const verdict2 = readVerdict({ decision: 'accept', reason: 'asked', covers: [1, 2, 3, 4, 5, 6].map((slot) => ({ slot })) }, wantedOf(item, second));
  item = judgeReply(item, 'two', verdict2, { now: Date.parse('2026-12-18T01:05:00Z') });
  assert.equal(item.replies[1].review, 'accepted');
  const files2 = [...files, { messageId: 'two', attachmentId: 'b1', bytes: buildZip([
    ...topics.map((title, i) => ({ name: `자문${i + 1}.docx`, data: opinionDocx(i + 1, { title }) })),
    ...['신분증 사본_가상인.pdf', '통장 사본_가상인.pdf'].map((name) => ({ name, data: personal[name] })),
  ]) }];
  const [p2] = consultPeople(item);
  assert.deepEqual(p2.attachments.map((a) => a.messageId), ['one', 'two'], '수락한 두 회신의 첨부를 합쳐 읽는다');
  // Claude 가 둘째 검사에서 첫 통의 서류를 미수신으로 답해도(합친 것 가운데 못 짚음) 첫 통의 수신은 그대로다.
  const r2 = await checkConsult(p2, files2, { readText, now: () => 2, prior: r1, ask: async (input) => {
    const { documents } = JSON.parse(input);
    assert.equal(documents.length, 8);
    return { checks: Array.from({ length: 8 }, (_, i) => ({ slot: i + 1, state: i < 6 ? 'received' : 'missing', source: i < 6 ? i + 3 : 0 })) };
  } });
  assert.ok(r2.checks.every((c) => c.state === 'received'), JSON.stringify(r2.checks));
  item = { ...item, consult: { ...item.consult, review: { people: [r2] } } };
  assert.deepEqual(consultSummary(item), { done: true, text: '자문 서류 8/8' });
  assert.equal(consultStates(item).get(`addr:${A}`), 'done', '상태가 완료(서류 모두 수신)');
  // 줄 밑에 어느 회신의 서류인지 — 회신이 둘 이상이면 그 회신의 받은 때.
  const rows = consultPeople(item)[0].rows;
  assert.equal(rows[0].at, '2026-12-18T01:00:00Z');
  assert.equal(rows[7].at, '2026-12-17T01:00:00Z');
  // 둘째 통을 거부하면 그 첨부는 빠지고 첫 통의 둘만 남는다.
  const rejected = setReview(item, 'two', 'rejected');
  assert.deepEqual(consultPeople(rejected)[0].attachments.map((a) => a.messageId), ['one']);
  assert.equal(consultPeople(rejected)[0].received, 2);
});

test('같은 서류가 두 통에 오면 뒤에 온 것을 쓴다 — 의견서·신분증 사본', async () => {
  const one = reply('one', '2026-12-17T01:00:00Z', { attachments: [{ id: 'a1', name: '첫 통.zip', stored: true }] });
  const two = reply('two', '2026-12-18T01:00:00Z', { attachments: [{ id: 'b1', name: '둘째 통.zip', stored: true }] });
  const item = consultBook([one, two]).items[0];
  const [p] = consultPeople(item);
  const files = [
    { messageId: 'one', attachmentId: 'a1', bytes: buildZip([{ name: '자문1_처음.docx', data: opinionDocx(1, { title: topics[0] }) }, { name: '신분증 사본_옛.pdf', data: '흐림' }]) },
    { messageId: 'two', attachmentId: 'b1', bytes: buildZip([{ name: '자문1_고침.docx', data: opinionDocx(1, { title: topics[0], sign: '' }) }, { name: '신분증 사본_새.pdf', data: '흐림' }]) },
  ];
  const r = await checkConsult(p, files, { readText, now: () => 1, ask: async () => ({ checks: Array.from({ length: 8 }, (_, i) => ({ slot: i + 1, state: 'missing', source: 0 })) }) });
  assert.deepEqual(r.checks[0], { state: 'review', name: '자문1_고침.docx', note: '서명 없음' }, '뒤에 온 의견서 — 서명이 빠졌으면 확인 필요와 그 까닭');
  assert.deepEqual(r.checks[4], { state: 'received', name: '신분증 사본_새.pdf' });
  assert.deepEqual(r.origins[0], { messageId: 'two', attachmentId: 'b1' });
});

test('패널 — 회신 카드에 "Claude 판정 — 수락: 까닭", 정하지 못한 회신은 까닭과 다시 판정 단추, 그 받을 곳과 목록 둘째 줄은 같은 확인 필요', async (t) => {
  const { JSDOM } = await import('jsdom');
  const { createMailPanel } = await import('../panel.js');
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const base = mailBook().items[0];
  const item = judgeReply({ ...base, replies: [...base.replies, { ...base.replies[0], id: 'r2', subject: 'RE: 견적서 회신 부탁 (2)' }] }, 'r1',
    { decision: 'accepted', reason: 'partial', covers: ['견적서'], by: 'claude', rules: 1 }, { now: 0 });
  let book = normalizeBook({ me: ME, settings: { autoRefreshMin: 0 }, items: [item] });
  const sync = {
    book: () => book, load: async () => book, probe: async () => ({ ok: true, has: {}, tools: [], missing: [] }), refresh: async () => ({ ok: true, fetched: 0, linked: 0 }),
    bodies: async () => [], files: async () => [],
    judge: async (id, rid, v) => { book = { ...book, items: book.items.map((x) => (x.id === id ? judgeReply(x, rid, v, { now: 0 }) : x)) }; return book.items[0]; },
  };
  let calls = 0;
  const g = (id) => window.document.getElementById(id);
  // 첫 물음은 실패(CLI 없음 따위) — 확인 필요로 남고 까닭이 보인다. 단추로 다시 물으면 거부로 정해진다.
  const p = createMailPanel({ root: g('mail'), $: g, sync, logEvent: () => {}, askMailReply: async () => {
    if (++calls === 1) throw new Error('원문 오류');
    return { decision: 'reject', reason: 'empty', covers: [] };
  } });
  t.after(() => { p.hide(); window.close(); });
  p.wire();
  await p.show();
  const card = () => g('mtList').querySelector('.mt-item');
  assert.equal(card().querySelectorAll('.mt-key.checking').length, 1, '정하는 동안 그 받을 곳은 검사 중');
  await until(() => book.items[0].replies[1].judge?.error === JUDGE_FAILED);
  await until(() => /확인 필요 1/.test(card().querySelector('.mt-item-meta').textContent));
  assert.equal(card().querySelectorAll('.mt-key.review').length, 1, '둘째 줄의 확인 필요 1 과 같은 받을 곳 하나');
  assert.match(card().querySelector('.mt-key.review').title, /정하지 않은 회신 1통 — Claude 판정 — 정하지 못함: Claude CLI 가 답하지 못했습니다/);
  assert.match(g('mtSummary').textContent, /확인 필요 1/);
  card().querySelector('.mt-item-open').click();
  const reply = (id) => g('mtReplies').querySelector(`[data-reply="${id}"]`);
  assert.equal(reply('r1').querySelector('.mt-judge').textContent, 'Claude 판정 — 수락: 바란 것 가운데 일부를 담은 회신(견적서) — 수락·거부로 바꿀 수 있습니다');
  assert.equal(reply('r1').querySelector('.mt-chip.judged').textContent, '수락 · Claude');
  assert.ok(reply('r1').querySelector('[data-state="rejected"]'), '사람은 거부로 뒤집을 수 있다');
  assert.match(reply('r2').querySelector('.mt-judge').textContent, /정하지 못함: Claude CLI 가 답하지 못했습니다.* — 수락하거나 거부해 주세요$/);
  assert.equal(g('mtExpect').querySelector('tr[data-key="foo.com"] .mt-expect-state').textContent, '확인 필요', '상세의 상태도 같은 글자');
  reply('r2').querySelector('[data-act="judge"]').click();
  await until(() => book.items[0].replies[1].review === 'rejected');
  assert.equal(calls, 2);
  await until(() => /거부: 바란 것이 없는 회신/.test(reply('r2')?.querySelector('.mt-judge')?.textContent || ''));
  assert.doesNotMatch(g('mtSummary').textContent, /확인 필요/, '정한 뒤에는 확인 필요가 없다');
});
