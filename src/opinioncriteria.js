export const REPORT_TYPES = Object.freeze({
  auto: '자동 판별', report: '기술보고서', analysis: '분석보고서', trend: '국제동향',
  guide: '가이드라인·지침', imo: 'IMO 정보문서', other: '일반 보고서',
});

export function kindOf(text) {
  if (/IMO\s*(?:제출용\s*)?정보\s*문서|\b(?:MSC|MEPC|SSE|CCC|NCSR|SDC|PPR|III|FAL|LEG|HTW|ISWG)\s*\d+\s*\/\s*INF\b|IMO\s+information\s+paper/i.test(text)) return 'imo';
  if (/(?:국제|해외|국외|국내외|주요국|세계|글로벌|IMO|EU)[가-힣 \t·]{0,16}동향|\b(?:international|global)\s+trends?\b/i.test(text)) return 'trend';
  if (/분석\s*(?:결과\s*)?(?:보고|리포트)|\b(?:analysis|analytical)\s+report\b/i.test(text)) return 'analysis';
  if (/가이드라인|지침|안내서|매뉴얼|\bguidelines?\b/i.test(text)) return 'guide';
  return /결과\s*보고|기술\s*보고|시험|실험|실증|연구\s*보고|\b(?:test|technical)\s+report\b/i.test(text) ? 'report' : 'other';
}

// 공통 검토항목명, 원문에서 위치를 찾을 단서, 기본 질문 순이다.
const common = [
  ['목적 및 방향성', [
    ['추진 배경 및 필요성', '배경·필요성', '보고서 작성 배경과 필요성이 명확하고 충분하게 제시되었는가?'],
    ['목적 및 목표의 명확성', '목적·목표', '달성하고자 하는 목적과 목표가 구체적으로 설정되었는가?'],
    ['검토 범위의 적정성', '대상·범위', '대상, 기간, 공간적·내용적 범위가 적절하게 설정되었는가?'],
    ['과업 요구사항의 충족성', '과업·요구사항', '당초 과업지시서 및 요구사항이 충실하게 반영되었는가?'],
  ]],
  ['내용의 충실성', [
    ['현황 및 실태분석의 충실성', '현황·실태', '관련 현황과 실태가 충분하고 객관적으로 분석되었는가?'],
    ['선행연구 및 사례검토의 적절성', '선행연구·사례', '국내외 선행연구와 유사 사례를 충분히 검토하고 시사점을 도출하였는가?'],
    ['관련 법령 및 정책의 정합성', '법령·제도·정책', '관련 법령, 제도, 상위계획 및 정책 방향과 부합하는가?'],
    ['핵심 쟁점 및 문제점 도출', '쟁점·문제점·원인', '주요 문제점과 원인이 구체적이고 체계적으로 도출되었는가?'],
  ]],
  ['조사 및 분석의 타당성', [
    ['조사·분석 방법의 적절성', '조사·방법·기법', '목적에 부합하는 조사방법과 분석기법을 적용하였는가?'],
    ['기초자료의 신뢰성 및 최신성', '자료·출처·인용', '공신력 있는 최신 자료를 활용하고 출처를 명확히 제시하였는가?'],
    ['분석 결과의 정확성', '통계·산출·계산', '통계와 수치의 산출 근거를 명확히 제시하였는가?'],
    ['분석의 객관성 및 논리성', '편향·한계', '분석 과정에 편향이나 논리적 비약이 없으며 한계가 명시되었는가?'],
  ]],
  ['결과 및 활용 가능성', [
    ['결론 도출의 타당성', '결과·결론', '조사 및 분석 결과를 근거로 합리적인 결론을 도출하였는가?'],
    ['대안 및 개선방안의 적절성', '대안·개선', '도출된 문제점을 해결할 수 있는 적절한 대안이 제시되었는가?'],
    ['제안사항의 실현 가능성', '예산·인력·여건', '예산, 인력, 기술, 제도 등 현실적인 여건을 고려하였는가?'],
    ['결과의 활용성 및 기대효과', '활용·효과', '향후 활용방안과 기대효과가 구체적이고 합리적으로 제시되었는가?'],
  ]],
  ['보고서의 구성 및 완성도', [
    ['보고서 구성의 체계성', '목차·구성', '목차와 장·절의 구성 및 내용 전개가 체계적인가?'],
    ['내용의 일관성 및 연계성', '요약문·결론', '보고서 전체의 내용이 일관되고 각 장이 서로 잘 연결되도록 구성하였는가?'],
    ['가독성 및 표현의 적절성', '용어·표·그림', '문장, 전문용어, 표, 그림 및 도표가 이해하기 쉽게 작성되었는가?'],
    ['편집 및 형식의 완성도', '단위·인용·참고문헌', '오탈자, 단위, 인용, 참고문헌, 페이지 및 편집 형식이 적절한가?'],
  ]],
];

