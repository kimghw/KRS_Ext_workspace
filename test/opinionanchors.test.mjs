import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnchor, expandPlaces, printedLocation, printedPages } from '../src/opinionanchors.js';

test('장 표시를 생략한 제목은 목차와 같은 본문 표제까지 확인한다', () => {
  const list = '4. 계산 방법 ........ 9\n7. 결론 ····· 38\n';
  expect([{ text: list + '4. 계산방법\n7. 결론' }], 'matched', '4장', '7장');
  expect([{ text: list + '4. 장비 명칭\n7.1 결과' }], 'review', '4장', '7장');
  expect([{ text: list }], 'review', '7장');
});

const one = { number: 1, tag: '자문4-1', text: '제 3 장 시험 조건\n6.4 시험 방법\n[표 3] 시료\nFig. 2 결과\n결론' };
const two = { number: 2, tag: '자문4-2', text: 'Ⅳ. 분석\nTable 10 Results\n그림 2\n결론' };
function expect(docs, state, ...locations) {
  for (const location of locations) {
    const result = checkAnchor(location, { no: 4, docs });
    assert.equal(result.state, state, location + ' → ' + result.reason);
    assert.ok(result.reason.trim());
  }
}

test('보고서 전체와 참고 위치를 함께 적어도 각 문서의 인쇄 쪽수와 표를 대조한다', () => {
  const a = { ...one, text: '[PDF 1쪽]\nTable of Contents\n- 2 -\n[PDF 2쪽]\nTable 16 Results\n- 39 -' };
  const b = { ...two, text: '[PDF 1쪽]\n목 차\n- 1 -\n[PDF 2쪽]\nTable 1 Data\n- 5 -' };
  expect([a, b], 'matched', '보고서 전체\n참고 자문4-1 2쪽 목차·자문4-2 1쪽 목차',
    '보고서 전체 참고 자문4-1 39쪽 표16·자문4-2 5쪽 표1');
  expect([a, b], 'review', '보고서 전체\n참고 자문4-1 39쪽 표16·자문4-2 8쪽 표1');
  expect([a, b], 'error', '보고서 전체\n참고 자문4-1 2쪽 표16', '보고서 전체 참고 자문3-1 39쪽 표16');
  expect([a, { ...b, cut: true }], 'review', '보고서 전체 참고 자문4-2 표 1');
});

test('현재 건의 원문 한 곳 또는 여러 곳에 실제 있는 번호와 소제목을 확인한다', () => {
  const docs = [{ ...one, tag: '자문4', text: one.text + '\n제2절\n11\t적용 범위' }];
  expect(docs, 'matched', '표 3', 'Table 3', '그림2', 'Fig. 2', '표3·그림2', '6.4', '제3장', '2절', '본문 11항', '시험방법', '‘적용 범위’', '자문4 결론');
  expect(docs, 'error', '표 4', '그림 3', '그림 2·표 4', '제13장', '자문3 결론', '자문4-2 표 3', '자료0 결론', '  ');
  expect(docs, 'review', '본문', '전체', '결과 요약', '3', '표 1~4');
});

test('문서마다 다른 위치와 공통 위치를 구별하고 잘못된 건이나 문서 번호를 통과시키지 않는다', () => {
  const docs = [one, two];
  expect(docs, 'matched', '자문4-1·4-2 결론', '자문4-1·2 그림2', '자문4-1·자문4-2 결론', '자료1·2 결론',
    '자문4-1 6.4·자문4-2 Ⅳ', '자료1 6.4·자료2 Ⅳ', '[자문4-1] 표 3', '자문4-2 Table 10·Ⅳ');
  expect(docs, 'error', '자문4-1·4-2 표 3', '자료1·2 표 10', '자문4-2 6.4', '자문4-1 6.4·자문4-2 Ⅴ',
    '자문5-1 표 3', '자문4-1·5-2 결론', '자문4-13 결론', '자료1·3 결론', '자문4 결론', '결론', '자료1·2', '자문4-1 표3·자문4-2');
  assert.match(checkAnchor('자문4-1·4-2 표3', { no: 4, docs }).reason, /자문4-2/);
  expect([one, { ...two, text: 'Ⅳ. 분석' }], 'review', '자문4-1·4-2 결론');
});

