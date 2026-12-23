// 자문 건 한 개의 본문만 읽어 25문항을 만든다. 자문위원 명단·답변·서명은 읽기 입력에 넣지 않는다.
// 제목과 배점은 화면이 정한다. Claude는 문서 종류·범위와 검토 위치·질문만 돌려준다(references/input.yaml).
import { officeText, officeKind, unzipEntries } from './officetext.js';
import { tuneOf } from './tasktune.js';
import { areasOf, kindOf, REPORT_TYPES, commonQuestion, generalQuestion, wholeReportQuestion,
  isReportPair, pairedReportAreas, chargeTest, questionKind } from './opinioncriteria.js';
import { verifiedFooters, pairReferences } from './opinionpair.js';
import { checkImoAnchor } from './opinionimo.js';
import { checkAnchor, printedPages, printedLocation, printedSpans } from './opinionanchors.js';
import { questionRow, standardLayout } from './opinionstructure.js';

export const OPINION_LIMITS = Object.freeze({ title: 72, scope: 34, area: 22, location: 16, question: 61 });
export const OPINION_GUIDANCE_LIMIT = 2000;
export const limitOpinionGuidance = text => typeof text === 'string' ? text.slice(0, OPINION_GUIDANCE_LIMIT) : '';
export const locationLimit = count => count >= 2 ? 36 : OPINION_LIMITS.location;
const INPUT_MAX = tuneOf('consultOpinion').inputMax;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const short = (s, n) => s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…';

function titleOf(work) {
  const name = clean(work?.report).replace(/^(?:\[\s*자문\s*\d+\s*(?:-\s*\d+\s*)?\]\s*)?(?:본문\s*(?:\d+\s*)?[-–—_:：]\s*)?/, '')
    .replace(/\.(?:pdf|docx|hwpx|pptx|xlsx|txt|md)$/i, '').trim();
  return short(name || clean(work?.topic) || '자문 대상 문서', OPINION_LIMITS.title);
}

// 유형을 선택한 경우 제목이나 본문의 인용 문구가 그 선택을 바꾸지 않는다.
const explicit = kind => Object.hasOwn(REPORT_TYPES, kind) && kind !== 'auto';
export function reportTypeOf(work, selected, body = '', responsePart = false) {
  if (explicit(selected)) return selected;
  if (responsePart) return 'guide';
  const named = kindOf(titleOf(work) + ' ' + clean(work?.topic));
  return named === 'other' ? kindOf(body.slice(0, 1500)) : named;
}

function basic(work, body, kind, responsePart) {
  return {
    title: titleOf(work), scope: short(clean(work?.topic) || scopeOf(body), OPINION_LIMITS.scope),
    areas: areasOf(kind, responsePart), imo: kind === 'imo',
  };
}

function scopeOf(body) {
  const chapters = [...new Set(Array.from(body.matchAll(/^제\s*(\d+)\s*장/gm), (m) => +m[1]))];
  const annexes = [...new Set(Array.from(body.matchAll(/^부록\s*([A-Z])/gm), (m) => m[1]))];
  if (!chapters.length || !chapters.every((n, i) => n === chapters[0] + i)) return '본문 전체';
  const span = chapters.length === 1 ? chapters[0] : chapters[0] + '~' + chapters.at(-1);
  return '제' + span + '장' + (annexes.length ? ' 및 부록 ' + annexes.join('·') : '');
}

/** 새 양식은 매번 독립적인 배열을 갖는다. */
export function blankOpinion(work, reportType = 'auto', job = {}) {
  if ((!explicit(reportType) || reportType === 'report') && isReportPair(job.files)) {
    return pairedOpinion(work, job.files, job.no);
  }
  const form = basic(work, '', reportTypeOf(work, reportType, '', job.responsePart), job.responsePart);
  for (const [, rows] of form.areas) {
    for (const [i, row] of rows.entries()) {
      if (generalQuestion(row[1])) row[0] = '보고서 전체';
      else if (job.files?.length === 2) row[0] = short(docTag(job.no, i - 2, 2) + ' ' + row[0], OPINION_LIMITS.location);
    }
  }
  return setReportScopes(form, job.files?.length, job.no);
}

