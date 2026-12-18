// 회신 본문의 하이퍼링크 — 받을 서류·받을 것과 이름이 닿으면 내려받아 그 회신의 첨부처럼 금고에 두고 서류 검사·받을 것 판정에 넣는다
// (2026-12-18 사용자 지정: "하이퍼링크가 있으면 이름에 그런 내용이라면 다운로드 받아서 수신으로 처리 하도록 해줘").
//
//   bodyLinks   받아 둔 본문(HTML·글) → 그 사람이 쓴 부분의 링크 [{ url, text }] — 인용한 원문(내가 보낸 메일)은 뗀다. 주소는 http·https 만, Outlook 안전 링크는 푼다.
//   linkWants   그 곳에 받을 것의 이름 — 자문이면 맡은 건 제목과 서류 이름(의견서·신분증·통장·동의서·이력서 …), 일반 메일이면 받을 것(파일)의 이름과 보낸 양식 이름.
//   pickLinks   이름이 닿는 링크(강한 말은 글자만, 약한 말은 확장자 있는 파일 이름이 있을 때만) — 저절로 받는다. 이름 없는 대용량 첨부·파일 공유 링크는 'share'
//               (저절로 받지 않고 '받지 않음' 줄로 사람에게). 서명·홈페이지·SNS·수신 거부 따위는 버린다. 기준은 fable·astra 와 정함(2026-12-18).
//   fetchLink   내려받기 — fetch·권한 확인(allowed)은 인자로 받는다(이 파일은 chrome·fetch 를 모른다). 쿠키를 보내지 않고(credentials:'omit') 넘겨 주기(리디렉션)는 따라가지 않으며 받은 파일은 열지 않는다.
//   linkFailLine 받지 못한 링크 한 줄(서류 줄·받을 것 줄·받은 회신 카드가 같이 쓴다) — 까닭 · 링크 열기 · 다시 받기 · 파일 넣기.
//
// import 할 때는 아무것도 부르지 않는다(test/wiring.test.mjs 가 jsdom 에서 sidepanel.js 를 통째로 import). 링크 주소·메일 주소는 활동 로그에 넘기지 않는다(부르는 쪽 몫).
import { ownText } from './asks.js';
import { asBytes, unzip } from './ooxml/zipread.js';

/** 링크 훑기의 판 — 올리면 받아 둔 회신을 한 번 더 훑는다(reply.linkScan). */
export const LINK_RULES = 1;
const MiB = 1024 * 1024;
/** 링크 하나의 크기 상한·시간 상한, 회신 하나에서 받을 링크 수, 한 번에(갱신 한 번) 받을 링크 수. */
export const LINK_MAX_BYTES = 25 * MiB;
export const LINK_TIMEOUT_MS = 30_000;
export const LINK_PER_REPLY = 5;
export const LINK_PER_RUN = 12;
const MAX_LINKS = 60;

/** 받지 못한 까닭(코드 → 화면 글). 코드만 장부에 둔다. */
export const LINK_WHY = Object.freeze({
  permission: '사이트 접근 권한이 없음 — 다시 받기를 누르면 묻습니다',
  login: '로그인·권한이 필요한 페이지',
  expired: '만료되었거나 없는 파일',
  large: `너무 큼(${LINK_MAX_BYTES / MiB}MB 넘음)`,
  page: '파일이 아닌 웹 페이지(내려받기·로그인 화면)',
  empty: '빈 파일',
  timeout: '시간 초과',
  network: '연결 실패',
  http: '서버 오류',
  blocked: '열 수 없는 주소',
  save: '금고에 담지 못함',
  // fable·astra 와 정함(2026-12-18): 이름이 닿지 않는 대용량 첨부는 저절로 받지 않고, 다른 주소로 넘겨 주는 링크는 따라가지 않는다.
  unnamed: '이름 없는 대용량 첨부 — 받기를 누르면 받습니다',
  redirect: '다른 주소로 넘겨 주는 링크 — 링크 열기로 받으세요',
});
export const linkWhyText = (why) => LINK_WHY[why] || LINK_WHY.network;

