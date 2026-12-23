// 자문 품의의 본문과 파일첨부는 같은 목록을 쓴다. 위원 배정이나 건 병합은 문서 수를 바꾸지 않는다.
import { archiveAliases, baseName, isWebFile, junkEntry, looksLikeForm, MAX_FILES, opinionDisplayName, opinionFileKind, stem } from './consult.js';
import { cleanName, mimeOf, uniqueName } from './mailgrab.js';
import { INFLATE_MAX, unzipEntries, zipList } from './officetext.js';
import { buildZip, crc32 } from './zip.js';
import { fromDataUrl } from '../doctext/core.js';

const enabled = (f) => f.consult === 'works' && !f.hold;
const archive = (name) => /\.(?:zip|7z|rar|alz|egg|tar|gz)$/i.test(name);
const isZip = (source) => /\.zip$/i.test(source.name) || /^application\/(?:x-)?zip(?:-compressed)?(?:;|$)/i.test(source.type);
const MAX_BYTES = 200 * 1024 * 1024; // 의견서 일괄 ZIP과 같은 한도

function category(file, name) {
  if (!name || archive(name) || junkEntry(file.path || file.src)) return '';
  const form = opinionFileKind(name);
  if (form) return form === 'html' ? 'html' : 'opinion';
  const title = stem(name).normalize('NFC').replace(/[\s_-]/g, '');
  if (/의뢰서|요청서|이력서|명단|동의서|신분증|통장|자문(?:비|료)(?:지급|산정|청구)|지급서류/.test(title)) return '';
  if (/안내문|작성(?:지침|요령|방법|안내)|요청경위|참고자료|^readme$/i.test(title)) return '';
  if (/의견서|(?:자문|작성)(?:양식|서식)|자문평가설문지|reviewform/i.test(title)) return isWebFile(name) ? 'html' : 'opinion';
  return file.work && !looksLikeForm(name) ? 'report' : '';
}

/** 파일을 열기 전의 첨부 목록. entries에는 원본을 다시 찾을 이름과 경로만 남긴다. */
export function consultAttachments(model, sources = []) {
  return groupConsultAttachments(consultAttachmentEntries(model, sources));
}

// 통합 HTML은 해당 카드에 개별 양식이 없을 때만 쓴다. 여러 카드를 묶을 때도 이 판단은 카드마다 한다.
export function consultAttachmentEntries(model, sources = []) {
  // 같은 ZIP을 다른 이름이나 MIME 형식으로 넣어도 같은 항목은 한 번만. 이름·크기가 같은 다른 파일은 유지한다.
  const available = new Map();
  const seen = new Map();
  const aliases = archiveAliases(sources);
  for (const source of sources.filter(enabled)) {
    const key = aliases.get(source.name) || source.name;
    if (!seen.has(key)) seen.set(key, new Set());
    available.set(source.name, { source, members: seen.get(key) });
  }
  const groups = { report: [], opinion: [], html: [] };
  for (const file of model?.files || []) {
    const { src, path = '' } = file;
    const { source, members } = available.get(src) || {};
    if (file.tab !== 'works' || !source || (!path && isZip(source))) continue;
    const name = baseName(path || src);
    const kind = category(file, name);
    if (!kind) continue;
    const member = path || source.from || name;
    if (members.has(member)) continue;
    members.add(member);
    groups[kind].push({ src, path, name });
  }
  return { report: groups.report, opinion: groups.opinion.length ? groups.opinion : groups.html };
}

export function groupConsultAttachments({ report, opinion }) {
  const group = (label, entries) => ({
    label, files: [...new Set(entries.map((e) => e.src))], count: entries.length, original: true, entries,
  });
  return [
    group('자문 대상 보고서', report),
    group('자문의견서', opinion),
  ].filter((g) => g.count);
}

/** 첨부 바이트를 32KB씩 바꾼다. */
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const fileName = (name) => cleanName(baseName(name)).replace(/[\u202a-\u202e\u2066-\u2069]/g, '').replace(/[. ]+$/, '');
function safeName(name, taken) {
  const clean = fileName(name);
  if (!clean || archive(clean)) throw new Error('공문에 넣을 문서의 이름을 확인해 주세요.');
  return uniqueName(clean, taken);
}

