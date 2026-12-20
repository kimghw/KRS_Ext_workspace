// 받은 메일 → 등록한 항목의 회신으로 잇기(순수) — 분류(자동 회신·배달 실패·내 메일)·점수(대화 id > 헤더 > 제목+도메인)·연결·수동 덮어쓰기.
//
// 2026-10-15 사용자 지정: "같은 도메인 메일 수신이 보낸 거랑 같으면 완료 … 이 숫자를 관리". 그래서 회신 하나가 채우는 것은 **보낸 사람의 기대 키**
// (도메인 키 또는 내 도메인의 주소 키, model.js expectOf) 하나이고, 센(counted) 회신이 있는 키가 done 이 된다. 자동 회신·배달 실패는 사람이 답한 것이
// 아니라 세지 않지만 저장은 한다 — 사람이 "세기" 로 바꿀 수 있게(계획 8절 7).
// 점수는 확실한 것부터: 3 = Outlook 대화 id 같음(또는 In-Reply-To/References 에 보낸 메일의 Message-ID), 2 = 머리표 뗀 제목이 같고 기대 키의 사람이 보냄,
// 1 = 기대 키의 사람이 나에게 보낸 메일 제목에 보낸 제목이 들어 있음(후보 — 사람이 "연결" 해야 센다). 0 은 버린다.
// 수동 표시(manual)는 다음 갱신이 되돌리지 않는다 — 사람이 고친 것이 이긴다. 꼴은 model.js(계획서 3.2).
// 확인(review — 2026-10-15 사용자 지정 "받은거 accept 할지 거부할지"): 새로 이어진 회신은 pending(확인 필요). 사람이 수락(setReview 'accepted')하면 세고,
// 거부('rejected')하면 세지 않아 그 받을 곳은 다시 기다림이 된다(같은 메일은 taken 이라 다시 잇지 않고, 다음 회신이 오면 새로 선다). 둘 다 manual.
// matchAll 의 autoCount(설정 requireAccept 의 반대)가 false 면 새 회신을 세지 않고 수락을 기다린다.

import { toAddr, domainOf, expectOf, normalizeSubject, normalizeReply, normalizeFollowup, normalizeSentReply, normalizeJudge, mailIdsOf, withStatus, timeOf, isoTime, REVIEW_STATES } from './model.js';

/** 시스템이 보낸 주소(로컬 부분) — 배달 실패 알림을 보내는 곳. Exchange 의 NDR 은 MicrosoftExchange<32자리 16진> 로도 온다. */
export const SYSTEM_FROM = [/^(postmaster|mailer-daemon|no-?reply|do-?not-?reply|noreply|bounce)/i, /^microsoftexchange[0-9a-f]{32}/i];
/** 배달 실패 제목. 한국어 Outlook·Exchange 는 "배달 못 함:"·"배달되지 않음:" 꼴. */
export const NDR_SUBJECT = [
  /undeliverable/i, /undelivered mail/i, /delivery (status|has failed)/i, /배달\s*(못\s*함|실패|할\s*수\s*없음)/, /배달되지\s*않음/, /전달\s*실패/, /returned mail/i, /mail delivery failed/i,
];
/** 자동 회신 제목(앞머리). 회신 머리표·[외부] 를 뗀 제목에도 대 본다("[외부] 자동 회신: …"). */
export const AUTO_SUBJECT = [/^(자동\s*회신|자동\s*응답|부재\s*중|automatic reply|auto(matic)?[- ]?reply|out of office|자리\s*비움)/i];

const lower = (x) => String(x ?? '').trim().toLowerCase();
const meSet = (me) => new Set((Array.isArray(me) ? me : [me]).map(lower).filter(Boolean));

/**
 * 받은 메일의 갈래 — self(내가 보낸 것, 저장하지 않음) · ndr(배달 실패) · auto(자동 회신 — 제목 또는 Auto-Submitted: auto-* 헤더) · reply(사람의 답).
 * 받은 메일 조회가 보낸 편지함까지 훑으므로(서버 기본 URL 이 모든 폴더) self 를 꼭 가른다.
 */
export function classify(mail, { me = '' } = {}) {
  const m = mail || {};
  const from = toAddr(m.from).address;
  if (from && meSet(me).has(from)) return 'self';
  const local = from.includes('@') ? from.slice(0, from.lastIndexOf('@')) : from;
  const subject = String(m.subject ?? '').trim();
  if (SYSTEM_FROM.some((re) => re.test(local)) || NDR_SUBJECT.some((re) => re.test(subject))) return 'ndr';
  const bare = normalizeSubject(subject);
  if (AUTO_SUBJECT.some((re) => re.test(subject) || re.test(bare))) return 'auto';
  if (/^auto-/i.test(String(m.headers?.autoSubmitted ?? '').trim())) return 'auto';
  return 'reply';
}

/**
 * 이 메일의 보낸 사람이 채우는 기대 키 — 주소 키(addr:주소)·그 주소가 든 키·도메인 키(하위 도메인 mail.foo.com 도 foo.com) 차례.
 * from 으로 못 찾으면 sender(대리 발송)로 한 번 더. 없으면 null — 받는 사람에 없던 곳에서 온 답("대상 아님"). 참조(CC)로만 받은 사람도 여기다
 * (받을 곳은 To 에서만 선다 — model.js expectOf).
 */
export function keyOf(mail, item) {
  const ex = Array.isArray(item?.expect) ? item.expect : [];
  // 자문 서류는 보낸 주소가 일치하는 위원에게만 붙인다. 대리 발송 주소나 같은 회사 사람의 서류를 섞지 않는다.
  if (item?.consult) return ex.find((e) => e.key === `addr:${toAddr(mail?.from).address}`)?.key || null;
  const who = [toAddr(mail?.from).address, mail?.sender ? toAddr(mail.sender).address : ''].filter(Boolean);
  for (const a of who) {
    const byAddr = ex.find((e) => e.key === `addr:${a}`) || ex.find((e) => Array.isArray(e.addresses) && e.addresses.includes(a));
    if (byAddr) return byAddr.key;
    const d = domainOf(a);
    if (!d) continue;
    const byDomain = ex.find((e) => e.kind === 'domain' && (e.key === d || d.endsWith(`.${e.key}`)));
    if (byDomain) return byDomain.key;
  }
  return null;
}