const str = (x) => (typeof x === 'string' ? x : x == null ? '' : String(x));
const arr = (x) => (Array.isArray(x) ? x : []);
const lower = (s) => str(s).trim().toLowerCase();
const oneLine = (s, max = 200) => str(s).replace(/\s+/g, ' ').trim().slice(0, max);
const compact = (s) => str(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const leaf = (p) => str(p).split(/[\\/]/).pop();

/* ---------------------------------------------------------- 주소 */

/** 내부망·이 PC 의 주소인가 — 바깥 메일의 링크로 이 PC 의 서버(MCP·다리 따위)나 사내망을 부르지 않는다. */
function privateHost(host) {
  const h = lower(host).replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h.includes(':')) return h === '::' || h === '::1' || /^f[cd]/.test(h) || /^fe80/.test(h) || /^::ffff:/.test(h);
  if (h === 'localhost' || /\.(?:localhost|local|internal|lan|home|corp|intranet)$/.test(h) || !h.includes('.')) return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

/** Outlook 안전 링크(…safelinks.protection.outlook.com/?url=…)는 원래 주소로. */
function unwrap(u) {
  if (/(^|\.)safelinks\.protection\.outlook\.com$/i.test(u.hostname)) {
    const inner = u.searchParams.get('url');
    if (inner) { try { return new URL(inner); } catch { /* 아래로 */ } }
  }
  return u;
}

/** 받을 수 있는 링크 주소 — http·https 만, 계정이 박힌 주소·내부 주소는 '' . 안전 링크는 푼다. */
export function linkUrl(raw) {
  const s = str(raw).trim();
  if (!s) return '';
  try {
    const u = unwrap(new URL(s));
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (u.username || u.password || privateHost(u.hostname)) return '';
    u.hash = '';
    return u.href.length <= 2048 ? u.href : '';
  } catch {
    return '';
  }
}
/** 주소의 사이트(권한을 묻는 단위) — 'https://host/*'. */
export const originPattern = (url) => { try { return `${new URL(url).origin}/*`; } catch { return ''; } };
/** 화면에 보일 사이트 이름. */
export const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };

/* ---------------------------------------------------------- 본문에서 뽑기 */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => str(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, k) => {
  if (k[0] === '#') {
    const cp = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
    return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
  }
  return NAMED[k.toLowerCase()] ?? m;
});
const attr = (attrs, name) => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(str(attrs));
  return m ? decode(m[1] ?? m[2] ?? m[3] ?? '') : '';
};
// 인용한 원문의 시작 — 이 자리 앞에 인용 머리 줄을 넣어 ownText 가 거기서 끊게 한다(Outlook·Gmail·국내 웹메일의 꼴).
const QUOTE_START = /<(?:div|span|table|p)\b[^>]*\b(?:id\s*=\s*["']?(?:divRplyFwdMsg|appendonsend|mail-editor-reference-message-container|x_divRplyFwdMsg)|class\s*=\s*["'][^"']*\b(?:gmail_quote|moz-cite-prefix|yahoo_quoted|__se_quote|mail_quote)\b)[^>]*>|<blockquote\b[^>]*>/gi;
const QUOTE_LINE = '\n-----Original Message-----\n';
const BLOCK = /<\/?(?:p|div|tr|table|li|ul|ol|h[1-6]|section|article|header|footer|center)\b[^>]*>|<br\b[^>]*>|<hr\b[^>]*>/gi;
const BARE = /\bhttps?:\/\/[^\s<>"'`()[\]{}]+[^\s<>"'`()[\]{}.,;:!?。，]/gi;
const MARK = (i) => `\u0002${i}\u0003`;
const MARKS = /\u0002(\d+)\u0003/g;

/**
 * 받아 둔 본문 → 그 사람이 쓴 부분(인용한 원문 위)의 링크. HTML 이면 <a href> 와 글 속 맨 주소, 글이면 맨 주소. 같은 주소는 한 번, 앞 60개까지.
 * 메일의 HTML 은 화면 요소가 되지 않는다 — 글자로만 다룬다.
 * @returns {{ url: string, text: string }[]}
 */
export function bodyLinks(content, contentType = 'html') {
  const src = str(content);
  if (!src) return [];
  const html = /html/i.test(str(contentType)) || /<a\b[^>]*\bhref\s*=/i.test(src);
  const anchors = [];
  let text = src;
  if (html) {
    text = src
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(QUOTE_START, (m) => QUOTE_LINE + m)
      .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (m, attrs, inner) => {
        const i = anchors.push({ href: attr(attrs, 'href'), text: oneLine(decode(inner.replace(/<[^>]*>/g, ' '))) }) - 1;
        return ` ${MARK(i)} ${inner} `;
      })
      .replace(/\s+/g, ' ')
      .replace(BLOCK, '\n')
      .replace(/<[^>]*>/g, ' ');
    text = decode(text);
  }
  const own = ownText(text);
  const out = [];
  const seen = new Set();
  const add = (raw, label) => {
    const url = linkUrl(raw);
    if (!url || seen.has(url) || out.length >= MAX_LINKS) return;
    seen.add(url);
    out.push({ url, text: oneLine(label) });
  };
  for (const m of own.matchAll(MARKS)) { const a = anchors[Number(m[1])]; if (a) add(a.href, a.text); }
  for (const m of own.replace(MARKS, ' ').matchAll(BARE)) add(m[0], '');
  return out;
}

