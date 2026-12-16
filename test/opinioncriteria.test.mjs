import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REPORT_TYPES, COMMON_ITEMS, kindOf, areasOf, isResponsePart, generalQuestion,
  isReportPair, pairedReportAreas, wholeReportQuestion,
} from '../src/opinioncriteria.js';

const titles = ['목적 및 방향성', '내용의 충실성', '조사 및 분석의 타당성', '결과 및 활용 가능성', '보고서의 구성 및 완성도'];
const commonRows = areas => areas.flatMap(([, rows]) => rows.slice(0, 4));

test('기존 IMO 정보문서 판정을 유지하고 인용, 국제동향, 시험분석과 시험 결과를 구별한다', () => {
  const samples = {
    imo: ['IMO 제출용 정보 문서', 'SSE 15/INF.8', 'MEPC 83 / INF.10 시험 결과', 'IMO information paper'],
    report: ['2차 실증시험 결과보고서', 'IMO 기준 기술 보고서', 'Technical report'],
    analysis: ['SOC별 안전성 시험분석 보고서', '원인 분석 결과보고서', 'Analysis report'],
    trend: ['국제 동향 분석보고서', 'IMO 규제 동향', '해외 기술동향', 'Global trends'],
    guide: ['시험 가이드라인', '선적 전 점검 지침', 'Guidelines for testing'],
    other: ['', 'IMO 협약 검토', '일반 보고서'],
  };
  assert.equal(REPORT_TYPES.auto, '자동 판별');
  for (const [type, names] of Object.entries(samples)) {
    for (const name of [REPORT_TYPES[type], ...names]) assert.equal(kindOf(name), type, name);
  }
});

test('공통 검토항목 20개의 순서를 유지하고 산출 근거와 내용의 연계성을 긍정형으로 묻는다', () => {
  assert.deepEqual(COMMON_ITEMS, [
    '추진 배경 및 필요성', '목적 및 목표의 명확성', '검토 범위의 적정성', '과업 요구사항의 충족성',
    '현황 및 실태분석의 충실성', '선행연구 및 사례검토의 적절성', '관련 법령 및 정책의 정합성', '핵심 쟁점 및 문제점 도출',
    '조사·분석 방법의 적절성', '기초자료의 신뢰성 및 최신성', '분석 결과의 정확성', '분석의 객관성 및 논리성',
    '결론 도출의 타당성', '대안 및 개선방안의 적절성', '제안사항의 실현 가능성', '결과의 활용성 및 기대효과',
    '보고서 구성의 체계성', '내용의 일관성 및 연계성', '가독성 및 표현의 적절성', '편집 및 형식의 완성도',
  ]);
  assert.deepEqual(commonRows(areasOf('other')).map(([, q]) => q), [
    '보고서 작성 배경과 필요성이 명확하고 충분하게 제시되었는가?',
    '달성하고자 하는 목적과 목표가 구체적으로 설정되었는가?',
    '대상, 기간, 공간적·내용적 범위가 적절하게 설정되었는가?',
    '당초 과업지시서 및 요구사항이 충실하게 반영되었는가?',
    '관련 현황과 실태가 충분하고 객관적으로 분석되었는가?',
    '국내외 선행연구와 유사 사례를 충분히 검토하고 시사점을 도출하였는가?',
    '관련 법령, 제도, 상위계획 및 정책 방향과 부합하는가?',
    '주요 문제점과 원인이 구체적이고 체계적으로 도출되었는가?',
    '목적에 부합하는 조사방법과 분석기법을 적용하였는가?',
    '공신력 있는 최신 자료를 활용하고 출처를 명확히 제시하였는가?',
    '통계와 수치의 산출 근거를 명확히 제시하였는가?',
    '분석 과정에 편향이나 논리적 비약이 없으며 한계가 명시되었는가?',
    '조사 및 분석 결과를 근거로 합리적인 결론을 도출하였는가?',
    '도출된 문제점을 해결할 수 있는 적절한 대안이 제시되었는가?',
    '예산, 인력, 기술, 제도 등 현실적인 여건을 고려하였는가?',
    '향후 활용방안과 기대효과가 구체적이고 합리적으로 제시되었는가?',
    '목차와 장·절의 구성 및 내용 전개가 체계적인가?',
    '보고서 전체의 내용이 일관되고 각 장이 서로 잘 연결되도록 구성하였는가?',
    '문장, 전문용어, 표, 그림 및 도표가 이해하기 쉽게 작성되었는가?',
    '오탈자, 단위, 인용, 참고문헌, 페이지 및 편집 형식이 적절한가?',
  ]);
});

test('여섯 유형마다 공통 4개와 유형별 1개씩 구성하며 기본 양식끼리 수정이 전파되지 않는다', () => {
  const base = commonRows(areasOf('other')), extras = new Set();
  for (const type of ['report', 'analysis', 'trend', 'guide', 'imo', 'other']) {
    const areas = areasOf(type), all = new Set();
    assert.deepEqual(areas.map(([title]) => title), titles);
    for (const [, rows] of areas) {
      assert.equal(rows.length, 5);
      for (const [cue, q] of rows) {
        assert.ok(cue.trim() && cue.length <= 16, cue);
        assert.ok(q.endsWith('?') && q.length <= 61, q);
        all.add(q);
      }
      extras.add(rows[4][1]);
    }
    assert.equal(all.size, 25);
    for (const [i, row] of commonRows(areas).entries()) {
      if (i === 3 && ['trend', 'guide', 'imo'].includes(type)) assert.doesNotMatch(row[1], /과업지시서/);
      else assert.deepEqual(row, base[i]);
    }
    const before = structuredClone(areas);
    areas[0][0] = '수정';
    for (const [, rows] of areas) for (const row of rows) row[0] = '수정';
    assert.deepEqual(areasOf(type), before);
  }
  assert.equal(extras.size, 30);
  assert.deepEqual(areasOf('auto'), areasOf('other'));
  assert.deepEqual(areasOf('unknown'), areasOf('other'));
});

