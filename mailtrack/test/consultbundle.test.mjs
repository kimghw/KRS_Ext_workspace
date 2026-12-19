// 자문 서류 합본(consultbundle.js) — 위원의 회신 첨부를 자문의견서 묶음과 개인 서류 묶음으로 가르고 각각 PDF 한 파일로.
// (2026-12-16 사용자 지정: "자문의견서1,2,3,4,5,... 를 하나의 파일로 그리고 전문가 의견서를 하나로병합해서.. 총 2개 파일로 양식읜 전문가자문의견서_김거똥_한양대"
//  · "최종은 PDF로 출력해서 주도록 해줘,")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildZip } from '../../src/zip.js';
import { buildBundles, bundleName, placeOf, shortOrg, sortFiles } from '../consultbundle.js';
import { consultPeople } from '../consult.js';
import { normalizeBook } from '../model.js';
import { createMailPanel } from '../index.js';
import { memoryBackend, createVault } from '../store/vault.js';
import { createMcpFake } from './fixtures/mcpfake.mjs';

const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));
const enc = (s) => new TextEncoder().encode(s);
const dec = (b) => new TextDecoder().decode(b);
const PDF = enc('%PDF-1.4 가짜');
const DOCX = (label) => enc('PK 워드 ' + label);

test('이름 — 언제나 PDF, 소속은 기관 이름만(대학교 → 대): 전문가자문의견서_성명_소속 · 전문가개인정보_성명_소속', () => {
  assert.equal(shortOrg('한양대학교 기계공학부'), '한양대');
  assert.equal(shortOrg('(주)가상조선 기술연구소'), '가상조선');
  assert.equal(shortOrg('KAIST'), 'KAIST');
  assert.equal(shortOrg(''), '');
  assert.equal(bundleName('opinion', { name: '김거화', org: '한양대학교' }), '전문가자문의견서_김거화_한양대.pdf');
  assert.equal(bundleName('personal', { name: '김거화', org: '한양대학교' }), '전문가개인정보_김거화_한양대.pdf');
  assert.equal(bundleName('personal', { name: '김/거화' }), '전문가개인정보_김 거화.pdf');
});

test('파일 이름으로 가린 자리 — 의견서([자문N]·건 제목·의견서)와 개인 서류 넷(이력서·동의서·신분증·통장)', () => {
  const topics = ['선박 화재 안전', '수소 설비'];
  assert.deepEqual(placeOf('[자문3] 자문의견서 - 개인정보 보호_평가결과.docx', topics), { bundle: 'opinion', topic: -1 });
  assert.deepEqual(placeOf('수소 설비 검토.pdf', topics), { bundle: 'opinion', topic: 1 });
  assert.deepEqual(placeOf('첨부서류/전문가 자문료 지급 및 개인정보 동의서.docx', topics), { bundle: 'personal', group: 1 });
  assert.deepEqual(placeOf('전문가 이력서.pdf', topics), { bundle: 'personal', group: 0 });
  assert.deepEqual(placeOf('주민등록증 사본_02.png', topics), { bundle: 'personal', group: 2 });
  assert.deepEqual(placeOf('통장 사본.jpg', topics), { bundle: 'personal', group: 3 });
  assert.equal(placeOf('안내문.pdf', topics), null);
});

