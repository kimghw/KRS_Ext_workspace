// 공문 탭 자문 갈래의 **자문위원** 탭·**자문 파일** 탭이 드는 원본과, 거기서 짓는 자문 건 표(초안의 cases). 화면은 gmconsultbox.js 가 그린다.
// 2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아 그리고 각각 zip 이나 파일을 올려 놓으면 파일을 보여주고,,,
// 어떤 파일에 대한 자문인지.. 병합해서 한건으로 할건지 비용은 얼마로 할건지.. 넣고 자문위원도 복사해서 붙여 넣거나 파일을 추출하면 정보를 추출해서 넣고
// 어떤 자문을 할건지 선택할 수 있게 하면 됨."
//
// 원본은 둘이다 — 초안 밖(작업 한 벌의 consult 키 — gongmunpanel.js st.work[갈래].consult)에 둔다. 초안(draft)의 키는 레시피의 칸·reads 밖으로 나가면 관문이 막는다.
//   works   자문 건 — 올린 파일 하나, 또는 여러 파일을 병합한 한 건. 건마다 대상(보고서 이름 — 고치지 않으면 파일 이름을 따른다)·자문 내역·비용.
//           건별 방식(method)·시간(hours)·지급 기준(feeMode)은 선택 사항이다. 파일 없이 더한 건(manual)도 있다.
//   experts 자문위원 — 성명·소속·직위·메일과 맡을 자문 건(works 의 id 들), 등급(grade — src/consultfee.js 의 S·AAA·AA·A, 2026-12-14 "자문 위원별로 선택할 수 있게 해줘").
//           회신 기한(replyBy)은 위원별 요청 메일과 공문의 전체 자문 기간에 쓴다. 공문용 자문 건 표에는 옮기지 않는다.
//   hours   자문 시간 — 대면·온라인 자문에서 등급의 시간당 금액에 곱한다(비우면 1시간).
//   files   올린 파일의 줄 — 탭(works·experts)·넣은 파일(src — 작업 한 벌의 files 에 든 이름, ZIP 이면 그 ZIP)·ZIP 안 경로(path)·이름·크기, 자문 파일이면 든 건(work).
//           바이트는 여기 없다(작업 한 벌의 files — 읽은 문서와 같은 보관함).
// 자문 건 표(cases — 한 줄 = 자문위원 한 사람 × 자문 건 하나, src/gongmun.js caseOf 의 꼴)는 이 둘에서 **파생**된다(casesFrom). 그 표에서 자문위원·소속직위·전체 예산을
// 세는 것(consultAuto), 공문 본문의 표, 메일 받는 사람 기본값은 src/gongmun.js·gmmailbox.js 가 한다 — 여기는 표를 짓기만 한다.
//
// import 만으로는 아무것도 부르지 않는다. 모형을 고치는 함수는 받은 모형을 그 자리에서 고친다(화면이 고친 뒤 표를 다시 짓는다).

import { caseOf, consultReportTitle, moneyOf, taggedConsultCases } from './gongmun.js';
import { WRITTEN, WRITTEN_FEE, consultBaseMethod, gradeOf, hasWorkTerms, inputHours, feeForTerms, feeSummary, workOptions, workTerms } from './consultfee.js';
import { docTag, limitOpinionGuidance } from './opiniondraft.js';
import { isYmd } from './rnd.js';

const str = (v) => (v == null ? '' : String(v));
const trim = (v) => str(v).trim();
const norm = (v) => trim(v).replace(/\s+/g, ' ').toLowerCase();
const list = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object');

/** 한 초안에 두는 줄의 한도 — 화면이 넘기지 않게 막는다. 자문 건 표(cases)의 한도는 레시피 reads 의 max. */
export const MAX_EXPERTS = 60;
export const MAX_WORKS = 40;
export const MAX_FILES = 200;
export const OPINION_HTML_NAME = '자문의견서 및 비용지급서류 작성.html';
export const isWebFile = (name) => /\.html?$/i.test(name);
export const isOpinionWebFile = (name) => isWebFile(name) && /자문\s*의견서|\[통합본\]|reviewform/i.test(name);

// 양식 자체만 고정한다. 작성 지침, 의뢰서 등은 여전히 일반 파일이다.
export function opinionFileKind(name) {
  const label = stem(name).normalize('NFC').replace(/[\s_-]/g, '');
  if (/^\[자문\d+\]자문의견서/.test(label) && /\.docx$/i.test(name)) return 'word';
  if (/작성(?:지침|요령|방법|안내)|요청경위|의뢰서/.test(label)) return '';
  if (isOpinionWebFile(name)) return 'html';
  return /\.docx$/i.test(name) && /(?:자문|검토)의견서|reviewform/i.test(label) ? 'word' : '';
}
export const opinionDisplayName = (name) => /^\[통합본\]\s*자문\s*의견서\s*(?:\d+\s*건)?\.html?$/i.test(name) ? OPINION_HTML_NAME : name;

/** 경로의 마지막 조각(ZIP 안 경로·Windows 경로). */
export const baseName = (p) => str(p).replace(/\\/g, '/').split('/').filter(Boolean).pop() || '';
/** 확장자를 뗀 이름 — 자문 건의 대상(보고서) 이름의 처음 값. */
export const stem = (name) => baseName(name).replace(/\.[^.]+$/, '').trim() || baseName(name);

/** ZIP 안의 군더더기 — 맥의 자원 묶음·탐색기 미리보기·오피스의 잠금 파일·폴더 항목. 줄로 보이지 않는다. */
export const junkEntry = (path) => {
  const p = str(path).replace(/\\/g, '/');
  return !p || p.endsWith('/') || /(^|\/)__MACOSX\//.test(p) || /(^|\/)(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(p) || /(^|\/)~\$/.test(p);
};

/**
 * 자문 대상이 아닌 파일로 보이는가 — 작성 양식·의뢰서·동의서 같은 딸린 서류. 자문 파일 탭에 올렸을 때 이런 이름은 자문 건으로 짓지 않고 둔다
 * (사람이 줄의 메뉴로 건에 넣을 수 있다). 이름으로만 본다.
 */
const FORM_NAME = /양식|서식|템플릿|template|(^|[\s_\-()[\]])form([\s_\-()[\].]|$)|의뢰서|요청서|동의서|이력서|통장|신분증|안내문|체크리스트|작성[\s_-]*(?:요령|방법|지침)|(?:자문|검토)[\s_-]*의견서|자문[\s_-]*평가[\s_-]*설문지/i;
export const looksLikeForm = (name) => FORM_NAME.test(stem(name)) || /의견서|자문위원명단|자문(?:비|료)지급서류|참고자료|^readme$/i.test(stem(name).replace(/[\s_-]/g, ''));

/** 빈 모형 — edited 는 사람이 두 탭에서 고쳤는가(고치기 전에는 화면이 초안의 자문 건 표를 그대로 비춘다 — gmconsultbox.js modelOf). */
export const blankConsult = () => ({ seq: 0, edited: false, hours: null, experts: [], works: [], files: [] });

