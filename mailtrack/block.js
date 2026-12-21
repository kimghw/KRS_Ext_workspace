// 사내 메일 보안(block@krs.co.kr)의 인증 요청 알림 → 붙잡힌 원 메일(보낸 사람·제목·받는 사람)로 풀기(순수).
//
// 2026-10-16 사용자 지정: "메일 수신대기 기능에서 보낸 메일의 경우 block@krs.co.kr 로 수신한 메일까지 조회해서 회신 확인 할 수 있도록 해줘."
// 외부에서 온 메일 가운데 메일 보안이 인증을 기다리며 붙잡아 둔 것은 받은 편지함에 오지 않고, 대신 block@krs.co.kr 이 알림을 보낸다(같은 날 실제 메일함 확인):
//   제목  '<원 제목> [인증 요청] 본 메일은 인증 요청 메일 입니다. [Certification request] This is an authentication request mail.' (길면 끝이 잘림)
//   본문  HTML 표 'Mail Information'(Subject·From·To·Date) · 'Sender Information'(Envelope From·Header From(이름)·Sender IP·Sender Country) — 행마다 <td>이름</td><td>값</td>
// 알림은 대화 id 가 새 것이라 점수 3 은 못 받는다 — 풀어 낸 보낸 사람·제목으로 점수 2(머리표 뗀 제목이 같고 받을 곳의 사람)를 받게 한다(match.js scoreOf).
// 같은 주소의 '[AntiSpam] 스팸 리포트' 는 알림이 아니다(하루치 목록 — 붙잡힌 메일마다 알림이 따로 온다). 받은 때는 알림의 receivedAt(Exchange 시각) 그대로 둔다
// — 본문의 Date 는 시간대 없는 한국 시각이라 보낸 때와 견주기에 못 쓴다.
// 서버 쪽 mail_list_period 는 이 주소를 기본으로 걸러 내지만, 갱신이 쓰는 test_handler·mail_fetch_filter 는 거르지 않는다(KR_MS365_mcp spec_도구정의.md 2026-10-16).
//
// 2026-12-16 사용자 지정: "일단 보완메일은 인증 필요하다는 알림 정도만 주면 좋을듯 해" — 풀어 이은 알림(via:'block')은 회신으로 세지 않고(model.js normalizeReply)
// 화면에는 "보안 인증 필요" 알림으로만 선다. 사람이 알림의 [수신] 을 눌러 원 메일이 받은 편지함에 와 이어지면 그 알림은 풀린 것이다(heldOpen).
// 같은 회신 한 통이 알림 카드와 원 메일 카드 둘로 보여 "이건 왜 2건이지?" 가 된 것(같은 날 실제 메일함 — 알림 Date 와 원 메일의 보낸 때가 같았다)을 고친 것.
//
// 2026-12-19 사용자 지정: "이거 수신대기 인 경우 인증누르면 인증+수신이 되도록 해줘" — 알림 본문의 [인증 허용+수신] 링크를 꺼낸다(acceptLink). 화면의 인증 글자가
// 금고에 받아 둔 알림 본문에서 이것을 찾아 새 탭으로 연다(panel.js acceptHeld) — 알림 메일에서 그 단추를 누른 것과 같다.

import { toAddr, normalizeSubject, timeOf } from './model.js';

/** 메일 보안이 알림을 보내는 주소. */
export const BLOCK_FROM = 'block@krs.co.kr';
/** 알림 제목에 붙는 꼬리 — 여기부터 끝까지 떼면 원 제목. */
const NOTICE_TAIL = /\s*\[\s*인증\s*요청\s*\][\s\S]*$/;
/** 같은 주소가 보내는 알림 아닌 것(하루치 스팸 리포트). */
const NOT_NOTICE = /스팸\s*리포트|spam\s*report|\[antispam\]/i;
const ADDRESS = /[^\s<>"'()（）,;:：]+@[^\s<>"'()（）,;:：]+\.[^\s<>"'()（）,;:：]+/;
/** 본문 표에서 읽는 칸(소문자 이름 → 결과 이름). */
const FIELDS = { subject: 'subject', from: 'from', to: 'to', date: 'date', 'envelope from': 'envelopeFrom', 'header from': 'headerFrom' };

const str = (x) => (typeof x === 'string' ? x : x == null ? '' : String(x));

