// 자문 파일 탭의 배포 단위는 자문위원 수와 관계없이 자문 건 하나다.
import { unzipEntries } from './officetext.js';
import { buildZip } from './zip.js';
import { firstPart, isOpinionWebFile, MAX_WORKS, OPINION_HTML_NAME } from './consult.js';
import { OPINION_LIMITS, blankOpinion, draftOpinion, locationLimit, opinionBytes, reportTypeOf, sourcesOf } from './opiniondraft.js';
import { isResponsePart, isReportPair } from './opinioncriteria.js';
import { structureProblem } from './opinionstructure.js';

const bodyName = /^\[자문(\d+)(?:-\d+)?\]\s*본문(?:\s*\d+)?\s*-\s*(.+)\.[^.]+$/i;
const wordName = /^\[자문(\d+)\]\s*자문\s*의견서\s*-\s*(.+)\.docx$/i;
const norm = s => String(s).normalize('NFC').replace(/\s/g, '').toLowerCase();

// 같은 ZIP 안이나 개별 업로드끼리만, 번호와 제목이 모두 맞는 양식만 쓴다.
function pairedFiles(body, rows) {
  const match = bodyName.exec(body.name);
  if (!match) return null;
  const siblings = rows.filter(f => !f.work && (body.path ? f.src === body.src : !f.path));
  const word = siblings.find(f => {
    const other = wordName.exec(f.name);
    return other && other[1] === match[1] && norm(other[2]) === norm(match[2]);
  });
  const html = siblings.find(f => isOpinionWebFile(f.name));
  return { word, html, number: Number(match[1]), label: match[2] };
}

/** 병합·제외·제목·요청 내용 변경은 해당 건만 다시 만든다. 자문료와 위원 배정은 문항에 영향을 주지 않는다. */
export function opinionJobs(m) {
  const rows = m.files.filter(f => f.tab === 'works');
  return m.works.map((work, i) => {
    const files = rows.filter(f => f.work === work.id);
    const key = JSON.stringify([work.report, work.topic, files.map(f => f.key)]);
    const opinion = work.opinion?.key === key ? work.opinion : null;
    // no — 이 건의 자문 번호(건 차례, "[자문4]"). 문서가 여럿이면 검토 위치·일괄 ZIP 의 본문이 "자문4-1" · "자문4-2".
    const job = { work, no: i + 1, files, key, opinion };
    if (isResponsePart(work, m.works)) job.responsePart = true;
    if (files.length === 1) return { ...job, ...pairedFiles(files[0], rows) };
    // 한 자문의 본문을 나눠 둔 것(본문 · 본문2 …)이면 첫 본문의 짝 양식을 그대로 쓴다(2026-12-15 "[자문] 본문2 이런식으로 두면 되잖아").
    const first = firstPart(m, work.id);
    const pair = first && pairedFiles(first, rows);
    if (pair?.word || pair?.html) return { ...job, ...pair };
    // 병합 전 각 본문의 양식은 교체 대상이지만 그중 하나의 문항을 전체에 적용하지 않는다.
    return { ...job, merged: files.map(f => pairedFiles(f, rows)).filter(Boolean) };
  });
}

export function formProblem(form, documentCount) {
  const valid = (s, field) => typeof s === 'string' && s.trim() && s.length <= OPINION_LIMITS[field];
  if (!valid(form?.title, 'title')) return '제목을 확인해 주세요.';
  if (!valid(form.scope, 'scope')) return '검토 범위를 확인해 주세요.';
  const problem = structureProblem(form);
  if (problem) return problem;
  // 메일에서 직접 연 통합 HTML에는 본문 목록이 없으므로 검토 위치의 문서 이름표로 구분한다.
  const count = documentCount ?? (form.areas.some(area => Array.isArray(area?.[1]) &&
    area[1].some(row => typeof row?.[0] === 'string' && sourcesOf(row[0]).length)) ? 2 : 1);
  const limit = locationLimit(count);
  let n = 0;
  for (const [i, area] of form.areas.entries()) {
    if (!Array.isArray(area) || !valid(area[0], 'area')) return (i + 1) + '번째 영역 이름을 확인해 주세요.';
    for (const pair of area[1]) {
      n++;
      if (!Array.isArray(pair) || typeof pair[0] !== 'string' || !pair[0].trim() || pair[0].length > limit) return n + '번 검토 위치를 확인해 주세요.';
      if (!valid(pair[1], 'question') || !/[?？]$/.test(pair[1].trim())) return n + '번 문항을 물음표로 끝나는 질문으로 적어 주세요.';
    }
  }
  return '';
}

