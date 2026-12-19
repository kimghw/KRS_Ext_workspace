// 한글 옛 형식(.hwp) 읽기(ooxml/hwp.js)와 그것을 쓰는 자문 서류 확인(evidence.js)·일반 메일의 받을 것(asks.js)
// (2026-12-19 사용자 지정: "PDF 도 hwp도 docx 도 판별할 수 있게 해줘").
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildZip } from '../../src/zip.js';
import { isHwp, readHwp } from '../ooxml/hwp.js';
import { collectEvidence } from '../evidence.js';
import { checkConsult, consultLabels } from '../consult.js';
import { readDocs } from '../asks.js';
import { cfb, hwpFile, para, png, table } from './fixtures/hwp.mjs';

const readText = ({ bytes }) => new TextDecoder().decode(bytes);
/** 자문의견서 꼴 — 첫 표 작성일, 끝 표 서명(칸은 sign). */
const opinion = (sign, date = '2026. 12. 19.') => [
  ...para(0, '[자문1] 자문의견서'),
  ...para(0, '자료 1 검토 범위 본문'),
  ...table(0, [['소속·직위', '가상기관', '작성일', date]]),
  ...para(0, '영역별 점수와 총점 25문항 평가 완료'),
  ...table(0, [['자문위원 성명', '가상인', '서명', sign]]),
];

test('본문·표 칸 글자를 문서 차례로 읽고, 작은 흐름(미니 섹터)·큰 흐름·압축·그림을 푼다', async () => {
  const long = '가'.repeat(3000); // 본문을 4096 바이트 넘게 — 큰 흐름 섹터 사슬
  const bytes = hwpFile({
    body: [...para(0, '전문가 이력서'), ...table(0, [['성명', '가상인'], [{ text: '경력', span: 2 }]]), ...para(0, long)],
    bin: { 'BIN0001.png': png('그림 하나'), 'BIN0002.jpg': [0xff, 0xd8, 0xff, 1, 2, 3], 'BIN0003.bin': png('').map(() => 7) },
  });
  assert.equal(isHwp(bytes), true);
  const doc = await readHwp(bytes);
  assert.equal(doc.locked, false);
  assert.deepEqual(doc.text.split('\n').slice(0, 4), ['전문가 이력서', '성명', '가상인', '경력']);
  assert.ok(doc.text.endsWith(long));
  assert.deepEqual(doc.images.map((i) => i.name), ['BIN0001.png'], '그림 머리가 있는 것만, 작은 것(10 KiB 아래)·그림이 아닌 것은 뺀다');
  assert.match(new TextDecoder().decode(doc.images[0].bytes), /그림 하나/);
  assert.ok(doc.used > 6000, '푼 바이트를 센다');
  // 압축하지 않은 문서(속성 bit0 꺼짐)도.
  const plain = await readHwp(hwpFile({ body: para(0, '누르지 않은 본문'), flags: 0 }));
  assert.equal(plain.text, '누르지 않은 본문');
});

test('작성일·서명 이름표 오른쪽 칸 — 글자·그린 서명(그림·곡선)은 있음, 빈 칸·(인)·작은 그림·사각형은 없음, 뜬 그림이 따로 있으면 모름', async () => {
  const form = async (sign, extra = []) => (await readHwp(hwpFile({ body: [...opinion(sign), ...extra] }))).form;
  assert.deepEqual(await form('가상인'), { date: true, sign: true }, '서명을 글자로');
  assert.deepEqual(await form({ objects: [{ w: 3000, h: 1200 }] }), { date: true, sign: true }, '그림 서명(글자처럼 취급)');
  assert.deepEqual(await form({ objects: [{ w: 3000, h: 1200, kind: 'curve' }] }), { date: true, sign: true }, '펜으로 그린 곡선');
  assert.deepEqual(await form({ objects: [{ w: 3000, h: 1200, inline: false }] }), { date: true, sign: true }, '칸 안에 붙인 뜬 그림');
  assert.deepEqual(await form(''), { date: true, sign: false }, '빈 칸');
  assert.deepEqual(await form('(인)'), { date: true, sign: false }, '(인)만');
  assert.deepEqual(await form({ text: '(서명)', objects: [{ w: 1200, h: 1200 }] }), { date: true, sign: false }, '글꼴에 없는 글자를 그린 작은 그림(12pt)');
  assert.deepEqual(await form({ objects: [{ w: 3000, h: 1200, kind: 'rect' }] }), { date: true, sign: false }, '사각형은 서명이 아니다');
  const floating = [...para(0, '', { extended: 1 }), ...(await import('./fixtures/hwp.mjs')).picture(1, { w: 3000, h: 1200, inline: false })];
  assert.deepEqual(await form('', floating), { date: true, sign: null }, '서명 칸이 비었는데 문서에 뜬 그림이 있으면 서명란 위에 놓였을 수 있다');
  assert.deepEqual((await readHwp(hwpFile({ body: [...table(0, [['작성일', '년   월   일']]), ...para(0, '본문')] }))).form, { date: false, sign: null });
  // 합친 칸 — 오른쪽 칸은 같은 행의 다음 열이다(차례상 다음 칸이 아래 행이어도).
  const merged = await readHwp(hwpFile({ body: table(0, [[{ text: '자문위원', span: 2 }, '서명'], ['가', '나', '다']]) }));
  assert.equal(merged.form.sign, null, '서명이 행의 끝이면 오른쪽 칸이 없다 — 다음 행의 칸을 보지 않는다');
});

