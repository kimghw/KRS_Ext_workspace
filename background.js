import { hrListDocs, hrCommutes, hrCloseWorker, hrWorkerAlive } from './src/hr.js';
import { loadPlans } from './src/plans.js';
import { loadCommuteWeek } from './src/commuteweek.js';
import { receiptSmart } from './src/llm.js';
import { docText } from './doctext/index.js';
import { todayStr } from './src/parse.js';
import { createEvidenceStore } from './src/evidence.js';
import { intakeEvidence } from './src/intake.js';
import { createLogbook } from './src/logbook.js';
import { wirePersonalPublish } from './src/personalpublish.js';

// 자문 카드를 저장하고 바로 패널을 닫아도, PC 사이 맞춤을 켜 둔 프로필은 새 카드를 보낸다.
wirePersonalPublish();

// 툴바 아이콘 클릭 시 사이드 패널이 열리도록 한다.
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((err) => console.error('sidePanel.setPanelBehavior 실패:', err));

/**
 * 홈의 WORKSPACE 카드(콘텐츠 스크립트)는 sidePanel API 를 직접 못 부른다. 그 탭에 패널을 열어 달라는
 * 부탁을 대신 들어준다. sidePanel.open 은 사용자 동작에 응해서만 열리는데, 카드의 버튼 클릭에서
 * 온 메시지는 그 동작을 물려받는다.
 */
function openSidePanel(sender) {
  const tabId = sender.tab?.id;
  const opening = tabId == null
    ? Promise.reject(new Error('어느 탭인지 알 수 없습니다.'))
    : chrome.sidePanel.open({ tabId });
  return opening.then(
    () => ({ ok: true }),
    (err) => ({ ok: false, error: err?.message || String(err) }),
  );
}

// 홈 탭이 여럿이면 부탁도 여럿 온다. 읽는 중이면 그 읽기에 같이 태운다.
let plansRun = null;
let weekRun = null;

/**
 * HR 작업 탭을 빌려 일한다. 패널이 쓰던 작업 탭이 있으면 그대로 빌려 쓰고 건드리지 않는다. 없어서 여기서 열었으면 일이 끝난 뒤 닫는다
 * — 패널이 없으면 그 탭을 치워 줄 것이 없다. 홈 카드는 근태와 출퇴근 기록을 거의 함께 부탁한다 — 둘이 겹치면 처음 일이 연 탭을
 * 다음 일이 같이 쓰고(HR 일은 src/hr.js 가 한 줄로 세운다), 마지막 일이 끝날 때 한 번 닫는다(앞의 일이 닫으면 뒤의 일이 SSO 부터 다시 연다).
 */
let hrBorrowers = 0;
let hrHad = null;
async function withHrWorker(work) {
  if (hrBorrowers++ === 0) hrHad = hrWorkerAlive().catch(() => true);
  const had = await hrHad;
  try {
    return await work();
  } finally {
    if (--hrBorrowers === 0 && !had) await hrCloseWorker();
  }
}

/**
 * 홈의 WORKSPACE 카드가 근태(출장·외근·휴가)를 읽어 달라고 한다. HR 은 eclass 와 다른 출처이고 HR 작업 탭을
 * 거쳐야 읽히는데, 콘텐츠 스크립트에는 탭을 다루는 API 가 없다. 패널의 현황 탭과 같은 길(src/plans.js)로 읽어
 * 같은 자리에 담는다 — 오늘 읽어 둔 것이 있으면 HR 을 열지 않는다.
 */
function readPlans(force) {
  plansRun ||= withHrWorker(() => loadPlans(todayStr(), { force, listDocs: hrListDocs })).then(
    (r) => ({ ok: true, ...r }),
    (err) => ({ ok: false, items: [], error: err?.message || String(err) }),
  ).finally(() => { plansRun = null; });
  return plansRun;
}

/**
 * 홈의 WORKSPACE 카드가 지난 7일의 출퇴근 기록을 읽어 달라고 한다(2026-10-27 사용자 지정 — 위반한 날이 카드에 뜬다).
 * 근태와 같은 까닭으로 여기서 읽는다 — 패널의 출퇴근 위반과 같은 조회(src/hr.js 의 hrCommutes)를 src/commuteweek.js 가 하루에
 * 한 번 담는다. 위반 판정은 카드가 한다.
 */
function readCommuteWeek(force) {
  weekRun ||= withHrWorker(() => loadCommuteWeek(todayStr(), { force, commutes: hrCommutes })).then(
    (r) => ({ ok: true, ...r }),
    (err) => ({ ok: false, rows: [], error: err?.message || String(err) }),
  ).finally(() => { weekRun = null; });
  return weekRun;
}

