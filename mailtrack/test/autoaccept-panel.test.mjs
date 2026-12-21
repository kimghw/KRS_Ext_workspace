// 추적 등록 없이 보낸메일 자동 인증 — 실제 패널·장부·Outlook 어댑터를 조립하고 MCP·탭 열기·저장소만 흉내 낸다.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createMailPanel } from '../index.js';
import { memoryBackend } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';
import { ME, SENT, listShape, metaView } from './fixtures/graph.mjs';

const START = Date.parse('2026-10-12T00:00:00Z');
const sender = SENT[0].toRecipients[0].emailAddress.address;
const subject = 'RE: ' + SENT[0].subject;
const token = 'B2'.repeat(64);
const url = 'http://block.krs.co.kr/mail/set_opt.php?ea=' + 'A1'.repeat(16) + '&id=' + token;
const block = { emailAddress: { address: 'block@krs.co.kr' } };
const notice = {
  id: 'notice-auto-1', receivedDateTime: '2026-10-12T00:00:30Z', isDraft: false, hasAttachments: false,
  from: block, sender: block, toRecipients: [{ emailAddress: { address: ME } }],
  subject: subject + ' [인증 요청] 본 메일은 인증 요청 메일 입니다. [Certification request] This is an authentication request mail.',
};
const body = {
  contentType: 'html', content: '<html><body><div>인증 만료 시간 : 2026-11-01 09:00</div>'
    + '<table><tr><td>Subject</td><td>' + subject + '</td></tr><tr><td>From</td><td>' + sender + '</td></tr>'
    + '<tr><td>To</td><td>' + ME + '</td></tr><tr><td>Envelope From</td><td>' + sender + '</td></tr></table>'
    + '<a href="' + url.replace('&', '&amp;') + '">[인증 허용+수신]</a></body></html>',
};

async function until(check, what) {
  for (let i = 0; i < 300 && !check(); i++) await wait(10);
  assert.ok(check(), what);
}

function fixture(t, { failOpen = false } = {}) {
  let clock = START;
  const opened = [], logs = [], mem = {};
  const storage = {
    get: async (key) => ({ [key]: structuredClone(mem[key]) }),
    set: async (patch) => Object.assign(mem, structuredClone(patch)),
  };
  const fake = createMcpFake({ responses: {
    test_handler: ({ filter_params }) => {
      const at = Date.parse(notice.receivedDateTime);
      return listShape(at <= clock && at >= Date.parse(filter_params.received_date_from) ? [notice] : []);
    },
    mail_attachment_meta: ({ message_ids }) => listShape(message_ids.includes(notice.id) ? [metaView({ ...notice, body })] : []),
  } });
  async function show() {
    const { window } = new JSDOM('<section id="mail" class="mail hidden"></section>');
    const $ = (id) => window.document.getElementById(id);
    const mail = createMailPanel({
      root: $('mail'), $, storage, vaultBackend: memoryBackend(), fetch: fake.fetch, now: () => clock, heldRefreshMs: 20,
      async openTab(...args) {
        opened.push(args);
        if (failOpen) throw new Error('탭을 열 수 없음 ' + args[0]);
      },
      logEvent: (kind, ok, text, data) => logs.push({ kind, ok, text, data }),
    });
    t.after(() => { mail.hide(); window.close(); });
    mail.wire();
    await mail.show();
    await mail.state().bg;
    return { mail, toggle: $('mtAutoAcceptSent'), status: $('mtMsg') };
  }
  return { show, fake, opened, logs, mem, advance: () => { clock += 60_000; } };
}

test('빈 장부에서도 보낸 편지함과 대조해 새 알림만 배경 탭으로 한 번 요청하고 다시 조회한다', async (t) => {
  const { show, fake, opened, logs, mem, advance } = fixture(t);
  const { mail, toggle } = await show();
  assert.equal(toggle.checked, true);
  assert.equal(mem.mailtrackBook?.autoAcceptAfter, START);
  assert.deepEqual(opened, []);
  advance();
  fake.reset();
  await mail.reload();
  for (const name of ['test_handler', 'mail_attachment_meta', 'mail_query_url', 'mail_query_if_emaidID']) {
    assert.ok(fake.names().includes(name), name);
  }
  const sent = fake.calls.find((c) => c.name === 'mail_query_url');
  assert.ok(Date.parse(sent.arguments.filter_params.received_date_from) <= Date.parse(SENT[0].receivedDateTime), '알림보다 먼저 보낸 메일까지 조회');
  assert.deepEqual(opened, [[url, { active: false }]]);
  assert.deepEqual(mem.mailtrackBook.items, [], '자동 인증으로 추적 항목을 만들지 않는다');
  advance();
  await until(() => fake.names().filter((n) => n === 'test_handler').length >= 2 && !mail.state().refreshRun, '요청 뒤 자동 새로고침');
  await mail.reload();
  mail.hide();
  const next = await show();
  await next.mail.reload();
  assert.equal(opened.length, 1, '재조회하거나 패널을 다시 열어도 같은 알림은 한 번만');
  assert.equal(logs.filter((l) => l.ok && l.text.includes('자동 인증 요청 1건')).length, 1);
  for (const value of [sender, ME, SENT[0].subject, 'block.krs.co.kr', token]) assert.ok(!JSON.stringify(logs).includes(value), '로그에 주소·제목·인증 링크를 남기지 않는다');
  assert.ok(!JSON.stringify(mem).includes(token), '장부에 인증 링크를 남기지 않는다');
  assert.equal(fake.open, 0);
});

test('탭 열기 오류에 인증 링크가 들어 있어도 화면과 기록에는 남기지 않고 새로고침으로 재시도하지 않는다', async (t) => {
  const { show, opened, logs, mem, advance } = fixture(t, { failOpen: true });
  const { mail, status } = await show();
  advance();
  await mail.reload();
  assert.deepEqual(opened, [[url, { active: false }]]);
  assert.ok(!status.textContent.includes(token));
  assert.ok(!JSON.stringify({ logs, mem }).includes(token));
  advance();
  await mail.reload();
  assert.equal(opened.length, 1);
});

test('설정에서 끄면 패널을 다시 열어도 자동 인증하지 않고 다시 켜도 그 사이에 온 알림을 열지 않는다', async (t) => {
  const { show, opened, mem, advance } = fixture(t);
  const { mail, toggle } = await show();
  toggle.click();
  await until(() => mem.mailtrackBook?.settings.autoAcceptSent === false, '자동 인증 끄기 저장');
  mail.hide();
  advance();
  const next = await show();
  assert.equal(next.toggle.checked, false);
  await next.mail.reload();
  assert.deepEqual(opened, []);
  next.toggle.click();
  await until(() => mem.mailtrackBook.settings.autoAcceptSent === true, '자동 인증 다시 켜기 저장');
  advance();
  await next.mail.reload();
  assert.deepEqual(opened, []);
});
