// 공문 탭의 발송 확인부터 메일 탭의 회신 추적 카드까지. 실제 Outlook·로컬 다리·Claude를 부르지 않는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createDispatcher } from '../actions/dispatch.js';
import { registerGongmun } from '../actions/runners/gongmun.js';
import { createMailBox } from '../gmmailbox.js';
import { casesFrom } from '../src/consult.js';
import { createMailPanel } from '../mailtrack/index.js';
import { memoryBackend } from '../mailtrack/store/vault.js';
import { createMcpFake } from '../mailtrack/test/fixtures/mcpfake.mjs';
import { SENT } from '../mailtrack/test/fixtures/graph.mjs';

const recipient = address => ({ emailAddress: { address } });

async function setup(t) {
  const { window } = new JSDOM(readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
  const doc = window.document;
  const $ = id => doc.getElementById(id);
  let time = Date.parse(SENT[0].sentDateTime);
  const now = () => time;
  const data = {};
  const storage = { get: async () => structuredClone(data), set: async v => Object.assign(data, structuredClone(v)) };
  // Outlook에서 직접 보낸 메일과 패널의 발송·임시저장 호출을 따로 센다.
  const sent = [];
  const writes = [];
  const fake = createMcpFake({ responses: {
    mail_query_url: ({ filter_params }) => ({ value: sent
      .filter(m => Date.parse(m.receivedDateTime) >= Date.parse(filter_params.received_date_from)
        && Date.parse(m.receivedDateTime) <= Date.parse(filter_params.received_date_to))
      .map(({ id, receivedDateTime, from }) => ({ id, receivedDateTime, from })) }),
    mail_query_if_emaidID: ({ message_ids }) => ({ value: sent.filter(m => message_ids.includes(m.id)) }),
    test_handler: () => ({ value: [] }),
  } });
  const mail = createMailPanel({ root: $('mail'), storage, now, fetch: fake.fetch, vaultBackend: memoryBackend() });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  const actions = createDispatcher({ now });
  registerGongmun(actions, {
    bridgeRoot: async () => 'E:\\fake', outlookSettings: async () => ({}),
    saveDraft: async () => { writes.push('mail_draft'); return { ok: true, draftId: 'draft' }; },
    sendMail: async ({ to, cc, subject }) => {
      writes.push('mail_send');
      sent.push({ ...SENT[0], subject, toRecipients: to.map(recipient), ccRecipients: cc.map(recipient) });
      return { ok: true, to, cc, subject };
    },
  });
  const titles = ['구조 안전성', '안전 설비', '환경 검토', '검사 기준'];
  const consult = {
    edited: true, files: [],
    works: titles.map((title, i) => ({ id: String(i), report: `[자문${i + 1}] 본문 - ${title}.pdf` })),
    experts: [
      { name: '김위원', email: 'Kim@example.org', works: ['0', '1', '2', '3'] },
      { name: '이위원', email: 'lee@example.org', works: ['1'] },
    ],
  };
  const draft = { method: '서면', subject: titles.join('\n'), from: '2026-12-14', to: '2026-12-18', cases: casesFrom(consult) };
  const ctx = { me: '작성자', preset: { dept: '검토팀' }, consult, works: consult.works };
  const box = createMailBox({
    doc, actions, storage, now, current: () => ({ kind: 'consult', draft, ctx }),
    preset: async () => ({ me: ctx.me, setup: null, today: draft.from }),
    registerConsultMail: payload => mail.registerConsult(payload),
  });
  await setImmediate();
  const subject = '[서면 자문 요청] 최종 검토 <4건>';
  for (const [id, value] of [['gmMailSubject', subject], ['gmMailCc', 'office@example.org']]) {
    $(id).value = value;
    $(id).dispatchEvent(new window.Event('input', { bubbles: true }));
  }
  async function complete() {
    time += 3 * 60_000;
    const before = writes.length;
    $('gmMailComplete').click();
    await setImmediate();
    await box.flush();
    assert.equal(writes.length, before, '완료는 발송하거나 임시저장하지 않는다');
    assert.ok(!fake.names().some(name => name === 'mail_send' || name === 'mail_draft'));
    assert.match($('gmMailStatus').textContent, /회신 추적/);
    assert.deepEqual(data.mailtrackBook.items.map(item => item.id), [SENT[0].id]);
    assert.deepEqual(data.mailtrackBook.pendingConsults ?? [], []);
  }
  return { $, box, mail, fake, sent, writes, data, titles, subject, complete };
}

test('발송한 자문 메일을 메일 탭에 한 번 등록하고 같은 도메인의 두 위원에게 서로 다른 의견서 목록을 표시한다', async (t) => {
  const { $, box, mail, fake, sent, data, titles, subject, complete } = await setup(t);
  $('gmMailSend').click();
  assert.deepEqual(fake.calls, []);
  $('gmMailSend').click();
  await setImmediate();
  await box.flush();
  assert.equal(sent.length, 1, $('gmMailStatus').textContent);
  assert.match($('gmMailStatus').textContent, /회신 추적을 등록했습니다/);
  assert.equal(data.mailtrackBook.items.length, 1);
  const item = data.mailtrackBook.items[0];
  assert.equal(item.id, SENT[0].id);
  assert.deepEqual(item.consult.assignments, [
    { address: 'kim@example.org', topics: titles }, { address: 'lee@example.org', topics: [titles[1]] },
  ]);
  await complete();
  await mail.show();
  await mail.state().bg;
  const cards = $('mtList').querySelectorAll('.mt-item');
  assert.equal(cards.length, 1);
  assert.equal(cards[0].querySelector('.mt-subj').textContent, subject);
  // 배지는 무엇의 수인지 붙인다 — 회신한 위원 수(2026-12-17 사용자 지정: "회신 4/8 이라고 되어 있고").
  assert.equal(cards[0].querySelector('.mt-badge').textContent, '위원 0/2 회신');
  assert.equal(cards[0].querySelector('.mt-consult-count').textContent, '자문 서류 0/13');
  cards[0].click();
  const lists = $('mtConsultList').querySelectorAll('details');
  assert.deepEqual([...lists].map(el => [el.dataset.who, el.querySelectorAll('li').length]), [
    ['kim@example.org', 8], ['lee@example.org', 5],
  ]);
  assert.match(lists[0].textContent, /검사 기준/);
  assert.match(lists[1].textContent, /안전 설비/);
  assert.doesNotMatch(lists[1].textContent, /검사 기준/);
});

test('임시저장한 초안을 Outlook에서 보낸 뒤 완료를 누르면 참조를 뺀 위원별 배정을 한 번만 등록한다', async (t) => {
  const { $, mail, sent, writes, data, titles, subject, complete } = await setup(t);
  $('gmMailDraft').click();
  await setImmediate();
  assert.deepEqual(writes, ['mail_draft']);
  assert.equal(data.mailtrackBook?.items?.length ?? 0, 0);
  sent.push({
    ...SENT[0], subject,
    toRecipients: ['kim@example.org', 'LEE@example.org'].map(recipient),
    ccRecipients: [recipient('office@example.org')],
  });
  await complete();
  assert.match($('gmMailStatus').textContent, /회신 추적을 등록했습니다/);
  await complete();
  assert.match($('gmMailStatus').textContent, /이미/);
  assert.deepEqual(writes, ['mail_draft']);
  await mail.show();
  await mail.state().bg;
  assert.equal($('mtList').querySelectorAll('.mt-item').length, 1);
  assert.equal($('mtList').querySelector('.mt-subj').textContent, subject);
  const [item] = data.mailtrackBook.items;
  assert.equal(Date.parse(item.sentAt), Date.parse(SENT[0].sentDateTime));
  assert.deepEqual(item.expect.map(e => e.key), ['addr:kim@example.org', 'addr:lee@example.org']);
  assert.deepEqual(item.consult.assignments, [
    { address: 'kim@example.org', topics: titles }, { address: 'lee@example.org', topics: [titles[1]] },
  ]);
});
