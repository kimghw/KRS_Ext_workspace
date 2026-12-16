import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createConsultBox } from '../gmconsultbox.js';
import { addFiles, blankConsult, mergeAll } from '../src/consult.js';
import { opinionJobs } from '../src/opinion.js';
import { blankOpinion, opinionSources } from '../src/opiniondraft.js';
import { pairedReportAreas } from '../src/opinioncriteria.js';
import { createLocationChecks } from '../src/opinionchecks.js';
import { changeStructure } from '../src/opinionstructure.js';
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
      calls.push(readRows(input).map(r => r.n));
      return verdict(input, r => r.n === 4 ? { n: 4, state: 'error', reason: '그림의 내용이 다릅니다.', suggestion: '자문1-2 그림 88' }
        : r.n === 2 ? { n: 2, state: 'error', reason: '표 번호 오류', suggestion: '자문1-1 표 1' } : matched(r));
    },
  });
  box.update();
  doc.querySelector('[data-op="auto"]').click();
  await t.waitFor(() => assert.ok(!box.isBusy() && work.consult.works[0].opinion), { timeout: 10_000 });
  const { form, check } = work.consult.works[0].opinion;
  assert.deepEqual(calls, ['문항 생성', Array.from({ length: 25 }, (_, i) => i + 1), [1, 2, 3, 4], [2, 3]]);
  assert.match(check.note, /4문항을 자동 재검증/);
  assert.deepEqual(check.rows.slice(0, 5).map(r => r.state), ['error', 'error', 'matched', 'error', 'matched']);
  assert.equal(check.rows[1].suggestion, '', '최종 검증에서 거부된 후보를 적용하지 않는다');
  assert.equal(check.rows[2].previousLocation, '자문9-1 제1장');
  assert.equal(form.areas[0][1][2][0], '자문1-1 제1장', '실제 제1장을 유일하게 가진 문서로 보정한다');
  assert.equal(check.rows[3].suggestion, '', '원문에 없는 제안은 노출하지 않는다');
  assert.equal(form.areas[0][1][1][0], '자문1-1 표 99', '최종 검증을 통과하지 못하면 원래 값을 유지한다');
  assert.match(doc.querySelector('[data-check-text]').textContent, /오류 3/);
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
  const madeAt = item.opinion.createdAt;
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
  assert.equal(item.opinion.createdAt, madeAt);
  assert.equal(requests.length, 2);
  assert.deepEqual(readRows(requests[0]).slice(20, 24).map(r => r.location), [
    '자문1-1·1-2 보고서 전체', '자문1-1·1-2 보고서 전체', '자문1-1·1-2 보고서 전체', '자문1-1 보고서 전체',
  ]);
  assert.ok(item.opinion.check.rows.slice(20, 24).every(r => r.state === 'matched'));
  assert.deepEqual(readRows(requests[1]).map(r => r.n), [5, 10, 15, 20, 25]);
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

test('문항 수가 다른 그룹을 연속 번호로 대조하고 그룹 구성이 달라지면 이전 결과를 쓰지 않는다', async () => {
  const calls = [];
  const { job, checks } = setup(async input => {
    calls.push(readRows(input).map(r => r.n));
    return verdict(input);
  });
  const { form } = job.opinion;
  const rows = form.areas.flatMap(([, pairs]) => pairs);
  form.areas = [['요약', rows.slice(0, 1)], ['본문', rows.slice(1)]];
  assert.equal(checks.state(job).spread, '', '총 25문항이어도 사용자 구성에 기본 배분을 강제하지 않는다');
  form.areas[1][1].push(['자문1-2 그림 1', '추가한 문항의 조건이 적절한가?']);
  await checks.start(job);
  assert.deepEqual(calls, [Array.from({ length: 25 }, (_, i) => i + 1), [26]]);
  assert.equal(checks.state(job).checked, 26);
  assert.equal(checks.state(structuredClone(job)).status, 'complete');
  form.areas[0][1].push(form.areas[1][1].pop());
  assert.equal(checks.state(job).checked, 0);
  form.areas = [['요약', rows.slice(0, 1)]];
  await checks.start(job);
  assert.deepEqual(calls.at(-1), [1]);
  assert.equal(checks.state(job).checked, 1);
});

