// 자문 건 한 개의 본문만 읽어 25문항을 만든다. 자문위원 명단·답변·서명은 읽기 입력에 넣지 않는다.
// 제목과 배점은 화면이 정한다. Claude는 문서 종류·범위와 검토 위치·질문만 돌려준다(references/input.yaml).
import { officeText, officeKind, unzipEntries } from './officetext.js';
import { tuneOf } from './tasktune.js';

export const OPINION_LIMITS = Object.freeze({ title: 72, scope: 34, area: 22, location: 16, question: 61 });
const INPUT_MAX = tuneOf('consultOpinion').inputMax;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const short = (s, n) => s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…';

// 기본 문항의 앞 칸은 원문에서 찾을 주제다. 위치를 모르면 임의의 쪽수나 조항을 쓰지 않는다.
const composition = ['문장 구성과 내용 전개', [
  ['목적·범위', '문서의 목적과 적용 범위를 처음 읽는 사람도 파악할 수 있는가?'],
  ['배경·필요성', '배경 설명을 읽고 검토가 필요한 이유를 이해할 수 있는가?'],
  ['절차·방법', '단계별로 무엇을 어떻게 확인하는지 순서대로 설명했는가?'],
  ['기준·조건', '판단에 필요한 조건과 예외를 구분해 설명했는가?'],
  ['요약·결론', '앞에서 제시한 근거가 마지막에 내린 판단으로 자연스럽게 이어지는가?'],
]];
const terms = ['전문용어와 약어의 적절성', [
  ['용어·정의', '주요 용어의 뜻과 적용 범위를 분명히 밝혔는가?'],
  ['약어·약칭', '약어를 처음 사용할 때 원래 명칭을 함께 적었는가?'],
  ['명칭·분류', '이름이 비슷한 개념의 차이를 실제 사례로 구분할 수 있는가?'],
  ['단위·기호', '수치에 사용한 단위와 기호의 뜻을 설명했는가?'],
  ['본문·부록', '같은 대상을 가리키는 용어와 표기를 일관되게 사용했는가?'],
]];
const visuals = ['표·그림 설명의 적절성과 가독성', [
  ['표·제목', '표의 제목과 행·열 이름을 보고 비교 대상을 알 수 있는가?'],
  ['표·단위', '단위와 주석만으로 수치의 의미와 적용 조건을 이해할 수 있는가?'],
  ['그림·설명', '그림의 설명을 읽고 본문과의 관계를 파악할 수 있는가?'],
  ['그림·범례', '축 이름·눈금·범례가 선명해 조건별 차이를 비교하기 쉬운가?'],
  ['본문·참조', '본문에서 언급한 표와 그림을 번호로 찾고 내용을 대조할 수 있는가?'],
]];
const readability = ['자료의 설명과 가독성', [
  ['제목·목차', '제목과 소제목만으로 각 부분의 주제를 파악할 수 있는가?'],
  ['단락·구성', '한 단락 안에서 중심 내용과 보충 설명을 구분할 수 있는가?'],
  ['자료·설명', '제시한 자료와 본문의 설명을 서로 대조할 수 있는가?'],
  ['조건·비교', '비교 대상마다 같은 기준으로 차이를 설명했는가?'],
  ['참조·출처', '참조 표시를 따라가면 인용한 원자료를 찾을 수 있는가?'],
]];
const evidence = ['국제표준과의 적합성', [
  ['표준·협약', '인용한 국제표준이나 협약이 검토 대상에 적용되는 근거를 밝혔는가?'],
  ['인용·근거', '인용한 문구와 수치가 출처의 원문과 일치하는가?'],
  ['개정·시행', '적용한 기준의 판본과 시행 시점을 확인할 수 있는가?'],
  ['요건·예외', '요건을 적용하는 조건과 적용하지 않는 경우를 구분했는가?'],
  ['권고·의무', '의무로 지켜야 할 요건과 권고 사항을 명확히 구분했는가?'],
]];
const practice = ['가이드라인의 현장 활용도', [
  ['대상·담당', '현장 담당자가 자신의 역할과 책임 범위를 확인할 수 있는가?'],
  ['점검·절차', '단계마다 언제 무엇을 확인하고 기록해야 하는지 제시했는가?'],
  ['적용·사례', '작업 여건이 달라질 때 어떤 기준을 적용할지 판단할 수 있는가?'],
  ['조치·대응', '판단이 어려울 때 보고할 대상과 후속 조치를 제시했는가?'],
  ['부록·점검표', '현장 점검이나 교육에 바로 활용할 수 있도록 내용을 정리했는가?'],
]];
const results = ['시험 결과의 해석과 활용도', [
  ['시험·조건', '시험 대상과 조건을 밝혀 결과를 해석할 범위를 정했는가?'],
  ['결과·비교', '조건별 결과를 같은 척도로 비교하고 차이를 설명했는가?'],
  ['계산·측정', '계산한 값과 직접 측정한 값을 구분해 제시했는가?'],
  ['오차·한계', '측정 오차와 시험 조건의 한계가 해석에 미치는 영향을 설명했는가?'],
  ['결론·활용', '결과를 현장에 적용할 수 있는 범위와 추가로 확인할 점을 밝혔는가?'],
]];
const imoAreas = [
  ['제출 목적·대상과 정보 공유의 필요성', [
    ['표지·요약문', '이번 회기에 어느 위원회에 어떤 정보를 전달하는지 분명한가?'],
    ['요약문·본문', '이 정보를 지금 공유할 필요가 있는 이유를 설명했는가?'],
    ['제목·요약문', '제목과 요약문이 제출 목적을 같은 의미로 전달하는가?'],
    ['배경·본문', '기존 자료와 비교해 이번에 새로 제공하는 정보가 분명한가?'],
    ['본문·의제', '회원국이 논의에 활용할 수 있는 정보를 구체적으로 제시했는가?'],
  ]],
  ['관련 협약과 IMO 논의 경과 및 현황', [
    ['배경·협약', '관련 협약과 검토 중인 사항을 구분해 설명했는가?'],
    ['배경·경과', '앞선 회기의 결정과 논의 경과를 순서대로 제시했는가?'],
    ['관련 문서', '인용한 문서 번호와 해당 회기의 논의 내용이 일치하는가?'],
    ['의제·본문', '현재 의제와 제출 자료의 관련성을 구체적으로 설명했는가?'],
    ['본문·논의', '합의한 내용과 추가 논의가 필요한 사항을 구분했는가?'],
  ]],
  ['IMO 정보문서의 구성·문체·용어', [
    ['표지', '회기와 의제 번호, 문서 구분, 제출국을 형식에 맞게 표시했는가?'],
    ['요약표', '요약표에서 핵심 내용과 관련 문서를 쉽게 찾을 수 있는가?'],
    ['본문·부속서', '본문에는 요지를 담고 세부 근거는 부속서에서 찾기 쉽게 배치했는가?'],
    ['용어·약어', '영문 용어와 약어를 선행 문서와 일관되게 사용했는가?'],
    ['요약문·본문', '관찰 사실과 작성자의 해석을 간결하고 중립적인 문체로 구분했는가?'],
  ]],
  ['핵심 메시지와 결론·조치 요청', [
    ['제목·요약문', '제목과 요약문만으로 핵심 메시지를 한 문장으로 설명할 수 있는가?'],
    ['논의·본문', '진행 중인 논의에 이 자료가 어떤 의미가 있는지 밝혔는가?'],
    ['결론', '회원국이 주목해야 할 사실을 결론에서 구체적으로 제시했는가?'],
    ['요약문·결론', '결론이 제출 목적에 부합하며 본문의 근거로 뒷받침되는가?'],
    ['요약표·요청', '위원회에 요청하는 조치가 요약표와 본문에서 일치하는가?'],
  ]],
  ['국내 산업계 의견과 기술 근거의 반영', [
    ['배경·본문', '국내 산업계가 중요하게 보는 쟁점을 설명했는가?'],
    ['본문·결론', '서로 다른 이해관계자의 의견을 균형 있게 반영했는가?'],
    ['본문·부속서', '본문에서 인용한 수치와 시험 조건이 부속서의 근거와 일치하는가?'],
    ['표·그림', '표와 그림의 제목·범례·주석으로 핵심 결과를 확인할 수 있는가?'],
    ['부속서·한계', '제시한 근거를 일반화할 때 주의해야 할 한계를 밝혔는가?'],
  ]],
];

