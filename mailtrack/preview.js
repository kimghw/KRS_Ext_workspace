// 메일 탭의 미리보기(2026-12-18 사용자 지정: "미리보기 기능을 넣어줘, 전체 합본 미리보기 각각 파일 미리 보기.") — 받아 둔 파일을 다운로드 폴더에 저장하지 않고
// 패널 위 덮개에서 본다. 자문 서류 줄의 파일 하나·위원의 받은 서류 전체(합본 차례 — consultview.js)·회신과 보낸 메일의 첨부(panel.js)가 같은 덮개를 쓴다.
//
//   PDF        — 쪽 그림(주입받은 renderPdf — sidepanel.js 가 doctext/browser.js pdfPreviewPages(pdf.js)를 꽂는다). 파일마다 앞 PAGE_LIMIT 쪽, 나머지는 새 탭.
//                renderPdf 가 없거나 실패하면(꾸러미 없음 …) 까닭 한 줄과 '새 탭에서 크게' 아이콘.
//   그림       — png·jpeg·gif·webp·bmp 를 그대로.
//   Word·한글  — docx·docm·hwpx 의 글·표·그림(docBlocks — 이 PC 의 Word 를 부르지 않는다, 모양은 원본과 다를 수 있다).
//                한글 옛 형식(.hwp)도 같은 꼴로(ooxml/hwp.js hwpBlocks — 2026-12-20 사용자 지정: "탭에서 미리 보기 해주고"). 표의 합친 칸은 colSpan·rowSpan.
//   글         — txt·csv.
//   그 밖      — 엑셀·파워포인트·html … 은 "미리 볼 수 없는 형식" 한 줄(내려받기로 연다).
//
// 받은 파일을 실행하지 않는다 — 파일의 글·이름은 textContent 로만 넣고, blob URL 은 PDF·위의 그림 형식에만 만든다(SVG·HTML 은 확장 출처에서 돌 수 있어 만들지 않는다).
// 덮개를 닫으면 만든 blob URL 을 모두 푼다(새 탭으로 넘긴 것은 탭이 읽을 틈을 주고 TAB_KEEP_MS 뒤에). 완료(forget)는 그 메일의 덮개를 닫고 곧바로 푼다.
// import·생성 때는 아무것도 하지 않는다 — 덮개는 처음 열 때 만든다.

import { asBytes, unzip } from './ooxml/zipread.js';
import { attrAny, children, findAll, findFirst, getXml, readRels, unesc } from './ooxml/xml.js';
import { hwpBlocks } from './ooxml/hwp.js';

const MiB = 1024 * 1024;
/** PDF 한 파일에서 패널 안에 그리는 쪽 수 — 나머지는 새 탭에서. */
export const PAGE_LIMIT = 30;
/** 새 탭으로 넘긴 blob URL 을 푸는 때 — 탭이 PDF 를 다 읽을 틈. */
const TAB_KEEP_MS = 60_000;
const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const WORD = new Set(['docx', 'docm', 'dotx', 'dotm']);
const TEXT = new Set(['txt', 'csv']);
const TEXT_LIMIT = 300_000;
const BLOCK_LIMIT = 4000;
const IMAGE_LIMIT = 40;

const extOf = (n) => (/\.([a-z0-9]{1,5})$/i.exec(String(n || ''))?.[1] || '').toLowerCase();
const leaf = (p) => String(p || '').split(/[\\/]/).pop();
const short = (e) => String(e?.message || e || '').slice(0, 120);

/** 미리보기의 갈래 — 'pdf' · 'image' · 'word' · 'hwpx' · 'hwp' · 'text' · 'zip' · ''(볼 수 없는 형식). */
export function kindOf(name) {
  const ext = extOf(name);
  if (ext === 'pdf') return 'pdf';
  if (IMAGE_MIME[ext]) return 'image';
  if (WORD.has(ext)) return 'word';
  if (ext === 'hwpx') return 'hwpx';
  if (ext === 'hwp') return 'hwp';
  if (TEXT.has(ext)) return 'text';
  if (ext === 'zip') return 'zip';
  return '';
}

