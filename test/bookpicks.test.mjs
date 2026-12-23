// 표에서 칸 고르기 — 예약할 시간과 취소할 내 예약이 섞이지 않고, 취소·수정을 그만둘 때 남는 것이 없는가(2026-12-24 가이드를 만들며 패널을 걸어 보다 찾은 것들).
// 규칙만 옮겨 보는 picks.test.mjs 와 달리 진짜 sidepanel.js 를 jsdom 에서 돌린다. 네트워크는 막고 담아 둔 현황으로 그린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(process.env.JSDOM_BASE || import.meta.url);
const { JSDOM } = require('jsdom');
const html = fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, '0');
const now = new Date();
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

const day = (kind, name) => ({
  kind, date: TODAY, rooms: [{ name, value: '1' }], roomSource: 'select', region: '부산', regions: ['부산'], confident: true, reason: '', at: Date.now(),
  reservations: [{ id: '1', room: name, start: 9 * 60, end: 10 * 60, title: '주간 회의', owner: '홍길동' }],
});

async function boot(mode) {
  const { window } = new JSDOM(html, { url: 'https://example.org/sidepanel.html', runScripts: 'outside-only' });
  const store = { mode, myName: '홍길동', region: '부산', hourStart: '8', hourEnd: '18', [`day|room|${TODAY}`]: day('room', '제1회의실'), [`day|car|${TODAY}`]: day('car', '모형차1') };
  const area = (data) => ({ get: async () => data, set: async (o) => { Object.assign(data, o); }, remove: async (keys) => { for (const k of [].concat(keys)) delete data[k]; } });
  window.chrome = {
    storage: { local: area(store), session: area({}), onChanged: { addListener() {} } },
    runtime: { sendNativeMessage: async () => { throw new Error('no host'); }, getManifest: () => ({ version: '0' }), getURL: (p) => `chrome-extension://test/${p}` },
    tabs: { query: async () => [], create: async () => {}, update: async () => {}, onUpdated: { addListener() {} } },
    windows: { update: async () => {} }, downloads: { download: async () => {} }, scripting: { executeScript: async () => [{ result: null }] },
  };
  window.fetch = async () => { throw new Error('offline'); };
  for (const g of ['document', 'chrome', 'fetch', 'DOMParser', 'Option', 'Blob', 'Element', 'HTMLElement', 'FileReader']) globalThis[g] = window[g];
  globalThis.window = window;
  await import(`../sidepanel.js?bust=${mode}${Math.random()}`);
  const doc = window.document;
  for (let i = 0; i < 60 && !doc.querySelector('#grid td.slot.mine'); i++) await sleep(50);
  doc.getElementById('grid').setAttribute('aria-busy', 'false');   // 살아 있는 조회는 막혀 있어 표의 잠금을 손으로 푼다
  const $ = (id) => doc.getElementById(id);
  const cell = (s) => doc.querySelector(`#grid td.slot[data-r="0"][data-s="${s}"]`);
  const mouse = (type, node) => node.dispatchEvent(new window.MouseEvent(type, { button: 0, bubbles: true }));
  return {
    window, doc, $, cell,
    press(s) { mouse('mousedown', cell(s)); mouse('mouseup', cell(s)); },
    drag(a, b) { mouse('mousedown', cell(a)); mouse('mouseover', cell(b)); mouse('mouseup', cell(b)); },
    key(s) { cell(s).dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); },
    rows: () => [...doc.querySelectorAll('#pickList li')].map((li) => (li.classList.contains('cancel') ? '취소' : '예약') + li.querySelector('.pk-time').textContent),
    shown: (id) => !$(id).closest('[hidden], .hidden'),
  };
}
test.after(() => setTimeout(() => process.exit(process.exitCode || 0), 50));   // 패널의 60초 타이머가 검사를 붙잡지 않게

test('끌거나 키보드로 고른 시간이 있으면 내 예약은 함께 고를 수 없다 — 섞인 채 예약하면 취소가 말없이 버려진다', async () => {
  const p = await boot('room');
  p.drag(3, 5);
  assert.deepEqual(p.rows(), ['예약11:00~14:00']);
  p.press(1);
  assert.deepEqual(p.rows(), ['예약11:00~14:00'], '취소 줄이 끼지 않는다');
  assert.match(p.$('status').textContent, /예약 선택이 있어 취소는 함께 고를 수 없습니다/);
  p.$('clearPick').click();
  p.key(4);
  p.press(1);
  assert.deepEqual(p.rows(), ['예약12:00~13:00']);
  p.$('clearPick').click();
  p.press(1);
  assert.deepEqual(p.rows(), ['취소09:00~10:00']);
  p.key(4);
  assert.deepEqual(p.rows(), ['예약12:00~13:00'], '예약 선택이 들어오면 취소 선택을 덮는다');
});

test('차량 — 취소할 예약만 골랐으면 행선지·동승자를 묻지 않고, 지역의 핀 그림도 남지 않는다', async () => {
  const p = await boot('car');
  assert.equal(p.shown('region'), false);
  assert.equal(p.$('region').parentElement.hidden, true);
  p.press(4);
  assert.equal(p.shown('carFields'), true);
  p.$('clearPick').click();
  p.press(1);
  assert.deepEqual([p.shown('cancelBooking'), p.shown('carFields')], [true, false]);
  p.$('clearPick').click();
  p.press(4);
  assert.deepEqual([p.shown('submit'), p.shown('carFields')], [true, true]);
});
