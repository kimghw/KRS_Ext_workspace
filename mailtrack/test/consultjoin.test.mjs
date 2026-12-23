import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createMailPanel } from '../index.js';
import { createSync } from '../sync.js';
import { createBook } from '../store/book.js';
import { normalizeBook } from '../model.js';
import { opinionPeople } from '../consultopinions.js';
import { handoffScope } from '../handoffready.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';

function member(id, batch = 'first') {
  const address = id + '@example.org';
  return {
    id, from: 'me@example.org', to: [address], subject: batch === 'first' ? '[자문 요청] 원제목' : '[서면 자문 요청] 다른 제목',
    sentAt: batch === 'first' ? '2026-12-23T05:20:00Z' : '2026-12-23T05:45:00Z',
    expect: [{ key: 'addr:' + address, addresses: [address] }],
    attachments: [{ id: 'file-' + id, name: '보고서.pdf', size: 200 }],
    consult: { batch, assignments: [{ address, topics: ['문건 ' + id] }] },
  };
}
const sample = () => normalizeBook({ items: [member('d', 'later'), member('a'), member('b'), member('c')] });

function setup() {
  const data = { mailtrackBook: sample(), writes: 0 };
  const storage = {
    get: async () => structuredClone(data),
    set: async o => { data.writes++; Object.assign(data, structuredClone(o)); },
  };
  const book = createBook({ storage, normalize: normalizeBook });
  return { storage, data, book };
}

test('새로고침만으로 같은 카드에서 뒤에 보낸 한 통도 세 통과 함께 추적하고 각 메일의 제목·배정·원래 발송 묶음은 보존한다', async t => {
  const { storage, book } = setup();
  const { window } = new JSDOM('<section id="mail"></section>');
  const root = window.document.getElementById('mail');
  const fake = createMcpFake({ responses: { test_handler: () => ({ value: [] }), mail_query_url: () => ({ value: [] }) } });
  const panel = createMailPanel({ root, storage, fetch: fake.fetch, now: () => Date.parse('2026-12-23T06:00:00Z'),
    readConsultGroups: async () => it => ['a', 'b', 'c', 'd'].includes(it.id) ? 'first' : '',
    consultRound: () => 1 });
  t.after(() => { panel.hide(); window.close(); });
  panel.wire();
  panel.state().shown = true;
  await panel.reload();
  const result = await book.load();
  const expected = sample();
  Object.assign(expected.items[0].consult, { batch: 'first', sourceBatch: 'later' });
  const original = b => b.items.map(({ id, subject, attachments, consult }) => ({ id, subject, attachments, consult }));
  assert.deepEqual(original(result), original(expected));
  assert.equal(root.querySelectorAll('.mt-row').length, 1);
  assert.equal(root.querySelector('.mt-batch .mt-subj').textContent, '[자문 요청] 원제목');
  assert.match(root.querySelector('.mt-batch').textContent, /위원별 4통/);
  assert.equal(handoffScope(result, result.items.map(it => it.id)).members.length, 4);
  const people = opinionPeople(result.items, (address, topics, batch) => batch === 'later' ? 0 : -1);
  assert.deepEqual(people.map(p => p.address), ['d@example.org']);
});

test('같은 제목이어도 카드가 확인되지 않은 메일, 일반 메일, 닫거나 정리한 메일은 두고 변경이 없으면 저장하지 않는다', async () => {
  const { data, book } = setup();
  const extra = [member('unknown'), { ...member('closed'), closed: true }, { ...member('clean'), cleanedAt: '2026-12-23' }, { id: 'other' }];
  data.mailtrackBook.items.push(...extra);
  const old = await book.load();
  const groupOf = it => it.id === 'unknown' ? '' : 'new';
  const sync = createSync({ book, readConsultGroups: async () => groupOf });
  const result = await sync.load();
  assert.deepEqual(result.items.slice(-4), old.items.slice(-4));
  assert.equal(data.writes, 1);
  assert.deepEqual(await sync.load(), result);
  assert.equal(data.writes, 1);
});

test('카드 조회 실패 시 기존 추적 유지, 조회 도중 다른 창에서 지운 메일은 되살리거나 장부를 다시 저장하지 않는다', async () => {
  const { data, book } = setup();
  const offline = createSync({ book, readConsultGroups: async () => { throw new Error('카드 조회 실패'); } });
  assert.deepEqual(await offline.load(), sample());
  const sync = createSync({ book, readConsultGroups: async () => {
    data.mailtrackBook.items.shift();
    return () => 'first';
  } });
  assert.deepEqual((await sync.load()).items.map(it => it.id), ['a', 'b', 'c']);
  assert.equal(data.writes, 0);
});
