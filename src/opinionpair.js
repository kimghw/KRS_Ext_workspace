// 두 시험보고서의 질문별 근거. 파일 순번을 쪽수로 쓰지 않고 실제 본문을 찾은 면의 인쇄 번호를 쓴다.
import { checkAnchor, printedPages } from './opinionanchors.js';

// 충전 상태별 시험자료는 쪽수를 글자 대신 윤곽선으로 그렸다. 90면의 하단을 눈으로 대조한
// 원본에만 적용한다. 같은 이름의 다른 판본이나 표지를 바꾼 파일에 번호를 추정해 붙이지 않는다.
const verified = 'cc936d090555423fc9421c84c6f9e15ee0648a56a36638e7a331a09cef316d27';
export async function verifiedFooters(bytes) {
  if (bytes.byteLength !== 15550451 || !globalThis.crypto?.subtle) return null;
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  if (Array.from(hash, n => n.toString(16).padStart(2, '0')).join('') !== verified) return null;
  // 표지·결재면 2장, 인쇄 1~39쪽, 두 번째 표지·결재면 2장, 인쇄 40~86쪽.
  return [null, null, ...Array.from({ length: 39 }, (_, i) => i + 1),
    null, null, ...Array.from({ length: 47 }, (_, i) => i + 40)];
}

// 각 항목의 제목이나 설명이 있는 면을 따로 찾아, 두 문서에 같은 장 번호를 강제하지 않는다.
const overview = /^1\. 연구 개요/m;
const purpose = /^2\. 연구 목적/m;
const subjects = /^3\. 실험 대상 및 조건/m;
const summary = /^REPORT SUMMARY/m;
const standard = /^Fig\. 2 KOSHA GUIDE/m;
const method = /^6\.3 SOC별/m;
const findings = /^Table 16 Overpressure/m;
const conclusion = /^7\. 결론/m;
const scenarios = /^Ⅰ\. 실증시험 시나리오/m;
const specs = /^Table 1 배터리팩 화재구현 시스템 상세 제원/m;
const procedure = /^Ⅲ\. 실증시험 절차/m;
const comparison = /^<.*배터리팩 SOC에 따른 최대 열방출율/m;
const transfer = /^\(7\) 시나리오에 따른 외부전이 온도, 열유속 결과/m;
const rationale = /^Table 2 외부전이 성능확인 시스템 상세 제원/m;
const analysis = /^3\.2 열폭주/m;
const selection = /^6\.1 폭발 시나리오 선정/m;
const calculation = /^Fig\. 4 Step-by-Step/m;
const flow = /^Fig\. 6 Explosion Test Flow/m;
const contents = /^Table of Contents\s*$/mi;
const contentsKo = /^목[ \t]*차\s*$/m;
const captions = new Map([
  [overview, '연구 개요'], [purpose, '연구 목적'], [subjects, '3.1절'],
  [analysis, '3.2절'], [standard, '그림 2'], [calculation, '그림 4'], [flow, '그림 6'],
  [selection, '6.1절'], [method, '6.3절'], [findings, '표 16'], [conclusion, '결론'],
  [scenarios, '실증시험 시나리오'], [specs, '표 1'], [procedure, '실증시험 절차'],
  [rationale, '표 2'], [comparison, 'Peak HRR'], [transfer, '외부전이'],
  [contents, '목차'], [contentsKo, '목차'],
]);