function areasOf(kind) {
  if (kind === 'imo') return imoAreas;
  if (kind === 'guide') return [composition, terms, visuals, evidence, practice];
  if (kind === 'report') return [composition, terms, visuals, ['국제표준과의 적합성 및 인용 근거', evidence[1]], results];
  return [composition, terms, readability, ['판단 기준과 근거', [
    ['기준·근거', '어떤 기준을 선택했고 왜 그 기준을 썼는지 설명했는가?'],
    ['출처·인용', '인용한 문구와 수치가 출처의 원문과 일치하는가?'],
    ['자료·시점', '자료의 수집 시점과 대상 범위를 확인할 수 있는가?'],
    ['조건·예외', '판단에 영향을 미치는 예외와 한계를 설명했는가?'],
    ['사실·의견', '확인된 사실과 작성자의 의견을 구분해 제시했는가?'],
  ]], ['실무 활용도', [
    ['대상·적용', '어떤 업무에 적용할 수 있는지 구체적으로 밝혔는가?'],
    ['사례·예시', '제시한 사례로 실제 업무에서의 판단 과정을 이해할 수 있는가?'],
    ['검토·결정', '각 선택지의 장단점을 같은 기준으로 비교할 수 있는가?'],
    ['추진·계획', '후속 작업을 맡을 사람과 실행 시점을 확인할 수 있는가?'],
    ['보완·과제', '실행 전에 더 확인할 사항과 그 이유를 제시했는가?'],
  ]]];
}

