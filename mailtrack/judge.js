// 회신의 수락·거부를 저절로 정한다 — 2026-12-18 사용자 지정: "확인 필요는 수신하면 열어서 사용자의 필요 요구사항을 만족했는지 확인 하고 LLM이 결정하도록 해줘".
//
// 새로 이어진 회신(확인 필요)을 사람이 누르기 전에 열어 본다. 자동 회신·배달 실패는 이 PC 의 규칙으로 거부하고(by 'rule'), 받을 곳을 아는 사람의 회신·후보는
// Claude CLI(input.yaml mailReply)에 그 곳에 바란 것(자문이면 위원의 받을 서류, 일반 메일이면 받을 것, 둘 다 없으면 보낸 메일의 요청)과 회신(제목·본문 — 인용을 떼고
// 주소·긴 숫자를 가린 앞부분 — ·첨부 이름)을 보내 수락·거부를 받는다. 답은 판정 코드와 담은 것의 번호뿐이고, 화면·장부에 남는 까닭은 이 파일의 글(JUDGE_REASONS)이다
// (모델의 글은 넣지 않는다). 정한 것은 match.js judgeReply 가 적는다 — 사람이 정한 회신(manual)은 덮지 않고, 사람은 수락·거부로 뒤집을 수 있다.
// Claude 가 답하지 못하면(CLI 없음·오류·한도) 확인 필요로 남기고 그 까닭을 적는다. 설정 requireAccept 가 켜져 있으면 제안으로만 적는다(sync.judge).
//
// Claude CLI 는 한 번에 한 메일만 — 자문 서류 확인·받을 것 확인과 같은 차례(lock)를 쓰고, 패널이 그릴 때 이것을 먼저 불러 서류 확인보다 앞선다
// (거부한 회신의 첨부는 서류 확인에서 빠지므로 판정을 먼저 해야 같은 서류를 두 번 읽지 않는다).
// chrome·네트워크를 모른다 — Claude(ask)·장부(sync)·시각은 받는다.
import { consultLabels } from './consult.js';
import { attachName, ownText, redact } from './asks.js';
import { hasAsks } from './model.js';

/** 판정 규칙의 판 — 올리면 이전 판정(제안 포함)을 다시 하지 않고 두되, 아직 정하지 않은 회신은 새 규칙으로 본다. */
export const JUDGE_RULES = 1;
/** 묻는 글의 한도 — 회신 본문 앞 4000자, 바란 것이 없을 때 보낸 본문 앞 3000자, 첨부 이름 20개(입력 한도 2만 자 안 — src/tasktune.js mailReply). */
const BODY_MAX = 4000;
const SENT_MAX = 3000;
const NAMES_MAX = 20;

/**
 * 까닭 코드 → 판정과 보일 글. Claude 는 코드만 고른다(ndr 은 이 PC 의 규칙만 쓴다). 화면은 "Claude 판정 — 수락: 바란 것 가운데 일부를 담은 회신(이력서·…)" 처럼 그린다.
 */
export const JUDGE_REASONS = Object.freeze({
  asked: { decision: 'accepted', text: '바란 것을 담은 회신' },
  partial: { decision: 'accepted', text: '바란 것 가운데 일부를 담은 회신' },
  answer: { decision: 'accepted', text: '요청에 답한 회신' },
  auto: { decision: 'rejected', text: '자동 응답·부재 안내' },
  unrelated: { decision: 'rejected', text: '이 메일과 관계없는 메일' },
  empty: { decision: 'rejected', text: '바란 것이 없는 회신(인사·일정 안내 등)' },
  ndr: { decision: 'rejected', text: '배달 실패 통지' },
  unclear: { decision: '', text: '판단하기 어려운 회신' },
});
const DECISIONS = { accept: 'accepted', reject: 'rejected', unsure: '' };
/** Claude 가 답하지 못했을 때 적는 글(이 PC 가 정한 것 — 오류 원문은 남기지 않는다). */
export const JUDGE_FAILED = 'Claude CLI 가 답하지 못했습니다 — 연결·로그인·사용 한도를 확인하세요';
export const JUDGE_UNREAD = 'Claude 의 답을 읽지 못했습니다';

const lower = (s) => String(s || '').trim().toLowerCase();
const oneLine = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const reviewOf = (r) => (['pending', 'accepted', 'rejected'].includes(r?.review) ? r.review : 'pending');

/**
 * 회신이 온 곳에 바란 것 — 자문은 그 위원의 받을 서류(consult.js consultLabels — 서류 확인과 같은 이름), 받을 것을 정한 일반 메일은 받을 것, 둘 다 없으면 빈 목록
 * (그때는 보낸 메일의 요청으로 본다 — judgeInput).
 * @returns {{kind:'file'|'content', label:string, check?:string}[]}
 */
export function wantedOf(item, reply) {
  if (item?.consult) {
    const e = (item.expect || []).find((x) => x.key === reply?.key);
    const address = lower(e?.addresses?.[0] || reply?.from?.address);
    const entry = (item.consult.assignments || []).find((a) => lower(a.address) === address);
    return entry ? consultLabels(entry.topics).map((label) => ({ kind: 'file', label })) : [];
  }
  if (hasAsks(item)) return item.asks.list.map((a) => ({ kind: a.kind, label: a.label, ...(a.check ? { check: a.check } : {}) }));
  return [];
}