// 영역별 1~3은 공통, 4~5는 각 보고서 하나씩. 21~24는 구성과 표현 전체를 검토한다.
const anchors = [
  [[overview], [scenarios]],
  [[purpose], [scenarios]],
  [[subjects], [scenarios, specs]],
  [[overview, selection], [scenarios]],
  [[subjects, analysis], [specs]],
  [[standard, /공개된 ISO 10156/], [rationale, /선적을 위한 차량의 배치 간격/]],
  [[standard], [procedure]],
  [[method], [transfer]],
  [[analysis, method], [procedure]],
  [[standard, /공개된 ISO 10156/], [rationale]],
  [[calculation, findings], [comparison, /열유속 측정 결과도/]],
  [[/^Table 16은/m, findings, conclusion], [comparison, transfer]],
  [[findings, conclusion], [comparison, transfer]],
  [[/공개된 ISO 10156/, conclusion], [/열전대 오류/, /더 크게 영향을 끼쳤을/]],
  [[summary, conclusion], [rationale, transfer]],
  [[summary, conclusion], [comparison, transfer]],
  [[contents], [contentsKo]],
  [[purpose, conclusion], [scenarios, comparison]],
  [[findings], [specs]],
  [[flow, findings], [comparison, transfer]],
];

// 이름표와 인쇄 쪽수를 우선 보존하고, 칸에 들어가는 만큼 실제 소제목과 도표 번호를 붙인다.
function describe(parts, limit, scope) {
  if (scope && parts.some(p => !p.hits.length)) return scope;
  const format = () => (scope ? '보고서 전체\n참고 ' : '') + parts.map(({ tag, hits }) => {
    if (!hits.length) return tag + ' 위치 확인';
    const groups = new Map();
    for (const { page, caption } of hits) {
      if (!groups.has(caption)) groups.set(caption, []);
      groups.get(caption).push(page);
    }
    return tag + ' ' + [...groups].map(([label, pages]) => pages.join('·') + '쪽' + (label ? ' ' + label : '')).join('/');
  }).join('·');
  const labels = [...new Set(parts.flatMap(p => p.hits.map(h => h.caption)).filter(Boolean))];
  // 긴 설명부터 줄인다. 길이가 같으면 문항의 첫 근거를 남긴다.
  const fit = () => {
    const s = format();
    return s.length <= limit ? s : s.replace(/(표|그림) (?=\d)/g, '$1');
  };
  let value = fit();
  for (const label of labels.reverse().sort((a, b) => b.length - a.length)) {
    if (value.length <= limit) break;
    for (const { hits } of parts) for (const hit of hits) if (hit.caption === label) hit.caption = '';
    value = fit();
  }
  return value.length <= limit ? value : scope || parts.map(p => p.tag + ' 위치 확인').join('·');
}

export function pairReferences(files, no, reversed, limit) {
  const docs = files.map((file, i) => {
    const text = file.text || '';
    const numbers = file.cut ? new Map() : printedPages(text);
    const pages = text.split(/^\[PDF (\d+)쪽\]$/m);
    const body = [];
    for (let k = 1; k < pages.length; k += 2) {
      const n = numbers.get(Number(pages[k]));
      if (!n) continue;
      body.push([n, pages[k + 1].split('\n').filter(line => !/[.·]{4}/.test(line)).join('\n')]);
    }
    const tag = no ? '자문' + no + '-' + (i + 1) : '자료' + (i + 1);
    return (patterns, sample) => {
      const hits = new Map();
      for (const pattern of patterns) {
        const matches = body.filter(([, s]) => pattern.test(s));
        if (!matches.length || matches.length > 2) return { tag, hits: [] };
        // 전체 검토에는 비교할 한 사례를 고른다. 두 분권의 목차는 모두 안내한다.
        for (const [page] of sample && pattern !== contentsKo ? matches.slice(0, 1) : matches) {
          const label = captions.get(pattern);
          const caption = label && checkAnchor(page + '쪽 ' + label, { docs: [file] }).state === 'matched' ? label : '';
          hits.set(page, { page, caption });
        }
      }
      return { tag, hits: [...hits.values()].sort((a, b) => a.page - b.page) };
    };
  });
  return (area, index, scope) => {
    const row = anchors[area * 4 + Math.min(index, 3)];
    const assigned = index < 3 ? [0, 1] : [index - 3];
    return describe(assigned.map(i => docs[i](row[reversed ? 1 - i : i], !!scope)), limit, scope);
  };
}
