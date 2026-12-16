// 한 문항의 검토 위치를 해당 자문 건의 원문에 대조한다. 질문의 적합성은 여기서 판단하지 않는다.
import { checkImoAnchor } from './opinionimo.js';

const norm = s => String(s ?? '').replace(/ㆍ/g, '·').normalize('NFKC').replace(/[−‐‑–—]/g, '-').trim();
const clean = s => s.replace(/^[\s·、,/:;[\]【】“”‘’"'<>]+|[\s·、,/:;[\]【】“”‘’"'<>]+$/g, '');
const error = reason => ({ state: 'error', reason });
const review = reason => ({ state: 'review', reason });
const matched = { state: 'matched', reason: '지정한 원문에서 검토 위치를 찾았습니다.' };
const combine = results => results.find(r => r.state === 'error') || results.find(r => r.state === 'review') || matched;
const numberEnd = '(?![0-9A-Za-z]|[ \\t]*[.-][ \\t]*\\d)'; // 표 3과 표 30, 3-1, 3.1은 서로 다른 위치다.
const quantity = '(?:[~∼%°]|(?:[kcm]?[mgwvas]|m/s|km/h)(?:$|[ \\t]*(?:초과|미만|이상|이하|\\d)))';
const measurement = new RegExp('^' + quantity, 'i');
const sectionEnd = numberEnd + '(?![ \\t]*' + quantity + ')';
const escapeNumber = n => n.replace(/\./g, '\\.');
const pdfMarker = /^[ \t]*\[PDF\s*(\d+)\s*쪽\][ \t]*$/gim;
const pdfRange = /^PDF\s*(\d+)\s*(?:쪽|페이지)?\s*[~∼～–—-]\s*(?:PDF\s*)?(\d+)\s*(?:쪽|페이지)$/i;
const captionId = /^(표|table|그림|fig(?:ure)?\.?)\s*((?:[a-z][ \t]*-[ \t]*)?\d+(?:[ \t]*[.-][ \t]*\d+)*)$/i;
const captionPattern = ([, label, number]) => (/^(표|table)$/i.test(label) ? '(?:표|table)' : '(?:그림|fig(?:ure)?\\.?)')
  + '[ \\t]*' + number.replace(/\s/g, '').replace(/[.-]/g, '[ \\t]*[$&][ \\t]*') + numberEnd;
const captionEnd = '(?![】\\])>]?(?:[을를은는과와에의]|[ \\t]+(?:[을를은는과와에의]\\s|참조)))';

// 장 또는 같은 상위 절 안의 연속 번호만 푼다. 표 4-2의 대시는 범위가 아니다.
function rangeOf(value) {
  const tables = /^(표|table|그림|fig(?:ure)?\.?)\s*([A-Z]|\d+)-(\d+)\s*[~∼～]\s*(?:\1\s*)?\2-(\d+)$/i.exec(value);
  if (tables) {
    const start = Number(tables[3]), end = Number(tables[4]);
    if (!start || !Number.isSafeInteger(end) || end <= start || end - start >= 100) return;
    return Array.from({ length: end - start + 1 }, (_, i) => tables[1] + ' ' + tables[2] + '-' + (start + i));
  }
  const chapter = /^(?:제\s*)?(\d+)\s*장?\s*[~∼～]\s*(?:제\s*)?(\d+)\s*장$/.exec(value);
  const section = /^((?:\d+\.)+)(\d+)\s*절?\s*[~∼～]\s*((?:\d+\.)+)?(\d+)\s*절?$/.exec(value);
  if (!chapter && (!section || (section[3] && section[1] !== section[3]))) return;
  const start = Number(chapter?.[1] ?? section[2]), end = Number(chapter?.[2] ?? section[4]);
  if (!start || !Number.isSafeInteger(end) || end <= start || end - start >= 100) return;
  return Array.from({ length: end - start + 1 }, (_, i) => chapter ? '제' + (start + i) + '장' : section[1] + (start + i));
}

// ‘Fig. 21·34’와 ‘PDF 68·84쪽’은 뒤 번호까지 같은 종류의 위치다. 원문 대조와 발췌에 같이 쓴다.
function shortPlaces(location) {
  const split = /\s*[·ㆍ、,]\s*/;
  return location
    // ‘18쪽 표 6-7·19쪽’의 7은 표 번호이며 7쪽을 뜻하지 않는다.
    .replace(/(?<![\d.-])(PDF\s*)?(\d+(?:\s*[·ㆍ、,]\s*\d+)+)\s*(쪽|페이지)/gi,
      (_, prefix, ns, unit) => ns.split(split).map(n => (prefix || '') + n + unit).join('·'))
    .replace(/(표|table|그림|fig(?:ure)?\.?)\s*(\d+(?:[.-]\d+)*(?:\s*[·ㆍ、,]\s*\d+(?:[.-]\d+)*)+)(?![\d가-힣])/gi,
      (_, label, ns) => {
        const numbers = ns.split(split);
        // ‘표 1-8·4.5’에서 하이픈 번호 뒤의 소수점 번호는 별개의 절이다.
        return numbers.map(n => numbers[0].includes('-') && n.includes('.') ? n : label + ' ' + n).join('·');
      })
    // 줄바꿈은 축약 표기를 모두 푼 다음 나눈다. ‘표 6-5\n6.5’의 6.5는 별도의 절이다.
    .replace(/((?:표|table|그림|fig(?:ure)?\.?)\s*(?:[a-z]-)?\d+(?:[.-]\d+)*)\s+(?=\d+\.\d+|표|table|그림|fig)/gi, '$1·')
    // 발췌할 때까지 공백·개행으로 붙인 ‘절 안의 표’와 가운데점으로 나열한 두 위치를 구별한다.
    .replace(/(\d+(?:\.\d+)+)절?\s+(?=(?:표|table|그림|fig(?:ure)?\.?)\s*(?:[a-z]-)?\d)/gi, '$1\n');
}

const separator = /\s*[·、,/\r\n]\s*/;
export function expandPlaces(location) {
  return shortPlaces(location).split(separator).flatMap(s => {
    const range = pdfRange.exec(s);
    if (!range) return rangeOf(s) || s;
    const start = Number(range[1]), end = Number(range[2]);
    if (!start || !Number.isSafeInteger(end) || end <= start || end - start >= 100) return s;
    return Array.from({ length: end - start + 1 }, (_, i) => 'PDF ' + (start + i) + '쪽');
  }).join('·');
}

// 추출 순서와 인쇄 쪽수는 독립적이다. 분권에서도 앞뒤 쪽의 차이로 빈 번호를 추정하지 않는다.
// 동일한 인쇄 번호가 반복되거나 한 면에 후보가 여럿이면 그 번호로 위치를 정하지 않는다.
const printedMarker = /^[ \t]*(?:[-−‐‑–—][ \t]*(\d+)[ \t]*[-−‐‑–—]|(?:page|p\.)[ \t]*(\d+)|(\d+)[ \t]*(?:쪽|페이지))[ \t]*$/gim;
export function printedSpans(text) {
  const marks = [...text.matchAll(pdfMarker)];
  const spans = new Map(), seen = new Set();
  // 추출 표지가 없는 본문은 한 면으로만 본다.
  for (let i = 0; i < Math.max(1, marks.length); i++) {
    const mark = marks[i];
    const start = mark ? mark.index + mark[0].length : 0, stop = marks[i + 1]?.index ?? text.length;
    const body = text.slice(start, stop), labels = [...body.matchAll(printedMarker)];
    for (const label of labels) {
      const n = Number(label[1] ?? label[2] ?? label[3]);
      if (seen.has(n)) { spans.delete(n); continue; }
      seen.add(n);
      if (!n || !Number.isSafeInteger(n) || labels.length !== 1 || !/\p{L}/u.test(body.replace(printedMarker, ''))) continue;
      spans.set(n, { pdf: Number(mark?.[1]) || 0, start, stop, at: start + label.index });
    }
  }
  return spans;
}

export function printedPages(text) {
  const result = new Map(), seen = new Set();
  for (const [n, { pdf }] of printedSpans(text)) if (pdf) result.set(pdf, n);
  for (const mark of text.matchAll(pdfMarker)) {
    const pdf = Number(mark[1]);
    if (seen.has(pdf)) result.delete(pdf);
    seen.add(pdf);
  }
  return result;
}

/** 작성·재검증 때 받은 파일 순번을 보고서에 실제로 적힌 쪽수로 바꾼다. 일부만 확인되면 전체를 보류한다. */
export function printedLocation(location, { docs = [], no } = {}) {
  const match = /^((?:자문\s*\d+(?:\s*-\s*(\d+))?|자료\s*(\d+))\s*)?(PDF\s*.+)$/i.exec(norm(location));
  if (!match || checkAnchor(location, { docs, no }).state !== 'matched') return '';
  const index = Number(match[2] || match[3] || 1);
  const doc = docs.find((d, i) => (d.number ?? i + 1) === index);
  if (!doc || doc.cut || doc.image || doc.unavailable) return '';
  const pages = printedPages(doc.text), numbers = [];
  let suffix = '';
  for (const part of expandPlaces(match[4]).split('·')) {
    const page = /^PDF\s*(?:p(?:age)?\.?\s*(\d+)|(\d+)\s*(?:쪽|페이지))\s*(.*)$/i.exec(part);
    if (!page || suffix) return '';
    const printed = pages.get(Number(page[1] || page[2]));
    if (!printed) return '';
    numbers.push(printed);
    suffix = page[3];
  }
  const value = [match[1]?.trim(), numbers.join('·') + '쪽', suffix].filter(Boolean).join(' ');
  return !/PDF/i.test(value) && checkAnchor(value, { docs, no }).state === 'matched' ? value : '';
}

const isTitle = line => line.length <= 100 && !/\.{3}|[·•]{3}|\s\d+$|[.?!]$/.test(line);

function* bodyLines(text) {
  let toc = false;
  for (const [raw] of text.matchAll(/[^\n\r]+/g)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^\[PDF\s*\d+쪽\]$/i.test(line)) { toc = false; continue; }
    if (/^(?:목\s*차|차\s*례|(?:table of )?contents)$/i.test(clean(line))) {
      toc = true;
      yield ''; // 목차가 시작되면 앞 장과의 연결도 끊는다.
    } else if (!toc) yield line;
  }
}

// ‘Ⅳ장 1·4절’의 번호는 한 장 안에서 순서대로 찾아야 한다. 목차나 본문 중간의 참조 문구는 근거가 아니다.
function chapterSections(text, chapter, sections) {
  const wanted = sections.match(/\d+/g);
  let active = false, next = 0;
  for (const line of bodyLines(text)) {
    if (!line || /^(?:부\s*록|부속서|참고\s*문헌|annex\b|appendix\b|(?:제\s*)?\d+\s*장)/i.test(line)) {
      active = false;
      next = 0;
      continue;
    }
    const title = isTitle(line);
    // ‘Ⅳ.3 시험’은 번호가 한 줄에 있는 경우다. ‘3.1 시험’과 ‘13. 시험’은 3절로 세지 않는다.
    const full = /^([IVXLCDM]+)\s*\.\s*(\d+)(?:절)?(?:\.(?!\s*\d))?(?=\s|$)/.exec(line);
    const head = /^(?:제\s*)?([IVXLCDM]+)\s*(?:장(?=[\s.:제\d]|$)|\.)/.exec(line);
    if (head && (!full || head[1] !== chapter)) {
      active = head[1] === chapter && title;
      next = 0;
    }
    if (!title || (!active && full?.[1] !== chapter)) continue;
    const sub = /^(?:제\s*)?(\d+)(?:\s*절(?=[\s.:]|$)|\s*\.(?!\s*\d)(?=\s*\p{L}))/u.exec(line.slice(head?.[0].length || 0).trim());
    const number = full?.[2] || sub?.[1];
    if (number === wanted[next] && ++next === wanted.length) return matched;
  }
  return review(chapter + '장 안에서 ' + sections + '절의 제목을 확인해 주세요.');
}

// 범위는 중간 제목까지 순서대로 있어야 한다. 절과 표가 함께 지정되면 다음 절 전의 표만 인정한다.
function orderedTitles(text, wanted, caption) {
  const chapters = wanted[0].startsWith('제'), parent = wanted[0].split('.')[0];
  const table = caption && new RegExp('^[【[(<]?\\s*' + captionPattern(caption) + captionEnd, 'i');
  let active = true, next = 0;
  for (const line of bodyLines(text)) {
    if (!line || /^(?:부\s*록|부속서|참고\s*문헌|annex\b|appendix\b|[IVXLCDM]+\.)/i.test(line)) {
      active = !line;
      next = 0;
      continue;
    }
    const head = /^(?:제\s*)?(\d+|[IVXLCDM]+)\s*장(?=[\s.:]|$)/i.exec(line);
    if (!chapters && head) {
      active = head[1] === parent && isTitle(line);
      next = 0;
      continue;
    }
    if (!chapters && !active) continue;
    const section = !chapters && /^(?:(?:제|§|section)\s*)?(\d+(?:\s*\.\s*\d+)+)(?!\s*[.-]\s*\d)(?:\s*절)?(?=[\s.:]|$)/i.exec(line);
    if (section) {
      // 도표 눈금(2018.0), 단독 참조(§1.4.3.2), 측정값은 새 절의 시작이 아니다.
      const title = line.slice(section[0].length).trim();
      if (!/\p{L}/u.test(title) || measurement.test(title) || /^(?:19|20)\d\d\.\d{1,2}\.\d{1,2}\b/.test(line)) continue;
    }
    const key = chapters ? head && '제' + head[1] + '장' : section && section[1].replace(/\s/g, '');
    if (key) {
      if (next && key.startsWith(wanted[next - 1] + '.')) continue;
      if (!isTitle(line)) next = 0;
      else if (key === wanted[next]) next++;
      else next = Number(key === wanted[0]);
      if (next === wanted.length && !table) return matched;
    } else if (next === wanted.length && table?.test(line) && isTitle(line)) return matched;
  }
  return review(table ? wanted[0] + '절 안에서 ' + caption[0] + '의 제목을 확인해 주세요.'
    : wanted[0] + '부터 ' + wanted.at(-1) + '까지 본문의 제목과 순서를 확인해 주세요.');
}

// '7. 결론'처럼 장을 생략한 경우 목차와 본문에 같은 번호·제목이 있어야 한다.
// 장비 목록의 '7. Ignition'이나 '7.1' 같은 하위 절만으로는 승인하지 않는다.
function chapterTitle(number, text) {
  const prefix = new RegExp('^' + number + '\\.[ \\t]+(.+)$');
  const titles = new Set();
  for (const line of text.split('\n')) {
    const title = prefix.exec(line.trim())?.[1];
    if (!title) continue;
    const entry = /^(.+?)\s*[.·•]{3,}\s*\d+\s*$/.exec(title);
    const key = (entry?.[1] || title).replace(/\s+/g, '');
    if (entry && /\p{L}/u.test(key)) titles.add(key);
    else if (titles.has(key)) return true;
  }
  return false;
}

function findInText(location, text, partial) {
  const missing = () => (partial ? review : error)('‘' + location + '’ 위치를 ' + (partial ? '읽은 부분에서' : '원문에서') + ' 찾지 못했습니다.');
  const has = pattern => new RegExp(pattern, 'im').test(text);
  if (location === '목차' && has('^[ \\t]*Table[ \\t]+of[ \\t]+Contents[ \\t]*$')) return matched;
  const caption = captionId.exec(location);
  if (caption) {
    const pattern = captionPattern(caption);
    if (has('^[ \\t]*[【[(<]?[ \\t]*' + pattern + captionEnd)) return matched;
    if (has('(?:^|[^가-힣a-z])' + pattern)) return review('‘' + location + '’을 인용한 문구인지 실제 제목인지 확인해 주세요.');
    return missing();
  }

  // 장·절·항의 번호는 본문 속 측정값이나 그림 번호와 구별한다.
  const section = /^(?:본문\s*)?(?:제\s*)?((?:\d+|[IVXLCDM]+)(?:\.\d+)*)\s*(장|절|조|항|편|부)$/i.exec(location);
  if (section) {
    const n = escapeNumber(section[1]), unit = section[2];
    if (has('(?:^|[^a-z\\d.-])(?:제\\s*)?' + n + '\\s*' + unit)) return matched;
    if (unit === '항' && has('^\\s*' + n + '\\t')) return matched;
    if (unit === '장' && /^\d+$/.test(n) && chapterTitle(n, text)) return matched;
    // 6.4절·Ⅳ.4절처럼 ‘절’을 생략한 소제목도 줄 첫머리의 전체 번호로 확인한다.
    if (unit === '절' && section[1].includes('.')) {
      const heading = section[1].split('.').join('[ \\t]*\\.[ \\t]*');
      if (has('^[ \\t]*(?:§[ \\t]*|section[ \\t]+)?' + heading + sectionEnd + '(?:$|[ \\t.:)])')) return matched;
      if (/^[IVXLCDM]/i.test(section[1])) return review('장 번호와 절 번호가 나뉘어 있는지 확인해 주세요.');
    }
    if (has('^\\s*' + n + numberEnd + '(?:\\.|\\s)')) return review('번호가 가리키는 장·절·항을 확인해 주세요.');
    return missing();
  }
  if (/^(?:\d+(?:\.\d+)+|[IVXLCDM]+)\.?$/i.test(location)) {
    const n = escapeNumber(location.replace(/\.$/, ''));
    if (has('^[ \\t]*(?:(?:제|§|section|chapter)\\s*)?' + n + sectionEnd + '(?:$|[\\s.:)장절조항])')) return matched;
    if (has('(?:^|[^a-z\\d.-])' + n + numberEnd)) return review('해당 번호가 소제목인지 확인해 주세요.');
    return missing();
  }

  // 소제목·인용구는 띄어쓰기 차이를 허용한다. 불일치만으로 오류를 확정하지 않는다.
  if (location.length < 2 || /^(?:[\d.]+|본문|전체|전반|공통|문서 전체|자료 전체|그림|table|figure)$/i.test(location)) {
    return review('구체적인 검토 위치를 적어 주세요.');
  }
  const phrase = [...location.replace(/\s+/g, '')].map(c => c.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')).join('[ \\t]*');
  if (has((/^\d/.test(location) ? '(?:^|[^\\d.-])' : '') + phrase + (/\d$/.test(location) ? numberEnd : ''))) return matched;
  return review('‘' + location + '’의 소제목이나 원문 표기를 확인해 주세요.');
}

// PDF 순서는 쪽수 메타데이터나 인쇄 번호로 추정하지 않는다. 중간 쪽의 누락·중복도 확인한다.
function checkPdfRange(doc, original, start, end) {
  if (!start || !end || (doc.total > 0 && Math.max(start, end) > doc.total)) return error('PDF 쪽수 범위를 벗어납니다.');
  if (!Number.isSafeInteger(end) || end <= start) return review('PDF 시작 쪽과 끝 쪽을 확인해 주세요.');
  if (doc.cut || doc.image || doc.unavailable) return review('PDF 쪽 범위의 원문을 모두 읽지 못했습니다.');
  const marks = [...original.matchAll(pdfMarker)];
  let next = start;
  for (const [i, mark] of marks.entries()) {
    const n = Number(mark[1]);
    if ((n < start || n > end) && (next === start || next > end)) continue;
    if (n !== next) return review('PDF ' + start + '~' + end + '쪽의 순서와 누락 여부를 확인해 주세요.');
    const text = original.slice(mark.index + mark[0].length, marks[i + 1]?.index)
      .replace(/^[ \t]*(?:(?:page|p\.)\s*\d+|\d+\s*(?:쪽|페이지))[ \t]*$/gim, '');
    if (!/\p{L}/u.test(text)) return review('PDF ' + n + '쪽의 본문을 읽지 못했습니다.');
    next++;
  }
  return next > end ? matched : review('PDF ' + next + '쪽의 원문을 읽지 못했습니다.');
}

function inPage(doc, original, location) {
  const range = pdfRange.exec(location);
  if (range) return checkPdfRange(doc, original, Number(range[1]), Number(range[2]));
  const page = /^(PDF\s*)?(?:p(?:age)?\.?\s*(\d+)|(\d+)\s*(?:쪽|페이지))\s*/i.exec(location);
  let text = original.replace(pdfMarker, '\n');
  if (page) {
    const n = Number(page[2] || page[3]);
    if (!n || (page[1] && doc.total > 0 && n > doc.total)) return error('‘' + page[0].trim() + '’은 문서의 쪽수 범위를 벗어납니다.');
    if (page[1]) {
      const marks = [...original.matchAll(pdfMarker)];
      const i = marks.findIndex(m => Number(m[1]) === n);
      if (i < 0) return review('PDF ' + n + '쪽의 원문을 읽지 못했습니다.');
      text = original.slice(marks[i].index + marks[i][0].length, marks[i + 1]?.index);
    } else {
      const span = printedSpans(original).get(n);
      if (!span || doc.cut) return review('보고서에 인쇄된 ' + n + '쪽을 확인하거나 실제 절·표 번호를 적어 주세요.');
      text = original.slice(span.start, span.stop);
    }
    location = clean(location.slice(page[0].length));
  }
  if (doc.unavailable || doc.image || !text.trim()) return review('대조할 원문 텍스트를 읽지 못했습니다.');
  if (page && !location) return matched;
  const group = /^(?:제\s*)?([IVXLCDM]+)\s*(?:장\s*(?:제\s*)?|\.\s*)(\d+(?:\s*[·,、]\s*\d+)*)\s*절$/i.exec(location);
  const body = page ? text : original;
  if (group) return chapterSections(body, group[1].toUpperCase(), group[2]);
  const parts = location.split(separator).map(clean);
  const caption = parts.length === 2 && !location.includes('·') && captionId.exec(parts[1]);
  if (caption && /^\d+(?:\.\d+)+절?$/.test(parts[0])) return orderedTitles(body, [parts[0].replace(/절$/, '')], caption);
  return combine(parts.map(s => {
    const range = rangeOf(s);
    if (range) return captionId.test(range[0])
      ? combine(range.map(label => findInText(label, text, doc.cut))) : orderedTitles(body, range);
    if (/[~∼]/.test(s)) return review('검토 위치의 시작과 끝 번호를 확인해 주세요.');
    return findInText(s, text, doc.cut);
  }));
}

function inDocument(doc, location) {
  const original = norm(doc.text);
  if (location === '보고서 전체') {
    return doc.unavailable || doc.image || doc.cut || !original.replace(pdfMarker, '').trim()
      ? review('보고서 전체를 대조할 원문을 읽지 못했습니다.') : matched;
  }
  if (!doc.unavailable && !doc.image) {
    const imo = checkImoAnchor(location, original);
    if (imo) return imo;
  }
  const places = shortPlaces(location).split(/\s*[·,、/\r\n]\s*(?=PDF\s*\d+\s*[~∼-]|(?:PDF\s*)?(?:p(?:age)?\.?\s*\d+|\d+\s*(?:쪽|페이지)))/i);
  return combine(places.map(s => inPage(doc, original, s)));
}

// 전반을 평가할 때 먼저 살펴볼 곳. Word에서 줄바꿈이 공백으로 바뀌어도 같은 뜻으로 읽는다.
export const reportFocus = value => /^보고서\s*전체\s+참고\s+(.+)$/s.exec(String(value ?? '').trim())?.[1];

/** 문서 이름표가 여러 개면 마지막 이름표 뒤의 위치를 모두에게 적용한다.
 * 예를 들어 자문4-1·4-2 결론은 두 곳에서 결론을, 자문4-1 6.4·자문4-2 Ⅳ는 각각 한 곳을 찾는다. */
export function checkAnchor(location, { no, docs = [] } = {}) {
  const focus = reportFocus(location);
  const value = norm(focus || location);
  const check = (doc, where) => focus
    ? combine([inDocument(doc, '보고서 전체'), inDocument(doc, where)]) : inDocument(doc, where);
  if (!value) return error('검토 위치가 비어 있습니다.');
  if (!docs.length) return review('대조할 원문 자료가 없습니다.');
  const labels = [...value.matchAll(/(?:자문\s*(\d+)(?:\s*-\s*(\d+))?|자료\s*(\d+))((?:\s*[·,、]\s*(?:\d+\s*-\s*)?\d+(?![\d.]))*)/g)];
  if (!labels.length) {
    if (docs.length > 1) return error('자료가 여러 개입니다. 검토 위치 앞에 문서 번호를 적어 주세요.');
    return check(docs[0], clean(value));
  }
  if (clean(value.slice(0, labels[0].index))) return review('문서 번호와 검토 위치의 구분을 확인해 주세요.');
  const pending = new Set(), results = [];
  for (const [i, label] of labels.entries()) {
    const [, work, part, legacy, rest] = label;
    if (work && no && Number(work) !== Number(no)) return error('자문' + work + '은 현재 자문' + no + '과 번호가 다릅니다.');
    if (work && !part && docs.length > 1) return error('자문' + work + '의 문서 번호가 빠졌습니다.');
    const numbers = [part || legacy || '1', ...rest.split(/[·,、]/).slice(1)];
    for (const number of numbers) {
      const pieces = number.split('-').map(Number);
      if (pieces.length > 1 && pieces[0] !== Number(work)) return error('공통 검토 위치의 자문 번호가 서로 다릅니다.');
      const n = pieces.at(-1);
      const doc = docs.find((d, j) => (d.number ?? j + 1) === n);
      if (!doc) return error('문서 ' + n + '번은 이 자문 건에 없습니다.');
      pending.add(doc);
    }
    const where = clean(value.slice(label.index + label[0].length, labels[i + 1]?.index));
    if (!where) continue;
    for (const doc of pending) {
      const result = check(doc, where);
      if (result.state !== 'matched') results.push({ ...result, reason: (doc.tag || doc.name || '') + ' ' + result.reason });
    }
    pending.clear();
  }
  if (pending.size) return error('문서 번호 뒤에 검토 위치를 적어 주세요.');
  return combine(results);
}