test('문항 순서가 바뀌면 기존 검증을 중단하고 남은 묶음을 요청하지 않는다', async () => {
  let calls = 0;
  const { job, checks, changes } = setup(async input => {
    calls++;
    job.opinion.form.areas[0][1].reverse();
    return verdict(input);
  });
  job.opinion.form.areas.push(['추가', [['자문1-2 그림 1', '표시가 명확한가?']]]);
  await checks.start(job);
  assert.equal(calls, 1);
  assert.equal(changes.length, 0);
  assert.ok(checks.state(job).rows.every(r => r.state === 'pending'));
});

test('새 그룹의 질문·위치가 채워진 뒤에만 대조하고 연속 구조 편집은 한 번만 검증한다', async t => {
  const calls = [];
  const { job, checks, work } = setup(async input => {
    calls.push(readRows(input).map(r => r.n));
    return verdict(input);
  }, '기본 문항');
  const material = await opinionSources({ ...job, sources: work.files });
  const { opinion } = job;
  opinion.form.areas = [['기존', opinion.form.areas[0][1].slice(0, 2)]];
  await checks.start(job, { manual: true, material });
  assert.deepEqual(calls, [[1, 2]]);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  opinion.form = changeStructure(opinion.form, { action: 'addArea' });
  checks.start(job, { restructured: true, material });
  assert.equal(checks.state(job).checked, 0);
  assert.equal(checks.state(job).busy, false);
  assert.match(checks.state(job).note, /물음표/);
  assert.equal(checks.resume([job]), undefined);
  const added = opinion.form.areas[1][1][0];
  added[1] = '추가한 조건이 명확한가?';
  added[0] = '';
  checks.start(job, { edited: 3, material });
  assert.equal(checks.resume([job]), undefined);
  t.mock.timers.tick(1500);
  assert.equal(calls.length, 1);
  added[0] = '자문1-2 그림 1';
  checks.start(job, { edited: 3, material });
  t.mock.timers.tick(800);
  opinion.form = changeStructure(opinion.form, { action: 'areaUp', a: 1 });
  checks.start(job, { restructured: true, material });
  t.mock.timers.tick(1199);
  assert.equal(calls.length, 1);
  t.mock.timers.tick(1);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [[1, 2], [1, 2, 3]]);
  assert.equal(checks.state(job).checked, 3);
});

test('저장한 의견서의 일치 4개는 유지하고 확인 필요 20개와 오류 1개만 자동 재검증한다', async t => {
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { work, job, checks } = setup(async input => verdict(input));
  await checks.start(job);
  const old = job.opinion.check;
  old.autoDone = true; // 자동 보정 이전 버전에서 위치만 재검증한 기록
  delete old.verified;
  for (const row of old.rows.slice(4)) row.state = row.n === 25 ? 'error' : 'review';
  const before = structuredClone(job.opinion.form);
  const requests = [], wait = Promise.withResolvers();
  const doc = window.document;
  const box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work }),
    askLocation: async input => {
      requests.push(readRows(input).map(r => r.n));
      await wait.promise;
      return verdict(input, r => r.n === 25 ? { ...matched(r), state: 'review' } : matched(r));
    },
  });
  box.update();
  await t.waitFor(() => assert.equal(requests.length, 1));
  assert.deepEqual(requests[0], Array.from({ length: 21 }, (_, i) => i + 5));
  assert.match(doc.querySelector('[data-check-text]').textContent, /대체 위치 찾는 중.*21문항/);
  assert.ok(doc.querySelector('[data-op="verify"]').disabled);
  box.update();
  wait.resolve();
  await t.waitFor(() => assert.match(doc.querySelector('[data-check-text]').textContent, /일치 24 · 근거 부족 1/));
  assert.deepEqual(work.consult.works[0].opinion.form, before);
  assert.match(doc.querySelector('[data-check-note]').textContent, /21문항을 자동 재검증/);
  await t.waitFor(() => assert.ok(!box.isBusy()), { timeout: 10_000 });
  work.consult = structuredClone(work.consult);
  box.update();
  assert.equal(requests.length, 1);
  assert.ok(!doc.querySelector('[data-op="verify"]').disabled);
});

