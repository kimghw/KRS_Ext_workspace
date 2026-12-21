import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildZip } from '../../src/zip.js';
import { collectEvidence } from '../evidence.js';
import { opinionDocx } from './fixtures/opinion.mjs';

const encode = text => new TextEncoder().encode(text);
const word = (xml, extra = []) => buildZip([{ name: 'word/document.xml', data: '<w:document>' + xml + '</w:document>' }, ...extra]);
const run = text => '<w:r><w:t>' + text + '</w:t></w:r>';
const readText = ({ bytes }) => new TextDecoder().decode(bytes);
const common = run('전문가 이력서 ■ 인적사항 성명 주민등록번호 소속 직위 ■ 경력 기관명 직위 주요 업무 작성일') +
  run('전문가 자문료 지급 및 개인정보 동의서 ■ 전문가 인적정보 성명 주민등록번호 직장 기관명 직장 전화') +
  run('은행 은행명 계좌번호(본인) ■ 개인정보 동의서 개인정보를 제공하고 이용 및 제3자 제공에 동의합니다.') +
  run('증빙서류 ■ 신분증 사본 ■ 통장 사본');
function opinion(i, answers, total = 25) {
  const check = (id, on) => '<w:sdt><w:tag w:val="' + id + '"/><w14:checked w14:val="' + Number(on) + '"/></w:sdt>';
  const controls = Array.from({ length: total }, (_, k) => check('Part' + i + '_Q' + String(k + 1).padStart(2, '0') + '_0', k < answers));
  return word(run('영역별 점수와 총점') + controls.join('') + check('INFDecision_1', true) + check('Part' + i + '_Q01_1', answers > 0), [
    { name: 'docProps/core.xml', data: '<dc:title>[자문' + i + '] 자문의견서 - 대상 ' + i + '</dc:title>' },
  ]);
}

test('통합본 ZIP · 의견서 4건과 공통 서류 4종을 읽고 번호·이름·원문을 내보내지 않는다', async () => {
  const zip = buildZip([
    ...[1, 2, 3, 4].map(i => ({ name: '[자문' + i + '] 자문의견서 - 대상 ' + i + '_평가결과.docx', data: opinionDocx(i) })),
    { name: '첨부서류/전문가 이력서.docx', data: word(run('전문가 이력서 성명 가상인 주민등록번호 소속 가상회사 직위 가상직위')) },
    { name: '첨부서류/전문가 자문료 지급 및 개인정보 동의서.pdf', data: '개인정보 동의서 성명 가상인 주민등록번호 010203-4567890 예금주 계좌번호(본인) 000-000-000001 동의합니다. 증빙서류 신분증 사본 통장 사본' },
    { name: '첨부서류/주민등록증 사본.png', data: '주민등록증 가상인 010203-4567890' },
    { name: '첨부서류/통장 사본.jpg', data: '은행 예금주 가상인 계좌번호 000-000-000001' },
  ]);
  const result = await collectEvidence([{ name: '묶음.zip', bytes: buildZip([{ name: '자문의견서_4건_첨부서류.zip', data: zip }]) }], readText);
  assert.deepEqual(result.warnings, []);
  const docs = result.documents.map(d => d.text);
  assert.equal(docs.length, 8);
  for (let i = 1; i <= 4; i++) assert.equal(docs[i - 1], '[자문' + i + '] 자문의견서 - 대상 ' + i + ' · 응답 25/25 · 작성일 기재 · 서명 있음');
  assert.match(docs[4], /전문가 이력서.*성명 기재.*소속 기재/);
  assert.match(docs[5], /개인정보 동의서.*성명 기재.*동의 문구 있음/);
  assert.doesNotMatch(docs[5], /통장|신분증/);
  assert.match(docs[6], /신분증.*식별번호 기재/);
  assert.match(docs[7], /통장 사본.*계좌번호 기재/);
  assert.doesNotMatch(JSON.stringify(result), /가상|010203|4567890|000001/);
});

