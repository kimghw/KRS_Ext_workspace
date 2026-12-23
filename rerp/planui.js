// kr_ext_rerp `lib/render.js` 의 과제집행비율 표 부분(0.8.9, 3534659 — 처음 옮긴 것은 0.8.3 880a6bc)을 그대로 옮긴 것 — rateCell·pct·rateOf·아이콘·planBtn·planRow·planAutoRow·planForm·bgtNow·carryNote·staleLine·budgetTable(budgetTableBody) 과
// 그 표가 쓰는 projectLink(deepLink). render.js 의 다른 부분(패널 틀·카드미청구·참여율·급여)은 옮기지 않았다. 몸통은 원본과 같고 머리의 import 와 꼬리의 export, budgetTableBody 의 [workspace] 두 곳(톱니·YAML 복사를 받을 수 있는 화면에서만 그림 — rerp/README.md "옮기며 바꾼 것")만 다르다.
// `g.KRX_FMT`·`g.KRX_PLAN` 은 아래 shim `g` 로 그대로 읽는다. 출처·갱신 규칙은 rerp/README.md. 2026-10-19 원본 0.8.7(공유 (Plus) v2)의 예상 비용 아이콘 부분을 다시 옮김 — 원노트 가져오기(⬇ plan-import)·isProjectLead·ICON_IMPORT 는 원본이 걷어 내어 여기서도 지웠고, ⬆ plan-export 는 과제 폴더 주소 복사·↗ 는 예상비용.json(없으면 과제 폴더) 열기(plan.js pageOf).
// 2026-12-24 원본 3534659 의 표를 다시 옮김 — 예산 칸은 올해 예산이고 이월·이자는 밑에 작게(bgtNow·carryNote), 인건비·간접비 "남은 잔액 모두 사용" 자동 줄(planAutoRow — plan.js itemPlan·projectView), 제외 비목까지 보는 톱니(bgt-all), 비목별 YAML 복사(plan-yaml), 표 위의 이전 기록 한 줄(staleLine).
import FMT from './fmt.js';
import PLAN from './plan.js';
const g = { KRX_FMT: FMT, KRX_PLAN: PLAN };
const F = g.KRX_FMT;
const RND_MAIN = 'https://rnd.krs.co.kr/rderp_layoutMain.act';
/* R&D ERP 메인에 화면 열기 요청을 실어 보내는 깊은 링크 — rerp 의 content/rnd-hook.js 가 #krext= 를 읽어 그 화면을 연다. WORKSPACE 에는 그 훅이 없어 메인 화면만 열린다 */
function deepLink(req) { return RND_MAIN + '#krext=' + encodeURIComponent(JSON.stringify(req)); }
function projectLink(prjNo, tabId) {
  return deepLink({ open: 'rtask_0008_t00_01.act', title: '과제정보', menuId: 'menu_id_80', q: 'PRJ_NO=' + encodeURIComponent(prjNo || '') + '&TAB_ID=' + (tabId || '01') });
}

/* ---------- 과제집행비율 보기 (과제정보 › 자금현황 › 비목별 잔액 + 이 과제 카드 미청구액 + 승인 전 신청금액) ---------- */
const pct = (v) => (v == null || Number.isNaN(v)) ? '-' : `${(Math.trunc((Number(v) || 0) * 10) / 10).toFixed(1)}%`;
/* 집행비율 셀: 막대 + 숫자. 100% 이상이면 막대·숫자 빨강 */
function rateCell(rate, title) {
  if (rate == null || Number.isNaN(rate)) return `<span class="krext-rate krext-dim">-</span>`;
  const r = Number(rate) || 0;
  const cls = r >= 100 ? ' krext-bar-over' : '';   // 90% 주의색(주황) 없이 파랑, 100% 초과만 빨강
  return `<span class="krext-rate" title="${F.esc(title || '')}"><span class="krext-bar"><span class="krext-bar-fill${cls}" style="width:${Math.max(0, Math.min(100, r))}%"></span></span><span class="krext-rate-v${r >= 100 ? ' krext-red' : ''}">${pct(r)}</span></span>`;
}

/* 집행비율 계산 (rnd-api execRate 와 동일: 둘 다 양수일 때만, 소수 2자리 절사) */
const rateOf = (v, bgt) => (bgt > 0 && v > 0) ? Math.trunc(v / bgt * 10000) / 100 : 0;

/* ----- 예상 비용 (lib/plan.js 의 storage.local.plannedExpenses): 비목 행의 ＋ 버튼으로 세목·수량·단가를 적어 두면 잔액·집행비율에 반영한 예상값을 함께 표시.
 * 표에서는 기본으로 감춰져 있고(＋·항목 줄·예상 반영 행이 빠지고 과제 행의 예상 잔액만 남음) 머리글 "비목" 옆 눈 아이콘을 누른 동안만 보인다(state.planShown, 저장 안 함).
 * 항목은 바꿀 때마다 자동 저장되며 저장 아이콘은 지금 저장 + "저장됨" 표시 ----- */
