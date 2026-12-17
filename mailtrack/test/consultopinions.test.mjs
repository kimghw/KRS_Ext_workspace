// 자문 후 공문의 첨부 — 어느 위원의 의견서가 와 있는지(consultopinions.js)와 여러 위원의 의견서를 PDF 한 파일로 합치는 것(consultbundle.js mergeOpinions).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildZip } from '../../src/zip.js';
import { opinionPeople } from '../consultopinions.js';
import { mergeOpinions } from '../consultbundle.js';
import { normalizeBook } from '../model.js';

const enc = (s) => new TextEncoder().encode(s);
const topics = ['선박 화재 안전', '수소 설비'];
/** 위원 한 사람에게 보낸 자문 메일 — replies 는 [첨부 이름, 지웠는가] 의 목록(없으면 회신 없음). */
const mail = (id, address, atts, sentAt = '2026-12-14T00:00:00Z') => ({
  id, subject: '자문', sentAt, to: [address], consult: { requestedAt: 1, assignments: [{ address, topics }] },
  expect: [{ key: 'addr:' + address, addresses: [address], state: atts ? 'done' : 'open', label: address }],
  replies: atts ? [{ id: 'r-' + id, from: address, key: 'addr:' + address, kind: 'reply', counted: true, hasAttachments: atts.length > 0,
    attachments: atts.map(([name, gone], i) => ({ id: 'a' + i, name, size: 1, stored: !gone, ...(gone ? { gone: true } : {}) })) }] : [],
});
const book = (items) => normalizeBook({ items }).items;
const order = (list) => (address) => list.indexOf(address);

test('이 공문의 위원만 위원 차례대로 — 첨부 있음 · 완료하며 지움 · 첨부 없음 · 회신 없음을 가린다', () => {
  const items = book([
    mail('m1', 'a@x.org', [['[자문1] 자문의견서.pdf']]), mail('m2', 'b@x.org', [['의견서.pdf', true]]), mail('m3', 'c@x.org', []), mail('m4', 'd@x.org', null), mail('m5', 'other@x.org', [['의견서.pdf']]),
  ]);
  const got = opinionPeople(items, order(['d@x.org', 'c@x.org', 'b@x.org', 'a@x.org']));
  assert.deepEqual(got.map((p) => [p.address, p.state, p.sources.length]), [['d@x.org', 'waiting', 0], ['c@x.org', 'empty', 0], ['b@x.org', 'gone', 0], ['a@x.org', 'ready', 1]]);
});

test('같은 위원에게 다시 보냈으면 늦게 보낸 메일부터 보고, 거기에 의견서가 없으면 앞의 메일에서 찾는다', async () => {
  const items = book([
    mail('old', 'a@x.org', [['[자문1] 자문의견서 - 선박 화재 안전.pdf']], '2026-12-14T00:00:00Z'), mail('new', 'a@x.org', [['통장 사본.pdf']], '2026-12-16T00:00:00Z'),
  ]);
  const people = opinionPeople(items, order(['a@x.org']));
  assert.deepEqual(people[0].sources.map((s) => s.id), ['new', 'old']);
  const names = [];
  const got = await mergeOpinions(people, {
    filesOf: async (id) => [{ messageId: 'r-' + id, attachmentId: 'a0', bytes: enc('%PDF ' + id) }],
    buildPdf: async (list) => { names.push(...list.map((f) => f.name)); return { bytes: enc('%PDF') }; },
  });
  assert.deepEqual(names, ['[자문1] 자문의견서 - 선박 화재 안전.pdf']);
  assert.deepEqual(got.people, [{ address: 'a@x.org', count: 1, total: 2 }]);
});

test('여러 위원의 의견서만 PDF 한 파일로 — 개인 서류는 넣지 않고, 워드는 다리 한도(40개) 안에서 나눠 바꾸며, 합치지 못한 파일은 알린다', async () => {
  const addresses = Array.from({ length: 20 }, (_, i) => `e${i}@x.org`);
  const items = book(addresses.map((a, i) => mail('m' + i, a, [['회신.zip'], ...(i === 1 ? [['자문의견서 - 추가.hwp']] : [])])));
  const zip = buildZip([
    { name: '[자문2] 자문의견서 - 수소 설비.docx', data: enc('PK 수소') }, { name: '[자문1] 자문의견서 - 선박 화재 안전.docx', data: enc('PK 화재') },
    { name: '첨부서류/통장 사본.pdf', data: enc('%PDF 통장') }, { name: '첨부서류/전문가 이력서.docx', data: enc('PK 이력서') },
  ]);
  const batches = [], lists = [];
  const got = await mergeOpinions(opinionPeople(items, order(addresses)), {
    filesOf: async (id) => [{ messageId: 'r-' + id, attachmentId: 'a0', bytes: zip }, { messageId: 'r-' + id, attachmentId: 'a1', bytes: enc('hwp') }],
    toPdf: async (list) => { batches.push(list.length); return list.map((f) => enc('%PDF ' + f.name)); },
    buildPdf: async (list) => { lists.push(list); return { bytes: enc('%PDF 합본') }; },
  });
  assert.deepEqual(batches, [30, 10]);
  assert.equal(lists.length, 1, '한 파일');
  assert.equal(lists[0].length, 40);
  assert.deepEqual(lists[0].slice(0, 2).map((f) => f.name), ['[자문1] 자문의견서 - 선박 화재 안전.pdf', '[자문2] 자문의견서 - 수소 설비.pdf']);
  assert.ok(lists[0].every((f) => /자문의견서/.test(f.name)), '통장 · 이력서는 공문에 넣지 않는다');
  assert.deepEqual(got.skipped, ['자문의견서 - 추가.hwp']);
  assert.equal(got.people.length, 20);
});

test('의견서가 한 부도 없으면 합치지 않고 bytes 가 null 이다', async () => {
  const people = opinionPeople(book([mail('m', 'a@x.org', [['통장 사본.pdf']])]), order(['a@x.org']));
  const got = await mergeOpinions(people, { filesOf: async () => [{ messageId: 'r-m', attachmentId: 'a0', bytes: enc('%PDF') }], buildPdf: assert.fail });
  assert.equal(got.bytes, null);
  assert.deepEqual(got.people, [{ address: 'a@x.org', count: 0, total: 2 }]);
});