/** 서비스 워커는 30초 동안 일이 없으면 잠든다. 증빙 한 장을 읽는 데는 그보다 오래 걸릴 수 있어, 읽는 동안 이 간격으로 깨워 둔다. */
const AWAKE_MS = 20_000;

/**
 * 여기서 남기는 활동 기록은 한 권으로 줄 세워 쓴다 — 홈 카드가 증빙 여러 장을 나란히 읽히면(src/home.js, 2026-10-05) "받은 증빙" 기록이
 * 거의 같은 때에 온다. 기록마다 따로 읽고-고치고-쓰면 하나가 사라진다(src/logbook.js 의 줄 세우기는 한 권 안에서만 듣는다).
 */
const tripBook = createLogbook({ storage: chrome.storage.local });

/**
 * 사후정산 입력 화면(콘텐츠 스크립트 src/afterpage.js)이 증빙 한 장을 읽어 달라고 한다. 로컬 CLI 다리(네이티브 메시징)와
 * API 키는 콘텐츠 스크립트에서 쓸 수 없다. 패널의 출장 카드와 같은 길(src/llm.js 의 receiptSmart — 로컬 CLI → API 키)로 읽고,
 * 명세(input.yaml 의 receipt)를 지난 기록만 돌려준다. 읽기만 한다 — 화면의 칸을 채우는 것은 그 화면의 스크립트다.
 * @returns {Promise<{ok: boolean, record?: object, via?: string, note?: string, error?: string}>}
 */
async function readReceipt(msg) {
  const file = msg?.file;
  if (typeof file?.dataUrl !== 'string' || !file.dataUrl.startsWith('data:')) return { ok: false, error: '읽을 파일이 없습니다.' };
  const awake = setInterval(() => chrome.runtime.getPlatformInfo?.(() => {}), AWAKE_MS);
  try {
    const { apiKey = '' } = await chrome.storage.local.get('apiKey');
    const r = await receiptSmart(
      { name: String(file.name || 'receipt'), type: String(file.type || ''), dataUrl: file.dataUrl },
      { trip: msg.ctx?.trip || {}, me: String(msg.ctx?.me || '') },
      { apiKey, useNative: true },
    );
    return { ok: true, record: r.record, via: r.via, note: r.note || '' };
  } catch (err) {
    return { ok: false, error: err?.message || String(err) };
  } finally {
    clearInterval(awake);
  }
}

/**
 * 홈의 WORKSPACE 카드가 출장 줄에 놓거나 붙여 넣은 증빙 한 장을 받아 달라고 한다(2026-10-04 사용자 지정). 카드는 콘텐츠 스크립트라
 * Claude 도 보관함(확장의 IndexedDB)도 쓸 수 없다. 패널의 출장 카드와 같은 판단(src/intake.js)으로 읽어 증빙으로 쓸 수 있는 것만
 * 보관함에 담는다 — 여기서는 여비계산서를 바꾸지 않는다(사후정산에는 홈 카드가 이어서 올린다 — src/afterup.js). 무엇을 받았는지는 활동 기록에 남긴다.
 * @returns {Promise<{ok: boolean, kept?: boolean, name?: string, label?: string, note?: string, todo?: boolean, error?: string}>}
 */
async function keepEvidence(msg) {
  const awake = setInterval(() => chrome.runtime.getPlatformInfo?.(() => {}), AWAKE_MS);
  try {
    const { apiKey = '' } = await chrome.storage.local.get('apiKey');
    const r = await intakeEvidence(msg, {
      store: createEvidenceStore(),
      read: (file, ctx) => receiptSmart(file, ctx, { apiKey, useNative: true }),
    });
    const what = !r.ok ? `실패 — ${r.error}` : !r.kept ? `${r.label} — 증빙으로 쓸 수 없음(${r.note})`
      : r.warn ? `${r.label} — 출장 기간과 안 맞아 알림 표시로 보관(${r.warn})` : `${r.label} 보관`;
    tripBook
      .add('trip', { ok: r.ok, text: `홈 카드에서 받은 증빙: ${r.name || msg?.file?.name || '?'} · ${what}`, data: { docNo: msg?.docNo, seq: msg?.trip?.seq, todo: !!r.todo } })
      .catch(() => {});
    return r;
  } finally {
    clearInterval(awake);
  }
}

/** 홈의 WORKSPACE 카드가 보관함에 무엇이 들어 있는지 줄여 적어 달라고 한다(src/evidence.js 의 MARKS_KEY) — 적어 둔 것이 아직 없을 때 한 번이다. */
function syncMarks() {
  return createEvidenceStore().sync().then(
    (marks) => ({ ok: true, marks }),
    (err) => ({ ok: false, error: err?.message || String(err) }),
  );
}

