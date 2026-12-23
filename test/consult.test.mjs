// 자문위원 탭 · 자문 파일 탭(2026-12-14 사용자 지정: "여기에 자문위원을 넣는 탭 하고 자문 파일을 올려 놓는 탭 이 있어야 할거 같아 그리고 각각 zip 이나 파일을 올려 놓으면
// 파일을 보여주고,,, 어떤 파일에 대한 자문인지.. 병합해서 한건으로 할건지 비용은 얼마로 할건지.. 넣고 자문위원도 복사해서 붙여 넣거나 파일을 추출하면 정보를 추출해서 넣고
// 어떤 자문을 할건지 선택할 수 있게 하면 됨.") — 원본 모형과 자문 건 표 짓기(src/consult.js), ZIP 안 파일 목록과 한글 이름(src/officetext.js zipList),
// 두 탭의 화면(gmconsultbox.js — jsdom). 패널에 잇는 것(탭·자문 내역 표·메일·공문)은 test/wiring.test.mjs 의 자문 블록이 본다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import {
  blankConsult, normalizeConsult, addFiles, removeSource, setFileWork, mergeAll, splitAll, addWork, removeWork, setWork, addExpert, removeExpert, setExpert,
  toggleExpertWork, toggleWorkForAll, absorb, consultFromCases, casesFrom, consultStats, peopleFromText, looksLikeForm, junkEntry, stem, baseName, reportName, mailAssignments, mailAttachmentList,
  bodyPart, partName, partRenames, addExpertsWork, mailFilesOf,
} from '../src/consult.js';
import { casesOf, consultAuto } from '../src/gongmun.js';
import { composeMail, mailBody } from '../src/gmmail.js';
import { zipList, unzipEntries } from '../src/officetext.js';
import { buildZip, readZip } from '../src/zip.js';
import { createConsultBox, CONSULT_KINDS, SRC_LIMIT } from '../gmconsultbox.js';

const ZIP_ROWS = [
  { src: '자문자료.zip', path: '보고서/화재 위험성 평가 보고서.pdf', size: 300 },
  { src: '자문자료.zip', path: '보고서/소화 설비 검토 보고서.pdf', size: 200 },
  { src: '자문자료.zip', path: '자문 의견서 작성양식.hwp', size: 50 },
];
const withZip = () => { const m = blankConsult(); addFiles(m, 'works', ZIP_ROWS); return m; };

test('메일 첨부파일 목록은 검토 문서·의견서 양식·지급 서류·참고자료 순으로, 같은 종류는 첨부 순으로 적는다', () => {
  const files = [
    { name: '자문비_지급서류_및_전문가_이력서.docx', fixed: true, path: 'files/서류.docx' },
    { name: '안내문.pdf' }, { name: '작성양식.hwp' }, { name: '검토의견서.docx' },
    { name: 'C:\\자료\\위험성 평가.pdf', dataUrl: 'data:application/pdf;base64,AA==' }, { name: '설계서.pdf' },
  ];
  assert.equal(mailAttachmentList(files), [
    '[첨부파일 목록]',
    '1) 자문대상1 — 위험성 평가.pdf',
    '2) 자문대상2 — 설계서.pdf',
    '3) 자문의견서 양식1 — 작성양식.hwp',
    '4) 자문의견서 양식2 — 검토의견서.docx',
    '5) 자문료 지급 서류 — 자문비_지급서류_및_전문가_이력서.docx',
    '6) 기타 참고자료 — 안내문.pdf',
  ].join('\n'));
});

test('메일의 자문대상과 자문의견서 양식은 순서가 달라도 같은 자문 번호를 쓴다', () => {
  const model = blankConsult();
  const extras = ['설계.pdf', '평가.docx', '평가 의견서.docx', '설계 의견서.docx'].map(name => ({ name }));
  const [a, b, formB, formA] = addFiles(model, 'works', extras.map(f => ({ src: f.name })));
  formA.opinionFor = a.work;
  formB.opinionFor = b.work;
  const before = structuredClone({ model, extras });
  const body = '안녕하세요.\n[첨부파일 목록]\n1) 검토 대상 문서 — 이전.pdf\n2) 자문의견서 양식 — 이전.docx\n직접 쓴 안내';
  const mail = composeMail('consult', { subject: '설계와 평가' }, { consult: model, extras, edits: { body } });
  const expected = [
    '1) 자문대상1 — 설계.pdf', '2) 자문대상2 — 평가.docx',
    '3) 자문의견서 양식2 — 평가 의견서.docx', '4) 자문의견서 양식1 — 설계 의견서.docx',
  ];
  assert.deepEqual(mail.attachmentList.split('\n').slice(1, 5), expected);
  assert.ok(mail.body.includes(expected.join('\n')));
  const preview = mailBody(mail.body, '<table></table>', 'html', mail.attachmentList).body;
  assert.ok(preview.includes(expected.join('<br>')));
  assert.match(preview, /직접 쓴 안내/);
  assert.doesNotMatch(preview, /검토 대상 문서|이전\./);
  assert.deepEqual({ model, extras }, before);
  assert.equal(mailAttachmentList(extras.slice(1, 3), model),
    '[첨부파일 목록]\n1) 자문대상2 — 평가.docx\n2) 자문의견서 양식2 — 평가 의견서.docx');
  addFiles(model, 'works', [{ src: '부록.pdf' }], a.work);
  assert.equal(mailAttachmentList([extras[0], { name: '부록.pdf' }, extras[3]], model),
    '[첨부파일 목록]\n1) 자문대상1-1 — 설계.pdf\n2) 자문대상1-2 — 부록.pdf\n3) 자문의견서 양식1 — 설계 의견서.docx');
});

test('혼합 ZIP은 한 번만 적고 병합 전 파일 수로 구분한다. 메일 첨부에서 뺀 파일이나 자문위원 정보는 표시하지 않는다', () => {
  const m = withZip();
  mergeAll(m);
  addFiles(m, 'works', [{ src: '제외한 보고서.pdf' }, { src: '자문자료.zip', path: '참고/안내문.pdf' }]);
  addFiles(m, 'experts', [{ src: '명단.xlsx' }]);
  addExpert(m, { name: '홍길동', email: 'hong@example.org' });
  setWork(m, m.works[0].id, { fee: 200000 });
  const files = [{ name: '명단.xlsx' }, { name: '[자문1] 자문의견서 - 평가.docx' }, { name: '자문자료.zip' }, { name: '자문자료.zip' }];
  assert.equal(mailAttachmentList(files, m), [
    '[첨부파일 목록]',
    '1) 자문자료.zip',
    '   자문대상 2개 · 자문의견서 양식 1개 · 기타 참고자료 1개',
    '2) 자문의견서 양식1 — [자문1] 자문의견서 - 평가.docx',
    '3) 기타 참고자료 — 명단.xlsx',
  ].join('\n'));
  assert.equal(mailAttachmentList([], m), '');
  assert.equal(mailAttachmentList([{ name: '미확인.zip' }], m), '[첨부파일 목록]\n1) 미확인.zip');
});

test('메일 배정표는 문건이 있는 사람만 묶고, 동명이인·중복 배정·자문 내역만 있는 건을 구별한다', () => {
  const one = { name: '홍길동', email: 'a@b.co', org: '한국대', report: '[자문1] 본문 - 문건A.pdf', topic: '검토', fee: 200000 };
  assert.deepEqual(mailAssignments([
    one, { ...one, org: '부산대', email: 'b@b.co', report: '문건B' },
    { ...one, email: 'A@B.co' }, { ...one, report: '', topic: '문건C' },
    { name: '미배정' }, { report: '담당자 없음' },
  ]), [{ name: '홍길동 (한국대)', documents: ['[자문1] 문건A', '[자문3] 문건C'] }, { name: '홍길동 (부산대)', documents: ['[자문2] 문건B'] }]);
});

test('한 건으로 병합한 보고서도 메일에는 각 문건의 제목을 넣는다. 양식은 제외하고 건수는 그대로 둔다', () => {
  const m = withZip();
  m.edited = true;
  mergeAll(m);
  addExpert(m, { name: '홍길동' });
  const rows = casesFrom(m);
  assert.equal(rows.length, 1);
  assert.deepEqual(mailAssignments(rows, m), [{ name: '홍길동', documents: ['[자문1-1] 화재 위험성 평가 보고서', '[자문1-2] 소화 설비 검토 보고서'] }]);
  assert.deepEqual(casesFrom(m), rows);
  setWork(m, m.works[0].id, { report: '통합 설계서' });
  assert.deepEqual(mailAssignments(casesFrom(m), m), [{ name: '홍길동', documents: ['[자문1] 통합 설계서'] }]);
});

/* ------------------------------------------------------------ 모형 — 자문 건 */

test('자문 파일을 넣으면 자문 대상으로 보이는 파일마다 한 건 — 양식·의뢰서 같은 이름은 건에 넣지 않고 둔다, 건의 대상 이름은 파일 이름', () => {
  const m = withZip();
  assert.deepEqual(m.works.map((w) => w.report), ['화재 위험성 평가 보고서', '소화 설비 검토 보고서']);
  assert.deepEqual(m.files.map((f) => [f.name, !!f.work]), [['화재 위험성 평가 보고서.pdf', true], ['소화 설비 검토 보고서.pdf', true], ['자문 의견서 작성양식.hwp', false]]);
  assert.equal(addFiles(m, 'works', ZIP_ROWS).length, 0, '같은 파일을 다시 넣어도 줄이 늘지 않는다');
  for (const [name, form] of [['자문 의견서 작성양식.hwp', true], ['개인정보 동의서.docx', true], ['Review Form.docx', true], ['화재 보고서.pdf', false], ['Performance report.pdf', false]]) {
    assert.equal(looksLikeForm(name), form, name);
  }
  assert.deepEqual([stem('a/b/보고서 v1.2.pdf'), baseName('a\\b\\c.txt')], ['보고서 v1.2', 'c.txt']);
  // 이름 머리의 차례 번호는 대상 이름에서 뗀다 — 건 번호와 겹쳐 보이지 않게(떼면 남는 것이 없으면 그대로)
  assert.deepEqual(['1. 화재 보고서.pdf', '02_소화 설비.pdf', '(3) 근거 보고서.pdf', '2026 계획.pdf', '12.pdf'].map(reportName), ['화재 보고서', '소화 설비', '근거 보고서', '2026 계획', '12']);
  for (const p of ['__MACOSX/._a.pdf', 'x/.DS_Store', 'Thumbs.db', '폴더/', '~$보고서.docx']) assert.ok(junkEntry(p), p);
  assert.ok(!junkEntry('보고서/a.pdf'));
});

test('병합 — 줄의 건을 다른 건으로 바꾸면 한 건이 되고(대상 이름은 "첫 이름 외 n건"), 파일이 다 빠진 건은 없어지며 그 건을 맡던 자문위원에게서 떼어진다', () => {
  const m = withZip();
  const [a, b] = m.works.map((w) => w.id);
  const e = addExpert(m, { name: '홍길동' });
  toggleExpertWork(m, e.id, a);
  toggleExpertWork(m, e.id, b);
  setWork(m, a, { fee: '200,000' });
  assert.ok(setFileWork(m, m.files[1].key, a));
  assert.deepEqual(m.works.map((w) => [w.id, w.report, w.fee]), [[a, '화재 위험성 평가 보고서 외 1건', 200000]]);
  assert.deepEqual(e.works, [a]);
  // 자문 대상 아님 → 새 건으로 → 다시 대상 아님
  assert.ok(setFileWork(m, m.files[2].key, 'new'));
  assert.equal(m.works.length, 2);
  assert.equal(setFileWork(m, m.files[2].key, 'new'), false, '이미 혼자 한 건이면 그대로');
  assert.ok(setFileWork(m, m.files[2].key, ''));
  assert.equal(m.works.length, 1);
  assert.equal(setFileWork(m, m.files[2].key, 'w999'), false, '없는 건으로는 못 옮긴다');
});

