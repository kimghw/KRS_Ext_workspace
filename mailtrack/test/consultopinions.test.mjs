// 자문 후 공문의 첨부 — 어느 위원의 의견서가 와 있는지(consultopinions.js)와 여러 위원의 의견서를 PDF 한 파일로 합치는 것(consultbundle.js mergeOpinions).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildZip } from '../../src/zip.js';
import { opinionPeople } from '../consultopinions.js';
import { mergeOpinions } from '../consultbundle.js';
import { normalizeBook } from '../model.js';
import { consultPeople } from '../consult.js';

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

test('같은 위원의 라운드별 의견서는 각각 세고 개인 서류는 자문 전 공문이 없는 배정에서 한 번만 붙인다', async () => {
  const { JSDOM } = await import('jsdom');
  const { createMailPanel } = await import('../panel.js');
  const round = (id, assigned, names) => {
    const item = mail(id, 'a@x.org', names?.map((name) => [name]));
    item.consult.assignments[0].topics = assigned;
    return item;
  };
  const items = book([
    round('third', ['하역'], ['자문의견서 - 하역.pdf', '이력서 3.pdf']),
    round('second', ['수소', '암모니아'], ['자문의견서 - 수소.pdf', '이력서 2.pdf']),
    round('first', ['화재'], ['자문의견서 - 화재.pdf', '이력서 1.docx']),
    round('waiting', ['복원성']),
    round('excluded', ['운항'], ['자문의견서 - 운항.pdf', '이력서 4.pdf']),
  ]);
  const lists = [];
  const sync = {
    load: async () => ({ items }),
    files: async (id) => {
      assert.notEqual(id, 'excluded');
      return ['a0', 'a1'].map((attachmentId) => ({ messageId: 'r-' + id, attachmentId, bytes: enc('%PDF ' + id) }));
    },
  };
  const panel = createMailPanel({
    root: new JSDOM('<section></section>').window.document.querySelector('section'), sync,
    consultBundle: { toPdf: assert.fail, buildPdf: async (list) => { lists.push(list.map((f) => f.name)); return { bytes: enc('%PDF') }; } },
  });
  const pick = (_, [topic]) => ['화재', '복원성', '수소', '하역'].indexOf(topic);
  const got = await panel.consultOpinions(pick, { merge: true, personal: (i) => i >= 2 });
  assert.deepEqual(got.people.map((p) => [p.order, p.count, p.total]), [[0, 1, 1], [1, 0, 0], [2, 1, 2], [3, 1, 1]]);
  assert.deepEqual(lists, [['자문의견서 - 화재.pdf', '자문의견서 - 수소.pdf', '자문의견서 - 하역.pdf'], ['이력서 2.pdf']]);
  assert.deepEqual(got.personal.people.map((p) => [p.address, p.count]), [['a@x.org', 1]]);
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

// 2026-12-19 사용자 지정: "자문전 공문이 없으면으면 수신받은 자문의견 및 개인정보를 공문에 함께 첨부해야 해."
test('위원마다 서류 검사가 받았다고 본 개인 서류 수 — 검사 전이면 checked 가 false', () => {
  const items = book([mail('m1', 'a@x.org', [['회신.zip']])]);
  assert.deepEqual(opinionPeople(items, order(['a@x.org']))[0].personal, { received: 0, total: 4, checked: false });
  const [p] = consultPeople(items[0]);
  const checks = ['received', 'received', 'received', 'missing', 'received', 'received'].map((state) => ({ state, name: '', note: '' }));
  items[0].consult.review = { people: [{ address: p.address, stamp: p.stamp, checks }] };
  assert.deepEqual(opinionPeople(items, order(['a@x.org']))[0].personal, { received: 3, total: 4, checked: true });
});

test('personal 이면 개인 서류도 위원 차례 → 이력서·동의서·신분증·통장 차례로 PDF 한 파일(의견서 파일과 따로) — 빠진 서류는 이름으로, 합치지 못한 것은 알린다. Word 는 한 번', async () => {
  const items = book([mail('m1', 'a@x.org', [['회신.zip']]), mail('m2', 'b@x.org', [['[자문1] 자문의견서.pdf'], ['통장 사본.pdf']])]);
  const zip = buildZip([
    { name: '[자문1] 자문의견서 - 선박 화재 안전.pdf', data: enc('%PDF 1') }, { name: '첨부서류/통장 사본.pdf', data: enc('%PDF 통장') },
    { name: '첨부서류/전문가 이력서.docx', data: enc('PK 이력서') }, { name: '첨부서류/신분증 사본.jpg', data: enc('JPG') }, { name: '첨부서류/개인정보 동의서.hwp', data: enc('hwp') },
  ]);
  const lists = [], batches = [];
  const got = await mergeOpinions(opinionPeople(items, order(['a@x.org', 'b@x.org'])), {
    personal: true,
    filesOf: async (id) => (id === 'm1' ? [{ messageId: 'r-m1', attachmentId: 'a0', bytes: zip }]
      : [{ messageId: 'r-m2', attachmentId: 'a0', bytes: enc('%PDF 2') }, { messageId: 'r-m2', attachmentId: 'a1', bytes: enc('%PDF b') }]),
    toPdf: async (list) => { batches.push(list.map((f) => f.name)); return list.map((f) => enc('%PDF ' + f.name)); },
    buildPdf: async (list, { title }) => { lists.push([title, list.map((f) => f.name)]); return { bytes: enc(title) }; },
  });
  assert.deepEqual(batches, [['전문가 이력서.docx']]);
  assert.deepEqual(lists, [
    ['전문가 자문의견서', ['[자문1] 자문의견서 - 선박 화재 안전.pdf', '[자문1] 자문의견서.pdf']],
    ['전문가 개인 서류', ['전문가 이력서.pdf', '신분증 사본.jpg', '통장 사본.pdf', '통장 사본.pdf']],
  ]);
  assert.deepEqual(got.personal.people, [
    { address: 'a@x.org', count: 3, missing: ['개인정보 동의서'] }, { address: 'b@x.org', count: 1, missing: ['이력서', '개인정보 동의서', '신분증 사본'] },
  ]);
  assert.deepEqual(got.personal.skipped, ['개인정보 동의서.hwp']);
  assert.equal(new TextDecoder().decode(got.personal.bytes), '전문가 개인 서류');
  assert.deepEqual(got.people.map((p) => p.count), [1, 1]);
  const none = await mergeOpinions(opinionPeople(book([mail('m', 'a@x.org', [['[자문1] 자문의견서.pdf']])]), order(['a@x.org'])), {
    personal: true, filesOf: async () => [{ messageId: 'r-m', attachmentId: 'a0', bytes: enc('%PDF') }], buildPdf: async () => ({ bytes: enc('%PDF') }),
  });
  assert.deepEqual([none.personal.bytes, none.personal.people[0].count], [null, 0], '개인 서류가 없으면 bytes 가 null — 의견서만');
  const plain = await mergeOpinions(opinionPeople(items, order(['a@x.org'])), { filesOf: async () => [{ messageId: 'r-m1', attachmentId: 'a0', bytes: zip }], toPdf: assert.fail, buildPdf: async () => ({ bytes: enc('%PDF') }) });
  assert.equal(plain.personal, undefined, 'personal 이 아니면 개인 서류를 보지 않는다(Word 도 부르지 않는다)');
});
