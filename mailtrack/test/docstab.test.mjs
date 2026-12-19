// 위원이 보내온 서류 전체를 브라우저 탭에서(docstab.js · mailview.html — 2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯").
// 패널 쪽(열쇠를 storage.session 에 적고 탭을 지금 탭 옆에 연다 · 같은 위원은 그 탭으로 · 포트로 온 확인을 남긴다)과 탭 쪽(장부·금고에서 읽어 합본 차례로 ·
// 닫기 단추 없음 · 확인은 패널이 · 서류가 바뀌면 다시 읽기 · 완료하면 비운다 · 패널이 없으면 알림)을 jsdom 과 흉내 chrome 으로 본다. 진짜 createMailPanel 을 패널로 쓴다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createDocsTabs, docsKey, DOCS_PORT } from '../docstab.js';
import { createMailPanel, mountMailDocs } from '../index.js';
import { consultPeople } from '../consult.js';
import { normalizeBook } from '../model.js';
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

/** chrome.runtime.connect 꼴의 포트 한 쌍 — 보낸 것은 JSON 으로 복사해 다음 틱에 건넨다(test/opinionreview.test.mjs 와 같은 꼴). */
function portPair(name, sender) {
  const end = () => {
    const e = {
      name, sender, open: true, msgs: new Set(), discs: new Set(), sent: [],
      onMessage: { addListener: (f) => e.msgs.add(f) }, onDisconnect: { addListener: (f) => e.discs.add(f) },
      postMessage(m) {
        if (!e.open) throw new Error('포트가 닫혔습니다');
        e.sent.push(m);
        const copy = JSON.parse(JSON.stringify(m));
        queueMicrotask(() => { if (e.other.open) for (const f of e.other.msgs) f(copy); });
      },
      disconnect() {
        if (!e.open) return;
        e.open = e.other.open = false;
        queueMicrotask(() => { for (const f of e.other.discs) f(e.other); });
      },
    };
    return e;
  };
  const a = end(), b = end();
  a.other = b;
  b.other = a;
  return [a, b];
}

/** 흉내 chrome — runtime(onConnect·getURL)·storage.session·tabs. connect(name) 은 탭 쪽 끝을 주고 패널들의 onConnect 에 다른 끝을 건넨다(듣는 패널이 없으면 곧 끊긴다). */
function fakeChrome() {
  const connects = new Set(), created = [], updated = [], sess = {};
  const chrome = {
    runtime: { getURL: (p) => 'chrome-extension://ext/' + p, onConnect: { addListener: (f) => connects.add(f) } },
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
    const [page, panel] = portPair(name, { tab: { id: 41 } });
    for (const f of connects) f(panel);
    if (!connects.size) page.disconnect();
    return page;
  };
  return { chrome, connects, created, updated, sess, connect };
}

/** 패널(진짜 createMailPanel — 장부 저장소·메모리 금고) + 흉내 chrome. 장부를 쓰면 storage.onChanged 처럼 듣는 이들에게 알린다. */
async function panelWith(t, { book = sample(), files = FILES } = {}) {
  const fake = fakeChrome();
  const prev = globalThis.chrome;
  globalThis.chrome = fake.chrome;
  t.after(() => { globalThis.chrome = prev; });
  const { window } = new JSDOM('<section id="mail"></section>', { pretendToBeVisual: true });
  const $ = (id) => window.document.getElementById(id);
  const store = { mailtrackBook: book };
  const changed = new Set();
  const storage = {
    get: async () => structuredClone(store),
    set: async (o) => {
      Object.assign(store, structuredClone(o));
      for (const f of changed) f(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { newValue: structuredClone(v) }])), 'local');
    },
  };
  const onChanged = (f) => { changed.add(f); return () => changed.delete(f); };
  const vaultBackend = memoryBackend();
  const vault = createVault(vaultBackend);
  for (const [itemId, messageId, attachmentId, name, text] of files) await vault.putFile({ itemId, messageId, attachmentId, name, bytes: typeof text === 'string' ? enc(text) : text });
  const mail = createMailPanel({
    root: $('mail'), now, storage, vaultBackend, fetch: createMcpFake().fetch, download: async () => {}, openTab: () => {},
    consultBundle: { expert: async (a) => (a === LEE ? { name: '이가상', org: '가상대학교' } : a === KIM ? { name: '김가상', org: '' } : null) },
  });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  return { ...fake, window, $, store, storage, onChanged, vaultBackend, vault, item: (id) => store.mailtrackBook.items.find((x) => x.id === id) };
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

/** 서류 탭 한 장(mailview.js 와 같은 조립 — index.js mountMailDocs). */
async function tabWith(t, env, token) {
  const { window } = new JSDOM('<div id="app" class="mail mailview"></div>', { pretendToBeVisual: true });
  t.after(() => window.close());
  const pdf = fakePdf();
  const view = await mountMailDocs({
    doc: window.document, token, renderPdf: pdf.renderPdf, storage: env.storage, onChanged: env.onChanged, vaultBackend: env.vaultBackend,
    session: env.chrome.storage.session, connect: env.connect, openTab: () => {},
  });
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

test('서류 탭 — 패널이 없으면(닫았거나 다시 연 뒤) 보기는 되고, 확인을 누르면 패널을 열라고 알린다. 열쇠가 없거나 틀리면 그렇게 적는다', async (t) => {
  const env = await panelWith(t);
  const { $ } = env;
  $('mtList').querySelector('.mt-person button.mt-person-open').click();
  await until(() => $('mtDetail').classList.contains('mt-member'));
  $('mtConsultList').querySelector('[data-preview-all="0"]').click();
  await until(() => env.created.length === 1, '탭');
  env.connects.clear();
  const tab = await tabWith(t, env, tokenOf(env.created[0].url));
  await until(() => tab.act()?.textContent === '확인' && tab.names().length === 4, '보기는 된다');
  tab.act().click();
  await until(() => tab.q('.mt-pv-say') && !tab.q('.mt-pv-say').classList.contains('hidden'), '알림');
  assert.match(tab.q('.mt-pv-say').textContent, /사이드 패널의 메일 탭이 열려 있어야 확인할 수 있습니다/);
  assert.ok(tab.q('.mt-pv-say').classList.contains('error'));
  assert.ok(!env.item('s1').consult.confirms, '장부는 그대로');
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
  assert.deepEqual(got, [{ op: 'hello' }]);
  page.postMessage({ op: 'confirm', on: true, rid: 1 });
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(calls, [['s1', LEE, true]]);
  assert.deepEqual(got[1], { op: 'done', rid: 1, ok: true, on: true });
  fail = true;
  page.postMessage({ op: 'confirm', on: false, rid: 2 });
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
