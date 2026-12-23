// 공문 탭의 발송 확인부터 메일 탭의 회신 추적 카드까지. 실제 Outlook·로컬 다리·Claude를 부르지 않는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createDispatcher } from '../actions/dispatch.js';
import { registerGongmun } from '../actions/runners/gongmun.js';
import { createMailBox, MAIL_KEY, MAIL_TEMPLATES_KEY } from '../gmmailbox.js';
import { casesFrom } from '../src/consult.js';
import { consultMailGroups } from '../src/consultmailgroup.js';
import { createMailPanel } from '../mailtrack/index.js';
import { memoryBackend } from '../mailtrack/store/vault.js';
import { createMcpFake } from '../mailtrack/test/fixtures/mcpfake.mjs';
import { SENT } from '../mailtrack/test/fixtures/graph.mjs';

const recipient = address => ({ emailAddress: { address } });

test('발송 기록이 기준이다. 같은 카드의 세 통과 추가 한 통을 함께 세고 다른 라운드·삭제된 카드는 구분한다', () => {
  const works = [{card:{id:'consult'}}, {card:{id:'consult:second',rootId:'consult',round:2}}];
  const sent = ['first','first','first','changed'].map((batch,i) => ({at:i+1, batch, subject:i===3?'바뀐 제목':'원 제목'})).reverse();
  const slots = {
    consult: {sent, batch:{id:'changed',subject:'바뀐 제목'}},
    'consult:second': {sent:[{at:8,batch:'other',subject:'원 제목'}]},
    'consult:removed': {sent:[{at:9,batch:'removed',subject:'원 제목'}]},
  };
  const {groupOf,roundOf,seriesOf} = consultMailGroups(works,slots);
  const items = [...sent.map(r=>r.batch),'other','removed'].map(batch=>({consult:{batch}}));
  assert.deepEqual(items.map(groupOf), ['first','first','first','first','other','']);
  assert.deepEqual(items.map(roundOf), [1,1,1,1,2,0]);
  assert.deepEqual(items.map(seriesOf), ['consult','consult','consult','consult','consult',''], '라운드가 이어진 카드는 같은 열쇠(1R 카드)');
  slots['consult:second'].sent.push({at:10,batch:'changed'});
  assert.equal(consultMailGroups(works,slots).groupOf(items[0]), '', '발송 기록이 겹치면 추측하지 않는다');
});

test('묶음 번호가 없는 예전 추가 한 통은 같은 발송 기록이 한 카드에만 있을 때 합친다', () => {
  const works = [{ card:{ id:'consult' } },{ card:{ id:'consult:other' } }];
  const at = Date.parse('2026-12-23T05:45:19Z');
  const old = { at, to:['extra@example.org'], subject:'다른 제목' };
  const item = { sentAt:new Date(at).toISOString(), subject:old.subject, to:[{ address:old.to[0] }], consult:{} };
  const slots = { consult:{ sent:[old, {at:at-3600000,batch:'first',subject:'원 제목'}] } };
  const {groupOf} = consultMailGroups(works,slots);
  assert.equal(groupOf(item), 'first');
  assert.equal(groupOf({...item, sentAt:new Date(at+3600000).toISOString()}), '');
  assert.equal(groupOf({...item, subject:'또 다른 제목'}), '');
  slots['consult:other'] = { sent:[old] };
  assert.equal(consultMailGroups(works,slots).groupOf(item), '');
});

