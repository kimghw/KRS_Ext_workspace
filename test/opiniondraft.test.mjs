import test from 'node:test';
import assert from 'node:assert/strict';
import { buildZip } from '../src/zip.js';
import { structure, systemPrompt } from '../src/input.js';
import { tuneOf } from '../src/tasktune.js';
import { OPINION_GUIDANCE_LIMIT, OPINION_LIMITS, locationLimit, blankOpinion, draftOpinion, opinionBytes, sourcesOf, spreadNote, docTag, questionLabel } from '../src/opiniondraft.js';
import { areasOf } from '../src/opinioncriteria.js';
import { opinionJobs, prepareOpinion } from '../src/opinion.js';

const work = { id: 'w1', report: '[자문4] 본문 - 2차 실증시험 결과보고서', topic: '실측값 검토' };
const file = (src, path = '') => ({ src, path, name: path.split('/').pop() || src, tab: 'works', work: work.id });
const source = (name, raw, consult = 'works') => ({ name, consult, dataUrl: 'data:application/octet-stream;base64,' + Buffer.from(raw).toString('base64') });
const questions = (form) => form.areas.flatMap(([, rows]) => rows);

test('그룹을 편집한 문항의 공통·맞춤 표시는 현재 질문과 실제 문서 번호를 따른다', () => {
  const rows = areasOf('guide', true)[0][1];
  const form = { areas: [['추가', [['본문', '직접 추가한 항목인가?']]], ['지침', rows]] };
  assert.deepEqual(questionLabel(1, 1, '본문', form), { kind: '맞춤' });
  assert.deepEqual(questionLabel(1, 5, '본문', form), { kind: '공통' });
  assert.deepEqual(questionLabel(2, 4, '본문', form), { kind: '공통' });
  assert.deepEqual(questionLabel(2, 6, '본문', form), { kind: '맞춤' });
  assert.deepEqual(questionLabel(2, 1, '자문4-1·4-2 결론', form), { kind: '공통' });
  assert.deepEqual(questionLabel(2, 2, '자문4-2 결론', form), { kind: '맞춤', part: 2 });
  assert.equal(spreadNote(questions(form), [{ number: 1 }, { number: 2 }]), '');
});

function valid(form, count = 1) {
  assert.ok(form.title && form.title.length <= OPINION_LIMITS.title);
  assert.ok(form.scope && form.scope.length <= OPINION_LIMITS.scope);
  assert.equal(form.areas.length, 5);
  for (const [label, rows] of form.areas) {
    assert.ok(label && label.length <= OPINION_LIMITS.area);
    assert.equal(rows.length, 5);
    for (const [loc, q] of rows) {
      assert.ok(loc.trim() && loc.length <= locationLimit(count));
      assert.ok(q.endsWith('?') && q.length <= OPINION_LIMITS.question, q);
    }
  }
  assert.equal(new Set(questions(form).map(([, q]) => q)).size, 25);
}
const answer = () => ({
  kind: 'imo', scope: '표지·요약문·본문·부속서', score: 90,
  questions: Array.from({ length: 25 }, (_, i) => ({ location: '본문 ' + (i + 1) + '항', question: (i + 1) + '번째 조건이 표와 일치하는가?' })),
});
// 문서 둘 — 영역마다 첫 세 문항은 공통, 뒤 두 문항은 각 문서에 하나씩 배정한다.
const spread = (a) => ({ ...a, questions: a.questions.map((q, i) => ({ ...q, location: ['자문4-1·4-2', '자문4-1·4-2', '자문4-1·4-2', '자문4-1', '자문4-2'][i % 5] + ' ' + q.location })) });

