// 열어 둔 메일 탭의 저절로 갱신(mailtrack/panel.js autoTick — 2026-12-21 사용자 지정: "이게 시간이 왜 오래걸리고 … 수신하면 클로드로 바로 분석할 수 있도록 해줘").
// 탭을 열 때만 찾아 14:39 에 온 위원 회신을 15:45 에야 잡았던 것 — 이제 열어 둔 동안 autoRefreshMin 마다 찾고, 찾은 회신 첨부는 누르지 않아도 서류 검사로 잇는다.
// 시계(now)는 가짜이고 틱(tickMs)만 짧게 돈다. sync 는 흉내이고 어디에도 보내지 않는다 — 주소는 가짜(example.org).
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createMailPanel } from '../panel.js';
import { normalizeBook } from '../model.js';

const MIN = 60_000;
const START = Date.parse('2026-12-21T05:00:00Z');
const address = 'lee@example.org';
const topics = ['선적 전 점검'];
const OK_PROBE = {
  ok: true, server: 'outlook', missing: [],
  tools: ['mail_query_url', 'mail_query_if_emaidID', 'mail_attachment_meta', 'mail_attachment_download', 'test_handler', 'mail_fetch_filter'],
  has: { sent: true, details: true, meta: true, download: true, inbox: true, inboxFallback: true },
};
const OFF_PROBE = { ok: false, server: null, tools: [], has: {}, missing: [], error: { kind: 'offline', message: 'fetch failed' }, kind: 'offline' };

async function until(check, what) {
  for (let i = 0; i < 300 && !check(); i++) await wait(10);
  assert.ok(check(), `기다렸지만 되지 않았습니다: ${what}`);
}

/** 자문 메일 하나(위원 한 사람, 아직 회신 없음) — 장부 꼴은 model.js 가 채운다. 마지막 갱신은 방금(열 때는 찾지 않는다). */
function makeBook({ autoRefreshMin = 10, lastAt = START } = {}) {
  const book = normalizeBook({
    settings: { autoRefreshMin, autoAcceptSent: false },
    items: [{
      id: 'C', subject: '[서면 자문 요청] 선적 전 점검', sentAt: '2026-12-15T07:57:00Z', to: [address],
      consult: { requestedAt: START, assignments: [{ address, topics }] },
      expect: [{ key: `addr:${address}`, addresses: [address], state: 'open' }],
    }],
  });
  book.lastSync = { at: lastAt, ok: true, error: '', fetched: 0, linked: 0 };
  return book;
}

/** 위원의 회신(첨부 하나 — 자문의견서). refresh 가 장부에 넣는다. */
const replyOf = (id) => ({
  id, key: `addr:${address}`, from: { name: '', address }, kind: 'reply', counted: true, review: 'pending', receivedAt: '2026-12-21T05:39:00Z',
  subject: 'RE: [서면 자문 요청] 선적 전 점검', conversationId: 'c-C', hasAttachments: true, score: 3, manual: false, bodyStored: true, webLink: '',
  attachments: [{ id: `${id}-a`, name: '[자문1] 자문의견서 - 선적 전 점검_가.pdf', contentType: 'application/pdf', size: 120, isInline: false, stored: true, missing: false }],
});

/**
 * sync 흉내 — refresh 는 시작한 때(t0)를 마지막 갱신으로 적는다(sync.js 와 같다). gate 가 있으면 그동안 붙잡힌다. incoming 에 넣어 둔 회신을 그때 장부에 잇는다(arrive).
 * probe 는 up 이 거짓이면 꺼진 서버(offline), probeGate 가 있으면 그동안 붙잡힌다.
 */
function fakeSync(book, now) {
  const item = () => book.items[0];
  const s = {
    calls: [], gate: null, probeGate: null, incoming: [], up: true, stored: [],
    book: () => book,
    async load() { s.calls.push(['load']); return book; },
    async probe() {
      s.calls.push(['probe']);
      if (s.probeGate) await s.probeGate;
      return s.up ? OK_PROBE : OFF_PROBE;
    },
    /** 회신 하나를 장부에 잇고 그 첨부를 금고에 둔다(refresh 가 하는 것). */
    arrive(r) {
      item().replies.push(r);
      item().expect[0].state = 'done';
      for (const a of r.attachments) s.stored.push({ itemId: 'C', messageId: r.id, attachmentId: a.id, name: a.name, bytes: new TextEncoder().encode('[자문1] 자문의견서\n선적 전 점검 검토 범위 본문\n25문항 평가 완료') });
    },
    async refresh(o) {
      s.calls.push(['refresh', o]);
      const t0 = now();
      if (s.gate) await s.gate;
      const got = s.incoming.splice(0);
      for (const r of got) s.arrive(r);
      book.lastSync = { at: t0, ok: true, error: '', fetched: 3, linked: got.length };
      return { ok: true, fetched: 3, linked: got.length, at: t0 };
    },
    async files(id) { s.calls.push(['files', id]); return s.stored.filter((f) => f.itemId === id); },
    async saveConsultReview(id, review) {
      s.calls.push(['saveConsultReview', id]);
      item().consult.review = review;
      return item();
    },
  };
  return s;
}