/** 항목의 회신 중 메일 보안 알림(via 'block'). */
const heldIn = (item) => (Array.isArray(item?.replies) ? item.replies : []).filter((r) => r?.via === 'block');

/**
 * 자문 메일에서 제목이 닿지 않아도 잇는 받을 곳(2026-12-16 사용자 지정: "인증안된 메일도 검색해서 확인해 주고 인증이 필요한건 인증이라고 표기해줘") — 없으면 null.
 *   · 메일 보안 알림: 위원이 보낸 것이면 그 위원. 위원 쪽 서버(같은 도메인이나 그 아래)의 배달 실패 통지면 그 도메인의 위원 — 여럿이면 누구 것인지 몰라 잇지 않는다.
 *   · 그렇게 이은 알림의 원 메일([수신] 을 누른 뒤 같은 사람·같은 제목으로 늦게 온 것): 알림과 같은 받을 곳 — 이어져야 알림이 풀린다(block.js heldOpen).
 * held 는 이 항목의 알림들(아직 장부에 넣지 않은 것까지 — matchAll).
 */
export function heldKeyOf(mail, item, held = heldIn(item)) {
  if (!item?.consult) return null;
  const from = toAddr(mail?.from).address;
  if (mail?.via !== 'block') {
    const subject = normalizeSubject(mail?.subject);
    return held.find((h) => h.key && toAddr(h.from).address === from && normalizeSubject(h.subject) === subject && !(timeOf(mail?.receivedAt) < timeOf(h.receivedAt)))?.key || null;
  }
  const key = keyOf(mail, item);
  if (key || classify(mail) !== 'ndr') return key;
  const d = domainOf(from);
  const at = !d ? [] : (item.expect || []).filter((e) => !(e.addedAt && timeOf(mail?.receivedAt) < timeOf(e.addedAt)) && (e.addresses || []).some((a) => { const x = domainOf(a); return !!x && (d === x || d.endsWith(`.${x}`)); }));
  // 더하기 전에 온 반송은 더한 곳의 것이 아니다. 남은 곳 가운데 제외하지 않은 곳이 먼저 — 틀린 주소를 제외하고 맞는 주소를 더한 뒤의 반송은 새 주소의 것이다(2026-12-16).
  const live = at.filter((e) => e.state !== 'excluded');
  const pick = live.length ? live : at;
  return pick.length === 1 ? pick[0].key : null;
}

/**
 * 항목의 메일들 — 원 메일과 더한 메일(followups — 같은 일로 뒤에 보낸 정정·독촉·추가 안내, 2026-12-17). 회신 잇기의 점수는 메일마다 따로 매겨 가장 높은 것을 쓴다
 * (더한 메일에 온 회신도 이 항목의 받을 곳으로 센다). 받을 곳·자문 배정은 항목 하나의 것을 같이 쓴다.
 */
export function headsOf(item) {
  const it = item || {};
  const head = (x) => ({ id: x.id, sentAt: x.sentAt, conversationId: x.conversationId, internetMessageId: x.internetMessageId, subjectKey: x.subjectKey || normalizeSubject(x.subject) });
  return [head(it), ...(Array.isArray(it.followups) ? it.followups.filter((f) => f && f.id).map(head) : [])];
}

/** 메일 하나(head)에 대한 점수 — 3/2/1/0. 받을 곳의 사람(key)은 항목의 것. 아무것도 닿지 않으면 0(느슨한 후보는 scoreOf 가 본다). */
function headScore(m, it, head, key, mine) {
  const got = timeOf(m.receivedAt);
  const sent = timeOf(head.sentAt);
  if (Number.isFinite(got) && Number.isFinite(sent) && got < sent) return 0;
  if (m.conversationId && head.conversationId && m.conversationId === head.conversationId) return 3;
  const mid = String(head.internetMessageId || '');
  const h = m.headers || {};
  if (mid && (String(h.inReplyTo || '').includes(mid) || String(h.references || '').includes(mid))) return 3;
  const subjectKey = head.subjectKey;
  if (key === null || !subjectKey) return 0;
  const subject = normalizeSubject(m.subject);
  if (subject === subjectKey) return 2;   // 보낸 뒤인 것은 위에서 가렸다
  const toMe = [...(m.to || []), ...(m.cc || [])].some((a) => mine.has(toAddr(a).address));
  if (got >= sent && toMe && subject.includes(subjectKey)) return 1;
  return 0;
}

/**
 * 메일이 이 항목의 회신일 확률 — 3/2/1/0(위 머리 주석). 점수 1 의 "나에게 온" 은 opts.me(없으면 항목을 보낸 주소 = 나)가 받는 사람(To∪CC)에 있는가.
 * 제목 견주기는 보낸 제목이 빈 글이면 하지 않는다(빈 제목끼리 모두 같아져서). 더한 메일이 있으면 메일마다 매겨 가장 높은 것(headsOf).
 */