test('숫자 일부, 다른 종류의 번호, 본문의 소수는 검토 위치의 근거가 아니다', () => {
  const docs = [{ text: '표 30\n지표 3\n표 3-1\n표 3.3\n그림 20\n그림 3\n제13장\n16.4 조건\n6.40 기준\nⅥ. 결론' }];
  expect(docs, 'error', '표 3', '그림2', '3장', '6.4', 'Ⅰ');
  expect(docs, 'matched', '표 3-1', '표3.3', '그림 20', 'Ⅵ');
  expect([{ text: '부록 20\n제Ⅳ장 분석' }], 'review', '부록 2');
  expect([{ text: '제Ⅳ장 분석' }], 'error', 'Ⅴ장');
  expect([{ text: '분석 결과는 표 3을 참조한다.' }], 'review', '표 3');
  expect([{ text: '6.4 적용 범위\n부록 2' }], 'matched', '6.4 적용범위', '부록 2');
  expect([{ text: '입력 전압은 6.4 V입니다.' }], 'review', '6.4');
});

test('인쇄 번호와 PDF 쪽 번호를 구분하고, 지정한 페이지 안에서만 표를 확인한다', () => {
  const docs = [{ total: 3, text: '[PDF 1쪽]\n표지\n[PDF 2쪽]\n표 3\n- 1 -\n[PDF 3쪽]\n그림 2\n- 2 -' }];
  expect(docs, 'matched', 'PDF 2쪽', 'PDF 2쪽 표3', '1쪽 표3', '2페이지 그림 2', 'PDF p.3', 'PDF 1쪽·PDF 3쪽');
  expect(docs, 'error', 'PDF 3쪽 표 3', '2쪽 표 3', 'PDF 0쪽', 'PDF 4쪽', '1쪽·PDF 4쪽');
  expect(docs, 'review', '3쪽', '10쪽');
  const truncated = [{ total: 5, cut: true, text: '[PDF 1쪽]\n표지' }];
  expect(truncated, 'review', 'PDF 3쪽', '그림 2');
  expect(truncated, 'error', 'PDF 6쪽');
});

test('분권의 인쇄 번호로 바꾸되 한 면이라도 누락·중복·모호하면 추측하지 않는다', () => {
  const text = '[PDF 7쪽]\n표 6-7 적용 대상\n-73-\n[PDF 14쪽]\n6.4.1 보고\n- 80 -\n[PDF 17쪽]\n6.6.3 인계\n– 83 –';
  const doc = { number: 1, text, total: 17 }, ctx = { docs: [doc] };
  assert.deepEqual([...printedPages(text)], [[7, 73], [14, 80], [17, 83]]);
  assert.equal(printedLocation('PDF 7·14·17쪽', ctx), '73·80·83쪽');
  assert.equal(printedLocation('PDF 7쪽 표 6-7', ctx), '73쪽 표 6-7');
  assert.equal(printedLocation('PDF 14쪽 표 6-7', ctx), '');
  assert.equal(printedLocation('자문4-2 PDF 7쪽', { no: 4, docs: [one, { ...doc, number: 2 }] }), '자문4-2 73쪽');
  assert.equal(printedLocation('자문4-1 PDF 7쪽', { no: 4, docs: [one, { ...doc, number: 2 }] }), '');
  assert.equal(printedLocation('PDF 7쪽', { docs: [{ ...doc, cut: true }] }), '');
  expect([doc], 'matched', '73·80·83쪽', '73쪽 표 6-7', '80쪽 6.4.1', '73쪽 표 6-7·80쪽');
  expect([doc], 'review', '7쪽', '14·17쪽');
  for (const broken of [
    text.replace('- 80 -', '80'), text.replace('- 80 -', '표 80쪽 참조'),
    text.replace('- 80 -', '- 81 -\n- 80 -'), text + '\n[PDF 18쪽]\n다른 문서\n-80-',
    text + '\n[PDF 14쪽]\n추출 번호 중복', text.replace('6.4.1 보고', ''),
  ]) assert.equal(printedLocation('PDF 7·14·17쪽', { docs: [{ text: broken }] }), '');
});