// 기존 양식의 보정 시험과 구별하여 새 두 문서 배분은 두 보고서에 모두 있는 소제목을 공통 위치로 둔다.
function assignBothReports(job) {
  for (const [, rows] of job.opinion.form.areas) {
    rows.forEach((r, i) => { r[0] = i < 3 ? '자문1-1·1-2 결론' : i === 3 ? '자문1-1 제1장' : '자문1-2 제2장'; });
  }
}

test('일반 문항은 문서 범위를 유지하여 전체로 보정하고 구체적인 문항을 전체로 통과시키지 않는다', async () => {
  const phases = [];
  const { job, checks } = setup(async input => {
    const { phase, rows } = JSON.parse(input.split('\n')[0]);
    if (phase === 'final') phases.push(rows.map(({ n, location }) => [n, location]));
    return verdict(input, r => {
      if (phase === 'final') return r.n === 3 ? { ...matched(r), state: 'review' } : matched(r);
      if ([1, 3, 4, 5].includes(r.n)) return { ...matched(r), state: 'review', reason: '한 절만으로 부족합니다.',
        suggestion: r.n === 5 ? '자문1-2 보고서 전체' : null };
      return matched(r);
    });
  });
  job.opinion.reportType = 'guide';
  assignBothReports(job);
  const first = job.opinion.form.areas[0][1];
  first[4][1] = '표 1의 측정값은 해당 항목의 실제 수치와 일치하는가?';
  const before = structuredClone(first);
  await checks.start(job);
  assert.deepEqual(phases, [[[1, '자문1-1·1-2 보고서 전체'], [3, '자문1-1·1-2 보고서 전체'], [4, '자문1-1 보고서 전체']]]);
  assert.equal(first[0][0], '자문1-1·1-2 보고서 전체');
  assert.equal(first[3][0], '자문1-1 보고서 전체');
  for (const i of [1, 2, 4]) assert.deepEqual(first[i], before[i], '대조를 통과했거나 최종 보류된 문항과 구체적인 질문은 원래 위치를 지킨다');
  assert.equal(checks.state(job).rows[4].suggestion, '');
  assert.equal(checks.state(job).spread, '');
});

test('두 시험보고서는 공통 문항도 실제 위치를 대조하고 전체 평가는 구성 등 총평에만 허용한다', async () => {
  const phases = [];
  const both = '자문1-1 제1장·자문1-2 표 1';
  const { job, checks } = setup(async input => {
    const { rows, phase } = JSON.parse(input.split('\n')[0]);
    phases.push([phase, rows.map(r => r.n)]);
    return verdict(input, r => {
      if (phase === 'final') return matched(r);
      if (r.n === 3) return { ...matched(r), state: 'review', suggestion: '자문1-1·1-2 보고서 전체' };
      if (r.n === 4) return { ...matched(r), state: 'review' };
      if (r.n === 6) return { ...matched(r), state: 'review', suggestion: both };
      if (r.n === 9) return { ...matched(r), state: 'review', suggestion: '자문1-1 표 1' };
      return matched(r);
    });
  });
  const names = ['[자문1-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', '[자문1-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf'];
  job.files.forEach((file, i) => { file.name = names[i]; });
  const docs = names.map((name, i) => ({ name, tag: '자문1-' + (i + 1), number: i + 1, text: '제1장 개요\n표 1 결과\n결론' }));
  job.opinion.reportType = 'report';
  job.opinion.form.areas = pairedReportAreas(job.files);
  const form = job.opinion.form.areas.flatMap(([, rows]) => rows);
  for (const [i, row] of form.entries()) {
    row[0] = ['자문1-1·1-2', '자문1-1·1-2', '자문1-1·1-2', '자문1-1', '자문1-2'][i % 5] + ' 결론';
  }
  form[1][0] = form[20][0] = '자문1-1·1-2 보고서 전체';
  await checks.start(job, { material: { docs, views: [] } });
  assert.deepEqual(phases.slice(1), [['repair', [2, 3, 4, 6, 9]], ['final', [6, 9]]]);
  assert.equal(form[2][0], '자문1-1·1-2 결론');
  assert.equal(form[3][0], '자문1-1 결론');
  assert.equal(form[5][0], both, '두 문서에서 대조한 별도 위치가 16자를 넘어도 보존한다');
  assert.equal(form[8][0], '자문1-1 표 1');
  const { rows } = job.opinion.check;
  assert.equal(rows[1].state, 'review', '이전 전체 위치는 AI가 승인해도 보류한다');
  assert.equal(rows[2].suggestion, '');
  assert.equal(rows[20].state, 'matched');
  rows[1] = matched(rows[1]);
  rows[2].suggestion = '자문1-1·1-2 보고서 전체';
  assert.equal(checks.state(job).rows[1].state, 'review', '복원한 이전 승인도 보류한다');
  assert.equal(checks.state(job).rows[2].suggestion, '');
  assert.equal(checks.suggestion(job, 3, rows[2].suggestion), false);
});

