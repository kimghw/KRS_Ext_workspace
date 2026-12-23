// 메일 탭(회신 추적)의 조립 — sidepanel.js 가 import 하는 mailtrack/ 의 유일한 입구(서류 탭 mailview.js 는 mountMailDocs 만 — 2026-12-20).
// 장부(store/book.js + model.js normalizeBook) · 금고(store/vault.js, IndexedDB krsMailtrack) · Outlook MCP 어댑터(mcp/outlook.js) 를 sync.js 에 꽂고,
// 그 sync 를 화면(panel.js)에 넣는다. 화면은 sync·장부·금고·MCP 를 import 하지 않으므로 무엇을 쓸지는 여기서만 정한다.
//
// 2026-10-15 사용자 지정: "별도 폴더에 작성합니다 … 지금 프로젝트와 가능한 분리해서 작성해 주시기 바랍니다". 그래서 바깥(sidepanel.js)과 닿는 곳은
// createMailPanel 하나다. 공문 탭에서 보낸 자문 메일은 registerConsult 로 전달받는다.
//
// 만들기만 해서는 아무것도 부르지 않는다 — 장부는 처음 읽을 때 chrome.storage 를, 금고는 처음 쓸 때 IndexedDB 를, 어댑터는 처음 부를 때 fetch 를 본다.
// test/wiring.test.mjs 가 jsdom(indexedDB·네트워크 없음)에서 sidepanel.js 를 통째로 import 하므로 import·생성·wire() 시점에는 그것들을 건드리면 안 된다.
//
//   import { createMailPanel } from './mailtrack/index.js';
//   const mail = createMailPanel({ root: $('mail'), $, escapeHtml, logEvent, flash, copyText });
//   mail.wire();  …  mail.show() / mail.hide() / mail.reload()

import { createMailPanel as createPanel, icon } from './panel.js';
import { mountDocsTab } from './docstab.js';
import { createSync } from './sync.js';
import { createHandoffAgent } from './handoffagent.js';
import { normalizeBook, DEFAULTS } from './model.js';
import { createBook } from './store/book.js';
import { createVault } from './store/vault.js';
import { createOutlook } from './mcp/outlook.js';
import { fetchLink, originPattern } from './links.js';

/**
 * 회신 본문의 링크를 받을 때 쓰는 사이트 접근 권한(2026-12-18) — manifest 의 optional_host_permissions `<all_urls>`(캡처·메일 가져오기와 같은 선택 권한) 안에서 **그 사이트만**.
 * has: 그 링크의 사이트에 이미 닿는가(묻지 않는다 — 갱신이 저절로 받을 때. 캡처로 모든 사이트를 허용한 PC 면 닿는다).
 * ask: 없으면 그 사이트('https://host/*')만 묻는다(사람이 '다시 받기'·'받기'를 누를 때만 — 사용자 동작 안이어야 한다). fable·astra 와 정함: 넘겨 주기(리디렉션)는
 * 따라가지 않으므로(links.js fetchLink) 그 사이트 하나면 된다 — 모든 사이트를 묻지 않는다.
 * 권한 API 가 없는 곳(검사·jsdom)에서는 닿는다고 본다 — fetch 가 정한다. 부를 때 chrome 을 본다(import·생성 때는 보지 않는다). api 는 검사용 바꿔 끼우기.
 */
export function siteAccess(api = () => globalThis.chrome?.permissions) {
  const has = async (url) => {
    const p = api();
    if (!p?.contains) return true;
    const origin = originPattern(url);
    try { return !!origin && !!(await p.contains({ origins: [origin] })); } catch { return false; }
  };
  const ask = async (url) => {
    const p = api();
    if (!p?.request) return true;
    const origin = originPattern(url);
    if (!origin) return false;
    if (await has(url)) return true;
    try { return !!(await p.request({ origins: [origin] })); } catch { return false; }
  };
  return { has, ask };
}

