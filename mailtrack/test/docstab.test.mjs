// 위원이 보내온 서류 전체를 브라우저 탭에서(docstab.js · mailview.html — 2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯").
// 패널 쪽(열쇠를 storage.session 에 적고 탭을 지금 탭 옆에 연다 · 같은 위원은 그 탭으로 · 포트로 온 확인을 남긴다)과 탭 쪽(장부·금고에서 읽어 합본 차례로 ·
// 닫기 단추 없음 · 확인은 패널이 · 서류가 바뀌면 다시 읽기 · 완료하면 비운다 · 패널이 없으면 알림)을 jsdom 과 흉내 chrome 으로 본다. 진짜 createMailPanel 을 패널로 쓴다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createDocsTabs, docsKey, DOCS_PORT, mountDocsTab } from '../docstab.js';
import { createMailPanel, mountMailDocs } from '../index.js';
import { consultPeople } from '../consult.js';
import { normalizeBook } from '../model.js';
import { createBook } from '../store/book.js';
import { createVault, memoryBackend } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';
import { hwpFile, para as hwpPara, pictureOf, table as hwpTable } from './fixtures/hwp.mjs';

const LEE = 'lee@example.org';
const KIM = 'kim@example.org';
const now = () => Date.parse('2026-12-19T12:00:00Z');
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const until = async (ok, what = '') => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok(), `기다렸지만 되지 않았습니다${what ? `: ${what}` : ''}`);
};

/** 위원별로 보낸 묶음 두 통(handoff.test.mjs 와 같은 꼴) — 이 위원(LEE)은 의견서·신분증·통장을 두 통에, 김 위원은 이력서 하나. 서류 검사 결과를 미리 둔다. */
function sample() {
  const mail = (id, to, replies) => ({
    id, subject: '[서면 자문 요청] 선적 전 점검', to: [to], sentAt: '2026-12-15T08:00:00Z', webLink: `https://outlook.example/${id}`,
    consult: { requestedAt: now(), batch: 'b1', assignments: [{ address: to, topics: ['선적 전 점검'] }] },
    expect: [{ key: `addr:${to}`, addresses: [to], state: 'done', label: to }],
    replies,
  });
  const reply = (id, from, at, attachments, patch = {}) => ({
    id, key: `addr:${from}`, from: { address: from, name: from }, kind: 'reply', counted: true, review: 'accepted', receivedAt: at, subject: 'RE: 자문',
    attachments: attachments.map(([aid, name, size]) => ({ id: aid, name, size, stored: true })), hasAttachments: attachments.length > 0, ...patch,
  });
  const book = normalizeBook({ settings: { autoRefreshMin: 0 }, items: [
    mail('s1', LEE, [
      reply('r1', LEE, '2026-12-18T01:00:00Z', [['a1', '자문의견서.pdf', 11], ['a2', '신분증 사본.jpg', 12]]),
      reply('r2', LEE, '2026-12-19T01:00:00Z', [['a3', '자문의견서.pdf', 13], ['a4', '통장 사본.jpg', 14]]),
      reply('rx', LEE, '2026-12-19T02:00:00Z', [['ax', '거부한 것.pdf', 5]], { review: 'rejected' }),
    ]),
    mail('s2', KIM, [reply('k1', KIM, '2026-12-18T03:00:00Z', [['b1', '이력서.pdf', 9]])]),
  ] });
  for (const it of book.items) {
    for (const p of consultPeople(it)) {
      it.consult.review = { people: [{ address: p.address, stamp: p.stamp, checkedAt: now(), warnings: [],
        checks: p.rows.map((r, i) => (i === 0 ? { state: 'received', name: '자문의견서.pdf' } : { state: 'received', name: '서류.pdf' })) }] };
    }
  }
  return book;
}

const FILES = [
  ['s1', 'r1', 'a1', '자문의견서.pdf', '%PDF 첫 판'], ['s1', 'r1', 'a2', '신분증 사본.jpg', 'JPG 신분증'],
  ['s1', 'r2', 'a3', '자문의견서.pdf', '%PDF 서명본'], ['s1', 'r2', 'a4', '통장 사본.jpg', 'JPG 통장'],
  ['s1', 'rx', 'ax', '거부한 것.pdf', '%PDF 거부'], ['s2', 'k1', 'b1', '이력서.pdf', '%PDF 이력서'],
];

/** 서류 줄의 파일 하나 — 신분증 사본(둘째 줄)을 Claude 가 정하지 못했고 그 파일은 지급 서류 한글(hwp)이다(2026-12-20 캡처의 꼴). */
const HWP = '[첨부3] 지급 서류.hwp';
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const hwpBytes = () => hwpFile({
  body: [...hwpPara(0, '신분증 사본 붙임'), ...hwpTable(0, [['성명', '이가상'], [{ text: '사본', span: 2 }]]), ...hwpPara(0, '', { extended: 1 }), ...pictureOf(1, 1)],
  bin: { 'BIN0001.png': [...PNG] },
});
function hwpBook() {
  const raw = sample();
  raw.items.find((x) => x.id === 's1').replies.find((r) => r.id === 'r2').attachments.push({ id: 'a6', name: HWP, size: 30, stored: true });
  // 장부 꼴로 다시 — 검사 결과의 stamp 가 패널이 읽은 장부와 같게.
  const book = normalizeBook(raw);
  const it = book.items.find((x) => x.id === 's1');
  const p = consultPeople(it).find((x) => x.address === LEE);
  it.consult.review = { people: [{ address: LEE, stamp: p.stamp, checkedAt: now(), warnings: [],
    checks: p.rows.map((r, i) => (i === 1 ? { state: 'review', name: HWP, note: 'Claude 가 정하지 못함 — 형식이 모호하거나 일부만 작성' } : { state: 'received', name: i ? '서류.pdf' : '자문의견서.pdf' })),
    origins: p.rows.map((r, i) => (i === 1 ? { messageId: 'r2', attachmentId: 'a6' } : null)) }] };
  return book;
}