test('고른 건에 파일 더하기(2026-12-15 "자문3이면 현재 파일에 파일을 추가") — 새 건을 짓지 않고 그 건에 든다(양식 이름도), 의견서 양식은 들지 않는다, 없는 건이면 여느 때처럼', () => {
  const m = withZip();
  const [a, b] = m.works.map((w) => w.id);
  const added = addFiles(m, 'works', [{ src: '부록.pdf' }, { src: '의뢰서.hwp' }, { src: '[자문2] 자문의견서 - 소화.docx' }], b);
  assert.deepEqual(added.map((f) => [f.name, f.work]), [['부록.pdf', b], ['의뢰서.hwp', b], ['[자문2] 자문의견서 - 소화.docx', '']]);
  assert.deepEqual(m.works.map((w) => [w.id, w.report]), [[a, '화재 위험성 평가 보고서'], [b, '소화 설비 검토 보고서 외 2건']]);
  setWork(m, b, { report: '소화 설비 검토' });
  addFiles(m, 'works', [{ src: '그림.zip', path: '그림/1.png' }, { src: '그림.zip', path: '그림/2.png' }], b);
  assert.deepEqual([m.works.length, m.works[1].report, m.files.filter((f) => f.work === b).length], [2, '소화 설비 검토', 5], '고친 이름은 그대로');
  addFiles(m, 'works', [{ src: '새 보고서.pdf' }], 'w999');
  assert.deepEqual(m.works.map((w) => w.report).at(-1), '새 보고서', '없는 건이면 새 건');
});

test('한 자문의 문서를 나눠 둔 건(2026-12-15 "[자문] 본문2 이런식으로" → 같은 날 "첫번째 문서는 자문4-1, 두번째는 자문4-2") — 더하는 파일은 다음 문서 이름, 이미 든 본문은 -1 로, 건의 대상은 그 자문의 이름, 같은 ZIP 이면 그 건 줄 바로 뒤', () => {
  const m = blankConsult();
  addFiles(m, 'works', [
    { src: '자문.zip', path: '[자문1] 본문 - 가.pdf' }, { src: '자문.zip', path: '[자문1] 자문의견서 - 가.docx' },
    { src: '자문.zip', path: '[자문2] 본문 - 나.pdf' }, { src: '자문.zip', path: '[자문2] 자문의견서 - 나.docx' },
  ]);
  const b = m.works[1].id;
  assert.deepEqual(bodyPart('[자문2] 본문 3 - 나 부록.pdf'), { number: 2, part: 3, label: '나 부록' }, '예전 꼴 본문3');
  assert.deepEqual(bodyPart('[자문2-3] 본문 - 나 부록.pdf'), { number: 2, part: 3, label: '나 부록' });
  assert.deepEqual([bodyPart('[자문2] 본문 - 나.pdf').part, bodyPart('부록.pdf')], [1, null]);
  assert.equal(partName(m, b, '1. 시험 결과.pdf'), '[자문2-2] 본문 - 시험 결과.pdf');
  assert.equal(partName(m, b, '시험 결과.pdf', 1), '[자문2-3] 본문 - 시험 결과.pdf', '한 번에 여럿이면 다음 번호');
  for (const keep of ['[자문9] 본문 - 다른.pdf', '[자문9-2] 본문 - 다른.pdf', '의뢰서.hwp', '[자문2] 자문의견서 - 나.docx', '묶음.zip']) assert.equal(partName(m, b, keep), keep);
  // 문서를 더하면 첫 본문도 "[자문2-1]" 로 — 이름만 알려 주고 줄은 화면이 바이트(ZIP)를 바꾼 뒤 고친다
  assert.deepEqual(partRenames(m, b).map((r) => [r.file.name, r.name]), [['[자문2] 본문 - 나.pdf', '[자문2-1] 본문 - 나.pdf']]);
  assert.equal(m.files[2].name, '[자문2] 본문 - 나.pdf');
  addFiles(m, 'works', [{ src: '자문.zip', path: '[자문2-2] 본문 - 시험 결과.pdf' }], b);
  assert.deepEqual(m.files.map((f) => f.name), ['[자문1] 본문 - 가.pdf', '[자문1] 자문의견서 - 가.docx', '[자문2] 본문 - 나.pdf', '[자문2-2] 본문 - 시험 결과.pdf', '[자문2] 자문의견서 - 나.docx']);
  assert.equal(m.works[1].report, '[자문2] 본문 - 나', '한 자문의 본문이면 "외 n건" 을 붙이지 않는다');
  assert.equal(partName(m, b, '사진.pdf'), '[자문2-3] 본문 - 사진.pdf');
  // 첫 본문 이름을 바꿔도 건 이름은 그 자문의 이름("-1" 은 문서 번호)
  Object.assign(m.files[2], { path: '[자문2-1] 본문 - 나.pdf', name: '[자문2-1] 본문 - 나.pdf' });
  addFiles(m, 'works', []); // 뒷정리만 — 대상 이름을 다시 짓는다
  assert.deepEqual([m.works[1].report, partRenames(m, b)], ['[자문2] 본문 - 나', []]);
  // 예전 꼴 "[자문5] 본문2" 는 둘째 문서 — 맞추면 "[자문5-2]"
  const old = blankConsult();
  addFiles(old, 'works', [{ src: '옛.zip', path: '[자문5] 본문 - 가.pdf' }]);
  addFiles(old, 'works', [{ src: '옛.zip', path: '[자문5] 본문2 - 나.pdf' }], old.works[0].id);
  assert.deepEqual(partRenames(old, old.works[0].id).map((r) => r.name), ['[자문5-1] 본문 - 가.pdf', '[자문5-2] 본문 - 나.pdf']);
  assert.equal(partName(old, old.works[0].id, '다.pdf'), '[자문5-3] 본문 - 다.pdf');
  // 다른 자문의 본문이 섞이면 여느 병합 — 이름을 붙이지 않고 "외 n건"
  assert.ok(setFileWork(m, m.files[0].key, b));
  assert.deepEqual([m.works.length, m.works[0].report, partName(m, b, '사진.pdf'), partRenames(m, b)], [1, '[자문1] 본문 - 가 외 2건', '사진.pdf', []]);
});

test('건의 대상 이름을 고치면 파일을 옮겨도 그대로 — 비우면 다시 파일 이름을 따른다. 손으로 더한 건은 파일이 없어도 남는다', () => {
  const m = withZip();
  const [a, b] = m.works.map((w) => w.id);
  setWork(m, a, { report: '전기차 화재 보고서 묶음', topic: '위험성 평가 검토' });
  setFileWork(m, m.files[1].key, a);
  assert.equal(m.works[0].report, '전기차 화재 보고서 묶음');
  setWork(m, a, { report: '  ' });
  setFileWork(m, m.files[2].key, a);
  assert.equal(m.works[0].report, '화재 위험성 평가 보고서 외 2건');
  assert.ok(!m.works.some((w) => w.id === b));
  const manual = addWork(m, { report: '현장 회의 자문', fee: 300000 });
  removeSource(m, 'works', '자문자료.zip');
  assert.deepEqual(m.works.map((w) => w.id), [manual.id], '파일을 빼면 파일로 지은 건은 없어지고 손으로 더한 건만 남는다');
  assert.equal(m.files.length, 0);
});

test('모두 한 건으로 병합 · 파일마다 한 건 — 병합으로 없어지는 건을 맡던 자문위원은 남는 건을, 풀면 새 건도 같이 맡고 비용·자문 내역을 잇는다', () => {
  const m = withZip();
  const [a, b] = m.works.map((w) => w.id);
  const e1 = addExpert(m, { name: '갑' });
  const e2 = addExpert(m, { name: '을' });
  toggleExpertWork(m, e1.id, a);
  toggleExpertWork(m, e2.id, b);
  setWork(m, a, { fee: 150000, topic: '검토' });
  assert.ok(mergeAll(m));
  assert.equal(m.works.length, 1);
  assert.deepEqual([e1.works, e2.works], [[a], [a]]);
  assert.equal(mergeAll(m), false, '이미 한 건이면 그대로');
  assert.ok(splitAll(m));
  assert.equal(m.works.length, 2);
  assert.deepEqual(m.works.map((w) => [w.fee, w.topic]), [[150000, '검토'], [150000, '검토']]);
  assert.deepEqual(e2.works.length, 2);
  removeWork(m, a);
  assert.deepEqual(m.files.map((f) => !!f.work), [false, true, false], '건을 지우면 든 파일은 자문 대상 아님으로 남는다');
});

/* ------------------------------------------------------------ 모형 — 자문위원·자문 건 표 */

test('자문위원 — 건이 하나뿐이면 그것을 맡는 것으로 시작하고, 번호 단추로 뒤집고, 건의 단추로 모두에게 맡기거나 뗀다', () => {
  const m = blankConsult();
  const w1 = addWork(m, { report: 'A 보고서' });
  const e1 = addExpert(m, { name: '갑', email: 'a@x.kr' });
  assert.deepEqual(e1.works, [w1.id]);
  const w2 = addWork(m, { report: 'B 보고서', fee: 100000 });
  const e2 = addExpert(m, { name: '을' });
  assert.deepEqual(e2.works, [], '건이 여럿이면 사람이 고른다');
  toggleExpertWork(m, e2.id, w2.id);
  assert.ok(toggleWorkForAll(m, w2.id));
  assert.deepEqual([e1.works, e2.works], [[w1.id, w2.id], [w2.id]]);
  toggleWorkForAll(m, w2.id);
  assert.deepEqual([e1.works, e2.works], [[w1.id], []], '모두 맡고 있었으면 모두에게서 뗀다');
  setExpert(m, e2.id, { org: 'KMI', title: '실장' });
  removeExpert(m, e1.id);
  assert.deepEqual(m.experts.map((e) => [e.name, e.org, e.title]), [['을', 'KMI', '실장']]);
});

test('자문 건 표 — 담당 건마다 한 줄만 합산한다. 미배정 위원은 명단에 남고 성명이 빈 줄은 뺀다', () => {
  const m = blankConsult();
  const w1 = addWork(m, { report: 'A 보고서', topic: '절연 검토', fee: 200000 });
  const w2 = addWork(m, { report: 'B 보고서' });
  const e1 = addExpert(m, { name: ' 갑 ', org: '부산대', title: '교수', email: 'a@x.kr' });
  const e2 = addExpert(m, { name: '을' });
  addExpert(m, { name: '' });
  toggleExpertWork(m, e1.id, w1.id);
  toggleExpertWork(m, e1.id, w2.id);
  const who = { name: '갑', org: '부산대', title: '교수', email: 'a@x.kr' };
  assert.deepEqual(casesFrom(m), [
    { ...who, topic: '절연 검토', report: 'A 보고서', fee: 200000 },
    { ...who, topic: '', report: 'B 보고서', fee: null },
  ]);
  assert.deepEqual(casesOf(casesFrom(m)), casesFrom(m), '초안의 표 꼴(src/gongmun.js caseOf)과 같다');
  // 그 표에서 세는 칸 — 자문위원·소속직위·전체 예산(건당 100,000 × 비운 건 + 적은 건)
  const d = consultAuto({ cases: casesFrom(m), unit: 100000, expert: '', affiliation: '', subject: '', fee: null }, m).draft;
  assert.deepEqual([d.expert, d.fee], ['갑 · 을', 300000]);
  assert.deepEqual(consultStats(m), { people: 2, works: 2, cases: 2, idle: ['을'], open: [], noMail: ['을'] });
  toggleExpertWork(m, e1.id, w2.id);
  assert.deepEqual(consultStats(m).open, ['B 보고서']);
  assert.equal(e2.works.length, 0);
});

