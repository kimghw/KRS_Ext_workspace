import test from 'node:test';
import assert from 'node:assert/strict';
import { blankConsult, addExpert, addFiles, casesFrom, mailFilesOf, mergeAll, setFileWork } from '../src/consult.js';
import { consultAuto } from '../src/gongmun.js';
import { consultAttachments, packConsultAttachments, prepareMailPdfs, separateMailWebFiles, toBase64 } from '../src/consultattach.js';
import { buildZip, readZip } from '../src/zip.js';
import { zipList } from '../src/officetext.js';

function put(model, name, data, options = {}) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const rows = name.endsWith('.zip') ? zipList(bytes).map((e) => ({ src: name, path: e.name, size: e.size }))
    : [{ src: name, size: bytes.length }];
  const source = { name, consult: 'works', dataUrl: 'data:application/octet-stream;base64,' + toBase64(bytes), ...options };
  addFiles(model, source.consult, rows);
  return source;
}

const unpack = (file) => readZip(Buffer.from(file.base64, 'base64')).map(({ name, data }) => [name, Buffer.from(data).toString()]);

test('중복 ZIP과 통합본을 제외하고 보고서와 자문의견서의 원본만 4부씩 묶는다', async () => {
  const m = blankConsult();
  const reports = [1, 2, 3, 4].map((n) => ({ name: `[자문${n}] 본문 - 과제${n}.${n === 4 ? 'docx' : 'pdf'}`, data: '본문' + n }));
  const forms = [1, 2, 3, 4].map((n) => ({ name: `[자문${n}] 자문의견서 - 과제${n}.docx`, data: '양식' + n }));
  const zip = buildZip([...reports, ...forms, ...[
    '[통합본] 자문의견서 4건.html', '자문의견서_작성지침_및_요청경위.docx', '자문비_지급서류_및_전문가_이력서.docx',
    '자문 의뢰서.pdf', '자문위원 명단.xlsx', '개인정보 동의서.pdf', '~$복사본.docx', '__MACOSX/._파일', '기타.zip', '참고자료.pdf', 'README.txt',
  ].map((name) => ({ name, data: '제외' }))]);
  const sources = [put(m, '자문자료.zip', zip), put(m, '자문자료_2.zip', zip), put(m, '제외.pdf', '제외', { hold: true }),
    put(m, '프로필.pdf', '위원', { consult: 'experts' })];
  sources[1].dataUrl = sources[1].dataUrl.replace('application/octet-stream', 'application/x-zip-compressed');
  mergeAll(m);
  const groups = consultAttachments(m, sources);
  assert.deepEqual(groups.map(({ label, files, count, original }) => [label, files, count, original]), [
    ['자문 대상 보고서', ['자문자료.zip'], 4, true], ['자문의견서', ['자문자료.zip'], 4, true],
  ]);
  assert.doesNotMatch(JSON.stringify(groups), /dataUrl|base64|제외|_2\.zip/);
  const packed = await packConsultAttachments(groups, sources);
  assert.deepEqual(packed.map((f) => [f.name, f.type]), [['자문 대상 보고서.zip', 'application/zip'], ['자문의견서.zip', 'application/zip']]);
  assert.deepEqual(packed.map(unpack), [reports, forms].map((entries) => entries.map((e) => [e.name, e.data])));
});

test('기존 초안에서 같은 ZIP의 동일한 건을 거듭 배정해도 위원별로 한 번만 계산한다', () => {
  const m = blankConsult();
  const bytes = buildZip([{ name: '보고서.pdf', data: '본문' }]);
  const sources = [put(m, '자료.zip', bytes), put(m, '자료_2.zip', bytes)];
  for (const name of ['갑', '을']) addExpert(m, { name }).works = m.works.map((w) => w.id);
  const cases = casesFrom(m, {}, { sources, written: true });
  assert.deepEqual(cases.map((r) => r.name), ['갑', '을']);
  assert.equal(consultAuto({ method: '서면', cases }, m).draft.fee, 400000);
  assert.equal(m.works.length, 2, '원본은 변경하지 않는다');
  m.works[1].topic = '별도로 요청한 검토';
  assert.equal(casesFrom(m, {}, { sources }).length, 4, '자문 내역이 다르면 별도 건이다');
});

test('공문 첨부와 자문 대상 선택이 바뀌면 반영한다. 한 부면 해당 파일만 올린다', async () => {
  const m = blankConsult();
  const source = put(m, '서류.zip', buildZip([
    { name: '본문/가.pdf', data: '가' }, { name: '본문/나.pdf', data: '나' },
    { name: '양식/자문 의견서 작성양식.hwp', data: '서식' },
  ]), { mail: false });
  setFileWork(m, m.files[0].key, '');
  const groups = consultAttachments(m, [source]);
  assert.deepEqual(groups.map((g) => g.count), [1, 1]);
  const result = await packConsultAttachments(groups, [source]);
  assert.deepEqual(result.map((f) => [f.name, f.type, Buffer.from(f.base64, 'base64').toString()]), [
    ['나.pdf', 'application/pdf', '나'], ['자문 의견서 작성양식.hwp', 'application/x-hwp', '서식'],
  ]);
  source.hold = true;
  assert.deepEqual(consultAttachments(m, [source]), []);
  await assert.rejects(packConsultAttachments(groups, [source]), /원본 파일/);
  assert.deepEqual(await packConsultAttachments([], []), []);
});

