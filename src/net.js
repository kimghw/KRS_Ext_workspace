import { ORIGIN, PORTAL_HOME_URL } from './config.js';
import { currentSiteTab } from './currenttab.js';

/**
 * 로그인이 필요하거나 세션이 끊겼을 때 던진다.
 * portal — 그 순간 포털(eClassVer4) 로그인 상태. 'expired' | 'alive' | 'unknown'.
 *   화면은 이걸로 "다시 로그인하세요" 와 "회의실 메뉴를 한 번 열어 주세요" 를 가려 말한다.
 */
export class AuthError extends Error {
  constructor(message, { portal = 'unknown' } = {}) {
    super(message);
    this.name = 'AuthError';
    this.portal = portal;
  }
}

/** 탭 경유를 하려 했지만 eclass 탭이 하나도 없다. 로그인 문제가 아니라 폴백이 없다는 뜻이다. */
class NoTabError extends Error {}

// 홈의 숨은 UserId나 스크립트에 들어 있는 예시는 로그인 입력칸이 아니다.
function loginFields(html) {
  const fields = html.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').match(/<input\b[^>]*>/gi) || [];
  return fields.filter(field => !/\s(?:hidden\b|type\s*=\s*["']?hidden\b)/i.test(field));
}
const userField = field => /\s(?:id\s*=\s*["']?tbUserId|name\s*=\s*["']?UserId)\b/i.test(field);

/**
 * ASP.NET 쪽은 미인증이면 200 으로 alert 스크립트 한 줄만 돌려준다.
 * ("You must sign in.") 상태 코드로는 구분할 수 없어 본문으로 판정한다.
 */
function looksUnauthenticated(html) {
  if (!html) return true;
  if (/tbPassword/i.test(html)) {
    const fields = loginFields(html);
    if (fields.some(userField) && fields.some(field => /\sid\s*=\s*["']?tbPassword\b/i.test(field))) return true;
  }
  const notice = /You must sign in|다시 로그인|로그인이 필요/i;
  const jump = /location\.(href|replace)[^;]*Login/i;
  const short = html.length < 1500;
  if (!notice.test(html) && !(short && jump.test(html))) return false;

  // 정상 목록의 제목이나 오류 처리 함수에 들어 있는 문구와, 즉시 실행되는 안내를 구별한다.
  const immediate = code => /^\s*(?:window\.)?alert\s*\(/i.test(code) && notice.test(code)
    || short && /^\s*(?:(?:window|top|parent|self)\.)*location\./i.test(code) && jump.test(code);
  let blocked = false;
  const page = html.replace(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi, (_, code) => {
    blocked ||= immediate(code);
    return '';
  });
  if (blocked || immediate(page)) return true;
  return !/<(?:table|form)\b/i.test(page) && notice.test(page.replace(/<[^>]*>/g, ' '));
}

/**
 * 오류 응답에서 **사람이 읽을 한 줄**을 뽑는다.
 *
 * "HTTP 500" 만 보여주면 무엇이 잘못됐는지 알 길이 없다. ASP.NET 오류 화면은 제목과 큰 글씨에
 * 예외 종류·문구를 적어 주므로 그것만 짧게 데려온다. 본문 전체는 err.body 로 따로 넘겨
 * 진단(buildSaveDigest)이 쓰게 한다.
 */
export function describeErrorPage(html) {
  const text = String(html || '');
  const pick = (re) => {
    const m = text.match(re);
    return m ? m[1].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() : '';
  };
  const detail = pick(/Exception Details:\s*<\/b>\s*([^<]{3,200})/i)
    || pick(/<title>\s*([^<]{3,200})<\/title>/i)
    || pick(/<h2>\s*(?:<i>)?\s*([\s\S]{3,200}?)<\/(?:i|h2)>/i);
  // 노란 화면의 기본 제목("Runtime Error")은 아무것도 알려주지 않는다. 없느니만 못하다.
  return /^(runtime error|오류|error)$/i.test(detail) ? '' : detail;
}

/** Content-Type / meta charset 을 존중해 디코딩한다(구형 페이지는 EUC-KR 일 수 있음). */
async function decodeResponse(res) {
  const buf = await res.arrayBuffer();
  const ct = res.headers.get('content-type') || '';
  let charset = (ct.match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!charset) {
    const head = new TextDecoder('utf-8').decode(buf.slice(0, 4096));
    charset = (head.match(/charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
  }
  try {
    return new TextDecoder(charset).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

/** 확장 컨텍스트에서 직접 요청. host_permissions 덕분에 쿠키가 실린다. */
/** 응답이 안 오면 영원히 기다리게 된다. 화면이 "...중"에서 멈춰 버리므로 끊는다. */
export const REQUEST_TIMEOUT_MS = 20000;

export async function directFetch(url, init) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      credentials: 'include', redirect: 'follow', ...init, signal: ac.signal,
    });
    if (!res.ok) {
      // 오류 본문을 버리지 않는다. 사이트가 왜 거절했는지는 여기에만 적혀 있다.
      const body = await decodeResponse(res).catch(() => '');
      throw httpError(res.status, res.statusText, body);
    }
    return { html: await decodeResponse(res), finalUrl: res.url || url };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`응답이 ${REQUEST_TIMEOUT_MS / 1000}초 안에 오지 않았습니다.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** HTTP 오류를 본문까지 달아 던진다. 부르는 쪽이 진단에 쓴다. */
function httpError(status, statusText, body) {
  const detail = describeErrorPage(body);
  const err = new Error(`HTTP ${status}${statusText ? ` ${statusText}` : ''}${detail ? ` — ${detail}` : ''}`);
  err.status = status;
  err.body = body || '';
  return err;
}

/** 약속이 제 시간에 안 끝나면 끊는다. 끝나면 타이머도 치운다 — 남겨 두면 프로세스(테스트)가 매달린다. */
function withTimeout(promise, ms, what) {
  let timer;
  const guard = new Promise((_, rej) => {
    timer = setTimeout(() => rej(new Error(`${what}이 ${ms / 1000}초 안에 끝나지 않았습니다.`)), ms);
  });
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

/* ------------------------------------------------------------ 포털 상태 */

/** 포털 상태 확인은 가볍게 끊는다. 홈이 500KB 라 본문은 앞부분만 보고 버린다. */
export const PORTAL_PROBE_TIMEOUT_MS = 8000;
const PORTAL_PROBE_HEAD_BYTES = 65536;

/** 응답 본문의 앞부분만 읽고 나머지는 끊는다. 스트림이 없으면(테스트의 가짜 응답) 통째로 읽는다. */
async function readHead(res, limit) {
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    while (got < limit) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.byteLength;
    }
    reader.cancel().catch(() => {});
    const buf = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) { buf.set(c, off); off += c.byteLength; }
    return new TextDecoder('utf-8').decode(buf);
  }
  if (res.arrayBuffer) return new TextDecoder('utf-8').decode(await res.arrayBuffer()).slice(0, limit);
  return '';
}

/**
 * 포털(eClassVer4) 로그인이 살아 있는가. 홈을 **redirect:'manual'** 로 불러 본다.
 *   200 에 홈 본문                          → 'alive'
 *   리다이렉트(302 → Logout → Login) 또는 로그인 폼 → 'expired'
 *   네트워크 오류 등                         → 'unknown'
 *
 * 따라가지 않는 것이 핵심이다. 서버 세션이 이미 끝났으면 홈은 Account/Logout 으로 보내는데,
 * 그것을 따라가는 요청이 남은 쿠키까지 지운다(2026-09-27 실제로 겪음). 확인만 하고 손대지 않는다.
 * 확장 출처에서는 리다이렉트가 type 'opaqueredirect'·status 0 으로 온다.
 *
 * 당일 쿠키는 로그인 시각 기준으로 한꺼번에 만료되고, 홈을 다시 불러도 연장되지 않는다(2026-09-27 관찰).
 * 그래서 이 함수는 되살리는 것이 아니라 **어떤 상태인지 정확히 말하기 위한** 것이다.
 */
async function directPortalState(url) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), PORTAL_PROBE_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      credentials: 'include', redirect: 'manual', cache: 'no-store', signal: ac.signal,
    });
    if (res.type === 'opaqueredirect' || res.status === 0 || (res.status >= 300 && res.status < 400)) return 'expired';
    if (!res.ok) return 'unknown';
    const head = await readHead(res, PORTAL_PROBE_HEAD_BYTES).catch(() => '');
    if (loginFields(head).some(userField)) return 'expired';
    return 'alive';
  } catch {
    return 'unknown';
  } finally {
    clearTimeout(timer);
  }
}

/** 포털이 살아 있으면 앱 연결 방법만 안내한다. */
const LOGIN_MESSAGE = {
  expired: '로그인이 필요합니다. eclass 로그인이 만료됐습니다(로그인한 뒤 18시간쯤 지나면 풀립니다). eclass 에 다시 로그인하면 자동으로 이어집니다.',
  alive: 'e-Class에는 로그인돼 있습니다. 요청한 화면에 연결되지 않았습니다. e-Class에서 해당 메뉴를 한 번 연 뒤 다시 조회해 주세요.',
  unknown: 'e-Class 로그인 상태를 확인하지 못했습니다. 연결을 확인하고 다시 조회해 주세요.',
};

/* ------------------------------------------------------------ 탭 경유 */

/** 로그인된 eclass 탭을 찾는다. */
async function findSiteTab() {
  const current = await currentSiteTab(ORIGIN);
  if (current) return current;
  const tabs = await chrome.tabs.query({ url: `${ORIGIN}/*` });
  if (!tabs.length) return null;
  return tabs.find((t) => t.status === 'complete') || tabs[0];
}

/**
 * 탭 안에서 같은 출처로 요청한다.
 * 현재 eclass 탭의 조회와 직접 요청이 막히는 환경의 폴백에 쓴다.
 */
async function tabFetch(url, init, current = null) {
  const tab = current || await findSiteTab();
  if (!tab) throw new NoTabError('열려 있는 eclass 탭이 없습니다.');
  const [injection] = await withTimeout(chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: async (u, i) => {
      const res = await fetch(u, { credentials: 'include', redirect: 'follow', ...(i || {}) });
      const buf = await res.arrayBuffer();
      const ct = res.headers.get('content-type') || '';
      let cs = (ct.match(/charset=["']?([\w-]+)/i) || [])[1];
      if (!cs) {
        const head = new TextDecoder('utf-8').decode(buf.slice(0, 4096));
        cs = (head.match(/charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
      }
      let text;
      try {
        text = new TextDecoder(cs).decode(buf);
      } catch {
        text = new TextDecoder('utf-8').decode(buf);
      }
      return { ok: res.ok, status: res.status, html: text, finalUrl: res.url || u };
    },
    args: [url, init || null],
  }), REQUEST_TIMEOUT_MS + 5000, '탭을 통한 요청');
  const r = injection?.result;
  if (!r) throw new Error('탭을 통한 요청에 실패했습니다.');
  if (!r.ok) throw httpError(r.status, '', r.html);
  return { html: r.html, finalUrl: r.finalUrl };
}

/** 탭 경유 폴백을 쓸 수 있는 문맥인가. 콘텐츠 스크립트에는 tabs·scripting 이 없다(그쪽은 직접 요청이 곧 탭 안 요청이다). */
export const canTabFetch = () =>
  typeof chrome !== 'undefined' && !!chrome.tabs?.query && !!chrome.scripting?.executeScript;

// 확장의 요청과 사용자가 보고 있는 e-Class의 세션이 다를 수 있다. 이미 열린 탭의
// 오래된 화면은 근거로 삼지 않고, 그 창에서 홈을 새로 조회해 로그인 여부만 돌려받는다.
export async function portalState(url = PORTAL_HOME_URL) {
  const state = await directPortalState(url);
  if (state !== 'expired' || url !== PORTAL_HOME_URL || !canTabFetch()) return state;
  try {
    const tabs = await chrome.tabs.query({ currentWindow: true, url: ORIGIN + '/*' });
    const candidates = tabs.filter(t => t.status === 'complete' && t.url?.startsWith(ORIGIN + '/')
      && !/^\/eclassver4\/account\//i.test(new URL(t.url).pathname));
    const tab = candidates.find(t => t.active) || candidates[0];
    if (!tab) return state;
    const [check] = await withTimeout(chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: async (home, ms) => {
        if (location.origin !== new URL(home).origin) return false;
        const res = await fetch(home, { credentials: 'include', redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(ms) });
        if (!res.ok) return false;
        const html = await res.text();
        return /<img\b[^>]*\bid=["']id-navbar-user-image["']/i.test(html)
          && !/<input\b[^>]*\bid=["']tbPassword["']/i.test(html);
      },
      args: [PORTAL_HOME_URL, PORTAL_PROBE_TIMEOUT_MS],
    }), PORTAL_PROBE_TIMEOUT_MS, 'e-Class 탭 확인');
    if (check?.result === true) return 'alive';
  } catch { /* 탭이 닫혔거나 이동했으면 직접 확인한 결과를 유지한다. */ }
  return state;
}

/* ------------------------------------------------------------ 쓰기 요청(저장·삭제·확정) */

/**
 * 저장·삭제·확정 같은 쓰기 POST 를 직접 보내되 **리다이렉트는 따라가지 않는다**. 여비계산서 앱은 쓰기가 끝나면 302 로 다음 화면(계산서 화면·목록)에
 * 보내는데, 부르는 쪽은 그 화면을 읽지 않고 목록을 다시 읽어 성공을 판정한다. 따라가면 그 화면을 만드는 시간을 그냥 기다린다
 * (2026-11-08 실측: Write/Save 1.79초 가운데 저장 자체 0.43초, 계산서 화면 따라 받기 1.35초 — 같은 날 사용자 지정 "1은 줄여주고").
 *   3xx(확장 출처의 fetch 는 type 'opaqueredirect'·status 0 으로 준다) → 보낸 것으로 친다({ redirected: true, html: '' })
 *   2xx → 본문을 돌려준다(서버가 화면을 그대로 돌려준 때 — 미인증 안내일 수 있어 부르는 쪽이 본다)
 *   4xx·5xx·네트워크 오류 → 던진다(본문을 달아서, directFetch 와 같다)
 * 직접 요청뿐이다 — 읽기가 탭 경유로 된 환경에서는 부르는 쪽이 전처럼 siteFetch 로 보낸다.
 * @returns {Promise<{html: string, finalUrl: string, redirected: boolean}>}
 */
export async function directSend(url, init) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(url, { credentials: 'include', ...init, redirect: 'manual', signal: ac.signal });
    if (res.type === 'opaqueredirect' || res.status === 0 || (res.status >= 300 && res.status < 400)) {
      return { html: '', finalUrl: url, redirected: true };
    }
    if (!res.ok) {
      const body = await decodeResponse(res).catch(() => '');
      throw httpError(res.status, res.statusText, body);
    }
    return { html: await decodeResponse(res), finalUrl: res.url || url, redirected: false };
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`응답이 ${REQUEST_TIMEOUT_MS / 1000}초 안에 오지 않았습니다.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------------------------------------ 본 요청 */

/**
 * 조회는 현재 eclass 탭을 우선한다. 없거나 실패하면 직접 요청 → 탭 경유 → 포털 상태 확인 순이다.
 * POST는 기존 직접 요청 우선 순서를 유지한다.
 *
 * 앱이 "sign in" 을 돌려줬다고 바로 "로그인하세요" 라고 하지 않는다. 포털이 살아 있는지 확인해
 *   - 포털도 풀렸으면: 만료됐다고, 다시 로그인하면 자동으로 이어진다고 말한다(portal 'expired').
 *   - 포털은 살아 있으면: 한 번 더 시도해 보고(두 요청 사이에 로그인이 돌아왔을 수 있다), 그래도
 *     안 되면 앱만 로그인 정보를 못 받은 것이라고 말한다(portal 'alive').
 * 네트워크 오류·HTTP 오류는 로그인 문제가 아니다 — 그 실패를 그대로 말한다. 예전에는 직접 요청이
 * 실패하고 탭도 없으면 "열려 있는 eclass 탭이 없습니다" 라고 했는데, 그것은 로그인과 무관한 안내였다.
 *
 * @returns {Promise<{html: string, finalUrl: string, via: 'direct'|'current'|'tab'|'retry'}>}
 *   'current' 는 패널 옆 eclass 탭으로 먼저 읽은 것(직접 요청은 해 보지 않았다), 'tab' 은 직접 요청이 안 돼 탭으로 돌아간 것이다
 */
export async function siteFetch(url, init) {
  let directError = null;
  let unauthenticated = false;
  let usedCurrent = false;
  // 패널 옆 eclass 탭의 세션으로 먼저 조회한다. 저장 요청의 실행 순서는 바꾸지 않는다.
  const read = ['GET', 'HEAD'].includes(String(init?.method || 'GET').toUpperCase());
  let sameOrigin = false;
  try { sameOrigin = new URL(url, ORIGIN).origin === ORIGIN; } catch { /* normal request reports bad URLs */ }
  if (read && sameOrigin && canTabFetch()) {
    const current = await currentSiteTab(ORIGIN);
    if (current) {
      usedCurrent = true;
      try {
        const r = await tabFetch(url, init, current);
        // via 'tab' 은 "직접 요청이 막혀 탭으로 돌아갔다"는 뜻이라 부르는 쪽이 쓰기(multipart)를 막는다(src/trip.js·memo.js·stdboard.js).
        // 여기는 막힌 것이 아니라 옆 탭을 먼저 쓴 것뿐이다 — 'current' 로 가른다(2026-11-20: eclass 탭이 옆에 있으면 숙박 줄 지우기·
        // `상한`·사후정산 올리기가 "확장의 직접 요청이 막혀"로 거절되던 것).
        if (!looksUnauthenticated(r.html)) return { ...r, via: 'current' };
        unauthenticated = true;
      } catch { /* direct request remains available */ }
    }
  }
  try {
    const r = await directFetch(url, init);
    if (!looksUnauthenticated(r.html)) return { ...r, via: 'direct' };
    unauthenticated = true;
  } catch (err) {
    directError = err;
  }

  // 탭 경유. 탭이 없으면 그냥 다음으로 넘어간다 — 없는 것은 실패가 아니다.
  if (canTabFetch() && !usedCurrent && (read || !unauthenticated)) {
    try {
      const r = await tabFetch(url, init);
      if (!looksUnauthenticated(r.html)) return { ...r, via: 'tab' };
      unauthenticated = true;
    } catch (err) {
      if (!(err instanceof NoTabError)) {
        if (directError) throw directError;
        throw err;
      }
    }
  }

  // 미인증을 본 적이 없으면 로그인 문제가 아니다. 막힌 네트워크를 "로그인하세요" 로 둔갑시키지 않는다.
  if (!unauthenticated) throw directError || new Error('요청에 실패했습니다.');

  const portal = await portalState();
  if (read && portal === 'alive') {
    try {
      const r = await directFetch(url, init);
      if (!looksUnauthenticated(r.html)) return { ...r, via: 'retry' };
    } catch { /* 아래에서 안내한다 */ }
  }
  throw new AuthError(LOGIN_MESSAGE[portal] || LOGIN_MESSAGE.unknown, { portal });
}

/**
 * 사이트에서 파일을 바이트 그대로 받는다 — 전자결재 첨부 내려받기(Manager/AttachFileDown.aspx?…&View=0). 선행 품의의 견적서를 구매요청서에 다시 붙이려고
 * (2026-10-17 사용자 지정 "그 의뢰서는 구매공문과 연동" — src/gmprior.js). 직접 요청뿐이다(host_permissions 로 쿠키가 실린다 — 탭 경유는 바이트를 넘기기 무거워 두지 않았다).
 * HTML 이 오면 파일이 아니다 — 미인증 화면이면 AuthError, 그 밖은 오류. 파일은 커서 보통 요청의 세 배를 기다린다.
 * @returns {Promise<{bytes: Uint8Array, type: string, name: string}>} type 은 Content-Type 의 앞부분, name 은 Content-Disposition 의 파일 이름(없으면 빈 글)
 */
export async function siteFetchBytes(url) {
  const ac = new AbortController();
  const ms = REQUEST_TIMEOUT_MS * 3;
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const res = await fetch(url, { credentials: 'include', redirect: 'follow', signal: ac.signal });
    const type = String(res.headers?.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const buf = await res.arrayBuffer();
    const asText = () => new TextDecoder('utf-8').decode(buf.slice(0, 20000));
    if (!res.ok) throw httpError(res.status, res.statusText, /html/.test(type) ? asText() : '');
    if (!type || /^text\/html/.test(type)) {
      if (looksUnauthenticated(asText())) throw new AuthError(LOGIN_MESSAGE.unknown);
      throw new Error('파일이 아니라 화면이 왔습니다');
    }
    const m = String(res.headers?.get('content-disposition') || '').match(/filename\*?=(?:UTF-8''|utf-8'')?"?([^";]+)/i);
    let name = '';
    try { name = m ? decodeURIComponent(m[1].trim()) : ''; } catch { name = m ? m[1].trim() : ''; }
    return { bytes: new Uint8Array(buf), type, name };
  } catch (err) {
    if (err.name === 'AbortError') throw new Error(`파일이 ${ms / 1000}초 안에 오지 않았습니다.`);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
