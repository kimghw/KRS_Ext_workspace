// 자문 위원 한 사람의 회신 서류를 두 파일로 합친다(2026-12-16 사용자 지정: "자문의견서1,2,3,4,5,... 를 하나의 파일로 그리고 전문가 의견서를 하나로병합해서..
// 총 2개 파일로 양식읜 전문가자문의견서_김거똥_한양대, 그리고 전문가개인정보_김거화_한양대 이런식으로").
//
//   자문의견서 묶음 — 배정한 건의 차례. 서류 검사(consult.js checkConsult)가 짚은 파일이 먼저, 없으면 이름(건 제목 · [자문N] · 의견서)으로 가린다.
//   개인 서류 묶음 — 이력서 → 개인정보 동의서 → 신분증 사본 → 통장 사본(통합 HTML 이 ZIP 의 첨부서류에 담는 차례). 앞·뒷면처럼 여러 장이면 모두.
//   ZIP 은 두 겹까지 풀어서 본다. 같은 서류가 DOCX·PDF 로 함께 오면(통합본의 'Word + PDF') 한 부만 넣는다.
//
// 형식은 언제나 PDF 다(2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,") — PDF·그림은 그대로, 워드로만 온 서류(docx·doc·rtf·odt)는 이 PC 의 Word 로
// PDF 로 바꿔(deps.toPdf — 패널이 src/wordpdf.js 를 꽂는다, 로컬 다리) 함께 묶는다(deps.buildPdf — src/pdf.js). 바꾸지 못하면 던진다(워드 합본으로 대신하지 않는다).
// 한글(hwp)·엑셀처럼 Word 가 열지 못하는 서류는 건너뛴 목록으로 알린다. 이 PC 에서만 읽고 만든다 — Claude 에게 보내지 않는다. import 할 때는 아무것도 하지 않는다.

import { asBytes, unzip } from './ooxml/zipread.js';
import { docLabel } from './evidence.js';

