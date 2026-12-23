import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createOpinionBox } from '../gmopinionbox.js';
import { addWork, blankConsult } from '../src/consult.js';
import { mountReview, QUESTION_DRAG_TYPE } from '../src/opinionreview.js';
import { fromDataUrl } from '../doctext/core.js';

const key = 'gongmunOpinionLibrary';
const question = '상태 불명 차량에 대한 적합·부적합 판정 기준을 제시하였는가?';
const wait = (t, fn) => t.waitFor(fn, { timeout: 10_000 });

// 실제 탭과 패널을 독립된 문서로 두고 포트와 저장소 경계에서만 복사한다.
async function fixture(t) {
  let connect, tab;
  const changes = [], data = {};
  const local = {
    async get() { return structuredClone(data); },
    async set(values) {
      const oldValue = data[key];
      Object.assign(data, structuredClone(values));
      for (const fn of changes) fn({ [key]: { oldValue, newValue: structuredClone(data[key]) } }, 'local');
    },
  };
  globalThis.chrome = {
    runtime: { onConnect: { addListener: fn => { connect = fn; } }, getURL: path => 'chrome-extension://ext/' + path },
    tabs: { query: async () => [], create: async ({ url }) => (tab = { id: 1, url }) },
    storage: { local, onChanged: { addListener: fn => changes.push(fn) } },
  };
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const consult = blankConsult();
  addWork(consult, { report: '첫째 보고서' });
  addWork(consult, { report: '둘째 지침' });
  const work = { draft: {}, consult, files: [] };
  const win = new JSDOM('<div data-opinions></div>').window;
  const panel = win.document.body;
  const box = createOpinionBox({ panel, current: () => work, save() {} });
  box.paint();
  t.after(() => { box.reset(); win.close(); });
  const $ = selector => panel.querySelector(selector);
  $('[data-op="manual"]').click();
  await wait(t, () => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  await box.openReview();
  // 같은 카드의 검토 탭을 복제해도 드래그는 시작한 탭에서만 유효하다.
  async function review() {
    const page = new JSDOM('<div id="app"></div>', { url: tab.url }).window;
    t.after(() => page.close());
    const listeners = [], ends = [], sent = [];
    const port = i => ({
      name: 'opinion-review:' + page.location.hash.slice(1), sender: { tab },
      onMessage: { addListener: fn => { listeners[i] = fn; } },
      onDisconnect: { addListener: fn => { ends[i] = fn; } },
      postMessage(msg) {
        const copy = structuredClone(msg);
        if (i) sent.push(copy);
        queueMicrotask(() => listeners[1 - i](copy));
      },
    });
    connect(port(0));
    mountReview({ doc: page.document, connect: () => port(1) });
    const q = selector => page.document.querySelector(selector);
    await wait(t, () => assert.ok(q('[data-act="saveQuestion"]')));
    const lib = name => q(`[data-lib="${name}"]`);
    return { q, page, lib, sent, disconnect: () => ends.forEach(end => end()) };
  }
  return { panel, box, $, review, work, data, local, ...await review() };
}

function change(el, value, type = 'input') {
  el.value = value;
  el.dispatchEvent(new el.ownerDocument.defaultView.Event(type, { bubbles: true }));
}

function showLibrary(q) {
  const slot = q('[data-op-library] > details.gmo-library');
  if (!slot.open) slot.querySelector('summary').click();
  assert.ok(slot.open);
}

test('검토 탭의 그룹·문항 변경은 선택한 건의 번호, 저장 문항, 패널과 첨부에 함께 반영한다', async t => {
  const { q, $, page, work, box, data, lib, review } = await fixture(t);
  const [first, second] = work.consult.works;
  const original = structuredClone(second.opinion.form);
  const other = await review();
  const count = () => page.document.querySelectorAll('[data-f="question"]').length;
  const at = (action, a, i) => q(`[data-structure="${action}"][data-a="${a}"]` + (i == null ? '' : `[data-i="${i}"]`));
  const group = a => q(`[data-f="area"][data-a="${a}"]`);
  const field = (a, i) => q(`[data-f="question"][data-a="${a}"][data-n="${i}"]`);
  q('[data-structure="addArea"]').click();
  await wait(t, () => assert.equal(count(), 26));
  assert.equal(page.document.activeElement, group(5));
  assert.equal(at('removeQuestion', 5, 0).disabled, true);
  assert.match(q('.rv-structure').textContent, /6개 그룹 · 26문항 · 104점 만점 → 100점 환산/);
  assert.match(q('[data-summary]').textContent, /26문항/);
  change(group(5), '현장 적용성');
  change(field(5, 0), question);
  assert.match(at('moveQuestion', 0, 0).textContent, /바. 현장 적용성/);
  await wait(t, () => assert.equal(other.q('[data-f="area"][data-a="5"]')?.value, '현장 적용성'));
  q('[data-act="saveQuestion"][data-n="26"]').click();
  await wait(t, () => assert.equal(data[key]?.[0]?.n, 26));
  assert.equal(data[key][0].area, '현장 적용성');
  showLibrary(q);
  lib('apply').click();
  assert.equal(lib('number').options.length, 26);
  assert.equal(lib('number').value, '26');
  change(lib('case'), second.id, 'change');
  assert.equal(lib('number').options.length, 25);
  lib('cancel').click();
  at('addQuestion', 0).click();
  await wait(t, () => assert.equal(count(), 27));
  assert.equal(page.document.activeElement, field(0, 5));
  change(field(0, 5), '지침이 명확한가?');
  change(q('[data-f="location"][data-a="0"][data-n="5"]'), '4쪽');
  q('[data-act="manage"]').click();
  change(at('moveQuestion', 0, 5), '5', 'change');
  await wait(t, () => assert.equal(field(5, 1)?.value, '지침이 명확한가?'));
  at('questionUp', 5, 1).click();
  await wait(t, () => assert.equal(field(5, 0).value, '지침이 명확한가?'));
  at('areaUp', 5).click();
  await wait(t, () => assert.equal(group(4).value, '현장 적용성'));
  assert.equal(q('[data-f="location"][data-a="4"][data-n="0"]').value, '4쪽');
  assert.match(field(4, 0).getAttribute('aria-label'), /^21번/);
  page.confirm = () => false;
  at('removeArea', 4).click();
  at('removeQuestion', 4, 0).click();
  assert.equal(count(), 27);
  page.confirm = () => true;
  at('removeQuestion', 4, 0).click();
  await wait(t, () => assert.equal(count(), 26));
  at('removeArea', 0).click();
  await wait(t, () => assert.equal(count(), 21));
  assert.equal(field(3, 0).value, question);
  assert.equal($('[data-op="area"]').options[3].textContent, '라. 현장 적용성');
  assert.deepEqual(second.opinion.form, original);
  await wait(t, () => assert.equal(box.attachmentIssue(), ''));
  const file = work.consult.files.find(f => f.opinionFor === 'all');
  const html = new TextDecoder().decode(fromDataUrl(work.files.find(f => f.name === file.src).dataUrl));
  const forms = JSON.parse(/id="opinionForms">([^<]+)/.exec(html)[1]);
  assert.deepEqual(forms[0].areas, first.opinion.form.areas);
  assert.equal(forms[0].customized, true);
  assert.deepEqual(forms[1].areas, original.areas);
});

function drag(el, type, data) {
  const e = new el.ownerDocument.defaultView.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'dataTransfer', { value: {
    types: [...data.keys()], getData: k => data.get(k) || '', setData: (k, v) => data.set(k, v),
  } });
  el.dispatchEvent(e);
  return e.defaultPrevented;
}

