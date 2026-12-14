import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { addFiles, blankConsult, normalizeConsult, mergeAll, addExpert, toggleExpertWork } from '../src/consult.js';
import { buildZip, readZip } from '../src/zip.js';
import { zipList } from '../src/officetext.js';
import { opinionJobs, prepareOpinion, buildOpinionFiles, opinionPackage, formProblem, exportOpinion, openOpinionAttachment } from '../src/opinion.js';
import { opinionWord } from '../src/opinionword.js';
import { blankOpinion } from '../src/opiniondraft.js';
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
  assert.deepEqual(got.form, form);
  assert.doesNotMatch(JSON.stringify(got), /기존답변|이전작성자/);
  job.work.opinion = got;
  job.work.fee = 200000;
  const saved = normalizeConsult(JSON.parse(JSON.stringify(model)));
  assert.deepEqual(opinionJobs(saved)[0].opinion, got);
  saved.works[0].topic = '검토 범위 변경';
  assert.equal(opinionJobs(saved)[0].opinion, null);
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
      ...(bodies ? ['[자문1] 본문 1 - 가.pdf', '[자문1] 본문 2 - 나.pdf'] : []),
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
