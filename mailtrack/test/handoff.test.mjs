// 자문 위원의 보내온 서류 확인 · 위원 상세 정리 · 위원별 PDF 일괄 송부(2026-12-19 사용자 지정: "자문위원 클릭을 하면, 보낸매일(이미 나와 있는거라 중복), 받을 것/자문에서 정함..
// 이건 왜 필요하냐 … 받은 회신은 기본적으로 접어줘, 다운로드는 수신처별 회신/자문 서류에서 … 본문/첨부 모두 받기를 넣으면 될거 같아" · "각 위원별 확인된 자문위원의 내용을
// 각 zip 파일로 담당 행정지원에게 보내도록 해줘, 각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘"). 화면은 jsdom 에서 진짜 createMailPanel(장부 저장소·메모리 금고)로,
// 송부(받는 사람 찾기·보내기)는 흉내(consultHandoff) — 실제로 보내지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readZip } from '../../src/zip.js';
import { createMailPanel } from '../index.js';
import { confirmStamp, consultPeople, consultStates, consultSummary } from '../consult.js';
import { handoffGroup, handoffName } from '../handoff.js';
import { createVault, memoryBackend } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';
import { normalizeBook } from '../model.js';

const LEE = 'lee@example.org';
const KIM = 'kim@example.org';
const now = () => Date.parse('2026-12-19T12:00:00Z');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const until = async (ok, what = '') => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok(), `기다렸지만 되지 않았습니다${what ? `: ${what}` : ''}`);
};

/** 위원별로 보낸 묶음 두 통 — 이 위원(LEE)은 의견서·신분증을 두 통에 나눠 보냈고 김 위원은 이력서 하나. 서류 검사 결과를 미리 둔다(Claude 를 부르지 않는다). */
function sample({ batch = 'b1' } = {}) {
  const mail = (id, to, topics, replies) => ({
    id, subject: '[서면 자문 요청] 선적 전 점검 외 1건', to: [to], sentAt: '2026-12-15T08:00:00Z', webLink: `https://outlook.example/${id}`,
    consult: { requestedAt: now(), batch, assignments: [{ address: to, topics }] },
    expect: [{ key: `addr:${to}`, addresses: [to], state: 'done', label: to }],
    replies,
  });
  const reply = (id, from, at, attachments, patch = {}) => ({
    id, key: `addr:${from}`, from: { address: from, name: from }, kind: 'reply', counted: true, review: 'accepted', receivedAt: at, subject: 'RE: 자문',
    attachments: attachments.map(([aid, name, size]) => ({ id: aid, name, size, stored: true })), hasAttachments: attachments.length > 0, ...patch,
  });
  const book = normalizeBook({ settings: { autoRefreshMin: 0 }, items: [
    mail('s1', LEE, ['선적 전 점검'], [
      reply('r1', LEE, '2026-12-18T01:00:00Z', [['a1', '자문의견서.pdf', 11], ['a2', '신분증 사본.jpg', 12]]),
      reply('r2', LEE, '2026-12-19T01:00:00Z', [['a3', '자문의견서.pdf', 13], ['a4', '통장 사본.jpg', 14]]),
      reply('rx', LEE, '2026-12-19T02:00:00Z', [['ax', '거부한 것.pdf', 5]], { review: 'rejected' }),
    ]),
    mail('s2', KIM, ['화재 예방'], [reply('k1', KIM, '2026-12-18T03:00:00Z', [['b1', '이력서.pdf', 9]])]),
  ] });
  for (const it of book.items) {
    for (const p of consultPeople(it)) {
      it.consult.review = { people: [{ address: p.address, stamp: p.stamp, checkedAt: now(), warnings: [],
        checks: p.rows.map((r, i) => (i === 0 ? { state: 'received', name: '자문의견서.pdf' } : i === 1 ? { state: 'review', name: '신분증 사본.jpg', note: '사본 여부 확인 필요' } : { state: 'received', name: '서류.pdf' })) }] };
    }
  }
  return book;
}

const FILES = [
  ['s1', 'r1', 'a1', '자문의견서.pdf', '%PDF 첫 판'], ['s1', 'r1', 'a2', '신분증 사본.jpg', 'JPG 신분증'],
  ['s1', 'r2', 'a3', '자문의견서.pdf', '%PDF 서명본'], ['s1', 'r2', 'a4', '통장 사본.jpg', 'JPG 통장'],
  ['s1', 'rx', 'ax', '거부한 것.pdf', '%PDF 거부'], ['s2', 'k1', 'b1', '이력서.pdf', '%PDF 이력서'],
];

async function mailWith(t, { handoff = null, book = sample(), files = FILES, buildPdf = async parts => ({ bytes: enc(parts.map(f => dec(f.bytes)).join("|")) }) } = {}) {
  const { window } = new JSDOM('<section id="mail"></section>', { pretendToBeVisual: true });
  const $ = (id) => window.document.getElementById(id);
  const store = { mailtrackBook: book };
  const storage = { get: async () => structuredClone(store), set: async (o) => Object.assign(store, structuredClone(o)) };
  const vaultBackend = memoryBackend();
  const vault = createVault(vaultBackend);
  for (const [itemId, messageId, attachmentId, name, text] of files) await vault.putFile({ itemId, messageId, attachmentId, name, bytes: enc(text) });
  await vault.putBody({ itemId: 's1', messageId: 'r1', subject: 'RE: 자문', contentType: 'text', content: '의견서 보냅니다' });
  await vault.putBody({ itemId: 's1', messageId: 'r2', subject: 'RE: 자문', contentType: 'text', content: '서명본입니다' });
  const saved = [], logs = [];
  const mail = createMailPanel({
    root: $('mail'), now, storage, vaultBackend, fetch: createMcpFake().fetch, logEvent: (...a) => logs.push(a),
    download: async (f) => { saved.push(f); }, openTab: () => {},
    consultBundle: { buildPdf, expert: async (a) => (a === LEE ? { name: '이가상', org: '가상대학교' } : a === KIM ? { name: '김가상', org: '' } : null) },
    ...(handoff ? { consultHandoff: handoff, handoffLock: (fn) => fn() } : {}),
  });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  return { window, $, store, storage, mail, saved, logs, item: (id) => store.mailtrackBook.items.find((x) => x.id === id) };
}

