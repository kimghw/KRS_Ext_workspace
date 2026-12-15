import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnchor } from '../src/opinionanchors.js';

const one = { number: 1, tag: '자문4-1', text: '제 3 장 시험 조건\n6.4 시험 방법\n[표 3] 시료\nFig. 2 결과\n결론' };
const two = { number: 2, tag: '자문4-2', text: 'Ⅳ. 분석\nTable 10 Results\n그림 2\n결론' };
function expect(docs, state, ...locations) {
  for (const location of locations) {
    const result = checkAnchor(location, { no: 4, docs });
    assert.equal(result.state, state, location + ' → ' + result.reason);
    assert.ok(result.reason.trim());
  }
}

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

test('읽지 못한 원문은 위치를 지어내거나 오류로 확정하지 않는다', () => {
  expect([], 'review', '표 3');
  for (const doc of [{ text: '' }, { text: '발췌', cut: true }, { unavailable: true }, { image: true }]) {
    expect([doc], 'review', '표 3', '결론');
    expect([one, { ...two, ...doc }], 'review', '자료1·2 그림 2');
  }
});