test('PDF 쪽 범위는 지정한 문서에서 중간 쪽까지 순서대로 본문을 읽어야 한다', () => {
  const pages = [13, 14, 15, 16].map(n => '[PDF ' + n + '쪽]\n' + n + '차 시험 결과');
  const pdf = { ...two, total: 16, text: pages.join('\r\n') };
  const location = '자문4-2 PDF 13~16쪽';
  expect([one, pdf], 'matched', location, '자문4-2 PDF 13쪽 ∼ 16쪽', '자문4-2 PDF 13–16페이지',
    '자문4-2 PDF 13쪽·PDF 14~16쪽');
  assert.equal(expandPlaces('PDF 13~16쪽'), 'PDF 13쪽·PDF 14쪽·PDF 15쪽·PDF 16쪽');
  expect([one, pdf], 'error', '자문4-2 PDF 0~16쪽', '자문4-2 PDF 13~17쪽', '자문4-3 PDF 13~16쪽');
  expect([one, pdf], 'review', '자문4-1 PDF 13~16쪽', '자문4-2 13~16쪽', '자문4-2 PDF 16~13쪽');
  for (const override of [
    { text: [pages[0], pages[2], pages[3]].join('\n') },
    { text: [pages[0], pages[2], pages[1], pages[3]].join('\n') },
    { text: [...pages, pages[3]].join('\n') },
    { text: pdf.text.replace('14차 시험 결과', '   ') },
    { text: pdf.text.replace('14차 시험 결과', '- 14 -') },
    { text: 'PDF 13~16쪽 참조\n- 13 -\n- 14 -\n- 15 -\n- 16 -' },
    { cut: true }, { image: true }, { unavailable: true },
  ]) expect([one, { ...pdf, ...override }], 'review', location);
});

test('읽지 못한 원문은 위치를 지어내거나 오류로 확정하지 않는다', () => {
  expect([], 'review', '표 3');
  for (const doc of [{ text: '' }, { text: '발췌', cut: true }, { unavailable: true }, { image: true }]) {
    expect([doc], 'review', '표 3', '결론');
    expect([one, { ...two, ...doc }], 'review', '자료1·2 그림 2');
  }
});

test('보고서 전체는 이름표가 가리키는 원문을 모두 읽은 경우에만 유효한 위치다', () => {
  expect([one], 'matched', '보고서 전체', '자문4 보고서 전체');
  expect([one], 'review', '본문', '전체', '문서 전체', '자료 전체');
  expect([one, two], 'matched', '자문4-1 보고서 전체', '자문4-1·4-2 보고서 전체', '자료1·2 보고서 전체');
  expect([one, two], 'error', '보고서 전체', '자문4 보고서 전체', '자문4-1·4-3 보고서 전체', '자문3-1 보고서 전체');
  expect([], 'review', '보고서 전체');
  for (const doc of [{ text: '' }, { text: '[PDF 1쪽]\n[PDF 2쪽]' }, { image: true }, { unavailable: true }, { cut: true }]) {
    expect([{ ...one, ...doc }], 'review', '보고서 전체');
    const docs = [one, { ...two, ...doc }];
    expect(docs, 'matched', '자문4-1 보고서 전체');
    expect(docs, 'review', '자문4-2 보고서 전체', '자문4-1·4-2 보고서 전체');
  }
});

test('자문 4번의 축약 표기는 양쪽 그림과 PDF 쪽을 모두 찾고 긴 절 번호의 일부를 오인하지 않는다', () => {
  const docs = [
    { ...one, text: '6.4 시험 조건\n5.2.1 세부 조건\nTable 10 측정\nTable 1 기준' },
    { ...two, total: 84, text: '[PDF 68쪽]\nⅣ.4 분석\nFig. 21 분석\n[PDF 84쪽]\nFig. 34 분석' },
  ];
  expect(docs, 'matched', '자문4-1 6.4절', '자문4-1 5.2.1절', '자문4-2 Ⅳ.4절',
    '자문4-2 Fig. 21·34', '자문4-1 Table 10·1', '자문4-2 PDF 68·84쪽');
  expect(docs, 'error', '자문4-2 Fig. 21·35', '자문4-1 5.2절', '자문4-2 PDF 68·85쪽', '본문·부록');
  expect(docs, 'review', '자문4-2 PDF 67·84쪽', '자문4-2 Ⅲ.1절');
});

