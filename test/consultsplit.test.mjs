// 자문 파일 Part 나누기(2026-12-22 사용자 지정: "자문 제공받은 파일은 2가지 이상으로 자문 내역을 분리해서 part1, part2 로 분리할 수 있도록 해줘 cladue cli 이용해서
// opus 이용해서 표지까지 만들어 주도록 해줘") — 나눈 자리 맞추기(planSplit), Claude 에게 줄 글(splitInput), Part PDF 짓기(buildParts — 진짜 pdf-lib),
// 건 나누기(splitWork), 자문 파일 탭의 칸(gmconsultbox.js). Claude·글자 층·표지 그리기는 가짜로.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { PDFDocument } from 'pdf-lib';

import { planSplit, splitInput, buildParts, splitSource, partPdfName, splittable } from '../src/consultsplit.js';
import { addExpert, addFiles, blankConsult, splitWork, toggleExpertWork, setWork } from '../src/consult.js';
import { tuneOf } from '../src/tasktune.js';
import { TASKS } from '../src/input.js';
import { createConsultBox } from '../gmconsultbox.js';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

async function pdfOf(pages) {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([595 + i, 842]);
  return doc.save();
}

const answer = (over = {}) => ({
  title: '선급규정·국제표준 간 규정 공백 분석 보고서', subtitle: null, issuer: '한국선급', issued: '2026. 11.', cover: 1,
  parts: [
    { from: 2, scope: '제1장~제3장', contents: '제1장 서론\n- 제2장 선급규정 현황\n제3장 국제표준 현황', summary: '요약 하나', topic: '제1~3장 현황 비교 검토' },
    { from: 6, scope: '제4장~제5장 및 부록', contents: '제4장 공백 분석\n제5장 결론', summary: '요약 둘', topic: '제4~5장 공백 분석 검토' },
  ],
  ...over,
});

test('consultSplit 작업이 명세에 있다 — 입력 한도와 시간', () => {
  assert.ok(TASKS.consultSplit, 'references/input.yaml 의 consultSplit');
  assert.equal(tuneOf('consultSplit').inputMax, 80_000);
  assert.ok(tuneOf('consultSplit').timeoutMs >= 180_000);
});

test('planSplit — Part 1 은 원문 표지 다음 쪽부터, Part 마다 다음 Part 앞 쪽까지, 장 제목은 줄마다', () => {
  const plan = planSplit(answer(), { total: 10, want: 2 });
  assert.equal(plan.title, '선급규정·국제표준 간 규정 공백 분석 보고서');
  assert.equal(plan.cover, 1);
  assert.deepEqual(plan.parts.map((p) => [p.no, p.from, p.to]), [[1, 2, 5], [2, 6, 10]]);
  assert.deepEqual(plan.parts[0].contents, ['제1장 서론', '제2장 선급규정 현황', '제3장 국제표준 현황']);
  assert.deepEqual(plan.notes, []);
  // Claude 가 Part 1 을 표지 뒤 몇 쪽 건너 시작해도 앞부분은 Part 1 에
  const skip = planSplit(answer({ parts: [{ ...answer().parts[0], from: 4 }, answer().parts[1]] }), { total: 10 });
  assert.equal(skip.parts[0].from, 2);
  // 청한 수와 다르면 알림, 차례가 틀리거나 끝 쪽을 넘으면 던진다
  assert.match(planSplit(answer(), { total: 10, want: 3 }).notes[0], /3개를 청했지만 Claude 가 2개로/);
  assert.throws(() => planSplit(answer({ parts: [answer().parts[0], { ...answer().parts[1], from: 11 }] }), { total: 10 }), /나눈 쪽이 맞지 않습니다/);
  assert.throws(() => planSplit(answer({ cover: 0, parts: [answer().parts[0], { ...answer().parts[1], from: 1 }] }), { total: 10 }), /나눈 쪽이 맞지 않습니다/);
  assert.throws(() => planSplit(answer({ parts: [answer().parts[0]] }), { total: 10 }), /두 Part 이상/);
  assert.throws(() => planSplit(answer({ title: ' ' }), { total: 10 }), /제목/);
});