/** 패널 하나 — 틱은 5ms, 시계는 손으로 돌린다. askConsultReceipt 는 주면 꽂는다. */
async function open(t, { book = makeBook(), ask = null } = {}) {
  let clock = START;
  const now = () => clock;
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const $ = (id) => window.document.getElementById(id);
  const s = fakeSync(book, now);
  const logs = [];
  const panel = createMailPanel({
    root: $('mail'), $, sync: s, now, tickMs: 5, logEvent: (kind, ok, text, data) => logs.push({ kind, ok, text, data }),
    openTab: () => {}, download: async () => {},
    ...(ask ? { askConsultReceipt: ask, readConsultText: async (f) => new TextDecoder().decode(f.bytes) } : {}),
  });
  t.after(() => { panel.hide(); window.close(); });
  panel.wire();
  await panel.show();
  await panel.state().bg;
  const refreshes = () => s.calls.filter((c) => c[0] === 'refresh');
  const settle = async () => {
    await until(() => !panel.state().auto && !panel.state().refreshRun, '갱신이 끝남');
  };
  /** 시계를 ms 만큼 돌리고, 틱이 그 시각으로 "마지막 갱신 n분 전" 을 고칠 때까지 기다린다(틱이 돌았다는 표시). */
  const advance = async (ms, { ticking = true } = {}) => {
    clock += ms;
    if (!ticking) return wait(60);
    const ago = Math.round((clock - (Number(book.lastSync.at) || 0)) / MIN);
    if (ago >= 1 && ago < 60) await until(() => $('mtStamp').textContent.includes(`${ago}분 전`) || panel.state().refreshRun || refreshes().length, `틱 (${ago}분 전)`);
    await wait(30);
  };
  return { panel, s, $, logs, refreshes, settle, advance, now };
}

test('열어 둔 탭은 autoRefreshMin(10분)이 지날 때마다 한 번씩 저절로 갱신한다 — force 없이, 그 전에는 찾지 않는다', async (t) => {
  const { panel, $, logs, refreshes, settle, advance, s } = await open(t);
  assert.equal(refreshes().length, 0, '마지막 갱신이 방금이면 열 때 찾지 않는다');
  assert.ok(panel.state().tick, '보이는 동안 도는 틱');
  await advance(5 * MIN);
  assert.equal($('mtStamp').textContent, '마지막 갱신 5분 전');
  assert.equal(refreshes().length, 0, '10분이 지나기 전에는 찾지 않는다');
  await advance(5 * MIN);
  await until(() => refreshes().length === 1, '10분 뒤 첫 저절로 갱신');
  await settle();
  assert.deepEqual(refreshes()[0], ['refresh', { force: false }]);
  assert.equal($('mtMsg').textContent, '받은 메일 3건 · 새로 이어진 회신 0건(저절로)');
  assert.equal($('mtStamp').textContent, '마지막 갱신 방금');
  assert.equal(logs.filter((l) => /^메일 회신 갱신/.test(l.text)).length, 0, '새로 이어진 것이 없으면 활동 로그에 남기지 않는다(10분마다 같은 줄이 쌓이지 않게)');
  await advance(9 * MIN);
  assert.equal(refreshes().length, 1, '9분 — 아직');
  await advance(1 * MIN);
  await until(() => refreshes().length === 2, '다시 10분 뒤');
  await settle();
  // 새로 이어진 회신이 있으면 그 갱신은 활동 로그에 한 줄.
  s.incoming.push(replyOf('r1'));
  await advance(10 * MIN);
  await until(() => refreshes().length === 3, '세 번째');
  await settle();
  assert.equal(logs.filter((l) => /^메일 회신 갱신/.test(l.text)).length, 1);
  assert.match($('mtMsg').textContent, /새로 이어진 회신 1건\(저절로\)/);
});

test('autoRefreshMin 이 0 이면 저절로 갱신하지 않고, 설정을 바꾸면 다음 틱부터 따른다', async (t) => {
  const book = makeBook({ autoRefreshMin: 0, lastAt: 0 });
  const { $, refreshes, settle, advance } = await open(t, { book });
  assert.equal(refreshes().length, 0, '0 이면 열 때도 찾지 않는다');
  for (let i = 0; i < 4; i++) await advance(10 * MIN);
  assert.equal(refreshes().length, 0, '40분을 넘게 두어도 찾지 않는다');
  assert.equal($('mtStamp').textContent, '아직 갱신하지 않았습니다');
  book.settings.autoRefreshMin = 10;
  await until(() => refreshes().length === 1, '켜면 다음 틱에');
  await settle();
  assert.deepEqual(refreshes()[0], ['refresh', { force: false }]);
});