test('빈 배포 양식·작성 중인 의견서·동의 거부·PDF 응답 완료를 구별한다', async () => {
  const { documents } = await collectEvidence([
    { name: '지급 서류.docx', bytes: word(common) },
    { name: '제출_평가결과.docx', bytes: opinion(1, 0) },
    { name: '2.docx', bytes: opinion(2, 3) },
    { name: '3.pdf', bytes: encode('[자문3] 자문의견서\n자료 3 검토 범위 본문\n영역별 점수와 총점 25문항 평가 완료') },
    { name: '동의서.hwpx', bytes: buildZip([{ name: 'Contents/section0.xml', data: '<hp:t>개인정보 이용 동의서 (작성 중) 동의하지 않습니다.</hp:t>' }]) },
  ], readText);
  assert.equal(documents[0].text, '전문가 이력서 · 빈 양식\n개인정보 동의서 · 빈 양식');
  assert.match(documents[1].text, /응답 0\/25.*빈 양식/);
  assert.match(documents[2].text, /응답 3\/25.*작성 중/);
  assert.match(documents[3].text, /자문3.*자료 3.*응답 25\/25/);
  assert.match(documents[4].text, /동의하지 않음.*작성 중/);
});

test('편집한 평가표의 실제 문항 수를 기준으로 Word와 PDF 응답 여부를 확인한다', async () => {
  const { documents } = await collectEvidence([
    { name: '1.docx', bytes: opinion(1, 1, 1) },
    { name: '2.docx', bytes: opinion(2, 25, 100) },
    { name: '3.docx', bytes: opinion(3, 100, 100) },
    { name: '4.pdf', bytes: encode('[자문4] 자문의견서\n자료 4 검토 범위 본문\n3문항 평가 완료') },
    { name: '5.pdf', bytes: encode('[자문5] 자문의견서\n총 7문항 중 미응답 2문항을 제외한 점수입니다.') },
    { name: '6.pdf', bytes: encode('[자문6] 자문의견서\n총 100문항 중 미응답 100문항') },
    { name: '7.pdf', bytes: encode('[자문7] 자문의견서\n영역별 점수와 총점 미응답 1문항') },
  ], readText);
  assert.match(documents[0].text, / · 응답 1\/1 · 작성일 확인 불가 · 서명 확인 불가$/, '이름표 칸이 없으면 작성일·서명을 알 수 없다');
  assert.match(documents[1].text, /응답 25\/100.*작성 중/);
  assert.match(documents[2].text, / · 응답 100\/100 · 작성일/);
  assert.match(documents[3].text, / · 응답 3\/3 · 작성일/);
  assert.match(documents[4].text, /응답 5\/7.*작성 중/);
  assert.match(documents[5].text, /응답 0\/100.*빈 양식/);
  assert.match(documents[6].text, /응답 24\/25.*작성 중/);
});

test('지급 서류에 삽입된 사본은 로컬 OCR로 확인하고 외부 링크와 서명 이미지는 건너뛴다', async () => {
  const embedded = word(common + '<a:blip r:embed="id"/><a:blip r:embed="link"/><a:blip r:embed="sig"/>', [
    { name: 'word/media/photo.png', data: '운전면허증 00-00-000000-00' },
    { name: 'word/media/signature.png', data: '가상 서명' },
    { name: 'word/_rels/document.xml.rels', data: '<Relationships><Relationship Id="id" Target="media/photo.png"/>' +
      '<Relationship Id="link" Target="https://example.org/img.png" TargetMode="External"/><Relationship Id="sig" Target="media/signature.png"/></Relationships>' },
  ]);
  const seen = [];
  const { documents, warnings } = await collectEvidence([{ name: '공통.docx', bytes: embedded }], file => { seen.push(file.name); return readText(file); });
  assert.deepEqual(seen, ['photo.png']);
  assert.deepEqual(warnings, []);
  assert.match(documents[0].text, /신분증 · 운전면허증 · 식별번호 기재/);
  assert.doesNotMatch(documents[0].text, /통장|0000/);
});

