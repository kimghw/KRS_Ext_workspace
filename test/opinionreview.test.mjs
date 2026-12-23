// 자문의견서 문항 검토 탭(src/opinionreview.js)과 패널(gmopinionbox.js)의 포트 — 2026-12-15 "이건 왼쪽 탭에서 수정검토할 수 있게 해줘,"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { addFiles, blankConsult, setFileWork } from '../src/consult.js';
import { buildOpinionFiles, formProblem, opinionJobs, prepareOpinion } from '../src/opinion.js';
import { buildZip } from '../src/zip.js';
import { zipList } from '../src/officetext.js';
import { createConsultBox } from '../gmconsultbox.js';
import { mountReview, fieldProblem, QUESTION_DRAG_TYPE } from '../src/opinionreview.js';
import { COMMON_ITEMS, REPORT_TYPES } from '../src/opinioncriteria.js';
import { structure } from '../src/input.js';

const toURL = bytes => 'data:application/zip;base64,' + Buffer.from(bytes).toString('base64');
// 편집 대기 시간 외에 실제 문서 압축과 한글 글꼴을 포함한 HTML 조립까지 기다린다.
const waitForFiles = (t, check) => t.waitFor(check, { timeout: 10_000 });
function upload(entries) {
  const zip = buildZip(entries);
  const model = blankConsult();
  model.edited = true;
  addFiles(model, 'works', zipList(zip).map(f => ({ src: '검토.zip', path: f.name, size: f.size })));
  return { model, sources: [{ name: '검토.zip', consult: 'works', dataUrl: toURL(zip) }] };
}

/** chrome.runtime.connect 꼴의 포트 한 쌍 — 보낸 것은 JSON 으로 복사해 다음 틱에 건넨다. */
function portPair(name, sender) {
  const end = () => {
    const e = {
      name, sender, open: true, msgs: new Set(), discs: new Set(),
      onMessage: { addListener: f => e.msgs.add(f) }, onDisconnect: { addListener: f => e.discs.add(f) },
      postMessage(m) {
        if (!e.open) throw new Error('포트가 닫혔습니다');
        const copy = JSON.parse(JSON.stringify(m));
        queueMicrotask(() => { if (e.other.open) for (const f of e.other.msgs) f(copy); });
      },
      disconnect() {
        if (!e.open) return;
        e.open = e.other.open = false;
        queueMicrotask(() => { for (const f of e.other.discs) f(e.other); });
      },
    };
    return e;
  };
  const a = end(), b = end();
  a.other = b;
  b.other = a;
  return [a, b];
}

function fakeChrome() {
  const connects = [], created = [], opened = [];
  globalThis.chrome = {
    runtime: { onConnect: { addListener: f => connects.push(f) }, getURL: p => 'chrome-extension://ext/' + p },
    tabs: {
      create: async o => { created.push(o); return { id: 40 + created.length, ...o }; },
      query: async () => [{ index: 3, windowId: 9 }],
      get: async id => ({ id, windowId: 9, url: created[id - 41]?.url }),
      update: async (id, o) => { opened.push([id, o]); return { id }; },
    },
    windows: { update: async () => ({}) },
  };
  /** 탭 쪽에서 부르는 connect — 패널의 onConnect 들에 다른 끝을 준다. */
  const connect = name => () => {
    const [page, panel] = portPair(name, { tab: { id: 41 } });
    for (const f of connects) f(panel);
    return page;
  };
  return { created, opened, connect };
}