test('전체 검토의 참고 위치를 자동 보정으로 지우지 않는다', async () => {
  const { job, checks } = setup(async input => verdict(input, r => r.n === 21
    ? { ...matched(r), state: 'review', suggestion: '자문1-1·1-2 보고서 전체' } : matched(r)));
  job.opinion.reportType = 'guide';
  const row = job.opinion.form.areas[4][1][0];
  const withFocus = '보고서 전체\n참고 자문1-1 표 1·자문1-2 그림 1';
  row[0] = withFocus;
  await checks.start(job);
  assert.equal(row[0], withFocus);
  assert.equal(checks.state(job).rows[20].suggestion, '');
});

test('구성·완성도 공통 문항의 보고서 전체 범위는 자동으로 좁히지 않고 직접 수정한 내용은 다시 대조한다', async () => {
  const targets = ['자문1-1·1-2 결론', '자문1-1 제1장', '자문1-1 표 1', '자문1-2 그림 1'];
  const finals = [];
  const { job, checks } = setup(async input => {
    const { phase, rows } = JSON.parse(input.split('\n')[0]);
    if (phase === 'final') finals.push(rows.map(r => r.n));
    return verdict(input, r => r.n >= 21 && r.n <= 24 && r.location.endsWith('보고서 전체')
      ? { ...matched(r), state: r.n % 2 ? 'review' : 'error', suggestion: targets[r.n - 21] } : matched(r));
  });
  job.opinion.reportType = 'guide';
  const rows = job.opinion.form.areas[4][1];
  ['자문1-1·1-2', '자문1-1', '자문1-1', '자문1-2'].forEach((tag, i) => { rows[i][0] = tag + ' 보고서 전체'; });
  const before = structuredClone(rows);
  await checks.start(job);
  assert.deepEqual(rows, before);
  assert.deepEqual(finals, []);
  assert.deepEqual(checks.state(job).rows.slice(20).map(r => [r.state, r.suggestion]),
    [['review', ''], ['error', ''], ['review', ''], ['error', ''], ['matched', '']]);

  rows[1][0] = targets[1];
  rows[2][1] = '표 1의 측정값을 알아보기 쉽게 표시했는가?';
  await checks.start(job, { manual: true });
  assert.deepEqual(finals, [[23]]);
  assert.equal(rows[1][0], targets[1]);
  assert.equal(rows[2][0], targets[2]);
  assert.deepEqual(checks.state(job).rows.slice(21, 23).map(r => r.state), ['matched', 'matched']);
});

test('단계별 근거를 합치면 16자가 넘을 때 인쇄된 쪽수만 독립 검증한다', async () => {
  const { job } = setup();
  job.files = job.files.slice(0, 1);
  job.opinion.reportType = 'guide';
  const rows = job.opinion.form.areas.flatMap(a => a[1]);
  for (const row of rows) row[0] = '5.6.3';
  rows[19][0] = '5.6.3·6.4.1';
  rows[19][1] = '보고부터 인계까지의 조치 흐름이 이어지는가?';
  const docs = [{ number: 1, total: 17, text: '[PDF 7쪽]\n5.6.3 순찰\n-73-\n[PDF 14쪽]\n6.4.1 보고\n-80-\n[PDF 17쪽]\n6.6.3 인계\n-83-' }];
  const phases = [];
  const checks = createLocationChecks({
    currentJob: () => job, changed: () => {}, ask: async input => {
      const { phase } = JSON.parse(input.split('\n')[0]);
      if (phase === 'final') phases.push(readRows(input)[0].location);
      return verdict(input, r => r.n !== 20 || phase === 'final' ? matched(r) :
        { ...matched(r), state: 'review', reason: '인계가 빠졌습니다.', suggestion: '6.6.3' });
    },
  });
  await checks.start(job, { material: { docs } });
  assert.deepEqual(phases, ['73·80·83쪽']);
  assert.equal(rows[19][0], '73·80·83쪽');
  assert.equal(checks.state(job).rows[19].previousLocation, '5.6.3·6.4.1');

  rows[19][0] = '5.6.3·6.4.1';
  docs[0].text = docs[0].text.replace('-80-', '');
  await checks.start(job, { material: { docs }, manual: true });
  assert.deepEqual(phases, ['73·80·83쪽']);
  assert.equal(rows[19][0], '5.6.3·6.4.1');
  assert.equal(checks.state(job).rows[19].state, 'review');
  assert.equal(checks.state(job).rows[19].suggestion, '');
});