test('같은 검토 탭의 저장 문항에만 번호를 놓아 최신 질문을 저장한다', async t => {
  const { panel, q, work, data, disconnect, review, sent } = await fixture(t);
  const second = work.consult.works[1];
  q(`[data-case="${second.id}"]`).click();
  const slot = q('[data-op-library] > details.gmo-library');
  const summary = slot.querySelector('summary');
  const otherTab = await review();
  assert.equal(panel.querySelector('.gmo-library, [data-lib]'), null);
  change(q('[data-f="location"][data-a="2"][data-n="4"]'), '표 4-1');
  change(q('[data-f="question"][data-a="2"][data-n="4"]'), question);
  await wait(t, () => assert.equal(second.opinion.form.areas[2][1][4][1], question));
  const save = q('[data-act="saveQuestion"][data-n="15"]');
  const transfer = new Map();
  drag(save, 'dragstart', transfer);
  for (const outside of [panel, q('[data-body]'), otherTab.q('[data-op-library] summary')]) {
    drag(outside, 'dragover', transfer);
    drag(outside, 'drop', transfer);
  }
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.some(m => m.op === 'saveQuestion'), false);
  assert.equal(otherTab.sent.some(m => m.op === 'saveQuestion'), false);
  assert.equal(data[key], undefined);
  drag(save, 'dragend', transfer);
  const localDrag = new Map();
  drag(save, 'dragstart', localDrag);
  assert.ok(drag(summary, 'dragover', localDrag));
  assert.ok(slot.classList.contains('dragging'));
  drag(summary, 'dragleave', localDrag);
  assert.ok(!slot.classList.contains('dragging'));
  assert.ok(drag(summary, 'dragover', localDrag));
  assert.ok(drag(summary, 'drop', localDrag));
  assert.ok(!slot.classList.contains('dragging'));
  await wait(t, () => assert.equal(data[key]?.length, 1));
  const [saved] = data[key];
  assert.equal(saved.question, question);
  assert.equal(saved.n, 15);
  assert.equal(saved.area, second.opinion.form.areas[2][0]);
  assert.equal(saved.kind, '맞춤');
  assert.doesNotMatch(JSON.stringify(saved), /표 4-1|둘째 지침/);
  drag(summary, 'drop', localDrag);
  assert.equal(sent.filter(m => m.op === 'saveQuestion').length, 1, '한 번 놓은 번호를 다시 쓰지 않는다');
  const repeat = new Map();
  drag(save, 'dragstart', repeat);
  assert.ok(drag(summary, 'drop', repeat));
  await wait(t, () => assert.match(q('[data-save-result="15"]').textContent, /이미/));
  assert.equal(save.getAttribute('aria-pressed'), 'true', '이미 저장한 문항도 끌어 놓기로 해제하지 않는다');
  assert.deepEqual(data[key], [saved]);
  assert.equal(drag(summary, 'drop', new Map([['text/plain', question]])), false);
  const other = new Map();
  drag(q('[data-act="saveQuestion"][data-n="13"]'), 'dragstart', other);
  const payload = JSON.parse(other.get(QUESTION_DRAG_TYPE));
  drag(summary, 'drop', new Map([[QUESTION_DRAG_TYPE, JSON.stringify({ ...payload, token: 'invalid' })]]));
  drag(q('[data-act="saveQuestion"][data-n="13"]'), 'dragstart', other);
  disconnect();
  drag(summary, 'drop', other);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(sent.filter(m => m.op === 'saveQuestion').length, 2);
  assert.deepEqual(data[key], [saved]);
});

