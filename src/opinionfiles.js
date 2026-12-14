// 의견서 양식은 보고서의 부속 파일이다. 원본이 들어 있던 위치와 첨부 설정을 유지하고
// 모든 파일을 준비한 다음에만 카드의 파일 배열과 표시 목록을 함께 바꾼다.
import { baseName, MAX_FILES, opinionDisplayName, opinionFileKind } from './consult.js';
import { toBase64 } from './consultattach.js';
import { mimeOf, uniqueName } from './mailgrab.js';
import { unzipEntries } from './officetext.js';
import { buildZip } from './zip.js';
import { fromDataUrl } from '../doctext/core.js';

const folder = path => path.slice(0, path.lastIndexOf('/') + 1);
const lower = s => s.toLowerCase();
const bytesOf = (name, data) => {
  const type = /\.html?$/i.test(name) ? 'text/html' : mimeOf(name);
  return { name, type, size: data.length, dataUrl: 'data:' + type + ';base64,' + toBase64(data) };
};

// changes의 각 항목은 바꿀 줄(old), 새 양식(file), 들어갈 ZIP(zip), 모형에 남길 정보(meta).
// 새 양식 없이 old만 있으면 병합·삭제로 더 이상 쓰지 않는 자동 생성본이다.
async function applyChanges(work, changes) {
  const model = work.consult;
  let seq = model.seq;
  const sources = work.files || [];
  const replaced = new Map();
  const added = [];
  const archives = new Map();
  const next = new Map();
  const taken = new Set(sources.map(s => lower(s.name)));
  for (const change of changes) {
    const { old, file, zip, meta } = change;
    const source = old && sources.find(s => s.consult === 'works' && s.name === old.src);
    if (old && !source?.dataUrl) throw new Error('원본 파일을 다시 넣어 주세요. ' + old.src);
    if (old) replaced.set(old, null);
    const row = file && { ...(old || { key: 'f' + ++seq, tab: 'works', note: '' }), ...meta,
      name: file.name, size: file.data.length, work: '', path: '', src: '' };
    if (row && old) replaced.set(old, row);
    if (row && !old) added.push(row);
    if (old?.path || zip) {
      const src = old?.src || zip.src;
      if (!archives.has(src)) archives.set(src, []);
      archives.get(src).push({ old, file, row, dir: folder(old?.path || zip.path) });
    } else if (file) {
      if (source) taken.delete(lower(source.name));
      row.src = row.name = uniqueName(file.name, taken);
      const updated = { original: true, attachOnly: true, consult: 'works', ...source, ...bytesOf(row.name, file.data) };
      if (source) next.set(source, updated);
      else next.set(row, updated);
    } else if (source) next.set(source, null);
  }
  const rows = [...model.files.map(f => replaced.has(f) ? replaced.get(f) : f).filter(Boolean), ...added];
  if (rows.length > MAX_FILES) throw new Error('의견서를 포함한 자문 파일은 ' + MAX_FILES + '개까지입니다.');
  // ZIP 하나에 여러 양식이 있어도 한 번만 풀고, 건드리지 않은 보고서와 참고자료는 그대로 넣는다.
  let remaining = 200 * 1024 * 1024;
  for (const [src, edits] of archives) {
    const source = sources.find(s => s.consult === 'works' && s.name === src);
    if (!source?.dataUrl) throw new Error('원본 ZIP을 다시 넣어 주세요. ' + src);
    const entries = await unzipEntries(fromDataUrl(source.dataUrl), { maxBytes: remaining });
    for (const [path, bytes] of entries) {
      if (/(^|\/)\.\.(\/|$)|^[a-z]:|^\//i.test(path)) throw new Error('ZIP 안 파일 경로를 확인해 주세요. ' + path);
      remaining -= bytes.length;
    }
    for (const { old } of edits) {
      if (old && !entries.delete(old.path)) throw new Error('ZIP에서 양식을 찾지 못했습니다. ' + old.name);
    }
    const paths = new Set([...entries.keys()].map(lower));
    for (const { row, dir, file } of edits) {
      if (!file) continue;
      row.src = src;
      row.path = uniqueName(dir + file.name, paths);
      row.name = baseName(row.path);
      entries.set(row.path, file.data);
    }
    const zip = entries.size ? buildZip([...entries].map(([name, data]) => ({ name, data }))) : null;
    next.set(source, zip && { ...source, ...bytesOf(src, zip) });
  }
  const files = sources.map(s => next.has(s) ? next.get(s) : s).filter(Boolean);
  for (const row of added) if (next.has(row)) files.push(next.get(row));
  return { rows, files, seq };
}

/** 기존 양식은 같은 자리에 갱신한다. 새 양식은 본문과 같은 ZIP에, 개별 본문이면 낱개로 넣는다. */
export function syncOpinionFiles(work, jobs, { words, html } = {}, restoreKey) {
  const forms = work.consult.files.filter(f => f.tab === 'works' && !f.work && opinionFileKind(f.name));
  if (!jobs.length) return applyChanges(work, forms.filter(f => f.opinionFor).map(old => ({ old })));
  const unused = new Set(forms);
  const paired = jobs.flatMap(j => j.merged || [j]);
  const linked = new Set(paired.flatMap(p => [p.word, p.html]).filter(Boolean));
  const changes = [];
  const preserved = new Map();
  function put(id, file, old, zip) {
    unused.delete(old);
    // 교체한 파일은 문항을 고쳐도 덮어쓰지 않는다. 자동 복원은 선택한 한 줄만 적용한다.
    if (old?.custom && old.key !== restoreKey) {
      preserved.set(old.key, id);
      return;
    }
    changes.push({ old, file, zip: !old && zip, meta: { opinionFor: id, custom: '' } });
  }
  const sameZip = files => files[0]?.path && files.every(f => f.src === files[0].src) ? files[0] : null;
  for (const [i, job] of jobs.entries()) {
    const slot = forms.find(f => f.opinionFor === job.work.id);
    const zip = sameZip(job.files);
    const fallback = () => forms.find(f => unused.has(f) && !f.opinionFor && opinionFileKind(f.name) === 'word'
      && (zip ? f.src === zip.src : !f.path) && (f.name === words[i].name || (jobs.length === 1 && !/^\[자문\d+\]/.test(f.name))));
    const match = (job.merged || [job]).map(p => p.word).find(f => unused.has(f) && !f.opinionFor);
    const old = slot || match || fallback();
    put(job.work.id, words[i], old, zip);
  }
  const web = forms.filter(f => opinionFileKind(f.name) === 'html');
  const current = web.find(f => f.opinionFor) || web.find(f => linked.has(f)) || web[0];
  put('all', html, current, sameZip(jobs.flatMap(j => j.files)));
  // 병합 전의 짝과 사라진 건의 자동 첨부만 정리한다. 별도 참고용으로 올린 파일은 남긴다.
  for (const old of unused) if (old.opinionFor || (linked.has(old) && !old.custom)) changes.push({ old });
  return applyChanges(work, changes).then(result => {
    result.rows = result.rows.map(f => preserved.has(f.key) ? { ...f, opinionFor: preserved.get(f.key) } : f);
    return result;
  });
}

/** 파일 교체는 첨부만 바꾼다. 원래 이름을 유지해 보고서와의 대응과 공문 분류가 바뀌지 않는다. */
export async function replaceOpinionFile(work, row, replacement) {
  const kind = opinionFileKind(row.name);
  if (row.tab !== 'works' || !kind || !(kind === 'word' ? /\.docx$/i : /\.html?$/i).test(replacement.name)) {
    throw new Error('같은 형식의 의견서 파일을 선택해 주세요.');
  }
  const data = new Uint8Array(await replacement.arrayBuffer());
  if (!data.length) throw new Error('빈 파일은 사용할 수 없습니다.');
  return applyChanges(work, [{ old: row, file: { name: opinionDisplayName(row.name), data }, meta: { custom: baseName(replacement.name) } }]);
}