/** 흉내 송부 — plan 은 행정 담당 홍길동, send 는 받은 기록·ZIP 을 적어 둔다. failFor 의 위원 이름이면 던진다. */
function fakeHandoff({ failFor = '', to = { id: 'hgd', name: '홍길동', title: '선임', dept: '총무팀' }, why = '', teams = false } = {}) {
  const sent = [], plans = [];
  return {
    sent, plans,
    plan: async ({ assignments }) => { plans.push(assignments); return { card: { name: '선적 전 점검 외 1건', project: 'P' }, project: '[SOC] 과제', docs: '자문 후 공문 D-9(2026-12-19)', admin: { name: '홍길동' }, to: why ? null : to, hits: why ? [to] : [to], why }; },
    way: async () => ({ channel: 'memo', teams, why: teams ? '' : 'Teams MCP 가 연결돼 있지 않습니다' }),
    find: async () => [to],
    draft: ({ who, plan }) => ({
      messageTitle: `${plan.project} 자문비 지출 요청`,
      messageBody: `${plan.docs} 관련 ${who} 위원의 자문비 지출을 부탁드립니다.`,
    }),
    title: (i) => i.messageTitle ?? `자문 서류 송부 — ${i.who}`,
    lines: (i) => i.messageBody?.split('\n') ?? [`자문: ${i.subject}`, ...(i.docs ? [`관련 공문: ${i.docs}`] : [])],
    approve: (input) => ({ record: { action: 'mail.handoff', input, hash: 'x', v: 1, by: 'ui' }, confirmed: 'x' }),
    sendApproved: async ({ approval, file }) => {
      const { input } = approval.record;
      sent.push({ approval, input, file });
      return { ok: true, channel: input.channel, to: input.to.id, file: input.file, size: file.bytes.length };
    },
    send: async ({ input, file }) => {
      if (failFor && input.who.startsWith(failFor)) throw new Error('쪽지를 보내지 못했습니다');
      sent.push({ input, file });
      return { ok: true, channel: input.channel, to: input.to.id, file: input.file, size: file.bytes.length };
    },
  };
}

/** 송부 창은 채널이나 위원을 바꾸면 다시 그려져서 입력 칸은 매번 새로 찾는다. */
function messageEditor($, window) {
  const find = selector => $('mail').querySelector('.mt-pop ' + selector);
  const title = () => find('input[data-field="messageTitle"]');
  const body = () => find('textarea[data-field="messageBody"]');
  function change(node, value, event = 'input') {
    node.value = value;
    node.dispatchEvent(new window.Event(event, { bubbles: true }));
  }
  return {
    find,
    read: () => [title().value, body().value],
    write: (name, text) => { change(title(), name); change(body(), text); },
  };
}

test('선택한 위원의 PDF 이름을 한 명일 때는 ZIP에도 쓰고, 여러 명이면 인원수로 표시한다', () => {
  const lee = { name: '자문서류_이가상_가상대.pdf', who: '이가상(가상대)', subject: '점검' };
  const kim = { name: '자문서류_김가상.pdf', who: '김가상', subject: '점검' };
  assert.equal(handoffName({ name: '이가상', org: '가상대학교' }, LEE), '자문서류_이가상_가상대.zip');
  assert.equal(handoffName({}, 'kim.g@x.kr'), '자문서류_kim.g.zip');
  assert.equal(handoffGroup([lee]).file, '자문서류_이가상_가상대.zip');
  assert.deepEqual(handoffGroup([lee, kim]), { who: '이가상(가상대) 외 1명', file: '자문서류_2명.zip', subject: '점검', project: '', docs: '' });
});

test('사람의 확인 — 지금 받은 서류의 지문으로. 확인하면 완료(서류 부족·확인 필요여도), 새 회신·거부로 서류가 바뀌면 풀리고 낡은 확인으로 남는다. 규칙의 판은 지문에 없다', () => {
  const book = sample();
  const it = book.items[0];
  const [p] = consultPeople(it);
  assert.equal(consultStates(it).get(`addr:${LEE}`), 'review');
  assert.equal(consultSummary(it).done, false);
  it.consult.confirms = [{ address: LEE, stamp: p.sign, at: '2026-12-19T12:00:00Z' }];
  const [q] = consultPeople(it);
  assert.ok(q.confirm && !q.confirmStale);
  assert.equal(consultStates(it).get(`addr:${LEE}`), 'done', '확인한 위원은 완료');
  assert.equal(consultSummary(it).done, true);
  assert.equal(q.sign, confirmStamp({ topics: p.topics, attachments: p.attachments }));
  // 새 회신(첨부)이 오면 지문이 바뀐다.
  it.replies.push({ ...it.replies[0], id: 'r3', receivedAt: '2026-12-19T05:00:00Z', attachments: [{ id: 'a9', name: '이력서.pdf', size: 3, stored: true, isInline: false }] });
  const [r] = consultPeople(normalizeBook(book).items[0]);
  assert.ok(!r.confirm && r.confirmStale, '서류가 바뀌면 다시 확인');
  // 정규화 — 쓰레기는 버리고 위원마다 하나.
  const n = normalizeBook({ items: [{ ...book.items[0], consult: { ...book.items[0].consult, confirms: [{ address: LEE.toUpperCase(), stamp: 'x', at: 'a' }, { address: '', stamp: 'y' }, 3],
    handoffs: [{ address: LEE, at: '2026-12-19T00:00:00Z', to: { id: 'hgd', name: '홍길동', title: '버림' }, channel: 'memo', file: 'z.zip', stamp: 's' }, { address: KIM }] } }] }).items[0].consult;
  assert.deepEqual(n.confirms, [{ address: LEE, stamp: 'x', at: 'a' }]);
  assert.deepEqual(n.handoffs, [{ address: LEE, stamp: 's', at: '2026-12-19T00:00:00Z', to: { id: 'hgd', name: '홍길동' }, channel: 'memo', file: 'z.zip' }]);
});