export const replyByOf = (value) => isYmd(value) ? value : '';
function savedReplyBy(value) {
  const replyBy = replyByOf(value);
  return replyBy ? { replyBy } : {};
}

// 카드 공통과 건별 지시는 각각 저장한다. 위원에게 전달되는 자문 건 표에는 싣지 않는다.
function savedGuidance(text) {
  const opinionGuidance = limitOpinionGuidance(text);
  return opinionGuidance.trim() ? { opinionGuidance } : {};
}

const workCost = (w) => ({ fee: moneyOf(w?.fee), ...workOptions(w) });

/** 저장소에서 읽은 것을 모형으로 — 모르는 꼴은 버리고, 없는 건을 가리키는 것은 뗀다. */
export function normalizeConsult(x) {
  const m = x && typeof x === 'object' ? x : {};
  const works = list(m.works).map((w) => ({
    id: trim(w.id), report: str(w.report), topic: str(w.topic), ...workCost(w), named: w.named === true, manual: w.manual === true,
    // 의견서 문항은 이 건의 부속 자료다. 자문위원별 cases나 공문·메일에는 넣지 않는다.
    ...(w.opinion?.form ? { opinion: w.opinion } : {}),
    ...savedGuidance(w.opinionGuidance),
  })).filter((w) => w.id);
  const ids = new Set(works.map((w) => w.id));
  const experts = list(m.experts).map((e) => ({
    id: trim(e.id), name: str(e.name), org: str(e.org), title: str(e.title), email: str(e.email), grade: gradeOf(e.grade)?.id || '',
    ...savedReplyBy(e.replyBy),
    works: [...new Set((Array.isArray(e.works) ? e.works : []).map(String).filter((id) => ids.has(id)))],
  })).filter((e) => e.id);
  const files = list(m.files).map((f) => ({
    key: trim(f.key), tab: f.tab === 'experts' ? 'experts' : 'works', src: str(f.src), path: str(f.path), name: str(f.name) || baseName(f.path || f.src),
    size: Number.isFinite(f.size) ? f.size : 0, work: ids.has(f.work) ? f.work : '', note: str(f.note),
    ...(f.opinionFor ? { opinionFor: str(f.opinionFor) } : {}),
    ...(f.custom ? { custom: baseName(f.custom) } : {}),
  })).filter((f) => f.key && f.src);
  let seq = Number.isInteger(m.seq) && m.seq > 0 ? m.seq : 0;
  for (const id of [...works.map((w) => w.id), ...experts.map((e) => e.id), ...files.map((f) => f.key)]) {
    const n = Number(id.slice(1));
    if (Number.isInteger(n) && n > seq) seq = n;
  }
  const model = { seq, edited: m.edited === true, hours: Number.isFinite(m.hours) && m.hours > 0 ? m.hours : null,
    experts, works, files, ...savedGuidance(m.opinionGuidance) };
  if (m.opinionDirty) model.opinionDirty = true;
  // 이전 카드에서 양식에 건 번호를 지정했더라도 보고서나 자문료로 중복 집계하지 않는다.
  const misplaced = files.filter((f) => f.tab === 'works' && f.work && opinionFileKind(f.name));
  for (const f of misplaced) f.work = '';
  return misplaced.length ? sweep(model) : model;
}

/** 모형이 비었는가 — 사람도 건도 파일도 없다(초안에 남기지 않아도 된다). */
export const emptyConsult = (m) => !m || (!m.experts?.length && !m.works?.length && !m.files?.length);

/* ------------------------------------------------------------ 자문 건(자문 파일 탭) */

const filesOf = (m, id) => m.files.filter((f) => f.tab === 'works' && f.work === id);

/** 파일 이름으로 짓는 대상(보고서) 이름 — 확장자와 이름 머리의 차례 번호("1. " · "02_" · "(3) ")를 뗀다(표에 건 번호와 겹쳐 보이지 않게). 떼면 남는 것이 없으면 그대로. */
export const reportName = (name) => {
  const s = stem(name);
  return s.replace(/^\s*(?:\(\d{1,3}\)|\d{1,3}[.)_-](?!\d))\s*/, '').trim() || s;
};

/**
 * 자문 본문의 이름 — "[자문4] 본문 - 제목.pdf"(문서 하나) · "[자문4-1] 본문 - 제목.pdf" · "[자문4-2] 본문 - 제목.pdf"(한 자문에 문서가 여럿).
 * 예전 꼴 "[자문4] 본문2 - 제목.pdf" 도 둘째로 읽는다. 자문 번호·몇째 문서(번호가 없으면 1)·제목, 아니면 null.
 * 2026-12-15 사용자 지정: "따로 두지 말고 같이 둬. [자문] 본문2 이런식으로 두면 되잖아"
 * → 같은 날 "첫번째 문서는 자문4-1, 두번째는 자문4-2 이렇게 표기해줘.. 파일도이렇게 저장하고"
 */
export function bodyPart(name) {
  const m = /^\[자문\s*(\d+)\s*(?:-\s*(\d+)\s*)?\]\s*본문(?:\s*(\d+))?\s*-\s*(.+)\.[^.]+$/i.exec(baseName(name).normalize('NFC'));
  return m ? { number: Number(m[1]), part: Number(m[2] || m[3] || 1), label: m[4].trim() } : null;
}

/** 한 자문의 몇째 문서인지 붙인 본문 이름 — "[자문4-2] 본문 - 제목.pdf". */
export const partFileName = (number, part, label, ext = '') => `[자문${number}-${part}] 본문 - ${label}${ext}`;
const extOf = (name) => /\.[^.]+$/.exec(baseName(name))?.[0] || '';

/** 건의 파일이 모두 한 자문의 본문(같은 번호의 본문 · 본문2 …)이면 그 첫 본문(몇째가 가장 작은 것), 아니면 null. ignore 는 셈에서 뺄 넣은 파일(src)들. */
export function firstPart(m, id, ignore = []) {
  const fs = filesOf(m, id).filter((f) => !ignore.includes(f.src));
  const parts = fs.map((f) => bodyPart(f.name));
  if (!fs.length || !parts.every((p) => p && p.number === parts[0].number)) return null;
  return fs[parts.reduce((best, p, i) => (p.part < parts[best].part ? i : best), 0)];
}

/** 건의 대상 이름을 파일 이름으로 — 한 파일이면 그 이름, 여럿이면 "첫 이름 외 n건"(한 자문의 본문을 나눠 둔 것이면 첫 본문의 이름). 파일이 없으면 ''. */
export function autoReport(m, id) {
  const fs = filesOf(m, id);
  if (!fs.length) return '';
  // 한 자문의 문서(들)이면 그 자문의 이름 — "[자문4] 본문 - 첫 문서 제목"("[자문4-1]" 의 "-1" 은 문서의 번호라 건 이름에 쓰지 않는다).
  const first = fs.length > 1 ? firstPart(m, id) : fs[0];
  const p = first && bodyPart(first.name);
  if (p) return `[자문${p.number}] 본문 - ${p.label}`;
  return fs.length > 1 ? `${reportName(fs[0].name)} 외 ${fs.length - 1}건` : reportName(fs[0].name);
}