test('번호로 저장하고 다시 눌러 해제한다. 문항을 고치거나 자문 건과 탭을 바꿔도 같은 질문의 표시가 함께 바뀐다', async t => {
  const { q, work, data, review, lib } = await fixture(t);
  const [first, second] = work.consult.works;
  const save = '[data-act="saveQuestion"][data-n="13"]';
  const another = '[data-act="saveQuestion"][data-n="15"]';
  const pressed = (query, selector) => query(selector).getAttribute('aria-pressed');
  const field = q(save).closest('tr').querySelector('[data-f="question"]');
  change(field, question);
  assert.equal(pressed(q, save), 'false');
  q(save).click();
  await wait(t, () => assert.equal(pressed(q, save), 'true'));
  assert.equal(q(save).getAttribute('aria-label'), '13번 문항 저장 해제');
  assert.match(q(save).title, /해제/);
  assert.equal(data[key][0].question, question);
  const other = await review();
  await wait(t, () => assert.equal(pressed(other.q, save), 'true'));
  q(`[data-case="${second.id}"]`).click();
  assert.equal(pressed(q, save), 'false');
  const duplicate = q(another).closest('tr').querySelector('[data-f="question"]');
  const variant = question.replace(' ', '  ').replace('?', ' ？');
  change(duplicate, variant);
  assert.equal(pressed(q, another), 'true');
  change(duplicate, '다른 질문인가?');
  assert.equal(pressed(q, another), 'false');
  change(duplicate, variant);
  await wait(t, () => assert.equal(second.opinion.form.areas[2][1][4][1], variant));
  const before = structuredClone([first.opinion.form, second.opinion.form]);
  q(another).click();
  await wait(t, () => assert.match(q('[data-save-result="15"]').textContent, /해제/));
  assert.deepEqual(data[key], []);
  assert.equal(lib('count').textContent, '0');
  assert.equal(pressed(q, another), 'false');
  assert.equal(q(another).getAttribute('aria-label'), '15번 문항 저장');
  assert.equal(pressed(other.q, save), 'false');
  assert.deepEqual([first.opinion.form, second.opinion.form], before);
});