test('묶음에서 연 위원 상세 — 보낸 메일은 얇은 머리(위원 이름 · 보낸 때 · Outlook · 완료), 받을 것 칸·맨 아래 ZIP 은 숨기고, 서류 목록은 펴 두고, 받은 회신은 모두 접힌 채', async (t) => {
  const { $ } = await mailWith(t);
  const rows = [...$('mtList').querySelectorAll('.mt-person')];
  assert.equal(rows.length, 2);
  rows[0].querySelector('button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'), '위원 상세');
  assert.equal($('mtHeader').querySelector('.mt-title').textContent, '이가상(가상대학교)');
  assert.match($('mtHeader').querySelector('.mt-member-meta').textContent, /보냄Outlook에서 열기/);
  assert.equal($('mtHeader').querySelector('.mt-meta-fold'), null, '받는 사람 접힘 칸 없음');
  assert.equal($('mtHeader').querySelector('[data-act="add-mail"]'), null, '메일 더하기·고치기는 묶음 카드에');
  assert.equal($('mtClose').textContent, '완료', '그 메일의 완료는 남는다');
  assert.ok($('mtAsks').classList.contains('hidden'), '받을 것 · 자문에서 정함 칸 없음');
  assert.ok($('mtAllZip').classList.contains('hidden'), '맨 아래 ZIP 대신 위원 블록의 본문·첨부 모두 받기');
  assert.ok($('mtConsultList').querySelector('details').open, '위원이 한 사람이면 서류 목록을 펴 둔다');
  assert.ok([...$('mtReplies').querySelectorAll('.mt-reply')].every((c) => c.classList.contains('folded')), '받은 회신은 모두 접힘');
  assert.deepEqual([...$('mtConsultList').querySelectorAll('.mt-doc-acts button')].map((b) => b.textContent), ['서류 보기', '확인', '본문·첨부 모두 받기'], '송부를 꽂지 않았으면 송부 단추는 없다');
});

test('확인 — 위원 블록의 확인을 누르면 지금 서류의 지문으로 남고 상태가 확인함, 다시 누르면 풀린다. 목록 위원 줄의 눈 아이콘은 받은 서류 전체를 덮개로 열고 머리의 확인으로 확인한다', async (t) => {
  const { $, store, item, window } = await mailWith(t);
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  const btn = () => $('mtConsultList').querySelector('[data-confirm="0"]');
  assert.equal($('mtConsultList').querySelector('.mt-expect-state').textContent, '확인 필요');
  btn().click();
  await until(() => item('s1').consult.confirms?.length === 1, '확인 저장');
  const [p] = consultPeople(item('s1'));
  assert.equal(item('s1').consult.confirms[0].stamp, p.sign);
  await until(() => btn()?.textContent === '확인함 ✓', '단추');
  assert.equal(btn().getAttribute('aria-pressed'), 'true');
  assert.equal($('mtConsultList').querySelector('.mt-expect-state').textContent, '확인함');
  btn().click();
  await until(() => !item('s1').consult.confirms, '확인 풂');
  // 목록 — 김 위원의 눈 아이콘 → 덮개 머리의 확인.
  $('mtBack').click();
  const look = [...$('mtList').querySelectorAll('button.mt-person-look')].find((b) => b.dataset.addr === KIM);
  assert.ok(look, '받은 첨부가 있는 위원의 줄에 눈 아이콘');
  look.click();
  const box = () => $('mail').querySelector('.mt-preview');
  await until(() => box() && !box().classList.contains('hidden') && box().querySelector('.mt-pv-act:not(.hidden)'), '덮개');
  assert.match(box().querySelector('.mt-pv-title').textContent, /김가상 — 받은 서류 전체/);
  const act = box().querySelector('.mt-pv-act');
  assert.equal(act.textContent, '확인');
  act.click();
  await until(() => item('s2').consult.confirms?.length === 1 && act.textContent === '확인함 ✓', '덮개에서 확인');
  window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape' }));
  box().querySelector('[data-pv="close"]').click();
  await until(() => [...$('mtList').querySelectorAll('.mt-person')].some((r) => r.textContent.includes('확인함')), '목록에 확인함');
  assert.match($('mtList').querySelector('.mt-consult-count').textContent, / · 확인 1$/);
  assert.equal(store.mailtrackBook.items.find((x) => x.id === 's2').consult.confirms[0].address, KIM);
});

test('본문·첨부 모두 받기(위원) — 그 위원 회신의 본문·첨부만 ZIP 하나로(보낸 메일·요약.txt 는 없다), 서류 줄의 받기는 그 파일 하나', async (t) => {
  const { $, saved } = await mailWith(t);
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  $('mtConsultList').querySelector('[data-save-all="0"]').click();
  await until(() => saved.length === 1, '저장');
  assert.match(saved[0].name, /^이가상\(가상대학교\)_회신_\d{8}\.zip$/);
  const names = readZip(saved[0].bytes).map((e) => e.name);
  assert.ok(names.includes('메일ID.json') && !names.includes('요약.txt'));
  assert.deepEqual(names.filter((n) => /본문\.txt$/.test(n)).length, 2, '회신 두 통의 본문(거부한 회신은 본문을 받아 두지 않았다)');
  assert.ok(names.some((n) => n.endsWith('/거부한 것.pdf')), '내려받기는 그 위원의 회신 모두(거부한 것도 — 보관용)');
  assert.ok(!names.some((n) => n.includes('이력서')), '다른 위원의 첨부는 없다');
  $('mtConsultList').querySelector('[data-save-row="0:0"]').click();
  await until(() => saved.length === 2, '파일 하나');
  assert.equal(dec(saved[1].bytes), '%PDF 서명본', '같은 이름이면 늦게 받은 판');
});