/**
 * 메일 탭 하나를 조립한다. deps 는 panel.js createMailPanel 의 것(root · connRoot · $ · escapeHtml · logEvent · flash · copyText · download · openTab · now · confirmMs)에
 * 검사용 바꿔 끼우기 몇 개를 더한 것 — 모두 생략할 수 있고, 생략하면 확장의 진짜 것(chrome.storage.local · IndexedDB · 전역 fetch)을 처음 쓸 때 본다.
 * @param {object} deps
 * @param {{get: Function, set: Function}} [deps.storage] 장부 저장소(기본 chrome.storage.local)
 * @param {object} [deps.vaultBackend] 금고 뒷단(store/vault.js idbBackend() · memoryBackend(); 기본은 처음 쓸 때 만드는 idbBackend)
 * @param {typeof fetch} [deps.fetch] MCP 를 부를 fetch(기본 전역 fetch — rerp/mcp.js 가 부를 때 본다)
 * @param {object} [deps.merge] ooxml/merge.js 모듈(기본은 처음 병합할 때 import)
 * @param {() => number} [deps.now] 시각 — sync 와 화면이 같이 쓴다
 * @param {Function} [deps.askConsultReceipt] 자문 회신 단서 → Claude CLI의 검증된 서류 판정
 * @param {Function} [deps.readConsultGroups] 공문 카드의 발송 기록을 읽고 메일별 추적 묶음을 찾는 함수를 돌려준다.
 * @param {Function} [deps.readConsultSends] 공문 카드의 발송 기록 [{ at, to, subject, assignments, batch? }]. 등록이 빠진 자문 메일을 새로고침 때 채운다.
 * @param {Function} [deps.consultRound] 자문 카드의 차수. 확인할 수 없으면 0.
 * @param {Function} [deps.consultSeries] 라운드가 이어진 자문 카드들의 공통 열쇠(목록이 같은 자문의 라운드를 붙여 세운다). 확인할 수 없으면 ''.
 * @param {Function} [deps.readConsultText] 이 PC에서 PDF·이미지 글자 읽기
 * @param {{ buildPdf?: Function, toPdf?: Function, expert?: Function }} [deps.consultBundle] 자문 서류 합본(consultbundle.js) — PDF 묶기·워드 → PDF(이 PC 의 Word)·위원의 성명·소속
 * @param {Function} [deps.askMailAsks] 일반 메일의 받을 것 제안(보낸 메일 → Claude CLI, input.yaml mailAsk — ../src/mailasks.js)
 * @param {Function} [deps.askMailReceipt] 일반 메일의 회신 확인(받을 곳 한 곳의 회신 단서 → Claude CLI, input.yaml mailReceipt)
 * @param {Function} [deps.askMailReply] 새 회신의 수락·거부 판정(회신 한 통 → Claude CLI, input.yaml mailReply — judge.js, 2026-12-18)
 * @param {{ plan: Function, way: Function, send: Function, find: Function, title: Function, lines: Function }} [deps.consultHandoff] 자문 서류 송부(2026-12-19 — ../src/consultsend.js createConsultSend, 행위 mail.handoff). 없으면 송부 단추가 없다
 * @param {{ of: Function, read: Function, link: Function }} [deps.consultDocs] 자문 메일의 공문(2026-12-24 — ../src/consultdoc.js). 없으면 목록 카드에 공문 줄이 없다.
 * @param {typeof fetch} [deps.linkFetch] 회신 본문의 링크를 내려받을 fetch(기본 전역 fetch — 받을 때 본다, links.js fetchLink 가 쿠키 없이 부른다)
 * @param {{ has: (url: string) => Promise<boolean>, ask: (url: string) => Promise<boolean> }} [deps.linkAccess] 링크 사이트 접근 권한(기본 chrome.permissions — siteAccess)
 * @param {Function} [deps.renderPdf] 미리보기(preview.js)의 PDF 쪽 그림 — (bytes, { width, maxPages, signal, onPage(Blob, i, total) }) → { total, shown }(sidepanel.js 가 doctext/browser.js pdfPreviewPages 를 꽂는다)
 * @returns {{ wire: () => void, show: () => Promise<void>, hide: () => void, reload: () => Promise<any>, loadSettings: () => Promise<void>, registerConsult: (payload: object) => Promise<object>, consultOpinions: (order: Function, opts?: object) => Promise<object>, state: () => object }}
 */
