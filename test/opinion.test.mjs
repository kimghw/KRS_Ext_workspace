import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { addFiles, blankConsult, normalizeConsult, mergeAll, addExpert, toggleExpertWork, setFileWork } from '../src/consult.js';
import { buildZip, readZip } from '../src/zip.js';
import { zipList } from '../src/officetext.js';
import { opinionJobs, prepareOpinion, buildOpinionFiles, opinionPackage, formProblem, exportOpinion, openOpinionAttachment } from '../src/opinion.js';
import { opinionWord } from '../src/opinionword.js';
import { blankOpinion, OPINION_GUIDANCE_LIMIT } from '../src/opiniondraft.js';
import { createConsultBox } from '../gmconsultbox.js';

const base = JSON.parse(await readFile(new URL('../recipes/gongmun/research-form/forms/research_task/purposes/consult/opinion/word.json', import.meta.url), 'utf8'));
const Parser = new JSDOM().window.DOMParser;
const toURL = bytes => 'data:application/zip;base64,' + Buffer.from(bytes).toString('base64');
function upload(entries) {
  const zip = buildZip(entries);
  const model = blankConsult();
  model.edited = true;
  addFiles(model, 'works', zipList(zip).map(f => ({ src: '검토.zip', path: f.name, size: f.size })));
  return { model, sources: [{ name: '검토.zip', consult: 'works', dataUrl: toURL(zip) }] };
}

test('참고 지식·작성 지시는 카드별로 입력하고 다시 열어 지울 수 있다', t => {
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  const card = () => {
    const { model, sources } = upload([{ name: '보고서.txt', data: '제1장 목적' }]);
    return { draft: {}, consult: model, files: sources };
  };
  const first = card(), second = card();
  let work = first;
  const doc = window.document;
  const box = createConsultBox({ doc, current: () => ({ kind: 'consult', work }) });
  const field = () => doc.querySelector('[data-op="guidance"]');
  box.update();
  const text = '판정에 쓰는 기준일을 명시\n\n용어 <A>를 우선 사용';
  const original = field();
  original.value = text;
  original.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(field(), original);
  assert.equal(field().maxLength, OPINION_GUIDANCE_LIMIT);
  assert.match(doc.querySelector('[data-guidance-count]').textContent, /2개/);
  assert.equal(first.consult.opinionGuidance, text);
  assert.equal(first.consult.opinionDirty, undefined);
  assert.doesNotMatch(JSON.stringify(first.draft), /판정에 쓰는/);
  work = second;
  box.update();
  assert.equal(field().value, '');
  work = { ...first, consult: normalizeConsult(JSON.parse(JSON.stringify(first.consult))) };
  box.update();
  assert.equal(field().value, text);
  doc.querySelector('[data-op="clearGuidance"]').click();
  assert.equal(field().value, '');
  assert.equal(work.consult.opinionGuidance, undefined);
  assert.equal(doc.activeElement, field());
});

