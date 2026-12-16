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
  const out = [];
  let budget = 64 * MiB, archives = 8;
  async function visit(path, bytes, depth) {
    if (!bytes?.length) return;
    if (extOf(path) === 'zip' && depth < 2 && archives-- > 0) {
      let parts = null;
      try {
        parts = await unzip(bytes, { maxEntries: 200, maxBytes: budget, want: (n) => !/(^|\/)(?:__MACOSX|\.DS_Store|\._|~\$)/.test(n) });
      } catch { /* 깨진 ZIP 은 파일 하나로 남긴다(합치지 못한 것으로 알린다) */ }
      if (parts?.size) {
        for (const [p, data] of parts) {
          budget -= data.byteLength;
          await visit(`${stemOf(path)}/${p}`, data, depth + 1);
        }
        return;
      }
    }
    out.push({ path, name: leaf(path), bytes, ext: extOf(path) });
  }
  for (const a of person.attachments || []) {
    const raw = files.find((f) => f.messageId === a.messageId && f.attachmentId === a.id)?.bytes;
    if (raw) await visit(a.name || '첨부', asBytes(raw), 0);
  }
  return out;
}

/**
 * 두 묶음으로 가른다 — 같은 폴더·같은 이름(확장자만 다른) 파일은 한 서류로 본다(DOCX·PDF 짝).
 * @returns {Promise<{ opinion: object[], personal: object[], ignored: string[] }>} 서류마다 { name, pdf?, image?, word?, other? } — 합칠 때는 pdf → image → word(PDF 로 바꿔서) 차례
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
  const opinion = [], personal = [], ignored = [];
  for (const doc of docs.values()) {
    // 검사가 짚은 파일이면 그 자리, 아니면 이름으로.
    let place = null;
    for (const f of doc.files) {
      const slot = checks.findIndex((c) => c?.name && c.state !== 'missing' && c.name === docLabel(f.path));
      if (slot >= 0) { place = slot < count ? { bundle: 'opinion', topic: slot } : { bundle: 'personal', group: SLOT_GROUP[slot - count] }; break; }
    }
    place ||= doc.files.map((f) => placeOf(f.name, topics)).find(Boolean) || null;
    if (!place) { ignored.push(...doc.files.map((f) => f.name)); continue; }
    const pick = (test) => doc.files.find((f) => test(f.ext));
    const entry = {
      name: doc.name, place,
      pdf: pick((e) => e === 'pdf'), image: pick((e) => IMAGE.has(e)), word: WORD.map((w) => pick((e) => e === w)).find(Boolean),
      number: Number(/자문\s*(\d+)/.exec(doc.name)?.[1]) || 0,
    };
    if (!entry.pdf && !entry.image && !entry.word) {
      // 서류인데 합칠 수 없는 형식(한글·엑셀 …)만 건너뛴 것으로 알린다. 보낸 HTML·글 파일 따위는 서류가 아니다.
      entry.other = doc.files.find((f) => OFFICE.has(f.ext));
      if (!entry.other) { ignored.push(...doc.files.map((f) => f.name)); continue; }
    }
    (place.bundle === 'opinion' ? opinion : personal).push(entry);
  }
  const by = (...keys) => (a, b) => {
    for (const k of keys) { const d = k(a) - k(b); if (d) return d; }
    return a.name.localeCompare(b.name, 'ko', { numeric: true });
  };
  opinion.sort(by((e) => (e.place.topic >= 0 ? e.place.topic : 999), (e) => e.number || 999));
  personal.sort(by((e) => e.place.group));
  return { opinion, personal, ignored };
}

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
  // 워드로만 온 서류 → PDF(이 PC 의 Word).
  const words = bundles.flatMap((b) => b.entries).filter((e) => !e.pdf && !e.image);
  const pdfOf = new Map();
  if (words.length) {
    if (typeof deps.toPdf !== 'function') throw new Error('Word 로 온 서류를 PDF 로 바꿀 수 없습니다 — 로컬 다리 연결을 확인하세요');
    deps.progress?.(`Word 파일 ${words.length}개를 이 PC 의 Word 로 PDF 로 바꾸고 있습니다…`);
    const made = await deps.toPdf(words.map((e) => ({ name: e.word.name, bytes: e.word.bytes })));
    if (!Array.isArray(made) || made.length !== words.length) throw new Error('Word 로 바꾼 PDF 의 수가 맞지 않습니다');
    words.forEach((e, i) => pdfOf.set(e, made[i]));
  }
  const outputs = [];
  for (const { kind, entries } of bundles) {
    const name = bundleName(kind, deps.who || {});
    const list = entries.map((e) => (pdfOf.has(e)
      ? { name: e.word.name.replace(/\.[^.]+$/, '.pdf'), bytes: pdfOf.get(e) }
      : { name: sourceOf(e).name, bytes: sourceOf(e).bytes }));
    const { bytes } = await deps.buildPdf(list, { title: name.replace(/\.pdf$/, '') });
    outputs.push({ kind, name, bytes, mime: PDF_MIME, parts: entries.map((e) => sourceOf(e).name), converted: entries.filter((e) => pdfOf.has(e)).length });
  }
  return { outputs, skipped, ignored: sorted.ignored };
}
