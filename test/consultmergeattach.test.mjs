import test from 'node:test';
import assert from 'node:assert/strict';
import { addExpert, addFiles, blankConsult } from '../src/consult.js';
import { consultAttachments, packConsultAttachments, toBase64 } from '../src/consultattach.js';
import { mergeAttachments } from '../src/consultmergeattach.js';
import { mergeCandidates, mergedOrder, selectedParts } from '../src/consultmerge.js';
import { buildZip, readZip } from '../src/zip.js';

const round = () => ({ work: { consult: blankConsult(), files: [], draft: {} }, experts: [], rows: [] });
function put({ work }, name, content, options = {}) {
  const zip = Array.isArray(content);
  const bytes = zip ? buildZip(content.map(([name, data]) => ({ name, data })), { date: new Date(2026, 0, 1) })
    : new TextEncoder().encode(content);
  const file = { name, consult: 'works', dataUrl: 'data:application/octet-stream;base64,' + toBase64(bytes), ...options };
  work.files.push(file);
  return addFiles(work.consult, file.consult, zip ? content.map(([path]) => ({ src: name, path })) : [{ src: name }]);
}
function assign(part, name, ...indices) {
  const model = part.work.consult;
  const expert = addExpert(model, { name });
  expert.works = indices.map(i => model.works[i].id);
  return expert;
}
const packed = ({ groups, sources }) => packConsultAttachments(groups, sources);
const unpack = file => readZip(Buffer.from(file.base64, 'base64')).map(({ name, data }) => [name, Buffer.from(data).toString()]);

test('같은 주소에 같은 문건을 두 번 보냈으면 원본 발송 묶음으로만 라운드를 가린다', () => {
  const email = 'same@example.org';
  const works = [1, 2].map(no => ({card:{id:'consult:'+no,no},project:'가',draft:{cases:[{name:'김위원',email,report:'보고서'}]}}));
  const groups = mergeCandidates(works);
  const parts = selectedParts(groups,new Set(groups.map(g => g.people[0].key)));
  const slots = {'consult:1':{batch:{id:'one'}},'consult:2':{sent:[{batch:'two'}]}};
  const order = mergedOrder(parts,works,slots);
  assert.equal(order(email,['보고서'],'one'),0);
  assert.equal(order(email,['보고서'],'two'),1);
  assert.equal(order(email,['보고서']),-1);
  assert.equal(mergedOrder(parts.slice(1),works,slots)(email,['보고서'],'one'),-1);
});

test('부분 병합은 선택한 건과 연결된 양식만 포함하고 원 카드·공문 첨부 선택은 유지한다', async () => {
  const part = round();
  const [a, b, aForm, bForm, all] = put(part, '자료.zip', [
    ['가.pdf', '가'], ['나.pdf', '나'], ['첫 자문의견서.docx', '갑'], ['둘째 자문의견서.docx', '을'],
    ['자문의견서 및 비용지급서류 작성.html', '통합'], ['개인정보 동의서.pdf', '개인'],
  ]);
  aForm.opinionFor = a.work;
  bForm.opinionFor = b.work;
  all.opinionFor = 'all';
  put(part, '제외.pdf', '제외', { hold: true });
  put(part, '위원 목록.pdf', '위원', { consult: 'experts' });
  assign(part, '갑', 0);
  part.experts.push(assign(part, '을', 1, 2));
  const before = structuredClone(part);
  const result = mergeAttachments([part]);
  assert.deepEqual(result.sources.map(f => f.name), ['자료.zip']);
  assert.deepEqual(result.groups.map(g => [g.label, g.count]), [['자문 대상 보고서', 1], ['자문의견서', 1]]);
  assert.deepEqual((await packed(result)).map(f => [f.name, Buffer.from(f.base64, 'base64').toString()]),
    [['나.pdf', '나'], ['둘째 자문의견서.docx', '을']]);
  assert.deepEqual(part, before);
});

test('복사된 ZIP에서 각자 맡은 본문과 옛 양식의 경로를 합치고, 같은 이름이지만 내용이 다른 ZIP은 따로 읽는다', async () => {
  function partOf(name, body, i) {
    const part = round();
    put(part, name, [
      ['[자문4] 본문 - 가.pdf', body], ['[자문2] 본문 - 나.pdf', 'B'],
      ['[자문4] 자문의견서 - 가.docx', '양식' + body], ['[자문2] 자문의견서 - 나.docx', '양식B'],
      ['[통합본] 자문의견서 2건.html', '통합'],
    ]);
    part.experts.push(assign(part, '위원', i));
    return part;
  }
  const a = partOf('자료.zip', 'A', 0), b = partOf('복사.zip', 'A', 1);
  b.work.files[0].dataUrl = b.work.files[0].dataUrl.replace('application/octet-stream', 'application/zip');
  const result = mergeAttachments([a, structuredClone(a), b, partOf('자료.zip', 'C', 0)]);
  assert.deepEqual(result.sources.map(f => f.name), ['자료.zip', '자료 (2).zip']);
  assert.deepEqual(result.groups.map(g => g.count), [3, 3]);
  const [reports, forms] = await packed(result);
  assert.deepEqual(unpack(reports), [['[자문4] 본문 - 가.pdf', 'A'], ['[자문2] 본문 - 나.pdf', 'B'], ['[자문4] 본문 - 가 (2).pdf', 'C']]);
  assert.deepEqual(unpack(forms).map(([, data]) => data), ['양식A', '양식B', '양식C']);
});

test('미리보기는 저장된 첨부를 복원한다. 누락된 원본을 동명 파일로 대체하거나 크기만으로 합치지 않는다', async () => {
  const a = round();
  put(a, '보고서.pdf', 'A');
  put(a, '제외.pdf', '제외', { hold: true });
  put(a, '이력서.pdf', '위원', { consult: 'experts' });
  a.experts.push(assign(a, '갑', 0, 1));
  const b = structuredClone(a);
  b.work.draft.attach = [...consultAttachments(b.work.consult, b.work.files), { label: '이력서', files: ['이력서.pdf'] }];
  b.work.files = undefined;
  const preview = mergeAttachments([a, b]);
  assert.deepEqual(preview.groups.map(g => g.count), [2]);
  assert.doesNotMatch(JSON.stringify(preview.groups), /dataUrl|제외|이력서/);
  await assert.rejects(packed(preview), /원본 파일/);
  b.work.files = structuredClone(a.work.files);
  assert.deepEqual(mergeAttachments([a, b]).groups.map(g => g.count), [1]);
  b.work.files[0].dataUrl = 'data:application/pdf;base64,Qg==';
  const [file] = await packed(mergeAttachments([a, b]));
  assert.deepEqual(unpack(file), [['보고서.pdf', 'A'], ['보고서 (2).pdf', 'B']]);
});

test('옛 표의 대상과 내역으로 배정을 복원하고, 개별 양식이 없는 라운드의 통합본도 포함한다', async () => {
  const a = round(), b = round();
  put(a, '가.pdf', '가');
  put(a, '자문의견서.docx', 'DOCX');
  a.experts.push(assign(a, '갑', 0));
  put(b, '나.pdf', '나');
  put(b, '자문의견서 및 비용지급서류 작성.html', 'HTML');
  assert.deepEqual(mergeAttachments([b]), { groups: [], sources: [] });
  b.rows.push({ name: '을', report: '나' });
  const [, forms] = await packed(mergeAttachments([a, b]));
  assert.deepEqual(unpack(forms).map(([, data]) => data), ['DOCX', 'HTML']);
});