test('작업 대상 전환 — 원본 전체 이름과 전용 지시가 미작성·생성 중·재작성 시 같은 건을 가리킨다', async t => {
  const a = '선급규정_국제표준 간 규정 공백 분석 및 평가 기준 도출_rev03.txt';
  const b = '규정과_표준의_도메인_분류와_검토_방법_개정본.txt';
  const { model, sources } = upload([{ name: a, data: '제1장 선급 요건' }, { name: b, data: '제1장 분류' }, { name: '별첨.txt', data: '제1장 별첨' }]);
  assert.ok(setFileWork(model, model.files.find(f => f.name === '별첨.txt').key, model.works[1].id));
  model.opinionGuidance = '요약문을 참고할 것';
  const work = { draft: {}, consult: model, files: sources };
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const doc = window.document, calls = [];
  const q = selector => doc.querySelector(selector);
  const op = key => q(`[data-op="${key}"]`);
  const files = () => [...doc.querySelectorAll('.gmo-source button')].map(n => n.textContent);
  const change = (key, value) => {
    const el = op(key);
    el.value = value;
    el.dispatchEvent(new window.Event(key === 'case' ? 'change' : 'input', { bubbles: true }));
  };
  const box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work }),
    askOpinion: async input => {
      calls.push({ files: files(), selected: op('case').value, guidance: JSON.parse(input.split('\n')[0]).guidance });
      return { data: { kind: 'analysis', scope: '제1장', questions: Array.from({ length: 25 }, (_, i) =>
        ({ location: '제1장', question: `${i + 1}번째 기준이 명확한가?` })) } };
    },
    askLocation: async input => ({ data: { checks: JSON.parse(input.split('\n')[0]).rows.map(({ n }) =>
      ({ n, state: 'matched', suggestion: null, reason: '원문에 근거가 있습니다.' })) } }),
  });
  box.update();
  const [one, two] = work.consult.works;
  assert.deepEqual(files(), [a]);
  assert.equal(op('guidance').value, model.opinionGuidance);
  assert.ok(q('.gmo-target').compareDocumentPosition(q('.gmo-notes')) & window.Node.DOCUMENT_POSITION_FOLLOWING);
  change('workGuidance', '공백을 평가하는 기준을 물어볼 것');
  change('case', '1');
  assert.deepEqual(files(), [b, '별첨.txt']);
  assert.match(q('#gmo-sources').textContent, /자문2-1[\s\S]*자문2-2/);
  assert.equal(op('workGuidance').value, '');
  change('workGuidance', '분류 기준을 중점 확인');
  assert.equal(two.opinionGuidance, '분류 기준을 중점 확인');
  work.consult.works.reverse();
  box.update();
  assert.equal(op('case').value, '0');
  assert.deepEqual(files(), [b, '별첨.txt']);
  assert.equal(op('workGuidance').value, two.opinionGuidance);
  work.consult.works.reverse();
  box.update();
  assert.equal(op('case').value, '1');
  op('auto').click();
  await t.waitFor(() => assert.ok(!box.isBusy()), { timeout: 10000 });
  assert.deepEqual(calls.map(c => [c.selected, c.files]), [['0', [a]], ['1', [b, '별첨.txt']]]);
  for (const [i, target, other] of [[0, one, two], [1, two, one]]) {
    assert.ok(calls[i].guidance.includes(model.opinionGuidance));
    assert.ok(calls[i].guidance.includes(target.opinionGuidance));
    assert.ok(!calls[i].guidance.includes(other.opinionGuidance));
  }
  change('case', '0');
  assert.deepEqual(files(), [a]);
  let prompt = '';
  window.confirm = text => { prompt = text; return false; };
  op('redo').click();
  assert.ok(prompt.includes(a) && !prompt.includes(b));
  assert.match(prompt, /카드 공통.*자문1 전용/);
  assert.equal(calls.length, 2);
  op('clearWorkGuidance').click();
  assert.equal(one.opinionGuidance, undefined);
  assert.equal(two.opinionGuidance, '분류 기준을 중점 확인');
  assert.equal(op('guidance').value, '요약문을 참고할 것');
  assert.doesNotMatch(JSON.stringify(work.draft), /분류 기준을 중점 확인|요약문을 참고할 것/);
});

