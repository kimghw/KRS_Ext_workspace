// 미리보기(preview.js) — 받아 둔 파일을 저장하지 않고 패널 위 덮개에서 본다(2026-12-18 사용자 지정: "미리보기 기능을 넣어줘, 전체 합본 미리보기 각각 파일 미리 보기.").
// 자문 서류 줄의 파일 하나(그 파일의 바이트로 · 같은 파일에 걸친 두 서류 · ZIP 안의 파일 · Word 의 PDF 짝) · 위원의 받은 서류 전체(합본 차례, Word 를 부르지 않음) ·
// 회신 첨부의 눈 아이콘(ZIP 은 안의 파일) · 닫으면 blob URL 을 풀고 완료하면 새 탭으로 넘긴 것까지 푼다 · 파일의 글·이름은 글자로만.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildZip } from '../../src/zip.js';
import { createPreview, docBlocks, kindOf } from '../preview.js';
import { consultPeople } from '../consult.js';
import { normalizeBook } from '../model.js';
import { createMailPanel } from '../index.js';
import { memoryBackend, createVault } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';
import { hwpFile, para as hwpPara, pictureOf, table as hwpTable } from './fixtures/hwp.mjs';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what) => {
  for (let i = 0; i < 200 && !ok(); i++) await wait(10);
  assert.ok(ok(), `기다렸지만 되지 않았습니다: ${what}`);
};

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"';
/** 작은 docx — 본문 XML 과 관계·그림. */
const docx = (body, { rels = '', media = [] } = {}) => buildZip([
  { name: '[Content_Types].xml', data: enc('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
  { name: 'word/document.xml', data: enc(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`) },
  { name: 'word/_rels/document.xml.rels', data: enc(`<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`) },
  ...media,
]);
const para = (text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

/** URL.createObjectURL·revokeObjectURL 을 엿본다. */
function spyUrls(t) {
  const made = [], revoked = new Set();
  const orig = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  URL.createObjectURL = (b) => { const u = orig.create(b); made.push({ url: u, type: b.type }); return u; };
  URL.revokeObjectURL = (u) => { revoked.add(u); orig.revoke(u); };
  t.after(() => { URL.createObjectURL = orig.create; URL.revokeObjectURL = orig.revoke; });
  return { made, revoked };
}

/** 쪽마다 그림 하나를 넘기는 흉내 pdf.js — 받은 바이트를 글로 적어 둔다. */
function fakePdf(pages = 2) {
  const calls = [];
  const renderPdf = async (bytes, { onPage, maxPages, signal, width }) => {
    calls.push({ text: dec(bytes), maxPages, width, signal });
    for (let i = 0; i < Math.min(pages, maxPages); i++) onPage(new Blob([enc('jpeg')], { type: 'image/jpeg' }), i, pages);
    return { total: pages, shown: Math.min(pages, maxPages) };
  };
  return { calls, renderPdf };
}

test('갈래 — PDF·그림·Word·한글(hwpx·hwp)·글·ZIP 은 볼 수 있고, 엑셀·HTML·SVG 는 볼 수 없다', () => {
  assert.deepEqual(['a.PDF', 'b.jpg', 'c.png', 'd.docx', 'e.hwpx', 'f.txt', 'g.zip', 'h.HWP'].map(kindOf), ['pdf', 'image', 'image', 'word', 'hwpx', 'text', 'zip', 'hwp']);
  assert.deepEqual(['a.xls', 'b.xlsx', 'c.html', 'd.svg', 'e', 'f.exe'].map(kindOf), ['', '', '', '', '', '']);
});

test('Word 의 글·표·그림 — 단락 속성의 탭 멈춤·지운 글은 빼고, 체크 상자 기호·내용 컨트롤 안의 글, 표 안의 그림은 그 칸에, EMF 는 뺀다', async () => {
  const body = '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="800"/></w:tabs></w:pPr><w:r><w:t>자문의견서</w:t></w:r><w:r><w:tab/><w:t xml:space="preserve">작성일 2026.12.17</w:t></w:r></w:p>'
    + '<w:p><w:r><w:t>&lt;script&gt;alert(1)&lt;/script&gt;</w:t></w:r><w:del><w:r><w:delText>지운 글</w:delText></w:r></w:del></w:p>'
    + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>서명</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r></w:p></w:tc></w:tr>'
    + '<w:tr><w:tc><w:p><w:r><w:sym w:font="Wingdings" w:char="F0FE"/><w:t>매우 그렇다</w:t></w:r></w:p></w:tc><w:tc><w:sdt><w:sdtContent><w:p><w:r><w:t>☐ 아니다</w:t></w:r></w:p></w:sdtContent></w:sdt></w:tc></w:tr></w:tbl>'
    + '<w:p><w:r><w:drawing><a:blip r:embed="rId6"/></w:drawing></w:r></w:p>';
  const rels = '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/sign.png"/>'
    + '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/x.emf"/>';
  const { blocks, images, cut } = await docBlocks(docx(body, { rels, media: [{ name: 'word/media/sign.png', data: PNG }, { name: 'word/media/x.emf', data: enc('emf') }] }));
  assert.deepEqual(blocks[0], { t: 'p', text: '자문의견서\t작성일 2026.12.17' });
  assert.deepEqual(blocks[1], { t: 'p', text: '<script>alert(1)</script>' });
  assert.equal(blocks[2].t, 'table');
  assert.deepEqual(blocks[2].rows[0], [[{ t: 'p', text: '서명' }], [{ t: 'p', text: '' }, { t: 'img', path: 'word/media/sign.png' }]]);
  assert.deepEqual(blocks[2].rows[1], [[{ t: 'p', text: '☒매우 그렇다' }], [{ t: 'p', text: '☐ 아니다' }]]);
  assert.deepEqual(blocks.slice(3), [{ t: 'p', text: '' }], 'EMF 그림은 넣지 않는다');
  assert.deepEqual([...images.keys()], ['word/media/sign.png']);
  assert.equal(cut, false);
});

test('한글(hwpx)의 글과 표', async () => {
  const sec = '<?xml version="1.0"?><hs:sec xmlns:hs="s" xmlns:hp="p"><hp:p><hp:run><hp:t>개인정보 동의서<hp:tab/>성명</hp:t></hp:run></hp:p>'
    + '<hp:p><hp:run><hp:tbl><hp:tr><hp:tc><hp:subList><hp:p><hp:run><hp:t>동의합니다</hp:t></hp:run></hp:p></hp:subList></hp:tc><hp:tc><hp:subList><hp:p><hp:run><hp:t>☑</hp:t></hp:run></hp:p></hp:subList></hp:tc></hp:tr></hp:tbl></hp:run></hp:p></hs:sec>';
  const { blocks } = await docBlocks(buildZip([{ name: 'Contents/section0.xml', data: enc(sec) }]), 'hwpx');
  assert.deepEqual(blocks[0], { t: 'p', text: '개인정보 동의서\t성명' });
  assert.deepEqual(blocks[1], { t: 'table', rows: [[[{ t: 'p', text: '동의합니다' }], [{ t: 'p', text: '☑' }]]] });
});

test('한글 옛 형식(.hwp)도 덮개에 — 글·표(합친 칸은 colSpan)·그림(blob), 한글이 아니면 까닭 한 줄(2026-12-20 "탭에서 미리 보기 해주고")', async (t) => {
  const { window } = new JSDOM('<section id="mail"></section>');
  t.after(() => window.close());
  const host = window.document.getElementById('mail');
  const urls = spyUrls(t);
  const pv = createPreview({ host });
  const hwp = hwpFile({
    body: [...hwpPara(0, '<img src=x onerror=alert(1)> 동의서'), ...hwpTable(0, [['성명', '가상인'], [{ text: '사본', span: 2 }]]), ...hwpPara(0, '', { extended: 1 }), ...pictureOf(1, 1)],
    bin: { 'BIN0001.png': [...PNG] },
  });
  await pv.open({ owner: 'm1', title: '지급 서류.hwp', load: async () => ({ groups: [{ files: [{ name: '지급 서류.hwp', bytes: hwp }, { name: '깨진 것.hwp', bytes: enc('hwp 아님') }] }] }) });
  const box = host.querySelector('.mt-preview');
  await until(() => box.getAttribute('aria-busy') === 'false', '그림');
  const [ok, bad] = [...box.querySelectorAll('.mt-pv-sheet[data-kind="hwp"]')];
  assert.equal(ok.querySelector('.mt-pv-meta').textContent, '한글 — 글·표·그림만');
  const doc = ok.querySelector('.mt-pv-doc');
  assert.equal(doc.querySelector('p').textContent, '<img src=x onerror=alert(1)> 동의서');
  assert.deepEqual([...doc.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => [td.textContent, td.colSpan])), [[['성명', 1], ['가상인', 1]], [['사본', 2]]]);
  assert.ok(doc.querySelector('img.mt-pv-docimg').src.startsWith('blob:'));
  assert.ok(urls.made.some((m) => m.type === 'image/png'));
  assert.equal(box.querySelectorAll('img[onerror], script').length, 0);
  assert.match(bad.textContent, /보이지 못했습니다 — 한글\(hwp 5\.x\) 파일이 아닙니다/);
});

test('덮개 — 파일마다 쪽 그림·그림·Word 글·볼 수 없는 형식, 파일 목록, 이름과 글은 글자로만, Esc 로 닫으면 blob URL 을 풀고 연 단추로 초점. 새 탭으로 넘긴 것은 forget 이 푼다', async (t) => {
  const { window } = new JSDOM('<section id="mail"><button id="opener">열기</button></section>');
  t.after(() => window.close());
  const host = window.document.getElementById('mail');
  const urls = spyUrls(t);
  const { calls, renderPdf } = fakePdf(3);
  const opened = [];
  const pv = createPreview({ host, renderPdf, openTab: (u) => { opened.push(u); }, icon: (n) => `<svg data-icon="${n}"></svg>` });
  assert.equal(host.querySelector('.mt-preview'), null, '처음 열 때 만든다');
  const opener = window.document.getElementById('opener');
  opener.focus();
  await pv.open({
    owner: 'm1', title: '박혜리 — 받은 서류 전체', trigger: opener,
    load: async () => ({ groups: [
      { label: '자문의견서', files: [{ name: '[자문1] 선적 전 점검.pdf', bytes: enc('%PDF 자문1') }] },
      { label: '개인 서류', files: [
        { name: '신분증 사본.png', bytes: PNG },
        { name: '동의서.docx', bytes: docx(para('&lt;img src=x onerror=alert(1)&gt; 동의합니다')) },
        { name: '<img src=x onerror=alert(1)>.xlsx', bytes: enc('xlsx') },
      ] },
    ] }),
  });
  const box = host.querySelector('.mt-preview');
  assert.ok(!box.classList.contains('hidden'));
  assert.equal(box.getAttribute('role'), 'dialog');
  assert.equal(box.querySelector('.mt-pv-title').textContent, '박혜리 — 받은 서류 전체');
  assert.deepEqual([...box.querySelectorAll('.mt-pv-group')].map((h) => h.textContent), ['자문의견서 · 1', '개인 서류 · 3']);
  assert.equal(box.querySelectorAll('.mt-pv-toc-item').length, 4);
  // PDF — 쪽 그림 셋, 한도는 30쪽.
  assert.deepEqual(calls.map((c) => [c.text, c.maxPages]), [['%PDF 자문1', 30]]);
  const pdf = box.querySelector('.mt-pv-sheet[data-kind="pdf"]');
  assert.equal(pdf.querySelectorAll('img.mt-pv-page').length, 3);
  assert.ok([...pdf.querySelectorAll('img')].every((i) => i.src.startsWith('blob:')));
  assert.match(pdf.querySelector('.mt-pv-meta').textContent, /PDF · 3쪽/);
  assert.ok(box.querySelector('.mt-pv-sheet[data-kind="image"] img.mt-pv-image').src.startsWith('blob:'));
  const word = box.querySelector('.mt-pv-sheet[data-kind="word"] .mt-pv-doc');
  assert.equal(word.textContent, '<img src=x onerror=alert(1)> 동의합니다');
  assert.match(box.querySelector('.mt-pv-sheet[data-kind="none"]').textContent, /미리 볼 수 없는 형식\(\.xlsx\)/);
  assert.equal(box.querySelectorAll('img[onerror], script, iframe').length, 0, '파일의 이름·글은 요소가 되지 않는다');
  assert.ok(urls.made.every((m) => ['image/jpeg', 'image/png'].includes(m.type)), '덮개의 blob URL 은 그림만');
  // 새 탭에서 크게 — PDF 로.
  pdf.querySelector('[data-pv="tab"]').click();
  assert.equal(opened.length, 1);
  assert.equal(urls.made.at(-1).type, 'application/pdf');
  // Esc 로 닫는다 — 덮개의 것은 모두 풀고, 새 탭으로 넘긴 것은 탭이 읽을 틈을 둔다.
  box.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(box.classList.contains('hidden'));
  assert.equal(pv.isOpen(), false);
  assert.equal(window.document.activeElement, opener);
  const inBox = urls.made.filter((m) => m.url !== opened[0]).map((m) => m.url);
  assert.equal(inBox.length, 4, '쪽 그림 셋과 그림 하나');
  assert.ok(inBox.every((u) => urls.revoked.has(u)));
  assert.equal(urls.revoked.has(opened[0]), false);
  pv.forget('m1');
  assert.ok(urls.revoked.has(opened[0]), '완료하면 새 탭으로 넘긴 것도 곧바로 푼다');
});

test('덮개 — PDF 를 그릴 수 없으면(엔진 없음·실패) 까닭과 새 탭 아이콘, 늦게 온 것은 버린다', async (t) => {
  const { window } = new JSDOM('<section id="mail"></section>');
  t.after(() => window.close());
  const host = window.document.getElementById('mail');
  const none = createPreview({ host, openTab: () => {} });
  await none.open({ owner: 'a', title: 'x.pdf', load: async () => ({ groups: [{ files: [{ name: 'x.pdf', bytes: enc('%PDF') }] }] }) });
  assert.match(host.querySelector('.mt-pv-sheet').textContent, /PDF 를 그릴 수 없습니다/);
  assert.ok(host.querySelector('.mt-pv-sheet [data-pv="tab"]'));
  none.close();
  const host2 = window.document.createElement('section');
  window.document.body.append(host2);
  const bad = createPreview({ host: host2, renderPdf: async () => { throw new Error('꾸러미 없음'); } });
  await bad.open({ owner: 'a', load: async () => ({ groups: [{ files: [{ name: 'x.pdf', bytes: enc('%PDF') }] }] }) });
  assert.match(host2.querySelector('.mt-pv-note.error').textContent, /패널 안에 그리지 못했습니다\(꾸러미 없음\)/);
  // 읽는 사이 다른 파일을 열면 앞의 것은 그리지 않는다.
  let release;
  const slow = bad.open({ owner: 'a', title: '느린 것', load: () => new Promise((r) => { release = r; }) });
  await bad.open({ owner: 'b', title: '빠른 것', load: async () => ({ groups: [{ files: [{ name: 'y.txt', bytes: enc('빠른 글') }] }] }) });
  release({ groups: [{ files: [{ name: 'z.txt', bytes: enc('늦은 글') }] }] });
  await slow;
  assert.equal(host2.querySelector('.mt-pv-title').textContent, '빠른 것');
  assert.equal(host2.querySelector('.mt-pv-text').textContent, '빠른 글');
  assert.equal(bad.owner(), 'b');
});

/* ---------------------------------------------------------- 메일 탭에서 — 박혜리 블록과 같은 꼴 */

const address = 'hrpark@kmi.example';
const topics = ['선적 전 점검과 화재 예방', '화재 탐지와 비상 대응'];
const OP1 = '[자문1] 선적 전 점검과 화재 예방_평가결과.pdf';
const OP2 = '[자문2] 화재 탐지와 비상 대응_평가결과';
const ID = '신분증 및 통장사본_KMI 박혜리.pdf';
const CV = '이력서_KMI 박혜리.pdf';
const AGREE = '전문가 자문료 지급 및 개인정보 동의서.docx';
const zip = () => buildZip([
  { name: `${OP2}.docx`, data: docx(para('자문2 Word')) },
  { name: `${OP2}.pdf`, data: enc('%PDF 자문2') },
  { name: ID, data: enc('%PDF 신분증통장') },
  { name: CV, data: enc('%PDF 이력서') },
  { name: AGREE, data: docx(para('개인정보 수집 동의합니다')) },
  { name: '안내.html', data: enc('<script>alert(1)</script>') },
]);

/** resend 면 뒤의 회신 둘 — 의견서 1 을 같은 이름·다른 내용으로(서명본), 이력서를 같은 이름·같은 바이트로 다시 보냈다. */
async function mailWith(t, { resend = false } = {}) {
  const { window } = new JSDOM('<section id="mail"></section>');
  const $ = (id) => window.document.getElementById(id);
  const raw = normalizeBook({ settings: { autoRefreshMin: 0 }, items: [{
    id: 'sent', subject: '자문 요청', to: [address],
    consult: { requestedAt: 1, assignments: [{ address, topics }] },
    expect: [{ key: 'addr:' + address, addresses: [address], state: 'done', label: '박혜리' }],
    replies: [{ id: 'one', key: 'addr:' + address, from: { name: '박혜리', address }, kind: 'reply', counted: true, hasAttachments: true, receivedAt: '2026-12-17T01:00:00Z',
      attachments: [{ id: 'A', name: OP1, stored: true }, { id: 'B', name: '회신서류.zip', stored: true }] },
    ...(resend ? [
      { id: 'two', key: 'addr:' + address, from: { name: '박혜리', address }, kind: 'reply', counted: true, hasAttachments: true, receivedAt: '2026-12-17T05:00:00Z', attachments: [{ id: 'C', name: OP1, stored: true }] },
      { id: 'three', key: 'addr:' + address, from: { name: '박혜리', address }, kind: 'reply', counted: true, hasAttachments: true, receivedAt: '2026-12-17T03:00:00Z', attachments: [{ id: 'D', name: CV, stored: true }] },
    ] : [])],
  }] });
  // 서류 검사가 끝난 모양 — 신분증·통장은 한 파일, 의견서 2 는 ZIP 안의 Word(PDF 짝이 있다).
  const [p] = consultPeople(raw.items[0]);
  const check = (state, name, note) => ({ state, name, ...(note ? { note } : {}) });
  raw.items[0].consult.review = { people: [{ address, stamp: p.stamp, checkedAt: 1, warnings: [], checks: [
    check('review', OP1, '서명 확인 불가'), check('review', `${OP2}.docx`, '서명 확인 불가'),
    check('received', ID), check('received', ID), check('received', AGREE), check('received', CV),
  ] }] };
  const store = { mailtrackBook: raw };
  const storage = { get: async () => structuredClone(store), set: async (o) => Object.assign(store, structuredClone(o)) };
  const vaultBackend = memoryBackend();
  const vault = createVault(vaultBackend);
  await vault.putFile({ itemId: 'sent', messageId: 'one', attachmentId: 'A', name: OP1, bytes: enc('%PDF 자문1') });
  await vault.putFile({ itemId: 'sent', messageId: 'one', attachmentId: 'B', name: '회신서류.zip', bytes: zip() });
  if (resend) {
    await vault.putFile({ itemId: 'sent', messageId: 'two', attachmentId: 'C', name: OP1, bytes: enc('%PDF 자문1 서명본') });
    await vault.putFile({ itemId: 'sent', messageId: 'three', attachmentId: 'D', name: CV, bytes: enc('%PDF 이력서') });
  }
  const pdf = fakePdf(1);
  const downloads = [], opened = [];
  const mail = createMailPanel({
    root: $('mail'), storage, vaultBackend, fetch: createMcpFake().fetch, logEvent: () => {},
    download: async (f) => { downloads.push(f); }, openTab: (url) => { opened.push(url); }, renderPdf: pdf.renderPdf,
    consultBundle: { buildPdf: () => assert.fail('미리보기는 합본을 만들지 않는다'), toPdf: () => assert.fail('미리보기는 Word 를 부르지 않는다'), expert: async () => ({ name: '박혜리', org: '한국해양수산개발원' }) },
  });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  $('mtList').querySelector('button').click();
  const row = () => $('mtExpect').querySelector(`tr[data-key="addr:${address}"]`);
  const box = () => $('mail').querySelector('.mt-preview');
  const shown = () => box() && !box().classList.contains('hidden');
  return { window, $, row, box, shown, pdf, downloads, opened };
}

test('자문 서류 줄의 파일 이름을 누르면 그 파일만 덮개에 — PDF 는 그 바이트로, 두 서류에 걸친 한 파일은 같은 파일, ZIP 안의 Word 는 PDF 짝으로, Word 뿐이면 글로. 저장하지 않는다', async (t) => {
  const { window, row, box, shown, pdf, downloads } = await mailWith(t);
  const file = (k) => row().querySelector(`.mt-docs [data-preview="0:${k}"]`);
  assert.ok(file(0), '서류 줄의 파일 이름이 단추');
  assert.match(file(0).textContent, /\[자문1\] 선적 전 점검과 화재 예방_평가결과\.pdf/);
  assert.match(file(0).closest('small').textContent, /서명 확인 불가$/, '확인 필요의 까닭은 이름 뒤에 그대로');
  file(0).click();
  await until(() => pdf.calls.length === 1 && !box().getAttribute('aria-busy')?.includes('true'), '자문1 PDF');
  assert.ok(shown());
  assert.equal(pdf.calls[0].text, '%PDF 자문1');
  assert.equal(box().querySelector('.mt-pv-title').textContent, OP1);
  assert.match(box().querySelector('.mt-pv-sub').textContent, /박혜리\(한국해양수산개발원\) · 자문의견서 1/);
  assert.equal(box().querySelectorAll('img.mt-pv-page').length, 1);
  // 확장 밖(탭을 열 수 없음)이라 덮개 — 머리에 그 서류 줄(확인 필요)의 확인(2026-12-20 "여기서 확인할 수 있는 기능도 버튼도 추가해줘").
  const act = box().querySelector('.mt-pv-act');
  assert.ok(!act.classList.contains('hidden'));
  assert.equal(act.textContent, '이 서류 확인');
  act.click();
  await until(() => act.textContent === '확인함 ✓', '덮개에서 줄 확인');
  assert.equal(row().querySelector('.mt-docs [data-row-confirm="0:0"]').textContent, '확인함 ✓');
  assert.equal(row().querySelector('.mt-docs li .mt-chip').textContent, '수신');
  // 닫기 — 연 단추로 초점.
  box().querySelector('[data-pv="close"]').click();
  assert.ok(!shown());
  assert.equal(window.document.activeElement?.dataset.preview, '0:0');
  // 신분증 사본·통장 사본은 한 파일 — 같은 바이트.
  for (const k of [2, 3]) {
    file(k).click();
    await until(() => pdf.calls.length === k, `줄 ${k}`);
    assert.equal(pdf.calls.at(-1).text, '%PDF 신분증통장');
  }
  // 의견서 2 는 ZIP 안의 Word — 같은 이름의 PDF 짝으로 보인다.
  file(1).click();
  await until(() => pdf.calls.length === 4, '자문2');
  assert.equal(pdf.calls.at(-1).text, '%PDF 자문2');
  assert.match(box().querySelector('.mt-pv-sheet').textContent, /같은 이름의 PDF 를 보입니다/);
  // 동의서는 Word 뿐 — 글로(이 PC 의 Word 를 부르지 않는다).
  file(4).click();
  await until(() => box().querySelector('.mt-pv-doc'), '동의서 글');
  assert.match(box().querySelector('.mt-pv-doc').textContent, /개인정보 수집 동의합니다/);
  assert.equal(pdf.calls.length, 4);
  assert.equal(downloads.length, 0, '다운로드 폴더에 저장하지 않는다');
});

test('합본 미리보기 — 위원 블록 동작 줄의 서류 보기는 서류 목록을 펼치지 않고, 받은 서류 전체를 합본 차례로(의견서 → 이력서·동의서·신분증 → 그 밖) 한 덮개에. 합본·Word 는 부르지 않는다', async (t) => {
  const { row, box, shown, pdf, downloads, opened } = await mailWith(t);
  const details = () => row().querySelector('details');
  // 2026-12-19 — 요약 줄의 눈 아이콘이 접힌 칸 밖 동작 줄의 '서류 보기' 로 옮겨 갔다(확인 · 본문·첨부 모두 받기 · 송부와 나란히).
  const all = row().querySelector('.mt-doc-acts [data-preview-all="0"]');
  assert.ok(all && !all.closest('details'), '동작 줄(접힌 칸 밖)에 있다');
  assert.equal(all.textContent, '서류 보기');
  const wasOpen = details().open;
  all.click();
  await until(() => pdf.calls.length === 4 && box().querySelector('.mt-pv-doc'), '전체');
  assert.ok(shown());
  assert.equal(details().open, wasOpen, '눌러도 서류 목록을 펼치거나 접지 않는다');
  assert.match(box().querySelector('.mt-pv-title').textContent, /박혜리\(한국해양수산개발원\) — 받은 서류 전체/);
  assert.deepEqual([...box().querySelectorAll('.mt-pv-group')].map((h) => h.textContent), ['자문의견서 · 2', '개인 서류 · 3', '그 밖의 첨부 · 1']);
  assert.deepEqual([...box().querySelectorAll('.mt-pv-name')].map((n) => n.textContent), [OP1, `${OP2}.pdf`, CV, AGREE, ID, '안내.html']);
  assert.deepEqual(pdf.calls.map((c) => c.text), ['%PDF 자문1', '%PDF 자문2', '%PDF 이력서', '%PDF 신분증통장']);
  assert.equal(box().querySelectorAll('.mt-pv-toc-item').length, 6);
  assert.match(box().querySelector('.mt-pv-sheet[data-kind="none"]').textContent, /미리 볼 수 없는 형식\(\.html\)/);
  assert.equal(box().querySelectorAll('script, iframe').length, 0);
  assert.equal(downloads.length, 0);
  assert.equal(opened.length, 0);
});

test('받은 회신 첨부의 눈 아이콘 — PDF 는 그 파일, ZIP 은 안의 파일을 차례로. 완료하면 덮개와 새 탭으로 넘긴 blob URL 을 모두 푼다', async (t) => {
  const { window, $, box, shown, pdf } = await mailWith(t);
  const urls = spyUrls(t);
  const att = (id) => [...$('mtReplies').querySelectorAll('.mt-att')].find((li) => li.dataset.att === id);
  const eye = (id) => att(id).querySelector('[data-act="preview"]');
  assert.ok(eye('A') && att('A').querySelector('[data-act="dl"]'), '내려받기 옆에 미리보기');
  eye('A').click();
  await until(() => pdf.calls.length === 1, '첨부 PDF');
  assert.equal(pdf.calls[0].text, '%PDF 자문1');
  assert.match(box().querySelector('.mt-pv-sub').textContent, /받은 회신 첨부 · 박혜리/);
  box().querySelector('[data-pv="close"]').click();
  eye('B').click();
  await until(() => pdf.calls.length === 4 && box().querySelectorAll('.mt-pv-doc').length === 2, 'ZIP 안');
  assert.deepEqual([...box().querySelectorAll('.mt-pv-group')].map((h) => h.textContent), ['ZIP 안의 파일 · 6']);
  assert.deepEqual(pdf.calls.slice(1).map((c) => c.text), ['%PDF 자문2', '%PDF 신분증통장', '%PDF 이력서']);
  // 새 탭으로 크게 연 뒤 완료 — 덮개가 닫히고 그 blob URL 도 풀린다.
  box().querySelector('.mt-pv-sheet[data-kind="pdf"] [data-pv="tab"]').click();
  const tabUrl = urls.made.at(-1).url;
  const done = $('mtClose');
  done.click();
  done.click();
  await until(() => !shown() && urls.revoked.has(tabUrl), '완료');
  assert.ok(urls.made.every((m) => urls.revoked.has(m.url)));
  assert.equal(window.document.querySelectorAll('.mt-preview:not(.hidden)').length, 0);
});

test('같은 이름을 여러 회신에서 받았으면 — 내용이 다르면 판마다 늦게 받은 것부터 받은 때와 함께(줄 하나·전체 모두), 같은 바이트면 하나만(ZIP 안과 밖에 같은 파일이 와도)', async (t) => {
  const { row, box, pdf } = await mailWith(t, { resend: true });
  row().querySelector('.mt-docs [data-preview="0:0"]').click();
  await until(() => pdf.calls.length === 2, '두 판');
  assert.deepEqual(pdf.calls.map((c) => c.text), ['%PDF 자문1 서명본', '%PDF 자문1'], '늦게 받은 서명본이 먼저');
  const notes = [...box().querySelectorAll('.mt-pv-sheet > .mt-pv-note')].map((n) => n.textContent);
  assert.equal(notes.length, 2);
  assert.match(notes[0], /^같은 이름의 파일을 회신 2통에서 받았습니다 — 가장 늦게 받은 것(.+)$/);
  assert.match(notes[1], /^같은 이름으로 앞서 받은 것(.+)$/);
  // 이력서는 같은 바이트로 다시 왔다(처음 것은 ZIP 안, 다시 온 것은 ZIP 밖) — 하나만.
  row().querySelector('.mt-docs [data-preview="0:5"]').click();
  await until(() => pdf.calls.length === 3, '이력서');
  assert.equal(box().querySelectorAll('.mt-pv-sheet').length, 1);
  // 전체 — 의견서 1 의 두 판이 그 자리에, 이력서는 한 번.
  row().querySelector('.mt-doc-acts [data-preview-all="0"]').click();
  await until(() => pdf.calls.length === 3 + 5 && box().querySelector('.mt-pv-doc'), '전체');
  assert.deepEqual([...box().querySelectorAll('.mt-pv-group')].map((h) => h.textContent), ['자문의견서 · 3', '개인 서류 · 3', '그 밖의 첨부 · 1']);
  assert.deepEqual(pdf.calls.slice(3).map((c) => c.text), ['%PDF 자문1 서명본', '%PDF 자문1', '%PDF 자문2', '%PDF 이력서', '%PDF 신분증통장']);
});

test('PDF 로 바꿔 둔 것(pdfOf — 2026-12-20 pdfs.js)이 있으면 Word·한글·엑셀을 그 PDF 로 그리고 쪽지에 원본 이름, 없으면 예전처럼. PDF·그림은 찾지도 않는다', async (t) => {
  const { window } = new JSDOM('<section id="mail"></section>');
  t.after(() => window.close());
  const host = window.document.getElementById('mail');
  spyUrls(t);
  const { calls, renderPdf } = fakePdf(1);
  const asked = [];
  const pdfOf = async (bytes, opts) => {
    asked.push(dec(bytes).slice(0, 8));
    assert.deepEqual(Object.keys(opts).sort(), ['name', 'owner']);
    assert.equal(opts.owner, 'm1', '연 메일 id 로 — 없으면 그 자리에서 바꿔 그 메일에 담는다');
    return dec(bytes) === 'xlsx' ? enc('%PDF 엑셀') : dec(bytes) === 'hwp' ? enc('%PDF 한글') : null;
  };
  const pv = createPreview({ host, renderPdf, pdfOf, openTab: () => {} });
  await pv.open({ owner: 'm1', load: async () => ({ groups: [{ files: [
    { name: '표.xlsx', bytes: enc('xlsx') }, { name: '[첨부3] 지급서류.hwp', bytes: enc('hwp') }, { name: '동의서.docx', bytes: docx(para('동의합니다')) },
    { name: '의견서.pdf', bytes: enc('%PDF 의견서') }, { name: '통장.png', bytes: PNG },
  ] }] }) });
  await until(() => calls.length === 3, 'PDF 셋을 그림');
  const box = host.querySelector('.mt-preview');
  const sheets = [...box.querySelectorAll('.mt-pv-name')].map((n) => n.textContent);
  assert.deepEqual(sheets, ['표.pdf', '[첨부3] 지급서류.pdf', '동의서.docx', '의견서.pdf', '통장.png']);
  assert.deepEqual(calls.map((c) => c.text), ['%PDF 엑셀', '%PDF 한글', '%PDF 의견서']);
  assert.match(box.textContent, /원본 표\.xlsx 을 이 PC 에서 PDF 로 바꾼 것입니다/);
  assert.match(box.textContent, /동의합니다/, 'PDF 가 없는 Word 는 예전처럼 글로');
  assert.equal(asked.length, 3, 'PDF·그림은 찾지 않는다');
  // pdfOf 가 없거나 실패하면 그대로.
  const host2 = new JSDOM('<section></section>').window.document.querySelector('section');
  const plain = createPreview({ host: host2, renderPdf, pdfOf: async () => { throw new Error('금고 잠김'); } });
  await plain.open({ load: async () => ({ groups: [{ files: [{ name: '동의서.docx', bytes: docx(para('그대로')) }] }] }) });
  await until(() => /그대로/.test(host2.textContent), 'Word 글');
});
