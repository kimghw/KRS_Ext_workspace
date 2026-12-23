// 실제 어댑터·장부·금고로 자문 메일 자동 등록과 후속 회신을 확인한다. 서버는 가짜이고 발송 도구는 쓰지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSync } from '../sync.js';
import { missedConsults, rememberDropped } from '../consultreg.js';
import { createOutlook } from '../mcp/outlook.js';
import { normalizeBook, normalizeConsultRequest } from '../model.js';
import { createBook } from '../store/book.js';
import { createVault, memoryBackend } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';
import * as G from './fixtures/graph.mjs';

const a = 'a@foo.com';
const b = 'b@foo.com';
const sent = {
  ...G.SENT[0], subject: '[서면 자문] 보고서 1 외 3건',
  toRecipients: [{ emailAddress: { address: 'A@FOO.com' } }, { emailAddress: { address: b } }],
};
const sentAt = Date.parse(sent.sentDateTime) - 30_000;
const input = {
  to: [b, a, a], subject: sent.subject, sentAt,
  assignments: [{ address: 'A@foo.com', topics: ['보고서 1', '보고서 2', '보고서 3', '보고서 4'] }, { address: b, topics: [] }, { address: 'cc@foo.com', topics: ['참조'] }],
};
const completed = { fromSent: true, subject: sent.subject, to: [a, b], assignments: [{ address: b, topics: ['변경한 배정'] }] };
const reply = (id, address, patch) => ({
  ...G.INBOX[0], id, from: { emailAddress: { address } }, subject: 'RE: [외부] ' + sent.subject, ...patch,
});

function setup() {
  const data = { sent: [sent], inbox: [], now: sentAt + 31_000 };
  const fake = createMcpFake({ responses: {
    mail_query_url: () => ({ value: data.sent.map(({ id, receivedDateTime, from }) => ({ id, receivedDateTime, from })) }),
    mail_query_if_emaidID: ({ message_ids }) => ({ value: data.sent.filter((m) => message_ids.includes(m.id)) }),
    test_handler: () => ({ value: data.inbox }),
  } });
  const store = {};
  const storage = { get: async () => structuredClone(store), set: async (o) => Object.assign(store, structuredClone(o)) };
  const book = createBook({ storage, normalize: normalizeBook });
  const vault = createVault(memoryBackend());
  const open = () => createSync({ book, vault, outlook: createOutlook({ fetch: fake.fetch }), now: () => data.now });
  return { data, fake, vault, book, open, sync: open() };
}

test('발송 직후 실제 보낸 편지함에서만 찾고 첨부까지 등록한다. 같은 도메인도 To 주소마다 한 명', async () => {
  const { sync, data, fake, open } = setup();
  data.sent.push(
    { ...sent, id: 'draft', isDraft: true },
    { ...sent, id: 'old', sentDateTime: new Date(sentAt - 100_000).toISOString() },
    { ...sent, id: 'future', sentDateTime: new Date(data.now + 300_000).toISOString() },
    { ...sent, id: 'different', subject: 'RE: ' + sent.subject },
    { ...sent, id: 'one', toRecipients: sent.toRecipients.slice(0, 1) },
    { ...sent, id: 'other', toRecipients: [sent.toRecipients[0], { emailAddress: { address: 'cc@foo.com' } }] },
  );
  const results = await Promise.all([sync.registerConsult(input), sync.registerConsult(input)]);
  assert.ok(results.every((r) => r.ok));
  assert.deepEqual(fake.names(), ['mail_query_url', 'mail_query_if_emaidID', 'mail_attachment_meta', 'mail_attachment_download']);
  assert.deepEqual(fake.calls[2].arguments.message_ids, [sent.id]);
  const item = results[0].item;
  assert.deepEqual(item.expect.map((e) => e.key), ['addr:' + a, 'addr:' + b]);
  assert.deepEqual(item.consult.assignments, [{ address: a, topics: input.assignments[0].topics }, { address: b, topics: [] }]);
  assert.equal(item.attachments[0].stored, true);
  assert.equal((await sync.bodies(item.id))[0].content, sent.body.content);
  const reopened = open();
  assert.ok((await reopened.registerConsult(input)).ok);
  assert.equal(reopened.book().items.length, 1);
  assert.equal(reopened.book().pendingConsults, undefined);
  assert.equal(fake.sessions, 1);
});

test('메일 보내기 완료 시 같은 제목과 수신자의 메일이 여러 건이면 등록하거나 대기시키지 않는다', async () => {
  const { sync, data, fake } = setup();
  data.sent.push({ ...sent, id: G.IDS.sent2, sentDateTime: new Date(sentAt - 3600_000).toISOString() });
  const result = await sync.registerConsult(completed);
  assert.equal(result.error.kind, 'ambiguous');
  assert.equal(result.pending, false);
  assert.equal(sync.book().items.length, 0);
  assert.equal(sync.book().pendingConsults, undefined);
  assert.ok(!fake.names().includes('mail_attachment_meta'));
});

