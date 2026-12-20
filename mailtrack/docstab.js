// 위원이 보내온 서류 전체를 브라우저 탭에서 본다(2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯") — 사이드 패널의 덮개는 좁아서,
// 위원 블록의 '서류 보기'와 목록 위원 줄의 서류 아이콘이 이 탭(mailview.html)을 연다. 파일 하나 미리보기(서류 줄의 파일 이름·첨부 줄)는 그대로 패널 덮개다.
//
//   패널(createDocsTabs) — 열 것(메일 id · 위원 주소 · 보이는 이름)을 chrome.storage.session 의 열쇠 하나(mailDocs:<토큰>)에 적고 mailview.html#<토큰> 을
//                          지금 탭 바로 옆에 연다. 같은 위원을 다시 누르면 열어 둔 그 탭으로 가서 다시 읽게 한다.
//   탭(mountDocsTab)     — 그 열쇠로 장부(chrome.storage.local)·금고(IndexedDB)에서 직접 읽어 합본 차례(consultbundle.js previewGroups)로 그린다(preview.js 의 page 모드).
//                          파일을 만들거나 저장하지 않는다. 패널을 닫아도 보이고, 새로고침(F5)하면 다시 읽는다.
//   확인                 — 장부를 고치는 것은 패널뿐이다(gmopinionbox.js 의 검토 탭과 같은 꼴): 탭은 포트(mail-docs:<토큰>)로 '확인' 을 보내고 패널이 consultview.js
//                          setConfirm 으로 남긴다. 탭은 장부가 바뀌는 것(storage.onChanged)을 보고 단추를 다시 그린다 — 패널에서 확인해도 따라간다.
//                          탭을 연 뒤 새 회신으로 서류가 바뀌었으면 확인 대신 '다시 읽기'(본 것과 다른 서류를 확인하지 않게).
//                          메일 탭이 열린 패널이면 어느 패널이든 받는다 — 그 탭을 언제 열었든(패널을 닫았다 다시 열었거나 새로 읽힌 뒤 · 다른 창의 패널이 연 탭도,
//                          열쇠가 storage.session 에 있으면). 탭은 먼저 인사한 패널 하나에게만 보내 장부에 한 번 남는다. 패널을 잃으면 패널이 메일 탭을 열 때
//                          (DOCS_PANEL_UP) 다시 잇는다 — 서류 보기를 다시 누를 일이 없다(2026-12-20 사용자 지정: "이거 확인이 안되네. 에러 가 남, 당연이 확인이 되어야지").
//   서류 줄 하나         — 서류 줄의 파일 이름도 이 탭으로 연다(2026-12-20 사용자 지정: "탭에서 미리 보기 해주고, 여기서 확인할 수 있는 기능도 버튼도 추가해줘"). 열쇠에 서류 줄
//                          이름(label)이 더 붙고, 탭은 그 줄의 파일만 그리며 머리에 그 줄의 상태와 '이 서류 확인'(consultview.js setRowConfirm — 사람이 보고 수신으로 정한다).
//                          포트가 무엇을 확인하는지는 패널이 연 열쇠로 정한다(탭이 보낸 줄 이름을 믿지 않는다).
//
// import·생성 때는 chrome 을 보지 않는다 — 패널 쪽은 open()·listen() 을 부를 때, 탭 쪽은 mount 할 때.
import { consultPeople, rowConfirmable, rowLabels } from './consult.js';
import { fileOfRow, newestFirst, previewGroups } from './consultbundle.js';
import { createPreview } from './preview.js';
import { createPdfs } from './pdfs.js';

