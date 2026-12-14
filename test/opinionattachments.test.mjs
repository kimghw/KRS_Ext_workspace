// 실제 자문 파일 탭에서 만든 문항을 메일과 공문에 넣는 파일의 내용까지 확인한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createConsultBox } from '../gmconsultbox.js';
import { addFiles, blankConsult, mailFilesOf } from '../src/consult.js';
import { consultAttachments, packConsultAttachments, separateMailWebFiles } from '../src/consultattach.js';
import { unzipEntries } from '../src/officetext.js';
import { opinionJobs } from '../src/opinion.js';
import { blankOpinion } from '../src/opiniondraft.js';
import { loadWordBase, opinionWord } from '../src/opinionword.js';
import { buildZip, readZip } from '../src/zip.js';

const webName = '자문의견서 및 비용지급서류 작성.html';
const titles = ['화재 감시', '안전 설비'];
const reports = titles.map((title, i) => ({ name: `[자문${i + 1}] 본문 - ${title}.pdf`, data: Buffer.from('%PDF-1.7 ' + title) }));
const words = titles.map((title, i) => `[자문${i + 1}] 자문의견서 - ${title}.docx`);
const bytes = f => Buffer.from(f.base64 || f.dataUrl.split(',')[1], 'base64');

async function attachments(work) {
  const files = await separateMailWebFiles(mailFilesOf(work), work.consult);
  const web = files.filter(f => /\.html?$/i.test(f.name));
  assert.deepEqual(web.map(f => f.name), [webName]);
  const html = bytes(web[0]).toString();
  assert.ok(html.includes('<title>자문의견서 및 비용지급서류 작성</title>'));
  const forms = JSON.parse(/id="opinionForms">([^<]+)<\/script>/.exec(html)[1]);
  assert.deepEqual(forms.map(f => f.title), titles);
  const entries = files.filter(f => !web.includes(f)).flatMap(f => /\.zip$/i.test(f.name)
    ? readZip(bytes(f)) : [{ name: f.name, data: bytes(f) }]);
  assert.deepEqual(entries.map(e => e.name).sort(), [...reports.map(r => r.name), ...words].sort());
  const mail = new Map(entries.map(e => [e.name, Buffer.from(e.data)]));
  for (const report of reports) assert.deepEqual(mail.get(report.name), report.data);
  const groups = consultAttachments(work.consult, work.files);
  assert.deepEqual(groups.map(g => [g.label, g.count]), [['자문 대상 보고서', 2], ['자문의견서', 2]]);
  const packed = await packConsultAttachments(groups, work.files);
  const docs = packed.flatMap(f => readZip(bytes(f)));
  assert.deepEqual(docs.map(e => e.name).sort(), [...mail.keys()].sort());
  for (const doc of docs) assert.ok(mail.get(doc.name).equals(doc.data), doc.name);
  return { forms, mail };
}

test.beforeEach(t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
});