test('미수신 바이트·해독 실패·스크립트·과다 ZIP은 이름만 표시하고 후속 정상 자료 처리를 계속한다', async () => {
  const result = await collectEvidence([
    { name: '이력서.docx', bytes: null },
    { name: '신분증_010203-4567890.pdf', bytes: encode('운전면허증') },
    { name: '통장.html', bytes: encode('<script>내용</script>') },
    { name: '오류.zip', bytes: encode('invalid') },
    { name: 'too-many.zip', bytes: buildZip(Array.from({ length: 101 }, (_, i) => ({ name: i + '.txt', data: '과다' }))) },
    { name: '유효.txt', bytes: encode('자문의견서\n대상 보고서: 자료 1\n검토의견: 별도의 검토가 필요합니다.') },
  ], () => { throw Error('OCR 메시지 원문'); });
  assert.equal(result.documents.length, 6);
  assert.equal(result.warnings.length, 5);
  assert.ok(result.documents.slice(0, 5).every(d => d.text === ''));
  assert.match(result.documents[5].text, /자료 1.*의견 기재/);
  assert.doesNotMatch(JSON.stringify(result), /010203|4567890|메시지|script|별도의 검토/);
  assert.deepEqual(result.documents.map(d => !!d.unread), [false, true, true, true, true, false],
    '바이트를 받았는데 읽지 못한 것만 판독 불가(받지 못한 이력서는 아님)');
});

test('자문의견서의 서명·작성일 — DOCX는 이름표 옆 칸(글자·그린 서명)에서, PDF는 작성일만 글에서. 값은 내보내지 않는다', async () => {
  const pdf = date => encode('[자문5] 자문의견서\n자료 5 검토 범위 본문\n소속·직위 성명 작성일 ' + date + '\n25문항 평가 완료\n자문위원 성명 서명');
  const { documents } = await collectEvidence([
    { name: '1.docx', bytes: opinionDocx(1) },
    { name: '2.docx', bytes: opinionDocx(2, { sign: 'ink' }) },
    { name: '3.docx', bytes: opinionDocx(3, { date: '', sign: '' }) },
    { name: '4.docx', bytes: opinionDocx(4, { sign: '(인)', answers: 23 }) },
    { name: '5.pdf', bytes: pdf('2026. 12. 15.') },
    { name: '6.pdf', bytes: pdf('년      월      일') },
  ], readText);
  const tail = d => d.text.split(' · 응답 ')[1];
  assert.deepEqual(documents.map(tail), [
    '25/25 · 작성일 기재 · 서명 있음',
    '25/25 · 작성일 기재 · 서명 있음',
    '25/25 · 작성일 없음 · 서명 없음',
    '23/25 · 작성 중 · 작성일 기재 · 서명 없음',
    '25/25 · 작성일 기재 · 서명 확인 불가',
    '25/25 · 작성일 없음 · 서명 확인 불가',
  ]);
  assert.doesNotMatch(JSON.stringify(documents), /가상인|2026/);
});

test('PDF 자문의견서의 서명은 읽는 쪽이 서명란을 재어 준 값으로 — 있음·없음, 못 재면 확인 불가. 본문 글로는 속일 수 없다(2026-12-18)', async () => {
  const body = '[자문1] 자문의견서\n자료 1 검토 범위 본문\n작성일 2026. 12. 15.\n25문항 평가 완료\n자문위원 성명 서명 · 서명 있음';
  const asked = [];
  // 읽는 쪽(src/consultreceipt.js readConsultText)은 sign 을 달라고 하면 { text, sign } — 이름으로 정해 흉내 낸다.
  const read = ({ name, bytes, sign }) => {
    asked.push([name, !!sign]);
    const text = new TextDecoder().decode(bytes);
    if (!sign) return text;
    return { text, sign: name.startsWith('ink') ? true : name.startsWith('blank') ? false : null };
  };
  const { documents } = await collectEvidence([
    { name: 'ink.pdf', bytes: encode(body) }, { name: 'blank.pdf', bytes: encode(body) }, { name: 'scan.pdf', bytes: encode(body) },
    { name: 'photo.png', bytes: encode('전문가 이력서 성명:가상인') },
  ], read);
  assert.deepEqual(documents.slice(0, 3).map(d => d.text.split(' · ').at(-1)), ['서명 있음', '서명 없음', '서명 확인 불가'], '본문에 "서명 있음" 이 있어도 값이 없으면 확인 불가');
  assert.deepEqual(asked, [['ink.pdf', true], ['blank.pdf', true], ['scan.pdf', true], ['photo.png', false]], '서명은 PDF 에만 묻는다');
  // 글만 돌려주는 읽기(옛 것)도 그대로 된다.
  const old = await collectEvidence([{ name: 'ink.pdf', bytes: encode(body) }], ({ bytes }) => new TextDecoder().decode(bytes));
  assert.match(old.documents[0].text, / · 서명 확인 불가$/);
});

