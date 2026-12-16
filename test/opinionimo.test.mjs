import test from 'node:test';
import assert from 'node:assert/strict';
import { checkImoAnchor } from '../src/opinionimo.js';
import { checkAnchor } from '../src/opinionanchors.js';

const text = [
  '| | E', 'SUB-COMMITTEE ON SHIP SYSTEMS AND EQUIPMENT', 'EVALUATION OF ADEQUACY OF PROVISIONS',
  'Influence of test conditions on measurements', 'Submitted by the Republic of Korea', 'SUMMARY',
  'Executive summary: | This document describes the tests.', 'Strategic direction, if applicable: | 1',
  'Output: | 7.37', 'Action to be taken: | Paragraph 11', 'Related documents: | MSC 105',
  'Background', '1\tThe Committee requested', '2\tThe test conditions',
  'Overview of the tests', '3\tTests were conducted', '4\tThe tests included',
  'Key observations', '5\tFirst result', '6\tSecond result', '7\tThird result',
  'Relevance to ongoing work', '8\tApplication', '9\tLimitations',
  'Conclusions', '10\tThe results show', 'Action requested of the Sub-Committee', '11\tThe Sub-Committee is invited',
  'ANNEX', 'TEST PROGRAMME, CONDITIONS AND RESULTS', '1\tPurpose', 'The experimental method',
  '2\tTest specimens', 'Table 1. Overview of conditions', 'Figure 1. Test setup', '3\tCells',
  '4\tPacks', '5\tExposure', '6\tApplicability and limitations',
].join('\r\n\r\n\r\n');

test('IMO 영문 양식의 표지·요약표와 본문 항, 부속서 절을 국문 위치로 찾는다', () => {
  const locations = [
    '요약문', '제목·요약문', '배경 1~2항', '본문 2·8항', '관련 문서\n본문 2항', '배경 1항', '배경 1항\n관련 문서',
    '본문 1·8항', '의제명·요약표\n본문 8항', '표지', '요약표\n배경 1~2항', '본문·부속서', '의제명·본문',
    '요약문·본문', '본문 8항', '결론 10항', '요약문·본문\n결론 10항', '요약표\n요청 11항',
    '본문 1~2항', '본문 8~10항\n부속서 6절', '본문 5~7항\n부속서 3~5절', '부속서\n표·그림',
    '본문 9항\n부속서 6절', '본문 8~10항 부속서 6절',
  ];
  for (const location of locations) {
    const result = checkImoAnchor(location, text);
    assert.equal(result?.state, 'matched', location);
    assert.ok(result.reason);
  }
});

test('번호가 다른 블록에만 있거나 같은 번호를 중복했거나 범위 중간이 빠지면 보류한다', () => {
  for (const location of ['배경 3항', '결론 9항', '요청 10항', '부속서 7절', '본문 2절', '부속서 1항', '본문 4~2항']) {
    assert.equal(checkImoAnchor(location, text).state, 'review', location);
  }
  const noBodySix = text.replace('6\tSecond result', 'Second result');
  assert.equal(checkImoAnchor('본문 5~7항', noBodySix).state, 'review');
  assert.equal(checkImoAnchor('본문 5·7항', noBodySix).state, 'matched');
  assert.equal(checkImoAnchor('부속서 6절', noBodySix).state, 'matched');
  assert.equal(checkImoAnchor('부속서 3~5절', text.replace('4\tPacks', 'Packs')).state, 'review');
  assert.equal(checkImoAnchor('본문 6항', text.replace('7\tThird', '6\tThird')).state, 'review');
  assert.equal(checkImoAnchor('부속서 1절', text + '\nANNEX 2\n1\tOther').state, 'review');
});

test('항을 생략한 배경·결론·요청은 문서마다 유일한 영문 표제와 해당 본문을 확인한다', () => {
  const both = other => checkAnchor('자문4-1·4-2 결론', { no: 4, docs: [{ text }, { text: other }] });
  assert.equal(both(text).state, 'matched');
  assert.equal(checkImoAnchor('배경·결론·요청', text).state, 'matched');
  for (const other of [
    text.replace('Conclusions', 'See Conclusions'),
    text.replace('10\tThe results show', 'The results show'),
    text.replace('Conclusions', 'Conclusions\n8\tOther\nConclusions'),
    text.replace('Conclusions', 'Results') + '\nConclusions\n10\tAnnex conclusion',
  ]) assert.equal(both(other).state, 'review');
  assert.equal(checkImoAnchor('결론 10항', text.replace('Conclusions', 'Conclusions\nConclusions')).state, 'review');
});

