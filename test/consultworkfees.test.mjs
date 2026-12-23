import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addExpert, addExpertsWork, addFiles, addWork, assignedWorks, blankConsult, casesFrom,
  mergeAll, normalizeConsult, setFileWork, setHours, setWork, splitAll, splitWork,
} from '../src/consult.js';
import { hasWorkTerms, workFee, workTerms } from '../src/consultfee.js';
import { consultTotal } from '../src/gongmun.js';

test('서면·대면·온라인을 섞어도 배정한 건별로 계산하고 공문 표에는 금액만 넣는다', () => {
  const m = blankConsult();
  setHours(m, 2);
  addWork(m, { report: '서면 검토', fee: 750000, hours: 3 });
  addWork(m, { report: '현장 검토', method: '대면', hours: '1.5시간', feeMode: 'grade', fee: 100000 });
  addWork(m, { report: '화상 회의', method: '온라인', feeMode: 'flat', fee: '300,000' });
  for (const [name, grade] of [['갑', 'AAA'], ['을', 'A'], ['병', '']]) {
    addExpert(m, { name, grade }).works = m.works.map(w => w.id);
  }
  addExpert(m, { name: '미배정', grade: 'S' });
  const draft = { method: '서면', unit: 250000 };
  const cases = casesFrom(m, {}, draft);
  assert.deepEqual(cases.map(r => r.fee), [
    200000, 600000, 300000,
    200000, 300000, 300000,
    200000, 250000, 300000,
  ]);
  assert.equal(consultTotal({ ...draft, cases }), 2650000);
  assert.ok(cases.every(row => !('method' in row || 'hours' in row || 'feeMode' in row)));
  assert.equal(workFee(m.works[1], m.experts[2], m, {}), 200000);
  assert.equal(workFee(m.works[2], m.experts[0], m, draft), 300000);
});

test('서면은 기존 단가와 건별 금액을 무시하고 방식을 다시 바꾸면 이전 설정을 복원한다', () => {
  const m = blankConsult();
  const w = addWork(m, { fee: 125000 });
  const e = addExpert(m, { name: '갑', grade: 'S' });
  const draft = { method: '온라인', unit: 450000 };
  assert.equal(hasWorkTerms(w), false);
  assert.equal(workFee(w, e, m, draft), 125000);
  assert.equal(casesFrom(m, {}, { written: true })[0].fee, 200000);
  setWork(m, w.id, { feeMode: 'grade', hours: 1.5 });
  assert.equal(workFee(w, e, m, draft), 750000);
  setWork(m, w.id, { method: '서면' });
  assert.equal(workFee(w, e, m, draft), 200000);
  assert.deepEqual([w.feeMode, w.fee, w.hours, e.grade], ['grade', 125000, 1.5, 'S']);
  setWork(m, w.id, { method: '', hours: '' });
  assert.deepEqual(workTerms(w, m, draft), { method: '온라인', hours: 1, feeMode: 'grade', fee: 450000 });
  setHours(m, 2);
  assert.equal(workFee(w, e, m, draft), 1000000);
  setWork(m, w.id, { feeMode: 'flat' });
  assert.equal(workFee(w, e, m, draft), 125000);
  setWork(m, w.id, { fee: '' });
  assert.equal(workFee(w, e, m, draft), 450000);
  assert.equal(workFee(w, e, m, {}), 200000);
  setWork(m, w.id, { fee: 0 });
  assert.equal(workFee(w, e, m, draft), 0);
});

test('저장·복원과 병합·나누기·위원 추가 카드가 원래 건의 지급 기준을 잇는다', () => {
  const m = blankConsult();
  m.edited = true;
  const [a, b] = addFiles(m, 'works', [{ src: '보고서.pdf' }, { src: '부록.pdf' }]);
  const options = { method: '대면', hours: 2.5, feeMode: 'grade', fee: 650000 };
  setWork(m, a.work, options);
  setWork(m, b.work, { method: '서면' });
  const check = model => {
    for (const { method, hours, feeMode, fee } of model.works) assert.deepEqual({ method, hours, feeMode, fee }, options);
  };
  assert.ok(mergeAll(m));
  assert.ok(setFileWork(m, b.key, 'new'));
  check(m);
  assert.ok(mergeAll(m));
  assert.ok(splitAll(m));
  check(m);
  const ids = splitWork(m, a.work, a.key, [{ src: '앞.pdf' }, { src: '뒤.pdf' }]);
  assert.equal(ids.length, 2);
  assert.equal(m.works.length, 3);
  const restored = normalizeConsult(JSON.parse(JSON.stringify(m)));
  check(restored);
  const next = addExpertsWork({ consult: restored, draft: {}, card: { id: 'consult' } }, { id: 'consult:next' });
  check(next.consult);
  setWork(next.consult, ids[0], { method: '기타', hours: -2, feeMode: '알 수 없음' });
  assert.equal(hasWorkTerms(next.consult.works[0]), false);
  check(restored);
});

test('보고서 없는 자문과 이전 카드, 중복 ZIP에서도 위원별 지급 기준을 따른다', () => {
  const m = blankConsult();
  const e = addExpert(m, { name: '갑' });
  assert.equal(casesFrom(m)[0].fee, null);
  assert.equal(casesFrom(m, {}, { method: '대면' })[0].fee, 200000);
  assert.equal(casesFrom(m, {}, { method: '서면', unit: 550000 })[0].fee, 200000);
  const sources = ['자료.zip', '사본.zip'].map(name => ({ name, consult: 'works', dataUrl: 'data:;base64,QUJD' }));
  addFiles(m, 'works', sources.map(f => ({ src: f.name, path: '본문.pdf' })));
  e.works = m.works.map(w => w.id);
  assert.equal(assignedWorks(m, e, sources).length, 1);
  setWork(m, e.works[1], { method: '대면', feeMode: 'grade', hours: 2 });
  assert.equal(assignedWorks(m, e, sources).length, 2);
  assert.deepEqual(casesFrom(m, {}, { written: true, sources, unit: 175000 }).map(r => r.fee), [200000, 175000]);
});