// 원본 양식에서 이름·응답·서명·임의의 속성은 가져오지 않는다. HTML은 데이터만 JSON으로 읽고 실행하지 않는다.
function imported(data, title = data.title, documentCount) {
  const why = formProblem({ title, scope: data.scope, areas: data.areas }, documentCount);
  if (why) throw new Error(why);
  return {
    title, scope: data.scope, imo: data.imo === true || Array.isArray(data.decisions),
    ...(data.customized === true ? { customized: true } : {}),
    areas: data.areas.map(([area, questions]) => [area, questions.map(([loc, q]) => [loc, q])]),
  };
}

async function fromWord(job, sources, Parser) {
  const bytes = await opinionBytes(job.word, sources);
  const parts = await unzipEntries(bytes, { want: ['word/document.xml', 'word/comments.xml'], maxBytes: 5 * 1024 * 1024 });
  const xml = new TextDecoder().decode(parts.get('word/document.xml'));
  if (!xml || /<!DOCTYPE/i.test(xml)) throw new Error('Word 본문을 읽을 수 없습니다.');
  const doc = new Parser().parseFromString(xml, 'application/xml');
  const ns = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const nodes = (node, tag) => Array.from(node.getElementsByTagNameNS(ns, tag));
  // 검토 위치가 표와 절 등 두 곳이면 줄 바꿈도 위치의 일부다.
  const text = node => nodes(node, '*').map(t => {
    if (t.localName === 'br' || t.localName === 'cr') return '\n';
    if (t.localName === 'tab') return '\t';
    return t.localName === 't' ? t.textContent : '';
  }).join('').trim();
  // 검토 위치는 평가 표의 열(예전 양식)이나 문항에 단 메모(2026-12-15 부터 — word/comments.xml)에 있다.
  const memos = new Map();
  const notes = parts.get('word/comments.xml');
  if (notes) {
    const src = new TextDecoder().decode(notes);
    if (/<!DOCTYPE/i.test(src)) throw new Error('Word 메모를 읽을 수 없습니다.');
    for (const c of nodes(new Parser().parseFromString(src, 'application/xml'), 'comment')) {
      memos.set(c.getAttributeNS(ns, 'id'), nodes(c, 'p').map(text).join('\n').trim());
    }
  }
  const memo = cell => {
    const mark = nodes(cell, 'commentRangeStart')[0] || nodes(cell, 'commentReference')[0];
    return (mark && memos.get(mark.getAttributeNS(ns, 'id'))) || '';
  };
  const tables = nodes(doc, 'tbl');
  const rows = t => nodes(t, 'tr').map(row => nodes(row, 'tc').map(text));
  // 작성자 표와 끝의 집계·종합 의견·서명 표 사이에 영역별 평가 표가 있다.
  const summaryIndex = tables.length - 3;
  const summary = rows(tables[summaryIndex]);
  if (summary.length !== summaryIndex + 1) throw new Error('평가 영역과 집계표가 일치하지 않습니다.');
  const first = text(nodes(doc, 'p')[0]);
  const scope = first.split('\t').at(-1).replace(/^검토\s*범위\s*/, '').trim();
  const areas = tables.slice(1, summaryIndex).map((t, i) => {
    const area = summary[i + 1][0].replace(/^[가나다라마바사아자차카타파하]\.\s*/, '');
    const questions = nodes(t, 'tr').slice(1, -1).map(row => {
      const cells = nodes(row, 'tc');
      return cells.length === 7 || cells.length === 3 ? [memo(cells[1]), text(cells[1])] : [text(cells[1]), text(cells[2])];
    });
    return [area, questions];
  });
  const customized = nodes(doc, 'bookmarkStart').some(b => b.getAttributeNS(ns, 'name') === '_KROpinionCustom');
  return imported({ scope, areas, customized, imo: /INFDecision_|IMO 정보문서 제출 의견/.test(xml) }, blankOpinion(job.work).title, job.files.length);
}