export function scoreOf(mail, item, { me = '', held } = {}) {
  const m = mail || {};
  const it = item || {};
  const got = timeOf(m.receivedAt);
  const sent = timeOf(it.sentAt);
  // 보낸 때보다 먼저 받은 메일은 그 대화의 앞선 글이지 답이 아니다 — 내가 "Re:" 로 답한 메일을 등록하면 상대가 먼저 보낸 메일이 같은 대화 id 로 잡혀
  // 곧바로 완료가 됐다(2026-10-15 실제 메일함으로 실측 — 받고 2분 뒤에 답한 것이라 5분 여유로는 못 걸렀다). 두 시각 다 같은 Exchange 가 찍은 것이라
  // 시계 어긋남은 없고, 답은 보낸 뒤에만 온다 → 여유 없이 가른다. 시각을 모르면 가리지 않는다. 더한 메일은 원 메일보다 뒤라 원 메일의 때로 먼저 가른다.
  if (Number.isFinite(got) && Number.isFinite(sent) && got < sent) return 0;
  if (it.consult && !keyOf(m, it) && classify(m) !== 'ndr') return 0;
  const key = keyOf(m, it);
  const mine = meSet(me);
  if (!mine.size) mine.add(toAddr(it.from).address);
  let best = 0;
  for (const head of headsOf(it)) {
    best = Math.max(best, headScore(m, it, head, key, mine));
    if (best === 3) return 3;
  }
  // 제목이 닿지 않는 자문 메일 — 메일 보안에 붙잡힌 것과 그 원 메일은 후보로 잇는다.
  if (best || heldKeyOf(m, it, held)) return best || 1;
  // 위원이 첨부를 달아 보낸 메일도 제목·대화가 달라도 후보로 잇는다 — 앞서 보낸 다른 요청 메일(단체로 먼저 보낸 것)에 답장으로 서류를 보낸 위원(2026-12-20 사용자 지정:
  // "왜 한혁수 건은 메일이 왔는데 서류부족으로 잡히지? 이거 확인했었는데"). 세지 않고, Claude 판정(judge.js — separate)이 바란 서류를 담았으면 수락, 다른 일의 메일이면 거부한다.
  // 첨부 없는 다른 제목의 메일은 전처럼 잇지 않는다(consultreg.test '다른 요청').
  return looseConsult(m, it) ? 1 : 0;
}

/** 자문 위원이 첨부를 달아 보낸, 제목·대화가 닿지 않는 메일인가(scoreOf 의 마지막 갈래 — 2026-12-20). 보낸 때·대화·제목은 scoreOf 가 먼저 본다. */
function looseConsult(m, it) {
  return !!it?.consult && !!keyOf(m, it) && m?.hasAttachments === true && classify(m) === 'reply';
}

/** 받은 때(got)보다 앞서 보낸 항목의 메일 가운데 가장 늦은 때 — 같은 사람에게 여러 번 보냈으면 늦게 보낸 것에 대한 답(matchAll 의 동점 가르기). 없으면 원 메일의 때. */
function lastSentBefore(item, got) {
  const times = headsOf(item).map((h) => timeOf(h.sentAt)).filter(Number.isFinite);
  const fit = times.filter((t) => t <= got);
  return fit.length ? Math.max(...fit) : timeOf(item.sentAt);
}

/**
 * 받은 메일들을 항목들에 잇는다(장부는 고치지 않는다 — 결과를 applyReplies 로 넣는다).
 * 메일 하나는 항목 하나에만: 점수 최고, 동점이면 sentAt ≤ receivedAt 인 것 중 가장 늦게 보낸 항목(같은 사람에게 같은 제목을 다시 보냈으면 새 것에 대한 답).
 * 이미 어떤 항목의 replies 에 있는 id(와 opts.known — 닫힌 항목의 회신 id 처럼 items 에 없는 것)는 건너뛴다. 갈래:
 *   reply & 점수 ≥ 2 → 'reply', counted(키가 없으면 세지 않음 — "대상 아님") · reply & 점수 1 → 'candidate' · auto/ndr → 그 갈래, 세지 않음 · self → 버림.
 * 새로 이어진 회신은 모두 review 'pending'(확인 필요). opts.autoCount 가 false 면(설정 requireAccept) 사람의 답도 세지 않고 수락을 기다린다.
 * 메일 보안 알림을 푼 메일(via 'block')은 잇되 세지 않는다 — 원 메일이 받은 편지함에 와야 센다(2026-12-16, block.js heldOpen).
 * unmatched = 내 메일·이미 이은 것을 빼고 어느 항목에도 점수가 없던 메일 수.
 */
export function matchAll(mails, items, { me = '', known = [], autoCount = true } = {}) {
  const list = Array.isArray(items) ? items : [];
  const taken = new Set(known instanceof Set ? known : Array.isArray(known) ? known : []);
  for (const it of list) for (const r of it?.replies || []) if (r?.id) taken.add(r.id);
  const linked = [];
  // 항목마다의 메일 보안 알림 — 알림과 그 원 메일이 한 번에 와도 풀리게 이번에 이은 것을 더해 간다(메일은 받은 차례로 온다).
  const heldBy = new Map(list.filter(Boolean).map((it) => [it.id, heldIn(it)]));
  let unmatched = 0;
  for (const mail of Array.isArray(mails) ? mails : []) {
    const id = mail?.id;
    if (!id || taken.has(id)) continue;
    const cls = classify(mail, { me });
    if (cls === 'self') continue;
    taken.add(id);
    const got = timeOf(mail.receivedAt);
    let best = null;
    for (const item of list) {
      if (!item) continue;
      const score = scoreOf(mail, item, { me, held: heldBy.get(item.id) });
      if (!score) continue;
      const sent = lastSentBefore(item, got);
      const fits = sent <= got;
      if (!best || score > best.score || (score === best.score && ((fits && !best.fits) || (fits === best.fits && sent > best.sent)))) best = { item, score, fits, sent };
    }
    if (!best) { unmatched++; continue; }
    // 제목·대화 없이 위원 주소와 첨부로만 닿은 메일이 열린 자문 둘 이상에 걸리면 임의로 고르지 않는다 — 같은 위원이 두 자문에 있으면 어느 자문의 서류인지 모른다(2026-12-20 검토).
    if (best.score === 1 && looseConsult(mail, best.item) && list.some((it) => it && it !== best.item && scoreOf(mail, it, { me, held: heldBy.get(it.id) }) === 1 && looseConsult(mail, it))) {
      unmatched++;
      continue;
    }
    const key = keyOf(mail, best.item) || heldKeyOf(mail, best.item, heldBy.get(best.item.id));
    const kind = cls === 'reply' ? (best.score >= 2 ? 'reply' : 'candidate') : cls;
    const reply = normalizeReply({
      id, from: mail.from, key, receivedAt: mail.receivedAt, subject: mail.subject, conversationId: mail.conversationId, hasAttachments: mail.hasAttachments === true,
      kind, score: best.score, counted: autoCount !== false && kind === 'reply' && key !== null && mail.via !== 'block', manual: false, attachments: [], bodyStored: false, webLink: mail.webLink,
      review: 'pending', reviewedAt: '', via: mail.via,
    });
    if (reply.via === 'block') heldBy.get(best.item.id).push(reply);
    linked.push({ itemId: best.item.id, reply });
  }
  return { linked, unmatched };
}