test('송부 — 확인한 위원만 고를 수 있고, PDF 한 부와 ZIP을 보여 준다. 성공한 경우에만 발송됨으로 표시한다', async (t) => {
  const handoff = fakeHandoff({ failFor: '김가상' });
  const { $, item } = await mailWith(t, { handoff });
  // 이 위원을 확인해 둔다(상세에서).
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  const one = () => $('mtConsultList').querySelector('[data-handoff="0"]');
  assert.ok(one().disabled, '확인 전에는 송부할 수 없다');
  $('mtConsultList').querySelector('[data-confirm="0"]').click();
  await until(() => one() && !one().disabled, '확인 뒤 송부');
  $('mtBack').click();
  // 묶음 카드의 송부 — 두 위원 가운데 확인한 이가상만 골라져 있다.
  const go = $('mtList').querySelector('.mt-item-handoff');
  assert.ok(go, '묶음 카드에 송부');
  go.click();
  const pop = () => $('mail').querySelector('.mt-pop');
  await until(() => pop()?.querySelectorAll('.mt-pop-member').length === 2, '팝업');
  assert.match(pop().querySelector('.mt-pop-meta').textContent, /홍길동 선임 · 총무팀 \(hgd\)/);
  assert.match(pop().querySelector('.mt-pop-meta').textContent, /자문 후 공문 D-9\(2026-12-19\)/);
  assert.ok(pop().querySelector('[data-way="teams"]').disabled, 'Teams 가 닿지 않으면 쪽지만');
  const boxes = [...pop().querySelectorAll('.mt-pop-member input[type="checkbox"]')];
  assert.deepEqual(boxes.map((b) => [b.checked, b.disabled]), [[true, false], [false, true]], '확인하지 않은 위원은 고를 수 없다');
  assert.match(pop().querySelectorAll('.mt-pop-member')[1].textContent, /확인 전/);
  assert.match(pop().querySelector('.mt-pop-member small').textContent, /자문서류_이가상_가상대\.pdf/);
  assert.match(pop().querySelector('.mt-pop-warn').textContent, /개인정보/);
  assert.equal(handoff.sent.length, 0, '팝업을 열기만 해서는 보내지 않는다');
  pop().querySelector('[data-pop="send"]').click();
  await until(() => item('s1').consult.handoffs?.length === 1, '송부 기록');
  const [s] = handoff.sent;
  assert.deepEqual([s.input.who, s.input.to, s.input.channel, s.input.file, s.input.docs, s.input.count], ['이가상(가상대학교)', { id: 'hgd', name: '홍길동' }, 'memo', '자문서류_이가상_가상대.zip', '자문 후 공문 D-9(2026-12-19)', 1]);
  assert.match(s.input.state, /^서류 4\/5 · .+ 확인함\(신분증 사본 — 수신 아님\)$/);
  const pdfs = readZip(s.file.bytes);
  assert.deepEqual(pdfs.map(e => e.name), ['자문서류_이가상_가상대.pdf']);
  assert.deepEqual(dec(pdfs[0].data).split('|').sort(), ['%PDF 서명본', 'JPG 통장', '%PDF 첫 판', 'JPG 신분증'].sort());
  const h = item('s1').consult.handoffs[0];
  assert.deepEqual([h.address, h.to, h.channel, h.file], [LEE, { id: 'hgd', name: '홍길동' }, 'memo', '자문서류_이가상_가상대.zip']);
  await until(() => /발송됨 · 1명/.test(pop().textContent), '결과');
  pop().querySelector('[data-pop="close"]').click();
  await until(() => pop().classList.contains('hidden'));
  await until(() => [...$('mtList').querySelectorAll('.mt-person')].some((r) => r.textContent.includes('발송됨')), '목록에 발송됨');
  assert.match($('mtList').querySelector('.mt-consult-count').textContent, / · 확인 1 · 발송됨 1$/);
  // 김 위원도 확인한 뒤 보내다 실패 — 까닭을 남기고 기록은 없다.
  // 확인한 이가상의 메일은 완료라 목록에서 뒤로 간다 — 줄은 메일 id 로 찾는다.
  $('mtList').querySelector('.mt-person button.mt-person-open[data-open="s2"]').click();
  await until(() => $('mtConsultList').querySelector('[data-confirm="0"]'));
  $('mtConsultList').querySelector('[data-confirm="0"]').click();
  await until(() => item('s2').consult.confirms?.length === 1);
  await until(() => !$('mtConsultList').querySelector('[data-handoff="0"]').disabled);
  $('mtConsultList').querySelector('[data-handoff="0"]').click();
  await until(() => pop()?.querySelectorAll('.mt-pop-member').length === 1 && !pop().querySelector('[data-pop="send"]').disabled, '위원 하나의 팝업');
  pop().querySelector('[data-pop="send"]').click();
  await until(() => /발송 실패/.test(pop().textContent), '실패');
  assert.match(pop().querySelector('.status.error').textContent, /쪽지를 보내지 못했습니다/);
  assert.equal(item('s2').consult.handoffs, undefined, '실패한 위원은 송부 기록이 없다');
});

test('송부 — 받는 사람을 저절로 정하지 못하면 까닭과 찾기 칸, 사람이 고르기 전에는 보내기가 잠긴다', async (t) => {
  const handoff = fakeHandoff({ why: '행정 담당 홍길동 와 이름이 같은 사람이 2명입니다 — 골라 주세요' });
  const book = sample();
  book.items[0].consult.confirms = [{ address: LEE, stamp: consultPeople(book.items[0])[0].sign, at: '2026-12-19T11:00:00Z' }];
  const { $ } = await mailWith(t, { handoff, book });
  $('mtList').querySelector('.mt-item-handoff').click();
  const pop = () => $('mail').querySelector('.mt-pop');
  await until(() => pop()?.querySelector('.mt-pop-find'), '찾기 칸');
  assert.match(pop().textContent, /이름이 같은 사람이 2명/);
  assert.ok(pop().querySelector('[data-pop="send"]').disabled, '받는 사람을 고르기 전에는 보내지 않는다');
  pop().querySelector('[data-pop="pick"]').click();
  await until(() => !pop().querySelector('[data-pop="send"]').disabled, '고른 뒤');
  assert.match(pop().querySelector('.mt-pop-meta').textContent, /홍길동 선임/);
  assert.equal(handoff.sent.length, 0);
});