test('암호·배포용·DRM 문서는 미리보기 글만(locked), 한글이 아닌 것·깨진 것은 던지고, 압축 폭탄은 한도에서 멈춘다', async () => {
  for (const flags of [1 | 2, 1 | 4, 1 | 16]) {
    const doc = await readHwp(hwpFile({ body: para(0, '본문'), flags, prv: '<전문가 이력서><성명>', bin: { 'BIN0001.png': png('사본') } }));
    assert.deepEqual([doc.locked, doc.text, doc.images.length], [true, '전문가 이력서 성명', 0], 'flags ' + flags);
  }
  assert.equal(isHwp(buildZip([{ name: 'a.txt', data: 'x' }])), false);
  assert.equal(isHwp(cfb([['WordDocument', [1, 2, 3]]])), false, '다른 OLE 문서(옛 워드)');
  await assert.rejects(readHwp(new TextEncoder().encode('HWP Document File V3.00')), /한글\(hwp 5\.x\) 파일이 아닙니다/);
  await assert.rejects(readHwp(cfb([['WordDocument', [1, 2, 3]]])), /한글\(hwp 5\.x\) 파일이 아닙니다/);
  const broken = hwpFile({ body: para(0, '본문') });
  broken.fill(0xff, 512, 1024); // FAT 섹터를 망가뜨린다
  await assert.rejects(readHwp(broken), /깨졌습니다/);
  const bomb = hwpFile({ body: Array.from({ length: 2000 }, () => para(0, '가'.repeat(200))).flat() });
  await assert.rejects(readHwp(bomb, { maxBytes: 64 * 1024 }), /압축 폭탄/);
});

test('자문 서류 확인 — hwp 지급 서류는 docx 처럼 이력서·동의서를 읽고 삽입된 사본을 이 PC 에서 OCR, hwp 의견서는 작성일·서명까지 보고 그림은 읽지 않는다', async () => {
  const payment = hwpFile({
    body: [
      ...para(0, '전문가 이력서'),
      ...table(0, [['성명', '가상인', '주민등록번호', '******-*******'], ['소속', '가상대학교', '직위', '교수']]),
      ...para(0, '전문가 자문료 지급 및 개인정보 동의서'),
      ...table(0, [['성명', '가상인', '주민등록번호', '******-*******'], ['기관명', '가상대학교', '직장전화', '***']]),
      ...para(0, '개인정보를 제공하고 이용에 동의합니다.'),
      ...para(0, '증빙서류'),
    ],
    bin: { 'BIN0001.jpg': [0xff, 0xd8, 0xff, ...png('주민등록증 가상인 010203-4567890').slice(4)], 'BIN0002.png': png('은행 예금주 가상인 계좌번호 000-000-000001') },
  });
  const seen = [];
  const read = (file) => { seen.push(file.name); return readText(file); };
  const signed = hwpFile({ body: opinion({ objects: [{ w: 3000, h: 1200 }] }), bin: { 'BIN0001.png': png('서명 그림') } });
  const { documents, warnings } = await collectEvidence([
    { name: '[첨부3] 자문비 지급을 위한 서류 요청(KMOU 위원).hwp', bytes: payment },
    { name: '[자문1] 자문의견서.hwp', bytes: signed },
    { name: '자문의견서 빈 서명.hwp', bytes: hwpFile({ body: opinion('') }) },
  ], read);
  assert.deepEqual(warnings, []);
  assert.deepEqual(seen, ['BIN0001.jpg', 'BIN0002.png'], '의견서의 그림(서명)은 OCR 하지 않는다');
  const lines = documents[0].text.split('\n');
  assert.match(lines[0], /^전문가 이력서 · 성명 기재 · 소속 기재/);
  assert.match(lines[1], /^개인정보 동의서 · 성명 기재 · 소속 기재/);
  assert.match(documents[0].text, /신분증 · 주민등록증 · 식별번호 기재/);
  assert.match(documents[0].text, /통장 사본 · 예금주 · 계좌번호 기재/);
  // 제목 줄 다음의 '… 검토 범위' 앞이 대상 문서 이름이다(PDF 와 같은 셈) — 배정 건과 맞춰 볼 수 있다.
  assert.equal(documents[1].text, '[자문1] 자문의견서 - 자료 1 · 응답 25/25 · 작성일 기재 · 서명 있음');
  assert.equal(documents[2].text, '[자문1] 자문의견서 - 자료 1 · 응답 25/25 · 작성일 기재 · 서명 없음');
  assert.doesNotMatch(JSON.stringify(documents), /가상|010203|000001/, '값은 내보내지 않는다');
  assert.ok(documents.every((d) => !d.unread));
});