/* ---------------------------------------------------------- 받을 것의 이름 · 고르기 */

// 자문 서류의 이름(consult.js common·consultbundle.js PERSONAL_NAME 과 같은 말) — 링크 글자·파일 이름에 있으면 그 서류일 수 있다(fable·astra 와 정함, 2026-12-18).
// 강한 말은 글자만 닿아도 받고, 약한 말(서명·소속 링크에도 흔히 나오는 말)은 링크에 확장자 있는 파일 이름이 있을 때만 받는다 — '자문 서류_백준식.pdf' 는 받고 '자문위원 프로필' 은 받지 않는다.
const CONSULT_STRONG = ['의견서', '신분증', '주민등록', '면허증', '여권', '외국인등록', '통장', '동의서', '이력서', 'passport', 'resume'];
const CONSULT_WEAK = ['자문', '서류', '경력', '개인정보', '계좌'];
// 받을 것·양식 이름을 낱말로 나눌 때 버리는 흔한 말 — 이것만 닿아서는 그 파일이라 볼 수 없다.
const GENERIC = new Set(['사본', '파일', '자료', '문서', '양식', '제출', '송부', '첨부', '요청', '관련', '기타', '최종', '수정', '확인', '내용', '회신', '안내', '서식', '원본', 'pdf', 'docx', 'xlsx', 'hwp', 'zip']);
/** 이름 하나 → 통째(all — 강한 말)와 쪼갠 조각(parts — 약한 말). */
const words = (label) => {
  const all = compact(label);
  const parts = str(label).normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).map(compact).filter((w) => w.length >= 2 && !GENERIC.has(w) && w !== all);
  return { all: all.length >= 2 && !GENERIC.has(all) ? [all] : [], parts };
};

/**
 * 받을 곳 하나(key)에 받을 것의 이름 — 링크를 고르는 낱말(compact). 자문 메일이면 그 위원이 맡은 건 제목과 자문 서류 이름, 일반 메일이면 받을 것(파일)의 이름과
 * 내가 보낸 양식(xlsx·docx — 회신이 채워 보낸다)의 이름. strong 은 글자만 닿아도(서류 이름·건 제목·받을 것·양식 이름 통째), weak 는 링크에 파일 이름이 있을 때만
 * (자문·서류·경력·개인정보·계좌와 이름을 쪼갠 조각). 받을 것이 하나도 없는 메일은 둘 다 빈 목록(링크를 받지 않는다).
 * @returns {{ strong: string[], weak: string[] }}
 */
export function linkWants(item, key) {
  const strong = new Set(), weak = new Set();
  const add = ({ all, parts }) => { for (const w of all) strong.add(w); for (const w of parts) weak.add(w); };
  if (item?.consult) {
    const e = arr(item.expect).find((x) => x.key === key);
    const address = lower(e?.addresses?.[0]);
    const entry = arr(item.consult.assignments).find((a) => lower(a.address) === address);
    for (const t of arr(entry?.topics)) add(words(t));
    for (const w of CONSULT_STRONG) strong.add(compact(w));
    for (const w of CONSULT_WEAK) weak.add(compact(w));
  } else {
    for (const a of arr(item?.asks?.list)) if (a?.kind === 'file') add(words(a.label));
    for (const t of arr(item?.templates)) add(words(str(t.name).replace(/\.[^.]+$/, '')));
  }
  for (const w of strong) weak.delete(w);
  return { strong: [...strong].filter(Boolean), weak: [...weak].filter(Boolean) };
}
/** 받을 것의 이름이 하나라도 있는가(없으면 링크를 보지 않는다). */
export const hasWants = (wants) => !!(arr(wants?.strong).length || arr(wants?.weak).length);