const byTime = (a, b) => (timeOf(a.receivedAt) || 0) - (timeOf(b.receivedAt) || 0);

/* ---------------------------------------------------------- 내가 뒤에 보낸 메일(보이기만 — 세지 않는다) */

/**
 * 내가 보낸 메일의 받는 사람(To)이 채우는 받을 곳 키들 — 받는 사람마다 keyOf(그 주소가 보낸 것처럼: 주소 키·그 주소가 든 키·도메인 키, 자문은 주소가 같은 위원만).
 * 주소를 고친 곳은 고침 전 주소(fixedFrom)로 보낸 것도 그 곳의 것이다. 참조(CC)는 보지 않는다(받을 곳이 받는 사람에서만 서는 것과 같게). 나·받을 곳에 없는 사람은 빠진다.
 */
export function sentKeysOf(mail, item) {
  const keys = new Set();
  for (const a of Array.isArray(mail?.to) ? mail.to : []) {
    const address = toAddr(a).address;
    if (!address) continue;
    const k = keyOf({ from: { address } }, item) || (item?.expect || []).find((e) => e.fixedFrom === address)?.key;
    if (k) keys.add(k);
  }
  return [...keys];
}

/**
 * 내가 보낸 메일이 이 항목의 뒤따른 메일인 정도 — 3: 이 항목의 메일(원 메일·더한 메일)이나 받을 곳의 회신과 같은 대화(받을 곳의 회신에 내가 답한 것),
 * 2: 머리표 뗀 제목이 이 항목 메일의 제목과 같거나 그것을 품는다(새로 쓴 메일). 0: 닿지 않음. 원 메일을 보낸 때보다 늦지 않으면 늘 0(앞선 메일이지 뒤따른 메일이 아니다).
 * 메일 보안 알림(via 'block')의 대화 id 는 알림 메일의 것이라 보지 않는다.
 */
export function sentScoreOf(mail, item) {
  const at = timeOf(mail?.sentAt || mail?.receivedAt);
  const sent = timeOf(item?.sentAt);
  if (!Number.isFinite(at) || !Number.isFinite(sent) || at <= sent) return 0;
  const heads = headsOf(item);
  const convs = new Set([...heads.map((h) => h.conversationId), ...(item.replies || []).filter((r) => r && r.key && r.via !== 'block').map((r) => r.conversationId)].filter(Boolean));
  if (mail.conversationId && convs.has(mail.conversationId)) return 3;
  const s = normalizeSubject(mail.subject);
  if (s && heads.some((h) => h.subjectKey && (s === h.subjectKey || s.includes(h.subjectKey)))) return 2;
  return 0;
}

/**
 * 보낸 편지함의 메일들 → 항목마다 내가 뒤에 보낸 메일(장부는 고치지 않는다 — 결과를 applySent 로 넣는다). 메일은 받을 곳의 사람이 받는 사람에 있고(sentKeysOf)
 * 이 항목과 닿는 것(sentScoreOf)만. 관계없는 메일(받을 곳이 없거나 닿지 않는 것)은 버린다. 같은 사람이 여러 항목의 받을 곳이면 그 사람 몫은 한 항목에만 —
 * 점수가 높은 것, 같으면 그 메일보다 앞서 가장 늦게 보낸 항목(matchAll 과 같은 가르기). 한 메일이 여러 사람에게 갔으면 사람마다 이긴 항목 모두에 붙는다.
 * 원 메일·더한 메일·이미 붙인 메일(와 opts.known)은 건너뛴다. 임시보관은 버린다. → [{ itemId, sent }]
 */
export function matchSent(mails, items, { known = [] } = {}) {
  const list = (Array.isArray(items) ? items : []).filter(Boolean);
  const skip = new Set(known instanceof Set ? known : Array.isArray(known) ? known : []);
  for (const it of list) {
    for (const id of mailIdsOf(it)) skip.add(id);
    for (const s of it.sentReplies || []) if (s?.id) skip.add(s.id);
  }
  const out = [];
  for (const mail of Array.isArray(mails) ? mails : []) {
    if (!mail?.id || skip.has(mail.id) || mail.isDraft === true) continue;
    skip.add(mail.id);
    const at = timeOf(mail.sentAt || mail.receivedAt);
    const best = new Map();   // 받는 사람 주소 → { item, score, sent }
    for (const item of list) {
      const score = sentScoreOf(mail, item);
      if (!score) continue;
      const sent = lastSentBefore(item, at);
      for (const a of mail.to || []) {
        const address = toAddr(a).address;
        if (!address || !sentKeysOf({ to: [{ address }] }, item).length) continue;
        const cur = best.get(address);
        if (!cur || score > cur.score || (score === cur.score && sent > cur.sent)) best.set(address, { item, score, sent });
      }
    }
    const won = new Set([...best.values()].map((b) => b.item));
    for (const item of won) {
      const sent = normalizeSentReply({ ...mail, sentAt: mail.sentAt || mail.receivedAt, bodyStored: false });
      if (sent) out.push({ itemId: item.id, sent });
    }
  }
  return out;
}

/** 내가 뒤에 보낸 메일을 더한다 — 이미 있는 id·원 메일·더한 메일은 건너뛰고 보낸 차례로. 받을 곳 상태·status 는 건드리지 않는다(세지 않는다). 더한 것이 없으면 같은 item. */
export function applySent(item, list) {
  const have = new Set([...mailIdsOf(item), ...(item.sentReplies || []).map((s) => s.id)]);
  const fresh = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const s = normalizeSentReply(raw);
    if (!s || have.has(s.id)) continue;
    have.add(s.id);
    fresh.push(s);
  }
  if (!fresh.length) return item;
  const sentReplies = [...(item.sentReplies || []), ...fresh].sort((a, b) => (timeOf(a.sentAt) || 0) - (timeOf(b.sentAt) || 0));
  return { ...item, sentReplies };
}