test('Word 통합본을 PDF 로 저장한 의견서 — 문항마다 ☐·☑ 다섯 칸을 세어 응답을 본다. 문항 줄을 다 찾지 못하면 세지 않는다(2026-12-21)', async () => {
  // 실제 PDF(pdf.js 글자 층)의 꼴 — 문항 글이 두 줄로 꺾이고, 의견 칸에 숫자로 시작하는 줄이 끼며, '응답 현황'·'n문항 평가 완료' 글은 없다.
  const row = (q, on, wrap) => String(q).padStart(2, '0') + ' 가상 문항 ' + q + (wrap ? '을 설명하\n였는가?' : '은 적절한가?') + ' ' + [0, 1, 2, 3, 4].map(k => (k === on ? '☑' : '☐')).join(' ');
  const body = rows => '가상 보고서 외 1건 [자문4] 자문의견서\n작성일 2026. 12. 20.\n가. 목적 및 방향성 소계 ( 18 ) / 20점\n번호 평가 문항 0점 1점 2점 3점 4점\n'
    + rows.join('\n') + '\n개인 평가 의견\n10 % 이상은 다시 볼 것\n종합 평가와 수정 제안 총 25문항 100점 만점\n영역별 점수와 총점 문항당 4점 영역당 20점\n총점 01~25 100점 89점';
  const all = Array.from({ length: 25 }, (_, i) => row(i + 1, 3, i % 4 === 0));
  const noted = [...all.slice(0, 11), '12 개 항목은 다시 볼 것', ...all.slice(11)];
  const { documents } = await collectEvidence([
    { name: 'full.pdf', bytes: encode(body(all)) },
    { name: 'one-blank.pdf', bytes: encode(body(all.map((r, i) => (i === 6 ? row(7, -1, false) : r)))) },
    { name: 'cut.pdf', bytes: encode(body(all.slice(0, 20))) },
    { name: 'noted.pdf', bytes: encode(body(noted)) },
  ], readText);
  assert.match(documents[0].text, /^\[자문4\] 자문의견서 · 응답 25\/25 · 작성일 기재 · 서명 확인 불가$/);
  assert.match(documents[1].text, / · 응답 24\/25 · 작성 중 · /);
  assert.doesNotMatch(documents[2].text, /응답 \d/, '문항 줄이 모자라면 미응답으로 세지 않는다 — 평가 점수 확인 불가');
  assert.match(documents[3].text, / · 응답 25\/25 · /, '의견 칸의 숫자 줄은 문항이 아니다');
});

test('지급 서류 PDF 의 증빙서류 쪽 사본 그림 — 읽는 쪽이 재어 준 값(copies)으로만 "사본 그림 있음". 본문 글로는 생기지 않는다(2026-12-21)', async () => {
  const pay = '전문가 이력서 성명:가상인 소속:가상회사\n증빙서류\n■ 신분증 사본\n■ 통장 사본 복사본 또는 온라인 화면 캡처본 가능';
  const marks = { 'both.pdf': { id: true, bank: true }, 'id.pdf': { id: true, bank: false } };
  const read = ({ name, bytes, sign }) => {
    const text = new TextDecoder().decode(bytes);
    if (!sign) return text;
    return marks[name] ? { text, sign: null, copies: marks[name] } : { text, sign: null };
  };
  const { documents } = await collectEvidence([
    { name: 'both.pdf', bytes: encode(pay) }, { name: 'id.pdf', bytes: encode(pay) },
    { name: 'none.pdf', bytes: encode(pay + '\n신분증 · 사본 그림 있음\n통장 사본 · 사본 그림 있음') },
  ], read);
  assert.match(documents[0].text, /^신분증 · 사본 그림 있음$/m);
  assert.match(documents[0].text, /^통장 사본 · 사본 그림 있음$/m);
  assert.match(documents[1].text, /^신분증 · 사본 그림 있음$/m);
  assert.doesNotMatch(documents[1].text, /통장 사본 · 사본 그림/);
  assert.doesNotMatch(documents[2].text, /사본 그림 있음/, '본문에 같은 글이 있어도 값이 없으면 생기지 않는다');
});