const FILE_EXT = /\.(?:pdf|docx?|docm|hwpx?|xlsx?|xlsm|pptx?|zip|7z|rar|jpe?g|png|gif|bmp|tiff?|webp|heic|txt|csv|rtf|odt)$/i;
// 대용량 첨부·파일 공유 — 사이트 · 링크 글자 · 주소 꼴.
const SHARE_HOST = /(?:^|\.)(?:bigfile\.mail\.naver\.com|mybox\.naver\.com|drive\.google\.com|drive\.usercontent\.google\.com|docs\.google\.com|dropbox\.com|dropboxusercontent\.com|1drv\.ms|onedrive\.live\.com|sharepoint\.com|wetransfer\.com|we\.tl|box\.com|icloud\.com|mail\.daum\.net|bigmail\.daum\.net|tmailor\.com)$/i;
const SHARE_TEXT = /대용량|첨부\s*파일|다운\s*로드|내려\s*받기|파일\s*받기|download|attachment/i;
const SHARE_PATH = /big\s*file|large\s*file|bigattach|bigmail|download|filedown|getfile|attach/i;
// 받지 않는 링크 — 수신 거부·개인정보 처리방침·SNS·지도·메일 보내기 따위.
const NEVER = /unsubscribe|수신\s*거부|opt[-_ ]?out|구독\s*(?:취소|해지)|개인\s*정보\s*처리\s*방침|privacy|(?:^|[./])(?:facebook|instagram|twitter|linkedin|youtube|tiktok|band\.us|pf\.kakao|story\.kakao|blog\.naver|cafe\.naver|map\.naver|maps\.google|map\.kakao)\b|(?:^|\.)x\.com\//i;

/** 주소의 파일 이름 — 경로의 끝이나 filename=·name=·file= 값이 파일 꼴이면 그것. 없으면 ''. */
export function urlFileName(url) {
  try {
    const u = new URL(url);
    const tail = (() => { try { return decodeURIComponent(leaf(u.pathname)); } catch { return leaf(u.pathname); } })();
    if (FILE_EXT.test(tail)) return tail;
    for (const k of ['filename', 'fileName', 'file_name', 'name', 'file', 'fn']) {
      const v = leaf(u.searchParams.get(k) || '');
      if (FILE_EXT.test(v)) return v;
    }
  } catch { /* 아래로 */ }
  return '';
}

/**
 * 받을 링크를 고른다 — ① 링크 글자·주소의 파일 이름이 받을 것의 이름과 닿는 것(why 'name' — 저절로 받는다): 강한 말은 글자만 닿아도, 약한 말은 확장자 있는 파일 이름이
 * 있을 때만. ② 이름은 닿지 않지만 대용량 첨부·파일 공유로 보이는 것(why 'share' — 저절로 받지 않고 '받지 않음' 줄로 사람에게, fable·astra 와 정함 2026-12-18).
 * 받지 않는 링크(NEVER)·사이트 첫 화면(경로 없음)·이미 받은 주소(skip)는 버린다. 이름이 닿는 것이 먼저, 회신마다 LINK_PER_REPLY 개까지.
 * wants 가 비었으면(받을 것이 없는 메일) 아무것도 고르지 않는다. wants 가 배열이면 모두 강한 말로 본다.
 * @param {{ strong: string[], weak: string[] }|string[]} wants
 * @returns {{ url: string, text: string, name: string, why: 'name'|'share' }[]}
 */
export function pickLinks(links, wants, { skip = new Set(), max = LINK_PER_REPLY } = {}) {
  const ok = (w) => w && w.length >= 2;
  const strong = (Array.isArray(wants) ? wants : arr(wants?.strong)).filter(ok);
  const weak = (Array.isArray(wants) ? [] : arr(wants?.weak)).filter(ok);
  if (!strong.length && !weak.length) return [];
  const named = [], shared = [];
  for (const l of arr(links)) {
    const url = linkUrl(l?.url);
    if (!url || skip.has(url)) continue;
    const text = oneLine(l?.text);
    if (NEVER.test(url) || NEVER.test(text)) continue;
    let u;
    try { u = new URL(url); } catch { continue; }
    const fromUrl = urlFileName(url);
    const fromText = FILE_EXT.test(text) ? leaf(text) : '';
    const name = fromUrl || fromText;
    const hay = compact(`${text} ${name}`);
    const root = (u.pathname === '/' || !u.pathname) && !u.search;
    const share = SHARE_HOST.test(u.hostname) || SHARE_TEXT.test(text) || SHARE_PATH.test(u.pathname + u.search);
    const hit = strong.some((w) => hay.includes(w)) || (!!name && weak.some((w) => hay.includes(w)));
    if (!root && hit) named.push({ url, text, name, why: 'name' });
    else if (!root && share && (SHARE_HOST.test(u.hostname) || SHARE_TEXT.test(text) || !!name)) shared.push({ url, text, name, why: 'share' });
  }
  return [...named, ...shared].slice(0, Math.max(0, max));
}