/**
 * Claude 에 보낼 글(input.yaml mailReply) — 바란 것(wanted)·요청(request — 바란 것이 없을 때만 보낸 본문)·회신(reply)·그 곳에서 먼저 수락한 회신 수(earlier — 나눠 보내는 것을 알게).
 * body 는 그 회신의 본문 글자, sent 는 보낸 메일의 본문 글자(둘 다 HTML 을 뗀 것).
 */
export function judgeInput(item, reply, { body = '', sent = '' } = {}) {
  const wanted = wantedOf(item, reply);
  const atts = (reply?.attachments || []).filter((a) => !a?.isInline).map((a) => attachName(a?.name)).filter(Boolean);
  const earlier = (item?.replies || []).filter((r) => r !== reply && r.id !== reply?.id && r.key && r.key === reply?.key && r.via !== 'block' && reviewOf(r) === 'accepted').length;
  return JSON.stringify({
    wanted: wanted.map((w, i) => ({ slot: i + 1, kind: w.kind, label: redact(w.label).slice(0, 160), ...(w.check ? { check: redact(w.check).slice(0, 200) } : {}) })),
    request: { subject: redact(oneLine(item?.subject, 200)), ...(wanted.length ? {} : { body: redact(ownText(sent).slice(0, SENT_MAX)) }) },
    reply: {
      subject: redact(oneLine(reply?.subject, 200)),
      body: redact(ownText(body).slice(0, BODY_MAX)),
      attachments: atts.slice(0, NAMES_MAX),
      ...(atts.length > NAMES_MAX ? { more: atts.length - NAMES_MAX } : {}),
      // 원 메일의 답장이 아니라 제목이 다른 메일(후보 — 서류를 따로 보낸 메일일 수 있다).
      separate: reply?.kind === 'candidate',
    },
    earlier,
  });
}

/**
 * Claude 의 답 → 판정. decision(accept·reject·unsure)과 reason 이 맞아야 하고(수락의 까닭은 asked·partial·answer …), covers 는 wanted 의 번호들.
 * 맞지 않으면 던진다(JUDGE_UNREAD — 확인 필요로 남긴다). unsure 는 decision '' (확인 필요 — 까닭 '판단하기 어려운 회신').
 */
export function readVerdict(answer, wanted = []) {
  const bad = () => Object.assign(new Error(JUDGE_UNREAD), { judge: true });
  const d = answer?.decision;
  const reason = answer?.reason;
  if (!Object.hasOwn(DECISIONS, d) || !Object.hasOwn(JUDGE_REASONS, reason) || reason === 'ndr' || JUDGE_REASONS[reason].decision !== DECISIONS[d]) throw bad();
  const raw = answer.covers == null ? [] : answer.covers;
  if (!Array.isArray(raw)) throw bad();
  const slots = raw.map((c) => (c && typeof c === 'object' ? c.slot : c));
  if (slots.some((s) => !Number.isInteger(s) || s < 1 || s > wanted.length)) throw bad();
  const covers = [...new Set(slots)].sort((a, b) => a - b).map((s) => wanted[s - 1].label);
  return { decision: DECISIONS[d], reason, covers, by: 'claude', rules: JUDGE_RULES, error: '' };
}

/** 이 PC 의 규칙으로 정하는 회신 — 자동 회신·배달 실패는 거부. 없으면 null(Claude 에 묻는다). */
export function ruleVerdict(reply) {
  if (reply?.kind === 'auto') return { decision: 'rejected', reason: 'auto', covers: [], by: 'rule', rules: JUDGE_RULES, error: '' };
  if (reply?.kind === 'ndr') return { decision: 'rejected', reason: 'ndr', covers: [], by: 'rule', rules: JUDGE_RULES, error: '' };
  return null;
}

/**
 * 저절로 정할 회신인가 — 닫지 않은 메일의 확인 필요 회신 가운데 사람이 손대지 않았고 메일 보안 알림이 아니며, 아직 판정(제안 포함)이 없거나 옛 규칙의 판정만 있는 것.
 * 받을 곳을 모르는 사람의 회신(대상 아님)은 사람이 연결해야 해서 빼고, 자동 회신·배달 실패는 받을 곳이 없어도 규칙으로 정한다. force 면 판정이 있어도(다시 판정).
 */
export function judgeable(item, reply, { force = false } = {}) {
  const r = reply;
  if (!item || item.closed || !r || r.via === 'block' || r.manual || reviewOf(r) !== 'pending') return false;
  if (!force && r.judge?.decision && r.judge.rules === JUDGE_RULES) return false;
  if (r.kind === 'auto' || r.kind === 'ndr') return true;
  return !!r.key;
}