test('유형은 건별로 적용하고 교체 취소·검증 실패 시 원래 의견서와 자동 첨부를 지킨다', async t => {
  const { model, sources } = upload([{ name: '첫째.txt', data: '제1장 배경' }, { name: '둘째.txt', data: '제1장 조사' }]);
  const work = { draft: {}, consult: model, files: sources };
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const doc = window.document, calls = [];
  let offline = true;
  const box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work }),
    askOpinion: async input => {
      calls.push(JSON.parse(input.split('\n')[0]).reportType);
      return { data: { kind: 'other', scope: '제1장', questions: Array.from({ length: 25 }, (_, i) =>
        ({ location: '제1장', question: (i + 1) + '번째 국가별 기준은 명확한가?' })) } };
    },
    askLocation: async input => {
      if (offline) throw Error('검증 중 연결 끊김');
      return { data: { checks: JSON.parse(input.split('\n')[0]).rows.map(({ n }) =>
        ({ n, state: 'matched', suggestion: null, reason: '원문에 관련 근거가 있습니다.' })) } };
    },
  });
  box.update();
  const choose = (index, type) => {
    const select = doc.querySelector('[data-op="reportType"][data-index="' + index + '"]');
    select.value = type;
    select.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  const click = async key => {
    doc.querySelector('[data-op="' + key + '"]').click();
    await t.waitFor(() => assert.ok(!box.isBusy()), { timeout: 10_000 });
  };
  choose(0, 'report');
  choose(1, 'analysis');
  await click('manual');
  const [a, b] = work.consult.works;
  assert.equal(a.opinion.reportType, 'report');
  assert.equal(b.opinion.reportType, 'analysis');
  assert.ok(a.opinion.createdAt > 0 && b.opinion.createdAt > 0);
  assert.equal(doc.querySelectorAll('.gmc-works [data-opinion-time][datetime]').length, 2);
  assert.equal(doc.querySelector('[data-current-type] time').textContent, '방금 생성');
  assert.equal(normalizeConsult(work.consult).works[0].opinion.createdAt, a.opinion.createdAt);
  const first = a.opinion, second = structuredClone(b.opinion), files = structuredClone(work.consult.files);
  choose(0, 'trend');
  window.confirm = () => false;
  await click('redo');
  assert.deepEqual(calls, []);
  assert.equal(a.opinion, first);
  window.confirm = msg => /국제동향/.test(msg);
  await click('redo');
  assert.equal(a.opinion, first);
  assert.deepEqual(work.consult.files, files);
  offline = false;
  await click('redo');
  assert.deepEqual(calls, ['trend', 'trend']);
  assert.equal(a.opinion.reportType, 'trend');
  assert.ok(a.opinion.createdAt > first.createdAt);
  assert.match(doc.querySelector('[data-current-type]').textContent, /국제동향/);
  assert.deepEqual(b.opinion, second);
  assert.equal(a.opinion.form.areas[0][1][0][1], first.form.areas[0][1][0][1]);
  assert.equal(a.opinion.form.areas[0][1][4][1], '5번째 국가별 기준은 명확한가?');
  assert.equal(a.opinion.check.rows.filter(r => r.state === 'matched').length, 25);
  assert.equal(normalizeConsult(work.consult).works[0].opinion.reportType, 'trend');
  assert.equal(work.consult.files.filter(f => f.opinionFor).length, 3);
});

test('패널에서 지침을 새로 만들 때만 규격 번호 질문을 간결하게 바꾸고 위치와 직접 고친 문항은 유지한다', async t => {
  const { model, sources } = upload([{ name: '운영 지침.txt', data: '제1장 운영\n표 1-5 적용 대상\n표 1-9 SP 980 예외 사항' }]);
  const work = { draft: {}, consult: model, files: sources };
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  window.confirm = () => true;
  const doc = window.document, prompts = [], checked = [], guidance = [], verification = [];
  const location = '표 1-5·표 1-9', concise = '지침의 적용 대상과 예외 사항을 명확하게 구분했는가?';
  const specific = 'SP 980의 예외 사항을 구분했는가?';
  const custom = ['야간 운항 의무를 구분했는가?', '차량 점검 기준이 명확한가?', '운항 중 보고 순서가 명확한가?', '승선 점검표의 용어가 일관되는가?'];
  const box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work }),
    askOpinion: async input => {
      prompts.push(JSON.parse(input.split('\n')[0]).criteria[4]);
      guidance.push(JSON.parse(input.split('\n')[0]).guidance);
      const questions = Array.from({ length: 25 }, (_, i) => ({ location: '제1장', question: (i + 1) + '번째 기준이 명확한가?' }));
      questions[4] = { location, question: specific };
      custom.forEach((q, i) => { questions[9 + i * 5].question = q; });
      return { data: { kind: 'guide', scope: '제1장', questions } };
    },
    askLocation: async input => {
      verification.push(input);
      const { rows } = JSON.parse(input.split('\n')[0]);
      checked.push(rows.find(r => r.n === 5)?.question);
      return { data: { checks: rows.map(({ n }) => ({ n, state: 'matched', reason: '원문과 일치합니다.' })) } };
    },
  });
  box.update();
  const op = key => doc.querySelector('[data-op="' + key + '"]');
  assert.match(doc.querySelector('.gmo-guidance summary').textContent, /작성 지침.*공통 20문항.*유형 맞춤 5문항/);
  assert.ok(doc.querySelector('.gmo-guidance').textContent.includes(concise));
  const field = key => doc.querySelector('[data-op-field="' + key + '"][data-num="4"]');
  const settled = () => t.waitFor(() => assert.ok(!box.isBusy() && !op('verify').disabled), { timeout: 10_000 });
  const generate = async action => {
    op(action).click();
    await settled();
    if (action === 'auto') op('edit').click();
    assert.ok(prompts.at(-1).includes('(예시) ' + concise));
    assert.deepEqual([field('location').value, field('question').value], [location, concise]);
    assert.deepEqual(work.consult.works[0].opinion.form.areas.slice(1).map(([, rows]) => rows[4][1]), custom);
  };
  const advise = value => {
    op('guidance').value = value;
    op('guidance').dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  const initial = '검토 기준일은 12월 1일\n야간 운항 의무 중점 검토';
  advise(initial);
  await generate('auto');
  field('question').value = specific;
  field('question').dispatchEvent(new window.Event('input', { bubbles: true }));
  await settled();
  op('verify').click();
  await settled();
  assert.deepEqual([field('location').value, field('question').value], [location, specific]);
  advise('점검 기준일을 별도 확인');
  await generate('redo');
  assert.deepEqual(guidance, [initial, '점검 기준일을 별도 확인']);
  assert.doesNotMatch(verification.join('\n'), /기준일/);
  assert.doesNotMatch(JSON.stringify(work.consult.works[0].opinion.form), /기준일/);
  assert.equal(prompts.length, 2);
  assert.deepEqual(checked, [concise, specific, specific, concise]);
});