const topics = ['선박 화재 안전', '수소 설비', '해상 실증'];
const address = 'kim@example.org';
/** 통합 HTML 이 'Word + PDF' 로 저장한 ZIP. */
const packageZip = () => buildZip([
  { name: '[자문7] 자문의견서 - 해상 실증_평가결과.docx', data: DOCX('해상') },
  { name: '[자문7] 자문의견서 - 해상 실증_평가결과.pdf', data: PDF },
  { name: '[자문2] 자문의견서 - 선박 화재 안전_평가결과.docx', data: DOCX('화재') },
  { name: '[자문2] 자문의견서 - 선박 화재 안전_평가결과.pdf', data: PDF },
  { name: '첨부서류/통장 사본.pdf', data: PDF },
  { name: '첨부서류/주민등록증 사본_02.png', data: PNG },
  { name: '첨부서류/주민등록증 사본_01.png', data: PNG },
  { name: '첨부서류/전문가 이력서.docx', data: DOCX('이력서') },
  { name: '첨부서류/전문가 이력서.pdf', data: PDF },
  { name: '__MACOSX/._통장 사본.pdf', data: PDF },
]);
/** 통합 HTML 의 기본('Word') — PDF 짝이 없다. */
const wordZip = () => buildZip([
  { name: '[자문2] 자문의견서 - 선박 화재 안전_평가결과.docx', data: DOCX('화재') },
  { name: '[자문5] 자문의견서 - 수소 설비_평가결과.docx', data: DOCX('수소') },
  { name: '첨부서류/전문가 이력서.docx', data: DOCX('이력서') },
  { name: '첨부서류/전문가 자문료 지급 및 개인정보 동의서.docx', data: DOCX('동의서') },
  { name: '첨부서류/주민등록증 사본.png', data: PNG },
  { name: '첨부서류/통장 사본.pdf', data: PDF },
]);
const person = (attachments, result = null) => ({ address, label: '김거화', topics, attachments, result });
const files = (list) => list.map(([messageId, attachmentId, bytes]) => ({ messageId, attachmentId, bytes }));
/** 받은 차례대로 이름을 적는 buildPdf. */
const recorder = () => {
  const calls = [];
  return { calls, buildPdf: async (list, { title }) => { calls.push({ names: list.map((f) => f.name), bytes: list.map((f) => dec(f.bytes)), title }); return { bytes: enc('%PDF ' + title) }; } };
};

test('ZIP 을 풀어 두 묶음으로 — 의견서는 배정 건 차례, 개인 서류는 이력서·동의서·신분증·통장 차례, DOCX·PDF 짝은 한 부, 검사가 짚은 파일은 그 자리', async () => {
  const p = person([
    { id: 'A', messageId: 'm1', name: '자문의견서_7건.zip' },
    { id: 'B', messageId: 'm2', name: '수소설비_검토결과.docx' },
    { id: 'C', messageId: 'm2', name: '개인정보이용동의서.hwp' },
    { id: 'D', messageId: 'm2', name: '안내.html' },
  ], { checks: [
    { state: 'received', name: '[자문2] 자문의견서 - 선박 화재 안전_평가결과.docx' },
    // 이름에 건 제목이 없는 파일도 검사가 2번 건으로 짚었으면 그 자리.
    { state: 'received', name: '수소설비_검토결과.docx' },
    { state: 'received', name: '[자문7] 자문의견서 - 해상 실증_평가결과.docx' },
  ] });
  const sorted = await sortFiles(p, files([['m1', 'A', packageZip()], ['m2', 'B', DOCX('수소')], ['m2', 'C', enc('hwp')], ['m2', 'D', enc('<html>')]]));
  assert.deepEqual(sorted.opinion.map((e) => e.name), ['[자문2] 자문의견서 - 선박 화재 안전_평가결과.docx', '수소설비_검토결과.docx', '[자문7] 자문의견서 - 해상 실증_평가결과.docx']);
  assert.ok(sorted.opinion[0].pdf && sorted.opinion[0].word, 'DOCX·PDF 짝은 한 서류');
  assert.deepEqual(sorted.personal.map((e) => e.name), ['전문가 이력서.docx', '개인정보이용동의서.hwp', '주민등록증 사본_01.png', '주민등록증 사본_02.png', '통장 사본.pdf']);
  assert.ok(sorted.personal[1].other, '한글 파일은 합칠 수 없는 서류');
  assert.deepEqual(sorted.ignored, ['안내.html']);
});

test('PDF 짝이 있으면 Word 를 부르지 않고 PDF 두 개 — 배정 차례대로 묶고, 합칠 수 없는 서류는 건너뛴 목록으로', async () => {
  const p = person([{ id: 'A', messageId: 'm1', name: '회신.zip' }, { id: 'C', messageId: 'm2', name: '동의서.hwp' }]);
  const { calls, buildPdf } = recorder();
  const out = await buildBundles(p, files([['m1', 'A', packageZip()], ['m2', 'C', enc('hwp')]]), { who: { name: '김거화', org: '한양대학교 기계공학부' }, buildPdf, toPdf: assert.fail });
  assert.deepEqual(out.outputs.map((o) => [o.name, o.mime, o.converted]), [
    ['전문가자문의견서_김거화_한양대.pdf', 'application/pdf', 0],
    ['전문가개인정보_김거화_한양대.pdf', 'application/pdf', 0],
  ]);
  assert.deepEqual(calls[0].names, ['[자문2] 자문의견서 - 선박 화재 안전_평가결과.pdf', '[자문7] 자문의견서 - 해상 실증_평가결과.pdf']);
  assert.equal(calls[0].title, '전문가자문의견서_김거화_한양대');
  assert.deepEqual(calls[1].names, ['전문가 이력서.pdf', '주민등록증 사본_01.png', '주민등록증 사본_02.png', '통장 사본.pdf']);
  assert.deepEqual(out.skipped, ['동의서.hwp']);
});