test('송부 — 채널·검색·선택을 바꿔도 공통 글을 유지하고 위원별 PDF 두 부를 한 ZIP에 담아 한 번만 발송한다', async (t) => {
  const handoff = fakeHandoff({ teams: true, why: '담당자를 선택하세요.' });
  handoff.find = async q => q === '가상담당' ? [{ id: 'admin', name: q, dept: '행정팀' }] : [];
  const book = sample();
  for (const it of book.items) {
    const [p] = consultPeople(it);
    it.consult.confirms = [{ address: p.address, stamp: p.sign, at: '2026-12-19T11:00:00Z' }];
  }
  const { $, window, item } = await mailWith(t, { handoff, book });
  const { find, read, write } = messageEditor($, window);
  const send = () => find('[data-pop="send"]');
  $('mtList').querySelector('.mt-item-handoff').click();
  await until(() => find('.mt-pop-editor'), '공통 문구 편집');
  assert.match(find('.mt-pop-archive').textContent, /자문서류_2명.zip.*PDF 2개/);
  assert.ok(find('.mt-pop-find') && send().disabled, '담당자 지정 전에는 편집만 가능');
  assert.match(read()[0], /\[SOC\] 과제 자문비 지출 요청/);
  assert.match(read()[1], /D-9.*이가상/);
  const message = ['점검 자문비 <지출 요청>', '점검 의견서입니다.\n\n두 위원의 서류를 확인해 주세요.'];
  write(...message);
  find('[data-way="teams"]').click();
  assert.deepEqual(read(), message);
  find('.mt-pop-q').value = '가상담당';
  find('[data-pop="find"]').click();
  await until(() => find('[data-pop="pick"]')?.textContent.includes('가상담당'), '담당자 검색');
  find('[data-pop="pick"]').click();
  find('[data-pop="change"]').click();
  assert.ok(send().disabled, '바꾸는 도중에는 예전 담당자로 보낼 수 없다');
  let finish;
  handoff.find = q => q === '느린조회' ? new Promise(resolve => { finish = resolve; })
    : Promise.resolve([{ id: 'next', name: '바꾼담당', dept: '행정팀' }]);
  find('.mt-pop-q').value = '느린조회';
  find('[data-pop="find"]').click();
  find('.mt-pop-q').value = 'next';
  find('[data-pop="find"]').click();
  await until(() => find('[data-pop="pick"]')?.textContent.includes('바꾼담당'), '바꾼 담당자 검색');
  find('[data-pop="pick"]').click();
  finish([{ id: 'old', name: '느린조회' }]);
  await Promise.resolve();
  assert.match(find('.mt-pop-meta').textContent, /바꾼담당/);
  const box = () => find('.mt-pop-member input[type="checkbox"][data-i="0"]');
  box().click();
  assert.equal(box().checked, false);
  assert.match(find('.mt-pop-archive').textContent, /김가상.zip.*PDF 1개/);
  box().click();
  assert.ok(box().checked && !send().disabled);
  assert.deepEqual(read(), message);
  for (const invalid of [['   ', message[1]], [message[0], ' \n ']]) {
    write(...invalid);
    assert.ok(send().disabled);
    send().click();
    assert.equal(handoff.sent.length, 0);
  }
  write(...message);
  assert.ok(!send().disabled);
  send().click();
  await until(() => item('s1').consult.handoffs && item('s2').consult.handoffs, '두 위원 발송 기록');
  assert.equal(handoff.sent.length, 1);
  const [{ input, file }] = handoff.sent;
  assert.deepEqual([input.to.id, input.channel, input.count, input.messageTitle, input.messageBody], ['next', 'teams', 2, ...message]);
  assert.equal(file.name, '자문서류_2명.zip');
  const pdfs = readZip(file.bytes);
  assert.deepEqual(pdfs.map(f => f.name), ['자문서류_이가상_가상대.pdf', '자문서류_김가상.pdf']);
  assert.doesNotMatch(dec(pdfs[0].data), /이력서|거부/);
  assert.equal(dec(pdfs[1].data), '%PDF 이력서');
  assert.ok(['s1', 's2'].every(id => item(id).consult.handoffs[0].file === file.name));
  await until(() => find('.status')?.textContent.includes('발송됨 · 2명'));
  assert.equal(send(), null);
});

/** 두 위원의 서류를 모두 확인해 둔 장부. */
function confirmedBook() {
  const book = sample();
  for (const it of book.items) {
    const [p] = consultPeople(it);
    it.consult.confirms = [{ address: p.address, stamp: p.sign, at: '2026-12-19T11:00:00Z' }];
  }
  return book;
}
const FULL = async () => { throw new Error('저장 공간이 가득 찼습니다'); };