test('문서가 둘 이상인 건의 문서 단추는 "자문4-1" · "자문4-2" — 검토 위치의 이름표와 같다(2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2")', async () => {
  const page = new JSDOM('<div id="app"></div>').window;
  const listeners = new Set();
  const sent = [];
  const port = { onMessage: { addListener: (f) => listeners.add(f) }, onDisconnect: { addListener() {} }, postMessage: (m) => sent.push(m) };
  mountReview({ doc: page.document, connect: () => port, confirm: () => true });
  const { blankOpinion } = await import('../src/opiniondraft.js');
  const files = [{ key: 'f1', name: '[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf' }, { key: 'f2', name: '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf' }];
  for (const f of listeners) f({ op: 'state', card: '전기차 화재', editable: true, works: [{ id: 'w4', no: 4, report: '[자문4] 본문 - 2차 폭발', form: blankOpinion({ report: '2차 폭발' }), files, warning: '', origin: '' }] });
  const tags = [...page.document.querySelectorAll('.rv-src b')].map((b) => b.textContent);
  assert.deepEqual(tags, ['자문4-1', '자문4-2']);
  const pageMix = () => page.document.querySelector('[data-case-mix]').textContent;
  assert.equal(pageMix(), '공통 15 · 맞춤 10');
  assert.deepEqual([...page.document.querySelectorAll('[data-kind="맞춤"] span')].slice(0, 2).map(el => el.textContent), tags);
  const location = page.document.querySelector('[data-f=location]');
  location.value = '자문4-2 보고서 전체';
  location.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.equal(pageMix(), '공통 14 · 맞춤 11');
  assert.equal(page.document.querySelector('.rv-criterion').dataset.kind, '맞춤');
  page.document.querySelectorAll('.rv-src')[1].click();
  assert.deepEqual(sent.at(-1), { op: 'open', id: 'w4', key: 'f2' });
});

test('검토 중인 건명과 원본 파일 전체 이름을 표시하고 새 기준 확인창에 이 건에 적용할 지시만 표시한다', async t => {
  const { blankOpinion } = await import('../src/opiniondraft.js');
  const page = new JSDOM('<div id="app"></div>').window;
  t.after(() => page.close());
  const q = s => page.document.querySelector(s);
  const [port, panel] = portPair('review');
  const prompts = [];
  mountReview({ doc: page.document, connect: () => port, confirm: text => { prompts.push(text); return false; } });
  const first = '안전성_시험_'.repeat(20) + 'A&B.pdf';
  const works = [
    { id: 'w1', no: 1, report: '설계 기준', form: blankOpinion({ report: '의견서' }), files: [{ key: 'f1', name: '설계.txt' }] },
    { id: 'w2', no: 2, report: '[자문7] 본문 - 시험 계획', form: blankOpinion({ report: '의견서' }), hasGuidance: true,
      files: [{ key: 'f2', name: first }, { key: 'f3', name: '부록.pdf' }] },
  ];
  const push = (hasGuidance, focusId) => panel.postMessage({ op: 'state', card: '화재 안전 자문', editable: true, hasGuidance, works, focusId });
  const prompt = () => { q('[data-act="redo"]').click(); return prompts.at(-1); };
  await push(true, 'w2');
  assert.equal(q('[data-current-case]').textContent, '[자문2] 시험 계획');
  assert.match(page.document.title, /^\[자문2\] 시험 계획/);
  assert.deepEqual([...page.document.querySelectorAll('.rv-src span')].map(el => el.textContent), [first, '부록.pdf']);
  assert.match(q('[data-current-guidance]').textContent, /카드 공통.*자문2 전용/);
  const both = prompt();
  assert.match(both, /\[자문2\] 시험 계획/);
  assert.match(both, /카드 공통.*자문2 전용/);
  assert.ok(both.includes('자문2-1 ' + first));
  assert.ok(both.includes('자문2-2 부록.pdf'));
  assert.doesNotMatch(both, /설계|자문7/);
  q('[data-case="w1"]').click();
  assert.equal(q('[data-current-case]').textContent, '[자문1] 설계 기준');
  const common = prompt();
  assert.match(common, /카드 공통/);
  assert.match(common, /설계\.txt/);
  assert.doesNotMatch(common, /전용|부록|시험 계획/);
  q('[data-case="w2"]').click();
  const field = q('[data-f="question"]');
  await push(false);
  assert.equal(q('[data-f="question"]'), field);
  assert.doesNotMatch(q('[data-current-guidance]').textContent, /카드 공통/);
  const specific = prompt();
  assert.match(specific, /자문2 전용/);
  assert.doesNotMatch(specific, /카드 공통/);
  works[1].files = [];
  await push(true);
  assert.equal(q('.rv-files').textContent, '원본 파일 없음');
  assert.equal(q('[data-current-guidance]').textContent, '');
  assert.doesNotMatch(prompt(), /카드 공통|전용/);
});