test('Word 로만 온 서류는 두 묶음 것을 한 번에 이 PC 의 Word 로 PDF 로 바꿔 제자리에 넣는다 — 결과는 둘 다 PDF', async () => {
  const p = person([{ id: 'A', messageId: 'm1', name: '회신.zip' }]);
  const { calls, buildPdf } = recorder();
  const asked = [], progress = [];
  const toPdf = async (list) => { asked.push(list.map((f) => f.name)); return list.map((f) => enc('%PDF from ' + f.name)); };
  const out = await buildBundles(p, files([['m1', 'A', wordZip()]]), { who: { name: '김거화' }, buildPdf, toPdf, progress: (t) => progress.push(t) });
  assert.deepEqual(asked, [[
    '[자문2] 자문의견서 - 선박 화재 안전_평가결과.docx', '[자문5] 자문의견서 - 수소 설비_평가결과.docx',
    '전문가 이력서.docx', '전문가 자문료 지급 및 개인정보 동의서.docx',
  ]], 'Word 는 한 번만');
  assert.match(progress[0], /Word 파일 4개/);
  assert.deepEqual(out.outputs.map((o) => [o.name, o.converted]), [['전문가자문의견서_김거화.pdf', 2], ['전문가개인정보_김거화.pdf', 2]]);
  assert.deepEqual(calls[0].names, ['[자문2] 자문의견서 - 선박 화재 안전_평가결과.pdf', '[자문5] 자문의견서 - 수소 설비_평가결과.pdf']);
  assert.deepEqual(calls[0].bytes, ['%PDF from [자문2] 자문의견서 - 선박 화재 안전_평가결과.docx', '%PDF from [자문5] 자문의견서 - 수소 설비_평가결과.docx']);
  assert.deepEqual(calls[1].names, ['전문가 이력서.pdf', '전문가 자문료 지급 및 개인정보 동의서.pdf', '주민등록증 사본.png', '통장 사본.pdf']);
  // Word 로 바꾸지 못하면 워드로 대신하지 않고 던진다.
  await assert.rejects(buildBundles(p, files([['m1', 'A', wordZip()]]), { who: {}, buildPdf }), /PDF 로 바꿀 수 없습니다/);
  await assert.rejects(buildBundles(p, files([['m1', 'A', wordZip()]]), { who: {}, buildPdf, toPdf: async () => { throw new Error('Word 없음'); } }), /Word 없음/);
});