test('읽은 자문 건 줄을 얹는다 — 같은 사람은 빈 칸만 채우고(동명이인은 메일로 가린다), 건은 모형에 건이 없을 때만 짓고 있으면 같은 이름의 건에 맡긴다', () => {
  const m = blankConsult();
  const got = absorb(m, [
    { name: '갑', org: '부산대', title: '교수', topic: '절연 검토', report: 'A 보고서', fee: 200000 },
    { name: '갑', report: 'B 보고서' },
    { name: '을', email: 'eul@x.kr' },
    { name: '' },
  ]);
  assert.deepEqual([got.added, got.works, got.names], [2, 2, ['갑', '을']]);
  assert.deepEqual(m.works.map((w) => [w.report, w.topic, w.fee, w.manual]), [['A 보고서', '절연 검토', 200000, true], ['B 보고서', '', null, true]]);
  assert.deepEqual(m.experts.map((e) => e.works.length), [2, 0]);
  const more = absorb(m, [{ name: '갑', email: 'gap@x.kr' }, { name: '을', email: 'other@y.kr', report: 'a 보고서' }, { name: '병', report: '새 보고서' }]);
  assert.deepEqual([more.added, more.filled, more.works], [2, 1, 0], '건이 이미 있으면 문서의 보고서 이름으로 건을 늘리지 않는다');
  assert.deepEqual(m.experts.map((e) => [e.name, e.email]), [['갑', 'gap@x.kr'], ['을', 'eul@x.kr'], ['을', 'other@y.kr'], ['병', '']]);
  assert.deepEqual(m.experts[2].works, [m.works[0].id], '이름이 같은 건(대소문자·빈칸 무시)에 맡긴다');
  // 문서에서 명단만 읽은 을은 미배정 상태로 남는다.
  const cases = [
    { name: '갑', org: '부산대', title: '교수', email: 'a@x.kr', topic: '절연 검토', report: 'A 보고서', fee: 200000 },
    { name: '갑', org: '부산대', title: '교수', email: 'a@x.kr', topic: '', report: 'B 보고서', fee: null },
    { name: '을', org: '', title: '', email: '', topic: '', report: '', fee: null },
  ];
  const restored = consultFromCases(cases);
  assert.deepEqual(casesFrom(restored), cases.slice(0, 2));
  assert.deepEqual(consultStats(restored).idle, ['을']);
  // 건이 하나뿐이면 새로 더한 사람은 그 건을 맡는다
  const one = blankConsult();
  addWork(one, { report: 'A' });
  absorb(one, [{ name: '정' }]);
  assert.deepEqual(one.experts[0].works, [one.works[0].id]);
});

test('붙여 넣은 명단을 규칙으로 읽는다(Claude 가 닿지 않을 때) — 엑셀 줄·쉼표·한 줄 글·성명만 늘어놓은 줄, 머리 줄과 전화번호는 버린다', () => {
  const text = '성명\t소속\t직위\t이메일\n백준식\tHD한국조선해양\t팀장\tbjs@hd.com\t010-1234-5678\n전현진 현대글로비스 책임 <jhj@glovis.net>\n1. 김종훈, 충남대학교 교수\n한혁수 · 오영식 · 조민철\n그냥 설명하는 문장입니다.';
  assert.deepEqual(peopleFromText(text), [
    { name: '백준식', org: 'HD한국조선해양', title: '팀장', email: 'bjs@hd.com' },
    { name: '전현진', org: '현대글로비스', title: '책임', email: 'jhj@glovis.net' },
    { name: '김종훈', org: '충남대학교', title: '교수', email: '' },
    { name: '한혁수', org: '', title: '', email: '' },
    { name: '오영식', org: '', title: '', email: '' },
    { name: '조민철', org: '', title: '', email: '' },
  ]);
  assert.deepEqual(peopleFromText('John Smith\tMIT\tProfessor\tjs@mit.edu'), [{ name: 'John Smith', org: 'MIT', title: '', email: 'js@mit.edu' }]);
});

test('저장소에서 읽은 모형 — 없는 건을 가리키는 것은 떼고, 고쳤는지(edited)와 번호(seq)를 잇는다', () => {
  const m = normalizeConsult({
    seq: 1, edited: true,
    works: [{ id: 'w7', report: 'A', fee: '200,000' }, { report: 'id 없음' }],
    experts: [{ id: 'e3', name: '갑', works: ['w7', 'w9', 'w7'] }],
    files: [{ key: 'f8', tab: 'works', src: 'a.zip', path: 'x/A.pdf', size: 3, work: 'w9' }, { key: 'f2', src: '' }],
  });
  assert.deepEqual([m.seq, m.edited], [8, true]);
  assert.deepEqual(m.works.map((w) => [w.id, w.fee]), [['w7', 200000]]);
  assert.deepEqual(m.experts[0].works, ['w7']);
  assert.deepEqual(m.files.map((f) => [f.key, f.name, f.work]), [['f8', 'A.pdf', '']]);
  assert.deepEqual(normalizeConsult(null), blankConsult());
});

test('작성 지시는 카드와 건별로 따로 저장하고 새 건·공문 표·메일 배정에 옮기지 않는다', () => {
  const m = withZip();
  m.edited = true;
  const person = addExpert(m, { name: '홍길동' });
  for (const w of m.works) toggleExpertWork(m, person.id, w.id);
  const shared = '공통 메모'.repeat(500), local = '첫 건 메모'.repeat(500);
  m.opinionGuidance = shared;
  m.works[0].opinionGuidance = local;
  m.works[1].opinionGuidance = '둘째 건 메모\n확인 항목';
  const restored = normalizeConsult(JSON.parse(JSON.stringify(m)));
  assert.equal(restored.opinionGuidance, shared.slice(0, 2000));
  assert.deepEqual(restored.works.map(w => w.opinionGuidance), [local.slice(0, 2000), '둘째 건 메모\n확인 항목']);
  const cases = casesFrom(restored), mail = mailAssignments(cases, restored);
  assert.equal(cases.length, 2);
  assert.equal(mail[0].documents.length, 2);
  assert.doesNotMatch(JSON.stringify([cases, mail]), /메모|opinionGuidance/);
  mergeAll(restored);
  splitAll(restored);
  assert.deepEqual(restored.works.map(w => w.opinionGuidance), [local.slice(0, 2000), undefined]);
  m.opinionGuidance = {};
  m.works[0].opinionGuidance = 1;
  m.works[1].opinionGuidance = ' \n ';
  assert.doesNotMatch(JSON.stringify(normalizeConsult(m)), /opinionGuidance/);
});

/* ------------------------------------------------------------ ZIP 안 파일 목록 */

/** store 방식 ZIP 을 손으로 — 이름 바이트와 일반 목적 비트를 그대로 넣는다(한글 Windows 의 CP949 이름을 흉내 낸다). */
function rawZip(nameBytes, data, flags = 0) {
  const local = new Uint8Array(30 + nameBytes.length + data.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, flags, true);
  lv.setUint32(18, data.length, true);
  lv.setUint32(22, data.length, true);
  lv.setUint16(26, nameBytes.length, true);
  local.set(nameBytes, 30);
  local.set(data, 30 + nameBytes.length);
  const central = new Uint8Array(46 + nameBytes.length);
  const cv = new DataView(central.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(8, flags, true);
  cv.setUint32(20, data.length, true);
  cv.setUint32(24, data.length, true);
  cv.setUint16(28, nameBytes.length, true);
  central.set(nameBytes, 46);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, 1, true);
  ev.setUint16(10, 1, true);
  ev.setUint32(12, central.length, true);
  ev.setUint32(16, local.length, true);
  const out = new Uint8Array(local.length + central.length + end.length);
  out.set(local, 0);
  out.set(central, local.length);
  out.set(end, local.length + central.length);
  return out;
}

test('ZIP 안의 파일 목록은 풀지 않고 이름·크기만 — 한글 Windows 가 CP949 로 적은 이름도 읽는다(UTF-8 표시가 있거나 UTF-8 로 읽히면 UTF-8)', async () => {
  const zip = buildZip([{ name: '보고서/화재 보고서.pdf', data: 'PDF-1' }, { name: '양식.hwp', data: 'hwp' }]);
  assert.deepEqual(zipList(zip), [{ name: '보고서/화재 보고서.pdf', size: 5 }, { name: '양식.hwp', size: 3 }]);
  // '한글.txt' 의 CP949(EUC-KR) 바이트 — 한 C7D1 · 글 B1DB
  const cp949 = Uint8Array.from([0xc7, 0xd1, 0xb1, 0xdb, 0x2e, 0x74, 0x78, 0x74]);
  const data = new TextEncoder().encode('hi');
  // crc 는 0 으로 두었으니 목록만 본다(꺼내면 CRC 검사에 걸린다)
  assert.deepEqual(zipList(rawZip(cp949, data)), [{ name: '한글.txt', size: 2 }]);
  assert.deepEqual(zipList(rawZip(new TextEncoder().encode('한글.txt'), data, 0x800)), [{ name: '한글.txt', size: 2 }]);
  const got = await unzipEntries(zip, { want: (n) => n === '양식.hwp' });
  assert.equal(new TextDecoder().decode(got.get('양식.hwp')), 'hwp');
  assert.throws(() => zipList(new TextEncoder().encode('not a zip')), /ZIP 형식이 아닙니다/);
});

/* ------------------------------------------------------------ 두 탭의 화면(gmconsultbox.js) */

const html = fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const block = ['gmViewExperts', 'gmViewWorks'].map((id) => html.match(new RegExp(`<button type="button" id="${id}"[^>]*>[^<]*</button>`))[0]).join('')
  + ['gmExperts', 'gmWorks'].map((id) => html.match(new RegExp(`<div id="${id}"[^>]*></div>`))[0]).join('');

