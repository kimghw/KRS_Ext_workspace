import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addExpert, addWork, blankConsult, casesFrom, consultCosts } from '../src/consult.js';
import { mergeCandidates, mergedDraft, selectedParts } from '../src/consultmerge.js';
import { consultMethod, consultPeriodDraft, consultTerms, mergedTerms } from '../src/consultterms.js';
import { amountOf, compose, consultDetail, draftForRecord, varsFor } from '../src/gongmun.js';

function round(no) {
  const consult = { ...blankConsult(), edited: true };
  const paper = addWork(consult, { report: '검토서', method: '서면', fee: 650000 });
  const visit = addWork(consult, { report: '현장 조사', method: '대면', hours: 1.5, feeMode: 'grade' });
  const other = addWork(consult, { report: '발표', method: '온라인', feeMode: 'flat', fee: 350000 });
  addExpert(consult, { name: '가위원', grade: 'AAA' }).works = [paper.id, visit.id];
  addExpert(consult, { name: '나위원', grade: 'S' }).works = [other.id];
  const draft = { method: '서면', unit: 650000, fee: 999999, place: '서면' };
  draft.cases = casesFrom(consult, {}, draft);
  return { card: { id: 'consult:r' + no, no }, project: '시험 과제', consult, draft, body: '직접 쓴 공문' };
}

test('혼합 방식의 본문·위원별 합계·결재선·세부내역은 건별 계산액을 사용한다', () => {
  const work = round(1);
  const before = structuredClone(work);
  const ctx = { consult: work.consult, terms: consultTerms(work) };
  assert.equal(consultMethod(work), '서면 · 대면 · 온라인');
  const body = compose('consult', work.draft, ctx).body;
  assert.match(body, /자문방식 : 서면 · 대면 · 온라인/);
  assert.doesNotMatch(body, /자문장소 : 서면|건당 650,000원/);
  assert.match(body, /가위원.*2건 \| 800,000원/);
  assert.match(body, /나위원.*1건 \| 350,000원/);
  assert.match(body, /3건 \| 1,150,000원/);
  assert.equal(amountOf('consult', work.draft), 1150000);
  const record = draftForRecord('consult', work.draft);
  assert.equal(record.fee, 1150000);
  assert.equal(record.method, '서면');
  assert.equal(record.cases[0].method, undefined);
  const detail = consultDetail(work.draft, ctx);
  assert.deepEqual(detail.groups.flatMap(g => g.items), [
    { report: '검토서\n서면', fee: '200,000원' },
    { report: '현장 조사\n대면 1.5시간', fee: '600,000원' },
    { report: '발표\n온라인', fee: '350,000원' },
  ]);
  assert.equal(detail.total, '1,150,000원');
  assert.deepEqual(work, before);
});

test('공통 일정과 선택한 라운드별 참여 위원의 회신 기한만 모으고 원본은 보존한다', () => {
  const first = round(1), next = round(2);
  Object.assign(first.draft, { from: '2026-12-21', to: '2026-12-25' });
  first.consult.experts[0].replyBy = '2026-12-23';
  first.consult.experts[1].replyBy = '2027-01-10';
  next.consult.experts[0].replyBy = '2026-02-30';
  next.consult.experts[1].replyBy = '2026-12-28';
  const before = structuredClone([first, next]);
  const groups = mergeCandidates([first, next]);
  const selected = new Set([groups[0].people[0].key, groups[1].people[1].key]);
  const merged = mergedDraft(first, selectedParts(groups, selected));
  assert.deepEqual([merged.from, merged.to], ['2026-12-21', '2026-12-28']);
  assert.equal(consultPeriodDraft(first).to, '2027-01-10');
  assert.equal(consultPeriodDraft(next).from, '2026-12-28');
  assert.deepEqual([first, next], before);
});

