// 현황 탭의 일일 업무 카드 — e-Class 「일일업무통계 대시보드」의 내 것(2026-10-27 사용자 지정: "현황에 eclass 에서 내일일 업무 보고 대쉬보드를 갖어와서 보는 기능 추가해줘").
// 받는 것은 src/dwr.js, 비율과 목표를 셈하는 것은 src/workshare.js 다. 여기는 카드를 그리고(기간 단추 · 업무 비율) 누름을 받는다. 사이트에는 아무것도 쓰지 않는다.
//
// 업무 비율(2026-10-27 사용자 지정: "연구개발 참여율을 월간으로 계산했을 때 해야 되는 업무 시간을 업무별 업무량이랑 같이 보이게 해줘 시간 비율로") — 업무마다 세 칸
// 참여율 · 실제 · 목표(2026-10-28 사용자 지정: "과제 참여율로 몇%가 되어야 하는지를.. 과제가 아니면 이건 없겠지.. 그리고 2번째 줄은 실제 전체에서 올해 몇퍼센트인지..
// 그리고3번째는 내가 입력할 수 있는 목표 업무 %를 입력하게 해줘"). 참여율은 rERP 의 내 과제 참여율 — 올해는 열두 달 평균(과제 줄만 — 막대의 회색 금; 2026-10-28 사용자 지정:
// "4월 과제라도 12개월로 나눠야 하잖아"), 실제는 기간에 적은 시간 가운데 비율(막대), 목표는 내가 넣는 %(막대의 노란 금 — 더한 업무는 그 업무의 %, 나머지 줄은 SHARE_KEY 의 goals).
// 참여율은 R&D 탭 장부(rndBook)의 rERP 참여인력에서 내 이름(설정의 myName)으로 찾는다. R&D 탭에서 열지 않아 참여인력을 받은 적이 없는 과제는 받을 때 그 탭이 받아 온다(fillStaff —
// "rerp 에 보면 참여율 정보가 있잖아 그게 반영이 안된듯 한데").
// 목록에 늘 있는 더하기 줄로 업무(이름 · 목표 %)를 더하고(SHARE_KEY — "나 같은 경우 AIP 업무를 추가할거야. 이건 내가 설정할게" · "그리고 추가할 수 있도록 해줘"),
// 그 줄의 목표 칸을 고치거나 × 로 뺀다. 다시 그려도 더하기 줄에 쓰던 글과 커서는 그대로 둔다.
// 네 칸(총 업무시간·시간외근무·잔여 휴가·이번 주)·진행현황·활동성·최근 업무는 뺐다("최근 업무, 활동성 이런건 필요 없음. 업무시간 이런것도 필요 없음").
//
// 현황 탭을 열 때 받고(10분 안이면 받아 둔 것을 그린다 — DWR_TTL_MS), 현황의 ↻ 가 다시 받는다. 장부·내 이름은 열 때마다 저장소에서 다시 읽는다(R&D 탭에서 바뀌었을 수 있다).
// 사용자 ID 는 처음 한 번 e-Class 홈 머리글에서 알아내 저장소에 둔다(USER_KEY). 고른 기간과 카드를 접었는지는 저장소에 둔다(RANGE_KEY·OPEN_KEY). 머리의 두 아이콘은 일일 업무 작성 화면과 대시보드 원본을 새 탭으로 연다.
//
// 일일 업무 짜기(2026-10-29 사용자 지정: "여기 목표에 맞도록 일일 업무보고를 신청할 수 있도록 해줘. 꼭 딱 맞출 필요는 없고 목표 총 합을 100%로 변경해서 목표와 실제 값이
// 비슷하게 달성할 수 있도록 해줘. 다만, 근태 내역을 보고 출장/외근의 경우 과제에 맞도록 없거나 모모하면 나두고") — 업무 비율 아래에 오늘에서 석 달 앞까지(PLAN_BACK_MONTHS —
// 2026-12-04 사용자 지정: "업무를 할당하지 못하면 날짜기관 상관없이 3개월까지는 그냥 볼 수 있게" — 마지막으로 적은 날 다음날부터 60일까지이던 것을 바꿈) 아직 적지 않은
// 근무일을 HR 근태현황에서 읽어(workPlan — src/hr.js hrWorkPlan, 하루 한 번 DAYS_KEY 에 담는다) 날마다 업무를 짠다(src/dwrplan.js). 목표를 100% 로 늘인 값과
// 지금·쓴 뒤의 실제를 견주는 작은 표, 날마다 한 줄(날짜 · 업무 고르기(두기) · 시간 · 상태 / 업무내용)이 선다. 사람이 고르거나 고친 날은 그대로 두고(edits) 나머지를 다시 짠다.
// 일부만 외근인 날은 외근 줄과 업무 줄 두 줄이다(2026-12-04 사용자 지정: "외근의 경우 외근 따로, 업무 따로" — src/dwrplan.js entriesOf). 줄마다 id(날짜 · '날짜~out' · '날짜~work')로
// 고르고 고친다. 그 날의 줄들은 기록 하나로 한 번에 쓴다(more) — 외근 줄의 업무를 저절로 맞추지 못했으면(사람이 두기로 정하지 않았으면) 그 날은 쓰지 않고 남긴다.
// 머리의 아이콘으로 짠 날을 e-Class 에 저장(작성중)하거나 제출한다(두 번 누름) — 날마다 dwr.write 기록 하나(actions/spec/dwr/write.yaml)를 디스패처로 돌리고, 작성 화면은
// 뒤 탭 하나(src/dwrwrite.js createDwrWriter)로 차례로 쓴 뒤 닫는다. 저장·제출한 날은 DONE_KEY 에 적어 둔다 — 저장만 한 날은 그 내용 그대로 다시 서고 제출할 수 있다.
// 다 쓰면 대시보드를 다시 받는다. workPlan·actions 를 주지 않으면(검사) 이 칸은 서지 않는다.
// e-Class 업무(2026-10-30 사용자 지정: "업무목록이랑 저기 나와있는 리스트랑 매칭을 해야 하는데 ... 저기서 일일업무리스트를 어떤걸 매칭할 건지 선택할 수 있게 해줘") — 짜기 칸의
// 목표 표 아래에 업무 줄(과제·더한 업무)마다 e-Class 업무 목록(작성 화면의 업무 목록 — workList, src/dwrwrite.js fetchWorkList, 패널을 연 동안 한 번)에서 고르는 칸이 선다.
// 처음엔 저절로 맞춘 것(그 업무로 적은 업무명·과제명)이 골라져 있고, 고르면 SHARE_KEY 의 links 에 번호·업무명을 둔다 — 짜기는 그 업무 줄에 쓰고, 그 업무명으로 적은 일일 업무는
// 그 줄에 든다. 맞는 업무가 없는 줄은 붉게 서고 짜지 않는다. (더한 업무의 e-Class 업무명을 글로 적던 고리 아이콘 — 2026-10-29 — 은 이것으로 바뀌었다.)
// 탭 셋(2026-10-30 사용자 지정: "여건 모니털이 계획이랑 탭으로 넣어주고. 업무할당도 탭으로 넣어줘") — 모니터링(#dwrWatch — 기간 · 업무 비율), 계획(#dwrPlan — 짜기),
// 업무할당(#dwrAssign — e-Class 업무 고르기). 계획·업무할당은 짜기가 설 때만 보이고(업무할당은 workList 가 있을 때만), 고른 탭은 TAB_KEY 에. 업무할당 탭의 수는 맞는 업무가 없는 줄이다.
// 더하기 줄과 더한 업무의 × 는 업무할당 탭에 있다("업무할당 추가하고 배제하는게 사라졌어" — 그 탭이 없으면 업무 비율 목록에). 목표 % 고치기는 모니터링에.
// 매일 자동 저장(2026-10-30 사용자 지정: "매일 5시 이후에 자동으로 실행할건지 옵션 넣어줘") — 계획 머리의 수동 · 매일(AUTO_KEY). 매일이면 오후 5시(AUTO_HOUR) 이후 패널이
// 열려 있는 동안(5분마다 · 현황을 받은 뒤) 그날 하루를 저장(작성중)만 한다 — 제출·밀린 날은 하지 않고 하루 한 번(같은 날 사용자가 고른 것: 저장만 · 그날만 · 패널이 열려 있을 때만).
// 이때 dwr.write 의 확인은 사람이 켜 둔 '매일'이다(누름 대신) — 활동 로그에 '(매일 자동)'.