/**
 * 건에 더하는 파일의 이름 — 건의 파일이 한 자문의 본문이면 그 자문의 다음 문서로("[자문4-2] 본문 - 제목.pdf"). 이미 "[자문n]"·"[자문n-k]" 로 시작하는 이름,
 * 양식·의견서로 보이는 이름, ZIP, 건이 본문 꼴이 아니면 그대로. skip 은 이번에 이미 매긴 문서 수(여럿을 한 번에 더할 때), ignore 는 셈에서 뺄 넣은 파일
 * (src — 그리로 옮길 따로 둔 파일). 건에 이미 든 본문의 이름도 이 꼴로 맞춘다 — partRenames.
 */
export function partName(m, id, name, skip = 0, ignore = []) {
  const base = baseName(name);
  const first = firstPart(m, id, ignore);
  if (!first || /^\s*\[자문\s*\d+\s*(?:-\s*\d+\s*)?\]/.test(base) || /\.zip$/i.test(base) || opinionFileKind(base) || looksLikeForm(base)) return base;
  const next = Math.max(...filesOf(m, id).filter((f) => !ignore.includes(f.src)).map((f) => bodyPart(f.name).part)) + 1 + skip;
  return partFileName(bodyPart(first.name).number, next, reportName(base), extOf(base));
}

/**
 * 건에 문서를 더할 때 이미 든 본문의 새 이름 — 한 자문의 본문이면 "[자문4] 본문 - 제목" → "[자문4-1] 본문 - 제목", 예전 "[자문4] 본문2 - 제목" → "[자문4-2] 본문 - 제목".
 * 이름이 그대로인 것은 빼고 [{ file, name }] 를 돌려준다(줄은 고치지 않는다 — 바이트가 든 곳(ZIP·보관함)을 바꾸는 화면이 고친다). ignore 는 partName 과 같다.
 */
export function partRenames(m, id, ignore = []) {
  if (!firstPart(m, id, ignore)) return [];
  return filesOf(m, id).filter((f) => !ignore.includes(f.src)).map((file) => {
    const p = bodyPart(file.name);
    return { file, name: partFileName(p.number, p.part, p.label, extOf(file.name)) };
  }).filter((x) => x.name !== baseName(x.file.name));
}

function newWork(m, patch = {}) {
  const w = { id: `w${++m.seq}`, report: '', topic: '', fee: null, named: false, manual: false, ...patch };
  m.works.push(w);
  return w;
}

/**
 * 파일을 옮긴 뒤의 뒷정리 — 파일이 다 빠진 건은 없앤다(손으로 더한 건 manual 은 둔다), 없어진 건을 맡던 자문위원에게서 뗀다,
 * 이름을 고치지 않은 건의 대상은 지금 든 파일의 이름을 따른다.
 */
function sweep(m) {
  m.works = m.works.filter((w) => w.manual || filesOf(m, w.id).length);
  const ids = new Set(m.works.map((w) => w.id));
  for (const f of m.files) if (f.work && !ids.has(f.work)) f.work = '';
  for (const e of m.experts) e.works = e.works.filter((id) => ids.has(id));
  for (const w of m.works) if (!w.named && filesOf(m, w.id).length) w.report = autoReport(m, w.id);
  return m;
}

/**
 * 올린 파일의 줄을 더한다 — 같은 탭·같은 넣은 파일·같은 경로는 한 번. 자문 파일 탭이면 자문 대상으로 보이는 파일마다 한 건을 짓는다
 * (양식·의뢰서 같은 이름은 건에 넣지 않고 둔다 — looksLikeForm). 한도(MAX_FILES·MAX_WORKS)를 넘는 것은 더하지 않는다.
 * into 가 있는 건의 id 면 새 건을 짓지 않고 더한 파일을 모두 그 건에 넣는다(사람이 고른 건 — 양식 이름도 넣되, 의견서 양식은 건에 들지 않는다).
 * 2026-12-15 사용자 지정: "자문파일을 추가해서 자문3이면 현재 파일에 파일을 추가 하고 싶은데."
 * @param {'works'|'experts'} tab
 * @param {{src: string, path?: string, name?: string, size?: number, note?: string}[]} rows
 * @param {string} [into] 자문 파일 탭에서 파일을 넣을 건의 id
 * @returns {object[]} 더한 줄
 */
export function addFiles(m, tab, rows, into = '') {
  const added = [];
  for (const r of rows || []) {
    const src = trim(r?.src);
    const path = str(r?.path);
    if (!src || m.files.length >= MAX_FILES || m.files.some((f) => f.tab === tab && f.src === src && f.path === path)) continue;
    const f = { key: `f${++m.seq}`, tab, src, path, name: baseName(path || r.name || src), size: Number.isFinite(r.size) ? r.size : 0, work: '', note: trim(r.note) };
    m.files.push(f);
    added.push(f);
  }
  if (tab === 'works') {
    const target = into && m.works.some((w) => w.id === into) ? into : '';
    for (const f of added) {
      if (opinionFileKind(f.name)) continue;
      if (target) f.work = target;
      else if (!looksLikeForm(f.name) && m.works.length < MAX_WORKS) f.work = newWork(m).id;
    }
    // 그 건의 파일이 든 ZIP 에 넣은 줄은 목록에서 그 건의 마지막 줄 바로 뒤에 둔다(본문 옆에 보이게 — 넣은 차례대로).
    const after = new Map();
    for (const f of added.filter((x) => target && x.work === target)) {
      const prev = after.get(f.src) || m.files.findLast((x) => x.src === f.src && x.work === target && !added.includes(x));
      if (!prev) continue;
      m.files.splice(m.files.indexOf(f), 1);
      m.files.splice(m.files.indexOf(prev) + 1, 0, f);
      after.set(f.src, f);
    }
    sweep(m);
  }
  return added;
}

/** 넣은 파일(ZIP 이면 그 안의 줄 모두)을 뺀다. */
export function removeSource(m, tab, src) {
  m.files = m.files.filter((f) => !(f.tab === tab && f.src === src));
  return sweep(m);
}

/**
 * 파일이 드는 건을 바꾼다 — target 이 ''(자문 대상 아님) · 'new'(이 파일만으로 새 건) · 건의 id(그 건에 병합).
 * @returns {boolean} 바뀌었는가
 */
export function setFileWork(m, key, target) {
  const f = m.files.find((x) => x.key === key && x.tab === 'works');
  if (!f || opinionFileKind(f.name)) return false;
  const want = trim(target);
  if (want === 'new') {
    // 이미 이 파일 하나뿐인 건이면 그대로다.
    if ((f.work && filesOf(m, f.work).length === 1) || m.works.length >= MAX_WORKS) return false;
    f.work = newWork(m, workCost(m.works.find((w) => w.id === f.work))).id;
  } else if (!want) {
    if (!f.work) return false;
    f.work = '';
  } else {
    if (f.work === want || !m.works.some((w) => w.id === want)) return false;
    f.work = want;
  }
  sweep(m);
  return true;
}