test('검토 탭을 다시 열어 저장 문항을 검색·수정하고 적용하면 선택한 건의 질문만 바뀌며 삭제 후에도 적용 내역이 남는다', async t => {
  const { q, work, data, review, page, box, lib } = await fixture(t);
  const [first, second] = work.consult.works;
  const original = structuredClone(first.opinion.form);
  const expected = structuredClone(second.opinion.form);
  q('[data-act="saveQuestion"][data-n="13"]').click();
  await wait(t, () => assert.equal(data[key]?.length, 1));
  const otherTab = await review();
  const other = otherTab.lib;
  await wait(t, () => assert.ok(other('edit')));
  showLibrary(otherTab.q);
  change(other('search'), '검색되지 않는 문자열');
  assert.equal(other('edit'), null);
  change(other('search'), '');
  other('edit').click();
  change(other('question'), question);
  other('save').click();
  await wait(t, () => assert.equal(data[key][0].question, question));
  await wait(t, () => assert.ok(lib('list').textContent.includes(question), '다른 창의 편집을 반영한다'));
  assert.equal(q('[data-act="saveQuestion"][data-n="13"]').getAttribute('aria-pressed'), 'false');
  assert.deepEqual(first.opinion.form, original);
  assert.deepEqual(second.opinion.form, expected);
  q(`[data-case="${second.id}"]`).click();
  showLibrary(q);
  lib('apply').click();
  assert.equal(lib('case').value, second.id, '검토 탭에서 보고 있는 건을 우선한다');
  assert.equal(lib('number').value, '13');
  change(lib('case'), second.id, 'change');
  change(lib('number'), '15', 'change');
  lib('replace').click();
  expected.areas[2][1][4][1] = question;
  await wait(t, () => assert.equal(q('[data-f="question"][data-a="2"][data-n="4"]').value, question));
  assert.equal(q('[data-act="saveQuestion"][data-n="15"]').getAttribute('aria-pressed'), 'true');
  await wait(t, () => assert.deepEqual(second.opinion.form, expected));
  assert.deepEqual(first.opinion.form, original);
  await wait(t, () => assert.equal(box.attachmentIssue(), ''));
  const file = work.consult.files.find(f => f.opinionFor === 'all');
  const html = new TextDecoder().decode(fromDataUrl(work.files.find(f => f.name === file.src).dataUrl));
  const forms = JSON.parse(/id="opinionForms">([^<]+)/.exec(html)[1]);
  assert.deepEqual(forms[1].areas, expected.areas);
  page.confirm = () => false;
  lib('delete').click();
  assert.equal(data[key].length, 1);
  page.confirm = () => true;
  lib('delete').click();
  await wait(t, () => assert.deepEqual(data[key], []));
  assert.equal(q('[data-act="saveQuestion"][data-n="15"]').getAttribute('aria-pressed'), 'false');
  assert.equal(other('edit'), null);
  assert.deepEqual(second.opinion.form, expected);
});