test('송부 — 보냈는데 발송 기록을 저장하지 못하면 창을 닫아도 발송됨으로 보이고, 다시 열면 이미 보냈다고 말한다. 기록만 다시 저장하고 서류는 다시 보내지 않는다', async (t) => {
  const handoff = fakeHandoff();
  const { $, item, store, storage, mail, window } = await mailWith(t, { handoff, book: confirmedBook() });
  const { find } = messageEditor($, window);
  const person = (id) => $('mtList').querySelector(`.mt-person[data-open="${id}"]`);
  const count = () => $('mtList').querySelector('.mt-consult-count').textContent;
  const rows = () => [...$('mail').querySelectorAll('.mt-pop .mt-pop-member')];
  const open = async (btn) => { btn.click(); await until(() => find('.mt-pop-members'), '송부 창'); };
  await open($('mtList').querySelector('.mt-item-handoff'));
  rows()[1].querySelector('input').click();   // 김 위원은 나중에
  const save = storage.set;
  storage.set = FULL;
  find('[data-pop="send"]').click();
  await until(() => /발송 기록을 저장하지 못했습니다/.test(find('.status')?.textContent), '기록 실패');
  assert.match(find('.status').textContent, /저장 공간이 가득 찼습니다/);
  find('.mt-actions [data-pop="close"]').click();
  assert.equal(handoff.sent.length, 1);
  assert.equal(item('s1').consult.handoffs, undefined, '장부에는 없다');
  // 닫은 뒤 — 목록이 보냈다는 것을 안다.
  assert.equal(person('s1').querySelector('.mt-person-state').textContent, '발송됨');
  assert.match(person('s1').title, /발송 기록을 저장하지 못했습니다/);
  assert.equal(person('s2').querySelector('.mt-person-state').textContent, '확인함');
  assert.match(count(), / · 확인 2 · 발송됨 1 · 발송 기록 저장 안 됨 1$/);
  // 상세에서 그 위원만 열면 이미 보냈다고 말하고 보내기가 없다.
  person('s1').querySelector('.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'), '위원 상세');
  assert.equal($('mtConsultList').querySelector('.mt-expect-state').textContent, '발송됨');
  await open($('mtConsultList').querySelector('[data-handoff="0"]'));
  assert.equal(find('[data-pop="send"]'), null, '보낼 위원이 없으면 보내기가 없다');
  assert.match(find('.status.error').textContent, /^이가상\(가상대학교\) 발송됨 · 발송 기록을 저장하지 못했습니다. 다시 보내지 마세요.$/);
  find('.mt-actions [data-pop="close"]').click();
  $('mtBack').click();
  // 묶음에서 열면 보낸 위원은 빠져 있고, 자동 송부에도 맡기지 못한다(장부만 보고 보내서 한 번 더 간다).
  await open($('mtList').querySelector('.mt-item-handoff'));
  assert.deepEqual(rows().map((r) => r.querySelector('input').checked), [false, true]);
  assert.match(rows()[0].textContent, /발송됨.*홍길동 · 발송 기록 저장 안 됨/);
  assert.match(find('.status.error').textContent, /이가상.*다시 보내지 마세요/);
  assert.ok(find('[data-pop="auto"]').disabled);
  assert.match(find('[data-auto-error]').textContent, /발송 기록을 먼저 저장/);
  find('[data-pop="record"]').click();
  await until(() => /가득 찼습니다/.test(find('.status')?.textContent) && !find('[data-pop="record"]').disabled, '또 실패');
  storage.set = save;
  find('[data-pop="record"]').click();
  await until(() => item('s1').consult.handoffs?.length === 1 && !find('[data-pop="record"]'), '발송 기록');
  const [h] = item('s1').consult.handoffs;
  assert.deepEqual([h.address, h.to, h.channel, h.file, h.stamp], [LEE, { id: 'hgd', name: '홍길동' }, 'memo', '자문서류_이가상_가상대.zip', consultPeople(item('s1'))[0].sign]);
  assert.equal(handoff.sent.length, 1, '서류는 다시 보내지 않는다');
  assert.match(find('.status').textContent, /발송 기록을 저장했습니다/);
  assert.equal(find('.status.error'), null);
  assert.match(rows()[0].textContent, /발송됨/);
  assert.doesNotMatch(rows()[0].textContent, /저장 안 됨/);
  assert.match(count(), / · 확인 2 · 발송됨 1$/);
  // 저장한 뒤에는 그 창에서 바로 남은 위원만 자동 송부로 맡길 수 있다.
  find('[data-pop="auto"]').click();
  find('[data-pop="approve"]').click();
  await until(() => store.mailtrackHandoffJobs?.length === 1, '자동 송부');
  await mail.state().handoffRun;
  assert.deepEqual(store.mailtrackHandoffJobs[0].entries.map((e) => e.itemId), ['s2']);
  $('mtList').querySelector('.mt-item-handoff').click();
  await until(() => find('[data-pop="cancel-auto"]'), '자동 송부 대기');
  find('[data-pop="cancel-auto"]').click();
  await until(() => !store.mailtrackHandoffJobs.length, '자동 송부 해제');
});

test('송부 — 발송 기록을 저장하지 못한 뒤 그 위원의 서류가 바뀌었으면 보낸 것으로 치지 않고, 다시 확인한 서류를 보낼 수 있다', async (t) => {
  const handoff = fakeHandoff();
  const files = [...FILES, ['s1', 'r1', 'a9', '이력서.pdf', '%PDF 이력서 뒤에 온 것']];
  const { $, item, store, storage, mail, window } = await mailWith(t, { handoff, book: confirmedBook(), files });
  const { find } = messageEditor($, window);
  const row = () => find('.mt-pop-member');
  const state = () => $('mtConsultList').querySelector('.mt-expect-state').textContent;
  $('mtList').querySelector('.mt-person-open[data-open="s1"]').click();
  await until(() => $('mtDetail').classList.contains('mt-member'), '위원 상세');
  const open = async () => { $('mtConsultList').querySelector('[data-handoff="0"]').click(); await until(() => find('.mt-pop-members'), '송부 창'); };
  await open();
  const save = storage.set;
  storage.set = FULL;
  find('[data-pop="send"]').click();
  await until(() => find('.status.error'), '기록 실패');
  storage.set = save;
  find('.mt-actions [data-pop="close"]').click();
  assert.equal(state(), '발송됨');
  // 새 첨부가 와서 다시 확인했다.
  const it = store.mailtrackBook.items.find((x) => x.id === 's1');
  it.replies.find((r) => r.id === 'r1').attachments.push({ id: 'a9', name: '이력서.pdf', size: 20, stored: true });
  it.consult.confirms = [{ address: LEE, stamp: consultPeople(normalizeBook(store.mailtrackBook).items.find((x) => x.id === 's1'))[0].sign, at: '2026-12-19T11:30:00Z' }];
  await mail.applyPersonalSync();
  await until(() => state() === '확인함', '바뀐 서류를 확인한 것');
  await open();
  assert.match(row().textContent, /발송 후 서류가 바뀜/);
  assert.equal(find('.mt-pop-member .mt-chip.received'), null);
  assert.equal(find('[data-pop="record"]'), null, '바뀌기 전 서류의 기록은 남길 수 없다');
  assert.ok(row().querySelector('input').checked && !find('[data-pop="send"]').disabled);
  find('[data-pop="send"]').click();
  await until(() => item('s1').consult.handoffs?.length === 1, '새 서류의 발송 기록');
  assert.equal(handoff.sent.length, 2);
  await until(() => /발송됨 · 1명/.test(find('.status')?.textContent), '결과');
});