/**
 * 회신에서 기대 키 상태를 다시 맞춘다. 수동이 아닌 키는 센 회신이 있으면 done(by = 가장 먼저 답한 주소, doneAt = 그 받은 때), 없으면 open.
 * 수동(manual) 키는 되돌리지 않는다 — open 인 수동 키만, 이번에 새로 센 회신(fresh)이 있으면 done 으로 올린다. excluded 는 손대지 않는다.
 */
function settle(item, fresh = []) {
  const replies = Array.isArray(item.replies) ? item.replies : [];
  const counted = replies.filter((r) => r.counted && r.key).sort(byTime);
  const freshKeys = new Set(fresh.filter((r) => r && r.counted && r.key).map((r) => r.key));
  const expect = (item.expect || []).map((e) => {
    if (e.state === 'excluded') return e;
    const r = counted.find((x) => x.key === e.key);
    if (!e.manual) return r ? { ...e, state: 'done', by: r.from.address, doneAt: r.receivedAt } : { ...e, state: 'open', by: '', doneAt: '' };
    if (e.state === 'open' && r && freshKeys.has(e.key)) return { ...e, state: 'done', by: r.from.address, doneAt: r.receivedAt };
    return e;
  });
  return withStatus({ ...item, expect });
}

/** 새로 이어진 회신을 더한다 — 이미 있는 id 는 건너뛰고(있는 것의 수동 표시를 지킨다), 센 회신이 채운 키는 done, status 다시 셈. */
export function applyReplies(item, replies) {
  const have = new Set((item.replies || []).map((r) => r.id));
  const fresh = [];
  for (const raw of Array.isArray(replies) ? replies : []) {
    const r = normalizeReply(raw);
    if (!r || have.has(r.id)) continue;
    have.add(r.id);
    fresh.push(r);
  }
  return settle({ ...item, replies: [...(item.replies || []), ...fresh] }, fresh);
}

/**
 * 이미 이은 후보(점수 1)를 지금 규칙으로 다시 견준다 — 한 번 이은 메일은 다시 잇지 않으므로(matchAll 의 taken) 제목 규칙이 바뀌면 장부의 후보가 그대로 남는다
 * (2026-12-17: "[RE][원 제목]" 꼴 회신이 후보로만 남아 자문 위원이 기다림이었다). 이제 점수 2 이상인 후보는 새로 이은 회신처럼 올린다 — 확인 필요(pending)이고
 * autoCount 면 센다. 사람이 손댄 것(manual·수락·거부)·메일 보안 알림은 그대로. 올린 것이 없으면 같은 item.
 */
export function rescore(item, { me = '', autoCount = true } = {}) {
  const fresh = [];
  const replies = (Array.isArray(item?.replies) ? item.replies : []).map((r) => {
    if (r?.kind !== 'candidate' || r.manual || r.review !== 'pending' || r.via === 'block') return r;
    const score = scoreOf(r, item, { me });
    if (score < 2) return r;
    const key = r.key || keyOf(r, item);
    const next = { ...r, kind: 'reply', score, key, counted: autoCount !== false && key !== null };
    fresh.push(next);
    return next;
  });
  return fresh.length ? settle({ ...item, replies }, fresh) : item;
}

/**
 * 기대 키 하나를 사람이 정한다(manual:true — 이후 갱신이 되돌리지 않는다). done 이면 by/doneAt 은 그 키의 센 회신에서, 없으면 opts.now.
 * 계약 밖 덧붙임: state 'auto' 는 수동 표시를 풀고 회신대로 다시 맞춘다("포함" 이나 "되돌리기" 를 자동으로 돌리고 싶을 때).
 */
export function setExpect(item, key, state, { now = null } = {}) {
  const k = lower(key);
  if (!(item.expect || []).some((e) => e.key === k)) return withStatus(item);
  if (state === 'auto') return settle({ ...item, expect: item.expect.map((e) => (e.key === k ? { ...e, manual: false, state: e.state === 'excluded' ? 'open' : e.state } : e)) });
  if (!['open', 'done', 'excluded'].includes(state)) return withStatus(item);
  const r = (item.replies || []).filter((x) => x.counted && x.key === k).sort(byTime)[0];
  const expect = item.expect.map((e) => {
    if (e.key !== k) return e;
    if (state !== 'done') return { ...e, state, manual: true, by: '', doneAt: '' };
    const at = now == null ? '' : isoTime(now);
    return { ...e, state, manual: true, by: r ? r.from.address : e.by || '', doneAt: r ? r.receivedAt : e.doneAt || at };
  });
  return withStatus({ ...item, expect });
}

/**
 * 받을 곳을 하나 더한다(2026-12-16 사용자 지정: "추가도 넣으면 좋을듯 한데. 그거 제외 하고 새로 넣어줘") — 주소가 틀려 반송된 곳을 제외하고 맞는 주소로 다시 기다릴 때.
 * 늘 주소 하나가 키 하나이고, 받는 사람(to)에도 들어가되 더한 때(addedAt)로 실제로 보낸 주소와 가른다. 자문이면 제외한 같은 도메인 위원의 문건을, 없으면 이 메일의 문건 모두를 맡긴다.
 * 이미 "대상 아님" 으로 와 있던 그 사람의 답은 잇고, synced 를 풀어 다음 갱신이 보낸 때부터 다시 훑게 한다. 주소가 아니거나 이미 있는 곳이면 그대로(같은 item).
 */