test('로마 숫자 장과 절이 다른 줄에 있어도 같은 장에서 지정한 절을 순서대로 찾는다', () => {
  const text = '[PDF 7쪽]\nⅢ. 시험 방법\n1. 개요\nⅣ. 결과\n1. 초기 조건\n3. 시간별 변화\n[PDF 8쪽]\n제 4 절 시사점\nⅤ. 결론';
  const docs = [{ text }];
  expect(docs, 'matched', 'Ⅲ장 1절', 'Ⅳ장 3절', 'Ⅳ장 1·4절', '제Ⅳ장 제4절', 'Ⅳ.3절', 'PDF 7쪽 Ⅳ장 3절');
  expect(docs, 'review', 'Ⅲ장 3절', 'Ⅳ장 4·1절', 'Ⅳ장 1·2절', 'PDF 7쪽 Ⅳ장 4절');
  expect([{ ...one, text }, two], 'matched', '자문4-1 Ⅳ장 1·4절');
  expect([{ text: '제 Ⅳ 장 결과\n제1절 조건\n제4절 정리' }], 'matched', 'Ⅳ장 1·4절');
  expect([{ text: 'Ⅳ.1 초기값\nⅣ.4 최종값' }], 'matched', 'Ⅳ장 1·4절');
});

test('목차, 다른 장, 본문 참조, 절 번호 일부만 있는 문서는 일치로 판정하지 않는다', () => {
  for (const text of [
    '목 차\nⅣ. 분석\n3. 자료\n[PDF 2쪽]\nⅢ. 실험\n3. 결과',
    'Ⅳ. 목차 항목 ...... 15\n3. 상세 ...... 16',
    'Ⅳ.4 결과\nⅣ.3 분석 ...... 17',
    'Ⅳ. 결과\n3. 측정 방법 21',
    '3. 분석\nⅣ. 결과\nⅤ. 다른 장\n3. 결론',
    'Ⅳ. 결과\n제Ⅴ장 결론\n제3절 요약',
    'Ⅳ. 결과\nⅤ. 1차 시험\n3. 세부 절차',
    'Ⅳ. 결과\n부록 A\n3. 상세',
    '본문에서 Ⅳ장 3절을 참조한다.',
    'Ⅳ. 시험\n13. 결과\n3.1 세부 조건\n3.14 kg\n3. 문장을 서술한다.',
  ]) expect([{ text }], 'review', 'Ⅳ장 3절');
  expect([{ text: 'Ⅳ. 분석\n1. 조건\nⅤ. 결과\n4. 세부 조건' }], 'review', 'Ⅳ장 1·4절');
  expect([{ text: 'Ⅳ.1 조건\nⅤ.2 결과\nⅣ.4 세부 조건' }], 'review', 'Ⅳ장 1·4절');
});

test('장·절 범위의 중간 제목과 개행으로 이어진 표를 같은 본문에서 차례대로 확인한다', () => {
  const text = [
    '[PDF 1쪽]', '목 차', '제1장 총칙 2', '제2장 점검 12',
    '[PDF 2쪽]', '제 1 장 총 칙', '1.1 배경 및 필요성', '1.2 목적', '1.3 적용범위', '1.4 용어 정의',
    '제 2 장 점검', '제 3 장 관리', '제 4 장 조치', '4.1 차량 정보 확인 및 식별', '4.2 차량 상태 검사',
    '[PDF 3쪽]', '【표 4-2】 선적 적합성 판정 기준 및 후속 절차', '4.3 충전상태(SOC) 관리',
  ].join('\r\n');
  expect([{ text }], 'matched', '1.2~1.3', '4.1~4.2', '1.1~1.4', '4.2\n표 4-2', '제1~4장', '4.2~4.3',
    '제1장 ∼ 제4장', '1.1 ～ 1.4절', '4.2 표 4–2', '4.2절·표 4-2', '자문4 4.2\r\n표 4-2');
  expect([{ text }], 'review', '1.3~1.2', '1.1~4.2', '제1~400000000장', '4.1\n표 4-2', 'PDF 2쪽 4.2\n표 4-2');
  assert.equal(expandPlaces('1.1~1.4'), '1.1·1.2·1.3·1.4');
  assert.equal(expandPlaces('제1~4장'), '제1장·제2장·제3장·제4장');
  assert.equal(expandPlaces('4.2\n표 4-2'), '4.2·표 4-2');
  assert.equal(expandPlaces('4.2 표 4-2'), '4.2·표 4-2');
  assert.equal(expandPlaces('표 4-2'), '표 4-2');
});