test('같은 지침의 후편은 자동 작성과 기본 문항 모두에서 앞편과 다른 공통 기준 4개를 쓴다', async () => {
  const works = ['선적 전 점검과 화재 예방', '화재 탐지와 비상 대응'].map((report, i) => ({ report, id: 'w' + i }));
  const files = [{ tab: 'works', name: '후편.txt', work: 'w1', key: 'k', src: '후편.txt' }];
  const sources = [{ name: '후편.txt', consult: 'works', dataUrl: 'data:text/plain;base64,' + Buffer.from('제5장 화재 탐지 및 감시').toString('base64') }];
  const [a, b] = opinionJobs({ works, files });
  const first = await prepareOpinion(a, [], { mode: 'manual', reportType: 'guide' });
  const second = await prepareOpinion(b, [], { mode: 'manual' });
  const rows = opinion => opinion.form.areas.flatMap(([, group]) => group.map(r => r[1]));
  const ref = rows(second);
  assert.equal(second.reportType, 'guide');
  assert.deepEqual(rows(first).flatMap((q, i) => i % 5 !== 4 && q !== ref[i] ? [i + 1] : []), [3, 6, 17, 19]);
  let prompt;
  const generated = await prepareOpinion(b, sources, { ask: async text => {
    prompt = JSON.parse(text.split('\n')[0]);
    return { data: { scope: '제5~6장', kind: 'guide', questions: ref.map((_, i) => ({ location: '제5장', question: i + '번 기준인가?' })) } };
  } });
  assert.equal(generated.origin, '본문 검토');
  assert.equal(prompt.criteria[2], ref[2]);
  assert.match(prompt.criteria[24], /부록의 분석 결과/);
  assert.deepEqual(rows(generated), ref);
  const other = await prepareOpinion(b, [], { mode: 'manual', reportType: 'report' });
  assert.equal(other.reportType, 'report');
  assert.notEqual(rows(other)[2], ref[2]);
});

test('기존 배포 ZIP은 본문만 자문 건으로 분류하고, 같은 번호와 제목의 Word에서 답변 없이 문항만 가져온다', async () => {
  const form = blankOpinion({ report: 'IMO 정보문서' });
  form.areas[0][1][0] = ['요약문\n본문 3항', '표와 본문이 일치하는가?'];
  form.scope = '표지와 본문';
  const bytes = new Uint8Array(await (await opinionWord(base, form, 3, { name: '이전작성자', notes: ['기존답변'], scores: [4] })).arrayBuffer());
  const { model, sources } = upload([
    { name: '[자문3] 본문 - IMO 정보문서.docx', data: '본문' },
    { name: '[자문3] 자문의견서 - 다른 문서.docx', data: '다른 문서' },
    { name: '[자문3] 자문의견서 - IMO 정보문서.docx', data: bytes },
    { name: '[통합본] 자문의견서 4건.html', data: '통합본' },
    { name: '자문의견서_작성지침_및_요청경위.docx', data: '지침' },
  ]);
  assert.equal(model.works.length, 1);
  const job = opinionJobs(model)[0];
  const got = await prepareOpinion(job, sources, { Parser, ask: () => assert.fail('원문을 보내지 않는다') });
  assert.equal(got.origin, 'Word 양식');
  assert.ok(got.importedAt > 0 && !got.createdAt);
  assert.deepEqual(got.form, form);
  assert.doesNotMatch(JSON.stringify(got), /기존답변|이전작성자/);
  job.work.opinion = got;
  job.work.fee = 200000;
  const saved = normalizeConsult(JSON.parse(JSON.stringify(model)));
  assert.deepEqual(opinionJobs(saved)[0].opinion, got);
  saved.works[0].topic = '검토 범위 변경';
  assert.equal(opinionJobs(saved)[0].opinion, null);
});