test('위원별 이어 보내기는 공통 틀 교체 후에도 기존 제목·첨부·묶음과 새 본문을 쓴다', async t => {
  const id = 'consult:first', subject = '[자문 요청] 검토 문서';
  const cases = ['가', '나', '다', '라'].map((name, i) => ({ name, email: 'person' + i + '@example.org', report: '검토 문서' }));
  const draft = { method: '서면', subject: '검토 문서', cases };
  const ctx = { me: '작성자', preset: { dept: '연구팀' } };
  const extras = [{ name: '자문의견서.docx', size: 1, dataUrl: 'data:;base64,QQ==' }];
  const saved = {
    [MAIL_KEY]: { [id]: { split: true, off: [cases[3].email] } },
    [MAIL_TEMPLATES_KEY]: { consult: { subject, body: '이전 안내' } },
  };
  const storage = { get: async () => structuredClone(saved), set: async patch => Object.assign(saved, structuredClone(patch)) };
  const fake = createMcpFake({ tools: ['mail_send'], responses: { mail_send: { status: 'success' } } });
  const actions = createDispatcher(), tracking = [], staged = [];
  let deleted = false;
  registerGongmun(actions, {
    bridgeRoot: async () => 'E:\\fake', outlookSettings: async () => ({ fetchFn: fake.fetch }),
    stashFiles: async files => {
      staged.push(files.map(f => f.dataUrl));
      return { group: 'test', files: files.map(f => ({ name: f.name, path: f.name })) };
    },
    dropStash: async () => {},
  });
  async function open() {
    const { window } = new JSDOM(readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
    const doc = window.document, $ = key => doc.getElementById(key);
    const box = createMailBox({
      doc, actions, storage, waitForNext: async () => {},
      current: () => ({ kind: 'consult', cardId: id, draft, ctx, extras }),
      preset: async () => ({ me: ctx.me, setup: null, today: '2026-12-23' }),
      checkConsultCard: async key => {
        assert.equal(key, id);
        if (deleted) throw new Error('삭제된 자문');
      },
      registerConsultMail: async payload => { tracking.push(payload); return { ok: true }; },
    });
    t.after(async () => { await box.flush(); window.close(); });
    await setImmediate();
    const send = async () => {
      $('gmMailSend').click();
      $('gmMailSend').click();
      await setImmediate();
      await box.flush();
    };
    return { $, box, send };
  }
  const first = await open();
  await first.send();
  assert.equal(fake.calls.length, 3, first.$('gmMailStatus').textContent);
  saved[MAIL_TEMPLATES_KEY].consult = { subject: '[서면 자문 요청] 한국선급 -{자문주제요약}', body: '현재 안내' };
  saved[MAIL_KEY][id].off = cases.slice(0, 3).map(c => c.email);
  const { $, box, send } = await open();
  assert.equal($('gmMailSubject').value, subject);
  assert.match($('gmMailBody').value, /현재 안내/);
  assert.ok($('gmMailSubject').readOnly);
  extras[0] = { ...extras[0], dataUrl: 'data:;base64,Qg==' };
  box.update();
  await send();
  assert.match($('gmMailStatus').textContent, /첨부가 다릅니다/);
  assert.equal(staged.length, 3, '이름과 크기가 같은 구버전도 준비 전에 막는다');
  extras[0] = { ...extras[0], dataUrl: 'data:;base64,QQ==' };
  box.update();
  await send();
  assert.equal(fake.calls.length, 4, $('gmMailStatus').textContent);
  const last = fake.calls[3].arguments;
  assert.equal(last.subject, subject);
  assert.deepEqual(last.to_recipients, [cases[3].email]);
  assert.match(last.body, /현재 안내/);
  assert.doesNotMatch(last.body, /이전 안내/);
  assert.deepEqual(last.attachments, fake.calls[0].arguments.attachments);
  assert.deepEqual(staged[3], staged[0]);
  assert.equal(tracking.length, 4);
  assert.equal(new Set(tracking.map(m => m.batch)).size, 1);
  $('gmMailContinue').click();
  assert.match($('gmMailSubject').value, /^\[서면 자문 요청\] 한국선급/);
  $('gmMailPeople').querySelector('[data-key="person3@example.org"]').click();
  deleted = true;
  await send();
  assert.match($('gmMailStatus').textContent, /삭제된 자문/);
  assert.equal(fake.calls.length, 4, 'Outlook 연결 후 삭제를 확인해도 발송 요청을 보내지 않는다');
  assert.equal(saved[MAIL_KEY][id].batch.id, tracking[0].batch);
  deleted = false;
  await send();
  assert.equal(fake.calls.length, 5);
  assert.match(tracking[4].subject, /^\[서면 자문 요청\] 한국선급/);
  assert.equal(tracking[4].batch, tracking[0].batch, '직접 제목을 바꿔도 같은 카드의 회신은 함께 추적한다');
});

test('같은 카드에서 제목이 바뀌어 분리된 추가 발송은 다음 발송부터 원 제목과 첨부 이름을 확인한다', async t => {
  const { window } = new JSDOM(readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
  const doc = window.document, $ = id => doc.getElementById(id);
  const draft = { method: '서면', subject: '검토', cases: [{name:'다음',email:'next@example.org',report:'검토'}] };
  const saved = {
    [MAIL_KEY]: { consult: { split: true, batch: {id:'late',subject:'다른 제목'},
      sent: [{ at:2, batch:'late', files:2, subject:'다른 제목' }, { at:1, batch:'first', files:2, subject:'원 제목' }] } },
    [MAIL_TEMPLATES_KEY]: { consult: {subject:'새 기본값',body:'현재 안내'} },
  };
  const box = createMailBox({ doc, storage: {get:async () => saved}, actions: {},
    current: () => ({kind:'consult',cardId:'consult',draft,ctx:{me:'작성자',preset:{dept:'연구팀'}},
      extras:[{name:'예전.docx',size:1,dataUrl:'data:;base64,QQ=='}]}) });
  t.after(() => window.close());
  await setImmediate();
  assert.equal($('gmMailSubject').value, '원 제목');
  box.applyTracking({ items: [
    { consult:{batch:'first'},subject:'원 제목',attachments:[{name:'보고서.pdf'},{name:'의견서.docx'}] },
    { consult:{batch:'first',sourceBatch:'late'},subject:'다른 제목' },
  ] });
  assert.equal($('gmMailSubject').value, '원 제목');
  $('gmMailSend').click();
  assert.match($('gmMailStatus').textContent, /첨부가 다릅니다/);
  box.removeCard('consult', true);
  assert.equal($('gmMailSubject').value, '');
  assert.ok($('gmMailSend').disabled);
});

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