test('목차나 본문 인용, 건너뛴 번호와 다른 상위 장의 절로 범위를 채우지 않는다', () => {
  for (const text of [
    '1.1 배경\n1.3 범위', '1.1 배경\n1.2.1 세부\n1.3 범위', '1.1 배경\n1.20 목적\n1.3 범위',
    '1.1 배경\n11.2 목적\n1.3 범위', '1.1 배경\n1.2 목적 8\n1.3 범위', '1.2 목적\n1.1 배경\n1.3 범위',
    '1.1 배경\n본문 1.2 참조\n1.3 범위', '1.1 배경\n제2장 조건\n1.2 목적\n1.3 범위',
    '1.1 배경\n§1.2\n1.3 범위', '1.1 배경\n1.2 kg\n1.3 범위', '1.1 배경\n1.2 %\n1.3 범위',
    '목차\n1.1 배경\n1.2 목적\n1.3 범위', '1.1 배경\n1.2 목적 ..... 2\n1.3 범위',
  ]) expect([{ text }], 'review', '1.1~1.3');
  for (const text of [
    '제1장 총칙\n제2장 목적 8\n제3장 시험', '제1장 총칙\n제3장 시험', '제1장 총칙\n제12장 목적\n제3장 시험',
    '제1장 총칙\n제2장에 따른다.\n제3장 시험', '제1장 총칙\n제3장 시험\n제2장 목적',
  ]) expect([{ text }], 'review', '제1~3장');
});

test('본문 중간의 도표 연도, 측정값, 번호만 있는 참조는 절 범위를 끊거나 대신하지 않는다', () => {
  const text = [
    '목차', '1.1 배경 2', '[PDF 2쪽]', '1.1 배경 및 필요성', '2018.0', '2020.0', '2022.0', '2023.0', '2025.0',
    '1.21%(100/8264대)로 늘었고 일부 항로는', '1.2 목적', '1.3 적용범위', '1.3.1 적용 선종', '1.3.2 적용 차량 유형',
    '§1.4.3.2', '1.4 용어 정의',
  ].join('\n');
  expect([{ text }], 'matched', '1.1~1.4');
  expect([{ text: text.replace('1.2 목적', '§1.2') }], 'review', '1.1~1.4');
});

test('절과 표의 번호 전체가 일치하고 다음 절이나 장으로 넘어가지 않아야 한다', () => {
  const text = '4.2 검사\n【표 4 – 2】 기준';
  expect([{ text }], 'matched', '표 4-2', '4.2\n표 4-2');
  expect([{ text }], 'error', '표 4', '표 4-20');
  for (const text of [
    '4.20 검사\n표 4-2 기준', '4.2 검사\n표 4-20 기준', '4.2 검사\n표 4-2-1 기준',
    '4.2 검사\n표 4-2 - 1 기준', '4.2 검사\n표 14-2 기준', '4.2 검사\n그림 4-2 기준',
    '표 4-2 기준\n4.2 검사', '4.2 검사\n4.3 결과\n표 4-2 기준', '4.2 검사\n제 5 장\n표 4-2 기준',
    '제 3 장 점검\n4.2 검사\n표 4-2 기준', '4.2 검사\n검사 기준은 표 4-2를 참조한다.',
    '4.2 검사\n【표 4-2】를 참고', '4.2 검사\n표 4-2 를 참조',
  ]) expect([{ text }], 'review', '4.2\n표 4-2');
});

test('가운데점으로 나열한 절과 표는 각각 대조하고 공백·개행으로 붙인 표는 해당 절 안에서만 찾는다', () => {
  const text = '5.5 현장 점검\n6.4 업무 절차\n【표 6-4】 세부 단계\n6.6.3 보고 절차\n부록 B\n【표 B-2】 점검표';
  expect([{ text }], 'matched', '6.6.3·표 6-4', '5.5·표 B-2', '5.5절 · 표 B-2', '6.4 표 6-4', '6.4\n표 6-4');
  expect([{ text }], 'review', '6.6.3 표 6-4', '6.6.3\n표 6-4', '5.5 표 B-2', '5.5\r\n표 B-2');
  expect([{ text }], 'error', '6.6.3·표 6-5', '6.6.4·표 6-4', '5.5·표 B-20');
  const docs = [{ ...one, text }, two];
  expect(docs, 'matched', '자문4-1 6.6.3·표 6-4');
  expect(docs, 'error', '자문4-1 5.5·표 10', '자문4-1·4-2 5.5·표 B-2');
});