/** 패널 대신 — 작업 한 벌 하나와 두 탭. changed 가 불릴 때마다 적어 두고 패널처럼 update 를 부른다. */
function boot({ work = { draft: { unit: null }, files: [], touched: [] }, read = null, tab = 'works' } = {}) {
  const { window } = new JSDOM(`<!doctype html><body><section id="gongmun" class="gongmun">${block}</section></body>`, { url: 'https://example.org/' });
  const doc = window.document;
  const env = { work, kind: 'consult', tab, changes: [], opened: [], window, doc };
  env.box = createConsultBox({
    doc, current: () => ({ kind: env.kind, work: env.work, cardId: env.cardId }), tab: () => env.tab, read, today: () => '2026-12-14',
    changed: (what) => { env.changes.push(what); env.box.update(); },
    openBlob: async (blob, name) => { env.opened.push([name, blob.type, blob.size]); },
  });
  env.box.update();
  env.$ = (sel) => doc.querySelector(sel);
  env.$$ = (sel) => [...doc.querySelectorAll(sel)];
  env.type = (node, value, kind = 'input') => { node.value = value; node.dispatchEvent(new window.Event(kind, { bubbles: true })); };
  env.drop = (panel, files) => {
    const e = new window.Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files } });
    doc.getElementById(panel).dispatchEvent(e);
    return e;
  };
  env.paste = (target, text, files = []) => {
    const e = new window.Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: { files, getData: (k) => (k === 'text/plain' ? text : '') } });
    Object.defineProperty(e, 'target', { value: target });
    return [e, env.box.onPaste(e)];
  };
  return env;
}
const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
/** File 대신 — 이름·크기·형식과 arrayBuffer 만 있으면 된다. */
const fileOf = (name, bytes, type = '') => ({ name, type, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
function pickForm(env, input, file) {
  Object.defineProperty(input, 'files', { configurable: true, value: file ? [file] : [] });
  input.dispatchEvent(new env.window.Event('change', { bubbles: true }));
}
const REPORTS_ZIP = () => buildZip([
  { name: '보고서/화재 위험성 평가 보고서.pdf', data: '%PDF-1.4 a' }, { name: '보고서/소화 설비 검토 보고서.pdf', data: '%PDF-1.4 bb' },
  { name: '자문 의견서 작성양식.hwp', data: 'hwp' }, { name: '__MACOSX/._x', data: 'x' },
]);

test('두 탭은 자문 건 표를 읽는 갈래(자문)에만 — 다른 갈래·초안 없음이면 비어 있다', () => {
  assert.deepEqual(CONSULT_KINDS, ['consult']);
  const env = boot();
  assert.match(env.$('#gmWorks').textContent, /자문 받을 파일을 넣으세요/);
  assert.match(env.$('#gmExperts').textContent, /자문위원 명단·이력을 넣으세요/);
  env.kind = 'purchase';
  env.box.update();
  assert.equal(env.$('#gmWorks').innerHTML + env.$('#gmExperts').innerHTML, '');
  env.kind = 'consult';
  env.work = null;
  env.box.update();
  assert.equal(env.$('#gmWorks').innerHTML, '');
});

test('자문 카드마다 같은 줄 번호를 쓰더라도 편집하던 위원과 의견서 문항은 다른 카드에 보이지 않는다', async () => {
  const env = boot();
  const select = (id, work) => { env.cardId = id; env.work = work; env.box.update(); };
  const first = env.work;
  select('consult', first);
  env.$('[data-act="add-work"]').click();
  env.$('[data-act="add-expert"]').click();
  const name = () => env.$('[data-f="name"]');
  env.type(name(), '첫 위원');
  const second = structuredClone(first);
  second.consult.experts[0].name = '둘째 위원';
  env.$('[data-op="manual"]').click();
  assert.ok(env.box.isBusy());
  select('consult:2', second);
  select('consult', first);
  await settle(0);
  assert.equal(first.consult.works[0].opinion, undefined, '카드를 떠나기 전에 시작한 문항 생성은 다시 돌아와도 무시한다');
  env.$('[data-op="manual"]').click();
  await settle(0);
  env.type(env.$('[data-op-field="title"]'), '첫 의견서');
  name().focus();
  select('consult:2', second);
  assert.equal(name().value, '둘째 위원');
  assert.equal(env.$('[data-op-field="title"]'), null);
  assert.equal(env.$('.gmo-box [role="status"]').textContent, '');
  select('consult', first);
  assert.equal(name().value, '첫 위원');
  env.$('[data-op="edit"]').click();
  assert.equal(env.$('[data-op-field="title"]').value, '첫 의견서');
});

test('카드 전환 뒤 늦게 읽은 파일과 명단은 새 카드의 저장·알림·진행 상태를 건드리지 않는다', async () => {
  const file = Promise.withResolvers();
  const people = Promise.withResolvers();
  const env = boot({ tab: 'experts', read: () => people.promise });
  const first = env.work;
  env.drop('gmWorks', [{ name: '첫 자료.pdf', size: 1, arrayBuffer: () => file.promise }]);
  env.paste(env.doc.body, '첫 위원');
  await settle(0);
  assert.ok(env.box.isBusy());
  env.cardId = 'consult:2';
  env.work = { draft: { cases: [] }, files: [] };
  env.box.update();
  assert.equal(env.box.isBusy(), false);
  assert.equal(env.$('[data-status="experts"]').textContent + env.$('[data-status="works"]').textContent, '');
  const next = Promise.withResolvers();
  env.drop('gmWorks', [{ name: '둘째 자료.pdf', size: 1, arrayBuffer: () => next.promise }]);
  file.resolve(Uint8Array.of(1).buffer);
  people.resolve([{ name: '첫 위원' }]);
  await settle(0);
  assert.ok(env.box.isBusy());
  assert.deepEqual(env.changes, []);
  assert.deepEqual(first.files, []);
  assert.deepEqual(env.work.draft.cases, []);
  next.resolve(Uint8Array.of(2).buffer);
  await settle(0);
  assert.equal(env.box.isBusy(), false);
  assert.deepEqual(env.work.files.map(f => f.name), ['둘째 자료.pdf']);
  assert.deepEqual(env.changes, [{ files: true }]);
});

test('자문 파일 탭 — ZIP 을 놓으면 안의 파일이 줄로 보이고(군더더기는 빼고) 자문 대상마다 건이 선다. 바이트는 작업 한 벌의 files 에 원본 첨부 꼴로', async () => {
  const env = boot();
  const zip = REPORTS_ZIP();
  const e = env.drop('gmWorks', [fileOf('자문자료.zip', zip, 'application/x-zip-compressed')]);
  assert.ok(e.defaultPrevented);
  await settle();
  const w = env.work;
  assert.deepEqual(w.files.map((f) => [f.name, f.original, f.attachOnly, f.consult, !!f.hold, f.dataUrl.startsWith('data:application/x-zip-compressed;base64,')]), [['자문자료.zip', true, true, 'works', false, true]]);
  assert.deepEqual(env.changes, [{ files: true }]);
  assert.equal(w.consult.edited, true);
  assert.deepEqual(w.draft.cases, [], '자문위원이 없으면 표는 비어 있다');
  assert.deepEqual(env.$$('#gmWorks .gmc-works [data-f="report"]').map((n) => n.value), ['화재 위험성 평가 보고서', '소화 설비 검토 보고서']);
  assert.deepEqual(env.$$('#gmWorks .gmc-file').map((li) => [li.querySelector('.gmc-open').textContent, li.querySelector('select').value !== '']),
    [['화재 위험성 평가 보고서.pdf', true], ['소화 설비 검토 보고서.pdf', true], ['자문 의견서 작성양식.hwp', false]]);
  assert.match(env.$('#gmWorks .gmc-src .gmc-size').textContent, /^ZIP · 3개 · /);
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /파일 3개를 넣었습니다 — 자문 건 2건을 지었습니다\(양식·의뢰서로 보이는 1개는 자문 대상 아님/);
  assert.equal(env.$('#gmWorks [data-count="works"]').textContent, '자문 건 2건');
  assert.equal(env.$('#gmViewWorks').title, '자문 건 2건 · 올린 파일 3개');
  // 같은 파일을 다시 놓으면 넣지 않는다. ZIP을 새로 만들면 기록 시각이 달라질 수 있다.
  env.drop('gmWorks', [fileOf('자문자료.zip', zip)]);
  await settle();
  assert.equal(w.files.length, 1);
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /이미 넣었습니다/);
  // 줄의 파일 이름을 누르면 그 파일만 꺼내 연다
  env.$$('#gmWorks .gmc-file .gmc-open')[1].click();
  await settle();
  assert.deepEqual(env.opened, [['소화 설비 검토 보고서.pdf', 'application/pdf', 11]]);
});

test('DOCX와 통합본은 파일 교체만 제공한다. ZIP 안의 양식을 바꿔도 본문과 자문 건을 유지한다', async () => {
  const env = boot();
  const doc = '[자문1] 자문의견서 - 검토.docx';
  const legacy = '[통합본] 자문의견서 4건.html';
  const web = '자문의견서 및 비용지급서류 작성.html';
  const zip = buildZip([{ name: '[자문1] 본문 - 검토.pdf', data: 'BODY' }, { name: '양식/' + doc, data: 'OLD' }]);
  env.drop('gmWorks', [fileOf('자료.zip', zip), fileOf(legacy, Uint8Array.of(1))]);
  await settle();
  assert.equal(env.$$('#gmWorks [data-act="file-work"]').length, 1);
  const inputs = () => env.$$('#gmWorks input[data-act="replace-form"]');
  assert.deepEqual(inputs().map(el => el.accept), ['.docx', '.html,.htm']);
  assert.equal(env.$$('#gmWorks [data-act="pick-form"]').length, 2);
  const legacySource = env.$('#gmWorks [data-src="' + legacy + '"]');
  assert.equal(legacySource.querySelector('.gmc-open').textContent, web);
  legacySource.querySelector('.gmc-open').click();
  assert.equal(env.opened[0][0], web);
  const model = env.work.consult;
  const works = structuredClone(model.works);
  const original = env.work.files;
  pickForm(env, inputs()[0], null);
  pickForm(env, inputs()[0], fileOf('문서.pdf', Uint8Array.of(1)));
  assert.match(env.$('[data-status="works"]').textContent, /DOCX/);
  pickForm(env, inputs()[0], { name: '대용량.docx', size: SRC_LIMIT + 1 });
  assert.match(env.$('[data-status="works"]').textContent, /25\.0MB/);
  assert.equal(env.work.files, original);
  pickForm(env, inputs()[0], fileOf('수정본.docx', Uint8Array.of(4, 5)));
  assert.ok(env.box.isBusy() && env.box.attachmentIssue());
  await settle();
  assert.notEqual(env.work.files, original);
  assert.deepEqual(env.changes.at(-1), { files: true });
  const bytes = Buffer.from(env.work.files[0].dataUrl.split(',')[1], 'base64');
  const packed = await unzipEntries(bytes);
  assert.equal(new TextDecoder().decode(packed.get('[자문1] 본문 - 검토.pdf')), 'BODY');
  assert.deepEqual([...packed.get('양식/' + doc)], [4, 5]);
  assert.match(env.$('.gmc-custom').title, /수정본\.docx/);
  assert.deepEqual(model.works, works);
  pickForm(env, inputs()[1], fileOf('교체본.htm', Uint8Array.of(8, 9, 10)));
  await settle();
  assert.equal(env.work.files[1].name, web);
  assert.equal(env.work.files[1].size, 3);
  assert.equal(env.$$('#gmWorks [data-act="file-work"]').length, 1);
});

test('양식 교체 중 첨부 설정이나 카드가 바뀌면 늦게 읽은 파일을 적용하지 않는다', async () => {
  const env = boot();
  env.drop('gmWorks', [fileOf('자문의견서.docx', Uint8Array.of(1))]);
  await settle();
  const start = () => {
    const pending = Promise.withResolvers();
    pickForm(env, env.$('[data-act="replace-form"]'), { name: '교체본.docx', size: 2, arrayBuffer: () => pending.promise });
    return () => pending.resolve(Uint8Array.of(2, 3).buffer);
  };
  const first = env.work;
  const stale = start();
  env.$('#gmWorks [data-act="mail"]').click();
  stale();
  await settle();
  assert.equal(first.files[0].mail, false);
  assert.equal(first.files[0].size, 1);
  const rebuilt = start();
  first.consult = structuredClone(first.consult);
  env.box.update();
  rebuilt();
  await settle();
  assert.equal(first.files[0].size, 1);
  assert.equal(env.$('[data-status="works"]').textContent, '');
  assert.equal(env.$('[data-act="pick-form"]').disabled, false);
  const switched = start();
  env.work = { draft: {}, files: [] };
  env.box.update();
  switched();
  await settle();
  assert.equal(first.files[0].size, 1);
  assert.deepEqual(env.work.files, []);
  assert.equal(env.$('[data-status="works"]').textContent, '');
});

test('자문 파일 탭 — 줄의 메뉴로 병합·새 건·대상 아님, 건의 대상·자문 내역·비용을 적는다(쓰는 칸은 다시 그리지 않는다), 공문 첨부를 끄면 hold, 빼면 사라진다', async () => {
  const env = boot({ work: { draft: { unit: 200000 }, files: [], touched: [] } });
  env.drop('gmWorks', [fileOf('자문자료.zip', REPORTS_ZIP())]);
  await settle();
  const m = env.work.consult;
  const report = env.$('#gmWorks .gmc-works [data-f="report"]');
  const fee = env.$('#gmWorks .gmc-works [data-f="fee"]');
  assert.equal(fee.placeholder, '200,000', '비운 건은 건당 자문료를 따른다는 것을 칸의 흐린 글로');
  report.focus();
  env.type(report, '화재 보고서');
  assert.equal(env.$('#gmWorks .gmc-works [data-f="report"]'), report, '칸을 쓰는 동안 줄을 다시 그리지 않는다');
  assert.deepEqual([m.works[0].report, m.works[0].named], ['화재 보고서', true]);
  env.type(fee, '300000');
  env.type(fee, '300000', 'change');
  assert.deepEqual([m.works[0].fee, fee.value], [300000, '300,000']);
  env.type(env.$('#gmWorks .gmc-works [data-f="topic"]'), '위험성 평가 검토');
  assert.equal(m.works[0].topic, '위험성 평가 검토');
  // 둘째 파일을 첫 건에 병합 → 건 하나, 병합을 푸는 단추가 선다
  const selects = () => env.$$('#gmWorks .gmc-file select');
  env.type(selects()[1], m.works[0].id, 'change');
  assert.equal(m.works.length, 1);
  assert.equal(selects()[1].value, m.works[0].id);
  assert.equal(env.$('#gmWorks [data-meta]').textContent, '파일 2 · 위원 0');
  assert.ok(!env.$('#gmWorks [data-act="split"]').disabled);
  env.$('#gmWorks [data-act="split"]').click();
  assert.equal(m.works.length, 2);
  assert.deepEqual(m.works.map((x) => x.fee), [300000, 300000], '푼 건은 비용을 잇는다');
  env.$('#gmWorks [data-act="merge"]').click();
  assert.equal(m.works.length, 1);
  // 양식 파일을 새 건으로 → 대상 아님으로
  env.type(selects()[2], 'new', 'change');
  assert.deepEqual(m.works.map((x) => x.report), ['화재 보고서', '자문 의견서 작성양식']);
  assert.match(selects()[2].selectedOptions[0].textContent, /^건 2 · 자문 의견서/);
  env.type(selects()[2], '', 'change');
  assert.equal(m.works.length, 1);
  // 파일 없이 건 더하기 → 지우기
  env.$('#gmWorks [data-act="add-work"]').click();
  assert.equal(m.works.length, 2);
  assert.equal(env.doc.activeElement, env.$$('#gmWorks .gmc-works [data-f="report"]')[1], '새 건의 대상 칸에 초점');
  env.$$('#gmWorks [data-act="del-work"]')[1].click();
  assert.equal(m.works.length, 1);
  // 공문 첨부 끄기 → hold(보관함이 다시 쓰게 files 는 새 배열)
  const before = env.work.files;
  const box = env.$('#gmWorks [data-act="attach"]');
  assert.ok(box.checked, '자문 파일은 공문에 첨부하는 것이 기본');
  box.checked = false;
  box.dispatchEvent(new env.window.Event('change', { bubbles: true }));
  assert.equal(env.work.files[0].hold, true);
  assert.notEqual(env.work.files, before);
  assert.deepEqual(env.changes.at(-1), { files: true });
  assert.ok(!env.$('#gmWorks [data-act="attach"]').checked);
  env.$('#gmWorks [data-act="del-src"]').click();
  assert.deepEqual([env.work.files.length, m.files.length, m.works.length], [0, 0, 0]);
  assert.match(env.$('#gmWorks').textContent, /자문 받을 파일을 넣으세요/);
});

test('자문 파일 탭 — 낱개 파일은 줄 하나(이름을 누르면 열고, 메뉴로 건을 고른다) · 빈 파일·너무 큰 파일·열지 못한 ZIP 은 까닭을 말한다', async () => {
  const env = boot();
  const pdf = new TextEncoder().encode('%PDF-1.4 report');
  env.drop('gmWorks', [fileOf('해상운송 화재 보고서.pdf', pdf, 'application/pdf'), fileOf('빈.pdf', new Uint8Array(0)), { name: '큰.pdf', size: SRC_LIMIT + 1, type: 'application/pdf', arrayBuffer: async () => assert.fail('읽지 않는다') },
    fileOf('깨진.zip', new TextEncoder().encode('not a zip'))]);
  await settle();
  assert.deepEqual(env.work.files.map((f) => f.name), ['해상운송 화재 보고서.pdf', '깨진.zip']);
  const status = env.$('#gmWorks [data-status="works"]').textContent;
  for (const re of [/빈\.pdf 은\(는\) 빈 파일/, /큰\.pdf 은\(는\) 너무 큽니다/, /깨진\.zip 을\(를\) 열지 못했습니다/]) assert.match(status, re);
  assert.deepEqual(env.work.consult.works.map((x) => x.report), ['해상운송 화재 보고서', '깨진']);
  env.$('#gmWorks .gmc-src button.gmc-open').click();
  await settle();
  assert.deepEqual(env.opened, [['해상운송 화재 보고서.pdf', 'application/pdf', pdf.length]]);
  // 파일의 바이트가 사라졌으면(보관함에 남기기 전에 패널을 다시 열었다) 그렇다고 말한다
  env.work.files = env.work.files.map(({ dataUrl, ...rest }) => rest);
  env.box.update();
  assert.match(env.$('#gmWorks .gmc-src').textContent, /파일이 남아 있지 않습니다 — 다시 넣어 주세요/);
});

test('자문 파일 탭 — 건 줄의 "이 건에 파일 더하기" 로 고르거나 그 줄 위에 놓은 파일은 그 건에 든다(2026-12-15 "자문3이면 현재 파일에 파일을 추가")', async () => {
  const env = boot();
  env.drop('gmWorks', [fileOf('자문자료.zip', REPORTS_ZIP())]);
  await settle();
  const m = env.work.consult;
  const [a, b] = m.works.map((x) => x.id);
  const rowOf = (id) => env.$(`#gmWorks .gmc-works [data-work="${id}"]`);
  // 아이콘을 누르면 그 줄의 숨은 파일 칸을 연다
  const input = rowOf(b).querySelector('input[type="file"][data-into]');
  let opened = 0;
  input.addEventListener('click', () => { opened++; });
  rowOf(b).querySelector('[data-act="add-file"]').click();
  assert.equal(opened, 1);
  Object.defineProperty(input, 'files', { configurable: true, value: [fileOf('부록 A.pdf', Uint8Array.of(1, 2), 'application/pdf')] });
  input.dispatchEvent(new env.window.Event('change', { bubbles: true }));
  await settle();
  assert.equal(m.works.length, 2, '새 건을 짓지 않는다');
  assert.deepEqual(m.files.filter((f) => f.work === b).map((f) => f.name), ['소화 설비 검토 보고서.pdf', '부록 A.pdf']);
  assert.equal(m.works[1].report, '소화 설비 검토 보고서 외 1건');
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /^건 2에 파일 1개를 더했습니다/);
  assert.equal(rowOf(b).querySelector('[data-meta]').textContent, '파일 2 · 위원 0');
  assert.deepEqual(env.changes.at(-1), { files: true });
  // 줄 위에 끌어 오면 그 줄이 밝아지고(넣는 상자는 아니다), 놓으면 그 건에
  const drag = (node, type, files = []) => {
    const e = new env.window.Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: '' } });
    node.dispatchEvent(e);
    return e;
  };
  drag(rowOf(a).querySelector('[data-f="topic"]'), 'dragover');
  assert.ok(rowOf(a).classList.contains('over'));
  assert.ok(!env.$('#gmWorks .gmc-intake').classList.contains('over'));
  drag(env.$('#gmWorks .gmc-intake'), 'dragover');
  assert.ok(!rowOf(a).classList.contains('over'));
  assert.ok(env.$('#gmWorks .gmc-intake').classList.contains('over'));
  drag(rowOf(a), 'dragover');
  const e = drag(rowOf(a), 'drop', [fileOf('부록 B.pdf', Uint8Array.of(3), 'application/pdf'), fileOf('[자문1] 자문의견서 - 평가.docx', Uint8Array.of(4))]);
  assert.ok(e.defaultPrevented);
  assert.equal(env.$$('#gmWorks .over').length, 0);
  await settle();
  assert.equal(m.works.length, 2);
  assert.deepEqual(m.files.filter((f) => f.work === a).map((f) => f.name), ['화재 위험성 평가 보고서.pdf', '부록 B.pdf']);
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /^건 1에 파일 1개를 더했습니다 — 자문자료\.zip 안에 부록 B\.pdf · 의견서 양식 1개를 자동으로 구분했습니다/);
  assert.deepEqual(env.work.files.map((f) => f.name), ['자문자료.zip', '[자문1] 자문의견서 - 평가.docx'], '건의 파일이 ZIP 안이면 낱개로 두지 않는다');
  // 줄 밖(패널)에 놓으면 여느 때처럼 새 건
  env.drop('gmWorks', [fileOf('새 보고서.pdf', Uint8Array.of(5), 'application/pdf')]);
  await settle();
  assert.deepEqual(m.works.map((x) => x.report).at(-1), '새 보고서');
  // 넣는 동안에는 아이콘이 잠긴다
  const slow = Promise.withResolvers();
  env.drop('gmWorks', [{ name: '느린.pdf', size: 1, arrayBuffer: () => slow.promise }]);
  await settle(0);
  assert.ok(env.$$('#gmWorks [data-act="add-file"]').every((n) => n.disabled));
  slow.resolve(Uint8Array.of(6).buffer);
  await settle();
  assert.ok(env.$$('#gmWorks [data-act="add-file"]').every((n) => !n.disabled));
});