test('기존 양식도 문항 배치 기준으로 분류하고, 유형별 기준명은 새 기준을 적용한 뒤에 표시한다', async () => {
  const { blankOpinion } = await import('../src/opiniondraft.js');
  const page = new JSDOM('<div id="app"></div>').window;
  const q = s => page.document.querySelector(s);
  const all = s => [...page.document.querySelectorAll(s)];
  const [port, panel] = portPair('review');
  const sent = [], prompts = [];
  let allow = false;
  panel.onMessage.addListener(m => sent.push(m));
  mountReview({ doc: page.document, connect: () => port, confirm: text => { prompts.push(text); return allow; } });
  const item = { id: 'w3', no: 3, files: [{ key: 'f1', name: '자료.txt' }], form: blankOpinion({ report: '시험' }), reportType: '' };
  const push = () => panel.postMessage({ op: 'state', card: '시험', editable: true, works: [item] });
  const choose = type => {
    const select = q('[data-report-type]');
    select.value = type;
    for (const event of ['input', 'change']) select.dispatchEvent(new page.Event(event, { bubbles: true }));
  };
  const redo = () => q('[data-act="redo"]').click();
  await push();
  assert.equal(q('.rv-criteria strong').textContent, '기존 양식 · 공통 20 · 맞춤 5 · 문항 배치 기준');
  assert.equal(q('[data-case-mix]').textContent, '공통 20 · 맞춤 5');
  assert.equal(q('[data-report-type]').value, 'auto');
  assert.deepEqual(all('[data-report-type] option').map(o => o.textContent), Object.values(REPORT_TYPES));
  choose('analysis');
  await redo();
  assert.match(prompts[0], /자문3.*분석보고서.*공통 20문항.*맞춤 5문항/);
  assert.match(prompts[0], /파일 1개/);
  assert.match(prompts[0], /직접 수정/);
  assert.deepEqual(sent, [{ op: 'hello' }]);
  allow = true;
  await redo();
  assert.deepEqual(sent.at(-1), { op: 'redo', id: 'w3', reportType: 'analysis' });
  await push();
  assert.equal(q('[data-report-type]').value, 'analysis');
  assert.equal(all('.rv-criterion').length, 25);
  assert.equal(all('[data-kind="공통"]').length, 20);
  assert.equal(all('[data-kind="맞춤"]').length, 5);
  assert.equal(q('.rv-criterion span').textContent, item.form.areas[0][0]);
  item.reportType = 'analysis';
  await push();
  choose('guide');
  assert.match(q('.rv-criteria strong').textContent, /분석보고서/);
  assert.deepEqual(all('[data-kind="공통"] span').map(el => el.textContent), COMMON_ITEMS);
  const custom = all('[data-kind="맞춤"]');
  assert.deepEqual(custom.map(el => +el.closest('tr').querySelector('.rv-no').textContent), [5, 10, 15, 20, 25]);
  assert.ok(custom.every(el => el.querySelector('span').textContent === '분석보고서'));

  item.files = [];
  await push();
  assert.equal(q('[data-report-type]').value, 'analysis');
  choose('guide');
  allow = false;
  await redo();
  assert.match(prompts.at(-1), /본문 없이 기본 문항/);
  assert.equal(sent.length, 2);
  allow = true;
  await redo();
  assert.deepEqual(sent.at(-1), { op: 'redo', id: 'w3', reportType: 'guide' });
});