test('자동 보정은 파일 순번을 원문의 쪽수로 바꿔 최종 검증하며 인쇄 번호가 없는 제안은 버린다', async () => {
  const finals = [];
  const { job, checks } = setup(async input => {
    const { phase, rows } = JSON.parse(input.split('\n')[0]);
    if (phase === 'final') finals.push(rows.map(r => r.location));
    return verdict(input, r => r.n > 2 || phase === 'final' ? matched(r)
      : { ...matched(r), state: 'error', suggestion: '자문1-1 PDF ' + r.n + '쪽' });
  });
  const docs = [{ number: 1, tag: '자문1-1', text: '[PDF 1쪽]\n제1장 조건\n표 1 측정값\n결론\n- 36 -\n[PDF 2쪽]\n둘째 면' },
    { number: 2, tag: '자문1-2', text: '제2장 시험\n그림 1 분석\n결론' }];
  const rows = job.opinion.form.areas[0][1];
  for (const row of rows.slice(0, 2)) row[0] = '자문1-1 제1장';
  await checks.start(job, { material: { docs } });
  assert.deepEqual(finals, [['자문1-1 36쪽']]);
  assert.equal(rows[0][0], '자문1-1 36쪽');
  assert.equal(rows[1][0], '자문1-1 제1장');
  assert.equal(checks.state(job).rows[1].suggestion, '');
});

test('첫 발췌에서 빠진 표는 긴 원문에서 다시 찾아 관련 문항만 대조한다', async () => {
  const requests = [];
  const { job, checks, work } = setup(async input => {
    const found = input.includes('표 1 측정값');
    requests.push({ found, nos: readRows(input).map(r => r.n) });
    return verdict(input, r => r.n === 2 && !found
      ? { n: 2, state: 'review', reason: '발췌에서 표를 찾을 수 없습니다.', suggestion: null }
      : matched(r));
  });
  const material = await opinionSources({ ...job, sources: work.files });
  const text = '제1장 조건\n' + '앞'.repeat(40_000) + '\n표 1 측정값\n' + '뒤'.repeat(140_000) + '\n결론';
  material.docs[0].text = text;
  await checks.start(job, { material });
  assert.equal(material.docs[0].text, text);
  assert.equal(requests[0].found, false);
  assert.deepEqual(requests[1], { found: true, nos: [2] });
  assert.equal(checks.state(job).rows[1].state, 'matched');
});

test('자동 재검증 연결이 끊겨도 첫 오류와 제안을 유지하며 추가 호출을 반복하지 않는다', async () => {
  const requests = [];
  const { job, checks } = setup(async input => {
    requests.push(readRows(input).length);
    if (requests.length > 1) throw Error('연결 실패');
    return verdict(input, r => r.n === 3
      ? { n: 3, state: 'error', reason: '같은 장의 표를 확인하세요.', suggestion: '자문1-1 표 1' }
      : matched(r));
  });
  await checks.start(job);
  assert.equal(checks.resume([job]), undefined);
  assert.deepEqual(requests, [25, 1]);
  const result = checks.state(job);
  assert.equal(result.rows[2].state, 'error');
  assert.equal(result.rows[2].suggestion, '자문1-1 표 1');
  assert.match(result.note, /이전 판정을 유지/);
  assert.equal(result.status, 'failed');
  assert.equal(job.opinion.check.autoDone, undefined);
  assert.ok(!result.busy);
});