/** PDF 로 바꿔 볼 문서인가 — PDF·그림·글·ZIP 은 그대로 본다(pdfOf, 2026-12-20). */
const convertible = (name) => !['pdf', 'image', 'text', 'zip'].includes(kindOf(name));

/** 미리 볼 수 있는 이름인가(ZIP 은 안의 파일을 본다). */
export const canPreview = (name) => kindOf(name) !== '';

/* ------------------------------------------------------------ Word·한글의 글·표·그림 */

// Wingdings 의 체크 상자(w:sym) — 의견서의 점수 칸이 이렇게 오기도 한다.
const SYM = { f0fe: '☒', f0fd: '☒', f078: '☒', f0fb: '☒', f0a8: '☐', f06f: '☐', f071: '☐', f0a3: '☐' };
const TAG = /<(\/?)(?:[\w.-]+:)?([A-Za-z]+)\b([^>]*?)(\/?)>/g;

/** 단락 하나의 글 — t 안의 글만(지운 글·필드 코드는 빼고), 탭·줄바꿈·체크 상자 기호. 단락 속성(탭 멈춤 자리)과 글 상자의 두 번째 사본(mc:Fallback)은 뺀다. */
function inlineText(xml) {
  const s = String(xml || '')
    .replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/g, '')
    .replace(/<(?:[\w.-]+:)?pPr\b[^>]*\/>|<(?:[\w.-]+:)?pPr\b[\s\S]*?<\/(?:[\w.-]+:)?pPr>/g, '');
  let out = '', depth = 0, last = 0;
  const re = new RegExp(TAG.source, 'g');
  for (let m; (m = re.exec(s));) {
    if (depth > 0) out += unesc(s.slice(last, m.index));
    last = re.lastIndex;
    const [, close, local, attrs, self] = m;
    if (local === 't') {
      if (!self) depth = Math.max(0, depth + (close ? -1 : 1));
    } else if (close) {
      continue;
    } else if (local === 'tab') {
      out += '\t';
    } else if (local === 'br' || local === 'cr' || local === 'lineBreak') {
      out += '\n';
    } else if (local === 'sym') {
      out += SYM[String(attrAny(attrs, 'char') || '').toLowerCase()] || '';
    }
  }
  return out.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
}

/**
 * Word(docx·docm)·한글(hwpx)의 글·표·그림을 문서 차례로 — 덮개가 textContent 로만 그린다.
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {'word'|'hwpx'} [kind]
 * @returns {Promise<{ blocks: ({ t: 'p', text: string } | { t: 'img', path: string } | { t: 'table', rows: object[][][] })[], images: Map<string, Uint8Array>, cut: boolean }>}
 *   images 는 그림 파트(png·jpeg·gif·webp·bmp 만 — EMF·WMF·SVG 는 뺀다), cut 은 한도(글 30만 자·덩이 4000·그림 40)에 닿아 뒤를 줄였는가
 */
