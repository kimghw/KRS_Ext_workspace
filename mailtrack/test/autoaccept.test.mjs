// 보낸메일 자동 인증의 일치 조건·장부·갱신 경합. Outlook과 탭 열기 모두 가짜로만 검사한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesSent } from '../autoaccept.js';
import { BLOCK_FROM, heldOpen } from '../block.js';
import { newItem, normalizeBook } from '../model.js';
import { createSync } from '../sync.js';
import { createBook } from '../store/book.js';
import { createVault, memoryBackend } from '../store/vault.js';

const me = 'me@krs.co.kr', who = 'kim@sample.org';
const subject = '자료 요청';
const receivedAt = '2026-12-19T03:00:00Z';
const at = Date.parse(receivedAt);
const notice = { from: who, to: me, subject: 'Re: ' + subject, receivedAt };
const mail = { id: 'sent', from: { address: me }, to: [{ address: who }], subject, sentAt: '2026-12-18T03:00:00Z' };
const link = 'http://block.krs.co.kr/mail/set_opt.php?ea=' + 'A1'.repeat(16) + '&id=' + 'AB'.repeat(64);
const alert = {
  id: 'held', from: { address: BLOCK_FROM }, to: [mail.from], receivedAt,
  subject: notice.subject + ' [인증 요청] 본 메일은 인증 요청 메일 입니다.',
};
const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
const body = {
  contentType: 'html',
  content: '<table>' + row('Subject', notice.subject) + row('From', who) + row('To', me) + row('Envelope From', who)
    + '</table><p>인증 만료 시간 : 2027-01-06 10:00</p><a href="' + link + '">[인증 허용+수신]</a>',
};

test('주소와 제목은 같은 발송 기록에 있어야 한다. 참조·도메인·부분 제목·전달·자동 회신은 제외한다', () => {
  for (const title of ['[RE] 자료   요청', '[외부] 답장：Re[2]: 자료 요청', subject]) {
    assert.equal(matchesSent({ ...notice, subject: title }, { ...mail, to: [{ address: who.toUpperCase() }] }), true, title);
  }
  for (const change of [
    { to: [{ address: 'other@sample.org' }], cc: mail.to }, { to: [{ address: 'kim@sub.sample.org' }] },
    { subject: '자료' }, { subject: '다른 건' }, { from: { address: 'other@krs.co.kr' } },
    { isDraft: true }, { sentAt: '' }, { sentAt: receivedAt }, { sentAt: '2026-12-20T03:00:00Z' },
  ]) assert.equal(matchesSent(notice, { ...mail, ...change }), false);
  for (const title of ['FW: 자료 요청', 'RE: 전달: 자료 요청', '[스팸] 자료 요청', 'Re:', '배달 실패', '자동 회신: 통지']) {
    assert.equal(matchesSent({ ...notice, subject: title }, { ...mail, subject: title }), false, title);
  }
  const system = 'postmaster@sample.org';
  assert.equal(matchesSent({ ...notice, from: system }, { ...mail, to: [{ address: system }] }), false);
});

function setup({ after = at - 60_000, items = [newItem(mail)], inbox = [alert], sent = [mail], incomplete = false } = {}) {
  let state = normalizeBook({ v: 2, me, autoAcceptAfter: after, items });
  let clock = at + 60_000;
  const opened = [], calls = [];
  const book = createBook({ normalize: normalizeBook, storage: {
    get: async (k) => ({ [k]: state }),
    set: async (obj) => { state = obj.mailtrackBook; },
  } });
  const api = {
    fetchInbox: async () => ({ mails: inbox, incomplete }),
    attachmentMeta: async (ids) => {
      calls.push(...ids);
      return ids.map((id) => ({ id, body, attachments: [] }));
    },
    fetchSent: async ({ skip = [] }) => ({ mails: sent.filter((s) => !skip.includes(s.id)) }),
  };
  const make = () => createSync({ book, vault: createVault(memoryBackend()), outlook: { run: (fn) => fn(api) },
    now: () => clock, requestAccept: async (url) => { opened.push(url); } });
  return { make, sync: make(), setTime: (ms) => { clock = ms; }, opened, calls, api, book };
}

test('등록 메일의 알림은 한 번만 자동 요청하고, 실제 수신 전에는 기다림이다', async () => {
  const ctx = setup();
  const r = await ctx.sync.refresh();
  assert.equal(r.ok, true);
  assert.equal(r.autoRequested, 1);
  assert.deepEqual(ctx.calls, ['held'], '같은 본문을 다시 조회하지 않는다');
  assert.deepEqual(ctx.opened, [link]);
  const [item] = ctx.sync.book().items;
  assert.equal(heldOpen(item).length, 1);
  assert.equal(item.status.responded, 0);
  ctx.setTime(at + 120_000);
  await ctx.make().refresh({ force: true });
  assert.deepEqual(ctx.opened, [link]);
});

test('이미 온 원문·과거 알림·불완전한 조회·중복 링크·제외한 수신처·발송 기록 불일치는 직접 확인으로 남긴다', async () => {
  const original = { id: 'original', subject: notice.subject, from: { address: who }, receivedAt: new Date(at + 1000).toISOString() };
  const off = newItem(mail);
  off.expect[0].state = 'excluded';
  for (const options of [
    { inbox: [alert, original] }, { after: at }, { incomplete: true }, { items: [off] },
    { inbox: [alert, { ...alert, id: 'another' }] }, { items: [{ ...newItem(mail), closed: true }] },
    { sent: [{ ...mail, to: [{ address: 'other@sample.org' }] }, { ...mail, id: 'second', subject: '다른 건' }] },
  ]) {
    const ctx = setup(options);
    const r = await ctx.sync.refresh({ force: true });
    assert.equal(r.ok, true);
    assert.deepEqual(ctx.opened, []);
    if (options.incomplete) assert.match(r.warnings.join(), /일부만/);
  }
});

test('갱신 시작 뒤 도착해 먼저 추적된 알림도 다음 자동 인증 구간에서 확인한다', async () => {
  const ctx = setup();
  ctx.setTime(at - 1000);
  await ctx.sync.refresh();
  assert.equal(ctx.sync.book().items[0].replies.length, 1);
  assert.deepEqual(ctx.opened, []);
  ctx.setTime(at + 1000);
  await ctx.sync.refresh();
  assert.deepEqual(ctx.opened, [link]);
});

test('다른 창과 동시에 갱신해도 한 번만 요청한다. 조회 중 끄거나 저장에 실패하면 요청하지 않는다', async () => {
  const both = setup();
  await Promise.all([both.sync.refresh(), both.make().refresh()]);
  assert.deepEqual(both.opened, [link]);
  const ctx = setup();
  const other = ctx.make();
  ctx.api.fetchSent = async () => {
    await other.settings({ autoAcceptSent: false });
    return { mails: [mail] };
  };
  assert.equal((await ctx.sync.refresh()).ok, true);
  assert.deepEqual(ctx.opened, []);
  const failed = setup();
  failed.book.update = async () => { throw new Error('저장 실패'); };
  assert.equal((await failed.sync.refresh()).ok, false);
  assert.deepEqual(failed.opened, []);
});
