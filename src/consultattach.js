// 자문 품의의 본문과 파일첨부는 같은 목록을 쓴다. 위원 배정이나 건 병합은 문서 수를 바꾸지 않는다.
import { archiveAliases, baseName, isWebFile, junkEntry, looksLikeForm, MAX_FILES, opinionDisplayName, opinionFileKind, stem } from './consult.js';
import { cleanName, mimeOf, uniqueName } from './mailgrab.js';
import { INFLATE_MAX, unzipEntries, zipList } from './officetext.js';
import { buildZip } from './zip.js';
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
  const group = (label, entries) => ({
    label, files: [...new Set(entries.map((e) => e.src))], count: entries.length, original: true, entries,
  });
  return [
    group('자문 대상 보고서', groups.report),
    group('자문의견서', groups.opinion.length ? groups.opinion : groups.html),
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

/** 메일 첨부로 선택한 원본만 본다. 웹 파일이 없으면 기존처럼 동기 반환하고, 분리할 때만 ZIP을 푼다. */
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
    if (web.length) archives.set(file, web);
  }
  return archives.size ? splitMailArchives(extras, archives) : extras;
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
      result.push(file);
      continue;
    }
    const entries = await unzipEntries(fromDataUrl(file.dataUrl), { want: (p) => !junkEntry(p), maxBytes: remaining });
    for (const path of archives.get(file)) {
      if (!entries.get(path)?.length) throw new Error('메일에 첨부할 웹 파일이 없거나 비어 있습니다. ' + path);
    }
    const rest = [], web = [];
    for (const [name, data] of entries) {
      remaining -= data.length;
      if (remaining < 0) throw new Error('메일에 첨부할 ZIP을 푼 크기가 너무 큽니다.');
      if (isWebFile(name)) {
        const form = mailFile(opinionDisplayName(fileName(name)), 'text/html', data);
        if (!duplicate(form)) web.push({ ...form, name: uniqueName(form.name, taken) });
      } else {
        if (/(^|\/)\.\.(\/|$)|^[a-z]:/i.test(name)) throw new Error('ZIP 안 파일 경로를 확인해 주세요. ' + name);
        rest.push({ name, data });
      }
    }
    if (rest.length) result.push({ ...mailFile(file.name, 'application/zip', buildZip(rest)), paths: rest.map((e) => e.name) });
    result.push(...web);
  }
  return result;
}