test('송부 창을 다시 그려도 초점은 같은 칸에 남고 적던 자리도 그대로다. 그 칸이 없어지면 창에 남아 Tab 과 Esc 가 듣는다', async (t) => {
  const handoff = fakeHandoff({ teams: true });
  const { $, item, window } = await mailWith(t, { handoff, book: confirmedBook() });
  const { find } = messageEditor($, window);
  const pop = () => $('mail').querySelector('.mt-pop');
  const at = () => window.document.activeElement;
  const press = (key, more = {}) => at().dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
  const hit = (selector) => { const b = find(selector); b.focus(); b.click(); };
  $('mtList').querySelector('.mt-item-handoff').click();
  await until(() => find('.mt-pop-editor'), '송부 창');
  hit('.mt-pop-member input[data-i="1"]');
  assert.equal(at(), find('.mt-pop-member input[data-i="1"]'), '누른 위원 칸');
  hit('[data-way="teams"]');
  assert.equal(at(), find('[data-way="teams"]'), '누른 보내는 길');
  // 받는 사람을 찾는 동안 본문을 적는다 — 찾은 결과로 창이 다시 그려져도 적던 자리가 남는다.
  let answer;
  handoff.find = () => new Promise((r) => { answer = r; });
  hit('[data-pop="change"]');
  assert.equal(at(), find('.mt-pop-q'));
  find('.mt-pop-q').value = '가상';
  find('[data-pop="find"]').click();
  const text = find('textarea[data-field="messageBody"]');
  text.focus();
  text.value = '자문비 지출을 부탁드립니다.';
  text.dispatchEvent(new window.Event('input', { bubbles: true }));
  text.setSelectionRange(4, 6);
  answer([{ id: 'next', name: '가상담당', dept: '행정팀' }]);
  await until(() => find('[data-pop="pick"]'), '찾은 사람');
  assert.notEqual(find('textarea'), text, '창은 다시 그려졌다');
  assert.equal(at(), find('textarea'));
  assert.deepEqual([at().value, at().selectionStart, at().selectionEnd], ['자문비 지출을 부탁드립니다.', 4, 6]);
  hit('[data-pop="pick"]');
  assert.equal(at(), pop(), '고른 줄은 없어졌다');
  press('Tab', { shiftKey: true });
  assert.equal(at(), find('[data-pop="send"]'), '창 밖으로 나가지 않는다');
  hit('[data-pop="auto"]');
  assert.equal(at(), pop(), '자동 송부 화면으로 바뀌어도');
  hit('[data-pop="back"]');
  hit('[data-pop="send"]');
  assert.equal(at(), pop(), '보내는 동안');
  await until(() => item('s1').consult.handoffs && /발송됨 · 1명/.test(find('.status')?.textContent), '발송');
  assert.ok(pop().contains(at()));
  press('Escape');
  assert.ok(pop().classList.contains('hidden'), 'Esc 로 닫힌다');
  assert.ok(at().matches('.mt-item-handoff'), '연 단추로 돌아간다');
});

test('받는 사람을 못 찾은 뒤 이름을 고쳐 적으면 그 알림은 없어지고, 보낸 기록의 알림은 남는다', async (t) => {
  const handoff = fakeHandoff({ why: '담당자를 선택하세요.' });
  handoff.find = async () => [];
  const { $, storage, window } = await mailWith(t, { handoff, book: confirmedBook() });
  const { find } = messageEditor($, window);
  const type = (value) => { const q = find('.mt-pop-q'); q.value = value; q.dispatchEvent(new window.Event('input', { bubbles: true })); return q; };
  const open = async () => { $('mtList').querySelector('.mt-item-handoff').click(); await until(() => find('.mt-pop-q'), '찾기 칸'); };
  await open();
  type('없는사람');
  find('[data-pop="find"]').click();
  await until(() => /'없는사람' 로 찾은 사람이 없습니다/.test(find('.status')?.textContent), '못 찾음');
  const q = type('없는');
  assert.equal(find('.status'), null, '고쳐 적으면 앞의 이름을 못 찾았다는 말은 없앤다');
  assert.equal(find('.mt-pop-q'), q, '적는 동안 칸을 다시 그리지 않는다');
  // 보냈지만 기록을 못 남긴 것 — 이름을 적는다고 없어지면 안 된다.
  handoff.find = async () => [{ id: 'hgd', name: '홍길동' }];
  find('[data-pop="find"]').click();
  await until(() => find('[data-pop="pick"]'), '찾은 사람');
  find('[data-pop="pick"]').click();
  $('mail').querySelector('.mt-pop .mt-pop-member input[data-i="1"]').click();
  storage.set = FULL;
  find('[data-pop="send"]').click();
  await until(() => /발송 기록을 저장하지 못했습니다/.test(find('.status')?.textContent), '기록 실패');
  find('.mt-actions [data-pop="close"]').click();
  await open();
  type('다른 이름');
  assert.match(find('.status')?.textContent || '', /발송 기록을 저장하지 못했습니다/);
});

test('답을 받지 못한 발송은 실패라고 하지 않는다 — 이미 갔을 수 있으니 보고 나서 다시 보내게 한다', async (t) => {
  const handoff = fakeHandoff();
  const { $, item, window } = await mailWith(t, { handoff, book: confirmedBook() });
  const { find } = messageEditor($, window);
  $('mtList').querySelector('.mt-item-handoff').click();
  await until(() => find('[data-pop="send"]'), '송부 창');
  const said = async (send) => {
    handoff.send = send;
    find('[data-pop="send"]').click();
    await until(() => find('.status.error') && !find('[data-pop="send"]').disabled, '결과');
    return find('.status.error').textContent;
  };
  const why = 'Teams 가 답하지 않았습니다 — 이미 보냈을 수 있습니다.';
  assert.equal(await said(async () => { throw Object.assign(new Error(why), { unsure: true }); }), why);
  assert.equal(await said(async () => ({ ok: false })), '발송 결과를 확인하지 못했습니다. 보낸 내역을 먼저 확인해 주세요.');
  assert.match(await said(async () => { throw new Error('사이트가 거절했습니다'); }), /^발송 실패 · 사이트가 거절했습니다$/);
  assert.equal(item('s1').consult.handoffs, undefined);
});