/** 메일 보안이 보낸 메일인가(알림·스팸 리포트 모두). */
export const isBlockFrom = (mail) => toAddr(mail?.from).address === BLOCK_FROM;
/** 붙잡힌 메일 하나의 인증 요청 알림인가 — 보낸 주소가 block@krs.co.kr 이고 스팸 리포트가 아니다(제목 꼬리는 잘릴 수 있어 보지 않는다 — 본문을 읽어 가린다). */
export const isNotice = (mail) => isBlockFrom(mail) && !NOT_NOTICE.test(str(mail?.subject));
/** 알림 제목 → 원 제목(꼬리 '[인증 요청] …' 을 뗀다). 꼬리가 없으면 그대로. */
export const noticeSubject = (subject) => str(subject).replace(NOTICE_TAIL, '').trim();

/**
 * 알림의 본문을 받아 볼 만한가 — 원 제목이 기다리는 항목의 제목과 닿을 때만(알림은 광고·뉴스레터에도 와서 다 받으면 무겁다).
 * 같거나 품거나(점수 2·1), 제목이 잘려 항목 제목의 앞머리일 때.
 */
export function mayMatch(mail, items) {
  const s = normalizeSubject(noticeSubject(mail?.subject));
  if (!s) return false;
  // 더한 메일(followups — 같은 일로 뒤에 보낸 정정·독촉, 2026-12-17)의 제목도 본다 — 그 메일에 온 회신도 이 항목의 것이다.
  return (Array.isArray(items) ? items : []).some((it) => [it, ...(Array.isArray(it?.followups) ? it.followups : [])].some((x) => {
    const k = x?.subjectKey || normalizeSubject(x?.subject);
    return !!k && (s.includes(k) || k.startsWith(s));
  }));
}

/**
 * 제목이 닿지 않아도 본문을 받아 볼 알림인가 — 자문 메일을 보낸 뒤에 온 것(2026-12-16 사용자 지정: "인증안된 메일도 검색해서 확인해 주고"). 자문 위원은 새 제목으로도
 * 보내고, 위원 쪽 서버의 배달 실패 통지('Delivery failure')도 붙잡힌다 — 보낸 사람은 알림의 본문에만 있다. 누구의 것인지는 match.js 가 가린다.
 */
