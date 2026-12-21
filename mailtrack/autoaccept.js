// 보낸메일 자동 인증. 회신 추적의 점수나 도메인 일치만으로 보낸 사람을 허용하지 않는다.
// 별도로 등록하지 않은 메일도 보낸 편지함에서 확인한다. 링크는 이 갱신에서만 쓰고 장부·활동 로그에는 넣지 않는다.
import { autoNotice, isNotice, noticeSubject } from './block.js';
import { classify } from './match.js';
import { DAY_MS, isoTime, normalizeSubject, timeOf, toAddr } from './model.js';

const address = (x) => toAddr(x).address;
const subjectKey = (s) => normalizeSubject(s, { replyOnly: true });

/** 회신 주소·제목·받은 계정·시각이 같은 한 통의 발송 기록과 모두 맞아야 한다. */
export function matchesSent(n, mail) {
  const key = subjectKey(n.subject);
  return !!mail?.id && !mail.isDraft && !!key
    && key === subjectKey(mail.subject) && timeOf(mail.sentAt) < timeOf(n.receivedAt)
    && n.from !== n.to && address(mail.from) === n.to && mail.to?.some((a) => address(a) === n.from)
    && classify({ from: n.from, subject: n.subject }) === 'reply';
}

/** 장부에서 제외하거나 닫은 메일, 이미 원문이 와 있는 회신은 자동으로 허용하지 않는다. */
export function canAccept(book, n) {
  if (!book.settings.autoAcceptSent || (book.me && book.me !== n.to) ||
      (book.settings.userEmail && book.settings.userEmail !== n.to)) return false;
  for (const it of book.items) {
    if (it.replies.some((r) => delivered(n, r))) return false;
    if (![it, ...(it.followups || []), ...(it.sentReplies || [])].some((s) => s.id === n.sentId)) continue;
    if (it.closed || it.expect.some((e) => e.fixedFrom === n.from ||
        (e.addresses.includes(n.from) && (e.state === 'excluded' || (e.manual && e.state === 'done'))))) return false;
  }
  return true;
}

function delivered(n, m) {
  return m?.via !== 'block' && !m?.isDraft && address(m?.from) === n.from &&
    timeOf(m.receivedAt) >= timeOf(n.receivedAt) && normalizeSubject(m.subject) === normalizeSubject(n.subject);
}

/** 새 인증 요청만 본다. 기존 회신 조회가 받아 둔 본문은 다시 받지 않는다. */
export async function planAutoAccept(api, book, raw, metas, now) {
  // 갱신 도중 도착한 알림은 회신 추적에는 이미 있어도 다음 자동 인증 구간에 속할 수 있다.
  const notices = raw.filter((m) => isNotice(m) && timeOf(m.receivedAt) > book.autoAcceptAfter &&
    timeOf(m.receivedAt) <= now && /\[\s*인증\s*요청\s*\]/.test(m.subject) && subjectKey(noticeSubject(m.subject)));
  if (!notices.length) return [];
  const bodies = new Map(metas);
  const missing = notices.filter((m) => !bodies.has(m.id)).map((m) => m.id);
  if (missing.length) for (const meta of await api.attachmentMeta(missing)) bodies.set(meta.id, meta);
  const pending = new Map();
  for (const m of notices) {
    const n = autoNotice(m, bodies.get(m.id)?.body, now);
    if (!n) continue;
    const token = new URL(n.url).searchParams.get('id').toLowerCase();
    // 같은 보안 서버 id 가 서로 다른 알림에 있으면 어느 쪽도 자동 처리하지 않는다.
    if (pending.has(token) || raw.some((r) => delivered(n, r)) || !canAccept(book, n)) pending.set(token, null);
    else pending.set(token, n);
  }
  const candidates = [...pending.values()].filter(Boolean);
  if (!candidates.length) return [];
  // 보낸 편지함의 실제 To 를 사용한다. 등록 뒤 바꾼 주소, 추가한 받을 곳, 참조 주소는 일치 근거가 아니다.
  const since = isoTime(now - book.settings.windowDays * DAY_MS);
  const { mails } = await api.fetchSent({ since });
  const plan = [];
  for (const n of candidates) {
    const sent = mails.findLast((s) => matchesSent(n, s));
    if (sent) plan.push({ ...n, sentId: sent.id });
  }
  return plan;
}