const svgIcon = (d) => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON_EYE = svgIcon('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>');
const ICON_EYE_OFF = svgIcon('<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>');
const ICON_REPEAT = svgIcon('<polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>');
const ICON_SAVE = svgIcon('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>');
const ICON_EXPORT = svgIcon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>');   // 공유 (Plus): 공유 폴더 주소 복사 (비목 머리글, 저장 아이콘 옆)
const ICON_EXT = svgIcon('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>');
const ICON_COPY = svgIcon('<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>');   // 과제집행비율 비목 머리글 — 비목별 현재 사용·사용 예상·추가 집행 YAML 복사 (plan-yaml, 2026-12-02)
const ICON_GEAR = svgIcon('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>');   // 자주 사용 등록 고치기
const planBtn = (prjNo, key) => `<button type="button" class="krext-plus-btn" data-act="plan-open" data-prj="${F.esc(prjNo)}" data-key="${F.esc(key)}" title="예상 비용 추가 (세목 · 수량 · 단가)">＋</button>`;
/* 예상 비용 한 줄: 세목 · [−] 수량 [＋] × 단가 · −금액 · 예산 대비 비율. bgt 가 없으면(표에 없는 비목) 비율 생략.
 * 월간 구독(e.sub)은 수량이 "올해 남은 결제 횟수"로 자동 계산되므로 −/＋ 대신 "월간 N일" 표시 (툴팁에 남은 결제일 목록) */
function planRow(prjNo, key, e, bgt) {
  const P = g.KRX_PLAN;
  const sub = P.isSub(e), qty = P.qtyOf(e), amt = P.amtOf(e), unit = F.num(e.unit);
  const ref = `data-prj="${F.esc(prjNo)}" data-key="${F.esc(key)}" data-id="${F.esc(e.id)}"`;
  const acts = `<span class="krext-plan-acts"><button type="button" data-act="plan-edit" ${ref} title="수정">✎</button><button type="button" data-act="plan-del" ${ref} title="삭제">×</button></span>`;
  let tip, qtyBox;
  if (sub) {
    const r = P.subRemaining(e.sub.date);
    const list = r.dates.map((d) => `${F.pad2(d.getMonth() + 1)}-${F.pad2(d.getDate())}`).join(', ');
    tip = `월간 구독: ${e.name} · 매월 ${r.day}일 결제 (첫 결제일 ${e.sub.date}) · 올해 남은 결제 ${F.money(qty)}회${list ? ` (${list})` : ''} × 월 ${F.money(unit)}원 = ${F.money(amt)}원 · 날짜가 지나면 횟수가 자동으로 줄어듭니다`;
    qtyBox = `<span class="krext-tag krext-tag-sub" title="매월 ${r.day}일 결제 (${e.sub.date}부터)">월간 ${r.day}일</span> <span class="krext-plan-qty-v" title="올해 남은 결제 횟수 (오늘 포함, 날짜가 지나면 줄어듦)">${F.money(qty)}</span>`;
  } else {
    tip = `예상 비용: ${e.name} · 수량 ${F.money(qty)} × 단가 ${F.money(unit)} = ${F.money(amt)}원${e.ts ? ` · ${F.fmtClock(e.ts)} 입력` : ''} · R&D ERP 에는 없고 이 브라우저에만 저장된 값`;
    qtyBox = `<span class="krext-plan-qty"><button type="button" data-act="plan-qty" data-d="-1" ${ref} title="수량 −1">−</button><span class="krext-plan-qty-v" title="수량">${F.money(qty)}</span><button type="button" data-act="plan-qty" data-d="1" ${ref} title="수량 +1">＋</button></span>`;
  }
  return `<tr class="krext-bgt-plan${sub ? ' krext-bgt-sub' : ''}" title="${F.esc(tip)}"><td class="krext-bgt-nm"><span class="krext-plan-ind">↳</span> <span class="krext-plan-nm">${F.esc(e.name)}</span> ${qtyBox}<span class="krext-dim"> × ${F.money(unit)}</span>${acts}</td><td class="krext-num krext-dim">-</td><td class="krext-num">−${F.money(amt)}</td><td class="krext-num">${bgt > 0 && amt > 0 ? `<span class="krext-rate-plus krext-plan-rate">+${pct(amt / bgt * 100)}</span>` : '<span class="krext-dim">-</span>'}</td></tr>`;
}
/* 인건비·간접비 "남은 잔액 모두 사용" 자동 예상 줄 (lib/plan.js itemPlan — 저장하지 않고 그릴 때 계산, 설정 › 과제집행비율 비목 선택에서 끔) */
function planAutoRow(amt, x) {
  const tip = `남은 예산잔액 모두 사용: 예산잔액 ${F.money(x.bal)} 에서 적어 둔 예상 비용을 뺀 ${F.money(amt)}원을 쓸 것으로 봅니다 — 예상 잔액 0. 설정 › 과제집행비율 비목 선택의 "인건비·간접비는 예상 비용으로 남은 예산잔액을 모두 사용" 으로 켜고 끕니다`;
  return `<tr class="krext-bgt-plan krext-bgt-auto" title="${F.esc(tip)}"><td class="krext-bgt-nm"><span class="krext-plan-ind">↳</span> <span class="krext-plan-nm">남은 잔액 모두 사용</span> <span class="krext-tag krext-tag-sub">자동</span></td><td class="krext-num krext-dim">-</td><td class="krext-num">−${F.money(amt)}</td><td class="krext-num">${x.bgt > 0 ? `<span class="krext-rate-plus krext-plan-rate">+${pct(amt / x.bgt * 100)}</span>` : '<span class="krext-dim">-</span>'}</td></tr>`;
}
/* 예상 비용 입력 폼 (한 번에 하나만 열림: state.planEdit). 값은 state.planDraft 에 있어 다시 그려도 입력이 유지된다.
 * "월간" 토글을 켜면 수량 −/＋ 대신 결제일(date) 입력과 남은 횟수가 나온다 */