/** 탭 문서(확장 안의 경로). */
export const DOCS_PAGE = 'mailview.html';
/** 탭 → 패널 포트 이름의 머리. */
export const DOCS_PORT = 'mail-docs:';
/** 패널이 메일 탭을 열 때 확장 안에 알리는 메시지(runtime.sendMessage) — 패널을 잃은 서류 탭이 이것을 보고 다시 잇는다. */
export const DOCS_PANEL_UP = 'mail-docs-panel';
/** chrome.storage.session 열쇠. */
export const docsKey = (token) => 'mailDocs:' + token;
const TOKEN = /^[0-9a-f-]{36}$/i;
/** 탭이 '확인' 에 패널의 답을 기다리는 시간 — 넘기면 '늦습니다'(패널이 없다고 하지 않는다). 장부 쓰기는 보통 1초 안이다. */
const ASK_MS = 10000;
/** 포트를 연 뒤 패널의 인사(hello)를 기다리는 시간 — 오지 않으면 메일 탭이 열린 패널이 없다. */
const HELLO_MS = 1500;
/** 탭에서 PDF 한 파일을 그리는 쪽 수(패널 덮개는 preview.js PAGE_LIMIT). */
const TAB_PAGES = 200;
/** 메일 탭이 열린 패널이 없을 때 — 패널이 메일 탭을 열면 탭이 스스로 다시 이어 이 글을 지운다(2026-12-20 — 서류 보기를 다시 누르게 하지 않는다). */
const NO_PANEL = '사이드 패널에서 메일 탭을 열면 확인할 수 있습니다.';
/** 붙은 패널이 기다리는 시간 안에 답하지 않았을 때 — 늦게라도 남으면 장부가 바뀐 것을 보고 이 글을 지운다. */
const SLOW = '패널의 답이 늦습니다 — 잠시 뒤 단추가 바뀌는지 보고, 그대로면 다시 눌러 주세요.';
const short = (e) => String(e?.message || e || '').slice(0, 200);
const readable = (p) => !!p?.attachments?.some((a) => !a.gone);

/* ------------------------------------------------------------ 패널 쪽 */

/**
 * 패널이 서류 탭을 연다. setConfirm(id, 주소, on) · setRowConfirm(id, 주소, 서류 줄, on) 은 consultview.js 의 것(장부에 남기고 확인했는지 돌려준다).
 * runtime·session·tabs 는 부를 때 보는 chrome API(검사는 흉내를 준다), openTab 은 tabs.create 가 없을 때.
 * onLeave(f) 는 패널이 닫힐 때 f 를 부르게 다는 것(사이드 패널 window 의 pagehide), panelId 는 이 패널의 이름(인사·확인의 받는 이 — 없으면 만든다).
 * @returns {{ can: () => boolean, open: (spec: { id: string, address: string, title: string, label?: string }) => Promise<boolean>, listen: () => void, forget: (id: string) => void }}
 */
