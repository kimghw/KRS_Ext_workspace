import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createConsultBox } from '../gmconsultbox.js';
import { addFiles, blankConsult, mergeAll } from '../src/consult.js';
import { opinionJobs } from '../src/opinion.js';
import { blankOpinion, opinionSources } from '../src/opiniondraft.js';
import { createLocationChecks } from '../src/opinionchecks.js';
import { structure } from '../src/input.js';

function sample() {
  const files = ['제1장 조건\n표 1 측정값\n결론', '제2장 시험\n그림 1 분석\n결론'].map((s, i) => ({
    name: '원문' + (i + 1) + '.txt', consult: 'works', dataUrl: 'data:text/plain;base64,' + Buffer.from(s).toString('base64'),
  }));
  const consult = blankConsult();
  consult.edited = true;
  addFiles(consult, 'works', files.map(f => ({ src: f.name })));
  mergeAll(consult);
  return { consult, files, draft: {} };
}

const readRows = input => JSON.parse(input.split('\n')[0]).rows;
const matched = ({ n }) => ({ n, state: 'matched', reason: '해당 위치에 시험 근거가 있습니다.', suggestion: null });
const verdict = (input, fn = matched) => structure('consultLocation', { checks: readRows(input).map(fn) });

test('생성 후 독립적으로 25개를 대조하고, 없는 표·틀린 자문 번호·없는 자료를 승인하지 않는다', async t => {
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const doc = window.document, work = sample();
  const tags = ['자문1-1·1-2 결론', '자문1-1 표 1', '자문1-1 제1장', '자문1-2 그림 1', '자문1-2 제2장'];
  const questions = Array.from({ length: 25 }, (_, i) => ({
    location: ['자문1-3 결론', '자문1-1 표 99', '자문9-1 제1장'][i] || tags[i % 5],
    question: (i + 1) + '번째 측정 조건이 명확한가?',
  }));
  const calls = [];
  const box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work }),
    askOpinion: async () => {
      calls.push('문항 생성');
      return structure('consultOpinion', { kind: 'report', scope: '본문', questions });
    },
    askLocation: async input => {
      calls.push(readRows(input).length);
      return verdict(input, r => r.n === 4 ? { n: 4, state: 'error', reason: '그림의 내용이 다릅니다.', suggestion: '자문1-2 그림 88' }
        : r.n === 2 ? { n: 2, state: 'error', reason: '표 번호 오류', suggestion: '자문1-1 표 1' } : matched(r));
    },
  });
  box.update();
  doc.querySelector('[data-op="auto"]').click();
  await t.waitFor(() => assert.ok(!box.isBusy() && work.consult.works[0].opinion), { timeout: 10_000 });
  const { form, check } = work.consult.works[0].opinion;
  assert.deepEqual(calls, ['문항 생성', 25]);
  assert.deepEqual(check.rows.slice(0, 5).map(r => r.state), ['error', 'error', 'error', 'error', 'matched']);
  assert.equal(check.rows[1].suggestion, '자문1-1 표 1');
  assert.equal(check.rows[3].suggestion, '', '원문에 없는 제안은 노출하지 않는다');
  assert.equal(form.areas[0][1][1][0], '자문1-1 표 99', '당사자 검토 전에는 자동 교체하지 않는다');
  assert.match(doc.querySelector('[data-check-text]').textContent, /오류 4/);
  assert.doesNotMatch(JSON.stringify(check), /data:|표 1 측정값/);
});

test('파일을 추가한 뒤 직접 편집한 문항을 유지하고 바뀐 원문 전체로 재검증한다', async t => {
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const doc = window.document, work = sample(), requests = [];
  const box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work }),
    askOpinion: async () => assert.fail('문항은 새로 만들지 않는다'),
    askLocation: async input => { requests.push(input); return verdict(input); },
  });
  box.update();
  doc.querySelector('[data-op="manual"]').click();
  const item = work.consult.works[0];
  await t.waitFor(() => assert.ok(!box.isBusy() && item.opinion), { timeout: 10_000 });
  item.opinion.form.areas[0][1][0] = ['자문1-3 결론', '추가된 결과가 적절한가?'];
  const before = structuredClone(item.opinion.form), key = item.opinion.key;
  const name = '추가.txt';
  work.files = [...work.files, {
    name, consult: 'works', dataUrl: 'data:text/plain;base64,' + Buffer.from('새 본문 표시\n결론').toString('base64'),
  }];
  addFiles(work.consult, 'works', [{ src: name }], item.id);
  box.update();
  assert.ok(!opinionJobs(work.consult)[0].opinion);
  assert.match(box.attachmentIssue(), /변경/);
  const confirmations = [];
  window.confirm = msg => { confirmations.push(msg); return false; };
  for (const act of ['auto', 'manual']) doc.querySelector('[data-op="' + act + '"]').click();
  assert.equal(confirmations.length, 2);
  assert.match(confirmations[0], /자문 1번.*교체/);
  assert.equal(item.opinion.key, key);
  doc.querySelector('[data-op="reuse"]').click();
  await t.waitFor(() => assert.ok(!box.isBusy() && item.opinion.key !== key), { timeout: 10_000 });
  assert.deepEqual(item.opinion.form, before);
  assert.equal(requests.length, 1);
  assert.match(requests[0], /새 본문 표시/);
  assert.equal(readRows(requests[0]).length, 25);
  assert.equal(item.opinion.check.rows[0].state, 'matched');
  assert.equal(box.attachmentIssue(), '');
  assert.equal(work.consult.files.filter(f => f.opinionFor).length, 2);
});