/** 건에 든 파일을 모두 한 건으로 병합한다 — 첫 건이 남고(그 건의 비용·자문 내역), 든 파일이 없으면 자문 대상으로 보이는 파일을 모아 한 건을 짓는다. */
export function mergeAll(m) {
  const mine = m.files.filter((f) => f.tab === 'works' && !opinionFileKind(f.name));
  const inWork = mine.filter((f) => f.work);
  const pool = inWork.length ? inWork : mine.filter((f) => !looksLikeForm(f.name));
  if (!pool.length) return false;
  const keep = m.works.find((w) => filesOf(m, w.id).length) || newWork(m);
  if (pool.every((f) => f.work === keep.id)) return false;
  // 병합으로 없어지는 건을 맡던 자문위원은 남는 건을 맡는다.
  const gone = new Set(pool.map((f) => f.work).filter((id) => id && id !== keep.id));
  for (const e of m.experts) if (e.works.some((id) => gone.has(id)) && !e.works.includes(keep.id)) e.works.push(keep.id);
  for (const f of pool) f.work = keep.id;
  sweep(m);
  return true;
}

/** 여러 파일을 병합한 건을 파일마다 한 건으로 푼다 — 새 건은 풀기 전 건의 비용·자문 내역을 잇고, 그 건을 맡던 자문위원이 같이 맡는다. */
export function splitAll(m) {
  let changed = false;
  for (const w of [...m.works]) {
    const fs = filesOf(m, w.id);
    for (const f of fs.slice(1)) {
      if (m.works.length >= MAX_WORKS) break;
      const nw = newWork(m, { topic: w.topic, ...workCost(w) });
      f.work = nw.id;
      for (const e of m.experts) if (e.works.includes(w.id)) e.works.push(nw.id);
      changed = true;
    }
  }
  if (changed) sweep(m);
  return changed;
}

/**
 * 건에 든 파일 하나를 Part 마다의 건으로 나눈다(2026-12-22 사용자 지정: "자문 제공받은 파일은 2가지 이상으로 자문 내역을 분리해서 part1, part2 로 분리할 수 있도록 해줘").
 * parts 는 Part 차례의 나눈 파일([{ src, size, note?, topic? }] — 바이트는 화면이 보관함에 넣는다). 나눈 파일이 그 건의 하나뿐인 파일이면 Part 1 이 그 건을 잇고
 * (자문위원·비용·의견서 문항), 아니면 Part 1 부터 새 건이다. 새 건은 그 건 바로 뒤에 차례대로 서고 그 건의 비용을 이으며, 그 건을 맡던 자문위원이 같이 맡는다.
 * 원본 파일의 줄은 자문 대상에서 빠진다('자문 대상 아님'). 나눈 파일의 줄은 원본 줄 바로 뒤에 둔다.
 * 자문 내역은 그 건에 적어 둔 것이 있으면 "<그것> (Part n)", 없으면 Part 의 것(topic). 대상 이름을 고쳐 둔 건이면 대상도 "<그것> (Part n)" — 아니면 파일 이름을 따른다.
 * @returns {string[]|null} Part 마다의 건 id — 건·파일이 없거나 Part 가 둘이 안 되거나 한도(MAX_WORKS·MAX_FILES)를 넘으면 null(아무것도 바꾸지 않는다)
 */
export function splitWork(m, id, key, parts) {
  const w = m.works.find((x) => x.id === id);
  const f = m.files.find((x) => x.key === key && x.tab === 'works' && x.work === id);
  const list = (Array.isArray(parts) ? parts : []).filter((p) => trim(p?.src));
  if (!w || !f || list.length < 2 || list.length !== (parts || []).length) return null;
  const inherit = filesOf(m, id).length === 1;
  if (m.works.length + list.length - (inherit ? 1 : 0) > MAX_WORKS || m.files.length + list.length > MAX_FILES) return null;
  const topic = w.topic.trim();
  const report = w.named ? w.report.trim() : '';
  const fresh = [];
  const works = list.map((p, i) => {
    if (i === 0 && inherit) return w;
    const x = { id: `w${++m.seq}`, report: '', topic: '', ...workCost(w), named: false, manual: false };
    fresh.push(x);
    return x;
  });
  m.works.splice(m.works.indexOf(w) + 1, 0, ...fresh);
  for (const [i, x] of works.entries()) {
    const n = i + 1;
    x.topic = topic ? `${topic} (Part ${n})` : str(list[i].topic);
    if (report) {
      x.report = `${report} (Part ${n})`;
      x.named = true;
    } else {
      x.named = false;
    }
  }
  for (const e of m.experts) if (e.works.includes(id)) e.works.push(...fresh.map((x) => x.id));
  const rows = list.map((p, i) => ({
    key: `f${++m.seq}`, tab: 'works', src: trim(p.src), path: '', name: baseName(p.src),
    size: Number.isFinite(p.size) ? p.size : 0, work: works[i].id, note: trim(p.note),
  }));
  const after = m.files.findLastIndex((x) => x.src === f.src && x.tab === 'works');
  m.files.splice(after + 1, 0, ...rows);
  f.work = '';
  sweep(m);
  return works.map((x) => x.id);
}

/** 파일 없이 건을 더한다(손으로 — 회의 자문, 아직 받지 않은 보고서). */
export function addWork(m, patch = {}) {
  if (m.works.length >= MAX_WORKS) return null;
  const report = trim(patch.report);
  return newWork(m, { report, topic: trim(patch.topic), ...workCost(patch), named: !!report, manual: true });
}

/** 건을 지운다 — 든 파일은 '자문 대상 아님' 으로 남는다. */
export function removeWork(m, id) {
  m.works = m.works.filter((w) => w.id !== id);
  for (const f of m.files) if (f.work === id) f.work = '';
  return sweep(m);
}

/** 건의 대상·자문 내역과 지급 기준을 고친다. 대상을 비우면 다음 뒷정리 때 다시 파일 이름을 따른다. */
export function setWork(m, id, patch = {}) {
  const w = m.works.find((x) => x.id === id);
  if (!w) return false;
  if ('report' in patch) {
    w.report = str(patch.report);
    w.named = !!w.report.trim();
  }
  if ('topic' in patch) w.topic = str(patch.topic);
  if ('fee' in patch) w.fee = moneyOf(patch.fee);
  const options = workOptions(patch);
  for (const k of ['method', 'hours', 'feeMode']) if (k in patch) {
    if (k in options) w[k] = options[k];
    else delete w[k];
  }
  return true;
}

/* ------------------------------------------------------------ 자문위원(자문위원 탭) */

/** 같은 사람인가 — 성명이 같고(빈칸·대소문자 무시), 둘 다 메일이 있으면 메일도 같아야 한다(동명이인). */
const samePerson = (e, row) => !!norm(row.name) && norm(e.name) === norm(row.name) && (!norm(e.email) || !norm(row.email) || norm(e.email) === norm(row.email));

