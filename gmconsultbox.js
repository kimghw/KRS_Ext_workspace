// 공문 탭 작성 카드의 **자문위원** 탭·**자문 파일** 탭 — 자문 건 표(초안의 cases)를 읽는 갈래(레시피 reads 에 cases 목록이 있는 목적 — 지금은 자문)에서만 선다.
// 2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아 그리고 각각 zip 이나 파일을 올려 놓으면 파일을 보여주고,,,
// 어떤 파일에 대한 자문인지.. 병합해서 한건으로 할건지 비용은 얼마로 할건지.. 넣고 자문위원도 복사해서 붙여 넣거나 파일을 추출하면 정보를 추출해서 넣고
// 어떤 자문을 할건지 선택할 수 있게 하면 됨."
// 탭을 세우고 숨기는 것·탭 차례는 gongmunpanel.js paintView 가 한다. 여기는 두 패널 안(#gmExperts · #gmWorks)만 그린다.
//
// 자문 파일 탭 — 파일·ZIP 을 끌어 놓거나 골라 넣으면 줄로 보인다(ZIP 은 풀지 않고 안의 파일 이름·크기만 읽어 줄마다 — 누르면 그 파일을 꺼내 연다).
//   보고서마다 자문 건이 하나 생기고 줄의 메뉴로 다른 건에 넣으면 병합이다. 의견서 DOCX와 통합 HTML은 양식으로 구분해 따로 교체할 수 있다. 건마다 대상(보고서) 이름·
//   자문 내역·비용을 적는다. 건 줄의 '이 건에 파일 더하기' 아이콘으로 고르거나 그 줄 위에 끌어 놓은 파일·ZIP 은 새 건을 짓지 않고 그 건에 든다
//   (2026-12-15 "자문파일을 추가해서 자문3이면 현재 파일에 파일을 추가 하고 싶은데." — 병합과 같다). 그 건의 파일이 ZIP 안에 있으면 낱개 파일은 그 ZIP 의
//   본문 바로 뒤에 넣고, 그 건이 한 자문의 본문이면 "[자문4-2] 본문 - 제목" 으로 이름을 붙이고 이미 든 본문은 "[자문4-1] 본문 - 제목" 으로 바꾼다(같은 날 "따로 두지 말고 같이 둬. [자문] 본문2 이런식으로 두면 되잖아" → "첫번째 문서는 자문4-1, 두번째는 자문4-2"). 그 옆 '이 건 의견서 만들기' 아이콘은 그 건의 파일만 Claude 로 읽어
//   그 건의 의견서 문항만 만든다(같은 날 "특정 파일에 대해서만 의견서 만들기 … 그 해당 자문건에 대해서" — gmopinionbox.js make). 그 옆 'Part 로 나누기' 는 그 건의 파일을
//   Claude(consultSplit)가 정한 장 경계에서 Part 1 · Part 2 … 로 나눠 Part 마다 표지를 붙인 PDF 와 자문 건을 만든다(2026-12-22 "part1, part2 로 분리 … 표지까지" — src/consultsplit.js). 공문에는 '공문 첨부'가 켜진 보고서·자문의견서를 종류별로 묶는다.
//   자문 요청 메일에도 붙는다(2026-12-14 "보고서에 메일 붙여야지." — 줄의 '메일 첨부' 를 끄면 안 붙인다. 메일 탭의 첨부 목록·한도는 gmmailbox.js).
// 자문위원 탭 — 명단·이력을 붙여 넣거나(Ctrl+V) 파일·ZIP 으로 넣으면 Claude 가 성명·소속·직위·메일을 뽑아 줄로 넣는다(문서 읽기와 같은 작업 — read). Claude 가 닿지
//   않으면 붙여 넣은 글만 규칙으로 읽는다(src/consult.js peopleFromText). 사람마다 맡을 자문 건을 번호 단추로 고른다(머리의 건 단추는 모두에게).
//   여기 넣은 파일은 정보를 뽑는 재료라 공문에는 올리지 않는다('공문 첨부' 를 켜면 올린다).
//   사람마다 **등급**(S·AAA·AA·A — src/consultfee.js, 2026-12-14 "자문 위원별로 선택할 수 있게 해줘, 다만 서면은 건당 20이야")을 고른다. 대면·온라인 자문이면 그 등급의
//   시간당 금액 × 건별 시간 또는 건별 동일 금액을 적용하고, 서면은 등급·기존 입력과 무관하게 20만원으로 계산한다.
//
// 원본은 작업 한 벌의 consult(src/consult.js 의 모형 — works·experts·files)이고, 고칠 때마다 자문 건 표(consultCosts)를 초안의 cases 에 다시 써 넣는다 — 그 표에서
// 자문위원·소속직위·전체 예산을 세는 것, 공문 본문의 표, 메일 받는 사람 기본값은 패널·src/gongmun.js·gmmailbox.js 가 한다(changed 가 패널에 알린다).
// 사람이 두 탭에서 고치기 전(edited 아님)에는 모형이 초안의 표를 그대로 비춘다 — 참고 문서를 읽어 생긴 표, 표가 생기기 전 초안의 자문위원 글에서 지은 표.
// 올린 파일의 바이트는 작업 한 벌의 files(읽은 문서와 같은 보관함 — original·attachOnly·consult: 탭, 공문에 안 올리면 hold)에 둔다.
//
// gongmunpanel.js 가 만들고, 갈래·초안이 바뀔 때마다 update() 를 부른다. current() 는 { kind, cardId, work }(work 는 고른 카드의 작업 한 벌, 없으면 null).

import {
  blankConsult, normalizeConsult, addFiles, removeSource, setFileWork, mergeAll, splitAll, addWork, removeWork, setWork, autoReport,
  addExpert, removeExpert, setExpert, toggleExpertWork, toggleWorkForAll, absorb, consultFromCases, consultCosts, sameCases, consultStats,
  peopleFromText, junkEntry, baseName, setHours, mailOn, opinionFileKind, opinionDisplayName, firstPart, partName, partRenames, splitWork, MAX_EXPERTS, MAX_WORKS, MAX_FILES,
} from './src/consult.js';
import { splittable, splitSource, splitInput, planSplit, buildParts, canvasCover, SPLIT_COUNTS } from './src/consultsplit.js';
import { opinionBytes } from './src/opiniondraft.js';
import { GRADES, WRITTEN_FEE, gradeOf, gradeFee, consultBaseMethod, hoursOf, workTerms, feeForTerms, feeSummary } from './src/consultfee.js';
import { feeFields, feeList, feeShortcuts, paintFees } from './gmconsultfees.js';
import { moneyOf, won } from './src/gongmun.js';
import { toBase64 } from './src/consultattach.js';
import { zipList, unzipEntries, officeKind, officeText, officeTextBlock } from './src/officetext.js';
import { buildZip } from './src/zip.js';
import { uniqueName } from './src/mailgrab.js';
import { RECIPE } from './src/gmrecipe.js';
import { createOpinionBox } from './gmopinionbox.js';
import { replaceOpinionFile } from './src/opinionfiles.js';

/** 갈래의 자문 건 표 칸(레시피 reads 의 cases 목록) — 없으면 null. */
const casesSpec = (kind) => (RECIPE.purposes?.[kind]?.reads || []).find((r) => r.key === 'cases' && r.type === 'list') || null;
/** 두 탭이 서는 갈래 — 레시피 reads 에 cases 목록이 있는 목적(레시피 차례). */
export const CONSULT_KINDS = (RECIPE.order || []).filter((k) => casesSpec(k));
/** 그 표의 한도 — 줄 수(rows)와 칸마다의 글자 수(레시피의 max). 넘으면 관문이 공문 쓰기를 막으니 칸은 그만큼만 받고 표는 줄 수를 넘으면 알린다. */
export function caseLimits(kind) {
  const spec = casesSpec(kind);
  return { rows: spec?.max ?? 50, ...Object.fromEntries((spec?.item || []).filter((x) => Number.isFinite(x.max)).map((x) => [x.key, x.max])) };
}

/** 넣는 파일 하나의 한도 — 공문의 원본 첨부 한도(gongmunpanel.js ORIGINAL_LIMIT)와 같다. */
export const SRC_LIMIT = 25 * 1024 * 1024;
/** 한 번에 읽히는 그림·PDF 수와 한 장의 한도 — 문서 읽기(gongmunpanel.js MAX_FILES·FILE_LIMIT)와 같다. */
const READ_FILES = 5;
const READ_LIMIT = 10 * 1024 * 1024;
/** 한 번에 읽히는 글자(문서 읽기 입력은 1만 8천 자에서 잘린다)와 문서 파일 하나에서 뽑는 글자. */
const TEXT_ROOM = 16000;
const OFFICE_MAX = 7000;
/** ZIP 에서 꺼낼 때 풀어 낼 바이트의 합. */
const UNZIP_MAX = 200 * 1024 * 1024;

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((n || 0) / 1024))}KB`);
const short = (s, n = 14) => { const t = String(s || '').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const isZip = (f) => /\.zip$/i.test(f?.name || '') || /^application\/(?:x-)?zip(?:-compressed)?(?:;|$)/i.test(f?.type || '');
const EXT_TYPE = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
const typeOf = (name) => EXT_TYPE[(/\.([a-z0-9]{1,5})$/i.exec(String(name || '')) || [])[1]?.toLowerCase()] || '';
const viewable = (type) => /^image\//.test(type || '') || type === 'application/pdf';
const EMAIL_FIND = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

const dataUrlOf = (bytes, type) => `data:${type || 'application/octet-stream'};base64,${toBase64(bytes)}`;
function bytesOf(dataUrl) {
  const s = atob(String(dataUrl).slice(String(dataUrl).indexOf(',') + 1));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** 클립보드의 그림인가 — 크롬은 이름 없는 그림을 image.png 로 준다(엑셀·워드에서 복사한 표에 딸려 온다 — gongmunpanel.js clipShot 과 같다). */
const clipShot = (f) => /^image\.[a-z0-9]+$/i.test(f?.name || '');
const NOT_TEXT = new Set(['file', 'radio', 'checkbox', 'button', 'submit', 'reset', 'image', 'range', 'color']);
/** 붙여넣기가 글을 받는 칸에서 일어났는가(gongmunpanel.js typingIn 과 같다). */
function typingIn(target) {
  if (!target?.closest) return false;
  if (target.closest('textarea, [contenteditable="true"]')) return true;
  const input = target.closest('input');
  return !!input && !NOT_TEXT.has(input.type);
}

const ICON_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0-4 4m4-4 4 4"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>';
const ICON_FILE_ADD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6m-3-3h6"/></svg>';
const ICON_OPINION = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg>';
/** 자문위원 탭의 '위원 추가' — 사람 + 더하기(R&D 탭 '사람 더하기' #rdSupportAdd 와 같은 그림). */
const ICON_PERSON_ADD = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 19.5v-.5A5 5 0 0 1 7.5 14h3a5 5 0 0 1 5 5v.5M19 8v6M16 11h6"/></svg>';
/** 건 줄의 'Part 로 나누기' — 가운데를 점선으로 자른 문서. */
const ICON_SPLIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v5"/><path d="M14 3l5 5v2"/><path d="M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/><path d="M3 12.5h2.5m3 0h2.5m3 0h2.5m3 0H21"/></svg>';

/** 긴 글을 줄 단위로 max 자 안의 조각들로 — 한 줄이 max 를 넘으면 그 줄은 자른다. */
function chunkText(text, max = TEXT_ROOM) {
  const out = [];
  let cur = '';
  for (const line of String(text || '').split('\n')) {
    const piece = line.length > max ? line.slice(0, max) : line;
    if (cur && cur.length + piece.length + 1 > max) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur}\n${piece}` : piece;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

/**
 * @param {{ doc?: Document, current?: () => ({kind: string, cardId?: string, work: object|null}|null), tab?: () => string,
 *   changed?: (what: {files: boolean}) => void, read?: ((src: {files: object[], text: string}) => Promise<object[]>)|null,
 *   openBlob?: (blob: Blob, name: string) => unknown, today?: () => string }} [deps]
 *   tab 은 지금 보이는 작성 카드의 탭 이름(접혀 있으면 '') — 붙여넣기를 어느 탭이 받을지 정한다.
 *   started 는 의견서 문항을 만들기 시작했다는 알림 — attachmentIssue 가 달라졌으니 메일 칸을 다시 그린다.
 *   changed 는 모형을 고쳐 초안의 cases 를 다시 썼다는 알림 — 패널이 고친 칸 표시(touched)·첨부 목록(files 가 true 일 때)·저장·다시 그리기를 한다.
 *   read 는 Claude 로 읽기(문서 읽기 작업 — 그 답의 cases 줄들). 없거나 던지면 붙여 넣은 글만 규칙으로 읽는다.
 */