export async function docBlocks(bytes, kind = 'word') {
  const hwpx = kind === 'hwpx';
  const parts = await unzip(asBytes(bytes), {
    maxEntries: 3000, maxBytes: 48 * MiB,
    want: hwpx ? (n) => /^Contents\/section\d+\.xml$/i.test(n) || /^BinData\//i.test(n) : (n) => /^word\/(?:document\.xml|_rels\/document\.xml\.rels|media\/.+)$/i.test(n),
  });
  const budget = { blocks: BLOCK_LIMIT, text: TEXT_LIMIT, images: IMAGE_LIMIT, cut: false };
  const images = new Map();
  const keepImage = (path) => {
    if (!path || !IMAGE_MIME[extOf(path)] || !parts.has(path)) return null;
    if (!images.has(path)) {
      if (budget.images <= 0) { budget.cut = true; return null; }
      budget.images--;
      images.set(path, parts.get(path));
    }
    return path;
  };
  const para = (inner) => {
    budget.blocks--;
    let text = inlineText(inner);
    if (text.length > budget.text) { text = text.slice(0, Math.max(0, budget.text)); budget.cut = true; }
    budget.text -= text.length;
    return { t: 'p', text };
  };
  const room = () => {
    if (budget.blocks > 0 && budget.text > 0) return true;
    budget.cut = true;
    return false;
  };

  if (hwpx) {
    const names = [...parts.keys()].filter((n) => /^Contents\/section\d+\.xml$/i.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const bin = (id) => [...parts.keys()].find((n) => /^BinData\//i.test(n) && leaf(n).replace(/\.[^.]+$/, '') === id) || '';
    const blocks = [];
    for (const name of names) {
      const xml = getXml(parts, name) || '';
      const root = children(xml)[0];
      for (const p of root ? children(xml, root.innerStart, root.innerEnd).filter((c) => c.local === 'p') : []) {
        if (!room()) break;
        const tables = findAll(p.inner, 'tbl');
        const outside = tables.length ? p.inner.replace(/<(?:[\w.-]+:)?tbl\b[\s\S]*<\/(?:[\w.-]+:)?tbl>/, '') : p.inner;
        const text = para(outside);
        if (text.text.trim() || !tables.length) blocks.push(text);
        for (const tbl of tables) {
          blocks.push({ t: 'table', rows: findAll(tbl.inner, 'tr').map((tr) => findAll(tr.inner, 'tc').map((tc) => findAll(tc.inner, 'p').map((cp) => para(cp.inner)))) });
        }
        for (const img of findAll(p.inner, 'img')) {
          const path = keepImage(bin(attrAny(img.attrs, 'binaryItemIDRef')));
          if (path) blocks.push({ t: 'img', path });
        }
      }
    }
    return { blocks, images, cut: budget.cut };
  }

  const xml = getXml(parts, 'word/document.xml');
  if (xml == null) throw new Error('Word 문서의 본문(word/document.xml)이 없습니다');
  const rels = new Map(readRels(parts, 'word/document.xml').filter((r) => !r.external).map((r) => [r.id, r.target]));
  const walk = (src) => {
    const out = [];
    for (const el of children(src)) {
      if (!room()) break;
      if (el.local === 'p') {
        out.push(para(el.inner));
        for (const b of findAll(el.inner, 'blip')) {
          const path = keepImage(rels.get(attrAny(b.attrs, 'embed')));
          if (path) out.push({ t: 'img', path });
        }
      } else if (el.local === 'tbl') {
        budget.blocks--;
        out.push({ t: 'table', rows: findAll(el.inner, 'tr').map((tr) => findAll(tr.inner, 'tc').map((tc) => walk(tc.inner))) });
      } else if (el.local === 'sdt') {
        const content = findFirst(el.inner, 'sdtContent');
        if (content) out.push(...walk(content.inner));
      } else if (['customXml', 'smartTag', 'ins', 'moveTo', 'body'].includes(el.local)) {
        out.push(...walk(el.inner));
      }
    }
    return out;
  };
  const body = findFirst(xml, 'body');
  return { blocks: body ? walk(body.inner) : [], images, cut: budget.cut };
}

/* ------------------------------------------------------------ 덮개 */

const SHEET_KIND = { pdf: 'PDF', image: '그림', word: 'Word — 글·표·그림만', hwpx: '한글 — 글·표·그림만', hwp: '한글 — 글·표·그림만', text: '글' };

/**
 * 패널 위 미리보기 덮개. 한 번에 하나만 열린다(새로 열면 앞의 것을 닫는다).
 * page 면 덮개가 아니라 탭 한 장 전체다(2026-12-20 — 위원이 보내온 서류 전체를 브라우저 탭에서, docstab.js): 닫기 단추·Esc 닫기·초점 가두기가 없고, PDF 는 pageLimit 쪽까지 그린다.
 * @param {{ host: HTMLElement, icon?: (name: string) => string, openTab?: ((url: string) => any)|null,
 *   renderPdf?: ((bytes: Uint8Array, opts: { width: number, maxPages: number, signal: AbortSignal, onPage: (image: Blob, index: number, total: number) => void }) => Promise<{ total: number, shown: number }>)|null,
 *   page?: boolean, pageLimit?: number, pdfOf?: ((bytes: Uint8Array, opts: { name: string, owner: string }) => Promise<Uint8Array|null>)|null }} deps
 *   pdfOf 는 이 PC 에서 PDF 로 바꿔 둔 것(pdfs.js — 2026-12-20 사용자 지정: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘")을 원본 바이트로 찾고,
 *   없으면 그 자리에서 바꾼다("미리보기는 PDf 본을 보면 될거 같은데" — owner 는 연 메일 id). 있으면 Word·한글·엑셀 따위를 그 PDF 로 그리고(원본과 같은 모양),
 *   바꿀 수 없으면(설치하지 않은 PC) 예전처럼 글·표·그림으로.
 * @returns {{ open: (spec: { owner?: string, title?: string, sub?: string, trigger?: HTMLElement|(() => HTMLElement|null), load: () => Promise<{ groups?: { label?: string, files: { name: string, bytes: Uint8Array, note?: string }[] }[], notes?: string[] }> }) => Promise<void>,
 *   close: () => void, forget: (owner: string) => void, isOpen: () => boolean, owner: () => string,
 *   say: (text: string, bad?: boolean) => void, act: (action: object|null) => void }}
 */
export function createPreview({ host, icon = () => '', openTab = null, renderPdf = null, page = false, pageLimit = PAGE_LIMIT, pdfOf = null } = {}) {
  let box = null, el = null, token = 0, current = null;
  // 덮개에 쓴 blob URL(닫을 때 푼다)과 새 탭으로 넘긴 것(URL → { timer, owner } — TAB_KEEP_MS 뒤에, 완료면 곧바로 푼다).
  const urls = new Set();
  const tabUrls = new Map();
  const doc = () => host.ownerDocument;

  function ensure() {
    if (box) return;
    box = doc().createElement('div');
    box.className = `mt-preview${page ? ' mt-pv-page-mode' : ''} hidden`;
    box.setAttribute('role', page ? 'main' : 'dialog');
    if (!page) box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'mtPvTitle');
    // 고정된 뼈대만 — 파일 이름·글은 아래에서 textContent 로 넣는다. 탭 한 장(page)에는 닫기 단추가 없다(탭을 닫는다).
    box.innerHTML = '<div class="mt-pv-head"><div class="mt-pv-titles"><strong id="mtPvTitle" class="mt-pv-title"></strong><small class="mt-pv-sub"></small>'
      + '<small class="mt-pv-say hidden" role="status" aria-live="polite"></small></div>'
      + '<button type="button" class="small mt-pv-act hidden" data-pv="act"></button>'
      + (page ? '' : `<button type="button" class="mt-pv-close" data-pv="close" aria-label="미리보기 닫기" title="닫기 (Esc)">${icon('close')}</button>`) + '</div>'
      + '<nav class="mt-pv-toc hidden" aria-label="파일 목록"></nav><div class="mt-pv-body" tabindex="-1" aria-live="polite"></div>';
    el = {
      title: box.querySelector('.mt-pv-title'), sub: box.querySelector('.mt-pv-sub'), say: box.querySelector('.mt-pv-say'), close: box.querySelector('.mt-pv-close'),
      act: box.querySelector('.mt-pv-act'), toc: box.querySelector('.mt-pv-toc'), body: box.querySelector('.mt-pv-body'),
    };
    box.addEventListener('click', onClick);
    box.addEventListener('keydown', onKey);
    host.append(box);
  }

  const make = (tag, cls, text) => {
    const n = doc().createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const note = (text, bad = false) => make('p', `mt-pv-note${bad ? ' error' : ''}`, text);
  const blobUrl = (bytes, type) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    urls.add(url);
    return url;
  };

  /**
   * 덮개를 연다 — 곧바로 '읽는 중…' 을 보이고 load() 가 준 파일들을 차례로 그린다. 파일이 여럿이면 맨 위에 파일 목록(누르면 그 파일로).
   * owner 는 메일 id(완료하면 forget 으로 닫는다), trigger 는 닫을 때 초점을 돌릴 단추(그새 다시 그려졌을 수 있어 함수도 받는다).
   * action 은 머리의 단추 하나(2026-12-19 — 위원의 받은 서류 전체를 보며 '확인'): { label, title, pressed?, run: async () => ({ label, title, pressed }) | void } — 누르면 run 이 돌고
   * 돌려준 글자·눌림으로 단추를 고친다. 없으면 단추를 숨긴다.
   */
  async function open({ owner = '', title = '', sub = '', trigger = null, load, action = null } = {}) {
    close({ refocus: false });
    ensure();
    const my = ++token;
    const abort = new AbortController();
    current = { owner, trigger, abort, files: [], action };
    paintAct(action);
    el.title.textContent = title || '미리보기';
    el.sub.textContent = sub || '';
    el.toc.replaceChildren();
    el.toc.classList.add('hidden');
    el.body.replaceChildren(note('파일을 읽는 중…'));
    say('');
    box.classList.remove('hidden');
    box.setAttribute('aria-busy', 'true');
    (el.close || el.body).focus();
    let got;
    try {
      got = await load();
    } catch (e) {
      if (my === token) {
        el.body.replaceChildren(note(`파일을 읽지 못했습니다 — ${short(e)}`, true));
        box.setAttribute('aria-busy', 'false');
      }
      return;
    }
    if (my !== token) return;
    // PDF 로 볼 문서(Word·한글·엑셀 …)가 있을 때만 기다린다 — PDF·그림·글·안내 글만이면 예전처럼 곧바로 그린다.
    if (typeof pdfOf === 'function' && typeof renderPdf === 'function' && got?.groups?.some((g) => g?.files?.some((f) => convertible(f?.name)))) {
      el.body.replaceChildren(note('PDF 로 바꾸는 중…'));
      got = await withPdfs(got, owner);
      if (my !== token) return;
    }
    await fill(got || {}, my, abort.signal);
    if (my === token) box.setAttribute('aria-busy', 'false');
  }

  /**
   * PDF 로 바꿔 둔 것이 있는 문서는 그 PDF 로 바꿔 끼운다 — 이름은 '<원래 이름>.pdf', 쪽지에 원본 이름. PDF·그림·글·ZIP 은 그대로.
   * 찾다가 실패하면 원본 그대로(예전처럼 그린다).
   */
  async function withPdfs(got, owner = '') {
    if (typeof pdfOf !== 'function' || typeof renderPdf !== 'function' || !Array.isArray(got.groups)) return got;
    const swap = async (f) => {
      if (!f?.bytes || !convertible(f.name)) return f;
      const pdf = await Promise.resolve(pdfOf(asBytes(f.bytes), { name: leaf(f.name), owner })).catch(() => null);
      if (!pdf?.length) return f;
      const was = leaf(f.name);
      const tip = `원본 ${was} 을 이 PC 에서 PDF 로 바꾼 것입니다`;
      return { ...f, name: String(f.name).replace(/\.[^./\\]+$/, '') + '.pdf', bytes: pdf, original: was, note: f.note ? `${f.note} · ${tip}` : tip };
    };
    const groups = [];
    for (const g of got.groups) groups.push(g?.files?.length ? { ...g, files: await Promise.all(g.files.map(swap)) } : g);
    return { ...got, groups };
  }

  async function fill({ groups = [], notes = [] }, my, signal) {
    const live = groups.filter((g) => g?.files?.length);
    const files = live.flatMap((g) => g.files);
    el.body.replaceChildren(...notes.map((t) => note(t)));
    if (!files.length) {
      if (!notes.length) el.body.append(note('볼 파일이 없습니다.'));
      return;
    }
    if (files.length > 1) {
      for (const [i, f] of files.entries()) {
        const b = make('button', 'mt-pv-toc-item', leaf(f.name));
        b.type = 'button';
        b.dataset.pv = 'goto';
        b.dataset.i = String(i);
        el.toc.append(b);
      }
      el.toc.classList.remove('hidden');
    }
    const sheets = [];
    for (const g of live) {
      if (live.length > 1 || g.label) el.body.append(make('h3', 'mt-pv-group', `${g.label || '파일'} · ${g.files.length}`));
      for (const f of g.files) {
        const i = current.files.length;
        current.files.push(f);
        const kind = kindOf(f.name);
        const sheet = make('section', 'mt-pv-sheet');
        sheet.dataset.kind = kind || 'none';
        sheet.dataset.i = String(i);
        const head = make('div', 'mt-pv-sheet-head');
        const name = make('span', 'mt-pv-name', leaf(f.name));
        name.title = f.path || f.name;
        const meta = make('span', 'mt-pv-meta', SHEET_KIND[kind] || '');
        head.append(name, meta);
        if ((kind === 'pdf' || kind === 'image') && typeof openTab === 'function') {
          const big = make('button', 'mt-pv-tab');
          big.type = 'button';
          big.dataset.pv = 'tab';
          big.dataset.i = String(i);
          big.setAttribute('aria-label', `${leaf(f.name)} 새 탭에서 크게 보기`);
          big.title = '새 탭에서 크게 보기';
          big.innerHTML = icon('external');
          head.append(big);
        }
        const body = make('div', 'mt-pv-content');
        sheet.append(head);
        if (f.note) sheet.append(note(f.note));
        sheet.append(body);
        el.body.append(sheet);
        sheets.push({ f, kind, meta, body });
      }
    }
    // 차례로 그린다 — PDF 엔진은 한 번에 하나만.
    for (const s of sheets) {
      if (my !== token || signal.aborted) return;
      await paintFile(s, my, signal).catch((e) => { if (my === token) s.body.append(note(`보이지 못했습니다 — ${short(e)}`, true)); });
    }
  }

  async function paintFile({ f, kind, meta, body }, my, signal) {
    const ext = extOf(f.name);
    const bytes = asBytes(f.bytes);
    if (kind === 'pdf') {
      if (typeof renderPdf !== 'function') {
        body.append(note('이 패널에서는 PDF 를 그릴 수 없습니다 — 오른쪽 새 탭 아이콘으로 크게 보세요.'));
        return;
      }
      const wait = note('쪽을 그리는 중…');
      body.append(wait);
      const width = Math.round(Math.min(1600, Math.max(600, (el.body.clientWidth || 480) * (globalThis.devicePixelRatio || 1))));
      try {
        const { total, shown } = await renderPdf(bytes, {
          width, maxPages: pageLimit, signal,
          onPage: (image, index, count) => {
            if (my !== token) return;
            const img = make('img', 'mt-pv-page');
            img.alt = `${index + 1}쪽`;
            img.src = blobUrl(image, 'image/jpeg');
            body.append(img);
            meta.textContent = `PDF · ${index + 1}/${count}쪽`;
          },
        });
        if (my !== token) return;
        wait.remove();
        meta.textContent = `PDF · ${total}쪽`;
        if (shown < total && !signal.aborted) body.append(note(`앞 ${shown}쪽까지 보입니다 — 나머지는 새 탭에서 크게 보세요.`));
      } catch (e) {
        if (my !== token) return;
        wait.remove();
        body.append(note(`패널 안에 그리지 못했습니다(${short(e)}) — 오른쪽 새 탭 아이콘으로 크게 보세요.`, true));
      }
      return;
    }
    if (kind === 'image') {
      const img = make('img', 'mt-pv-image');
      img.alt = leaf(f.name);
      img.src = blobUrl(bytes, IMAGE_MIME[ext]);
      body.append(img);
      return;
    }
    if (kind === 'word' || kind === 'hwpx' || kind === 'hwp') {
      const { blocks, images, cut, locked } = kind === 'hwp' ? await hwpBlocks(bytes) : await docBlocks(bytes, kind);
      if (my !== token) return;
      body.append(note(locked ? '암호·배포용 한글 문서라 앞부분 글만 보입니다 — 전체는 내려받아 여세요.'
        : 'Word·한글 파일은 글·표·그림만 보입니다 — 모양과 서명 자리는 원본과 다를 수 있습니다.'));
      const shown = new Map();
      const urlOf = (path) => {
        if (!shown.has(path)) shown.set(path, blobUrl(images.get(path), IMAGE_MIME[extOf(path)]));
        return shown.get(path);
      };
      const text = make('div', 'mt-pv-doc');
      text.append(renderBlocks(blocks, urlOf));
      body.append(text);
      if (cut) body.append(note('길어서 앞부분만 보입니다 — 전체는 내려받아 여세요.'));
      return;
    }
    if (kind === 'text') {
      const s = new TextDecoder('utf-8').decode(bytes.subarray(0, TEXT_LIMIT * 3)).slice(0, TEXT_LIMIT);
      body.append(make('pre', 'mt-pv-text', s));
      return;
    }
    body.append(note(`미리 볼 수 없는 형식${ext ? `(.${ext})` : ''}입니다 — 내려받아 여세요.`));
  }

  /** 덩이들을 화면 요소로 — 글은 textContent, 그림은 blob URL, 빈 단락이 이어지면 하나만. 표의 칸은 덩이 목록이거나 { blocks, cs, rs }(한글 — 합친 칸). */
  function renderBlocks(blocks, urlOf) {
    const frag = doc().createDocumentFragment();
    let blank = false;
    for (const b of blocks) {
      if (b.t === 'p') {
        const empty = !b.text.trim();
        if (empty && blank) continue;
        blank = empty;
        frag.append(make('p', empty ? 'empty' : '', b.text));
      } else if (b.t === 'img') {
        blank = false;
        const img = make('img', 'mt-pv-docimg');
        img.alt = '';
        img.src = urlOf(b.path);
        frag.append(img);
      } else if (b.t === 'table') {
        blank = false;
        const table = make('table');
        const tbody = make('tbody');
        for (const row of b.rows) {
          const tr = make('tr');
          for (const cell of row) {
            const td = make('td');
            const span = Array.isArray(cell) ? null : cell;
            if (span?.cs > 1) td.colSpan = Math.min(span.cs, 1000);
            if (span?.rs > 1) td.rowSpan = Math.min(span.rs, 65534);
            td.append(renderBlocks(span ? span.blocks || [] : cell, urlOf));
            tr.append(td);
          }
          tbody.append(tr);
        }
        table.append(tbody);
        frag.append(table);
      }
    }
    return frag;
  }

  /** 파일 하나를 새 탭(브라우저의 PDF·그림 보기)에 — 다운로드 폴더에 저장하지 않는다. */
  function openBig(i) {
    const f = current?.files[i];
    const kind = f && kindOf(f.name);
    if (!f || typeof openTab !== 'function' || (kind !== 'pdf' && kind !== 'image')) return;
    const url = URL.createObjectURL(new Blob([asBytes(f.bytes)], { type: kind === 'pdf' ? 'application/pdf' : IMAGE_MIME[extOf(f.name)] }));
    const timer = setTimeout(() => drop(url), TAB_KEEP_MS);
    timer?.unref?.();
    tabUrls.set(url, { timer, owner: current.owner });
    try {
      Promise.resolve(openTab(url)).catch(() => {});
    } catch { /* 탭을 열지 못해도 덮개는 그대로 */ }
  }
  function drop(url) {
    const t = tabUrls.get(url);
    if (!t) return;
    clearTimeout(t.timer);
    tabUrls.delete(url);
    URL.revokeObjectURL(url);
  }

  /** 머리의 동작 단추를 그린다 — 글자·설명·눌림(aria-pressed). action 이 없으면 숨긴다. */
  function paintAct(a) {
    el.act.classList.toggle('hidden', !a);
    el.act.disabled = false;
    if (!a) return;
    el.act.textContent = a.label || '';
    el.act.title = a.title || '';
    el.act.setAttribute('aria-pressed', String(!!a.pressed));
    el.act.classList.toggle('on', !!a.pressed);
  }

  async function runAct() {
    const a = current?.action;
    if (!a || typeof a.run !== 'function' || el.act.disabled) return;
    const mine = current;
    el.act.disabled = true;
    try {
      const next = await a.run();
      if (current === mine && next) { mine.action = { ...a, ...next }; paintAct(mine.action); }
    } catch (e) {
      if (current === mine) el.act.title = `하지 못했습니다 — ${short(e)}`;
    } finally {
      if (current === mine) el.act.disabled = false;
    }
  }

  function onClick(e) {
    const b = e.target?.closest?.('[data-pv]');
    if (!b || !box.contains(b)) return;
    if (b.dataset.pv === 'close') close();
    else if (b.dataset.pv === 'act') runAct();
    else if (b.dataset.pv === 'tab') openBig(Number(b.dataset.i));
    else if (b.dataset.pv === 'goto') {
      const sheet = el.body.querySelector(`.mt-pv-sheet[data-i="${Number(b.dataset.i)}"]`);
      sheet?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      sheet?.querySelector('.mt-pv-tab, .mt-pv-name')?.focus?.();
    }
  }

  /** Esc 로 닫고, Tab 은 덮개 안에서만 돈다. 탭 한 장(page)은 닫지도 가두지도 않는다. */
  function onKey(e) {
    if (page) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const list = [...box.querySelectorAll('button:not([disabled]), [tabindex="0"]')];
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    const at = doc().activeElement;
    if (e.shiftKey && (at === first || !box.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !box.contains(at))) { e.preventDefault(); first.focus(); }
  }

  /** 덮개를 닫는다 — 그리던 것을 멈추고, 덮개에 쓴 blob URL 을 풀고, 연 단추에 초점을 돌린다. */
  function close({ refocus = true } = {}) {
    token++;
    if (!current) return;
    current.abort.abort();
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
    el.body.replaceChildren();
    el.toc.replaceChildren();
    box.classList.add('hidden');
    box.setAttribute('aria-busy', 'false');
    const back = typeof current.trigger === 'function' ? current.trigger() : current.trigger;
    current = null;
    if (refocus && back?.isConnected) back.focus();
  }

  /** 이 메일(owner)의 미리보기를 버린다(완료·등록 지우기) — 열려 있으면 닫고, 새 탭으로 넘긴 blob URL 도 곧바로 푼다. */
  function forget(owner) {
    if (current && current.owner === owner) close({ refocus: false });
    for (const [url, t] of [...tabUrls]) if (t.owner === owner) drop(url);
  }

  /** 머리의 알림 한 줄(제목 밑) — 빈 글이면 숨긴다. bad 면 붉게. */
  function say(text, bad = false) {
    if (!el) return;
    el.say.textContent = text || '';
    el.say.classList.toggle('hidden', !text);
    el.say.classList.toggle('error', !!(text && bad));
  }

  /** 열려 있는 미리보기의 머리 단추를 바꾼다(null 이면 숨긴다) — 덮개를 연 뒤에 정해지는 단추(탭의 확인)를 위해. */
  function act(action) {
    if (!current) return;
    current.action = action || null;
    paintAct(current.action);
  }

  return { open, close, forget, say, act, isOpen: () => !!current, owner: () => current?.owner || '' };
}