import { PORTAL_HOME_URL } from './src/config.js';
import { AuthError } from './src/net.js';
import { todayStr } from './src/parse.js';
import { BOOK_KEY } from './src/rnd.js';
import { nameKey } from './src/rnderp.js';
import { DWR_HOME, DWR_WRITE, USER_KEY, RANGE_KEY, OPEN_KEY, RANGES, DWR_TTL_MS, rangeOf, hoursText, fetchUserId, fetchDashboard } from './src/dwr.js';
import { SHARE_KEY, normalizeShare, myRates, workShare } from './src/workshare.js';
import { HOURS_MAX, CONTENT_MAX, workDays, entriesOf, historyOf, planItems, planDays, forecastOf } from './src/dwrplan.js';
import { createDwrWriter } from './src/dwrwrite.js';

/** 하루 한 번 읽어 두는 HR 근태현황 — { day: 읽은 날, from, to, rows }. */
export const DAYS_KEY = 'dwrDays';
/**
 * 이 카드가 저장·제출한 날 — { [YYYY-MM-DD]: { status: 'saved'|'submitted', rows: [{ id, part, key, label, title, work, hours, content, trip }], at } }.
 * 2026-12-04 전에 적은 것은 rows 없이 한 줄의 칸(key · label · title · work · hours · content · trip)이 바로 있다 — 그대로 읽는다(savedRows).
 */
export const DONE_KEY = 'dwrDone';
/** 고른 탭 — 'watch'(모니터링) · 'plan'(계획) · 'assign'(업무할당). */
export const TAB_KEY = 'dwrTab';
const TABS = ['watch', 'plan', 'assign'];
/** 매일 자동 저장 — { mode: 'off'|'daily', last: 해 본 날(YYYY-MM-DD) }. */
export const AUTO_KEY = 'dwrAuto';
/** 이 시(오후 5시) 이후에 그날을 저장한다. */
export const AUTO_HOUR = 17;
/** 패널이 열려 있는 동안 자동 저장 때가 되었는지 보는 간격. */
const AUTO_TICK_MS = 5 * 60_000;
/** 짜는 날은 오늘에서 이만큼(달) 앞부터 — 그 사이 아직 적지 않은 근무일은 뒤에 적은 날이 있어도 보인다(2026-12-04). */
export const PLAN_BACK_MONTHS = 3;
/** 적어 둔 저장·제출을 이만큼 지나면 버린다(짜는 기간보다 길게). */
const DONE_KEEP_DAYS = 100;
/** 제출의 두 번째 누름을 기다리는 동안. */
const ARM_MS = 4000;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
const hours = (min) => hoursText(Math.round((min / 60) * 10) / 10);
const pct = (min, all) => (all ? (min / all) * 100 : 0);
const pctText = (v) => `${Math.round(v)}%`;
/** 실제와 목표(넣지 않았으면 참여율)가 이만큼(%p) 벌어지면 실제를 붉게. */
const OFF_PCT = 5;
const X_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const OK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
const RELOAD_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg>';
const SAVE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/></svg>';
const SEND_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg>';
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const two = (n) => String(n).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** YYYY-MM-DD 에 n 일. */
const shift = (s, n) => { const [y, m, d] = s.split('-').map(Number); return ymdOf(new Date(y, m - 1, d + n)); };
const dow = (s) => { const [y, m, d] = s.split('-').map(Number); return DOW[new Date(y, m - 1, d).getDay()]; };
/** YYYY-MM-DD 에서 n 달 앞(그 달에 그 날이 없으면 달 끝). */
const monthsBack = (s, n) => { const [y, m, d] = s.split('-').map(Number); const last = new Date(y, m - 1 - n + 1, 0).getDate(); return ymdOf(new Date(y, m - 1 - n, Math.min(d, last))); };
/** 저장해 둔 날의 줄들 — rows 가 없으면(2026-12-04 전의 꼴) 한 줄. */
const savedRows = (dn, date) => (Array.isArray(dn?.rows) ? dn.rows : [{ id: date, part: '', key: dn.key, label: dn.label, title: dn.title, work: dn.work, hours: dn.hours, content: dn.content, trip: dn.trip }]);
/** 저절로 맞추지 못해 비어 있는 외근·업무 줄(사람이 두기로 정한 것은 아님) — 그 날은 쓰지 않고 남긴다. */
const heldOf = (parts) => parts.some((p) => p.part && !p.key && p.why !== '두기');
/** 짠 날의 형편 — 카드 줄의 상태 칸 글. */
const STATE_TEXT = { busy: '쓰는 중…', saved: '저장함', submitted: '제출함', exists: '이미 있음', unverified: '확인 필요', fail: '안 됨', filled: '채움' };

/**
 * @param {object} [deps]
 * @param {Document} [deps.doc]
 * @param {{get:Function, set:Function}} [deps.storage] chrome.storage.local
 * @param {(url:string)=>void} [deps.openTab]
 * @param {()=>string} [deps.today] YYYY-MM-DD
 * @param {()=>number} [deps.now]
 * @param {object} [deps.api] 검사용 — src/dwr.js 의 fetchUserId·fetchDashboard 를 바꿔 끼운다
 * @param {()=>Promise<number>} [deps.fillStaff] R&D 탭이 참여인력을 받은 적 없는 과제의 것을 받아 장부에 둔다(rndpanel.js) — 받은 과제 수
 * @param {(range: {from: string, to: string}) => Promise<object[]>} [deps.workPlan] HR 근태현황의 줄(src/hr.js hrWorkPlan) — 없으면 일일 업무 짜기가 서지 않는다
 * @param {object} [deps.actions] 디스패처(actions/dispatch.js — dwr.write 가 등록된 것). 없으면 짜기가 서지 않는다
 * @param {() => {writeDay: Function, close: Function}} [deps.createWriter] 작성기(src/dwrwrite.js createDwrWriter — 검사는 가짜)
 * @param {() => Promise<{id: string, name: string, from: string}[]>} [deps.workList] e-Class 업무 목록(src/dwrwrite.js fetchWorkList) — 없으면 업무 고르기 칸이 서지 않고 업무명만으로 짠다
 * @param {(fn: Function) => void} [deps.every] 매일 자동 저장을 볼 때마다 부를 시계(기본 AUTO_TICK_MS 마다 — 검사는 손으로 부른다)
 */
