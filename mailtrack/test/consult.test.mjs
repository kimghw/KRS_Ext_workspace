import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildZip } from '../../src/zip.js';
import { createMailPanel } from '../index.js';
import { consultPeople, checkConsult, consultStates, consultSummary } from '../consult.js';
import { createVault, memoryBackend } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';
import { normalizeBook } from '../model.js';

const address = 'lee@example.org';
const second = 'kim@example.org';
const topics = ['전기 설계', '수소 설비', '소화 설비', '해상 실증'];
const now = () => Date.parse('2026-12-14T01:00:00Z');
const encode = s => new TextEncoder().encode(s);
const readText = async f => new TextDecoder().decode(f.bytes);
const opinion = i => '[자문' + i + '] 자문의견서\n' + topics[i - 1] + ' 검토 범위 본문\n25문항 평가 완료';
const reply = (id, name, patch = {}) => ({
  id, key: 'addr:' + address, from: { address }, kind: 'reply', counted: true,
  attachments: [{ id: 'A', name, stored: true }], hasAttachments: true, ...patch,
});
const sample = () => normalizeBook({ settings: { autoRefreshMin: 0 }, items: [{
  id: 'sent', subject: '자문 제목', to: [address, second],
  consult: { requestedAt: now(), assignments: [{ address, topics }, { address: second, topics: [] }] },
  expect: [address, second].map(a => ({ key: 'addr:' + a, addresses: [a], state: 'done' })),
  replies: [
    reply('one', '회신.zip'), reply('two', '공통.zip'),
    reply('three', '거부.pdf', { review: 'rejected' }), reply('four', '후보.pdf', { kind: 'candidate' }),
    reply('five', '알림.pdf', { via: 'block' }), reply('six', '부재.pdf', { kind: 'auto' }),
    reply('seven', '배달 실패.pdf', { kind: 'ndr' }),
    reply('other', '위원2.pdf', { key: 'addr:' + second, from: { address: second } }),
  ],
}] });
const files = [
  { messageId: 'one', name: '회신.zip', bytes: buildZip(topics.map((_, i) => ({ name: '자문' + (i + 1) + '.pdf', data: opinion(i + 1) }))) },
  { messageId: 'two', name: '공통.zip', bytes: buildZip([
    { name: '신분증_가상인.jpg', data: '주민등록증 가상인 010101-1234567' },
    { name: '통장.jpg', data: '은행 예금주 가상인 계좌번호 111-123-456789' },
    { name: '동의서.txt', data: '개인정보 이용 동의서 성명:가상인 동의합니다.' },
    { name: '이력서.txt', data: '전문가 이력서 성명:가상인 소속:가상회사' },
  ]) },
  ...['sent', 'other', 'three', 'four', 'five', 'six', 'seven'].map(messageId => ({ messageId, name: '기타.pdf', bytes: encode(opinion(1)) })),
].map(f => ({ itemId: 'sent', attachmentId: 'A', ...f }));
const received = n => ({ checks: Array.from({ length: n }, (_, i) => ({ slot: i + 1, state: 'received', source: i + 1 })) });

test('위원별 여러 회신을 한 번에 읽는다. 발송 양식·거부·후보·다른 위원의 서류·개인정보 원문은 제외한다', async () => {
  const item = sample().items[0];
  const [p, q] = consultPeople(item);
  assert.deepEqual(p.attachments.map(a => a.messageId), ['one', 'two']);
  assert.equal(q.rows.length, 4);
  const result = await checkConsult(p, files, { readText, now, ask: async input => {
    assert.doesNotMatch(input, /example\.org|가상인|가상회사|1234567|111-123/);
    const { requests, documents } = JSON.parse(input);
    assert.equal(documents.length, 8);
    assert.equal(requests.length, 8);
    assert.match(requests[3].label, /해상 실증/);
    return received(8);
  } });
  assert.ok(result.checks.every(c => c.state === 'received'));
  item.consult.review = { people: [result] };
  assert.deepEqual(consultSummary(item), { done: false, text: '자문 서류 8/12' });
  item.expect[1].state = 'excluded';
  assert.equal(consultSummary(item).done, true);
  item.replies.push(reply('more', '추가 회신.zip'));
  assert.ok(consultPeople(item)[0].stale);
  assert.equal(consultSummary(item).done, false);
});

test('과대 판정 차단 — 같은 의견서 두 부·미작성·미수신·지원하지 않는 첨부·근거 없는 답', async () => {
  const [p] = consultPeople(sample().items[0]);
  const data = [{ ...files[0], bytes: buildZip([
    { name: '1.pdf', data: opinion(1) }, { name: '중복.pdf', data: opinion(1) },
    { name: '기타.pdf', data: opinion(3).replace('25문항 평가 완료', '영역별 점수와 총점 미응답 25문항') },
  ]) }, { ...files[1], bytes: null }];
  const ask = async () => ({ checks: [1, 2, 3, 0, 4, 0, 0, 0].map((source, i) => ({
    slot: i + 1, state: i > 4 ? 'missing' : 'received', source,
  })) });
  const result = await checkConsult(p, data, { readText, now, ask });
  assert.deepEqual(result.checks.map(c => c.state), ['received', ...Array(7).fill('review')]);
  assert.ok(result.warnings.length);
  await assert.rejects(checkConsult(p, data, { readText, now, ask: async () => received(2) }), /항목 수/);
  await assert.rejects(checkConsult(p, data, { readText, now, ask: async () => received(8) }), /잘못된 항목/);
  const noFiles = await checkConsult(p, [], { readText, now, ask: assert.fail });
  assert.ok(noFiles.checks.every(c => c.state === 'review'));
});