test('자문 서류 확인 — 읽지 못하는 hwp(옛 3.0·깨짐)는 전처럼 판독 불가, 잠긴 hwp 는 앞부분만 읽었다고 알린다', async () => {
  const { documents, warnings } = await collectEvidence([
    { name: '옛 한글.hwp', bytes: new TextEncoder().encode('HWP Document File V3.00 ...') },
    { name: '잠김.hwp', bytes: hwpFile({ body: para(0, '본문'), flags: 3, prv: '<전문가 자문료 지급 및 개인정보 동의서><동의합니다>' }) },
  ], readText);
  assert.deepEqual(documents.map((d) => [d.text, !!d.unread]), [['', true], ['개인정보 동의서 · 동의 문구 있음', false]]);
  assert.deepEqual(warnings, ['옛 한글.hwp — 내용을 확인하지 못했습니다.', '잠김.hwp — 암호·배포용 한글 문서라 앞부분만 읽었습니다.']);
});

test('일반 메일의 받을 것 — hwp 첨부도 글을 읽는다(ZIP 안의 것도), 그림 OCR 은 하지 않는다', async () => {
  const doc = hwpFile({ body: [...para(0, '견적서'), ...table(0, [['합계', '1,200,000원']])], bin: { 'BIN0001.png': png('그림') } });
  const seen = [];
  const { documents, warnings } = await readDocs([
    { name: '견적서.hwp', bytes: doc },
    { name: '묶음.zip', bytes: buildZip([{ name: '안/견적서2.hwp', data: doc }]) },
  ], (f) => { seen.push(f.name); return readText(f); });
  assert.deepEqual(warnings, []);
  assert.deepEqual(seen, []);
  assert.equal(documents.length, 2);
  for (const d of documents) assert.match(d.text, /견적서.*합계.*1,200,000원/s);
});