/** 선택한 경로만 원본별로 한 번씩 꺼낸다. 실패하더라도 원본 ZIP 전체를 공문에 올리지 않는다. */
export async function packConsultAttachments(groups, sources = []) {
  if (!groups.length) return [];
  const bySource = new Map();
  for (const { entries } of groups) for (const entry of entries) {
    if (!bySource.has(entry.src)) bySource.set(entry.src, []);
    bySource.get(entry.src).push(entry);
  }
  const contents = new Map();
  let remaining = MAX_BYTES;
  for (const [src, entries] of bySource) {
    const source = sources.find((f) => enabled(f) && f.name === src);
    if (!source?.dataUrl) throw new Error(`공문에 첨부할 원본 파일을 다시 넣어 주세요. ${src}`);
    const bytes = fromDataUrl(source.dataUrl);
    const paths = new Set(entries.map((e) => e.path).filter(Boolean));
    const selected = paths.size || isZip(source) ? await unzipEntries(bytes, { want: (path) => paths.has(path), maxBytes: remaining }) : null;
    for (const entry of entries) {
      const data = selected ? selected.get(entry.path) : bytes;
      if (!data?.length) throw new Error(`공문에 첨부할 파일이 없거나 비어 있습니다. ${entry.name}`);
      remaining -= data.length;
      if (remaining < 0) throw new Error('공문에 첨부할 자문 문서의 크기가 200MB를 넘습니다.');
      contents.set(entry, data);
    }
  }
  return groups.map(({ label, entries }) => {
    const taken = new Set();
    const files = entries.map((e) => ({ name: safeName(e.name, taken), data: contents.get(e) }));
    const { name, data } = files.length === 1 ? files[0] : { name: `${label}.zip`, data: buildZip(files) };
    return { name, type: mimeOf(name) || 'application/octet-stream', base64: toBase64(data) };
  });
}

const mailFile = (name, type, data) => ({ name, type, size: data.length, dataUrl: 'data:' + type + ';base64,' + toBase64(data) });

const pdfKey = name => baseName(name).normalize('NFC').toLowerCase();
const pdfHeader = data => String.fromCharCode(...data.subarray(0, 5)) === '%PDF-';
const PDF_TOTAL_MAX = 25 * 1024 * 1024;

/** 원본을 보존하고 메일 전용 PDF만 준비한다. 같은 이름이 여러 폴더나 ZIP에 있으면 임의로 고르지 않는다. */
export async function prepareMailPdfs(extras, files) {
  const selected = new Map();
  let total = 0;
  for (const file of files) {
    const key = pdfKey(file.name);
    if (!key.endsWith('.pdf') || !file.size) throw new Error('비어 있지 않은 PDF 파일을 선택해 주세요. ' + file.name);
    if (selected.has(key)) throw new Error('같은 이름의 경량 PDF를 두 번 선택했습니다. ' + file.name);
    total += file.size;
    if (total > PDF_TOTAL_MAX || selected.size >= MAX_FILES) throw new Error('경량 PDF는 합계 25MB, ' + MAX_FILES + '개까지 선택해 주세요.');
    selected.set(key, file);
  }
  if (!selected.size) throw new Error('경량 PDF를 선택해 주세요.');

  // ZIP 전체가 아닌 해당 PDF의 크기와 CRC를 기록한다. 나중에 의견서만 수정해도 그대로 쓸 수 있다.
  const matches = new Map();
  let remaining = INFLATE_MAX;
  for (const source of extras) {
    const zip = isZip(source);
    if (!zip && !selected.has(pdfKey(source.name))) continue;
    const bytes = fromDataUrl(source.dataUrl);
    const entries = zip ? await unzipEntries(bytes, {
      want: path => !junkEntry(path) && selected.has(pdfKey(path)), maxBytes: remaining,
    }) : [['', bytes]];
    for (const [path, data] of entries) {
      const key = pdfKey(path || source.name);
      if (matches.has(key)) throw new Error('메일 첨부에 같은 이름의 원본 PDF가 여러 개 있습니다. ' + selected.get(key).name);
      remaining -= data.length;
      if (remaining < 0) throw new Error('선택한 원본 PDF의 크기가 너무 큽니다.');
      if (!pdfHeader(data)) throw new Error('원본 PDF 형식을 확인해 주세요. ' + key);
      matches.set(key, { source: source.name, path, originalSize: data.length, originalCrc: crc32(data) });
    }
  }
  const result = new Map();
  for (const [key, file] of selected) {
    const match = matches.get(key);
    if (!match) throw new Error('메일 첨부에 이름이 일치하는 원본 PDF가 없습니다. ' + file.name);
    const data = new Uint8Array(await file.arrayBuffer());
    if (!pdfHeader(data) || data.length !== file.size) throw new Error('PDF 형식을 확인해 주세요. ' + file.name);
    const { source, ...original } = match;
    if (data.length >= original.originalSize) throw new Error('원본보다 작은 PDF를 선택해 주세요. ' + file.name);
    if (!result.has(source)) result.set(source, []);
    result.get(source).push({ ...original, size: data.length, dataUrl: 'data:application/pdf;base64,' + toBase64(data) });
  }
  return result;
}

// entries는 발송을 위해 방금 푼 사본이다. 경로나 원본이 바뀌면 이전 경량본으로 발송하지 않는다.
function applyMailPdfs(file, entries) {
  for (const pdf of file.mailPdfs || []) {
    const original = entries.get(pdf.path);
    const error = new Error('경량 PDF와 원본을 확인해 주세요. 원본을 사용하거나 경량 PDF를 다시 선택해 주세요. ' + (pdf.path || file.name));
    if (!original || !/\.pdf$/i.test(pdf.path || file.name) || original.length !== pdf.originalSize || crc32(original) !== pdf.originalCrc) throw error;
    let data;
    try { data = fromDataUrl(pdf.dataUrl); } catch { throw error; }
    if (!pdfHeader(data) || data.length !== pdf.size || data.length >= original.length) throw error;
    entries.set(pdf.path, data);
  }
}