test('splitInput — 첫 줄 JSON(파일·쪽 수·청한 수), 앞 쪽 글, 쪽마다 머리 줄 · 600쪽이어도 입력 한도 안', () => {
  const pages = Array.from({ length: 600 }, (_, i) => (i === 4 ? '제2장 선급규정 현황\n2.1 개요\n본문 '.repeat(30) + '\n- 5 -' : `쪽 ${i + 1} 본문 `.repeat(80)));
  const text = splitInput({ name: '[자문3] 본문 - 보고서.docx', pages, total: 600, want: 0 });
  const [head] = text.split('\n');
  assert.deepEqual(JSON.parse(head), { file: '[자문3] 본문 - 보고서.docx', pages: 600, parts: 'auto' });
  assert.ok(text.length <= tuneOf('consultSplit').inputMax, `${text.length}자`);
  assert.match(text, /## 앞 쪽 글\(표지·목차\)\n\[PDF 1쪽\]/);
  assert.match(text, /\[PDF 5쪽\] \d+자 · 제2장 선급규정 현황 \/ 2\.1 개요 \/ .*끝줄 - 5 -/);
  assert.match(text, /\[PDF 600쪽\] /);
  assert.equal(JSON.parse(splitInput({ pages: ['a', 'b'], want: 3 }).split('\n')[0]).parts, 3);
});

test('buildParts — Part 마다 표지 한 쪽 + 원문의 그 쪽들(원문 표지는 빠진다), 표지는 그 Part 첫 쪽의 세로 크기', async () => {
  const pdf = await pdfOf(10);
  const plan = planSplit(answer(), { total: 10 });
  const seen = [];
  const parts = await buildParts(pdf, plan, { name: '[자문3] 본문 - 공백 분석.docx', drawCover: async (o) => { seen.push([o.part.no, o.width, o.height]); return PNG; }, pdfLib: { PDFDocument } });
  assert.deepEqual(parts.map((p) => [p.name, p.from, p.to, p.pages]), [['공백 분석 (Part 1).pdf', 2, 5, 5], ['공백 분석 (Part 2).pdf', 6, 10, 6]]);
  assert.deepEqual(seen, [[1, 596, 842], [2, 600, 842]]);
  for (const [i, p] of parts.entries()) {
    const doc = await PDFDocument.load(p.bytes);
    assert.equal(doc.getPageCount(), p.pages);
    assert.equal(doc.getTitle(), `선급규정·국제표준 간 규정 공백 분석 보고서 (Part ${i + 1})`);
    // 표지 다음 쪽이 원문의 from 쪽(넓이로 구별한다 — 원문 n쪽은 594 + n)
    assert.equal(doc.getPage(1).getWidth(), 594 + p.from);
  }
});

test('splitSource — PDF 가 아니면 다리로 PDF 로 바꾸고, 글자 층이 없으면(스캔본) 나누지 않는다. 나눌 수 있는 형식', async () => {
  const calls = [];
  const pdf = Uint8Array.of(1, 2, 3);
  const got = await splitSource({ name: '보고서.hwpx', bytes: Uint8Array.of(9) }, {
    toPdf: async (files) => { calls.push(files.map((f) => f.name)); return [{ ok: true, pdf }]; },
    pdfText: async () => ({ pages: ['제1장 서론 본문이 여기에 있습니다 충분히 길게'], total: 1 }),
  });
  assert.deepEqual(calls, [['보고서.hwpx']]);
  assert.equal(got.pdf, pdf);
  await assert.rejects(splitSource({ name: '보고서.pdf', bytes: pdf }, { pdfText: async () => ({ pages: ['', ' '], total: 2 }) }), /스캔본/);
  await assert.rejects(splitSource({ name: '보고서.docx', bytes: pdf }, { toPdf: async () => [{ ok: false, error: 'LibreOffice 없음' }] }), /PDF 로 바꾸지 못했습니다 — LibreOffice 없음/);
  await assert.rejects(splitSource({ name: '표.xlsx', bytes: pdf }, {}), /PDF·워드·한글·파워포인트/);
  assert.deepEqual(['a.pdf', 'b.DOCX', 'c.hwp', 'd.pptx', 'e.xlsx', 'f.zip'].map(splittable), [true, true, true, true, false, false]);
  assert.equal(partPdfName('[자문4-1] 본문 - 시험 보고서.pdf', 2), '시험 보고서 (Part 2).pdf');
  assert.equal(partPdfName('02_공백 분석.docx', 1), '공백 분석 (Part 1).pdf');
});

test('splitWork — 파일이 하나뿐인 건은 Part 1 이 그 건을 잇고(위원·비용), 새 건은 바로 뒤에 차례대로, 원본은 자문 대상에서 빠진다', () => {
  const m = blankConsult();
  addFiles(m, 'works', [{ src: '앞 보고서.pdf', size: 1 }, { src: '공백 분석.docx', size: 10 }, { src: '뒤 보고서.pdf', size: 1 }]);
  const [a, b, c] = m.works.map((x) => x.id);
  setWork(m, b, { fee: 300000, topic: '규정 공백 검토' });
  const kim = addExpert(m, { name: '김위원' });
  addExpert(m, { name: '이위원' });
  toggleExpertWork(m, kim.id, b);
  const key = m.files.find((f) => f.src === '공백 분석.docx').key;
  const ids = splitWork(m, b, key, [{ src: '공백 분석 (Part 1).pdf', size: 5, note: 'n1', topic: 't1' }, { src: '공백 분석 (Part 2).pdf', size: 6, topic: 't2' }]);
  assert.equal(ids[0], b, 'Part 1 이 그 건을 잇는다');
  assert.deepEqual(m.works.map((x) => x.id), [a, b, ids[1], c]);
  assert.deepEqual(m.works.slice(1, 3).map((x) => [x.report, x.topic, x.fee]),
    [['공백 분석 (Part 1)', '규정 공백 검토 (Part 1)', 300000], ['공백 분석 (Part 2)', '규정 공백 검토 (Part 2)', 300000]]);
  assert.deepEqual(m.files.map((f) => [f.src, f.work]), [['앞 보고서.pdf', a], ['공백 분석.docx', ''], ['공백 분석 (Part 1).pdf', b], ['공백 분석 (Part 2).pdf', ids[1]], ['뒤 보고서.pdf', c]]);
  assert.equal(m.files[2].note, 'n1');
  assert.deepEqual(m.experts.find((e) => e.id === kim.id).works.sort(), [b, ids[1]].sort());
  // 자문 내역을 비워 둔 건은 Part 의 것, 대상 이름을 고쳐 둔 건이면 대상도 (Part n)
  const m2 = blankConsult();
  addFiles(m2, 'works', [{ src: '보고서.pdf', size: 1 }]);
  setWork(m2, m2.works[0].id, { report: '정식 이름' });
  splitWork(m2, m2.works[0].id, m2.files[0].key, [{ src: 'p1.pdf', topic: 't1' }, { src: 'p2.pdf', topic: 't2' }, { src: 'p3.pdf', topic: 't3' }]);
  assert.deepEqual(m2.works.map((x) => [x.report, x.topic, x.named]), [['정식 이름 (Part 1)', 't1', true], ['정식 이름 (Part 2)', 't2', true], ['정식 이름 (Part 3)', 't3', true]]);
  // 건에 다른 파일도 있으면 그 건은 남고 Part 마다 새 건
  const m3 = blankConsult();
  addFiles(m3, 'works', [{ src: '본문.pdf', size: 1 }]);
  const keep = m3.works[0].id;
  addFiles(m3, 'works', [{ src: '부록.pdf', size: 1 }], keep);
  const ids3 = splitWork(m3, keep, m3.files[0].key, [{ src: 'p1.pdf' }, { src: 'p2.pdf' }]);
  assert.ok(!ids3.includes(keep));
  assert.deepEqual(m3.works.map((x) => x.report), ['부록', 'p1', 'p2']);
  // 둘이 안 되거나 없는 건·파일이면 아무것도 바꾸지 않는다
  const before = JSON.stringify(m3);
  assert.equal(splitWork(m3, keep, m3.files[1].key, [{ src: 'x.pdf' }]), null);
  assert.equal(splitWork(m3, 'w999', m3.files[1].key, [{ src: 'x.pdf' }, { src: 'y.pdf' }]), null);
  assert.equal(JSON.stringify(m3), before);
});

/* ------------------------------------------------------------ 자문 파일 탭의 칸(gmconsultbox.js) */

const html = fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const block = ['gmViewExperts', 'gmViewWorks'].map((id) => html.match(new RegExp(`<button type="button" id="${id}"[^>]*>[^<]*</button>`))[0]).join('')
  + ['gmExperts', 'gmWorks'].map((id) => html.match(new RegExp(`<div id="${id}"[^>]*></div>`))[0]).join('');
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const fileOf = (name, bytes, type = '') => ({ name, type, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });

function boot(deps = {}) {
  const { window } = new JSDOM(`<!doctype html><body><section id="gongmun" class="gongmun">${block}</section></body>`, { url: 'https://example.org/' });
  const doc = window.document;
  const env = { work: { draft: { unit: null }, files: [], touched: [] }, changes: [], opened: [], asked: [], window, doc };
  env.box = createConsultBox({
    doc, current: () => ({ kind: 'consult', work: env.work, cardId: 'consult' }), tab: () => 'works', today: () => '2026-12-22',
    changed: (what) => { env.changes.push(what); env.box.update(); },
    openBlob: async (blob, name) => { env.opened.push([name, blob.type]); },
    drawCover: async () => PNG,
    pdfText: async (bytes) => { const d = await PDFDocument.load(bytes); return { pages: Array.from({ length: d.getPageCount() }, (_, i) => `제${i + 1}장 본문 글이 충분히 길게 있습니다`), total: d.getPageCount() }; },
    askSplit: async (input) => { env.asked.push(input); return { data: env.answer, via: 'cli', fails: [] }; },
    ...deps,
  });
  env.box.update();
  env.$ = (sel) => doc.querySelector(sel);
  env.$$ = (sel) => [...doc.querySelectorAll(sel)];
  env.drop = (files) => {
    const e = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files } });
    doc.getElementById('gmWorks').dispatchEvent(e);
  };
  env.choose = (sel, value) => { const n = env.$(sel); n.value = value; n.dispatchEvent(new window.Event('change', { bubbles: true })); };
  return env;
}