test('여러 원본을 묶을 때 폴더 경로를 없애고 동명 파일은 모두 보존한다. 단독 통합본도 지원한다', async () => {
  const m = blankConsult();
  const sources = [put(m, '혼합.zip', buildZip([
    { name: '../가/결과.pdf', data: 'A' }, { name: '나/결과.pdf', data: 'B' },
  ])), put(m, '결과.pdf', 'C'), put(m, '[통합본] 자문의견서 3건.html', 'html')];
  const groups = consultAttachments(m, sources);
  assert.deepEqual(groups[0].files, ['혼합.zip', '결과.pdf']);
  const [reports, form] = await packConsultAttachments(groups, sources);
  assert.deepEqual(unpack(reports), [['결과.pdf', 'A'], ['결과 (2).pdf', 'B'], ['결과 (3).pdf', 'C']]);
  assert.equal(form.type, 'text/html');
  assert.equal(Buffer.from(form.base64, 'base64').toString(), 'html');
});

test('원본이 없거나 ZIP이 손상되거나 항목이 없으면 전체 ZIP을 대신 올리지 않는다', async () => {
  const m = blankConsult();
  const src = put(m, '자료.zip', buildZip([{ name: '보고서.pdf', data: '원본' }]));
  const groups = consultAttachments(m, [src]);
  await assert.rejects(packConsultAttachments(groups, []), /원본 파일/);
  await assert.rejects(packConsultAttachments(groups, [{ ...src, dataUrl: 'data:application/zip;base64,AAAA' }]), /ZIP/);
  const changed = put(blankConsult(), '자료.zip', buildZip([{ name: '다른 문서.pdf', data: '비공개' }]));
  await assert.rejects(packConsultAttachments(groups, [changed]), /파일이 없거나/);
  assert.deepEqual(consultAttachments({ files: [{ tab: 'works', src: '자료.zip', path: '', work: 'w1' }] }, [src]), []);
});

const mailBytes = (f) => Buffer.from(f.dataUrl.split(',')[1], 'base64');
const pdfBytes = (content) => new TextEncoder().encode('%PDF-1.7\n' + content + '\n%%EOF');
const pdfFile = (name, data) => ({ name, size: data.length, arrayBuffer: async () => data.slice().buffer });

test('메일용 PDF만 이름으로 찾아 ZIP의 같은 경로에 넣고 다른 문서·별첨 HTML·원본 ZIP의 바이트를 보존한다', async () => {
  const model = blankConsult();
  const docx = buildZip([{ name: 'word/document.xml', data: '<w:document>양식</w:document>' }]);
  const html = new TextEncoder().encode('\ufeff<!doctype html>\r\n<p>작성용</p>');
  const untouched = pdfBytes('untouched');
  const bytes = buildZip([
    { name: '문건/가.pdf', data: pdfBytes('A'.repeat(1024)) },
    { name: '추가/나.pdf', data: pdfBytes('B'.repeat(2048)) },
    { name: '기타/참고.pdf', data: untouched },
    { name: '양식/자문의견서.docx', data: docx },
    { name: '웹/[통합본] 의견서.html', data: html },
  ]);
  const source = put(model, '자료.zip', bytes, { size: bytes.length });
  const work = { files: [source] };
  const a = pdfBytes('small A'), b = pdfBytes('small B');
  const changes = await prepareMailPdfs(mailFilesOf(work), [pdfFile('나.pdf', b), pdfFile('가.pdf', a)]);
  assert.deepEqual([...changes.keys()], [source.name]);
  source.mailPdfs = changes.get(source.name);
  assert.deepEqual(new Map(source.mailPdfs.map((f) => [f.path, mailBytes(f)])),
    new Map([['문건/가.pdf', Buffer.from(a)], ['추가/나.pdf', Buffer.from(b)]]));
  const [zip, web, ...other] = await separateMailWebFiles(mailFilesOf(work), model);
  assert.deepEqual(other, []);
  assert.equal(zip.name, source.name);
  assert.equal(zip.size, mailBytes(zip).length);
  assert.ok(zip.size < bytes.length);
  assert.deepEqual(readZip(mailBytes(zip)).map(({ name, data }) => [name, data]), [
    ['문건/가.pdf', Buffer.from(a)], ['추가/나.pdf', Buffer.from(b)],
    ['기타/참고.pdf', Buffer.from(untouched)], ['양식/자문의견서.docx', Buffer.from(docx)],
  ]);
  assert.equal(web.name, '[통합본] 의견서.html');
  assert.deepEqual(mailBytes(web), Buffer.from(html));
  assert.deepEqual(mailBytes(source), Buffer.from(bytes));
});