test('갱신이 도는 동안에는 겹쳐 부르지 않고, 끝난 뒤 다음 차례에 한 번만', async (t) => {
  const { $, refreshes, settle, advance, s } = await open(t);
  let letGo;
  s.gate = new Promise((r) => { letGo = r; });
  $('mtRefresh').click();   // 사람이 누른 새로고침이 붙잡혀 있다(시작한 때가 마지막 갱신이 된다)
  await until(() => refreshes().length === 1, '누른 새로고침');
  assert.deepEqual(refreshes()[0], ['refresh', { force: false }]);
  await advance(25 * MIN);
  await wait(60);
  assert.equal(refreshes().length, 1, '도는 동안 틱이 여러 번 지나도 겹쳐 부르지 않는다');
  s.gate = null;
  letGo();
  await until(() => refreshes().length === 2, '풀린 뒤 다음 차례');
  await settle();
  await wait(60);
  assert.equal(refreshes().length, 2, '한 번만');
});

test('저절로 갱신이 가져온 회신 첨부는 누르지 않아도 서류 검사로 이어진다 — 검사(Claude CLI 차례)가 도는 동안은 갱신을 건너뛰고, 끝나면 다음 차례에 한 번', async (t) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const inputs = [];
  const ask = async (input) => {
    inputs.push(input);
    await held;
    const { requests } = JSON.parse(input);
    return { checks: requests.map((r) => ({ slot: r.slot, state: 'missing', source: 0 })) };
  };
  const { panel, $, refreshes, settle, advance, s } = await open(t, { ask });
  $('mtList').querySelector('.mt-item[data-id="C"]').click();
  const row = () => $('mtExpect').querySelector(`tr[data-key="addr:${address}"]`);
  const state = () => row().querySelector('.mt-expect-state').textContent;
  const caption = () => row().querySelector('.mt-check-meta')?.textContent || '';
  assert.equal(state(), '기다림');
  assert.equal(inputs.length, 0);
  // 위원 회신이 Outlook 에 왔다 — 사람은 아무것도 누르지 않고 상세를 열어 둔 채.
  s.incoming.push(replyOf('r1'));
  await advance(10 * MIN);
  await until(() => refreshes().length === 1, '저절로 갱신');
  await until(() => inputs.length === 1, '회신 첨부를 받자 바로 서류 검사(Claude)');
  assert.equal(state(), '검사 중');
  assert.match(caption(), /^검사 중…/);
  assert.equal(panel.state().view, 'detail', '보던 상세는 그대로');
  // 검사가 Claude CLI 차례를 쥔 동안 — 갱신할 때가 지나도 건너뛴다.
  await advance(15 * MIN);
  await wait(60);
  assert.equal(refreshes().length, 1, '검사 중에는 갱신하지 않는다');
  release();
  await until(() => !/검사 중/.test(state()) && /확인/.test(caption()), '검사 결과');
  assert.ok(s.calls.some((c) => c[0] === 'saveConsultReview'));
  assert.match(caption(), /^\d{4}-\d\d-\d\d \d\d:\d\d 확인/);
  assert.doesNotMatch(inputs[0], /example\.org/, '위원 주소는 Claude 로 가지 않는다');
  // 차례가 풀리면 밀린 갱신을 한 번.
  await until(() => refreshes().length === 2, '검사가 끝난 뒤 다음 차례');
  await settle();
  await wait(60);
  assert.equal(refreshes().length, 2);
  assert.equal(inputs.length, 1, '같은 회신은 다시 검사하지 않는다');
});

test('탭을 닫으면(hide) 멈추고 다시 열면 다시 돈다', async (t) => {
  const { panel, $, refreshes, settle, advance } = await open(t);
  panel.hide();
  assert.equal(panel.state().tick, null);
  const stamp = $('mtStamp').textContent;
  await advance(30 * MIN, { ticking: false });
  assert.equal(refreshes().length, 0, '닫힌 동안은 찾지 않는다');
  assert.equal($('mtStamp').textContent, stamp, '틱도 돌지 않는다');
  await panel.show();
  await panel.state().bg;
  await settle();
  assert.equal(refreshes().length, 1, '다시 열 때 오래됐으면 찾는다(열 때)');
  assert.ok(panel.state().tick);
  await advance(10 * MIN);
  await until(() => refreshes().length === 2, '열어 둔 동안 다시');
  await settle();
});