function kindOf(text) {
  if (/IMO\s*(?:제출용\s*)?정보\s*문서|\b(?:MSC|MEPC|SSE|CCC|NCSR|SDC|PPR|III|FAL|LEG|HTW|ISWG)\s*\d+\s*\/\s*INF\b|IMO\s+information\s+paper/i.test(text)) return 'imo';
  if (/가이드라인|지침|안내서|매뉴얼|\bguidelines?\b/i.test(text)) return 'guide';
  return /결과\s*보고|기술\s*보고|시험|실험|실증|연구\s*보고|test\s+report/i.test(text) ? 'report' : 'other';
}

function titleOf(work) {
  const name = clean(work?.report).replace(/^(?:\[\s*자문\s*\d+\s*(?:-\s*\d+\s*)?\]\s*)?(?:본문\s*(?:\d+\s*)?[-–—_:：]\s*)?/, '')
    .replace(/\.(?:pdf|docx|hwpx|pptx|xlsx|txt|md)$/i, '').trim();
  return short(name || clean(work?.topic) || '자문 대상 문서', OPINION_LIMITS.title);
}
const hasTable = (body) => /(?:표|table)\s*\d/i.test(body);
const hasFigure = (body) => /(?:그림|fig(?:ure|\.))\s*\d/i.test(body);