test('메일 보내기 완료 시 초안이나 제목·수신자가 다른 메일만 있으면 대기 요청을 남기지 않는다', async () => {
  const { sync, data, fake } = setup();
  data.sent = [
    { ...sent, isDraft: true },
    { ...sent, id: 'other-subject', subject: 'RE: ' + sent.subject },
    { ...sent, id: 'other-to', toRecipients: sent.toRecipients.slice(0, 1) },
  ];
  const result = await sync.registerConsult(completed);
  assert.equal(result.error.kind, 'notfound');
  assert.equal(result.pending, false);
  assert.equal(sync.book().items.length, 0);
  assert.equal(sync.book().pendingConsults, undefined);
  assert.ok(!fake.names().includes('mail_attachment_meta'));
});

test('메일 보내기 완료로 로그인 대기 건을 발송 당시 배정대로 등록하고 다시 눌러도 첨부를 중복으로 받지 않는다', async () => {
  const { sync, data, fake, open } = setup();
  fake.state.authRequired = true;
  const pending = await sync.registerConsult(input);
  assert.equal(pending.error.kind, 'auth');
  assert.equal(sync.book().pendingConsults.length, 1);
  fake.state.authRequired = false;
  data.now += 3600_000;
  const result = await sync.registerConsult(completed);
  assert.ok(result.ok);
  assert.equal(result.item.id, sent.id);
  assert.equal(result.item.consult.requestedAt, sentAt);
  assert.deepEqual(result.item.consult.assignments, [{ address: a, topics: input.assignments[0].topics }, { address: b, topics: [] }]);
  assert.equal(sync.book().pendingConsults, undefined);
  const reopened = open();
  const again = await reopened.registerConsult(completed);
  assert.ok(again.ok && again.already);
  assert.deepEqual(again.item.consult, result.item.consult);
  assert.equal(reopened.book().items.length, 1);
  assert.equal(reopened.book().pendingConsults, undefined);
  assert.deepEqual(fake.names().filter((name) => name.startsWith('mail_attachment_')), ['mail_attachment_meta', 'mail_attachment_download']);
});

test('메일 보내기 완료 후 두 번째 조회에서 보낸 메일이 나타나면 실제 발송 시각으로 등록한다', async () => {
  const { sync, data, fake } = setup();
  data.now += 3600_000;
  let first = true;
  Object.defineProperty(data, 'sent', { get() {
    if (!first) return [sent];
    first = false;
    return [];
  } });
  const result = await sync.registerConsult(completed);
  assert.ok(result.ok);
  assert.equal(result.item.id, sent.id);
  assert.equal(result.item.consult.requestedAt, Date.parse(sent.sentDateTime));
  assert.deepEqual(result.item.consult.assignments[1], completed.assignments[0]);
  assert.equal(fake.names().filter((name) => name === 'mail_query_url').length, 2);
  assert.equal(sync.book().pendingConsults, undefined);
});

test('늦게 반영된 메일은 대기에서 복구하고 첫 회신 이후에도 서류 보완분을 받는다', async () => {
  const { sync, data, fake, open } = setup();
  fake.state.authRequired = true;
  const pending = await sync.registerConsult(input);
  assert.equal(pending.pending, true);
  assert.equal(pending.error.kind, 'auth');
  assert.equal(sync.book().pendingConsults.length, 1);
  const restored = open();
  const failed = await restored.refresh();
  assert.equal(failed.ok, false);
  assert.equal(failed.error.kind, 'auth');
  assert.equal(failed.error.authUrl, G.AUTH_URL);
  fake.state.authRequired = false;
  data.now += 24 * 3600_000;
  data.inbox = [
    reply(G.IDS.x, a, { conversationId: 'new-thread' }),
    reply(G.IDS.y, b, { subject: '제목을 바꾼 회신' }),
    reply(G.IDS.auto, 'cc@foo.com'),
    // 제목·대화가 다른 위원의 메일 — 첨부가 없으면 잇지 않는다.
    reply(G.IDS.news, a, { subject: '다른 요청', conversationId: 'another', hasAttachments: false }),
    // 첨부가 있으면 후보로 잇는다(세지 않음 — Claude 판정이 정한다). 앞서 단체로 보낸 요청 메일에 답장으로 서류를 보낸 위원(2026-12-20 한혁수).
    reply(G.IDS.self, b, { subject: 'Re: 한국선급 서면 자문 요청_ 화재 예방 외 3건', conversationId: 'earlier-group-mail' }),
  ];
  const first = await restored.refresh();
  assert.equal(first.linked, 3);
  assert.ok(restored.book().items[0].status.done);
  assert.equal(restored.book().pendingConsults, undefined);
  assert.deepEqual(restored.book().items[0].replies.map((r) => [r.key, r.kind, r.counted]),
    [['addr:' + a, 'reply', true], ['addr:' + b, 'reply', true], ['addr:' + b, 'candidate', false]]);
  const review = { at: data.now, results: [{ address: a, docs: ['resume'] }] };
  await restored.saveConsultReview(sent.id, review);
  data.inbox.push(reply(G.IDS.ndr, b, { subject: '보완 송부' }));
  assert.equal((await restored.refresh()).linked, 1);
  assert.deepEqual((await open().load()).items[0].consult.review, review);
  await restored.close(sent.id);
  assert.equal((await restored.refresh()).idle, true);
  assert.ok(!fake.names().includes('mail_send'));
});

