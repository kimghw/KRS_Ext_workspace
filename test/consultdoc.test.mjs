// 자문 메일의 공문 상태·링크(src/consultdoc.js) — 모두 가상 자료. 기안함 조회와 카드 저장은 가짜다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConsultDocs, docUrl, stageOfTitle } from '../src/consultdoc.js';
import { consultSendLines, paymentDraft } from '../src/consultsend.js';
import { memoHtml } from '../src/memo.js';
import { RESEARCH_FORM } from '../src/gmlist.js';

const row = (id, title, date, box = 'finished') => ({ id, title, date, box, form: RESEARCH_FORM, status: box === 'finished' ? '발송' : '결재처리중' });
const ROWS = [
  row('TST-2031-000012', '수조 과제 전문가 자문 품의', '2031-02-05'), row('TST-2031-000013', '다른 과제 자문 품의', '2031-02-06'),
  row('TST-2031-000020', '수조 과제 추가 자문 품의', '2031-02-14', 'requested'),
];
const BOOK = { rndBook: { projects: [{ id: 'p', name: '가상 수조', alias: '수조' }] } };
const item = { id: 'm1', sentAt: '2031-02-07T01:00:00Z', consult: { assignments: [{ address: 'a@example.org', topics: ['t'] }] } };
function make(card, o = {}) {
  const links = [];
  const docs = createConsultDocs({
    cardOf: () => card && { id: 'c1', project: '가상 수조', names: [], assignments: [], taken: [], docs: null, ...card },
    link: async (...a) => links.push(a), storage: async () => structuredClone(BOOK), now: () => Date.parse('2031-02-15T00:00:00Z'),
    list: async () => ({ rows: ROWS, notes: [] }), prior: async () => null, ...o,
  });
  return { docs, links };
}

test('카드에 적힌 공문은 결재 상태·제목과 문서 보기 링크로, 쓰다 만 것은 상신 미확인으로', async () => {
  const { docs } = make({ docs: { before: { docNo: 'TST-2031-000020', at: '2031-02-14', by: 'panel' } } });
  await docs.read([[item]]);
  const [d] = docs.of([item]).docs;
  assert.deepEqual([d.label, d.state, d.title], ['자문 전 공문', '결재 중', '수조 과제 추가 자문 품의']);
  assert.match(decodeURIComponent(d.url), /^https:\/\/eclass\.krs\.co\.kr\/.*DOCID=TST-2031-000020&/);
  const lost = make({ docs: { before: { docNo: 'TST-2031-000099', at: '', by: 'panel' } } }).docs;
  await lost.read([[item]]);
  assert.equal(lost.of([item]).docs[0].state, '상신 미확인');
  assert.equal(docUrl('HER1-2-2031'), '');
});

test('기록이 없으면 본문까지 맞은 품의를, 없으면 같은 과제의 후보를 보이고 고른 것을 카드에 적는다', async () => {
  const auto = make({}, { prior: async () => ({ id: 'TST-2031-000012', docNo: 'T1-9-2031', title: ROWS[0].title, at: '2031-02-05' }) }).docs;
  assert.equal(auto.of([item]).state, 'loading');
  await auto.read([[item]]);
  assert.deepEqual([auto.of([item]).docs[0].id, auto.of([item]).docs[0].state], ['TST-2031-000012', '결재 완료']);
  const { docs, links } = make({ taken: ['TST-2031-000020'] });
  await docs.read([[item]]);
  assert.deepEqual(docs.of([item]).candidates.map((d) => d.id), ['TST-2031-000012']);
  await docs.link([item], 'TST-2031-000012');
  assert.deepEqual(links, [['c1', item.consult.assignments, 'before', { at: '2031-02-05', docNo: 'TST-2031-000012', by: 'user' }]]);
  assert.equal(stageOfTitle('수조 과제 자문료 지급 품의'), 'after');
});

test('기안함을 다 못 읽었으면 공문 없음이라 하지 않는다. 자문 카드를 모르면 말하지 않는다', async () => {
  const bad = make({}, { list: async () => ({ rows: [], notes: ['상신함을 읽지 못했습니다'] }) }).docs;
  await bad.read([[item]]);
  assert.equal(bad.of([item]).state, 'error');
  assert.equal(make(null).docs.of([item]), null);
  const none = make({}, { list: async () => ({ rows: [], notes: [] }) }).docs;
  await none.read([[item]]);
  assert.deepEqual(none.of([item]), { state: 'none', docs: [], candidates: [] });
});

test('나갈 글 — 공문 제목·번호를 밝히고 본문 끝에 eclass 링크만 붙인다', () => {
  const url = docUrl('TST-2031-000012');
  const { messageBody } = paymentDraft({ who: '이가상(가상대)', plan: { docTitle: '자문 품의', documentNumber: 'T1-9-2031' } });
  assert.match(messageBody, /^공문 「자문 품의」\(T1-9-2031\)에 따라 이가상 위원의/);
  const html = memoHtml(consultSendLines({ messageTitle: '제목', messageBody: '본문 <b>', docTitle: '<자문>', docUrl: url }));
  assert.equal(html, `<p>본문 &lt;b&gt;</p><p><a href="${url.replace(/&/g, '&amp;')}" target="_blank">공문 보기: &lt;자문&gt;</a></p>`);
  assert.deepEqual(consultSendLines({ messageBody: '본문', docUrl: 'https://evil.example/' }), ['본문']);
});
