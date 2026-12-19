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
//
// import·생성 때는 chrome 을 보지 않는다 — 패널 쪽은 open()·listen() 을 부를 때, 탭 쪽은 mount 할 때.
import { consultPeople } from './consult.js';
import { previewGroups } from './consultbundle.js';
import { createPreview } from './preview.js';

/** 탭 문서(확장 안의 경로). */
export const DOCS_PAGE = 'mailview.html';
/** 탭 → 패널 포트 이름의 머리. */
export const DOCS_PORT = 'mail-docs:';
/** chrome.storage.session 열쇠. */
export const docsKey = (token) => 'mailDocs:' + token;
const TOKEN = /^[0-9a-f-]{36}$/i;
/** 탭이 '확인' 에 패널의 답을 기다리는 시간. */
const ASK_MS = 5000;
/** 탭에서 PDF 한 파일을 그리는 쪽 수(패널 덮개는 preview.js PAGE_LIMIT). */
const TAB_PAGES = 200;
const PANEL_GONE = '사이드 패널의 메일 탭이 열려 있어야 확인할 수 있습니다 — 패널을 열고 이 위원의 서류 보기를 다시 눌러 주세요.';
const short = (e) => String(e?.message || e || '').slice(0, 200);
const readable = (p) => !!p?.attachments?.some((a) => !a.gone);

/* ------------------------------------------------------------ 패널 쪽 */

/**
 * 패널이 서류 탭을 연다. setConfirm(id, 주소, on) 은 consultview.js 의 것(장부에 남기고 확인했는지 돌려준다).
 * runtime·session·tabs 는 부를 때 보는 chrome API(검사는 흉내를 준다), openTab 은 tabs.create 가 없을 때.
 * @returns {{ can: () => boolean, open: (spec: { id: string, address: string, title: string }) => Promise<boolean>, listen: () => void, forget: (id: string) => void }}
 */
export function createDocsTabs({
  setConfirm,
  runtime = () => globalThis.chrome?.runtime,
  session = () => globalThis.chrome?.storage?.session,
  tabs = () => globalThis.chrome?.tabs,
  windows = () => globalThis.chrome?.windows,
  openTab = null,
  newToken = () => globalThis.crypto.randomUUID(),
} = {}) {
  // 토큰 → { id, address, title, tab, ports }. 패널을 다시 열면 비어 있다 — 그 전에 연 탭은 보기만 하고 확인은 '패널에서 다시 여세요'.
  const opened = new Map();
  let listening = false;

  /** 탭으로 열 수 있는가 — 확장 안(chrome.runtime·storage.session)에서만. 아니면 부르는 쪽이 패널 덮개로 연다. */
  const can = () => !!(runtime()?.getURL && runtime()?.onConnect && session()?.set);

  function listen() {
    if (listening) return;
    const ev = runtime()?.onConnect;
    if (!ev?.addListener) return;
    ev.addListener(connect);
    listening = true;
  }

  /** 위원의 서류 탭을 연다(이미 열어 둔 탭이면 그 탭으로 가서 다시 읽게). 열었으면 true — 확장 밖이거나 열지 못하면 false. */
  async function open({ id, address, title }) {
    if (!can() || !id || !address) return false;
    listen();
    let token = [...opened].find(([, r]) => r.id === id && r.address === address)?.[0];
    if (!token) opened.set((token = newToken()), { id, address, title, tab: null, ports: new Set() });
    const r = opened.get(token);
    r.title = title;
    await session().set({ [docsKey(token)]: { id, address, title: String(title || '') } });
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
    if (!port?.name?.startsWith(DOCS_PORT)) return;
    const r = opened.get(port.name.slice(DOCS_PORT.length));
    // 다른 창의 패널이 연 탭이거나 패널을 다시 연 뒤의 탭 — 이 패널은 붙지 않는다(모두 떼면 탭은 패널이 없다고 본다).
    if (!r) return port.disconnect();
    r.ports.add(port);
    if (port.sender?.tab?.id != null) r.tab = port.sender.tab.id;
    port.onDisconnect.addListener(() => r.ports.delete(port));
    port.onMessage.addListener((msg) => { void message(r, port, msg); });
    port.postMessage({ op: 'hello' });
  }

  async function message(r, port, msg) {
    if (msg?.op !== 'confirm') return;
    let reply;
    try {
      const on = await setConfirm(r.id, r.address, !!msg.on);
      reply = { op: 'done', rid: msg.rid, ok: true, on: !!on };
    } catch (e) {
      reply = { op: 'done', rid: msg.rid, ok: false, error: `확인을 남기지 못했습니다 — ${short(e)}` };
    }
    try { port.postMessage(reply); } catch { r.ports.delete(port); }
  }

  /** 이 메일의 탭 열쇠를 버린다(완료·등록 지우기) — 열린 탭은 장부가 바뀐 것을 보고 스스로 비운다. */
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

/** 볼 수 없게 된 까닭(없으면 ''). */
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
 *   renderPdf?: Function|null, icon?: (name: string) => string, openTab?: ((url: string) => any)|null, lastError?: () => any }} deps
 * @returns {Promise<{ reload: () => void, state: () => object }|null>}
 */
