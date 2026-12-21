import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConsultText, askConsultReceipt, signatureMark, copyMarks } from '../src/consultreceipt.js';
import { pageLayout, pdfLayout } from '../doctext/browser.js';

test('PDF의 글자 층을 읽고 지급 양식의 사본 쪽만 OCR한다. 신뢰도가 낮은 사진은 수신 근거가 아니다', async () => {
  const form = '전문가 이력서 및 개인정보 이용 동의서 '.repeat(12);
  const input = { name: '회신.pdf', bytes: new Uint8Array([1]) };
  let rendered = 0;
  const engines = {
    pdfText: async () => ({ pages: [form] }),
    pdfPageImages: async () => { rendered++; return ['text', 'copies']; },
    ocrImages: async images => {
      assert.deepEqual(images, ['copies']);
      return [{ text: '사본 확인', confidence: 93 }];
    },
  };
  assert.equal(await readConsultText(input, engines), form.trim());
  assert.equal(rendered, 0);
  engines.pdfText = async () => ({ pages: [form, '신분증 사본 · 통장 사본'] });
  assert.match(await readConsultText(input, engines), /사본 확인/);
  assert.equal(rendered, 1);
  engines.ocrImages = async () => [{ text: '불명확', confidence: 10 }];
  assert.equal(await readConsultText({ ...input, name: '통장.jpg' }, engines), '');
});

test('회신 확인은 네이티브 Claude CLI만 이용하고 유효한 항목만 받는다', async t => {
  const before = globalThis.chrome;
  t.after(() => { if (before) globalThis.chrome = before; else delete globalThis.chrome; });
  const checks = [{ slot: 1, state: 'received', source: 1 }];
  const calls = [];
  let result = { ok: true, data: { checks } };
  globalThis.chrome = { runtime: { sendNativeMessage: async (_, msg) => { calls.push(msg); return result; } } };
  assert.deepEqual(await askConsultReceipt('검사'), { checks });
  assert.deepEqual(calls, [{ task: 'consultReceipt', input: '검사' }]);
  result = { ok: true, data: { checks: [...checks, { state: 'invalid' }] } };
  await assert.rejects(askConsultReceipt('검사'), /Claude CLI/);
  result = { ok: false, error: '테스트 오류' };
  await assert.rejects(askConsultReceipt('검사'), /Claude CLI/);
  assert.equal(calls.length, 3);
});

// ---- 자문의견서 PDF 의 서명란(2026-12-18 fable·astra 와 정함 — 이 PC 에서 재고 그림은 보내지 않는다) ----
// 공문 탭의 자문의견서 양식(review.js reportPdf)이 그리는 점수 요약 쪽: '자문위원 성명'(L) | 이름 | '서명'(L+241) | 칸 L+306..L+507(201×51),
// 그린 서명은 칸 안의 그림(189×43 에 맞춤), 친 서명은 칸 가운데 글자. y 는 PDF 좌표(아래가 0) — 위에서 600pt 인 줄이면 이름표의 바탕선이 213.
const H = 841.89, L = 44, TOP = 600, BASE = H - (TOP + 28.8);
const label = (str, x, w = 19.2) => ({ str, x, y: BASE, w, h: 9.6 });
const row = [label('자문위원 성명', 57), { str: '가상인', x: 190, y: BASE, w: 33, h: 11 }, label('서명', L + 241 + 32.5 - 9.6)];
const inkImage = { x: L + 312 + 8, y: H - (TOP + 47), w: 172, h: 43 };

