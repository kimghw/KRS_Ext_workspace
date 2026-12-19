import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { PORTAL_HOME_URL } from '../src/config.js';
import { portalState, AuthError } from '../src/net.js';
import { loadPlans } from '../src/plans.js';
import { createPortalLogin, clickStoredLogin, LOGIN_URL, isPortalHome } from '../src/portallogin.js';

const expired = { portal: 'expired' };
const stillExpired = { probe: async () => 'expired' };
const login = { id: 4, url: LOGIN_URL, active: true, status: 'complete' };
function browser(tabs = []) {
  const calls = [], session = {};
  const api = {
    storage: { session: {
      get: async () => ({ ...session }), set: async patch => Object.assign(session, patch),
      remove: async key => { delete session[key]; },
    } },
    tabs: {
      query: async opts => { assert.equal(opts.currentWindow, true); return tabs; },
      create: async opts => {
        calls.push(['open', opts]);
        const tab = { ...opts, status: 'loading', id: 15 };
        tabs.push(tab);
        return tab;
      },
      update: async (id, patch) => {
        calls.push(['focus', id, patch]);
        return Object.assign(tabs.find(t => t.id === id), patch);
      },
    },
    scripting: { executeScript: async ({ target, func, args }) => {
      assert.equal(func, clickStoredLogin);
      assert.deepEqual(args, [LOGIN_URL]);
      calls.push(['script', target]);
    } },
  };
  return { api, calls };
}

test('늦게 도착한 만료 응답은 로그인 직전 다시 확인해 로그인되어 있으면 조회만 재개한다', async () => {
  const { api, calls } = browser([login]);
  let recovered = 0;
  const flow = createPortalLogin(api, { probe: async () => 'alive', onAlive: () => recovered++ });
  await Promise.all([flow.open(expired), flow.open(expired)]);
  assert.equal(recovered, 1);
  assert.equal(flow.pending, false);
  assert.deepEqual(calls, []);
  const offline = createPortalLogin(api, { probe: async () => 'unknown' });
  await offline.open(expired);
  assert.deepEqual(calls, []);
});

test('직접 조회가 만료를 가리켜도 현재 창의 e-Class 탭에서 새로 받은 홈에 로그인 정보가 있으면 유효하다', async t => {
  const old = globalThis.chrome;
  t.after(() => { globalThis.chrome = old; });
  t.mock.method(globalThis, 'fetch', async () => ({ type: 'opaqueredirect', status: 0 }));
  let html = '<img id="id-navbar-user-image">';
  const requests = [];
  globalThis.chrome = {
    tabs: { query: async () => [{ ...login, url: PORTAL_HOME_URL }] },
    scripting: { executeScript: async ({ func, args }) => {
      const fetch = async (url, opts) => {
        requests.push([url, opts.redirect, opts.cache]);
        return new Response(html);
      };
      const run = new Function('fetch', 'location', 'return (' + func.toString() + ')')(fetch, new URL(PORTAL_HOME_URL));
      return [{ result: await run(...args) }];
    } },
  };
  assert.equal(await portalState(), 'alive');
  assert.deepEqual(requests, [[PORTAL_HOME_URL, 'manual', 'no-store']]);
  html = '<input id="tbUserId"><input id="tbPassword">';
  assert.equal(await portalState(), 'expired', '주소가 홈이어도 새 응답이 로그인 폼이면 만료다');
});

test('예약은 캐시에서 읽고 근태만 만료돼도 현황 탭에 복귀 신호를 전한다', async t => {
  const old = globalThis.chrome;
  t.after(() => { globalThis.chrome = old; });
  globalThis.chrome = { storage: { local: { get: async () => ({}) } } };
  const err = new AuthError('만료', expired);
  const plans = await loadPlans('2026-12-19', { listDocs: async () => { throw err; } });
  assert.equal(plans.authError, err);
});

test('만료만 처리한다. 근태와 미리보기가 겹쳐도 한 탭에서 한 번, 추가 인증이나 다시 열린 패널에서 재시도하지 않는다', async () => {
  const { api, calls } = browser([{ ...login, url: 'https://eclass.krs.co.kr.example.org/eClassVer4/Account/Login' }]);
  const flow = createPortalLogin(api, stillExpired);
  await flow.open({ portal: 'alive' });
  await flow.open({ portal: 'unknown' });
  assert.deepEqual(calls, []);
  await Promise.all([flow.open(expired), flow.open(expired)]);
  assert.deepEqual(calls, [['open', { url: LOGIN_URL, active: true }]]);
  const tab = (await api.tabs.query({ currentWindow: true })).at(-1);
  tab.status = 'complete';
  await Promise.all([flow.loaded(tab), flow.loaded(tab)]);
  await flow.loaded({ ...tab, url: 'https://eclass.krs.co.kr/eClassVer4/Account/Verify' });
  await flow.open(expired);
  await createPortalLogin(api, stillExpired).open(expired);
  assert.deepEqual(calls.slice(1), [['script', { tabId: 15 }]]);
  assert.ok(!isPortalHome(LOGIN_URL));
  assert.ok(!isPortalHome('https://eclass.krs.co.kr.example.org/eClassVer4/Home/Index'));
  assert.ok(isPortalHome(PORTAL_HOME_URL + '?x=1'));
  assert.ok(isPortalHome('https://eclass.krs.co.kr/eClassVer4/Home/'));
});

