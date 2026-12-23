import test from 'node:test';
import assert from 'node:assert/strict';
import { libraryQuestionKey, normalizeLibrary, removeQuestion, upsertQuestion } from '../src/opinionlibrary.js';
import { OPINION_LIMITS } from '../src/opiniondraft.js';

const entry = {
  id: 'a', n: 13, question: '통계와 수치의 산출 근거를 명확히 제시하였는가?',
  area: '조사 및 분석의 타당성', kind: '공통', reportType: 'report',
  createdAt: 10, updatedAt: 20,
};
const privateData = {
  location: '자문4-1 표 2', files: [{ name: '보고서.pdf' }], check: { reason: '원문' },
  answer: '개별 의견', signature: '서명', score: 3, work: { id: 'w' },
};

test('문항 번호의 저장 표시는 공백과 물음표 모양만 다른 중복은 묶고 미완성 질문은 제외한다', () => {
  const key = libraryQuestionKey('검토 근거가 명확한가?');
  assert.ok(key);
  assert.equal(libraryQuestionKey(' 검토  근거가\n명확한가 ？ '), key);
  assert.notEqual(libraryQuestionKey('검토 근거가 충분한가?'), key);
  for (const value of [undefined, '검토 근거가 명확한가.', '??', '가'.repeat(OPINION_LIMITS.question) + '?']) {
    assert.equal(libraryQuestionKey(value), '');
  }
});

test('저장 목록은 유효한 문항과 분류만 남기며 중복·손상된 항목을 걸러낸다', () => {
  assert.deepEqual(normalizeLibrary(null), []);
  assert.deepEqual(normalizeLibrary({ entries: [entry] }), []);
  const items = normalizeLibrary([
    null, 42, {}, { question: '식별자가 있는가?' }, { id: 'a', question: '서술문' },
    { ...entry, ...privateData }, { ...entry, id: 'b', question: ' 통계와  수치의 산출 근거를\n명확히 제시하였는가 ？' },
    { ...entry, question: '다른 내용인가?' },
    { id: 'b', question: '다른 내용인가?', kind: '설명', area: '가'.repeat(OPINION_LIMITS.area + 1), reportType: 'toString' },
    { id: 'c', question: '가'.repeat(OPINION_LIMITS.question) + '?' },
  ]);
  assert.deepEqual(items, [
    entry, { id: 'b', question: '다른 내용인가?', kind: '', area: '', reportType: '', createdAt: 0, updatedAt: 0 },
  ]);
  assert.deepEqual(normalizeLibrary(items), items);
});

test('새로 저장하면 새 식별자로 맨 앞에 넣고 원래 건의 위치나 답변은 복사하지 않는다', () => {
  const before = Object.freeze([Object.freeze({ ...entry })]);
  const input = { id: 'a', question: ' 현장에서\t활용할 수 있는가？\n', area: '  내용의  충실성 ',
    kind: '맞춤', reportType: 'guide', createdAt: 2, ...privateData };
  const { entries, item, duplicate } = upsertQuestion(before, input, { newId: 'b', now: 40 });
  assert.equal(duplicate, false);
  assert.deepEqual(item, { id: 'b', question: '현장에서 활용할 수 있는가？', area: '내용의 충실성',
    kind: '맞춤', reportType: 'guide', createdAt: 40, updatedAt: 40 });
  assert.deepEqual(entries, [item, entry]);
  assert.deepEqual(before, [entry]);
  const again = upsertQuestion(entries, '현장에서  활용할 수 있는가?', { now: 99 });
  assert.deepEqual(again, { entries, item, duplicate: true });
});

test('편집은 같은 자리와 최초 저장 시각을 유지하고 중복이나 이미 삭제한 문항을 덮어쓰지 않는다', () => {
  const { entries, item } = upsertQuestion([entry], '사용하기 쉬운가?', { now: 30 });
  assert.ok(item.id && item.id !== entry.id);
  const edit = upsertQuestion(entries, { question: '근거가 있는가?', ...privateData }, { id: 'a', now: 50 });
  assert.deepEqual(edit.entries, [item, { ...entry, question: '근거가 있는가?', updatedAt: 50 }]);
  assert.deepEqual(entries, [item, entry]);
  const changeKind = upsertQuestion(edit.entries, { question: edit.item.question, kind: '맞춤' }, { id: 'a', now: 60 });
  assert.equal(changeKind.duplicate, false);
  assert.deepEqual(changeKind.item, { ...edit.item, kind: '맞춤', updatedAt: 60 });
  assert.deepEqual(upsertQuestion(entries, item.question, { id: 'a' }), { entries, item, duplicate: true });
  const removed = removeQuestion(entries, 'a');
  assert.deepEqual(removed, [item]);
  assert.deepEqual(removeQuestion(removed, 'a'), [item]);
  assert.deepEqual(entries, [item, entry]);
  assert.throws(() => upsertQuestion(removed, entry, { id: 'a' }), /목록에 없습니다/);
  assert.throws(() => upsertQuestion(entries, '새 문항인가?', { newId: 'a' }), /식별자/);
});

test('원래 문항 번호는 1~100 중 정수만 기억하며 수정할 때 비울 수 있다', () => {
  for (const n of [0, 101, 1.5, '1', null, undefined]) {
    const item = upsertQuestion([entry], { n, question: entry.question }, { id: entry.id }).item;
    assert.equal(item.n, undefined);
    assert.equal(normalizeLibrary([{ ...entry, n }])[0].n, undefined);
  }
  for (const n of [1, 25, 26, 100]) {
    const { entries, item } = upsertQuestion([], { n, question: entry.question });
    assert.equal(item.n, n);
    assert.equal(upsertQuestion(entries, '문항만 바꾸는가?', { id: item.id }).item.n, n);
  }
});

test('질문이 아니거나 글자 한도를 넘으면 잘라 저장하지 않는다', () => {
  for (const question of [null, [], 5, '', '   ', '？', '??', '서술문', '내용? 뒤의 말']) {
    assert.throws(() => upsertQuestion([], { question }), /물음표/);
  }
  const limit = '가'.repeat(OPINION_LIMITS.question - 1) + '？';
  assert.equal(upsertQuestion([], limit).item.question, limit);
  assert.throws(() => upsertQuestion([], '가' + limit), /61자/);
});