export function addExpect(item, address, { autoCount = true, now = Date.now() } = {}) {
  const a = toAddr(address).address;
  const expect = item.expect || [];
  if (!/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(a) || expect.some((e) => e.key === `addr:${a}` || (e.addresses || []).includes(a))) return item;
  const key = `addr:${a}`;
  const next = {
    ...item, synced: false,
    to: [...(item.to || []).filter((x) => x.address !== a), { name: '', address: a }],
    expect: [...expect, { key, kind: 'address', label: a, addresses: [a], state: 'open', manual: false, doneAt: '', by: '', addedAt: isoTime(now) }],
    replies: (item.replies || []).map((r) => (r.key || r.manual || r.via === 'block' || r.kind !== 'reply' || toAddr(r.from).address !== a ? r : { ...r, key, counted: autoCount !== false })),
  };
  if (item.consult) {
    const given = item.consult.assignments || [];
    const off = new Set(expect.filter((e) => e.state === 'excluded').flatMap((e) => e.addresses || []).filter((x) => domainOf(x) === domainOf(a)));
    const from = given.filter((x) => off.has(x.address) && x.topics.length).at(-1);
    next.consult = { ...item.consult, assignments: [...given.filter((x) => x.address !== a), { address: a, topics: from ? [...from.topics] : [...new Set(given.flatMap((x) => x.topics))] }] };
  }
  return settle(next);
}

/**
 * 같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)을 항목에 더한다(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고" — 같은 자문의 정정 안내를 따로 등록했던 캡처).
 * mail 은 보낸 메일의 상세(id·대화 id·Message-ID·제목·보낸 때·받는 사람·첨부). 그 메일에 온 회신은 이 항목의 받을 곳으로 센다(scoreOf 가 메일마다 매긴다) —
 * synced 를 풀어 다음 갱신이 보낸 때부터 다시 훑게 한다.
 * replies 는 따로 등록돼 있던 그 메일의 회신(등록을 이 항목으로 옮길 때) — 이 항목의 받을 곳으로 다시 잇는다(받을 곳에 없는 사람의 것은 "대상 아님", 사람이 정한 수락·거부는 그대로).
 * addRecipients 면(자문이 아닌 메일만) 받을 곳에 없던 받는 사람을 받을 곳으로 세운다(더한 때를 적는다). 원 메일·이미 더한 메일이면 그대로(같은 item).
 */
export function attachMail(item, mail, { replies = [], now = Date.now(), autoCount = true, addRecipients = false, me = '', ownByAddress = true } = {}) {
  const f = normalizeFollowup({ ...(mail || {}), addedAt: isoTime(now) });
  if (!f || f.id === item.id || (item.followups || []).some((x) => x.id === f.id)) return item;
  const followups = [...(item.followups || []), f].sort((a, b) => (timeOf(a.sentAt) || 0) - (timeOf(b.sentAt) || 0));
  let expect = item.expect || [];
  if (addRecipients && !item.consult) {
    const covered = (a) => expect.some((e) => (e.addresses || []).includes(a) || (e.kind === 'domain' && domainOf(a) && (domainOf(a) === e.key || domainOf(a).endsWith(`.${e.key}`))));
    const fresh = expectOf({ to: f.to.filter((a) => !covered(a.address)), me: [me, toAddr(item.from).address].filter(Boolean), ownByAddress })
      .filter((e) => !expect.some((x) => x.key === e.key))
      .map((e) => ({ ...e, addedAt: f.addedAt }));
    expect = [...expect, ...fresh];
  }
  // 내가 뒤에 보낸 메일로 찾아 둔 것을 더하면 더한 메일 쪽으로만 둔다(같은 메일을 두 곳에 두지 않는다 — 2026-12-18).
  const next = { ...item, synced: false, followups, expect, ...(item.sentReplies ? { sentReplies: item.sentReplies.filter((s) => s.id !== f.id) } : {}) };
  const have = new Set((item.replies || []).map((r) => r.id));
  const keys = new Set(expect.map((e) => e.key));
  const moved = (Array.isArray(replies) ? replies : []).map(normalizeReply).filter((r) => r && !have.has(r.id)).map((r) => {
    if (r.key && keys.has(r.key)) return r;
    const key = keyOf(r, next) || (r.via === 'block' ? heldKeyOf(r, next, []) : null);
    return { ...r, key, counted: key !== null && r.counted };
  });
  return applyReplies(next, moved);
}

/** 더한 메일을 뗀다(잘못 더했을 때) — 더한 메일 목록에서만 빼고, 이미 이어진 회신은 그대로 둔다. 없는 id 면 그대로(같은 item). */
export function detachMail(item, mailId) {
  if (!(item.followups || []).some((f) => f.id === mailId)) return item;
  const followups = item.followups.filter((f) => f.id !== mailId);
  const { followups: _gone, ...rest } = item;
  return withStatus(followups.length ? { ...rest, followups } : rest);
}

const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

/**
 * 받을 곳 하나를 고친다(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고") — 이름(label)과 주소(changes: [{ from, address }])를 한 번에.
 *   · label: 빈 글이면 사람이 정한 이름을 풀고 받는 사람 이름·주소로 되돌린다. 있으면 named(자문 카드에서 찾은 성명보다 먼저 보인다). undefined 면 그대로.
 *   · 주소: 틀린 주소(from)를 맞는 주소(address)로 — 지금까지는 '제외'+'추가' 두 번이었다(fable·astra 와 정함: 그 줄을 그 자리에서 바꾼다).
 *     주소 키 줄은 키가 addr:새 주소. 도메인 키 줄은 같은 회사 주소면 키 그대로 주소만 바꾸고, 다른 도메인이면 주소 하나짜리 줄은 그 도메인 키로(이미 있으면 addr:새 주소),
 *     주소가 여럿인 줄은 그 주소만 빼서 새 줄로 세운다. 옛 주소는 fixedFrom(처음 주소)으로 남고, 고친 때(addedAt) 이전의 반송은 새 주소의 것이 아니다(heldKeyOf).
 *     키가 바뀌면 손으로 정한 상태·제외를 풀어 다시 기다리고, 옛 주소의 메일 보안 알림·배달 실패는 그 줄에서 떼며, 사람의 회신과 받을 곳 키로 적은 기록
 *     (받을 것의 판정·사람 표시, 자문 서류 확인의 위원 주소)은 새 줄로 옮긴다. 고친 주소에서 이미 "대상 아님" 으로 와 있던 답은 잇는다.
 *     자문이면 고친 주소를 받는 사람(to — 배정이 to 로 선다)에 넣고 옛 주소의 문건을 잇는다(실제로 보낸 옛 주소는 to 에 남고, sentTo 는 더한 때로 가른다).
 *     synced 를 풀어 다음 갱신이 보낸 때부터 고친 주소의 회신을 찾는다.
 * from 이 없으면 그 줄의 첫 주소. 주소가 아니거나 다른 줄에 이미 있는 주소면 그대로(같은 item) — 패널이 먼저 까닭을 말한다.
 */