/**
 * 홈의 WORKSPACE 카드가 넣은 증빙을 그 자리에서 사후정산에 올릴 때(src/afterup.js) 보관함에 부탁하는 것들 — 카드는 보관함을 못 읽는다.
 *   evidenceGiven  그 출장의 증빙 가운데 읽은 기록이 붙은 것(파일은 빼고) — 아직 안 올린 것(todo)과 앞서 올린 항공권이다
 *   evidenceFile   증빙 한 장의 파일(숙박 줄의 첨부로 올라간다)
 *   evidenceDone   올렸다 — "아직 안 올림" 표시를 걷는다
 * 던지지 않는다 — 못 하면 까닭을 답한다.
 */
function shelf(work) {
  return Promise.resolve().then(() => work(createEvidenceStore())).then(
    (r) => ({ ok: true, ...r }),
    (err) => ({ ok: false, error: err?.message || String(err) }),
  );
}
const givenEvidence = (msg) => shelf(async (store) => ({
  // 출장 기간과 안 맞아 알림 표시로 둔 것(warn)은 주지 않는다 — 확정하기 전에는 올리지 않는다.
  items: (await store.list(String(msg?.docNo || ''))).filter((k) => k.record && !k.warn)
    .map((k) => ({ name: k.name, type: k.type || '', label: k.label, todo: !!k.todo, record: k.record })),
}));
const evidenceFile = (msg) => shelf(async (store) => {
  const hit = (await store.list(String(msg?.docNo || ''))).find((k) => k.name === msg?.name);
  if (!hit) throw new Error('보관함에 그 파일이 없습니다.');
  return { dataUrl: hit.dataUrl };
});
const evidenceDone = (msg) => shelf(async (store) => ({ settled: await store.settle(String(msg?.docNo || ''), Array.isArray(msg?.names) ? msg.names : []) }));

/** 홈의 WORKSPACE 카드가 여비계산서에 한 일(사전정산 완료·사후정산 올리기)을 활동 기록에 남겨 달라고 한다 — 기록은 한 곳에서 줄 세워 쓴다. */
function logTrip(msg) {
  return tripBook
    .add('trip', { ok: msg?.ok !== false, text: String(msg?.text || ''), data: msg?.data })
    .then(() => ({ ok: true }), (err) => ({ ok: false, error: err?.message || String(err) }));
}

/**
 * 진단 — 서비스 워커 길의 첨부 글자 먼저 뽑기(doctext/index.js 의 docText → offscreen 문서)가 실제로 도는지 본다(test/cdp/doctext.mjs 가 부른다).
 * Claude 는 부르지 않는다. 뽑은 글자는 돌려주지 않고 어떻게 읽었는지(read)와 크기만 돌려준다.
 */
async function probeDocText(msg) {
  const started = Date.now();
  const awake = setInterval(() => chrome.runtime.getPlatformInfo?.(() => {}), AWAKE_MS);
  try {
    const files = (Array.isArray(msg?.files) ? msg.files : []).filter((f) => typeof f?.dataUrl === 'string' && f.dataUrl.startsWith('data:'));
    const out = await docText(String(msg?.input || '진단'), files);
    return { ok: true, read: out.read, lean: out.lean, files: out.files.map((f) => f.name), inputLen: out.input.length, ms: Date.now() - started };
  } catch (err) {
    return { ok: false, error: err?.message || String(err), ms: Date.now() - started };
  } finally {
    clearInterval(awake);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'openSidePanel') openSidePanel(sender).then(sendResponse);
  else if (msg?.type === 'doctextProbe') probeDocText(msg).then(sendResponse);
  else if (msg?.type === 'hrPlans') readPlans(!!msg.force).then(sendResponse);
  else if (msg?.type === 'hrCommuteWeek') readCommuteWeek(!!msg.force).then(sendResponse);
  else if (msg?.type === 'receiptRead') readReceipt(msg).then(sendResponse);
  else if (msg?.type === 'evidenceKeep') keepEvidence(msg).catch((err) => ({ ok: false, error: err?.message || String(err) })).then(sendResponse);
  else if (msg?.type === 'evidenceMarks') syncMarks().then(sendResponse);
  else if (msg?.type === 'evidenceGiven') givenEvidence(msg).then(sendResponse);
  else if (msg?.type === 'evidenceFile') evidenceFile(msg).then(sendResponse);
  else if (msg?.type === 'evidenceDone') evidenceDone(msg).then(sendResponse);
  else if (msg?.type === 'tripLog') logTrip(msg).then(sendResponse);
  else return false;
  return true;   // 답은 나중에 준다
});