test('메일 상세 — 요약 줄의 합본 보기는 접지 않고 PDF 두 개를 만들어 새 탭에 바로 열고, 위원 줄에 보기·받기를 남긴다. 같은 회신이면 다시 만들지 않는다', async (t) => {
  // (2026-12-16 사용자 지정: "여기서 바로 보기 했으면 좋겠음")
  const { window } = new JSDOM('<section id="mail"></section>');
  const $ = (id) => window.document.getElementById(id);
  const store = { mailtrackBook: normalizeBook({ settings: { autoRefreshMin: 0 }, items: [{
    id: 'sent', subject: '자문 제목', to: [address],
    consult: { requestedAt: 1, assignments: [{ address, topics }] },
    expect: [{ key: 'addr:' + address, addresses: [address], state: 'done', label: '김거화' }],
    replies: [{ id: 'one', key: 'addr:' + address, from: { address }, kind: 'reply', counted: true, hasAttachments: true, attachments: [{ id: 'A', name: '회신.zip', stored: true }] }],
  }] }) };
  const storage = { get: async () => structuredClone(store), set: async (o) => Object.assign(store, structuredClone(o)) };
  const vaultBackend = memoryBackend();
  await createVault(vaultBackend).putFile({ itemId: 'sent', messageId: 'one', attachmentId: 'A', name: '회신.zip', bytes: wordZip() });
  const downloads = [], opened = [], asked = [], logs = [];
  let converted = 0;
  const mail = createMailPanel({
    root: $('mail'), storage, vaultBackend, fetch: createMcpFake().fetch, logEvent: (...a) => logs.push(a),
    download: async (f) => { downloads.push(f); },
    openTab: (url) => { opened.push(url); },
    consultBundle: {
      buildPdf: async (list) => ({ bytes: enc('%PDF ' + list.length) }),
      toPdf: async (list) => { converted++; return list.map(() => enc('%PDF')); },
      expert: async (a) => { asked.push(a); return { name: '김거화', org: '한양대학교' }; },
    },
  });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  $('mtList').querySelector('button').click();
  const row = () => $('mtExpect').querySelector('tr[data-key="addr:' + address + '"]');
  const details = () => row().querySelector('details');
  const button = () => details().querySelector('summary [data-bundle]');
  assert.match(button().textContent, /합본 보기/);
  // 위원이 한 사람뿐이면 서류 목록은 처음부터 펴져 있다(2026-12-19) — 합본 보기는 그것을 바꾸지 않는다.
  const was = details().open;
  button().click();
  for (let i = 0; i < 200 && opened.length < 2; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(opened.length, 2, '두 PDF 를 새 탭에 연다');
  assert.ok(opened.every((u) => u.startsWith('blob:')));
  assert.equal(downloads.length, 0, '저장 창을 띄우지 않는다');
  assert.equal(details().open, was, '단추를 눌러도 서류 목록을 펼치거나 접지 않는다');
  // 목록·받을 곳 표도 위원의 성명·소속을 같은 길로 찾는다(2026-12-17) — 묻는 것은 늘 주소.
  assert.deepEqual([...new Set(asked)], [address]);
  assert.equal(row().querySelector('.mt-key').textContent, '김거화(한양대학교)', '받을 곳 표도 성명(소속)');
  for (let i = 0; i < 100 && !row().querySelector('.mt-bundle-files'); i++) await new Promise((r) => setTimeout(r, 10));
  // 만든 합본은 접힌 칸 밖 위원 줄에 — 파일마다 보기·받기.
  const files = row().querySelector('.mt-bundle-files');
  assert.ok(files && !files.closest('details'));
  assert.deepEqual([...files.querySelectorAll('.mt-bundle-name')].map((n) => n.firstChild.textContent), ['전문가자문의견서_김거화_한양대.pdf', '전문가개인정보_김거화_한양대.pdf']);
  assert.match($('mtConsultMsg').textContent, /전문가자문의견서_김거화_한양대\.pdf\(2개\) · 전문가개인정보_김거화_한양대\.pdf\(4개\) 열기 · Word 파일 4개는 이 PC 의 Word 로 PDF 로 바꿨습니다/);
  files.querySelector('[data-save="0:1"]').click();
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(downloads.map((d) => [d.name, d.mime]), [['전문가개인정보_김거화_한양대.pdf', 'application/pdf']]);
  row().querySelector('[data-view="0:0"]').click();
  assert.equal(opened.length, 3);
  assert.equal(opened[2], opened[0]);
  // 같은 회신으로 다시 누르면 다시 만들지 않고 연다.
  button().click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(opened.length, 5);
  assert.equal(converted, 1);
  assert.ok(logs.some((l) => l[2] === '자문 서류 합본' && l[1] === true));
  assert.doesNotMatch(JSON.stringify(logs), /example\.org|김거화/);
});

test('consultPeople 의 사람이 그대로 합본에 들어간다(첨부 · 건 제목)', () => {
  const item = normalizeBook({ items: [{ id: 's', subject: 's', to: [address], consult: { requestedAt: 1, assignments: [{ address, topics }] },
    expect: [{ key: 'addr:' + address, addresses: [address], state: 'done' }],
    replies: [{ id: 'one', key: 'addr:' + address, from: { address }, kind: 'reply', counted: true, hasAttachments: true, attachments: [{ id: 'A', name: '회신.zip', stored: true }] }] }] }).items[0];
  const [p] = consultPeople(item);
  assert.deepEqual(p.topics, topics);
  assert.deepEqual(p.attachments.map((a) => [a.id, a.messageId]), [['A', 'one']]);
});