/* ---------------------------------------------------------- 내려받기 */

/** 파일 이름으로 쓸 수 있게 — 경로·제어 문자·윈도 금지 글자를 빼고 120자. */
export function safeFileName(name, fallback = '링크 파일') {
  const s = leaf(name).normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (!s) return fallback;
  if (s.length <= 120) return s;
  const ext = /\.[a-z0-9]{1,5}$/i.exec(s)?.[0] || '';
  return s.slice(0, 120 - ext.length) + ext;
}

/** 헤더 값(바이트를 한 글자씩 받은 글)이 UTF-8 이면 풀어 준다 — 국내 서버가 filename="한글.pdf" 를 그대로 보내는 일이 많다. */
function utf8Of(s) {
  if (!/[\u0080-ÿ]/.test(s) || /[^\u0000-ÿ]/.test(s)) return s;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } catch { return s; }
}
/** Content-Disposition 의 파일 이름 — filename*=UTF-8''… 이 먼저, 그 다음 filename="…"(% 꼴이면 푼다). */
export function dispositionName(value) {
  const v = str(value);
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(v);
  if (star) { try { return leaf(decodeURIComponent(star[2].trim().replace(/^"|"$/g, ''))); } catch { /* 아래로 */ } }
  const m = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(v);
  if (!m) return '';
  let name = (m[1] ?? m[2] ?? '').trim();
  if (/%[0-9a-f]{2}/i.test(name)) { try { name = decodeURIComponent(name); } catch { /* 그대로 */ } }
  return leaf(utf8Of(name));
}

/** 바이트 머리로 본 형식 — 이름에 확장자가 없을 때 붙인다. */
function sniffExt(b) {
  const h = (n) => b[n];
  if (b.length >= 4 && h(0) === 0x25 && h(1) === 0x50 && h(2) === 0x44 && h(3) === 0x46) return 'pdf';
  if (b.length >= 4 && h(0) === 0x50 && h(1) === 0x4b && (h(2) === 3 || h(2) === 5)) return 'zip';
  if (b.length >= 3 && h(0) === 0xff && h(1) === 0xd8 && h(2) === 0xff) return 'jpg';
  if (b.length >= 4 && h(0) === 0x89 && h(1) === 0x50 && h(2) === 0x4e && h(3) === 0x47) return 'png';
  return '';
}
const looksHtml = (b) => /^\s*(?:<!doctype\s+html|<html|<head|<body|<script|<meta)/i.test(new TextDecoder('utf-8').decode(b.subarray(0, 512)).replace(/^﻿/, ''));

async function readCapped(res, max) {
  const reader = res.body?.getReader?.();
  if (!reader) {
    const buf = new Uint8Array(await res.arrayBuffer());
    return buf.byteLength > max ? null : buf;
  }
  const chunks = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch { /* 이미 끊김 */ } return null; }
    chunks.push(value);
  }
  const out = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.byteLength; }
  return out;
}
const drop = (res) => { try { res.body?.cancel?.(); } catch { /* 이미 닫힘 */ } };

/**
 * 링크 하나를 내려받는다 — 던지지 않는다. 쿠키·자격을 보내지 않고(credentials 'omit' — 링크가 그 사람으로 무엇을 하지 않게), 리퍼러를 싣지 않는다. 다른 주소로 넘겨 주면
 * 따라가지 않고 why 'redirect'(권한을 받은 그 사이트 밖·내부 주소로 요청이 나가지 않게).
 * 받은 것이 웹 페이지(로그인·내려받기 화면)면 파일이 아니다. 받은 파일은 열지 않는다(이름·바이트만 돌려준다).
 * @param {string} url
 * @param {{ fetch: typeof fetch, allowed?: (url: string) => Promise<boolean>, text?: string, maxBytes?: number, timeoutMs?: number }} opts
 *   allowed 는 그 사이트에 닿을 권한이 있는가(확장의 선택 권한) — 없으면 묻지 않고 why 'permission' 으로 돌아온다(묻기는 사람이 누를 때).
 * @returns {Promise<{ ok: true, name: string, contentType: string, bytes: Uint8Array, size: number } | { ok: false, why: string, status?: number }>}
 */
