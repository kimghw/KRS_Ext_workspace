// 재검증 때는 처음에 발췌한 앞·중간·끝 대신 각 문항이 지정한 원문 주위를 먼저 읽는다.
import { sourcesOf } from './opiniondraft.js';
import { expandPlaces, printedSpans, reportFocus } from './opinionanchors.js';

// ‘자문4-1·4-2 결론’은 양쪽에서, ‘자문4-1 6.4·자문4-2 Ⅳ’는 각 문서에서 따로 찾는다.
function places(rows, doc, number) {
  const terms = new Set();
  const no = /^자문(\d+)/.exec(doc.tag)?.[1];
  const parts = tail => expandPlaces(tail.trim()).split(/[·/:;]/).map(p => p.trim()).filter(Boolean);
  for (const { location } of rows) {
    const focus = reportFocus(location);
    const value = String(focus || location || '').replace(/[ㆍ、,]/g, '·').replace(/[‐‑–—]/g, '-').replace(/[[\]【】“”‘’"'<>]/g, '');
    const labels = [...value.matchAll(/(?:자문\s*(\d+)(?:\s*-\s*\d+)?|자료\s*\d+)(?:\s*·\s*(?:\d+\s*-\s*)?\d+(?![\d.]))*/g)];
    if (!labels.length) {
      if (focus) terms.add('보고서 전체');
      parts(value).forEach(name => terms.add(name));
    }
    let pending = false;
    for (const [i, label] of labels.entries()) {
      const refs = sourcesOf(label[0]);
      pending ||= (!no || !label[1] || label[1] === no) && (!refs.length || refs.includes(number));
      const tail = value.slice(label.index + label[0].length, labels[i + 1]?.index);
      const names = parts(tail);
      if (!names.length) continue;
      if (pending && focus) terms.add('보고서 전체');
      if (pending) for (const name of names) terms.add(name);
      pending = false;
    }
  }
  return terms;
}

const escape = s => s.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&');
// PDF에서 '4 . 2'와 '표 4 - 2'처럼 끊어진 번호를 읽되 '4.2.1'이나 '표 4-20'은 구별한다.
const numberPattern = s => s.replace(/\s/g, '').replace(/[.-]/g, '[ \\t]*[$&][ \\t]*');
const end = '(?![a-z0-9]|[ \\t]*[.-][ \\t]*\\d)';
const contentsLine = (text, at) => /^[^\r\n]{0,60}(?:\.{3}|[·•]{3}|…)/.test(text.slice(at, at + 64));
function locate(text, place) {
  const caption = /^(표|table|그림|fig(?:ure)?\.?)\s*(\d+(?:[ \t]*[.-][ \t]*\d+)*)/i.exec(place);
  const section = /^(?:본문\s*)?(?:제\s*)?(\d+(?:\.\d+)*|[Ⅰ-ⅫIVXLCDM]+)\s*([장절조항편부]?)\.?$/i.exec(place);
  let pattern;
  if (caption) {
    const label = /^(표|table)$/i.test(caption[1]) ? '(?:표|table)' : '(?:그림|fig(?:ure)?\\.?)';
    pattern = label + '[ \\t]*' + numberPattern(caption[2]) + end;
  } else if (place === '목차') {
    pattern = '(?:목[ \\t]*차|table[ \\t]+of[ \\t]+contents)';
  } else if (section) {
    const n = numberPattern(section[1]), normalized = n.normalize('NFKC');
    const unit = section[2] === '절' && section[1].includes('.') ? '절?' : section[2];
    pattern = '(?:(?:제|§|section|chapter)[ \\t]*)?' + (normalized === n ? n : '(?:' + n + '|' + normalized + ')') + end
      + (unit ? '[ \\t]*' + unit : '');
    if (section[2] === '항') pattern = '(?:' + pattern + '|' + n + '\\t)';
  } else {
    pattern = [...place.replace(/\s/g, '')].map(escape).join('[ \\t]*');
  }
  // 본문의 참조 문구와 목차보다 실제 제목·캡션을 우선한다.
  const heading = new RegExp('(?:^|[【[(<])[ \\t]*' + pattern + '(?![을를은는와과에의]|[ \\t]*[~～∼])', 'gim');
  let hit;
  while ((hit = heading.exec(text))) {
    if (!contentsLine(text, hit.index)) return hit.index;
  }
  return new RegExp('(?:^|[^a-z\\d.-])' + pattern, 'im').exec(text)?.index;
}

// ‘18쪽 표 6-7’은 인쇄 번호도 남기고 지정된 면 안에서 표를 찾는다.
function collect(text, term, hits, spans) {
  const page = /^(PDF\s*)?(?:p(?:age)?\.?\s*(\d+)|(\d+)\s*(?:쪽|페이지))\s*/i.exec(term);
  let start = 0, stop = text.length;
  if (page) {
    const n = Number(page[2] || page[3]);
    term = term.slice(page[0].length);
    if (page[1]) {
      const marker = new RegExp('^[ \\t]*\\[PDF\\s*' + n + '\\s*쪽\\][ \\t]*$', 'im').exec(text);
      if (!marker) return;
      start = marker.index;
      hits.add(start);
      const next = text.indexOf('[PDF ', start + marker[0].length);
      if (next >= 0) stop = next;
    } else {
      const span = spans.get(n);
      if (!span) return;
      ({ start, stop } = span);
      hits.add(span.at);
      // 쪽수만 지정했을 때 하단의 번호뿐 아니라 해당 면의 본문도 발췌한다.
      if (!term) hits.add(start);
    }
    if (!term) return;
  }
  const at = locate(text.slice(start, stop), term);
  if (at != null) hits.add(start + at);
}

const gap = '\n…\n';
const samples = text => [0, text.length, Math.floor(text.length / 2)];

// 목차의 ‘결론 … 52’는 건너뛰고 부록 앞에 있는 실제 결론까지 남긴다.
function overviewHeadings(text) {
  let summary, contents, conclusion;
  for (const line of text.matchAll(/^[^\r\n]{1,100}$/gm)) {
    const title = line[0].trim().replace(/^[【[(<]?\s*(?:(?:제\s*)?(?:\d+(?:\.\d+)*|[Ⅰ-ⅫIVXLCDM]+(?![a-z]))\s*[장절.]?\s*)?/i, '');
    if (/\.{3}|[·•]{3}|…/.test(title)) continue;
    if (/^(?:요\s*약(?:\s*문)?|(?:executive\s+)?summary)(?:$|[\s:】\])>])/i.test(title)) summary ??= line.index;
    else if (/^(?:목\s*차|차\s*례|(?:table\s+of\s+)?contents)(?:$|[\s:】\])>])/i.test(title)) contents ??= line.index;
    else if (/^(?:결\s*론|conclusions?)(?:$|[\s:】\])>])/i.test(title)) conclusion = line.index;
  }
  return [summary, contents, conclusion].filter(at => at != null);
}