/** 메일 첨부로 선택한 원본만 본다. 웹 파일 분리와 경량 PDF 적용이 필요할 때만 ZIP을 푼다. */
export function separateMailWebFiles(extras = [], model) {
  // 기존 카드의 원본 경로는 유지하고, 실제 메일에는 새 이름으로 첨부한다.
  if (extras.some((f) => opinionDisplayName(f.name) !== f.name)) {
    const taken = new Set(extras.filter((f) => opinionDisplayName(f.name) === f.name).map((f) => f.name.toLowerCase()));
    extras = extras.map((f) => opinionDisplayName(f.name) === f.name ? f : { ...f, name: uniqueName(opinionDisplayName(f.name), taken) });
  }
  const rows = model?.files || [];
  const archives = new Map();
  for (const file of extras.filter(isZip)) {
    const paths = rows.filter((r) => r.src === file.name && r.path).map((r) => r.path);
    const isWebPath = (path) => isWebFile(path) && !junkEntry(path);
    let web = paths.filter(isWebPath);
    // 초안의 목록이 없거나 표시 한도에서 잘려서 웹 파일을 찾지 못했다면 ZIP의 목록을 읽는다.
    if (!web.length && (!paths.length || rows.length >= MAX_FILES)) {
      try {
        web = zipList(fromDataUrl(file.dataUrl)).map((e) => e.name).filter(isWebPath);
      } catch {
        // 목록을 읽을 수 없고 HTML이 있는지 알 수 없는 원본은 기존처럼 그대로 둔다.
      }
    }
    if (web.length || file.mailPdfs?.length) archives.set(file, web);
  }
  return archives.size || extras.some(f => f.mailPdfs?.length) ? splitMailArchives(extras, archives) : extras;
}

async function splitMailArchives(extras, archives) {
  const taken = new Set(extras.map((f) => f.name.toLowerCase()));
  const seen = new Map();
  function duplicate(file) {
    const key = file.name.toLowerCase();
    const data = file.dataUrl.slice(file.dataUrl.indexOf(',') + 1);
    if (!seen.has(key)) seen.set(key, new Set());
    if (seen.get(key).has(data)) return true;
    seen.get(key).add(data);
    return false;
  }
  // 직접 첨부한 파일이 먼저 이름을 쓴다. 내용이 다른 동명 웹 파일은 둘 다 남긴다.
  const files = extras.filter((f) => !isWebFile(f.name) || !duplicate(f));
  const result = [];
  let remaining = INFLATE_MAX;
  for (const file of files) {
    if (!archives.has(file)) {
      if (file.mailPdfs?.length) {
        const entries = new Map([['', fromDataUrl(file.dataUrl)]]);
        applyMailPdfs(file, entries);
        result.push(mailFile(file.name, 'application/pdf', entries.get('')));
      } else result.push(file);
      continue;
    }
    const entries = await unzipEntries(fromDataUrl(file.dataUrl), { want: (p) => !junkEntry(p), maxBytes: remaining });
    for (const data of entries.values()) remaining -= data.length;
    if (remaining < 0) throw new Error('메일에 첨부할 ZIP을 푼 크기가 너무 큽니다.');
    applyMailPdfs(file, entries);
    for (const path of archives.get(file)) {
      if (!entries.get(path)?.length) throw new Error('메일에 첨부할 웹 파일이 없거나 비어 있습니다. ' + path);
    }
    const rest = [], web = [];
    for (const [name, data] of entries) {
      if (isWebFile(name)) {
        const form = mailFile(opinionDisplayName(fileName(name)), 'text/html', data);
        if (!duplicate(form)) web.push({ ...form, name: uniqueName(form.name, taken) });
      } else {
        if (/(^|\/)\.\.(\/|$)|^[a-z]:/i.test(name)) throw new Error('ZIP 안 파일 경로를 확인해 주세요. ' + name);
        rest.push({ name, data });
      }
    }
    // 같은 자문을 이어 보낼 때 다시 묶은 시각만 달라져 첨부 내용이 바뀌지 않게 한다.
    if (rest.length) result.push({ ...mailFile(file.name, 'application/zip', buildZip(rest, { date: new Date(1980, 0, 1) })), paths: rest.map((e) => e.name) });
    result.push(...web);
  }
  return result;
}

// 파일명이 같은 의견서도 내용이 바뀌면 구분한다. 첨부 순서와 data URL의 MIME 표기는 무관하다.
export function mailAttachmentKey(fixed, extras) {
  const rows = fixed.map(f => [f.name, f.size]);
  for (const file of extras) {
    const bytes = fromDataUrl(file.dataUrl);
    rows.push([file.name, bytes.length, crc32(bytes)]);
  }
  return JSON.stringify(rows.sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}