test('인증을 기다릴 때 다른 탭의 홈, 수동 링크, 패널 재열기가 새 로그인으로 이어지지 않는다', async () => {
  const tab = { ...login };
  const { api, calls } = browser([tab]);
  const flow = createPortalLogin(api, stillExpired);
  await flow.open(expired);
  await flow.loaded({ id: 92, url: PORTAL_HOME_URL });
  await flow.open(expired);
  tab.url = 'https://eclass.krs.co.kr/eClassVer4/Account/Verify';
  tab.active = false;
  await flow.loaded(tab);
  await flow.open(expired, true);
  await createPortalLogin(api, stillExpired).open(expired);
  assert.deepEqual(calls, [['script', { tabId: 4 }], ['focus', 4, { active: true }]]);
});

test('기존 로그인 탭은 주소를 바꾸지 않고 앞으로 가져온다. 직접 여는 링크로도 제출을 반복하지 않는다', async () => {
  const { api, calls } = browser([{ ...login, active: false }]);
  let state = 'expired';
  const flow = createPortalLogin(api, { probe: async () => state });
  await flow.open(expired);
  await flow.open(expired, true);
  assert.deepEqual(calls, [['focus', 4, { active: true }], ['script', { tabId: 4 }]]);
  await flow.loaded({ ...login, url: PORTAL_HOME_URL });
  await flow.open(expired);
  assert.equal(calls.filter(c => c[0] === 'script').length, 1, '복귀 주소만으로 다시 제출하지 않는다');
  state = 'alive';
  await flow.check();
  state = 'expired';
  await flow.open(expired);
  assert.equal(calls.filter(c => c[0] === 'script').length, 2);
});

// 실제 페이지에 주입하는 것처럼 바깥 변수가 없는 함수로 돌린다. 암호 값을 읽으면 실패한다.
function page(t, url = LOGIN_URL) {
  const { window: w } = new JSDOM('<form method="post" action="/eClassVer4/Account/Login"><input id="tbUserId" name="UserId" value="test"><input id="tbPassword" type="password"><input type="checkbox"><button id="loginButton" type="submit">Log In</button></form>', { url, runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => w.close());
  const pass = w.document.getElementById('tbPassword');
  Object.defineProperty(pass, 'value', { get() { throw Error('비밀번호를 읽으면 안 됩니다'); } });
  const button = w.document.getElementById('loginButton');
  const out = { clicks: 0, filled: true, w, button, run: () => w.eval('(' + clickStoredLogin.toString() + ')')(LOGIN_URL) };
  const matches = pass.matches.bind(pass);
  pass.matches = sel => sel.includes('autofill') ? out.filled : matches(sel);
  button.addEventListener('click', e => { e.preventDefault(); out.clicks++; });
  return out;
}

test('브라우저가 늦게 자동완성해도 암호 값을 읽지 않고 공식 버튼만 한 번 누른다', async t => {
  const p = page(t);
  p.filled = false;
  const result = Promise.all([p.run(), p.run()]);
  assert.equal(p.clicks, 0);
  p.filled = true;
  await result;
  assert.equal(p.clicks, 1);
});

test('저장한 암호가 없으면 잠시 기다린 뒤 수동 입력에 맡기고 더는 누르지 않는다', async t => {
  const p = page(t);
  p.filled = false;
  let waited = 0;
  p.w.setTimeout = (fn, ms) => { waited += ms; fn(); };
  await p.run();
  assert.ok(waited > 0 && waited <= 5000);
  p.filled = true;
  await p.run();
  assert.equal(p.clicks, 0);
});

test('다른 주소·다른 제출 대상·추가 인증·사용자의 직접 조작에는 클릭하지 않는다', async t => {
  for (const url of ['https://example.org/eClassVer4/Account/Login', PORTAL_HOME_URL, LOGIN_URL + '&ReturnUrl=https://example.org/']) {
    const p = page(t, url);
    await p.run();
    assert.equal(p.clicks, 0);
  }
  const other = page(t), otp = page(t), manual = page(t);
  other.button.form.action = 'https://example.org/';
  otp.button.form.insertAdjacentHTML('beforeend', '<input autocomplete="one-time-code">');
  manual.filled = false;
  const waiting = manual.run();
  manual.w.document.dispatchEvent(new manual.w.KeyboardEvent('keydown'));
  manual.filled = true;
  await Promise.all([waiting, other.run(), otp.run()]);
  assert.deepEqual([other.clicks, otp.clicks, manual.clicks], [0, 0, 0]);
});