export async function mountDocsTab({ doc, token, session, connect, book, vault, renderPdf = null, icon = () => '', openTab = null, lastError = () => globalThis.chrome?.runtime?.lastError }) {
  const app = doc.getElementById('app');
  const plain = (text) => {
    app.replaceChildren(Object.assign(doc.createElement('p'), { className: 'mt-docs-tab-empty', textContent: text }));
    return null;
  };
  if (!TOKEN.test(String(token || ''))) return plain('사이드 패널 메일 탭의 ‘서류 보기’를 눌러 열어 주세요.');
  let rec = null;
  try { rec = (await session.get(docsKey(token)))?.[docsKey(token)] || null; } catch { rec = null; }
  if (!rec?.id || !rec.address) return plain('열 서류를 찾지 못했습니다 — 브라우저를 다시 열었다면 사이드 패널 메일 탭에서 ‘서류 보기’를 다시 눌러 주세요.');
  const title = `${rec.title || rec.address.split('@')[0]} — 받은 서류 전체`;
  doc.title = title;
  const preview = createPreview({ host: app, icon, openTab, renderPdf, page: true, pageLimit: TAB_PAGES });

  // shown: 그려 둔 서류의 위원(지문 stamp 포함), person: 장부의 지금 위원.
  let shown = null, person = null, gone = '';

  async function read(b = null) {
    const got = b || (await book.load());
    const item = (got?.items || []).find((it) => it.id === rec.id) || null;
    const p = item?.consult ? consultPeople(item).find((x) => x.address === rec.address) || null : null;
    return { item, p };
  }

  /** 머리 단추 — 볼 서류가 있을 때만. 탭을 연 뒤 서류가 바뀌었으면 '다시 읽기', 아니면 확인 / 확인함 ✓ / 다시 확인. */
  function action() {
    if (!shown || gone || !person) return null;
    if (person.stamp !== shown.stamp) {
      return { label: '다시 읽기', pressed: false, title: '이 탭을 연 뒤 새 회신으로 받은 서류가 바뀌었습니다 — 다시 읽은 뒤 확인하세요', run: async () => { reload(); } };
    }
    const on = !!person.confirm;
    return {
      label: on ? '확인함 ✓' : person.confirmStale ? '다시 확인' : '확인', pressed: on,
      title: on ? '확인함 — 누르면 확인을 풉니다' : '보내온 서류를 보고 확인했다고 표시합니다 — 확인한 위원만 행정지원에게 송부할 수 있습니다',
      run: async () => {
        const got = await ask(!on);
        if (!got.ok) { preview.say(got.error || PANEL_GONE, true); return null; }
        preview.say('');
        const now = await read();
        person = now.p;
        return action();
      },
    };
  }
  const paintAct = () => preview.act(action());

  function reload() {
    shown = null;
    gone = '';
    preview.open({
      owner: rec.id, title, sub: '합본 차례(자문의견서 → 이력서·동의서·신분증·통장) · 파일을 만들거나 저장하지 않습니다',
      load: async () => {
        const { item, p } = await read();
        person = p;
        gone = goneWhy(item, p);
        if (gone) return { notes: [gone] };
        const files = await vault.files(rec.id);
        const got = await previewGroups(p, files, { received: receivedOf(item) });
        shown = { stamp: p.stamp };
        // preview.open 은 머리 단추를 비우고 연다 — 읽은 뒤에 세운다.
        paintAct();
        return got;
      },
    });
  }

  // 장부가 바뀌면(이 위원의 확인 · 새 회신 · 완료 · 지우기) 단추를 다시 그리고, 볼 수 없게 됐으면 그려 둔 것을 비운다.
  book.onChange?.((b) => {
    void read(b).then(({ item, p }) => {
      person = p;
      const why = goneWhy(item, p);
      if (why && shown) {
        shown = null;
        gone = why;
        preview.open({ owner: rec.id, title, sub: '', load: async () => ({ notes: [why] }) });
        return;
      }
      paintAct();
    }).catch(() => {});
  });

  // 패널(장부의 주인)과 잇는 포트 — 패널이 'hello' 를 보내야 붙은 것이다. 끊기면 확인할 때 다시 잇는다.
  let port = null, rid = 0;
  const waits = new Map();
  function link() {
    if (port) return;
    try { port = connect(DOCS_PORT + token); } catch { port = null; return; }
    const mine = port;
    mine.onMessage.addListener((m) => {
      if (m?.op === 'reload') reload();
      else if (m?.op === 'done') { const f = waits.get(m.rid); waits.delete(m.rid); f?.(m); }
    });
    mine.onDisconnect.addListener(() => {
      void lastError();
      if (port === mine) port = null;
      for (const f of waits.values()) f({ ok: false, error: PANEL_GONE });
      waits.clear();
    });
  }
  const ask = (on) => new Promise((resolve) => {
    link();
    if (!port) return resolve({ ok: false, error: PANEL_GONE });
    const id = ++rid;
    const timer = setTimeout(() => { waits.delete(id); resolve({ ok: false, error: PANEL_GONE }); }, ASK_MS);
    timer?.unref?.();
    waits.set(id, (m) => { clearTimeout(timer); resolve(m); });
    try {
      port.postMessage({ op: 'confirm', on, rid: id });
    } catch {
      waits.delete(id);
      clearTimeout(timer);
      port = null;
      resolve({ ok: false, error: PANEL_GONE });
    }
  });

  link();
  reload();
  return { reload, state: () => ({ shown, person, gone, linked: !!port }) };
}