/** 자문위원 한 줄을 더한다 — 자문 건이 하나뿐이면 그것을 맡는 것으로 시작한다(여럿이면 사람이 고른다). */
export function addExpert(m, row = {}) {
  if (m.experts.length >= MAX_EXPERTS) return null;
  const e = { id: `e${++m.seq}`, name: trim(row.name), org: trim(row.org), title: trim(row.title), email: trim(row.email), grade: gradeOf(row.grade)?.id || '',
    ...savedReplyBy(row.replyBy), works: m.works.length === 1 ? [m.works[0].id] : [] };
  m.experts.push(e);
  return e;
}

export function removeExpert(m, id) {
  m.experts = m.experts.filter((e) => e.id !== id);
  return m;
}

export function setExpert(m, id, patch = {}) {
  const e = m.experts.find((x) => x.id === id);
  if (!e) return false;
  for (const k of ['name', 'org', 'title', 'email']) if (k in patch) e[k] = str(patch[k]);
  if ('grade' in patch) e.grade = gradeOf(patch.grade)?.id || '';
  if ('replyBy' in patch) {
    const day = replyByOf(patch.replyBy);
    if (day) e.replyBy = day;
    else delete e.replyBy;
  }
  return true;
}

/** 자문 시간(대면·온라인 — 등급의 시간당 금액에 곱한다). 양수가 아니면 비운다(1시간으로 센다). "1.5"·"2시간" 같은 글도 받는다. */
export function setHours(m, value) {
  m.hours = inputHours(value);
  return m.hours;
}

/** 자문위원이 그 건을 맡는지 뒤집는다. */
export function toggleExpertWork(m, expertId, workId) {
  const e = m.experts.find((x) => x.id === expertId);
  if (!e || !m.works.some((w) => w.id === workId)) return false;
  e.works = e.works.includes(workId) ? e.works.filter((id) => id !== workId) : [...e.works, workId];
  return true;
}

/** 그 건을 모두에게 맡긴다 — 이미 모두 맡고 있으면 모두에게서 뗀다. */
export function toggleWorkForAll(m, workId) {
  if (!m.works.some((w) => w.id === workId) || !m.experts.length) return false;
  const all = m.experts.every((e) => e.works.includes(workId));
  for (const e of m.experts) e.works = all ? e.works.filter((id) => id !== workId) : (e.works.includes(workId) ? e.works : [...e.works, workId]);
  return true;
}

/**
 * 읽은 자문 건 줄(문서 읽기의 cases — { name, org, title, email, topic, report, fee })을 모형에 얹는다. 붙여 넣은 명단·이력 파일에서 뽑은 것, 참고 문서를 읽은 것 모두 이 길이다.
 *   사람: 같은 사람(samePerson)이 있으면 빈 칸만 채우고, 없으면 더한다.
 *   건: 줄에 대상 보고서(없으면 자문 내역)가 있을 때 — 같은 이름의 건이 있으면 그 건을 맡기고, 없으면 makeWorks 일 때만 손으로 더한 건으로 짓는다
 *       (기본: 모형에 건이 하나도 없을 때 — 자문 파일 탭에서 건을 이미 지었으면 문서의 보고서 이름으로 건을 늘리지 않는다).
 * @returns {{added: number, filled: number, works: number, names: string[]}} 더한 사람 수 · 빈 칸을 채운 사람 수 · 지은 건 수 · 더한 사람의 성명
 */
export function absorb(m, cases, { makeWorks = m.works.length === 0, onRow } = {}) {
  const out = { added: 0, filled: 0, works: 0, names: [] };
  for (const raw of list(cases)) {
    const row = { name: trim(raw.name), org: trim(raw.org), title: trim(raw.title), email: trim(raw.email), topic: trim(raw.topic), report: trim(raw.report), fee: moneyOf(raw.fee) };
    if (!row.name) continue;
    let e = m.experts.find((x) => samePerson(x, row));
    if (!e) {
      if (m.experts.length >= MAX_EXPERTS) continue;
      e = { id: `e${++m.seq}`, name: row.name, org: row.org, title: row.title, email: row.email, grade: '', works: [] };
      m.experts.push(e);
      out.added++;
      out.names.push(row.name);
    } else {
      let filled = false;
      for (const k of ['org', 'title', 'email']) {
        if (!trim(e[k]) && row[k]) {
          e[k] = row[k];
          filled = true;
        }
      }
      if (filled) out.filled++;
    }
    const label = row.report || row.topic;
    if (!label) {
      onRow?.(raw, e, null);
      continue;
    }
    let w = m.works.find((x) => (row.report ? norm(x.report) === norm(row.report) : !trim(x.report) && norm(x.topic) === norm(row.topic)));
    if (!w && makeWorks && m.works.length < MAX_WORKS) {
      w = newWork(m, { report: row.report, topic: row.topic, fee: row.fee, named: !!row.report, manual: true });
      out.works++;
    }
    if (w && !e.works.includes(w.id)) e.works.push(w.id);
    onRow?.(raw, e, w);
  }
  // 건이 하나뿐인데 아무도 맡지 않은 사람은 그 건을 맡는다(addExpert 와 같은 처음 값) — 이번에 더한 사람만.
  if (m.works.length === 1) for (const e of m.experts) if (!e.works.length && out.names.includes(e.name)) e.works = [m.works[0].id];
  return out;
}

/** 초안의 표를 두 탭에 비춘다. onRow는 각 원본 행을 화면의 위원과 건에 연결한다. */
export function consultFromCases(cases, onRow) {
  const m = blankConsult();
  absorb(m, cases, { makeWorks: true, onRow });
  return m;
}

/* ------------------------------------------------------------ 위원을 추가하는 카드 */

/**
 * 같은 내용으로 자문위원만 비운 작업 한 벌(2026-12-17 사용자 지정: "같은 내용으로 자문위원을 추가 공문을 추가 작성하는 기능을 넣어줘. 자문카드를 추가로 생성하면 될거 같은데").
 * 잇는 것: 과제, 자문 주제·일자·방식·장소·단가·목적·사유, 자문 파일과 건, 의견서 문항, 문서설정·전결권자, 고친 공문 제목.
 * 잇지 않는 것: 위원과 배정, 위원에서 센 칸(자문위원·소속직위·전체 예산), 위원 이력 파일, 읽은 문서(다시 읽으면 앞 카드의 위원이 되살아난다), 고친 공문 본문(앞 카드의 위원 명단과 표가 들어 있다).
 * 앞 카드는 건드리지 않는다.
 * 새 카드(card.from)에는 원 카드를 적어 둔다(2026-12-19 사용자 지정: "추가로 참여하는 사람 어떤 자문문서인지 공문을 작성할 수 있도록") — 원 카드 id·이름(title — 화면의 카드 이름)·
 * 자문 주제·문건 목록('[자문1] 문건' …)·원 카드의 공문 기록(card.docs). 원 카드를 지워도 새 카드의 공문이 원 자문을 밝힐 수 있게. 위원 추가 카드에서 또 만들면 같은 원 카드를 잇는다.
 */
