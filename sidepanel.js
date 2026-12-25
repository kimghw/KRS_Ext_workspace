import { DEFAULT_HOURS, PORTAL_HOME_URL, TEAMS_NOTES_URL, TEAMS_NOTES_KEY } from './src/config.js';
import { AuthError } from './src/net.js';
import { createPortalLogin, isPortalHome, loginNotice } from './src/portallogin.js';
import { captureRaw } from './src/site.js';
import { isTabView, hashMode, openTabView } from './src/tabview.js';
import { RUNNERS, runnerOf } from './src/runners.js';
import { describeModifyResult } from './src/modify.js';
import { parseSmart, ktxSmart, diagnoseSmart, nativeProbe, nativeLogs } from './src/llm.js';
import { DEFAULT_MODEL } from './src/ai.js';
import { TEAMS_MCP_URL, FILE_TOOL, connect as mcpConnect } from './src/teams.js';
// 설정 › 연결 갈래의 "OneNote MCP" 연결 확인에만 쓰는 주소(KR_MS365_mcp onenote 서버). R&D 탭의 공유는 2026-10-18 부터 원노트·MCP 를 쓰지 않는다(src/rndnote.js 는 없어짐 — 공유 (SharePoint), rndpanel.js).
const ONENOTE_MCP_URL = 'http://localhost:5005/mcp';
import { bridgeGuide, bridgeRoot, findPeer } from './src/bridgeguide.js';
import { bridgeUses } from './src/bridgeuse.js';
import { askMcpServer, mcpServerSpec, mcpServerView } from './src/mcpserver.js';
import { specGroups, yamlLines } from './src/specview.js';
import { ACTIONS } from './actions/spec.js';
import { createLogbook, formatEntries, buildLogReport, stamp } from './src/logbook.js';
import { buildSaveDigest } from './src/diagnose.js';
import { MAX_DAYS, widenHours } from './src/search.js';
import { collectMine, datesFrom, sameName } from './src/mine.js';
import { MONTH_DAYS, createDayStore } from './src/monthcache.js';
import {
  CACHE_KEY as HOME_CACHE_KEY, JUMP_KEY as HOME_JUMP_KEY, JUMP_TTL_MS as HOME_JUMP_TTL_MS,
  ENABLE_KEY as HOME_ENABLE_KEY, homeEnabled,
} from './src/home.js';
import { ENABLE_KEY as TEAMS_ENABLE_KEY, teamsEnabled } from './src/people.js';
import { ENABLE_KEY as QYEAR_ENABLE_KEY, riskYearEnabled } from './src/riskyear.js';
import {
  ENABLE_KEY as CIRC_ENABLE_KEY, STATE_KEY as CIRC_STATE_KEY, circulateEnabled, stateText as circulateStateText,
} from './src/circulate.js';
import { ENABLE_KEY as UNCFM_ENABLE_KEY, unconfirmedEnabled } from './src/unconfirmed.js';
import { TABS_KEY, TAB_MODES, TAB_LABELS, hiddenTabs, tabShown, firstShown, toggleTab, visibleTabs, startMode } from './src/tabpick.js';
import { fmtTime, todayStr, buildGrid, canDelete } from './src/parse.js';
import { isFoldedRoom, FOLD_LABEL, sortRooms, setRoomOrder, setRoomFold, movedOrder } from './src/roomorder.js';
import { carLock } from './src/carfind.js';
import { createAttendPanel } from './attendpanel.js';
import { createGongmunPanel } from './gongmunpanel.js';
import { createRndPanel } from './rndpanel.js';
import { createMailPanel } from './mailtrack/index.js';
import { wirePersonalSync } from './src/personalpanel.js';
import { askConsultReceipt, readConsultText, consultBundleDeps } from './src/consultreceipt.js';
import { askMailAsks, askMailReceipt, askMailReply } from './src/mailasks.js';
import { createConsultSend } from './src/consultsend.js';
import { createConsultDocs } from './src/consultdoc.js';
import { createRndGen } from './rndgen/index.js';
import { createGitSync } from './gitsync.js';
import { createGuide, GUIDE_KEY } from './guide/index.js';
import { createDwrBox } from './dwrbox.js';
import { createStdBox } from './stdbox.js';
import { createKtxBox } from './ktxbox.js';
import { createFlightBox } from './flightbox.js';
import { fetchWorkList } from './src/dwrwrite.js';
import { ENABLE_KEY as CAP_ENABLE_KEY, captureEnabled, startPick as startPanelPick, codeOf as panelCode, renderPng as panelPng } from './src/panelcap.js';
import { hrListDocs, hrWorkPlan } from './src/hr.js';
import { PLANS_KEY, loadPlans as readPlans, plansToShow } from './src/plans.js';
import { tripRule, loadStages } from './src/settling.js';
import { tripList } from './src/trip.js';
import { RECIPE } from './src/gmrecipe.js';
import { KINDS as GONGMUN_KINDS } from './src/gongmun.js';
// 행위 층(actions/) — 예약·취소·수정·말로 찾기는 기록(record)을 지어 디스패처로 돈다. 실행기 어댑터는 actions/runners/booking.js.
import { createDispatcher } from './actions/dispatch.js';
import { jumpsOf, paintJumps, flashFocus } from './src/jump.js';
import { ActionError } from './actions/gate.js';
import { resolvePreset } from './actions/preset.js';
import { registerBooking, inputOf, cancelInputOf, handleSpan, LIVE_RECORD_GONE } from './actions/runners/booking.js';
import { registerDwr } from './actions/runners/dwr.js';
import { registerBoard } from './actions/runners/board.js';
import { registerKtx } from './actions/runners/ktx.js';
import { registerFlight } from './actions/runners/flight.js';
import { registerMail } from './actions/runners/mail.js';

const $ = (id) => document.getElementById(id);
const el = {
  date: $('date'), prev: $('prevDay'), next: $('nextDay'), today: $('today'),
  dateLabel: $('dateLabel'), dateWeekday: $('dateWeekday'), roomCount: $('roomCount'),
  region: $('region'), hourStart: $('hourStart'), hourEnd: $('hourEnd'), refresh: $('refresh'),
  status: $('status'), grid: $('grid'),
  booking: $('booking'), pickLabel: $('pickLabel'), clearPick: $('clearPick'),
  title: $('fTitle'), submit: $('submit'), extend: $('extend'), cancelBtn: $('cancelBooking'),
  lblTitle: $('lblTitle'), carFields: $('carFields'), place: $('fPlace'),
  passenger: $('fPassenger'), carWho: $('carWho'), modify: $('modify'), editNote: $('editNote'),
  stamp: $('stamp'), pickList: $('pickList'),
  ask: $('askInput'), askGo: $('askGo'), askNote: $('askNote'), askList: $('askList'),
  apiKey: $('apiKey'), apiKeyState: $('apiKeyState'), cliState: $('cliState'), cliCheck: $('cliCheck'), cliGuide: $('cliGuide'), cliGuideHead: $('cliGuideHead'), bridgeUses: $('bridgeUses'),
  tabAttend: $('tabAttend'), tabGongmun: $('tabGongmun'), tabRnd: $('tabRnd'), tabMail: $('tabMail'), tabRoom: $('tabRoom'), tabCar: $('tabCar'), tabMine: $('tabMine'), appTitle: $('appTitle'),
  openPageInline: $('openPageInline'), scheduleTitle: $('scheduleTitle'), scheduleDate: $('scheduleDate'),
  capture: $('capture'), diagOut: $('diagOut'),
  spanDays: $('spanDays'), spanControl: document.querySelector('.span-control'),
  mineWrap: $('mineWrap'), mineList: $('mineList'), mineEmpty: $('mineEmpty'), myName: $('myName'),
  scanBar: $('scanBar'), scanNote: $('scanNote'), scanFill: $('scanFill'),
  homeCard: $('homeCard'), teamsButton: $('teamsButton'), qualityYearKeep: $('qualityYearKeep'), homeUncfm: $('homeUncfm'),
  docCirculate: $('docCirculate'), docCirculateState: $('docCirculateState'), tabPicks: $('tabPicks'),
  panelCap: $('panelCap'), panelCapture: $('panelCapture'), teamsNotes: $('teamsNotes'), openInTab: $('openInTab'), teamsNotesOn: $('teamsNotesOn'),
  specDomains: $('specDomains'), specKinds: $('specKinds'), specFile: $('specFile'), specPath: $('specPath'), specOut: $('specOut'),
  settingsBox: $('settingsBox'), settingsShortcut: $('settingsShortcut'), settingsTabs: $('settingsTabs'), settingsClose: $('settingsClose'), llmModel: $('llmModel'),
  connTeamsUrl: $('connTeamsUrl'), connTeamsState: $('connTeamsState'), connTeamsCheck: $('connTeamsCheck'),
  connNoteUrl: $('connNoteUrl'), connNoteState: $('connNoteState'), connNoteCheck: $('connNoteCheck'),
  mcpRepo: $('mcpRepo'), mcpDir: $('mcpDir'), mcpState: $('mcpState'), mcpNote: $('mcpNote'), mcpCheck: $('mcpCheck'), mcpInstall: $('mcpInstall'), mcpUpdate: $('mcpUpdate'), mcpStart: $('mcpStart'),
  setNote: $('setNote'), logBox: $('logBox'), logCount: $('logCount'), logOut: $('logOut'),
  logCopy: $('logCopy'), logSave: $('logSave'), logClear: $('logClear'),
};

// picks: 누적 선택. [{ room: 행번호, from: 슬롯, to: 슬롯 }]
const state = { day: null, picks: [], drag: null, loadedAt: 0, timer: null,
  region: null, regions: [], apiKey: '', found: [], cli: false, mode: 'room', extendTarget: null,
  tabsOff: [],   // 설정(보이는 탭)에서 끈 탭의 모드 이름 — src/tabpick.js
  settingsOpen: false, settingsPane: 'general', settingsScroll: 0,   // 설정 화면(머리의 톱니)이 열려 있는가 · 보이는 갈래(일반 general · LLM llm · 연결 conn — settingsPane 에 저장) · 열기 전 스크롤 자리
  specDomain: '', specKey: '',   // 일반 갈래의 행위 명세에서 고른 갈래(attend …)와 파일(_domain·종류) — 저장하지 않는다
  // 다리 확인이 한 번이라도 끝났는지와, 닿지 않았을 때 브라우저가 댄 까닭(연결 지침에 적는다).
  cliChecked: false, cliError: '',
  // 브라우저 글자 뽑기 꾸러미(doctext/browser.js ready())가 있는가 — 다리가 없을 때 첨부를 어디서 읽는지 "다리가 하는 일" 표에 적는다. init 이 느리게 채운다.
  docText: { ok: false, reason: '확인 전' },
  justBooked: [], myName: '', mine: [], editTarget: null, carWho: null,
  foldOpen: false, foundKind: 'room', asking: false,
  roomOrder: [],   // 회의실 이름을 끌어 놓아 정한 줄 차례(저장소 roomOrder) — src/roomorder.js
  roomFold: {},    // 끌어서 타부서 회의실에 넣고 뺀 방: 이름 → 접는가(저장소 roomFold)
  // 현황에 같이 보여줄 근태(출장·휴가 …). HR 에서 읽어 온 것이고, error 는 읽지 못한 까닭이다.
  plans: { items: [], error: '' },
  // 마지막 조회가 로그인 문제로 끝났다. 로그인이 돌아온 신호(eclass 탭 로딩 끝·패널 다시 보임)에 다시 조회한다.
  authFailed: false };

/* ------------------------------------------------------------- 활동 기록 */

const logbook = createLogbook({ storage: chrome.storage.local });

/**
 * 한 일을 기록한다. 기록은 곁다리다 — 실패해도, 느려도 본 작업을 막지 않도록 기다리지 않는다.
 * API 키 같은 비밀은 data 에 넣지 않는다.
 */
function logEvent(kind, ok, text, data, opts = {}) {
  logbook.add(kind, { ok, text, data, ...opts }).then(paintLog, () => {});
  if (CHANGES_SITE.has(kind)) forgetHome();
}

/**
 * 예약이 바뀌었을 수 있는 일. 끝나면 홈의 WORKSPACE 카드가 담아 둔 것을 지운다 — 카드는 그것을 보고 다시 훑는다.
 * 성공·실패를 가리지 않는다. 수정은 취소까지만 되고 멈추기도 해서, 실패해도 사이트는 바뀌어 있을 수 있다.
 */
const CHANGES_SITE = new Set(['reserve', 'cancel', 'extend', 'modify']);

function forgetHome() {
  Promise.resolve().then(() => chrome.storage.local.remove(HOME_CACHE_KEY)).catch(() => {});
}

/** 수정·이어붙이기 결과에서 남길 것만 고른다. record 에는 화면 손잡이 같은 조각이 딸려 온다. */
const modifyOutcome = (r) => (r && {
  stage: r.stage, restored: r.restored, lost: r.lost, uncertain: r.uncertain, message: r.message,
});

/* ------------------------------------------------------------- 행위 디스패처 */

/**
 * 행위 디스패처(actions/) — 예약·취소·수정·말로 찾기는 기록(record)을 지어 여기로 돈다. 근태·공문 패널도 같은 것을 쓴다(deps.actions).
 * 한 번 돌 때마다 활동 기록 한 줄은 디스패처가 남긴다 — 옮긴 자리에서는 run 안의 일을 logEvent 로 따로 적지 않는다.
 * 사람이 누른 핸들러 안에서만 confirmed: record.hash 를 넣는다(조회 행위는 확인 없이 돈다).
 */
// 실행기가 던진 run 은 디스패처가 ctx.text 로 ✕ 줄을 남기고 까닭은 data.result.error 에 둔다 — 전처럼 줄 글에 "— 까닭" 을 잇는다(attendpanel·sendbox 의 단독 래퍼와 같다).
const failedText = (e) => (!e.ok && typeof e.data?.result?.error === 'string' && e.data.result.error ? `${e.text} — ${e.data.result.error}` : e.text);
const actions = createDispatcher({ log: (e) => logEvent(e.kind, e.ok, failedText(e), e.data) });
registerBooking(actions);
// 일일 업무 쓰기(dwr.write — 현황의 일일 업무 카드가 짠 날을 e-Class 에 저장·제출, 2026-10-29). 작성기(뒤 탭)는 카드가 열고 닫는다.
registerDwr(actions);
// 국제표준 올리기(board.standard — 공문 탭의 국제표준 업로드 칸이 표준 PDF 하나마다, 2026-10-30).
registerBoard(actions);
// KTX 시간표 조회(ktx.search — 공식 시간표를 확장 안에서 즉시 검색, 2026-11-07).
registerKtx(actions);
registerFlight(actions);
// 자문 서류 송부(mail.handoff — 메일 탭에서 사람이 확인한 위원의 서류 ZIP 을 행정 담당에게 Teams·쪽지로, 2026-12-19). 메일 탭에는 아래 consultHandoff 로 잇는다.
registerMail(actions);

/** 행위의 사전설정을 채운다 — 저장소·내 이름·오늘·레시피·패널의 ctx(actions/preset.js). 값이 없으면 null 이지만 키는 다 있다. */
const presetFor = (id, ctx = {}) => resolvePreset(actions.entry(id).preset, {
  storage: (keys) => chrome.storage.local.get(keys), me: state.myName, today: todayStr(), recipe: RECIPE, ctx,
});

/* ------------------------------------------------------------- 유틸 */

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

const asDate = (str) => {
  const [year, month, date] = (str || todayStr()).split('-').map(Number);
  return new Date(year, month - 1, date);
};

const ymdOf = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const addDays = (str, n) => {
  const d = asDate(str);
  d.setDate(d.getDate() + n);
  return ymdOf(d);
};

const weekdayOf = (d, style = 'short') =>
  new Intl.DateTimeFormat('ko-KR', { weekday: style }).format(d);

/** "9월 19일 (토)" */
const dayLabel = (str) => {
  const d = asDate(str);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${weekdayOf(d)})`;
};

/** "9/19" */
const shortLabel = (str) => {
  const d = asDate(str);
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

function paintDate() {
  const value = el.date.value || todayStr();
  const day = asDate(value);
  el.dateLabel.textContent = `${day.getMonth() + 1}월 ${day.getDate()}일`;
  el.dateWeekday.textContent = `${day.getFullYear()}년 · ${weekdayOf(day, 'long')}`;
  // 오늘 버튼은 오늘을 보고 있을 때만 파랗게 — 늘 파라면 다른 날도 오늘로 읽힌다
  const onToday = value === todayStr();
  el.today.classList.toggle('on', onToday);
  if (onToday) el.today.setAttribute('aria-current', 'date');
  else el.today.removeAttribute('aria-current');
  paintHeading();
}

/**
 * 현황 제목 옆에 **지금 보고 있는 날짜**를 박아 둔다.
 * 숫자만 있으면 그게 어느 날 것인지 알 수 없고, 회의실 수는 날짜가 바뀌어도 그대로라
 * 화면이 안 따라온 것처럼 보인다.
 */
function paintHeading() {
  const start = el.date.value || todayStr();
  el.scheduleDate.textContent = isMineMode()
    ? `${shortLabel(start)} ~ ${shortLabel(addDays(start, spanDays() - 1))}`
    : dayLabel(start);
}

function setStatus(msg, kind = '') {
  el.status.className = `status ${kind}`;
  el.status.textContent = msg;
}

/** 링크가 필요한 안내에만 쓴다. 넣는 문자열은 이 파일 안에서 만든 것뿐이다. */
function setStatusHtml(html, kind = '') {
  el.status.className = `status ${kind}`;
  el.status.innerHTML = html;
}

const portalLogin = createPortalLogin(chrome, { onAlive: () => recoverAfterLogin(true) });

function openSiteOn(linkId) {
  $(linkId)?.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.tabs.create({ url: PORTAL_HOME_URL });
  });
}

/** 로그인 안내 한 줄. 포털이 풀린 것이면 "다시 로그인", 그 외엔 "eclass 열기". */
function showLogin(err, extra = '') {
  const label = err.portal === 'expired' ? 'eclass 다시 로그인' : 'eclass 열기';
  setStatusHtml(`${escapeHtml(loginNotice(err))}${extra} <a href="#" id="openLogin">${label}</a>`, 'error');
  $('openLogin')?.addEventListener('click', e => {
    e.preventDefault();
    portalLogin.open(err, true);
  });
}

/**
 * 로그인이 돌아온 것 같을 때 다시 조회한다. 실패하면 load 가 authFailed 를 다시 켜 두므로 다음
 * 신호에 또 시도한다. 몰려오는 신호(탭 로딩은 complete 가 여러 번 온다)는 하나로 모은다.
 * 조회가 되면 한 달 훑기도 이어서 한다 — 로그인이 풀린 채 열렸으면 그것도 비어 있다.
 */
let recoverTimer = null;
let loginEpoch = 0;
// 공문 이력은 어느 탭을 보고 있든 본다 — 로그인이 풀려 못 읽은 이력은 공문 탭으로 돌아오기 전에 읽어 둔다(2026-12-24).
const needsRecovery = () => state.authFailed || (isAttend() && attend.authFailed()) || (isMineMode() && state.plans.authError) || gongmun.authFailed();
function recoverAfterLogin(verified = false) {
  clearTimeout(recoverTimer);
  recoverTimer = setTimeout(async () => {
    if (!verified && await portalLogin.check() !== 'alive') return;
    if (!needsRecovery()) return;
    loginEpoch++;
    state.authFailed = false;
    if ($('openLogin')) setStatus('');
    logEvent('auth', true, 'eclass 로그인이 돌아온 신호 — 다시 조회');
    const histLost = gongmun.authFailed();
    await load().catch(() => {});
    // 공문 탭을 보고 있었으면 위 load(공문 탭 다시 그리기)는 이력을 다시 읽지 않는다 — 로그인이 풀려 못 읽은 이력은 여기서 다시 읽는다.
    if (histLost) await gongmun.recoverHist().catch(() => {});
    if (!state.authFailed && !(isAttend() && attend.authFailed())) prefetchMonth();
  }, 800);
}

function shiftDate(days) {
  el.date.value = addDays(el.date.value || todayStr(), days);
  load();
}

const hours = () => ({ start: +el.hourStart.value, end: +el.hourEnd.value });

/** 내 예약에서 훑을 날 수. 기본은 한 달 — 시작할 때 미리 훑어 두는 범위와 같다. */
const spanDays = () => +el.spanDays.value || MONTH_DAYS;

const AUTO_MS = 60_000;

/** 그때 읽은 지 얼마나 됐는지. 캐시로 그린 화면에서도 쓴다. */
function agoText(at) {
  if (!at) return '';
  const sec = Math.floor((Date.now() - at) / 1000);
  if (sec < 15) return '방금';
  if (sec < 60) return `${sec}초 전`;
  if (sec < 3600) return `${Math.floor(sec / 60)}분 전`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}시간 전`;
  return `${Math.floor(sec / 86400)}일 전`;
}

/**
 * 훑어 둔 것을 언제 읽었는지. 훑기는 하루에 한 번이라 '몇 분 전'보다 시각이 낫다.
 * 오늘 것이 아니면 날짜도 붙인다(다시 훑는 동안 잠깐 보이는 어제 것).
 */
