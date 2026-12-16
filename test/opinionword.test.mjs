import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { JSDOM } from 'jsdom';
import { unzipEntries } from '../src/officetext.js';
import { prepareOpinion } from '../src/opinion.js';
import { loadWordBase, opinionWord } from '../src/opinionword.js';

const form = {
  title: '설계 <기준> & 검토', scope: '본문·부록', imo: false,
  areas: Array.from({ length: 5 }, (_, k) => ['평가 영역 ' + k, Array.from({ length: 5 }, (_, i) =>
    ['제' + k + '장 표 ' + i, (5 * k + i + 1) + '. A & B < 3인 경우를 구분했는가?'])]),
};
const base = JSON.parse(await readFile(new URL('../recipes/gongmun/research-form/forms/research_task/purposes/consult/opinion/word.json', import.meta.url), 'utf8'));
const all = (el, tag) => [...el.getElementsByTagName('w:' + tag)];
const text = (el) => all(el, 't').map(t => t.textContent).join('');

async function generate(input, n, answers) {
  const blob = await opinionWord(base, input, n, answers);
  assert.equal(blob.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const files = await unzipEntries(new Uint8Array(await blob.arrayBuffer()));
  const xml = (name) => new TextDecoder().decode(files.get(name));
  const doc = new JSDOM(xml('word/document.xml'), { contentType: 'application/xml' }).window.document;
  const tables = all(doc, 'tbl');
  const cell = (t, r, c) => all(all(tables[t], 'tr')[r], 'tc')[c];
  const checked = all(doc, 'sdt').filter(cc => cc.getElementsByTagName('w14:checked')[0].getAttribute('w14:val') === '1');
  const marks = checked.map(cc => all(cc, 'tag')[0].getAttribute('w:val'));
  assert.ok(checked.every(cc => text(cc) === '☑'));
  assert.equal(tables.length, input.areas.length + 4);
  const standard = input.areas.length === 5 && input.areas.every(([, items]) => items.length === 5);
  assert.equal(all(doc, 'pageBreakBefore').length, standard ? 2 : 0);
  assert.equal(all(doc, 'pgSz')[0].getAttribute('w:w'), '11906');
  return { blob, files, xml, doc, cell, marks, tables };
}

test('배포용 DOCX는 자문 번호와 25문항을 반영하고 0~4점 선택 칸 및 답변 칸을 비워 둔다', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => new Response(await readFile(url)));
  assert.deepEqual(await loadWordBase(), base);
  const { files, xml, doc, cell, marks, tables } = await generate(form, 12);
  assert.equal(all(doc, 'sdt').length, 125);
  assert.equal(all(doc, 'tag')[0].getAttribute('w:val'), 'Part12_Q01_0');
  assert.equal(all(doc, 'tag').at(-1).getAttribute('w:val'), 'Part12_Q25_4');
  assert.deepEqual(marks, []);
  assert.match(xml('word/header1.xml'), /\[자문12\]\s+자문의견서/);
  assert.match(xml('word/footer1.xml'), /NUMPAGES/);
  assert.match(xml('docProps/core.xml'), /설계 &lt;기준&gt; &amp; 검토/);
  assert.doesNotMatch(xml('word/document.xml'), /\{\{|선적 전|IMO|배터리/);
  assert.equal(files.has('word/media/image1.png'), false);
  // 검토 위치는 표의 열이 아니라 그 문항에 단 메모다(2026-12-15 "검토위치는 docx 에서 메모로").
  const notes = new JSDOM(xml('word/comments.xml'), { contentType: 'application/xml' }).window.document;
  const memo = new Map(all(notes, 'comment').map(c => [c.getAttribute('w:id'), c]));
  assert.equal(memo.size, 25);
  assert.match(xml('[Content_Types].xml'), /PartName="\/word\/comments\.xml"/);
  assert.match(xml('word/_rels/document.xml.rels'), /Target="comments\.xml"/);
  assert.doesNotMatch(xml('word/document.xml'), />검토 위치</);
  for (const [k, [label, questions]] of form.areas.entries()) {
    assert.ok(text(cell(6, k + 1, 0)).includes(label));
    assert.equal(all(all(tables[k + 1], 'tr')[0], 'tc').length, 7);
    for (const [j, [where, question]] of questions.entries()) {
      const ask = cell(k + 1, j + 1, 1);
      assert.equal(all(all(tables[k + 1], 'tr')[j + 1], 'tc').length, 7);
      assert.equal(text(ask), question);
      assert.equal(all(ask, 'gridSpan')[0].getAttribute('w:val'), '2');
      const id = all(ask, 'commentRangeStart')[0].getAttribute('w:id');
      assert.equal(all(ask, 'commentReference')[0].getAttribute('w:id'), id);
      assert.equal(memo.get(id).getAttribute('w:author'), '검토 위치');
      assert.equal(text(memo.get(id)), where);
    }
    assert.equal(text(cell(k + 1, 6, 1)), '');
  }
  assert.equal(text(cell(7, 0, 0)), '');
  assert.equal(text(cell(8, 0, 3)), '');
});

test('IMO가 첫 건이어도 제출 판단을 따로 저장하고 0점과 미응답, 줄바꿈, 서명 이미지를 구분한다', async () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const title = '해상 물류 분야의 국제기준 관련 개정 검토 자료와 여러 회기의 논의에 관한 정보문서';
  const { xml, doc, files, marks, cell } = await generate({ ...form, imo: true, title }, 1, {
    scores: [4, 3, 2, 4, 3, 0, null], name: '검토자', affiliation: '소속', date: '2026-12-14',
    decision: '재검토 필요', notes: ['<근거>\n수정안'], overall: 'A & B {{number}}', ink: 'data:image/png;base64,' + png,
  });
  assert.equal(all(doc, 'sdt').length, 128);
  assert.ok(text(doc).includes(title));
  assert.deepEqual(marks, ['Part1_Q01_4', 'Part1_Q02_3', 'Part1_Q03_2', 'Part1_Q04_4', 'Part1_Q05_3', 'Part1_Q06_0', 'INFDecision_2']);
  assert.equal(text(cell(6, 1, 3)), '16점');
  assert.equal(text(cell(6, 2, 3)), '0*점');
  assert.equal(text(cell(6, 6, 3)), '16*점');
  assert.equal(text(cell(1, 6, 1)), '<근거>수정안');
  assert.equal(all(cell(1, 6, 1), 'br').length, 1);
  assert.equal(text(cell(7, 0, 0)), 'A & B {{number}}');
  assert.equal(text(cell(0, 0, 3)), '검토자');
  assert.equal(text(cell(8, 0, 1)), '검토자');
  assert.equal(all(cell(8, 0, 3), 'drawing').length, 1);
  assert.match(xml('word/_rels/document.xml.rels'), /Target="media\/image1.png"/);
  assert.equal(Buffer.from(files.get('word/media/image1.png')).toString('base64'), png);
});

