// 메일 수신(회신 추적)의 장부 꼴과 순수 로직 — 등록한 보낸 메일(TrackedItem)·받는 사람에서 뽑은 기대 키(Expect)·상태(N/M)·양식 가리기·갱신 조회 창.
//
// 2026-10-15 사용자 지정: "내가 보낸 메일에서 받는사람 참조자 또는 메일주소가 도메인이 같은 경우 이를 식별해서 등록 … 같은 도메인 메일 수신이
// 보낸 거랑 같으면 완료 … 이 숫자를 관리". 그래서 받는 사람을 **도메인 하나 = 기대 키 하나**로 묶고(외부 회사는 누가 답하든 그 회사가
// 답한 것), 내 도메인(krs.co.kr)은 같은 회사 사람끼리 묶으면 다 한 키가 돼 버리므로 기본으로 **주소마다** 따로 센다(ownByAddress, 설정에서 끔).
// 그 숫자가 status 의 responded/expected 이고, 다 차면 done(완료).
// 같은 날 사용자 지정 "참조는 추적을 하지 않아. 받는 사람 뿐이야." — 받을 곳은 **받는 사람(To)에서만** 세운다. 참조(CC)는 항목에 남겨 보이기만 하고
// 기대 키가 되지 않으며, 참조로만 받은 사람의 답은 키가 없어 "대상 아님"(match.js keyOf)이다. v1 장부의 참조에서 세운 받을 곳은 normalizeBook 이 지운다.
//
// 여기는 chrome·IndexedDB·네트워크를 모른다 — 장부 읽고 쓰기는 store/book.js, 본문·첨부 바이트는 store/vault.js, 부르는 순서는 sync.js.
// 회신을 어느 항목·어느 키에 잇는지(분류·점수·연결·수동 덮어쓰기)는 match.js.
//
//   Book        = { v, me, settings, items: TrackedItem[], syncedUntil, lastSync:{ at, ok, error, fetched, linked, kind } }
//   TrackedItem = { id(보낸 메일 messageId), conversationId, internetMessageId, subject, subjectKey, sentAt, registeredAt, webLink, from, to, cc,
//                   expect: Expect[], replies: Reply[], attachments, templates, status:{ expected, responded, excluded, done }, synced, closed, note }
//   Reply       = { id, from, key, receivedAt, subject, conversationId, hasAttachments, kind, score, counted, manual, attachments, bodyStored, webLink,
//                   review('pending' 확인 필요 · 'accepted' 수락 · 'rejected' 거부), reviewedAt, via? }
//   (꼴의 원본은 계획서 3.2 — 병렬 작업의 계약이라 이름을 바꾸지 않는다. lastSync.kind 는 덧붙인 것: 마지막 실패의 갈래(auth·offline…)를 패널이 다시 열었을 때도 말하려고.
//    review·reviewedAt 도 덧붙인 것(2026-10-15 사용자 지정 "받은거 accept 할지 거부할지") — 사람이 회신을 보고 수락(센다)·거부(세지 않고 그 받을 곳은 다시 기다림)한다.
//    via 도 덧붙인 것(2026-10-16) — 'block' 이면 메일 보안(block@krs.co.kr)이 붙잡아 둔 메일의 인증 요청 알림을 원 메일로 푼 회신(block.js). 없으면 칸이 없다.
//    via 'block' 은 세지 않는다(2026-12-16 사용자 지정 "보완메일은 인증 필요하다는 알림 정도만") — 화면에는 알림으로만 선다.
//    asks 도 덧붙인 것(2026-12-17) — 자문이 아닌 메일에서 회신으로 받을 파일·확인할 내용(normalizeAsks). 없으면 칸이 없다.
//    askAuto 도 덧붙인 것(2026-12-18) — Claude 가 받을 것을 저절로 만드는 표시(읽은 메일·결과·사람이 정했는지, normalizeAskAuto). 없으면 칸이 없다.
//    followups 도 덧붙인 것(2026-12-17) — 같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)을 이 항목에 더한 것(normalizeFollowup). 그 메일에 온 회신도 이 항목의
//    받을 곳으로 센다(match.js scoreOf 가 메일마다 점수를 매긴다). 없으면 칸이 없다. Expect 의 fixedFrom·named 도 덧붙인 것 — 주소를 고친 곳의 옛 주소와
//    사람이 이름을 정한 표시(match.js editExpect).
//    sentReplies·sentScan 도 덧붙인 것(2026-12-18 사용자 지정: "내가 추가로 회신한 내용이 있는지 확인할 수 있게 해줘") — 원 메일을 보낸 뒤에 내가 받을 곳에 더 보낸 메일
//    (normalizeSentReply — 보낸 편지함에서 찾는다, match.js matchSent)과 그렇게 훑었다는 표시. 보이기만 하고 세지 않는다(받을 곳 상태·서류 수와 상관없다).
//    더한 메일(followups)과 원 메일 자신은 sentReplies 에 두지 않는다(같은 메일을 두 곳에 두지 않게). 없으면 칸이 없다.
//    Reply 의 linkFails·linkScan 과 첨부의 link 도 덧붙인 것(2026-12-18) — 회신 본문의 링크에서 받은 파일은 그 회신의 첨부(id 'link:…', link:{ url, text, files? })로 서고,
//    받지 못한 링크는 linkFails 에 까닭 코드와 남는다(links.js). 없으면 칸이 없다.)

/** 장부의 chrome.storage 키 — store/book.js 의 BOOK_KEY 와 같은 값(서로 import 하지 않는다). */
export const BOOK_KEY = 'mailtrackBook';
/** 장부 꼴의 판. 2 = 받을 곳을 받는 사람(To)에서만 세운다 — v1 장부의 참조(CC)에서 세운 받을 곳은 읽을 때 지운다(normalizeBook). */
export const BOOK_VERSION = 2;
/**
 * 설정 기본값. sentDays: 등록 대화의 보낸 메일 기간 · windowDays: 갱신 조회를 이보다 앞으로는 넓히지 않는다(오래 열어 둔 항목 하나가 매번 석 달치를 긁지 않게)
 * · ownByAddress: 내 도메인 받는 사람은 주소마다 센다 · useHeaders: 받은 메일의 internetMessageHeaders(In-Reply-To·References·Auto-Submitted)도 받아 본다
 * · autoRefreshMin: 탭을 열 때 마지막 갱신이 이만큼 지났으면 저절로 새로 고친다(0 이면 안 함)
 * · requireAccept: 켜면 회신이 와도 사람이 수락해야 센다(받을 곳이 완료가 된다). 끄면(기본) 회신이 오면 바로 세고, 거부로 되돌린다.
 * · autoAcceptSent: 실제 보낸 메일의 받는 주소와 제목이 맞는 새 회신에 인증 허용+수신을 요청한다.
 */