function anchors(text, terms) {
  const hits = new Set();
  const spans = printedSpans(text);
  let whole = false;
  for (const term of terms) {
    if (/^보고서\s*전체$/.test(term)) whole = true;
    else collect(text, term, hits, spans);
  }
  return { hits, whole, spans };
}

function around(text, { hits, whole }, limit) {
  // ‘보고서 전체’는 다른 단서가 있어도 세 구간을 확보한다. 표제 추적에는 실제 검색한 위치만 쓴다.
  if (whole) hits = new Set([...samples(text), ...hits, ...overviewHeadings(text)]);
  const points = hits.size ? [...hits] : samples(text);
  // 겹치는 구간은 한 번만 싣는다. 표와 절 제목 뒤의 설명을 조금 더 길게 남긴다.
  const count = Math.min(points.length, Math.max(1, Math.floor(limit / 16)));
  const width = Math.floor((limit - gap.length * (count - 1)) / count);
  const ranges = [];
  for (const at of points.slice(0, count).sort((a, b) => a - b)) {
    const start = Math.max(0, Math.min(at - Math.floor(width / 3), text.length - width));
    const prev = ranges.at(-1);
    if (prev && prev.end >= start) prev.end = start + width;
    else ranges.push({ start, end: start + width });
  }
  return ranges.map(r => text.slice(r.start, r.end)).join(gap);
}