test('한 자문의 본문을 나눠 둔 건(본문 · 본문2 — 2026-12-15 "[자문] 본문2 이런식으로")은 첫 본문의 짝 양식을 그대로 쓰고, 다른 자문을 병합한 건은 쓰지 않는다', async () => {
  const form = blankOpinion({ report: '시험 보고서' });
  form.areas[1][1][2] = ['3장', '시험 조건을 밝혔는가?'];
  const bytes = new Uint8Array(await (await opinionWord(base, form, 4)).arrayBuffer());
  const { model, sources } = upload([
    { name: '[자문3] 본문 - 운영 지침.pdf', data: 'c' },
    { name: '[자문4] 본문 - 시험 보고서.pdf', data: 'd' },
    { name: '[자문4] 본문2 - 부록.pdf', data: 'e' },
    { name: '[자문4] 자문의견서 - 시험 보고서.docx', data: bytes },
  ]);
  assert.equal(model.works.length, 3);
  assert.ok(setFileWork(model, model.files.find(f => f.path === '[자문4] 본문2 - 부록.pdf').key, model.works[1].id));
  const job = opinionJobs(model)[1];
  assert.deepEqual([job.files.length, job.merged, job.word?.name, job.number], [2, undefined, '[자문4] 자문의견서 - 시험 보고서.docx', 4]);
  const got = await prepareOpinion(job, sources, { Parser, ask: () => assert.fail('양식이 있으면 본문을 읽지 않는다') });
  assert.equal(got.origin, 'Word 양식');
  assert.equal(got.form.areas[1][1][2][1], '시험 조건을 밝혔는가?');
  // 다른 자문(자문3)의 본문을 더하면 여느 병합 — 양식 하나를 전체에 쓰지 않는다
  assert.ok(setFileWork(model, model.files.find(f => f.path === '[자문3] 본문 - 운영 지침.pdf').key, model.works[1].id));
  const merged = opinionJobs(model)[0];
  assert.deepEqual([merged.files.length, merged.word, merged.merged.length], [3, undefined, 3]);
});

test('통합 HTML의 문항 JSON만 읽고 실행 코드와 부가 정보는 버린다', async () => {
  const form = blankOpinion({ report: '운영 지침' });
  const { model, sources } = upload([
    { name: '[자문1] 본문 - 운영 지침.pdf', data: 'pdf' },
    { name: '[통합본] 자문의견서 1건.html', data: '<script>throw 1</script><script id="opinionForms">' +
      JSON.stringify([{ ...form, name: '개인정보' }]) + '</script>' },
  ]);
  const got = await prepareOpinion(opinionJobs(model)[0], sources);
  assert.deepEqual(got.form, form);
  assert.equal(got.origin, '통합 양식');
  assert.ok(got.importedAt > 0 && !got.createdAt);
  got.form.areas[2][1][3][1] = '서술형으로 끝났다.';
  assert.match(formProblem(got.form), /14번/);
});