test('번호만 끌어 문항을 복사하거나 단추로 저장한다. 저장 응답은 입력 칸을 다시 그리지 않는다', async t => {
  const { blankOpinion } = await import('../src/opiniondraft.js');
  const token = crypto.randomUUID();
  const page = new JSDOM('<div id="app"></div>', { url: 'chrome-extension://ext/opinionreview.html#' + token }).window;
  t.after(() => page.close());
  const doc = page.document;
  const [port, panel] = portPair('review');
  const sent = [];
  panel.onMessage.addListener(m => sent.push(m));
  mountReview({ doc, connect: () => port });
  const item = { id: 'w3', no: 3, files: [], form: blankOpinion({ report: '시험' }), reportType: 'guide' };
  await panel.postMessage({ op: 'state', card: '시험', editable: true, works: [item] });

  const buttons = [...doc.querySelectorAll('button[data-act="saveQuestion"][draggable="true"]')];
  assert.deepEqual(buttons.map(b => +b.dataset.n), Array.from({ length: 25 }, (_, i) => i + 1));
  const button = buttons[14];
  assert.equal(button.getAttribute('aria-label'), '15번 문항 저장');
  const hint = doc.getElementById(button.getAttribute('aria-describedby')).textContent;
  assert.match(hint, /저장 문항.*끌.*누르면/);
  assert.doesNotMatch(hint, /사이드 패널/);
  const row = button.closest('tr');
  const field = row.querySelector('[data-f="question"]');
  const drag = target => {
    const payload = {};
    const transfer = { setData(key, data) { payload[key] = data; } };
    const event = new page.Event('dragstart', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: transfer });
    target.dispatchEvent(event);
    return { payload, canceled: event.defaultPrevented, effect: transfer.effectAllowed };
  };
  assert.deepEqual(drag(field), { payload: {}, canceled: false, effect: undefined }, '문장 선택·끌기는 그대로 둔다');
  const { payload, canceled, effect } = drag(button);
  assert.equal(canceled, false);
  assert.equal(effect, 'copy');
  assert.deepEqual(Object.keys(payload), ['application/x-krs-opinion-question']);
  const source = JSON.parse(payload[QUESTION_DRAG_TYPE]);
  assert.ok(source.token);
  assert.notEqual(source.token, token, '카드 연결 토큰을 드래그에 싣지 않는다');
  assert.deepEqual(source, { token: source.token, id: 'w3', n: 15 });
  button.dispatchEvent(new page.Event('dragend', { bubbles: true }));
  const next = JSON.parse(drag(button).payload[QUESTION_DRAG_TYPE]);
  assert.notEqual(next.token, source.token, '같은 문항도 매번 다른 식별자로 옮긴다');
  button.dispatchEvent(new page.Event('dragend', { bubbles: true }));
  await button.click();
  assert.deepEqual(sent, [{ op: 'hello' }, { op: 'saveQuestion', id: 'w3', n: 15 }]);

  field.focus();
  field.value = '새로 입력 중인 문항인가?';
  field.setSelectionRange(2, 5);
  const reply = { op: 'savedQuestion', id: 'w3', n: 15, ok: true, message: '문항을 저장했습니다.' };
  await panel.postMessage(reply);
  const result = row.querySelector('[data-save-result="15"]');
  assert.equal(result.getAttribute('aria-live'), 'polite');
  assert.equal(result.textContent, '15번 · 문항을 저장했습니다.');
  assert.equal(row.dataset.saved, 'yes');
  assert.equal(doc.activeElement, field);
  assert.equal(field.value, '새로 입력 중인 문항인가?');
  assert.deepEqual([field.selectionStart, field.selectionEnd], [2, 5]);
  await panel.postMessage({ ...reply, id: 'w4', ok: false });
  assert.equal(row.dataset.saved, 'yes', '다른 자문 건의 응답은 무시한다');
  await panel.postMessage({ ...reply, ok: false, message: '저장 실패 <b>오류</b>' });
  assert.equal(row.dataset.saved, 'no');
  assert.equal(result.textContent, '15번 · 저장 실패 <b>오류</b>');
  assert.equal(result.querySelector('b'), null);
  field.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.equal(result.textContent, '');
  await panel.disconnect();
  assert.ok(button.matches(':disabled'));
  assert.equal(drag(button).canceled, true);
});

test('칸마다 빈 칸·물음표를 본다', () => {
  assert.equal(fieldProblem('question', '맞는가?'), '');
  assert.match(fieldProblem('question', '맞는가'), /물음표/);
  assert.match(fieldProblem('location', ' '), /비어/);
  assert.equal(fieldProblem('imo', false), '');
});