export const COMMON_ITEMS = Object.freeze(common.flatMap(([, rows]) => rows.map(([name]) => name)));

// 과업지시서를 전제로 삼기 어려운 문서에서는 대조할 기준만 바꾼다.
const requirements = {
  trend: ['조사·범위', '당초 조사 범위 및 요구사항이 충실하게 반영되었는가?'],
  guide: ['적용·기준', '지침의 적용 기준 및 현장 요구사항이 충실하게 반영되었는가?'],
  imo: ['의제·요약표', '해당 의제 및 정보문서 제출 요건이 충실하게 반영되었는가?'],
};

// 같은 지침을 나눈 두 편이 함께 있을 때만 대응 편의 공통 질문을 조정한다.
// 자문 건의 순서가 바뀌어도 제목으로 구분한다.
const partTitle = work => String(work?.report || '').normalize('NFC').replace(/\s/g, '')
  .replace(/^(?:\[자문\d+(?:-\d+)?\])?(?:본문\d*[-–—_:：])?/, '').replace(/\.(?:pdf|docx|hwpx)$/i, '');
export function isResponsePart(work, works = []) {
  return partTitle(work) === '화재탐지와비상대응' && works.some(w => partTitle(w) === '선적전점검과화재예방');
}

const responseRows = [
  [3, '적용·범위', '화재 탐지와 비상 대응 지침을 적용할 대상과 범위를 명확히 제시하였는가?'],
  [6, '화재 탐지·설비', '현재 사용하는 화재 탐지 설비의 기능과 한계를 충분히 설명하였는가?'],
  [17, '화재 대응·개선', '화재 대응 과정에서 예상되는 문제와 개선 방안을 제시하였는가?'],
  [19, '비상 대응·훈련', '선원이 비상 대응 훈련에 지침을 활용할 수 있도록 구성하였는가?'],
];
const responseExamples = [
  ['선급·적용 대상', '관계 법령과 선급 규정의 적용 대상이 어떻게 다른지 명확히 설명하였는가?'],
  ['탐지·의무·권고', '화재 탐지 설비의 의무 사항과 권고 사항을 명확히 구분하였는가?'],
  ['감시 종료·오경보', '재발화 감시 종료 조건과 오경보 판정 기준을 제시하였는가?'],
  ['보고·후속 조치', '이상 징후 발견 시 보고 절차와 후속 조치를 명확히 제시하였는가?'],
  ['분석 결과·본문 반영', '부록의 분석 결과가 본문의 권고 사항에 어떻게 반영되었는지 쉽게 설명하였는가?'],
];

// 두 시험보고서의 파일 차례가 바뀌어도 문서별 질문은 해당 보고서를 따라간다.
const reportTitle = file => partTitle({ report: typeof file === 'string' ? file : file?.name });
const fieldTest = file => reportTitle(file) === '2차폭발실증시험결과보고서';
export const chargeTest = file => /^SOC별안전성시험분석보고서(?:\(추가\))?$/i.test(reportTitle(file));
export function isReportPair(files = []) {
  return Array.isArray(files) && files.length === 2 && files.some(fieldTest) && files.some(chargeTest);
}

export const questionMix = count => count === 2 ? '두 문서 공통 15문항 + 문서별 5문항씩' : '공통 20문항 + 유형 맞춤 5문항';
export const questionKind = (count, n) => (n - 1) % 5 < (count === 2 ? 3 : 4) ? '공통' : '맞춤';