const until = async ok => {
  for (let i = 0; i < 180 && !ok(); i++) await new Promise(r => setTimeout(r, 10));
  assert.ok(ok());
};

test('수신처 행에 서류를 접어 두고 수동 완료·제외·포함 뒤에도 위원별 서류와 펼침 상태를 구분한다', async t => {
  const { window } = new JSDOM('<section id="mail"></section>');
  const $ = id => window.document.getElementById(id);
  const store = { mailtrackBook: sample() };
  const item = store.mailtrackBook.items[0];
  item.expect[0].state = 'open';
  item.replies = item.replies.filter(r => r.key !== item.expect[0].key);
  const storage = { get: async () => structuredClone(store), set: async o => Object.assign(store, structuredClone(o)) };
  const mail = createMailPanel({ root: $('mail'), now, storage, vaultBackend: memoryBackend(), fetch: createMcpFake().fetch });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  $('mtList').querySelector('button').click();
  const row = a => $('mtExpect').querySelector(`tr[data-key="addr:${a}"]`);
  const docs = a => row(a).querySelector('details');
  assert.ok($('mtExpect').closest('.card').contains($('mtConsultGo')));
  for (const a of [address, second]) {
    assert.equal(row(a).textContent.split(a).length - 1, 1);
    assert.equal(docs(a).dataset.who, a);
    assert.equal(docs(a).open, false);
  }
  assert.equal(row(address).querySelector('.mt-expect-state').textContent, '기다림');
  docs(second).querySelector('summary').click();
  row(address).querySelector('[data-state="done"]').click();
  await until(() => row(address).querySelector('.mt-manual'));
  assert.equal(row(address).querySelector('.mt-expect-state').textContent, '완료');
  assert.equal(docs(address).querySelector('.mt-badge').textContent, '0/8');
  assert.equal(store.mailtrackBook.items[0].consult.review, undefined);
  row(address).querySelector('[data-state="excluded"]').click();
  await until(() => !docs(address));
  assert.equal(docs(second).dataset.who, second);
  assert.equal(docs(second).querySelector('.mt-badge').textContent, '0/4');
  assert.ok(docs(second).open);
  row(address).querySelector('[data-state="auto"]').click();
  await until(() => docs(address));
  assert.equal(docs(address).open, false);
  assert.ok(docs(second).open);
  assert.equal(row(address).querySelector('.mt-expect-state').textContent, '기다림');
});

test('회신 첨부가 오면 바로 검사 → 서류가 모두 수신이어야 완료 → 거부하면 다시 검사. 실패는 되풀이하지 않고 결과·연결 유지', async t => {
  const { window } = new JSDOM('<section id="mail"></section>');
  const $ = id => window.document.getElementById(id);
  const store = { mailtrackBook: sample() };
  const storage = { get: async () => structuredClone(store), set: async o => Object.assign(store, structuredClone(o)) };
  const vaultBackend = memoryBackend();
  const vault = createVault(vaultBackend);
  for (const f of files) await vault.putFile(f);
  let attempts = 0, fail = false, release;
  const held = new Promise(r => { release = r; });
  const logs = [];
  const mail = createMailPanel({ root: $('mail'), now, storage, vaultBackend, fetch: createMcpFake().fetch,
    logEvent: (...args) => logs.push(args), readConsultText: readText,
    askConsultReceipt: async input => {
      if (++attempts === 1) await held;
      if (fail) throw new Error('가상인 개인정보');
      const { requests } = JSON.parse(input);
      return requests.length === 8 ? received(8) : { checks: requests.map(r => ({ slot: r.slot, state: 'missing', source: 0 })) };
    },
  });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  $('mtList').querySelector('button').click();
  const row = a => $('mtExpect').querySelector(`tr[data-key="addr:${a}"]`);
  const shown = a => row(a).querySelector('.mt-expect-state').textContent;
  const idle = () => $('mtConsult').getAttribute('aria-busy') === 'false';
  const quiet = () => new Promise(r => setTimeout(r, 60));
  // 단추를 누르지 않아도 회신 첨부가 있는 위원부터 검사한다. 회신이 다 와도 검사 전에는 완료가 아니다.
  await until(() => attempts === 1);
  assert.equal(shown(address), '검사 중');
  assert.equal(shown(second), '검사 중');
  assert.match($('mtStatus').textContent, /2\/2 · 진행 중/);
  release();
  await until(() => idle() && store.mailtrackBook.items[0].consult.review?.people.length === 2);
  assert.equal(attempts, 2);
  assert.equal(shown(address), '완료');
  assert.equal(row(address).querySelector('[data-docs]'), null);
  assert.equal(row(address).querySelector('summary .mt-badge').textContent, '8/8');
  assert.equal(shown(second), '서류 부족');
  assert.equal(row(second).querySelector('[data-docs]').dataset.docs, 'missing');
  assert.match($('mtStatus').textContent, /진행 중/);
  assert.equal($('mtConsultList').querySelectorAll('.received').length, 8);
  assert.equal(store.mailtrackBook.items[0].replies[0].review, 'pending');
  await quiet();
  assert.equal(attempts, 2, '다시 그려도 같은 회신은 다시 검사하지 않는다');
  // 단추로 다시 검사하다 실패해도 이전 결과는 남는다.
  fail = true;
  $('mtConsultList').querySelector('[data-check="0"]').click();
  await until(() => idle() && attempts === 3);
  assert.match($('mtConsultMsg').textContent, /실패 1명/);
  assert.doesNotMatch($('mtConsultMsg').textContent, /가상인/);
  assert.equal($('mtConsultList').querySelectorAll('.received').length, 8);
  assert.equal(shown(address), '완료');
  // 회신을 거부하면 남은 첨부로 바로 다시 검사한다. 실패하면 검사 실패로 두고 되풀이하지 않는다.
  $('mtReplies').querySelector('[data-reply="one"] [data-state="rejected"]').click();
  await until(() => idle() && attempts === 4 && shown(address) === '검사 실패');
  assert.ok($('mtConsultList').textContent.includes('재확인 필요'));
  assert.equal($('mtConsultList').querySelectorAll('.received').length, 0);
  await quiet();
  assert.equal(attempts, 4, '실패한 회신을 저절로 되풀이하지 않는다');
  assert.ok(logs.some(l => l[2] === '자문 서류 자동 확인'));
  assert.doesNotMatch(JSON.stringify(logs), /가상인|example\.org|신분증/);
  $('mtBack').click();
  assert.match($('mtList').textContent, /자문 서류 0\/12/);
  assert.equal($('mtList').querySelector('.mt-key.done'), null, '목록의 위원 칩도 회신만으로는 완료가 아니다');
});