test('선택한 한 사람의 병합 실패나 ZIP 전체의 Teams 한도 초과는 다른 위원만 몰래 보내지 않는다', async t => {
  const book = sample(), handoff = fakeHandoff({ teams: true });
  for (const it of book.items) {
    const [p] = consultPeople(it);
    it.consult.confirms = [{ address: p.address, stamp: p.sign, at: '2026-12-19T11:00:00Z' }];
  }
  let fail = false;
  const buildPdf = async list => {
    if (fail && list.length > 1) throw new Error('파일 손상');
    return { bytes: new Uint8Array(1_450_000) };
  };
  const { $, window } = await mailWith(t, { handoff, book, buildPdf });
  const { find } = messageEditor($, window);
  const open = async () => {
    $('mtList').querySelector('.mt-item-handoff').click();
    await until(() => find('[data-pop="send"]'));
  };
  await open();
  find('[data-way="teams"]').click();
  assert.ok(find('[data-pop="send"]').disabled);
  assert.match(find('[data-message-error]').textContent, /Teams 한도/);
  find('[data-way="memo"]').click();
  assert.ok(!find('[data-pop="send"]').disabled);
  find('[data-pop="close"]').click();
  fail = true;
  await open();
  assert.match(find('.mt-pop-member').textContent, /파일 손상/);
  assert.ok(find('[data-pop="send"]').disabled);
  find('[data-pop="send"]').click();
  assert.equal(handoff.sent.length, 0);
  find('.mt-pop-member input').click();
  assert.ok(!find('[data-pop="send"]').disabled);
});

test('자동 송부 — 묶음의 한 위원이라도 필수 서류가 부족하면 기다렸다가 전원 수신 뒤 승인한 담당자에게 위원별 PDF를 ZIP 하나로 한 번 보낸다', async (t) => {
  const book = sample(), files = [], handoff = fakeHandoff();
  book.lastSync = { ok: true, at: now() };
  for (const it of book.items) {
    const [reply] = it.replies;
    it.replies = [reply];
    it.synced = it.heldScan = it.fileScan = true;
    // 수락한 회신 하나에 필수 서류를 하나씩 넣고, 검사 결과의 근거를 실제 금고 파일에 잇는다.
    reply.attachments = consultPeople(it)[0].rows.map(({ label }, i) => {
      const id = `doc${i}`, name = `${label}.pdf`, text = `%PDF ${it.id} ${i}`;
      files.push([it.id, reply.id, id, name, text]);
      return { id, name, size: enc(text).length, stored: true, missing: false };
    });
    const [p] = consultPeople(it);
    it.consult.review.people = [{
      address: p.address, stamp: p.stamp, checkedAt: now(), warnings: [],
      checks: p.attachments.map((a) => ({ state: 'received', name: a.name })),
      origins: p.attachments.map((a) => ({ messageId: a.messageId, attachmentId: a.id })),
    }];
  }
  const last = book.items[1].consult.review.people[0];
  const received = structuredClone(last);
  last.checks[0] = { state: 'missing' };
  last.origins[0] = null;

  const { $, store, mail, window } = await mailWith(t, { handoff, book, files });
  const { write } = messageEditor($, window);
  const edits = ['자문비 지출 요청', '위원 두 분의 의견서를 보내드립니다.\n자문비를 지급해 주세요.'];
  const button = (key) => $('mail').querySelector(`.mt-pop [data-pop="${key}"]:not(:disabled)`);
  $('mtList').querySelector('.mt-item-handoff').click();
  await until(() => button('auto'), '자동 송부 설정');
  write(...edits);
  button('auto').click();
  await until(() => button('approve'), '승인 전에 받을 사람과 보낼 길 표시');
  assert.match($('mail').querySelector('.mt-pop').textContent, /홍길동/);
  assert.match($('mail').querySelector('.mt-pop').textContent, /쪽지/);
  for (const text of edits) assert.ok($('mail').querySelector('.mt-pop').textContent.includes(text), '승인 전에 편집한 문구 표시');
  assert.equal(handoff.sent.length, 0);
  button('approve').click();
  await until(() => store.mailtrackHandoffJobs?.[0]?.state === 'waiting', '전원 수신 대기');
  await mail.state().handoffRun;
  assert.equal(handoff.sent.length, 0, '이미 수신한 위원도 아직 보내지 않는다');
  const { entries, approval } = store.mailtrackHandoffJobs[0];
  assert.equal(entries.length, 2);
  const { messageTitle, messageBody } = approval.record.input;
  assert.deepEqual([messageTitle, messageBody], edits, '미리 확인한 공통 문구로 승인');

  store.mailtrackBook.items.find((it) => it.id === 's2').consult.review.people[0] = received;
  await mail.applyPersonalSync();
  await mail.state().handoffRun;
  await until(() => handoff.sent.length === 1 && !store.mailtrackHandoffJobs.length, '일괄 송부와 대기 해제');
  const [{ input, file }] = handoff.sent;
  assert.deepEqual(handoff.sent[0].approval, approval);
  assert.deepEqual([input.to.id, input.channel, input.state, input.count], ['hgd', 'memo', '전원 필수 서류 수신 · 자동 송부', undefined]);
  const pdfs = readZip(file.bytes);
  assert.equal(pdfs.length, 2);
  for (const it of store.mailtrackBook.items) {
    const [p] = consultPeople(it);
    assert.ok(!p.confirm && p.handoff?.auto === true && !p.handoffStale, '직접 확인 표시 없이 자동 송부 기록만 남긴다');
    assert.equal(p.handoff.file, file.name);
    const pdf = pdfs.find(f => f.name === entries.find(e => e.itemId === it.id).name);
    assert.deepEqual(dec(pdf.data).split('|').sort(), files.filter(([id]) => id === it.id).map(f => f[4]).sort());
  }
  await mail.applyPersonalSync();
  await mail.state().handoffRun;
  assert.equal(handoff.sent.length, 1, '같은 검사 결과로 다시 그려도 추가 송부 없음');
});