test('검토 에이전트는 지시를 반영해 만든 문항을 인용하고 저장 해제와 별개로 해당 건의 자료에만 답한다', async t => {
  const fake = fakeChrome();
  let store = {};
  chrome.storage = { local: {
    get: async () => structuredClone(store),
    set: async values => { store = structuredClone(values); },
  } };
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const page = new JSDOM('<div id="app"></div>').window;
  t.after(() => { delete globalThis.chrome; panel.close(); page.close(); });
  const { model, sources } = upload([{ name: '보고서.txt', data: '제1장\n도입 배경은 현장 자료 부족이다.' },
    { name: '별건.txt', data: '다른 건의 본문' }]);
  const work = { draft: {}, consult: model, files: sources };
  const $ = selector => panel.document.querySelector(selector);
  const q = selector => page.document.querySelector(selector);
  const calls = [], prompts = [];
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', work }),
    askOpinion: async input => {
      prompts.push(JSON.parse(input.split('\n')[0]));
      const questions = Array.from({ length: 25 }, (_, i) => ({ location: '제1장', question: (i + 1) + '번째 기준을 충족했는가?' }));
      return { data: { kind: 'analysis', scope: '제1장', questions } };
    },
    askAnswer: (input, files) => new Promise(resolve => {
      calls.push({ input, files, request: JSON.parse(input.split('\n')[0]), resolve });
    }),
  });
  box.update();
  const notes = $('[data-op="guidance"]');
  notes.value = '작성 지시 하나\n작성 지시 둘';
  notes.dispatchEvent(new panel.Event('input', { bubbles: true }));
  $('[data-act="opinion"]').click();
  await t.waitFor(() => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  assert.equal(prompts[0].guidance, notes.value);
  const before = structuredClone(work.consult.works[0].opinion.form);
  $('[data-op="review"]').click();
  await t.waitFor(() => assert.equal(fake.created.length, 1));
  const { port } = mountReview({ doc: page.document, connect: fake.connect('opinion-review:' + fake.created[0].url.split('#')[1]) });
  await t.waitFor(() => assert.ok(q('.rv-question')));
  const agent = key => q(`[data-agent="${key}"]`);
  const field = q('[data-f="question"]'), save = q('.rv-save');
  const ask = () => agent('send').click();
  field.focus();
  field.click();
  assert.equal(page.document.activeElement, field);
  assert.equal(agent('quote').textContent, field.value);
  assert.match(agent('meta').textContent, /1번.*추진 배경.*제1장/);
  save.click();
  await t.waitFor(() => assert.equal(save.getAttribute('aria-pressed'), 'true'));
  save.click();
  await t.waitFor(() => assert.deepEqual(store.gongmunOpinionLibrary, []));
  assert.equal(save.getAttribute('aria-pressed'), 'false');
  assert.equal(calls.length, 0);
  ask();
  ask();
  await t.waitFor(() => assert.equal(calls.length, 1));
  const first = calls[0];
  assert.match(first.input, /현장 자료 부족/);
  assert.doesNotMatch(first.input, /다른 건의 본문|작성 지시 하나/);
  assert.deepEqual(first.files, []);
  assert.equal(first.request.question, field.value);
  assert.equal(first.request.message, '');
  q('[data-quote="2"] .rv-criterion').click();
  assert.equal(page.document.activeElement, agent('input'));
  const answer = '제1장에 <b>도입 배경</b>이 명시되어 있습니다.';
  first.resolve(structure('consultAnswer', { answer }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(agent('log').textContent, '');
  q('[data-f="location"]').click();
  assert.equal(agent('log').textContent, answer);
  assert.equal(agent('log').querySelector('b'), null);
  const input = agent('input');
  input.value = '근거를 한 줄로 정리해 줘';
  input.dispatchEvent(new page.Event('input', { bubbles: true }));
  const enter = opts => input.dispatchEvent(new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...opts }));
  assert.ok(enter({ isComposing: true }));
  assert.ok(enter({ shiftKey: true }));
  assert.equal(enter({}), false);
  await t.waitFor(() => assert.equal(calls.length, 2));
  assert.equal(calls[1].request.message, input.value);
  assert.deepEqual(calls[1].request.history, [{ message: '', answer }]);
  calls[1].resolve({ fails: ['실패'] });
  await t.waitFor(() => assert.match(agent('status').textContent, /다시 시도/));
  assert.equal(input.value, '근거를 한 줄로 정리해 줘');
  assert.deepEqual(work.consult.works[0].opinion.form, before);
  ask();
  await t.waitFor(() => assert.equal(calls.length, 3));
  field.value = '수정된 질문인가?';
  field.dispatchEvent(new page.Event('input', { bubbles: true }));
  calls[2].resolve({ data: { answer: '수정 전 답변' } });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(agent('quote').textContent, field.value);
  assert.equal(agent('log').textContent, '');
  agent('clear').click();
  assert.ok(q('.rv-quote').hidden);
  assert.ok(agent('send').disabled);
  await port.other.disconnect();
  assert.ok(input.disabled);
});