test('측정 범위를 적은 표의 행은 절 제목을 대신하거나 범위를 끊지 않는다', () => {
  const text = [
    '제 6 장 소화 설비 및 비상 대응', '6.1 대응 원칙', '6.1.1 목적', '6.1.2 전기차 화재 대응의 핵심 전제',
    '6.2 고정식 소화장치', '6.2.1 CO₂ 소화장치', '6.2.2 고팽창 포말 시스템', '6.2.3 드렌처 / 스프링클러 (수계 소화)',
    '6.5 m 초과 10.0 m 미만 20 15', '6.2.4 노출갑판 물 방사기', '6.3 수동 소화 장비',
  ].join('\n');
  expect([{ text }], 'matched', '6.1~6.3');
  expect([{ text }], 'review', '6.5', '6.5절');
  expect([{ text: '6.1 원칙\n6.2 m 이상\n6.3 수동 장비' }], 'review', '6.1~6.3');
});

test('규정 시행일은 새 절이 아니며 표 범위는 중간 번호까지 대조한다', () => {
  const text = '1.5.2 규정\n2027.01.01 임의 적용\n2028.01.01 강제\n1.5.3 요약\n【표 1-3】 대상\n【표 1-4】 유형\n【표 1-5】 제외';
  expect([{ text }], 'matched', '1.5.2~1.5.3', '표 1-3~1-5', '표1-3~표1-5');
  expect([{ text: text.replace('표 1-4', '표 1-40') }], 'error', '표 1-3~1-5');
  expect([{ text }], 'review', '표 1-3~2-5');
  assert.equal(expandPlaces('표 1-3~1-5'), '표 1-3·표 1-4·표 1-5');
});

test('표 먼저, 절 나중이면 별개 위치로 확인하며 표의 축약 번호로 해석하지 않는다', () => {
  const text = '6.4.5 소화 수단별 운용 요령\n【표 6-5】 소화 수단별 운용 요령\n6.5 화재 시 환기 운용';
  expect([{ text }], 'matched', '표 6-5\n6.5', '표 6-5 6.5', '표 6-5·6.5', '6.4.5\n표 6-5');
  assert.equal(expandPlaces('표1-8·4.5'), '표 1-8·4.5');
  assert.equal(expandPlaces('표1-8·4.3.2'), '표 1-8·4.3.2');
  expect([{ text }], 'review', '6.5\n표 6-5');
  expect([{ text: '【표 6-5】 요령\n6.5 m 초과 10.0 m 미만 20 15' }], 'review', '표 6-5\n6.5');
  expect([{ text: '【표 6-5】 요령\n【표 6.5】 별도 표' }], 'review', '표 6-5\n6.5');
  assert.equal(expandPlaces('표 6-5\n6.5'), '표 6-5·6.5');
  assert.equal(expandPlaces('Fig. 21·34'), 'Fig. 21·Fig. 34');
});

test('알파벳 부록 표도 정확한 제목이 있어야 하며 문장 속 참조만으로 일치하지 않는다', () => {
  const prefix = '【표 5-4】 기준\n';
  const docs = [{ text: prefix + '【표 B-1】 부록 점검표' }];
  expect(docs, 'matched', '표 5-4\n표 B-1', '표 5-4 표 B-1', 'Table B-1', '표 B - 1');
  expect(docs, 'error', '표 5-4\n표 C-1', '표 B-10', '표 1');
  for (const ref of ['본문에서 표 B-1을 참고한다.', '【표 B-1】를 참조', '점검은 【표 B-1】 기준을 적용한다.']) {
    expect([{ text: prefix + ref }], 'review', '표 5-4\n표 B-1');
  }
  expect([{ text: prefix + '【표 B-10】 부록 기준' }], 'error', '표 5-4\n표 B-1');
});