test('부속서의 번호가 있는 표와 그림은 각각 정확한 제목을 한 번씩 찾아야 한다', () => {
  const location = '부속서 표 1·그림 1';
  assert.equal(checkImoAnchor(location, text).state, 'matched');
  assert.equal(checkImoAnchor('부속서\n그림1', text.replace('Figure 1.', 'Figure 1:')).state, 'matched');
  assert.equal(checkImoAnchor('부속서·본문 표 1', text).state, 'review');
  assert.equal(checkImoAnchor('본문 표 1·부속서', text).state, 'review');
  for (const other of [
    text.replace('Table 1.', 'Table 10.'),
    text.replace('Figure 1.', 'See Figure 1.'),
    text.replace('Figure 1. Test setup', 'Figure 1.'),
    text.replace('Table 1.', 'Table 2.').replace('ANNEX', 'Table 1. Body only\nANNEX'),
    text + '\nFigure 1. Duplicate',
    text + '\nANNEX II\n1\tOther',
  ]) assert.equal(checkImoAnchor(location, other).state, 'review');
});

test('부속서 표·그림 범위는 중간 제목도 빠짐없이 한 번씩 순서대로 확인한다', () => {
  const location = '부속서 표 1~4·그림 1~6';
  const source = text + '\nTable 2. Tests\nTable 3: Cells\nTable 4. Results\nFigure 2. Start\nFigure 3. Ramp\nFigure 4. Hold\nFigure 5. End\nFigure 6. Summary';
  assert.equal(checkAnchor(location, { docs: [{ text: source }] }).state, 'matched');
  for (const other of [
    source.replace('Table 2.', 'Table 20.'),
    source.replace('Table 3: Cells', 'Table 3:'),
    source.replace('Figure 4.', 'See Figure 4.'),
    source.replace('Figure 5.', 'Table 5.'),
    source.replace('Table 2. Tests\nTable 3: Cells', 'Table 3: Cells\nTable 2. Tests'),
    source + '\nTable 2. Another table',
    source + '\nFigure 1. Duplicate',
  ]) assert.equal(checkImoAnchor(location, other).state, 'review');
  const long = text + Array.from({ length: 100 }, (_, i) => '\nTable ' + (i + 2) + '. Row').join('');
  assert.equal(checkImoAnchor('부속서 표 1~100', long).state, 'matched');
  for (const spec of ['1~101', '1~999999999', '1~1', '4~1', '0~2', '1~4~6']) {
    assert.equal(checkImoAnchor('부속서 표 ' + spec, long).state, 'review', spec);
  }
});

test('절을 지정한 표·그림은 그 절 시작부터 다음 절 전까지만 인정한다', () => {
  const location = '부속서 2절·표 1';
  assert.equal(checkImoAnchor(location, text).state, 'matched');
  assert.equal(checkImoAnchor(location + '·그림 1', text).state, 'matched');
  assert.equal(checkImoAnchor('부속서 2절·표 1~2', text.replace('3\tCells', 'Table 2. Results\n3\tCells')).state, 'matched');
  for (const other of [
    text.replace('2\tTest specimens', '12\tTest specimens'),
    text.replace('2\tTest specimens', '2\tTest specimens\n3\tOther section'),
    text.replace('Table 1.', 'See Table 1.'),
    text.replace('Table 1. Overview of conditions', '').replace('2\tTest specimens', 'Table 1. Previous\n2\tTest specimens'),
    text + '\nTable 1. Duplicate',
    text + '\n2\tDuplicate section',
  ]) assert.equal(checkImoAnchor(location, other).state, 'review');
  assert.equal(checkImoAnchor('부속서 2절·표 1~2', text + '\nTable 2. Results').state, 'review');
  assert.equal(checkImoAnchor('부속서 2절·본문 표 1', text).state, 'review');
});

test('표지나 요약표를 읽지 못해도 부속서에만 있는 번호를 본문 항으로 승인하지 않는다', () => {
  const missing = text.replace('6\tSecond result', 'Second result');
  for (const other of [
    missing.replace('Submitted by', 'Written by'),
    missing.slice(missing.indexOf('Background')),
    missing.replace('SUMMARY', 'Overview').replace('ANNEX', 'ANNEX I'),
  ]) {
    const ctx = { no: 4, docs: [{ text }, { text: other }] };
    for (const location of ['자문4-2 본문 6항', '자문4-2 6항', '자문4-1·4-2 본문 6항']) {
      assert.equal(checkAnchor(location, ctx).state, 'review', location);
    }
  }
});

test('영문 표제만 있거나 인용만 남은 곳은 일치시키지 않고 다른 문서·위치는 기존 대조에 맡긴다', () => {
  assert.equal(checkImoAnchor('요약문', text.replace('This document describes the tests.', '')).state, 'review');
  assert.equal(checkImoAnchor('관련 문서\n본문 2항', text.replace('Related documents:', 'References:')).state, 'review');
  assert.equal(checkImoAnchor('부속서\n표·그림', text.replace('Figure 1.', 'See Figure 1.')).state, 'review');
  assert.equal(checkImoAnchor('제목·요약문', text.replace('Influence of test conditions on measurements', '')).state, 'review');
  assert.equal(checkImoAnchor('요약문', 'SUMMARY\nExecutive summary: | Example\nBackground\n1\tFirst'), null);
  assert.equal(checkImoAnchor('본문 1항', text.replace('Submitted by', 'Written by')), null);
  assert.equal(checkImoAnchor('표 1', text), null);
});