function basic(work, body = '', kind) {
  const topic = clean(work?.topic), title = titleOf(work);
  if (!kind) {
    const named = kindOf(title + ' ' + topic), opening = kindOf(body.slice(0, 1500));
    kind = named === 'other' || opening === 'imo' ? opening : named;
  }
  const areas = structuredClone(areasOf(kind));
  if (body && (kind === 'guide' || kind === 'report')) {
    const table = hasTable(body), figure = hasFigure(body);
    if (!table && !figure) areas[2] = structuredClone(readability);
    else if (!figure) {
      areas[2][1][2] = ['표·설명', '표의 설명을 읽고 본문과의 관계를 파악할 수 있는가?'];
      areas[2][1][3] = ['표·수치', '항목별 수치를 쉽게 비교할 수 있게 행과 열을 배치했는가?'];
      areas[2][1][4] = ['본문·표', '본문에서 언급한 표를 번호로 찾고 내용을 대조할 수 있는가?'];
    } else if (!table) {
      areas[2][1][0] = ['그림·제목', '그림의 제목과 표시를 보고 비교 대상을 알 수 있는가?'];
      areas[2][1][1] = ['그림·주석', '주석과 기호만으로 자료의 의미와 적용 조건을 이해할 수 있는가?'];
      areas[2][1][4] = ['본문·그림', '본문에서 언급한 그림을 번호로 찾고 내용을 대조할 수 있는가?'];
    }
  }
  return { title, scope: short(topic || scopeOf(body), OPINION_LIMITS.scope), areas, imo: kind === 'imo' };
}

function scopeOf(body) {
  const chapters = [...new Set(Array.from(body.matchAll(/^제\s*(\d+)\s*장/gm), (m) => +m[1]))];
  const annexes = [...new Set(Array.from(body.matchAll(/^부록\s*([A-Z])/gm), (m) => m[1]))];
  if (!chapters.length || !chapters.every((n, i) => n === chapters[0] + i)) return '본문 전체';
  const span = chapters.length === 1 ? chapters[0] : chapters[0] + '~' + chapters.at(-1);
  return '제' + span + '장' + (annexes.length ? ' 및 부록 ' + annexes.join('·') : '');
}

