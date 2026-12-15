// 한 문항의 검토 위치를 해당 자문 건의 원문에 대조한다. 질문의 적합성은 여기서 판단하지 않는다.
const norm = s => String(s ?? '').replace(/ㆍ/g, '·').normalize('NFKC').replace(/[−‐‑–—]/g, '-').trim();
const clean = s => s.replace(/^[\s·、,/:;[\]【】“”‘’"'<>]+|[\s·、,/:;[\]【】“”‘’"'<>]+$/g, '');
const error = reason => ({ state: 'error', reason });
const review = reason => ({ state: 'review', reason });
const matched = { state: 'matched', reason: '지정한 원문에서 검토 위치를 찾았습니다.' };
const combine = results => results.find(r => r.state === 'error') || results.find(r => r.state === 'review') || matched;
const numberEnd = '(?![0-9A-Za-z]|[.-]\\d)'; // 표 3과 표 30, 3-1, 3.1은 서로 다른 위치다.
const escapeNumber = n => n.replace(/\./g, '\\.');
const pdfMarker = /^[ \t]*\[PDF\s*(\d+)\s*쪽\][ \t]*$/gim;

function findInText(location, text, partial) {
  const missing = () => (partial ? review : error)('‘' + location + '’ 위치를 ' + (partial ? '읽은 부분에서' : '원문에서') + ' 찾지 못했습니다.');
  const has = pattern => new RegExp(pattern, 'im').test(text);
  const caption = /^(표|table|그림|fig(?:ure)?\.?)\s*(\d+(?:[.-]\d+)*)$/i.exec(location);
  if (caption) {
    const label = /^(표|table)$/i.test(caption[1]) ? '(?:표|table)' : '(?:그림|fig(?:ure)?\\.?)';
    const pattern = label + '\\s*' + escapeNumber(caption[2]) + numberEnd;
    if (has('(?:^|[【[(<])[ \\t]*' + pattern + '(?![을를은는과와에의])')) return matched;
    if (has('(?:^|[^가-힣a-z])' + pattern)) return review('‘' + location + '’을 인용한 문구인지 실제 제목인지 확인해 주세요.');
    return missing();
  }

  // 장·절·항의 번호는 본문 속 측정값이나 그림 번호와 구별한다.
  const section = /^(?:본문\s*)?(?:제\s*)?(\d+(?:\.\d+)*|[IVXLCDM]+)\s*(장|절|조|항|편|부)$/i.exec(location);
  if (section) {
    const n = escapeNumber(section[1]), unit = section[2];
    if (has('(?:^|[^a-z\\d.-])(?:제\\s*)?' + n + '\\s*' + unit)) return matched;
    if (unit === '항' && has('^\\s*' + n + '\\t')) return matched;
    if (has('^\\s*' + n + numberEnd + '(?:\\.|\\s)')) return review('번호가 가리키는 장·절·항을 확인해 주세요.');
    return missing();
  }
  if (/^(?:\d+(?:\.\d+)+|[IVXLCDM]+)\.?$/i.test(location)) {
    const n = escapeNumber(location.replace(/\.$/, ''));
    if (has('^[ \\t]*(?:(?:제|§|section|chapter)\\s*)?' + n + numberEnd + '(?:$|[\\s.:)장절조항])')) return matched;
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

function inPage(doc, original, location) {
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
      // [PDF n쪽]은 추출 순서다. 인쇄된 번호의 단서로 쓰지 않는다.
      const printed = new RegExp('^\\s*(?:-\\s*' + n + '\\s*-|(?:page|p\\.)\\s*' + n + '|' + n + '\\s*(?:쪽|페이지))\\s*$', 'im');
      const pages = original.replace(pdfMarker, '\f').split('\f').filter(s => printed.test(s));
      if (pages.length !== 1) return review('인쇄된 ' + n + '쪽을 확인해 주세요. PDF 순서라면 PDF ' + n + '쪽으로 적어 주세요.');
      text = pages[0];
    }
    location = clean(location.slice(page[0].length));
  }
  if (doc.unavailable || doc.image || !text.trim()) return review('대조할 원문 텍스트를 읽지 못했습니다.');
  if (page && !location) return matched;
  const parts = location.split(/\s*[·,、/]\s*/).map(clean);
  return combine(parts.map(s => findInText(s, text, doc.cut)));
}

function inDocument(doc, location) {
  const original = norm(doc.text);
  const places = location.split(/\s*[·,、/]\s*(?=(?:PDF\s*)?(?:p(?:age)?\.?\s*\d+|\d+\s*(?:쪽|페이지)))/i);
  return combine(places.map(s => inPage(doc, original, s)));
}

/** 문서 이름표가 여러 개면 마지막 이름표 뒤의 위치를 모두에게 적용한다.
 * 예를 들어 자문4-1·4-2 결론은 두 곳에서 결론을, 자문4-1 6.4·자문4-2 Ⅳ는 각각 한 곳을 찾는다. */
export function checkAnchor(location, { no, docs = [] } = {}) {
  const value = norm(location);
  if (!value) return error('검토 위치가 비어 있습니다.');
  if (!docs.length) return review('대조할 원문 자료가 없습니다.');
  const labels = [...value.matchAll(/(?:자문\s*(\d+)(?:\s*-\s*(\d+))?|자료\s*(\d+))((?:\s*[·,、]\s*(?:\d+\s*-\s*)?\d+(?![\d.]))*)/g)];
  if (!labels.length) {
    if (docs.length > 1) return error('자료가 여러 개입니다. 검토 위치 앞에 문서 번호를 적어 주세요.');
    return inDocument(docs[0], clean(value));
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
      const result = inDocument(doc, where);
      if (result.state !== 'matched') results.push({ ...result, reason: (doc.tag || doc.name || '') + ' ' + result.reason });
    }
    pending.clear();
  }
  if (pending.size) return error('문서 번호 뒤에 검토 위치를 적어 주세요.');
  return combine(results);
}