test('선적 전 점검 편과 함께 있는 화재 탐지 편을 건 순서나 파일 확장자와 관계없이 구분한다', () => {
  const first = { report: '[자문1] 본문 - 선적 전 점검과 화재 예방.pdf' };
  const second = { report: '[자문2] 본문 - 화재 탐지와 비상 대응' };
  const other = { report: '화재 탐지와 비상 대응 실증 보고서' };
  assert.ok(isResponsePart(second, [second, other, first]));
  assert.ok(isResponsePart({ report: '화재탐지와 비상대응.PDF' }, [{ report: '선적 전 점검과 화재 예방' }]));
  assert.equal(isResponsePart(first, [first, second]), false);
  assert.equal(isResponsePart(other, [first, other]), false);
  assert.equal(isResponsePart(second, [other, second]), false);
  assert.equal(isResponsePart(second), false);
});

test('화재 탐지 편은 공통 문항 중 3·6·17·19번만 달라지고 다른 유형과 원래 양식은 유지된다', () => {
  const base = areasOf('guide');
  const rows = areas => areas.flatMap(([, questions]) => questions);
  const before = rows(base), after = rows(areasOf('guide', true));
  assert.deepEqual(after.flatMap(([, q], i) => i % 5 === 4 || before[i][1] === q ? [] : [i + 1]), [3, 6, 17, 19]);
  for (const [n, pattern] of [[5, /관계 법령과 선급 규정/], [10, /의무 사항과 권고 사항/],
    [15, /감시 종료 조건과 오경보 판정 기준/], [20, /보고 절차와 후속 조치/], [25, /분석 결과가 본문의 권고 사항/]]) {
    assert.match(after[n - 1][1], pattern);
    assert.ok(after[n - 1][1].length <= 61);
  }
  for (const [n, pattern] of [[3, /대상과 범위/], [6, /화재 탐지 설비/], [17, /문제와 개선 방안/], [19, /비상 대응 훈련/]]) {
    const [cue, question] = after[n - 1];
    assert.match(question, pattern);
    assert.ok(generalQuestion(question));
    assert.ok(cue.length <= 16 && question.length <= 61 && question.endsWith('?'));
  }
  after[2][1] = '사용자 수정';
  assert.equal(rows(areasOf('guide', true))[2][1].includes('사용자 수정'), false);
  assert.deepEqual(areasOf('guide'), base);
  assert.deepEqual(areasOf('report', true), areasOf('report'));
});

const trial = { name: '[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf' };
const battery = { name: '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf' };
test('해당 실증시험과 충전 상태별 보고서가 함께 있을 때에만 전용 문항을 쓴다', () => {
  assert.ok(isReportPair([trial, battery]));
  assert.ok(isReportPair([battery, trial]));
  assert.ok(isReportPair(['2차 폭발 실증시험 결과보고서', 'SOC별 안전성 시험분석 보고서.PDF']));
  assert.ok(isReportPair([trial, { name: battery.name.normalize('NFD') }]));
  for (const files of [undefined, null, [], [trial], [trial, trial], [trial, battery, trial],
    [battery, { name: '2차 폭발 실증시험 결과보고서 검토 의견.pdf' }],
    [trial, { name: 'SOC별 안전성 시험분석 보고서 요약.pdf' }]]) {
    assert.equal(isReportPair(files), false);
  }
});

test('두 시험보고서의 공통 문항 15개와 보고서별 5개씩은 쉬운 질문으로 구성하고 순서와 편집을 독립적으로 유지한다', () => {
  const normal = pairedReportAreas([trial, battery]);
  const reverse = pairedReportAreas([battery, trial]);
  const standard = areasOf('report');
  assert.deepEqual(normal.map(([title]) => title), titles);
  assert.deepEqual(normal, pairedReportAreas());
  const questions = new Set();
  for (const [i, [, rows]] of normal.entries()) {
    assert.equal(rows.length, 5);
    assert.deepEqual(reverse[i][1], [...rows.slice(0, 3), rows[4], rows[3]]);
    assert.match(rows[3][1], /실증시험/);
    assert.match(rows[4][1], /충전 상태/);
    for (const [cue, question] of rows) {
      assert.ok(cue.trim() && cue.length <= 16);
      assert.ok(question.length <= 61 && question.endsWith('?'));
      assert.doesNotMatch(question, /\d|[A-Z]{2,}|과업지시서/);
      assert.ok(generalQuestion(question));
      if (i === 4) assert.equal(wholeReportQuestion(question), question !== rows[4][1]);
      questions.add(question);
    }
  }
  assert.equal(questions.size, 25);
  assert.deepEqual(normal[2][1].slice(0, 3), standard[2][1].slice(0, 3));
  assert.deepEqual(normal[4][1].slice(0, 3), standard[4][1].slice(0, 3));
  const before = structuredClone(normal);
  normal[0][0] = '직접 수정';
  for (const [, rows] of normal) for (const row of rows) row[0] = '보고서 전체';
  assert.deepEqual(pairedReportAreas(), before);
  assert.deepEqual(areasOf('report'), standard);
});