test('같은 대상·제목·시각의 메일이 여럿이면 임의로 고르지 않는다. 수동 등록한 실제 메일에 배정을 연결한다', async () => {
  const { sync, data, fake } = setup();
  data.sent.push({ ...sent, id: G.IDS.sent2 });
  const ambiguous = await sync.registerConsult(input);
  assert.equal(ambiguous.error.kind, 'ambiguous');
  assert.equal(ambiguous.pending, true);
  assert.equal(sync.book().items.length, 0);
  assert.ok(!fake.names().includes('mail_attachment_meta'));
  const result = await sync.register([sent.id]);
  assert.equal(result.added[0].consult.assignments[0].topics.length, 4);
  assert.equal(sync.book().pendingConsults, undefined);
  assert.equal(sync.book().items.length, 1);
});

test('조회가 처음에 비어 있으면 한 번 더 조회한다. 초안만 있을 때는 등록하지 않는다', async () => {
  const { sync, data, fake } = setup();
  data.sent = [{ ...sent, isDraft: true }];
  const result = await sync.registerConsult(input);
  assert.equal(result.pending, true);
  assert.equal(result.error.kind, 'pending');
  assert.equal(fake.names().filter((n) => n === 'mail_query_url').length, 2);
  assert.equal(sync.book().items.length, 0);
  data.sent = [sent];
  await sync.refresh();
  assert.equal(sync.book().items[0].id, sent.id);
  assert.equal(sync.book().pendingConsults, undefined);
});

test('먼저 사람이 등록했으면 같은 ID 로 유지하고, 도메인별 회신을 실제 주소로 분리한다', async () => {
  const { sync, data } = setup();
  await sync.register([sent.id]);
  data.inbox = [reply(G.IDS.x, a), reply(G.IDS.y, 'unknown@foo.com')];
  await sync.refresh();
  assert.equal(sync.book().items[0].expect.length, 1);
  const result = await sync.registerConsult({ ...input, messageId: sent.id });
  assert.ok(result.ok);
  assert.equal(sync.book().items.length, 1);
  assert.deepEqual(result.item.replies.map((r) => r.key), ['addr:' + a, null]);
  assert.deepEqual(result.item.expect.map((e) => e.state), ['done', 'open']);
});

test('반영을 기다리다 취소하면 늦게 끝난 조회가 항목을 되살리지 않는다', async () => {
  const { sync, fake, data, open } = setup();
  fake.state.authRequired = true;
  await sync.registerConsult(input);
  const request = sync.book().pendingConsults[0];
  fake.state.authRequired = false;
  // 도구 응답이 오기 전에 대기 취소를 큐에 넣는다.
  let cancelled;
  Object.defineProperty(data, 'sent', { get() {
    cancelled ||= sync.cancelPendingConsult(structuredClone(request));
    return [sent];
  } });
  await sync.refresh();
  assert.ok(cancelled);
  assert.equal((await cancelled).pendingConsults, undefined);
  assert.equal((await open().load()).items.length, 0);
  assert.equal((await sync.bodies(sent.id)).length, 0);
  assert.equal((await sync.refresh()).idle, true);
});

test('목록에서 이미 제목과 받는 사람을 준 경우에도 주소를 얻는다', async () => {
  const fake = createMcpFake({ responses: { mail_query_url: { value: [sent] } } });
  const outlook = createOutlook({ fetch: fake.fetch });
  const [head] = await outlook.listSent();
  assert.deepEqual(head.to.map((t) => t.address), [a, b]);
  assert.deepEqual(fake.names(), ['mail_query_url']);
});