test('저장한 문항을 검토 탭의 다른 행에 놓으면 미리 보고 교체하며 검토 위치는 보존한다', async t => {
  const { q, lib, work, panel, review } = await fixture(t);
  const [first, second] = work.consult.works;
  const original = structuredClone(first.opinion.form);
  const expected = structuredClone(second.opinion.form);
  q('[data-act="saveQuestion"][data-n="13"]').click();
  await wait(t, () => assert.ok(q('[data-entry][draggable="true"]')));
  q(`[data-case="${second.id}"]`).click();
  showLibrary(q);
  const otherTab = await review();
  const destination = '[data-f="question"][data-a="2"][data-n="4"]';
  const field = q(destination);
  const originalQuestion = field.value;
  const saved = original.areas[2][1][2][1];
  assert.notEqual(originalQuestion, saved);
  const transfer = new Map();
  const entry = q('[data-entry]');
  drag(entry, 'dragstart', transfer);
  drag(panel, 'drop', transfer);
  drag(otherTab.q(destination), 'drop', transfer);
  assert.equal(otherTab.lib('replace'), null);
  assert.equal(lib('replace'), null);
  assert.ok(drag(field, 'dragover', transfer));
  assert.ok(drag(field, 'drop', transfer));
  assert.equal(lib('case').value, second.id);
  assert.equal(lib('number').value, '15');
  assert.ok(lib('before').textContent.includes(originalQuestion));
  assert.equal(lib('after').textContent, saved);
  assert.deepEqual(second.opinion.form, expected);
  lib('cancel').click();
  assert.equal(field.value, originalQuestion);
  drag(entry, 'dragstart', transfer);
  drag(field, 'dragover', transfer);
  drag(field, 'drop', transfer);
  lib('replace').click();
  expected.areas[2][1][4][1] = saved;
  await wait(t, () => assert.deepEqual(second.opinion.form, expected));
  await wait(t, () => assert.equal(q(destination).value, saved));
  assert.deepEqual(first.opinion.form, original);
});

test('질문 교체 미리보기 후 같은 문구로 새 양식을 만든 경우에도 이전 요청으로 바꾸지 않는다', async t => {
  const { q, lib, work } = await fixture(t);
  q('[data-act="saveQuestion"][data-n="13"]').click();
  await wait(t, () => assert.ok(lib('apply')));
  showLibrary(q);
  lib('apply').click();
  change(lib('number'), '15', 'change');
  const { opinion } = work.consult.works[0];
  const original = opinion.form;
  opinion.form = structuredClone(original);
  lib('replace').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(opinion.form, original);
  assert.equal(lib('editor').hidden, false, '대상을 다시 고를 수 있다');
});

test('직접 추가한 문항을 수정·적용하는 동안 탭이나 다른 창에서 바꾼 질문을 덮어쓰지 않는다', async t => {
  const { q, lib, work, data, local } = await fixture(t);
  showLibrary(q);
  lib('add').click();
  change(lib('area'), '판정 기준');
  change(lib('question'), question);
  lib('save').click();
  await wait(t, () => assert.equal(data[key]?.[0].area, '판정 기준'));
  lib('apply').click();
  change(lib('number'), '15', 'change');
  const revised = '판정 기준을 현장에 적용할 수 있는가?';
  const row = work.consult.works[0].opinion.form.areas[2][1][4];
  change(q('[data-f="question"][data-a="2"][data-n="4"]'), revised);
  await wait(t, () => assert.equal(row[1], revised));
  lib('replace').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(row[1], revised);
  assert.equal(data[key][0].question, question);
  lib('cancel').click();
  assert.ok(lib('editor').hidden);
  lib('apply').click();
  change(lib('number'), '15', 'change');
  await local.set({ [key]: [{ ...data[key][0], question: '판정 근거가 명확한가?' }] });
  lib('replace').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(row[1], revised);
  lib('cancel').click();
  lib('edit').click();
  change(lib('question'), question);
  await local.set({ [key]: [] });
  lib('save').click();
  await wait(t, () => assert.equal(lib('save').disabled, false));
  assert.deepEqual(data[key], [], '다른 창에서 지운 문항을 되살리지 않는다');
  assert.equal(lib('question').value, question, '미저장 편집은 남긴다');
});

test('저장소 읽기에 실패하면 검토 탭에 실패를 알리고 다른 문항을 덮어쓰지 않는다', async t => {
  const { q, data, local } = await fixture(t);
  const saved = q('[data-act="saveQuestion"][data-n="22"]');
  saved.click();
  await wait(t, () => assert.equal(data[key]?.length, 1));
  const before = structuredClone(data);
  local.get = async () => { throw new Error('읽기 실패'); };
  saved.click();
  await wait(t, () => assert.equal(saved.closest('tr').dataset.saved, 'no'));
  assert.equal(saved.getAttribute('aria-pressed'), 'true', '해제하지 못하면 저장 표시를 유지한다');
  const save = q('[data-act="saveQuestion"][data-n="23"]');
  save.click();
  await wait(t, () => assert.equal(save.closest('tr').dataset.saved, 'no'));
  assert.deepEqual(data, before);
});