export async function fetchLink(url, { fetch: get, allowed = null, text = '', maxBytes = LINK_MAX_BYTES, timeoutMs = LINK_TIMEOUT_MS } = {}) {
  const safe = linkUrl(url);
  if (!safe) return { ok: false, why: 'blocked' };
  if (typeof get !== 'function') return { ok: false, why: 'network' };
  if (typeof allowed === 'function') {
    let ok = false;
    try { ok = await allowed(safe); } catch { ok = false; }
    if (!ok) return { ok: false, why: 'permission' };
  }
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    let res;
    try {
      // 넘겨 주기(리디렉션)는 따라가지 않는다 — 권한을 받은 그 사이트 밖(다른 서버·내부 주소)으로 요청이 나가지 않게(fable·astra 와 정함 2026-12-18).
      res = await get(safe, { method: 'GET', credentials: 'omit', redirect: 'manual', referrerPolicy: 'no-referrer', cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}) });
    } catch {
      return { ok: false, why: ctl?.signal.aborted ? 'timeout' : 'network' };
    }
    // 브라우저는 넘겨 주는 응답을 opaqueredirect(status 0)로, Node 는 3xx 그대로 준다.
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) { drop(res); return { ok: false, why: 'redirect' }; }
    if (res.url && !linkUrl(res.url)) { drop(res); return { ok: false, why: 'blocked' }; }
    if (res.status === 401 || res.status === 403 || res.status === 407) { drop(res); return { ok: false, why: 'login', status: res.status }; }
    if (res.status === 404 || res.status === 410) { drop(res); return { ok: false, why: 'expired', status: res.status }; }
    if (!res.ok) { drop(res); return { ok: false, why: 'http', status: res.status }; }
    const type = lower(res.headers?.get?.('content-type')).split(';')[0];
    const given = dispositionName(res.headers?.get?.('content-disposition'));
    const length = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(length) && length > maxBytes) { drop(res); return { ok: false, why: 'large' }; }
    if (!given && /^(?:text\/html|application\/xhtml\+xml)$/.test(type)) { drop(res); return { ok: false, why: 'page' }; }
    let bytes;
    try { bytes = await readCapped(res, maxBytes); } catch { return { ok: false, why: ctl?.signal.aborted ? 'timeout' : 'network' }; }
    if (!bytes) return { ok: false, why: 'large' };
    if (!bytes.byteLength) return { ok: false, why: 'empty' };
    if (!given && looksHtml(bytes)) return { ok: false, why: 'page' };
    let name = safeFileName(given || urlFileName(res.url || safe) || urlFileName(safe) || (FILE_EXT.test(text) ? leaf(text) : ''), '');
    const ext = sniffExt(bytes);
    if (!name) name = `링크 파일${ext ? `.${ext}` : ''}`;
    else if (!/\.[a-z0-9]{1,5}$/i.test(name) && ext) name += `.${ext}`;
    return { ok: true, name, contentType: type || (ext === 'pdf' ? 'application/pdf' : ext === 'zip' ? 'application/zip' : 'application/octet-stream'), bytes, size: bytes.byteLength };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** 받은 ZIP 안의 파일 이름들(풀지 않고 이름만, 50개까지) — 서류 줄이 ZIP 속 파일도 링크에서 온 것으로 보이게. ZIP 이 아니거나 깨졌으면 []. */
export async function zipNames(bytes, name = '') {
  if (!/\.zip$/i.test(str(name))) return [];
  const names = [];
  try {
    await unzip(asBytes(bytes), { maxEntries: 500, want: (n) => { if (names.length < 50 && !/(^|\/)(?:__MACOSX|\.DS_Store|\._|~\$)|\/$/.test(n)) names.push(leaf(n)); return false; } });
  } catch { /* 깨진 ZIP 은 이름 없이 */ }
  return names;
}