test('기본 문항은 건마다 새로 만들며 공통 영역의 마지막 질문에 문서 유형을 반영한다', () => {
  const report = blankOpinion(work);
  assert.equal(report.title, '2차 실증시험 결과보고서');
  assert.equal(report.scope, work.topic);
  assert.equal(report.areas[4][0], '보고서의 구성 및 완성도');
  assert.match(report.areas[4][1][4][1], /시험 결과/);
  valid(report);
  report.areas[0][1][0][0] = '고침';
  for (const name of ['', '해상 가이드라인', 'IMO 정보문서 - SSE', 'SSE 15/INF.8', '기술보고서', '연구'.repeat(90)]) {
    const form = blankOpinion({ report: name });
    valid(form);
    assert.notEqual(form.areas[0][1][0][0], '고침');
    assert.equal(form.imo, /IMO|INF/.test(name));
    if (form.imo) assert.match(form.areas[4][1][4][1], /IMO/);
    if (name.includes('가이드라인')) assert.match(form.areas[4][1][4][1], /체크리스트.*활용/);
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
  assert.deepEqual(form.areas[2][1][0], ['자문4-1·4-2 본문 11항', areasOf('imo')[2][1][0][1]]);
  assert.deepEqual(form.areas[2][1][3], ['자문4-1 본문 14항', answer().questions[13].question]);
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
  assert.match(form.areas[4][1][4][1], /체크리스트.*활용/);
  assert.ok(questions(form).some(([loc]) => loc === '표 2-1'));
  assert.ok(questions(form).some(([loc]) => loc === '1.1'));
  assert.equal(questions(form)[2][1], areasOf('guide')[0][1][2][1]);
  valid(form);
});

test('보고서의 인쇄 쪽수로 표와 절을 찾고 쪽수가 없는 파일 순번은 검토 위치에 쓰지 않는다', async () => {
  const data = answer();
  data.questions[4].location = '표 6-7';
  data.questions[9].location = 'PDF 1·2쪽';
  data.questions[14].location = 'PDF 3쪽';
  data.questions[19].location = '6.4.1';
  const { form, generated, warning } = await draftOpinion({
    work, reportType: 'guide', files: [file('지침.pdf')], sources: [source('지침.pdf', '원문')],
    pdf: async () => ({ total: 3, pages: ['제6장 적용\n【표 6-7】 선박의 적용 기준과 선급 규정\n- 18 -',
      '6.4.1 화재 경보 수신\n선장에게 이상 발견 사실을 보고한다.\n- 19 -', '부록 A\n판정 기준과 현장 확인 방법'] }),
    ask: async () => ({ data }),
  });
  const rows = questions(form);
  assert.ok(generated, warning);
  assert.equal(rows[4][0], '18쪽 표 6-7');
  assert.equal(rows[9][0], '18·19쪽');
  assert.equal(rows[19][0], '19쪽 6.4.1');
  assert.match(warning, /15번/);
  assert.ok(rows.every(([loc]) => !/PDF|^3쪽/.test(loc)));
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
  const guidance = '용어 "선급"을 일관되게 사용\n' + '가'.repeat(OPINION_GUIDANCE_LIMIT);
  const { warning } = await draftOpinion({
    work, guidance, files: [file('a.txt'), file('b.txt')],
    sources: [source('a.txt', '머리' + '가'.repeat(80_000) + '중간' + '나'.repeat(80_000) + '결론'), source('b.txt', '별도 부록')],
    ask: async (input) => { body = input; return { data: answer() }; },
  });
  assert.ok(body.length <= tuneOf('consultOpinion').inputMax);
  assert.equal(JSON.parse(body.split('\n')[0]).guidance, guidance.slice(0, OPINION_GUIDANCE_LIMIT));
  assert.doesNotMatch(body.slice(body.indexOf('\n')), /용어 "선급"/);
  for (const text of ['머리', '중간', '결론', '별도 부록']) assert.ok(body.includes(text));
  assert.match(warning, /발췌/);
});

test('생성 요청은 카드 공통 지시와 해당 건의 지시만 각각 한도까지 담고, 원문과 결과물에 섞지 않는다', async () => {
  const guidance = '공통 메모'.repeat(500), local = '첫 건 메모'.repeat(500);
  const [first, second] = opinionJobs({
    works: [{ ...work, opinionGuidance: local }, { id: 'w2', report: '둘째 보고서', opinionGuidance: '둘째 건 메모' }],
    files: [file('a.txt'), { ...file('b.txt'), work: 'w2' }],
  });
  const sources = [source('a.txt', '가'.repeat(80_000)), source('b.txt', '둘째 보고서 내용')];
  const inputs = [];
  const ask = async input => { inputs.push(input); return { data: answer() }; };
  const result = await prepareOpinion(first, sources, { ask, guidance });
  await prepareOpinion(second, sources, { ask });
  await prepareOpinion(second, sources, { ask, guidance, workGuidance: '' });
  const shared = guidance.slice(0, OPINION_GUIDANCE_LIMIT).trim();
  assert.deepEqual(inputs.map(text => JSON.parse(text.split('\n')[0]).guidance), [
    '[공통 지시]\n' + shared + '\n\n[이 자문 건에만 적용할 지시]\n' + local.slice(0, OPINION_GUIDANCE_LIMIT).trim(),
    '[이 자문 건에만 적용할 지시]\n둘째 건 메모',
    shared,
  ]);
  for (const input of inputs) {
    assert.ok(input.length <= tuneOf('consultOpinion').inputMax);
    assert.doesNotMatch(input.slice(input.indexOf('\n')), /메모/);
  }
  assert.doesNotMatch(JSON.stringify(result), /메모|opinionGuidance/);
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
  assert.equal(questions(form)[2][1], areasOf('imo')[0][1][2][1]);
  assert.equal(questions(form)[24][1], data.questions[24].question);
});

test('새 맞춤 질문에서 규정과 표 번호를 빼되 검토 위치와 보고서에 맞는 평가 표현은 유지한다', async () => {
  const data = answer();
  data.questions[4] = { location: '표 1-5·표 1-9', question: '두 차종의 SP 980 제외 범위가 일관되게 정리되었는가?' };
  data.questions[9] = { location: '표 1-7·4.5', question: '제97조의 강제 요건과 권고가 구분되어 있는가?' };
  data.questions[14] = { location: '표 4-1', question: '현장에서 선적 가능 여부를 일관되게 판단할 수 있는가?' };
  data.questions[19] = { location: '4.2.6', question: '차량의 충전량이 50%를 넘으면 보고하도록 했는가?' };
  data.questions[24] = { location: '표 A-1·표 4-1', question: '점검표에 표 4-1의 기준이 반영되었는가?' };
  const { form, generated } = await draftOpinion({
    work, reportType: 'guide', files: [file('지침.txt')], sources: [source('지침.txt', '적용 범위와 예외')],
    ask: async () => structure('consultOpinion', data),
  });
  assert.ok(generated);
  const rows = questions(form);
  assert.deepEqual(rows[4], ['표 1-5·표 1-9', '지침의 적용 대상과 예외 사항을 명확하게 구분했는가?']);
  assert.deepEqual(rows[14], ['표 4-1', data.questions[14].question]);
  for (const n of [10, 20, 25]) assert.deepEqual(rows[n - 1], [data.questions[n - 1].location, areasOf('guide')[n / 5 - 1][1][4][1]]);
  assert.match(systemPrompt('consultOpinion'), /평가 기준 한 가지/);
  valid(form);
});

test('IMO 맞춤 문항의 축약 위치는 실제 요약표와 해당 항·절을 모두 찾은 경우에만 풀어 쓴다', async () => {
  const text = ['SUB-COMMITTEE ON TESTING', 'DOCUMENT FORMAT', 'Test results', 'Submitted by a Member State', 'SUMMARY',
    'Executive summary: | Findings', 'Strategic direction: | 7', 'Output: | 7', 'Action to be taken: | 8',
    'Related documents: | Earlier work', 'Background', '1\tSummary', '2\tData', '8\tAction', 'ANNEX', '1\tTerms', '2\tResults'].join('\n');
  const data = answer();
  data.questions[4].location = 'SUMMARY·8';
  data.questions[14].location = '1~2·부속서 1~2';
  data.questions[19].location = 'SUMMARY·11';
  const { form } = await draftOpinion({
    work, reportType: 'imo', files: [file('문서.txt')], sources: [source('문서.txt', text)],
    ask: async () => structure('consultOpinion', data),
  });
  assert.equal(questions(form)[4][0], '요약표·본문8항');
  assert.equal(questions(form)[14][0], '본문1~2항·부속서1~2절');
  assert.equal(questions(form)[19][0], 'SUMMARY·11');
});

test('자료를 읽어도 20개 공통 기준은 고정하고 맞춤 질문 5개만 실제 응답을 쓴다', async () => {
  for (const type of ['report', 'analysis', 'trend', 'guide', 'imo', 'other']) {
    const data = answer();
    const preset = questions(blankOpinion(work, type));
    const got = await draftOpinion({
      work, reportType: type, files: [file('문서.txt')], sources: [source('문서.txt', '원문 자료')],
      ask: async input => {
        const meta = JSON.parse(input.split('\n')[0]);
        assert.equal(meta.reportType, type);
        assert.deepEqual(meta.criteria, areasOf(type).flatMap(([title, rows]) =>
          rows.map(([cue, q], i) => i === 4 ? '[맞춤] ' + title + ' · ' + cue + ' (예시) ' + q : q)));
        return structure('consultOpinion', data);
      },
    });
    assert.ok(got.generated);
    assert.equal(got.reportType, type);
    assert.equal(got.form.imo, type === 'imo', '수동 선택이 응답의 분류보다 우선한다');
    const rows = questions(got.form);
    assert.deepEqual(rows.flatMap(([, q], i) => q === preset[i][1] ? [] : [i + 1]), [5, 10, 15, 20, 25]);
    assert.deepEqual(rows.map(([loc]) => loc), data.questions.map((r, i) => i >= 20 && i <= 23 ? '보고서 전체' : r.location));
    valid(got.form);
  }
});

test('새 분석·국제동향 유형의 자동 분류, 선택한 유형의 오프라인 기본 질문을 보존한다', async () => {
  for (const kind of ['analysis', 'trend']) {
    const args = { work, files: [file('문서.txt')], sources: [source('문서.txt', '본문')] };
    const got = await draftOpinion({ ...args, ask: async () => structure('consultOpinion', { ...answer(), kind }) });
    assert.equal(got.reportType, kind);
    assert.ok(got.generated);
    const offline = await draftOpinion({ ...args, reportType: kind });
    assert.deepEqual(offline.form, blankOpinion(work, kind));
    assert.equal(offline.reportType, kind);
  }
});

test('자문 4의 두 시험보고서는 각 평가 영역을 공통 3개와 문서별 1개씩으로 재작성한다', async () => {
  const names = ['[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf'];
  const files = names.map(name => file(name));
  const inputs = { files, no: 4, work: { ...work, report: '[자문4] 본문 - 2차 폭발 실증시험 결과보고서' } };
  const got = await draftOpinion({
    ...inputs, sources: names.map(n => source(n, '본문')),
    pdf: async () => ({ pages: ['배터리 충전 상태에 따른 시험 목적과 적용 범위를 제시한다. 시험 결과와 한계를 정리한다.'], total: 1 }),
  });
  assert.equal(got.reportType, 'report');
  assert.equal(got.generated, true);
  assert.deepEqual(got.form, blankOpinion(inputs.work, 'auto', inputs));
  assert.equal(got.form.title, '2차 폭발 실증시험 결과보고서 외 1건');
  assert.doesNotMatch(JSON.stringify(got.form.areas), /PDF|SOC|당량비|Fig\./);
  for (const [, rows] of got.form.areas) {
    assert.deepEqual(rows.map(([loc]) => sourcesOf(loc)), [[1, 2], [1, 2], [1, 2], [1], [2]]);
    assert.ok(rows.every(([loc]) => loc.endsWith('보고서 전체') || loc.includes('위치 확인')));
    assert.match(rows[3][1], /실증시험/);
    assert.match(rows[4][1], /충전 상태/);
  }
  assert.deepEqual(questions(got.form).flatMap(([loc], i) => loc.includes('보고서 전체') ? [i + 1] : []), [21, 22, 23, 24]);
  valid(got.form, 2);
});

test('두 시험보고서에 작성 지시가 있으면 전용 공통 기준을 유지하면서 맞춤 문항을 요청한다', async () => {
  const names = ['2차 폭발 실증시험 결과보고서.pdf', 'SOC별 안전성 시험분석 보고서(추가).pdf'];
  const input = {
    work, no: 4, files: names.map(name => file(name)), sources: names.map(n => source(n, '자료')),
    pdf: async () => ({ pages: ['배터리 충전 상태에 따른 시험 목적과 적용 범위를 제시한다. 시험 결과와 한계를 정리한다.'], total: 1 }),
    guidance: '목표와 결과의 연관성을 확인',
  };
  let meta;
  const result = await draftOpinion({ ...input, ask: async text => {
    meta = JSON.parse(text.split('\n')[0]);
    return structure('consultOpinion', spread(answer()));
  } });
  assert.equal(meta.guidance, input.guidance);
  assert.equal(meta.reportType, 'report');
  assert.equal(result.reportType, 'report');
  assert.equal(result.form.title, blankOpinion(work, 'auto', input).title);
  assert.match(meta.criteria[3], /실증시험/);
  assert.match(meta.criteria[4], /충전 상태/);
  assert.equal(questions(result.form)[2][1], meta.criteria[2]);
  assert.equal(questions(result.form)[3][1], answer().questions[3].question);
  const failed = await draftOpinion({ ...input, ask: async () => ({ fails: ['연결 실패'] }) });
  assert.equal(failed.generated, false);
  assert.match(failed.warning, /작성 지시를 적용하지 못/);
  assert.deepEqual(failed.form, blankOpinion(work, 'auto', input));
});

test('공통 평가에도 각 보고서의 실제 인쇄 번호를 따로 붙이고, 원문이 바뀌면 다시 찾는다', async () => {
  const names = ['2차 폭발 실증시험 결과보고서.pdf', 'SOC별 안전성 시험분석 보고서(추가).pdf'];
  const sources = names.map((n, i) => source(n, new Uint8Array([i + 1])));
  const pages = [
    ['1. 연구 개요\n2. 연구 목적\n다음은 연구의 목적과 필요성을 설명한다.\n- 6 -', '6.3 SOC별 시험 절차\n제시된 절차를 검토한다.\n- 27 -'],
    ['Ⅰ. 실증시험 시나리오\n처음 연구할 내용과 비교 대상을 정리하였다.\n- 2 -', 'Ⅰ. 실증시험 시나리오\n두 번째 연구 범위를 소개한다.\n- 41 -'],
  ];
  const prepare = async names => questions((await draftOpinion({
    work, no: 4, files: names.map(n => file(n)), sources,
    pdf: async bytes => ({ total: 2, pages: pages[bytes[0] - 1] }),
  })).form);
  const normal = await prepare(names);
  assert.equal(normal[0][0], '자문4-1 6쪽 연구 개요·자문4-2 2·41쪽 실증시험 시나리오');
  assert.equal(normal[1][0], '자문4-1 6쪽 연구 목적·자문4-2 2·41쪽 실증시험 시나리오');
  assert.equal(normal[8][0], '자문4-1 27쪽 6.3절');
  assert.equal(normal[20][0], '자문4-1·4-2 보고서 전체');
  const reversed = await prepare([...names].reverse());
  assert.equal(reversed[1][0], '자문4-1 2·41쪽 실증시험 시나리오·자문4-2 6쪽 연구 목적');
  assert.equal(reversed[9][0], '자문4-2 27쪽 6.3절');
  pages[0][0] = pages[0][0].replace('- 6 -', '- 80 -');
  assert.equal((await prepare(names))[1][0], '자문4-1 80쪽 연구 목적·자문4-2 2·41쪽');
  pages[0][0] = pages[0][0].replace('- 80 -', '');
  assert.match((await prepare(names))[1][0], /자문4-1 위치 확인/);

  pages[0] = ['Table of Contents\n1. 연구 개요 ........... 6\n- 2 -',
    'Fig. 6 Explosion Test Flow Chart.\n- 19 -', 'Table 16 Overpressure results\n- 39 -'];
  pages[1] = ['목 차\nⅠ. 실증시험 시나리오 ······· 2\n- 1 -',
    'Table 1 배터리팩 화재구현 시스템 상세 제원\n- 5 -', '목 차\nⅠ. 실증시험 시나리오 ······· 41\n- 40 -'];
  const focus = await prepare(names);
  assert.equal(focus[20][0], '보고서 전체\n참고 자문4-1 2쪽 목차·자문4-2 1·40쪽 목차');
  assert.equal(focus[21][0], '자문4-1·4-2 보고서 전체', '검증하지 못한 쪽을 임의로 지정하지 않는다');
  assert.equal(focus[22][0], '보고서 전체\n참고 자문4-1 39쪽 표16·자문4-2 5쪽 표1');
  assert.equal(focus[23][0], '보고서 전체\n참고 자문4-1 19쪽 그림 6/39쪽 표 16');
  assert.ok(focus.every(([where]) => where.length <= locationLimit(2)));
  const flipped = await prepare([...names].reverse());
  assert.equal(flipped[22][0], '보고서 전체\n참고 자문4-1 5쪽 표1·자문4-2 39쪽 표16');
  assert.equal(flipped[24][0], '보고서 전체\n참고 자문4-2 19쪽 그림 6/39쪽 표 16');
});

test('두 보고서는 공통 15문항과 각 5문항, 세 개 이상은 공통 5문항과 나머지를 균등 배분한다', async () => {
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
  assert.equal(spreadNote(rows((i) => ['자료1·2 결론', '자료1·2 1장', '자료1·2 2장', '자료1 1장', '자료2 2장'][i % 5]), two), '');
  assert.match(spreadNote(rows((i) => (i < 20 ? '자료1 1장' : '자료2 1장')), two), /공통 0 · 자료1 20 · 자료2 5입니다 — 지침\(공통 15 · 문서마다 5\)/);
  const tagged = [{ number: 1, tag: '자문4-1' }, { number: 2, tag: '자문4-2' }];
  assert.equal(spreadNote(rows((i) => ['자문4-1·4-2 결론', '자문4-1·4-2 1장', '자문4-1·4-2 2장', '자문4-1 1장', '자문4-2 2장'][i % 5]), tagged), '');
  assert.match(spreadNote(rows((i) => (i < 20 ? '자문4-1 1장' : '자문4-2 1장')), tagged), /^문서별 문항이 공통 0 · 자문4-1 20 · 자문4-2 5입니다/);
  assert.equal(spreadNote(rows(() => '본문'), [{ number: 1 }]), '', '자료 하나는 배분을 보지 않는다');
  // 셋이면 20 을 7 · 7 · 6 으로.
  const three = [{ number: 1 }, { number: 2 }, { number: 3 }];
  const seq = ['공통', ...Array(7).fill('자료1'), ...Array(7).fill('자료2'), ...Array(6).fill('자료3'), '공통', '공통', '공통', '공통'];
  assert.equal(spreadNote(rows((i) => seq[i] + ' 1장'), three), '');
  // 21~24번은 지정된 문서 전체를 쓰고, 다른 문항에 이름표가 빠진 사실은 계속 알린다.
  const { form, warning } = await draftOpinion({
    work, no: 2, files: [file('a.txt'), file('b.txt')], sources: [source('a.txt', '첫 보고서'), source('b.txt', '둘째 보고서')],
    ask: async () => structure('consultOpinion', answer()),
  });
  assert.deepEqual(form.areas[4][1].map(r => r[0]), [
    '자문2-1·2-2 보고서 전체', '자문2-1·2-2 보고서 전체', '자문2-1·2-2 보고서 전체', '자문2-1 보고서 전체', '본문 25항',
  ]);
  assert.match(warning, /문서별 문항이 공통 24 · 자문2-1 1 · 자문2-2 0/);
});