const later = (fns, ...a) => queueMicrotask(() => { for (const f of [...fns]) f(...a); });
const copyMsg = (m) => JSON.parse(JSON.stringify(m));
/** 포트 끝 하나 — 보낸 것은 JSON 으로 복사해 다음 틱에 건넨다(test/opinionreview.test.mjs 와 같은 꼴). */
const portEnd = (name, sender) => {
  const e = { name, sender, open: true, msgs: new Set(), discs: new Set(), sent: [] };
  e.onMessage = { addListener: (f) => e.msgs.add(f) };
  e.onDisconnect = { addListener: (f) => e.discs.add(f) };
  return e;
};

/**
 * 흉내 chrome — runtime(onConnect·onMessage·sendMessage·getURL)·storage.session·tabs.
 * connect(name) 은 크롬의 runtime.connect 처럼 탭 쪽 끝 하나와, 듣는 패널(onConnect)마다 따로 받는 끝을 만든다(developer.chrome.com 「Message passing — Port lifetime」):
 * 탭이 보낸 것은 받는 끝 모두에, 받는 끝이 보낸 것은 탭에만 간다. 받는 끝 하나가 disconnect() 하면 채널이 닫혀 탭 쪽에 onDisconnect(다른 받는 끝에는 오지 않는다).
 * 패널이 사라지면(unload) 그 패널의 받는 끝만 빠지고, 모두 빠져야 탭 쪽에 onDisconnect. 듣는 패널이 없으면 곧 끊긴다. 탭이 disconnect() 하면 받는 끝 모두에 onDisconnect.
 */
function fakeChrome() {
  const connects = new Set(), messages = new Set(), created = [], updated = [], sess = {};
  const owned = new Map();
  const chrome = {
    runtime: {
      getURL: (p) => 'chrome-extension://ext/' + p,
      onConnect: { addListener: (f) => connects.add(f) },
      onMessage: { addListener: (f) => messages.add(f) },
      sendMessage: async (m) => { later(messages, copyMsg(m), {}, () => {}); },
    },
    storage: { session: {
      get: async (k) => (k in sess ? { [k]: structuredClone(sess[k]) } : {}),
      set: async (o) => { Object.assign(sess, structuredClone(o)); },
      remove: async (k) => { delete sess[k]; },
    } },
    tabs: {
      query: async () => [{ id: 7, windowId: 1, index: 3 }],
      create: async (o) => { created.push(o); return { id: 40 + created.length, windowId: 1, url: o.url }; },
      get: async (id) => { const o = created[id - 41]; return o ? { id, windowId: 1, url: o.url } : null; },
      update: async (id, o) => { updated.push([id, o]); return { id }; },
    },
    windows: { update: async () => ({}) },
  };
  const connect = (name) => {
    // 보낸 탭 — 서류 보기가 그 열쇠로 연 탭(없으면 첫 탭).
    const at = created.findIndex((o) => o.url.endsWith('#' + name.slice(DOCS_PORT.length)));
    const sender = { tab: { id: 41 + Math.max(0, at) } };
    const page = portEnd(name, sender);
    const recv = new Set();
    const close = () => { page.open = false; for (const r of recv) r.open = false; };
    const pageGone = () => { if (!page.open) return; close(); later(page.discs, page); };
    page.postMessage = (m) => {
      if (!page.open) throw new Error('포트가 닫혔습니다');
      page.sent.push(m);
      const c = copyMsg(m);
      queueMicrotask(() => { for (const r of recv) if (r.open) for (const f of r.msgs) f(c); });
    };
    page.disconnect = () => {
      if (!page.open) return;
      const was = [...recv].filter((r) => r.open);
      close();
      for (const r of was) later(r.discs, r);
    };
    for (const f of [...connects]) {
      const r = portEnd(name, sender);
      r.open = page.open;
      r.postMessage = (m) => {
        if (!r.open) throw new Error('포트가 닫혔습니다');
        r.sent.push(m);
        const c = copyMsg(m);
        queueMicrotask(() => { if (page.open) for (const g of page.msgs) g(c); });
      };
      // 받는 끝 하나가 떼면 채널이 닫힌다 — 탭 쪽에만 onDisconnect.
      r.disconnect = () => { if (r.open) pageGone(); };
      // 패널이 사라짐 — 그 끝만 빠지고, 남은 받는 끝이 없으면 탭 쪽에 onDisconnect.
      r.unload = () => {
        if (!recv.delete(r) || !r.open) return;
        r.open = false;
        if (![...recv].some((x) => x.open)) pageGone();
      };
      recv.add(r);
      if (!owned.has(f)) owned.set(f, new Set());
      owned.get(f).add(r);
      f(r);
    }
    if (!recv.size) pageGone();
    return page;
  };
  /** 패널 하나가 사라진다(패널·창을 닫음) — 그 패널의 듣기와 받은 끝을 뗀다. */
  const unload = (f) => {
    connects.delete(f);
    for (const r of owned.get(f) || []) r.unload();
    owned.delete(f);
  };
  return { chrome, connects, messages, created, updated, sess, connect, unload };
}

/**
 * 패널(진짜 createMailPanel — 장부 저장소·메모리 금고) + 흉내 chrome. 장부를 쓰면 storage.onChanged 처럼 듣는 이들에게 알린다.
 * gate — 장부 쓰기를 늦추거나(delay ms) 실패하게(fail 글). logs — 패널들이 남긴 활동 로그 글. leave() — 이 패널이 닫힌다.
 */
async function panelWith(t, { book = sample(), files = FILES } = {}) {
  const fake = fakeChrome();
  const prev = globalThis.chrome;
  globalThis.chrome = fake.chrome;
  t.after(() => { globalThis.chrome = prev; });
  const store = { mailtrackBook: book };
  const changed = new Set();
  const gate = { delay: 0, fail: '' };
  const storage = {
    get: async () => structuredClone(store),
    set: async (o) => {
      if ('mailtrackBook' in o && gate.delay) await new Promise((r) => setTimeout(r, gate.delay));
      if ('mailtrackBook' in o && gate.fail) throw new Error(gate.fail);
      Object.assign(store, structuredClone(o));
      for (const f of changed) f(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: structuredClone(v) }])), 'local');
    },
  };
  const onChanged = (f) => { changed.add(f); return () => changed.delete(f); };
  const vaultBackend = memoryBackend();
  const vault = createVault(vaultBackend);
  for (const [itemId, messageId, attachmentId, name, text] of files) await vault.putFile({ itemId, messageId, attachmentId, name, bytes: typeof text === 'string' ? enc(text) : text });
  const env = { ...fake, store, storage, onChanged, vaultBackend, vault, gate, logs: [], item: (id) => store.mailtrackBook.items.find((x) => x.id === id) };
  const first = await addPanel(t, env);
  return Object.assign(env, { window: first.window, $: first.$, leave: first.leave, vanish: first.vanish });
}