async function openPanel(t, entries) {
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  const doc = window.document;
  const $ = selector => doc.querySelector(selector);
  const work = { draft: {}, files: [] };
  const box = createConsultBox({ doc, current: () => ({ kind: 'consult', work }), changed: () => box.update() });
  box.update();
  const upload = (input, file) => {
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  // 큰 파일은 새 배열일 때만 카드별 보관함에 저장된다.
  const updated = previous => t.waitFor(() => {
    assert.ok(!box.isBusy() && work.files !== previous, $('.gmo-box [role="status"]')?.textContent);
  }, { timeout: 10_000 });
  const zip = buildZip(entries);
  upload($('[data-pick="works"]'), new File([zip], '자문자료.zip', { type: 'application/zip' }));
  await t.waitFor(() => assert.ok($('[data-op="auto"]')));
  return { window, doc, $, work, upload, updated, box };
}

test('보고서만 올린 뒤 기본 문항을 만들면 기존 양식 없이도 건별 DOCX와 통합 HTML이 첨부된다', async t => {
  const { $, work, updated } = await openPanel(t, reports);
  const original = work.files;
  $('[data-op="manual"]').click();
  await updated(original);
  const { forms } = await attachments(work);
  assert.deepEqual(forms, titles.map(report => blankOpinion({ report })));
});

test('병합한 보고서의 예전 개별 양식은 한 부로 갱신한다', async t => {
  const old = words.map(name => ({ name, data: '이전 양식' }));
  const { $, work, updated } = await openPanel(t, [...reports, ...old]);
  $('[data-act="merge"]').click();
  assert.equal(work.consult.works.length, 1);
  const before = work.files;
  $('[data-op="manual"]').click();
  await updated(before);
  const entries = readZip(bytes(work.files[0]));
  assert.equal(entries.filter(f => f.name.endsWith('.docx')).length, 1);
  assert.equal(entries.filter(f => f.name.endsWith('.pdf')).length, 2);
  assert.equal(entries.filter(f => f.name === webName).length, 1);
});

test('개별 보고서와 저장된 문항을 다시 열면 빠진 첨부를 만들고, 기존 첨부 선택을 유지한다', async t => {
  const { window } = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>');
  t.after(() => window.close());
  const doc = window.document;
  const m = blankConsult();
  m.edited = true;
  addFiles(m, 'works', [{ src: reports[0].name }, { src: words[0] }]);
  const w = m.works[0];
  w.opinion = { key: opinionJobs(m)[0].key, form: blankOpinion(w) };
  const files = m.files.map(f => ({ name: f.name, consult: 'works', dataUrl: 'data:;base64,QQ==', mail: !!f.work, hold: !f.work }));
  const work = { draft: {}, files, consult: m };
  const box = createConsultBox({ doc, current: () => ({ kind: 'consult', work }) });
  box.update();
  assert.ok(box.attachmentIssue());
  await t.waitFor(() => assert.ok(!box.isBusy() && work.files !== files), { timeout: 10_000 });
  assert.equal(box.attachmentIssue(), '');
  assert.deepEqual(work.files.map(f => f.name), [reports[0].name, words[0], webName]);
  assert.deepEqual(mailFilesOf(work).map(f => f.name), [reports[0].name, webName]);
  assert.equal(work.files[1].hold, true);
  assert.equal(doc.querySelectorAll('[data-act="del-src"]').length, 1);
  assert.equal(doc.querySelectorAll('[data-act="pick-form"]').length, 2);
});

test('문항을 수정해도 교체한 HTML을 유지한다. 마지막 건 삭제 시 자동 첨부만 빠진다', async t => {
  const other = { name: '[자문9] 자문의견서 - 별도 참고용.docx', data: '기존 참고 양식' };
  const { window, $, box, work, upload, updated } = await openPanel(t, [reports[0], other]);
  const original = work.files;
  $('[data-op="manual"]').click();
  await updated(original);
  const generated = work.files;
  const html = work.consult.files.find(f => f.opinionFor === 'all');
  upload($(`input[data-act="replace-form"][data-key="${html.key}"]`), new File(['별도 HTML'], '다른 파일.htm'));
  await updated(generated);
  const replaced = work.files;
  const field = $('[data-op-field="question"]');
  field.focus();
  field.value = '처음';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  await t.waitFor(() => assert.match(box.attachmentIssue(), /물음표/));
  assert.equal(work.files, replaced);
  field.value = '현재 검토 범위에 해당하는가?';
  field.setSelectionRange(4, 4);
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.match(box.attachmentIssue(), /갱신/);
  await updated(replaced);
  assert.equal(box.attachmentIssue(), '');
  assert.equal(field.ownerDocument.activeElement, field);
  assert.equal(field.selectionStart, 4);
  const files = await separateMailWebFiles(mailFilesOf(work), work.consult);
  assert.equal(bytes(files.find(f => f.name === webName)).toString(), '별도 HTML');
  const edited = work.files;
  field.value = '';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  await t.waitFor(() => assert.match(box.attachmentIssue(), /물음표/));
  $('[data-act="del-work"]').click();
  await updated(edited);
  assert.equal(box.attachmentIssue(), '');
  const left = readZip(bytes(work.files[0]));
  assert.deepEqual(left.map(f => f.name), [reports[0].name, other.name]);
  assert.equal(Buffer.from(left[1].data).toString(), other.data);
});

test('의견서 만들기와 문항 편집 시 기존 ZIP의 양식을 갱신하고 교체한 DOCX도 메일과 공문에 반영한다', async t => {
  const base = await loadWordBase();
  const old = await Promise.all(titles.map(async (report, i) => {
    const form = blankOpinion({ report });
    form.areas[0][1][0][1] = report + ' 기준을 충족하는가?';
    const doc = await opinionWord(base, form, i + 1, { name: '이전작성자', notes: ['기존답변'] });
    return { name: words[i], data: new Uint8Array(await doc.arrayBuffer()) };
  }));
  const { window, doc, $, work, upload, updated } = await openPanel(t, [
    ...reports, ...old, { name: '[통합본] 자문의견서 4건.html', data: '이전 양식' },
  ]);
  assert.equal(doc.querySelectorAll('input[data-act="replace-form"]').length, 3);
  assert.ok($('#gmWorks').textContent.includes(webName));
  const original = work.files;
  $('[data-op="auto"]').click();
  await updated(original);
  assert.equal(work.consult.works.length, 2);
  const picks = [...doc.querySelectorAll('[data-act="file-work"]')];
  assert.deepEqual(picks.map(p => work.consult.files.find(f => f.key === p.dataset.key).name), reports.map(f => f.name));
  const first = await attachments(work);
  for (const [i, name] of words.entries()) {
    const data = first.mail.get(name);
    assert.ok(!data.equals(old[i].data));
    const xml = (await unzipEntries(data, { want: 'word/document.xml' })).get('word/document.xml');
    const word = new window.DOMParser().parseFromString(new TextDecoder().decode(xml), 'application/xml');
    assert.equal(word.querySelector('parsererror'), null);
    const question = titles[i] + ' 기준을 충족하는가?';
    assert.ok(word.documentElement.textContent.includes(question));
    assert.doesNotMatch(word.documentElement.textContent, /기존답변|이전작성자/);
    assert.equal(first.forms[i].areas[0][1][0][1], question);
  }

  const generated = work.files;
  $('[data-op="edit"]').click();
  const field = $('[data-op-field="question"]');
  const edited = '수정한 검토 기준은 명확한가?';
  field.value = edited;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  await updated(generated);
  const next = await attachments(work);
  assert.equal(next.forms[0].areas[0][1][0][1], edited);
  const parts = await unzipEntries(next.mail.get(words[0]), { want: 'word/document.xml' });
  assert.ok(new TextDecoder().decode(parts.get('word/document.xml')).includes(edited));

  const before = work.files;
  const slot = work.consult.files.find(f => f.name === words[0]);
  const replacement = await opinionWord(base, blankOpinion({ report: '별도 자료' }), 1);
  upload($(`input[data-act="replace-form"][data-key="${slot.key}"]`), new File([replacement], '별도 자료.docx'));
  await updated(before);
  const replaced = await attachments(work);
  assert.ok(replaced.mail.get(words[0]).equals(new Uint8Array(await replacement.arrayBuffer())));
  assert.equal(work.consult.works.length, 2);
  const custom = work.files;
  $(`button[data-act="restore-form"][data-key="${slot.key}"]`).click();
  await updated(custom);
  const restored = await attachments(work);
  assert.ok(restored.mail.get(words[0]).equals(next.mail.get(words[0])));
});
