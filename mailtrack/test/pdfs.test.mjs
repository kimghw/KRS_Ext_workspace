// 받은 첨부를 PDF 로 저장(pdfs.js — 2026-12-20 사용자 지정: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘" · ZIP 은 "PDF만" ·
// "이건 설치되지 않으면 기존대로 하도록 해줘"). 다리·LibreOffice·브라우저 그림 변환은 가짜로 갈아 끼운다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip } from '../../src/zip.js';
import { createPdfs, digestOf, pdfKind, PDF_RULES } from '../pdfs.js';
import { createVault, memoryBackend } from '../store/vault.js';

const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const PDF = (s) => enc('%PDF-' + s);

/** 가짜 변환기 — office 는 'PDF:' + 원본 글, 이름에 '깨짐' 이 들면 그 파일만 실패. image 는 'IMG:' + 이름. calls 에 부른 이름을 남긴다. */
function converters({ ready = true } = {}) {
  const calls = { office: [], image: [], ready: 0 };
  return {
    calls,
    ready: async () => { calls.ready++; return ready; },
    office: async (files) => {
      calls.office.push(files.map((f) => f.name));
      return files.map((f) => (f.name.includes('깨짐') ? { ok: false, error: 'LibreOffice 가 PDF 를 만들지 못했습니다' } : { ok: true, pdf: PDF(dec(f.bytes)) }));
    },
    image: async (f) => { calls.image.push(f.name); return PDF('IMG:' + f.name); },
  };
}

/** 장부 항목 하나 — 회신 r1(첨부 셋)·r2(거부한 회신)·r3(이름만 있고 금고에 없는 첨부). */
function item(extra = {}) {
  return {
    id: 'I1', closed: false,
    replies: [
      { id: 'r1', kind: 'reply', review: 'accepted', attachments: [
        { id: 'a1', name: '지급서류.hwp', stored: true }, { id: 'a2', name: '의견서.pdf', stored: true }, { id: 'a3', name: '서류.zip', stored: true }, { id: 'a4', name: '통장.jpg', stored: true },
      ] },
      { id: 'r2', kind: 'reply', review: 'rejected', attachments: [{ id: 'b1', name: '다른 일.docx', stored: true }] },
      { id: 'r3', kind: 'reply', review: 'pending', attachments: [{ id: 'c1', name: '큰 파일.docx', stored: false, missing: true }] },
    ],
    ...extra,
  };
}
const zip = buildZip([{ name: '이력서.docx', data: enc('이력서') }, { name: '사본/신분증.png', data: enc('PNG') }, { name: '동의서.pdf', data: PDF('동의서') }, { name: '메모.exe', data: enc('x') }]);
const vaultFiles = [
  { messageId: 'r1', attachmentId: 'a1', name: '지급서류.hwp', bytes: enc('한글') },
  { messageId: 'r1', attachmentId: 'a2', name: '의견서.pdf', bytes: PDF('의견서') },
  { messageId: 'r1', attachmentId: 'a3', name: '서류.zip', bytes: zip },
  { messageId: 'r1', attachmentId: 'a4', name: '통장.jpg', bytes: enc('JPG') },
  { messageId: 'r2', attachmentId: 'b1', name: '다른 일.docx', bytes: enc('다른 일') },
];