/**
 * 패널 하나를 더 띄워 메일 탭을 연다 — 같은 흉내 chrome·storage.session·장부·금고(패널을 닫았다 다시 연 것이거나 다른 창의 패널).
 * leave() 는 그 패널이 닫힌 것 — pagehide 를 부르고 그 패널의 듣기·받은 포트 끝을 뗀다.
 */
async function addPanel(t, env) {
  const { window } = new JSDOM('<section id="mail"></section>', { pretendToBeVisual: true });
  const $ = (id) => window.document.getElementById(id);
  const mail = createMailPanel({
    root: $('mail'), now, storage: env.storage, vaultBackend: env.vaultBackend, fetch: createMcpFake().fetch, download: async () => {}, openTab: () => {},
    logEvent: (kind, ok, text) => env.logs.push(text),
    consultBundle: { expert: async (a) => (a === LEE ? { name: '이가상', org: '가상대학교' } : a === KIM ? { name: '김가상', org: '' } : null) },
  });
  mail.wire();
  let closed = false;
  const close = () => { if (closed) return; closed = true; mail.hide(); window.close(); };
  t.after(close);
  // 이 패널이 다는 onConnect 듣기와 pagehide(사이드 패널의 window) — 닫힐 때 부른다.
  const before = new Set(env.connects);
  const leaves = [];
  const had = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener');
  globalThis.addEventListener = (type, f) => { if (type === 'pagehide') leaves.push(f); };
  try {
    await mail.show();
  } finally {
    if (had) Object.defineProperty(globalThis, 'addEventListener', had);
    else delete globalThis.addEventListener;
  }
  await mail.state().bg;
  const mine = [...env.connects].filter((f) => !before.has(f));
  const leave = () => {
    for (const f of leaves) f();
    for (const f of mine) env.unload(f);
    close();
  };
  // 알리지 못하고 사라짐(pagehide 없이) — 탭은 붙은 패널이 죽은 줄 모른다.
  const vanish = () => { for (const f of mine) env.unload(f); close(); };
  return { mail, window, $, leave, vanish };
}

/** 흉내 pdf.js — 쪽마다 그림 하나, 받은 maxPages 를 적어 둔다. */
function fakePdf() {
  const calls = [];
  const renderPdf = async (bytes, { onPage, maxPages }) => {
    calls.push({ text: dec(bytes), maxPages });
    onPage(new Blob([enc('jpeg')], { type: 'image/jpeg' }), 0, 1);
    return { total: 1, shown: 1 };
  };
  return { calls, renderPdf };
}

/** 서류 탭 한 장(mailview.js 와 같은 조립 — index.js mountMailDocs). raw 를 주면 mountDocsTab 을 바로 불러 그 값(askMs·helloMs …)을 더한다. */
async function tabWith(t, env, token, raw = null) {
  const { window } = new JSDOM('<div id="app" class="mail mailview"></div>', { pretendToBeVisual: true });
  t.after(() => window.close());
  const pdf = fakePdf();
  const common = { doc: window.document, token, renderPdf: pdf.renderPdf, session: env.chrome.storage.session, connect: env.connect, openTab: () => {} };
  const view = raw
    ? await mountDocsTab({ ...common, book: createBook({ normalize: normalizeBook, storage: env.storage, onChanged: env.onChanged }), vault: createVault(env.vaultBackend), ...raw })
    : await mountMailDocs({ ...common, storage: env.storage, onChanged: env.onChanged, vaultBackend: env.vaultBackend });
  const q = (s) => window.document.querySelector(s);
  const qa = (s) => [...window.document.querySelectorAll(s)];
  return { window, view, pdf, q, qa, act: () => q('.mt-pv-act'), names: () => qa('.mt-pv-sheet .mt-pv-name').map((n) => n.textContent) };
}
const tokenOf = (url) => url.split('#')[1];