export function createConsultBox({
  doc = document, current = () => null, tab = () => '', changed = () => {}, started = () => {}, read = null, askOpinion = null, askLocation = null, today = () => '',
  askAnswer = null, askSplit = null, toPdf = null, pdfText = null, drawCover = null,
  openBlob = async (blob, name) => {
    const url = URL.createObjectURL(blob);
    setTimeout(() => URL.revokeObjectURL(url), 600_000);
    if (viewable(blob.type)) await chrome.tabs.create({ url });
    else await chrome.downloads.download({ url, filename: name, saveAs: false });
  },
} = {}) {
  const $ = (id) => doc.getElementById(id);
  const el = { experts: $('gmExperts'), works: $('gmWorks'), fees: $('gmWorkFees'), tabExperts: $('gmViewExperts'), tabWorks: $('gmViewWorks') };
  const off = { update() {}, onPaste: () => false, absorbRead() {}, isBusy: () => false, attachmentIssue: () => '', state: {} };
  if (!el.experts || !el.works) return off;
  // busy: 탭마다 넣거나 읽는 중 · msg: 탭마다 상태 줄 · shape: 지금 그려 둔 줄의 꼴 · seed: 표시용 모형을 만들 때 쓴 표와 행별 연결
  // split: 건 줄의 'Part 로 나누기' 칸 하나(열려 있으면 — 어느 건·파일, 몇 개로, 단계, Claude 가 나눈 것)
  const tabState = () => ({ busy: { experts: false, works: false }, msg: { experts: null, works: null }, shape: '', fileShape: '', split: null });
  const st = { ...tabState(), seed: new WeakMap(), normed: new WeakSet(), syncing: false };
  const panelOf = (t) => (t === 'experts' ? el.experts : el.works);
  const isOn = (kind) => CONSULT_KINDS.includes(kind);
  const work = (c = current()) => c && isOn(c.kind) && c.work ? c.work : null;
  const opinions = createOpinionBox({ panel: el.works, current: work, save: commit, started, ask: askOpinion, askLocation, askAnswer, download: openBlob, open: (key) => openFile(key) });
  const splitting = () => st.split?.phase === 'busy' || st.split?.phase === 'build';
  const isBusy = () => st.busy.experts || st.busy.works || opinions.isBusy() || splitting();
  const attachmentIssue = () => st.busy.works ? '자문 파일을 준비하고 있습니다.' : opinions.attachmentIssue();
  const named = (w) => (Array.isArray(w?.draft?.cases) ? w.draft.cases : []).filter((r) => r && String(r.name || '').trim());

  /**
   * 작업 한 벌의 모형 — 사람이 두 탭에서 고치기 전(edited 아님)에는 초안의 자문 건 표를 그대로 비춘다(표가 바뀌면 다시 짓는다). make 면 없을 때 빈 모형을 만든다.
   */
  function modelOf(w, make = false) {
    if (!w) return null;
    if (w.consult && !st.normed.has(w.consult)) {
      w.consult = normalizeConsult(w.consult);
      st.normed.add(w.consult);
    }
    if (!w.consult?.edited) {
      const rows = named(w);
      const sig = JSON.stringify(rows);
      if (!w.consult || st.seed.get(w.consult)?.sig !== sig) {
        if (rows.length) {
          const refs = new Map();
          w.consult = consultFromCases(rows, (row, expert, work) => refs.set(row, { expert, work }));
          st.seed.set(w.consult, { sig, links: rows.map(row => refs.get(row)) });
          st.normed.add(w.consult);
        } else {
          delete w.consult;
        }
      }
    }
    if (!w.consult && make) {
      w.consult = blankConsult();
      st.normed.add(w.consult);
      // 빈 표에서 지은 것으로 적어 둔다 — 적지 않으면 다음 그리기가 '표가 바뀌었다' 로 보고 지워, 넣던 파일이 말없이 버려진다.
      st.seed.set(w.consult, { sig: JSON.stringify(named(w)), links: [] });
    }
    return w.consult || null;
  }

  const say = (t, text, cls = '') => { st.msg[t] = text ? { text, cls } : null; paintMeta(); };
  const limits = () => caseLimits(current()?.kind);
  const allWritten = (w, costs) => costs.byWork.size
    ? [...costs.byWork.values()].every(({ terms }) => terms.method === '서면') : consultBaseMethod(w.draft) === '서면';

  // 구형 초안은 한 문건을 맡은 두 사람의 금액이 다를 수 있다. 표시용 모형에서 다시 계산하지 않고 원래 줄을 묶는다.
  function boxCosts(w, m, costs = consultCosts(m, w.draft, w.files, limits())) {
    if (m.edited || !m.works.length) return costs;
    const links = st.seed.get(m)?.links || [];
    const byWork = new Map(m.works.map(x => [x, []]));
    const byExpert = new Map(m.experts.map(e => [e, []]));
    costs.lines.forEach((line, i) => {
      const ref = links[i];
      if (!ref) return;
      const item = { ...line, ...ref };
      byWork.get(ref.work)?.push(item);
      byExpert.get(ref.expert).push(item);
    });
    for (const [x, lines] of byWork) {
      const summary = feeSummary(lines);
      const terms = lines.length ? { ...lines[0].terms, fee: summary.unit } : workTerms(x, m, w.draft);
      byWork.set(x, { ...summary, terms });
    }
    for (const [e, lines] of byExpert) byExpert.set(e, feeSummary(lines));
    return { ...costs, byWork, byExpert };
  }

  /** 모형을 고쳤다 — 자문 건 표를 초안에 다시 쓰고 패널에 알린 뒤 다시 그린다. */
  function commit({ files = false, method = false } = {}) {
    const w = work();
    const m = w?.consult;
    if (!m) return;
    m.edited = true;
    const costs = consultCosts(m, w.draft, w.files, limits());
    if (!('cases' in w.draft) || !sameCases(costs.cases, w.draft.cases)) w.draft.cases = costs.cases;
    changed({ files, ...(method ? { method } : {}) }, costs);
    paint(costs);
  }

  /* ---------------------------------------------------------- 그리기 */

  const stored = (w, t, src) => (w?.files || []).find((x) => x.name === src && x.consult === t) || null;
  const sourcesOf = (m, t) => [...new Set(m.files.filter((f) => f.tab === t).map((f) => f.src))];

  // 문항 편집 중 자동 생성된 양식의 이름·크기만 바뀌면 아래 파일 목록만 갱신한다.
  function fileShapeOf(w, m, t) {
    return [
      m.files.filter(f => f.tab === t).map(f => [f.key, f.src, f.path, f.name, f.size, f.work, f.custom, f.opinionFor, f.note]),
      sourcesOf(m, t).map(s => {
        const x = stored(w, t, s);
        return [s, x?.size, !!x?.dataUrl, !!x?.hold, !!x && mailOn(x)];
      }),
    ];
  }

  function shapeOf(w, m, written) {
    const rows = m.files.filter(f => f.tab === 'works');
    return JSON.stringify([
      m.experts.map((e) => [e.id, e.works]), m.works.map((x) => x.id), fileShapeOf(w, m, 'experts'),
      !!(m.works.length || rows.length), rows.filter(f => f.work).map(f => f.work),
      st.busy.experts, st.busy.works, written,
    ]);
  }

  function workOptions(m, f) {
    return `<option value=""${f.work ? '' : ' selected'}>자문 대상 아님</option>`
      + m.works.map((x, i) => `<option value="${esc(x.id)}" data-opt="${esc(x.id)}"${f.work === x.id ? ' selected' : ''}>건 ${i + 1}</option>`).join('')
      + '<option value="new">새 건으로</option>';
  }

  function fileControl(m, f, have) {
    if (f.tab !== 'works') return '';
    const kind = opinionFileKind(f.name);
    const name = esc(opinionDisplayName(f.name));
    const key = esc(f.key);
    if (!kind) return `<select data-act="file-work" data-key="${key}" aria-label="${name} 이(가) 드는 자문 건">${workOptions(m, f)}</select>`;
    const disabled = st.busy.works || !have ? ' disabled' : '';
    const accept = kind === 'word' ? '.docx' : '.html,.htm';
    return `<span class="gmc-form-actions">`
      + `<button type="button" data-act="pick-form" data-key="${key}" aria-label="${name} 파일 교체" title="${name} 파일 교체 (${accept})"${disabled}>파일 교체</button>`
      + `<input hidden type="file" data-act="replace-form" data-key="${key}" accept="${accept}" aria-label="${name} 교체 파일 선택"${disabled}>`
      + (f.custom && f.opinionFor ? `<button type="button" data-act="restore-form" data-key="${key}" aria-label="${name} 자동 복원" title="현재 문항으로 만든 양식으로 복원합니다."${disabled}>자동 복원</button>` : '')
      + '</span>';
  }

  function fileLabel(f, have) {
    const name = esc(f.tab === 'works' ? opinionDisplayName(f.name) : f.name);
    const title = f.custom ? `${name} · 교체한 파일 ${esc(f.custom)}` : name;
    const cls = `gmc-open${f.path ? '' : ' gmc-src-name'}${f.custom ? ' gmc-custom' : ''}`;
    return have
      ? `<button type="button" class="${cls}" data-act="open" data-key="${esc(f.key)}" title="${title} — 누르면 엽니다">${name}</button>`
      : `<span class="${cls}" title="${title}">${name}</span>`;
  }

  /** 올린 파일의 줄 — 넣은 파일마다 한 묶음(이름·크기·지우기 / 드는 건·공문 첨부), ZIP 이면 안의 파일이 줄마다. */
  function filesHtml(w, m, t) {
    const srcs = sourcesOf(m, t);
    if (!srcs.length) return '';
    return `<ul class="gmc-files">${srcs.map((src) => {
      const rows = m.files.filter((f) => f.tab === t && f.src === src);
      const zip = rows.some((f) => f.path);
      const x = stored(w, t, src);
      const have = !!x?.dataUrl;
      const total = x?.size ?? rows.reduce((n, f) => n + f.size, 0);
      const name = zip
        ? `<span class="gmc-src-name" title="${esc(src)}">${esc(src)}</span>`
        : fileLabel(rows[0], have);
      const pick = zip ? '' : fileControl(m, rows[0], have);
      const attach = have
        ? `<label class="gmc-attach" title="${t === 'works' ? '자문 대상 보고서와 자문의견서만 종류별로 묶어 공문에 첨부합니다.' : '이 파일을 원본 그대로 공문에 추가합니다.'}"><input type="checkbox" data-act="attach"${x.hold ? '' : ' checked'} />공문 첨부</label>`
          + `<label class="gmc-attach gmc-mail" title="자문 요청 메일에 붙입니다. ZIP 안의 HTML은 별도로 첨부합니다."><input type="checkbox" data-act="mail"${mailOn(x) ? ' checked' : ''} />메일 첨부</label>`
        : '<span class="gmc-gone">파일이 남아 있지 않습니다 — 다시 넣어 주세요</span>';
      const note = rows[0]?.note && !zip ? `<span class="gmc-file-note">${esc(rows[0].note)}</span>` : '';
      // 자동 첨부는 건을 지울 때 함께 빠진다. 개별 파일은 교체하거나 첨부 선택을 끈다.
      const remove = !zip && rows[0].opinionFor ? '' :
        `<button type="button" class="icon gmc-del" data-act="del-src" title="이 파일 빼기" aria-label="${esc(src)} 빼기">×</button>`;
      const entries = zip ? `<ul class="gmc-entries">${rows.map((f) => `<li class="gmc-file" data-file="${esc(f.key)}">`
        + fileLabel(f, have)
        + `<span class="gmc-size">${esc(sizeText(f.size))}</span>`
        + fileControl(m, f, have)
        + '</li>').join('')}</ul>` : '';
      return `<li class="gmc-src" data-src="${esc(src)}"><div class="gmc-row">${name}<span class="gmc-size">${zip ? `ZIP · ${rows.length}개 · ` : ''}${esc(sizeText(total))}</span>`
        + remove + '</div>'
        + `<div class="gmc-row gmc-opts">${pick}${attach}${note}</div>${entries}</li>`;
    }).join('')}</ul>`;
  }

  /** 끌어 놓는 칸과 그 옆 단추 하나. icon 은 단추 글자 앞에 그대로 넣는 SVG(상수만 — 글자 actText 는 esc 를 거친다). */
  function intakeHtml(t, has, lead, more, how, act, actText, icon = '') {
    const busy = st.busy[t];
    return `<div class="gm-intake gmc-intake${has ? ' compact' : ''}" data-zone="${t}" aria-busy="${busy}">`
      + `<label class="gm-drop" title="${esc(how)}"><input type="file" multiple data-pick="${t}"${busy ? ' disabled' : ''} />`
      + `<span class="gm-drop-lead">${ICON_UP}<span>${esc(busy ? '넣는 중…' : has ? more : lead)}</span></span><span class="gm-drop-how">${esc(how)}</span></label>`
      + `<div class="gm-intake-actions"><button type="button" class="ghost small" data-act="${act}">${icon}${esc(actText)}</button></div></div>`
      + `<p class="gmc-status" data-status="${t}" role="status" aria-live="polite"></p>`;
  }

  const manwon = (n) => `${Math.round(n / 10000).toLocaleString('ko-KR')}만원`;
  const gradeOptions = (grade) => `<option value=""${grade ? '' : ' selected'}>등급</option>`
    + GRADES.map((g) => `<option value="${g.id}" title="${esc(`${g.id}급 · 시간당 ${manwon(g.rate)} — ${g.who}`)}"${grade === g.id ? ' selected' : ''}>${g.id}</option>`).join('');

  /**
   * 자문위원 줄 위의 자문료 줄 — 서면이면 건당 금액만 말하고, 대면·온라인이면 자문 시간 칸(등급의 시간당 금액에 곱한다). 접힌 '등급 기준' 에 등급마다의 금액과 기준.
   * 자문위원이 없으면 서지 않는다.
   */
  function rateHtml(m, written) {
    if (!m.experts.length) return '';
    const hours = written ? ''
      : `<label class="gmc-hours">기본 시간<input type="text" data-hours value="${m.hours != null ? esc(m.hours) : ''}" placeholder="1" inputmode="decimal" aria-label="기본 자문 시간(시간)" autocomplete="off" />시간</label>`;
    return `<div class="gmc-rate"><span data-rate-note></span>${hours}`
      + '<details class="gmc-grades"><summary>등급 기준</summary><ul>'
      + GRADES.map((g) => `<li><b>${g.id}</b> 시간당 ${manwon(g.rate)} — ${esc(g.who)}</li>`).join('')
      + `<li><b>서면</b> 등급과 무관하게 건당 ${manwon(WRITTEN_FEE)}</li></ul>`
      + '<p>사내규정 10-11 「기타수당 관련 기준」의 사외강사 강사료 등급표 — 딱 맞는 항목이 없으면 가장 가까운 등급을 씁니다.</p></details></div>';
  }

  function expertsHtml(w, m, written) {
    const lim = limits();
    const text = (ph, f, v, extra = '') => `<input type="text" data-f="${f}" value="${esc(v)}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" spellcheck="false"${lim[f] ? ` maxlength="${lim[f]}"` : ''}${extra} />`;
    return intakeHtml('experts', m.experts.length || sourcesOf(m, 'experts').length, '자문위원 명단·이력을 넣으세요', '명단·이력 더 넣기 — 붙여넣기 · 파일 · ZIP',
      '붙여넣기(Ctrl+V) · 파일 · ZIP — 성명·소속·직위·메일을 뽑아 넣습니다', 'add-expert', '위원 추가', ICON_PERSON_ADD)
      + filesHtml(w, m, 'experts')
      + '<div class="gmc-head"><strong data-count="experts"></strong><span class="gmc-sum" data-sum="experts"></span></div>'
      + rateHtml(m, written)
      + `<div class="gmc-legend" data-legend role="group" aria-label="자문 건 — 누르면 모두에게 맡기거나 뗍니다"${m.works.length && m.experts.length ? '' : ' hidden'}>`
      + `<span class="gmc-legend-lead">모두에게</span>${m.works.map((x, i) => `<button type="button" class="gmc-pick gmc-all" data-act="all" data-work="${esc(x.id)}" aria-pressed="false">${i + 1}</button>`).join('')}</div>`
      + `<ol class="gmc-list gmc-experts">${m.experts.map((e, i) => `<li class="gmc-item" data-expert="${esc(e.id)}"><div class="gmc-row">`
        + text('성명', 'name', e.name, ' class="gmc-name"') + text('소속', 'org', e.org) + text('직위', 'title', e.title, ' class="gmc-title"')
        + `<select data-f="grade" class="gmc-grade" aria-label="등급">${gradeOptions(e.grade)}</select>`
        + '<button type="button" class="icon gmc-del" data-act="del-expert" title="이 자문위원 지우기" aria-label="자문위원 지우기">×</button></div>'
        + `<div class="gmc-row gmc-contact">${text('메일 주소', 'email', e.email, ' inputmode="email"')}`
        + `<label class="gmc-reply-by" title="이 위원의 요청 메일에 표시하고 참여하는 공문의 자문 기간에 반영합니다">회신 기한<input type="date" data-f="replyBy" value="${esc(e.replyBy || '')}" aria-label="자문위원 ${i + 1} 회신 기한" /></label>`
        + '<span class="gmc-picks" role="group" aria-label="맡을 자문 건">'
        + m.works.map((x, i) => { const on = e.works.includes(x.id); return `<button type="button" class="gmc-pick${on ? ' active' : ''}" data-act="pick" data-work="${esc(x.id)}" aria-pressed="${on}">${i + 1}</button>`; }).join('')
        + '</span></div></li>').join('')}</ol>`
      + '<p class="gmc-note" data-note="experts"></p>';
  }

  /** 건 줄의 'Part 로 나누기' 아이콘 — 나눌 수 있는 파일(PDF·워드·한글·파워포인트)이 든 건에서만 눌린다. */
  function splitButton(targets, x, i, busy) {
    const can = targets.some((f) => f.work === x.id && splittable(f.name));
    const title = can ? '이 건 Part 로 나누기 — Claude(로컬 CLI · Opus)가 장이 시작하는 쪽에서 Part 1 · Part 2 … 로 나누고 Part 마다 표지를 붙입니다'
      : 'PDF·워드·한글·파워포인트 파일이 든 건만 Part 로 나눌 수 있습니다';
    return `<button type="button" class="icon gmc-add" data-act="split-open" title="${title}" aria-label="건 ${i + 1} Part 로 나누기" aria-expanded="false"${busy || (can ? '' : ' disabled')}>${ICON_SPLIT}</button>`;
  }

  function worksHtml(w, m) {
    const lim = limits();
    const cap = (f) => (lim[f] ? ` maxlength="${lim[f]}"` : '');
    const targets = m.files.filter((f) => f.tab === 'works');
    const merged = m.works.some((x) => targets.filter((f) => f.work === x.id).length > 1);
    const many = targets.filter((f) => f.work).length > 1 && m.works.filter((x) => targets.some((f) => f.work === x.id)).length > 1;
    const busy = st.busy.works ? ' disabled' : '';
    return intakeHtml('works', m.works.length || targets.length, '자문 받을 파일을 넣으세요', '자문 파일 더 넣기 — 파일 · ZIP',
      '드래그 · 눌러서 고르기 — ZIP 은 풀어서 보입니다', 'add-work', '＋ 파일 없이 건 더하기')
      + '<div class="gmc-head"><strong data-count="works"></strong><span class="gmc-sum" data-sum="works"></span></div>'
      + (m.works.length > 1 ? feeShortcuts() : '')
      + `<div class="gmc-acts"${many || merged ? '' : ' hidden'}>`
      + `<button type="button" class="ghost small" data-act="merge"${many ? '' : ' disabled'} title="건에 든 파일을 모두 한 건으로 병합합니다">모두 한 건으로 병합</button>`
      + `<button type="button" class="ghost small" data-act="split"${merged ? '' : ' disabled'} title="병합한 건을 파일마다 한 건으로 풉니다">파일마다 한 건</button></div>`
      + `<ol class="gmc-list gmc-works">${m.works.map((x, i) => `<li class="gmc-item" data-work="${esc(x.id)}"><div class="gmc-row"><span class="gmc-no">${i + 1}</span>`
        + `<input type="text" data-f="report" value="${esc(x.report)}" placeholder="자문 대상(보고서) 이름" aria-label="건 ${i + 1} 자문 대상" autocomplete="off" spellcheck="false"${cap('report')} />`
        + '<button type="button" class="icon gmc-del" data-act="del-work" title="이 건 지우기 — 든 파일은 남습니다" aria-label="건 지우기">×</button></div>'
        + `<div class="gmc-row"><input type="text" data-f="topic" value="${esc(x.topic)}" placeholder="자문 내역 — 무엇을 자문하는지" aria-label="건 ${i + 1} 자문 내역" autocomplete="off" spellcheck="false"${cap('topic')} />`
        + '<span class="gmc-meta"><span data-meta></span><time data-opinion-time hidden></time></span>'
        + `<button type="button" class="icon gmc-add" data-act="add-file" title="이 건에 파일 더하기 — 파일 · ZIP (이 줄 위에 끌어 놓아도 됩니다)" aria-label="건 ${i + 1}에 파일 더하기"${busy}>${ICON_FILE_ADD}</button>`
        + `<input hidden type="file" multiple data-pick="works" data-into="${esc(x.id)}" aria-label="건 ${i + 1}에 넣을 파일 고르기"${busy} />`
        + `<button type="button" class="icon gmc-add" data-act="opinion" title="이 건 의견서 만들기 — 이 건에 든 파일을 모두 Claude로 읽어 이 건의 문항만 새로 만듭니다" aria-label="건 ${i + 1} 의견서 만들기"${busy}>${ICON_OPINION}</button>`
        + splitButton(targets, x, i, busy) + '</div>' + feeFields(i) + '<div class="gmc-split-host" data-split-host></div></li>').join('')}</ol>`
      + '<p class="gmc-note" data-note="works"></p>'
      + (m.works.length ? '<div data-opinions></div>' : '')
      + '<div data-work-files></div>';
  }

  /** 칸의 글에 따라 바뀌는 것 — 머리의 셈, 건 단추의 이름, 메뉴의 건 이름, 알림, 상태 줄. 칸은 건드리지 않는다. */
  function paintMeta(costs) {
    const w = work();
    if (!w) return;
    const m = modelOf(w) || blankConsult();
    costs ||= boxCosts(w, m);
    const stats = consultStats(m, w.files, costs);
    const { total, byExpert, byWork } = costs;
    const nameOf = (x, i) => x.report.trim() || x.topic.trim() || `건 ${i + 1}`;
    const set = (root, sel, text) => { const n = root.querySelector(sel); if (n && n.textContent !== text) n.textContent = text; };
    const totalText = total != null ? `전체 예산 ${won(total)}` : stats.cases ? '전체 예산 — 비용을 모르는 건이 있습니다' : '';
    // 자문위원 탭
    set(el.experts, '[data-count="experts"]', `자문위원 ${stats.people}명`);
    set(el.experts, '[data-sum="experts"]', [stats.works ? `자문 건 ${stats.works}건` : '', stats.cases ? `표 ${stats.cases}줄` : '', totalText].filter(Boolean).join(' · '));
    for (const b of el.experts.querySelectorAll('[data-act="all"], [data-act="pick"]')) {
      const i = m.works.findIndex((x) => x.id === b.dataset.work);
      if (i < 0) continue;
      const x = m.works[i];
      const person = m.experts.find(e => e.id === b.closest('[data-expert]')?.dataset.expert);
      const { terms } = byWork.get(x);
      const assigned = byExpert.get(person)?.lines.find(line => line.work === x);
      const amount = !person ? (terms.feeMode === 'grade' ? '등급별' : won(terms.fee))
        : assigned ? won(assigned.fee) || '금액 미정' : won(feeForTerms(terms, person));
      const label = `건 ${i + 1} — ${nameOf(x, i)} · ${terms.method} ${amount}`;
      if (b.dataset.act === 'all') {
        const all = m.experts.length > 0 && m.experts.every((e) => e.works.includes(x.id));
        b.classList.toggle('active', all);
        b.setAttribute('aria-pressed', String(all));
        b.textContent = `${i + 1} ${short(nameOf(x, i))}`;
        b.title = `${label} — 누르면 ${all ? '모두에게서 뗍니다' : '모두에게 맡깁니다'}`;
      } else {
        b.title = label;
        b.setAttribute('aria-label', label);
      }
    }
    const written = allWritten(w, costs);
    const unitField = $('gmF_unit')?.closest('[data-field]');
    if (unitField) unitField.hidden = written && !!m.edited;
    if (el.fees) set(el.fees, '[data-sum="fees"]', totalText);
    const hours = hoursOf(m.hours);
    set(el.experts, '[data-rate-note]', written ? `서면 자문 — 등급과 무관하게 건당 ${won(WRITTEN_FEE)}` : '대면·온라인 자문 — 등급의 시간당 금액 × 자문 시간 또는 건별 동일 금액. 서면은 1인당 20만원입니다.');
    for (const sel of el.experts.querySelectorAll('select[data-f="grade"]')) {
      const e = m.experts.find((x) => x.id === sel.closest('[data-expert]')?.dataset.expert);
      const g = gradeOf(e?.grade);
      sel.classList.toggle('off', written);
      const amounts = (byExpert.get(e)?.lines || []).filter(line => line.work)
        .map(line => `자문 ${m.works.indexOf(line.work) + 1} · ${won(line.fee) || '금액 미정'}`);
      sel.title = written ? `서면 자문은 등급과 무관하게 건당 ${won(WRITTEN_FEE)}입니다${g ? ` (${g.id}급은 대면·온라인 자문일 때 씁니다)` : ''}`
        : amounts.length ? [g ? `${g.id}급 — 시간당 ${won(g.rate)}` : '등급 미지정 · 기본 단가 적용', ...amounts].join('\n')
        : g ? `${g.id}급 — 시간당 ${won(g.rate)} × ${hours}시간 = ${won(gradeFee(g.id, hours))}`
          : '등급을 고르면 시간당 금액 × 자문 시간이 이 사람의 자문료가 됩니다(고르지 않으면 건당 자문료)';
    }
    const hoursInput = el.experts.querySelector('[data-hours]');
    if (hoursInput && doc.activeElement !== hoursInput) {
      const v = m.hours != null ? String(m.hours) : '';
      if (hoursInput.value !== v) hoursInput.value = v;
    }
    const hints = [];
    const over = stats.cases > limits().rows ? `자문 건 표가 ${stats.cases}줄입니다 — 공문에는 ${limits().rows}줄까지 넣습니다(자문위원이 맡는 건을 줄이거나 건을 병합하세요)` : '';
    if (over) hints.push(over);
    if (!stats.works && stats.people) hints.push('자문 파일 탭에서 자문 건을 지으면 사람마다 맡을 건을 고릅니다');
    if (stats.idle.length) hints.push(`맡을 건을 고르지 않은 자문위원 ${stats.idle.length}명 — ${stats.idle.join(' · ')}`);
    if (stats.noMail.length) hints.push(`메일 주소가 없는 자문위원 ${stats.noMail.length}명 — ${stats.noMail.join(' · ')}`);
    set(el.experts, '[data-note="experts"]', hints.join(' / '));
    // 자문 파일 탭
    set(el.works, '[data-count="works"]', `자문 건 ${stats.works}건`);
    set(el.works, '[data-sum="works"]', totalText);
    paintFees(el, m, w, byWork);
    set(el.works, '[data-count="files"]', `올린 파일 ${m.files.filter((f) => f.tab === 'works').length}개`);
    for (const li of el.works.querySelectorAll('[data-work].gmc-item')) {
      const x = m.works.find((y) => y.id === li.dataset.work);
      if (!x) continue;
      const fs = m.files.filter((f) => f.tab === 'works' && f.work === x.id);
      const who = m.experts.filter((e) => e.name.trim() && e.works.includes(x.id)).map((e) => e.name.trim());
      const meta = li.querySelector('[data-meta]');
      const text = [fs.length ? `파일 ${fs.length}` : '파일 없음', `위원 ${who.length}`].join(' · ');
      if (meta.textContent !== text) meta.textContent = text;
      meta.title = [fs.length ? `파일: ${fs.map((f) => f.name).join(', ')}` : '', who.length ? `자문위원: ${who.join(' · ')}` : '맡은 자문위원이 없습니다'].filter(Boolean).join('\n');
    }
    for (const o of el.works.querySelectorAll('option[data-opt]')) {
      const i = m.works.findIndex((x) => x.id === o.dataset.opt);
      const text = i < 0 ? o.textContent : `건 ${i + 1} · ${short(nameOf(m.works[i], i), 12)}`;
      if (o.textContent !== text) o.textContent = text;
    }
    set(el.works, '[data-note="works"]', stats.open.length && stats.people ? `맡은 자문위원이 없는 건 ${stats.open.length}개 — ${stats.open.map((s) => short(s, 16)).join(' · ')} (자문위원 탭에서 고릅니다)` : '');
    for (const t of ['experts', 'works']) {
      const p = panelOf(t).querySelector(`[data-status="${t}"]`);
      if (!p) continue;
      const msg = st.msg[t];
      p.className = `gmc-status${msg?.cls ? ` ${msg.cls}` : ''}`;
      if (p.textContent !== (msg?.text || '')) p.textContent = msg?.text || '';
    }
    if (el.tabExperts) el.tabExperts.title = `자문위원 ${stats.people}명${stats.idle.length ? ` · 건을 고르지 않은 ${stats.idle.length}명` : ''}`;
    if (el.tabWorks) el.tabWorks.title = `자문 건 ${stats.works}건 · 올린 파일 ${m.files.filter((f) => f.tab === 'works').length}개`;
  }

  /** 쓰고 있지 않은 칸의 글을 모형에 맞춘다(다른 창이 고쳤거나 뒷정리가 이름을 바꿨다). */
  function syncValues(m) {
    const active = doc.activeElement;
    for (const input of [...el.experts.querySelectorAll('[data-f]'), ...el.works.querySelectorAll('[data-f]')]) {
      if (input === active || input.closest('[data-work-terms]')) continue;
      const li = input.closest('[data-expert], [data-work]');
      const row = li?.dataset.expert ? m.experts.find((e) => e.id === li.dataset.expert) : m.works.find((x) => x.id === li?.dataset.work);
      if (!row) continue;
      const f = input.dataset.f;
      const v = f === 'fee' ? (row.fee != null ? row.fee.toLocaleString('ko-KR') : '') : row[f] ?? '';
      if (input.value !== v) input.value = v;
    }
  }

  /** 초점이 있는 칸·단추의 표 — 줄(자문위원·건·파일·넣은 파일)과 그 안의 무엇인지. 줄을 다시 그린 뒤 같은 것을 찾는 데 쓴다. */
  const ROWS = ['expert', 'file', 'src'];
  function markOf(node) {
    const li = node.closest('[data-expert], .gmc-item[data-work], [data-file], [data-src]');
    const row = li ? (li.matches('.gmc-item[data-work]') ? `work:${li.dataset.work}` : ROWS.map((k) => (li.dataset[k] ? `${k}:${li.dataset[k]}` : '')).find(Boolean)) : '';
    return [row, node.dataset.f || '', node.dataset.act || '', node.dataset.key || '', node.dataset.act === 'pick' || node.dataset.act === 'all' ? node.dataset.work || '' : ''].join('|');
  }
  /** 다시 그리기 전의 초점 — 줄을 다시 그린 뒤 같은 단추·칸으로 돌려놓는다. */
  function focusKey() {
    const a = doc.activeElement;
    if (!a?.dataset || !(el.experts.contains(a) || el.works.contains(a)) || !(a.dataset.f || a.dataset.act)) return null;
    return { panel: el.experts.contains(a) ? el.experts : el.works, mark: markOf(a) };
  }

  let card = null;
  function paint(ready) {
    const c = current();
    const w = work(c);
    const key = w && (c.cardId || w);
    // 다른 카드의 줄 번호와 파일 이름이 같아도 입력 칸과 진행 상태를 재사용하지 않는다.
    // busy 객체도 새로 만들어, 전환 전에 시작한 작업의 뒤늦은 응답을 가린다.
    if (card !== key) {
      card = key;
      Object.assign(st, tabState());
      el.experts.replaceChildren();
      el.works.replaceChildren();
      if (el.fees) { el.fees.replaceChildren(); el.fees.hidden = true; }
      opinions.reset();
    }
    if (!w) return;
    const m = modelOf(w) || blankConsult();
    // 저장소에서 읽은 모형을 정규화하면 Map의 키인 건·위원 객체도 달라진다.
    const reusable = ready && (!m.edited || (m.works.every(x => ready.byWork.has(x)) && m.experts.every(e => ready.byExpert.has(e))));
    const costs = boxCosts(w, m, reusable ? ready : undefined);
    // 두 탭 밖에서 줄의 금액을 정하는 것이 바뀌었다(자문 내역 탭의 자문 방식 — 서면이면 등급을 보지 않는다) — 사람이 고친 모형이면 표를 다시 써 넣는다.
    if (m.edited && !st.syncing) {
      const rows = costs.cases;
      if (!sameCases(rows, w.draft.cases)) {
        st.syncing = true;
        try {
          w.draft.cases = rows;
          changed({ files: false }, costs);
        } finally {
          st.syncing = false;
        }
      }
    }
    const written = allWritten(w, costs);
    const shape = shapeOf(w, m, written);
    const fileShape = JSON.stringify(fileShapeOf(w, m, 'works'));
    const redraw = shape !== st.shape;
    const back = redraw || fileShape !== st.fileShape ? focusKey() : null;
    if (redraw) {
      st.shape = shape;
      el.experts.innerHTML = expertsHtml(w, m, written);
      el.works.innerHTML = worksHtml(w, m);
      if (el.fees) {
        el.fees.innerHTML = feeList(m, esc);
        el.fees.hidden = !m.works.length;
      }
    } else {
      syncValues(m);
    }
    if (redraw || fileShape !== st.fileShape) {
      st.fileShape = fileShape;
      const files = filesHtml(w, m, 'works');
      el.works.querySelector('[data-work-files]').innerHTML = files
        ? '<div class="gmc-head"><strong data-count="files"></strong><span class="gmc-sum">보고서에 같은 건을 선택하면 병합됩니다.</span></div>' + files : '';
      if (back) [...back.panel.querySelectorAll('[data-f], [data-act]')].find((n) => markOf(n) === back.mark)?.focus();
    }
    opinions.paint();
    paintSplit();
    paintMeta(costs);
  }

  /* ---------------------------------------------------------- 파일 넣기 */

  /**
   * 파일·ZIP 을 넣는다 — 바이트는 작업 한 벌의 files 에(원본 첨부 꼴), 줄은 모형에. ZIP 은 안의 파일 이름·크기만 읽는다.
   * 자문위원 탭이면 넣은 것에서 자문위원 정보를 뽑는다(extract). into(자문 파일 탭의 건 id)가 있으면 새 건을 짓지 않고 그 건에 넣는다 —
   * 그 건의 파일이 ZIP 안에 있으면 낱개 파일은 그 ZIP 에(joinZip), 그 건이 한 자문의 본문이면 이름은 "[자문4-2] 본문 - 제목"(partName)이고
   * 이미 든 본문도 "[자문4-1] 본문 - 제목" 으로 바꾼다(partRenames — 2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2 … 파일도이렇게 저장하고").
   */
  async function ingest(t, fileList, into = '') {
    const w = work();
    const files = [...(fileList || [])];
    if (!w || !files.length || st.busy[t]) return;
    const m = modelOf(w, true);
    const target = t === 'works' ? into : '';
    const busy = st.busy;
    const active = () => busy === st.busy && work() === w && w.consult === m;
    busy[t] = true;
    say(t, `넣는 중입니다… (${files.length}개)`, 'busy');
    paint();
    const notes = [];
    const picked = [];
    const rows = [];
    const feeds = [];
    const joins = [];
    let parts = 0;
    let joined = [];
    let host = null;
    let renamed = 0;
    try {
      for (const f of files) {
        const label = f.name || '파일';
        if (!f.size) { notes.push(`${label} 은(는) 빈 파일입니다`); continue; }
        if (f.size > SRC_LIMIT) { notes.push(`${label} 은(는) 너무 큽니다(${sizeText(f.size)}) — 파일 하나 ${sizeText(SRC_LIMIT)} 까지`); continue; }
        if (m.files.length + rows.length + joins.length >= MAX_FILES) { notes.push(`파일은 ${MAX_FILES}줄까지입니다 — ${label} 부터 넣지 않았습니다`); break; }
        // 이름은 작업 한 벌 안에서 겹치지 않게(읽은 문서·다른 탭의 파일과도) — 겹치면 _2. 붙여 넣은 그림(image.png)은 무엇인지 보이게 이름을 붙인다.
        const raw = clipShot(f) ? `붙여넣은그림_${today() || '자문'}.${label.split('.').pop().toLowerCase()}` : label;
        let bytes;
        try {
          bytes = new Uint8Array(await f.arrayBuffer());
        } catch (err) {
          if (!active()) return;
          notes.push(`${label} 을(를) 읽지 못했습니다 — ${err?.message || err}`);
          continue;
        }
        if (!active()) return;
        const type = f.type || typeOf(raw) || (isZip(f) ? 'application/zip' : 'application/octet-stream');
        const dataUrl = dataUrlOf(bytes, type);
        // 한 번에 놓은 파일도 함께 비교한다. 이름·크기만 같은 다른 문서는 유지한다.
        const same = (x) => x.consult === t && x.size === f.size && ((x.from || x.name) === label || (isZip(f) && isZip(x)))
          && x.dataUrl?.slice(x.dataUrl.indexOf(',') + 1) === dataUrl.slice(dataUrl.indexOf(',') + 1);
        // 따로 넣어 둔 같은 파일 — 그 건의 ZIP 으로 옮기니 이름을 매길 때 그 건의 파일로 세지 않는다.
        const apart = target && !isZip(f) ? (w.files || []).find((x) => same(x) && !isZip(x))?.name || '' : '';
        const ignore = [...joins.map((x) => x.apart), apart].filter(Boolean);
        // 건에 더하는 본문은 그 자문의 다음 문서로 — "[자문4-2] 본문 - 제목.pdf"(그 건이 한 자문의 본문일 때만).
        const base = target && !isZip(f) ? partName(m, target, raw, parts, ignore) : raw;
        const zip = target && !isZip(f) && !opinionFileKind(base) ? zipHost(m, target) : null;
        if (zip) {
          // ZIP 안에 같은 이름·크기가 이미 있으면 넣지 않는다. 따로 넣어 둔 같은 파일은 ZIP 으로 옮긴다(따로 둔 것은 뺀다).
          const tail = (n) => n.replace(/^\[자문\s*\d+\s*(?:-\s*\d+\s*)?\]\s*본문\s*\d*\s*-\s*/, '');
          if (joins.some((x) => x.label === label && x.size === f.size)
            || m.files.some((x) => x.src === zip.src && x.size === f.size && (x.name === label || tail(x.name) === tail(base)))) {
            notes.push(`${label} 은(는) 이미 넣었습니다`);
            continue;
          }
          joins.push({ name: base, label, size: f.size, bytes, apart });
          if (base !== raw) parts++;
          continue;
        }
        const taken = new Set([...(w.files || []), ...picked].map((x) => x.name));
        let name = base;
        for (let i = 2; taken.has(name); i++) name = base.replace(/(\.[^.]+)?$/, (ext) => `_${i}${ext}`);
        if (picked.some(same) || w.files?.some(same)) { notes.push(`${label} 은(는) 이미 넣었습니다`); continue; }
        if (base !== raw) parts++;
        picked.push({ name, type, size: f.size, dataUrl, original: true, attachOnly: true, consult: t, ...(name !== label ? { from: label } : {}), ...(t === 'experts' ? { hold: true } : {}) });
        let entries = null;
        if (isZip(f)) {
          try {
            entries = zipList(bytes).filter((e) => !junkEntry(e.name));
            if (!entries.length) notes.push(`${label} 안에 파일이 없습니다`);
          } catch (err) {
            notes.push(`${label} 을(를) 열지 못했습니다 — ${err?.message || err} (파일 그대로 둡니다)`);
          }
        }
        if (entries?.length) rows.push(...entries.map((e) => ({ src: name, path: e.name, size: e.size })));
        else rows.push({ src: name, path: '', size: f.size, note: entries ? '빈 ZIP' : isZip(f) ? '열지 못한 ZIP' : '' });
        feeds.push({ name, type, bytes, entries });
      }
      // 문서를 더하면 그 건에 이미 든 본문도 "[자문4-1] 본문 - 제목" 꼴로 — ZIP 안의 것은 다시 묶을 때, 따로 둔 파일은 보관함의 이름을 바꾼다.
      const renames = parts ? partRenames(m, target, joins.map((x) => x.apart).filter(Boolean)) : [];
      if (joins.length) {
        try {
          const done = await joinZip(w, m, target, joins, active, renames);
          if (!done) return;
          ({ host } = done);
          joined = done.placed;
          for (const r of done.renamed) {
            r.file.path = r.path;
            r.file.name = baseName(r.path);
            renamed++;
          }
          rows.push(...joined.map((x) => ({ src: host.src, path: x.path, size: x.size })));
          // 따로 넣어 두었던 같은 파일은 ZIP 으로 옮겼으니 뺀다.
          for (const x of joined) {
            if (!x.apart) continue;
            w.files = w.files.filter((y) => !(y.name === x.apart && y.consult === 'works'));
            removeSource(m, 'works', x.apart);
          }
        } catch (err) {
          if (!active()) return;
          notes.push(`${joins.map((x) => x.label).join(', ')} 을(를) ZIP 에 넣지 못했습니다 — ${err?.message || err}`);
        }
      }
      if (picked.length) w.files = [...(w.files || []), ...picked];
      if (rows.length) renamed += renameApart(w, m, renames.filter((r) => !r.file.path));
      if (rows.length) addFiles(m, t, rows, target);
    } finally {
      busy[t] = false;
      if (busy === st.busy && !active()) { st.msg[t] = null; paint(); }
    }
    if (!rows.length) {
      say(t, notes.join(' · ') || '넣을 파일이 없습니다', 'bad');
      paint();
      return;
    }
    commit({ files: true });
    if (t === 'works') {
      const made = m.files.filter((f) => f.tab === 'works' && rows.some((r) => r.src === f.src && (r.path || '') === f.path));
      const inWork = made.filter((f) => f.work).length;
      const forms = made.filter((f) => opinionFileKind(f.name)).length;
      const others = made.length - inWork - forms;
      if (forms) notes.unshift(`의견서 양식 ${forms}개를 자동으로 구분했습니다. ‘파일 교체’로 바꿀 수 있습니다.`);
      // 고른 건에 넣었다(읽는 동안 그 건을 지웠으면 addFiles 가 여느 때처럼 건을 지었다).
      const at = target ? m.works.findIndex((x) => x.id === target) : -1;
      if (at >= 0) {
        const put = made.filter((f) => f.work === target).length;
        const inZip = joined.length ? ` — ${host.src} 안에 ${joined.map((x) => baseName(x.path)).join(', ')}` : '';
        const moved = joined.filter((x) => x.apart).length;
        const lead = renamed ? m.files.find((f) => f.work === target && /^\[자문\d+-1\]/.test(f.name)) : null;
        const fixed = renamed ? `이미 든 본문 ${renamed}개의 이름을 ${lead ? lead.name.match(/^\[[^\]]+\]/)[0] + ' 꼴로' : '번호 꼴로'} 맞췄습니다` : '';
        say(t, [put ? `건 ${at + 1}에 파일 ${put}개를 더했습니다${inZip}${moved ? `(따로 넣어 둔 ${moved}개를 옮겼습니다)` : ''}` : '', put ? fixed : '', ...notes].filter(Boolean).join(' · '));
        return;
      }
      say(t, [`파일 ${made.length}개를 넣었습니다 — 자문 건 ${inWork}건을 지었습니다${others ? `(양식·의뢰서로 보이는 ${others}개는 자문 대상 아님 — 줄의 메뉴로 바꿉니다)` : ''}`, ...notes].join(' · '));
      return;
    }
    await extract(w, m, { feeds, notes });
  }

  /** 건의 파일이 든 ZIP 의 자리 — 첫 본문(없으면 첫 파일)이 든 ZIP 안에서 그 건의 마지막 줄. 건의 파일이 ZIP 안에 없으면 null. */
  function zipHost(m, id) {
    const mine = m.files.filter((f) => f.tab === 'works' && f.work === id);
    const lead = [firstPart(m, id), ...mine].find((f) => f?.path);
    return lead ? mine.findLast((f) => f.src === lead.src && f.path) : null;
  }

  /**
   * 따로 둔(ZIP 밖) 본문의 이름을 바꾼다 — 보관함(w.files)의 이름과 그 파일의 줄(src·name)을 함께. 겹치면 " (2)". 바꾼 수를 돌려준다.
   * @param {{file: object, name: string}[]} renames partRenames 가운데 ZIP 밖의 것
   */
  function renameApart(w, m, renames) {
    let n = 0;
    const taken = new Set((w.files || []).map((x) => x.name.toLowerCase()));
    for (const { file, name } of renames) {
      const at = (w.files || []).findIndex((x) => x.name === file.src && x.consult === 'works');
      if (at < 0) continue;
      const old = w.files[at];
      const next = uniqueName(name, taken);
      w.files = w.files.map((x, i) => (i === at ? { ...x, name: next, from: x.from || x.name } : x));
      for (const f of m.files) {
        if (f.tab !== 'works' || f.src !== old.name) continue;
        f.src = next;
        if (!f.path) f.name = next;
      }
      n++;
    }
    return n;
  }

  /**
   * 건의 파일이 든 ZIP 에 낱개 파일을 넣어 다시 묶는다 — 그 건의 마지막 파일 바로 뒤, 같은 폴더에(경로가 겹치면 " (2)"). 묶는 동안 다른 일(의견서 첨부)이
   * 보관함을 바꿨으면 바뀐 것으로 다시 묶는다. renames(partRenames) 가운데 그 ZIP 안의 것은 같은 폴더에서 이름을 바꾼다(겹치는 이름이 있으면 그대로 둔다).
   * 넣은 자리({ host, placed: [{ path, size, apart }], renamed: [{ file, path }] })를 돌려준다 — 그만뒀으면 null. 줄(file)은 부르는 쪽이 고친다.
   */
  async function joinZip(w, m, id, adds, active, renames = []) {
    for (let tries = 0; tries < 3; tries++) {
      const host = zipHost(m, id);
      const before = w.files;
      const source = host && stored(w, 'works', host.src);
      if (!source?.dataUrl) throw new Error('그 건의 ZIP 이 남아 있지 않습니다 — 다시 넣어 주세요');
      const entries = await unzipEntries(bytesOf(source.dataUrl), { maxBytes: UNZIP_MAX });
      if (!active()) return null;
      if (w.files !== before) continue;
      const dir = host.path.slice(0, host.path.lastIndexOf('/') + 1);
      const taken = new Set([...entries.keys()].map((x) => x.toLowerCase()));
      const renamed = [];
      for (const { file, name } of renames) {
        if (file.src !== host.src || !file.path || !entries.has(file.path)) continue;
        const to = file.path.slice(0, file.path.lastIndexOf('/') + 1) + name;
        if (taken.has(to.toLowerCase())) continue;
        taken.add(to.toLowerCase());
        renamed.push({ file, path: to });
      }
      const renameOf = new Map(renamed.map((r) => [r.file.path, r.path]));
      const placed = adds.map((a) => ({ path: uniqueName(dir + a.name, taken), size: a.size, bytes: a.bytes, apart: a.apart }));
      const put = placed.map((a) => ({ name: a.path, data: a.bytes }));
      const out = [];
      for (const [path, data] of entries) {
        out.push({ name: renameOf.get(path) || path, data });
        if (path === host.path) out.push(...put);
      }
      if (!entries.has(host.path)) out.push(...put);
      const bytes = buildZip(out);
      w.files = w.files.map((x) => (x === source ? { ...x, size: bytes.length, dataUrl: dataUrlOf(bytes, x.type || 'application/zip') } : x));
      return { host, placed: placed.map(({ bytes: _, ...rest }) => rest), renamed };
    }
    throw new Error('자문 파일이 계속 바뀌고 있습니다 — 잠시 뒤 다시 넣어 주세요');
  }

  /** 넣은 파일(ZIP 이면 안의 파일들)을 읽기 재료로 — 그림·PDF 는 그대로, 문서 파일(워드·엑셀·파워포인트·한글 hwpx)은 글자를 뽑는다. */
  async function materials(feeds, notes) {
    const texts = [];
    const views = [];
    const one = async (name, type, bytes) => {
      const kind = type && type !== 'application/octet-stream' ? type : typeOf(name);
      if (viewable(kind)) {
        if (bytes.length > READ_LIMIT) notes.push(`${name} 은(는) 커서(${sizeText(bytes.length)}) 읽지 않았습니다 — 한 장 ${sizeText(READ_LIMIT)} 까지`);
        else views.push({ name, type: kind, size: bytes.length, dataUrl: dataUrlOf(bytes, kind) });
      } else if (officeKind(name, kind)) {
        try {
          const block = officeTextBlock(name, await officeText(bytes, name, { max: OFFICE_MAX }));
          if (block) texts.push(block);
          else notes.push(`${name} 에 글자가 없습니다`);
        } catch (err) {
          notes.push(String(err?.message || err));
        }
      } else {
        notes.push(`${name} 은(는) 글자를 읽지 못하는 형식입니다`);
      }
    };
    for (const f of feeds || []) {
      if (!f.entries) {
        if (isZip(f)) continue;   // 열지 못한 ZIP — 이미 알렸다
        await one(f.name, f.type, f.bytes);
        continue;
      }
      try {
        const got = await unzipEntries(f.bytes, { want: (n) => f.entries.some((e) => e.name === n), maxBytes: UNZIP_MAX });
        for (const [path, bytes] of got) await one(baseName(path), '', bytes);
      } catch (err) {
        notes.push(`${f.name} 을(를) 풀지 못했습니다 — ${err?.message || err}`);
      }
    }
    return { texts, views };
  }

  /**
   * 자문위원 정보를 뽑아 모형에 얹는다 — 붙여 넣은 글(text)과 넣은 파일(feeds). Claude 로 읽고(그림·PDF 는 다섯 장씩, 글은 1만 6천 자씩 나눠),
   * 한 번도 읽지 못했으면 글만 규칙으로 읽는다. 읽는 동안 작업이 바뀌면(비우기·다른 초안) 그만둔다.
   */
  async function extract(w, m, { text = '', feeds = [], notes = [] } = {}) {
    if (st.busy.experts) return;
    const busy = st.busy;
    const active = () => busy === st.busy && work() === w && w.consult === m;
    busy.experts = true;
    say('experts', '자문위원 정보를 뽑는 중입니다…', 'busy');
    paint();
    const sum = { added: 0, filled: 0, works: 0 };
    const fails = [];
    let ruled = false;
    try {
      const { texts, views } = await materials(feeds, notes);
      if (!active()) return;
      if (String(text).trim()) texts.unshift(String(text).trim());
      const chunks = chunkText(texts.join('\n\n'));
      const jobs = [];
      for (let i = 0; i < views.length; i += READ_FILES) jobs.push({ files: views.slice(i, i + READ_FILES), text: '' });
      if (chunks.length) {
        if (jobs.length) jobs[0].text = chunks.shift();
        for (const c of chunks) jobs.push({ files: [], text: c });
      }
      if (!jobs.length) {
        say('experts', notes.join(' · ') || '읽을 내용이 없습니다', 'bad');
        return;
      }
      const take = (rows) => {
        const got = absorb(m, rows);
        sum.added += got.added;
        sum.filled += got.filled;
        sum.works += got.works;
      };
      let done = 0;
      for (const job of jobs) {
        if (jobs.length > 1) say('experts', `자문위원 정보를 뽑는 중입니다… (${done + 1}/${jobs.length})`, 'busy');
        try {
          if (!read) throw new Error('Claude 연결(로컬 CLI 또는 API 키)이 없습니다');
          const rows = await read(job);
          if (!active()) return;
          take(rows);
          commit();
        } catch (err) {
          if (!active()) return;
          fails.push(String(err?.message || err));
        }
        done++;
      }
      // Claude 로 한 번도 읽지 못했다 — 글이 있으면 규칙으로(줄마다 한 사람).
      if (fails.length === jobs.length) {
        const all = [String(text).trim(), ...texts.filter((s) => s !== String(text).trim())].join('\n');
        const people = peopleFromText(all);
        if (people.length) {
          ruled = true;
          take(people);
          commit();
        }
      }
      const found = sum.added || sum.filled;
      const head = found
        ? [sum.added ? `자문위원 ${sum.added}명을 더했습니다` : '', sum.filled ? `${sum.filled}명은 빈 칸을 채웠습니다` : '', sum.works ? `자문 건 ${sum.works}건을 지었습니다` : ''].filter(Boolean).join(' · ')
        : fails.length === jobs.length ? '자문위원 정보를 뽑지 못했습니다 — 위원 추가로 적어 주세요' : '새로 더할 자문위원이 없습니다 — 이미 있는 사람입니다';
      const why = ruled ? `Claude 로 읽지 못해 줄마다 나눠 넣었습니다 — 확인해 주세요(${fails[0]})` : fails.length ? `읽지 못한 것 ${fails.length}번 — ${fails[0]}` : '';
      say('experts', [head, why, ...notes].filter(Boolean).join(' · '), found && !fails.length ? '' : found ? 'warn' : 'bad');
    } finally {
      busy.experts = false;
      if (busy === st.busy) {
        if (!active()) st.msg.experts = null;
        paint();
      }
    }
  }

  /** 붙여 넣은 글에서 자문위원을 뽑는다(자문위원 탭). */
  function pasteText(text) {
    const w = work();
    if (!w || st.busy.experts) return;
    extract(w, modelOf(w, true), { text });
  }

  /** '공문 첨부' — 끄면 그 파일을 공문에 올리지 않는다(hold). 보관함이 다시 쓰게 files 를 새 배열로 바꾼다. */
  function setAttach(t, src, on) {
    const w = work();
    if (!w || !stored(w, t, src)) return;
    w.files = w.files.map((x) => {
      if (x.name !== src || x.consult !== t) return x;
      const { hold, ...rest } = x;
      return on ? rest : { ...rest, hold: true };
    });
    modelOf(w, true);
    commit({ files: true });
  }

  /** '메일 첨부' — 켜면 자문 요청 메일에 그 파일을 붙인다(메일 탭의 첨부 목록 — gmmailbox.js). 공문의 첨부 목록은 그대로다. */
  function setMail(t, src, on) {
    const w = work();
    if (!w || !stored(w, t, src)) return;
    w.files = w.files.map((x) => (x.name === src && x.consult === t ? { ...x, mail: !!on } : x));
    modelOf(w, true);
    commit();
  }

  function dropSource(t, src) {
    const w = work();
    const m = w && modelOf(w, true);
    if (!m) return;
    w.files = (w.files || []).filter((x) => !(x.name === src && x.consult === t));
    removeSource(m, t, src);
    say(t, `${src} 을(를) 뺐습니다`);
    commit({ files: true });
  }

  // 파일 선택 취소와 다른 카드에서 늦게 끝난 ZIP 작업은 원본·알림을 바꾸지 않는다.
  async function replaceForm(key, file) {
    const w = work();
    const m = modelOf(w);
    const row = m?.files.find(f => f.key === key && f.tab === 'works');
    const kind = row && opinionFileKind(row.name);
    if (!kind || !file || st.busy.works) return;
    if (opinions.isBusy()) return say('works', '의견서 준비가 끝나면 파일을 교체해 주세요.', 'warn');
    if (!(kind === 'word' ? /\.docx$/i : /\.html?$/i).test(file.name)) {
      return say('works', `${kind === 'word' ? 'DOCX' : 'HTML'} 파일을 선택해 주세요.`, 'bad');
    }
    if (!file.size) return say('works', '빈 파일은 사용할 수 없습니다.', 'bad');
    if (file.size > SRC_LIMIT) return say('works', `교체할 파일은 ${sizeText(SRC_LIMIT)} 이하여야 합니다.`, 'bad');
    const busy = st.busy;
    const files = w.files;
    const snapshot = JSON.stringify([m.seq, m.files]);
    const active = () => st.busy === busy && work() === w && w.consult === m;
    busy.works = true;
    say('works', '의견서 파일을 교체하고 있습니다…', 'busy');
    paint();
    let next;
    try {
      next = await replaceOpinionFile(w, row, file);
    } catch (err) {
      if (active()) say('works', `파일을 교체하지 못했습니다. ${err?.message || err}`, 'bad');
    } finally {
      busy.works = false;
      if (busy === st.busy && !active()) { st.msg.works = null; paint(); }
    }
    if (!active()) return;
    if (!next) return paint();
    if (w.files !== files || snapshot !== JSON.stringify([m.seq, m.files])) {
      say('works', '자문 자료가 변경되어 교체를 중단했습니다. 파일을 다시 선택해 주세요.', 'warn');
      return paint();
    }
    w.files = next.files;
    m.files = next.rows;
    m.seq = next.seq;
    say('works', `선택한 파일로 교체했습니다. ${file.name}`);
    commit({ files: true });
  }

  /** 줄의 파일을 연다 — ZIP 안의 파일이면 그것만 꺼낸다. 그림·PDF 는 새 탭, 그 밖은 내려받기(openBlob). */
  async function openFile(key) {
    const w = work();
    const m = w && modelOf(w);
    const f = m?.files.find((x) => x.key === key);
    if (!f) return;
    const x = stored(w, f.tab, f.src);
    if (!x?.dataUrl) return void say(f.tab, `${f.name} 의 파일이 남아 있지 않습니다 — 다시 넣어 주세요`, 'bad');
    try {
      let bytes = bytesOf(x.dataUrl);
      if (f.path) {
        const got = await unzipEntries(bytes, { want: (n) => n === f.path, maxBytes: UNZIP_MAX });
        if (work() !== w) return;
        bytes = got.get(f.path);
        if (!bytes) throw new Error('묶음 안에서 찾지 못했습니다');
      }
      await openBlob(new Blob([bytes], { type: (f.path ? typeOf(f.name) : x.type) || 'application/octet-stream' }), f.tab === 'works' ? opinionDisplayName(f.name) : f.name);
    } catch (err) {
      if (work() === w) say(f.tab, `${f.name} 을(를) 열지 못했습니다 — ${err?.message || err}`, 'bad');
    }
  }

  /* ---------------------------------------------------------- Part 로 나누기 */
  // 2026-12-22 사용자 지정: "자문 제공받은 파일은 2가지 이상으로 자문 내역을 분리해서 part1, part2 로 분리할 수 있도록 해줘 cladue cli 이용해서 opus 이용해서 표지까지 만들어 주도록 해줘"
  // 건 줄 아래 칸 — 고르기(파일·나눌 수) → Claude 로 나누기(PDF 로 바꾸기·쪽마다 글·Claude) → 나눈 것(Part 마다 쪽 범위·자문 내역·표지 글, 표지 보기) → 이대로 나누기
  // (Part 마다 표지를 붙인 PDF 를 보관함에, Part 마다 자문 건 — src/consult.js splitWork). 재료(PDF·쪽 글)는 칸이 열린 동안만 둔다(같은 파일을 다시 나눌 때 다시 바꾸지 않게).

  const splitHosts = new WeakMap();
  let splitTimer = 0;
  const elapsed = (ms) => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}분 ${Math.floor((ms % 60_000) / 1000)}초` : `${Math.floor(ms / 1000)}초`);

  /** 단계에 따라 초마다 흐른 시간을 고친다 — 끝나면 멈춘다(검사에서 타이머가 남지 않게). */
  function tick() {
    if (splitting() && !splitTimer) {
      splitTimer = setInterval(() => {
        const n = el.works.querySelector('[data-split-time]');
        if (n && st.split) n.textContent = elapsed(Date.now() - st.split.started);
        if (!splitting()) tick();
      }, 1000);
    } else if (!splitting() && splitTimer) {
      clearInterval(splitTimer);
      splitTimer = 0;
    }
  }

  function splitHtml(m, sp) {
    const files = m.files.filter((f) => f.tab === 'works' && f.work === sp.id && splittable(f.name));
    const file = files.find((f) => f.key === sp.key) || files[0];
    const running = sp.phase === 'busy' || sp.phase === 'build';
    const off = running ? ' disabled' : '';
    const pick = files.length > 1
      ? `<label class="gmc-split-field">나눌 파일<select data-split="file"${off}>${files.map((f) => `<option value="${esc(f.key)}"${f === file ? ' selected' : ''}>${esc(f.name)}</option>`).join('')}</select></label>`
      : `<span class="gmc-split-file" title="${esc(file?.name)}">${esc(file?.name)}</span>`;
    const count = `<label class="gmc-split-field">나눌 수<select data-split="count"${off}>${SPLIT_COUNTS.map((n) => `<option value="${n}"${sp.want === n ? ' selected' : ''}>${n}개</option>`).join('')}`
      + `<option value="0"${sp.want === 0 ? ' selected' : ''}>Claude가 정함</option></select></label>`;
    const head = `<div class="gmc-split-head"><strong>Part 로 나누기</strong>${pick}`
      + `<button type="button" class="icon gmc-del" data-act="split-close" title="닫기" aria-label="Part 로 나누기 닫기"${off}>×</button></div>`;
    const msg = sp.msg ? `<p class="gmc-split-msg ${esc(sp.msg.cls || '')}" role="status">${esc(sp.msg.text)}</p>` : '';
    if (running) {
      return `<div class="gmc-split" aria-busy="true">${head}<div class="gmo-progress"><span class="gmo-spin" aria-hidden="true"></span>`
        + `<span class="gmo-step">${esc(sp.step)}</span><span class="gmo-time" data-split-time>${esc(elapsed(Date.now() - sp.started))}</span></div>${msg}</div>`;
    }
    const plan = sp.phase === 'plan' && sp.plan;
    const run = `<button type="button" class="${plan ? 'ghost' : 'primary'} small" data-act="split-run">${plan ? '다시 나누기' : 'Claude로 나누기'}</button>`;
    if (!plan) {
      return `<div class="gmc-split">${head}<div class="gmc-split-line">${count}${run}</div>`
        + '<p class="gmc-split-how">Claude(로컬 CLI · Opus)가 장이 시작하는 쪽에서 나누고 Part 마다 표지 글을 씁니다. 나눈 것을 보고 누르면 Part 마다 표지를 붙인 PDF 와 자문 건이 생깁니다. PDF 가 아니면 로컬 다리의 LibreOffice 로 PDF 로 바꿉니다.</p>'
        + `${msg}</div>`;
    }
    const cover = [plan.issuer, plan.issued].filter(Boolean).join(' · ');
    const parts = plan.parts.map((p, i) => `<li><div class="gmc-split-part"><b>Part ${p.no}</b><span class="gmc-split-scope">${esc(p.scope)}</span>`
      + `<small>${p.from}~${p.to}쪽 · ${p.to - p.from + 1}쪽</small><button type="button" class="ghost small" data-act="split-cover" data-part="${i}">표지 보기</button></div>`
      + (p.topic ? `<p class="gmc-split-topic">${esc(p.topic)}</p>` : '')
      + (p.contents.length ? `<p class="gmc-split-contents">${esc(p.contents.join(' · '))}</p>` : '') + '</li>').join('');
    return `<div class="gmc-split">${head}`
      + `<p class="gmc-split-cover">표지 — 「${esc(plan.title)}」${cover ? ` · ${esc(cover)}` : ''}${plan.cover ? ` · 원문 표지 ${plan.cover}쪽은 Part 마다의 새 표지가 대신합니다` : ''}</p>`
      + `<ol class="gmc-split-plan">${parts}</ol>${msg}`
      + `<div class="gmc-split-line">${count}${run}<button type="button" class="primary small" data-act="split-apply">이대로 나누기</button></div></div>`;
  }

  /** 열린 칸을 그 건 줄 아래에 그린다 — 줄을 다시 그렸으면 새 자리에. 그 건이 없어졌으면(지웠다) 칸을 닫는다. */
  function paintSplit() {
    const w = work();
    const m = w && modelOf(w);
    if (st.split && !splitting() && !m?.works.some((x) => x.id === st.split.id)) st.split = null;
    const sp = st.split;
    for (const b of el.works.querySelectorAll('[data-act="split-open"]')) b.setAttribute('aria-expanded', String(!!sp && sp.id === b.closest('[data-work]')?.dataset.work));
    for (const host of el.works.querySelectorAll('[data-split-host]')) {
      const html = sp && m && host.closest('[data-work]')?.dataset.work === sp.id ? splitHtml(m, sp) : '';
      if (splitHosts.get(host) === html) continue;
      splitHosts.set(host, html);
      host.innerHTML = html;
    }
    tick();
  }

  function openSplit(id) {
    const m = modelOf(work());
    if (!m) return;
    if (splitting()) return void say('works', 'Part 로 나누는 중입니다 — 끝나면 다시 눌러 주세요.', 'warn');
    if (st.split?.id === id) {
      st.split = null;
      return void paintSplit();
    }
    const files = m.files.filter((f) => f.tab === 'works' && f.work === id && splittable(f.name));
    if (!files.length) return void say('works', 'PDF·워드·한글·파워포인트 파일이 든 건만 Part 로 나눌 수 있습니다', 'bad');
    // 건에 파일이 여럿이면 가장 큰 것(본문)을 먼저 고른다.
    const big = files.reduce((a, b) => (b.size > a.size ? b : a));
    st.split = { id, key: big.key, want: 2, phase: 'pick', step: '', started: 0, plan: null, msg: null, source: '', pdf: null, pages: null, total: 0 };
    paintSplit();
    el.works.querySelector('[data-act="split-run"]')?.focus();
  }

  /** Claude 로 나누기 — 파일 꺼내기 → (PDF 가 아니면 다리로 PDF 로) → 쪽마다 글 → Claude(consultSplit) → 나눈 것. 그 사이 칸을 닫거나 카드를 바꾸면 버린다. */
  async function runSplit() {
    const w = work();
    const m = w && modelOf(w);
    const sp = st.split;
    if (!m || !sp || splitting()) return;
    const f = m.files.find((x) => x.key === sp.key && x.tab === 'works' && x.work === sp.id);
    if (!f) {
      sp.msg = { text: '나눌 파일이 이 건에 없습니다 — 칸을 닫고 다시 열어 주세요', cls: 'bad' };
      return void paintSplit();
    }
    if (!askSplit) {
      sp.msg = { text: 'Claude 연결(로컬 CLI 또는 API 키)이 없습니다 — 설정 › LLM 을 확인하세요', cls: 'bad' };
      return void paintSplit();
    }
    const busy = st.busy;
    const alive = () => st.split === sp && st.busy === busy && work() === w && w.consult === m;
    Object.assign(sp, { phase: 'busy', started: Date.now(), plan: null, msg: null, step: `${f.name} 을(를) 꺼내는 중` });
    paintSplit();
    try {
      if (sp.source !== f.key || !sp.pdf) {
        const bytes = await opinionBytes(f, w.files || []);
        if (!alive()) return;
        const src = await splitSource({ name: f.name, bytes }, { toPdf, pdfText, progress: (s) => { if (alive()) { sp.step = s; paintSplit(); } } });
        if (!alive()) return;
        Object.assign(sp, { source: f.key, pdf: src.pdf, pages: src.pages, total: src.total });
      }
      sp.step = `Claude 가 ${sp.total}쪽을 읽고 나눌 자리와 표지 글을 쓰는 중`;
      paintSplit();
      const got = await askSplit(splitInput({ name: f.name, pages: sp.pages, total: sp.total, want: sp.want }));
      if (!alive()) return;
      if (!got?.data) throw new Error(got?.fails?.length ? got.fails.join(' · ') : 'Claude 연결(로컬 CLI 또는 API 키)이 없습니다');
      sp.plan = planSplit(got.data, { total: sp.total, want: sp.want });
      sp.phase = 'plan';
      const said = [...sp.plan.notes, ...(got.notes || [])].filter(Boolean);
      sp.msg = said.length ? { text: said.join(' · '), cls: 'warn' } : null;
    } catch (err) {
      if (!alive()) return;
      sp.phase = 'pick';
      sp.msg = { text: `나누지 못했습니다 — ${err?.message || err}`, cls: 'bad' };
    } finally {
      if (st.split === sp && sp.phase === 'busy') sp.phase = 'pick';
      paintSplit();
    }
  }

  /**
   * 이대로 나누기 — Part 마다 표지를 붙인 PDF 를 짓고 보관함에 넣은 뒤(원본 이름 + " (Part n).pdf"), Part 마다 자문 건(splitWork). 원본은 자문 대상에서 빠지고,
   * 따로 넣은 파일이면 메일·공문 첨부도 끈다(ZIP 안의 것은 그 ZIP 이 그대로 붙는다).
   */
  async function applySplit() {
    const w = work();
    const m = w && modelOf(w);
    const sp = st.split;
    if (!m || sp?.phase !== 'plan' || !sp.plan || st.busy.works) return;
    const f = m.files.find((x) => x.key === sp.key && x.tab === 'works' && x.work === sp.id);
    if (!f) {
      sp.msg = { text: '나눌 파일이 이 건에서 빠졌습니다 — 칸을 닫고 다시 열어 주세요', cls: 'bad' };
      return void paintSplit();
    }
    const n = sp.plan.parts.length;
    const inherit = m.files.filter((x) => x.tab === 'works' && x.work === sp.id).length === 1;
    if (m.works.length + n - (inherit ? 1 : 0) > MAX_WORKS || m.files.length + n > MAX_FILES) {
      sp.msg = { text: `자문 건은 ${MAX_WORKS}건, 파일은 ${MAX_FILES}줄까지입니다 — 건을 줄이고 다시 눌러 주세요`, cls: 'bad' };
      return void paintSplit();
    }
    const busy = st.busy;
    const alive = () => st.split === sp && st.busy === busy && work() === w && w.consult === m;
    busy.works = true;
    Object.assign(sp, { phase: 'build', started: Date.now(), step: `Part ${n}개에 표지를 붙여 PDF 를 만드는 중`, msg: null });
    paint();
    let parts = null;
    try {
      parts = await buildParts(sp.pdf, sp.plan, { name: f.name, drawCover: drawCover || ((o) => canvasCover(o, doc)) });
    } catch (err) {
      if (alive()) sp.msg = { text: `Part 파일을 만들지 못했습니다 — ${err?.message || err}`, cls: 'bad' };
    } finally {
      busy.works = false;
      if (st.split === sp) sp.phase = 'plan';
    }
    if (!alive()) return void (busy === st.busy && paint());
    if (!parts) return void paint();
    if (!m.files.includes(f) || f.work !== sp.id) {
      sp.msg = { text: '나누는 동안 파일이 이 건에서 빠졌습니다 — 칸을 닫고 다시 열어 주세요', cls: 'bad' };
      return void paint();
    }
    const taken = new Set((w.files || []).map((x) => x.name.toLowerCase()));
    const kept = parts.map((p) => ({ name: uniqueName(p.name, taken), type: 'application/pdf', size: p.bytes.length, dataUrl: dataUrlOf(p.bytes, 'application/pdf'),
      original: true, attachOnly: true, consult: 'works', from: f.name }));
    const rows = kept.map((x, i) => ({ src: x.name, size: x.size, note: `${f.name}의 ${parts[i].from}~${parts[i].to}쪽 + 표지`, topic: sp.plan.parts[i]?.topic || '' }));
    const leader = m.experts.filter((e) => e.works.includes(sp.id)).length;
    const ids = splitWork(m, sp.id, f.key, rows);
    if (!ids) {
      sp.msg = { text: '자문 건·파일의 한도를 넘어 나누지 못했습니다', cls: 'bad' };
      return void paint();
    }
    w.files = [...(w.files || []), ...kept];
    if (!f.path) w.files = w.files.map((x) => (x.name === f.src && x.consult === 'works' ? { ...x, mail: false, hold: true } : x));
    st.split = null;
    const nums = ids.map((id) => m.works.findIndex((x) => x.id === id) + 1);
    const first = m.works.find((x) => x.id === ids[0]);
    say('works', [
      `${f.name} 을(를) Part ${ids.length}개로 나눴습니다 — 건 ${nums.join('·')}`,
      `원본은 자문 대상에서 뺐습니다${f.path ? '' : '(메일·공문 첨부도 껐습니다)'}`,
      leader ? `그 건을 맡던 자문위원 ${leader}명이 Part 마다 맡습니다 — 자문위원 탭에서 고칩니다` : '',
      inherit && first?.opinion?.form ? `건 ${nums[0]}의 의견서 문항은 나누기 전 파일로 만든 것입니다 — 건 줄의 의견서 아이콘으로 다시 만드세요` : '',
    ].filter(Boolean).join(' · '));
    commit({ files: true });
  }

  /** 나눈 것의 Part 표지를 그림으로 열어 본다(A4 세로). */
  async function previewCover(i) {
    const sp = st.split;
    const part = sp?.plan?.parts[i];
    if (!part) return;
    const f = modelOf(work())?.files.find((x) => x.key === sp.key);
    try {
      const png = await (drawCover || ((o) => canvasCover(o, doc)))({ plan: sp.plan, part, width: 595.28, height: 841.89, name: f?.name || '' });
      await openBlob(new Blob([png], { type: 'image/png' }), `Part ${part.no} 표지.png`);
    } catch (err) {
      if (st.split === sp) {
        sp.msg = { text: `표지를 그리지 못했습니다 — ${err?.message || err}`, cls: 'bad' };
        paintSplit();
      }
    }
  }

  /* ---------------------------------------------------------- 누름·고침 */

  const tabOf = (node) => (el.experts.contains(node) ? 'experts' : 'works');

  function onInput(e) {
    // 자문 시간 — 등급의 시간당 금액에 곱한다(자문위원 탭 머리의 칸).
    if (e.target?.dataset && 'hours' in e.target.dataset) {
      const w0 = work();
      const m0 = w0 ? modelOf(w0, true) : null;
      if (m0) {
        setHours(m0, e.target.value);
        commit();
      }
      return;
    }
    const input = e.target?.closest?.('[data-f]');
    const li = input?.closest('[data-expert], [data-work]');
    const w = work();
    const m = w && li ? modelOf(w, true) : null;
    if (!m) return;
    if (input.tagName === 'SELECT' && input.closest('[data-work-terms]') && e.type === 'change') {
      const row = m.works.find(x => x.id === li.dataset.work);
      if ((row?.[input.dataset.f] ?? '') === input.value) return;
    }
    const patch = { [input.dataset.f]: input.value };
    if (input.dataset.f === 'fee') patch.feeMode = 'flat';
    if (li.dataset.expert ? setExpert(m, li.dataset.expert, patch) : setWork(m, li.dataset.work, patch)) commit();
  }

  function onChange(e) {
    const t = e.target;
    if (!t?.dataset) return;
    const w = work();
    if (t.dataset.pick) {
      const files = [...(t.files || [])];
      t.value = '';
      ingest(t.dataset.pick, files, t.dataset.into || '');
      return;
    }
    if (!w) return;
    if (t.closest('[data-work-terms]')) {
      if (t.tagName === 'SELECT') onInput(e);
      if (t.dataset.f === 'hours') {
        const row = w.consult?.works.find(x => x.id === t.closest('[data-work]').dataset.work);
        t.value = row?.hours ?? '';
      }
    }
    // Part 로 나누기 칸 — 나눌 파일을 바꾸면 나눈 것을 버린다. 나눌 수는 다음 '다시 나누기' 에 쓴다.
    if (t.dataset.split && st.split && !splitting()) {
      if (t.dataset.split === 'count') st.split.want = Number(t.value) || 0;
      if (t.dataset.split === 'file' && t.value !== st.split.key) Object.assign(st.split, { key: t.value, phase: 'pick', plan: null, msg: null });
      return void paintSplit();
    }
    if (t.dataset.act === 'replace-form') {
      const file = t.files?.[0];
      t.value = '';
      return void replaceForm(t.dataset.key, file);
    }
    if (t.dataset.act === 'file-work') {
      // 새 건을 지었거나 병합했다 — 줄을 다시 그려 메뉴가 그 건을 가리키게 한다(안 바뀌었어도 메뉴를 모형에 맞춘다).
      const ok = setFileWork(modelOf(w, true), t.dataset.key, t.value);
      st.shape = '';
      if (ok) commit();
      else paint();
      return;
    }
    if (t.dataset.act === 'attach') {
      setAttach(tabOf(t), t.closest('[data-src]')?.dataset.src || '', t.checked);
      return;
    }
    if (t.dataset.act === 'mail') {
      setMail(tabOf(t), t.closest('[data-src]')?.dataset.src || '', t.checked);
      return;
    }
    if (t.dataset.f === 'fee') {
      const n = moneyOf(t.value);
      t.value = n != null ? n.toLocaleString('ko-KR') : '';
      return;
    }
    // 대상 이름을 비우고 나갔다 — 다시 파일 이름을 따른다.
    if (t.dataset.f === 'report' && !t.value.trim()) {
      const m = modelOf(w);
      const x = m?.works.find((y) => y.id === t.closest('[data-work]')?.dataset.work);
      const auto = x ? autoReport(m, x.id) : '';
      if (auto) {
        x.report = auto;
        t.value = auto;
        commit();
      }
    }
  }

  function onClick(e) {
    const method = e.target?.closest?.('[data-all-method]')?.dataset.allMethod;
    if (method && work()) {
      const w = work(), m = modelOf(w, true);
      w.draft.method = method;
      for (const row of m.works) setWork(m, row.id, { method: '' });
      return commit({ method: true });
    }
    const btn = e.target?.closest?.('button[data-act]');
    const w = work();
    if (!btn || !w || btn.disabled) return;
    const act = btn.dataset.act;
    const t = tabOf(btn);
    if (act === 'open') return void openFile(btn.dataset.key);
    if (act === 'split-open') return void openSplit(btn.closest('[data-work]')?.dataset.work || '');
    if (act === 'split-close') {
      if (!splitting()) st.split = null;
      return void paintSplit();
    }
    if (act === 'split-run') return void runSplit();
    if (act === 'split-apply') return void applySplit();
    if (act === 'split-cover') return void previewCover(Number(btn.dataset.part));
    if (act === 'del-src') return void dropSource(t, btn.closest('[data-src]')?.dataset.src || '');
    if (act === 'add-file') {
      if (st.busy.works) return;
      return void btn.parentElement.querySelector('input[data-into]')?.click();
    }
    if (act === 'opinion') {
      if (st.busy.works) return;
      if (opinions.isBusy()) return say('works', '의견서를 준비하고 있습니다 — 끝나면 다시 눌러 주세요.', 'warn');
      say('works', '');
      return void opinions.make(btn.closest('[data-work]')?.dataset.work || '');
    }
    if (act === 'pick-form' || act === 'restore-form') {
      if (st.busy.works) return;
      if (opinions.isBusy()) return say('works', '의견서 준비가 끝나면 파일을 교체해 주세요.', 'warn');
      if (act === 'pick-form') return btn.parentElement.querySelector('input[data-act="replace-form"]').click();
      const row = modelOf(w)?.files.find(f => f.key === btn.dataset.key && f.tab === 'works');
      if (row?.custom && row.opinionFor) {
        say('works', '');
        void opinions.restore(row);
      }
      return;
    }
    const m = modelOf(w, true);
    const eid = btn.closest('[data-expert]')?.dataset.expert || '';
    const wid = btn.dataset.work || btn.closest('[data-work]')?.dataset.work || '';
    let focus = '';
    if (act === 'add-expert') {
      const row = addExpert(m);
      if (!row) return void say('experts', `자문위원은 ${MAX_EXPERTS}명까지입니다`, 'bad');
      focus = `[data-expert="${row.id}"] [data-f="name"]`;
    } else if (act === 'del-expert') {
      removeExpert(m, eid);
    } else if (act === 'pick') {
      toggleExpertWork(m, eid, wid);
    } else if (act === 'all') {
      toggleWorkForAll(m, wid);
    } else if (act === 'add-work') {
      const row = addWork(m);
      if (!row) return void say('works', `자문 건은 ${MAX_WORKS}건까지입니다`, 'bad');
      focus = `[data-work="${row.id}"] [data-f="report"]`;
    } else if (act === 'del-work') {
      removeWork(m, wid);
    } else if (act === 'merge') {
      if (!mergeAll(m)) return;
      say('works', '건에 든 파일을 모두 한 건으로 병합했습니다 — 풀려면 파일마다 한 건');
    } else if (act === 'split') {
      if (!splitAll(m)) return;
      say('works', '병합한 건을 파일마다 한 건으로 풀었습니다');
    } else {
      return;
    }
    commit();
    if (focus) panelOf(t).querySelector(focus)?.focus();
  }

  /** 메일 칸에 "홍길동 <hong@x.ac.kr>" 을 붙여 넣으면 주소만 넣는다. */
  function onFieldPaste(e) {
    const input = e.target?.closest?.('[data-f="email"]');
    if (!input) return;
    const text = e.clipboardData?.getData('text/plain') || '';
    const found = text.match(EMAIL_FIND) || [];
    if (found.length !== 1 || text.trim() === found[0]) return;
    e.preventDefault();
    e.stopPropagation();
    input.value = found[0];
    input.dispatchEvent(new (doc.defaultView?.Event || Event)('input', { bubbles: true }));
  }

  const hasFiles = (e) => !!e.dataTransfer?.types && [...e.dataTransfer.types].includes('Files');
  /** 자문 파일 탭의 건 줄 — 그 위에 놓은 파일은 그 건에 든다(그 밖은 넣는 상자와 같다). */
  const dropRow = (panel, node) => (panel === el.works && node?.closest?.('.gmc-works .gmc-item[data-work]')) || null;
  const unmark = (panel, keep = null) => { for (const li of panel.querySelectorAll('.gmc-item.over')) if (li !== keep) li.classList.remove('over'); };
  function onDrag(e) {
    if (!hasFiles(e) || !work()) return;
    const panel = e.currentTarget;
    const t = tabOf(panel);
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = st.busy[t] ? 'none' : 'copy';
    const zone = panel.querySelector('.gmc-intake');
    if (e.type === 'dragleave') {
      if (!panel.contains(e.relatedTarget)) {
        zone?.classList.remove('over');
        unmark(panel);
      }
      return;
    }
    const row = dropRow(panel, e.target);
    unmark(panel, row);
    row?.classList.toggle('over', !st.busy[t]);
    zone?.classList.toggle('over', !row && !st.busy[t]);
  }
  function onDrop(e) {
    if (!hasFiles(e) || !work()) return;
    const panel = e.currentTarget;
    e.preventDefault();
    e.stopPropagation();
    panel.querySelector('.gmc-intake')?.classList.remove('over');
    unmark(panel);
    ingest(tabOf(panel), [...e.dataTransfer.files], dropRow(panel, e.target)?.dataset.work || '');
  }

  /**
   * 붙여넣기(Ctrl+V) — 두 탭 가운데 하나가 보일 때 패널(gongmunpanel.js onPaste)이 먼저 여기에 묻는다. 파일(복사한 파일·캡처한 그림)은 그 탭에 넣고,
   * 글은 자문위원 탭에서만 받는다(명단·이력 → 자문위원). 글 칸 안의 붙여넣기와 자문 파일 탭의 글은 받지 않는다(여느 붙여넣기·참고 문서 읽기로 간다).
   * @returns {boolean} 받았는가(받았으면 패널은 문서로 읽지 않는다)
   */
  function onPaste(e) {
    const t = tab();
    if ((t !== 'experts' && t !== 'works') || !work() || typingIn(e.target)) return false;
    const files = [...(e.clipboardData?.files || [])];
    const text = (e.clipboardData?.getData('text/plain') || '').trim();
    if (files.length && !(text && files.every(clipShot))) {
      e.preventDefault();
      ingest(t, files);
      return true;
    }
    if (!text || t !== 'experts') return false;
    e.preventDefault();
    pasteText(text);
    return true;
  }

  /**
   * 참고 문서를 다시 읽었다(gongmunpanel.js intake) — 새로 읽은 자문 건 줄(cases)의 사람을 모형에 얹고 표를 다시 쓴다. 사람이 두 탭에서 고친 모형일 때만이다
   * (고치기 전에는 모형이 초안의 표를 그대로 비춘다 — modelOf).
   */
  function absorbRead(kind, w, cases) {
    if (!isOn(kind) || !w) return;
    const m = modelOf(w);
    if (!m?.edited) return;
    absorb(m, cases);
    w.draft.cases = consultCosts(m, w.draft, w.files, caseLimits(kind)).cases;
  }

  for (const panel of [el.experts, el.works, el.fees].filter(Boolean)) {
    panel.addEventListener('input', onInput);
    panel.addEventListener('change', onChange);
    panel.addEventListener('click', onClick);
    if (panel === el.fees) continue;
    panel.addEventListener('paste', onFieldPaste);
    for (const type of ['dragover', 'dragleave']) panel.addEventListener(type, onDrag);
    panel.addEventListener('drop', onDrop);
  }

  // 1차로 정규화한 객체를 그대로 위원별·건별 금액 조회에 쓴다.
  const calculate = w => consultCosts(modelOf(w), w.draft, w.files, limits());
  return { update: paint, calculate, onPaste, absorbRead, isBusy, attachmentIssue, state: st };
}