test('메일의 통합 HTML은 검증된 문항만 새 탭으로 넘기고, 잘못된 첨부는 열지 않는다', async t => {
  const previous = globalThis.chrome;
  t.after(() => { if (previous) globalThis.chrome = previous; else delete globalThis.chrome; });
  const saved = {}, urls = [];
  globalThis.chrome = {
    runtime: { getURL: path => 'chrome-extension://test/' + path },
    storage: { session: { set: async obj => Object.assign(saved, obj), remove: async key => delete saved[key] } },
    tabs: { create: async ({ url }) => urls.push(url) },
  };
  const file = text => ({ name: '의견서.html', dataUrl: 'data:text/html;base64,' + Buffer.from(text).toString('base64') });
  const forms = ['문서1', '문서2'].map(report => blankOpinion({ report }));
  const input = structuredClone(forms);
  input[0].areas[2][1][3].push('이전답변');
  input[1].signature = '서명';
  const json = JSON.stringify(input);
  for (const html of ['<script>throw 1</script><script id="opinionForms">' + json + '</script>', 'const forms=' + json + ';']) {
    await openOpinionAttachment(file(html));
    assert.match(urls.at(-1), /^chrome-extension:\/\/test\/opinion\.html#opinion-[a-f0-9-]{36}$/);
    assert.deepEqual(saved[urls.at(-1).split('#')[1]], forms);
  }
  input[1].areas[0][1][0][1] = '잘못된 질문';
  for (const html of ['<html>일반 웹페이지</html>', 'const forms=[];', 'const forms=' + JSON.stringify(input) + ';']) {
    await assert.rejects(openOpinionAttachment(file(html)), /통합 HTML/);
  }
  assert.equal(urls.length, 2);
  globalThis.chrome.tabs.create = async () => { throw new Error('탭 오류'); };
  await assert.rejects(openOpinionAttachment(file('const forms=' + json + ';')), /탭 오류/);
  assert.deepEqual(Object.keys(saved), urls.map(url => url.split('#')[1]));
});

test('자문위원 수와 무관하게 병합한 건마다 DOCX 한 부, 전체 HTML 한 부, 선택한 본문만 ZIP으로 묶는다', async () => {
  const { model, sources } = upload([
    { name: '폴더/가.pdf', data: 'A' }, { name: '폴더/나.pdf', data: 'B' }, { name: '이력서.docx', data: '누락해야 할 자료' },
  ]);
  mergeAll(model);
  const jobs = opinionJobs(model);
  for (const name of ['가', '나']) toggleExpertWork(model, addExpert(model, { name }).id, jobs[0].work.id);
  const forms = jobs.map(({ work }) => blankOpinion(work));
  const word = (form, n) => opinionWord(base, form, n);
  for (const bodies of [false, true]) {
    const blob = await opinionPackage(jobs, sources, { forms, word, bodies, html: '<html lang="ko">' });
    const files = readZip(new Uint8Array(await blob.arrayBuffer()));
    assert.deepEqual(files.map(e => e.name), [
      // 문서가 여럿이면 "[자문1-1] 본문 - …" · "[자문1-2] 본문 - …"(2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2 … 파일도이렇게 저장하고")
      ...(bodies ? ['[자문1-1] 본문 - 가.pdf', '[자문1-2] 본문 - 나.pdf'] : []),
      '[자문1] 자문의견서 - 가 외 1건.docx', '자문의견서 및 비용지급서류 작성.html',
    ]);
    if (bodies) assert.equal(new TextDecoder().decode(files[1].data), 'B');
  }
  await assert.rejects(exportOpinion({ jobs, format: 'html' }), /자문1/);
});

test('첨부용 DOCX와 통합 HTML은 같은 문항으로 만들고, 새 이름으로 저장한 HTML도 다시 읽는다', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const forms = ['운영 지침', '시험 결과'].map(report => blankOpinion({ report }));
  const jobs = forms.map(form => ({ opinion: { form } }));
  const question = '시행 시점을 명시했는가?';
  forms[0].areas[0][1][0][1] = question;
  const building = buildOpinionFiles(jobs);
  forms[0].areas[0][1][0][1] = '다음 편집 내용인가?';
  const { words, html } = await building;
  assert.deepEqual(words.map(f => f.name), ['[자문1] 자문의견서 - 운영 지침.docx', '[자문2] 자문의견서 - 시험 결과.docx']);
  assert.equal(html.name, '자문의견서 및 비용지급서류 작성.html');
  for (const f of [...words, html]) assert.ok(f.data instanceof Uint8Array && f.data.length);
  const bodies = forms.map((form, i) => ({ name: '[자문' + (i + 1) + '] 본문 - ' + form.title + '.pdf', data: '본문' }));
  for (const attachments of [words, [html]]) {
    const { model, sources } = upload([...bodies, ...attachments]);
    assert.equal(model.works.length, 2);
    const [first, second] = await Promise.all(opinionJobs(model).map(job => prepareOpinion(job, sources, { Parser })));
    assert.equal(first.origin, attachments === words ? 'Word 양식' : '통합 양식');
    assert.equal(first.form.areas[0][1][0][1], question);
    assert.deepEqual(second.form, forms[1]);
  }
  const saved = await exportOpinion({ format: 'html', jobs, download: (blob, name) => ({ blob, name }) });
  assert.equal(saved.name, html.name);
  assert.match(await saved.blob.text(), /다음 편집 내용인가/);
  forms[1].areas[4][1][4][1] = '';
  await assert.rejects(buildOpinionFiles(jobs), /자문2.*25번/);
});