test('웹에서 응답한 일반 양식도 총점 100점을 기록하고 서명을 다른 건에서 복사하지 않는다', async () => {
  const { marks, cell, files } = await generate(form, 3, { scores: Array(25).fill(4), signature: '본인 서명' });
  assert.equal(marks.length, 25);
  assert.equal(text(cell(6, 6, 3)), '100점');
  assert.equal(text(cell(8, 0, 3)), '본인 서명');
  assert.equal(files.has('word/media/image1.png'), false);
});

test('영역과 문항 수를 바꾼 DOCX는 영역별 배점·의견과 환산 총점을 담고 문항과 위치만 다시 불러온다', async () => {
  const input = {
    ...form, imo: true, customized: true, title: 'IMO 정보문서',
    areas: [1, 2, 1, 1, 1, 1].map((n, i) => ['제' + (i + 1) + '장 분석', Array.from({ length: n }, (_, j) =>
      ['제' + (i + 1) + '장\n표 ' + (j + 1), '표 ' + (j + 1) + '의 A & B가 일치하는가?'])]),
  };
  const { blob, doc, marks, cell } = await generate(input, 2, {
    scores: [4, 0, 2, 2, 1, 3, 4], notes: ['첫째', '둘째', '', '', '', '마지막'], decision: '원안 제출',
  });
  assert.equal(text(cell(2, 3, 1)), '둘째');
  assert.equal(text(cell(6, 2, 1)), '마지막');
  assert.equal(text(cell(7, 2, 1)), '02~03');
  assert.equal(text(cell(7, 2, 2)), '8점');
  assert.equal(text(cell(7, 2, 3)), '2점');
  assert.equal(text(cell(7, 6, 0)), '바.  제6장 분석');
  assert.equal(text(cell(7, 7, 3)), '57.1점');
  assert.match(text(doc), /7 \/ 7문항/);
  assert.doesNotMatch(text(doc), /영역당 20점|25문항|11~20번/);
  assert.deepEqual(marks, ['Part2_Q01_4', 'Part2_Q02_0', 'Part2_Q03_2', 'Part2_Q04_2', 'Part2_Q05_1', 'Part2_Q06_3', 'Part2_Q07_4', 'INFDecision_0']);
  const name = '[자문2] 자문의견서 - IMO 정보문서.docx';
  const job = { work: { report: input.title }, files: [{}], word: { src: name } };
  const sources = [{ consult: 'works', name, dataUrl: 'data:' + blob.type + ';base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64') }];
  const result = await prepareOpinion(job, sources, { Parser: new JSDOM('').window.DOMParser });
  assert.equal(result.origin, 'Word 양식');
  assert.deepEqual(result.form, input);
});

test('한 영역의 100번째 문항까지 선택 칸의 번호와 식별자가 고유하며 미응답은 별표로 표시한다', async () => {
  const areas = [['기술 검토', Array.from({ length: 100 }, (_, j) => ['본문', (j + 1) + '번 항목이 적절한가?'])]];
  const scores = Array(100).fill(null);
  scores[99] = 4;
  const { doc, cell, marks } = await generate({ ...form, areas }, 1, { scores });
  assert.equal(new Set(all(doc, 'id').map(node => node.getAttribute('w:val'))).size, 500);
  assert.deepEqual(marks, ['Part1_Q100_4']);
  assert.equal(text(cell(1, 100, 0)), '100');
  assert.equal(text(cell(2, 1, 2)), '400점');
  assert.equal(text(cell(2, 1, 3)), '4*점');
  assert.equal(text(cell(2, 2, 3)), '1*점');
});