export function createDwrBox({
  doc = document, storage = chrome.storage.local, openTab = (url) => chrome.tabs.create({ url }), today = todayStr, now = Date.now, api = {}, fillStaff = async () => 0,
  workPlan = null, actions = null, createWriter = createDwrWriter, workList = null,
  every = (fn) => { const h = setInterval(fn, AUTO_TICK_MS); h?.unref?.(); },
} = {}) {
  const $ = (id) => doc.getElementById(id);
  const box = $('dwrBox');
  const call = { fetchUserId, fetchDashboard, ...api };
  // data: 받은 것 { rows } · at: 받은 때 · share: 더한 업무 · me: 내 이름 · rates: 장부에서 찾은 내 참여율(src/workshare.js myRates) · adding: 더하기 줄이 열렸나
  // book: R&D 장부(계획의 개발내용) · days: HR 근태현황 { day, from, to, rows } · daysError · daysLoading · done: 이 카드가 저장·제출한 날(DONE_KEY) ·
  // edits: 사람이 정한 줄 { 줄 id: { key, hours?, content? } } · progress: 쓰는 동안·쓴 뒤 날마다의 형편 { 날짜: { state, note } } · writing: 'save'|'submit'|null · armed: 제출 첫 누름 ·
  // works: e-Class 업무 목록(null 이면 아직 모른다) · worksError · worksLoading · tab: 고른 탭(TABS) · auto: 매일 자동 저장(AUTO_KEY) · autoBusy: 그것을 보는 중
  const st = {
    range: 'year', id: '', data: null, at: 0, error: null, loading: false, run: null, share: { items: [], goals: {}, links: {} }, me: '', rates: null, adding: false,
    book: null, days: null, daysError: null, daysLoading: false, done: {}, edits: new Map(), progress: new Map(), writing: null, armed: false, note: '',
    works: null, worksError: null, worksLoading: false, tab: 'watch', auto: { mode: 'off', last: '' }, autoBusy: false,
  };
  const planOn = () => !!(workPlan && actions && $('dwrPlan'));
  // 저장해 둔 사용자 ID·기간을 읽기 전에 받기 시작하면 홈을 괜히 한 번 더 읽는다 — load 는 이것을 기다린다(wire 가 바꾼다).
  let ready = Promise.resolve();

  const period = () => rangeOf(st.range, today());
  /** 업무 비율의 기간 — 올해는 12월 31일까지: 적은 날은 오늘까지라 실제는 같고, 참여율은 열두 달 평균이 된다(4월에 시작한 과제도 12로 나눈다). */
  const sharePeriod = () => { const p = period(); return st.range === 'year' ? { ...p, to: `${p.from.slice(0, 4)}-12-31` } : p; };

  function paintEmpty(text) {
    $('dwrState').textContent = text;
    $('dwrLast').textContent = '';
    $('dwrTop').innerHTML = '';
    $('dwrHint').textContent = '';
    if ($('dwrPlan')) $('dwrPlan').innerHTML = '';
    if ($('dwrAssign')) $('dwrAssign').innerHTML = '';
  }

  /** 탭 — 계획·업무할당은 짜기가 설 때만(업무할당은 업무 목록을 읽을 수 있을 때만), 아니면 탭 줄 없이 모니터링만. 고른 탭의 칸만 보인다. */
  function paintTabs() {
    const tabs = $('dwrTabs');
    if (!tabs) return;
    const on = { watch: true, plan: planOn(), assign: planOn() && !!workList };
    const tab = on[st.tab] ? st.tab : 'watch';
    tabs.hidden = !on.plan;
    for (const b of tabs.querySelectorAll('[data-tab]')) {
      const k = b.dataset.tab;
      b.hidden = !on[k];
      b.setAttribute('aria-selected', String(k === tab));
      const pane = $(b.getAttribute('aria-controls'));
      if (pane) pane.hidden = k !== tab;
    }
  }

  function paintMsg() {
    const msg = $('dwrMsg');
    if (st.error) {
      const login = st.error instanceof AuthError;
      msg.className = 'dwr-msg error';
      msg.innerHTML = `${esc(st.error.message)}${login ? ' <a href="#" data-login>eclass 열기</a>' : ''}`;
    } else {
      msg.className = 'dwr-msg';
      msg.textContent = st.loading && st.data ? '다시 읽는 중…' : '';
    }
  }

  function paint() {
    for (const b of $('dwrRanges').querySelectorAll('[data-range]')) b.setAttribute('aria-pressed', String(b.dataset.range === st.range));
    box.setAttribute('aria-busy', String(st.loading));
    paintMsg();
    paintTabs();
    if (!st.data) return paintEmpty(st.loading ? '읽는 중…' : st.error ? '읽지 못함' : '');
    $('dwrState').textContent = RANGES[st.range];
    const last = st.data.rows[0]?.date;
    $('dwrLast').textContent = last ? `${md(last)}까지 작성` : '작성한 날 없음';
    paintShare();
    paintPlan();
    paintAssign();
  }

  /** 줄의 풍선말 — 이름 · 기간의 실제/참여율(더한 업무는 목표 — 시간과 %) · 달마다의 그 둘 % · 이 줄에 든 업무명. */
  function tipOf(L, all) {
    const head = [L.name];
    if (L.kind === 'item') {
      const title = st.share.links?.[L.key]?.name;
      head.push(`일일 업무의 업무명·업무분류에 "${L.label}" 이 든 줄${title ? ` · e-Class 업무 「${title}」` : ''} — 달마다 적은 시간의 목표 %`);
    }
    if (L.kind === 'rnd') head.push('내 참여율이 없는 연구과제(R&D 탭에 없거나 참여인력에 내가 없다) — 참여율 0');
    if (L.kind === 'etc') head.push('연구과제도 더한 업무도 아닌 것');
    const by = L.kind === 'item' ? `목표 ${hours(L.target)}시간 (${pctText(pct(L.target, all))})` : `참여율 ${pctText(L.rate)}${st.range === 'year' ? '(열두 달 평균)' : ''}`;
    head.push(`실제 ${hours(L.actual)}시간 (${pctText(pct(L.actual, all))})${L.target == null ? '' : ` · ${by}`}`);
    const months = L.months.filter((m) => m.total).map((m) => `${+m.ym.slice(5)}월 ${pctText(pct(m.actual, m.total))}${L.target == null ? '' : ` / ${pctText(pct(m.target, m.total))}`}`);
    const titles = L.kind === 'item' && !L.titles.length ? [] : L.titles.slice(0, 8).map(([t, min]) => `· ${t} ${hours(min)}시간`);
    return [...head, ...(months.length ? [months.join('  ')] : []), ...titles].join('\n');
  }

  /** 참여율 칸 — 내 과제 참여율(과제 줄만). 목표 칸 — 내가 넣은 %(더한 업무는 그 업무의 %, 넣지 않았으면 null). */
  const needOf = (L) => L.rate ?? null;
  const itemOf = (L) => (L.kind === 'item' ? st.share.items.find((i) => `item:${i.name}` === L.key) || null : null);
  const goalOf = (L) => (L.kind === 'item' ? itemOf(L)?.rate ?? 0 : st.share.goals[L.key] ?? null);

  /** 업무 비율 한 줄. del 이면 더한 업무 줄 끝에 × (업무할당 탭이 없을 때만 — 있으면 × 는 그 탭에). */
  function rowHtml(L, all, scale, del) {
    const a = pct(L.actual, all);
    const need = needOf(L);
    const goal = goalOf(L);
    const ref = goal ?? need;
    const off = !!all && ref != null && Math.abs(a - ref) >= OFF_PCT;
    const w = (v) => Math.min(100, (v / scale) * 100).toFixed(1);
    const bar = `<span class="dwr-bar" aria-hidden="true"><i style="width:${a > 0 ? Math.max(2, w(a)) : 0}%"></i>`
      + `${need != null ? `<b style="left:${w(need)}%"></b>` : ''}${goal != null ? `<b class="dwr-goal" style="left:${w(goal)}%"></b>` : ''}</span>`;
    const field = L.kind === 'item' ? `data-rate="${esc(L.label)}"` : `data-goal="${esc(L.key)}" placeholder="–"`;
    const input = `<input class="dwr-rate" type="number" min="0" max="100" step="0.5" value="${goal ?? ''}" ${field} aria-label="${esc(L.label)} 목표 %">%`
      + (L.kind === 'item' && del ? delHtml(L.label) : '');
    return `<li class="dwr-k-${L.kind}${off ? ' dwr-off' : ''}" data-key="${esc(L.key)}" title="${esc(tipOf(L, all))}"><span class="dwr-top-name">${esc(L.label)}</span>${bar}`
      + `<span class="dwr-need">${need == null ? '' : pctText(need)}</span><strong class="dwr-real">${pctText(a)}</strong><span class="dwr-num">${input}</span></li>`;
  }

  const COLS_HTML = '<li class="dwr-cols"><span>업무 비율</span><span></span>'
    + '<span title="R&D 탭 과제(rERP 참여인력)의 내 참여율 — 올해는 열두 달 평균(4월에 시작한 과제도 12로 나눕니다), 한 달·7일은 걸친 달의 평균. 과제 줄에만 있습니다(막대의 회색 금)">참여율</span>'
    + '<span title="기간에 적은 시간 가운데 그 업무의 비율(막대)">실제</span>'
    + '<span title="내가 정하는 % (막대의 노란 금) — 실제와 견줍니다">목표</span></li>';

  const delHtml = (name) => `<button type="button" class="dwr-icon" data-del="${esc(name)}" title="${esc(name)} 빼기" aria-label="${esc(name)} 빼기">${X_ICON}</button>`;
  /** 더하기 줄의 칸(이름 · 목표 % · ✓) — 업무할당 탭(없으면 업무 비율 목록)에 늘 선다. */
  const addFields = () => '<input id="dwrNewName" class="dwr-item-name" maxlength="40" placeholder="＋ 업무 더하기 (예: AIP)" aria-label="더할 업무 이름"'
    + ' title="과제가 아닌 업무를 목표 % 와 함께 더합니다 — 일일 업무의 업무명·업무분류에 이 말이 든 줄이 이 업무입니다">'
    + '<span class="dwr-num"><input id="dwrNewRate" class="dwr-rate" type="number" min="0" max="100" step="0.5" placeholder="0" aria-label="목표 %">%'
    + `<button type="button" class="dwr-icon" data-save title="더하기" aria-label="더하기">${OK_ICON}</button></span>`;
  const addHtml = () => `<li class="dwr-k-item dwr-adding">${addFields()}</li>`;
  /** 더하기 줄에 쓰던 글 — 그 줄을 다시 그리기 전에 읽어 두고 그린 뒤에 되돌린다. */
  const draftOf = () => [$('dwrNewName')?.value || '', $('dwrNewRate')?.value || ''];
  const putDraft = (d) => { if ($('dwrNewName')) [$('dwrNewName').value, $('dwrNewRate').value] = d; };
  /** 더하기 줄·× 를 업무할당 탭에 두나(2026-10-30 "업무할당 추가하고 배제하는게 사라졌어") — 그 탭이 없으면(짜기가 서지 않음) 업무 비율 목록에. */
  const assignOn = () => planOn() && !!workList;

  /** 목록 안의 입력칸 하나를 다시 그린 뒤에도 찾을 이름 — 더하기 줄은 id, 목표 칸·e-Class 업무 칸은 그 줄. */
  const fieldOf = (x) => (x?.id ? `#${x.id}` : x?.dataset.rate != null ? `rate:${x.dataset.rate}` : x?.dataset.goal != null ? `goal:${x.dataset.goal}`
    : x?.dataset.link != null ? `link:${x.dataset.link}` : null);

  /**
   * 업무 비율 — 머리 줄(참여율 · 실제 · 목표) 아래 업무마다 한 줄, 더한 업무 아래에 더하기 줄(늘). 기간에 적은 것이 없어도 더한 업무 줄과 더하기 줄은 선다.
   * 다시 그려도 더하기 줄에 쓰던 글과 목록 안의 커서(더하기 줄 · 목표 칸)는 그대로 — 목표 칸을 고쳐 Enter 를 누르면 그 칸에 남아 이어서 고칠 수 있다.
   */
  function paintShare() {
    const top = $('dwrTop');
    const here = !assignOn();
    const draft = draftOf();
    const was = top.contains(doc.activeElement) ? fieldOf(doc.activeElement) : null;
    const s = workShare(st.data.rows, { ...sharePeriod(), items: st.share.items, rates: st.rates || undefined, links: st.share.links });
    const all = s.minutes;
    const scale = Math.max(1, ...s.lines.map((L) => Math.max(pct(L.actual, all), needOf(L) ?? 0, goalOf(L) ?? 0)));
    const lines = all ? s.lines : s.lines.filter((L) => L.kind === 'item');
    top.innerHTML = COLS_HTML + (all ? '' : '<li class="dwr-none">이 기간에 적은 업무가 없습니다</li>')
      + lines.filter((L) => L.kind !== 'etc').map((L) => rowHtml(L, all, scale, here)).join('')
      + (here ? addHtml() : '') + lines.filter((L) => L.kind === 'etc').map((L) => rowHtml(L, all, scale, here)).join('');
    if (here) putDraft(draft);
    if (was) [...top.querySelectorAll('input')].find((x) => fieldOf(x) === was)?.focus();
    const known = !!st.rates?.projects.some((p) => p.rates.size);
    $('dwrHint').textContent = !st.me ? '설정 › 일반의 내 이름이 있어야 R&D 탭 과제에서 내 참여율을 찾습니다.'
      : !known ? `R&D 탭 과제의 rERP 참여인력에서 ${st.me} 님의 참여율을 찾지 못했습니다.` : '';
  }

  /** 장부와 내 이름을 저장소에서 다시 읽는다 — R&D 탭에서 참여인력을 받았거나 설정에서 이름을 바꿨을 수 있다. */
  async function readBook() {
    const saved = await Promise.resolve(storage.get([BOOK_KEY, 'myName'])).catch(() => null);
    st.me = typeof saved?.myName === 'string' ? saved.myName.trim() : '';
    st.book = saved?.[BOOK_KEY] || null;
    st.rates = myRates(st.book, st.me);
  }

  async function load() {
    st.loading = true;
    st.error = null;
    paint();
    try {
      await ready;
      if (!st.id) {
        st.id = await call.fetchUserId();
        if (!st.id) throw new Error('e-Class 홈 머리글에서 사용자 ID 를 찾지 못했습니다');
        storage.set({ [USER_KEY]: st.id });
      }
      const [data] = await Promise.all([call.fetchDashboard(st.id), readBook()]);
      st.data = data;
      st.at = now();
    } catch (err) {
      st.error = err;
    } finally {
      st.loading = false;
      paint();
    }
    // R&D 탭에서 열지 않아 참여인력이 없는 과제를 그 탭이 받아 오면 참여율을 다시 그린다 — 기다리지 않는다.
    Promise.resolve().then(fillStaff).then((n) => (n > 0 ? readBook().then(paint) : null)).catch(() => {});
  }

  /**
   * 현황 탭이 열릴 때·↻ 를 누를 때. 받아 둔 지 10분 안이면 다시 받지 않고 장부만 다시 읽는다(force 는 받는다). 받는 중이면 그것을 기다린다.
   * 일일 업무 짜기의 근태도 같이 — 받은 뒤에 읽는다(기다리지 않는다, 하루 한 번 · force 면 다시).
   * @returns {Promise<void>}
   */
  function show({ force = false, days = force } = {}) {
    if (st.run) return st.run;
    // 근태·업무 목록을 다 읽으면 매일 자동 저장을 본다(기다리지 않는다).
    if (!force && st.data && !st.error && now() - st.at < DWR_TTL_MS) return readBook().then(paint).then(() => { Promise.all([loadDays(), loadWorks()]).then(autoTick).catch(() => {}); });
    const run = load().then(() => { pruneDone(); Promise.all([loadDays({ force: days }), loadWorks({ force: days })]).then(autoTick).catch(() => {}); });
    st.run = run;
    run.finally(() => { if (st.run === run) st.run = null; });
    return run;
  }

  /* ------------------------------------------------------------ 일일 업무 짜기 */

  /**
   * 짤 날의 기간 — 오늘에서 석 달(PLAN_BACK_MONTHS) 앞부터 오늘까지. 그 사이 적은 날은 planNow 가 뺀다 — 업무를 못 골라 두기로 남은 날은 뒤에 적은 날이 있어도 보인다
   * (2026-12-04 사용자 지정: "업무를 할당하지 못하면 날짜기관 상관없이 3개월까지는 그냥 볼 수 있게"). 대시보드를 아직 못 받았으면 null.
   */
  function planSpan() {
    if (!st.data) return null;
    const to = today();
    return { from: monthsBack(to, PLAN_BACK_MONTHS), to };
  }

  /** HR 근태현황을 읽는다 — 오늘 읽어 둔 것이 그 기간을 덮으면 그것을 쓴다. 못 읽으면 까닭을 적는다(던지지 않는다). */
  async function loadDays({ force = false } = {}) {
    if (!planOn() || st.daysLoading) return;
    const span = planSpan();
    if (!span) return;
    const day = today();
    const saved = st.days || (await Promise.resolve(storage.get(DAYS_KEY)).catch(() => null))?.[DAYS_KEY];
    if (!force && saved?.day === day && saved.from <= span.from && saved.to >= span.to && Array.isArray(saved.rows)) {
      st.days = saved;
      return paint();
    }
    st.daysLoading = true;
    st.daysError = null;
    paint();
    try {
      const rows = await workPlan(span);
      st.days = { day, from: span.from, to: span.to, rows: Array.isArray(rows) ? rows : [] };
      storage.set({ [DAYS_KEY]: st.days });
    } catch (err) {
      st.daysError = err;
    } finally {
      st.daysLoading = false;
      paint();
    }
  }

  /** e-Class 업무 목록을 읽는다 — 패널을 연 동안 한 번(force 면 다시). 못 읽으면 까닭을 적는다(던지지 않는다 — 업무명만으로 짠다). */
  async function loadWorks({ force = false } = {}) {
    if (!planOn() || !workList || st.worksLoading || (st.works && !force)) return;
    st.worksLoading = true;
    st.worksError = null;
    try {
      const works = await workList();
      st.works = Array.isArray(works) ? works : [];
    } catch (err) {
      st.worksError = err;
    } finally {
      st.worksLoading = false;
      if (st.data) paint();
    }
  }

  /** 업무 줄(업무 비율)과 줄마다 지난 일일 업무 — 계획과 업무할당이 같이 쓴다. */
  function basis() {
    const opts = { items: st.share.items, rates: st.rates || undefined, links: st.share.links };
    return { s: workShare(st.data.rows, { ...sharePeriod(), ...opts }), history: historyOf(st.data.rows, opts) };
  }

  /** 지금 짠 것 — 근태의 근무일 가운데 아직 안 쓴 날(이 카드가 저장만 해 둔 날은 그 내용으로) + 사람이 정한 날, 그리고 목표·쓴 뒤의 실제. */
  function planNow() {
    const span = planSpan();
    if (!span || !st.days) return null;
    const written = new Set(st.data.rows.map((r) => r.date));
    const { s, history } = basis();
    // 줄마다(일부만 외근인 날은 외근 줄 · 업무 줄). 저장만 해 둔 날은 저장한 그 줄들 그대로.
    const days = [];
    const savedDone = new Set();
    for (const d of entriesOf(workDays(st.days.rows, span))) {
      const dn = st.done[d.date];
      if (dn?.status === 'submitted' || (written.has(d.date) && dn?.status !== 'saved')) continue;
      if (dn?.status === 'saved') {
        if (savedDone.has(d.date)) continue;
        savedDone.add(d.date);
        for (const r of savedRows(dn, d.date)) {
          days.push({ ...d, id: r.id || d.date, part: r.part || '', trip: !!r.trip, reason: r.trip ? d.reason : '', fixed: true, key: r.key, label: r.label, title: r.title, work: r.work || '', hours: r.hours, content: r.content, saved: true });
        }
        continue;
      }
      const e = st.edits.get(d.id);
      days.push(e ? { ...d, fixed: true, key: e.key, hours: e.hours ?? d.hours, content: e.content } : d);
    }
    const projects = new Map((st.book?.projects || []).filter((p) => p?.id).map((p) => [`prj:${p.id}`, p]));
    const planOf = (key) => (projects.has(key) ? planItems(projects.get(key), today()) : []);
    const plan = planDays({ lines: s.lines, minutes: s.minutes, share: st.share, days, history, planOf, works: st.works });
    return { ...plan, span, minutes: s.minutes, forecast: forecastOf(plan.targets, s.minutes, plan.days) };
  }

  /** 날 한 줄의 상태 칸 — 쓰는 동안·쓴 뒤의 형편, 아니면 저장해 둔 날·출장·외근. */
  function stateOf(d) {
    const p = st.progress.get(d.date);
    if (p) return { text: p.state === 'busy' && p.note ? p.note : STATE_TEXT[p.state] || p.state, cls: p.state, tip: p.note || '' };
    if (d.saved) return { text: '저장함', cls: 'saved', tip: '이 카드가 e-Class 에 저장(작성중)해 둔 날 — 제출하면 저장된 그대로 제출합니다' };
    if (d.trip) return { text: d.kind || '출장', cls: 'trip', tip: [d.status, d.reason].filter(Boolean).join(' — ') };
    if (d.part === 'work') return { text: '외근 외', cls: '', tip: `${d.status} — 외근 시각 밖의 업무(위 외근 줄과 같이 씁니다)` };
    return { text: '', cls: '', tip: '' };
  }

  function dayHtml(d, lines) {
    const id = esc(d.id || d.date);
    const state = stateOf(d);
    const opts = lines.map((L) => `<option value="${esc(L.key)}"${L.key === d.key ? ' selected' : ''}>${esc(L.label)}</option>`).join('');
    const lost = d.key && !lines.some((L) => L.key === d.key) ? `<option value="${esc(d.key)}" selected>${esc(d.label || d.key)}</option>` : '';
    const lock = d.saved || !!st.writing ? ' disabled' : '';
    const tip = d.key ? d.title : d.why;
    const name = `${md(d.date)}${d.part === 'out' ? ' 외근' : d.part === 'work' ? ' 업무' : ''}`;
    return `<li class="dwr-day${d.key ? '' : ' dwr-day-off'}${d.trip ? ' dwr-day-trip' : ''}${d.part === 'work' ? ' dwr-day-more' : ''}" data-date="${esc(d.date)}" data-id="${id}">`
      + `<span class="dwr-day-date">${md(d.date)} ${dow(d.date)}</span>`
      + `<select data-day-key="${id}" aria-label="${name} 업무" title="${esc(tip)}"${lock}>${lost}${opts}<option value=""${d.key ? '' : ' selected'}>두기</option></select>`
      + `<span class="dwr-num"><input class="dwr-rate" type="number" min="0.5" max="${HOURS_MAX}" step="0.5" value="${esc(d.hours)}" data-day-hours="${id}" aria-label="${name} 시간"${lock}>시간</span>`
      + `<span class="dwr-day-state${state.cls ? ` dwr-st-${state.cls}` : ''}" title="${esc(state.tip)}">${esc(state.text)}</span>`
      + (d.key
        ? `<input class="dwr-day-text" maxlength="${CONTENT_MAX}" value="${esc(d.content)}" placeholder="업무내용을 적어 주세요" data-day-content="${id}" aria-label="${name} 업무내용"${lock}>`
        : `<span class="dwr-day-why">${esc(d.why)}${d.reason ? ` — ${esc(d.reason)}` : ''}</span>`)
      + '</li>';
  }

  /** 목표(넣은 % 를 합 100 으로) · 지금 실제 · 짠 대로 쓴 뒤의 실제. */
  function goalsHtml(plan) {
    if (!plan.forecast.length) return '<p class="dwr-plan-none">모니터링의 목표 칸에 % 를 넣으면 그 비율에 맞춰 짭니다</p>';
    const sumGoal = plan.forecast.reduce((a, f) => a + f.goal, 0);
    return `<ol class="dwr-goals"><li class="dwr-cols"><span>목표 ${pctText(sumGoal)} → 100%</span><span>목표</span><span>지금</span><span>쓴 뒤</span></li>`
      + plan.forecast.map((f) => `<li title="넣은 목표 ${f.goal}% — 합 ${Math.round(sumGoal * 10) / 10}% 를 100% 로"><span class="dwr-top-name">${esc(f.label)}</span>`
        + `<span>${pctText(f.norm)}</span><span>${pctText(f.now)}</span><strong>${pctText(f.after)}</strong></li>`).join('')
      + '</ol>';
  }

  /**
   * e-Class 업무 — 업무 줄마다 e-Class 업무 목록에서 고르는 칸. 골라 두지 않았으면 저절로 맞춘 것이 골라져 있고(첫 칸 '저절로 맞추기'로 되돌린다),
   * 맞는 것이 없으면 첫 칸이 '맞는 업무 없음'으로 붉게 선다. 같은 이름의 업무는 시작일로 가린다. 목록을 못 읽었으면 까닭 — 줄(과 더한 업무의 ×)은 그대로 서고
   * 고르는 칸은 업무명만 보이며 잠긴다.
   */
  function linksHtml(links) {
    const login = st.worksError instanceof AuthError;
    const failed = !st.works && st.worksError
      ? `<p class="dwr-msg error">e-Class 업무 목록을 읽지 못했습니다 — ${esc(st.worksError.message)}${login ? ' <a href="#" data-login>eclass 열기</a>' : ''}</p>` : '';
    if (!links.length) return failed;
    const works = st.works || [];
    const many = new Map();
    for (const w of works) many.set(nameKey(w.name), (many.get(nameKey(w.name)) || 0) + 1);
    const text = (w) => (many.get(nameKey(w.name)) > 1 ? `${w.name} (${/^\d{4}-/.test(w.from) ? `${w.from}~` : w.from || w.id})` : w.name);
    const lock = st.writing || !st.works ? ' disabled' : '';
    return failed + '<ol class="dwr-links">'
      + links.map((L) => {
        const first = !st.works ? L.title || '—' : L.missing ? (L.chosen ? `고른 업무가 목록에 없습니다 (${L.title})` : '맞는 업무 없음') : '저절로 맞추기';
        const opts = works.map((w) => `<option value="${esc(w.id)}"${!L.missing && w.id === L.work ? ' selected' : ''}>${esc(text(w))}</option>`).join('');
        const tip = L.missing ? `${L.label} 에 맞는 e-Class 업무가 없어 짜지 않습니다 — 고르면 그 업무로 씁니다` : `${L.title}${L.chosen ? '' : ' (저절로 맞춤)'}`;
        return `<li class="${L.missing ? 'dwr-link-none' : L.chosen ? 'dwr-link-on' : ''}"><span class="dwr-top-name">${esc(L.label)}</span>`
          + `<select data-link="${esc(L.key)}" aria-label="${esc(L.label)} 의 e-Class 업무" title="${esc(tip)}"${lock}><option value=""${L.missing ? ' selected' : ''}>${esc(first)}</option>${opts}</select>`
          + `<span>${L.key.startsWith('item:') ? delHtml(L.label) : ''}</span></li>`;
      }).join('')
      + '</ol>';
  }

  /**
   * 업무할당 칸 — 머리(e-Class 업무 수 · 목록 다시 읽기), 업무 줄마다 e-Class 업무 고르기(더한 업무는 끝에 ×), 늘 있는 더하기 줄. 탭의 수는 맞는 업무가 없는 줄(목록을 못 읽었으면 !).
   * 다시 그려도 더하기 줄에 쓰던 글과 칸의 커서는 그대로.
   */
  function paintAssign() {
    const el = $('dwrAssign');
    if (!el || !assignOn()) return;
    const draft = draftOf();
    const was = el.contains(doc.activeElement) ? fieldOf(doc.activeElement) : null;
    const { s, history } = basis();
    const { links } = planDays({ lines: s.lines, minutes: s.minutes, share: st.share, days: [], history, works: st.works });
    const missing = st.works ? links.filter((L) => L.missing).length : 0;
    const n = $('dwrAssignN');
    if (n) {
      n.textContent = st.worksError && !st.works ? '!' : missing ? String(missing) : '';
      n.title = n.textContent === '!' ? 'e-Class 업무 목록을 읽지 못했습니다' : missing ? `맞는 e-Class 업무가 없어 짜지 않는 업무 ${missing}줄` : '';
    }
    const count = st.works ? `e-Class 업무 ${st.works.length}개` : st.worksLoading ? 'e-Class 업무 목록 읽는 중…' : '';
    el.innerHTML = `<div class="dwr-plan-head"><span class="dwr-plan-span">${count}</span>`
      + `<button type="button" class="dwr-icon" data-assign="reload" title="e-Class 업무 목록 다시 읽기" aria-label="e-Class 업무 목록 다시 읽기"${st.writing || st.worksLoading ? ' disabled' : ''}>${RELOAD_ICON}</button></div>`
      + linksHtml(links)
      + `<div class="dwr-adding dwr-assign-add">${addFields()}</div>`;
    putDraft(draft);
    if (was) [...el.querySelectorAll('input,select')].find((x) => fieldOf(x) === was)?.focus();
  }

  /** 수동 · 매일(2026-10-30) — 매일이면 오후 5시 이후 그날 하루를 저장(작성중)한다. 풍선말에 마지막으로 해 본 날. */
  function autoHtml() {
    const daily = st.auto.mode === 'daily';
    const last = st.auto.last ? ` · 마지막 ${md(st.auto.last)}` : '';
    return '<span class="dwr-ranges dwr-auto" role="group" aria-label="자동 저장">'
      + `<button type="button" data-auto="off" aria-pressed="${!daily}" title="저장·제출 아이콘을 누를 때만 씁니다">수동</button>`
      + `<button type="button" data-auto="daily" aria-pressed="${daily}" title="매일 오후 ${AUTO_HOUR - 12}시 이후, 패널이 열려 있으면(그 뒤에 열면 그때) 그날 하루를 e-Class 에 저장(작성중)합니다 — 제출은 하지 않고 밀린 날은 쓰지 않습니다${last}">매일</button></span>`;
  }

  /** 계획 칸 — 머리(기간 · 날 수 · 수동/매일 · 근태 다시 읽기 · 저장 · 제출), 목표 표, 날마다 한 줄. 다시 그려도 칸의 커서는 그대로. */
  function paintPlan() {
    const el = $('dwrPlan');
    if (!el || !planOn()) return;
    const span = planSpan();
    if (!span) {
      el.innerHTML = `<div class="dwr-plan-head"><span class="dwr-plan-span">오늘까지 다 적었습니다</span>${autoHtml()}</div>${st.note ? `<p class="dwr-plan-note">${esc(st.note)}</p>` : ''}`;
      return;
    }
    const was = el.contains(doc.activeElement) ? [...el.querySelectorAll('input,select')].indexOf(doc.activeElement) : -1;
    const head = (detail, ready) => `<div class="dwr-plan-head"><span class="dwr-plan-span">${detail}</span>${autoHtml()}`
      + `<button type="button" class="dwr-icon" data-plan="reload" title="근태 다시 읽기" aria-label="근태 다시 읽기"${st.writing || st.daysLoading ? ' disabled' : ''}>${RELOAD_ICON}</button>`
      + (ready ? `<button type="button" class="dwr-icon" data-plan="save" title="짠 날을 e-Class 에 저장(작성중)" aria-label="짠 날 저장"${st.writing ? ' disabled' : ''}>${SAVE_ICON}</button>`
        + `<button type="button" class="dwr-icon dwr-send${st.armed ? ' armed' : ''}" data-plan="submit" title="${st.armed ? '한 번 더 누르면 제출합니다' : '짠 날을 e-Class 에 제출(두 번 누름)'}" aria-label="짠 날 제출"${st.writing ? ' disabled' : ''}>${SEND_ICON}</button>` : '')
      + '</div>';
    const when = `${md(span.from)}~${md(span.to)}`;
    if (st.daysLoading && !st.days) { el.innerHTML = head(`${when} · 근태 읽는 중…`, false); return; }
    if (st.daysError && !st.days) {
      const login = st.daysError instanceof AuthError;
      el.innerHTML = `${head(when, false)}<p class="dwr-msg error">근태현황을 읽지 못했습니다 — ${esc(st.daysError.message)}${login ? ' <a href="#" data-login>eclass 열기</a>' : ''}</p>`;
      return;
    }
    const plan = planNow();
    if (!plan) { el.innerHTML = ''; return; }
    const ready = plan.days.some((d) => d.key);
    // 날 수는 날짜로 센다 — 외근 줄·업무 줄은 한 날이다. 그 날의 줄이 하나라도 짜였고 남긴 줄이 없으면 쓸 날, 아니면 둘 날.
    const dates = [...new Set(plan.days.map((d) => d.date))];
    const count = dates.filter((date) => { const parts = plan.days.filter((d) => d.date === date); return parts.some((d) => d.key) && !heldOf(parts); }).length;
    const detail = `${when} · ${dates.length ? `${count}일${dates.length > count ? ` (둘 ${dates.length - count}일)` : ''}` : '적지 않은 근무일 없음'}`;
    // 다시 읽기를 못 했으면 전에 읽어 둔 근태로 짜고 그렇다고 적는다.
    const stale = st.daysError ? `<p class="dwr-msg error">근태현황을 다시 읽지 못했습니다(${md(st.days.day)}에 읽은 것으로 짰습니다) — ${esc(st.daysError.message)}</p>` : '';
    el.innerHTML = head(detail, ready)
      + stale
      + (plan.days.length ? goalsHtml(plan) : '')
      + (plan.days.length ? `<ol class="dwr-days">${plan.days.map((d) => dayHtml(d, plan.lines)).join('')}</ol>` : '')
      + (st.note ? `<p class="dwr-plan-note">${esc(st.note)}</p>` : '');
    if (was >= 0) el.querySelectorAll('input,select')[was]?.focus();
  }

  /** 사람이 그 줄(id — 날짜, 일부만 외근인 날은 '날짜~out' · '날짜~work')을 정한다 — 업무를 고르거나(두기면 key null) 시간·내용을 고치면 그 줄은 그대로 두고 다른 줄을 다시 짠다. */
  function editDay(id, patch) {
    const plan = planNow();
    const d = plan?.days.find((x) => x.id === id);
    if (!d || d.saved) return;
    const base = st.edits.get(id) || { key: d.key, hours: d.hours, content: d.content };
    const next = { ...base, ...patch };
    // 업무를 바꾸면 내용은 그 업무의 것으로 다시(사람이 적은 내용이 아니면).
    if ('key' in patch && patch.key !== base.key && !base.typed) next.content = undefined;
    if ('content' in patch) next.typed = true;
    st.edits.set(id, next);
    paint();
  }

  /** 짠 줄을 날짜로 묶는다 — { date, parts(그 날의 줄), rows(업무를 고른 줄), held(저절로 맞추지 못한 외근·업무 줄이 있다), saved, empty(내용이 빈 줄이 있다) }. */
  function groupsOf(days) {
    const by = new Map();
    for (const d of days) { if (!by.has(d.date)) by.set(d.date, []); by.get(d.date).push(d); }
    return [...by].map(([date, parts]) => {
      const rows = parts.filter((p) => p.key);
      return { date, parts, rows, held: heldOf(parts), saved: parts.some((p) => p.saved), empty: rows.some((p) => !String(p.content || '').trim()) };
    });
  }

  /**
   * 저장(save)·제출(submit) — 짠 날마다 dwr.write 기록 하나를 지어 디스패처로 차례로 돌린다. 작성 화면은 뒤 탭 하나로 쓰고 닫는다. 다 쓰면 대시보드를 다시 받는다.
   * 일부만 외근인 날은 외근 줄·업무 줄을 기록 하나로(첫 줄 + more) 같이 쓴다 — 외근 줄의 업무를 저절로 맞추지 못한 날(held)은 쓰지 않는다.
   * dates 를 주면 그 날만(매일 자동 저장은 오늘 하루). auto 는 매일 자동 저장 — 확인은 사람이 켜 둔 '매일'이고, 활동 로그와 끝 글에 그렇다고 적는다.
   */
  async function writeAll(op, { dates = null, auto = false } = {}) {
    const plan = planNow();
    const groups = groupsOf((plan?.days || []).filter((d) => !dates || dates.includes(d.date)));
    const todo = groups.filter((g) => g.rows.length && !g.held && !g.empty && g.rows.every((p) => p.hours > 0) && (op === 'submit' || !g.saved));
    const empty = groups.filter((g) => g.empty).length;
    const held = groups.filter((g) => g.held && !g.empty).length;
    const skip = [empty ? `업무내용이 빈 ${empty}일` : '', held ? `외근·업무 줄의 업무를 못 맞춘 ${held}일` : ''].filter(Boolean).join(' · ');
    if (!todo.length) { st.note = empty ? `업무내용이 빈 날(${empty}일)을 채워 주세요` : held ? `외근·업무 줄의 업무를 고르거나 두기로 정해 주세요(${held}일)` : '쓸 날이 없습니다'; return paint(); }
    st.writing = op;
    st.note = skip ? `${skip}은 건너뜁니다` : '';
    for (const g of todo) st.progress.delete(g.date);
    paint();
    const writer = createWriter();
    const tally = new Map();
    let stopped = false;
    try {
      for (const g of todo) {
        st.progress.set(g.date, { state: 'busy', note: '' });
        paint();
        let state = 'fail';
        try {
          const one = (p) => ({ title: p.title, ...(p.work ? { work: p.work } : {}), label: p.label, hours: p.hours, content: String(p.content).trim() });
          const [first, ...rest] = g.rows;
          // 작성 화면의 근무시간 09:00~18:00 은 종일 출장·외근(한 줄)일 때만 — 일부만 외근인 날은 근태에 실근무시간이 있다.
          const input = { date: g.date, ...one(first), trip: g.parts.length === 1 && !!first.trip, op, ...(rest.length ? { more: rest.map(one) } : {}) };
          const { record } = actions.build('dwr.write', { input, preset: { today: today(), me: st.me } });
          const what = g.rows.map((p) => `${p.part === 'out' ? '외근 ' : ''}${p.label} ${p.hours}시간`).join(' + ');
          const r = await actions.run(record, {
            confirmed: record.hash, writer, text: `일일 업무 ${md(g.date)} ${what} ${op === 'submit' ? '제출' : '저장'}${auto ? ' (매일 자동)' : ''}`,
            onStage: (text) => { st.progress.set(g.date, { state: 'busy', note: text }); paint(); },
          });
          state = r?.status || (r?.ok ? 'saved' : 'fail');
          st.progress.set(g.date, { state, note: r?.note || '' });
          if (r?.ok && (state === 'saved' || state === 'submitted')) {
            const rows = g.rows.map((p) => ({ id: p.id || g.date, part: p.part || '', key: p.key, label: p.label, title: p.title, work: p.work || '', hours: p.hours, content: String(p.content).trim(), trip: !!p.trip }));
            st.done[g.date] = { status: state, rows, at: now() };
            for (const p of g.parts) st.edits.delete(p.id);
            storage.set({ [DONE_KEY]: st.done });
          }
        } catch (err) {
          st.progress.set(g.date, { state: 'fail', note: err?.message || String(err) });
          // 로그인이 풀렸으면 남은 날도 안 된다 — 멈추고 까닭(eclass 열기)을 둔다.
          if (err instanceof AuthError) { st.error = err; stopped = true; }
        }
        tally.set(state, (tally.get(state) || 0) + 1);
        paint();
        if (stopped) break;
      }
    } finally {
      await Promise.resolve(writer.close()).catch(() => {});
      st.writing = null;
      // 건너뛴 날(내용이 빈 날 · 외근·업무 줄을 못 맞춘 날)도 끝 글에 남긴다 — 남긴 날이 말없이 빠지지 않게.
      st.note = (auto ? `매일 자동 저장(${md(today())}) — ` : '') + [...[...tally].map(([k, c]) => `${STATE_TEXT[k] || k} ${c}일`), ...(skip ? [`${skip}은 건너뜀`] : [])].join(' · ');
      paint();
    }
    // 대시보드를 다시 받아 실제를 다시 센다(근태는 그대로라 다시 읽지 않는다). 로그인이 풀려 멈췄으면 받지 않는다 — 까닭이 지워진다.
    if (!stopped) await show({ force: true, days: false });
  }

  /** 매일 자동 저장을 할 때인가 — 매일을 골랐고, 오늘 아직 해 보지 않았고, 오후 5시가 지났다. */
  const autoTime = () => planOn() && st.auto.mode === 'daily' && st.auto.last !== today() && new Date(now()).getHours() >= AUTO_HOUR;

  /**
   * 매일 자동 저장(2026-10-30 사용자 지정: "매일 5시 이후에 자동으로 실행할건지 옵션 넣어줘. 매일 이라고 하면 자동 5시 이후에") — 패널이 열려 있는 동안 every 마다와
   * 현황을 받은 뒤에 본다. 대시보드를 다시 받고(그 사이 손으로 적었으면 짜지 않는다) 오늘 읽은 근태로 짠 오늘 하루를 저장(작성중)만 한다 — 제출·밀린 날은 하지 않는다.
   * 오늘을 짤 수 있었으면(썼든 두기·빈 내용·근무일이 아니어서 쓰지 않았든) 하루 한 번으로 친다(AUTO_KEY 의 last). 로그인이 풀렸거나 근태를 아직 못 읽었으면 다음에 다시 본다.
   */
  async function autoTick() {
    if (!autoTime() || st.writing || st.autoBusy) return;
    st.autoBusy = true;
    try {
      // 방금(1분 안) 받은 것이 아니면 대시보드를 다시 받는다. 업무 목록이 있어야 맞는 업무가 없는 줄을 짜지 않는다.
      if (st.error || !st.data || now() - st.at > 60_000) await load();
      if (st.error || !autoTime() || st.writing) return;
      if (workList && !st.works) { await loadWorks(); if (!st.works) return; }
      const day = today();
      // 짤 날이 없으면(오늘까지 다 적음) 근태는 볼 것도 없다. 있으면 근태를 다시 읽는다 — 아침에 담아 둔 뒤 오후에 올린 외근·반차가 있을 수 있다
      // (못 읽으면 오늘 담아 둔 것으로). 오늘을 덮는 근태가 있어야 오늘을 안다.
      const span = planSpan();
      if (span) {
        await loadDays({ force: true });
        if (st.daysLoading || !st.days || st.days.to < day || st.writing) return;
      }
      const plan = span ? planNow() : null;
      if (span && !plan) return;
      st.auto = { ...st.auto, last: day };
      storage.set({ [AUTO_KEY]: st.auto });
      const g = groupsOf((plan?.days || []).filter((x) => x.date === day))[0];
      if (g?.rows.length && !g.held && !g.empty && !g.saved) return await writeAll('save', { dates: [day], auto: true });
      st.note = `매일 자동 저장(${md(day)}) — ${!g ? '쓸 날이 아닙니다(이미 적었거나 근무일이 아님)' : g.saved ? '이미 저장해 두었습니다' : g.held ? '외근·업무 줄의 업무를 못 맞춰 쓰지 않았습니다' : !g.rows.length ? '두기라 쓰지 않았습니다' : '업무내용이 비어 쓰지 않았습니다'}`;
      paint();
    } finally {
      st.autoBusy = false;
    }
  }

  /** 저장해 둔 기록 가운데 끝난 것을 버린다 — 제출해서 대시보드에 실린 날, 오래된 날. */
  function pruneDone() {
    const keep = shift(today(), -DONE_KEEP_DAYS);
    const written = new Set((st.data?.rows || []).map((r) => r.date));
    const next = Object.fromEntries(Object.entries(st.done).filter(([date, v]) => date >= keep && v && !(v.status === 'submitted' && written.has(date))));
    if (Object.keys(next).length !== Object.keys(st.done).length) { st.done = next; storage.set({ [DONE_KEY]: next }); }
  }

  /** 현황 탭에서만 선다. */
  function toggle(on) {
    box.classList.toggle('hidden', !on);
  }

  /** 더한 업무(items)·줄마다의 목표(goals)·고른 e-Class 업무(links)를 바꿔 저장하고 다시 그린다 — 짠 날도 다시 짠다(사람이 정한 날은 그대로). */
  function saveShare(next) {
    st.share = normalizeShare({ ...st.share, ...next });
    storage.set({ [SHARE_KEY]: st.share });
    if (st.data) paint();
  }

  /** 더하기 줄의 이름·목표로 업무를 더하고 그 줄을 비운다. 같은 이름이 있으면 그 목표를 바꾼다. */
  function addItem() {
    const name = $('dwrNewName').value.trim();
    if (!nameKey(name)) return $('dwrNewName').focus();
    const rate = $('dwrNewRate').value;
    $('dwrNewName').value = '';
    $('dwrNewRate').value = '';
    saveShare({ items: [...st.share.items.filter((i) => nameKey(i.name) !== nameKey(name)), { name, rate }] });
  }

  /** 업무 줄의 e-Class 업무를 고른다(번호와 업무명) — 빈 값은 골라 둔 것을 지워 저절로 맞춘다. */
  function saveLink(key, id) {
    const links = { ...st.share.links };
    const w = id ? (st.works || []).find((x) => x.id === id) : null;
    if (w) links[key] = { id: w.id, name: w.name }; else delete links[key];
    saveShare({ links });
  }

  /** 누름을 붙이고 저장해 둔 기간·접힘·사용자 ID·더한 업무·탭을 읽는다. */
  function wire() {
    box.addEventListener('toggle', () => storage.set({ [OPEN_KEY]: box.open }));
    $('dwrRanges').addEventListener('click', (e) => {
      const b = e.target.closest('[data-range]');
      if (!b || !RANGES[b.dataset.range] || b.dataset.range === st.range) return;
      st.range = b.dataset.range;
      storage.set({ [RANGE_KEY]: st.range });
      paint();
    });
    // 머리 줄(summary) 안의 단추라 누르면 카드도 접혔다 펴진다 — 막고 새 탭만 연다.
    $('dwrWrite').addEventListener('click', (e) => { e.preventDefault(); openTab(DWR_WRITE); });
    $('dwrOpen').addEventListener('click', (e) => { e.preventDefault(); openTab(DWR_HOME); });
    $('dwrMsg').addEventListener('click', (e) => {
      if (!e.target.closest('[data-login]')) return;
      e.preventDefault();
      openTab(PORTAL_HOME_URL);
    });
    // 더하기 줄·× — 업무할당 탭에(그 탭이 없으면 업무 비율 목록에) 선다.
    for (const el of [$('dwrTop'), $('dwrAssign')].filter(Boolean)) {
      el.addEventListener('click', (e) => {
        const del = e.target.closest('[data-del]');
        if (del) return saveShare({ items: st.share.items.filter((i) => i.name !== del.dataset.del) });
        if (e.target.closest('[data-save]')) addItem();
      });
      el.addEventListener('keydown', (e) => {
        if (!e.target.closest('.dwr-adding')) return;
        if (e.key === 'Enter') { e.preventDefault(); addItem(); }
        if (e.key === 'Escape') { $('dwrNewName').value = ''; $('dwrNewRate').value = ''; }
      });
    }
    $('dwrTop').addEventListener('change', (e) => {
      const rate = e.target.closest('[data-rate]');
      if (rate) saveShare({ items: st.share.items.map((i) => (i.name === rate.dataset.rate ? { ...i, rate: rate.value } : i)) });
      // 비우면 그 줄의 목표를 지운다(normalizeShare 가 빈 칸을 뺀다).
      const goal = e.target.closest('[data-goal]');
      if (goal) saveShare({ goals: { ...st.share.goals, [goal.dataset.goal]: goal.value } });
    });
    const plan = $('dwrPlan');
    if (plan) {
      plan.addEventListener('click', (e) => {
        if (e.target.closest('[data-login]')) { e.preventDefault(); return openTab(PORTAL_HOME_URL); }
        // 수동 · 매일 — 매일로 바꾸면 5시가 지났을 때 곧바로 오늘을 본다.
        const a = e.target.closest('[data-auto]');
        if (a) {
          if (a.dataset.auto === st.auto.mode) return;
          st.auto = { ...st.auto, mode: a.dataset.auto === 'daily' ? 'daily' : 'off' };
          storage.set({ [AUTO_KEY]: st.auto });
          paint();
          return autoTick().catch(() => {});
        }
        const b = e.target.closest('[data-plan]');
        if (!b || b.disabled || st.writing) return;
        if (b.dataset.plan === 'reload') { st.edits.clear(); st.progress.clear(); st.note = ''; loadWorks({ force: true }); return loadDays({ force: true }); }
        if (b.dataset.plan === 'save') return writeAll('save');
        if (b.dataset.plan === 'submit') {
          if (st.armed) { st.armed = false; return writeAll('submit'); }
          st.armed = true;
          paint();
          setTimeout(() => { if (st.armed) { st.armed = false; paint(); } }, ARM_MS);
        }
      });
      plan.addEventListener('change', (e) => {
        const t = e.target;
        if (t.dataset.dayKey) editDay(t.dataset.dayKey, { key: t.value || null });
        else if (t.dataset.dayHours) {
          const h = Number(t.value);
          if (Number.isFinite(h) && h > 0 && h <= HOURS_MAX) editDay(t.dataset.dayHours, { hours: Math.round(h * 10) / 10 }); else paint();
        } else if (t.dataset.dayContent) editDay(t.dataset.dayContent, { content: t.value.slice(0, CONTENT_MAX) });
      });
    }
    const assign = $('dwrAssign');
    if (assign) {
      assign.addEventListener('click', (e) => {
        if (e.target.closest('[data-login]')) { e.preventDefault(); return openTab(PORTAL_HOME_URL); }
        const b = e.target.closest('[data-assign="reload"]');
        if (b && !b.disabled && !st.writing) { loadWorks({ force: true }); paint(); }
      });
      assign.addEventListener('change', (e) => { if (e.target.dataset.link) saveLink(e.target.dataset.link, e.target.value); });
    }
    $('dwrTabs')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b || b.dataset.tab === st.tab) return;
      st.tab = b.dataset.tab;
      storage.set({ [TAB_KEY]: st.tab });
      paintTabs();
    });
    // 매일 자동 저장 — 패널이 열려 있는 동안 every 마다 본다(현황을 받은 뒤에도 — show).
    if (planOn()) every(() => { autoTick().catch(() => {}); });
    ready = Promise.resolve(storage.get([USER_KEY, RANGE_KEY, OPEN_KEY, SHARE_KEY, DONE_KEY, TAB_KEY, AUTO_KEY])).then((saved) => {
      if (!st.id) st.id = String(saved?.[USER_KEY] || '');
      if (RANGES[saved?.[RANGE_KEY]]) st.range = saved[RANGE_KEY];
      if (TABS.includes(saved?.[TAB_KEY])) st.tab = saved[TAB_KEY];
      if (saved?.[OPEN_KEY] === false) box.open = false;
      st.share = normalizeShare(saved?.[SHARE_KEY]);
      const done = saved?.[DONE_KEY];
      st.done = done && typeof done === 'object' && !Array.isArray(done) ? done : {};
      const auto = saved?.[AUTO_KEY];
      st.auto = { mode: auto?.mode === 'daily' ? 'daily' : 'off', last: /^\d{4}-\d{2}-\d{2}$/.test(auto?.last || '') ? auto.last : '' };
      paint();
    }, () => {});
    return ready;
  }

  return { wire, show, toggle, state: st, writeAll, autoTick };
}
