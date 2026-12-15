import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZip } from '../src/zip.js';
import { structure, systemPrompt } from '../src/input.js';
import { tuneOf } from '../src/tasktune.js';
import { OPINION_LIMITS, blankOpinion, draftOpinion, opinionBytes, sourcesOf, spreadNote, docTag } from '../src/opiniondraft.js';

const work = { id: 'w1', report: '[자문4] 본문 - 2차 실증시험 결과보고서', topic: '실측값 검토' };
const file = (src, path = '') => ({ src, path, name: path.split('/').pop() || src, tab: 'works', work: work.id });
const source = (name, raw, consult = 'works') => ({ name, consult, dataUrl: 'data:application/octet-stream;base64,' + Buffer.from(raw).toString('base64') });
const questions = (form) => form.areas.flatMap(([, rows]) => rows);
function valid(form) {
  assert.ok(form.title && form.title.length <= OPINION_LIMITS.title);
  assert.ok(form.scope && form.scope.length <= OPINION_LIMITS.scope);
  assert.equal(form.areas.length, 5);
  for (const [label, rows] of form.areas) {
    assert.ok(label && label.length <= OPINION_LIMITS.area);
    assert.equal(rows.length, 5);
    for (const [loc, q] of rows) {
      assert.ok(loc.trim() && loc.length <= OPINION_LIMITS.location);
      assert.ok(q.endsWith('?') && q.length <= OPINION_LIMITS.question, q);
    }
  }
  assert.equal(new Set(questions(form).map(([, q]) => q)).size, 25);
}
const answer = () => ({
  kind: 'imo', scope: '표지·요약문·본문·부속서', score: 90,
  questions: Array.from({ length: 25 }, (_, i) => ({ location: '본문 ' + (i + 1) + '항', question: (i + 1) + '번째 조건이 표와 일치하는가?' })),
});
// 문서 둘 — 영역마다 첫 문항은 공통, 둘째·셋째는 자문4-1, 넷째·다섯째는 자문4-2(지침 2026-12-15 "공통 5개 정도 하고 각기10개씩", 이름표는 같은 날 "자문4-1, … 자문4-2").
const spread = (a) => ({ ...a, questions: a.questions.map((q, i) => ({ ...q, location: ['자문4-1·4-2', '자문4-1', '자문4-1', '자문4-2', '자문4-2'][i % 5] + ' ' + q.location })) });

test('기본 문항은 건마다 새로 만들며 문서 종류에 맞는 다섯 영역을 쓴다', () => {
  const report = blankOpinion(work);
  assert.equal(report.title, '2차 실증시험 결과보고서');
  assert.equal(report.scope, work.topic);
  assert.match(report.areas[4][0], /시험 결과/);
  valid(report);
  report.areas[0][1][0][0] = '고침';
  for (const name of ['', '해상 가이드라인', 'IMO 정보문서 - SSE', 'SSE 15/INF.8', '기술보고서', '연구'.repeat(90)]) {
    const form = blankOpinion({ report: name });
    valid(form);
    assert.notEqual(form.areas[0][1][0][0], '고침');
    assert.equal(form.imo, /IMO|INF/.test(name));
    if (form.imo) assert.match(form.areas[4][0], /산업계/);
    if (name.includes('가이드라인')) assert.match(form.areas[4][0], /현장/);
  }
});

test('정해진 원본과 ZIP 안의 정확한 경로만 읽고, 명단·양식·다른 건을 보내지 않는다', async () => {
  const docx = buildZip([{ name: 'word/document.xml', data: '<w:document><w:body><w:p><w:r><w:t>영문안의 Abstract</w:t></w:r></w:p></w:body></w:document>' }]);
  const zip = buildZip([
    { name: 'A/검토.docx', data: docx }, { name: 'B/검토.docx', data: '오래된 문서' },
    { name: '답변.txt', data: '자문위원의 서명' }, { name: '타건.txt', data: '다른 보고서' },
  ]);
  const sources = [
    source('본문.zip', zip), source('본문.txt', '위원 연락처', 'experts'),
    source('본문.txt', '발견한 오차의 범위'), source('명단.txt', '개인정보', 'experts'),
  ];
  const files = [file('본문.zip', 'A/검토.docx'), file('본문.txt'), { ...file('본문.zip', '답변.txt'), work: '' },
    { ...file('본문.zip', '타건.txt'), work: 'w2' }, { ...file('명단.txt'), tab: 'experts' }];
  assert.deepEqual(await opinionBytes(files[0], sources), docx);
  await assert.rejects(opinionBytes(files.at(-1), sources), /원본/);
  await assert.rejects(opinionBytes(file('본문.zip', '검토.docx'), sources), /파일이 없/);
  let seen;
  const { form, warning } = await draftOpinion({ work, no: 4, files, sources, ask: async (input, views) => {
    seen = { input, views };
    return structure('consultOpinion', spread(answer()));
  } });
  assert.deepEqual(seen.views, []);
  assert.match(seen.input, /실측값 검토\n문서 이름표 자문4-1 · 자문4-2\n\n\[자문4-1\] 검토\.docx\n영문안의 Abstract\n\n\[자문4-2\] 본문\.txt\n발견한 오차의 범위/);
  assert.doesNotMatch(seen.input, /개인정보|위원 연락처|오래된 문서|서명|다른 보고서/);
  assert.match(systemPrompt('consultOpinion'), /25문항/);
  assert.equal(warning, '');
  assert.equal(form.imo, true);
  assert.equal(form.score, undefined);
  assert.deepEqual(form.areas[2][1][0], ['자문4-1·4-2 본문 11항', '11번째 조건이 표와 일치하는가?']);
  assert.deepEqual(form.areas[2][1][3], ['자문4-2 본문 14항', '14번째 조건이 표와 일치하는가?']);
  valid(form);
});

