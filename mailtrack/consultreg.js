// mail_send 의 성공 응답에는 Graph ID 가 없다. 보낸 편지함에 반영된 실제 메일 한 건을 확인한 뒤
// 기존 등록 경로를 쓴다. 보낸 시점과 수신자·제목을 고정해 두어 나중에 보낸 동명 메일이 섞이지 않게 한다.
import { expectOf, isoTime, normalizeConsultRequest, timeOf, toAddr } from './model.js';
import { applyReplies, keyOf } from './match.js';

const subjectOf = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
export const requestKey = (r) => JSON.stringify([r.userEmail, r.sentAt, subjectOf(r.subject), r.to]);
export const hasRequest = (book, req) => book.pendingConsults?.some((r) => requestKey(r) === requestKey(req)) === true;
export const dropRequest = (book, req) => ({
  ...book, pendingConsults: (book.pendingConsults || []).filter((r) => requestKey(r) !== requestKey(req)),
});

// 이 기능 이전의 발송은 채우지 않는다. 그때 일부러 지운 등록에는 표시가 없어 되살아날 수 있다.
const RECOVER_FROM = Date.parse('2026-12-23T00:00:00+09:00');
const NEAR = 5 * 60_000; // 카드의 시각은 발송이 끝난 때라 큰 첨부를 올린 만큼 메일보다 늦다.
const SETTLE = 2 * 60_000; // 방금 보낸 메일은 발송한 화면이 등록한다.

/** 카드에는 보낸 기록이 있는데 추적·대기·취소 어디에도 없는 자문 메일의 등록 요청. */
export function missedConsults(book, sends, t) {
  const addresses = (list) => (list || []).map((a) => toAddr(a).address).sort().join();
  const same = (r, m, at) => subjectOf(m.subject) === subjectOf(r.subject) && Math.abs(at - r.at) <= NEAR
    && (!m.to || addresses(m.to) === addresses(r.to));
  const out = [];
  for (const r of sends || []) {
    if (!(r.at >= RECOVER_FROM && r.at <= t - SETTLE)) continue;
    if (book.items.some((it) => (it.consult && same(r, it, timeOf(it.sentAt))) || (it.followups || []).some((f) => same(r, f, timeOf(f.sentAt))))) continue;
    if ([...(book.pendingConsults || []), ...(book.droppedConsults || [])].some((p) => same(r, p, p.sentAt))) continue;
    const req = normalizeConsultRequest({ ...r, sentAt: r.at - NEAR, until: r.at + 60_000, userEmail: book.settings.userEmail });
    if (req) out.push(req);
  }
  return out;
}

/** 사람이 지우거나 취소한 자문은 카드의 발송 기록으로 되살리지 않는다. */
export const rememberDropped = (book, { subject, to, sentAt }) => ({ ...book,
  droppedConsults: [...(book.droppedConsults || []), { subject, to: to.map((a) => toAddr(a).address), sentAt }] });

export function matchesConsult(mail, req) {
  if (!mail?.id || mail.isDraft || (req.messageId && req.messageId !== mail.id)) return false;
  if (subjectOf(mail.subject) !== subjectOf(req.subject)) return false;
  const sent = timeOf(mail.sentAt || mail.receivedAt);
  // Graph 가 초 단위로 자르는 값과 PC 시계의 작은 차이까지 허용한다.
  if (!(sent >= req.sentAt - 5_000 && sent <= req.until)) return false;
  const to = new Set((mail.to || []).map((a) => toAddr(a).address));
  return to.size === req.to.length && req.to.every((a) => to.has(a));
}

/** 목록에는 제목·받는 사람이 없을 수 있다. 같은 세션에서 상세를 조회해 검증하고 다시 받지 않는다. */
async function lookup(api, req, items) {
  const heads = req.messageId ? [{ id: req.messageId }] :
    await api.listSent({ from: isoTime(req.sentAt - 5_000), to: isoTime(req.until), details: false });
  const used = new Set(items.filter((it) => it.consult && it.consult.requestedAt !== req.sentAt).map((it) => it.id));
  const ids = [...new Set(heads.filter((m) => !m.subject || subjectOf(m.subject) === subjectOf(req.subject))
    .map((m) => m.id).filter((id) => id && !used.has(id)))];
  const details = ids.length ? await api.fetchDetails(ids) : [];
  const matches = details.filter((m) => ids.includes(m.id) && matchesConsult(m, req));
  if (matches.length > 1) throw Object.assign(new Error('같은 제목과 수신자의 메일이 여러 건입니다. 메일 등록에서 보낸 메일을 선택하세요.'), { kind: 'ambiguous' });
  return matches[0];
}

export async function findConsultMail(api, req, items) {
  const mail = await lookup(api, req, items);
  if (!mail) throw Object.assign(new Error('Outlook 보낸 편지함에 반영되면 메일 탭 새로고침에서 등록합니다.'), { kind: 'pending' });
  return mail;
}

/** Outlook에서 직접 보냈으면 이미 추적 중인 메일까지 대조한다. 넓은 조회 조건 자체는 등록 대기로 남기지 않는다. */
export async function findCompletedConsult(api, query) {
  const mail = await lookup(api, query, []);
  if (mail) return mail;
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const retry = await lookup(api, query, []);
  if (!retry) throw Object.assign(new Error('보낸 편지함에 일치하는 자문 메일이 없습니다.'), { kind: 'notfound' });
  return retry;
}

/** 직접 등록이 먼저 끝난 경우에도 중복 항목을 만들지 않는다. 기존 회신·검토는 유지하며 회사별 키만 주소별로 나눈다. */
function asConsult(item, req, me) {
  if (item.consult) return item;
  const expect = expectOf({ to: item.to, me: [me, item.from.address], byAddress: true })
    .map((e) => item.expect.find((prev) => prev.key === e.key) || e);
  // 위원별로 따로 보낸 메일이면 묶음 표시(batch)도 옮긴다 — 목록이 카드 한 장으로 묶는다(panel.js batchCard).
  const consult = { requestedAt: req.sentAt, assignments: req.assignments, ...(req.batch ? { batch: req.batch } : {}) };
  const next = { ...item, expect, consult };
  const replies = item.replies.map((r) => {
    if (!r.key || expect.some((e) => e.key === r.key)) return r;
    const key = keyOf(r, next);
    return { ...r, key, counted: key !== null && r.counted };
  });
  return applyReplies({ ...next, replies }, []);
}

/** 수동 등록도 선택한 메일과 대기 건이 일대일로 일치하면 배정을 잇는다. */
export function bindConsults(book, ids, request) {
  const pending = (book.pendingConsults || []).filter((r) => r.userEmail === book.settings.userEmail);
  let next = book;
  for (const req of pending) {
    if (request && requestKey(req) !== requestKey(request)) continue;
    const found = next.items.filter((it) => ids.includes(it.id) && !it.consult && matchesConsult(it, req));
    if (found.length !== 1 || pending.filter((r) => matchesConsult(found[0], r)).length !== 1) continue;
    next = dropRequest(next, req);
    next.items = next.items.map((it) => it === found[0] ? asConsult(it, req, book.me) : it);
  }
  return next;
}