function syncText(at) {
  if (!at) return '';
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return ymdOf(d) === todayStr() ? `동기화 ${hm}` : `동기화 ${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/**
 * 마지막으로 조회한 지 얼마나 됐는지. 현황은 금방 낡으므로 눈에 보이게 둔다.
 * 내 예약은 하루에 한 번 훑어 둔 것을 보여주므로, 그 동기화 시각을 적는다.
 */
function paintStamp() {
  const mine = isMineMode();
  el.stamp.textContent = mine ? syncText(state.loadedAt) : agoText(state.loadedAt);
  el.stamp.title = mine && state.loadedAt
    ? `${stamp(state.loadedAt)} 에 읽은 것입니다(가장 오래전에 읽은 날 기준). 하루에 한 번만 훑습니다 — ↻ 를 누르면 다시 훑습니다.`
    : '마지막 조회 시각';
}

/**
 * 자동 갱신. 스위치 없이 늘 돈다 — 현황은 금방 낡고, 꺼 둘 이유가 없었다.
 * 패널이 보이지 않을 때는 서버를 두드리지 않는다.
 */
function applyAuto() {
  clearInterval(state.timer);
  state.timer = setInterval(() => {
    // 내 예약은 하루에 한 번씩 며칠을 훑는다. 60초마다 자동으로 돌릴 일이 아니다.
    // 근태 탭도 같다 — 신청 내역은 올리거나 ↻ 를 누를 때만 다시 읽는다. 공문 탭은 사이트에서 읽을 것이 없다.
    if (document.hidden || el.refresh.disabled || isMineMode() || isPanelTab()) return;
    // 고르는 중이거나 회의주제를 쓰는 중이면 건드리지 않는다.
    // 새로 고치면 선택이 지워져서, 폼을 채우는 사이에 고른 게 날아간다.
    if (state.picks.length || state.drag) return;
    // 예약·취소·수정이 되지 않은 까닭과 "사이트에서 확인" 이 서 있으면 둔다. 새로 읽으면 그 말이 건수로 덮인다.
    if ($('openSite')) return;
    if ([el.title, el.place, el.passenger].some((input) => document.activeElement === input && input.value.trim())) return;
    load();
  }, AUTO_MS);
}

/* ------------------------------------------------------------- 렌더 */

function render(day) {
  const { grid } = day;
  // 배지는 **그날 예약 건수**다. 회의실 수는 날짜가 바뀌어도 그대로라 배지로는 쓸모가 없다.
  const what = isCar() ? '이용' : '예약';
  if (day.confident) {
    el.roomCount.textContent = String(day.reservations.length);
    el.roomCount.title = `${dayLabel(day.date)} ${what} ${day.reservations.length}건`;
  } else {
    el.roomCount.textContent = '?';
    el.roomCount.title = `${dayLabel(day.date)} — ${what} 건수를 확인하지 못했습니다`;
  }
  if (!grid.length) {
    const { noun } = currentRunner();
    el.grid.innerHTML = `<p class="hint">${noun} 정보를 찾지 못했습니다. 아래 “설정 → 페이지 구조 캡처”를 실행해 주세요.</p>`;
    return;
  }

  const head = grid[0].slots
    .map((s) => `<th class="hour" scope="col">${String(Math.floor(s.start / 60)).padStart(2, '0')}</th>`)
    .join('');

  const tipFor = (s, shut) => {
    const span = `${fmtTime(s.start)}~${fmtTime(s.end)}`;
    if (s.state === 'busy') return `${span} · 사용 중${s.by ? ` · ${s.by}` : ''}${s.fresh ? ' (방금 예약함)' : s.mine ? ' (내 예약)' : ''}`;
    if (s.state === 'unknown') return `${span} · 확인 불가 (예약 여부를 읽지 못했습니다)`;
    if (shut) return `${span} · ${shut}`;
    return `${span} 예약 가능`;
  };

  // 접어 둔 방은 줄을 **지우지 않고 감춘다.** 줄 번호(ri)가 선택의 열쇠라서
  // 빼 버리면 눌러 둔 칸이 다른 방으로 옮겨간다. 차량 표에는 접을 것이 없다.
  const folded = grid.map((row) => !isCar() && isFoldedRoom(row.room));

  const rows = grid.map((row, ri) => {
    const r = row.room;
    // 사이트가 이 사람에게 신청을 막은 차량(임원용·사전 협의 차량)은 비어 있어도 잠그고 까닭을 적는다 — 다 적고 보낼 때에야 안 된다고 하지 않게. 말과 꼴은 근태 폼의 차량 조회와 같다.
    const lock = r.blocked ? carLock(r, '') : '';
    const cells = row.slots.map((s, si) => {
      const tip = tipFor(s, lock && `${lock} — ${r.blocked}`);
      const mine = `${s.mine ? ' mine' : ''}${s.fresh ? ' fresh' : ''}`;
      const look = lock && s.state === 'free' ? 'locked' : s.state;
      const interactive = look === 'free' ? ' tabindex="0" role="button" aria-pressed="false"' : '';
      return `<td class="slot ${look}${mine}" data-r="${ri}" data-s="${si}" title="${escapeHtml(tip)}"` +
        ` aria-label="${escapeHtml(`${r.name} · ${tip}`)}"${interactive}><span class="slot-fill" aria-hidden="true"></span></td>`;
    }).join('');
    const name = (r.label || r.name).replace(/\s*\(\s*\d+\s*층\s*\)\s*$/, '');
    const meta = [r.floor != null ? `<span>${escapeHtml(r.floor)}층</span>` : '',
      r.seats ? `<span class="seats">${escapeHtml(r.seats)}석</span>` : '',
      lock ? `<span class="lock">${escapeHtml(lock)}</span>` : ''].filter(Boolean).join('<span aria-hidden="true">·</span>');
    // 회의실 이름은 끌어서 줄 차례를 바꾸는 손잡이다(Alt+↑↓ 도 같다). 차량 차례는 사이트 그대로.
    const handle = isCar() ? '' : ` data-r="${ri}" draggable="true" tabindex="0"`;
    const tipName = isCar() ? `${r.name}${lock && ` — ${r.blocked}`}` : `${r.name} — 끌어서 차례 바꾸기(Alt+↑↓)`;
    return `<tr${folded[ri] ? ' class="folded"' : lock ? ' class="locked"' : ''}><th class="room" scope="row"${handle} title="${escapeHtml(tipName)}"><span class="rname">${escapeHtml(name)}</span>` +
      (meta ? `<span class="room-meta">${meta}</span>` : '') + `</th>${cells}</tr>`;
  });

  // 접힌 무리(타부서 회의실) 바로 앞에 펼침 손잡이를 끼운다. 정렬이 접는 방을 맨 아래로 몰아 두므로
  // 손잡이 하나면 된다. 무리가 비어도 줄은 두고 감춘다 — 회의실 이름을 끄는 동안 넣을 곳으로 드러난다.
  if (!isCar()) {
    const foldFrom = folded.indexOf(true);
    const count = folded.filter(Boolean).length;
    rows.splice(foldFrom >= 0 ? foldFrom : rows.length, 0,
      `<tr class="fold-row${count ? '' : ' empty'}"><td class="fold-cell" colspan="${1 + grid[0].slots.length}">` +
      `<button type="button" id="foldToggle" class="fold-toggle" aria-expanded="${state.foldOpen}"` +
      ` title="눌러서 펼치거나 접습니다 · 회의실 이름을 끌어 여기 놓으면 넣습니다"><span class="fold-caret" aria-hidden="true">` +
      `<svg viewBox="0 0 24 24"><path d="m8 10 4 4 4-4"/></svg></span>` +
      `<span class="fold-names">${escapeHtml(FOLD_LABEL)}</span>` +
      `<span class="fold-count">${count}곳</span></button></td></tr>`);
  }
  const body = rows.join('');

  const mineCount = day.reservations.filter((r) => r.mine).length;

  el.grid.innerHTML =
    `<div class="table-scroll"><table class="grid${state.foldOpen ? ' show-folded' : ''}"><caption class="sr-only">${escapeHtml(day.date)} 회의실별 예약 현황. 예약 가능한 시간을 선택해 주세요.</caption>` +
    `<thead><tr><th class="room" scope="col">${currentRunner().noun}</th>${head}</tr></thead><tbody>${body}</tbody></table></div>` +
    (day.confident
      ? '<div class="legend"><span><i class="f"></i>예약 가능</span><span><i class="b"></i>사용 중</span>' +
        `<span><i class="m"></i>내 예약 ${mineCount}건</span></div>`
      : '<div class="legend"><span><i class="u"></i>확인 불가</span>' +
        '<span><i class="b"></i>사용 중(읽힌 것만)</span></div>');

  const table = el.grid.querySelector('table.grid');
  table.style.minWidth = `${150 + grid[0].slots.length * 23}px`;

  // 접기는 화면에만 있는 상태다. 다시 그리지 않고 표에 자국만 바꾼다 —
  // 자동 갱신이 돌 때마다 도로 접히면 눌러 둔 뜻이 사라진다.
  const foldBtn = el.grid.querySelector('#foldToggle');
  foldBtn?.addEventListener('click', () => {
    state.foldOpen = !state.foldOpen;
    chrome.storage.local.set({ foldOpen: state.foldOpen });
    table.classList.toggle('show-folded', state.foldOpen);
    foldBtn.setAttribute('aria-expanded', String(state.foldOpen));
  });

  attachDrag();
  if (!isCar()) attachRoomMove(table, folded);
  paintPicks();
}

/**
 * 회의실 이름을 끌어 놓아 줄 차례를 바꾸고, 타부서 회의실(접힌 무리)에 넣고 뺀다.
 * 접힌 줄에 놓으면 넣고 바깥 줄에 놓으면 뺀다. 손잡이 줄에 놓으면 무리 맨 앞에 넣는다(접혀 있어도).
 */
function attachRoomMove(table, folded) {
  const rowOf = (t) => (t instanceof Element ? t.closest('tbody tr') : null);
  // 손잡이 줄의 자리 — 접힌 무리의 첫 줄 번호(비었으면 맨 끝)
  const foldAt = folded.includes(true) ? folded.indexOf(true) : folded.length;
  let from = -1;
  const unmark = () => table.querySelectorAll('.drop-before, .drop-after, .drop-into')
    .forEach((n) => n.classList.remove('drop-before', 'drop-after', 'drop-into'));

  /** 놓을 곳: { to: 옮긴 뒤 줄 번호, fold: 접는가, after: 그 줄 뒤인가 }. 놓을 수 없으면 null. */
  const target = (e) => {
    const tr = rowOf(e.target);
    if (from < 0 || !tr) return null;
    if (tr.classList.contains('fold-row')) return { tr, to: from < foldAt ? foldAt - 1 : foldAt, fold: true };
    const th = tr.querySelector('th.room[data-r]');
    if (!th) return null;
    const t = +th.dataset.r;
    // 줄의 아래쪽 절반이면 그 줄 뒤, 위쪽이면 앞. 끌던 줄을 빼고 나면 뒤쪽 자리가 하나씩 당겨진다.
    const box = tr.getBoundingClientRect();
    const after = e.clientY > box.top + box.height / 2;
    const slot = t + (after ? 1 : 0);
    return { tr, to: slot > from ? slot - 1 : slot, fold: folded[t], after };
  };

  table.addEventListener('dragstart', (e) => {
    // 잡는 곳은 이름 칸뿐이다. 놓는 곳은 그 줄 어디든 된다.
    const th = e.target instanceof Element ? e.target.closest('th.room[data-r]') : null;
    if (!th) return;
    from = +th.dataset.r;
    e.dataTransfer.effectAllowed = 'move';
    th.parentElement.classList.add('dragging');
    table.classList.add('room-dragging');   // 비어 있는 손잡이 줄도 넣을 곳으로 드러낸다
  });
  table.addEventListener('dragover', (e) => {
    const hit = target(e);
    if (!hit) return;
    e.preventDefault();
    unmark();
    if (hit.tr.classList.contains('fold-row')) hit.tr.classList.add('drop-into');
    else if (hit.to !== from || hit.fold !== folded[from]) hit.tr.classList.add(hit.after ? 'drop-after' : 'drop-before');
  });
  table.addEventListener('drop', (e) => {
    const hit = target(e);
    if (!hit) return;
    e.preventDefault();
    const at = from;
    from = -1;
    moveRoom(at, hit.to, hit.fold);
  });
  table.addEventListener('dragend', () => {
    from = -1;
    unmark();
    table.querySelector('.dragging')?.classList.remove('dragging');
    table.classList.remove('room-dragging');
  });

  table.addEventListener('keydown', (e) => {
    const th = e.target instanceof Element ? e.target.closest('th.room[data-r]') : null;
    if (!th || !e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const at = +th.dataset.r;
    const down = e.key === 'ArrowDown';
    let to = at + (down ? 1 : -1);
    let fold = folded[at];
    // 접힌 무리의 경계를 넘으면 자리는 그대로 두고 넣고 빼기만 한다(바깥 맨 끝 ↔ 무리 맨 앞)
    if (down && at === foldAt - 1) [to, fold] = [at, true];
    else if (!down && at === foldAt) [to, fold] = [at, false];
    else if (to < 0 || to >= folded.length) return;
    moveRoom(at, to, fold);
    // 접힌 채로 무리에 넣었으면 그 줄은 감춰져 있다 — 손잡이로 간다
    const next = fold && !state.foldOpen ? '#foldToggle' : `th.room[data-r="${to}"]`;
    el.grid.querySelector(next)?.focus();
  });
}

/** 줄 하나를 옮기고(타부서 회의실에 넣고 빼기도) 저장한다. 다른 창의 패널은 저장소 변경을 받아 따라 세운다. */
function moveRoom(from, to, fold) {
  const grid = state.day?.grid;
  const room = grid?.[from]?.room;
  if (!room) return;
  const refold = fold !== isFoldedRoom(room);
  if (from === to && !refold) return;
  state.roomOrder = movedOrder(grid.map((g) => g.room.name), from, to);
  setRoomOrder(state.roomOrder);
  const save = { roomOrder: state.roomOrder };
  if (refold) {
    state.roomFold = { ...state.roomFold, [room.name]: fold };
    setRoomFold(state.roomFold);
    save.roomFold = state.roomFold;
  }
  chrome.storage.local.set(save);
  regridRooms();
}

/**
 * 지금 차례로 보고 있는 격자를 다시 세운다. 고른 칸은 방 이름으로 따라간다 — 줄 번호가 선택의 열쇠다.
 * 줄은 새로 만들지 않고 자리만 옮긴다(방금 예약한 표시 같은 것이 줄에 묻어 있다).
 */
function regridRooms() {
  const day = state.day;
  if (!day?.grid?.length || state.mode !== 'room') return;
  const picked = state.picks.map((p) => ({ p, name: day.grid[p.room]?.room.name }));
  const rows = new Map(day.grid.map((g) => [g.room.name, g]));
  day.rooms = sortRooms(day.rooms);
  day.grid = day.rooms.map((r) => rows.get(r.name)).filter(Boolean);
  state.picks = picked
    .map(({ p, name }) => ({ ...p, room: day.grid.findIndex((g) => g.room.name === name) }))
    .filter((p) => p.room >= 0);
  state.drag = null;
  render(day);
}

/** 같은 회의실에서 겹치거나 맞붙은 선택은 하나로 합친다. */
function normalizePicks() {
  const byRoom = new Map();
  for (const p of state.picks) {
    if (!byRoom.has(p.room)) byRoom.set(p.room, []);
    byRoom.get(p.room).push({ ...p });
  }

  const out = [];
  for (const [room, list] of byRoom) {
    list.sort((a, b) => a.from - b.from);
    let cur = list[0];
    for (const p of list.slice(1)) {
      if (p.from <= cur.to + 1) cur.to = Math.max(cur.to, p.to);
      else { out.push(cur); cur = p; }
    }
    out.push(cur);
    void room;
  }

  out.sort((a, b) => a.room - b.room || a.from - b.from);
  state.picks = out;
}

/**
 * 선택 하나를 사이트에 보낼 예약 한 건으로 바꾼다.
 *
 * 회의실과 차량은 보내는 값이 다르다. 무엇을 보내는지는 그 종류의 실행자(src/runners.js)가 정하고,
 * 여기서는 화면에서 읽은 값(고른 칸·입력칸)만 넘긴다.
 */
function pickToPayload(run, p, title) {
  const row = state.day.grid[p.room];
  return run.payload({
    row: row.room,
    date: state.day.date,
    region: state.day.region,
    start: fmtTime(row.slots[p.from].start),
    end: fmtTime(row.slots[p.to].end),
    title,
    place: el.place.value.trim(),
    passenger: el.passenger.value.trim(),
  });
}

/**
 * 지금 보고 있는 탭의 실행자(회의실 또는 차량). 예약·취소·수정은 **시작할 때 한 번** 집어서 끝까지 그것만 쓴다
 * — 도는 중에 탭을 옮겨도 남은 단계가 다른 종류의 사이트로 가지 않는다.
 */
const currentRunner = () => (isCar() ? RUNNERS.car : RUNNERS.room);

/**
 * 기록을 짓다 관문(actions/gate.js)이 막은 까닭을 상태줄에 적고 그 칸에 손을 놓는다.
 * 비어 있으면 안 되는 칸(회의실은 회의주제, 차량은 행선지 — 그 종류의 실행자가 정한다)은 예전 missingInput 과 같은 말·초점이고,
 * 그 밖의 까닭(글자 수·시각 차례)은 관문의 말 그대로다.
 */
function sayBuildError(run, err, title, why = '') {
  const miss = run.missing({ title, place: el.place.value.trim() });
  if (!miss) {
    setStatus(Array.isArray(err?.problems) ? err.problems.join(', ') : err?.message || String(err), 'error');
    // 어디가 비었는지 아는 것(관문의 missing)은 그 자리로 가는 단추를 상태줄 끝에 세운다.
    paintJumps(el.status, jumpsOf(err, err?.action && actions.has(err.action) ? actions.entry(err.action) : null, JUMPS));
    return;
  }
  setStatus(why && miss.field === 'place' ? `행선지를 입력하세요. ${why}` : miss.message, 'error');
  (miss.field === 'place' ? el.place : el.title).focus();
}

/**
 * 일이 도는 동안 다시 읽은 화면. 그 일의 실행자와 같은 탭을 아직 보고 있을 때만 화면 상태(state.day)에 얹는다
 * — 탭을 옮겼으면 그 탭의 현황을 다른 종류의 것으로 덮지 않는다.
 */
async function reloadFor(run, date, region = state.region) {
  const day = await run.loadDay(date, hours(), region);
  if (currentRunner() === run && !isMineMode() && !isPanelTab()) state.day = day;
  return day;
}

function paintPicks() {
  // 화면이 짧아져 위로 당겨지면(× 로 빼기, 타부서 회의실 접기) 크롬은 옛 자리를 붙들어 두었다가, 다음 칸을 눌러 카드가 서거나 길어지는 순간 그리로 되돌린다
  // — 누른 칸이 손끝에서 달아나 끌어도 한 칸만 골라진다. 실제로 움직이면 놓으므로, 카드를 그리기 전에 1px 갔다 온다.
  const at = window.scrollY;
  if (at > 0 && state.picks.length) { window.scrollTo({ top: at - 1 }); window.scrollTo({ top: at }); }

  for (const td of el.grid.querySelectorAll('td.slot')) {
    td.classList.remove('picked');
    if (td.classList.contains('free')) td.setAttribute('aria-pressed', 'false');
  }

  if (!state.picks.length) {
    el.booking.classList.add('hidden');
    el.pickList.innerHTML = '';
    return;
  }

  for (const p of state.picks) {
    for (let s = p.from; s <= p.to; s++) {
      const td = el.grid.querySelector(`td.slot[data-r="${p.room}"][data-s="${s}"]`);
      td?.classList.add('picked');
      td?.setAttribute('aria-pressed', 'true');
    }
  }

  const cancels = state.picks.filter((p) => p.kind === 'cancel');
  const books = state.picks.filter((p) => p.kind !== 'cancel');

  el.pickLabel.textContent = cancels.length && !books.length
    ? `취소할 예약 ${cancels.length}건`
    : `선택 ${books.length}건`;

  el.pickList.innerHTML = state.picks.map((p, i) => {
    const row = state.day.grid[p.room];
    const time = `${fmtTime(row.slots[p.from].start)}~${fmtTime(row.slots[p.to].end)}`;
    const name = row.room.label || row.room.name;
    const cancel = p.kind === 'cancel';
    return `<li data-i="${i}"${cancel ? ' class="cancel"' : ''}>` +
      `<span class="pk-mark" data-mark>${cancel ? '✕' : ''}</span>` +
      `<span class="pk-room" title="${escapeHtml(row.room.name)}">${escapeHtml(name)}` +
      `${cancel && p.record?.title ? ` · ${escapeHtml(p.record.title)}` : ''}</span>` +
      `<span class="pk-time">${time}</span>` +
      `<button class="pk-del" data-del="${i}" title="빼기">×</button></li>`;
  }).join('');

  paintActions(books, cancels);
  el.booking.classList.remove('hidden');
}

/**
 * 고른 것에 맞춰 버튼을 바꾼다.
 *
 * 예약과 취소가 섞이면 **예약이 이긴다**(취소 선택은 애초에 들어오지 못하게 막는다).
 * 내 예약에 맞닿은 빈 칸 하나만 골랐으면 연장하기를 함께 보여준다.
 */
function paintActions(books, cancels) {
  const onlyCancel = cancels.length > 0 && books.length === 0;

  el.cancelBtn.classList.toggle('hidden', !onlyCancel);
  el.submit.classList.toggle('hidden', onlyCancel);
  el.title.hidden = onlyCancel;
  document.querySelector('label[for="fTitle"]')?.toggleAttribute('hidden', onlyCancel);
  el.carFields.classList.toggle('hidden', onlyCancel || !isCar());

  if (onlyCancel) {
    el.extend.classList.add('hidden');
    el.modify.classList.add('hidden');
    el.cancelBtn.textContent = cancels.length > 1 ? `${cancels.length}건 취소하기` : '취소하기';
    return;
  }

  el.submit.textContent = books.length > 1 ? `${books.length}건 예약하기` : '예약하기';

  // 수정 중이면 예약이 아니라 수정이다. 한 건만 고른 상태에서만 뜻이 있다
  // — 두 칸을 고르면 어느 쪽으로 옮기라는 것인지 알 수 없다.
  const editing = !!state.editTarget && books.length === 1;
  el.modify.classList.toggle('hidden', !editing);
  el.submit.classList.toggle('hidden', editing);
  if (editing) {
    const row = state.day.grid[books[0].room];
    const from = row.slots[books[0].from].start;
    const to = row.slots[books[0].to].end;
    el.modify.textContent = `${fmtTime(from)}~${fmtTime(to)} 로 수정`;
    el.modify.title = '기존 예약을 취소하고 이 시간으로 다시 넣습니다';
    el.extend.classList.add('hidden');
    return;
  }

  // 연장은 한 건만 골랐을 때, 그리고 그 옆이 내 예약일 때만 뜻이 있다
  const target = books.length === 1 ? extendTargetFor(books[0]) : null;
  state.extendTarget = target;
  el.extend.classList.toggle('hidden', !target);
  if (target) {
    const from = Math.min(target.start, state.day.grid[books[0].room].slots[books[0].from].start);
    const to = Math.max(target.end, state.day.grid[books[0].room].slots[books[0].to].end);
    el.extend.textContent = `${fmtTime(from)}~${fmtTime(to)} 로 이어붙이기`;
    el.extend.title = '기존 예약을 취소하고 합친 시간으로 다시 예약합니다';
  }
}

/** 선택 범위 안에 사용 중인 칸이 없어야 한다. */
function rangeIsFree(roomIdx, from, to) {
  const slots = state.day.grid[roomIdx].slots;
  for (let i = from; i <= to; i++) if (slots[i].state !== 'free') return false;
  return true;
}

/** 이미 선택된 칸이면 그 선택의 인덱스를 준다. */
function pickAt(room, slot) {
  return state.picks.findIndex((p) => p.room === room && slot >= p.from && slot <= p.to);
}

/** 그 칸을 덮고 있는 내 예약을 찾는다. */
function myRecordAt(room, slot) {
  const row = state.day?.grid[room];
  const s = row?.slots[slot];
  if (!row || !s || !s.mine) return null;
  return state.day.reservations.find((r) =>
    (r.room === row.room.name || r.room === row.room.value) &&
    r.mine && r.start < s.end && r.end > s.start) || null;
}

/** 취소 선택을 넣는다. 예약 선택이 있으면 예약이 이긴다. */
function addCancelPick(room, rec) {
  if (state.picks.some((p) => p.kind !== 'cancel')) {
    setStatus('예약 선택이 있어 취소는 함께 고를 수 없습니다. 선택을 지우고 다시 누르세요.', 'error');
    return;
  }
  const slots = state.day.grid[room].slots;
  const from = slots.findIndex((sl) => sl.end > rec.start);
  let to = -1;
  for (let i = 0; i < slots.length; i++) if (slots[i].start < rec.end) to = i;
  if (from < 0 || to < 0) return;

  if (state.picks.some((p) => p.kind === 'cancel' && p.record === rec)) return;
  state.picks.push({ room, from, to, kind: 'cancel', record: rec });
  paintPicks();
}

/**
 * 고른 범위가 내 예약과 맞닿아 있으면 그 예약을 준다(연장 대상).
 * 이어붙이기를 지원하지 않는 종류(차량)에는 대상이 없다 — 버튼도 뜨지 않는다.
 */
function extendTargetFor(pick) {
  if (!currentRunner().extend) return null;
  const row = state.day?.grid[pick.room];
  if (!row) return null;
  const startMin = row.slots[pick.from].start;
  const endMin = row.slots[pick.to].end;
  return state.day.reservations.find((r) =>
    r.mine && (r.room === row.room.name || r.room === row.room.value) &&
    (r.end === startMin || r.start === endMin)) || null;
}

/**
 * 못 고르는 칸을 눌렀을 때 이유를 말해준다.
 * 아무 반응이 없으면 고장난 줄 안다 — 실제로 그렇게 보였다.
 */
function explainBlocked(room, slot) {
  const s = state.day?.grid[room]?.slots[slot];
  if (!s) return;

  if (s.state === 'unknown') {
    setStatus('이 칸은 예약 여부를 읽지 못해 고를 수 없습니다.', 'error');
    return;
  }
  const { blocked } = state.day.grid[room].room;
  if (blocked && s.state === 'free') {
    setStatus(`사이트가 이 차량의 신청을 막고 있습니다 — ${blocked}`, 'error');
    return;
  }
  if (s.mine) {
    // 사이트에 수정 기능이 따로 있고, 우리는 이어 붙이는 쪽을 안내한다
    const free = nextFreeAfter(room, slot);
    setStatus(
      free
        ? `이미 내 예약입니다. 시간을 늘리려면 옆의 빈 칸(${fmtTime(free.start)}~)을 고르세요. `
          + '시간을 옮기려면 현황 탭에서 수정을 누르세요.'
        : '이미 내 예약입니다. 시간을 옮기려면 현황 탭에서 수정을 누르세요.',
      'error',
    );
    return;
  }
  setStatus(`이미 사용 중입니다${s.by ? ` · ${s.by}` : ''}.`, 'error');
}

/** 그 칸 뒤로 가장 가까운 빈 칸. */
function nextFreeAfter(room, slot) {
  const slots = state.day?.grid[room]?.slots || [];
  for (let i = slot + 1; i < slots.length; i++) {
    if (slots[i].state === 'free') return slots[i];
    if (slots[i].state === 'busy') break;
  }
  for (let i = slot - 1; i >= 0; i--) {
    if (slots[i].state === 'free') return slots[i];
    if (slots[i].state === 'busy') break;
  }
  return null;
}

/**
 * 칸을 누르고 있는 동안은 세로 막대를 지금 있는 대로 둔다(없으면 없는 대로). 카드가 서며 막대가 새로 생기면 폭이 줄어 표가 밀린다
 * — 끌어도 한 칸만 골라지거나, 누르기만 했는데 옆 칸까지 골라진다. 손을 떼면 푼다.
 */
function holdBar(on) {
  const page = document.documentElement;
  page.style.overflowY = !on ? '' : page.scrollHeight > page.clientHeight ? 'scroll' : 'hidden';
}

function attachDrag() {
  const table = el.grid.querySelector('table.grid');
  if (!table) return;

  const cellOf = (t) => (t instanceof HTMLElement ? t.closest('td.slot') : null);

  table.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || !state.day || el.grid.getAttribute('aria-busy') === 'true') return;
    const td = cellOf(e.target);
    if (!td) return;
    const room = +td.dataset.r;
    const slot = +td.dataset.s;

    // 이미 고른 칸을 다시 누르면 그 건을 뺀다
    const existing = pickAt(room, slot);
    if (existing >= 0) {
      e.preventDefault();
      state.picks.splice(existing, 1);
      paintPicks();
      return;
    }

    if (!td.classList.contains('free')) {
      // 내 예약을 누르면 취소 대상으로 고른다
      const rec = myRecordAt(room, slot);
      if (rec) {
        e.preventDefault();
        addCancelPick(room, rec);
        return;
      }
      explainBlocked(room, slot);
      return;
    }
    e.preventDefault();

    // 예약 선택이 들어오면 취소 선택은 덮어쓴다
    state.picks = state.picks.filter((p) => p.kind !== 'cancel');
    state.picks.push({ room, from: slot, to: slot, kind: 'book' });
    state.drag = { room, anchor: slot, idx: state.picks.length - 1 };
    holdBar(true);
    paintPicks();
  });

  table.addEventListener('mouseover', (e) => {
    if (!state.drag) return;
    const td = cellOf(e.target);
    if (!td || +td.dataset.r !== state.drag.room) return;

    const slot = +td.dataset.s;
    const from = Math.min(state.drag.anchor, slot);
    const to = Math.max(state.drag.anchor, slot);
    if (!rangeIsFree(state.drag.room, from, to)) return;

    state.picks[state.drag.idx] = { room: state.drag.room, from, to };
    paintPicks();
  });

  table.addEventListener('keydown', (e) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || e.repeat || !state.day || el.grid.getAttribute('aria-busy') === 'true') return;
    const td = cellOf(e.target);
    if (!td?.classList.contains('free')) return;
    e.preventDefault();
    state.drag = null;
    const room = +td.dataset.r;
    const slot = +td.dataset.s;
    const existing = pickAt(room, slot);
    if (existing >= 0) {
      const [pick] = state.picks.splice(existing, 1);
      if (pick.from < slot) state.picks.push({ room, from: pick.from, to: slot - 1 });
      if (slot < pick.to) state.picks.push({ room, from: slot + 1, to: pick.to });
    } else {
      state.picks = state.picks.filter((p) => p.kind !== 'cancel');   // 마우스로 고를 때와 같다 — 예약 선택이 취소 선택을 덮는다
      state.picks.push({ room, from: slot, to: slot });
    }
    normalizePicks();
    paintPicks();
  });
}

/** 선택 목록의 빼기 버튼. */
function attachPickList() {
  el.pickList.addEventListener('click', (e) => {
    const btn = e.target instanceof HTMLElement ? e.target.closest('[data-del]') : null;
    if (!btn) return;
    state.picks.splice(+btn.dataset.del, 1);
    paintPicks();
  });
}

/* --------------------------------------------- 한 달 미리 훑기 (세 탭 공용) */

/**
 * **오늘부터 한 달**을 하루에 한 번 훑어 여기에 담는다.
 * 회의실·차량·내 예약 세 탭이 모두 이 한 벌을 본다 — 패널을 열거나 탭을 옮기거나 날짜를 넘길 때마다
 * 느린 사이트를 다시 두드리지 않는다. 저장소에도 적어 두므로 패널을 닫았다 열어도 오늘 읽은 것은 남는다.
 * 다시 읽는 것은 날이 바뀌었을 때, 예약·취소로 그 날을 버렸을 때, ↻ 를 눌렀을 때뿐이다.
 *
 * 담긴 값에는 읽은 시각이 붙는다. 캐시로 그린 화면에는 **언제 읽은 것인지** 같이 적는다.
 * 묵은 현황을 지금 것처럼 보여주면 이미 찬 칸을 "예약 가능"으로 칠하게 된다.
 */
const store = createDayStore({ storage: chrome.storage.local });

/**
 * 지역별 회의실 목록.
 *
 * 예약 목록에는 전 지역 것이 다 들어 있지만 **방 목록은 지역마다 다르다.** 훑기는 한 지역으로만
 * 돌기 때문에, 지역을 바꾸면 담아 둔 예약은 그대로 쓰면서 방 목록만 여기서 꺼내 쓴다.
 * 그 지역을 한 번이라도 열어 봤으면 한 달치가 통째로 다시 살아난다.
 */
const roomsByRegion = new Map();

/** 하루가 담길 때마다 알린다. 내 예약 목록이 훑는 대로 차오르게 하는 데 쓴다. */
const scanWatchers = new Set();
function onScanDay(fn) {
  scanWatchers.add(fn);
  return () => scanWatchers.delete(fn);
}

/** 지금 도는 훑기. 한 번에 하나만 돈다 — 둘이 겹치면 같은 날을 두 번 읽는다. */
let scanning = null;

/** 훑는 차례. 종류마다 한 바퀴씩 돈다. */
const SCAN_RUNNERS = Object.values(RUNNERS);

/** 진행 막대에 보여줄 것. 회의실·차량 두 바퀴를 한 줄로 합쳐 센다. */
const scanView = { on: false, label: '', phase: 0, i: 0, n: 0, date: '', at: 0, range: '' };

/** 시작할 때 미리 훑는 범위. 오늘부터 한 달. */
const monthDates = () => datesFrom(todayStr(), MONTH_DAYS);

function paintScanBar() {
  const { on, label, phase, i, n, date, at, range } = scanView;
  el.scanBar.classList.toggle('hidden', !on && !at);
  el.scanBar.classList.toggle('done', !on);

  if (on) {
    el.scanNote.textContent = `${label} ${i}/${n}${date ? ` · ${shortLabel(date)}` : ''}`;
    el.scanBar.title = date ? `${date} 읽는 중` : '한 달치를 미리 읽어 둡니다';
    const done = n ? (phase * n + i) / (n * SCAN_RUNNERS.length) : 0;
    el.scanFill.style.width = `${Math.round(done * 100)}%`;
    return;
  }
  if (at) {
    // 막대는 한 달 몫을 말한다. 방금 훑은 것이 예약·취소로 버린 하루뿐이어도, 한 달이 다 담겨 있으면
    // 그 한 달과 그중 가장 오래전에 읽은 시각을 적는다.
    const month = monthDates();
    const whole = store.covers(month);
    const since = (whole && store.oldest(month)) || at;
    const shown = whole ? `${shortLabel(month[0])}~${shortLabel(month[month.length - 1])}` : range;
    el.scanNote.textContent = `한 달 준비됨 · ${shown} · ${syncText(since)}`;
    el.scanBar.title = `${agoText(since)} 읽어 둔 것입니다. 하루에 한 번만 훑습니다 — 누르면 다시 훑습니다.`;
    el.scanFill.style.width = '100%';
  }
}

/**
 * 날짜들을 실제로 훑어 캐시에 담는다. 회의실 한 바퀴, 차량 한 바퀴.
 * 한쪽이 실패해도 다른 쪽은 계속한다 — 부르는 쪽이 무엇이 빠졌는지 말할 수 있어야 한다.
 */
async function runScan(dates) {
  const failed = [];
  let authError = null;

  const feed = (day) => {
    store.put(day);
    if (day.kind === 'room' && day.region && day.rooms?.length) roomsByRegion.set(day.region, day.rooms);
    for (const watch of [...scanWatchers]) {
      try { watch(day); } catch { /* 화면 문제로 훑기를 멈추지는 않는다 */ }
    }
  };

  scanView.on = true;
  scanView.n = dates.length;
  scanView.range = `${shortLabel(dates[0])}~${shortLabel(dates[dates.length - 1])}`;

  const phase = async (idx, label, fn) => {
    scanView.phase = idx;
    scanView.label = label;
    scanView.i = 0;
    paintScanBar();
    try {
      await fn((date, i, n) => {
        scanView.date = date;
        scanView.i = i;
        scanView.n = n;
        paintScanBar();
      });
    } catch (err) {
      if (err instanceof AuthError) authError = err;
      failed.push(`${label} 훑기 실패: ${err.message}`);
    }
  };

  try {
    // 회의실 방 목록은 지역마다 다르다. 보고 있는 지역으로 훑어야 격자를 캐시로 그릴 수 있다(차량은 지역을 보지 않는다).
    for (const [idx, run] of SCAN_RUNNERS.entries()) {
      await phase(idx, run.noun, (p) => run.scanDays(dates, p, { region: state.region, onDay: feed }));
    }
  } finally {
    scanView.on = false;
    scanView.at = Date.now();
    paintScanBar();
  }
  // 훑기를 기다리는 쪽이 여럿일 수 있어 실패는 여기서 한 번만 남긴다.
  if (failed.length) {
    logEvent('scan', false, failed.join(' · '), { range: scanView.range, days: dates.length, auth: !!authError });
  }
  return { failed, authError };
}

/**
 * 그 날짜들이 캐시에 신선하게 담기도록 한다. 이미 담겨 있으면 아무것도 하지 않는다.
 *
 * 훑기는 한 번에 하나만 돈다. 이미 도는 게 있으면 그것이 채워 주기를 기다렸다가
 * **그래도 빈 날만** 다시 훑는다(탭을 옮기거나 기간을 늘렸을 때).
 */
async function ensureDays(dates, { force = false } = {}) {
  const empty = { failed: [], authError: null };
  if (force) store.drop(dates);

  // 이전 훑기의 실패는 그 실행에만 속한다. 기다린 뒤에도 빠진 날은 아래에서 다시 읽는다.
  while (scanning) await scanning.catch(() => {});

  // 훑을 날은 여기서 한 번만 정한다. 한 달을 훑는 동안 앞쪽 날이 다시 묵을 수 있는데,
  // 그때마다 되돌아가면 영영 끝나지 않는다. 묵은 것은 다음에 부를 때 다시 읽는다.
  const todo = store.missing(dates);
  if (!todo.length) return empty;

  const run = runScan(todo);
  scanning = run;
  try { return await run.catch(() => empty); }
  finally { if (scanning === run) scanning = null; }
}

/**
 * 패널이 열리면 한 달이 담겨 있게 한다. 세 탭이 이 한 벌을 나눠 쓴다.
 * 오늘 이미 훑어 둔 날은 다시 읽지 않는다 — 하루의 첫 번째 열기만 한 달을 훑는다.
 */
async function prefetchMonth({ force = false } = {}) {
  const epoch = loginEpoch;
  const dates = monthDates();
  const got = await ensureDays(dates, { force });
  if (epoch !== loginEpoch) return;
  // 불러온 것만으로 다 채워졌으면 훑기가 돌지 않아 막대가 비어 있다. 그래도 언제 읽은 것인지는 말한다.
  if (!scanView.on && !scanView.at && store.covers(dates)) {
    scanView.at = store.oldest(dates);
    paintScanBar();
  }
  if (got.authError) {
    state.authFailed = true;
    portalLogin.open(got.authError);
    if (!el.status.textContent) showLogin(got.authError);
  }
}

/**
 * 미리 훑어 둔 하루로 격자를 그릴 day 를 만든다.
 *
 * **보기 전용이다.** 예약·취소는 사이트 화면 손잡이(doc/pageUrl)가 있어야 하는데 훑기는
 * 그것을 남기지 않는다. 그래서 doc 없이 돌려주고, 살아 있는 조회가 끝날 때까지 격자는
 * aria-busy 로 잠긴 채 둔다. 예약 버튼도 doc 이 없으면 막는다.
 */
function cachedDay(date) {
  const { kind } = currentRunner();
  const rec = store.get(kind, date);
  if (!rec) return null;

  // 보고 있는 지역의 방 목록이 있어야 격자를 그린다. 예약은 전 지역이 담겨 있어 그대로 쓴다.
  const region = kind === 'room' ? (state.region || rec.region || null) : null;
  const listed = kind === 'room' && region && region !== rec.region
    ? roomsByRegion.get(region)
    : rec.rooms;
  if (!listed?.length) return null;
  // 담아 둔 뒤에 줄 차례를 끌어서 바꿨을 수 있다 — 지금 차례로 다시 세운다(세운 것을 또 세워도 같다).
  const rooms = sortRooms(listed);

  // markMine 이 여기에 '내 예약' 표시를 입히므로 **베껴서** 넘긴다. 담아 둔 것에 그 표시가
  // 묻으면, 이름으로 맞춘 건을 다음번에 "사이트가 붙인 수정·삭제 버튼"으로 읽게 된다.
  // 내 예약 목록의 근거 표시가 거기서 거짓말이 된다.
  const all = (rec.reservations || []).map((r) => ({ ...r }));
  const reservations = region ? all.filter((r) => !r.region || r.region === region) : all;

  return markMine({
    kind,
    date,
    region,
    regions: rec.regions || [],
    rooms,
    roomSource: rec.roomSource || 'table',
    reservations,
    reservationsAllRegions: all,
    expected: null,
    confident: rec.confident,
    reason: rec.reason,
    grid: buildGrid(rooms, reservations, hours(), { confident: rec.confident }),
    doc: null,
    pageUrl: null,
    cached: true,
    readAt: rec.at,
  });
}

/**
 * 살아 있는 조회 결과를 캐시에도 넣는다. 내 예약 목록이 이걸 그대로 쓴다.
 * **markMine 을 입히기 전에** 부른다 — 담기는 것은 사이트가 말한 그대로여야 한다.
 */
function cacheLiveDay(day, run) {
  if (run.region && day.region && day.rooms?.length) roomsByRegion.set(day.region, day.rooms);
  store.put({
    kind: run.kind,
    date: day.date,
    // 내 예약은 지역을 가리지 않는다. 지역으로 거르기 전 것을, 베껴서 담는다.
    reservations: (day.reservationsAllRegions || day.reservations || []).map((r) => ({ ...r })),
    rooms: day.rooms,
    roomSource: day.roomSource,
    region: day.region,
    regions: day.regions,
    confident: day.confident,
    reason: day.reason,
  });
}

/** 예약·취소로 낡아진 날을 캐시에서 버린다. 다음에 그 날을 보면 다시 읽는다. */
function forgetDays(dates, kinds) {
  store.drop(dates, kinds);
}

/** from 부터 to 까지의 날짜(둘 다 포함). 거꾸로면 from 하루만. */
function datesBetween(from, to) {
  const out = [];
  for (let d = from; d <= to && out.length < 92; d = addDays(d, 1)) out.push(d);
  return out.length ? out : [from];
}

/**
 * 그 예약이 걸친 날짜 전부. 차량은 여러 날에 걸칠 수 있고, 걸친 날마다 같은 건이 담겨 있다.
 * 취소한 뒤 하루만 버리면 나머지 날에 남은 것이 내 예약 목록에 그날 내내 보인다.
 */
const spanDatesOf = (rec) =>
  (rec?.spanStart?.date && rec?.spanEnd?.date ? datesBetween(rec.spanStart.date, rec.spanEnd.date) : []);

/** 예약 손잡이가 없는 화면(미리 훑어 둔 것)에서 제출을 막는다. */
function needsLiveDay() {
  if (state.day?.doc) return false;
  setStatus('미리 훑어 둔 현황이라 바로 보낼 수 없습니다. 최신 현황을 불러오는 중이니 잠시 뒤 다시 눌러주세요.', 'error');
  return true;
}

/* ------------------------------------------------------------- 동작 */

let loadSequence = 0;

async function load({ force = false } = {}) {
  // 근태 탭에는 날짜 격자가 없다. 새로고침·로그인 복귀는 신청 내역을 다시 읽는 것으로 받는다. 공문 탭도 격자가 없다.
  if (isAttend()) return attend.reload();
  if (isGongmun()) return gongmun.reload();
  if (isMail()) return mail.reload();
  const sequence = ++loadSequence;
  const date = el.date.value || todayStr();
  paintDate();
  state.picks = [];
  state.drag = null;
  state.day = null;
  state.loadedAt = 0;
  el.roomCount.textContent = '';
  el.roomCount.title = '';
  paintPicks();
  paintStamp();
  if (isMineMode()) return loadMine(sequence, { force });
  const run = currentRunner();
  const h = hours();
  if (h.end <= h.start) {
    el.grid.innerHTML = '';
    el.grid.setAttribute('aria-busy', 'false');
    el.refresh.disabled = false;
    el.refresh.classList.remove('spin');
    setStatus('종료 시각이 시작 시각보다 늦어야 합니다.', 'error');
    return;
  }

  setStatus('조회 중...');
  el.refresh.disabled = true;
  el.refresh.classList.add('spin');
  el.grid.setAttribute('aria-busy', 'true');

  // 미리 훑어 둔 날이면 먼저 그린다. 한 달을 담아 뒀으므로 날짜를 넘겨도 즉시 보인다.
  // 살아 있는 조회가 끝나기 전까지는 보기 전용이다(격자가 aria-busy 로 잠겨 있다).
  const preview = cachedDay(date);
  if (preview) {
    state.day = preview;
    state.loadedAt = preview.readAt;
    if (run.region) fillRegions(preview);
    render(preview);
    paintStamp();
    setStatus(`미리 훑어 둔 현황(${agoText(preview.readAt)}) · 최신인지 확인하는 중...`);
  }

  try {
    const day = await run.loadDay(date, h, state.region);
    if (sequence !== loadSequence) return;
    state.authFailed = false;
    // 담는 게 먼저다. markMine 은 화면용 표시를 예약 줄에 입히는데, 그게 캐시로 새면
    // 다음번에 이름으로 맞춘 건을 "사이트가 본인 것에만 붙인 버튼"으로 읽게 된다.
    cacheLiveDay(day, run);
    state.day = markMine(day);
    if (run.region) fillRegions(day);
    render(day);
    state.loadedAt = Date.now();

    if (!day.confident) {
      // 예약 여부를 읽지 못한 것을 "예약 없음"으로 보여주면 안 된다.
      setStatus(`예약 여부를 확인할 수 없습니다 — ${day.reason} 아래 “구조 캡처”가 필요합니다.`, 'error');
      logEvent('load', false, `${run.noun} ${date} 예약 여부를 읽지 못함 — ${day.reason}`,
        { mode: state.mode, region: day.region, hours: h, rooms: day.rooms?.length });
    } else {
      if (run.kind === 'car') {
        const note = day.roomSource === 'table' ? ' · 그날 신청된 차량만 표시됨' : '';
        setStatus(`차량 ${day.rooms.length}대 · 이용 ${day.reservations.length}건${note}`);
      } else {
        const other = day.reservationsAllRegions.length - day.reservations.length;
        const otherNote = other > 0 ? ` · 다른 지역 ${other}건 숨김` : '';
        setStatus(`${day.region} · 회의실 ${day.rooms.length}곳 · 예약 ${day.reservations.length}건${otherNote}`);
      }
    }
  } catch (err) {
    if (sequence !== loadSequence) return;
    // 미리 훑어 둔 화면은 지우지 않는다. 빈 화면보다 **언제 읽은 것인지 밝힌** 현황이 낫다.
    if (!preview) {
      el.grid.innerHTML = '';
      el.roomCount.textContent = '';
      state.day = null;
    }
    const stale = preview ? ` — 화면은 ${agoText(preview.readAt)} 미리 훑어 둔 것입니다.` : '';
    logEvent('load', false, `${run.noun} ${date} 조회 실패: ${err.message}`,
      { mode: state.mode, region: state.region, hours: h, auth: err instanceof AuthError, portal: err.portal, preview: !!preview });
    if (err instanceof AuthError) {
      state.authFailed = true;
      portalLogin.open(err);
      showLogin(err, escapeHtml(stale));
    } else {
      setStatus(`조회 실패: ${err.message}${stale}`, 'error');
    }
  } finally {
    if (sequence === loadSequence) {
      el.refresh.disabled = false;
      el.refresh.classList.remove('spin');
      // 조회가 실패해 미리 훑어 둔 화면만 남았으면 잠근 채 둔다. 사이트 화면 손잡이가 없어
      // 여기서 고른 칸은 예약으로 보낼 수 없다 — 고를 수 있게 해 놓고 거절하면 더 나쁘다.
      el.grid.setAttribute('aria-busy', String(!!state.day && !state.day.doc));
      paintStamp();
    }
  }
}

/**
 * 예약이 안 됐을 때 무엇이 어긋났는지 작은 요약으로 만든다. 활동 기록과 원인 분석이 같이 쓴다.
 *
 * 응답 HTML 을 통째로 받아 적으면 100KB 가 넘는데 그중 쓸모 있는 건
 * **보낸 값과 응답에 남은 값의 차이** 뿐이다(2026-09-16 의 날짜 어긋남도 이걸로 찾았다).
 */
function saveDigest(payload, result) {
  if (!result.responseHtml) return null;
  try {
    return buildSaveDigest(result.responseHtml, result.baselineHtml, result.requestFields, payload);
  } catch {
    return null;
  }
}

/**
 * 왜 안 됐는지 Claude 에게 물어본다.
 *
 * 예약이 됐는지 자체는 이미 재조회로 판정했다. 여기서는 **이유만** 읽는다.
 * 모델 판단이 결정적 검증을 덮어쓰지 않도록 하기 위해서다.
 * @returns {Promise<{result: object, via: string} | null>}
 */
async function explainFailure(digest) {
  if (!digest) return null;
  if (!state.cli && !state.apiKey) return null;
  try {
    return await diagnoseSmart(digest, { apiKey: state.apiKey, useNative: state.cli });
  } catch {
    return null;
  }
}

/** 선택 목록의 한 줄에 진행 상태를 표시한다. */
function markPick(i, mark, cls) {
  const li = el.pickList.querySelector(`li[data-i="${i}"]`);
  if (!li) return;
  li.classList.remove('done', 'fail');
  if (cls) li.classList.add(cls);
  const m = li.querySelector('[data-mark]');
  if (m) m.textContent = mark;
}

/**
 * 고른 선택을 하나씩 예약한다.
 *
 * 한 건 넣을 때마다 ViewState 가 바뀌므로 다음 건은 새로 조회한 화면으로 보낸다.
 * 중간에 실패해도 앞서 성공한 건은 그대로 남는다 — 그래서 결과를 건별로 보여준다.
 */
async function submitBooking() {
  if (!state.day || !state.picks.length) return;
  if (needsLiveDay()) return;

  // 이 제출이 끝날 때까지 쓸 실행자. 도는 중에 탭을 옮겨도 남은 건은 같은 종류로 간다.
  const run = currentRunner();
  const title = el.title.value.trim();
  let day = state.day;
  el.submit.disabled = true;
  el.refresh.disabled = true;

  // 고른 칸마다 기록(<갈래>.reserve)을 먼저 다 짓는다 — 관문이 막으면(회의주제·행선지가 빔) 아무것도 보내기 전에 멈춘다.
  let jobs;
  try {
    const preset = await presetFor(`${run.kind}.reserve`);
    jobs = state.picks.filter((p) => p.kind !== 'cancel').map((p) => {
      const payload = pickToPayload(run, p, title);
      return { payload, record: actions.build(`${run.kind}.reserve`, { input: inputOf(payload), preset }).record };
    });
  } catch (err) {
    el.submit.disabled = false;
    el.refresh.disabled = false;
    if (!(err instanceof ActionError)) throw err;
    sayBuildError(run, err, title);
    return;
  }

  const failed = [];
  let done = 0;
  let only = null;
  let detail = '';

  try {
    for (let i = 0; i < jobs.length; i++) {
      const { payload, record } = jobs[i];
      setStatus(`예약 중 ${i + 1}/${jobs.length} — ${payload.room} ${payload.start}~${payload.end}`);
      markPick(i, '⏳');

      const what = `${payload.room} ${payload.date} ${payload.start}~${payload.end}`;
      let result;
      let digest = null;
      try {
        // 사람이 누른 자리라 확인(confirmed)을 넣는다. 활동 기록 한 줄은 디스패처가 남기고, 최종 문구·data 는 결과를 보고 정한다(outcome).
        result = await actions.run(record, {
          confirmed: record.hash, day, blocked: payload.blocked, text: what,
          outcome: async (r) => {
            if (r.ok && r.verified) return { ok: true, data: { message: r.message || undefined, owner: r.record?.owner || r.who?.name } };
            digest = saveDigest(payload, r);
            return {
              ok: false,
              text: `${what} — ${r.submitted ? '제출했지만 확인 못 함' : '실패'}: ${r.message}`,
              data: { submitted: !!r.submitted, verified: r.verified, message: r.message, digest },
            };
          },
        });
      } catch (err) {
        result = { ok: false, submitted: false, message: err.message };
      }

      if (result.ok && result.verified) {
        done++;
        markPick(i, '✓', 'done');
        rememberBooked([{
          mode: run.kind, date: payload.date, room: payload.room,
          start: parseInt(payload.start, 10) * 60 + +payload.start.slice(3),
          end: parseInt(payload.end, 10) * 60 + +payload.end.slice(3),
          at: Date.now(),
        }]);
        // 사이트는 로그인한 사람의 이름을 어디에도 적어주지 않는다. 확인된 내 예약 행이
        // 그 이름을 알 수 있는 유일한 자리다. 회의주제까지 같을 때만 내 것으로 본다
        // (제출 사이에 남이 같은 칸을 채간 경우와 섞이면 안 된다).
        // 차량 신청 폼은 로그인한 사람의 이름을 아예 적어서 내려준다. 추측할 필요가 없다.
        if (result.who?.name) {
          rememberName(result.who.name);
        } else if (result.record?.owner && result.record.title === payload.title) {
          rememberName(result.record.owner);
        }
      } else {
        failed.push({ payload, result, digest });
        markPick(i, result.submitted ? '⚠' : '✕', 'fail');
      }

      // 다음 건은 새 화면으로 보낸다(방금 넣은 예약도 반영된다)
      if (i < jobs.length - 1) {
        try {
          day = await reloadFor(run, day.date, day.region);
        } catch {
          // 다음 건에서 실패로 잡힌다
        }
      }
    }

    // 까닭을 묻는 동안에도 잠가 둔다 — 고른 칸이 아직 서 있어, 그 사이에 한 번 더 누르면 같은 예약이 또 간다.
    only = failed[0];
    if (only) {
      setStatus('예약이 안 된 이유를 확인하는 중...');
      state.lastFailure = { payload: only.payload, result: only.result };
      const out = await explainFailure(only.digest);
      const found = out?.result;
      if (found) {
        const tag = { rejected: '사이트 거부', maybe_saved: '저장됐을 수 있음', unknown: '원인 불분명' }[found.verdict] || '';
        detail = ` — ${tag}: ${found.cause}` +
          (found.siteMessage ? ` (사이트 문구: "${found.siteMessage}")` : '') +
          (found.fix ? ` → ${found.fix}` : '');
        logEvent('diagnose', true, `${only.payload.room} ${only.payload.date}${detail}`, { via: out.via, ...found });
      }
    }
  } finally {
    el.submit.disabled = false;
    el.refresh.disabled = false;
  }

  // 넣은 날은 담아 둔 현황이 낡았다. 버려서 다음에 볼 때 다시 읽게 한다.
  forgetDays([...new Set(jobs.map((j) => j.payload.date))], [run.kind]);

  // 결과를 먼저 쓰면 아래 조회가 덮어버린다. 새로고침을 끝내고 나서 말한다.
  if (!failed.length) state.picks = [];
  await load();

  if (!failed.length) {
    setStatus(`${done}건 예약 확인됨`);
  } else if (only.result.submitted) {
    setStatusHtml(
      `${done}건 완료 · ⚠ ${failed.length}건은 제출됐지만 확인 못 함. ${escapeHtml(only.result.message)}${escapeHtml(detail)} ` +
      '<a href="#" id="openSite">사이트에서 확인</a>',
      'error',
    );
    openSiteOn('openSite');
  } else {
    setStatusHtml(
      `${done}건 완료 · ${failed.length}건 실패. ${escapeHtml(only.result.message)}${escapeHtml(detail)} ` +
      '<a href="#" id="openSite">사이트에서 예약</a>',
      'error',
    );
    openSiteOn('openSite');
  }
}

/** 지역은 버튼 하나로 돌려가며 바꾼다. 목록은 페이지에서 읽어온다. */
function fillRegions(day) {
  if (day.regions?.length) state.regions = day.regions;
  if (day.region) state.region = day.region;
  paintRegion();
}

function paintRegion() {
  el.region.textContent = state.region || '지역';
  const next = nextRegion();
  el.region.title = next ? `클릭하면 ${next} 로 바뀝니다` : '클릭하면 지역이 바뀝니다';
}

function nextRegion() {
  const list = state.regions;
  if (list.length < 2) return null;
  const i = list.indexOf(state.region);
  return list[(i + 1) % list.length];
}

/**
 * 옆 칸을 기존 예약과 같은 제목으로 한 건 더 예약한다.
 *
 * 사이트에는 예약 시간을 늘리는 기능이 없다. 그래서 기존 건은 건드리지 않고
 * **추가 예약**을 넣는다. 제목만 자동으로 가져오므로 누르면 바로 끝난다.
 */
async function extendBooking() {
  const target = state.extendTarget;
  const pick = state.picks.find((p) => p.kind !== 'cancel');
  if (!target || !pick || !state.day) return;
  // 이어붙이기는 취소하고 합쳐 다시 넣는 일이다. 그 길을 지원하는 종류에서만 한다 —
  // 차량 탭에서 회의실 사이트로 취소·예약을 보내는 일이 없게 여기서도 한 번 더 막는다.
  const run = currentRunner();
  if (!run.extend) {
    setStatus(`${run.noun}은 이어붙이기를 지원하지 않습니다. 현황 탭에서 수정하거나 사이트에서 고쳐 주세요.`, 'error');
    return;
  }
  if (needsLiveDay()) return;

  let day = state.day;
  const row = day.grid[pick.room];
  const addStart = row.slots[pick.from].start;
  const addEnd = row.slots[pick.to].end;
  const merged = { start: Math.min(target.start, addStart), end: Math.max(target.end, addEnd) };
  const title = target.title || el.title.value.trim();

  if (!canDelete(target.del)) {
    setStatus('기존 예약의 삭제 정보를 찾지 못해 이어붙일 수 없습니다. 사이트에서 수정해 주세요.', 'error');
    return;
  }

  const { date, region } = day;
  const mk = (from, to) => run.payload({ row: row.room, date, region, start: fmtTime(from), end: fmtTime(to), title });

  el.extend.disabled = true;
  el.submit.disabled = true;
  el.refresh.disabled = true;

  // 이어붙이기도 수정 행위(<갈래>.modify)다 — 되돌릴 원래 건(back)과 합친 새 조건(next)이 기록이고, 로그 kind 는 modify 다.
  // 관문이 막으면(회의주제가 빔) 취소부터 하지 않는다.
  let record;
  try {
    ({ record } = actions.build(`${run.kind}.modify`, {
      input: { back: inputOf(mk(target.start, target.end)), next: inputOf(mk(merged.start, merged.end)) },
      preset: await presetFor(`${run.kind}.modify`),
    }));
  } catch (err) {
    el.extend.disabled = false;
    el.submit.disabled = false;
    el.refresh.disabled = false;
    if (!(err instanceof ActionError)) throw err;
    sayBuildError(run, err, title);
    return;
  }
  const what = `${row.room.name} ${date} ${fmtTime(target.start)}~${fmtTime(target.end)} → ${fmtTime(merged.start)}~${fmtTime(merged.end)}`;
  forgetDays([date], [run.kind]);

  let result;
  try {
    // 사이트는 시간이 1분이라도 겹치면 받지 않는다. 기존 건을 먼저 비우고 합친 범위로 새로 넣는다.
    // 순서와 되돌리기는 src/modify.js 에 맡긴다 — 이어붙이기와 수정이 같은 규칙을 쓴다(콜백은 actions/runners/booking.js 가 짓는다).
    // 특히 **새 예약이 제출은 됐는데 확인이 안 될 때는 되돌리지 않는다**(이중 예약 방지).
    // 취소는 보고 있던 화면(day)의 손잡이(target)로 바로 가고, 새 예약·되살리기 전에는 그 날짜를 다시 읽는다(reloadFor).
    result = await actions.run(record, {
      confirmed: record.hash,
      day,
      target,
      reloadFor: (d) => reloadFor(run, d, region),
      onStage: (stage) => setStatus({
        cancel: `기존 ${fmtTime(target.start)}~${fmtTime(target.end)} 취소 중...`,
        reserve: `${fmtTime(merged.start)}~${fmtTime(merged.end)} 로 다시 예약 중...`,
        restore: '이어붙이기에 실패해 원래 예약을 되살리는 중...',
      }[stage] || '', stage === 'restore' ? 'error' : ''),
      text: what,
      data: { title, extend: true },
      outcome: async (r) => ({ text: `${what}${r.ok ? '' : ` — ${r.message}`}`, data: { title, extend: true, outcome: modifyOutcome(r) } }),
    });

    if (result.ok) {
      rememberBooked([{ mode: run.kind, date, room: row.room.name, start: merged.start, end: merged.end, at: Date.now() }]);
    }
    state.picks = [];
    await load();

    if (result.ok) {
      setStatus(`${fmtTime(merged.start)}~${fmtTime(merged.end)} 로 이어붙였습니다`);
    } else {
      const said = describeModifyResult(result);
      if (said.needsSiteCheck) {
        setStatusHtml(`${escapeHtml(said.text)} <a href="#" id="openSite">사이트에서 확인</a>`, 'error');
        openSiteOn('openSite');
      } else {
        setStatus(said.text, said.kind || 'error');
      }
    }
  } catch (err) {
    // 실행기가 던진 것은 디스패처가 기록했다.
    setStatus(`이어붙이기 실패: ${err.message}`, 'error');
  } finally {
    el.extend.disabled = false;
    el.submit.disabled = false;
    el.refresh.disabled = false;
  }
}


/**
 * 내 예약 목록에서 한 건을 취소한다.
 *
 * 격자와 달리 여기서는 날짜가 제각각이라, 그 건이 있는 날을 먼저 불러와서
 * **그 화면의 ViewState 로** 삭제를 보낸다. 다른 날 화면으로 보내면 먹지 않는다.
 */
async function cancelFromMine(index) {
  const it = state.mine?.[index];
  if (!canDelete(it?.record?.del)) return;

  const when = `${it.from.date} ${fmtTime(it.from.minutes)}~${fmtTime(it.to.minutes)}`;
  el.refresh.disabled = true;
  setStatus(`취소 중... ${it.room} ${when}`);

  // run 까지 갔는지 — 실행기가 던진 것은 디스패처가 기록하고, 그 전(화면 읽기·손잡이 찾기·기록 짓기)의 실패는 여기서 남긴다.
  let ran = false;
  try {
    const run = runnerOf(it.kind);
    if (!run) throw new Error(`취소할 수 없는 종류입니다(${it.kind}).`);
    const day = await run.loadDay(it.from.date, DEFAULT_HOURS, it.region || state.region);
    const rec = liveRecordFor(run, day, it);
    if (!rec) throw new Error(LIVE_RECORD_GONE);

    // 기록(<갈래>.cancel)은 줄의 구간으로 짓고, 사이트에서 읽은 손잡이(rec)는 ctx 로 간다.
    const { record } = actions.build(`${run.kind}.cancel`, {
      input: cancelInputOf(run.kind, { name: it.room, from: it.from, to: it.to, title: it.title, region: it.region || state.region }),
      preset: await presetFor(`${run.kind}.cancel`),
    });
    ran = true;
    const r = await actions.run(record, {
      confirmed: record.hash, day, record: rec, text: `${it.room} ${when}`, data: { from: 'mine', kind: it.kind, title: it.title },
      outcome: async (res) => ({
        text: `${it.room} ${when}${res.ok ? '' : ` — ${res.message}`}`,
        data: { from: 'mine', kind: it.kind, title: it.title, submitted: res.submitted, message: res.message || undefined },
      }),
    });
    forgetDays(datesBetween(it.from.date, it.to.date));
    if (r.ok) {
      state.justBooked = state.justBooked.filter((b) =>
        !(b.date === it.from.date && b.room === it.room && b.start < it.to.minutes && b.end > it.from.minutes));
      chrome.storage.local.set({ justBooked: state.justBooked });
      await load();
      setStatus(`취소 확인됨: ${it.room} ${when}`);
    } else {
      setStatusHtml(`${escapeHtml(r.message)} <a href="#" id="openSite">사이트에서 확인</a>`, 'error');
      openSiteOn('openSite');
    }
  } catch (err) {
    setStatus(`취소 실패: ${err.message}`, 'error');
    if (!ran) logEvent('cancel', false, `${it.room} ${when} — ${err.message}`, { from: 'mine', kind: it.kind });
  } finally {
    el.refresh.disabled = false;
  }
}

/** 고른 내 예약을 취소한다. */
async function cancelPicked() {
  const cancels = state.picks.filter((p) => p.kind === 'cancel');
  if (!cancels.length || !state.day) return;
  if (needsLiveDay()) return;
  const run = currentRunner();
  let day = state.day;
  forgetDays(
    [...new Set([day.date, ...cancels.flatMap((p) => spanDatesOf(p.record))])],
    [run.kind],
  );

  el.cancelBtn.disabled = true;
  el.refresh.disabled = true;
  let done = 0;
  let failMsg = '';

  try {
    const preset = await presetFor(`${run.kind}.cancel`);
    for (let i = 0; i < cancels.length; i++) {
      const p = cancels[i];
      setStatus(`취소 중 ${i + 1}/${cancels.length}...`);
      const rec = p.record || {};
      const what = `${rec.room || rec.name || '?'} ${day.date} ${fmtTime(rec.start)}~${fmtTime(rec.end)}`;
      // 기록(<갈래>.cancel)은 손잡이의 구간으로 짓고, 손잡이 자체는 ctx 로 간다. 실행기가 던지면 디스패처가 기록하고 다시 던진다.
      const { record } = actions.build(`${run.kind}.cancel`, { input: cancelInputOf(run.kind, handleSpan(p.record, day)), preset });
      const r = await actions.run(record, {
        confirmed: record.hash, day, record: p.record, text: what, data: { from: 'grid', mode: run.kind, title: rec.title },
        outcome: async (res) => ({
          text: `${what}${res.ok ? '' : ` — ${res.message}`}`,
          data: { from: 'grid', mode: run.kind, title: rec.title, submitted: res.submitted, message: res.message || undefined },
        }),
      });
      if (r.ok) {
        done++;
      } else {
        failMsg = r.message;
        break;
      }
      if (i < cancels.length - 1) {
        try {
          day = await reloadFor(run, day.date, day.region);
        } catch { /* 다음 건에서 잡힌다 */ }
      }
    }
  } finally {
    el.cancelBtn.disabled = false;
    el.refresh.disabled = false;
  }

  state.picks = [];
  await load();

  if (failMsg) {
    setStatusHtml(`${done}건 취소 · ${escapeHtml(failMsg)} <a href="#" id="openSite">사이트에서 확인</a>`, 'error');
    openSiteOn('openSite');
  } else {
    setStatus(`${done}건 취소 확인됨`);
  }
}


/* --------------------------------------------------------------- 수정 */

/**
 * 살아 있는 화면에서 그 예약의 **지금** 기록을 찾는다.
 *
 * 삭제는 그 화면의 ViewState 손잡이(fn_del 의 idx)로 보낸다. 담아 둔 기록의 idx 는
 * 낡았을 수 있으므로, 지울 때는 방금 읽은 화면에서 같은 자리를 다시 찾아 쓴다.
 */
function findLiveRecord(day, it) {
  const from = it.from?.minutes ?? it.start;
  const to = it.to?.minutes ?? it.end;
  // 차량은 여러 날에 걸친다. 그날 것으로 자른 시각으로는 맞출 수 없어(끝이 다른 날이면 끝 시각이 시작보다 이르다),
  // 자르기 전의 **원래 구간**이 같은 건을 찾는다.
  const span = it.record?.spanStart && it.record?.spanEnd ? [it.record.spanStart, it.record.spanEnd] : null;
  const sameMoment = (a, b) => a.date === b.date && a.minutes === b.minutes;
  return day.reservations.find((r) => {
    if (!(r.room === it.room || r.name === it.room) || !canDelete(r.del)) return false;
    if (span && r.spanStart && r.spanEnd) return sameMoment(r.spanStart, span[0]) && sameMoment(r.spanEnd, span[1]);
    return r.start < to && r.end > from;
  }) || null;
}

/**
 * 취소에 쓸 기록. 새로 읽은 화면에서 찾은 것이 먼저다. 못 찾았을 때 담아 둔 기록을 대신 쓰는 것은
 * 그 종류의 삭제 손잡이가 화면이 바뀌어도 같은 건을 가리킬 때만이다(실행자의 staleHandle).
 * 아니면 null — 엉뚱한 건을 지우느니 멈춘다.
 */
function liveRecordFor(run, day, it) {
  return findLiveRecord(day, it) || (run.staleHandle ? it.record : null);
}

/** 차량/회의실 목록에서 이름으로 값(CARIDX 또는 회의실 값)을 찾는다. */
function rowValueOf(name) {
  const hit = (state.day?.rooms || []).find((r) => r.name === name || r.value === name);
  return hit ? hit.value : null;
}

/**
 * 수정을 시작한다. **사이트에는 예약을 옮기는 기능이 없다** — 취소하고 다시 넣는 수밖에 없다.
 * 그래서 되돌릴 수 있게 만들어 두고, 새 시간은 평소처럼 격자에서 고르게 한다.
 */
function startEdit(index) {
  const it = state.mine?.[index];
  if (!canDelete(it?.record?.del)) return;

  // 수정은 취소하고 다시 넣는 일인데, 다시 넣는 길은 하루 안의 시간만 다룬다. 여러 날에 걸친 건을 여기서 고치면
  // 되살릴 때 원래 기간을 잃는다(끝 날짜가 사라진다). 시작하지 않고 사이트로 보낸다.
  if (it.to.date !== it.from.date) {
    setStatus('여러 날에 걸친 건은 여기서 수정할 수 없습니다(되살릴 때 원래 기간을 잃습니다). 사이트에서 고쳐 주세요.', 'error');
    return;
  }

  const mode = it.kind === 'car' ? 'car' : 'room';
  el.date.value = it.from.date;
  // 현황에는 모든 지역의 예약이 나온다. 그 예약이 있는 지역의 표를 열어야 원래 자리를 찾아 옮길 수 있다(runModify 의 rowValueOf).
  if (mode === 'room' && it.region) {
    state.region = it.region;
    paintRegion();
  }
  applyMode(mode).then(() => {
    state.editTarget = {
      kind: mode,
      record: it.record,
      date: it.from.date,
      room: it.room,
      region: it.region || state.region,
      title: it.title || '',
      start: it.from.minutes,
      end: it.to.minutes,
    };
    el.title.value = it.title || '';
    // 차량 목록에는 행선지·동승자가 없다. 앞서 다른 예약에 적은 값이 남아 있으면 그대로 따라가므로 비운다.
    if (mode === 'car') {
      el.place.value = '';
      el.passenger.value = '';
    }
    paintEditNote();
    setStatus(`수정할 새 시간을 고르세요 — 지금은 ${it.room} ${fmtTime(it.from.minutes)}~${fmtTime(it.to.minutes)} 입니다.`);
  });
}

function cancelEdit() {
  if (state.editTarget) setStatus('수정을 그만두었습니다. 예약은 그대로입니다.');
  state.editTarget = null;
  paintEditNote();
  paintPicks();
}

/**
 * 수정 중이라는 것과 **무슨 일이 벌어지는지**를 적어 둔다.
 * 취소가 먼저 일어나므로, 누르기 전에 그 사실을 알아야 한다.
 */
function paintEditNote() {
  const t = state.editTarget;
  el.editNote.classList.toggle('hidden', !t);
  if (!t) return;
  el.editNote.innerHTML =
    `<strong>수정 중</strong> · ${escapeHtml(t.room)} ${fmtTime(t.start)}~${fmtTime(t.end)}<br>` +
    '새 시간을 고르고 누르면 <b>기존 예약을 취소한 뒤 그 시간으로 다시 넣습니다.</b> ' +
    '다시 넣지 못하면 원래대로 되돌립니다. 들어갔는지 확인하지 못하면 되돌리지 않으니(이중 예약이 될 수 있습니다) 사이트에서 봐 주세요.' +
    (t.kind === 'car'
      ? '<br>차량 목록에는 <b>행선지와 동승자가 남지 않습니다</b> — 다시 입력해 주세요. 되돌릴 때도 이 값을 씁니다.'
      : '');
}

/**
 * 취소 → 재예약. 순서와 되돌리기는 src/modify.js 가 쥐고 있고 여기서는 세 가지 일만 넘긴다.
 *
 * 매번 **그 날짜의 살아 있는 화면**을 다시 읽어서 넘기는 것이 중요하다.
 * 삭제도 저장도 그 화면의 ViewState 로만 먹는다.
 */
async function runModify() {
  const t = state.editTarget;
  const pick = state.picks.find((p) => p.kind !== 'cancel');
  if (!t || !pick || !state.day) return;
  if (needsLiveDay()) return;

  // 고칠 건의 종류가 실행자를 정한다. 수정을 시작할 때 그 탭으로 옮겨 두었지만, 보고 있는 탭이 아니라 이것을 믿는다.
  const run = runnerOf(t.kind);
  if (!run || run !== currentRunner()) {
    setStatus('수정하던 건과 다른 탭입니다. 현황 탭에서 수정을 다시 눌러 주세요.', 'error');
    return;
  }
  const title = el.title.value.trim() || t.title;
  const next = pickToPayload(run, pick, title);
  const { slots } = state.day.grid[pick.room];   // 끝나고 다시 읽는 사이 탭을 옮기면 state.day 가 비므로 고른 시각을 먼저 적어 둔다
  const picked = { start: slots[pick.from].start, end: slots[pick.to].end };

  // 되돌릴 값은 **원래 자리, 원래 시간** 이다. 다른 회의실/차량을 골랐을 수 있다.
  const backValue = rowValueOf(t.room);
  if (backValue == null) {
    setStatus(`원래 예약이 있던 ${t.room} 을(를) 지금 목록에서 찾지 못해 수정을 시작하지 않습니다. `
      + '되돌릴 수 없는 상태로 취소부터 하면 예약을 잃게 됩니다.', 'error');
    return;
  }
  const back = {
    ...next,
    room: t.room,
    car: t.room,
    roomValue: backValue,
    carValue: backValue,
    date: t.date,
    start: fmtTime(t.start),
    end: fmtTime(t.end),
    title: t.title || title,
  };
  const busy = (on) => {
    el.modify.disabled = on;
    el.submit.disabled = on;
    el.refresh.disabled = on;
  };
  busy(true);

  // 수정 행위(<갈래>.modify)의 기록 — 되돌릴 원래 건(back)과 새 조건(next). 관문이 막으면(회의주제·행선지가 빔) 취소부터 하지 않는다.
  let record;
  try {
    ({ record } = actions.build(`${run.kind}.modify`, { input: { back: inputOf(back), next: inputOf(next) }, preset: await presetFor(`${run.kind}.modify`) }));
  } catch (err) {
    busy(false);
    if (!(err instanceof ActionError)) throw err;
    sayBuildError(run, err, title, '되돌릴 때도 이 값을 씁니다.');
    return;
  }
  const what = `${t.room} ${t.date} ${fmtTime(t.start)}~${fmtTime(t.end)} → ${next.room} ${next.date} ${next.start}~${next.end}`;
  forgetDays([...new Set([t.date, next.date, ...spanDatesOf(t.record)])], [t.kind]);

  let result;
  try {
    // 콜백(취소 → 새 예약 → 되살리기)은 actions/runners/booking.js 가 짓는다 — 취소 전에 원래 날짜를 다시 읽어 산 손잡이를 찾고(live —
    // 없으면 취소를 보내지 않고 "그대로 두었다" 로 멈춘다), 새 예약·되살리기 전에도 그 날짜를 다시 읽는다(reloadFor). 활동 기록 한 줄은 디스패처가 남긴다.
    result = await actions.run(record, {
      confirmed: record.hash,
      day: state.day,
      live: (day) => liveRecordFor(run, day, t),
      reloadFor: (date) => reloadFor(run, date),
      blocked: next.blocked,
      onStage: (stage) => setStatus({
        cancel: `기존 ${t.room} ${fmtTime(t.start)}~${fmtTime(t.end)} 취소 중...`,
        reserve: `${next.start}~${next.end} 로 다시 예약 중...`,
        restore: '다시 예약하지 못해 원래 예약을 되살리는 중...',
      }[stage] || '', stage === 'restore' ? 'error' : ''),
      text: what,
      data: { kind: t.kind, title },
      outcome: async (r) => ({ text: `${what}${r.ok ? '' : ` — ${r.message}`}`, data: { kind: t.kind, title, outcome: modifyOutcome(r) } }),
    });
  } finally {
    busy(false);
  }

  state.picks = [];
  state.editTarget = null;
  paintEditNote();
  await load();

  if (result.ok) {
    rememberBooked([{ mode: run.kind, date: next.date, room: next.room, ...picked, at: Date.now() }]);
    setStatus(`수정 확인됨: ${next.room} ${next.start}~${next.end}`);
    return;
  }

  const said = describeModifyResult(result);
  if (said.needsSiteCheck) {
    setStatusHtml(`${escapeHtml(said.text)} <a href="#" id="openSite">사이트에서 확인</a>`, 'error');
    openSiteOn('openSite');
  } else {
    setStatus(said.text, said.kind || 'error');
  }
}

/* ------------------------------------------------------- 자연어 찾기 */

/** 로컬 Claude CLI 다리가 연결돼 있는지 확인해 배지에 보여준다. */
async function checkCli() {
  el.cliState.textContent = '확인 중';
  el.cliState.className = 'badge';
  const probe = await nativeProbe();
  state.cli = probe.ok;
  state.cliError = probe.error;
  state.cliChecked = true;
  el.cliState.textContent = state.cli ? '연결됨' : '없음';
  el.cliState.className = `badge ${state.cli ? 'on' : 'off'}`;
  paintAskReady();
  // 패널을 열 때마다 확인하므로, 상태가 바뀔 때만 남긴다.
  logEvent('cli', state.cli, state.cli ? '로컬 Claude 다리 연결됨' : '로컬 Claude 다리 없음', undefined,
    { onlyIfChanged: true });
}

const ASK_PLACEHOLDER = '말로 찾는 회의실/차량';
/** 차량 탭에서 KTX 를 골랐을 때 — 같은 칸이 KTX 조회 조건을 읽는다(2026-11-06 사용자 지정: "차량 ktx 부분에도 채팅으로 조회 하는거 기능 차량이랑 동일하게 넣어줘"). */
const ASK_PLACEHOLDER_KTX = '말로 찾는 KTX';
const ASK_OFF_TEXT = 'claude가 연결되지 않았습니다';
const ASK_OFF_HINT = '연결 지침을 복사해 Claude Code·Codex 에 붙여 넣거나, 아래 설정에 API 키를 넣으면 쓸 수 있습니다';

/**
 * 회의실·차량의 문장 해석은 Claude 연결을 확인한다. KTX의 흔한 조건은
 * 로컬에서 즉시 읽을 수 있으므로 연결 확인을 기다리지 않는다.
 */
function paintAskReady() {
  const ktxAsk = isKtxAsk();
  const ready = ktxAsk || state.cli || !!state.apiKey;
  // 키 칸은 접혀 있다. 넣어 뒀는지는 펼치지 않아도 보이게 요약 줄에 적는다.
  el.apiKeyState.textContent = state.apiKey ? '저장됨' : 'CLI 가 없을 때만';
  el.ask.disabled = !ready;
  el.askGo.disabled = !ready || state.asking;
  document.querySelector('.ask')?.classList.toggle('off', !ready);
  // 차량 탭에서 KTX 를 골랐으면 같은 칸이 KTX 조회 조건을 읽는다(runKtxAsk) — 플레이스홀더와 예문이 그것을 말한다.
  el.ask.placeholder = ready ? (ktxAsk ? ASK_PLACEHOLDER_KTX : ASK_PLACEHOLDER) : ASK_OFF_TEXT;
  el.ask.title = ready
    ? (ktxAsk ? '예) 내일 아침 9시 부산에서 서울 가는 KTX 2명' : isCar() ? '예) 내일 오후 2시부터 3시간 쓸 차량' : '예) 내일 오후 2시, 8명이 쓸 회의실')
    : ASK_OFF_HINT;
  // 닿을 곳이 없으면 두 말 칸(말로 찾기·말로 채우기) 아래에 연결 지침 복사 줄을 낸다.
  // 확인이 끝나기 전에는 내지 않는다 — 패널을 열 때마다 잠깐 떴다 사라진다.
  const helpless = state.cliChecked && !ready;
  for (const p of document.querySelectorAll('.cli-help')) p.hidden = !helpless;
  // 머리(새로고침·설정 왼쪽)의 B(연결 지침 복사)는 rerp 의 B 와 같게 다리가 없으면 늘 — API 키로 말 찾기가 되는 중이어도 Help Chat·git 은 다리가 있어야 한다.
  // 그때는 옅게(.alt). 확인이 끝나기 전에는 숨긴다 (2026-10-23 사용자 지정: "LLM 연결이 안되어 있으면 이쪽에 … 복사하기 버튼을 넣어줘" · 10-24 "rerp의 B와 동일하게").
  if (el.cliGuideHead) {
    el.cliGuideHead.hidden = !state.cliChecked || state.cli;
    el.cliGuideHead.classList.toggle('alt', ready);
  }
  // 근태의 말로 채우기 칸은 규칙으로도 읽히니 잠그지 않되, 연결된 것으로 오인하지 않게 회색으로 내린다.
  attend.paintReady(!helpless);
  // 공문의 문서 넣는 곳도 같다 — 읽는 일은 Claude 만 하니, 닿지 않으면 회색으로 내리고 문서 없이 쓰기만 남긴다.
  gongmun.paintReady(!helpless);
  // 설정의 버튼은 API 키로 쓰고 있어도 CLI 가 없으면 남긴다.
  el.cliGuide.hidden = !state.cliChecked || state.cli;
  paintBridgeUses();
}

/**
 * 설정 → LLM 갈래의 "다리가 하는 일" 표(src/bridgeuse.js). 다리가 닿는지(state.cli) · API 키 · 브라우저 글자 뽑기 꾸러미(state.docText)가
 * 바뀔 때마다 다시 그린다 — paintAskReady 끝에서 부르니 다리 확인·키 변경에 따라오고, 꾸러미 확인은 init 이 끝나는 대로 따로 부른다.
 * 줄 하나: <li class="bridge-use is-on|alt|off" data-use=id><span class="bu-label">하는 일</span><span class="bu-via">어디로 가는지</span></li>
 */
function paintBridgeUses() {
  if (!el.bridgeUses) return;
  el.bridgeUses.textContent = '';
  for (const u of bridgeUses({ cli: state.cli, apiKey: state.apiKey, docText: state.docText })) {
    const li = document.createElement('li');
    li.className = `bridge-use is-${u.state}`;
    li.dataset.use = u.id;
    const label = document.createElement('span');
    label.className = 'bu-label';
    label.textContent = u.label;
    const via = document.createElement('span');
    via.className = 'bu-via';
    via.textContent = u.via;
    li.append(label, via);
    el.bridgeUses.append(li);
  }
}

/**
 * 연결 지침을 클립보드에 담는다. 확장은 다리를 스스로 놓지 못하므로, 이 PC 에서 명령을 돌릴 수 있는
 * 코딩 에이전트(Claude Code·Codex …)에 붙여 넣을 글을 만든다 — 확장 폴더·확장 ID·증상이 같이 들어간다.
 * 같은 브라우저에 rERP 확장이 있으면 그것도 이어서 연결하라고 적는다(findPeer — 2026-10-24 사용자 지정: "하나만 해도 둘다 할 수 있다").
 */
async function copyCliGuide(btn) {
  btn.disabled = true;
  try {
    const id = chrome.runtime.id || '';
    const text = bridgeGuide({
      id, ...(await bridgeRoot(id)), error: state.cliError,
      version: chrome.runtime.getManifest?.()?.version, userAgent: navigator.userAgent, peer: await findPeer(),
    });
    const ok = await copyText(text);
    // 머리의 B 는 한 글자 칸이라 ✓ / ✗ 만 — 글자 칸만 바꾼다
    const head = btn.querySelector('.cli-guide-head-text');
    flash(head || btn, head ? (ok ? '✓' : '✗') : (ok ? '복사됨 ✓' : '복사 실패'), ok ? 1800 : 4000);
    logEvent('cli-guide', ok, ok ? '연결 지침 복사' : '연결 지침 복사 실패');
  } finally {
    btn.disabled = false;
  }
}

const VIA_LABEL = { cli: '로컬 CLI', api: 'API 키', local: '규칙 해석' };

const isCar = () => state.mode === 'car';
/** 차량 탭에서 KTX 보기인가 — 말로 찾기 칸이 KTX 조회 조건을 읽는 때(ktxbox.js, 2026-11-06). ktx 는 아래에서 만든다(부를 때는 이미 있다). */
const isKtxAsk = () => isCar() && ktx.view() === 'ktx';
const isMineMode = () => state.mode === 'mine';
const isAttend = () => state.mode === 'attend';
const isGongmun = () => state.mode === 'gongmun';
const isRnd = () => state.mode === 'rnd';
const isMail = () => state.mode === 'mail';
/** 날짜 격자를 쓰지 않고 제 화면만 두는 탭(근태·공문·R&D·메일). */
const isPanelTab = () => isAttend() || isGongmun() || isRnd() || isMail();

/** 현황 탭 목록 위의 일일 업무 카드(e-Class 일일업무통계 대시보드의 내 것 — dwrbox.js). 현황을 읽을 때(loadMine) 같이 받는다. */
// 참여인력을 받은 적 없는 과제는 R&D 탭이 받아 온다(참여율 칸 — 2026-10-28). 일일 업무 짜기는 HR 근태현황(hrWorkPlan)을 읽고 디스패처로 쓴다(2026-10-29).
const dwr = createDwrBox({ fillStaff: () => rnd.fillStaff(), workPlan: (range) => hrWorkPlan(range), actions, workList: () => fetchWorkList() });

/** 근태 탭. 화면 조각은 attendpanel.js 가 들고 있고, 여기서는 탭을 오갈 때 보이고 숨기기만 한다. */
const attend = createAttendPanel({
  $, escapeHtml, logEvent, actions, openSetting: jumpToSetting, portalLogin,
  ai: () => ({ apiKey: state.apiKey, cli: state.cli }),
  // 근태를 올리거나 거둬들였으면 현황이 담아 둔 근태는 낡았다. 다음에 현황을 볼 때 다시 읽게 한다.
  onChanged: () => chrome.storage.local.remove(PLANS_KEY),
  // 출장·외근 폼의 차량 조회에서 빈 차량을 누르면 그 자리에서 차량을 신청한다.
  onCar: (pick) => reserveCarPick(pick),
});

/**
 * 비교작성 탭(2026-10-09 사용자 지정: "비교작성은 사이드패널이 아니라 크롬 탭에") — 이 페이지를 sidepanel.html?compare=<갈래> 로 크롬 탭에 열면
 * 공문 탭 하나만, 작성 내용(공문)과 읽은 내용을 두 칸으로 넓게 보인다(initCompareTab). 사이드패널의 공문 탭이 비교작성 단추로 연다.
 */
const COMPARE_KIND = new URLSearchParams(window.location.search).get('compare') || '';

/** 공문 탭. 화면 조각은 gongmunpanel.js 가 들고 있고, 여기서는 탭을 오갈 때 보이고 숨기기만 한다. */
const gongmun = createGongmunPanel({
  $, escapeHtml, logEvent, actions, openSetting: jumpToSetting, portalLogin,
  registerConsultMail: payload => mail.registerConsult(payload),
  consultOpinions: (order, opts) => mail.consultOpinions(order, opts),
  ai: () => ({ apiKey: state.apiKey, cli: state.cli }),
  me: () => state.myName,
  flash: (btn, text, ms) => flash(btn, text, ms),
  compareTab: COMPARE_KIND,
});

/** 공문 탭의 국제표준 업로드 칸(stdbox.js — 표준 PDF·ZIP 을 Standard Documents 게시판에 하나씩, board.standard 기록으로, 2026-10-30). 비교작성 탭에서는 서지 않는다. */
createStdBox({ actions, me: () => state.myName, compareTab: COMPARE_KIND });

/**
 * 차량 탭의 KTX 시간표 조회 칸. 날짜·시작 시는 공통 날짜 줄을 따른다.
 * 말로 찾기(같은 날 "차량 ktx 부분에도 채팅으로 조회 하는거 기능 차량이랑 동일하게") — 읽는 길(parse)은 회의실·차량과 같은 사다리(src/llm.js ktxSmart: 로컬 CLI → API 키 → 규칙 해석),
 * 읽은 출발일·시는 날짜 줄·시작 시간에 손으로 고친 것과 같은 이벤트로 넣는다(setWhen — 차량 현황도 그 날로 간다). 보기가 바뀌면 말로 찾기 칸의 플레이스홀더를 다시 그린다.
 */
const ktx = createKtxBox({
  actions, when: () => ({ date: el.date.value, hour: hours().start }),
  parse: (text, form) => ktxSmart(text, { apiKey: state.apiKey, today: todayStr(), useNative: state.cli, form }),
  setWhen: ({ date, hour }) => {
    const fire = (node, type) => node.dispatchEvent(new node.ownerDocument.defaultView.Event(type, { bubbles: true }));
    if (/^\d{4}-\d{2}-\d{2}$/.test(date || '') && el.date.value !== date) { el.date.value = date; fire(el.date, 'change'); }
    if (Number.isInteger(hour) && +el.hourStart.value !== hour && [...el.hourStart.options].some((o) => +o.value === hour)) {
      el.hourStart.value = String(hour);
      // 종료 시가 시작 시보다 앞서면 격자가 비므로 한 시간 뒤로 민다(날짜 줄의 규칙).
      if (+el.hourEnd.value <= hour) el.hourEnd.value = String(Math.min(hour + 1, 24));
      fire(el.hourStart, 'change');
    }
  },
  // 말로 찾은 차량 줄은 차량 보기의 것이다 — 남겨 두면 KTX 보기에서 눌러 보이지 않는 표의 칸이 골라진다.
  onView: () => { renderFound([]); setAskNote(''); paintAskReady(); },
});
createFlightBox({ actions, when: () => ({ date: el.date.value, hour: hours().start }), today: todayStr });

/** R&D 탭. 화면 조각은 rndpanel.js 가 들고 있고, 여기서는 탭을 오갈 때 보이고 숨기기만 한다. 공유 (SharePoint)의 fetch·저장소는 기본값(전역 fetch 와 rerp/spstore.js — 브라우저 로그인 쿠키, manifest *.sharepoint.com). */
const rnd = createRndPanel({
  $, escapeHtml, logEvent,
  copyText: (text) => copyText(text),
  flash: (btn, text, ms) => flash(btn, text, ms),
  // 내 이름(설정) — 공유 (SharePoint)의 책임자 판정(과제 폴더를 만들 수 있는 사람 — 장부의 과제책임자 == 내 이름)·변경이력의 by·연차 파일의 updatedBy.
  me: () => state.myName,
  // 공유 카드는 설정 › Plus 에 있다(2026-10-25) — R&D 탭의 링크 아이콘·참여인력 공유 아이콘이 꺼진 공유를 만나면 그리로.
  openPlus: () => { showSettings(true); choosePane('plus'); },
});

/**
 * R&D 탭의 과제 더하기·변경사항 카드(rndgen/ — 2026-10-16 사용자 지정: "＋ 누르면 YAML 파일을 넣던지 아니면 사업계획서를 넣으면 과제의 YAML 을 추출 …
 * 변경사항의 내용을 임의 형식으로 제공 하면 yaml 로 수정해서 업데이트"). 화면·LLM·원문 저장은 모두 rndgen/ 안이고 여기서는 잇기만 한다.
 * Claude 연결(로컬 CLI · API 키)은 부를 때마다 설정에서 읽는다.
 */
const rndgen = createRndGen({
  rnd, $, escapeHtml, logEvent,
  flash: (btn, text, ms) => flash(btn, text, ms),
  ai: () => ({ apiKey: state.apiKey, cli: state.cli }),
  today: todayStr,
});

/**
 * 메일 탭(2026-10-15 사용자 지정: "별도 폴더에 작성 … 지금 프로젝트와 가능한 분리해서") — 내가 보낸 메일의 회신을 받는 사람 조직마다 센다.
 * 화면·장부·금고·Outlook MCP(:5001)는 모두 mailtrack/ 안에 있고, 여기서는 탭을 오갈 때 보이고 숨기기만 한다(mailtrack/index.js).
 * MCP 주소·내 메일 주소·연결 확인은 설정 화면의 연결 갈래(#connOutlook)에 그린다(connRoot) — 나머지 메일 설정은 메일 탭에 남는다.
 * 일반 메일의 받을 것 제안·회신 확인(askMailAsks·askMailReceipt — 2026-12-17)과 회신의 수락·거부 판정(askMailReply — 2026-12-18)은 자문 서류 확인처럼 로컬 Claude CLI 로만(src/mailasks.js).
 * 미리보기(2026-12-18)의 PDF 쪽 그림은 브라우저 글자 뽑기 꾸러미의 pdf.js(doctext/browser.js pdfPreviewPages) — 누를 때 불러온다.
 * 자문 서류 송부(2026-12-19 — consultHandoff)는 src/consultsend.js: 메일의 배정으로 공문 탭의 자문 카드(gongmun.consultCardOf)를 찾아 과제의 행정 담당에게, 행위 mail.handoff 로.
 */
/** 자문 메일의 공문(썼는지·링크 — 2026-12-24) — 메일 목록의 자문 카드와 송부 글이 같이 쓴다. */
const consultDocs = createConsultDocs({ cardOf: it => gongmun.consultDocCard(it), link: (...a) => gongmun.linkConsultDoc(...a) });
const mail = createMailPanel({
  root: $('mail'), $, escapeHtml, logEvent, connRoot: $('connOutlook'),
  flash: (btn, text, ms) => flash(btn, text, ms), copyText: (text) => copyText(text),
  askConsultReceipt, readConsultText, consultBundle: consultBundleDeps, askMailAsks, askMailReceipt, askMailReply,
  renderPdf: (bytes, opts) => import('./doctext/browser.js').then((m) => m.pdfPreviewPages(bytes, opts)),
  clearConsultFiles: (done, open) => gongmun.clearConsultFiles(done, open),
  consultRound: it => gongmun.consultRound(it),
  consultSeries: it => gongmun.consultSeries(it),
  readConsultGroups: () => gongmun.readConsultGroups(),
  readConsultSends: () => gongmun.readConsultSends(),
  consultHandoff: createConsultSend({ actions, cardOf: (assignments) => gongmun.consultCardOf(assignments, { roster: true }), today: todayStr, docTitle: id => consultDocs.titleOf(id) }),
  consultDocs,
});

/**
 * 가이드(guide/ — 2026-12-24 사용자 지정: "뭐던 일단 클릭하면 어떠널 입력해야 하는지 … 마우스로 같은걸로 애니메이션으로 보여주고") — 머리의 가이드 단추를 켜면 보고 있는 화면에서
 * 다음에 누를 것과 적을 것을 화면 위의 마우스가 가리키고, 질문하기 단추는 물어볼 수 있는 창을 띄운다. 가리키기만 하고 누르거나 적지 않는다.
 * 패널과는 DOM 으로만 닿고(guide/flows — 화면마다의 안내), 여기서는 지금 갈래와 Claude 로 가는 길만 알려 준다.
 */
const guide = createGuide({
  where: () => ({ mode: state.mode, settings: state.settingsOpen }),
  ai: () => ({ apiKey: state.apiKey, cli: state.cli }),
  log: logEvent,
  save: (on) => {
    chrome.storage.local.set({ [GUIDE_KEY]: on });
    logEvent('setting', true, `가이드 ${on ? '켬' : '끔'}`);
  },
});

/** 내가 넣은 예약을 며칠간 기억한다. 지난 날짜는 버린다. */
const BOOKED_KEEP_DAYS = 30;

function pruneBooked(list) {
  const cut = new Date();
  cut.setDate(cut.getDate() - BOOKED_KEEP_DAYS);
  const cutStr = `${cut.getFullYear()}-${String(cut.getMonth() + 1).padStart(2, '0')}-${String(cut.getDate()).padStart(2, '0')}`;
  return (list || []).filter((b) => b.date >= cutStr).slice(-200);
}

function rememberBooked(entries) {
  state.justBooked = pruneBooked([...state.justBooked, ...entries]);
  chrome.storage.local.set({ justBooked: state.justBooked });
}

/**
 * 내 예약에 표시를 단다.
 *
 * 사이트는 본인 예약에만 수정/삭제 버튼을 붙이는데, 승인 전이라 그 버튼이 없거나
 * 화면이 달라 못 잡을 수 있다. 그러면 내가 넣고도 남의 예약처럼 보인다.
 * 그래서 넣은 기록(justBooked)과 내 이름도 같이 본다 — src/mine.js 와 같은 신호다.
 */
function markMine(day) {
  let changed = false;
  for (const r of day.reservations) {
    const hit = state.justBooked.find((b) =>
      b.mode === state.mode && b.date === day.date && b.room === r.room &&
      b.start < r.end && b.end > r.start);
    if (hit) r.fresh = true;
    if (r.mine) continue;
    if (hit || (state.myName && sameName(r.owner, state.myName))) {
      r.mine = true;
      changed = true;
    }
  }
  if (changed) {
    day.grid = buildGrid(day.rooms, day.reservations, hours(), { confident: day.confident });
  }
  // 격자에도 '방금' 표시를 옮긴다
  for (const row of day.grid) {
    const mine = day.reservations.filter((r) => r.room === row.room.name || r.room === row.room.value);
    for (const slot of row.slots) {
      const hit = mine.find((r) => r.fresh && r.start < slot.end && r.end > slot.start);
      if (hit) slot.fresh = true;
    }
  }
  return day;
}

/** 탭 줄의 모드 → 버튼. 차례는 src/tabpick.js 의 TAB_MODES 와 같다. */
const TAB_BUTTONS = { attend: el.tabAttend, gongmun: el.tabGongmun, rnd: el.tabRnd, mail: el.tabMail, room: el.tabRoom, car: el.tabCar, mine: el.tabMine };

/**
 * 설정(보이는 탭)대로 탭 줄을 그린다 — 끈 탭은 숨기되 지금 보고 있는 것이면 남긴다(src/tabpick.js 의 visibleTabs).
 * 설정의 체크박스도 같은 값으로 맞춘다(다른 창의 패널에서 바꿨을 때).
 */
function paintTabs() {
  const shown = visibleTabs(state.tabsOff, state.mode);
  for (const mode of TAB_MODES) TAB_BUTTONS[mode].hidden = !shown.includes(mode);
  for (const box of el.tabPicks.querySelectorAll('input[data-tab]')) box.checked = tabShown(state.tabsOff, box.dataset.tab);
}

/**
 * 탭 상태를 화면에 적용하고 다시 조회한다.
 * 같은 모드여도 그대로 진행한다 — 시작할 때 저장된 모드를 입히는 데도 쓰기 때문이다.
 */
function applyMode(mode, { keepSettings = false } = {}) {
  // 설정 화면 위로 탭이 불리면(홈 카드에서 온 건) 설정은 닫히고 그 탭이 선다 — 설정의 보이는 탭에서 보던 탭을 꺼서 옮길 때(keepSettings)는 열어 둔 채 뒤의 탭만 바꾼다.
  if (state.settingsOpen && !keepSettings) showSettings(false);
  state.mode = mode;
  state.picks = [];
  state.day = null;
  state.mine = [];

  const car = isCar();
  const mineTab = isMineMode();
  const attendTab = isAttend();
  const gongmunTab = isGongmun();
  const rndTab = isRnd();
  const mailTab = isMail();
  const panelTab = attendTab || gongmunTab || rndTab || mailTab;
  for (const [tab, on] of [[el.tabAttend, attendTab], [el.tabGongmun, gongmunTab], [el.tabRnd, rndTab], [el.tabMail, mailTab], [el.tabRoom, !car && !mineTab && !panelTab], [el.tabCar, car], [el.tabMine, mineTab]]) {
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', String(on));
  }
  paintTabs();   // 끈 탭이라도 보고 있는 동안은 탭 줄에 남고, 떠나면 사라진다

  const pageName = car ? '차량 이용' : '회의실 예약';
  el.appTitle.textContent = state.settingsOpen ? '설정' : screenTitleOf(mode);
  const openLabel = `${pageName} 페이지를 새 탭에서 열기`;
  el.openPageInline.title = openLabel;
  el.openPageInline.setAttribute('aria-label', openLabel);
  el.scheduleTitle.childNodes[0].nodeValue =
    mineTab ? 'WORKSPACE 현황 ' : car ? '차량 현황 ' : '회의실 현황 ';
  // 근태 화면에도 같은 클래스의 안내가 있고 문서에서 먼저 나온다. 예약 현황 쪽 것을 짚어서 고친다.
  document.querySelector('.schedule .selection-hint').textContent =
    mineTab ? '누르면 그 날짜·근태로 갑니다' : '빈 시간을 눌러 예약하세요';

  // 차량 신청 칸(행선지·동승자)은 차량 탭에서만 뜻이 있다.
  el.carFields.classList.toggle('hidden', !car);
  el.lblTitle.textContent = car ? '사용목적' : '회의 주제';
  el.title.placeholder = car ? '예) 고객사 방문 (선택)' : '예) 주간 업무회의';
  el.booking.classList.add('hidden');
  el.editNote.classList.add('hidden');
  state.editTarget = null;
  el.region.hidden = car || mineTab;
  el.region.parentElement.hidden = el.region.hidden;   // 단추 앞의 핀 그림까지 — 그림만 남으면 시작 시간과 겹친다
  // 말로 찾기는 회의실·차량, 그리고 차량 탭의 KTX 보기(2026-11-06)가 쓴다. 내 예약은 이미 지난 것을 보는 화면이라 뜻이 없다.
  document.querySelector('.ask')?.toggleAttribute('hidden', mineTab || panelTab);
  // 근태·공문·R&D 탭은 날짜 격자도 예약 칸도 쓰지 않는다. 통째로 숨기고 제 화면만 둔다.
  document.querySelector('.controls')?.toggleAttribute('hidden', panelTab);
  document.querySelector('.schedule')?.toggleAttribute('hidden', panelTab);
  // 칸 하나에 로고·입력·버튼이 한 줄로 들어가느라 제목 줄이 없다.
  // 그래서 플레이스홀더가 제목 몫을 하고, 탭별 예문은 툴팁으로 내린다.
  paintAskReady();

  // 내 예약은 날짜를 여러 날 훑는다. 시간대는 뜻이 없고 기간이 필요하다.
  document.querySelector('.hours-control')?.toggleAttribute('hidden', mineTab);
  el.spanControl?.toggleAttribute('hidden', !mineTab);
  el.grid.classList.toggle('hidden', mineTab);
  el.mineWrap.classList.toggle('hidden', !mineTab);
  dwr.toggle(mineTab);
  ktx.toggle(car);

  chrome.storage.local.set({ mode });
  if (!gongmunTab) gongmun.hide();
  if (!rndTab) rnd.hide();
  if (!mailTab) mail.hide();
  if (gongmunTab) {
    attend.hide();
    return gongmun.show();
  }
  if (rndTab) {
    attend.hide();
    return rnd.show();
  }
  if (mailTab) {
    attend.hide();
    return mail.show();
  }
  if (attendTab) return attend.show();
  attend.hide();
  return load();
}

/** 탭 클릭. 이미 그 모드면 아무것도 하지 않는다. */
function setMode(mode) {
  if (state.mode === mode) return;
  applyMode(mode);
}

/* ------------------------------------------------------------ 설정 화면 */

/** 마지막에 본 갈래를 두는 키 — 일반 general · LLM llm · 연결 conn · 공유 (Plus) plus(2026-10-25 — R&D 설정의 공유 카드를 옮김). */
const SETTINGS_PANE_KEY = 'settingsPane';
const SETTINGS_PANES = ['general', 'llm', 'conn', 'plus'];
const normalizePane = (v) => (SETTINGS_PANES.includes(v) ? v : 'general');
/** Teams·OneNote MCP 가 닿는지 볼 때 기다리는 시간(src/teams.js 의 probe 와 같다). */
const MCP_PROBE_MS = 2500;

/** 머리의 제목 — 보고 있는 탭의 이름. 설정 화면이 열려 있는 동안은 `설정` 이다(showSettings). */
const screenTitleOf = (mode) => ({ attend: '근태 신청', gongmun: '공문 작성', rnd: 'R&D 과제', mail: '메일 수신', mine: '현황', car: '차량 이용' })[mode] || '회의실 예약';

/**
 * 설정 화면을 열고 닫는다(2026-10-16 사용자 지정: "설정을 클릭하면 전체 설정만 볼 수 있게"). 열면 .app 에 settings-open 이 붙어 탭 줄·탭 내용이
 * 숨고(sidepanel.css) 제목이 `설정` 이 되며, 닫으면 보던 탭이 그대로 돌아온다 — 탭(state.mode)은 건드리지 않는다. 설정이 열린 채로 탭이 불리면
 * (홈 카드에서 온 건, 다른 창의 보이는 탭 바꾸기) applyMode 가 먼저 닫는다.
 */
function showSettings(on) {
  if (state.settingsOpen === on) return;
  state.settingsOpen = on;
  el.settingsBox.hidden = !on;
  document.querySelector('.app')?.classList.toggle('settings-open', on);
  el.settingsShortcut.setAttribute('aria-expanded', String(on));
  el.settingsShortcut.title = on ? '설정 닫기' : '설정 열기';
  el.settingsShortcut.setAttribute('aria-label', el.settingsShortcut.title);
  el.appTitle.textContent = on ? '설정' : screenTitleOf(state.mode);
  const page = document.scrollingElement || document.documentElement;
  if (on) {
    state.settingsScroll = page.scrollTop;   // 닫을 때 보던 자리로 돌아가게
    choosePane(state.settingsPane, { save: false });
    page.scrollTop = 0;
    el.settingsTabs.querySelector('.set-tab.active')?.focus({ preventScroll: true });   // Esc 가 바로 듣고, 키보드로도 갈래부터
  } else {
    page.scrollTop = state.settingsScroll;
  }
}

/** 갈래를 고른다 — 머리 줄의 탭과 아래 칸을 맞추고 저장한다. 일반이면 활동 로그를, 연결이면 메일 장부의 서버 주소를 그린다. */
function choosePane(name, { save = true } = {}) {
  const pane = normalizePane(name);
  state.settingsPane = pane;
  for (const btn of el.settingsTabs.querySelectorAll('[data-pane]')) {
    const on = btn.dataset.pane === pane;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', String(on));
    btn.tabIndex = on ? 0 : -1;   // 고른 갈래만 Tab 차례에 들고, 나머지는 ←·→ 로(role=tablist)
  }
  for (const box of el.settingsBox.querySelectorAll('.set-pane')) box.hidden = box.dataset.pane !== pane;
  if (save) chrome.storage.local.set({ [SETTINGS_PANE_KEY]: pane });
  if (pane === 'general') paintLog();
  if (pane === 'conn') mail.loadSettings();   // 메일 탭을 한 번도 열지 않았어도 저장된 MCP 주소·내 메일 주소가 보이게
  if (pane === 'conn' && state.settingsOpen) refreshMcpServer();   // 설정을 열어 연결 갈래가 보일 때만 다리에 묻는다(패널을 띄울 때마다 묻지 않게)
  if (pane === 'plus') rnd.showPlus();        // R&D 탭을 한 번도 열지 않았어도 공유 형편을 읽고 rERP 확장의 설정을 물어 그린다
}

/* 일반 갈래의 행위 명세 — 갈래 단추 → 종류 단추 → YAML 원본(src/specview.js). 같은 단추를 다시 누르면 접는다. */
const SPEC_GROUPS = specGroups(ACTIONS);
/** 경로 → 읽은 원본. 확장 꾸러미 안의 파일이라 패널이 열려 있는 동안 다시 읽지 않는다(고쳤으면 확장을 새로 고친다). */
const specTexts = new Map();

function specChip(text, data, extra = null) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'spec-chip';
  b.setAttribute('aria-pressed', 'false');
  Object.assign(b.dataset, data);
  b.append(text);
  if (extra) b.append(extra);
  return b;
}

function specSmall(cls, text) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

/** 갈래 단추 줄 — init 에서 한 번 그린다. 숫자는 그 갈래의 종류 수(공통 빼고). */
function paintSpecDomains() {
  el.specDomains.textContent = '';
  for (const g of SPEC_GROUPS) el.specDomains.append(specChip(g.title, { domain: g.domain }, specSmall('spec-n', String(g.files.length - 1))));
}

/** 갈래를 고른다('' 이면 접는다) — 종류 단추 줄을 그 갈래 것으로 다시 그리고 원본은 닫는다. */
function pickSpecDomain(domain) {
  state.specDomain = domain;
  for (const b of el.specDomains.children) b.setAttribute('aria-pressed', String(b.dataset.domain === domain));
  const g = SPEC_GROUPS.find((x) => x.domain === domain);
  el.specKinds.textContent = '';
  for (const f of g?.files || []) {
    const planned = f.status === 'planned';
    const b = specChip(f.label, { key: f.key }, planned ? specSmall('spec-tag', '예정') : null);
    if (planned) {
      b.classList.add('is-planned');
      b.title = '예정(planned) — 기능은 있어도 아직 행위 층(관문·디스패처)을 거치지 않습니다. 2단계에 옮깁니다';
    }
    el.specKinds.append(b);
  }
  el.specKinds.hidden = !g;
  pickSpecFile('');
}

/** 파일을 고른다('' 이면 닫는다) — 꾸러미 안의 YAML 을 읽어 그대로 보인다. 읽는 사이 다른 것을 골랐으면 늦게 온 글은 버린다. */
async function pickSpecFile(key) {
  state.specKey = key;
  for (const b of el.specKinds.children) b.setAttribute('aria-pressed', String(b.dataset.key === key));
  const f = SPEC_GROUPS.find((x) => x.domain === state.specDomain)?.files.find((x) => x.key === key);
  el.specFile.hidden = !f;
  if (!f) return;
  el.specPath.textContent = f.path;
  if (specTexts.has(f.path)) { paintYaml(specTexts.get(f.path)); return; }
  el.specOut.textContent = '읽는 중…';
  let text = null;
  let fail = '';
  try {
    const res = await fetch(chrome.runtime.getURL(f.path));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    text = await res.text();
    specTexts.set(f.path, text);
  } catch (err) {
    fail = `읽지 못했습니다 — ${f.path} (${err?.message || err})`;
  }
  if (el.specPath.textContent !== f.path || state.specKey !== key) return;
  if (text == null) el.specOut.textContent = fail;
  else paintYaml(text);
}

/**
 * 원본을 편집기처럼 칠해 그린다(src/specview.js yamlLines — 키·값·따옴표 글·수·주석). 줄마다 블록이라, 좁은 패널에서 접혀도 이어지는 줄이
 * 제 들여쓰기 아래에 선다(--ind 매단 들여쓰기 — sidepanel.css .spec-out .yl). 글자는 원본 그대로라 골라 복사해도 같다.
 */
function paintYaml(text) {
  const lines = yamlLines(text);
  const frag = document.createDocumentFragment();
  lines.forEach((line, i) => {
    const row = document.createElement('span');
    row.className = 'yl';
    row.style.setProperty('--ind', String(line.ind));
    for (const p of line.parts) {
      if (!p.c) { row.append(p.t); continue; }
      const s = document.createElement('span');
      s.className = `y-${p.c}`;
      s.textContent = p.t;
      row.append(s);
    }
    if (i < lines.length - 1) row.append('\n');
    frag.append(row);
  });
  el.specOut.replaceChildren(frag);
}

/** 원본 칸의 높이 — 오른쪽 아래 손잡이로 끌어 바꾸면(CSS resize) 기억했다가 다음에 그 높이로 연다. */
const SPEC_HEIGHT_KEY = 'specHeight';
const SPEC_MIN_HEIGHT = 96;

function watchSpecHeight(saved) {
  if (Number.isFinite(saved) && saved >= SPEC_MIN_HEIGHT) el.specOut.style.height = `${Math.round(saved)}px`;
  let kept = el.specOut.style.height;
  if (typeof ResizeObserver !== 'function') return;
  let timer = 0;
  // 손잡이로 끌면 브라우저가 인라인 height 를 적는다. 접고 펼 때는 그대로라 저장하지 않는다.
  new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const h = el.specOut.style.height;
      if (!h || h === kept) return;
      kept = h;
      chrome.storage.local.set({ [SPEC_HEIGHT_KEY]: Math.round(parseFloat(h)) });
    }, 400);
  }).observe(el.specOut);
}

/** 일반 갈래의 보이는 탭 아래 알림 줄 — 설정 화면이 열려 있으면 예약 현황의 상태 줄은 숨어 있어 거기 적어도 보이지 않는다. */
function settingsNote(text, kind = '') {
  el.setNote.className = `status set-note${kind ? ` ${kind}` : ''}`;
  el.setNote.textContent = text;
}

/**
 * 설정의 한 칸으로 간다 — 빈 곳으로 가는 단추(src/jump.js)가 부른다(2026-10-16 사용자 지정: "반드시 들어가야 하는 거면 빈곳을 찾아갈 수 있는
 * 바로가기 버튼을 넣어줘"). 설정 화면을 열고 갈래를 고른 뒤 그 칸에 초점을 두고 윤곽선을 잠깐 켠다. 근태·공문 패널도 deps.openSetting 으로 쓴다.
 */
function jumpToSetting(pane, id) {
  showSettings(true);
  choosePane(pane);
  flashFocus(document.getElementById(id));
}

/** 관문이 막은 빈 곳으로 가는 단추의 표 — 회의실·차량 기록의 칸(회의주제·행선지·동승자)과 사전설정(내 이름)마다 어디로 갈지. */
const JUMPS = {
  input: { title: () => flashFocus(el.title), place: () => flashFocus(el.place), passenger: () => flashFocus(el.passenger) },
  preset: { me: { label: '내 이름', go: () => jumpToSetting('general', 'myName') } },
};

/** 글을 적는 칸인가(API 키·내 이름·MCP 주소 …) — 체크박스·단추는 아니다. */
const isTextField = (t) => t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes(t.type));

/**
 * 연결 갈래의 Teams·OneNote MCP — 닿는지 본다(initialize → tools/list, src/teams.js 의 connect). 서버가 없는 PC 가 보통이라 던지지 않고
 * 배지에 적는다. Outlook 은 메일 탭이 제 칸(connOutlook)에서 본다.
 */
const MCP_CHECKS = {
  teams: { label: 'Teams MCP', url: TEAMS_MCP_URL, badge: () => el.connTeamsState, button: () => el.connTeamsCheck,
    verdict: (tools) => (tools.includes(FILE_TOOL) ? '연결됨 · 파일 보내기 가능' : '연결됨 · 파일 보내는 도구 없음') },
  onenote: { label: 'OneNote MCP', url: ONENOTE_MCP_URL, badge: () => el.connNoteState, button: () => el.connNoteCheck,
    verdict: (tools) => `연결됨 · 도구 ${tools.length}개` },
};
async function checkMcp(which) {
  const c = MCP_CHECKS[which];
  const badge = c.badge();
  const btn = c.button();
  btn.disabled = true;
  badge.textContent = '확인 중…';
  badge.classList.remove('on', 'off');
  badge.classList.add('checking');
  badge.title = '';
  try {
    const mcp = await mcpConnect(c.url, fetch, MCP_PROBE_MS, c.label);
    const tools = ((await mcp.call('tools/list', {}))?.tools || []).map((t) => t.name);
    badge.textContent = c.verdict(tools);
    badge.classList.add('on');
    badge.title = tools.join(', ');
    logEvent('setting', true, `${c.label} 연결 확인 — ${badge.textContent}`);
  } catch (err) {
    badge.textContent = '닿지 않음';
    badge.classList.add('off');
    badge.title = String(err?.message || err);
    logEvent('setting', false, `${c.label} 연결 확인 — 닿지 않음: ${badge.title}`);
  } finally {
    badge.classList.remove('checking');
    btn.disabled = false;
  }
}

/**
 * 연결 갈래의 MCP 서버 카드 — 세 연결이 쓰는 KR_MS365_mcp 서버를 이 PC 에 설치·업데이트하고 켠다(2026-12-25). 일은 다리가 떼어 띄운 실행기가 하고
 * (native/mcpserver.mjs), 여기는 형편을 물어 그린다(글은 src/mcpserver.js 의 mcpServerView). 작업이 도는 동안은 2초마다 다시 묻는다 — 연결 갈래가 보일 때만.
 */
const mcpServer = { timer: 0, running: '', spec: null };
function paintMcpServer(s) {
  const v = mcpServerView(s);
  el.mcpRepo.textContent = v.repo || mcpServer.spec?.repo || '—';
  el.mcpDir.textContent = v.dir || '—';
  el.mcpState.textContent = v.badge;
  el.mcpState.title = v.title;
  el.mcpState.classList.remove('on', 'off', 'checking');
  if (v.tone) el.mcpState.classList.add(v.tone);
  el.mcpNote.textContent = v.note;
  el.mcpNote.hidden = !v.note;
  el.mcpNote.classList.toggle('bad', v.bad);
  el.mcpInstall.hidden = !v.install;
  if (v.install) el.mcpInstall.textContent = v.install;
  el.mcpUpdate.hidden = !v.update;
  el.mcpStart.hidden = !v.start;
  for (const b of [el.mcpCheck, el.mcpInstall, el.mcpUpdate, el.mcpStart]) b.disabled = v.busy;
}
async function refreshMcpServer() {
  clearTimeout(mcpServer.timer);
  if (!mcpServer.spec) mcpServerSpec().then((spec) => { mcpServer.spec = spec; if (spec && el.mcpRepo.textContent === '—') el.mcpRepo.textContent = spec.repo; });
  const s = await askMcpServer('mcpStatus');
  paintMcpServer(s);
  const job = s?.job;
  if (job?.state === 'running') {
    mcpServer.running = job.id;
    if (state.settingsOpen && state.settingsPane === 'conn') mcpServer.timer = setTimeout(refreshMcpServer, 2000);
  } else if (mcpServer.running && job?.id === mcpServer.running) {
    // 보고 있던 작업이 끝났다 — 결과를 활동 로그에 한 줄.
    mcpServer.running = '';
    logEvent('setting', job.state === 'done', `MCP 서버 ${job.kind} — ${job.state === 'done' ? (job.lines?.at(-1) || '끝남') : job.error}`);
  }
}
async function runMcpServer(task, extra = {}) {
  for (const b of [el.mcpCheck, el.mcpInstall, el.mcpUpdate, el.mcpStart]) b.disabled = true;
  const r = await askMcpServer(task, extra);
  if (r?.ok) mcpServer.running = r.id;
  else if (r?.kind !== 'busy') logEvent('setting', false, `MCP 서버 ${task} — ${r?.error || '실패'}`);
  await refreshMcpServer();
  // 띄우지 못한 까닭(다리 없음·실행기 실패)은 형편에 남지 않으니 여기서 적는다.
  if (r && !r.ok && r.kind !== 'busy' && r.bridge !== false && !r.old) { el.mcpNote.textContent = r.error || '요청하지 못했습니다'; el.mcpNote.hidden = false; el.mcpNote.classList.add('bad'); }
}

/* ------------------------------------------------------------ 내 예약 */

const WHY_LABEL = { name: '이름 일치', booked: '내가 넣음' };

/** 내 이름을 기억한다. 내 예약 판정에 쓴다. */
function rememberName(name) {
  const value = String(name || '').trim();
  if (!value || value === state.myName) return;
  state.myName = value;
  el.myName.value = value;
  chrome.storage.local.set({ myName: value });
}

/**
 * 내 예약 한 줄의 취소·수정 버튼. 회의실과 차량이 같다.
 *
 * 둘 다 삭제 손잡이(행의 취소 버튼 또는 fn_del 번호)가 있어야 누를 수 있다. 없으면 **왜 못 누르는지**를
 * 버튼에 적어 둔다 — 눌렀는데 아무 일도 없으면 고장난 줄 안다.
 */
function mineRowButtons(it, i) {
  if (!canDelete(it.record?.del)) {
    const why = '삭제 정보를 찾지 못했습니다. 사이트에서 해주세요';
    return `<button class="mi-cancel" disabled title="${why}">취소</button>`;
  }
  return `<button class="mi-edit ghost small" data-edit="${i}" title="취소하고 새 시간으로 다시 넣습니다">수정</button>`
    + `<button class="mi-cancel" data-cancel="${i}" title="이 예약을 취소합니다">취소</button>`;
}

/* 근태(출장·휴가 …)도 현황에 같이 보인다. 읽어 담아 두는 일은 src/plans.js 가 한다 — 홈의 WORKSPACE 카드
   (배경이 대신 읽는다)와 같은 것을 쓰므로, 한쪽이 오늘 읽어 두면 다른 쪽은 HR 을 열지 않는다. */
const loadPlans = (start, { force = false } = {}) => readPlans(start, { force, listDocs: hrListDocs });

const clockMinutes = (t) => (/^\d{2}:\d{2}$/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : 0);

/** 근태 한 건을 예약 목록의 한 줄 모양으로 바꾼다. 시각이 없는 건(전일 휴가)은 timed 가 거짓이다. */
const planRow = (p) => ({
  kind: 'attend', label: p.label, room: p.gubun || '', title: p.reason || '', status: p.status, docNo: p.docNo,
  timed: !!(p.start && p.end), from: { date: p.from, minutes: clockMinutes(p.start) }, to: { date: p.to, minutes: clockMinutes(p.end) },
});

/** 현황의 근태 한 줄. 취소·수정 버튼은 없다 — 누르면 근태 탭으로 가서 거기서 한다. */
function planRowHtml(it, i) {
  const sameDay = it.from.date === it.to.date;
  const span = (d) => (it.timed ? `${shortLabel(d.date)} ${fmtTime(d.minutes)}` : shortLabel(d.date));
  const when = sameDay
    ? `${dayLabel(it.from.date)} ${it.timed ? `${fmtTime(it.from.minutes)}~${fmtTime(it.to.minutes)}` : it.room}`.trim()
    : `${span(it.from)} ~ ${span(it.to)}`;
  return `<li data-i="${i}" class="mi-attend" title="누르면 근태 탭으로 갑니다">`
    + `<span class="mi-kind attend">${escapeHtml(it.label)}</span>`
    + '<span class="mi-main">'
    + `<span class="mi-when${sameDay ? '' : ' mi-span'}">${escapeHtml(when)}</span>`
    + (it.status ? `<span class="mi-status">${escapeHtml(it.status)}</span>` : '')
    + (it.title ? `<span class="mi-sub"><span class="mi-title">${escapeHtml(it.title)}</span></span>` : '')
    + '</span></li>';
}

function renderMine(items, note) {
  state.mine = items;
  el.roomCount.textContent = String(items.length);
  el.roomCount.title = note;
  el.mineEmpty.classList.toggle('hidden', items.length > 0);

  el.mineList.innerHTML = items.map((it, i) => {
    if (it.kind === 'attend') return planRowHtml(it, i);
    const sameDay = it.from.date === it.to.date;
    const when = sameDay
      ? `${dayLabel(it.from.date)} ${fmtTime(it.from.minutes)}~${fmtTime(it.to.minutes)}`
      : `${shortLabel(it.from.date)} ${fmtTime(it.from.minutes)} ~ ${shortLabel(it.to.date)} ${fmtTime(it.to.minutes)}`;
    const why = WHY_LABEL[it.why] || '';
    return `<li data-i="${i}" title="누르면 ${escapeHtml(it.from.date)} 로 이동합니다">` +
      `<span class="mi-kind ${it.kind}">${it.kind === 'car' ? '차량' : '회의실'}</span>` +
      '<span class="mi-main">' +
        `<span class="mi-when${sameDay ? '' : ' mi-span'}">${escapeHtml(when)}</span>` +
        (it.status ? `<span class="mi-status">${escapeHtml(it.status)}</span>` : '') +
        '<span class="mi-sub">' +
          `<span class="mi-room">${escapeHtml(it.room)}</span>` +
          (it.title ? `<span class="mi-title">${escapeHtml(it.title)}</span>` : '') +
        '</span>' +
      '</span>' +
      (why ? `<span class="mi-why" title="이 건을 내 것으로 본 근거">${why}</span>` : '') +
      mineRowButtons(it, i) +
      '</li>';
  }).join('');
}

/**
 * 고른 날부터 한 달(고른 기간)간 내 예약만 모은다.
 *
 * 직접 훑지 않고 **세 탭이 함께 쓰는 캐시**에 그 날짜들을 채워 달라고 한다. 한 달은 하루에 한 번
 * 미리 훑어 두므로 보통은 기다릴 것이 없다. 아직 훑는 중이면 담기는 대로
 * 목록이 차오른다 — 서른 날을 다 기다린 뒤에야 첫 줄이 보이면 아무것도 안 하는 것처럼 보인다.
 *
 * **오늘 읽어 둔 날은 다시 읽지 않는다.** 그 사이 격자에서 조회했거나 이 확장으로 예약·취소한 날은
 * 그때 새로 담기고, 나머지는 ↻(force)를 눌러야 다시 훑는다. 그래서 언제 읽은 것인지(동기화 시각)를 같이 적는다.
 *
 * **못 읽은 날은 결과에서 빼고 몇 일이 빠졌는지 말한다.** 못 읽은 날을 조용히 넘기면
 * "내 예약이 없다"는 거짓말이 된다.
 */
async function loadMine(sequence, { force = false } = {}) {
  const start = el.date.value || todayStr();
  const dates = datesFrom(start, spanDays());
  const span = `${shortLabel(start)}~${shortLabel(addDays(start, spanDays() - 1))}`;

  // 일일 업무 카드는 예약 훑기와 따로 받는다 — 기다리지 않는다. 10분 안이면 받아 둔 것을 그리고, ↻ 면 다시 받는다.
  dwr.show({ force });
  el.mineWrap.setAttribute('aria-busy', 'true');
  el.refresh.disabled = true;
  el.refresh.classList.add('spin');

  // 다녀온 출장을 고르는 규칙(몇 주까지 남기는가 · 사후정산을 완료했거나 증빙을 보낸 것은 뺌) — 홈 카드·근태 탭과 같은 것을
  // 저장소에서 읽는다(src/settling.js). 읽히기 전에는 기본 규칙(4주)으로 그린다.
  let rule = {};

  /**
   * 지금까지 담긴 것만으로 목록을 그린다. 훑는 동안 여러 번 불린다.
   * 예약과 근태를 한 목록에 날짜순으로 섞는다. 돌려주는 items 는 예약만이다(건수를 따로 말하려고).
   */
  const paint = () => {
    const got = collectMine(store.list(dates), { name: state.myName, booked: state.justBooked });
    // 출장은 다녀온 뒤 4주까지(홈 카드와 같은 규칙 — 고른 기간) — 다녀온 출장의 여비를 정산해야 한다. 정산이 끝난 것은 뺀다(rule).
    const plans = plansToShow(state.plans.items, start, dates[dates.length - 1], rule).map(planRow);
    const all = [...got.items, ...plans].sort((a, b) =>
      a.from.date.localeCompare(b.from.date) || a.from.minutes - b.from.minutes);
    renderMine(all, `${span} 예약 ${got.items.length}건 · 근태 ${plans.length}건`);
    state.loadedAt = store.oldest(dates);
    paintStamp();
    return { ...got, plans };
  };

  setStatus(store.covers(dates) ? '미리 훑어 둔 내 예약입니다.' : '내 예약을 찾는 중...');
  paint();

  // 근태는 예약 훑기와 따로 읽는다. HR 이 느리거나 막혀도 예약 목록을 붙잡지 않고, 읽히는 대로 끼워 넣는다.
  let scan = null;
  let stopped = false;
  /** 다 훑은 뒤의 목록과 한 줄 요약. 근태가 나중에 읽히면 한 번 더 불린다. */
  const finish = () => {
    const { items, skipped, plans } = paint();
    // 회의실·차량을 따로 훑으므로 못 읽은 기록은 한 날에 둘까지 나온다. 날짜 수로 센다.
    const skippedDates = new Set(skipped.map((s) => s.date));
    const unread = dates.filter((d) => !store.get('room', d) || !store.get('car', d));
    const parts = [`${span} · ${dates.length}일 훑음 · 내 예약 ${items.length}건 · 근태 ${plans.length}건`];
    if (!state.myName) parts.push('이름을 넣으면 더 정확합니다');
    if (skippedDates.size) parts.push(`⚠ ${skippedDates.size}일은 확인 불가라 제외`);
    if (unread.length) parts.push(`⚠ ${unread.length}일은 아예 읽지 못했습니다`);
    if (state.plans.error) parts.push(`⚠ 근태는 읽지 못했습니다(${state.plans.error})`);
    parts.push(...scan.failed);
    const bad = skippedDates.size || unread.length || scan.failed.length || state.plans.error;
    setStatus(parts.join(' · '), bad ? 'error' : '');
  };
  const repaint = () => {
    if (sequence !== loadSequence || stopped) return;
    if (scan) finish();
    else paint();
  };
  /** 규칙을 읽어 다시 그린다. 다녀온 출장이 남아 있는데 여비계산서의 단계를 모르면 목록을 읽어(하루에 한 번) 한 번 더 고른다. */
  let stagesRead = false;
  const applyRule = async () => {
    rule = await tripRule();
    repaint();
    const due = plansToShow(state.plans.items, start, start, rule).some((p) => p.to < start);
    if (!due || stagesRead || (rule.stages && !force)) return;
    stagesRead = true;
    await loadStages({ list: tripList, force });
    rule = await tripRule();
    repaint();
  };
  applyRule().catch(() => {});
  loadPlans(start, { force: force || !!state.plans.authError }).then((plans) => {
    if (sequence !== loadSequence || stopped) return;
    state.plans = plans;
    if (plans.authError) portalLogin.open(plans.authError);
    repaint();
    applyRule().catch(() => {});
  });

  const off = onScanDay(() => { if (sequence === loadSequence) paint(); });
  try {
    scan = await ensureDays(dates, { force });
  } finally {
    off();
  }
  if (sequence !== loadSequence) return;

  el.mineWrap.setAttribute('aria-busy', 'false');
  el.refresh.disabled = false;
  el.refresh.classList.remove('spin');

  // 한 날도 못 읽었는데 로그인이 끊긴 것이면, 목록이 아니라 그 사실을 보여줘야 한다.
  const read = store.list(dates);
  state.authFailed = !!scan.authError;
  if (scan.authError) portalLogin.open(scan.authError);
  if (scan.authError && !read.length) {
    stopped = true;
    el.mineList.innerHTML = '';
    el.mineEmpty.classList.add('hidden');
    el.roomCount.textContent = '';
    showLogin(scan.authError);
    return;
  }

  finish();
}

/**
 * 근태 탭으로 가서 그 건의 카드를 펴 보인다. 근태 탭은 열 때마다 신청 내역을 다시 읽으므로 다 읽은 뒤에 부탁한다 —
 * 먼저 부탁하면 읽기 전의 목록에서 펴고 끝나, 다시 그린 목록에서는 그 카드가 보이는 자리에 있지 않다.
 */
async function openAttend(docNo, { send = false } = {}) {
  await applyMode('attend');
  if (docNo) attend.seek({ docNo, send });
}

/** 목록에서 한 건을 누르면 그 날짜·종류 화면으로 간다. 근태 건은 근태 탭으로 가서 그 카드를 편다. */
function openMineItem(i) {
  const it = state.mine[i];
  if (!it) return;
  if (it.kind === 'attend') return openAttend(it.docNo);
  el.date.value = it.from.date;
  return applyMode(it.kind === 'car' ? 'car' : 'room');
}

/**
 * 홈의 WORKSPACE 카드가 남긴 "이 날짜로 가 달라"는 부탁을 읽고 지운다.
 * 묵은 것은 무시한다 — 며칠 전에 눌러 둔 것이 다음에 패널을 열 때 튀어나오면 안 된다.
 */
async function takeHomeJump() {
  const got = await chrome.storage.local.get(HOME_JUMP_KEY);
  const jump = got?.[HOME_JUMP_KEY];
  if (!jump) return null;
  Promise.resolve().then(() => chrome.storage.local.remove(HOME_JUMP_KEY)).catch(() => {});
  if (!/^\d{4}-\d{2}-\d{2}$/.test(jump.date || '') || Date.now() - (jump.at || 0) > HOME_JUMP_TTL_MS) return null;
  return jump;
}

/**
 * 부탁받은 날짜·종류로 간다. 내 예약 목록에서 한 줄을 누른 것과 같다. 근태 건이면 근태 탭으로 가서 그 건(docNo)의 카드를 편다.
 * 출장 줄의 `보내기`에서 왔으면 그 출장 카드의 여비증빙 송부 칸까지 간다(attendpanel.js 의 seek).
 */
function applyHomeJump(jump) {
  // 출퇴근 위반 줄의 `변경`(2026-10-27) — 근태 탭의 유연으로 가서 그 날의 변경 칸을 편다.
  if (jump.mode === 'attend' && jump.focus === 'commute') return Promise.resolve(applyMode('attend')).then(() => attend.seekCommute(jump.date));
  if (jump.mode === 'attend') return openAttend(jump.docNo, { send: jump.focus === 'send' });
  el.date.value = jump.date;
  return applyMode(jump.mode === 'car' ? 'car' : 'room');
}

function setAskNote(msg, kind = '') {
  el.askNote.className = `ask-note ${kind}`;
  el.askNote.textContent = msg;
}

function renderFound(found, skipped, kind = 'room') {
  state.found = found;
  state.foundKind = kind;
  if (!found.length) {
    el.askList.innerHTML = '';
    return;
  }
  const car = kind === 'car';
  el.askList.innerHTML = found.slice(0, 40).map((r, i) => {
    const seat = r.room.seats ? `<span class="ak-seat">${r.room.seats}석</span>` : '';
    const md = r.date.slice(5).replace('-', '/');
    return `<li data-i="${i}" title="누르면 그 날로 옮겨 이 칸을 골라 둡니다">` +
      `<span class="ak-date">${md}</span>` +
      `<span class="ak-room">${escapeHtml(r.room.label || r.room.name)}</span>` +
      (car ? '<span class="ak-kind">차량</span>' : seat) +
      `<span class="ak-time">${r.label}</span></li>`;
  }).join('');
  void skipped;
}

/**
 * KTX 보기의 말로 찾기(2026-11-06 사용자 지정: "차량 ktx 부분에도 채팅으로 조회 하는거 기능 차량이랑 동일하게 넣어줘") — 같은 칸·같은 사다리(src/llm.js ktxSmart)로 말을 읽어
 * KTX 조회 칸과 날짜 줄에 채우고 바로 조회한다(ktxbox.js ask — ktx.search 기록은 by llm 이라 활동 로그에 말과 길이 남는다). 후보 목록(askList)은 쓰지 않는다 — 열차는 KTX 칸의 목록에 선다.
 * 읽은 조건이 하나도 없으면 ask 가 던진다 — 채우지도 조회하지도 않고 그 까닭을 적는다(디스패처 전이라 여기서 활동 로그에 남긴다).
 */
async function runKtxAsk(text) {
  state.asking = true;
  el.askGo.disabled = true;
  el.askList.innerHTML = '';
  state.found = [];
  setAskNote('조건을 해석하는 중...');
  try {
    const r = await ktx.ask(text);
    const via = VIA_LABEL[r.via] || r.via;
    const parts = [`[${via}] ${r.read} → KTX ${r.head}`, r.ok ? `열차 ${r.rows}편` : `조회하지 못했습니다 — ${r.error}`];
    if (r.note) parts.push(r.note);
    setAskNote(parts.join(' · '), r.ok ? '' : 'error');
  } catch (err) {
    setAskNote(err.message, 'error');
    logEvent('ask', false, `"${text}" — ${err.message}`, { kind: 'ktx' });
  } finally {
    state.asking = false;
    paintAskReady();
  }
}

async function runAsk() {
  // Claude 가 없으면 칸이 잠겨 있다. 엔터로도 들어오지 못하게 여기서도 막는다.
  if (el.ask.disabled) return;
  const text = el.ask.value.trim();
  if (!text) return;
  // 차량 탭에서 KTX 를 골랐으면 KTX 조회 조건이다 — 후보 목록 대신 KTX 칸의 열차 목록에 선다(2026-11-06).
  if (isKtxAsk()) return runKtxAsk(text);

  // 물어본 탭을 붙잡아 둔다. 찾는 동안 탭을 옮겨도 결과는 물어본 곳 것이고,
  // 누를 때 그 탭으로 도로 옮겨 준다.
  const run = currentRunner();
  const { kind } = run;

  state.asking = true;
  el.askGo.disabled = true;
  el.askList.innerHTML = '';
  state.found = [];
  setAskNote('조건을 해석하는 중...');

  // run 까지 갔는지 — 실행기가 던진 것은 디스패처가 기록하고, 그 전(조건 해석·기록 짓기)의 실패는 여기서 남긴다.
  let ran = false;
  try {
    const parsed = await parseSmart(text, {
      apiKey: state.apiKey, today: todayStr(), useNative: state.cli, kind,
    });
    // 여기 온 조건은 입력 명세의 관문을 지난 것이다. 그 종류가 받지 않는 조건(차량의 좌석 수·지역)은
    // 관문이 비우고 parsed.note 에 적어 준다 — 인원 조건을 그대로 두면 모든 차가 걸러진다.
    const { filter } = parsed;
    const via = VIA_LABEL[parsed.via] || parsed.via;
    const { noun } = run;
    setAskNote(`[${via}] ${filter.summary} — 후보를 찾는 중...`);

    // 말로 찾기는 조회 행위(<갈래>.search — 확인 없이 돈다)다. LLM 이 지은 조각이라 by:llm 으로 초안 모드로 짓고, run 이 실행 모드로 다시 본다.
    // 로컬 CLI 가 실패해 규칙 해석으로 내려간 사정(parsed.note)은 기록 문장에 남긴다 — 결과는 나와도 고칠 거리다.
    const { record } = actions.build(`${kind}.search`, {
      input: filter, preset: await presetFor(`${kind}.search`), by: 'llm', via: parsed.via, mode: 'draft',
    });
    ran = true;
    const { results, skipped, dates } = await actions.run(record, {
      onProgress: (date, i, n) => {
        setAskNote(`[${via}] ${filter.summary} — ${date} 조회 중 (${i}/${n})`);
      },
      loadDay: run.loadDay,
      text: `"${text}" → [${via}] ${noun} 조회`,
      data: { kind, via: parsed.via, costUsd: parsed.costUsd },
      outcome: async (r) => ({
        text: `"${text}" → [${via}] ${noun} 빈 시간 ${r.results.length}건${parsed.note ? ` (${parsed.note})` : ''}`,
        data: { kind, via: parsed.via, costUsd: parsed.costUsd, days: r.dates.length, skipped: r.skipped.length },
      }),
    });

    renderFound(results, skipped, kind);

    const parts = [`[${via}] ${noun} ${dates.length}일 조회 · 빈 시간 ${results.length}건`];
    if (parsed.guessed) parts.push('날짜·시간을 못 읽어 기본값으로 봤습니다');
    if (parsed.note) parts.push(parsed.note);
    if (skipped.length) parts.push(`⚠ ${skipped.length}일은 확인 불가라 제외`);
    if (dates.length >= MAX_DAYS) parts.push(`최대 ${MAX_DAYS}일까지만 봅니다`);
    setAskNote(parts.join(' · '), skipped.length ? 'error' : '');
  } catch (err) {
    setAskNote(err.message, 'error');
    if (!ran) logEvent('ask', false, `"${text}" — ${err.message}`, { kind });
  } finally {
    state.asking = false;
    paintAskReady();
  }
}

/**
 * 찾은 후보를 누르면 **바로 예약할 수 있는 자리까지** 데려다 놓는다.
 * 그 탭·날짜·지역으로 옮기고, 시간대를 넓혀 그 칸을 골라 둔 뒤 입력칸에 손을 놓는다.
 */
async function applyFound(i) {
  const r = state.found[i];
  if (!r) return;
  const kind = state.foundKind || 'room';

  el.date.value = r.date;
  if (kind === 'room' && r.region) state.region = r.region;
  paintRegion();

  // 후보가 화면 시간대 밖이면 골라낼 칸이 없다. 먼저 넓힌다.
  const want = widenHours(hours(), r.start, r.end);
  if (want.start !== +el.hourStart.value || want.end !== +el.hourEnd.value) {
    el.hourStart.value = String(want.start);
    el.hourEnd.value = String(want.end);
    chrome.storage.local.set({ hourStart: el.hourStart.value, hourEnd: el.hourEnd.value });
  }

  // 차량 후보를 회의실 표에서 고를 수는 없다. 다른 탭에서 찾은 것이면 그 탭으로 옮긴다
  // (applyMode 가 조회까지 한다).
  if (state.mode !== kind) await applyMode(kind);
  else await load();

  if (!state.day || state.day.date !== r.date) return;
  const ri = state.day.grid.findIndex((g) => g.room.name === r.room.name);
  if (ri < 0) return;
  // 표에서 잠긴 차량은 찾은 후보로 눌러도 골라 두지 않는다 — 보내면 어차피 거절된다.
  const { blocked } = state.day.grid[ri].room;
  if (blocked) {
    setAskNote(`사이트가 이 차량의 신청을 막고 있습니다 — ${blocked}`, 'error');
    return;
  }

  // 접어 둔 방이 걸렸으면 펼친다. 골라 놓고 그 줄이 안 보이면 무엇을 고른 것인지 알 수 없다.
  if (!state.foldOpen && isFoldedRoom(state.day.grid[ri].room)) {
    state.foldOpen = true;
    chrome.storage.local.set({ foldOpen: true });
    render(state.day);
  }

  const slots = state.day.grid[ri].slots;
  const from = slots.findIndex((sl) => sl.start === r.start);
  const to = slots.findIndex((sl) => sl.end === r.end);
  if (from < 0 || to < 0) {
    setAskNote('날짜는 옮겼지만 해당 칸을 찾지 못했습니다.', 'error');
    return;
  }
  if (!rangeIsFree(ri, from, to)) {
    setAskNote('그 사이에 다른 예약이 생겼습니다.', 'error');
    return;
  }
  state.picks = [{ room: ri, from, to }];
  paintPicks();
  el.title.focus();
}

/**
 * 근태 폼의 차량 조회에서 빈 차량을 눌렀을 때(2026-10-03 사용자 지정) — 차량 탭으로 옮기지 않고 **그 자리에서 신청한다.**
 * 차량 탭의 예약하기와 같은 길(차량 실행자)로 보내고, 같은 것을 남긴다: 활동 기록, 내가 넣은 예약, 내 이름,
 * 담아 둔 현황 버리기, 안 됐을 때의 까닭. 근태 탭은 그대로 보고 있고, 결과는 근태 폼의 차량 상자가 말한다.
 *
 * 여러 날에 걸친 출장이면 끝이 다른 날인 한 건으로 나간다(종료 날짜를 같이 보낸다).
 * 신청됐는지는 실행자가 다시 조회해 판정한다 — 확인된 것만 ok 다.
 *
 * @param {{date:string, endDate:string, start:number, end:number, car:{name:string, value:string}, title:string, place:string}} r src/carfind.js 의 carPick
 * @returns {Promise<{ok:boolean, submitted:boolean, message:string}>} message 는 안 됐을 때의 까닭(됐으면 사이트가 한 말)
 */
async function reserveCarPick(r) {
  const run = RUNNERS.car;
  const payload = run.payload({
    row: r.car, date: r.date, start: fmtTime(r.start), end: fmtTime(r.end), endDate: r.endDate, title: r.title, place: r.place, passenger: '',
  });
  // 차량 탭의 예약하기와 같은 행위(car.reserve)다. 관문이 막으면(행선지가 빔) 예전과 같은 말로 돌려준다 — 그 밖의 까닭은 관문의 말 그대로.
  let record;
  try {
    ({ record } = actions.build('car.reserve', { input: inputOf(payload), preset: await presetFor('car.reserve') }));
  } catch (err) {
    if (!(err instanceof ActionError)) throw err;
    const miss = run.missing({ title: payload.title, place: payload.place });
    return { ok: false, submitted: false, message: miss ? miss.message : err.problems.join(', ') };
  }
  const multi = !!payload.endDate;
  const what = `${payload.room} ${payload.date} ${payload.start}~${multi ? `${payload.endDate} ` : ''}${payload.end}`;

  let result;
  let digest = null;
  try {
    // 사람이 빈 차량을 누른 자리라 확인(confirmed)을 넣는다. 활동 기록 한 줄은 디스패처가 남기고, 최종 문구·data 는 결과를 보고 정한다(outcome).
    result = await actions.run(record, {
      confirmed: record.hash, blocked: payload.blocked, text: `${what} (근태 폼의 차량 조회)`,
      outcome: async (res) => {
        if (res.ok && res.verified) return { ok: true, data: { message: res.message || undefined, owner: res.record?.owner || res.who?.name } };
        digest = saveDigest(payload, res);
        return {
          ok: false,
          text: `${what} (근태 폼의 차량 조회) — ${res.submitted ? '제출했지만 확인 못 함' : '실패'}: ${res.message}`,
          data: { submitted: !!res.submitted, verified: res.verified, message: res.message, digest },
        };
      },
    });
  } catch (err) {
    result = { ok: false, submitted: false, message: err.message };
  }
  // 넣은 날은 담아 둔 현황이 낡았다. 여러 날에 걸친 신청은 걸친 날을 모두 버린다.
  forgetDays(datesBetween(payload.date, payload.endDate || payload.date), [run.kind]);

  if (result.ok && result.verified) {
    rememberBooked([{
      mode: run.kind, date: payload.date, room: payload.room,
      start: r.start,
      // 여러 날에 걸친 신청은 첫날에는 그날 끝까지다.
      end: multi ? 24 * 60 : r.end,
      at: Date.now(),
    }]);
    // 차량 신청 폼은 로그인한 사람의 이름을 적어서 내려준다.
    if (result.who?.name) rememberName(result.who.name);
    return { ok: true, submitted: true, message: result.message || '' };
  }

  state.lastFailure = { payload, result };
  // 됐는지는 이미 재조회로 판정했다. 여기서는 왜 안 됐는지만 읽는다(차량 탭의 예약하기와 같다).
  const found = (await explainFailure(digest))?.result;
  const tag = found ? { rejected: '사이트 거부', maybe_saved: '저장됐을 수 있음', unknown: '원인 불분명' }[found.verdict] || '' : '';
  const detail = found ? ` — ${tag}: ${found.cause}${found.siteMessage ? ` (사이트 문구: "${found.siteMessage}")` : ''}${found.fix ? ` → ${found.fix}` : ''}` : '';
  return { ok: false, submitted: !!result.submitted, message: `${result.message || '신청하지 못했습니다'}${detail}` };
}

/* ------------------------------------------------------------- 진단 */

const LOG_PREVIEW = 30;
const BRIDGE_TAIL = 30;

/** 다운로드 폴더에 글 파일로 남긴다. */
async function saveText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  try {
    await chrome.downloads.download({ url, filename, saveAs: false });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}

/**
 * 클립보드에 쓴다. 패널에 포커스가 없으면 clipboard API 가 거절하므로
 * 옛 방식(execCommand)으로 한 번 더 해 본다.
 */
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* 아래로 */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
  document.body.append(ta);
  try {
    ta.select();
    return document.execCommand?.('copy') === true;
  } catch {
    return false;
  } finally {
    ta.remove();
  }
}

const flashTimers = new WeakMap();

/** 버튼 글자를 잠깐 바꿨다가 되돌린다. 누른 결과를 그 자리에서 보여준다. */
function flash(btn, text, ms = 1800) {
  if (!btn.dataset.label) btn.dataset.label = btn.textContent;
  btn.textContent = text;
  clearTimeout(flashTimers.get(btn));
  flashTimers.set(btn, setTimeout(() => { btn.textContent = btn.dataset.label; }, ms));
}

/** 요약(건수)은 늘, 목록은 칸을 열었을 때만(설정 화면이 열려 있을 때) 그린다. 최신 것이 위로 온다. */
async function paintLog() {
  const list = await logbook.list();
  const fails = list.filter((e) => !e.ok).length;
  el.logCount.textContent = list.length ? `${list.length}건${fails ? ` · 실패 ${fails}` : ''}` : '기록 없음';
  if (!el.logBox.open || el.settingsBox.hidden) return;
  el.logOut.textContent = formatEntries(list.slice(-LOG_PREVIEW).reverse(), { detail: false });
}

async function logReport() {
  const [entries, bridge] = await Promise.all([logbook.list(), nativeLogs(BRIDGE_TAIL)]);
  return buildLogReport({
    entries,
    bridge,
    meta: {
      확장: chrome.runtime.getManifest?.()?.version,
      탭: state.mode,
      지역: state.region,
      다리: state.cli ? '연결됨' : '없음',
      API키: state.apiKey ? '있음' : '없음',
      브라우저: navigator.userAgent,
    },
  });
}

async function copyLog() {
  el.logCopy.disabled = true;
  try {
    const ok = await copyText(await logReport());
    flash(el.logCopy, ok ? '복사됨 ✓' : '복사 실패 — 파일로 저장을 쓰세요', ok ? 1800 : 4000);
  } finally {
    el.logCopy.disabled = false;
  }
}

async function saveLog() {
  el.logSave.disabled = true;
  try {
    const name = `krs-log-${stamp(Date.now()).replace(/[-:]/g, '').replace(' ', '-')}.txt`;
    await saveText(await logReport(), name);
    flash(el.logSave, '저장됨 ✓');
  } catch (err) {
    flash(el.logSave, `저장 실패: ${err.message}`, 4000);
  } finally {
    el.logSave.disabled = false;
  }
}

// 비우기는 되돌릴 수 없다. 브라우저 확인 창 대신 패널 안에서 두 번 눌러 확인한다.
let clearArmedAt = 0;
async function clearLog() {
  if (Date.now() - clearArmedAt > 3000) {
    clearArmedAt = Date.now();
    flash(el.logClear, '한 번 더 누르면 지웁니다', 3000);
    return;
  }
  clearArmedAt = 0;
  await logbook.clear();
  flash(el.logClear, '지웠습니다');
  paintLog();
}

function summarize(html, finalUrl, via) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return {
    capturedAt: new Date().toISOString(),
    url: finalUrl,
    via,
    length: html.length,
    title: doc.title,
    forms: [...doc.querySelectorAll('form')].map((f) => ({
      action: f.getAttribute('action'),
      method: f.getAttribute('method'),
      enctype: f.getAttribute('enctype'),
    })),
    inputs: [...doc.querySelectorAll('input, select, textarea')]
      .filter((i) => !/^__VIEWSTATE/.test(i.getAttribute('name') || ''))
      .map((i) => ({
        tag: i.tagName,
        type: i.getAttribute('type'),
        name: i.getAttribute('name'),
        id: i.getAttribute('id'),
        value: (i.getAttribute('value') || '').slice(0, 40),
        options: i.tagName === 'SELECT'
          ? [...i.querySelectorAll('option')].slice(0, 40).map((o) => `${o.getAttribute('value')}|${o.textContent.trim()}`)
          : undefined,
      })),
    tables: [...doc.querySelectorAll('table')].map((t, i) => ({
      index: i,
      rows: t.rows.length,
      header: t.rows[0] ? [...t.rows[0].cells].map((c) => c.textContent.trim()) : [],
      sample: t.rows[1] ? [...t.rows[1].cells].map((c) => c.textContent.trim()) : [],
    })),
    links: [...doc.querySelectorAll('a')]
      .map((a) => ({ text: a.textContent.trim().slice(0, 30), href: (a.getAttribute('href') || '').slice(0, 160) }))
      .filter((a) => a.text),
  };
}

async function runCapture() {
  el.capture.disabled = true;
  el.diagOut.textContent = '캡처 중...';
  try {
    const run = currentRunner();
    const list = await captureRaw(run.listUrl);
    const summary = summarize(list.html, list.finalUrl, list.via);

    const bundle = `===== SUMMARY =====\n${JSON.stringify(summary, null, 2)}\n\n===== RAW HTML =====\n${list.html}`;
    const filename = run.captureFile;
    await saveText(bundle, filename);

    el.diagOut.textContent =
      `저장됨: 다운로드 폴더 / ${filename}\n` +
      `표 ${summary.tables.length}개, 입력칸 ${summary.inputs.length}개\n\n` +
      JSON.stringify(summary.tables, null, 1).slice(0, 1500);
    logEvent('capture', true, `${filename} 저장`,
      { url: summary.url, via: summary.via, bytes: summary.length, tables: summary.tables.length });
  } catch (err) {
    el.diagOut.textContent = `캡처 실패: ${err.message}`;
    logEvent('capture', false, `캡처 실패: ${err.message}`, { mode: state.mode });
  } finally {
    el.capture.disabled = false;
  }
}

/**
 * 미회람 문서 열람의 마지막 결과. 도는 것은 홈의 콘텐츠 스크립트이고, 패널은 그쪽이 적어 둔 것을 보여주기만 한다.
 * 한 번도 돌지 않았으면 줄을 감춘다.
 */
function paintCirculate(st) {
  const text = circulateStateText(st);
  el.docCirculateState.textContent = text;
  el.docCirculateState.hidden = !text;
}

/* ------------------------------------------------------------- 초기화 */

/* ------------------------------------------------------------ 패널 캡처(src/panelcap.js) */
/** 씌워 둔 고르기 막 — 없으면 null. 머리의 캡처 단추를 다시 누르면 걷는다. */
let panelPick = null;
/** 머리의 홈 카드 단추 — 켜져 있으면 눌린 모양(2026-10-26 사용자 지정: "그냥 버튼 누르는 걸로"). */
const paintHomeCard = (on) => el.homeCard.setAttribute('aria-pressed', String(on));
/** Help Chat 줄의 캡처 단추를 설정대로 보이거나 숨긴다. 끄면 고르던 것도 끝낸다. */
function paintCaptureButton(on) {
  el.panelCap.hidden = !on;
  if (!on) panelPick?.cancel();
}
/** 고르기 막을 씌운다(씌워져 있으면 걷는다). 복사한 것·못 한 것은 활동 로그에 한 줄.
 *  고르는 대로 Help Chat 에 붙인다 — 자리와 한 겹 아래까지의 코드를 'help-capture' 로 넘기고(helpchat.js 가 요청에 싣는다), 끝나면 입력칸으로(2026-10-26). */
function togglePanelPick() {
  if (panelPick) return panelPick.cancel();
  const head = `${el.appTitle.textContent} · v${chrome.runtime.getManifest?.()?.version ?? '?'} · ${stamp(Date.now())}`;
  let picked = [];
  panelPick = startPanelPick({
    head,
    copy: false,   // 코드냐 이미지냐 묻지 않고 고른 것은 Help Chat 에 코드로(2026-10-27 사용자 지정: "선택되면 그냥 코드로 보내")
    onCopy: ({ kind, count, ok, error }) => logEvent('capture', ok,
      `패널 캡처 — ${kind === 'code' ? '코드' : '이미지'} ${count}곳 ${ok ? '복사' : `복사 실패: ${error?.message || ''}`}`, { mode: state.mode }),
    onChange: (els) => {
      picked = els;
      document.dispatchEvent(new CustomEvent('help-capture', { detail: { count: els.length, code: els.length ? panelCode(els, { head, shallow: true }) : '' } }));
    },
    onEnd: () => {
      panelPick = null;
      el.panelCap.setAttribute('aria-pressed', 'false');
      $('helpCap')?.nextElementSibling?.focus();   // 캡처 N 이 선 칸(첫 칸이 돌면 둘째 칸)
      shootPicked(picked.filter((x) => x.isConnected));
    },
  });
  el.panelCap.setAttribute('aria-pressed', 'true');
}
/** 캡처를 끝내면 고른 곳을 그림으로 그려 클립보드에 복사하고 Help Chat 에 '그림'으로 붙인다 — 묻지 않는다(2026-10-27 사용자 지정: "캡쳐하면 그낭 자동으로
 *  복사하고 묻지 말고 붙여 넣어줘"). 막을 걷은 뒤에 그려 막이 그림에 들지 않는다. 붙이기는 'help-picture'(helpchat.js 가 앞의 캡처 그림을 바꾼다). */
async function shootPicked(els) {
  if (!els.length) return;
  try {
    const blob = await panelPng(els);
    const dataUrl = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
    document.dispatchEvent(new CustomEvent('help-picture', { detail: { type: 'image/png', dataUrl } }));
    let copied = true;
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); } catch { copied = false; }   // 복사는 곁다리 — 못 해도 붙이기는 된 것이다
    logEvent('capture', true, `패널 캡처 — 그림 ${els.length}곳 Help Chat 에 붙임${copied ? ' · 복사' : ''}`, { mode: state.mode });
  } catch (err) {
    logEvent('capture', false, `패널 캡처 — 그림을 그리지 못했습니다: ${err?.message || err}`, { mode: state.mode });
  }
}

function initHourSelects() {
  for (let h = 0; h <= 24; h++) {
    const label = `${String(h).padStart(2, '0')}:00`;
    el.hourStart.add(new Option(label, String(h), false, h === DEFAULT_HOURS.start));
    el.hourEnd.add(new Option(label, String(h), false, h === DEFAULT_HOURS.end));
  }
}

/**
 * 비교작성 탭 — 공문 탭 하나만 띄운다. 머리의 도구·탭 줄·말로 찾기·날짜 격자·현황·설정은 숨기고(sidepanel.css 의 body.compare-tab 도),
 * 사이트 조회·미리 훑기·로그인 복귀는 하지 않는다. 초안은 사이드패널과 같은 저장소의 것이라 한쪽에서 고치면 다른 쪽이 따라간다(gongmunpanel.js).
 */
async function initCompareTab() {
  document.body.classList.add('compare-tab');
  // 갈래 이름은 레시피의 것(src/gongmun.js KINDS — 2026-10-17 까지는 네 갈래를 여기 다시 적어 새 목적이 빠졌다).
  document.title = `공문 비교작성 — ${GONGMUN_KINDS[gongmun.compareTab]?.label || ''}`.replace(/ — $/, '');
  el.appTitle.textContent = '공문 비교작성';
  for (const sel of ['.head-tools', '.tabs', '.ask', '.controls', '.schedule', '.settings', '.footer-note']) document.querySelector(sel)?.setAttribute('hidden', '');
  checkCli();   // 에이전트 칸·연구 내용으로 쓰기는 여기서도 로컬 CLI(API 키)로 간다
  gongmun.wire();
  await gongmun.show();
}
async function init() {
  initHourSelects();

  const saved = await chrome.storage.local.get(
    ['hourStart', 'hourEnd', 'region', 'apiKey', 'mode', 'justBooked', 'myName', 'spanDays',
      'foldOpen', 'roomOrder', 'roomFold', HOME_ENABLE_KEY, TEAMS_ENABLE_KEY, QYEAR_ENABLE_KEY, UNCFM_ENABLE_KEY, CIRC_ENABLE_KEY, CIRC_STATE_KEY, TABS_KEY, SETTINGS_PANE_KEY,
      SPEC_HEIGHT_KEY, CAP_ENABLE_KEY, TEAMS_NOTES_KEY, GUIDE_KEY]);
  if (saved.hourStart != null) el.hourStart.value = saved.hourStart;
  if (saved.hourEnd != null) el.hourEnd.value = saved.hourEnd;
  if (saved.spanDays != null) el.spanDays.value = saved.spanDays;
  if (saved.region) state.region = saved.region;
  state.apiKey = saved.apiKey || '';
  state.justBooked = pruneBooked(saved.justBooked);
  state.myName = saved.myName || '';
  state.foldOpen = !!saved.foldOpen;
  state.roomOrder = Array.isArray(saved.roomOrder) ? saved.roomOrder : [];
  setRoomOrder(state.roomOrder);
  state.roomFold = saved.roomFold && typeof saved.roomFold === 'object' ? saved.roomFold : {};
  setRoomFold(state.roomFold);
  el.apiKey.value = state.apiKey;
  el.myName.value = state.myName;
  state.settingsPane = normalizePane(saved[SETTINGS_PANE_KEY]);
  // LLM·연결 갈래의 고정 글 — 쓰는 모델(src/ai.js, 다리 native/host.mjs 도 같은 모델)과 Teams·OneNote MCP 주소(바꾸지 않는다).
  el.llmModel.textContent = DEFAULT_MODEL;
  el.connTeamsUrl.textContent = TEAMS_MCP_URL;
  el.connNoteUrl.textContent = ONENOTE_MCP_URL;
  // 비교작성 탭이면 여기서 끝 — 공문 탭만 띄운다.
  if (gongmun.compareTab) return initCompareTab();
  paintHomeCard(homeEnabled(saved[HOME_ENABLE_KEY]));
  el.teamsButton.checked = teamsEnabled(saved[TEAMS_ENABLE_KEY]);
  el.qualityYearKeep.checked = riskYearEnabled(saved[QYEAR_ENABLE_KEY]);
  el.homeUncfm.checked = unconfirmedEnabled(saved[UNCFM_ENABLE_KEY]);
  el.docCirculate.checked = circulateEnabled(saved[CIRC_ENABLE_KEY]);
  // 머리의 패널 캡처 단추 — 설정이 끄면 숨는다(src/panelcap.js).
  el.panelCapture.checked = captureEnabled(saved[CAP_ENABLE_KEY]);
  paintCaptureButton(el.panelCapture.checked);
  // 머리의 Teams (나) 단추 — 설정이 끄면 숨는다.
  el.teamsNotesOn.checked = saved[TEAMS_NOTES_KEY] !== false;
  el.teamsNotes.hidden = !el.teamsNotesOn.checked;
  // 보이는 탭. 끈 탭은 머리의 탭 줄에서 뗀다 — 어느 탭으로 열지는 아래(startMode)에서 이 값을 본다.
  state.tabsOff = hiddenTabs(saved[TABS_KEY]);
  paintTabs();
  paintCirculate(saved[CIRC_STATE_KEY]);
  // 오늘 훑어 둔 현황을 먼저 불러온다. 이게 있으면 아래 조회·미리 훑기가 사이트를 다시 두드리지 않는다.
  await store.restore().catch(() => {});
  // 패널을 연 것도 남긴다. 기록을 읽을 때 어디서 한 판이 시작됐는지가 보인다.
  logEvent('open', true, `패널 열림 · v${chrome.runtime.getManifest?.()?.version ?? '?'}`,
    { mode: saved.mode || 'room' });
  paintAskReady();
  checkCli();
  // "다리가 하는 일" 표의 첨부 글자 뽑기 줄 — 다리가 없을 때 브라우저 꾸러미(vendor/doctext, doctext/browser.js)가 있는지 본다.
  // 느리게 가져온다: 모듈·꾸러미가 없어도(npm install 전 · 검사의 jsdom) 패널은 그대로 뜨고 그 줄만 "파일째 보냄" 으로 남는다.
  import('./doctext/browser.js').then((m) => m.ready()).then(
    (r) => { state.docText = { ok: !!r?.ok, reason: String(r?.reason || '') }; },
    (err) => { state.docText = { ok: false, reason: String(err?.message || err) }; },
  ).then(paintBridgeUses);
  // GitHub 새 커밋 아이콘 — 다리가 없으면 숨어 있다(gitsync.js).
  createGitSync({ button: $('gitSync'), badge: $('gitCount'), log: logEvent, say: setStatus }).start();
  paintRegion();
  el.date.value = todayStr();

  el.prev.addEventListener('click', () => shiftDate(-1));
  el.next.addEventListener('click', () => shiftDate(1));
  el.today.addEventListener('click', () => { el.date.value = todayStr(); load(); });
  // 달력에서 고르면 change, 직접 입력하면 input 이 뜬다. 완전한 날짜일 때만 조회한다.
  const onDateEdit = () => {
    const v = el.date.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    if (state.day && state.day.date === v && !el.refresh.disabled) return;
    load();
  };
  el.date.addEventListener('change', onDateEdit);
  el.date.addEventListener('input', onDateEdit);
  // 새로고침은 담아 둔 것을 믿지 않는다. 그 기간을 버리고 다시 읽는다.
  el.refresh.addEventListener('click', () => load({ force: true }));
  el.submit.addEventListener('click', submitBooking);
  el.modify.addEventListener('click', runModify);
  el.extend.addEventListener('click', extendBooking);
  el.cancelBtn.addEventListener('click', cancelPicked);
  // 선택을 지우면 수정도 그만둔다. 수정 중 표시만 남아 있으면 무엇을 누를지 알 수 없다.
  el.clearPick.addEventListener('click', cancelEdit);
  el.clearPick.addEventListener('click', () => { state.picks = []; paintPicks(); });
  attachPickList();
  el.askGo.addEventListener('click', runAsk);
  el.ask.addEventListener('keydown', (e) => { if (e.key === 'Enter') runAsk(); });
  el.askList.addEventListener('click', (e) => {
    const li = e.target instanceof HTMLElement ? e.target.closest('li[data-i]') : null;
    if (li) applyFound(+li.dataset.i);
  });
  el.apiKey.addEventListener('change', () => {
    state.apiKey = el.apiKey.value.trim();
    chrome.storage.local.set({ apiKey: state.apiKey });
    paintAskReady();
  });
  el.openPageInline.addEventListener('click', () => {
    chrome.tabs.create({ url: currentRunner().shellUrl });
  });
  el.cliCheck.addEventListener('click', checkCli);
  for (const btn of document.querySelectorAll('.cli-guide-copy')) btn.addEventListener('click', () => copyCliGuide(btn));
  el.tabAttend.addEventListener('click', () => setMode('attend'));
  attend.wire();
  el.tabGongmun.addEventListener('click', () => setMode('gongmun'));
  gongmun.wire();
  el.tabRnd.addEventListener('click', () => setMode('rnd'));
  rnd.wire();
  rndgen.wire();
  el.tabMail.addEventListener('click', () => setMode('mail'));
  mail.wire();
  void mail.resumeHandoffs();
  wirePersonalSync({
    $, ready: () => gongmun.personalSyncReady() && mail.personalSyncReady(),
    refresh: () => mail.applyPersonalSync(),
  }).catch(() => { $('personalStatus').textContent = 'OneDrive 동기화 설정을 읽지 못했습니다.'; });
  el.tabRoom.addEventListener('click', () => setMode('room'));
  el.tabCar.addEventListener('click', () => setMode('car'));
  el.tabMine.addEventListener('click', () => setMode('mine'));
  dwr.wire();
  el.mineList.addEventListener('click', async (e) => {
    const editBtn = e.target instanceof HTMLElement ? e.target.closest('[data-edit]') : null;
    if (editBtn) {
      e.stopPropagation();
      startEdit(+editBtn.dataset.edit);
      return;
    }
    const cancelBtn = e.target instanceof HTMLElement ? e.target.closest('[data-cancel]') : null;
    if (cancelBtn) {
      e.stopPropagation();
      await cancelFromMine(+cancelBtn.dataset.cancel);
      return;
    }
    const li = e.target instanceof HTMLElement ? e.target.closest('li[data-i]') : null;
    if (li) openMineItem(+li.dataset.i);
  });
  el.spanDays.addEventListener('change', () => {
    chrome.storage.local.set({ spanDays: el.spanDays.value });
    load();
  });
  // 홈 카드 사용 여부 — 머리의 단추를 누를 때마다 켜고 끈다. 열려 있는 홈 탭은 저장소 변화를 듣고 곧바로 카드를 떼거나 붙인다.
  el.homeCard.addEventListener('click', () => {
    const on = el.homeCard.getAttribute('aria-pressed') !== 'true';
    paintHomeCard(on);
    chrome.storage.local.set({ [HOME_ENABLE_KEY]: on });
    logEvent('setting', true, `e-Class 홈 WORKSPACE 카드 ${on ? '켬' : '끔'}`);
  });
  // 인명 검색 카드의 Teams 버튼. 열려 있는 검색 화면은 저장소 변화를 듣고 곧바로 버튼을 떼거나 붙인다.
  el.teamsButton.addEventListener('change', () => {
    const on = el.teamsButton.checked;
    chrome.storage.local.set({ [TEAMS_ENABLE_KEY]: on });
    logEvent('setting', true, `인명 검색 카드 Teams 버튼 ${on ? '켬' : '끔'}`);
  });
  // Quality 위험·기회 목록의 연도 유지. 열려 있는 목록은 저장소 변화를 듣고 곧바로 표시를 떼거나 붙인다.
  el.qualityYearKeep.addEventListener('change', () => {
    const on = el.qualityYearKeep.checked;
    chrome.storage.local.set({ [QYEAR_ENABLE_KEY]: on });
    logEvent('setting', true, `Quality 위험·기회 목록 연도 유지 ${on ? '켬' : '끔'}`);
  });
  // 홈의 접수 미확인 공문 카드. 열려 있는 홈 탭은 저장소 변화를 듣고 곧바로 카드를 떼거나 붙인다.
  el.homeUncfm.addEventListener('change', () => {
    const on = el.homeUncfm.checked;
    chrome.storage.local.set({ [UNCFM_ENABLE_KEY]: on });
    logEvent('setting', true, `e-Class 홈 접수 미확인 공문 카드 ${on ? '켬' : '끔'}`);
  });
  // DOC-Cruiser 미회람 문서 자동 열람. 열려 있는 홈 탭은 저장소 변화를 듣고 곧바로 시작하거나 멈춘다.
  el.docCirculate.addEventListener('change', () => {
    const on = el.docCirculate.checked;
    chrome.storage.local.set({ [CIRC_ENABLE_KEY]: on });
    logEvent('setting', true, `DOC-Cruiser 미회람 문서 자동 열람 ${on ? '켬' : '끔'}`);
  });
  // 패널 캡처(src/panelcap.js) — 머리의 캡처 단추는 고르기 막을 씌우고(다시 누르면 걷고), 설정의 스위치는 단추를 보이거나 숨긴다.
  el.panelCap.addEventListener('click', togglePanelPick);
  el.panelCapture.addEventListener('change', () => {
    const on = el.panelCapture.checked;
    chrome.storage.local.set({ [CAP_ENABLE_KEY]: on });
    paintCaptureButton(on);
    logEvent('setting', true, `머리의 패널 캡처 단추 ${on ? '켬' : '끔'}`);
  });
  // Teams (나) — 지금 탭 바로 옆에 새 탭으로 연다(2026-11-05 사용자 지정: "옆 탭에 팀즈 (나)로"). 설정의 스위치는 단추를 보이거나 숨긴다.
  el.teamsNotes.addEventListener('click', async () => {
    const [cur] = await chrome.tabs.query({ active: true, currentWindow: true });
    chrome.tabs.create({ url: TEAMS_NOTES_URL, ...(cur ? { index: cur.index + 1, openerTabId: cur.id } : {}) });
  });
  // 탭에서 보기(src/tabview.js) — 보던 갈래 그대로 크롬 탭에 연다. 사이드 패널은 닫지 않는다(올려 둔 파일은 그 화면에만 있다).
  el.openInTab.hidden = isTabView();
  el.openInTab.addEventListener('click', async () => {
    try {
      const had = await openTabView(state.mode);
      logEvent('open', true, `탭에서 보기 — ${had ? '열린 탭을 앞에' : '새 탭'}`, { mode: state.mode });
    } catch (err) {
      logEvent('open', false, `탭에서 보기 실패: ${err?.message || err}`, { mode: state.mode });
    }
  });
  el.teamsNotesOn.addEventListener('change', () => {
    const on = el.teamsNotesOn.checked;
    chrome.storage.local.set({ [TEAMS_NOTES_KEY]: on });
    el.teamsNotes.hidden = !on;
    logEvent('setting', true, `머리의 Teams (나) 단추 ${on ? '켬' : '끔'}`);
  });
  // 행위 명세 — 갈래 단추 → 종류 단추 → YAML 원본. 고른 단추를 다시 누르면 접는다. 원본 칸의 높이는 끌어 바꾼 대로 기억한다.
  paintSpecDomains();
  watchSpecHeight(saved[SPEC_HEIGHT_KEY]);
  el.specDomains.addEventListener('click', (e) => {
    const b = e.target.closest('[data-domain]');
    if (b) pickSpecDomain(b.dataset.domain === state.specDomain ? '' : b.dataset.domain);
  });
  el.specKinds.addEventListener('click', (e) => {
    const b = e.target.closest('[data-key]');
    if (b) pickSpecFile(b.dataset.key === state.specKey ? '' : b.dataset.key);
  });
  // 보이는 탭. 끈 탭은 머리의 탭 줄에서 사라진다. 보고 있던 탭을 끄면 보이는 첫 탭으로 옮기고, 마지막 하나는 끌 수 없다(src/tabpick.js).
  el.tabPicks.addEventListener('change', (e) => {
    const box = e.target;
    const mode = box?.dataset?.tab;
    if (!mode || box.type !== 'checkbox') return;
    const next = toggleTab(state.tabsOff, mode, box.checked);
    if (!next) {
      box.checked = true;
      settingsNote('탭은 적어도 하나 남겨야 합니다.', 'error');   // 예약 현황의 상태 줄은 설정 화면 뒤에 숨어 있다 — 체크 줄 바로 아래에 적는다
      return;
    }
    settingsNote('');
    state.tabsOff = next;
    chrome.storage.local.set({ [TABS_KEY]: next });
    logEvent('setting', true, `${TAB_LABELS[mode]} 탭 ${box.checked ? '켬' : '끔'}`);
    if (!box.checked && state.mode === mode) applyMode(firstShown(next), { keepSettings: true });   // 설정은 열어 둔 채 뒤의 탭만 옮긴다
    else paintTabs();
  });
  el.myName.addEventListener('change', () => {
    state.myName = el.myName.value.trim();
    chrome.storage.local.set({ myName: state.myName });
    if (isMineMode()) load();
  });
  // 막대를 누르면 한 달을 처음부터 다시 훑는다(툴팁에 그렇게 적혀 있다).
  // 내 예약을 보고 있으면 load 로 돌린다 — 그래야 다시 담기는 대로 목록이 따라 바뀐다.
  el.scanBar.addEventListener('click', () => {
    if (scanning) return;
    if (isMineMode()) load({ force: true });
    else prefetchMonth({ force: true });
  });
  el.capture.addEventListener('click', runCapture);
  el.logBox.addEventListener('toggle', paintLog);
  // 설정 화면 — 머리의 톱니로 열고 닫는다(열면 탭 줄·탭 내용이 숨는다). 닫기 단추·Esc 로도 닫힌다. 갈래(일반·LLM·연결)는 머리 줄의 탭.
  el.settingsShortcut.addEventListener('click', () => showSettings(!state.settingsOpen));
  el.settingsClose.addEventListener('click', () => {
    showSettings(false);
    el.settingsShortcut.focus({ preventScroll: true });
  });
  // 글 칸에 들어갈 때의 값을 적어 둔다 — Esc 로 되돌리게(focus 는 번지지 않아 잡는 단계로 듣는다).
  el.settingsBox.addEventListener('focus', (e) => {
    const t = e.target;
    if (t instanceof HTMLElement && isTextField(t)) t.dataset.prev = t.value;
  }, true);
  el.settingsBox.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing) return;
    const t = e.target;
    // 글 칸 안의 Esc 는 고치던 것을 되돌리고 칸을 나간다(반쯤 적은 API 키가 저장되지 않게) — 한 번 더 누르면 닫힌다.
    if (t instanceof HTMLElement && isTextField(t)) {
      if (t.dataset.prev != null) t.value = t.dataset.prev;
      el.settingsTabs.querySelector('.set-tab.active')?.focus({ preventScroll: true });
      return;
    }
    showSettings(false);
    el.settingsShortcut.focus({ preventScroll: true });
  });
  // 갈래 탭은 ←·→ 로도 옮긴다(role=tablist).
  el.settingsTabs.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const i = SETTINGS_PANES.indexOf(state.settingsPane);
    e.preventDefault();
    choosePane(SETTINGS_PANES[(i + (e.key === 'ArrowRight' ? 1 : SETTINGS_PANES.length - 1)) % SETTINGS_PANES.length]);
    el.settingsTabs.querySelector('.set-tab.active')?.focus({ preventScroll: true });
  });
  el.settingsTabs.addEventListener('click', (e) => {
    const btn = e.target instanceof HTMLElement ? e.target.closest('[data-pane]') : null;
    if (btn) choosePane(btn.dataset.pane);
  });
  el.connTeamsCheck.addEventListener('click', () => checkMcp('teams'));
  el.connNoteCheck.addEventListener('click', () => checkMcp('onenote'));
  el.mcpCheck.addEventListener('click', refreshMcpServer);
  el.mcpInstall.addEventListener('click', () => runMcpServer('mcpInstall'));
  el.mcpUpdate.addEventListener('click', () => runMcpServer('mcpInstall', { update: true }));
  el.mcpStart.addEventListener('click', () => runMcpServer('mcpStart'));
  el.logCopy.addEventListener('click', copyLog);
  el.logSave.addEventListener('click', saveLog);
  el.logClear.addEventListener('click', clearLog);
  el.region.addEventListener('click', () => {
    const next = nextRegion();
    if (!next) return;
    state.region = next;
    paintRegion();
    chrome.storage.local.set({ region: next });
    load();
  });

  for (const sel of [el.hourStart, el.hourEnd]) {
    sel.addEventListener('change', () => {
      chrome.storage.local.set({ hourStart: el.hourStart.value, hourEnd: el.hourEnd.value });
      load();
    });
  }

  // 드래그는 표 밖에서 손을 떼도 끝나야 한다.
  window.addEventListener('mouseup', () => {
    holdBar(false);   // 누른 채 표를 다시 읽어 끌기가 끊겼어도 푼다
    if (state.drag) {
      state.drag = null;
      normalizePicks();
      paintPicks();
    }
  });

  setInterval(paintStamp, 10_000);
  applyAuto();

  // 리스너를 모두 붙인 뒤에 모드를 맞춘다. applyMode 가 조회까지 해준다.
  // 홈의 WORKSPACE 카드에서 한 건을 눌러 열렸으면 저장된 모드 대신 그 날짜·종류로 간다.
  // 저장된 모드의 탭을 설정에서 꺼 두었으면 보이는 첫 탭으로 연다(src/tabpick.js 의 startMode).
  const jump = await takeHomeJump();
  const asked = isTabView() ? hashMode() : '';
  const start = asked || startMode(state.tabsOff, saved.mode);
  if (isTabView()) {
    // 읽은 # 은 지운다 — 같은 갈래로 다시 불려도 hashchange 가 오게.
    const clearHash = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
    clearHash();
    window.addEventListener('hashchange', () => {
      const mode = hashMode();
      clearHash();
      if (mode && (mode !== state.mode || state.settingsOpen)) applyMode(mode);
    });
  }
  const first = jump ? applyHomeJump(jump) : start !== 'room' ? applyMode(start) : load();
  // 가이드·질문하기(머리의 두 단추) — 열 탭이 정해진 뒤에 잇는다. 켜 둔 채 닫았으면 그 화면부터 안내한다.
  guide.wire(saved[GUIDE_KEY] === true);
  // 패널이 이미 열려 있을 때 홈에서 누르면 저장소 변화로 온다.
  chrome.storage.onChanged?.addListener((changes, area) => {
    if (area !== 'local') return;
    // 다른 창의 패널이 훑거나 예약·취소로 버린 날을 이 창의 보관소도 따라간다.
    store.sync(changes);
    // 다른 창의 패널에서 회의실 줄 차례를 끌어서 바꿨거나 타부서 회의실에 넣고 뺐다 — 이 창의 격자도 따라 세운다
    // (내가 바꾼 것이 되돌아온 것이면 그대로).
    let regrid = false;
    if ('roomOrder' in changes) {
      const next = Array.isArray(changes.roomOrder.newValue) ? changes.roomOrder.newValue : [];
      if (JSON.stringify(next) !== JSON.stringify(state.roomOrder)) {
        state.roomOrder = next;
        setRoomOrder(next);
        regrid = true;
      }
    }
    if ('roomFold' in changes) {
      const next = changes.roomFold.newValue && typeof changes.roomFold.newValue === 'object' ? changes.roomFold.newValue : {};
      if (JSON.stringify(next) !== JSON.stringify(state.roomFold)) {
        state.roomFold = next;
        setRoomFold(next);
        regrid = true;
      }
    }
    if (regrid) regridRooms();
    // 다른 창의 패널에서 바꿨으면 이 창의 체크박스도 따라간다.
    if (HOME_ENABLE_KEY in changes) paintHomeCard(homeEnabled(changes[HOME_ENABLE_KEY].newValue));
    if (TEAMS_ENABLE_KEY in changes) el.teamsButton.checked = teamsEnabled(changes[TEAMS_ENABLE_KEY].newValue);
    if (QYEAR_ENABLE_KEY in changes) el.qualityYearKeep.checked = riskYearEnabled(changes[QYEAR_ENABLE_KEY].newValue);
    if (UNCFM_ENABLE_KEY in changes) el.homeUncfm.checked = unconfirmedEnabled(changes[UNCFM_ENABLE_KEY].newValue);
    if (CIRC_ENABLE_KEY in changes) el.docCirculate.checked = circulateEnabled(changes[CIRC_ENABLE_KEY].newValue);
    if (CAP_ENABLE_KEY in changes) {
      el.panelCapture.checked = captureEnabled(changes[CAP_ENABLE_KEY].newValue);
      paintCaptureButton(el.panelCapture.checked);
    }
    if (TEAMS_NOTES_KEY in changes) {
      el.teamsNotesOn.checked = changes[TEAMS_NOTES_KEY].newValue !== false;
      el.teamsNotes.hidden = !el.teamsNotesOn.checked;
    }
    // 다른 창의 패널에서 보이는 탭을 바꿨다 — 이 창의 탭 줄·체크박스도 따라간다. 보고 있는 탭은 숨겨도 떠날 때까지 남는다.
    if (TABS_KEY in changes) {
      state.tabsOff = hiddenTabs(changes[TABS_KEY].newValue);
      paintTabs();
    }
    // 홈 카드가 e-Class 인명에서 이름을 알아내 담았거나(src/whoami.js) 다른 창의 패널에서 바꿨다 — 이 창의 칸도 따라간다.
    if ('myName' in changes) {
      const name = String(changes.myName.newValue || '').trim();
      if (name !== state.myName) {
        state.myName = name;
        el.myName.value = name;
        if (isMineMode()) load();
      }
    }
    // 홈에서 도는 열람이 진행·결과를 적을 때마다 따라 그린다. 홈의 기록이 활동 로그에도 들어왔으니 그것도 다시 그린다.
    if (CIRC_STATE_KEY in changes) {
      paintCirculate(changes[CIRC_STATE_KEY].newValue);
      paintLog();
    }
    if (!changes[HOME_JUMP_KEY]?.newValue) return;
    takeHomeJump().then((j) => { if (j) applyHomeJump(j); });
  });

  // 로그인 폼과 추가 인증은 복귀 신호가 아니다. 홈으로 돌아온 뒤 조회만 한 번 이어 간다.
  chrome.tabs.onUpdated?.addListener((tabId, info, tab) => {
    if (info.status !== 'complete') return;
    portalLogin.loaded(tab);
    if (isPortalHome(tab?.url) && (needsRecovery() || portalLogin.pending)) recoverAfterLogin();
  });
  // 패널이 가려져 있는 사이에 로그인했을 수도 있다. 다시 보이면 한 번 확인한다.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && needsRecovery()) recoverAfterLogin();
  });

  // 보고 있는 탭을 먼저 띄운 다음, 오늘부터 한 달을 미리 훑는다.
  // 세 탭이 같은 캐시를 보므로 이 한 번으로 회의실·차량·내 예약이 모두 채워진다.
  // 내 예약 탭으로 열렸다면 그쪽이 이미 훑고 있으니 ensureDays 가 기다렸다 빈 날만 채운다.
  Promise.resolve(first).catch(() => {}).then(() => prefetchMonth());
}

init();
