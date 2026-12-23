import test from 'node:test';
import assert from 'node:assert/strict';
import { currentSiteTab, openCurrentTab } from '../src/currenttab.js';
import { siteFetch, AuthError } from '../src/net.js';

const ORIGIN = 'https://eclass.krs.co.kr';
const HTML = '<html><body>current tab session</body></html>';
function globals(t, api, fetch) {
  const previous = globalThis.chrome;
  globalThis.chrome = api;
  t.after(() => { globalThis.chrome = previous; });
  t.mock.method(globalThis, 'fetch', fetch || (async () => { throw new Error('Unexpected direct request'); }));
}
function fakeCurrent(url = `${ORIGIN}/eClassVer4/Home/Index`) {
  const calls = [];
  const api = {
    tabs: { query: async (query) => { calls.push(['query', query]); return [{ id: 42, url, status: 'complete' }]; } },
    scripting: { executeScript: async (command) => {
      calls.push(['script', command.target.tabId]);
      return [{ result: { ok: true, status: 200, html: HTML, finalUrl: `${ORIGIN}/list` } }];
    } },
  };
  return { calls, api };
}

test('사이드패널 창의 활성 탭을 정확한 출처로 찾는다', async () => {
  const f = fakeCurrent();
  assert.equal((await currentSiteTab(ORIGIN, { api: f.api })).id, 42);
  assert.deepEqual(f.calls, [['query', { active: true, currentWindow: true }]]);
  for (const url of ['https://eclass.krs.co.kr.evil.test/', 'https://hr.krs.co.kr/', 'chrome://settings', 'not a URL']) {
    assert.equal(await currentSiteTab(ORIGIN, { api: fakeCurrent(url).api }), null, url);
  }
});

test('바로가기는 옆 탭에서 열되 탭에서 보기 화면은 덮어쓰지 않는다', async () => {
  const run = async (url) => {
    const did = [];
    await openCurrentTab('https://www.korail.com/', { api: {
      runtime: { getURL: (p) => `chrome-extension://me/${p}` },
      tabs: { query: async () => [{ id: 5, url }], update: async () => did.push('update'), create: async () => did.push('create') },
    } });
    return did;
  };
  assert.deepEqual(await run('https://example.org/'), ['update']);
  assert.deepEqual(await run('chrome-extension://me/sidepanel.html?view=tab'), ['create']);
});

test('현재 eclass 탭에서 조회하고 확장 직접 요청을 중복 실행하지 않는다', async (t) => {
  const f = fakeCurrent(); globals(t, f.api);
  const result = await siteFetch(`${ORIGIN}/list`);
  assert.equal(result.via, 'current');   // 'tab'(직접 요청이 막혀 돌아간 것)과 다르다 — 쓰기를 막지 않는다
  assert.equal(result.html, HTML);
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'script'), [['script', 42]]);
});

test('현재 탭이 다른 사이트면 이동시키지 않고 기존 직접 조회를 쓴다', async (t) => {
  const f = fakeCurrent('https://example.org/work');
  globals(t, f.api, async () => ({ ok: true, url: `${ORIGIN}/list`, headers: { get: () => 'text/html' }, arrayBuffer: async () => new TextEncoder().encode(HTML).buffer }));
  assert.equal((await siteFetch(`${ORIGIN}/list`)).via, 'direct');
  assert.equal(f.calls.some(([kind]) => kind === 'script'), false);
});

test('현재 탭 경유가 실패해도 직접 조회로 복구하며 같은 탭을 거듭 두드리지 않는다', async (t) => {
  const f = fakeCurrent();
  f.api.scripting.executeScript = async () => { f.calls.push(['failed']); throw new Error('Tab closed'); };
  globals(t, f.api, async () => ({ ok: true, url: `${ORIGIN}/list`, headers: { get: () => 'text/html' }, arrayBuffer: async () => new TextEncoder().encode(HTML).buffer }));
  assert.equal((await siteFetch(`${ORIGIN}/list`)).via, 'direct');
  assert.equal(f.calls.filter(([kind]) => kind === 'failed').length, 1);
});

test('저장·예약 POST는 기존 실행 경로를 유지한다', async (t) => {
  const f = fakeCurrent();
  globals(t, f.api, async () => ({ ok: true, url: `${ORIGIN}/save`, headers: { get: () => 'text/html' }, arrayBuffer: async () => new TextEncoder().encode(HTML).buffer }));
  await siteFetch(`${ORIGIN}/save`, { method: 'POST', body: 'action=save' });
  assert.equal(globalThis.fetch.mock.callCount(), 1);
  assert.deepEqual(f.calls, []);
});

