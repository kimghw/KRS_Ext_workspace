import { ORIGIN, PORTAL_HOME_URL } from './config.js';
import { portalState } from './net.js';

const LOGIN_PATH = '/eClassVer4/Account/Login';
export const LOGIN_URL = ORIGIN + LOGIN_PATH + '?ReturnUrl=' + encodeURIComponent(new URL(PORTAL_HOME_URL).pathname);
const ATTEMPT = 'eclassLoginTab';

export const loginNotice = err => err.portal === 'expired'
  ? '로그인이 필요합니다. e-Class 로그인이 만료됐습니다. 계정이 자동완성되면 한 번 로그인합니다. 계정 입력이나 추가 인증은 로그인 탭에서 진행해 주세요.'
  : err.message;

function portalPath(url) {
  try {
    const u = new URL(url);
    return u.origin === ORIGIN ? u.pathname.replace(/\/$/, '').toLowerCase() : '';
  } catch { return ''; }
}
export const isPortalHome = url => /^\/eclassver4(?:\/home(?:\/index)?)?$/.test(portalPath(url));
const isLogin = url => portalPath(url) === LOGIN_PATH.toLowerCase();

// 로그인 탭의 최상위 문서에서만 실행한다. 암호 값은 읽지 않고 브라우저의 자동완성 표시만 본다.
export async function clickStoredLogin(expected) {
  const login = new URL(expected);
  function allowed(url) {
    const u = new URL(url);
    const returns = u.searchParams.getAll('ReturnUrl');
    return u.origin === login.origin && u.pathname.toLowerCase() === login.pathname.toLowerCase()
      && [...u.searchParams.keys()].every(key => key === 'ReturnUrl') && returns.length <= 1
      && (!returns.length || ['/', login.searchParams.get('ReturnUrl')].includes(returns[0]));
  }
  if (window !== window.top || !allowed(location.href) || window.__krsLoginStarted) return;
  const user = document.querySelector('#tbUserId[name="UserId"]');
  const pass = document.querySelector('#tbPassword[type="password"]');
  const button = document.querySelector('button#loginButton[type="submit"]');
  const form = button?.form;
  if (!form || user?.form !== form || pass?.form !== form) return;
  // 같은 문서에 두 패널이 동시에 요청해도 격리된 실행 환경에서 한 번만 처리한다.
  window.__krsLoginStarted = true;

  // 저장된 계정이 늦게 채워져도 잠깐만 기다린다. 사람이 먼저 조작하면 그 즉시 맡긴다.
  const stop = new AbortController();
  for (const event of ['pointerdown', 'keydown', 'submit', 'pagehide']) {
    window.addEventListener(event, () => stop.abort(), { capture: true, signal: stop.signal });
  }
  try {
    for (let n = 0; n < 40; n++) {
      if (stop.signal.aborted || document.hidden || !allowed(location.href)
          || !button.isConnected || button.form !== form || form.method !== 'post' || !allowed(form.action)
          || button.hasAttribute('formaction') || button.hasAttribute('formmethod')
          || !/^log\s*in$/i.test(button.textContent.trim())
          || document.querySelector('input[autocomplete="one-time-code"], dialog[open], [aria-modal="true"]')
          || [...form.elements].some(el => el.tagName === 'INPUT' && el !== user && el !== pass && !['hidden', 'checkbox'].includes(el.type))) return;
      if ((user.value.trim() || user.matches(':autofill')) && pass.matches(':autofill') && !button.disabled
          && [user, pass, button].every(el => !el.checkVisibility || el.checkVisibility({ visibilityProperty: true, opacityProperty: true }))) {
        button.click();
        return;
      }
      await new Promise(resolve => setTimeout(resolve, 125));
    }
  } finally {
    stop.abort();
  }
}

// 근태와 예약 미리보기가 한꺼번에 만료를 알려도 패널마다 한 번만 연다.
// 패널을 다시 열었을 때도 같은 탭에서 재제출하지 않도록 세션에 탭 번호만 남긴다.
export function createPortalLogin(api = chrome, { probe = portalState, onAlive = () => {} } = {}) {
  let opening = null;
  let tabId = null;
  let waiting = false;

  // 주소만 홈으로 바뀌어도 인증이 끝난 것은 아니다. 새 응답으로 확인한 뒤에만 다음 시도를 허용한다.
  async function check() {
    const status = await probe();
    if (status === 'alive' && tabId != null) {
      const previous = tabId;
      tabId = null;
      waiting = false;
      if ((await api.storage.session.get(ATTEMPT))[ATTEMPT] === previous) {
        await api.storage.session.remove(ATTEMPT).catch(() => {});
      }
    }
    return status;
  }

  async function loaded(tab) {
    if (!waiting || tab?.id !== tabId) return;
    waiting = false;
    if (!isLogin(tab.url) || !tab.active) return;
    try {
      if ((await api.storage.session.get(ATTEMPT))[ATTEMPT] === tab.id) return;
      await api.storage.session.set({ [ATTEMPT]: tab.id });
      await api.scripting.executeScript({ target: { tabId: tab.id }, func: clickStoredLogin, args: [LOGIN_URL] });
    } catch { /* 탭이 닫히거나 이동했으면 재시도하지 않는다. */ }
  }

  async function show(manual) {
    // 목록이나 월간 미리보기에서 만료 응답이 뒤늦게 도착했을 수 있다.
    const status = await check();
    if (status === 'alive') {
      onAlive();
      return;
    }
    if (status !== 'expired' && !manual) return;
    if (tabId != null && !manual) return;
    const tabs = await api.tabs.query({ currentWindow: true, url: ORIGIN + '/*' });
    const previous = tabId ?? (await api.storage.session.get(ATTEMPT))[ATTEMPT];
    // 같은 탭이 이미 추가 인증으로 넘어갔다면 그 화면을 그대로 보여 준다.
    let tab = tabs.find(t => t.id === previous && portalPath(t.url).startsWith('/eclassver4/account/'))
      || tabs.find(t => t.active && isLogin(t.url)) || tabs.find(t => isLogin(t.url));
    if (!tab) tab = await api.tabs.create({ url: LOGIN_URL, active: true });
    else if (!tab.active) tab = await api.tabs.update(tab.id, { active: true });
    if (!Number.isInteger(tab?.id)) return;
    tabId = tab.id;
    waiting = true;
    if (tab.status === 'complete') await loaded(tab);
  }

  function open(err, manual = false) {
    if (err?.portal !== 'expired') {
      if (manual) return api.tabs.create({ url: PORTAL_HOME_URL });
      return;
    }
    if (opening) return opening;
    opening = show(manual).catch(() => { tabId = null; }).finally(() => { opening = null; });
    return opening;
  }
  return { open, loaded, check, get pending() { return tabId != null || !!opening; } };
}