test('Word 양식에서 실제 검증한 18건을 유지하고 기존 미해결 7건만 복원 후 검증한다', async () => {
  const requests = [];
  const { job, checks } = setup(async input => {
    requests.push(readRows(input).map(r => r.n));
    return verdict(input);
  }, 'Word 양식');
  await checks.start(job);
  assert.equal(checks.state(job).status, 'local');
  assert.equal(checks.state(job).checked, 0);
  assert.equal(checks.resume([job]), undefined);
  const old = job.opinion.check;
  delete old.requested;
  old.autoDone = 3;
  old.verified = true;
  const missed = [1, 3, 8, 13, 15, 21, 24];
  old.rows.forEach(r => {
    delete r.checked;
    if (!missed.includes(r.n)) r.state = 'matched';
  });
  job.opinion.check = structuredClone(old);
  assert.equal(checks.state(job).checked, 18);
  await checks.resume([job]);
  assert.deepEqual(requests, [missed]);
  assert.equal(checks.state(job).status, 'complete');
  assert.equal(checks.state(job).checked, 25);
  job.opinion.check = structuredClone(job.opinion.check);
  assert.equal(checks.resume([job]), undefined);
});

test('검증한 양식에서 다시 검사하다 연결이 끊기면 기존 판정을 지키고 다음 복원 때 한 번 재시도한다', async () => {
  const requests = [];
  const { job, checks } = setup(async input => {
    requests.push(readRows(input).length);
    if (requests.length === 2) throw Error('연결 끊김');
    return verdict(input);
  }, 'Word 양식');
  await checks.start(job, { manual: true });
  const previous = structuredClone(job.opinion.check.rows);
  await checks.start(job, { manual: true });
  assert.equal(checks.state(job).status, 'failed');
  assert.deepEqual(job.opinion.check.rows, previous);
  assert.equal(checks.resume([job]), undefined);
  job.opinion.check = structuredClone(job.opinion.check);
  await checks.resume([job]);
  assert.deepEqual(requests, [25, 25, 25]);
  assert.equal(checks.state(job).status, 'complete');
});

test('원문 일부를 읽지 못하면 표가 한 문서에만 있다고 단정하거나 이전 판정을 덮어쓰지 않는다', async () => {
  const { job } = setup(null, 'Word 양식');
  const row = job.opinion.form.areas[0][1][0];
  row[0] = '표 3';
  const published = [];
  const checks = createLocationChecks({
    currentJob: () => job, ask: async input => verdict(input),
    changed: (_, corrected) => published.push(corrected),
  });
  const docs = [
    { number: 1, tag: '자문1-1', text: '제1장 조건\n표 1 측정값\n표 3 실제 값\n결론' },
    { number: 2, tag: '자문1-2', text: '제2장 시험\n그림 1 분석\n표 3 실제 값\n결론' },
  ];
  await checks.start(job, { manual: true, material: { docs } });
  const previous = structuredClone(job.opinion.check.rows);
  assert.equal(previous[0].state, 'error');
  assert.equal(previous[3].state, 'matched');
  docs[1] = { ...docs[1], text: '', unavailable: true };
  await checks.start(job, { manual: true, material: { docs } });
  assert.equal(checks.state(job).status, 'failed');
  assert.equal(row[0], '표 3');
  assert.deepEqual(published, [[], []]);
  assert.deepEqual(job.opinion.check.rows, previous);
});

test('다시 검사하는 도중 후보의 최종 검증에 실패하면 직전의 판정과 위치를 유지한다', async () => {
  let retry = false;
  const { job, checks } = setup(async input => {
    if (!retry) return verdict(input);
    const { phase } = JSON.parse(input.split('\n')[0]);
    if (phase === 'final') throw Error('연결 실패');
    return verdict(input, r => r.n === 2
      ? { ...matched(r), state: 'error', reason: '다른 위치를 확인해야 합니다.', suggestion: '자문1-1 제1장' }
      : matched(r));
  }, 'Word 양식');
  await checks.start(job, { manual: true });
  const previous = structuredClone(job.opinion.check.rows);
  retry = true;
  await checks.start(job, { manual: true });
  assert.equal(checks.state(job).status, 'failed');
  assert.match(checks.state(job).note, /최종 검증에 실패/);
  assert.equal(job.opinion.form.areas[0][1][1][0], '자문1-1 표 1');
  assert.deepEqual(job.opinion.check.rows, previous);
});

