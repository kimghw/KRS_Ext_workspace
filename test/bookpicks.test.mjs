// 표에서 칸 고르기 — 예약할 시간과 취소할 내 예약이 섞이지 않고, 취소·수정을 그만둘 때 남는 것이 없는가(2026-12-24 가이드를 만들며 패널을 걸어 보다 찾은 것들).
// 규칙만 옮겨 보는 picks.test.mjs 와 달리 진짜 sidepanel.js 를 jsdom 에서 돌린다. 네트워크는 막고 담아 둔 현황으로 그린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { RUNNERS } from '../src/runners.js';
import { buildGrid } from '../src/parse.js';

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

async function boot(mode, more = {}) {
  const { window } = new JSDOM(html, { url: 'https://example.org/sidepanel.html', runScripts: 'outside-only' });
  const store = { mode, myName: '홍길동', region: '부산', hourStart: '8', hourEnd: '18', [`day|room|${TODAY}`]: day('room', '제1회의실'), [`day|car|${TODAY}`]: day('car', '모형차1'), ...more };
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
  for (let i = 0; i < 60 && !doc.querySelector('#grid td.slot.mine, #mineList [data-edit]'); i++) await sleep(50);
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

/** 살아 있는 화면 — 사이트에서 읽은 것처럼(문서 손잡이 doc 이 있어야 보낼 수 있다). */
const live = (region, rooms, reservations = []) => ({
  date: TODAY, region, regions: ['부산', '서울'], rooms, reservations, reservationsAllRegions: reservations, confident: true, reason: '',
  doc: {}, grid: buildGrid(rooms, reservations, { start: 8, end: 18 }, { confident: true }),
});
const until = async (ok) => { for (let i = 0; i < 60 && !ok(); i++) await sleep(25); };

test('거절된 까닭을 Claude 에게 묻는 동안에는 ‘예약하기’가 다시 눌리지 않고, 그 까닭은 자동 갱신이 지우지 않는다', async (t) => {
  const { loadDay, reserve } = RUNNERS.room;
  const { setInterval } = globalThis;
  t.after(() => { Object.assign(RUNNERS.room, { loadDay, reserve }); globalThis.setInterval = setInterval; });
  const sent = [];
  const waiting = [];
  const minute = [];
  let reads = 0;
  globalThis.setInterval = (fn, ms, ...rest) => { if (ms === 60_000) minute.push(fn); return setInterval(fn, ms, ...rest); };
  RUNNERS.room.loadDay = async () => { reads++; return live('부산', [{ name: '제1회의실', value: '1' }]); };
  RUNNERS.room.reserve = async (payload) => {
    sent.push(payload.start);
    return { ok: false, submitted: false, message: '사이트가 받지 않았습니다', responseHtml: '<p>거절</p>', baselineHtml: '<p></p>', requestFields: {} };
  };
  const p = await boot('room', { apiKey: 'test-key' });
  await until(() => p.$('grid').getAttribute('aria-busy') === 'false' && !p.$('refresh').disabled);
  globalThis.fetch = p.window.fetch = () => new Promise((_, no) => { waiting.push(() => no(new Error('offline'))); });   // Claude 가 아직 답하지 않는다
  p.press(4);
  p.$('fTitle').value = '주간 회의';
  p.$('submit').click();
  await until(() => /이유를 확인하는 중/.test(p.$('status').textContent));
  assert.match(p.$('status').textContent, /이유를 확인하는 중/);
  assert.deepEqual([p.$('submit').disabled, p.$('refresh').disabled], [true, true]);
  p.$('submit').click();
  await sleep(50);
  assert.deepEqual(sent, ['12:00']);
  for (let i = 0; i < 60 && p.$('submit').disabled; i++) { waiting.splice(0).forEach((stop) => stop()); await sleep(25); }
  assert.equal(p.$('submit').disabled, false, '다 말하고 나면 다시 고를 수 있다');

  await until(() => p.$('openSite'));
  Object.defineProperty(p.doc, 'hidden', { configurable: true, value: false });
  const said = p.$('status').textContent;
  assert.match(said, /1건 실패\. 사이트가 받지 않았습니다/);
  reads = 0;
  minute.forEach((fn) => fn());
  await sleep(50);
  assert.deepEqual([reads, p.$('status').textContent], [0, said], '사이트에서 확인하라는 말은 그대로 서 있다');
  p.$('refresh').click();
  await until(() => !p.$('openSite') && !p.$('refresh').disabled);
  reads = 0;
  minute.forEach((fn) => fn());
  await sleep(50);
  assert.equal(reads, 1, '그 말이 없으면 1분마다 다시 읽는다');
});

test('옮기기 — 그 예약이 있는 지역의 표가 열리고, 앞서 적은 행선지·동승자는 남지 않으며, 되돌리지 않는 때도 말한다', async (t) => {
  const { loadDay: roomDay, scanDays: roomScan } = RUNNERS.room;
  const { loadDay: carDay, scanDays: carScan } = RUNNERS.car;
  t.after(() => { Object.assign(RUNNERS.room, { loadDay: roomDay, scanDays: roomScan }); Object.assign(RUNNERS.car, { loadDay: carDay, scanDays: carScan }); });
  const mine = (room, more) => ({ id: '7', date: TODAY, room, name: room, start: 14 * 60, end: 15 * 60, title: '업무 협의', owner: '홍길동', mine: true, del: { fn: 'fn_del', idx: '7' }, ...more });
  const asked = [];
  RUNNERS.room.loadDay = async (date, hours, region) => { asked.push(region); return live(region, [{ name: region === '서울' ? '서울 회의실' : '제1회의실', value: region }]); };
  RUNNERS.car.loadDay = async () => live(null, [{ name: '모형차1', value: '9' }], [mine('모형차1')]);
  const p = await boot('mine', {
    [`day|room|${TODAY}`]: { ...day('room', '제1회의실'), reservations: [mine('서울 회의실', { region: '서울' })] },
    [`day|car|${TODAY}`]: { ...day('car', '모형차1'), reservations: [mine('모형차1')] },
  });
  const edits = () => [...p.doc.querySelectorAll('#mineList [data-edit]')];
  await until(() => edits().length >= 2);
  assert.equal(edits().length, 2, '두 예약에 ‘수정’이 선다');
  const rowOf = (name) => edits().find((b) => b.closest('li').textContent.includes(name));

  asked.length = 0;
  rowOf('서울 회의실').click();
  await until(() => p.$('editNote').textContent);
  assert.equal(asked.at(-1), '서울', '서울 예약이면 서울의 표를 읽는다');
  assert.match(p.$('editNote').textContent, /다시 넣지 못하면 원래대로 되돌립니다/);
  assert.match(p.$('editNote').textContent, /들어갔는지 확인하지 못하면 되돌리지 않/);

  p.$('tabMine').click();
  await until(() => edits().length >= 2);
  p.$('fPlace').value = '다른 예약의 행선지';
  p.$('fPassenger').value = '다른 예약의 동승자';
  rowOf('모형차1').click();
  await until(() => /모형차1/.test(p.$('editNote').textContent));
  assert.deepEqual([p.$('fPlace').value, p.$('fPassenger').value], ['', '']);
  assert.match(p.$('editNote').textContent, /행선지와 동승자가 남지 않습니다/);
});