/**
 * 회신 카드에 보일 판정 한 줄 — 없으면 null. who 는 'Claude 판정'·'자동 판정'(이 PC 의 규칙), text 는 "… — 수락: 까닭(담은 것)", state 는
 * 'applied'(확인 상태에 반영) · 'suggested'(requireAccept — 제안만) · 'failed'(정하지 못함 — 확인 필요).
 */
export function judgeLine(reply) {
  const j = reply?.judge;
  if (!j) return null;
  const who = j.by === 'rule' ? '자동 판정' : 'Claude 판정';
  const why = JUDGE_REASONS[j.reason]?.text || '';
  if (!j.decision) return { who, state: 'failed', text: `${who} — 정하지 못함: ${j.error || why || '까닭을 알 수 없습니다'}` };
  const covers = j.covers?.length ? `(${j.covers.join('·')})` : '';
  return { who, state: j.applied ? 'applied' : 'suggested', text: `${who} — ${j.decision === 'accepted' ? '수락' : '거부'}: ${why}${covers}` };
}

/**
 * 판정을 돌리는 차례 — 패널이 그릴 때마다 auto() 를 부른다(겹쳐 불러도 다음 차례에 한 번). ask 가 없으면(Claude CLI 를 꽂지 않았으면) 아무것도 하지 않는다 —
 * 그때는 지금처럼 사람이 수락·거부한다. 한 회신은 한 화면 세션에 한 번만 저절로 묻는다(실패해도 — 다시는 회신 카드의 'Claude로 판정').
 * @param {{ sync: { judge: Function, bodies: Function }, items: () => object[], ask?: Function, lock?: { active: string }, changed?: () => void,
 *   log?: Function, htmlToText?: (html:string) => string }} deps
 */
export function createJudge({ sync, items, ask = null, lock = { active: '' }, changed = () => {}, log = () => {}, htmlToText = (s) => s }) {
  let queued = false;
  const tried = new Set();
  const running = new Set();
  const k = (id, r) => `${id}\u0001${r.id}`;
  const usable = () => typeof ask === 'function';
  const due = (it, r) => usable() && judgeable(it, r) && !tried.has(k(it.id, r));
  const bodyOf = (bodies, id) => {
    const b = (Array.isArray(bodies) ? bodies : []).find((x) => x.messageId === id);
    if (!b) return '';
    const content = String(b.content ?? '');
    return /html/i.test(String(b.contentType || '')) ? htmlToText(content) : content;
  };

  /** 메일 id 의 회신들(only — 없으면 정할 것 모두)을 정한다. force 는 사람이 누른 다시 판정. */
  async function run(id, only = null, force = false) {
    const item = items().find((it) => it.id === id);
    if (!item || lock.active || !usable()) return;
    const list = (item.replies || []).filter((r) => (!only || only.includes(r.id)) && (force ? judgeable(item, r, { force: true }) : due(item, r)));
    if (!list.length) return;
    lock.active = id;
    for (const r of list) running.add(k(id, r));
    changed();
    const counts = { accepted: 0, rejected: 0, undecided: 0 };
    let bodies = null;
    try {
      for (const r of list) {
        tried.add(k(id, r));
        let verdict = ruleVerdict(r);
        if (!verdict) {
          const latest = items().find((it) => it.id === id) || item;
          const now0 = (latest.replies || []).find((x) => x.id === r.id) || r;
          try {
            if (bodies === null) bodies = await Promise.resolve(sync.bodies(id)).catch(() => []);
            const input = judgeInput(latest, now0, { body: bodyOf(bodies, r.id), sent: bodyOf(bodies, id) });
            verdict = readVerdict(await ask(input), wantedOf(latest, now0));
          } catch (e) {
            verdict = { decision: '', reason: '', covers: [], by: 'claude', rules: JUDGE_RULES, error: e?.judge ? JUDGE_UNREAD : JUDGE_FAILED };
          }
        }
        try {
          await sync.judge(id, r.id, verdict);
          counts[verdict.decision || 'undecided']++;
        } catch {
          counts.undecided++;
        } finally {
          running.delete(k(id, r));
          changed();
        }
      }
    } finally {
      if (lock.active === id) lock.active = '';
      for (const r of list) running.delete(k(id, r));
      log('mail', counts.undecided === 0, force ? '회신 다시 판정' : '회신 저절로 판정', counts);
      changed();
      schedule();
    }
  }

  function schedule() {
    if (!usable() || queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (lock.active) return;
      for (const it of items()) {
        if (!it || it.closed) continue;
        const list = (it.replies || []).filter((r) => due(it, r));
        if (list.length) {
          run(it.id, list.map((r) => r.id));
          return;
        }
      }
    }, 0);
  }

  return {
    run, auto: schedule, can: usable,
    /** 이 회신을 지금 정하고 있거나 곧 정할 것인가 — 받을 곳 상태를 '확인 필요' 대신 '검사 중' 으로 보인다. */
    judging: (it, r) => !!it && !!r && (running.has(k(it.id, r)) || due(it, r)),
    /** 이 메일의 회신을 정하는 중인가 — 그동안은 완료(파일 지우기)를 받지 않는다. */
    busy: (id) => [...running].some((x) => x.startsWith(`${id}\u0001`)),
  };
}
