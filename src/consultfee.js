// 자문료 기준 — 자문위원의 등급별 시간당 금액과 서면 자문의 건당 금액. 다른 모듈을 import 하지 않는다(src/gongmun.js 와 src/consult.js 가 함께 쓴다).
//
// 2026-12-14 사용자 지정: "자문 위원별로 선택할 수 있게 해줘, 다만 서면은 건당 20이야" — 사내규정 10-11 「기타수당 관련 기준」의 **사외강사 강사료** 등급표를 붙여 넣고 한 말이다.
// 자문위원의 등급·금액은 규정에 따로 없어(11-30 「조선소/선사 자문위원회 운영 지침」은 "자문비는 회장 승인을 받아 지급" 까지만) 사외강사 등급표를 자문위원에게 쓴다.
//   대면·온라인 자문: 등급별 시간당 금액 × 건별 자문 시간 또는 그 건의 모든 위원에게 동일한 금액
//   서면 자문: 등급·시간·종전 입력 금액과 무관하게 한 사람당 건당 20만원
// 규정이 바뀌면 여기 금액과 기준 글을 고친다(표에 딱 맞는 항목이 없으면 가장 가까운 등급을 쓴다 — 규정 비고).

/** 자문위원 등급 — 높은 등급부터. rate 는 시간당 금액(원), who 는 그 등급의 기준(화면의 등급 기준 칸·메뉴의 풍선 말). */
export const GRADES = [
  { id: 'S', rate: 500000, who: '해당 분야 권위자 — 사회저명인사, AAA급으로 섭외할 수 없는 저명인사 등 특별 예우 대상' },
  { id: 'AAA', rate: 400000, who: '차관급 이상·공직유관단체 기관장, 4년제 대학 조교수(전문대 부교수) 이상, 경력·지명도가 높은 전문직, 전직 장관·국회의원' },
  { id: 'AA', rate: 300000, who: '4급 이상·공직유관단체 임원, 4년제 대학 전임강사(전문대 조교수) 이상, 개인 연구기관의 장, 전문 산업훈련 강사, 종업원 500명 이상 기업의 임원, 전문직 종사자' },
  { id: 'A', rate: 200000, who: '그 밖의 대학 교수요원·이에 준하는 강사, 박사과정 중·수료, 컨설팅사 등 용역업체 강사' },
];

/** 자문 방식 칸의 서면(레시피 consult/purpose.yaml method 의 선택지)과 그때의 건당 자문료(원). */
export const WRITTEN = '서면';
export const WRITTEN_FEE = 200000;

/** 등급 — 모르는 글이면 null(대소문자·빈칸 무시). */
export const gradeOf = (id) => GRADES.find((g) => g.id === String(id ?? '').trim().toUpperCase()) || null;

/** 카드의 자문 방식. 방식 칸이 없던 초안은 장소에 적힌 '서면'을 따른다. */
export function consultBaseMethod(draft) {
  return String(draft?.method ?? '').trim() || (String(draft?.place ?? '').trim() === WRITTEN ? WRITTEN : '');
}
export const isWritten = draft => consultBaseMethod(draft) === WRITTEN;

/** 자문 시간 — 양수가 아니면(비워 둠) 1시간. */
export const hoursOf = (v) => (Number.isFinite(v) && v > 0 ? v : 1);

/** 등급의 자문료(원) — 시간당 금액 × 자문 시간. 등급이 없으면 null(건당 자문료를 따른다). */
export function gradeFee(id, hours = 1) {
  const g = gradeOf(id);
  return g ? Math.round(g.rate * hoursOf(hours)) : null;
}

const methodOf = (value) => [WRITTEN, '대면', '온라인'].includes(value) ? value : '';
const amount = (v) => Number.isFinite(v) && v >= 0 ? v : null;

/** 카드와 건에서 받는 자문 시간. 비우면 상위 기본값을 따른다. */
export function inputHours(value) {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').trim().replace(/시간$/, ''));
  return Number.isFinite(n) && n > 0 ? Math.min(n, 99) : null;
}

/** 건에서 직접 정한 항목만 저장한다. 카드의 방식·시간을 바꾸면 비운 항목은 새 기본값을 따른다. */
export function workOptions(work) {
  const method = methodOf(work?.method), hours = inputHours(work?.hours), feeMode = work?.feeMode;
  return {
    ...(method ? { method } : {}),
    ...(hours ? { hours } : {}),
    ...(feeMode === 'grade' || feeMode === 'flat' ? { feeMode } : {}),
  };
}

export const hasWorkTerms = (work) => Object.keys(workOptions(work)).length > 0;

/** 이번 건의 지급 기준. 서면으로 전환해도 대면·온라인에서 입력한 값은 건에 그대로 남긴다. */
export function workTerms(work, model, draft) {
  const options = workOptions(work);
  const method = options.method || methodOf(consultBaseMethod(draft));
  const hours = options.hours ?? hoursOf(model?.hours);
  if (method === WRITTEN) return { method, hours, feeMode: 'flat', fee: WRITTEN_FEE };
  const flat = amount(work?.fee);
  // 지급 기준을 따로 저장하지 않던 카드에서는 건에 적힌 비용이 모든 위원의 동일 금액이었다.
  const feeMode = options.feeMode ?? (flat == null ? 'grade' : 'flat');
  const fee = (feeMode === 'flat' ? flat : null) ?? amount(draft?.unit) ?? WRITTEN_FEE;
  return { method, hours, feeMode, fee };
}

/** 위원 한 사람이 맡은 한 건의 금액. 동일 금액과 등급 미지정 시의 기본 단가는 건당 금액이다. */
export function workFee(work, expert, model, draft) {
  return feeForTerms(workTerms(work, model, draft), expert);
}

export function feeForTerms({ feeMode, hours, fee }, expert) {
  return feeMode === 'grade' ? gradeFee(expert?.grade, hours) ?? fee : fee;
}

/** 배정된 행만 합산한다. 미지급(0원)과 미배정·금액 미상(null)을 구별한다. */
export function feeSummary(lines) {
  const known = lines.length > 0 && lines.every(line => Number.isFinite(line.fee));
  return {
    lines,
    total: known ? lines.reduce((sum, line) => sum + line.fee, 0) : null,
    unit: known && lines.every(line => line.fee === lines[0].fee) ? lines[0].fee : null,
  };
}