function hrChrome(t, { savedId = 42 } = {}) {
  const store = { hrWorkerTab: { id: savedId } }, calls = [];
  let active = 42, expired = false;
  const api = {
    storage: { local: { get: async (key) => ({ [key]: store[key] }), set: async (value) => Object.assign(store, value) } },
    tabs: {
      query: async () => [{ id: active, url: 'https://hr.krs.co.kr/empmenu/home', status: 'complete' }],
      create: async () => { calls.push(['create']); throw new Error('Unexpected new tab'); },
      update: async () => { calls.push(['navigate']); throw new Error('Unexpected navigation'); },
      remove: async (id) => { calls.push(['remove', id]); },
    },
    scripting: { executeScript: async ({ target, func, args }) => {
      calls.push(['script', target.tabId, func.name, args?.[0]]);
      if (func.name === 'pageShell') return [{ result: { shell: true, login: false } }];
      const user = args[0] === '/api/user';
      return [{ result: { status: !user && expired ? 401 : 200, text: JSON.stringify(user ? { loginUserId: String(target.tabId), loginUserNm: '테스트' } : []), url: `https://hr.krs.co.kr${args[0]}` } }];
    } },
  };
  globals(t, api);
  return { store, calls, activate: (id) => { active = id; }, expire: () => { expired = true; } };
}
const hrModule = () => import(`../src/hr.js?current-tab=${Math.random()}`);

test('현재 HR 탭으로 조회하고 패널 종료 때 그 탭을 닫지 않는다', async (t) => {
  const f = hrChrome(t), hr = await hrModule();
  const result = await hr.hrListDocs({ from: '2026-11-01', to: '2026-11-07' });
  assert.deepEqual(result.rows, []);
  assert.equal(result.user.emplNo, '42');
  assert.equal(f.store.hrWorkerTab, null, '활성 탭을 폐기 가능한 작업 탭으로 남기지 않는다');
  await hr.hrCloseWorker();
  assert.equal(f.calls.some(([kind]) => ['create', 'navigate', 'remove'].includes(kind)), false);
  assert.ok(f.calls.filter(([kind]) => kind === 'script').every(([, id]) => id === 42));
  assert.equal(globalThis.fetch.mock.callCount(), 0);
});

test('다른 현재 HR 탭으로 옮기면 이전 세션보다 현재 탭을 우선한다', async (t) => {
  const f = hrChrome(t), hr = await hrModule();
  assert.equal((await hr.hrSession()).user.emplNo, '42');
  f.activate(43);
  assert.equal((await hr.hrSession()).user.emplNo, '43');
});

test('재사용한 HR 탭이 미인증이면 그 탭을 about:blank/SSO로 이동시키지 않는다', async (t) => {
  const f = hrChrome(t), hr = await hrModule();
  await hr.hrSession(); f.expire();
  await assert.rejects(hr.hrListDocs({ from: '2026-11-01', to: '2026-11-07' }), (error) => error instanceof AuthError && /현재 HR 탭/.test(error.message));
  assert.equal(f.calls.some(([kind]) => ['create', 'navigate', 'remove'].includes(kind)), false);
});

const range = { from: '2026-11-01', to: '2026-11-07' };
const HR = 'https://hr.krs.co.kr';
const account = ORIGIN + '/eClassVer4/Account/Login?ReturnUrl=%2F';

test('현재 HR 탭에서 주입이 한 번 실패하거나 목록이 일시적으로 503이면 조회만 한 번씩 다시 한다', async t => {
  const f = hrChrome(t), hr = await hrModule();
  const run = chrome.scripting.executeScript;
  let shell = 0, list = 0;
  chrome.scripting.executeScript = async cmd => {
    if (cmd.func.name === 'pageShell' && ++shell === 1) throw Error('Frame not ready');
    if (cmd.args[0]?.includes('/search?') && ++list === 1) return [{ result: { status: 503, text: '<html>Busy</html>' } }];
    return run(cmd);
  };
  assert.deepEqual((await hr.hrListDocs(range)).rows, []);
  assert.deepEqual([shell, list], [2, 2]);
  assert.equal(f.calls.some(([kind]) => ['create', 'navigate', 'remove'].includes(kind)), false);
});

test('현재 HR 탭에서 계속 로딩 중이거나 응답이 끊겨도 로그아웃으로 단정하지 않는다', async t => {
  const f = hrChrome(t), hr = await hrModule();
  const run = chrome.scripting.executeScript;
  let tries = 0;
  chrome.scripting.executeScript = async () => [{ result: ++tries === 1 ? { loading: true } : null }];
  await assert.rejects(hr.hrSession(), hr.HrError);
  assert.equal(tries, 2);
  chrome.scripting.executeScript = run;
  await hr.hrSession();
  for (const response of [{ status: 0, text: '' }, { status: 500, text: '<html>Error</html>' }, { status: 403, text: 'Forbidden' }]) {
    chrome.scripting.executeScript = async cmd => cmd.args[0]?.includes('/search?') ? [{ result: response }] : run(cmd);
    await assert.rejects(hr.hrListDocs(range), hr.HrError);
  }
  assert.equal(f.calls.some(([kind]) => ['create', 'navigate', 'remove'].includes(kind)), false);
});