export function addExpertsWork(work, card, { title = '' } = {}) {
  const model = structuredClone(work.consult?.edited ? normalizeConsult(work.consult) : consultFromCases(work.draft?.cases));
  const from = work.card?.from ? structuredClone(work.card.from) : {
    id: String(work.card?.id || ''), name: trim(title) || trim(work.card?.name), subject: trim(work.draft?.subject),
    works: model.works.map((w, i) => `[자문${i + 1}] ${trim(w.topic) || consultReportTitle(w.report)}`),
    ...(work.card?.docs ? { docs: structuredClone(work.card.docs) } : {}),
  };
  model.edited = true;
  model.experts = [];
  model.files = model.files.filter((f) => f.tab === 'works');
  const draft = { ...structuredClone(work.draft), cases: [], expert: '', affiliation: '', fee: null };
  const counted = ['expert', 'affiliation', 'fee', 'cases'];
  return {
    card: { ...card, from }, draft, consult: model, project: work.project, title: (work.stage === 'after' ? work.otherDoc?.title : work.title) ?? null, body: null, notes: [], text: '',
    touched: [...(work.touched || []).filter((k) => !counted.includes(k)), 'cases'],
    files: (work.files || []).filter((f) => f.consult === 'works').map((f) => ({ ...f })),
    source: { label: '직접 입력', from: '', via: '', summary: '' },
    ...(work.autoSubject ? { autoSubject: true } : {}),
    ...(work.setting ? { setting: { ...work.setting } } : {}), ...(work.rank ? { rank: work.rank } : {}),
  };
}

/* ------------------------------------------------------------ 메일에 붙일 파일 */

/**
 * 올린 파일을 메일에 붙이는가(2026-12-14 사용자 지정: "보고서에 메일 붙여야지.") — 자문 파일 탭의 파일은 붙이는 것이 기본, 자문위원 탭에 넣은 이력(정보를 뽑는 재료)은
 * 켜야 붙는다. 사람이 줄의 '메일 첨부' 를 바꿨으면 그 값(mail)이다.
 * @param {{consult?: string, mail?: boolean}} f 작업 한 벌의 files 한 줄
 */
export const mailOn = (f) => (typeof f?.mail === 'boolean' ? f.mail : f?.consult === 'works');

/**
 * 자문 요청 메일에 쓸 원본 — 두 탭에서 '메일 첨부'가 켜져 있고 바이트가 남아 있는 것. 메일 탭에서만 ZIP 안의 HTML을 분리한다.
 * @param {{files?: object[]}|null} work 작업 한 벌
 * @returns {{name: string, type: string, size: number, dataUrl: string, mailPdfs?: object[]}[]}
 */
export function mailFilesOf(work) {
  return (work?.files || []).filter((f) => f?.consult && f.dataUrl && mailOn(f))
    .map((f) => ({ name: f.name, type: f.type || 'application/octet-stream', size: Number.isFinite(f.size) ? f.size : 0,
      dataUrl: f.dataUrl, ...(f.mailPdfs?.length ? { mailPdfs: f.mailPdfs } : {}) }));
}

const MAIL_FILE_KINDS = ['자문대상', '자문의견서 양식', '웹 자문의견서', '자문료 지급 서류', '기타 참고자료'];

function mailFileKind(file) {
  const [report, opinion, web, payment, other] = MAIL_FILE_KINDS;
  const name = file.name || baseName(file.path || file.src);
  const label = stem(name).replace(/[\s_-]/g, '');
  if (file.tab === 'experts') return other;
  if (opinionFileKind(name) === 'word') return opinion;
  if (/자문(?:비|료)지급서류/.test(label)) return payment;
  if (/이력서|동의서|자문위원명단|참고자료|안내문/.test(label)) return other;
  if (isWebFile(name)) return isOpinionWebFile(name) ? web : other;
  if (/의견서|작성양식|자문평가설문지|reviewform/i.test(label)) return opinion;
  if (file.fixed || file.work === '' || looksLikeForm(name)) return other;
  return report;
}

// 자문 건의 번호는 배정표·의견서와 같게 둔다. 첨부 순서가 달라지거나 일부 문서를 빼도 짝을 유지한다.
function mailFileNumber(row, name, model) {
  const id = row.opinionFor || row.work;
  const no = id && list(model?.works).findIndex(w => w.id === id) + 1;
  if (!no) return /^\[자문\s*([1-9]\d*(?:-\d+)?)\]/.exec(name)?.[1] || '';
  if (!row.opinionFor && model.files) {
    const docs = filesOf(model, id);
    if (docs.length > 1 && docs.includes(row)) return no + '-' + (docs.indexOf(row) + 1);
  }
  return String(no);
}

/** 메일 본문에는 실제로 붙이는 파일만 한 번씩 적는다. ZIP은 내부 경로 대신 문서 종류별 파일 수를 표시한다. */
export function mailAttachmentList(files, model) {
  const rows = list(model?.files);
  const groups = new Map(MAIL_FILE_KINDS.map((kind) => [kind, []]));
  const seen = new Set();
  for (const file of list(files)) {
    const name = baseName(file.name).replace(/[\r\n]+/g, ' ').trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    const matching = file.fixed ? [] : rows.filter((f) => f.src === file.name);
    // 다시 묶은 ZIP은 실제로 남은 경로만 센다. 원본의 HTML은 별첨으로 한 번만 적는다.
    const entries = file.paths
      ? file.paths.map((path) => matching.find((f) => f.path === path) || { path, name: baseName(path) })
      : matching.filter((f) => f.path && !junkEntry(f.path));
    if (entries.length) {
      const kinds = entries.map(mailFileKind);
      const present = MAIL_FILE_KINDS.filter((k) => kinds.includes(k));
      const counts = present.map((k) => k + ' ' + kinds.filter((x) => x === k).length + '개');
      groups.get(present[0]).push({ text: name + '\n   ' + counts.join(' · ') });
    } else if (/\.zip$/i.test(name)) {
      // 압축파일 안을 읽지 못했으면 구성과 개수를 추측하지 않는다.
      groups.get('기타 참고자료').push({ text: name });
    } else {
      const row = matching[0] || file;
      const kind = mailFileKind(row);
      const numbered = kind === MAIL_FILE_KINDS[0] || kind === MAIL_FILE_KINDS[1];
      groups.get(kind).push({ name, no: numbered ? mailFileNumber(row, name, model) : null });
    }
  }
  const lines = [];
  for (const [kind, items] of groups) {
    // 연결 정보가 없는 첨부만 종류별로 남은 번호를 쓴다. ZIP 요약은 번호를 차지하지 않는다.
    const taken = new Set(items.filter(item => item.no).map(item => parseInt(item.no, 10)));
    let next = 1;
    for (const { text, name, no } of items) {
      while (taken.has(next)) next++;
      const label = kind + (no === '' ? next++ : no ?? '');
      lines.push((lines.length + 1) + ') ' + (text || label + ' — ' + name));
    }
  }
  return lines.length ? '[첨부파일 목록]\n' + lines.join('\n') : '';
}