test('메일용 PDF의 이름·형식·크기와 동명 파일 충돌을 확인하고 원본이 바뀌면 이전 사본을 사용하지 않는다', async () => {
  const model = blankConsult();
  const archive = (mark) => buildZip([{ name: '본문/검토.pdf', data: pdfBytes(mark.repeat(256)) }]);
  const source = put(model, '보고서.zip', archive('A'));
  const work = { files: [source] };
  const prepare = (...files) => prepareMailPdfs(mailFilesOf(work), files);
  const small = pdfFile('검토.pdf', pdfBytes('small'));
  await assert.rejects(prepare(pdfFile('다른.pdf', pdfBytes('small'))));
  await assert.rejects(prepare(pdfFile('검토.pdf', new TextEncoder().encode('not a PDF'))));
  await assert.rejects(prepare(pdfFile('검토.pdf', pdfBytes('large'.repeat(100)))));
  await assert.rejects(prepare(small, small));
  const duplicate = put(blankConsult(), '중복.zip', buildZip(['가', '나'].map((dir) =>
    ({ name: dir + '/검토.pdf', data: pdfBytes(dir.repeat(256)) }))));
  await assert.rejects(prepareMailPdfs(mailFilesOf({ files: [duplicate] }), [small]));
  source.mailPdfs = (await prepare(small)).get(source.name);
  const [zip] = await separateMailWebFiles(mailFilesOf(work), model);
  assert.deepEqual(readZip(mailBytes(zip))[0].data, Buffer.from(pdfBytes('small')), 'HTML이 없는 ZIP에도 적용한다');
  source.dataUrl = put(blankConsult(), source.name, archive('B')).dataUrl;
  await assert.rejects(async () => separateMailWebFiles(mailFilesOf(work), model), /원본/);
});

test('메일용 ZIP에 보고서와 의견서의 경로·내용을 보존하고 통합 HTML은 원본 바이트로 따로 붙인다', async () => {
  const m = blankConsult();
  const html = '\ufeff<!doctype html>\r\n<p>의견서</p>';
  const docs = [{ name: '문건/가.pdf', data: '본문' }, { name: '양식/자문의견서.docx', data: '양식' }];
  const zip = buildZip([...docs, { name: '웹/[통합본] 의견서.html', data: html }, { name: '__MACOSX/._양식.htm', data: '무시' }]);
  const files = mailFilesOf({ files: [put(m, '자료.zip', zip), put(m, '제외.zip', zip, { mail: false })] });
  const [rest, form, ...other] = await separateMailWebFiles(files, m);
  assert.deepEqual(other, []);
  assert.deepEqual([rest.name, rest.type, rest.paths], ['자료.zip', 'application/zip', docs.map((e) => e.name)]);
  assert.deepEqual(unpack({ base64: rest.dataUrl.split(',')[1] }), docs.map((e) => [e.name, e.data]));
  assert.equal(rest.size, mailBytes(rest).length);
  assert.deepEqual([form.name, form.type, form.size], ['[통합본] 의견서.html', 'text/html', Buffer.byteLength(html)]);
  assert.deepEqual(mailBytes(form), Buffer.from(html));
  assert.deepEqual(mailBytes(files[0]), Buffer.from(zip));
});

test('메일에 HTML만 든 ZIP은 생략하고, 내용이 다른 동명 파일과 낱개 첨부를 구분한다', async () => {
  const m = blankConsult();
  const zip = buildZip([{ name: '가/폼.HTM', data: 'A' }, { name: '나/폼.htm', data: 'B' }, { name: '다/폼.htm', data: 'B' }]);
  const files = mailFilesOf({ files: [put(m, '웹.zip', zip), put(m, '폼.htm', 'A', { type: 'text/html' }), put(m, '다른.zip', zip)] });
  const result = await separateMailWebFiles(files);
  assert.deepEqual(result.map((f) => [f.name, mailBytes(f).toString()]), [['폼 (2).htm', 'B'], ['폼.htm', 'A']]);
});

test('웹 파일이 없으면 메일에 원본을 그대로 쓰고, 확인한 HTML을 풀지 못하면 중단한다', async () => {
  const m = blankConsult();
  const files = [put(m, '일반.zip', buildZip([{ name: '본문.pdf', data: '본문' }])), put(m, '그대로.txt', '원본')];
  assert.equal(separateMailWebFiles(files, m), files);
  assert.equal(separateMailWebFiles(files), files);
  const broken = [{ name: '미확인.zip', dataUrl: 'data:application/zip;base64,UEsDBA==' }];
  assert.equal(separateMailWebFiles(broken), broken);
  const web = put(m, '웹.zip', buildZip([{ name: '웹.html', data: '' }]));
  await assert.rejects(separateMailWebFiles([web], m), /웹 파일/);
  await assert.rejects(separateMailWebFiles([{ ...web, dataUrl: broken[0].dataUrl }], m), /ZIP/);
});
