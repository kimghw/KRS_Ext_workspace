import test from 'node:test';
import assert from 'node:assert/strict';
import { formProblem } from '../src/opinion.js';
import { changeStructure, questionCount, questionIndex, questionNumber, questionRow, standardLayout } from '../src/opinionstructure.js';

const form = { title: '보고서', scope: '검토 범위', areas: [
  ['구성', [['전체', '목적을 밝혔는가?']]],
  ['적용', [['2쪽', '방법이 명확한가?'], ['4쪽', '근거가 있는가?']]],
] };

test('그룹과 문항을 옮겨도 위치와 질문 쌍이 유지되고 번호는 처음부터 이어진다', () => {
  const moved = changeStructure(form, { action: 'moveQuestion', a: 1, i: 1, to: 0 });
  const revised = changeStructure(moved, { action: 'questionUp', a: 0, i: 1 });
  const reordered = changeStructure(revised, { action: 'areaDown', a: 0 });
  assert.deepEqual(reordered.areas.map(([name]) => name), ['적용', '구성']);
  assert.equal(questionCount(reordered), 3);
  assert.deepEqual(questionIndex(reordered, 2), { a: 1, i: 0 });
  assert.equal(questionNumber(reordered, 1, 1), 3);
  assert.equal(questionRow(reordered, 0), null);
  assert.equal(questionRow(reordered, 4), null);
  assert.deepEqual(questionRow(reordered, 2), ['4쪽', '근거가 있는가?']);
  assert.equal(form.areas[1][1].length, 2);
  assert.equal(formProblem(reordered), '');
  assert.match(formProblem(changeStructure(form, { action: 'addQuestion', a: 0 })), /2번/);
  assert.match(formProblem(changeStructure(form, { action: 'addArea' })), /4번/);
  assert.equal(standardLayout(reordered), false);
});

test('마지막 그룹과 그룹의 마지막 문항은 남기고 14개 그룹과 100문항까지 허용한다', () => {
  const last = changeStructure(form, { action: 'removeArea', a: 1 });
  assert.throws(() => changeStructure(last, { action: 'removeArea', a: 0 }), /그룹/);
  assert.throws(() => changeStructure(form, { action: 'removeQuestion', a: 0, i: 0 }), /문항/);
  assert.throws(() => changeStructure(form, { action: 'moveQuestion', a: 0, i: 0, to: 1 }), /문항/);
  assert.throws(() => changeStructure(form, { action: 'questionUp', a: 0, i: 0 }), /선택/);
  assert.throws(() => changeStructure(form, { action: 'addQuestion', a: '1' }), /선택/);
  const groups = { ...form, areas: Array(14).fill(form.areas[0]) };
  assert.equal(formProblem(groups), '');
  assert.throws(() => changeStructure(groups, { action: 'addArea' }), /14/);
  const many = { ...form, areas: [['그룹', Array(100).fill(['1쪽', '확인했는가?'])]] };
  assert.equal(formProblem(many), '');
  assert.throws(() => changeStructure(many, { action: 'addQuestion', a: 0 }), /100/);
  assert.throws(() => changeStructure(many, { action: 'addArea' }), /100/);
});