// 메일 표시용으로만 번호를 붙인다. 전체 자문 순번을 먼저 정해 위원마다 같은 문서를 같은 번호로 안내한다.
function mailDocumentRows(cases, model, include) {
  const label = (tag, title) => title ? `[${tag}] ${title}` : '';
  if (model?.edited) {
    const works = model.works.flatMap((w, i) => {
      const files = filesOf(model, w.id);
      // 직접 붙인 통합 제목은 한 줄로 유지하고, 자동 제목은 검토 탭의 문서 순서로 펼친다.
      const titles = w.named || files.length < 2 ? [w.report] : files.map(f => reportName(f.name));
      return titles.map((title, j) => ({
        id: w.id, report: label(docTag(i + 1, j + 1, titles.length), consultReportTitle(title) || trim(w.topic)),
      }));
    });
    return (model.experts || []).filter(include).flatMap(e => works.filter(w => e.works?.includes(w.id))
      .map(w => ({ name: trim(e.name), org: trim(e.org), title: trim(e.title), email: trim(e.email), report: w.report })));
  }
  return taggedConsultCases(cases).filter(include).map(row => ({ ...row, report: label(row.tag, row.report) }));
}

/** 메일에 표시할 검토요청 문건을 사람별로 묶는다. 건수·금액·회신 추적에 쓰는 배정 정보는 그대로 둔다. */
export function mailAssignments(cases, model, include = () => true) {
  const rows = mailDocumentRows(cases, model, include);
  const people = new Map();
  const names = new Set();
  const duplicates = new Set();
  for (const { name, org, title, email, report: docTitle } of rows) {
    if (!name || !docTitle) continue;
    const key = JSON.stringify([name, org, title, email.toLowerCase()]);
    if (!people.has(key)) {
      if (names.has(name)) duplicates.add(name);
      names.add(name);
      people.set(key, { name, org, documents: new Set() });
    }
    people.get(key).documents.add(docTitle);
  }
  return [...people.values()].map(({ name, org, documents }) => ({
    name: duplicates.has(name) && org ? name + ' (' + org + ')' : name, documents: [...documents],
  }));
}

/* ------------------------------------------------------------ 자문 건 표(파생) */

// 기존 초안은 같은 ZIP이 이름만 달리해 여러 번 들어 있을 수 있다. 원본과 배정은 보존하고, 같은 내용만 식별한다.
// 파일을 추가·삭제하거나 첨부 여부를 바꾸면 새 배열이 되므로 입력 때마다 큰 ZIP을 비교하지 않아도 된다.
const archiveCache = new WeakMap();
export function archiveAliases(sources = []) {
  if (archiveCache.has(sources)) return archiveCache.get(sources);
  const aliases = new Map();
  const archives = sources.filter((f) => f.consult === 'works' && f.dataUrl && /\.zip$/i.test(f.name));
  if (archives.length > 1) {
    const first = new Map();
    for (const f of archives) {
      const data = f.dataUrl.slice(f.dataUrl.indexOf(',') + 1);
      if (first.has(data)) aliases.set(f.name, first.get(data));
      else first.set(data, f.name);
    }
  }
  archiveCache.set(sources, aliases);
  return aliases;
}