test('건 줄의 `이 건 의견서 만들기` 는 그 건에 든 파일만 읽어 그 건의 문항만 만든다', async t => {
  const { model, sources } = upload([
    { name: '보고서.txt', data: '첫 본문' }, { name: '가이드라인.txt', data: '둘째 본문' }, { name: '부록.txt', data: '셋째 본문' },
  ]);
  // 셋째 파일을 둘째 건에 더한다 — 건 하나에 파일 둘.
  assert.ok(setFileWork(model, model.files.find(f => f.path === '부록.txt').key, model.works[1].id));
  assert.equal(model.works.length, 2);
  const work = { draft: {}, consult: model, files: sources };
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  const doc = window.document;
  const $ = s => doc.querySelector(s);
  const asked = [];
  let reply = () => ({ data: {
    kind: 'report', scope: '본문 전체',
    questions: Array.from({ length: 25 }, (_, i) => ({ location: (i + 1) + '항', question: (i + 1) + '번째 결과가 표와 맞는가?' })),
  } });
  const box = createConsultBox({ doc, current: () => ({ kind: 'consult', work }), askOpinion: async input => { asked.push(input); return reply(); } });
  box.update();
  const status = () => $('.gmo-box [role="status"]').textContent;
  const press = async i => {
    $(`.gmc-works [data-work="${work.consult.works[i].id}"] [data-act="opinion"]`).click();
    await t.waitFor(() => assert.ok($('.gmo-box:not([disabled])') && !/만들고 있습니다/.test(status())));
  };

  await press(1);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /둘째 본문/);
  assert.match(asked[0], /셋째 본문/);
  assert.doesNotMatch(asked[0], /첫 본문/);
  assert.equal(work.consult.works[1].opinion?.origin, '본문 검토', status());
  assert.equal(work.consult.works[0].opinion, undefined);
  assert.match(status(), /\[자문2\] 문항을 만들었습니다\. 남은 1건/);
  assert.equal($('[data-op="case"]').value, '1');
  assert.match($('[data-op="auto"]').textContent, /남은 1건 만들기/);

  // 읽지 못하면 기본 문항으로 덮지 않고 그 건을 비워 둔다.
  reply = () => ({ fails: ['연결 실패'] });
  await press(0);
  assert.equal(work.consult.works[0].opinion, undefined);
  assert.match(status(), /문항을 만들지 않았습니다.*연결 실패/);

  // 이미 만든 건은 묻고, 거절하면 Claude 를 부르지 않는다.
  const before = work.consult.works[1].opinion;
  window.confirm = () => false;
  $(`.gmc-works [data-work="${work.consult.works[1].id}"] [data-act="opinion"]`).click();
  assert.equal(asked.length, 2);
  assert.equal(work.consult.works[1].opinion, before);
  window.confirm = () => true;
  await press(1);
  assert.equal(asked.length, 3);
  assert.match(status(), /기존 문항을 유지/);
  assert.equal(work.consult.works[1].opinion, before);
});