test('패널의 서류 보기 — 열쇠(메일 id·위원 주소·이름)를 storage.session 에 적고 mailview.html#토큰 을 지금 탭 바로 옆에 연다. 같은 위원을 다시 누르면 새 탭 없이 그 탭으로 간다. 목록 위원 줄의 서류 아이콘도 같다', async (t) => {
  const env = await panelWith(t);
  const { $ } = env;
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  const view = $('mtConsultList').querySelector('[data-preview-all="0"]');
  assert.match(view.title, /새 탭에서/, '확장 안이면 새 탭이라고 적는다');
  view.click();
  await until(() => env.created.length === 1, '탭');
  assert.equal(env.created[0].windowId, 1);
  assert.equal(env.created[0].index, 4, '지금 탭 바로 옆');
  assert.match(env.created[0].url, /^chrome-extension:\/\/ext\/mailview\.html#[0-9a-f-]{36}$/);
  const token = tokenOf(env.created[0].url);
  const rec = env.sess[docsKey(token)];
  assert.equal(rec.id, 's1');
  assert.equal(rec.address, LEE);
  assert.equal(rec.title, '이가상(가상대학교)');
  assert.equal($('mail').querySelector('.mt-preview:not(.hidden)'), null, '패널 덮개는 열지 않는다');
  // 다시 누르면 그 탭으로.
  $('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.updated.length === 1, '열어 둔 탭으로');
  assert.equal(env.created.length, 1, '새 탭을 또 열지 않는다');
  assert.deepEqual(env.updated[0], [41, { active: true }]);
  // 목록 — 김 위원의 서류 아이콘은 다른 탭(다른 열쇠).
  $('mtBack').click();
  const look = [...$('mtList').querySelectorAll('button.mt-person-look')].find((b) => b.dataset.addr === KIM);
  assert.match(look.title, /새 탭에서/);
  look.click();
  await until(() => env.created.length === 2, '김 위원의 탭');
  assert.notEqual(tokenOf(env.created[1].url), token);
  assert.equal(env.sess[docsKey(tokenOf(env.created[1].url))].address, KIM);
});

test('서류 탭 — 장부·금고에서 읽어 합본 차례로(거부한 회신·다른 위원의 첨부는 없다), 닫기 단추와 Esc 닫기가 없고 PDF 는 200쪽까지. 머리의 확인은 포트로 패널이 남기고, 장부가 바뀌면 단추가 따라간다', async (t) => {
  const env = await panelWith(t);
  const { $ } = env;
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  $('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act() && !tab.act().classList.contains('hidden'), '확인 단추');
  assert.equal(tab.window.document.title, '이가상(가상대학교) — 받은 서류 전체');
  assert.equal(tab.q('.mt-pv-title').textContent, '이가상(가상대학교) — 받은 서류 전체');
  assert.equal(tab.q('.mt-pv-close'), null, '탭에는 닫기 단추가 없다');
  assert.equal(tab.q('.mt-preview').getAttribute('role'), 'main');
  const names = tab.names();
  assert.deepEqual(names.filter((n) => n === '자문의견서.pdf').length, 2, '같은 이름의 두 판');
  assert.ok(names.includes('신분증 사본.jpg') && names.includes('통장 사본.jpg'));
  assert.ok(!names.includes('거부한 것.pdf') && !names.includes('이력서.pdf'), '거부한 회신과 다른 위원의 것은 없다');
  await until(() => tab.pdf.calls.length === 2, 'PDF 두 판');
  assert.deepEqual(tab.pdf.calls.map((c) => [c.text, c.maxPages]), [['%PDF 서명본', 200], ['%PDF 첫 판', 200]], '늦게 받은 판부터, 200쪽까지');
  tab.window.document.dispatchEvent(new tab.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  tab.q('.mt-pv-body').dispatchEvent(new tab.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(!tab.q('.mt-preview').classList.contains('hidden'), 'Esc 로 닫지 않는다');
  // 확인 → 패널이 장부에 남긴다 → 탭 단추가 확인함.
  assert.equal(tab.act().textContent, '확인');
  tab.act().click();
  await until(() => env.item('s1').consult.confirms?.length === 1, '장부에 확인');
  assert.equal(env.item('s1').consult.confirms[0].stamp, consultPeople(env.item('s1'))[0].sign);
  await until(() => tab.act().textContent === '확인함 ✓', '탭의 확인함');
  assert.equal(tab.act().getAttribute('aria-pressed'), 'true');
  await until(() => $('mtConsultList').querySelector('[data-confirm="0"]')?.textContent === '확인함 ✓', '패널도 확인함');
  // 패널에서 풀면 탭이 따라간다.
  $('mtConsultList').querySelector('[data-confirm="0"]').click();
  await until(() => !env.item('s1').consult.confirms, '패널에서 풂');
  await until(() => tab.act().textContent === '확인', '탭도 풀림');
});

test('서류 탭 — 연 뒤 새 회신으로 서류가 바뀌면 확인 대신 다시 읽기(본 것과 다른 서류를 확인하지 않게), 누르면 새 서류까지 다시 읽는다. 완료하면 그려 둔 것을 비운다', async (t) => {
  const env = await panelWith(t);
  const { $ } = env;
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  $('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act()?.textContent === '확인', '확인 단추');
  // 새 회신(이력서) — 장부와 금고에.
  await env.vault.putFile({ itemId: 's1', messageId: 'r3', attachmentId: 'a5', name: '이력서.pdf', bytes: enc('%PDF 이 위원 이력서') });
  const book = structuredClone(env.store.mailtrackBook);
  book.items[0].replies.push({ id: 'r3', key: `addr:${LEE}`, from: { address: LEE, name: LEE }, kind: 'reply', counted: true, review: 'accepted', receivedAt: '2026-12-19T09:00:00Z',
    subject: 'RE: 자문', attachments: [{ id: 'a5', name: '이력서.pdf', size: 20, stored: true }], hasAttachments: true });
  await env.storage.set({ mailtrackBook: book });
  await until(() => tab.act().textContent === '다시 읽기', '다시 읽기');
  assert.ok(!tab.names().includes('이력서.pdf'));
  tab.act().click();
  await until(() => tab.names().includes('이력서.pdf') && tab.act()?.textContent === '확인', '새 서류까지 다시 읽음');
  // 완료(받은 파일을 지움) → 탭을 비운다.
  const done = structuredClone(env.store.mailtrackBook);
  done.items[0].cleanedAt = '2026-12-20T01:00:00Z';
  await env.storage.set({ mailtrackBook: done });
  await until(() => !tab.qa('.mt-pv-sheet').length, '비움');
  assert.match(tab.q('.mt-pv-body').textContent, /완료하면서 받아 둔 파일을 지웠습니다/);
  assert.ok(tab.act().classList.contains('hidden'), '확인 단추도 없다');
});

/** 패널의 목록에서 이 위원(LEE)의 상세로 간다. */
async function toMember(p) {
  p.$('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => p.$('mtDetail').classList.contains('mt-member'), '위원 상세');
}
const sayOf = (tab) => {
  const s = tab.q('.mt-pv-say');
  return s && !s.classList.contains('hidden') ? s.textContent : '';
};
const confirmLog = (x) => x === '자문 서류 확인' || x === '자문 서류 확인 풂';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

test('서류 탭 — 탭을 연 패널을 닫고 다시 연(새로 읽힌) 패널이 메일 탭을 열면, 옛 탭의 확인·확인함 ✓(풀기)가 장부에 남고 패널의 위원 줄도 따라간다. 다시 연 패널의 서류 보기는 새 탭 없이 그 탭으로(2026-12-20 "이거 확인이 안되네")', async (t) => {
  const env = await panelWith(t);
  await toMember(env);
  env.$('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act()?.textContent === '확인' && tab.names().length === 4, '확인 단추');
  // 사이드 패널을 닫았다가 다시 연다 — 새 패널은 이 탭을 연 기억이 없다.
  env.leave();
  const again = await addPanel(t, env);
  await toMember(again);
  tab.act().click();
  await until(() => env.item('s1').consult.confirms?.length === 1, '옛 탭의 확인이 장부에');
  await until(() => tab.act().textContent === '확인함 ✓', '탭의 확인함');
  assert.equal(sayOf(tab), '', '빨간 글이 없다');
  await until(() => again.$('mtConsultList').querySelector('[data-confirm="0"]')?.textContent === '확인함 ✓', '다시 연 패널의 위원 줄도');
  // 풀기.
  tab.act().click();
  await until(() => !env.item('s1').consult.confirms, '옛 탭에서 풂');
  await until(() => tab.act().textContent === '확인', '탭도 확인으로');
  assert.equal(sayOf(tab), '');
  await until(() => again.$('mtConsultList').querySelector('[data-confirm="0"]')?.textContent === '확인', '패널도 풀림');
  assert.deepEqual(env.logs.filter(confirmLog), ['자문 서류 확인', '자문 서류 확인 풂'], '한 번씩');
  // 다시 연 패널에서 같은 위원의 서류 보기 → 열어 둔 그 탭으로.
  again.$('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.updated.length === 1, '열어 둔 탭으로');
  assert.equal(env.created.length, 1, '새 탭을 열지 않는다');
  assert.deepEqual(env.updated[0], [41, { active: true }]);
});

test('서류 줄 탭(파일 하나)도 — 패널을 닫고 다시 연 뒤 옛 줄 탭의 이 서류 확인·확인함 ✓ 이 그 줄(열쇠의 label)에 남고 상태 줄·패널 줄이 따라간다. 다시 연 패널의 파일 이름은 그 탭으로', async (t) => {
  const env = await panelWith(t, { book: hwpBook(), files: [...FILES, ['s1', 'r2', 'a6', HWP, hwpBytes()]] });
  await toMember(env);
  env.$('mtConsultList').querySelectorAll('.mt-docs li')[1].querySelector('[data-preview="0:1"]').click();
  await until(() => env.created.length === 1, '줄 탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act()?.textContent === '이 서류 확인', '이 서류 확인 단추');
  env.leave();
  const again = await addPanel(t, env);
  await toMember(again);
  const rowBtn = () => again.$('mtConsultList').querySelector('[data-row-confirm="0:1"]');
  tab.act().click();
  await until(() => env.item('s1').consult.rowConfirms?.length === 1, '줄 확인이 장부에');
  const mark = env.item('s1').consult.rowConfirms[0];
  assert.deepEqual([mark.address, mark.label, mark.name], [LEE, '신분증 사본', HWP], '열쇠의 줄');
  await until(() => tab.act().textContent === '확인함 ✓', '탭의 확인함');
  assert.match(sayOf(tab), /^수신 — \d{4}-\d\d-\d\d \d\d:\d\d 직접 확인$/);
  assert.ok(!tab.q('.mt-pv-say').classList.contains('error'));
  await until(() => rowBtn()?.textContent === '확인함 ✓', '다시 연 패널의 줄도');
  tab.act().click();
  await until(() => !env.item('s1').consult.rowConfirms, '풂');
  await until(() => tab.act().textContent === '이 서류 확인' && sayOf(tab).startsWith('확인 필요'), '탭도 풀림');
  await until(() => rowBtn()?.textContent === '확인', '패널 줄도 풀림');
  assert.ok(!env.item('s1').consult.confirms, '위원의 확인과는 따로다');
  // 다시 연 패널에서 그 줄의 파일 이름 → 그 탭으로.
  again.$('mtConsultList').querySelectorAll('.mt-docs li')[1].querySelector('[data-preview="0:1"]').click();
  await until(() => env.updated.length === 1, '열어 둔 줄 탭으로');
  assert.equal(env.created.length, 1);
  assert.deepEqual(env.updated[0], [41, { active: true }]);
});

test('패널이 둘(창 둘)이어도 — 탭을 열지 않은 패널이 연결을 끊지 않고, 확인은 먼저 답한 패널 하나가 장부에 한 번 남긴다. 그 패널이 닫히면 남은 패널로 다시 이어 풀기도 된다', async (t) => {
  const env = await panelWith(t);
  const other = await addPanel(t, env);
  await toMember(env);
  env.$('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act()?.textContent === '확인' && tab.view.state().linked, '확인 단추와 연결');
  tab.act().click();
  await until(() => env.item('s1').consult.confirms?.length === 1, '장부에 확인');
  await until(() => tab.act().textContent === '확인함 ✓', '탭의 확인함');
  await pause(30);
  assert.deepEqual(env.logs.filter(confirmLog), ['자문 서류 확인'], '패널 둘이어도 한 번');
  assert.equal(sayOf(tab), '');
  // 탭을 연 패널의 창을 닫는다 → 남은 패널(다른 창)로.
  env.leave();
  tab.act().click();
  await until(() => !env.item('s1').consult.confirms, '남은 패널이 풂');
  await until(() => tab.act().textContent === '확인', '탭도 확인으로');
  await pause(30);
  assert.deepEqual(env.logs.filter(confirmLog), ['자문 서류 확인', '자문 서류 확인 풂']);
  assert.equal(sayOf(tab), '');
  assert.ok(other.window, '남은 패널');
});

test('서류 탭 — 패널의 답이 늦으면 "늦습니다"(패널이 없다고 하지 않는다), 늦게 남으면 알림을 지우고 단추가 바뀐다. 다음에 누르면 다시 이어 된다. 장부에 남기지 못하면 그 까닭을 그대로', async (t) => {
  const env = await panelWith(t);
  await toMember(env);
  env.$('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url), { askMs: 150 });
  await until(() => tab.act()?.textContent === '확인' && tab.view.state().linked, '확인 단추');
  env.gate.delay = 600;
  tab.act().click();
  await until(() => sayOf(tab), '늦다는 알림');
  assert.match(sayOf(tab), /패널의 답이 늦습니다/);
  assert.doesNotMatch(sayOf(tab), /사이드 패널/);
  assert.ok(!env.item('s1').consult.confirms, '아직 남지 않았다');
  await until(() => env.item('s1').consult.confirms?.length === 1, '늦게 남음');
  await until(() => tab.act().textContent === '확인함 ✓' && !sayOf(tab), '알림을 지우고 확인함');
  env.gate.delay = 0;
  tab.act().click();
  await until(() => !env.item('s1').consult.confirms && tab.act().textContent === '확인', '다시 이어 풂');
  assert.equal(sayOf(tab), '');
  env.gate.fail = '장부를 저장하지 못했습니다';
  tab.act().click();
  await until(() => sayOf(tab), '실패 알림');
  assert.equal(sayOf(tab), '확인을 남기지 못했습니다 — 장부를 저장하지 못했습니다');
  assert.ok(tab.q('.mt-pv-say').classList.contains('error'));
  assert.ok(!env.item('s1').consult.confirms);
  env.gate.fail = '';
});

test('패널이 알리지 못하고 닫혀도(pagehide 없이) — 다른 창의 패널이 남아 있으면 한 번은 "늦습니다", 다음에 누르면 남은 패널로 다시 이어 남는다', async (t) => {
  const env = await panelWith(t);
  await addPanel(t, env);
  await toMember(env);
  env.$('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  const tab = await tabWith(t, env, tokenOf(env.created[0].url), { askMs: 150 });
  await until(() => tab.act()?.textContent === '확인' && tab.view.state().linked, '확인 단추와 연결');
  env.vanish();
  tab.act().click();
  await until(() => sayOf(tab), '늦다는 알림');
  assert.match(sayOf(tab), /패널의 답이 늦습니다/);
  assert.ok(!env.item('s1').consult.confirms);
  tab.act().click();
  await until(() => env.item('s1').consult.confirms?.length === 1, '남은 패널이 남김');
  await until(() => tab.act().textContent === '확인함 ✓' && !sayOf(tab), '알림을 지우고 확인함');
  assert.deepEqual(env.logs.filter(confirmLog), ['자문 서류 확인']);
});

test('서류 탭 — 메일 탭이 열린 패널이 정말 없으면 보기는 되고, 확인을 누르면 "사이드 패널에서 메일 탭을 열면" 이라고만 알린다(서류 보기를 다시 누르라고 하지 않는다). 패널이 메일 탭을 열면 알림이 지워지고 같은 탭에서 확인된다. 열쇠가 없거나 틀리면 그렇게 적는다', async (t) => {
  const env = await panelWith(t);
  const { $ } = env;
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  $('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  env.leave();
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act()?.textContent === '확인' && tab.names().length === 4, '보기는 된다');
  tab.act().click();
  await until(() => sayOf(tab), '알림');
  assert.equal(sayOf(tab), '사이드 패널에서 메일 탭을 열면 확인할 수 있습니다.');
  assert.doesNotMatch(sayOf(tab), /서류 보기/);
  assert.ok(tab.q('.mt-pv-say').classList.contains('error'));
  assert.ok(!env.item('s1').consult.confirms, '장부는 그대로');
  // 사이드 패널을 열어 메일 탭을 연다 → 누르지 않아도 탭이 다시 이어 알림을 지운다 → 같은 탭에서 확인.
  await addPanel(t, env);
  await until(() => !sayOf(tab), '알림을 지움');
  assert.equal(tab.act().textContent, '확인');
  tab.act().click();
  await until(() => env.item('s1').consult.confirms?.length === 1, '장부에 확인');
  await until(() => tab.act().textContent === '확인함 ✓', '탭의 확인함');
  // 열쇠가 틀리거나 없으면.
  const bad = await tabWith(t, env, 'nope');
  assert.match(bad.q('#app').textContent, /서류 보기’를 눌러 열어 주세요/);
  const lost = await tabWith(t, env, '00000000-0000-4000-8000-000000000000');
  assert.match(lost.q('#app').textContent, /열 서류를 찾지 못했습니다/);
});

test('서류 줄의 파일 이름 — 그 파일 하나를 탭에서(한글 hwp 도 글·표·그림으로), 탭 머리에 그 줄의 상태와 이 서류 확인. 패널의 줄에도 확인 — 둘이 따라가고, 새 회신이 와도 그 파일이 있으면 그대로(2026-12-20)', async (t) => {
  const env = await panelWith(t, { book: hwpBook(), files: [...FILES, ['s1', 'r2', 'a6', HWP, hwpBytes()]] });
  const { $ } = env;
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  const list = $('mtConsultList');
  const li = () => [...list.querySelectorAll('.mt-docs li')][1];
  const btn = () => li().querySelector('[data-row-confirm="0:1"]');
  assert.equal(li().querySelector('.mt-chip').textContent, '확인 필요');
  assert.equal(btn().textContent, '확인');
  assert.equal(btn().getAttribute('aria-pressed'), 'false');
  assert.equal(list.querySelectorAll('[data-row-confirm]').length, 1, '수신 줄에는 확인 단추가 없다');
  const file = li().querySelector('[data-preview="0:1"]');
  assert.match(file.title, /새 탭에서 보고 이 서류를 확인할 수 있습니다/);
  file.click();
  await until(() => env.created.length === 1, '탭');
  const token = tokenOf(env.created[0].url);
  assert.deepEqual({ ...env.sess[docsKey(token)] }, { id: 's1', address: LEE, title: '이가상(가상대학교)', label: '신분증 사본' });
  assert.equal($('mail').querySelector('.mt-preview:not(.hidden)'), null, '패널 덮개는 열지 않는다');
  const tab = await tabWith(t, env, token);
  await until(() => tab.q('.mt-pv-sheet[data-kind="hwp"] .mt-pv-doc') && tab.act() && !tab.act().classList.contains('hidden'), '한글 파일과 확인 단추');
  assert.equal(tab.q('.mt-pv-title').textContent, HWP);
  assert.equal(tab.window.document.title, `${HWP} — 이가상(가상대학교)`);
  assert.deepEqual(tab.names(), [HWP], '그 파일 하나만');
  const doc = tab.q('.mt-pv-doc');
  assert.match(doc.textContent, /신분증 사본 붙임/);
  assert.equal(doc.querySelector('td[colspan="2"]').textContent, '사본');
  assert.ok(doc.querySelector('img.mt-pv-docimg'), '삽입된 그림(사본)');
  assert.equal(tab.q('.mt-pv-say').textContent, '확인 필요 — Claude 가 정하지 못함 — 형식이 모호하거나 일부만 작성');
  assert.equal(tab.act().textContent, '이 서류 확인');
  // 탭에서 확인 → 포트 → 패널이 장부에(그 줄의 파일에 묶어).
  tab.act().click();
  await until(() => env.item('s1').consult.rowConfirms?.length === 1, '장부에 줄 확인');
  const mark = env.item('s1').consult.rowConfirms[0];
  assert.deepEqual([mark.address, mark.label, mark.name, mark.file], [LEE, '신분증 사본', HWP, { messageId: 'r2', attachmentId: 'a6' }]);
  await until(() => tab.act().textContent === '확인함 ✓', '탭의 확인함');
  assert.match(tab.q('.mt-pv-say').textContent, /^수신 — \d{4}-\d\d-\d\d \d\d:\d\d 직접 확인$/);
  await until(() => btn()?.textContent === '확인함 ✓', '패널 줄도');
  assert.equal(li().querySelector('.mt-chip').textContent, '수신');
  assert.match(li().querySelector('small').textContent, /직접 확인 \d+\/\d+ \d\d:\d\d$/);
  assert.equal(consultPeople(env.item('s1'))[0].received, 5);
  assert.ok(!env.item('s1').consult.confirms, '위원의 확인과는 따로다');
  // 패널 줄에서 풀면 탭도 따라가고, 다시 확인하면 또 따라간다.
  btn().click();
  await until(() => !env.item('s1').consult.rowConfirms, '패널에서 풂');
  await until(() => tab.act().textContent === '이 서류 확인' && tab.q('.mt-pv-say').textContent.startsWith('확인 필요'), '탭도 풀림');
  btn().click();
  await until(() => tab.act().textContent === '확인함 ✓', '패널에서 다시 확인');
  // 새 회신(이력서)이 와도 그 hwp 가 남아 있으면 사람이 정한 줄은 수신 그대로(검사 전이어도) — 탭은 다시 읽기.
  await env.vault.putFile({ itemId: 's1', messageId: 'r3', attachmentId: 'a7', name: '이력서.pdf', bytes: enc('%PDF 이력서') });
  const next = structuredClone(env.store.mailtrackBook);
  next.items[0].replies.push({ id: 'r3', key: `addr:${LEE}`, from: { address: LEE, name: LEE }, kind: 'reply', counted: true, review: 'accepted', receivedAt: '2026-12-19T09:00:00Z',
    subject: 'RE: 자문', attachments: [{ id: 'a7', name: '이력서.pdf', size: 20, stored: true }], hasAttachments: true });
  await env.storage.set({ mailtrackBook: next });
  await until(() => tab.act().textContent === '다시 읽기', '다시 읽기');
  const kept = consultPeople(env.item('s1'))[0].rows[1];
  assert.deepEqual([kept.state, !!kept.manual, kept.auto, kept.name], ['received', true, 'ready', HWP]);
  tab.act().click();
  await until(() => tab.act().textContent === '확인함 ✓', '다시 읽은 뒤');
  // 회신을 거부해 그 파일이 빠지면 표시는 낡는다 — 검사의 상태로 돌아가고 단추는 다시 확인.
  const off = structuredClone(env.store.mailtrackBook);
  off.items[0].replies.find((r) => r.id === 'r2').review = 'rejected';
  await env.storage.set({ mailtrackBook: off });
  const stale = consultPeople(env.item('s1'))[0].rows[1];
  assert.deepEqual([stale.state, !!stale.manual, stale.manualStale], ['ready', false, true]);
});

test('createDocsTabs — 서류 줄의 탭은 열쇠에 줄 이름이 붙고(같은 위원의 서류 전체와 다른 탭, 같은 줄은 그 탭으로), 포트의 확인은 패널이 연 그 줄만(탭이 보낸 줄 이름은 보지 않는다)', async () => {
  const fake = fakeChrome();
  const calls = [];
  const tokens = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const docs = createDocsTabs({
    setConfirm: async (...a) => { calls.push(['위원', ...a]); return a[2]; },
    setRowConfirm: async (...a) => { calls.push(['줄', ...a]); return a[3]; },
    runtime: () => fake.chrome.runtime, session: () => fake.chrome.storage.session, tabs: () => fake.chrome.tabs, windows: () => fake.chrome.windows,
    newToken: () => tokens.shift(),
  });
  assert.equal(await docs.open({ id: 's1', address: LEE, title: '이가상' }), true);
  assert.equal(await docs.open({ id: 's1', address: LEE, title: '이가상', label: '신분증 사본' }), true);
  assert.equal(fake.created.length, 2, '서류 전체와 줄 하나는 다른 탭');
  assert.equal(fake.sess[docsKey('11111111-1111-4111-8111-111111111111')].label, undefined);
  assert.equal(fake.sess[docsKey('22222222-2222-4222-8222-222222222222')].label, '신분증 사본');
  assert.equal(await docs.open({ id: 's1', address: LEE, title: '이가상', label: '신분증 사본' }), true);
  assert.equal(fake.created.length, 2, '같은 줄은 그 탭으로');
  assert.deepEqual(fake.updated.at(-1), [42, { active: true }]);
  const page = fake.connect(DOCS_PORT + '22222222-2222-4222-8222-222222222222');
  const got = [];
  page.onMessage.addListener((m) => got.push(m));
  await new Promise((r) => setTimeout(r, 0));
  page.postMessage({ op: 'confirm', on: true, rid: 1, label: '통장 사본' });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(calls, [['줄', 's1', LEE, '신분증 사본', true]], '탭이 보낸 줄 이름이 아니라 연 줄');
  assert.deepEqual(got[1], { op: 'done', rid: 1, ok: true, on: true });
});

test('createDocsTabs — 확장 밖이면 열지 않는다(부르는 쪽이 덮개로), 모르는 열쇠의 포트는 뗀다, 확인이 실패하면 그 까닭을 답한다, 완료하면 열쇠를 지운다', async () => {
  assert.equal(await createDocsTabs({ setConfirm: async () => true, runtime: () => null, session: () => null, tabs: () => null }).open({ id: 's1', address: LEE, title: 'x' }), false);
  const fake = fakeChrome();
  let fail = false;
  const calls = [];
  const docs = createDocsTabs({
    setConfirm: async (...a) => { calls.push(a); if (fail) throw new Error('장부를 쓰지 못함'); return a[2]; },
    runtime: () => fake.chrome.runtime, session: () => fake.chrome.storage.session, tabs: () => fake.chrome.tabs, windows: () => fake.chrome.windows,
    newToken: () => '11111111-1111-4111-8111-111111111111',
  });
  assert.equal(docs.can(), true);
  assert.equal(await docs.open({ id: 's1', address: LEE, title: '이가상' }), true);
  const stranger = fake.connect(DOCS_PORT + '22222222-2222-4222-8222-222222222222');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(stranger.open, false, '모르는 열쇠는 뗀다');
  const page = fake.connect(DOCS_PORT + '11111111-1111-4111-8111-111111111111');
  const got = [];
  page.onMessage.addListener((m) => got.push(m));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(got.length, 1);
  assert.equal(got[0].op, 'hello');
  assert.equal(typeof got[0].panel, 'string', '인사에 패널 이름 — 탭은 이 패널에게만 보낸다');
  const me = got[0].panel;
  page.postMessage({ op: 'confirm', on: true, rid: 1, to: me });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(calls, [['s1', LEE, true]]);
  assert.deepEqual(got[1], { op: 'done', rid: 1, ok: true, on: true });
  // 다른 패널에게 보낸 확인은 받지 않는다(패널이 여럿이어도 장부에 한 번).
  page.postMessage({ op: 'confirm', on: false, rid: 9, to: 'other-panel' });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls.length, 1);
  assert.equal(got.length, 2);
  fail = true;
  page.postMessage({ op: 'confirm', on: false, rid: 2, to: me });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(got[2].ok, false);
  assert.match(got[2].error, /확인을 남기지 못했습니다 — 장부를 쓰지 못함/);
  docs.forget('s1');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fake.sess[docsKey('11111111-1111-4111-8111-111111111111')], undefined, '열쇠를 지운다');
  const after = fake.connect(DOCS_PORT + '11111111-1111-4111-8111-111111111111');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(after.open, false, '잊은 뒤의 포트는 뗀다');
});

test('createDocsTabs — 이 패널이 열지 않은 탭도 열쇠가 storage.session 에 있으면 받아들인다(패널을 다시 열었거나 다른 창의 패널이 연 탭): 인사·확인은 그 패널 이름으로, 같은 위원을 누르면 그 탭으로, 완료하면 그 열쇠도 지운다. 패널이 닫힐 때 붙은 탭에 알린다', async () => {
  const fake = fakeChrome();
  const T = '11111111-1111-4111-8111-111111111111';
  const leaves = [];
  const make = (tokens, calls) => createDocsTabs({
    setConfirm: async (...a) => { calls.push(a); return a[2]; },
    runtime: () => fake.chrome.runtime, session: () => fake.chrome.storage.session, tabs: () => fake.chrome.tabs, windows: () => fake.chrome.windows,
    newToken: () => tokens.shift(), onLeave: (f) => leaves.push(f),
  });
  const callsA = [], callsB = [];
  const pushes = [];
  fake.chrome.runtime.onMessage.addListener((m) => { pushes.push(m); });
  const a = make([T], callsA);
  assert.equal(await a.open({ id: 's1', address: LEE, title: '이가상' }), true);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(pushes.length, 1, '메일 탭을 연 패널은 확장 안에 알린다 — 패널을 잃은 탭이 다시 잇게');
  const b = make([], callsB);
  b.listen();
  const page = fake.connect(DOCS_PORT + T);
  const got = [];
  page.onMessage.addListener((m) => got.push(m));
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(page.open, true, '열쇠가 session 에 있으면 떼지 않는다');
  const hellos = got.filter((m) => m.op === 'hello');
  assert.equal(hellos.length, 2, '두 패널이 다 인사한다');
  assert.notEqual(hellos[0].panel, hellos[1].panel);
  // 받아들인 패널(b)에게 보낸 확인은 b 만 남긴다.
  page.postMessage({ op: 'confirm', on: true, rid: 1, to: hellos[1].panel });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual([callsA.length, callsB], [0, [['s1', LEE, true]]]);
  assert.deepEqual(got.filter((m) => m.op === 'done'), [{ op: 'done', rid: 1, ok: true, on: true }], '답은 한 번');
  // b 에서 같은 위원을 누르면 그 탭(보낸 탭 41)으로 — 새 탭을 열지 않는다.
  assert.equal(await b.open({ id: 's1', address: LEE, title: '이가상' }), true);
  assert.equal(fake.created.length, 1);
  assert.deepEqual(fake.updated.at(-1), [41, { active: true }]);
  assert.ok(got.some((m) => m.op === 'reload'), '그 탭에 다시 읽으라고');
  // a 가 닫힌다(pagehide) — 붙은 탭에 알린다.
  leaves[0]();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(got.at(-1), { op: 'bye', panel: hellos[0].panel });
  // b 가 완료로 잊으면 받아들인 열쇠도 지운다 → 그 뒤의 포트는 받지 않는다.
  b.forget('s1');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fake.sess[docsKey(T)], undefined, '받아들인 열쇠도 지운다');
  fake.unload([...fake.connects][0]);
  const after = fake.connect(DOCS_PORT + T);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(after.open, false, 'session 에도 없는 열쇠는 뗀다');
});
