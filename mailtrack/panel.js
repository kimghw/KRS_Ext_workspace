// 메일 탭(회신 추적)의 화면. 내가 보낸 메일을 골라 등록하면 받는 사람(To — 참조는 추적하지 않는다, 2026-10-15 사용자 지정)을 도메인(내 도메인은 주소)마다
// "받을 곳" 으로 세우고, 받은 메일에서 회신을 찾아 이어 N/M 으로 센다. 찾기·잇기·저장·병합은 sync(mailtrack/sync.js)가 하고 여기는 그것을 화면에 잇기만 한다.
//
//   머리(연결 칩 · 새로고침 · 등록 + · 마지막 갱신 · 진행 중/완료) → 등록 대화(보낸 메일 고르기) → 목록(메일마다 N/M 배지와 받을 곳 칩)
//   → 상세(보낸 메일 머리·그 첨부·회신 현황이 한 카드, 완료는 회신 현황 옆 · 받을 것(askview.js) · 받을 곳 표 · 회신(수락·거부) · 양식 병합 · 모두 zip · 등록 지우기) → 메일 설정(접힌 칸)
//   받을 것 — 일반 메일은 회신으로 받을 파일·확인할 내용을 정하고(Claude 제안 → 고치기 → 저장) 받을 곳마다 받을 것 n/m 으로 센다. 자문은 자문에서 정한 서류를 보기로만(2026-12-17).
//   선택 등록 뒤에는 새 항목이 보이게 — 한 건이면 그 상세(+ 받을 것 정하기), 여러 건이면 목록에서 '새로 등록' 강조(2026-12-17 사용자 지정: "메일을 등록 했는데 무슨 반응이 없네").
//   메일 더하기·고치기 — 목록 카드(완료·지우기 옆)와 상세 머리(아이콘)에(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고"). 메일 더하기는 같은 일로 뒤에 보낸
//   메일(정정·독촉·추가 안내)을 그 항목에 더한다 — 등록 칸을 같은 자리에서 다시 쓰고(관련 메일이 위로), 묶음은 받는 사람에 든 위원의 메일에. 고치기는 받을 곳의 이름·주소를
//   한 번에(주소는 그 줄에서 바꾼다), 받을 것은 받을 것 칸을 다시 연다(자문의 받을 서류는 자문에서 고친다).
//   보낸 메일 머리 바로 아래에 그 첨부, 그 다음에 수신처별 회신 — 2026-10-16 사용자 지정 "보낸메일, 보낸 메일 첨부가 있어야 하고 그 다음 수신처별 회신".
//   첨부는 회신 현황(진행률) 위, 같은 카드 안에 두고 보낸 메일·받은 회신 머리에 보낸/받은 아이콘 — 2026-10-17 사용자 지정 "첨부파일은 회신 현황 위로 빼고 … 보낸/받은 아이콘을 붙여줘".
//   MCP 주소·내 메일 주소·연결 확인은 connRoot(패널 설정의 연결 갈래 — 2026-10-16 사용자 지정 "연결에는 mcp 서버 내용")가 있으면 거기에 그린다(connTemplate).
//   목록 줄마다 오른쪽 아래 "지우기"(두 번 눌러 확인) — 2026-10-15 사용자 지정 "종료 기능이 없네" · "등록한 메일을 취소하는 기능이 안보임": 접힌 칸에 숨기지 않는다.
// 회신 확인(2026-10-15 사용자 지정 "받은거 accept 할지 거부할지"): 새로 이어진 회신은 "확인 필요" 로 서고 머리·목록에 그 수를 보인다. 수락하면 세고(받을 곳 완료),
// 거부하면 세지 않아 받을 곳은 다시 기다림이 되며 병합 칸에서도 빠진다(잠긴 줄). 설정 requireAccept 를 켜면 회신이 와도 수락해야 센다.
// 2026-12-18 사용자 지정("확인 필요는 수신하면 열어서 사용자의 필요 요구사항을 만족했는지 확인 하고 LLM이 결정하도록 해줘"): 새 회신은 사람이 누르기 전에 judge.js 가 열어
// 수락·거부를 정한다(Claude CLI — 자동 회신·배달 실패는 이 PC 의 규칙). 회신 카드에 "Claude 판정 — 수락: 까닭" 이 보이고 사람은 뒤집을 수 있다. 정하지 못한 회신이 있는
// 받을 곳은 '확인 필요' 로 서고, 목록 둘째 줄·머리의 확인 필요 n 은 그 받을 곳 수다(keyViews 하나로 센다 — 위원 줄·상세 상태와 같은 수).
// 받을 곳에 없는 사람의 정하지 못한 회신은 '연결 필요 n' 으로 따로 센다.
//
// 2026-10-15 사용자 지정: "내가 보낸 메일에서 받는사람 참조자 또는 메일주소가 도메인이 같은 경우 이를 식별해서 등록 … 같은 도메인 메일 수신이
// 보낸 거랑 같으면 완료하는데 이 숫자를 관리 … 메일 내용과 첨부파일을 한 곳에 관리 … docx 파일이나 excel 양식으로 작성을 요청한 경우 받아서 병합까지".
//
// sync 는 주입받는다 — 이 파일은 sync·장부·금고·MCP 어댑터를 import 하지 않는다. test/wiring.test.mjs 가 sidepanel.js 를 jsdom 에서 통째로
// import 하므로 import·생성·wire() 시점에는 chrome·indexedDB·fetch 를 건드리지 않는다(장부는 show() 에서 읽는다).
// 메일 본문(HTML)은 태그를 떼어 글자로만 보인다 — 메일에서 온 HTML 을 innerHTML 에 넣지 않고, 메일에서 온 글은 모두 escape 하거나 textContent 로 넣는다.

import { buildZip } from '../src/zip.js';
import { askPeople, askSummary } from './asks.js';
import { createAskView } from './askview.js';
import { heldOpen, acceptLink } from './block.js';
import { consultCounts, consultPeople, consultStates, consultSummary, consultText, liveAssignments } from './consult.js';
import { mergeOpinions, unpackFiles } from './consultbundle.js';
import { opinionPeople } from './consultopinions.js';
import { createConsultView } from './consultview.js';
import { createDocsTabs } from './docstab.js';
import { createHandoffView } from './handoffview.js';
import { createJudge, judgeable, judgeLine } from './judge.js';
import { createPdfs, pdfKind } from './pdfs.js';
import { LINK_MAX_BYTES, linkFailLine, linkUrl, linkWhyText } from './links.js';
import { relatedOf, sentKeysOf } from './match.js';
import { canPreview, createPreview, kindOf as previewKind } from './preview.js';
import { hasAsks, mailIdsOf } from './model.js';
import { heldNotices, shownStates as statesOf } from './status.js';

/** 지우기 버튼은 두 번 누른다 — 처음 누르면 이만큼 동안 "한 번 더 누르면 지웁니다" 로 바뀌고, 그 안에 다시 누르면 지운다(rndpanel.js 와 같은 방식). */
const CONFIRM_MS = 3000;
/**
 * 머리의 "마지막 갱신 n분 전" 을 이만큼마다 다시 쓰고, 같은 틱에 저절로 갱신할 때가 됐는지 본다(autoTick) — 탭이 보일 때만.
 * 그래서 열어 둔 탭은 autoRefreshMin 이 지난 뒤 늦어도 이만큼 안에 회신을 찾는다.
 */
const TICK_MS = 30_000;
/** 방금 등록한 메일을 목록에서 '새로 등록' 으로 강조해 두는 시간. */
const FRESH_MS = 8000;
/** 인증 허용+수신을 연 뒤 저절로 새로고침하기까지 — 메일 보안이 붙잡은 메일을 받은 편지함으로 보내는 틈(2026-12-19). */
const HELD_REFRESH_MS = 20_000;
/** 등록 대화·설정의 보낸 메일 기간(일). */
const DAY_CHOICES = [7, 14, 30, 60];
/** mcp/outlook.js 의 MCP_URL_DEFAULT 와 같은 값 — 그 파일을 import 하지 않으려고 따로 둔다(병렬 작업·wiring 안전). */
const MCP_URL_DEFAULT = 'http://localhost:5001/mcp';
/** 장부가 아직 없을 때 화면이 기대는 설정 기본값(model.js 의 DEFAULTS 와 같은 뜻). */
const SETTINGS_FALLBACK = { mcpUrl: MCP_URL_DEFAULT, userEmail: '', sentDays: 30, windowDays: 90, ownByAddress: true, useHeaders: false, autoRefreshMin: 10, requireAccept: false, autoAcceptSent: true };
const EXPECT_STATES = ['open', 'done', 'excluded'];
const STATE_TEXT = { open: '기다림', done: '완료', excluded: '제외' };
/** 자문 위원의 회신 뒤 서류 검사 단계(consult.js consultStates) — 회신만 와서는 완료가 아니다(2026-12-16 사용자 지정: "수신만 했는데 완료라고 하면 안되지.. 검사하고 확인해야지"). */
const DOC_TEXT = { checking: '검사 중', ready: '검사 전', failed: '검사 실패', review: '확인 필요', missing: '서류 부족' };
/** 일반 메일의 받을 것(asks.js)이 덜 온 곳 — 자문의 서류 부족 자리(2026-12-17, fable·astra 와 정함). */
const ASK_MISSING_TEXT = '받을 것 부족';
/** 메일 보안이 붙잡은 메일이 있는 받을 곳의 상태(2026-12-16 사용자 지정: "인증이 필요한건 인증이라고 표기해줘"). */
const HELD_TEXT = '인증';
/** 붙잡힌 것이 위원 쪽 서버의 배달 실패 통지인 받을 곳 — 인증 대신 이 글자(과제 공유 파일 ../src/consultshare.js 의 bounced 와 같은 말). */
const BOUNCE_TEXT = '배달 실패';
/** 사람이 서류를 보고 확인한 위원 · 그 서류를 행정지원에게 보낸 위원의 상태 글자(2026-12-19 — 완료의 한 갈래, 색은 완료와 같다). */
const CONFIRM_TEXT = '확인함';
const HANDOFF_TEXT = '발송됨';
/** 보냈지만 장부에 기록이 없는 위원(handoffview.js unsaved) — 이 패널이 열려 있는 동안만 안다. */
const UNSAVED_TEXT = '발송 기록 저장 안 됨';
const UNSAVED_TIP = '보냈지만 발송 기록을 저장하지 못했습니다 — 다시 보내지 말고 송부를 열어 발송 기록을 저장해 주세요';
/** 목록 카드의 상태별 수를 세우는 차례 — 사람이 볼 것부터, 기다리는 것, 끝난 것, 제외(2026-12-23). */
const COUNT_ORDER = [BOUNCE_TEXT, HELD_TEXT, DOC_TEXT.review, DOC_TEXT.failed, DOC_TEXT.missing, ASK_MISSING_TEXT, DOC_TEXT.checking, DOC_TEXT.ready, STATE_TEXT.open, STATE_TEXT.done, CONFIRM_TEXT, HANDOFF_TEXT, STATE_TEXT.excluded];
const FOLD_OPEN = '펼쳐서 받을 곳마다 보기';
const FOLD_CLOSE = '접기';
const shownText = (state, consult = true) => (state === 'held' ? HELD_TEXT : !consult && state === 'missing' ? ASK_MISSING_TEXT : STATE_TEXT[state] || DOC_TEXT[state] || STATE_TEXT.open);
/** 받을 곳의 상태 글자 — 목록 칩과 상세의 상태 칸이 같은 말을 하도록 둘 다 이것을 쓴다(2026-12-17). notice 는 그 곳을 붙잡은 알림. */
const stateWord = (state, notice = null, consult = true) => (state === 'held' && notice?.kind === 'ndr' ? BOUNCE_TEXT : shownText(state, consult));
/** 회신한 받을 곳의 수 — 자문은 위원 수라고 붙인다(2026-12-17 사용자 지정: "회신 4/8 이라고 되어 있고" — 무엇의 수인지). 목록 배지와 상세 머리가 같이 쓴다. */
const ratioText = (consult, responded, expected) => (consult ? `위원 ${responded}/${expected} 회신` : `${responded}/${expected}`);
/** 회신의 확인 상태(model.js REVIEW_STATES 와 같은 값 — import 하지 않는다) — 칩 글과 풀이. */
const REVIEW_STATES = ['pending', 'accepted', 'rejected'];
const REVIEW_TEXT = { pending: '확인 필요', accepted: '수락', rejected: '거부' };
const REVIEW_TIP = { pending: '아직 정하지 않은 회신 — Claude 가 정하지 못했으면 수락하거나 거부해 주세요', accepted: '받은 것으로 친 회신', rejected: '받은 것으로 치지 않은 회신 — 받을 곳은 다시 기다립니다' };
/** 내가 뒤에 보낸 회신(sentReplies)의 안내 — 보이기만 하고 세지 않는다(2026-12-18 사용자 지정: "내가 추가로 회신한 내용이 있는지 확인할 수 있게 해줘"). */
const MINE_TIP = '원 메일을 보낸 뒤에 내가 이 곳에 더 보낸 메일입니다 — 회신으로 세지 않고, 받을 곳 상태·서류 수는 그대로입니다';
/** 목록·머리의 확인 필요 n(받을 곳 수)·연결 필요 n(받을 곳에 없는 사람의 회신 수)의 풀이. */
const REVIEW_COUNT_TIP = 'Claude 가 정하지 못해 사람이 볼 받을 곳 — 회신의 수락·거부나 서류 확인';
const LINK_COUNT_TIP = '받을 곳에 없는 사람의 회신 — 상세에서 받을 곳에 연결하거나 거부하세요';
/** 로그인 오류의 알림이 누르라고 하는 것 — 머리에 열기가 있을 때 · 없을 때(로그인 주소는 새로고침이 받아 온다). */
const PRESS_LOGIN = '머리의 열기를 눌러 다시 로그인하세요';
const PRESS_REFRESH = '머리의 새로고침을 누르세요. 열기가 나오지 않으면 MCP 서버에서 로그인한 뒤 다시 누르세요';
/**
 * 메일 보안(block@krs.co.kr)이 붙잡아 둔 회신(block.js) — 회신 카드로 두지도 세지도 않고 "보안 인증 필요" 알림으로만 보인다(2026-12-16 사용자 지정:
 * "일단 보완메일은 인증 필요하다는 알림 정도만 주면 좋을듯 해"). 원 메일이 이어지면 알림은 사라진다(block.js heldOpen).
 */
const HELD_HINT = '알림 메일에서 [수신]을 누르면 받은 회신으로 들어옵니다';
const HELD_TIP = '메일 보안(block@krs.co.kr)이 인증을 기다리며 붙잡아 둔 회신입니다 — 아직 받은 것으로 세지 않습니다. 알림의 [인증 허용+수신]이나 [수신]을 누르면 원 메일이 받은 편지함에 오고, 새로고침이 회신으로 잇습니다';
/**
 * 인증 글자·알림 줄의 인증 허용+수신 단추 — 알림 본문이 금고에 있으면 알림 메일의 [인증 허용+수신]을 사이드 패널에서 바로 연다(2026-12-19 사용자 지정:
 * "이거 수신대기 인 경우 인증누르면 인증+수신이 되도록 해줘" · "사이드 패널에서는 가능하지?"). 링크를 못 찾거나 인증 만료 시간이 지났으면 전처럼 Outlook 에서 알림 메일을 연다.
 */
const ACCEPT_TIP = '누르면 메일 보안에 [인증 허용+수신]을 보냅니다 — 이 보낸 사람을 인증 허용 필터에 올리고 붙잡힌 메일을 받은 편지함으로 보냅니다(결과는 새 탭, 잠시 뒤 새로고침이 회신으로 잇습니다)';
const ACCEPT_HINT = '인증 허용+수신을 누르면 원 메일이 받은 회신으로 들어옵니다';
/** 붙잡힌 것이 위원 쪽 메일 서버의 배달 실패 통지일 때 — 회신이 아니라 보낸 메일이 닿지 않았다는 뜻이다. */
const BOUNCE_TIP = '받는 쪽 메일 서버가 보낸 배달 실패 통지입니다 — 보낸 메일이 전달되지 않았을 수 있습니다';
const COMPLETE_TIP = '받아 둔 본문·첨부와 합본, 메일 탭에서 다운로드한 파일, 이어진 자문 카드의 파일을 지우고 추적을 끝냅니다. 회신·서류 확인 기록과 Outlook 메일은 남습니다';
const RESTORE_TIP = '추적 상태를 그대로 두고 Outlook 원본에서 본문과 첨부를 다시 받습니다. 외부 링크·직접 넣은 파일·합본·다운로드 폴더의 파일은 복구되지 않습니다.';
const CLEAN_TIP = '다시 받은 본문·첨부와 합본, 메일 탭에서 다운로드한 파일을 지웁니다. 회신·확인 기록과 Outlook 원본은 남습니다.';
const MIME_ZIP = 'application/zip';
/**
 * 양식 갈래마다 병합하지 못하는 같은 집안의 형식 — 옛 이진 형식(.xls·.doc)과 매크로·서식 파일(ooxml/merge.js mergeKind 가 받지 않는 것).
 * 병합 칸에 잠근 줄로 보인다(2026-10-15 통합 때 더함 — 회신이 왔는데 병합 칸에 없으면 까닭을 알 수 없었다).
 */
const UNSUPPORTED = { xlsx: /\.(xls|xlsm|xlsb|xltx|xltm)$/i, docx: /\.(doc|docm|dotx|dotm)$/i };

/**
 * @param {{ root?: HTMLElement, connRoot?: HTMLElement|null, $: (id:string) => HTMLElement|null, escapeHtml?: (v:any) => string,
 *   logEvent?: (kind:string, ok:boolean, text:string, data?:object) => void, sync: object,
 *   flash?: (btn:HTMLElement, text:string, ms?:number) => void,
 *   download?: (file:{ name:string, bytes:Uint8Array, mime:string }) => Promise<void>,
 *   openTab?: (url:string) => any, copyText?: (text:string) => Promise<boolean>, now?: () => number, confirmMs?: number, heldRefreshMs?: number, tickMs?: number,
 *   askConsultReceipt?: Function, readConsultText?: Function, consultBundle?: { buildPdf?: Function, toPdf?: Function, expert?: Function },
 *   askMailAsks?: Function, askMailReceipt?: Function, askMailReply?: Function, grantLink?: (url:string) => Promise<boolean>, renderPdf?: Function, consultHandoff?: object }} deps
 *   root 은 sidepanel.html 의 <section id="mail" class="mail hidden"> — 화면 조각은 전부 이 안에 만든다(id·class 는 mt 접두).
 *   sync 는 mailtrack/sync.js createSync 의 것(검사에서는 흉내). download 는 {name, bytes, mime} 하나를 받는다.
 *   connRoot 은 (있으면) MCP 주소·내 메일 주소·연결 확인을 그릴 다른 칸 — 패널 설정의 연결 갈래(sidepanel.html #connOutlook). 없으면 메일 설정 칸 맨 위에 그린다.
 *   askMailAsks·askMailReceipt 는 일반 메일의 받을 것 제안·회신 확인(Claude CLI 만 — src/mailasks.js). 없으면 받을 것은 손으로 적고 손으로 표시한다.
 *   askMailReply 는 새 회신의 수락·거부 판정(Claude CLI 만 — judge.js, 자동 회신·배달 실패는 이 PC 의 규칙으로). 없으면 판정하지 않고 지금처럼 사람이 정한다.
 *   grantLink 는 회신 본문의 링크를 받을 사이트 접근 권한을 묻는다('다시 받기'를 누를 때만 — index.js siteAccess). 없으면 묻지 않고 다시 받아 본다.
 *   consultHandoff 는 자문 서류 송부(2026-12-19 — ../src/consultsend.js createConsultSend 의 { plan, way, send, find, title, lines }, sidepanel.js 가 꽂는다). 없으면 송부 단추가 없다.
 *   renderPdf 는 미리보기(preview.js)가 PDF 를 쪽 그림으로 그릴 것(sidepanel.js 가 doctext/browser.js pdfPreviewPages 를 꽂는다). 없으면 PDF 는 새 탭으로만 본다.
 */