test('원문 위치가 모호하면 질문 판정 근거를 함께 보존하고 검증 횟수와 미해결 수를 구별한다', async () => {
  const { job, checks } = setup(async input => verdict(input));
  job.opinion.form.areas[0][1][1][0] = '자문1-1 요약 정보';
  await checks.start(job);
  const result = checks.state(job);
  assert.equal(result.rows[1].state, 'review');
  assert.match(result.rows[1].reason, /시험 근거/);
  assert.equal(result.status, 'complete');
  assert.equal(result.checked, 25);
  assert.ok(result.rows.every(r => r.checked));
  assert.equal(checks.resume([job]), undefined);
});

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

test('본문·부록처럼 문서 번호가 빠진 위치는 질문으로 찾고 독립적인 최종 검증만 반영한다', async () => {
  const requests = [];
  const { job, checks } = setup(async input => {
    const { phase, rows } = JSON.parse(input.split('\n')[0]);
    requests.push({ phase, rows });
    return verdict(input, r => {
      if (phase === 'final') return matched(r);
      if (r.n === 1) return { n: 1, state: 'review', reason: '공통 위치 확인', suggestion: '자문1-1 표 1' };
      if (r.n === 10 && phase === 'repair') return { n: 10, state: 'error', reason: '명확한 그림으로 대체', suggestion: '자문1-2 그림 1' };
      return matched(r);
    });
  });
  const row = job.opinion.form.areas[1][1][4];
  row[0] = '본문·부록';
  const before = structuredClone(job.opinion.form);
  await checks.start(job);
  assert.deepEqual(requests.map(r => r.phase), [undefined, 'repair', 'final']);
  assert.match(requests[1].rows.find(r => r.n === 10).issue, /문서 번호/);
  assert.deepEqual(requests[2].rows, [{ n: 10, location: '자문1-2 그림 1', question: row[1] }]);
  assert.equal(checks.state(job).rows[9].previousLocation, '본문·부록');
  assert.equal(checks.state(job).rows[0].state, 'review', '공통 문항을 한 문서로 축소하지 않는다');
  before.areas[1][1][4][0] = '자문1-2 그림 1';
  assert.deepEqual(job.opinion.form, before);
  assert.equal(checks.resume([job]), undefined);
});

test('최종 검증 실패·원문 변경·카드 전환 때는 올바른 후보가 있어도 기존 문항을 보존한다', async () => {
  for (const scenario of ['offline', 'files', 'reset']) {
    const { job, work, checks } = setup(async input => {
      const { phase } = JSON.parse(input.split('\n')[0]);
      if (phase === 'final') {
        if (scenario === 'offline') throw Error('연결 실패');
        if (scenario === 'files') addFiles(work.consult, 'works', [{ src: '추가.txt' }], job.work.id);
        else checks.reset();
        return verdict(input);
      }
      return verdict(input, r => r.n === 7
        ? { n: 7, state: 'error', reason: '확인 필요', suggestion: '자문1-1 제1장' } : matched(r));
    });
    const before = structuredClone(job.opinion.form);
    await checks.start(job);
    assert.deepEqual(job.opinion.form, before);
    if (scenario === 'offline') assert.match(checks.state(job).note, /최종 검증에 실패/);
    assert.ok(!checks.state(job).busy);
  }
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
  assignBothReports(job);
  await checks.start(job);
  assert.ok(checks.state(structuredClone(job)).rows.every(r => r.state === 'matched'));
  assert.ok(checks.state({ ...job, no: 2 }).rows.every(r => r.state === 'pending'));
  assert.equal(checks.state(job).spread, '');
  job.opinion.form.areas[0][1][1][0] = '자문1-2 그림 1';
  checks.start(job, { edited: 2 });
  assert.match(checks.state(job).spread, /공통 14 · 자문1-1 5 · 자문1-2 6/);
  assert.equal(checks.state(job).rows.filter(r => r.state === 'pending').length, 1);
  assert.equal(checks.suggestion(job, 2, '임의 제안'), false);
  checks.reset();
});