function setup(ask, origin = '본문 검토') {
  const work = sample();
  const job = opinionJobs(work.consult)[0];
  const form = blankOpinion(job.work);
  for (const [, rows] of form.areas) {
    rows.forEach((r, i) => { r[0] = ['자문1-1·1-2 결론', '자문1-1 표 1', '자문1-1 제1장', '자문1-2 그림 1', '자문1-2 제2장'][i]; });
  }
  job.opinion = job.work.opinion = { key: job.key, form, origin };
  const changes = [];
  const checks = createLocationChecks({
    currentJob: () => opinionJobs(work.consult)[0], sources: () => work.files, ask, changed: () => changes.push(1),
  });
  return { work, job, changes, checks };
}

test('양식 가져오기는 로컬에서 대조하고, 직접 요청한 검증이 실패해도 문항을 보존한다', async () => {
  let calls = 0;
  const { job, checks } = setup(async () => { calls++; throw Error('연결 실패'); }, 'Word 양식');
  job.opinion.form.areas[0][1][1][0] = '자문1-1 표 99';
  const before = structuredClone(job.opinion.form);
  await checks.start(job);
  assert.equal(calls, 0);
  assert.equal(checks.state(job).rows[1].state, 'error');
  assert.equal(checks.state(job).rows[0].state, 'review');
  await checks.start(job, { manual: true });
  assert.equal(calls, 1);
  assert.match(checks.state(job).note, /Claude 검증을 마치지/);
  assert.equal(checks.state(job).rows[1].state, 'error');
  assert.deepEqual(job.opinion.form, before);
});

test('편집 중인 빈 질문은 보류하고 나머지 질문은 원래 번호로 검증한다', async () => {
  const requested = [];
  const { job, checks } = setup(async input => {
    requested.push(...readRows(input).map(r => r.n));
    return verdict(input);
  });
  job.opinion.form.areas[0][1][1][1] = '';
  await checks.start(job);
  assert.equal(requested.length, 24);
  assert.deepEqual(requested.slice(0, 3), [1, 3, 4]);
  const { rows, note } = checks.state(job);
  assert.equal(note, '');
  assert.equal(rows[1].state, 'review');
  assert.match(rows[1].reason, /질문을 완성/);
  assert.equal(rows.filter(r => r.state === 'matched').length, 24);
});

test('자료 추가 및 카드 전환 뒤에는 늦게 끝난 대조의 결과를 버린다', async () => {
  for (const switched of [false, true]) {
    const latch = Promise.withResolvers();
    const { work, job, checks, changes } = setup(async input => { await latch.promise; return verdict(input); });
    const material = await opinionSources({ ...job, sources: work.files });
    const pending = checks.start(job, { material });
    assert.ok(checks.state(job).busy);
    if (switched) checks.reset();
    else addFiles(work.consult, 'works', [{ src: '보완.txt' }], job.work.id);
    latch.resolve();
    await pending;
    assert.equal(changes.length, 0);
    assert.ok(checks.state(job).rows.every(r => r.state === 'pending'));
    assert.ok(!checks.state(job).busy);
  }
});

test('저장된 판정은 문서 번호가 바뀌면 무효이며 배분 경고는 편집 즉시 갱신된다', async () => {
  const { job, checks } = setup(async input => verdict(input));
  await checks.start(job);
  assert.ok(checks.state(structuredClone(job)).rows.every(r => r.state === 'matched'));
  assert.ok(checks.state({ ...job, no: 2 }).rows.every(r => r.state === 'pending'));
  assert.equal(checks.state(job).spread, '');
  job.opinion.form.areas[0][1][1][0] = '자문1-2 그림 1';
  checks.start(job, { edited: 2 });
  assert.match(checks.state(job).spread, /자문1-1 9 · 자문1-2 11/);
  assert.equal(checks.state(job).rows.filter(r => r.state === 'pending').length, 1);
  assert.equal(checks.suggestion(job, 2, '임의 제안'), false);
  checks.reset();
});
