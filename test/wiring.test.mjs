// sidepanel 의 init() 이 정말 모든 리스너를 붙이는지 확인한다.
// 저장된 상태(특히 mode:'car')에 따라 조기 return 으로 배선을 건너뛴 적이 있다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(process.env.JSDOM_BASE || import.meta.url);
const { JSDOM } = require('jsdom');
import { DEFAULT_MODEL } from '../src/ai.js';   // LLM 갈래가 보이는 모델 이름
import { ACTIONS } from '../actions/spec.js';   // 설정 → 일반의 행위 명세가 그리는 목록

const root = new URL('../', import.meta.url);
const html = fs.readFileSync(new URL('sidepanel.html', root), 'utf8');
const js = fs.readFileSync(new URL('sidepanel.js', root), 'utf8');

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };

/**
 * 저장된 설정을 주고 init 을 돌린 뒤, 어떤 요소에 리스너가 붙었는지 본다.
 * fetchImpl 을 주면 네트워크를 그것으로 흉내 낸다(기본은 막힌 네트워크). (url, init, calls) 로 부른다.
 */
/** search 는 페이지 주소의 물음표 뒤 — 비교작성 탭은 sidepanel.html?compare=갈래 로 열린다. */
async function boot(saved, { fetchImpl = null, search = '' } = {}) {
  const dom = new JSDOM(html, { url: `https://example.org/sidepanel.html${search}`, runScripts: 'outside-only' });
  const { window } = dom;
  const wired = new Map();

  // addEventListener 호출을 기록한다
  const orig = window.Element.prototype.addEventListener;
  window.Element.prototype.addEventListener = function (type, fn, opts) {
    const id = this.id || this.tagName;
    if (!wired.has(id)) wired.set(id, new Set());
    wired.get(id).add(type);
    return orig.call(this, type, fn, opts);
  };

  const calls = { load: 0, urls: [], downloads: [], clipboard: [], intervals: [], tabs: [], tabUpdates: [], tabListeners: [], storageListeners: [] };
  // 세션 저장소(chrome.storage.session) — 사이드패널이 비교작성 탭에 오린 견적서를 건네는 곳. 창을 다 닫으면 사라지는 것이라 따로 둔다.
  const session = {};
  // 자동 갱신은 스위치 없이 늘 돈다. 어떤 간격으로 타이머를 거는지만 적어 둔다.
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = (fn, ms, ...rest) => { calls.intervals.push(ms); return realSetInterval(fn, ms, ...rest); };
  // 쓴 것은 기억한다 — 활동 기록이 저장소를 거쳐 다시 읽히는지 여기서 본다.
  const store = { ...saved };
  window.chrome = {
    storage: {
      local: {
        get: async () => store,
        set: async (obj) => { Object.assign(store, obj); },
        remove: async (keys) => { for (const k of [].concat(keys)) delete store[k]; },
      },
      session: {
        get: async () => session,
        set: async (obj) => { Object.assign(session, obj); },
        remove: async key => { delete session[key]; },
      },
      // 저장소 변화 — 검사가 리스너를 직접 불러 다른 창(사이드패널·비교작성 탭)이 쓴 것을 흉내 낸다.
      onChanged: { addListener: (fn) => { calls.storageListeners.push(fn); } },
    },
    runtime: {
      sendNativeMessage: async () => { throw new Error('no host'); },
      getManifest: () => ({ version: '9.9.9' }),
      getURL: (path) => `chrome-extension://test/${path}`,
    },
    windows: { update: async () => {} },
    tabs: {
      query: async () => [],
      create: async (opts) => {
        calls.tabs.push(opts);
        if (opts.url?.includes('/eClassVer4/Account/Login')) return { ...opts, id: 2, status: 'loading' };
      },
      update: async (id, opts) => { calls.tabUpdates.push([id, opts]); },
      // 로그인 복귀 신호. 테스트가 리스너를 직접 불러 "eclass 탭이 다 읽혔다" 를 흉내 낸다.
      onUpdated: { addListener: (fn) => { calls.tabListeners.push(fn); } },
    },
    downloads: { download: async (opts) => { calls.downloads.push(opts); } },
    scripting: { executeScript: async () => [{ result: null }] },
  };
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { userAgent: 'wiring-test', clipboard: { writeText: async (text) => { calls.clipboard.push(text); } } },
  });
  // 네트워크는 막는다. load() 가 실패해도 배선은 이미 끝나 있어야 한다.
  // 어느 화면을 두드렸는지는 남긴다 — 시작하자마자 한 달을 훑는지 여기서 본다.
  window.fetch = fetchImpl
    ? (url, init) => { calls.load++; calls.urls.push(String(url)); return fetchImpl(url, init, calls); }
    : async (url) => { calls.load++; calls.urls.push(String(url)); throw new Error('offline'); };

  // 타이머는 Node 것을 그대로 쓴다. jsdom 의 setTimeout 을 전역에 덮으면 서로를 불러 무한 재귀가 된다.
  const globals = ['document', 'chrome', 'fetch', 'DOMParser', 'Option', 'Blob', 'URL', 'Element', 'HTMLElement', 'FileReader'];
  for (const g of globals) globalThis[g] = window[g] ?? globalThis[g];
  // 내려받기의 blob 주소 — jsdom 의 URL 에는 없다. 블록마다 제 것으로 덮기 전의 기본값이고, 앞 블록이 건 60초 뒤 되돌리기 타이머(URL.revokeObjectURL)가
  // 이 블록의 URL 에서 울려도 넘어지지 않게 한다(파일 전체가 60초를 넘기면 그렇게 된다 — 2026-10-12 전체 검사에서 겪음).
  globalThis.URL.createObjectURL ??= () => 'blob:wiring-boot';
  globalThis.URL.revokeObjectURL ??= () => {};
  globalThis.window = window;
  globalThis.document = window.document;

  await import(`../sidepanel.js?bust=${Math.random()}`);
  await new Promise((r) => setTimeout(r, 60));   // init 의 await 가 풀릴 시간
  globalThis.setInterval = realSetInterval;
  return { wired, window, calls, store, session };
}

console.log('회의실 모드로 시작');
{
  const { wired, window, calls } = await boot({ mode: 'room' });
  const doc = window.document;
  t('날짜 입력에 change', () => assert.ok(wired.get('date')?.has('change')));
  t('날짜 입력에 input', () => assert.ok(wired.get('date')?.has('input')));
  t('자동 갱신은 스위치 없이 늘 돈다 (60초)', () => {
    assert.equal(doc.getElementById('auto'), null, '자동 갱신 스위치가 남아 있다');
    assert.ok(calls.intervals.includes(60_000), '걸린 타이머: ' + calls.intervals.join(', '));
  });
  t('설정 화면은 처음에 닫혀 있고, 머리의 톱니·닫기·갈래 탭에 리스너가 붙는다', () => {
    const box = doc.getElementById('settingsBox');
    assert.ok(box, '#settingsBox 가 없다');
    assert.equal(box.tagName, 'SECTION');
    assert.ok(box.hidden, '처음부터 열려 있다');
    assert.equal(doc.getElementById('settingsShortcut').getAttribute('aria-expanded'), 'false');
    assert.ok(wired.get('settingsShortcut')?.has('click'));
    assert.ok(wired.get('settingsClose')?.has('click'));
    assert.ok(wired.get('settingsTabs')?.has('click'));
    assert.ok(wired.get('settingsBox')?.has('keydown'), 'Esc');
  });
  t('설정은 일반 · LLM · 연결 · Plus 네 갈래다(Plus 는 2026-10-25 — R&D 설정의 공유 카드를 옮김)', () => {
    const tabs = [...doc.querySelectorAll('#settingsTabs [data-pane]')];
    assert.deepEqual(tabs.map((b) => [b.dataset.pane, b.textContent]), [['general', '일반'], ['llm', 'LLM'], ['conn', '연결'], ['plus', 'Plus']]);
    assert.deepEqual([...doc.querySelectorAll('#settingsBox .set-pane')].map((p) => p.dataset.pane), ['general', 'llm', 'conn', 'plus']);
    const plus = doc.getElementById('setPlus');
    for (const id of ['rdShareOn', 'rdShareFolder', 'plusProbe', 'rdShareOpen', 'plusCopy', 'rdShareLink', 'rdShareWith', 'plusDiscover', 'plusProjectSync', 'plusScopeAll', 'plusScopePick', 'plusPrjPick', 'plusPlanSync', 'plusResearchSync', 'plusStaffSync', 'plusChangesSync', 'plusConsultSync', 'rdShareState', 'plusPages', 'plusConsultMsg', 'rdShareSync']) assert.ok(plus.querySelector(`#${id}`), id);
    assert.equal(doc.getElementById('rdShareBox'), null, 'R&D 설정 안의 옛 카드는 없다');
    assert.ok(doc.getElementById('rdSetBox').querySelector('#rdShareGo'), 'R&D 설정에는 그리로 가는 한 줄');
  });
  t('일반 — 보이는 탭 · 내 이름 · 켜고 끄기 · 활동 로그 · 페이지 구조 캡처', () => {
    const g = doc.getElementById('setGeneral');
    for (const id of ['tabPicks', 'panelCapture', 'myName', 'teamsButton', 'qualityYearKeep', 'homeUncfm', 'docCirculate', 'logBox', 'capture']) assert.ok(g.querySelector(`#${id}`), id);
    const rows = [...g.children].filter((d) => d.matches('details.diag')).map((d) => d.querySelector('summary').textContent);
    assert.equal(rows.length, 2);
    assert.match(rows[0], /^활동 로그/);
    assert.match(rows[1], /^페이지 구조 캡처/);
  });
  t('LLM — 로컬 Claude CLI 와 API 키, 쓰는 모델. 접힌 .sub 칸은 없다', () => {
    const l = doc.getElementById('setLlm');
    for (const id of ['cliState', 'cliCheck', 'cliGuide', 'apiKey', 'apiKeyState', 'llmModel']) assert.ok(l.querySelector(`#${id}`), id);
    assert.equal(doc.getElementById('apiKeyState').textContent, 'CLI 가 없을 때만');
    assert.equal(doc.getElementById('llmModel').textContent, DEFAULT_MODEL);
    assert.equal(doc.querySelector('#settingsBox details.sub'), null);
  });
  t('연결 — Outlook(메일 탭이 그린 MCP 주소·내 메일 주소·연결 확인) · Teams · OneNote', () => {
    const c = doc.getElementById('setConn');
    for (const id of ['connOutlook', 'mtUrl', 'mtUserEmail', 'mtProbe', 'mtConnState', 'mtConnAuth', 'mtConnMsg', 'connTeamsCheck', 'connNoteCheck']) assert.ok(c.querySelector(`#${id}`), id);
    assert.equal(doc.querySelector('#mail #mtUrl'), null, '메일 탭의 메일 설정에 MCP 주소가 남아 있다');
    assert.ok(doc.querySelector('#mail #mtSettings #mtSentDays'), '메일 설정의 다른 칸은 메일 탭에 남는다');
    assert.ok(doc.querySelector('#mail #mtSettings .mt-conn-note'), '메일 설정에 어디로 갔는지 안내가 없다');
    assert.equal(doc.getElementById('mtUrl').value, 'http://localhost:5001/mcp');
    assert.equal(doc.getElementById('connTeamsUrl').textContent, 'http://localhost:5003/mcp');
    assert.equal(doc.getElementById('connNoteUrl').textContent, 'http://localhost:5005/mcp');
    assert.equal(doc.getElementById('connTeamsState').textContent, '확인 전');
  });
  t('연결 — 맨 위에 MCP 서버 카드(2026-12-25): 저장소·설치 폴더·배지와 확인·설치·업데이트·서버 시작 단추. 다리가 없으면(검사에는 다리가 없다) ‘확인’만 보인다', () => {
    const c = doc.getElementById('mcpServer');
    assert.equal(c.closest('#setConn').querySelector('.set-block'), c, '연결 갈래의 첫 카드');
    for (const id of ['mcpRepo', 'mcpDir', 'mcpState', 'mcpNote', 'mcpCheck', 'mcpInstall', 'mcpUpdate', 'mcpStart']) assert.ok(c.querySelector(`#${id}`), id);
    for (const id of ['mcpCheck', 'mcpInstall', 'mcpUpdate', 'mcpStart']) assert.ok(wired.get(id)?.has('click'), `${id} click`);
    assert.deepEqual(['mcpCheck', 'mcpInstall', 'mcpUpdate', 'mcpStart'].map((id) => doc.getElementById(id).hidden), [false, true, true, true]);
    assert.match(doc.getElementById('mcpState').textContent, /^(확인 전|브릿지 없음)$/, '연결 갈래를 열어 물었으면 브릿지 없음');
  });
  t('CLI 다시 확인 버튼', () => assert.ok(wired.get('cliCheck')?.has('click')));
  t('API 키 입력', () => assert.ok(wired.get('apiKey')?.has('change') || wired.get('apiKey')?.has('input')));
  t('회의실 탭 클릭', () => assert.ok(wired.get('tabRoom')?.has('click')));
  t('차량 탭 클릭', () => assert.ok(wired.get('tabCar')?.has('click')));
  t('내 예약 탭 클릭', () => assert.ok(wired.get('tabMine')?.has('click')));
  t('메일 탭 클릭', () => assert.ok(wired.get('tabMail')?.has('click')));
  t('내 예약 목록 클릭', () => assert.ok(wired.get('mineList')?.has('click')));
  t('기간 선택', () => assert.ok(wired.get('spanDays')?.has('change')));
  t('내 이름 입력', () => assert.ok(wired.get('myName')?.has('change')));
  t('새로고침 클릭', () => assert.ok(wired.get('refresh')?.has('click')));
  t('이전/다음 날', () => {
    assert.ok(wired.get('prevDay')?.has('click'));
    assert.ok(wired.get('nextDay')?.has('click'));
  });
  t('오늘 버튼', () => assert.ok(wired.get('today')?.has('click')));
  t('현황 옆 페이지 열기 아이콘', () => assert.ok(wired.get('openPageInline')?.has('click')));
  t('예약/연장/취소/수정 버튼', () => {
    assert.ok(wired.get('submit')?.has('click'));
    assert.ok(wired.get('extend')?.has('click'));
    assert.ok(wired.get('cancelBooking')?.has('click'));
    assert.ok(wired.get('modify')?.has('click'), '수정 버튼에 리스너가 없다');
  });
  t('예약·취소·수정·말로 찾기는 행위 디스패처(actions/)로만 간다 — 입구에서 실행기로 바로 가는 우회 호출이 없다', () => {
    assert.ok(!/\brun\.reserve\(|\brun\.cancel\(|modifyReservation\(|findSlots\(/.test(js), 'sidepanel.js 에 실행기 직접 호출이 남아 있다');
    assert.ok(/createDispatcher\(\{ log:/.test(js) && /registerBooking\(actions\)/.test(js), '디스패처가 없다');
  });
}

console.log('홈의 내 예약 카드에서 누른 날짜로 연다');
// 패널은 부탁이 없으면 오늘을 연다. 부탁 날짜가 오늘과 겹치면 따랐는지 무시했는지 가릴 수 없어 한 주 뒤로 잡는다.
const JUMP_DATE = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
{
  const { window, store } = await boot({ mode: 'mine', homeJump: { date: JUMP_DATE, mode: 'car', at: Date.now() } });
  const doc = window.document;
  t('부탁받은 날짜가 잡힌다', () => assert.equal(doc.getElementById('date').value, JUMP_DATE));
  t('저장된 모드 대신 차량 탭으로 열린다', () =>
    assert.ok(doc.getElementById('tabCar').classList.contains('active')));
  t('부탁은 읽고 지운다', () => assert.equal(store.homeJump, undefined));
}
{
  const { window, store } = await boot({ mode: 'room', homeJump: { date: JUMP_DATE, mode: 'car', at: Date.now() - 10 * 60_000 } });
  const doc = window.document;
  t('묵은 부탁은 무시한다', () => assert.notEqual(doc.getElementById('date').value, JUMP_DATE));
  t('묵은 부탁도 지운다', () => assert.equal(store.homeJump, undefined));
  t('회의실 탭 그대로', () => assert.ok(doc.getElementById('tabRoom').classList.contains('active')));
}
{
  // 홈 카드의 근태 건(출장·외근·휴가)을 누른 것이다. 날짜를 옮기지 않고 근태 탭으로 간다.
  const { window, store } = await boot({ mode: 'room', homeJump: { date: JUMP_DATE, mode: 'attend', at: Date.now() } });
  const doc = window.document;
  t('근태 건의 부탁이면 근태 탭으로 열린다', () => {
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
    assert.ok(!doc.getElementById('attend').classList.contains('hidden'));
  });
  t('근태 건의 부탁은 회의실 날짜를 옮기지 않는다', () => assert.notEqual(doc.getElementById('date').value, JUMP_DATE));
  t('근태 건의 부탁도 읽고 지운다', () => assert.equal(store.homeJump, undefined));
}

console.log('패널 머리의 홈 카드 단추(누를 때마다 켜고 끔)');
{
  const { wired, window, store } = await boot({ mode: 'room' });
  const doc = window.document;
  const box = doc.getElementById('homeCard');
  t('머리(새로고침 옆)에 있는 단추다 — 스위치가 아니다', () => {
    assert.ok(box, '단추가 없다');
    assert.equal(box.tagName, 'BUTTON');
    assert.ok(box.closest('header.app-header'));
  });
  t('설정이 없으면 켜진(눌린) 채로 뜬다', () => assert.equal(box.getAttribute('aria-pressed'), 'true'));
  t('click 리스너', () => assert.ok(wired.get('homeCard')?.has('click')));
  t('무엇을 켜고 끄는지 적혀 있다', () => assert.match(box.getAttribute('aria-label'), /홈에 WORKSPACE/));

  box.click();
  await new Promise((r) => setTimeout(r, 40));
  t('누르면 꺼지고 저장된다', () => {
    assert.equal(box.getAttribute('aria-pressed'), 'false');
    assert.equal(store.homeCard, false);
  });
  t('끈 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /끔/.test(e.text))));

  box.click();
  await new Promise((r) => setTimeout(r, 40));
  t('다시 누르면 켜지고 저장된다', () => {
    assert.equal(box.getAttribute('aria-pressed'), 'true');
    assert.equal(store.homeCard, true);
  });
}
{
  const { window } = await boot({ mode: 'room', homeCard: false });
  t('꺼 둔 설정이면 꺼진 채로 뜬다', () =>
    assert.equal(window.document.getElementById('homeCard').getAttribute('aria-pressed'), 'false'));
}

console.log('패널 머리의 가이드와 질문하기 — 켜면 지금 탭의 안내가 패널 위에 뜬다');
{
  const { window, store } = await boot({ mode: 'room' });
  const doc = window.document;
  Object.defineProperty(doc, 'hidden', { configurable: true, get: () => false });   // jsdom 은 늘 숨은 창이다 — 숨은 창에는 그리지 않는다
  const box = doc.getElementById('guideToggle');
  const ask = doc.getElementById('guideAsk');
  const said = () => doc.querySelector('#guideLayer:not([hidden]) .gd-where')?.textContent || '';
  t('머리에 있는 단추 둘이고, 꺼진 채로 뜬다', () => {
    assert.ok(box.closest('header.app-header') && ask.closest('header.app-header'));
    assert.equal(box.getAttribute('aria-pressed'), 'false');
    assert.equal(doc.getElementById('guideLayer'), null);
  });
  box.click();
  await new Promise((r) => setTimeout(r, 40));
  t('누르면 켜지고 저장되며 이 탭의 안내가 뜬다', () => {
    assert.equal(box.getAttribute('aria-pressed'), 'true');
    assert.equal(store.guideOn, true);
    assert.ok(said());
  });
  const room = said();
  doc.getElementById('tabGongmun').click();
  await new Promise((r) => setTimeout(r, 700));
  t('탭을 옮기면 그 탭의 안내로 바뀐다', () => assert.ok(said() && said() !== room, said()));
  box.click();
  await new Promise((r) => setTimeout(r, 40));
  t('다시 누르면 꺼지고 저장된다', () => {
    assert.equal(box.getAttribute('aria-pressed'), 'false');
    assert.equal(store.guideOn, false);
    assert.equal(doc.getElementById('guideLayer'), null);
  });
  ask.click();
  t('질문하기는 가이드를 켜지 않고 질문 창만 띄운다', () => {
    assert.equal(doc.getElementById('guideAskBox').hidden, false);
    assert.equal(box.getAttribute('aria-pressed'), 'false');
  });
}
{
  const { window } = await boot({ mode: 'room', guideOn: true });
  t('켜 둔 채 닫았으면 켜진 채로 뜬다', () =>
    assert.equal(window.document.getElementById('guideToggle').getAttribute('aria-pressed'), 'true'));
}

console.log('설정 화면 — 톱니로 열면 설정만 보이고, 갈래(일반·LLM·연결·Plus)를 고르면 기억한다');
{
  const { window, store, calls } = await boot({ mode: 'car' });
  const doc = window.document;
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const app = doc.querySelector('.app');
  const gear = doc.getElementById('settingsShortcut');
  const box = doc.getElementById('settingsBox');
  const pane = (id) => doc.getElementById(id);
  gear.click();
  await settle();
  t('열면 설정 칸이 서고 .app 에 settings-open 이 붙어(CSS 가 탭 줄·탭 내용을 숨긴다) 제목이 설정이 된다', () => {
    assert.ok(!box.hidden);
    assert.ok(app.classList.contains('settings-open'));
    assert.equal(gear.getAttribute('aria-expanded'), 'true');
    assert.equal(gear.title, '설정 닫기');
    assert.equal(doc.getElementById('appTitle').textContent, '설정');
    assert.equal(store.mode, 'car', '탭은 그대로다');
  });
  t('처음에는 일반 갈래', () => {
    assert.equal(pane('setTabGeneral').getAttribute('aria-selected'), 'true');
    assert.ok(!pane('setGeneral').hidden && pane('setLlm').hidden && pane('setConn').hidden);
  });
  pane('setTabLlm').click();
  await settle();
  t('LLM 을 누르면 그 갈래만 보이고 저장된다', () => {
    assert.ok(pane('setGeneral').hidden && !pane('setLlm').hidden && pane('setConn').hidden);
    assert.equal(pane('setTabLlm').getAttribute('aria-selected'), 'true');
    assert.ok(pane('setTabLlm').classList.contains('active'));
    assert.equal(pane('setTabGeneral').getAttribute('aria-selected'), 'false');
    assert.equal(store.settingsPane, 'llm');
  });
  pane('setTabConn').click();
  await settle();
  t('연결 갈래', () => {
    assert.ok(!pane('setConn').hidden && pane('setLlm').hidden);
    assert.equal(store.settingsPane, 'conn');
  });
  const before = calls.urls.length;
  pane('connTeamsCheck').click();
  await settle();
  t('Teams 연결 확인 — 이 PC 의 :5003 을 두드리고, 닿지 않으면 배지에 적고 기록에 남긴다', () => {
    assert.ok(calls.urls.slice(before).includes('http://localhost:5003/mcp'), calls.urls.slice(before).join(', '));
    assert.equal(pane('connTeamsState').textContent, '닿지 않음');
    assert.ok(pane('connTeamsState').classList.contains('off'));
    assert.match(pane('connTeamsState').title, /offline/);
    assert.ok(!pane('connTeamsCheck').disabled);
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && !e.ok && /Teams MCP 연결 확인/.test(e.text)));
  });
  pane('connNoteCheck').click();
  await settle();
  t('OneNote 연결 확인도 같다(:5005)', () => {
    assert.ok(calls.urls.includes('http://localhost:5005/mcp'));
    assert.equal(pane('connNoteState').textContent, '닿지 않음');
  });
  pane('setTabPlus').click();
  await settle();
  t('Plus 갈래 — R&D 탭을 열지 않았어도 공유 형편을 읽어 그린다(rERP 확장이 없으면 이 확장의 설정, 기본은 꺼짐)', () => {
    assert.ok(!pane('setPlus').hidden && pane('setConn').hidden);
    assert.equal(store.settingsPane, 'plus');
    assert.equal(pane('rdShareState').textContent, '꺼짐');
    assert.ok(!pane('rdShareOn').checked && pane('rdShareSync').disabled);
    assert.equal(pane('plusFollow').textContent, 'rERP 확장 없음 — 이 확장의 설정');
    assert.ok(pane('plusFollowReset').hidden);
    assert.ok(pane('plusScopeAll').checked && pane('plusPrjPick').hidden, '공유할 과제는 전체가 기본');
  });
  pane('setTabConn').click();
  await settle();
  gear.click();
  await settle();
  t('톱니를 다시 누르면 닫히고 보던 탭(차량)의 제목이 돌아온다', () => {
    assert.ok(box.hidden);
    assert.ok(!app.classList.contains('settings-open'));
    assert.equal(gear.getAttribute('aria-expanded'), 'false');
    assert.equal(gear.title, '설정 열기');
    assert.equal(doc.getElementById('appTitle').textContent, '차량 이용');
  });
  gear.click();
  await settle();
  t('다시 열면 마지막에 본 갈래(연결)로 선다', () => assert.ok(!box.hidden && !pane('setConn').hidden && pane('setGeneral').hidden));
  pane('settingsClose').click();
  await settle();
  t('닫기 단추로도 닫힌다', () => assert.ok(box.hidden && !app.classList.contains('settings-open')));
  gear.click();
  await settle();
  box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
  t('Esc 로도 닫힌다', () => assert.ok(box.hidden));
  gear.click();
  await settle();
  doc.getElementById('tabRoom').click();
  await settle();
  t('설정이 열린 채로 탭이 불리면(홈 카드에서 온 건처럼) 설정은 닫히고 그 탭이 선다', () => {
    assert.ok(box.hidden && !app.classList.contains('settings-open'));
    assert.equal(doc.getElementById('appTitle').textContent, '회의실 예약');
    assert.equal(store.mode, 'room');
  });
}
{
  const { window } = await boot({ mode: 'room', settingsPane: 'llm' });
  const doc = window.document;
  doc.getElementById('settingsShortcut').click();
  await new Promise((r) => setTimeout(r, 40));
  t('저장된 갈래(LLM)로 연다', () => assert.ok(!doc.getElementById('setLlm').hidden && doc.getElementById('setGeneral').hidden));
}
{
  const { window } = await boot({ mode: 'room', settingsPane: 'bogus' });
  const doc = window.document;
  doc.getElementById('settingsShortcut').click();
  await new Promise((r) => setTimeout(r, 40));
  t('모르는 갈래 값이면 일반', () => assert.ok(!doc.getElementById('setGeneral').hidden));
}

console.log('설정 화면 안에서 보이는 탭을 끄면 설정은 열린 채 뒤의 탭만 옮긴다 · 초점 · Esc · 화살표 키');
{
  const { window, store } = await boot({ mode: 'room', tabsOff: ['attend', 'gongmun', 'rnd', 'mail', 'mine'] });
  const doc = window.document;
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const box = doc.getElementById('settingsBox');
  const pick = (mode) => doc.querySelector(`#tabPicks input[data-tab="${mode}"]`);
  const toggle = (mode, on) => { pick(mode).checked = on; pick(mode).dispatchEvent(new window.Event('change', { bubbles: true })); };
  doc.getElementById('settingsShortcut').click();
  await settle();
  t('열면 갈래 탭에 초점이 가서 Esc 가 바로 듣는다', () => assert.equal(doc.activeElement, doc.getElementById('setTabGeneral')));
  toggle('room', false);
  await settle();
  t('보던 탭(회의실)을 끄면 설정은 열린 채 뒤의 탭이 차량으로 옮겨 가고 제목은 설정 그대로', () => {
    assert.ok(!box.hidden && doc.querySelector('.app').classList.contains('settings-open'));
    assert.equal(doc.getElementById('appTitle').textContent, '설정');
    assert.equal(store.mode, 'car');
    assert.equal(doc.getElementById('setNote').textContent, '');
  });
  toggle('car', false);
  await settle();
  t('마지막 하나를 끄면 되돌리고 체크 줄 아래에 까닭을 적는다(상태 줄은 숨어 있다)', () => {
    assert.ok(pick('car').checked);
    assert.equal(doc.getElementById('setNote').textContent, '탭은 적어도 하나 남겨야 합니다.');
    assert.ok(doc.getElementById('setNote').classList.contains('error'));
    assert.ok(!box.hidden);
  });
  toggle('room', true);
  await settle();
  t('다시 켜면 까닭은 지워진다', () => assert.equal(doc.getElementById('setNote').textContent, ''));
  doc.getElementById('settingsClose').click();
  await settle();
  t('닫으면 옮겨 간 탭(차량)의 제목', () => assert.equal(doc.getElementById('appTitle').textContent, '차량 이용'));

  doc.getElementById('settingsShortcut').click();
  await settle();
  doc.getElementById('setTabLlm').click();
  await settle();
  const key = doc.getElementById('apiKey');
  key.focus();
  key.value = 'sk-ant-half';
  key.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
  t('글 칸 안의 Esc 는 고치던 값을 되돌리고 칸을 나갈 뿐 닫지 않는다', () => {
    assert.ok(!box.hidden);
    assert.equal(key.value, '');
    assert.equal(doc.activeElement, doc.getElementById('setTabLlm'));
    assert.equal(store.apiKey, undefined);
  });
  doc.getElementById('setTabLlm').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await settle();
  t('→ 키로 다음 갈래(연결)', () => assert.ok(!doc.getElementById('setConn').hidden && store.settingsPane === 'conn'));
  doc.getElementById('setTabConn').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await settle();
  t('→ 키로 다음 갈래(Plus)', () => assert.ok(!doc.getElementById('setPlus').hidden && store.settingsPane === 'plus'));
  doc.getElementById('setTabPlus').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  await settle();
  t('끝에서 → 는 처음(일반)으로, 고른 갈래만 Tab 차례에 든다', () => {
    assert.ok(!doc.getElementById('setGeneral').hidden);
    assert.deepEqual([...doc.querySelectorAll('#settingsTabs [data-pane]')].map((b) => b.tabIndex), [0, -1, -1, -1]);
  });
  doc.getElementById('setTabGeneral').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await settle();
  t('갈래 탭에서 Esc 는 닫는다', () => assert.ok(box.hidden));
}

console.log('설정(일반)의 Teams 버튼 체크박스');
{
  const { wired, window, store } = await boot({ mode: 'room' });
  const doc = window.document;
  const box = doc.getElementById('teamsButton');
  t('설정의 일반 갈래 안에 있다', () => {
    assert.ok(box, '체크박스가 없다');
    assert.equal(box.type, 'checkbox');
    assert.ok(box.closest('#setGeneral'), '설정의 일반 갈래 안이 아니다');
  });
  t('설정이 없으면 켜진 채로 뜬다', () => assert.equal(box.checked, true));
  t('change 리스너', () => assert.ok(wired.get('teamsButton')?.has('change')));
  t('무엇을 켜고 끄는지 적혀 있다', () => assert.match(box.closest('label').textContent, /Teams/));

  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('끄면 저장된다', () => assert.equal(store.teamsButton, false));
  t('끈 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /Teams.*끔/.test(e.text))));

  box.checked = true;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('다시 켜면 저장된다', () => assert.equal(store.teamsButton, true));
}
{
  const { window } = await boot({ mode: 'room', teamsButton: false });
  t('꺼 둔 설정이면 꺼진 채로 뜬다', () =>
    assert.equal(window.document.getElementById('teamsButton').checked, false));
}

console.log('Help Chat 줄의 패널 캡처 단추와 설정(일반)의 스위치 — src/panelcap.js');
{
  const { wired, window, store, calls } = await boot({ mode: 'room' });
  const doc = window.document;
  const btn = doc.getElementById('panelCap');
  const box = doc.getElementById('panelCapture');
  t('Help Chat 줄의 입력칸 왼쪽에 있고(머리에는 없다), 처음엔 보이며 눌리지 않은 모양', () => {
    assert.ok(btn.closest('#helpForm'), 'Help Chat 줄이 아니다');
    const between = [btn.nextElementSibling, btn.nextElementSibling?.nextElementSibling, btn.nextElementSibling?.nextElementSibling?.nextElementSibling].map((x) => x?.id);
    assert.deepEqual(between, ['helpPics', 'helpCap', 'helpText'], '사이에는 붙여 넣은 그림(그림 N, 2026-10-27)·붙인 캡처(캡처 N, 2026-10-26)만');
    assert.equal(doc.querySelector('.head-tools .panel-cap'), null);
    assert.equal(btn.hidden, false);
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    assert.ok(wired.get('panelCap')?.has('click'));
  });
  t('스위치는 설정의 일반 갈래 · 화면 구성 안, 기본 켬, change 리스너', () => {
    assert.equal(box.type, 'checkbox');
    assert.equal(box.getAttribute('role'), 'switch');
    assert.ok(box.closest('#setGeneral'));
    assert.ok(box.closest('section')?.querySelector('#tabPicks'), '화면 구성 구역이 아니다');
    assert.equal(box.checked, true);
    assert.ok(wired.get('panelCapture')?.has('change'));
    assert.match(box.closest('label').textContent, /패널 캡처/);
  });
  btn.click();
  t('누르면 고르기 막이 body 끝에 붙고 단추는 눌린 모양', () => {
    assert.ok(doc.body.lastElementChild?.classList.contains('pcap'));
    assert.equal(btn.getAttribute('aria-pressed'), 'true');
  });
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  t('Esc 로 막이 걷히면 단추도 돌아온다', () => {
    assert.equal(doc.querySelector('.pcap'), null);
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
  });
  btn.click();
  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('끄면 저장되고 단추가 숨으며 씌워 둔 막도 걷힌다 · 활동 기록', () => {
    assert.equal(store.panelCapture, false);
    assert.equal(btn.hidden, true);
    assert.equal(doc.querySelector('.pcap'), null);
    assert.equal(btn.getAttribute('aria-pressed'), 'false');
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /패널 캡처.*끔/.test(e.text)));
  });
  box.checked = true;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('다시 켜면 저장되고 단추가 돌아온다', () => {
    assert.equal(store.panelCapture, true);
    assert.equal(btn.hidden, false);
  });
  for (const fn of calls.storageListeners) fn({ panelCapture: { newValue: false } }, 'local');
  t('다른 창의 패널에서 끄면 이 창의 스위치·단추도 따라간다', () => {
    assert.equal(box.checked, false);
    assert.equal(btn.hidden, true);
  });
}
{
  const { window } = await boot({ mode: 'room', panelCapture: false });
  t('꺼 둔 설정이면 스위치는 꺼진 채, 단추는 숨은 채로 뜬다', () => {
    assert.equal(window.document.getElementById('panelCapture').checked, false);
    assert.equal(window.document.getElementById('panelCap').hidden, true);
  });
}

console.log('머리의 Teams (나) 단추와 설정(일반)의 스위치 (2026-11-05)');
{
  const { wired, window, store, calls } = await boot({ mode: 'room' });
  const doc = window.document;
  const btn = doc.getElementById('teamsNotes');
  const box = doc.getElementById('teamsNotesOn');
  t('머리 단추 줄 맨 앞에 보이고, 스위치는 일반 갈래 · 기본 켬', () => {
    assert.equal(doc.querySelector('.head-tools').firstElementChild, btn);
    assert.equal(btn.hidden, false);
    assert.ok(box.closest('#setGeneral'));
    assert.equal(box.checked, true);
    assert.ok(wired.get('teamsNotes')?.has('click'));
    assert.ok(wired.get('teamsNotesOn')?.has('change'));
  });
  window.chrome.tabs.query = async () => [{ id: 7, index: 2 }];
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  t('누르면 지금 탭 바로 옆에 Teams 웹의 나와의 채팅(48:notes)을 연다', () => {
    assert.deepEqual(calls.tabs.at(-1), { url: 'https://teams.cloud.microsoft/#/l/chat/48:notes/conversations', index: 3, openerTabId: 7 });
  });
  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 20));
  t('끄면 저장되고 단추가 숨는다 · 활동 기록', () => {
    assert.equal(store.teamsNotes, false);
    assert.equal(btn.hidden, true);
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /Teams \(나\).*끔/.test(e.text)));
  });
  for (const fn of calls.storageListeners) fn({ teamsNotes: { newValue: true } }, 'local');
  t('다른 창의 패널에서 켜면 이 창도 따라간다', () => {
    assert.equal(box.checked, true);
    assert.equal(btn.hidden, false);
  });
}
{
  const { window } = await boot({ mode: 'room', teamsNotes: false });
  t('꺼 둔 설정이면 스위치는 꺼진 채, 단추는 숨은 채로 뜬다', () => {
    assert.equal(window.document.getElementById('teamsNotesOn').checked, false);
    assert.equal(window.document.getElementById('teamsNotes').hidden, true);
  });
}

console.log('탭에서 보기 (2026-12-24)');
{
  const { window, calls } = await boot({ mode: 'gongmun' });
  const btn = window.document.getElementById('openInTab');
  const page = 'chrome-extension://test/sidepanel.html?view=tab';
  window.chrome.tabs.query = async (q) => (q.active ? [{ id: 7, index: 2 }] : []);
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  t('누르면 보던 갈래로 지금 탭 옆에 연다', () => {
    assert.equal(btn.hidden, false);
    assert.deepEqual(calls.tabs.at(-1), { url: `${page}#gongmun`, index: 3 });
  });
  const made = calls.tabs.length;
  window.chrome.tabs.query = async () => [{ id: 9, url: page, windowId: 1 }];
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  t('이미 열려 있으면 새로 열지 않고 그 탭을 앞에 둔다', () => {
    assert.equal(calls.tabs.length, made);
    assert.deepEqual(calls.tabUpdates.at(-1), [9, { active: true, url: `${page}#gongmun` }]);
  });
}
{
  const { window } = await boot({ mode: 'room' }, { search: '?view=tab#gongmun' });
  const doc = window.document;
  t('탭으로 연 화면은 # 의 갈래로 서고 단추는 숨는다', () => {
    assert.equal(doc.getElementById('openInTab').hidden, true);
    assert.equal(doc.getElementById('tabGongmun').getAttribute('aria-selected'), 'true');
    assert.equal(window.location.hash, '');
  });
  window.location.hash = '#rnd';
  await new Promise((r) => setTimeout(r, 40));
  t('열린 탭을 다른 갈래로 다시 부르면 다시 읽지 않고 옮긴다', () => {
    assert.equal(doc.getElementById('tabRnd').getAttribute('aria-selected'), 'true');
    assert.equal(window.location.hash, '');
  });
}

console.log('설정(일반)의 Quality 연도 유지 체크박스');
{
  const { wired, window, store } = await boot({ mode: 'room' });
  const doc = window.document;
  const box = doc.getElementById('qualityYearKeep');
  t('설정의 일반 갈래 안에 있다', () => {
    assert.ok(box, '체크박스가 없다');
    assert.equal(box.type, 'checkbox');
    assert.ok(box.closest('#setGeneral'), '설정의 일반 갈래 안이 아니다');
  });
  t('설정이 없으면 켜진 채로 뜬다', () => assert.equal(box.checked, true));
  t('change 리스너', () => assert.ok(wired.get('qualityYearKeep')?.has('change')));
  t('무엇을 켜고 끄는지 적혀 있다', () => assert.match(box.closest('label').textContent, /연도 유지/));

  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('끄면 저장된다', () => assert.equal(store.qualityYearKeep, false));
  t('끈 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /연도 유지.*끔/.test(e.text))));

  box.checked = true;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('다시 켜면 저장된다', () => assert.equal(store.qualityYearKeep, true));
}
{
  const { window } = await boot({ mode: 'room', qualityYearKeep: false });
  t('꺼 둔 설정이면 꺼진 채로 뜬다', () =>
    assert.equal(window.document.getElementById('qualityYearKeep').checked, false));
}

console.log('설정(일반)의 접수 미확인 공문 카드 체크박스');
{
  const { wired, window, store } = await boot({ mode: 'room' });
  const doc = window.document;
  const box = doc.getElementById('homeUncfm');
  t('설정의 일반 갈래 안에 있다', () => {
    assert.ok(box, '체크박스가 없다');
    assert.equal(box.type, 'checkbox');
    assert.ok(box.closest('#setGeneral'), '설정의 일반 갈래 안이 아니다');
  });
  t('설정이 없으면 꺼진 채로 뜬다', () => assert.equal(box.checked, false));
  t('change 리스너', () => assert.ok(wired.get('homeUncfm')?.has('change')));
  t('무엇을 켜고 끄는지 적혀 있다', () => assert.match(box.closest('label').textContent, /접수 미확인 공문/));

  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('끄면 저장된다', () => assert.equal(store.homeUncfm, false));
  t('끈 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /접수 미확인.*끔/.test(e.text))));

  box.checked = true;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('다시 켜면 저장된다', () => assert.equal(store.homeUncfm, true));
}
{
  const { window } = await boot({ mode: 'room', homeUncfm: false });
  t('꺼 둔 설정이면 꺼진 채로 뜬다', () =>
    assert.equal(window.document.getElementById('homeUncfm').checked, false));
}

console.log('설정(일반)의 보이는 탭');
{
  const { wired, window, store, calls } = await boot({ mode: 'room' });
  const doc = window.document;
  const group = doc.getElementById('tabPicks');
  const boxes = [...group.querySelectorAll('input[data-tab]')];
  const tabOf = { attend: 'tabAttend', gongmun: 'tabGongmun', rnd: 'tabRnd', mail: 'tabMail', room: 'tabRoom', car: 'tabCar', mine: 'tabMine' };
  const hiddenNow = () => Object.entries(tabOf).filter(([, id]) => doc.getElementById(id).hidden).map(([m]) => m);
  const pick = (mode, on) => {
    const b = boxes.find((x) => x.dataset.tab === mode);
    b.checked = on;
    b.dispatchEvent(new window.Event('change', { bubbles: true }));
    return new Promise((r) => setTimeout(r, 40));
  };
  t('설정의 일반 갈래 안에 있다', () => {
    assert.ok(group, '보이는 탭 묶음이 없다');
    assert.ok(group.closest('#setGeneral'), '설정의 일반 갈래 안이 아니다');
  });
  t('탭 줄 차례대로 일곱 개', () => assert.deepEqual(boxes.map((b) => b.dataset.tab), ['attend', 'gongmun', 'rnd', 'mail', 'room', 'car', 'mine']));
  t('설정이 없으면 전부 켜져 있고 탭도 다 보인다', () => {
    assert.ok(boxes.every((b) => b.checked));
    assert.deepEqual(hiddenNow(), []);
  });
  t('change 리스너', () => assert.ok(wired.get('tabPicks')?.has('change')));

  await pick('mail', false);
  t('끄면 숨긴 탭만 저장되고 그 탭이 탭 줄에서 사라진다', () => {
    assert.deepEqual(store.tabsOff, ['mail']);
    assert.deepEqual(hiddenNow(), ['mail']);
  });
  t('끈 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /메일 탭 끔/.test(e.text))));
  await pick('room', false);
  t('보고 있던 탭을 끄면 보이는 첫 탭으로 옮긴다', () => {
    assert.deepEqual(store.tabsOff, ['mail', 'room']);
    assert.equal(store.mode, 'attend');
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
    assert.deepEqual(hiddenNow(), ['mail', 'room']);
  });
  await pick('gongmun', false);
  await pick('rnd', false);
  await pick('car', false);
  await pick('mine', false);
  t('여섯 개까지는 끌 수 있다', () => assert.deepEqual(store.tabsOff, ['gongmun', 'rnd', 'mail', 'room', 'car', 'mine']));
  await pick('attend', false);
  t('마지막 하나는 끌 수 없다 — 체크박스가 돌아오고 저장도 그대로', () => {
    assert.equal(boxes.find((b) => b.dataset.tab === 'attend').checked, true);
    assert.deepEqual(store.tabsOff, ['gongmun', 'rnd', 'mail', 'room', 'car', 'mine']);
    assert.deepEqual(hiddenNow(), ['gongmun', 'rnd', 'mail', 'room', 'car', 'mine']);
    assert.match(doc.getElementById('setNote').textContent, /적어도 하나/);   // 상태 줄은 설정 화면 뒤에 숨어 있어 체크 줄 아래에 적는다
  });
  await pick('mail', true);
  t('다시 켜면 저장에서 빠지고 탭이 돌아온다', () => {
    assert.deepEqual(store.tabsOff, ['gongmun', 'rnd', 'room', 'car', 'mine']);
    assert.ok(!doc.getElementById('tabMail').hidden);
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /메일 탭 켬/.test(e.text)));
  });
  // 다른 창의 패널에서 바꿨다 — 저장소 변화로 온다. 보고 있는 근태 탭은 그대로.
  for (const fn of calls.storageListeners) fn({ tabsOff: { newValue: ['car', 'bogus'] } }, 'local');
  t('다른 창에서 바꾼 것을 탭 줄·체크박스가 따라간다', () => {
    assert.deepEqual(hiddenNow(), ['car']);
    assert.deepEqual(boxes.filter((b) => !b.checked).map((b) => b.dataset.tab), ['car']);
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
  });
  // 보고 있는 탭을 다른 창에서 껐다 — 떠날 때까지는 탭 줄에 남는다.
  for (const fn of calls.storageListeners) fn({ tabsOff: { newValue: ['attend'] } }, 'local');
  t('보고 있는 탭은 다른 창에서 꺼도 떠날 때까지 남는다', () => {
    assert.deepEqual(hiddenNow(), []);
    assert.equal(boxes.find((b) => b.dataset.tab === 'attend').checked, false);
  });
  doc.getElementById('tabRoom').click();
  await new Promise((r) => setTimeout(r, 40));
  t('다른 탭으로 옮기면 꺼 둔 탭이 사라진다', () => {
    assert.equal(store.mode, 'room');
    assert.deepEqual(hiddenNow(), ['attend']);
  });
}
{
  const { window, store } = await boot({ mode: 'mail', tabsOff: ['mail', 'mine'] });
  const doc = window.document;
  t('저장된 모드의 탭을 꺼 두었으면 보이는 첫 탭으로 열린다', () => {
    assert.equal(store.mode, 'attend');
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
    assert.ok(doc.getElementById('tabMail').hidden);
    assert.ok(doc.getElementById('tabMine').hidden);
    assert.ok(doc.getElementById('mail').classList.contains('hidden'), '메일 화면은 숨어 있다');
    assert.deepEqual([...doc.querySelectorAll('#tabPicks input[data-tab]')].filter((b) => !b.checked).map((b) => b.dataset.tab), ['mail', 'mine']);
  });
}
{
  const { window, store } = await boot({ mode: 'car', tabsOff: ['attend', 'gongmun'] });
  const doc = window.document;
  t('저장된 모드의 탭이 보이면 그대로 열린다', () => {
    assert.equal(store.mode, 'car');
    assert.ok(doc.getElementById('tabCar').classList.contains('active'));
    assert.ok(doc.getElementById('tabAttend').hidden);
    assert.ok(doc.getElementById('tabGongmun').hidden);
    assert.ok(!doc.getElementById('tabRoom').hidden);
  });
}
{
  const { window, store } = await boot({ mode: 'room', tabsOff: ['room'] });
  const doc = window.document;
  t('회의실을 꺼 두고 저장된 모드가 회의실이면 근태(보이는 첫 탭)로 열린다', () => {
    assert.equal(store.mode, 'attend');
    assert.ok(doc.getElementById('tabRoom').hidden);
    assert.ok(!doc.getElementById('attend').classList.contains('hidden'));
  });
}
{
  // 꺼 둔 차량 탭으로 홈 카드가 보냈다 — 그 건을 눌렀으니 보여 주되, 떠나면 다시 숨는다.
  const jumpDate = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const { window, store } = await boot({ mode: 'room', tabsOff: ['car'], homeJump: { date: jumpDate, mode: 'car', at: Date.now() } });
  const doc = window.document;
  t('꺼 둔 탭도 홈 카드에서 그 건을 누르면 그때만 나타난다', () => {
    assert.equal(store.mode, 'car');
    assert.ok(!doc.getElementById('tabCar').hidden);
    assert.ok(doc.getElementById('tabCar').classList.contains('active'));
    assert.equal(doc.querySelector('#tabPicks input[data-tab="car"]').checked, false, '설정은 그대로 꺼져 있다');
    assert.deepEqual(store.tabsOff, ['car']);
  });
  doc.getElementById('tabRoom').click();
  await new Promise((r) => setTimeout(r, 40));
  t('다른 탭으로 옮기면 다시 숨는다', () => {
    assert.equal(store.mode, 'room');
    assert.ok(doc.getElementById('tabCar').hidden);
  });
}

console.log('설정(일반)의 미회람 문서 자동 열람 체크박스');
{
  const { wired, window, store } = await boot({ mode: 'room' });
  const doc = window.document;
  const box = doc.getElementById('docCirculate');
  const line = doc.getElementById('docCirculateState');
  t('설정의 일반 갈래 안에 있다', () => {
    assert.ok(box, '체크박스가 없다');
    assert.equal(box.type, 'checkbox');
    assert.ok(box.closest('#setGeneral'), '설정의 일반 갈래 안이 아니다');
  });
  // 읽음 처리는 되돌릴 수 없다. 켠 적이 없는 브라우저에서 켜진 채로 뜨면 안 된다.
  t('설정이 없으면 꺼진 채로 뜬다', () => assert.equal(box.checked, false));
  t('change 리스너', () => assert.ok(wired.get('docCirculate')?.has('change')));
  t('무엇을 켜고 끄는지 적혀 있다', () => assert.match(box.closest('label').textContent, /미회람 문서/));
  t('한 번도 돌지 않았으면 결과 줄은 감춘다', () => assert.equal(line.hidden, true));

  box.checked = true;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('켜면 저장된다', () => assert.equal(store.docCirculate, true));
  t('켠 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'setting' && /미회람.*켬/.test(e.text))));

  box.checked = false;
  box.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 40));
  t('끄면 저장된다', () => assert.equal(store.docCirculate, false));
}
{
  const at = new Date('2026-10-01T09:00:00').getTime();
  const { window } = await boot({
    mode: 'room', docCirculate: true,
    docCirculateState: { date: '2026-10-01', state: 'done', at, ok: true, text: '미회람 문서 5건을 모두 열어 회람 처리했습니다' },
  });
  const doc = window.document;
  t('켜 둔 설정이면 켜진 채로 뜬다', () => assert.equal(doc.getElementById('docCirculate').checked, true));
  t('홈에서 돈 마지막 결과를 언제 한 것인지와 함께 보여준다', () => {
    const line = doc.getElementById('docCirculateState');
    assert.equal(line.hidden, false);
    assert.equal(line.textContent, '2026-10-01 09:00:00 · 미회람 문서 5건을 모두 열어 회람 처리했습니다');
  });
}

console.log('설정(일반)의 행위 명세 — 갈래 → 종류 → YAML 원본(2026-10-16 사용자 지정: "근태 공문 이런 식으로 구분")');
{
  const YAML = 'id: gongmun.purchase\ntitle: 구매 품의\n';
  const { window, calls } = await boot({ mode: 'room' }, {
    fetchImpl: async (url) => {
      if (String(url) === 'chrome-extension://test/actions/spec/gongmun/purchase.yaml') return { ok: true, status: 200, text: async () => YAML };
      if (String(url).startsWith('chrome-extension://test/actions/spec/')) return { ok: false, status: 404, text: async () => '' };
      throw new Error('offline');
    },
  });
  const doc = window.document;
  const domains = doc.getElementById('specDomains');
  const kinds = doc.getElementById('specKinds');
  const file = doc.getElementById('specFile');
  const out = doc.getElementById('specOut');
  const chip = (box, text) => [...box.querySelectorAll('.spec-chip')].find((b) => b.firstChild.textContent === text);
  const settle = () => new Promise((r) => setTimeout(r, 20));
  t('일반 갈래 안에 갈래 단추가 탭 차례로 서고, 종류 줄·원본은 닫혀 있다', () => {
    assert.ok(domains.closest('#setGeneral'));
    assert.deepEqual([...domains.children].map((b) => b.firstChild.textContent),
      ['근태', '여비계산서', '공문', '게시판', '일일 업무', 'R&D', '메일', '회의실', '차량', 'KTX', '항공', '홈 카드', '회람']);
    assert.ok([...domains.children].every((b) => b.type === 'button' && b.getAttribute('aria-pressed') === 'false'));
    assert.ok(kinds.hidden && file.hidden);
  });
  chip(domains, '공문').click();
  t('갈래를 누르면 그 갈래의 종류가 공통부터 선다', () => {
    assert.equal(chip(domains, '공문').getAttribute('aria-pressed'), 'true');
    assert.equal(kinds.hidden, false);
    const keys = [...kinds.children].map((b) => b.dataset.key);
    assert.equal(keys[0], '_domain');
    assert.equal(kinds.children[0].textContent, '공통');
    assert.ok(keys.includes('purchase'), keys.join(','));
    assert.ok(!kinds.querySelector('[data-key="purchase"]').classList.contains('is-planned'));
    assert.ok(file.hidden, '종류를 고르기 전에는 원본을 열지 않는다');
  });
  kinds.querySelector('[data-key="purchase"]').click();
  await settle();
  t('종류를 누르면 확장 꾸러미의 그 YAML 을 읽어 경로와 함께 보인다 — 글자는 원본 그대로', () => {
    assert.ok(calls.urls.includes('chrome-extension://test/actions/spec/gongmun/purchase.yaml'), calls.urls.join('\n'));
    assert.equal(file.hidden, false);
    assert.equal(doc.getElementById('specPath').textContent, 'actions/spec/gongmun/purchase.yaml');
    assert.equal(out.textContent, YAML.trimEnd());
  });
  t('YAML 꼴로 칠한다 — 줄마다 블록(.yl, 들여쓰기 --ind), 키·값을 가른다(2026-10-16 "yaml 포맷 형태로 안보이네")', () => {
    const rows = [...out.querySelectorAll('.yl')];
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.style.getPropertyValue('--ind') === '0'));
    assert.deepEqual([...out.querySelectorAll('.y-key')].map((s) => s.textContent), ['id', 'title']);
    assert.deepEqual([...out.querySelectorAll('.y-val')].map((s) => s.textContent), ['gongmun.purchase', '구매 품의']);
  });
  kinds.querySelector('[data-key="_domain"]').click();
  await settle();
  t('읽지 못하면 원본 칸에 경로와 까닭을 적는다', () => {
    assert.equal(doc.getElementById('specPath').textContent, 'actions/spec/gongmun/_domain.yaml');
    assert.equal(out.textContent, '읽지 못했습니다 — actions/spec/gongmun/_domain.yaml (HTTP 404)');
  });
  const before = calls.urls.length;
  kinds.querySelector('[data-key="purchase"]').click();
  await settle();
  t('한 번 읽은 파일은 다시 읽지 않는다', () => {
    assert.equal(calls.urls.length, before);
    assert.equal(out.textContent, YAML.trimEnd());
  });
  kinds.querySelector('[data-key="purchase"]').click();
  t('고른 종류를 다시 누르면 원본을 닫는다', () => {
    assert.ok(file.hidden);
    assert.ok([...kinds.children].every((b) => b.getAttribute('aria-pressed') === 'false'));
  });
  chip(domains, '근태').click();
  t('다른 갈래를 누르면 종류 줄이 그 갈래 것으로 바뀐다', () => {
    assert.equal(chip(domains, '공문').getAttribute('aria-pressed'), 'false');
    assert.ok(kinds.querySelector('[data-key="trip"]') && !kinds.querySelector('[data-key="purchase"]'));
  });
  chip(domains, '근태').click();
  t('고른 갈래를 다시 누르면 종류 줄과 원본을 접는다', () => {
    assert.ok(kinds.hidden && file.hidden);
  });
  // 예정(planned)인 종류 — 어느 것이 예정인지는 명세가 바뀌며 달라지니 생성물에서 하나 고른다.
  const planned = Object.values(ACTIONS.actions).find((a) => a.status === 'planned');
  if (planned) {
    domains.querySelector(`[data-domain="${planned.domain}"]`).click();
    t(`예정(planned)인 종류는 점선·\`예정\` — ${planned.id}`, () => {
      const b = kinds.querySelector(`[data-key="${planned.kind}"]`);
      assert.ok(b.classList.contains('is-planned'));
      assert.match(b.textContent, /예정$/);
      assert.match(b.title, /^예정\(planned\)/);
    });
  }
}
{
  // 원본 칸의 높이 — 손잡이로 끌면 브라우저가 인라인 height 를 적고, ResizeObserver 가 알린다. jsdom 에는 없어 흉내 낸다.
  const seen = [];
  globalThis.ResizeObserver = class { constructor(fn) { this.fn = fn; seen.push(this); } observe(target) { this.target = target; } };
  try {
    const { window, store } = await boot({ mode: 'room', specHeight: 520 });
    const out = window.document.getElementById('specOut');
    t('기억해 둔 높이로 연다', () => assert.equal(out.style.height, '520px'));
    const ro = seen.find((o) => o.target === out);
    t('원본 칸의 크기를 지켜본다', () => assert.ok(ro, 'ResizeObserver 가 specOut 을 보지 않는다'));
    ro.fn([]);
    await new Promise((r) => setTimeout(r, 450));
    t('크기가 그대로면(접고 펴기) 저장하지 않는다', () => assert.equal(store.specHeight, 520));
    out.style.height = '333.4px';
    ro.fn([]);
    await new Promise((r) => setTimeout(r, 450));
    t('끌어 바꾼 높이를 저장한다', () => assert.equal(store.specHeight, 333));
  } finally {
    delete globalThis.ResizeObserver;
  }
}
{
  const { window } = await boot({ mode: 'room', specHeight: 40 });
  t('너무 작은 높이는 받지 않고 기본 높이(CSS)로 연다', () => assert.equal(window.document.getElementById('specOut').style.height, ''));
}

console.log('차량 모드로 시작 (조기 return 회귀 방지)');
{
  const { wired, window, calls } = await boot({ mode: 'car' });
  const doc = window.document;
  t('날짜 입력에 change', () => assert.ok(wired.get('date')?.has('change')));
  t('회의실 탭 클릭', () => assert.ok(wired.get('tabRoom')?.has('click')));
  t('차량 탭 클릭', () => assert.ok(wired.get('tabCar')?.has('click')));
  t('새로고침 클릭', () => assert.ok(wired.get('refresh')?.has('click')));
  t('시간 선택', () => assert.ok(wired.get('hourStart')?.has('change')));
  t('현황 옆 페이지 열기 아이콘', () => assert.ok(wired.get('openPageInline')?.has('click')));
  t('자동 갱신 타이머가 걸린다', () => assert.ok(calls.intervals.includes(60_000)));

  // 차량은 오래 "조회 전용"이었다. 신청 칸이 뜨는지 여기서 붙잡아 둔다.
  t('차량 탭에서 신청 칸(행선지·동승자)이 보인다', () => {
    assert.ok(!doc.getElementById('carFields').classList.contains('hidden'));
    assert.ok(doc.getElementById('fPlace'));
    assert.ok(doc.getElementById('fPassenger'));
  });
  t('차량 탭에서는 회의주제가 아니라 사용목적', () =>
    assert.equal(doc.getElementById('lblTitle').textContent, '사용목적'));
  t('더 이상 조회 전용이라고 하지 않는다', () =>
    assert.doesNotMatch(doc.querySelector('.selection-hint').textContent, /조회 전용/));
  t('수정 버튼이 DOM 에 있다', () => assert.ok(doc.getElementById('modify')));
}

console.log('회의실 탭에서는 차량 신청 칸이 숨는다');
{
  const { window } = await boot({ mode: 'room' });
  const doc = window.document;
  t('행선지 칸이 숨어 있다', () =>
    assert.ok(doc.getElementById('carFields').classList.contains('hidden')));
  t('회의 주제 라벨', () => assert.equal(doc.getElementById('lblTitle').textContent, '회의 주제'));
  t('수정 중 안내는 처음엔 숨어 있다', () =>
    assert.ok(doc.getElementById('editNote').classList.contains('hidden')));
}

console.log('Claude 가 안 붙어 있으면 말로 찾기 칸이 잠긴다');
{
  // 이 harness 의 sendNativeMessage 는 늘 던진다 = 로컬 CLI 없음.
  const { window, calls } = await boot({ mode: 'room' });
  const doc = window.document;
  t('입력칸과 버튼이 잠겨 있다', () => {
    assert.ok(doc.getElementById('askInput').disabled, '입력칸이 열려 있다');
    assert.ok(doc.getElementById('askGo').disabled, '찾기 버튼이 눌린다');
  });
  t('왜 잠겼는지 플레이스홀더에 적혀 있다', () =>
    assert.equal(doc.getElementById('askInput').placeholder, 'claude가 연결되지 않았습니다'));
  const helps = [...doc.querySelectorAll('.cli-help')];
  t('두 말 칸(말로 찾기·말로 채우기)과 공문의 문서 넣는 곳 아래, 설정에 연결 지침 복사 버튼이 나온다', () => {
    assert.deepEqual(helps.map((p) => p.parentElement.className), ['at-chat card off', 'gm-intake off', 'ask card off']);
    assert.ok(helps.every((p) => !p.hidden && p.querySelector('button.cli-guide-copy')));
    assert.equal(doc.getElementById('cliGuide').hidden, false);
    assert.equal(doc.getElementById('cliGuideHead').hidden, false, '머리의 연결 지침 복사 단추도 나온다 (2026-10-23)');
    assert.ok(!doc.getElementById('cliGuideHead').classList.contains('alt'), '닿을 길이 하나도 없으니 옅지 않다');
  });
  t('근태의 말로 채우기 칸은 규칙으로 읽히니 열려 있되, 연결된 것으로 오인하지 않게 회색(off)이고 플레이스홀더에 까닭이 적힌다', () => {
    const input = doc.getElementById('atChatInput');
    assert.ok(!input.disabled, '말로 채우기 칸이 잠겼다');
    assert.ok(doc.querySelector('.at-chat').classList.contains('off'));
    assert.equal(input.placeholder, 'claude 미연결 — 규칙으로만 읽습니다');
    assert.match(input.title, /출장지: 대전.*목적: 업무 협의.*바로 채웁니다/);
    assert.match(input.title, /복잡한 문장은 Claude 연결이나 API 키가 필요합니다/);
  });
  doc.querySelector('section.ask .cli-guide-copy').click();
  await new Promise((r) => setTimeout(r, 30));
  t('누르면 다른 에이전트에 붙여 넣을 지침이 클립보드에 담긴다 — 브라우저가 댄 까닭과 등록 명령이 들어 있다', () => {
    const text = calls.clipboard.at(-1) || '';
    assert.match(text, /Claude Code CLI 를 연결해 주세요/);
    assert.match(text, /"no host"/);
    assert.match(text, /bridge_ops\.ps1" install/);
    assert.match(doc.querySelector('section.ask .cli-guide-copy').textContent, /복사됨/);
  });
  doc.getElementById('cliGuideHead').click();
  await new Promise((r) => setTimeout(r, 30));
  t('머리의 B 도 같은 글을 담고, 글자 B 가 잠깐 ✓ 로 바뀐다 (2026-10-23 · 10-24 "rerp의 B와 동일하게")', () => {
    assert.match(calls.clipboard.at(-1) || '', /Claude Code CLI 를 연결해 주세요/);
    const head = doc.getElementById('cliGuideHead');
    assert.equal(head.querySelector('.cli-guide-head-text').textContent, '✓');
    assert.equal(head.querySelector('.cli-guide-head-text').dataset.label, 'B');
  });
  t('연결 지침에 같은 PC 의 rERP 확장 절이 붙는다 — 이 harness 에는 chrome.management 가 없어 "있는지 모름" 으로 (2026-10-24 "하나만 해도 둘다")', () =>
    assert.match(calls.clipboard.at(-1) || '', /rERP 확장\(KR eClass \+ R&D ERP 현황\)이 있는지 확장이 확인하지 못했습니다/));
}

console.log('API 키가 있으면 말로 찾기 칸이 열린다');
{
  const { window } = await boot({ mode: 'room', apiKey: 'sk-ant-test' });
  const doc = window.document;
  t('입력칸이 열려 있다', () => assert.ok(!doc.getElementById('askInput').disabled));
  t('제목 몫을 하던 플레이스홀더로 돌아온다', () =>
    assert.equal(doc.getElementById('askInput').placeholder, '말로 찾는 회의실/차량'));
  t('접힌 요약 줄에 키가 저장됐다고 적힌다', () =>
    assert.equal(doc.getElementById('apiKeyState').textContent, '저장됨'));
  t('말 칸의 연결 지침 줄은 숨고, 설정의 버튼은 CLI 가 없으니 남는다', () => {
    assert.ok([...doc.querySelectorAll('.cli-help')].every((p) => p.hidden));
    assert.equal(doc.getElementById('cliGuide').hidden, false);
    // 2026-10-24 "rerp의 B와 동일하게": Help Chat·git 은 다리가 있어야 하니 머리의 B 는 남되, API 키로 말 찾기는 되니 옅게
    assert.equal(doc.getElementById('cliGuideHead').hidden, false, '머리의 B 는 다리가 없으니 남는다');
    assert.ok(doc.getElementById('cliGuideHead').classList.contains('alt'), 'API 키로 되는 중이라 옅다');
  });
  t('회의실 탭에는 일일 업무 카드가 없다(현황에서만)', () => assert.ok(doc.getElementById('dwrBox').classList.contains('hidden')));
  t('근태의 말로 채우기 칸도 제 낯으로 돌아온다 — 회색이 걷히고 예시 플레이스홀더', () => {
    assert.ok(!doc.querySelector('.at-chat').classList.contains('off'));
    assert.equal(doc.getElementById('atChatInput').placeholder, '예) 내일 오후 2~4시 부산시청 외근');
  });
}

console.log('내 예약 모드로 시작 (조기 return 회귀 방지)');
{
  const { wired, window, store } = await boot({ mode: 'mine' });
  const doc = window.document;
  t('회의실 탭 클릭', () => assert.ok(wired.get('tabRoom')?.has('click')));
  t('내 예약 탭 클릭', () => assert.ok(wired.get('tabMine')?.has('click')));
  t('메일 탭 클릭', () => assert.ok(wired.get('tabMail')?.has('click')));
  t('내 예약 목록 클릭', () => assert.ok(wired.get('mineList')?.has('click')));
  t('기간 선택', () => assert.ok(wired.get('spanDays')?.has('change')));
  t('새로고침 클릭', () => assert.ok(wired.get('refresh')?.has('click')));
  t('내 예약 탭이 켜져 있다', () =>
    assert.ok(doc.getElementById('tabMine').classList.contains('active')));
  t('탭과 화면 제목은 현황이고(머리의 KRS WORKSPACE 아래), 목록 제목이 WORKSPACE 현황이다', () => {
    assert.equal(doc.getElementById('tabMine').textContent, '현황');
    assert.match(doc.getElementById('appTitle').textContent, /^현황/);
    assert.match(doc.getElementById('scheduleTitle').textContent, /^WORKSPACE 현황/);
  });
  t('현황에는 목록 위에 일일 업무 카드가 선다(2026-10-27 — e-Class 일일업무통계 대시보드의 내 것, dwrbox.js) — 기간 단추·두 아이콘·업무 더하기/고치기/빼기에 리스너', () => {
    const box = doc.getElementById('dwrBox');
    assert.ok(!box.classList.contains('hidden'));
    assert.equal(box.nextElementSibling.id, 'grid');
    for (const id of ['dwrRanges', 'dwrWrite', 'dwrOpen', 'dwrMsg', 'dwrTop']) assert.ok(wired.get(id)?.has('click'), id);
    for (const type of ['change', 'keydown']) assert.ok(wired.get('dwrTop')?.has(type), `dwrTop ${type}`);
    assert.ok(wired.get('dwrBox')?.has('toggle'));
    // 일일 업무 짜기(2026-10-29) — 근태 다시 읽기·저장·제출 아이콘과 날마다의 업무·시간·내용 칸.
    for (const type of ['click', 'change']) assert.ok(wired.get('dwrPlan')?.has(type), `dwrPlan ${type}`);
  });
  t('근태 화면의 안내 글은 건드리지 않는다 (예약 현황 쪽 안내만 바꾼다)', () => {
    assert.equal(doc.getElementById('atRangeHint').textContent, '오늘부터 전부 · 정산 중인 출장은 다녀온 뒤 4주까지');
    assert.equal(doc.querySelector('.schedule .selection-hint').textContent, '누르면 그 날짜·근태로 갑니다');
  });
  {
    // 신청 내역의 조회 기간 — 한 줄이다: 시작일 ~ 종료일 · 조회. 지난 내역(히스토리) 버튼은 뺐다(2026-10-04 사용자 지정).
    // 4주·8주 버튼은 제목 줄의 달력 버튼 왼쪽에 4W·8W 로 선다(2026-10-05 사용자 지정 — 그 전에는 이 줄의 날짜 칸 왼쪽이었다).
    // 4주·8주는 기본 보기(오늘부터 전부 + 여비 정산이 덜 끝난 다녀온 출장)에서 지난 출장을 언제까지 보일지다.
    const now = new Date();
    const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
    const two = (n) => String(n).padStart(2, '0');
    const ymdOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
    const mdOf = (d) => `${d.getMonth() + 1}/${d.getDate()}`;
    const one = (d, bare) => (bare ? mdOf(d) : `${String(d.getFullYear()).slice(2)}/${mdOf(d)}`);
    // 머리 줄의 기간 글 — 올해 안이면 "9/6 ~ 10/4", 올해 밖에 걸치면 해를 붙인다.
    const span = (a, b) => { const bare = a.getFullYear() === now.getFullYear() && b.getFullYear() === now.getFullYear(); return `${one(a, bare)} ~ ${one(b, bare)}`; };
    const back = (n) => doc.querySelector(`.at-list-head button[data-back="${n}"]`);
    const pressed = () => [4, 8].map((n) => [back(n).getAttribute('aria-pressed'), back(n).classList.contains('active')].join());
    const head = () => [doc.getElementById('atRange').textContent, doc.getElementById('atRangeHint').textContent];
    const query = (from, to) => {
      doc.getElementById('atRangeFrom').value = from;
      doc.getElementById('atRangeTo').value = to;
      doc.getElementById('atRangeGo').click();
    };
    t('히스토리 버튼은 없다 — 머리 줄에는 4W · 8W · 달력 · HR 열기가 차례로 선다', () => {
      assert.equal(doc.getElementById('atHistoryBtn'), null);
      assert.equal(doc.getElementById('atRangeBtn').nextElementSibling.id, 'atOpenHr');
      assert.deepEqual([...doc.querySelectorAll('.at-list-head > button')].map((b) => b.id || b.textContent), ['atBack4', 'atBack8', 'atRangeBtn', 'atOpenHr']);
      assert.deepEqual([4, 8].map((n) => back(n).getAttribute('aria-label')), ['4주 전부터 조회', '8주 전부터 조회']);
    });
    t('조회 기간은 한 줄이다 — 시작일 ~ 종료일 · 조회. 4W·8W 는 처음엔 둘 다 꺼져 있다(안 봄·2주·지난 1·3·6개월·1년 버튼은 없다)', () => {
      const box = doc.getElementById('atRangeBox');
      assert.equal(box.children.length, 1);
      assert.deepEqual([...box.firstElementChild.children].map((n) => n.id || n.dataset.back || n.textContent), ['atRangeFrom', '~', 'atRangeTo', 'atRangeGo']);
      assert.deepEqual([...box.querySelectorAll('button[data-back]')], [], '4주·8주는 이 칸에 없다 — 제목 줄의 4W·8W 다');
      assert.deepEqual(pressed(), ['false,false', 'false,false']);
      assert.equal(box.querySelector('button[data-months]'), null);
    });
    doc.getElementById('atRangeBtn').click();
    t('기본 보기의 기간: 4주 전부터 근태를 올려 둔 가장 늦은 날까지 — 올려 둔 것이 없으면 오늘에서 끝난다', () => {
      assert.deepEqual(head(), [span(ago(28), now), '오늘부터 전부 · 정산 중인 출장은 다녀온 뒤 4주까지']);
      assert.deepEqual([doc.getElementById('atRangeFrom').value, doc.getElementById('atRangeTo').value], [ymdOf(ago(28)), ymdOf(now)]);
      assert.equal(doc.getElementById('atRangeBtn').classList.contains('active'), false);
    });
    query('2026-07-01', '2026-08-31');
    t('날짜 칸에 기간을 적어 조회하면 달력 버튼이 켜지고 4주·8주는 둘 다 꺼진다', () => {
      assert.deepEqual(head(), [span(new Date(2026, 6, 1), new Date(2026, 7, 31)), '근태 날짜 기준 · 기간 지정']);
      assert.equal(doc.getElementById('atRangeBtn').classList.contains('active'), true);
      assert.deepEqual(pressed(), ['false,false', 'false,false']);
    });
    query('2025-10-04', '2026-10-04');
    t('한 해를 조회하면 머리 줄에 해를 붙인다 — "10/4 ~ 10/4" 로 보이지 않게', () =>
      assert.equal(doc.getElementById('atRange').textContent, '25/10/4 ~ 26/10/4'));
    back(8).click();
    t('8주를 누르면 8주 전부터 오늘까지를 곧바로 조회한다(조회를 따로 누르지 않는다) — 8주가 켜지고, 고른 값을 저장한다(홈의 WORKSPACE 카드도 이 값을 따른다)', () => {
      assert.deepEqual(head(), [span(ago(56), now), '근태 날짜 기준 · 8주 전부터 전부']);
      assert.deepEqual([doc.getElementById('atRangeFrom').value, doc.getElementById('atRangeTo').value], [ymdOf(ago(56)), ymdOf(now)]);
      assert.deepEqual([store.tripBackWeeks, pressed()], [8, ['false,false', 'true,true']]);
      assert.equal(doc.getElementById('atRangeBtn').classList.contains('active'), false, '켜진 것은 바로 옆의 8W 다 — 달력 버튼은 날짜를 직접 정해 조회할 때만 켜진다');
    });
    back(8).click();
    t('켜져 있는 것을 다시 누르면 기본 보기로 돌아온다 — 정산 중인 출장은 마지막에 누른 8주까지', () => {
      assert.deepEqual(head(), [span(ago(56), now), '오늘부터 전부 · 정산 중인 출장은 다녀온 뒤 8주까지']);
      assert.deepEqual([store.tripBackWeeks, pressed()], [8, ['false,false', 'false,false']]);
      assert.equal(doc.getElementById('atRangeBtn').classList.contains('active'), false);
    });
    back(4).click();
    t('4주를 누르면 4주 전부터를 조회한다', () => {
      assert.deepEqual(head(), [span(ago(28), now), '근태 날짜 기준 · 4주 전부터 전부']);
      assert.deepEqual([store.tripBackWeeks, pressed()], [4, ['true,true', 'false,false']]);
    });
  }
  t('목록이 보이고 격자는 숨는다', () => {
    assert.ok(!doc.getElementById('mineWrap').classList.contains('hidden'));
    assert.ok(doc.getElementById('grid').classList.contains('hidden'));
  });
  t('제목 옆에 훑는 기간이 찍힌다', () =>
    assert.match(doc.getElementById('scheduleDate').textContent, /^\d+\/\d+ ~ \d+\/\d+$/));
}

console.log('현황 제목은 보고 있는 날짜를 말해야 한다');
{
  const { window } = await boot({ mode: 'room' });
  const doc = window.document;
  doc.getElementById('date').value = '2026-09-19';
  doc.getElementById('date').dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 30));
  t('9월 19일 (토)', () =>
    assert.equal(doc.getElementById('scheduleDate').textContent, '9월 19일 (토)'));
}

console.log('활동 로그 — 남기고, 보여주고, 복사한다');
{
  const SECRET = 'sk-ant-wiring-secret';
  const { window, wired, calls, store } = await boot({ mode: 'room', apiKey: SECRET });
  const doc = window.document;
  const settle = () => new Promise((r) => setTimeout(r, 40));
  await new Promise((r) => setTimeout(r, 150));   // 미리 훑기까지 끝나 기록이 더 늘지 않을 때까지
  // jsdom 에는 Blob URL 이 없다. 파일 저장은 주소만 있으면 된다.
  globalThis.URL.createObjectURL = () => 'blob:wiring-test';
  globalThis.URL.revokeObjectURL = () => {};

  t('로그 버튼과 칸에 리스너', () => {
    assert.ok(wired.get('logBox')?.has('toggle'));
    assert.ok(wired.get('settingsShortcut')?.has('click'), '설정 화면을 열 때도 그려야 한다');
    for (const id of ['logCopy', 'logSave', 'logClear']) assert.ok(wired.get(id)?.has('click'), id);
  });

  const log = () => store.activityLog || [];
  t('패널을 연 것이 남는다 (버전 포함)', () =>
    assert.ok(log().some((e) => e.kind === 'open' && /v9\.9\.9/.test(e.text))));
  // 여기서는 네트워크가 막혀 있다. 그것은 로그인 문제가 아니므로 auth 로 적히면 안 된다
  // — 예전에는 "열려 있는 eclass 탭이 없습니다" 라는 로그인 안내로 둔갑했다.
  t('조회 실패가 남고, 막힌 네트워크를 로그인 문제로 적지 않는다', () =>
    assert.ok(log().some((e) => e.kind === 'load' && !e.ok && /조회 실패/.test(e.text) && !e.data?.auth)));
  t('한 달 훑기 실패도 한 번 남는다', () =>
    assert.equal(log().filter((e) => e.kind === 'scan').length, 1));
  t('다리가 없다는 것도 남는다', () =>
    assert.ok(log().some((e) => e.kind === 'cli' && !e.ok)));
  t('API 키 같은 비밀은 남지 않는다', () => assert.ok(!JSON.stringify(log()).includes(SECRET)));
  t('요약에 건수와 실패 수', () =>
    assert.match(doc.getElementById('logCount').textContent, /^\d+건 · 실패 \d+$/));

  const box = doc.getElementById('logBox');
  const out = doc.getElementById('logOut');
  t('닫혀 있을 때는 목록을 그리지 않는다', () => assert.equal(out.textContent, ''));
  box.open = true;
  box.dispatchEvent(new window.Event('toggle'));
  await settle();
  t('설정 화면이 닫혀 있으면 활동 로그를 열어도 그리지 않는다', () => assert.equal(out.textContent, ''));
  doc.getElementById('settingsShortcut').click();   // 설정 화면을 열면(일반 갈래) 그린다
  await settle();
  t('열면 최신 것이 위로 온다', () => {
    const lines = out.textContent.split('\n');
    assert.ok(lines.length >= 2);
    assert.ok(lines[0] >= lines[lines.length - 1], '시각이 내림차순이 아니다');
  });

  doc.getElementById('logCopy').click();
  await settle();
  const copied = calls.clipboard.at(-1) || '';
  t('복사하면 보고서가 클립보드로', () => {
    assert.match(copied, /^KRS WORKSPACE — 활동 로그/);
    assert.match(copied, /== 확장 기록/);
    assert.match(copied, /\[조회\]/);
  });
  t('보고서에 환경이 적힌다', () => assert.match(copied, /확장=9\.9\.9 · 탭=room/));
  t('보고서에도 키는 없다 (있다는 사실만)', () => {
    assert.ok(!copied.includes(SECRET));
    assert.match(copied, /API키=있음/);
  });
  t('다리가 없으면 그 이유를 적는다', () => assert.match(copied, /가져오지 못했습니다: no host/));
  t('버튼이 결과를 말해 준다', () => assert.equal(doc.getElementById('logCopy').textContent, '복사됨 ✓'));

  doc.getElementById('logSave').click();
  await settle();
  t('파일로 저장하면 다운로드로 간다', () =>
    assert.match(calls.downloads.at(-1)?.filename || '', /^krs-log-\d{8}-\d{6}\.txt$/));

  const clear = doc.getElementById('logClear');
  clear.click();
  await settle();
  t('비우기는 한 번 눌러서는 안 지운다', () => {
    assert.ok(log().length > 0);
    assert.match(clear.textContent, /한 번 더/);
  });
  clear.click();
  await settle();
  t('두 번 누르면 지운다', () => {
    assert.equal(log().length, 0);
    assert.equal(doc.getElementById('logCount').textContent, '기록 없음');
  });
}

console.log('오늘 버튼은 오늘을 볼 때만 켜진다');
{
  const { window } = await boot({ mode: 'room' });
  const doc = window.document;
  const today = doc.getElementById('today');
  t('시작하면 오늘이라 켜져 있다', () => assert.ok(today.classList.contains('on')));

  const date = doc.getElementById('date');
  date.value = '2000-01-01';
  date.dispatchEvent(new window.Event('change'));
  await new Promise((r) => setTimeout(r, 30));
  t('다른 날로 옮기면 꺼진다', () => {
    assert.ok(!today.classList.contains('on'));
    assert.equal(today.getAttribute('aria-current'), null);
  });

  today.click();
  await new Promise((r) => setTimeout(r, 30));
  t('오늘을 누르면 다시 켜진다', () => assert.ok(today.classList.contains('on')));
}

console.log('시작하면 세 탭 몫을 한 번에 — 오늘부터 한 달을 미리 훑는다');
{
  const { window, calls } = await boot({ mode: 'room' });
  await new Promise((r) => setTimeout(r, 150));   // 미리 훑기가 두 화면을 두드릴 시간
  const doc = window.document;

  t('회의실 화면을 두드린다', () =>
    assert.ok(calls.urls.some((u) => /MeetingRoom\/List\.aspx/.test(u))));
  t('차량 화면도 두드린다 (보고 있지 않아도)', () =>
    assert.ok(calls.urls.some((u) => /RentCar\/New_List\.aspx/.test(u)),
      '두드린 곳: ' + calls.urls.join(', ')));
  t('기간 기본값은 한 달', () => assert.equal(doc.getElementById('spanDays').value, '30'));
  t('한 달 훑기 막대가 붙어 있다', () => assert.ok(doc.getElementById('scanBar')));
}

console.log('내 예약 탭으로 열려도 미리 훑기와 겹치지 않는다');
{
  const { window, calls } = await boot({ mode: 'mine' });
  await new Promise((r) => setTimeout(r, 150));
  const doc = window.document;

  // 훑기는 한 번에 하나만 돈다. 내 예약이 먼저 돌면 미리 훑기는 그것을 기다렸다 빈 날만 채운다.
  // 로그인이 막힌 이 환경에서는 화면당 한 번씩만 두드려야 한다 — 겹쳐 돌면 두 배로 두드린다.
  t('회의실 화면을 두 번 넘게 두드리지 않는다', () =>
    assert.ok(calls.urls.filter((u) => /MeetingRoom\/List\.aspx/.test(u)).length <= 2,
      '두드린 곳: ' + calls.urls.join(', ')));
  t('차량 화면도 마찬가지', () =>
    assert.ok(calls.urls.filter((u) => /RentCar\/New_List\.aspx/.test(u)).length <= 2,
      '두드린 곳: ' + calls.urls.join(', ')));
  t('훑는 기간이 한 달로 찍힌다', () =>
    assert.match(doc.getElementById('scheduleDate').textContent, /^\d+\/\d+ ~ \d+\/\d+$/));
}

/** 오늘 새벽에 한 달을 훑어 둔 저장소. 하루치가 `day|종류|날짜` 한 칸씩이다. */
function scannedToday(extra = {}) {
  const at = new Date().setHours(0, 0, 1, 0);
  const pad = (n) => String(n).padStart(2, '0');
  const out = {};
  const d = new Date();
  for (let i = 0; i < 30; i++) {
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    out[`day|room|${date}`] = {
      kind: 'room', date, reservations: [], rooms: [{ name: '제1회의실', value: '1' }], roomSource: 'select',
      region: '부산', regions: ['부산'], confident: true, reason: '', at,
    };
    out[`day|car|${date}`] = {
      kind: 'car', date, reservations: [], rooms: [{ name: '스타리아', value: '32' }], roomSource: 'table',
      confident: true, reason: '', at,
    };
    if (i === 0) out.firstDate = date;
    d.setDate(d.getDate() + 1);
  }
  const { firstDate, ...days } = out;
  Object.assign(days, extra.patch?.(firstDate) || {});
  return days;
}

console.log('회의실 이름을 끌어서(Alt+↑↓) 줄 차례를 바꾼다 — 저장하고, 고른 칸은 방을 따라간다 (2026-10-28)');
{
  const rooms = ['제1회의실(11층)-56석', '미팅룸1(1층)-8석', '스마트홀(18층)'].map((name, i) => ({ name, value: String(i) }));
  const today = (date) => ({ [`day|room|${date}`]: {
    kind: 'room', date, reservations: [], rooms, roomSource: 'select', region: '부산', regions: ['부산'], confident: true, reason: '', at: Date.now(),
  } });
  const { window, store, calls } = await boot({ mode: 'room', region: '부산', ...scannedToday({ patch: today }) });
  await new Promise((r) => setTimeout(r, 150));
  const doc = window.document;
  const heads = () => [...doc.querySelectorAll('#grid tbody th.room[data-r]')];
  const names = () => heads().map((th) => th.title.split(' — ')[0]);
  const key = (ri, k) => doc.querySelector(`#grid th.room[data-r="${ri}"]`)
    .dispatchEvent(new window.KeyboardEvent('keydown', { key: k, altKey: true, bubbles: true }));

  t('회의실 이름이 끄는 손잡이다', () => {
    assert.deepEqual(names(), rooms.map((r) => r.name));
    assert.ok(heads().every((th) => th.getAttribute('draggable') === 'true' && th.tabIndex === 0));
  });
  // 고른 칸이 방을 따라가는지 보려고 미팅룸1 의 첫 칸을 고른다. 살아 있는 조회는 막혀 있어 격자 잠금을 손으로 푼다.
  doc.getElementById('grid').setAttribute('aria-busy', 'false');
  doc.querySelector('#grid td.slot[data-r="1"][data-s="0"]').dispatchEvent(new window.MouseEvent('mousedown', { button: 0, bubbles: true }));
  window.dispatchEvent(new window.MouseEvent('mouseup'));
  key(1, 'ArrowUp');
  t('Alt+↑ 로 한 줄 올라가고 그 차례가 저장된다', () => {
    assert.deepEqual(names(), ['미팅룸1(1층)-8석', '제1회의실(11층)-56석', '스마트홀(18층)']);
    assert.deepEqual(store.roomOrder, names());
  });
  t('고른 칸은 미팅룸1 을 따라 첫 줄로 간다', () =>
    assert.deepEqual([...doc.querySelectorAll('#grid td.slot.picked')].map((td) => td.dataset.r), ['0']));
  const foldRow = () => doc.querySelector('#grid tr.fold-row');
  const foldedNames = () => heads().filter((th) => th.parentElement.classList.contains('folded')).map((th) => th.title.split(' — ')[0]);
  t('접힌 무리는 타부서 회의실 한 줄', () => {
    assert.equal(foldRow().querySelector('.fold-names').textContent, '타부서 회의실');
    assert.equal(foldRow().querySelector('.fold-count').textContent, '1곳');
  });
  key(1, 'ArrowDown');
  t('바깥 맨 끝에서 Alt+↓ 는 타부서 회의실 맨 앞에 넣는다 — 넣은 것을 저장하고, 접혀 있으니 손잡이로 간다', () => {
    assert.deepEqual(foldedNames(), ['제1회의실(11층)-56석', '스마트홀(18층)']);
    assert.deepEqual(store.roomFold, { '제1회의실(11층)-56석': true });
    assert.equal(foldRow().querySelector('.fold-count').textContent, '2곳');
    assert.equal(doc.activeElement?.id, 'foldToggle');
  });
  key(1, 'ArrowUp');
  t('무리 맨 앞에서 Alt+↑ 는 꺼낸다', () => {
    assert.deepEqual(foldedNames(), ['스마트홀(18층)']);
    assert.deepEqual(store.roomFold, { '제1회의실(11층)-56석': false });
  });

  // 끌어 놓기 — jsdom 에는 DragEvent 가 없어 이름만 같은 사건에 빈 dataTransfer 를 단다(놓는 곳은 줄의 위쪽 절반).
  const drag = (src, dst) => {
    const fire = (type, node) => node.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { dataTransfer: {}, clientY: 0 }));
    fire('dragstart', src);
    fire('dragover', dst);
    fire('drop', dst);
    fire('dragend', src);
  };
  drag(doc.querySelector('#grid th.room[data-r="0"]'), foldRow().querySelector('button'));
  t('회의실 이름을 손잡이 줄에 놓으면 타부서 회의실 맨 앞에 들어간다', () => {
    assert.deepEqual(names(), ['제1회의실(11층)-56석', '미팅룸1(1층)-8석', '스마트홀(18층)']);
    assert.deepEqual(foldedNames(), ['미팅룸1(1층)-8석', '스마트홀(18층)']);
    assert.equal(store.roomFold['미팅룸1(1층)-8석'], true);
  });
  drag(doc.querySelector('#grid th.room[data-r="2"]'), doc.querySelector('#grid td.slot[data-r="0"]'));
  t('안쪽 줄을 끌어 바깥 줄에 놓으면 꺼내 그 자리에 선다', () => {
    assert.deepEqual(names(), ['스마트홀(18층)', '제1회의실(11층)-56석', '미팅룸1(1층)-8석']);
    assert.deepEqual(foldedNames(), ['미팅룸1(1층)-8석']);
    assert.equal(store.roomFold['스마트홀(18층)'], false);
  });

  t('다른 창이 바꾼 차례·넣고 뺀 것도 따라 세운다 — 무리가 비면 손잡이 줄은 감춘다', () => {
    const order = ['제1회의실(11층)-56석', '미팅룸1(1층)-8석', '스마트홀(18층)'];
    for (const fn of calls.storageListeners) fn({ roomOrder: { newValue: order }, roomFold: { newValue: { '미팅룸1(1층)-8석': false, '스마트홀(18층)': false } } }, 'local');
    assert.deepEqual(names(), order);
    assert.deepEqual(foldedNames(), []);
    assert.ok(foldRow().classList.contains('empty'));
  });
}

console.log('오늘 훑어 둔 것이 있으면 패널을 다시 열어도 한 달을 또 훑지 않는다');
{
  const { window, calls } = await boot({ mode: 'room', ...scannedToday() });
  await new Promise((r) => setTimeout(r, 150));
  const doc = window.document;

  // 보고 있는 날(회의실)은 늘 살아 있는 조회로 확인한다. 미리 훑기만 두드리는 차량 화면으로 가른다.
  t('차량 화면을 두드리지 않는다', () =>
    assert.equal(calls.urls.filter((u) => /RentCar\/New_List\.aspx/.test(u)).length, 0,
      '두드린 곳: ' + calls.urls.join(', ')));
  t('막대가 한 달이 준비됐다고, 언제 읽은 것인지와 함께 말한다', () =>
    assert.match(doc.getElementById('scanNote').textContent, /^한 달 준비됨 · \d+\/\d+~\d+\/\d+ · 동기화 00:00$/));
}

console.log('내 예약은 하루에 한 번만 훑는다 — 담아 둔 것을 보여주고, ↻ 를 눌러야 다시 훑는다');
{
  const mineRow = (date) => ({
    [`day|room|${date}`]: {
      kind: 'room', date, rooms: [{ name: '제1회의실', value: '1' }], roomSource: 'select',
      region: '부산', regions: ['부산'], confident: true, reason: '', at: new Date().setHours(0, 0, 1, 0),
      reservations: [{
        region: '부산', room: '제1회의실', start: 600, end: 660, status: '승인', mine: true,
        del: { idx: '1', group: '1' }, title: '주간회의', owner: '홍길동', dept: '', date,
      }],
    },
  });
  const { window, calls } = await boot({ mode: 'mine', ...scannedToday({ patch: mineRow }) });
  await new Promise((r) => setTimeout(r, 150));
  const doc = window.document;

  t('사이트를 한 번도 두드리지 않는다', () =>
    assert.equal(calls.urls.filter((u) => /List\.aspx/.test(u)).length, 0, '두드린 곳: ' + calls.urls.join(', ')));
  t('담아 둔 내 예약이 그대로 보인다', () => {
    assert.equal(doc.querySelectorAll('#mineList li').length, 1);
    assert.match(doc.getElementById('mineList').textContent, /제1회의실/);
  });
  t('언제 동기화한 것인지 적는다', () =>
    assert.equal(doc.getElementById('stamp').textContent, '동기화 00:00'));
  t('시각에 마우스를 올리면 ↻ 로 다시 훑는다고 알려 준다', () =>
    assert.match(doc.getElementById('stamp').title, /↻ 를 누르면 다시 훑습니다/));

  doc.getElementById('refresh').click();
  await new Promise((r) => setTimeout(r, 150));
  t('↻ 를 누르면 그때 다시 훑는다', () => {
    assert.ok(calls.urls.some((u) => /MeetingRoom\/List\.aspx/.test(u)), '두드린 곳: ' + calls.urls.join(', '));
    assert.ok(calls.urls.some((u) => /RentCar\/New_List\.aspx/.test(u)), '두드린 곳: ' + calls.urls.join(', '));
  });
}

console.log('WORKSPACE 현황 — 내 출장·휴가도 회의실·차량 예약과 한 목록에 카드로 보인다');
{
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const today = plus(0);
  const doc0 = { formId: 'TR', status: '5', statusName: '결재완료', gubun: '시간' };
  // 오늘 읽어 둔 근태. 현황은 이것을 그대로 쓰고 HR 을 열지 않는다.
  const hrPlans = { day: today, since: plus(-200), items: [
    { ...doc0, docNo: 'T-1', kindName: '국내출장', from: plus(2), to: plus(3), start: '07:00', end: '20:00', reason: '착수회의 참석 - 대전' },
    { ...doc0, docNo: 'L-1', formId: 'LV', kindName: '연차', status: '3', statusName: '결재요청', from: plus(1), to: plus(1), start: '', end: '', gubun: '전일', reason: '' },
    { ...doc0, docNo: 'T-9', kindName: '국내출장', from: plus(-40), to: plus(-39), start: '07:00', end: '20:00', reason: '지난 출장' },
    { ...doc0, docNo: 'T-2', kindName: '국내출장', status: '1', statusName: '임시저장', from: plus(4), to: plus(4), start: '07:00', end: '20:00', reason: '임시저장' },
    { ...doc0, docNo: 'C-1', formId: 'TRC', kindName: '국내출장', from: plus(2), to: plus(3), start: '07:00', end: '20:00', reason: '취소신청서' },
  ] };
  const mineRow = (date) => ({
    [`day|room|${date}`]: {
      kind: 'room', date, rooms: [{ name: '제1회의실', value: '1' }], roomSource: 'select',
      region: '부산', regions: ['부산'], confident: true, reason: '', at: new Date().setHours(0, 0, 1, 0),
      reservations: [{
        region: '부산', room: '제1회의실', start: 600, end: 660, status: '승인', mine: true,
        del: { idx: '1', group: '1' }, title: '주간회의', owner: '홍길동', dept: '', date,
      }],
    },
  });
  const { window, calls } = await boot({ mode: 'mine', hrPlans, ...scannedToday({ patch: mineRow }) });
  await new Promise((r) => setTimeout(r, 150));
  const doc = window.document;
  const rows = () => [...doc.querySelectorAll('#mineList li')];

  t('예약 한 건과 근태 두 건이 날짜순으로 섞여 있다 (지난 것·임시저장·취소신청서는 뺀다)', () => {
    assert.deepEqual(rows().map((li) => li.querySelector('.mi-kind').textContent), ['회의실', '연차', '출장']);
    assert.equal(doc.getElementById('roomCount').textContent, '3');
  });
  t('근태 카드: 종류 딱지 · 날짜와 시각(전일이면 구분) · 결재 상태 · 내용', () => {
    const [, leave, trip] = rows();
    assert.match(leave.querySelector('.mi-when').textContent, / 전일$/);
    assert.equal(leave.querySelector('.mi-status').textContent, '결재요청');
    assert.match(trip.querySelector('.mi-when').textContent, /07:00 ~ .* 20:00$/);
    assert.equal(trip.querySelector('.mi-status').textContent, '결재완료');
    assert.equal(trip.querySelector('.mi-title').textContent, '착수회의 참석 - 대전');
    assert.equal(trip.querySelector('[data-cancel]'), null, '근태 카드에는 취소·수정 버튼이 없다');
  });
  t('오늘 읽어 둔 근태가 있으면 HR 을 열지 않는다', () =>
    assert.ok(!calls.tabs.some((x) => /SSOMessage/.test(x.url || '')), JSON.stringify(calls.tabs)));
  t('한 줄 요약에 예약과 근태 건수를 같이 적는다', () =>
    assert.match(doc.getElementById('status').textContent, /내 예약 1건 · 근태 2건/));

  rows()[2].click();
  await new Promise((r) => setTimeout(r, 60));
  t('근태 카드를 누르면 근태 탭으로 간다', () => {
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
    assert.ok(!doc.getElementById('attend').classList.contains('hidden'));
  });
}
{
  // 근태를 읽지 못해도(HR 탭을 못 엶) 예약 목록은 보이고, 못 읽었다고 말한다.
  const { window } = await boot({ mode: 'mine', ...scannedToday() });
  await new Promise((r) => setTimeout(r, 150));
  t('근태를 못 읽으면 예약만 보여주고 그 사실을 적는다', () =>
    assert.match(window.document.getElementById('status').textContent, /근태는 읽지 못했습니다/));
}

console.log('로그인이 풀렸을 때 — 로그인 탭 하나를 열고, 홈으로 돌아오면 스스로 다시 조회한다');
{
  const SIGN_IN = '<script>alert("You must sign in.");</script>';
  const page = (html) => ({
    ok: true, status: 200, type: 'basic', url: 'https://eclass.krs.co.kr/x',
    headers: { get: () => 'text/html; charset=utf-8' },
    arrayBuffer: async () => new TextEncoder().encode(html).buffer,
  });
  const redirect = () => ({
    ok: false, status: 0, type: 'opaqueredirect', headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0),
  });
  const isHome = (u) => /eClassVer4\/Home\/Index/.test(String(u));
  const homeCalls = [];
  let signedIn = false;
  const { window, calls, store } = await boot({ mode: 'room' }, {
    fetchImpl: async (url, init = {}) => {
      if (isHome(url)) {
        homeCalls.push(init.redirect);
        return signedIn ? page('<img id="id-navbar-user-image">') : redirect();
      }
      return page(SIGN_IN);
    },
  });
  await new Promise((r) => setTimeout(r, 200));
  const doc = window.document;
  const status = doc.getElementById('status');

  t('안내가 만료라고 말한다', () => assert.match(status.textContent, /만료/));
  t('다시 로그인 링크가 붙는다', () =>
    assert.match(doc.getElementById('openLogin')?.textContent || '', /다시 로그인/));
  t('포털 홈은 manual 로만 확인했다 (따라가면 남은 쿠키가 지워진다)', () => {
    assert.ok(homeCalls.length >= 1);
    assert.ok(homeCalls.every((r) => r === 'manual'), JSON.stringify(homeCalls));
  });
  t('기록에 로그인 문제와 포털 상태가 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'load' && e.data?.auth && e.data?.portal === 'expired')));

  t('포털 만료를 확인하면 곧바로 로그인 탭을 하나만 연다', () => {
    assert.equal(calls.tabs.length, 1);
    assert.equal(new URL(calls.tabs[0].url).pathname, '/eClassVer4/Account/Login');
    assert.equal(calls.tabs[0].active, true);
  });

  t('eclass 탭 로딩을 듣고 있다', () => assert.equal(calls.tabListeners.length, 1));
  const before = calls.urls.filter((u) => /MeetingRoom\/List\.aspx/.test(u)).length;
  // 다른 사이트 탭이 다 읽힌 것은 신호가 아니다.
  calls.tabListeners[0](1, { status: 'complete' }, { url: 'https://www.example.com/' });
  calls.tabListeners[0](2, { status: 'complete' }, { id: 2, active: true, url: calls.tabs[0].url });
  calls.tabListeners[0](2, { status: 'complete' }, { id: 2, active: true, url: 'https://eclass.krs.co.kr/eClassVer4/Account/Verify' });
  // 홈 주소가 남아 있어도 실제 세션이 아직 만료된 상태라면 복귀로 보지 않는다.
  calls.tabListeners[0](2, { status: 'complete' }, { id: 2, url: 'https://eclass.krs.co.kr/eClassVer4/Home/Index' });
  await new Promise((r) => setTimeout(r, 1100));
  t('다른 사이트, 로그인과 추가 인증 화면, 만료된 홈은 복귀 신호가 아니다', () =>
    assert.equal(calls.urls.filter((u) => /MeetingRoom\/List\.aspx/.test(u)).length, before));
  // 로그인 폼을 거쳐 홈으로 돌아왔다.
  signedIn = true;
  calls.tabListeners[0](2, { status: 'complete' }, { id: 2, url: 'https://eclass.krs.co.kr/eClassVer4/Home/Index' });
  calls.tabListeners[0](2, { status: 'complete' }, { id: 2, url: 'https://eclass.krs.co.kr/eClassVer4/Home/Index' });
  await new Promise((r) => setTimeout(r, 1100));
  t('eclass 탭이 다 읽히면 ↻ 없이 다시 조회한다 (몰려온 신호는 한 번으로)', () => {
    const after = calls.urls.filter((u) => /MeetingRoom\/List\.aspx/.test(u)).length;
    // 로그인은 됐지만 앱이 아직 sign in 을 보내면 그 앱만 한 번 더 조회한다.
    assert.equal(after, before + 2, `목록 요청 ${before} → ${after}`);
    assert.equal(calls.tabs.length, 1);
    assert.doesNotMatch(status.textContent, /만료|로그인이 필요/);
    assert.match(status.textContent, /로그인돼 있습니다/);
  });
  t('복귀 신호가 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'auth' && /다시 조회/.test(e.text))));
}

console.log('공문 탭');
{
  const { wired, window } = await boot({ mode: 'room' });
  const doc = window.document;
  t('공문 탭 클릭과 공문 화면의 리스너', () => {
    assert.ok(wired.get('tabGongmun')?.has('click'));
    const want = [['gmKinds', 'click'], ['gmFile', 'change'], ['gmCapture', 'click'], ['gmManual', 'click'],
      ['gmReset', 'click'], ['gmCut', 'click'], ['gmAgentGo', 'click'], ['gmAgentInput', 'keydown'], ['gmMoreFields', 'input'], ['gmPick', 'click'], ['gmProjects', 'click'], ['gmFields', 'input'], ['gmTitle', 'input'], ['gmBody', 'input'], ['gmRegen', 'click'],
      ['gmWrite', 'click'], ['gmOrder', 'click'], ['gmRank', 'change'], ['gmRetention', 'change'], ['gmDocNoOne', 'input'], ['gmSetReset', 'click'], ['gmSavePdf', 'click'], ['gmTplForm', 'change'], ['gmTplTitle', 'input'],
      ['gmTplBody', 'input'], ['gmTplPick', 'change'], ['gmTplAdd', 'click'], ['gmTplDel', 'click'], ['gmTplEdit', 'click'], ['gmTplView', 'click'], ['gmTplBox', 'toggle'], ['gmTplName', 'input'], ['gmVars', 'click'], ['gmDept', 'input'], ['gmHead', 'input'], ['gmDirector', 'input'], ['gmChief', 'input'], ['gmDocNo', 'input'], ['gmDocNoHint', 'change'], ['gmProjAdd', 'click'],
      ['gmProjList', 'input'], ['gmEvidenceToggle', 'click'], ['gmWorkspaceToggle', 'click'], ['gmViewTabs', 'click'], ['gmViewTabs', 'keydown'], ['gmCompare', 'click'], ['gongmun', 'dragover'], ['gongmun', 'drop'],
      ['gmFeeSum', 'click'], ['gmHistBox', 'toggle'], ['gmHistSpan', 'click'], ['gmHistAll', 'click'], ['gmHistRefresh', 'click'], ['gmHistList', 'click'],
      ['gmSearchGo', 'click'], ['gmSearchText', 'keydown'], ['gmSearchDir', 'click'], ['gmSearchSpan', 'click'], ['gmSearchList', 'click']];
    for (const [id, type] of want) assert.ok(wired.get(id)?.has(type), `${id} 에 ${type}`);
  });
  t('회의실 탭에서는 공문 화면이 숨어 있다', () => assert.ok(doc.getElementById('gongmun').classList.contains('hidden')));
}
{
  const { window, calls, store } = await boot({ mode: 'gongmun', myName: '김거화' });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  await settle();
  t('저장된 모드가 공문이면 공문 탭으로 열리고 날짜 격자·예약 현황·말로 찾기·근태는 숨는다', () => {
    assert.ok(doc.getElementById('tabGongmun').classList.contains('active'));
    assert.match(doc.getElementById('appTitle').textContent, /공문 작성/);
    assert.ok(!doc.getElementById('gongmun').classList.contains('hidden'));
    assert.ok(doc.getElementById('attend').classList.contains('hidden'));
    for (const sel of ['.controls', '.schedule', '.ask']) assert.ok(doc.querySelector(sel).hasAttribute('hidden'), sel);
  });
  t('갈래는 구매·교육·출장·수당·자문(2026-10-21)·구매의뢰(2026-10-17)·외부활동(단추 글자는 두 글자 — 의뢰·외부)이고 맨 끝이 에이전트(공문 검색 — 단추 글자는 검색, 2026-10-21 부터 두 글자. 10-16 ~ 10-20 은 공문검색), 처음에는 구매다 — 셋 다 같은 문서 넣는 곳이고, 상자의 안내는 한 줄뿐이다(2026-10-08 사용자 지정)', () => {
    const kinds = [...doc.querySelectorAll('#gmKinds .gm-kind')].map((b) => b.dataset.kind);
    assert.deepEqual(kinds, ['purchase', 'edu', 'trip', 'allowance', 'consult', 'order', 'outside', 'agent']);
    assert.equal(doc.querySelector('#gmKinds [data-kind="order"]').textContent, '의뢰');
    assert.equal(doc.querySelector('#gmKinds [data-kind="order"]').title, '구매요청서');
    assert.equal(doc.querySelector('#gmKinds [data-kind="agent"]').textContent, '검색', '2026-10-21 부터 두 글자(그 전엔 공문검색)');
    assert.equal(doc.querySelector('#gmKinds [data-kind="agent"]').getAttribute('aria-pressed'), 'false');
    assert.ok(doc.getElementById('gmSearch').hidden, '검색 카드는 에이전트를 누르기 전에는 숨어 있다');
    assert.ok(!doc.getElementById('gongmun').classList.contains('agent'));
    assert.equal(doc.querySelector('#gmKinds [data-kind="outside"]').textContent, '외부');
    assert.deepEqual(['allowance', 'consult'].map((k) => [doc.querySelector(`#gmKinds [data-kind="${k}"]`).textContent, doc.querySelector(`#gmKinds [data-kind="${k}"]`).title]), [['수당', '연구수당품의'], ['자문', '자문품의']]);
    assert.equal(doc.querySelector('#gmKinds [data-kind="outside"]').title, '외부강의등 신고서');
    assert.ok(!doc.querySelector('#gmKinds [data-kind="trip"]').textContent.includes('준비 중'));
    assert.equal(doc.querySelector('#gmKinds .gm-kind.active').dataset.kind, 'purchase');
    assert.equal(doc.getElementById('gmSoon'), null, '준비 중 안내는 없다');
    assert.deepEqual([...doc.querySelectorAll('#gmIntake .gm-drop > span')].map((s) => s.textContent.trim()), ['견적서를 넣으세요', '드래그 · 붙여넣기 · 캡처 가능']);
  });
  t('자료 넣기·한도 알림은 참고 문서 카드에, 읽은 내용은 작업 카드의 세 번째 탭에 있고(2026-10-09 사용자 지정), 처음에는 자료 넣기만 보인다', () => {
    const evidence = doc.getElementById('gmEvidence');
    const intake = doc.getElementById('gmIntake');
    const read = doc.getElementById('gmReadView');
    assert.equal(intake.closest('#gmEvidence'), evidence);
    assert.equal(doc.getElementById('gmLimit').closest('#gmEvidence'), evidence, '한도 알림은 문서를 읽은 결과라 참고 문서에 남는다');
    assert.equal(doc.getElementById('gmStatus').closest('#gmEvidence'), evidence);
    assert.equal(doc.getElementById('gmReset').closest('#gmEvidence'), evidence);
    assert.equal(doc.getElementById('gmMore'), null, '접는 읽은 내용 확인 칸은 없다');
    assert.equal(read.closest('#gmWorkspaceBody'), doc.getElementById('gmWorkspaceBody'), '읽은 내용은 작성 내용·공문과 한 카드의 탭이다');
    for (const id of ['gmSource', 'gmMoreFields', 'gmItems', 'gmCut']) assert.equal(doc.getElementById(id).closest('#gmReadView'), read, id);
    // 메일 탭은 메일 틀이 있는 갈래(자문)에서만 선다(2026-12-14) — 구매에서는 숨어 있다.
    assert.deepEqual([...doc.querySelectorAll('#gmViewTabs [data-gm-view]')].filter((x) => !x.hidden).map((x) => x.textContent), ['공문', '작성 내용', '읽은 내용'], '2026-10-12 사용자 지정 차례');
    assert.ok(doc.getElementById('gmDoc').compareDocumentPosition(read) & window.Node.DOCUMENT_POSITION_FOLLOWING, '읽은 내용 칸은 맨 뒤 — 비교작성의 오른쪽');
    assert.equal(doc.getElementById('gmCompare').closest('.gm-workspace-head'), doc.getElementById('gmViewTabs').parentElement, '비교작성 단추는 탭 옆');
    assert.ok(!doc.body.classList.contains('compare-tab'), '사이드패널 — 비교작성 탭이 아니다');
    assert.ok(!intake.classList.contains('compact'));
    assert.ok(read.classList.contains('hidden'));
    assert.ok(doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '');
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'));
  });
  t('참고 문서는 접고 펼 수 있으며 머리와 상태 메시지는 접힘 밖에 남는다', () => {
    const toggle = doc.getElementById('gmEvidenceToggle');
    const body = doc.getElementById('gmEvidenceBody');
    assert.equal(toggle.getAttribute('aria-controls'), body.id);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    assert.ok(!body.hidden);
    assert.ok(doc.getElementById('gmWorkspace').classList.contains('hidden'), '초안 없는 작업 탭은 숨는다');
    toggle.click();
    assert.ok(body.hidden);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    for (const id of ['gmEvidenceCount', 'gmReset', 'gmStatus']) assert.equal(doc.getElementById(id).closest('#gmEvidenceBody'), null, id);
  });
  t('공문 설정 — 말로 채우기(채팅) 칸은 없고, 부서·문서번호 코드가 한 줄, 부서장·소장·본부장이 한 줄이다(2026-10-09 사용자 지정)', () => {
    const preset = doc.getElementById('gmPresetBox');
    assert.equal(doc.getElementById('gmChat'), null, '채팅 칸은 뺐다');
    assert.match(preset.querySelector('summary').textContent, /공문 설정/);
    assert.equal(doc.getElementById('gmDocNo').closest('.gm-preset-grid'), doc.getElementById('gmDept').closest('.gm-preset-grid'), '문서번호 코드는 부서 옆');
    const people = doc.getElementById('gmHead').closest('.gm-preset-grid');
    assert.ok(people && people.contains(doc.getElementById('gmDirector')) && people.contains(doc.getElementById('gmChief')), '부서장·소장·본부장은 한 줄');
    assert.ok(!preset.open);
    assert.equal(doc.getElementById('gmDocNoHint').textContent, '', '부서도 코드도 비면 안내가 없다');
  });
  // 문서번호 코드 — 부서로 찾는다. 하나면 그대로, 영문 조각이 여럿에 맞으면 고르는 칸, 적은 코드가 목록에 없으면 붉게.
  type(doc.getElementById('gmDept'), '연구본부 수소전기추진연구팀');
  t('부서에 맞는 팀이 하나면 그 코드를 찾았다고 적는다', () => assert.match(doc.getElementById('gmDocNoHint').textContent, /^부서로 찾음: \(8100\) Hydrogen & Electric Propulsion Research Team/));
  type(doc.getElementById('gmDept'), 'Research Team');
  t('부서 글이 여러 팀에 맞으면 문서설정 창 목록에서 고르는 칸이 서고, 고르면 코드 칸에 들어간다', () => {
    const sel = doc.querySelector('#gmDocNoHint select');
    assert.ok(sel, '고르는 칸');
    assert.match(doc.getElementById('gmDocNoHint').textContent, /코드가 4개입니다/);
    assert.deepEqual([...sel.options].map((o) => o.value), ['', '7600', '7700', '8100', '8200']);
    assert.match([...sel.options][3].textContent, /수소전기추진연구팀 — Hydrogen/);
    sel.value = '7700';
    sel.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(doc.getElementById('gmDocNo').value, '7700');
    assert.match(doc.getElementById('gmDocNoHint').textContent, /^\(7700\) System Safety Research Team$/);
  });
  type(doc.getElementById('gmDocNo'), '9999');
  t('목록에 없는 코드는 붉게 알린다', () => {
    assert.ok(doc.getElementById('gmDocNoHint').classList.contains('bad'));
    assert.match(doc.getElementById('gmDocNoHint').textContent, /9999 은\(는\) 문서설정 창의 목록에 없습니다/);
  });
  type(doc.getElementById('gmDocNo'), '');
  type(doc.getElementById('gmDept'), '');

  // 공문 설정에 부서장과 과제 한 줄을 적는다(과제책임자가 합의자). 참조자 칸은 없다(2026-10-15 — 참조자는 과제 YAML 의 공문.참조자).
  type(doc.getElementById('gmHead'), '노길태');
  doc.getElementById('gmProjAdd').click();
  const PROJECT = 'MW급 10kV 고전압 직류 시스템용 반도체 차단기 개발';
  type(doc.querySelector('#gmProjList [data-k="name"]'), PROJECT);
  type(doc.querySelector('#gmProjList [data-k="code"]'), 'RND-20-2026');
  type(doc.querySelector('#gmProjList [data-k="lead"]'), '박기도');
  await settle(480);
  t('적은 과제·과제책임자(합의자)·부서장이 공문 설정에 저장된다 — 참조자 칸은 없다', () => {
    assert.deepEqual(store.gongmunProjects, [{ name: PROJECT, alias: '', code: 'RND-20-2026', job: '', lead: '박기도', period: '', about: '', content: '', account: '' }]);
    assert.ok(doc.querySelector('#gmProjList [data-k="job"]'), 'Job Id 칸(전자결재 과제 찾기 — 비우면 책임자·과제명으로 찾는다, 2026-10-16)');
    assert.deepEqual(store.gongmunPreset, { dept: '', head: '노길태', director: '', chief: '', docNo: '' });
    assert.equal(doc.getElementById('gmRefs'), null, '공문 설정(전역)에 참조자 칸은 없다 — 과제 YAML 의 공문.참조자(2026-10-15)');
    assert.equal(doc.querySelector('#gmPresetBox #gmLineRefs'), null, '참조자는 문서설정에서 과제마다 적는다(2026-10-16) — 공문 설정에는 없다');
    assert.equal(doc.getElementById('gmHead').value, '노길태');
    assert.equal(doc.querySelector('#gmProjList [data-k="lead"]').value, '박기도');
  });

  doc.getElementById('gmManual').click();
  await settle();
  t('문서 없이 쓰면 초안이 열리고, 과제가 하나뿐이면 바로 골라진다 — 과제는 갈래 아래의 과제 줄에 있고 카드 안 목록은 숨는다', () => {
    assert.ok(!doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(!doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '직접 입력');
    assert.equal(doc.querySelector('#gmPick .gm-pick.active').textContent, PROJECT, '별칭이 없으면 과제명');
    assert.ok(doc.getElementById('gmProjects').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmProjLabel').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmEvidenceBody').hidden, '수동 입력은 접힌 참고 문서를 편다');
    assert.ok(!doc.getElementById('gmWorkspace').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmWorkspaceBody').hidden);
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true', '빈 읽은 칸은 채울 수 있게 읽은 내용 탭이 열린다');
    assert.ok(!doc.getElementById('gmReadView').hidden);
    assert.ok(doc.getElementById('gmDraft').hidden);
    assert.ok(doc.getElementById('gmViewDoc').disabled, '합계를 모르면 공문 탭도 차단된다');
    assert.equal(doc.getElementById('gmViewRead').title, '직접 입력');
    assert.equal(doc.activeElement, field('gist'), '열린 읽은 칸에 포커스가 간다');
  });
  t('결재선 — 기안자 → 합의자(과제책임자) → 결재자(부서장). 공문 설정의 과제에는 참조자가 없다(참조자는 R&D 과제의 YAML 에만)', () => {
    const line = doc.getElementById('gmLine').textContent;
    assert.match(line, /기안자김거화→합의자박기도과제책임자→결재자노길태부서장/);
    assert.ok(!/참조/.test(line));
  });

  type(field('gist'), '34인치 모니터');
  // 2026-12-23 사용자 지정: "부서 구매 품의는 단일 품목 500만원 이상일 경우 필수로 비교견적을 첨부하도록 해줘, 1000만원 까지 구매작성할 수 있도록 해줘"
  type(field('total'), '10,239,000');
  t('합계가 1,000만원을 넘으면 공문을 만들지 않는다', () => {
    assert.ok(!doc.getElementById('gmLimit').classList.contains('hidden'));
    assert.match(doc.getElementById('gmLimit').textContent, /10,239,000원.*1,000만원까지만 작성합니다/);
    assert.ok(doc.getElementById('gmDoc').classList.contains('hidden'));
  });
  type(field('total'), '5,239,000');
  t('1,000만원까지는 쓴다 — 단일 품목 500만원 이상이면 비교견적서가 꼭 드는 첨부라 알림 줄·남은 것·넣는 곳·본문 ※ 첨부에 선다', () => {
    assert.ok(doc.getElementById('gmLimit').classList.contains('hidden'), '한도에는 걸리지 않는다');
    assert.ok(!doc.getElementById('gmDoc').classList.contains('hidden'));
    const cq = doc.getElementById('gmCompareQuote');
    assert.ok(!cq.classList.contains('hidden') && !cq.classList.contains('warn'));
    assert.equal(cq.closest('#gmEvidence'), doc.getElementById('gmLimit').closest('#gmEvidence'), '한도 알림과 같은 참고 문서 카드에 선다');
    assert.match(cq.textContent, /^비교견적서를 첨부해야 합니다 — 품목 「34인치 모니터」 5,239,000원\(단일 품목 500만원 이상\)\. 다른 업체의 견적서를 넣어 주세요\.$/);
    assert.match(doc.getElementById('gmNeed').textContent, /비교견적서\(첨부\)/);
    assert.equal(doc.getElementById('gmDropLead').textContent, '비교견적서(다른 업체의 견적서) 넣기');
    assert.match(doc.getElementById('gmBody').value, /※ 첨 부\n {4}1\. 견적서 1부\.\n {4}2\. 비교견적서 1부\. {2}끝\.$/);
  });
  type(field('total'), '989000');
  t('500만원 미만의 품목이면 비교견적서 줄은 사라진다', () => {
    assert.ok(doc.getElementById('gmCompareQuote').classList.contains('hidden'));
    assert.doesNotMatch(doc.getElementById('gmNeed').textContent, /비교견적서/);
  });
  type(field('use'), '연구 회의 자료 검토용');
  type(field('reason'), '과제 회의에서 회로도·시험 데이터를 함께 검토할 대화면이 필요함');
  t('한도 안이면 양식대로 제목·본문이 만들어진다 — 요약은 품목 요지를 따라간다', () => {
    assert.ok(!doc.getElementById('gmDoc').classList.contains('hidden'));
    assert.equal(doc.getElementById('gmTitle').value, '34인치 모니터 구매 품의');
    const body = doc.getElementById('gmBody').value;
    assert.match(body, new RegExp(`「${PROJECT}」 과제를 수행하고 있습니다`));
    assert.match(body, /34인치 모니터를 구매하고자 아래와 같이 품의하오니/);
    // 가. 과제 개요(2026-10-16 사용자 지정: "구매양식에 과제 개요가 들어가 있질 않음") — 그 뒤로 구매 내역·구매금액… 이 한 칸씩 밀린다.
    assert.match(body, new RegExp(` {4}가\\. 과제 개요\\n {8}\\(1\\) 과 제 명 : ${PROJECT}\\n {8}\\(2\\) 과제번호 : RND-20-2026\\n {8}\\(3\\) 과제책임자 : 박기도\\n {4}나\\. 구매 내역`));
    assert.match(body, /다\. 구매금액 : 989,000원 \(VAT 포함\)/);
    assert.match(body, /마\. 구매계정 : 연구활동비\(연구실운용비\)/);
    assert.match(doc.getElementById('gmNeed').textContent, /부서\(공문 설정\)/, '부서는 아직 비어 있다');
  });
  // 2026-12-24 사용자 지정: "계약서나 견적서의 경우 vat 불포함 옵션을 사용할 수 있게 … 기본적으로 옵션이며, 일반적으로 vat 포함으로"
  const vat = doc.getElementById('gmF_vatMode');
  const vatTo = (on) => { vat.checked = on; for (const type of ['input', 'change']) vat.dispatchEvent(new window.Event(type, { bubbles: true })); };
  const totalLabel = () => doc.querySelector('label[for="gmF_total"]').textContent;
  t('합계 칸 아래에 VAT 불포함 체크가 꺼진 채 선다 — 칸을 따로 세우지 않는다', () => {
    assert.deepEqual([vat.type, vat.checked, vat.closest('.gm-field').dataset.field, vat.closest('label').hidden], ['checkbox', false, 'total', false]);
    assert.equal(doc.querySelector('[data-field="vatMode"]'), null);
    assert.equal(totalLabel(), '합계 (VAT 포함, 원)');
  });
  vatTo(true);
  t('켜면 본문과 칸 이름이 VAT 불포함이 되고, 문서의 공급가액을 모르면 금액은 두고 확인하라고 한다', () => {
    assert.match(doc.getElementById('gmBody').value, /다\. 구매금액 : 989,000원 \(VAT 불포함\)/);
    assert.equal(totalLabel(), '합계 (VAT 불포함, 원)');
    assert.match(doc.getElementById('gmStatus').textContent, /VAT 불포함으로 적습니다 — 합계 989,000원은 그대로 두었습니다/);
  });
  type(field('total'), '9,500,000');
  t('한도는 부가세를 넣은 금액으로 본다 — 9,500,000원(VAT 불포함)은 1,000만원을 넘는다', () => {
    assert.ok(!doc.getElementById('gmLimit').classList.contains('hidden'));
    assert.match(doc.getElementById('gmLimit').textContent, /10,450,000원\(VAT 포함\)/);
  });
  type(field('total'), '989000');
  vatTo(false);
  t('끄면 VAT 포함으로 돌아온다', () => {
    assert.match(doc.getElementById('gmBody').value, /다\. 구매금액 : 989,000원 \(VAT 포함\)/);
    assert.equal(totalLabel(), '합계 (VAT 포함, 원)');
  });
  t('공문·작성 내용·읽은 내용(그 차례 — 2026-10-12 사용자 지정)은 접근성 탭이며 키보드 이동과 선택 클릭은 작업 영역을 펼친다', () => {
    const draft = doc.getElementById('gmViewDraft');
    const documentTab = doc.getElementById('gmViewDoc');
    const readTab = doc.getElementById('gmViewRead');
    const body = doc.getElementById('gmWorkspaceBody');
    assert.equal(doc.getElementById('gmViewTabs').getAttribute('role'), 'tablist');
    assert.deepEqual([...doc.querySelectorAll('#gmViewTabs [role="tab"]')].filter((x) => !x.hidden).map((x) => x.textContent), ['공문', '작성 내용', '읽은 내용'], '공문이 맨 앞(메일 탭은 자문에서만)');
    for (const [tab, panel] of [[draft, doc.getElementById('gmDraft')], [documentTab, doc.getElementById('gmDoc')], [readTab, doc.getElementById('gmReadView')]]) {
      assert.equal(tab.getAttribute('role'), 'tab');
      assert.equal(tab.getAttribute('aria-controls'), panel.id);
      assert.equal(panel.getAttribute('role'), 'tabpanel');
      assert.equal(panel.getAttribute('aria-labelledby'), tab.id);
    }
    const key = (tab, value) => tab.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
    draft.click();
    key(draft, 'ArrowLeft');
    assert.equal(documentTab.getAttribute('aria-selected'), 'true', '작성 내용의 왼쪽은 공문');
    assert.equal(documentTab.tabIndex, 0);
    assert.equal(draft.tabIndex, -1);
    assert.equal(doc.activeElement, documentTab);
    assert.ok(doc.getElementById('gmDraft').hidden);
    assert.ok(!doc.getElementById('gmDoc').hidden);
    assert.ok(doc.getElementById('gmReadView').hidden);
    key(documentTab, 'ArrowRight');
    assert.equal(draft.getAttribute('aria-selected'), 'true');
    key(draft, 'ArrowRight');
    assert.equal(readTab.getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmReadView').hidden);
    assert.ok(doc.getElementById('gmDraft').hidden);
    key(readTab, 'ArrowRight');
    assert.equal(documentTab.getAttribute('aria-selected'), 'true', '맨 뒤에서 오른쪽은 처음(공문)으로');
    key(documentTab, 'End');
    assert.equal(readTab.getAttribute('aria-selected'), 'true');
    key(readTab, 'Home');
    assert.equal(documentTab.getAttribute('aria-selected'), 'true');
    key(documentTab, 'ArrowLeft');
    assert.equal(readTab.getAttribute('aria-selected'), 'true', '맨 앞에서 왼쪽은 끝으로');
    key(readTab, 'ArrowLeft');
    assert.equal(draft.getAttribute('aria-selected'), 'true');
    documentTab.click();
    const toggle = doc.getElementById('gmWorkspaceToggle');
    assert.equal(toggle.getAttribute('aria-controls'), body.id);
    toggle.click();
    assert.ok(body.hidden);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    documentTab.click();
    assert.ok(!body.hidden);
    assert.equal(toggle.getAttribute('aria-expanded'), 'true');
    documentTab.click();
    assert.ok(!body.hidden, '선택된 탭을 다시 눌러도 접히지 않는다');
  });
  await ta('비교작성 단추는 사이드패널을 나누지 않고 크롬 탭(sidepanel.html?compare=갈래)을 연다(2026-10-09 사용자 지정: "비교작성은 사이드패널이 아니라 크롬 탭에")', async () => {
    const compare = doc.getElementById('gmCompare');
    const body = doc.getElementById('gmWorkspaceBody');
    assert.equal(compare.textContent.trim(), '비교작성');
    assert.ok(!compare.hidden);
    const before = calls.tabs.length;
    compare.click();
    await settle();
    assert.equal(calls.tabs.length, before + 1);
    assert.deepEqual(calls.tabs.at(-1), { url: 'chrome-extension://test/sidepanel.html?compare=purchase' });
    assert.ok(!body.classList.contains('compare'), '사이드패널 안에서는 두 칸으로 나누지 않는다');
    assert.equal(doc.getElementById('gmViewDoc').getAttribute('aria-selected'), 'true', '고른 탭도 그대로');
    assert.ok(doc.getElementById('gmReadView').hidden);
    assert.ok(!doc.getElementById('gmViewRead').disabled);
    // 이미 열려 있으면 새로 열지 않고 그 탭을 앞에 둔다 — 갈래가 다르면 주소를 바꾼다.
    window.chrome.tabs.query = async () => [{ id: 9, windowId: 3, url: 'chrome-extension://test/sidepanel.html?compare=edu' }];
    compare.click();
    await settle();
    assert.equal(calls.tabs.length, before + 1, '새 탭을 열지 않는다');
    assert.deepEqual(calls.tabUpdates.at(-1), [9, { active: true, url: 'chrome-extension://test/sidepanel.html?compare=purchase' }]);
    window.chrome.tabs.query = async () => [];
  });
  doc.getElementById('gmEvidenceToggle').click();
  type(field('total'), '12,000,000');
  t('공문 선택 중 한도에 걸리면 읽은 내용 탭으로 가고 접힌 참고 문서를 열어 금액을 고치게 한다', () => {
    assert.ok(doc.getElementById('gmDoc').classList.contains('hidden'), '기존 한도 차단은 유지된다');
    assert.ok(doc.getElementById('gmViewDoc').disabled);
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmReadView').hidden);
    assert.ok(doc.getElementById('gmDraft').hidden);
    assert.ok(!doc.getElementById('gmEvidenceBody').hidden);
    assert.ok(!doc.getElementById('gmLimit').classList.contains('hidden'));
    doc.getElementById('gmViewDraft').click();
    type(field('total'), '1,300,000');
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true', '이미 걸려 있을 때 칸을 고치면 탭을 옮기지 않는다');
    doc.getElementById('gmViewDraft').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true', '키보드도 차단된 공문 탭을 건너뛴다');
  });
  type(field('total'), '989000');
  doc.getElementById('gmViewDoc').click();
  t('복사 단추는 없다 — 공문 창에 바로 넣는다(2026-10-08 사용자 지정)', () => {
    assert.equal(doc.getElementById('gmCopyTitle'), null);
    assert.equal(doc.getElementById('gmCopyBody'), null);
    assert.equal(doc.getElementById('gmWrite').textContent, '공문 작성');
    assert.equal(doc.getElementById('gmShowDoc').textContent, '공문 보기');
    assert.ok(doc.getElementById('gmShowDoc').disabled, '아직 연 창이 없다');
    assert.ok(doc.getElementById('gmWriteState').classList.contains('hidden'));
  });
  t('문서설정·위임전결 — 레시피 기본값(보존 10년 · 내부결재 · 결재선 공개)과 규정대로의 전결권자(연구비 집행 2천만원 이하 → 팀장)', () => {
    assert.match(doc.getElementById('gmSetState').textContent, /^전결 팀장 · 보존 10년 · Doc No\. 없음 · 수신 내부결재 · 공개 결재선$/);
    assert.equal(doc.getElementById('gmRank').value, '');
    assert.match(doc.getElementById('gmRankWhy').textContent, /국가R&D 연구비 집행 · 989,000원 → 팀장 전결 — QI-01K/);
    assert.match(doc.getElementById('gmLine').textContent, /결재자노길태부서장 · 전결/);
  });
  type(doc.getElementById('gmDocNo'), '8100');
  doc.getElementById('gmRank').value = '소장';
  doc.getElementById('gmRank').dispatchEvent(new window.Event('change', { bubbles: true }));
  t('전결권자를 소장으로 고르면 결재선에 소장 자리가 서고, 공문 설정에 이름이 없으면 채우라고 한다', () => {
    assert.match(doc.getElementById('gmLine').textContent, /소장 이름 입력/);
    assert.match(doc.getElementById('gmNeed').textContent, /소장 이름\(공문 설정 — 위임전결\)/);
    assert.match(doc.getElementById('gmSetState').textContent, /^전결 소장 · 보존 10년 · Doc No\. 8100/);
  });
  t('탭 전환과 접기는 문서설정·위임전결을 보존하고 값 갱신으로 자동 펼쳐지지 않는다', () => {
    doc.getElementById('gmViewDraft').click();
    doc.getElementById('gmWorkspaceToggle').click();
    assert.ok(doc.getElementById('gmWorkspaceBody').hidden);
    type(doc.getElementById('gmDirector'), '송강현');
    assert.ok(doc.getElementById('gmWorkspaceBody').hidden, '결재선 갱신도 접힘을 유지한다');
    doc.getElementById('gmViewDoc').click();
    assert.ok(!doc.getElementById('gmWorkspaceBody').hidden);
    assert.equal(doc.getElementById('gmRank').value, '소장');
    assert.equal(doc.getElementById('gmDocNoOne').value, '8100');
  });
  type(doc.getElementById('gmDirector'), '송강현');
  t('소장 이름을 적으면 부서장 → 소장(전결) 차례로 선다', () => {
    assert.match(doc.getElementById('gmLine').textContent, /결재자노길태부서장→결재자송강현소장 · 전결/);
    assert.match(doc.getElementById('gmPresetState').textContent, /소장 송강현/);
  });
  doc.getElementById('gmSetReset').click();
  t('기본값으로 — 규정대로(팀장 전결)로 돌아간다', () => assert.match(doc.getElementById('gmSetState').textContent, /^전결 팀장 · /));

  // 공문 작성(src/gmwrite.js) — 새 공문 창의 프레임을 흉내 낸다: 툴바(0)와 본문 틀(3). 단계마다 무엇을 넘겼는지 본다.
  const ran = [];
  const keep = { create: window.chrome.tabs.create, update: window.chrome.tabs.update, exec: window.chrome.scripting.executeScript };
  let finishOpen;
  const pendingOpen = new Promise((resolve) => { finishOpen = resolve; });
  const shownTabs = [];
  const dialogTree = { line: [{ name: '김거화', role: '결재' }], refs: [] };
  let pickedPerson = '';
  window.chrome.tabs.create = async (opts) => { calls.tabs.push(opts); await pendingOpen; return { id: 77 }; };
  window.chrome.tabs.update = async (tabId, opts) => { shownTabs.push([tabId, opts]); return { id: tabId }; };
  window.chrome.scripting.executeScript = async ({ target, func, args = [] }) => {
    ran.push({ name: func.name, frame: target.frameIds?.[0] ?? 'all', args });
    if (func.name === 'pageProbe') return [{ frameId: 0, result: { toolbar: true, ready: true } }, { frameId: 3, result: { form: true, ready: true, docId: 'HER-2026-000700' } }];
    const answer = {
      pageJob: () => ({ ok: true, id: 'RND00202026', dash: 'RND-20-2026', name: PROJECT, turn: '1 / 0' }),
      pageFill: () => args[0].map((f) => ({ key: f.key, ok: true, value: f.value })),
      pageBody: () => ({ ready: true, ok: true, length: 420 }),
      pageDialog: () => {
        const [op, value] = args;
        if (op === 'setting:ready' || op === 'line:ready') return { ready: true, drafter: '김거화[수소전기추진연구팀]' };
        if (op === 'setting:done' || op === 'line:done') return { done: true };
        if (op === 'setting:fill') return { ok: true, picked: { receiver: value.receiver, retention: value.retention, docNo: value.docNo } };
        if (op === 'line:pick') pickedPerson = value;
        if (op === 'line:press') {
          const person = { name: pickedPerson, role: value === 'btnAPP' ? '결재' : value === 'btnAGR' ? '합의' : '참조' };
          if (value === 'btnREF') dialogTree.refs.push(person);
          else if (value === 'btnAGR') dialogTree.line.splice(1, 0, person);
          else dialogTree.line.push(person);
        }
        if (op === 'line:pup') return { pup: false };
        if (op === 'line:tree') return dialogTree;
        return { ok: true };
      },
    }[func.name];
    return [{ result: answer ? answer() : null }];
  };
  // 비교견적서가 꼭 드는 구매는 넣기 전에는 올리지 않는다(2026-12-23 사용자 지정: "단일 품목 500만원 이상일 경우 필수로 비교견적을 첨부하도록").
  {
    const total = doc.querySelector('#gongmun [data-key="total"]');
    const before = total.value;
    const put = (v) => { total.value = v; total.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true })); };
    put('5,239,000');
    doc.getElementById('gmWrite').click();
    await settle(80);
    t('비교견적서가 드는 구매(단일 품목 500만원 이상)는 비교견적서를 넣기 전에는 공문 작성을 막는다', () => {
      assert.match(doc.getElementById('gmWriteState').textContent, /^비교견적서가 없습니다 — 품목 「[^」]+」 5,239,000원\(단일 품목 500만원 이상\)은 비교견적서를 첨부해야 합니다/);
      assert.ok(doc.getElementById('gmWriteState').classList.contains('bad'));
      assert.ok(!doc.getElementById('gmWrite').disabled, '고치고 다시 누를 수 있다');
    });
    put(before);
    await settle(20);
  }
  // 빈 곳으로 가는 단추(2026-10-16 사용자 지정: "반드시 들어가야 하는 거면 빈곳을 찾아갈 수 있는 바로가기 버튼을 넣어줘") — 내 이름을 비우고 누르면
  // 관문이 막고(기안자는 꼭 있어야 한다), 상태줄 끝의 단추가 설정 → 일반의 내 이름 칸으로 데려간다. 그 뒤 이름을 되돌리고 진짜 작성으로 간다.
  {
    const name = doc.getElementById('myName');
    const Event = doc.defaultView.Event;
    name.value = '';
    name.dispatchEvent(new Event('change', { bubbles: true }));
    doc.getElementById('gmWrite').click();
    await settle(80);
    t('관문이 막으면 상태줄에 빈 곳으로 가는 단추가 선다 — 내 이름 채우기 → 설정 → 일반의 내 이름 칸(공문 작성 단추 아래 상태 줄에도 같은 까닭과 단추 — 2026-10-23)', () => {
      const status = doc.getElementById('gmStatus');
      assert.match(status.textContent, /^공문을 쓸 수 없습니다 — .*내 이름 칸이 비어 있습니다/);
      const jump = status.querySelector('button.jump[data-jump="preset:me"]');
      assert.ok(jump, '내 이름 단추가 선다');
      assert.equal(jump.textContent, '내 이름 채우기 →');
      // 같은 까닭과 단추가 공문 작성 단추 아래 상태 줄에도 선다(2026-10-23) — 탭 위 상태줄만으로는 단추 근처를 보는 사람이 막힌 줄 몰랐다. 접두("작성 실패 —") 없이 까닭 그대로.
      const under = doc.getElementById('gmWriteState');
      assert.ok(under.classList.contains('bad') && !under.classList.contains('hidden'), '단추 아래 줄이 붉게 보인다');
      assert.match(under.textContent, /^공문을 쓸 수 없습니다 — .*내 이름 칸이 비어 있습니다/);
      assert.ok(under.querySelector('button.jump[data-jump="preset:me"]'), '단추 아래 줄에도 내 이름 단추가 선다');
      assert.ok(doc.getElementById('gmWrite').classList.contains('primary'), '공문 작성이 으뜸 단추로 남는다 — 고치고 다시 누르는 것이 다음 일');
      assert.equal(doc.getElementById('settingsBox').hidden, true, '누르기 전에는 설정이 닫혀 있다');
      jump.click();
      assert.equal(doc.getElementById('settingsBox').hidden, false, '설정이 열린다');
      assert.equal(doc.querySelector('#settingsTabs .set-tab.active')?.dataset.pane, 'general', '일반 갈래');
      assert.equal(doc.activeElement, name, '내 이름 칸에 초점');
      assert.ok(name.classList.contains('jump-flash'), '윤곽선이 켜진다');
      assert.ok(!doc.getElementById('gmWrite').disabled, '작성 잠금은 풀려 있다');
    });
    doc.getElementById('settingsShortcut').click();   // 설정을 닫고
    name.value = '김거화';
    name.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(20);
  }
  doc.getElementById('gmWrite').click();
  await settle(50);
  t('뒤 탭 작성 중에도 화면 탭과 접힘을 바꿀 수 있고 작성 잠금·진행 기록은 유지된다', () => {
    const write = doc.getElementById('gmWrite');
    assert.ok(write.disabled);
    assert.equal(write.textContent, '공문 작성 중…');
    assert.match(doc.getElementById('gmWriteState').textContent, /^작성 중 — 새 공문 창 · 뒤에서 여는 중/, '단추 아래 상태 줄이 지금 단계를 말한다');
    assert.ok(doc.getElementById('gmWriteState').classList.contains('busy'));
    assert.ok(doc.getElementById('gmShowDoc').disabled, '창이 아직 열리지 않았다');
    assert.ok(doc.querySelector('#gmDraftCards [data-dc="add"]').disabled, '쓰는 동안 초안 카드도 잠긴다');
    const progress = doc.getElementById('gmWriteLog').textContent;
    assert.match(progress, /뒤에서 여는 중/);
    doc.getElementById('gmViewDraft').click();
    doc.getElementById('gmWorkspaceToggle').click();
    assert.ok(doc.getElementById('gmWorkspaceBody').hidden);
    doc.getElementById('gmViewDoc').click();
    assert.ok(!doc.getElementById('gmWorkspaceBody').hidden);
    assert.ok(write.disabled);
    assert.equal(doc.getElementById('gmWriteLog').textContent, progress);
  });
  finishOpen();
  for (let i = 0; i < 60 && doc.getElementById('gmWrite').disabled; i++) await settle(100);
  const arg = (name) => ran.find((r) => r.name === name)?.args[0];
  t('공문 작성 — loginbyname 을 거쳐 연구업무추진품의 새 문서를 열고, 본문 틀이 뜨면 차례로 넣는다', () => {
    const url = calls.tabs.at(-1)?.url || '';
    assert.equal(calls.tabs.at(-1)?.active, false, '작성 창은 뒤 탭으로 열린다');
    assert.match(url, /^https:\/\/eclass\.krs\.co\.kr\/RealEANET\/loginbyname\.aspx\?ReturnUrl=/);
    assert.match(decodeURIComponent(url), /DocumentView\.aspx\?FORMID=KR_EA_Research_Task&DOCID=&/);
    const writing = ran.filter((r) => r.name !== 'pageProbe');
    assert.deepEqual(writing.slice(0, 3).map((r) => `${r.name}@${r.frame}`), ['pageJob@3', 'pageFill@3', 'pageBody@3']);
    assert.ok(writing.filter((r) => r.name === 'pageDialog').every((r) => r.frame === 0), '문서설정·결재선은 툴바의 숨은 틀에서 처리한다');
    assert.equal(writing.at(-1).name, 'pageBody');
    assert.equal(writing.at(-1).args[0].check, true, '설정·결재선 입력 뒤 본문이 남았는지 확인한다');
    assert.deepEqual(ran.filter((r) => r.name === 'pageDialog' && r.args[0].startsWith('setting:')).map((r) => r.args[0]),
      ['setting:open', 'setting:ready', 'setting:fill', 'setting:confirm', 'setting:done']);
  });
  t('공문 작성 — 과제는 과제명으로 고르고(팝업 대신 목록), 차수는 목록의 차수, 본문은 편집기 HTML, 문서설정은 Doc No. 8100', () => {
    assert.deepEqual([arg('pageJob').mode, arg('pageJob').name, arg('pageJob').callback], ['picker', PROJECT, 'callBackReturnFromDialog']);
    const fill = Object.fromEntries(arg('pageFill').map((f) => [f.key, f.value]));
    assert.equal(fill.title, doc.getElementById('gmTitle').value);
    assert.equal(fill.degree, '1');
    assert.ok(!('recipient' in fill) && !('reference' in fill), '빈 수신·참조는 건드리지 않는다');
    assert.equal(arg('pageBody').control, 'ctl00_ContentPlaceHolder_Content_EditorControl1');
    assert.match(arg('pageBody').html, /<div style="text-align:center;">------------ 아 {3}래 ------------<\/div>/);
    const setting = ran.find((r) => r.name === 'pageDialog' && r.args[0] === 'setting:fill').args[1];
    assert.deepEqual([setting.docNo, setting.retention, setting.receiver, setting.scopeCode], ['8100', '120', '내부결재', 'YNN']);
    const pressed = ran.filter((r) => r.name === 'pageDialog' && r.args[0] === 'line:press').map((r) => r.args[1]);
    assert.deepEqual(pressed, ['btnAPP', 'btnAGR'], '공문 설정의 과제에는 참조자가 없어 참조 단추를 누르지 않는다(R&D 과제의 YAML 참조자는 뒤의 교육 작성에서)');
    assert.deepEqual(dialogTree, {
      line: [{ name: '김거화', role: '결재' }, { name: '박기도', role: '합의' }, { name: '노길태', role: '결재' }],
      refs: [],
    });
    assert.ok(ran.some((r) => r.name === 'pageDialog' && r.args[0] === 'line:save'), '검증된 결재선은 저장한다');
  });
  t('공문 작성 — 단계마다 기록이 남고(넣은 문서가 없으면 첨부는 건너뜀), 상태 줄은 작성 완료와 임시저장·상신이 사람 몫이라고 말한다', () => {
    assert.ok(!doc.querySelector('#gmDraftCards [data-dc="add"]').disabled, '다 쓰면 초안 카드의 잠금이 풀린다');
    assert.deepEqual([...doc.querySelectorAll('#gmWriteLog li')].map((li) => li.className), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'skip']);
    assert.match(doc.getElementById('gmWriteLog').textContent, /과제\(Job Id\) RND-20-2026/);
    assert.match(doc.getElementById('gmWriteLog').textContent, /결재선\(위임전결\) 전결 팀장/);
    assert.match(doc.getElementById('gmWriteLog').textContent, /첨부 넣은 문서가 없습니다 — 창의 파일첨부로 넣으세요/);
    assert.ok(!ran.some((r) => r.name === 'pageDialog' && r.args[0].startsWith('attach:')), '파일이 없으면 파일첨부 화면을 열지 않는다');
    assert.match(doc.getElementById('gmStatus').textContent, /^뒤 탭에 공문을 썼습니다 — 공문 보기로 열어 확인하고 임시저장 뒤 상신하세요/);
    assert.match(doc.getElementById('gmWriteState').textContent, /^작성 완료 — 문서 HER-2026-000700 · 공문 보기로 창을 열어 임시저장 뒤 상신하세요/);
    assert.ok(doc.getElementById('gmWriteState').classList.contains('ok'));
    assert.match(doc.getElementById('gmSteps').textContent, /공문 작성 연구업무추진품의/);
    assert.ok(!doc.getElementById('gmWrite').disabled);
    assert.equal(doc.getElementById('gmWrite').textContent, '공문 작성');
    assert.ok(doc.getElementById('gmWrite').classList.contains('ghost'), '다 쓰면 공문 보기가 으뜸 단추');
    assert.ok(!doc.getElementById('gmShowDoc').disabled);
    assert.ok(doc.getElementById('gmShowDoc').classList.contains('primary'));
  });
  doc.getElementById('gmViewDraft').click();
  doc.getElementById('gmWorkspaceToggle').click();
  doc.getElementById('gmViewDoc').click();
  doc.getElementById('gmShowDoc').click();
  await settle();
  assert.deepEqual(shownTabs, [[77, { active: true }]], 'UI 탭 이동은 작성 결과 tabId를 덮지 않는다');
  assert.ok(!doc.getElementById('gmShowDoc').disabled, '창이 살아 있으면 단추는 그대로');
  window.chrome.tabs.create = keep.create;
  window.chrome.tabs.update = keep.update;
  window.chrome.scripting.executeScript = keep.exec;

  t('양식 칸 맨 위 메뉴는 [기본] 하나로 시작하고, 이름 칸·지우기는 내 양식에서만', () => {
    assert.deepEqual([...doc.querySelectorAll('#gmTplPick option')].map((o) => [o.value, o.textContent]), [['', '기본']]);
    assert.ok(doc.getElementById('gmTplName').hidden && doc.getElementById('gmTplDel').hidden);
    assert.equal(doc.getElementById('gmTplState').textContent, '구매 · 기본 양식');
  });
  type(doc.getElementById('gmTplTitle'), '[부서구매] {품목요지} 구매 품의');
  t('기본의 제목 틀을 고치면 기본은 그대로 두고 고친 글을 내 양식 1 로 등록해 쓰며, 공문이 곧바로 따라 바뀐다(2026-10-25)', () => {
    assert.equal(doc.getElementById('gmTitle').value, '[부서구매] 34인치 모니터 구매 품의');
    assert.deepEqual([...doc.querySelectorAll('#gmTplPick option')].map((o) => o.textContent), ['기본', '내 양식 1']);
    assert.equal(doc.getElementById('gmTplPick').value, 't1');
    assert.equal(doc.getElementById('gmTplState').textContent, '구매 · 내 양식 1');
    assert.ok(!doc.getElementById('gmTplName').hidden && !doc.getElementById('gmTplDel').hidden);
    assert.equal(doc.getElementById('gmTplName').value, '내 양식 1');
    assert.match(doc.getElementById('gmFormName').textContent, /연구업무추진품의 · 내 양식 1/);
  });
  t('틀에 쓰는 이름은 접지 않고 본문 틀 아래에 무리마다 — 누르면 본문 틀의 커서 자리에 들어간다', () => {
    assert.equal(doc.getElementById('gmVars').closest('details'), doc.getElementById('gmTplBox'), '양식 칸 말고 다른 접힘 안에 있지 않다');
    assert.deepEqual([...doc.querySelectorAll('#gmVars .gm-var-label')].map((n) => n.textContent), ['공통', '구매', '품목마다', '구독마다', '꾸밈']);
    assert.ok(doc.querySelector('#gmVars button[data-ins="{품목요지}"]')?.title.length > 0, '뜻은 툴팁');
    assert.equal(doc.querySelectorAll('#gmVars code.gm-var').length, 3, '{이름:은}·{이름?}·{이름~}(2026-12-14) 은 꼴이라 누르지 않는다');
    const body = doc.getElementById('gmTplBody');
    const was = body.value;
    body.focus();
    body.setSelectionRange(0, 0);
    doc.querySelector('#gmVars [data-ins="{업체}"]').click();
    assert.equal(body.value, `{업체}${was}`);
    assert.equal(doc.getElementById('gmTplPick').value, 't1', '내 양식을 고친다');
    type(body, was);
  });
  doc.getElementById('gmTplView').click();
  t('미리보기 단추는 틀 대신 쓰던 초안의 값으로 채운 제목·본문을 세우고, 본문 틀 단추로 틀로(2026-10-27)', () => {
    const box = doc.getElementById('gmTplBox');
    assert.ok(box.classList.contains('previewing') && !doc.getElementById('gmTplPreview').hidden);
    assert.equal(doc.getElementById('gmTplView').getAttribute('aria-pressed'), 'true');
    assert.equal(doc.getElementById('gmTplEdit').getAttribute('aria-pressed'), 'false');
    doc.getElementById('gmTplView').click();
    assert.ok(box.classList.contains('previewing'), '미리보기를 다시 눌러도 미리보기');
    assert.equal(doc.getElementById('gmTplPreviewTitle').textContent, '[부서구매] 34인치 모니터 구매 품의');
    assert.match(doc.getElementById('gmTplPreviewNote').textContent, /^쓰던 초안으로 채움/);
    assert.ok(!/\{품목요지\}/.test(doc.getElementById('gmTplPreviewBody').textContent), '본문 틀의 이름도 값으로');
    doc.getElementById('gmTplEdit').click();
    assert.ok(!box.classList.contains('previewing') && doc.getElementById('gmTplPreview').hidden);
    assert.equal(doc.getElementById('gmTplEdit').getAttribute('aria-pressed'), 'true');
  });
  doc.getElementById('gmTplAdd').click();
  type(doc.getElementById('gmTplName'), '모니터용');
  t('＋ 는 지금 양식을 복사해 새 양식으로 등록하고 이름 칸에 커서를 둔다 — 이름을 고치면 메뉴·머리가 따라간다', () => {
    assert.deepEqual([...doc.querySelectorAll('#gmTplPick option')].map((o) => o.textContent), ['기본', '내 양식 1', '모니터용']);
    assert.equal(doc.getElementById('gmTplPick').value, 't2');
    assert.equal(doc.getElementById('gmTplState').textContent, '구매 · 모니터용');
    assert.equal(doc.getElementById('gmTplTitle').value, '[부서구매] {품목요지} 구매 품의', '내 양식 1 을 복사');
  });
  const pickTpl = (id) => { const s = doc.getElementById('gmTplPick'); s.value = id; s.dispatchEvent(new window.Event('change', { bubbles: true })); };
  pickTpl('');
  t('메뉴에서 [기본] 을 고르면 레시피의 틀로 공문이 다시 서고, 내 양식은 메뉴에 남는다', () => {
    assert.equal(doc.getElementById('gmTitle').value, '34인치 모니터 구매 품의');
    assert.equal(doc.getElementById('gmTplState').textContent, '구매 · 기본 양식');
    assert.ok(doc.getElementById('gmTplName').hidden && doc.getElementById('gmTplDel').hidden);
    assert.equal(doc.querySelectorAll('#gmTplPick option').length, 3);
  });
  pickTpl('t2');
  doc.getElementById('gmTplDel').click();
  t('지우기는 두 번 — 처음엔 붉어지기만 한다', () => {
    assert.ok(doc.getElementById('gmTplDel').classList.contains('armed'));
    assert.equal(doc.querySelectorAll('#gmTplPick option').length, 3);
  });
  doc.getElementById('gmTplDel').click();
  await ta('두 번째에 지우고 쓰던 것이면 기본으로 — 내 양식은 갈래마다 저장소에 { pick, list } 로 남는다', async () => {
    assert.deepEqual([...doc.querySelectorAll('#gmTplPick option')].map((o) => o.textContent), ['기본', '내 양식 1']);
    assert.equal(doc.getElementById('gmTplPick').value, '');
    pickTpl('t1');
    assert.equal(doc.getElementById('gmTitle').value, '[부서구매] 34인치 모니터 구매 품의');
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(store.gongmunTemplates.purchase.pick, 't1');
    assert.deepEqual(store.gongmunTemplates.purchase.list.map((t) => [t.id, t.name, t.title]), [['t1', '내 양식 1', '[부서구매] {품목요지} 구매 품의']]);
  });
  type(doc.getElementById('gmBody'), '직접 고친 본문');
  doc.getElementById('gmViewDraft').click();
  doc.getElementById('gmWorkspaceToggle').click();
  type(field('use'), '다른 용도');
  t('본문을 직접 고치면 위 칸을 바꿔도 그대로 두고, 양식으로 다시 만들기로 되돌린다', () => {
    assert.ok(doc.getElementById('gmWorkspaceBody').hidden, '입력 갱신은 접힘을 유지한다');
    doc.getElementById('gmViewDoc').click();
    assert.equal(doc.getElementById('gmBody').value, '직접 고친 본문');
    assert.ok(!doc.getElementById('gmEdited').classList.contains('hidden'));
    doc.getElementById('gmRegen').click();
    assert.match(doc.getElementById('gmBody').value, /바\. 용도 : 다른 용도/);
  });

  t('공문 설정의 과제 줄에 과제 내용 칸이 있다 — 사유를 쓰는 근거', () => {
    assert.equal(doc.querySelector('#gmProjList textarea[data-k="content"]')?.getAttribute('aria-label'), '과제 내용');
  });
  doc.querySelector('#gmFields [data-act="reason"]').click();
  await settle();
  t('Claude 가 없으면 "과제 내용으로 쓰기" 는 까닭을 말하고 사유 칸은 그대로다', () => {
    assert.match(doc.getElementById('gmStatus').textContent, /사유를 쓰지 못했습니다/);
    assert.match(field('reason').value, /대화면이 필요함/);
  });

  doc.querySelector('#gmKinds [data-kind="trip"]').click();
  t('출장도 같은 문서 넣는 곳 — 머리말만 다르고, 전체·부분 캡처 단추·문서 없이 쓰기가 선다', () => {
    assert.ok(!doc.getElementById('gmIntake').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmDropLead').textContent, '행사·회의 안내문이나 초청장을 넣으세요');
    assert.ok(doc.querySelector('#gmCapture .wp-open'), '웹페이지 캡처 단추');
    assert.ok(!doc.getElementById('gmManual').hidden);
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.match(doc.getElementById('gmTplTitle').value, /출장 품의/);
  });
  doc.getElementById('gmManual').click();
  await settle();
  t('출장 — 문서 없이 쓰면 출장 칸(읽은 칸은 접힘, 출장목적·출장사유는 펼침)이 서고 과제·결재선은 다른 갈래와 같다', () => {
    assert.ok(!doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.deepEqual([...doc.querySelectorAll('#gmMoreFields [data-key]')].map((n) => n.dataset.key), ['place', 'from', 'to', 'who', 'cost', 'division', 'account']);
    assert.deepEqual([...doc.querySelectorAll('#gmFields [data-key]')].map((n) => n.dataset.key), ['purpose', 'reason']);
    assert.equal(field('who').value, '김거화');
    assert.equal(doc.querySelector('#gmPick .gm-pick.active').textContent, PROJECT);
    assert.match(doc.getElementById('gmLine').textContent, /기안자김거화→합의자박기도과제책임자→결재자노길태부서장/);
    assert.match(doc.getElementById('gmNeed').textContent, /출장지 · 출장기간 · 예상경비 · 출장목적 · 출장사유/);
  });
  type(field('place'), '대전(한국기계연구원)');
  type(field('from'), '2026-10-20');
  type(field('to'), '2026-10-21');
  type(field('cost'), '300,000');
  type(field('purpose'), '실증 시험 참관');
  type(field('reason'), '과제 실증 시험 결과 확인에 필요함');
  t('출장 — 양식대로 제목·본문(출장 내용 · 출장사유 · ※ 첨부 행사 안내문)이 만들어진다', () => {
    assert.ok(!doc.getElementById('gmDoc').classList.contains('hidden'));
    assert.equal(doc.getElementById('gmTitle').value, `${PROJECT} 수행을 위한 출장 품의`);
    const body = doc.getElementById('gmBody').value;
    assert.match(body, /나\. 출장 내용\n {4}\(1\) 출 장 지 : 대전\(한국기계연구원\)\n {4}\(2\) 출장기간 : 2026\. 10\. 20\. ~ 2026\. 10\. 21\. \(2일\)\n {4}\(3\) 출 장 자 : 김거화\n {4}\(4\) 출장목적 : 실증 시험 참관\n {4}\(5\) 출장사유 : 과제 실증 시험 결과 확인에 필요함\n {4}\(6\) 예상경비 : 300,000원\n {4}\(7\) 예산계정 : 연구활동비\(국내여비\)/);
    assert.match(body, /※ 첨 부\n {4}1\. 행사 안내문 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSteps').textContent, /첨부 행사 안내문/);
  });

  // 외부활동 = 외부강의등 신고서(2026-10-15 사용자 지정: "외부활동이 외부강의등 신고서인데 이 양식대로 작성하도록") — 같은 문서 넣는 곳, 요청 공문을 읽는다.
  doc.querySelector('#gmKinds [data-kind="outside"]').click();
  t('외부활동도 같은 문서 넣는 곳 — 요청 공문을 넣으라고 하고, 양식은 외부강의등 신고서(제목도 그대로)', () => {
    assert.ok(!doc.getElementById('gmIntake').classList.contains('hidden'));
    assert.equal(doc.getElementById('gmDropLead').textContent, '요청 공문·메일을 넣으세요', '구매·교육처럼 한 줄(2026-10-15)');
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.equal(doc.getElementById('gmTplForm').value, 'KR_Outside_Lecture_Report');
    assert.deepEqual([...doc.querySelectorAll('#gmTplForm option')].map((o) => o.value), ['KR_EA_Research_Task', 'KR_Outside_Lecture_Report', 'KR_EA_Form2', '']);
    assert.equal(doc.getElementById('gmTplTitle').value, '외부강의등 신고서');
    assert.match(doc.getElementById('gmTplBody').value, /■ 신 고 자 : \{기안자\}/);
  });
  doc.getElementById('gmManual').click();
  await settle();
  t('외부활동 — 문서 없이 쓰면 신고서 칸이 서고(읽은 칸은 접힘, 직급·당월 누적·당해 연도 누적·비고는 펼침), 시각 칸은 time, 남은 것은 신고서의 필수 칸', () => {
    assert.ok(!doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.deepEqual([...doc.querySelectorAll('#gmMoreFields [data-key]')].map((n) => n.dataset.key),
      ['org', 'representative', 'contact', 'contactTel', 'subject', 'place', 'from', 'to', 'start', 'end', 'hours', 'mins', 'fee', 'expenses']);
    assert.deepEqual([...doc.querySelectorAll('#gmFields [data-key]')].map((n) => n.dataset.key), ['rank', 'monthCount', 'yearTotal', 'note']);
    assert.deepEqual([field('start').type, field('from').type, field('hours').getAttribute('inputmode')], ['time', 'date', 'numeric']);
    const need = doc.getElementById('gmNeed').textContent;
    assert.match(need, / 기관명 · 대표자 · 담당부서\(담당자\) · 담당자 연락처 · 주제 · 장소 · 시작일 · 시작 시간 · 종료 시간 · 총 시간 · 사례금 총액 · 직급 · 당월 누적 · 당해 연도 누적 합계$/);
    assert.ok(!/과제/.test(need), `과제는 묻지 않는다 — ${need}`);
    assert.equal(doc.getElementById('gmAgent').classList.contains('hidden'), false, '사유 칸이 없는 갈래에도 에이전트 칸은 선다 — 모든 칸을 고친다(2026-12-23)');
  });
  t('외부활동 — 과제를 고르지 않는다(과제 줄·과제 목록·과제 기본 내용 없음), 결재선은 합의 없이 담당 → 팀장', () => {
    assert.ok(doc.getElementById('gmProjBar').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmProjects').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmProjLabel').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmProjInfo').classList.contains('hidden'));
    assert.ok(!/합의자/.test(doc.getElementById('gmLine').textContent), doc.getElementById('gmLine').textContent);
    assert.match(doc.getElementById('gmLine').textContent, /^기안자김거화→결재자노길태/);
  });
  type(field('org'), '부산대학교');
  type(field('representative'), '차정인');
  type(field('contact'), '조선해양공학과(김철수)');
  type(field('contactTel'), '0515101234');
  type(field('subject'), 'MVDC 차단기 기술 특강');
  type(field('from'), '2026-11-05');
  type(field('place'), '부산대학교 공학관');
  type(field('start'), '14:00');
  type(field('end'), '16:30');
  t('외부활동 — 시작·종료 시간을 적으면 총 시간이 저절로 서고, 고치면 그 값이 남는다', () => {
    assert.deepEqual([field('hours').value, field('mins').value], ['2', '30']);
    type(field('hours'), '3');
    type(field('end'), '17:00');
    assert.deepEqual([field('hours').value, field('mins').value], ['3', '30'], '고친 총 시간은 다시 셈하지 않는다');
  });
  t('외부활동 — 공문 탭은 제목(외부강의등 신고서)과 넣을 칸의 미리보기(고칠 수 없음), 작성 차례는 신고서 칸', () => {
    assert.ok(!doc.getElementById('gmDoc').classList.contains('hidden'));
    assert.equal(doc.getElementById('gmFormName').textContent, '외부강의등 신고서');
    assert.equal(doc.getElementById('gmTitle').value, '외부강의등 신고서');
    const body = doc.getElementById('gmBody');
    assert.ok(body.readOnly);
    assert.equal(doc.querySelector('label[for="gmBody"]').textContent, '외부강의등 신고서에 넣을 칸 (미리보기)', '말은 폼의 이름으로(칸이 정해진 폼이면 어느 것이든)');
    assert.match(body.value, /■ 요 청 인 : 부산대학교 {2}\(대표자 차정인\)\n {4}담당부서\(담당자\) : 조선해양공학과\(김철수\) {2}☎ 0515101234/);
    assert.match(body.value, /■ 일 {4}시 : 2026\. 11\. 5\. \(1일\) {2}14:00 ~ 17:00\n {4}총 시 간 : 3시간 30분/);
    assert.match(body.value, /※ 첨 부\n {4}1\. 요청 공문 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSteps').textContent, /공문 작성 외부강의등 신고서 — 제목 · 외부강의등 신고서 칸 · 문서설정 · 결재선을 창에 넣습니다/);
    assert.match(doc.getElementById('gmSetState').textContent, /^전결 팀장 · 보존 3년 · .* · 키워드 외부활동$/, '보존 3년(지난 신고서)·검색 키워드 외부활동');
  });

  // 공문 이력(2026-10-11 사용자 지정: "출장·근태 이력처럼 공문 이력을 … 시스템이 공문을 검색해서 읽어 와야지") — 이 boot 는 네트워크가 막혀 있어 읽지 못한다.
  // 읽는 흐름(카드·사례비 누계)은 아래 "공문 탭 — 공문 이력" 이 본다.
  await settle(80);
  t('외부활동 — 작성 내용 탭에 사례비 누계 줄이 서고, 공문 이력을 읽지 못하면 그렇다고 말한다(손으로 적는 장부는 없다)', () => {
    const sum = doc.getElementById('gmFeeSum');
    assert.ok(!sum.classList.contains('hidden'));
    assert.equal(sum.closest('#gmDraft'), doc.getElementById('gmDraft'), '누계 줄은 작성 내용 탭에');
    assert.match(sum.textContent, /^사례비 누계공문 이력을 읽지 못했습니다 — .+이번 사례비 없음이력$/);
    assert.equal(doc.getElementById('gmOutsideBox'), null, '손으로 적는 사례비 장부 칸은 없다');
    const box = doc.getElementById('gmHistBox');
    assert.ok(box && !box.classList.contains('hidden'), '공문 이력 칸은 모든 갈래에서 선다');
    assert.ok(box.compareDocumentPosition(doc.getElementById('gmWorkspace')) & window.Node.DOCUMENT_POSITION_PRECEDING, '작업 카드 아래');
    assert.ok(box.compareDocumentPosition(doc.getElementById('gmTplBox')) & window.Node.DOCUMENT_POSITION_PRECEDING, '양식 아래(2026-10-26 — 양식이 공문 이력 위)');
    assert.equal(doc.getElementById('gmHistState').textContent, '읽지 못했습니다');
    assert.ok(doc.getElementById('gmHistNote').textContent.length > 0);
    assert.ok((store.activityLog || []).some((e) => e.kind === 'gongmun' && /공문 이력 읽기 실패/.test(e.text)));
  });
  type(field('fee'), '300,000');
  t('이번 사례비를 적으면 누계 줄에 보인다(지금까지는 이력을 읽어야 안다)', () => assert.match(doc.getElementById('gmFeeSum').textContent, /이번 300,000원이력$/));
  doc.querySelector('#gmFeeSum [data-act="ledger"]').click();
  await settle(80);
  t('누계 줄의 이력 단추는 공문 이력 칸을 편다', () => assert.ok(doc.getElementById('gmHistBox').open));
  doc.querySelector('#gmKinds [data-kind="trip"]').click();
  t('다른 갈래로 가면 누계 줄은 숨고 공문 이력 칸은 남는다', () => {
    assert.ok(doc.getElementById('gmFeeSum').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmHistBox').classList.contains('hidden'));
  });
  await settle(500);   // 저장 타이머가 다음 boot 의 전역 chrome 으로 넘어가지 않게 한다.
}

console.log('공문 탭 — 화면 탭·접힘 저장 복원');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const saved = {
    mode: 'gongmun', gongmunKind: 'edu', myName: '김거화',
    gongmunView: { tab: 'doc', evidenceOpen: false, workspaceOpen: false },
    gongmunDraft: { edu: {
      draft: { ...blankDraft('edu', { me: '김거화' }), course: '저장한 교육', from: '2026-10-20', to: '2026-10-21', fee: 37120 },
      source: { label: '직접 입력' }, title: '직접 고친 제목', body: '직접 고친 공문', rank: '소장', setting: { docNo: '8100' },
    } },
  };
  const { window, store } = await boot(saved);
  const doc = window.document;
  t('저장 초안을 열면 공문 선택과 두 접힘을 복원하고 직접 고친 내용·문서설정을 유지한다', () => {
    assert.ok(!doc.getElementById('gmWorkspace').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmEvidenceBody').hidden);
    assert.ok(doc.getElementById('gmWorkspaceBody').hidden);
    assert.equal(doc.getElementById('gmViewDoc').getAttribute('aria-selected'), 'true');
    assert.ok(doc.getElementById('gmDraft').hidden);
    assert.ok(!doc.getElementById('gmDoc').hidden);
    assert.ok(doc.getElementById('gmReadView').hidden);
    assert.ok(!doc.getElementById('gmWorkspaceBody').classList.contains('compare'), '사이드패널은 두 칸으로 나누지 않는다');
    assert.equal(doc.getElementById('gmTitle').value, '직접 고친 제목');
    assert.equal(doc.getElementById('gmBody').value, '직접 고친 공문');
    assert.equal(doc.getElementById('gmRank').value, '소장');
    assert.equal(doc.getElementById('gmDocNoOne').value, '8100');
  });
  doc.getElementById('gmViewDraft').click();
  doc.getElementById('gmEvidenceToggle').click();
  doc.getElementById('gmWorkspaceToggle').click();
  await ta('화면 변경은 초안을 바꾸지 않고 별도의 UI 키에 저장된다', async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.deepEqual(store.gongmunView, { tab: 'draft', evidenceOpen: true, workspaceOpen: false });
    assert.equal(store.gongmunDraft.edu.body, '직접 고친 공문');
  });
}

console.log('공문 탭 — 구매: 구독 품의(2026-12-23 사용자 지정: "구매에 구독을 넣고 구매 공문 작성할 수 있도록 … 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산")');
{
  const { window, store, wired } = await boot({ mode: 'gongmun', myName: '김거화' });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const fire = (node, type) => node.dispatchEvent(new window.Event(type, { bubbles: true }));
  const pick = (sel, value) => { const node = doc.querySelector(sel); node.value = value; fire(node, 'change'); };
  const type = (sel, value) => { const node = doc.querySelector(sel); node.value = value; fire(node, 'input'); fire(node, 'change'); };
  await settle();
  t('구독 품의 쓰기 단추는 구매 갈래의 넣는 곳에만 선다', () => {
    assert.ok(wired.get('gmSubStart')?.has('click'));
    for (const type of ['input', 'change', 'click']) assert.ok(wired.get('gmSubs')?.has(type), `gmSubs 에 ${type}`);
    assert.ok(!doc.getElementById('gmSubStart').hidden);
    assert.ok(doc.getElementById('gmSubs').classList.contains('hidden'), '초안이 없으면 구독 칸은 숨는다');
    doc.querySelector('#gmKinds [data-kind="edu"]').click();
    assert.ok(doc.getElementById('gmSubStart').hidden, '교육 갈래에는 없다');
    doc.querySelector('#gmKinds [data-kind="purchase"]').click();
    assert.ok(!doc.getElementById('gmSubStart').hidden);
  });
  t('구매를 고르면 갈래 줄 바로 아래에 구독 메뉴가 선다 — 다른 갈래·검색에는 없다(2026-12-23 사용자 지정: "구매 누르면 구독이라는 메뉴가 안나오냐")', () => {
    const menu = () => doc.querySelector('#gmKinds .gm-subkind-row [data-gm-sub]');
    assert.equal(menu()?.textContent, '구독');
    assert.equal(menu().getAttribute('aria-pressed'), 'false');
    doc.querySelector('#gmKinds [data-kind="edu"]').click();
    assert.equal(menu(), null, '교육 갈래에는 없다');
    doc.querySelector('#gmKinds [data-kind="purchase"]').click();
    assert.ok(menu());
  });
  doc.getElementById('gmSubStart').click();
  await settle();
  t('누르면 빈 초안이 서고 작성 내용 탭의 구독 칸이 펴져 첫 줄이 내 이름으로 선다', () => {
    assert.ok(doc.getElementById('gmSubStart').hidden);
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmDraft').hidden);
    assert.ok(!doc.getElementById('gmSubs').classList.contains('hidden'));
    assert.ok(doc.querySelector('#gmSubs details').open);
    assert.equal(doc.querySelector('#gmSubs [data-i="0"] [data-k="user"]').value, '김거화');
    assert.match(doc.querySelector('#gmSubs .gm-subs-book').textContent, /기본.*9건/);
  });
  pick('#gmSubs [data-i="0"] [data-k="servicePick"]', 'ChatGPT');
  type('#gmSubs [data-i="0"] [data-k="months"]', '6');
  type('#gmSubs [data-i="0"] [data-k="rank"]', '책임연구원');
  await settle();
  t('서비스사·플랜·기간·직급을 넣으면 품목 표·합계·품목 요지·구매처와 공문 제목·본문이 셈한 값으로 선다', () => {
    assert.equal(doc.querySelector('#gmSubs [data-total]').textContent, '합계 954,000원');
    assert.equal(doc.querySelector('#gongmun [data-key="total"]').value, '954,000');
    assert.equal(doc.querySelector('#gongmun [data-key="gist"]').value, 'ChatGPT Pro 100 구독');
    assert.equal(doc.querySelector('#gongmun [data-key="vendor"]').value, 'OpenAI 웹페이지', '구독의 구매처는 서비스사 뒤에 웹페이지(2026-12-23)');
    assert.match(doc.getElementById('gmItems').textContent, /ChatGPT Pro 100 구독.*사용자 김거화 책임연구원 · 6개월 · 월 159,000원 · 부가세 포함.*954,000원/);
    assert.equal(doc.getElementById('gmTitle').value, 'ChatGPT Pro 100 구독 구매 품의');
    // 구독 품의의 본문 — 구독 플랜·사용자·사용 기간·구매 금액, '아래' 의 항목은 한 단계 들여 쓴다(2026-12-23 사용자 지정: "구매 공문에서 템플릿을 이렇게 수정해줘" · "앞 공간에 탭을 하나씩 넣어줘").
    assert.match(doc.getElementById('gmBody').value, / {4}나\. 구매 내역\n {8}\(1\) 구독 플랜 : ChatGPT Pro 100 구독\n {12}- 사용자 : 김거화 책임연구원\n {12}- 사용 기간 : 6개월\n {12}- 구매 금액 : 954,000원\(월 159,000원, 부가세 포함\)\n {4}다\. 구매금액 : 954,000원 \(VAT 포함\)\n {4}라\. 구매처 : OpenAI 웹페이지\n/);
    assert.doesNotMatch(doc.getElementById('gmBody').value, /구매품 :/);
    assert.ok(doc.getElementById('gmLimit').classList.contains('hidden'), '1,000만원 이하라 한도에 걸리지 않는다');
  });
  doc.querySelector('#gmSubs [data-act="sub-add"]').click();
  pick('#gmSubs [data-i="1"] [data-k="servicePick"]', 'Claude');
  pick('#gmSubs [data-i="1"] [data-k="planPick"]', 'Max\u0001month');
  type('#gmSubs [data-i="1"] [data-k="months"]', '12');
  await settle();
  t('외화 플랜을 더하면 환율을 적을 때까지 합계를 셈하지 못해 공문이 서지 않는다 — 한도 알림은 띄우지 않는다', () => {
    assert.ok(doc.querySelector('#gmSubs [data-sub="rate"]'));
    assert.equal(doc.querySelector('#gongmun [data-key="total"]').value, '');
    assert.ok(doc.getElementById('gmViewDoc').disabled);
    assert.ok(doc.getElementById('gmLimit').classList.contains('hidden'), '합계를 모를 때의 한도 알림은 뺐다(2026-12-24)');
    assert.match(doc.querySelector('#gmSubs [data-i="1"] [data-amount]').textContent, /환율 없음\(USD\)/);
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true', '구독 줄을 적는 중에는 읽은 내용 탭으로 옮기지 않는다 — 환율 칸이 작성 내용 탭에 있다');
  });
  type('#gmSubs [data-sub="rate"]', '1450');
  await ta('환율을 적으면 두 줄을 함께 셈하고, 초안의 구독 줄·환율과 마지막 환율이 저장된다', async () => {
    await settle(480);
    // 달러로 내는 줄이 있으면 내는 화폐대로 병기하고, 줄 아래에 월 합계·연 합계·합계가 선다(2026-12-23 사용자 지정: "달러로 받는다면 병기해주고, 월/년단위 합계도 표기해줘").
    assert.equal(doc.querySelector('#gmSubs [data-total]').textContent, '합계 2,868,000원 ($1,320 + 954,000원)');
    assert.deepEqual([...doc.querySelector('#gmSubs [data-sums]').children].map((n) => n.textContent),
      ['월 합계 318,500원 ($110 + 159,000원)', '연 합계 3,822,000원 ($1,320 + 1,908,000원)', '합계 2,868,000원 ($1,320 + 954,000원)']);
    assert.match(doc.getElementById('gmItems').textContent, /Claude Max 구독.*12개월 · 월 \$110 · 합계 \$1,320 · 환율 1,450원\/USD/);
    assert.equal(doc.querySelector('#gongmun [data-key="total"]').value, '2,868,000');
    assert.equal(doc.getElementById('gmTitle').value, 'ChatGPT Pro 100·Claude Max 구독 구매 품의');
    assert.ok(doc.getElementById('gmLimit').classList.contains('hidden'));
    const kept = store.gongmunDraft.purchase.draft;
    assert.deepEqual(kept.subs.map((l) => `${l.service} ${l.plan} ${l.months} ${l.user} ${l.rank}`), ['ChatGPT Pro 100 6 김거화 책임연구원', 'Claude Max 12 김거화 책임연구원'], '＋ 구독 줄로 더한 줄도 내 이름·직급으로 선다(2026-12-26)');
    assert.equal(kept.fxRate, 1450);
    assert.equal(kept.items.length, 2);
    assert.equal(store.gongmunSubPlans.rate, 1450);
    assert.deepEqual(store.gongmunSubPlans.people, { 김거화: '책임연구원' });
    assert.equal(doc.querySelector('#gmKinds [data-gm-sub]').getAttribute('aria-pressed'), 'true', '구독 줄이 있는 초안이면 구독 메뉴가 켜진다');
  });
  // 2026-12-23 사용자 지정: "사용자를 넣으면 기안자랑 사용자가 같지 않으면 참조로 사용자를 넣어줘"
  const refsOf = () => doc.querySelector('#gmLine .gm-refs')?.textContent || '';
  t('구독 사용자가 기안자뿐이면 결재선에 참조자가 없다', () => assert.equal(refsOf(), ''));
  type('#gmSubs [data-i="1"] [data-k="user"]', '윤세웅');
  await settle();
  t('구독 줄에 기안자가 아닌 사용자를 적으면 결재선의 참조자로 선다 — 문서설정의 참조자 칸에도 구독 사용자라고 보인다', () => {
    assert.match(refsOf(), /^참조자? ?윤세웅$|윤세웅$/);
    assert.match(doc.getElementById('gmLineRefs').textContent, /윤세웅\(구독 사용자\)/);
  });
  type('#gmSubs [data-i="1"] [data-k="user"]', '김거화');
  await settle();
  t('사용자를 기안자로 바꾸면 참조에서 빠진다', () => {
    assert.equal(refsOf(), '');
    assert.doesNotMatch(doc.getElementById('gmLineRefs').textContent, /윤세웅/);
  });
}

console.log('공문 탭 — 구매: 초안이 이미 있어도 구독 메뉴로 구독 칸에 간다(2026-12-23 사용자 지정: "근데 구매 누르면 구독이라는 메뉴가 안나오냐")');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  // 견적서로 읽은 초안(품목이 있다)을 공문 탭에 접어 둔 채 — 구독 품의 쓰기 단추는 숨고 구독 칸은 작성 내용 탭 안에 접혀 있다.
  const read = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화',
    gongmunView: { tab: 'read', evidenceOpen: false, workspaceOpen: false },
    gongmunDraft: { purchase: {
      draft: { ...blankDraft('purchase', { me: '김거화' }), gist: '노트북', vendor: '가나상사', total: 1200000, items: [{ name: '노트북', qty: 1, unit: '대', amount: 1200000 }] },
      source: { label: '견적서 · 가나상사' }, title: '노트북 구매 품의', body: '본문',
    } },
  });
  const doc = read.window.document;
  await settle();
  t('초안이 있으면 구독 품의 쓰기는 숨지만 구독 메뉴는 그대로 선다', () => {
    assert.ok(doc.getElementById('gmSubStart').hidden);
    assert.ok(doc.querySelector('#gmKinds [data-gm-sub]'));
    assert.ok(!doc.querySelector('#gmSubs details')?.open, '줄이 없는 구독 칸은 접혀 있다');
  });
  doc.querySelector('#gmKinds [data-gm-sub]').click();
  await settle();
  t('누르면 작성 내용 탭의 구독 칸이 펴진다 — 읽은 품목은 지우지 않고 줄은 사용자가 더한다', () => {
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true');
    assert.ok(doc.querySelector('#gmSubs details').open);
    assert.equal(doc.querySelectorAll('#gmSubs [data-i]').length, 0);
    assert.ok(doc.querySelector('#gmSubs [data-act="sub-add"]'));
    assert.match(doc.getElementById('gmItems').textContent, /노트북/);
    assert.equal(doc.querySelector('#gongmun [data-key="total"]').value, '1,200,000');
  });
  // 문서 없이 쓴 빈 초안(품목이 없다) — 누르면 첫 줄까지 선다.
  const blank = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화',
    gongmunDraft: { purchase: { draft: blankDraft('purchase', { me: '김거화' }), source: { label: '직접 입력' }, title: null, body: null } },
  });
  await settle();
  blank.window.document.querySelector('#gmKinds [data-gm-sub]').click();
  await settle();
  t('품목이 없는 초안이면 첫 줄이 내 이름으로 선다', () => {
    assert.ok(blank.window.document.querySelector('#gmSubs details').open);
    assert.equal(blank.window.document.querySelector('#gmSubs [data-i="0"] [data-k="user"]').value, '김거화');
  });
}

console.log('공문 탭 — 구매: 구독 줄의 서비스에 맞춰 요금제 화면이 첨부된다(2026-12-23 사용자 지정: "플랜도 캡쳐해서 갖어와서 첨부로 넣어줘야지 … 기본적으로 플랜에 대한 캡쳐를 가지고 있어야지")');
{
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  // 확장 폴더의 요금제 그림(레시피 captures)만 읽힌다 — 그 밖의 네트워크는 막힌 그대로.
  const fetchImpl = async (url) => {
    if (!/^chrome-extension:\/\/test\/recipes\/.*\/subscription\/[a-z0-9-]+\.png$/.test(String(url))) throw new Error('offline');
    const name = String(url).split('/').pop();
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(`PNG:${name}`).buffer };
  };
  const { window, store } = await boot({ mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화' }, { fetchImpl });
  const doc = window.document;
  const fire = (node, type) => node.dispatchEvent(new window.Event(type, { bubbles: true }));
  const pick = (sel, value) => { const node = doc.querySelector(sel); node.value = value; fire(node, 'change'); };
  await settle();
  doc.querySelector('#gmKinds [data-gm-sub]').click();
  await settle();
  t('구독 칸에 요금제 가져오기 칸(서비스 이름·주소·파일 경로)이 선다', () => {
    assert.ok(doc.querySelector('#gmSubs [data-sub="ask"]'));
    assert.ok(doc.querySelector('#gmSubs [data-act="sub-fetch"]'));
  });
  pick('#gmSubs [data-i="0"] [data-k="servicePick"]', 'ChatGPT');
  await ta('ChatGPT 줄이면 기본 요금제 화면 두 장이 요금제 화면으로 첨부되고 초안과 함께 저장된다', async () => {
    await settle(520);
    const attach = store.gongmunDraft.purchase.draft.attach;
    assert.deepEqual(attach, [{ label: '구독 요금제(플랜)', files: ['요금제_ChatGPT_2026-12-23_1.png', '요금제_ChatGPT_2026-12-23_2.png'] }]);
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 구독 요금제\(플랜\) 2장/);
    assert.match(doc.querySelector('#gmSubs .gm-subs-shots').textContent, /ChatGPT.*기본 · 2026-12-23 · 2장/);
    assert.match(doc.getElementById('gmBody').value, /※ 첨 부\n {4}1\. 구독 요금제\(플랜\) 1부\. {2}끝\.$/, '공문 본문의 첨부 줄에 든다 — 이름은 구독 요금제(플랜)(2026-12-23 사용자 지정: "첨부파일 이름도 이렇게 바꿔줘")');
  });
  pick('#gmSubs [data-i="0"] [data-k="servicePick"]', 'Claude');
  await ta('서비스를 Claude 로 바꾸면 ChatGPT 화면은 빠지고 Claude 화면이 든다', async () => {
    await settle(520);
    assert.deepEqual(store.gongmunDraft.purchase.draft.attach, [{ label: '구독 요금제(플랜)', files: ['요금제_Claude_2026-12-23.png'] }]);
  });
  doc.querySelector('#gmSubs [data-act="sub-del"]').click();
  await ta('구독 줄을 지우면 요금제 화면도 첨부에서 빠진다', async () => {
    await settle(520);
    assert.ok(!(store.gongmunDraft.purchase.draft.attach || []).some((a) => a.label === '구독 요금제(플랜)'));
  });
}

console.log('공문 탭 — 읽은 파일이 남지 않은 초안은 첨부 없이 쓰지 않는다(2026-10-27 사용자 지정: "교육내용의 경우 첨부파일이 작성이 안되네. 공문에 실제 올라가지도 않고")');
{
  const { blankDraft } = await import('../src/gongmun.js');
  // 파일을 남기기 전에 읽고 패널을 다시 연 초안 — 첨부 목록에는 이름이 있는데 파일 보관함(IndexedDB)에는 없다(jsdom 에는 보관함이 없다).
  const { window, calls } = await boot({
    mode: 'gongmun', gongmunKind: 'edu', myName: '김거화',
    gongmunView: { tab: 'doc', evidenceOpen: false, workspaceOpen: false },
    gongmunDraft: { edu: {
      draft: {
        ...blankDraft('edu', { me: '김거화' }), course: '클로드 코드 완벽 마스터', provider: '인프런', fee: 198000,
        attach: [{ label: '교육 견적서', files: ['견적서_가격부분_2026-10-27.png'] }, { label: '교육 내용', files: ['화면캡처_inflearn.com_2026-10-27_2.png'] }],
      },
      source: { label: '교육 안내문 · 인프런' }, title: '과제 수행을 위한 온라인교육 품의', body: '본문',
    } },
  });
  const doc = window.document;
  const settle = (ms) => new Promise((r) => setTimeout(r, ms));
  doc.getElementById('gmWrite').click();
  await settle(50);
  t('빠진 문서를 적고 멈춘다 — 새 공문 창을 열지 않는다', () => {
    assert.match(doc.getElementById('gmWriteState').textContent, /읽은 문서의 파일이 남아 있지 않아 교육 견적서·교육 내용을\(를\) 첨부할 수 없습니다 — 문서를 다시 넣으면 첨부까지 넣습니다/);
    assert.match(doc.getElementById('gmStatus').textContent, /교육 견적서·교육 내용/);
    assert.equal(doc.getElementById('gmWrite').textContent, '공문 작성');
    assert.equal(calls.tabs.filter((x) => /RealEANET/i.test(x.url || '')).length, 0);
  });
  t('두 상태 줄 끝에 문서 넣는 곳으로 가는 단추', () => {
    for (const id of ['gmWriteState', 'gmStatus']) assert.equal(doc.querySelector(`#${id} [data-jump="input:attach"]`)?.textContent, '첨부 채우기 →', id);
  });
  await settle(500);
}

console.log('공문 탭 — 비교작성 탭(2026-10-09 사용자 지정: "비교작성은 사이드패널이 아니라 크롬 탭에", "사이드 패널에서 비교하지 말라고")');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const { window, store, calls } = await boot({
    mode: 'room', gongmunKind: 'purchase', myName: '김거화',
    gongmunView: { tab: 'doc', evidenceOpen: false, workspaceOpen: false },
    gongmunDraft: { edu: {
      draft: { ...blankDraft('edu', { me: '김거화' }), course: '저장한 교육', from: '2026-10-20', to: '2026-10-21', fee: 37120, purpose: '설계 역량', reason: '과제에 필요함' },
      source: { label: '직접 입력' },
    } },
  }, { search: '?compare=edu' });
  const doc = window.document;
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  /** 다른 창(사이드패널)이 저장소에 쓴 것을 흉내 낸다 — 리스너를 직접 부른다. */
  const remote = (changes, area = 'local') => { for (const fn of calls.storageListeners) fn(changes, area); };
  const panelDraft = (patch) => ({ ...store.gongmunDraft, by: 'panel', edu: { ...store.gongmunDraft.edu, draft: { ...store.gongmunDraft.edu.draft, ...patch } } });
  t('?compare=갈래 로 열리면 공문 탭 하나만 — 머리의 도구·탭 줄·말로 찾기·날짜 격자·현황·설정은 숨고, 사이트는 두드리지 않고, 저장된 모드도 안 바꾼다', () => {
    assert.ok(doc.body.classList.contains('compare-tab'));
    assert.match(doc.getElementById('appTitle').textContent, /공문 비교작성/);
    assert.match(doc.title, /공문 비교작성 — 교육/);
    for (const sel of ['.head-tools', '.tabs', '.ask', '.controls', '.schedule', '.settings', '.footer-note']) assert.ok(doc.querySelector(sel).hasAttribute('hidden'), sel);
    assert.ok(!doc.getElementById('gongmun').classList.contains('hidden'));
    assert.equal(calls.load, 0, '사이트 조회 없음');
    assert.equal(store.mode, 'room');
  });
  t('연 갈래(교육)의 초안을 두 칸으로 — 작성 내용이 왼쪽, 읽은 내용이 오른쪽. 읽은 내용 탭은 고를 수 없고 비교작성 단추는 없다', () => {
    assert.equal(doc.querySelector('#gmKinds .gm-kind.active').dataset.kind, 'edu', '저장된 갈래(구매)가 아니라 연 갈래');
    assert.ok(doc.getElementById('gmWorkspaceBody').classList.contains('compare'));
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true', '사이드패널의 공문 선택은 따르지 않는다');
    assert.ok(!doc.getElementById('gmWorkspaceBody').hidden, '사이드패널에서 접어 두었어도 여기서는 펼쳐 있다');
    assert.ok(!doc.getElementById('gmDraft').hidden && !doc.getElementById('gmReadView').hidden);
    assert.ok(doc.getElementById('gmViewRead').disabled);
    assert.ok(doc.getElementById('gmViewRead').classList.contains('beside'));
    assert.ok(doc.getElementById('gmCompare').hidden);
    assert.equal(field('course').value, '저장한 교육');
    assert.equal(field('reason').value, '과제에 필요함');
    assert.match(doc.getElementById('gmWorkspaceToggle').title, /^작성 내용·읽은 내용 접기$/);
    doc.getElementById('gmViewRead').click();
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true');
    doc.getElementById('gmViewDoc').click();
    assert.ok(!doc.getElementById('gmDoc').hidden && !doc.getElementById('gmReadView').hidden, '공문을 골라도 읽은 내용은 오른쪽에 남는다');
    doc.getElementById('gmViewDraft').click();
  });
  type(field('reason'), '탭에서 고친 사유');
  await ta('여기서 고친 칸은 저장소로 나가고 이 창의 표(by)가 붙는다 — 화면 상태·갈래는 저장하지 않는다', async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(store.gongmunDraft.edu.draft.reason, '탭에서 고친 사유');
    assert.equal(typeof store.gongmunDraft.by, 'string');
    assert.deepEqual(store.gongmunView, { tab: 'doc', evidenceOpen: false, workspaceOpen: false }, '사이드패널의 탭·접힘 그대로');
    assert.equal(store.gongmunKind, 'purchase');
  });
  t('사이드패널이 쓴 초안(다른 표)이 오면 칸이 따라간다 — 제 것(같은 표)은 건너뛴다', () => {
    remote({ gongmunDraft: { newValue: panelDraft({ reason: '패널에서 고친 사유', fee: 50000 }) } });
    assert.equal(field('reason').value, '패널에서 고친 사유');
    assert.equal(field('fee').value, '50,000');
    remote({ gongmunDraft: { newValue: { ...panelDraft({ reason: '내가 쓴 것' }), by: store.gongmunDraft.by } } });
    assert.equal(field('reason').value, '패널에서 고친 사유');
  });
  t('쓰고 있는 칸이 있으면 칸을 다시 그리지 않고 값만 맞춘다 — 쓰고 있는 칸은 두고', () => {
    const node = field('reason');
    node.focus();
    assert.equal(doc.activeElement, node);
    remote({ gongmunDraft: { newValue: panelDraft({ reason: '또 고친 사유', purpose: '패널의 용도' }) } });
    assert.equal(field('reason'), node, '쓰고 있는 칸은 그대로');
    assert.equal(node.value, '패널에서 고친 사유');
    assert.equal(field('purpose').value, '패널의 용도');
    node.blur();
  });
  type(field('reason'), '막 고치는 중');
  await ta('아직 저장 전인 갈래는 다른 창 것을 받지 않는다 — 곧 나갈 내 저장이 이긴다', async () => {
    remote({ gongmunDraft: { newValue: panelDraft({ reason: '패널이 끼어듦' }) } });
    assert.equal(field('reason').value, '막 고치는 중');
    await new Promise((resolve) => setTimeout(resolve, 500));
    assert.equal(store.gongmunDraft.edu.draft.reason, '막 고치는 중');
    remote({ gongmunDraft: { newValue: panelDraft({ reason: '저장 뒤의 패널' }) } });
    assert.equal(field('reason').value, '저장 뒤의 패널', '저장이 끝나면 다시 따라간다');
  });
  t('사이드패널이 세션 저장소로 건넨 오린 견적서가 오른쪽에 보인다 — 다시 오리는 단추는 눌러도 아무 일 없다(읽은 장이 여기 없다)', () => {
    remote({ gongmunCut: { newValue: { edu: { name: '견적서.png', file: { name: '견적서.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }, boxes: [{ file: '인프런_1.png' }], drop: [], pad: 0.03, on: true } } } }, 'session');
    assert.ok(doc.querySelector('#gmReadView #gmCut img'));
    assert.match(doc.getElementById('gmCut').textContent, /인프런_1\.png/);
    doc.querySelector('#gmCut [data-cut="wide"]').click();
    assert.ok(doc.querySelector('#gmReadView #gmCut img'));
    assert.ok(!doc.querySelector('#gmCut [data-cut="wide"]').disabled);
  });
  t('붙여 넣기는 받지 않는다 — 읽은 파일은 사이드패널에만 있다', () => {
    const ev = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { files: [new window.File(['x'], 'a.png', { type: 'image/png' })], getData: () => '' } });
    doc.dispatchEvent(ev);
    assert.ok(!ev.defaultPrevented);
    assert.doesNotMatch(doc.getElementById('gmStatus').textContent, /읽는 중/);
  });
  t('읽은 문서가 있는 초안은 여기서 공문 작성을 하지 않는다 — 파일 바이트가 사이드패널에만 있어 첨부가 조용히 빠지므로 사이드패널로 보낸다(2026-10-17 Codex 검토)', () => {
    // 사이드패널이 읽은 문서(첨부 목록의 파일 이름)를 저장소로 건넨다 — 오린 견적서(견적서.png)는 세션 저장소로 받았지만 교육내용.png 는 이 탭에 없다.
    remote({ gongmunDraft: { newValue: panelDraft({ attach: [{ label: '교육 견적서', files: ['견적서.png'] }, { label: '교육 내용', files: ['교육내용.png'] }] }) } });
    doc.getElementById('gmWrite').click();
    assert.match(doc.getElementById('gmStatus').textContent, /첨부할 문서 1개는 사이드패널에만 있습니다 — 사이드패널의 공문 작성을 누르면 첨부까지 넣습니다/);
    assert.ok(!doc.getElementById('gmWrite').disabled, '쓰기 시작하지 않는다');
    assert.equal(doc.getElementById('gmWrite').textContent, '공문 작성');
    assert.equal(calls.tabs.filter((t) => /RealEANET/i.test(t.url || '')).length, 0, '새 공문 창을 열지 않는다');
  });
  t('사이드패널에서 비우면 여기도 비고 어디서 넣는지 적힌다 — 다시 넣으면 따라 선다', () => {
    remote({ gongmunDraft: { newValue: { lastProject: '', by: 'panel' } } });
    assert.ok(doc.getElementById('gmWorkspace').classList.contains('hidden'));
    assert.match(doc.getElementById('gmStatus').textContent, /문서 없이 쓰기로 여기서 바로 쓰거나, 사이드패널의 공문 탭에서 문서를 넣으면/);
    remote({ gongmunDraft: { newValue: { by: 'panel', edu: { draft: { ...blankDraft('edu', { me: '김거화' }), course: '다시 넣은 교육' }, source: { label: '교육 안내문' } } } } });
    assert.ok(!doc.getElementById('gmWorkspace').classList.contains('hidden'));
    assert.equal(field('course').value, '다시 넣은 교육');
    assert.equal(doc.getElementById('gmStatus').textContent, '');
    assert.ok(doc.getElementById('gmWorkspaceBody').classList.contains('compare'));
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}
{
  const { blankDraft } = await import('../src/gongmun.js');
  const { window } = await boot({
    mode: 'gongmun', gongmunKind: 'purchase',
    gongmunView: { tab: 'doc', evidenceOpen: false, workspaceOpen: false },
    gongmunDraft: { purchase: { draft: { ...blankDraft('purchase'), gist: '한도 초과 품목', total: 12000000 }, source: { label: '직접 입력' } } },
  });
  const doc = window.document;
  t('저장한 공문 선택이 한도로 차단되면 읽은 내용 탭(합계 칸)으로 복원하고 참고 문서를 펼쳐 오류를 보여준다', () => {
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmReadView').hidden);
    assert.ok(doc.getElementById('gmViewDoc').disabled);
    assert.ok(doc.getElementById('gmDoc').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmEvidenceBody').hidden);
    assert.ok(!doc.getElementById('gmLimit').classList.contains('hidden'));
    assert.ok(doc.querySelector('#gmReadView [data-key="total"]'), '합계 칸은 읽은 내용 탭에 있다');
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
}

console.log('공문 탭 — 구매·교육·출장은 갈래 아래의 과제 줄(별칭 칩)에서 과제를 먼저 고른다(2026-10-08 사용자 지정)');
{
  const A = 'MW급 10kV 반도체 차단기 개발';
  const B = '선박용 수소 연료전지 추진 시스템 실증';
  const { window, store } = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    // 참조자는 과제의 YAML(공문.참조자)에서 온 것 — 공문 종류마다(2026-10-15). SSCB 의 구매는 이몽룡·박기도(합의자라 참조에서 빠짐), 수소추진에는 없다.
    rndBook: { projects: [
      { id: 'p1', name: A, alias: 'SSCB', code: 'RS-2026-0001', lead: '박기도', refs: { 구매: ['이몽룡', '박기도'], 교육: ['성춘향'] },
        // R&D 탭의 행정지원(2026-10-16) — 공문 참조를 켠 변학도는 이 과제의 공문마다 참조자, 끈 심청은 들지 않는다.
        support: [{ name: '변학도', role: '행정 담당', ref: true }, { name: '심청', role: '연구지원', ref: false }] },
      { id: 'p2', name: B, alias: '수소추진', code: 'RS-2026-0002', lead: '홍길동' },
    ] },
  });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const chips = () => [...doc.querySelectorAll('#gmPick .gm-pick')].map((b) => [b.textContent, b.classList.contains('active')]);
  const chip = (label) => [...doc.querySelectorAll('#gmPick .gm-pick')].find((b) => b.textContent === label);
  await settle();
  t('문서를 넣기 전에도 갈래 바로 아래에 과제 줄이 서고, 칩은 별칭이다 — 과제가 둘이라 고르라고 한다', () => {
    const bar = doc.getElementById('gmProjBar');
    assert.ok(!bar.classList.contains('hidden'));
    assert.equal(doc.getElementById('gmKinds').nextElementSibling, bar, '채팅 칸·문서 넣는 곳보다 위');
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'), '초안은 아직 없다');
    assert.deepEqual(chips(), [['SSCB', false], ['수소추진', false]]);
    assert.ok(bar.classList.contains('need'));
    assert.equal(bar.querySelector('.gm-projbar-label').textContent, '연결 과제', '고르기 전에도 머리말은 그대로');
    assert.equal(chip('수소추진').title, `${B} · RS-2026-0002 · 책임자 홍길동`);
  });
  chip('수소추진').click();
  await ta('고르면 켜지고 남는다 — 켜진 칩을 다시 눌러도 풀리지 않는다', async () => {
    assert.deepEqual(chips(), [['SSCB', false], ['수소추진', true]]);
    assert.equal(doc.querySelector('#gmProjBar .gm-projbar-label').textContent, '연결 과제');
    chip('수소추진').click();
    assert.deepEqual(chips(), [['SSCB', false], ['수소추진', true]]);
    await settle(500);
    assert.equal(store.gongmunDraft?.lastProject, B);
  });
  doc.getElementById('gmManual').click();
  await settle();
  t('문서 없이 쓰면 먼저 고른 과제로 초안이 시작한다 — 과제 기본 내용·합의자가 그 과제의 것. 참조자가 적혀 있지 않은 과제는 참조 없이', () => {
    assert.ok(!doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.match(doc.getElementById('gmProjInfo').textContent, /별명 수소추진.*번호 RS-2026-0002/);
    assert.ok(!/참조자/.test(doc.getElementById('gmProjInfo').textContent));
    assert.match(doc.getElementById('gmLine').textContent, /합의자홍길동/);
    assert.equal(doc.querySelector('#gmLine .gm-refs'), null);
  });
  chip('SSCB').click();
  await settle();
  t('초안이 있을 때 과제 줄에서 바꾸면 초안의 과제가 바뀐다 — 참조자는 공문 참조를 켠 행정지원과 그 과제의 YAML 에 구매로 적힌 사람(합의자는 뺌)', () => {
    assert.deepEqual(chips(), [['SSCB', true], ['수소추진', false]]);
    assert.match(doc.getElementById('gmProjInfo').textContent, /별명 SSCB/);
    assert.match(doc.getElementById('gmProjInfo').textContent, /참조자 변학도, 이몽룡/);
    assert.match(doc.getElementById('gmLine').textContent, /합의자박기도/);
    assert.equal(doc.querySelector('#gmLine .gm-refs').textContent, '참조자변학도, 이몽룡', '공문 참조를 끈 심청은 들지 않는다');
    assert.match(doc.querySelector('#gmProjList .gm-proj-linked[data-rnd="p1"] .gm-linked-meta').textContent,
      /책임자 박기도 · 참조자 구매 이몽룡, 박기도 \/ 교육 성춘향 · 행정지원 변학도\(행정 담당·참조\), 심청\(연구지원\)$/, '공문 설정의 R&D 과제 줄에는 YAML 의 참조자·행정지원이 보이기만 한다');
  });
  // 문서설정의 결재선 줄(2026-10-16 사용자 지정: "과제 책임자 칸도 넣어주고,, 같으면 입력은 하지 않도록", "참여연구자 및 행정 지원.. 으로 해서 행정지원 사람
  // 넣을 수 있도록") — 합의자(과제 책임자)·참조자(R&D 탭 행정지원에서 공문 참조를 켠 사람 + YAML 의 공문.참조자)를 보이기만 하고, 적는 곳은 R&D 탭이다.
  // 문서설정은 공문 보기 안에 있다 — 합계를 알아야(한도에 걸리지 않아야) 그려진다.
  doc.querySelector('#gongmun [data-key="total"]').value = '989000';
  doc.querySelector('#gongmun [data-key="total"]').dispatchEvent(new window.Event('input', { bubbles: true }));
  t('문서설정 맨 위의 결재선 줄 — 과제 책임자는 R&D 과제의 책임자, 참조자는 공문 참조를 켠 행정지원이 먼저이고 YAML 에 구매로 적힌 사람이 뒤(보이기만 한다)', () => {
    assert.ok(!doc.getElementById('gmLineSet').classList.contains('hidden'));
    assert.equal(doc.querySelector('#gmSetBox .gm-set-grid').firstElementChild.id, 'gmLineSet');
    assert.equal(doc.querySelector('#gmLineSet input'), null, '적는 칸은 없다 — R&D 탭에서 적는다');
    assert.equal(doc.getElementById('gmLineLead').textContent, '박기도');
    assert.equal(doc.getElementById('gmLineRefs').textContent, '변학도, 이몽룡, 박기도');
    assert.match(doc.getElementById('gmLineWhy').textContent, /^SSCB 과제의 공문마다 같은 사람이 들어갑니다/);
    assert.ok(!doc.getElementById('gmLineGo').hidden);
  });
  t('결재선 줄 끝의 R&D 탭 단추는 R&D 탭을 연다', () => {
    let went = 0;
    const tab = doc.getElementById('tabRnd');
    const keep = tab.click;
    tab.click = () => { went++; };
    doc.getElementById('gmLineGo').click();
    tab.click = keep;
    assert.equal(went, 1);
  });
  doc.querySelector('#gmKinds [data-kind="edu"]').click();
  t('초안이 없는 다른 갈래로 가도 마지막에 고른 과제가 켜져 있다', () => {
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.deepEqual(chips(), [['SSCB', true], ['수소추진', false]]);
  });
  doc.querySelector('#gmKinds [data-kind="outside"]').click();
  t('외부활동에서는 과제 줄이 숨는다(작성 내용 카드 안에서 고른다)', () => assert.ok(doc.getElementById('gmProjBar').classList.contains('hidden')));
  doc.getElementById('gmManual').click();
  await settle();
  t('외부활동(과제를 고르지 않음)에서는 문서설정의 과제 책임자·참조자 두 칸이 숨는다', () => assert.ok(doc.getElementById('gmLineSet').classList.contains('hidden')));
}

console.log('R&D 탭');
{
  const { wired, window } = await boot({ mode: 'room' });
  const doc = window.document;
  t('R&D 탭 클릭과 R&D 화면의 리스너', () => {
    assert.ok(wired.get('tabRnd')?.has('click'));
    const want = [['rdProjects', 'click'], ['rdEmptyAdd', 'click'], ['rdEmptyImport', 'click'], ['rdEdit', 'click'], ['rdYears', 'click'],
      ['rdAliasSet', 'click'], ['rdAliasIn', 'keydown'], ['rdRosterCopy', 'click'], ['rdPlanCopy', 'click'],
      ['rdSupportAdd', 'click'], ['rdSupport', 'input'], ['rdSupport', 'change'], ['rdSupport', 'click'],
      // 과제 더하기·변경사항 카드(rndgen/ — 2026-10-16): host 마다 위임 리스너, 빈 차년도 카드의 "사업계획서에서 이 차년도 뽑기".
      ['rdYearEmpty', 'click'], ['rdgAdd', 'click'], ['rdgAdd', 'change'], ['rdgAdd', 'dragover'], ['rdgAdd', 'dragleave'], ['rdgAdd', 'drop'],
      ['rdgRevise', 'click'], ['rdgRevise', 'change'], ['rdgRevise', 'dragover'], ['rdgRevise', 'dragleave'], ['rdgRevise', 'drop'],
      // 공유 (SharePoint)(2026-10-18 — 원노트 공유·예상 비용·연구내용 올리기 묶음을 바꿈): 켜기 · 공유 폴더 칸 · 지금 맞추기 · 폴더 열기 · 링크 복사.
      ['rdShareOn', 'change'], ['rdShareFolder', 'change'], ['rdShareFolder', 'keydown'], ['rdShareSync', 'click'], ['rdShareOpen', 'click'], ['rdShareLink', 'click'],
      ['rdErpRefresh', 'click'], ['rdErpLink', 'click'], ['rdErpUnlink', 'click'], ['rdErpPickOk', 'click'], ['rdErpSelect', 'keydown'], ['rdErpOn', 'change'], ['rdIncUnbilled', 'change'], ['rdIncPlan', 'change'], ['rdItems', 'change'],
      ['rdFSave', 'click'], ['rdFCancel', 'click'], ['rdFDel', 'click'], ['rdForm', 'keydown'],
      ['rdBudget', 'input'], ['rdBudget', 'change'], ['rdBudget', 'click'],
      ['rdLogAdd', 'click'], ['rdLogCancel', 'click'], ['rdLogTitle', 'keydown'], ['rdLogs', 'click'],
      ['rdChAdd', 'click'], ['rdChCancel', 'click'], ['rdChNew', 'click'], ['rdChanges', 'click'], ['rdChanges', 'change'],
      ['rdCopy', 'click'], ['rdBudgetCopy', 'click'], ['rdLogsCopy', 'click'], ['rdChangesCopy', 'click'], ['rdExport', 'click'], ['rdImport', 'change'], ['rdImportGm', 'click'],
      ['rdYaml', 'change'], ['rnd', 'dragover'], ['rnd', 'drop'], ['rdSkillBox', 'toggle'], ['rdSkillZip', 'click'], ['rdSkillGuide', 'click']];
    for (const [id, type] of want) assert.ok(wired.get(id)?.has(type), `${id} 에 ${type}`);
  });
  t('회의실 탭에서는 R&D 화면이 숨어 있다', () => assert.ok(doc.getElementById('rnd').classList.contains('hidden')));
}
{
  const { window, store } = await boot({
    mode: 'rnd',
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', period: '2026.04.01 ~ 2029.12.31', about: '', content: '', account: '' }],
  });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  await settle();
  t('저장된 모드가 R&D 면 R&D 탭으로 열리고 날짜 격자·예약 현황·말로 찾기·근태·공문은 숨는다', () => {
    assert.ok(doc.getElementById('tabRnd').classList.contains('active'));
    assert.match(doc.getElementById('appTitle').textContent, /R&D 과제/);
    assert.ok(!doc.getElementById('rnd').classList.contains('hidden'));
    for (const id of ['attend', 'gongmun']) assert.ok(doc.getElementById(id).classList.contains('hidden'), id);
    for (const sel of ['.controls', '.schedule', '.ask']) assert.ok(doc.querySelector(sel).hasAttribute('hidden'), sel);
  });
  t('처음 열면 공문 탭의 과제를 가져와 칩이 서고, 오늘이 든 차년도가 켜져 있다', () => {
    assert.deepEqual([...doc.querySelectorAll('#rdProjects [data-proj]')].map((b) => b.textContent), ['차단기 과제']);
    assert.ok(doc.querySelector('#rdYears .rd-year.active.now'));
    assert.deepEqual([...doc.querySelectorAll('#rdBudget .rd-brow [data-k="item"]')].map((i) => i.value), ['인건비', '연구시설·장비비', '연구재료비', '연구활동비', '연구수당', '간접비']);
  });
  await ta('장부가 저장소(rndBook)에 남고 모드도 남는다', async () => {
    await settle(500);
    assert.equal(store.mode, 'rnd');
    assert.equal(store.rndBook.projects[0].code, 'RND-20-2026');
    assert.equal(store.rndBook.projects[0].start, '2026-04-01');
  });
  t('공문 탭으로 가면 R&D 화면이 숨고, 돌아오면 다시 보인다', () => {
    doc.getElementById('tabGongmun').click();
    assert.ok(doc.getElementById('rnd').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gongmun').classList.contains('hidden'));
    doc.getElementById('tabRnd').click();
    assert.ok(!doc.getElementById('rnd').classList.contains('hidden'));
    assert.ok(doc.getElementById('gongmun').classList.contains('hidden'));
    assert.ok(doc.querySelector('.schedule').hasAttribute('hidden'));
  });
}

console.log('공문 탭 — 교육: 견적서에 교육 내용 캡처를 더 넣으면 함께 읽고 둘 다 첨부, 과제 내용으로 교육사유');
{
  // 1×1 PNG — PDF 로 묶을 수 있는 진짜 그림이어야 한다.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  // 읽기의 키는 교육 초안 칸의 key 다(레시피 edu/purpose.yaml).
  const QUOTE = { docType: 'quote', provider: '한국전력기술교육원', course: '전력변환 설계 실무', from: '2026-10-12', to: '2026-10-14', fee: 450000, summary: '교육 견적서 450,000원', purpose: '설계 역량 강화' };
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    const input = JSON.stringify(body.messages[0].content);
    asked.push({ props, input });
    let record;
    if (props.includes('parts')) {
      const two = input.includes('첨부한 문서 2장');
      record = two
        ? { ...QUOTE, topics: 'DC-DC 컨버터 · 제어 루프 설계', parts: [{ file: '교육견적.png', kind: 'quote' }, { file: '커리큘럼.png', kind: 'content' }] }
        : { ...QUOTE, from: '', to: '', parts: [{ file: '교육견적.png', kind: 'quote' }] };
    } else if (props.includes('reason')) {
      // 사유 쓰기의 답 키는 교육 초안 칸의 key 다 — 교육목적은 purpose(레시피 edu/purpose.yaml 의 write 가 있는 칸).
      record = { reason: '과제의 MVDC 전력변환 설계 역량 확보에 필요함', purpose: '전력변환 회로 설계 역량 강화' };
    } else {
      throw new Error(`모르는 작업: ${props}`);
    }
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'edu', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', code: 'RND-20-2026', lead: '박기도', about: '', content: 'MVDC 선내 전력망용 전력변환기 설계·시험', account: '' }],
  };
  const { window, calls, store } = await boot(saved, { fetchImpl });
  const doc = window.document;
  globalThis.URL.createObjectURL = () => 'blob:gongmun-test';
  globalThis.URL.revokeObjectURL = () => {};
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const drop = (names) => {
    const ev = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: names.map((n) => new window.File([PNG], n, { type: 'image/png' })) } });
    doc.getElementById('gmIntake').dispatchEvent(ev);
  };
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  await settle();
  t('교육은 견적서와 교육 내용을 함께 넣으라고 안내한다', () => assert.equal(doc.getElementById('gmDropLead').textContent, '교육 견적서·교육 내용을 넣으세요'));
  t('교육 자료를 읽기 전에는 큰 자료 넣기 영역과 빈 참고 문서 상태다', () => {
    assert.ok(!doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '');
  });

  doc.getElementById('gmEvidenceToggle').click();
  drop(['교육견적.png']);
  await settle(200);
  t('견적서를 읽고, 과제가 골라져 있으니 과제 내용으로 교육사유를 저절로 쓴다', () => {
    assert.equal(field('course').value, '전력변환 설계 실무');
    assert.equal(field('reason').value, '과제의 MVDC 전력변환 설계 역량 확보에 필요함');
    assert.equal(field('purpose').value, '전력변환 회로 설계 역량 강화');
    const reasonAsk = asked.find((a) => a.props.includes('reason'));
    assert.match(reasonAsk.input, /MVDC 선내 전력망용 전력변환기 설계·시험/, '과제 내용이 근거로 간다');
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 교육 견적서/);
    assert.equal(doc.getElementById('gmDropLead').textContent, '교육 내용(커리큘럼) 캡처 더 넣기');
  });
  t('교육 견적서를 읽으면 자료 넣는 곳은 더 넣기 행으로 줄고, 읽은 것은 작업 카드의 읽은 내용 탭에 선다', () => {
    const read = doc.getElementById('gmReadView');
    assert.ok(doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(!read.classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '첨부 1종');
    assert.equal(doc.getElementById('gmSource').closest('#gmReadView'), read);
    assert.equal(field('course').closest('#gmReadView'), read);
    assert.equal(field('reason').closest('#gmDraft'), doc.getElementById('gmDraft'));
    assert.match(doc.getElementById('gmViewRead').title, /^견적서 · 한국전력기술교육원 · 첨부 교육 견적서$/, '읽은 내용 탭의 툴팁은 무엇을 읽었는지·첨부');
  });
  t('새로 읽은 교육기간이 비었으면 읽은 내용 탭을 열어 빠진 입력을 보여준다', () => {
    assert.equal(field('from').value, '');
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmWorkspaceBody').hidden);
    assert.ok(!doc.getElementById('gmReadView').hidden);
    assert.match(doc.getElementById('gmNeed').textContent, /교육기간/);
  });

  // 사용자가 참석자를 고친 뒤 교육 내용 캡처를 더 넣는다.
  field('attendees').value = '김거화, 홍길동';
  field('attendees').dispatchEvent(new window.Event('input', { bubbles: true }));
  drop(['커리큘럼.png']);
  await settle(200);
  t('더 넣으면 앞서 넣은 것과 함께(2장) 다시 읽고, 고친 칸은 그대로 둔다', () => {
    const reads = asked.filter((a) => a.props.includes('parts'));
    assert.equal(reads.length, 2);
    assert.match(reads[1].input, /첨부한 문서 2장\(파일 이름: 교육견적\.png, 커리큘럼\.png\)/);
    assert.equal(field('attendees').value, '김거화, 홍길동');
    assert.equal(field('topics').value, 'DC-DC 컨버터 · 제어 루프 설계');
    assert.equal(asked.filter((a) => a.props.includes('reason')).length, 1, '사유가 이미 있으면 다시 쓰지 않는다');
    assert.ok(doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(!doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '첨부 2종');
  });
  t('본문 — 교육내용 줄과, 교육 견적서·교육 내용 두 줄의 첨부', () => {
    const body = doc.getElementById('gmBody').value;
    assert.match(body, /교육내용 : DC-DC 컨버터 · 제어 루프 설계/);
    assert.match(body, /교육사유 : 과제의 MVDC 전력변환 설계 역량 확보에 필요함/);
    assert.match(body, /※ 첨 부\n {4}1\. 교육 견적서 1부\.\n {4}2\. 교육 내용 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 교육 견적서 · 교육 내용/);
  });
  t('제목은 "[과제 별명] 수행을 위한 교육 품의" — 별명이 없으면 과제명, 본문에 가. 과제 개요', () => {
    assert.equal(doc.getElementById('gmTitle').value, 'MVDC 차단기 개발 수행을 위한 교육 품의');
    assert.equal(field('mode').value, '교육', '교육장소가 온라인이 아니면 교육');
    const body = doc.getElementById('gmBody').value;
    assert.match(body, /가\. 과제 개요\n {4}\(1\) 과 제 명 : MVDC 차단기 개발\n {4}\(2\) 과제번호 : RND-20-2026\n {4}\(3\) 과제책임자 : 박기도\n나\. 교육 내용/);
    const info = doc.getElementById('gmProjInfo');
    assert.ok(!info.classList.contains('hidden'));
    assert.match(info.textContent, /과제 기본 내용.*별명 없음.*번호 RND-20-2026.*연구기간 없음.*내용 \d+자/);
    assert.match(doc.getElementById('gmNeed').textContent, /과제 별명\(공문 설정 — 제목\)/);
    assert.match(doc.getElementById('gmSteps').textContent, /첨부 교육 견적서 · 교육 내용 — 읽은 문서를 문서마다 PDF 로 묶어 창의 파일첨부에 올립니다/, '넣는 것의 첨부도 본문 ※ 첨부와 같은 문서들');
  });
  // 과제 기본 내용의 "고치기" — 공문 설정의 그 과제 줄이 펴지고 빈 별명 칸에 커서가 간다.
  doc.querySelector('#gmProjInfo [data-act="preset"]').click();
  t('고치기는 공문 설정을 펴고 그 과제의 빈 별명 칸으로 간다', () => {
    assert.ok(doc.getElementById('gmPresetBox').open);
    assert.equal(doc.activeElement?.dataset.k, 'alias');
    assert.equal(doc.activeElement.getAttribute('aria-label'), '과제 별명');
  });
  type(doc.activeElement, '차단기 과제');
  type(doc.querySelector('#gmProjList [data-k="period"]'), '2026.04.01 ~ 2029.12.31');
  await settle(500);
  t('별명·연구기간을 넣으면 제목·과제 개요가 곧바로 바뀌고 저장된다', () => {
    assert.equal(doc.getElementById('gmTitle').value, '차단기 과제 수행을 위한 교육 품의');
    assert.match(doc.getElementById('gmBody').value, /\(3\) 연구기간 : 2026\.04\.01 ~ 2029\.12\.31\n {4}\(4\) 과제책임자 : 박기도/);
    assert.match(doc.getElementById('gmProjInfo').textContent, /별명 차단기 과제/);
    assert.equal(doc.querySelector('#gmPick .gm-pick.active').textContent, '차단기 과제', '과제 줄의 칩이 별명으로 바뀐다');
    assert.equal(doc.querySelector('#gmPick .gm-pick.active').title, 'MVDC 차단기 개발 · RND-20-2026 · 책임자 박기도');
    assert.ok(!/과제 별명/.test(doc.getElementById('gmNeed').textContent));
    assert.equal(store.gongmunProjects[0].alias, '차단기 과제');
    assert.equal(store.gongmunProjects[0].period, '2026.04.01 ~ 2029.12.31');
  });
  type(field('place'), '온라인(실시간)');
  t('교육장소가 온라인이면 교육 구분이 따라가 "… 온라인교육 품의" 가 된다', () => {
    assert.equal(field('mode').value, '온라인교육');
    assert.equal(doc.getElementById('gmTitle').value, '차단기 과제 수행을 위한 온라인교육 품의');
    assert.match(doc.getElementById('gmBody').value, /아래와 같이 온라인교육에 참가하고자/);
  });
  field('mode').value = '교육';
  field('mode').dispatchEvent(new window.Event('change', { bubbles: true }));
  type(field('place'), '온라인 Zoom');
  t('교육 구분을 직접 고르면 그것이 이기고, 교육장소를 고쳐도 따라가지 않는다', () => {
    assert.equal(field('mode').value, '교육');
    assert.equal(doc.getElementById('gmTitle').value, '차단기 과제 수행을 위한 교육 품의');
  });
  doc.getElementById('gmSavePdf').click();
  await settle(400);
  t('첨부 PDF 는 문서마다 하나씩 — 교육 견적서·교육 내용', () => {
    assert.match(doc.getElementById('gmSavePdf').textContent, /2개/);
    assert.deepEqual(calls.downloads.map((d) => d.filename.replace(/_\d{4}-\d{2}-\d{2}/, '')), ['교육견적서_한국전력기술교육원.pdf', '교육내용_한국전력기술교육원.pdf']);
    assert.match(doc.getElementById('gmSteps').textContent, /첨부 교육 견적서 · 교육 내용 — 읽은 문서를 문서마다 PDF 로 묶어 창의 파일첨부에 올립니다/);
  });

  // 공문 작성 — 읽은 문서가 있으면 그 PDF(교육 견적서·교육 내용 — 첨부 PDF 저장과 같은 파일)를 창의 파일첨부에 올린다(2026-10-12 사용자 지정: "공문에 첨부파일이 들어가 있지 않음").
  const ran2 = [];
  const tree2 = { line: [{ name: '김거화', role: '결재' }], refs: [] };
  let picked2 = '';
  let sentFiles = [];
  const keep2 = { create: window.chrome.tabs.create, update: window.chrome.tabs.update, exec: window.chrome.scripting.executeScript };
  window.chrome.tabs.create = async () => ({ id: 78 });
  window.chrome.tabs.update = async () => { throw new Error('No tab with id: 78.'); };
  window.chrome.scripting.executeScript = async ({ target, func, args = [] }) => {
    ran2.push({ name: func.name, frame: target.frameIds?.[0] ?? 'all', args });
    if (func.name === 'pageProbe') return [{ frameId: 0, result: { toolbar: true, ready: true } }, { frameId: 3, result: { form: true, ready: true, docId: 'HER-2026-000701' } }];
    if (func.name === 'pageJob') return [{ result: { ok: true, id: 'RND00202026', dash: 'RND-20-2026', name: 'MVDC 차단기 개발', turn: '1 / 0' } }];
    if (func.name === 'pageFill') return [{ result: args[0].map((f) => ({ key: f.key, ok: true, value: f.value })) }];
    if (func.name === 'pageBody') return [{ result: { ready: true, ok: true, length: 300 } }];
    const [op, value] = args;
    if (op.endsWith(':ready')) return [{ result: { ready: true, drafter: '김거화[수소전기추진연구팀]' } }];
    if (op === 'setting:fill') return [{ result: { ok: true, picked: { receiver: value.receiver, retention: value.retention, docNo: value.docNo } } }];
    if (op === 'line:pick') picked2 = value;
    if (op === 'line:press') {
      const person = { name: picked2, role: value === 'btnAPP' ? '결재' : value === 'btnAGR' ? '합의' : '참조' };
      if (value === 'btnREF') tree2.refs.push(person); else if (value === 'btnAGR') tree2.line.splice(1, 0, person); else tree2.line.push(person);
    }
    if (op === 'line:pup') return [{ result: { pup: false } }];
    if (op === 'line:tree') return [{ result: tree2 }];
    if (op === 'attach:fill') { sentFiles = value; return [{ result: { ok: true, names: value.map((f) => f.name) } }]; }
    if (op === 'attach:done') return [{ result: { done: true, uploaded: sentFiles.map((f) => f.name), text: '', msg: '' } }];
    if (op.endsWith(':done')) return [{ result: { done: true } }];
    return [{ result: { ok: true } }];
  };
  doc.getElementById('gmWrite').click();
  for (let i = 0; i < 100 && doc.getElementById('gmWrite').disabled; i++) await settle(100);
  t('공문 작성 — 읽은 문서를 문서마다 PDF 로 묶어 창의 파일첨부에 올린다(열기 → 준비 → 넣기 → 검사 → 확인 → 목록 확인 → 닫기)', () => {
    const ops = ran2.filter((r) => r.name === 'pageDialog' && r.args[0].startsWith('attach:')).map((r) => r.args[0]);
    assert.deepEqual(ops, ['attach:open', 'attach:ready', 'attach:fill', 'attach:check', 'attach:confirm', 'attach:done', 'attach:close']);
    assert.ok(ran2.filter((r) => r.name === 'pageDialog').every((r) => r.frame === 0), '첨부도 툴바의 숨은 틀에서');
    assert.ok(ops.length && ran2.findIndex((r) => r.args[0] === 'attach:open') > ran2.findIndex((r) => r.args[0] === 'line:save'), '결재선을 저장한 뒤 첨부');
    assert.deepEqual(sentFiles.map((f) => f.name.replace(/_\d{4}-\d{2}-\d{2}/, '')), ['교육견적서_한국전력기술교육원.pdf', '교육내용_한국전력기술교육원.pdf'], '첨부 PDF 저장과 같은 파일');
    assert.ok(sentFiles.every((f) => f.type === 'application/pdf' && f.base64.startsWith('JVBERi0')), 'PDF 바이트의 base64(%PDF-)');
    const li = [...doc.querySelectorAll('#gmWriteLog li')].find((x) => x.textContent.startsWith('첨부'));
    assert.equal(li.className, 'ok');
    assert.match(li.textContent, /^첨부 교육견적서_한국전력기술교육원_\d{4}-\d{2}-\d{2}\.pdf · 교육내용_한국전력기술교육원_\d{4}-\d{2}-\d{2}\.pdf$/);
    assert.match(doc.getElementById('gmStatus').textContent, /^뒤 탭에 공문을 썼습니다\(첨부까지\) — 공문 보기로 열어 확인하고 임시저장 뒤 상신하세요/);
    assert.match(doc.getElementById('gmWriteState').textContent, /^작성 완료 — 문서 HER-2026-000701 · 공문 보기로/);
    assert.ok(doc.getElementById('gmShowDoc').classList.contains('primary'), '다 쓰면 공문 보기가 으뜸 단추');
    assert.ok(doc.getElementById('gmWrite').classList.contains('ghost'));
  });
  doc.getElementById('gmShowDoc').click();
  await settle();
  t('공문 보기 — 창이 닫혔으면 그렇다고 말하고 단추를 잠근다', () => {
    assert.ok(doc.getElementById('gmShowDoc').disabled);
    assert.match(doc.getElementById('gmWriteState').textContent, /^공문 창이 닫혔습니다 — 다시 작성하세요/);
    assert.ok(doc.getElementById('gmWriteState').classList.contains('bad'));
    assert.ok(doc.getElementById('gmWrite').classList.contains('primary'), '공문 작성이 다시 으뜸 단추');
    assert.match(doc.getElementById('gmStatus').textContent, /공문 창이 닫혔습니다/);
  });
  window.chrome.tabs.create = keep2.create;
  window.chrome.tabs.update = keep2.update;
  window.chrome.scripting.executeScript = keep2.exec;

  doc.querySelector('#gmKinds [data-kind="trip"]').click();
  t('다른 종류로 바꾸면 교육 OCR 결과를 숨기고 새 자료를 넣는 상태로 돌아간다', () => {
    assert.ok(doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '');
    assert.equal(field('course'), null);
  });
  doc.querySelector('#gmKinds [data-kind="edu"]').click();
  t('교육으로 돌아오면 기존 자료와 고친 작성 내용을 이어 쓴다', () => {
    assert.ok(!doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(!doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '첨부 2종');
    assert.equal(field('course').value, '전력변환 설계 실무');
    assert.equal(field('attendees').value, '김거화, 홍길동');
  });
  doc.getElementById('gmViewDoc').click();
  doc.getElementById('gmWorkspaceToggle').click();
  if (!doc.getElementById('gmEvidenceBody').hidden) doc.getElementById('gmEvidenceToggle').click();
  doc.getElementById('gmReset').click();
  await settle();
  t('비우기는 OCR 결과와 작성 내용을 숨기고 처음의 자료 넣기 상태로 돌아간다', () => {
    assert.ok(doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'));
    assert.ok(doc.getElementById('gmDoc').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(doc.getElementById('gmReset').hidden);
    assert.equal(doc.getElementById('gmEvidenceCount').textContent, '');
    assert.ok(!doc.getElementById('gmManual').hidden);
    assert.equal(doc.getElementById('gmDropLead').textContent, '교육 견적서·교육 내용을 넣으세요');
    assert.ok(doc.getElementById('gmWorkspace').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmWorkspaceBody').hidden);
    assert.ok(!doc.getElementById('gmEvidenceBody').hidden);
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true');
  });
}

console.log('공문 탭 — 구매: 쇼핑몰 화면을 넣으면 가격과 그 둘레를 오려 견적서로 첨부(2026-10-08) → 더 넓게 → 첨부 PDF → 원래 장으로 → 가격 부분만');
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    asked.push({ props, system: JSON.stringify(body.system) });
    let record;
    if (props.includes('parts')) {
      // 쿠팡 상품 화면 — 가격과 그 둘레는 그림의 위쪽 가운데(왼쪽 10~60%, 위 20~50%)에 있다. 사양표는 따로 넣은 그림이다.
      record = {
        docType: 'order', vendor: '쿠팡', gist: '34인치 모니터', total: 489000, summary: '쿠팡 34인치 모니터 상품 화면 489,000원', use: '연구 자료 검토용',
        items: [{ name: 'LG 34WR50QK 34인치 모니터', qty: 1, unit: '대', amount: 489000 }],
        parts: [{ file: '쿠팡_상품.png', kind: 'order' }, { file: '사양표.png', kind: 'other' }],
        quoteArea: [{ file: '쿠팡_상품.png', left: 10, top: 20, right: 60, bottom: 50 }],
      };
    } else if (props.includes('reason')) {
      record = { reason: '과제 회의에서 회로도·시험 데이터를 함께 검토할 대화면이 필요함', use: null };
    } else {
      throw new Error(`모르는 작업: ${props}`);
    }
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'purchase', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', code: 'RND-20-2026', lead: '박기도', about: '', content: '', account: '' }],
  };
  const { window, calls, store } = await boot(saved, { fetchImpl });
  const doc = window.document;
  // 가짜 캔버스 — 오린 자리(drawImage 의 앞 네 수)와 캔버스 크기를 적는다. 넣은 그림은 1000×800 이다(짧은 변 800).
  const made = [];
  const kept = { canvas: globalThis.OffscreenCanvas, bitmap: globalThis.createImageBitmap };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this.drawn = []; made.push(this); }
    getContext() { const c = this; return { fillRect() {}, drawImage(bm, ...a) { c.drawn.push(a.slice(0, 4)); } }; }
    async convertToBlob({ type }) { return new window.Blob([PNG], { type }); }
  };
  globalThis.createImageBitmap = async () => ({ width: 1000, height: 800, close() {} });
  const blobs = [];
  globalThis.URL.createObjectURL = (b) => { blobs.push(b); return 'blob:gongmun-cut'; };
  globalThis.URL.revokeObjectURL = () => {};
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const drop = (names) => {
    const ev = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: names.map((n) => new window.File([PNG], n, { type: 'image/png' })) } });
    doc.getElementById('gmIntake').dispatchEvent(ev);
  };
  const cutBox = () => doc.getElementById('gmCut');
  const cutBtn = (act) => doc.querySelector(`#gmCut [data-cut="${act}"]`);
  const body = () => doc.getElementById('gmBody').value;
  await settle();
  t('구매가 아니거나 읽기 전에는 오린 견적서 칸이 숨어 있다', () => assert.ok(cutBox().classList.contains('hidden')));

  drop(['쿠팡_상품.png', '사양표.png']);
  await settle(250);
  t('읽기 지시문에 오릴 칸(quoteArea)이 들어 있다', () => {
    const read = asked.find((a) => a.props.includes('parts'));
    assert.ok(read?.props.includes('quoteArea'));
    assert.match(read.system, /가격과 그 둘레/);
  });
  t('읽기가 짚은 칸을 둘레(짧은 변의 3% = 24px)까지 넣어 오리고, 오린 그림을 보여 준다', () => {
    assert.ok(!cutBox().classList.contains('hidden'), `칸이 숨었다 — ${doc.getElementById('gmStatus').textContent} / ${doc.getElementById('gmSource').textContent}`);
    assert.deepEqual(made.at(-1).drawn, [[76, 136, 548, 288]]);
    assert.deepEqual([made.at(-1).width, made.at(-1).height], [548, 288]);
    assert.match(cutBox().querySelector('img').getAttribute('src'), /^data:image\/png;base64,/);
    assert.match(cutBox().textContent, /가격과 그 둘레를 오렸습니다 — 쿠팡_상품\.png/);
    assert.ok(cutBtn('wide') && cutBtn('off'));
  });
  t('첨부 — 오린 그림이 견적서이고 상품 화면 장은 빠진다, 따로 넣은 사양표는 남는다', () => {
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 견적서 · 참고 자료/);
    assert.match(body(), /※ 첨 부\n {4}1\. 견적서 1부\.\n {4}2\. 참고 자료 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSavePdf').textContent, /첨부 PDF 2개 저장 \(견적서 · 참고 자료\)/);
    assert.equal(doc.getElementById('gmTitle').value, '34인치 모니터 구매 품의');
  });

  cutBtn('wide').click();
  await settle(120);
  t('더 넓게 — 둘레를 더 넣어(3% → 8% = 64px) 다시 오린다', () => {
    assert.deepEqual(made.at(-1).drawn, [[36, 96, 628, 368]]);
    assert.match(body(), /1\. 견적서 1부\./);
  });

  doc.getElementById('gmSavePdf').click();
  await settle(500);
  await ta('첨부 PDF — 견적서는 오린 그림 한 쪽, 사양표는 참고 자료', async () => {
    assert.deepEqual(calls.downloads.map((d) => d.filename.replace(/_\d{4}-\d{2}-\d{2}/, '')), ['견적서_쿠팡.pdf', '참고자료_쿠팡.pdf']);
    const { PDFDocument } = await import('../vendor/pdf-lib.esm.min.js');
    assert.equal((await PDFDocument.load(new Uint8Array(await blobs[0].arrayBuffer()))).getPageCount(), 1);
  });

  cutBtn('off').click();
  await settle();
  t('원래 장으로 — 넣은 장 그대로(주문 내역·참고 자료) 첨부하고, 가격 부분만 첨부로 돌아가는 단추가 선다', () => {
    assert.match(cutBox().textContent, /넣은 장 그대로 첨부합니다/);
    assert.equal(cutBox().querySelector('img'), null);
    assert.match(body(), /※ 첨 부\n {4}1\. 주문 내역 1부\.\n {4}2\. 참고 자료 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSavePdf').textContent, /\(주문 내역 · 참고 자료\)/);
  });
  cutBtn('on').click();
  await settle();
  t('가격 부분만 첨부 — 다시 오린 견적서가 첫 줄', () => {
    assert.match(body(), /※ 첨 부\n {4}1\. 견적서 1부\.\n {4}2\. 참고 자료 1부\.  끝\./);
    assert.ok(cutBox().querySelector('img'));
  });
  await settle(500);
  t('저장되는 초안에는 오린 그림(data URL)이 들지 않고, 첨부 목록은 남는다', () => {
    const draft = JSON.stringify(store.gongmunDraft ?? {});
    assert.match(draft, /견적서_가격부분_/);
    assert.ok(!draft.includes('data:image'));
  });
  doc.querySelector('#gmKinds [data-kind="edu"]').click();
  t('교육 갈래로 가면 오린 견적서 칸은 숨는다', () => assert.ok(cutBox().classList.contains('hidden')));
  Object.assign(globalThis, { OffscreenCanvas: kept.canvas, createImageBitmap: kept.bitmap });
}

console.log('공문 탭 — 구매: 단일 품목 500만원 이상이면 비교견적서가 꼭 든다(2026-12-23 사용자 지정: "부서 구매 품의는 단일 품목 500만원 이상일 경우 필수로 비교견적을 첨부하도록 해줘")');
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const props = Object.keys(JSON.parse(init.body).output_config.format.schema.properties);
    // 두 업체의 견적서를 읽기가 모두 견적서로 가렸다 — 사람이 칩으로 비교견적서를 가린다.
    const record = props.includes('parts')
      ? {
        docType: 'quote', vendor: 'A상사', gist: '고전압 프로브', total: 6000000, summary: 'A상사 고전압 프로브 견적서 6,000,000원',
        items: [{ name: '고전압 프로브', spec: '10kV', qty: 1, unit: '대', unitPrice: 6000000, amount: 6000000 }],
        parts: [{ file: '견적서_A상사.png', kind: 'quote' }, { file: '견적서_B상사.png', kind: 'quote' }],
      }
      : { reason: '고전압 시험에 필요함', use: '시험용', reply: null };
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const { window, store } = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' }, gongmunProjects: [{ name: '차단기 과제', lead: '박기도' }],
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const cq = () => doc.getElementById('gmCompareQuote');
  const chips = () => [...cq().querySelectorAll('[data-cq]')].map((b) => [b.dataset.cq, b.getAttribute('aria-pressed')]);
  const body = () => doc.getElementById('gmBody').value;
  await settle();
  const ev = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: ['견적서_A상사.png', '견적서_B상사.png'].map((n) => new window.File([PNG], n, { type: 'image/png' })) } });
  doc.getElementById('gmIntake').dispatchEvent(ev);
  await settle(300);
  t('품목 하나가 600만원 — 한도(1,000만원)에는 걸리지 않고, 비교견적서가 없다고 알리며 넣은 견적서 파일을 칩으로 보인다', () => {
    assert.ok(doc.getElementById('gmLimit').classList.contains('hidden'));
    assert.ok(!cq().classList.contains('hidden') && !cq().classList.contains('warn'), doc.getElementById('gmStatus').textContent);
    assert.match(cq().textContent, /^비교견적서를 첨부해야 합니다 — 품목 「고전압 프로브」 6,000,000원\(단일 품목 500만원 이상\)/);
    assert.deepEqual(chips(), [['견적서_A상사.png', 'false'], ['견적서_B상사.png', 'false']]);
    assert.match(doc.getElementById('gmNeed').textContent, /비교견적서\(첨부\)/);
    assert.equal(doc.getElementById('gmDropLead').textContent, '비교견적서(다른 업체의 견적서) 넣기');
    assert.match(body(), /※ 첨 부\n {4}1\. 견적서 1부\.\n {4}2\. 비교견적서 1부\. {2}끝\.$/);
  });
  cq().querySelector('[data-cq="견적서_B상사.png"]').click();
  await settle(150);
  t('칩을 누르면 그 파일이 비교견적서로 첨부된다 — 알림은 첨부됨으로 바뀌고 남은 것에서 빠지며 첨부 PDF 도 견적서·비교견적서 둘', () => {
    assert.ok(cq().classList.contains('warn'));
    assert.match(cq().textContent, /^비교견적서 첨부됨 — 품목 「고전압 프로브」 6,000,000원/);
    assert.deepEqual(chips(), [['견적서_A상사.png', 'false'], ['견적서_B상사.png', 'true']]);
    assert.doesNotMatch(doc.getElementById('gmNeed').textContent, /비교견적서/);
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 견적서 · 비교견적서/);
    assert.match(doc.getElementById('gmSavePdf').textContent, /\(견적서 · 비교견적서\)/);
    assert.equal(doc.getElementById('gmDropLead').textContent, '견적서 다음 쪽·거래명세서 더 넣기');
    assert.match(body(), /※ 첨 부\n {4}1\. 견적서 1부\.\n {4}2\. 비교견적서 1부\. {2}끝\.$/);
  });
  await settle(500);
  t('누른 것은 초안에 남는다 — 문서를 더 넣어 다시 읽어도 그 파일은 비교견적서다', () => {
    assert.deepEqual(store.gongmunDraft.purchase.compareMarks, { '견적서_B상사.png': true });
    assert.deepEqual(store.gongmunDraft.purchase.draft.attach, [{ label: '견적서', files: ['견적서_A상사.png'] }, { label: '비교견적서', files: ['견적서_B상사.png'] }]);
  });
  cq().querySelector('[data-cq="견적서_B상사.png"]').click();
  await settle(150);
  t('다시 누르면 견적서로 되돌아가고 비교견적서가 없다는 알림이 돌아온다', () => {
    assert.ok(!cq().classList.contains('warn'));
    assert.deepEqual(chips(), [['견적서_A상사.png', 'false'], ['견적서_B상사.png', 'false']]);
    assert.match(doc.getElementById('gmNeed').textContent, /비교견적서\(첨부\)/);
  });
}

console.log('공문 탭 — 구매: 읽은 문서는 읽은 내용 탭에, 작성 내용 탭에 과제(R&D 탭)·용도·사유·에이전트·결재선, 비교작성은 크롬 탭으로(2026-10-09), 연구 내용으로 사유, 강의를 사면 견적서와 강의 내용 첨부(2026-10-08)');
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    const input = JSON.stringify(body.messages[0].content);
    asked.push({ props, input });
    let record;
    if (props.includes('parts')) {
      // 인프런 강의를 구매로 — 첫 장은 가격 칸(오린다), 둘째 장은 커리큘럼(강의 내용).
      record = {
        docType: 'order', vendor: '(주)인프랩', gist: 'Hermes Bot 강의', total: 84700, summary: '인프런 강의 84,700원',
        parts: [{ file: '인프런_1.png', kind: 'order' }, { file: '인프런_2.png', kind: 'content' }],
        quoteArea: [{ file: '인프런_1.png', left: 60, top: 10, right: 95, bottom: 60 }],
      };
    } else if (props.includes('set')) {
      // 에이전트(gongmunAgent.purchase) — 말에 따라 칸·품목 표·공문 본문을 고친다.
      const said = input.slice(input.lastIndexOf('사용자의 말'));   // 이번 말만 — 앞서 주고받은 말·칸의 값에도 같은 낱말이 있다
      record = said.includes('12개월')
        ? { set: [{ key: 'total', value: '1016400' }, { key: 'gist', value: 'Hermes Bot 강의 12개월' }], clear: null,
          items: [{ name: 'Hermes Bot 강의', spec: '12개월 구독', qty: 12, unit: '개월', unitPrice: 84700, amount: 1016400 }], title: null, body: null,
          reply: '84,700원 × 12개월 = 1,016,400원으로 합계와 품목을 고쳤습니다' }
        : said.includes('본문에')
          ? { set: null, clear: null, items: null, title: null, body: '1. 고친 본문\n    - 구독 기간 : 2027. 1. ~ 12.', reply: '본문에 구독 기간 줄을 넣었습니다' }
          : { set: [{ key: 'reason', value: '고전압 시험 장비 검증 역량 확보에 필요함' }, { key: 'use', value: '시험 장비 검증 교육용' }], clear: null, items: null, title: null, body: null,
            reply: '사유를 시험 장비 검증 쪽으로 고쳤습니다' };
    } else if (props.includes('reason')) {
      record = { reason: '차단기 시제품 설계에 AI 도구 활용 역량이 필요함', use: 'AI 설계 도구 학습용', reply: null };
    } else {
      throw new Error(`모르는 작업: ${props}`);
    }
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  // R&D 과제 — 오늘이 1차년도 안에 들게 한 달 전에 시작한다.
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymdOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const now = new Date();
  const start = ymdOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));
  const end = ymdOf(new Date(now.getFullYear() + 3, now.getMonth(), now.getDate()));
  const NAME = 'MW급 10kV 고전압 직류 시스템용 반도체 차단기 개발';
  const saved = {
    mode: 'gongmun', gongmunKind: 'purchase', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: '공문 설정에만 있는 과제', lead: '홍길동' }],
    rndBook: { projects: [{ id: 'p1', name: NAME, alias: 'SSCB', code: 'RS-2026-0001', lead: '박기도', start, end,
      years: { 1: { logs: [{ date: start, title: '연구개발 계획', key: 'plan', text: '■ 개발목표\n1. 10kV 반도체 차단기 시제품 설계' }] } } }] },
  };
  const { window, calls } = await boot(saved, { fetchImpl });
  const doc = window.document;
  const kept = { canvas: globalThis.OffscreenCanvas, bitmap: globalThis.createImageBitmap };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; }
    getContext() { return { fillRect() {}, drawImage() {} }; }
    async convertToBlob({ type }) { return new window.Blob([PNG], { type }); }
  };
  globalThis.createImageBitmap = async () => ({ width: 1000, height: 800, close() {} });
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const drop = (names) => {
    const ev = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: names.map((n) => new window.File([PNG], n, { type: 'image/png' })) } });
    doc.getElementById('gmIntake').dispatchEvent(ev);
  };
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const body = () => doc.getElementById('gmBody').value;
  const reasons = () => asked.filter((a) => a.props.includes('reason'));
  await settle();
  drop(['인프런_1.png', '인프런_2.png']);
  await settle(300);
  t('읽은 칸이 다 찼으니 작성 내용 탭이 열려 용도·구매사유가 보이고, 읽은 문서(읽은 칸·오린 견적서)는 읽은 내용 탭에 있다', () => {
    assert.equal(doc.getElementById('gmViewDraft').getAttribute('aria-selected'), 'true');
    assert.ok(doc.getElementById('gmReadView').hidden, '비교작성이 아니면 읽은 내용은 탭을 골라야 보인다');
    assert.match(doc.getElementById('gmViewRead').title, /^주문 화면 · \(주\)인프랩 · 첨부 견적서 · 강의 내용$/);
    assert.deepEqual([...doc.querySelectorAll('#gmFields [data-key]')].map((n) => n.dataset.key), ['use', 'reason']);
    assert.deepEqual([...doc.querySelectorAll('#gmMoreFields [data-key]')].map((n) => n.dataset.key), ['gist', 'vendor', 'total', 'vatMode', 'summary', 'account']);
    assert.ok(doc.querySelector('#gmReadView #gmCut img'));
    assert.equal(doc.getElementById('gmReadView').closest('#gmDraft'), null);
    assert.ok(doc.getElementById('gmIntake').classList.contains('compact'));
    assert.ok(!doc.getElementById('gmReadView').classList.contains('hidden'));
    assert.ok(!doc.getElementById('gmAgent').classList.contains('hidden'));
  });
  await ta('비교작성 단추 — 오린 견적서를 세션 저장소에 건네고 크롬 탭(?compare=purchase)을 연다. 사이드패널은 나누지 않는다', async () => {
    doc.getElementById('gmCompare').click();
    await settle();
    assert.equal(calls.tabs.at(-1)?.url, 'chrome-extension://test/sidepanel.html?compare=purchase');
    const handed = (await window.chrome.storage.session.get(['gongmunCut'])).gongmunCut;
    assert.ok(handed?.purchase?.file?.dataUrl?.startsWith('data:image/png'), '오린 견적서 그림');
    assert.ok(handed.purchase.boxes.length >= 1);
    assert.ok(doc.getElementById('gmReadView').hidden);
    assert.ok(!doc.getElementById('gmWorkspaceBody').classList.contains('compare'));
  });
  t('과제는 R&D 탭의 과제다(공문 설정의 과제가 아니다) — 하나뿐이라 골라지고, 기본 내용에 연구 내용이 보인다', () => {
    assert.deepEqual([...doc.querySelectorAll('#gmPick .gm-pick')].map((n) => n.textContent), ['SSCB'], '칩은 별칭');
    assert.ok(doc.querySelector('#gmPick .gm-pick.active').title.startsWith(NAME), '과제명은 툴팁');
    assert.match(doc.getElementById('gmProjInfo').textContent, /별명 SSCB.*번호 RS-2026-0001.*연구 내용 연구개발 계획 1차년도/);
    assert.match(doc.getElementById('gmLine').textContent, /합의자박기도/);
  });
  // 공문 설정의 과제도 R&D 탭의 과제다(2026-10-10 사용자 지정: "rnd 에 과제 들어가 있는거 추가하면되잖아. 그거랑 연동되어야").
  t('공문 설정의 과제는 R&D 탭의 과제다 — 별칭 머리, R&D 탭에 적힌 과제명·번호·책임자·기간·연구 내용 한 줄, 공문에만 쓰는 개요·계정 칸', () => {
    assert.equal(doc.getElementById('gmProjCount').textContent, '1', 'R&D 탭의 과제 수 — 한도(열 개)는 적지 않는다');
    const row = doc.querySelector('#gmProjList .gm-proj-linked[data-rnd="p1"]');
    assert.equal(row.querySelector('.gm-linked-name').textContent, 'SSCB');
    assert.match(row.querySelector('.gm-linked-meta').textContent, new RegExp(`^${NAME} · RS-2026-0001 · 책임자 박기도 · \\d{4}\\.\\d{2}\\.\\d{2} ~ \\d{4}\\.\\d{2}\\.\\d{2} · 연구개발 계획 1차년도$`));
    assert.deepEqual([...row.querySelectorAll('[data-x]')].map((n) => n.getAttribute('aria-label')), ['과제 개요', '계정']);
    assert.equal(row.querySelector('[data-k]'), null, '과제명·번호·책임자는 여기서 고치지 않는다(R&D 탭)');
    assert.equal(doc.getElementById('gmProjAdd').textContent, 'R&D 탭에서 과제 더하기');
  });
  t('예전에 공문 설정에 적었지만 R&D 탭에 없는 과제는 그 아래에 따로 선다 — 초안에서 고르지 않는다고 알리고, 예전 칸 그대로 고치거나 뺀다', () => {
    assert.match(doc.querySelector('#gmProjList .gm-proj-orphan').textContent, /^R&D 탭에 없는 과제 — 초안에서 고르지 않습니다/);
    assert.equal(doc.querySelector('#gmProjList .gm-proj-row[data-i="0"] [data-k="name"]').value, '공문 설정에만 있는 과제');
    assert.ok(doc.querySelector('#gmProjList [data-act="drop"][data-i="0"]'));
  });
  await ta('R&D 과제 줄에 적은 개요·계정은 그 과제 id 몫으로 저장된다', async () => {
    type(doc.querySelector('#gmProjList [data-rnd="p1"] [data-x="about"]'), '차단기 과제를 수행하고 있습니다.');
    await settle(480);
    const got = (await window.chrome.storage.local.get(['gongmunRndExtra'])).gongmunRndExtra;
    assert.deepEqual(got, { p1: { about: '차단기 과제를 수행하고 있습니다', account: '' } });
  });
  t('고른 과제의 연구 내용(연구개발 계획)을 근거로 용도·구매사유를 저절로 쓴다', () => {
    assert.equal(reasons().length, 1, `사유를 쓰지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.match(reasons()[0].input, /과제 내용\(R&D 탭의 연구 내용 — 연구개발 계획·진행 기록\):\\n<<<\\n\[연구개발 계획 — 1차년도\]\\n■ 개발목표/);
    assert.equal(field('reason').value, '차단기 시제품 설계에 AI 도구 활용 역량이 필요함');
    assert.equal(field('use').value, 'AI 설계 도구 학습용');
    assert.equal(doc.querySelector('#gmFields [data-act="reason"]').textContent, '연구 내용으로 쓰기');
  });
  // 2026-12-23 사용자 지정: "이거 기본이 올해인데 차년도 누르면 내년연구내용으로 넣을 수 있도록 해줘"
  const nextBtn = () => doc.querySelector('#gmFields [data-act="reason-next"]');
  t('사유 칸의 차년도 단추 — 다음 차년도가 있는 R&D 과제라 연구 내용으로 쓰기 앞에 서고, 올해 기준이라 꺼져 있다', () => {
    assert.ok(nextBtn() && !nextBtn().classList.contains('hidden'));
    assert.deepEqual([...doc.querySelectorAll('#gmFields .gm-reason-acts button')].map((b) => b.textContent), ['차년도', '연구 내용으로 쓰기']);
    assert.equal(nextBtn().getAttribute('aria-pressed'), 'false');
    assert.match(nextBtn().title, /다음 차년도\(2차년도\)의 연구 내용을 근거로 사유를 씁니다/);
    assert.match(doc.querySelector('#gmFields [data-act="reason"]').title, /올해\(1차년도\) 연구 내용/);
  });
  nextBtn().click();
  await settle(200);
  t('차년도를 누르면 다음 차년도의 연구 내용으로 사유를 다시 쓴다 — 단추가 켜지고, 그 차년도의 계획서가 없으면 앞 차년도의 계획으로 썼다고 알린다', () => {
    assert.equal(reasons().length, 2);
    assert.match(reasons()[1].input, /과제 내용\(R&D 탭의 연구 내용 — 다음 차년도인 2차년도의 연구개발 계획·진행 기록\):\\n<<<\\n\[연구개발 계획 — 1차년도\]/);
    assert.match(reasons()[1].input, /집행 시기: 다음 차년도\(2차년도\) — 그 차년도에 쓸 것이므로/);
    assert.equal(nextBtn().getAttribute('aria-pressed'), 'true');
    assert.match(doc.getElementById('gmStatus').textContent, /^사유를 썼습니다\(API 키\).*2차년도의 연구개발 계획이 없어 1차년도의 계획을 근거로 했습니다/);
  });
  doc.querySelector('#gmFields [data-act="reason"]').click();
  await settle(200);
  t('연구 내용으로 쓰기를 누르면 올해 차년도의 연구 내용으로 돌아온다 — 차년도는 꺼진다', () => {
    assert.equal(reasons().length, 3);
    assert.doesNotMatch(reasons()[2].input, /다음 차년도/);
    assert.equal(nextBtn().getAttribute('aria-pressed'), 'false');
  });
  t('공문의 첨부는 오린 견적서와 강의 내용 두 줄 — PDF 도 둘', () => {
    assert.match(body(), /※ 첨 부\n {4}1\. 견적서 1부\.\n {4}2\. 강의 내용 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSavePdf').textContent, /첨부 PDF 2개 저장 \(견적서 · 강의 내용\)/);
  });

  type(field('use'), '내가 쓴 용도');
  type(doc.getElementById('gmAgentInput'), '사유를 시험 장비 검증 쪽으로 다시 써 줘');
  doc.getElementById('gmAgentGo').click();
  await settle(200);
  const agents = () => asked.filter((a) => a.props.includes('set'));
  t('에이전트 칸 — 적은 말과 지금 초안의 칸·공문을 연구 내용과 함께 넘기고, 고쳐 쓴 용도·사유가 칸과 본문에 들어가며 답이 남는다(사유 쓰기는 다시 부르지 않는다)', () => {
    const ask = agents().at(-1);
    assert.equal(agents().length, 1);
    assert.equal(reasons().length, 3, '채팅 칸의 말은 사유 쓰기(gongmunReason)가 아니라 에이전트(gongmunAgent)로 간다 — 위에서 누른 세 번 그대로');
    assert.match(ask.input, /- reason · 구매사유 \[작성 내용\]: \\"차단기 시제품 설계에 AI 도구 활용 역량이 필요함\\"/);
    assert.match(ask.input, /- total · 합계 \(VAT 포함, 원\) \[읽은 내용\]: 84700/);
    assert.match(ask.input, /사용자의 말:\\n<<<\\n사유를 시험 장비 검증 쪽으로 다시 써 줘\\n>>>/);
    assert.match(ask.input, /\[연구개발 계획 — 1차년도\]/);
    assert.match(ask.input, /지금 공문\(양식 [^)]+\) — 칸으로 만든 글이라 칸을 고치면 따라 바뀝니다\\n제목: Hermes Bot 강의 구매 품의/);
    assert.match(ask.input, /첨부한 파일 2개\(인프런_1\.png, 인프런_2\.png\)는 사용자가 넣은 원래 문서입니다/);
    assert.equal(field('reason').value, '고전압 시험 장비 검증 역량 확보에 필요함');
    assert.equal(field('use').value, '시험 장비 검증 교육용', '고쳐 달라고 했으니 손으로 고친 용도도 바꾼다');
    assert.match(body(), /용도 : 시험 장비 검증 교육용/);
    assert.deepEqual([...doc.querySelectorAll('#gmAgentLog .gm-say')].map((n) => n.textContent),
      ['사유를 시험 장비 검증 쪽으로 다시 써 줘', '사유를 시험 장비 검증 쪽으로 고쳤습니다']);
    assert.equal(doc.getElementById('gmAgentInput').value, '');
    assert.match(doc.getElementById('gmStatus').textContent, /^에이전트가 구매사유 · 용도을\(를\) 고쳤습니다\(API 키\)/);
  });
  // 2026-12-23 사용자 지정: "채팅으로 요청하면 내용을 작성해줘야지. 채팅은 에이전트지, 공문/작성내용/읽은내용 같이 사용할 수 있게 해줘, 작성내용에만 넣지 말고 쓰기읽기권한도 다 주고".
  t('에이전트 칸은 작성 내용 탭 안이 아니라 탭 카드 몸통의 끝에 있다 — 공문·작성 내용·읽은 내용 어느 탭에서도 보인다', () => {
    const agent = doc.getElementById('gmAgent');
    assert.equal(agent.closest('#gmDraft'), null);
    assert.equal(agent.parentElement.id, 'gmWorkspaceBody');
    assert.equal(doc.getElementById('gmWorkspaceBody').lastElementChild, agent, '읽은 내용 칸 뒤 — 비교작성의 두 칸 아래');
    for (const tab of ['gmViewRead', 'gmViewDoc', 'gmViewDraft']) {
      doc.getElementById(tab).click();
      assert.equal(doc.getElementById(tab).getAttribute('aria-selected'), 'true', tab);
      assert.ok(!agent.classList.contains('hidden') && !agent.hidden, `${tab} 에서도 에이전트 칸이 보인다`);
    }
    assert.match(agent.querySelector('.gm-label').textContent, /^에이전트 공문 · 작성 내용 · 읽은 내용을 읽고 고칩니다$/);
  });
  doc.getElementById('gmViewRead').click();
  type(doc.getElementById('gmAgentInput'), '12개월 구독으로 합계 계산해서 넣어 줘');
  doc.getElementById('gmAgentGo').click();
  await settle(200);
  t('에이전트 — 읽은 내용 탭에서 말해도 읽은 칸(합계·품목 요지)과 품목 표를 고치고, 앞서 주고받은 말이 같이 간다. 고친 칸은 손으로 고친 것처럼 남는다', () => {
    const ask = agents().at(-1);
    assert.equal(agents().length, 2);
    assert.match(ask.input, /앞서 주고받은 말\(오래된 것부터\):\\n사용자: 사유를 시험 장비 검증 쪽으로 다시 써 줘\\n에이전트: 사유를 시험 장비 검증 쪽으로 고쳤습니다\\n\\n사용자의 말:\\n<<<\\n12개월 구독으로 합계 계산해서 넣어 줘/);
    assert.equal(field('total').value, '1,016,400');
    assert.equal(field('gist').value, 'Hermes Bot 강의 12개월');
    assert.equal(field('summary').value, 'Hermes Bot 강의 12개월을 구매하고자', '요약은 품목 요지를 따라간다');
    assert.match(doc.getElementById('gmItems').textContent, /Hermes Bot 강의12개월 구독 · 12개월 · 1,016,400원/);
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true', '보던 탭 그대로');
    assert.match(body(), /구매금액 : 1,016,400원 \(VAT 포함\)/);
    assert.match(doc.getElementById('gmTitle').value, /^Hermes Bot 강의 12개월 구매 품의$/);
    assert.equal([...doc.querySelectorAll('#gmAgentLog .gm-say')].at(-1).textContent, '84,700원 × 12개월 = 1,016,400원으로 합계와 품목을 고쳤습니다');
  });
  doc.getElementById('gmViewDoc').click();
  type(doc.getElementById('gmAgentInput'), '본문에 구독 기간 줄을 넣어 줘');
  doc.getElementById('gmAgentGo').click();
  await settle(200);
  t('에이전트 — 공문 탭에서 본문을 고쳐 달라고 하면 본문이 직접 고친 글로 바뀌고(양식으로 다시 만들기가 되돌린다), 칸은 그대로다', () => {
    assert.equal(agents().length, 3);
    assert.equal(body(), '1. 고친 본문\n    - 구독 기간 : 2027. 1. ~ 12.');
    assert.ok(!doc.getElementById('gmEdited').classList.contains('hidden'), '직접 고친 글 알림');
    assert.equal(field('total').value, '1,016,400');
    doc.getElementById('gmRegen').click();
    assert.match(body(), /구매금액 : 1,016,400원 \(VAT 포함\)/);
    assert.ok(doc.getElementById('gmEdited').classList.contains('hidden'));
  });
  t('에이전트 칸은 여러 줄 작성 칸이다 — 글칸이 위에 홀로 폭을 다 쓰고, 아래 줄에 반짝이 · Enter 안내 · 보내기(한 줄 칸인 공문 검색은 그대로)', () => {
    const bar = doc.querySelector('#gmAgent .ask-bar');
    assert.ok(bar.classList.contains('ask-composer'));
    const kids = (n) => [...n.children].map((c) => c.tagName + (c.id ? '#' + c.id : '') + (c.className ? '.' + c.className : ''));
    assert.deepEqual(kids(bar), ['TEXTAREA#gmAgentInput', 'DIV.ask-composer-foot']);
    assert.deepEqual(kids(bar.lastElementChild), ['SPAN.sparkle-icon', 'SPAN.ask-composer-hint', 'BUTTON#gmAgentGo.primary']);
    assert.match(bar.querySelector('.ask-composer-hint').textContent, /^Enter 보내기 · Shift\+Enter 줄바꿈$/);
    assert.ok(!doc.querySelector('#gmSearch .ask-bar').classList.contains('ask-composer'), '검색 카드의 에이전트 칸은 한 줄 .ask-bar 그대로');
  });

  doc.getElementById('gmViewDraft').click();
  type(field('total'), '12,000,000');
  t('합계가 한도를 넘으면 읽은 내용 탭이 열린다 — 합계 칸이 그 안에 있다', () => {
    assert.equal(doc.getElementById('gmViewRead').getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmReadView').hidden);
    assert.match(doc.getElementById('gmLimit').textContent, /읽은 문서의 합계 칸을 고쳐 주세요/);
  });
  doc.querySelector('#gmProjInfo [data-act="rnd"]').click();
  await settle();
  t('과제 기본 내용의 R&D 탭 단추는 R&D 탭으로 간다', () => assert.ok(doc.getElementById('tabRnd').classList.contains('active')));
  Object.assign(globalThis, { OffscreenCanvas: kept.canvas, createImageBitmap: kept.bitmap });
}

console.log('공문 탭 — 보고 있는 탭 통째로 캡처해 읽기(2026-10-08, 아이콘 단추): 권한 → 한 화면씩 찍기 → A4 장 → 다섯 장과 화면 글자 읽기, 나머지는 첨부에만 → 수강료 칸을 오린 교육 견적서 · 교육 내용 PDF');
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    // 첨부가 있으면 content 는 목록(글·그림), 없으면(사유 쓰기) 글 하나다.
    const content = body.messages[0].content;
    const input = JSON.stringify(content);
    asked.push({ props, input, images: Array.isArray(content) ? content.filter((c) => c.type === 'image').length : 0 });
    let record;
    if (props.includes('parts')) {
      // 읽기는 보낸 다섯 장 가운데 첫 장을 교육 안내문, 둘째 장을 교육 내용으로 가리고 나머지는 적지 않았다 — 뒷장이 이어 받는지 본다.
      // 첫 장의 수강료 칸(quoteArea)을 짚었다 — 그 칸을 오려 교육 견적서로 첨부하는지 본다(2026-10-08 사용자 지정).
      const names = [...new Set([...input.matchAll(/화면캡처_inflearn\.com_\d{4}-\d{2}-\d{2}_\d+\.png/g)].map((m) => m[0]))];
      record = {
        docType: 'course', provider: '인프런', course: '[단테랩스] Hermes Bot × OpenAI Dots', fee: 84700, summary: '인프런 온라인 강의 안내 84,700원',
        place: '온라인', hours: '7분(수업 19개)', topics: '두 봇 지도와 하이라이트 릴 · 봇 하나로 놀기', purpose: 'AI 봇 활용 역량 강화',
        parts: [{ file: names[0], kind: 'course' }, { file: names[1], kind: 'content' }],
        quoteArea: [{ file: names[0], left: 5, top: 10, right: 95, bottom: 40 }],
      };
    } else if (props.includes('reason')) {
      record = { reason: '과제의 AI 봇 플랫폼 활용 역량 확보에 필요함', purpose: null };
    } else {
      throw new Error(`모르는 작업: ${props}`);
    }
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'edu', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', about: '', content: 'AI 도구를 설계 검토에 활용', account: '' }],
  };
  const { window, calls } = await boot(saved, { fetchImpl });
  const doc = window.document;
  // 가짜 크롬 — 이 창(7)에서 보고 있는 탭(11)은 인프런 강의 화면이고, Outlook 받은 편지함(12)은 뒤에 있다(찍히면 안 된다):
  // 높이 6000, 뷰포트 600×1000(폭이 좁아 A4 장이 일곱 장 나온다 — 읽기 다섯 장 + 첨부만 두 장).
  const page = { scrollY: 0, steps: [], done: null };
  const perms = { asked: 0, has: false };
  const tabs = [
    { id: 11, url: 'https://www.inflearn.com/course/hermes-bot', title: 'Hermes Bot 강의 - 인프런', status: 'complete' },
    { id: 12, url: 'https://outlook.office.com/mail/', title: '메일 - 받은 편지함 - Outlook', status: 'complete' },
  ];
  const front = { id: 11 };
  const fronted = [];
  Object.assign(window.chrome, {
    windows: { getCurrent: async () => ({ id: 7 }) },
    permissions: { contains: async () => perms.has, request: async (p) => { perms.asked++; calls.permissions = p; perms.has = true; return true; } },
  });
  window.chrome.tabs.query = async (q) => (q.windowId !== 7 ? [] : tabs.filter((t) => !q.active || t.id === front.id).map((t) => ({ ...t, active: t.id === front.id })));
  window.chrome.tabs.update = async (id, props) => { if (props.active) { front.id = id; fronted.push(id); } return { id }; };
  window.chrome.tabs.get = async (id) => ({ ...tabs.find((t) => t.id === id), active: id === front.id });
  window.chrome.tabs.captureVisibleTab = async (windowId, opts) => {
    assert.equal(front.id, 11, '찍을 때는 고른 탭이 앞에 있어야 한다');
    calls.shots = (calls.shots || 0) + 1;
    calls.shotOpts = [windowId, opts];
    return `data:image/png;base64,${PNG.toString('base64')}`;
  };
  window.chrome.scripting.executeScript = async ({ target, func, args }) => {
    assert.equal(target.tabId, 11);
    if (func.name === 'pageInfo') {
      return [{ result: { url: 'https://www.inflearn.com/course/hermes-bot', title: 'Hermes Bot 강의 - 인프런', scrollHeight: 6000, viewportHeight: 1000, viewportWidth: 600, dpr: 1, scrollY: 0,
        text: '강의 소개\n\n\n교육비  84,700원\n커리큘럼\n섹션 1. 두 봇 지도' } }];
    }
    if (func.name === 'pageStep') { page.steps.push(args); page.scrollY = Math.min(args[0], 5000); return [{ result: page.scrollY }]; }
    if (func.name === 'pageDone') { page.done = args[0]; return [{ result: null }]; }
    throw new Error(`모르는 함수 ${func.name}`);
  };
  // 가짜 캔버스 — 장마다 1×1 PNG 를 낸다(PDF 로 묶을 수 있는 진짜 그림). 그림은 뷰포트와 같은 폭(배율 1).
  const canvases = [];
  const kept = { canvas: globalThis.OffscreenCanvas, bitmap: globalThis.createImageBitmap, file: globalThis.File };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; canvases.push([w, h]); }
    getContext() { return { fillRect() {}, drawImage() {} }; }
    async convertToBlob({ type }) { return new window.Blob([PNG], { type }); }
  };
  globalThis.createImageBitmap = async () => ({ width: 600, height: 1000, close() {} });
  globalThis.File = window.File;   // 캡처가 만드는 File 을 이 창의 FileReader 가 읽을 수 있어야 한다
  const blobs = [];
  globalThis.URL.createObjectURL = (b) => { blobs.push(b); return 'blob:gongmun-cap'; };
  globalThis.URL.revokeObjectURL = () => {};
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  await settle();
  const tabBtn = () => doc.querySelector('#gmCapture [data-pick="tab"]');
  const partBtn = () => doc.querySelector('#gmCapture [data-pick="part"]');
  t('문서 넣는 곳 아래에 단추 둘 — 전체(보고 있는 탭 통째로)와 부분(골라 캡처). 탭 목록은 없다', () => {
    const box = doc.getElementById('gmCapture');
    assert.ok(box.closest('#gmIntake'), '문서 넣는 곳 안에 있어야 한다');
    assert.equal(tabBtn().textContent, '전체', '전체 · 부분 — 글자가 보인다');
    assert.ok(tabBtn().querySelector('svg'));
    assert.match(tabBtn().title, /보고 있는 웹페이지를 위에서 아래까지 캡처/);
    assert.equal(partBtn().textContent, '부분');
    assert.equal(partBtn().getAttribute('aria-pressed'), 'false');
    assert.ok(!tabBtn().disabled && !partBtn().disabled);
    assert.equal(doc.getElementById('gmTabs'), null);
  });
  tabBtn().click();
  await settle(40);
  t('아이콘을 누르면 먼저 사이트 접근 권한(<all_urls>)을 묻고, 보고 있는 탭을 찍는 동안 단추와 파일 고르기가 잠긴다', () => {
    assert.deepEqual(fronted, [11]);
    assert.equal(perms.asked, 1);
    assert.deepEqual(calls.permissions, { origins: ['<all_urls>'] });
    assert.ok(tabBtn().disabled && partBtn().disabled);
    assert.ok(doc.getElementById('gmFile').disabled);
    assert.equal(doc.getElementById('gmDropLead').textContent, '캡처하는 중…');
    assert.match(doc.getElementById('gmStatus').textContent, /캡처하는 중/);
  });
  // 여섯 화면 × 0.6초 틈 — 실제 시간으로 기다린다.
  await settle(6 * 650 + 900);
  t('한 화면씩 여섯 번 찍고(둘째부터 고정 띠 숨김) 자리를 되돌린 뒤, A4 비율의 일곱 장으로 잘랐다', () => {
    assert.equal(calls.shots, 6);
    assert.deepEqual(calls.shotOpts, [7, { format: 'png' }]);
    assert.deepEqual(page.steps, [[0, false], [1000, true], [2000, true], [3000, true], [4000, true], [5000, true]]);
    assert.equal(page.done, 0);
    assert.equal(canvases.length, 8, 'A4 일곱 장 + 오린 교육 견적서 한 장');
    assert.deepEqual(canvases[0], [600, 849]);
    assert.deepEqual(canvases[7], [576, 336], '첫 장의 수강료 칸(5~95% × 10~40%)을 둘레 18px 더 넣어 오렸다');
    assert.ok(!tabBtn().disabled && !partBtn().disabled);
  });
  t('뒤에 있던 메일함은 앞에 나오지 않는다 — 보던 탭 그대로', () => {
    assert.deepEqual(fronted, [11, 11]);
    assert.equal(front.id, 11);
  });
  t('읽기에는 앞 다섯 장과 화면 글자(머리말 달림)가 가고, 두 장은 첨부에만 들어간다', () => {
    const read = asked.find((a) => a.props.includes('parts'));
    assert.ok(read, `읽기를 부르지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.equal(read.images, 5);
    assert.match(read.input, /첨부한 문서 5장\(파일 이름: 화면캡처_inflearn\.com_\d{4}-\d{2}-\d{2}_1\.png, [^)]*_5\.png\)/);
    assert.match(read.input, /\[웹페이지 글자 — Hermes Bot 강의 - 인프런\] https:\/\/www\.inflearn\.com\/course\/hermes-bot\\n강의 소개\\n\\n교육비 84,700원/);
    const src = doc.getElementById('gmSource').textContent;
    assert.match(src, /화면캡처_inflearn\.com_\d{4}-\d{2}-\d{2} 7장/, '파일 줄은 묶어 적는다');
    assert.match(src, /캡처 7장 가운데 앞 5장만 읽었습니다 — 나머지 2장은 첨부 PDF 에만 들어갑니다/);
  });
  t('읽은 칸 — 교육명·교육비·교육기관, 온라인이라 제목은 "… 온라인교육 품의", 과제 내용으로 교육사유', () => {
    assert.equal(field('course').value, '[단테랩스] Hermes Bot × OpenAI Dots');
    assert.equal(field('provider').value, '인프런');
    assert.equal(field('fee').value, '84,700');
    assert.equal(field('mode').value, '온라인교육');
    assert.equal(field('reason').value, '과제의 AI 봇 플랫폼 활용 역량 확보에 필요함',
      `사유가 비었다 — 부른 작업: ${asked.map((a) => a.props.slice(0, 2).join('|')).join(', ')} · 상태: ${doc.getElementById('gmStatus').textContent}`);
    assert.equal(doc.getElementById('gmTitle').value, '차단기 과제 수행을 위한 온라인교육 품의');
  });
  t('첨부 — 수강료 칸을 오린 그림이 교육 견적서, 페이지 일곱 장(안내문 장까지)은 교육 내용이고, 본문 ※ 첨부는 그 두 줄', () => {
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 교육 견적서 · 교육 내용 7장/);
    assert.match(doc.getElementById('gmBody').value, /※ 첨 부\n {4}1\. 교육 견적서 1부\.\n {4}2\. 교육 내용 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmSavePdf').textContent, /첨부 PDF 2개 저장 \(교육 견적서 · 교육 내용\)/);
    const cut = doc.getElementById('gmCut');
    assert.ok(!cut.classList.contains('hidden'), '오린 교육 견적서를 보여 준다');
    assert.match(cut.querySelector('.gm-cut-head').textContent, /^교육 견적서가격과 그 둘레를 오렸습니다 — 화면캡처_inflearn\.com_\d{4}-\d{2}-\d{2}_1\.png$/);
    assert.ok(!/교육 견적서|교육 내용/.test(doc.getElementById('gmNeed').textContent), '두 첨부가 다 있으니 남은 것에 없다');
  });
  doc.getElementById('gmSavePdf').click();
  await settle(800);
  await ta('첨부 PDF 저장 — 교육 견적서 PDF(오린 한 쪽)와 교육 내용 PDF(일곱 쪽)가 내려받아진다', async () => {
    assert.deepEqual(calls.downloads.map((d) => d.filename.replace(/_\d{4}-\d{2}-\d{2}/, '')), ['교육견적서_인프런.pdf', '교육내용_인프런.pdf']);
    const { PDFDocument } = await import('../vendor/pdf-lib.esm.min.js');
    const pages = [];
    for (const b of blobs) pages.push((await PDFDocument.load(new Uint8Array(await b.arrayBuffer()))).getPageCount());
    assert.deepEqual(pages, [1, 7]);
  });
  doc.querySelector('#gmCut [data-cut="off"]').click();
  await settle();
  t('원래 장으로 — 수강료 칸이 없으니 교육 견적서가 남은 것이 되고, 넣는 곳은 교육 견적서를 넣으라고 한다(본문 ※ 첨부는 두 줄 그대로)', () => {
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 교육 내용 7장/);
    assert.match(doc.getElementById('gmBody').value, /※ 첨 부\n {4}1\. 교육 견적서 1부\.\n {4}2\. 교육 내용 1부\.  끝\.$/);
    assert.match(doc.getElementById('gmNeed').textContent, /교육 견적서\(첨부\)/);
    assert.equal(doc.getElementById('gmDropLead').textContent, '교육 견적서(수강료 화면) 더 넣기');
  });
  const readBefore = asked.length;
  tabBtn().click();
  await settle(40);
  doc.querySelector('#gmKinds [data-kind="purchase"]').click();
  await settle(6 * 650 + 900);
  t('찍는 동안 다른 종류로 옮기면 찍은 화면을 거기에 넣지 않고 까닭을 말한다', () => {
    assert.match(doc.getElementById('gmStatus').textContent, /^찍는 동안 다른 종류나 카드로 옮겨 찍은 화면을 넣지 않았습니다/);
    assert.equal(asked.length, readBefore, '읽지도 않는다');
    assert.ok(doc.getElementById('gmDraft').classList.contains('hidden'), '구매 초안이 생기지 않는다');
  });
  Object.assign(globalThis, { OffscreenCanvas: kept.canvas, createImageBitmap: kept.bitmap, File: kept.file });
}

console.log('공문 탭 — 부분 골라 캡처(2026-10-08 "탭이 아니라 프레임으로 선택"): 페이지 위에서 고르기 → 고르기 취소 → 다시 골라 eClass 본문 틀·상자 → 틀 안을 내리며 찍기 → 고른 것만 읽기');
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    const content = body.messages[0].content;
    const input = JSON.stringify(content);
    asked.push({ props, input, images: Array.isArray(content) ? content.filter((c) => c.type === 'image').length : 0 });
    let record;
    if (props.includes('parts')) {
      const names = [...new Set([...input.matchAll(/화면캡처_eclass\.krs\.co\.kr_\d{4}-\d{2}-\d{2}_\d+\.png/g)].map((m) => m[0]))];
      record = {
        docType: 'course', provider: '한국전력기술교육원', course: '전력전자 실무', fee: 330000, summary: '전력전자 실무 교육 안내 330,000원',
        place: '대전', hours: '16시간', topics: '컨버터 설계', purpose: '차단기 설계 역량 강화',
        parts: [{ file: names[0], kind: 'course' }, { file: names[1], kind: 'content' }],
      };
    } else if (props.includes('reason')) {
      record = { reason: '과제의 차단기 설계 역량 확보에 필요함', purpose: null };
    } else {
      throw new Error(`모르는 작업: ${props}`);
    }
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'edu', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', about: '', content: '차단기 설계', account: '' }],
  };
  const { window, calls } = await boot(saved, { fetchImpl });
  const doc = window.document;
  // 가짜 크롬 — 보고 있는 탭(41)은 eClass 포털: 본문은 틀(iframe, frameId 5 — 테두리 1, 안쪽 1200×700, 안이 2000 높이로 따로 내려간다)이고,
  // 그 아래 교육비 상자(800×300)가 있다. 창은 1200×1000. 다른 틀(광고, frameId 6)도 있다.
  const perms = { has: false };
  const front = { id: 41 };
  const ran = [];
  const shots = [];
  const win = { scrollY: 0, inner: 0, hidden: false };
  const frame5 = { scrollY: 0, done: null };
  let pending = null;   // 페이지 위의 고르기 — 테스트가 사용자 대신 풀어 준다
  const PARTS = [
    { n: 1, tag: 'iframe', title: '교육 안내', frame: { href: null, src: 'https://eclass.krs.co.kr/notice/view?id=7', name: 'content-iframe', w: 1200, h: 700 } },
    { n: 2, tag: 'div', title: '교육비', frame: null },
  ];
  const PLACE = { 1: { top: 80, left: 0, width: 1202, height: 702, frame: true, text: '' }, 2: { top: 900, left: 100, width: 800, height: 300, frame: false, text: '교육비 330,000원 (부가세 포함)' } };
  Object.assign(window.chrome, {
    windows: { getCurrent: async () => ({ id: 7 }) },
    permissions: { contains: async () => perms.has, request: async () => { perms.has = true; return true; } },
  });
  window.chrome.tabs.query = async (q) => (q.windowId === 7 && q.active ? [{ id: 41, url: 'https://eclass.krs.co.kr/eClassVer4/Home/Index', title: 'e-Class', active: true, status: 'complete' }] : []);
  window.chrome.tabs.update = async (id) => ({ id });
  window.chrome.tabs.get = async (id) => ({ id, active: id === front.id, status: 'complete' });
  window.chrome.tabs.captureVisibleTab = async () => { shots.push([win.scrollY, frame5.scrollY]); return `data:image/png;base64,${PNG.toString('base64')}`; };
  window.chrome.scripting.executeScript = async ({ target, func, args = [] }) => {
    assert.equal(target.tabId, 41);
    ran.push([target.frameIds?.[0] ?? (target.allFrames ? 'all' : 'top'), func.name, ...args]);
    if (func.name === 'pagePick') return new Promise((resolve) => { pending = (parts) => { pending = null; resolve([{ result: parts }]); }; });
    if (func.name === 'pickCancel') { pending?.(null); return [{ result: true }]; }
    if (target.allFrames) {
      assert.equal(func.name, 'frameProbe');
      return [
        { frameId: 0, result: { href: 'https://eclass.krs.co.kr/eClassVer4/Home/Index', name: '', w: 1200, h: 1000, child: false } },
        { frameId: 5, result: { href: 'https://eclass.krs.co.kr/notice/view?id=7', name: 'content-iframe', w: 1200, h: 700, child: true } },
        { frameId: 6, result: { href: 'https://ads.example/', name: 'ad', w: 300, h: 250, child: true } },
      ];
    }
    if (target.frameIds) {
      assert.deepEqual(target.frameIds, [5], '본문 틀 안에서만');
      if (func.name === 'pageInfo') return [{ result: { url: 'https://eclass.krs.co.kr/notice/view?id=7', title: '교육 안내', scrollHeight: 2000, viewportHeight: 700, viewportWidth: 1200, dpr: 1, scrollY: 0, text: '전력전자 실무 교육 안내\n교육기간 11/3~11/4' } }];
      if (func.name === 'pageStep') { frame5.scrollY = Math.min(args[0], 1300); return [{ result: frame5.scrollY }]; }
      if (func.name === 'pageDone') { frame5.done = args[0]; frame5.scrollY = args[0]; return [{ result: null }]; }
      throw new Error(`틀 안에서 모르는 함수 ${func.name}`);
    }
    const p = PLACE[args[0]];
    if (func.name === 'partInfo') {
      return [{ result: { url: 'https://eclass.krs.co.kr/eClassVer4/Home/Index', title: 'e-Class', vw: 1200, vh: 1000, scrollY: win.scrollY, top: p.top, width: p.width, height: p.height,
        edge: { top: 1, left: 1, w: p.width - 2, h: p.height - 2 }, frame: p.frame, box: null, text: p.text } }];
    }
    if (func.name === 'partStep') {
      win.hidden = true;
      if (args[1] != null) win.scrollY = Math.min(p.top + args[1], 400);   // 부분의 머리 + rel 로 — 페이지 높이 1400
      return [{ result: { top: p.top - win.scrollY, left: p.left, width: p.width, height: p.height, inner: 0, clip: { top: 0, left: 0, bottom: 1000, right: 1200 } } }];
    }
    if (func.name === 'partDone') { win.hidden = false; win.scrollY = 0; return [{ result: null }]; }
    throw new Error(`모르는 함수 ${func.name}`);
  };
  const canvases = [];
  const kept = { canvas: globalThis.OffscreenCanvas, bitmap: globalThis.createImageBitmap, file: globalThis.File };
  globalThis.OffscreenCanvas = class {
    constructor(w, h) { this.width = w; this.height = h; this.drawn = []; canvases.push(this); }
    getContext() { const c = this; return { fillRect() {}, drawImage(bm, ...a) { c.drawn.push(a); } }; }
    async convertToBlob({ type }) { return new window.Blob([PNG], { type }); }
  };
  globalThis.createImageBitmap = async () => ({ width: 1200, height: 1000, close() {} });
  globalThis.File = window.File;
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const tabBtn = () => doc.querySelector('#gmCapture [data-pick="tab"]');
  const partBtn = () => doc.querySelector('#gmCapture [data-pick="part"]');
  await settle();
  partBtn().click();
  await settle(30);
  t('"부분 골라 캡처"를 누르면 권한을 묻고 보고 있는 탭에 고르기 막을 씌운다 — 단추는 "고르기 취소"가 되고, 탭 단추만 잠긴다(파일 넣기는 그대로)', () => {
    assert.ok(perms.has);
    assert.deepEqual(ran.map((r) => r.slice(0, 2)), [['top', 'pdfType'], ['top', 'pdfType'], ['top', 'pagePick']],
      '찍기 전에 PDF 탭인지 본다(2026-11-03) — PDF 부분 잘라 내기(cropFrontPdf, 2026-11-20)가 한 번, 파일 그대로 받기(frontPdf)가 한 번');
    assert.equal(partBtn().textContent, '고르기 취소');
    assert.equal(partBtn().getAttribute('aria-pressed'), 'true');
    assert.ok(!partBtn().disabled && tabBtn().disabled);
    assert.ok(!doc.getElementById('gmFile').disabled);
    assert.match(doc.getElementById('gmStatus').textContent, /캡처할 부분\(프레임\)을 누르세요 — 여러 개 고를 수 있고/);
  });
  partBtn().click();
  await settle(30);
  t('고르기 취소를 누르면 페이지의 막을 걷고(pickCancel) 단추가 돌아온다 — 아무것도 찍지 않는다', () => {
    assert.deepEqual(ran.map((r) => r[1]), ['pdfType', 'pdfType', 'pagePick', 'pickCancel']);
    assert.equal(pending, null);
    assert.equal(partBtn().textContent, '부분');
    assert.ok(!tabBtn().disabled);
    assert.equal(doc.getElementById('gmStatus').textContent, '부분 고르기를 그만뒀습니다.');
    assert.equal(shots.length, 0);
  });
  partBtn().click();
  await settle(30);
  ran.length = 0;
  pending(PARTS);   // 사용자가 본문 틀과 교육비 상자를 눌러 고르고 페이지 위쪽 띠의 캡처를 눌렀다
  await settle(30);
  t('고른 뒤 찍는 동안은 단추와 파일 넣기가 잠긴다', () => {
    assert.ok(tabBtn().disabled && partBtn().disabled);
    assert.equal(partBtn().textContent, '부분');
    assert.ok(doc.getElementById('gmFile').disabled);
    assert.match(doc.getElementById('gmStatus').textContent, /캡처하는 중/);
  });
  // 틀 안 세 화면 + 상자 한 화면 × 0.6초
  await settle(4 * 650 + 1200);
  t('본문 틀은 frameProbe 로 frameId 5 를 맞춰 틀 안을 0·700·1300 으로 내리며 찍고, 상자는 창을 내려 한 번 — 끝에 자리를 다 되돌린다', () => {
    const order = ran.filter((r) => r[1] !== 'partInfo').map((r) => r.join(' '));
    assert.deepEqual(order, [
      'all frameProbe', '5 pageInfo', 'top partStep 1 0 ', '5 pageStep 0 false', '5 pageStep 700 true', '5 pageStep 1300 true', '5 pageDone 0', 'top partDone 1',
      'top partStep 2 0 ', 'top partDone 2',
    ]);
    assert.deepEqual(shots, [[80, 0], [80, 700], [80, 1300], [400, 0]]);
    assert.deepEqual([win.scrollY, win.hidden, frame5.done], [0, false, 0]);
  });
  t('장은 고른 칸만 오린다 — 틀은 테두리 안쪽(창 폭 밖은 뺀다) 1199 폭(짧은 꼬리 304 는 앞 장에 붙어 한 장), 상자는 800 폭', () => {
    assert.deepEqual(canvases.map((c) => [c.width, c.height]), [[1199, 2000], [800, 300]]);
    assert.deepEqual(canvases[0].drawn[0], [1, 1, 1199, 700, 0, 0, 1199, 700], '창 안 (1,1) 에서 1199×700 을 오려 장의 맨 위에');
    assert.deepEqual(canvases[1].drawn[0], [100, 500, 800, 300, 0, 0, 800, 300], '창이 400 까지만 내려가 상자는 창 안 500 에 있다');
  });
  t('읽기에는 고른 것만 — 장 둘과 틀 안의 글자·상자의 글자(머리말에 고른 칸 이름)', () => {
    const read = asked.find((a) => a.props.includes('parts'));
    assert.ok(read, `읽기를 부르지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.equal(read.images, 2);
    assert.match(read.input, /\[웹페이지 글자 — e-Class — 교육 안내\] https:\/\/eclass\.krs\.co\.kr\/notice\/view\?id=7\\n전력전자 실무 교육 안내/);
    assert.match(read.input, /\[웹페이지 글자 — e-Class — 교육비\] https:\/\/eclass\.krs\.co\.kr\/eClassVer4\/Home\/Index\\n교육비 330,000원/);
    assert.match(doc.getElementById('gmSource').textContent, /화면캡처_eclass\.krs\.co\.kr_\d{4}-\d{2}-\d{2}_1\.png, 화면캡처_eclass\.krs\.co\.kr_\d{4}-\d{2}-\d{2}_2\.png/);
    assert.equal(doc.querySelector('#gongmun [data-key="course"]').value, '전력전자 실무');
  });
  t('고른 칸마다 한 묶음 — 틀(교육 안내문)과 상자(교육 내용) 모두 교육 내용이고, 견적서가 없으니 교육 견적서가 남은 것', () => {
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 교육 내용 2장/);
    assert.match(doc.getElementById('gmNeed').textContent, /교육 견적서\(첨부\)/);
    assert.equal(doc.getElementById('gmDropLead').textContent, '교육 견적서(수강료 화면) 더 넣기');
  });
  Object.assign(globalThis, { OffscreenCanvas: kept.canvas, createImageBitmap: kept.bitmap, File: kept.file });
}

console.log('공문 탭 — 글 붙여넣기(2026-12-14 사용자 지정: "여기 이력 복사해서 붙여 넣기도 되도록 해줘"): 파일 칸에 초점이 있어도, 엑셀 표의 그림이 딸려 와도 글로 읽는다');
{
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    const content = body.messages[0].content;
    asked.push({ props, input: JSON.stringify(content), images: Array.isArray(content) ? content.filter((c) => c.type === 'image').length : 0 });
    const record = props.includes('parts')
      // 자문위원은 자문 건(cases — 2026-12-14 자문 건 표)으로 읽고, 자문위원·소속직위 칸은 그 표에서 센다(consultAuto).
      ? { docType: 'other', cases: [{ name: '조민철', org: 'KOMSA', title: '부장' }, { name: '박혜리', org: 'KMI', title: '실장' }, { name: '최정환', org: '한국해양대학교', title: '교수' }], summary: '자문위원 명단 3명' }
      : { reason: '과제의 IMO 문서 작성에 외부 전문가의 검토가 필요함', purpose: 'IMO 문서 검토' };
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'consult', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', about: '', content: 'MVDC 선내 전력망용 전력변환기 설계·시험', account: '' }],
  };
  const { window } = await boot(saved, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  await settle();
  // 클립보드 — 엑셀에서 복사한 표는 글(탭으로 나뉜 칸)과 그 표의 그림(이름 없는 image.png)이 함께 온다.
  const paste = (target, text, files = []) => {
    const ev = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'clipboardData', { value: { files, getData: (type) => (type === 'text/plain' ? text : '') } });
    target.dispatchEvent(ev);
    return ev;
  };
  const reads = () => asked.filter((a) => a.props.includes('parts'));
  const readDone = async (n) => {
    for (let i = 0; i < 40 && reads().length < n; i++) await settle(50);
    for (let i = 0; i < 40 && doc.getElementById('gmFile').disabled; i++) await settle(50);
  };
  const sheet = () => new window.File(['png'], 'image.png', { type: 'image/png' });
  // 상자를 눌러 파일 고르기를 닫으면 초점이 숨은 파일 칸에 남는다 — 그 칸이 붙여넣기의 대상이 된다.
  const first = paste(doc.getElementById('gmFile'), 'KOMSA\t조민철\t부장\nKMI\t박혜리\t실장\n한국해양대학교\t최정환\t교수');
  await readDone(1);
  t('파일 칸에 초점이 있어도 붙여 넣은 자문위원 명단을 글로 읽는다', () => {
    assert.ok(first.defaultPrevented);
    const read = reads()[0];
    assert.ok(read, `읽기를 부르지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.equal(read.images, 0);
    assert.match(read.input, /KOMSA\\t조민철\\t부장/);
    assert.equal(doc.querySelector('#gongmun [data-key="expert"]').value, '조민철 · 박혜리 · 최정환');
    // 자문 내역 탭의 자문 건 표(보기만) · 공문작성 탭 본문의 표 미리보기(2026-12-14 "자문위원 정보를 넣으면 메일이랑 자문내역 공문작성이 추가 되어야지").
    assert.deepEqual([...doc.querySelectorAll('#gmCases .gm-case-name')].map((n) => n.textContent), ['조민철', '박혜리', '최정환']);
    assert.match(doc.getElementById('gmCases').textContent, /메일 주소가 없는 자문위원 3명/);
    assert.ok(!doc.getElementById('gmBodyTables').hidden, '본문의 자문 내용 표를 미리 본다');
    assert.deepEqual([...doc.querySelectorAll('#gmBodyTables tr')].slice(1, 4).map((tr) => tr.children[1].textContent), ['조민철', '박혜리', '최정환']);
  });
  const second = paste(doc.body, '자문 주제\tIMO 정보문서 검토', [sheet()]);
  await readDone(2);
  t('엑셀에서 복사한 표 — 딸려 온 그림이 아니라 글을 읽고(앞서 넣은 명단과 함께), 그림을 첨부로 넣지 않는다', () => {
    assert.ok(second.defaultPrevented);
    const read = reads()[1];
    assert.ok(read, `다시 읽지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.equal(read.images, 0);
    assert.match(read.input, /조민철[\s\S]*IMO 정보문서 검토/);
    assert.doesNotMatch(doc.getElementById('gmSource').textContent, /캡처_/);
  });
  const field = doc.querySelector('#gongmun [data-key="subject"]');
  const typed = paste(field, '냉각 구조 검토', [sheet()]);
  const shot = paste(doc.body, '', [sheet()]);
  await readDone(3);
  t('글 칸 안의 엑셀 글은 여느 붙여넣기로 두고, 글 없는 그림(화면 캡처)은 전처럼 그림으로 읽는다', () => {
    assert.ok(!typed.defaultPrevented, '글 칸의 붙여넣기를 막지 않는다');
    assert.ok(shot.defaultPrevented);
    assert.equal(reads().length, 3, '읽기는 캡처 한 번만 더');
    assert.equal(reads()[2].images, 1);
  });
  await settle(500);
}

console.log('공문 탭 — 원본 첨부(2026-10-15 사용자 지정: "첨부는 파일 자체로 관리하지만 ocr 해서 이것도 필요한 내용으로 넣는 거지"): 그림·PDF 가 아닌 파일은 파일 그대로 첨부하고 글자를 뽑아 함께 읽는다');
{
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const { buildZip } = await import('../src/zip.js');
  // 워드 문서(docx) — 압축 안 한 ZIP 에 본문 XML 하나. 글자 뽑기(src/officetext.js)가 본문을 _rels/.rels 로 찾는다.
  const DOCX = buildZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>교육 계획서</w:t></w:r></w:p><w:p><w:r><w:t>전력변환 설계 실무 3일 과정 &amp; 실습</w:t></w:r></w:p></w:body></w:document>' },
  ], { date: new Date(2026, 9, 15) });
  const HWP = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 1, 2, 3, 4]);
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    const content = body.messages[0].content;
    asked.push({ props, input: JSON.stringify(content), images: Array.isArray(content) ? content.filter((c) => c.type === 'image').length : 0 });
    let record;
    if (props.includes('parts')) {
      record = { docType: 'quote', provider: '한국전력기술교육원', course: '전력변환 설계 실무', from: '2026-10-12', to: '2026-10-14', fee: 450000, summary: '교육 견적서 450,000원', purpose: '설계 역량 강화', parts: [{ file: '교육견적.png', kind: 'quote' }] };
    } else if (props.includes('reason')) {
      record = { reason: '과제의 MVDC 전력변환 설계 역량 확보에 필요함', purpose: '전력변환 회로 설계 역량 강화' };
    } else {
      throw new Error(`모르는 작업: ${props}`);
    }
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'edu', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', about: '', content: 'MVDC 선내 전력망용 전력변환기 설계·시험', account: '' }],
    // 같은 과제가 R&D 탭에도 — 참조자는 그 과제의 YAML(공문.참조자)에서 교육으로 적힌 사람(2026-10-15). 박기도는 합의자라 참조에서 빠진다.
    rndBook: { projects: [{ id: 'p1', name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', refs: { 교육: ['이몽룡', '박기도'], 구매: ['성춘향'] } }] },
  };
  const { window, calls } = await boot(saved, { fetchImpl });
  const doc = window.document;
  globalThis.URL.createObjectURL = () => 'blob:gongmun-test';
  globalThis.URL.revokeObjectURL = () => {};
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  await settle();
  doc.getElementById('gmEvidenceToggle').click();
  const ev = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: { types: ['Files'], files: [
    new window.File([PNG], '교육견적.png', { type: 'image/png' }),
    new window.File([DOCX], '교육계획서.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }),
    new window.File([HWP], '참가신청서.hwp', { type: '' }),
  ] } });
  doc.getElementById('gmIntake').dispatchEvent(ev);
  for (let i = 0; i < 40 && !asked.some((a) => a.props.includes('reason')); i++) await settle(50);
  t('그림은 읽기에 파일째 가고, 워드 문서는 글자를 뽑아 붙여 넣은 글처럼 같이 간다 — 한글 옛 형식(hwp)은 글자 없이 첨부로만', () => {
    const read = asked.find((a) => a.props.includes('parts'));
    assert.ok(read, `읽기를 부르지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.equal(read.images, 1);
    assert.match(read.input, /첨부한 문서 1장\(파일 이름: 교육견적\.png\)/);
    assert.match(read.input, /\[첨부 파일 글자 — 교육계획서\.docx\]\\n교육 계획서\\n전력변환 설계 실무 3일 과정 & 실습/);
    assert.ok(!/참가신청서/.test(read.input), 'hwp 는 읽기에 가지 않는다');
    assert.match(doc.getElementById('gmSource').textContent, /hwp\(한글 옛 형식\) 파일은 글자를 뽑지 못해 첨부로만 넣습니다/);
  });
  t('첨부 목록 — 읽기가 가린 견적서는 교육 견적서, 원본 첨부는 파일 이름 그대로 한 줄씩(갈래의 기본 문서로 묶이지 않는다)', () => {
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 교육 견적서 · 교육계획서 · 참가신청서/);
    assert.match(doc.getElementById('gmBody').value, /※ 첨 부\n {4}1\. 교육 견적서 1부\.\n {4}2\. 교육 내용 1부\.\n {4}3\. 교육계획서 1부\.\n {4}4\. 참가신청서 1부\.  끝\.$/);
  });
  doc.getElementById('gmSavePdf').click();
  await settle(400);
  t('첨부 PDF 저장은 묶는 문서만 — 원본 첨부는 PDF 로 바꾸지 않는다', () => {
    assert.deepEqual(calls.downloads.map((d) => d.filename.replace(/_\d{4}-\d{2}-\d{2}/, '')), ['교육견적서_한국전력기술교육원.pdf']);
  });

  // 공문 작성 — 묶은 PDF 뒤에 원본 첨부를 파일 그대로(이름·종류·바이트) 창의 파일첨부에 올린다.
  const tree = { line: [{ name: '김거화', role: '결재' }], refs: [] };
  let picked = '';
  let sentFiles = [];
  const keep = { create: window.chrome.tabs.create, update: window.chrome.tabs.update, exec: window.chrome.scripting.executeScript };
  window.chrome.tabs.create = async () => ({ id: 79 });
  window.chrome.tabs.update = async () => { throw new Error('No tab with id: 79.'); };
  window.chrome.scripting.executeScript = async ({ func, args = [] }) => {
    if (func.name === 'pageProbe') return [{ frameId: 0, result: { toolbar: true, ready: true } }, { frameId: 3, result: { form: true, ready: true, docId: 'HER-2026-000702' } }];
    if (func.name === 'pageJob') return [{ result: { ok: true, id: 'RND00202026', dash: 'RND-20-2026', name: 'MVDC 차단기 개발', turn: '1 / 0' } }];
    if (func.name === 'pageFill') return [{ result: args[0].map((f) => ({ key: f.key, ok: true, value: f.value })) }];
    if (func.name === 'pageBody') return [{ result: { ready: true, ok: true, length: 300 } }];
    const [op, value] = args;
    if (op.endsWith(':ready')) return [{ result: { ready: true, drafter: '김거화[수소전기추진연구팀]' } }];
    if (op === 'setting:fill') return [{ result: { ok: true, picked: { receiver: value.receiver, retention: value.retention, docNo: value.docNo } } }];
    if (op === 'line:pick') picked = value;
    if (op === 'line:press') {
      const person = { name: picked, role: value === 'btnAPP' ? '결재' : value === 'btnAGR' ? '합의' : '참조' };
      if (value === 'btnREF') tree.refs.push(person); else if (value === 'btnAGR') tree.line.splice(1, 0, person); else tree.line.push(person);
    }
    if (op === 'line:pup') return [{ result: { pup: false } }];
    if (op === 'line:tree') return [{ result: tree }];
    if (op === 'attach:fill') { sentFiles = value; return [{ result: { ok: true, names: value.map((f) => f.name) } }]; }
    if (op === 'attach:done') return [{ result: { done: true, uploaded: sentFiles.map((f) => f.name), text: '', msg: '' } }];
    if (op.endsWith(':done')) return [{ result: { done: true } }];
    return [{ result: { ok: true } }];
  };
  doc.getElementById('gmWrite').click();
  for (let i = 0; i < 100 && doc.getElementById('gmWrite').disabled; i++) await settle(100);
  t('공문 작성 — 교육 견적서 PDF 뒤에 교육계획서.docx·참가신청서.hwp 를 파일 그대로 올린다', () => {
    assert.deepEqual(sentFiles.map((f) => f.name.replace(/_\d{4}-\d{2}-\d{2}/, '')), ['교육견적서_한국전력기술교육원.pdf', '교육계획서.docx', '참가신청서.hwp']);
    assert.equal(sentFiles[1].type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    assert.equal(sentFiles[2].type, 'application/octet-stream', '종류를 모르는 파일');
    assert.deepEqual([...Buffer.from(sentFiles[1].base64, 'base64')], [...DOCX], '원본 바이트 그대로');
    assert.deepEqual([...Buffer.from(sentFiles[2].base64, 'base64')], [...HWP]);
    const li = [...doc.querySelectorAll('#gmWriteLog li')].find((x) => x.textContent.startsWith('첨부'));
    assert.equal(li.className, 'ok');
    assert.match(li.textContent, /교육계획서\.docx · 참가신청서\.hwp$/);
    assert.match(doc.getElementById('gmStatus').textContent, /^뒤 탭에 공문을 썼습니다\(첨부까지\)/);
  });
  t('결재선의 참조자는 R&D 과제의 YAML 에 교육으로 적힌 사람 — 합의자(박기도)는 빼고, 구매에 적힌 사람은 들지 않는다(2026-10-15 사용자 지정)', () => {
    assert.deepEqual(tree, {
      line: [{ name: '김거화', role: '결재' }, { name: '박기도', role: '합의' }, { name: '노길태', role: '결재' }],
      refs: [{ name: '이몽룡', role: '참조' }],
    });
    assert.equal(doc.querySelector('#gmLine .gm-refs').textContent, '참조자이몽룡');
  });
  Object.assign(window.chrome.tabs, { create: keep.create, update: keep.update });
  window.chrome.scripting.executeScript = keep.exec;
}

console.log('공문 탭 — 메일 첨부 끌어 넣기(2026-10-15 사용자 지정: "메일에서 첨부 파일 목록을 인식하고 드래그 해서 갖어올 수도 있나"): Outlook 첨부 카드를 놓으면 그 메일 탭에서 파일을 받아 원본 첨부로');
{
  const { buildZip } = await import('../src/zip.js');
  const DOCX = buildZip([
    { name: '_rels/.rels', data: '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>진도점검 회의 발표자료 양식</w:t></w:r></w:p><w:p><w:r><w:t>교육명: 전력변환 설계 실무</w:t></w:r></w:p></w:body></w:document>' },
  ], { date: new Date(2026, 9, 15) });
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    asked.push({ props, input: JSON.stringify(body.messages[0].content) });
    const record = props.includes('parts')
      ? { docType: 'course', provider: '한국전력기술교육원', course: '전력변환 설계 실무', fee: 450000, summary: '교육 안내 450,000원', parts: [] }
      : { reason: '과제의 MVDC 전력변환 설계 역량 확보에 필요함', purpose: '전력변환 회로 설계 역량 강화' };
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const saved = {
    mode: 'gongmun', gongmunKind: 'edu', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', about: '', content: 'MVDC 전력변환기 설계', account: '' }],
  };
  const { window } = await boot(saved, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  // 가짜 크롬 — 이 창(7)의 앞 탭(21)은 Outlook 메일이다. 첨부는 그 탭의 페이지 세계(MAIN)에서 mailFetch 로 받는다.
  const ran = [];
  Object.assign(window.chrome, { windows: { getCurrent: async () => ({ id: 7 }) }, permissions: { contains: async () => true, request: async () => true } });
  window.chrome.tabs.query = async (q) => (q.active && q.windowId === 7 ? [{ id: 21, windowId: 7, active: true, url: 'https://outlook.cloud.microsoft/mail/inbox/id/AAQk', title: '메일 - Outlook' }] : []);
  window.chrome.scripting.executeScript = async ({ target, world, func, args }) => {
    ran.push({ tab: target.tabId, world, func: func.name, args });
    if (func.name !== 'mailFetch') throw new Error(`모르는 함수 ${func.name}`);
    return [{ result: args[0].map((a) => ({ name: a.name, type: 'application/octet-stream', size: DOCX.length, base64: Buffer.from(DOCX).toString('base64') })) }];
  };
  const keepFile = globalThis.File;
  globalThis.File = window.File;   // 받은 File 을 이 창의 FileReader 가 읽을 수 있어야 한다
  await settle();
  doc.getElementById('gmEvidenceToggle').click();
  const card = JSON.stringify({ itemType: 'attachment', attachmentFiles: [{ attachmentItemId: 'AAkAL-1', name: '[진도점검] 발표자료 양식.docx', size: 227305, ContentType: 'application/octet-stream' }] });
  const dragEv = (type) => {
    const ev = new window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'dataTransfer', { value: { types: ['attachment'], files: [], dropEffect: 'none', getData: (k) => (type === 'drop' && k === 'attachment' ? card : '') } });
    return ev;
  };
  const over = dragEv('dragover');
  doc.getElementById('gmIntake').dispatchEvent(over);
  t('Outlook 첨부 카드를 끌고 오면(파일이 아니라 attachment 형식) 넣는 곳이 받는다고 짙어진다', () => {
    assert.ok(over.defaultPrevented);
    assert.equal(over.dataTransfer.dropEffect, 'copy');
    assert.ok(doc.getElementById('gmIntake').classList.contains('over'));
  });
  doc.getElementById('gmIntake').dispatchEvent(dragEv('drop'));
  for (let i = 0; i < 60 && !asked.some((a) => a.props.includes('reason')); i++) await settle(50);
  t('놓으면 앞 탭(Outlook)의 페이지 세계에서 그 첨부 하나만 받고, 원본 그대로 첨부 목록에 넣고 글자를 뽑아 읽는다', () => {
    assert.deepEqual(ran.map((r) => [r.tab, r.world, r.func, r.args[0].map((a) => a.name)]), [[21, 'MAIN', 'mailFetch', ['[진도점검] 발표자료 양식.docx']]]);
    const read = asked.find((a) => a.props.includes('parts'));
    assert.ok(read, `읽기를 부르지 않았다 — ${doc.getElementById('gmStatus').textContent}`);
    assert.match(read.input, /\[첨부 파일 글자 — \[진도점검\] 발표자료 양식\.docx\]\\n진도점검 회의 발표자료 양식\\n교육명: 전력변환 설계 실무/);
    assert.match(doc.getElementById('gmSource').textContent, /\[진도점검\] 발표자료 양식\.docx/);
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · \[진도점검\] 발표자료 양식/);
    assert.equal(doc.querySelector('#gongmun [data-key="course"]').value, '전력변환 설계 실무');
  });
  globalThis.File = keepFile;
}

console.log('근태 탭');
{
  const { wired, window } = await boot({ mode: 'room' });
  const doc = window.document;
  t('근태가 탭 가운데 맨 앞에 있고 공문·R&D 가 그 옆이다', () => {
    const tabs = [...doc.querySelectorAll('nav.tabs .tab')].map((b) => b.textContent);
    assert.deepEqual(tabs, ['근태', '공문', 'R&D', '메일', '회의실', '차량', '현황']);
  });
  t('근태 탭 클릭', () => assert.ok(wired.get('tabAttend')?.has('click')));
  t('회의실 탭에서는 근태 화면이 숨어 있다', () => {
    assert.ok(doc.getElementById('attend').classList.contains('hidden'));
    assert.ok(!doc.querySelector('.controls').hasAttribute('hidden'));
  });
  t('종류 버튼·폼·말로 채우기·올리기·목록에 리스너', () => {
    assert.ok(wired.get('atKinds')?.has('click'));
    assert.ok(wired.get('atFields')?.has('input') && wired.get('atFields')?.has('change'));
    assert.ok(wired.get('atFields')?.has('click'), '칩(갈래·구분·며칠간)');
    assert.ok(wired.get('atRangeBtn')?.has('click') && wired.get('atRangeGo')?.has('click'), '조회 기간');
    assert.ok(wired.get('atBack4')?.has('click') && wired.get('atBack8')?.has('click'), '제목 줄의 4W · 8W');
    assert.ok(wired.get('atChatGo')?.has('click'));
    assert.ok(wired.get('atChatInput')?.has('keydown'));
    assert.ok(wired.get('atSubmit')?.has('click'));
    assert.ok(wired.get('atSave')?.has('click'));
    assert.ok(wired.get('atReset')?.has('click'));
    assert.ok(wired.get('atList')?.has('click'));
  });
}
{
  // 포털 홈이 살아 있다고 답하는 네트워크. 근태 탭은 회의실 목록을 두드리지 않고 HR 작업 탭을 연다.
  const fetchImpl = async (url) => (String(url).includes('/eClassVer4/Home/Index')
    ? { ok: true, status: 200, type: 'basic', arrayBuffer: async () => new TextEncoder().encode('<html>home</html>').buffer }
    : Promise.reject(new Error('offline')));
  const { window, calls, store } = await boot({ mode: 'attend', attendKind: 'health' }, { fetchImpl });
  const doc = window.document;
  await new Promise((r) => setTimeout(r, 80));
  t('저장된 모드가 근태면 근태 탭으로 열린다', () => {
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
    assert.ok(!doc.getElementById('tabRoom').classList.contains('active'));
    assert.match(doc.getElementById('appTitle').textContent, /근태 신청/);
  });
  t('날짜 격자·예약 현황·말로 찾기는 숨는다', () => {
    assert.ok(!doc.getElementById('attend').classList.contains('hidden'));
    assert.ok(doc.querySelector('.controls').hasAttribute('hidden'));
    assert.ok(doc.querySelector('.schedule').hasAttribute('hidden'));
    assert.ok(doc.querySelector('.ask').hasAttribute('hidden'));
  });
  t('여섯 종류가 두 글자 이름으로 한 줄에 다 있고(더 보기 없음), 마지막에 쓰던 종류가 골라져 있다 — 소통은 외근 안에 있다', () => {
    const rows = [...doc.querySelectorAll('#atKinds .at-kind-row')].map((r) => [...r.querySelectorAll('.at-kind')].map((b) => b.textContent));
    assert.deepEqual(rows, [['출장', '외근', '유연', '외출', '휴가', '건강', '내역']]);
    assert.equal(doc.getElementById('atMore'), null, '접을 종류가 없으면 더 보기 버튼도 없어야 한다');
    assert.equal(doc.querySelector('#atKinds .at-kind.active').textContent, '건강');
    assert.equal(doc.querySelector('#atKinds .at-kind.active').getAttribute('aria-label'), '건강검진', '풀 이름은 읽어 주는 이름에 남는다');
    assert.match(doc.getElementById('atFormTitle').textContent, /건강검진 신청/);
  });
  t('말로 채우기는 회의실·차량의 말로 찾기와 같은 모양이다 — 반짝이 아이콘 · 입력 · 파란 버튼', () => {
    const bar = (sel) => [...doc.querySelector(sel).children].map((c) => c.tagName + (c.className ? '.' + c.className : ''));
    assert.deepEqual(bar('#attend .at-chat .ask-bar'), bar('section.ask .ask-bar'));
    assert.ok(doc.querySelector('#atChatGo svg'));
  });
  t('결재요청과 임시저장이 한 줄 두 칸이다', () => {
    const row = doc.querySelector('#atForm .at-actions');
    assert.deepEqual([...row.querySelectorAll('button:not(.hidden)')].map((b) => b.textContent), ['결재요청', '임시저장']);
  });
  const spanChips = () => [...doc.querySelectorAll('.at-field[data-key="span"] .at-chip')];
  const spanOn = () => spanChips().filter((b) => b.classList.contains('active')).map((b) => b.textContent);
  {
    // 건강검진의 첨부 칸에 파일을 끌어다 놓는다. jsdom 에는 DataTransfer 가 없어 모양만 흉내 낸다.
    const field = doc.querySelector('.at-field[data-key="file"]');
    const drag = (type, files) => Object.assign(new window.Event(type, { bubbles: true, cancelable: true }), { dataTransfer: { types: ['Files'], files } });
    const pdf = () => new window.File(['%PDF'], '검진확인서.pdf', { type: 'application/pdf' });
    const before = [field.tagName, field.getAttribute('for'), field.classList.contains('need'), field.querySelector('.at-drop-how').textContent];
    const over = drag('dragover', []);
    field.querySelector('.at-drop').dispatchEvent(over);
    const hover = [over.defaultPrevented, over.dataTransfer.dropEffect, field.classList.contains('over')];
    field.querySelector('.at-drop').dispatchEvent(drag('drop', [pdf()]));
    await new Promise((r) => setTimeout(r, 40));
    t('첨부 칸은 끌어다 놓는 자리다 — 칸 전체가 label 이라 누르면 탐색기가 열리고, 놓은 파일의 이름이 적힌다', () => {
      assert.deepEqual(before.slice(0, 3), ['LABEL', 'at_file', true]);
      assert.match(before[3], /끌어다 놓거나 눌러서/);
      assert.deepEqual(hover, [true, 'copy', true], '파일을 칸 위로 끌고 오면 놓을 수 있다고 표시한다');
      assert.equal(field.classList.contains('over'), false);
      assert.equal(field.querySelector('.at-file').textContent, '검진확인서.pdf');
      assert.ok(field.querySelector('.at-drop').classList.contains('picked'));
      assert.equal(field.classList.contains('need'), false, '붙였으면 빈 칸 표시가 풀린다');
    });
    t('칸을 빗나가 놓은 파일은 패널이 열지 않는다 (열리면 쓰던 폼이 날아간다)', () => {
      const miss = drag('drop', [pdf()]);
      doc.getElementById('atFormTitle').dispatchEvent(miss);
      assert.equal(miss.defaultPrevented, true);
      assert.equal(field.querySelector('.at-file').textContent, '검진확인서.pdf', '붙여 둔 파일은 그대로다');
    });
  }
  t('HR 은 뒷전 탭으로 연다 (SSO 주소, 앞으로 가져오지 않는다)', () => {
    const hr = calls.tabs.find((x) => /External\/SSOMessage/.test(x.url || ''));
    assert.ok(hr, '연 탭: ' + JSON.stringify(calls.tabs));
    assert.equal(hr.active, false);
  });

  // 외근으로 바꾸면 시작은 오전 9시가 깔리고, 몇 시간·목적이 비어 다른 색으로 칠해진다
  doc.querySelector('#atKinds .at-kind[data-kind="out"]').click();
  const timesOf = (id) => [...doc.getElementById(id).options].map((o) => o.value).filter(Boolean);
  t('외근으로 바꾸면 빈 필수칸이 칠해지고 올리기가 잠긴다 — 시작은 09:00 이 깔려 있다', () => {
    const need = [...doc.querySelectorAll('#atFields .at-field.need')].map((n) => n.dataset.key);
    assert.equal(doc.getElementById('at_start').value, '09:00');
    assert.deepEqual(need, ['span', 'purpose']);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
    assert.equal(doc.getElementById('atNeed').textContent, '', '빈 칸 이름을 한 번 더 늘어놓지 않는다 — 칸에 윤곽선을 두르는 것으로 충분하다');
    assert.deepEqual([...doc.querySelectorAll('#atFields .at-field.need .at-msg')].map((n) => n.textContent), ['', ''], '빈 칸 아래에 "입력 필요"를 적지 않는다');
    assert.equal(doc.querySelector('#atForm .at-confirm-note'), null, '두 번 눌러 확인한다는 안내 줄은 없다');
    assert.equal(doc.getElementById('at_place'), null, '장소 칸은 없다 (HR 신청서에 그 줄이 없다)');
    assert.equal(store.attendKind, 'out');
  });
  t('종류를 옮겨도 여섯 칸은 그대로 보이고, 고른 것만 바뀐다', () => {
    assert.equal(doc.querySelectorAll('#atKinds .at-kind[data-kind]').length, 6);
    assert.equal(doc.querySelector('#atKinds .at-kind.active').textContent, '외근');
    assert.equal(doc.getElementById('atKindMore'), null);
  });
  t('외근 안에서 교육을 고를 수 있다 — 고르면 제목과 시각 단위(정시)가 바뀐다', () => {
    const chips = () => [...doc.querySelectorAll('.at-field[data-key="sub"] .at-chip')];
    assert.deepEqual(chips().map((b) => [b.textContent, b.classList.contains('active')]), [['외근', true], ['교육', false], ['소통', false]]);
    assert.equal(doc.getElementById('at_start').tagName, 'SELECT', '시각은 목록에서 고른다');
    assert.deepEqual([timesOf('at_start').length, timesOf('at_start').slice(18, 21)], [48, ['09:00', '09:30', '10:00']], '시작 시각은 30분 간격이다');
    chips()[1].click();
    assert.match(doc.getElementById('atFormTitle').textContent, /교육 신청/);
    assert.deepEqual([timesOf('at_start').length, timesOf('at_start').includes('09:30')], [24, false], '교육은 정시만');
    assert.deepEqual(spanChips().map((b) => b.textContent), ['1H', '2H', '3H', '4H', '5H', '6H', '7H', '8H'], '교육은 정시 단위라 30분 칩이 없다');
    assert.equal(doc.querySelector('#atKinds .at-kind.active').textContent, '외근', '종류 줄은 그대로 외근이다');
    chips()[0].click();
    assert.match(doc.getElementById('atFormTitle').textContent, /외근 신청/);
  });
  t('외근 안의 소통(부서소통회)은 13시부터 1시간·목적이 채워진 채로 뜨고 바로 올릴 수 있다 — 외근으로 돌아가면 걷힌다', () => {
    const chips = () => [...doc.querySelectorAll('.at-field[data-key="sub"] .at-chip')];
    chips()[2].click();
    assert.match(doc.getElementById('atFormTitle').textContent, /부서소통회 신청/);
    assert.equal(doc.querySelector('#atKinds .at-kind.active').textContent, '외근', '종류 줄은 그대로 외근이다');
    assert.equal(doc.getElementById('at_start').value, '13:00');
    assert.equal(doc.getElementById('at_end'), null, '종료 칸은 없다 — 몇 시간으로 받는다');
    assert.deepEqual(spanOn(), ['1H']);
    assert.equal(doc.getElementById('at_span_msg').textContent, '13:00 ~ 14:00', '그래서 몇 시까지인지 칩 아래에 적는다');
    assert.equal(doc.getElementById('at_purpose').value, '부서소통회');
    assert.equal(doc.querySelectorAll('#atFields .at-field.need').length, 0);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    chips()[0].click();
    assert.deepEqual([doc.getElementById('at_start').value, spanOn(), doc.getElementById('at_purpose').value], ['09:00', [], '']);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
  });
  t('외근은 날짜와 시작이 한 줄에 나란히 서고, 그 아래가 1~8시간 칩과 색이 다른 +30분 칩이다', () => {
    assert.deepEqual([...doc.querySelectorAll('#atFields .at-field')].map((n) => n.dataset.key), ['sub', 'dateFrom', 'start', 'span', 'purpose', 'car', 'gcal']);
    assert.ok(doc.querySelector('.at-field[data-key="dateFrom"]').classList.contains('beside'));
    assert.deepEqual(spanChips().map((b) => b.textContent), ['1H', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '+30분']);
    assert.ok(spanChips().at(-1).classList.contains('at-plus'));
    assert.deepEqual(spanOn(), []);
  });
  const type = (id, value) => {
    const input = doc.getElementById(id);
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  type('at_start', '14:00');
  spanChips()[1].click();
  type('at_purpose', '과제 협의');
  t('시작을 넣고 2시간 칩을 누르면 칠이 풀리고 올리기가 열린다 — 종료는 시작 + 2시간이다', () => {
    assert.equal(doc.querySelectorAll('#atFields .at-field.need').length, 0);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.deepEqual(spanOn(), ['2H']);
    assert.equal(doc.getElementById('at_span_msg').textContent, '14:00 ~ 16:00');
    assert.match(doc.getElementById('atNeed').textContent, /외근 .* 14:00~16:00 · 과제 협의/);
  });
  spanChips().at(-1).click();
  t('+30분 칩은 시간 칩과 따로 켜진다 — 2시간 30분', () => {
    assert.deepEqual(spanOn(), ['2H', '+30분']);
    assert.match(doc.getElementById('atNeed').textContent, /외근 .* 14:00~16:30 · 과제 협의/);
  });
  spanChips()[3].click();
  t('시간 칩을 바꿔도 켜 둔 30분은 남는다 — 4시간 30분', () => {
    assert.deepEqual(spanOn(), ['4H', '+30분']);
    assert.match(doc.getElementById('atNeed').textContent, /14:00~18:30/);
  });
  type('at_start', '09:30');
  t('시작을 옮기면 고른 시간만큼 종료가 따라간다', () => {
    assert.equal(doc.getElementById('at_span_msg').textContent, '09:30 ~ 14:00');
    assert.match(doc.getElementById('atNeed').textContent, /09:30~14:00/);
  });
  type('at_start', '20:00');
  t('그 날 안에 끝나지 않으면 몇 시간 칸을 붉게 표시하고 잠근다', () => {
    assert.ok(doc.querySelector('.at-field[data-key="span"]').classList.contains('bad'));
    assert.match(doc.getElementById('at_span_msg').textContent, /그 날 안에 끝나야/);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
  });
  type('at_start', '14:00');
  spanChips().at(-1).click();
  spanChips()[1].click();
  t('+30분을 끄고 2시간으로 돌아오면 다시 올릴 수 있다', () => {
    assert.deepEqual(spanOn(), ['2H']);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.match(doc.getElementById('atNeed').textContent, /외근 .* 14:00~16:00 · 과제 협의/);
  });
  const tabsBefore = calls.tabs.length;
  doc.getElementById('atSubmit').click();
  await new Promise((r) => setTimeout(r, 120));
  t('결재요청은 한 번 누르면 바로 나간다 — 한 번 더 누르라고 하지 않는다 (여기서는 HR 탭이 안 열려 실패로 끝난다)', () => {
    assert.equal(doc.getElementById('atSubmit').textContent, '결재요청');
    assert.equal(doc.getElementById('atSubmit').classList.contains('armed'), false);
    assert.equal(calls.tabs.length, tabsBefore + 1, 'HR 작업 탭을 열려고 했다');
    assert.match(doc.getElementById('atStatus').textContent, /결재요청 실패: HR 작업 탭을 열지 못했습니다/);
    assert.equal(doc.getElementById('atSubmit').disabled, false, '실패하면 폼이 그대로 남아 다시 누를 수 있다');
  });

  // 말로 채우기: Claude 가 없으면 규칙으로 종류·날짜·시각만 읽는다
  doc.getElementById('atChatInput').value = '10월 20일 출장';
  doc.getElementById('atChatGo').click();
  await new Promise((r) => setTimeout(r, 60));
  const dayChips = () => [...doc.querySelectorAll('.at-field[data-key="days"] .at-chip')];
  const activeDays = () => dayChips().filter((b) => b.classList.contains('active')).map((b) => b.textContent);
  t('말로 채우면 종류가 옮겨 가고, 적어 둔 목적이 따라온다 — 출장지·장소 칸이 한 줄로 서고, 출장지가 비어 아직 올릴 수 없다 (여비계산서 사전정산은 꺼져 있다)', () => {
    assert.equal(doc.querySelector('#atKinds .at-kind.active').textContent, '출장');
    assert.equal(doc.getElementById('at_dateFrom').value, '2026-10-20');
    assert.equal(doc.getElementById('at_dateTo').value, '2026-10-20', '도착일 칸은 며칠간에서 나오는 끝나는 날이다(당일이면 출발일과 같다) — 달력으로 고르면 며칠간이 따라 바뀐다');
    assert.deepEqual([doc.getElementById('at_start').value, doc.getElementById('at_end').value], ['07:00', '20:00']);
    assert.deepEqual([...doc.querySelectorAll('#atFields .at-field')].map((n) => n.dataset.key), ['dateFrom', 'start', 'dateTo', 'end', 'days', 'place', 'venue', 'purpose', 'settle', 'car', 'ktx', 'flight', 'gcal']);
    assert.deepEqual([...doc.querySelector('#atFields .at-group.at-spot').children].map((n) => [n.dataset.key, n.querySelector('.at-label').textContent]),
      [['place', '출장지필수'], ['venue', '장소']]);
    assert.deepEqual([doc.getElementById('at_settle').tagName, doc.getElementById('at_settle').getAttribute('aria-pressed')], ['BUTTON', 'false']);
    assert.deepEqual([...doc.querySelector('#atFields .at-group.at-opts').children].map((n) => n.dataset.key), ['settle', 'car', 'ktx', 'flight', 'gcal'], '차량 조회·KTX·항공권·G캘린더는 계산서(사전정산) 옆(같은 줄)에 아이콘 단추로 선다(2026-11-05)');
    assert.deepEqual([doc.getElementById('at_car').tagName, doc.getElementById('at_car').getAttribute('aria-pressed'), doc.getElementById('atCars')], ['BUTTON', 'false', null]);
    assert.deepEqual([...doc.querySelectorAll('#atFields .at-field.need')].map((n) => n.dataset.key), ['place']);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
    assert.ok(doc.querySelector('.at-field[data-key="dateFrom"]').classList.contains('filled'));
    assert.match(doc.querySelector('#atChatLog .at-say.ai').textContent, /규칙 해석/);
    assert.equal(doc.getElementById('at_purpose').value, '과제 협의', '적어 둔 목적은 가져간다');
  });
  t('날짜·시각 칸은 이름이 칸 안에 있고, 그 칸들과 며칠간에는 "필수"를 달지 않는다 (목적에는 단다)', () => {
    const field = (key) => doc.querySelector(`.at-field[data-key="${key}"]`);
    const inside = (key) => [field(key).classList.contains('inl'), field(key).style.getPropertyValue('--lab'), field(key).querySelector('.at-label').textContent];
    assert.deepEqual(inside('dateFrom'), [true, '3', '출발일']);
    assert.deepEqual(inside('start'), [true, '2', '출발']);
    assert.deepEqual(inside('end'), [true, '2', '도착']);
    assert.deepEqual([field('days').classList.contains('inl'), field('days').querySelector('.at-label').textContent], [false, '며칠간']);
    assert.deepEqual([field('purpose').classList.contains('inl'), field('purpose').querySelector('.at-label').textContent], [false, '목적필수']);
  });
  // 여비계산서 사전정산: 체크박스를 켜면 근무지·가는 편·오는 편이 한 줄로 나온다(2026-11-03 편마다)
  // 사전정산은 계산서 아이콘 단추다(2026-11-05) — 켜짐은 aria-pressed, 누르면 뒤집힌다.
  const tick = (on) => {
    const box = doc.getElementById('at_settle');
    if ((box.getAttribute('aria-pressed') === 'true') !== on) box.click();
  };
  const icons = (leg = 'go') => [...doc.querySelectorAll(`.at-field[data-key="${leg}"] .at-chip`)];
  const active = (leg) => icons(leg).map((b) => b.classList.contains('active'));
  tick(true);
  t('여비계산서 사전정산을 켜면 근무지·가는 편·오는 편이 한 줄(같은 묶음)에 선다 — 편마다 아이콘 셋이고 기차가 골라져 있다', () => {
    const group = doc.querySelector('#atFields .at-group.at-where');
    assert.deepEqual([...group.children].map((n) => n.dataset.key), ['workplace', 'go', 'back']);
    assert.deepEqual([...group.querySelectorAll('.at-icons .at-label')].map((n) => n.textContent), ['가는 편', '오는 편']);
    assert.deepEqual([...doc.querySelector('#atFields .at-group.at-spot').children].map((n) => n.dataset.key), ['place', 'venue'], '출장지·장소 줄은 그대로다');
    assert.equal(doc.querySelector('#atFields .at-field.at-file'), null, '출장 증빙은 신청할 때 묻지 않는다 — 신청 내역의 출장 카드에서 넣는다');
    for (const key of ['place', 'venue', 'workplace']) {
      assert.equal(doc.querySelector(`.at-field[data-key="${key}"]`).classList.contains('wide'), false, '한 줄을 다 쓰지 않는다');
      assert.equal(doc.getElementById(`at_${key}`).type, 'text');
    }
    for (const leg of ['go', 'back']) {
      assert.deepEqual(icons(leg).map((b) => [b.getAttribute('aria-label'), !!b.querySelector('svg'), b.classList.contains('active')]),
        [['기차(KTX)', true, true], ['비행기', true, false], ['버스', true, false]], leg);
    }
    assert.equal(doc.querySelector('.at-fare'), null, '버스가 아니면 요금 칸이 없다');
    assert.deepEqual([...doc.querySelectorAll('#atFields .at-field.need')].map((n) => n.dataset.key), ['place', 'workplace']);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
  });
  type('at_place', '대전');
  type('at_workplace', '부산');
  t('출장지·근무지를 적으면 올릴 내용에 여비계산서 초안이 같이 적히고, 근무지는 저장된다', () => {
    const need = doc.getElementById('atNeed').textContent;
    assert.match(need, /출장 10\/20 07:00~20:00 · 과제 협의 \(출장지: 대전, 근무지: 부산\)/);
    assert.match(need, /→ 결재요청 뒤 여비계산서\(사전정산\): 당일출장\(주재국\) · 대전 · KTX 부산↔대전 일반석 33,100원 × 2/);
    assert.equal(store.attendWorkplace, '부산');
    assert.equal(doc.getElementById('atSubmit').disabled, false);
  });
  type('at_venue', '한국기계연구원');
  t('장소를 적으면 신청서 내용에 장소가 붙고, 여비계산서의 출장지는 "출장지(장소)"가 된다 — KTX 역은 출장지에서 찾는다', () => {
    const need = doc.getElementById('atNeed').textContent;
    assert.match(need, /출장 10\/20 07:00~20:00 · 과제 협의 \(출장지: 대전, 장소: 한국기계연구원, 근무지: 부산\)/);
    assert.match(need, /→ 결재요청 뒤 여비계산서\(사전정산\): 당일출장\(주재국\) · 대전\(한국기계연구원\) · KTX 부산↔대전 일반석 33,100원 × 2/);
  });
  type('at_venue', '');
  const paste = (files) => Object.assign(new window.Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { files } });
  const shot = paste([new window.File(['png'], 'image.png', { type: 'image/png' })]);
  doc.dispatchEvent(shot);
  await new Promise((r) => setTimeout(r, 40));
  t('출장 폼에는 증빙 칸이 없어, 파일을 붙여 넣어도(Ctrl+V) 폼이 받지 않는다 — 올릴 내용에도 증빙 말이 없다', () => {
    assert.equal(shot.defaultPrevented, false);
    assert.doesNotMatch(doc.getElementById('atNeed').textContent, /증빙/);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
  });
  const state = (leg = 'go') => icons(leg).map((b) => [b.classList.contains('active'), b.classList.contains('first'), b.getAttribute('aria-pressed'), b.getAttribute('aria-label')]);
  const need = () => doc.getElementById('atNeed').textContent;
  icons()[0].click();
  t('가는 편 기차를 한 번 더 누르면 특실이다 — 아이콘에 first 가 붙고(주황색 +) 이름이 "특실"이 되며, 같았던 오는 편도 따라간다', () => {
    assert.deepEqual(state('go'), [[true, true, 'true', '기차(KTX) 특실'], [false, false, 'false', '비행기'], [false, false, 'false', '버스']]);
    assert.deepEqual(state('back')[0], [true, true, 'true', '기차(KTX) 특실']);
    assert.match(need(), /여비계산서\(사전정산\): 당일출장\(주재국\) · 대전 · KTX 부산↔대전 특실 48,000원 × 2/);
    assert.equal(doc.activeElement, icons()[0], '누른 아이콘에 초점이 남는다');
  });
  type('at_place', '서울');
  t('출장지를 바꾸면 그 구간의 특실 값으로 바뀐다(부산↔서울 78,900원)', () =>
    assert.match(need(), /KTX 부산↔서울 특실 78,900원 × 2/));
  type('at_place', '대전');
  icons('back')[0].click();
  t('오는 편 기차만 또 누르면 오는 편만 일반석이다 — 꺼지지 않고, 편마다의 요금이 적힌다', () => {
    assert.deepEqual([state('go')[0], state('back')[0]], [[true, true, 'true', '기차(KTX) 특실'], [true, false, 'true', '기차(KTX)']]);
    assert.match(need(), /KTX 부산↔대전 특실 48,000원 \+ 일반석 33,100원/);
  });
  icons('go')[1].click();
  t('가는 편을 비행기로 바꾸면 달랐던 오는 편은 그대로다 — 비행기 편은 사후정산이라 줄이 없고 오는 편 KTX 만 들어간다 (2026-11-03 사용자 지정)', () => {
    assert.deepEqual([active('go'), active('back')], [[false, true, false], [true, false, false]]);
    assert.match(need(), /대전 · 가는 편 비행기 · 오는 편 KTX 대전→부산 일반석 33,100원/);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
  });
  icons('back')[1].click();
  t('두 편 모두 비행기면 교통편 내역이 없고 근무지는 필수가 아니다 — 고른 것을 또 눌러도 꺼지지 않는다', () => {
    assert.match(need(), /대전 · 교통편 내역 없음$/);
    type('at_workplace', '');
    assert.equal(doc.querySelector('.at-field[data-key="workplace"]').classList.contains('need'), false);
    icons('back')[1].click();
    assert.deepEqual(active('back'), [false, true, false], '편마다 하나는 골라져 있다');
    type('at_workplace', '부산');
  });
  icons('go')[2].click();
  t('버스를 고르면 그 편의 아이콘 아래에 요금 칸이 선다 — 같았던 오는 편도 따라 버스가 되고, 오는 편을 비행기로 돌리면 그 칸은 빠진다', () => {
    assert.deepEqual([active('go'), active('back')], [[false, false, true], [false, false, true]]);
    assert.equal(doc.querySelectorAll('.at-fare').length, 2);
    icons('back')[1].click();
    assert.equal(doc.querySelector('.at-field[data-key="back"] .at-fare'), null);
  });
  t('버스 요금 칸이 비어 있으면 그 편이 빈 칸이다 — 적은 요금으로 버스 줄이 들어간다 (2026-11-03 사용자 지정: "폼에서 요금을 적게")', () => {
    const fare = doc.querySelector('.at-field[data-key="go"] .at-fare');
    assert.ok(fare, '가는 편 아래에 요금 칸');
    assert.equal(doc.querySelector('.at-field[data-key="go"]').classList.contains('need'), true);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
    fare.value = '28000';
    fare.dispatchEvent(new window.Event('input', { bubbles: true }));
    fare.dispatchEvent(new window.Event('change', { bubbles: true }));
    assert.equal(doc.querySelector('.at-field[data-key="go"]').classList.contains('need'), false);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.equal(fare.value, '28,000', '다 치면 쉼표를 찍어 보인다');
    assert.match(need(), /대전 · 가는 편 버스 부산→대전 28,000원 · 오는 편 비행기$/);
  });
  icons('go')[0].click();
  icons('back')[0].click();
  t('다시 기차로 돌아오면 요금 칸이 사라지고 KTX 두 줄이다', () => {
    assert.equal(doc.querySelector('.at-fare'), null);
    assert.match(need(), /KTX 부산↔대전 일반석 33,100원 × 2/);
  });
  doc.getElementById('atReset').click();
  t('비우기를 누르면 사전정산이 꺼지고 그 칸들이 사라진다 — 다시 켜면 근무지는 남아 있고 출장지는 비어 있다', () => {
    assert.equal(doc.getElementById('at_settle').getAttribute('aria-pressed'), 'false');
    assert.equal(doc.getElementById('at_workplace'), null);
    tick(true);
    assert.deepEqual([doc.getElementById('at_place').value, doc.getElementById('at_workplace').value, doc.getElementById('at_purpose').value], ['', '부산', '']);
  });
  doc.querySelector('#atKinds .at-kind[data-kind="out"]').click();
  doc.querySelector('#atKinds .at-kind[data-kind="trip"]').click();
  tick(true);
  t('다른 종류에 다녀와도 근무지는 남는다', () =>
    assert.equal(doc.getElementById('at_workplace').value, '부산'));
  tick(false);
  type('at_dateFrom', '2026-10-20');
  type('at_place', '대전');
  type('at_purpose', '과제 협의');
  t('출장의 며칠간은 1D~7D 칩 한 줄이고, 끝나는 날은 도착일 칸이다 — 1D 가 골라져 있고 도착일에는 끝나는 날이 적혀 있다', () => {
    assert.deepEqual(dayChips().map((b) => b.textContent), ['1D', '2D', '3D', '4D', '5D', '6D', '7D']);
    assert.deepEqual(activeDays(), ['1D']);
    const end = doc.getElementById('at_dateTo');
    assert.deepEqual([end.type, end.value, end.min], ['date', '2026-10-20', '2026-10-20']);
    assert.equal(doc.querySelector('.at-field[data-key="days"] input[type="date"]'), null, '며칠간 줄에는 달력이 없다');
  });
  t('출발일 오른쪽에 출발 시각, 도착일 오른쪽에 도착 시각이 서고, 그 아래 며칠간은 이름이 칩 왼쪽에 붙은 한 줄이다(2026-10-06 사용자 지정)', () => {
    const go = doc.querySelector('#atFields .at-group.at-go');
    const back = doc.querySelector('#atFields .at-group.at-back');
    assert.deepEqual([...go.children].map((n) => n.dataset.key), ['dateFrom', 'start']);
    assert.deepEqual([...back.children].map((n) => n.dataset.key), ['dateTo', 'end']);
    const days = doc.querySelector('#atFields .at-field[data-key="days"]');
    assert.deepEqual([days.classList.contains('inline'), days.classList.contains('wide'), days.parentElement.id], [true, true, 'atFields']);
    assert.equal(back.nextElementSibling, days, '며칠간 줄은 도착일 줄 바로 아래다');
  });
  t('출장의 출발·도착은 정시 목록에서 고른다 (HR 이 출장의 분 칸을 잠가 둔다)', () => {
    assert.equal(doc.getElementById('at_end').tagName, 'SELECT');
    assert.deepEqual([timesOf('at_start').length, timesOf('at_end').includes('20:30')], [24, false]);
  });
  dayChips()[2].click();
  t('3D 칩을 누르면 올릴 내용의 기간이 사흘로 바뀌고 도착일이 따라간다', () => {
    assert.match(doc.getElementById('atNeed').textContent, /출장 10\/20~10\/22 07:00~20:00/);
    assert.equal(doc.getElementById('at_dateTo').value, '2026-10-22');
    assert.deepEqual(activeDays(), ['3D']);
  });
  const pickEnd = (value) => {
    const input = doc.getElementById('at_dateTo');
    input.value = value;
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  pickEnd('2026-10-23');
  t('도착일 달력에서 끝나는 날을 고르면 나흘이 되고 4D 칩이 켜진다', () => {
    assert.match(doc.getElementById('atNeed').textContent, /출장 10\/20~10\/23 07:00~20:00/);
    assert.deepEqual(activeDays(), ['4D']);
  });
  pickEnd('2026-10-26');
  t('이레까지는 칩이 있다 — 7D 가 켜진다', () => {
    assert.match(doc.getElementById('atNeed').textContent, /출장 10\/20~10\/26 07:00~20:00/);
    assert.deepEqual(activeDays(), ['7D']);
  });
  pickEnd('2026-10-27');
  t('칩에 없는 날 수(여드레)를 도착일에서 고르면 칩은 모두 꺼진다', () => {
    assert.match(doc.getElementById('atNeed').textContent, /출장 10\/20~10\/27 07:00~20:00/);
    assert.deepEqual(activeDays(), []);
  });
  pickEnd('2026-10-19');
  t('시작일보다 이른 날은 받지 않고 되돌린다', () => {
    assert.equal(doc.getElementById('at_dateTo').value, '2026-10-27');
    assert.match(doc.getElementById('atStatus').textContent, /끝나는 날은 시작일부터/);
    assert.match(doc.getElementById('atNeed').textContent, /출장 10\/20~10\/27/);
  });

  // 휴가: 연차·체력단련을 안에서 고르고, 구분은 하루짜리 연차에만 있다
  doc.querySelector('#atKinds .at-kind[data-kind="leave"]').click();
  const chipsOf = (key) => [...doc.querySelectorAll(`.at-field[data-key="${key}"] .at-chip`)];
  const keys = () => [...doc.querySelectorAll('#atFields .at-field')].map((n) => n.dataset.key);
  t('휴가: 연차가 기본이고 시작일·종료일이 한 줄, 그 아래 며칠간 칩 오른쪽에 오전·오후, 그 아래 기념일 지원 체크박스다(2026-10-08 사용자 지정). 그대로 올릴 수 있다', () => {
    assert.deepEqual(keys(), ['sub', 'dateFrom', 'dateTo', 'days', 'half', 'wfa', 'gcal']);
    assert.deepEqual(chipsOf('sub').map((b) => [b.textContent, b.classList.contains('active')]), [['연차', true], ['체력단련', false]], '기념일은 갈래 칩이 아니다');
    assert.equal(doc.getElementById('at_wfa').type, 'checkbox');
    assert.equal(doc.getElementById('at_wfa').checked, false);
    assert.match(doc.querySelector('.at-field[data-key="wfa"] .at-label').textContent, /기념일 지원/);
    assert.match(doc.getElementById('atLeaves').textContent, /연차현황을 읽는 중/, '종류 칩 아래에 연차현황 한 줄');
    assert.deepEqual([...doc.querySelector('.at-group.at-lv').children].map((n) => n.dataset.key), ['dateFrom', 'dateTo'], '시작일·종료일 한 줄');
    assert.deepEqual([doc.getElementById('at_dateFrom').value, doc.getElementById('at_dateTo').value], ['2026-10-20', '2026-10-20']);
    assert.deepEqual([...doc.querySelector('.at-group.at-lvdays').children].map((n) => n.dataset.key), ['days', 'half'], '며칠간 칩과 오전·오후가 한 줄');
    assert.equal(doc.querySelector('.at-field[data-key="days"] input[type="date"]'), null, '며칠간 줄에는 달력이 없다 — 종료일 칸이 받는다');
    assert.deepEqual(chipsOf('half').map((b) => [b.textContent, b.classList.contains('active'), b.disabled]), [['오전', false, false], ['오후', false, false]], '전일 칩은 없다 — 1D 가 전일');
    assert.match(doc.getElementById('atFormTitle').textContent, /연차 신청/);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.match(doc.getElementById('atNeed').textContent, /연차 10\/20 전일/);
  });
  t('휴가의 며칠간 칩도 1D~5D 다', () =>
    assert.deepEqual(chipsOf('days').map((b) => b.textContent), ['1D', '2D', '3D', '4D', '5D']));
  chipsOf('half')[1].click();
  t('하루짜리 연차에서 오후를 고르면 요약에 오후가 적히고, 그 날 근무시간을 확인한다고 말한다', () => {
    assert.match(doc.getElementById('atNeed').textContent, /연차 10\/20 오후/);
    assert.match(doc.getElementById('at_half_msg').textContent, /근무시간을 확인하는 중/);
  });
  await new Promise((r) => setTimeout(r, 120));
  t('근무시간을 읽지 못하면(HR 에 닿지 못함) 그렇다고 말하고, 반차는 그대로 올릴 수 있게 둔다', () => {
    assert.match(doc.getElementById('at_half_msg').textContent, /근무시간을 확인하지 못했습니다.*09:00 출근으로 먼저/);
    assert.equal(doc.getElementById('atSubmit').disabled, false);
  });
  chipsOf('half')[1].click();
  t('켜진 오후를 다시 누르면 꺼져 전일이다', () => {
    assert.deepEqual(chipsOf('half').map((b) => b.classList.contains('active')), [false, false]);
    assert.match(doc.getElementById('atNeed').textContent, /연차 10\/20 전일/);
  });
  chipsOf('days')[1].click();
  t('이틀로 늘리면 종료일이 따라오고 오전·오후는 잠긴 채 남으며 전일로 올라간다', () => {
    assert.deepEqual(keys(), ['sub', 'dateFrom', 'dateTo', 'days', 'half', 'wfa', 'gcal']);
    assert.equal(doc.getElementById('at_dateTo').value, '2026-10-21');
    assert.ok(chipsOf('half').every((b) => b.disabled));
    assert.match(doc.getElementById('atNeed').textContent, /연차 10\/20~10\/21 2일간/);
  });
  chipsOf('sub')[1].click();
  t('체력단련을 고르면 제목이 바뀌고 기념일 지원 체크박스는 없다', () => {
    assert.match(doc.getElementById('atFormTitle').textContent, /체력단련 신청/);
    assert.match(doc.getElementById('atNeed').textContent, /체력단련 10\/20~10\/21 2일간/);
    assert.deepEqual(keys(), ['sub', 'dateFrom', 'dateTo', 'days', 'half', 'gcal'], 'G캘린더는 남는다(2026-11-03)');
  });
  t('말로 채운 것이 활동 기록에 남는다', () =>
    assert.ok((store.activityLog || []).some((e) => e.kind === 'attend-ask' && /10월 20일 출장/.test(e.text))));
  t('연차현황 — HR 에 닿지 못하면 그렇다고 적는다(연차·체력단련·저축연차는 HR 홈 카드의 값)', () =>
    assert.match(doc.getElementById('atLeaves').textContent, /연차현황을 읽지 못했습니다/));

  // 기념일 지원(2026-10-08 사용자 지정: "연차 내부에 체크박스로 기념을을 넣어서 기념을 내용을 넣을 수 있도록") — 연차 안의 체크박스를 켜면
  // 기념일 칸이 붙는다. 연차는 HR 에 그대로 올라가고, 결재요청 뒤 eclass 복지기금 신청 화면을 채워 연다.
  chipsOf('sub')[0].click();
  chipsOf('days')[0].click();   // 앞에서 이틀로 늘려 두었다 — 연차 하루로
  const check = (id, on) => { const n = doc.getElementById(id); n.checked = on; n.dispatchEvent(new window.Event('change', { bubbles: true })); };
  check('at_wfa', true);
  await new Promise((r) => setTimeout(r, 80));
  t('기념일 지원을 켜면 연차 칸 아래에 기념일 칸(신청사항·기념일·대상자·가족관계·시설 이용일·금액·사용구분)이 붙고, 결재요청·임시저장은 그대로다', () => {
    assert.equal(doc.getElementById('atFormTitle').textContent, '연차 신청 · 기념일 지원');
    assert.deepEqual(keys(), ['sub', 'dateFrom', 'dateTo', 'days', 'half', 'wfa', 'gcal',
      'wfaReason', 'wfaDate', 'wfaName', 'wfaRelation', 'wfaStayFrom', 'wfaStayTo', 'wfaPaid', 'wfaAsk', 'wfaCash']);
    assert.equal(doc.getElementById('at_wfa').checked, true);
    assert.deepEqual(chipsOf('wfaRelation').map((b) => [b.textContent, b.classList.contains('active')]).slice(0, 2), [['본인', true], ['배우자', false]]);
    assert.ok(!doc.getElementById('atSubmit').classList.contains('hidden') && !doc.getElementById('atSave').classList.contains('hidden'));
    assert.equal(doc.getElementById('atSubmit').disabled, true, '기념일의 내용(신청사항·기념일·대상자)이 비어 있다');
    assert.match(doc.getElementById('atWfa').textContent, /가족 기념일 지원/);
    assert.match(doc.getElementById('atWfa').textContent, /신청 현황을 읽지 못했습니다/, '사이트에 닿지 못하는 환경');
    assert.match(doc.getElementById('atWfa').textContent, /결제증빙/);
    assert.equal(doc.querySelector('#atWfa a[href*="WFA_Application_List"]')?.textContent, '신청 현황');
    assert.equal(doc.getElementById('atWfaOpen').disabled, true, '신청 화면만 열기도 빈 칸이 있으면 잠긴다');
  });
  const fill = (id, value) => { const n = doc.getElementById(id); n.value = value; n.dispatchEvent(new window.Event('input', { bubbles: true })); n.dispatchEvent(new window.Event('change', { bubbles: true })); };
  fill('at_wfaReason', '결혼기념일');
  fill('at_wfaDate', '2026-10-20');
  fill('at_wfaName', '본인');
  t('기념일의 내용만 채우면 올릴 수 있다 — 올릴 내용에 연차와, 결재요청 뒤 채울 기념일 지원이 같이 적힌다(금액은 신청 화면에서)', () => {
    assert.equal(doc.getElementById('atNeed').textContent,
      '올릴 내용 — 연차 10/20 전일 → 결재요청 뒤 기념일 지원 신청 화면(채워서): 결혼기념일 10/20 · 본인(본인) · 신청금액은 신청 화면에서');
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.equal(doc.getElementById('atWfaOpen').disabled, false);
  });
  fill('at_wfaPaid', '299,000');
  fill('at_wfaAsk', '200000');
  t('신청금액이 15만원을 넘으면 그 칸이 붉고 결재요청도 신청 화면만 열기도 잠긴다', () => {
    assert.match(doc.getElementById('at_wfaAsk_msg').textContent, /150,000원까지/);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
    assert.equal(doc.getElementById('atWfaOpen').disabled, true);
  });
  fill('at_wfaAsk', '150000');
  chipsOf('wfaCash')[1].click();
  t('금액·사용구분을 적으면 올릴 내용의 기념일 쪽에 신청금액이 적힌다', () =>
    assert.match(doc.getElementById('atNeed').textContent, /→ 결재요청 뒤 기념일 지원 신청 화면\(채워서\): 결혼기념일 10\/20 · 본인\(본인\) · 신청 150,000원$/));
  const wfaTabsBefore = calls.tabs.length;
  doc.getElementById('atSubmit').click();
  await new Promise((r) => setTimeout(r, 150));
  t('결재요청 — 연차가 HR 에 올라가지 않으면(여기서는 HR 에 닿지 못함) 기념일 지원 신청 화면도 열지 않는다', () => {
    assert.match(doc.getElementById('atStatus').textContent, /결재요청 실패/);
    assert.ok(!calls.tabs.slice(wfaTabsBefore).some((t) => /WFA_Application_Save/.test(t.url || '')));
  });
  doc.getElementById('atWfaOpen').click();
  await new Promise((r) => setTimeout(r, 80));
  t('신청 화면만 열기 — HR 에 올리지 않고 신청 화면 탭을 앞에 열어 채운다(여기서는 탭이 안 열려 그렇다고 말한다)', () => {
    assert.match(doc.getElementById('atStatus').textContent, /기념일 지원 신청 화면을 열지 못했습니다: 신청 화면 탭을 열지 못했습니다/);
    assert.ok(calls.tabs.some((t) => /WFA_Application_Save\.aspx\?s_code=0202090300$/.test(t.url) && t.active));
  });
  check('at_wfa', false);
  t('기념일 지원을 끄면 연차 칸만 남고 제목도 돌아온다', () => {
    assert.deepEqual(keys(), ['sub', 'dateFrom', 'dateTo', 'days', 'half', 'wfa', 'gcal']);
    assert.equal(doc.getElementById('atFormTitle').textContent, '연차 신청');
    assert.equal(doc.getElementById('atWfa'), null);
    assert.equal(doc.getElementById('atNeed').textContent, '올릴 내용 — 연차 10/20 전일');
  });
  t('끈 체크박스 오른쪽에도 올해 쓴 횟수가 남는다 — 신청 현황을 못 읽었으면 ? 로 적고 까닭은 풍선말에', () => {
    const used = doc.querySelector('.at-field[data-key="wfa"] #atWfaUsed');
    assert.equal(used?.textContent, '올해 ?/5번 사용');
    assert.ok(used.classList.contains('err'));
    assert.match(used.title, /신청 현황을 읽지 못했습니다/);
  });
}
{
  // 유연근무의 기간: 당일·주간·전체. 근무시간표는 읽히지 않는 환경이라(HR 탭 없음) 주간의 요일 칸은 빈 채로 뜬다.
  const { window } = await boot({ mode: 'attend', attendKind: 'flex' });
  const doc = window.document;
  await new Promise((r) => setTimeout(r, 80));
  const keys = () => [...doc.querySelectorAll('#atFields .at-field')].map((n) => n.dataset.key);
  const modes = () => [...doc.querySelectorAll('.at-field[data-key="flexMode"] .at-chip')];
  const starts = (id) => [...doc.getElementById(id).options].map((o) => o.value).filter(Boolean);
  const lockedIn = (id) => [...doc.getElementById(id).options].filter((o) => o.disabled).map((o) => o.value);
  const pick = (id, value) => {
    const sel = doc.getElementById(id);
    sel.value = value;
    sel.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  t('유연근무는 기간을 칩으로 고른다 — 당일이 기본이고 날짜·출근시간·사유를 묻는다', () => {
    assert.deepEqual(modes().map((b) => [b.textContent, b.classList.contains('active')]), [['당일', true], ['주간', false], ['전체', false]]);
    assert.deepEqual(keys(), ['flexMode', 'dateFrom', 'flexStart', 'purpose']);
    assert.equal(starts('at_flexStart').length, 7);
    assert.equal(doc.getElementById('at_flexMode_msg').textContent, '');
  });
  t('당일의 출근시간은 일곱 가지가 다 보이고, 날짜가 화~목이면 07:00·11:00 만 잠긴다 (날짜를 옮기면 따라간다)', () => {
    pick('at_dateFrom', '2026-10-07');   // 수요일
    assert.deepEqual([starts('at_flexStart').length, lockedIn('at_flexStart')], [7, ['07:00', '11:00']]);
    pick('at_dateFrom', '2026-10-09');   // 금요일
    assert.deepEqual([starts('at_flexStart').length, lockedIn('at_flexStart')], [7, []]);
  });
  modes()[1].click();
  await new Promise((r) => setTimeout(r, 80));   // 근무시간표를 읽으려다 실패하고 끝나기를 기다린다
  t('주간은 월~금 다섯 칸이다 — 요일 이름이 칸 안에 있고, 화~목에는 07:00·11:00 이 잠겨 있고, 날짜·사유는 묻지 않는다', () => {
    assert.deepEqual(keys(), ['flexMode', 'flexMon', 'flexTue', 'flexWed', 'flexThu', 'flexFri']);
    const mon = doc.querySelector('.at-field[data-key="flexMon"]');
    assert.ok(mon.classList.contains('inl'));
    assert.equal(mon.querySelector('.at-label').textContent, '월');
    assert.deepEqual([starts('at_flexMon').length, starts('at_flexTue').length, starts('at_flexFri').length], [7, 7, 7]);
    assert.deepEqual([lockedIn('at_flexMon'), lockedIn('at_flexTue'), lockedIn('at_flexThu'), lockedIn('at_flexFri')], [[], ['07:00', '11:00'], ['07:00', '11:00'], []]);
    assert.match(doc.getElementById('at_flexMode_msg').textContent, /다음 주 월요일부터 반영/);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
    pick('at_flexMon', '07:00');
    for (const id of ['at_flexTue', 'at_flexWed', 'at_flexThu']) pick(id, '09:00');
    assert.equal(doc.getElementById('atSubmit').disabled, true, '금요일이 비어 있다');
    pick('at_flexFri', '11:00');
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.equal(doc.getElementById('atNeed').textContent, '올릴 내용 — 유연근무 주간 월 07:00 · 화 09:00 · 수 09:00 · 목 09:00 · 금 11:00');
  });
  t('전체는 출근시간 하나다 — 다섯 요일에 다 있는 시간만 고를 수 있다', () => {
    modes()[2].click();
    assert.deepEqual(keys(), ['flexMode', 'flexStart']);
    assert.deepEqual([starts('at_flexStart').length, lockedIn('at_flexStart')], [7, ['07:00', '11:00']]);
    assert.match(doc.getElementById('at_flexMode_msg').textContent, /월·금요일에만/);
    assert.equal(doc.getElementById('atSubmit').disabled, true);
    pick('at_flexStart', '09:00');
    assert.equal(doc.getElementById('atSubmit').disabled, false);
    assert.equal(doc.getElementById('atNeed').textContent, '올릴 내용 — 유연근무 주간 월~금 09:00 ~ 18:00');
    modes()[0].click();
    assert.deepEqual(keys(), ['flexMode', 'dateFrom', 'flexStart', 'purpose'], '당일로 돌아오면 날짜와 사유를 다시 묻는다');
  });
}
{
  // 근무지는 지난번에 적은 것이 기본값이다 — 패널을 새로 열어도 저장소에서 되읽어 깔아 둔다(2026-10-03 사용자 지정).
  const { window, store } = await boot({ mode: 'attend', attendKind: 'out', attendWorkplace: '부산' });
  const doc = window.document;
  await new Promise((r) => setTimeout(r, 80));
  doc.querySelector('#atKinds .at-kind[data-kind="trip"]').click();
  const box = doc.getElementById('at_settle');
  if (box.getAttribute('aria-pressed') !== 'true') box.click();   // 계산서 아이콘 단추(2026-11-05)
  t('패널을 새로 열어 출장의 여비계산서 사전정산을 켜면 근무지에 지난번 값이 깔려 있고 출장지는 비어 있다', () => {
    assert.deepEqual([doc.getElementById('at_place').value, doc.getElementById('at_workplace').value], ['', '부산']);
    assert.equal(doc.querySelector('.at-field[data-key="workplace"]').classList.contains('need'), false, '깔린 값이 있으니 빈 칸으로 칠하지 않는다');
    assert.equal(doc.querySelector('.at-field[data-key="place"]').classList.contains('need'), true);
  });
  const input = doc.getElementById('at_workplace');
  input.value = '부산 본사';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  t('고쳐 적으면 그것이 다음 기본값으로 저장된다', () => assert.equal(store.attendWorkplace, '부산 본사'));
  doc.getElementById('atReset').click();
  const again = doc.getElementById('at_settle');   // 비우기가 칸을 다시 그렸다
  if (again.getAttribute('aria-pressed') !== 'true') again.click();   // 계산서 아이콘 단추(2026-11-05)
  t('비우고 다시 켜도 고쳐 적은 근무지가 깔린다', () => assert.equal(doc.getElementById('at_workplace').value, '부산 본사'));
}
{
  // 출장지마다 지난번에 쓴 교통편을 기억해 두었다가 같은 출장지를 다시 적으면 먼저 쓴다(2026-10-04 사용자 지정, src/routes.js — 2026-11-03 편마다).
  // 제주는 편을 가리기 전(2026-11-03 전)에 담긴 꼴 그대로다 — 그것도 읽는다.
  const { window } = await boot({ mode: 'attend', attendKind: 'trip', attendWorkplace: '부산', tripRoutes: {
    '경기도 용인시': { go: { t: 'train', g: 'first' }, back: { t: 'train', g: 'first' }, path: ['부산', '수원'], date: '2026-09-09' },
    제주: { transport: ['plane'], trainGrade: 'standard', path: null, date: '2026-08-01' },
  } });
  const doc = window.document;
  await new Promise((r) => setTimeout(r, 80));
  const fire = (id, value, ...events) => {
    const input = doc.getElementById(id);
    input.value = value;
    for (const name of events) input.dispatchEvent(new window.Event(name, { bubbles: true }));
  };
  const place = (value) => fire('at_place', value, 'input', 'change');
  fire('at_purpose', '과제 협의', 'input');
  const box = doc.getElementById('at_settle');
  if (box.getAttribute('aria-pressed') !== 'true') box.click();   // 계산서 아이콘 단추(2026-11-05)
  const chips = (leg) => [...doc.querySelectorAll(`.at-field[data-key="${leg}"] .at-chip`)];
  const icons = (leg = 'go') => chips(leg).map((b) => [b.classList.contains('active'), b.classList.contains('first')]);
  const need = () => doc.getElementById('atNeed').textContent;
  place('경기도 용인시');
  t('지난번에 간 출장지를 적으면 가는 편·오는 편 아이콘이 그때대로 골라지고(기차 특실), 사전정산의 KTX 는 그때의 길이다 — 요금은 지금 운임표의 값', () => {
    for (const leg of ['go', 'back']) assert.deepEqual(icons(leg), [[true, true], [false, false], [false, false]], leg);
    assert.match(need(), /KTX 부산↔수원 특실 64,200원 × 2 · 지난번에 쓴 길$/);
    assert.equal(doc.getElementById('at_place').value, '경기도 용인시', '적은 글은 그대로다');
  });
  place('제주');
  t('다른 출장지로 바꾸면 그 출장지의 것으로 — 비행기로 갔던 곳은 두 편 모두 비행기가 골라진다(예전 꼴의 기억)', () => {
    for (const leg of ['go', 'back']) assert.deepEqual(icons(leg), [[false, false], [true, false], [false, false]], leg);
    assert.match(need(), /제주 · 교통편 내역 없음$/);
  });
  place('경기도 화성시');
  t('기억이 없는 출장지면 기본(기차 일반석)으로 돌아가고 길은 찾아서 짓는다 — 화성은 동탄', () => {
    for (const leg of ['go', 'back']) assert.deepEqual(icons(leg), [[true, false], [false, false], [false, false]], leg);
    assert.match(need(), /KTX 부산↔동탄 일반석 48,300원 × 2$/);
  });
  chips('back')[1].click();
  place('제주');
  t('이 신청서에서 교통편을 손댔으면 출장지를 바꿔도 기억으로 덮어쓰지 않는다', () => {
    assert.deepEqual([icons('go'), icons('back')], [[[true, false], [false, false], [false, false]], [[false, false], [true, false], [false, false]]]);
  });
  doc.getElementById('atReset').click();
  const again = doc.getElementById('at_settle');
  if (again.getAttribute('aria-pressed') !== 'true') again.click();   // 계산서 아이콘 단추(2026-11-05)
  fire('at_purpose', '과제 협의', 'input');
  place('전남 목포시');
  t('비우면 다시 기억을 따른다 — 바로 가는 KTX 가 없는 목포는 오송에서 갈아타는 길이 적힌다', () => {
    for (const leg of ['go', 'back']) assert.deepEqual(icons(leg), [[true, false], [false, false], [false, false]], leg);
    assert.match(need(), /KTX 부산↔오송↔목포 일반석 69,500원 × 2$/);
  });
}
{
  // 종류 줄 끝의 "내역" — 모든 종류의 신청 내역을 한 목록으로 보고 폼은 숨긴다. 종류를 고르면 그 종류만 보이고 폼이 돌아온다(2026-10-03 사용자 지정).
  const { window, store } = await boot({ mode: 'attend', attendKind: 'trip' });
  const doc = window.document;
  await new Promise((r) => setTimeout(r, 80));
  const view = doc.querySelector('#atKinds button[data-view="all"]');
  t('"내역" 버튼은 건강 오른쪽에 있고 처음엔 꺼져 있다', () => {
    assert.equal(view.textContent, '내역');
    assert.equal(view.previousElementSibling.textContent, '건강');
    assert.deepEqual([view.classList.contains('active'), doc.getElementById('atForm').classList.contains('hidden')], [false, false]);
  });
  view.click();
  t('누르면 켜지고 폼이 숨으며 기억된다 — 출장 버튼은 꺼진다', () => {
    const v = doc.querySelector('#atKinds button[data-view="all"]');
    assert.deepEqual([v.classList.contains('active'), v.getAttribute('aria-pressed'), doc.getElementById('atForm').classList.contains('hidden'), store.attendView],
      [true, 'true', true, 'all']);
    assert.equal(doc.querySelector('#atKinds .at-kind[data-kind="trip"]').classList.contains('active'), false);
  });
  doc.querySelector('#atKinds .at-kind[data-kind="trip"]').click();
  t('종류를 고르면 "내역"이 꺼지고 폼이 돌아온다', () => {
    assert.deepEqual([doc.querySelector('#atKinds button[data-view="all"]').classList.contains('active'), doc.getElementById('atForm').classList.contains('hidden'), store.attendView], [false, false, '']);
    assert.ok(doc.querySelector('#atKinds .at-kind[data-kind="trip"]').classList.contains('active'));
  });
}
{
  const { window } = await boot({ mode: 'attend', attendKind: 'trip', attendView: 'all' });
  await new Promise((r) => setTimeout(r, 80));
  t('"내역"으로 두고 닫았으면 다시 열 때도 "내역"이다', () => assert.deepEqual(
    [window.document.querySelector('#atKinds button[data-view="all"]').classList.contains('active'), window.document.getElementById('atForm').classList.contains('hidden')], [true, true]));
}
{
  // 신청 폼은 제목을 눌러 접었다 편다(2026-10-03 사용자 지정). 접은 것을 기억하고, 종류를 고르면 펴진다.
  const { window, store } = await boot({ mode: 'attend', attendKind: 'trip' });
  const doc = window.document;
  await new Promise((r) => setTimeout(r, 80));
  const toggle = doc.getElementById('atFormToggle');
  const body = doc.getElementById('atFormBody');
  t('폼 제목이 접기 버튼이다 — 처음엔 펴져 있다', () => {
    assert.ok(toggle.contains(doc.getElementById('atFormTitle')));
    assert.deepEqual([toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-controls'), body.hidden], ['true', 'atFormBody', false]);
    assert.ok(body.contains(doc.getElementById('atFields')) && body.contains(doc.getElementById('atSubmit')));
  });
  toggle.click();
  t('누르면 칸·버튼이 접히고 제목 줄만 남는다 — 접은 것을 기억한다', () => {
    assert.deepEqual([toggle.getAttribute('aria-expanded'), body.hidden, doc.getElementById('atForm').classList.contains('folded'), store.attendFormOpen],
      ['false', true, true, false]);
    assert.equal(doc.getElementById('atReset').closest('#atFormBody'), null, '비우기는 제목 줄에 남는다');
  });
  toggle.click();
  t('다시 누르면 펴진다', () => assert.deepEqual([body.hidden, store.attendFormOpen], [false, true]));
  toggle.click();
  doc.querySelector('#atKinds .at-kind[data-kind="out"]').click();
  t('접어 두고 종류를 고르면 펴진다', () => assert.deepEqual([body.hidden, store.attendFormOpen], [false, true]));
  // 기간을 정해 조회하는 것은 신청 내역을 보려는 것이다 — 그 동안 신청 폼을 접는다(2026-10-03 사용자 지정). 기본 보기로 돌아오면 접기 전의 모양이다
  // (4주를 눌러 조회하고, 켜진 것을 다시 누르면 기본 보기다).
  const query = () => {
    doc.getElementById('atRangeFrom').value = '2026-07-01';
    doc.getElementById('atRangeTo').value = '2026-08-31';
    doc.getElementById('atRangeGo').click();
  };
  const week4 = () => doc.getElementById("atBack4").click();
  const backToDefault = () => { week4(); week4(); };
  query();
  t('기간을 정해 조회하면 신청 폼이 접힌다 — 접은 것으로 적어 두지는 않는다', () =>
    assert.deepEqual([body.hidden, toggle.getAttribute('aria-expanded'), store.attendFormOpen], [true, 'false', true]));
  week4();
  t('4주를 눌러 조회해도 접힌 그대로다 — 이것도 기간 조회다', () => assert.deepEqual([body.hidden, store.attendFormOpen], [true, true]));
  week4();
  t('켜진 4주를 다시 눌러 기본 보기로 돌아오면 다시 펴진다', () => assert.deepEqual([body.hidden, toggle.getAttribute('aria-expanded')], [false, 'true']));
  query();
  backToDefault();
  t('기본 보기로 돌아오면 다시 펴진다', () => assert.deepEqual([body.hidden, toggle.getAttribute('aria-expanded')], [false, 'true']));
  query();
  toggle.click();
  backToDefault();
  t('조회하는 중에 손수 편 폼은 기본 보기로 돌아와도 펴진 그대로다', () => assert.deepEqual([body.hidden, store.attendFormOpen], [false, true]));
  toggle.click();
  query();
  backToDefault();
  t('손수 접어 둔 폼은 조회했다 돌아와도 접힌 그대로다', () => assert.deepEqual([body.hidden, store.attendFormOpen], [true, false]));
}
{
  const { window } = await boot({ mode: 'attend', attendKind: 'trip', attendFormOpen: false });
  await new Promise((r) => setTimeout(r, 80));
  t('접어 둔 채로 패널을 다시 열면 접혀 있다', () => assert.deepEqual(
    [window.document.getElementById('atFormBody').hidden, window.document.getElementById('atFormToggle').getAttribute('aria-expanded')], [true, 'false']));
}
{
  // eclass 로그인이 풀려 있으면 SSO 를 열지 않는다 — 따라가면 남은 쿠키가 지워진다.
  const fetchImpl = async (url) => (String(url).includes('/eClassVer4/Home/Index')
    ? { ok: false, status: 0, type: 'opaqueredirect' }
    : Promise.reject(new Error('offline')));
  const { window, calls } = await boot({ mode: 'attend' }, { fetchImpl });
  await new Promise((r) => setTimeout(r, 80));
  t('eclass 로그인이 풀렸으면 HR 탭을 열지 않고 만료라고 말한다', () => {
    assert.ok(!calls.tabs.some((x) => /SSOMessage/.test(x.url || '')), JSON.stringify(calls.tabs));
    assert.equal(calls.tabs.filter(x => /eClassVer4\/Account\/Login/.test(x.url)).length, 1);
    assert.match(window.document.getElementById('atStatus').textContent, /추가 인증/);
    assert.match(window.document.getElementById('atStatus').textContent, /로그인이 필요합니다.*만료/);
    assert.ok(window.document.getElementById('atOpenLogin'));
  });
}

console.log('실행자 — 차량 탭의 일은 회의실 사이트로 가지 않는다');
{
  // 2026-09-16 실제 차량 화면. 최정호 님이 181허4309 를 09~18시에 쓴다 — 내 이름으로 두면 그 건이 내 예약이 된다.
  const carHtml = fs.readFileSync(new URL('test/fixtures/rentcar-2026-09-16.html', root), 'utf8');
  const page = (html, url) => ({
    ok: true, status: 200, type: 'basic', url,
    headers: { get: () => 'text/html; charset=utf-8' },
    arrayBuffer: async () => new TextEncoder().encode(html).buffer,
  });
  const posts = [];
  const { window, calls, store } = await boot({ mode: 'car', myName: '최정호' }, {
    fetchImpl: async (url, init = {}) => {
      if (String(init.method || 'GET').toUpperCase() === 'POST') posts.push(String(url));
      return /RentCar/.test(String(url)) ? page(carHtml, String(url)) : Promise.reject(new Error('offline'));
    },
  });
  const doc = window.document;
  const date = doc.getElementById('date');
  date.value = '2026-09-16';
  date.dispatchEvent(new window.Event('change'));
  const until = async (ok) => { for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); };
  const grid = doc.getElementById('grid');
  await until(() => grid.getAttribute('aria-busy') === 'false' && grid.querySelector('td.slot.mine'));

  const row = [...grid.querySelectorAll('tbody tr')].find((tr) => /181허4309/.test(tr.querySelector('th')?.title || ''));
  const mine = row ? [...row.querySelectorAll('td.slot.mine')] : [];
  t('차량 현황이 뜨고 내 이용이 표시된다', () => {
    assert.ok(row, grid.textContent.slice(0, 200));
    assert.equal(mine.length, 9, '09~18시 아홉 칸');
  });

  // 내 이용 바로 뒤의 빈 칸(18시)을 고른다. 회의실이라면 여기서 "이어붙이기"가 뜬다.
  const next = row.querySelector(`td.slot[data-s="${+mine.at(-1).dataset.s + 1}"]`);
  next.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
  window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
  t('맞닿은 빈 칸을 고르면 신청 칸이 열린다', () => {
    assert.ok(next.classList.contains('free'));
    assert.ok(!doc.getElementById('booking').classList.contains('hidden'));
    assert.ok(!doc.getElementById('submit').classList.contains('hidden'));
  });
  t('차량에는 이어붙이기가 뜨지 않는다 — 그 길은 회의실 사이트로 취소·예약을 보낸다', () =>
    assert.ok(doc.getElementById('extend').classList.contains('hidden')));

  // 숨은 버튼을 억지로 눌러도 아무것도 보내지 않는다.
  const before = { posts: posts.length, room: calls.urls.filter((u) => /MeetingRoom/.test(u)).length };
  doc.getElementById('extend').click();
  await new Promise((r) => setTimeout(r, 100));
  t('억지로 눌러도 취소·예약 요청이 나가지 않는다', () => {
    assert.equal(posts.length, before.posts, posts.slice(before.posts).join(', '));
    assert.equal(calls.urls.filter((u) => /MeetingRoom/.test(u)).length, before.room);
  });

  // 행선지 없이 신청을 누르면 차량의 필수 칸 검사에 걸린다(회의주제 검사가 아니다).
  doc.getElementById('submit').click();
  await new Promise((r) => setTimeout(r, 50));
  t('필수 칸은 종류가 정한다 — 차량은 행선지', () => {
    assert.match(doc.getElementById('status').textContent, /행선지를 입력하세요/);
    assert.equal(posts.length, before.posts);
  });

  // 사이트가 예약 버튼에서 막는 차량(임원용 그랜저 189오9673 — 그날 비어 있다). 사이트에서는 "문의 바랍니다" 가 뜨고 폼이 열리지 않는다.
  // 확장은 폼 주소를 바로 열 수 있지만, 목록에서 읽어 둔 막음을 지켜 고르게 하지도 않는다(근태 폼의 차량 조회와 같다).
  doc.getElementById('clearPick').click();
  const press = (td) => {
    td.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }));
    window.dispatchEvent(new window.MouseEvent('mouseup', { bubbles: true }));
  };
  const exec = [...grid.querySelectorAll('tbody tr')].find((tr) => /189오9673/.test(tr.querySelector('th')?.title || ''));
  press(exec.querySelector('td.slot:not(.busy)'));
  doc.getElementById('fPlace').value = '부산시청';
  const gets = calls.urls.filter((u) => /Admin_View_New/.test(u)).length;
  doc.getElementById('submit').click();
  await new Promise((r) => setTimeout(r, 50));
  t('사이트가 막는 차량(임원용)은 차량 탭에서 고를 수 없다 — 사이트의 문구로 말하고, 신청 폼을 열지도 보내지도 않는다', () => {
    assert.match(doc.getElementById('status').textContent, /^사이트가 이 차량의 신청을 막고 있습니다 — 차량 이용 시 지원팀/);
    assert.ok(doc.getElementById('booking').classList.contains('hidden'));
    assert.equal(posts.length, before.posts);
    assert.equal(calls.urls.filter((u) => /Admin_View_New/.test(u)).length, gets);
  });

  // 막지 않은 차량인데 신청 폼이 열리지 않는다 — 흉내 낸 사이트는 폼 자리에도 목록을 준다.
  press(next);
  doc.getElementById('submit').click();
  await until(() => /1건 실패/.test(doc.getElementById('status').textContent));
  t('실패한 신청도 행위 기록으로 남는다 — car.reserve 기록(칸·사전설정·지문)과 결과만, 실행기에 준 한 건(payload)·손잡이·바이트는 없다', () => {
    assert.equal(posts.length, before.posts);
    const e = (store.activityLog || []).find((x) => x.kind === 'reserve' && !x.ok && /181허4309/.test(x.text || ''));
    assert.ok(e, JSON.stringify((store.activityLog || []).map((x) => [x.kind, x.text])));
    assert.match(e.text, /실패: 신청 폼에서 .*제출하지 않았습니다/);
    assert.equal(e.data.record.action, 'car.reserve');
    assert.match(e.data.record.hash, /^[0-9a-f]{8}$/);
    assert.deepEqual([e.data.record.by, e.data.record.input.place, e.data.record.input.date, e.data.submitted], ['ui', '부산시청', '2026-09-16', false]);
    assert.match(e.data.record.input.car, /181허4309/);
    assert.ok('me' in e.data.record.preset, '사전설정 키는 값이 비어도 있다');
    assert.equal('payload' in e.data, false);
    assert.equal(/dataUrl|"del"|blocked/.test(JSON.stringify(e.data)), false);
  });
}

console.log('근태 폼의 차량 조회 — 빈 차량을 누르면 차량 탭으로 넘어가지 않고 그 자리에서 신청한다');
{
  // 흉내 낸 차량 사이트. 목록은 날짜를 옮기는 포스트백(__EVENTARGUMENT = 2026_10_20)을 받아 그 날짜의 화면을 돌려주고,
  // 신청 폼(실제 2026-09-16 캡처)에 저장이 오면 그 신청을 목록에 적는다. 달력이 없는 화면이라 건수 대조는 하지 않는다.
  const pad = (n) => String(n).padStart(2, '0');
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const [TODAY, D1, D2] = [plus(0), plus(10), plus(11)];
  const short = (s) => `${+s.slice(5, 7)}/${+s.slice(8)}`;
  const moment = (s, hm) => `${s.slice(2).replace(/-/g, '.')} (수) ${hm}`;   // "26.10.20 (수) 07:00" — 요일은 읽지 않는다
  const CARS = [['70', '아반테CN74 (181허4360)'], ['75', '스타리아 (308소4997)']];
  const used = { [D1]: [['70', `${moment(D1, '10:00')} ~ ${moment(D1, '12:00')}`, '홍길동 (기술팀)']] };
  const carPage = (date) => `<html><body><form method="post" action="New_List.aspx?s_code=0102010300"><input type="hidden" name="__VIEWSTATE" value="v" />
<span id="LB_DATE_M">${date} ( Wednesday )</span><table id="RG_MAIN_ctl00" class="rgMasterTable"><tbody>${CARS.map(([idx, name]) => `
<tr><td></td><td>${name}</td><td></td><td>가능 예약</td><td><input type="button" value="예약" onclick="fnPop('Admin_View_New.aspx?CARIDX=${idx}&amp;SDATE=${date}')" /></td></tr>
<tr><td colspan="5"><table class="rgDetailTable"><tbody>${(used[date] || []).filter((u) => u[0] === idx).map(([, time, who, mine], n) =>
    `<tr><td>ㄴ 운행정보 : 방문</td><td>${time}</td><td>${who}${mine ? ` <input type="submit" name="RG_MAIN$ctl00$ctl0${n}$BTN_DEL" value="취소" />` : ''}</td></tr>`).join('')}</tbody></table></td></tr>`).join('')}
</tbody></table></form>${' '.repeat(1600)}</body></html>`;
  const formHtml = fs.readFileSync(new URL('test/fixtures/rentcar-form-2026-09-16.html', root), 'utf8');
  const page = (text, url) => ({
    ok: true, status: 200, type: 'basic', url,
    headers: { get: () => 'text/html; charset=utf-8' },
    arrayBuffer: async () => new TextEncoder().encode(text).buffer,
  });
  const saves = [];
  const field = (body, name) => new URLSearchParams(body).get(name)
    ?? (body.match(new RegExp(`name="${name.replace(/\$/g, '\\$')}"\\r\\n\\r\\n([^\\r]*)`)) || [])[1];
  const { window, store } = await boot({ mode: 'attend', attendKind: 'trip', attendWorkplace: '부산' }, {
    fetchImpl: async (url, init = {}) => {
      const u = String(url);
      if (!/RentCar/.test(u)) throw new Error('offline');
      const post = String(init.method || 'GET').toUpperCase() === 'POST';
      if (/Admin_View_New/.test(u)) {
        if (post) {
          saves.push(String(init.body));
          // 사이트가 신청을 받아 적는다. 본인 건에는 취소 버튼이 붙는다.
          const row = ['75', `${moment(D1, '07:00')} ~ ${moment(D2, '20:00')}`, '고민수 (연구3팀)', true];
          for (const d of [D1, D2]) (used[d] ||= []).push(row);
        }
        return page(formHtml, u);
      }
      const m = post ? (new URLSearchParams(String(init.body)).get('__EVENTARGUMENT') || '').match(/^(\d+)_(\d+)_(\d+)$/) : null;
      return page(carPage(m ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : TODAY), u);
    },
  });
  const doc = window.document;
  const until = async (ok) => { for (let i = 0; i < 120 && !ok(); i++) await new Promise((r) => setTimeout(r, 50)); };
  const type = (id, value) => {
    const input = doc.getElementById(id);
    input.value = value;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const tick = (id) => {
    const box = doc.getElementById(id);
    if (box.getAttribute('aria-pressed') !== 'true') box.click();   // 아이콘 단추(2026-11-05)
  };
  const carRows = () => [...doc.querySelectorAll('#atCars .at-cars-list .at-car')].map((n) =>
    [n.tagName, n.querySelector('.at-car-name').textContent, n.querySelector('.at-car-state').textContent]);

  // 1박 2일 출장(첫날 07시 ~ 둘째 날 20시), 사전정산을 켜고 출장지를 적은 뒤 그 옆의 차량 조회를 켠다.
  type('at_dateFrom', D1);
  doc.querySelector('.at-field[data-key="days"] .at-chip[data-days="2"]').click();
  type('at_purpose', '착수회의 참석');
  tick('at_settle');
  type('at_place', '대전');
  tick('at_car');
  await until(() => doc.querySelector('#atCars .at-cars-list'));
  t('차량 조회를 켜면 출장 기간(이틀)의 차량 현황을 사이트에서 읽어 빈 차량을 폼 아래에 보인다', () => {
    assert.equal(doc.querySelector('#atCars .at-cars-when').textContent, `${short(D1)} 07:00 ~ ${short(D2)} 20:00`);
    assert.deepEqual(carRows(), [
      ['BUTTON', '스타리아 (308소4997)', '비어 있음'], ['DIV', '아반테CN74 (181허4360)', `${short(D1)} 10:00~12:00 홍길동`],
    ]);
    assert.equal(saves.length, 0, '조회만 했다 — 신청은 나가지 않았다');
  });

  const what = `스타리아 (308소4997) ${short(D1)} 07:00 ~ ${short(D2)} 20:00 · 행선지 대전`;
  doc.querySelector('#atCars button.at-car').click();
  await until(() => /차량을 신청했습니다|신청하지 못했습니다|확인하지 못했습니다/.test(doc.getElementById('atStatus').textContent));
  t('빈 차량을 누르면 끝이 다음 날인 신청 한 건이 사이트로 나가고(목적·출장지가 사용목적·행선지로), 다시 조회해 확인한다', () => {
    assert.equal(saves.length, 1);
    const b = saves[0];
    assert.deepEqual([field(b, 'txtSdate'), field(b, 'txtEdate'), field(b, 'ddlStimeH'), field(b, 'ddlEtimeH'), field(b, 'txtPlace'), field(b, 'txtTitle')],
      [D1, D2, '7', '20', '대전', '착수회의 참석']);
    assert.equal(doc.getElementById('atStatus').textContent, `차량을 신청했습니다 — ${what}`);
  });
  t('차량 탭으로 넘어가지 않는다 — 근태 탭을 그대로 보고 있고 폼도 그대로다', () => {
    assert.ok(doc.getElementById('tabAttend').classList.contains('active'));
    assert.ok(!doc.getElementById('tabCar').classList.contains('active'));
    assert.ok(!doc.getElementById('attend').classList.contains('hidden'));
    assert.ok(doc.getElementById('booking').classList.contains('hidden'), '차량 탭의 신청 칸은 열리지 않았다');
    assert.deepEqual([doc.getElementById('at_purpose').value, doc.getElementById('at_place').value, doc.getElementById('at_car').getAttribute('aria-pressed')], ['착수회의 참석', '대전', 'true']);
  });
  t('차량 탭에서 예약한 것과 같은 것이 남는다 — 활동 기록, 내가 넣은 예약, 신청 폼이 알려 준 내 이름', () => {
    assert.ok(store.justBooked.some((b) => b.mode === 'car' && b.date === D1 && b.room === '스타리아 (308소4997)' && b.start === 420 && b.end === 1440), JSON.stringify(store.justBooked));
    assert.equal(store.myName, '고민수');
    assert.ok(Object.values(store).some((v) => Array.isArray(v) && v.some((e) => e?.kind === 'reserve' && e.ok && /스타리아.*근태 폼의 차량 조회/.test(e.text || ''))), '활동 기록에 예약이 남는다');
  });
  t('예약은 행위 기록(car.reserve)으로 남는다 — 기록의 칸·지문·사전설정과 결과(verified)만, 실행기에 준 한 건(payload)·바이트는 없다', () => {
    const e = (store.activityLog || []).find((x) => x.kind === 'reserve' && x.ok && /근태 폼의 차량 조회/.test(x.text || ''));
    assert.ok(e);
    assert.equal(e.data.record.action, 'car.reserve');
    assert.match(e.data.record.hash, /^[0-9a-f]{8}$/);
    assert.deepEqual(e.data.record.input, { car: '스타리아 (308소4997)', carValue: '75', date: D1, start: '07:00', end: '20:00', endDate: D2, title: '착수회의 참석', place: '대전', passenger: null });
    assert.deepEqual([e.data.record.by, e.data.record.via, e.data.result.verified, e.data.owner], ['ui', null, true, '고민수']);
    assert.ok('me' in e.data.record.preset, '사전설정 키는 값이 비어도 있다');
    assert.equal('payload' in e.data, false);
    assert.equal(/dataUrl/.test(JSON.stringify(e.data)), false);
  });

  await until(() => /내 신청/.test(doc.getElementById('atCars')?.textContent || ''));
  t('신청한 뒤 차량을 다시 읽는다 — 방금 신청한 차는 "내 신청"으로 바뀌어 있고 결과가 상자에 적힌다', () => {
    assert.equal(doc.querySelector('#atCars .at-cars-note.ok').textContent, `신청했습니다 — ${what}`);
    assert.deepEqual(carRows(), [
      ['DIV', '스타리아 (308소4997)', `${short(D1)} 07:00~${short(D2)} 20:00 내 신청`], ['DIV', '아반테CN74 (181허4360)', `${short(D1)} 10:00~12:00 홍길동`],
    ]);
    assert.ok([...doc.querySelectorAll('#atCars .at-cars-note')].some((n) => /이 시간에 빈 차량이 없습니다/.test(n.textContent)));
  });
}

console.log('공문 탭 — 공문 이력(eclass 기안함을 읽어 카드로 — 기본 최근 3개월, 올해·1y·2y; 외부활동은 외부강의등 신고서의 당해 연도 누적으로 사례비 누계)');
{
  const { listPage, reportPage } = await import('./fixtures/gmlist-fixture.mjs');
  const { blankDraft } = await import('../src/gongmun.js');
  const { spanFrom, kindOf } = await import('../src/gmlist.js');
  // 날짜는 오늘을 기준으로 만든다 — 기본 기간(최근 3개월)이 오늘에 따라 움직여서.
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const TODAY = ymd(new Date());
  const Y = TODAY.slice(0, 4);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const dot = (s) => `${+s.slice(0, 4)}. ${+s.slice(5, 7)}. ${+s.slice(8, 10)}.`;
  const REP_DATE = daysAgo(60) > `${Y}-01-01` ? daysAgo(60) : `${Y}-01-01`;   // 올해 신고서 — 두 달 전(1~2월이면 1월 1일)
  const A = { id: `HER-${Y}-000700`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '부산대학교 강의 외부활동 허가 신청', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(2), status: '결재처리중', flow: '3' };
  const B = { id: `HER-${Y}-000266`, form: 'KR_Outside_Lecture_Report', formName: '외부강의등 신고서', title: '외부강의등 신고서', name: '김거화', dept: '수소전기추진연구팀', date: REP_DATE, done: REP_DATE, status: '발송', flow: '7' };
  const C = { id: `HER-${Y}-000128`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '차단기 과제 수행을 위한 시험 장비 구매 품의', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(70), done: daysAgo(70), status: '발송', flow: '7' };
  // 200일 전 것 — 문서함 흉내는 기간을 보지 않고 늘 주지만, 화면은 고른 기간(기본 최근 3개월)으로 걸러 보인다.
  const D = { id: 'HER-0000-000900', form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '산업용 PC 구매 품의', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(200), done: daysAgo(200), status: '발송', flow: '7' };
  const ALL = [A, B, C, D];
  const FROM = Object.fromEntries(['3m', 'y0', 'y1', 'y2'].map((s) => [s, spanFrom(s, TODAY)]));
  const fetchFrom = (span) => (FROM[span] < FROM.y0 ? FROM[span] : FROM.y0);
  /** 그 기간·갈래에 보여야 할 문서번호(새 것이 위). */
  const visible = (span, kind) => ALL.filter((r) => r.date >= FROM[span] && (kind === 'all' || kindOf(r) === kind)).sort((a, b) => b.date.localeCompare(a.date)).map((r) => r.id);
  const page = (html, url) => ({ ok: true, status: 200, type: 'basic', url, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new TextEncoder().encode(html).buffer });
  const posts = [];
  const bodies = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (/\/RealEANet\/AppBoard\/DocList(Finished|Requested|Rejected|Temp)\.aspx/.test(u)) {
      if (init.method !== 'POST') return page(listPage({ rows: [], count: 0 }), u);
      const body = new URLSearchParams(init.body);
      posts.push({ box: RegExp.$1, target: body.get('__EVENTTARGET'), from: body.get('ctl00$ContentPlaceHolder1$SearchBar$dtpBeginningDate'), to: body.get('ctl00$ContentPlaceHolder1$SearchBar$dtpClosingDate'), state: body.get('__REAL_StatePersister'), keyword: body.get('ctl00$ContentPlaceHolder1$SearchBar$txtSearchKeyWord') });
      const rows = /DocListFinished/.test(u) ? [B, C, D] : /DocListRequested/.test(u) ? [A] : [];
      return page(listPage({ rows, count: rows.length }), u);
    }
    if (/\/RealEANET\/Forms\/Drafts\/KR_Outside_Lecture_Report\.aspx/.test(u)) {
      bodies.push(u);
      return page(reportPage({ rank: '책임연구원', org: '더브릿지전략컨설팅', representative: '정민의', contact: '혁신전략본부(강원선)', contactTel: '0212345678', subject: '대형선박 전동화 로드맵 회의',
        place: '중소조선연구원 4층 회의실', from: REP_DATE, to: REP_DATE, start: '오후 03:00', end: '오후 05:00', hours: 2, monthCount: 1, fee: 200000, yearTotal: 200000, expenses: 0 }), u);
    }
    throw new Error('offline');
  };
  const draft = { ...blankDraft('outside', { me: '김거화' }), org: '부산대학교', subject: 'MVDC 차단기 기술 특강', from: `${Y}-11-05`, to: `${Y}-11-05`, place: '부산대학교 공학관', fee: 300000, purpose: '연구 성과 확산', reason: '과제 연구 성과의 확산에 필요함' };
  const PROJECT = 'MW급 10kV 고전압 직류 시스템용 반도체 차단기 개발';
  const { window, calls, store } = await boot({
    mode: 'gongmun', gongmunKind: 'outside', myName: '김거화', gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: PROJECT, alias: 'SSCB', code: 'RND-20-2026', lead: '박기도' }],
    gongmunDraft: { outside: { draft, source: { label: '직접 입력' }, project: PROJECT, notes: [], touched: [] } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const stateText = () => doc.getElementById('gmHistState').textContent;
  const shownIds = () => [...doc.querySelectorAll('#gmHistList .gm-hist-item')].map((li) => li.dataset.id);
  const type2 = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const pickDraft = (d) => ({ yearTotal: d?.yearTotal, monthCount: d?.monthCount, rank: d?.rank });
  for (let i = 0; i < 100 && !/건 · |읽지 못했습니다/.test(stateText()); i++) await settle(50);
  await settle(480);   // 저장 타이머
  t('외부활동 초안이 서면 공문 이력을 저절로 읽는다 — 기본은 최근 3개월(읽어 오는 것은 올해 1월 1일 이상), 네 함을 검색 포스트백(숨은 칸을 돌려보냄), 외부강의등 신고서는 본문까지', () => {
    assert.equal(stateText(), `외부 ${visible('3m', 'outside').length}건 · 최근 3개월`, doc.getElementById('gmHistNote').textContent);
    assert.deepEqual(posts.map((p) => p.box), ['Finished', 'Requested', 'Rejected', 'Temp']);
    assert.ok(posts.every((p) => p.target === 'ctl00$ContentPlaceHolder1$SearchBar$btnSearch' && p.from === fetchFrom('3m') && p.to === TODAY && p.state === 'persist-1' && p.keyword === ''), JSON.stringify(posts[0]));
    assert.equal(bodies.length, 1, '신고서 본문은 한 번');
    assert.match(bodies[0], /DOCID=HER-\d{4}-000266.*&SYSTYPE=0$/);
    assert.match(doc.getElementById('gmHistRange').textContent, new RegExp(`^기안일 기준 · 최근 3개월 ${visible('3m', 'all').length}건 · \\d{2}:\\d{2} 읽음$`), '200일 전 줄은 기간 밖이라 세지 않는다');
    assert.deepEqual([...doc.querySelectorAll('#gmHistSpan [data-span]')].map((b) => [b.dataset.span, b.textContent, b.getAttribute('aria-checked')]), [['3m', '3개월', 'true'], ['y0', '올해', 'false'], ['y1', '1y', 'false'], ['y2', '2y', 'false']]);
    assert.equal(store.gongmunHist.rows.length, 4, '읽어 둔 것에는 200일 전 줄도 있다');
    assert.equal(store.gongmunHist.span, '3m');
    assert.deepEqual(Object.keys(store.gongmunHist.reports), [B.id]);
    assert.equal(store.gongmunHist.reports[B.id].yearTotal, 200000);
  });
  t('카드 — 근태 신청 내역처럼 상태 딱지·제목·양식·기안일. 외부활동 갈래에는 신고서와 외부활동 허가 신청만, 새 것이 위, 신고서에는 사례금·당해 연도 누적', () => {
    assert.deepEqual(shownIds(), [A.id, B.id]);
    const items = [...doc.querySelectorAll('#gmHistList .gm-hist-item')];
    assert.ok(items[0].classList.contains('st-going'));
    assert.ok(items[1].classList.contains('st-done'));
    assert.equal(items[0].querySelector('.gm-hist-st').textContent, '결재처리중');
    assert.equal(items[0].querySelector('.gm-hist-sum').textContent, '부산대학교 강의 외부활동 허가 신청');
    assert.equal(items[0].querySelector('.gm-hist-sub').textContent, `연구업무품의서 · ${dot(A.date)}`);
    assert.equal(items[1].querySelector('.gm-hist-st').textContent, '발송');
    assert.equal(items[1].querySelector('.gm-hist-sub').textContent, `외부강의등 신고서 · ${dot(REP_DATE)} · 사례금 200,000원 · 당해 연도 누적 200,000원`);
  });
  t('사례비 누계 줄 — 지금까지(올해 신고서의 당해 연도 누적 200,000원) + 이번 300,000원 = 합계 500,000원', () => {
    assert.equal(doc.getElementById('gmFeeSum').textContent, `사례비 누계지금까지 200,000원${dot(REP_DATE)} 외부강의등 신고서의 당해 연도 누적+ 이번 300,000원= 합계 500,000원이력`);
  });
  // 외부강의등 신고서의 셈하는 칸(2026-10-15) — 읽은 신고서로 당해 연도 누적·당월 누적·직급을 채운다(요청인은 같은 기관의 신고서가 있을 때만).
  const gmField = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  t('이력을 읽으면 신고서의 셈하는 칸이 선다 — 당해 연도 누적 500,000(합계)·당월 누적 1(11월 첫 건)·직급(지난 신고서), 다른 기관이라 대표자는 빈 채', () => {
    assert.deepEqual(['yearTotal', 'monthCount', 'rank', 'representative'].map((k) => gmField(k).value), ['500,000', '1', '책임연구원', '']);
    assert.equal(store.gongmunHist.reports[B.id].rank, '책임연구원');
    assert.deepEqual(pickDraft(store.gongmunDraft.outside.draft), { yearTotal: 500000, monthCount: 1, rank: '책임연구원' }, '저장된 초안에도');
  });
  type2(gmField('org'), '더브릿지전략컨설팅');
  type2(gmField('fee'), '250,000');
  t('같은 기관을 적으면 지난 신고서의 대표자·담당부서(담당자)·연락처가 빈 칸에 서고, 사례비를 고치면 당해 연도 누적이 따라간다', () => {
    assert.deepEqual(['representative', 'contact', 'contactTel', 'yearTotal'].map((k) => gmField(k).value), ['정민의', '혁신전략본부(강원선)', '0212345678', '450,000']);
  });
  type2(gmField('yearTotal'), '1,000,000');
  type2(gmField('fee'), '300,000');
  t('당해 연도 누적을 고치면 그 값이 남는다', () => assert.equal(gmField('yearTotal').value, '1,000,000'));
  type2(gmField('contactTel'), '021234567');
  type2(gmField('start'), '14:00');
  type2(gmField('end'), '16:00');
  type2(gmField('yearTotal'), '500,000');
  {
    // 공문 작성 — 새 신고서 창(툴바 0 · 본문 틀 3)을 흉내 내고, 칸마다 무엇을 넘겼는지 본다.
    const ran = [];
    const tree = { line: [{ name: '김거화', role: '결재' }], refs: [] };
    let person = '';
    window.chrome.tabs.create = async (opts) => { calls.tabs.push(opts); return { id: 91 }; };
    window.chrome.scripting.executeScript = async ({ target, func, args = [] }) => {
      ran.push({ name: func.name, frame: target.frameIds?.[0] ?? 'all', args });
      if (func.name === 'pageProbe') return [{ frameId: 0, result: { toolbar: true, ready: true } }, { frameId: 3, result: { form: true, ready: true, docId: `HER-${Y}-000701` } }];
      const answer = {
        pageFill: () => args[0].map((f) => ({ key: f.key, ok: true, value: f.value })),
        pageForm: () => args[0].map((f) => ({ key: f.key, ok: true, value: f.value })),
        pageDialog: () => {
          const [op, value] = args;
          if (op === 'setting:ready' || op === 'line:ready') return { ready: true, drafter: '김거화[수소전기추진연구팀]' };
          if (op === 'setting:done' || op === 'line:done') return { done: true };
          if (op === 'setting:fill') return { ok: true, picked: { receiver: value.receiver, retention: value.retention, docNo: value.docNo } };
          if (op === 'line:pick') person = value;
          if (op === 'line:press') tree.line.push({ name: person, role: '결재' });
          if (op === 'line:tree') return tree;
          return { ok: true };
        },
      }[func.name];
      return [{ result: answer ? answer() : null }];
    };
    doc.getElementById('gmViewDoc').click();
    doc.getElementById('gmWrite').click();
    for (let i = 0; i < 80 && (doc.getElementById('gmWrite').disabled || !ran.length); i++) await settle(50);
    const arg = (name) => ran.find((r) => r.name === name)?.args[0];
    t('공문 작성 — 외부강의등 신고서 새 창을 열고, 과제·본문 없이 제목과 신고서 칸(날짜·시각은 피커 꼴, 수는 숫자만, 쓰지 않는 수 칸은 0)을 넣는다', () => {
      assert.match(decodeURIComponent(calls.tabs.at(-1).url), /DocumentView\.aspx\?FORMID=KR_Outside_Lecture_Report&DOCID=&/);
      const writing = ran.filter((r) => r.name !== 'pageProbe' && r.name !== 'pageDialog').map((r) => `${r.name}@${r.frame}`);
      assert.deepEqual(writing, ['pageFill@3', 'pageForm@3'], '과제(pageJob)·본문(pageBody)은 없다');
      assert.deepEqual(arg('pageFill').map((f) => [f.key, f.value]), [['title', '외부강의등 신고서']]);
      const put = Object.fromEntries(arg('pageForm').map((f) => [f.key, f.value]));
      assert.deepEqual(put, {
        rank: '책임연구원', org: '더브릿지전략컨설팅', representative: '정민의', contact: '혁신전략본부(강원선)', contactTel: '021234567', subject: 'MVDC 차단기 기술 특강',
        place: '부산대학교 공학관', from: `${Y}-11-05`, to: `${Y}-11-05`, start: `${Y}-11-05 14:00`, end: `${Y}-11-05 16:00`, hours: '2',
        batchCount: '0', batchTime: '0', monthCount: '1', fee: '300000', feeAvg: '0', yearTotal: '500000', expenses: '0', expensesAvg: '0',
      }, '빈 칸(분·비고)은 넘기지 않는다');
      assert.deepEqual(arg('pageForm').filter((f) => f.kind !== 'text').map((f) => [f.key, f.kind, f.control]), [
        ['from', 'date', 'ctl00_ContentPlaceHolder_Content_dtpStartDate'], ['to', 'date', 'ctl00_ContentPlaceHolder_Content_dtpEndDate'],
        ['start', 'time', 'ctl00_ContentPlaceHolder_Content_ttpStartTime'], ['end', 'time', 'ctl00_ContentPlaceHolder_Content_ttpEndTime'],
      ]);
      const setting = ran.find((r) => r.name === 'pageDialog' && r.args[0] === 'setting:fill').args[1];
      assert.deepEqual([setting.retention, setting.tag, setting.docNo], ['36', '외부활동', '8100']);
      assert.deepEqual(ran.filter((r) => r.name === 'pageDialog' && r.args[0] === 'line:press').map((r) => r.args[1]), ['btnAPP'], '합의 없이 팀장 결재 하나');
    });
    t('공문 작성 — 작성 기록은 새 창 · 제목 · 신고서 칸 · 문서설정 · 결재선 · 첨부(건너뜀)', () => {
      const log = [...doc.querySelectorAll('#gmWriteLog li')];
      assert.deepEqual(log.map((li) => li.querySelector('b').textContent), ['새 공문 창', '제목', '신고서 칸', '문서설정', '결재선(위임전결)', '첨부']);
      assert.deepEqual(log.map((li) => li.className), ['ok', 'ok', 'ok', 'ok', 'ok', 'skip']);
      assert.match(log[2].textContent, /신고서 칸 20칸 — 직급 · 기관명 · 대표자 · 담당부서\(담당자\) · 담당자 연락처 · 외부강의등 주제 …/);
      assert.match(doc.getElementById('gmWriteState').textContent, new RegExp(`^작성 완료 — 문서 HER-${Y}-000701`));
    });
  }
  doc.querySelector(`#gmHistList [data-id="${B.id}"] .gm-hist-head`).click();
  t('카드를 누르면 펴져서 본문의 칸(기관·주제·장소·일시·사례금·누적·당월 누적)과 eclass 에서 열기가 나온다', () => {
    const li = doc.querySelector(`#gmHistList [data-id="${B.id}"]`);
    assert.ok(li.classList.contains('open'));
    const more = li.querySelector('.gm-hist-more').textContent;
    assert.equal(more, `기관더브릿지전략컨설팅주제대형선박 전동화 로드맵 회의장소중소조선연구원 4층 회의실일시${dot(REP_DATE)} 오후 03:00 ~ 오후 05:00 2시간사례금200,000원당해 연도 누적200,000원당월 누적1회eclass 에서 열기`);
    const before = calls.tabs.length;
    li.querySelector('[data-act="open"]').click();
    assert.equal(calls.tabs.length, before + 1);
    assert.match(calls.tabs.at(-1).url, /^https:\/\/eclass\.krs\.co\.kr\/RealEANET\/loginbyname\.aspx\?ReturnUrl=%2FRealEANET%2FMain%2FDocumentView\.aspx%3FFORMID%3DKR_Outside_Lecture_Report%26DOCID%3DHER-\d{4}-000266/);
  });
  doc.getElementById('gmHistAll').click();
  t('전체 — 최근 3개월에 기안한 공문을 다 보인다(구매 품의도, 200일 전 것은 아직 아니다)', () => {
    assert.deepEqual(shownIds(), visible('3m', 'all'));
    assert.ok(!shownIds().includes(D.id));
    assert.equal(stateText(), `전체 ${visible('3m', 'all').length}건 · 최근 3개월`);
    assert.equal(doc.getElementById('gmHistAll').getAttribute('aria-pressed'), 'true');
  });
  doc.getElementById('gmHistAll').click();
  doc.querySelector('#gmKinds [data-kind="purchase"]').click();
  t('구매 갈래에서는 최근 3개월의 구매 품의만 보인다', () => {
    assert.deepEqual(shownIds(), [C.id]);
    assert.equal(stateText(), '구매 1건 · 최근 3개월');
    assert.ok(doc.getElementById('gmFeeSum').classList.contains('hidden'), '누계 줄은 외부활동에서만');
  });
  doc.getElementById('gmHistRefresh').click();
  for (let i = 0; i < 100 && posts.length < 8; i++) await settle(30);
  await settle(80);
  t('새로고침은 네 함을 다시 읽고, 읽어 둔 신고서 본문은 다시 읽지 않는다', () => {
    assert.equal(posts.length, 8);
    assert.equal(bodies.length, 1);
    assert.equal(stateText(), '구매 1건 · 최근 3개월');
  });
  doc.querySelector('#gmHistSpan [data-span="y2"]').click();
  for (let i = 0; i < 100 && posts.length < 12; i++) await settle(30);
  await settle(480);
  t('2y — 두 해 전 1월 1일부터 다시 읽고(넓힐 때만), 200일 전 구매 품의가 보인다. 고른 기간은 저장된다', () => {
    assert.equal(posts.length, 12);
    assert.equal(posts.at(-1).from, FROM.y2);
    assert.equal(stateText(), `구매 2건 · ${FROM.y2.slice(0, 4)}년부터`);
    assert.deepEqual(shownIds(), [C.id, D.id]);
    assert.equal(doc.querySelector('#gmHistSpan [data-span="y2"]').getAttribute('aria-checked'), 'true');
    assert.match(doc.getElementById('gmHistRange').textContent, new RegExp(`^기안일 기준 · ${FROM.y2.slice(0, 4)}년부터 4건 · `));
    assert.equal(store.gongmunHist.span, 'y2');
  });
  doc.querySelector('#gmHistSpan [data-span="y0"]').click();
  await settle(120);
  t('올해로 좁히면 다시 읽지 않고 읽어 둔 것을 걸러 보인다', () => {
    assert.equal(posts.length, 12, '다시 읽지 않는다');
    assert.deepEqual(shownIds(), visible('y0', 'purchase'));
    assert.equal(stateText(), `구매 ${visible('y0', 'purchase').length}건 · 올해`);
  });
  doc.querySelector('#gmHistSpan [data-span="3m"]').click();
  await settle(120);
  t('3개월로 돌아오면 200일 전 것은 다시 숨는다', () => {
    assert.equal(posts.length, 12);
    assert.deepEqual(shownIds(), [C.id]);
    assert.equal(stateText(), '구매 1건 · 최근 3개월');
  });
  await settle(500);   // 저장 타이머가 다음 boot 의 전역 chrome 으로 넘어가지 않게 한다.
}

console.log('공문 탭 — 직급을 읽기 전에 저장한 외부강의등 신고서는 본문만 한 번 다시 읽는다(2026-10-15)');
{
  const { reportPage } = await import('./fixtures/gmlist-fixture.mjs');
  const { blankDraft } = await import('../src/gongmun.js');
  const Y = String(new Date().getFullYear());
  const B = { id: `HER-${Y}-000266`, form: 'KR_Outside_Lecture_Report', formName: '외부강의등 신고서', title: '외부강의등 신고서', name: '김거화', dept: '수소전기추진연구팀', date: `${Y}-01-02`, status: '발송', flow: '7' };
  const lists = [];
  const bodies = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    if (/DocList/.test(u)) { lists.push(u); throw new Error('목록은 읽지 않아야 한다'); }
    if (/KR_Outside_Lecture_Report\.aspx/.test(u)) {
      bodies.push(u);
      const html = reportPage({ rank: '책임연구원', org: '더브릿지전략컨설팅', from: `${Y}-01-02`, to: `${Y}-01-02`, fee: 200000, yearTotal: 200000, monthCount: 1 });
      return { ok: true, status: 200, type: 'basic', url: u, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new TextEncoder().encode(html).buffer };
    }
    throw new Error('offline');
  };
  const { window, store } = await boot({
    mode: 'gongmun', gongmunKind: 'outside', myName: '김거화', gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunHist: { at: Date.now(), from: `${Y}-01-01`, to: `${Y}-12-31`, span: '3m', rows: [B], reports: { [B.id]: { org: '더브릿지전략컨설팅', fee: 200000, yearTotal: 200000, from: `${Y}-01-02` } }, notes: [] },
    gongmunDraft: { outside: { draft: { ...blankDraft('outside'), from: `${Y}-11-05`, fee: 100000 }, source: { label: '직접 입력' }, notes: [], touched: [] } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60 && doc.querySelector('#gongmun [data-key="rank"]')?.value !== '책임연구원'; i++) await settle(50);
  await settle(480);
  t('읽어 둔 목록이 10분 안이면 목록은 다시 읽지 않고 그 신고서 본문만 읽어 직급을 채운다', () => {
    assert.deepEqual([lists.length, bodies.length], [0, 1]);
    assert.equal(doc.querySelector('#gongmun [data-key="rank"]').value, '책임연구원');
    assert.equal(doc.querySelector('#gongmun [data-key="yearTotal"]').value, '300,000');
    assert.equal(store.gongmunHist.reports[B.id].rank, '책임연구원');
  });
  await settle(500);
}

console.log('공문 탭 — 전자결재가 0건을 돌려주면(세션이 사용자를 잃음) 읽어 둔 이력을 지우지 않는다(2026-10-15)');
{
  const { listPage } = await import('./fixtures/gmlist-fixture.mjs');
  const { blankDraft } = await import('../src/gongmun.js');
  const Y = String(new Date().getFullYear());
  const B = { id: `HER-${Y}-000266`, form: 'KR_Outside_Lecture_Report', formName: '외부강의등 신고서', title: '외부강의등 신고서', name: '김거화', dept: '수소전기추진연구팀', date: `${Y}-01-02`, status: '발송', flow: '7' };
  let posts = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (/\/RealEANet\/AppBoard\/DocList(Finished|Requested|Rejected|Temp)\.aspx/.test(u)) {
      if (init.method === 'POST') posts++;
      const html = listPage({ rows: [], count: 0 });
      return { ok: true, status: 200, type: 'basic', url: u, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new TextEncoder().encode(html).buffer };
    }
    throw new Error('offline');
  };
  const at = Date.now() - 11 * 60 * 1000;   // 10분이 지나 펴면 다시 읽는다
  const { window, store } = await boot({
    mode: 'gongmun', gongmunKind: 'outside', myName: '김거화', gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunHist: { at, from: `${Y}-01-01`, to: `${Y}-12-31`, span: 'y0', rows: [B], reports: { [B.id]: { rank: '책임연구원', contactTel: '', org: '더브릿지전략컨설팅', fee: 200000, yearTotal: 200000, from: `${Y}-01-02` } }, notes: [] },
    gongmunDraft: { outside: { draft: { ...blankDraft('outside'), from: `${Y}-11-05`, fee: 100000 }, source: { label: '직접 입력' }, notes: [], touched: [] } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  doc.getElementById('gmHistRefresh').click();
  for (let i = 0; i < 60 && posts < 4; i++) await settle(50);
  await settle(500);
  t('같은 기간에 읽어 둔 문서가 있는데 0건이 오면 읽어 둔 것을 두고 세션이 풀렸을 수 있다고 말한다 — 당해 연도 누적도 지난 값으로 남는다', () => {
    assert.equal(posts, 4, '네 함을 다시 읽었다');
    assert.deepEqual(store.gongmunHist.rows.map((r) => r.id), [B.id]);
    assert.equal(store.gongmunHist.at, at, '읽은 때를 새로 적지 않아 다음에 다시 읽는다');
    assert.match(doc.getElementById('gmHistNote').textContent, /전자결재 세션이 풀렸을 수 있습니다/);
    assert.equal(doc.querySelector('#gongmun [data-key="yearTotal"]').value, '300,000', '지금까지 200,000 + 이번 100,000');
  });
  await settle(500);
}

console.log('공문 탭 — 공문 이력이 로그인이 풀린 것을 알아채 로그인 화면을 열고, 돌아오면 전자결재를 다시 이어 읽는다(2026-12-24 사용자 지정: "eclass 로그인이 자꾸 풀리는데 확인좀 하고 해결해줘")');
{
  const { listPage } = await import('./fixtures/gmlist-fixture.mjs');
  const { blankDraft } = await import('../src/gongmun.js');
  const Y = String(new Date().getFullYear());
  const B = { id: `HER-${Y}-000266`, form: 'KR_Outside_Lecture_Report', formName: '외부강의등 신고서', title: '외부강의등 신고서', name: '김거화', dept: '수소전기추진연구팀', date: `${Y}-01-02`, status: '발송', flow: '7' };
  const C = { id: `HER-${Y}-000300`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '시험 장비 구매 품의', name: '김거화', dept: '수소전기추진연구팀', date: `${Y}-02-03`, status: '발송', flow: '7' };
  const page = (html, url) => ({ ok: true, status: 200, type: 'basic', url, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new TextEncoder().encode(html).buffer });
  // 포털 로그인이 끝난 동안 홈은 로그아웃으로 보내고(redirect), 전자결재는 로그인 화면이 아니라 0건을 준다(2026-12-24 실제 기록). 다시 로그인해도 전자결재는
  // 옛 세션이라 0건이고, 들어가는 문(loginbyname)을 지나야 문서를 준다.
  let signedIn = false;
  let eaAlive = false;
  let entered = 0;
  let posts = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    if (/eClassVer4\/Home\/Index/.test(u)) {
      return signedIn ? page('<img id="id-navbar-user-image">', u)
        : { ok: false, status: 0, type: 'opaqueredirect', headers: { get: () => null }, arrayBuffer: async () => new ArrayBuffer(0) };
    }
    if (/\/RealEANET\/loginbyname\.aspx/i.test(u)) {
      entered++;
      if (signedIn) eaAlive = true;
      return page(signedIn ? listPage({ rows: [], count: 0 }) : '<form action="loginbyname.aspx"><input id="txtUserName"></form>', u);
    }
    const box = (u.match(/\/RealEANet\/AppBoard\/DocList(Finished|Requested|Rejected|Temp)\.aspx/) || [])[1];
    if (box) {
      if (init.method === 'POST') posts++;
      const rows = eaAlive && init.method === 'POST' && box === 'Finished' ? [C, B] : [];
      return page(listPage({ rows, count: rows.length }), u);
    }
    throw new Error('offline');
  };
  const at = Date.now() - 11 * 60 * 1000;
  const { window, store, calls } = await boot({
    mode: 'gongmun', gongmunKind: 'outside', myName: '김거화', gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunHist: { at, from: `${Y}-01-01`, to: `${Y}-12-31`, span: 'y0', rows: [B], reports: { [B.id]: { rank: '책임연구원', contactTel: '', org: '더브릿지전략컨설팅', fee: 200000, yearTotal: 200000, from: `${Y}-01-02` } }, notes: [] },
    gongmunDraft: { outside: { draft: { ...blankDraft('outside'), from: `${Y}-11-05`, fee: 100000 }, source: { label: '직접 입력' }, notes: [], touched: [] } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const note = () => doc.getElementById('gmHistNote');
  const loginTabs = () => calls.tabs.filter((x) => /\/eClassVer4\/Account\/Login/.test(x.url || ''));
  doc.getElementById('gmHistRefresh').click();
  for (let i = 0; i < 80 && !note().querySelector('a[data-act="login"]'); i++) await settle(50);
  t('포털 로그인이 끝났으면 "전자결재 세션"이 아니라 로그인 만료라고 말하고 다시 로그인 고리를 단다 — 읽어 둔 이력은 그대로', () => {
    assert.match(note().textContent, /eclass 로그인이 만료됐습니다/);
    assert.doesNotMatch(note().textContent, /전자결재 세션이 풀렸을 수 있습니다/);
    assert.equal(note().querySelector('a[data-act="login"]')?.textContent, 'eclass 다시 로그인');
    assert.ok(note().classList.contains('bad'));
    assert.deepEqual(store.gongmunHist.rows.map((r) => r.id), [B.id]);
    assert.equal(store.gongmunHist.at, at);
    assert.equal(posts, 4, '네 함을 한 번씩만');
    assert.equal(entered, 0, '풀린 채로 전자결재 문을 두드리지 않는다');
  });
  t('근태·회의실처럼 로그인 탭을 하나 연다 · 기록에 로그인 문제와 포털 상태가 남는다', () => {
    assert.equal(loginTabs().length, 1);
    assert.equal(loginTabs()[0].active, true);
    assert.ok((store.activityLog || []).some((e) => e.kind === 'gongmun' && e.ok === false && e.data?.auth && e.data?.portal === 'expired'));
  });
  // 로그인 폼을 거쳐 홈으로 돌아왔다 — 패널이 그 신호로 이력을 다시 읽는다. 전자결재는 옛 세션이라 처음엔 0건, 문을 지나 다시 읽으면 온다.
  signedIn = true;
  for (const hear of calls.tabListeners) hear(2, { status: 'complete' }, { id: 2, url: 'https://eclass.krs.co.kr/eClassVer4/Home/Index' });
  for (let i = 0; i < 120 && !(store.gongmunHist.rows || []).some((r) => r.id === C.id); i++) await settle(50);
  await settle(300);
  t('로그인이 돌아오면 누르지 않아도 이력을 다시 읽는다 — 0건이면 전자결재 세션을 다시 세워(loginbyname 한 번) 한 번 더 읽는다', () => {
    assert.deepEqual(store.gongmunHist.rows.map((r) => r.id), [C.id, B.id]);
    assert.ok(store.gongmunHist.at > at, '읽은 때를 새로 적는다');
    assert.equal(entered, 1);
    assert.equal(posts, 12, '풀린 때 네 함 · 돌아와서 네 함(0건) · 다시 세운 뒤 네 함');
    assert.equal(note().querySelector('a[data-act="login"]'), null);
    assert.doesNotMatch(note().textContent, /로그인|전자결재 세션/);
    assert.equal(loginTabs().length, 1, '로그인 탭을 또 열지 않는다');
    assert.ok((store.activityLog || []).some((e) => e.kind === 'gongmun' && e.ok && /공문 이력 읽음 · 2건 .*전자결재 세션을 다시 이음/.test(e.text)));
    assert.ok((store.activityLog || []).some((e) => e.kind === 'auth' && /다시 조회/.test(e.text)));
  });
  await settle(300);
}

console.log('공문 탭 — 에이전트(공문 검색, 2026-10-12 사용자 지정: "구매/교육/출장/외부활동 옆에 \'에이전트\' 하나 추가해서 공문검색 … 받은공문, 보낸 공문")');
{
  const { listPage } = await import('./fixtures/gmlist-fixture.mjs');
  const { spanFrom } = await import('../src/gmlist.js');
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const TODAY = ymd(new Date());
  const Y = TODAY.slice(0, 4);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const dot = (s) => `${+s.slice(0, 4)}. ${+s.slice(5, 7)}. ${+s.slice(8, 10)}.`;
  // 받은 공문(결재함) — 남이 기안해 내게 결재·참조로 온 것. 보낸 공문(기안함) — 내가 기안한 것. 문서함 흉내는 기간을 보지 않고 제목 검색만 흉내 낸다.
  const IN1 = { id: `HER-${Y}-000510`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '전력변환 시험 장비 구매 품의', name: '홍길동', dept: '친환경선박연구팀', date: daysAgo(5), done: daysAgo(4), status: '발송', flow: '7', writer: 'hong' };
  const IN2 = { id: `HER-${Y}-000480`, form: 'KR_EA_Form2', formName: '일반품의서', title: '부산 출장 결과 보고', name: '이몽룡', dept: '친환경선박연구팀', date: daysAgo(20), status: '결재처리중', flow: '3', writer: 'lee' };
  const OUT1 = { id: `HER-${Y}-000128`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '차단기 과제 수행을 위한 시험 장비 구매 품의', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(70), done: daysAgo(70), status: '발송', flow: '7' };
  const OUT2 = { id: `HER-${Y}-000700`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '대전 출장 품의', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(2), status: '결재처리중', flow: '3' };
  const page = (html, url) => ({ ok: true, status: 200, type: 'basic', url, headers: { get: () => 'text/html; charset=utf-8' }, arrayBuffer: async () => new TextEncoder().encode(html).buffer });
  const posts = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url);
    const m = u.match(/\/RealEANet\/AppBoard\/DocList(\w+)\.aspx/);
    if (!m) throw new Error('offline');
    if (init.method !== 'POST') return page(listPage({ rows: [], count: 0 }), u);
    const body = new URLSearchParams(init.body);
    const keyword = body.get('ctl00$ContentPlaceHolder1$SearchBar$txtSearchKeyWord');
    posts.push({ box: m[1], from: body.get('ctl00$ContentPlaceHolder1$SearchBar$dtpBeginningDate'), to: body.get('ctl00$ContentPlaceHolder1$SearchBar$dtpClosingDate'), keyword, target: body.get('__EVENTTARGET') });
    // 서버의 제목 검색 — 이어진 한 토막만(실측). IN1 은 결재 완료함과 참조함 둘 다에 있다.
    const all = { Decided: [IN1], Reference: [IN2, IN1], Finished: [OUT1], Requested: [OUT2] }[m[1]] || [];
    const rows = all.filter((r) => !keyword || r.title.includes(keyword));
    return page(listPage({ rows, count: rows.length }), u);
  };
  const { window, calls, store } = await boot({ mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화' }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const stateText = () => doc.getElementById('gmSearchState').textContent;
  const shownIds = () => [...doc.querySelectorAll('#gmSearchList .gm-hist-item')].map((li) => li.dataset.id);
  const waitPosts = async (n) => { for (let i = 0; i < 100 && posts.length < n; i++) await settle(30); await settle(500); };
  const input = doc.getElementById('gmSearchText');
  await settle();
  doc.querySelector('#gmKinds [data-kind="agent"]').click();
  await waitPosts(5);
  t('에이전트를 누르면 갈래 줄과 검색 카드만 남고(.agent) 받은 공문·최근 3개월을 바로 읽는다 — 결재함 다섯 함을 검색 포스트백, 찾을 말 없이, 새 것이 위, 같은 문서번호는 앞 함의 것', () => {
    assert.ok(doc.getElementById('gongmun').classList.contains('agent'));
    assert.ok(!doc.getElementById('gmSearch').hidden);
    assert.equal(doc.querySelector('#gmKinds .gm-kind.active').dataset.kind, 'agent');
    assert.equal(doc.querySelector('#gmKinds [data-kind="purchase"]').getAttribute('aria-pressed'), 'false', '갈래에는 불이 없다');
    assert.deepEqual(posts.map((p) => p.box), ['Undecided', 'Progress', 'Decided', 'Reference', 'DecidedRejected']);
    assert.ok(posts.every((p) => p.target === 'ctl00$ContentPlaceHolder1$SearchBar$btnSearch' && p.from === spanFrom('3m', TODAY) && p.to === TODAY && p.keyword === ''), JSON.stringify(posts[0]));
    assert.match(stateText(), /^받은 공문 · 최근 3개월 · 2건 · \d{2}:\d{2} 읽음$/);
    assert.deepEqual(shownIds(), [IN1.id, IN2.id]);
    const items = [...doc.querySelectorAll('#gmSearchList .gm-hist-item')];
    assert.equal(items[0].querySelector('.gm-hist-sub').textContent, `결재 완료함 · 연구업무품의서 · 홍길동 · ${dot(IN1.date)}`, '받은 공문은 함·양식·기안자·기안일');
    assert.equal(items[1].querySelector('.gm-hist-sub').textContent, `참조함 · 일반품의서 · 이몽룡 · ${dot(IN2.date)}`);
    assert.ok(items[0].classList.contains('st-done') && items[1].classList.contains('st-going'));
    assert.deepEqual([...doc.querySelectorAll('#gmSearchDir [data-dir]')].map((b) => [b.dataset.dir, b.textContent, b.getAttribute('aria-checked')]), [['in', '받은 공문', 'true'], ['out', '보낸 공문', 'false']]);
    assert.deepEqual([...doc.querySelectorAll('#gmSearchSpan [data-span]')].map((b) => [b.dataset.span, b.getAttribute('aria-checked')]), [['3m', 'true'], ['y0', 'false'], ['y1', 'false'], ['y2', 'false']]);
    assert.equal(store.gongmunSearch.on, true);
    assert.equal(store.gongmunSearch.rows.length, 2);
    assert.deepEqual(store.gongmunSearch.read, { dir: 'in', from: spanFrom('3m', TODAY), to: TODAY, keyword: '' });
    assert.ok(!doc.getElementById('gmEvidence').classList.contains('hidden'), '작성 쪽의 칸은 그대로 두고 CSS 로 가린다');
  });
  input.value = '올해 보낸 구매 공문 찾아줘';
  input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await waitPosts(9);
  t('"올해 보낸 구매 공문 찾아줘" + Enter — 보낸 공문·올해로 바뀌고 기안함 네 함을 "구매" 로 검색, 상태 줄에 방향·기간·말·건수, 적은 말·푼 것이 저장된다', () => {
    assert.deepEqual(posts.slice(5).map((p) => p.box), ['Finished', 'Requested', 'Rejected', 'Temp']);
    assert.ok(posts.slice(5).every((p) => p.keyword === '구매' && p.from === `${Y}-01-01` && p.to === TODAY), JSON.stringify(posts.at(-1)));
    assert.deepEqual(shownIds(), [OUT1.id]);
    assert.match(stateText(), /^보낸 공문 · 올해 · '구매' · 1건 · \d{2}:\d{2} 읽음$/);
    assert.equal(doc.querySelector('#gmSearchDir [data-dir="out"]').getAttribute('aria-checked'), 'true');
    assert.equal(doc.querySelector('#gmSearchSpan [data-span="y0"]').getAttribute('aria-checked'), 'true');
    assert.equal(doc.querySelector('#gmSearchList .gm-hist-sub').textContent, `완료함 · 연구업무품의서 · ${dot(OUT1.date)}`, '보낸 공문에는 기안자(나)를 적지 않는다');
    assert.deepEqual([store.gongmunSearch.dir, store.gongmunSearch.span, store.gongmunSearch.text, store.gongmunSearch.keyword, store.gongmunSearch.terms], ['out', 'y0', '올해 보낸 구매 공문 찾아줘', '구매', ['구매']]);
  });
  doc.querySelector('#gmSearchDir [data-dir="in"]').click();
  await waitPosts(14);
  t('받은 공문 단추 — 찾을 말·기간은 그대로 두고 결재함을 다시 읽는다', () => {
    assert.deepEqual(posts.slice(9).map((p) => p.box), ['Undecided', 'Progress', 'Decided', 'Reference', 'DecidedRejected']);
    assert.ok(posts.slice(9).every((p) => p.keyword === '구매' && p.from === `${Y}-01-01`));
    assert.deepEqual(shownIds(), [IN1.id]);
    assert.match(stateText(), /^받은 공문 · 올해 · '구매' · 1건/);
  });
  doc.querySelector(`#gmSearchList [data-id="${IN1.id}"] .gm-hist-head`).click();
  t('카드를 누르면 펴져 문서번호·기안자·부서·기안일·완료일과 eclass 에서 열기(문서 보기 창을 새 탭에)', () => {
    const li = doc.querySelector(`#gmSearchList [data-id="${IN1.id}"]`);
    assert.ok(li.classList.contains('open'));
    assert.equal(li.querySelector('.gm-hist-more').textContent, `문서번호${IN1.id}기안자홍길동부서친환경선박연구팀기안일${dot(IN1.date)}완료일${dot(IN1.done)}eclass 에서 열기`);
    const before = calls.tabs.length;
    li.querySelector('[data-act="open"]').click();
    assert.equal(calls.tabs.length, before + 1);
    assert.match(calls.tabs.at(-1).url, new RegExp(`^https://eclass\\.krs\\.co\\.kr/RealEANET/loginbyname\\.aspx\\?ReturnUrl=%2FRealEANET%2FMain%2FDocumentView\\.aspx%3FFORMID%3DKR_EA_Research_Task%26DOCID%3D${IN1.id}`));
  });
  input.value = '지난달 출장 보고';
  doc.getElementById('gmSearchGo').click();
  await waitPosts(19);
  t('"지난달 출장 보고" + 찾기 — 말로 적은 기간은 그 달의 첫날~끝날로 읽고 단추 자리에 "지난달" 이 선다, 서버에는 가장 긴 말, 두 말이 다 든 제목만', () => {
    const d = new Date();
    const lm = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const le = new Date(d.getFullYear(), d.getMonth(), 0);
    assert.ok(posts.slice(14).every((p) => p.keyword === '출장' && p.from === ymd(lm) && p.to === ymd(le)), JSON.stringify(posts.at(-1)));
    assert.equal(doc.querySelectorAll('#gmSearchSpan [data-span][aria-checked="true"]').length, 0);
    assert.equal(doc.querySelector('#gmSearchSpan span.active').textContent, '지난달');
    assert.deepEqual(shownIds(), [IN2.id]);
    assert.match(stateText(), /^받은 공문 · 지난달 · '출장' '보고' · 1건/);
    assert.deepEqual([store.gongmunSearch.span, store.gongmunSearch.from, store.gongmunSearch.to, store.gongmunSearch.label], ['custom', ymd(lm), ymd(le), '지난달']);
  });
  doc.querySelector('#gmSearchSpan [data-span="3m"]').click();
  await waitPosts(24);
  t('기간 단추를 누르면 말로 적은 기간은 버리고 그 기간으로 다시 읽는다(찾을 말은 그대로)', () => {
    assert.ok(posts.slice(19).every((p) => p.from === spanFrom('3m', TODAY) && p.to === TODAY && p.keyword === '출장'));
    assert.equal(doc.querySelector('#gmSearchSpan [data-span="3m"]').getAttribute('aria-checked'), 'true');
    assert.equal(doc.querySelector('#gmSearchSpan span.active'), null);
    assert.deepEqual(shownIds(), [IN2.id]);
  });
  input.value = '없는제목';
  doc.getElementById('gmSearchGo').click();
  await waitPosts(29);
  doc.querySelector('#gmSearchSpan [data-span="y1"]').click();
  await waitPosts(34);
  t('찾은 것이 없으면 기간·말·방향을 적어 말한다 — "…년부터" 에는 "에" 를 겹치지 않는다', () => {
    assert.match(doc.querySelector('#gmSearchList .gm-hist-empty').textContent, /^\d{4}년부터 '없는제목' 이 든 받은 공문이 없습니다\.$/);
  });
  input.value = '지난달 출장 보고';
  doc.getElementById('gmSearchGo').click();
  await waitPosts(39);
  doc.querySelector('#gmSearchSpan [data-span="3m"]').click();
  await waitPosts(44);
  doc.querySelector('#gmKinds [data-kind="purchase"]').click();
  await settle(500);
  t('갈래를 누르면 에이전트가 꺼지고 작성 쪽으로 돌아온다 — 끈 것은 저장되고 갈래는 그대로', () => {
    assert.ok(!doc.getElementById('gongmun').classList.contains('agent'));
    assert.ok(doc.getElementById('gmSearch').hidden);
    assert.equal(doc.querySelector('#gmKinds .gm-kind.active').dataset.kind, 'purchase');
    assert.equal(doc.querySelector('#gmKinds [data-kind="agent"]').getAttribute('aria-pressed'), 'false');
    assert.equal(store.gongmunSearch.on, false);
    assert.equal(store.gongmunKind, 'purchase');
    assert.equal(posts.length, 44, '다시 읽지 않는다');
  });
  const kept = { ...store.gongmunSearch, on: true, at: Date.now() };
  const second = await boot({ mode: 'gongmun', gongmunKind: 'edu', myName: '김거화', gongmunSearch: kept }, { fetchImpl: async () => { throw new Error('offline'); } });
  await settle(100);
  t('켜 두고 닫았으면 에이전트로 열리고, 10분 안의 같은 조건이면 읽지 않고 찾아 둔 것을 보인다 — 적은 말도 그대로', () => {
    const d2 = second.window.document;
    assert.ok(d2.getElementById('gongmun').classList.contains('agent'));
    assert.equal(d2.querySelector('#gmKinds .gm-kind.active').dataset.kind, 'agent');
    assert.equal(second.calls.urls.filter((u) => /DocList/.test(u)).length, 0, '문서함을 읽지 않는다');
    assert.deepEqual([...d2.querySelectorAll('#gmSearchList .gm-hist-item')].map((li) => li.dataset.id), [IN2.id]);
    assert.equal(d2.getElementById('gmSearchText').value, '지난달 출장 보고');
    assert.match(d2.getElementById('gmSearchState').textContent, /^받은 공문 · 최근 3개월 · '출장' '보고' · 1건 · \d{2}:\d{2} 읽음$/);
  });
  await settle(500);
}

console.log('공문 탭 — 구매·교육·출장의 비용을 R&D 과제의 예산(rERP 집행내역의 비목 잔액)과 견준다(2026-10-12 사용자 지정: "구매 또는 공문 작성 시 비용을 R&D 의 연구활동비나 비용을 비교해서 예산이 남아 있는지 … rerp 기능이 연동이 되어 있다면")');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymdOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const now = new Date();
  // 한 해짜리 과제를 한 달 전에 시작 — 오늘이 늘 1차년도(끝난 뒤에도 마지막 차년도가 1차년도)라 검사가 날짜에 흔들리지 않는다.
  const start = ymdOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30));
  const end = ymdOf(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate() - 31));
  const A = 'MW급 10kV 반도체 차단기 개발';
  const B = '선박용 수소 연료전지 추진 시스템 실증';
  const item = (exp, bgt, appr, req = 0) => ({ res: '산업부', resCd: 'R1', exp, item: exp, bgt, appr, req, bal: bgt - appr - req, excluded: exp === '인건비' });
  // 연구활동비 잔액 = 43,700,000 − 승인 19,712,839 − 승인전 148,500 = 23,838,661.
  const budget = { std: '10', items: [item('인건비', 50000000, 20000000), item('연구활동비', 43700000, 19712839, 148500), item('연구재료비', 10000000, 9800000)],
    bgtAmt: 53700000, apprAmt: 29512839, balAmt: 24038661, reqAmt: 148500, rate: 54.95, exclNames: ['인건비'], unbilled: 300000, unbilledCount: 2, balAfter: 23738661, rateAll: 55.6 };
  const at = Date.now() - 60_000;
  const { window } = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    rndBook: { projects: [
      { id: 'p1', name: A, alias: 'SSCB', code: 'RS-2026-0001', lead: '박기도', start, end, years: { 1: {
        budget: [{ id: 'r1', item: '연구활동비', plan: 43700000, used: 19712839, erpKey: 'R1|연구활동비' }],
        erp: { prjNo: '2026-0063-01', anl: 1, prjNm: A, rspr: '박기도', stDt: start, endDt: end, auto: true, linkedAt: at, snap: { at, std: '10', budget, cards: { from: start, to: ymdOf(now), count: 2, amount: 300000 }, error: '' } },
      } } },
      { id: 'p2', name: B, alias: '수소추진', code: 'RS-2026-0002', lead: '홍길동', start, end },
    ] },
    gongmunDraft: { purchase: { draft: { ...blankDraft('purchase'), gist: '34인치 모니터', total: 989000 }, source: { label: '직접 입력' }, project: A } },
  });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  await settle();
  const budgetEl = doc.getElementById('gmBudget');
  t('과제 기본 내용 바로 아래에 예산 줄이 서고, 합계를 rERP 집행내역의 연구활동비(구매 계정의 비목) 잔액과 견준다 — 남으면 보통 글, 금액은 굵게, 툴팁에 셈', () => {
    assert.equal(doc.getElementById('gmProjInfo').nextElementSibling, budgetEl);
    assert.ok(!budgetEl.classList.contains('hidden'));
    assert.ok(!budgetEl.classList.contains('short') && !budgetEl.classList.contains('hint'));
    assert.match(budgetEl.textContent, /^R&D 예산 · 연구활동비 잔액 23,838,661원 → 이번 989,000원 쓰면 22,849,661원 남음 \(집행 45% → 48%\) · rERP \d{2}\.\d{2} \d{2}:\d{2}$/);
    assert.deepEqual([...budgetEl.querySelectorAll('b')].map((b) => b.textContent), ['23,838,661원', '989,000원', '22,849,661원']);
    assert.match(budgetEl.title, /잔액 23,838,661원 = 예산 43,700,000원 − 승인 19,712,839원 − 승인전 148,500원/);
    assert.match(budgetEl.title, /rERP 2026-0063-01/);
    assert.ok(doc.getElementById('gmLimit').classList.contains('hidden'), '1,000만원 이하라 한도 알림은 없다');
  });
  type(field('total'), '30,000,000');
  t('합계가 잔액을 넘으면 붉게 "예산 부족" — 한도 알림과는 따로(한도는 작성을 막고, 예산 줄은 알리기만)', () => {
    assert.ok(budgetEl.classList.contains('short'));
    assert.match(budgetEl.textContent, /^R&D 예산 부족 — 연구활동비 잔액 23,838,661원 < 이번 30,000,000원 · 6,161,339원 모자람 \(집행 45% → 114%\) · rERP /);
    assert.ok(!doc.getElementById('gmLimit').classList.contains('hidden'), '1,000만원 한도에도 걸린다');
  });
  type(field('total'), '');
  t('합계를 비우면 잔액만 보이고 금액을 적으라고 한다', () => {
    assert.ok(!budgetEl.classList.contains('short'));
    assert.match(budgetEl.textContent, /^R&D 예산 · 연구활동비 잔액 23,838,661원 \(집행 45%\) · rERP .* — 금액을 적으면 견줍니다$/);
  });
  type(field('account'), '연구재료비');
  t('계정 칸에 다른 비목을 적으면 그 비목의 rERP 잔액과 견준다', () => {
    assert.match(budgetEl.textContent, /^R&D 예산 · 연구재료비 잔액 200,000원 \(집행 98%\) · rERP /);
  });
  [...doc.querySelectorAll('#gmPick .gm-pick')].find((b) => b.textContent === '수소추진').click();
  await settle();
  t('rERP 를 잇지 않았고 계획도 없는 과제면 흐리게 "예산 정보 없음" — 어디서 넣는지 말한다', () => {
    assert.ok(!budgetEl.classList.contains('hidden'));
    assert.ok(budgetEl.classList.contains('hint') && !budgetEl.classList.contains('short'));
    assert.equal(budgetEl.textContent, 'R&D 예산 정보 없음 — R&D 탭에서 rERP 집행내역을 잇거나 예산 칸에 계획을 적으면 연구재료비 잔액과 견줍니다');
    assert.equal(budgetEl.title, '');
  });
  await settle(500);
}

console.log('공문 탭 — 구매의뢰(구매요청서) 연동: 구매 품의에서 같이 작성(구매의뢰 작성 단추) · 공문 이력 구매 품의 카드의 구매의뢰(2026-10-17 사용자 지정: "우측 하단에 구매의뢰하기 버튼 … 구매할때 같이 작성")');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const Y = ymd(new Date()).slice(0, 4);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const plus = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
  const PROJECT = 'MW급 10kV 반도체 차단기 개발';
  const C = { id: `HER-${Y}-000128`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '차단기 과제 수행을 위한 시험 장비 구매 품의', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(10), done: daysAgo(9), status: '발송', flow: '7' };
  const B = { id: `HER-${Y}-000266`, form: 'KR_Outside_Lecture_Report', formName: '외부강의등 신고서', title: '외부강의등 신고서', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(20), done: daysAgo(20), status: '발송', flow: '7' };
  const items = [{ name: 'LG 34WR50QK 34인치 모니터', spec: '34인치 WQHD', qty: 1, unit: '대', unitPrice: 489000, amount: 489000 }];
  const purchase = { ...blankDraft('purchase', { me: '김거화' }), gist: '34인치 모니터', vendor: '쿠팡', total: 489000, items, use: '연구 자료 검토용', reason: '과제 회의에서 회로도·시험 데이터를 함께 검토할 대화면이 필요함' };
  // 선행 품의 읽기(행위 gongmun.prior — src/gmprior.js): C 는 본문 틀(이 확장의 구매 틀 — 품목 둘·합계 588,000·구매처 쿠팡, Job Id RND00202026)과 첨부 목록(견적서_2.pdf)·내려받기(PDF 바이트)가 있고,
  // D 는 네트워크가 막힌 품의다(문서번호·제목만 넣는 길).
  const { researchPage, attachPage } = await import('./fixtures/gmprior-fixture.mjs');
  const D = { ...C, id: `HER-${Y}-000129`, title: '[SSCB] 수행을 위한 전류 프로브 구매 품의', date: daysAgo(5), done: daysAgo(4) };
  const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);
  const page = (html, type = 'text/html; charset=utf-8', more = {}) => ({ ok: true, status: 200, url: '', headers: { get: (h) => ({ 'content-type': type, ...more })[String(h).toLowerCase()] ?? null }, arrayBuffer: async () => new TextEncoder().encode(html).buffer });
  const lists = [];
  const fetched = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    if (/DocList/.test(u)) lists.push(u);
    fetched.push(u);
    if (u.includes(`DOCID=${C.id}`) && /Forms\/Drafts\/KR_EA_Research_Task\.aspx/.test(u)) return page(researchPage({ title: C.title, job: 'RND00202026' }));
    if (u.includes(`DOCID=${C.id}`) && /CommentAttachmentInfo\.aspx/.test(u)) return page(attachPage([{ id: '574551', name: '견적서_2.pdf', size: '60.68 KB' }]));
    if (/AttachFileDown\.aspx\?AttID=574551&/.test(u)) return { ok: true, status: 200, url: u, headers: { get: (h) => ({ 'content-type': 'application/pdf', 'content-disposition': 'attachment;filename=%ea%b2%ac%ec%a0%81%ec%84%9c_2.pdf' })[String(h).toLowerCase()] ?? null }, arrayBuffer: async () => PDF.buffer };
    throw new Error('offline');
  };
  const { window, store, calls } = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화', gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: PROJECT, alias: 'SSCB', code: 'RND-20-2026', job: 'RND00202026', lead: '박기도', account: '연구활동비' }],
    // 읽어 둔 공문 이력(10분 안 — 목록을 다시 읽지 않는다): 구매 품의 두 줄과 외부강의등 신고서 한 줄(본문은 직급까지 읽어 둔 것).
    gongmunHist: { at: Date.now(), from: '2000-01-01', to: `${Y}-12-31`, span: '3m', rows: [C, D, B], reports: { [B.id]: { rank: '책임연구원', contactTel: '', org: '더브릿지전략컨설팅', fee: 200000, yearTotal: 200000, from: daysAgo(20) } }, notes: [] },
    gongmunDraft: { purchase: { draft: purchase, source: { label: '직접 입력' }, project: PROJECT, notes: [], touched: [] } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const field = (key) => doc.querySelector(`#gongmun [data-key="${key}"]`);
  const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
  const activeKind = () => doc.querySelector('#gmKinds .gm-kind.active').dataset.kind;
  const order = () => doc.getElementById('gmOrder');
  const status = () => doc.getElementById('gmStatus').textContent;
  const card = (id) => doc.querySelector(`#gmHistList [data-id="${id}"]`);
  const pickedProject = () => doc.querySelector('#gmPick .gm-pick[aria-checked="true"]')?.textContent;
  await settle();
  t('구매의뢰 작성 단추는 공문 작성·완료·공문 보기 줄의 네 번째(ghost)이고 구매 갈래에서 보인다 — 아직 구매의뢰 초안이 없어 덮는다는 말은 없다', () => {
    assert.deepEqual([...doc.querySelectorAll('#gongmun .gm-write-row > button')].map((b) => b.id), ['gmWrite', 'gmDone', 'gmShowDoc', 'gmOrder']);
    assert.equal(doc.getElementById('gmDone').textContent, '완료');
    assert.ok(doc.getElementById('gmDone').disabled, '쓰기 전에는 완료를 누를 수 없다');
    assert.equal(order().textContent, '구매의뢰 작성');
    assert.ok(order().classList.contains('ghost'));
    assert.ok(!order().hidden);
    assert.match(order().title, /구매요청서\(총무팀 수신\)/);
    assert.ok(!order().title.includes('덮습니다'));
    assert.equal(lists.length, 0, '읽어 둔 이력이 10분 안이라 목록을 다시 읽지 않는다');
  });
  for (const k of ['edu', 'trip', 'order', 'outside']) {
    doc.querySelector(`#gmKinds [data-kind="${k}"]`).click();
    t(`${k} 갈래에서는 구매의뢰 작성 단추가 숨는다`, () => assert.ok(order().hidden));
  }
  doc.querySelector('#gmKinds [data-kind="purchase"]').click();
  order().click();
  await settle();
  t('구매의뢰 작성을 누르면 구매의뢰 갈래로 가고 구매 초안의 품목 요지·구매처·합계·품목·사유(사업내용)·과제가 옮겨지며 선행 품의 칸은 빈 글이다', () => {
    assert.equal(activeKind(), 'order');
    assert.equal(status(), '구매의뢰서 초안을 구매 품의에서 만들었습니다 — 계정과목·I/O 코드·납품장소를 적고 공문 작성을 누르세요');
    assert.equal(field('gist').value, '34인치 모니터');
    assert.equal(field('vendor').value, '쿠팡');
    assert.equal(field('total').value, '489,000');
    assert.equal(field('sourceDoc').value, '');
    assert.equal(field('sourceTitle').value, '');
    assert.match(field('business').value, /대화면이 필요함/);
    assert.deepEqual([...doc.querySelectorAll('#gmItems .gm-item-name')].map((n) => n.textContent), ['LG 34WR50QK 34인치 모니터']);
    assert.equal(pickedProject(), 'SSCB', '과제도 함께 간다');
    assert.ok(order().hidden, '구매의뢰 갈래에는 단추가 없다');
    assert.ok(field('place'), '납품장소 칸이 펼쳐져 있다');
  });
  t('셈하는 칸(orderAuto) — 수요시기는 오늘+14일, 특기사항은 선행 품의가 없어 해당 없음, 계정과목명은 과제의 계정, 첨부자료 안내문구는 첨부 목록', () => {
    assert.equal(field('demandDate').value, plus(14));
    assert.equal(field('feature').value, '해당 없음');
    assert.equal(field('subjectName').value, '연구활동비');
    assert.match(field('attachNote').value, /견적서 1부/);
  });
  await settle(480);
  t('구매의뢰 초안은 저장되고(touched 는 빈 목록, 과제는 구매 초안의 것) 구매 초안은 그대로 남는다', () => {
    assert.equal(store.gongmunDraft.order.draft.gist, '34인치 모니터');
    assert.deepEqual(store.gongmunDraft.order.touched, []);
    assert.equal(store.gongmunDraft.order.project, PROJECT);
    assert.equal(store.gongmunDraft.order.draft.sourceDoc, '');
    assert.equal(store.gongmunDraft.purchase.draft.gist, '34인치 모니터');
    assert.equal(store.gongmunKind, 'order');
  });
  doc.querySelector('#gmKinds [data-kind="purchase"]').click();
  t('구매 갈래로 돌아오면 단추가 다시 보이고, 이미 있는 구매의뢰 초안을 덮는다고(되돌릴 수 없음) title 에 적는다', () => {
    assert.ok(!order().hidden);
    assert.match(order().title, /덮습니다\(되돌릴 수 없음\)/);
  });
  card(C.id).querySelector('.gm-hist-head').click();
  t('공문 이력의 구매 품의 카드를 펴면 eclass 에서 열기 오른쪽에 구매의뢰 단추가 선다', () => {
    assert.ok(card(C.id).classList.contains('open'));
    assert.deepEqual([...card(C.id).querySelectorAll('.gm-actions button')].map((b) => [b.dataset.act, b.textContent]), [['open', 'eclass 에서 열기'], ['order', '구매의뢰']]);
  });
  doc.getElementById('gmHistAll').click();
  card(B.id).querySelector('.gm-hist-head').click();
  t('외부강의등 신고서 카드에는 구매의뢰 단추가 없다', () => {
    assert.ok(card(B.id).classList.contains('open'));
    assert.deepEqual([...card(B.id).querySelectorAll('.gm-actions button')].map((b) => b.dataset.act), ['open']);
  });
  doc.getElementById('gmHistAll').click();
  card(C.id).querySelector('.gm-hist-head').click();
  const logBefore = (store.activityLog || []).length;
  card(C.id).querySelector('[data-act="order"]').click();
  await settle(120);
  t('구매의뢰를 누르면 행위 gongmun.prior 가 그 품의의 본문 틀·첨부 목록·첨부를 eclass 에서 읽어(2026-10-17 "이것도 명세서를 만든 다음에 러너로") 품목·합계·구매처·사업내용·계정과목명·선행 품의 칸을 채우고 Job Id 로 과제를 고른다', () => {
    assert.equal(activeKind(), 'order');
    assert.ok(fetched.some((u) => /Forms\/Drafts\/KR_EA_Research_Task\.aspx/.test(u) && u.includes(`DOCID=${C.id}`)), '본문 틀을 읽는다');
    assert.ok(fetched.some((u) => /CommentAttachmentInfo\.aspx/.test(u) && u.includes(`DOCID=${C.id}`)), '첨부 목록을 읽는다');
    assert.ok(fetched.some((u) => /AttachFileDown\.aspx\?AttID=574551&/.test(u) && /View=0/.test(u)), '첨부를 내려받는다');
    assert.equal(field('sourceDoc').value, C.id);
    assert.equal(field('sourceTitle').value, C.title);
    assert.equal(field('gist').value, 'LG 34WR50QK 34인치 모니터 외 1건', '품목 요지는 본문의 품목에서');
    assert.equal(field('vendor').value, '쿠팡');
    assert.equal(field('total').value, '588,000', '합계는 본문의 구매금액');
    assert.equal(field('business').value, '과제 회의에서 회로도·시험 데이터를 함께 검토할 대화면이 필요함 (용도: 연구 자료 검토용)');
    assert.equal(field('subjectName').value, '연구활동비(연구실운용비)', '계정과목명은 그 품의의 구매계정');
    assert.equal(field('feature').value, `연구업무추진품의 ${C.id}(${C.title}) 승인에 따른 구매 요청`);
    assert.equal(field('attachNote').value, '1. 견적서 1부.');
    assert.deepEqual([...doc.querySelectorAll('#gmItems .gm-item-name')].map((n) => n.textContent), ['LG 34WR50QK 34인치 모니터', '모니터암']);
    assert.equal(pickedProject(), 'SSCB', 'Job Id 가 같은 과제');
    assert.match(doc.getElementById('gmSource').textContent, /선행 품의 · HER-\d{4}-000128 · .* · 견적서_2\.pdf/);
    assert.match(doc.getElementById('gmSource').textContent, /첨부 · 견적서/);
    assert.equal(status(), `구매의뢰서 초안을 선행 품의 ${C.id}(${C.title})의 본문과 첨부으로 만들었습니다 — 계정과목·I/O 코드·납품장소를 확인하고 공문 작성을 누르세요`);
  });
  await settle(480);
  t('그 초안도 저장된다 — 선행 품의 문서번호·과제와 함께(첨부 파일은 저장하지 않는다). 활동 로그는 디스패처의 한 줄(품목·첨부·과제 수)', () => {
    const line = (store.activityLog || []).slice(logBefore).find((l) => /선행 품의 읽기/.test(l.text || ''));
    assert.ok(line && line.ok, '활동 로그 한 줄(디스패처)');
    assert.match(line.text, /선행 품의 읽기 · HER-\d{4}-000128 · .* · 품목 2건 · 첨부 1개 · 과제 MW급 10kV 반도체 차단기 개발/);
    assert.equal(store.gongmunDraft.order.draft.sourceDoc, C.id);
    assert.equal(store.gongmunDraft.order.draft.sourceTitle, C.title);
    assert.equal(store.gongmunDraft.order.project, PROJECT);
    assert.deepEqual(store.gongmunDraft.order.draft.attach, [{ label: '견적서', files: ['견적서_2.pdf'], original: true }]);
    assert.ok(!('files' in store.gongmunDraft.order) || !store.gongmunDraft.order.files?.length);
  });
  doc.querySelector('#gmKinds [data-kind="purchase"]').click();
  if (!card(D.id).classList.contains('open')) card(D.id).querySelector('.gm-hist-head').click();
  card(D.id).querySelector('[data-act="order"]').click();
  await settle(120);
  t('읽지 못하는 품의(네트워크 막힘)는 문서번호·제목만 선행 품의 칸에 넣고 왜 못 읽었는지 적는다 — 과제는 구매 초안의 것', () => {
    assert.equal(activeKind(), 'order');
    assert.equal(field('sourceDoc').value, D.id);
    assert.equal(field('sourceTitle').value, D.title);
    assert.equal(field('gist').value, '');
    assert.equal(field('feature').value, `연구업무추진품의 ${D.id}(${D.title}) 승인에 따른 구매 요청`);
    assert.equal(pickedProject(), 'SSCB');
    assert.match(status(), new RegExp(`^선행 품의 ${D.id} 를 읽지 못해\\(.+\\) 문서번호·제목만 넣었습니다`));
  });
  await settle(500);
}

console.log('공문 탭 — 임시보관 공문 삭제(2026-10-27 사용자 지정: "삭제 기능이 없다.. 임시공문 작성 중인것도 삭제 같이"): 공문 이력의 임시보관 카드 삭제(두 번 누름)와 작성 취소가 eclass 임시보관함에서 지운다');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const { listPage } = await import('./fixtures/gmlist-fixture.mjs');
  const pad2 = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const TODAY = ymd(new Date());
  const Y = TODAY.slice(0, 4);
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
  const PROJECT = 'MW급 10kV 반도체 차단기 개발';
  // 공문 이력에 읽어 둔 것: 임시보관(문서작성중) T 와 완료된 외부강의등 신고서 R. 임시보관함(서버)에는 T 와, 쓰다가 취소할 새 창의 문서 W(오늘)가 있다.
  const T = { id: `HER-${Y}-000751`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: 'SSCB 연구개발과제 수행을 위한 온라인교육 품의', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(1), status: '문서작성중', flow: '1', box: 'temp' };
  const R = { id: `HER-${Y}-000266`, form: 'KR_Outside_Lecture_Report', formName: '외부강의등 신고서', title: '외부강의등 신고서', name: '김거화', dept: '수소전기추진연구팀', date: daysAgo(20), done: daysAgo(20), status: '발송', flow: '7', box: 'finished' };
  const W = { id: `HER-${Y}-000752`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title: '', name: '김거화', dept: '수소전기추진연구팀', date: TODAY, status: '문서작성중', flow: '1' };
  // 임시보관함 흉내 — 검색은 작성일로 거르고, 문서삭제는 켠 체크박스(ctlNN)가 가리키는 마지막으로 그린 쪽의 줄을 지운다(test/gmdelete.test.mjs 와 같은 꼴).
  const temp = [T, W];
  const sent = [];
  let shown = [];
  let filtered = temp;
  const page = (html) => ({ ok: true, status: 200, url: '', headers: { get: (h) => (String(h).toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : null) }, arrayBuffer: async () => new TextEncoder().encode(html).buffer });
  const render = (list) => { shown = list.slice(0, 10); return page(listPage({ rows: shown, count: list.length, dateType: '작성일' })); };
  const fetchImpl = async (url, init = {}) => {
    if (!/\/RealEANet\/AppBoard\/DocListTemp\.aspx/.test(String(url))) throw new Error('offline');
    if (init.method !== 'POST') { sent.push({ target: 'GET' }); filtered = temp; return render(temp); }
    const body = new URLSearchParams(init.body);
    const target = String(body.get('__EVENTTARGET')).split('$').pop();
    const checked = [...body.keys()].filter((k) => k.endsWith('$chkRow'));
    sent.push({ target, from: body.get('ctl00$ContentPlaceHolder1$SearchBar$dtpBeginningDate'), to: body.get('ctl00$ContentPlaceHolder1$SearchBar$dtpClosingDate'), checked });
    if (target === 'btnSearch') { filtered = temp.filter((r) => r.date >= sent.at(-1).from && r.date <= sent.at(-1).to); return render(filtered); }
    if (target === 'lbtnDocumentDelete') {
      for (const k of checked) { const hit = shown[+k.match(/ctl(\d+)\$chkRow$/)[1] - 1]; if (hit) temp.splice(temp.indexOf(hit), 1); }
      filtered = filtered.filter((r) => temp.includes(r));
      return render(filtered);
    }
    throw new Error(`모르는 포스트백 ${target}`);
  };
  const purchase = { ...blankDraft('purchase', { me: '김거화' }), gist: '온라인 강의', vendor: '인프런', total: 99000, items: [{ name: '온라인 강의', qty: 1, unitPrice: 99000, amount: 99000 }], use: '연구 역량', reason: '과제 수행에 필요한 기술 습득' };
  const { window, store } = await boot({
    mode: 'gongmun', gongmunKind: 'purchase', myName: '김거화', gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: PROJECT, alias: 'SSCB', code: 'RND-20-2026', job: 'RND00202026', lead: '박기도' }],
    // 읽어 둔 공문 이력(10분 안 — 목록을 다시 읽지 않는다).
    gongmunHist: { at: Date.now(), from: '2000-01-01', to: `${Y}-12-31`, span: '3m', rows: [T, R], reports: {}, notes: [] },
    gongmunDraft: { purchase: { draft: purchase, source: { label: '직접 입력' }, project: PROJECT, notes: [], touched: [] } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  const card = (id) => doc.querySelector(`#gmHistList [data-id="${id}"]`);
  const del = () => card(T.id)?.querySelector('[data-act="del"]');
  const status = () => doc.getElementById('gmStatus').textContent;
  const targets = () => sent.map((s) => s.target);
  await settle();
  doc.getElementById('gmHistAll').click();   // 전체 — 구매 갈래가 아닌 교육 품의·신고서도 보이게
  card(R.id).querySelector('.gm-hist-head').click();
  t('완료된 공문 카드에는 삭제가 없다(eclass 가 지우지 못하게 한다) — eclass 에서 열기만', () => {
    assert.deepEqual([...card(R.id).querySelectorAll('.gm-actions button')].map((b) => b.dataset.act), ['open']);
  });
  card(T.id).querySelector('.gm-hist-head').click();
  t('임시보관(문서작성중) 카드를 펴면 eclass 에서 열기 옆에 붉은 삭제 — 두 번 누르기', () => {
    assert.deepEqual([...card(T.id).querySelectorAll('.gm-actions button')].map((b) => [b.dataset.act, b.textContent]), [['open', 'eclass 에서 열기'], ['del', '삭제']]);
    assert.ok(del().classList.contains('gm-hist-del') && !del().classList.contains('armed'));
    assert.match(del().title, /두 번 누르기/);
  });
  del().click();
  await settle();
  t('한 번 누르면 붉게 채워지고 아무것도 보내지 않는다', () => {
    assert.ok(del().classList.contains('armed'));
    assert.match(del().title, /^한 번 더 누르면/);
    assert.deepEqual(sent, []);
  });
  const logBefore = (store.activityLog || []).length;
  del().click();
  for (let i = 0; i < 40 && !/지웠습니다|지우지 못했습니다/.test(status()); i++) await settle(25);
  t('다시 누르면 행위 gongmun.delete — 임시보관함을 그 작성일로 검색해 그 줄의 체크박스 하나만 켠 문서삭제, 다시 읽어 확인. 카드는 빠지고 상태 줄·활동 로그 한 줄', () => {
    assert.deepEqual(targets(), ['GET', 'btnSearch', 'lbtnDocumentDelete', 'GET', 'btnSearch']);
    assert.deepEqual([sent[1].from, sent[1].to], [T.date, T.date]);
    assert.deepEqual(sent[2].checked, ['ctl00$ContentPlaceHolder1$grdDocList$grdDocList$ctl01$chkRow']);
    assert.deepEqual(temp.map((r) => r.id), [W.id], 'T 만 지웠다');
    assert.equal(card(T.id), null);
    assert.equal(status(), `임시보관 공문을 지웠습니다 — ${T.id} · ${T.title}`);
    const line = (store.activityLog || []).slice(logBefore).find((l) => /임시보관 공문 삭제/.test(l.text || ''));
    assert.ok(line && line.ok, '활동 로그 한 줄(디스패처)');
    assert.equal(line.text, `임시보관 공문 삭제 · ${T.id} · ${T.title}`);
  });
  await settle(480);
  t('공문 이력 저장에서도 빠진다', () => assert.deepEqual(store.gongmunHist.rows.map((r) => r.id), [R.id]));

  // 작성 취소 — 새 창이 문서번호(W)를 받은 뒤 과제 고르기에서 걸려 있을 때 취소를 누른다. 탭을 닫으면 걸려 있던 호출이 실패한다.
  let release = null;
  const removed = [];
  window.chrome.tabs.create = async () => ({ id: 88 });
  window.chrome.tabs.remove = async (id) => { removed.push(id); release?.(); };
  window.chrome.scripting.executeScript = async ({ func }) => {
    if (func.name === 'pageProbe') return [{ frameId: 0, result: { toolbar: true, ready: true } }, { frameId: 3, result: { form: true, ready: true, docId: W.id } }];
    if (func.name === 'pageJob') { await new Promise((r) => { release = r; }); throw new Error('탭이 닫혔습니다'); }
    return [{ result: null }];
  };
  sent.length = 0;
  doc.getElementById('gmWrite').click();
  for (let i = 0; i < 80 && !release; i++) await settle(50);
  t('쓰는 동안(창이 문서번호를 받고 과제를 고르는 중) 가운데 단추는 작성 취소', () => {
    assert.ok(release, '과제 고르기까지 왔다');
    assert.equal(doc.getElementById('gmDone').textContent, '작성 취소');
  });
  doc.getElementById('gmDone').click();
  for (let i = 0; i < 60 && !/지웠습니다|지우지 못했습니다/.test(status()); i++) await settle(25);
  t('작성 취소를 누르면 창을 닫고, 그 창이 받은 문서번호(문서작성중)를 오늘 날짜로 임시보관함에서 함께 지운다', () => {
    assert.ok(removed.includes(88), '쓰던 창을 닫는다');
    assert.deepEqual(targets(), ['GET', 'btnSearch', 'lbtnDocumentDelete', 'GET', 'btnSearch']);
    assert.deepEqual([sent[1].from, sent[1].to], [TODAY, TODAY]);
    assert.deepEqual(temp, [], 'W 도 지웠다');
    assert.equal(status(), `공문 작성을 취소했습니다 — 쓰던 창을 닫았습니다. eclass 임시보관함의 ${W.id}(문서작성중)도 지웠습니다.`);
    assert.equal(doc.getElementById('gmDone').textContent, '완료');
  });
  await settle(500);
}

console.log('공문 탭 — 자문 갈래의 작성 카드 탭은 자문 내역 · 메일 · 공문작성 · 읽은 내용(2026-12-14 사용자 지정: "자문 내역 으로 두고, 메일 그리고 공문작성 탭을 각각 넣어줘") · 자문 단추에 결재 중인 자문 품의 수("자문탭에는 진행 중인 자문건 수를 넣어줘")');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const Y = new Date().getFullYear();
  const day = `${Y}-01-05`;
  const row = (id, title, status, extra = {}) => ({ id: `HER-${Y}-${id}`, form: 'KR_EA_Research_Task', formName: '연구업무품의서', title, name: '김거화', dept: '수소전기추진연구팀', date: day, status, ...extra });
  const { window } = await boot({
    mode: 'gongmun', gongmunKind: 'consult', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunView: { tab: 'draft', evidenceOpen: true, workspaceOpen: true },
    gongmunDraft: { consult: { draft: { ...blankDraft('consult'), subject: '절연 설계 검토\n냉각 구조 검토', method: '서면', place: '부산 회의실' }, source: { label: '직접 입력' } } },
    // 읽어 둔 공문 이력 — 자문 품의 셋(결재 중 둘 · 완료 하나)과 결재 중인 구매 품의 하나.
    gongmunHist: { at: Date.now(), from: `${Y}-01-01`, to: `${Y}-12-31`, span: 'y0', notes: [], reports: {}, rows: [
      row('000901', '차단기 과제 수행을 위한 전문가 자문 품의', '진행', { box: 'requested', flow: '3' }),
      row('000902', 'SSCB 수행을 위한 전문가 자문 품의', '진행', { box: 'requested', flow: '3' }),
      row('000903', '지난 전문가 자문 품의', '발송', { box: 'finished', flow: '7' }),
      row('000904', '시험 장비 구매 품의', '진행', { box: 'requested', flow: '3' }),
    ] },
  });
  const doc = window.document;
  const settle = (ms = 30) => new Promise((r) => setTimeout(r, ms));
  await settle();
  const tabs = () => [...doc.querySelectorAll('#gmViewTabs [data-gm-view]')].filter((b) => !b.hidden).map((b) => b.textContent);
  const kindBtn = (k) => doc.querySelector(`#gmKinds [data-kind="${k}"]`);
  t('자문 갈래 — 탭 글자가 자문 내역 · 공문작성 이고 메일 탭이 선다(차례는 sidepanel.css 의 .with-mail), 따로 선 메일 칸은 없다', () => {
    // 자문위원·자문 파일 탭도 선다(같은 날 "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아") — 보이는 차례는 sidepanel.css 의 .with-consult.
    assert.deepEqual(tabs(), ['공문작성', '자문 내역', '자문위원', '자문 파일', '메일', '읽은 내용']);
    assert.ok(doc.getElementById('gmViewTabs').classList.contains('with-consult'));
    assert.ok(doc.getElementById('gmViewTabs').classList.contains('with-mail'));
    assert.equal(doc.getElementById('gmMailBox'), null);
    assert.ok(doc.getElementById('gmMail').hidden, '고르기 전에는 메일 패널이 숨어 있다');
  });
  doc.getElementById('gmViewMail').click();
  await settle();
  t('메일 탭을 누르면 메일 패널 — 제목·본문을 자문 내역(주제 두 건·서면)과 공문 설정·내 이름으로 채운다', () => {
    assert.equal(doc.getElementById('gmViewMail').getAttribute('aria-selected'), 'true');
    assert.ok(!doc.getElementById('gmMail').hidden);
    assert.ok(doc.getElementById('gmDraft').hidden);
    assert.equal(doc.getElementById('gmMailSubject').value, '[서면 자문 요청] 절연 설계 검토 외 1건');
    assert.match(doc.getElementById('gmMailBody').value, /^수신자 제위\n\n안녕하십니까\. 한국선급 수소전기추진연구팀 김거화입니다\./);
    assert.match(doc.getElementById('gmMailBody').value, /서면 자문을 요청드립니다\./);
    assert.match(doc.getElementById('gmMailBody').value, /1\. 자문 주제\n {3}\[자문1\] 절연 설계 검토\n {3}\[자문2\] 냉각 구조 검토\n[\s\S]*3\. 자문 방식 및 비용: 서면\(1건당 20만원\)\n/);
    assert.match(doc.getElementById('gmMailNeed').textContent, /받는 사람 메일 주소/);
  });
  await ta('자문 메일 템플릿의 제목과 본문을 고쳐 미리 보고 취소하면 작성 중인 메일이 그대로 남는다', async () => {
    const field = (id) => doc.getElementById(id);
    const subject = field('gmMailSubject').value;
    const body = field('gmMailBody').value;
    field('gmMailTplOpen').click();
    await settle();
    assert.ok(field('gmMailTplSubject').value.includes('{자문주제요약}'));
    assert.ok(field('gmMailTplBody').value.includes('1. 자문 주제\n{검토요청문건표}'));
    assert.ok(field('gmMailTplSave'));
    const edit = (id, value) => {
      const input = field(id);
      input.value = value;
      input.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    edit('gmMailTplSubject', '[검토] {자문주제요약}');
    edit('gmMailTplBody', '검토할 문건\n{자문주제목록}');
    field('gmMailTplPreview').click();
    await settle();
    assert.equal(field('gmMailTplResultSubject').textContent, '[검토] 절연 설계 검토 외 1건');
    assert.match(field('gmMailTplResultBody').textContent, /^검토할 문건\n\s*\[자문1\] 절연 설계 검토\n\s*\[자문2\] 냉각 구조 검토/);
    field('gmMailTplCancel').click();
    await settle();
    assert.equal(field('gmMailSubject').value, subject);
    assert.equal(field('gmMailBody').value, body);
  });
  t('자문 단추에 결재 중인 자문 품의 수(2) — 완료된 자문·다른 갈래의 결재 중 품의는 세지 않는다', () => {
    assert.equal(kindBtn('consult').querySelector('.gm-kind-count')?.textContent, '2');
    assert.match(kindBtn('consult').title, /결재 중 2건/);
    assert.equal(kindBtn('purchase').querySelector('.gm-kind-count'), null);
  });
  kindBtn('purchase').click();
  await settle();
  t('구매 갈래 — 메일 탭이 숨고 탭 글자는 공문 · 작성 내용 · 읽은 내용으로 돌아온다(초안이 없어 작성 카드는 숨는다)', () => {
    assert.ok(doc.getElementById('gmViewMail').hidden);
    assert.ok(!doc.getElementById('gmViewTabs').classList.contains('with-mail'));
    assert.ok(doc.getElementById('gmViewExperts').hidden && doc.getElementById('gmViewWorks').hidden, '자문위원·자문 파일 탭도 숨는다');
    assert.ok(!doc.getElementById('gmViewTabs').classList.contains('with-consult'));
    assert.equal(doc.getElementById('gmViewDoc').textContent, '공문');
    assert.equal(doc.getElementById('gmViewDraft').textContent, '작성 내용');
    assert.equal(kindBtn('consult').querySelector('.gm-kind-count')?.textContent, '2', '갈래를 바꿔 다시 그려도 수가 남는다');
  });
  kindBtn('consult').click();
  await settle();
  t('자문으로 돌아오면 메일 탭이 다시 선다', () => assert.ok(!doc.getElementById('gmViewMail').hidden));
  await settle(500);
}

{
  const { blankDraft } = await import('../src/gongmun.js');
  const works = Array.from({ length: 4 }, (_, i) => ({ id: 'w' + (i + 1), topic: '주제 ' + (i + 1), manual: true }));
  const experts = Array.from({ length: 8 }, (_, i) => ({
    id: 'e' + (i + 5), name: '위원' + (i + 1), org: '연구기관' + (i + 1), title: '직급' + (i + 1),
    works: works.slice(0, i === 7 ? 3 : 4).map((w) => w.id),
  }));
  const cases = experts.flatMap((e) => e.works.map((id) => ({ name: e.name, topic: works.find((w) => w.id === id).topic })));
  const names = experts.map((e) => e.name).join(' · ');
  const saved = '직접 작성한 문단\n    (4) 자문위원 : ' + names + '\n    (5) 자 문 료 : 6,200,000원 (건당 200,000원 × 31건)';
  const { window } = await boot({
    mode: 'gongmun', gongmunKind: 'consult', myName: '김거화',
    gongmunPreset: { dept: '수소전기추진연구팀' },
    gongmunDraft: { consult: {
      draft: { ...blankDraft('consult'), method: '서면', expert: names, affiliation: '', cases, unit: 200000, fee: 6200000 },
      body: saved, touched: ['affiliation', 'cases'], consult: { edited: true, seq: 12, works, experts, files: [] },
    } },
  });
  const $ = (id) => window.document.getElementById(id);
  await new Promise((r) => setTimeout(r, 100));
  t('이전에 저장한 공문에서 8명의 이름에 소속·직급을 채우고 공문은 31건, 단체 메일은 건당 금액만 쓴다', () => {
    assert.equal($('gmBody').value, saved.replace(names, experts.map((e) => e.name + '(' + e.org + ' ' + e.title + ')').join(' · ')));
    assert.match($('gmMailBody').value, /3\. 자문 방식 및 비용: 서면\(1건당 20만원\)/);
    assert.doesNotMatch($('gmMailBody').value, /31건|6,200,000|직급/);
  });
}

console.log('공문 탭 — 자문위원 탭·자문 파일 탭(2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아 … 어떤 파일에 대한 자문인지.. 병합해서 한건으로 할건지 비용은 얼마로 할건지.. 넣고 자문위원도 복사해서 붙여 넣거나 … 어떤 자문을 할건지 선택") — 두 탭에서 지은 자문 건 표가 자문 내역·메일·공문·첨부로 간다');
{
  const { blankDraft } = await import('../src/gongmun.js');
  const { buildZip } = await import('../src/zip.js');
  const asked = [];
  const fetchImpl = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) throw new Error('offline');
    const body = JSON.parse(init.body);
    const props = Object.keys(body.output_config.format.schema.properties);
    asked.push({ props, input: JSON.stringify(body.messages[0].content) });
    const record = props.includes('parts')
      ? { docType: 'other', cases: [{ name: '백준식', org: 'HD한국조선해양', title: '팀장', email: 'bjs@hd.com' }, { name: '전현진', org: '현대글로비스', title: '책임', email: 'jhj@glovis.net' }], summary: '자문위원 명단 2명' }
      : { reason: '과제의 화재 안전 기준 수립에 외부 전문가의 검토가 필요함', purpose: '보고서 검토' };
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(record) }] }) };
  };
  const { window, store } = await boot({
    mode: 'gongmun', gongmunKind: 'consult', apiKey: 'sk-ant-test', myName: '김거화',
    gongmunPreset: { dept: '연구본부 수소전기추진연구팀', head: '노길태' },
    gongmunProjects: [{ name: 'MVDC 차단기 개발', alias: '차단기 과제', code: 'RND-20-2026', lead: '박기도', about: '', content: 'MVDC 선내 전력망용 전력변환기 설계·시험', account: '' }],
    gongmunView: { tab: 'draft', evidenceOpen: true, workspaceOpen: true },
    gongmunDraft: { consult: {
      draft: { ...blankDraft('consult'), method: '서면', place: '서면', from: '2026-12-14', to: '2026-12-18', unit: 200000, purpose: '보고서 검토', reason: '검토가 필요함', cases: [] },
      project: 'MVDC 차단기 개발', source: { label: '직접 입력' }, touched: [],
    } },
  }, { fetchImpl });
  const doc = window.document;
  const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  await settle();
  const $ = (id) => doc.getElementById(id);
  const type = (node, value, kind = 'input') => { node.value = value; node.dispatchEvent(new window.Event(kind, { bubbles: true })); };
  $('gmViewWorks').click();
  await settle();
  t('자문 파일 탭을 누르면 그 패널 — 넣는 곳과 건 0건', () => {
    assert.equal($('gmViewWorks').getAttribute('aria-selected'), 'true');
    assert.ok(!$('gmWorks').hidden && $('gmExperts').hidden && $('gmDraft').hidden);
    assert.match($('gmWorks').textContent, /자문 받을 파일을 넣으세요/);
    assert.equal($('gmWorks').querySelector('[data-count="works"]').textContent, '자문 건 0건');
  });
  // ZIP 을 자문 파일 탭에 놓는다 — 참고 문서로 읽히지 않고(읽기 0번) 이 탭의 파일이 된다.
  const zip = buildZip([{ name: '화재 위험성 평가 보고서.pdf', data: '%PDF a' }, { name: '소화 설비 검토 보고서.pdf', data: '%PDF b' }, { name: '자문 의견서 작성양식.hwp', data: 'hwp' }]);
  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [{ name: '전기차화재 자문보고서 및 작성양식.zip', type: 'application/x-zip-compressed', size: zip.length, arrayBuffer: async () => zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) }] } });
  $('gmWorks').dispatchEvent(drop);
  await settle(120);
  t('ZIP을 놓으면 공문에 자문 대상 보고서와 자문의견서의 부수를 표시하고 문서 읽기는 부르지 않는다', () => {
    assert.ok(drop.defaultPrevented);
    assert.equal(asked.length, 0, '자문 파일은 읽지 않는다');
    assert.deepEqual([...$('gmWorks').querySelectorAll('.gmc-works [data-f="report"]')].map((n) => n.value), ['화재 위험성 평가 보고서', '소화 설비 검토 보고서']);
    assert.equal($('gmWorks').querySelectorAll('.gmc-file').length, 3);
    assert.match($('gmBody').value, /※ 첨 부\n {4}1\. 자문 대상 보고서 2부\.\n {4}2\. 자문의견서 1부\. {2}끝\./);
    assert.doesNotMatch($('gmBody').value, /자문 의뢰서|전기차화재 자문보고서 및 작성양식/);
    assert.match($('gmEvidenceCount').textContent, /첨부 2종/);
  });
  t('자문위원을 정하기 전에도 주제와 내역이 비면 보고서 두 건의 제목으로 메일을 채운다', () => {
    assert.equal($('gmMailSubject').value, '[서면 자문 요청] 화재 위험성 평가 보고서 외 1건');
    assert.match($('gmMailBody').value, /1\. 자문 주제\n {3}\[자문1\] 화재 위험성 평가 보고서\n {3}\[자문2\] 소화 설비 검토 보고서\n2\. 자문 일자/);
    assert.doesNotMatch($('gmMailNeed').textContent, /자문주제/);
  });
  t('메일 본문에 실제로 붙일 ZIP의 용도별 내역과 고정 지급 서류를 한 번씩 표시한다', () => {
    const body = $('gmMailBody').value;
    assert.match(body, /\[첨부파일 목록\]\n1\) 전기차화재 자문보고서 및 작성양식\.zip\n\s*자문대상 2개 · 자문의견서 양식 1개\n2\) 자문료 지급 서류 — 자문비_지급서류_및_전문가_이력서\.docx/);
    assert.doesNotMatch(body, /\{첨부파일목록\}|자문 의뢰서 1부/);
  });
  const topic = $('gmWorks').querySelector('.gmc-works [data-f="topic"]');
  type(topic, '화');
  type(topic, '화재 위험성 검토');
  t('자문 내역은 마지막 입력까지 메일에 반영하고 내역이 없는 건은 보고서 제목을 유지한다', () => {
    assert.equal($('gmMailSubject').value, '[서면 자문 요청] 화재 위험성 검토 외 1건');
    assert.match($('gmMailBody').value, /\[자문1\] 화재 위험성 검토\n {3}\[자문2\] 소화 설비 검토 보고서\n/);
  });
  type(doc.querySelector('#gongmun [data-key="subject"]'), '전기차 화재 보고서 검토');
  // 자문위원 탭 — 명단을 붙여 넣는다(탭 단추에 초점이 있다). 참고 문서가 아니라 이 탭이 받는다.
  $('gmViewExperts').click();
  await settle();
  const paste = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(paste, 'clipboardData', { value: { files: [], getData: (k) => (k === 'text/plain' ? '백준식\tHD한국조선해양\t팀장\tbjs@hd.com\n전현진\t현대글로비스\t책임\tjhj@glovis.net' : '') } });
  $('gmViewExperts').dispatchEvent(paste);
  for (let i = 0; i < 40 && $('gmExperts').querySelectorAll('.gmc-experts li').length < 2; i++) await settle(50);
  t('자문위원 탭에 붙여 넣은 명단은 자문위원으로 — 문서 읽기 작업을 그 글만으로 한 번 부르고, 참고 문서(초안의 다른 칸)는 다시 읽지 않는다', () => {
    assert.ok(paste.defaultPrevented);
    assert.equal(asked.filter((a) => a.props.includes('parts')).length, 1);
    assert.match(asked[0].input, /백준식\\tHD한국조선해양/);
    assert.deepEqual([...$('gmExperts').querySelectorAll('.gmc-experts [data-f="name"]')].map((n) => n.value), ['백준식', '전현진']);
    assert.equal(doc.querySelector('#gongmun [data-key="subject"]').value, '전기차 화재 보고서 검토', '자문 주제는 그대로');
    assert.equal(doc.querySelector('#gongmun [data-key="expert"]').value, '백준식 · 전현진', '자문위원 칸에 명단을 표시한다');
    assert.match($('gmBody').value, /자문 개요[\s\S]*자문위원 : 백준식\(HD한국조선해양 팀장\) · 전현진\(현대글로비스 책임\)\n/);
    assert.match($('gmCases').textContent, /자문 건 0건/);
    assert.equal($('gmMailTo').value, 'bjs@hd.com, jhj@glovis.net');
    assert.equal($('gmMailAssignments').querySelector('table'), null, '문건을 맡기기 전에는 메일에 검토요청 문건 표가 없다');
    assert.equal($('gmStatus').textContent, '', '참고 문서의 상태 줄은 조용하다');
  });
  // 건 1 은 백준식만, 건 2 는 모두에게 — 표 3줄 · 건당 200,000원
  $('gmExperts').querySelector('.gmc-experts li [data-act="pick"]').click();
  await settle();
  t('한 명에게만 한 건을 맡기면 그 한 건의 자문료만 합산하고 메일 수신자는 두 명을 유지한다', () => {
    assert.match($('gmCases').textContent, /자문 건 1건전체 예산 200,000원/);
    assert.match($('gmBody').value, /자문 내용 \(1건, 세부내역 첨부\)/);
    assert.equal($('gmBodyTables').querySelector('tr:last-child').lastElementChild.textContent, '200,000원');
    assert.equal($('gmMailTo').value, 'bjs@hd.com, jhj@glovis.net');
  });
  $('gmExperts').querySelectorAll('[data-act="all"]')[1].click();
  await settle();
  t('맡을 건을 고르면 자문 건 표(자문위원 × 건)가 자문 내역 탭의 표·전체 예산·공문 본문의 표·메일 받는 사람으로 간다', () => {
    assert.deepEqual([...doc.querySelectorAll('#gmCases .gm-cases-list li')].map((li) => [li.querySelector('.gm-case-name').textContent, li.querySelector('.gm-case-report')?.textContent || '']),
      [['백준식', '화재 위험성 평가 보고서'], ['백준식', '소화 설비 검토 보고서'], ['전현진', '소화 설비 검토 보고서']]);
    assert.match($('gmCases').textContent, /자문 건 3건전체 예산 600,000원/);
    assert.match($('gmBody').value, /자문위원 : 백준식\(HD한국조선해양 팀장\) · 전현진\(현대글로비스 책임\)\n/);
    assert.equal(doc.querySelector('#gongmun [data-key="fee"]').value, '600,000');
    // 본문 표는 위원마다 한 줄(2026-12-19 사용자 지정: "공문 내용에 자문 세부내역을 넣지 말고 저건 PDF 첨부파일로 넣도록 하고 각 위원별 자문 건수 및 비용/소속/직위 정도만
    // 테이블로") — 위원 × 대상 보고서는 ※ 첨부 맨 앞의 자문 세부내역 PDF 로 간다.
    const rows = [...doc.querySelectorAll('#gmBodyTables tr')].map((tr) => [...tr.cells].map((c) => c.textContent.trim()));
    assert.deepEqual(rows, [
      ['연번', '자문위원', '소속', '직위', '자문 건수', '자문료'],
      ['1', '백준식', 'HD한국조선해양', '팀장', '2건', '400,000원'],
      ['2', '전현진', '현대글로비스', '책임', '1건', '200,000원'],
      ['합계', '', '', '', '3건', '600,000원'],
    ]);
    assert.doesNotMatch($('gmBody').value, /소화 설비 검토 보고서/);
    assert.match($('gmBody').value, /※ 첨 부\n {4}1\. 자문 세부내역 1부\.\n {4}2\. 자문 대상 보고서 2부\./);
    assert.equal($('gmMailTo').value, 'bjs@hd.com, jhj@glovis.net');
    assert.equal($('gmMailSubject').value, '[서면 자문 요청] 전기차 화재 보고서 검토', '자문위원에게 건을 맡겨도 직접 입력한 주제가 우선이다');
    assert.match($('gmMailBody').value, /1\. 자문 주제\n\{검토요청문건표\}\n2\. 자문 일자/);
    // 자문 파일 탭에 올린 ZIP 은 메일의 첨부 목록에도 선다(같은 날 "보고서에 메일 붙여야지." — 고정 첨부 뒤, 꼬리표 '자문 파일')
    assert.deepEqual([...$('gmMailFiles').querySelectorAll('.gm-mail-file')].map((n) => n.textContent), ['자문비_지급서류_및_전문가_이력서.docx', '전기차화재 자문보고서 및 작성양식.zip']);
    assert.match($('gmMailFiles').querySelector('.gm-mail-total').textContent, /^모두 2개 · /);
    assert.equal($('gmExperts').querySelector('[data-sum="experts"]').textContent, '자문 건 2건 · 표 3줄 · 전체 예산 600,000원');
  });
  t('메일의 검토요청 문건 표는 위원마다 전체 자문 번호를 유지하고 메일 주소와 자문료는 싣지 않는다', () => {
    const panel = $('gmMailAssignments');
    assert.equal(panel.querySelectorAll('table').length, 1);
    assert.deepEqual([...panel.querySelector('tr').cells].map((cell) => cell.textContent.trim()), ['자문위원', '검토요청 문건']);
    const rows = [...panel.querySelectorAll('tbody tr')];
    assert.deepEqual(rows.map((row) => row.cells[0].textContent.trim()), ['백준식', '전현진']);
    assert.equal(rows[0].cells[1].innerHTML, '[자문1] 화재 위험성 평가 보고서<br>[자문2] 소화 설비 검토 보고서');
    assert.ok(rows[0].cells[1].querySelector('br, li'));
    assert.equal(rows[1].cells[1].textContent, '[자문2] 소화 설비 검토 보고서');
    assert.doesNotMatch(rows[1].cells[1].textContent, /화재 위험성 평가 보고서/);
    assert.doesNotMatch(panel.innerHTML, /@|자문료|[246]00,?000/);
  });
  t('위원별 메일은 자문위원 탭에서 가져온 성명과 직위로 인사하고 선택한 위원의 문건만 표시한다', () => {
    $('gmViewMail').click();
    $('gmMailModeEach').click();
    assert.equal($('gmMailGreeting').textContent, '백준식 팀장님');
    assert.match($('gmMailBody').value, /3\. 자문 방식 및 비용: 서면\(1건당 20만원, 2건 : 40만원\)/);
    $('gmMailPeople').querySelectorAll('[data-pick]')[1].click();
    assert.equal($('gmMailGreeting').textContent, '전현진 책임님');
    assert.match($('gmMailBody').value, /3\. 자문 방식 및 비용: 서면\(1건 : 20만원\)/);
    $('gmMailPreview').click();
    assert.match($('gmMailRendered').textContent, /^전현진 책임님안녕하십니까/);
    assert.match($('gmMailRendered').innerHTML, /1\. 자문 주제.*<table .*\[자문2\] 소화 설비 검토 보고서.*<\/table>.*2\. 자문 일자.*3\. 자문 방식 및 비용/);
    assert.doesNotMatch($('gmMailRendered').textContent, /수신자 제위|백준식|40만원|건인 경우|\{검토요청문건표\}|\[자문1\]/);
    $('gmMailPreview').click();
    $('gmMailModeOne').click();
    assert.match($('gmMailBody').value, /^수신자 제위\n/);
  });
  // 대면 동일 금액을 입력하고 전체 서면으로 바꿔도 이전 대면 금액은 보관한다.
  $('gmViewWorks').click();
  $('gmWorks').querySelector('[data-all-method="대면"]').click();
  type($('gmWorks').querySelector('[data-f="feeMode"]'), 'flat', 'change');
  const fee = $('gmWorks').querySelector('.gmc-works [data-f="fee"]');
  type(fee, '300000');
  type(fee, '300000', 'change');
  await settle();
  t('건마다 적은 비용이 그 건의 줄에 들어가 전체 예산이 건별 합이 된다(300,000 + 200,000 × 2)', () => {
    assert.equal(fee.value, '300,000');
    assert.equal(doc.querySelector('#gongmun [data-key="fee"]').value, '700,000');
    assert.equal($('gmWorks').querySelector('[data-sum="works"]').textContent, '전체 예산 700,000원');
  });
  $('gmWorks').querySelector('[data-all-method="서면"]').click();
  const attach = $('gmWorks').querySelector('[data-act="attach"]');
  attach.checked = false;
  attach.dispatchEvent(new window.Event('change', { bubbles: true }));
  await settle();
  t("'공문 첨부' 를 끄면 그 ZIP 이 첨부 목록(※ 첨 부)에서 빠진다 — 줄과 건은 그대로", () => {
    assert.doesNotMatch($('gmBody').value, /자문 의뢰서|전기차화재 자문보고서 및 작성양식|자문 대상 보고서 2부|자문의견서 1부/);
    assert.match($('gmBody').value, /※ 첨 부\n {4}1\. 자문 세부내역 1부\. {2}끝\.$/, '세부내역 한 줄만 남는다(2026-12-19)');
    assert.equal($('gmWorks').querySelectorAll('.gmc-works li').length, 2);
  });
  await settle(500);
  t('두 탭의 원본(consult)과 표는 초안과 함께 남고(바이트는 저장소에 두지 않는다), 표는 사람이 고친 칸이 된다(문서를 다시 읽어도 둔다)', () => {
    const kept = store.gongmunDraft.consult;
    assert.deepEqual(kept.consult.experts.map((e) => [e.name, e.works.length]), [['백준식', 2], ['전현진', 1]]);
    assert.deepEqual(kept.consult.works.map((x) => [x.report, x.fee]), [['화재 위험성 평가 보고서', 300000], ['소화 설비 검토 보고서', null]]);
    assert.equal(kept.consult.edited, true);
    assert.equal(kept.draft.cases.length, 3);
    assert.ok(kept.touched.includes('cases'));
    assert.ok(!('files' in kept), '올린 파일의 바이트는 저장소(chrome.storage)에 쓰지 않는다');
  });
  // 등급(2026-12-14 "자문 위원별로 선택할 수 있게 해줘, 다만 서면은 건당 20이야") — 서면인 동안은 등급을 골라도 건당 자문료 그대로, 자문 방식을 대면으로 바꾸면 등급 × 자문 시간
  $('gmViewExperts').click();
  await settle();
  const grade = () => $('gmExperts').querySelector('.gmc-experts select[data-f="grade"]');
  type(grade(), 'AAA');
  await settle();
  t('서면 자문이면 대면 동일 금액과 등급을 쓰지 않는다(전체 예산 600,000원) — 등급은 남는다', () => {
    assert.equal(doc.querySelector('#gongmun [data-key="fee"]').value, '600,000');
    assert.equal(grade().value, 'AAA');
    assert.ok(grade().classList.contains('off'));
    assert.match($('gmExperts').querySelector('[data-rate-note]').textContent, /^서면 자문 — 등급과 무관하게 건당 200,000원/);
  });
  const method = doc.querySelector('#gongmun [data-key="method"]');
  type(method, '대면', 'change');
  await settle();
  t('자문 방식을 대면으로 바꾸면(읽은 내용 탭의 칸) 등급의 시간당 금액이 그 사람의 줄에 들어간다 — 건에 적은 비용(300,000)이 먼저, 등급 없는 사람은 건당 자문료', () => {
    assert.equal($('gmMailSubject').value, '[자문 요청] 전기차 화재 보고서 검토');
    assert.match($('gmMailBody').value, /3\. 자문 방식 및 비용: 면담\n/);
    assert.doesNotMatch($('gmMailBody').value, /서면/);
    // 백준식(AAA): 건 1 = 적은 비용 300,000 · 건 2 = 400,000 / 전현진(등급 없음): 건 2 = 건당 200,000
    assert.equal(doc.querySelector('#gongmun [data-key="fee"]').value, '900,000');
    assert.deepEqual([...doc.querySelectorAll('#gmCases .gm-case-fee')].map((n) => n.textContent), ['300,000원', '400,000원', '200,000원']);
    assert.match($('gmExperts').querySelector('[data-rate-note]').textContent, /^대면·온라인 자문/);
    assert.ok($('gmExperts').querySelector('[data-hours]'), '자문 시간 칸이 선다');
  });
  type($('gmExperts').querySelector('[data-hours]'), '2');
  await settle();
  t('자문 시간을 2시간으로 — 등급의 줄만 두 배(건 2 = 800,000), 전체 예산 1,300,000원', () => {
    assert.equal(doc.querySelector('#gongmun [data-key="fee"]').value, '1,300,000');
  });
  type(doc.querySelector('#gongmun [data-key="fee"]'), '123');
  await settle();
  t('전체 예산을 직접 입력해도 공문 개요와 표의 합계는 건별 자문료를 더한 금액이다', () => {
    assert.equal(doc.querySelector('#gongmun [data-key="fee"]').value, '123');
    assert.match($('gmBody').value, /자 문 료 : 1,300,000원/);
    assert.equal($('gmBodyTables').querySelector('tr:last-child').lastElementChild.textContent, '1,300,000원');
  });
  await settle(500);
}

console.log(`\n통과 ${pass}건`);

// sidepanel 이 자동 갱신 타이머를 붙여 두어 jsdom 에서는 이벤트 루프가 비지 않는다.
// 명시적으로 끝낸다 — 안 그러면 테스트가 통과하고도 프로세스가 매달려 있다.
process.exit(0);