test('다른 기관의 양식 — 이력서의 "이름" 칸도 기재로 보고, 읽었지만 서류의 흔적이 없는 hwp 는 판독 불가가 아니라 확인 필요(까닭과 함께)', async () => {
  const cv = (name) => hwpFile({ body: [...para(0, '전문가 이력 사항'), ...table(0, [['이름', name, '주민등록번호', ''], ['소속', '', '직위', '']]), ...para(0, '나. 학력'), ...para(0, '다. 경력')] });
  // 지급 요청서 — '개인정보 활용동의 서명' 은 우리 동의서 꼴이 아니라 흔적이 없다(빈 칸만 보고 기재로 치지 않는다).
  const request = hwpFile({ body: [...para(0, '전문가 활용비 지급 요청서'), ...table(0, [['개인정보 활용동의 서명', '성명', '(서명)'], ['계좌번호', '', '']])] });
  const { documents, warnings } = await collectEvidence([
    { name: '이력 사항.hwp', bytes: cv('가상인') }, { name: '빈 이력 사항.hwp', bytes: cv('') }, { name: '지급 요청서.hwp', bytes: request },
  ], readText);
  assert.deepEqual(documents.map((d) => [d.text, !!d.unread, !!d.blank]), [
    ['전문가 이력서 · 성명 기재', false, false], ['전문가 이력서 · 작성 여부 확인 필요', false, false], ['', false, true],
  ]);
  assert.deepEqual(warnings, ['지급 요청서.hwp — 읽었지만 자문 서류의 기재 흔적을 찾지 못했습니다.']);

  // 서류 확인에서 — 판독 불가로 보이지 않고 확인 필요, 까닭은 '읽었지만 흔적이 없다'.
  const topics = ['선적 전 점검'];
  const person = (names) => ({ address: 'a@example.org', topics, stamp: 's', unavailable: false,
    attachments: names.map((name, i) => ({ id: 'A' + i, messageId: 'r1', name })), rows: consultLabels(topics).map((label) => ({ label, state: 'ready' })) });
  const files = [request, cv('가상인')].map((bytes, i) => ({ messageId: 'r1', attachmentId: 'A' + i, bytes }));
  const blankWhy = '서류의 기재 흔적을 찾지 못한 첨부가 있어 미수신으로 단정하지 않음';
  // ① 그 파일 하나뿐 — 읽은 글(흔적)이 없어 Claude 를 부르지 않는다.
  const alone = await checkConsult(person(['지급 요청서.hwp']), files.slice(0, 1), { readText, ask: assert.fail, now: () => 0 });
  assert.deepEqual(alone.checks.map((c) => [c.state, c.note]), Array(5).fill(['review', blankWhy]));
  // ② 다른 서류와 함께 — Claude 가 그 파일을 신분증·통장·동의서로 짚어도 근거가 없으니 확인 필요, 이력서는 이력 사항 hwp 로 수신.
  const ask = async () => ({ checks: [1, 2, 3, 4, 5].map((slot) => ({ slot, state: slot === 1 ? 'missing' : 'received', source: slot === 1 ? 0 : slot === 5 ? 2 : 1 })) });
  const result = await checkConsult(person(['지급 요청서.hwp', '이력 사항.hwp']), files, { readText, ask, now: () => 0 });
  assert.deepEqual(result.checks.map((c) => [c.state, c.note || '']), [
    ['review', blankWhy],
    ...Array(3).fill(['review', '읽었지만 서류의 기재 흔적을 찾지 못함']),
    ['received', ''],
  ]);
  assert.ok(result.checks.every((c) => c.state !== 'unreadable'));
});

test('자문 서류 확인 — 최정환 캡처의 꼴: 의견서 셋은 docx, 지급 서류 넷은 hwp 하나(이력서·동의서 + 사본 그림)면 일곱 모두 수신', async () => {
  const topics = ['선적 전 점검과 화재 예방', '화재 탐지와 비상 대응', '2차 폭발 실증시험 결과보고서'];
  const payment = hwpFile({
    body: [
      ...para(0, '전문가 이력서'), ...table(0, [['성명', '가상인', '주민등록번호', '******-*******'], ['소속', '가상대학교', '직위', '교수']]),
      ...para(0, '전문가 자문료 지급 및 개인정보 동의서'), ...table(0, [['성명', '가상인', '주민등록번호', '******-*******'], ['기관명', '가상대학교', '직장전화', '***']]),
      ...para(0, '개인정보를 제공하고 이용에 동의합니다.'), ...para(0, '증빙서류'),
    ],
    bin: { 'BIN0001.jpg': [0xff, 0xd8, 0xff, ...png('주민등록증 가상인 010203-4567890').slice(4)], 'BIN0002.png': png('은행 예금주 가상인 계좌번호 000-000-000001') },
  });
  const { opinionDocx } = await import('./fixtures/opinion.mjs');
  const names = ['자문의견서 1.docx', '자문의견서 2.docx', '자문의견서 3.docx', '[첨부3] 자문비 지급을 위한 서류 요청(KMOU 위원).hwp'];
  const person = { address: 'a@example.org', topics, stamp: 's', unavailable: false,
    attachments: names.map((name, i) => ({ id: 'A' + i, messageId: 'r1', name })), rows: consultLabels(topics).map((label) => ({ label, state: 'ready' })) };
  const files = [...topics.map((title, i) => opinionDocx(i + 1, { title })), payment].map((bytes, i) => ({ messageId: 'r1', attachmentId: 'A' + i, bytes }));
  const ask = async (input) => {
    assert.doesNotMatch(input, /가상|010203|000001/);
    return { checks: [1, 2, 3, 4, 5, 6, 7].map((slot) => ({ slot, state: 'received', source: slot <= 3 ? slot : 4 })) };
  };
  const result = await checkConsult(person, files, { readText, ask, now: () => 0 });
  assert.deepEqual(result.checks.map((c) => c.state), Array(7).fill('received'));
  assert.deepEqual(result.warnings, []);
});