test('개인 동기화로 작업 객체가 바뀌면 같은 카드의 검토 탭을 갱신하고 이전 문항의 요청은 무시한다', async t => {
  const fake = fakeChrome();
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const page = new JSDOM('<div id="app"></div>').window;
  t.after(() => { delete globalThis.chrome; panel.close(); page.close(); });
  const { model, sources } = upload([{ name: '기준.txt', data: '제1장 시험 기준' }]);
  const [job] = opinionJobs(model);
  job.work.opinion = await prepareOpinion(job, sources, { mode: 'manual' });
  // 이미 배포용 파일이 있는 카드다. 동기화만으로 첨부를 다시 만들지 않는다.
  model.files.push({ key: 'word', tab: 'works', src: '양식.docx', opinionFor: job.work.id },
    { key: 'html', tab: 'works', src: '통합.html', opinionFor: 'all' });
  let shown = { card: { id: 'consult:a', name: '기준 검토' }, draft: {}, consult: model, files: sources };
  let finish;
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', cardId: shown.card.id, work: shown }),
    askAnswer: () => new Promise(resolve => { finish = resolve; }) });
  box.update();
  const open = () => panel.document.querySelector('[data-op="review"]').click();
  open();
  await t.waitFor(() => assert.equal(fake.created.length, 1));
  const q = selector => page.document.querySelector(selector);
  const { port, state } = mountReview({ doc: page.document, connect: fake.connect('opinion-review:' + fake.created[0].url.split('#')[1]) });
  await t.waitFor(() => assert.ok(q('[data-f="question"]')));
  const { id, version } = state().works[0];
  q('.rv-criterion').click();
  q('[data-agent="send"]').click();
  await t.waitFor(() => assert.ok(finish));

  shown = structuredClone(shown);
  const form = shown.consult.works[0].opinion.form;
  form.areas[0][1][0][1] = '다른 PC의 검토 내용이 보이는가?';
  box.update();
  await t.waitFor(() => assert.equal(q('[data-f="question"]').value, form.areas[0][1][0][1]));
  assert.equal(q('[data-body]').disabled, false);
  assert.notEqual(state().works[0].version, version);
  finish({ data: { answer: '이전 자료에 대한 답변' } });
  port.postMessage({ op: 'set', id, version, field: 'question', area: 0, num: 0, value: '이전 탭의 수정인가?' });
  await t.waitFor(() => assert.match(q('[data-status]').textContent, /변경/));
  assert.equal(form.areas[0][1][0][1], '다른 PC의 검토 내용이 보이는가?');
  assert.equal(q('[data-agent="log"]').textContent, '');
  open();
  await t.waitFor(() => assert.equal(fake.opened.length, 1));
  assert.equal(fake.created.length, 1);

  // 제목과 자문 건 번호가 같아도 다른 카드에는 연결하지 않는다.
  shown = structuredClone(shown);
  shown.card.id = 'consult:b';
  box.update();
  await t.waitFor(() => assert.ok(q('[data-body]').disabled));
});