test('위원별로 따로 보낸 메일(같은 제목, 받는 사람만 다름)은 한 통씩 등록되고 묶음 표시를 지니며, 회신은 그 위원의 메일에만 붙는다', async () => {
  const { sync, data, open } = setup();
  const toA = { ...sent, id: G.IDS.sent1, conversationId: 'conv-a', toRecipients: [{ emailAddress: { address: a } }] };
  const toB = { ...sent, id: G.IDS.sent2, conversationId: 'conv-b', toRecipients: [{ emailAddress: { address: b } }] };
  data.sent = [toA, toB];
  const one = (to, topics) => ({ to: [to], subject: sent.subject, sentAt, batch: 'b1765700000000', assignments: [{ address: to, topics }] });
  const ra = await sync.registerConsult(one(a, ['보고서 1', '보고서 2']));
  const rb = await sync.registerConsult(one(b, ['보고서 2']));
  assert.ok(ra.ok && rb.ok);
  assert.deepEqual([ra.item.id, rb.item.id], [G.IDS.sent1, G.IDS.sent2]);
  const saved = (await open().load()).items;
  assert.deepEqual(saved.map((it) => [it.id, it.consult.batch, it.consult.assignments]), [
    [G.IDS.sent1, 'b1765700000000', [{ address: a, topics: ['보고서 1', '보고서 2'] }]], [G.IDS.sent2, 'b1765700000000', [{ address: b, topics: ['보고서 2'] }]],
  ]);
  // 대화가 다른 회신도 제목과 보낸 사람으로 — 그 위원에게 보낸 메일에만 붙는다.
  data.now += 3600_000;
  data.inbox = [reply(G.IDS.x, b, { conversationId: 'other-thread' }), reply(G.IDS.y, a, { conversationId: 'conv-a' })];
  assert.equal((await sync.refresh()).linked, 2);
  const after = sync.book().items;
  assert.deepEqual(after.map((it) => [it.id, it.replies.map((r) => r.id)]), [[G.IDS.sent1, [G.IDS.y]], [G.IDS.sent2, [G.IDS.x]]]);
  // 묶음 표시는 꼴이 맞을 때만 남긴다(model.js batchOf).
  const req = (batch) => normalizeConsultRequest({ to: [a], subject: 's', sentAt: 1, until: 2, batch });
  assert.equal(req('b1').batch, 'b1');
  assert.equal('batch' in req('<b>'), false);
  assert.equal('batch' in req(undefined), false);
});

test('카드에는 보냈다고 남았는데 추적에 없는 자문은 새로고침이 등록하고, 지우면 되살리지 않는다', async () => {
  const { data, fake, vault, book } = setup();
  const mail = { ...sent, sentDateTime: '2026-12-23T02:33:59Z', receivedDateTime: '2026-12-23T02:34:01Z' };
  data.sent = [mail];
  const at = Date.parse(mail.sentDateTime) + 90_000;
  data.now = at + 180_000;
  const record = { at, to: [a, b], subject: sent.subject, assignments: input.assignments, batch: 'round2' };
  const sync = createSync({ book, vault, outlook: createOutlook({ fetch: fake.fetch }), now: () => data.now, readConsultSends: async () => [record] });
  assert.equal((await sync.refresh({ force: true })).ok, true);
  assert.deepEqual(sync.book().items.map((it) => [it.id, it.consult.batch]), [[sent.id, 'round2']]);
  assert.deepEqual(sync.book().items[0].consult.assignments[0].topics, input.assignments[0].topics);
  assert.equal(sync.book().pendingConsults, undefined);
  await sync.refresh({ force: true });
  assert.equal(sync.book().items.length, 1);
  await sync.remove(sent.id);
  await sync.refresh({ force: true });
  assert.equal(sync.book().items.length, 0);
  assert.equal(sync.book().pendingConsults, undefined);
});

test('방금 보낸 것, 이 기능 이전의 발송, 이미 추적·대기·취소한 것은 채우지 않는다', () => {
  const at = Date.parse('2026-12-23T11:33:00+09:00');
  const r = { at, to: [a], subject: '자문', assignments: [] };
  const base = normalizeBook({});
  const missed = (book, s = r, t = at + 3600_000) => missedConsults({ ...base, ...book }, [s], t).length;
  assert.equal(missed({}), 1);
  assert.equal(missed({}, r, at + 30_000), 0);
  assert.equal(missed({}, { ...r, at: at - 86400_000 }), 0);
  const mail = { subject: '자문', to: [{ address: a }], sentAt: new Date(at - 60_000).toISOString() };
  assert.equal(missed({ items: [{ ...mail, consult: {} }] }), 0);
  assert.equal(missed({ items: [{ ...mail, to: [{ address: b }], consult: {} }] }), 1);
  assert.equal(missed({ pendingConsults: [{ ...r, sentAt: at - 20_000 }] }), 0);
  assert.equal(missed(rememberDropped(base, { ...r, sentAt: at - 20_000 })), 0);
});