test('자문 파일 탭 — 건에 더한 파일은 그 건의 ZIP 안 본문 바로 뒤에 "[자문4-2] 본문 - 제목" 으로 들고 첫 본문은 "[자문4-1]" 로 바뀌며, 따로 넣어 둔 같은 파일은 그리로 옮긴다(2026-12-15 "따로 두지 말고 같이 둬" · "첫번째 문서는 자문4-1, 두번째는 자문4-2 … 파일도이렇게 저장하고")', async () => {
  const env = boot();
  const zip = buildZip([
    { name: '[자문3] 본문 - 배터리 화재시험.pdf', data: '%PDF-1.4 c' }, { name: '[자문3] 자문의견서 - 배터리 화재시험.docx', data: 'docx3' },
    { name: '[자문4] 본문 - 2차 폭발 실증시험 결과보고서.pdf', data: '%PDF-1.4 d' }, { name: '[자문4] 자문의견서 - 2차 폭발 실증시험 결과보고서.docx', data: 'docx4' },
    { name: '자문의견서 및 비용지급서류 작성.html', data: '<html>' },
  ]);
  const extra = new TextEncoder().encode('%PDF-1.4 extra');
  // 예전처럼 따로 넣어 둔 파일 — 줄의 메뉴로 건 4에 넣었다
  env.drop('gmWorks', [fileOf('전기차화재 자문.zip', zip, 'application/x-zip-compressed'), fileOf('SOC별 안전성 시험분석 보고서(추가).pdf', extra, 'application/pdf')]);
  await settle();
  const m = env.work.consult;
  const [, d] = m.works.map((x) => x.id);
  env.type(env.$$('#gmWorks .gmc-file select, #gmWorks .gmc-src > .gmc-opts select').at(-1), d, 'change');
  assert.deepEqual([m.works.length, env.work.files.length], [2, 2]);
  // 건 4 의 아이콘으로 같은 파일을 다시 고른다 → ZIP 안 본문 뒤로, 따로 둔 것은 빠진다
  // 넣을 때마다 줄을 다시 그리니 숨은 파일 칸은 그때그때 찾는다
  const pick = (...files) => {
    const input = env.$(`#gmWorks .gmc-works [data-work="${d}"] input[data-into]`);
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    input.dispatchEvent(new env.window.Event('change', { bubbles: true }));
  };
  pick(fileOf('SOC별 안전성 시험분석 보고서(추가).pdf', extra, 'application/pdf'));
  await settle(60);
  assert.deepEqual(env.work.files.map((f) => f.name), ['전기차화재 자문.zip']);
  assert.deepEqual(m.files.map((f) => f.name), [
    '[자문3] 본문 - 배터리 화재시험.pdf', '[자문3] 자문의견서 - 배터리 화재시험.docx',
    '[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf', '[자문4] 자문의견서 - 2차 폭발 실증시험 결과보고서.docx',
    '자문의견서 및 비용지급서류 작성.html',
  ]);
  assert.deepEqual(m.files.filter((f) => f.work === d).map((f) => f.name), ['[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf']);
  assert.equal(m.works[1].report, '[자문4] 본문 - 2차 폭발 실증시험 결과보고서');
  // ZIP 바이트에도 본문 바로 뒤에 들었다
  const stored = env.work.files[0];
  const inside = readZip(Uint8Array.from(Buffer.from(stored.dataUrl.split(',')[1], 'base64')));
  assert.deepEqual(inside.map((e) => e.name).slice(2, 5), ['[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf', '[자문4] 자문의견서 - 2차 폭발 실증시험 결과보고서.docx']);
  assert.equal(new TextDecoder().decode(inside[3].data), '%PDF-1.4 extra');
  assert.ok(stored.dataUrl.startsWith('data:application/x-zip-compressed;base64,'));
  assert.equal(stored.size, Buffer.from(stored.dataUrl.split(',')[1], 'base64').length);
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /^건 2에 파일 1개를 더했습니다 — 전기차화재 자문\.zip 안에 \[자문4-2\] 본문 - SOC별 안전성 시험분석 보고서\(추가\)\.pdf\(따로 넣어 둔 1개를 옮겼습니다\) · 이미 든 본문 1개의 이름을 \[자문4-1\] 꼴로 맞췄습니다/);
  // 목록 — 한 묶음 안에서 본문 바로 뒤
  assert.equal(env.$$('#gmWorks .gmc-src').length, 1);
  assert.deepEqual(env.$$('#gmWorks .gmc-file .gmc-open').map((n) => n.textContent).slice(2, 5), ['[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf', '[자문4] 자문의견서 - 2차 폭발 실증시험 결과보고서.docx']);
  // 다시 넣으면 넣지 않는다, 둘을 한 번에 넣으면 4-3 · 4-4(이미 있는 4-2 다음)
  pick(fileOf('SOC별 안전성 시험분석 보고서(추가).pdf', extra, 'application/pdf'));
  await settle(60);
  assert.match(env.$('#gmWorks [data-status="works"]').textContent, /이미 넣었습니다/);
  pick(fileOf('사진.pdf', Uint8Array.of(1), 'application/pdf'), fileOf('표.pdf', Uint8Array.of(2), 'application/pdf'));
  await settle(60);
  assert.deepEqual(m.files.filter((f) => f.work === d).map((f) => f.name).slice(2), ['[자문4-3] 본문 - 사진.pdf', '[자문4-4] 본문 - 표.pdf']);
  // 꺼내 열면 그 파일 — 이름을 바꾼 첫 본문도 ZIP 안의 바뀐 이름으로 열린다
  env.$$('#gmWorks .gmc-file .gmc-open')[2].click();
  await settle();
  assert.deepEqual(env.opened.at(-1).slice(0, 2), ['[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf', 'application/pdf']);
  env.$$('#gmWorks .gmc-file .gmc-open')[3].click();
  await settle();
  assert.deepEqual(env.opened.at(-1), ['[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf', 'application/pdf', extra.length]);
});