const MiB = 1024 * 1024;
const PDF_MIME = 'application/pdf';
const IMAGE = new Set(['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'tif', 'tiff']);
/** Word 가 열어 PDF 로 바꿀 수 있는 형식 — 앞의 것이 먼저. */
const WORD = ['docx', 'docm', 'doc', 'rtf', 'odt'];
/** 서류로 올 수 있지만 합칠 수 없는 형식. */
const OFFICE = new Set(['hwp', 'hwpx', 'xls', 'xlsx', 'ppt', 'pptx', 'heic']);

const leaf = (p) => String(p || '').split(/[\\/]/).pop();
const dirOf = (p) => { const s = String(p || '').replace(/\\/g, '/'); return s.slice(0, s.lastIndexOf('/') + 1); };
const extOf = (p) => (/\.([a-z0-9]{1,5})$/i.exec(String(p || ''))?.[1] || '').toLowerCase();
const stemOf = (n) => String(n || '').replace(/\.[^./\\]+$/, '');
const compact = (s) => String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** 개인 서류 묶음의 차례와 이름. */
export const PERSONAL = ['이력서', '개인정보 동의서', '신분증 사본', '통장 사본'];
const PERSONAL_NAME = [
  /이력서|이력\s*카드|curriculum|resume|(?:^|[^a-z])cv(?:[^a-z]|$)/i,
  /동의서|개인\s*정보/,
  /신분증|주민등록증|면허증|여권|외국인\s*등록증|passport/i,
  /통장|계좌|bank/i,
];
const OPINION_NAME = /(?:자문|검토)\s*의견서|\[\s*자문\s*\d|^\s*자문\s*\d/;
/** 서류 검사의 공통 서류 자리(신분증·통장·동의서·이력서, consult.js common) → 개인 서류 차례. */
const SLOT_GROUP = [2, 3, 1, 0];

/** 이름이 가리키는 배정 건(0부터) — 가장 길게 맞는 건 제목. 없으면 -1. */
function topicIn(name, topics) {
  const text = compact(name);
  let best = -1;
  topics.forEach((t, i) => {
    const c = compact(t);
    if (c.length > 1 && text.includes(c) && (best < 0 || c.length > compact(topics[best]).length)) best = i;
  });
  return best;
}

/** 파일 이름으로 가린 자리 — 의견서({ bundle: 'opinion', topic }) · 개인 서류({ bundle: 'personal', group }) · 모름(null). */
export function placeOf(name, topics = []) {
  const stem = stemOf(leaf(name));
  const topic = topicIn(stem, topics);
  // '[자문1] 자문의견서 - 개인정보 …' 는 의견서, '전문가 자문료 지급 및 개인정보 동의서' 는 동의서다.
  if (OPINION_NAME.test(stem) || topic >= 0) return { bundle: 'opinion', topic };
  const group = PERSONAL_NAME.findIndex((re) => re.test(stem));
  return group >= 0 ? { bundle: 'personal', group } : null;
}

/** 소속을 파일 이름에 쓸 꼴로 — 기관 이름(첫 낱말)만, '○○대학교'는 '○○대', (주)·㈜ 는 뗀다. 예: '한양대학교 기계공학부' → '한양대'. */
export function shortOrg(org) {
  const first = String(org || '').normalize('NFC').replace(/\(주\)|㈜|주식회사/g, ' ').trim().split(/[\s,·/()]+/)[0] || '';
  return first.replace(/대학교$/, '대');
}

/** 파일 이름에 쓸 수 있게 — 윈도 금지 글자·제어 문자를 빼고 공백을 접는다. */
const safe = (s) => String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');

/** 합본의 이름 — '전문가자문의견서_김거화_한양대.pdf' · '전문가개인정보_김거화_한양대.pdf'. 소속을 모르면 성명까지만. */
export function bundleName(kind, { name = '', org = '' } = {}) {
  const head = kind === 'opinion' ? '전문가자문의견서' : '전문가개인정보';
  return [head, safe(name), safe(shortOrg(org))].filter(Boolean).join('_') + '.pdf';
}

/** 위원의 회신 첨부를 파일 목록으로 — ZIP 은 두 겹까지 풀고(맥 찌꺼기는 뺀다), 바이트가 없는 첨부는 건너뛴다. */
async function unpack(person, files) {
  const list = [];
  // 늦게 온 회신의 첨부부터 — 같은 이름의 서류가 두 통에 오면 뒤에 온 것을 쓴다(2026-12-18, 나눠 받기). 거부한 회신의 첨부는 person 에 없다(consult.js consultPeople).
  const at = (a) => { const t = Date.parse(String(a?.receivedAt || '')); return Number.isFinite(t) ? t : 0; };
  for (const a of [...(person.attachments || [])].sort((x, y) => at(y) - at(x))) {
    const raw = files.find((f) => f.messageId === a.messageId && f.attachmentId === a.id)?.bytes;
    if (raw) list.push({ name: a.name || '첨부', bytes: raw, src: a.messageId });
  }
  return unpackFiles(list);
}

/**
 * 파일들을 풀어 둔 목록으로 — ZIP 은 두 겹까지 풀고(맥 찌꺼기는 뺀다, 깨진 ZIP 은 파일 하나로 남긴다), 바이트가 없는 것은 건너뛴다.
 * 합본·미리보기(preview.js — 회신 첨부의 ZIP)가 같은 셈을 쓴다. path 는 'ZIP 이름(확장자 뺌)/안의 경로', src 는 받은 곳(위원의 첨부면 회신 id — ZIP 안의 파일도 그 ZIP 의 것).
 * @param {{ name: string, bytes: Uint8Array|ArrayBuffer, src?: string }[]} list
 * @param {{ keepEmpty?: boolean }} [options] 송부용이면 ZIP 안의 빈 서류도 누락을 알릴 수 있게 남긴다.
 * @returns {Promise<{ path: string, name: string, bytes: Uint8Array, ext: string, src?: string }[]>}
 */
export async function unpackFiles(list, { keepEmpty = false } = {}) {
  const out = [];
  let budget = 64 * MiB, archives = 8;
  async function visit(path, bytes, depth, src) {
    if (!bytes?.length && !keepEmpty) return;
    if (extOf(path) === 'zip' && depth < 2 && archives-- > 0) {
      let parts = null;
      try {
        parts = await unzip(bytes, { maxEntries: 200, maxBytes: budget, want: (n) => !/(^|\/)(?:__MACOSX|\.DS_Store|\._|~\$)/.test(n) });
      } catch { /* 깨진 ZIP 은 파일 하나로 남긴다(합치지 못한 것으로 알린다) */ }
      if (parts?.size) {
        for (const [p, data] of parts) {
          budget -= data.byteLength;
          await visit(`${stemOf(path)}/${p}`, data, depth + 1, src);
        }
        return;
      }
    }
    out.push({ path, name: leaf(path), bytes, ext: extOf(path), ...(src ? { src } : {}) });
  }
  for (const f of list || []) if (f?.bytes) await visit(f.name || '첨부', asBytes(f.bytes), 0, f.src);
  return out;
}

/**
 * 두 묶음으로 가른다 — 같은 폴더·같은 이름(확장자만 다른) 파일은 한 서류로 본다(DOCX·PDF 짝).
 * @returns {Promise<{ opinion: object[], personal: object[], ignored: string[], rest: object[] }>} 서류마다 { name, files, pdf?, image?, word?, other? } — 합칠 때는 pdf → image → word(PDF 로 바꿔서) 차례.
 *   files 는 그 서류로 묶인 파일 모두(다른 회신에서 같은 이름으로 다시 받은 것도 — 합본은 앞의 것, 미리보기는 모두).
 *   rest 는 ignored 의 파일 그대로(미리보기의 '그 밖의 첨부')
 */
export async function sortFiles(person, files) {
  const topics = person.topics || [];
  const count = topics.length;
  const checks = Array.isArray(person.result?.checks) ? person.result.checks : [];
  const docs = new Map();
  for (const f of await unpack(person, files)) {
    const key = dirOf(f.path) + compact(stemOf(f.name));
    if (!docs.has(key)) docs.set(key, { name: f.name, files: [] });
    docs.get(key).files.push(f);
  }
  const opinion = [], personal = [], ignored = [], rest = [];
  const skip = (doc) => { ignored.push(...doc.files.map((f) => f.name)); rest.push(...doc.files); };
  for (const doc of docs.values()) {
    // 검사가 짚은 파일이면 그 자리, 아니면 이름으로.
    let place = null;
    for (const f of doc.files) {
      const slot = checks.findIndex((c) => c?.name && c.state !== 'missing' && c.name === docLabel(f.path));
      if (slot >= 0) { place = slot < count ? { bundle: 'opinion', topic: slot } : { bundle: 'personal', group: SLOT_GROUP[slot - count] }; break; }
    }
    place ||= doc.files.map((f) => placeOf(f.name, topics)).find(Boolean) || null;
    if (!place) { skip(doc); continue; }
    const pick = (test) => doc.files.find((f) => test(f.ext));
    const entry = {
      name: doc.name, place, files: doc.files,
      pdf: pick((e) => e === 'pdf'), image: pick((e) => IMAGE.has(e)), word: WORD.map((w) => pick((e) => e === w)).find(Boolean),
      number: Number(/자문\s*(\d+)/.exec(doc.name)?.[1]) || 0,
    };
    if (!entry.pdf && !entry.image && !entry.word) {
      // 서류인데 합칠 수 없는 형식(한글·엑셀 …)만 건너뛴 것으로 알린다. 보낸 HTML·글 파일 따위는 서류가 아니다.
      entry.other = doc.files.find((f) => OFFICE.has(f.ext));
      if (!entry.other) { skip(doc); continue; }
    }
    (place.bundle === 'opinion' ? opinion : personal).push(entry);
  }
  const by = (...keys) => (a, b) => {
    for (const k of keys) { const d = k(a) - k(b); if (d) return d; }
    return a.name.localeCompare(b.name, 'ko', { numeric: true });
  };
  opinion.sort(by((e) => (e.place.topic >= 0 ? e.place.topic : 999), (e) => e.number || 999));
  personal.sort(by((e) => e.place.group));
  return { opinion, personal, ignored, rest };
}

/** 바이트가 같은가 — 같은 파일을 다시 보낸 회신은 한 번만 보인다. */
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const distinct = (list) => list.filter((f, i) => !list.slice(0, i).some((g) => sameBytes(asBytes(g.bytes), asBytes(f.bytes))));

/**
 * 같은 이름의 판(여러 회신에서 같은 이름으로 받은 다른 파일 — 고쳐 다시 보낸 서명본 따위)을 늦게 받은 것부터. received(src) → { at, text } 는 그 회신의 받은 때.
 * 둘 이상이면 파일마다 한 줄(note)을 붙인다 — 서류 검사·합본은 이름으로 한 파일만 짚으므로 미리보기에서 다른 판을 놓치지 않게(astra 지적, 2026-12-18).
 */
export function newestFirst(list, received = () => null) {
  const at = (f) => Number(received(f.src)?.at) || 0;
  const sorted = [...list].sort((a, b) => at(b) - at(a));
  if (sorted.length < 2) return sorted;
  return sorted.map((f, i) => {
    const text = received(f.src)?.text || '';
    const line = (i === 0 ? `같은 이름의 파일을 회신 ${sorted.length}통에서 받았습니다 — 가장 늦게 받은 것` : '같은 이름으로 앞서 받은 것') + (text ? `(${text})` : '');
    return { ...f, note: f.note ? `${f.note} · ${line}` : line };
  });
}

/**
 * 자문 서류 줄의 파일 — 서류 검사가 남긴 이름(checks[].name, evidence.js docLabel 꼴)과 같은 파일을 위원의 회신 첨부(ZIP 안까지)에서 찾는다.
 * 한 파일이 여러 서류에 걸치면(신분증·통장 사본이 한 파일) 같은 파일이 나온다. Word 면 같은 폴더·같은 이름의 PDF 짝(통합본의 'Word + PDF')도 함께 — 미리보기는 PDF 로 보인다.
 * 여러 회신에서 같은 이름으로 받은 다른 파일이면 versions 에 모두(바이트가 같으면 하나) — 판마다 그 회신의 PDF 짝.
 * @returns {Promise<{ file: { path, name, bytes, ext, src? }, twin: object|null, versions: { file: object, twin: object|null }[] }|null>} file·twin 은 첫 판. 못 찾으면 null
 */
export async function fileOfRow(person, files, label) {
  if (!label) return null;
  const all = await unpack(person, files);
  const hits = distinct(all.filter((f) => docLabel(f.path) === label));
  if (!hits.length) return null;
  const twinOf = (file) => (WORD.includes(file.ext)
    ? all.find((f) => f !== file && f.ext === 'pdf' && f.src === file.src && dirOf(f.path) === dirOf(file.path) && compact(stemOf(f.name)) === compact(stemOf(file.name))) || null
    : null);
  const versions = hits.map((file) => ({ file, twin: twinOf(file) }));
  return { file: versions[0].file, twin: versions[0].twin, versions };
}

/**
 * 위원의 받은 서류 전체를 합본 차례로 — 합본 미리보기(consultview.js)가 쓴다. 파일을 만들지 않고 이 PC 의 Word 도 부르지 않는다.
 * 서류마다 한 파일(PDF 짝이 있으면 PDF, 다음 그림, 워드, 합칠 수 없는 형식), 묶음은 자문의견서(배정 건 차례) · 개인 서류(이력서 → 동의서 → 신분증 → 통장) ·
 * 그 밖의 첨부(이름으로 서류를 가리지 못한 것 — 미리보기가 볼 수 없는 형식이면 그렇다고 적는다).
 * 같은 서류를 다른 회신에서 같은 이름으로 다시 받았으면(바이트가 다르면) 그 판들도 그 자리에 늦게 받은 것부터 잇는다(newestFirst — received(src) → { at, text }).
 * 바이트가 같은 파일은 어디에 왔든(ZIP 안과 밖 — sortFiles 는 폴더가 다르면 다른 서류로 본다) 처음 한 번만.
 * @returns {Promise<{ groups: { label: string, files: { name: string, bytes: Uint8Array, path: string, note?: string }[] }[] }>}
 */
export async function previewGroups(person, files, { received } = {}) {
  const sorted = await sortFiles(person, files);
  const one = (e) => e.pdf || e.image || e.word || e.other;
  const versions = (e) => {
    const chosen = one(e);
    return newestFirst(distinct([chosen, ...(e.files || []).filter((f) => f !== chosen && f.ext === chosen.ext && f.src !== chosen.src)]), received);
  };
  const seen = [];
  const once = (f) => {
    if (seen.some((g) => sameBytes(asBytes(g.bytes), asBytes(f.bytes)))) return false;
    seen.push(f);
    return true;
  };
  const groups = [
    { label: '자문의견서', files: sorted.opinion.flatMap(versions).filter(once) },
    { label: '개인 서류', files: sorted.personal.flatMap(versions).filter(once) },
    { label: '그 밖의 첨부', files: sorted.rest.filter(once) },
  ];
  return { groups: groups.filter((g) => g.files.length) };
}

// 다리는 한 번에 40개까지 바꾼다(native/topdf.mjs).
const WORD_BATCH = 30;

/** 워드로만 온 서류 → PDF(이 PC 의 Word). 서류 → PDF 바이트. */
async function wordsToPdf(entries, deps) {
  const words = entries.filter((e) => !e.pdf && !e.image);
  const out = new Map();
  if (!words.length) return out;
  if (typeof deps.toPdf !== 'function') throw new Error('Word 로 온 서류를 PDF 로 바꿀 수 없습니다 — 로컬 다리 연결을 확인하세요');
  deps.progress?.(`Word 파일 ${words.length}개를 이 PC 의 Word 로 PDF 로 바꾸고 있습니다…`);
  for (let i = 0; i < words.length; i += WORD_BATCH) {
    const part = words.slice(i, i + WORD_BATCH);
    const made = await deps.toPdf(part.map((e) => ({ name: e.word.name, bytes: e.word.bytes })));
    if (!Array.isArray(made) || made.length !== part.length) throw new Error('Word 로 바꾼 PDF 의 수가 맞지 않습니다');
    part.forEach((e, j) => out.set(e, made[j]));
  }
  return out;
}

/** buildPdf 에 넣을 한 파일. */
const pdfInput = (e, pdfOf) => (pdfOf.has(e) ? { name: e.word.name.replace(/\.[^.]+$/, '.pdf'), bytes: pdfOf.get(e) } : { name: sourceOf(e).name, bytes: sourceOf(e).bytes });

/** 합본에 넣을 파일 — PDF 가 있으면 PDF(통합본의 'Word + PDF'), 다음은 그림, 워드는 PDF 로 바꿔서. */
const sourceOf = (e) => e.pdf || e.image || e.word;

/**
 * 위원 한 사람의 합본 두 개(있는 것만)를 PDF 로 만든다. 워드로만 온 서류는 두 묶음 것을 한 번에 PDF 로 바꾼다(Word 를 한 번만 띄운다).
 * @param {object} person consult.js consultPeople 의 한 사람(attachments · topics · result)
 * @param {{ messageId: string, attachmentId: string, bytes: Uint8Array }[]} files sync.files 의 것
 * @param {{ who: { name?: string, org?: string }, buildPdf: Function, toPdf?: (files: { name: string, bytes: Uint8Array }[]) => Promise<Uint8Array[]>, progress?: (text: string) => void }} deps
 * @returns {Promise<{ outputs: { kind: 'opinion'|'personal', name: string, bytes: Uint8Array, mime: string, parts: string[], converted: number }[], skipped: string[], ignored: string[] }>}
 */
export async function buildBundles(person, files, deps = {}) {
  if (typeof deps.buildPdf !== 'function') throw new Error('PDF 를 묶을 수 없습니다(패널 연결 확인)');
  const sorted = await sortFiles(person, files);
  const skipped = [];
  const bundles = ['opinion', 'personal'].map((kind) => ({ kind, entries: sorted[kind].filter((e) => {
    if (e.other) skipped.push(e.other.name);
    return !e.other;
  }) })).filter((b) => b.entries.length);
  const pdfOf = await wordsToPdf(bundles.flatMap((b) => b.entries), deps);
  const outputs = [];
  for (const { kind, entries } of bundles) {
    const name = bundleName(kind, deps.who || {});
    const list = entries.map((e) => pdfInput(e, pdfOf));
    const { bytes } = await deps.buildPdf(list, { title: name.replace(/\.pdf$/, '') });
    outputs.push({ kind, name, bytes, mime: PDF_MIME, parts: entries.map((e) => sourceOf(e).name), converted: entries.filter((e) => pdfOf.has(e)).length });
  }
  return { outputs, skipped, ignored: sorted.ignored };
}

/**
 * 여러 위원의 자문의견서를 PDF 한 파일로 — 자문 후 공문의 첨부(2026-12-17 사용자 지정: "공문을 자문 후로 작성하면 메일에서 받은 자문내역을 하나의 파일로 받아서 첨부하도록 해줘").
 * 위원 차례 → 배정 건 차례. 개인 서류(이력서·동의서·신분증·통장)는 의견서 파일에 넣지 않는다 — 공문은 결재선과 참조자가 함께 본다.
 * 같은 배정으로 메일을 여러 번 보냈으면 의견서가 든 첫 후보(늦게 보낸 것부터)만 쓴다.
 * deps.personal 이면(자문 전 공문이 없는 카드의 자문 후 공문 — 2026-12-19 사용자 지정: "자문전 공문이 없으면으면 수신받은 자문의견 및 개인정보를 공문에 함께 첨부해야 해.")
 * 위원들의 개인 서류도 위원 차례 → 이력서·동의서·신분증·통장 차례(위원별 합본 buildBundles 와 같다)로 PDF 한 파일(personal.bytes)로 따로 만든다. 위원마다 개인 서류가 든 첫 후보만 쓴다.
 * 의견서가 한 부도 없으면 둘 다 만들지 않는다(공문을 쓰지 않으니). Word 는 두 파일 것을 한 번에 바꾼다.
 * @param {{ address: string, order: number, sources: { id: string, person: object }[] }[]} people consultopinions.js opinionPeople 의 것
 * @param {{ filesOf: (id: string) => Promise<object[]>, buildPdf: Function, toPdf?: Function, progress?: Function, personal?: boolean|((order: number) => boolean) }} deps
 * @returns {Promise<{ bytes: Uint8Array|null, people: { address: string, count: number, total: number }[], skipped: string[],
 *   personal?: { bytes: Uint8Array|null, people: { address: string, count: number, missing: string[] }[], skipped: string[] } }>} count 는 넣은 의견서(개인 서류면 서류 파일 수), total 은 배정한 건,
 *   missing 은 빠진 개인 서류 이름(PERSONAL 차례)
 */
export async function mergeOpinions(people, deps) {
  if (typeof deps?.buildPdf !== 'function') throw new Error('PDF 를 묶을 수 없습니다(패널 연결 확인)');
  const all = [], out = [], skipped = [];
  const papersByAddress = new Map(), ownSkipped = [];
  deps.progress?.(deps.personal ? '메일로 받은 자문의견서와 개인 서류를 모으고 있습니다…' : '메일로 받은 자문의견서를 모으고 있습니다…');
  for (const p of people) {
    // 자문 전 공문이 없는 배정에서만 찾는다. 같은 주소의 다른 라운드에서 이미 찾았으면 한 번만 붙인다.
    const needsPapers = typeof deps.personal === 'function' ? deps.personal(p.order) : deps.personal;
    const collect = needsPapers && !papersByAddress.get(p.address)?.length;
    let entries = null, papers = null;
    let total = 0;
    for (const { id, person } of p.sources) {
      if (entries && (papers || !collect)) break;
      const sorted = await sortFiles(person, await deps.filesOf(id));
      total ||= person.topics.length;
      if (!entries) {
        skipped.push(...sorted.opinion.filter((e) => e.other).map((e) => e.other.name));
        const got = sorted.opinion.filter((e) => !e.other);
        if (got.length) { entries = got; total = person.topics.length; }
      }
      if (collect && !papers) {
        const got = sorted.personal.filter((e) => !e.other);
        ownSkipped.push(...sorted.personal.filter((e) => e.other).map((e) => e.other.name));
        if (got.length) papers = got;
      }
    }
    entries ||= [];
    all.push(...entries);
    out.push({ address: p.address, count: entries.length, total });
    if (collect) papersByAddress.set(p.address, papers || []);
  }
  const mine = [...papersByAddress.values()].flat();
  const own = [...papersByAddress].map(([address, papers]) => {
    const groups = new Set(papers.map((e) => e.place.group));
    return { address, count: papers.length, missing: PERSONAL.filter((_, i) => !groups.has(i)) };
  });
  const personal = (bytes) => (deps.personal ? { personal: { bytes, people: own, skipped: ownSkipped } } : {});
  if (!all.length) return { bytes: null, people: out, skipped, ...personal(null) };
  const pdfOf = await wordsToPdf([...all, ...mine], deps);
  deps.progress?.(`자문의견서 ${all.length}부를 한 파일로 합치고 있습니다…`);
  const { bytes } = await deps.buildPdf(all.map((e) => pdfInput(e, pdfOf)), { title: '전문가 자문의견서' });
  if (!mine.length) return { bytes, people: out, skipped, ...personal(null) };
  deps.progress?.(`개인 서류 ${mine.length}부를 한 파일로 합치고 있습니다…`);
  const made = await deps.buildPdf(mine.map((e) => pdfInput(e, pdfOf)), { title: '전문가 개인 서류' });
  return { bytes, people: out, skipped, ...personal(made.bytes) };
}