test('문항을 만드는 동안 칸 머리 아래 띠가 단계와 흐른 시간을 보이고 그 건의 줄에 표시가 난다', async t => {
  const { model, sources } = upload([
    { name: '보고서.txt', data: '첫 본문' }, { name: '가이드라인.txt', data: '둘째 본문' }, { name: '부록.txt', data: '셋째 본문' },
  ]);
  assert.ok(setFileWork(model, model.files.find(f => f.path === '부록.txt').key, model.works[1].id));
  const work = { draft: {}, consult: model, files: sources };
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  const doc = window.document;
  const $ = s => doc.querySelector(s);
  let answer;
  const asked = new Promise(ok => { answer = ok; });
  let release;
  const told = [];   // 만들기 시작했다는 알림 — 그때 벌써 메일을 막는 까닭이 있어야 메일 탭이 바로 잠긴다
  const box = createConsultBox({ doc, current: () => ({ kind: 'consult', work }), started: () => told.push(box.attachmentIssue()), askOpinion: () => {
    answer();
    return new Promise(ok => { release = ok; });
  } });
  box.update();
  const id = work.consult.works[1].id;
  const row = () => $(`.gmc-works li[data-work="${id}"]`);
  assert.equal($('.gmo-progress'), null);
  row().querySelector('[data-act="opinion"]').click();
  assert.deepEqual(told, ['자문의견서 문항을 준비하고 있습니다.']);
  await asked;
  await t.waitFor(() => assert.match($('.gmo-progress .gmo-step').textContent, /^\[자문2\] Claude가 파일 2개를 읽고 문항을 만들고 있습니다$/));
  assert.match($('.gmo-progress [data-op-elapsed]').textContent, /^\d+초$/);
  assert.ok(row().classList.contains('gmo-working'));
  assert.equal(row().getAttribute('aria-busy'), 'true');
  assert.ok(!$(`.gmc-works li[data-work="${work.consult.works[0].id}"]`).classList.contains('gmo-working'));
  // 띠는 맨 아래 상태 줄을 차지하지 않는다 — 첨부 갱신 알림이 그 줄에 따로 뜬다.
  assert.equal($('.gmo-box [role="status"]').textContent, '');

  release({ data: {
    kind: 'report', scope: '본문 전체',
    questions: Array.from({ length: 25 }, (_, i) => ({ location: (i + 1) + '항', question: (i + 1) + '번째 결과가 표와 맞는가?' })),
  } });
  await t.waitFor(() => assert.ok($('.gmo-box:not([disabled])')));
  assert.equal($('.gmo-progress'), null);
  assert.ok(!row().classList.contains('gmo-working'));
  assert.equal(row().getAttribute('aria-busy'), null);
  assert.match($('.gmo-box [role="status"]').textContent, /^\[자문2\] 문항을 만들었습니다(\(\d+초\))?\. 남은 1건/);
});

test('패널의 기본 문항 편집과 선택 건 저장, 다른 건 재생성, 입력 검증', async t => {
  const { model, sources } = upload([{ name: '보고서.txt', data: '첫 본문' }, { name: '가이드라인.txt', data: '둘째 본문' }]);
  const work = { draft: {}, consult: model, files: sources };
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  const doc = window.document;
  const $ = s => doc.querySelector(s);
  const op = key => $('[data-op="' + key + '"]');
  const touch = (node, value, event = 'input') => { node.value = value; node.dispatchEvent(new window.Event(event, { bubbles: true })); };
  const downloads = [];
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const box = createConsultBox({ doc, current: () => ({ kind: 'consult', work }), openBlob: (blob, name) => downloads.push([blob.size, name]) });
  box.update();
  const click = async key => {
    op(key).click();
    await t.waitFor(() => assert.ok($('.gmo-box:not([disabled])')));
  };
  await click('manual');
  const question = $('[data-op-field="question"]');
  touch(question, '질문');
  assert.equal($('[data-op-field="question"]'), question);
  await click('word');
  assert.equal(downloads.length, 0);
  assert.match($('.gmo-box [role="status"]').textContent, /물음표/);
  touch($('[data-op-field="question"]'), '검토 범위는 명확한가?');
  window.confirm = () => true;
  await click('redo');
  assert.match($('.gmo-box [role="status"]').textContent, /기존 문항을 유지/);
  assert.equal($('[data-op-field="question"]').value, '검토 범위는 명확한가?');
  touch(op('case'), '1', 'change');
  await click('word');
  assert.equal(downloads.length, 1, $('.gmo-box [role="status"]').textContent);
  assert.match(downloads[0][1], /^\[자문2\] 자문의견서 - 가이드라인\.docx$/);
  touch($('.gmc-works [data-f="topic"]'), '변경된 요청');
  assert.equal(op('html'), null);
  await click('manual');
  assert.equal(work.consult.works[0].opinion.form.scope, '변경된 요청');
  assert.equal(work.consult.works[1].opinion.form.title, '가이드라인');
  assert.deepEqual(work.draft.cases, []);
});
