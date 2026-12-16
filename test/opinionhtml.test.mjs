import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { opinionHtml } from '../src/opinionhtml.js';
import { loadWordBase, opinionWord } from '../src/opinionword.js';
import { unzipEntries } from '../src/officetext.js';
import { buildZip } from '../src/zip.js';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

async function pdfText(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const doc = await task.promise, pages = [];
    for (let i = 1; i <= doc.numPages; i++) {
      const { items } = await (await doc.getPage(i)).getTextContent();
      pages.push(items.map(item => item.str).join('').replace(/\s/g, ''));
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

function form(n) {
  return {
    title: '검토 자료 ' + n, scope: '본문 및 부록', imo: n === 2,
    areas: Array.from({ length: 5 }, (_, i) => [
      '영역 ' + (i + 1), Array.from({ length: 5 }, (_, j) => [i + 1 + '.' + (j + 1), '문항 ' + (5 * i + j + 1) + '의 근거가 분명한가?']),
    ]),
  };
}

function custom(n, lengths) {
  let index = 0;
  const areas = lengths.map((length, k) => ['평가 그룹 ' + (k + 1),
    Array.from({ length }, () => ['본문 ' + (++index), '질문 ' + index + '의 근거가 분명한가?'])]);
  return { ...form(n), areas, customized: true };
}

// 배포 파일은 확장 API나 외부 요청 없이 자체 스크립트만으로 동작해야 한다.
async function open(t, forms) {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const html = await opinionHtml(forms, await loadWordBase());
  const files = [];
  const dom = new JSDOM(html, {
    runScripts: 'dangerously',
    beforeParse(win) {
      Object.assign(win, { Blob, File, Response, TextEncoder, TextDecoder, CompressionStream, DecompressionStream, scrollTo() {}, confirm: () => true });
      win.HTMLCanvasElement.prototype.getContext = () => ({});
      win.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      win.HTMLDialogElement.prototype.close = function () { this.open = false; };
      win.URL.createObjectURL = file => { files.push(file); return 'blob:mock'; };
      win.HTMLAnchorElement.prototype.click = () => {};
    },
  });
  const win = dom.window, doc = win.document;
  t.after(() => win.close());
  const el = id => doc.getElementById(id);
  function edit(id, value) {
    el(id).value = value;
    el(id).dispatchEvent(new win.Event('input', { bubbles: true }));
  }
  return { el, doc, win, files, edit };
}

test('통합 양식은 제목과 문항을 글자로만 읽고 이전 답변·이름·서명은 내보내지 않는다', async t => {
  const one = form(1);
  const text = '</script><script>window.bad=1</script><img id="unsafe">';
  one.title = one.scope = one.areas[0][0] = one.areas[0][1][0][0] = one.areas[0][1][0][1] = text;
  const { doc, el, win } = await open(t, [{ ...one, name: '이전 작성자', ink: '이전 이미지', scores: [4], guides: [text] }]);
  assert.deepEqual(JSON.parse(el('opinionForms').textContent), [one]);
  assert.equal(doc.querySelectorAll('[role=tab]').length, 1);
  assert.equal(el('question1').textContent, text);
  assert.equal(el('name').value, '');
  assert.equal(el('unsafe'), null);
  assert.equal(win.bad, undefined);
});

test('자문 번호에 따라 평가와 서명을 분리하고, 공통 정보와 요청한 서명만 공유한다', async t => {
  const { el, doc, win, edit } = await open(t, Array.from({ length: 40 }, (_, i) => form(i + 1)));
  const title = '자문의견서 및 비용지급서류 작성';
  assert.equal(doc.title, title);
  assert.equal(doc.querySelector('.brand strong').textContent, title);
  assert.equal(doc.querySelectorAll('[role=tab]').length, 40);
  assert.equal(doc.querySelectorAll('.choice input').length, 125);
  assert.equal(doc.querySelectorAll('.comments textarea').length, 5);
  assert.equal(doc.querySelectorAll('.sheet').length, 3);
  el('q1v0').click();
  assert.match(el('stat1').textContent, /1\/25 · 0점/);
  el('q1v0').click();
  assert.match(el('stat1').textContent, /^0\/25/);
  for (let n = 1; n <= 25; n++) el('q' + n + 'v4').click();
  assert.equal(el('grand').textContent, '100점');
  assert.equal(el('subtotal4').textContent, '20');
  edit('name', '시험자');
  edit('affiliation', '연구소');
  edit('date', '2026-12-14');
  edit('signature', '직접 입력');
  edit('note0', '검토 의견');
  el('tab1').dispatchEvent(new win.KeyboardEvent('keydown', { key: 'End' }));
  assert.equal(el('tab40').getAttribute('aria-selected'), 'true');
  assert.equal(doc.title, title);
  win.dispatchEvent(new win.Event('beforeprint'));
  assert.equal(doc.title, '[자문40] 자문의견서 - 검토 자료 40');
  win.dispatchEvent(new win.Event('afterprint'));
  assert.equal(doc.title, title);
  assert.equal(el('name').value, '시험자');
  assert.equal(el('affiliation').value, '연구소');
  assert.equal(el('date').value, '2026-12-14');
  assert.equal(el('note0').value, '');
  assert.equal(el('signature').value, '');
  assert.equal(el('q1v4').checked, false);
  el('mainReuse').click();
  assert.equal(el('signature').value, '직접 입력');
  el('openZip').click();
  assert.equal(el('inc40').checked, true);
  el('toggleAll').click();
  assert.equal(doc.querySelectorAll('.bundleItem input:checked').length, 40);
  el('toggleAll').click();
  assert.equal(doc.querySelectorAll('.bundleItem input:checked').length, 0);
  el('backZip').click();
  el('tab1').click();
  assert.equal(el('note0').value, '검토 의견');
  assert.equal(el('grand').textContent, '100점');
});

test('영역별 문항 수가 다른 의견서의 소계·환산점수·응답률을 탭, Word, PDF와 ZIP에 반영한다', async t => {
  const forms = [custom(1, [1]), custom(2, [1, 2])];
  const { el, doc, files, edit } = await open(t, forms);
  assert.deepEqual(JSON.parse(el('opinionForms').textContent), forms);
  assert.equal(doc.querySelectorAll('.sheet').length, 1);
  el('q1v0').click();
  assert.equal(el('stat1').textContent, '1/1 · 0점');
  assert.equal(el('grand').textContent, '0점');
  el('tab2').click();
  assert.equal(doc.querySelectorAll('.choice input').length, 15);
  assert.equal(doc.querySelectorAll('.comments textarea').length, 2);
  el('q2v4').click();
  assert.equal(el('grand').textContent, '33.3*점');
  assert.match(el('notice').textContent, /총 3문항 중 미응답 2문항/);
  el('q1v4').click();
  el('q3v0').click();
  el('infPick2').click();
  edit('note1', '마지막 영역 의견');
  edit('overall', '종합 의견');
  assert.equal(el('quick0').textContent, '4 / 4');
  assert.equal(el('quick1').textContent, '4 / 8');
  assert.equal(el('line').style.width, '100%');
  assert.equal(el('notice').textContent, '3문항 평가 완료');
  assert.equal(el('grand').textContent, '66.7점');
  assert.equal(el('stat2').textContent, '3/3 · 66.7점');
  assert.match(el('mobileStat').textContent, /3문항.*66\.7/);
  assert.deepEqual([...doc.querySelectorAll('.result tbody td:nth-child(2)')].map(td => td.textContent), ['01', '02~03']);
  await el('save').onclick();
  assert.equal(files.length, 1, el('status').textContent);
  el('reset').click();
  assert.equal(el('note1').value, '');
  el('tab1').click();
  Object.defineProperty(el('file'), 'files', { value: files });
  await el('file').onchange();
  assert.equal(el('grand').textContent, '66.7점', el('status').textContent);
  assert.equal(el('infPick2').checked, true);
  assert.equal(el('q3v0').checked, true);
  assert.equal(el('note1').value, '마지막 영역 의견');
  assert.equal(el('overall').value, '종합 의견');
  el('openZip').click();
  assert.match(el('incInfo1').textContent, /1\/1문항 · 0점/);
  assert.match(el('incInfo2').textContent, /3\/3문항 · 66\.7점/);
  el('zipFormat').value = 'pdf';
  await el('downloadZip').onclick();
  assert.equal(files.length, 2, el('zipMessage').textContent);
  const packed = await unzipEntries(await files[1].arrayBuffer());
  const pdf = await pdfText([...packed].find(([key]) => key.startsWith('[자문2]'))[1]);
  assert.equal(pdf.length, doc.querySelectorAll('.sheet').length);
  assert.match(pdf[0], /3문항평가완료/);
  const text = pdf.join('');
  assert.match(text, /3문항평가완료/);
  assert.match(text, /마지막영역의견/);
  assert.match(text, /02~038점4점/);
  assert.match(text, /100점66\.7점/);
});

test('100문항과 14개 영역에서는 긴 영역의 표만 나누고 마지막 답과 의견을 유지한다', async t => {
  const { el, doc, files, edit } = await open(t, [custom(1, [87, ...Array(13).fill(1)])]);
  assert.equal(doc.querySelectorAll('.choice input').length, 500);
  assert.equal(doc.querySelectorAll('.comments textarea').length, 14);
  assert.equal(doc.querySelectorAll('#sections button').length, 14);
  assert.match(el('group13').textContent, /하\. 평가 그룹 14/);
  const ids = [...doc.querySelectorAll('#pages [id]')].map(node => node.id);
  assert.equal(new Set(ids).size, ids.length);
  el('q1v4').click();
  el('q100v1').click();
  edit('note13', '마지막 의견');
  edit('name', '평가자');
  assert.equal(el('quick0').textContent, '4 / 348');
  assert.equal(el('quick13').textContent, '1 / 4');
  assert.equal(el('line').style.width, '2%');
  assert.equal(el('grand').textContent, '1.3*점');
  const sheets = doc.querySelectorAll('.sheet');
  assert.ok(sheets.length > 3);
  assert.equal(el('authorLine' + (sheets.length - 1)).textContent, '평가자');
  await el('savePDF').onclick();
  assert.equal(files.length, 1, el('status').textContent);
  const pdf = await pdfText(await files[0].arrayBuffer());
  assert.equal(pdf.length, sheets.length);
  assert.match(el('firstProgress').textContent, /총 100문항 중 미응답 98문항/);
  assert.match(pdf[0], /총100문항중미응답98문항/);
  const text = pdf.join('');
  assert.match(text, /질문100의근거가분명한가/);
  assert.match(text, /마지막의견/);
  assert.match(pdf.at(-1), /총100문항중미응답98문항/);
  assert.match(text, /100점1\.3\*점/);
  await el('save').onclick();
  assert.equal(files.length, 2, el('status').textContent);
  el('reset').click();
  Object.defineProperty(el('file'), 'files', { value: [files[1]] });
  await el('file').onchange();
  assert.equal(el('grand').textContent, '1.3*점', el('status').textContent);
  assert.equal(el('q100v1').checked, true);
  assert.equal(el('note13').value, '마지막 의견');
});

test('메일 안내에 따라 담당 의견서 한 건과 웹에서 작성한 이력서·동의서, 사본 두 개를 ZIP 하나로 저장한다', async t => {
  const { el, files, edit } = await open(t, [form(1), form(2)]);
  el('q1v3').click();
  edit('overall', '테스트 의견');
  el('openZip').click();
  for (const k of [0, 1]) {
    el('write' + k).click();
    edit('wfName', '시험 작성자');
    edit('wfSignText', '시험 서명');
    if (k === 1) el('wfYes').click();
    await el('wfAttach').onclick();
    assert.ok(!el('writeBox').open, el('wfMsg').textContent);
  }
  for (const k of [2, 3]) {
    el('slot' + k).ondrop({ preventDefault() {}, dataTransfer: { files: [new File(['사본' + k], '테스트.pdf')] } });
  }
  el('zipFormat').value = 'docx';
  await el('downloadZip').onclick();
  assert.equal(files.length, 1, el('zipMessage').textContent);
  const packed = await unzipEntries(await files[0].arrayBuffer());
  const names = [...packed.keys()];
  assert.equal(names.length, 5, names.join(', '));
  assert.ok(names.some(n => /^\[자문1\].*\.docx$/.test(n)));
  assert.ok(names.some(n => n.startsWith('첨부서류/전문가 이력서') && n.endsWith('.docx')));
  assert.ok(names.some(n => n.startsWith('첨부서류/전문가 자문료 지급 및 개인정보 동의서') && n.endsWith('.docx')));
  assert.equal(new TextDecoder().decode(packed.get('첨부서류/주민등록증 사본.pdf')), '사본2');
  assert.equal(new TextDecoder().decode(packed.get('첨부서류/통장 사본.pdf')), '사본3');
});

test('IMO 제출 판단과 0점을 Word로 왕복하고, PDF와 공통 서류를 함께 ZIP 저장한다', async t => {
  const { el, files, edit } = await open(t, [form(1), form(2)]);
  assert.equal(el('infPick1'), null);
  el('tab2').click();
  el('infPick1').click();
  el('q1v0').click();
  el('q25v3').click();
  edit('note4', '검토 근거');
  edit('overall', '수정 요청');
  edit('signature', '시험 서명');
  await el('save').onclick();
  assert.equal(files.length, 1, el('status').textContent);
  el('reset').click();
  el('tab1').click();
  Object.defineProperty(el('file'), 'files', { value: files });
  await el('file').onchange();
  assert.equal(el('tab2').getAttribute('aria-selected'), 'true', el('status').textContent);
  assert.equal(el('q1v0').checked, true);
  assert.equal(el('q25v3').checked, true);
  assert.equal(el('infPick1').checked, true);
  assert.equal(el('note4').value, '검토 근거');
  assert.equal(el('overall').value, '수정 요청');
  assert.equal(el('signature').value, '시험 서명');
  el('openZip').click();
  el('zipFormat').value = 'both';
  el('slot0').ondrop({ preventDefault() {}, dataTransfer: { files: [new File(['테스트'], '이력서.pdf')] } });
  await el('downloadZip').onclick();
  assert.equal(files.length, 2, el('zipMessage').textContent);
  const packed = await unzipEntries(await files[1].arrayBuffer());
  assert.equal(packed.size, 3);
  assert.equal(new TextDecoder().decode(packed.get('첨부서류/이력서.pdf')), '테스트');
  const pdf = [...packed].find(([name]) => /^\[자문2\].*\.pdf$/.test(name));
  assert.ok(pdf);
  assert.match(new TextDecoder().decode(pdf[1].slice(0, 1024)), /^%PDF-1\.7[\s\S]*\/Count 3/);

  const other = form(2);
  other.areas[4][1][4][0] = '다른 검토 위치';
  files[0] = await opinionWord(await loadWordBase(), other, 2);
  await el('file').onchange();
  assert.match(el('status').textContent, /25번 문항이 이 양식과 다릅니다/);
  assert.equal(el('note4').value, '검토 근거');
});

test('DOCX 의 검토 위치는 메모라서, 위원이 메모를 모두 지운 파일도 질문이 같으면 불러온다', async t => {
  const { el } = await open(t, [form(1), form(2)]);
  const bytes = new Uint8Array(await (await opinionWord(await loadWordBase(), form(1), 1, { scores: [4, 0], notes: ['메모 없음'] })).arrayBuffer());
  const parts = await unzipEntries(bytes);
  assert.ok(parts.has('word/comments.xml'));
  const strip = buildZip([...parts].filter(([name]) => name !== 'word/comments.xml').map(([name, data]) => ({ name, data })));
  Object.defineProperty(el('file'), 'files', { value: [new File([strip], '[자문1] 자문의견서.docx')] });
  await el('file').onchange();
  assert.match(el('status').textContent, /2문항을 불러왔습니다/);
  assert.equal(el('q1v4').checked, true);
  assert.equal(el('q2v0').checked, true);
  assert.equal(el('note0').value, '메모 없음');
});