const READ_ROWS = [
  { name: '백준식', org: 'HD한국조선해양', title: '팀장', email: 'bjs@hd.com' },
  { name: '전현진', org: '현대글로비스', title: '책임', email: '' },
];

test('자문위원 탭 — 명단을 붙여 넣으면 Claude 가 읽어 줄로 넣고 자문 건 표가 따라간다. 번호 단추로 맡을 건을 고르고 머리의 건 단추는 모두에게', async () => {
  const asked = [];
  const env = boot({ tab: 'experts', read: async (src) => { asked.push(src); return READ_ROWS; } });
  const m0 = env.work;
  // 건 둘을 먼저 짓는다
  env.tab = 'works';
  env.drop('gmWorks', [fileOf('자문자료.zip', REPORTS_ZIP())]);
  await settle();
  env.tab = 'experts';
  const [e, took] = env.paste(env.doc.body, '백준식\tHD한국조선해양\t팀장\tbjs@hd.com\n전현진\t현대글로비스\t책임');
  assert.ok(took && e.defaultPrevented);
  await settle();
  assert.deepEqual(asked.map((a) => [a.files.length, a.text.includes('백준식\tHD한국조선해양')]), [[0, true]]);
  const m = m0.consult;
  assert.deepEqual(env.$$('#gmExperts .gmc-experts [data-f="name"]').map((n) => n.value), ['백준식', '전현진']);
  assert.deepEqual(env.$$('#gmExperts .gmc-experts [data-f="email"]').map((n) => n.value), ['bjs@hd.com', '']);
  assert.match(env.$('#gmExperts [data-status="experts"]').textContent, /^자문위원 2명을 더했습니다/);
  assert.equal(env.$('#gmExperts [data-count="experts"]').textContent, '자문위원 2명');
  assert.match(env.$('#gmExperts [data-note="experts"]').textContent, /맡을 건을 고르지 않은 자문위원 2명 — 백준식 · 전현진 \/ 메일 주소가 없는 자문위원 1명 — 전현진/);
  assert.deepEqual(m0.draft.cases, [], '배정 전에는 지급할 건이 없다');
  // 백준식 — 건 1 · 건 2, 그리고 건 2 는 모두에게
  const picks = () => env.$$('#gmExperts .gmc-experts li').map((li) => [...li.querySelectorAll('[data-act="pick"]')]);
  picks()[0][0].click();
  assert.deepEqual(m.experts[0].works, [m.works[0].id]);
  assert.ok(picks()[0][0].classList.contains('active'));
  assert.match(picks()[0][0].title, /^건 1 — 화재 위험성 평가 보고서/);
  const all = env.$$('#gmExperts [data-act="all"]');
  assert.deepEqual(all.map((b) => b.textContent), ['1 화재 위험성 평가 보고서', '2 소화 설비 검토 보고서']);
  all[1].click();
  assert.deepEqual(m0.draft.cases.map((r) => [r.name, r.report]), [['백준식', '화재 위험성 평가 보고서'], ['백준식', '소화 설비 검토 보고서'], ['전현진', '소화 설비 검토 보고서']]);
  assert.ok(env.$$('#gmExperts [data-act="all"]')[1].classList.contains('active'));
  assert.equal(env.$('#gmExperts [data-sum="experts"]').textContent, '자문 건 2건 · 표 3줄 · 전체 예산 600,000원');
  assert.equal(env.$('#gmViewExperts').title, '자문위원 2명');
  // 칸을 고치면 표가 따라가고(쓰는 칸은 그대로), 메일 칸에 "이름 <주소>" 를 붙여 넣으면 주소만
  const mail = env.$$('#gmExperts .gmc-experts [data-f="email"]')[1];
  mail.focus();
  const pe = new env.window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(pe, 'clipboardData', { value: { getData: () => '전현진 <jhj@glovis.net>;' } });
  mail.dispatchEvent(pe);
  assert.ok(pe.defaultPrevented);
  assert.equal(mail.value, 'jhj@glovis.net');
  assert.equal(m0.draft.cases[2].email, 'jhj@glovis.net');
  assert.equal(env.$$('#gmExperts .gmc-experts [data-f="email"]')[1], mail);
  // 글 칸 안의 붙여넣기·다른 탭의 붙여넣기는 받지 않는다(여느 붙여넣기·참고 문서 읽기로 간다)
  assert.equal(env.paste(mail, '아무 글')[1], false);
  env.tab = 'draft';
  assert.equal(env.paste(env.doc.body, '홍길동')[1], false);
  env.tab = 'works';
  assert.equal(env.paste(env.doc.body, '홍길동')[1], false, '자문 파일 탭은 글을 받지 않는다');
  assert.equal(asked.length, 1);
  // 위원 추가 · 지우기
  env.$('#gmExperts [data-act="add-expert"]').click();
  assert.equal(m.experts.length, 3);
  assert.equal(env.doc.activeElement, env.$$('#gmExperts .gmc-experts [data-f="name"]')[2]);
  env.type(env.doc.activeElement, '김종훈');
  assert.deepEqual(consultStats(m).idle, ['김종훈']);
  assert.equal(m0.draft.cases.length, 3, '위원을 추가해도 배정하기 전까지 건수를 늘리지 않는다');
  env.$$('#gmExperts [data-act="del-expert"]')[2].click();
  assert.deepEqual(m.experts.map((x) => x.name), ['백준식', '전현진']);
  assert.ok(env.changes.length >= 6 && env.changes.slice(1).every((c) => c.files === false));
});