/** 새 양식은 매번 독립적인 배열을 갖는다. */
export function blankOpinion(work) {
  return basic(work);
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
    const { pages, total } = await read(bytes);
    if (usable(pages.join(''))) {
      return { text: pages.map((p, i) => '[PDF ' + (i + 1) + '쪽]\n' + p).join('\n'), total, cut: total > pages.length };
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
    let page = '', section = '', annex = false;
    for (const line of doc.text.split('\n')) {
      const s = clean(line);
      if (!s || /\.{4}/.test(s)) continue;
      if (/^\[PDF \d+쪽\]$/.test(s)) { page = s.slice(1, -1); section = ''; continue; }
      if (/^-\s*\d+\s*-$/.test(s)) { page = s.match(/\d+/)[0] + '쪽'; continue; }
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
  if (!points.length) return;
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
      if (!point) continue;
      row[0] = point.key;
      used.add(point.key);
      const h = point.heading?.replace(/^[】)\]>]\s*/, '');
      if (h && /^[가-힣][가-힣A-Za-z\d ·\-/]{0,14}[가-힣A-Za-z]$/.test(h) && h.length + row[1].length + 5 <= OPINION_LIMITS.question) {
        row[1] = '‘' + h + '’에서 ' + row[1];
      }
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

/**
 * 자료가 둘 이상인 건의 문항 배분 — 공통 5문항(영역마다 첫 문항), 남은 20문항은 자료마다 고르게(둘이면 10 · 10, 남는 몫은 분량이 많은 자료).
 * (2026-12-15 "자문에 2건의 문서가 있을때 … 공통 5개 정도 하고 각기10개씩 각 문서 별로" — 지침은 references/input.yaml consultOpinion.)
 * 자료 하나만 가리키면 그 자료의 문항, 둘 이상을 가리키거나 자료 표시가 없으면 공통으로 센다. 어긋나면 담당자가 보도록 까닭을, 맞으면 ''.
 */
export function spreadNote(rows, docs) {
  const nums = docs.map((d) => d.number);
  if (nums.length < 2 || rows.some((r) => !r)) return '';
  const count = new Map([[0, 0], ...nums.map((n) => [n, 0])]);
  for (const [location] of rows) {
    const refs = sourcesOf(location).filter((n) => nums.includes(n));
    const key = refs.length === 1 ? refs[0] : 0;
    count.set(key, count.get(key) + 1);
  }
  const low = Math.floor(20 / nums.length), high = Math.ceil(20 / nums.length);
  if (count.get(0) === 5 && nums.every((n) => count.get(n) >= low && count.get(n) <= high)) return '';
  const per = low === high ? '문서마다 ' + low : '문서마다 ' + low + '~' + high;
  const tagOf = (n) => docs.find((d) => d.number === n).tag || '자료' + n;
  return '문서별 문항이 공통 ' + count.get(0) + ' · ' + nums.map((n) => tagOf(n) + ' ' + count.get(n)).join(' · ')
    + '입니다 — 지침(공통 5 · ' + per + ')과 다릅니다. 검토 위치와 문항을 확인해 주세요.';
}

// 문항 수가 틀리면 영역을 가릴 수 없다. 차례가 맞으면 중복되거나 길어서 잘린 문항만 기본 질문으로 보완한다.
function fromAnswer(work, { kind, scope, questions }, body, docs, notes) {
  if (!['guide', 'report', 'imo', 'other'].includes(kind) || !clean(scope) || questions?.length !== 25) {
    throw new Error('응답에 검토 위치와 서로 다른 질문 25개가 필요합니다');
  }
  const form = basic(work, body, kind);
  form.scope = short(clean(scope), OPINION_LIMITS.scope);
  const seen = new Set(), missing = [];
  const rows = questions.map((row, i) => {
    const loc = clean(row?.location), q = clean(row?.question);
    if (!loc || loc.length > OPINION_LIMITS.location || !/.[?？]$/.test(q) || q.length > OPINION_LIMITS.question || seen.has(q)) {
      missing.push(i + 1);
      return null;
    }
    seen.add(q);
    return [loc, q];
  });
  if (!seen.size) throw new Error('평가 질문을 읽지 못했습니다');
  if (missing.length) {
    markLocations(form, docs);
    notes.push(missing.join('·') + '번은 기본 문항으로 보완했습니다. 검토 위치와 질문을 확인해 주세요.');
  }
  const spread = spreadNote(rows, docs);
  if (spread) notes.push(spread);
  rows.forEach((row, i) => { if (row) form.areas[Math.floor(i / 5)][1][i % 5] = row; });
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
export async function draftOpinion({ work = {}, ask, progress = () => {}, onSources, ...args }) {
  const material = await opinionSources({ ...args, work, progress });
  onSources?.(material);
  const { views, notes } = material;
  const docs = material.docs.filter(d => !d.unavailable).map(d => ({ ...d }));
  const input = docs.length ? opinionInput(work, docs) : '';
  const body = docs.map((d) => d.text).join('\n').trim();
  if (docs.some((doc) => doc.cut)) notes.push('분량이 길어 일부를 발췌했습니다');
  if (input && ask) {
    progress({ step: 'ask', total: docs.length });
    try {
      const got = await ask(input, views);
      if (!got?.data) throw new Error(got?.fails?.[0] || 'Claude 연결이 없습니다');
      const form = fromAnswer(work, got.data, body, docs, notes);
      return { form, generated: true, warning: notes.join(' · ') };
    } catch (e) {
      notes.push(short(clean(e.message), 140));
    }
  }
  const form = basic(work, body);
  markLocations(form, docs);
  const reason = notes.join(' · ');
  const warning = ['기본 문항입니다. 검토 위치와 질문을 원문에 맞게 확인해 주세요.', reason].filter(Boolean).join(' · ');
  return { form, generated: false, warning, reason };
}