export function createDocsTabs({
  setConfirm,
  setRowConfirm = null,
  runtime = () => globalThis.chrome?.runtime,
  session = () => globalThis.chrome?.storage?.session,
  tabs = () => globalThis.chrome?.tabs,
  windows = () => globalThis.chrome?.windows,
  openTab = null,
  newToken = () => globalThis.crypto.randomUUID(),
  onLeave = (f) => globalThis.addEventListener?.('pagehide', f),
  panelId = null,
} = {}) {
  // 토큰 → { id, address, title, label, tab, ports } — label 이 있으면 서류 줄 하나의 탭. 이 패널이 연 탭과, 이 패널이 열지 않았지만 열쇠가 storage.session 에 있어
  // 받아들인 탭(패널을 닫았다 다시 열었거나 새로 읽힌 뒤 · 다른 창의 패널이 연 탭 — connect). 받아들인 탭도 같은 위원을 누르면 그 탭으로 간다.
  const opened = new Map();
  let listening = false, leaving = false, me = panelId;
  /** 이 패널의 이름 — 탭은 먼저 인사한 패널 하나에게만 확인을 보낸다(패널이 여럿이어도 장부에 한 번). */
  const myId = () => (me ??= globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2));

  /** 탭으로 열 수 있는가 — 확장 안(chrome.runtime·storage.session)에서만. 아니면 부르는 쪽이 패널 덮개로 연다. */
  const can = () => !!(runtime()?.getURL && runtime()?.onConnect && session()?.set);

  function listen() {
    if (listening) return;
    const rt = runtime();
    const ev = rt?.onConnect;
    if (!ev?.addListener) return;
    ev.addListener(connect);
    listening = true;
    // 패널을 잃은 서류 탭(닫았다 다시 연 패널 · 이 패널보다 먼저 연 탭)에게 메일 탭이 열렸다고 알린다 — 탭이 다시 이어 빨간 글을 지운다. 받는 탭이 없으면 그만.
    try { rt.sendMessage?.({ op: DOCS_PANEL_UP })?.catch?.(() => {}); } catch { /* 받는 곳이 없다 */ }
    // 패널이 닫힐 때 붙은 탭에 알린다 — 다른 창의 패널이 남아 있으면 탭이 곧바로 그 패널로 다시 잇는다(알리지 못해도 탭은 답이 늦으면 다음에 다시 잇는다).
    try { onLeave?.(bye); } catch { /* 알리지 못해도 된다 */ }
  }

  function bye() {
    leaving = true;
    for (const r of opened.values()) {
      for (const port of r.ports) {
        try { port.postMessage({ op: 'bye', panel: myId() }); } catch { /* 이미 끊겼다 */ }
      }
    }
  }

  /** 위원의 서류 탭(label 이 있으면 그 서류 줄의 파일 하나)을 연다 — 이미 열어 둔 탭이면 그 탭으로 가서 다시 읽게. 열었으면 true — 확장 밖이거나 열지 못하면 false. */
  async function open({ id, address, title, label = '' }) {
    if (!can() || !id || !address) return false;
    listen();
    label = String(label || '');
    let token = [...opened].find(([, r]) => r.id === id && r.address === address && r.label === label)?.[0];
    if (!token) opened.set((token = newToken()), { id, address, title, label, tab: null, ports: new Set() });
    const r = opened.get(token);
    r.title = title;
    await session().set({ [docsKey(token)]: { id, address, title: String(title || ''), ...(label ? { label } : {}) } });
    const url = runtime().getURL(DOCS_PAGE) + '#' + token;
    const t = tabs();
    if (r.tab != null && t?.get) {
      const tab = await t.get(r.tab).catch(() => null);
      if (tab?.url === url) {
        for (const port of r.ports) {
          try { port.postMessage({ op: 'reload' }); } catch { r.ports.delete(port); }
        }
        await t.update(tab.id, { active: true });
        await windows()?.update?.(tab.windowId, { focused: true })?.catch?.(() => {});
        return true;
      }
    }
    let tab = null;
    if (t?.create) {
      const [now] = await (t.query?.({ active: true, currentWindow: true }) ?? Promise.resolve([])).catch(() => []);
      tab = await t.create({ url, ...(now ? { windowId: now.windowId, index: now.index + 1 } : {}) });
    } else if (typeof openTab === 'function') {
      tab = await openTab(url);
    } else {
      return false;
    }
    r.tab = tab?.id ?? null;
    return true;
  }

  function connect(port) {
    if (!port?.name?.startsWith(DOCS_PORT) || leaving) return;
    const token = port.name.slice(DOCS_PORT.length);
    const r = opened.get(token);
    if (r) return attach(r, port);
    void adopt(token, port);
  }

  /**
   * 이 패널이 열지 않은 탭 — 패널을 닫았다 다시 열었거나 새로 읽힌 뒤, 또는 다른 창의 패널이 연 탭. 열쇠가 storage.session 에 있으면 이 확장의 패널이 연 탭이니
   * (session 은 확장 안에서만 읽힌다) 받아들인다. 없으면(완료·등록 지우기로 버렸거나 브라우저를 다시 열었다) 뗀다 — session 은 모든 패널이 같이 보므로 다른 패널도 받지 않는다.
   * 크롬에서는 받은 쪽 하나가 포트를 떼면 탭의 포트가 끊긴다 — 그래서 열쇠가 있는 탭은 떼지 않는다(2026-12-20 — 다른 창의 패널이 떼어 확인이 안 되던 것).
   */
  async function adopt(token, port) {
    let closed = false;
    port.onDisconnect.addListener(() => { closed = true; });
    let rec = null;
    try { rec = TOKEN.test(token) ? (await session()?.get?.(docsKey(token)))?.[docsKey(token)] || null : null; } catch { rec = null; }
    if (closed || leaving) return;
    let r = opened.get(token);
    if (!r) {
      if (!rec?.id || !rec.address) {
        try { port.disconnect(); } catch { /* 이미 끊겼다 */ }
        return;
      }
      opened.set(token, (r = { id: rec.id, address: rec.address, title: String(rec.title || ''), label: String(rec.label || ''), tab: null, ports: new Set() }));
    }
    attach(r, port);
  }

  function attach(r, port) {
    r.ports.add(port);
    if (port.sender?.tab?.id != null) r.tab = port.sender.tab.id;
    port.onDisconnect.addListener(() => r.ports.delete(port));
    port.onMessage.addListener((msg) => { void message(r, port, msg); });
    try { port.postMessage({ op: 'hello', panel: myId() }); } catch { r.ports.delete(port); }
  }

  async function message(r, port, msg) {
    if (msg?.op !== 'confirm') return;
    // 탭은 먼저 인사한 패널 하나에게만 보낸다(to) — 다른 패널도 같은 포트로 받지만 남기지 않는다.
    if (msg.to != null && msg.to !== myId()) return;
    let reply;
    try {
      // 서류 줄의 탭은 그 줄만, 위원의 탭은 위원만 — 패널이 연 열쇠(r)로 정한다.
      if (r.label && typeof setRowConfirm !== 'function') throw new Error('이 패널은 서류 줄을 확인할 수 없습니다');
      const on = r.label ? await setRowConfirm(r.id, r.address, r.label, !!msg.on) : await setConfirm(r.id, r.address, !!msg.on);
      reply = { op: 'done', rid: msg.rid, ok: true, on: !!on };
    } catch (e) {
      reply = { op: 'done', rid: msg.rid, ok: false, error: `확인을 남기지 못했습니다 — ${short(e)}` };
    }
    try { port.postMessage(reply); } catch { r.ports.delete(port); }
  }

  /** 이 메일의 탭 열쇠를 버린다(완료·등록 지우기 — 받아들인 탭의 열쇠도) — 열린 탭은 장부가 바뀐 것을 보고 스스로 비운다. */
  function forget(id) {
    for (const [token, r] of [...opened]) {
      if (r.id !== id) continue;
      opened.delete(token);
      try { session()?.remove?.(docsKey(token))?.catch?.(() => {}); } catch { /* 열쇠는 브라우저를 닫으면 없어진다 */ }
    }
  }

  return { can, open, listen, forget };
}