// 2026-12-23 사용자 지정: "… 위워 추가 로 이름 바꿔저. 사람 아이콘을 넣어주면 더 좋고"(원문은 spec/gongmun.md)
test('자문위원 탭의 위원 추가 단추 — 사람+더하기 아이콘과 글자, 빈 상자·compact 모두 같고 아이콘을 눌러도 빈 줄이 생긴다', () => {
  const env = boot({ tab: 'experts' });
  const btn = () => env.$('#gmExperts [data-act="add-expert"]');
  const shape = (b) => {
    const svg = b.querySelector('svg');
    assert.ok(svg, '사람 아이콘');
    assert.equal(svg.getAttribute('aria-hidden'), 'true');
    assert.equal(svg.getAttribute('viewBox'), '0 0 24 24');
    assert.equal(b.firstElementChild, svg, '아이콘이 글자 앞');
    assert.equal(svg.querySelector('circle')?.getAttribute('r'), '3.5');
    assert.equal(svg.querySelector('path')?.getAttribute('d'), 'M2.5 19.5v-.5A5 5 0 0 1 7.5 14h3a5 5 0 0 1 5 5v.5M19 8v6M16 11h6', 'R&D 탭 사람 더하기와 같은 그림');
    assert.equal(b.textContent, '위원 추가');
    return b.innerHTML;
  };
  assert.ok(!env.$('#gmExperts .gmc-intake').classList.contains('compact'), '위원이 없으면 큰 상자');
  const empty = shape(btn());
  // 같은 함수를 쓰는 자문 파일 탭 단추는 아이콘 없이 그대로
  const addWork = env.$('#gmWorks [data-act="add-work"]');
  assert.equal(addWork.innerHTML, '＋ 파일 없이 건 더하기');
  // 아이콘(그림 선) 위를 눌러도 단추를 누른 것과 같다
  btn().querySelector('path').dispatchEvent(new env.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(env.work.consult.experts.length, 1);
  assert.equal(env.doc.activeElement, env.$('#gmExperts .gmc-experts [data-f="name"]'));
  assert.ok(env.$('#gmExperts .gmc-intake').classList.contains('compact'), '위원이 있으면 compact');
  assert.equal(shape(btn()), empty, '위원이 있어도 같은 단추');
});

test('자문위원별 회신 기한은 명단 보완·재배정·다시 열기 후에도 그 위원에게만 남고 공문 표에는 들어가지 않는다', () => {
  const cases = ['가', '나'].map(name => ({ name, report: '보고서' }));
  const env = boot({ tab: 'experts', work: { draft: { cases }, files: [], touched: [] } });
  const dates = view => view.$$('#gmExperts [data-f="replyBy"]');
  const values = view => dates(view).map(input => input.value);
  assert.deepEqual(values(env), ['', '']);
  assert.ok(dates(env).every(input => input.type === 'date' && input.labels[0].textContent === '회신 기한'));
  env.type(dates(env)[0], '2026-12-30');
  env.type(dates(env)[1], '2027-01-04');
  assert.equal(env.work.consult.edited, true);
  assert.ok(env.work.draft.cases.every(row => !('replyBy' in row)));
  env.box.absorbRead('consult', env.work, [{ name: '가', email: 'a@example.org' }, { name: '다' }]);
  env.box.update();
  env.$('#gmExperts [data-act="pick"]').click();
  assert.deepEqual(values(env), ['2026-12-30', '2027-01-04', '']);
  const again = boot({ tab: 'experts', work: structuredClone(env.work) });
  assert.deepEqual(values(again), values(env));
  again.$('#gmExperts [data-act="del-expert"]').click();
  assert.deepEqual(values(again), ['2027-01-04', '']);
  again.type(dates(again)[0], '');
  assert.ok(again.work.consult.experts.every(e => !('replyBy' in e)));
  const m = blankConsult();
  const e = addExpert(m, { name: '라', replyBy: '2028-02-29' });
  assert.equal(e.replyBy, '2028-02-29');
  e.replyBy = '2027-02-29';
  assert.equal(normalizeConsult(m).experts[0].replyBy, undefined);
});

test('자문 파일 탭 — 한 번에 올린 동일 ZIP은 이름이 달라도 한 번만 읽고 내용이 다른 같은 이름의 자료는 남긴다', async () => {
  const env = boot({ tab: 'works' });
  const zip = REPORTS_ZIP();
  const other = Uint8Array.from([1, 2, 3]);
  env.drop('gmWorks', [fileOf('보고서.zip', zip), fileOf('보고서_2.zip', zip, 'application/zip'),
    fileOf('별첨.pdf', other), fileOf('별첨.pdf', other.slice().reverse())]);
  await settle();
  assert.deepEqual(env.work.files.map((f) => f.name), ['보고서.zip', '별첨.pdf', '별첨_2.pdf']);
  assert.equal(env.work.consult.works.length, 4);
});

test('대면 단가를 서면에 가져오지 않고 배정이 바뀌면 이전 합계를 지운다', () => {
  const m = blankConsult();
  for (const title of ['가', '나', '다', '라']) addWork(m, { report: title });
  const e = addExpert(m, { name: '갑', grade: 'AAA' });
  e.works = m.works.map((w) => w.id);
  const face = consultAuto({ method: '대면', cases: casesFrom(m) }, m).draft;
  assert.equal(face.fee, 1600000);
  const written = consultAuto({ ...face, method: '서면', cases: casesFrom(m, {}, { written: true }) }, m).draft;
  assert.deepEqual([written.unit, written.fee], [200000, 800000]);
  e.works = [];
  const cleared = consultAuto({ ...written, cases: casesFrom(m) }, m).draft;
  assert.deepEqual([cleared.expert, cleared.fee, cleared.cases], ['갑', 0, []]);
});

test('자문위원 탭 — Claude 로 읽지 못하면 붙여 넣은 글을 규칙으로 읽고 그렇다고 말한다, 아무도 못 찾으면 직접 더하라고 한다', async () => {
  const env = boot({ tab: 'experts', read: async () => { throw new Error('Claude 연결이 없습니다'); } });
  env.paste(env.doc.body, '백준식\tHD한국조선해양\t팀장\tbjs@hd.com\n전현진 현대글로비스 책임');
  await settle();
  assert.deepEqual(env.work.consult.experts.map((e) => [e.name, e.org, e.title, e.email]), [['백준식', 'HD한국조선해양', '팀장', 'bjs@hd.com'], ['전현진', '현대글로비스', '책임', '']]);
  // 상태 줄은 읽는 동안 줄과 함께 다시 그려진다 — 볼 때마다 다시 찾는다.
  const status = () => env.$('#gmExperts [data-status="experts"]');
  assert.match(status().textContent, /자문위원 2명을 더했습니다 · Claude 로 읽지 못해 줄마다 나눠 넣었습니다 — 확인해 주세요\(Claude 연결이 없습니다\)/);
  assert.ok(status().classList.contains('warn'));
  env.paste(env.doc.body, '이 글에는 사람 이름이 없습니다 그냥 문장\n그냥 설명하는 문장입니다.');
  await settle();
  assert.match(status().textContent, /자문위원 정보를 뽑지 못했습니다 — 위원 추가로 적어 주세요/);
  assert.ok(status().classList.contains('bad'));
  // 같은 사람을 다시 붙여 넣으면 늘지 않는다
  env.paste(env.doc.body, '백준식\tHD한국조선해양\t팀장');
  await settle();
  assert.equal(env.work.consult.experts.length, 2);
});

test('자문위원 탭 — 파일·ZIP 을 넣으면 줄로 보이고 그림·PDF 는 다섯 장씩 읽힌다. 정보를 뽑는 재료라 공문에는 올리지 않는 것이 기본(hold)', async () => {
  const asked = [];
  const env = boot({ tab: 'experts', read: async (src) => { asked.push(src.files.map((f) => f.name)); return asked.length === 1 ? READ_ROWS : [{ name: '김종훈', org: '충남대학교', title: '교수' }]; } });
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
  const zip = buildZip(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => ({ name: `이력서/${n}.pdf`, data: `%PDF ${n}` })).concat([{ name: '메모.xyz', data: '?' }]));
  env.drop('gmExperts', [fileOf('이력서.zip', zip), fileOf('명단.png', png, 'image/png')]);
  await settle(60);
  assert.deepEqual(env.work.files.map((f) => [f.name, f.consult, f.hold]), [['이력서.zip', 'experts', true], ['명단.png', 'experts', true]]);
  assert.deepEqual(asked, [['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf', 'e.pdf'], ['f.pdf', '명단.png']]);
  assert.deepEqual(env.work.consult.experts.map((e) => e.name), ['백준식', '전현진', '김종훈']);
  assert.match(env.$('#gmExperts [data-status="experts"]').textContent, /자문위원 3명을 더했습니다 · 메모\.xyz 은\(는\) 글자를 읽지 못하는 형식입니다/);
  assert.deepEqual(env.$$('#gmExperts .gmc-src').map((li) => li.dataset.src), ['이력서.zip', '명단.png']);
  assert.equal(env.$$('#gmExperts .gmc-file').length, 7);
  assert.equal(env.$$('#gmExperts .gmc-file select').length, 0, '자문위원 탭의 파일에는 건 메뉴가 없다');
  assert.ok(!env.$('#gmExperts [data-act="attach"]').checked);
  // 붙여 넣은 그림(이름 없는 image.png)은 이름을 붙여 넣는다
  env.paste(env.doc.body, '', [fileOf('image.png', png, 'image/png')]);
  await settle(40);
  assert.equal(env.work.files.at(-1).name, '붙여넣은그림_2026-12-14.png');
});

test('사람이 두 탭에서 고치기 전에는 초안의 자문 건 표를 그대로 비춘다 — 표가 바뀌면 따라가고, 한 번 고치면 모형이 원본이 된다. 다시 읽은 문서의 사람은 얹는다', () => {
  const cases = [{ name: '조민철', org: 'KOMSA', title: '부장', email: '', topic: '', report: '', fee: null }];
  const env = boot({ tab: 'experts', work: { draft: { unit: null, cases }, files: [], touched: [] } });
  assert.deepEqual(env.$$('#gmExperts .gmc-experts [data-f="name"]').map((n) => n.value), ['조민철']);
  assert.equal(env.work.consult.edited, false);
  assert.equal(env.changes.length, 0, '비추기만 할 때는 초안을 건드리지 않는다');
  // 참고 문서를 다시 읽어 표가 바뀌었다(아직 고치지 않음)
  env.work.draft.cases = [...cases, { name: '박혜리', org: 'KMI', title: '실장', email: '', topic: '검토', report: 'IMO 문서', fee: 100000 }];
  env.box.update();
  assert.deepEqual(env.$$('#gmExperts .gmc-experts [data-f="name"]').map((n) => n.value), ['조민철', '박혜리']);
  assert.deepEqual(env.work.consult.works.map((w) => [w.report, w.topic, w.fee]), [['IMO 문서', '검토', 100000]], '문서의 보고서 이름은 손으로 더한 건이 된다');
  env.box.absorbRead('consult', env.work, [{ name: '무시됨' }]);
  assert.equal(env.work.consult.experts.length, 2, '고치기 전에는 얹지 않는다(표를 비출 뿐이다)');
  // 한 번 고친다
  env.type(env.$$('#gmExperts .gmc-experts [data-f="title"]')[0], '본부장');
  assert.equal(env.work.consult.edited, true);
  assert.equal(env.work.draft.cases[0].title, '본부장');
  env.work.draft.cases = [{ name: '다른 표' }];
  env.box.update();
  assert.deepEqual(env.work.consult.experts.map((e) => e.name), ['조민철', '박혜리'], '고친 뒤에는 초안의 표가 바뀌어도 모형이 원본이다');
  // 문서를 더 넣어 다시 읽었다 — 새 사람만 얹고 표를 다시 쓴다
  env.box.absorbRead('consult', env.work, [{ name: '조민철', email: 'jo@komsa.kr' }, { name: '최정환', org: '한국해양대학교', title: '교수' }]);
  assert.deepEqual(env.work.draft.cases.map((r) => [r.name, r.email]), [['조민철', 'jo@komsa.kr'], ['박혜리', ''], ['최정환', '']]);
  // 저장소에서 읽어 온 모형(평범한 객체)도 그대로 쓴다
  const again = boot({ tab: 'experts', work: { draft: { cases: [] }, files: [], touched: [], consult: JSON.parse(JSON.stringify(env.work.consult)) } });
  assert.deepEqual(again.$$('#gmExperts .gmc-experts [data-f="name"]').map((n) => n.value), ['조민철', '박혜리', '최정환']);
});

/* ------------------------------------------------------------ 메일에 붙일 파일 */

test('메일에 붙일 올린 파일(2026-12-14 "보고서에 메일 붙여야지.") — 자문 파일 탭의 파일은 붙이는 것이 기본, 자문위원 탭의 이력은 켜야 붙는다. 줄의 메일 첨부를 끄면 빠지고 공문 첨부와는 따로다', async () => {
  const { mailOn, mailFilesOf } = await import('../src/consult.js');
  assert.deepEqual([mailOn({ consult: 'works' }), mailOn({ consult: 'experts' }), mailOn({ consult: 'works', mail: false }), mailOn({ consult: 'experts', mail: true }), mailOn({})], [true, false, false, true, false]);
  const env = boot();
  const pdf = new TextEncoder().encode('%PDF-1.4 report');
  env.drop('gmWorks', [fileOf('자문자료.zip', REPORTS_ZIP(), 'application/zip'), fileOf('근거 보고서.pdf', pdf, 'application/pdf')]);
  env.drop('gmExperts', []);
  await settle();
  env.work.files.push({ name: '견적서.png', type: 'image/png', size: 3, dataUrl: 'data:image/png;base64,AAAA' });   // 참고 문서로 읽은 파일 — 메일에 붙지 않는다
  assert.deepEqual(mailFilesOf(env.work).map((f) => [f.name, f.type, f.size > 0, f.dataUrl.startsWith('data:')]), [['자문자료.zip', 'application/zip', true, true], ['근거 보고서.pdf', 'application/pdf', true, true]]);
  const boxes = () => env.$$('#gmWorks [data-act="mail"]');
  assert.deepEqual(boxes().map((b) => b.checked), [true, true]);
  const n = env.changes.length;
  boxes()[0].checked = false;
  boxes()[0].dispatchEvent(new env.window.Event('change', { bubbles: true }));
  assert.deepEqual(mailFilesOf(env.work).map((f) => f.name), ['근거 보고서.pdf']);
  assert.deepEqual(env.work.files.slice(0, 2).map((f) => [f.mail, !!f.hold]), [[false, false], [undefined, false]], '공문 첨부는 그대로다');
  assert.deepEqual(env.changes.slice(n), [{ files: false }], '공문의 첨부 목록은 다시 짓지 않는다');
  assert.deepEqual(boxes().map((b) => b.checked), [false, true]);
  assert.deepEqual(mailFilesOf(null), []);
  // 바이트가 사라진 파일은 붙이지 못한다
  env.work.files = env.work.files.map(({ dataUrl, ...rest }) => rest);
  assert.deepEqual(mailFilesOf(env.work), []);
});