test('자문 파일 탭 — 건 줄의 Part 로 나누기: 나눌 수를 고르고 Claude 로 나눈 것을 본 뒤 누르면 Part 마다 표지를 붙인 PDF 와 건이 생기고, 원본은 대상·메일·공문에서 빠진다', async () => {
  const env = boot();
  env.drop([fileOf('공백 분석 보고서.pdf', await pdfOf(10), 'application/pdf'), fileOf('참고 표.xlsx', Uint8Array.of(1))]);
  await settle();
  const m = env.work.consult;
  assert.equal(m.works.length, 2);
  const [id, other] = m.works.map((x) => x.id);
  const row = (x) => env.$(`#gmWorks .gmc-works [data-work="${x}"]`);
  assert.ok(row(other).querySelector('[data-act="split-open"]').disabled, '엑셀만 든 건은 나누지 못한다');
  row(id).querySelector('[data-act="split-open"]').click();
  assert.equal(row(id).querySelector('[data-act="split-open"]').getAttribute('aria-expanded'), 'true');
  assert.match(row(id).querySelector('.gmc-split').textContent, /Part 로 나누기공백 분석 보고서\.pdf/);
  env.choose('[data-split="count"]', '3');
  env.answer = { ...answer(), parts: [answer().parts[0], { ...answer().parts[1], from: 5 }, { from: 8, scope: '부록', contents: '부록 A', summary: '요약 셋', topic: '부록 검토' }] };
  row(id).querySelector('[data-act="split-run"]').click();
  await settle();
  assert.equal(JSON.parse(env.asked[0].split('\n')[0]).parts, 3);
  const plan = row(id).querySelector('.gmc-split-plan');
  assert.deepEqual([...plan.querySelectorAll('li')].map((li) => li.querySelector('.gmc-split-part').textContent),
    ['Part 1제1장~제3장2~4쪽 · 3쪽표지 보기', 'Part 2제4장~제5장 및 부록5~7쪽 · 3쪽표지 보기', 'Part 3부록8~10쪽 · 3쪽표지 보기']);
  assert.match(row(id).querySelector('.gmc-split-cover').textContent, /「선급규정·국제표준 간 규정 공백 분석 보고서」 · 한국선급 · 2026\. 11\. · 원문 표지 1쪽은/);
  row(id).querySelector('[data-act="split-cover"][data-part="1"]').click();
  await settle();
  assert.deepEqual(env.opened.at(-1), ['Part 2 표지.png', 'image/png']);
  row(id).querySelector('[data-act="split-apply"]').click();
  await settle(60);
  assert.equal(m.works.length, 4);
  assert.deepEqual(m.works.map((x) => x.report), ['공백 분석 보고서 (Part 1)', '공백 분석 보고서 (Part 2)', '공백 분석 보고서 (Part 3)', '참고 표']);
  assert.equal(m.works[0].id, id);
  assert.deepEqual(m.works.slice(0, 3).map((x) => x.topic), ['제1~3장 현황 비교 검토', '제4~5장 공백 분석 검토', '부록 검토']);
  const src = env.work.files.find((f) => f.name === '공백 분석 보고서.pdf');
  assert.equal(src.mail, false);
  assert.equal(src.hold, true);
  assert.equal(m.files.find((f) => f.src === '공백 분석 보고서.pdf').work, '');
  const made = env.work.files.filter((f) => /\(Part \d\)\.pdf$/.test(f.name));
  assert.deepEqual(made.map((f) => [f.name, f.consult, f.from]), [1, 2, 3].map((n) => [`공백 분석 보고서 (Part ${n}).pdf`, 'works', '공백 분석 보고서.pdf']));
  const part2 = await PDFDocument.load(Uint8Array.from(atob(made[1].dataUrl.split(',')[1]), (c) => c.charCodeAt(0)));
  assert.equal(part2.getPageCount(), 4, '표지 + 5~7쪽');
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /^공백 분석 보고서\.pdf 을\(를\) Part 3개로 나눴습니다 — 건 1·2·3 · 원본은 자문 대상에서 뺐습니다\(메일·공문 첨부도 껐습니다\)/);
  assert.equal(env.$('#gmWorks .gmc-split'), null, '칸이 닫힌다');
  assert.deepEqual(env.changes.at(-1), { files: true });
  assert.ok(!env.box.isBusy());
});