test('두 문서의 검토 위치를 탭과 패널에서 편집하고 DOCX 메모 및 통합 HTML에 보존한다', async t => {
  const fake = fakeChrome();
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const files = [{ name: '[자문1] 본문 - 시험 보고서.txt', data: '첫 본문' }, { name: '[자문1] 본문2 - 부록.txt', data: '둘째 본문' }];
  const { model, sources } = upload(files);
  assert.ok(setFileWork(model, model.files[1].key, model.works[0].id));
  const work = { draft: {}, consult: model, files: sources };
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const page = new JSDOM('<div id="app"></div>').window;
  t.after(() => { panel.close(); page.close(); });
  const $ = s => panel.document.querySelector(s);
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', work }) });
  box.update();
  $('[data-op="manual"]').click();
  await waitForFiles(t, () => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  assert.equal($('[data-op-field="location"]').maxLength, 36);
  $('[data-op="review"]').click();
  await t.waitFor(() => assert.equal(fake.created.length, 1));
  mountReview({ doc: page.document, connect: fake.connect('opinion-review:' + fake.created[0].url.split('#')[1]) });
  const field = () => page.document.querySelector('[data-f="location"]');
  await t.waitFor(() => assert.equal(field()?.maxLength, 36));
  const location = '자문1-1 6쪽·자문1-2 2·41쪽';
  field().value = location;
  field().dispatchEvent(new page.Event('input', { bubbles: true }));
  await t.waitFor(() => assert.equal($('[data-op-field="location"]').value, location));
  const jobs = opinionJobs(work.consult);
  assert.equal(formProblem(jobs[0].opinion.form, 2), '');
  assert.match(formProblem(jobs[0].opinion.form, 1), /검토 위치/);
  const { words, html } = await buildOpinionFiles(jobs);
  for (const attachment of [words[0], html]) {
    const next = upload([...files, attachment]);
    assert.ok(setFileWork(next.model, next.model.files[1].key, next.model.works[0].id));
    const got = await prepareOpinion(opinionJobs(next.model)[0], next.sources, { Parser: panel.DOMParser });
    assert.equal(got.form.areas[0][1][0][0], location, attachment.name);
  }
});

test('`탭에서 검토` 는 카드에 묶인 탭을 열고, 탭에서 고친 칸이 패널의 문항과 첨부로 들어간다', async t => {
  const fake = fakeChrome();
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { model, sources } = upload([{ name: '보고서.txt', data: '첫 본문' }, { name: '가이드라인.txt', data: '둘째 본문' }]);
  const work = { draft: { subject: '화재 안전 자문' }, consult: model, files: sources, card: { no: 1, name: '' } };
  const other = { draft: {}, consult: upload([{ name: '다른.txt', data: '다른 본문' }]).model, files: [] };
  let shown = work;
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const $ = s => panel.document.querySelector(s);
  const saved = [];
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', work: shown }), openBlob: (blob, name) => { saved.push(name); } });
  box.update();
  $('[data-op="manual"]').click();
  await waitForFiles(t, () => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  await waitForFiles(t, () => assert.ok(work.consult.files.some(f => f.opinionFor === 'all')));

  // 패널의 단추 — 지금 탭 바로 옆에 #토큰 으로 연다. 다시 누르면 그 탭으로 간다.
  $('[data-op="review"]').click();
  await t.waitFor(() => assert.equal(fake.created.length, 1));
  const { url, index, windowId } = fake.created[0];
  assert.match(url, /^chrome-extension:\/\/ext\/opinionreview\.html#[0-9a-f-]{36}$/);
  assert.deepEqual([index, windowId], [4, 9]);
  $('[data-op="review"]').click();
  await t.waitFor(() => assert.equal(fake.opened.length, 1));
  assert.equal(fake.created.length, 1);

  // 탭 — 건 두 개, 25문항을 한 화면에.
  const page = new JSDOM('<div id="app"></div>').window;
  const q = s => page.document.querySelector(s);
  const token = url.split('#')[1];
  mountReview({ doc: page.document, connect: fake.connect('opinion-review:' + token), confirm: () => true });
  await t.waitFor(() => assert.ok(q('.rv-head')));
  assert.equal(q('h1').textContent, '화재 안전 자문');
  assert.equal(page.document.querySelectorAll('[data-case]').length, 2);
  assert.equal(page.document.querySelectorAll('textarea[data-f="question"]').length, 25);
  assert.equal(q('[data-live]').textContent, '패널과 연결됨');
  assert.equal(q('[data-body]').disabled, false);
  assert.equal($('[data-op-library], .gmo-library, [data-lib]'), null);
  assert.ok(q('[data-op-library] > details.gmo-library'));
  assert.equal(q('.rv-src').textContent, '보고서.txt', '문서가 하나면 이름표를 붙이지 않는다');
  assert.equal(q('[data-f="location"]').maxLength, 16);
  assert.equal($('[data-op-field="location"]').maxLength, 16);

  const local = $('[data-op="workGuidance"]');
  local.value = '첫 번째 건에만 적용할 지시';
  local.dispatchEvent(new panel.Event('input', { bubbles: true }));
  await t.waitFor(() => assert.match(q('[data-current-guidance]').textContent, /자문1 전용/));
  assert.doesNotMatch(q('[data-current-guidance]').textContent, /카드 공통|첫 번째 건에만/);

  // 7번(나 영역 둘째) 문항을 고친다 → 패널의 문항이 바뀌고 첨부를 다시 만든다.
  const seven = page.document.querySelectorAll('textarea[data-f="question"]')[6];
  seven.value = '용어를 바꿔 썼는가';
  seven.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.ok(seven.classList.contains('bad'));
  await t.waitFor(() => assert.equal(work.consult.works[0].opinion.form.areas[1][1][1][1], '용어를 바꿔 썼는가'));
  seven.value = '용어를 바꿔 썼는가?';
  seven.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.ok(!seven.classList.contains('bad'));
  await t.waitFor(() => assert.equal(work.consult.works[0].opinion.form.areas[1][1][1][1], '용어를 바꿔 썼는가?'));
  await waitForFiles(t, () => assert.match($('.gmo-box [role="status"]').textContent, /반영했습니다/));

  // 제목도 — 건 단추의 이름이 따라간다.
  const title = q('[data-f="title"]');
  title.value = '보고서 검토';
  title.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.match(page.document.querySelectorAll('[data-case]')[0].textContent, /\[자문1\] 보고서 검토/);
  assert.equal(q('[data-current-case]').textContent, '[자문1] 보고서');
  await t.waitFor(() => assert.equal(work.consult.works[0].opinion.form.title, '보고서 검토'));

  // 패널에서 고치면 탭에 온다(적고 있는 칸이 아니면).
  // (기본 문항으로 시작하면 패널 편집기가 펼쳐져 있다)
  const scope = $('[data-op-field="scope"]');
  scope.value = '본문 전체';
  scope.dispatchEvent(new panel.Event('input', { bubbles: true }));
  await t.waitFor(() => assert.equal(q('[data-f="scope"]').value, '본문 전체'));

  // 둘째 건으로 — 그 건의 문항.
  page.document.querySelectorAll('[data-case]')[1].click();
  assert.equal(q('[data-case][aria-pressed="true"] [data-case-title]').textContent, '[자문2] 가이드라인');
  assert.equal(q('[data-current-case]').textContent, '[자문2] 가이드라인');
  assert.equal(q('[data-current-guidance]').textContent, '');
  assert.match(q('.rv-src').textContent, /가이드라인\.txt/);
  assert.equal(q('[data-opinion-time]').textContent, '방금 생성');
  assert.equal(Date.parse(q('[data-opinion-time]').dateTime), work.consult.works[1].opinion.createdAt);
  // 탭의 DOCX 저장은 탭에서 고른 건 — 패널에서 고른 건이 아니다.
  q('[data-act="word"]').click();
  await waitForFiles(t, () => assert.deepEqual(saved, ['[자문2] 자문의견서 - 가이드라인.docx']));

  // 패널이 다른 카드를 보이면 탭은 고치지 못한다고 보인다.
  shown = other;
  box.update();
  await t.waitFor(() => assert.equal(q('[data-body]').disabled, true));
  assert.equal(q('[data-live]').textContent, '고칠 수 없음');
  assert.match(q('[data-status]').textContent, /이 자문 카드를 열어/);
  shown = work;
  box.update();
  await t.waitFor(() => assert.equal(q('[data-body]').disabled, false));

  // 모르는 토큰(패널을 다시 연 뒤의 탭)은 끊긴다.
  const stale = new JSDOM('<div id="app"></div>').window;
  mountReview({ doc: stale.document, connect: fake.connect('opinion-review:00000000-0000-0000-0000-000000000000') });
  await t.waitFor(() => assert.equal(stale.document.querySelector('[role="status"]').textContent.includes('연결이 끊겼습니다'), true));
});