export function editExpect(item, key, { label, changes = [], now = Date.now(), autoCount = true } = {}) {
  let k = lower(key);
  if (!(item.expect || []).some((x) => x.key === k)) return item;
  let next = item;
  for (const c of Array.isArray(changes) ? changes : []) {
    const out = fixAddress(next, k, c?.from, c?.address, { now, autoCount });
    if (!out) return item;
    next = out.item;
    k = out.key;
  }
  if (label !== undefined) {
    const name = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    next = { ...next, expect: next.expect.map((x) => {
      if (x.key !== k) return x;
      if (name) return { ...x, label: name, named: true };
      if (!x.named) return x;
      const { named: _n, ...rest } = x;
      const first = rest.addresses[0] || '';
      return { ...rest, label: rest.kind === 'domain' ? rest.key : (next.to || []).find((y) => y.address === first)?.name || first };
    }) };
  }
  return next === item ? item : settle(next);
}

/** 주소 하나 고치기(editExpect 의 한 걸음). → { item, key: 이 줄의 지금 키 } · 고칠 것이 없으면 그대로 · 못 고치면 null. */
function fixAddress(item, k, from, address, { now, autoCount }) {
  const e = item.expect.find((x) => x.key === k);
  const a = toAddr(address).address;
  const old = lower(from) && e.addresses.includes(lower(from)) ? lower(from) : e.addresses[0] || '';
  if (!a || a === old) return { item, key: k };
  if (!EMAIL.test(a) || item.expect.some((x) => x.key === `addr:${a}` || (x.addresses || []).includes(a))) return null;
  const d = domainOf(a);
  const same = e.kind === 'domain' && !!d && (d === e.key || d.endsWith(`.${e.key}`));
  const split = e.kind === 'domain' && !same && e.addresses.length > 1;
  const free = (x) => !item.expect.some((y) => y.key === x);
  const newKey = e.kind !== 'domain' ? `addr:${a}` : same ? k : d && free(d) ? d : `addr:${a}`;
  if (newKey !== k && !free(newKey)) return null;
  const at = isoTime(now);
  const fresh = { state: 'open', manual: false, by: '', doneAt: '', addedAt: at };
  const kind = newKey.startsWith('addr:') ? 'address' : 'domain';
  // 이름: 사람이 정한 것·주소 줄의 사람 이름은 그대로, 주소였으면 새 주소, 도메인이 바뀌면 새 도메인.
  const labelOf = () => (e.named ? e.label : kind === 'domain' ? (same ? e.label : d) : e.kind === 'address' && e.label && e.label !== old ? e.label : a);
  let expect;
  if (split) {
    const born = { key: newKey, kind, label: kind === 'domain' ? d : a, addresses: [a], ...fresh, fixedFrom: old };
    expect = item.expect.flatMap((x) => (x.key === k ? [{ ...x, addresses: x.addresses.filter((y) => y !== old) }, born] : [x]));
  } else {
    const row = { ...e, key: newKey, kind, label: labelOf(), addresses: same ? [...new Set([...e.addresses.filter((y) => y !== old), a])] : [a], fixedFrom: e.fixedFrom || old, ...(newKey !== k ? fresh : {}) };
    expect = item.expect.map((x) => (x.key === k ? row : x));
  }
  const moved = !split && newKey !== k;
  const replies = (item.replies || []).map((r) => {
    if (moved && r.key === k) return r.via === 'block' || r.kind === 'ndr' ? { ...r, key: null, counted: false } : { ...r, key: newKey };
    if (!r.key && !r.manual && r.via !== 'block' && r.kind === 'reply' && toAddr(r.from).address === a) return { ...r, key: newKey, counted: autoCount !== false };
    return r;
  });
  const next = { ...item, synced: false, expect, replies };
  if (moved && item.asks) next.asks = renameAskKey(item.asks, k, newKey);
  if (item.consult) {
    // 자문 줄은 늘 주소 하나 — 배정은 받는 사람(to)으로 선다(model.js normalizeItem). 옛 주소도 사람이 더하거나 고친 것(addedAt — 메일이 실제로 가지 않았다)이면 뺀다.
    const given = item.consult.assignments || [];
    const topics = given.find((x) => x.address === old)?.topics || [];
    const named = (item.to || []).find((x) => x.address === old)?.name || '';
    const gone = (x) => x === a || (!!e.addedAt && x === old);
    next.to = [...(item.to || []).filter((x) => !gone(x.address)), { name: named, address: a }];
    next.consult = { ...item.consult, assignments: [...given.filter((x) => !gone(x.address)), { address: a, topics: [...topics] }] };
    const people = item.consult.review?.people;
    if (Array.isArray(people)) next.consult.review = { ...item.consult.review, people: people.map((p) => (p?.address === old ? { ...p, address: a } : p)) };
  }
  return { item: next, key: split ? k : newKey };
}

/** 받을 것(asks)에 받을 곳 키로 적은 판정·사람 표시를 새 키로 옮긴다. */
function renameAskKey(asks, from, to) {
  const marks = asks.marks ? Object.fromEntries(Object.entries(asks.marks).map(([mk, v]) => {
    const [key, id] = mk.split('\u0001');
    return [key === from ? `${to}\u0001${id}` : mk, v];
  })) : null;
  const people = asks.review?.people;
  return {
    ...asks,
    ...(marks ? { marks } : {}),
    ...(Array.isArray(people) ? { review: { ...asks.review, people: people.map((p) => (p?.key === from ? { ...p, key: to } : p)) } } : {}),
  };
}

/**
 * 보낸 편지함의 메일이 이 항목과 닿는 정도 — 메일 더하기의 후보를 앞에 세우는 데 쓴다(2026-12-17). people 은 받는 사람 가운데 받을 곳의 주소 수,
 * subject 는 2(머리표 뗀 제목이 같거나 서로 품는다) · 1(맨 앞 [머리표]가 같다 — "[서면 자문 요청] 자문 일자 정정 안내") · 0. score 가 0 이면 닿지 않는다.
 */