/* ------------------------------------------------------------ 등급별 자문료 · 서면 건당 20만원 */

test('자문료 기준(2026-12-14 "자문 위원별로 선택할 수 있게 해줘, 다만 서면은 건당 20이야") — 등급 넷의 시간당 금액, 서면은 건당 20만원', async () => {
  const { GRADES, WRITTEN_FEE, gradeOf, gradeFee, isWritten, hoursOf } = await import('../src/consultfee.js');
  assert.deepEqual(GRADES.map((g) => [g.id, g.rate]), [['S', 500000], ['AAA', 400000], ['AA', 300000], ['A', 200000]]);
  assert.ok(GRADES.every((g) => g.who.length > 10), '등급마다 기준 글이 있다');
  assert.equal(WRITTEN_FEE, 200000);
  assert.deepEqual([gradeOf(' aaa ')?.id, gradeOf('B'), gradeOf('')], ['AAA', null, null]);
  assert.deepEqual([gradeFee('AAA'), gradeFee('AA', 2), gradeFee('A', 1.5), gradeFee('S', 0), gradeFee('', 3)], [400000, 600000, 300000, 500000, null]);
  assert.deepEqual([hoursOf(null), hoursOf(2.5), hoursOf(-1)], [1, 2.5, 1]);
  assert.deepEqual([isWritten({ method: '서면' }), isWritten({ method: '대면' }), isWritten({})], [true, false, false]);
});

test('자문 건 표의 금액 — 건에 적은 비용이 먼저, 없으면 그 사람의 등급(시간당 × 자문 시간), 그것도 없으면 비워 건당 자문료. 서면이면 등급을 보지 않는다', async () => {
  const { setHours } = await import('../src/consult.js');
  const m = blankConsult();
  const w1 = addWork(m, { report: 'A 보고서' });
  const w2 = addWork(m, { report: 'B 보고서', fee: 150000 });
  const gap = addExpert(m, { name: '갑', grade: 'aaa' });
  const eul = addExpert(m, { name: '을' });
  const byeong = addExpert(m, { name: '병', grade: 'S' });
  for (const e of [gap, eul]) for (const w of [w1, w2]) toggleExpertWork(m, e.id, w.id);
  assert.equal(gap.grade, 'AAA');
  const fees = (ctx) => casesFrom(m, {}, ctx).map((r) => [r.name, r.report, r.fee]);
  assert.deepEqual(fees(), [['갑', 'A 보고서', 400000], ['갑', 'B 보고서', 150000], ['을', 'A 보고서', null], ['을', 'B 보고서', 150000]]);
  assert.deepEqual(consultStats(m).idle, [byeong.name]);
  assert.equal(setHours(m, '2시간'), 2);
  assert.deepEqual(fees().map((r) => r[2]), [800000, 150000, null, 150000], '배정된 건에만 자문 시간을 곱한다');
  assert.deepEqual(fees({ written: true }).map((r) => r[2]), [200000, 200000, 200000, 200000], '서면은 등급과 기존 금액에 관계없이 20만원이다');
  assert.deepEqual([setHours(m, ''), setHours(m, 1.5), setHours(m, 'x')], [null, 1.5, null]);
  setExpert(m, gap.id, { grade: 'zz' });
  assert.equal(gap.grade, '', '모르는 등급은 비운다');
  // 저장소를 다녀와도 등급·자문 시간이 남는다
  setExpert(m, gap.id, { grade: 'AA' });
  setHours(m, 3);
  const back = normalizeConsult(JSON.parse(JSON.stringify(m)));
  assert.deepEqual([back.hours, back.experts.map((e) => e.grade)], [3, ['AA', '', 'S']]);
  // 서면은 각 줄에 20만원을 확정하고 예산은 그 합이다.
  const d = consultAuto({ method: '서면', unit: null, fee: null, expert: '', affiliation: '', subject: 'x', cases: casesFrom(m, {}, { written: true }) }).draft;
  assert.deepEqual([d.unit, d.fee], [200000, 800000]);
  assert.equal(consultAuto({ method: '서면', unit: 300000, cases: [] }).draft.unit, 300000);
  assert.equal(consultAuto({ method: '서면', unit: null, cases: [] }, { touched: ['unit'] }).draft.unit, null, '사람이 비운 건당 자문료는 다시 채우지 않는다');
  assert.equal(consultAuto({ method: '대면', unit: null, cases: [] }).draft.unit, null, '대면·온라인에는 처음 값이 없다');
});

test('자문위원 탭 — 사람마다 등급을 고르면 표의 금액이 따라가고, 자문 시간을 곱한다. 자문 방식을 서면으로 바꾸면(다른 탭) 등급을 보지 않게 표를 다시 쓴다', () => {
  const work = { draft: { method: '대면', unit: null, cases: [] }, files: [], touched: [] };
  const env = boot({ tab: 'experts', work });
  assert.equal(env.$('#gmExperts .gmc-rate'), null, '자문위원이 없으면 자문료 줄이 없다');
  env.$('#gmExperts [data-act="add-expert"]').click();
  env.type(env.$('#gmExperts .gmc-experts [data-f="name"]'), '백준식');
  const grade = () => env.$('#gmExperts .gmc-experts select[data-f="grade"]');
  assert.deepEqual([...grade().options].map((o) => o.textContent), ['등급', 'S', 'AAA', 'AA', 'A']);
  assert.match(grade().options[2].title, /^AAA급 · 시간당 40만원 — .*4년제 대학 조교수/);
  assert.match(env.$('#gmExperts [data-rate-note]').textContent, /^대면·온라인 자문 — 등급의 시간당 금액 × 자문 시간/);
  assert.match(env.$('#gmExperts .gmc-grades').textContent, /S 시간당 50만원[\s\S]*A 시간당 20만원[\s\S]*서면 등급과 무관하게 건당 20만원/);
  env.type(grade(), 'AAA');
  assert.equal(work.consult.experts[0].grade, 'AAA');
  assert.deepEqual(work.draft.cases.map((r) => [r.name, r.fee]), [['백준식', 400000]]);
  assert.equal(grade().value, 'AAA');
  assert.match(grade().title, /^AAA급 — 시간당 400,000원 × 1시간 = 400,000원/);
  const hours = env.$('#gmExperts [data-hours]');
  hours.focus();
  env.type(hours, '2');
  assert.equal(env.$('#gmExperts [data-hours]'), hours, '자문 시간을 쓰는 동안 줄을 다시 그리지 않는다');
  assert.deepEqual([work.consult.hours, work.draft.cases[0].fee], [2, 800000]);
  assert.match(grade().title, /× 2시간 = 800,000원/);
  // 자문 내역 탭에서 자문 방식을 서면으로 바꿨다 — 패널이 다시 그리라고 부른다
  work.draft.method = '서면';
  const before = env.changes.length;
  env.box.update();
  assert.equal(work.draft.cases[0].fee, 200000, '서면은 20만원으로 고정한다');
  assert.equal(env.changes.length, before + 1, '표를 다시 썼다고 패널에 한 번 알린다');
  assert.match(env.$('#gmExperts [data-rate-note]').textContent, /^서면 자문 — 등급과 무관하게 건당 200,000원/);
  assert.equal(env.$('#gmExperts [data-hours]'), null, '서면이면 자문 시간 칸이 없다');
  assert.ok(grade().classList.contains('off'));
  assert.equal(grade().value, 'AAA', '고른 등급은 남는다');
  assert.match(grade().title, /^서면 자문은 등급과 무관하게 건당 200,000원입니다 \(AAA급은 대면·온라인 자문일 때 씁니다\)/);
  env.box.update();
  assert.equal(env.changes.length, before + 1, '같은 표면 다시 알리지 않는다');
  work.draft.method = '온라인';
  env.box.update();
  assert.equal(work.draft.cases[0].fee, 800000);
});

// 2026-12-19 사용자 지정: "사람만 다르고 동일한 자문 카드를 그대로 생성할 수 있게 해줘. 그럴경우 자문서류나, 자문의견서 등이 동일하고 추가로 참여하는 사람 어떤 자문문서인지 공문을 작성할 수 있도록"
test('위원 추가 카드(addExpertsWork)는 원 카드를 적어 둔다 — id · 이름 · 주제 · [자문N] 문건 · 원 카드의 공문 기록(사본). 위원 추가 카드에서 또 만들면 같은 원 카드. 자문 파일·메일 첨부는 원 카드와 같다', () => {
  const consult = { ...blankConsult(), edited: true };
  addFiles(consult, 'works', [{ src: '선적 전 점검.pdf' }, { src: '화재 예방.pdf' }]);
  consult.works[1].topic = '화재 예방 검토';
  addFiles(consult, 'experts', [{ src: '이력.pdf' }]);
  addExpert(consult, { name: '김위원' });
  const docs = { before: { at: '2026-12-14', docNo: 'HER-1', by: 'user' } };
  const files = [
    { name: '선적 전 점검.pdf', consult: 'works', dataUrl: 'data:,a' }, { name: '화재 예방.pdf', consult: 'works', dataUrl: 'data:,b' },
    { name: '이력.pdf', consult: 'experts', dataUrl: 'data:,c' },
  ];
  const work = { card: { id: 'consult:a', name: '', docs }, consult, draft: { subject: '선적 전 점검\n화재 예방', cases: casesFrom(consult) }, files };
  const w = addExpertsWork(work, { id: 'consult:b', name: '선적 전 점검 외 1건 (위원 추가)' }, { title: '선적 전 점검 외 1건' });
  assert.deepEqual(w.card, { id: 'consult:b', name: '선적 전 점검 외 1건 (위원 추가)', from: {
    id: 'consult:a', name: '선적 전 점검 외 1건', subject: '선적 전 점검\n화재 예방', works: ['[자문1] 선적 전 점검', '[자문2] 화재 예방 검토'], docs,
  } });
  assert.notEqual(w.card.from.docs, docs, '사본 — 원 카드를 고쳐도 따로');
  assert.deepEqual(w.consult.works.map((x) => [x.report, x.topic]), consult.works.map((x) => [x.report, x.topic]), '자문 문건(자문 서류)은 그대로');
  assert.deepEqual(mailFilesOf(w).map((f) => f.name), mailFilesOf(work).map((f) => f.name), '메일 첨부도 원 카드와 같다(위원 이력은 원래 메일에 붙지 않는다)');
  const again = addExpertsWork(w, { id: 'consult:c' }, { title: '선적 전 점검 외 1건 (위원 추가)' });
  assert.deepEqual(again.card.from, w.card.from, '위원 추가 카드에서 또 만들면 같은 원 카드');
  assert.equal(addExpertsWork({ draft: { cases: [] } }, { id: 'x' }).card.from.id, '', '카드가 없는 옛 작업도 던지지 않는다');
});