test('현재 HR 탭의 로그인 폼과 401·419는 HR 인증 안내만 하고 e-Class 만료로 처리하지 않는다', async t => {
  const f = hrChrome(t), hr = await hrModule();
  const run = chrome.scripting.executeScript;
  for (const reply of [{ login: true }, { status: 401 }, { status: 419 }]) {
    chrome.scripting.executeScript = async cmd => cmd.func.name === 'pageShell' && !reply.login ? run(cmd) : [{ result: reply }];
    await assert.rejects(hr.hrSession(), e => e instanceof AuthError && e.portal === 'unknown' && /현재 HR 탭/.test(e.message));
  }
  assert.equal(globalThis.fetch.mock.callCount(), 0);
  assert.equal(f.calls.some(([kind]) => ['create', 'navigate', 'remove'].includes(kind)), false);
});

// SSO를 거치는 확장 전용 작업 탭. 홈을 직접 읽는 것과 HR 탭 안에서 실행하는 요청을 구분한다.
function hrWorker(t, urls, states = []) {
  const store = {}, navigations = [], posts = [];
  const tab = { id: 33, status: 'complete', url: HR + '/' };
  const api = {
    storage: { local: { get: async () => store, set: async patch => Object.assign(store, patch) } },
    tabs: {
      query: async () => [],
      get: async () => ({ ...tab, url: urls.shift() ?? tab.url }),
      create: async ({ url }) => { navigations.push(url); return tab; },
      update: async (id, { url }) => { assert.equal(id, tab.id); navigations.push(url); },
    },
    scripting: { executeScript: async ({ func, args }) => {
      if (func.name === 'pageShell') return [{ result: { shell: true, login: false } }];
      if (args[0] === '/api/user') return [{ result: { status: 200, text: '{"loginUserId":"33"}' } }];
      if (args[1]?.method === 'POST') posts.push(args[0]);
      return [{ result: { status: 401, text: '' } }];
    } },
  };
  globals(t, api, async () => {
    const state = states.shift();
    if (state === 'expired') return { status: 0, type: 'opaqueredirect' };
    if (state === 'unknown') throw Error('offline');
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(HTML).buffer };
  });
  return { navigations, posts };
}

test('SSO 중 쿼리·다른 출처·비슷한 경로에 로그인 문구가 있어도 HR 연결을 기다린다', async t => {
  const f = hrWorker(t, [ORIGIN + '/continue?next=/Account/Login', 'https://example.org/eClassVer4/Account/Login', ORIGIN + '/eClassVer4/Account/LoginHelp']);
  const hr = await hrModule();
  assert.equal((await hr.hrSession()).user.emplNo, '33');
  assert.deepEqual(f.navigations, [hr.HR_SSO_URL]);
});

test('SSO 로그인 경로에 도달해도 e-Class가 살아 있으면 한 번만 재연결한다', async t => {
  const f = hrWorker(t, [account]);
  const hr = await hrModule();
  assert.equal((await hr.hrSession()).user.emplNo, '33');
  assert.deepEqual(f.navigations, [hr.HR_SSO_URL, hr.HR_SSO_URL]);
});

test('SSO 재연결 실패는 HR 오류이며 포털까지 만료됐을 때만 로그인 안내를 한다', async t => {
  const f = hrWorker(t, [account, account]);
  const hr = await hrModule();
  await assert.rejects(hr.hrSession(), hr.HrError);
  assert.deepEqual(f.navigations, [hr.HR_SSO_URL, hr.HR_SSO_URL]);
});

test('SSO 중 포털 로그아웃이 확인되면 재연결을 멈춘다', async t => {
  const f = hrWorker(t, [ORIGIN + '/eClassVer4/Account/Logout'], ['alive', 'expired']);
  const hr = await hrModule();
  await assert.rejects(hr.hrSession(), e => e instanceof AuthError && e.portal === 'expired');
  assert.equal(globalThis.fetch.mock.callCount(), 2);
  assert.deepEqual(f.navigations, [hr.HR_SSO_URL]);
});

test('작업 탭에서 삭제 요청에 401이 와도 삭제를 다시 보내지 않는다', async t => {
  const f = hrWorker(t, []);
  const hr = await hrModule();
  await assert.rejects(hr.hrDeleteDoc({ docNo: 'TEST', status: 'draft' }), hr.HrError);
  assert.deepEqual(f.posts, [hr.HR_LIST_API + '/delete']);
  assert.deepEqual(f.navigations, [hr.HR_SSO_URL]);
});