/** 위원이 맡은 건을 공문과 메일에서 같은 차례로 센다. 같은 ZIP 안의 문건도 지급 기준이 다르면 별개 건이다. */
export function assignedWorks(m, expert, sources) {
  const mine = (m?.works || []).filter((w) => expert?.works?.includes(w.id));
  const aliases = sources && archiveAliases(sources);
  if (!aliases?.size || mine.length < 2) return mine;
  const seen = new Set();
  return mine.filter((w) => {
    const files = filesOf(m, w.id);
    if (!files.length || files.some((f) => !f.path)) return true;
    const docs = files.map((f) => [aliases.get(f.src) || f.src, f.path]);
    const key = JSON.stringify([w.report, w.topic, workCost(w), docs]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * 자문 건 표(초안의 cases) — 위원이 실제로 맡은 건마다 한 줄. 보고서 없이 진행하는 자문은 위원 한 사람당 한 건으로 둔다.
 * 보고서가 있는 경우 미배정 위원은 명단과 메일에만 남기고 금액·건수에서 뺀다.
 * limits 는 칸마다의 글자 한도(레시피 reads 의 cases item 의 max — 넘으면 관문이 공문 쓰기를 막는다) — 넘는 글은 잘라 넣는다(파일 이름에서 온 긴 대상 이름).
 * 줄에는 건별로 계산한 금액만 넣는다. 방식·시간·지급 기준은 모형에 남긴다.
 * @param {object} m
 * @param {{[key: string]: number}} [limits]
 * @param {{method?: string, unit?: number, written?: boolean, sources?: object[]}} [ctx] 카드의 기본 방식·단가. 예전 호출은 written으로 서면 여부만 전달한다.
 * @returns {{name: string, org: string, title: string, email: string, topic: string, report: string, fee: number|null}[]}
 */
export function casesFrom(m, limits = {}, { written = false, method, unit, sources } = {}) {
  // 카드 정보 없이 예전 표를 복원하는 호출은 미지정 단가를 비워 둬 나중에 초안의 단가를 적용할 수 있게 한다.
  const legacy = !written && method === undefined && unit === undefined;
  return assignedCosts(m || {}, { method: method || (written ? WRITTEN : ''), unit: moneyOf(unit) }, sources, limits, legacy).cases;
}

// 한 건을 맡은 한 사람마다 금액을 한 번 정한다. 건별·위원별 합계와 공문·메일은 모두 같은 행을 참조한다.
// 원본 모형과 Map은 화면에서만 사용하며 저장·행위 기록에는 cases만 남긴다.
function assignedCosts(model, draft, sources, limits, legacy = false) {
  const lines = [], byExpert = new Map(), byWork = new Map();
  const cut = (k, v) => limits[k] > 0 && v.length > limits[k] ? v.slice(0, limits[k]).trim() : v;
  const works = model.works?.length ? model.works : [null];
  for (const work of works) {
    const terms = workTerms(work, model, draft);
    if (legacy && !hasWorkTerms(work)) terms.fee = moneyOf(work?.fee);
    byWork.set(work, { terms, lines: [] });
  }
  for (const expert of model.experts || []) {
    const mine = [];
    const who = { name: cut('name', trim(expert.name)), org: cut('org', trim(expert.org)),
      title: cut('title', trim(expert.title)), email: cut('email', trim(expert.email)) };
    const assigned = model.works?.length ? assignedWorks(model, expert, sources) : works;
    if (who.name) for (const work of assigned) {
      const group = byWork.get(work);
      const fee = feeForTerms(group.terms, expert);
      const row = { ...who, topic: cut('topic', trim(work?.topic)), report: cut('report', trim(work?.report)), fee };
      const line = { row, work, expert, fee, terms: group.terms };
      lines.push(line);
      mine.push(line);
      group.lines.push(line);
    }
    byExpert.set(expert, feeSummary(mine));
  }
  byWork.delete(null);
  for (const group of byWork.values()) Object.assign(group, feeSummary(group.lines));
  const defaultUnit = draft.method === WRITTEN ? WRITTEN_FEE : draft.unit;
  return { ...feeSummary(lines), cases: lines.map(line => line.row), byExpert, byWork, defaultUnit };
}

/** 카드 한 장의 계산 결과. 배정 모형이 없는 구형 초안은 원래 행을 유지하고 표시·발송용 사본에만 단가를 적용한다. */
export function consultCosts(model, draft = {}, sources, limits = {}) {
  const method = consultBaseMethod(draft);
  const unit = moneyOf(draft.unit);
  if (model?.edited) return assignedCosts(model, { method, unit }, sources, limits);
  const defaultUnit = method === WRITTEN ? WRITTEN_FEE : unit;
  const lines = [], byExpert = new Map(), groups = new Map();
  for (const expert of list(draft.cases)) {
    const row = caseOf(expert);
    if (!row.name) continue;
    const fee = method === WRITTEN ? WRITTEN_FEE : row.fee ?? unit;
    row.fee = fee;
    const line = { row, work: null, expert, fee, terms: { method, feeMode: 'flat', hours: 1, fee } };
    const key = JSON.stringify([row.name, row.email.toLowerCase(), ...(!row.email ? [row.org, row.title] : [])]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(line);
    lines.push(line);
  }
  for (const mine of groups.values()) {
    const summary = feeSummary(mine);
    for (const line of mine) byExpert.set(line.expert, summary);
  }
  return { ...feeSummary(lines), cases: lines.map(line => line.row), byExpert, byWork: new Map(), defaultUnit };
}

/** 두 표가 같은가 — 다시 지은 표가 초안의 것과 같으면 초안을 건드리지 않는다. */
export const sameCases = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);

/**
 * 탭 머리에 보일 셈 — 사람·건·줄 수와 짚어 줄 것.
 * idle 은 건이 있는데 아무 건도 맡지 않은 자문위원의 성명, open 은 아무도 맡지 않은 건의 대상 이름(없으면 '건 n').
 */
export function consultStats(m, sources, costs) {
  const people = (m?.experts || []).filter((e) => trim(e.name));
  const works = m?.works || [];
  return {
    people: people.length,
    works: works.length,
    cases: costs?.cases.length ?? casesFrom(m, {}, { sources }).length,
    idle: works.length ? people.filter((e) => !e.works.length).map((e) => trim(e.name)) : [],
    open: works.filter((w) => !people.some((e) => e.works.includes(w.id))).map((w) => trim(w.report) || trim(w.topic) || `건 ${works.indexOf(w) + 1}`),
    noMail: people.filter((e) => !trim(e.email)).map((e) => trim(e.name)),
  };
}

/* ------------------------------------------------------------ 붙여 넣은 글에서 사람 뽑기(Claude 가 닿지 않을 때) */

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/;
const TITLES = '명예교수|석좌교수|부교수|조교수|교수|연구교수|겸임교수|팀장|파트장|그룹장|센터장|본부장|연구소장|소장|실장|부장|차장|과장|대리|주임|사원|수석연구원|책임연구원|선임연구원|전임연구원|연구원|연구위원|수석|책임|선임|박사|대표이사|대표|이사|상무|전무|부사장|사장|원장|부원장|위원|변호사|변리사|기술사|매니저|리더|검사원';
const TITLE_ONLY = new RegExp(`^(?:${TITLES})$`);
const TITLE_TAIL = new RegExp(`^(.*\\S)\\s+(${TITLES})$`);
const HEADER = /^(성명|이름|소속|기관|직위|직급|직책|이메일|메일|e-?mail|연락처|전화|휴대폰|no\.?|번호|순번|구분|비고)$/i;
const PHONE = /^[\d\s\-+().]{7,}$/;
const isName = (c) => (/^[가-힣]{2,4}$/.test(c) && !TITLE_ONLY.test(c)) || /^[A-Za-z][A-Za-z.'-]*(?: [A-Za-z][A-Za-z.'-]*){1,3}$/.test(c);

/**
 * 붙여 넣은 명단을 규칙으로 읽는다 — 한 줄에 한 사람. 엑셀에서 복사한 줄(탭)·쉼표·세로줄·가운뎃점으로 나뉜 칸, 또는 "홍길동 부산대학교 교수 hong@pusan.ac.kr" 한 줄.
 * 성명은 처음 나오는 사람 이름 꼴(한글 2~4자, 영문 두 낱말 이상), 직위는 직위 낱말로 된 칸(없으면 소속 칸의 마지막 낱말), 소속은 남은 첫 칸, 메일은 줄 안의 주소.
 * Claude 로 읽지 못했을 때의 버팀목이다 — 이력서 같은 줄글은 읽지 못한다(그때는 빈 목록).
 * @returns {{name: string, org: string, title: string, email: string}[]}
 */
export function peopleFromText(text) {
  const out = [];
  for (const line of str(text).split(/\r?\n/)) {
    // 줄 머리의 번호("1." · "2)" · "(3)" · "①")는 뗀다.
    const t = line.trim().replace(/^(?:\(?\d{1,3}[.)]|[\u2460-\u2473])\s*/, '');
    if (!t) continue;
    const email = (t.match(EMAIL) || [''])[0];
    let cells = t.replace(email, ' \t ').split(/\t+|\s{2,}|\s*[|,;·]\s*|\s*[<>()[\]]\s*/).map((c) => c.trim()).filter((c) => c && !PHONE.test(c) && !/^\d+[.)]?$/.test(c));
    if (cells.some((c) => HEADER.test(c))) continue;
    // 성명만 늘어놓은 줄("백준식 · 전현진 · 김종훈") — 칸마다 한 사람.
    if (cells.length > 1 && cells.every(isName)) {
      for (const name of cells) if (!out.some((p) => samePerson(p, { name }))) out.push({ name, org: '', title: '', email: '' });
      continue;
    }
    // 빈칸으로만 나뉜 한 줄("홍길동 부산대학교 교수") — 첫 낱말이 성명 꼴이면 나머지를 소속·직위로. 줄글과 가리려고 직위나 메일이 있을 때만 받는다(loose).
    let loose = false;
    if (cells.length === 1) {
      const parts = cells[0].split(/\s+/);
      if (parts.length >= 2 && isName(parts[0])) {
        cells = [parts[0], parts.slice(1).join(' ')];
        loose = true;
      }
    }
    const at = cells.findIndex(isName);
    if (at < 0) continue;
    const rest = cells.filter((_, i) => i !== at);
    let title = rest.find((c) => TITLE_ONLY.test(c)) || '';
    let org = rest.find((c) => c !== title) || '';
    if (!title) {
      const m = org.match(TITLE_TAIL);
      if (m) [, org, title] = m;
    }
    if (loose && !title && !email) continue;
    const row = { name: cells[at], org, title, email };
    if (!out.some((p) => samePerson(p, row))) out.push(row);
  }
  return out;
}