function htmlForms(bytes) {
  const html = new TextDecoder().decode(bytes);
  const data = /<script\b[^>]*\bid=["']opinionForms["'][^>]*>([^<]*)<\/script>/i.exec(html)?.[1]
    || /^const forms=(\[.*\]);\s*$/m.exec(html)?.[1];
  return JSON.parse(data);
}

async function fromHtml(job, sources) {
  const form = htmlForms(await opinionBytes(job.html, sources))[job.number - 1];
  // 기존 IMO 양식은 제목을 줄여 적고 회기 번호는 머리말에 두었다.
  const session = job.label.match(/\b[A-Z]{2,6}\s+\d+\b/)?.[0];
  const sameSession = session && Array.isArray(form?.decisions) && norm(form.mast).includes(norm(session))
    && norm(job.label).startsWith(norm(form.title).replace(/자문$/, ''));
  if (!form || (!sameSession && ![form.title, form.filename?.replace(/^\[자문\d+\]\s*/, '')].some(s => s && norm(s) === norm(job.label)))) {
    throw new Error('통합본과 본문의 제목이 다릅니다.');
  }
  return imported(form, blankOpinion(job.work).title, job.files.length);
}

/** 짝이 맞는 양식을 먼저 가져온다. 실패하면 원문을 보내지 않고 기본 문항과 안내를 남긴다. */
export async function prepareOpinion(job, sources, { ask, mode = 'auto', reportType = 'auto',
  guidance, workGuidance, Parser = globalThis.DOMParser, progress, onSources } = {}) {
  const save = (form, origin, warning = '') => ({ key: job.key, form, origin, warning,
    ...(origin === 'Word 양식' || origin === '통합 양식' ? { importedAt: Date.now() } : { createdAt: Date.now() }) });
  const preset = warning => ({ ...save(blankOpinion(job.work, reportType, job), '기본 문항', warning),
    reportType: reportType === 'auto' && isReportPair(job.files) ? 'report' : reportTypeOf(job.work, reportType, '', job.responsePart) });
  if (mode === 'auto' && (job.word || job.html)) {
    if (job.word) {
      try { return save(await fromWord(job, sources, Parser), 'Word 양식'); } catch { /* 통합본도 확인한다. */ }
    }
    if (job.html) {
      try { return save(await fromHtml(job, sources), '통합 양식'); } catch { /* 형식이 다르면 기본 문항을 쓴다. */ }
    }
    return preset('기존 양식을 읽지 못했습니다. 문항을 수정하거나 본문으로 다시 만들어 주세요.');
  }
  if (mode === 'manual') return preset();
  const { form, warning, generated, reason, reportType: applied } = await draftOpinion({
    work: job.work, no: job.no, files: job.files, sources, ask, reportType, guidance, workGuidance,
    responsePart: job.responsePart, progress, onSources });
  // 건 하나만 만들 때(건 줄의 아이콘)는 아직 문항이 없는 건도 redo 로 온다 — 기본 문항으로 덮지 않고 그대로 둔다.
  if (mode === 'redo' && !generated) throw new Error((job.opinion ? '본문을 다시 읽지 못해 기존 문항을 유지했습니다. ' : '본문을 읽지 못해 문항을 만들지 않았습니다. ') + reason);
  return { ...save(form, generated ? '본문 검토' : '기본 문항', warning), reportType: applied };
}

const safe = s => String(s).replace(/[<>:"/\\|?*\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, '_').trim().replace(/[. ]+$/, '') || '자문';
const wordFile = (form, n) => '[자문' + n + '] 자문의견서 - ' + safe(form.title) + '.docx';
const MAX_BYTES = 200 * 1024 * 1024;

// 비동기로 양식을 읽는 사이에 문항이 바뀌어도 DOCX와 HTML은 같은 내용으로 만든다.
function checkedForms(jobs, index = null) {
  if (!jobs.length || jobs.length > MAX_WORKS) throw new Error('자문 건수를 확인해 주세요.');
  const forms = structuredClone(jobs.map(job => job.opinion?.form));
  for (const [i, form] of forms.entries()) {
    if (index !== null && i !== index) continue;
    const error = formProblem(form, jobs[i].files?.length);
    if (error) throw new Error('[자문' + (i + 1) + '] ' + error);
  }
  return forms;
}

async function opinionWriter() {
  const { loadWordBase, opinionWord } = await import('./opinionword.js');
  const base = await loadWordBase();
  return {
    word: (form, n) => opinionWord(base, form, n),
    async html(forms) {
      const { opinionHtml } = await import('./opinionhtml.js');
      return new TextEncoder().encode(await opinionHtml(forms, base));
    },
  };
}

async function wordEntry(word, form, number) {
  const doc = await word(form, number);
  return { name: wordFile(form, number), data: new Uint8Array(await doc.arrayBuffer()) };
}

/** 첨부용 건별 DOCX와 통합 HTML을 내려받지 않고 바이트로 만든다. */
export async function buildOpinionFiles(jobs) {
  const forms = checkedForms(jobs);
  const writer = await opinionWriter();
  const words = [];
  for (const [i, form] of forms.entries()) words.push(await wordEntry(writer.word, form, i + 1));
  return { words, html: { name: OPINION_HTML_NAME, data: await writer.html(forms) } };
}

/** 본문은 사용자가 배정한 항목만. 고정 첨부·자문위원 명단·이전 의견서가 든 원본 ZIP 통째로는 담지 않는다. */
export async function opinionPackage(jobs, sources, { forms, word, html, bodies }) {
  const entries = [];
  let total = 0;
  for (const [i, { files }] of jobs.entries()) {
    if (bodies) {
      for (const [j, f] of files.entries()) {
        if (total + f.size > MAX_BYTES) throw new Error('본문이 200MB를 넘습니다. 본문 포함을 해제하고 양식만 저장해 주세요.');
        const bytes = await opinionBytes(f, sources);
        total += bytes.length;
        // 문서가 여럿이면 "[자문4-1] 본문 - 제목" · "[자문4-2] 본문 - 제목" — 의견서의 검토 위치(자문4-1 …)와 같은 이름표(2026-12-15).
        const tag = files.length > 1 ? (i + 1) + '-' + (j + 1) : String(i + 1);
        const title = files.length > 1 ? f.name.replace(/^\[자문\d+(?:-\d+)?\]\s*본문(?:\s*\d+)?\s*-\s*/, '').replace(/\.[^.]+$/, '') : forms[i].title;
        const ext = /\.[^.]+$/.exec(f.name)?.[0] || '';
        entries.push({ name: '[자문' + tag + '] 본문 - ' + safe(title + ext), data: bytes });
      }
    }
    entries.push(await wordEntry(word, forms[i], i + 1));
  }
  entries.push({ name: OPINION_HTML_NAME, data: html });
  return new Blob([buildZip(entries)], { type: 'application/zip' });
}

// 새 탭으로는 검토 문항만 한 번 넘긴다. 패널을 닫아도 계속 쓸 수 있다.
async function openForms(forms) {
  const key = 'opinion-' + crypto.randomUUID();
  await chrome.storage.session.set({ [key]: forms });
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL('opinion.html') + '#' + key });
  } catch (err) {
    await chrome.storage.session.remove(key);
    throw err;
  }
}