export const DEFAULTS = Object.freeze({ mcpUrl: 'http://localhost:5001/mcp', userEmail: '', sentDays: 30, windowDays: 90, ownByAddress: true, useHeaders: false, autoRefreshMin: 10, requireAccept: false, autoAcceptSent: true });

export const EXPECT_STATES = ['open', 'done', 'excluded'];
export const REPLY_KINDS = ['reply', 'auto', 'ndr', 'candidate'];
/** 회신의 확인 상태 — pending(새로 이어짐, 사람이 아직 안 봄) · accepted(수락 — 센다) · rejected(거부 — 세지 않는다). */
export const REVIEW_STATES = ['pending', 'accepted', 'rejected'];
export const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
const arr = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (typeof x === 'string' ? x : x == null ? '' : typeof x === 'number' ? String(x) : '');
const lower = (x) => str(x).trim().toLowerCase();
const num = (x, d = 0) => (Number.isFinite(+x) && x !== '' && x !== null ? +x : d);
const intIn = (x, lo, hi, d) => { const n = Math.round(num(x, NaN)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
const uniqBy = (list, k) => { const seen = new Set(); return list.filter((x) => (seen.has(x[k]) ? false : (seen.add(x[k]), true))); };

/** 시각 → 'YYYY-MM-DDTHH:mm:ssZ'(밀리초 없이 — MCP 서버의 날짜 거르기가 받는 꼴). 숫자(ms)·Date·ISO 글 모두 받고, 못 읽으면 ''. */
export function isoTime(x) {
  const ms = x instanceof Date ? x.getTime() : typeof x === 'number' ? x : Date.parse(str(x));
  if (!Number.isFinite(ms)) return '';
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}
/** ISO 글 → ms. 못 읽으면 NaN(비교가 모두 false 가 되어 '맞지 않음' 쪽으로 떨어진다). */
export const timeOf = (x) => (typeof x === 'number' ? x : x instanceof Date ? x.getTime() : Date.parse(str(x)));

/** 주소 하나 — Graph 의 {emailAddress:{name,address}} 와 어댑터가 벗긴 {name,address}, 맨 글자 주소 모두 받는다. 주소는 소문자. */
export function toAddr(x) {
  if (typeof x === 'string') return { name: '', address: lower(x) };
  const o = obj(x);
  const e = o.emailAddress && typeof o.emailAddress === 'object' ? o.emailAddress : o;
  return { name: str(e.name).trim(), address: lower(e.address) };
}
const addrs = (list) => uniqBy(arr(list).map(toAddr).filter((a) => a.address), 'address');

/** 주소의 도메인 — 마지막 @ 뒤, 소문자. @ 가 없으면 ''(Exchange 의 X500 주소 같은 것). */
export function domainOf(address) {
  const a = lower(address);
  const i = a.lastIndexOf('@');
  return i < 0 ? '' : a.slice(i + 1);
}

// 제목 머리표 — 회신·전달 표시(RE:·FW:·회신:·전달:… 와 RE[2]: 꼴)와 메일 게이트웨이가 붙이는 [외부]·[EXTERNAL]·[SPAM] 꼴.
// 한 번에 하나씩 반복해 뗀다("RE: [외부] FW: 제목" 처럼 섞여 쌓인다). 전각 콜론(：)도 Outlook 한국어판에서 보인다.
// 국내 웹메일(기관·대학)은 회신·전달을 콜론 없이 괄호로 붙인다 — "[RE][원 제목]"·"[RE]Re: [RE]원 제목"·"[FW] 원 제목"(2026-12-17 자문 위원 회신이 이 꼴이라 후보로만 이어졌다).
const SUBJECT_HEAD = /^\s*(?:(?:re|fw|fwd|aw|wg|sv|답장|회신|전달)\s*(?:\[\d+\])?\s*[:：]|\[\s*(?:re|fw|fwd|답장|회신|전달)\s*\]\s*[:：]?|\[\s*(?:외부|외부\s*메일|external|ext|spam|스팸)\s*\]|\(\s*(?:외부|external)\s*\))\s*/i;
/** 견주기용 제목 — 머리표를 반복해 떼고 공백을 접고 소문자. 회신 제목이 보낸 제목과 같은지(점수 2)·포함하는지(점수 1) 보는 데 쓴다. */
export function normalizeSubject(s, { replyOnly = false } = {}) {
  let x = str(s).replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 32; i++) {
    const head = SUBJECT_HEAD.exec(x)?.[0];
    if (!head) break;
    // 일반 회신 추적은 전달·스팸 표시도 떼지만 보낸메일 자동 인증에서는 그런 제목을 제외한다.
    if (replyOnly && /fw|wg|전달|spam|스팸/i.test(head)) return '';
    x = x.slice(head.length);
  }
  return x.replace(/\s+/g, ' ').trim().toLowerCase();
}

/**
 * 받는 사람(To) → 기대 키. me(글 또는 글 목록 — 나와 내 별칭)와 빈 주소·겹친 주소는 뺀다. 첫 등장 차례를 지킨다.
 * 참조(CC)는 받지 않는다 — 2026-10-15 사용자 지정 "참조는 추적을 하지 않아. 받는 사람 뿐이야." (newItem 은 cc 를 항목에 남겨 보이기만 한다).
 * 외부 도메인은 도메인 하나가 키 하나(같은 회사 여러 명은 addresses 로 모은다 — 그 회사 누구든 답하면 완료).
 * 내 도메인은 ownByAddress(기본 켬)면 주소마다 'addr:<주소>' — 같은 회사 사람끼리는 각자 답해야 하는 일이 대부분이라서.
 * 도메인이 없는 주소(X500 등)도 주소 키로 둔다(도메인 '' 로 묶으면 서로 다른 사람이 한 키가 된다). 자문(byAddress)은 외부도 주소마다 따로 둔다.
 */
export function expectOf({ to = [], me = '', ownByAddress = true, byAddress = false } = {}) {
  const mine = new Set((Array.isArray(me) ? me : [me]).map(lower).filter(Boolean));
  const myDomain = domainOf([...mine][0] || '');
  const out = [];
  const byKey = new Map();
  const seen = new Set();
  for (const a of arr(to).map(toAddr)) {
    if (!a.address || mine.has(a.address) || seen.has(a.address)) continue;
    seen.add(a.address);
    const d = domainOf(a.address);
    const own = byAddress || !d || (myDomain && d === myDomain && ownByAddress !== false);
    const key = own ? `addr:${a.address}` : d;
    const e = byKey.get(key);
    if (e) { e.addresses.push(a.address); continue; }
    const next = { key, kind: own ? 'address' : 'domain', label: own ? a.name || a.address : d, addresses: [a.address], state: 'open', manual: false, doneAt: '', by: '' };
    byKey.set(key, next);
    out.push(next);
  }
  return out;
}

/** 병합할 수 있는 양식인가 — .xlsx·.docx 만(옛 .xls·.doc 은 ZIP 이 아니라 못 합치고, .xlsm·.docm 은 매크로 형식이라 결과 이름·형식이 어긋난다). Office 임시 파일(~$…)은 아니다. */
export function templateKind(name) {
  const n = lower(name).replace(/^.*[\\/]/, '');
  if (!n || n.startsWith('~$')) return null;
  if (n.endsWith('.xlsx')) return 'xlsx';
  if (n.endsWith('.docx')) return 'docx';
  return null;
}

/** 바이트를 받을 수 있는 첨부인가 — 본문 속 그림(isInline)과 첨부한 메일(itemAttachment)·링크(referenceAttachment)는 바이트가 없다. 갈래를 모르면 받아 본다. */
export function downloadable(att) {
  const a = obj(att);
  if (a.isInline === true) return false;
  const t = str(a.odataType || a['@odata.type']);
  return !t || /fileAttachment$/i.test(t);
}

function normalizeAtt(raw) {
  const o = obj(raw);
  const id = str(o.id);
  if (!id) return null;
  const a = { id, name: str(o.name), contentType: str(o.contentType), size: num(o.size), isInline: o.isInline === true, odataType: str(o.odataType || o['@odata.type']), stored: o.stored === true, missing: o.missing === true };
  if (str(o.serverPath)) a.serverPath = str(o.serverPath);
  // 완료할 때 바이트를 지운 첨부(sync.complete). stored 는 그대로 둔다 — 서류 확인 기록의 stamp 가 그 값을 본다(consult.js).
  if (o.gone === true) a.gone = true;
  // 회신 본문의 링크에서 받은 파일(links.js — 2026-12-18) — 그 링크 주소·글자, ZIP 이면 안의 이름들, 사람이 링크를 열어 받아 넣은 것(manual).
  const link = obj(o.link);
  if (/^https?:\/\//i.test(str(link.url))) {
    a.link = { url: str(link.url).slice(0, 2048), text: str(link.text).slice(0, 200) };
    const files = arr(link.files).map(str).filter(Boolean).slice(0, 50);
    if (files.length) a.link.files = files;
    if (link.manual === true) a.link.manual = true;
  }
  return a;
}

/** 받지 못한 링크 하나(links.js) — 주소·글자·파일 이름·까닭 코드·때. 주소가 http(s) 가 아니면 null. */
function normalizeLinkFail(raw) {
  const o = obj(raw);
  const url = str(o.url);
  if (!/^https?:\/\//i.test(url)) return null;
  return { url: url.slice(0, 2048), text: str(o.text).slice(0, 200), name: str(o.name).slice(0, 200), why: /^[a-z]{1,16}$/.test(str(o.why)) ? str(o.why) : 'network', at: str(o.at) };
}
/** 첨부 목록 — 본문 속 그림은 문서가 아니라 뺀다(서명 그림이 회신마다 붙어 "첨부 3" 으로 보이지 않게). */
export const attachmentsOf = (list) => uniqBy(arr(list).map(normalizeAtt).filter((a) => a && !a.isInline), 'id');

function normalizeExpect(raw) {
  const o = obj(raw);
  const key = lower(o.key);
  if (!key) return null;
  const address = key.startsWith('addr:');
  return {
    key, kind: address ? 'address' : 'domain', label: str(o.label) || (address ? key.slice(5) : key),
    addresses: [...new Set(arr(o.addresses).map(lower).filter(Boolean))],
    state: EXPECT_STATES.includes(o.state) ? o.state : 'open', manual: o.manual === true, doneAt: str(o.doneAt), by: lower(o.by),
    ...(str(o.addedAt) ? { addedAt: str(o.addedAt) } : {}),   // 사람이 더한 곳과 그때(match.js addExpect) — 이 메일이 실제로 간 주소가 아니다
    ...(lower(o.fixedFrom) ? { fixedFrom: lower(o.fixedFrom) } : {}),   // 주소를 고친 곳의 옛 주소(match.js editExpect) — 이 메일이 실제로 간 주소
    ...(o.named === true ? { named: true } : {}),   // 사람이 이름을 정했다 — 자문 카드에서 찾은 성명보다 먼저 보인다
  };
}

/**
 * 더한 메일(followups) 하나의 꼴 — 같은 일로 뒤에 보낸 메일(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고"). 회신 잇기에 쓰는 대화 id·Message-ID·
 * 제목·보낸 때와, 상세·ZIP 에 보일 받는 사람·첨부. id 가 없으면 null.
 */
export function normalizeFollowup(raw) {
  const o = obj(raw);
  const id = str(o.id);
  if (!id) return null;
  const subject = str(o.subject);
  return {
    id, conversationId: str(o.conversationId), internetMessageId: str(o.internetMessageId), subject, subjectKey: normalizeSubject(subject),
    sentAt: str(o.sentAt), webLink: str(o.webLink), to: addrs(o.to), attachments: attachmentsOf(o.attachments), addedAt: str(o.addedAt),
    ...(o.bodyStored === true ? { bodyStored: true } : {}),
  };
}
/** 항목의 메일 id 들 — 원 메일과 더한 메일. */
export const mailIdsOf = (item) => [str(obj(item).id), ...arr(obj(item).followups).map((f) => str(obj(f).id))].filter(Boolean);

/**
 * 내가 뒤에 보낸 메일(sentReplies) 하나의 꼴 — 원 메일을 보낸 뒤에 그 받을 곳에 더 보낸 메일(받을 곳의 회신에 내가 답한 것 따위, 2026-12-18 사용자 지정:
 * "내가 추가로 회신한 내용이 있는지 확인할 수 있게 해줘"). 어느 받을 곳의 것인지는 받는 사람(to)으로 그릴 때 다시 가린다(주소를 고쳐도 따라가게).
 * 세지 않는다 — 받을 곳 상태·서류 수와 상관없다. id 가 없으면 null.
 */
export function normalizeSentReply(raw) {
  const o = obj(raw);
  const id = str(o.id);
  if (!id) return null;
  return {
    id, conversationId: str(o.conversationId), subject: str(o.subject), sentAt: str(o.sentAt) || str(o.receivedAt), webLink: str(o.webLink),
    to: addrs(o.to), cc: addrs(o.cc), hasAttachments: o.hasAttachments === true,
    ...(o.bodyStored === true ? { bodyStored: true } : {}),
  };
}

/**
 * 회신 하나의 꼴. 키가 없으면 null("대상 아님" — 받는 사람에 없던 사람이 답했다). review 가 없거나 모르는 값이면 pending(옛 장부의 회신은 확인 필요로 선다).
 * 메일 보안이 붙잡은 회신(via 'block')은 counted 가 늘 false — 원 메일이 아직 오지 않았다(2026-12-16).
 */
export function normalizeReply(raw) {
  const o = obj(raw);
  const id = str(o.id);
  if (!id) return null;
  const key = lower(o.key);
  return {
    id, from: toAddr(o.from), key: key || null, receivedAt: str(o.receivedAt), subject: str(o.subject), conversationId: str(o.conversationId),
    hasAttachments: o.hasAttachments === true, kind: REPLY_KINDS.includes(o.kind) ? o.kind : 'reply', score: intIn(o.score, 0, 3, 0),
    counted: o.counted === true && o.via !== 'block', manual: o.manual === true, attachments: attachmentsOf(o.attachments), bodyStored: o.bodyStored === true, webLink: str(o.webLink),
    review: REVIEW_STATES.includes(o.review) ? o.review : 'pending', reviewedAt: str(o.reviewedAt),
    ...(o.judge && typeof o.judge === 'object' ? { judge: normalizeJudge(o.judge) } : {}),
    ...(o.via === 'block' ? { via: 'block' } : {}),
    // 본문 링크(links.js — 2026-12-18): 받지 못한 링크와 링크를 훑은 규칙의 판(없으면 아직 훑지 않음).
    ...(arr(o.linkFails).some(Boolean) ? { linkFails: uniqBy(arr(o.linkFails).map(normalizeLinkFail).filter(Boolean), 'url').slice(0, 20) } : {}),
    ...(intIn(o.linkScan, 1, 99, 0) ? { linkScan: intIn(o.linkScan, 1, 99, 0) } : {}),
  };
}

/**
 * 회신의 저절로 한 판정(2026-12-18 사용자 지정: "확인 필요는 수신하면 열어서 사용자의 필요 요구사항을 만족했는지 확인 하고 LLM이 결정하도록 해줘") — match.js judgeReply 가 적는다.
 * decision: 'accepted'·'rejected'·''(정하지 못함) · reason: 까닭 코드(judge.js JUDGE_REASONS — 모델의 글이 아니다) · covers: 회신이 담은 받을 것의 이름(우리 목록의 이름)
 * · by: 'claude'(Claude CLI) · 'rule'(이 PC 의 규칙 — 자동 회신·배달 실패) · at · rules: 판정 규칙의 판 · applied: 확인 상태(review)에 반영했는가(설정 requireAccept 면 제안만)
 * · error: 정하지 못한 까닭(이 PC 가 정한 글).
 */
export function normalizeJudge(raw) {
  const o = obj(raw);
  return {
    decision: o.decision === 'accepted' || o.decision === 'rejected' ? o.decision : '',
    reason: /^[a-z]{1,16}$/.test(str(o.reason)) ? str(o.reason) : '',
    covers: arr(o.covers).map((x) => str(x).replace(/\s+/g, ' ').trim().slice(0, 80)).filter(Boolean).slice(0, 20),
    by: o.by === 'rule' ? 'rule' : 'claude', at: str(o.at), rules: intIn(o.rules, 0, 99, 0), applied: o.applied === true,
    error: str(o.error).slice(0, 160),
  };
}

function normalizeTemplate(raw) {
  const o = obj(raw);
  const attachmentId = str(o.attachmentId);
  const kind = o.kind === 'xlsx' || o.kind === 'docx' ? o.kind : templateKind(o.name);
  if (!attachmentId || !kind) return null;
  return { attachmentId, name: str(o.name), kind, stored: o.stored === true };
}

// 자문은 같은 회사라도 위원마다 따로 추적한다. 실제 발송한 To 이외의 배정(참조 등)은 보관하지 않는다.
// topics 가 빈 배열이면 그 위원에게 배정한 의견서가 없다. 제목이 같은 별개의 자문 건은 합치지 않는다.
function assignmentsOf(raw, to) {
  const byAddress = new Map(arr(raw).map((a) => [lower(a?.address), arr(a?.topics).map(str).map((s) => s.trim()).filter(Boolean)]));
  return to.map((address) => ({ address, topics: byAddress.get(address) || [] }));
}

/**
 * 위원별로 따로 보낸 자문 메일의 묶음 표시(2026-12-15 사용자 지정: "이거 자문위원별로 따로따로 메일 보낼 수 있게 해줘" · "메일 수신대기는... 알아서 잘 처리해주고") —
 * 공문 탭 메일의 '위원별로' 가 한 번 누름으로 보낸 메일들에 같은 값을 준다. 회신 잇기에는 쓰지 않고(메일마다 받는 사람이 달라 따로 잇는다) 목록에서 카드 한 장으로 묶을 때만 쓴다.
 */
export const batchOf = (x) => { const s = str(x).trim(); return /^[\w:.-]{1,64}$/.test(s) ? s : ''; };

/** 실제 발송 뒤 Outlook 보낸 편지함 반영을 기다리는 동안만 남기는 정보. 조회 구간은 새로고침마다 늘리지 않는다. */
export function normalizeConsultRequest(raw) {
  const o = obj(raw);
  const subject = str(o.subject).trim();
  const to = addrs(o.to).map((a) => a.address).sort();
  const sentAt = num(o.sentAt);
  const until = num(o.until);
  if (!subject || !to.length || sentAt <= 0 || until < sentAt) return null;
  const batch = batchOf(o.batch);
  return { subject, to, sentAt, until, messageId: str(o.messageId), userEmail: lower(o.userEmail), assignments: assignmentsOf(o.assignments, to), ...(batch ? { batch } : {}) };
}

/**
 * 옛 장부에서 메일 보안 알림(via 'block')으로 센 받을 곳을 회신대로 다시 맞춘다(2026-12-16 부터 알림은 세지 않는다) — 손으로 정한 곳·제외한 곳은 그대로,
 * 나머지는 센 회신이 있으면 완료(가장 먼저 답한 것), 없으면 기다림(match.js settle 의 수동 아닌 갈래와 같다).
 */
export function recount(expect, replies) {
  const counted = replies.filter((r) => r.counted && r.key).sort((a, b) => (timeOf(a.receivedAt) || 0) - (timeOf(b.receivedAt) || 0));
  return expect.map((e) => {
    if (e.manual || e.state === 'excluded') return e;
    const r = counted.find((x) => x.key === e.key);
    return r ? { ...e, state: 'done', by: r.from.address, doneAt: r.receivedAt } : { ...e, state: 'open', by: '', doneAt: '' };
  });
}

/**
 * 사람이 위원의 서류를 보고 확인한 표시(2026-12-19 사용자 지정: "각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘") — 위원마다 하나, { address, stamp, at }.
 * stamp 는 그때 받은 서류의 지문(consult.js confirmStamp — 맡은 건 · 첨부 id·크기)이라 새 회신·거부로 서류가 바뀌면 그 확인은 낡는다.
 */
export const consultConfirmsOf = (list) => uniqBy(arr(list).map((c) => {
  const o = obj(c);
  const address = lower(o.address);
  return address && str(o.stamp) ? { address, stamp: str(o.stamp).slice(0, 80), at: str(o.at) } : null;
}).filter(Boolean), 'address');

/**
 * 사람이 서류 줄 하나를 보고 수신으로 정한 표시(2026-12-20 사용자 지정: "여기서 확인할 수 있는 기능도 버튼도 추가해줘") — 위원·서류 줄마다 하나,
 * { address, label(서류 줄 이름 — consult.js consultLabels), name(그때 본 파일 이름), file: { messageId, attachmentId } | null(그 서류의 파일이 온 첨부), stamp(그때 받은 서류의 지문), at }.
 * file 이 있으면 그 첨부가 회신에 남아 있는 동안, 없으면 stamp 가 같은 동안 살아 있다(consult.js consultPeople).
 */
export const consultRowConfirmsOf = (list) => {
  const seen = new Set();
  return arr(list).map((c) => {
    const o = obj(c);
    const f = obj(o.file);
    const address = lower(o.address);
    const label = str(o.label).trim().slice(0, 200);
    const file = str(f.messageId) && str(f.attachmentId) ? { messageId: str(f.messageId).slice(0, 1000), attachmentId: str(f.attachmentId).slice(0, 1000) } : null;
    const stamp = str(o.stamp).slice(0, 80);
    const key = address + '\u0001' + label;
    if (!address || !label || (!file && !stamp) || seen.has(key)) return null;
    seen.add(key);
    return { address, label, name: str(o.name).slice(0, 300), file, stamp, at: str(o.at) };
  }).filter(Boolean);
};

/**
 * 행정지원에게 송부한 기록(2026-12-19 사용자 지정: "각 위원별 확인된 자문위원의 내용을 각 zip 파일로 담당 행정지원에게 보내도록 해줘") — 위원마다 마지막 한 번,
 * { address, stamp(보낼 때의 서류 지문), at, to: { id, name }, channel: teams·memo, file(ZIP 이름) }. 주소는 위원의 것이고 받는 사람은 사내 ID·이름만.
 */
export const consultHandoffsOf = (list) => uniqBy(arr(list).map((h) => {
  const o = obj(h);
  const to = obj(o.to);
  const address = lower(o.address);
  return address && str(o.at) ? {
    address, stamp: str(o.stamp).slice(0, 80), at: str(o.at), to: { id: str(to.id).trim().slice(0, 60), name: str(to.name).trim().slice(0, 60) },
    channel: o.channel === 'memo' ? 'memo' : 'teams', file: str(o.file).slice(0, 200), ...(o.auto === true ? { auto: true } : {}),
  } : null;
}).filter(Boolean), 'address');

/** 메일 탭에서 다운로드 폴더에 저장한 기록 — chrome.downloads 의 id 와 저장한 때. */
const downloadsOf = (list) => arr(list).map((d) => ({ id: obj(d).id, at: num(obj(d).at) })).filter((d) => Number.isInteger(d.id) && d.id >= 0);

/**
 * 받을 것(asks) — 자문이 아닌 메일에서 회신으로 받을 파일(file)과 회신에서 확인할 내용(content)(2026-12-17 사용자 지정: "메일을 선택하고 메일을 읽고 받아야 하는 파일과 내용과
 * 어떤 내용을 수신시 … 수신내용을 확인해야 하는 UI가 없는거 같아"). 받을 곳마다 같은 목록이다(fable·astra 와 정함 — 사람마다 다르게는 나중에).
 *   asks = { list: [{ id, kind:'file'|'content', label, check }], savedAt, source:'claude'|'manual',
 *            review?: { people: [{ key, stamp, checks:[{ id, state, name?, note? }], checkedAt, warnings }] },   // 판정(asks.js checkAsks) — 받을 곳 키마다
 *            marks?: { '<받을 곳 키>\u0001<항목 id>': 'received'|'missing' } }                                   // 사람이 덮어쓴 것(다시 검사해도 그대로)
 * 자문 메일은 이것을 쓰지 않는다 — 받을 서류는 자문(공문 탭의 자문 카드)에서 정해 consult.assignments 로 온다(같은 날 "자문인 경우 자문에서 그 내용을 지정해서").
 */
export const ASK_KINDS = ['file', 'content'];
export const ASK_MAX = 20;
const ASK_MARKS = ['received', 'missing'];
const oneLine = (x, max) => str(x).replace(/\s+/g, ' ').trim().slice(0, max);
/** 받을 것의 꼴 — 이름이 빈 줄·겹친 id 는 버리고, 남는 것이 없으면 null(받을 것 없음). */
export function normalizeAsks(raw) {
  const o = obj(raw);
  const seen = new Set();
  const list = [];
  for (const x of arr(o.list)) {
    const a = obj(x);
    const id = str(a.id).trim();
    const label = oneLine(a.label, 120);
    if (!label || !/^[\w-]{1,40}$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    list.push({ id, kind: ASK_KINDS.includes(a.kind) ? a.kind : 'file', label, check: oneLine(a.check, 200) });
    if (list.length >= ASK_MAX) break;
  }
  if (!list.length) return null;
  const marks = Object.fromEntries(Object.entries(obj(o.marks)).filter(([k, v]) => k.includes('\u0001') && ASK_MARKS.includes(v)));
  const people = arr(obj(o.review).people).filter((p) => p && typeof p === 'object' && !Array.isArray(p) && str(p.key));
  const source = o.source === 'claude' ? 'claude' : 'manual';
  return {
    list, savedAt: str(o.savedAt), source,
    // edited — Claude 가 만든 목록을 사람이 받을 것 칸에서 고쳐 저장했다(2026-12-18 — 화면에 "Claude 가 만든 것을 고침").
    ...(source === 'claude' && o.edited === true ? { edited: true } : {}),
    ...(people.length ? { review: { people } } : {}),
    ...(Object.keys(marks).length ? { marks } : {}),
  };
}
/** 받을 것을 정해 둔 일반 메일인가(자문 메일은 아니다). */
export const hasAsks = (item) => !!item && !item.consult && Array.isArray(item.asks?.list) && item.asks.list.length > 0;

/**
 * Claude 가 받을 것을 저절로 만드는 표시(askAuto — 2026-12-18 사용자 지정: "자동으로 클로드가 메일이 들어 오면 opus 모델라 어떤걸 받아야 하는지 리스트를 만들어 주고
 * 사용자가 나중에 보고 삭제하거나 추가할수 있도록 해줘"). 자문이 아닌 메일에만 붙는다.
 *   askAuto = { read: [Claude 가 읽은 메일 id — 원 메일·더한 메일], state?: 'made'|'none'|'failed', at?, error?(failed 의 까닭), human? }
 * 등록(sync.register)과 메일 더하기(sync.addMail)가 세우고, 패널(askview.js)이 아직 읽지 않은 메일이 있으면 차례로 Claude 에 물어 받을 것에 바로 더한다(sync.autoAsks — 저장을 누르지 않아도).
 * human 은 사람이 받을 것 칸에서 저장한 것(sync.saveAsks) — 그 뒤로는 Claude 가 목록에 손대지 않는다. failed 는 저절로 다시 묻지 않는다(다시 받기를 누르거나 메일을 더할 때).
 * 이 표시가 없는 옛 항목은 저절로 만들지 않는다.
 */
const ASK_AUTO_STATES = ['made', 'none', 'failed'];
export function normalizeAskAuto(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const state = ASK_AUTO_STATES.includes(raw.state) ? raw.state : '';
  const error = oneLine(raw.error, 200);
  return {
    read: [...new Set(arr(raw.read).map(str).filter(Boolean))],
    ...(state ? { state } : {}),
    ...(str(raw.at) ? { at: str(raw.at) } : {}),
    ...(state === 'failed' && error ? { error } : {}),
    ...(raw.human === true ? { human: true } : {}),
  };
}
/** Claude 가 아직 읽지 않은 메일 id(원 메일·더한 메일 차례) — 저절로 물을 것. 표시가 없거나·사람이 정했거나·실패했거나·자문·닫은 메일이면 빈 목록. */
export function askAutoDue(item) {
  const a = item?.askAuto;
  if (!a || a.human || a.state === 'failed' || item.consult || item.closed) return [];
  const read = new Set(arr(a.read));
  return mailIdsOf(item).filter((id) => !read.has(id));
}
/** 메일을 더한 항목이 그 메일도 읽게 — 사람이 정한 목록(표시 없이 받을 것이 있는 옛 항목 포함)이면 그대로, 실패 표시는 푼다(더한 메일과 함께 다시 묻는다). */
export function armAskAuto(item) {
  if (!item || item.consult) return item;
  const a = item.askAuto;
  if (a?.human || (!a && hasAsks(item))) return item;
  const { state, error: _e, ...rest } = a || { read: [] };
  return { ...item, askAuto: { ...rest, ...(state && state !== 'failed' ? { state } : {}) } };
}
const askLabelKey = (label) => lower(label).replace(/\s+/g, '');
/**
 * 받을 것 목록에 Claude 가 만든 줄을 더한다 — 있던 줄(id·판정·사람 표시)은 그대로 두고, 같은 이름(빈칸·대소문자 무시)은 건너뛰며, id 가 겹치거나 틀리면 k<n> 을 새로 주고 ASK_MAX 까지.
 * → { list, added }
 */
export function mergeAsks(list, extra) {
  const out = arr(list).map((a) => ({ ...a }));
  const labels = new Set(out.map((a) => askLabelKey(a.label)));
  const ids = new Set(out.map((a) => a.id));
  let n = Math.max(0, ...[...ids].map((id) => Number(/^k(\d+)$/.exec(str(id))?.[1]) || 0));
  let added = 0;
  for (const x of arr(extra)) {
    const a = obj(x);
    const label = oneLine(a.label, 120);
    if (out.length >= ASK_MAX) break;
    if (!label || labels.has(askLabelKey(label))) continue;
    let id = str(a.id).trim();
    if (!/^[\w-]{1,40}$/.test(id) || ids.has(id)) { do id = `k${++n}`; while (ids.has(id)); }
    const m = /^k(\d+)$/.exec(id);
    if (m) n = Math.max(n, Number(m[1]));
    labels.add(askLabelKey(label));
    ids.add(id);
    out.push({ id, kind: ASK_KINDS.includes(a.kind) ? a.kind : 'file', label, check: oneLine(a.check, 200) });
    added++;
  }
  return { list: out, added };
}

/** 항목 하나의 꼴(없는 칸은 기본값, status 는 다시 셈). id 가 없으면 null. subjectKey 는 늘 다시 만든다 — 제목 규칙이 바뀌어도 장부가 따라오게. */
export function normalizeItem(raw) {
  const o = obj(raw);
  const id = str(o.id);
  if (!id) return null;
  const subject = str(o.subject);
  const consult = obj(o.consult);
  const to = addrs(o.to);
  const replies = uniqBy(arr(o.replies).map(normalizeReply).filter(Boolean), 'id');
  const expect = uniqBy(arr(o.expect).map(normalizeExpect).filter(Boolean), 'key');
  const heldCounted = arr(o.replies).some((r) => obj(r).via === 'block' && obj(r).counted === true);
  const asks = Array.isArray(consult.assignments) ? null : normalizeAsks(o.asks);
  const askAuto = Array.isArray(consult.assignments) ? null : normalizeAskAuto(o.askAuto);
  // 더한 메일 — 원 메일 자신과 겹친 id 는 뺀다.
  const followups = uniqBy(arr(o.followups).map(normalizeFollowup).filter((f) => f && f.id !== id), 'id');
  // 내가 뒤에 보낸 메일 — 원 메일·더한 메일과 같은 것은 뺀다(더한 메일은 '더한 메일' 칸에 따로 보인다 — 같은 메일을 두 곳에 두지 않는다). 보낸 차례로.
  const tracked = new Set([id, ...followups.map((f) => f.id)]);
  const sentReplies = uniqBy(arr(o.sentReplies).map(normalizeSentReply).filter((s) => s && !tracked.has(s.id)), 'id')
    .sort((a, b) => (timeOf(a.sentAt) || 0) - (timeOf(b.sentAt) || 0));
  return withStatus({
    id, conversationId: str(o.conversationId), internetMessageId: str(o.internetMessageId), subject, subjectKey: normalizeSubject(subject),
    sentAt: str(o.sentAt), registeredAt: str(o.registeredAt), webLink: str(o.webLink),
    from: toAddr(o.from), to, cc: addrs(o.cc),
    expect: heldCounted ? recount(expect, replies) : expect,
    replies,
    attachments: attachmentsOf(o.attachments),
    templates: uniqBy(arr(o.templates).map(normalizeTemplate).filter(Boolean), 'attachmentId'),
    // 제목이 다른 메일 보안 알림까지 찾기(2026-12-16, match.js heldKeyOf) 전에 훑은 자문은 보낸 때부터 한 번 더 훑는다 — heldScan 은 그렇게 훑었다는 표시.
    // 위원이 첨부를 달아 보낸 제목이 다른 메일까지 찾기(2026-12-20, match.js scoreOf) 전에 훑은 자문도 같다 — fileScan.
    status: null, synced: o.synced === true && (!Array.isArray(consult.assignments) || (o.heldScan === true && o.fileScan === true)), closed: o.closed === true, note: str(o.note),
    ...(o.heldScan === true ? { heldScan: true } : {}),
    ...(o.fileScan === true ? { fileScan: true } : {}),
    // 완료해 파일을 지운 때와, 다운로드 폴더에 저장한 기록(완료할 때 지운다 — panel.js complete).
    ...(str(o.cleanedAt) ? { cleanedAt: str(o.cleanedAt) } : {}),
    // 완료 뒤 명시적으로 다시 받은 메일. 추적 재개(closed)와 파일 복구는 독립적이다.
    ...(!o.cleanedAt && str(o.restoredAt) ? { restoredAt: str(o.restoredAt), ...(o.restorePending === true ? { restorePending: true } : {}) } : {}),
    ...(downloadsOf(o.downloads).length ? { downloads: downloadsOf(o.downloads) } : {}),
    ...(Array.isArray(consult.assignments) ? { consult: {
      requestedAt: num(consult.requestedAt), assignments: assignmentsOf(consult.assignments, to.map((a) => a.address)),
      ...(batchOf(consult.batch) ? { batch: batchOf(consult.batch) } : {}),
      // 따로 추적하던 메일을 묶어도 공문용 원래 발송 묶음은 보존한다. 한 통으로 보냈으면 빈 값이다.
      ...(consult.sourceBatch === '' || batchOf(consult.sourceBatch) ? { sourceBatch: batchOf(consult.sourceBatch) } : {}),
      ...(consult.review && typeof consult.review === 'object' && !Array.isArray(consult.review) ? { review: consult.review } : {}),
      // 사람이 위원의 서류를 보고 확인한 표시와 행정지원에게 송부한 기록(2026-12-19 — consultConfirmsOf·consultHandoffsOf). 없으면 칸이 없다.
      ...(consultConfirmsOf(consult.confirms).length ? { confirms: consultConfirmsOf(consult.confirms) } : {}),
      // 서류 줄 하나를 사람이 보고 수신으로 정한 표시(2026-12-20 — consultRowConfirmsOf).
      ...(consultRowConfirmsOf(consult.rowConfirms).length ? { rowConfirms: consultRowConfirmsOf(consult.rowConfirms) } : {}),
      ...(consultHandoffsOf(consult.handoffs).length ? { handoffs: consultHandoffsOf(consult.handoffs) } : {}),
    } } : {}),
    ...(asks ? { asks } : {}),
    ...(askAuto ? { askAuto } : {}),
    ...(followups.length ? { followups } : {}),
    ...(sentReplies.length ? { sentReplies } : {}),
    // 보낸 편지함에서 내가 뒤에 보낸 메일을 이 항목을 보낸 때부터 훑었다(sync.js refresh) — 이 기능 전에 훑은 항목은 다음 갱신이 보낸 때부터 한 번 더 훑는다.
    ...(o.sentScan === true ? { sentScan: true } : {}),
  });
}

export function normalizeSettings(raw) {
  const o = obj(raw);
  return {
    mcpUrl: str(o.mcpUrl).trim() || DEFAULTS.mcpUrl,
    userEmail: lower(o.userEmail),
    sentDays: intIn(o.sentDays, 1, 365, DEFAULTS.sentDays),
    windowDays: intIn(o.windowDays, 1, 3650, DEFAULTS.windowDays),
    ownByAddress: o.ownByAddress !== false,
    useHeaders: o.useHeaders === true,
    autoRefreshMin: intIn(o.autoRefreshMin, 0, 1440, DEFAULTS.autoRefreshMin),
    requireAccept: o.requireAccept === true,
    autoAcceptSent: Object.hasOwn(o, 'autoAcceptSent') ? o.autoAcceptSent === true : DEFAULTS.autoAcceptSent,
  };
}

/**
 * v1 장부의 항목 → 받을 곳을 받는 사람(To)에서만 남긴다(참조는 추적하지 않는다 — 2026-10-15 사용자 지정). 받을 곳마다 주소를 To 의 것만 남기고 빈 곳은 지우며,
 * 지운 곳에 이어졌던 회신은 키를 떼어 "대상 아님"(세지 않음)으로 둔다. To 를 모르는 항목(빈 목록)은 가를 수 없어 그대로 둔다. 두 번 해도 같다.
 */
function toOnlyExpect(item) {
  const to = new Set(item.to.map((a) => a.address));
  if (!to.size) return item;
  const expect = item.expect.map((e) => ({ ...e, addresses: e.addresses.filter((a) => to.has(a)) })).filter((e) => e.addresses.length);
  const keys = new Set(expect.map((e) => e.key));
  const replies = item.replies.map((r) => (r.key === null || keys.has(r.key) ? r : { ...r, key: null, counted: false }));
  return withStatus({ ...item, expect, replies });
}

/**
 * 장부 꼴 맞추기 — 없거나 깨진 것은 기본값, 같은 id 의 항목은 앞의 것만, 항목마다 status 를 다시 센다. 두 번 불러도 같다(store/book.js 가 읽을 때·쓸 때 부른다).
 * 판(v)이 2 보다 낮은 장부(없으면 1)는 참조에서 세운 받을 곳을 지우고(toOnlyExpect) 판을 올린다.
 */
export function normalizeBook(raw) {
  const o = obj(raw);
  const ls = obj(o.lastSync);
  const pendingConsults = arr(o.pendingConsults).map(normalizeConsultRequest).filter(Boolean);
  // 사람이 지운 자문 메일. 공문 카드의 발송 기록에서 빠진 등록을 채울 때 되살리지 않는다.
  const droppedConsults = arr(o.droppedConsults).filter((d) => str(d?.subject) && arr(d.to).length && num(d.sentAt) > 0)
    .map((d) => ({ subject: str(d.subject), to: d.to.map(lower), sentAt: num(d.sentAt) })).slice(-200);
  const upgrade = num(o.v, 1) < 2 ? toOnlyExpect : (it) => it;
  return {
    v: BOOK_VERSION,
    me: lower(o.me),
    settings: normalizeSettings(o.settings),
    items: uniqBy(arr(o.items).map(normalizeItem).filter(Boolean).map(upgrade), 'id'),
    ...(pendingConsults.length ? { pendingConsults } : {}),
    ...(droppedConsults.length ? { droppedConsults } : {}),
    // 자동 인증을 켠 시각 또는 마지막으로 확인한 시각(ms). 강제 새로고침·등록으로 회신 조회 창을 넓혀도 거슬러 올라가지 않는다.
    ...(Number.isSafeInteger(o.autoAcceptAfter) && o.autoAcceptAfter > 0 ? { autoAcceptAfter: o.autoAcceptAfter } : {}),
    syncedUntil: str(o.syncedUntil),
    lastSync: { at: num(ls.at), ok: ls.ok === true, error: str(ls.error), fetched: num(ls.fetched), linked: num(ls.linked), kind: str(ls.kind) },
  };
}

/**
 * 보낸 메일 하나 → 새 항목. full 은 등록 상세(mail_query_if_emaidID — To·CC·conversationId 가 여기만 있다), meta 는 mail_attachment_meta(첨부 목록).
 * 기대 키는 받는 사람(To)에서만 — cc 는 항목에 남겨 상세에 보이기만 한다(참조는 추적하지 않는다). me 와 이 메일의 보낸 주소를 함께 뺀다
 * (다른 별칭으로 보냈어도 나는 기다릴 사람이 아니다). 양식은 내 첨부 중 xlsx·docx — 받은 바이트로 병합한다(stored 는 금고에 넣은 뒤 sync 가 켠다).
 */
export function newItem(full, meta, { me = '', now = Date.now(), ownByAddress = true } = {}) {
  const f = obj(full);
  const from = toAddr(f.from);
  const to = addrs(f.to);
  const cc = addrs(f.cc);
  const attachments = attachmentsOf(meta ? obj(meta).attachments : []).map((a) => ({ ...a, stored: false, missing: false }));
  const templates = attachments.filter((a) => downloadable(a) && templateKind(a.name)).map((a) => ({ attachmentId: a.id, name: a.name, kind: templateKind(a.name), stored: false }));
  const subject = str(f.subject);
  return withStatus({
    id: str(f.id), conversationId: str(f.conversationId), internetMessageId: str(f.internetMessageId), subject, subjectKey: normalizeSubject(subject),
    sentAt: str(f.sentAt) || str(f.receivedAt), registeredAt: isoTime(now), webLink: str(f.webLink),
    from, to, cc,
    expect: expectOf({ to, me: [lower(me), from.address].filter(Boolean), ownByAddress }),
    replies: [], attachments, templates, status: null, synced: false, closed: false, note: '',
  });
}

/** 숫자 — expected: 빼지 않은 키 수, responded: 그중 완료, excluded: 뺀 키 수, done: 기다릴 키가 있고 다 찼다. 배지는 responded/expected, done 이면 "완료". */
export function statusOf(item) {
  const ex = arr(obj(item).expect);
  const live = ex.filter((e) => e && e.state !== 'excluded');
  const expected = live.length;
  const responded = live.filter((e) => e.state === 'done').length;
  return { expected, responded, excluded: ex.length - expected, done: expected > 0 && responded === expected };
}
export const withStatus = (item) => ({ ...item, status: statusOf(item) });

/** 아직 기다리는 항목인가 — 닫지 않았고 완료가 아니다. */
export const isOpen = (item) => !!item && !item.closed && !statusOf(item).done;

/**
 * 받은 메일 갱신 조회의 시작점. 열린 항목마다 기준 = 한 번 조회했으면(synced) 장부의 syncedUntil, 아니면 그 메일을 보낸 때.
 * 그중 가장 이른 것에서 1시간 앞(서버 시각·배달 지연으로 경계에 걸린 메일을 놓치지 않게 — 겹친 것은 이미 이어진 id 라 건너뛴다),
 * 단 now − windowDays 보다 이르지 않게. 열린 항목이 없으면 null(조회하지 않는다).
 * all: true 면(sync 의 refresh({force})) 닫지 않은 모든 항목을 보낸 때부터 다시 훑는다 — 놓친 회신 찾기.
 */
export function sinceOf(book, now, { all = false } = {}) {
  const b = obj(book);
  const nowMs = timeOf(now ?? Date.now());
  const windowDays = intIn(obj(b.settings).windowDays, 1, 3650, DEFAULTS.windowDays);
  const until = timeOf(b.syncedUntil);
  let min = Infinity;
  for (const it of arr(b.items)) {
    // 자문은 의견서와 지급 서류를 여러 번에 나눠 보낼 수 있어 첫 회신 후에도 추적 종료 전까지 살핀다. 받을 것을 정한 메일도 같다(파일을 나중에 따로 보낸다).
    if (!it || it.closed || (!all && !it.consult && !hasAsks(it) && statusOf(it).done)) continue;
    const base = !all && it.synced && Number.isFinite(until) ? until : timeOf(it.sentAt);
    min = Math.min(min, Number.isFinite(base) ? base : -Infinity);
  }
  if (min === Infinity) return null;
  const floor = nowMs - windowDays * DAY_MS;
  return isoTime(Math.max(min - HOUR_MS, floor));
}

/** 로컬 날짜 'YYYY-MM-DD'. */
function ymdOf(x) {
  const ms = timeOf(x);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * 병합 결과에 적는 출처 — org · name <address> · date. org 는 그 회신이 채운 도메인 키, 주소 키(내 도메인)나 키가 없으면 보낸 주소의 도메인,
 * 도메인도 없으면 주소 그대로.
 */
export function sourceOf(reply) {
  const r = obj(reply);
  const from = toAddr(r.from);
  const key = lower(r.key);
  const org = key && !key.startsWith('addr:') ? key : domainOf(from.address) || from.address;
  return { org, name: from.name, address: from.address, date: ymdOf(r.receivedAt) };
}