test('pdfKind·digestOf — 바꾸는 갈래와 원본 바이트의 SHA-256', async () => {
  assert.deepEqual(['a.PDF', 'b.jpeg', 'c.hwp', 'd.hwpx', 'e.xlsx', 'f.pptx', 'g.zip', 'h.exe', ''].map(pdfKind), ['pdf', 'image', 'office', 'office', 'office', 'office', 'zip', '', '']);
  assert.equal(await digestOf(enc('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('auto — 거부하지 않은 회신의 받아 둔 첨부를(ZIP 안까지) PDF 로: 문서는 다리, 그림은 브라우저, PDF·모르는 형식은 그대로. 한 번 본 첨부는 다시 보지 않는다', async () => {
  const store = createVault(memoryBackend());
  const c = converters();
  const pdfs = createPdfs({ store, ...c, now: () => 1000 });
  const done = [];
  await pdfs.auto([item(), item({ id: 'I2', closed: true })], async (id) => (id === 'I1' ? vaultFiles : []), { done: (n) => done.push(n) });
  assert.deepEqual(c.calls.office, [['지급서류.hwp', '이력서.docx']], '문서는 한 번에, 거부한 회신·닫은 항목·금고에 없는 첨부는 빼고');
  assert.deepEqual(c.calls.image, ['신분증.png', '통장.jpg']);
  assert.deepEqual(done, [4]);
  assert.deepEqual((await store.pdfDigests('I1')).length, 4);
  assert.equal(dec(await pdfs.pdfOf(enc('한글'))), '%PDF-한글');
  assert.equal(dec(await pdfs.pdfOf(enc('이력서'))), '%PDF-이력서', 'ZIP 안의 파일도 원본 바이트로 찾는다');
  assert.equal(await pdfs.pdfOf(PDF('의견서')), null, 'PDF 는 담지 않는다');
  assert.equal(await pdfs.pdfOf(enc('다른 일')), null);
  await pdfs.auto([item()], async () => vaultFiles);
  assert.equal(c.calls.office.length, 1, '이번 패널에서 본 첨부는 다시 풀지 않는다');
  // 패널을 새로 열어도(새 pdfs) 금고에 지금 판으로 담긴 것은 다시 바꾸지 않는다.
  const again = converters();
  await createPdfs({ store, ...again }).auto([item()], async () => vaultFiles);
  assert.deepEqual([again.calls.office, again.calls.image], [[], []]);
});

test('auto — 실행 환경이 없으면(설치 안 함·옛 다리) 아무것도 바꾸지 않고, 다리가 끊기면 담지 않은 채 다음에 다시 한다', async () => {
  const store = createVault(memoryBackend());
  const off = converters({ ready: false });
  let t = 0;
  const pdfs = createPdfs({ store, ...off, now: () => t });
  await pdfs.auto([item()], async () => vaultFiles);
  assert.deepEqual([off.calls.office, off.calls.image, await store.pdfDigests('I1')], [[], [], []]);
  await pdfs.auto([item()], async () => vaultFiles);
  assert.equal(off.calls.ready, 1, '없다고 들으면 5분 동안 다시 묻지 않는다');
  t = 5 * 60_000 + 1;
  await pdfs.auto([item()], async () => vaultFiles);
  assert.equal(off.calls.ready, 2, '5분 뒤에는 다시 묻는다(설치를 마쳤으면 곧 쓴다)');
  assert.equal(await createPdfs({ store }).isReady(), false, '변환기를 받지 못했으면(문서 탭) 언제나 없음');
  // 다리가 끊김 — 던지면 담지 않고 본 것으로 적지 않으며, 그리기마다 되풀이하지 않고 5분 뒤에 다시 한다(2026-12-20 검토).
  const c = converters();
  let broken = true, clock = 0;
  const flaky = createPdfs({ store, ...c, now: () => clock, office: async (files) => { if (broken) throw new Error('로컬 다리에 닿지 않습니다'); return c.office(files); } });
  await flaky.auto([item()], async () => vaultFiles);
  assert.equal(await flaky.pdfOf(enc('한글')), null);
  broken = false;
  await flaky.auto([item()], async () => vaultFiles);
  assert.equal(await flaky.pdfOf(enc('한글')), null, '곧바로는 다시 하지 않는다');
  clock = 5 * 60_000 + 1;
  await flaky.auto([item()], async () => vaultFiles);
  assert.equal(dec(await flaky.pdfOf(enc('한글'))), '%PDF-한글', '5분 뒤에 다시 한다');
});

test('ensure — 파일 하나가 실패하면 그 까닭을 담고 다시 하지 않는다(판을 올리면 다시), 다른 항목에서 바꾼 같은 파일은 이 항목에도 담는다', async () => {
  const store = createVault(memoryBackend());
  const c = converters();
  const pdfs = createPdfs({ store, ...c });
  const got = await pdfs.ensure('I1', [{ name: '깨짐.docx', bytes: enc('x') }, { name: '좋음.docx', bytes: enc('y') }]);
  const bad = got.get(await digestOf(enc('x')));
  assert.deepEqual([bad.state, bad.error, bad.rules], ['failed', 'LibreOffice 가 PDF 를 만들지 못했습니다', PDF_RULES]);
  await pdfs.ensure('I1', [{ name: '깨짐.docx', bytes: enc('x') }]);
  assert.equal(c.calls.office.length, 1, '실패한 것도 다시 하지 않는다');
  await store.putPdf({ ...bad, rules: PDF_RULES - 1 });
  await pdfs.ensure('I1', [{ name: '깨짐.docx', bytes: enc('x') }]);
  assert.equal(c.calls.office.length, 2, '옛 판의 기록이면 다시');
  await pdfs.ensure('I2', [{ name: '좋음 사본.docx', bytes: enc('y') }]);
  assert.equal(c.calls.office.length, 2);
  assert.deepEqual(await store.pdfDigests('I2'), [await digestOf(enc('y'))]);
  await store.removeItem('I1');
  assert.equal(dec(await pdfs.pdfOf(enc('y'))), '%PDF-y', '처음 바꾼 항목을 지워도 남는다');
});

test('zipFiles — 실행 환경이 있으면 PDF 로(ZIP 은 안의 파일마다, 아직 안 바꾼 것은 지금), 바꾸지 못한 것은 원본으로 넣고 적는다. 없으면 예전처럼 원본 그대로', async () => {
  const store = createVault(memoryBackend());
  const c = converters();
  const pdfs = createPdfs({ store, ...c });
  const files = [...vaultFiles.slice(0, 4), { messageId: 'r1', attachmentId: 'a5', name: '깨짐.docx', bytes: enc('z') }];
  const z = await pdfs.zipFiles('I1', files);
  assert.equal(z.pdf, true);
  assert.deepEqual(z.files.map((f) => [f.name, f.attachmentId, dec(f.bytes)]), [
    ['지급서류.pdf', 'a1', '%PDF-한글'], ['의견서.pdf', 'a2', '%PDF-의견서'],
    ['서류_이력서.pdf', 'a3', '%PDF-이력서'], ['서류_사본_신분증.pdf', 'a3', '%PDF-IMG:신분증.png'], ['서류_동의서.pdf', 'a3', '%PDF-동의서'], ['서류_메모.exe', 'a3', 'x'],
    ['통장.pdf', 'a4', '%PDF-IMG:통장.jpg'], ['깨짐.docx', 'a5', 'z'],
  ]);
  assert.deepEqual(z.left, [{ name: '서류_메모.exe', why: 'PDF 로 바꾸지 않는 형식입니다' }, { name: '깨짐.docx', why: 'LibreOffice 가 PDF 를 만들지 못했습니다' }]);
  const off = await createPdfs({ store, ...converters({ ready: false }) }).zipFiles('I1', files);
  assert.deepEqual([off.pdf, off.files, off.left], [false, files, []]);
});

test('onReady — 실행 환경이 있다고 처음 들었을 때 한 번(패널이 첨부 줄을 다시 그린다)', async () => {
  let n = 0;
  const pdfs = createPdfs({ store: createVault(memoryBackend()), ...converters(), onReady: () => { n++; } });
  assert.equal(pdfs.readyNow(), false, '묻기 전에는 모름');
  assert.equal(await pdfs.isReady(), true);
  await pdfs.isReady();
  assert.deepEqual([n, pdfs.readyNow()], [1, true]);
});

test('auto — 할 것이 없던 차례 뒤에도 새로 온 첨부를 바꾼다(차례가 끝난 약속으로 남지 않는다 — 2026-12-20 검토)', async () => {
  const store = createVault(memoryBackend());
  const c = converters();
  const pdfs = createPdfs({ store, ...c });
  await pdfs.auto([{ id: 'I1', replies: [] }], async () => []);
  await pdfs.auto([{ id: 'I1', replies: [] }], async () => []);
  await pdfs.auto([item()], async () => vaultFiles);
  assert.deepEqual(c.calls.office, [['지급서류.hwp', '이력서.docx']]);
});

test('그 파일 탓이 아닌 실패(retry — 다른 바꾸기가 쥠·시간 초과)는 담지 않고 이번 패널에서 두 번까지 다시, 바꾼 PDF 는 실패로 덮지 않는다', async () => {
  const store = createVault(memoryBackend());
  let busy = true;
  const calls = [];
  const office = async (files) => { calls.push(files.length); return files.map((f) => (busy ? { ok: false, error: '다른 PDF 바꾸기가 끝나지 않았습니다', retry: true } : { ok: true, pdf: PDF(dec(f.bytes)) })); };
  const pdfs = createPdfs({ store, ready: async () => true, office, image: async () => PDF('img') });
  const one = { id: 'I1', replies: [{ id: 'r1', kind: 'reply', attachments: [{ id: 'a1', name: '지급서류.hwp', stored: true }] }] };
  const files = async () => [vaultFiles[0]];
  await pdfs.auto([one], files);
  assert.deepEqual(await store.pdfDigests('I1'), [], '담지 않는다');
  await pdfs.auto([one], files);
  await pdfs.auto([one], files);
  await pdfs.auto([one], files);
  assert.equal(calls.length, 3, '처음 + 두 번 다시, 그 뒤에는 다음 패널에서');
  busy = false;
  const fresh = createPdfs({ store, ready: async () => true, office, image: async () => PDF('img') });
  await fresh.auto([one], files);
  assert.equal(dec(await fresh.pdfOf(enc('한글'))), '%PDF-한글');
  // 그 사이 다른 차례가 실패로 끝나도(같은 지문) 바꾼 PDF 를 덮지 않는다.
  await store.putPdf({ itemId: 'I1', digest: await digestOf(enc('z')), name: 'z.docx', state: 'converted', pdf: PDF('z'), rules: PDF_RULES });
  const late = createPdfs({ store, ready: async () => true, office: async () => [{ ok: false, error: '실패' }], image: async () => PDF('img') });
  const got = await late.ensure('I2', [{ name: 'z.docx', bytes: enc('z') }]);
  assert.equal(got.get(await digestOf(enc('z'))).state, 'converted');
});

test('alive — 지웠거나 완료해 파일을 지운 항목에는 담지 않고, 그 사이 담긴 것은 치운다(2026-12-20 검토)', async () => {
  const store = createVault(memoryBackend());
  let open = true;
  const c = converters();
  const pdfs = createPdfs({ store, ...c, alive: () => open });
  await pdfs.auto([item()], async () => { open = false; return vaultFiles; });
  assert.deepEqual(await store.pdfDigests('I1'), [], '바꾸는 사이 완료했으면 담지 않는다');
  await store.putPdf({ itemId: 'I1', digest: 'old', name: 'x.docx', state: 'converted', pdf: PDF('x'), rules: PDF_RULES });
  open = true;
  const sweeping = createPdfs({ store, ...converters(), alive: () => open });
  await sweeping.auto([item()], async () => { open = false; return vaultFiles; });
  assert.deepEqual(await store.pdfDigests('I1'), [], '끝난 뒤 그 항목의 PDF 를 치운다');
  assert.equal(await createPdfs({ store, ...converters(), alive: () => false }).pdfOf(enc('한글'), { name: '지급서류.hwp', owner: 'I1' }), null);
});

test('pdfOf — 저장한 PDF 가 없으면 열 때 바꿔 담는다("미리보기는 PDf 본을 보면 될거 같은데"), 항목·이름을 모르거나 실행 환경이 없으면 null', async () => {
  const store = createVault(memoryBackend());
  const c = converters();
  const pdfs = createPdfs({ store, ...c });
  assert.equal(await pdfs.pdfOf(enc('한글')), null, '어느 항목의 것인지 모르면 바꾸지 않는다');
  assert.equal(dec(await pdfs.pdfOf(enc('한글'), { name: '[첨부3] 지급서류.hwp', owner: 'I1' })), '%PDF-한글');
  assert.deepEqual(c.calls.office, [['[첨부3] 지급서류.hwp']]);
  assert.equal(dec(await pdfs.pdfOf(enc('한글'), { name: '다시.hwp', owner: 'I1' })), '%PDF-한글', '두 번째는 담긴 것');
  assert.equal(c.calls.office.length, 1);
  assert.equal(await pdfs.pdfOf(enc('깨짐'), { name: '깨짐.docx', owner: 'I1' }), null, '바꾸지 못하면 null — 예전처럼 그린다');
  assert.equal(await pdfs.pdfOf(enc('깨짐'), { name: '깨짐.docx', owner: 'I1' }), null);
  assert.equal(c.calls.office.length, 2, '바꾸지 못한 것은 다시 하지 않는다');
  assert.equal(await createPdfs({ store, ...converters({ ready: false }) }).pdfOf(enc('새 파일'), { name: 'a.docx', owner: 'I1' }), null, '설치하지 않은 PC');
});