test('자문 파일 탭 — Part 로 나누기의 실패: Claude 가 없으면·쪽이 맞지 않으면 까닭을 칸에 말하고 건은 그대로, 칸을 닫으면 늦게 온 답을 버린다', async () => {
  const env = boot({ askSplit: null });
  env.drop([fileOf('보고서.pdf', await pdfOf(6), 'application/pdf')]);
  await settle();
  const m = env.work.consult;
  const id = m.works[0].id;
  const row = () => env.$(`#gmWorks .gmc-works [data-work="${id}"]`);
  row().querySelector('[data-act="split-open"]').click();
  row().querySelector('[data-act="split-run"]').click();
  await settle();
  assert.match(row().querySelector('.gmc-split-msg').textContent, /Claude 연결\(로컬 CLI 또는 API 키\)이 없습니다/);

  const slow = Promise.withResolvers();
  const env2 = boot({ askSplit: () => slow.promise });
  env2.drop([fileOf('보고서.pdf', await pdfOf(6), 'application/pdf')]);
  await settle();
  const id2 = env2.work.consult.works[0].id;
  const row2 = () => env2.$(`#gmWorks .gmc-works [data-work="${id2}"]`);
  row2().querySelector('[data-act="split-open"]').click();
  row2().querySelector('[data-act="split-run"]').click();
  await settle();
  assert.match(row2().querySelector('.gmo-step').textContent, /Claude 가 6쪽을 읽고/);
  assert.ok(env2.box.isBusy(), 'Claude 를 기다리는 동안은 바쁘다');
  assert.ok(row2().querySelector('[data-act="split-close"]').disabled, '도는 동안에는 닫지 못한다');
  slow.resolve({ data: { ...answer(), parts: [answer().parts[0], { ...answer().parts[1], from: 9 }] }, fails: [] });
  await settle();
  assert.match(row2().querySelector('.gmc-split-msg').textContent, /나누지 못했습니다 — Claude 가 나눈 쪽이 맞지 않습니다/);
  assert.equal(env2.work.consult.works.length, 1);
  assert.ok(row2().querySelector('[data-act="split-run"]'), '다시 나눌 수 있다');
  // 닫으면 칸이 없어지고, 다시 열면 처음부터
  row2().querySelector('[data-act="split-close"]').click();
  assert.equal(env2.$('#gmWorks .gmc-split'), null);
});