export function createMailPanel({
  root, $, escapeHtml, logEvent, sync, connRoot = null, flash = () => {}, download = defaultDownload, removeDownloads = defaultRemoveDownloads, clearConsultFiles = null,
  askConsultReceipt, readConsultText, consultBundle = null, askMailAsks = null, askMailReceipt = null, askMailReply = null, grantLink = null, renderPdf = null, consultHandoff = null,
  openTab = (url) => chrome.tabs.create({ url }), copyText = defaultCopy, now = () => Date.now(), confirmMs = CONFIRM_MS, heldRefreshMs = HELD_REFRESH_MS,
  tickMs = TICK_MS, handoffAgent = null, consultDocs = null, consultRound = () => 0, consultSeries = () => '',
} = {}) {
  if (!sync) throw new Error('createMailPanel: sync 가 필요합니다');
  const host = root || (typeof $ === 'function' ? $('mail') : null) || globalThis.document?.createElement('section');
  if (!host) throw new Error('createMailPanel: #mail 칸이 없습니다');
  const doc = host.ownerDocument;
  const esc = typeof escapeHtml === 'function' ? escapeHtml : escText;
  const log = typeof logEvent === 'function' ? logEvent : () => {};

  host.innerHTML = TEMPLATE;
  // MCP 주소·내 메일 주소·연결 확인(connTemplate) — 패널 설정의 연결 갈래(connRoot)가 있으면 거기에(상태 칩·로그인 열기·알림 줄을 따로 두고) 메일 설정 칸에는
  // 안내 한 줄만, 없으면 메일 설정 칸 맨 위에(칩·알림 줄은 머리와 메일 설정의 것을 같이 쓴다).
  const connHost = connRoot || null;
  if (connHost) connHost.innerHTML = connTemplate({ standalone: true });
  host.querySelector('#mtSetBody').insertAdjacentHTML('afterbegin', connHost ? CONN_NOTE : connTemplate({ standalone: false }));
  const q = (id) => host.querySelector(`#${id}`) || (connHost ? connHost.querySelector(`#${id}`) : null);
  const el = {
    state: q('mtState'), auth: q('mtAuth'), refresh: q('mtRefresh'), register: q('mtRegister'), summary: q('mtSummary'), stamp: q('mtStamp'), msg: q('mtMsg'),
    reg: q('mtReg'), regTitle: q('mtRegTitle'), regHint: q('mtRegHint'), regDays: q('mtRegDays'), regQ: q('mtRegQ'), regList: q('mtRegList'), regMsg: q('mtRegMsg'), regGo: q('mtRegGo'), regCancel: q('mtRegCancel'),
    edit: q('mtEdit'), followups: q('mtFollowups'),
    listBox: q('mtListBox'), list: q('mtList'), empty: q('mtEmpty'), pending: q('mtPending'),
    detail: q('mtDetail'), back: q('mtBack'), asks: q('mtAsks'), header: q('mtHeader'), status: q('mtStatus'), progress: q('mtProgress'), expect: q('mtExpect'), expectRows: q('mtConsultList'), expectAdd: q('mtExpectAdd'), expectAddr: q('mtExpectAddr'),
    sent: q('mtSent'), sentBody: q('mtSentBody'), sentText: q('mtSentText'), sentAtts: q('mtSentAtts'),
    replies: q('mtReplies'), replyCount: q('mtReplyCount'), replyTitle: q('mtReplyTitle'), mineCount: q('mtMineCount'),
    merge: q('mtMerge'), mergeTpl: q('mtMergeTpl'), mergeFiles: q('mtMergeFiles'), mergeHdrRow: q('mtMergeHdrRow'), mergeHdr: q('mtMergeHdr'),
    mergeModeRow: q('mtMergeModeRow'), mergeMode: q('mtMergeMode'), mergeGo: q('mtMergeGo'), mergeReport: q('mtMergeReport'),
    allZip: q('mtAllZip'), close: q('mtClose'), restore: q('mtRestore'), clean: q('mtClean'), remove: q('mtRemove'),
    settings: q('mtSettings'), setState: q('mtSetState'), url: q('mtUrl'), userEmail: q('mtUserEmail'), sentDays: q('mtSentDays'),
    windowDays: q('mtWindowDays'), autoMin: q('mtAutoMin'), ownByAddress: q('mtOwnByAddress'), useHeaders: q('mtUseHeaders'), requireAccept: q('mtRequireAccept'),
    autoAcceptSent: q('mtAutoAcceptSent'),
    probe: q('mtProbe'), setMsg: q('mtSetMsg'),
    // 연결 갈래에 그렸을 때만 있는 것 — 없으면 머리 칩(mtState)·머리의 열기(mtAuth)·메일 설정의 알림 줄(mtSetMsg)이 그 몫을 한다.
    connState: q('mtConnState'), connAuth: q('mtConnAuth'), connMsg: q('mtConnMsg') || q('mtSetMsg'),
  };

  const st = {
    wired: false, shown: false, book: null,
    // 목록에서 펼쳐 둔 카드(foldKey) — 갱신이 목록을 다시 그려도, 상세에 갔다 와도 펼친 채로 둔다. 처음에는 모두 접혀 있다.
    unfolded: new Set(),
    // 연결 칩 — state: idle·checking·ok·offline·auth·notool·error, authUrl 은 로그인 창 주소(auth 일 때만). probe 는 마지막 확인 결과.
    conn: { state: 'idle', text: '', authUrl: '' }, probe: null, probeFail: '', probeRun: null, refreshRun: null, bg: null, tick: null,
    // 열어 둔 동안의 저절로 갱신(autoTick) — 도는 것(auto), 실패한 서버 확인의 때(autoAt — 서버가 꺼져 있으면 다시 확인도 autoRefreshMin 뒤에), 마지막 실패 글(autoFail — 같은 실패는 한 번만 적는다).
    auto: null, autoAt: 0, autoFail: '',
    // 보는 곳 — 목록(list) 또는 상세(detail, itemId).
    view: 'list', itemId: null,
    // 상세에서 펼친 것(보낸 메일 머리의 받는 사람 칸 metaOpen · 본문 sentOpen · 회신 openBodies), 금고에서 읽어 둔 본문·첨부(cache — 지금 보는 메일 것만), 서버에 저장한 경로(paths).
    metaOpen: false, sentOpen: false, openBodies: new Set(), cache: null, paths: {},
    // 사람이 접거나 편 회신 카드(메일 id → 접힘 true/false) — 패널이 살아 있는 동안 메일을 오가도 기억한다(장부에 쓰지 않는다). 없으면 처음 모양(foldedOf).
    replyFold: new Map(),
    // 병합 — 고른 양식(첨부 id), 사람이 끈 회신 첨부(`${messageId}\u0001${attachmentId}` — 새로 온 것은 켜진 채로 선다), 도는 중인가.
    mergeTpl: '', mergeOff: new Set(), merging: false,
    // 등록 대화 — 열렸는가, 불러온 보낸 메일(SentHead[]), 고른 id, 거르기 글, 불러오는 차례(늦게 온 옛 응답은 버린다), 등록 중인가.
    // outcome 은 이번 등록의 메일마다 결과(added·skipped·failed + 까닭 why — 줄에 칩으로).
    // mode 는 'register'(보낸 메일 등록) 또는 'attach'(메일 더하기 — target: { ids: 대상 항목들, batch, subject }).
    reg: { open: false, mode: 'register', target: null, list: [], picked: new Set(), q: '', seq: 0, loading: false, busy: false, outcome: new Map() },
    // 고치기 칸 — 열려 있으면 { ids: 대상 항목들, batch }.
    edit: null,
    // 방금 등록한 메일(목록에서 잠깐 '새로 등록' 으로 강조 — 2026-12-17 사용자 지정: "메일을 등록 했는데 무슨 반응이 없네")와 그 강조를 끄는 타이머.
    fresh: new Set(), freshTimer: null, freshText: '새로 등록',
  };

  /* ---------------------------------------------------------- 장부 읽기 */

  const items = () => (Array.isArray(st.book?.items) ? st.book.items : []);
  const itemOf = (id) => items().find((x) => x.id === id) || null;
  const settingsOf = () => ({ ...SETTINGS_FALLBACK, ...(st.book?.settings || {}) });
  // 완료한 메일의 파일만 다시 받아도 추적은 계속 끝난 상태다. 이미 다시 추적한 메일도 지웠던 파일을 받을 수 있다.
  const isFinished = (it) => it.closed && !!(it.cleanedAt || it.restoredAt);
  const canRestore = (it) => typeof sync.restore === 'function' && !!(it?.cleanedAt || it?.restorePending);
  const canClean = (it) => it.closed && it.restoredAt && !it.cleanedAt && typeof sync.complete === 'function';
  const unitOf = (b) => b.dataset.batch ? items().filter((x) => x.consult?.batch === b.dataset.batch) : [itemOf(b.dataset.id)].filter(Boolean);
  // 화면을 옮기거나 새로 그려도 같은 메일에서 다시 받기와 정리·등록 지우기가 겹치지 않게 한다.
  const fileOps = new Map();
  const busyFiles = (it) => fileOps.has(it.id) || handoffAgent?.busy(it.id);
  function setFileOp(unit, op) {
    if (op && unit.some((it) => it.id === st.itemId)) {
      disarm(el.close);
      disarm(el.clean);
      disarm(el.remove);
    }
    for (const it of unit) {
      if (op) fileOps.set(it.id, op);
      else fileOps.delete(it.id);
    }
    paintFileButtons();
  }
  function paintFileButtons() {
    if (st.view === 'detail') {
      const op = fileOps.get(st.itemId);
      for (const b of [el.close, el.clean, el.restore, el.remove]) b.disabled = !!op;
      el.restore.textContent = op === 'restore' ? '불러오는 중…' : '다시 불러오기';
      return;
    }
    for (const b of el.list.querySelectorAll('.mt-item-remove,.mt-item-done,.mt-item-restore,.mt-item-clean,.mt-item-handoff')) {
      const unit = fileOps.size ? unitOf(b) : [];
      b.disabled = unit.some(busyFiles);
      if (b.classList.contains('mt-item-restore')) b.textContent = unit.some((it) => fileOps.get(it.id) === 'restore') ? '불러오는 중…' : '다시 불러오기';
    }
  }
  // 받을 것을 정한 일반 메일은 받을 곳이 다 회신해도 받을 것까지 다 와야 완료다(자문 서류와 같다).
  // 정하지 못한 회신이 있어 확인 필요인 받을 곳이 있으면 완료가 아니다(2026-12-18 — 배지와 받을 곳 줄이 같은 말을 하게).
  const isComplete = (it) => isFinished(it) || (statusOf(it).done && (!it.consult || consultSummary(it).done) && (!hasAsks(it) || askSummary(it).done) && !reviewCountOf(it));
  const isOpen = (it) => !it.closed && !isComplete(it);
  /**
   * 목록의 단위 — 위원별로 따로 보낸 자문 메일(같은 consult.batch — 공문 탭 메일의 '위원별로', 2026-12-15 사용자 지정: "이거 자문위원별로 따로따로 메일 보낼 수 있게 해줘" ·
   * "메일 수신대기는... 알아서 잘 처리해주고")은 한 단위(카드 한 장), 나머지는 메일 하나가 한 단위. 차례는 묶음의 첫 메일이 선 자리.
   * 묶음은 하나라도 진행 중이면 진행 중, 모두 완료면 완료, 모두 닫았으면 닫음.
   */
  function unitsOf(list) {
    const out = [];
    const at = new Map();
    for (const it of list) {
      const b = it.consult?.batch;
      if (b && at.has(b)) { at.get(b).push(it); continue; }
      const unit = [it];
      if (b) at.set(b, unit);
      out.push(unit);
    }
    return out;
  }
  /**
   * 같은 자문의 라운드(1R·2R …)는 붙여 세운다(2026-12-23 사용자 지정: "왠만하면 같은 가운드는 인접하게 해줘") — 자리는 그 가운데 가장 위에 선 단위의 자리,
   * 그 안에서는 늦은 라운드가 위(같은 라운드끼리는 서 있던 차례). 어느 자문인지 모르는 단위(consultSeries 가 '' 이거나 메일마다 다름)는 제자리.
   */
  function seriesTogether(units) {
    const keyOf = (unit) => {
      if (!unit[0].consult) return '';
      const keys = new Set(unit.map(it => String(consultSeries(it) || '')));
      return keys.size === 1 ? [...keys][0] : '';
    };
    const roundOfUnit = (unit) => Math.max(0, ...unit.map(it => Number(consultRound(it)) || 0));
    const groups = [];
    const at = new Map();
    for (const unit of units) {
      const key = keyOf(unit);
      if (key && at.has(key)) { at.get(key).push(unit); continue; }
      const group = [unit];
      if (key) at.set(key, group);
      groups.push(group);
    }
    return groups.flatMap(group => (group.length > 1 ? group.sort((a, b) => roundOfUnit(b) - roundOfUnit(a)) : group));
  }
  // 원제목은 그대로 두고 같은 차수로 확인된 자문에만 카드와 같은 배지를 붙인다.
  function roundBadge(unit) {
    if (!unit[0].consult) return '';
    const rounds = new Set(unit.map(it => consultRound(it)));
    const [round] = rounds;
    return rounds.size === 1 && Number.isSafeInteger(round) && round > 0
      ? `<b class="mt-round" title="자문 ${round}라운드">${round}R</b>` : '';
  }
  /** 위원별로 따로 보낸 묶음의 한 통인가 — 같은 consult.batch 의 메일이 장부에 둘 이상(목록이 카드 한 장으로 묶는 것, unitsOf). */
  const inBatch = (it) => !!it?.consult?.batch && items().filter((x) => x.consult?.batch === it.consult.batch).length > 1;
  const port = () => portOf(settingsOf().mcpUrl);
  // Claude CLI 는 한 번에 한 메일만 — 자문 서류 확인과 받을 것 제안·확인이 같은 차례를 쓴다.
  const cliLock = { active: '' };
  // 미리보기 덮개(2026-12-18 사용자 지정: "미리보기 기능을 넣어줘, 전체 합본 미리보기 각각 파일 미리 보기.") — 회신·보낸 메일의 첨부 줄이 쓰고, 자문 서류 줄의 파일·받은 서류 전체는
  // 서류 탭(아래 docsTabs)을 열 수 없을 때만(2026-12-20).
  // 다운로드 폴더에 저장하지 않는다. 완료·등록 지우기·탭 숨기기·목록으로 돌아가기에 닫는다(만든 blob URL 도 푼다).
  // 받은 첨부를 이 PC 에서 PDF 로 저장(2026-12-20 사용자 지정: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘" — pdfs.js). 문서는 다리의 LibreOffice,
  // 그림은 브라우저(consultBundle 의 officeReady·officePdf·imagePdf). 다리·실행 환경이 없으면 아무것도 바꾸지 않고 예전처럼 원본으로("이건 설치되지 않으면 기존대로 하도록 해줘").
  // 지운 항목·완료해 파일을 지운 항목에는 담지 않는다(그 사이 끝난 바꾸기는 치운다 — 2026-12-20 검토, "완료 하면 … 생성한 모든 파일을 삭제").
  const pdfs = createPdfs({ store: sync, ready: consultBundle?.officeReady || null, office: consultBundle?.officePdf || null, image: consultBundle?.imagePdf || null, now,
    onReady: () => paint(), alive: (id) => { const it = itemOf(id); return !!it && !it.cleanedAt; } });
  // 미리보기는 PDF 본으로(2026-12-20 사용자 지정: "미리보기는 PDf 본을 보면 될거 같은데") — 아직 바꾸지 않은 문서는 열 때 바꾼다(owner = 메일 id).
  const preview = createPreview({ host, icon, openTab: (url) => openTab(url), renderPdf: typeof renderPdf === 'function' ? renderPdf : null, pdfOf: (bytes, opts) => pdfs.pdfOf(bytes, opts) });
  // 위원이 보내온 서류 전체는 브라우저 탭에서(2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯" — docstab.js). 탭의 확인은 포트로 와서 여기서 남긴다.
  const docsTabs = createDocsTabs({
    setConfirm: (id, address, on) => consult.setConfirm(id, address, on),
    // 서류 줄 하나의 탭(2026-12-20 — 서류 줄의 파일 미리보기)의 '이 서류 확인'.
    setRowConfirm: (id, address, label, on) => consult.setRowConfirm(id, address, label, on),
    openTab: (url) => openTab(url),
  });
  // 자문 서류 송부 팝업 — 위원별 PDF를 ZIP 하나에 담아 행정지원에게 보낸다.
  const handoffView = consultHandoff ? createHandoffView({
    host, esc, icon, sync, items, handoff: consultHandoff, bundle: consultBundle, expert: consultBundle?.expert || null, nameOf: (it, e) => nameOf(it, e),
    agent: handoffAgent, book: () => st.book,
    changed: () => { absorb(null); paint(); }, now, fmtTime,
  }) : null;
  const consult = createConsultView({
    root: q('mtConsult'), list: el.expectRows, esc, fmtTime, sync, now, log, ask: askConsultReceipt, readText: readConsultText,
    download: (file, itemId) => keepDownload(itemId, file), openTab: (url) => openTab(url), bundle: consultBundle, icon,
    items, current: () => itemOf(st.itemId), changed: () => { absorb(null); paint(); }, lock: cliLock,
    preview, docs: docsTabs, nameOf: (it, e) => nameOf(it, e),
    // 위원 블록의 본문·첨부 모두 받기 · 송부(2026-12-19).
    saveAll: (id, address, btn) => memberZip(id, address, btn),
    handoff: handoffView ? (id, address, btn) => handoffView.open({ ids: [id], only: address, trigger: btn }) : null,
  });
  // 새 회신의 수락·거부(2026-12-18) — 같은 Claude CLI 차례를 쓰고, 그릴 때 서류 확인보다 먼저 부른다(거부한 회신의 첨부는 서류 확인에서 빠진다).
  const judge = createJudge({ sync, items, ask: askMailReply, lock: cliLock, changed: () => { absorb(null); paint(); }, log, htmlToText });
  // 일반 메일의 받을 것 — 정하기(Claude 제안 → 고치기 → 저장)와 회신 확인. 자문 메일이면 칸을 숨긴다(2026-12-19 — 서류는 수신처별의 위원 블록에).
  const asks = createAskView({
    root: el.asks, list: el.expectRows, esc, fmtTime, sync, now, log, readText: readConsultText, ask: askMailReceipt, suggest: askMailAsks, htmlToText,
    items, current: () => itemOf(st.itemId), changed: () => { absorb(null); paint(); }, lock: cliLock,
  });

  /**
   * 자문 위원의 성명·소속 — 자문 카드에서 받는 주소로 찾는다(consultBundle.expert, 합본 이름과 같은 길). 목록 칩과 받을 곳 표가 주소 대신 이름(소속)을 먼저 보인다
   * (2026-12-17). 그릴 때 아직 찾지 않은 주소만 찾고(비동기 — import·wire() 때는 부르지 않는다) 하나라도 찾으면 다시 그린다. 못 찾은 주소도 기억해 되풀이하지 않는다.
   */
  const experts = new Map();
  function lookupExperts() {
    const find = consultBundle?.expert;
    if (typeof find !== 'function') return;
    // 주소를 고친 위원은 자문 카드에 옛 주소로 있을 수 있어 고침 전 주소로도 찾는다.
    const want = [...new Set(items().filter((it) => it.consult).flatMap((it) => (it.expect || []).flatMap((e) => [lowerAddr(e.addresses?.[0]), lowerAddr(e.fixedFrom)])))]
      .filter((a) => a && !experts.has(a));
    if (!want.length) return;
    for (const a of want) experts.set(a, null);
    Promise.all(want.map((a) => Promise.resolve().then(() => find(a)).then((x) => {
      const name = String(x?.name || '').trim();
      if (name) experts.set(a, { name, org: String(x?.org || '').trim() });
      return !!name;
    }).catch(() => false))).then((found) => { if (found.some(Boolean) && st.shown) paint(); });
  }
  /** 받을 곳의 보이는 이름 — 사람이 고친 이름(named)이 먼저, 자문 위원은 성명(소속)(고친 주소면 고침 전 주소로도), 모르면 장부의 이름(받는 사람 이름·주소·도메인). */
  function nameOf(it, e) {
    if (e.named && e.label) return e.label;
    const x = it?.consult ? experts.get(lowerAddr(e.addresses?.[0])) || experts.get(lowerAddr(e.fixedFrom)) : null;
    return x ? (x.org ? `${x.name}(${x.org})` : x.name) : e.label || e.key;
  }

  /**
   * sync 의 조작 뒤 장부를 다시 잡는다 — sync.book() 이 마지막 장부다(계약). 돌려받은 것이 장부 꼴이면 그것을,
   * 항목 꼴(TrackedItem)이면 그 항목만 갈아 끼운다(sync 가 어느 쪽을 돌려줘도 화면이 따라오게).
   */
  function absorb(ret) {
    let b = null;
    try { b = sync.book?.() || null; } catch { b = null; }
    if (ret && typeof ret === 'object' && Array.isArray(ret.items)) b = ret;
    if (!b || !Array.isArray(b.items)) b = st.book;
    if (b && ret && typeof ret === 'object' && !Array.isArray(ret.items) && ret.id && Array.isArray(ret.expect)) {
      b = { ...b, items: b.items.map((x) => (x.id === ret.id ? ret : x)) };
    }
    st.book = b;
  }

  /* ---------------------------------------------------------- 알림 줄 · 오류 */

  function setMsg(text, kind = '') {
    el.msg.className = `status mt-msg${kind ? ` ${kind}` : ''}`;
    el.msg.textContent = text;
  }
  function setRegMsg(text, kind = '') {
    el.regMsg.className = `status mt-reg-msg${kind ? ` ${kind}` : ''}`;
    el.regMsg.textContent = text;
  }
  function setSetMsg(text, kind = '', target = el.setMsg) {
    target.className = `status mt-set-msg${kind ? ` ${kind}` : ''}`;
    target.textContent = text;
  }
  /** 서버 주소·내 메일 주소·연결 확인의 알림 — 연결 갈래에 그렸으면 그쪽 줄, 아니면 메일 설정의 줄. */
  const setConnMsg = (text, kind = '') => setSetMsg(text, kind, el.connMsg);

  /** sync 가 던진 오류를 사람 말로 — kind 는 offline·auth·notool·badurl 이면 머리 칩도 바꾼다. */
  function msgOf(info) {
    if (info.kind === 'offline') return `Outlook MCP 서버가 꺼져 있습니다(${settingsOf().mcpUrl || MCP_URL_DEFAULT})`;
    // 로그인 주소를 받지 못했으면 머리에 열기가 없다(setConn) — 없는 단추를 누르라고 하지 않는다.
    if (info.kind === 'auth') return `Microsoft 로그인이 풀렸습니다 — ${safeUrl(info.authUrl) ? PRESS_LOGIN : PRESS_REFRESH}`;
    if (info.kind === 'notool') return `서버에 필요한 도구가 없습니다${info.missing.length ? `: ${info.missing.join(', ')}` : ` — ${info.message}`}`;
    return info.message;
  }

  function connFromError(info) {
    if (info.kind === 'offline') setConn('offline', `MCP 서버가 꺼져 있습니다(:${port()})`, { title: info.message });
    else if (info.kind === 'auth') setConn('auth', 'Microsoft 로그인 필요', { authUrl: info.authUrl, title: info.message });
    else if (info.kind === 'notool') setConn('notool', `도구 없음: ${info.missing.join(', ') || info.message}`, { title: info.message });
    else if (info.kind === 'badurl') setConn('error', info.message);
    else return false;
    return true;
  }

  /** 실패를 알림 줄과 활동 기록에 — 로그인 주소(authUrl)는 기록에 남기지 않는다. */
  function fail(what, e) {
    const info = errInfo(e);
    connFromError(info);
    const text = `${what} 실패: ${msgOf(info)}`;
    setMsg(text, 'error');
    log('mail', false, text, { kind: info.kind || 'error' });
    return info;
  }

  /* ---------------------------------------------------------- 머리 */

  function setConn(state, text, { authUrl = '', title = '' } = {}) {
    st.conn = { state, text, authUrl: state === 'auth' ? authUrl : '' };
    el.state.dataset.state = state;
    el.state.textContent = state === 'ok' ? 'Outlook 연결됨' : text;
    el.state.title = [text, title].filter(Boolean).join(' · ');
    el.auth.classList.toggle('hidden', !(state === 'auth' && safeUrl(authUrl)));
    // 설정 화면의 연결 갈래에도 같은 칩과 로그인 열기(있을 때만).
    if (el.connState) {
      el.connState.dataset.state = state;
      el.connState.textContent = el.state.textContent;
      el.connState.title = el.state.title;
    }
    el.connAuth?.classList.toggle('hidden', !(state === 'auth' && safeUrl(authUrl)));
    // 서버 확인은 로그인 없이도 돼서 열기를 없앤다(연결 확인 · 탭을 다시 열기) — 앞서 적은 알림이 없어진 열기를 누르라고 하지 않게 그 말만 바꾼다.
    if (el.auth.classList.contains('hidden')) {
      for (const line of [el.msg, el.regMsg]) if (line.textContent.includes(PRESS_LOGIN)) line.textContent = line.textContent.replace(PRESS_LOGIN, PRESS_REFRESH);
    }
  }

  function paintSummary() {
    const list = items();
    const units = unitsOf(list);
    const done = units.filter((u) => u.every(isComplete)).length;
    const open = units.filter((u) => u.some(isOpen)).length;
    const closed = units.filter((u) => u.every((x) => x.closed) && !u.every(isComplete)).length;
    // 사람이 볼 받을 곳(확인 필요 — 목록 카드·위원 줄과 같은 셈, keyViews)과 받을 곳에 없는 사람의 정하지 못한 회신(연결 필요) — 닫지 않은 메일 것만.
    const review = list.reduce((n, x) => n + reviewCountOf(x), 0);
    const unplaced = list.reduce((n, x) => n + unplacedOf(x), 0);
    const held = list.reduce((n, x) => n + heldOf(x), 0);
    el.summary.innerHTML = `<span class="mt-summary-open">진행 중 <strong>${open}</strong></span> · <span class="mt-summary-done">완료 <strong>${done}</strong></span>${closed ? ` · <span>닫음 <strong>${closed}</strong></span>` : ''}`
      + (review ? ` · <span class="mt-summary-pending" title="${REVIEW_COUNT_TIP}">확인 필요 <strong>${review}</strong></span>` : '')
      + (unplaced ? ` · <span class="mt-summary-pending" title="${LINK_COUNT_TIP}">연결 필요 <strong>${unplaced}</strong></span>` : '')
      + (held ? ` · <span class="mt-summary-held" title="${HELD_TIP}">보안 인증 필요 <strong>${held}</strong></span>` : '');
    paintStamp();
  }

  function paintStamp() {
    const ls = st.book?.lastSync || {};
    const at = Number(ls.at) || 0;
    if (!at) {
      el.stamp.textContent = '아직 갱신하지 않았습니다';
      el.stamp.title = '';
      return;
    }
    const ago = agoText(now() - at);
    el.stamp.textContent = ls.ok === false ? `갱신 실패 ${ago}` : `마지막 갱신 ${ago}`;
    el.stamp.title = ls.ok === false ? String(ls.error || '') : `받은 메일 ${num(ls.fetched)}건 · 새로 이어진 회신 ${num(ls.linked)}건`;
  }

  function setRefreshing(on) {
    el.refresh.disabled = on;
    el.refresh.classList.toggle('spin', on);
    el.refresh.innerHTML = `${icon('refresh')}<span>${on ? '찾는 중…' : '새로고침'}</span>`;
    if (on) host.setAttribute('aria-busy', 'true');
    else host.removeAttribute('aria-busy');
  }

  /* ---------------------------------------------------------- 연결 확인 · 새로고침 */

  /**
   * 서버 확인(tools/list) — 머리 칩을 바꾸고, 쓸 수 있으면 true. 겹쳐 부르면 도는 것을 같이 기다린다.
   * sync.probe 는 던지지 않고 { ok:false, error:{kind,message,authUrl?}, kind } 로 말한다(던져도 같이 다룬다).
   * 기록은 실패의 까닭이 바뀔 때만 남긴다 — 서버가 꺼진 채 탭을 열 때마다 같은 줄이 쌓이지 않게.
   */
  function runProbe() {
    if (st.probeRun) return st.probeRun;
    setConn('checking', '확인 중…');
    const failed = (info) => {
      if (!connFromError(info)) setConn('error', `연결 오류: ${clip(info.message, 60)}`, { title: info.message });
      const text = `메일 서버 확인 실패: ${msgOf(info)}`;
      if (st.probeFail !== text) log('mail', false, text, { kind: info.kind || 'error' });
      st.probeFail = text;
      return false;
    };
    st.probeRun = (async () => {
      try {
        const p = await sync.probe();
        st.probe = p || null;
        const missing = Array.isArray(p?.missing) ? p.missing.map(String) : [];
        if (!p || p.ok === false) {
          // 도구가 모자라면 notool, 그 밖의 까닭(kind·error 를 실어 온 실패)은 던진 오류와 같이 다룬다.
          if (!missing.length) return failed(errInfo(p?.error && typeof p.error === 'object' ? { ...p.error, message: String(p.error.message || p.error) } : { kind: p?.kind, message: p?.error || p?.message || '서버가 답하지 않았습니다', authUrl: p?.authUrl }));
          return failed({ kind: 'notool', message: `없는 도구: ${missing.join(', ')}`, authUrl: '', missing });
        }
        const n = Array.isArray(p.tools) ? p.tools.length : 0;
        const tip = [serverName(p) && `서버 ${serverName(p)}`, missing.length && `없는 도구: ${missing.join(', ')}`].filter(Boolean).join(' · ');
        setConn('ok', `연결됨 · 도구 ${n}개`, { title: tip });
        st.probeFail = '';
        return true;
      } catch (e) {
        return failed(errInfo(e));
      } finally {
        st.probeRun = null;
      }
    })();
    return st.probeRun;
  }

  /** 탭을 열 때 — 서버가 살아 있고 마지막 갱신이 autoRefreshMin(기본 10분)보다 오래됐으면 회신과 새 인증 요청을 찾는다. */
  async function probeThenAuto() {
    const ok = await runProbe();
    if (!ok || !monitoring()) return;
    // 도구 목록은 로그인 없이도 온다 — 지난 갱신이 로그인 때문에 실패했으면(장부의 lastSync.kind) 칩을 "로그인 필요" 로 되살린다.
    absorb(null);
    const ls = st.book?.lastSync || {};
    if (ls.ok === false && ls.kind === 'auth') connFromError(errInfo({ kind: 'auth', message: ls.error || '' }));
    const min = Number(settingsOf().autoRefreshMin) || 0;
    if (min <= 0) return;
    const at = Number(st.book?.lastSync?.at) || 0;
    if (!st.book?.pendingConsults?.length) {
      if (at && now() - at < min * 60_000) return;
      if (!autoWork()) return;
    }
    await refresh({ force: false, why: '열 때' });
  }

  /** 저절로 찾을 까닭이 있는가 — 등록을 기다리는 자문(pendingConsults), 보낸메일 자동 인증의 조회 기간, 열린 항목·닫지 않은 자문. 열 때와 열어 둔 동안이 같이 쓴다. */
  function autoWork() {
    if (st.book?.pendingConsults?.length) return true;
    const checkNotices = settingsOf().autoAcceptSent && st.book?.autoAcceptAfter < now();
    return !!checkNotices || items().some(it => isOpen(it) || (it.consult && !it.closed));
  }

  /**
   * 열어 둔 동안 — 틱(tickMs)마다 마지막 갱신에서 autoRefreshMin 이 지났으면 회신을 찾는다(2026-12-21 사용자 지정: "이게 시간이 왜 오래걸리고 … 수신하면 클로드로 바로
   * 분석할 수 있도록 해줘" — 탭을 열 때만 찾아 14:39 에 온 위원 회신을 15:45 에야 잡았다). 찾은 회신 첨부는 갱신 끝의 paint() 가 판정(judge)·서류 검사(consult)로 잇는다.
   * 이번 차례는 건너뛰고 다음 틱에 다시 본다: 0(끔)·갱신이나 서버 확인 중·Claude CLI 차례(cliLock — 판정·서류 검사·받을 것 확인)를 누가 쥐었을 때·
   * 등록 대화·고치기 칸·병합 중(사람이 하던 것을 다시 그려 흔들지 않게). 서버가 연결됨·로그인 필요가 아니면 먼저 확인하고(살아나면 갱신), 확인이 실패하면
   * 다음 확인도 autoRefreshMin 뒤에(꺼진 서버에 틱마다 묻지 않게 — st.autoAt). 확인을 기다린 사이 서류 검사가 Claude 차례를 쥐었거나 설정을 껐거나
   * 사람이 새로고침·등록을 시작했을 수 있으니 갱신 직전에 같은 조건을 다시 본다(2026-12-21 검토 — astra).
   */
  async function autoTick() {
    if (!autoReady(st.autoAt)) return;
    if (!['ok', 'auth'].includes(st.conn.state)) {
      if (!(await runProbe())) {
        st.autoAt = now();
        return;
      }
      if (!autoReady()) return;
    }
    await refresh({ force: false, why: '저절로', quiet: true });
  }

  /**
   * 지금 저절로 찾아도 되는가 — 보이고, 갱신·서버 확인·Claude CLI 차례·등록 대화·고치기·병합 중이 아니고, 켜져 있고(autoRefreshMin > 0), 마지막 갱신(과 since —
   * 실패한 서버 확인의 때)에서 그만큼 지났고, 찾을 까닭(autoWork)이 있다. autoTick 이 서버 확인 앞뒤로 부른다.
   */
  function autoReady(since = 0) {
    if (!monitoring() || st.refreshRun || st.handoffRun || st.probeRun || cliLock.active || st.reg.open || st.edit || st.merging) return false;
    const min = Number(settingsOf().autoRefreshMin) || 0;
    if (min <= 0) return false;
    const last = Math.max(Number(st.book?.lastSync?.at) || 0, since || 0);
    if (last && now() - last < min * 60_000) return false;
    return autoWork();
  }

  /** 틱 — "마지막 갱신 n분 전" 을 고치고 저절로 갱신할 때인지 본다. 도는 저절로 갱신은 st.auto 에 남긴다(검사가 기다린다). */
  function tick() {
    if (!monitoring()) { clearInterval(st.tick); st.tick = null; return; }
    paintStamp();
    if (st.auto) return;
    st.auto = autoTick().catch((e) => { fail('저절로 갱신', e); }).finally(() => {
      st.auto = null;
      if (!st.handoffRun) checkHandoffs();
    });
  }

  /**
   * 받은 메일에서 회신을 찾는다(sync.refresh). 겹쳐 누르면 도는 것을 같이 기다린다. lead 는 알림 줄 맨 앞에 남길 말(등록 뒤 — "등록했습니다: 제목") — 갱신 결과가
   * 그 말을 덮지 않게 그 뒤에 잇는다. quiet 는 열어 둔 동안의 저절로 갱신(autoTick) — 활동 로그에는 새로 이어진 것이 있을 때만, 실패는 까닭이 바뀔 때만 남긴다
   * (열어 두면 autoRefreshMin 마다 같은 줄이 쌓이지 않게). 알림 줄은 언제나 고친다.
   */
  function refresh({ force = false, why = '', lead = '', quiet = false } = {}) {
    if (st.refreshRun) return st.refreshRun;
    const led = (text) => (lead ? `${lead} · ${text}` : text);
    st.refreshRun = (async () => {
      setRefreshing(true);
      setMsg(led('받은 메일에서 회신을 찾는 중…'));
      try {
        const r = await sync.refresh({ force });
        absorb(null);
        st.cache = null;
        if (r && r.ok === false) {
          const raw = r.error && typeof r.error === 'object' ? r.error : { kind: r.kind, message: r.error, authUrl: r.authUrl };
          const info = errInfo(raw);
          connFromError(info);
          const text = `새로고침 실패: ${msgOf(info)}`;
          setMsg(led(text), 'error');
          const again = quiet && st.autoFail === text;
          st.autoFail = text;
          if (!again) log('mail', false, text, { kind: info.kind || 'error' });
        } else if (r?.idle) {
          // 열린 항목이 없으면 sync 는 조회하지 않는다(계획 4절 6).
          setMsg(led('기다리는 메일이 없어 찾지 않았습니다.'));
          // 조회하지 않았으니 서버가 살아났는지도 모른다 — 칩이 꺼짐·오류로 남아 있으면 다시 확인한다(연결 확인 단추가 설정 화면으로 간 뒤에도 메일 탭에서 되살리는 길).
          if (!['ok', 'checking'].includes(st.conn.state)) await runProbe();
        } else {
          // 새로 찾은 '내가 뒤에 보낸 회신'(2026-12-18)과 회신 본문의 링크에서 받은 파일 수(links.js)는 있을 때만 덧붙인다 — 받지 못한 링크는 주의(warnings)에 수만, 줄마다의 까닭은 서류 줄·받은 회신 카드에.
          const auto = num(r?.autoRequested);
          if (auto) refreshAfterAccept();
          const text = `받은 메일 ${num(r?.fetched)}건 · 새로 이어진 회신 ${num(r?.linked)}건${num(r?.sent) ? ` · 내 회신 ${num(r.sent)}통` : ''}${num(r?.links?.saved) ? ` · 링크에서 받은 파일 ${num(r.links.saved)}개` : ''}`
            + (auto ? ` · 자동 인증 요청 ${auto}건 (결과는 새 탭에서 확인)` : '');
          // warnings — 큰 첨부를 서버가 주지 않았다 따위(갱신은 됐다).
          const warnings = arr(r?.warnings).map(errText);
          setMsg(led(`${why && !lead ? `${text}(${why})` : text}${warnings.length ? ` — 주의: ${warnings.join(' · ')}` : ''}`));
          st.autoFail = '';
          const news = num(r?.linked) || num(r?.sent) || num(r?.links?.saved) || auto || warnings.length;
          if (!quiet || news) log('mail', true, `메일 회신 갱신: ${text}`, { fetched: num(r?.fetched), linked: num(r?.linked), force, ...(warnings.length ? { warnings } : {}) });
          // 갱신이 됐으면 서버는 살아 있다 — 꺼짐·로그인 필요로 남아 있던 칩을 되돌린다.
          if (['offline', 'auth', 'error', 'idle'].includes(st.conn.state)) {
            const n = Array.isArray(st.probe?.tools) ? st.probe.tools.length : 0;
            setConn('ok', n ? `연결됨 · 도구 ${n}개` : '연결됨');
          }
        }
        return r;
      } catch (e) {
        fail('새로고침', e);
        return null;
      } finally {
        st.refreshRun = null;
        setRefreshing(false);
        paint();
      }
    })();
    return st.refreshRun;
  }

  /* ---------------------------------------------------------- 목록 */

  const monitoring = () => st.shown || handoffAgent?.active();

  // 검사 결과·사람의 수정·동기화가 저장될 때마다 본다. 판정 중 다시 바뀌면 마지막 상태를 한 번 더 본다.
  function checkHandoffs() {
    if (!handoffAgent?.active() || st.refreshRun || fileOps.size || st.edit || st.reg.open || cliLock.active) return;
    if (st.handoffRun) { st.checkAgain = true; return; }
    st.handoffRun = (async () => {
      do {
        st.checkAgain = false;
        await handoffAgent.check();
      } while (st.checkAgain && handoffAgent.active());
      absorb(null);
      handoffView?.updateJob();
      if (st.shown) {
        if (st.view === 'detail' && itemOf(st.itemId)) paintDetail(itemOf(st.itemId));
        else paintList();
        paintFileButtons();
      }
    })().catch(e => fail('자동 송부', e)).finally(() => { st.handoffRun = null; });
  }

  function paint() {
    paintSummary();
    if (st.view === 'detail' && !itemOf(st.itemId)) {
      st.view = 'list';
      st.itemId = null;
    }
    // 미리보기는 연 메일이 남아 있는 동안만 — 상세에서 다른 메일로 갔거나 그 메일을 지웠으면 닫는다. 목록 위원 줄의 눈 아이콘으로 연 것(2026-12-19)은 목록에서 다시 그려도 둔다
    // (덮개 머리의 확인이 장부를 고쳐 다시 그린다). 상세에서 목록으로 돌아가는 단추는 덮개 밑이라 닫은 뒤에만 누를 수 있다.
    if (preview.isOpen() && (!itemOf(preview.owner()) || (st.view === 'detail' && preview.owner() !== st.itemId))) preview.close({ refocus: false });
    const detail = st.view === 'detail';
    el.listBox.classList.toggle('hidden', detail);
    el.detail.classList.toggle('hidden', !detail);
    if (detail) paintDetail(itemOf(st.itemId));
    else paintList();
    // 고치기 칸을 열어 둔 채 받을 것을 고칠 수 있다(onEditClick) — 적던 칸은 두고 받을 것 수만 맞춘다.
    const count = itemOf(st.edit?.ids[0]) && el.edit.querySelector('.mt-edit-asks span');
    if (count) count.textContent = asksCount(itemOf(st.edit.ids[0]));
    paintFileButtons();
    lookupExperts();
    // 새 회신은 먼저 수락·거부를 정한다(judge.js — 같은 Claude CLI 차례에서 서류 확인보다 앞선다).
    judge.auto();
    // 회신 첨부가 들어온 위원은 바로 서류를 검사한다(2026-12-16 사용자 지정: "검사는 수신하면 바로 진행하도록 해줘") — 검사할 것이 없으면 아무것도 하지 않는다.
    // 받을 것을 정한 일반 메일도 회신이 오면 바로 확인한다(같은 Claude CLI 차례).
    consult.auto();
    asks.auto();
    checkHandoffs();
    // 받은 첨부는 PDF 로 바꿔 둔다(위 pdfs — Claude CLI 차례와 상관없이, 다리의 LibreOffice 로).
    // 금고에서 바로 읽는다 — 화면의 캐시(cacheFor, 한 항목만)를 바꾸면 열어 둔 본문이 '읽는 중…' 에 멈춘다(2026-12-20 검토).
    pdfs.auto(items(), (id) => sync.files(id), { done: (n) => log('mail', true, `받은 첨부 PDF 저장: ${n}개`, { files: n }) });
  }

  function paintList() {
    // 진행 중인 것이 위로, 그 안에서는 늦게 보낸 것부터. 같은 자문의 라운드는 그 뒤에 붙여 세운다(seriesTogether).
    const list = [...items()].sort((a, b) => (isOpen(b) - isOpen(a)) || String(b.sentAt || '').localeCompare(String(a.sentAt || '')));
    const pending = arr(st.book?.pendingConsults);
    el.empty.classList.toggle('hidden', list.length > 0 || pending.length > 0);
    el.pending.parentElement.classList.toggle('hidden', !pending.length);
    // 등록 대기도 위원별로 따로 보낸 메일은 한 줄로 — 등록 취소는 그 묶음의 대기를 모두 취소한다(data-cancel 에 차례들).
    const rows = [];
    const at = new Map();
    pending.forEach((r, i) => {
      if (r.batch && at.has(r.batch)) { at.get(r.batch).push(i); return; }
      const row = [i];
      if (r.batch) at.set(r.batch, row);
      rows.push(row);
    });
    el.pending.innerHTML = rows.map((row) => {
      const r = pending[row[0]];
      const to = row.flatMap((i) => pending[i].to);
      return `<div class="mt-check-meta"><span>${esc(r.subject)}<small>${esc(fmtTime(r.sentAt))} · ${row.length > 1 ? `위원별 ${row.length}통 · ` : ''}${esc(to.join(', '))}</small></span>`
        + `<button type="button" class="small ghost" data-cancel="${row.join(',')}">등록 취소</button></div>`;
    }).join('');
    el.list.innerHTML = seriesTogether(unitsOf(list)).map((u) => (u.length > 1 ? batchCard(u) : itemCard(u[0]))).join('');
  }

  /**
   * 위원별로 따로 보낸 자문 메일 묶음의 카드 — 제목·보낸 날은 묶음의 것, 회신·자문 서류·확인 필요는 메일마다의 합. 위원 줄(personRow — 이름 | 상태 | 서류 n/m)을
   * 누르면 그 위원의 메일 상세가 열린다(이름이 단추, 인증 글자는 알림 메일을 여는 따로 단추). 배지는 회신한 위원 수(위원 n/m 회신), 둘째 줄의 회신 n통은 받은 회신 메일 수(2026-12-17 사용자 지정: "회신 4/8 이라고 되어 있고" —
   * 무엇의 수인지 붙인다). 지우기는 묶음의 등록을 모두 지운다(두 번 눌러 확인 — removeBatch).
   */
  function batchCard(unit) {
    const first = unit.find(it => !Object.hasOwn(it.consult, 'sourceBatch')) || unit[0];
    const sum = unit.reduce((n, it) => {
      const s = statusOf(it);
      const d = consultCounts(it);
      return {
        responded: n.responded + s.responded, expected: n.expected + s.expected, received: n.received + d.received, total: n.total + d.total,
        stale: n.stale || d.stale, replies: n.replies + repliesOf(it).length, review: n.review + reviewCountOf(it), unplaced: n.unplaced + unplacedOf(it), held: n.held + heldOf(it),
      };
    }, { responded: 0, expected: 0, received: 0, total: 0, stale: false, replies: 0, review: 0, unplaced: 0, held: 0 });
    const more = new Set(unit.flatMap((it) => (it.followups || []).map((f) => f.id))).size;
    const fresh = unit.some((it) => st.fresh.has(it.id));
    const done = unit.every(isComplete);
    const finished = unit.every(isFinished);
    const closed = !finished && unit.every((it) => it.closed);
    const last = unit.reduce((a, it) => (String(it.sentAt || '') > String(a.sentAt || '') ? it : a), first);
    const atts = (first.attachments || []).filter((a) => !a.isInline).length;
    const badge = done ? '<span class="mt-badge done">완료</span>' : `<span class="mt-badge">${ratioText(true, sum.responded, sum.expected)}</span>`;
    // 연결 필요는 위원 줄에 서지 않는다 — 어느 위원의 메일을 열어야 하는지 이름으로 알린다.
    const stray = unit.filter((it) => unplacedOf(it)).map((it) => nameOf(it, it.expect?.[0] || {})).filter(Boolean);
    const shown = [];
    const people = unit.flatMap((it) => {
      const views = keyViews(it);
      shown.push(...views.values());
      const ppl = new Map(consultPeople(it).map((p) => [p.address, p]));
      return (it.expect || []).map((e) => personRow(e, views.get(e.key), it.id, lookButton(it, e, ppl)));
    }).join('');
    const subject = first.subject || '(제목 없음)';
    return `<li class="mt-row${fresh ? ' mt-new' : ''}"><div class="mt-item mt-batch${done ? ' done' : ''}${closed ? ' closed' : ''}" title="${esc(first.subject || '')}">`
      + `<span class="mt-item-top">${roundBadge(unit)}<span class="mt-subj">${esc(subject)}</span>${badge}</span>`
      + `<span class="mt-item-meta">${fresh ? `<span class="mt-chip new">${esc(st.freshText)}</span> ` : ''}${closed ? '닫음 · ' : ''}위원별 ${unit.length}통 · ${esc(fmtDay(last.sentAt))} 보냄 · 첨부 ${atts} · 회신 ${sum.replies}통${more ? ` · 더한 메일 ${more}통` : ''}${reviewText(sum.review, sum.unplaced, stray)}${heldText(sum.held)}</span>`
      + `<span class="mt-item-meta mt-consult-count">${consultText(sum)}${handoffText(unit)}</span>`
      + docMarkup(unit)
      + foldMarkup(`batch:${first.consult.batch}`, shown, 'mt-people', people)
      + '</div>'
      + '<span class="mt-item-tools">'
      + unitTools(unit, `data-batch="${esc(first.consult.batch)}"`)
      + (finished || typeof sync.complete !== 'function' ? '' : `<button type="button" class="small ghost mt-item-done" data-batch="${esc(first.consult.batch)}" title="${COMPLETE_TIP}">완료</button>`)
      + `<button type="button" class="small ghost mt-item-remove" data-batch="${esc(first.consult.batch)}" aria-label="등록 지우기: ${esc(subject)} — 위원별 ${unit.length}통" title="위원별 ${unit.length}통의 등록과 받아 둔 본문·첨부를 지웁니다(메일함은 그대로)">지우기</button></span>`
      + '</li>';
  }

  /** 자문의 공문 줄(2026-12-24 사용자 지정: "여기 표지에서도 공문 링크가 있었으면 좋겠어. 공문 섰는지도 잘 모르겠네") — 결재 상태와 링크. 기록이 없으면 후보와 연결 단추. */
  function docMarkup(unit) {
    if (!consultDocs || !unit.every((it) => it.consult)) return '';
    const got = consultDocs.of(unit);
    if (!got) return '';
    const link = (d) => {
      const name = d.title || d.no || d.id || '번호 없음';
      const tip = [d.label, d.title, d.no || d.id, d.date].filter(Boolean).join(' · ');
      return d.url ? `<button type="button" class="mt-doc-open" data-act="web" data-url="${esc(d.url)}" title="${esc(tip)} — 새 탭에서 엽니다">${esc(name)}</button>` : `<span class="mt-doc-open" title="${esc(tip)}">${esc(name)}</span>`;
    };
    const state = (d) => (d.state ? `<span class="mt-doc-state">${esc(d.state)}</span>` : '');
    if (got.docs.length) return got.docs.map((d) => `<span class="mt-item-meta mt-doc"><b>${esc(d.label)}</b>${state(d)}${link(d)}</span>`).join('');
    if (got.state === 'loading') return '<span class="mt-item-meta mt-doc">공문 확인 중…</span>';
    if (got.state === 'error') return `<span class="mt-item-meta mt-doc" title="${esc(got.error)}">공문을 확인하지 못했습니다 — e-Class 로그인 확인 후 새로고침</span>`;
    if (!got.candidates.length) return '<span class="mt-item-meta mt-doc none" title="내 기안함에서 이 자문의 품의를 찾지 못했습니다">공문 없음</span>';
    return '<span class="mt-item-meta mt-doc none">연결된 공문 없음 — 이 공문이면 연결을 누르세요</span>'
      + got.candidates.map((d) => `<span class="mt-item-meta mt-doc">${state(d)}${link(d)}`
        + `<button type="button" class="small ghost" data-doc-link="${esc(d.id)}" data-ids="${esc(unit.map((it) => it.id).join(' '))}">연결</button></span>`).join('');
  }

  /** 기안함을 읽어 공문 줄을 채운다. 목록을 막지 않는다. */
  async function readDocs(force = false) {
    const units = consultDocs ? unitsOf(items().filter((it) => it.consult)) : [];
    if (!units.length) return;
    await consultDocs.read(units, { force });
    if (st.shown) paintList();
  }

  function linkDoc(btn) {
    const ids = btn.dataset.ids.split(' ');
    const unit = items().filter((it) => ids.includes(it.id));
    return act(btn, '공문 연결', async () => { await consultDocs.link(unit, btn.dataset.docLink); paintList(); }, '공문을 자문 카드에 연결했습니다.');
  }

  function itemCard(it) {
    const s = statusOf(it);
    // 자문은 자문 서류 n/m, 받을 것을 정한 일반 메일은 받을 것 n/m(asks.js). 아직 없으면 Claude 가 만드는 중·못 만듦·받을 것 없음(askview.js cardNote, 2026-12-18).
    const note = it.consult || hasAsks(it) ? '' : asks.cardNote(it);
    const docs = it.consult ? consultSummary(it) : hasAsks(it) ? askSummary(it) : note ? { text: esc(note) } : null;
    const done = isComplete(it);
    const badge = done ? '<span class="mt-badge done">완료</span>' : `<span class="mt-badge">${ratioText(!!it.consult, s.responded, s.expected)}</span>`;
    // 자문은 위원 줄(이름 | 상태 | 서류 n/m — 카드가 상세를 여니 줄은 글자), 일반 메일은 받을 곳 칩(이름 · 상태). 인증 글자는 줄·칩 안에서 알림 메일을 여는 단추.
    const views = keyViews(it);
    const ppl = it.consult ? new Map(consultPeople(it).map((p) => [p.address, p])) : null;
    const keys = (it.expect || []).map((e) => (it.consult ? personRow(e, views.get(e.key), '', lookButton(it, e, ppl)) : keyChip(e, views.get(e.key)))).join('');
    const atts = (it.attachments || []).filter((a) => !a.isInline).length;
    const replies = repliesOf(it).length;
    // 확인 필요 n 은 받을 곳 줄(칩)과 같은 셈 — keyViews 에서 확인 필요인 받을 곳 수(2026-12-18).
    const review = it.closed ? 0 : [...views.values()].filter((v) => v.state === 'review').length;
    // 메일 더하기·고치기·지우기 단추는 카드의 형제 — 줄 아래 띠에 두고, 지우기는 두 번 눌러 확인한다(removeItem).
    // 방금 등록한 메일은 '새로 등록' 칩과 테두리로 잠깐 강조한다(2026-12-17 사용자 지정: "메일을 등록 했는데 무슨 반응이 없네"). 메일을 더한 항목도 같은 강조('메일 더함').
    // 카드는 단추가 아니다(2026-12-18 — 안의 인증 글자가 따로 단추라 단추 안에 단추를 둘 수 없다): 제목이 상세를 여는 단추(Tab·Enter)이고, 카드의 다른 곳을 눌러도
    // 상세가 열린다(목록의 클릭 위임 — .mt-item[data-id]). 묶음 카드(batchCard)와 같은 꼴.
    const fresh = st.fresh.has(it.id);
    const more = (it.followups || []).length;
    return `<li class="mt-row${fresh ? ' mt-new' : ''}"><div class="mt-item${done ? ' done' : ''}${it.closed ? ' closed' : ''}" data-id="${esc(it.id)}" title="${esc(it.subject || '')}">`
      + `<span class="mt-item-top">${roundBadge([it])}<button type="button" class="mt-item-open" data-open="${esc(it.id)}"><span class="mt-subj">${esc(it.subject || '(제목 없음)')}</span></button>${badge}</span>`
      + `<span class="mt-item-meta">${fresh ? `<span class="mt-chip new">${esc(st.freshText)}</span> ` : ''}${it.closed && !isFinished(it) ? '닫음 · ' : ''}${esc(fmtDay(it.sentAt))} 보냄 · 첨부 ${atts} · 회신 ${replies}통${more ? ` · 더한 메일 ${more}통` : ''}${reviewText(review, unplacedOf(it))}${heldText(heldOf(it))}</span>`
      + (docs ? `<span class="mt-item-meta mt-consult-count">${docs.text}${it.consult ? handoffText([it]) : ''}</span>` : '')
      + docMarkup([it])
      + foldMarkup(`id:${it.id}`, [...views.values()], it.consult ? 'mt-people' : 'mt-keys', keys)
      + '</div>'
      + '<span class="mt-item-tools">'
      + unitTools([it], `data-id="${esc(it.id)}"`)
      + `<button type="button" class="small ghost mt-item-remove" data-id="${esc(it.id)}" aria-label="등록 지우기: ${esc(it.subject || '(제목 없음)')}" title="이 메일의 등록과 받아 둔 본문·첨부를 지웁니다(메일함은 그대로)">지우기</button>`
      + '</span></li>';
  }

  /**
   * 목록 카드의 접힘(2026-12-23 사용자 지정: "4줄 정도만 보여주고 상태별로 숫자만 놔두면 될듯, 아래로 내리기 하면 지금 처럼 보이게") — 접힌 채로는 상태마다 몇 곳인지만
   * 보이고(글자는 위원 줄·칩과 같은 word 라 수가 어긋나지 않는다), 누르면 받을 곳 줄(rows)이 모두 보인다. 동작 단추(메일 더하기 …)는 접힘 밖에 늘 보인다.
   */
  function foldMarkup(key, views, cls, rows) {
    if (!rows) return '';
    const open = st.unfolded.has(key);
    const counts = new Map();
    for (const v of views) {
      const c = counts.get(v.word) || { word: v.word, cls: `${v.state}${v.bounced ? ' bounced' : ''}`, n: 0 };
      c.n++;
      counts.set(v.word, c);
    }
    const rank = (c) => { const i = COUNT_ORDER.indexOf(c.word); return i < 0 ? COUNT_ORDER.length : i; };
    const list = [...counts.values()].sort((a, b) => rank(a) - rank(b));
    const said = list.map((c) => `${c.word} ${c.n}`).join(' · ');
    return `<button type="button" class="mt-fold" data-fold="${esc(key)}" aria-expanded="${open}" aria-label="${esc(`${said} — 받을 곳 모두 보기`)}" title="${open ? FOLD_CLOSE : FOLD_OPEN}">`
      + `<span class="mt-counts">${list.map((c) => `<span class="mt-count ${c.cls}">${esc(c.word)} <b>${c.n}</b></span>`).join('')}</span>${icon('fold')}</button>`
      + `<span class="${cls}"${open ? '' : ' hidden'}>${rows}</span>`;
  }

  /** 접힘을 그 자리에서 여닫는다 — 목록을 다시 그리지 않아 초점과 두 번 누르기 확인이 남는다. */
  function toggleCard(btn) {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    if (open) st.unfolded.add(btn.dataset.fold);
    else st.unfolded.delete(btn.dataset.fold);
    btn.setAttribute('aria-expanded', String(open));
    btn.title = open ? FOLD_CLOSE : FOLD_OPEN;
    btn.nextElementSibling.hidden = !open;
  }

  /**
   * 목록 카드의 메일 더하기·고치기(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고") — 완료·지우기 옆에 보이게 둔다(접힌 곳 뒤에 숨기지 않는다).
   * 완료해 파일을 지운 것에는 두지 않는다. at 은 단추의 data-id 또는 data-batch(위원별 자문 묶음).
   */
  function unitTools(unit, at) {
    const finished = unit.every(isFinished);
    const clean = finished && unit.some(canClean);
    const files = (unit.some(canRestore)
      ? `<button type="button" class="small ghost mt-item-restore" ${at} title="${RESTORE_TIP}">다시 불러오기</button>` : '')
      + (clean
        ? `<button type="button" class="small ghost mt-item-clean" ${at} title="${CLEAN_TIP}">파일 정리</button>` : '');
    // 본문만 복구했으면 보낼 첨부가 없다. 실제 송부 대상은 송부 창에서 확인 기록과 파일 바이트까지 확인한다.
    const recoveredFiles = (it) => consultPeople(it).some((p) => p.attachments.some((a) => !a.gone && a.stored));
    if (finished && (!clean || !handoffView || !unit.some(recoveredFiles))) return files;
    const subject = esc(unit[0].subject || '(제목 없음)');
    const batch = unit.length > 1;
    return files + (!finished && typeof sync.addMail === 'function'
      ? `<button type="button" class="small ghost mt-item-add" ${at} aria-label="메일 더하기: ${subject}" title="${batch ? '같은 자문으로 뒤에 보낸 메일(정정·독촉·추가 안내)을 받는 사람에 든 위원의 메일에 더합니다' : '같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)을 이 항목에 더합니다'} — 그 메일에 온 회신도 셉니다">메일 더하기</button>` : '')
      + (!finished && typeof sync.editExpect === 'function'
        ? `<button type="button" class="small ghost mt-item-edit" ${at} aria-label="고치기: ${subject}" title="받을 곳의 이름·주소${unit.some((it) => it.consult) ? '를 고칩니다(받을 서류는 자문에서 고칩니다)' : '와 받을 것을 고칩니다'}">고치기</button>` : '')
      // 누르면 받는 사람과 보낼 위원, ZIP, 발송 문구를 먼저 보여 준다.
      + (handoffView && unit.some((it) => it.consult)
        ? `<button type="button" class="small ghost mt-item-handoff" ${at} aria-label="송부: ${subject}" title="확인한 서류를 위원별로 PDF 한 개씩 합쳐 ZIP 하나로 행정지원에게 보냅니다. 보내기 전에 내용을 확인할 수 있습니다.">송부</button>` : '');
  }

  /** 받을 곳 키 → 아직 풀리지 않은 메일 보안 알림 · 보이는 상태(status.js — 자문·메일 내역 공유와 같은 판정). */
  const heldByKey = (it) => heldNotices(it, items());
  /** 회신 뒤 단계(검사 중·검사 전·확인 필요·부족·완료) — 자문은 자문 서류, 받을 것을 정한 일반 메일은 받을 것으로(asks.js). 없으면 null(회신 상태 그대로). */
  const docStatesOf = (it) => (it.consult ? consult.states(it) : hasAsks(it) ? asks.states(it) : null);
  const shownStates = (it, held = heldByKey(it)) => statesOf(it, held, docStatesOf(it));

  /**
   * 받을 곳마다 보이는 것 — 목록(칩·위원 줄)과 상세(받을 곳 표)가 이것 하나로 그려 같은 말·같은 수를 한다(2026-12-17 사용자 지정: "전체 수신현황을 볼 수 있으면 좋겠는대 …
   * 최정환은 인증 필요 인데 다른거 왔는지는 알 수가 없네"). state 는 보이는 상태(status.js — 판정은 그대로), word 는 그 글자(배달 실패 통지면 배달 실패),
   * under 는 인증·배달 실패 밑의 회신·서류 상태 — 인증은 회신이 없거나(기다림) 서류가 모자란(서류 부족) 곳에만 서므로 그것을 함께 보여 알림 한 통이 다른 회신을 가리지 않게 한다.
   * docs 는 자문 위원이 받은 서류 수/받을 서류 수(consult.js consultPeople — 상세의 자문 서류 n/m 과 같은 수), name 은 성명(소속) 또는 장부의 이름.
   */
  function keyViews(it, held = heldByKey(it)) {
    const docStates = docStatesOf(it);
    const shown = statesOf(it, held, docStates);
    const isConsult = !!it.consult;
    // 아직 정하지 않은 사람의 회신·후보(judge.js 가 정하지 못했거나 아직 정하는 중) — 그 받을 곳은 회신·서류 단계 대신 확인 필요(정하는 중이면 검사 중)로 선다.
    const open = undecidedOf(it);
    // 받을 곳마다 받은 수/받을 수 — 자문은 위원 주소로(consult.js), 일반 메일의 받을 것은 받을 곳 키로(asks.js).
    const byAddr = new Map(consultPeople(it).map((p) => [p.address, p]));
    const byKey = new Map(askPeople(it).map((p) => [p.key, p]));
    return new Map((it.expect || []).map((e) => {
      let state = shown.get(e.key) || stateOf(e);
      // 판정을 꽂지 않았으면(Claude CLI 없음) 지금처럼 센 회신은 그 단계 그대로 두고, 세지 않은 것(후보·수락해야 셈)만 확인 필요로 세운다.
      const asking = open.filter((r) => r.key === e.key && (judge.can() || !r.counted));
      const replyReview = asking.length > 0 && state !== 'held' && state !== 'excluded';
      if (replyReview) state = asking.some((r) => judge.judging(it, r)) ? 'checking' : 'review';
      const notice = state === 'held' ? held.get(e.key) || null : null;
      const under = state === 'held' ? docStates?.get(e.key) || stateOf(e) : '';
      const p = isConsult ? byAddr.get(lowerAddr(e.addresses?.[0])) : byKey.get(e.key);
      // 자문 위원의 완료 가운데 사람이 지금 서류를 보고 확인한 것은 '확인함', 그 서류를 행정지원에게 보냈으면 '발송됨'(새 회신으로 서류가 바뀌면 풀린다).
      // 보냈는데 기록만 못 남긴 위원도 '발송됨' — '확인함' 으로 두면 같은 서류를 한 번 더 보낸다.
      const unsaved = isConsult && !!p && !!handoffView?.unsaved(it.id, p);
      const mark = isConsult && state === 'done' && p ? (unsaved || (p.handoff && !p.handoffStale) ? HANDOFF_TEXT : p.confirm ? CONFIRM_TEXT : '') : '';
      const word = mark || stateWord(state, notice, isConsult);
      const underWord = under ? shownText(under, isConsult) : '';
      // 회신을 정하지 못해 선 확인 필요의 까닭(위원 줄·칩·상세 상태 칸의 title).
      const why = replyReview ? `정하지 않은 회신 ${asking.length}통 — ${judgeLine(asking[0])?.text || (state === 'checking' ? 'Claude 가 판정하는 중' : '수락하거나 거부해 주세요')}`
        : unsaved && mark ? UNSAVED_TIP
        : mark === CONFIRM_TEXT ? '사람이 이 위원의 서류를 직접 확인했습니다. 서류가 바뀌면 다시 확인해야 합니다.'
          : isConsult && state === 'done' && !mark ? `${e.manual ? '수동으로 완료 표시했습니다' : '서류가 모두 수신됐습니다'}. 행정지원에게 송부하려면 위원 서류를 열고 확인을 눌러 주세요.` : '';
      return [e.key, {
        state, notice, bounced: notice?.kind === 'ndr', word, under, underWord, text: under ? `${word} · ${underWord}` : word,
        docs: p ? { received: p.received, total: p.rows.length } : null, name: nameOf(it, e), why,
      }];
    }));
  }

  /** 확인 필요인 받을 곳 수 — 목록 카드 둘째 줄·묶음 카드·머리가 같은 셈(keyViews). 닫은 메일은 0. */
  const reviewCountOf = (it) => (it.closed ? 0 : [...keyViews(it).values()].filter((v) => v.state === 'review').length);

  /**
   * 인증·배달 실패가 여는 알림 메일 — 링크(webLink)가 없으면 null. 상세의 상태 칸과 목록의 위원 줄·칩이 같은 메일·같은 말을 쓴다(2026-12-17 상세, 2026-12-18 목록).
   * tip 은 누르면 무엇을 여는지(첫 줄), about 은 받은 시각 · 제목 — 안내.
   */
  function noticeOpen(v) {
    const url = safeUrl(v.notice?.webLink);
    // 붙잡힌 메일(배달 실패 통지가 아닌 것)의 알림 본문이 금고에 있으면 인증 허용+수신(2026-12-19) — url 은 본문에서 링크를 못 찾을 때 여는 알림 메일(없으면 '').
    if (v.notice && !v.bounced && v.notice.bodyStored) return { accept: v.notice.id, url, tip: ACCEPT_TIP, label: '메일 보안 인증 허용+수신' };
    if (!url) return null;
    const opens = v.bounced ? '배달 실패 통지' : '메일 보안 알림';
    return { url, tip: `누르면 Outlook에서 ${opens}${v.bounced ? '를' : '을'} 엽니다 — 거기서 [수신]을 누르${v.bounced ? '면 까닭을 볼 수 있습니다' : '세요'}`, label: `Outlook에서 ${opens} 열기` };
  }
  /** 상태 배지 단추의 data 속성 — 인증 허용+수신이면 accept(알림 id, 못 찾을 때 열 알림 메일), 아니면 Outlook 에서 여는 web. */
  const openAttrs = (open) => (open.accept ? `data-act="accept" data-reply="${esc(open.accept)}" data-url="${esc(open.url)}"` : `data-act="web" data-url="${esc(open.url)}"`);
  const noticeAbout = (v) => `${fmtTime(v.notice.receivedAt)} · ${v.notice.subject || '(제목 없음)'} — ${v.bounced ? `${BOUNCE_TIP}. ` : ''}${HELD_TIP}`;

  /**
   * 목록의 상태 글자(위원 줄·칩) — 인증·배달 실패에 알림 메일 링크가 있으면 그 글자(인증)만 Outlook 에서 알림 메일을 여는 단추이고, 뒤의 밑바탕 상태(· 기다림)는 글자다
   * (2026-12-18 사용자 지정: "인증이 필요한 경우 outlook 열기 기능을 넣어줘 뱃지에"). data-act="web" 이라 목록의 클릭 위임이 줄·카드를 열기 전에 받아 openUrl 로 연다.
   */
  function stateMarkup(v) {
    const open = noticeOpen(v);
    if (!open) return esc(v.text);
    return `<button type="button" class="mt-state-open" ${openAttrs(open)} title="${esc(`${open.tip}\n${noticeAbout(v)}`)}" aria-label="${esc(`${v.word} — ${open.label}`)}">${esc(v.word)}</button>`
      + (v.under ? esc(` · ${v.underWord}`) : '');
  }

  /** 받을 곳 칩(일반 메일) — 이름 · 상태 글자(받을 것을 정했으면 · 받은 수/받을 수). 색만으로 가르지 않는다. 이름이 길면 이름만 줄이고 상태는 늘 보인다. */
  function keyChip(e, v) {
    const docs = v.docs ? ` · ${v.docs.received}/${v.docs.total}` : '';
    const tip = [v.name, v.text, v.docs && `받을 것 ${v.docs.received}/${v.docs.total}`, v.why, (e.addresses || []).join(', ')].filter(Boolean).join(' · ');
    return `<span class="mt-key ${v.state}${v.bounced ? ' bounced' : ''}" title="${esc(tip)}"><span class="mt-key-name">${esc(v.name)}</span><span class="mt-key-state"> · ${stateMarkup(v)}${docs}</span></span>`;
  }

  /**
   * 자문 위원 한 줄 — 이름(소속) | 상태 | 서류 n/m, 열을 맞춘다(2026-12-17 — fable·astra 와 정함: 칩에 셋을 다 넣으면 사이드 패널 폭에서 한 줄에 하나씩 들쭉날쭉해진다).
   * open 에 메일 id 를 주면(묶음 카드) 줄을 누르면 그 위원의 메일 상세 — 줄은 단추가 아니고(안의 인증 글자가 따로 단추라) 이름이 그 단추(Tab·Enter)이며, 줄의 다른 곳을
   * 눌러도 목록의 클릭 위임이 [data-open] 으로 연다. 아니면(한 통짜리 카드 — 카드가 상세를 연다) 글자 줄.
   */
  function personRow(e, v, open = '', look = '') {
    const docs = v.docs ? `서류 ${v.docs.received}/${v.docs.total}` : '';
    const tip = [v.name, v.text, docs, v.why, (e.addresses || []).join(', ')].filter(Boolean).join(' · ');
    const name = open
      ? `<button type="button" class="mt-person-open" data-open="${esc(open)}" aria-label="${esc(`${[v.name, v.text, docs].filter(Boolean).join(' · ')} — 이 위원의 메일 열기`)}"><span class="mt-person-name">${esc(v.name)}</span></button>`
      : `<span class="mt-person-name">${esc(v.name)}</span>`;
    // 넷째 칸 — 보내온 서류를 보는 서류 아이콘(lookButton — 2026-12-19 "각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘", 2026-12-20 새 탭으로). 받은 첨부가 없으면 빈 칸(열을 맞춘다).
    const cells = `${name}<span class="mt-person-state">${stateMarkup(v)}</span><span class="mt-person-docs">${docs}</span>${look || '<span class="mt-person-look"></span>'}`;
    const cls = `mt-person ${v.state}${v.bounced ? ' bounced' : ''}`;
    if (open) return `<span class="${cls}" data-open="${esc(open)}" data-key="${esc(e.key)}" title="${esc(tip)} — 누르면 이 위원의 메일">${cells}</span>`;
    return `<span class="${cls}" data-key="${esc(e.key)}" title="${esc(tip)}">${cells}</span>`;
  }

  /**
   * 목록 위원 줄의 서류 아이콘 — 그 위원이 보내온 서류 전체를 브라우저 탭(docstab.js)으로 열고, 탭 머리의 '확인' 으로 확인할 수 있다(2026-12-19 사용자 지정: "각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘" ·
   * 2026-12-20 "보내온 전체 서류는 열린 탭에서 보면 될듯" — 확장 밖(검사)에서는 미리보기 덮개).
   * 받아 둔 첨부가 있는 위원만. 줄(상세를 여는 곳)과 따로 누른다.
   */
  function lookButton(it, e, people) {
    const p = people.get(lowerAddr(e.addresses?.[0]));
    if (!p || !p.attachments.some((a) => !a.gone)) return '';
    const name = nameOf(it, e);
    return `<button type="button" class="mt-person-look" data-look="${esc(it.id)}" data-addr="${esc(p.address)}" aria-label="${esc(`${name}이 보내온 서류 보기·확인`)}" title="보내온 서류 전체를 새 탭에서 봅니다 — 보면서 확인을 누를 수 있습니다${p.confirm ? ' (확인함)' : ''}">${icon('openDocs')}</button>`;
  }

  /** 확인한 위원 · 송부한 위원 수(2026-12-19) — 목록 카드의 자문 서류 줄 뒤에 붙는다. 둘 다 0 이면 빈 글. */
  function handoffText(units) {
    const people = units.flatMap((it) => (it.consult ? consultPeople(it).map((p) => ({ ...p, unsaved: !!handoffView?.unsaved(it.id, p) })) : []));
    const confirmed = people.filter((p) => p.confirm).length;
    const unsaved = people.filter((p) => p.unsaved).length;
    const sent = people.filter((p) => p.handoff && !p.handoffStale).length + unsaved;
    const job = handoffAgent?.status(units.map(it => it.id));
    const label = job ? (job.state === 'waiting' ? ' · 자동 송부 대기' : ' · 자동 송부 중지') : '';
    return (confirmed ? ` · 확인 ${confirmed}` : '') + (sent ? ` · ${HANDOFF_TEXT} ${sent}` : '') + (unsaved ? ` · ${UNSAVED_TEXT} ${unsaved}` : '') + label;
  }

  /**
   * 위원 한 사람의 회신 본문·첨부 ZIP(2026-12-19 사용자 지정: "다운로드는 수신처별 회신/자문 서류에서 다운 받으면 될거 같고, 여기에 서 본문/첨부 모두 받기를 넣으면 될거 같아") —
   * 그 위원(받을 곳)에게 이어진 회신만(메일 보안 알림은 빼고) 맨 아래 '본문·첨부 모두 받기' 와 같은 꼴(회신마다 폴더 · 본문.txt · 첨부 · 메일ID.json)로.
   */
  async function memberZip(itemId, address, btn) {
    const it = itemOf(itemId);
    const e = (it?.expect || []).find((x) => lowerAddr(x.addresses?.[0]) === address);
    if (!it || !e) return;
    if (btn) btn.disabled = true;
    try {
      const only = new Set(repliesOf(it).filter((r) => r.key === e.key).map((r) => r.id));
      const [bodies, files] = await Promise.all([bodiesOf(it.id), filesOf(it.id)]);
      const z = await zipInput(it.id, files.filter((f) => only.has(f.messageId)));
      const entries = [...zipEntries(it, bodies, z.files, { mcpUrl: settingsOf().mcpUrl, at: now(), only }), ...z.extra];
      const bytes = buildZip(entries, { date: new Date(now()) });
      const name = `${safeBase(nameOf(it, e))}_회신_${ymd(now())}.zip`;
      await save({ name, bytes, mime: MIME_ZIP }, it.id);
      const count = files.filter((f) => only.has(f.messageId)).length;
      setMsg(`${name} — 회신 ${only.size}통 · 첨부 ${count}개${z.note}`);
      log('mail', true, `위원 회신 zip 저장: 회신 ${only.size}통 · 첨부 ${count}개`, { itemId: it.id });
      if (btn) flash(btn.querySelector('span') || btn, '저장함 ✓');
    } catch (err) {
      fail('zip 만들기', err);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  /**
   * ZIP 에 담을 첨부(2026-12-20 사용자 지정: ZIP 에 담을 것은 "PDF만") — 다리의 LibreOffice 실행 환경이 있으면 PDF 로 바꿔(아직 바꾸지 않은 것은 지금), 바꾸지 못한 것은
   * 원본으로 넣고 'PDF로 바꾸지 못한 파일.txt' 에 적는다. 없으면 예전처럼 원본 그대로. → { files, extra(더할 ZIP 항목), note(알림 줄에 덧붙일 글) }
   */
  async function zipInput(itemId, files) {
    if (!(await pdfs.isReady())) return { files, extra: [], note: '' };
    if (files.some((f) => pdfKind(f.name) && pdfKind(f.name) !== 'pdf')) setMsg('첨부를 PDF 로 바꾸고 있습니다…');
    let z;
    try {
      z = await pdfs.zipFiles(itemId, files);
    } catch {
      // 다리가 끊겼거나 바꾸기가 던지면 ZIP 은 예전처럼 원본으로 — ZIP 만들기 자체는 막지 않는다(2026-12-20 검토).
      return { files, extra: [], note: ' · 원본(PDF 로 바꾸지 못함)' };
    }
    if (!z.pdf) return { files, extra: [], note: '' };
    const extra = z.left.length
      ? [{ name: 'PDF로 바꾸지 못한 파일.txt', data: `PDF 로 바꾸지 못해 원본으로 넣은 파일:\n${z.left.map((l) => `- ${l.name} — ${l.why}`).join('\n')}\n` }]
      : [];
    return { files: z.files, extra, note: ` · PDF${z.left.length ? ` (원본 ${z.left.length}개)` : ''}` };
  }

  /* ---------------------------------------------------------- 상세 */

  function openDetail(id) {
    if (!itemOf(id)) return;
    closeReg();
    if (st.edit && !(st.edit.ids.length === 1 && st.edit.ids[0] === id)) closeEdit();
    if (st.itemId !== id) asks.reset();
    st.view = 'detail';
    st.itemId = id;
    st.metaOpen = false;
    st.sentOpen = false;
    st.openBodies = new Set();
    st.cache = null;
    st.paths = {};
    st.mergeTpl = '';
    st.mergeOff = new Set();
    el.mergeReport.replaceChildren();
    disarm(el.remove);
    disarm(el.close);
    disarm(el.clean);
    setMsg('');
    paint();
    el.back.focus();
  }

  function back() {
    const id = st.itemId;
    // 상세에서 연 미리보기·송부 팝업은 목록으로 가면 닫는다(목록에서 연 덮개는 paint 가 둔다).
    preview.close({ refocus: false });
    handoffView?.close();
    st.view = 'list';
    st.itemId = null;
    asks.reset();
    disarm(el.remove);
    // 그 메일 하나를 고치던 칸은 닫는다(묶음 카드에서 연 것은 목록의 것이라 둔다).
    if (st.edit && !st.edit.batch) closeEdit();
    paint();
    // 연 곳(한 통짜리 카드의 제목 · 묶음 카드의 위원 이름 단추)에 초점을 돌린다.
    [...el.list.querySelectorAll('button[data-open]')].find((b) => b.dataset.open === id)?.focus();
  }

  function paintDetail(it) {
    if (!it) return;
    const s = statusOf(it);
    // 자문은 회신이 다 와도 서류 검사로 모두 수신이어야 완료다.
    const complete = isComplete(it);
    const addrs = (list) => (list || []).map((a) => esc(a.name && a.name !== a.address ? `${a.name} <${a.address}>` : a.address || a.name || '')).join(', ');
    const web = safeUrl(it.webLink);
    // 보낸 날·받는 사람·참조·Outlook 링크는 접어 둔다(2026-10-16 사용자 지정 "이 부분은 접어줘") — 접힌 줄에 날짜와 사람 수만.
    const brief = `${fmtTime(it.sentAt)} · 받는 사람 ${sentTo(it).length}명${it.cc?.length ? ` · 참조 ${it.cc.length}명` : ''}`;
    // 제목 옆 동작은 아이콘으로 — 메일 더하기 · 고치기(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고").
    const tools = isFinished(it) ? '' : (typeof sync.addMail === 'function'
      ? `<button type="button" class="icon mt-title-act" data-act="add-mail" aria-label="메일 더하기" title="메일 더하기 — 같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)을 이 항목에 더합니다. 그 메일에 온 회신도 셉니다">${icon('mailplus')}</button>` : '')
      + (typeof sync.editExpect === 'function'
        ? `<button type="button" class="icon mt-title-act" data-act="edit" aria-label="고치기" title="고치기 — 받을 곳의 이름·주소${it.consult ? '(받을 서류는 자문에서 고칩니다)' : '와 받을 것'}">${icon('edit')}</button>` : '');
    // 위원별로 보낸 묶음의 한 통(목록의 위원 줄에서 연 상세)은 보낸 메일 카드를 얇은 머리로 — 위원 이름 · 보낸 때 · Outlook 과 그 메일의 완료/다시 추적만
    // (2026-12-19 사용자 지정: "자문위원 클릭을 하면, 보낸매일(이미 나와 있는거라 중복)" — 제목·첨부·메일 더하기·고치기는 묶음 카드에 있다). 더한 메일은 그대로 남긴다(떼기).
    // 한 통짜리 자문 메일·일반 메일은 그대로(fable·astra 와 정함).
    const member = inBatch(it);
    el.detail.classList.toggle('mt-member', member);
    if (member) {
      const names = (it.expect || []).map((e) => keyViews(it).get(e.key)?.name || e.label || e.key).filter(Boolean);
      el.header.innerHTML = `<div class="mt-title-row"><h3 class="mt-title" title="${esc(it.subject || '')}">${esc(names.join(', ') || it.subject || '(제목 없음)')}</h3></div>`
        + `<p class="mt-member-meta"><span>${esc(fmtTime(it.sentAt))} 보냄</span>`
        + (web ? `<button type="button" class="small ghost mt-web" data-act="web" data-url="${esc(web)}">Outlook에서 열기${icon('external')}</button>` : '') + '</p>';
    } else {
      el.header.innerHTML = `<div class="mt-title-row"><h3 class="mt-title">${esc(it.subject || '(제목 없음)')}</h3>${tools ? `<span class="mt-title-tools">${tools}</span>` : ''}</div>`
        + `<details class="mt-meta-fold"${st.metaOpen ? ' open' : ''}><summary>${esc(brief)}</summary>`
        + '<dl class="mt-meta">'
        + `<dt>보낸 날</dt><dd>${esc(fmtTime(it.sentAt))}</dd>`
        + `<dt>받는 사람</dt><dd>${addrs(sentTo(it)) || '—'}</dd>`
        + (it.cc?.length ? `<dt>참조</dt><dd>${addrs(it.cc)} <span class="mt-cc-note" title="참조는 받을 곳이 아닙니다 — 받는 사람의 회신만 셉니다">(세지 않음)</span></dd>` : '')
        + '</dl>'
        + (web ? `<button type="button" class="small ghost mt-web" data-act="web" data-url="${esc(web)}">Outlook에서 열기${icon('external')}</button>` : '')
        + '</details>';
    }
    el.status.textContent = `${ratioText(!!it.consult, s.responded, s.expected)} · ${complete ? '완료' : '진행 중'}${s.excluded ? ` · 제외 ${s.excluded}` : ''}${it.closed && !isFinished(it) ? ' · 닫음' : ''}`;
    el.status.classList.toggle('done', complete);
    el.progress.max = Math.max(1, s.expected);
    el.progress.value = s.responded;
    el.progress.setAttribute('aria-valuetext', `전체 ${s.expected}곳 중 ${s.responded}곳 회신${s.excluded ? `, ${s.excluded}곳 제외` : ''}`);
    el.progress.classList.toggle('done', complete);
    // 파일 복구와 추적 재개는 별개다. 확인을 기다리는 중이면 그 글을 둔다.
    if (!armed.has(el.close)) el.close.textContent = it.closed ? '다시 추적' : '완료';
    el.close.title = it.closed ? '새로고침에서 이 메일의 회신을 다시 찾습니다. 파일을 다시 받는 동작과 별개입니다.' : COMPLETE_TIP;
    el.restore.classList.toggle('hidden', !canRestore(it));
    el.clean.classList.toggle('hidden', !canClean(it));
    // 묶음의 한 통은 맨 아래 ZIP 대신 위원 블록의 '본문·첨부 모두 받기'(2026-12-19 — 위로 옮긴 셈).
    el.allZip.classList.toggle('hidden', !!it.cleanedAt || member);
    paintExpect(it);
    paintSent(it);
    paintFollowups(it);
    paintReplies(it);
    paintMerge(it);
  }

  /**
   * 더한 메일 — 같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)들. 보낸 때 · 받는 사람 · 첨부 수, Outlook에서 열기, 떼기(두 번 눌러 확인 — 이어진 회신은 남는다).
   * 받을 곳 줄의 '추가'(받을 곳을 더한 것)와 헷갈리지 않게 '더한 메일' 이라 부른다(fable·astra 와 정함).
   */
  function paintFollowups(it) {
    const list = Array.isArray(it.followups) ? it.followups : [];
    el.followups.classList.toggle('hidden', !list.length);
    if (!list.length) { el.followups.innerHTML = ''; return; }
    const detach = !isFinished(it) && typeof sync.detachMail === 'function';
    el.followups.innerHTML = `<div class="mt-fu-head"><span class="mt-header-label"><span class="mt-dir-icon" aria-hidden="true">${icon('sent')}</span>더한 메일</span><span class="count">${list.length}</span></div>`
      + '<ul class="mt-fu-list">' + list.map((f) => {
        const web = safeUrl(f.webLink);
        const to = (f.to || []).map((a) => a.name || a.address).filter(Boolean);
        const atts = (f.attachments || []).filter((a) => !a.isInline).length;
        const meta = [fmtTime(f.sentAt), to.length ? `받는 사람 ${to.length > 2 ? `${to.slice(0, 2).join(', ')} 외 ${to.length - 2}명` : to.join(', ')}` : '', atts ? `첨부 ${atts}` : ''].filter(Boolean).join(' · ');
        return `<li class="mt-fu" data-fu="${esc(f.id)}"><div class="mt-fu-info"><span class="mt-fu-subj" title="${esc(f.subject || '')}">${esc(f.subject || '(제목 없음)')}</span><span class="mt-fu-meta">${esc(meta)}</span></div>`
          + '<span class="mt-fu-acts">'
          + (web ? `<button type="button" class="small ghost" data-act="web" data-url="${esc(web)}">Outlook에서 열기${icon('external')}</button>` : '')
          + (detach ? '<button type="button" class="small ghost mt-fu-detach" data-act="detach" title="이 항목에서 뗍니다 — 이미 이어진 회신은 이 항목에 남습니다">떼기</button>' : '')
          + '</span></li>';
      }).join('') + '</ul>';
  }

  /**
   * 받을 곳 머리의 메일 아이콘이 여는 메일(2026-12-18 사용자 지정: "메일 바로 가기 기능도 추가해주고" · "메일 확인하기를 메일 아이콘으로 상단에 있으면 좋겠다는 거야") —
   * 그 곳의 받은 회신 중 가장 최근 것(메일 보안 알림·자동 회신·배달 실패·후보는 빼고 — 회신 카드가 '회신' 이라 부르는 것), 없으면 그 곳에 보낸 메일 중 가장 최근 것
   * (이 메일 — 보낸 뒤에 더한 받을 곳은 빼고 — 과 그 주소에 보낸 더한 메일). Outlook 링크가 있는 것만 고르고, 없으면 null(아이콘을 두지 않는다).
   */
  function placeMail(it, e) {
    const late = (at) => (a, b) => String(b[at] || '').localeCompare(String(a[at] || ''));
    // count 는 그 곳의 회신 수(링크가 없는 것도), latest 는 연 것이 정말 가장 최근 회신인지 — 안내가 회신 유무와 링크 유무를 가려 말하게(fable·astra 협의 — astra 지적).
    const real = repliesOf(it).filter((r) => r.key === e.key && !['auto', 'ndr', 'candidate'].includes(r.kind)).sort(late('receivedAt'));
    const linked = real.filter((r) => safeUrl(r.webLink));
    if (linked.length) return { url: safeUrl(linked[0].webLink), reply: linked[0], count: real.length, latest: linked[0] === real[0] };
    const addrs = new Set((e.addresses || []).map(lowerAddr));
    // 보낸 메일 — 이 메일, 그 주소에 보낸 더한 메일, 그 곳에 내가 뒤에 보낸 회신(sentReplies — 2026-12-18) 가운데 가장 최근 것.
    const sent = [...(e.addedAt && !e.fixedFrom ? [] : [it]), ...arr(it.followups).filter((f) => arr(f.to).some((a) => addrs.has(lowerAddr(a?.address)))), ...(minesByKey(it).get(e.key) || [])]
      .filter((m) => safeUrl(m.webLink)).sort(late('sentAt'));
    return sent.length ? { url: safeUrl(sent[0].webLink), sent: sent[0], count: real.length } : null;
  }

  /**
   * 받을 곳마다 내가 뒤에 보낸 회신(sentReplies) — 받는 사람(To)으로 가린다(match.js sentKeysOf — 주소를 고쳐도 따라간다). 보낸 차례. 세지 않는다.
   * 더한 메일(followups)은 '더한 메일' 칸에 따로 보이므로 넣지 않는다(같은 메일은 장부에서도 한 곳 — model.js normalizeItem).
   */
  function minesByKey(it) {
    const out = new Map();
    for (const s of arr(it.sentReplies)) {
      for (const k of sentKeysOf(s, it)) {
        if (!out.has(k)) out.set(k, []);
        out.get(k).push(s);
      }
    }
    return out;
  }

  /** 받을 곳 줄의 '내 회신 n통 · 마지막 날' — 원 메일 뒤에 내가 그 곳에 더 보낸 메일이 있을 때만. 글자일 뿐 단추가 아니다(메일은 아래 회신 목록에서 연다). */
  function mineNote(list) {
    if (!list?.length) return '';
    const last = list[list.length - 1];
    const tip = `${MINE_TIP}\n마지막: ${fmtTime(last.sentAt)} · ${last.subject || '(제목 없음)'}`;
    return `<span class="mt-mine-n" title="${esc(tip)}">내 회신 ${list.length}통 · ${esc(fmtDay(last.sentAt))}</span>`;
  }

  /**
   * 받을 곳 머리의 메일 아이콘(placeMail) — 무엇을 여는지 aria-label·title 에 적는다. 회신이 여러 통이면 가장 최근 것 하나(다른 회신은 받은 회신 카드에서 — fable·astra 와 정함).
   * 회신은 왔는데 Outlook 링크가 없으면 "아직 받은 회신이 없습니다" 가 아니라 링크가 없어 보낸 메일을 연다고 말한다.
   */
  function mailIcon(it, e, name) {
    const m = placeMail(it, e);
    if (!m) return '';
    const label = m.reply ? `Outlook에서 ${name}의 회신 열기` : `Outlook에서 ${name}에게 보낸 메일 열기`;
    const mail = m.reply || m.sent;
    const about = `${fmtTime(m.reply ? mail.receivedAt : mail.sentAt)} · ${mail.subject || '(제목 없음)'}`;
    const which = m.latest ? '가장 최근 것' : 'Outlook 링크가 있는 가장 최근 것';
    const tip = m.reply
      ? `${label} — ${about}${m.count > 1 ? `\n회신 ${m.count}통 중 ${which} — 다른 회신은 아래 받은 회신에서 엽니다` : ''}`
      : `${label} — ${m.count ? `받은 회신 ${m.count}통에 Outlook 링크가 없어 보낸 메일을 엽니다` : '아직 받은 회신이 없습니다'}\n${about}`;
    return `<button type="button" class="mt-mail-open" data-act="web" data-url="${esc(m.url)}" aria-label="${esc(label)}" title="${esc(tip)}">${icon('mail')}</button>`;
  }

  /**
   * 받을 곳 표. 단추는 sync.expect(itemId, key, state) — 완료로 표시(done)·제외(excluded)는 손으로 정한 표시(manual)가 붙어 갱신이 되돌리지 않고,
   * 되돌리기·포함은 'auto' 로 그 표시를 풀어 회신대로 다시 센다(match.js setExpect). 회신으로 저절로 완료된 곳은 회신 카드의 "빼기" 로 되돌린다.
   */
  function paintExpect(it) {
    q('mtExpectRule').classList.toggle('hidden', !!it.consult);
    el.expectAdd.classList.toggle('hidden', !!it.closed);
    const docs = consult.paint(it);
    // 받을 것 칸(일반 메일은 정하기·고치기, 자문은 자문에서 정한 서류 보기)과 받을 곳마다의 받을 것 접힘(받을 곳 키로).
    const askDocs = asks.paint(it);
    const views = keyViews(it);
    // 받을 곳마다 내가 뒤에 보낸 회신(2026-12-18) — 줄에 '내 회신 n통 · 마지막 날'. 세지 않는다(상태 칸·서류 수는 그대로).
    const mines = minesByKey(it);
    const btn = (state, text, tip) => `<button type="button" class="small ghost" data-act="expect" data-state="${state}" title="${tip}">${text}</button>`;
    const undo = btn('auto', '되돌리기', '손으로 정한 상태를 풀고 회신대로 셉니다');
    const rows = (it.expect || []).map((e) => {
      const state = stateOf(e);
      // 자문 위원은 회신이 와도 서류 검사의 단계(검사 중·확인 필요 …)로 보인다 — 단추는 회신 상태(state)를 따른다. 상태 글자·이름은 목록과 같은 것(keyViews).
      const v = views.get(e.key);
      const docState = v.state;
      const { notice, bounced } = v;
      const open = noticeOpen(v);
      const label = v.name;
      const addresses = e.addresses || [];
      const documents = it.consult ? docs.get(addresses[0]?.trim().toLowerCase()) : askDocs.get(e.key);
      // 이름 대신 주소가 온 경우와 받는 사람이 직접 회신한 경우 모두 주소는 한 번만 쓴다(자문 위원의 성명을 찾았으면 주소는 이름 옆에).
      const shown = label.trim().toLowerCase();
      const sender = state === 'done' && e.by?.toLowerCase() !== shown ? e.by : '';
      const who = state === 'done' ? [sender, e.doneAt ? fmtDay(e.doneAt) : ''].filter(Boolean).join(' · ') : '';
      const other = addresses.filter(a => a.toLowerCase() !== shown && a !== sender).join(', ');
      const info = (other ? `<span class="mt-addrs" title="${esc(other)}">${esc(other)}</span>` : '')
        + (e.fixedFrom ? `<span class="mt-addrs mt-fixed-from" title="이 메일을 실제로 보낸 주소 — 고친 뒤에는 새 주소의 회신을 기다립니다">고침 전 ${esc(e.fixedFrom)}</span>` : '')
        + (who ? `<span class="mt-who" title="회신 · ${esc(who)}">${esc(who)}</span>` : '')
        + mineNote(mines.get(e.key));
      const extra = documents || info;
      const exclude = btn('excluded', '제외', '이 곳은 세지 않습니다');
      const btns = state === 'open' ? [btn('done', '완료로 표시', '회신이 없어도 받은 것으로 칩니다'), exclude, ...(e.manual ? [undo] : [])]
        : state === 'done' ? [...(e.manual ? [undo] : []), exclude]
          : [btn('auto', '포함', '다시 셉니다 — 회신이 와 있으면 완료로')];
      // 상태 글자. 인증·배달 실패에 알림 메일 링크가 있으면 배지 자체가 그 메일을 Outlook 에서 여는 단추다(2026-12-17 사용자 지정: "여기 인증 뱃지 자체가 outlook 에서 열기로
      // 바로 가기 했으면 좋겠는데") — data-act="web" 이라 onExpectClick 이 받은 회신의 Outlook에서 열기와 같은 길(openUrl)로 연다. 칸의 title(받은 시각 · 제목 — 안내)에 누르면 무엇을 여는지를 앞세운다.
      // 줄에 따로 있던 '알림 열기' 단추는 겹쳐서 뺐다(fable·astra 와 정함 — [수신] 안내는 title·받은 회신의 알림 줄에 남는다). 아이콘은 넣지 않는다(모양 그대로).
      const word = `<span class="mt-expect-state">${esc(v.word)}</span>${v.under ? `<span class="mt-expect-under"> · ${esc(v.underWord)}</span>` : ''}`;
      // 2026-12-19 — 알림 본문이 금고에 있는 인증은 data-act="accept": 누르면 메일 보안의 [인증 허용+수신](acceptHeld, 못 찾으면 전처럼 알림 메일).
      const badge = open ? `<button type="button" class="mt-state-open" ${openAttrs(open)} aria-label="${esc(`${v.text} — ${open.label}`)}">${word}</button>` : word;
      return `<tr class="mt-exp ${state}${extra ? '' : ' compact'}" data-key="${esc(e.key)}">`
        + `<th scope="row" class="mt-expect-org"><span class="mt-key ${state}" title="${esc([...new Set([label, ...addresses])].join(' · '))}">${esc(label)}</span>${documents ? info : ''}`
        + (e.fixedFrom ? `<span class="mt-manual" title="주소를 고친 받을 곳 — 고침 전 ${esc(e.fixedFrom)}">고침</span>` : e.addedAt ? '<span class="mt-manual" title="이 메일을 보낸 뒤에 더한 받을 곳">추가</span>' : '')
        + (e.manual ? '<span class="mt-manual" title="손으로 정한 상태 — 저절로 갱신해도 되돌리지 않습니다">수동</span>' : '')
        // 머리 오른쪽 끝(상태 배지 옆)의 메일 아이콘 — 그 곳의 최근 회신(없으면 보낸 메일)을 Outlook 에서 연다(2026-12-18).
        + mailIcon(it, e, label) + '</th>'
        // 상태 칸 — 목록과 같은 글자(인증·배달 실패면 그 밑의 회신·서류 상태도: "인증 · 기다림"). 배달 실패 통지는 따로 칩을 두지 않고 이 칸이 말한다.
        + `<td class="mt-state-cell"${docState !== state ? ` data-docs="${docState}"` : ''}${bounced ? ' data-notice="ndr"' : ''}${notice ? ` title="${esc(`${open ? `${open.tip}\n` : ''}${noticeAbout(v)}`)}"` : v.why ? ` title="${esc(v.why)}"` : ''}>`
        + `${badge}</td>`
        + `<td class="mt-exp-extra"><div class="mt-btns">${btns.join('')}</div>${extra}</td></tr>`;
    });
    el.expectRows.innerHTML = rows.join('') || '<tr><td colspan="3" class="hint">받을 곳이 없습니다 — 받는 사람이 나뿐인 메일입니다(참조는 세지 않습니다)</td></tr>';
  }

  /** 금고에서 읽은 본문 하나를 글자로(HTML 은 태그를 뗀다). 아직 못 읽었으면 null. */
  function bodyTextOf(messageId) {
    const bodies = st.cache?.itemId === st.itemId ? st.cache.bodies : null;
    if (!bodies) return null;
    const b = bodies.find((x) => x.messageId === messageId);
    if (!b) {
      const it = itemOf(st.itemId);
      if (it?.cleanedAt) return '완료할 때 지웠습니다 — 다시 불러오기를 누르거나 Outlook에서 여세요.';
      if (it?.restorePending) return '본문을 받지 못했습니다. 다시 불러오기를 누르거나 Outlook에서 여세요.';
      return '본문이 저장되지 않았습니다 — 새로고침하면 다시 받아 둡니다.';
    }
    const content = String(b.content ?? '');
    return /html/i.test(String(b.contentType || '')) ? htmlToText(content) : content;
  }

  function paintSent(it) {
    el.sentBody.textContent = st.sentOpen ? '본문 접기' : '본문 보기';
    el.sentBody.setAttribute('aria-expanded', String(st.sentOpen));
    el.sentText.classList.toggle('hidden', !st.sentOpen);
    if (st.sentOpen) el.sentText.textContent = bodyTextOf(it.id) ?? '읽는 중…';
    const tpls = new Set((it.templates || []).map((t) => t.attachmentId));
    const atts = (it.attachments || []).filter((a) => !a.isInline);
    el.sentAtts.innerHTML = atts.length ? atts.map((a) => attRow(it.id, a, tpls.has(a.id))).join('') : '<li class="hint mt-none">첨부 없음</li>';
  }

  /**
   * 첨부 한 줄(보낸 메일·회신 같은 꼴) — 확장에 받아 둔 것은 내려받기, 서버가 바이트를 주지 않은 큰 것(missing)·못 받은 것은 "서버에 저장",
   * 서버에 저장한 것은 그 경로와 복사. 보낸 메일의 첨부는 messageId 가 항목 id 다(sync.fetchServerCopy 가 그렇게 알아본다).
   */
  function attRow(messageId, a, tpl = false) {
    const path = a.serverPath || st.paths[`${messageId}\u0001${a.id}`] || '';
    // missing 은 서버가 정말 바이트를 주지 않은 것(sync 가 짐작하지 않고 어댑터가 알린 것)만 — 그것만 "서버에 저장" 으로 받는다.
    // stored:false 인데 missing 이 아닌 것은 파일이 아닌 첨부(메일 첨부 등)라 받을 길이 없다.
    const act = path
      ? `<span class="mt-path" title="서버 PC 에 저장된 곳: ${esc(path)}">${esc(path)}</span><button type="button" class="small ghost" data-act="copy-path" data-path="${esc(path)}">경로 복사</button>`
      : a.gone && (a.link || a.id?.startsWith('link:')) ? '<span class="mt-att-off" title="링크로 받거나 직접 넣은 파일은 Outlook에서 복구할 수 없습니다">지움 · 복구 불가</span>'
      : a.gone ? '<span class="mt-att-off" title="완료할 때 지웠습니다. 다시 불러오기를 누르면 Outlook에서 원본을 찾습니다.">지움</span>'
      : a.missing
        ? '<button type="button" class="small ghost" data-act="server" title="큰 첨부는 서버가 확장으로 보내 주지 않습니다 — 서버 PC 의 downloads/mailtrack 에 저장합니다">서버에 저장</button>'
        : a.stored === false
          ? '<span class="mt-att-off" title="파일이 아닌 첨부라 받아 두지 않았습니다">받지 않음</span>'
          : `<button type="button" class="small ghost" data-act="dl" aria-label="${esc(a.name || '첨부파일')} 내려받기">${icon('download')}<span class="mt-button-label">내려받기</span></button>`;
    // 받아 둔 첨부 중 볼 수 있는 형식(PDF·그림·Word·한글 hwpx·글·ZIP)은 내려받기 앞에 미리보기(문서+돋보기 아이콘 — 2026-12-20 astra) — 저장하지 않고 패널 위 덮개에서 본다(2026-12-18).
    // 다리의 LibreOffice 로 PDF 를 만들 수 있으면(2026-12-20 — pdfs.js) 엑셀·파워포인트·옛 워드도 그 PDF 로 본다.
    const view = !path && !a.gone && !a.missing && a.stored !== false && (canPreview(a.name) || (pdfs.readyNow() && pdfKind(a.name) === 'office'))
      ? `<button type="button" class="small ghost mt-att-view" data-act="preview" aria-label="${esc(a.name || '첨부파일')} 미리보기" title="미리보기 — 저장하지 않고 이 패널에서 봅니다${previewKind(a.name) === 'zip' ? '(ZIP 은 안의 파일)' : ''}">${icon('preview')}</button>`
      : '';
    const ext = String(a.name || '').split('.').pop().toLowerCase();
    const kind = ['xlsx', 'docx', 'pptx', 'pdf'].includes(ext) ? ext : 'file';
    // 회신 본문의 링크에서 받은 파일(sync 가 링크를 받아 첨부처럼 둔 것 — 2026-12-18)은 '링크' 칩과 그 사이트, 사람이 링크를 열어 넣은 것은 '링크 · 직접 넣음'.
    const link = a.link ? `<span class="mt-chip link" title="${esc(`${a.link.manual ? '링크를 열어 받아 넣은 파일' : '회신 본문의 링크에서 받은 파일'} — ${hostOf(a.link.url)}`)}">${a.link.manual ? '링크 · 직접 넣음' : '링크'}</span>` : '';
    return `<li class="mt-att" data-msg="${esc(messageId)}" data-att="${esc(a.id)}">`
      + `<span class="mt-file-icon" data-kind="${kind}" aria-hidden="true">${icon('file')}</span>`
      + `<div class="mt-att-info"><span class="mt-att-name" title="${esc(a.name || '')}">${esc(a.name || '(이름 없음)')}</span><div class="mt-att-meta">`
      + (tpl ? '<span class="mt-chip tpl" title="회신을 이 양식으로 합칠 수 있습니다">양식</span>' : '') + link
      + `<span class="mt-att-size">${esc(sizeText(a.size))}</span></div></div>${view ? `<span class="mt-att-acts">${view}${act}</span>` : act}</li>`;
  }

  /** 회신의 종류 칩 — 회신 · 대상 아님(받을 곳에 없는 사람) · 자동 회신 · 배달 실패 · 후보(제목만 비슷한 것). */
  function kindOf(r) {
    if (r.kind === 'auto') return { cls: 'auto', text: '자동 회신' };
    if (r.kind === 'ndr') return { cls: 'ndr', text: '배달 실패' };
    if (r.kind === 'candidate') return { cls: 'candidate', text: '후보' };
    if (!r.key) return { cls: 'off', text: '대상 아님' };
    return { cls: 'reply', text: '회신' };
  }

  const labelOfKey = (it, key) => {
    const e = (it.expect || []).find((x) => x.key === key);
    return e ? e.label || e.key : String(key || '').replace(/^addr:/, '');
  };

  /**
   * 회신 카드 — 보낸 사람 · 받은 때 · 칩(종류 · 확인 상태: 확인 필요/수락/거부 · 집계됨) · 제목 · 단추.
   * 수락/거부는 지금 상태가 아닌 쪽만 보인다(확인 필요면 둘 다). 받을 곳이 없는 회신(대상 아님 · 받을 곳을 못 찾은 배달 실패)은 먼저 연결해야 수락할 수 있다.
   * 저절로 센 회신(확인 필요 + 집계됨)은 거부하면 받을 곳이 다시 기다림이 된다.
   */
  function replyCard(it, r) {
    const k = kindOf(r);
    const review = reviewOf(r);
    const target = r.key ? labelOfKey(it, r.key) : '';
    const keys = it.expect || [];
    const linkable = (r.kind === 'candidate' || !r.key) && keys.length > 0;
    const open = st.openBodies.has(r.id);
    const web = safeUrl(r.webLink);
    const from = r.from || {};
    const accept = review === 'accepted' ? ''
      : `<button type="button" class="small primary mt-review-action" data-act="review" data-state="accepted"${r.key ? ' title="받은 것으로 칩니다 — 받을 곳이 완료가 됩니다"' : ' disabled title="먼저 받을 곳에 연결하세요"'}>수락</button>`;
    const reject = review === 'rejected' ? ''
      : '<button type="button" class="small mt-review-action" data-act="review" data-state="rejected" title="받은 것으로 치지 않습니다 — 받을 곳은 다시 기다리고, 병합에서도 뺍니다">거부</button>';
    const link = linkable
      ? `<select class="mt-link-key" aria-label="연결할 받을 곳">${keys.map((e) => `<option value="${esc(e.key)}"${e.key === r.key ? ' selected' : ''}>${esc(e.label || e.key)}</option>`).join('')}</select>`
        + '<button type="button" class="small" data-act="link" title="고른 받을 곳의 회신으로 잇고 수락합니다">연결</button>'
      : '';
    // 첨부 목록 — 메일 첨부와 본문 링크에서 받은 파일(링크 칩), 그 아래 받지 못한 링크(까닭 · 링크 열기 · 다시 받기 · 파일 넣기 — links.js linkFailLine).
    // 거부한 회신의 링크는 서류로 세지 않으니(sync.scanLinks 도 받지 않는다) 줄을 두지 않는다.
    const attList = (r.attachments || []).filter((a) => !a.isInline);
    const fails = it.cleanedAt || r.review === 'rejected' ? [] : (r.linkFails || []).map((f) => linkFailLine(esc, { ...f, replyId: r.id }));
    const atts = attList.map((a) => attRow(r.id, a)).join('') + fails.join('');
    // 저절로 한 판정(judge.js — 2026-12-18 사용자 지정: "… LLM이 결정하도록 해줘") — "Claude 판정 — 수락: 까닭(담은 것)". 사람이 정했으면 그 위에 사람의 칩이 서고 줄은 title 로만.
    const jl = judgeLine(r);
    const byJudge = !!(jl && review !== 'pending' && !r.manual && r.judge?.applied);
    const judging = review === 'pending' && judge.judging(it, r);
    const again = review === 'pending' && !judging && judge.can() && judgeable(it, r, { force: true })
      ? '<button type="button" class="small ghost" data-act="judge" title="회신을 열어 바란 것을 채웠는지 Claude CLI 로 다시 봅니다">Claude로 판정</button>' : '';
    // DOM id에는 메일 ID를 쓰지 않는다. 본문 버튼과 영역을 연결할 패널 내 순번만 쓴다.
    const bodyId = `mtReplyBody-${(it.replies || []).indexOf(r)}`;
    // 접고 펴기(2026-12-18 사용자 지정: "받은 메일도 접었다 폈다 하면 좋을거 같아") — 접힌 카드는 한 줄(짧은 이름 · 받은 때 · 칩 · 첨부 n)이고 수락·거부·Outlook에서 열기는
    // 그 줄에 그대로 선다(사용자는 접힌 곳 뒤의 단추를 "기능이 없다" 로 읽는다 — 2026-10-15). 받는 사람 줄·제목·본문 보기·첨부 목록은 펼쳐야 보인다.
    const folded = foldedOf(r);
    const who = shortName(from.name, from.address);
    const judgeRow = jl && !r.manual
      ? `<div class="mt-judge ${jl.state}" role="note"${folded ? ' hidden' : ''}>${esc(jl.text)}${jl.state === 'suggested' ? ' — 설정에서 수락해야 세도록 해 두어 제안만 했습니다. 수락하거나 거부해 주세요' : jl.state === 'failed' ? ' — 수락하거나 거부해 주세요' : ' — 수락·거부로 바꿀 수 있습니다'}</div>`
      : judging ? `<div class="mt-judge" role="note"${folded ? ' hidden' : ''}>Claude 가 회신을 열어 판정하는 중…</div>` : '';
    return `<article class="mt-reply ${k.cls} ${review}${r.counted ? ' counted' : ''}${folded ? ' folded' : ''}" data-reply="${esc(r.id)}">`
      + '<div class="mt-reply-top">'
      + foldButton(folded, `${who}의 회신`)
      + `<span class="mt-avatar" aria-hidden="true">${esc(Array.from(from.name || from.address || '?')[0])}</span>`
      + `<div class="mt-sender">${folded ? `<span class="mt-from-short" title="${esc([from.name, from.address].filter(Boolean).join(' · '))}"><span class="mt-dir-icon in" aria-hidden="true">${icon('inbox')}</span>${esc(who)}</span>` : ''}`
      + `<span class="mt-from" title="${esc(from.address || '')}">${esc(from.name || from.address || '(보낸 사람 없음)')}</span>`
      + `<div class="mt-reply-meta">${esc(from.address || '')}${target ? ` → ${esc(target)}` : ''}</div></div>`
      + `<span class="mt-date">${esc(fmtTime(r.receivedAt))}</span>`
      + `<div class="mt-reply-labels"><span class="mt-chip ${k.cls}">${k.text}</span>`
      + (byJudge ? `<span class="mt-chip ${review} judged" title="${esc(`${jl.text} — 수락·거부로 바꿀 수 있습니다`)}">${REVIEW_TEXT[review]} · ${jl.who === '자동 판정' ? '자동' : 'Claude'}</span>`
        : `<span class="mt-chip ${review}" title="${esc(r.manual && jl ? `${REVIEW_TIP[review]} — 직접 정함(${jl.text})` : REVIEW_TIP[review])}">${REVIEW_TEXT[review]}</span>`)
      + `${r.counted && review === 'pending' ? '<span class="mt-chip counted" title="받을 곳을 완료로 센 회신 — 거부하면 다시 기다립니다">집계됨</span>' : ''}`
      + `${folded && attList.length ? `<span class="mt-att-n" title="${esc(attList.map((a) => a.name || '(이름 없음)').join(', '))}">첨부 ${attList.length}</span>` : ''}</div></div>`
      + `<div class="mt-reply-subj"${folded ? ' hidden' : ''}>${esc(r.subject || '(제목 없음)')}</div>`
      + judgeRow
      + '<div class="mt-reply-acts">'
      + `${accept}${reject}${again}`
      + `<button type="button" class="small mt-body-action" data-act="body" aria-expanded="${open}" aria-controls="${bodyId}"${folded ? ' hidden' : ''}>${open ? '본문 접기' : '본문 보기'}</button>`
      + (web ? `<button type="button" class="small ghost" data-act="web" data-url="${esc(web)}">Outlook에서 열기${icon('external')}</button>` : '')
      + link
      + '</div>'
      + `<pre id="${bodyId}" class="mt-body${open && !folded ? '' : ' hidden'}"></pre>`
      + (atts ? `<ul class="mt-atts"${folded ? ' hidden' : ''}>${atts}</ul>` : '')
      + '</article>';
  }

  /**
   * 회신 카드의 처음 모양 — 사람이 접거나 폈으면 그대로(st.replyFold, 패널이 살아 있는 동안 — 2026-12-18 fable·astra 와 정함). 아니면 **모두 접힌 채** 시작한다
   * (2026-12-19 사용자 지정: "받은 회신은 기본적으로 접어줘, 다운로드는 수신처별 회신/자문 서류에서 다운 받으면 될거 같고" — 전에는 확인 필요와 24시간 안의 것을 펴 두었다).
   * 접힌 줄에도 칩·첨부 n·수락·거부·Claude로 판정·Outlook에서 열기가 그대로 서므로 확인 필요도 그 줄에서 정한다. 일반 메일도 같다(fable 안 — 규칙을 하나로).
   */
  function foldedOf(r) {
    if (st.replyFold.has(r.id)) return st.replyFold.get(r.id);
    return true;
  }

  /** 회신 카드 머리 맨 앞의 접기 단추(Tab·Enter) — 접힌 카드는 머리 줄 어디를 눌러도 펼쳐진다(onRepliesClick). */
  function foldButton(folded, what) {
    return `<button type="button" class="mt-reply-fold" data-act="fold" aria-expanded="${!folded}" aria-label="${esc(`${what} ${folded ? '펼치기' : '접기'}`)}" title="${folded ? '펼치기 — 받는 사람·제목·본문·첨부' : '접기'}">${icon('chevron')}</button>`;
  }

  /**
   * 내가 뒤에 보낸 회신 카드(2026-12-18 사용자 지정: "내가 추가로 회신한 내용이 있는지 확인할 수 있게 해줘") — 받은 회신 사이에 시간 차례로, 보낸 아이콘과 '보낸 회신' 칩.
   * 접힌 줄은 받는 이(짧은 이름) · 보낸 때 · 칩과 Outlook에서 열기, 펼치면 받는 사람 주소·제목·본문 보기. 수락·거부·연결은 없다 — 세지 않는다(받을 곳 상태·서류 수 그대로).
   * 첨부는 받아 두지 않는다(내가 보낸 파일 — Outlook 에서 연다).
   */
  function mineCard(it, s) {
    const folded = foldedOf(s, true);
    const keys = sentKeysOf(s, it);
    // 받는 이 — 받을 곳의 이름(자문 위원은 성명), 그 이름이 주소뿐이면 이 메일의 받는 사람 표시 이름, 그것도 없으면 주소의 @ 앞.
    const names = keys.map((k) => {
      const e = (it.expect || []).find((x) => x.key === k);
      if (!e) return '';
      const name = nameOf(it, e);
      if (!String(name).includes('@')) return shortName(name);
      const a = arr(s.to).find((x) => x.name && sentKeysOf({ to: [x] }, it).includes(k));
      return shortName(a?.name || '', e.addresses?.[0] || name);
    }).filter(Boolean);
    const toWho = names.length > 2 ? `${names.slice(0, 2).join(', ')} 외 ${names.length - 2}명` : names.join(', ');
    const toAddrs = arr(s.to).map((a) => a.address).filter(Boolean).join(', ');
    const web = safeUrl(s.webLink);
    const open = st.openBodies.has(s.id);
    const bodyId = `mtMineBody-${arr(it.sentReplies).indexOf(s)}`;
    return `<article class="mt-reply mine${folded ? ' folded' : ''}" data-reply="${esc(s.id)}" data-mine="1">`
      + '<div class="mt-reply-top">'
      + foldButton(folded, `${toWho || '받을 곳'}에게 보낸 회신`)
      + `<span class="mt-avatar" aria-hidden="true">${icon('sent')}</span>`
      + `<div class="mt-sender">${folded ? `<span class="mt-from-short" title="${esc(toAddrs)}"><span class="mt-dir-icon" aria-hidden="true">${icon('sent')}</span>→ ${esc(toWho || toAddrs)}</span>` : ''}`
      + `<span class="mt-from">내가 보낸 회신${toWho ? ` → ${esc(toWho)}` : ''}</span>`
      + `<div class="mt-reply-meta">→ ${esc(toAddrs || '(받는 사람 없음)')}</div></div>`
      + `<span class="mt-date">${esc(fmtTime(s.sentAt))}</span>`
      + `<div class="mt-reply-labels"><span class="mt-chip mine" title="${esc(MINE_TIP)}">보낸 회신</span>`
      + `${folded && s.hasAttachments ? '<span class="mt-att-n">첨부 있음</span>' : ''}</div></div>`
      + `<div class="mt-reply-subj"${folded ? ' hidden' : ''}>${esc(s.subject || '(제목 없음)')}</div>`
      + '<div class="mt-reply-acts">'
      + `<button type="button" class="small mt-body-action" data-act="body" aria-expanded="${open}" aria-controls="${bodyId}"${folded ? ' hidden' : ''}>${open ? '본문 접기' : '본문 보기'}</button>`
      + (web ? `<button type="button" class="small ghost" data-act="web" data-url="${esc(web)}">Outlook에서 열기${icon('external')}</button>` : '')
      + '</div>'
      + `<pre id="${bodyId}" class="mt-body${open && !folded ? '' : ' hidden'}"></pre>`
      + (s.hasAttachments ? `<p class="hint mt-mine-att"${folded ? ' hidden' : ''}>첨부가 있습니다 — 내가 보낸 파일이라 받아 두지 않았습니다. Outlook에서 여세요.</p>` : '')
      + '</article>';
  }

  /**
   * 보안 인증 필요 알림 한 줄 — 누가 · 언제 · Outlook에서 열기(알림 메일 — 거기서 [수신]). 수락·거부·본문은 없다(원 메일이 오면 그 카드에서).
   * data-reply 는 단추 처리(onRepliesClick)가 카드를 찾는 데만 쓴다.
   */
  function heldNote(r) {
    const from = r.from || {};
    const who = from.name && from.name !== from.address ? `${from.name} · ${from.address || ''}` : from.address || '(보낸 사람 없음)';
    const web = safeUrl(r.webLink);
    // 알림 본문이 금고에 있으면 인증 허용+수신 단추(2026-12-19 — 상태 칸의 인증 글자와 같은 일, acceptHeld). 배달 실패 통지는 받아도 회신이 아니라 두지 않는다.
    const accept = r.kind !== 'ndr' && r.bodyStored;
    return `<div class="mt-held" role="note" data-reply="${esc(r.id)}" title="${HELD_TIP}">`
      + `<div class="mt-held-text"><strong>보안 인증 필요</strong>${r.kind === 'ndr' ? `<span class="mt-chip ndr" title="${BOUNCE_TIP}">배달 실패</span>` : ''}<span class="mt-held-who">${esc(who)} · ${esc(fmtTime(r.receivedAt))}</span>`
      // 보낸 제목과 다른 메일은 무엇인지 알 수 있게 제목을 보인다.
      + `<span class="mt-held-hint">${r.kind === 'reply' ? '' : `${esc(r.subject || '(제목 없음)')} — `}${r.kind === 'ndr' ? `${BOUNCE_TIP}. 알림 메일에서 [수신]을 누르면 까닭을 볼 수 있습니다` : accept ? ACCEPT_HINT : HELD_HINT}</span></div>`
      + (accept ? `<button type="button" class="small" data-act="accept" data-reply="${esc(r.id)}" data-url="${esc(web)}" title="${esc(ACCEPT_TIP)}">인증 허용+수신</button>` : '')
      + (web ? `<button type="button" class="small ghost" data-act="web" data-url="${esc(web)}">Outlook에서 열기${icon('external')}</button>` : '')
      + '</div>';
  }

  function paintReplies(it) {
    // 받은 차례(늦은 것이 위)로 — 세는 회신·후보·자동 회신·배달 실패를 한 줄로 둔다. 메일 보안이 붙잡은 것은 회신이 아니라 위의 알림으로(풀린 것은 안 보인다).
    // 내가 뒤에 보낸 회신(sentReplies — 2026-12-18)도 보낸 때로 그 사이에 끼운다(보낸 아이콘, 세지 않음). 그때는 칸 이름이 '회신' 이고 머리 수는 받은 것·보낸 것을 따로.
    const list = repliesOf(it);
    const mine = arr(it.sentReplies);
    const rows = [...list.map((r) => ({ at: String(r.receivedAt || ''), html: () => replyCard(it, r) })), ...mine.map((s) => ({ at: String(s.sentAt || ''), html: () => mineCard(it, s) }))]
      .sort((a, b) => b.at.localeCompare(a.at));
    const held = heldOpen(it).reverse();
    el.replyTitle.textContent = mine.length ? '회신' : '받은 회신';
    el.replyCount.textContent = list.length ? String(list.length) : '';
    el.replyCount.title = mine.length ? `받은 회신 ${list.length}통` : '';
    el.mineCount.textContent = mine.length ? `보낸 ${mine.length}` : '';
    el.mineCount.title = mine.length ? `내가 뒤에 보낸 회신 ${mine.length}통 — 세지 않습니다` : '';
    el.mineCount.classList.toggle('hidden', !mine.length);
    el.replies.innerHTML = held.map(heldNote).join('')
      + (list.length ? '' : `<p class="hint mt-none">${held.length ? '받은 편지함에 들어온 회신은 아직 없습니다.' : '아직 이어진 회신이 없습니다 — 새로고침하면 받은 메일에서 찾습니다.'}</p>`)
      + rows.map((x) => x.html()).join('');
    // 펼친 본문은 글자로만 넣는다(textContent) — 메일의 HTML 은 화면 요소가 되지 않는다.
    for (const card of el.replies.querySelectorAll('.mt-reply')) {
      const id = card.dataset.reply;
      if (!st.openBodies.has(id)) continue;
      card.querySelector('.mt-body').textContent = bodyTextOf(id) ?? '읽는 중…';
    }
  }

  /** 양식(내가 보낸 xlsx/docx)과 같은 종류의 회신 첨부들 — 거부한 회신의 것과 금고에 바이트가 없는 것은 고를 수 없다(ok:false, why 에 까닭). */
  function mergeSources(it, kind) {
    const out = [];
    for (const r of it.replies || []) {
      for (const a of r.attachments || []) {
        if (a.isInline || fileKind(a.name) !== kind) continue;
        const why = reviewOf(r) === 'rejected' ? '거부한 회신 — 수락하면 합칠 수 있습니다' : a.gone || a.missing || a.stored === false ? '확장에 저장되지 않아 합칠 수 없습니다' : '';
        out.push({ r, a, key: `${r.id}\u0001${a.id}`, ok: !why, why });
      }
    }
    return out;
  }

  /**
   * 양식과 같은 갈래이지만 합칠 수 없는 형식의 회신 첨부들(옛 .xls·.doc, 매크로·서식 파일 .xlsm·.dotx …) — ooxml/merge.js mergeKind 가 받지 않는 것.
   * 고를 수는 없게 잠근 줄로만 보여, 회신이 왔는데 병합 칸에 없는 까닭을 사람이 알게 한다.
   */
  function unsupportedSources(it, kind) {
    const family = UNSUPPORTED[kind];
    if (!family) return [];
    const out = [];
    for (const r of it.replies || []) {
      for (const a of r.attachments || []) {
        const m = family.exec(String(a.name || '').trim());
        if (!a.isInline && m) out.push({ r, a, ext: m[1].toLowerCase() });
      }
    }
    return out;
  }

  /** 병합 출처 글 — org(받을 곳 이름, 없으면 도메인) · 이름 <주소> · 받은 날(model.js sourceOf 와 같은 꼴). */
  function sourceText(it, r) {
    const from = r.from || {};
    const org = r.key ? labelOfKey(it, r.key) : domainOf(from.address);
    const who = from.name && from.name !== from.address ? `${from.name} <${from.address || ''}>` : from.address || '';
    return [org, who, fmtDay(r.receivedAt)].filter(Boolean).join(' · ');
  }

  function curTemplate(it) {
    const tpls = (Array.isArray(it?.templates) ? it.templates : []).filter((t) => t && t.attachmentId);
    if (!tpls.length) return { tpls, tpl: null, kind: null };
    if (!tpls.some((t) => t.attachmentId === st.mergeTpl)) st.mergeTpl = tpls[0].attachmentId;
    const tpl = tpls.find((t) => t.attachmentId === st.mergeTpl);
    return { tpls, tpl, kind: tpl.kind || fileKind(tpl.name) };
  }

  function paintMerge(it) {
    const { tpls, tpl, kind } = curTemplate(it);
    el.merge.classList.toggle('hidden', !tpl || !!it.cleanedAt);
    if (!tpl || it.cleanedAt) return;
    el.mergeTpl.innerHTML = tpls.map((t) => `<option value="${esc(t.attachmentId)}">${esc(t.name || '(이름 없음)')}${t.stored === false ? ' (저장 안 됨)' : ''}</option>`).join('');
    el.mergeTpl.value = tpl.attachmentId;
    el.mergeHdrRow.classList.toggle('hidden', kind !== 'xlsx');
    el.mergeModeRow.classList.toggle('hidden', kind !== 'docx');
    const src = mergeSources(it, kind);
    // 합칠 수 없는 형식은 체크 칸을 잠근 줄로 — data-r·data-a 가 없어 고른 것(picks)에 들지 않는다.
    const off = unsupportedSources(it, kind).map(({ r, a, ext }) => '<label class="mt-check off mt-unsupported">'
      + '<input type="checkbox" disabled />'
      + `<span><span class="mt-att-name">${esc(a.name || '(이름 없음)')}</span>`
      + `<span class="mt-src">${esc(sourceText(it, r))} · 지원하지 않는 형식(.${esc(ext)}) — ${kind} 로 저장해 다시 받아 주세요</span></span></label>`);
    el.mergeFiles.innerHTML = src.length || off.length
      ? src.map(({ r, a, key, ok, why }) => `<label class="mt-check${ok ? '' : ' off'}${reviewOf(r) === 'rejected' ? ' mt-rejected' : ''}">`
        + `<input type="checkbox" data-r="${esc(r.id)}" data-a="${esc(a.id)}"${ok && !st.mergeOff.has(key) ? ' checked' : ''}${ok ? '' : ' disabled'} />`
        + `<span><span class="mt-att-name">${esc(a.name || '(이름 없음)')}</span>`
        + `<span class="mt-src">${esc(sourceText(it, r))}${why ? ` · ${esc(why)}` : ''}</span></span></label>`).join('') + off.join('')
      : `<p class="hint mt-none">같은 종류(${kind === 'xlsx' ? '엑셀' : '워드'})의 회신 첨부가 아직 없습니다.</p>`;
    paintMergeGo(it);
  }

  /** 병합 단추만 — 체크를 바꿀 때는 목록을 다시 그리지 않는다(키보드 자리를 잃지 않게). */
  function paintMergeGo(it) {
    const { tpl, kind } = curTemplate(it);
    if (!tpl) return;
    const picked = mergeSources(it, kind).some((s) => s.ok && !st.mergeOff.has(s.key));
    el.mergeGo.disabled = st.merging || tpl.stored === false || !picked;
    el.mergeGo.title = tpl.stored === false ? '양식 파일이 확장에 저장되지 않아 합칠 수 없습니다' : picked ? '' : '합칠 회신 첨부를 고르세요';
  }

  /* ---------------------------------------------------------- 금고(본문·첨부) */

  function cacheFor(itemId) {
    if (st.cache?.itemId !== itemId) st.cache = { itemId, bodies: null, files: null };
    return st.cache;
  }
  async function bodiesOf(itemId) {
    const c = cacheFor(itemId);
    if (!c.bodies) c.bodies = arr(await sync.bodies(itemId));
    return c.bodies;
  }
  async function filesOf(itemId) {
    const c = cacheFor(itemId);
    if (!c.files) c.files = arr(await sync.files(itemId));
    return c.files;
  }

  async function save(file, itemId) {
    await keepDownload(itemId, { name: safeName(file.name), bytes: file.bytes, mime: file.mime || 'application/octet-stream' });
  }
  /** 내려받고 그 기록을 항목에 적는다 — 완료할 때 다운로드 폴더에서도 지울 수 있게. */
  async function keepDownload(itemId, file) {
    const id = await download(file);
    if (Number.isInteger(id) && typeof sync.addDownload === 'function') absorb(await sync.addDownload(itemId, { id, at: now() }));
  }

  async function toggleSentBody() {
    st.sentOpen = !st.sentOpen;
    const it = itemOf(st.itemId);
    if (!it) return;
    paintSent(it);
    if (!st.sentOpen) return;
    try {
      await bodiesOf(it.id);
    } catch (e) {
      fail('본문 읽기', e);
    }
    if (st.itemId === it.id) paintSent(it);
  }

  async function toggleReplyBody(replyId) {
    const it = itemOf(st.itemId);
    if (!it) return;
    if (st.openBodies.has(replyId)) st.openBodies.delete(replyId);
    else st.openBodies.add(replyId);
    paintReplies(it);
    if (!st.openBodies.has(replyId)) return;
    try {
      await bodiesOf(it.id);
    } catch (e) {
      fail('본문 읽기', e);
    }
    if (st.itemId === it.id) paintReplies(itemOf(it.id) || it);
  }

  /** 회신 카드 하나를 접거나 편다 — 사람이 정한 것은 패널이 살아 있는 동안 기억한다(st.replyFold). 초점은 그 카드의 접기 단추에 남긴다. */
  async function toggleFold(replyId) {
    const it = itemOf(st.itemId);
    if (!it) return;
    const r = repliesOf(it).find((x) => x.id === replyId);
    const s = r ? null : arr(it.sentReplies).find((x) => x.id === replyId);
    if (!r && !s) return;
    const folded = !foldedOf(r || s, !r);
    st.replyFold.set(replyId, folded);
    paintReplies(it);
    const card = [...el.replies.querySelectorAll('[data-reply]')].find((c) => c.dataset.reply === replyId);
    card?.querySelector('.mt-reply-fold')?.focus();
    // 본문을 펴 둔 채 접었던 카드를 다시 펴면 본문도 다시 채운다.
    if (folded || !st.openBodies.has(replyId)) return;
    try {
      await bodiesOf(it.id);
    } catch (e) {
      fail('본문 읽기', e);
    }
    if (st.itemId === it.id) paintReplies(itemOf(it.id) || it);
  }

  async function downloadAtt(btn, messageId, attachmentId) {
    const itemId = st.itemId;
    btn.disabled = true;
    try {
      const f = (await filesOf(itemId)).find((x) => x.messageId === messageId && x.attachmentId === attachmentId);
      if (!f) {
        setMsg('이 첨부는 확장에 저장되지 않았습니다 — 새로고침하거나, 큰 파일이면 서버에 저장을 쓰세요.', 'error');
        return;
      }
      await save({ name: f.name, bytes: f.bytes, mime: f.contentType }, itemId);
      flash(btn.querySelector('.mt-button-label') || btn, '내려받음 ✓');
    } catch (e) {
      fail('첨부 내려받기', e);
    } finally {
      btn.disabled = false;
    }
  }

  /**
   * 첨부 하나를 미리 본다(보낸 메일·회신 같이) — 금고에 받아 둔 바이트를 저장하지 않고 덮개에. ZIP 이면 안의 파일을(두 겹까지, 합본과 같은 셈) 차례로.
   * messageId 는 회신 id, 보낸 메일의 첨부면 항목 id.
   */
  function previewAtt(btn, messageId, attachmentId) {
    const it = itemOf(st.itemId);
    if (!it) return;
    const own = messageId === it.id;
    const r = own ? null : arr(it.replies).find((x) => x.id === messageId);
    const a = arr(own ? it.attachments : r?.attachments).find((x) => x.id === attachmentId);
    const itemId = it.id;
    const again = () => (btn.isConnected ? btn : [...host.querySelectorAll('.mt-att')].find((li) => li.dataset.msg === messageId && li.dataset.att === attachmentId)?.querySelector('[data-act="preview"]') || null);
    preview.open({
      owner: itemId, title: a?.name || '첨부', sub: own ? '보낸 메일 첨부' : `받은 회신 첨부 · ${shortName(r?.from?.name, r?.from?.address) || ''}`, trigger: again,
      load: async () => {
        const f = (await filesOf(itemId)).find((x) => x.messageId === messageId && x.attachmentId === attachmentId);
        if (!f) return { notes: ['이 첨부는 확장에 저장되지 않았습니다 — 새로고침하거나, 큰 파일이면 서버에 저장을 쓰세요.'] };
        if (previewKind(f.name) !== 'zip') return { groups: [{ files: [{ name: f.name, bytes: f.bytes }] }] };
        return { groups: [{ label: 'ZIP 안의 파일', files: await unpackFiles([{ name: f.name, bytes: f.bytes }]) }] };
      },
    });
  }

  /** 서버 PC 에 저장(sync.fetchServerCopy) — messageId 는 회신 id, 보낸 메일의 첨부면 항목 id. */
  async function serverCopy(btn, messageId, attachmentId) {
    const itemId = st.itemId;
    btn.disabled = true;
    btn.textContent = '저장 중…';
    try {
      const ret = await sync.fetchServerCopy(itemId, messageId, attachmentId);
      const path = typeof ret === 'string' ? ret : String(ret?.serverPath || ret?.file_path || ret?.path || '');
      st.paths[`${messageId}\u0001${attachmentId}`] = path || '(경로를 받지 못함)';
      absorb(null);
      paint();
      setMsg(path ? `서버 PC 에 저장했습니다: ${path}` : '서버에 저장했지만 경로를 받지 못했습니다.');
      log('mail', true, `메일 첨부 서버 저장${path ? `: ${path}` : ''}`, { itemId, messageId, attachmentId });
    } catch (e) {
      fail('서버에 저장', e);
      if (btn.isConnected) {
        btn.disabled = false;
        btn.textContent = '서버에 저장';
      }
    }
  }

  async function copyPath(btn, path) {
    let ok = false;
    try { ok = await copyText(path); } catch { ok = false; }
    flash(btn, ok ? '복사됨 ✓' : '복사 실패', ok ? 1800 : 4000);
  }

  function openUrl(url) {
    const safe = safeUrl(url);
    if (!safe) return;
    try {
      Promise.resolve(openTab(safe)).catch((e) => fail('새 탭 열기', e));
    } catch (e) {
      fail('새 탭 열기', e);
    }
  }

  /**
   * 인증 글자·알림 줄의 인증 허용+수신(2026-12-19 사용자 지정: "이거 수신대기 인 경우 인증누르면 인증+수신이 되도록 해줘" · "사이드 패널에서는 가능하지?") —
   * 금고에 받아 둔 알림 본문에서 [인증 허용+수신] 링크(block.js acceptLink — 메일 보안 서버의 것만)를 찾아 새 탭으로 연다. 알림 메일에서 그 단추를 누른 것과 같아
   * 메일 보안이 보낸 사람을 인증 허용 필터에 올리고 붙잡힌 메일을 받은 편지함으로 보내며, 결과는 그 탭에 뜬다. 장부는 고치지 않는다 — 잠시 뒤(heldRefreshMs) 새로고침이
   * 원 메일을 회신으로 이어 알림이 풀린다(heldOpen). 본문·링크가 없거나 인증 만료 시간이 지났으면 그 까닭을 알리고 전처럼 Outlook 에서 알림 메일(data-url)을 연다.
   */
  async function acceptHeld(btn) {
    const id = btn.dataset.reply;
    if (!id || btn.disabled) return;
    const owner = items().find((it) => arr(it.replies).some((r) => r?.id === id && r.via === 'block'));
    btn.disabled = true;
    let link = null;
    let unread = false;
    try {
      const body = owner ? arr(await sync.bodies(owner.id)).find((b) => b?.messageId === id) : null;
      link = body ? acceptLink(body) : null;
    } catch {
      unread = true;
    } finally {
      if (btn.isConnected) btn.disabled = false;
    }
    const expired = !!link?.expires && Date.parse(link.expires) <= now();
    if (link && !expired) {
      try {
        Promise.resolve(openTab(link.url)).catch((e) => fail('새 탭 열기', e));
      } catch (e) {
        fail('새 탭 열기', e);
        return;
      }
      setMsg('메일 보안에 인증 허용+수신을 보냈습니다 — 새 탭에서 결과를 확인하세요. 원 메일이 받은 편지함에 오면 잠시 뒤 새로고침이 회신으로 잇습니다.');
      log('mail', true, `메일 보안 인증 허용+수신: ${owner.subject || '(제목 없음)'}`);
      refreshAfterAccept();
      return;
    }
    const why = expired ? `인증 만료 시간(${fmtTime(link.expires)})이 지났습니다`
      : unread ? '알림 본문을 읽지 못했습니다' : '알림 본문에서 [인증 허용+수신] 링크를 찾지 못했습니다';
    const url = safeUrl(btn.dataset.url);
    setMsg(`${why} — ${url ? 'Outlook에서 알림 메일을 엽니다' : 'Outlook에서 block@krs.co.kr 의 알림 메일을 찾아 [수신]을 눌러 주세요'}`, 'error');
    if (url) openUrl(url);
  }

  function refreshAfterAccept() {
    clearTimeout(st.heldTimer);
    st.heldTimer = setTimeout(() => {
      st.heldTimer = null;
      if (st.shown) refresh({ why: '인증 허용+수신 뒤' });
    }, heldRefreshMs);
  }

  /* ---------------------------------------------------------- 조작(받을 곳 · 회신) */

  /** sync 의 조작 하나 — 누른 버튼을 잠그고, 끝나면 장부를 다시 잡아 그린다. */
  async function act(btn, what, fn, okText = '') {
    if (btn) btn.disabled = true;
    try {
      const ret = await fn();
      absorb(ret);
      paint();
      if (okText) {
        setMsg(okText);
        log('mail', true, okText);
      }
      return ret;
    } catch (e) {
      fail(what, e);
      return undefined;
    } finally {
      if (btn?.isConnected) btn.disabled = false;
    }
  }

  function onExpectClick(e) {
    const accept = closest(e, '[data-act="accept"]');
    if (accept) { acceptHeld(accept); return; }
    const web = closest(e, '[data-act="web"]');
    if (web) { openUrl(web.dataset.url); return; }
    const b = closest(e, '[data-act="expect"]');
    const row = b?.closest('tr[data-key]');
    if (!b || !row) return;
    const it = itemOf(st.itemId);
    if (!it) return;
    const key = row.dataset.key;
    const state = b.dataset.state;
    if (!EXPECT_STATES.includes(state) && state !== 'auto') return;
    const said = state === 'auto' ? '회신대로 셉니다' : `${STATE_TEXT[state]}(손으로)`;
    act(b, '받을 곳 상태 바꾸기', () => sync.expect(it.id, key, state), `받을 곳 ${labelOfKey(it, key)}: ${said}`);
  }

  /** 받을 곳 더하기 — 틀린 주소는 제외하고 맞는 주소를 넣는다(match.js addExpect). 활동 로그에 주소를 남기지 않는다. */
  async function onExpectAdd(e) {
    e.preventDefault();
    const it = itemOf(st.itemId);
    if (!it || el.expectAdd.querySelector('button').disabled) return;
    const address = (/[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/.exec(el.expectAddr.value) || [''])[0].toLowerCase();
    const bad = !address ? '추가할 메일 주소를 넣어 주세요.' : (it.expect || []).some((x) => (x.addresses || []).includes(address)) ? '이미 받을 곳에 있는 주소입니다.' : '';
    if (bad) {
      setMsg(bad, 'error');
      el.expectAddr.focus();
      return;
    }
    const ret = await act(el.expectAdd.querySelector('button'), '받을 곳 추가', () => sync.addExpect(it.id, address), '받을 곳을 추가했습니다 — 새로고침하면 이 메일을 보낸 때부터 회신을 찾습니다');
    if (ret && st.itemId === it.id) el.expectAddr.value = '';
  }

  function onRepliesClick(e) {
    const b = closest(e, '[data-act]');
    if (!b) {
      // 접힌 카드는 머리 줄 어디를 눌러도 펼친다(펼친 카드는 접기 단추로만 접는다 — 주소를 고르다 접히지 않게).
      const top = closest(e, '.mt-reply.folded .mt-reply-top');
      const card = top?.closest('[data-reply]');
      if (card && el.replies.contains(card) && !closest(e, 'select, input, a')) toggleFold(card.dataset.reply);
      return;
    }
    if (!el.replies.contains(b)) return;
    const card = b.closest('[data-reply]');
    const rid = card?.dataset.reply;
    const it = itemOf(st.itemId);
    if (!it || !rid) return;
    if (b.closest('.mt-att')) {
      onAttClick(b);
      return;
    }
    // 수락·거부·연결한 카드는 보이던 모양 그대로 둔다 — 확인 필요라 펼쳐 둔 지난 회신이 누르자마자 접히지 않게(처음 모양 규칙은 사람이 손대지 않은 카드에만).
    if (['review', 'link'].includes(b.dataset.act) && !st.replyFold.has(rid)) {
      const r = repliesOf(it).find((x) => x.id === rid);
      if (r) st.replyFold.set(rid, foldedOf(r));
    }
    switch (b.dataset.act) {
      case 'review': {
        const state = b.dataset.state;
        if (state !== 'accepted' && state !== 'rejected') break;
        const on = state === 'accepted';
        act(b, on ? '회신 수락' : '회신 거부', () => sync.review(it.id, rid, state), on ? '회신을 수락했습니다 — 받을 곳을 완료로 셉니다' : '회신을 거부했습니다 — 받을 곳은 다시 기다립니다')
          .then((ret) => { if (on && ret) linksAfterAccept(it.id, rid); });
        break;
      }
      case 'judge': judge.run(it.id, [rid], true); break;
      case 'link': {
        const key = card.querySelector('.mt-link-key')?.value;
        if (key) {
          act(b, '회신 연결', () => sync.link(it.id, rid, key), `회신을 ${labelOfKey(it, key)} 에 이어 수락했습니다`)
            .then((ret) => { if (ret) linksAfterAccept(it.id, rid); });
        }
        break;
      }
      case 'body': toggleReplyBody(rid); break;
      case 'fold': toggleFold(rid); break;
      case 'web': openUrl(b.dataset.url); break;
      case 'accept': acceptHeld(b); break;
      default: break;
    }
  }

  /** 첨부 줄의 단추(보낸 메일·회신 같이) — 미리보기 · 내려받기 · 서버에 저장 · 경로 복사. */
  function onAttClick(b) {
    const li = b.closest('.mt-att');
    if (!li || !itemOf(st.itemId)) return;
    if (b.dataset.act === 'preview') previewAtt(b, li.dataset.msg, li.dataset.att);
    else if (b.dataset.act === 'dl') downloadAtt(b, li.dataset.msg, li.dataset.att);
    else if (b.dataset.act === 'server') serverCopy(b, li.dataset.msg, li.dataset.att);
    else if (b.dataset.act === 'copy-path') copyPath(b, b.dataset.path || '');
  }

  /* ---------------------------------------------------------- 본문 링크(받지 못한 링크의 줄 — 서류 줄·받을 것 줄·받은 회신 카드, links.js linkFailLine) */

  /** 링크 열기 — 사람이 새 탭에서 받는다. http·https 의 바깥 주소만(links.js linkUrl). 활동 로그에 주소를 남기지 않는다. */
  function openLink(url) {
    const safe = linkUrl(url);
    if (!safe) { setMsg('열 수 없는 링크입니다.', 'error'); return; }
    try {
      Promise.resolve(openTab(safe)).catch((e) => fail('링크 열기', e));
    } catch (e) {
      fail('링크 열기', e);
    }
  }

  /** 다시 받기 — 사이트 접근 권한을 묻고(누른 때 — 사용자 동작 안에서 먼저) 그 링크를 다시 받는다(sync.fetchLinks). */
  async function retryLink(btn, replyId, url) {
    const it = itemOf(st.itemId);
    if (!it || !replyId || !url) return;
    btn.disabled = true;
    let granted = true;
    if (typeof grantLink === 'function') {
      try { granted = !!(await grantLink(url)); } catch { granted = false; }
    }
    if (!granted) {
      if (btn.isConnected) btn.disabled = false;
      setMsg('사이트 접근 권한을 받지 못해 링크를 받지 못했습니다 — 링크 열기로 받아 파일 넣기로 넣으세요.', 'error');
      log('mail', false, '본문 링크 다시 받기: 사이트 접근 권한 없음');
      return;
    }
    btn.textContent = '받는 중…';
    try {
      const r = await sync.fetchLinks(it.id, replyId, [url]);
      st.cache = null;
      absorb(null);
      paint();
      if (num(r?.saved)) {
        setMsg(`링크에서 파일 ${num(r.saved)}개를 받았습니다 — 서류 검사에 넣습니다.`);
        log('mail', true, '본문 링크 다시 받기', { saved: num(r.saved) });
      } else if (!num(r?.failed)) {
        setMsg('다시 받을 링크가 없습니다 — 거부했거나 완료한 회신, 또는 이미 받은 링크입니다.');
      } else {
        setMsg(`링크를 받지 못했습니다 — ${linkWhyText(r?.why)}. 링크 열기로 받아 파일 넣기로 넣으세요.`, 'error');
        log('mail', false, '본문 링크 다시 받기 실패', { why: String(r?.why || '') });
      }
    } catch (e) {
      fail('링크 다시 받기', e);
    } finally {
      if (btn.isConnected) { btn.disabled = false; btn.textContent = '다시 받기'; }
    }
  }

  /** 파일 넣기 — 사람이 링크를 열어 받은 파일을 그 회신의 첨부로(sync.putLinkFile — 열지 않고 이름·바이트만). */
  async function putLinkFile(input) {
    const it = itemOf(st.itemId);
    const file = input.files?.[0];
    const replyId = input.dataset.reply;
    if (!it || !file || !replyId) return;
    input.disabled = true;
    try {
      if (file.size > LINK_MAX_BYTES) throw new Error(`파일이 너무 큽니다(${LINK_MAX_BYTES / (1024 * 1024)}MB 넘음)`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      await sync.putLinkFile(it.id, replyId, { url: input.dataset.url || '', name: file.name, bytes, contentType: file.type || '' });
      st.cache = null;
      absorb(null);
      paint();
      setMsg(`받은 파일을 넣었습니다: ${file.name} — 서류 검사에 넣습니다.`);
      log('mail', true, '본문 링크 파일 넣기', { size: bytes.byteLength });
    } catch (e) {
      fail('파일 넣기', e);
    } finally {
      if (input.isConnected) { input.disabled = false; input.value = ''; }
    }
  }

  /**
   * 회신을 수락(연결)한 직후 그 회신 본문의 링크를 받는다 — 링크는 수락한 회신에서만 받으므로(sync.js linkSource, fable·astra 와 정함 2026-12-18) 다음 새로고침을 기다리지 않게.
   * 묻지 않는다(이미 권한이 있는 사이트만 — 없으면 '권한 없음' 줄). 기다리지 않고 끝나면 다시 그린다. 받을 링크가 없으면 아무 말도 하지 않는다.
   */
  function linksAfterAccept(itemId, replyId) {
    if (typeof sync.fetchLinks !== 'function') return;
    Promise.resolve(sync.fetchLinks(itemId, replyId)).then((r) => {
      const saved = num(r?.saved), failed = num(r?.failed), held = num(r?.held);
      if (!saved && !failed && !held) return;
      st.cache = null;
      absorb(null);
      paint();
      setMsg([saved ? `링크에서 받은 파일 ${saved}개` : '', failed ? `받지 못한 링크 ${failed}개` : '', held ? `받지 않은 대용량 첨부 링크 ${held}개` : ''].filter(Boolean).join(' · ')
        + ' — 수락한 회신의 본문 링크', failed || held ? 'error' : '');
      log('mail', !failed, '수락한 회신의 본문 링크', { saved, failed, held });
    }).catch((e) => fail('본문 링크 받기', e));
  }

  function onLinkClick(e) {
    const b = closest(e, '[data-link-act]');
    if (!b) return;
    if (b.dataset.linkAct === 'open') openLink(b.dataset.url);
    else if (b.dataset.linkAct === 'get' && !b.disabled) retryLink(b, b.dataset.reply, b.dataset.url);
  }
  function onLinkPut(e) {
    const input = e.target?.closest?.('[data-link-put]');
    if (input) putLinkFile(input);
  }

  /* ---------------------------------------------------------- 병합 · zip · 지우기 */

  async function runMerge() {
    const it = itemOf(st.itemId);
    const { tpl, kind } = curTemplate(it);
    if (!it || !tpl || st.merging) return;
    const picks = mergeSources(it, kind).filter((s) => s.ok && !st.mergeOff.has(s.key)).map((s) => ({ messageId: s.r.id, attachmentId: s.a.id }));
    if (!picks.length) {
      setMsg('합칠 회신 첨부를 고르세요.', 'error');
      return;
    }
    const hdr = el.mergeHdr.value;
    const options = kind === 'xlsx'
      ? { headerRows: hdr === 'auto' ? 'auto' : Math.max(1, Number(hdr) || 1) }
      : { mode: el.mergeMode.value === 'rows' ? 'rows' : 'stack' };
    st.merging = true;
    el.mergeGo.disabled = true;
    el.merge.setAttribute('aria-busy', 'true');
    reportLines([`회신 ${picks.length}개를 합치는 중…`]);
    try {
      const out = await sync.mergeFiles(it.id, { templateAttachmentId: tpl.attachmentId, picks, options });
      await save({ name: out?.name || `${safeBase(it.subject)}_병합.${kind}`, bytes: out?.bytes, mime: out?.mime }, it.id);
      const r = out?.report || {};
      const skipped = arr(r.skipped);
      const warnings = arr(r.warnings);
      reportLines([
        `${out?.name || '병합 파일'} — 회신 ${num(r.merged)}건을 합쳤습니다${r.rows != null ? ` · ${num(r.rows)}행` : ''}`,
        ...skipped.map((s) => `건너뜀: ${srcLabel(s?.source)} — ${s?.reason || '까닭 모름'}`),
        ...warnings.map((w) => `주의: ${w}`),
      ]);
      log('mail', true, `양식 병합: ${out?.name || ''} — 회신 ${num(r.merged)}건`, { merged: num(r.merged), rows: r.rows ?? null, skipped: skipped.length, warnings: warnings.length });
    } catch (e) {
      const info = fail('양식 병합', e);
      reportLines([`병합 실패: ${msgOf(info)}`]);
    } finally {
      st.merging = false;
      el.merge.removeAttribute('aria-busy');
      if (st.itemId === it.id) paintMerge(itemOf(it.id) || it);
    }
  }

  function reportLines(lines) {
    el.mergeReport.replaceChildren(...lines.map((text) => {
      const p = doc.createElement('p');
      p.textContent = text;
      return p;
    }));
  }

  /**
   * 본문(글자)·첨부를 메일마다 폴더로 묶은 zip — 보낸 메일은 00, 회신은 받은 차례로 01·02 …, 맨 위에 요약.txt 와 메일ID.json
   * (메일 ID·첨부 ID — 서버에서 본문·첨부를 다시 받을 때 쓴다. 2026-10-15 사용자 지정 "내용이나 첨부 파일 다운받을 수 있는 id도 같이 다운받게").
   */
  async function allZip() {
    const it = itemOf(st.itemId);
    if (!it) return;
    el.allZip.disabled = true;
    try {
      const [bodies, files] = await Promise.all([bodiesOf(it.id), filesOf(it.id)]);
      const z = await zipInput(it.id, files);
      const entries = [...zipEntries(it, bodies, z.files, { mcpUrl: settingsOf().mcpUrl, at: now() }), ...z.extra];
      const bytes = buildZip(entries, { date: new Date(now()) });
      const name = `${safeBase(it.subject)}_메일_${ymd(now())}.zip`;
      await save({ name, bytes, mime: MIME_ZIP }, it.id);
      const text = `${name} — 본문 ${bodies.length}개 · 첨부 ${files.length}개${z.note}`;
      setMsg(text);
      log('mail', true, `메일 zip 저장: ${text}`, { itemId: it.id });
      flash(el.allZip.querySelector('.mt-button-label') || el.allZip, '저장함 ✓');
    } catch (e) {
      fail('zip 만들기', e);
    } finally {
      el.allZip.disabled = false;
    }
  }

  /** 완료할 때 지운 본문·첨부만 Outlook에서 다시 받는다. 묶음 안의 실패는 따로 세고 나머지는 계속한다. */
  async function restore(unit) {
    if (unit.some(busyFiles)) return;
    unit = unit.filter(canRestore);
    if (!unit.length) return;
    setFileOp(unit, 'restore');
    const sum = { bodies: 0, files: 0, missingBodies: 0, missingFiles: 0, links: 0 };
    const errors = [];
    let readFailed = false;
    try {
      for (const [i, it] of unit.entries()) {
        setMsg(`Outlook에서 본문·첨부를 다시 불러오는 중… ${i + 1}/${unit.length}통`);
        try {
          const r = await sync.restore(it.id);
          absorb(r.item);
          for (const k of Object.keys(sum)) sum[k] += num(r[k]);
          if (st.cache?.itemId === it.id) st.cache = null;
          if (st.itemId === it.id && (st.sentOpen || st.openBodies.size)) {
            try { await bodiesOf(it.id); }
            catch {
              if (st.itemId === it.id) {
                st.sentOpen = false;
                st.openBodies.clear();
                readFailed = true;
              }
            }
          }
        } catch (e) {
          absorb(null);
          const info = errInfo(e);
          connFromError(info);
          errors.push(info);
        }
      }
      const retry = !!(errors.length || sum.missingBodies || sum.missingFiles);
      const parts = [];
      if (sum.bodies || sum.files) parts.push(`본문 ${sum.bodies}통 · 첨부 ${sum.files}개를 다시 불러왔습니다.`);
      if (sum.missingBodies || sum.missingFiles) parts.push(`본문 ${sum.missingBodies}통 · 첨부 ${sum.missingFiles}개를 받지 못했습니다.`);
      if (errors.length) parts.push(`${errors.length}통 불러오기 실패 — ${msgOf(errors[0])}`);
      if (sum.links) parts.push(`외부 링크나 직접 넣은 파일 ${sum.links}개는 Outlook에서 복구할 수 없습니다.`);
      if (retry) parts.push('Outlook 원본과 연결을 확인한 뒤 다시 불러오기를 눌러 주세요.');
      if (readFailed) parts.push('본문 표시를 갱신하지 못했습니다. 본문 보기를 다시 눌러 주세요.');
      setMsg(parts.join(' ') || '다시 받을 본문이나 첨부가 없습니다.', retry || readFailed ? 'error' : '');
      log('mail', !retry, `메일 다시 불러오기 — 본문 ${sum.bodies}통 · 첨부 ${sum.files}개`, { ...sum, failed: errors.length, items: unit.length });
    } finally {
      setFileOp(unit, null);
      paint();
    }
  }

  /** 등록 지우기 — 상세의 단추(기본)나 목록 줄의 지우기 단추(it·btn 을 받는다). 어느 쪽이든 두 번 눌러 확인한다. */
  async function removeItem(it = itemOf(st.itemId), btn = el.remove) {
    if (!it || busyFiles(it)) return;
    if (!confirmTwice(btn, '한 번 더 누르면 지웁니다')) return;
    setFileOp([it], 'remove');
    try {
      if (handoffAgent?.status([it.id])) await handoffAgent.cancel([it.id]);
      const ret = await sync.remove(it.id);
      preview.forget(it.id);
      docsTabs.forget(it.id);
      absorb(ret);
      // sync.book() 이 아직 옛 장부를 들고 있어도 지운 항목은 목록에서 뺀다.
      if (itemOf(it.id) && st.book) st.book = { ...st.book, items: st.book.items.filter((x) => x.id !== it.id) };
      st.view = 'list';
      st.itemId = null;
      st.cache = null;
      paint();
      setMsg(`등록을 지웠습니다: ${it.subject || '(제목 없음)'}`);
      log('mail', true, `메일 등록 지움: ${it.subject || ''}`, { id: it.id });
    } catch (e) {
      fail('등록 지우기', e);
    } finally {
      setFileOp([it], null);
    }
  }

  /**
   * 완료 — 이 메일(묶음이면 위원별 메일 모두)에서 받고 만든 파일을 지우고 추적을 끝낸다(2026-12-16 사용자 지정: "'완료' 하면 다운받고 생성한 모든 파일을 삭제하도록 해줘").
   * 지우는 것: 금고의 본문·첨부, 합본 PDF, 메일 탭에서 다운로드 폴더에 저장한 파일, 이어진 자문 카드의 파일(같은 카드의 다른 메일이 진행 중이면 남긴다).
   * 두 번 눌러 확인하고, 검사·합치기·카드 작업 중이면 아무것도 지우지 않는다. 서류 검사로 저절로 완료가 될 때는 부르지 않는다.
   */
  async function complete(unit, btn, cleanOnly = false) {
    if (unit.some(busyFiles)) return;
    unit = unit.filter((it) => cleanOnly ? canClean(it) : !isFinished(it));
    if (!unit.length) return;
    const left = unit.reduce((n, it) => { const shown = shownStates(it); return n + (it.expect || []).filter((e) => !['done', 'excluded'].includes(shown.get(e.key))).length; }, 0);
    if (!confirmTwice(btn, cleanOnly ? '한 번 더 누르면 다시 받은 파일을 지웁니다' : `${left ? `미완료 ${left}곳 · ` : ''}한 번 더 누르면 파일을 지웁니다`)) return;
    if (st.merging || unit.some((it) => consult.busy(it.id) || asks.busy(it.id) || judge.busy(it.id) || handoffView?.busy(it.id))) {
      setMsg('서류 확인·합치기·송부가 끝난 뒤 완료를 눌러 주세요.', 'error');
      return;
    }
    setFileOp(unit, 'complete');
    const sum = { files: 0, bundles: 0, downloads: 0, card: 0 };
    const notes = [];
    try {
      const ids = new Set(unit.map((it) => it.id));
      if (handoffAgent?.status([...ids])) await handoffAgent.cancel([...ids]);
      const asked = (list) => list.filter((it) => it.consult).map(liveAssignments);
      // 카드가 작업 중이면 던진다 — 다른 것을 지우기 전에 먼저.
      if (!cleanOnly && clearConsultFiles && unit.some((it) => it.consult)) {
        const card = await clearConsultFiles(asked(unit), asked(items().filter((it) => !it.closed && !ids.has(it.id))));
        sum.card = num(card?.files);
        if (card?.waiting) notes.push(`같은 자문의 메일 ${card.waiting}통이 진행 중이라 자문 카드의 파일은 남겼습니다`);
        if (card?.unmatched) notes.push('이어진 자문 카드를 정확히 찾지 못해 카드의 파일은 그대로 두었습니다');
      }
      let lost = 0, kept = 0;
      for (const it of unit) {
        const got = it.downloads?.length ? await removeDownloads(it.downloads) : { removed: 0, left: [], lost: 0 };
        sum.downloads += got.removed;
        lost += got.lost;
        kept += got.left.length;
        const r = await sync.complete(it.id, { downloads: got.left });
        sum.files += num(r?.files);
        sum.bundles += consult.forget(it.id);
        // 미리보기에 쓰던 것(덮개·새 탭으로 넘긴 blob URL)과 서류 탭의 열쇠도 함께 버린다.
        preview.forget(it.id);
        docsTabs.forget(it.id);
        asks.forget(it.id);
        if (st.cache?.itemId === it.id) st.cache = null;
        if (st.itemId === it.id) {
          st.sentOpen = false;
          st.openBodies.clear();
        }
        absorb(null);
      }
      if (kept) notes.push(`다운로드 폴더의 파일 ${kept}개는 지우지 못했습니다(열려 있으면 닫고 직접 지워 주세요)`);
      if (lost) notes.push(`다운로드 기록이 없어 찾지 못한 파일 ${lost}개는 직접 지워 주세요`);
      const paths = unit.flatMap((it) => [it, ...(it.replies || [])]).flatMap((x) => x.attachments || []).filter((a) => a.serverPath);
      if (paths.length) notes.push(`서버에 저장한 파일 ${paths.length}개는 남아 있습니다`);
      const parts = [['받은 첨부', sum.files], ['합본', sum.bundles], ['다운로드 파일', sum.downloads], ['자문 카드 파일', sum.card]].filter(([, n]) => n).map(([k, n]) => `${k} ${n}개`);
      setMsg([`${cleanOnly ? '파일을 정리했습니다' : '완료했습니다'} — ${parts.length ? `${parts.join(' · ')}를 지웠습니다` : '지울 파일이 없었습니다'}`, ...notes].join('. '));
      log('mail', true, `메일 ${cleanOnly ? '파일 정리' : '완료'}: ${unit[0].subject || ''} — ${parts.join(' · ') || '지운 파일 없음'}`, { ids: [...ids], ...sum, kept, lost });
    } catch (e) {
      absorb(null);
      fail(cleanOnly ? '파일 정리' : '완료', e);
    } finally {
      setFileOp(unit, null);
      paint();
    }
  }

  /** 위원별로 따로 보낸 메일 묶음의 등록을 모두 지운다 — 목록 카드의 지우기(두 번 눌러 확인). 하나를 못 지우면 거기서 멈추고 까닭을 말한다. */
  async function removeBatch(batch, btn) {
    const unit = items().filter((x) => x.consult?.batch === batch);
    if (!unit.length || unit.some(busyFiles) || !confirmTwice(btn, '한 번 더 누르면 지웁니다')) return;
    setFileOp(unit, 'remove');
    let gone = 0;
    try {
      const ids = unit.map(it => it.id);
      if (handoffAgent?.status(ids)) await handoffAgent.cancel(ids);
      for (const it of unit) {
        absorb(await sync.remove(it.id));
        if (itemOf(it.id) && st.book) st.book = { ...st.book, items: st.book.items.filter((x) => x.id !== it.id) };
        gone++;
      }
      setMsg(`등록을 지웠습니다: ${unit[0].subject || '(제목 없음)'} — 위원별 ${gone}통`);
      log('mail', true, `메일 등록 지움: ${unit[0].subject || ''} — 위원별 ${gone}통`, { ids: unit.map((x) => x.id) });
    } catch (e) {
      fail('등록 지우기', e);
    } finally {
      setFileOp(unit, null);
      paint();
    }
  }

  const armed = new Map();
  /** 처음 누르면 글이 바뀌고(confirmMs 동안), 그 안에 다시 누르면 true — 글은 그때 되돌린다. */
  function confirmTwice(btn, text) {
    if (armed.has(btn)) {
      disarm(btn);
      return true;
    }
    const was = btn.textContent;
    btn.textContent = text;
    btn.classList.add('armed');
    armed.set(btn, { was, timer: setTimeout(() => disarm(btn), confirmMs) });
    return false;
  }
  function disarm(btn) {
    const a = armed.get(btn);
    if (!a) return;
    clearTimeout(a.timer);
    armed.delete(btn);
    btn.textContent = a.was;
    btn.classList.remove('armed');
  }

  /* ---------------------------------------------------------- 등록 대화 */

  function setDayOptions(select, days) {
    const list = [...new Set([...DAY_CHOICES, days].filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
    select.innerHTML = list.map((n) => `<option value="${n}">${n}일</option>`).join('');
    select.value = String(days);
  }

  const openReg = () => openRegAs('register', null);
  /**
   * 메일 더하기 — 보낸 메일 등록 칸을 같은 자리에서 다시 쓴다(같은 목록·검색·기간, 2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고").
   * unit 은 대상 항목들 — 상세면 그 메일 하나, 위원별 자문 묶음 카드면 묶음 모두(받는 사람에 든 위원의 메일에만 더한다 — fable·astra 와 정함).
   */
  const openAttach = (unit) => openRegAs('attach', { ids: unit.map((it) => it.id), batch: unit.length > 1 ? unit[0].consult?.batch || '' : '', subject: unit[0]?.subject || '(제목 없음)' });

  async function openRegAs(mode, target) {
    if (mode === 'register' && st.view === 'detail') back();
    closeEdit();
    const same = st.reg.open && st.reg.mode === mode && (st.reg.target?.ids || []).join('\u0001') === (target?.ids || []).join('\u0001');
    if (same) {
      el.regQ.focus?.();
      return;
    }
    st.reg.open = true;
    st.reg.mode = mode;
    st.reg.target = target;
    st.reg.seq++;
    st.reg.list = [];
    st.reg.picked = new Set();
    st.reg.outcome = new Map();
    st.reg.q = '';
    el.regQ.value = '';
    paintRegHead();
    el.reg.classList.remove('hidden');
    el.register.setAttribute('aria-expanded', String(mode === 'register'));
    el.reg.scrollIntoView?.({ block: 'nearest' });
    // 초점이 누른 단추에 남으면 Esc 로 닫히지 않는다 — 목록을 읽기 전에 칸 안으로 옮긴다.
    el.regQ.focus?.();
    const days = Number(settingsOf().sentDays) || 30;
    setDayOptions(el.regDays, days);
    await loadSent(days);
  }

  /** 등록 칸의 제목·안내 — 보낸 메일 등록 / 메일 더하기 — 제목. */
  function paintRegHead() {
    const attach = st.reg.mode === 'attach';
    el.regTitle.textContent = attach ? `메일 더하기 — ${clip(st.reg.target.subject, 48)}` : '보낸 메일 등록';
    el.reg.setAttribute('aria-label', attach ? '메일 더하기' : '보낸 메일 등록');
    el.regHint.classList.toggle('hidden', !attach);
    el.regHint.textContent = !attach ? ''
      : st.reg.target.ids.length > 1
        ? '같은 자문으로 뒤에 보낸 메일(정정·독촉·추가 안내)을 고르면 받는 사람에 든 위원의 메일에 더합니다. 그 메일에 온 회신도 그 위원의 회신으로 셉니다.'
        : '같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)을 이 항목에 더합니다. 그 메일에 온 회신도 이 항목의 받을 곳으로 셉니다. 따로 등록된 메일이면 그 등록을 이리로 옮깁니다.';
    el.regQ.placeholder = attach ? '더할 메일의 제목 또는 받는 사람 검색' : '받는 사람 주소 또는 메일 제목 검색';
  }

  function closeReg() {
    if (!st.reg.open) return;
    st.reg.open = false;
    st.reg.mode = 'register';
    st.reg.target = null;
    st.reg.seq++;
    st.reg.list = [];
    st.reg.picked = new Set();
    st.reg.outcome = new Map();
    el.reg.classList.add('hidden');
    el.reg.setAttribute('aria-busy', 'false');
    el.register.setAttribute('aria-expanded', 'false');
    el.regList.innerHTML = '';
    setRegMsg('');
  }

  async function loadSent(days) {
    const seq = ++st.reg.seq;
    st.reg.loading = true;
    el.reg.setAttribute('aria-busy', 'true');
    el.regList.innerHTML = '';
    setRegMsg(`최근 ${days}일 동안 보낸 메일을 불러오는 중…`);
    paintRegGo();
    try {
      const list = await sync.listSent({ days });
      if (seq !== st.reg.seq) return;
      st.reg.list = arr(list);
      setRegMsg(st.reg.list.length ? '' : `최근 ${days}일 동안 보낸 메일이 없습니다.`);
    } catch (e) {
      if (seq !== st.reg.seq) return;
      const info = fail('보낸 메일 불러오기', e);
      setRegMsg(`불러오지 못했습니다: ${msgOf(info)}`, 'error');
    } finally {
      if (seq === st.reg.seq) {
        st.reg.loading = false;
        el.reg.setAttribute('aria-busy', String(st.reg.busy));
        paintRegList();
      }
    }
  }

  function paintRegList() {
    const attach = st.reg.mode === 'attach';
    const unit = attach ? st.reg.target.ids.map(itemOf).filter(Boolean) : [];
    if (attach && !unit.length) { closeReg(); return; }
    const have = new Set(items().map((x) => x.id));
    // 다른 항목에 더한 메일(followups)도 이미 추적 중이다 — 따로 등록하지 않는다.
    const attachedTo = new Map(items().flatMap((x) => (x.followups || []).map((f) => [f.id, x.id])));
    const needle = st.reg.q.trim().toLowerCase();
    const recipients = m => arr(m.to).map(a => a.address).filter(Boolean).join(', ');
    let rows = st.reg.list.filter((m) => !needle || `${m.subject || ''}\n${recipients(m)}\n${m.preview || ''}`.toLowerCase().includes(needle));
    // 메일 더하기 — 원 메일보다 뒤에 보낸 것만, 받는 사람이 받을 곳과 겹치거나 제목이 닿는 것(match.js relatedOf)이 위로(같으면 최근 것부터 — 목록 차례 그대로).
    const rel = new Map();
    if (attach) {
      const own = new Set(unit.flatMap(mailIdsOf));
      const since = Math.min(...unit.map((it) => Date.parse(it.sentAt)).filter(Number.isFinite));
      rows = rows.filter((m) => !own.has(m.id) && !(Number.isFinite(since) && Date.parse(m.receivedAt || m.sentAt) < since));
      for (const m of rows) rel.set(m.id, Math.max(0, ...unit.map((it) => relatedOf(m, it).score)));
      rows = [...rows].sort((a, b) => rel.get(b.id) - rel.get(a.id));
    }
    el.regList.innerHTML = rows.map((m) => {
      const owner = m.attachedTo || attachedTo.get(m.id) || '';
      const regItem = attach ? itemOf(m.id) : null;
      // 등록: 이미 등록했거나 다른 항목에 더한 메일은 고를 수 없다. 더하기: 다른 항목에 더한 메일·자문으로 등록된 메일은 고를 수 없고, 따로 등록된 일반 메일은 옮긴다.
      const done = attach ? !!owner || !!regItem?.consult : !!m.registered || have.has(m.id) || !!owner;
      // 이번 등록·더하기의 결과 — 건너뛴 것·실패한 것은 메일마다 까닭을 보인다(2026-12-17). 실패한 줄은 다시 고를 수 있다.
      const out = st.reg.outcome.get(m.id);
      const chip = out?.state === 'skipped' ? `<span class="mt-chip reg" title="${esc(out.why)}">건너뜀 · ${esc(out.why)}</span>`
        : out?.state === 'added' ? `<span class="mt-chip reg added">${attach ? '방금 더함' : '방금 등록됨'}</span>`
          : out?.state === 'failed' ? `<span class="mt-chip reg-fail">${attach ? '더하기 실패' : '등록 실패'}</span>`
            : owner ? `<span class="mt-chip reg" title="이미 추적 중인 항목에 더한 메일입니다">${unit.some((it) => it.id === owner) ? '이 항목에 더함' : '다른 항목에 더함'}</span>`
              : attach && regItem?.consult ? '<span class="mt-chip reg" title="자문 메일로 등록된 메일은 옮기지 않습니다">자문 등록</span>'
                : attach && regItem ? '<span class="mt-chip move" title="따로 등록된 이 메일의 등록(회신·본문·첨부)을 이 항목으로 옮깁니다 — 따로 등록된 항목은 남지 않습니다">따로 등록됨 · 옮깁니다</span>'
                  : done ? '<span class="mt-chip reg">등록됨</span>' : '';
      const related = rel.get(m.id) ? '<span class="mt-chip rel" title="받는 사람이 받을 곳과 겹치거나 제목이 닿는 메일">관련</span>' : '';
      return `<li class="mt-reg-row${done ? ' registered' : ''}${out?.state === 'failed' ? ' failed' : ''}"><label>`
        + `<input type="checkbox" value="${esc(m.id)}"${done ? ' disabled' : ''}${!done && st.reg.picked.has(m.id) ? ' checked' : ''} />`
        + '<span class="mt-reg-text"><span class="mt-reg-main">'
        + `<span class="mt-reg-subj">${esc(m.subject || '(제목 없음)')}</span>`
        + `<span class="mt-reg-date">${esc(fmtTime(m.receivedAt || m.sentAt))}</span>`
        + related + chip
        + '</span>'
        + (out?.state === 'failed' ? `<span class="mt-reg-why" role="note">${esc(out.why)}</span>` : '')
        + (recipients(m) ? `<span class="mt-reg-prev">${esc(recipients(m))}</span>` : '')
        + (m.preview ? `<span class="mt-reg-prev">${esc(clip(m.preview, 140))}</span>` : '')
        + '</span></label></li>';
    }).join('') || (st.reg.list.length && needle ? '<li class="hint mt-none">거른 결과가 없습니다.</li>'
      : attach && st.reg.list.length ? '<li class="hint mt-none">이 메일보다 뒤에 보낸 메일이 없습니다 — 기간을 늘려 보세요.</li>' : '');
    paintRegGo();
  }

  function paintRegGo() {
    const n = st.reg.picked.size;
    const verb = st.reg.mode === 'attach' ? '선택 더하기' : '선택 등록';
    el.regGo.disabled = !n || st.reg.busy || st.reg.loading;
    el.regGo.textContent = n ? `${verb} (${n})` : verb;
  }

  // 공문 탭의 발송 성공 또는 '메일 보내기 완료'에서 호출한다. 보낸 편지함만 확인하고 재발송하지 않는다.
  async function registerConsult(payload) {
    const result = await sync.registerConsult(payload);
    absorb(null);
    st.cache = null;
    if (result.error) connFromError(errInfo(result.error));
    log('mail', result.ok, result.ok ? '자문 메일 자동 등록' : result.pending ? '자문 메일 등록 대기' : '자문 메일 등록 실패');
    paint();
    if (st.reg.open) paintRegList();
    return result;
  }

  /**
   * 선택 등록 — sync.register 의 결과를 메일마다(등록됨 · 건너뜀 · 실패와 까닭) 등록 목록 줄에 보이고, 새로 등록한 것이 화면에서 분명히 보이게 한다
   * (2026-12-17 사용자 지정: "메일을 등록 했는데 무슨 반응이 없네"). 모두 되면 등록 칸을 닫고 — 한 건이면 그 메일 상세를 열어(자문이 아니면 받을 것 칸에 Claude 가
   * 받을 것 목록을 만드는 중·만들어 둔 목록이 보인다 — 2026-12-18, 고치는 칸은 펴지 않는다), 여러 건이면 목록에서 새 카드를 '새로 등록' 으로 강조하고 첫 카드로 옮긴다
   * (받을 것은 메일마다 저절로 만들어 카드에 받을 것 0/n — askview.js runAuto).
   * 건너뛰거나 실패한 것이 있으면 등록 칸을 열어 둔 채 줄마다 까닭을 보이고, 된 것은 목록에서 강조만 한다. 그 뒤 곧바로 한 번 새로고침한다.
   */
  async function doRegister() {
    if (st.reg.mode === 'attach') return doAttach();
    const ids = [...st.reg.picked];
    if (!ids.length || st.reg.busy) return;
    st.reg.busy = true;
    el.reg.setAttribute('aria-busy', 'true');
    paintRegGo();
    setRegMsg(`${ids.length}건 등록하는 중… 본문·첨부를 받아 둡니다.`);
    let fresh = [];
    let lead = '';
    try {
      // sync.register 는 던지지 않는다 — 통째 실패는 errors 와 error:{kind,message,authUrl?} 로, 메일마다의 실패는 failed:[{id,message}] 로 온다(칩도 그에 맞춘다).
      const r = (await sync.register(ids)) || {};
      const added = arr(r.added);
      const skipped = arr(r.skipped).map(String);
      const errors = arr(r.errors).map(errText);
      // warnings — 등록은 됐지만 알릴 것(서버가 바이트를 주지 않은 큰 첨부 따위). 오류가 아니라 흐린 한 줄로 보인다.
      const warnings = arr(r.warnings).map(errText);
      if (r.error) connFromError(errInfo(r.error));
      absorb(null);
      st.cache = null;
      const addedIds = added.map((a) => (a && typeof a === 'object' ? a.id : a)).filter(Boolean).map(String);
      const addedSet = new Set(addedIds);
      const failedBy = new Map(arr(r.failed).filter((f) => f && f.id).map((f) => [String(f.id), errText(f.message)]));
      st.reg.outcome = new Map(ids.map((id) => [id,
        addedSet.has(id) ? { state: 'added' }
          : skipped.includes(id) ? { state: 'skipped', why: '이미 등록된 메일' }
            : { state: 'failed', why: failedBy.get(id) || errors[0] || '등록되지 않았습니다' }]));
      st.reg.list = st.reg.list.map((m) => (addedSet.has(m.id) ? { ...m, registered: true } : m));
      st.reg.picked = new Set();
      const failedN = [...st.reg.outcome.values()].filter((o) => o.state === 'failed').length;
      const text = `등록 ${added.length} · 건너뜀 ${skipped.length}${errors.length ? ` · 오류 ${errors.length}: ${errors[0]}` : ''}`;
      log('mail', !errors.length, `메일 등록: ${text}`, { added: [...addedSet], skipped: skipped.length, errors, ...(warnings.length ? { warnings } : {}) });
      fresh = addedIds.filter((id) => itemOf(id));
      const first = itemOf(fresh[0]);
      lead = fresh.length ? `등록했습니다: ${first?.subject || '(제목 없음)'}${fresh.length > 1 ? ` 외 ${fresh.length - 1}건` : ''}${warnings.length ? ` — 주의: ${warnings.join(' · ')}` : ''}` : '';
      if (fresh.length && !skipped.length && !failedN && !errors.length) {
        closeReg();
        // 받을 것은 Claude 가 저절로 만들어 둔다(askview.js runAuto — 한 건이든 여러 건이든, 2026-12-18). 한 건이면 상세의 받을 것 칸에서 만드는 중·만든 목록이 보인다.
        if (fresh.length === 1) {
          openDetail(fresh[0]);
        } else {
          markFresh(fresh);
        }
        setMsg(lead);
      } else {
        setRegMsg(text, errors.length || failedN ? 'error' : '');
        if (warnings.length) {
          const note = doc.createElement('span');
          note.className = 'mt-note';
          note.textContent = `주의: ${warnings.join(' · ')}`;
          el.regMsg.append(note);
        }
        // 등록 칸의 까닭을 읽어야 하니 목록으로 옮기지는 않는다.
        if (fresh.length) {
          markFresh(fresh, { scroll: false });
          setMsg(lead);
        } else paint();
      }
    } catch (e) {
      const info = fail('메일 등록', e);
      setRegMsg(`등록하지 못했습니다: ${msgOf(info)}`, 'error');
    } finally {
      st.reg.busy = false;
      el.reg.setAttribute('aria-busy', String(st.reg.loading));
      if (st.reg.open) paintRegList();
    }
    // 새로 등록했으면 곧바로 한 번 찾는다 — 등록 전에 이미 와 있던 회신이 바로 이어지게. 알림 줄의 "등록했습니다" 는 남긴다(lead).
    if (fresh.length) await refresh({ force: false, why: '등록 뒤', lead });
  }

  /**
   * 선택 더하기(sync.addMail) — 고른 메일을 대상 항목(묶음이면 받는 사람에 든 위원의 메일)에 더한다. 메일마다 결과(더함 · 건너뜀 · 실패와 까닭)를 등록 칸의 줄에 보이고,
   * 모두 되면 칸을 닫고 알림 줄에 무엇을 어디에 더했는지 — 따로 등록돼 있던 것을 옮겼으면 그 수, 받을 곳이 아닌 받는 사람은 세지 않는다는 것(fable·astra 와 정함)까지 — 말한다.
   * 목록에서 더했으면 그 카드를 '메일 더함' 으로 강조한다. 그 뒤 곧바로 한 번 새로고침해 더한 메일에 이미 와 있던 회신을 잇는다. 기록에는 주소를 남기지 않는다.
   */
  async function doAttach() {
    const ids = [...st.reg.picked];
    const target = st.reg.target;
    if (!ids.length || st.reg.busy || !target) return;
    st.reg.busy = true;
    el.reg.setAttribute('aria-busy', 'true');
    paintRegGo();
    setRegMsg(`${ids.length}통 더하는 중… 본문·첨부를 받아 둡니다.`);
    let lead = '';
    try {
      const r = (await sync.addMail(target.ids, ids)) || {};
      if (r.error) connFromError(errInfo(r.error));
      absorb(null);
      st.cache = null;
      const attached = arr(r.attached);
      const ok = new Set(attached.map((x) => String(x.id)));
      const skipped = new Map(arr(r.skipped).filter((x) => x && x.id).map((x) => [String(x.id), errText(x.why)]));
      const failed = new Map(arr(r.failed).filter((x) => x && x.id).map((x) => [String(x.id), errText(x.message)]));
      const errors = arr(r.errors).map(errText);
      const warnings = arr(r.warnings).map(errText);
      st.reg.outcome = new Map(ids.map((id) => [id,
        ok.has(id) ? { state: 'added' }
          : skipped.has(id) ? { state: 'skipped', why: skipped.get(id) }
            : { state: 'failed', why: failed.get(id) || errors[0] || '더하지 못했습니다' }]));
      st.reg.picked = new Set();
      const bad = [...st.reg.outcome.values()].filter((o) => o.state === 'failed').length;
      const moved = arr(r.moved).length;
      const into = [...new Set(attached.flatMap((x) => arr(x.itemIds).map(String)))];
      const notCounted = num(r.notCounted);
      lead = attached.length ? [
        `메일을 더했습니다: ${attached[0].subject || '(제목 없음)'}${attached.length > 1 ? ` 외 ${attached.length - 1}통` : ''}${target.ids.length > 1 ? ` — 위원 ${into.length}명의 메일에` : ''}`,
        moved ? `따로 등록돼 있던 ${moved}건을 이 항목으로 옮겼습니다` : '',
        notCounted ? `받을 곳이 아닌 받는 사람 ${notCounted}명은 세지 않습니다 — 기다려야 하면 수신처별 회신의 '받을 곳 추가'로 더하세요` : '',
        warnings.length ? `주의: ${warnings.join(' · ')}` : '',
      ].filter(Boolean).join(' · ') : '';
      const text = `더함 ${attached.length} · 건너뜀 ${skipped.size}${bad || errors.length ? ` · 실패 ${bad || errors.length}${errors[0] ? `: ${errors[0]}` : ''}` : ''}`;
      log('mail', !bad && !errors.length, `메일 더하기: ${text}${moved ? ` · 옮김 ${moved}` : ''}`, { items: target.ids, added: [...ok], moved: arr(r.moved), skipped: skipped.size });
      if (attached.length && !skipped.size && !bad && !errors.length) {
        closeReg();
        if (st.view === 'list') markFresh(into, { text: '메일 더함' });
        else paint();
        setMsg(lead);
      } else {
        setRegMsg(text, bad || errors.length ? 'error' : '');
        if (lead) setMsg(lead);
        paint();
      }
    } catch (e) {
      const info = fail('메일 더하기', e);
      setRegMsg(`더하지 못했습니다: ${msgOf(info)}`, 'error');
    } finally {
      st.reg.busy = false;
      el.reg.setAttribute('aria-busy', String(st.reg.loading));
      if (st.reg.open) paintRegList();
    }
    if (lead) await refresh({ force: false, why: '메일 더한 뒤', lead });
  }

  /* ---------------------------------------------------------- 고치기 */

  /**
   * 고치기 칸 — 받을 곳의 이름·주소를 한 번에(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고"). 주소는 그 줄에서 바꾼다(지금까지는 '제외'+'추가' 두 번 —
   * fable·astra 와 정함). 하나짜리 메일이면 받을 곳 추가 칸도, 일반 메일이면 받을 것 고치기(받을 것 칸을 다시 연다)도 둔다. 자문의 받을 서류는 자문에서 고친다(보기만).
   * unit 은 대상 항목들 — 위원별 자문 묶음 카드에서 열면 위원마다 한 줄.
   */
  function openEdit(unit) {
    unit = unit.filter(Boolean);
    if (!unit.length) return;
    closeReg();
    const ids = unit.map((it) => it.id);
    // 같은 칸에 적던 것이 있으면 새로 그리지 않고 그 칸으로 간다 — 받을 것을 고치고 돌아와 다시 눌러도 지우지 않게.
    if (!editTyped() || st.edit.ids.join('\u0001') !== ids.join('\u0001')) {
      st.edit = { ids, batch: unit.length > 1 ? unit[0].consult?.batch || '' : '' };
      paintEdit();
    }
    el.edit.classList.remove('hidden');
    el.edit.scrollIntoView?.({ block: 'nearest' });
    el.edit.querySelector('input')?.focus?.();
  }

  /** 고치기 칸에 적고 아직 저장하지 않은 것이 있는가. */
  const editTyped = () => !!st.edit && [...el.edit.querySelectorAll('input')].some((x) => x.value !== x.defaultValue);
  const asksCount = (it) => `받을 것 ${hasAsks(it) ? `${it.asks.list.length}개` : '없음'}`;

  function closeEdit() {
    if (!st.edit) return;
    st.edit = null;
    el.edit.classList.add('hidden');
    el.edit.innerHTML = '';
  }

  function paintEdit() {
    const unit = (st.edit?.ids || []).map(itemOf).filter(Boolean);
    if (!unit.length) { closeEdit(); return; }
    const first = unit[0];
    const consultish = unit.some((it) => it.consult);
    const rows = unit.flatMap((it) => (it.expect || []).map((e) => {
      const name = nameOf(it, e);
      const addrs = (e.addresses || []).map((a) => `<input type="text" inputmode="email" class="mt-edit-addr" data-f="addr" data-from="${esc(a)}" value="${esc(a)}" aria-label="${esc(name)}의 메일 주소" autocomplete="off" spellcheck="false" />`).join('');
      const notes = [
        e.state === 'excluded' ? '제외한 곳 — 주소를 고치면 다시 기다립니다' : '',
        e.fixedFrom ? `고침 전 ${e.fixedFrom}` : '',
        e.kind === 'domain' ? `${e.key} 누구든 답하면 셉니다` : '',
      ].filter(Boolean).join(' · ');
      return `<div class="mt-edit-row${e.state === 'excluded' ? ' excluded' : ''}" data-item="${esc(it.id)}" data-key="${esc(e.key)}">`
        + `<input type="text" class="mt-edit-name" data-f="label" data-init="${esc(name)}" value="${esc(name)}" aria-label="받을 곳 이름" placeholder="이름" autocomplete="off" />`
        + `<span class="mt-edit-addrs">${addrs}</span>`
        + (notes ? `<span class="mt-edit-note">${esc(notes)}</span>` : '')
        + '</div>';
    })).join('');
    const add = unit.length === 1 && !first.closed
      ? '<label class="mt-edit-new"><span>받을 곳 추가</span><input type="text" inputmode="email" data-f="new" placeholder="새 받을 곳의 메일 주소" autocomplete="off" spellcheck="false" /></label>' : '';
    const asksPart = consultish
      ? '<p class="hint mt-edit-asks">받을 서류는 자문(공문 탭의 자문 카드)에서 고칩니다 — 메일 탭에서는 보기만 합니다.</p>'
      : `<div class="mt-edit-asks"><span>${asksCount(first)}</span><button type="button" class="small" data-act="edit-asks" title="회신으로 받을 파일·확인할 내용을 고칩니다">받을 것 고치기</button></div>`;
    el.edit.innerHTML = `<div class="mt-sec-head"><h3 class="mt-h">고치기</h3><span class="mt-section-note" title="${esc(first.subject || '')}">${esc(clip(first.subject || '(제목 없음)', 40))}${unit.length > 1 ? ` · 위원별 ${unit.length}통` : ''}</span></div>`
      + '<p class="hint">받을 곳의 이름과 주소를 고칩니다. 주소를 고치면 그 줄에서 새 주소의 회신을 기다리고, 실제로 보낸 옛 주소는 고침 전으로 남습니다.</p>'
      + `<div class="mt-edit-rows" role="group" aria-label="받을 곳">${rows ? `<div class="mt-edit-cols" aria-hidden="true"><span>이름</span><span>메일 주소</span></div>${rows}` : '<p class="hint mt-none">받을 곳이 없습니다.</p>'}</div>`
      + add + asksPart
      + '<p class="status mt-edit-msg" role="status" aria-live="polite"></p>'
      + '<div class="mt-actions"><button type="button" class="primary small" data-act="edit-save">저장</button><button type="button" class="ghost small" data-act="edit-close">닫기</button></div>';
  }

  /**
   * 고치기 저장 — 줄마다 바뀐 이름·주소만 sync.editExpect 로(주소는 같은 메일의 다른 받을 곳과 겹치지 않게 먼저 본다), 받을 곳 추가는 sync.addExpect 로.
   * 주소를 고쳤거나 더했으면 곧바로 한 번 새로고침해 그 주소의 회신을 그 줄에 잇는다. 활동 로그에는 주소를 남기지 않는다.
   */
  async function saveEdit(btn) {
    const unit = (st.edit?.ids || []).map(itemOf).filter(Boolean);
    if (!unit.length) return;
    const msg = el.edit.querySelector('.mt-edit-msg');
    const say = (text, kind = '') => { msg.className = `status mt-edit-msg${kind ? ` ${kind}` : ''}`; msg.textContent = text; };
    const bad = (input, text) => { input.setAttribute('aria-invalid', 'true'); input.focus?.(); say(text, 'error'); };
    const taken = new Map(unit.map((it) => [it.id, new Set((it.expect || []).flatMap((e) => e.addresses || []))]));
    const jobs = [];
    for (const row of el.edit.querySelectorAll('.mt-edit-row')) {
      const it = itemOf(row.dataset.item);
      if (!it) continue;
      const name = row.querySelector('[data-f="label"]');
      const label = name.value.trim() !== String(name.dataset.init || '').trim() ? name.value.trim() : undefined;
      const changes = [];
      for (const input of row.querySelectorAll('[data-f="addr"]')) {
        input.removeAttribute('aria-invalid');
        const from = input.dataset.from;
        const v = input.value.trim().toLowerCase();
        if (v === from) continue;
        if (!v) return bad(input, '주소를 비울 수 없습니다 — 세지 않으려면 수신처별 회신의 제외를 쓰세요.');
        if (!EMAIL_RE.test(v)) return bad(input, `메일 주소 꼴이 아닙니다: ${v}`);
        const set = taken.get(it.id);
        if (set.has(v)) return bad(input, '이미 받을 곳에 있는 주소입니다.');
        set.delete(from);
        set.add(v);
        changes.push({ from, address: v });
      }
      if (label !== undefined || changes.length) jobs.push({ it, key: row.dataset.key, label, changes });
    }
    const addInput = el.edit.querySelector('[data-f="new"]');
    const added = addInput ? addInput.value.trim().toLowerCase() : '';
    if (added) {
      addInput.removeAttribute('aria-invalid');
      if (!EMAIL_RE.test(added)) return bad(addInput, `메일 주소 꼴이 아닙니다: ${added}`);
      if (taken.get(unit[0].id).has(added)) return bad(addInput, '이미 받을 곳에 있는 주소입니다.');
    }
    if (!jobs.length && !added) {
      closeEdit();
      setMsg('고친 것이 없습니다.');
      return;
    }
    btn.disabled = true;
    say('저장하는 중…');
    let n = 0;
    let moved = 0;
    try {
      for (const j of jobs) {
        absorb(await sync.editExpect(j.it.id, j.key, { ...(j.label !== undefined ? { label: j.label } : {}), changes: j.changes }));
        n++;
        moved += j.changes.length;
      }
      if (added) absorb(await sync.addExpect(unit[0].id, added));
    } catch (e) {
      const info = fail('받을 곳 고치기', e);
      say(`${n ? `${n}곳은 고쳤지만 ` : ''}저장하지 못했습니다: ${msgOf(info)}`, 'error');
      if (btn.isConnected) btn.disabled = false;
      paint();
      return;
    }
    closeEdit();
    const text = [n ? `받을 곳 ${n}곳을 고쳤습니다` : '', added ? '받을 곳을 더했습니다' : '', moved || added ? '그 주소의 회신을 찾습니다' : ''].filter(Boolean).join(' · ');
    setMsg(text);
    log('mail', true, `받을 곳 고침: ${n}곳${moved ? ` · 주소 ${moved}개` : ''}${added ? ' · 추가 1' : ''}`, { items: unit.map((it) => it.id) });
    paint();
    if (moved || added) await refresh({ force: false, why: '받을 곳 고친 뒤', lead: text });
  }

  function onEditClick(e) {
    const b = closest(e, '[data-act]');
    if (!b || !el.edit.contains(b)) return;
    if (b.dataset.act === 'edit-close') closeEdit();
    else if (b.dataset.act === 'edit-save') saveEdit(b);
    else if (b.dataset.act === 'edit-asks') {
      // 받을 것 칸(2 의 화면)을 다시 연다 — 그 메일의 상세에서.
      const id = st.edit?.ids?.[0];
      // 적고 저장하지 않은 이름·주소가 있으면 고치기 칸은 열어 둔다 — 넘어가며 말없이 버리지 않게. 이미 고치던 받을 것도 새로 열지 않는다.
      if (!editTyped() || !itemOf(id)) closeEdit();
      if (!itemOf(id)) return;
      if (st.view !== 'detail' || st.itemId !== id) openDetail(id);
      if (asks.editing() !== id) asks.edit(id);
      else el.asks.querySelector('input')?.focus?.();
      el.asks.scrollIntoView?.({ block: 'nearest' });
    }
  }

  /**
   * 방금 등록한 메일을 목록에서 '새로 등록' 으로 강조하고 첫 카드를 보이는 곳으로 옮긴다. 강조는 잠깐(FRESH_MS) 뒤에 저절로 꺼진다.
   */
  function markFresh(ids, { scroll = true, text = '새로 등록' } = {}) {
    st.fresh = new Set(ids);
    st.freshText = text;
    clearTimeout(st.freshTimer);
    st.freshTimer = setTimeout(() => {
      st.fresh = new Set();
      st.freshTimer = null;
      if (st.shown && st.view === 'list') paintList();
    }, FRESH_MS);
    st.freshTimer?.unref?.();
    if (st.view === 'detail') back();
    else paint();
    if (scroll) el.list.querySelector('.mt-row.mt-new')?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }

  /* ---------------------------------------------------------- 설정 */

  function paintSettings() {
    const s = settingsOf();
    const focused = doc.activeElement;
    if (focused !== el.url) {
      el.url.value = s.mcpUrl || MCP_URL_DEFAULT;
      el.url.removeAttribute('aria-invalid');
    }
    if (focused !== el.userEmail) {
      el.userEmail.value = s.userEmail || '';
      el.userEmail.removeAttribute('aria-invalid');
    }
    setDayOptions(el.sentDays, Number(s.sentDays) || 30);
    if (focused !== el.windowDays) el.windowDays.value = String(Number(s.windowDays) || 90);
    if (focused !== el.autoMin) el.autoMin.value = String(Number(s.autoRefreshMin) || 0);
    el.ownByAddress.checked = s.ownByAddress !== false;
    el.useHeaders.checked = !!s.useHeaders;
    el.requireAccept.checked = !!s.requireAccept;
    el.autoAcceptSent.checked = s.autoAcceptSent === true;
    el.setState.textContent = hostOf(s.mcpUrl);
  }

  async function saveSettings(patch, { reprobe = false } = {}) {
    // 서버 주소·내 메일 주소의 알림은 연결 갈래의 줄로(거기 그렸으면), 나머지는 메일 설정의 줄로.
    const say = 'mcpUrl' in patch || 'userEmail' in patch ? setConnMsg : setSetMsg;
    try {
      const ret = await sync.settings(patch);
      absorb(ret);
      paintSettings();
      paintSummary();
      say('저장했습니다.');
      // 메일 주소는 기록에 남기지 않는다 — 바꾼 칸 이름만.
      log('mail', true, `메일 설정 바꿈: ${Object.keys(patch).join(', ')}`);
      // 탭이 보일 때, 또는 연결 갈래에 칩이 있을 때(탭이 안 보여도 거기서 바꿨을 테니) 다시 확인해 칩을 맞춘다.
      if (reprobe && (st.shown || el.connState)) runProbe();
    } catch (e) {
      if ('autoAcceptSent' in patch) el.autoAcceptSent.checked = settingsOf().autoAcceptSent === true;
      const info = fail('메일 설정 저장', e);
      say(`저장하지 못했습니다: ${msgOf(info)}`, 'error');
    }
  }

  function onUrlChange() {
    const v = el.url.value.trim() || MCP_URL_DEFAULT;
    const chk = checkMcpUrl(v);
    if (!chk.ok) {
      el.url.setAttribute('aria-invalid', 'true');
      setConnMsg(chk.error, 'error');
      return;
    }
    el.url.removeAttribute('aria-invalid');
    if (v === settingsOf().mcpUrl) return;
    saveSettings({ mcpUrl: v }, { reprobe: true });
  }

  function onUserEmailChange() {
    const v = el.userEmail.value.trim();
    if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
      el.userEmail.setAttribute('aria-invalid', 'true');
      setConnMsg(`메일 주소 꼴이 아닙니다: ${v}`, 'error');
      return;
    }
    el.userEmail.removeAttribute('aria-invalid');
    if (v === (settingsOf().userEmail || '')) return;
    saveSettings({ userEmail: v });
  }

  function onNumberChange(input, key, lo, hi) {
    const n = Math.round(Number(input.value));
    if (!Number.isFinite(n) || input.value.trim() === '') {
      setSetMsg('숫자를 적으세요.', 'error');
      input.value = String(settingsOf()[key]);
      return;
    }
    const v = Math.min(hi, Math.max(lo, n));
    input.value = String(v);
    if (v !== Number(settingsOf()[key])) saveSettings({ [key]: v });
  }

  async function probeClick() {
    el.probe.disabled = true;
    setConnMsg('서버를 확인하는 중…');
    try {
      const ok = await runProbe();
      setConnMsg(ok ? `연결됨 — ${st.conn.text}` : st.conn.text, ok ? '' : 'error');
    } finally {
      el.probe.disabled = false;
    }
  }

  /* ---------------------------------------------------------- 배선 · 보이기 */

  function wire() {
    if (st.wired) return;
    st.wired = true;
    el.refresh.addEventListener('click', () => { refresh({ force: false }); readDocs(true); });
    // 메일 더하기로 열려 있으면 보낸 메일 등록으로 바꿔 연다.
    el.register.addEventListener('click', () => (st.reg.open && st.reg.mode === 'register' ? closeReg() : openReg()));
    el.auth.addEventListener('click', () => openUrl(st.conn.authUrl));
    el.regDays.addEventListener('change', () => loadSent(Number(el.regDays.value) || 30));
    el.regQ.addEventListener('input', () => { st.reg.q = el.regQ.value; paintRegList(); });
    el.regList.addEventListener('change', (e) => {
      const box = e.target;
      if (!box || box.type !== 'checkbox' || box.disabled) return;
      if (box.checked) st.reg.picked.add(box.value);
      else st.reg.picked.delete(box.value);
      paintRegGo();
    });
    el.regGo.addEventListener('click', doRegister);
    el.regCancel.addEventListener('click', closeReg);
    el.pending.addEventListener('click', e => {
      const btn = closest(e, '[data-cancel]');
      // 위원별로 따로 보낸 메일은 한 줄에 대기가 여럿 — 모두 취소한다.
      const reqs = btn ? btn.dataset.cancel.split(',').map((i) => st.book?.pendingConsults?.[Number(i)]).filter(Boolean) : [];
      if (!reqs.length || !confirmTwice(btn, '한 번 더 눌러 취소')) return;
      act(btn, '등록 대기 취소', async () => {
        let ret;
        for (const req of reqs) ret = await sync.cancelPendingConsult(req);
        return ret;
      }, reqs.length > 1 ? `자문 메일 자동 등록 대기 ${reqs.length}건을 취소했습니다.` : '자문 메일 자동 등록 대기를 취소했습니다.');
    });
    el.reg.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeReg(); });
    el.list.addEventListener('click', (e) => {
      // 위원 줄·칩의 인증 글자 — 알림 메일을 Outlook 에서 연다(줄·카드를 열지 않는다, 2026-12-18). 알림 본문이 금고에 있으면 인증 허용+수신(2026-12-19).
      const ac = closest(e, '[data-act="accept"]');
      if (ac) return acceptHeld(ac);
      const w = closest(e, '[data-act="web"]');
      if (w) return openUrl(w.dataset.url);
      const dl = closest(e, '[data-doc-link]');
      if (dl) return linkDoc(dl);
      const fold = closest(e, '[data-fold]');
      if (fold) return toggleCard(fold);
      // 메일 더하기·고치기 — 묶음 카드는 위원별 메일 모두가 대상(더하기는 받는 사람에 든 위원의 메일에만), 한 통짜리는 그 메일(고치기는 상세를 열고).
      const restoreBtn = closest(e, '.mt-item-restore');
      if (restoreBtn) return restore(unitOf(restoreBtn));
      const clean = closest(e, '.mt-item-clean');
      if (clean) return complete(unitOf(clean), clean, true);
      const ad = closest(e, '.mt-item-add');
      if (ad) { const unit = unitOf(ad); return unit.length ? openAttach(unit) : undefined; }
      const ed = closest(e, '.mt-item-edit');
      if (ed) {
        const unit = unitOf(ed);
        if (unit.length === 1) openDetail(unit[0].id);
        return openEdit(unit);
      }
      // 위원 줄의 서류 아이콘 — 보내온 서류 전체를 새 탭에서 보고 확인(2026-12-19 · 12-20). 줄(상세 열기)보다 먼저.
      const lk = closest(e, '[data-look]');
      if (lk) {
        const { look: id, addr } = lk.dataset;
        return consult.previewPerson(id, addr, () => [...el.list.querySelectorAll('[data-look]')].find((x) => x.dataset.look === id && x.dataset.addr === addr));
      }
      const ho = closest(e, '.mt-item-handoff');
      if (ho && handoffView) {
        const unit = unitOf(ho);
        const key = ho.dataset.batch || ho.dataset.id;
        return unit.length ? handoffView.open({ ids: unit.map((x) => x.id), trigger: () => [...el.list.querySelectorAll('.mt-item-handoff')].find((x) => (x.dataset.batch || x.dataset.id) === key) }) : undefined;
      }
      const r = closest(e, '.mt-item-remove[data-id]');
      if (r) return removeItem(itemOf(r.dataset.id), r);
      const cb = closest(e, '.mt-item-done[data-batch]');
      if (cb) return complete(items().filter((x) => x.consult?.batch === cb.dataset.batch), cb);
      const rb = closest(e, '.mt-item-remove[data-batch]');
      if (rb) return removeBatch(rb.dataset.batch, rb);
      const k = closest(e, '[data-open]');
      if (k) return openDetail(k.dataset.open);
      const b = closest(e, '.mt-item[data-id]');
      if (b) openDetail(b.dataset.id);
    });
    el.back.addEventListener('click', back);
    el.header.addEventListener('click', (e) => {
      const b = closest(e, '[data-act]');
      const it = itemOf(st.itemId);
      if (!b) return;
      if (b.dataset.act === 'web') openUrl(b.dataset.url);
      else if (b.dataset.act === 'add-mail' && it) openAttach([it]);
      else if (b.dataset.act === 'edit' && it) openEdit([it]);
    });
    // 더한 메일 — Outlook에서 열기 · 떼기(두 번 눌러 확인, 이어진 회신은 남는다).
    el.followups.addEventListener('click', (e) => {
      const b = closest(e, '[data-act]');
      const fid = b?.closest('[data-fu]')?.dataset.fu;
      const it = itemOf(st.itemId);
      if (!b || !it) return;
      if (b.dataset.act === 'web') openUrl(b.dataset.url);
      else if (b.dataset.act === 'detach' && fid) {
        if (!confirmTwice(b, '한 번 더 누르면 뗍니다')) return;
        act(b, '더한 메일 떼기', () => sync.detachMail(it.id, fid), '더한 메일을 뗐습니다 — 이미 이어진 회신은 이 항목에 남습니다');
      }
    });
    el.edit.addEventListener('click', onEditClick);
    el.edit.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeEdit();
      else if (e.key === 'Enter' && e.target?.tagName === 'INPUT') {
        e.preventDefault();
        const save = el.edit.querySelector('[data-act="edit-save"]');
        if (save && !save.disabled) saveEdit(save);
      }
    });
    // 다시 그려도 펼친 채로 — toggle 은 거품이 일지 않아 잡는 단계에서 듣는다.
    el.header.addEventListener('toggle', (e) => {
      if (e.target.classList?.contains('mt-meta-fold')) st.metaOpen = e.target.open;
    }, true);
    el.expect.addEventListener('click', onExpectClick);
    // 받지 못한 링크의 줄(서류 줄·받을 것 줄·받은 회신 카드) — 링크 열기 · 다시 받기 · 파일 넣기.
    for (const box of [el.expect, el.replies]) {
      box.addEventListener('click', onLinkClick);
      box.addEventListener('change', onLinkPut);
    }
    el.expectAdd.addEventListener('submit', onExpectAdd);
    el.sentBody.addEventListener('click', toggleSentBody);
    el.sentAtts.addEventListener('click', (e) => {
      const b = closest(e, '.mt-att [data-act]');
      if (b) onAttClick(b);
    });
    el.replies.addEventListener('click', onRepliesClick);
    el.mergeTpl.addEventListener('change', () => {
      st.mergeTpl = el.mergeTpl.value;
      const it = itemOf(st.itemId);
      if (it) paintMerge(it);
    });
    el.mergeFiles.addEventListener('change', (e) => {
      const box = e.target;
      if (!box || box.type !== 'checkbox') return;
      const key = `${box.dataset.r}\u0001${box.dataset.a}`;
      if (box.checked) st.mergeOff.delete(key);
      else st.mergeOff.add(key);
      const it = itemOf(st.itemId);
      if (it) paintMergeGo(it);
    });
    el.mergeGo.addEventListener('click', runMerge);
    el.allZip.addEventListener('click', allZip);
    el.restore.addEventListener('click', () => restore([itemOf(st.itemId)].filter(Boolean)));
    el.clean.addEventListener('click', () => complete([itemOf(st.itemId)].filter(Boolean), el.clean, true));
    el.close.addEventListener('click', () => {
      const it = itemOf(st.itemId);
      if (!it || busyFiles(it)) return;
      if (!it.closed) return complete([it], el.close);
      setFileOp([it], 'reopen');
      act(el.close, '다시 추적', () => sync.close(it.id, false), '다시 추적합니다').finally(() => setFileOp([it], null));
    });
    el.remove.addEventListener('click', () => removeItem());
    el.url.addEventListener('change', onUrlChange);
    el.userEmail.addEventListener('change', onUserEmailChange);
    el.sentDays.addEventListener('change', () => {
      const v = Number(el.sentDays.value);
      if (v > 0 && v !== Number(settingsOf().sentDays)) saveSettings({ sentDays: v });
    });
    // 범위는 model.js normalizeSettings 와 같게(조회 창 1~3650일 · 저절로 갱신 0~1440분).
    el.windowDays.addEventListener('change', () => onNumberChange(el.windowDays, 'windowDays', 1, 3650));
    el.autoMin.addEventListener('change', () => onNumberChange(el.autoMin, 'autoRefreshMin', 0, 1440));
    el.ownByAddress.addEventListener('change', () => saveSettings({ ownByAddress: el.ownByAddress.checked }));
    el.useHeaders.addEventListener('change', () => saveSettings({ useHeaders: el.useHeaders.checked }));
    el.requireAccept.addEventListener('change', () => saveSettings({ requireAccept: el.requireAccept.checked }));
    el.autoAcceptSent.addEventListener('change', () => saveSettings({ autoAcceptSent: el.autoAcceptSent.checked }));
    el.probe.addEventListener('click', probeClick);
    el.connAuth?.addEventListener('click', () => openUrl(st.conn.authUrl));
  }

  // 패널을 다시 열면 이 프로필에서 자동 송부를 켠 경우에만 메일 탭 밖에서도 갱신을 이어 간다.
  async function resumeHandoffs() {
    if (!handoffAgent) return;
    try {
      await handoffAgent.read();
      if (!handoffAgent.active() || st.shown) return;
      const b = await sync.load();
      if (st.shown || !handoffAgent.active()) return;
      absorb(b);
      if (!st.tick) st.tick = setInterval(tick, tickMs);
      paint();
      st.bg = probeThenAuto().catch(e => fail('자동 송부 메일 갱신', e));
    } catch (e) { fail('자동 송부 설정 읽기', e); }
  }

  /** 메일 탭을 열면 장부부터 그리고 서버 확인과 자동 갱신은 st.bg 에 남긴다. */
  async function show() {
    host.classList.remove('hidden');
    st.shown = true;
    // 서류 탭의 확인을 받는다 — 이 패널을 열기 전에 연 탭·다른 창의 패널이 연 탭도(열쇠가 storage.session 에 있으면). 패널을 잃은 탭에 다시 이으라고 알린다(docstab.js).
    docsTabs.listen();
    clearInterval(st.tick);
    st.tick = setInterval(tick, tickMs);
    try {
      const b = await sync.load({ startAutoAccept: true });
      absorb(b && Array.isArray(b.items) ? b : null);
      await handoffAgent?.read();
    } catch (e) {
      fail('메일 장부 읽기', e);
    }
    paint();
    paintSettings();
    if (st.reg.open) paintRegList();
    readDocs();
    st.bg = probeThenAuto().catch((e) => { fail('메일 서버 확인', e); });
  }

  function hide() {
    preview.close({ refocus: false });
    host.classList.add('hidden');
    st.shown = false;
    if (!handoffAgent?.active()) {
      clearInterval(st.tick);
      st.tick = null;
    }
    for (const btn of [...armed.keys()]) disarm(btn);
  }

  /** 패널 머리의 공용 새로고침 — 창을 무시하고 다시 찾는다. */
  async function reload() {
    return refresh({ force: true });
  }

  /**
   * 패널 설정의 연결 갈래를 열 때 — 메일 탭을 아직 열지 않았으면 장부를 읽어 저장된 MCP 주소·내 메일 주소를 그린다(서버 확인은 하지 않는다 —
   * 연결 확인 단추가 한다). 이미 읽었으면 그려 둔 그대로.
   */
  async function loadSettings() {
    setConnMsg('');   // 지난번의 오류·저장 알림은 지운다 — 칸은 저장된 값으로 다시 그려지니 어긋난 알림이 남지 않게
    if (!st.book) {
      try {
        const b = await sync.load();
        absorb(b && Array.isArray(b.items) ? b : null);
      } catch (e) {
        // fail() 은 메일 탭의 알림 줄에 적는데 설정 화면이 열려 있으면 그 탭은 숨어 있다 — 연결 갈래의 줄에도 적는다.
        const info = fail('메일 장부 읽기', e);
        setConnMsg(`저장된 설정을 읽지 못했습니다: ${msgOf(info)}`, 'error');
      }
    }
    paintSettings();
  }

  // 처음 그림 — 장부를 읽기 전이라 빈 목록과 "확인 전" 칩이 선다(섹션은 숨겨진 채).
  setConn('idle', '확인 전');
  paint();
  paintSettings();

  /**
   * 공문 탭의 자문 후 공문이 부른다 — 이 공문의 위원(order)마다 의견서가 왔는가. fresh 면 받은 메일을 먼저 다시 찾는다(실패는 메일 탭의 알림 줄에 남고, 받아 둔 것으로 답한다).
   * merge 면 받은 자문의견서를 PDF 한 파일로 합친다. 장부만 보고 합본은 남기지 않는다.
   * personal 이면 위원들의 개인 서류도 PDF 한 파일로 따로 합친다. 함수이면 personal(order)가 참인 배정에서만 찾는다.
   */
  async function consultOpinions(order, { fresh = false, merge = false, personal = false, progress } = {}) {
    if (fresh) await refresh({ force: true, why: '자문 후 공문' });
    const book = await sync.load();
    const people = opinionPeople(book?.items, order);
    if (!merge) return { people };
    const read = new Map();
    const filesOf = (id) => {
      if (!read.has(id)) read.set(id, sync.files(id));
      return read.get(id);
    };
    const ready = people.filter((p) => p.sources.length);
    const merged = await mergeOpinions(ready, { ...consultBundle, filesOf, progress, personal });
    // mergeOpinions 는 넣은 차례대로 한 줄씩 돌려준다. 주소만으로 찾으면 같은 위원의 다른 배정도 첫 줄의 건수를 받는다.
    const counts = new Map(ready.map((p, i) => [p, merged.people[i]]));
    log('mail', !!merged.bytes, merged.personal?.bytes ? '자문의견서·개인 서류 한 파일씩 합치기' : '자문의견서 한 파일로 합치기', {
      people: new Set(ready.map((p) => p.address)).size, files: merged.people.reduce((n, p) => n + p.count, 0),
      ...(merged.personal ? { personal: merged.personal.people.filter((p) => p.count).length } : {}),
    });
    return { ...merged, people: people.map((p) => ({ ...p, ...(counts.get(p) || { count: 0, total: 0 }) })) };
  }

  // 개인 동기화는 MCP 새로고침과 분리한다. 상세 입력과 파일 처리 중에는 적용을 미룬다.
  const personalSyncReady = () => !st.refreshRun && !st.handoffRun && !st.reg.open && !st.edit && !st.merging &&
    !cliLock.active && !(st.shown && st.view === 'detail');
  async function applyPersonalSync() {
    st.cache = null;
    experts.clear();
    if (!monitoring()) return;
    absorb(await sync.load());
    paint();
  }
  return { wire, show, hide, reload, resumeHandoffs, loadSettings, registerConsult, consultOpinions, personalSyncReady, applyPersonalSync, state: () => st };
}

/* ------------------------------------------------------------ 화면 뼈대(정적 — 메일에서 온 글은 없다) */

/** 고정 아이콘만 그린다. 메일에서 온 SVG/HTML은 넣지 않는다. 서류 탭(docstab.js — index.js mountMailDocs)도 이것을 쓴다. */
export function icon(name) {
  const paths = {
    refresh: '<path d="M20 4v6h-6M20 10a8 8 0 1 0-1.5 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    back: '<path d="m14 6-6 6 6 6"/>',
    external: '<path d="M14 3h7v7M21 3 10 14M10 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-5"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
    file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8ZM14 2v6h6M8 13h8M8 17h5"/>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m3 7 9 6 9-6"/>',
    mailplus: '<path d="M14 19H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v4"/><path d="m3 7.5 9 6 9-6M19 15v6M16 18h6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    sent: '<path d="m21 3-7 18-4-9-9-4Z"/><path d="M21 3 10 12"/>',
    inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>',
    preview: '<path d="M9 21H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8l5 5v2M13 2v5h5"/><circle cx="14" cy="15" r="4.5"/><path d="m17.2 18.2 3.8 3.8"/>',
    fold: '<path d="m6 9 6 6 6-6"/>',
    openDocs: '<path d="M15 2h7v7M22 2 12 12M11 3H9a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3M3 7v13a2 2 0 0 0 2 2h12"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
    close: '<path d="M18 6 6 18M6 6l12 12"/>',
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.mail}</svg>`;
}

const TEMPLATE = `
<div class="mt-head card">
  <div class="mt-head-row mt-head-top">
    <h2 class="mt-heading">회신 추적</h2>
    <span class="mt-head-tools">
      <button type="button" id="mtRefresh" class="small ghost mt-refresh" title="받은 메일에서 등록한 메일의 회신을 찾습니다">${icon('refresh')}<span>새로고침</span></button>
      <button type="button" id="mtRegister" class="small primary" aria-expanded="false" aria-controls="mtReg" title="보낸 메일을 골라 회신을 추적합니다">${icon('plus')}메일 등록</button>
    </span>
  </div>
  <div class="mt-head-row mt-head-sub">
    <span id="mtSummary" class="mt-summary"></span>
  </div>
  <div class="mt-connection">
    <span id="mtState" class="mt-state" data-state="idle" role="status" aria-live="polite">확인 전</span>
    <button type="button" id="mtAuth" class="small mt-auth hidden" title="Microsoft 로그인 창을 새 탭으로 엽니다 — 로그인한 뒤 새로고침을 누르세요">열기</button>
    <span id="mtStamp" class="mt-stamp"></span>
  </div>
</div>
<p id="mtMsg" class="status mt-msg" role="status" aria-live="polite"></p>
<div id="mtReg" class="mt-reg card hidden" aria-busy="false" role="group" aria-label="보낸 메일 등록">
  <div class="mt-reg-head">
    <strong id="mtRegTitle">보낸 메일 등록</strong>
    <label class="mt-inline">기간 <select id="mtRegDays" aria-label="보낸 메일 기간"></select></label>
  </div>
  <p id="mtRegHint" class="hint mt-reg-hint hidden"></p>
  <input type="search" id="mtRegQ" class="mt-reg-q" placeholder="받는 사람 주소 또는 메일 제목 검색" aria-label="받는 사람 주소 또는 메일 제목 검색" autocomplete="off" />
  <ul id="mtRegList" class="mt-reg-list" aria-label="보낸 메일"></ul>
  <p id="mtRegMsg" class="status mt-reg-msg" role="status" aria-live="polite"></p>
  <div class="mt-actions">
    <button type="button" id="mtRegGo" class="primary small" disabled>선택 등록</button>
    <button type="button" id="mtRegCancel" class="ghost small">닫기</button>
  </div>
</div>
<section id="mtEdit" class="mt-sec card mt-edit hidden" aria-label="고치기"></section>
<div id="mtListBox" class="mt-list-box">
  <section class="mt-sec card mt-pending-box hidden"><h3 class="mt-h">자문 메일 등록 대기</h3>
    <p class="hint">새로고침하면 보낸 편지함에서 다시 찾습니다. 같은 메일이 여러 건이면 메일 등록에서 직접 선택하세요.</p>
    <div id="mtPending"></div>
  </section>
  <p id="mtEmpty" class="mt-empty card hidden"><span class="mt-empty-icon">${icon('mail')}</span><strong>기다리는 회신을 한눈에</strong><span>메일 등록을 눌러 보낸 메일을 선택하세요.<br>수신처별 회신과 첨부파일을 모아 볼 수 있어요.</span></p>
  <ul id="mtList" class="mt-list" aria-label="등록한 메일"></ul>
</div>
<div id="mtDetail" class="mt-detail hidden">
  <button type="button" id="mtBack" class="small ghost mt-back">${icon('back')}메일 목록</button>
  <div class="mt-overview card">
    <section id="mtSent" class="mt-sent" aria-label="보낸 메일">
      <div class="mt-sent-top"><span class="mt-header-label"><span class="mt-dir-icon" aria-hidden="true">${icon('sent')}</span>보낸 메일</span><button type="button" id="mtSentBody" class="small ghost mt-sent-body" aria-expanded="false" aria-controls="mtSentText">본문 보기</button></div>
      <div id="mtHeader" class="mt-header"></div>
      <ul id="mtSentAtts" class="mt-atts mt-atts-thin" aria-label="보낸 메일 첨부"></ul>
      <pre id="mtSentText" class="mt-body hidden"></pre>
      <div id="mtFollowups" class="mt-followups hidden" aria-label="더한 메일"></div>
    </section>
    <div class="mt-progress-area">
      <div class="mt-progress-head"><span class="mt-progress-label">회신 현황</span><div class="mt-progress-tools">
        <p id="mtStatus" class="mt-status"></p>
        <button type="button" id="mtRestore" class="small ghost mt-close hidden" title="${RESTORE_TIP}">다시 불러오기</button>
        <button type="button" id="mtClean" class="small ghost mt-close hidden" title="${CLEAN_TIP}">파일 정리</button>
        <button type="button" id="mtClose" class="small ghost mt-close">완료</button>
      </div></div>
      <progress id="mtProgress" class="mt-progress" value="0" max="1" aria-label="수신처 회신 진행률"></progress>
    </div>
  </div>
  <section id="mtAsks" class="mt-sec card mt-asks" aria-label="받을 것">
    <div class="mt-sec-head"><h3 class="mt-h" id="mtAsksTitle">받을 것</h3><span id="mtAsksTools" class="mt-asks-tools"></span></div>
    <div id="mtAsksBody" class="mt-asks-body"></div>
    <p id="mtAsksMsg" class="status mt-asks-msg" role="status" aria-live="polite"></p>
  </section>
  <section class="mt-sec card" aria-label="수신처별 회신">
    <div class="mt-sec-head" id="mtExpectRule"><h3 class="mt-h">수신처별 회신</h3><span class="mt-section-note">도메인·주소 기준</span></div>
    <div id="mtConsult" class="hidden">
      <div class="mt-sec-head"><h3 class="mt-h" title="받는 사람 주소 기준"><span>수신처별 </span>회신 · 자문 서류</h3><button type="button" id="mtConsultGo" class="primary small" aria-describedby="mtConsultHint">Claude로 서류 확인</button></div>
      <p class="hint" id="mtConsultHint">첨부와 ZIP은 이 PC에서 읽고, 자문 주제와 서류별 작성 단서만 Claude CLI로 보냅니다. 회신의 수락·거부는 회신 제목·본문 앞부분(주소·긴 숫자는 가림)과 첨부 이름으로 Claude CLI가 정합니다.</p>
      <p class="status" id="mtConsultMsg" role="status"></p>
    </div>
    <table id="mtExpect" class="mt-expect" aria-label="수신처별 회신 상태">
      <thead><tr><th scope="col">받을 곳</th><th scope="col">회신 상태</th><th scope="col">상세 및 관리</th></tr></thead>
      <tbody id="mtConsultList"></tbody>
    </table>
    <form id="mtExpectAdd" class="mt-expect-add" novalidate><input type="text" inputmode="email" id="mtExpectAddr" placeholder="메일 주소" aria-label="추가할 받을 곳의 메일 주소" autocomplete="off" spellcheck="false" /><button type="submit" class="small" title="이 메일의 회신을 기다릴 사람(받을 곳)을 더합니다 — 뒤에 보낸 메일을 더하려면 제목 옆의 메일 더하기">받을 곳 추가</button></form>
  </section>
  <section class="mt-sec card" aria-label="회신">
    <div class="mt-sec-head"><h3 class="mt-h"><span class="mt-dir-icon in" aria-hidden="true">${icon('inbox')}</span><span id="mtReplyTitle">받은 회신</span> <span id="mtReplyCount" class="count"></span><span id="mtMineCount" class="count mine hidden"></span></h3><span class="mt-section-note">최신순</span></div>
    <div id="mtReplies" class="mt-replies"></div>
  </section>
  <section id="mtMerge" class="mt-sec mt-merge card hidden" aria-label="양식 병합">
    <h3 class="mt-h">양식 병합</h3>
    <p class="hint mt-merge-hint">보낸 양식(엑셀·워드)으로 받은 회신 첨부를 한 파일로 합칩니다. 출처(받을 곳 · 보낸 사람 · 날짜)가 함께 들어갑니다.</p>
    <label class="mt-field"><span>양식</span><select id="mtMergeTpl" aria-label="양식"></select></label>
    <div id="mtMergeFiles" class="mt-merge-files" role="group" aria-label="합칠 회신 첨부"></div>
    <label id="mtMergeHdrRow" class="mt-field" title="양식 위쪽의 머리 행 수 — 회신의 이 행들 아래만 합칩니다"><span>머리 행</span><select id="mtMergeHdr">
      <option value="auto">자동</option><option value="1">1행</option><option value="2">2행</option><option value="3">3행</option><option value="4">4행</option><option value="5">5행</option>
    </select></label>
    <label id="mtMergeModeRow" class="mt-field"><span>합치는 방식</span><select id="mtMergeMode">
      <option value="stack">쌓기 — 회신마다 쪽을 나눠 이어 붙이기</option><option value="rows">표 행 합치기 — 양식의 표에 회신의 행을 모으기</option>
    </select></label>
    <div class="mt-actions"><button type="button" id="mtMergeGo" class="primary small">병합해 내려받기</button></div>
    <div id="mtMergeReport" class="mt-report" role="status" aria-live="polite"></div>
  </section>
  <div class="mt-foot card">
    <button type="button" id="mtAllZip" class="small mt-export" title="보낸 메일·회신의 본문(글자)과 첨부를 메일마다 폴더로 묶어 내려받습니다">${icon('download')}<span class="mt-button-label">본문·첨부 모두 받기</span><span class="mt-zip-label">ZIP</span></button>
    <div class="mt-manage-actions">
      <span class="mt-manage-hint">등록과 받아 둔 본문·첨부만 지웁니다 — 메일함은 그대로</span>
      <button type="button" id="mtRemove" class="small ghost mt-remove" title="이 메일의 등록과 확장에 받아 둔 본문·첨부를 지웁니다(메일함은 그대로)">등록 지우기</button>
    </div>
  </div>
</div>
<details id="mtSettings" class="mt-settings card">
  <summary><span>메일 설정</span><span id="mtSetState" class="mt-set-state"></span></summary>
  <div id="mtSetBody" class="mt-set-body">
    <label class="mt-field"><span>보낸 메일 기간</span><select id="mtSentDays" aria-label="등록 대화의 기본 기간"></select></label>
    <label class="mt-field" title="회신을 찾을 때 이보다 오래된 받은 메일은 보지 않습니다"><span>조회 창(일)</span><input type="number" id="mtWindowDays" min="1" max="3650" step="1" /></label>
    <label class="mt-field" title="탭을 열 때 마지막 갱신이 이보다 오래됐으면 저절로 찾습니다 — 0 이면 끕니다"><span>저절로 갱신(분)</span><input type="number" id="mtAutoMin" min="0" max="1440" step="1" /></label>
    <label class="mt-check"><input type="checkbox" id="mtOwnByAddress" /><span>우리 회사(내 도메인) 받는 사람은 주소마다 따로 셉니다 — 끄면 도메인 하나로 묶습니다(새로 등록하는 메일부터)</span></label>
    <label class="mt-check"><input type="checkbox" id="mtUseHeaders" /><span>메일 머리(In-Reply-To · References)로도 회신을 잇습니다 — 조금 느립니다</span></label>
    <label class="mt-check" title="끄면 회신이 오면 바로 세고, 아니다 싶은 것은 거부로 되돌립니다"><input type="checkbox" id="mtRequireAccept" /><span>회신이 와도 수락해야 받을 곳을 완료로 셉니다(새로 이어지는 회신부터)</span></label>
    <label class="mt-check"><input type="checkbox" id="mtAutoAcceptSent" /><span><strong>보낸메일 자동 인증</strong><br>켠 뒤 새로 온 인증 요청에서 회신자의 주소가 내가 보낸 메일의 받는 주소(To)와 같고 제목도 같으면 [인증 허용+수신]을 요청합니다. 회신자는 허용 목록에 추가됩니다.</span></label>
    <p id="mtSetMsg" class="status mt-set-msg" role="status" aria-live="polite"></p>
  </div>
</details>
`;

/** 연결 갈래에 그렸을 때 메일 설정 칸 맨 위에 두는 안내 한 줄. */
const CONN_NOTE = '<p class="hint mt-conn-note">서버(MCP) 주소와 내 메일 주소는 패널 머리의 설정(톱니) → <strong>연결</strong> 에 있습니다.</p>';

/**
 * MCP 주소·내 메일 주소·연결 확인. standalone 이면(패널 설정의 연결 갈래) 상태 칩·로그인 열기·알림 줄을 따로 둔다 — 메일 설정 칸 안에 그릴 때는
 * 머리 칩(mtState)·열기(mtAuth)·메일 설정의 알림 줄(mtSetMsg)이 그 몫이라 두지 않는다.
 */
function connTemplate({ standalone }) {
  return `
<div id="mtConn" class="mt-conn">
  <label class="mt-field" title="KR_MS365_mcp 의 Outlook 서버 — 이 PC(localhost · 127.0.0.1)만 됩니다"><span>MCP 주소</span><input type="url" id="mtUrl" placeholder="${MCP_URL_DEFAULT}" autocomplete="off" spellcheck="false" /></label>
  <label class="mt-field" title="비우면 서버가 로그인한 계정을 씁니다"><span>내 메일 주소</span><input type="email" id="mtUserEmail" placeholder="비우면 서버 기본" autocomplete="off" spellcheck="false" /></label>
  <div class="mt-actions">${standalone ? '<span id="mtConnState" class="mt-state" data-state="idle" role="status" aria-live="polite">확인 전</span><button type="button" id="mtConnAuth" class="small mt-auth hidden" title="Microsoft 로그인 창을 새 탭으로 엽니다 — 로그인한 뒤 연결 확인을 누르세요">열기</button>' : ''}<button type="button" id="mtProbe" class="${standalone ? 'ghost small' : 'small'}">연결 확인</button></div>
  ${standalone ? '<p id="mtConnMsg" class="status mt-set-msg" role="status" aria-live="polite"></p>' : ''}
</div>`;
}

/* ------------------------------------------------------------ 순수 도우미 */

/** MCP 주소 검사 — http(s)://localhost | 127.0.0.1 만(manifest host_permissions — 옛 rerp/plussync.js plusAllowed 와 같은 규칙). */
export function checkMcpUrl(url) {
  let u = null;
  try { u = new URL(String(url ?? '')); } catch { u = null; }
  if (!u || !/^https?:$/.test(u.protocol)) return { ok: false, kind: 'badurl', error: `MCP 주소가 올바르지 않습니다: ${url}` };
  if (!/^(localhost|127\.0\.0\.1)$/i.test(u.hostname)) return { ok: false, kind: 'badurl', error: `MCP 주소는 이 PC(localhost · 127.0.0.1)만 됩니다: ${u.hostname}` };
  return { ok: true };
}

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', hellip: '…', ndash: '–', mdash: '—',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', copy: '©', reg: '®', trade: '™', times: '×', rarr: '→', larr: '←',
};
// </li> 는 넣지 않는다 — <li> 가 이미 새 줄(• )을 연다.
const BLOCK_END = /<\/(p|div|tr|h[1-6]|blockquote|table|ul|ol|pre|section|article|header|footer)\s*>/gi;
const DROP_WHOLE = /<(script|style|head|title|noscript|template|iframe|object|svg|math|xml)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;

/**
 * 메일 HTML → 읽을 글자. 화면에는 textContent 로만 넣는다 — 이것은 꼴을 다듬을 뿐 막는 장치가 아니다(막는 것은 textContent).
 * 스크립트·스타일·머리는 통째로, 나머지 태그는 떼고, 문단·줄바꿈은 줄로, 문자 참조는 풀어 둔다.
 */
export function htmlToText(html) {
  let s = String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(DROP_WHOLE, '')
    .replace(/\s+/g, ' ')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<hr\b[^>]*>/gi, '\n――――\n')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<\/t[dh]\s*>/gi, '\t')
    .replace(BLOCK_END, '\n')
    .replace(/<[^>]*>/g, '');
  s = s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, k) => {
    if (k[0] === '#') {
      const cp = k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[k.toLowerCase()] ?? m;
  });
  return s.split('\n').map((line) => line.replace(/[ \t ]+$/g, '').replace(/^ +/, '')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 받을 곳 상태(장부의 status 가 없으면 expect 로 센다 — model.js statusOf 와 같은 규칙). */
function statusOf(item) {
  const s = item?.status;
  if (s && typeof s.expected === 'number' && typeof s.responded === 'number') return { excluded: 0, ...s, done: !!s.done };
  const all = Array.isArray(item?.expect) ? item.expect : [];
  const live = all.filter((e) => e.state !== 'excluded');
  const responded = live.filter((e) => e.state === 'done').length;
  return { expected: live.length, responded, excluded: all.length - live.length, done: live.length > 0 && responded === live.length };
}

/** 이 메일이 실제로 간 사람 — 나중에 더한 받을 곳(addedAt)은 뺀다. */
function sentTo(it) {
  const added = new Set((it?.expect || []).filter((e) => e.addedAt).flatMap((e) => e.addresses || []));
  return (it?.to || []).filter((a) => !added.has(a.address));
}

const stateOf = (e) => (EXPECT_STATES.includes(e?.state) ? e.state : 'open');
/** 회신의 확인 상태 — review 가 없는(옛 장부) 회신은 확인 필요. */
const reviewOf = (r) => (REVIEW_STATES.includes(r?.review) ? r.review : 'pending');
/** 메일 보안이 붙잡은 알림(via 'block')을 뺀 회신 — 목록·수·확인 필요는 이것으로 센다(알림은 회신이 아니다, 2026-12-16). */
const repliesOf = (it) => (it?.replies || []).filter((r) => r && r.via !== 'block');
/**
 * 아직 정하지 않은 사람의 회신·후보 — 확인 필요(pending)인 회신 가운데 자동 회신·배달 실패(규칙으로 거부한다)·메일 보안 알림을 뺀 것. 닫은 메일은 없음.
 * 받을 곳이 있는 것은 그 곳을 확인 필요로 세우고(keyViews), 없는 것(대상 아님)은 연결 필요로 센다.
 */
const undecidedOf = (it) => (it?.closed ? [] : repliesOf(it).filter((r) => reviewOf(r) === 'pending' && (r.kind === 'reply' || r.kind === 'candidate')));
const unplacedOf = (it) => undecidedOf(it).filter((r) => !r.key).length;
/** 목록 둘째 줄의 확인 필요 n · 연결 필요 n. who 는 연결 필요가 든 메일의 위원들(묶음 카드만) — 짧은 이름을 붙이고 모두의 이름은 title 에. */
const reviewText = (review, unplaced, who = []) => (review ? ` · <span class="mt-pending" title="${REVIEW_COUNT_TIP}">확인 필요 ${review}</span>` : '')
  + (unplaced ? ` · <span class="mt-pending" title="${escText([LINK_COUNT_TIP, who.join(', ')].filter(Boolean).join('\n'))}">연결 필요 ${unplaced}${
    who.length ? `(${escText(clip(shortName(who[0]).split('@')[0], 10))}${who.length > 1 ? ` 외 ${who.length - 1}명` : ''})` : ''}</span>` : '');
/** 아직 풀리지 않은 보안 인증 필요 알림 수 — 닫은 메일은 0. */
const heldOf = (it) => (it?.closed ? 0 : heldOpen(it).length);
const heldText = (n) => (n ? ` · <span class="mt-held-count" title="${HELD_TIP}">보안 인증 필요 ${n}</span>` : '');
const arr = (x) => (Array.isArray(x) ? x : []);
const lowerAddr = (a) => String(a || '').trim().toLowerCase();
/**
 * 접힌 회신 줄의 짧은 이름 — 이름의 첫 토막(괄호·빗금·꺾쇠 앞: "백준식(Baik, Joonshik)/책임매니저/…" → "백준식"), 이름이 없으면 주소의 @ 앞.
 * 전체 이름·주소는 펼친 카드와 title 에 그대로 있다.
 */
const shortName = (name, address = '') => String(name || '').split(/[(/<（]/)[0].trim() || String(address || '').split('@')[0].trim() || '(보낸 사람 없음)';
/** 메일 주소 꼴(고치기·받을 곳 추가 — match.js 의 것과 같은 규칙). */
const EMAIL_RE = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/;
const num =(x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const clip = (s, n) => {
  const t = String(s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const escText = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const closest = (e, sel) => (e?.target && typeof e.target.closest === 'function' ? e.target.closest(sel) : null);
const domainOf = (address) => {
  const a = String(address || '').toLowerCase();
  const i = a.lastIndexOf('@');
  return i >= 0 ? a.slice(i + 1) : '';
};
const fileKind = (name) => (/\.xlsx$/i.test(String(name || '')) ? 'xlsx' : /\.docx$/i.test(String(name || '')) ? 'docx' : null);
const errText = (e) => (typeof e === 'string' ? e : String(e?.message || e?.error || JSON.stringify(e ?? '')));
const serverName = (p) => (typeof p?.server === 'string' ? p.server : p?.server?.name ? `${p.server.name}${p.server.version ? ` ${p.server.version}` : ''}` : '');
const srcLabel = (s) => (s && typeof s === 'object' ? [s.org, s.name || s.address, s.date].filter(Boolean).join(' · ') : String(s ?? ''));

/** sync 가 던진 것에서 kind·글·로그인 주소·없는 도구를 꺼낸다(mcp/outlook.js describe 와 같은 꼴, payload.auth_url 도 본다). */
function errInfo(e) {
  const payload = e?.payload && typeof e.payload === 'object' ? e.payload : null;
  const authUrl = String(e?.authUrl || e?.auth_url || payload?.auth_url || '');
  let kind = String(e?.kind || '');
  if (authUrl && (!kind || kind === 'tool')) kind = 'auth';
  if (kind === 'tool' && payload?.status === 'auth_required') kind = 'auth';
  const message = String((typeof e === 'string' ? e : e?.message || e?.error || payload?.message) || '알 수 없는 오류');
  return { kind, message, authUrl, missing: arr(e?.missing).map(String) };
}

/** 새 탭으로 열어도 되는 주소 — https, 또는 이 PC 의 http. */
function safeUrl(url) {
  if (!url) return '';
  try {
    const u = new URL(String(url));
    if (u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/i.test(u.hostname))) return u.href;
  } catch { /* 아래로 */ }
  return '';
}

function portOf(url) {
  try {
    const u = new URL(String(url || MCP_URL_DEFAULT));
    return u.port || (u.protocol === 'https:' ? '443' : '80');
  } catch {
    return '5001';
  }
}

function hostOf(url) {
  try {
    return new URL(String(url || MCP_URL_DEFAULT)).host;
  } catch {
    return '';
  }
}

const pad2 = (n) => String(n).padStart(2, '0');
function dateOf(x) {
  if (x == null || x === '') return null;
  const d = new Date(x);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** 2026-10-15 */
function fmtDay(x) {
  const d = dateOf(x);
  return d ? `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` : '';
}
/** 2026-10-15 14:03 */
function fmtTime(x) {
  const d = dateOf(x);
  return d ? `${fmtDay(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}` : '';
}
/** 20261015 */
function ymd(x) {
  const d = dateOf(x) || new Date();
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
}

function agoText(ms) {
  const m = Math.floor(Math.max(0, ms) / 60_000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

function sizeText(size) {
  const n = Number(size);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 파일 이름으로 쓸 수 있게 — 윈도·chrome.downloads 가 거절하는 글자를 _ 로, 너무 길면 확장자를 살려 자른다. */
export function safeName(name, fallback = '파일') {
  let s = String(name ?? '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/\s+/g, ' ').trim().replace(/^[.\s]+|[.\s]+$/g, '');
  if (!s) s = fallback;
  if (s.length > 150) {
    const ext = (s.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0];
    s = s.slice(0, 150 - ext.length) + ext;
  }
  return s;
}
const safeBase = (subject) => safeName(subject, '메일').slice(0, 60).trim() || '메일';

/** zip 맨 위의 ID 목록 파일 이름 — 메일 ID(message_id)·첨부 ID(attachment_id)로 서버에서 본문·첨부를 다시 받을 수 있게. */
export const IDS_FILE = '메일ID.json';
/** 금고 키와 같은 잇는 글자(store/vault.js 의 SEP — import 하지 않는다). */
const SEP = '\u0001';

/**
 * zip 에 넣을 항목들 — 맨 위에 요약.txt 와 메일ID.json(보낸 메일·회신마다 메일 ID·대화 ID·첨부 ID 와 zip 안의 경로 — 서버에서 다시 받을 때 그대로 넣는 값),
 * 본문은 글자(본문.txt — 머리에 메일 ID 와 첨부 ID, 메일의 HTML 을 그대로 내려 두지 않는다), 첨부는 바이트 그대로. 같은 이름은 (2)·(3) 을 붙인다.
 */
function zipEntries(it, bodies, files, { mcpUrl = MCP_URL_DEFAULT, at = Date.now(), only = null } = {}) {
  // only(회신 id 의 Set)면 그 회신들만 — 위원 블록의 '본문·첨부 모두 받기'(2026-12-19). 보낸 메일·더한 메일·요약.txt 는 넣지 않고 메일ID.json 은 그 회신들만 적는다.
  if (only) {
    bodies = bodies.filter((b) => only.has(b.messageId));
    files = files.filter((f) => only.has(f.messageId));
  }
  const folders = new Map([[it.id, '00_보낸 메일']]);
  // 더한 메일(같은 일로 뒤에 보낸 메일)은 보낸 메일 바로 뒤에.
  const followups = only ? [] : Array.isArray(it.followups) ? it.followups : [];
  followups.forEach((f, i) => folders.set(f.id, `00_더한 메일 ${i + 1}_${ymd(f.sentAt)}`));
  const replies = [...(it.replies || [])].filter((r) => !only || only.has(r.id)).sort((a, b) => String(a.receivedAt || '').localeCompare(String(b.receivedAt || '')));
  replies.forEach((r, i) => {
    const org = r.key ? String(r.key).replace(/^addr:/, '') : domainOf(r.from?.address) || r.from?.address || '회신';
    folders.set(r.id, `${pad2(i + 1)}_${safeName(org, '회신').slice(0, 40)}_${ymd(r.receivedAt)}`);
  });
  const used = new Set();
  const uniq = (path) => {
    let p = path;
    for (let n = 2; used.has(p.toLowerCase()); n++) p = path.replace(/(\.[^./]*)?$/, (ext) => ` (${n})${ext || ''}`);
    used.add(p.toLowerCase());
    return p;
  };
  const dirOf = (messageId) => folders.get(messageId) || `기타_${safeName(messageId, 'mail').slice(-12)}`;
  // 메일의 첨부 목록(장부) — 본문.txt 머리와 메일ID.json 에 첨부 ID 를 적는다. 본문 속 그림은 첨부가 아니다.
  const attsOf = (messageId) => ((messageId === it.id ? it.attachments : (followups.find((f) => f.id === messageId) || replies.find((r) => r.id === messageId))?.attachments) || []).filter((a) => a && a.id && !a.isInline);
  const summaryName = uniq('요약.txt');
  const idsName = uniq(IDS_FILE);
  const bodyPath = new Map(); // 메일 id → zip 안 본문 경로
  const filePath = new Map(); // 메일 id + 첨부 id → zip 안 첨부 경로
  const entries = [];
  for (const b of bodies) {
    const content = String(b.content ?? '');
    const text = /html/i.test(String(b.contentType || '')) ? htmlToText(content) : content;
    const atts = attsOf(b.messageId);
    const head = [
      `제목: ${b.subject || ''}`, `보낸 사람: ${b.from?.name || ''} <${b.from?.address || ''}>`, `날짜: ${fmtTime(b.receivedAt)}`, `메일 ID: ${b.messageId || ''}`,
      ...(atts.length ? ['첨부:', ...atts.map((a) => `- ${a.name || '(이름 없음)'} · 첨부 ID: ${a.id}`)] : []),
    ].join('\n');
    const name = uniq(`${dirOf(b.messageId)}/본문.txt`);
    if (b.messageId && !bodyPath.has(b.messageId)) bodyPath.set(b.messageId, name);
    entries.push({ name, data: `${head}\n\n${text}\n` });
  }
  for (const f of files) {
    const bytes = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes || []);
    const name = uniq(`${dirOf(f.messageId)}/${safeName(f.name)}`);
    if (f.messageId && f.attachmentId) filePath.set(`${f.messageId}${SEP}${f.attachmentId}`, name);
    entries.push({ name, data: bytes });
  }
  const ids = idsOf(only ? { ...it, followups: [] } : it, replies, { mcpUrl, at, folders, bodyPath, filePath, attsOf });
  return [...(only ? [] : [{ name: summaryName, data: summaryText(it) }]), { name: idsName, data: `${JSON.stringify(ids, null, 2)}\n` }, ...entries];
}

/**
 * 메일ID.json 의 내용 — 보낸 메일(sent)과 회신(replies)마다 messageId(= MCP 의 message_id)·conversationId 와 첨부마다 attachmentId(= attachment_id).
 * file 은 zip 안의 경로(없으면 null — 서버가 주지 않은 큰 첨부(missing)·파일이 아닌 첨부는 ID 로 다시 받는다), body 는 본문.txt 의 경로. howTo 는 다시 받을 때 부를 도구.
 */
function idsOf(it, replies, { mcpUrl, at, folders, bodyPath, filePath, attsOf }) {
  const attList = (messageId) => attsOf(messageId).map((a) => ({
    attachmentId: a.id, name: a.name || '', size: Number.isFinite(+a.size) ? +a.size : null, contentType: a.contentType || '',
    file: filePath.get(`${messageId}${SEP}${a.id}`) || null,
    ...(a.missing ? { missing: true } : {}), ...(a.serverPath ? { serverPath: a.serverPath } : {}),
    // 회신 본문의 링크에서 받은 파일 — MCP 첨부 ID 가 아니다(그 링크 주소에서 받았다).
    ...(a.link ? { link: a.link.url } : {}),
  }));
  const mail = (messageId, m, extra) => ({
    messageId, conversationId: m.conversationId || '', ...extra, webLink: m.webLink || '',
    folder: folders.get(messageId) || '', body: bodyPath.get(messageId) || null, attachments: attList(messageId),
  });
  return {
    v: 1,
    madeAt: new Date(at).toISOString(),
    note: '메일 ID(message_id)·첨부 ID(attachment_id)는 Outlook MCP 서버(mcpUrl)에서 본문·첨부를 다시 받을 때 그대로 넣는 값입니다. file 이 null 인 첨부는 이 zip 에 없습니다 — ID 로 받으세요.',
    mcpUrl: mcpUrl || MCP_URL_DEFAULT,
    howTo: {
      body: 'mail_query_if_emaidID { message_ids: [messageId] }',
      attachmentList: 'mail_attachment_meta { message_ids: [messageId] }',
      attachment: 'mail_attachment_download [{ message_id: messageId, attachment_id: attachmentId }] (save_file:true 면 서버 PC 에 저장, file_path 를 돌려줌)',
    },
    sent: mail(it.id, it, { internetMessageId: it.internetMessageId || '', subject: it.subject || '', from: it.from?.address || '', sentAt: it.sentAt || '' }),
    ...(it.followups?.length ? { followups: it.followups.map((f) => mail(f.id, f, { internetMessageId: f.internetMessageId || '', subject: f.subject || '', sentAt: f.sentAt || '' })) } : {}),
    replies: replies.map((r) => mail(r.id, r, {
      subject: r.subject || '', from: r.from?.address || '', receivedAt: r.receivedAt || '', key: r.key || null, kind: r.kind || 'reply', review: reviewOf(r), counted: r.counted === true,
      ...(r.via ? { via: r.via } : {}),
    })),
  };
}

function summaryText(it) {
  const s = statusOf(it);
  const shown = it.consult ? consultStates(it) : null;
  const heldKeys = new Set(heldOpen(it).map((r) => r.key).filter(Boolean));
  const stateText = (e) => { const state = shown?.get(e.key) || stateOf(e); return shownText(heldKeys.has(e.key) && (state === 'open' || state === 'missing') ? 'held' : state); };
  const done = s.done && (!it.consult || consultSummary(it).done);
  const addr = (a) => (a.name && a.name !== a.address ? `${a.name} <${a.address}>` : a.address || '');
  const lines = [
    `제목: ${it.subject || ''}`,
    `메일 ID: ${it.id || ''}`,
    `보낸 날: ${fmtTime(it.sentAt)}`,
    `받는 사람: ${sentTo(it).map(addr).join(', ')}`,
    ...(it.cc?.length ? [`참조: ${it.cc.map(addr).join(', ')}`] : []),
    ...(it.followups?.length ? ['더한 메일:', ...it.followups.map((f) => `- ${fmtTime(f.sentAt)} · ${f.subject || ''} · 받는 사람 ${(f.to || []).map(addr).join(', ')} · 메일 ID: ${f.id}`)] : []),
    `상태: ${s.responded}/${s.expected} · ${done ? '완료' : '진행 중'}${it.consult ? ` · ${consultSummary(it).text}` : ''}`,
    '',
    '[받을 곳]',
    ...(it.expect || []).map((e) => `- ${e.label || e.key} · ${stateText(e)}${e.by ? ` · ${e.by}` : ''}${e.doneAt ? ` · ${fmtDay(e.doneAt)}` : ''} (${(e.addresses || []).join(', ')})`),
    '',
    '[회신]',
    ...(it.replies || []).map((r) => `- ${fmtTime(r.receivedAt)} · ${r.from?.address || ''} · ${r.kind} · ${REVIEW_TEXT[reviewOf(r)]}${r.counted ? ' · 셈' : ''}${r.via === 'block' ? ' · 메일 보안 알림(block@krs.co.kr — 세지 않음)' : ''} · ${r.subject || ''} · 메일 ID: ${r.id}`),
    '',
    `(메일 ID·첨부 ID 는 ${IDS_FILE} 과 각 본문.txt 머리에 — 서버에서 본문·첨부를 다시 받을 때 씁니다)`,
  ];
  return `${lines.join('\n')}\n`;
}

async function defaultCopy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * 적어 둔 내려받기({ id, at })를 다운로드 폴더에서 지운다 — 이 확장이 그때 시작한 것만(기록을 지운 뒤 id 가 다시 쓰였을 수 있다). 이미 없거나 취소한 것은 지운 것으로 세지 않는다.
 * → { removed, left: 못 지운 기록, lost: 크롬의 다운로드 기록이 없어 찾지 못한 수 }
 */
async function defaultRemoveDownloads(list) {
  const api = globalThis.chrome?.downloads;
  const out = { removed: 0, left: [], lost: 0 };
  for (const rec of list) {
    const find = async () => (await api.search({ id: rec.id }))[0];
    try {
      const d = await find();
      const started = Date.parse(d?.startTime);
      if (!d || d.byExtensionId !== chrome.runtime.id || started > rec.at + 60_000 || started < rec.at - 3_600_000) { out.lost++; continue; }
      if (d.state === 'in_progress') { out.left.push(rec); continue; }
      if (d.state === 'complete') {
        try {
          await api.removeFile(rec.id);
          out.removed++;
        } catch {
          if ((await find())?.exists) { out.left.push(rec); continue; }
        }
      }
      await api.erase({ id: rec.id });
    } catch {
      out.left.push(rec);
    }
  }
  return out;
}

/** 바이트를 파일로 내려받는다 — 확장의 downloads 권한으로(저장 위치를 묻는다), 없으면 링크를 눌러서(rndpanel.js defaultDownload 와 같은 방식). → 내려받기 id(없으면 undefined) */
async function defaultDownload({ name, bytes, mime = 'application/octet-stream' }) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    if (globalThis.chrome?.downloads?.download) {
      return await chrome.downloads.download({ url, filename: name, saveAs: true });
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