test('10MB가 넘는 PDF도 글자 층을 모든 쪽에서 읽고 파일은 보내지 않는다', async () => {
  const bytes = new Uint8Array(10 * 1024 * 1024 + 1);
  let sent;
  const { form, warning } = await draftOpinion({
    work: { ...work, report: '선적 전 점검', topic: '' }, files: [file('원문.pdf')], sources: [source('원문.pdf', bytes)],
    pdf: async (b) => {
      assert.equal(b.length, bytes.length);
      return { pages: ['가이드라인\n제1장 총칙\n1.1 적용 범위\n선적 단계의 역할과 점검을 설명한다.', ...Array(6).fill('안전 관련 내용'),
        '제2장 계획\n【표 2-1】 점검 방법\n부록 A 검사표'], total: 8 };
    },
    ask: async (input, views) => { sent = { input, views }; return { fails: ['연결 실패'] }; },
  });
  assert.match(sent.input, /\[PDF 8쪽\][\s\S]+점검 방법/);
  assert.deepEqual(sent.views, []);
  assert.match(warning, /기본 문항.*연결 실패/);
  assert.equal(form.scope, '제1~2장 및 부록 A');
  assert.match(form.areas[4][0], /현장/);
  assert.ok(questions(form).some(([loc]) => loc === '표 2-1'));
  assert.ok(questions(form).some(([, q]) => q.includes('적용 범위')));
  valid(form);
});

test('글자 층 없는 PDF는 골라 담은 원본만 첨부한다', async () => {
  const pdf = new Uint8Array([37, 80, 68, 70, 45]);
  const sources = [source('모음.zip', buildZip([{ name: '스캔.pdf', data: pdf }]))];
  let sent;
  const { form } = await draftOpinion({
    work, files: [file('모음.zip', '스캔.pdf')], sources, pdf: async () => ({ pages: [''], total: 1 }),
    ask: async (input, views) => { sent = views; return { data: answer() }; },
  });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].dataUrl, 'data:application/pdf;base64,' + Buffer.from(pdf).toString('base64'));
  valid(form);
});

test('긴 문서는 앞·중간·끝을 남기고 병합된 짧은 문서도 읽는다', async () => {
  let body;
  const { warning } = await draftOpinion({
    work, files: [file('a.txt'), file('b.txt')],
    sources: [source('a.txt', '머리' + '가'.repeat(80_000) + '중간' + '나'.repeat(80_000) + '결론'), source('b.txt', '별도 부록')],
    ask: async (input) => { body = input; return { data: answer() }; },
  });
  assert.ok(body.length <= tuneOf('consultOpinion').inputMax);
  for (const text of ['머리', '중간', '결론', '별도 부록']) assert.ok(body.includes(text));
  assert.match(warning, /발췌/);
});

test('문서 누락·문항 수 오류는 경고하고 고칠 수 있는 기본 문항을 돌려준다', async () => {
  const files = [file('없음.docx')];
  const missing = await draftOpinion({ work, files, ask: () => assert.fail('보낼 문서 없음') });
  valid(missing.form);
  assert.match(missing.warning, /원본/);
  const tooFew = answer();
  tooFew.questions.pop();
  const { form, warning } = await draftOpinion({
    work, files: [file('자료.txt')], sources: [source('자료.txt', '1.1 목적\n2.2 결과 비교')], ask: async () => ({ data: tooFew }),
  });
  valid(form);
  assert.equal(form.imo, false);
  assert.match(warning, /기본 문항.*25개/);
  assert.ok(questions(form).some(([loc]) => loc === '2.2'));
});