export function mayHold(mail, items) {
  const got = timeOf(mail?.receivedAt);
  return (Array.isArray(items) ? items : []).some((it) => it?.consult && !(got < timeOf(it.sentAt)) && (it.expect || []).some((e) => e.state !== 'excluded'));
}

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITY[e.toLowerCase()] ?? m;
  });
}
/** HTML 조각 → 한 줄 글(태그를 떼고 글자 참조를 풀고 공백을 접는다). */
const textOf = (html) => decode(str(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

/* HTML 의 표 행(<td>이름</td><td>값</td>) → { 이름: 값 } (앞의 것이 이긴다 — Mail Information 표가 먼저 온다) */
function fromRows(html, strict = false) {
  const out = {};
  const body = str(html).replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  // 알림 전체를 싸는 표가 있으면 바깥 tr 이 첫 줄 Subject 를 삼킨다. 자동 인증에서는 안쪽 tr 만 읽는다.
  const rows = strict ? /<tr\b[^>]*>((?:(?!<tr\b)[\s\S])*?)<\/tr\s*>/gi : /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  for (const tr of body.matchAll(rows)) {
    const cells = [...tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => textOf(c[1]));
    if (cells.length < 2) continue;
    const name = FIELDS[cells[0].toLowerCase().replace(/\s*[:：]$/, '')];
    if (strict && name && (cells.length !== 2 || name in out)) return null;
    if (name && !(name in out)) out[name] = cells[1];
  }
  return out;
}
/* 글 본문 → 줄마다 '이름 값' 또는 '이름' 다음 줄의 값 (Mail Information 뒤부터) */
function fromLines(text) {
  const out = {};
  const s = str(text);
  const at = s.search(/mail information/i);
  const lines = (at >= 0 ? s.slice(at) : s).split(/\r?\n/).map((x) => x.replace(/\s+/g, ' ').trim());
  const names = Object.keys(FIELDS).sort((a, b) => b.length - a.length);   // 'envelope from' 이 'from' 보다 먼저
  for (let i = 0; i < lines.length; i++) {
    const low = lines[i].toLowerCase();
    const n = names.find((x) => low === x || low.startsWith(`${x} `) || low.startsWith(`${x}:`) || low.startsWith(`${x}：`));
    if (!n || FIELDS[n] in out) continue;
    let v = lines[i].slice(n.length).replace(/^\s*[:：]?\s*/, '');
    if (!v) { let j = i + 1; while (j < lines.length && !lines[j]) j++; v = lines[j] || ''; }
    out[FIELDS[n]] = v;
  }
  return out;
}

/**
 * 알림 본문 → { subject, from, to, date, envelopeFrom, headerFrom }(글). body 는 { contentType, content } 나 글.
 * 원 메일의 보낸 주소(From, 없으면 Envelope From)를 못 찾으면 null — 알림 꼴이 아니다.
 */
export function parseNotice(body) {
  const b = body && typeof body === 'object' ? body : { contentType: '', content: body };
  const content = str(b.content);
  if (!content.trim()) return null;
  const html = /html/i.test(str(b.contentType)) || /<t[dr][\s>]/i.test(content);
  let f = html ? fromRows(content) : {};
  if (!f.from && !f.envelopeFrom) f = fromLines(html ? decode(content.replace(/<br\s*\/?>|<\/(p|div|tr|td|th|li)>/gi, '\n').replace(/<[^>]*>/g, ' ')) : content);
  const pick = (k) => str(f[k]).trim();
  const out = { subject: pick('subject'), from: pick('from'), to: pick('to'), date: pick('date'), envelopeFrom: pick('envelopeFrom'), headerFrom: pick('headerFrom') };
  return ADDRESS.test(out.from) || ADDRESS.test(out.envelopeFrom) ? out : null;
}

/** 메일 보안 서버 — 알림 본문의 단추 링크는 이 서버의 것만 받는다(다른 곳을 가리키면 알림의 단추가 아니다). */
export const BLOCK_HOST = 'block.krs.co.kr';
/** 알림 본문의 [인증 허용+수신] 단추 글(한·영) — 띄어쓰기를 떼고 소문자로 견준다. */
const ACCEPT_TEXT = new Set(['[인증허용+수신]', '[acceptauthentication+reception]']);
const ANCHOR = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
const isAccept = (label) => ACCEPT_TEXT.has(textOf(label).replace(/\s+/g, '').toLowerCase());
/** 글 본문에서 '[인증 허용+수신] <주소>' 꼴(Outlook 이 글로 바꾼 본문). */
const ACCEPT_PLAIN = /\[\s*(?:인증\s*허용\s*\+\s*수신|accept\s*authentication\s*\+\s*reception)\s*\]\s*<?\s*(https?:\/\/[^\s<>"']+)/i;
/** '인증 만료 시간 : 2027-01-06 22:58'(한국 시각, 시간대 없음) · 'Authentication expiration time ：…'. */
const EXPIRES = /(?:인증\s*만료\s*시간|authentication\s*expiration\s*time)\s*[:：]\s*(\d{4})-(\d\d)-(\d\d)\s+(\d\d):(\d\d)/i;
const expiryOf = (m) => `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00+09:00`;

/** 메일 보안 서버(BLOCK_HOST)의 http(s) 주소면 그 주소, 아니면 ''. */
function blockUrl(s) {
  try {
    const u = new URL(str(s).trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname.toLowerCase() === BLOCK_HOST && !u.username && !u.password ? u.href : '';
  } catch {
    return '';
  }
}

/**
 * 알림 본문 → 메일 보안의 [인증 허용+수신] 링크와 인증 만료 시각(2026-12-19 사용자 지정: "이거 수신대기 인 경우 인증누르면 인증+수신이 되도록 해줘").
 * 알림 메일의 그 단추와 같은 링크다(block.krs.co.kr/mail/set_opt.php?ea=…&id=… — 열면 메일 보안이 보낸 사람을 인증 허용 필터에 올리고 붙잡힌 메일을 받은 편지함으로 보낸다,
 * 같은 날 실제 알림 본문 확인). 메일 보안 서버(BLOCK_HOST)의 http(s) 링크만 받는다 — 없으면 null. expires 는 '+09:00' 을 붙인 ISO, 본문에 없으면 ''.
 * body 는 { contentType, content } 나 글.
 */
export function acceptLink(body) {
  const b = body && typeof body === 'object' ? body : { content: body };
  const content = str(b.content);
  if (!content.trim()) return null;
  let url = '';
  for (const a of content.matchAll(ANCHOR)) {
    if (!isAccept(a[2])) continue;
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(a[1]);
    url = blockUrl(decode(href?.[1] ?? href?.[2] ?? href?.[3] ?? ''));
    if (url) break;
  }
  if (!url) url = blockUrl(ACCEPT_PLAIN.exec(decode(content))?.[1]);
  if (!url) return null;
  const m = EXPIRES.exec(textOf(content));
  return { url, expires: m ? expiryOf(m) : '' };
}

/** 자동 인증은 HTML 단추의 href 하나만 본다. 다른 속성의 값에 든 href 나 data-href 는 쓰지 않는다. */
function actionUrl(attrs) {
  const attr = /\s+([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/gy;
  const end = attrs.trimEnd().length;
  let href;
  while (attr.lastIndex < end) {
    const a = attr.exec(attrs);
    if (!a) return null;
    if (a[1].toLowerCase() !== 'href') continue;
    if (href !== undefined) return null;
    href = decode(a[2] ?? a[3] ?? a[4] ?? '');
  }
  const url = blockUrl(href);
  if (!url) return null;
  const u = new URL(url);
  // URL 이 없애는 기본 포트(:80, :443)만 허용한다. 경로가 고쳐지거나 자격 정보·조각 등이 붙은 주소는 쓰지 않는다.
  const port = u.protocol === 'http:' ? ':80' : ':443';
  if (u.port || u.pathname !== '/mail/set_opt.php' || href.includes('#') ||
      (href !== url && href !== url.replace(BLOCK_HOST, BLOCK_HOST + port))) return null;
  const ea = u.searchParams.get('ea'), id = u.searchParams.get('id');
  if (!/^[a-f\d]{32}$/i.test(ea) || !/^[a-f\d]{128}$/i.test(id) ||
      (u.search !== `?ea=${ea}&id=${id}` && u.search !== `?id=${id}&ea=${ea}`)) return null;
  return { url, ea: ea.toLowerCase(), id: id.toLowerCase() };
}

/** 한·영 허용 단추의 링크가 같고, 같은 알림의 다른 동작은 id 만 같아야 한다. */
function autoUrl(html) {
  const other = [];
  let accept;
  for (const [, attrs, label] of html.matchAll(ANCHOR)) {
    const action = actionUrl(attrs);
    if (isAccept(label)) {
      if (!action || (accept && accept.url !== action.url)) return '';
      accept = action;
    } else if (action) other.push(action);
  }
  return accept && other.every((a) => a.id === accept.id && a.ea !== accept.ea) ? accept.url : '';
}

/** 표 한 칸에서 주소 하나만. 여러 주소에서 첫 주소를 고르거나 Envelope From 으로 대신하지 않는다. */
function singleAddress(value) {
  const s = str(value).replace(/^[^@<>]*<([^<>]+)>$/, '$1').toLowerCase();
  if (s.length > 254 || s.indexOf('@') > 64 || s.startsWith('.') || s.includes('..') || s.includes('.@')) return '';
  return /^[a-z\d.!#$%&'*+/=?^_`{|}~-]+@(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,63}$/.test(s) ? s : '';
}

// Date.parse 가 다음 날로 넘기는 2월 30일이나 24:00 도 거른다.
function validTime(s) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s) || !Number.isFinite(timeOf(s))) return false;
  const local = s.slice(0, 19);
  return new Date(local + 'Z').toISOString().startsWith(local);
}

/**
 * 자동 인증에 쓸 수 있는 알림인지 확인한다. 아직 보낸메일과 견주기 전이며 여기서 링크를 열지는 않는다.
 * 알림 머리와 표의 주소·제목을 따로 맞춘다. 회신 머리표도 이 단계에서는 떼지 않는다.
 * ea 와 id 는 알림의 단추 그대로만 쓴다. 발신 주소나 보낸메일과의 일치 근거로 쓰지 않는다.
 */
export function autoNotice(mail, body, now) {
  if (!isNotice(mail) || mail.isDraft || (mail.sender && toAddr(mail.sender).address !== BLOCK_FROM)) return null;
  const { id, receivedAt, subject: title } = mail;
  const at = timeOf(now);
  if (typeof id !== 'string' || !id.trim() || typeof receivedAt !== 'string' || !validTime(receivedAt) ||
      !Number.isFinite(at) || timeOf(receivedAt) > at || !Array.isArray(mail.to) || mail.to.length !== 1) return null;
  const original = noticeSubject(title);
  if (!original || !/^\[\s*인증\s*요청\s*\]\s*본\s*메일은\s*인증\s*요청\s*메일\s*입니다\./.test(str(title).trim().slice(original.length).trim())) return null;
  const raw = typeof body === 'string' ? body : body?.content;
  if (typeof raw !== 'string' || (body?.contentType && !/html/i.test(body.contentType))) return null;
  const html = raw.replace(/<!--[\s\S]*?-->|<(style|script|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ');
  const p = fromRows(html, true);
  if (!p?.subject || p.subject !== original.replace(/\s+/g, ' ')) return null;
  const from = singleAddress(p.from), to = singleAddress(p.to);
  if (!from || from !== singleAddress(p.envelopeFrom) || !to || to !== toAddr(mail.to[0]).address) return null;
  if (p.headerFrom?.includes('@') && singleAddress(p.headerFrom) !== from) return null;
  const times = new Set([...textOf(html).matchAll(new RegExp(EXPIRES.source + '(?![0-9:])', 'gi'))].map(expiryOf));
  const [expires] = times;
  if (times.size !== 1 || !validTime(expires) || timeOf(expires) <= at) return null;
  const url = autoUrl(html);
  return url ? { url, expires, from, to, subject: p.subject, receivedAt, id } : null;
}

/** 'Header From' → 이름. '"이름" <주소>'·'"이름"'·'이름' 꼴, 주소뿐이면 ''. */
function nameOf(headerFrom) {
  const s = str(headerFrom).replace(/<[^>]*>/g, '').trim().replace(/^"(.*)"$/, '$1').trim();
  return !s || ADDRESS.test(s) ? '' : s;
}

/**
 * 알림 메일 + 그 본문 → 원 메일 머리(MailHead 꼴): 보낸 사람·제목·받는 사람을 본문에서, id·받은 때·대화 id·webLink 는 알림 것 그대로(Outlook 에서 열면 알림 —
 * 거기서 [수신] 을 눌러야 원 메일이 받은 편지함에 온다). via:'block' 이 붙는다. 본문이 알림 꼴이 아니면 null.
 */
export function unwrapNotice(mail, body) {
  const p = parseNotice(body);
  if (!p) return null;
  const address = toAddr((ADDRESS.exec(p.from) || ADDRESS.exec(p.envelopeFrom))[0]).address;
  const to = ADDRESS.exec(p.to);
  return {
    ...mail,
    from: { name: nameOf(p.headerFrom), address },
    sender: null,
    subject: p.subject || noticeSubject(mail?.subject),
    to: to ? [{ name: '', address: toAddr(to[0]).address }] : Array.isArray(mail?.to) ? mail.to : [],
    via: 'block',
  };
}

/**
 * 항목의 회신 중 아직 메일 보안에 붙잡혀 있는 것(via:'block' 알림) — 같은 사람이 같은 제목(머리표 뗀 것)으로 보낸 원 메일이 알림보다 늦게 이어졌으면 풀린 것이다
 * ([수신] 을 누르면 원 메일은 그때 받은 편지함에 들어오므로 받은 때가 알림보다 늦다). 원 메일 하나는 알림 하나만 푼다(이른 알림부터). 받은 차례로.
 * 제외한 받을 곳의 알림은 빼고 본다(2026-12-16 — 주소가 틀려 반송된 위원을 제외하고 맞는 주소를 더했을 때).
 */
export function heldOpen(item) {
  const replies = (Array.isArray(item?.replies) ? item.replies : []).filter(Boolean);
  const at = (r) => timeOf(r.receivedAt) || 0;
  const off = new Set((Array.isArray(item?.expect) ? item.expect : []).filter((e) => e.state === 'excluded').map((e) => e.key));
  const held = replies.filter((r) => r.via === 'block' && !off.has(r.key)).sort((a, b) => at(a) - at(b));
  if (!held.length) return [];
  const real = replies.filter((r) => r.via !== 'block').sort((a, b) => at(a) - at(b));
  const used = new Set();
  return held.filter((h) => {
    const who = toAddr(h.from).address;
    const subject = normalizeSubject(h.subject);
    const got = real.find((r) => !used.has(r.id) && at(r) >= at(h) && toAddr(r.from).address === who && normalizeSubject(r.subject) === subject);
    if (got) used.add(got.id);
    return !got;
  });
}