test('서명란 재기 — 그린 서명·친 서명은 있음, 빈 칸·(인)만은 없음, 이름표 줄이 없으면(스캔본·다른 양식) 모름', () => {
  assert.equal(signatureMark([{ texts: row, images: [inkImage] }]), true, '그린 서명(그림)');
  assert.equal(signatureMark([{ texts: [...row, { str: '가상인', x: 420, y: BASE - 0.8, w: 36, h: 12 }], images: [] }]), true, '친 서명(글자)');
  assert.equal(signatureMark([{ texts: row, images: [] }]), false, '빈 칸');
  assert.equal(signatureMark([{ texts: [...row, { str: '(인)', x: 440, y: BASE, w: 20, h: 12 }], images: [] }]), false, '(인)만 있으면 빈 칸');
  // 글꼴에 없는 글자를 그린 작은 그림(글자 크기 정사각형)은 서명이 아니다. 칸 밖(이름 칸·위 종합 의견 칸)의 그림·글자도 아니다.
  assert.equal(signatureMark([{ texts: row, images: [{ x: 430, y: BASE - 2, w: 12, h: 12 }] }]), false, '작은 글자 그림');
  assert.equal(signatureMark([{ texts: row, images: [{ x: 150, y: BASE - 10, w: 80, h: 30 }, { x: 360, y: BASE + 60, w: 120, h: 30 }] }]), false, '칸 밖');
  assert.equal(signatureMark([{ texts: [label('서명', 300)], images: [inkImage] }]), null, "'자문위원 성명' 이 같은 줄에 없으면 우리 양식이 아니다");
  assert.equal(signatureMark([{ texts: [label('자문위원', 57), label('성명', 100), ...row.slice(1)], images: [inkImage] }]), true, '이름표가 조각나도');
  assert.equal(signatureMark([{ texts: [label('성명', 262), label('서명', 401)], images: [inkImage] }]), null, "지급 서류의 '성명 · 서명' 줄은 의견서가 아니다");
  assert.equal(signatureMark([{ texts: [{ str: '스캔한 쪽', x: 0, y: 0, w: 1, h: 1 }], images: [{ x: 0, y: 0, w: 595, h: 842 }] }]), null, '스캔본');
  assert.equal(signatureMark([]), null);
  // 여러 쪽 — 요약 쪽(마지막 본문 쪽)에서 찾는다.
  assert.equal(signatureMark([{ texts: [], images: [] }, { texts: row, images: [inkImage] }]), true);
});

test('readConsultText — sign 을 달라고 하면 { text, sign } 으로 값만 따로, 아니면 지금처럼 글자만. 재다가 실패하면 모름', async () => {
  const page = '[자문1] 자문의견서 '.repeat(10);
  const engines = { pdfText: async () => ({ pages: [page] }), pdfPageImages: async () => [], ocrImages: async () => [], pdfLayout: async () => [{ texts: row, images: [inkImage] }] };
  const input = { name: '[자문1] 화재 예방_평가결과.pdf', bytes: new Uint8Array([1]) };
  assert.equal(await readConsultText(input, engines), page.trim(), '받을 것 확인(asks.js)처럼 sign 을 묻지 않으면 글자만');
  assert.deepEqual(await readConsultText({ ...input, sign: true }, engines), { text: page.trim(), sign: true });
  assert.deepEqual(await readConsultText({ ...input, sign: true }, { ...engines, pdfLayout: async () => { throw new Error('pdf.js'); } }), { text: page.trim(), sign: null });
  assert.deepEqual(await readConsultText({ ...input, sign: true }, { ...engines, pdfLayout: undefined }), { text: page.trim(), sign: null });
  assert.deepEqual(await readConsultText({ name: '사진.jpg', bytes: new Uint8Array([1]), sign: true }, { ...engines, ocrImages: async () => [] }), { text: '', sign: null }, 'PDF 가 아니면 재지 않는다');
});