export function createMailPanel(deps = {}) {
  const { storage, vaultBackend, fetch, merge, linkFetch, linkAccess, readConsultGroups, readConsultSends, ...view } = deps;
  const access = linkAccess || siteAccess();
  const getLink = typeof linkFetch === 'function' ? linkFetch : (...a) => globalThis.fetch(...a);
  const logEvent = typeof deps.logEvent === 'function' ? deps.logEvent : null;

  const book = createBook({ normalize: normalizeBook, ...(storage ? { storage } : {}) });
  const vault = createVault(vaultBackend || undefined);
  let sync = null;
  // 어댑터는 MCP 주소·계정을 부를 때마다 장부의 설정에서 읽는다(설정을 바꾸면 다음 부름부터). sync.book() 은 만들 때부터 기본 장부를 들고 있지만,
  // 어댑터가 sync 보다 먼저 서므로 그 사이에 불려도 model.js 기본값으로 답하게 한다.
  const settings = () => sync?.book()?.settings || DEFAULTS;
  const outlook = createOutlook({ url: () => settings().mcpUrl, userEmail: () => settings().userEmail, ...(fetch ? { fetch } : {}) });
  sync = createSync({
    outlook, book, vault, readConsultGroups, readConsultSends,
    // 메일 보안의 결과 탭을 열되 지금 보는 탭은 그대로 둔다. 창이 여럿이면 같은 확인 구간을 한 창만 처리한다.
    requestAccept: (url) => view.openTab ? view.openTab(url, { active: false }) : chrome.tabs.create({ url, active: false }),
    acceptLock: (fn) => globalThis.navigator?.locks?.request
      ? navigator.locks.request('mailtrack-auto-accept', fn) : fn(),
    ...(merge ? { merge } : {}),
    ...(typeof deps.now === 'function' ? { now: deps.now } : {}),
    // 등록·갱신·서버에 저장·병합의 기록은 화면이 남긴다(한 일마다 한 줄) — sync 는 화면이 모르는 것(금고 지우기 실패)만 이 줄로 말한다.
    log: logEvent ? (ok, text, data) => logEvent('mail', ok, text, data) : () => {},
    // 회신 본문의 링크 받기(links.js) — 권한이 이미 있는 사이트만 저절로 받고, 없으면 묻지 않고 '권한 없음'으로 남긴다(묻기는 화면의 '다시 받기').
    linkFetch: (url, hint = {}) => fetchLink(url, { fetch: getLink, allowed: access.has, text: hint.text || '' }),
  });
  const handoff = deps.consultHandoff;
  const handoffAgent = handoff?.approve && handoff?.sendApproved ? createHandoffAgent({
    handoff, sync, bundle: deps.consultBundle, loadBook: book.load, storage, now: deps.now,
    lock: deps.handoffLock || (fn => navigator.locks.request('mailtrack-handoff', fn)),
  }) : null;
  return createPanel({ ...view, sync, handoffAgent, grantLink: access.ask });
}

/**
 * 위원이 보내온 서류 전체를 보는 탭(mailview.html — 2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯")을 조립한다 — 장부·금고를 읽기만 하고
 * 확인은 포트로 패널에 맡긴다(docstab.js). mailview.js 가 import 하는 유일한 것. 생략한 것은 확장의 진짜 것(chrome.storage.local · IndexedDB · storage.session · runtime.connect).
 * @param {{ doc: Document, token: string, renderPdf?: Function, storage?: object, onChanged?: Function, vaultBackend?: object, session?: object,
 *   connect?: (name: string) => object, openTab?: (url: string) => any, pdf?: { ready: Function, office: Function, image: Function } }} deps
 *   pdf — 미리보기를 PDF 본으로 볼 때 아직 바꾸지 않은 문서를 이 탭에서 바꿀 변환기(2026-12-20 — pdfs.js createPdfs 의 ready·office·image)
 */
export function mountMailDocs({ doc, token, renderPdf = null, storage, onChanged, vaultBackend, session, connect, openTab, pdf = null } = {}) {
  const book = createBook({ normalize: normalizeBook, ...(storage ? { storage } : {}), ...(onChanged ? { onChanged } : {}) });
  const vault = createVault(vaultBackend || undefined);
  return mountDocsTab({
    doc, token, book, vault, renderPdf, icon, pdf,
    session: session || globalThis.chrome?.storage?.session,
    connect: connect || ((name) => globalThis.chrome.runtime.connect({ name })),
    openTab: openTab || ((url) => globalThis.chrome?.tabs?.create({ url })),
  });
}