/** 원본 또는 ZIP 내부의 정확한 경로에 대응하는 파일만 꺼낸다. */
export async function opinionBytes(file, sources) {
  const src = sources.find((s) => s.consult === 'works' && s.name === file.src);
  if ((file.tab && file.tab !== 'works') || !src?.dataUrl) throw new Error('원본 파일을 다시 넣어 주세요');
  const { fromDataUrl } = await import('../doctext/core.js');
  let bytes = fromDataUrl(src.dataUrl);
  if (file.path) {
    const group = await unzipEntries(bytes, { want: (name) => name === file.path, maxBytes: 200 * 1024 * 1024 });
    bytes = group.get(file.path);
  }
  if (!bytes?.length) throw new Error('파일이 없거나 비어 있습니다');
  return bytes;
}

// PDF는 파일 크기와 관계없이 글자 층부터 본다. 그림·스캔은 첨부 용량 안에서만 원본으로 읽힌다.
const imageTypes = { jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', png: 'image/png', gif: 'image/gif' };
async function material(file, sources, pdf, views) {
  const bytes = await opinionBytes(file, sources);
  const { name } = file;
  if (officeKind(name)) return officeText(bytes, name, { max: 500_000, headers: false });
  if (/\.(txt|md|markdown|csv)$/i.test(name)) {
    const decoded = new TextDecoder().decode(bytes);
    return { text: decoded.includes('�') ? new TextDecoder('euc-kr').decode(bytes) : decoded };
  }
  const isPdf = /\.pdf$/i.test(name);
  const ext = name.split('.').pop().toLowerCase();
  const type = isPdf ? 'application/pdf' : Object.hasOwn(imageTypes, ext) && imageTypes[ext];
  if (!type) throw new Error('PDF·DOCX·HWPX·PPTX·XLSX·텍스트 또는 그림으로 넣어 주세요');
  if (isPdf) {
    const { usable } = await import('../doctext/core.js');
    const read = pdf || (await import('../doctext/browser.js')).pdfAllText;
    const footers = await verifiedFooters(bytes);
    const { pages, total } = await read(bytes);
    if (usable(pages.join(''))) {
      const text = pages.map((p, i) => {
        const n = footers?.length === total && footers[i];
        const footer = n && !/^[ \t]*-\s*\d+\s*-[ \t]*$/m.test(p) ? '\n- ' + n + ' -' : '';
        return '[PDF ' + (i + 1) + '쪽]\n' + p + footer;
      }).join('\n');
      return { text, total, cut: total > pages.length };
    }
  }
  if (views.length >= 5 || bytes.length > 10 * 1024 * 1024 || views.reduce((n, v) => n + v.size, 0) + bytes.length > 20 * 1024 * 1024) {
    throw new Error('그림·스캔은 5개, 개별 10MB, 합계 20MB까지 읽습니다');
  }
  const { toDataUrl } = await import('../rndgen/source.js');
  views.push({ name, size: bytes.length, type, dataUrl: toDataUrl(bytes, type) });
  return { text: '', image: true };
}

// 분량을 넘으면 말미의 결론·부록도 검토하도록 앞·중간·끝을 고루 남긴다.
function excerpt(text, limit) {
  if (text.length <= limit) return text;
  const size = Math.floor(limit / 3) - 6;
  const middle = Math.floor((text.length - size) / 2);
  return [text.slice(0, size), text.slice(middle, middle + size), text.slice(-size)].join('\n…\n');
}

/**
 * 한 건에 든 문서의 이름표 — 문서가 둘 이상이면 "자문4-1" · "자문4-2"(자문 번호-몇째 문서), 하나면 "자문4". 자문 번호(no)를 모르면 "자료1".
 * 검토 위치 앞에 붙고(“자문4-1 표 3” · 공통은 “자문4-1·4-2 결론”) 문항 검토 탭의 문서 단추에도 쓴다.
 * (2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2 이렇게 표기해줘.. 검토의견서내 참조 도 이렇게 하도록 해줘")
 */
export const docTag = (no, n, total) => (no ? '자문' + no + (total > 1 ? '-' + n : '') : '자료' + n);

// 두 보고서의 공통 문항 3개 뒤에 각 문서에 대한 질문을 하나씩 둔다.
function pairScope(no, i) {
  const first = docTag(no, 1, 2), last = docTag(no, 2, 2);
  if (i >= 3) return (i === 3 ? first : last) + ' 보고서 전체';
  const full = first + '·' + last.replace(/^(자문|자료)/, '') + ' 보고서 전체';
  return full.length <= OPINION_LIMITS.location ? full : first + '·2 보고서 전체';
}

function pairedOpinion(work, files, no) {
  const areas = pairedReportAreas(files);
  const locate = pairReferences(files, no, chargeTest(files[0]), locationLimit(files.length));
  areas.forEach(([, rows], a) => rows.forEach((row, i) => {
    row[0] = locate(a, i, wholeReportQuestion(row[1]) ? pairScope(no, i) : '');
  }));
  const title = titleOf(work);
  return { title: title.endsWith('외 1건') ? title : short(title, OPINION_LIMITS.title - 5) + ' 외 1건',
    scope: '실증시험 결과와 충전 상태별 안전성 분석', areas, imo: false };
}

export function opinionInput(work, docs, max = INPUT_MAX) {
  const header = '검토 대상 ' + titleOf(work) + '\n자문 내역 ' + clean(work.topic).slice(0, 600)
    + (docs.length > 1 ? '\n문서 이름표 ' + docs.map((d) => d.tag).join(' · ') : '');
  const labels = docs.map(({ name, tag, image }) => '\n\n[' + tag + '] ' + short(clean(name), 100) + (image ? ' (첨부)' : '') + '\n');
  // 짧은 자료를 먼저 배정하고 남은 분량을 나눠 써서 병합한 건에서도 가급적 원문을 보존한다.
  let room = max - header.length - labels.join('').length;
  [...docs].sort((a, b) => a.text.length - b.text.length).forEach((doc, i) => {
    const share = Math.floor(room / (docs.length - i));
    if (doc.text.length > share) doc.cut = true;
    doc.text = excerpt(doc.text, share);
    room -= doc.text.length;
  });
  return header + docs.map((doc, i) => labels[i] + doc.text).join('');
}

const anchor = /^(?:[【[(<]\s*)?(제\s*\d+\s*[장절]|(?:표|그림|Table|Fig(?:ure|\.)?)\s*\d+(?:[-.]\d+)*|\d{1,2}(?:\.\d+){1,3}(?=\s)|\d{1,2}\.(?=\s)|부록\s*[A-Z가-힣0-9]|부속서\s*[A-Z0-9]?|Annex\b|Summary\b|Background\b|Conclusions?\b|슬라이드 \d+)/i;
const aliases = {
  약어: /\([A-Z][A-Z\d]{1,7}\)/, 표준: /\b(ISO|IEC|SOLAS|KOSHA|IMO)\b/, 인용: /출처|참고\s*문헌|references/i,
  요약표: /^summary$|^strategic direction/i, 요약문: /^executive summary/i, 배경: /^background$|최초|서론/i,
  의제: /agenda item/i, 논의: /discussion|ongoing work/i, '관련 문서': /^related documents/i,
  결론: /^conclusions?$/i, 요청: /action requested|invited to/i, 부속서: /^annex\b/i, 한계: /limitations/i,
};

// 원문에서 실제로 발견한 절·표·그림과 짧은 소제목을 해당 주제의 질문에 붙인다.
// 분명한 단서가 없으면 기본 위치(검토 주제)를 유지한다.
function markLocations(form, docs) {
  const points = [];
  for (const doc of docs) {
    const pages = doc.cut ? new Map() : printedPages(doc.text);
    let page = '', section = '', annex = false;
    for (const line of doc.text.split('\n')) {
      const s = clean(line);
      if (!s || /\.{4}/.test(s)) continue;
      if (/^\[PDF \d+쪽\]$/.test(s)) {
        const printed = pages.get(Number(s.match(/\d+/)[0]));
        page = printed ? printed + '쪽' : '';
        section = '';
        continue;
      }
      if (/^-\s*\d+\s*-$/.test(s)) continue;
      const match = s.match(anchor);
      const para = form.imo && line.match(/^(\d+)\t/)?.[1];
      if (/^annex\b/i.test(s)) annex = true;
      if (match || para) {
        section = para ? (annex ? '부속서 ' + para + '절' : '본문 ' + para + '항')
          : match[1].replace(/(제|[0-9])\s+(?=\d|[장절])/g, '$1');
      }
      const prefix = docs.length > 1 || doc.number > 1 ? doc.tag + ' ' : '';
      const key = /^\d+\.$/.test(section) && match && s.length <= 14 ? s : section || page || (s.length <= 14 && s);
      if (key && prefix.length + key.length <= OPINION_LIMITS.location) {
        points.push({ key: prefix + key, line: s, heading: match && s.slice(match[0].length).trim() });
      }
    }
  }
  const used = new Set();
  for (const [, rows] of form.areas) {
    for (const row of rows) {
      const cues = row[0].split('·');
      const relevant = points.filter(({ line }) => {
        if (cues.includes('표') || cues.includes('그림')) {
          return (cues.includes('표') && /^[【[(<]?(표|Table)\s*\d/i.test(line))
            || (cues.includes('그림') && /^[【[(<]?(그림|Fig(?:ure|\.)?)\s*\d/i.test(line));
        }
        return cues.some((cue) => line.includes(cue) || aliases[cue]?.test(line));
      });
      const point = relevant.find((p) => p.heading && !used.has(p.key)) || relevant.find((p) => !used.has(p.key)) || relevant[0];
      if (!point) {
        if (docs.length <= 1 && generalQuestion(row[1])) row[0] = '보고서 전체';
        continue;
      }
      row[0] = point.key;
      used.add(point.key);
    }
  }
}

/**
 * 검토 위치가 가리키는 문서 번호(몇째 문서)들 — "자문4-1 Table 10" → [1], "자문4-1·4-2 결론" · "자문4-1·2 결론" → [1, 2], "자문4-1 6.4·자문4-2 Ⅳ" → [1, 2].
 * 예전 꼴 "자료1 Table 10" · "자료1·2 결론" 도 읽는다.
 */
export function sourcesOf(location) {
  const out = new Set();
  const text = String(location ?? '');
  for (const m of text.matchAll(/자료\s*(\d+(?:\s*[·ㆍ,、~-]\s*\d+)*)/g)) {
    for (const n of m[1].match(/\d+/g)) out.add(Number(n));
  }
  for (const m of text.matchAll(/자문\s*\d+\s*-\s*(\d+)((?:\s*[·ㆍ,、]\s*(?:\d+\s*-\s*)?\d+)*)/g)) {
    out.add(Number(m[1]));
    for (const p of m[2].split(/[·ㆍ,、]/).slice(1)) out.add(Number(/(\d+)\s*$/.exec(p)[1]));
  }
  return [...out];
}

// 기존 두 문서 양식은 현재의 배분과 다를 수 있으므로 실제 검토 위치의 문서 번호를 우선한다.
export function questionLabel(count, n, location, form) {
  if (count === 2) {
    const refs = sourcesOf(location).filter(i => i === 1 || i === 2);
    if (refs.length) return refs.length === 2 ? { kind: '공통' } : { kind: '맞춤', part: refs[0] };
  }
  if (form && !standardLayout(form)) {
    return { kind: commonQuestion(questionRow(form, n)?.[1]) ? '공통' : '맞춤' };
  }
  if (count === 2) return { kind: questionKind(count, n), part: [0, 0, 0, 1, 2][(n - 1) % 5] };
  return { kind: questionKind(count, n) };
}

// 새 양식의 구성·일관성·가독성·편집(21~24번)은 표나 절 한 곳만으로 평가하지 않는다.
// 생성 후 직접 입력한 위치나 불러온 양식에는 이 함수를 호출하지 않는다.
function setReportScopes(form, count = 0, no = 0) {
  if (count === 2) {
    for (const [, rows] of form.areas) rows.forEach((row, i) => {
      if (wholeReportQuestion(row[1]) || row[0] === '보고서 전체') row[0] = pairScope(no, i);
    });
    return form;
  }
  for (const [i, row] of form.areas[4][1].entries()) {
    if (!wholeReportQuestion(row[1])) continue;
    let scope = '보고서 전체';
    if (count > 1) {
      const assigned = sourcesOf(row[0]).filter(n => n >= 1 && n <= count);
      // 세 문서 이상이면 첫 문항은 공통, 나머지는 해당 문서의 전체 범위.
      const refs = i === 0 ? Array.from({ length: count }, (_, j) => j + 1)
        : assigned.length ? assigned : [(i - 1) % count + 1];
      const tags = refs.map(n => docTag(no, n, count));
      const full = tags[0] + tags.slice(1).map(s => '·' + s.replace(/^(자문|자료)/, '')).join('');
      const compact = [tags[0], ...refs.slice(1)].join('·');
      const prefix = full.length + scope.length + 1 <= OPINION_LIMITS.location ? full : compact;
      if (prefix.length + scope.length + 1 <= OPINION_LIMITS.location) scope = prefix + ' ' + scope;
    }
    row[0] = scope;
  }
  return form;
}

/**
 * 두 문서는 공통 15문항, 각 5문항. 세 문서 이상이면 공통 5문항, 나머지 20문항을 고르게 나눈다.
 * 자료 하나만 가리키면 그 자료의 문항, 둘 이상을 가리키거나 자료 표시가 없으면 공통으로 센다. 어긋나면 담당자가 보도록 까닭을, 맞으면 ''.
 */
export function spreadNote(rows, docs) {
  const nums = docs.map((d) => d.number);
  if (nums.length < 2 || rows.length !== 25 || rows.some((r) => !r)) return '';
  const count = new Map([[0, 0], ...nums.map((n) => [n, 0])]);
  for (const [location] of rows) {
    const refs = sourcesOf(location).filter((n) => nums.includes(n));
    const key = refs.length === 1 ? refs[0] : 0;
    count.set(key, count.get(key) + 1);
  }
  const shared = nums.length === 2 ? 15 : 5;
  const low = Math.floor((25 - shared) / nums.length), high = Math.ceil((25 - shared) / nums.length);
  if (count.get(0) === shared && nums.every((n) => count.get(n) >= low && count.get(n) <= high)) return '';
  const per = low === high ? '문서마다 ' + low : '문서마다 ' + low + '~' + high;
  const tagOf = (n) => docs.find((d) => d.number === n).tag || '자료' + n;
  return '문서별 문항이 공통 ' + count.get(0) + ' · ' + nums.map((n) => tagOf(n) + ' ' + count.get(n)).join(' · ')
    + '입니다 — 지침(공통 ' + shared + ' · ' + per + ')과 다릅니다. 검토 위치와 문항을 확인해 주세요.';
}

// 두 입력칸의 한도를 따로 적용한다. 건별 지시가 없는 카드의 생성 요청은 이전과 같다.
function scopedGuidance(common, specific) {
  const shared = limitOpinionGuidance(common).trim();
  const local = limitOpinionGuidance(specific).trim();
  if (!local) return shared;
  return (shared ? '[공통 지시]\n' + shared + '\n\n' : '') + '[이 자문 건에만 적용할 지시]\n' + local;
}

// 공통 기준도 원문에서 위치를 찾아야 하므로 번호순으로 25개를 모두 넘긴다.
function questionInput(work, docs, reportType, areas, guidance) {
  const criteria = areas.flatMap(([title, rows]) => rows.map(([cue, q], i) =>
    questionKind(docs.length, i + 1) === '맞춤' ? '[맞춤] ' + title + ' · ' + cue + ' (예시) ' + q : q));
  // 사용자 지시는 생성 요청에만 넣는다. 원문에서 검토 위치를 찾거나 재검증할 때는 쓰지 않는다.
  const header = JSON.stringify({ reportType: explicit(reportType) ? reportType : 'auto', criteria, ...(guidance && { guidance }) }) + '\n\n';
  return header + opinionInput(work, docs, INPUT_MAX - header.length);
}

// 세부 근거를 나열한 응답은 해당 유형의 평가 문장으로 바꾸고, 원래 위치와 함께 검증한다.
function tooSpecific(question) {
  return /(?<![가-힣])(?:표|그림|부록|도표)\s*(?:[A-Z가-힣]-)?\d|제\s*\d+\s*(?:장|절|조|항|호|규칙)/i.test(question)
    || /\b(?:table|fig(?:ure)?\.?|SP|ISO|IEC|KS|ASTM)\s*[-A-Z]*\s*\d/i.test(question)
    || /\d\s*(?:%|℃|°C|㎜|㎝|㎏|(?:mm|cm|kg|kW|kWh|MPa)\b)/iu.test(question);
}

// 영문 정보문서의 축약된 위치는 실제 본문과 부속서에서 번호를 구별할 수 있을 때만 풀어 쓴다.
function imoLocation(location, doc) {
  const label = location.replace(/^SUMMARY(?=·|$)/i, '요약표')
    .replace(/(^|·)부속서\s*(\d+(?:~\d+)?)(?=·|$)/, '$1부속서$2절')
    .replace(/(^|^요약표·)(\d+(?:[~·]\d+)?)(?=·부속서|$)/, '$1본문$2항');
  return label !== location && label.length <= OPINION_LIMITS.location &&
    checkImoAnchor(label, doc.text)?.state === 'matched' ? label : location;
}

// 단일 문서의 절·표 제목이 인쇄 쪽수가 있는 한 면에서만 확인되면 쪽수도 함께 적는다.
function addPrintedPages(form, docs, count) {
  const doc = docs[0];
  if (count !== 1 || !doc || doc.cut || doc.image || !doc.total) return;
  const spans = printedSpans(doc.text);
  if (!spans.size) return;
  const byHeading = new Map();
  for (const [n, span] of spans) {
    for (const line of doc.text.slice(span.start, span.stop).split('\n')) {
      const key = anchor.exec(line.trim())?.[1].replace(/\s+/g, '');
      if (!key) continue;
      if (!byHeading.has(key)) byHeading.set(key, new Set());
      byHeading.get(key).add(n);
    }
  }
  for (const [, rows] of form.areas) for (const row of rows) {
    const pages = byHeading.get(row[0].replace(/\s+/g, ''));
    if (pages?.size !== 1) continue;
    const candidate = [...pages][0] + '쪽 ' + row[0];
    if (candidate.length <= OPINION_LIMITS.location && checkAnchor(candidate, { docs }).state === 'matched') {
      row[0] = candidate;
    }
  }
}

// 영역마다 처음 네 문항은 지정한 기준을 유지하고 위치만 받는다.
// 마지막 문항만 보고서에 따라 달라지며 잘리거나 중복된 질문은 같은 유형의 기본 질문으로 보완한다.
function fromAnswer(work, { scope, questions }, kind, body, docs, notes, count, no, { responsePart, paired, guided }) {
  if (!explicit(kind) || !clean(scope) || questions?.length !== 25) {
    throw new Error('응답에 검토 위치와 서로 다른 질문 25개가 필요합니다');
  }
  const form = paired ? pairedOpinion(work, docs, no) : basic(work, body, kind, responsePart);
  form.scope = short(clean(scope), OPINION_LIMITS.scope);
  const template = form.areas.flatMap(([, rows]) => rows);
  const fixed = new Set(template.map(r => r[1]));
  const seen = new Set(), missing = [];
  const rows = questions.map((row, i) => {
    const raw = clean(row?.location), q = clean(row?.question);
    const loc = /PDF/i.test(raw) ? printedLocation(raw, { docs, no })
      : kind === 'imo' && docs.length === 1 ? imoLocation(raw, docs[0]) : raw;
    const custom = questionKind(count, i + 1) === '맞춤';
    if (!loc || loc.length > locationLimit(count) || !/.[?？]$/.test(q) || q.length > OPINION_LIMITS.question ||
        seen.has(q) || (custom && q !== template[i][1] && fixed.has(q))) {
      missing.push(i + 1);
      return null;
    }
    const fixedQuestion = !custom || (!guided && responsePart && kind === 'guide') || (count === 2 && i === 23);
    const question = fixedQuestion || tooSpecific(q) ? template[i][1] : q;
    seen.add(q);
    return [loc, question];
  });
  if (!seen.size) throw new Error('평가 질문을 읽지 못했습니다');
  if (missing.length) {
    if (!paired) markLocations(form, docs);
    notes.push(missing.join('·') + '번은 기본 문항으로 보완했습니다. 검토 위치와 질문을 확인해 주세요.');
  }
  rows.forEach((row, i) => { if (row) form.areas[Math.floor(i / 5)][1][i % 5] = row; });
  setReportScopes(form, count, no);
  addPrintedPages(form, docs, count);
  const spread = spreadNote(form.areas.flatMap(([, pairs]) => pairs), docs);
  if (spread) notes.push(spread);
  return form;
}

// 위치 대조에는 발췌하기 전의 원문을 쓴다. 읽지 못한 파일도 자리를 남겨 문서 번호가 바뀌지 않게 한다.
export async function opinionSources({ work = {}, no = 0, files = [], sources = [], pdf, progress = () => {} }) {
  const docs = [], views = [], notes = [];
  const assigned = files.filter((f) => (!f.tab || f.tab === 'works') && (!work.id || !('work' in f) || f.work === work.id));
  for (const [i, file] of assigned.entries()) {
    // 진행 알림 — 패널이 지금 단계를 보인다(2026-12-15 "자문의견을 만들고 있는지 어쩐지 알 수가 없다").
    progress({ step: 'read', index: i, total: assigned.length, name: file.name });
    try {
      const doc = await material(file, sources, pdf, views);
      if (!doc.image && !doc.text.trim()) throw new Error('본문 글자가 없습니다');
      docs.push({ ...doc, name: file.name, number: i + 1, tag: docTag(no, i + 1, assigned.length) });
    } catch (e) {
      docs.push({ name: file.name, number: i + 1, tag: docTag(no, i + 1, assigned.length), unavailable: true, text: '' });
      notes.push(file.name + ' — ' + e.message);
    }
  }
  return { docs, views, notes };
}

/** 생성 직후의 위치 대조까지 같은 원문을 재사용한다. 원문과 첨부 바이트는 문항에 저장하지 않는다. */
export async function draftOpinion({ work = {}, ask, reportType = 'auto', responsePart = false,
  guidance: commonGuidance, workGuidance = work.opinionGuidance, progress = () => {}, onSources, ...args }) {
  const guidance = scopedGuidance(commonGuidance, workGuidance);
  const material = await opinionSources({ ...args, work, progress });
  onSources?.(material);
  const { views, notes } = material;
  const docs = material.docs.filter(d => !d.unavailable);
  const paired = (!explicit(reportType) || reportType === 'report') && isReportPair(material.docs) && docs.length === 2;
  if (paired && !guidance) {
    // 별도 지시가 없으면 두 시험보고서는 합의한 공통·개별 기준을 그대로 쓴다.
    return { form: pairedOpinion(work, docs, args.no), reportType: 'report', generated: true, warning: notes.join(' · ') };
  }
  const excerpts = docs.map(d => ({ ...d }));
  const inferred = paired ? 'report' : reportTypeOf(work, reportType, docs[0]?.text, responsePart);
  const selected = paired || (responsePart && !explicit(reportType)) ? inferred : reportType;
  const areas = paired ? pairedReportAreas(docs) : areasOf(inferred, responsePart);
  const input = docs.length ? questionInput(work, excerpts, selected, areas, guidance) : '';
  const body = excerpts.map((d) => d.text).join('\n').trim();
  if (excerpts.some((doc) => doc.cut)) notes.push('분량이 길어 일부를 발췌했습니다');
  if (input && ask) {
    progress({ step: 'ask', total: docs.length });
    try {
      const got = await ask(input, views);
      if (!got?.data) throw new Error(got?.fails?.[0] || 'Claude 연결이 없습니다');
      const kind = explicit(selected) ? selected : got.data.kind;
      const form = fromAnswer(work, got.data, kind, body, docs, notes, material.docs.length, args.no,
        { responsePart, paired, guided: !!guidance });
      return { form, reportType: kind, generated: true, warning: notes.join(' · ') };
    } catch (e) {
      notes.push(short(clean(e.message), 140));
    }
  }
  const form = paired ? pairedOpinion(work, docs, args.no) : basic(work, body, inferred, responsePart);
  if (!paired) {
    markLocations(form, docs);
    setReportScopes(form, material.docs.length, args.no);
    addPrintedPages(form, docs, material.docs.length);
  }
  if (guidance) notes.push('참고 지식·작성 지시를 적용하지 못했습니다.');
  const reason = notes.join(' · ');
  const warning = ['기본 문항입니다. 검토 위치와 질문을 원문에 맞게 확인해 주세요.', reason].filter(Boolean).join(' · ');
  return { form, reportType: inferred, generated: false, warning, reason };
}