/** 메일 첨부는 HTML 원본을 실행하지 않고 검증한 문항만 확장 자체 작성 화면에 표시한다. */
export async function openOpinionAttachment(file) {
  const { fromDataUrl } = await import('../doctext/core.js');
  let forms;
  try {
    const data = htmlForms(fromDataUrl(file.dataUrl));
    if (!Array.isArray(data) || !data.length || data.length > MAX_WORKS) throw new Error();
    forms = data.map(form => imported(form));
  } catch {
    throw new Error('첨부에서 자문의견서 문항을 읽지 못했습니다. 통합 HTML 양식인지 확인해 주세요.');
  }
  return openForms(forms);
}

export async function exportOpinion({ format, jobs, sources, bodies, index, download }) {
  const forms = checkedForms(jobs, format === 'word' ? index : null);
  if (format === 'web') return openForms(forms);
  const writer = await opinionWriter();
  if (format === 'word') return download(await writer.word(forms[index], index + 1), wordFile(forms[index], index + 1));
  const html = await writer.html(forms);
  if (format === 'html') return download(new Blob([html], { type: 'text/html;charset=utf-8' }), OPINION_HTML_NAME);
  const zip = await opinionPackage(jobs, sources, { forms, word: writer.word, html, bodies });
  return download(zip, (bodies ? '자문자료 및 ' : '') + '자문의견서 ' + forms.length + '건.zip');
}