// 각 영역에 두 보고서 공통 3개, 실증시험 1개, 충전 상태별 분석 1개를 배정한다.
const shared = (area, item) => common[area][1][item].slice(1);
const pairedRows = [
  [
    shared(0, 0), shared(0, 1),
    ['시험 대상·범위', '시험 대상과 범위를 목적에 맞게 설정하였는가?'],
    ['실증시험·위험', '실증시험에서 확인하려는 위험을 명확히 설명하였는가?'],
    ['충전 상태·목적', '배터리 충전 상태에 따라 어떤 차이를 비교할지 명확히 제시하였는가?'],
  ],
  [
    ['시험 대상·특성', '시험 결과를 이해하는 데 필요한 시험 대상의 특성을 충분히 설명하였는가?'],
    ['선행연구·자료', '관련 연구와 자료를 검토하여 시험에 반영한 내용을 설명하였는가?'],
    ['시험·기준', '시험에 적용한 기준과 그 근거를 명확히 제시하였는가?'],
    ['실증시험·과정', '실증시험의 진행 과정을 단계별로 알기 쉽게 설명하였는가?'],
    ['충전 상태·항목', '충전 상태별로 비교한 항목과 그 선정 이유를 설명하였는가?'],
  ],
  [
    shared(2, 0), shared(2, 1), shared(2, 2),
    ['실증시험·해석', '실증시험에서 관찰한 사실과 그에 대한 해석을 구분하여 제시하였는가?'],
    ['충전 상태·분석', '충전 상태에 따른 차이를 일관된 기준으로 분석하였는가?'],
  ],
  [
    shared(3, 0),
    ['결과·한계', '시험 결과를 적용할 수 있는 범위와 한계를 명확히 제시하였는가?'],
    ['활용·여건', '시험 결과를 현장에 활용할 때 고려할 사항을 제시하였는가?'],
    ['실증시험·활용', '실증시험 결과를 안전관리에 어떻게 활용할 수 있는지 제시하였는가?'],
    ['충전 상태·시사점', '충전 상태별 시험 결과가 배터리 안전관리에 주는 시사점을 설명하였는가?'],
  ],
  [
    shared(4, 0), shared(4, 1), shared(4, 2),
    ['실증시험·표·그림', '실증시험의 과정과 결과를 표와 그림으로 이해하기 쉽게 제시하였는가?'],
    ['충전 상태·비교', '충전 상태별 시험 결과를 한눈에 비교할 수 있도록 구성하였는가?'],
  ],
];

export function pairedReportAreas(files = []) {
  const reversed = isReportPair(files) && chargeTest(files[0]);
  return pairedRows.map((items, i) => {
    const rows = items.map(row => [...row]);
    if (reversed) [rows[3], rows[4]] = [rows[4], rows[3]];
    return [common[i][0], rows];
  });
}

// 유형별 문항은 각 영역의 다섯 번째 자리에 들어간다.
const extra = {
  report: [
    ['시험·목적', '시험 방법이 검증하려는 목적에 적합한가?'],
    ['측정·장비', '시험에 사용한 장비의 구성과 용도를 명확하게 설명했는가?'],
    ['시험·조건', '다른 시험자가 같은 조건에서 시험을 재현할 수 있는가?'],
    ['시험·한계', '시험 조건과 실제 운용 환경의 차이를 고려해 결과의 적용 한계를 밝혔는가?'],
    ['표·그림', '조건별 시험 결과를 쉽게 비교할 수 있게 제시했는가?'],
  ],
  analysis: [
    ['분석·가설', '분석으로 답할 질문과 검증할 가정을 구분해 제시했는가?'],
    ['자료·변수', '자료의 수집 경로와 변수 선정 기준이 분석 대상의 특성을 반영하는가?'],
    ['표본·비교', '비교 집단의 규모와 특성 차이를 분석에 반영했는가?'],
    ['가정·시나리오', '주요 가정을 바꾸면 결론이나 대안의 우선순위가 어떻게 달라지는지 밝혔는가?'],
    ['변수·부록', '독자가 분석을 재현할 수 있도록 변수 정의와 자료 처리 순서를 정리했는가?'],
  ],
  trend: [
    ['대상국·기간', '조사 대상 국가와 국제기구, 기준 시점을 선택한 이유를 밝혔는가?'],
    ['개정·논의', '국가별로 논의 중인 안건과 이미 채택하거나 시행한 조치를 구분했는가?'],
    ['기준·비교', '국가별 제도와 통계의 차이를 고려해 같은 기준으로 비교했는가?'],
    ['국내·대응', '국내 산업에 미칠 영향과 시기별 대응 과제를 구분해 제시했는가?'],
    ['일정·시행', '주요 결정일과 시행일을 구분하고 변경 경과를 시간순으로 정리했는가?'],
  ],
  guide: [
    ['적용·예외', '지침의 적용 대상과 예외 사항을 명확하게 구분했는가?'],
    ['의무·권고', '현장에서 지켜야 할 의무와 권고 사항을 명확히 구분했는가?'],
    ['점검·판정', '현장 담당자가 적용할 판정 기준을 명확히 제시하였는가?'],
    ['조치·연락', '조치 후 연락 체계와 시점을 명확히 제시하였는가?'],
    ['체크리스트·점검표', '사용자가 필수 체크리스트를 현장에서 쉽게 활용할 수 있도록 구성하였는가?'],
  ],
  imo: [
    ['의제·요약문', '이번 회기에 해당 위원회와 정보를 공유해야 하는 이유를 설명했는가?'],
    ['관련 문서·논의', '기존 논의와 이번에 제공하는 정보의 관계를 명확히 설명했는가?'],
    ['부속서·근거', '본문의 주요 내용이 부속서의 근거와 일치하는가?'],
    ['요약표·요청', '위원회에 요청하는 조치가 요약표와 본문에서 일치하는가?'],
    ['표지·의제', '표지의 기본 정보를 IMO 정보문서 형식에 맞게 표시했는가?'],
  ],
  other: [
    ['독자·목적', '이 보고서를 누가 어떤 판단에 활용할지 분명히 밝혔는가?'],
    ['이해관계자·의견', '주요 이해관계자의 서로 다른 의견과 그 근거를 균형 있게 제시했는가?'],
    ['근거·출처', '독자가 직접 확인할 수 있는 사실과 작성자의 해석을 구분했는가?'],
    ['추진·일정', '후속 과제를 누가 언제까지 수행할지 우선순위에 따라 제시했는가?'],
    ['제목·요약문', '제목과 요약문만으로 핵심 질문과 그 답을 파악할 수 있는가?'],
  ],
};

