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

import { toAddr, domainOf, normalizeSubject, normalizeReply, withStatus, timeOf, isoTime, REVIEW_STATES } from './model.js';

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
 * 메일이 이 항목의 회신일 확률 — 3/2/1/0(위 머리 주석). 점수 1 의 "나에게 온" 은 opts.me(없으면 항목을 보낸 주소 = 나)가 받는 사람(To∪CC)에 있는가.
 * 제목 견주기는 보낸 제목이 빈 글이면 하지 않는다(빈 제목끼리 모두 같아져서).
 */
export function scoreOf(mail, item, { me = '', held } = {}) {
  const m = mail || {};
  const it = item || {};
  const got = timeOf(m.receivedAt);
  const sent = timeOf(it.sentAt);
  // 보낸 때보다 먼저 받은 메일은 그 대화의 앞선 글이지 답이 아니다 — 내가 "Re:" 로 답한 메일을 등록하면 상대가 먼저 보낸 메일이 같은 대화 id 로 잡혀
  // 곧바로 완료가 됐다(2026-10-15 실제 메일함으로 실측 — 받고 2분 뒤에 답한 것이라 5분 여유로는 못 걸렀다). 두 시각 다 같은 Exchange 가 찍은 것이라
  // 시계 어긋남은 없고, 답은 보낸 뒤에만 온다 → 여유 없이 가른다. 시각을 모르면 가리지 않는다.
  if (Number.isFinite(got) && Number.isFinite(sent) && got < sent) return 0;
  if (it.consult && !keyOf(m, it) && classify(m) !== 'ndr') return 0;
  if (m.conversationId && it.conversationId && m.conversationId === it.conversationId) return 3;
  const mid = String(it.internetMessageId || '');
  const h = m.headers || {};
  if (mid && (String(h.inReplyTo || '').includes(mid) || String(h.references || '').includes(mid))) return 3;
  const key = keyOf(m, it);
  const subjectKey = it.subjectKey || normalizeSubject(it.subject);
  // 제목이 닿지 않는 자문 메일 — 메일 보안에 붙잡힌 것과 그 원 메일만 후보로 잇는다.
  const loose = () => (heldKeyOf(m, it, held) ? 1 : 0);
  if (key === null || !subjectKey) return loose();
  const subject = normalizeSubject(m.subject);
  if (subject === subjectKey) return 2;   // 보낸 뒤인 것은 위에서 가렸다
  const mine = meSet(me);
  if (!mine.size) mine.add(toAddr(it.from).address);
  const toMe = [...(m.to || []), ...(m.cc || [])].some((a) => mine.has(toAddr(a).address));
  if (got >= sent && toMe && subject.includes(subjectKey)) return 1;
  return loose();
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
      const sent = timeOf(item.sentAt);
      const fits = sent <= got;
      if (!best || score > best.score || (score === best.score && ((fits && !best.fits) || (fits === best.fits && sent > best.sent)))) best = { item, score, fits, sent };
    }
    if (!best) { unmatched++; continue; }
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

/** 세기/빼기 = 수락/거부(옛 이름 — sync.counted 가 쓴다). */
export const setCounted = (item, replyId, counted, opts) => setReview(item, replyId, counted ? 'accepted' : 'rejected', opts);