test('25문항 중 서술문·중복·잘린 질문만 번호를 알리고 바꾼다', async () => {
  const data = answer();
  data.questions[0].question = '서술문입니다.';
  data.questions[3] = data.questions[2];
  data.questions[5].question = '너무 길어서 '.repeat(10) + '잘리는가?';
  const { form, warning } = await draftOpinion({
    work, files: [file('자료.txt')], sources: [source('자료.txt', 'SUMMARY')], ask: async () => structure('consultOpinion', data),
  });
  valid(form);
  assert.equal(form.imo, true);
  assert.match(warning, /1·4·6번은 기본 문항/);
  assert.equal(questions(form)[2][1], data.questions[2].question);
  assert.equal(questions(form)[24][1], data.questions[24].question);
});

test('문서가 둘 이상이면 공통 5 · 나머지는 문서마다 고르게 — 어긋나면 알린다. 이름표는 자문4-1 · 자문4-2(예전 자료1 · 자료2 도 읽는다)', async () => {
  assert.deepEqual([docTag(4, 1, 2), docTag(4, 2, 2), docTag(4, 1, 1), docTag(0, 2, 2)], ['자문4-1', '자문4-2', '자문4', '자료2']);
  assert.deepEqual(sourcesOf('자문4-1 Table 10·6.4'), [1]);
  assert.deepEqual(sourcesOf('자문4-1·4-2 결론'), [1, 2]);
  assert.deepEqual(sourcesOf('자문4-1·2 결론'), [1, 2]);
  assert.deepEqual(sourcesOf('자문4-1 6.4·자문4-2 Ⅳ'), [1, 2]);
  assert.deepEqual(sourcesOf('자문12-3 표 2-1'), [3]);
  assert.deepEqual(sourcesOf('자료1 Table 10·6.4'), [1]);
  assert.deepEqual(sourcesOf('자료1 5·6장'), [1]);
  assert.deepEqual(sourcesOf('자료1·2 결론'), [1, 2]);
  assert.deepEqual(sourcesOf('자료1 6.4·자료2 Ⅳ'), [1, 2]);
  assert.deepEqual(sourcesOf('본문 3항'), []);
  const two = [{ number: 1 }, { number: 2 }];
  const rows = (pick) => Array.from({ length: 25 }, (_, i) => [pick(i), '질문인가?']);
  assert.equal(spreadNote(rows((i) => ['자료1·2 결론', '자료1 1장', '자료1 2장', '자료2 1장', '자료2 2장'][i % 5]), two), '');
  assert.match(spreadNote(rows((i) => (i < 20 ? '자료1 1장' : '자료2 1장')), two), /공통 0 · 자료1 20 · 자료2 5입니다 — 지침\(공통 5 · 문서마다 10\)/);
  const tagged = [{ number: 1, tag: '자문4-1' }, { number: 2, tag: '자문4-2' }];
  assert.equal(spreadNote(rows((i) => ['자문4-1·4-2 결론', '자문4-1 1장', '자문4-1 2장', '자문4-2 1장', '자문4-2 2장'][i % 5]), tagged), '');
  assert.match(spreadNote(rows((i) => (i < 20 ? '자문4-1 1장' : '자문4-2 1장')), tagged), /^문서별 문항이 공통 0 · 자문4-1 20 · 자문4-2 5입니다/);
  assert.equal(spreadNote(rows(() => '본문'), [{ number: 1 }]), '', '자료 하나는 배분을 보지 않는다');
  // 셋이면 20 을 7 · 7 · 6 으로.
  const three = [{ number: 1 }, { number: 2 }, { number: 3 }];
  const seq = ['공통', ...Array(7).fill('자료1'), ...Array(7).fill('자료2'), ...Array(6).fill('자료3'), '공통', '공통', '공통', '공통'];
  assert.equal(spreadNote(rows((i) => seq[i] + ' 1장'), three), '');
  // 받은 답 그대로 — 자료 둘인데 자료 번호가 없으면 경고에 든다.
  const { warning } = await draftOpinion({
    work, no: 2, files: [file('a.txt'), file('b.txt')], sources: [source('a.txt', '첫 보고서'), source('b.txt', '둘째 보고서')],
    ask: async () => structure('consultOpinion', answer()),
  });
  assert.match(warning, /문서별 문항이 공통 25 · 자문2-1 0 · 자문2-2 0/);
});