/* ------------------------------------------------------------ 탭 쪽 */

const pad2 = (n) => String(n).padStart(2, '0');
/** 2026-12-19 14:03 — 패널(panel.js fmtTime)과 같은 꼴. */
function fmtTime(x) {
  const d = new Date(x);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 회신 id → 받은 때({ at, text }) — consultview.js receivedOf 와 같다(같은 이름의 판을 늦게 받은 것부터). */
const receivedOf = (item) => (src) => {
  const r = (item.replies || []).find((x) => x.id === src);
  return r ? { at: Date.parse(r.receivedAt) || 0, text: r.receivedAt ? fmtTime(r.receivedAt) : '' } : null;
};

/** 볼 수 없게 된 까닭(없으면 '') — 메일·위원·받아 둔 첨부. 줄 탭의 까닭(그 줄이 없음 · 파일을 짚지 못함)은 mountDocsTab 의 rowWhy. */
function goneWhy(item, person) {
  if (!item) return '이 메일을 장부에서 찾지 못했습니다 — 등록을 지웠을 수 있습니다.';
  if (item.cleanedAt) return '이 메일을 완료하면서 받아 둔 파일을 지웠습니다.';
  if (!item.consult || !person) return '이 위원을 찾지 못했습니다 — 받을 곳에서 뺐을 수 있습니다.';
  if (!readable(person)) return '받아 둔 첨부가 없습니다.';
  return '';
}

/**
 * 서류 탭 한 장을 그린다(mailview.js → index.js mountMailDocs 가 장부·금고를 꽂아 부른다).
 * @param {{ doc: Document, token: string, session: { get: Function }, connect: (name: string) => object,
 *   book: { load: () => Promise<object>, onChange?: (cb: (book: object) => void) => () => void }, vault: { files: (itemId: string) => Promise<object[]> },
 *   renderPdf?: Function|null, icon?: (name: string) => string, openTab?: ((url: string) => any)|null, lastError?: () => any,
 *   onPanel?: (cb: () => void) => void, askMs?: number, helloMs?: number }} deps
 *   onPanel — 패널이 메일 탭을 열었다는 알림(DOCS_PANEL_UP)을 들을 곳(기본 chrome.runtime.onMessage). askMs·helloMs — 기다리는 시간(검사가 줄인다).
 * @returns {Promise<{ reload: () => void, state: () => object }|null>}
 */
export async function mountDocsTab({
  doc, token, session, connect, book, vault, renderPdf = null, icon = () => '', openTab = null, lastError = () => globalThis.chrome?.runtime?.lastError, pdf = null,
  onPanel = (cb) => globalThis.chrome?.runtime?.onMessage?.addListener?.((m) => { if (m?.op === DOCS_PANEL_UP) cb(); }),
  askMs = ASK_MS, helloMs = HELLO_MS,
}) {
  const app = doc.getElementById('app');
  const plain = (text) => {
    app.replaceChildren(Object.assign(doc.createElement('p'), { className: 'mt-docs-tab-empty', textContent: text }));
    return null;
  };
  if (!TOKEN.test(String(token || ''))) return plain('사이드 패널 메일 탭의 ‘서류 보기’를 눌러 열어 주세요.');
  let rec = null;
  try { rec = (await session.get(docsKey(token)))?.[docsKey(token)] || null; } catch { rec = null; }
  if (!rec?.id || !rec.address) return plain('열 서류를 찾지 못했습니다 — 브라우저를 다시 열었다면 사이드 패널 메일 탭에서 ‘서류 보기’를 다시 눌러 주세요.');
  const who = rec.title || rec.address.split('@')[0];
  // 서류 줄 하나의 탭(2026-12-20 사용자 지정: "탭에서 미리 보기 해주고, 여기서 확인할 수 있는 기능도 버튼도 추가해줘") — 그 줄의 파일만 그리고 머리의 확인은 그 줄의 것.
  const rowMode = !!rec.label;
  const allTitle = `${who} — 받은 서류 전체`;
  // 머리 제목 — 줄 탭은 읽은 뒤 그 줄의 파일 이름.
  let head = rowMode ? rec.label : allTitle;
  doc.title = rowMode ? `${rec.label} — ${who}` : allTitle;
  // 미리보기는 PDF 본으로(2026-12-20 사용자 지정: "미리보기는 PDf 본을 보면 될거 같은데" — pdfs.js): 패널이 바꿔 둔 것을 금고에서 찾고, 없으면 이 탭에서 바꿔 담는다
  // (pdf — 다리의 LibreOffice·브라우저 그림, mailview.js 가 꽂는다. 없거나 설치하지 않은 PC 면 예전처럼 글·표·그림으로). 연 위원의 메일이 지워졌거나 완료됐으면 담지 않는다.
  const pdfs = createPdfs({ store: vault, ...(pdf || {}), alive: (id) => !!item && item.id === id && !item.cleanedAt && !gone });
  const preview = createPreview({ host: app, icon, openTab, renderPdf, page: true, pageLimit: TAB_PAGES, pdfOf: (bytes, opts) => pdfs.pdfOf(bytes, opts) });

  // shown: 그려 둔 서류(위원의 지문 stamp, 줄 탭이면 그 줄이 짚은 파일 이름 name). item·person·row: 장부의 지금 것.
  let shown = null, item = null, person = null, row = null, gone = '';

  async function read(b = null) {
    const got = b || (await book.load());
    const it = (got?.items || []).find((x) => x.id === rec.id) || null;
    const p = it?.consult ? consultPeople(it).find((x) => x.address === rec.address) || null : null;
    const r = p && rowMode ? p.rows.find((x) => x.label === rec.label) || null : null;
    return { item: it, p, row: r };
  }
  const take = (now) => { item = now.item; person = now.p; row = now.row; };

  /** 줄 탭에서 볼 수 없는 까닭 — 그 줄이 없어졌거나 검사가 파일을 짚지 못했다. */
  const rowWhy = (r) => (!r ? '이 서류 줄을 찾지 못했습니다 — 받을 서류가 바뀌었을 수 있습니다. 패널에서 다시 눌러 주세요.'
    : !r.name ? '검사가 이 서류의 파일을 짚지 못했습니다 — 패널의 서류 보기로 받은 서류 전체를 보세요.' : '');
  /** 줄 탭 머리의 상태 한 줄 — 수신 · 확인 필요 — 까닭 · 수신 — 2026-12-20 02:15 직접 확인. */
  const rowLine = () => (!row ? '' : `${rowLabels[row.state] || ''}${row.manual ? ` — ${fmtTime(row.manual.at)} 직접 확인` : row.note ? ` — ${row.note}` : ''}`);
  /** 그려 둔 뒤 볼 서류가 바뀌었는가 — 위원의 받은 서류(stamp), 줄 탭이면 그 줄이 짚은 파일도. */
  const moved = () => person.stamp !== shown.stamp || (rowMode && (row?.name || '') !== shown.name);

  const reloadAct = (title) => ({ label: '다시 읽기', pressed: false, title, run: async () => { void reload(); } });
  /** 지금 장부의 확인 — 위원의 탭은 위원, 줄 탭은 그 줄의 직접 확인. */
  const confirmedNow = () => (rowMode ? !!row?.manual : !!person?.confirm);
  // 머리의 빨간 알림 — { text, gone(패널 없음: 패널이 붙으면 지운다), before(누를 때의 확인: 장부의 확인이 바뀌면 지운다) }.
  let notice = null;
  /** 확인을 패널에 보내고(포트) 장부를 다시 읽어 머리를 고친다. 안 되면 까닭을 머리에 — 패널 없음 · 늦음 · 장부에 남기지 못함을 가려 말한다. */
  const confirmRun = (on) => async () => {
    const before = confirmedNow();
    const got = await ask(on);
    if (!got.ok) {
      notice = { text: got.error || NO_PANEL, gone: !!got.gone, before };
      paint();
      return null;
    }
    notice = null;
    take(await read());
    paint();
    return null;
  };

  /**
   * 머리 단추 — 볼 서류가 있을 때만. 탭을 연 뒤 서류가 바뀌었으면 '다시 읽기'. 위원의 탭은 확인 / 확인함 ✓ / 다시 확인(위원),
   * 줄 탭은 이 서류 확인 / 확인함 ✓ / 다시 확인(그 줄 — 확인 필요·판독 불가·미수신 줄과 이미 정한 줄만, consult.js rowConfirmable).
   */
  function action() {
    if (!person) return null;
    if (!shown) {
      // 줄 탭을 열 때 검사가 파일을 짚지 못했는데 그 뒤(다시 검사) 짚었다.
      return rowMode && gone && !goneWhy(item, person) && row?.name ? reloadAct('검사가 이 서류의 파일을 짚었습니다 — 다시 읽으세요') : null;
    }
    if (gone) return null;
    if (moved()) return reloadAct('이 탭을 연 뒤 새 회신으로 받은 서류가 바뀌었습니다 — 다시 읽은 뒤 확인하세요');
    if (rowMode) {
      if (!rowConfirmable(item, person, row)) return null;
      const on = !!row.manual;
      return {
        label: on ? '확인함 ✓' : row.manualStale ? '다시 확인' : '이 서류 확인', pressed: on,
        title: on ? '직접 확인함 — 누르면 풀고 검사 결과대로 봅니다' : '이 서류를 보고 수신으로 정합니다 — 다시 검사해도 그대로이고, 새 회신이 와도 이 파일이 남아 있으면 그대로입니다',
        run: confirmRun(!on),
      };
    }
    const on = !!person.confirm;
    return {
      label: on ? '확인함 ✓' : person.confirmStale ? '다시 확인' : '확인', pressed: on,
      title: on ? '확인함 — 누르면 확인을 풉니다' : '보내온 서류를 보고 확인했다고 표시합니다 — 확인한 위원만 행정지원에게 송부할 수 있습니다',
      run: confirmRun(!on),
    };
  }
  /** 머리를 다시 그린다 — 확인이 안 된 까닭이 있으면 그것(빨갛게), 없으면 줄 탭은 상태 한 줄. */
  function paint() {
    if (notice) preview.say(notice.text, true);
    else if (!rowMode) preview.say('');
    else if (!gone && shown) preview.say(rowLine());
    preview.act(action());
  }

  async function reload() {
    shown = null;
    gone = '';
    if (rowMode) {
      try { take(await read()); } catch { /* load 가 다시 읽고 알린다 */ }
      head = row?.name || rec.label;
      doc.title = `${head} — ${who}`;
    }
    await preview.open({
      owner: rec.id, title: head,
      sub: rowMode ? `${who} · ${rec.label} · 저장하지 않고 이 탭에서만 봅니다` : '합본 차례(자문의견서 → 이력서·동의서·신분증·통장) · 파일을 만들거나 저장하지 않습니다',
      load: async () => {
        const now = await read();
        take(now);
        gone = goneWhy(now.item, now.p) || (rowMode ? rowWhy(now.row) : '');
        if (gone) {
          preview.act(action());
          return { notes: [gone] };
        }
        const files = await vault.files(rec.id);
        let got;
        if (rowMode) {
          // 서류 줄의 파일 하나 — 패널 덮개(consultview.js overlayRow)와 같은 파일: 같은 이름의 PDF 짝이 있으면 PDF, 여러 회신에서 받은 판은 늦게 받은 것부터.
          const found = await fileOfRow(person, files, row.name);
          if (!found) return { notes: ['받아 둔 회신 첨부에서 이 파일을 찾지 못했습니다 — 패널에서 새로고침한 뒤 다시 누르세요.'] };
          const versions = found.versions.map(({ file, twin }) => (twin ? { ...twin, note: '같은 이름의 PDF 를 보입니다 — Word 원본은 글·표·그림만 볼 수 있습니다.' } : file));
          got = { groups: [{ files: newestFirst(versions, receivedOf(item)) }] };
        } else {
          got = await previewGroups(person, files, { received: receivedOf(item) });
        }
        shown = { stamp: person.stamp, name: row?.name || '' };
        // preview.open 은 머리 단추·알림을 비우고 연다 — 읽은 뒤에 세운다.
        paint();
        return got;
      },
    });
  }

  // 장부가 바뀌면(이 위원·줄의 확인 · 새 회신 · 완료 · 지우기) 머리를 다시 그리고, 볼 수 없게 됐으면 그려 둔 것을 비운다.
  book.onChange?.((b) => {
    void read(b).then((now) => {
      take(now);
      const why = goneWhy(now.item, now.p);
      if (why && shown) {
        shown = null;
        gone = why;
        notice = null;
        preview.open({ owner: rec.id, title: head, sub: '', load: async () => ({ notes: [why] }) });
        return;
      }
      // 늦게라도 남았거나 패널에서 바꿨다 — 누를 때와 확인이 달라졌으면 '늦습니다'·'남기지 못했습니다' 를 지운다.
      if (notice && !notice.gone && confirmedNow() !== notice.before) notice = null;
      paint();
    }).catch(() => {});
  });

  // 패널(장부의 주인)과 잇는 포트. 크롬은 메일 탭이 열린 패널이 여럿(창 여럿)이면 모두에게 이 포트를 준다 — 패널은 열쇠(storage.session)를 보고 받아들여
  // 인사(hello, 패널 이름)한다. 탭은 먼저 인사한 패널(peer) 하나에게만 확인을 보낸다(장부에 한 번). 인사가 와야 붙은 것이다.
  // 끊기면(패널을 닫음) 비워 두고, 패널이 메일 탭을 열었다는 알림(onPanel)·확인 단추에 다시 잇는다 — 탭을 언제 열었든(2026-12-20 "이거 확인이 안되네").
  let port = null, peer = null, rid = 0;
  const waits = new Map();
  const greets = new Set();
  /** 붙은 패널을 잃었다 — 기다리던 확인·인사는 '패널 없음' 으로 끝낸다. */
  function lose() {
    for (const f of waits.values()) f({ ok: false, gone: true, error: NO_PANEL });
    waits.clear();
    for (const f of [...greets]) f(false);
  }
  function drop() {
    const p = port;
    if (!p) return;
    port = null;
    peer = null;
    try { p.disconnect(); } catch { /* 이미 끊겼다 */ }
    lose();
  }
  function link() {
    if (port) return;
    let p;
    try { p = connect(DOCS_PORT + token); } catch { return; }
    if (!p) return;
    port = p;
    p.onMessage.addListener((m) => {
      if (port !== p) return;
      if (m?.op === 'hello') hello(m.panel);
      else if (m?.op === 'bye') { if (peer != null && m.panel === peer) { drop(); link(); } }
      else if (m?.op === 'reload') void reload();
      else if (m?.op === 'done') { const f = waits.get(m.rid); waits.delete(m.rid); f?.(m); }
    });
    p.onDisconnect.addListener(() => {
      void lastError();
      if (port !== p) return;
      port = null;
      peer = null;
      lose();
    });
  }
  /** 먼저 인사한 패널 하나에 붙는다 — '패널 없음' 알림이 떠 있으면 지운다(단추는 그대로 다시 눌린다). */
  function hello(panel) {
    if (peer != null) return;
    peer = String(panel ?? '');
    for (const f of [...greets]) f(true);
    if (notice?.gone) {
      notice = null;
      paint();
    }
  }
  /** 패널이 붙어 있는가 — 아니면 새로 잇고 인사를 helloMs 까지 기다린다(인사 없는 포트는 메일 탭을 열지 않은 패널만 받은 것 — 버리고 새로). */
  function linked() {
    if (port && peer != null) return Promise.resolve(true);
    drop();
    link();
    if (!port) return Promise.resolve(false);
    return new Promise((resolve) => {
      const p = port;
      const done = (ok) => { clearTimeout(timer); greets.delete(done); resolve(ok); };
      const timer = setTimeout(() => {
        greets.delete(done);
        if (port === p && peer == null) drop();
        resolve(port === p && peer != null);
      }, helloMs);
      timer?.unref?.();
      greets.add(done);
    });
  }
  async function ask(on) {
    if (!(await linked())) return { ok: false, gone: true, error: NO_PANEL };
    const p = port, to = peer;
    return new Promise((resolve) => {
      const id = ++rid;
      const timer = setTimeout(() => {
        if (!waits.delete(id)) return;
        // 붙은 패널이 답하지 않는다(장부 쓰기가 늦거나 그 패널이 알리지 못하고 닫혔다) — 다음에 누르면 새로 잇는다.
        if (port === p) drop();
        resolve({ ok: false, slow: true, error: SLOW });
      }, askMs);
      timer?.unref?.();
      waits.set(id, (m) => { clearTimeout(timer); resolve(m); });
      try {
        p.postMessage({ op: 'confirm', on, rid: id, ...(to ? { to } : {}) });
      } catch {
        waits.delete(id);
        clearTimeout(timer);
        if (port === p) { port = null; peer = null; }
        resolve({ ok: false, gone: true, error: NO_PANEL });
      }
    });
  }
  // 패널이 메일 탭을 열었다 — 기다리는 것이 없으면 새로 잇는다(그 패널도 이 탭을 알게: 같은 위원을 누르면 이 탭으로, 빨간 글은 인사에 지운다).
  try { onPanel?.(() => { if (!waits.size && !greets.size) { drop(); link(); } }); } catch { /* 알림 없이도 확인 단추에 다시 잇는다 */ }

  link();
  void reload();
  return { reload, state: () => ({ shown, person, row, gone, linked: !!port && peer != null }) };
}