test('등록 대화를 연 동안은 건너뛰고, 닫으면 다음 틱에', async (t) => {
  const { panel, $, refreshes, settle, advance, s } = await open(t);
  s.listSent = async () => [];
  $('mtRegister').click();
  await until(() => panel.state().reg.open, '등록 대화');
  await advance(15 * MIN);
  await wait(60);
  assert.equal(refreshes().length, 0, '사람이 고르는 동안 다시 그려 흔들지 않는다');
  $('mtRegCancel').click();
  await until(() => refreshes().length === 1, '닫은 뒤');
  await settle();
});

test('서버가 꺼져 있으면 먼저 확인만 하고(틱마다 묻지 않는다), 살아나면 갱신한다', async (t) => {
  const book = makeBook();
  const { panel, $, logs, refreshes, settle, advance, s } = await open(t, { book });
  s.up = false;
  $('mtProbe').click();
  await until(() => panel.state().conn.state === 'offline', '꺼짐');
  const probes = () => s.calls.filter((c) => c[0] === 'probe').length;
  const before = probes();
  await advance(10 * MIN);
  await until(() => probes() === before + 1, '갱신할 때 먼저 서버 확인');
  await wait(60);
  assert.equal(probes(), before + 1, '꺼진 서버에 틱마다 묻지 않는다');
  assert.equal(refreshes().length, 0, '꺼져 있으면 갱신을 보내지 않는다');
  assert.equal(logs.filter((l) => /^메일 서버 확인 실패/.test(l.text)).length, 1, '실패는 까닭이 바뀔 때만 한 줄');
  s.up = true;
  await advance(10 * MIN);
  await until(() => refreshes().length === 1, '살아나면 갱신');
  await settle();
  assert.equal(panel.state().conn.state, 'ok');
});

test('서버 확인을 기다린 사이 설정을 껐거나 서류 검사가 Claude 차례를 쥐었으면 그 차례는 갱신하지 않고, 풀린 뒤 다음 차례에 한 번(2026-12-21 검토)', async (t) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const inputs = [];
  const ask = async (input) => {
    inputs.push(input);
    await held;
    const { requests } = JSON.parse(input);
    return { checks: requests.map((r) => ({ slot: r.slot, state: 'missing', source: 0 })) };
  };
  const book = makeBook();
  const { panel, $, refreshes, settle, advance, s } = await open(t, { book, ask });
  const probes = () => s.calls.filter((c) => c[0] === 'probe').length;
  const gate = () => { let go; s.probeGate = new Promise((r) => { go = r; }); return () => { s.probeGate = null; go(); }; };
  // 꺼진 서버 — 갱신할 때가 되면 먼저 확인한다. 그 확인이 붙잡힌 사이 사람이 저절로 갱신을 끈다.
  s.up = false;
  $('mtProbe').click();
  await until(() => panel.state().conn.state === 'offline', '꺼짐');
  s.up = true;
  let go = gate();
  const before = probes();
  await advance(10 * MIN);
  await until(() => probes() === before + 1, '갱신 전에 서버 확인(붙잡힘)');
  book.settings.autoRefreshMin = 0;
  go();
  await until(() => panel.state().conn.state === 'ok' && !panel.state().auto, '확인 끝');
  await wait(60);
  assert.equal(refreshes().length, 0, '확인을 기다린 사이 끈 설정을 따른다');
  // 다시 꺼진 서버. 켜자마자 확인이 붙잡힌 사이 회신이 들어와 서류 검사가 Claude 차례를 쥔다.
  s.up = false;
  $('mtProbe').click();
  await until(() => panel.state().conn.state === 'offline', '다시 꺼짐');
  s.up = true;
  go = gate();
  book.settings.autoRefreshMin = 10;
  await until(() => probes() === before + 3, '켜자 갱신 전에 서버 확인(붙잡힘)');
  s.arrive(replyOf('r1'));
  await panel.applyPersonalSync();   // 다시 그리기 — 들어온 회신 첨부를 서류 검사로 잇는다
  await until(() => inputs.length === 1, '서류 검사가 Claude 차례를 쥠');
  go();
  await until(() => panel.state().conn.state === 'ok' && !panel.state().auto, '확인 끝');
  await wait(60);
  assert.equal(refreshes().length, 0, '확인을 기다린 사이 시작한 서류 검사와 겹치지 않는다');
  release();
  await until(() => refreshes().length === 1, '검사가 끝난 뒤 다음 차례');
  await settle();
  await wait(60);
  assert.equal(refreshes().length, 1, '한 번만');
  assert.deepEqual(refreshes()[0], ['refresh', { force: false }]);
});
