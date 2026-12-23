// 공문에 적용할 기간과 건별 조건. 위원별 기한은 초안의 cases나 행위 기록에 따로 넣지 않는다.
import { assignedWorks } from './consult.js';
import { consultBaseMethod, hasWorkTerms, workTerms } from './consultfee.js';
import { consultMethods } from './gongmun.js';
import { isYmd } from './rnd.js';

// 공문에 참여하는 위원의 회신 기한과 카드의 공통 일정을 모두 포함한다.
// 원본 날짜를 유지해야 기한 삭제·재배정 때 범위가 줄고 위원별 메일에 다른 사람의 기한이 들어가지 않는다.
export function consultPeriodDraft({ draft, consult }, selected) {
  if (!consult?.edited) return draft;
  const participants = selected ?? (consult.experts || []).filter(e => String(e.name || '').trim()
    && (!consult.works?.length || assignedWorks(consult, e).length));
  const dates = participants.map(e => e.replyBy).filter(isYmd);
  if (!dates.length) return draft;
  dates.push(...[draft.from, draft.to].filter(isYmd));
  dates.sort();
  return { ...draft, from: dates[0], to: dates.at(-1) };
}

function lineTerms(lines) {
  if (lines.some(line => hasWorkTerms(line.work))) return lines.map(line => line.terms);
}

export function consultTerms(work, experts = work?.consult?.experts, sources = work?.files, costs) {
  const model = work?.consult;
  if (!model?.edited || !model.works?.some(hasWorkTerms)) return;
  if (costs) return lineTerms(experts === model.experts ? costs.lines
    : (experts || []).flatMap(e => costs.byExpert.get(e)?.lines || []));
  // 목록의 카드 제목에는 방식만 필요하므로 금액까지 다시 계산하지 않는다.
  const assigned = (experts || []).filter(e => String(e.name || '').trim())
    .flatMap(e => assignedWorks(model, e, sources));
  if (assigned.some(hasWorkTerms)) return assigned.map(w => workTerms(w, model, work.draft));
}

// 선택한 위원의 건에만 맞춘다. 함께 묶인 옛 카드의 방식도 그 카드의 기본값을 쓴다.
export function mergedTerms(parts, filesOf = w => w.files) {
  const terms = parts.map(p => p.lines ? lineTerms(p.lines) : consultTerms(p.work, p.experts, filesOf(p.work)));
  if (!terms.some(Boolean) && new Set(parts.map(p => consultBaseMethod(p.work.draft))).size <= 1) return;
  return parts.flatMap(({ work, rows }, i) => terms[i] || rows.map(() => ({ method: consultBaseMethod(work.draft) })));
}

export function consultMethod(work) {
  return consultMethods(work?.merge?.terms || consultTerms(work)).join(' · ') || consultBaseMethod(work?.draft);
}