export function relatedOf(mail, item) {
  const mine = new Set((item?.expect || []).flatMap((e) => e.addresses || []));
  const people = new Set((mail?.to || []).map((a) => toAddr(a).address).filter((a) => mine.has(a))).size;
  const s = normalizeSubject(mail?.subject);
  const k = item?.subjectKey || normalizeSubject(item?.subject);
  const tag = (x) => (/^\s*(\[[^\]]+\]|【[^】]+】)/.exec(x)?.[1] || '').replace(/\s+/g, '');
  const subject = s && k && (s === k || s.includes(k) || k.includes(s)) ? 2 : tag(s) && tag(s) === tag(k) ? 1 : 0;
  return { people, subject, score: (people ? 2 : 0) + subject };
}

const replaceReply = (item, next) => ({ ...item, replies: item.replies.map((r) => (r.id === next.id ? next : r)) });

/** 회신을 기대 키 하나에 잇는다(후보의 "연결") — 키를 정하고 센다(후보는 reply 로), 사람이 이은 것이니 수락으로. 모르는 키·없는 회신·메일 보안 알림이면 그대로. */
export function linkReply(item, replyId, key, { now = null } = {}) {
  const r = (item.replies || []).find((x) => x.id === replyId);
  const k = lower(key);
  if (!r || r.via === 'block' || !(item.expect || []).some((e) => e.key === k)) return withStatus(item);
  const next = { ...r, key: k, counted: true, manual: true, kind: r.kind === 'candidate' ? 'reply' : r.kind, review: 'accepted', reviewedAt: now == null ? '' : isoTime(now) };
  return settle(replaceReply(item, next), [next]);
}

/** 회신을 키에서 뗀다 — 회신은 남기고(다음 갱신이 다시 잇지 않게, 본문·첨부도 그대로) 키·세기만 지운다. 그 키의 유일한 센 회신이었으면 수동 아닌 키는 다시 open. */
export function unlinkReply(item, replyId) {
  const r = (item.replies || []).find((x) => x.id === replyId);
  if (!r) return withStatus(item);
  return settle(replaceReply(item, { ...r, key: null, counted: false, manual: true }));
}

/**
 * 수락/거부 — 사람이 회신을 보고 정한다(manual — 갱신이 되돌리지 않는다).
 *   accepted: 센다. 키가 없는 회신이면 보낸 사람으로 키를 찾아 본다(자동 회신·배달 실패를 받은 것으로 치는 경우), 후보는 reply 로. 그 받을 곳은 완료.
 *   rejected: 세지 않는다 — 키는 남겨 어디서 온 답이었는지 보이게 하고, 그 받을 곳의 유일한 센 회신이었으면 수동 아닌 받을 곳은 다시 기다림(settle).
 * 모르는 상태·없는 회신이면 그대로. 메일 보안 알림(via 'block')도 그대로 — 알림일 뿐이라 원 메일이 와야 정한다. reviewedAt 은 opts.now(없으면 '').
 */
export function setReview(item, replyId, state, { now = null } = {}) {
  const r = (item.replies || []).find((x) => x.id === replyId);
  if (!r || r.via === 'block' || !REVIEW_STATES.includes(state) || state === 'pending') return withStatus(item);
  const on = state === 'accepted';
  const next = {
    ...r, key: r.key || (on ? keyOf(r, item) : null), counted: on, manual: true, kind: on && r.kind === 'candidate' ? 'reply' : r.kind,
    review: state, reviewedAt: now == null ? '' : isoTime(now),
  };
  return settle(replaceReply(item, next), on ? [next] : []);
}

/**
 * 저절로 한 수락·거부(2026-12-18 사용자 지정: "확인 필요는 수신하면 열어서 사용자의 필요 요구사항을 만족했는지 확인 하고 LLM이 결정하도록 해줘") — judge.js 가 Claude CLI 나
 * 이 PC 의 규칙으로 정한 것(verdict = { decision: 'accepted'|'rejected'|'', reason, covers, by, rules, error })을 회신의 judge 에 적는다.
 * apply 면(설정 requireAccept 가 꺼져 있으면) 확인 상태도 정한다 — 수락은 센다(후보는 회신으로, 키가 없으면 보낸 사람으로 찾고 못 찾으면 정하지 않는다), 거부는 세지 않는다
 * (그 받을 곳의 유일한 센 회신이었으면 수동 아닌 받을 곳은 다시 기다림). manual 은 false 그대로라 사람이 수락·거부로 뒤집을 수 있다.
 * 사람이 정한 회신(manual)·이미 정한 회신(pending 이 아님)·메일 보안 알림·없는 회신이면 그대로(같은 item). decision 이 '' 면 까닭(error)만 적는다(확인 필요로 남는다).
 */
export function judgeReply(item, replyId, verdict, { now = null, apply = true } = {}) {
  const r = (item?.replies || []).find((x) => x.id === replyId);
  if (!r || r.manual || r.via === 'block' || r.review !== 'pending') return item;
  const v = verdict && typeof verdict === 'object' ? verdict : {};
  const decision = v.decision === 'accepted' || v.decision === 'rejected' ? v.decision : '';
  const at = now == null ? '' : isoTime(now);
  const key = r.key || (decision === 'accepted' ? keyOf(r, item) : null);
  const go = apply !== false && !!decision && !(decision === 'accepted' && !key);
  const judge = normalizeJudge({ ...v, decision, at, applied: go });
  if (!go) return withStatus(replaceReply(item, { ...r, judge }));
  const on = decision === 'accepted';
  const next = { ...r, key, counted: on, kind: on && r.kind === 'candidate' ? 'reply' : r.kind, review: decision, reviewedAt: at, judge };
  return settle(replaceReply(item, next), on ? [next] : []);
}

/** 세기/빼기 = 수락/거부(옛 이름 — sync.counted 가 쓴다). */
export const setCounted = (item, replyId, counted, opts) => setReview(item, replyId, counted ? 'accepted' : 'rejected', opts);
