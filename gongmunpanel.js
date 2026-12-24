// 공문 탭의 화면. 무엇을 어떤 틀에 넣을지·결재선·한도는 src/gongmun.js 가, 문서 읽기는 src/llm.js 의 gongmunSmart 가 한다.
// 여기는 그 둘을 화면에 잇기만 한다.
//
// '공문 작성' 은 새 공문 창을 열어 과제(Job Id)·제목·차수·본문·문서설정·결재선(위임전결)·첨부(읽은 문서를 문서마다 PDF 로 묶어 파일첨부에)를 넣는다
// (src/gmwrite.js — 2026-10-08 사용자 지정: "공문에서 열기가 아니라 공문을 작성해야지" · 2026-10-12: "공문에 첨부파일이 들어가 있지 않음"). 임시저장·상신은
// 창에서 사람이 한다 — 오른쪽의 '공문 보기' 가 그 창을 앞으로 가져오고 단추 아래 상태 줄이 쓰는 중·다 씀을 말한다(같은 날 사용자 지정: "작성 중인지 완료인지
// 알 수가 없음 … 우측에 공문 완료 시 공문 보기 버튼"). 제목·본문 복사 단추는 뺐다(10-08 — 창에 바로 넣는다).
//
//   갈래(구매·교육·출장) → 과제 고르기(갈래 아래의 별칭 칩) → 문서 넣기(캡처 붙여넣기·끌어다 놓기·고르기·보고 있는 탭 통째로 캡처·웹페이지의 부분 골라 캡처) → 읽은 칸 고치기 → 문서설정·위임전결 → 공문 작성(첨부까지) → 공문 보기로 창을 열어 임시저장·상신
//
// 외부활동은 외부강의등 신고서(칸이 정해진 폼)다(2026-10-15 사용자 지정) — 과제를 고르지 않고, 직급·당월 누적·당해 연도 누적·총 시간과 요청인의 대표자·담당자는
// 공문 이력의 지난 신고서와 다른 칸으로 셈해 채우며(outsideAuto), 공문 탭의 본문은 넣을 칸의 미리보기다(고쳐도 신고서에 들어가지 않는다).
//
// 구매의뢰는 구매요청서(KR_Purchase_Order — 총무팀 수신, 칸이 정해진 폼)다(2026-10-17 사용자 지정: "구매 시 총무팀에 구매의뢰 하는 공문기능 … 그 의뢰서는 구매공문과 연동되어야
// 하고, 우측 하단에 구매의뢰하기 버튼을 넣던지, 구매할때 같이 작성할 수 있던지") — 구매 품의에서 두 길로 든다: 공문 작성 줄의 '구매의뢰 작성'(지금 구매 초안으로 — orderFromHere)과
// 공문 이력의 구매 품의 카드 우측 하단의 '구매의뢰'(그 줄을 선행 품의로 — orderFromRow). 둘 다 src/gongmun.js 의 orderFromPurchase 로 초안을 만들고, 수요시기·특기사항·계정과목명·
// 첨부자료 안내문구는 orderAuto 가 셈해 채운다(autoFill).
//
// 양식(eclass 양식·제목 틀·본문 틀)과 공문 설정(부서·부서장·소장·본부장·문서번호 부서·과제 — R&D 탭에 과제가 있으면 그 과제들)은 이 탭 아래의 접힌 칸에서 고친다.
// 공문 설정에는 참조자 칸이 없다(2026-10-15 사용자 지정: "참조자는 공문마다·과제마다 들어가는 사람이 다르므로 전역 설정에 둘 수 없다") — 과제의 계획서
// YAML(공문.참조자)에 공문 종류별로 적거나, R&D 탭의 '참여인력'에서 행정 담당 등을 참조로 고른다(그 과제의 공문마다 — 2026-10-16 사용자 지정
// "과제 별로 동일한 사람이 들어 갈 수 있도록", "참여연구자 및 행정 지원.. 으로 해서 행정지원 사람 넣을 수 있도록"). 결재선에 고른 과제·고른 갈래의 것이
// 선다(src/gongmun.js 의 projectRefs). 어디에도 없으면 비운다. 문서설정의 결재선 줄은 그것을 보이기만 한다(paintLineSet).
// 갈래·틀·칸·위임전결·문서설정의 원본은 레시피(recipes/gongmun)다.

import {
  KINDS, KIND_ORDER, FORMS, MAX_PROJECTS, VAR_GROUPS, FIELDS,
  KIND_KEY, PRESET_KEY, PROJECTS_KEY, TEMPLATES_KEY, DRAFT_KEY, RND_EXTRA_KEY,
  templateOf, templateKey, afterAttach, templatesOf, normalizeTemplates, pickTemplate, addTemplate, editTemplate, removeTemplate, MAX_TEMPLATES, normalizePreset, normalizeProjects, normalizeRndExtra, sameProject, fromRecord, blankDraft, summaryOf,
  overLimit, approvalLine, lineText, compose, needs, attachName, whoOf, DOC_NAMES, won, moneyOf, docNoCandidates, ROLE_LABEL,
  mergeDraft, applyReason, REASON_KEYS, agentInput, applyAgent, hasAgent, EMPTY_ROW, eduModeOf, spreadParts, guessParts, attachWithCut, rndProjects, nextYearProject, projectRefs, moreLead, compareQuote, COMPARE_PART, lineRefs, subUserRefs, rankKey,
  docSettingOf, settingText, settingPatch, delegationOf, RANKS, RANK_KEY, RANK_WHY, SETTING_OPTIONS, dotDate, formsFor, fieldForm, hasRows, outsideAuto, orderAuto, orderFromPurchase, subscribeAuto, exVat, vatSwitched, fieldLabel, isVatNote,
  consultAuto, pricedConsult, refreshConsultOverview, varsFor, casesOf, draftForRecord, tableHtml, isTableLine, cellsOf, consultDetail, CONSULT_DETAIL,
  josa, hasBatchim,
} from './src/gongmun.js';
import {
  HIST_KEY, SPANS, SPAN_LABEL, spanFrom, OUTSIDE_FORM, RESEARCH_FORM, BOXES, normalizeHist, listMine, listBoxes, readOutsideReport, kindOf, stateOf, outsideSummary, outsideHistory, viewUrl,
} from './src/gmlist.js';
import { AuthError } from './src/net.js';
import { PORTAL_HOME_URL } from './src/config.js';
import { SEARCH_KEY, AGENT_KIND, DIRS, DIR_LABEL, DIR_BOXES, DIR_TITLE, CUSTOM, parseQuery, periodOf, filterRows, sameRead, normalizeSearch } from './src/gmsearch.js';
import { showTab } from './src/gmwrite.js';
import { RECIPE } from './src/gmrecipe.js';
import { createDispatcher } from './actions/dispatch.js';
import { problemsOf, jumpsOf, paintJumps, flashFocus } from './src/jump.js';
import { resolvePreset } from './actions/preset.js';
import { ActionError } from './actions/gate.js';
import { registerGongmun } from './actions/runners/gongmun.js';
import { BOOK_KEY, normalizeBook, refsText, supportText, MAX_PROJECTS as RND_MAX } from './src/rnd.js';
import { SET_KEY as RND_SET_KEY } from './src/rnderp.js';
import { budgetCheck, budgetText, budgetTitle, itemOf } from './src/gmbudget.js';
import PLAN from './rerp/plan.js';
import { askClaude, gongmunSmart, gongmunReasonSmart, gongmunAgentSmart, subPlansSmart, readLocalFile } from './src/llm.js';
import { readSlots } from './src/pagecap.js';
import { dropReady, parseDrop, grabDropped } from './src/mailgrab.js';
import { cutBoxes, cutDrop, cutName, cutQuote, CUT_PAD, PAD_STEP, MAX_PAD } from './src/quotecut.js';
import { createWebPick, pickButton } from './webpick.js';
import { createMailBox, MAIL_KEY, MAIL_TEMPLATES_KEY } from './gmmailbox.js';
import { consultMailGroups, consultSends } from './src/consultmailgroup.js';
import { CLOUD_CHECKPOINT, DELETED_CARDS, consultFilesMatch } from './src/personalsync.js';
import { createConsultBox, CONSULT_KINDS } from './gmconsultbox.js';
import { refreshConsultFees } from './src/consultbody.js';
import { consultPeriodDraft, consultTerms } from './src/consultterms.js';
import { createMergePicker } from './gmconsultmerge.js';
import { docsForAssignments, mergedOrder, personalPolicy, recordConsultDoc, sourcePeople } from './src/consultmerge.js';
import { addedName, cardTitle, createConsultCards, docStateLabel, newCard, restoreCardRounds, savedConsults, STAGE_LABEL } from './gmconsultcards.js';
import { addExpertsWork, consultCosts, mailFilesOf, sameCases } from './src/consult.js';
import { consultAttachments, packConsultAttachments, toBase64 } from './src/consultattach.js';
import { addrsOf, consultMailAssignments, expertOf, mailOf, MAILTRACK_KEY, sameAssignments } from './src/gmmail.js';
import { memoSuggest } from './src/memo.js';
import { idbBackend } from './src/evidence.js';
import { fetchAcct, fiscalYearOf } from './src/eacct.js';
import { createSubBox } from './gmsubbox.js';
import { createDraftCards, DRAFT_MAX } from './gmdraftcards.js';
import { plansFromLines, servicesIn, serviceKey, hasSubs } from './src/gmsubscribe.js';
import { createShotStore, SHOT_PART } from './src/gmsubshots.js';
import { fetchRate } from './src/fxrate.js';
import { sourceKind, urlOf, captureUrl, allowSites } from './src/urlcap.js';

const FILE_LIMIT = 10 * 1024 * 1024;
/**
 * 원본 첨부의 한도 — 메일 첨부처럼 파일 자체로 두었다가 공문 창의 파일첨부에 그대로 올리는 파일(2026-10-15 사용자 지정: "첨부는 파일 자체로
 * 관리하지만 ocr 해서 이것도 필요한 내용으로 넣는 거지"). Outlook 첨부는 25MB 까지 온다. 읽기에 보내는 그림·PDF 는 FILE_LIMIT 그대로다.
 */
const ORIGINAL_LIMIT = 25 * 1024 * 1024;
/** 공문 창의 파일첨부 칸 수(src/gmwrite.js — RadUpload 다섯 칸). 묶은 PDF 가 먼저 들고 원본 첨부가 뒤에 든다. */
const ATTACH_SLOTS = 5;
/** 원본 첨부에서 뽑은 글자의 몫 — 읽기 입력은 18000자에서 잘린다(src/llm.js 의 gongmunInput). 파일 하나가 가져가는 몫의 아래·위. */
const TEXT_ROOM = 18000;
const OFFICE_MIN = 1500;
const OFFICE_MAX = 8000;
/** 한 번에 읽는 장 수. 로컬 CLI 다리는 여섯 장까지 받는다(native/host.mjs). 웹페이지 캡처의 그 밖의 장은 첨부에만 넣는다. */
const MAX_FILES = 5;
const SAVE_WAIT_MS = 400;
/** 읽은 파일·오린 견적서를 갈래마다 남기는 IndexedDB(keepFiles) — 초안(DRAFT_KEY)에 넣기에는 크다. */
const FILES_DB = 'krsGongmunFiles';
/** 화면의 접힘·선택 탭은 초안 및 eclass 작성 결과 탭 ID와 별도로 저장한다. */
const VIEW_KEY = 'gongmunView';
/** 사람 이름 → 직급(e-Class 인명에서 알아 둔 것 — { 이름(공백 없이): '수석' }). 공문의 과제책임자 직급과 구독 사용자의 직급에 쓴다(2026-12-23). */
const RANKS_KEY = 'gongmunRanks';
const RANKS_MAX = 200;
/** 오린 견적서(저장소에 두지 않는 것)를 비교작성 탭에 건네는 세션 저장소 키 — 창을 다 닫으면 사라진다. */
const CUT_KEY = 'gongmunCut';
/** 이 창의 표 — 저장한 초안에 적어 두어(by) 저장소 변화가 내가 쓴 것인지 가린다(사이드패널과 비교작성 탭이 같은 초안을 본다). */
const INSTANCE = Math.random().toString(36).slice(2, 10);
/**
 * 비교작성 탭에 초안이 없을 때의 안내 — 문서 없이 쓰기(구매는 구독 품의 쓰기)는 여기서도 되고(2026-12-24 사용자 지정: "교육으로 갔으면 … 이제 교육을 작성할 수 있게 해야"),
 * 문서 넣기와 자문 카드 만들기는 사이드패널에서 한다.
 */
const NO_DRAFT_TAB = '문서 없이 쓰기로 여기서 바로 쓰거나, 사이드패널의 공문 탭에서 문서를 넣으면 여기에 보입니다.';
const NO_CARD_TAB = '자문 카드는 사이드패널의 공문 탭에서 만듭니다 — 만들면 여기에 보입니다.';
const VIA_LABEL = { cli: '로컬 CLI', api: 'API 키', local: '규칙 해석' };
/** 견적서를 오리는 갈래 — 구매(쇼핑몰 화면)와 교육(온라인 강의 페이지의 수강료 칸 — 2026-10-08 사용자 지정). 레시피 purpose.yaml 의 quote_crop. */
const CUT_KINDS = new Set(KIND_ORDER.filter((k) => KINDS[k].cut));
/** 채팅 칸에 남겨 두는 말 수(내 말·답 합쳐서). */
const CHAT_KEEP = 6;
/** 에이전트 칸에 남기는 내 말 한 줄의 길이 — 다음 말을 보낼 때 앞서 주고받은 말로 같이 간다(src/gongmun.js agentInput). */
const SAY_KEEP = 600;
/**
 * 과제를 갈래 아래의 별칭 칩(gmProjBar)에서 먼저 고르는 갈래(2026-10-08 사용자 지정: "구매, 교육, 출장일때 어떤 과제인지 별칭으로 상단에서 우선 선택") — 과제를 고르는 갈래 모두
 * (레시피 purpose.yaml 의 project 가 false 가 아닌 것, KINDS.project). 과제를 고르지 않는 갈래(외부활동 — 외부강의등 신고서, 2026-10-15)는 고르는 곳이 없다.
 * 2026-10-17 까지는 ['purchase', 'edu', 'trip'] 을 손으로 적어 레시피에 목적을 더하면 빠뜨리기 쉬웠다(Codex 검토). 작성 내용 탭 안의 과제 목록(paintProjList)은 그 밖의 갈래 몫으로 남겨 둔다.
 */
const PICK_FIRST = KIND_ORDER.filter((k) => KINDS[k].project);
/** 구독 칸이 서는 갈래 — 레시피 purpose.yaml 에 요금표(subscription)가 있는 것(구매, 2026-12-23). */
const SUB_KINDS = new Set(KIND_ORDER.filter((k) => RECIPE.purposes[k].subscription));
/**
 * 구매 갈래의 하위 메뉴 — 갈래 줄 바로 아래의 `구독`(2026-12-23 사용자 지정: "근데 구매 누르면 구독이라는 메뉴가 안나오냐"). 초안이 있든 없든, 어느 탭을 보고 있든 선다 —
 * 전에는 초안이 없을 때의 `구독 품의 쓰기` 와 작성 내용 탭 안에 접힌 구독 칸뿐이라 초안이 이미 있으면 보이지 않았다. 누르면 startSubscribe.
 */
const SUB_MENU = '<div class="gm-subkind-row"><button type="button" class="gm-subkind" data-gm-sub="subscribe" aria-pressed="false"'
  + ' title="구독 품의 — 서비스사·플랜·기간·사용자·직급을 넣으면 금액을 셈해 구매 품의를 씁니다">구독</button></div>';
/** 갈래 단추에 결재 중인 품의 수를 붙이는 갈래(2026-12-14 사용자 지정: "자문탭에는 진행 중인 자문건 수를 넣어줘") — paintKindCounts. */
const COUNT_KINDS = ['consult'].filter((k) => KINDS[k]);

const pad = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** 500만원처럼 만 단위로 끊어 말한다. */
const manwon = (n) => (n % 10000 === 0 ? `${(n / 10000).toLocaleString('ko-KR')}만원` : won(n));
const formLabel = (id) => FORMS.find((f) => f.id === id)?.label || id;

/**
 * @param {{$:Function, escapeHtml:Function, logEvent:Function, ai:() => {apiKey:string, cli:boolean}, me?:() => string,
 *   flash?:(btn:HTMLElement, text:string, ms?:number) => void, registerConsultMail?: Function,
 *   webcap?:{front?:Function, start?:Function, parts?:Function}}} deps
 *   webcap 은 웹페이지를 찍는 길(src/pagecap.js — 보고 있는 탭 통째로·페이지 위의 부분 고르기·고른 부분 찍기) — 캡처 단추(webpick.js)에 넘긴다
 *   compareTab 은 비교작성 탭일 때의 갈래(sidepanel.html?compare=갈래 — sidepanel.js) — 그 갈래의 초안을 작성 내용(공문)·읽은 내용 두 칸으로 넓게 보인다
 *   actions 는 행위 디스패처(actions/dispatch.js — sidepanel 이 만들어 근태·공문 패널이 같이 쓴다). 없으면(단독 테스트) 여기서 만든다
 */
export function createGongmunPanel({ $, escapeHtml, logEvent, ai, me = () => '', flash = () => {}, webcap = {}, compareTab = '', actions: given = null, openSetting = null, suggest = memoSuggest,
  registerConsultMail, consultOpinions = null, acct = { get: (year, io) => fetchAcct(year, io) }, filesBackend = idbBackend({ name: FILES_DB, store: 'files' }),
  // 구독 품의의 요금제 화면 보관함(src/gmsubshots.js — 기본은 확장 폴더의 그림, 받은 것은 IndexedDB). 검사는 갈아 끼운다.
  subShots = createShotStore(),
  // 구독 칸의 요금제 가져오기 길(조사·찍기·파일 읽기 — 아래 subSource 의 기본을 덮는다). 검사는 갈아 끼운다.
  subSource: givenSource = null,
  // 구독 칸의 오늘 환율(src/fxrate.js — 공개 고시 환율). 검사는 갈아 끼운다.
  fxRate = fetchRate,
  // 자문 세부내역 PDF(2026-12-19 — 본문 표에서 뺀 위원 × 대상 보고서). 캔버스로 그리므로 검사는 갈아 끼운다.
  detailPdf = async (detail) => (await import('./src/consultdetail.js')).detailPdf(detail),
  // e-Class 로그인 화면 열기(src/portallogin.js createPortalLogin — 패널이 하나를 같이 쓴다). 공문 이력이 로그인이 풀린 것을 알았을 때 부른다. 없으면 말만 한다.
  portalLogin = null }) {
  const el = {
    root: $('gongmun'), kinds: $('gmKinds'), projBar: $('gmProjBar'), pick: $('gmPick'), projLabel: $('gmProjLabel'),
    intake: $('gmIntake'), evidenceCount: $('gmEvidenceCount'), evidenceToggle: $('gmEvidenceToggle'), evidenceBody: $('gmEvidenceBody'), file: $('gmFile'), dropLead: $('gmDropLead'), capture: $('gmCapture'),
    manual: $('gmManual'), startOpinions: $('gmStartOpinions'), status: $('gmStatus'),
    // 구독(구매 갈래 — 2026-12-23): 넣는 곳의 구독 품의 쓰기 단추와 작성 내용 탭의 구독 칸(안은 gmsubbox.js 가 그린다).
    subStart: $('gmSubStart'), subs: $('gmSubs'),
    // 읽은 내용 탭(readView) — 읽은 칸(moreFields — 펼쳐 두는 칸이 아닌 것)·품목·오린 견적서. 비교작성이면 고른 탭 오른쪽에 나란히 선다.
    draft: $('gmDraft'), readView: $('gmReadView'), moreFields: $('gmMoreFields'), compare: $('gmCompare'),
    agent: $('gmAgent'), agentInput: $('gmAgentInput'), agentGo: $('gmAgentGo'), agentLog: $('gmAgentLog'),
    // 자문 건 표(자문 내역 탭 — 읽기만, 2026-12-14)와 공문작성 탭 본문의 표 미리보기.
    cases: $('gmCases'), bodyTables: $('gmBodyTables'),
    source: $('gmSource'), cut: $('gmCut'), items: $('gmItems'), limit: $('gmLimit'), compareQuote: $('gmCompareQuote'), projects: $('gmProjects'), projInfo: $('gmProjInfo'), budget: $('gmBudget'),
    fields: $('gmFields'), line: $('gmLine'), need: $('gmNeed'), reset: $('gmReset'),
    workspace: $('gmWorkspace'), workspaceBody: $('gmWorkspaceBody'), workspaceToggle: $('gmWorkspaceToggle'), workspaceFoldLabel: $('gmWorkspaceFoldLabel'),
    viewTabs: $('gmViewTabs'), viewDraft: $('gmViewDraft'), viewDoc: $('gmViewDoc'), viewRead: $('gmViewRead'),
    // 메일 탭 — 메일 틀이 있는 갈래(자문)에서만(2026-12-14 사용자 지정: "자문 내역 으로 두고, 메일 그리고 공문작성 탭을 각각 넣어줘"). 안은 gmmailbox.js 가 그린다.
    viewMail: $('gmViewMail'), mail: $('gmMail'),
    // 자문위원 탭·자문 파일 탭 — 자문 건 표를 읽는 갈래(자문)에서만(2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아"). 안은 gmconsultbox.js 가 그린다.
    viewExperts: $('gmViewExperts'), experts: $('gmExperts'), viewWorks: $('gmViewWorks'), works: $('gmWorks'),
    stage: $('gmStage'), stageBefore: $('gmStageBefore'), stageAfter: $('gmStageAfter'), stageNote: $('gmStageNote'), opinions: $('gmOpinions'), opinionsText: $('gmOpinionsText'), opinionsFresh: $('gmOpinionsFresh'),
    doc: $('gmDoc'), formName: $('gmFormName'), title: $('gmTitle'), body: $('gmBody'), edited: $('gmEdited'), regen: $('gmRegen'),
    // 공문 작성·공문 보기 단추 한 줄과 그 아래 상태 줄(쓰는 중·다 씀) — 2026-10-12 사용자 지정("작성 중인지 완료인지 알 수가 없음").
    write: $('gmWrite'), done: $('gmDone'), showDoc: $('gmShowDoc'), writeState: $('gmWriteState'), writeLog: $('gmWriteLog'), savePdf: $('gmSavePdf'), steps: $('gmSteps'),
    // 구매의뢰 작성 — 같은 줄의 세 번째 단추(구매 갈래에서만 — 2026-10-17 사용자 지정: "우측 하단에 구매의뢰하기 버튼 … 구매할때 같이 작성").
    order: $('gmOrder'),
    setBox: $('gmSetBox'), setState: $('gmSetState'), rank: $('gmRank'), rankWhy: $('gmRankWhy'), retention: $('gmRetention'), docNoOne: $('gmDocNoOne'),
    receiver: $('gmReceiver'), scope: $('gmScope'), emergency: $('gmEmergency'), approvingOpen: $('gmApprovingOpen'), drm: $('gmDrm'), tag: $('gmTag'), setReset: $('gmSetReset'),
    // 문서설정의 결재선 줄 — 과제 책임자(합의자)·참조자를 보이기만 한다(적는 곳은 R&D 탭 — 과제 정보의 책임자, 참여인력 — 2026-10-16).
    lineSet: $('gmLineSet'), lead: $('gmLineLead'), refs: $('gmLineRefs'), lineWhy: $('gmLineWhy'), lineGo: $('gmLineGo'),
    tplBox: $('gmTplBox'), tplState: $('gmTplState'), tplForm: $('gmTplForm'), tplFormId: $('gmTplFormId'),
    tplTitle: $('gmTplTitle'), tplBody: $('gmTplBody'), vars: $('gmVars'),
    tplPick: $('gmTplPick'), tplAdd: $('gmTplAdd'), tplDel: $('gmTplDel'), tplName: $('gmTplName'),
    tplEdit: $('gmTplEdit'), tplView: $('gmTplView'), tplPreview: $('gmTplPreview'), tplPreviewNote: $('gmTplPreviewNote'), tplPreviewTitle: $('gmTplPreviewTitle'), tplPreviewBody: $('gmTplPreviewBody'),
    presetBox: $('gmPresetBox'), presetState: $('gmPresetState'), dept: $('gmDept'), head: $('gmHead'),
    director: $('gmDirector'), chief: $('gmChief'), docNo: $('gmDocNo'), docNoHint: $('gmDocNoHint'),
    projList: $('gmProjList'), projAdd: $('gmProjAdd'), projCount: $('gmProjCount'),
    // 공문 이력 — 작업 카드 아래의 접힌 칸(eclass 기안함에서 읽은 내 공문, src/gmlist.js)과 작성 내용 탭의 사례비 누계 줄(외부활동).
    feeSum: $('gmFeeSum'), acctRow: $('gmAcctRow'), histBox: $('gmHistBox'), histState: $('gmHistState'), histRange: $('gmHistRange'), histSpan: $('gmHistSpan'), histAll: $('gmHistAll'),
    histRefresh: $('gmHistRefresh'), histNote: $('gmHistNote'), histList: $('gmHistList'),
    // 에이전트(공문 검색, src/gmsearch.js) — 갈래 줄의 에이전트 단추가 켜는 카드: 말 칸·찾기, 받은·보낸, 기간, 상태 줄, 찾은 공문 카드.
    search: $('gmSearch'), searchText: $('gmSearchText'), searchGo: $('gmSearchGo'), searchDir: $('gmSearchDir'), searchSpan: $('gmSearchSpan'),
    searchState: $('gmSearchState'), searchNote: $('gmSearchNote'), searchList: $('gmSearchList'),
  };
  // 웹페이지 캡처 단추 둘(보고 있는 탭 · 부분 골라 캡처) — 출장 카드의 증빙 넣는 곳과 같은 것이다(webpick.js, 2026-10-08 사용자 지정).
  const pick = createWebPick(webcap);
  const PICK_KEY = 'gongmun';
  // 공문 이력의 '삭제'(dropRow) — delArm 은 한 번 누른(붉어진) 줄의 문서번호(3초), delBusy 는 지우는 중인 줄의 문서번호.
  let delArm = '';
  let delBusy = '';
  let delTimer = 0;
  const st = {
    // writing 은 뒤 탭에 쓰는 중, lastTab 은 연 공문 창의 탭, writeDone 은 끝난 작성의 결과({ ok, docId, bad(안 된 단계 이름) } — 쓰기 전·쓰는 중은 null, 취소했으면 { cancelled }).
    // writeAbort 는 쓰는 동안의 AbortController — 작성 취소 단추가 abort 한다(2026-10-27). writeDocId 는 쓰는 창이 받은 문서번호 — 작성 취소가 임시보관함에서 지운다(같은 날).
    kind: KIND_ORDER[0], ranks: {}, loaded: false, busy: false, capturing: false, ready: true, reasonBusy: false, writing: false, lastTab: null, writeDone: null, writeAbort: null, writeDocId: '',
    preset: normalizePreset(null),
    // projects 는 저장된(이름이 있는) 과제, rows 는 공문 설정 칸에 펼쳐 둔 줄(아직 이름을 적지 않은 줄도 있다).
    projects: [], rows: [],
    // 구매의뢰가 e-accounting 에서 바로 받은 회계 예산(I/O → 스냅샷)과 받는 형편 — R&D 탭에서 조회하지 않은 과제도 채운다(acctAuto, 2026-10-29).
    acctGot: {}, acctRun: { io: '', busy: false, msg: '' },
    // 초안에서 고르는 과제는 R&D 탭의 과제다(rndBook — src/gongmun.js 의 rndProjects, 2026-10-08 사용자 지정). book 은 탭을 열 때마다 다시 읽는다.
    // R&D 탭에 과제가 없으면 공문 설정의 과제를 고른다. extra 는 R&D 과제마다 공문 설정에서 적은 개요·계정이다(normalizeRndExtra).
    book: null, rnd: [], extra: {},
    // R&D 설정(rndSettings 원본 — rERP 를 켰는지, 집행에 미청구·사용계획을 더하는지)과 예상 비용(plannedExpenses) — 예산 줄(src/gmbudget.js)이 R&D 탭과 같은 잔액을 내게. 장부와 함께 읽는다(loadBook).
    rndSet: null, plans: {},
    // 갈래마다 등록한 내 양식과 쓰는 것({ pick, list } — src/gongmun.js 의 normalizeTemplates). 등록한 것이 없는 갈래는 기본 양식이다.
    templates: {},
    // 갈래마다 쓰고 있는 것 — { draft, source, notes, project(과제명), title·body(직접 고쳤으면 그 글, 아니면 null), files(읽은 파일 — 저장하지 않는다),
    //   parts(읽기가 가린 파일마다의 종류), cut(구매·교육 — 가격과 그 둘레를 오린 견적서, src/quotecut.js — 저장하지 않는다) }
    work: {},
    // 자문 밖의 갈래에서 쓰다가 카드로 둔 다른 초안들(갈래 → 작업들 — 초안 카드, gmdraftcards.js). 화면과 그 밖의 코드는 work[갈래](고른 초안)만 본다.
    parked: {},
    // 선택한 카드는 기존 작업 경로(work.consult)를 쓴다. 나머지는 카드 목록과 저장에만 참여한다.
    consultOthers: [],
    // tab 은 작성 내용(draft)·공문(doc)·읽은 내용(read). 비교작성 탭(compareTab)이면 읽은 내용은 늘 오른쪽에 있어 tab 은 draft·doc 뿐이고 저장하지 않는다.
    view: { tab: 'draft', evidenceOpen: true, workspaceOpen: true },
    // 비교작성 탭이면 그 갈래(sidepanel.html?compare=갈래). 사이드패널이면 ''.
    compareTab: KINDS[compareTab] ? compareTab : '',
    // 갈래마다 한도에 걸려 있는지 — 새로 걸릴 때 한 번만 읽은 내용 탭으로 간다(칸을 고칠 때마다 가지 않게).
    blocked: {},
    // 고친 초안을 아직 저장소에 쓰지 않았다(saveWork 의 미룸) — 그 사이 다른 창이 쓴 같은 갈래는 받지 않는다(곧 나갈 내 저장이 이긴다).
    dirty: false,
    // 갈래마다 세션 저장소에 건넨 오린 견적서 — 같은 것이면 다시 건네지 않는다.
    stashed: {},
    // 갈래마다 파일 보관(IndexedDB)에 남긴 읽은 파일·오린 견적서 — 같은 것이면 다시 쓰지 않는다(keepFiles).
    filed: {},
    lastProject: '',
    // 공문 이력(src/gmlist.js) — 저장소에 읽어 둔 것(at·from·to·span·rows·reports·notes)에 화면 형편(busy·step·error·all·open·tried)을 얹는다.
    hist: { ...normalizeHist(null), busy: false, step: '', error: '', auth: null, all: false, open: '', tried: false },
    // 에이전트(공문 검색, src/gmsearch.js) — 저장소에 둔 것(on·dir·span·from·to·label·text·keyword·terms·at·read·rows·notes)에 화면 형편(busy·step·error·open)을 얹는다.
    // on 이면 공문 탭이 에이전트 갈래로 열린다(갈래 줄과 검색 카드만). 비교작성 탭에는 없다.
    search: { ...normalizeSearch(null), busy: false, step: '', error: '', open: '' },
  };

  const cur = () => st.work[st.kind] || null;
  /**
   * 초안 카드(자문 밖의 갈래 — 2026-12-24 사용자 지정: "구매구독이라면 이것도 카드를 두고 2개 이상 동시에 만들수도 있으면 좋겠어" · "작성하던 내용도 '정리' 삭제/취소?").
   * 갈래마다 고른 초안이 work[갈래]이고 나머지는 parked[갈래]에 카드로 둔다 — 고른 것이 없을 수도 있다(`＋ 새 초안` 을 누른 뒤 · 고른 것을 지운 뒤: 문서 넣는 곳이 선다).
   * 초안의 열쇠(draftKey)는 읽은 파일을 두는 자리(keepFiles)이기도 하다 — 카드가 생기기 전의 초안은 갈래 이름 그대로이고, 그 자리가 차 있을 때 만든 초안은 fid 를 받는다.
   */
  const parkedOf = (k = st.kind) => st.parked[k] || [];
  const draftsOf = (k = st.kind) => (k === 'consult' ? [] : [st.work[k], ...parkedOf(k)].filter(Boolean));
  const draftKey = (w, k) => (typeof w?.fid === 'string' && w.fid ? w.fid : k);
  /** 새 작업의 자리 — 앞 작업을 갈아 끼우는 것이면(prev — 문서를 더 넣어 다시 읽음) 그 자리 그대로, 아니면 만든 차례(no)와 빈 열쇠를 받는다. */
  function slotFor(kind, prev = null) {
    if (prev) return { ...(prev.fid ? { fid: prev.fid } : {}), ...(prev.no ? { no: prev.no } : {}) };
    const others = parkedOf(kind);
    const no = Math.max(0, ...others.map((w) => w.no || 1)) + 1;
    return { ...(others.some((w) => !w.fid) ? { fid: `${kind}:${Math.random().toString(36).slice(2, 10)}` } : {}), ...(others.length ? { no } : {}) };
  }
  // 구독 칸(구매 갈래 — gmsubbox.js, 2026-12-23 사용자 지정: "구매에 구독을 넣고 … 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산"). 구독 줄을 고치면 onSubsChange 가 다시 셈한다.
  /**
   * 구독 칸의 요금제 가져오기 길(gmsubbox.js fetchPlans — 2026-12-23 사용자 지정: "없는 경우 에이전트가 조사해서 리스트 갖어오고 플랜도 캡쳐해서 … 첨부로" · "url 이나
   * 로컬 경로를 줘도 받아서 처리"): 서비스 이름은 에이전트가 웹에서 조사하고(src/llm.js subPlansSmart — 로컬 Claude CLI 만), 주소는 새 탭에 열어 통째로 찍고(src/urlcap.js),
   * 내 PC 의 파일은 다리가 읽어 준다(readLocalFile). 찍거나 받은 화면의 요금은 구매 문서 읽기(gongmunSmart)가 읽는다 — 요금이 적힌 구독 줄이 요금표가 된다.
   */
  const subSource = {
    kindOf: sourceKind,
    allow: () => allowSites(),
    research: async (name) => {
      const { apiKey, cli } = ai();
      const got = await subPlansSmart(name, { apiKey, useNative: cli });
      if (!got.data) {
        logEvent('gongmun', false, `구독 요금 조사 실패 · ${name} · ${(got.fails || []).join(' / ')}`);
        throw new Error((got.fails || []).join(' · ') || '요금제를 조사하지 못했습니다');
      }
      logEvent('gongmun', true, `구독 요금 조사 · ${name} → ${got.data.service || name} ${got.data.plans?.length || 0}건${got.data.url ? ` · ${got.data.url}` : ''}`);
      return got.data;
    },
    capture: (url) => captureUrl(urlOf(url) || url, { today: today() }),
    local: (path) => readLocalFile(path),
    read: async (files, text) => {
      const { apiKey, cli } = ai();
      const got = await gongmunSmart({ files: files.slice(0, MAX_FILES), text: String(text || '').slice(0, TEXT_ROOM) }, { kind: 'purchase', today: today() }, { apiKey, useNative: cli });
      return plansFromLines(got.record.subs);
    },
    ...(givenSource || {}),
  };
  const subBox = createSubBox({
    box: el.subs, escapeHtml, work: () => (SUB_KINDS.has(st.kind) ? cur() : null), me, today, onChange: (w) => onSubsChange(w),
    // 사용자 이름을 적으면 e-Class 인명에서 직급을 찾아 넣는다(rankCandidates).
    ranks: (name) => rankCandidates(name),
    // 외화 구독 줄이 있고 환율이 비었으면 오늘 환율을 찾아 넣는다(2026-12-24 사용자 지정: "달러 환율은 에이전트가 찾아서 입력하고").
    fx: async (currency) => {
      try {
        const got = await fxRate(currency);
        logEvent('gongmun', true, `환율 조회 · 1 ${currency} = ${got.rate.toLocaleString('ko-KR')}원 · ${[got.date, got.source].filter(Boolean).join(' ')}`);
        return got;
      } catch (e) {
        logEvent('gongmun', false, `환율 조회 실패 · ${currency} · ${e.message}`);
        throw e;
      }
    },
    // 비교작성 탭은 파일을 갖지 않는다 — 요금제 화면·가져오기는 사이드패널에서만.
    ...(compareTab ? {} : { shots: subShots, source: subSource, onShots: (w) => syncSubShots(w) }),
  });
  const cardId = () => cur()?.card?.id || '';
  const consultWorks = () => st.work.consult ? [st.work.consult, ...st.consultOthers] : [];
  const deletedCards = new Set();
  const rememberDeleted = ids => {
    if (!Array.isArray(ids)) return;
    for (const id of ids) {
      if (typeof id !== 'string' || !/^consult(?::[\w-]+)?$/.test(id)) continue;
      deletedCards.add(id);
      delete st.filed[id];
      mailBox.removeCard(id, true);
    }
    for (const [key, result] of writeResults) {
      if (result.sources.some(id => deletedCards.has(id))) writeResults.delete(key);
    }
  };
  // 원본 초안과 메일은 항상 cur()를 쓴다. 라운드 선택은 공문과 그 비용·결재선에만 적용한다.
  let merged = null;
  const docWork = () => (merged && st.kind === 'consult' && merged.card.id === cardId() ? merged : cur());
  /** 초안에서 고르는 과제 — R&D 탭의 과제, 없으면 공문 설정의 과제. */
  const choices = () => (st.rnd.length ? st.rnd : st.projects);
  /** 갈래가 과제를 고르는가 — 외부활동(외부강의등 신고서)은 고르지 않는다(KINDS.project). */
  const usesProject = (kind = st.kind) => KINDS[kind]?.project !== false;
  const projectOf = (w, kind = st.kind) => (usesProject(kind) && choices().find((p) => p.name === w?.project)) || null;
  /**
   * 사유를 쓰는 근거로 보는 과제 — 기본은 올해 차년도의 연구 내용이고, 초안에서 `차년도` 로 썼으면(w.reasonYear === 'next') 다음 차년도의 것이다
   * (src/gongmun.js nextYearProject · 2026-12-23 사용자 지정: "이거 기본이 올해인데 차년도 누르면 내년연구내용으로 넣을 수 있도록 해줘"). 사유 쓰기와 에이전트가 본다 —
   * 공문의 과제 개요·결재선·예산은 늘 projectOf 다. 다음 차년도가 없는 과제(마지막 차년도·공문 설정의 과제)면 올해 것이다.
   */
  const nextProjectOf = (w, kind = st.kind) => nextYearProject(st.book, projectOf(w, kind), today());
  const basisProjectOf = (w, kind = st.kind) => (w?.reasonYear === 'next' && nextProjectOf(w, kind)) || projectOf(w, kind);
  /**
   * 자문 카드의 과제는 카드마다 고정된다(2026-12-19 사용자 지정: "자문은 과제가 픽스되어야 하는데 이건 연결과제를 다른걸 선택하면 이게 변경이 되네") — 과제가 있는
   * 카드는 연결 과제 줄의 칩이 바꾸지 않고 카드의 ⋯(과제 칸)에서만 바꾼다. 칩으로 고르는 것은 과제가 없는 카드의 첫 과제뿐이다. ＋ 새 자문은 기억해 둔 과제로
   * 시작해 바로 고정이다(2026-12-19 fable·astra 협의 — 빈 카드만 풀어 두는 안과 갈려, 규칙이 하나이고 저장 자료에 표시를 남기지 않는 쪽). 다른 갈래는 늘 칩으로 바뀐다.
   */
  const projectFixed = (w) => st.kind === 'consult' && !!w?.project;
  /** 과제를 부르는 이름 — 별칭(없으면 과제명)에 받침에 맞는 '으로/로'(영문 별칭은 띄어 '로'). */
  const projectRo = (w) => {
    const word = projectOf(w)?.alias || w.project;
    return hasBatchim(word) == null ? `${word} 로` : josa(word, '로');
  };
  // 입력이 바뀔 때마다 paintLive가 교체한다. 원본 카드의 계산 결과는 합친 공문이나 다른 카드로 넘기지 않는다.
  const costsByDraft = new WeakMap();
  const costsOf = w => w && !w.merge ? costsByDraft.get(w.draft) : undefined;
  const outputDraft = w => pricedConsult(consultPeriodDraft(w), costsOf(w));
  /**
   * 사람의 직급(2026-12-23 사용자 지정: "사람 이름 넣으면 직급을 추천해주거나 자동을 넣어 줄 수 있을거 같은데. 공문에도 직급을 같이 넣어줘") — e-Class 인명(쪽지 받는 사람 찾기 —
   * 읽기만, 직급은 '수석'·'책임' 꼴)에서 그 이름과 꼭 같은 사람들의 직급을 모은다. 하나로 정해지면 알아 둔다(st.ranks — 저장소 RANKS_KEY). 동명이인이라 갈리면 후보만 돌려준다.
   * 조회가 실패하면(로그인 풀림·오프라인) 던진다 — 부른 쪽이 그대로 둔다.
   * @returns {Promise<string[]>} 직급 후보(알아 둔 사람이면 그것 하나)
   */
  async function rankCandidates(name) {
    const key = rankKey(name);
    if (!key) return [];
    if (st.ranks[key]) return [st.ranks[key]];
    const list = await suggest(key);
    const titles = [...new Set((list || []).filter((x) => rankKey(x.name) === key).map((x) => String(x.title || '').trim()).filter(Boolean))];
    if (titles.length === 1) {
      st.ranks = Object.fromEntries(Object.entries({ ...st.ranks, [key]: titles[0] }).slice(-RANKS_MAX));
      Promise.resolve(chrome.storage.local.set({ [RANKS_KEY]: st.ranks })).catch(() => {});
    }
    return titles;
  }
  /** 직급 표 — 구독 칸에 적어 둔 사용자의 직급 위에 e-Class 인명에서 알아 둔 것을 얹는다. 공문의 과제책임자에 붙는다(src/gongmun.js withRank). */
  const ranksNow = () => ({ ...Object.fromEntries(Object.entries(subBox.book().people || {}).map(([n, r]) => [rankKey(n), r])), ...st.ranks });
  /** 고른 과제의 책임자 직급을 모르면 한 번 찾아 둔다 — 찾으면 공문을 다시 그린다. 실패하면 1분 뒤에야 다시 묻는다(칸을 고칠 때마다 묻지 않게). */
  const rankAsked = new Map();
  function learnLeadRank(w) {
    const key = rankKey(projectOf(w)?.lead);
    if (!key || st.compareTab || ranksNow()[key] || Date.now() - (rankAsked.get(key) || 0) < 60_000) return;
    rankAsked.set(key, Date.now());
    rankCandidates(key).then((titles) => {
      // 찾았거나 판가름이 났으면(없음·동명이인) 이 패널에서는 다시 묻지 않는다.
      rankAsked.set(key, Infinity);
      if (titles.length === 1 && cur()) paintLive();
    }).catch(() => {});
  }
  const ctxOf = (w) => ({ me: me(), preset: st.preset, project: projectOf(w), today: today(), ranks: ranksNow(),
    ...(st.kind === 'consult' && { consultCosts: costsOf(w) }) });
  const docCtxOf = (w) => ({ ...ctxOf(w), consult: w.consult?.edited ? w.consult : null, origin: originOf(w),
    terms: w.merge?.terms || consultTerms(w, undefined, undefined, costsOf(w)) });
  /** 결재선의 맥락 — 갈래·초안(금액·출장 구분)·이 공문에서 고른 전결권자까지(위임전결). */
  const lineCtx = (w) => ({ ...ctxOf(w), kind: st.kind, draft: w ? outputDraft(w) : {}, rank: w?.rank || '' });
  /** 자문을 마친 뒤의 공문을 쓰는가(공문작성 탭의 자문 후 — 카드마다, 2026-12-17). */
  const isAfter = (w = cur()) => st.kind === 'consult' && w?.stage === 'after';
  /** 양식의 열쇠 — 자문 후는 자문 전과 틀을 따로 둔다(src/gongmun.js templateKey). */
  const tplKey = () => templateKey(st.kind, isAfter() ? 'after' : '');
  let tplShown = '';
  const tplOf = () => templateOf(tplKey(), st.templates);
  /**
   * 자문 후 공문에 개인 서류(이력서·동의서·신분증·통장 사본)도 붙이는가 — 이 카드에 자문 전 공문이 기록돼 있지 않으면(2026-12-19 사용자 지정: "자문전 공문이 없으면으면
   * 수신받은 자문의견 및 개인정보를 공문에 함께 첨부해야 해."). 위원 추가 카드도 그 카드 자신의 기록으로 본다(원 카드가 자문 전 공문을 했어도).
   */
  const needsPersonal = (w = docWork()) => isAfter(w) && !!personalPolicy(w);
  /** 공문에 쓰는 초안 — 자문 후면 첨부가 메일로 받은 자문의견서 한 파일(자문 전 공문이 없으면 개인 서류 한 파일도)이다. 카드의 첨부 목록(보고서·의견서 양식)은 자문 전의 것이라 그대로 둔다. */
  const docDraft = (w) => {
    const draft = outputDraft(w);
    return isAfter(w) ? { ...draft, attach: afterAttach('consult', { personal: needsPersonal(w) }) } : draft;
  };
  /**
   * 작성 결과(공문 창·완료)를 두는 열쇠 — 카드마다, 자문 전·후마다. 자문 밖의 갈래는 갈래마다·초안 카드마다다 — 전에는 모두 '' 한 칸이라 구매를 쓴 뒤 교육으로 가도
   * 구매의 `작성 완료`·`공문 보기` 가 남았다(2026-12-24 사용자 지정: "교육으로 갔으면 … 아직 내용은 구매에 머물러 있는거 같음").
   */
  const docKey = () => (st.kind === 'consult' ? cardId() + (isAfter() ? ':after' : '') + (docWork()?.merge?.key || '') : draftKey(cur(), st.kind));
  // 행위 디스패처(actions/dispatch.js) — sidepanel 이 만들어 근태·공문 패널이 같이 쓰는 것을 받고, 없으면(단독 테스트) 여기서 만든다.
  // 공문 실행기(gongmun.write — actions/runners/gongmun.js)는 여기서 등록한다. 활동 로그는 디스패처가 run 마다 한 줄 남긴다.
  const actions = given || createDispatcher({ log: (e) => logEvent(e.kind, e.ok, e.text, e.data) });
  /**
   * 관문이 막은 빈 곳으로 가는 단추의 표(src/jump.js) — 공문의 칸(제목·본문·전결권자·문서설정)은 공문 보기에, 초안 칸(draft.…)과 과제·첨부는
   * 작성 내용(펼쳐 두지 않는 칸은 읽은 내용)에 있다. 내 이름은 설정 → 일반, 공문 설정(부서·부서장·소장·본부장·문서번호 부서)은 아래 공문 설정 칸이다.
   */
  const JUMPS = {
    input: {
      title: () => { selectView('doc'); flashFocus(el.title); },
      body: () => { selectView('doc'); flashFocus(el.body); },
      rank: () => { selectView('doc'); flashFocus(el.rank); },
      setting: () => { selectView('doc'); flashFocus(el.setBox); },
      attach: () => { selectView('draft'); flashFocus(el.intake); },
    },
    preset: {
      me: openSetting ? { label: '내 이름', go: () => openSetting('general', 'myName') } : null,
      setup: { label: '공문 설정', go: () => flashFocus(el.dept) },
      project: { label: '과제', go: () => { selectView('draft'); flashFocus(el.projects); } },
    },
    field: (root, key) => {
      if (root !== 'draft') return null;
      const sub = String(key).split('.')[1];
      const node = sub ? el.root.querySelector(`[data-key="${sub}"]`) : null;
      // 펼쳐 두지 않는 칸(구매처 …)은 읽은 내용 탭에 있다 — 그 칸이 있는 탭을 연다. 단추에는 그 칸의 이름을 적는다.
      const label = (FIELDS[st.kind] || []).find((f) => f.key === sub)?.label;
      return node ? { label, go: () => { selectView(el.readView.contains(node) ? 'read' : 'draft'); flashFocus(node); } } : null;
    },
  };
  registerGongmun(actions);
  /**
   * 사전설정이 읽는 저장소 — 공문 설정(gongmunPreset)은 다른 창의 변경과 이 창에서 저장 중인 입력을 합쳐 결재선에 보인다.
   * 고치자마자 공문 작성을 눌러도 화면에 보이는 설정으로 기록을 짓게 저장소 값 위에 얹는다. 나머지 키는 저장소 그대로.
   */
  const storageOf = async (keys) => {
    const got = (await chrome.storage.local.get(keys)) || {};
    return keys.includes(PRESET_KEY) ? { ...got, [PRESET_KEY]: st.preset } : got;
  };
  /** 행위의 사전설정 — 내 이름·오늘·저장소(공문 설정)·패널의 ctx(고른 과제)를 명세의 from 대로 채운다(actions/preset.js). 값이 없어도 키는 있다. */
  const presetFor = (id, ctx = {}) => resolvePreset(actions.entry(id).preset, { storage: storageOf, me: me(), today: today(), recipe: RECIPE, ctx });
  /**
   * 작성 카드의 메일 탭 안(gmmailbox.js — 메일 틀이 있는 갈래에서만, 2026-12-14 사용자 지정: "여기서 자문 요청 메일을 보낼 수 있도록 해줘"). 틀은 지금 갈래의 초안(없으면 빈 초안)과
   * 고른 과제(초안이 없으면 과제 줄에서 고른 것 — defaultProject)로 채운다. 갈래·초안·과제가 바뀔 때마다 paintProjects·paintLive 가 update() 를 부른다. 탭은 paintView(withMail).
   */
  const mailBox = createMailBox({
    actions, registerConsultMail, preset: (id) => presetFor(id),
    async checkConsultCard(id) {
      // 발송 대기 중에는 전체 동기화를 미루더라도 다른 창과 워커가 확인한 삭제·파일 교체는 따른다.
      const saved = await chrome.storage.local.get([DELETED_CARDS, CLOUD_CHECKPOINT, DRAFT_KEY]);
      const latest = savedConsults(saved[DRAFT_KEY] || {}).find(w => w.card.id === id);
      if (deletedCards.has(id) || saved[DELETED_CARDS]?.includes(id) || saved[CLOUD_CHECKPOINT]?.deletedCards?.includes(id)) {
        throw new Error('삭제된 자문이라 메일을 보내지 않았습니다.');
      }
      if (!latest || latest.fileRevision !== cur()?.fileRevision) {
        throw new Error('저장된 자문과 현재 카드가 다릅니다. 자문을 다시 열어 첨부를 확인해 주세요.');
      }
    },
    // 경량본은 카드의 파일 보관함에만 둔다. 원본 dataUrl은 공문·자문 파일 탭에서 계속 쓴다.
    saveMailPdfs: st.compareTab ? null : (changes) => {
      const w = cur();
      w.files = w.files.map((file) => {
        if (!file.consult || !changes.has(file.name)) return file;
        const { mailPdfs, ...original } = file;
        const copies = changes.get(file.name);
        return copies?.length ? { ...original, mailPdfs: copies } : original;
      });
      saveWork();
    },
    // extras 는 자문 파일 탭(·자문위원 탭)에 올린 파일 가운데 '메일 첨부' 가 켜진 것 — 고정 첨부와 함께 붙는다(2026-12-14 "보고서에 메일 붙여야지.").
    current: () => {
      const w = cur();
      const ctx = ctxOf(w || { project: defaultProject(null) });
      if (w?.consult?.edited) {
        ctx.works = w.consult.works;
        ctx.consult = w.consult;
        ctx.consultSources = w.files;
      }
      return { kind: st.kind, cardId: cardId(), draft: w?.draft || {}, ctx, extras: mailFilesOf(w),
        attachmentIssue: st.kind !== 'consult' ? '' : !w?.files && (w?.hasFiles || w?.consult?.files?.length)
          ? '자문 파일과 의견서를 불러오지 못했습니다. 동기화 후 첨부를 확인해 주세요.' : consultBox.attachmentIssue() };
    },
  });

  /**
   * 작성 카드의 자문위원 탭·자문 파일 탭 안(gmconsultbox.js — 자문 건 표를 읽는 갈래에서만, 2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이
   * 있어야 할거 같아 … 어떤 파일에 대한 자문인지.. 병합해서 한건으로 할건지 비용은 얼마로 할건지.. 넣고 자문위원도 복사해서 붙여 넣거나 파일을 추출하면 정보를 추출해서 넣고
   * 어떤 자문을 할건지 선택할 수 있게"). 원본은 작업 한 벌의 consult(src/consult.js)이고, 두 탭이 고칠 때마다 자문 건 표(초안의 cases)를 다시 써 넣고 onConsultChanged 를 부른다.
   * 자문위원 정보 뽑기(read)는 문서 읽기와 같은 작업(gongmun.<갈래>)을 넣은 것만으로 돌려 그 답의 cases 를 받는다. 탭은 paintView(withConsult).
   */
  const consultBox = createConsultBox({
    current: () => ({ kind: st.kind, cardId: cardId(), work: cur() }),
    tab: () => (st.view.workspaceOpen && !st.compareTab ? st.view.tab : ''),
    changed: onConsultChanged,
    started: () => mailBox.update(),   // 문항을 만드는 동안 메일 탭도 까닭을 말하고 잠긴다(끝나면 changed 가 다시 그린다)
    askOpinion: (input, files) => {
      const { apiKey, cli } = ai();
      return askClaude('consultOpinion', input, { files, apiKey, useNative: cli });
    },
    askLocation: (input, files) => {
      const { apiKey, cli } = ai();
      return askClaude('consultLocation', input, { files, apiKey, useNative: cli });
    },
    askAnswer: (input, files) => {
      const { apiKey, cli } = ai();
      return askClaude('consultAnswer', input, { files, apiKey, useNative: cli });
    },
    // 자문 파일을 Part 로 나누고 표지 글 쓰기(2026-12-22 사용자 지정: "… claude cli 이용해서 opus 이용해서 표지까지") — 로컬 CLI 가 먼저(native/host.mjs MODEL, Opus), 없으면 API 키(같은 모델).
    askSplit: (input) => {
      const { apiKey, cli } = ai();
      return askClaude('consultSplit', input, { apiKey, useNative: cli });
    },
    read: async (src) => {
      const { apiKey, cli } = ai();
      return (await gongmunSmart(src, { kind: st.kind, today: today() }, { apiKey, useNative: cli })).record.cases || [];
    },
    today,
  });

  const mergePicker = createMergePicker({
    $, escapeHtml,
    readFiles: async id => (await filesBackend.get(id))?.files || [],
    changed() {
      if (st.kind !== 'consult' || st.writing) return;
      paintLive();
      paintTplPreview();
    },
  });
  const cards = createConsultCards({
    $, escapeHtml, project: w => projectOf(w, 'consult'), projects: () => choices(),
    select: id => chooseConsult(id), add: label => addExpertsCard(label), remove: id => chooseConsult(id, true),
    docState: no => histDoc(no),
    change: patch => {
      if (!cardId()) return;
      const w = cur();
      const { docs, project, forget = [], ...rest } = patch;
      Object.assign(w.card, rest);
      for (const [key, stage] of forget) {
        const rec = w.partialDocs?.[key];
        if (!rec) continue;
        delete rec[stage];
        if (!rec.before && !rec.after) delete w.partialDocs[key];
      }
      if (w.partialDocs && !Object.keys(w.partialDocs).length) delete w.partialDocs;
      // 과제 — 카드의 과제를 바꾸는 단 하나의 길(과제 칩은 정해진 카드를 바꾸지 않는다, projectFixed). 과제 칩을 눌렀을 때처럼 따라 정해지는 것이 다시 정해진다.
      if (typeof project === 'string' && project !== (w.project || '')) setProject(w, project);
      // 공문 — 사람이 카드에서 고른 것(이미 나간 자문). 바뀌면 둘 중 하나 안내·자문 후의 첨부 줄·위원 추가 카드의 원 카드 사본이 따라간다.
      if ('docs' in patch && JSON.stringify(docs || null) !== JSON.stringify(w.card.docs || null)) {
        if (docs) w.card.docs = docs;
        else delete w.card.docs;
        shareDocs(w.card);
      }
      paintLive();
      paintWrite();
      paintCards();
      saveWork();
    },
  });

  /** 읽어 둔 공문 이력에서 문서번호가 같은 줄 — { state(src/gmlist.js stateOf), date }. 새로 읽지 않는다(이력을 펴거나 새로고침하면 따라간다). */
  function histDoc(no) {
    const key = String(no || '').trim().toUpperCase();
    const row = key ? (st.hist.rows || []).find((r) => r.id.toUpperCase() === key) : null;
    return row ? { state: stateOf(row), date: row.date } : null;
  }

  /** 카드의 공문 기록이 바뀌면 그 카드에서 만든 위원 추가 카드의 원 카드 사본(card.from.docs)도 맞춘다 — 원 카드를 지운 뒤에도 원 공문을 밝히게. */
  function shareDocs(card) {
    for (const x of consultWorks()) {
      if (x.card?.from?.id !== card.id) continue;
      if (card.docs) x.card.from.docs = structuredClone(card.docs);
      else delete x.card.from.docs;
    }
  }

  /**
   * 위원 추가 카드의 원 자문 — 공문 본문의 {위원추가?}(src/gongmun.js consultOrigin). 원 카드가 아직 있으면 그 카드의 지금 이름·공문 기록이 먼저, 지웠으면 새 카드에 적어 둔 것.
   * 원 공문은 자문 전이 먼저(둘 다 했으면). 문서번호를 모르면 doc 없이(주제·문건만). 위원 추가 카드가 아니면 null.
   */
  function originOf(w) {
    const from = w?.card?.from;
    if (!from) return null;
    const live = consultWorks().find((x) => x !== w && x.card.id === from.id);
    const docs = live ? live.card.docs : from.docs;
    const stage = docs?.before ? 'before' : docs?.after ? 'after' : '';
    const rec = stage ? docs[stage] : null;
    return {
      name: live?.card.name || from.name, subject: from.subject, works: from.works,
      doc: rec?.docNo ? { stage, docNo: rec.docNo, date: rec.at || histDoc(rec.docNo)?.date || '' } : null,
    };
  }

  function paintCards() {
    cards.paint(st.kind === 'consult' ? consultWorks() : null, !!st.compareTab);
  }

  /**
   * 자문위원·자문 파일 탭이 모형을 고쳤다 — 자문 건 표(cases)는 사람이 고친 칸이 되고(문서를 다시 읽어도 둔다 — mergeDraft), 파일을 넣고 뺐거나 '공문 첨부' 를 바꿨으면
   * 첨부 목록을 다시 짓는다. 표에서 세는 칸(자문위원·소속직위·전체 예산)·자문 내역 탭의 표·공문·메일은 paintLive 가 따라가게 한다.
   */
  function onConsultChanged({ files = false, method = false } = {}, costs) {
    const w = cur();
    if (!w) return;
    w.touched = [...new Set([...(w.touched || []), 'cases'])];
    if (method) {
      if (!w.touched.includes('method')) w.touched.push('method');
      syncField('method');
    }
    // '자문 대상 아님'도 첨부에 반영한다. 비교작성 탭 등 원본이 없는 창에서는 저장된 첨부 목록을 유지한다.
    if (files || w.files?.length) {
      w.draft.attach = attachOf(st.kind, w.files || [], w.parts, w.cut, w.consult);
      paintSource();
      paintIntake();
    }
    saveWork();
    paintLive(costs);
  }

  function setStatus(msg, kind = '') {
    el.status.className = `status ${kind}`;
    el.status.textContent = msg;
  }

  /* ---------------------------------------------------------- 저장 */

  const timers = {};
  const later = (key, fn) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, SAVE_WAIT_MS); };

  /**
   * 쓰고 있는 초안을 남긴다 — 패널을 닫았다 열어도 이어 쓴다. 읽은 파일(그림)과 오린 견적서는 크니 여기 말고 IndexedDB 에 남긴다(keepFiles).
   * 사이드패널과 비교작성 탭이 같은 것을 보며 쓰니 이 창의 표(by)를 적어 둔다 — 저장소 변화가 돌아오면 내 것은 건너뛴다(onStorageChanged).
   */
  let revision = 0;
  const withoutFiles = ({ files, cut, ...w }) => w.card && files ? { ...w, hasFiles: !!files.length } : w;
  function saveWork() {
    st.dirty = true;
    revision++;
    later('work', flushWork);
  }

  // 카드 전환·비교작성·패널 닫기 때는 입력 대기 시간을 넘기지 않고 바로 남긴다.
  function flushWork(removal) {
    if (!st.dirty) return;
    clearTimeout(timers.work);
    const rev = revision;
    // 파일만 교체해도 바뀐 판 번호를 이번 초안에 함께 남긴다.
    keepFiles();
    const out = { lastProject: st.lastProject, by: INSTANCE };
    for (const k of KIND_ORDER) if (k !== 'consult' && st.work[k]) out[k] = withoutFiles(st.work[k]);
    // 카드로 둔 다른 초안들 — 갈래마다(초안 카드).
    const parked = Object.fromEntries(KIND_ORDER.filter((k) => k !== 'consult' && parkedOf(k).length).map((k) => [k, parkedOf(k).map(withoutFiles)]));
    if (Object.keys(parked).length) out.parked = parked;
    const [first, ...others] = consultWorks().filter(w => !deletedCards.has(w.card.id) && w.card.id !== removal?.id);
    if (first) out.consult = withoutFiles(first);
    if (others.length) out.consultOthers = others.map(withoutFiles);
    const changes = { [DRAFT_KEY]: out };
    // 마지막 카드도 별도 삭제 기록을 남긴다. 이 쓰기가 실패하면 원본과 첨부는 그대로 둔다.
    if (removal) {
      changes[DELETED_CARDS] = [...new Set([...deletedCards, removal.id])];
      changes[MAIL_KEY] = removal.mail;
    }
    return Promise.resolve(chrome.storage.local.set(changes)).then(() => {
      if (rev === revision) st.dirty = false;
      return true;
    }, err => {
      setStatus(`초안을 저장하지 못했습니다. 패널을 닫지 말고 저장 공간을 확인해 주세요. ${err.message}`, 'error');
      return false;
    });
  }

  /**
   * 읽은 파일·오린 견적서는 IndexedDB(확장의 출처 — 패널을 닫아도 남는다)에 갈래마다 한 벌 남긴다. 전에는 크다고 남기지 않아, 패널을 다시 열면
   * (적용 등) 초안과 첨부 목록은 남고 파일만 사라져 공문 작성이 첨부 없이 나갔다(2026-10-27 사용자 지정: "공문에 첨부파일이 들어가야 하는데
   * 안들어 가짐..문서 읽을 때 같이 추출했어야지"). 바뀐 갈래만 쓰고, 비교작성 탭은 읽기만 한다(loadFiles). 못 써도 초안 저장은 된 것이다.
   */
  const fileWrites = new Map();
  function writeFiles(key, value) {
    const task = (fileWrites.get(key) || Promise.resolve()).then(() =>
      value ? filesBackend.set(key, value) : filesBackend.delete(key)
    ).catch(err => {
      delete st.filed[key];
      setStatus(`첨부 파일을 저장하지 못했습니다. ${err.message}`, 'error');
    }).finally(() => {
      if (fileWrites.get(key) === task) fileWrites.delete(key);
    });
    fileWrites.set(key, task);
    return task;
  }

  function keepFiles() {
    if (st.compareTab) return;
    // 초안마다 제 자리(draftKey)에 — 갈래 이름 자리를 쓰는 초안이 없으면 그 자리를 비운다(비우기·삭제). fid 자리는 지울 때 바로 비운다(dropDraftFiles).
    const entries = [];
    for (const k of KIND_ORDER) {
      if (k === 'consult') continue;
      const list = draftsOf(k);
      if (!list.some((w) => !w.fid)) entries.push([k, undefined]);
      for (const w of list) entries.push([draftKey(w, k), w]);
    }
    for (const w of consultWorks()) if (w.files) entries.push([w.card.id, w]);
    for (const [key, w] of entries) {
      const files = w?.files || [];
      const cut = w?.cut || null;
      const was = st.filed[key];
      if (was ? was.files === files && was.cut === cut && was.on === cut?.on : !files.length && !cut) continue;
      // 이름·크기가 같은 파일과 메일용 PDF의 변경도 개인 동기화가 알아야 한다.
      if (w?.card && was?.files !== files) w.fileRevision = 'v2:' + crypto.randomUUID();
      st.filed[key] = { files, cut, on: cut?.on };
      writeFiles(key, files.length || cut ? { kind: key, files, cut, ...(w?.fileRevision && { fileRevision: w.fileRevision }) } : null);
    }
    // 저장이 끝난 다른 카드의 큰 ZIP은 메모리에 계속 쌓아 두지 않는다.
    for (const w of st.consultOthers) {
      const key = w.card.id;
      if (!w.files?.length) continue;
      const release = () => {
        if (w !== st.work.consult && st.filed[key]?.files === w.files && !fileWrites.has(key)) {
          w.hasFiles = true;
          w.files = undefined;
          delete st.filed[key];
        }
      };
      if (fileWrites.has(key)) fileWrites.get(key).then(release);
      else release();
    }
  }

  let fileReads = 0;
  /** 다른 자문의 대용량 파일은 그 카드를 열 때만 읽는다. 예전 자문은 'consult' 키를 그대로 쓴다. */
  async function loadFiles(kind, w) {
    if (!w || w.files?.length || (w.card && w.files)) return;
    const key = w.card?.id || draftKey(w, kind);
    fileReads++;
    const x = await filesBackend.get(key).catch(() => null).finally(() => { fileReads--; });
    if (w.card && (deletedCards.has(key) || !consultFilesMatch(w, x))) return;
    if (!x && w.card && !w.hasFiles && !w.files) w.files = [];
    if (!Array.isArray(x?.files) || w.files?.length) return;
    w.files = x.files;
    if (kind === 'consult') w.draft.attach = attachOf(kind, w.files, w.parts, null, w.consult);
    if (!st.compareTab) w.cut = x.cut || null;
    st.filed[key] = { files: w.files, cut: w.cut, on: w.cut?.on };
  }
  // 과제 수정은 공문 설정을 쓰지 않는다. 다른 창에서 정한 부서장을 이 창의 이전 값으로 덮지 않게 한다.
  const saveProjects = () => later('projects', () => chrome.storage.local.set({
    [PROJECTS_KEY]: normalizeProjects(st.rows), [RND_EXTRA_KEY]: normalizeRndExtra(st.extra),
  }));

  // 부서장 등은 입력 즉시 저장한다. 같은 프로필의 창들이 서로 다른 칸을 고치면 최신 설정에 이 창의 수정만 얹는다.
  const presetEdits = {};
  let presetSaving = null, presetError = '';
  function savePreset() {
    if (!Object.keys(presetEdits).length) return;
    return presetSaving ??= persistPreset();
  }
  async function persistPreset() {
    const write = async () => {
      const saved = await chrome.storage.local.get([PRESET_KEY]);
      const edits = { ...presetEdits };
      const next = normalizePreset({ ...saved?.[PRESET_KEY], ...edits });
      applyPreset(next);
      await chrome.storage.local.set({ [PRESET_KEY]: next });
      // 저장 응답을 기다리는 동안 이어서 입력한 글자는 다음 저장 몫이다. 빈 문자열도 명시적인 삭제다.
      for (const [key, value] of Object.entries(edits)) if (presetEdits[key] === value) delete presetEdits[key];
    };
    try {
      const locks = globalThis.navigator?.locks;
      while (Object.keys(presetEdits).length) {
        await (locks?.request ? locks.request(PRESET_KEY, write) : write());
      }
      presetError = '';
      return true;
    } catch (err) {
      presetError = '저장 실패 · ';
      setStatus(`공문 설정을 저장하지 못했습니다. 저장 공간을 확인해 주세요. ${err.message}`, 'error');
      return false;
    } finally {
      presetSaving = null;
      paintPresetState();
    }
  }
  const saveTemplates = () => later('tpl', () => chrome.storage.local.set({ [TEMPLATES_KEY]: st.templates }));
  /** 비교작성 탭은 늘 두 칸이라 화면 상태를 남기지 않는다 — 사이드패널의 탭·접힘을 건드리지 않게. */
  const saveView = () => { if (!st.compareTab) later('view', () => chrome.storage.local.set({ [VIEW_KEY]: { ...st.view } })); };
  /** 읽은 공문 이력을 남긴다 — 사이드패널과 비교작성 탭이 같이 보니 이 창의 표(by)를 적는다(onStorageChanged 가 내 것은 건너뛴다). */
  const histKept = () => ({ at: st.hist.at, from: st.hist.from, to: st.hist.to, span: st.hist.span, rows: st.hist.rows, reports: st.hist.reports, notes: st.hist.notes });
  const saveHist = () => later('hist', () => Promise.resolve(chrome.storage.local.set({ [HIST_KEY]: { ...histKept(), by: INSTANCE } })).catch(() => {}));

  /** 저장소의 초안 한 벌을 이 창의 것으로 — 읽은 파일·오린 견적서는 저장소에 없으니 keep(이 창이 들고 있던 것)에서 잇는다. */
  function restoreWork(k, w, keep = null) {
    const out = { ...w, notes: Array.isArray(w.notes) ? w.notes : [], source: w.source || {}, files: keep?.files || [], cut: keep?.cut || null };
    // 교육 구분 칸이 생기기 전에 쓰던 초안 — 교육장소로 정해 칸에 보인다.
    if (k === 'edu' && !w.draft.mode) out.draft = { ...w.draft, mode: eduModeOf(w.draft) };
    // 예전 초안에는 가상 의뢰서와 원본 ZIP 이름이 들어 있다. 원본을 읽기 전에도 저장된 선택만으로 부수를 복구한다.
    if (k === 'consult') {
      // undefined는 아직 보관함을 읽지 않은 카드, 빈 배열은 파일이 없는 카드다.
      out.files = keep?.files ?? (w.hasFiles === false ? [] : undefined);
      const selected = new Set((w.draft.attach || []).flatMap((a) => a.files || []));
      const sources = new Map();
      for (const f of w.consult?.files || []) {
        if (selected.has(f.src)) sources.set(f.src, { name: f.src, consult: f.tab, original: true });
      }
      out.draft = { ...w.draft, attach: attachOf(k, [...sources.values()], null, null, w.consult) };
    }
    return out;
  }

  /** 저장소의 초안 한 벌에서 그 갈래의 카드로 둔 초안들 — 꼴이 맞고 열쇠가 겹치지 않는 것만(고른 초안 active 와도). */
  function savedParked(kept, k, active) {
    const list = Array.isArray(kept?.parked?.[k]) ? kept.parked[k] : [];
    const seen = new Set(active?.draft && typeof active.draft === 'object' ? [draftKey(active, k)] : []);
    return list.filter((w) => {
      if (!w?.draft || typeof w.draft !== 'object') return false;
      const key = draftKey(w, k);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, DRAFT_MAX);
  }

  /** 지운 초안의 읽은 파일·오린 견적서를 보관함에서 지운다 — 앞선 쓰기 뒤에 서고, 못 지워도 말하지 않는다(남은 것은 그 자리의 다음 쓰기가 덮는다). */
  function dropDraftFiles(key) {
    delete st.filed[key];
    const task = (fileWrites.get(key) || Promise.resolve()).then(() => filesBackend.delete(key)).catch(() => {}).finally(() => {
      if (fileWrites.get(key) === task) fileWrites.delete(key);
    });
    fileWrites.set(key, task);
  }

  function setConsults([active, ...others]) {
    if (active) st.work.consult = active;
    else delete st.work.consult;
    st.consultOthers = others;
  }

  // 비교작성에서 고치던 A를 저장하기 전에 패널에서 B를 열어도, 미저장 입력은 A에만 붙인다.
  function restoreConsults(kept) {
    const current = st.work.consult;
    const previous = new Map(consultWorks().map(w => [w.card.id, w]));
    const personal = kept.by === 'personalSync';
    // 다른 프로필의 파일은 이미 IndexedDB에 들어왔다. 같은 카드·같은 파일명이어도 바이트가 달라질 수 있다.
    if (personal) for (const id of previous.keys()) delete st.filed[id];
    const incoming = savedConsults(kept).filter(w => !deletedCards.has(w.card.id));
    restoreCardRounds(incoming);
    setConsults(incoming.map(w => {
      const keep = previous.get(w.card.id);
      if (keep && keep === current && st.dirty && st.kind === 'consult') {
        if (st.compareTab) keep.card = w.card;
        return keep;
      }
      const changedFiles = keep && w.fileRevision !== keep.fileRevision;
      if (changedFiles) delete st.filed[w.card.id];
      return restoreWork('consult', w, personal || changedFiles ? null : keep);
    }));
  }

  /**
   * 다른 창이 쓴 초안을 따라간다 — 사이드패널과 비교작성 탭은 같은 초안(DRAFT_KEY)을 보며 쓴다(2026-10-09 사용자 지정: "비교작성은 사이드패널이
   * 아니라 크롬 탭에"). 내가 쓴 것(by)은 건너뛰고, 이 창이 고치는 중인 갈래(dirty — 아직 저장 전)는 두어 곧 나갈 내 저장이 이긴다. 쓰고 있는 칸이
   * 있으면 칸을 다시 그리지 않고 값만 맞춘다(syncField). 오린 견적서는 사이드패널이 세션 저장소(CUT_KEY)로 건네고, 바뀌면 그것도 따라간다.
   */
  function onStorageChanged(changes, area) {
    if (area === 'session') {
      if (changes[CUT_KEY]) applyCut(changes[CUT_KEY].newValue);
      return;
    }
    if (area === 'local' && changes[PRESET_KEY] && st.loaded) applyPreset(changes[PRESET_KEY].newValue);
    // 공문 이력 — 다른 창이 읽어 둔 것을 따라간다. 내가 쓴 것(by)은 건너뛴다.
    if (area === 'local' && changes[HIST_KEY] && st.loaded && changes[HIST_KEY].newValue?.by !== INSTANCE) {
      Object.assign(st.hist, normalizeHist(changes[HIST_KEY].newValue));
      paintHist();
      paintFeeSum();
    }
    if (area !== 'local') return;
    if (changes[MAILTRACK_KEY]) mailBox.applyTracking(changes[MAILTRACK_KEY].newValue);
    const syncedMail = changes[DRAFT_KEY]?.newValue?.by === 'personalSync' || changes.personalSyncState || changes.personalCloudState;
    if (changes[MAIL_TEMPLATES_KEY] || syncedMail && changes[MAIL_KEY]) {
      mailBox.applySynced(syncedMail && changes[MAIL_KEY] ? changes[MAIL_KEY].newValue ?? {} : undefined,
        changes[MAIL_TEMPLATES_KEY] ? changes[MAIL_TEMPLATES_KEY].newValue ?? {} : undefined);
    }
    if (changes[DELETED_CARDS]) rememberDeleted(changes[DELETED_CARDS].newValue);
    if (changes[CLOUD_CHECKPOINT]) rememberDeleted(changes[CLOUD_CHECKPOINT].newValue?.deletedCards);
    if (!changes[DRAFT_KEY]) return;
    const kept = changes[DRAFT_KEY].newValue;
    if (!kept || typeof kept !== 'object' || kept.by === INSTANCE) return;
    const personal = kept.by === 'personalSync';
    if (!st.loaded) return;
    const before = cardId();
    let repaint = false;
    for (const k of KIND_ORDER) {
      if (k === 'consult') {
        if (!st.compareTab && (st.dirty && st.kind === k || consultBusy()) && !changes[DELETED_CARDS]) continue;
        restoreConsults(kept);
        const w = st.work.consult;
        if (w && !w.files && (personal || !st.compareTab)) {
          loadFiles('consult', w).then(() => {
            if (cur() === w && w.files) { paintDraft(); paintIntake(); }
          });
        }
        repaint ||= k === st.kind;
        continue;
      }
      if (personal || (st.dirty && k === st.kind)) continue;
      const w = kept[k];
      // 초안 카드 — 이 창이 들고 있던 것(읽은 파일·오린 견적서)은 같은 열쇠의 초안에 잇는다. 다른 창이 고른 카드를 바꿨으면 여기서도 그 카드가 고른 것이 된다.
      const mine = new Map(draftsOf(k).map((x) => [draftKey(x, k), x]));
      const wasKey = st.work[k] ? draftKey(st.work[k], k) : '';
      const wasParked = parkedOf(k).map((x) => draftKey(x, k)).join('|');
      const others = savedParked(kept, k, w).map((x) => restoreWork(k, x, mine.get(draftKey(x, k))));
      if (others.length) st.parked[k] = others;
      else delete st.parked[k];
      if (!w?.draft || typeof w.draft !== 'object') {
        if (st.work[k]) {
          delete st.work[k];
          delete st.blocked[k];
        }
      } else {
        st.work[k] = restoreWork(k, w, mine.get(draftKey(w, k)));
        // 이 창이 아직 읽은 파일을 들지 않은 카드가 고른 것이 됐으면 보관함에서 읽는다(사이드패널).
        const now = st.work[k];
        if (draftKey(now, k) !== wasKey) {
          delete st.blocked[k];
          loadFiles(k, now).then(() => {
            if (st.work[k] !== now) return;
            if (SUB_KINDS.has(k) && now.draft.subs?.length) syncSubShots(now);
            if (k === st.kind && now.files?.length) { paintDraft(); paintIntake(); }
          });
        }
      }
      // 다른 창이 지운 초안의 읽은 파일은 여기서 지운다(파일은 사이드패널이 든다).
      const left = new Set(draftsOf(k).map((x) => draftKey(x, k)));
      if (!st.compareTab) for (const key of mine.keys()) if (!left.has(key)) dropDraftFiles(key);
      const changed = !!st.work[k] || !!wasKey || wasParked !== others.map((x) => draftKey(x, k)).join('|');
      repaint = repaint || (changed && k === st.kind);
      if (changed && k !== st.kind) paintKindDrafts();
    }
    if (!personal && typeof kept.lastProject === 'string') st.lastProject = kept.lastProject;
    if (!repaint) return;
    if (before !== cardId()) resetCardView();
    const active = document.activeElement;
    const typing = !!active && el.workspace.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName);
    if (typing && cur()) for (const f of FIELDS[st.kind] || []) syncField(f.key);
    else renderFields();
    paintDraft();
    paintIntake();
  }

  /**
   * 오린 견적서를 비교작성 탭에 건넨다 — 저장소에 두지 않는 것이라 세션 저장소(CUT_KEY — 창을 다 닫으면 사라짐)로. 사이드패널만 건네고,
   * 갈래마다 같은 것이면 다시 쓰지 않는다(그림이 커서). force 는 비교작성 탭을 열 때 — 그 탭이 받을 것을 먼저 둔다.
   */
  function stashCut(force = false) {
    const session = chrome.storage.session;
    if (!session?.set || st.compareTab) return Promise.resolve();
    const out = {};
    let changed = force;
    // of 는 그 오린 견적서가 어느 초안 카드의 것인지 — 비교작성 탭이 다른 카드를 보고 있으면 붙이지 않는다(applyCut).
    const of = {};
    for (const k of KIND_ORDER) {
      const c = st.work[k]?.cut || null;
      if (c) { out[k] = c; of[k] = draftKey(st.work[k], k); }
      if (st.stashed[k] !== c) changed = true;
      st.stashed[k] = c;
    }
    out.of = of;
    if (!changed) return Promise.resolve();
    return Promise.resolve(session.set({ [CUT_KEY]: out })).catch(() => {});
  }

  /** 비교작성 탭 — 사이드패널이 건넨 오린 견적서를 초안에 붙인다(세션 저장소를 읽거나 그 변화를 받아서). */
  function applyCut(all) {
    if (!st.compareTab) return;
    for (const k of KIND_ORDER) if (st.work[k]) st.work[k].cut = (all?.of?.[k] ?? k) === draftKey(st.work[k], k) ? all?.[k] || null : null;
    paintCut();
  }

  async function pullCut() {
    const session = chrome.storage.session;
    if (!session?.get || !st.compareTab) return;
    const got = await Promise.resolve(session.get([CUT_KEY])).catch(() => null);
    applyCut(got?.[CUT_KEY]);
  }

  /**
   * 비교작성 — 사이드패널은 좁으니 확장 페이지(sidepanel.html?compare=갈래)를 크롬 탭으로 열어 고른 탭(작성 내용·공문)을 왼쪽에, 읽은 내용을
   * 오른쪽에 나란히 두고 쓴다(2026-10-09 사용자 지정: "비교작성 버튼을 추가 해서 … 비교하면서 작성", "사이드패널이 아니라 크롬 탭에"). 이미 열려
   * 있으면 그 탭을 앞에 둔다(갈래가 다르면 바꾼다). 두 창은 같은 초안(저장소)을 보며 쓴다 — 한쪽에서 고치면 다른 쪽이 따라간다(onStorageChanged).
   */
  async function openCompare() {
    if (!cur() || st.compareTab) return;
    const kind = st.kind;
    if (await savePreset() === false || await flushWork() === false) return;
    await stashCut(true);
    const page = chrome.runtime.getURL('sidepanel.html');
    const url = `${page}?compare=${kind}`;
    const tabs = await Promise.resolve(chrome.tabs.query({})).catch(() => []);
    const open = (tabs || []).find((t) => String(t.url || '').startsWith(page) && /[?&]compare=/.test(t.url));
    if (open) {
      await chrome.tabs.update(open.id, open.url === url ? { active: true } : { active: true, url });
      if (open.windowId != null) await Promise.resolve(chrome.windows?.update?.(open.windowId, { focused: true })).catch(() => {});
    } else {
      await chrome.tabs.create({ url });
    }
    logEvent('gongmun', true, `${KINDS[kind].title} 비교작성 탭 ${open ? '앞에' : '열기'}`);
  }

  /* ---------------------------------------------------------- 접기·화면 탭 */

  const TAB_LABEL = { draft: '작성 내용', doc: '공문', read: '읽은 내용', mail: '메일', experts: '자문위원', works: '자문 파일' };
  /**
   * 메일 탭이 서는가 — 메일 틀(레시피 mail.yaml)이 있는 갈래(자문)의 사이드패널. 비교작성 탭에는 없다(두 창이 같은 메일 칸을 고치지 않게).
   * 그 갈래의 탭은 자문 내역 · 메일 · 공문작성 · 읽은 내용이다(2026-12-14 사용자 지정: "자문요청메일보다는 자문 내역 으로 두고, 메일 그리고 공문작성 탭을 각각 넣어줘" ·
   * 배치 물음에 "작성 카드의 탭으로") — 차례는 sidepanel.css 의 .with-mail, 화살표 키는 onViewKey.
   */
  const withMail = () => !!cur() && !!mailOf(st.kind) && !st.compareTab;
  /**
   * 자문위원 탭·자문 파일 탭이 서는가 — 자문 건 표를 읽는 갈래(자문)의 사이드패널(2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아").
   * 비교작성 탭에는 없다(올린 파일의 바이트는 사이드패널만 든다). 그 갈래의 탭은 자문 내역 · 자문위원 · 자문 파일 · 메일 · 공문작성 · 읽은 내용 — 차례는 sidepanel.css 의 .with-consult.
   */
  const withConsult = () => !!cur() && CONSULT_KINDS.includes(st.kind) && !st.compareTab;
  const tabLabel = (tab) => (withMail() ? { draft: `${KINDS[st.kind].label} 내역`, doc: '공문작성' }[tab] : '') || TAB_LABEL[tab];

  /**
   * 탭 전환·접기는 입력 노드를 유지하고 가시성만 바꾼다. .hidden 클래스는 초안 없음·한도 차단에만 쓴다.
   * 비교작성 탭(st.compareTab)이면 고른 탭(작성 내용·공문)과 읽은 내용을 함께 보이고 몸통을 두 칸으로 나눈다(sidepanel.css 의 .compare) —
   * 읽은 내용 탭은 늘 오른쪽에 있으니 고를 수 없고, 비교작성 단추(탭을 여는 것)는 숨는다.
   */
  function paintView() {
    const show = !!cur();
    const canDoc = show && !el.doc.classList.contains('hidden');
    if (!canDoc && st.view.tab === 'doc') {
      st.view.tab = 'draft';
      saveView();
    }
    const compare = show && !!st.compareTab;
    if (compare && st.view.tab === 'read') st.view.tab = 'draft';
    const mail = withMail();
    if (!mail && st.view.tab === 'mail') {
      st.view.tab = 'draft';
      saveView();
    }
    const consult = withConsult();
    if (!consult && (st.view.tab === 'experts' || st.view.tab === 'works')) {
      st.view.tab = 'draft';
      saveView();
    }
    el.viewMail.hidden = !mail;
    el.viewTabs.classList.toggle('with-mail', mail);
    el.viewExperts.hidden = !consult;
    el.viewWorks.hidden = !consult;
    el.viewTabs.classList.toggle('with-consult', consult);
    el.viewDraft.textContent = tabLabel('draft');
    el.viewDoc.textContent = tabLabel('doc');
    el.workspace.classList.toggle('hidden', !show);
    el.workspace.classList.toggle('folded', !st.view.workspaceOpen);
    el.workspaceBody.hidden = !st.view.workspaceOpen;
    el.workspaceBody.classList.toggle('compare', compare);
    el.workspaceToggle.setAttribute('aria-expanded', String(st.view.workspaceOpen));
    el.workspaceFoldLabel.textContent = st.view.workspaceOpen ? '접기' : '펼치기';
    const label = `${compare ? `${tabLabel(st.view.tab)}·읽은 내용` : tabLabel(st.view.tab)} ${st.view.workspaceOpen ? '접기' : '펼치기'}`;
    el.workspaceToggle.setAttribute('aria-label', label);
    el.workspaceToggle.title = label;
    el.viewDoc.disabled = !canDoc;
    el.viewDoc.title = show && !canDoc ? '합계 금액(원)을 확인하세요' : '공문 제목·본문·문서설정';
    el.viewRead.disabled = compare;
    if (compare) el.viewRead.title = '비교작성 — 읽은 내용은 오른쪽에 있습니다';
    el.compare.hidden = !!st.compareTab;
    for (const [tab, panel, name] of [[el.viewDraft, el.draft, 'draft'], [el.viewDoc, el.doc, 'doc'], [el.viewMail, el.mail, 'mail'], [el.viewRead, el.readView, 'read'],
      [el.viewExperts, el.experts, 'experts'], [el.viewWorks, el.works, 'works']]) {
      const active = st.view.tab === name;
      const beside = compare && name === 'read';
      tab.classList.toggle('active', active);
      tab.classList.toggle('beside', beside);
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
      panel.hidden = !show || !(active || beside);
    }
    el.evidenceBody.hidden = !st.view.evidenceOpen;
    el.evidenceToggle.setAttribute('aria-expanded', String(st.view.evidenceOpen));
    el.evidenceToggle.title = `참고 문서 ${st.view.evidenceOpen ? '접기' : '펼치기'}`;
    paintAgentDock();
  }

  function revealEvidence() {
    if (st.view.evidenceOpen) return;
    st.view.evidenceOpen = true;
    saveView();
  }

  /** 읽은 내용 탭을 연다 — 읽은 칸에 채울 것이 남았거나 한도에 걸렸을 때. 비교작성 탭이면 이미 오른쪽에 보이니 탭은 두고 접힌 몸통만 편다. */
  function showRead() {
    if (!st.compareTab) st.view.tab = 'read';
    st.view.workspaceOpen = true;
    saveView();
  }

  function selectView(tab) {
    if (!TAB_LABEL[tab]) return;
    if ((tab === 'doc' && el.viewDoc.disabled) || (tab === 'read' && st.compareTab) || (tab === 'mail' && !withMail())) return;
    if ((tab === 'experts' || tab === 'works') && !withConsult()) return;
    st.view.tab = tab;
    st.view.workspaceOpen = true;
    if (tab === 'doc' && st.kind === 'consult') paintLive();
    paintView();
    saveView();
    // 메일 탭에서 회신이 더 왔을 수 있다 — 공문작성 탭을 열 때마다 다시 센다.
    if (tab === 'doc' && isAfter()) loadOpinions();
  }

  function onViewClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-gm-view]') : null;
    if (btn && !btn.disabled) selectView(btn.dataset.gmView);
  }

  function onViewKey(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-gm-view]') : null;
    if (!btn || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    // 탭 차례는 공문 · 작성 내용 · 읽은 내용(2026-10-12 사용자 지정: "공문/작성내용/읽은 내용 순으로"). 메일 탭이 있는 갈래(자문)는 자문 내역 · 메일 · 공문작성 · 읽은 내용(2026-12-14).
    // 자문위원·자문 파일 탭까지 있으면 자문 내역 · 자문위원 · 자문 파일 · 메일 · 공문작성 · 읽은 내용(같은 날 — 없는 탭은 hidden 이라 아래에서 빠진다).
    const order = withMail() || withConsult() ? [el.viewDraft, el.viewExperts, el.viewWorks, el.viewMail, el.viewDoc, el.viewRead] : [el.viewDoc, el.viewDraft, el.viewRead];
    const tabs = order.filter((t) => !t.disabled && !t.hidden);
    const i = tabs.indexOf(btn);
    const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1)
      : tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    selectView(next.dataset.gmView);
    next.focus();
  }

  /* ---------------------------------------------------------- 갈래 */

  /** 갈래 단추 — 레시피의 갈래(구매·교육·출장·외부활동)와 맨 끝의 에이전트(공문 검색 — 비교작성 탭에는 없다). 단추 글자는 검색(2026-10-21 부터 두 글자 — "지금 4글자인걸 2글자로 줄이면 될듯". 2026-10-16 ~ 10-20 은 공문검색: "일단 공문 안에 있는 건
   *  공문검색 넣어줘" — 10-12 부터 HELP 였다. 사용법 도움말은 따로 만든다). 에이전트가 켜져 있으면 갈래에는 불이 없다. */
  function paintKinds() {
    const agent = st.compareTab ? '' : `<button type="button" class="gm-kind gm-kind-agent${agentOn() ? ' active' : ''}" data-kind="${AGENT_KIND}" aria-pressed="${agentOn()}"`
      + ' title="공문 검색 — 받은 공문(결재함)·보낸 공문(기안함)을 말로 찾습니다"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z"/></svg>검색</button>';
    el.kinds.innerHTML = `<div class="gm-kind-row">${KIND_ORDER.map((k) => {
      const on = k === st.kind && !agentOn();
      return `<button type="button" class="gm-kind${on ? ' active' : ''}" data-kind="${k}" aria-pressed="${on}" title="${escapeHtml(KINDS[k].title)}">${escapeHtml(KINDS[k].label)}</button>`;
    }).join('')}${agent}</div>${SUB_KINDS.has(st.kind) && !agentOn() ? SUB_MENU : ''}`;
    paintOrderBtn();
    paintKindCounts();
    paintKindDrafts();
    paintSubMenu();
  }

  /**
   * 갈래 단추의 점 — 그 갈래에 쓰고 있는 초안이 있다(2026-12-24 사용자 지정: "구매를 작성하다가 … 교육으로 갔으면 구매는 그대로 두고"). 다른 갈래로 가도 쓰던 것이 남아 있음이
   * 보인다. 자문은 제 카드와 결재 중 수가 있어 붙이지 않는다. 단추를 다시 그리지 않고 표시만 고친다(초안이 생기고 없어질 때).
   */
  function paintKindDrafts() {
    for (const k of KIND_ORDER) {
      if (k === 'consult') continue;
      const btn = el.kinds.querySelector(`.gm-kind[data-kind="${k}"]`);
      if (!btn) continue;
      const n = draftsOf(k).length;
      btn.classList.toggle('has-draft', n > 0);
      btn.title = n ? `${KINDS[k].title} — 쓰고 있는 초안 ${n}개` : KINDS[k].title;
    }
  }

  /** 구매의 `구독` 메뉴 — 구독 줄이 있는 초안이면 켜진 색, 읽는 중에는 잠근다. 갈래 줄을 다시 그리지 않고 단추만 고친다(초안·구독 줄·바쁨이 바뀔 때). */
  function paintSubMenu() {
    const btn = el.kinds.querySelector('[data-gm-sub]');
    if (!btn) return;
    const on = !!cur()?.draft.subs?.length;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', String(on));
    btn.disabled = st.busy;
  }

  /**
   * 갈래 단추의 결재 중 품의 수 — 지금은 자문(2026-12-14 사용자 지정: "자문탭에는 진행 중인 자문건 수를 넣어줘" · 세는 것은 "결재 중인 자문 품의"). 공문 이력(기안함 —
   * 이 브라우저에 읽어 둔 것)의 그 갈래 공문 가운데 결재 중(stateOf going — 상신·진행)인 것. 공문 이력을 읽을 때마다(paintHist) 다시 센다. 단추를 다시 그리지 않고 수만 바꾼다.
   */
  function paintKindCounts() {
    for (const k of COUNT_KINDS) {
      const btn = el.kinds.querySelector(`.gm-kind[data-kind="${k}"]`);
      if (!btn) continue;
      const n = (st.hist.rows || []).filter((r) => kindOf(r) === k && stateOf(r) === 'going').length;
      btn.querySelector('.gm-kind-count')?.remove();
      if (n) btn.insertAdjacentHTML('beforeend', `<small class="gm-kind-count">${n}</small>`);
      btn.title = n ? `${KINDS[k].title} — 결재 중 ${n}건(공문 이력)` : KINDS[k].title;
      btn.setAttribute('aria-label', n ? `${KINDS[k].label} — 결재 중 ${n}건` : KINDS[k].label);
    }
  }

  /**
   * 구매의뢰 작성 단추(gmOrder — 공문 작성·공문 보기 줄의 세 번째) — 구매 갈래에서만 보인다(2026-10-17 사용자 지정: "우측 하단에 구매의뢰하기 버튼을 넣던지, 구매할때
   * 같이 작성할 수 있던지"). 레시피에 구매의뢰 갈래(KINDS.order)가 없으면 늘 숨는다. 이미 구매의뢰 초안이 있으면 덮는다고(되돌릴 수 없음) title 에 적는다. 갈래 줄과 함께 그린다.
   */
  function paintOrderBtn() {
    const on = st.kind === 'purchase' && !!KINDS.order;
    el.order.hidden = !on;
    if (!on) return;
    el.order.title = st.work.order
      ? '이 구매 품의로 구매요청서(총무팀 수신) 초안을 만들어 구매의뢰 갈래로 갑니다 — 이미 있는 구매의뢰 초안을 덮습니다(되돌릴 수 없음)'
      : '이 구매 품의로 구매요청서(총무팀 수신) 초안을 만들어 구매의뢰 갈래로 갑니다';
  }

  /** 갈래 줄 — 에이전트는 검색 카드를 켜고, 갈래는 에이전트를 끄고 그 갈래로 간다(같은 갈래라도 에이전트만 끈다). */
  function onKindClick(e) {
    if (e.target instanceof Element && e.target.closest('[data-gm-sub]')) {
      startSubscribe();
      return;
    }
    const b = e.target instanceof Element ? e.target.closest('[data-kind]') : null;
    if (!b) return;
    if (b.dataset.kind === AGENT_KIND) {
      enterAgent();
      return;
    }
    leaveAgent();
    setKind(b.dataset.kind);
  }

  function setKind(kind) {
    if (!KINDS[kind] || kind === st.kind) return;
    if (kind === 'consult' || st.kind === 'consult') resetCardView();
    st.kind = kind;
    // 비교작성 탭에서 갈래를 바꿔도 사이드패널이 다음에 열릴 갈래는 건드리지 않는다.
    if (!st.compareTab) chrome.storage.local.set({ [KIND_KEY]: kind });
    // 비교작성 탭 — 탭 이름과 주소도 고른 갈래를 따른다(새로 고쳐도 그 갈래, 사이드패널의 비교작성 단추도 이 탭을 찾는다).
    else {
      document.title = `공문 비교작성 — ${KINDS[kind].label}`;
      try { window.history.replaceState(null, '', `?compare=${kind}`); } catch { /* 주소를 못 바꾸는 창(검사) */ }
    }
    setStatus('');
    paintKinds();
    paintIntake();
    renderFields();
    paintDraft({ fold: true });
    paintTpl();
    paintHist();
  }

  /* ---------------------------------------------------------- 문서 넣기 */

  /**
   * 문서 넣는 곳 — 세 갈래가 같은 곳을 쓴다(2026-10-08 사용자 지정: "구매, 교육, 출장 모두 동일한 캡처/파일 넣기 기능"). 상자 안의 말은 머리말과
   * 안내 한 줄("드래그 · 붙여넣기 · 캡처 가능")뿐이다 — 넣은 장 수·한도 안내 두 줄은 뺐다(같은 날 사용자 지정: "중간에 3줄이나 있는 건 모두 삭제").
   * 이미 읽은 초안이 있으면 낮은 추가 행으로 줄이고 머리말이 더 넣는 말(KINDS.more — 꼭 드는 첨부가 빠졌으면 그것, moreLead)이 된다 — 넣으면 앞서 넣은 것과 함께 다시 읽고
   * 같이 첨부한다. 한도(MAX_FILES)는 넘길 때 상태 줄이 말한다.
   */
  function paintIntake() {
    const k = KINDS[st.kind];
    el.intake.classList.toggle('off', !st.ready);
    el.intake.setAttribute('aria-busy', String(st.busy || st.capturing));
    const w = cur();
    el.intake.classList.toggle('compact', !!w);
    const docs = (w?.draft.attach || []).filter((a) => a.files?.length);
    el.evidenceCount.textContent = !w ? '' : docs.length ? `첨부 ${docs.length}종` : w.source?.label === '직접 입력' ? '직접 입력' : '문서 읽음';
    el.dropLead.textContent = st.capturing ? '캡처하는 중…' : st.busy ? '읽는 중…' : w ? moreLead(st.kind, w.draft.attach, w.draft) : k.ask;
    el.dropLead.title = el.dropLead.textContent;   // 한 줄로 잘렸을 때 다 보이게(sidepanel.css)
    el.file.disabled = st.busy || st.capturing;
    el.capture.innerHTML = pickButton({ picking: pick.picking(PICK_KEY), disabled: st.busy || st.capturing });
    el.manual.disabled = st.busy;
    // 비교작성 탭에서도 문서 없이 쓰기로 바로 시작한다(문서 넣기는 사이드패널 — sidepanel.css 가 넣는 곳의 나머지를 숨긴다). 자문 카드는 사이드패널에서 만든다.
    el.manual.hidden = !!w || (!!st.compareTab && st.kind === 'consult');
    // 구독 품의 쓰기 — 구독 줄을 읽는 갈래(구매)에서 초안이 없을 때만.
    el.subStart.hidden = !!w || !SUB_KINDS.has(st.kind);
    el.subStart.disabled = st.busy;
    paintSubMenu();
    el.startOpinions.hidden = !!w || !!st.compareTab || !CONSULT_KINDS.includes(st.kind);
    el.startOpinions.disabled = st.busy || st.capturing;
    // 초안 카드의 단추도 바쁨을 따른다.
    paintDraftCards();
  }

  function readFile(file) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
      fr.readAsDataURL(file);
    });
  }

  /** 캡처한 화면은 이름 없이("image.png") 온다. 무엇인지 보이게 문서 이름과 날짜를 붙인다. */
  /**
   * 캡처한 화면은 이름 없이("image.png") 온다. 무엇인지 보이게 문서 이름과 날짜를 붙인다. 이름은 초안 안에서 겹치지 않게 한다 —
   * 읽기가 파일 이름으로 문서 종류(견적서·교육 내용)를 짚어 돌려준다(input.yaml gongmun 의 parts).
   */
  function namedPaste(file, taken = []) {
    const base = /^image\.[a-z0-9]+$/i.test(file.name || '') ? `캡처_${today()}.${file.name.split('.').pop().toLowerCase()}` : file.name;
    let name = base;
    for (let i = 2; taken.includes(name); i++) name = base.replace(/(\.[^.]+)?$/, (ext) => `_${i}${ext}`);
    if (name === file.name) return file;
    // file.constructor 는 그 파일이 온 창의 File 이다 — 다른 창(검사 환경)의 File 로 싸면 FileReader 가 읽지 못한다.
    return new file.constructor([file], name, { type: file.type });
  }

  /** 읽을 곳을 정한다 — 쓰던 과제가 아직 있으면 그것, 아니면 마지막에 고른 과제, 과제가 하나뿐이면 그것. */
  function defaultProject(prev) {
    const list = choices();
    const has = (name) => !!name && list.some((p) => p.name === name);
    if (has(prev?.project)) return prev.project;
    if (has(st.lastProject)) return st.lastProject;
    return list.length === 1 ? list[0].name : '';
  }

  /** 읽기에 보내는 파일인가 — 웹페이지 캡처의 뒷장(자리가 모자라 첨부에만 넣는 장)은 보내지 않는다. */
  const readable = (f) => !f.attachOnly;
  /** 읽기가 파일째 보는 꼴인가 — 그림·PDF. 그 밖(한글·워드·파워포인트·엑셀 …)은 원본 첨부로 받고 글자를 뽑아 준다. */
  const viewable = (f) => /^image\//.test(f.type || '') || f.type === 'application/pdf';
  /** 원본 첨부의 첨부 목록 이름 — 파일 이름에서 확장자를 뗀 것(본문 첨부 줄의 "1. 발표자료 양식 1부."). */
  const originalLabel = (name) => String(name || '').replace(/\.[^.]+$/, '').trim() || String(name || '첨부');

  /**
   * 초안의 첨부 목록 — 읽기가 가린 종류대로 묶고(attachWithCut), 원본 첨부 가운데 읽기가 가리지 못한 것(글자만 준 파워포인트·한글 등)은
   * 파일 이름 그대로 한 줄씩 붙인다 — 갈래의 기본 문서(견적서 등)로 묶이지 않게. 원본 첨부는 묶은 PDF 에 들지 않고 그대로 올라간다(attachFiles).
   */
  function attachOf(kind, given, parts, cut, model) {
    // 공문에 올리지 않기로 한 파일(hold — 자문위원·자문 파일 탭의 '공문 첨부' 를 끈 것, 자문위원 정보를 뽑으려고 넣은 이력)은 첨부 목록에 서지 않는다.
    const files = (given || []).filter((f) => !f.hold);
    if (kind === 'consult') {
      const groups = consultAttachments(model, files).map(({ label, files, count }) => ({ label, files, count }));
      // 명단·이력은 자문위원 탭에서 직접 '공문 첨부'를 켰을 때만 추가한다.
      const extra = files.filter((f) => f.consult === 'experts').map((f) => ({ label: originalLabel(f.name), files: [f.name] }));
      return [...groups, ...extra];
    }
    const known = new Set((parts || []).map((p) => p?.file));
    const loose = (files || []).filter((f) => f.original && !known.has(f.name));
    const list = attachWithCut(kind, parts, (files || []).filter((f) => !loose.includes(f)).map((f) => f.name), cut);
    return [...list, ...loose.map((f) => ({ label: originalLabel(f.name), files: [f.name], original: true }))];
  }

  /**
   * 구독 품의인데 읽은 문서를 첨부하지 않는가(2026-12-24 사용자 지정: "견적서랑 강의내용은 필요없고, 그냥 따라 온거 같아") — 구독 품의의 증빙은 요금제 화면이고, 읽으려고 넣은
   * 문서(견적서·강의 내용 …)는 읽기에만 쓴다. 읽은 내용 탭의 `첨부하기`(w.subDocs)로 켜고, 품목 하나가 500만원 이상이라 비교견적서가 드는 구매면 처음부터 첨부한다.
   */
  const docsHeld = (kind, w) => SUB_KINDS.has(kind) && hasSubs(w?.draft?.subs) && !(w.subDocs ?? !!compareQuote(kind, w.draft));
  /** 읽으려고 넣은 문서인가 — 요금제 화면(구독 줄이 붙인 것·그 화면으로 받아 둔 것)과 비교견적서는 아니다. */
  const isReadDoc = (f, parts) => !f.sub && ![SHOT_PART, COMPARE_PART].includes((parts || []).find((p) => p?.file === f.name)?.kind);
  /** 그 초안에서 첨부하지 않는 파일인가. */
  const keptOut = (kind, w, f, parts = w?.parts) => docsHeld(kind, w) && isReadDoc(f, parts);
  /** 초안의 첨부 목록 — attachOf 에 그 초안에서 첨부하지 않는 문서(keptOut)를 뺀 것. 구독 품의에 붙일 것이 아직 없으면 견적서가 아니라 요금제 화면 한 줄이다. */
  function attachFor(kind, w, files = w.files || [], parts = w.parts) {
    if (!docsHeld(kind, w)) return attachOf(kind, files, parts, w.cut, w.consult);
    const given = files.filter((f) => !keptOut(kind, w, f, parts));
    return given.length ? attachOf(kind, given, parts, null, w.consult) : attachOf(kind, [{ name: '' }], [{ file: '', kind: SHOT_PART }], null).map((a) => ({ ...a, files: [] }));
  }

  /**
   * 원본 첨부(워드·파워포인트·엑셀·한글 문서 hwpx)의 글자를 뽑는다(src/officetext.js) — 파일은 그대로 두고 글자만 읽기에 붙여 넣은 글처럼 준다.
   * 옛 형식(hwp·doc·ppt·xls)이나 깨진 파일은 글자 없이 첨부로만 두고 notes 에 까닭을 적는다.
   * @returns {Promise<string>} 붙일 글(없으면 '')
   */
  async function officeTextOf(file, name, max, notes) {
    let mod;
    try {
      mod = await import('./src/officetext.js');
    } catch {
      return '';
    }
    if (!mod.officeKind(name, file.type)) {
      const note = mod.unsupportedNote?.(name);
      if (note) notes.push(note);
      return '';
    }
    try {
      const got = await mod.officeText(new Uint8Array(await file.arrayBuffer()), name, { max });
      if (!got?.text?.trim()) return '';
      if (got.cut) notes.push(`${name} 의 글자가 길어 앞부분만 읽었습니다 — 파일은 그대로 첨부합니다`);
      return mod.officeTextBlock(name, got);
    } catch (err) {
      notes.push(`${name} 의 글자를 뽑지 못했습니다 — 첨부로만 넣습니다(${err.message})`);
      return '';
    }
  }

  /** 넣은 파일을 한 줄로 — 웹페이지 캡처의 장들은 묶어 "화면캡처_inflearn.com_2026-10-08 7장" 으로 적는다. */
  function filesLine(files) {
    const out = [];
    const seen = new Set();
    for (const f of files) {
      if (!f.group) {
        out.push(f.name);
        continue;
      }
      if (seen.has(f.group)) continue;
      seen.add(f.group);
      const n = files.filter((x) => x.group === f.group).length;
      out.push(n > 1 ? `${f.name.replace(/_\d+(\.[^.]+)?$/, '')} ${n}장` : f.name);
    }
    return out.join(', ');
  }

  /**
   * 문서를 읽어 초안을 만든다. 파일(그림·PDF)은 다섯 장까지 같은 건의 문서들로 보고 한 번에 읽는다.
   * 이미 읽은 초안에 더 넣으면 앞서 넣은 것과 **함께 다시 읽는다** — 교육 견적서 뒤에 교육 내용 캡처를 넣는 것이다(2026-10-07 사용자 지정).
   * 넣은 파일은 모두 첨부가 된다(문서 종류마다 한 줄 — src/gongmun.js 의 attachList). 다시 읽어도 사용자가 고친 칸은 그대로 둔다.
   * 읽는 사이에 갈래를 바꿨어도 읽기를 시작한 갈래에 담는다.
   *
   * capture 는 웹페이지를 통째로 캡처한 장들을 넣을 때다(captureTab) — 장 수가 정해져 오지 않으니 읽기에는 남은 자리만큼만 보내고
   * 나머지 장은 첨부(PDF)에만 넣는다(attachOnly). 탭을 여럿 찍었으면 탭마다 첫 장부터 돌아가며 자리를 나눈다(readSlots).
   * 한 탭의 장들은 한 묶음(group)이라 읽기가 가린 종류를 뒷장도 이어 받는다(spreadParts). 화면 글자(text)는 붙여 넣은 글과 같은 자리로 간다.
   *
   * originals 는 원본 첨부다(2026-10-15 사용자 지정: "전체 하면 메일이랑 첨부를 같이 가져오고.. 첨부는 파일 자체로 관리하지만 ocr 해서 이것도
   * 필요한 내용으로 넣는 거지") — 메일 첨부(webpick.js 의 shoot 이 files 로 준다)와, 끌어 넣은 그림·PDF 아닌 파일(한글·워드·파워포인트·엑셀)이다.
   * 파일은 그대로 두었다가(original) 공문 작성 때 묶은 PDF 뒤에 그대로 올린다(writeDoc). 그림·PDF 면 남은 자리만큼 읽기에도 보내고, 문서 파일이면
   * 글자를 뽑아 붙여 넣은 글과 같이 준다(officeTextOf) — 묶은 PDF 에는 들지 않는다(attachFiles).
   * @param {{files?: File[], text?: string, capture?: {groups: string[], counts: number[], notes?: string[]}|null, originals?: File[], notes?: string[]}} input
   *   capture.groups 는 장마다 묶음, counts 는 탭마다 장 수(찍은 차례), notes 는 읽은 내용에 덧붙일 말(너무 길어 잘린 페이지·못 찍은 탭·못 가져온 첨부)
   */
  async function intake({ files = [], text = '', capture = null, originals = [], notes: told = [] }) {
    const kind = st.kind;
    const k = KINDS[kind];
    if (st.busy) return;
    if (!capture) {
      originals = [...files.filter((f) => !viewable(f)), ...originals];
      files = files.filter(viewable);
    }
    const prev = st.work[kind] || null;
    const kept = prev?.files || [];
    const room = Math.max(MAX_FILES - kept.filter(readable).length, 0);
    if (files.length && room <= 0 && !capture && !originals.length) return setStatus(`파일은 ${MAX_FILES}장까지 넣습니다 — 새로 시작하려면 ${kind === 'consult' ? '새 자문을' : '비우기를'} 누르세요.`, 'error');
    const slots = capture ? readSlots(capture.counts, room) : [];
    const picked = [];
    for (const [i, f] of (capture ? files : files.slice(0, room)).entries()) {
      if (!viewable(f)) return setStatus(`그림·PDF 만 읽습니다 — ${f.name}`, 'error');
      if (f.size > FILE_LIMIT) return setStatus(`파일이 너무 큽니다(${Math.round(f.size / 1048576)}MB) — 10MB 이하로 넣어 주세요.`, 'error');
      try {
        const named = namedPaste(f, [...kept, ...picked].map((x) => x.name));
        picked.push({
          name: named.name, type: f.type, size: f.size, dataUrl: await readFile(named),
          ...(capture ? { group: capture.groups[i], attachOnly: !slots[i] } : {}),
        });
      } catch (err) {
        return setStatus(err.message, 'error');
      }
    }
    // 원본 첨부 — 그림·PDF 는 남은 자리만큼 읽기에도 보내고, 문서 파일은 글자를 뽑는다. 글자의 몫은 붙여 넣은 글이 쓰고 남은 만큼을 나눈다.
    const fileNotes = [...(capture?.notes || []), ...told];
    const offices = [];
    let left = Math.max(room - picked.filter(readable).length, 0);
    const docs = originals.filter((f) => !viewable(f)).length;
    const share = docs ? Math.min(OFFICE_MAX, Math.max(OFFICE_MIN, Math.floor((TEXT_ROOM - (prev?.text || '').length - text.length) / docs))) : 0;
    for (const f of originals) {
      if (f.size > ORIGINAL_LIMIT) {
        fileNotes.push(`${f.name} 은(는) 너무 커서(${Math.round(f.size / 1048576)}MB) 넣지 않았습니다 — 첨부는 25MB 까지입니다`);
        continue;
      }
      try {
        const named = namedPaste(f, [...kept, ...picked].map((x) => x.name));
        const see = viewable(f) && f.size <= FILE_LIMIT && left > 0;
        if (see) left--;
        picked.push({ name: named.name, type: f.type || 'application/octet-stream', size: f.size, dataUrl: await readFile(named), original: true, ...(see ? {} : { attachOnly: true }) });
        if (!viewable(f)) offices.push(await officeTextOf(f, named.name, share, fileNotes));
        else if (!see) fileNotes.push(`${named.name} 은(는) 읽기 자리(${MAX_FILES}장)가 모자라 첨부로만 넣습니다`);
      } catch (err) {
        fileNotes.push(`${f.name} 을(를) 넣지 못했습니다 — ${err.message}`);
      }
    }
    if (kind === 'consult' && (st.work[kind] || null) !== prev) return;
    text = [text, ...offices].filter((s) => s && s.trim()).join('\n\n');
    if (!picked.length && !text.trim()) {
      if (fileNotes.length) setStatus(fileNotes.join(' · '), 'error');
      return undefined;
    }
    const all = [...kept, ...picked];
    const toRead = all.filter(readable);
    const allText = [prev?.text || '', text].filter((s) => s.trim()).join('\n\n');
    // 읽을 것이 없는 원본 첨부만 더 넣었으면(글자를 못 뽑는 hwp 등) 다시 읽지 않고 첨부 목록에만 붙인다. 쓰던 초안이 없으면 읽을 것이 없다고 말한다.
    if (!toRead.length && !allText.trim()) {
      if (!prev) return setStatus(`읽을 내용이 없습니다 — ${picked.map((f) => f.name).join(', ')} 은(는) 글자를 읽지 못하는 파일입니다. 요청 메일이나 문서를 함께 넣어 주세요.`, 'error');
      Object.assign(prev, { files: all, source: { ...prev.source, from: filesLine(all) }, notes: [...(prev.notes || []), ...fileNotes] });
      prev.parts = guessParts(prev.parts, all);
      prev.draft.attach = attachFor(kind, prev, all);
      saveWork();
      if (kind === st.kind) paintDraft();
      paintIntake();
      return setStatus(`첨부로 넣었습니다 — ${picked.map((f) => f.name).join(', ')}`);
    }
    const held = picked.filter((f) => f.attachOnly && !f.original).length;
    const shots = picked.filter((f) => !f.original).length;
    const added = picked.filter((f) => f.original).length;
    // 탭을 여럿 찍었으면 읽는 장은 탭마다 앞쪽에서 고른다(readSlots) — "앞 n장" 이 아니다.
    const front = capture?.counts?.length > 1 ? '페이지마다 앞쪽부터 ' : '앞 ';
    const extra = (capture && shots
      ? (held ? ` · 캡처 ${shots}장 가운데 ${front}${shots - held}장과 화면 글자를 읽고, 나머지는 첨부에만 넣습니다` : ' · 화면 글자도 함께 읽습니다')
      : files.length > room ? ` · ${MAX_FILES}장까지만 넣습니다` : '')
      + (added ? ` · 첨부 파일 ${added}개는 파일 그대로 첨부합니다` : '');
    st.busy = true;
    revealEvidence();
    paintView();
    paintIntake();
    setStatus(`${kept.length || prev?.text ? '앞서 넣은 것과 함께 다시 ' : ''}읽는 중입니다${toRead.length > 1 ? `(${toRead.length}장)` : ''}…${extra}`);
    const { apiKey, cli } = ai();
    let done = false;
    try {
      const got = await gongmunSmart({ files: toRead, text: allText }, { kind, today: today() }, { apiKey, useNative: cli });
      // 원본 첨부 가운데 읽기가 종류를 가리지 못한 것은 이름(견적)·읽은 문서 종류로 짐작한다 — 견적서면 첨부 목록의 견적서 줄에 든다(guessParts).
      // 사람이 견적서·비교견적서로 돌려 둔 파일(compareMarks)은 다시 읽어도 그 종류다.
      const rec = { ...got.record, parts: markedParts(guessParts(spreadParts(got.record.parts, all), all, got.record.docType), prev?.compareMarks) };
      if (rec.docType === 'unknown') throw new Error(`품의에 넣을 문서로 보이지 않습니다 — ${rec.summary}`);
      // 구매 — 쇼핑몰 화면이면 읽기가 짚은 가격과 그 둘레(quoteArea)를 오려 견적서 한 장으로 첨부한다(src/quotecut.js, 2026-10-08 사용자 지정).
      // 교육도 온라인 강의 페이지면 수강료 칸을 오려 교육 견적서로 첨부하고, 강의 소개·커리큘럼 장은 교육 내용으로 남긴다(같은 날 사용자 지정).
      // 앞서 원래 장으로 되돌려 두었으면 더 넣어 다시 읽어도 그대로 둔다.
      const cutNotes = [];
      const cut = CUT_KINDS.has(kind)
        ? await makeCut(all, cutBoxes(rec.quoteArea, all, rec.parts), { kind, parts: rec.parts, on: prev?.cut?.on ?? true, notes: cutNotes }) : null;
      const { draft: fresh, notes } = fromRecord(kind, rec, { me: me(), files: all.map((f) => f.name), cut });
      // 원본 첨부 가운데 읽기가 가리지 못한 것은 파일 이름으로 한 줄씩(attachOf).
      if (all.some((f) => f.original)) fresh.attach = attachOf(kind, all, rec.parts, cut, prev?.consult);
      notes.push(...cutNotes);
      if (kind === 'purchase' && rec.docType === 'course') notes.push('교육 안내문으로 보입니다 — 교육 품의라면 교육 갈래에 다시 넣어 주세요');
      notes.push(...fileNotes);
      if (held) notes.push(`캡처 ${shots}장 가운데 ${front}${shots - held}장만 읽었습니다 — 나머지 ${held}장은 첨부 PDF 에만 들어갑니다`);
      if (got.note) notes.push(got.note);
      // 읽은 문서의 머리 — 문서 종류(레시피 reading.yaml 의 docType names) · 누구의 것(attach_rules.yaml 의 who — 구매처·교육기관·출장지·요청 기관) · 견적일.
      const what = [DOC_NAMES[rec.docType] || '문서', whoOf(kind, fresh), fresh.quoteDate].filter(Boolean).join(' · ');
      const touched = prev?.touched || [];
      if (kind === 'consult' && (st.work[kind] || null) !== prev) return;
      const made = {
        // 자문 밖의 갈래 — 다시 읽은 초안은 앞 초안의 카드 자리 그대로, 새 초안은 새 자리(초안 카드).
        ...(kind === 'consult' ? { ...prev, card: prev?.card || newCard(consultWorks()) } : slotFor(kind, prev)),
        // 자문 카드의 과제는 고정이다 — 문서를 더 넣어 다시 읽어도 카드의 과제(목록에서 빠졌어도)를 둔다(projectFixed).
        draft: prev ? mergeDraft(prev.draft, fresh, touched) : fresh, notes, touched, project: kind === 'consult' && prev?.project ? prev.project : defaultProject(prev),
        title: prev?.title ?? null, body: prev?.body ?? null, files: all, text: allText, parts: rec.parts, cut,
        source: { label: what, from: all.length ? filesLine(all) : '붙여 넣은 글', via: got.via, summary: rec.summary },
        // 구독 — 읽은 문서의 요금(구독 줄 가운데 요금이 적힌 것)은 요금표 후보다. 구독 칸에서 요금표를 바꾸거나 더한다(gmsubbox.js, 2026-12-23).
        ...(SUB_KINDS.has(kind) ? { readPlans: plansFromLines(rec.subs) } : {}),
        ...(prev?.compareMarks ? { compareMarks: prev.compareMarks } : {}),
        ...(prev?.subDocs != null ? { subDocs: prev.subDocs } : {}),
        // 자문위원·자문 파일 탭의 원본(src/consult.js)은 다시 읽어도 잇는다 — 새로 읽은 자문 건 줄의 사람만 얹는다(absorbRead).
        ...(prev?.consult ? { consult: prev.consult } : {}),
        // 에이전트와 주고받은 말도 잇는다 — 문서를 더 넣은 뒤의 말이 앞의 말에 이어진다.
        ...(prev?.agent?.length ? { agent: prev.agent } : {}),
        // 문서에 명시된 주제는 유지한다. 건에서 채운 주제만 파일을 고칠 때 갱신한다.
        ...(kind === 'consult' ? { autoSubject: !rec.subject?.trim() && !!(fresh.subject || prev?.autoSubject) } : {}),
      };
      if (kind === 'consult') st.work[kind] = made;
      else placeDraft(kind, made);
      consultBox.absorbRead(kind, st.work[kind], fresh.cases);
      saveWork();
      done = true;
      // read 는 API 키 길이 첨부에서 글자를 먼저 뽑으며 남긴 한 줄들(src/llm.js — 다리 길은 다리 기록에 있어 비어 있다).
      logEvent('gongmun', true, `${k.title} 문서 읽음 · ${rec.summary} · ${all.length}장 · ${VIA_LABEL[got.via] || got.via}${got.read?.length ? ` · ${got.read.join(' / ')}` : ''}`);
      setStatus(`읽었습니다(${VIA_LABEL[got.via] || got.via}) — ${rec.summary}`);
    } catch (err) {
      setStatus(err.message, 'error');
      logEvent('gongmun', false, `${k.title} 문서 읽기 실패 · ${err.message}`);
    } finally {
      st.busy = false;
      if (kind === st.kind) {
        renderFields();
        paintDraft({ fold: done, reveal: done });
      }
      paintIntake();
    }
    // 읽기가 첨부의 종류(parts)를 다시 정했다 — 요금제 화면(구독)은 제 종류로 되돌린다.
    if (done && SUB_KINDS.has(kind)) syncSubShots(st.work[kind]);
    // 과제를 이미 골랐고 사유가 비어 있으면 과제 내용으로 사유를 쓴다.
    if (done) writeReason(kind, { auto: true });
    return undefined;
  }

  /**
   * 견적서를 오린다(구매·교육 — src/quotecut.js) — 칸(cutBoxes 가 고른 것)이 없으면 null. 못 오리면 notes 에 까닭을 적고 null 이다(넣은 장 그대로 첨부).
   * name 은 첨부 목록에 쓰는 오린 그림의 이름, drop 은 첨부에서 빠지는 장(오려 낸 화면과 같은 묶음), on 은 오린 것을 첨부하는가(원래 장으로면 false).
   * @returns {Promise<{name: string, file: object, boxes: object[], drop: string[], pad: number, on: boolean}|null>}
   */
  async function makeCut(files, boxes, { kind = 'purchase', parts = [], pad = CUT_PAD, on = true, notes = [] } = {}) {
    if (!boxes.length) return null;
    try {
      const blob = await cutQuote(files, boxes, { pad });
      const name = cutName(today(), files.map((f) => f.name));
      return { name, file: { name, type: 'image/png', size: blob.size, dataUrl: await readFile(blob) }, boxes, drop: cutDrop(boxes, files, parts, kind), pad, on };
    } catch (err) {
      notes.push(`견적서 부분을 오리지 못했습니다 — 넣은 장 그대로 첨부합니다(${err.message})`);
      return null;
    }
  }

  /** 캡처 단추를 눌렀을 때(webpick.js) — 보고 있는 탭이면 통째로, 부분이면 페이지 위에서 고르게 한다(고르는 중에 다시 누르면 그만둔다). */
  function onCaptureClick(e) {
    const r = pick.click(e);
    if (r) captureTab(r.act);
  }

  /**
   * 웹페이지를 캡처해 읽는다(2026-10-08 사용자 지정) — 교육 안내 페이지를 조각조각 캡처해 붙여 넣지 않아도 된다. act 는 단추다:
   * 'tab' 은 보고 있는 탭을 통째로, 'part' 는 페이지 위에서 프레임(틀·상자)을 하나 이상 골라 그것만("탭이 아니라 프레임으로 선택").
   * 찍는 일은 src/pagecap.js 가 한다(사이트 접근 권한 묻기 → 한 화면씩 찍기 → A4 장으로 자르기 → 화면 글자). 여기서는 그 장들과 글자를
   * 문서 넣기와 같은 길(intake)로 읽힌다 — 페이지(고른 부분)마다 한 묶음이고, 읽은 뒤 첨부 PDF 저장을 누르면 그 장들이 문서(교육 내용 등)마다
   * PDF 하나가 된다. 고르는 동안은 잠그지 않는다 — 찍기 시작할 때(onStart) 잠근다.
   */
  async function captureTab(act) {
    if (st.busy || st.capturing) return;
    const target = cardId();
    let kind = '';   // 찍기 시작할 때의 종류 — 고르는 동안에는 옮겨도 된다
    let got = null;
    try {
      got = await pick.shoot(act, {
        key: PICK_KEY, today: today(),
        onStatus: (text) => { setStatus(text); paintIntake(); },
        onStart: () => { kind = st.kind; st.capturing = true; paintIntake(); },
      });
      if (got) logEvent('gongmun', true, `웹페이지 캡처 · ${got.what}`);
    } catch (err) {
      setStatus(err.message, 'error');
      logEvent('gongmun', false, `웹페이지 캡처 실패 · ${err.message}`);
    } finally {
      st.capturing = false;
      paintIntake();
    }
    if (!got) return;
    // 찍는 동안 다른 종류나 자문 카드로 옮겼으면 거기에 넣지 않는다 — 구매 화면이 교육 초안의 증빙이 되지 않게.
    if (target !== cardId() || (kind && kind !== st.kind)) {
      setStatus('찍는 동안 다른 종류나 카드로 옮겨 찍은 화면을 넣지 않았습니다 — 넣을 곳에서 다시 찍으세요.', 'error');
      return;
    }
    // 크롬 PDF 뷰어였으면(2026-11-03 — webpick.js) 찍은 장이 아니라 그 PDF 파일 그대로다 — 끌어다 놓은 파일처럼 읽는다.
    if (got.pdf) return intake({ files: got.files || [], notes: got.notes || [] });
    // 메일이면(webpick.js → src/mailgrab.js) 본문을 찍은 장과 함께 첨부 파일(files — 원본)과 메일 글(text — 제목·보낸 사람·본문)이 온다
    // (2026-10-15 사용자 지정: "전체 하면 메일이랑 첨부를 같이 가져오고 … 부분으로 첨부파일 클릭하면 첨부파일만 가져오고"). 메일 글이 오면
    // 본문 장의 화면 글자는 그것과 겹치니 메일 글을 쓴다. 첨부는 원본 첨부로 넣는다(intake 의 originals).
    const { pages = [], notes = [], files: originals = [], text: told = '' } = got;
    const id = `cap${Date.now()}`;
    const shots = pages.filter((p) => p.files.length);
    return intake({
      files: shots.flatMap((p) => p.files),
      text: told || pages.map((p) => p.text).filter(Boolean).join('\n\n'),
      capture: shots.length ? { groups: shots.flatMap((p, i) => p.files.map(() => `${id}_${i}`)), counts: shots.map((p) => p.files.length), notes } : null,
      originals,
      notes: shots.length ? [] : notes,
    });
  }

  /**
   * 과제의 연구 내용(R&D 탭의 연구개발 계획·진행 기록 — src/gongmun.js 의 rndProjects. 공문 설정의 과제면 거기 적은 과제 내용)으로
   * 사유(구매사유·교육사유)와 용도(교육목적)를 쓴다(2026-10-07 사용자 지정, 2026-10-08 R&D 탭의 과제로). auto 는 저절로 부른 것이다 — 과제를
   * 골랐고 사유가 비어 있고 Claude 에 닿을 때만 쓴다. 단추로 부르면 있던 사유를 고쳐 쓴다. 채팅 칸에 적은 말은 여기로 오지 않는다 — 에이전트(runAgent)가
   * 모든 칸을 고친다(2026-12-23). 에이전트가 쓰는 동안에는 쓰지 않는다(같은 st.reasonBusy — 두 답이 사유 칸을 서로 덮지 않게).
   * year 는 단추가 고른 근거의 차년도다 — 'next'(`차년도` 단추)면 다음 차년도의 연구 내용으로, 'now'(`연구 내용으로 쓰기`)면 올해 것으로 쓰고 초안에 남긴다(w.reasonYear).
   * 주지 않으면(저절로 쓸 때) 초안에 남은 대로다.
   * @returns {Promise<{reply: string, error?: string}|null>} 쓰지 않았으면(바쁨·초안 없음·auto 의 조건·그 사이 초안이 바뀜) null
   */
  async function writeReason(kind = st.kind, { auto = false, year = '' } = {}) {
    const w = st.work[kind];
    if (!w || !REASON_KEYS[kind] || st.reasonBusy) return null;
    if (year === 'next' && !nextProjectOf(w, kind)) return null;
    if (year) {
      if (year === 'next') w.reasonYear = 'next';
      else delete w.reasonYear;
      saveWork();
    }
    const project = basisProjectOf(w, kind);
    if (auto && (!project || String(w.draft[REASON_KEYS[kind].reason] || '').trim() || !st.ready)) return null;
    const { apiKey, cli } = ai();
    const next = !!project?.rnd?.next;
    const basis = project?.rnd ? `${next ? `차년도(${project.rnd.year}차년도) ` : ''}연구 내용` : '과제 내용';
    st.reasonBusy = true;
    paintReasonBtn();
    paintAgent();
    setStatus(`${project ? `「${project.name}」 ${basis}으로 ` : ''}사유를 쓰는 중입니다…`);
    try {
      const got = await gongmunReasonSmart(kind, w.draft, project, { apiKey, useNative: cli });
      if (st.work[kind] !== w) return null;
      w.draft = applyReason(kind, w.draft, got.data, { touched: w.touched || [] });
      saveWork();
      if (st.kind === kind) {
        for (const key of Object.values(REASON_KEYS[kind])) syncField(key);
        paintLive();
      }
      // 차년도로 썼는데 그 차년도의 계획서가 없으면 앞 차년도의 계획이 근거다 — 그렇다고 알린다.
      const hint = next && project.rnd.plan !== project.rnd.year
        ? ` ${project.rnd.year}차년도의 연구개발 계획이 없어 ${project.rnd.plan ? `${project.rnd.plan}차년도의 계획` : '과제 비고'}을 근거로 했습니다 — R&D 탭에 ${project.rnd.year}차년도 계획을 넣어 두면 그것으로 씁니다.`
        : project?.content ? ''
        : project?.rnd ? ' R&D 탭에 연구개발 계획(계획서 YAML)이나 진행 기록을 넣어 두면 과제에 더 맞게 씁니다.' : ' 공문 설정에서 과제 내용을 넣어 두면 과제에 더 맞게 씁니다.';
      setStatus(`사유를 썼습니다(${VIA_LABEL[got.via] || got.via}) — 칸에서 고칠 수 있습니다.${hint}`);
      logEvent('gongmun', true, `${KINDS[kind].title} 사유 작성 · ${project?.name || '과제 없음'}${next ? ` · ${project.rnd.year}차년도` : ''} · ${VIA_LABEL[got.via] || got.via}`);
      return { reply: String(got.data.reply || '').trim() };
    } catch (err) {
      if (!auto || st.ready) setStatus(err.message, 'error');
      logEvent('gongmun', false, `${KINDS[kind].title} 사유 작성 실패 · ${err.message}`);
      return { reply: '', error: err.message };
    } finally {
      st.reasonBusy = false;
      paintReasonBtn();
      paintAgent();
    }
  }

  /** 칸 하나를 초안 값으로 — 쓰고 있는 칸은 건드리지 않는다. 펼친 칸이든 접힌 칸이든. */
  function syncField(key) {
    const node = el.root.querySelector(`[data-key="${key}"]`);
    const w = cur();
    const f = (FIELDS[st.kind] || []).find((x) => x.key === key);
    if (node?.type === 'checkbox') node.checked = !!w && w.draft[key] === f?.options?.[1];
    else if (node && w && document.activeElement !== node) node.value = f ? fieldText(f, w.draft[key]) : w.draft[key] ?? '';
  }

  function paintReasonBtn() {
    const btn = el.fields.querySelector('[data-act="reason"]');
    if (!btn) return;
    const p = projectOf(cur());
    btn.disabled = st.reasonBusy || !p;
    btn.textContent = st.reasonBusy ? '쓰는 중…' : p?.rnd ? '연구 내용으로 쓰기' : '과제 내용으로 쓰기';
    btn.title = !p ? '과제를 먼저 고르세요'
      : p.rnd ? `고른 과제의 올해(${p.rnd.year}차년도) 연구 내용(R&D 탭의 연구개발 계획·진행 기록)을 근거로 사유를 다시 씁니다` : '고른 과제의 내용(공문 설정)을 근거로 사유를 다시 씁니다';
    // 차년도 — 다음 차년도가 있는 R&D 과제에만 선다. 차년도로 쓴 초안이면 켜진 색.
    const nextBtn = el.fields.querySelector('[data-act="reason-next"]');
    if (!nextBtn) return;
    const np = nextProjectOf(cur());
    nextBtn.classList.toggle('hidden', !np);
    nextBtn.disabled = st.reasonBusy || !np;
    nextBtn.setAttribute('aria-pressed', String(!!np && cur()?.reasonYear === 'next'));
    nextBtn.title = np ? `다음 차년도(${np.rnd.year}차년도)의 연구 내용을 근거로 사유를 씁니다 — 내년에 쓸 구독·구매` : '';
  }

  /* ---------------------------------------------------------- 에이전트 칸 */

  /** 에이전트 칸이 서는 탭 — 공문·작성 내용·읽은 내용(2026-12-23 사용자 지정: "공문/작성내용/읽은내용 같이 사용할 수 있게"). 자문의 자문위원·자문 파일·메일 탭은 제 도구가 따로 있다. */
  const AGENT_TABS = ['doc', 'draft', 'read'];

  /** 에이전트 칸이 보이는가 — 초안이 있고, 그 갈래에 에이전트 작업이 있고, 세 탭 가운데 하나를 보고 있을 때. 탭 카드 몸통의 맨 아래에 서서 세 탭이 같이 쓴다. */
  function paintAgentDock() {
    el.agent.classList.toggle('hidden', !cur() || !hasAgent(st.kind) || !AGENT_TABS.includes(st.view.tab));
  }

  /** 에이전트 칸 — 초안마다의 주고받은 말(w.agent)과 보내기 단추. */
  function paintAgent() {
    const w = cur();
    paintAgentDock();
    el.agentGo.disabled = st.reasonBusy;
    el.agentLog.innerHTML = (w?.agent || []).map((m) => `<li class="gm-say ${m.who}${m.error ? ' error' : ''}">${escapeHtml(m.text)}</li>`).join('');
  }

  /** 에이전트에 보일 지금 공문 — 공문 탭에 보이는 제목·본문 그대로(paintDoc 이 그린 것). 한도·합계 미상으로 공문을 만들지 못했으면 그 까닭. */
  function agentDoc() {
    const w = docWork();
    if (!w) return { none: '초안이 아직 서지 않았습니다' };
    if (el.doc.classList.contains('hidden')) return { none: el.limit.classList.contains('hidden') ? '합계(원)를 아직 모릅니다' : el.limit.textContent.trim() };
    const fixed = fieldForm(tplOf().form);
    return { title: el.title.value, body: el.body.value, form: el.formName.textContent, fixed, edited: w.title != null || (!fixed && w.body != null) };
  }

  /** 에이전트에 보일 화면의 알림 — 작성 내용 탭의 남은 것·예산 줄·결재선·사례비 누계와 참고 문서 카드의 한도 알림(보이는 것만, 한 줄씩). */
  function agentScreen() {
    const seen = (node) => (node && !node.hidden && !node.classList.contains('hidden') ? node.textContent.replace(/\s+/g, ' ').trim() : '');
    const line = seen(el.line);
    // 구독 칸이 서는 갈래(구매)면 요금표도 보인다 — "Claude Max 12개월 ○○○ 책임" 처럼 말하면 구독 줄(subs)에 그 요금으로 적는다(2026-12-23).
    return [seen(el.need), seen(el.limit), seen(el.budget), seen(el.feeSum), line ? `결재선: ${line}` : '', SUB_KINDS.has(st.kind) ? subBox.hint() : ''];
  }

  function growAgent() {
    el.agentInput.style.height = 'auto';
    el.agentInput.style.height = `${Math.min(el.agentInput.scrollHeight + 2, 160)}px`;
  }

  /**
   * 에이전트 칸에 적은 말대로 초안과 공문을 고친다(2026-12-23 사용자 지정: "채팅으로 요청하면 내용을 작성해줘야지. 채팅은 에이전트지, 공문/작성내용/읽은내용 같이
   * 사용할 수 있게 해줘, 작성내용에만 넣지 말고 쓰기읽기권한도 다 주고"). 2026-10-08 부터는 용도·사유 두 칸만 고쳐 썼다("에이전트 기능을 이용해서 대상 rnd 의
   * 연구 내용을 보고 자동으로 입력 … 채팅 기능을 사용할 수 있게") — 기간·품목을 말하고 셈해 달라고 해도 "용도·구매사유 칸의 범위가 아니"라며 두었다.
   *   읽는 것 — 세 탭에 보이는 것 모두: 초안의 칸(작성 내용·읽은 내용)과 품목 표, 지금 공문의 제목·본문, 화면의 알림(남은 것·한도·예산·결재선), 과제,
   *            읽은 문서(출처·요약·붙여 넣은 글)와 넣은 파일(이 창이 들고 있을 때 — 비교작성 탭은 파일이 없다), 앞서 주고받은 말(src/gongmun.js agentInput).
   *   쓰는 것 — 초안의 칸 모두와 품목 표(src/gongmun.js applyAgent — 값을 칸의 형으로 바꾼다), 공문의 제목·본문(직접 고친 글로 남는다 — '양식으로 다시 만들기'가 되돌린다).
   * 고친 칸은 손으로 고친 것처럼 touched 에 든다(문서를 더 넣어 다시 읽어도 둔다). 답 한 줄을 칸 아래에 남긴다(초안마다 CHAT_KEEP 개).
   * 작업은 레시피의 gongmunAgent.<갈래>(registries/agent.yaml) — 로컬 CLI·API 키(src/llm.js gongmunAgentSmart).
   */
  async function runAgent() {
    const kind = st.kind;
    const w = cur();
    const text = el.agentInput.value.trim();
    if (!text || !w || !hasAgent(kind) || st.reasonBusy) return;
    const history = [...(w.agent || [])];
    const answer = { who: 'ai', text: '작성하는 중...' };
    w.agent = [...history, { who: 'me', text: text.length > SAY_KEEP ? `${text.slice(0, SAY_KEEP)}…` : text }, answer];
    el.agentInput.value = '';
    growAgent();
    st.reasonBusy = true;
    paintReasonBtn();
    paintAgent();
    setStatus('에이전트가 작성하는 중입니다…');
    // 차년도로 사유를 쓴 초안이면 에이전트도 그 차년도의 연구 내용을 본다.
    const project = basisProjectOf(w);
    const { apiKey, cli } = ai();
    try {
      // 넣은 원래 문서(그림·PDF)도 같이 보낸다 — 칸에 없는 값(단가·기간·조건)을 거기서 찾는다. 읽기와 같은 장 수까지.
      const files = (w.files || []).filter((f) => readable(f) && viewable(f) && f.dataUrl).slice(0, MAX_FILES).map(({ name, type, dataUrl }) => ({ name, type, dataUrl }));
      const input = agentInput(kind, w.draft, project, {
        ask: text, today: today(), doc: agentDoc(), screen: agentScreen(), source: w.source, notes: w.notes || [], text: w.text || '', files: files.map((f) => f.name), history,
      });
      const got = await gongmunAgentSmart(kind, input, { apiKey, useNative: cli, files });
      if (st.work[kind] !== w) {
        answer.text = '그 사이 초안이 바뀌어 넣지 않았습니다.';
        return;
      }
      // 자문 건 표는 자문위원·자문 파일 탭이 짓는다(w.consult) — 거기서 지은 표는 여기서 바꾸지 않는다(바꿔도 paintLive 가 되돌린다).
      const done = applyAgent(kind, w.draft, got.data, { touched: w.touched || [], skip: w.consult?.edited ? ['cases'] : [] });
      w.draft = done.draft;
      w.touched = [...new Set([...(w.touched || []), ...done.changed])];
      // 구독 줄·환율을 고쳤으면 품목 표·합계·품목 요지·구매처를 구독 줄로 다시 셈한다(구독 칸에서 손으로 고칠 때와 같다 — 에이전트가 이번에 직접 적은 칸은 touched 라 둔다).
      const subsChanged = SUB_KINDS.has(kind) && (done.changed.includes('subs') || done.changed.includes('fxRate'));
      if (subsChanged) w.draft = subscribeAuto(w.draft, { touched: w.touched }).draft;
      // 공문의 제목·본문 — 직접 고친 글과 같은 자리(w.title·w.body)에 둔다. 칸이 정해진 폼의 본문은 미리보기라 받지 않는다.
      const dw = docWork() || w;
      const fixed = fieldForm(tplOf().form);
      const wrote = [];
      if (got.data.title) { dw.title = got.data.title; wrote.push('공문 제목'); }
      if (got.data.body && !fixed) { dw.body = got.data.body; wrote.push('공문 본문'); }
      if (wrote.length && dw.merge) Object.assign(dw.merge.edit, { title: dw.title, body: dw.body });
      saveWork();
      if (st.kind === kind) {
        for (const f of FIELDS[kind] || []) syncField(f.key);
        paintDraft();
      }
      if (subsChanged) syncSubShots(w);
      const names = [...done.changed.map((key) => agentLabel(kind, key)), ...wrote];
      const notes = [
        done.bad.length ? `넣지 못한 칸: ${done.bad.join(' · ')}(값의 꼴이 맞지 않습니다)` : '',
        done.skipped.length ? `${done.skipped.join(' · ')}은(는) 자문위원·자문 파일 탭에서 고칩니다` : '',
        got.data.body && fixed ? '이 양식은 칸마다 넣는 폼이라 본문은 고치지 않았습니다' : '',
        got.note,
      ].filter(Boolean);
      answer.text = [got.data.reply || (names.length ? `${names.join(' · ')}을(를) 고쳤습니다.` : '고칠 것이 없었습니다.'), ...notes].join('\n');
      setStatus(`에이전트가 ${names.length ? `${names.join(' · ')}을(를) 고쳤습니다` : '답했습니다'}(${VIA_LABEL[got.via] || got.via}) — 칸에서 확인하고 고칠 수 있습니다.`);
      logEvent('gongmun', true, `${KINDS[kind].title} 에이전트 · ${names.length ? `${names.join(' · ')} 고침` : '답'} · ${VIA_LABEL[got.via] || got.via}`);
    } catch (err) {
      Object.assign(answer, { text: err.message, error: true });
      setStatus(err.message, 'error');
      logEvent('gongmun', false, `${KINDS[kind].title} 에이전트 실패 · ${err.message}`);
    } finally {
      st.reasonBusy = false;
      w.agent = w.agent.slice(-CHAT_KEEP);
      if (st.work[kind] === w) saveWork();
      paintReasonBtn();
      if (st.kind === kind) paintAgent();
    }
  }

  /** 에이전트가 고친 칸을 사람에게 부르는 이름 — 칸의 label, 칸이 없는 것(reads)은 품목 표·읽는 법의 첫 마디. */
  function agentLabel(kind, key) {
    const f = (FIELDS[kind] || []).find((x) => x.key === key);
    if (f) return f.label;
    const r = (RECIPE.purposes[kind]?.reads || []).find((x) => x.key === key);
    return r ? String(r.read || '').split(/[.—(]/)[0].trim() || key : key;
  }

  function onAgentKey(e) {
    // 한글은 조합 중에 Enter 가 한 번 더 온다 — 조합이 끝난 Enter 만 받는다. Shift+Enter 는 줄바꿈이다.
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    runAgent();
  }

  function manualWork() {
    return {
      // 새 자문은 기억해 둔 과제(마지막에 누른 과제 — 정해진 카드에서 누른 것도)로 시작해 바로 고정이다(projectFixed).
      ...(st.kind === 'consult' ? { card: newCard(consultWorks()) } : slotFor(st.kind)),
      draft: blankDraft(st.kind, { me: me() }), notes: [], touched: [], project: defaultProject(null), title: null, body: null, files: [],
      text: '', source: { label: '직접 입력', from: '', via: '', summary: '' },
    };
  }

  /**
   * 구독 칸(구매 갈래 — gmsubbox.js)에서 구독 줄·환율을 고쳤다 — 품목 표·합계·품목 요지·구매처·요약을 구독 줄로 다시 셈하고(src/gongmun.js subscribeAuto — 사용자가 고친 칸은 둔다)
   * 바뀐 칸·품목 표·한도·결재선·공문을 다시 그린다. 요금표만 바꿨을 때(셈이 그대로)도 초안은 남긴다.
   */
  function onSubsChange(w) {
    const got = subscribeAuto(w.draft, { touched: w.touched || [] });
    w.draft = got.draft;
    saveWork();
    if (w !== cur()) return;
    for (const key of got.changed) syncField(key);
    paintItems(w);
    paintLive();
    paintSubMenu();
    syncSubShots(w);
  }

  let shotRun = 0;
  /**
   * 구독 줄의 서비스에 맞춰 요금제 화면을 첨부에 넣고 뺀다(2026-12-23 사용자 지정: "플랜도 캡쳐해서 갖어와서 첨부로 넣어줘야지 … 기본적으로 플랜에 대한 캡쳐를 가지고 있어야지").
   * 서비스마다의 요금제 화면(src/gmsubshots.js — 받은 것이 있으면 그것, 없으면 확장에 든 기본)을 초안의 파일에 '첨부로만'(읽기에 보내지 않는다) 두고, 첨부 목록의
   * '요금제 화면'(attach_rules.yaml parts 의 plan) 한 줄로 묶는다. 줄에서 빠진 서비스의 것은 뺀다. 사용자가 넣은 파일은 건드리지 않는다 — 같은 이름이 이미 있으면 그것을 쓴다.
   * 구독 줄·요금제 화면이 바뀔 때와 문서를 읽은 뒤(읽기가 첨부 종류를 다시 정한다), 패널을 열 때 부른다. 비교작성 탭은 파일을 갖지 않으니 하지 않는다.
   */
  async function syncSubShots(w = cur()) {
    const kind = KIND_ORDER.find((k) => SUB_KINDS.has(k) && st.work[k] === w);
    if (!w || !kind || st.compareTab) return;
    const run = ++shotRun;
    await loadFiles(kind, w);
    const got = [];
    for (const service of servicesIn(w.draft.subs)) {
      const shot = await subShots.get(service).catch(() => null);
      if (shot?.files?.length) got.push({ key: serviceKey(service), files: shot.files });
    }
    if (run !== shotRun || st.work[kind] !== w) return;
    const files = w.files || [];
    const mine = files.filter((f) => !f.sub);
    // 사용자가 넣은 것과 이름이나 내용이 같은 화면은 다시 넣지 않는다(방금 읽힌 캡처가 그 서비스의 요금제 화면이 된 경우 · 한 PDF 가 여러 서비스의 화면인 경우).
    const taken = new Set(mine.map((f) => f.name));
    const seen = new Set(mine.map((f) => f.dataUrl));
    // 넣은 문서가 곧 그 서비스의 요금제 화면이면 그 파일이 요금제 화면이다 — 견적서로 적히거나 첨부에서 빠지지 않게.
    const own = new Set();
    const next = [...mine];
    for (const { key, files: shots } of got) {
      for (const f of shots) {
        const given = mine.find((m) => m.dataUrl && m.dataUrl === f.dataUrl);
        if (given) own.add(given.name);
        if (taken.has(f.name) || seen.has(f.dataUrl)) continue;
        taken.add(f.name);
        seen.add(f.dataUrl);
        next.push({ ...f, sub: key, attachOnly: true });
      }
    }
    const subs = new Set([...own, ...next.filter((f) => f.sub).map((f) => f.name)]);
    const parts = [...(w.parts || []).filter((p) => p?.kind !== SHOT_PART && !subs.has(p?.file)), ...[...subs].map((file) => ({ file, kind: SHOT_PART }))];
    const same = next.length === files.length && next.every((f, i) => f.name === files[i].name && f.sub === files[i].sub && f.dataUrl === files[i].dataUrl);
    const attach = attachFor(kind, w, next, parts);
    if (same && JSON.stringify(parts) === JSON.stringify(w.parts || []) && JSON.stringify(attach) === JSON.stringify(w.draft.attach || [])) return;
    if (!same) w.files = next;
    w.parts = parts;
    w.draft = { ...w.draft, attach };
    saveWork();
    if (kind !== st.kind) return;
    // 구독 칸은 다시 그리지 않는다 — 적는 중인 칸의 초점을 뺏지 않게, 첨부 줄·공문·넣는 곳만.
    paintSource();
    paintLive();
    paintIntake();
  }

  /**
   * 구독 품의로 쓴다(갈래 줄 아래의 `구독` 메뉴 · 넣는 곳의 `구독 품의 쓰기`) — 빈 초안을 세우고(문서 없이 쓰기) 작성 내용 탭의 구독 칸을 펴 첫 줄을 세운다.
   * 견적서로 읽은 품목이 있는 초안이면 칸만 편다 — 첫 줄을 세우면 품목 표가 구독 줄을 따라가며 읽은 품목이 지워진다(subscribeAuto). 줄은 사용자가 `＋ 구독 줄` 로 더한다.
   */
  function startSubscribe() {
    if (!SUB_KINDS.has(st.kind) || st.busy) return;
    if (!cur()) startManual();
    const w = cur();
    if (!w) return;
    selectView('draft');
    if (!w.draft.subs?.length && w.draft.items?.length) subBox.open();
    else subBox.start();
    el.subs.scrollIntoView?.({ block: 'center' });
  }

  /** 문서 없이 쓴다 — Claude 가 없거나 문서가 없을 때. */
  function startManual() {
    if (cur()) return;
    if (st.kind === 'consult') return chooseConsult('');
    st.view = { ...st.view, tab: 'draft', evidenceOpen: true, workspaceOpen: true };
    saveView();
    st.work[st.kind] = manualWork();
    saveWork();
    renderFields();
    paintDraft({ fold: true });
    paintIntake();
    (!el.readView.hidden && foldedNeeds(cur()) ? el.moreFields : el.fields).querySelector('input, textarea')?.focus();
  }

  /* ---------------------------------------------------------- 초안 카드(자문 밖의 갈래) */

  /** 읽기·캡처·사유 쓰기·공문 작성이 도는 동안에는 초안 카드를 바꾸지 않는다 — 끝난 결과가 다른 카드에 앉지 않게. */
  const draftsBusy = () => st.busy || st.capturing || st.reasonBusy || st.writing;
  const BUSY_DRAFT = '진행 중인 작업이 끝난 뒤 초안 카드를 바꿔 주세요.';

  /** 작업을 그 갈래의 고른 초안으로 둔다 — 고르고 있던 다른 초안은 카드로 돌려 두고, 열쇠가 같은 것은 갈아 끼운다. */
  function placeDraft(kind, w) {
    const key = draftKey(w, kind);
    const was = st.work[kind];
    const rest = [...(was && was !== w && draftKey(was, kind) !== key ? [was] : []), ...parkedOf(kind).filter((x) => x !== w && draftKey(x, kind) !== key)];
    st.work[kind] = w;
    if (rest.length) st.parked[kind] = rest;
    else delete st.parked[kind];
  }

  /** 카드에 적을 것 — 무엇(그 갈래의 첫 칸: 품목 요지·교육명·출장지 …) · 과제 · 구독 줄 수 · 금액 · 읽은 문서. 만든 차례대로 서서 오가도 자리가 바뀌지 않는다. */
  function draftCardsView() {
    const k = st.kind;
    if (k === 'consult' || !st.loaded) return null;
    const list = draftsOf(k).slice().sort((a, b) => (a.no || 1) - (b.no || 1));
    if (!list.length) return null;
    const first = (FIELDS[k] || [])[0];
    const money = (FIELDS[k] || []).find((f) => f.type === 'money');
    return {
      label: KINDS[k].label, busy: draftsBusy(), adding: !st.work[k],
      cards: list.map((w) => {
        const what = String(w.draft?.[first?.key] ?? '').trim();
        const subs = SUB_KINDS.has(k) ? (w.draft?.subs || []).length : 0;
        const amount = money ? moneyOf(w.draft?.[money.key]) : null;
        const p = projectOf(w, k);
        const read = w.source?.label && w.source.label !== '직접 입력' ? w.source.label : '';
        return {
          key: draftKey(w, k), title: what || `새 ${KINDS[k].label}`, active: w === st.work[k],
          meta: [p ? p.alias || p.name : '', subs ? `구독 ${subs}줄` : '', amount != null ? won(amount) : '', read].filter(Boolean).join(' · '),
        };
      }),
    };
  }

  const draftCards = createDraftCards({
    box: $('gmDraftCards') || document.createElement('section'), escapeHtml,
    select: (key) => chooseDraft(key), add: () => newDraft(), remove: (key) => removeDraft(key),
  });

  function paintDraftCards() {
    draftCards.paint(draftCardsView());
    paintKindDrafts();
  }

  /** 쓰던 초안에서 떠난다 — 쓰던 칸의 초점·에이전트 칸·상태 줄을 비운다. */
  function leaveDraft() {
    if (el.workspace.contains(document.activeElement)) document.activeElement.blur();
    el.agentInput.value = '';
    el.agentInput.style.height = '';
    delete st.blocked[st.kind];
    setStatus('');
  }

  /** 다른 초안 카드로 간다 — 쓰던 것은 카드로 남는다. 그 초안의 읽은 파일은 이때 보관함에서 읽는다. */
  async function chooseDraft(key) {
    const k = st.kind;
    if (k === 'consult') return undefined;
    if (draftsBusy()) return setStatus(BUSY_DRAFT);
    const next = parkedOf(k).find((w) => draftKey(w, k) === key);
    if (!next) return undefined;
    await loadFiles(k, next);
    if (st.kind !== k || !parkedOf(k).includes(next) || draftsBusy()) return undefined;
    leaveDraft();
    placeDraft(k, next);
    st.view.workspaceOpen = true;
    saveView();
    renderFields();
    paintDraft();
    paintIntake();
    paintTplPreview();
    saveWork();
    flushWork();
    if (SUB_KINDS.has(k) && next.draft.subs?.length) syncSubShots(next);
    return undefined;
  }

  /**
   * `＋ 새 초안` — 쓰던 초안을 카드로 두고 넣는 곳을 다시 세운다(문서 넣기 · 문서 없이 쓰기 · 구독 품의 쓰기). 거기서 시작한 것이 새 카드가 된다
   * (2026-12-24 사용자 지정: "구매구독이라면 이것도 카드를 두고 2개 이상 동시에 만들수도 있으면 좋겠어").
   */
  function newDraft() {
    const k = st.kind;
    if (k === 'consult' || !st.work[k]) return undefined;
    if (draftsBusy()) return setStatus(BUSY_DRAFT);
    if (draftsOf(k).length >= DRAFT_MAX) return setStatus(`초안은 ${DRAFT_MAX}개까지 둡니다 — 다 쓴 것을 삭제하세요.`);
    leaveDraft();
    st.parked[k] = [st.work[k], ...parkedOf(k)];
    delete st.work[k];
    st.view = { ...st.view, tab: 'draft', evidenceOpen: true, workspaceOpen: true };
    saveView();
    saveWork();
    flushWork();
    renderFields();
    paintDraft();
    paintIntake();
    setStatus(st.compareTab ? `새 ${KINDS[k].label} 초안 — 문서 없이 쓰기로 시작하세요(문서는 사이드패널에서 넣습니다). 쓰던 초안은 위 카드에 있습니다.`
      : `새 ${KINDS[k].label} 초안 — 문서를 넣거나 문서 없이 쓰기로 시작하세요. 쓰던 초안은 위 카드에 있습니다.`);
    if (!el.manual.hidden) el.manual.focus();
    return undefined;
  }

  /**
   * 카드의 `삭제`(두 번 눌러 — gmdraftcards.js) — 그 초안과 읽은 파일·오린 견적서를 지운다(2026-12-24 사용자 지정: "작성하던 내용도 '정리' 삭제/취소?").
   * 고르고 있던 것을 지웠으면 남은 카드 가운데 맨 앞의 것으로 간다(없으면 넣는 곳이 선다). 연 공문 창·전자결재의 문서는 건드리지 않는다 — 그것은 공문 이력의 삭제다.
   */
  async function removeDraft(key) {
    const k = st.kind;
    if (k === 'consult') return undefined;
    if (draftsBusy()) return setStatus(BUSY_DRAFT);
    const w = draftsOf(k).find((x) => draftKey(x, k) === key);
    if (!w) return undefined;
    const active = w === st.work[k];
    const next = active ? parkedOf(k).slice().sort((a, b) => (a.no || 1) - (b.no || 1))[0] || null : null;
    if (next) {
      await loadFiles(k, next);
      if (st.kind !== k || st.work[k] !== w || !parkedOf(k).includes(next) || draftsBusy()) return undefined;
    }
    if (active) {
      leaveDraft();
      delete st.work[k];
      if (next) placeDraft(k, next);
      else st.view = { ...st.view, tab: 'draft', evidenceOpen: true, workspaceOpen: true };
      saveView();
    } else {
      const rest = parkedOf(k).filter((x) => x !== w);
      if (rest.length) st.parked[k] = rest;
      else delete st.parked[k];
    }
    dropDraftFiles(key);
    writeResults.delete(key);
    saveWork();
    flushWork();
    if (active) {
      renderFields();
      paintDraft();
      paintTplPreview();
    }
    paintIntake();
    setStatus(`${KINDS[k].label} 초안을 지웠습니다${next ? ' — 남은 초안으로 왔습니다' : ''}.`);
    logEvent('gongmun', true, `${KINDS[k].title} 초안 삭제`);
    if (next && SUB_KINDS.has(k) && next.draft.subs?.length) syncSubShots(next);
    return undefined;
  }

  function consultBusy() {
    return st.busy || st.capturing || st.reasonBusy || st.writing || consultBox.isBusy() || mailBox.state.sending;
  }

  function personalSyncReady() {
    const active = document.activeElement;
    // 다른 창에서 작업할 때 패널의 마지막 입력 칸은 activeElement로 남는다. 미저장·파일 처리 검사는 계속 적용한다.
    const editing = st.kind === 'consult' && document.hasFocus() && el.root.contains(active) && /^(INPUT|TEXTAREA|SELECT)$/.test(active?.tagName);
    return !editing && !st.dirty && !consultBusy() && !fileReads && !fileWrites.size && mailBox.personalSyncReady();
  }

  function resetCardView() {
    if (el.workspace.contains(document.activeElement)) document.activeElement.blur();
    el.agentInput.value = '';
    el.agentInput.style.height = '';
    delete st.blocked.consult;
    setStatus('');
  }

  // 맨 앞이 선택한 카드다. 목록은 생성 번호순이므로 카드를 오가도 화면에서 위치가 바뀌지 않는다.
  // make 는 새 카드의 작업을 짓는 함수다(위원 추가 카드) — 없으면 빈 카드.
  async function chooseConsult(id, remove = false, make = manualWork) {
    if (st.kind !== 'consult' || st.compareTab || (remove ? id !== cardId() : id && id === cardId())) return;
    if (consultBusy()) return setStatus('진행 중인 작업이 끝난 뒤 자문 카드를 변경해 주세요.');
    const before = cur();
    const all = consultWorks();
    const next = remove ? all[1] : id ? all.find(w => w.card.id === id) : make();
    if (!remove && !next) return;
    if (next && !next.files) {
      await loadFiles('consult', next);
      if (st.kind !== 'consult' || cur() !== before || consultBusy()) return;
    }
    if (remove) {
      await mailBox.flush();
      let saved;
      try {
        saved = await chrome.storage.local.get([DELETED_CARDS, MAIL_KEY]);
      } catch (err) {
        return setStatus('카드 저장소를 읽지 못해 삭제하지 않았습니다. ' + err.message, 'error');
      }
      if (st.kind !== 'consult' || cur() !== before || consultBusy()) return;
      rememberDeleted(saved[DELETED_CARDS]);
      const mail = { ...saved[MAIL_KEY] };
      delete mail[id];
      saveWork();
      if (!await flushWork({ id, mail })) return;
      rememberDeleted([id]);
      writeFiles(id, null);
    }
    resetCardView();
    setConsults(next ? [next, ...all.filter(w => w !== next && (!remove || w !== before))] : []);
    if (!id || !next) {
      st.view.tab = make === manualWork ? 'draft' : 'experts';
      st.view.evidenceOpen = true;
    }
    st.view.workspaceOpen = true;
    saveView();
    renderFields();
    paintDraft({ fold: !id && make === manualWork });
    paintIntake();
    paintTplPreview();
    if (!remove) {
      saveWork();
      mailBox.flush();
      flushWork();
    }
    if (!id && make === manualWork) $('gmF_subject')?.focus();
    if (remove && st.kind === 'consult' && cur() === (next || null)) {
      (el.root.querySelector('.gm-card-pick[aria-pressed="true"]') || $('gmCardNew')).focus();
    }
  }

  /**
   * 위원 추가 카드 — 고른 카드와 같은 내용으로 자문위원만 비운 카드를 하나 더 만들어 연다(2026-12-17 사용자 지정: "같은 내용으로 자문위원을 추가 공문을 추가 작성하는 기능을
   * 넣어줘. 자문카드를 추가로 생성하면 될거 같은데"). 앞 카드의 위원·메일·공문은 그대로다(무엇을 잇는지는 src/consult.js addExpertsWork).
   */
  async function addExpertsCard(label) {
    const from = cur();
    if (!from || st.compareTab) return;
    if (!consultBusy() && !from.files) await loadFiles('consult', from);
    if (cur() !== from) return;
    const names = consultWorks().map((w) => w.card.name);
    await chooseConsult('', false, () => {
      const w = addExpertsWork(from, { ...newCard(consultWorks(), from.card), name: addedName(label, names) }, { title: label });
      w.draft.attach = attachOf('consult', w.files, null, null, w.consult);
      return w;
    });
    const w = cur();
    if (w === from) return;
    const have = new Set(w.files.map((f) => f.name));
    const lost = new Set(w.consult.files.map((f) => f.src).filter((src) => !have.has(src)));
    const edited = (from.stage === 'after' ? from.otherDoc?.body : from.body) != null;
    setStatus('같은 내용으로 카드를 만들었습니다. 추가할 자문위원을 넣으면 메일과 공문을 따로 씁니다 — 공문에는 원 자문에 추가로 참여한다고 적습니다.'
      + (edited ? ' 앞 카드에서 직접 고친 공문 본문은 위원 명단이 들어 있어 가져오지 않았습니다.' : '')
      + (lost.size ? ` 자문 파일 ${lost.size}개는 앞 카드에 남아 있지 않아 다시 넣어야 합니다.` : ''));
    el.experts.querySelector('[data-act="add-expert"]')?.focus();
  }

  /**
   * 메일 탭의 완료 — 그 메일들이 나온 자문 카드의 파일(보고서·의견서 양식·경량 PDF)을 지운다(2026-12-16 사용자 지정: "'완료' 하면 다운받고 생성한 모든 파일을 삭제").
   * done·open 은 완료하는 메일과 아직 진행 중인 메일들의 배정. 카드가 하나로 정해지고 그 카드의 다른 메일이 남지 않았을 때만 지운다. 적은 내용과 파일 목록은 남아
   * 자문 파일 탭에 "파일이 남아 있지 않습니다" 로 선다. → { files: 지운 수, waiting: 진행 중인 메일 수, unmatched: 카드를 못 찾은 메일 수 }
   */
  /**
   * 메일 탭의 자문 서류 송부(2026-12-19 사용자 지정: "행정 담당자에게 보낸 공문과 함께 보낼 수 있도록 해줘")가 묻는다 — 보낸 메일의 배정(위원 주소 · 맡은 문건)과 같은
   * 자문 카드가 꼭 하나면 그 카드의 이름·과제(이름)·공문 기록(자문 전/후 — at·docNo). 아니면 { count } 만(없거나 여럿 — 받는 사람은 사람이 고른다). 읽기만 한다.
   * 카드 찾기는 clearConsultFiles 와 같은 길(열려 있으면 메모리, 아니면 저장소의 카드).
   */
  async function consultCardOf(assignments, { roster = false } = {}) {
    const kept = st.loaded ? null : (await chrome.storage.local.get(DRAFT_KEY))?.[DRAFT_KEY] || {};
    const works = kept ? savedConsults(kept) : consultWorks();
    const hit = works.filter((w) => sameAssignments(assignments, w.draft.cases, w.consult));
    if (hit.length !== 1) return { count: hit.length };
    const w = hit[0];
    const card = { count: 1, id: String(w.card?.id ?? ''), name: cardTitle(w), project: String(w.project || ''), docs: docsForAssignments(w, assignments) };
    return roster ? { ...card, ...rosterOf(w) } : card;
  }
  /** 개별 위원 메일을 열어도 과거 품의와 대조할 때는 카드 전체의 안건과 위원을 쓴다. */
  function rosterOf(w) {
    const people = expertsOf(w);
    const addresses = [...new Set(people.flatMap(p => addrsOf(p.email).list))];
    return {
      names: [...new Set(people.map(p => String(p.name || '').trim()).filter(Boolean))],
      assignments: consultMailAssignments(addresses, w.draft.cases, w.consult),
    };
  }

  /** 메일 탭에서 고른 공문을 그 자문 카드에 적는다(2026-12-24). 일부 위원만 공문을 쓴 카드면 그 메일의 위원에게만. */
  async function linkConsultDoc(id, assignments, stage, rec) {
    const kept = st.loaded ? null : (await chrome.storage.local.get(DRAFT_KEY))?.[DRAFT_KEY] || {};
    const works = kept ? [kept.consult, ...(kept.consultOthers || [])].filter(Boolean) : consultWorks();
    const w = works.find((x) => (x.card?.id ?? 'consult') === id);
    if (!w) throw new Error('자문 카드를 찾지 못했습니다.');
    w.card ||= { id };
    const addresses = new Set(assignments.map((a) => a.address.toLowerCase()));
    const members = w.partialDocs ? sourcePeople(w).filter((p) => addrsOf(p.expert.email).list.some((a) => addresses.has(a.toLowerCase()))) : [];
    recordConsultDoc({ work: w, full: !w.partialDocs, members }, stage, rec);
    if (kept) await chrome.storage.local.set({ [DRAFT_KEY]: { ...kept, by: 'mail' } });
    else {
      shareDocs(w.card);
      saveWork();
      if (await flushWork() === false) throw new Error('자문 카드를 저장하지 못했습니다.');
      paintCards();
    }
    await readConsultGroups();
  }

  // 메일 탭부터 열어도 먼저 저장된 발송 이력과 라운드를 쓴다. 초안 전체를 메일 탭에 넘기지 않는다.
  let roundOf = () => 0;
  let seriesOf = () => '';
  let docCardOf = () => null;
  async function savedConsultMail() {
    const saved = await chrome.storage.local.get([DRAFT_KEY, MAIL_KEY, DELETED_CARDS, CLOUD_CHECKPOINT]);
    const deleted = new Set([...(saved[DELETED_CARDS] || []), ...(saved[CLOUD_CHECKPOINT]?.deletedCards || [])]);
    const works = savedConsults(saved[DRAFT_KEY] || {}).filter(w => !deleted.has(w.card.id));
    restoreCardRounds(works);
    return { works, slots: saved[MAIL_KEY] };
  }
  async function readConsultGroups() {
    const { works, slots } = await savedConsultMail();
    const groups = consultMailGroups(works, slots);
    roundOf = groups.roundOf;
    seriesOf = groups.seriesOf;
    docCardOf = (it) => {
      const w = groups.workOf(it);
      if (!w) return null;
      const taken = works.filter((x) => x !== w).flatMap((x) => [x.card.docs, ...Object.values(x.partialDocs || {})]).flatMap((d) => [d?.before?.docNo, d?.after?.docNo]).filter(Boolean);
      return { id: w.card.id, project: String(w.project || ''), docs: docsForAssignments(w, it.consult.assignments || []), taken, ...rosterOf(w) };
    };
    return groups.groupOf;
  }
  /** 카드마다 보낸 자문 메일 — 메일 탭이 추적 등록이 빠진 것을 찾아 채운다. */
  async function readConsultSends() {
    const { works, slots } = await savedConsultMail();
    return consultSends(works, slots, (w, to) => consultMailAssignments(to, w.draft.cases, w.consult));
  }

  async function clearConsultFiles(done, open = []) {
    const kept = st.loaded ? null : (await chrome.storage.local.get(DRAFT_KEY))?.[DRAFT_KEY] || {};
    const works = kept ? savedConsults(kept) : consultWorks();
    const of = (w) => (a) => sameAssignments(a, w.draft.cases, w.consult);
    const out = { files: 0, waiting: 0, unmatched: 0 };
    const targets = new Set();
    for (const a of done) {
      const hit = works.filter((w) => of(w)(a));
      if (hit.length === 1) targets.add(hit[0]);
      else out.unmatched++;
    }
    const ready = [];
    for (const w of targets) {
      const waiting = open.filter(of(w)).length;
      if (waiting) out.waiting += waiting;
      else ready.push(w);
    }
    if (!kept && ready.includes(st.work.consult) && consultBusy()) throw new Error('자문 카드에서 진행 중인 작업이 끝난 뒤 다시 눌러 주세요.');
    for (const w of ready) {
      const id = w.card.id;
      await fileWrites.get(id);
      const count = (w.files || (await filesBackend.get(id))?.files || []).length;
      if (kept) {
        for (const x of [kept.consult, ...(kept.consultOthers || [])]) if (x && (x.card?.id ?? 'consult') === id) x.hasFiles = false;
        await chrome.storage.local.set({ [DRAFT_KEY]: { ...kept, by: 'mail' } });
      } else {
        Object.assign(w, { files: [], cut: null, hasFiles: false });
        delete st.filed[id];
        saveWork();
        if (await flushWork() === false) throw new Error('자문 카드를 저장하지 못했습니다.');
      }
      await filesBackend.delete(id);
      out.files += count;
      if (!kept && st.kind === 'consult' && w === cur()) {
        paintDraft();
        paintIntake();
      }
    }
    return out;
  }

  function resetWork() {
    if (st.kind === 'consult') return;
    // 고른 초안만 비운다 — 카드로 둔 다른 초안은 그대로다. 읽은 파일도 그 자리에서 지운다(다음 초안이 그 자리를 물려받지 않게).
    if (cur()) dropDraftFiles(draftKey(cur(), st.kind));
    delete st.work[st.kind];
    delete st.blocked[st.kind];
    st.view = { ...st.view, tab: 'draft', evidenceOpen: true, workspaceOpen: true };
    saveView();
    saveWork();
    setStatus('');
    renderFields();
    paintDraft();
    paintIntake();
  }

  const hasFiles = (e) => !!e.dataTransfer?.types?.includes('Files');

  /**
   * 파일을 탭 위로 끌고 왔을 때. 근태 패널이 창에 걸어 둔 가드(엉뚱한 곳에 놓으면 막는다)까지 가지 않게 여기서 멈춘다 —
   * 이 탭은 어디에 놓아도 문서 넣는 곳으로 받는다.
   */
  function onDrag(e) {
    if (!hasFiles(e) && !dropReady(e.dataTransfer?.types)) return;
    e.preventDefault();
    e.stopPropagation();
    // 비교작성 탭은 문서를 읽지 않는다(읽은 파일은 사이드패널에만 있다) — 놓아도 받지 않는다. 에이전트(공문 검색)에서도 넣을 곳이 없다.
    const can = !st.busy && !st.compareTab && !agentOn();
    e.dataTransfer.dropEffect = can ? 'copy' : 'none';
    if (e.type === 'dragleave') {
      if (!el.root.contains(e.relatedTarget)) el.intake.classList.remove('over');
      return;
    }
    el.intake.classList.toggle('over', can);
  }

  function onDrop(e) {
    const mail = !hasFiles(e) && dropReady(e.dataTransfer?.types);
    if (!hasFiles(e) && !mail) return;
    e.preventDefault();
    e.stopPropagation();
    el.intake.classList.remove('over');
    if (st.compareTab || agentOn()) return;
    // 끌어 놓은 것은 이 처리기 안에서만 읽힌다 — await 앞에서 읽어 둔다(parseDrop).
    if (mail) return void dropMail(parseDrop(e.dataTransfer));
    intake({ files: [...e.dataTransfer.files] });
  }

  /**
   * 메일 첨부를 끌어 놓았을 때(2026-10-15 사용자 지정: "메일에서 첨부 파일 목록을 인식하고 드래그 해서 갖어올 수도 있나") — Outlook 첨부
   * 카드면 그 메일 탭에서 그 파일을, 내려받기 링크면 그 주소의 파일을 가져와(src/mailgrab.js 의 grabDropped) 원본 첨부로 넣는다(intake 의
   * originals — 파일 그대로 첨부하고, 그림·PDF 는 읽고 문서 파일은 글자를 뽑는다). Outlook 카드가 다른 출처(메일 탭 → 패널)로 건너올 때
   * 첨부 정보가 실리는지는 아직 실제로 끌어 보지 못했다 — 실리지 않으면 알아보지 못했다고 말하고 캡처 단추를 권한다.
   */
  async function dropMail(drop) {
    if (st.busy || st.capturing) return undefined;
    const target = cardId();
    if (!drop) return setStatus('끌어 놓은 것에서 첨부를 알아보지 못했습니다 — 메일을 연 탭에서 캡처의 전체(메일과 첨부)나 부분(첨부 파일 누르기)으로 가져오세요.', 'error');
    st.capturing = true;
    paintIntake();
    setStatus(drop.kind === 'outlook' ? `끌어 온 첨부 파일 ${drop.items.length}개를 메일에서 가져오는 중입니다…` : '끌어 온 링크의 파일을 가져오는 중입니다…');
    let got = null;
    try {
      got = await grabDropped(drop, { onStatus: (text) => { if (text) setStatus(text); } });
      logEvent('gongmun', !!got.files.length, `첨부 끌어 넣기 · ${got.files.map((f) => f.name).join(', ') || '없음'}${got.failed.length ? ` · 못 가져옴 ${got.failed.length}개` : ''}`);
    } catch (err) {
      setStatus(err.message, 'error');
      logEvent('gongmun', false, `첨부 끌어 넣기 실패 · ${err.message}`);
    } finally {
      st.capturing = false;
      paintIntake();
    }
    if (!got || target !== cardId()) return undefined;
    const notes = got.failed.map((f) => `가져오지 못한 첨부 파일 — ${f.name}: ${f.why}`);
    if (!got.files.length) return setStatus(notes.join(' · ') || '가져온 첨부 파일이 없습니다.', 'error');
    return intake({ originals: got.files, notes });
  }

  /**
   * 붙여넣기(Ctrl+V). 탭이 보일 때 클립보드에 파일(캡처한 화면·복사한 파일)이 있으면 읽는다. 글은 글 칸 밖에서 붙여 넣었을 때만
   * 문서로 읽는다(쇼핑몰 화면의 글, 자문위원 이력·명단을 복사해 온 것) — 칸 안의 붙여넣기는 그대로 간다.
   * 2026-12-14 사용자 지정("여기 이력 복사해서 붙여 넣기도 되도록 해줘") — 두 군데서 글이 조용히 버려졌다:
   *  - 상자를 눌러 파일 고르기를 닫으면 초점이 숨은 파일 칸에, 과제 칩을 누르면 라디오에 남는다 — 글을 받지 않는 칸이니 글 칸으로 보지 않는다(typingIn).
   *  - 엑셀·워드에서 복사한 표·글에는 그 그림이 이름 없이(image.png) 딸려 온다 — 글이 함께 있으면 그림이 아니라 글이다(clipShot).
   *    그때 글 칸 안이면 여느 붙여넣기(글)로 둔다. 캡처한 화면은 글이 없고, 복사한 파일은 제 이름이 있어 그대로 파일로 읽는다.
   */
  function onPaste(e) {
    if (el.root.classList.contains('hidden') || st.compareTab || agentOn()) return;
    // 자문위원·자문 파일 탭이 보이면 그 탭이 먼저 받는다 — 명단·이력 글은 자문위원으로, 파일은 그 탭의 파일로(gmconsultbox.js onPaste).
    if (consultBox.onPaste(e)) return;
    const files = [...(e.clipboardData?.files || [])];
    const text = (e.clipboardData?.getData('text/plain') || '').trim();
    if (files.length && !(text && files.every(clipShot))) {
      e.preventDefault();
      intake({ files });
      return;
    }
    if (!text || typingIn(e.target)) return;
    e.preventDefault();
    intake({ text });
  }

  /** 클립보드의 그림인가 — 크롬은 이름 없는 그림을 image.png 로 준다(namedPaste 와 같은 꼴). 탐색기에서 복사한 파일은 제 이름이 있다. */
  const clipShot = (f) => /^image\.[a-z0-9]+$/i.test(f?.name || '');
  /** 글을 받지 않는 input — 초점이 여기 있어도 붙여 넣은 글은 문서로 읽는다(onPaste). */
  const NOT_TEXT = new Set(['file', 'radio', 'checkbox', 'button', 'submit', 'reset', 'image', 'range', 'color']);
  /** 붙여넣기가 글을 받는 칸에서 일어났는가 — 글 상자·고칠 수 있는 칸·글 input. */
  function typingIn(target) {
    if (!(target instanceof Element)) return false;
    if (target.closest('textarea, [contenteditable="true"]')) return true;
    const input = target.closest('input');
    return !!input && !NOT_TEXT.has(input.type);
  }

  /* ---------------------------------------------------------- 초안 */

  /**
   * 작업 카드의 읽은 내용 탭(출처·오린 견적서·품목·읽은 칸)과 작성 내용 탭(과제·용도·사유·에이전트·결재선)을 함께 그린다.
   * fold 는 새 초안을 그릴 때다 — 읽은 칸에 채울 것이 남았거나(문서 없이 쓰기·합계를 못 읽음) 한도에 걸렸으면 읽은 내용 탭을 열고
   * (비교작성이면 이미 오른쪽에 있다), 아니면 작성 내용 탭으로 간다. 오린 견적서의 단추처럼 탭 안에서 다시 그릴 때는 그대로 둔다.
   * reveal 은 문서를 읽은 뒤다 — 읽은 내용 탭을 열었으면 접힌 몸통을 편다.
   */
  function paintDraft({ fold = false, reveal = false } = {}) {
    const w = cur();
    if (!w) merged = mergePicker.update([], {});
    if (!st.writing && writeKey !== docKey()) paintWrite();
    if (tplShown && tplShown !== tplKey()) paintTpl();
    const show = !!w;
    el.draft.classList.toggle('hidden', !show);
    el.readView.classList.toggle('hidden', !show);
    el.reset.hidden = !show || st.kind === 'consult';
    if (!show) paintCards();
    // 비교작성 탭에 초안이 없으면(아직 안 읽었거나 사이드패널에서 비움) 어디서 넣는지 말한다.
    if (st.compareTab && (!show || [NO_DRAFT_TAB, NO_CARD_TAB].includes(el.status.textContent))) setStatus(show ? '' : st.kind === 'consult' ? NO_CARD_TAB : NO_DRAFT_TAB);
    if (!show) {
      el.doc.classList.add('hidden');
      // 초안이 없는 갈래 — 앞 갈래(앞 초안)의 한도 알림·비교견적서 안내가 남지 않게 걷는다(2026-12-24 사용자 지정: "교육으로 갔으면 … 아직 내용은 구매에 머물러 있는거 같음").
      el.limit.classList.add('hidden');
      el.compareQuote.classList.add('hidden');
      paintDraftCards();
      subBox.paint();
      paintCases(null);
      paintView();
      paintCut();
      paintAgent();
      paintProjects();
      paintFeeSum();
      return;
    }
    paintSource();
    paintItems(w);
    subBox.paint();
    if (fold) {
      st.blocked[st.kind] = false;   // 새 초안 — 한도에 걸려 있으면 paintLive 가 다시 읽은 내용 탭으로 간다
      if (foldedNeeds(w)) showRead();
      else if (st.view.tab === 'read') st.view.tab = 'draft';
      saveView();
    }
    if (reveal && st.view.tab === 'read') st.view.workspaceOpen = true;
    paintProjects();
    paintAgent();
    paintLive();
  }

  /** 품목 표 — 레시피 reads 에 items 가 있는 갈래(구매)의 초안에만 있다. 갈래 이름이 아니라 칸으로 본다(새 목적이 품목 표를 두면 그대로 보인다). 구독 줄을 고치면 다시 그린다(onSubsChange). */
  function paintItems(w) {
    const items = Array.isArray(w?.draft.items) ? w.draft.items : [];
    el.items.innerHTML = items.map((it) => {
      const meta = [it.spec, it.qty != null ? `${it.qty.toLocaleString('ko-KR')}${it.unit || ''}` : '', won(it.amount)].filter(Boolean).join(' · ');
      return `<li><span class="gm-item-name">${escapeHtml(it.name)}</span>${meta ? `<span class="gm-item-meta">${escapeHtml(meta)}</span>` : ''}</li>`;
    }).join('');
  }

  /**
   * 자문 내역 탭의 자문 건 표(2026-12-14 사용자 지정: "자문위원 정보를 넣으면 메일이랑 자문내역 공문작성이 추가 되어야지" · "테이블에는 자문 내역, 어떤 보고서
   * 인지 넣어야지?") — 한 건 = 자문위원 한 사람 × 보고서 하나. 줄마다 두 줄(성명·소속 직위·메일 / 자문 내역·대상 보고서·자문료), 머리에 건수와 전체 예산(건별 합 —
   * "자문 금액은 건별 얼마,, 전체 예산 얼마"). 여기서는 보기만 한다 — 표를 짓고 고치는 것은 자문위원·자문 파일 탭이다(같은 날 사용자 지정 — 다른 세션이 잇는다).
   * 표(cases 키)가 있는 초안에만 선다. 칸을 고칠 때마다(paintLive) 다시 그린다 — 건당 자문료가 바뀌면 금액이 따라간다.
   */
  function paintCases(w) {
    const rows = w && Array.isArray(w.draft.cases) ? casesOf(w.draft.cases) : null;
    el.cases.classList.toggle('hidden', !rows);
    if (!rows) {
      el.cases.innerHTML = '';
      return;
    }
    const costs = costsOf(w) || consultBox.calculate(w);
    const { cases: named, total, unit } = costs;
    const terms = consultTerms(w, undefined, undefined, costs);
    const fees = named.map(r => r.fee);
    const same = unit != null;
    const sumText = total != null ? `전체 예산 <b>${escapeHtml(won(total))}</b>${same ? ` <small>건당 ${escapeHtml(won(unit))} × ${named.length}건</small>` : ' <small>건별 합</small>'}`
      : named.length ? `<span class="gm-miss">전체 예산을 셀 수 없습니다 — 자문료 모르는 건 ${fees.filter((f) => f == null).length}개(건당 자문료를 적으면 셉니다)</span>` : '';
    const noMail = [...new Set(named.filter((r) => !r.email).map((r) => r.name))];
    const head = `<div class="gm-cases-head"><strong>자문 건 ${named.length}건</strong>${sumText ? `<span>${sumText}</span>` : ''}</div>`;
    const list = named.length
      ? `<ol class="gm-cases-list">${named.map((r, i) => {
        const who = [r.org, r.title].filter(Boolean).join(' ');
        const fee = r.fee;
        const t = terms?.[i];
        const method = t ? t.method + (t.feeMode === 'grade' ? ` ${t.hours}시간` : '') : '';
        return `<li><div class="gm-case-top"><span class="gm-case-name">${escapeHtml(r.name)}</span>${who ? `<span>${escapeHtml(who)}</span>` : ''}`
          + `<span class="gm-case-mail${r.email ? '' : ' gm-miss'}">${escapeHtml(r.email || '메일 없음')}</span></div>`
          + `<div class="gm-case-sub"><span>${escapeHtml([method, r.topic].filter(Boolean).join(' · ') || '자문 내역 없음')}</span>${r.report ? `<span class="gm-case-report">${escapeHtml(r.report)}</span>` : ''}`
          + `<span class="gm-case-fee">${escapeHtml(fee != null ? won(fee) : '금액 없음')}</span></div></li>`;
      }).join('')}</ol>`
      : '<p class="gm-cases-empty">자문 건이 없습니다 — 자문위원 탭에 명단·이력을 넣고(붙여넣기 · 파일 · ZIP), 자문 파일 탭에 자문 받을 파일을 넣으면 채워집니다</p>';
    const foot = noMail.length && named.length ? `<p class="gm-cases-note">메일 주소가 없는 자문위원 ${noMail.length}명 — ${escapeHtml(noMail.join(' · '))} (자문위원 탭에서 메일 주소를 적거나 메일 탭 받는 사람에 직접 더하세요)</p>` : '';
    const budget = moneyOf(w.draft.fee);
    const difference = total != null && budget != null && budget !== total
      ? `<p class="gm-cases-note">직접 입력한 예산은 ${won(budget)}입니다. 공문과 결재선에는 건별 합계 ${won(total)}을 적용합니다.</p>` : '';
    el.cases.innerHTML = head + difference + list + foot;
  }

  /**
   * 공문작성 탭 본문의 표 미리보기 — 본문의 | 로 시작하는 줄(자문 내용 표)을 전자결재에 들어갈 표 꼴로(src/gongmun.js tableHtml — 본문 칸은 글이라 표가 줄글로 보인다).
   * 표가 없는 본문이면 숨는다. 본문을 고칠 때마다(onDocInput)·다시 만들 때마다(paintDoc) 다시 그린다.
   */
  function paintBodyTables() {
    const blocks = [];
    let rows = [];
    for (const line of [...String(el.body.value || '').split('\n'), '']) {
      if (isTableLine(line)) rows.push(cellsOf(line));
      else if (rows.length) { blocks.push(rows); rows = []; }
    }
    el.bodyTables.hidden = !blocks.length;
    const cases = docWork()?.draft.cases;
    el.bodyTables.innerHTML = blocks.length ? `<div class="gm-label">본문의 표 (미리보기 — 전자결재 본문에 이 꼴로 들어갑니다)</div>${blocks.map((rows) => tableHtml(rows, cases)).join('')}` : '';
  }

  /** 사람이 돌려 둔 종류(compareMarks — { 파일 이름: true 비교견적서 · false 견적서 })를 읽기가 가린 종류(parts)에 얹는다. */
  function markedParts(parts, marks) {
    const m = marks && typeof marks === 'object' ? marks : {};
    const names = Object.keys(m);
    if (!names.length) return parts || [];
    return [...(parts || []).filter((p) => !names.includes(p?.file)), ...names.map((file) => ({ file, kind: m[file] ? COMPARE_PART : 'quote' }))];
  }

  /**
   * 비교견적서 줄(2026-12-23 사용자 지정: "부서 구매 품의는 단일 품목 500만원 이상일 경우 필수로 비교견적을 첨부하도록 해줘") — 품목 하나가 500만원 이상인 구매면 선다
   * (src/gongmun.js compareQuote). 넣지 않았으면 붉은 줄로 넣으라고 하고, 넣었으면 흐린 줄로 무엇이 비교견적서인지 보인다. 넣은 견적서·비교견적서 파일은 칩이다 —
   * 누르면 그 파일이 비교견적서 ↔ 견적서로 돈다(읽기가 두 업체의 견적서를 모두 견적서로 가렸을 때 · onCompareQuoteClick). 오린 견적서 그림은 칩이 아니다.
   */
  function paintCompareQuote(w) {
    const need = w ? compareQuote(st.kind, w.draft) : null;
    // 넣는 곳의 말도 따라간다 — 금액을 고쳐 비교견적서가 들게 되면 그것을 넣으라고 한다(paintIntake 는 칸을 고칠 때마다 돌지 않는다).
    if (w && !st.busy && !st.capturing) el.dropLead.title = el.dropLead.textContent = moreLead(st.kind, w.draft.attach, w.draft);
    el.compareQuote.classList.toggle('hidden', !need);
    el.compareQuote.classList.toggle('warn', !!need?.attached);
    if (!need) {
      el.compareQuote.innerHTML = '';
      return;
    }
    const groups = w.draft.attach || [];
    const cutName = w.cut?.on ? w.cut.name : '';
    const chips = groups.filter((a) => a.label === need.label || a.label === KINDS[st.kind].doc)
      .flatMap((a) => (a.files || []).filter((n) => n !== cutName).map((n) => ({ name: n, on: a.label === need.label })));
    const chip = (c) => `<button type="button" class="ghost small gm-cq-file" data-cq="${escapeHtml(c.name)}" aria-pressed="${c.on}"`
      + ` title="${c.on ? '비교견적서로 첨부합니다 — 누르면 견적서로 되돌립니다' : '누르면 이 파일을 비교견적서로 첨부합니다'}">${escapeHtml(c.name)}</button>`;
    const what = `${need.item ? `「${escapeHtml(need.item)}」 ` : ''}<strong>${won(need.amount)}</strong>`;
    el.compareQuote.innerHTML = (need.attached
      ? `<span><strong>${escapeHtml(need.label)}</strong> 첨부됨 — 품목 ${what}(단일 품목 ${manwon(need.threshold)} 이상).</span>`
      : `<span><strong>${escapeHtml(need.label)}</strong>를 첨부해야 합니다 — 품목 ${what}(단일 품목 ${manwon(need.threshold)} 이상). 다른 업체의 견적서를 넣어 주세요.</span>`)
      + (chips.length && !st.compareTab ? `<span class="gm-cq-files"><span>비교견적서로 첨부할 파일</span>${chips.map(chip).join('')}</span>` : '');
  }

  /** 비교견적서 줄의 파일 칩 — 그 파일을 비교견적서 ↔ 견적서로 돌린다. 누른 것은 초안에 남아(compareMarks) 문서를 더 넣어 다시 읽어도 그대로다. */
  async function onCompareQuoteClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-cq]') : null;
    const kind = st.kind;
    const w = cur();
    if (!btn || !w || st.compareTab) return;
    const file = btn.dataset.cq;
    const on = btn.getAttribute('aria-pressed') !== 'true';
    // 패널을 다시 연 초안은 파일을 아직 불러오지 않았을 수 있다 — 불러온 뒤에 첨부 목록을 다시 묶는다.
    await loadFiles(kind, w);
    if (st.work[kind] !== w) return;
    w.compareMarks = { ...(w.compareMarks || {}), [file]: on };
    w.parts = markedParts(w.parts, { [file]: on });
    if ((w.files || []).some((f) => f.name === file)) w.draft.attach = attachFor(kind, w);
    else {
      // 파일을 이 창이 들고 있지 않으면(남은 것은 이름뿐) 첨부 목록에서 그 이름만 옮긴다.
      const to = on ? compareQuote(kind, w.draft)?.label || KINDS[kind].doc : KINDS[kind].doc;
      const rest = (w.draft.attach || []).map((a) => ({ ...a, files: (a.files || []).filter((n) => n !== file) })).filter((a) => a.files.length || a.label === KINDS[kind].doc);
      const at = rest.findIndex((a) => a.label === to);
      w.draft.attach = at >= 0 ? rest.map((a, i) => (i === at ? { ...a, files: [...a.files, file] } : a)) : [...rest, { label: to, files: [file] }];
    }
    saveWork();
    if (st.kind !== kind) return;
    paintSource();
    paintLive();
    paintIntake();
  }

  /** 읽은 문서의 줄 — 무엇을 읽었는지·첨부가 될 문서·알림, 접힌 머리의 한 줄, 오린 견적서. 첨부가 바뀌면(오린 견적서의 단추) 이것만 다시 그린다. */
  function paintSource() {
    const w = cur();
    if (!w) return;
    const src = w.source || {};
    const head = [src.label, src.from && src.from !== src.label ? src.from : '', VIA_LABEL[src.via] ? `${VIA_LABEL[src.via]}로 읽음` : '']
      .filter(Boolean).map(escapeHtml).join(' · ');
    // 첨부가 될 문서 — 문서 종류마다 한 줄(교육이면 교육 견적서·교육 내용, 오린 견적서면 견적서·강의 내용).
    const attach = (w.draft.attach || []).filter((a) => a.files?.length)
      .map((a) => `${a.label}${a.count ? ` ${a.count}부` : a.files.length > 1 ? ` ${a.files.length}장` : ''}`).join(' · ');
    // 외화 문서의 알림 — 합계를 고쳐 원화가 되었으면 고쳐 달라는 말을 거두고, 적은 값을 원화로 본다고 적는다.
    const notes = (w.notes || []).filter((n) => !(isVatNote(n) && exVat(w.draft))).map((n) => (w.draft.currency === 'KRW' ? n.replace(/합계를 원화로 고쳐 주세요$/, '금액 칸에 적은 값을 원화로 봅니다') : n));
    // 구독 품의 — 읽은 문서는 첨부하지 않는다는 것과 켜는 단추(파일을 든 사이드패널에서만).
    const docs = SUB_KINDS.has(st.kind) && hasSubs(w.draft.subs) && !st.compareTab ? (w.files || []).filter((f) => isReadDoc(f, w.parts)).length : 0;
    const held = docs > 0 && docsHeld(st.kind, w);
    const docsLine = docs ? `<span class="gm-subdocs">읽은 문서 ${docs}개는 ${held ? '첨부하지 않습니다' : '함께 첨부합니다'} <button type="button" class="ghost small" data-subdocs="${held ? 'on' : 'off'}">${held ? '첨부하기' : '빼기'}</button></span>` : '';
    el.source.innerHTML = `<span>${head}</span>${attach ? `<span class="gm-attach">첨부 · ${escapeHtml(attach)}</span>` : ''}${docsLine}`
      + notes.map((n) => `<span class="gm-note">${escapeHtml(n)}</span>`).join('');
    el.viewRead.title = [src.label, attach ? `첨부 ${attach}` : ''].filter(Boolean).join(' · ') || '읽은 문서의 칸·품목·첨부';
    paintCut();
  }

  /**
   * 읽은 칸(접힌 칸)에 채울 것이 남았는가 — 한도에 걸렸거나 품목·합계(교육이면 교육명·교육기간·교육비)가 비었다. 접힌 칸의 이름은 needs(src/gongmun.js)가
   * 부르는 이름 — 레시피 purpose.yaml 의 need 다. 그것이 남았으면 읽은 문서 칸을 펴 둔다.
   */
  function foldedNeeds(w) {
    const draft = outputDraft(w);
    const lim = overLimit(st.kind, draft, costsOf(w));
    const folded = new Set((FIELDS[st.kind] || []).filter((f) => !f.open).map((f) => f.need).filter(Boolean));
    return lim.over || lim.unknown || needs(st.kind, draft, { preset: st.preset, project: projectOf(w), projects: choices(), rank: w.rank || '', setting: w.setting || {} }).some((n) => folded.has(n));
  }

  /**
   * 오린 견적서(구매·교육) — 오린 그림과 어디서 오렸는지. 가격·상품명이 잘렸으면 더 넓게(둘레를 더 넣어 다시 오린다), 마땅치 않으면 원래 장으로
   * (넣은 장 그대로 첨부 — 그러면 가격 부분만으로 돌아가는 단추가 선다).
   */
  function paintCut() {
    const c = CUT_KINDS.has(st.kind) && !docsHeld(st.kind, cur()) ? cur()?.cut : null;
    el.cut.classList.toggle('hidden', !c);
    stashCut();
    if (!c) {
      el.cut.innerHTML = '';
      return;
    }
    const from = [...new Set(c.boxes.map((b) => b.file))].join(', ');
    const doc = escapeHtml(KINDS[st.kind].doc);
    el.cut.innerHTML = c.on
      ? `<div class="gm-cut-head"><strong>${doc}</strong><span>가격과 그 둘레를 오렸습니다 — ${escapeHtml(from)}</span></div>`
        + `<img src="${escapeHtml(c.file.dataUrl)}" alt="오린 견적서 — 가격과 그 둘레" />`
        + '<div class="gm-cut-acts">'
        + `<button type="button" class="ghost small" data-cut="wide" title="가격이나 상품명이 잘렸으면 둘레를 더 넣어 다시 오립니다"${c.pad >= MAX_PAD ? ' disabled' : ''}>더 넓게</button>`
        + '<button type="button" class="ghost small" data-cut="off" title="오리지 않고 넣은 장 그대로 첨부합니다">원래 장으로</button></div>'
      : `<div class="gm-cut-head"><strong>${doc}</strong><span>넣은 장 그대로 첨부합니다</span></div>`
        + `<div class="gm-cut-acts"><button type="button" class="ghost small" data-cut="on" title="가격과 그 둘레만 오린 그림을 ${doc}로 첨부합니다">가격 부분만 첨부</button></div>`;
  }

  /** 오린 견적서의 단추 — 더 넓게·원래 장으로·가격 부분만 첨부. 첨부 목록(본문 ※ 첨부·PDF)이 따라 바뀐다. */
  async function onCutClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-cut]') : null;
    const kind = st.kind;
    const w = cur();
    // 비교작성 탭은 읽은 장(w.files)이 없어 다시 오리지 못한다 — 단추는 숨겨 두었다(sidepanel.css).
    if (!btn || btn.disabled || !w?.cut || st.compareTab) return;
    if (btn.dataset.cut === 'wide') {
      btn.disabled = true;
      const notes = [];
      const next = await makeCut(w.files || [], w.cut.boxes, { kind, parts: w.parts, pad: Math.min(w.cut.pad + PAD_STEP, MAX_PAD), notes });
      if (st.work[kind] !== w) return;   // 그 사이 비웠거나 다시 읽었다
      if (!next) {
        btn.disabled = false;
        setStatus(notes[0], 'error');
        return;
      }
      w.cut = next;
    } else {
      w.cut.on = btn.dataset.cut === 'on';
    }
    w.draft.attach = attachFor(kind, w);
    saveWork();
    if (st.kind === kind) {
      paintSource();
      paintLive();
      paintIntake();   // 교육 견적서가 빠지면 넣는 곳의 말이 그것을 넣으라고 한다(moreLead)
    }
  }

  /** 구독 품의에서 읽은 문서를 첨부에 넣고 뺀다(읽은 내용 탭의 `첨부하기`·`빼기`). 고른 것은 초안에 남는다. */
  function onSubDocsClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-subdocs]') : null;
    const w = cur();
    if (!btn || !w || st.compareTab) return;
    w.subDocs = btn.dataset.subdocs === 'on';
    w.draft.attach = attachFor(st.kind, w);
    saveWork();
    paintSource();
    paintLive();
    paintIntake();
  }

  const NO_PROJECT = '<p class="gm-noproj">과제가 없습니다. <button type="button" class="ghost small" data-act="rnd">R&amp;D 탭에서 과제 더하기</button></p>';

  /**
   * 과제 칩 — R&D 탭의 과제(없으면 공문 설정의 과제). 구매·교육·출장은 갈래 아래의 과제 줄(PICK_FIRST — 별칭 칩)에서, 그 밖의 과제를 고르는 갈래는 작성 내용 탭
   * 안의 목록(과제명과 별칭·책임자)에서 고른다. 초안이 없을 때도 그린다 — 과제 줄은 문서를 넣기 전에 고른다.
   */
  function paintProjects() {
    const first = PICK_FIRST.includes(st.kind);
    // 과제를 고르지 않는 갈래(외부활동 — 외부강의등 신고서에는 과제 칸이 없다, 2026-10-15)는 과제 줄도 목록도 없다.
    const inCard = !first && usesProject();
    el.projBar.classList.toggle('hidden', !first);
    el.projLabel.classList.toggle('hidden', !inCard);
    el.projects.classList.toggle('hidden', !inCard);
    paintProjInfo();
    if (first) paintPick();
    else if (inCard) paintProjList();
    else el.projects.innerHTML = '';
    // 초안이 있으면 이어지는 paintLive에서 비용을 정한 뒤 두 탭을 함께 그린다.
    if (!cur()) {
      consultBox.update();
      mailBox.update();
    }
  }

  /**
   * 갈래 아래의 과제 줄 — 칩은 R&D 탭처럼 별칭(없으면 과제명)이고 과제명·과제번호·책임자는 툴팁이다. 초안이 있으면 그 초안의 과제, 없으면 넣을 문서가
   * 시작할 과제(defaultProject — 마지막에 고른 과제, 과제가 하나뿐이면 그것)가 켜진다. 아무것도 켜지지 않았으면 머리말("연결 과제")의 색으로 고르라고 한다.
   */
  function paintPick() {
    const w = cur();
    const list = choices();
    const picked = w ? w.project : defaultProject(null);
    const on = list.some((p) => p.name === picked);
    el.projBar.classList.toggle('need', !!list.length && !on);
    el.pick.innerHTML = list.length ? list.map((p, i) => {
      const active = p.name === picked;
      const tip = [p.name, p.code, p.lead ? `책임자 ${p.lead}` : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="gm-pick${active ? ' active' : ''}" role="radio" aria-checked="${active}" data-proj="${i}" title="${escapeHtml(tip)}">`
        + `${escapeHtml(p.alias || p.name)}</button>`;
    }).join('') : NO_PROJECT;
  }

  /** 작성 내용 탭 안의 과제 목록(갈래 아래의 과제 줄이 없는 갈래 — 2026-10-15 까지는 외부활동) — 과제명과 별명·책임자. */
  function paintProjList() {
    const w = cur();
    const list = choices();
    if (!list.length) {
      el.projects.innerHTML = NO_PROJECT;
      return;
    }
    el.projects.innerHTML = list.map((p, i) => {
      const on = w?.project === p.name;
      const tip = [p.name, p.alias ? `별명 ${p.alias}` : '', p.code, p.lead ? `책임자 ${p.lead}` : ''].filter(Boolean).join(' · ');
      const meta = [p.alias ? `별명 ${p.alias}` : '', p.lead ? `책임 ${p.lead}` : ''].filter(Boolean).join(' · ');
      return `<button type="button" class="gm-proj${on ? ' active' : ''}" role="radio" aria-checked="${on}" data-proj="${i}" title="${escapeHtml(tip)}">`
        + `<span class="gm-proj-name">${escapeHtml(p.name)}</span>${meta ? `<span class="gm-proj-lead">${escapeHtml(meta)}</span>` : ''}</button>`;
    }).join('');
  }

  /**
   * 고른 과제의 기본 내용 — 별명(제목)·과제번호·연구기간(과제 개요)·책임자(합의자)·내용(사유의 근거)이 들어 있는지 한 줄로 보인다(2026-10-07 사용자 지정
   * "과제 기본 내용을 넣을 수 있는 칸"). 빈 것은 흐리게 적는다. R&D 탭의 과제면 내용은 연구 내용(연구개발 계획 n차년도·진행 기록 n건)이고
   * 단추는 R&D 탭으로 간다. 공문 설정의 과제면 고치기는 공문 설정의 그 과제 줄로 간다.
   * 접어 둔다(2026-12-24 사용자 지정: "과제 정보는 접어주고") — 접힌 줄에는 과제 이름과 빠진 것만, 단추는 접힌 줄에도 있다. 펴 두면 이 창에서는 펴진 채다.
   */
  let projOpen = false;
  function paintProjInfo() {
    const p = projectOf(cur());
    el.projInfo.classList.toggle('hidden', !p);
    if (!p) {
      el.projInfo.innerHTML = '';
      return;
    }
    const bit = (label, value, empty) => (value ? `<span>${label} <b>${escapeHtml(value)}</b></span>` : `<span class="gm-miss">${empty}</span>`);
    const research = p.rnd
      ? bit('연구 내용', [p.rnd.plan ? `연구개발 계획 ${p.rnd.plan}차년도` : '', p.rnd.logs ? `진행 기록 ${p.rnd.logs}건` : ''].filter(Boolean).join(' · ') || (p.content ? `${p.content.length.toLocaleString('ko-KR')}자` : ''),
        '연구 내용 없음 — R&D 탭에 계획서 YAML·진행 기록을 넣으면 사유가 과제에 맞게 써집니다')
      : bit('내용', p.content ? `${p.content.length.toLocaleString('ko-KR')}자` : '', '과제 내용 없음 — 사유가 일반적으로 써집니다');
    // 참조자는 이 과제의 이 갈래의 사람(R&D 탭 행정지원에서 참조로 고른 사람 + 과제 YAML 의 공문.참조자) — 있을 때만 보인다. 없으면 참조 없이 쓴다.
    const refs = projectRefs(p, st.kind);
    const lack = [[p.alias, '별명'], [p.code, '번호'], [p.period, '기간'], [p.lead, '책임자'], [p.content || p.rnd?.plan || p.rnd?.logs, '내용']].filter(([v]) => !v).map(([, label]) => label);
    const act = p.rnd ? '<button type="button" class="ghost small" data-act="rnd">R&amp;D 탭</button>'
      : `<button type="button" class="ghost small" data-act="preset" data-name="${escapeHtml(p.name)}">고치기</button>`;
    el.projInfo.innerHTML = `<details class="gm-proj-fold"${projOpen ? ' open' : ''}><summary><strong>과제 기본 내용</strong><span class="gm-proj-sum">${escapeHtml(p.alias || p.name)}</span>`
      + `${lack.length ? `<span class="gm-miss">${lack.join('·')} 없음</span>` : ''}${act}</summary><div class="gm-proj-bits">`
      + [bit('별명', p.alias, '별명 없음 — 제목에 과제명이 들어갑니다'), bit('번호', p.code, '번호 없음'),
        bit('Job Id', p.job, 'Job Id 없음 — 작성 때 책임자·과제명으로 찾습니다'), bit('기간', p.period, '연구기간 없음'),
        bit('책임자', p.lead, '책임자 없음 — 합의자가 빕니다'), ...(refs.length ? [bit('참조자', refs.join(', '), '')] : []), research].join('')
      + '</div></details>';
  }

  function onProjectClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-proj], [data-act="preset"], [data-act="rnd"]') : null;
    if (!btn) return;
    // 접힌 줄(summary) 안의 단추는 접거나 펴지 않는다.
    if (btn.closest('summary')) e.preventDefault();
    if (btn.dataset.act === 'preset') {
      openPreset(btn.dataset.name || '');
      return;
    }
    // R&D 탭으로 — 과제를 더하거나 연구 내용(계획서 YAML·진행 기록)을 넣는다. 돌아오면 다시 읽는다(show).
    if (btn.dataset.act === 'rnd') {
      $('tabRnd')?.click();
      return;
    }
    const w = cur();
    const p = choices()[+btn.dataset.proj];
    if (!p) return;
    const first = PICK_FIRST.includes(st.kind);
    // 문서를 넣기 전에 과제 줄에서 고른다 — 다음에 넣는 문서(문서 없이 쓰기도)가 이 과제로 시작한다(defaultProject).
    if (!w) {
      if (!first) return;
      st.lastProject = p.name;
      saveWork();
      paintProjects();
      return;
    }
    // 자문 — 과제가 정해진 카드는 그대로 두고(켜진 칩도 카드의 과제), 누른 과제는 다음 ＋ 새 자문의 과제로 기억한다. 바꾸는 길은 카드의 ⋯.
    if (projectFixed(w) && p.name !== w.project) {
      st.lastProject = p.name;
      saveWork();
      setStatus(`이 자문 카드의 과제는 ${projectRo(w)} 정해져 있습니다 — 다른 과제의 자문은 ＋ 새 자문으로 만드세요`);
      return;
    }
    // 과제 줄은 하나를 고르는 곳이라 켜진 칩을 다시 눌러도 그대로다. 카드 안의 목록은 다시 누르면 고른 것을 푼다.
    const next = first || w.project !== p.name ? p.name : '';
    if (next === w.project) return;
    setProject(w, next);
  }

  /**
   * 초안의 과제를 바꾼다 — 과제 칩(projectFixed 가 아닐 때)과 자문 카드의 ⋯ 과제 칸이 같이 쓴다. 과제를 따라 정해지는 것(과제 기본 내용·참조자·결재선의 합의자·
   * 남은 것)이 다시 정해지고, 사유는 비어 있을 때만 새 과제로 쓴다(이미 쓴 사유·고친 제목·본문은 그대로). 바꾼 과제는 다음에 넣는 문서·새 자문의 과제로도 기억한다.
   */
  function setProject(w, next) {
    w.project = next;
    if (w.project) st.lastProject = w.project;
    saveWork();
    paintProjects();
    paintLive();
    paintReasonBtn();
    // 사유가 비어 있으면 고른 과제의 연구 내용으로 쓴다.
    if (w.project) writeReason(st.kind, { auto: true });
  }

  /** 칸에 보이는 글 — 금액은 쉼표, 수는 그대로, 빈 값은 빈 글. */
  const fieldText = (f, raw) => (f.type === 'money' ? (moneyOf(raw) != null ? moneyOf(raw).toLocaleString('ko-KR') : '')
    : f.type === 'number' ? (moneyOf(raw) != null ? String(moneyOf(raw)) : '') : (raw ?? ''));

  /** 칸 하나. 사유 칸에는 연구 내용(과제 내용)으로 쓰는 단추를 붙인다(2026-10-07 사용자 지정). */
  function fieldHtml(f, w) {
    const id = `gmF_${f.key}`;
    const raw = w.draft[f.key];
    const value = fieldText(f, raw);
    const ph = f.placeholder || '';
    // time 은 24시간 HH:MM(외부강의등 신고서의 시작·종료 시간), number 는 쉼표 없는 수(총 시간·당월 누적).
    const type = f.type === 'date' || f.type === 'time' ? f.type : 'text';
    const input = f.type === 'choice'
      ? `<select id="${id}" data-key="${f.key}">${f.options.map((o) => `<option${o === value ? ' selected' : ''}>${escapeHtml(o)}</option>`).join('')}</select>`
      : f.area
        ? `<textarea id="${id}" data-key="${f.key}" rows="2" placeholder="${escapeHtml(ph)}">${escapeHtml(value)}</textarea>`
        : `<input id="${id}" data-key="${f.key}" type="${type}"${f.type === 'money' || f.type === 'number' ? ' inputmode="numeric"' : ''}`
          + ` value="${escapeHtml(value)}" placeholder="${escapeHtml(ph)}" autocomplete="off" />`;
    // 사유 칸의 단추 — 차년도(다음 차년도의 연구 내용으로 쓰기 — 다음 차년도가 있는 R&D 과제에만 보인다)와 연구 내용으로 쓰기(올해). 글자·보임은 paintReasonBtn.
    const act = REASON_KEYS[st.kind]?.reason === f.key ? '<span class="gm-reason-acts"><button type="button" class="ghost small gm-reason gm-reason-next hidden" data-act="reason-next" aria-pressed="false">차년도</button>'
      + '<button type="button" class="ghost small gm-reason" data-act="reason">과제 내용으로 쓰기</button></span>' : '';
    // 이 칸 아래의 체크(레시피의 beside — 금액 칸의 VAT 불포함). 켜면 선택지의 둘째다. 이름·보임은 paintVat.
    const opt = (FIELDS[st.kind] || []).find((x) => x.beside === f.key);
    const check = opt ? `<label class="gm-check" title="부가세 별도로 적힌 계약서·견적서면 켜세요 — 문서의 공급가액을 알면 그 금액으로 바꾸고, 공문에 (${escapeHtml(opt.options[1])})으로 적습니다">`
      + `<input type="checkbox" id="gmF_${opt.key}" data-key="${opt.key}"${w.draft[opt.key] === opt.options[1] ? ' checked' : ''} />${escapeHtml(opt.options[1])}</label>` : '';
    return `<div class="gm-field${f.wide ? ' wide' : ''}" data-field="${f.key}"><div class="gm-field-head"><label for="${id}">${escapeHtml(f.label)}</label>${act}</div>${input}${check}</div>`;
  }

  /** 금액 칸의 이름(VAT 포함·불포함)과 그 아래 체크 — 구독 줄로 셈하는 초안은 줄마다의 부가세로 셈한 합계라 체크가 서지 않는다. */
  function paintVat(w) {
    const opt = (FIELDS[st.kind] || []).find((x) => x.beside);
    const box = opt && el.root.querySelector(`[data-key="${opt.key}"]`);
    if (!w || !box) return;
    box.closest('label').hidden = hasSubs(w.draft.subs);
    const name = el.root.querySelector(`label[for="gmF_${opt.beside}"]`);
    if (name) name.textContent = fieldLabel(FIELDS[st.kind].find((x) => x.key === opt.beside), w.draft);
  }

  /** VAT 불포함을 켜고 끈다 — 문서의 공급가액을 알면 금액도 옮기고(src/gongmun.js vatSwitched), 모르면 적힌 금액을 두고 확인하라고 한다. */
  function onVatToggle(w, f, on) {
    const before = moneyOf(w.draft[f.beside]);
    w.draft = vatSwitched({ ...w.draft, [f.key]: f.options[on ? 1 : 0] });
    w.touched = [...new Set([...(w.touched || []), f.key])];
    syncField(f.beside);
    saveWork();
    paintSource();
    paintLive();
    const amount = moneyOf(w.draft[f.beside]);
    const name = FIELDS[st.kind].find((x) => x.key === f.beside).label.split(' (')[0];
    setStatus(`${f.options[on ? 1 : 0]}으로 적습니다 — ${amount == null ? `${name} 칸에 금액을 적어 주세요.`
      : amount !== before ? `${name} ${won(amount)}(문서의 금액).` : `${name} ${won(amount)}은 그대로 두었습니다. ${on ? '부가세를 뺀' : '부가세를 넣은'} 금액인지 확인해 주세요.`}`);
  }

  /** 초안의 칸 — 펼쳐 두는 칸(open: 용도·사유)은 위에, 나머지 읽은 칸은 접힌 읽은 문서 안에 그린다. */
  function renderFields() {
    const w = cur();
    const list = FIELDS[st.kind] || [];
    el.fields.innerHTML = w ? list.filter((f) => f.open && !f.beside).map((f) => fieldHtml(f, w)).join('') : '';
    el.moreFields.innerHTML = w ? list.filter((f) => !f.open && !f.beside).map((f) => fieldHtml(f, w)).join('') : '';
    if (w && st.kind === 'consult') {
      $('gmF_method')?.labels.forEach(label => { label.textContent = '기본 자문 방식'; });
      $('gmF_unit')?.labels.forEach(label => { label.textContent = '기본 단가 (원)'; });
    }
    paintReasonBtn();
  }

  function onFieldInput(e) {
    const node = e.target instanceof Element ? e.target.closest('[data-key]') : null;
    const w = cur();
    const f = node && (FIELDS[st.kind] || []).find((x) => x.key === node.dataset.key);
    if (!w || !f) return;
    if (node.type === 'checkbox') {
      if (e.type === 'change') onVatToggle(w, f, node.checked);
      return;
    }
    if (f.key === 'gist' && w.draft.summary === summaryOf(w.draft.gist)) {
      // 요약을 손대지 않았으면 품목 요지를 따라간다.
      w.draft.summary = summaryOf(node.value);
      const s = el.moreFields.querySelector('[data-key="summary"]');
      if (s) s.value = w.draft.summary;
    }
    w.draft[f.key] = f.type === 'money' || f.type === 'number' ? moneyOf(node.value) : node.value;
    if (e.type === 'change' && f.type === 'money' && moneyOf(node.value) != null) node.value = moneyOf(node.value).toLocaleString('ko-KR');
    // 교육 구분을 손대지 않았으면 교육장소·교육기관을 따라간다("온라인" 이라 적으면 제목이 온라인교육 품의가 된다).
    if ((f.key === 'place' || f.key === 'provider') && 'mode' in w.draft && !(w.touched || []).includes('mode')) {
      w.draft.mode = eduModeOf({ ...w.draft, mode: '' });
      syncField('mode');
    }
    // 외화 문서 — "합계를 원화로 고쳐 주세요" 라고 하니 여기 적은 합계는 원화다(에이전트가 고칠 때와 같다 — src/gongmun.js 의 applyAgent). 화폐를 그대로 두면 고쳐도 공문이 서지 않는다.
    if (f.key === RECIPE.purposes[st.kind]?.amount_field && w.draft[f.key] != null && w.draft.currency && w.draft.currency !== 'KRW') {
      w.draft.currency = 'KRW';
      paintSource();
    }
    // 사용자가 고친 칸 — 문서를 더 넣어 다시 읽어도 그대로 둔다(src/gongmun.js 의 mergeDraft).
    w.touched = [...new Set([...(w.touched || []), f.key])];
    saveWork();
    paintLive();
  }

  /**
   * 구매의뢰(구매요청서)의 회계 계정 줄(2026-10-17 사용자 지정: "계정과목코드 계정과목명, 예산부서코드 또는 I/O 입력 예산금액도 같이 조회") — 고른 과제의 회계 예산 스냅샷(R&D 탭 과제 정보 카드의
   * 회계 예산 — e-accounting 부서 예산 요약, src/eacct.js)의 계정과목 칩. 지금 초안의 계정과목코드와 같은 칩이 켜진다. 누르면(onAcctRowClick) 예산 내역 다섯 칸이 그 줄로 채워진다 — 처음 값은
   * orderAuto 가 과제의 계정에 맞는 줄로 채우고, 다른 계정(연구재료비 → 연구시설·장비비)으로 살 때 여기서 바꾼다. 과제에 회계 I/O 가 없으면 숨고, 스냅샷이 없으면 R&D 탭에서 조회하라고 적는다.
   */
  function paintAcctRow(w) {
    const p = st.kind === 'order' && w ? projectOf(w) : null;
    const show = !!p && !!p.io;
    el.acctRow.classList.toggle('hidden', !show);
    if (!show) {
      el.acctRow.innerHTML = '';
      return;
    }
    const a = p.acct && p.acct.io === p.io ? p.acct : null;
    const rows = a?.rows || [];
    const head = `<strong>회계 계정 줄 — I/O ${escapeHtml(p.io)}${a ? ` · ${escapeHtml(a.year)}년` : ''}</strong>`;
    if (!rows.length) {
      const run = st.acctRun.io === p.io ? st.acctRun : null;
      el.acctRow.innerHTML = `${head}<span class="gm-miss">${run?.busy ? 'e-accounting 에서 회계 예산을 받는 중…' : escapeHtml(run?.msg || '회계 예산을 아직 받지 못했습니다 — R&D 탭의 과제 정보 카드에서 조회하세요')}</span>`;
      return;
    }
    const cur = String(w.draft.subjectCode || '').trim();
    el.acctRow.innerHTML = head + rows.map((r) => {
      const on = !!cur && r.code === cur;
      const short = String(r.name || '').split('_').pop() || r.code;
      return `<button type="button" class="gm-acct-chip${on ? ' active' : ''}" data-acct="${escapeHtml(r.code)}" aria-pressed="${on}" title="${escapeHtml(`${r.code} ${r.name} · 예산 ${won(r.budget)} · 실적 ${won(r.actual)} · 가용 ${won(r.available)}`)}">${escapeHtml(short)} <b>${escapeHtml(won(r.budget))}</b></button>`;
    }).join('');
  }

  /**
   * 구매의뢰 — 고른 과제에 회계 I/O 가 있는데 이 해의 회계 예산(계정 줄)이 없으면 e-accounting 에서 바로 받는다(2026-10-29 사용자 지정: "요건 네가 못찾냐?" —
   * R&D 탭의 과제 정보 카드에서 조회하지 않으면 I/O 명·예산금액이 비었다). 읽기만 한다(src/eacct.js fetchAcct). I/O 마다 이 창에서 한 번만 — 못 받았으면 까닭을 계정 줄에 적고
   * 다시 묻지 않는다(로그인하고 R&D 탭에서 ↻). 받은 것은 이 창의 과제에만 얹는다(R&D 장부는 R&D 탭이 저장한다) — 그 뒤 autoFill 이 빈 칸을 채운다.
   */
  function acctAuto(w) {
    const p = st.kind === 'order' ? projectOf(w) : null;
    const io = String(p?.io || '').trim();
    if (!io || st.acctRun.io === io) return;
    const year = fiscalYearOf(today());
    const a = p.acct && p.acct.io === io ? p.acct : null;
    if (a && a.year === year && a.rows?.length) return;
    st.acctRun = { io, busy: true, msg: '' };
    (async () => {
      try {
        const got = await acct.get(year, io);
        if (!got?.rows?.length) throw new Error('회계가 계정 줄을 주지 않았습니다');
        st.acctGot[io] = got;
        overlayAcct();
        st.acctRun = { io, busy: false, msg: '' };
      } catch (err) {
        st.acctRun = { io, busy: false, msg: `회계 예산을 받지 못했습니다 — ${err?.message || err}${err?.login ? '' : ' · R&D 탭의 과제 정보 카드에서 다시 조회하세요'}` };
      }
      if (st.kind === 'order' && cur()) paintLive();
    })();
  }

  /** e-accounting 에서 바로 받은 회계 예산을 과제에 얹는다 — 과제의 스냅샷이 없거나 다른 I/O·지난 해의 것일 때만(R&D 탭이 받은 것이 이긴다). */
  function overlayAcct() {
    for (const p of st.rnd) {
      const got = st.acctGot[p.io];
      if (!got) continue;
      const a = p.acct && p.acct.io === p.io ? p.acct : null;
      if (!a || a.year !== got.year || !a.rows?.length) p.acct = got;
    }
  }

  /** 회계 계정 칩 — 예산 내역 다섯 칸(계정과목코드·계정과목명·I/O 코드·I/O 명·예산금액)을 그 줄로. 사람이 고른 것이라 touched 에 든다(문서를 다시 읽어도 둔다). */
  function onAcctRowClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-acct]') : null;
    const w = cur();
    const p = w ? projectOf(w) : null;
    const a = p?.acct && p.acct.io === p.io ? p.acct : null;
    const r = btn && a ? (a.rows || []).find((x) => x.code === btn.dataset.acct) : null;
    if (!w || !r) return;
    const put = { subjectCode: r.code, subjectName: r.name, ioCode: a.io, ioName: a.ioName || '', budgetAmount: r.budget };
    Object.assign(w.draft, put);
    w.touched = [...new Set([...(w.touched || []), ...Object.keys(put)])];
    for (const key of Object.keys(put)) syncField(key);
    saveWork();
    paintLive();
  }

  /** 사유 칸 옆의 "과제 내용으로 쓰기". */
  function onFieldClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-act="reason"], [data-act="reason-next"]') : null;
    // 연구 내용으로 쓰기는 올해 차년도, 차년도는 다음 차년도의 연구 내용으로 — 누른 쪽이 초안에 남는다.
    if (btn && !btn.disabled) writeReason(st.kind, { year: btn.dataset.act === 'reason-next' ? 'next' : 'now' });
  }

  /**
   * 셈하는 칸(레시피 purpose.yaml 의 from: auto — 사용자가 고친 칸은 둔다). 바뀐 칸만 화면에 맞추고 남긴다. 칸을 고칠 때마다·과제를 바꿀 때마다 다시 센다(paintLive).
   *   외부활동(외부강의등 신고서) — 총 시간은 시작·종료 시간으로, 당해 연도 누적·당월 누적·직급·요청인의 대표자·담당자는 공문 이력의 지난 신고서로
   *   (src/gongmun.js 의 outsideAuto · src/gmlist.js 의 outsideHistory). 이력을 아직 읽지 않았으면 총 시간만 센다.
   *   구매의뢰(구매요청서) — 수요시기는 오늘+14일, 특기사항은 선행 품의 승인에 따른 구매 요청(없으면 해당 없음), 계정과목명은 고른 과제의 계정, 첨부자료 안내문구는 첨부 목록으로
   *   (src/gongmun.js 의 orderAuto — 2026-10-17).
   *   자문 — 자문위원·소속직위·자문 주제·건당 자문료(빈 때)·전체 예산(건별 합)은 자문 건 표로(src/gongmun.js 의 consultAuto — 2026-12-14 사용자 지정:
   *   "자문 금액은 건별 얼마,, 전체 예산 얼마.. 이렇게 계산하도록 해줘").
   */
  function autoFill(w, costs) {
    if (!w) return;
    let got;
    if (st.kind === 'order') {
      got = orderAuto(w.draft, { project: projectOf(w), today: today(), touched: w.touched || [] });
    } else if (isOutside()) {
      const hist = st.hist.at ? outsideHistory(reportsOf(), { org: w.draft.org, from: w.draft.from, fee: moneyOf(w.draft.fee), today: today() }) : null;
      got = outsideAuto(w.draft, { touched: w.touched || [], hist });
    } else if (st.kind === 'consult') {
      // 자문 — 자문 건 표에서 자문위원·소속직위·자문 주제·건당 자문료·전체 예산을 센다(src/gongmun.js consultAuto, 2026-12-14).
      const model = w.consult?.edited ? w.consult : null;
      if (model && !sameCases(costs.cases, w.draft.cases)) {
        w.draft.cases = costs.cases;
        saveWork();
      }
      got = consultAuto(w.draft, { touched: w.touched || [], works: model?.works, experts: model?.experts, autoSubject: w.autoSubject, costs });
      if (got.changed.includes('subject')) w.autoSubject = true;
    } else {
      return;
    }
    if (!got.changed.length) return;
    w.draft = got.draft;
    for (const key of got.changed) syncField(key);
    saveWork();
  }

  /** 칸을 고칠 때마다 바뀌는 것 — 셈하는 칸(외부활동), 한도, 결재선, 남은 것, 공문. */
  function paintLive(readyCosts) {
    const w = cur();
    if (!w) return;
    acctAuto(w);
    let costs;
    if (st.kind === 'consult') {
      costs = readyCosts?.byExpert instanceof Map ? readyCosts : consultBox.calculate(w);
    }
    const before = w.draft.cases;
    autoFill(w, costs);
    if (costs) {
      // 아직 건 표가 없는 옛 초안은 autoFill이 명단에서 처음으로 표를 만든다.
      if (!before && w.draft.cases && !w.consult?.edited) costs = consultCosts(null, w.draft);
      costsByDraft.set(w.draft, costs);
    }
    paintAcctRow(w);
    paintVat(w);
    learnLeadRank(w);
    const wasMerged = merged;
    merged = mergePicker.update(st.kind === 'consult' && !st.compareTab ? consultWorks() : [], mailBox.state.all, costs);
    if (merged || wasMerged) paintWrite();
    const doc = docWork();
    const lim = overLimit(st.kind, outputDraft(doc), costsOf(doc));
    const blocked = lim.over || lim.unknown;
    // 합계를 모를 때는 알림을 띄우지 않는다(2026-12-24 사용자 지정: "구지 이걸 넣을 필요가 없을거 같은데") — 남은 것의 '합계'와 읽은 문서의 통화 알림이 말한다.
    el.limit.classList.toggle('hidden', !lim.over);
    paintCompareQuote(w);
    // 합계 칸은 읽은 내용 탭에 있다 — 새로 한도에 걸리면 그 탭을 열고(비교작성이면 오른쪽에 있다) 한도 알림이 있는 참고 문서도 편다.
    // 구독 줄로 셈하는 초안은 탭을 옮기지 않는다 — 합계는 구독 칸(작성 내용 탭)에서 정해지고, 못 셈한 까닭(환율 없음 …)도 거기 적힌다. 한도 알림만 편다.
    if (blocked && !st.blocked[st.kind]) {
      if (!(SUB_KINDS.has(st.kind) && w.draft.subs?.length)) showRead();
      revealEvidence();
    }
    st.blocked[st.kind] = blocked;
    if (lim.over) {
      el.limit.innerHTML = `합계 <strong>${won(lim.amount)}</strong>${exVat(doc?.draft) ? '(VAT 포함)' : ''} — 부서 ${escapeHtml(KINDS[st.kind].title)}는 <strong>${manwon(lim.limit)}까지</strong>만 작성합니다. `
        + (doc?.draft?.subs?.length ? '구독 칸의 가격·인원·기간을 확인해 주세요.' : '합계를 잘못 읽었으면 읽은 문서의 합계 칸을 고쳐 주세요.');
    }
    const account = el.moreFields.querySelector('[data-key="account"]');
    if (account) account.placeholder = projectOf(w)?.account || KINDS[st.kind].account;
    const p = projectOf(w);
    el.line.innerHTML = lineHtml(approvalLine(lineCtx(doc)), { needLead: !!p && !String(p.lead || '').trim() });
    const left = needs(st.kind, outputDraft(doc), { preset: st.preset, project: projectOf(w), projects: choices(), rank: w.rank || '', setting: w.setting || {}, consultCosts: costsOf(doc) });
    el.need.textContent = left.length ? `남은 것: ${left.join(' · ')}` : '';
    paintBudget(doc, p, lim);
    paintFeeSum();
    paintCases(w);
    paintDoc(blocked);
    consultBox.update(costs);
    mailBox.update();
    paintCards();
    paintDraftCards();
  }

  /**
   * 과제 기본 내용 아래의 예산 줄(2026-10-12 사용자 지정: "구매 또는 공문 작성 시 비용을 R&D 의 연구활동비나 비용을 비교해서 예산이 남아 있는지 … rerp 기능이 연동이 되어 있다면") —
   * 이번 비용(한도와 같은 합계 칸 — 구매 합계·교육 수강료·출장 예상경비, 원화일 때)을 고른 R&D 과제의 올해 차년도 예산과 견준다(src/gmbudget.js budgetCheck — rERP 집행내역의 그 비목
   * 잔액, 없으면 장부의 계획 − 집행). 비목은 계정 칸(초안 → 과제의 계정 → 갈래 기본값)에서 고른다. 금액이 드는 갈래(계정이 있는 구매·교육·출장)에서 R&D 탭의 과제를 골랐을 때만 보이고,
   * 모자라면 붉게(short) — 작성은 막지 않는다. 견줄 예산이 없으면(rERP 를 잇지 않았고 계획도 없음) 흐리게(hint) 어디서 넣는지 말한다. 금액마다 다시 그린다(paintLive).
   */
  function paintBudget(w, p, lim) {
    const rid = p?.rnd?.id;
    const on = !!KINDS[st.kind].account && !!rid && !!st.book;
    el.budget.classList.toggle('hidden', !on);
    if (!on) {
      el.budget.innerHTML = '';
      el.budget.title = '';
      el.budget.classList.remove('short', 'hint');
      return;
    }
    const amount = w.draft?.currency && w.draft.currency !== 'KRW' ? null : lim.amount;
    const account = String(w.draft?.account || '').trim() || p.account || KINDS[st.kind].account;
    const c = budgetCheck(st.book, rid, { amount, account, today: today(), set: st.rndSet, plans: st.plans });
    el.budget.classList.toggle('short', c?.state === 'short');
    el.budget.classList.toggle('hint', !c);
    if (!c) {
      el.budget.textContent = `R&D 예산 정보 없음 — R&D 탭에서 rERP 집행내역을 잇거나 예산 칸에 계획을 적으면 ${itemOf(account)} 잔액과 견줍니다`;
      el.budget.title = '';
      return;
    }
    el.budget.innerHTML = escapeHtml(`${budgetText(c)}${amount != null && exVat(w.draft) ? ' · 이번 금액은 VAT 포함' : ''}`).replace(/(\d[\d,]*원)/g, '<b>$1</b>');
    el.budget.title = budgetTitle(c);
  }

  /**
   * 결재선 한 줄. 과제책임자가 기안자 본인이 아니면 합의자다(src/gongmun.js 의 approvalLine) — 과제를 골랐는데 책임자가 비면(needLead)
   * 합의 자리를 빈 칸으로 붉게 세워 둔다(2026-10-08 사용자 지정: "과제 책임자가 본인이 아니면 과제 책임자 합의로 들어가야 함").
   */
  function lineHtml(line, { needLead = false } = {}) {
    const role = (r) => ROLE_LABEL[r] || r;
    const last = line.missing?.length ? -1 : line.steps.findLastIndex((s) => s.role === '결재');
    const steps = line.steps.map((s, i) => `<span class="gm-step"><em>${role(s.role)}</em>${escapeHtml(s.name)}${s.why ? `<small>${s.why}${i === last && line.delegation ? ' · 전결' : ''}</small>` : ''}</span>`);
    if (needLead) steps.splice(1, 0, `<span class="gm-step miss"><em>${role('합의')}</em>과제책임자를 정하세요</span>`);
    // 위임전결로 결재선에 설 직책 가운데 공문 설정에 이름이 없는 것(부서장·소장·본부장).
    for (const r of line.missing || []) {
      const label = escapeHtml(RANK_WHY[r] || r);
      const prompt = st.compareTab ? `사이드패널 공문 설정에서 ${label} 이름 입력`
        : `<button type="button" data-preset="${RANK_KEY[r]}">${label} 이름 입력</button>`;
      steps.push(`<span class="gm-step miss"><em>${role('결재')}</em>${prompt}</span>`);
    }
    // 한 줄에 — 결재 차례 → 참조자, 덧붙임 말(합의를 뺀 까닭 등)은 줄 끝의 ⓘ 툴팁으로(2026-10-15 사용자 지정: "이건 한줄로 넣어줘").
    const notes = line.notes.join(' · ');
    return `<span class="gm-steps">${steps.join('<span class="gm-arrow" aria-hidden="true">→</span>')}</span>`
      + (line.refs.length ? `<span class="gm-refs"><em>${role('참조')}</em>${escapeHtml(line.refs.join(', '))}</span>` : '')
      + (notes ? `<span class="gm-line-note" tabindex="0" role="note" title="${escapeHtml(notes)}" aria-label="${escapeHtml(notes)}">ⓘ</span>` : '');
  }

  /* ---------------------------------------------------------- 공문 이력 */

  /** 읽어 둔 이력을 다시 읽지 않고 쓰는 시간 — 그 안에 다시 열면 저장소의 것을 보인다(새로고침 단추는 늘 다시 읽는다). */
  const HIST_FRESH_MS = 10 * 60 * 1000;
  /** 한 번에 본문까지 읽는 외부강의등 신고서 수(새 것부터) — 이미 읽은 것은 저장소에 있어 다시 읽지 않는다. */
  const REPORT_MAX = 20;
  const STATE_LABEL = { done: '완료', going: '결재 중', back: '반려', kept: '임시보관' };
  /**
   * 기간 단추 — 3개월(기본)·올해·1y·2y(src/gmlist.js 의 SPANS, 2026-10-12 사용자 지정: "기본 과거 3개월부터 예정인 것까지만 기본적으로 보여주고, 올해·1y·2y
   * 이 정도 과거 히스토리"). 기안일 기준이라 진행 중·예정인 것도 기안했으면 든다.
   */
  const spanTitle = (span, ymd) => ({ '3m': '석 달 전부터 오늘까지 — 진행 중·예정인 것 포함', y0: '올해 1월 1일부터 오늘까지' }[span] || `${spanFrom(span, ymd).slice(0, 4)}년 1월 1일부터 오늘까지`);
  /** 보는 기간의 첫날. */
  const rangeFrom = () => spanFrom(st.hist.span, today());
  const rangeText = () => ({ '3m': '최근 3개월', y0: '올해' }[st.hist.span] || `${rangeFrom().slice(0, 4)}년부터`);
  /** 읽어 오는 첫날 — 고른 기간과 올해 1월 1일 가운데 이른 날. 외부활동 사례비 누계는 올해 외부강의등 신고서가 꼭 있어야 해서 올해는 늘 읽어 둔다. */
  const fetchFrom = () => { const a = rangeFrom(); const b = spanFrom('y0', today()); return a < b ? a : b; };

  const isOutside = () => st.kind === 'outside';
  /** 보는 기간 안의 줄 — 읽어 둔 것이 더 넓어도 고른 기간만 보인다(날짜 없는 줄은 둔다). */
  const inRange = () => { const from = rangeFrom(); return st.hist.rows.filter((r) => !r.date || r.date >= from); };
  /** 이력 칸에 보일 줄 — 보는 기간 안에서 고른 갈래의 것만(src/gmlist.js 의 kindOf), '전체'면 다. */
  const histRows = () => (st.hist.all ? inRange() : inRange().filter((r) => kindOf(r) === st.kind));
  /**
   * 읽어 둔 외부강의등 신고서(목록 줄 + 본문 칸) — 사례비 누계 줄과 새 신고서의 셈하는 칸(autoFill)이 쓴다. 임시보관·반려한 것은 올라가지 않은 신고서라 뺀다.
   */
  const reportsOf = () => st.hist.rows.filter((r) => r.form === OUTSIDE_FORM && st.hist.reports[r.id] && !['kept', 'back'].includes(stateOf(r)))
    .map((r) => ({ ...st.hist.reports[r.id], id: r.id, date: r.date }));
  /**
   * 본문을 (다시) 읽을 외부강의등 신고서 — 아직 안 읽은 것과, 직급·담당 연락처(rank·contactTel — 2026-10-15)를 읽기 전에 저장한 것(새 것부터 REPORT_MAX 건).
   * 새 신고서의 직급·요청인을 거기서 채운다.
   */
  const staleReports = () => st.hist.rows.filter((r) => r.form === OUTSIDE_FORM && !('rank' in (st.hist.reports[r.id] || {}))).slice(0, REPORT_MAX);

  /**
   * eclass 기안함(완료함·상신함·반려함·임시보관함)을 읽어 내가 기안한 공문을 모은다(src/gmlist.js 의 listMine — 2026-10-11 사용자 지정: "출장·근태 이력처럼
   * 공문 이력 … 시스템이 공문을 검색해서 읽어 와야지"). 외부강의등 신고서는 본문도 읽어 사례금·당해 연도 누적 합계를 꺼낸다(새 것부터 REPORT_MAX 건).
   * 읽는 기간은 고른 기간(st.hist.span — 3개월·올해·1y·2y)의 첫날(올해 1월 1일보다 늦으면 올해 1월 1일 — fetchFrom)부터 오늘까지. force 가 아니면 HIST_FRESH_MS 안에
   * 읽은 것이 그 기간을 덮으면 목록은 그대로 쓴다(좁히는 것은 걸러 보일 뿐 다시 읽지 않는다 — 넓힐 때만 다시 읽는다). 그때도 본문을 다시 읽을 신고서(staleReports)가
   * 있으면 그 본문만 읽는다.
   */
  async function loadHist({ force = false } = {}) {
    if (st.hist.busy) return;
    const now = today();
    const from = fetchFrom();
    const fresh = !force && st.hist.at && Date.now() - st.hist.at < HIST_FRESH_MS && st.hist.from && from >= st.hist.from;
    if (fresh && !staleReports().length) return;
    st.hist.busy = true;
    st.hist.tried = true;
    st.hist.error = '';
    st.hist.auth = null;
    st.hist.step = '';
    paintHist();
    paintFeeSum();
    try {
      // 전자결재 세션이 사용자를 잃으면(포털 로그인은 살아 있어 로그인 화면이 아님) 기안함이 문서 0건으로 뜬다(2026-10-15 실측 — 미결함은 "페이지를 로드중
      // 오류"). 같은 기간에 읽어 둔 문서가 있는데(expect) 하나도 안 오면 listMine 이 무엇이 풀렸는지 가린다 — 포털 로그인이 끝났으면 AuthError(아래 catch 가
      // 로그인 화면을 연다), 전자결재만 풀렸으면 다시 이어 한 번 더 읽는다(2026-12-24). 그래도 없으면 읽어 둔 것을 둔다 — 지우면 사례비 누계와 새 신고서의
      // 당해 연도 누적이 틀린다.
      const expect = st.hist.rows.some((r) => !r.date || (r.date >= from && r.date <= now));
      const got = fresh ? { rows: st.hist.rows, notes: [] }
        : await listMine({ from, to: now, expect, onBox: (box) => { st.hist.step = `${BOXES[box].label} 읽는 중…`; paintHistState(); } });
      const lost = !fresh && !got.rows.length && expect;
      if (lost) {
        st.hist.notes = ['전자결재가 문서를 하나도 돌려주지 않았습니다 — 전자결재 세션이 풀렸을 수 있습니다. eclass 에서 전자결재를 한 번 연 뒤 새로고침하세요(읽어 둔 것을 그대로 보입니다).'];
      } else {
        st.hist.rows = got.rows;
        if (!fresh) {
          st.hist.notes = got.notes;
          st.hist.from = from;
          st.hist.to = now;
        }
      }
      const todo = staleReports();
      for (const [i, r] of todo.entries()) {
        st.hist.step = `외부강의등 신고서 읽는 중… ${i + 1}/${todo.length}`;
        paintHistState();
        try {
          st.hist.reports = { ...st.hist.reports, [r.id]: await readOutsideReport(r) };
        } catch (err) {
          st.hist.notes.push(`${r.id} 본문을 읽지 못했습니다 — ${err.message}`);
        }
      }
      // 세션이 풀린 것으로 보이면 읽은 때를 새로 적지 않는다 — 다음에 펴면 다시 읽는다.
      if (!fresh && !lost) st.hist.at = Date.now();
      saveHist();
      logEvent('gongmun', !lost, lost ? `공문 이력 — 전자결재가 0건을 돌려줘 읽어 둔 ${st.hist.rows.length}건을 둠(세션이 풀렸을 수 있음) · ${from}부터`
        : fresh ? `외부강의등 신고서 본문 ${todo.length}건 다시 읽음(직급·담당 연락처)`
          : `공문 이력 읽음 · ${st.hist.rows.length}건 · ${from}부터${got.revived ? ' · 전자결재 세션을 다시 이음' : ''}${got.notes.length ? ` · ${got.notes.join(' / ')}` : ''}`);
    } catch (err) {
      st.hist.error = err.message;
      // 로그인이 풀린 것이면 근태·회의실처럼 로그인 화면을 연다(포털 만료일 때만 — src/portallogin.js). 로그인이 돌아오면 패널이 recoverHist 를 부른다.
      st.hist.auth = err instanceof AuthError ? err : null;
      if (st.hist.auth) portalLogin?.open(err);
      logEvent('gongmun', false, `공문 이력 읽기 실패 · ${err.message}`, st.hist.auth ? { auth: true, portal: err.portal } : undefined);
    } finally {
      st.hist.busy = false;
      st.hist.step = '';
      paintHist();
      // 외부활동 초안이면 읽은 신고서로 셈하는 칸(당해 연도 누적·당월 누적·직급…)을 채우고 남은 것까지 다시 그린다(paintLive 가 사례비 누계도 그린다).
      if (isOutside() && cur()) paintLive();
      else paintFeeSum();
    }
  }

  /** 공문 이력의 로그인 고리 — 로그인 화면을 연다(포털이 살아 있으면 e-Class 홈). 패널이 로그인 창구를 주지 않았으면(검사) 홈을 새 탭으로. */
  function onHistNoteClick(e) {
    const link = e.target instanceof Element ? e.target.closest('a[data-act="login"]') : null;
    if (!link || !st.hist.auth) return;
    e.preventDefault();
    if (portalLogin) portalLogin.open(st.hist.auth, true);
    else chrome.tabs?.create?.({ url: PORTAL_HOME_URL });
  }
  /** 로그인이 풀려 공문 이력을 못 읽었는가 — 패널이 로그인이 돌아온 것을 알면 recoverHist 를 부른다(sidepanel.js recoverAfterLogin). */
  const histAuthFailed = () => !!st.hist.auth;
  /** 로그인이 돌아왔다 — 못 읽은 공문 이력을 다시 읽는다. */
  function recoverHist() {
    if (!st.hist.auth || st.hist.busy) return Promise.resolve();
    return loadHist({ force: true });
  }

  /** 패널이 남긴 공문 기록(공문 작성이 연 창의 문서번호) 가운데 읽어 둔 공문 이력에 아직 없는 것 — 카드의 `상신 미확인`. 완료 표시한 카드는 보지 않는다. */
  const unconfirmedDocs = () => consultWorks().filter((w) => !w.card.done)
    .flatMap((w) => [w.card.docs, ...Object.values(w.partialDocs || {})]).flatMap((d) => [d?.before, d?.after])
    .filter((r) => r?.by === 'panel' && r.docNo && !histDoc(r.docNo));
  const UNCONFIRMED_WAIT_MS = 60 * 1000;
  let unconfirmedAt = 0;
  /**
   * `상신 미확인`을 확인한다(2026-12-24 사용자 지정: "여기 상신 미확인으로 되어 있는데.. 확인을 어떻게 시켜주냐?") — 임시저장·상신은 공문 창에서 사람이 하니 패널은 공문 이력
   * (기안함)을 다시 읽어야 안다. 공문 창에서 일을 보고 패널로 돌아올 때(창이 다시 앞에 설 때 — wire) 미확인 기록이 있으면 공문 이력을 다시 읽는다. 읽으면 카드의 칩이 임시보관·
   * 결재중·결재 완료·반려로 바뀐다(paintHist → paintCards). 1분에 한 번까지만 — 손으로는 공문 이력 칸의 새로고침이 같은 일을 한다.
   */
  function checkUnconfirmed() {
    if (!st.loaded || st.compareTab || st.hist.busy || el.root.classList.contains('hidden')) return;
    if (Date.now() - unconfirmedAt < UNCONFIRMED_WAIT_MS || !unconfirmedDocs().length) return;
    unconfirmedAt = Date.now();
    loadHist({ force: true });
  }

  /** 접힌 줄의 형편 — 읽는 중이면 어느 함을 읽는지, 읽었으면 갈래의 건수와 기간. */
  function paintHistState() {
    const h = st.hist;
    el.histState.textContent = h.busy ? (h.step || '읽는 중…') : h.error ? '읽지 못했습니다' : !h.at ? '펴면 eclass 에서 읽습니다'
      : `${h.all ? '전체' : KINDS[st.kind].label} ${histRows().length}건 · ${rangeText()}`;
  }

  /**
   * 공문 이력 칸 — 근태의 신청 내역처럼 한 건이 카드 하나다(상태 딱지 · 제목 · 양식·기안일, 외부강의등 신고서면 사례금·당해 연도 누적). 누르면 펴져서
   * 본문의 칸(기관·주제·장소·일시·사례금·누적)과 "eclass 에서 열기"가 나온다. 고른 갈래의 것만 보이고 '전체'로 모두 본다.
   */
  function paintHist() {
    const h = st.hist;
    paintHistState();
    // 카드의 공문 칩과 둘 중 하나 안내는 읽어 둔 이력에서 결재 상태를 찾는다.
    paintCards();
    if (st.kind === 'consult' && cur()) paintStageNote(docWork());
    const at = h.at ? new Date(h.at) : null;
    el.histRange.textContent = h.at
      ? `기안일 기준 · ${rangeText()} ${inRange().length}건 · ${pad(at.getHours())}:${pad(at.getMinutes())} 읽음`
      : '기안일 기준 · 완료함·상신함·반려함·임시보관함';
    const now = today();
    el.histSpan.innerHTML = SPANS.map((s) => `<button type="button" class="gm-hist-spanbtn${s === h.span ? ' active' : ''}" data-span="${s}" role="radio" aria-checked="${s === h.span}"`
      + ` title="${escapeHtml(spanTitle(s, now))}"${h.busy ? ' disabled' : ''}>${SPAN_LABEL[s]}</button>`).join('');
    el.histAll.setAttribute('aria-pressed', String(h.all));
    el.histAll.classList.toggle('active', h.all);
    el.histRefresh.disabled = h.busy;
    // 로그인이 풀려 못 읽었으면 까닭 옆에 로그인 고리(근태·회의실의 안내와 같다) — 누르면 로그인 화면을 연다.
    if (h.auth) el.histNote.innerHTML = `${escapeHtml(h.error)} <a href="#" data-act="login">${h.auth.portal === 'expired' ? 'eclass 다시 로그인' : 'eclass 열기'}</a>`;
    else el.histNote.textContent = h.error || h.notes.join(' · ');
    el.histNote.classList.toggle('bad', !!h.error);
    const rows = histRows();
    el.histList.innerHTML = !h.at ? (h.busy ? '<li class="gm-hist-empty">읽는 중…</li>' : '')
      : !rows.length ? `<li class="gm-hist-empty">${h.all ? '이 기간에 기안한 공문이 없습니다.' : `이 기간에 ${KINDS[st.kind].label} 공문이 없습니다 — 전체를 누르면 모든 공문이 보입니다.`}</li>`
        : rows.map(cardHtml).join('');
    paintKindCounts();
  }

  function cardHtml(r) {
    const open = st.hist.open === r.id;
    const state = stateOf(r);
    const rep = r.form === OUTSIDE_FORM ? st.hist.reports[r.id] : null;
    const sub = [r.formName, dotDate(r.date) || r.date, rep?.fee != null ? `사례금 ${won(rep.fee)}` : '', rep?.yearTotal != null ? `당해 연도 누적 ${won(rep.yearTotal)}` : ''].filter(Boolean).join(' · ');
    const head = `<button type="button" class="gm-hist-head" aria-expanded="${open}"><span class="gm-hist-row">`
      + `<span class="gm-hist-st" title="${escapeHtml(r.status || '')}">${escapeHtml(r.status || STATE_LABEL[state] || '상태 모름')}</span>`
      + `<span class="gm-hist-sum">${escapeHtml(r.title || '(제목 없음)')}</span></span><span class="gm-hist-sub">${escapeHtml(sub)}</span></button>`;
    if (!open) return `<li class="gm-hist-item st-${state}" data-id="${escapeHtml(r.id)}">${head}</li>`;
    const line = (k, v) => (v ? `<span><em>${k}</em>${escapeHtml(v)}</span>` : '');
    const when = rep ? [rep.from ? dotDate(rep.from) : '', rep.to && rep.to !== rep.from ? `~ ${dotDate(rep.to)}` : '', rep.start ? `${rep.start} ~ ${rep.end}` : '', rep.hours != null ? `${rep.hours}시간` : ''].filter(Boolean).join(' ') : '';
    const more = rep
      ? [line('기관', rep.org), line('주제', rep.subject), line('장소', rep.place), line('일시', when), line('사례금', rep.fee != null ? won(rep.fee) : ''),
        line('당해 연도 누적', rep.yearTotal != null ? won(rep.yearTotal) : ''), line('당월 누적', rep.monthCount != null ? `${rep.monthCount}회` : ''),
        line('교통·숙박·식비', rep.expenses ? won(rep.expenses) : ''), line('비고', rep.note)].filter(Boolean).join('')
      : [line('문서번호', r.id), line('부서', r.dept), line('완료일', r.done ? dotDate(r.done) : '')].filter(Boolean).join('');
    // 구매 품의(연구업무품의서) 줄이면 우측 하단에 '구매의뢰' — 이 줄을 선행 품의로 구매요청서 초안을 만든다(orderFromRow — 2026-10-17 사용자 지정: "우측 하단에 구매의뢰하기 버튼").
    const order = KINDS.order && kindOf(r) === 'purchase'
      ? '<button type="button" class="ghost small" data-act="order" title="이 품의를 eclass 에서 읽어(품목·금액·구매처·사유·견적서 첨부) 구매요청서(총무팀 수신) 초안을 만듭니다 — 선행 품의 읽기 행위(gongmun.prior)">구매의뢰</button>'
      : '';
    // 임시보관(문서작성중·임시저장) 줄이면 '삭제' — 두 번 눌러 eclass 임시보관함에서 지운다(dropRow, 2026-10-27 사용자 지정: "삭제 기능이 없다.. 임시공문 작성 중인것도 삭제 같이").
    const del = state === 'kept'
      ? `<button type="button" class="ghost small gm-hist-del${delArm === r.id ? ' armed' : ''}" data-act="del"${delBusy ? ' disabled' : ''} title="${delArm === r.id
        ? '한 번 더 누르면 eclass 임시보관함에서 이 공문을 지웁니다' : 'eclass 임시보관함에서 이 공문을 지웁니다(두 번 누르기)'}">${delBusy === r.id ? '지우는 중…' : '삭제'}</button>`
      : '';
    return `<li class="gm-hist-item open st-${state}" data-id="${escapeHtml(r.id)}">${head}<div class="gm-hist-more">${more}`
      + `<div class="gm-actions"><button type="button" class="ghost small" data-act="open" title="전자결재 문서 보기 창을 새 탭에 엽니다">eclass 에서 열기</button>${order}${del}</div></div></li>`;
  }

  /** 카드를 누르면 펴고, 'eclass 에서 열기'는 문서 보기 창을 새 탭에 연다. '구매의뢰'(구매 품의 줄)는 그 줄을 선행 품의로 구매의뢰 초안을 만든다. '삭제'(임시보관 줄)는 dropRow. */
  function onHistClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-act="open"], [data-act="order"], [data-act="del"], .gm-hist-head') : null;
    const li = btn?.closest('[data-id]');
    const row = li && st.hist.rows.find((r) => r.id === li.dataset.id);
    if (!row) return;
    if (btn.dataset.act === 'open') {
      chrome.tabs.create({ url: viewUrl(row) });
      logEvent('gongmun', true, `공문 열기 · ${row.id} · ${row.title}`);
      return;
    }
    if (btn.dataset.act === 'order') {
      orderFromRow(row);
      return;
    }
    if (btn.dataset.act === 'del') {
      dropRow(row);
      return;
    }
    st.hist.open = st.hist.open === row.id ? '' : row.id;
    paintHist();
  }

  /**
   * 행위 gongmun.delete(actions/spec/gongmun/delete.yaml — 확인 있음)로 eclass 임시보관함에서 그 문서번호를 지운다. 실행기(src/gmdelete.js deleteTemp)가 작성일로 검색해
   * 문서번호가 똑같은 줄 하나만 지우고 다시 읽어 확인한다 — 못 지우면 던진다. 활동 로그 한 줄은 디스패처가 남긴다. 부른 쪽의 누름이 확인(confirmed: record.hash)이다.
   * 지웠으면(처음부터 없었어도) 공문 이력에서 그 줄을 뺀다.
   * @returns {Promise<{ok: true, absent: boolean, title: string}>}
   */
  async function deleteDraft({ id, date = '', title = '' }, why) {
    const aid = 'gongmun.delete';
    const { record } = actions.build(aid, { input: { id, date: date || null, title: String(title || '').slice(0, 200) || null }, preset: await presetFor(aid) });
    const head = `${why} · ${id}${title ? ` · ${title}` : ''}`;
    const res = await actions.run(record, {
      confirmed: record.hash, text: head,
      outcome: async (r) => ({ text: `${head}${r.absent ? ' · 이미 없었음' : ''}` }),
    });
    if (st.hist.rows.some((r) => r.id === id)) {
      st.hist.rows = st.hist.rows.filter((r) => r.id !== id);
      if (st.hist.open === id) st.hist.open = '';
      saveHist();
      paintHist();
    }
    dropPanelDocs(id);
    return res;
  }

  /**
   * 임시보관함에서 지운 공문 — 패널이 그 문서번호로 남긴 자문 카드의 공문 기록(by panel)도 걷는다. 사람이 고른 기록(by user)은 둔다(2026-12-19 fable·astra 협의 —
   * 쓰다 버린 자문 전 공문이 카드에 남아 자문 후 공문의 개인 서류를 말없이 막지 않게). 걷으면 칩·둘 중 하나 안내·자문 후 첨부 줄이 따라간다.
   */
  function dropPanelDocs(id) {
    const key = String(id || '').trim().toUpperCase();
    if (!key) return;
    let dropped = false;
    for (const x of consultWorks()) {
      for (const [person, docs] of Object.entries(x.partialDocs || {})) {
        for (const stage of ['before', 'after']) {
          if (docs[stage]?.by === 'panel' && docs[stage].docNo.toUpperCase() === key) {
            delete docs[stage];
            dropped = true;
          }
        }
        if (!docs.before && !docs.after) delete x.partialDocs[person];
      }
      if (x.partialDocs && !Object.keys(x.partialDocs).length) delete x.partialDocs;
      const docs = x.card?.docs;
      const stages = ['before', 'after'].filter((k) => docs?.[k]?.by === 'panel' && docs[k].docNo.toUpperCase() === key);
      if (!stages.length) continue;
      for (const k of stages) delete docs[k];
      if (!docs.before && !docs.after) delete x.card.docs;
      shareDocs(x.card);
      dropped = true;
    }
    if (!dropped) return;
    paintCards();
    saveWork();
    if (st.kind === 'consult' && cur()) {
      paintLive();
      paintWrite();
    }
  }

  /** 임시보관 카드의 '삭제' — 처음 누르면 붉어지고(3초) 그 안에 다시 누르면 지운다(2026-10-27). */
  async function dropRow(row) {
    if (delBusy || stateOf(row) !== 'kept') return;
    clearTimeout(delTimer);
    if (delArm !== row.id) {
      delArm = row.id;
      delTimer = setTimeout(() => { delArm = ''; paintHist(); }, 3000);
      paintHist();
      return;
    }
    delArm = '';
    delBusy = row.id;
    paintHist();
    setStatus(`${row.id} 를 eclass 임시보관함에서 지우는 중…`);
    try {
      const r = await deleteDraft(row, '임시보관 공문 삭제');
      setStatus(r.absent ? `${row.id} 는 eclass 임시보관함에 이미 없습니다 — 공문 이력에서 뺐습니다.` : `임시보관 공문을 지웠습니다 — ${row.id} · ${row.title || '(제목 없음)'}`);
    } catch (err) {
      setStatus(`임시보관 공문을 지우지 못했습니다 — ${err instanceof ActionError ? err.problems.join(' · ') : err.message}`, 'error');
    } finally {
      delBusy = '';
      paintHist();
    }
  }

  /** 접힌 칸을 펴면 읽는다(읽어 둔 것이 묵었으면 다시). */
  function onHistToggle() {
    if (el.histBox.open) loadHist();
  }

  /** 기간 단추(3개월·올해·1y·2y) — 고른 기간을 남기고, 읽어 둔 것이 그 기간을 덮지 못하면 다시 읽는다(좁히면 걸러 보이기만). */
  function onHistSpanClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-span]') : null;
    if (!btn || btn.disabled) return;
    const span = btn.dataset.span;
    if (!SPANS.includes(span) || span === st.hist.span) return;
    st.hist.span = span;
    saveHist();
    paintHist();
    loadHist();
  }

  function toggleHistAll() {
    st.hist.all = !st.hist.all;
    paintHist();
  }

  /* ---------------------------------------------------------- 구매의뢰(구매요청서) — 구매 품의와 연동 */

  /**
   * 구매의뢰(구매요청서 — 총무팀 수신) 초안을 구매 품의에서 만든다(src/gongmun.js 의 orderFromPurchase — 2026-10-17 사용자 지정: "그 의뢰서는 구매공문과 연동되어야
   * 하고, 우측 하단에 구매의뢰하기 버튼을 넣던지, 구매할때 같이 작성할 수 있던지"). 구매 초안의 품목·합계·구매처·사유가 옮겨 가고, 읽은 문서(files·parts·cut·source)와
   * 과제도 함께 가 같은 견적서가 첨부된다. 이미 있던 구매의뢰 초안은 덮는다. touched 는 빈 목록 — 셈하는 칸(수요시기·특기사항·계정과목명·첨부자료 안내문구)을 orderAuto 가 새로 채우게.
   * @param {object|null} from 구매 갈래의 작업(st.work.purchase 꼴). 없으면 빈 구매 초안으로(문서번호·제목만 선행 품의 칸에 — 읽은 문서 없음).
   * @param {{doc?: object|null, project?: string}} [opts] doc 은 공문 이력의 구매 품의 줄(문서번호·제목 → 선행 품의 칸), project 는 from 이 없을 때 고를 과제
   */
  function seedOrder(from, { doc = null, project = '' } = {}) {
    const base = from || { draft: blankDraft('purchase', { me: me() }), project };
    st.work.order = {
      ...slotFor('order', st.work.order),
      draft: orderFromPurchase(base.draft, { me: me(), doc }), notes: [], touched: [], project: base.project || '', title: null, body: null,
      files: base.files || [], text: base.text || '', parts: base.parts || [], cut: base.cut || null,
      source: from ? { ...(base.source || {}) } : { label: '직접 입력', from: '', via: '', summary: '' },
    };
    delete st.blocked.order;
    saveWork();
  }

  /** 구매의뢰 갈래로 간다 — 이미 그 갈래면(공문 이력 '전체'에서 누름) 새 초안으로 다시 그린다. 상태줄에 무엇으로 만들었는지 적는다. */
  function showOrder(msg) {
    if (st.kind === 'order') {
      renderFields();
      paintDraft({ fold: true });
      paintIntake();
      paintHist();
    } else {
      setKind('order');
    }
    setStatus(msg);
  }

  /** 공문 작성 줄의 '구매의뢰 작성'(연동 1 — 구매할 때 같이 작성) — 지금 구매 초안으로. */
  function orderFromHere() {
    const w = cur();
    if (st.kind !== 'purchase' || !w || !KINDS.order) return;
    seedOrder(w, { doc: null });
    logEvent('gongmun', true, `구매의뢰 초안 · 구매 품의 초안에서 · ${w.draft.gist || '(품목 없음)'}`);
    showOrder('구매의뢰서 초안을 구매 품의에서 만들었습니다 — 계정과목·I/O 코드·납품장소를 적고 공문 작성을 누르세요');
  }

  /**
   * 공문 이력 카드의 '구매의뢰'(연동 2 — 우측 하단) — 그 줄(연구업무품의서 구매·구독 품의)을 선행 품의로 구매의뢰 초안을 만든다. 행위 gongmun.prior(actions/spec/gongmun/prior.yaml —
   * 조회라 확인 없음)의 기록으로 가고, 실행기(actions/runners/gongmun.js → src/gmprior.js readPrior)가 eclass 에서 그 품의의 본문(품목·사양·수량·금액·구매처·구매계정·용도·사유)과
   * 첨부(견적서 PDF)를 읽어 구매의뢰 초안·첨부·과제(Job Id·과제명·별명으로 고름)를 돌려준다(2026-10-17 사용자 지정: 문서번호·제목만 옮기던 것을 보고 "다른 것들이 들어가 있지를 않네?" →
   * "이것도 명세서를 만든 다음에 러너로 실행하도록"). 첨부는 원본 첨부(파일 그대로 올림 — 읽기에는 보내지 않음)로 둔다. 못 읽으면(로그인·모양이 다름·네트워크) 문서번호·제목만
   * 선행 품의 칸에 넣고 왜 못 읽었는지 적는다. 활동 로그 한 줄은 디스패처가 남긴다(outcome 이 품목·첨부·과제 수를 적는다).
   */
  async function orderFromRow(row) {
    if (!KINDS.order || st.busy) return;
    const id = 'gongmun.prior';
    let record;
    try {
      ({ record } = actions.build(id, { input: { id: row.id, form: row.form || RESEARCH_FORM, title: row.title || '' }, preset: await presetFor(id) }));
    } catch (err) {
      const entry = err instanceof ActionError && actions.has(err.action) ? actions.entry(err.action) : null;
      setStatus(`선행 품의를 읽을 수 없습니다 — ${problemsOf(err, entry, JUMPS).join(' · ')}`, 'error');
      paintJumps(el.status, jumpsOf(err, entry, JUMPS));
      return;
    }
    st.busy = true;
    setStatus(`선행 품의 ${row.id} 를 eclass 에서 읽는 중…`);
    const head = `선행 품의 읽기 · ${row.id} · ${row.title}`;
    let res = null;
    let why = '';
    try {
      res = await actions.run(record, {
        projects: choices().map((p) => ({ name: p.name, job: p.job || '', alias: p.alias || '', code: p.code || '' })),
        text: head,
        outcome: async (r) => ({ text: `${head} · 품목 ${r.doc?.items ?? 0}건${r.files?.length ? ` · 첨부 ${r.files.length}개` : ''}${r.project ? ` · 과제 ${r.project}` : ''}${r.notes?.length ? ` · ${r.notes.join(' / ')}` : ''}` }),
      });
    } catch (err) {
      why = err.message;
    } finally {
      st.busy = false;
    }
    if (!res) {
      seedOrder(null, { doc: row, project: st.work.purchase?.project || '' });
      showOrder(`선행 품의 ${row.id} 를 읽지 못해(${why}) 문서번호·제목만 넣었습니다 — 견적서를 넣고 품목·합계·계정과목·I/O 코드·납품장소를 적으세요`);
      return;
    }
    // 첨부는 받은 파일 그대로(원본 첨부 — 묶은 PDF 에 들지 않고 파일째 올라간다, 읽기에는 보내지 않는다). 첨부 목록은 견적서로 시작하는 이름은 '견적서', 그 밖은 파일 이름으로.
    const files = (res.files || []).map((f) => ({ name: f.name, type: f.type, size: f.size, dataUrl: `data:${f.type};base64,${toBase64(f.bytes)}`, original: true, attachOnly: true }));
    const attach = [];
    for (const f of files) {
      const label = /^견적/i.test(f.name) ? '견적서' : originalLabel(f.name);
      const g = attach.find((a) => a.label === label);
      if (g) g.files.push(f.name);
      else attach.push({ label, files: [f.name], original: true });
    }
    st.work.order = {
      ...slotFor('order', st.work.order),
      draft: { ...res.draft, attach: attach.length ? attach : res.draft.attach }, notes: [...(res.notes || [])], touched: [], project: res.project || st.work.purchase?.project || '',
      title: null, body: null, files, text: res.doc?.text || '', parts: [], cut: null,
      source: { label: '선행 품의', from: `${row.id} · ${row.title}${files.length ? ` · ${files.map((f) => f.name).join(', ')}` : ''}`, via: 'eclass', summary: res.doc?.summary || '' },
    };
    delete st.blocked.order;
    saveWork();
    showOrder(`구매의뢰서 초안을 선행 품의 ${row.id}(${row.title})의 본문${files.length ? '과 첨부' : ''}으로 만들었습니다 — 계정과목·I/O 코드·납품장소를 확인하고 공문 작성을 누르세요`);
  }

  /* ---------------------------------------------------------- 에이전트(공문 검색) */

  /** 찾은 것을 다시 읽지 않고 쓰는 시간 — 같은 조건(방향·기간·서버에 보낸 말)이면 그 안에는 저장소의 것을 보인다. 찾기 단추는 늘 다시 읽는다. */
  const SEARCH_FRESH_MS = 10 * 60 * 1000;
  /** 에이전트 갈래가 켜져 있는가 — 비교작성 탭에는 없다. */
  const agentOn = () => st.search.on && !st.compareTab;
  /** 보일 줄 — 읽어 둔 줄 가운데 모든 찾을 말이 제목에 드는 것(src/gmsearch.js 의 filterRows). */
  const searchRows = () => filterRows(st.search.rows, st.search.terms);
  const searchPeriod = () => periodOf(st.search, today());

  function saveSearch() {
    const { on, dir, span, from, to, label, text, keyword, terms, at, read, rows, notes } = st.search;
    later('search', () => chrome.storage.local.set({ [SEARCH_KEY]: { on, dir, span, from, to, label, text, keyword, terms, at, read, rows, notes } }));
  }

  /** 갈래 줄과 검색 카드만 남긴다(sidepanel.css 의 .gongmun.agent) — 작성 쪽의 칸은 그대로 두고 가리기만 한다. */
  function paintMode() {
    const on = agentOn();
    el.root.classList.toggle('agent', on);
    el.search.hidden = !on;
  }

  /** 에이전트 갈래로(2026-10-12 사용자 지정) — 처음이거나 읽어 둔 것이 묵었으면 찾는다(같은 조건을 SEARCH_FRESH_MS 안에 읽었으면 그대로). */
  function enterAgent() {
    if (st.compareTab) return;
    if (!st.search.on) {
      st.search.on = true;
      saveSearch();
    }
    setStatus('');
    paintKinds();
    paintMode();
    paintSearch();
    runSearch();
  }

  function leaveAgent() {
    if (!st.search.on) return;
    st.search.on = false;
    saveSearch();
    paintKinds();
    paintMode();
  }

  /**
   * 공문을 찾는다(2026-10-12 사용자 지정: "에이전트 … 공문검색 … 받은공문, 보낸 공문"). 말(text)이 있으면 방향·기간·찾을 말로 풀어(src/gmsearch.js 의 parseQuery)
   * 고른 것에 얹고, 받은 공문이면 결재함 다섯 함, 보낸 공문이면 기안함 네 함을 제목 검색 포스트백으로 읽는다(src/gmlist.js 의 listBoxes — 서버에는 가장 긴 말
   * 하나, 모든 말은 제목에서 거른다). force 가 아니면 같은 조건을 SEARCH_FRESH_MS 안에 읽었으면 다시 읽지 않는다.
   */
  async function runSearch({ force = false, text = null } = {}) {
    const s = st.search;
    if (s.busy) return;
    const now = today();
    if (text != null) {
      const q = parseQuery(text, { today: now, dir: s.dir, span: s.span, from: s.from, to: s.to, label: s.label });
      Object.assign(s, { text, dir: q.dir, span: q.span, from: q.from, to: q.to, label: q.label, keyword: q.keyword, terms: q.terms, open: '' });
      saveSearch();
    }
    const p = searchPeriod();
    const want = { dir: s.dir, from: p.from, to: p.to, keyword: s.keyword };
    if (!force && s.at && Date.now() - s.at < SEARCH_FRESH_MS && sameRead(s.read, want)) {
      paintSearch();
      return;
    }
    s.busy = true;
    s.error = '';
    s.step = '';
    paintSearch();
    try {
      const got = await listBoxes({ boxes: DIR_BOXES[s.dir], from: p.from, to: p.to, keyword: s.keyword, onBox: (box) => { s.step = `${BOXES[box].label} 읽는 중…`; paintSearchState(); } });
      s.rows = got.rows;
      s.notes = got.notes;
      s.read = want;
      s.at = Date.now();
      saveSearch();
      logEvent('gongmun', true, `공문 검색 · ${DIR_LABEL[s.dir]} · ${p.label}${s.terms.length ? ` · ${s.terms.join(' ')}` : ''} · ${searchRows().length}건${got.notes.length ? ` · ${got.notes.join(' / ')}` : ''}`);
    } catch (err) {
      s.error = err.message;
      logEvent('gongmun', false, `공문 검색 실패 · ${err.message}`);
    } finally {
      s.busy = false;
      s.step = '';
      paintSearch();
    }
  }

  /** 상태 줄 — 읽는 중이면 어느 함을 읽는지, 읽었으면 방향·기간·찾을 말·건수·읽은 시각. */
  function paintSearchState() {
    const s = st.search;
    const p = searchPeriod();
    const words = s.terms.length ? ` · ${s.terms.map((t) => `'${t}'`).join(' ')}` : '';
    const at = s.at ? new Date(s.at) : null;
    el.searchState.textContent = s.busy ? (s.step || '읽는 중…') : !s.at ? `${DIR_LABEL[s.dir]} · ${p.label}${words}`
      : `${DIR_LABEL[s.dir]} · ${p.label}${words} · ${searchRows().length}건 · ${pad(at.getHours())}:${pad(at.getMinutes())} 읽음`;
  }

  /** 검색 카드 — 받은·보낸, 기간(말로 적은 기간이면 그 말이 단추 자리에 선다), 상태 줄, 못 읽은 함, 찾은 공문 카드(공문 이력과 같은 꼴). */
  function paintSearch() {
    const s = st.search;
    const now = today();
    el.searchDir.innerHTML = DIRS.map((d) => `<button type="button" class="gm-hist-spanbtn${d === s.dir ? ' active' : ''}" data-dir="${d}" role="radio" aria-checked="${d === s.dir}"`
      + ` title="${escapeHtml(DIR_TITLE[d])}"${s.busy ? ' disabled' : ''}>${DIR_LABEL[d]}</button>`).join('');
    el.searchSpan.innerHTML = SPANS.map((sp) => `<button type="button" class="gm-hist-spanbtn${sp === s.span ? ' active' : ''}" data-span="${sp}" role="radio" aria-checked="${sp === s.span}"`
      + ` title="${escapeHtml(spanTitle(sp, now))}"${s.busy ? ' disabled' : ''}>${SPAN_LABEL[sp]}</button>`).join('')
      + (s.span === CUSTOM ? `<span class="gm-hist-spanbtn active" role="radio" aria-checked="true" title="말로 적은 기간 — ${escapeHtml(`${s.from} ~ ${s.to}`)}">${escapeHtml(searchPeriod().label)}</span>` : '');
    el.searchGo.disabled = s.busy;
    paintSearchState();
    el.searchNote.textContent = s.error || s.notes.join(' · ');
    el.searchNote.classList.toggle('bad', !!s.error);
    const rows = searchRows();
    const p = searchPeriod();
    el.searchList.innerHTML = !s.at ? (s.busy ? '<li class="gm-hist-empty">읽는 중…</li>' : '')
      : !rows.length ? `<li class="gm-hist-empty">${escapeHtml(p.label)}${p.label.endsWith('부터') ? '' : '에'} ${s.terms.length ? `'${escapeHtml(s.terms.join(' '))}' 이 든 ` : ''}${DIR_LABEL[s.dir]}이 없습니다.</li>`
        : rows.map(searchCardHtml).join('');
  }

  /** 찾은 공문 한 건 — 상태 딱지 · 제목, 아래에 함·양식·기안자(받은 공문)·기안일. 누르면 문서번호·기안자·부서·기안일·완료일과 'eclass 에서 열기'. */
  function searchCardHtml(r) {
    const open = st.search.open === r.id;
    const state = stateOf(r);
    const sub = [BOXES[r.box]?.label, r.formName, st.search.dir === 'in' ? r.name : '', dotDate(r.date) || r.date].filter(Boolean).join(' · ');
    const head = `<button type="button" class="gm-hist-head" aria-expanded="${open}"><span class="gm-hist-row">`
      + `<span class="gm-hist-st" title="${escapeHtml(r.status || '')}">${escapeHtml(r.status || STATE_LABEL[state] || '상태 모름')}</span>`
      + `<span class="gm-hist-sum">${escapeHtml(r.title || '(제목 없음)')}</span></span><span class="gm-hist-sub">${escapeHtml(sub)}</span></button>`;
    if (!open) return `<li class="gm-hist-item st-${state}" data-id="${escapeHtml(r.id)}">${head}</li>`;
    const line = (k, v) => (v ? `<span><em>${k}</em>${escapeHtml(v)}</span>` : '');
    const more = [line('문서번호', r.id), line('기안자', r.name), line('부서', r.dept), line('기안일', r.date ? dotDate(r.date) : ''), line('완료일', r.done ? dotDate(r.done) : '')].filter(Boolean).join('');
    return `<li class="gm-hist-item open st-${state}" data-id="${escapeHtml(r.id)}">${head}<div class="gm-hist-more">${more}`
      + '<div class="gm-actions"><button type="button" class="ghost small" data-act="open" title="전자결재 문서 보기 창을 새 탭에 엽니다">eclass 에서 열기</button></div></div></li>';
  }

  function onSearchGo() {
    runSearch({ force: true, text: el.searchText.value.trim() });
  }

  /** 말 칸의 Enter — 한글을 조합하는 중(isComposing)이면 아니다. */
  function onSearchKey(e) {
    if (e.key !== 'Enter' || e.isComposing || e.shiftKey) return;
    e.preventDefault();
    onSearchGo();
  }

  function onSearchDirClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-dir]') : null;
    if (!btn || btn.disabled) return;
    const dir = btn.dataset.dir;
    if (!DIRS.includes(dir) || dir === st.search.dir) return;
    Object.assign(st.search, { dir, open: '' });
    saveSearch();
    runSearch();
  }

  /** 기간 단추 — 말로 적은 기간(custom)은 버리고 그 단추의 기간으로. */
  function onSearchSpanClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-span]') : null;
    if (!btn || btn.disabled) return;
    const span = btn.dataset.span;
    if (!SPANS.includes(span) || span === st.search.span) return;
    Object.assign(st.search, { span, from: '', to: '', label: '', open: '' });
    saveSearch();
    runSearch();
  }

  /** 카드를 누르면 펴고, 'eclass 에서 열기'는 문서 보기 창을 새 탭에 연다(공문 이력과 같다). */
  function onSearchListClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-act="open"], .gm-hist-head') : null;
    const li = btn?.closest('[data-id]');
    const row = li && st.search.rows.find((r) => r.id === li.dataset.id);
    if (!row) return;
    if (btn.dataset.act === 'open') {
      chrome.tabs.create({ url: viewUrl(row) });
      logEvent('gongmun', true, `공문 열기 · ${row.id} · ${row.title}`);
      return;
    }
    st.search.open = st.search.open === row.id ? '' : row.id;
    paintSearch();
  }

  /**
   * 작성 내용 탭의 사례비 누계 줄(외부활동) — 지금까지 받은 금액은 eclass 에서 읽은 올해 외부강의등 신고서 가운데 가장 늦은 것의 "당해 연도 사례금 누적 합계"
   * (src/gmlist.js 의 outsideSummary, 2026-10-11 사용자 지정: "마지막 신청일 때 지금까지 받은 금액이 있고 추가로 받는 금액 … 합계를 여기서"). 거기에 이번 사례비
   * (읽은 칸)를 더한 것이 합계다. 이력을 아직 읽지 않았으면 여기서 한 번 읽는다(tried).
   */
  function paintFeeSum() {
    const w = cur();
    const show = !!w && isOutside();
    el.feeSum.classList.toggle('hidden', !show);
    if (!show) {
      el.feeSum.innerHTML = '';
      return;
    }
    const h = st.hist;
    // 이력을 아직 안 읽었거나, 읽어 둔 신고서가 직급·담당 연락처를 읽기 전 것이면 한 번 읽는다(새 신고서의 셈하는 칸이 거기서 온다).
    if (!h.busy && !h.tried && (!h.at || staleReports().length)) loadHist();
    const s = outsideSummary(reportsOf(), { fee: moneyOf(w.draft.fee), today: today() });
    const bit = (label, value, note = '', title = '') => `<span${title ? ` title="${escapeHtml(title)}"` : ''}>${label} <b>${escapeHtml(value)}</b>${note ? `<small>${escapeHtml(note)}</small>` : ''}</span>`;
    // 기호(+·=)는 칩 안에 둔다 — 좁은 패널에서 줄이 바뀌어도 기호만 줄 끝에 남지 않게.
    const op = (sign) => `<em class="gm-fee-op" aria-hidden="true">${sign}</em> `;
    const mine = (sign) => (s.fee != null ? bit(`${sign}이번`, won(s.fee), '', '읽은 칸의 사례비') : `<span class="gm-miss">${sign}이번 사례비 없음</span>`);
    const parts = ['<strong>사례비 누계</strong>'];
    if (!h.at) {
      parts.push(`<span class="gm-miss">${h.busy ? `공문 이력을 읽는 중입니다${h.step ? ` — ${escapeHtml(h.step)}` : '…'}` : h.error ? `공문 이력을 읽지 못했습니다 — ${escapeHtml(h.error)}` : '공문 이력을 아직 읽지 않았습니다'}</span>`, mine(''));
    } else {
      const note = s.basis ? `${dotDate(s.basis.date)} 외부강의등 신고서의 당해 연도 누적` : `${s.year}년 외부강의등 신고서 없음`;
      parts.push(bit('지금까지', won(s.sofar), note, '올해 올린 외부강의등 신고서 가운데 가장 늦은 것의 "당해 연도 사례금 누적 합계"'), mine(op('+')),
        bit(`${op('=')}합계`, won(s.total), '', '다음 신고서의 당해 연도 사례금 누적 합계에 적을 값'));
    }
    parts.push(`<button type="button" class="ghost small" data-act="ledger" title="공문 이력 — eclass 기안함에서 읽은 내 공문">${h.busy ? '읽는 중…' : '이력'}</button>`);
    // 신고서의 '3회 초과시 사전 신고 완료' 칸은 작성기가 고르지 않는다 — 넘었으면 사람이 고르라고 적는다.
    const nth = moneyOf(w.draft.monthCount);
    if (nth > 3) parts.push(`<span class="gm-note">당월 ${nth}회째 — 3회를 넘으면 사전 신고를 마치고 창에서 '3회 초과시 사전 신고 완료' 를 고르세요</span>`);
    el.feeSum.innerHTML = parts.join('');
  }

  /** 사례비 누계 줄의 '이력' — 공문 이력 칸을 펴고 거기로 간다(펴면 읽는다). */
  function onFeeSumClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-act="ledger"]') : null;
    if (!btn) return;
    el.histBox.open = true;
    loadHist();
    el.histBox.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  /* ---------------------------------------------------------- 자문 전 · 자문 후 */

  // 자문 후 공문에 붙일 의견서의 형편 — 장부에서 읽은 것이라 저장하지 않는다. key 는 읽을 때의 카드와 배정이다(바뀌면 다시 읽는다).
  const op = { key: '', busy: false, people: [], error: '' };
  const expertsOf = (w) => (w.consult?.edited ? w.consult.experts : casesOf(w.draft.cases));
  /** 메일의 위원 주소·맡은 문건 → 이 카드의 위원 차례(아니면 -1). */
  const orderOf = (w) => w.merge ? mergedOrder(w.merge.parts, consultWorks(), mailBox.state.all)
    : (address, topics) => expertOf(address, topics, w, consultWorks().filter((x) => x !== w));
  const OPINION_STATE = { gone: '메일을 완료해 첨부가 지워짐', empty: '첨부 없음', waiting: '회신 없음' };

  /** 위원마다 한 줄 — 같은 사람이 표에 여러 번 있으면 한 번. state 는 ready 또는 왜 없는지의 글이다. */
  function opinionRows(w, people) {
    const rows = new Map();
    const policy = personalPolicy(w);
    const list = w.merge ? w.merge.members.map(p => p.expert) : expertsOf(w);
    list.forEach((e, i) => {
      const name = String(e.name || '').trim();
      const key = w.merge ? i : [name, e.org, e.email].join('|');
      if (!name || rows.has(key)) return;
      const hit = people.find((p) => p.order === i);
      // 개인 서류 — 메일 탭의 서류 검사가 받았다고 본 수(consultopinions.js personal). 검사 전이면 checked 가 false.
      const own = hit?.personal;
      const personal = !own ? '' : own.received >= own.total ? 'all' : !own.checked && hit.state === 'ready' ? 'unchecked' : `${own.received}/${own.total}`;
      const include = typeof policy === 'function' ? policy(i) : policy;
      const missing = w.merge ? '일치하는 회신 추적 없음' : '등록된 자문 메일 없음';
      rows.set(key, { name, hit, why: !hit ? missing : OPINION_STATE[hit.state] || '', personal,
        include, address: hit?.address || e.email || key });
    });
    return [...rows.values()];
  }

  const opinionKey = (w) => JSON.stringify([cardId(), w.merge?.key, w.draft.cases]);
  const personalRows = rows => [...new Map(rows.filter(r => r.include).map(r => [r.address, r])).values()];

  async function loadOpinions(fresh = false) {
    const w = docWork();
    if (!isAfter(w) || (op.busy && op.key === opinionKey(w))) return;
    const key = opinionKey(w);
    Object.assign(op, { key, busy: true, error: '', people: [] });
    paintStage(w);
    let people = [], error = '';
    try {
      if (!consultOpinions) throw new Error('메일 탭과 이어지지 않았습니다.');
      ({ people } = await consultOpinions(orderOf(w), { fresh }));
    } catch (err) {
      error = `받은 의견서를 확인하지 못했습니다. ${err.message}`;
    }
    if (op.key !== key) return;   // 그 사이 카드나 배정이 바뀌어 다시 읽고 있다
    Object.assign(op, { busy: false, people, error });
    if (isAfter(docWork()) && opinionKey(docWork()) === key) paintStage(docWork());
  }

  function paintStage(w) {
    const on = st.kind === 'consult' && !!w;
    const after = on && isAfter(w);
    el.stage.hidden = !on;
    el.stageBefore.setAttribute('aria-pressed', String(!after));
    el.stageAfter.setAttribute('aria-pressed', String(after));
    el.opinions.hidden = !after;
    if (on) paintStageNote(w);
    if (!after) return;
    if (op.key !== opinionKey(w)) { loadOpinions(); return; }
    const rows = opinionRows(w, op.people);
    const left = rows.filter((r) => r.why);
    // 자문 전 공문이 없는 카드는 개인 서류도 붙인다 — 몇 명분을 받았는지(메일 탭 서류 검사 기준)와 덜 받은 위원(회신이 온 위원만 — 회신이 없는 위원은 위 줄에 있다).
    const personal = personalRows(rows);
    const own = personal.filter((r) => r.personal === 'all');
    const repeated = new Set(rows.map(r => r.address)).size < rows.length;
    const short = personal.filter((r) => !r.why && r.personal !== 'all')
      .map((r) => `${r.name} — 개인 서류 ${r.personal === 'unchecked' ? '확인 전' : r.personal ? `${r.personal}종` : '없음'}`);
    const notes = [...left.map((r) => `${r.name} — ${r.why}`), ...short];
    el.opinionsFresh.disabled = op.busy;
    el.opinionsText.classList.toggle('error', !!op.error);
    el.opinionsText.innerHTML = op.busy ? '메일로 받은 자문의견서를 확인하는 중…' : op.error ? escapeHtml(op.error)
      : `회신 첨부를 받은 ${repeated ? '배정' : '위원'} <b>${rows.length - left.length}/${rows.length}${repeated ? '건' : '명'}</b>${personal.length ? ` · 개인 서류 <b>${own.length}/${personal.length}명</b>` : ''}`
        + (notes.length ? `<small>${notes.map((t) => escapeHtml(t)).join('<br>')}</small>` : '');
  }

  /** 둘 중 하나만(2026-12-19 사용자 지정: "2개중 하나 만 하면 되거든") — 카드에 다른 쪽 공문이 기록돼 있으면 한 줄. 막지는 않는다. */
  // 자문 후 쪽에서는 그 자문 전 기록 때문에 개인 서류를 붙이지 않는다는 것과 고치는 자리까지 적는다(2026-12-19 fable·astra 협의 — 쓰다 버린 자문 전 공문이 개인 서류를
  // 말없이 막지 않게). 상태는 읽어 둔 이력만 본다(docStateLabel — 패널이 남겼는데 이력에 없으면 상신 미확인).
  function paintStageNote(w) {
    const after = isAfter(w);
    const other = after ? 'before' : 'after';
    if (w.merge || w.partialDocs) {
      const members = w.merge?.members || sourcePeople(w);
      const names = members.filter(p => p.docs[other]).map(p => p.expert.name);
      el.stageNote.hidden = !names.length;
      el.stageNote.textContent = names.length ? `${STAGE_LABEL[other]} 기록이 있는 위원 · ${names.join(', ')}${after ? ' — 해당 배정의 개인 서류는 제외합니다.' : ''}` : '';
      return;
    }
    const rec = st.kind === 'consult' ? w?.card?.docs?.[other] : null;
    el.stageNote.hidden = !rec;
    if (!rec) { el.stageNote.textContent = ''; return; }
    const said = [rec.docNo, docStateLabel(rec, histDoc)].filter(Boolean).join(' · ');
    el.stageNote.textContent = `이 카드는 ${STAGE_LABEL[other]}을 했습니다${said ? `(${said})` : ''} — 둘 중 하나만 하면 됩니다.`
      + (after ? ' 그래서 개인 서류는 붙이지 않습니다 — 상신하지 않은 공문이면 카드의 ⋯ 공문 칸에서 고치세요.' : '');
  }

  /** 자문 전 ↔ 자문 후 — 직접 고친 제목·본문은 시점마다 따로 남긴다(otherDoc 이 보이지 않는 쪽의 것). */
  function setStage(stage) {
    const w = cur();
    if (!w || st.kind !== 'consult' || (stage === 'after') === isAfter(w)) return;
    if (st.writing) return setStatus('공문 작성이 끝난 뒤 바꿔 주세요.');
    const other = w.otherDoc || {};
    w.otherDoc = { title: w.title ?? null, body: w.body ?? null };
    w.title = other.title ?? null;
    w.body = other.body ?? null;
    if (stage === 'after') w.stage = 'after';
    else delete w.stage;
    op.key = '';
    saveWork();
    paintWrite();
    paintTpl();
    paintLive();
  }

  /* ---------------------------------------------------------- 공문 */

  function paintDoc(blocked = false) {
    const w = docWork();
    const show = !!w && !blocked;
    el.doc.classList.toggle('hidden', !show);
    paintView();
    if (!show) return;
    paintStage(w);
    const tpl = tplOf();
    const ctx = docCtxOf(w);
    const draft = docDraft(w);
    const c = compose(st.kind, draft, ctx, tpl);
    // 내 양식으로 만든 공문이면 그 이름도 — 어느 틀로 만들었는지(2026-10-25).
    el.formName.textContent = tpl.id ? `${formLabel(tpl.form)} · ${tpl.name}` : formLabel(tpl.form);
    // 칸이 정해진 폼(외부강의등 신고서)은 본문이 없고 칸마다 넣는다 — 본문 칸은 넣을 칸의 미리보기라 고칠 수 없다(고치면 양식에 들어가지 않으니). 말은 폼의 이름으로(신고서만이 아니다).
    const preview = fieldForm(tpl.form);
    el.body.readOnly = preview;
    const bodyLabel = el.doc.querySelector('label[for="gmBody"]');
    if (bodyLabel) {
      bodyLabel.textContent = preview ? `${formLabel(tpl.form)}에 넣을 칸 (미리보기)` : '본문';
      bodyLabel.title = preview ? '칸마다 양식에 넣습니다 — 고치려면 작성 내용·읽은 내용 탭의 칸에서' : '';
    }
    if (document.activeElement !== el.title) el.title.value = w.title ?? c.title;
    if (document.activeElement !== el.body) {
      const saved = st.kind === 'consult' && w.body != null
        ? refreshConsultFees(refreshConsultOverview(w.body, varsFor(st.kind, draft, ctx), draft.subject), c.body) : w.body;
      el.body.value = preview ? c.body : saved ?? c.body;
    }
    paintBodyTables();
    el.edited.classList.toggle('hidden', w.title == null && (preview || w.body == null));
    const groups = pdfGroups(w);
    el.savePdf.classList.toggle('hidden', !groups.length);
    el.savePdf.textContent = groups.length > 1 ? `첨부 PDF ${groups.length}개 저장 (${groups.map((g) => g.label).join(' · ')})`
      : `${groups[0]?.label || KINDS[st.kind].doc} PDF 저장 (첨부용)`;
    el.steps.innerHTML = stepsHtml(w, tpl);
    paintSet(w);
  }

  /* ---------------------------------------------------------- 문서설정·위임전결 */

  const opt = (value, label, on) => `<option value="${escapeHtml(value)}"${on ? ' selected' : ''}>${escapeHtml(label)}</option>`;

  /** 문서설정·위임전결 칸 — 레시피의 기본값(검색 키워드는 고른 과제의 별명, 출장·외부활동은 갈래 이름)에 이 공문에서 바꾼 것(w.setting·w.rank)을 얹어 보인다. */
  function paintSet(w) {
    const s = docSettingOf(st.kind, st.preset, w.setting, { project: projectOf(w) });
    const d = delegationOf(st.kind, w.draft, { rank: w.rank || '', consultCosts: costsOf(w) });
    el.rank.innerHTML = opt('', `규정대로 — ${d?.auto || RANKS[0]} 전결`, !w.rank) + RANKS.map((r) => opt(r, `${r} 전결`, w.rank === r)).join('');
    el.rankWhy.textContent = d ? `${d.label} · ${d.basis || '금액 무관'} → ${d.auto} 전결${d.unknown ? '(금액을 몰라 맨 아래 구간)' : ''} — ${d.source}` : '';
    el.retention.innerHTML = Object.entries(SETTING_OPTIONS.retention).map(([v, t]) => opt(v, t, v === s.retention)).join('');
    el.receiver.innerHTML = SETTING_OPTIONS.receiver.map((r) => opt(r, r, r === s.receiver)).join('');
    el.scope.innerHTML = Object.keys(SETTING_OPTIONS.scope).map((k) => opt(k, k, k === s.scope)).join('');
    if (document.activeElement !== el.docNoOne) el.docNoOne.value = s.docNo;
    el.docNoOne.placeholder = '공문 설정의 문서번호 부서 코드';
    el.docNoOne.title = s.docNoFrom ? `${s.docNoFrom}에서` : '';
    el.emergency.checked = s.emergency;
    el.approvingOpen.checked = s.approvingOpen;
    el.drm.checked = s.drm;
    if (document.activeElement !== el.tag) el.tag.value = s.tag;
    el.setState.textContent = `전결 ${d?.rank || RANKS[0]} · ${settingText(s)}`;
    el.setReset.disabled = !Object.keys(w.setting || {}).length && !w.rank;
    paintLineSet(w);
  }

  /**
   * 문서설정의 결재선 줄 — 이 공문에 설 과제 책임자(합의자)·참조자를 보이기만 한다. 적는 곳은 R&D 탭이다 — 책임자는 과제 정보, 참조자는 '참여인력'(2026-10-17 까지는
   * '참여연구자 및 행정지원')에서 참조로 고른 사람(그 과제의 공문마다 같은 사람 — 2026-10-16 사용자 지정: "참여연구자 및 행정 지원.. 으로 해서 행정지원 사람 넣을 수
   * 있도록", 참조는 "과제 마다 다름. 구매교육출장 이런거랑 달리")과 계획서 YAML 의 공문.참조자. 줄 끝 단추가 R&D 탭으로 간다.
   * 과제 책임자가 기안자 본인이면 합의는 넣지 않는다(approvalLine — 같은 날 "같으면 입력은 하지 않도록"). 과제를 고르지 않는 갈래(외부활동)에서는 숨는다.
   */
  function paintLineSet(w) {
    const on = usesProject();
    el.lineSet.classList.toggle('hidden', !on);
    if (!on) return;
    const p = projectOf(w);
    const lead = String(p?.lead || '').trim();
    // 참조자 — 과제의 참조자와, 구독 줄의 사용자 가운데 기안자가 아닌 사람(2026-12-23 — 그렇다고 적는다). 결재선과 공문 기록이 같은 것을 쓴다(lineRefs).
    const subUsers = w ? subUserRefs(st.kind, w.draft, me()) : [];
    const refs = lineRefs(p, st.kind, w?.draft, me()).map((n) => (subUsers.includes(n) && !(p ? projectRefs(p, st.kind) : []).includes(n) ? `${n}(구독 사용자)` : n));
    const self = !!lead && lead.replace(/\s/g, '') === String(me() || '').replace(/\s/g, '');
    const out = (node, value, empty) => {
      node.textContent = value || empty;
      node.classList.toggle('empty', !value);
    };
    out(el.lead, lead && (self ? `${lead} (본인 — 합의 없음)` : lead), p ? '없음 — 합의자가 빕니다' : '과제를 고르세요');
    out(el.refs, refs.join(', '), p || refs.length ? '없음' : '과제를 고르세요');
    el.lineGo.hidden = !p?.rnd;
    el.lineWhy.textContent = !p ? '' : p.rnd ? `${p.alias || p.name} 과제의 공문마다 같은 사람이 들어갑니다 — 책임자는 과제 정보, 참조자는 참여인력에서 고칩니다.`
      : '공문 설정의 과제입니다 — 책임자는 공문 설정의 과제 줄에서 고치고, 참조자는 R&D 탭에 과제를 두어야 적을 수 있습니다.';
  }

  /** 문서설정·위임전결을 고쳤을 때 — 레시피 기본값과 다른 것만 이 공문에 남긴다. */
  function onSetInput() {
    const w = cur();
    if (!w) return;
    const base = docSettingOf(st.kind, st.preset, {}, { project: projectOf(w) });
    const now = settingPatch({
      retention: el.retention.value, docNo: el.docNoOne.value, receiver: el.receiver.value, scope: el.scope.value,
      emergency: el.emergency.checked, approvingOpen: el.approvingOpen.checked, drm: el.drm.checked, tag: el.tag.value,
    });
    w.setting = Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== base[k]));
    w.rank = RANKS.includes(el.rank.value) ? el.rank.value : '';
    saveWork();
    paintLive();
  }

  function resetSet() {
    const w = cur();
    if (!w) return;
    w.setting = {};
    w.rank = '';
    saveWork();
    paintLive();
  }

  /** '공문 작성' 이 넣는 것(첨부까지)과, 그 뒤 창에서 사람이 할 일(임시저장·상신). */
  function stepsHtml(w, tpl) {
    const p = projectOf(w);
    const k = KINDS[st.kind];
    const known = FORMS.some((f) => f.id === tpl.form);
    // 첨부는 본문의 ※ 첨부와 같은 문서들이다(교육 안내문·교육 내용 …) — 읽은 것이 없으면 갈래의 기본 문서.
    const groups = pdfGroups(w);
    const consult = st.kind === 'consult';
    const docs = isAfter(w) ? docDraft(w).attach[0].label : consult ? (w.draft.attach || []).map((a) => a.label + (a.count ? ` ${a.count}부` : '')).join(' · ')
      : groups.length ? groups.map((g) => g.label).join(' · ') : [...new Set((w.draft.attach || []).map((a) => a.label).filter(Boolean))].join(' · ') || k.doc;
    // 칸이 정해진 폼(외부강의등 신고서)은 본문 대신 그 폼의 칸(요청인·주제·장소·일시·사례금·누적 …)을 넣는다 — 말은 폼의 이름으로.
    const what = fieldForm(tpl.form) ? `${formLabel(tpl.form)} 칸${hasRows(tpl.form) ? '·표' : ''}` : '본문';
    const list = [
      known ? `<b>공문 작성</b> ${escapeHtml(formLabel(tpl.form))} — ${p ? `과제 ${escapeHtml(p.alias || p.name)} · ` : ''}제목 · ${what} · 문서설정 · 결재선${groups.length || (consult && docs) ? ' · 첨부를' : '을'} 창에 넣습니다`
        : `<b>새 공문 열기</b> ${escapeHtml(formLabel(tpl.form))} — 칸 지도가 없는 양식이라 창만 엽니다`,
      `<b>결재선</b> ${escapeHtml(lineText(approvalLine(lineCtx(w))))}`,
      ...(docs ? [`<b>첨부</b> ${escapeHtml(docs)}${isAfter(w) ? ' — 메일로 받은 위원들의 자문의견서를 PDF 한 파일로 합칩니다.' : consult ? ' — 같은 종류의 문서가 여러 부면 ZIP 하나로 묶습니다.' : groups.length ? ' — 읽은 문서를 문서마다 PDF 로 묶어 창의 파일첨부에 올립니다' : ' — 넣은 문서가 없어 창의 파일첨부로 넣습니다'}`] : []),
      '<b>임시저장</b> 공문 보기로 창을 열어 확인한 뒤 상신',
    ];
    return list.map((x) => `<li>${x}</li>`).join('');
  }

  function onDocInput(e) {
    const w = docWork();
    if (!w) return;
    if (e.target === el.title) w.title = el.title.value;
    else { w.body = el.body.value; paintBodyTables(); }
    if (w.merge) Object.assign(w.merge.edit, { title: w.title, body: w.body });
    else {
      if (cardId() && e.target === el.title) paintCards();
      saveWork();
    }
    el.edited.classList.remove('hidden');
  }

  /** 직접 고친 제목·본문을 버리고 양식으로 다시 만든다. */
  function regen() {
    const w = docWork();
    if (!w) return;
    w.title = null;
    w.body = null;
    if (w.merge) Object.assign(w.merge.edit, { title: null, body: null });
    else saveWork();
    paintLive();
  }

  /** 작성 기록 한 줄 — 됐다 · 안 됐다 · 건너뜀(첨부할 파일이 없음) · 하는 중. */
  const stepLi = (x) => `<li class="${x.ok === true ? 'ok' : x.ok === false ? 'bad' : x.ok === 'skip' ? 'skip' : 'busy'}"><b>${escapeHtml(x.label)}</b>${x.detail ? ` ${escapeHtml(x.detail)}` : ''}</li>`;

  /**
   * 첨부할 PDF — 첨부 목록의 문서마다 하나(src/pdf.js 의 buildPdf). 공문 작성이 창의 파일첨부에 올리고, 첨부 PDF 저장이 내려받는다.
   * kind·title 은 부른 쪽이 그때 본 것(공문 작성은 누른 순간의 갈래·제목 — 묶는 동안 갈래를 바꿔도 따라가지 않는다). 안 주면 지금 화면의 것.
   */
  async function attachPdfs(w, { kind = st.kind, title = el.title.value } = {}) {
    const groups = pdfGroups(w);
    if (!groups.length) return [];
    const { buildPdf } = await import('./src/pdf.js');
    const out = [];
    for (const g of groups) {
      const { bytes } = await buildPdf(g.files, { title: `${title} — ${g.label}` });
      out.push({ label: g.label, name: attachName(kind, w.draft, today(), g.label), bytes });
    }
    return out;
  }

  /**
   * 공문 작성·공문 보기 단추와 그 아래 상태 줄 — 쓰기 전 · 쓰는 중(지금 단계) · 다 씀(안 된 단계가 있으면 그것) · 못 씀 · 창이 닫힘.
   * 공문 보기는 창이 열리면 눌 수 있고, 다 쓰면 으뜸 단추가 된다(다음 할 일이 창에서 임시저장·상신이라서).
   */
  const writeResults = new Map();
  let writeKey = '', writeSources = [];
  function paintWrite(now = '') {
    const busy = st.writing;
    const merge = docWork()?.merge;
    mergePicker.lock(busy);
    // 공문 창과 작성 결과는 이 패널을 연 동안 카드마다 따로 둔다. 다른 카드의 '완료'나 '공문 보기'를 누르지 않도록 한다.
    if (!busy && writeKey !== docKey()) {
      if (!writeSources.some(id => deletedCards.has(id))) {
        writeResults.set(writeKey, { sources: writeSources, tab: st.lastTab, done: st.writeDone, log: el.writeLog.classList.contains('hidden') ? '' : el.writeLog.innerHTML });
      }
      writeKey = docKey();
      writeSources = [cardId(), ...(merge?.parts || []).map(p => p.work.card.id)];
      const result = writeResults.get(writeKey);
      st.lastTab = result?.tab ?? null;
      st.writeDone = result?.done ?? null;
      el.writeLog.innerHTML = result?.log || '';
      el.writeLog.classList.toggle('hidden', !result?.log);
    }
    const has = st.lastTab != null;
    const done = busy ? null : st.writeDone;
    const next = !!(done && has && !done.closed && !done.before);   // 쓰기 전에 막힌 것(before)은 고치고 다시 누르는 것이 다음 일 — 공문 작성이 으뜸 단추로 남는다.
    el.write.disabled = busy || !!merge?.issue;
    el.write.title = merge?.issue || '';
    el.write.textContent = busy ? '공문 작성 중…' : '공문 작성';
    el.write.classList.toggle('primary', !next);
    el.write.classList.toggle('ghost', next);
    // 가운데 칸 — 쓰는 동안은 작성 취소, 쓴 뒤(쓰기 전에 막힌 것·취소한 것은 빼고)에는 완료(2026-10-27).
    const finished = !!(done && !done.before && !done.cancelled);
    el.done.disabled = busy ? !!st.writeAbort?.signal.aborted : !finished;
    el.done.textContent = busy ? '작성 취소' : '완료';
    el.done.classList.toggle('danger', busy);
    el.done.title = busy ? '남은 단계를 멈추고 쓰던 공문 창을 닫습니다' : finished ? '작성 칸을 비웁니다 — 연 공문 창은 그대로입니다(공문 보기)' : '공문을 쓴 뒤 누르면 작성 칸을 비웁니다';
    if (!busy && cardId()) el.done.title = merge ? '위원을 모두 포함한 카드만 완료로 표시합니다' : '자문 카드를 완료로 표시하고 작성 내용은 보관합니다';
    el.showDoc.disabled = !has;
    el.showDoc.classList.toggle('primary', next);
    el.showDoc.classList.toggle('ghost', !next);
    el.showDoc.title = has ? '작성한 공문 창을 앞으로 가져옵니다' : '공문 작성이 창을 열면 누를 수 있습니다';
    let text = '';
    let cls = '';
    if (busy) [text, cls] = [`작성 중 — ${now || '뒤 탭에서 쓰고 있습니다'}`, 'busy'];
    // 쓰기 전 — 자문 전 공문이 없는 카드의 자문 후 공문은 개인 서류(신분증·통장 사본 …)도 붙인다. 공개 범위는 바꾸지 않고 알리기만 한다(첫 안).
    else if (!done) [text, cls] = st.kind === 'consult' && needsPersonal() ? ['자문 전 공문이 없어 위원들의 개인 서류도 한 파일로 첨부합니다 — 문서설정의 공개 범위를 확인하세요', ''] : ['', ''];
    else if (done.cancelled) [text, cls] = [`작성을 취소했습니다${done.closedTab ? ' — 쓰던 공문 창을 닫았습니다' : ''}`, ''];
    else if (done.closed) [text, cls] = ['공문 창이 닫혔습니다 — 다시 작성하세요', 'bad'];
    // 쓰기 전에 막힌 것(before — writeFail)은 접두 없이 까닭 그대로, 쓰다가 실패한 것은 "작성 실패 — 까닭".
    else if (done.why) [text, cls] = [done.before ? done.why : `작성 실패 — ${done.why}`, 'bad'];
    else if (done.ok) [text, cls] = [`작성 완료${done.docId ? ` — 문서 ${done.docId}` : ''} · 공문 보기로 창을 열어 임시저장 뒤 상신하세요${done.note ? ` · ${done.note}` : ''}`, 'ok'];
    else [text, cls] = [`작성 끝 — 안 된 것: ${done.bad.join(' · ')} · 공문 보기로 창을 열어 확인하세요${done.note ? ` · ${done.note}` : ''}`, 'bad'];
    el.writeState.className = `gm-write-state${cls ? ` ${cls}` : ''}${text ? '' : ' hidden'}`;
    // 글이 같으면 다시 쓰지 않는다 — writeFail 이 글 뒤에 세운 빈 곳으로 가는 단추(.jumps)가 같은 상태의 다시 그리기에 걷히지 않게. 글이 바뀌면 단추도 같이 사라진다.
    if (el.writeState.firstChild?.nodeValue !== text) el.writeState.textContent = text;
  }

  /**
   * 쓰기 전에 막힌 까닭(빈 제목 · 사이드패널에만 있는 첨부 · 관문이 막은 빈 곳) — 탭 위 상태줄(gmStatus)에만 적으면 공문 작성 단추 근처를 보는 사람은 막힌 줄 모른다.
   * 단추 아래 상태 줄(gmWriteState)에도 같은 까닭을 붉게 적고, 빈 곳으로 가는 단추(src/jump.js)가 있으면 둘 다의 끝에 세운다(2026-10-23).
   * @returns {undefined} writeDoc 이 그대로 돌려주기 좋게
   */
  function writeFail(why, jumps = []) {
    st.writing = false;
    st.writeDone = { ok: false, docId: '', bad: [], why, before: true };
    el.writeLog.classList.add('hidden');
    paintWrite();
    setStatus(why, 'error');
    paintJumps(el.status, jumps);
    paintJumps(el.writeState, jumps);
    return undefined;
  }

  /**
   * 새 공문 창을 뒤 탭으로 열고 과제·제목·차수·본문·문서설정·결재선·첨부를 넣는다(src/gmwrite.js — 2026-10-08 사용자 지정 "공문작성은 백그라운드에서").
   * 패널은 그대로 두고 작성 기록과 상태 줄만 바뀌며, 창이 열리면 오른쪽 '공문 보기'로 그 탭을 앞으로 가져온다. 임시저장·상신은 창에서 사람이 한다.
   * 첨부는 읽은 문서를 첨부 목록의 문서마다 PDF 로 묶어(첨부 PDF 저장과 같은 파일) 창의 파일첨부에 올린다.
   * 쓰기는 행위 gongmun.<갈래>(actions/spec/gongmun)의 기록으로 간다 — 제목·본문·초안·양식·전결권자·문서설정·첨부 이름이 관문을 지나 기록이 되고(바이트는 ctx.files),
   * 사전설정(내 이름·오늘·공문 설정·고른 과제)은 명세의 from 대로 채운다. 이 단추가 확인(confirmed: record.hash)이다. 실행기(actions/runners/gongmun.js)가
   * writePlan → writeGongmun 을 부르고, 활동 로그 한 줄은 디스패처가 남긴다(outcome 이 최종 문구를 정한다).
   */
  async function writeDoc() {
    const w = docWork();
    if (!w || st.writing) return undefined;
    if (w.merge?.issue) return writeFail(w.merge.issue);
    // 자문 후 공문은 카드의 파일(보고서·의견서 양식)을 쓰지 않는다 — 메일로 받은 의견서만 붙는다.
    const after = isAfter(w);
    const order = after ? orderOf(w) : null;
    // 자문 전 공문이 없는 카드의 자문 후 공문은 개인 서류도(누른 순간의 기록으로 정한다).
    const personal = after && personalPolicy(w);
    const attachmentIssue = st.kind === 'consult' && !after && (!w.merge || w.merge.parts.some(p => p.work === cur())) && consultBox.attachmentIssue();
    if (attachmentIssue) return writeFail(attachmentIssue);
    // 누른 순간의 것을 잡아 둔다 — 첨부 PDF 를 묶는 동안(await) 갈래·과제·양식을 바꿔도 기록은 누를 때 보던 공문이다(2026-10-17 Codex 검토: 전에는 st.kind·el.title 을
    // 나중에 읽어 구매 초안에 교육 행위 ID·양식이 섞일 수 있었다). 초안(w)은 그 갈래의 것이라 그대로다.
    const kind = st.kind;
    const title = String(el.title.value ?? '');
    let body = String(el.body.value ?? '');
    const costs = costsOf(w);
    const source = docDraft(w);
    if (kind === 'consult') {
      const ctx = docCtxOf(w);
      body = refreshConsultFees(refreshConsultOverview(body, varsFor(kind, source, ctx), source.subject), compose(kind, source, ctx, tplOf()).body);
    }
    const form = tplOf().form;
    const p = projectOf(w);
    if (!title.trim()) return writeFail('제목이 비어 있습니다 — 공문 칸의 제목을 적어 주세요.');
    // 품목 하나가 500만원 이상인 구매는 비교견적서가 꼭 든다 — 넣기 전에는 올리지 않는다(2026-12-23 사용자 지정: "필수로 비교견적을 첨부하도록").
    const compare = compareQuote(kind, w.draft);
    if (compare && !compare.attached) {
      return writeFail(`${compare.label}가 없습니다 — 품목 ${compare.item ? `「${compare.item}」 ` : ''}${won(compare.amount)}(단일 품목 ${manwon(compare.threshold)} 이상)은 ${compare.label}를 첨부해야 합니다. `
        + '다른 업체의 견적서를 넣거나, 넣은 견적서 가운데 비교견적서인 파일을 문서 넣는 곳 아래에서 눌러 주세요.');
    }
    // 첨부 목록에 적힌 파일을 이 창이 다 들고 있어야 한다 — 없으면 본문 ※ 첨부는 "교육 내용 1부" 인데 창에는 아무것도 안 올라간다.
    // 비교작성 탭은 읽은 파일의 바이트를 들고 있지 않으니(저장소에는 이름만 — 사이드패널이 든다) 사이드패널로 보낸다. 사이드패널에서 빠진 것은
    // 파일을 남기기(keepFiles) 전에 읽고 패널을 다시 연 것이라 되살릴 수 없다 — 다시 넣으라고 한다(2026-10-27 사용자 지정: "교육내용의 경우
    // 첨부파일이 작성이 안되네. 공문에 실제 올라가지도 않고").
    const have = new Set([...attachFiles(w).map((f) => f.name), ...(w.files || []).filter((f) => f.original && f.dataUrl && !f.hold && !keptOut(kind, w, f)).map((f) => f.name)]);
    const lost = (after ? [] : w.draft.attach || []).filter((a) => (a.files || []).some((n) => !have.has(n)));
    const missing = lost.flatMap((a) => a.files.filter((n) => !have.has(n)));
    if (missing.length && st.compareTab) return writeFail(`첨부할 문서 ${missing.length}개는 사이드패널에만 있습니다 — 사이드패널의 공문 작성을 누르면 첨부까지 넣습니다.`);
    if (missing.length) {
      return writeFail(`읽은 문서의 파일이 남아 있지 않아 ${lost.map((a) => a.label).join('·')}을(를) 첨부할 수 없습니다 — 문서를 다시 넣으면 첨부까지 넣습니다.`,
        jumpsOf({ missing: [{ key: 'attach', where: 'input', why: 'missing' }] }, actions.has(`gongmun.${kind}`) ? actions.entry(`gongmun.${kind}`) : null, JUMPS));
    }
    st.writing = true;
    st.lastTab = null;
    st.writeDone = null;
    st.writeDocId = '';
    const abort = new AbortController();
    st.writeAbort = abort;
    paintWrite(kind === 'consult' ? '자문 첨부를 준비하는 중…' : '첨부 PDF 를 만드는 중…');
    paintDraftCards();   // 쓰는 동안 새 초안·카드 바꾸기·삭제가 잠긴다 — 끝나면(아래 finally·writeCancelled) 푼다
    el.writeLog.classList.remove('hidden');
    el.writeLog.innerHTML = '';
    const shown = new Map();
    const paintStep = (x) => {
      shown.set(x.key, x);
      el.writeLog.innerHTML = [...shown.values()].map(stepLi).join('');
      if (x.ok === null) paintWrite(`${x.label}${x.detail ? ` · ${x.detail}` : ''}`);
    };
    setStatus('뒤 탭에서 공문을 쓰는 중입니다 — 다른 일을 하셔도 됩니다.');
    // 첨부 — 못 묶으면(그림이 깨짐 등) 첨부 없이 쓰고 그렇다고 말한다. 기록에는 파일 이름과 무엇의 문서인지(묶은 PDF 는 첨부 목록의 문서 이름)만 적는다.
    let files = [];
    let attach = [];
    // 못 묶은 첨부는 끝까지 기억해 최종 상태 줄·활동 로그에도 적는다 — 본문의 ※ 첨부는 "견적서 1부" 인데 실제로는 안 올라간 것을 정상 완료처럼 보이지 않게(2026-10-17 Codex 검토).
    let pdfFail = '';
    const originals = after ? [] : originalFiles(w, kind);
    let draft = draftForRecord(kind, source, costs);
    // 의견서를 붙이지 못한 위원 — 끝의 상태 줄에 적는다. note 는 공문 작성 단추 아래 줄에 남길 한 마디(개인 서류를 붙였다).
    let short = '';
    let note = '';
    try {
      if (after) {
        const got = await packOpinions(w, order, personal);
        files = [got.file, ...(got.personal ? [got.personal] : [])];
        short = got.short;
        note = got.note;
        const lines = afterAttach(kind, { personal: !!got.personal });
        attach = files.map((f, i) => ({ name: f.name, kind: lines[i].label }));
        draft = draftForRecord(kind, { ...source, attach: lines.map((x, i) => ({ label: x.label, files: [files[i].name] })) }, costs);
        // 개인 서류를 하나도 찾지 못했으면 본문의 ※ 첨부에서 그 줄을 뺀다 — 틀로 만든 본문만(직접 고친 본문은 그대로 두고 알린다).
        if (personal && !got.personal && w.body == null) body = compose(kind, { ...source, attach: lines }, docCtxOf(w), tplOf()).body;
        else if (personal && !got.personal) short += ' · 본문 ※ 첨부의 개인 서류 줄은 창에서 지우세요';
      } else if (kind === 'consult') {
        const groups = w.merge?.attachments || consultAttachments(w.consult, w.files);
        files = await packConsultAttachments(groups, w.files);
        attach = files.map((f, i) => ({ name: f.name, kind: groups[i].label }));
      } else {
        const pdfs = await attachPdfs(w, { kind, title });
        files = pdfs.map((p) => ({ name: p.name, type: 'application/pdf', base64: toBase64(p.bytes) }));
        attach = pdfs.map((p) => ({ name: p.name, kind: String(p.label || '').slice(0, 40) }));
      }
    } catch (err) {
      if (abort.signal.aborted) return writeCancelled(abort);
      if (kind === 'consult') {
        st.writeAbort = null;
        return writeFail(after ? `자문의견서를 첨부하지 못해 공문을 쓰지 않았습니다. ${err.message}` : `자문 첨부를 준비하지 못했습니다. ${err.message}`);
      }
      pdfFail = err.message;
      setStatus(`첨부 PDF 를 만들지 못해 첨부 없이 씁니다 — ${err.message}`, 'error');
    }
    // 자문 공문 — 본문 표에서 뺀 세부내역(위원 × 대상 보고서)을 PDF 한 파일로 첨부 맨 앞에(2026-12-19 사용자 지정: "공문 내용에 자문 세부내역을 넣지 말고 저건 PDF
    // 첨부파일로 넣도록"). 본문의 ※ 첨부 맨 앞 줄(varsFor 의 withDetail)과 짝이다. 못 만들면 본문과 첨부가 어긋나므로 쓰지 않는다.
    if (kind === 'consult' && !abort.signal.aborted) {
      const detail = consultDetail(draft, { ...docCtxOf(w), consultCosts: costs });
      if (detail.groups.length) {
        try {
          const pdf = await detailPdf(detail);
          const file = { name: pdf.name, type: 'application/pdf', base64: toBase64(pdf.bytes) };
          files = [file, ...files];
          attach = [{ name: file.name, kind: CONSULT_DETAIL }, ...attach];
          draft = { ...draft, attach: [{ label: CONSULT_DETAIL, files: [file.name] }, ...(draft.attach || []).filter((a) => a?.label !== CONSULT_DETAIL)] };
        } catch (err) {
          if (abort.signal.aborted) return writeCancelled(abort);
          st.writeAbort = null;
          return writeFail(`자문 세부내역 PDF 를 만들지 못해 공문을 쓰지 않았습니다. ${err.message}`);
        }
      }
    }
    // 첨부를 묶는 동안 작성 취소를 눌렀으면 창을 열지 않고 멈춘다.
    if (abort.signal.aborted) return writeCancelled(abort);
    // 원본 첨부(메일 첨부 등)는 묶은 PDF 뒤에 파일 그대로(기록에는 original) — 창의 파일첨부는 다섯 칸이라 넘치는 것은 빼고 그렇다고 말한다.
    const over = Math.max(files.length + originals.length - ATTACH_SLOTS, 0);
    files = [...files, ...originals].slice(0, ATTACH_SLOTS);
    attach = [...attach, ...originals.map((f) => ({ name: f.name, kind: 'original' }))].slice(0, ATTACH_SLOTS);
    const left = (over ? ` · 첨부 칸(${ATTACH_SLOTS}개)이 모자라 ${over}개는 넣지 못했습니다 — 창의 파일첨부에서 바꿔 넣으세요` : '')
      + short
      + (pdfFail ? ` · 첨부 PDF 를 만들지 못해 읽은 문서는 넣지 않았습니다(${pdfFail}) — 창의 파일첨부로 넣으세요` : '');
    // 기록 — 행위 gongmun.<갈래> 의 관문(실행 모드)을 지나 짓는다. 어긋나면(제목이 99자를 넘음·초안 칸이 틀림·공문 설정이 없음 …) 상태줄에 적고 멈춘다.
    const id = `gongmun.${kind}`;
    // 합의자(과제 책임자)·참조자 — 문서설정의 두 칸이 보인 그대로(고른 과제에 과제마다 적은 것을 얹은 것). 과제를 고르지 않는 갈래(외부활동)에는 없는 칸이다.
    const line = usesProject(kind) ? { lead: String(p?.lead || '').trim() || null, refs: lineRefs(p, kind, w.draft, me()) } : {};
    let record;
    try {
      ({ record } = actions.build(id, {
        // 목록 칸(자문 건 표)에서 꼭 있어야 할 키(성명)가 빈 줄은 뺀다 — 관문이 그 줄을 잃는 보정으로 보고 막지 않게(draftForRecord).
        input: { title, body, draft, form, ...(kind === 'consult' ? { stage: after ? 'after' : 'before' } : {}), rank: w.rank || null, setting: w.setting || {}, ...line, attach },
        preset: await presetFor(id, { project: p }),
      }));
    } catch (err) {
      if (abort.signal.aborted) return writeCancelled(abort);
      // 어디가 비었는지 아는 것(관문의 missing)은 그 자리로 가는 단추를 두 상태 줄(탭 위 · 단추 아래)의 끝에 세운다 — 내 이름·공문 설정·초안의 칸.
      const entry = err instanceof ActionError && actions.has(err.action) ? actions.entry(err.action) : null;
      return writeFail(`공문을 쓸 수 없습니다 — ${problemsOf(err, entry, JUMPS).join(' · ')}`, jumpsOf(err, entry, JUMPS));
    }
    const head = `공문 작성 · ${KINDS[kind].title} · ${record.input.title}`;
    try {
      const res = await actions.run(record, {
        confirmed: record.hash, files, signal: abort.signal, onStep: paintStep, onTab: (tabId) => { st.lastTab = tabId; paintWrite('새 공문 창을 여는 중…'); },
        onDoc: (docId) => { if (st.writeAbort === abort) st.writeDocId = docId; },
        text: head,
        // 활동 로그의 최종 문구 — 문서 ID·첨부 수·못 묶은 첨부·안 된 단계까지(디스패처가 이 한 줄을 남긴다).
        outcome: async (r) => {
          const bad = r.steps.filter((x) => x.ok === false);
          return { text: `${head}${r.docId ? ` · ${r.docId}` : ''}${files.length ? ` · 첨부 ${files.length}개` : ''}${pdfFail ? ' · 첨부 PDF 못 만듦' : ''}${bad.length ? ` · 안 된 것: ${bad.map((x) => x.label).join('·')}` : ''}` };
        },
      });
      const bad = res.steps.filter((x) => x.ok === false);
      st.lastTab = res.tabId;
      st.writeDone = { ok: !bad.length, docId: res.docId || '', bad: bad.map((x) => x.label), ...(note ? { note } : {}) };
      // 자문 카드 — 이 카드가 어느 쪽 공문을 했는지 남긴다(2026-12-19 "공문을 받은 건 인지 안받은 건 인지 확인이 가능해야함"). 창을 열지 못했으면 남기지 않는다.
      if (kind === 'consult' && w.card && (res.docId || !bad.some((x) => x.key === 'open'))) {
        const parts = w.merge?.parts || [{ work: w, full: true }];
        for (const part of parts) {
          recordConsultDoc(part, after ? 'after' : 'before', { at: today(), docNo: res.docId || '', by: 'panel' });
          if (part.full) shareDocs(part.work.card);
        }
        if (w.merge) st.writeDone.fullCards = parts.filter(p => p.full).map(p => p.work.card.id);
        paintCards();
        saveWork();
        if (cardId() === w.card.id) paintLive();
      }
      setStatus((bad.length ? `뒤 탭에 공문을 썼습니다 — ${bad.map((x) => x.label).join('·')}은(는) 공문 보기로 열어 확인하세요.`
        : `뒤 탭에 공문을 썼습니다${files.length ? '(첨부까지)' : ''} — 공문 보기로 열어 확인하고 임시저장 뒤 상신하세요.`) + left, bad.length || over || pdfFail || short ? 'error' : '');
      // 쓴 공문은 창에서 임시저장·상신해야 기안함에 선다 — 읽어 둔 이력을 묵은 것으로 두어 다음에 펴면 다시 읽는다.
      if (st.hist.at) st.hist.at = 1;
    } catch (err) {
      if (abort.signal.aborted) return writeCancelled(abort);
      st.writeDone = { ok: false, docId: '', bad: [], why: err.message };
      setStatus(`공문을 쓰지 못했습니다 — ${err.message}`, 'error');
    } finally {
      if (st.writeAbort === abort) {
        st.writeAbort = null;
        st.writing = false;
        paintWrite();
        paintDraftCards();
      }
    }
    return undefined;
  }

  /**
   * 자문 후 공문의 첨부 — 메일로 받은 위원들의 자문의견서를 PDF 한 파일로(2026-12-17 사용자 지정: "메일에서 받은 자문내역을 하나의 파일로 받아서 첨부하도록 해줘"). 한 부도 없으면
   * 던진다. short 는 의견서가 빠지거나 모자란 위원과 합치지 못한 파일의 글(없으면 '').
   * personal 이면(자문 전 공문이 없는 카드 — 2026-12-19) 위원들의 개인 서류도 위원 차례로 PDF 한 파일(personal)로. 개인 서류는 한 부도 없어도 던지지 않고(의견서만 붙인다)
   * 빠진 위원과 함께 short 에 적는다. note 는 붙였을 때 공문 작성 단추 아래 줄에 남길 한 마디(공개 범위 확인).
   */
  async function packOpinions(w, order, personal = false) {
    if (!consultOpinions) throw new Error('메일 탭과 이어지지 않았습니다.');
    const got = await consultOpinions(order, { merge: true, personal, progress: (text) => paintWrite(text) });
    const rows = opinionRows(w, got.people);
    const ready = new Set(rows.filter((r) => r.hit?.count).map(r => r.address));
    const left = rows.filter((r) => !r.hit?.count || r.hit.count < r.hit.total)
      .map((r) => (r.hit?.count ? `${r.name} ${r.hit.count}/${r.hit.total}건` : `${r.name}(${r.why || '첨부에서 의견서를 찾지 못함'})`));
    const skipped = got.skipped?.length ? ` · 합치지 못한 파일: ${got.skipped.join(', ')}` : '';
    if (!got.bytes) throw new Error(`메일로 받은 의견서가 없습니다 — ${left.join(', ') || '자문위원이 없습니다'}${skipped}`);
    const out = {
      file: { name: `전문가자문의견서_통합본_${ready.size}명.pdf`, type: 'application/pdf', base64: toBase64(got.bytes) },
      short: (left.length ? ` · 의견서가 빠진 위원: ${left.join(', ')}` : '') + skipped, personal: null, note: '',
    };
    if (!personal) return out;
    // 위원 줄(같은 사람은 한 번)마다 메일 탭이 합친 개인 서류 — count 는 넣은 서류 수, missing 은 빠진 서류 이름.
    const own = personalRows(rows).map((r) => ({ name: r.name, hit: got.personal?.people?.find((p) => p.address === r.address) }));
    const have = own.filter((r) => r.hit?.count);
    const lack = own.filter((r) => !r.hit?.count || r.hit.missing?.length)
      .map((r) => (r.hit?.count ? `${r.name}(${r.hit.missing.join('·')} 없음)` : `${r.name}(개인 서류 없음)`));
    const pskipped = got.personal?.skipped?.length ? ` · 합치지 못한 개인 서류: ${got.personal.skipped.join(', ')}` : '';
    if (got.personal?.bytes) {
      out.personal = { name: `전문가개인정보_통합본_${have.length}명.pdf`, type: 'application/pdf', base64: toBase64(got.personal.bytes) };
      out.note = `개인 서류 ${have.length}명분을 첨부했습니다 — 공개 범위를 확인하세요`;
      out.short += (lack.length ? ` · 개인 서류가 빠진 위원: ${lack.join(', ')}` : '') + pskipped;
    } else {
      out.short += ` · 개인 서류를 한 부도 찾지 못해 자문의견서만 첨부했습니다${lack.length ? `(${lack.join(', ')})` : ''}${pskipped}`;
    }
    return out;
  }

  /**
   * 작성 취소의 끝(2026-10-27 사용자 지정: "문서작성중 취소 하는 기능") — 쓰던 뒤 탭을 닫고 상태 줄에 취소했다고 적는다. 새 창은 뜨자마자 문서번호를 받아
   * eclass 임시보관함에 문서작성중으로 남으므로, 그 번호를 받았으면(st.writeDocId) 행위 gongmun.delete 로 함께 지운다(같은 날 "임시공문 작성 중인것도 삭제 같이" —
   * 작성 취소의 누름이 확인이다). 작성 칸(초안)은 그대로 둔다 — 고쳐서 다시 쓰거나 완료로 비운다.
   * @returns {undefined} writeDoc 이 그대로 돌려주기 좋게
   */
  function writeCancelled(abort) {
    if (st.writeAbort !== abort) return undefined;
    const tab = st.lastTab;
    const docId = st.writeDocId;
    st.writeAbort = null;
    st.writing = false;
    st.lastTab = null;
    st.writeDocId = '';
    st.writeDone = { ok: false, docId: '', bad: [], cancelled: true, closedTab: tab != null };
    if (tab != null) Promise.resolve(chrome.tabs?.remove?.(tab)).catch(() => {});
    const head = tab != null ? '공문 작성을 취소했습니다 — 쓰던 창을 닫았습니다' : '공문 작성을 취소했습니다';
    if (docId) {
      setStatus(`${head}. eclass 임시보관함의 ${docId}(문서작성중)를 지우는 중…`);
      deleteDraft({ id: docId, date: today() }, '공문 작성 취소 — 임시보관 공문 삭제')
        .then((r) => setStatus(`${head}. eclass 임시보관함의 ${docId}(문서작성중)${r.absent ? '는 이미 없습니다' : '도 지웠습니다'}.`))
        .catch((err) => setStatus(`${head}. eclass 임시보관함의 ${docId}(문서작성중)는 지우지 못했습니다(${err instanceof ActionError ? err.problems.join(' · ') : err.message}) — 공문 이력에서 지우세요.`, 'error'));
    } else {
      setStatus(tab != null ? `${head}. 창이 문서번호를 받은 뒤였다면 공문 이력에 문서작성중으로 남습니다 — 거기서 지우세요.` : `${head}.`);
    }
    paintWrite();
    paintDraftCards();
    return undefined;
  }

  /** 가운데 단추 — 쓰는 동안은 작성 취소, 쓴 뒤에는 완료(그 갈래의 작성 칸을 비운다. 연 공문 창은 그대로라 공문 보기는 남는다 — 2026-10-27). */
  function onDone() {
    if (st.writing) {
      if (!st.writeAbort || st.writeAbort.signal.aborted) return;
      st.writeAbort.abort();
      // 창이 답을 기다리는 중(한 단계에 길게는 1분)이어도 바로 멈추게 탭부터 닫는다 — 걸려 있던 호출이 실패하고 다음 호출에서 멈춘다.
      if (st.lastTab != null) Promise.resolve(chrome.tabs?.remove?.(st.lastTab)).catch(() => {});
      paintWrite('취소하는 중…');
      return;
    }
    const done = st.writeDone;
    if (!done || done.before || done.cancelled) return;
    st.writeDone = null;
    el.writeLog.classList.add('hidden');
    el.writeLog.innerHTML = '';
    if (cardId()) {
      if (docWork()?.merge) {
        for (const w of consultWorks()) if (done.fullCards?.includes(w.card.id)) w.card.done = true;
        setStatus('병합 공문 작성을 마쳤습니다. 일부 위원만 포함한 카드의 완료 표시는 바꾸지 않았습니다.');
        paintLive();
      } else {
        cur().card.done = true;
        setStatus('자문을 완료로 표시했습니다. 작성 내용은 카드에 남아 있습니다.');
      }
      paintCards();
      saveWork();
      paintWrite();
      return;
    }
    // 작성 결과는 초안 카드마다 둔다 — 비운 뒤에도 방금 쓴 공문 창은 그대로다. 다른 초안이 남아 작성 칸이 보이면 공문 보기로도 연다.
    const tab = st.lastTab;
    resetWork();
    if (st.lastTab == null && tab != null) st.lastTab = tab;
    paintWrite();
    setStatus(st.lastTab != null ? '완료 — 작성 칸을 비웠습니다. 쓴 공문 창은 그대로 열려 있습니다.' : '완료 — 작성 칸을 비웠습니다.');
  }

  /** '공문 보기' — 작성한 공문 창을 앞으로. 닫았으면 그렇다고 말하고 단추를 잠근다. */
  async function onShowDoc() {
    if (st.lastTab == null) return;
    const tab = st.lastTab;
    if (await showTab(tab) || tab !== st.lastTab) return;
    st.lastTab = null;
    st.writeDone = { ...(st.writeDone || { ok: false, docId: '', bad: [] }), closed: true };
    setStatus('공문 창이 닫혔습니다 — 다시 작성하세요.', 'error');
    paintWrite();
  }

  /** 읽은 문서를 PDF 하나로 묶어 내려받는다 — 전자결재 첨부로 쓴다(원본 ea_approval 도 견적서를 PDF 로 바꿔 붙인다). */
  /** 첨부할 파일 — 견적서를 오렸으면(cut) 오린 그림이 앞에 오고, 오려 낸 화면의 장(cut.drop)은 빠진다. */
  function attachFiles(w) {
    // 원본 첨부(메일 첨부·문서 파일)는 묶지 않고 파일 그대로 올린다(writeDoc 의 originalFiles).
    const files = (w?.files || []).filter((f) => !f.original && !keptOut(st.kind, w, f));
    const c = docsHeld(st.kind, w) ? null : w?.cut;
    return c?.on ? [c.file, ...files.filter((f) => !c.drop.includes(f.name))] : files;
  }

  /**
   * 파일 그대로 올릴 원본 첨부 — 메일 첨부·끌어 넣은 문서 파일(intake 의 originals). 이름은 넣을 때 정한 그대로(같은 이름이면 _2),
   * 바이트는 넣을 때 읽어 둔 dataUrl 이다. 공문 창의 파일첨부가 금지 확장자·크기를 다시 본다(src/gmwrite.js 의 formCheck).
   * @returns {{name: string, type: string, base64: string}[]}
   */
  function originalFiles(w, kind) {
    // 자문 자료는 위에서 추린 파일만 보낸다. 명단 파일을 직접 선택한 경우만 원본을 추가한다.
    return (w?.files || []).filter((f) => f.original && f.dataUrl && !f.hold && !keptOut(kind, w, f) && (kind !== 'consult' || f.consult === 'experts'))
      .map((f) => ({ name: f.name, type: f.type || 'application/octet-stream', base64: String(f.dataUrl).slice(String(f.dataUrl).indexOf(',') + 1) }));
  }

  /** 첨부 목록의 문서마다 묶을 파일. 어느 묶음에도 없는 파일은 갈래의 기본 문서로 묶는다. */
  function pdfGroups(w) {
    if (st.kind === 'consult') return [];
    const files = attachFiles(w);
    if (!files.length) return [];
    const groups = (w.draft.attach || []).map((a) => ({ label: a.label, files: files.filter((f) => a.files?.includes(f.name)) })).filter((g) => g.files.length);
    const rest = files.filter((f) => !groups.some((g) => g.files.includes(f)));
    if (rest.length) groups.push({ label: KINDS[st.kind].doc || '첨부', files: rest });
    return groups;
  }

  /** 첨부할 문서를 문서마다 PDF 하나로 묶어 내려받는다 — 교육 견적서·교육 내용이 따로 한 파일씩이다(전자결재 첨부 칸은 다섯 개). */
  async function savePdf() {
    const w = cur();
    if (!pdfGroups(w).length) return;
    el.savePdf.disabled = true;
    try {
      const pdfs = await attachPdfs(w);
      for (const p of pdfs) {
        const url = URL.createObjectURL(new Blob([p.bytes], { type: 'application/pdf' }));
        try {
          await chrome.downloads.download({ url, filename: p.name, saveAs: false });
        } finally {
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
        }
      }
      flash(el.savePdf, pdfs.length > 1 ? `${pdfs.length}개 저장됨 ✓` : '저장됨 ✓');
    } catch (err) {
      setStatus(err.message, 'error');
    } finally {
      el.savePdf.disabled = false;
    }
  }

  /* ---------------------------------------------------------- 양식 */

  function paintTpl() {
    const tpl = tplOf();
    tplShown = tplKey();
    // 쓸 양식 — [기본](레시피의 틀)과 갈래마다 등록한 내 양식(2026-10-25 사용자 지정: "메뉴로 [기본] 으로 하면 이거 사용할 수 있고, 사용자가
    // 구매 별로 양식을 등록하고 사용할 수 있도록" · "1개 이상 등록할 수 있으면 좋지"). 기본을 고치면 고친 글로 내 양식이 하나 생긴다(onTplInput).
    const mine = templatesOf(tplKey(), st.templates);
    el.tplPick.innerHTML = '<option value="">기본</option>' + mine.map((t) => `<option value="${escapeHtml(t.id)}">${escapeHtml(t.name)}</option>`).join('');
    el.tplPick.value = tpl.id;
    el.tplName.hidden = !tpl.id;
    if (document.activeElement !== el.tplName) el.tplName.value = tpl.id ? tpl.name : '';
    el.tplAdd.disabled = mine.length >= MAX_TEMPLATES;
    el.tplAdd.title = el.tplAdd.disabled ? `내 양식은 갈래마다 ${MAX_TEMPLATES}개까지입니다` : '지금 양식을 복사해 새 양식으로 등록';
    el.tplDel.hidden = !tpl.id;
    disarmTplDel();
    // 고를 수 있는 양식 — 외부강의등 신고서는 외부활동에서만(칸이 외부활동 초안의 칸이다, formsFor).
    const forms = formsFor(st.kind);
    const known = forms.some((f) => f.id === tpl.form);
    el.tplForm.innerHTML = forms.map((f) => `<option value="${f.id}">${escapeHtml(f.label)}</option>`).join('') + '<option value="">양식 ID 직접 적기</option>';
    el.tplForm.value = known ? tpl.form : '';
    el.tplFormId.hidden = known;
    if (document.activeElement !== el.tplFormId) el.tplFormId.value = known ? '' : tpl.form;
    if (document.activeElement !== el.tplTitle) el.tplTitle.value = tpl.title;
    if (document.activeElement !== el.tplBody) el.tplBody.value = tpl.body;
    // 틀에 쓰는 이름 — 접지 않고 본문 틀 아래에, 이름만(2026-10-25 사용자 지정: "어떤게 플레이스홀더로 있는지만 아래 필드명을 주면 될듯"). 뜻은 툴팁이고,
    // 누르면 틀에 넣는다. 꾸밈의 {이름:은}·{이름?} 은 꼴이라 누르지 않는다.
    el.vars.innerHTML = VAR_GROUPS[st.kind].map((g) => `<div class="gm-var-group"><span class="gm-var-label">${escapeHtml(g.label)}</span>${g.vars.map(([tok, desc, ins]) => (ins
      ? `<button type="button" class="gm-var" data-ins="${escapeHtml(ins)}" title="${escapeHtml(desc ? `${desc} — 누르면 틀에 넣습니다` : '누르면 틀에 넣습니다')}">${escapeHtml(tok)}</button>`
      : `<code class="gm-var" title="${escapeHtml(desc)}">${escapeHtml(tok)}</code>`)).join('')}</div>`).join('');
    paintTplState();
    paintTplPreview();
  }

  // 미리보기를 켰는가 — 남기지 않는다(양식 칸을 다시 열면 틀부터).
  let tplPreviewOn = false;
  /**
   * 미리보기 — 틀 대신 지금 초안의 값으로 채운 제목·본문(2026-10-27 사용자 지정: "양식에서 템플릿에 대한 미리보기 기능"). 쓰던 초안이 없으면 비운 초안과
   * 고를 과제(defaultProject)로 채운다. 빈 칸은 compose 가 남긴 [이름] 이고 붉게 보인다.
   */
  function paintTplPreview() {
    el.tplBox.classList.toggle('previewing', tplPreviewOn);
    el.tplPreview.hidden = !tplPreviewOn;
    el.tplView.setAttribute('aria-pressed', String(tplPreviewOn));
    el.tplEdit.setAttribute('aria-pressed', String(!tplPreviewOn));
    if (!tplPreviewOn) return;
    const w = docWork() || { draft: {}, project: defaultProject(null) };
    const c = compose(st.kind, docDraft(w), docCtxOf(w), tplOf());
    const hole = c.missing.length ? new RegExp(`\\[(${c.missing.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\]`, 'g') : null;
    const mark = (text) => (hole ? escapeHtml(text).replace(hole, '<mark>[$1]</mark>') : escapeHtml(text));
    el.tplPreviewNote.textContent = `${cur() ? '쓰던 초안' : '초안이 없어 빈 값'}으로 채움${c.missing.length ? ` · 빈 칸 ${c.missing.length}` : ''}`;
    el.tplPreviewTitle.innerHTML = mark(c.title);
    el.tplPreviewBody.innerHTML = mark(c.body);
  }

  // 본문 틀 / 미리보기 단추 — 누른 쪽으로(이미 그쪽이면 그대로).
  function setTplPreview(on) {
    if (tplPreviewOn === on) return;
    tplPreviewOn = on;
    paintTplPreview();
  }

  function paintTplState() {
    const tpl = tplOf();
    el.tplState.textContent = `${KINDS[st.kind].label}${isAfter() ? ' 후' : ''} · ${tpl.id ? tpl.name : '기본 양식'}`;
  }

  /** 틀을 고칠 때 — 내 양식이면 그것을 고치고, 기본이면 고친 글로 내 양식을 새로 등록해 그것을 쓴다(기본은 레시피 그대로 둔다). */
  function onTplInput() {
    el.tplFormId.hidden = !!el.tplForm.value;
    const form = el.tplForm.value || el.tplFormId.value.trim();
    const now = { form, title: el.tplTitle.value, body: el.tplBody.value };
    const id = tplOf().id;
    if (id) st.templates = editTemplate(st.templates, tplKey(), id, now);
    else {
      const made = addTemplate(st.templates, tplKey(), now);
      if (!made) {
        paintTpl();
        setStatus(`내 양식은 갈래마다 ${MAX_TEMPLATES}개까지입니다 — 하나를 지우거나 메뉴에서 내 양식을 골라 고쳐 주세요.`, 'error');
        return;
      }
      st.templates = made.templates;
      paintTpl();
      setStatus(`${KINDS[st.kind].label} 기본 양식은 그대로 두고 고친 글을 '${tplOf().name}' 으로 등록했습니다.`);
    }
    saveTemplates();
    paintTplState();
    if (cur()) paintLive();
  }

  /** 메뉴에서 쓸 양식을 고른다 — 기본 또는 내 양식. */
  function onTplPick() {
    st.templates = pickTemplate(st.templates, tplKey(), el.tplPick.value);
    saveTemplates();
    paintTpl();
    if (cur()) paintLive();
  }

  /** ＋ — 지금 보이는 양식을 복사해 새 내 양식으로 등록하고 그것을 쓴다. 이름 칸에 커서를 둔다. */
  function addTpl() {
    const tpl = tplOf();
    const made = addTemplate(st.templates, tplKey(), { form: tpl.form, title: tpl.title, body: tpl.body });
    if (!made) return;
    st.templates = made.templates;
    saveTemplates();
    paintTpl();
    if (cur()) paintLive();
    el.tplName.focus();
    el.tplName.select();
  }

  function onTplName() {
    const id = tplOf().id;
    if (!id) return;
    st.templates = editTemplate(st.templates, tplKey(), id, { name: el.tplName.value });
    saveTemplates();
    const opt = [...el.tplPick.options].find((o) => o.value === id);
    if (opt) opt.textContent = tplOf().name;
    paintTplState();
    if (cur()) paintLive();
  }

  let tplDelTimer = 0;
  function disarmTplDel() {
    clearTimeout(tplDelTimer);
    tplDelTimer = 0;
    el.tplDel.classList.remove('armed');
    el.tplDel.title = '이 양식 지우기';
  }

  /** 지우기 — 처음 누르면 붉어지고(3초) 그 안에 다시 누르면 지운다. 쓰던 양식이 지워지면 기본으로. */
  function dropTpl() {
    const tpl = tplOf();
    if (!tpl.id) return;
    if (!tplDelTimer) {
      el.tplDel.classList.add('armed');
      el.tplDel.title = `한 번 더 누르면 '${tpl.name}' 을 지웁니다`;
      tplDelTimer = setTimeout(disarmTplDel, 3000);
      return;
    }
    disarmTplDel();
    st.templates = removeTemplate(st.templates, tplKey(), tpl.id);
    saveTemplates();
    paintTpl();
    if (cur()) paintLive();
    logEvent('gongmun', true, `${KINDS[st.kind].title} 양식 '${tpl.name}' 지움`);
  }

  // 틀에 쓰는 이름을 넣을 칸 — 마지막으로 커서를 둔 틀(제목·본문), 처음엔 본문.
  let tplField = null;
  /** 틀에 쓰는 이름을 누르면 그 틀의 커서 자리에 넣고 고친 것으로 친다(기본이면 내 양식이 생긴다). 제목 틀에는 한 줄로. */
  function onVarClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-ins]') : null;
    if (!btn) return;
    const node = tplField || el.tplBody;
    const ins = node === el.tplTitle ? btn.dataset.ins.replace(/\n/g, ' ') : btn.dataset.ins;
    node.focus();
    node.setRangeText(ins, node.selectionStart ?? node.value.length, node.selectionEnd ?? node.value.length, 'end');
    onTplInput();
  }

  /* ---------------------------------------------------------- 공문 설정 */

  function paintPreset() {
    for (const [key, value] of Object.entries(st.preset)) el[key].value = value;
    paintDocNoHint();
    paintRows();
  }

  function paintPresetState() {
    // 접힌 줄에는 결재선에 설 사람(부서장·소장·본부장)만 보인다(2026-10-09 사용자 지정: "부서장,소장,본부장까지만 표기"). 과제 수는 펴면 보인다.
    const p = st.preset;
    el.presetState.textContent = `${presetError}부서장 ${p.head || '없음'}${p.director ? ` · 소장 ${p.director}` : ''}${p.chief ? ` · 본부장 ${p.chief}` : ''}`;
    // R&D 탭과 이어져 있으면 그 과제 수, 아니면 여기 적은 과제 수. 한도(열 개)는 정해 둔 몫이 아니라 적지 않는다 — 다 차면 더하기 단추가 잠기며 말한다
    // (2026-10-10 사용자 지정: "꼭 5개일 필요는 없어. 가끔 연장되거나 겹치는 경우 몇개 더 있더라").
    el.projCount.textContent = String(linked() ? st.rnd.length : st.projects.length);
  }

  /**
   * 공문 설정의 과제가 R&D 탭의 과제인가(2026-10-10 사용자 지정: "rnd 에 과제 들어가 있는거 추가하면되잖아. 그거랑 연동되어야") — R&D 탭에 과제가
   * 있으면 그 과제들이 여기 그대로 서고(과제명·별칭·번호·책임자·연구기간·연구 내용은 R&D 탭이 원본), 공문에만 쓰는 개요·계정만 여기서 적는다.
   * R&D 탭이 비어 있으면 예전처럼 여기에 과제를 적는다(R&D 탭을 처음 열 때 그 과제들을 가져간다).
   */
  const linked = () => st.rnd.length > 0;

  // [칸, 안내, 한 줄을 다 쓰는가, 여러 줄인가]. 과제 내용은 구매사유·교육사유를 쓰는 근거다(2026-10-07 사용자 지정).
  // 별명은 교육·출장 품의 제목("[과제 별명] 수행을 위한 … 품의"), 과제번호·연구기간은 본문 '가. 과제 개요'에 들어간다.
  const ROW_KEYS = [
    ['name', '과제명 — 전자결재 과제 찾기에 이 이름 그대로 씁니다', true],
    ['alias', '과제 별명 — 교육·출장 품의 제목에 씁니다 (예: 차단기 과제)'], ['code', '과제번호 (예: RND-20-2026)'],
    ['job', 'Job Id — 전자결재 과제 찾기 (예: RND00202026, 비우면 책임자·과제명으로 찾습니다)'],
    ['lead', '합의자 — 과제책임자 이름'], ['period', '연구기간 (예: 2026.04.01 ~ 2029.12.31)'],
    ['content', '과제 내용 — 연구목표·연구내용 (구매사유·교육사유를 이 내용으로 씁니다)', true, true],
    ['about', '과제 개요 — 본문 첫 줄 (비우면 「과제명」 과제를 수행하고 있습니다)', true], ['account', '계정 — 비우면 갈래 기본값', true],
  ];

  function rowField([k, ph, wide, area], p) {
    const label = escapeHtml(ph.split(' —')[0].split(' (')[0]);
    return area
      ? `<textarea data-k="${k}" class="wide" rows="3" placeholder="${escapeHtml(ph)}" aria-label="${label}">${escapeHtml(p[k] || '')}</textarea>`
      : `<input type="text" data-k="${k}"${wide ? ' class="wide"' : ''} value="${escapeHtml(p[k] || '')}" placeholder="${escapeHtml(ph)}" aria-label="${label}" autocomplete="off" />`;
  }

  /** 여기 적는 과제 한 줄(R&D 탭이 비었을 때, 또는 R&D 탭에 없는 과제). i 는 st.rows 의 차례다. */
  const rowHtml = (p, i, n = i + 1) => `<li class="gm-proj-row" data-i="${i}">`
    + `<div class="gm-row-head"><span>과제 ${n}</span><button type="button" class="ghost small" data-act="drop" data-i="${i}" aria-label="과제 ${n} 빼기">빼기</button></div>`
    + `<div class="gm-row-fields">${ROW_KEYS.map((key) => rowField(key, p)).join('')}</div></li>`;

  // R&D 과제 줄에서 적는 것 — 공문에만 쓰는 개요·계정(ROW_KEYS 의 그 둘과 같은 안내).
  const EXTRA_KEYS = ROW_KEYS.filter(([k]) => k === 'about' || k === 'account');

  /**
   * R&D 탭의 과제 한 줄 — 별칭(없으면 과제명)과 R&D 탭에 적힌 과제명·번호·책임자·연구기간·연구 내용을 보이고(고치는 곳은 R&D 탭),
   * 공문에만 쓰는 개요·계정 칸을 둔다. p 는 rndProjects 의 것(빈 칸은 공문 설정의 같은 과제 줄에서 채운 값이다).
   */
  function linkedHtml(p) {
    // 공문 참조자(과제 YAML 의 공문.참조자 — 공문 종류마다)·행정지원(R&D 탭 — 참조로 고른 사람)은 여기 보이기만 한다. 적는 곳은 YAML 과 R&D 탭이다.
    const meta = [p.code, p.job ? `Job Id ${p.job}` : '', p.lead ? `책임자 ${p.lead}` : '', Object.keys(p.refs || {}).length ? `참조자 ${refsText(p.refs)}` : '',
      (p.support || []).length ? `행정지원 ${supportText(p.support)}` : '', p.period,
      p.rnd.plan ? `연구개발 계획 ${p.rnd.plan}차년도` : '', p.rnd.logs ? `진행 기록 ${p.rnd.logs}건` : ''].filter(Boolean).join(' · ');
    const field = ([k, ph]) => `<input type="text" data-x="${k}" class="wide" value="${escapeHtml(p[k] || '')}" placeholder="${escapeHtml(ph)}" `
      + `aria-label="${escapeHtml(ph.split(' —')[0])}" autocomplete="off" />`;
    return `<li class="gm-proj-row gm-proj-linked" data-rnd="${escapeHtml(p.rnd.id)}">`
      + `<div class="gm-row-head"><span class="gm-linked-name" title="${escapeHtml(p.name)}">${escapeHtml(p.alias || p.name)}</span>`
      + '<button type="button" class="ghost small" data-act="rnd" title="과제명·별칭·번호·책임자·연구기간·연구 내용은 R&amp;D 탭에서 고칩니다">R&amp;D 탭</button></div>'
      + `<p class="gm-linked-meta">${p.alias ? `${escapeHtml(p.name)}${meta ? ' · ' : ''}` : ''}${escapeHtml(meta)}</p>`
      + `<div class="gm-row-fields">${EXTRA_KEYS.map(field).join('')}</div></li>`;
  }

  function paintRows() {
    if (linked()) {
      // R&D 탭의 과제들 — 그 아래에, 여기 적어 두었지만 R&D 탭에 없는 과제(초안에서 고르지 않는다)를 고치거나 빼게 남긴다.
      const book = st.book?.projects || [];
      const orphans = st.rows.map((r, i) => [r, i]).filter(([r]) => String(r.name ?? '').trim() && !book.some((p) => sameProject(p, r)));
      el.projList.innerHTML = st.rnd.map(linkedHtml).join('')
        + (orphans.length ? '<li class="gm-proj-orphan">R&amp;D 탭에 없는 과제 — 초안에서 고르지 않습니다. R&amp;D 탭의 "공문 탭의 과제 가져오기"로 옮기거나 빼세요.</li>'
          + orphans.map(([r, i], n) => rowHtml(r, i, n + 1)).join('') : '');
      el.projAdd.textContent = 'R&D 탭에서 과제 더하기';
      el.projAdd.disabled = st.rnd.length >= RND_MAX;
    } else {
      el.projList.innerHTML = st.rows.map((p, i) => rowHtml(p, i)).join('');
      el.projAdd.textContent = '과제 더하기';
      el.projAdd.disabled = st.rows.length >= MAX_PROJECTS;
    }
    el.projAdd.title = el.projAdd.disabled ? `과제는 ${linked() ? RND_MAX : MAX_PROJECTS}개까지입니다` : '';
    paintPresetState();
  }

  function repaintPreset() {
    paintPresetState();
    paintDocNoHint();
    if (cur()) paintLive();
  }

  /** 다른 창의 설정을 반영한다. 저장 중인 칸과 한글 조합 중인 입력은 이전 저장 알림으로 되돌리지 않는다. */
  function applyPreset(raw) {
    const next = normalizePreset({ ...raw, ...presetEdits });
    const changed = Object.keys(next).filter(key => next[key] !== st.preset[key]);
    if (!changed.length) return;
    st.preset = next;
    for (const key of changed) el[key].value = next[key];
    repaintPreset();
  }

  function onPresetInput(patch) {
    st.preset = normalizePreset({ ...st.preset, ...patch });
    for (const key of Object.keys(patch)) presetEdits[key] = st.preset[key];
    savePreset();
    repaintPreset();
  }

  function projectsChanged() {
    st.projects = normalizeProjects(st.rows);
    // R&D 탭의 과제도 공문 설정에서 개요·계정(비면 책임자·별칭)을 받는다.
    if (st.book) {
      st.rnd = rndProjects(st.book, st.projects, today(), st.extra);
      overlayAcct();
    }
    saveProjects();
    paintPresetState();
    paintProjects();
    if (cur()) paintLive();
  }

  function onRowInput(e) {
    // R&D 과제 줄의 개요·계정 — 그 줄의 두 칸을 함께 담는다(한쪽만 고쳐도 다른 쪽이 공문 설정 줄에서 온 값을 잃지 않게).
    const own = e.target instanceof Element ? e.target.closest('[data-rnd]') : null;
    if (own) {
      const val = (k) => own.querySelector(`[data-x="${k}"]`)?.value || '';
      st.extra = { ...st.extra, [own.dataset.rnd]: { about: val('about'), account: val('account') } };
      projectsChanged();
      return;
    }
    const node = e.target instanceof Element ? e.target.closest('[data-k]') : null;
    const li = node?.closest('[data-i]');
    if (!node || !li || !st.rows[+li.dataset.i]) return;
    st.rows[+li.dataset.i][node.dataset.k] = node.value;
    projectsChanged();
  }

  function onRowClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-act="drop"], [data-act="rnd"]') : null;
    if (!btn) return;
    if (btn.dataset.act === 'rnd') {
      $('tabRnd')?.click();
      return;
    }
    st.rows.splice(+btn.dataset.i, 1);
    paintRows();
    projectsChanged();
  }

  function addRow() {
    // R&D 탭과 이어져 있으면 과제는 R&D 탭에서 더한다 — 돌아오면 여기에 선다(show 가 장부를 다시 읽는다).
    if (linked()) {
      $('tabRnd')?.click();
      return;
    }
    if (st.rows.length >= MAX_PROJECTS) return;
    st.rows.push({ ...EMPTY_ROW });
    paintRows();
    el.projList.querySelector('.gm-proj-row:last-child [data-k="name"]')?.focus();
  }

  /**
   * 초안의 "과제 등록하기"·과제 기본 내용의 "고치기" — 공문 설정을 펴고, 과제 이름이 오면 그 과제 줄의 빈 칸(별명·번호·기간·내용 차례)에,
   * 아니면 빈 줄을 하나 내 준다.
   */
  function openPreset(name = '') {
    el.presetBox.open = true;
    if (!st.rows.length && !linked()) addRow();
    const i = name ? st.rows.findIndex((r) => String(r.name).trim() === name) : -1;
    const row = i >= 0 ? el.projList.querySelector(`.gm-proj-row[data-i="${i}"]`) : null;
    (row || el.presetBox).scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    if (!row) return;
    const keys = ['alias', 'code', 'period', 'content'];
    const empty = keys.find((k) => !String(st.rows[i][k] ?? '').trim());
    row.querySelector(`[data-k="${empty || 'alias'}"]`)?.focus();
  }

  /* ---------------------------------------------------------- 문서번호 코드 */

  /**
   * 부서로 문서번호 코드(문서설정 Doc No.)를 찾아 보여 준다(2026-10-09 사용자 지정: "부서는 내 부서를 입력하면 되고 2개면 선택하라고"). 코드가 적혀 있으면
   * 그 코드의 팀 이름을, 비어 있으면 부서로 찾은 것을 적는다 — 하나면 그것을 쓰고(docSettingOf 가 같은 표로 찾는다), 둘 이상이거나 없으면 문서설정 창의
   * 목록(레시피 settings.yaml 의 doc_no_options)에서 고르는 칸을 낸다. 완료한 문서의 문서설정 화면에는 Doc No. 가 보이지 않아(2026-10-09 읽기 전용 실측)
   * 보낸 공문에서 읽어 오지는 않는다.
   */
  function paintDocNoHint() {
    const c = docNoCandidates(st.preset.dept, st.preset.docNo);
    el.docNoHint.classList.toggle('bad', c.state === 'unknown');
    const option = (o) => `<option value="${escapeHtml(o.code)}">(${escapeHtml(o.code)}) ${escapeHtml(o.team ? `${o.team} — ${o.name}` : o.name)}</option>`;
    const pick = (list, lead) => `${escapeHtml(lead)}<select aria-label="문서번호 코드 고르기"><option value="">고르세요</option>${list.map(option).join('')}</select>`;
    el.docNoHint.innerHTML = c.state === 'set' ? `(${escapeHtml(c.code)}) ${escapeHtml(c.name)}${deptLearned ? ` — e-Class 인명의 내 부서(${escapeHtml(deptLearned)})에서 찾음` : ''}`
      : c.state === 'unknown' ? `코드 ${escapeHtml(c.code)} 은(는) 문서설정 창의 목록에 없습니다 — 다시 확인하세요`
        : c.state === 'one' ? `부서로 찾음: (${escapeHtml(c.code)}) ${escapeHtml(c.name)} — 비워 두면 이 코드를 씁니다`
          : c.state === 'many' ? pick(c.matches, `부서에 맞는 코드가 ${c.matches.length}개입니다 — 고르세요`)
            : c.state === 'none' ? pick(c.all, '부서에 맞는 코드를 찾지 못했습니다 — 문서설정 창의 목록에서 고르세요')
              : '';
  }

  /*
   * 문서번호 코드를 모르면(공문 설정의 코드도, 부서로 하나로 찾은 코드도 없다) e-Class 인명(쪽지 받는 사람 찾기 — 읽기만)에서 내 이름의 부서를 찾아
   * 빈 칸(부서·문서번호 코드)만 채운다(2026-10-27 사용자 지정: "Doc No. 문서번호 부서 코드 -- 이건 네가 찾아올 수 있잖아"). 적어 둔 칸은 건드리지 않는다.
   * 내 이름(설정 → 일반)이 없거나 동명이인이 부서가 갈리면 그대로 둔다. 찾았거나 판가름이 났으면 이 패널에서는 다시 묻지 않고, 조회가 실패하면(로그인 풀림) 탭을 다시 열 때 또.
   */
  let deptTried = false;
  let deptLearned = '';
  async function learnDept() {
    if (deptTried || st.compareTab) return;
    if (['set', 'one'].includes(docNoCandidates(st.preset.dept, st.preset.docNo).state)) return;
    const name = String(me() || '').replace(/\s/g, '');
    if (!name) return;
    deptTried = true;
    let list;
    try {
      list = await suggest(name);
    } catch {
      deptTried = false;
      return;
    }
    const depts = [...new Set((list || []).filter((x) => String(x.name || '').replace(/\s/g, '') === name).map((x) => String(x.dept || '').trim()).filter(Boolean))];
    if (depts.length !== 1) return;
    const c = docNoCandidates(depts[0], '');
    const fill = (node, value) => { if (value && !node.value.trim()) { node.value = value; return true; } return false; };
    const dept = fill(el.dept, depts[0]);
    const code = c.state === 'one' && !st.preset.docNo && fill(el.docNo, c.code);
    if (!dept && !code) return;
    if (code) deptLearned = depts[0];
    onPresetInput({ ...(dept && { dept: el.dept.value }), ...(code && { docNo: el.docNo.value }) });
    logEvent?.('gongmun', true, `공문 설정 — e-Class 인명에서 내 부서 ${depts[0]}${code ? ` · 문서번호 코드 ${c.code}` : ''} 채움`);
  }

  /** 안내 칸의 목록에서 고르면 문서번호 코드 칸에 들어간다. */
  function onDocNoPick(e) {
    const sel = e.target instanceof Element && e.target.tagName === 'SELECT' ? e.target : null;
    if (!sel || !sel.value) return;
    el.docNo.value = sel.value;
    onPresetInput({ docNo: sel.value });
  }

  /* ---------------------------------------------------------- 탭 */

  function wire() {
    // 공문 창에서 임시저장·상신하고 돌아오면 상신 미확인인 카드를 공문 이력으로 확인한다(checkUnconfirmed).
    const back = () => { if (!document.hidden) checkUnconfirmed(); };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    window.addEventListener('pagehide', () => {
      // 창이 사라지면 잠금이나 저장소 읽기 뒤의 콜백은 실행되지 않을 수 있다.
      if (Object.keys(presetEdits).length) chrome.storage.local.set({ [PRESET_KEY]: st.preset });
      flushWork();
      mailBox.flush();
    });
    el.evidenceToggle.addEventListener('click', () => {
      st.view.evidenceOpen = !st.view.evidenceOpen;
      paintView();
      saveView();
    });
    el.workspaceToggle.addEventListener('click', () => {
      st.view.workspaceOpen = !st.view.workspaceOpen;
      paintView();
      saveView();
    });
    el.viewTabs.addEventListener('click', onViewClick);
    el.viewTabs.addEventListener('keydown', onViewKey);
    el.compare.addEventListener('click', openCompare);
    // 사이드패널과 비교작성 탭이 같은 초안을 본다 — 다른 창이 쓴 것을 따라간다.
    chrome.storage.onChanged?.addListener(onStorageChanged);
    el.kinds.addEventListener('click', onKindClick);
    // 에이전트(공문 검색) — 말 칸의 찾기·Enter, 받은·보낸, 기간, 카드 펴기·eclass 에서 열기.
    el.searchGo.addEventListener('click', onSearchGo);
    el.searchText.addEventListener('keydown', onSearchKey);
    el.searchDir.addEventListener('click', onSearchDirClick);
    el.searchSpan.addEventListener('click', onSearchSpanClick);
    el.searchList.addEventListener('click', onSearchListClick);
    el.file.addEventListener('change', () => {
      const files = [...el.file.files];
      el.file.value = '';
      intake({ files });
    });
    el.agentGo.addEventListener('click', runAgent);
    el.agentInput.addEventListener('keydown', onAgentKey);
    el.agentInput.addEventListener('input', growAgent);
    el.capture.addEventListener('click', onCaptureClick);
    el.manual.addEventListener('click', startManual);
    el.subStart.addEventListener('click', startSubscribe);
    el.startOpinions.addEventListener('click', () => {
      startManual();
      selectView('works');
      el.works.focus();
    });
    el.reset.addEventListener('click', resetWork);
    el.cut.addEventListener('click', onCutClick);
    el.source.addEventListener('click', onSubDocsClick);
    el.compareQuote.addEventListener('click', onCompareQuoteClick);
    el.pick.addEventListener('click', onProjectClick);
    el.projects.addEventListener('click', onProjectClick);
    el.projInfo.addEventListener('click', onProjectClick);
    el.projInfo.addEventListener('toggle', (e) => { if (el.projInfo.contains(e.target)) projOpen = e.target.open; }, true);
    el.fields.addEventListener('input', onFieldInput);
    el.fields.addEventListener('change', onFieldInput);
    el.moreFields.addEventListener('input', onFieldInput);
    el.moreFields.addEventListener('change', onFieldInput);
    el.fields.addEventListener('click', onFieldClick);
    el.title.addEventListener('input', onDocInput);
    el.body.addEventListener('input', onDocInput);
    el.regen.addEventListener('click', regen);
    el.stageBefore.addEventListener('click', () => setStage('before'));
    el.stageAfter.addEventListener('click', () => setStage('after'));
    el.opinionsFresh.addEventListener('click', () => loadOpinions(true));
    el.write.addEventListener('click', writeDoc);
    el.done.addEventListener('click', onDone);
    el.showDoc.addEventListener('click', onShowDoc);
    // 구매의뢰 작성 — 구매 갈래에서 지금 구매 초안으로 구매요청서 초안을 만들어 구매의뢰 갈래로(2026-10-17).
    el.order.addEventListener('click', orderFromHere);
    for (const node of [el.rank, el.retention, el.docNoOne, el.receiver, el.scope, el.emergency, el.approvingOpen, el.drm, el.tag]) {
      node.addEventListener(node.tagName === 'SELECT' || node.type === 'checkbox' ? 'change' : 'input', onSetInput);
    }
    el.setReset.addEventListener('click', resetSet);
    // 결재선 줄 끝의 R&D 탭 — 과제 책임자·행정지원(참조자)을 고치러 간다.
    el.lineGo.addEventListener('click', () => $('tabRnd')?.click());
    el.savePdf.addEventListener('click', savePdf);
    for (const node of [el.tplForm, el.tplFormId, el.tplTitle, el.tplBody]) {
      node.addEventListener('input', onTplInput);
      node.addEventListener('change', onTplInput);
    }
    el.tplPick.addEventListener('change', onTplPick);
    el.tplAdd.addEventListener('click', addTpl);
    el.tplDel.addEventListener('click', dropTpl);
    el.tplEdit.addEventListener('click', () => setTplPreview(false));
    el.tplView.addEventListener('click', () => setTplPreview(true));
    el.tplBox.addEventListener('toggle', () => { if (!el.tplBox.open) setTplPreview(false); });
    // 나가기(✕ — 펼친 양식 칸의 머리 줄 끝)와 Esc — 접어서 제자리로(2026-10-27 사용자 지정: "양식에는 왜 나가기 버튼이 없냐").
    $('gmTplExit').addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.tplBox.open = false;
    });
    el.tplBox.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !el.tplBox.open || e.defaultPrevented) return;
      e.preventDefault();
      el.tplBox.open = false;
      el.tplBox.querySelector('summary')?.focus();
    });
    el.tplName.addEventListener('input', onTplName);
    // 틀에 쓰는 이름 — 누르면 마지막으로 고치던 틀(제목·본문, 처음엔 본문)의 커서 자리에 넣는다.
    for (const node of [el.tplTitle, el.tplBody]) node.addEventListener('focus', () => { tplField = node; });
    el.vars.addEventListener('click', onVarClick);
    el.line.addEventListener('click', e => {
      const key = e.target.closest('button[data-preset]')?.dataset.preset;
      if (key && Object.hasOwn(st.preset, key)) flashFocus(el[key]);
    });
    for (const key of Object.keys(st.preset)) el[key].addEventListener('input', () => onPresetInput({ [key]: el[key].value }));
    el.docNoHint.addEventListener('change', onDocNoPick);
    el.projList.addEventListener('input', onRowInput);
    el.projList.addEventListener('click', onRowClick);
    el.projAdd.addEventListener('click', addRow);
    // 공문 이력 — 누계 줄의 '이력', 접힌 칸 펴기(읽기), 기간(3개월·올해·1y·2y)·전체·새로고침, 카드 펴기·eclass 에서 열기.
    el.feeSum.addEventListener('click', onFeeSumClick);
    el.acctRow.addEventListener('click', onAcctRowClick);
    el.histBox.addEventListener('toggle', onHistToggle);
    el.histSpan.addEventListener('click', onHistSpanClick);
    el.histAll.addEventListener('click', toggleHistAll);
    el.histRefresh.addEventListener('click', () => loadHist({ force: true }));
    el.histNote.addEventListener('click', onHistNoteClick);
    el.histList.addEventListener('click', onHistClick);
    for (const type of ['dragover', 'dragleave']) el.root.addEventListener(type, onDrag);
    el.root.addEventListener('drop', onDrop);
    document.addEventListener('paste', onPaste);
  }

  /** 탭이 보일 때. 처음 한 번 저장해 둔 갈래·과제·양식·초안을 읽는다. */
  async function show() {
    el.root.classList.remove('hidden');
    if (!st.loaded) {
      const saved = await chrome.storage.local.get([KIND_KEY, PROJECTS_KEY, RND_EXTRA_KEY, TEMPLATES_KEY, DRAFT_KEY, DELETED_CARDS, CLOUD_CHECKPOINT, VIEW_KEY, HIST_KEY, SEARCH_KEY, RANKS_KEY]);
      const ranks = saved?.[RANKS_KEY];
      st.ranks = ranks && typeof ranks === 'object' ? Object.fromEntries(Object.entries(ranks).filter(([n, r]) => n && typeof r === 'string' && r.trim()).slice(-RANKS_MAX)) : {};
      rememberDeleted(saved?.[DELETED_CARDS]);
      rememberDeleted(saved?.[CLOUD_CHECKPOINT]?.deletedCards);
      Object.assign(st.hist, normalizeHist(saved?.[HIST_KEY]));
      // 에이전트(공문 검색) — 켜 두었으면 그 갈래로 열리고, 찾아 둔 것·적은 말이 그대로 보인다.
      Object.assign(st.search, normalizeSearch(saved?.[SEARCH_KEY]));
      el.searchText.value = st.search.text;
      const view = saved?.[VIEW_KEY];
      // 비교작성 탭은 늘 두 칸(작성 내용·읽은 내용)으로 시작하고 연 갈래를 본다.
      if (!st.compareTab) st.view = { tab: TAB_LABEL[view?.tab] ? view.tab : 'draft', evidenceOpen: view?.evidenceOpen !== false, workspaceOpen: view?.workspaceOpen !== false };
      st.kind = st.compareTab || (KINDS[saved?.[KIND_KEY]] ? saved[KIND_KEY] : KIND_ORDER[0]);
      st.projects = normalizeProjects(saved?.[PROJECTS_KEY]);
      st.rows = st.projects.map((p) => ({ ...p }));
      st.extra = normalizeRndExtra(saved?.[RND_EXTRA_KEY]);
      st.templates = normalizeTemplates(saved?.[TEMPLATES_KEY]);
      const kept = saved?.[DRAFT_KEY] && typeof saved[DRAFT_KEY] === 'object' ? saved[DRAFT_KEY] : {};
      st.lastProject = typeof kept.lastProject === 'string' ? kept.lastProject : '';
      restoreConsults(kept);
      for (const k of KIND_ORDER) {
        const w = kept[k];
        if (k !== 'consult' && w?.draft && typeof w.draft === 'object' && !st.work[k]) st.work[k] = restoreWork(k, w);
        // 카드로 둔 다른 초안들(초안 카드) — 읽은 파일은 그 카드로 갈 때 읽는다(chooseDraft).
        if (k !== 'consult' && !parkedOf(k).length) {
          const others = savedParked(kept, k, st.work[k]).map((x) => restoreWork(k, x));
          if (others.length) st.parked[k] = others;
        }
      }
      st.loaded = true;
      await Promise.all(KIND_ORDER.map(k => loadFiles(k, st.work[k])));
      await pullCut();   // 비교작성 탭 — 사이드패널이 건넨 오린 견적서
    }
    await loadBook();
    // 구독 장부(요금표·환율·사용자 직급)는 기다리지 않는다 — 읽히면 구독 칸이 제 몫만 다시 그린다.
    subBox.load();
    for (const k of SUB_KINDS) if (st.work[k]?.draft?.subs?.length) syncSubShots(st.work[k]);
    paintKinds();
    paintIntake();
    renderFields();
    paintDraft({ fold: st.kind !== 'consult' });
    paintTpl();
    paintPreset();
    paintHist();
    paintMode();
    paintSearch();
    if (agentOn()) runSearch();
    learnDept();
  }

  /** R&D 탭의 장부(rndBook)를 읽어 초안에서 고를 과제로 — 탭을 열 때마다(R&D 탭에서 과제·연구 내용을 고치고 돌아온다). */
  async function loadBook() {
    // 탭을 다시 열 때 저장된 공문 설정도 확인한다. 읽는 중에 받은 새 입력·변경 알림이 우선이다.
    const before = st.preset;
    const saved = await chrome.storage.local.get([BOOK_KEY, RND_SET_KEY, PLAN.KEY, PRESET_KEY]);
    if (st.preset === before) st.preset = normalizePreset({ ...saved?.[PRESET_KEY], ...presetEdits });
    st.book = normalizeBook(saved?.[BOOK_KEY]);
    st.rnd = rndProjects(st.book, st.projects, today(), st.extra);
    overlayAcct();
    st.rndSet = saved?.[RND_SET_KEY] && typeof saved[RND_SET_KEY] === 'object' ? saved[RND_SET_KEY] : null;
    st.plans = saved?.[PLAN.KEY] && typeof saved[PLAN.KEY] === 'object' ? saved[PLAN.KEY] : {};
  }

  function hide() {
    el.root.classList.add('hidden');
  }

  /** 새로고침(↻). 사이트에서 읽어 올 것이 없다 — 화면만 다시 그린다. */
  async function reload() {
    return show();
  }

  /** Claude 에 닿는지. 닿지 않으면 문서 넣는 곳과 에이전트 칸을 회색으로 내린다(문서 없이 쓰기·규칙으로 읽기는 된다). */
  function paintReady(ready) {
    st.ready = ready;
    el.agent.classList.toggle('off', !ready);
    paintIntake();
  }

  return { wire, show, hide, reload, paintReady, authFailed: histAuthFailed, recoverHist, clearConsultFiles, consultCardOf, linkConsultDoc, consultDocCard: it => docCardOf(it), readConsultGroups, readConsultSends, consultRound: it => roundOf(it), consultSeries: it => seriesOf(it), personalSyncReady, state: st, compareTab: st.compareTab };
}