function planForm(state, names) {
  const pe = state.planEdit, d = state.planDraft || { name: '', qty: '1', unit: '', amt: '', sub: false, date: '' };
  const opts = (names || []).map((n) => `<option value="${F.esc(n)}">`).join('');
  const subQty = d.sub ? g.KRX_PLAN.subRemaining(d.date).qty : 0;
  const qtyBox = d.sub
    ? `<span class="krext-plan-lbl">결제일</span><input type="date" data-plan="date" value="${F.esc(d.date)}" title="첫 결제일. 매월 같은 날 결제로 보고 오늘부터 올해 12월까지 남은 횟수를 수량으로 셉니다"><span class="krext-plan-lbl" title="올해 남은 결제 횟수 (오늘 포함)">남은 <b data-plan-out="subqty">${F.money(subQty)}</b>회</span>`
    : `<span class="krext-plan-lbl">수량</span><span class="krext-plan-step"><button type="button" data-act="plan-step" data-d="-1" title="수량 −1">−</button><input type="text" inputmode="decimal" data-plan="qty" value="${F.esc(d.qty)}" title="수량 (기본 1, ↑/↓ 키로도 증감)"><button type="button" data-act="plan-step" data-d="1" title="수량 +1">＋</button></span>`;
  return `<tr class="krext-bgt-form"><td colspan="4"><div class="krext-plan-form">
    <span class="krext-plan-ind">↳</span>
    <input type="text" data-plan="name" list="krext-plan-names" placeholder="세목 (예: 회의비, 소프트웨어 활용비)" value="${F.esc(d.name)}" maxlength="60" autocomplete="off" title="세목 (청구서 세목 빠른 선택 목록과 이전에 적은 세목이 자동완성에 나옵니다)">
    <button type="button" class="krext-plan-subtn${d.sub ? ' krext-on' : ''}" data-act="plan-sub" title="월간 구독: 결제일을 고르면 오늘부터 올해 12월까지 남은 결제 횟수가 수량이 되고, 날짜가 지나면 자동으로 줄어듭니다 (단가 = 월 결제액)">${ICON_REPEAT}월간</button>
    ${qtyBox}
    <label>${d.sub ? '월 결제액' : '단가'} <input type="text" inputmode="numeric" data-plan="unit" value="${F.esc(d.unit)}" placeholder="0" title="${d.sub ? '월 결제액 (원). 남은 횟수 × 월 결제액 = 금액' : '단가 (원). 수량 × 단가 = 금액'}"></label>
    <label>금액 <input type="text" inputmode="numeric" data-plan="amt" value="${F.esc(d.amt)}" placeholder="0" title="예상 금액 (원). 직접 적으면 단가를 수량으로 나눠 맞춥니다"></label>
    <button type="button" class="krext-plan-btn krext-plan-save" data-act="plan-save">${pe && pe.id ? '저장' : '추가'}</button>
    <button type="button" class="krext-plan-btn" data-act="plan-cancel" title="취소 (Esc)">취소</button>
    ${state.planError ? `<span class="krext-err krext-plan-err">${F.esc(state.planError)}</span>` : ''}
  </div><datalist id="krext-plan-names">${opts}</datalist></td></tr>`;
}

/* 예산 칸은 올해 예산(R&D ERP 과제예산신청의 예산(D) = 예산액(A) − 이월 − 이자), 예산잔액·예상 잔액·집행비율은 이월·이자를 더한 예산액(A) 기준 그대로
 * (2026-12-04 사용자 "예산에 .. 올해 예산 이고, 예산잔액은 이월 포함으로 해줘, 예상 잔액도 이월금 포함이고"). ERP 는 이월금을 그 비목 예산에 합쳐 한 덩어리로 쓴다 — BGT_AMT = CARY_AMT + INTER_AMT + CALC_BGT_AMT 실측 */