test('라운드 부분 병합은 열지 않은 카드도 계산하고 위원별로 다시 묶을 때 방식과 금액의 짝을 지킨다', () => {
  const first = round(1), next = round(2);
  next.consult.works[1].feeMode = 'flat';
  next.consult.works[1].fee = 310000;
  next.consult.experts[1].works = [next.consult.works[0].id];
  next.draft.cases.forEach(row => { row.fee = 999999; });
  const before = structuredClone(next);
  const costs = consultCosts(next.consult, next.draft);
  const groups = mergeCandidates([next, first], {}, undefined, costs);
  const expert = next.consult.experts[0];
  assert.equal(groups[1].people[0].total, costs.byExpert.get(expert).total);
  assert.equal(groups[1].people[0].rows[0], costs.cases[0], '열린 카드의 배정 행을 그대로 쓴다');
  const selected = new Set([groups[0].people[0].key, ...groups[1].people.map(p => p.key)]);
  const parts = selectedParts(groups, selected);
  const draft = mergedDraft(next, parts);
  const terms = mergedTerms(parts);
  assert.equal(terms[2], costs.lines[0].terms, '위원 선택 순서와 관계없이 계산 행에 붙은 조건을 쓴다');
  assert.equal(varsFor('consult', draft, { terms }).자문방식, '서면 · 대면');
  assert.equal(draft.fee, 1510000);
  assert.equal(draft.unit, null);
  const detail = consultDetail(draft, { terms });
  assert.deepEqual(detail.groups[0].items.map(row => row.fee), ['200,000원', '600,000원', '200,000원', '310,000원']);
  assert.deepEqual(detail.groups[1].items, [{ report: '검토서\n서면', fee: '200,000원' }]);
  assert.deepEqual(next, before);
});

test('구형 서면 라운드는 같은 위원의 두 행을 한 번씩만 넣고 미정인 대면 금액을 덮지 않는다', () => {
  const card = (no, draft) => ({ card: { id: 'consult:r' + no, no }, project: '시험 과제', draft });
  const written = card(1, { place: '서면', unit: 300000, cases: [
    { name: '가위원', report: 'A', fee: 300000 },
    { name: '가위원', report: 'B', fee: 400000 },
  ] });
  const visit = card(2, { method: '대면', cases: [{ name: '나위원', report: 'C' }] });
  const groups = mergeCandidates([written, visit]);
  assert.equal(groups[0].people.length, 1);
  assert.equal(groups[0].people[0].total, 400000);
  assert.equal(groups[1].people[0].total, null);
  const parts = selectedParts(groups, new Set(groups.map(g => g.people[0].key)));
  const draft = mergedDraft(written, parts);
  assert.deepEqual(draft.cases.map(row => row.fee), [200000, 200000, null]);
  assert.deepEqual([draft.unit, draft.fee], [null, null]);
  assert.deepEqual(mergedTerms(parts).map(t => t.method), ['서면', '서면', '대면']);
  assert.deepEqual(written.draft.cases.map(row => row.fee), [300000, 400000]);
});

test('건에 별도 방식을 지정하지 않은 초안의 표시를 유지하고, 기존 서면 비용도 병합 때 20만원으로 맞춘다', () => {
  const work = round(1);
  work.consult.works = [{ id: work.consult.works[0].id, report: '검토서', fee: 650000 }];
  work.consult.experts.length = 1;
  work.draft.cases = [{ name: '가위원', report: '검토서', fee: 650000 }];
  const groups = mergeCandidates([work]);
  const parts = selectedParts(groups, new Set([groups[0].people[0].key]));
  assert.equal(consultTerms(work), undefined);
  assert.equal(mergedTerms(parts), undefined);
  assert.equal(consultMethod(work), '서면');
  const draft = mergedDraft(work, parts);
  assert.equal(draft.fee, 200000);
  assert.deepEqual(consultDetail(draft).groups[0].items, [{ report: '검토서', fee: '200,000원' }]);
});

test('각 라운드에 전체 적용한 기본 방식이 서로 다르면 병합 공문에 둘 다 표시한다', () => {
  const parts = ['서면', '대면'].map(method => ({ work: { draft: { method } }, rows: [{}, {}] }));
  assert.deepEqual(mergedTerms(parts).map(t => t.method), ['서면', '서면', '대면', '대면']);
});

test('열지 않은 라운드의 같은 ZIP 사본은 금액과 표시 방식 모두 한 건으로 센다', () => {
  const work = round(1);
  const { consult } = work;
  const [original, copy] = consult.works;
  consult.works[1] = { ...original, id: copy.id };
  consult.files = [original, copy].map((w, i) => ({
    tab: 'works', src: i + '.zip', path: '검토서.pdf', work: w.id,
  }));
  const sources = consult.files.map(f => ({ name: f.src, consult: 'works', dataUrl: 'data:application/zip;base64,QQ==' }));
  const filesOf = w => w === work ? sources : undefined;
  const groups = mergeCandidates([work], {}, filesOf);
  const parts = selectedParts(groups, new Set([groups[0].people[0].key]));
  const draft = mergedDraft(work, parts);
  assert.equal(draft.fee, 200000);
  assert.equal(mergedTerms(parts, filesOf).length, 1);
  assert.equal(work.files, undefined);
});