test('consultStates — 회신만 오면 검사 전, 검사해 모두 수신이어야 완료. 기다림·제외·손으로 정한 완료는 회신 상태 그대로', () => {
  const item = sample().items[0];
  const key = 'addr:' + address, other = 'addr:' + second;
  assert.deepEqual([...consultStates(item)], [[key, 'ready'], [other, 'ready']]);
  assert.equal(consultStates(item, { checking: p => p.address === address }).get(key), 'checking');
  assert.equal(consultStates(item, { failed: () => true }).get(other), 'failed');
  item.consult.review = { people: consultPeople(item).map(p => ({
    address: p.address, stamp: p.stamp, checkedAt: now(), checks: p.rows.map((_, i) => ({ state: p.address === address ? 'received' : i ? 'missing' : 'review' })),
  })) };
  assert.deepEqual([...consultStates(item)], [[key, 'done'], [other, 'review']]);
  item.expect[1] = { ...item.expect[1], manual: true };
  assert.equal(consultStates(item).get(other), 'done');
  item.expect[1] = { ...item.expect[1], state: 'excluded' };
  item.expect[0] = { ...item.expect[0], state: 'open' };
  assert.deepEqual([...consultStates(item)], [[key, 'open'], [other, 'excluded']]);
});

test('등록 대기는 다시 찾아 등록하거나 취소할 수 있고 수동 등록 대화는 수신자 주소로도 찾는다', async t => {
  const { window } = new JSDOM('<section id="mail"></section>');
  const $ = id => window.document.getElementById(id);
  const store = {};
  const storage = { get: async () => structuredClone(store), set: async o => Object.assign(store, structuredClone(o)) };
  const fake = createMcpFake({ authRequired: true });
  const mail = createMailPanel({ root: $('mail'), now, storage, vaultBackend: memoryBackend(), fetch: fake.fetch });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  const result = await mail.registerConsult({ to: [address], subject: '<자문 제목>', sentAt: now(), assignments: [{ address, topics }] });
  assert.ok(result.pending);
  assert.equal($('mtPending').parentElement.classList.contains('hidden'), false);
  assert.match($('mtPending').textContent, /<자문 제목>/);
  assert.ok($('mtEmpty').classList.contains('hidden'));
  const btn = $('mtPending').querySelector('button');
  btn.click();
  assert.equal(store.mailtrackBook.pendingConsults.length, 1);
  btn.click();
  await until(() => $('mtPending').parentElement.classList.contains('hidden'));
  assert.equal(store.mailtrackBook.pendingConsults, undefined);
  fake.state.authRequired = false;
  $('mtRegister').click();
  await until(() => $('mtRegList').querySelectorAll('.mt-reg-row').length > 1);
  $('mtRegQ').value = 'A@FOO.COM';
  $('mtRegQ').dispatchEvent(new window.Event('input'));
  assert.equal($('mtRegList').querySelectorAll('.mt-reg-row').length, 1);
  assert.match($('mtRegList').textContent, /a@foo\.com/i);
  assert.ok(!fake.names().includes('mail_send'));
});
