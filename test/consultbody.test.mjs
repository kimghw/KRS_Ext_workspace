import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshConsultFees } from '../src/consultbody.js';

const header = '| 연번 | 자문위원 | 소속 | 직위 | 자문 건수 | 자문료 |';
const before = [
  '    (6) 자 문 료 : 800,000원 (건당 200,000원 × 4건)',
  '다. 자문 내용 (4건, 세부내역 첨부)',
  header,
  '| 1 | 김위원 | 가대 | 교수 | 1건 | 200,000원 |',
  '| 2 | 이위원 | 나대 | 교수 | 1건 | 200,000원 |',
  '| 3 | 박위원 | 다대 | 교수 | 1건 | 200,000원 |',
  '| 4 | 최위원 | 라대 | 교수 | 1건 | 200,000원 |',
  '| 합계 |  |  |  | 4건 | 800,000원 |',
].join('\n');
const after = [
  '    (6) 자 문 료 : 1,600,000원 (건당 200,000원 × 8건)',
  '다. 자문 내용 (8건, 세부내역 첨부)',
  header,
  '| 1 | 김위원 | 가대 | 교수 | 2건 | 400,000원 |',
  '| 2 | 이위원 | 나대 | 교수 | 2건 | 400,000원 |',
  '| 3 | 박위원 | 다대 | 교수 | 2건 | 400,000원 |',
  '| 4 | 최위원 | 라대 | 교수 | 2건 | 400,000원 |',
  '| 합계 |  |  |  | 8건 | 1,600,000원 |',
].join('\n');

test('서면 자문 4명 각 2건 — 개요·표의 건수와 비용만 갱신하고 메모·번호·줄바꿈을 보존한다', () => {
  const edited = body => ['직접 수정한 자문 결과', body.replace('(6)', '(8)'), '※ 이전 자문료 : 800,000원 (4건)', ''].join('\n').replaceAll('\n', '\r\n');
  const result = refreshConsultFees(edited(before), after);
  assert.equal(result, edited(after));
  assert.equal(refreshConsultFees(result, after), result);
});

test('동명이인의 순서를 바꾼 표는 소속·직위로 구별하고 건별 금액이 다르면 이전 산식도 지운다', () => {
  const saved = [
    '  (7) 자 문 료 : 400,000원 (건당 200,000원 × 2건)',
    header,
    '| 1 | 김위원 | 가대 | 교수 | 1건 | 200,000원 |',
    '| 2 | 김위원 | 가대 | 강사 | 1건 | 200,000원 |',
    '| 합계 |  |  |  | 2건 | 400,000원 |',
  ].join('\n');
  const generated = [
    '    (6) 자 문 료 : 900,000원',
    header,
    '| 1 | 김위원 | 가대 | 강사 | 2건 | 400,000원 |',
    '| 2 | 김위원 | 가대 | 교수 | 1건 | 500,000원 |',
    '| 합계 |  |  |  | 3건 | 900,000원 |',
  ].join('\n');
  assert.equal(refreshConsultFees(saved, generated), [
    '  (7) 자 문 료 : 900,000원',
    header,
    '| 1 | 김위원 | 가대 | 교수 | 1건 | 500,000원 |',
    '| 2 | 김위원 | 가대 | 강사 | 2건 | 400,000원 |',
    '| 합계 |  |  |  | 3건 | 900,000원 |',
  ].join('\n'));
});

test('명단 불일치·중복·비표준 금액·불완전한 표는 일부만 바꾸지 않는다', () => {
  for (const saved of [
    before.replace('가대', '다른 소속'),
    before.replace('이위원 | 나대', '김위원 | 가대'),
    before.replace('200,000원 |', '200,000원 (협의 중) |'),
    before.slice(0, before.indexOf('| 합계')),
    before + '\n' + before,
  ]) assert.equal(refreshConsultFees(saved, after), saved);
  assert.equal(refreshConsultFees(before, after.replace('이위원 | 나대', '김위원 | 가대')), before);
});

test('표 없는 공문은 표준 금액 행만 갱신한다', () => {
  const note = '자문료 : 300,000원 (기존 예산 참고)\n';
  assert.equal(refreshConsultFees(note + before.split('\n')[0], after), note + after.split('\n')[0]);
  assert.equal(refreshConsultFees(note, after), note);
  assert.equal(refreshConsultFees(before, ''), before);
});