// opinionInput이 바꿔도 되는 사본만 돌려준다. 문서 번호와 순서는 그대로 둔다.
function limited(docs, max, excerpt) {
  const result = docs.map(d => ({ ...d }));
  let room = Math.max(0, Math.floor(max));
  const order = result.map((doc, i) => ({ doc, number: doc.number ?? i + 1, size: doc.text?.length || 0 }));
  order.sort((a, b) => a.size - b.size);
  for (const [i, { doc, number, size }] of order.entries()) {
    const share = Math.floor(room / (order.length - i));
    if (size > share) {
      doc.text = share ? excerpt(doc, number, share) : '';
      doc.cut = true;
    }
    room -= doc.text?.length || 0;
  }
  return result;
}

/** 재검증은 현재 위치를 중심으로 발췌한다. */
export function focusedDocs(docs, rows, max = 60_000) {
  return limited(docs, max, (doc, n, share) => around(doc.text, anchors(doc.text, places(rows, doc, n)), share));
}

// 질문의 조사와 상투적인 표현을 빼고 약어와 전문용어를 남긴다.
function keywords(question) {
  const words = String(question ?? '').normalize('NFKC').toLowerCase().match(/[가-힣]+|[a-z0-9]+/g) || [];
  return [...new Set(words
    .filter(w => !/(?:는가|한가|인가|했나|하나|나요|니까)$/.test(w))
    .map(w => w.replace(/(?<=[가-힣]{2})(?:에서|으로|부터|까지|[이가은는의을를과와에로])$/, ''))
    .filter(w => w.length >= 2 && !/^(?:대한|위한|따른|관련|통해|있는|각각|충분히|명확히|적절히|문서|본문|보고서|경우)$/.test(w)))]
    .sort((a, b) => b.length - a.length);
}

// 가까운 곳에 질문의 서로 다른 단어가 많이 모일수록 우선한다. 같은 단어의 반복은 한 번만 센다.
function bestPassage(text, words) {
  if (!words.length) return;
  const pattern = new RegExp(words.map(w => [...w].join('[ \\t]*')).join('|'), 'gi');
  const recent = new Map();
  let best = 0, at;
  for (const m of text.matchAll(pattern)) {
    const key = m[0].replace(/\s/g, '').toLowerCase();
    recent.set(key, m.index);
    let score = 0, first = m.index;
    for (const [word, pos] of recent) {
      if (pos < m.index - 240) recent.delete(word);
      else {
        score += Math.min(word.length, 8) + 2;
        first = Math.min(first, pos);
      }
    }
    if (score <= best || contentsLine(text, m.index)) continue;
    best = score;
    at = first;
    if (recent.size === words.length) break;
  }
  return at;
}

/** 보정할 때는 문서 번호 자체도 틀릴 수 있어 질문의 단서를 모든 원문에서 다시 찾는다.
 * 번호나 제목을 추정하지 않고 실제로 나온 쪽 표시와 가까운 표제도 함께 싣는다. */
export function repairDocs(docs, rows, max = 60_000) {
  const queries = [...new Set(rows.map(r => r.question))].map(keywords);
  return limited(docs, max, (doc, n, share) => {
    const { text } = doc;
    const selected = anchors(text, places(rows, doc, n));
    const { hits } = selected;
    for (const words of queries) {
      const at = bestPassage(text, words);
      if (at != null) hits.add(at);
    }
    const titles = /^[ \t]*(?:\[PDF\s*\d+쪽\]|[【[(<]?(?:표|그림|Table|Fig(?:ure)?\.?)\s*(?:[a-z]-)?\d+|제\s*\d+\s*[장절조]|\d+(?:[ \t]*\.[ \t]*\d+)+\s|[Ⅰ-Ⅻ]+[. ]|부록|부속서|Annex\b)/gim;
    let m = titles.exec(text), page, title;
    for (const at of [...hits].sort((a, b) => a - b)) {
      while (m && m.index <= at) {
        if (m[0].includes('[PDF')) page = m.index;
        else title = m.index;
        m = titles.exec(text);
      }
      if (page != null) hits.add(page);
      if (title != null && at - title < 4000) hits.add(title);
      for (const span of selected.spans.values()) {
        if (span.start <= at && at < span.stop) { hits.add(span.at); break; }
      }
    }
    return around(text, selected, share);
  });
}