const bgtNow = (x) => (F.num(x.bgt) || 0) - (F.num(x.cary) || 0) - (F.num(x.inter) || 0);
const carryNote = (cary, inter) => (cary || inter) ? `<span class="krext-bgt-cary" title="${F.esc(`전년도에서 넘어온 이월금${inter ? '·이자' : ''} — 예산잔액·집행비율은 이 금액을 더한 예산액(A)으로 계산 (R&D ERP 와 같음)`)}">${[cary ? `+이월 ${F.money(cary)}` : '', inter ? `+이자 ${F.money(inter)}` : ''].filter(Boolean).join(' ')}</span>` : '';
/* 과제집행비율 표 위 한 줄 — 이전 기록(마지막 조회 · 공유 폴더에서 받은 것) */
function staleLine(p, d) {
  if (p.budgetShared) return `<div class="krext-sub krext-stale-line" title="R&amp;D ERP 에 접속하지 못해 공유 폴더(과제 폴더의 연차 파일)에 있는 더 최근 기록을 보입니다">⚠ 이전 기록 — 공유 폴더 · ${F.esc(p.budgetShared.by || '동료')} ${F.esc(F.fmtClock(p.budgetShared.at))} 조회</div>`;
  if (d && d.staleSince) return `<div class="krext-sub krext-stale-line" title="R&amp;D ERP 에 접속하지 못해 마지막으로 조회한 기록을 보입니다">⚠ 이전 기록 — ${F.esc(F.fmtClock(d.staleSince))} 조회 (R&amp;D ERP 접속 안 됨)</div>`;
  return '';
}
function budgetTable(p, s, state) {
  return staleLine(p, state && state.data) + budgetTableBody(p, s, state);
}
function budgetTableBody(p, s, state) {
  if (p.budgetError) return `<div class="krext-sub krext-err">자금현황 조회 오류: ${F.esc(p.budgetError)}</div>`;
  const b = p.budget;
  if (!b) return `<div class="krext-sub krext-dim">자금현황 정보를 아직 불러오지 못했습니다. ↻ 새로고침 하세요.</div>`;
  const unbilled = b.unbilled || 0, req = b.reqAmt || 0, pending = b.pending || (unbilled + req);   // 미청구 카드 사용액 · 승인 전 신청금액 · 둘의 합
  if (!b.items.length && !pending) return `<div class="krext-sub krext-dim">비목별 예산 정보가 없습니다 (예산 미등록 또는 조회 권한 없음). <a href="${F.esc(projectLink(p.prjNo, '06'))}" target="_blank" rel="noopener">R&amp;D ERP 자금현황에서 확인 →</a></div>`;
  const multiRes = (b.resCount || 0) > 1;
  // 설정에서 제외한 비목(인건비/연구수당/간접비)은 계산은 물론 표에서도 뺀다. 머리글 "비목" 옆 톱니(bgt-all, state.bgtAll — 과제별, 저장 안 함)를 누른 동안은
  // 제외 비목도 흐리게 "합계 제외" 꼬리표를 달아 함께 보인다 — 합계·집행비율 계산은 그대로 (2026-12-01 사용자 "비목 우측에 설정 버튼 … 연구활동비, 인건비등 모든 항목을 볼 수 있게")
  const exclN = state.bgtAll ? b.items.filter((x) => x.excluded).length : 0;   // [workspace] 톱니(bgt-all)를 받는 화면만 state.bgtAll(Set)을 둔다 — 없으면 톱니를 그리지 않고, 남는 비목이 없을 때의 안내도 전처럼 보인다
  const all = !!(exclN && state.bgtAll && state.bgtAll.has(p.prjNo));
  const shown = all ? b.items.slice() : b.items.filter((x) => !x.excluded);
  if (!shown.length && !pending && !exclN) return `<div class="krext-sub krext-dim">설정에서 제외한 비목을 빼면 남는 비목이 없습니다. <a href="${F.esc(projectLink(p.prjNo, '06'))}" target="_blank" rel="noopener">R&amp;D ERP 자금현황에서 확인 →</a></div>`;
  // 예상 비용: 이 과제에 열린 입력 폼(pe), 과제 합계(pt), 감춤 여부. 세목 자동완성은 청구서 세목 빠른 선택 표시이름 + 이미 적어 둔 세목
  const P = g.KRX_PLAN, plans = (P && state.plans) || {};
  const pe = P && state.planEdit && state.planEdit.prjNo === p.prjNo ? state.planEdit : null;
  const pt = P ? P.projectView(plans, p, s) : { sum: 0, count: 0, auto: 0 };   // sum 에는 인건비·간접비 "잔액 모두 사용" 자동분(합계에 넣는 비목만, pt.auto)도 들어 있음
  // 항목이 있는 과제는 기본으로 감춤(눈 아이콘으로 펼친 과제만 보임). 감춤이면 ＋·항목 줄·예상 반영 행을 모두 빼고 과제 행의 예상 잔액만 남긴다
  const hidden = !!(P && pt.count && !(state.planShown && state.planShown.has(p.prjNo)));
  const savedMark = state.planSaved && state.planSaved.prjNo === p.prjNo ? `<span class="krext-plan-saved${state.planSaved.error ? ' krext-err' : ''}${state.planSaved.busy ? ' krext-busy' : ''}">${F.esc(state.planSaved.text || (state.planSaved.error ? '저장 실패' : '저장됨'))}</span>` : '';
  const saveTip = `예상 비용 ${F.money(pt.count)}건 저장${state.planSavedAt ? ` · 마지막 저장 ${F.fmtClock(state.planSavedAt)}` : ''} (입력·수정·삭제 때마다 자동 저장되어 브라우저를 다시 시작해도 남습니다. 눌러서 지금 저장)`;
  // 공유 (Plus, 0.8.7 — SharePoint 공유 폴더의 과제별 폴더, 예상 비용은 그 안의 예상비용.json 한 파일): 저장 아이콘 옆에 과제 폴더 주소 복사(⬆ plan-export: 백그라운드 shareFolderCopy(prjNo) — 동료가 설정의 공유 폴더 칸에 붙여 넣으면 같은 파일을 씀)·열기(↗ = 예상비용.json planUrl, 아직 없으면 과제 폴더 folderUrl) 아이콘.
  // 눈 아이콘으로 예상 비용을 펼친 과제(hidden 아님)에만, 그리고 Plus 가 켜져 있을 때만 보인다 — 꺼져 있으면 공유 관련 아이콘·동작이 아예 없다 (2026-09-27 사용자). 항목이 없는 과제는 늘 펼쳐진 상태라 보임.
  // 툴팁에 이 과제의 마지막 공유 결과(storage.local.planSyncState.pages[과제번호] — background.js shareSync). 실패면 빨간색. 공유 자체는 켜져 있으면 자동(패널 열 때·편집 4초 뒤·자동 갱신)
  const syncOn = !!(s && s.planSync && (!Array.isArray(s.sharePick) || s.sharePick.includes(String(p.prjNo)))), ps = syncOn ? (state.planSync || null) : null, pg = ps && ps.pages ? ps.pages[p.prjNo] : null;
  const page = syncOn && g.KRX_PLAN && g.KRX_PLAN.pageOf ? g.KRX_PLAN.pageOf(state, p.prjNo) : null, link = page ? page.webUrl : '';
  const syncStatus = !syncOn ? '' : (pg && pg.error ? `${F.fmtClock(pg.at || ps.at)} 공유 실패: ${pg.error}`
    : pg ? `마지막 공유 ${F.fmtClock(pg.at || ps.at)}${pg.remoteBy && pg.remoteAt ? ` · 파일 마지막 갱신 ${pg.remoteBy} ${F.fmtClock(pg.remoteAt)}` : ''}${pg.owner ? ` · ${pg.owner} 의 폴더` : ''}`
    : ps && ps.error ? `${F.fmtClock(ps.at)} 공유 실패: ${ps.error}` : '아직 공유 전');
  const pageTxt = pg && pg.planUrl ? `과제 폴더 "${pg.folder || pg.title || pg.prjNo || ''}" 의 예상비용.json` : pg && pg.folder ? `과제 폴더 "${pg.folder}" (예상비용.json 은 항목을 적으면 생김)` : '이 과제의 공유 폴더는 아직 없음';   // planUrl 은 파일에 항목이 있을 때만 들어온다(background.js shareDecoratePages) — title 은 늘 있어 그것으로 가르면 없는 파일도 "있다" 고 했다
  const exportTip = `과제 폴더 주소 복사: 이 과제의 공유 폴더를 여는 주소를 클립보드에 복사합니다 — 동료가 설정 › 공유 (Plus) 의 공유 폴더 칸에 붙여 넣으면 같은 폴더의 같은 파일(예상비용.json · <n>차년도.json)을 쓰게 됩니다 (참여연구원에게는 폴더를 만들 때 자동 공유되므로 보통은 붙일 일이 없습니다) · ${pageTxt} · ${syncStatus}`;
  const syncErr = syncOn && ((pg && pg.error) || (ps && ps.ok === false && !pg));
  const ref = `data-prj="${F.esc(p.prjNo)}"`;
  const eyeBtn = pt.count ? `<button type="button" class="krext-ico-btn${hidden ? ' krext-ico-off' : ''}" data-act="plan-hide" data-prj="${F.esc(p.prjNo)}" title="${hidden ? F.esc(`예상 비용 보이기 (${F.money(pt.count)}건 · ${F.money(pt.sum)}원 저장되어 있음. 기본은 감춤이며 이 화면에서만 펼쳐집니다)`) : '예상 비용 감추기 (＋ 버튼·항목 줄·예상 반영 행을 숨기고 과제 행의 예상 잔액만 남김)'}">${hidden ? ICON_EYE_OFF : ICON_EYE}</button>` : '';
  const oneBtns = (hidden || !syncOn) ? '' : `<button type="button" class="krext-ico-btn${syncErr ? ' krext-ico-err' : ''}" data-act="plan-export" ${ref} title="${F.esc(exportTip)}">${ICON_EXPORT}</button>`
    + (link ? `<a class="krext-ico-btn" href="${F.esc(link)}" target="_blank" rel="noopener" title="${F.esc(`${page.isFile ? '예상비용.json 열기' : '과제 폴더 열기'}: ${pageTxt} (SharePoint 에서 그대로 열립니다)`)}">${ICON_EXT}</a>` : '');
  const gearBtn = exclN ? `<button type="button" class="krext-ico-btn${all ? ' krext-on' : ''}" data-act="bgt-all" ${ref} aria-pressed="${all}" title="${F.esc(all ? `모든 비목 보기 끄기 — 설정에서 제외한 비목 ${exclN}개를 다시 감춥니다` : `모든 비목 보기 — 설정에서 제외한 비목(인건비·연구수당·간접비 등) ${exclN}개도 표에 보입니다(합계·집행비율에는 넣지 않음)`)}">${ICON_GEAR}</button>` : '';
  // 복사(plan-yaml, lib/plan.js yamlOf): 비목별 현재 사용 · 사용 예상 · 추가 집행 내역을 YAML 로 클립보드에 — 제외 비목도 모두 (2026-12-02)
  const canCopy = ((state.data && state.data.projects) || []).some((x) => x && String(x.prjNo) === String(p.prjNo));   // [workspace] plan.js 의 plan-yaml 은 state.data.projects 에서 과제를 찾는다 — 그것을 두지 않은 화면에서는 눌러도 되지 않으므로 그리지 않는다
  const copyBtn = P && canCopy ? `<button type="button" class="krext-ico-btn" data-act="plan-yaml" ${ref} title="비목별 YAML 복사 — 비목마다 예산(올해) · 이월 · 현재사용(승인액 + 승인전) · 예산잔액 · 추가집행예상(예상 비용) · 사용예상 · 예상잔액과 추가 집행 항목(세목·수량·단가·금액)을 YAML 로 클립보드에 넣습니다 (설정에서 제외한 비목도 합계제외: true 로 포함)">${ICON_COPY}</button>` : '';
  const icons = P && (copyBtn || pt.count || syncOn || savedMark) ? `<span class="krext-plan-ico">${copyBtn}${(pt.count || syncOn) ? `${eyeBtn}<button type="button" class="krext-ico-btn" data-act="plan-persist" ${ref} title="${F.esc(saveTip)}">${ICON_SAVE}</button>${oneBtns}` : ''}${savedMark}</span>` : '';
  const names = pe ? Array.from(new Set([].concat(
    (s.quickPicks || []).map((q) => String(q).split('=')[0].trim()),
    Object.values(plans).flatMap((byKey) => Object.values(byKey).flatMap((l) => l.map((e) => e.name)))).filter(Boolean))) : [];
  // 비목 밑의 예상 비용 행들 (수정 중인 항목은 폼으로 대체) + 새 항목 폼
  const planRows = (key, list, bgt) => list.map((e) => (pe && pe.key === key && pe.id === e.id) ? planForm(state, names) : planRow(p.prjNo, key, e, bgt)).join('')
    + (pe && pe.key === key && !pe.id ? planForm(state, names) : '');
  const seen = new Set();
  const rows = shown.map((x) => {
    const name = `${multiRes && x.res ? `<span class="krext-dim">${F.esc(x.res)}</span> ` : ''}${F.esc(x.exp || x.item || '-')}`;
    const tags = `${x.excluded ? ' <span class="krext-tag krext-tag-grey" title="설정 › 집행비율에서 제외한 비목 — 합계·집행비율에 넣지 않음">합계 제외</span>' : ''}${x.dir ? ' <span class="krext-tag krext-tag-grey" title="직접비 비목">직접비</span>' : ''}${x.psnl ? ' <span class="krext-tag krext-tag-grey" title="인건비 비목">인건비</span>' : ''}`;
    const tip = [x.item ? `예산항목 ${x.item}` : '', (x.cary || x.inter) ? `올해 예산 ${F.money(bgtNow(x))}` : '', x.cary ? `이월 ${F.money(x.cary)}` : '', x.inter ? `이자 ${F.money(x.inter)}` : '', `예산액(A) ${F.money(x.bgt)}${(x.cary || x.inter) ? ' (이월 포함)' : ''}`,
      `승인액(B) ${F.money(x.appr)}`, x.req ? `신청 ${F.money(x.req)}` : '', x.purch ? `구매요청 ${F.money(x.purch)}` : '', x.adj ? `예산조정 ${F.money(x.adj)}` : '', `예산잔액(A-B) ${F.money(x.bal)}`].filter(Boolean).join(' · ');
    const key = P ? P.itemKey(x) : ''; seen.add(key);
    const ip = P ? P.itemPlan(plans, p.prjNo, x, s) : null;
    const list = (P && !hidden) ? ip.list : [];
    const auto = (P && !hidden) ? ip.auto : 0;   // 인건비·간접비 "잔액 모두 사용" (설정 planAutoFull) — 적어 둔 항목을 빼고 남은 잔액
    const autoTag = ip && ip.isAuto && !hidden ? ' <span class="krext-tag krext-tag-sub" title="설정 › 과제집행비율 비목 선택 › 인건비·간접비는 예상 비용으로 남은 예산잔액을 모두 사용 — 예상 잔액이 늘 0 (적어 둔 항목이 잔액보다 크면 그만큼 음수)">잔액 모두 사용</span>' : '';
    let html = `<tr class="${x.excluded ? 'krext-bgt-excl' : ''}" title="${F.esc(tip)}"><td class="krext-bgt-nm">${name}${tags}${autoTag}${P && !hidden ? planBtn(p.prjNo, key) : ''}</td><td class="krext-num">${F.money(bgtNow(x))}${carryNote(x.cary, x.inter)}</td><td class="krext-num${x.bal < 0 ? ' krext-red' : ''}">${F.money(x.bal)}</td><td class="krext-num">${rateCell(x.rate, `승인액 ${F.money(x.appr)} / 예산액 ${F.money(x.bgt)}${(x.cary || x.inter) ? ' (이월 포함)' : ''}`)}</td></tr>`;
    if (list.length || auto) {   // 이 비목의 예상 비용을 뺀 잔액 / 더한 집행비율 — 항목 줄보다 먼저, 비목 행 바로 밑에 둔다 (총액은 합계의 예상 반영 행에 이미 있음. 2026-10-11 사용자)
      const psum = P.sumOf(list) + auto;
      const ptip = `예상 비용 ${F.money(list.length)}건${auto ? ` + 남은 잔액 모두 사용 ${F.money(auto)}` : ''} = ${F.money(psum)}원 반영: 잔액 ${F.money(x.bal)} − ${F.money(psum)} · 집행비율 (승인액 ${F.money(x.appr)} + 예상 ${F.money(psum)}) / 예산액 ${F.money(x.bgt)}`;
      html += `<tr class="krext-bgt-proj" title="${F.esc(ptip)}"><td class="krext-bgt-nm"><span class="krext-plan-ind">↳</span> 예상 반영 <span class="krext-dim">${list.length ? `${F.money(list.length)}건 · ` : ''}${F.money(psum)}원</span></td><td class="krext-num krext-dim">-</td><td class="krext-num${x.bal - psum < 0 ? ' krext-red' : ''}">${F.money(x.bal - psum)}</td><td class="krext-num">${rateCell(rateOf(x.appr + psum, x.bgt), `(승인액 + 예상) / 예산액`)}</td></tr>`;
    }
    if (P && !hidden) html += planRows(key, list, x.bgt);   // 항목 줄(수정 중이면 폼) + 새 항목 폼은 예상 반영 행 밑에
    if (auto) html += planAutoRow(auto, x);   // 자동 "남은 잔액 모두 사용" 줄은 항목 줄 맨 밑 (고치기·지우기 없음 — 설정에서 끔)
    return html;
  }).join('');
  // 표에 없는 비목(설정에서 제외했거나 자금현황에서 사라진 비목)에 적어 둔 예상 비용도 보이게 (합계의 예상 반영에는 포함)
  const orphans = (P && !hidden) ? Object.keys(plans[p.prjNo] || {}).filter((k) => !seen.has(k)).map((k) => {
    const list = P.listOf(plans, p.prjNo, k);
    return `<tr class="krext-bgt-orphan" title="현재 표에 없는 비목에 적어 둔 예상 비용 (설정에서 제외했거나 자금현황에서 사라진 비목). 합계의 예상 반영에는 포함됩니다"><td class="krext-bgt-nm">${F.esc(P.keyName(k))} <span class="krext-tag krext-tag-grey">표에 없는 비목</span></td><td class="krext-num krext-dim">-</td><td class="krext-num krext-dim">-</td><td class="krext-num krext-dim">-</td></tr>` + planRows(k, list, 0);
  }).join('') : '';
  // 미청구 · 승인전 행: 아직 승인액에 잡히지 않은 집행 = 이 과제 카드로 사용했지만 청구 전인 금액(공용 거래 제외) + 청구했지만 승인 전인 신청금액(자금현황 REQ_AMT).
  // 미청구액은 비목 배정 전이라 예산잔액 합계에서 여기서 차감하고, 신청금액은 ERP 예산잔액에 이미 빠져 있어 잔액 열에는 미청구액만 보인다. 집행비율에는 둘 다 더한다
  const ubTip = `승인 전 집행 ${F.money(pending)}원 = 미청구 ${F.money(unbilled)} + 승인전 ${F.money(req)}. 미청구: 이 과제 카드의 미청구 거래 ${F.money(b.unbilledCount || 0)}건 (같은 계좌를 쓰는 다른 과제와 공용인 거래 ${F.money(p.unbilledShared || 0)}건 제외) — 청구 전이라 비목이 정해지지 않아 예산잔액 합계에서 차감. 승인전: 청구(신청)했지만 결재가 끝나지 않은 금액 (자금현황 신청금액) — R&D ERP 예산잔액에는 이미 빠져 있어 잔액 열에는 미청구액만 표시. 집행비율에는 둘 다 더합니다.`;
  const ubName = `미청구 · 승인전 <span class="krext-tag" title="과제카드 미청구 사용액 (거래 건수)">과제카드 ${F.money(b.unbilledCount || 0)}건</span>${req > 0 ? ` <span class="krext-tag krext-tag-grey" title="청구(신청)했지만 승인 전인 금액 — 자금현황 신청금액. R&amp;D ERP 예산잔액(위 비목 행)에 이미 빠져 있어 이 행의 잔액 칸에서는 다시 빼지 않고, 집행비율에만 더합니다">승인전 ${F.money(req)}</span>` : ''}`;
  const ubRow = `<tr class="krext-bgt-unbilled" title="${F.esc(ubTip)}"><td class="krext-bgt-nm">${ubName}</td><td class="krext-num krext-dim">-</td><td class="krext-num${unbilled > 0 ? ' krext-red' : ''}" title="미청구액만 차감 (승인전 신청금액은 위 비목 잔액에 이미 반영)">${unbilled ? '−' + F.money(Math.abs(unbilled)) : '0'}</td><td class="krext-num">${pending > 0 ? `<span class="krext-rate-plus" title="(미청구 ${F.money(unbilled)} + 승인전 ${F.money(req)}) / 예산액 ${F.money(b.bgtAmt)}">+${pct(b.pendingRate)}</span>` : '<span class="krext-dim">-</span>'}</td></tr>`;
  const incl = b.items.filter((x) => !x.excluded), sumOf = (f) => incl.reduce((t, x) => t + f(x), 0);   // 합계는 제외 비목을 뺀 값(b.bgtAmt 와 같은 기준)
  const caryTot = sumOf((x) => F.num(x.cary) || 0), interTot = sumOf((x) => F.num(x.inter) || 0);
  let foot = `<tr class="krext-bgt-total"><td>합계 <span class="krext-dim">(미청구 · 승인전 반영)</span></td><td class="krext-num"${(caryTot || interTot) ? ` title="${F.esc(`올해 예산 ${F.money(b.bgtAmt - caryTot - interTot)} + 이월 ${F.money(caryTot)}${interTot ? ` + 이자 ${F.money(interTot)}` : ''} = 예산액 ${F.money(b.bgtAmt)}`)}"` : ''}>${F.money(b.bgtAmt - caryTot - interTot)}${carryNote(caryTot, interTot)}</td><td class="krext-num${b.balAfter < 0 ? ' krext-red' : ''}">${F.money(b.balAfter)}</td><td class="krext-num">${rateCell(b.rateAll, `(승인액 ${F.money(b.apprAmt)} + 미청구 ${F.money(unbilled)} + 승인전 ${F.money(req)}) / 예산액 ${F.money(b.bgtAmt)}`)}</td></tr>`;
  if ((pt.count || pt.auto) && !hidden) {   // 예상 비용까지 뺀 잔액 / 더한 집행비율 (합계에 넣는 인건비·간접비의 잔액 모두 사용 자동분 포함)
    const ftip = `(승인액 ${F.money(b.apprAmt)} + 미청구 ${F.money(unbilled)} + 승인전 ${F.money(req)} + 예상 ${F.money(pt.sum)}${pt.auto ? ` — 인건비·간접비 잔액 모두 사용 ${F.money(pt.auto)} 포함` : ''}) / 예산액 ${F.money(b.bgtAmt)}`;
    foot += `<tr class="krext-bgt-proj" title="${F.esc(ftip)}"><td>예상 반영 <span class="krext-dim">(예상 ${pt.count ? `${F.money(pt.count)}건${pt.auto ? ' + 잔액 모두 사용' : ''}` : '잔액 모두 사용'} · ${F.money(pt.sum)}원)</span></td><td class="krext-num krext-dim">-</td><td class="krext-num${b.balAfter - pt.sum < 0 ? ' krext-red' : ''}">${F.money(b.balAfter - pt.sum)}</td><td class="krext-num">${rateCell(rateOf(b.execAmt + pt.sum, b.bgtAmt), `(승인액 + 미청구 + 승인전 + 예상) / 예산액`)}</td></tr>`;
  }
  return `<table class="krext-cards krext-bgt"><thead><tr><th>비목${gearBtn}${icons}</th><th class="krext-num" title="올해 예산 (전년도 이월금·이자 뺌 — 이월이 있으면 밑에 +이월 로 작게)">예산</th><th class="krext-num" title="예산잔액(A-B) — 예산액(A)은 올해 예산 + 이월 + 이자">예산잔액</th><th class="krext-num" title="승인액(B) ÷ 예산액(A, 올해 예산 + 이월 + 이자)">집행비율</th></tr></thead><tbody>${rows}${orphans}${ubRow}</tbody><tfoot>${foot}</tfoot></table>`;
}

export { budgetTable, planBtn, planRow, planForm, rateCell, rateOf, pct, projectLink, ICON_EYE, ICON_EYE_OFF, ICON_SAVE, ICON_EXPORT, ICON_EXT };