/** 링크에서 받은 파일의 첨부 id — 같은 회신·같은 주소는 같은 id(다시 받으면 덮는다). */
export function linkId(url) {
  let h = 0x811c9dc5;
  for (const c of str(url)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return `link:${h.toString(16).padStart(8, '0')}`;
}

/* ---------------------------------------------------------- 화면(서류 줄·받을 것 줄·회신 카드가 같이 쓴다) */

/** 받을 곳(key)에 이어진 회신(거부·메일 보안 알림 빼고)의 받지 못한 링크들 — 줄마다 { replyId, url, text, name, why }. */
export function linkFailsOf(item, key) {
  return arr(item?.replies)
    .filter((r) => r && r.key === key && r.kind === 'reply' && r.review !== 'rejected' && r.via !== 'block')
    .flatMap((r) => arr(r.linkFails).map((f) => ({ ...f, replyId: r.id })));
}

// 서류 이름 견주기 — 검사 결과의 이름(가림·자름이 들어간 것)과 첨부 이름을 글자만 남겨 견준다.
const nameKey = (s) => leaf(s).normalize('NFKC').toLowerCase().replace(/\S+@\S+/g, '').replace(/[^\p{L}]/gu, '');
/**
 * 서류 줄의 파일 이름이 링크에서 받은 파일인가 — 첨부 목록(받을 곳의 것)에서 링크 파일(과 그 ZIP 속 이름)과 같은 이름이고, 메일에 붙어 온 첨부에는 그 이름이 없을 때.
 * → (name) => boolean
 */
export function linkNameTest(attachments) {
  const link = new Set(), mail = new Set();
  for (const a of arr(attachments)) {
    const set = a?.link ? link : mail;
    set.add(nameKey(a?.name));
    for (const n of arr(a?.link?.files)) link.add(nameKey(n));
  }
  link.delete('');
  return (name) => { const k = nameKey(name); return !!k && link.has(k) && !mail.has(k); };
}

/** 받지 못한 링크 한 줄의 글 — "링크 — 받지 못함(까닭)", 저절로 받지 않은 이름 없는 대용량 첨부는 "링크 — 받지 않음(…)". */
export const linkFailText = (f) => `링크 — ${f?.why === 'unnamed' ? '받지 않음' : '받지 못함'}(${linkWhyText(f?.why)})`;

/**
 * 받지 못한 링크 한 줄(<li>) — 까닭 · 링크 글자(없으면 사이트) · 링크 열기(새 탭에서 사람이 받는다) · 다시 받기(그 사이트의 접근 권한을 묻고 다시 — 이름 없는 대용량 첨부는
 * '받기', 넘겨 주는 링크는 다시 받아도 같으니 두지 않는다) · 파일 넣기(사람이 받은 파일을 그 회신의 첨부로). 메일에서 온 글·주소는 escape 한다. 단추는 data-link-act — panel.js 가 받는다.
 */
export function linkFailLine(esc, f, { busy = false } = {}) {
  const what = oneLine(f?.name || f?.text, 120) || hostOf(f?.url) || '링크';
  const data = `data-reply="${esc(f?.replyId || '')}" data-url="${esc(f?.url || '')}"`;
  const unnamed = f?.why === 'unnamed';
  const get = f?.why === 'redirect' ? ''
    : `<button type="button" class="small ghost" data-link-act="get" ${data}${busy ? ' disabled' : ''} title="${unnamed ? '그 사이트의 접근 권한을 묻고 받아 봅니다 — 서류 검사가 무슨 서류인지 가립니다' : '그 사이트의 접근 권한을 묻고 다시 받아 봅니다'}">${busy ? '받는 중…' : unnamed ? '받기' : '다시 받기'}</button>`;
  const put = `파일 넣기<input type="file" class="mt-link-file" data-link-put ${data} aria-label="${esc(`${what} — 받은 파일 넣기`)}">`;
  return `<li class="mt-link-fail" ${data}><span class="mt-link-what"><span class="mt-link-why">${esc(linkFailText(f))}</span>`
    + `<small title="${esc(f?.url || '')}">${esc(what)} · ${esc(hostOf(f?.url))}</small></span>`
    + '<span class="mt-link-acts">'
    + `<button type="button" class="small ghost" data-link-act="open" ${data} title="링크를 새 탭에서 엽니다 — 받은 파일은 '파일 넣기'로 이 회신에 넣으세요">링크 열기</button>`
    + get
    + `<label class="small ghost mt-link-put" title="링크를 열어 받은 파일을 넣으면 이 회신의 첨부처럼 서류 검사에 들어갑니다">${put}</label>`
    + '</span></li>';
}