test('pageLayout — 그림의 자리는 save·restore·transform·폼 행렬을 따라 잰다', () => {
  const OPS = { save: 10, restore: 11, transform: 12, paintImageXObject: 85, paintFormXObjectBegin: 74, paintFormXObjectEnd: 75 };
  const out = pageLayout(
    { items: [{ str: '서명', transform: [9.6, 0, 0, 9.6, 307.9, 213.09], width: 19.2, height: 9.6 }, { str: ' ', transform: [1, 0, 0, 1, 0, 0] }] },
    { fnArray: [10, 12, 85, 11, 74, 10, 12, 85, 11, 75, 85], argsArray: [[], [172, 0, 0, 43, 364, 198.89], [], [], [[1, 0, 0, 1, 100, 50], null], [], [20, 0, 0, 10, 0, 0], [], [], [], []] },
    OPS);
  assert.deepEqual(out.texts, [{ str: '서명', x: 307.9, y: 213.09, w: 19.2, h: 9.6 }]);
  assert.deepEqual(out.images, [{ x: 364, y: 198.89, w: 172, h: 43 }, { x: 100, y: 50, w: 20, h: 10 }, { x: 0, y: 0, w: 1, h: 1 }]);
});

/** 자문의견서 요약 쪽을 흉내 낸 작은 PDF — 한글은 Identity-H 글꼴 + ToUnicode(글꼴 파일 없음 — 글자 층만), 서명은 그림 XObject 또는 글자. */
function opinionPdf({ ink = false, typed = '' } = {}) {
  const chars = [...new Set([...'자문위원 성명가상인서명' + typed])];
  const cid = (s) => [...s].map((c) => (chars.indexOf(c) + 1).toString(16).padStart(4, '0')).join('');
  const tj = (s, x, y, size) => `BT /KR ${size} Tf 1 0 0 1 ${x} ${y} Tm <${cid(s)}> Tj ET`;
  const ops = [tj('자문위원 성명', 57, BASE, 9.6), tj('가상인', 190, BASE, 11), tj('서명', L + 241 + 32.5 - 9.6, BASE, 9.6),
    `q 0.5 w ${L + 306} ${H - TOP - 51} 201 51 re S Q`];
  if (ink) ops.push(`q 172 0 0 43 ${L + 320} ${H - TOP - 47} cm /A1 Do Q`);
  if (typed) ops.push(tj(typed, 430, BASE - 0.8, 12));
  const content = ops.join('\n');
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /T def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${chars.length} beginbfchar ${chars.map((c, i) => `<${(i + 1).toString(16).padStart(4, '0')}> <${c.codePointAt(0).toString(16).padStart(4, '0')}>`).join(' ')} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
  const len = (s) => Buffer.byteLength(s, 'latin1');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /KR 5 0 R >> /XObject << /A1 8 0 R >> >> /Contents 4 0 R >>`,
    `<< /Length ${len(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type0 /BaseFont /KRTest /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 7 0 R >>',
    '<< /Type /Font /Subtype /CIDFontType2 /BaseFont /KRTest /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 9 0 R /DW 1000 >>',
    `<< /Length ${len(cmap)} >>\nstream\n${cmap}\nendstream`,
    '<< /Type /XObject /Subtype /Image /Width 2 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 2 >>\nstream\n\u0000\u00ff\nendstream',
    '<< /Type /FontDescriptor /FontName /KRTest /Flags 4 /FontBBox [0 -120 1000 880] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 >>',
  ];
  let out = '%PDF-1.7\n';
  const at = [];
  objs.forEach((o, i) => { at.push(len(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = len(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}

test('실제 pdf.js(node 의 legacy 빌드)로 요약 쪽 PDF 를 읽어 서명란을 잰다 — 그림·글자·빈 칸', async (t) => {
  let pdfjs;
  try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); } catch { t.skip('pdfjs-dist 가 없다(npm install)'); return; }
  const open = async (bytes) => {
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false, useSystemFonts: false });
    return { doc: await task.promise, close: () => task.destroy().catch(() => {}), OPS: pdfjs.OPS };
  };
  const inked = await pdfLayout(opinionPdf({ ink: true }), { open });
  // pdf.js 는 '자문위원 성명' 을 빈칸에서 두 조각으로 나눈다 — signatureMark 는 같은 줄의 왼쪽 조각을 이어서 본다.
  assert.deepEqual(inked[0].texts.map((x) => x.str.replace(/\s+/g, '')), ['자문위원', '성명', '가상인', '서명'], 'ToUnicode 로 글자 층을 읽는다');
  assert.equal(inked[0].images.length, 1);
  assert.equal(signatureMark(inked), true, '그린 서명');
  assert.equal(signatureMark(await pdfLayout(opinionPdf({ typed: '가상인' }), { open })), true, '친 서명');
  assert.equal(signatureMark(await pdfLayout(opinionPdf(), { open })), false, '빈 칸');
});

test('copyMarks — 증빙서류 쪽 이름표 아래의 큰 그림만 사본으로, 이름표가 없으면 모름. readConsultText 는 이름표가 있을 때만 copies 를 붙인다(2026-12-21)', async () => {
  // 실제 지급 서류 PDF 3쪽의 자리(pdf.js — y 는 위로 큰 PDF 좌표): '■ 신분증 사본' 738 아래 241×152, '■ 통장 사본' 406 아래 230×292.
  const t = (str, x, y) => ({ str, x, y, w: 20, h: 11 });
  const texts = [t('증빙서류', 262, 773), t('■ 신분증', 70, 738), t('사본', 114, 738), t('■ 통장', 60, 406), t('사본', 101, 406), t('복사본 또는 온라인 화면 캡처본 가능', 141, 406)];
  const idImg = { x: 177, y: 506, w: 241, h: 152 }, bankImg = { x: 182, y: 94, w: 230, h: 292 };
  assert.deepEqual(copyMarks([{ texts, images: [idImg, bankImg] }]), { id: true, bank: true });
  assert.deepEqual(copyMarks([{ texts, images: [idImg] }]), { id: true, bank: false }, '통장 이름표 아래에 그림이 없다');
  assert.deepEqual(copyMarks([{ texts, images: [bankImg] }]), { id: false, bank: true }, '통장 그림은 신분증 이름표 아래가 아니다(다음 이름표에서 끊는다)');
  assert.deepEqual(copyMarks([{ texts, images: [{ x: 462, y: 600, w: 53, h: 31 }] }]), { id: false, bank: false }, '서명 크기의 그림은 사본이 아니다');
  assert.deepEqual(copyMarks([{ texts, images: [{ x: 177, y: 750, w: 100, h: 100 }] }]), { id: false, bank: false }, '이름표 위의 그림은 세지 않는다');
  assert.deepEqual(copyMarks([{ texts: [t('신분증 사본을 붙여 주시고 통장 사본은 온라인 화면 캡처본도 가능합니다 — 안내 문장은 이름표가 아니다', 70, 700)], images: [idImg] }]), { id: null, bank: null });
  assert.deepEqual(copyMarks([]), { id: null, bank: null });
  // 쪽이 여럿이면 어느 쪽에서든 붙어 있으면 있음.
  assert.deepEqual(copyMarks([{ texts: [], images: [] }, { texts, images: [idImg, bankImg] }]), { id: true, bank: true });

  const engines = { pdfText: async () => ({ pages: ['전문가 이력서 및 개인정보 이용 동의서 '.repeat(12)] }), pdfPageImages: async () => [], ocrImages: async () => [],
    pdfLayout: async () => [{ texts, images: [idImg, bankImg] }] };
  const input = { name: '자문 서류.pdf', bytes: new Uint8Array([1]), sign: true };
  assert.deepEqual(await readConsultText(input, engines), { text: '전문가 이력서 및 개인정보 이용 동의서 '.repeat(12).trim(), sign: null, copies: { id: true, bank: true } });
  assert.equal('copies' in await readConsultText(input, { ...engines, pdfLayout: async () => [{ texts: [t('자문위원 성명', 70, 93)], images: [] }] }), false, '이름표가 없는 PDF(의견서)는 지금처럼 { text, sign }');
});