export function areasOf(kind, responsePart = false) {
  if (!Object.hasOwn(extra, kind)) kind = 'other';
  const areas = common.map(([title, items], i) => {
    const rows = items.map(([, cue, question]) => [cue, question]);
    rows.push([...extra[kind][i]]);
    return [title, rows];
  });
  if (requirements[kind]) areas[0][1][3] = [...requirements[kind]];
  if (kind === 'guide' && responsePart) {
    responseExamples.forEach((row, i) => { areas[i][1][4] = [...row]; });
    for (const [n, cue, question] of responseRows) {
      areas[Math.floor((n - 1) / 5)][1][(n - 1) % 5] = [cue, question];
    }
  }
  return areas;
}

// 실제 질문으로 구분한다. 담당자가 같은 번호의 질문을 수치·표 대조로 바꿀 수 있다.
const wholeReportQuestions = new Set([
  ...common[4][1].map(([, , question]) => question),
  pairedRows[4][3][1],
]);
export function wholeReportQuestion(question) {
  return wholeReportQuestions.has(String(question ?? '').trim());
}

// 그룹 편집 후에는 원래 순번과 무관하게 질문으로 공통 문항을 구분한다.
const commonQuestions = new Set([
  ...common.flatMap(([, rows]) => rows.map(([, , question]) => question)),
  ...Object.values(requirements).map(([, question]) => question),
  ...responseRows.map(([, , question]) => question),
  ...pairedRows.flatMap(rows => rows.slice(0, 3).map(([, question]) => question)),
  // 기존 양식의 두 문항도 재검증할 때는 이전과 같은 검토 범위를 허용한다.
  '통계, 수치, 산출근거 및 계산 과정에 오류가 없는가?',
  '장별 내용과 요약문, 본문, 결론 사이에 모순이나 불일치가 없는가?',
]);
export function commonQuestion(question) {
  return commonQuestions.has(String(question ?? '').trim());
}

const broadQuestions = new Set([
  ...commonQuestions,
  ...pairedRows.flatMap(rows => rows.slice(3).map(([, question]) => question)),
]);
export function generalQuestion(question) {
  const q = String(question ?? '').trim();
  if (broadQuestions.has(q)) return true;
  // 직접 쓴 문항의 경우에도 범위를 명시한 총평은 허용하되 특정 근거를 요구하면 좁혀야 한다.
  return /(?:보고서|문서|자료|내용)\s*(?:전체|전반)|전반적|전체적/.test(q) &&
    !/\d|[A-Z]{2,}|시험\s*조건|판정\s*기준|계산식|측정값|조항|절차/.test(q);
}
