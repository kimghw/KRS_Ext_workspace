import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildZip, readZip } from '../../src/zip.js';
import { handoffPdf, handoffZip, handoffZipSize, pdfName } from '../handoffpdf.js';
import { digestOf } from '../pdfs.js';

const bytes = text => new TextEncoder().encode(text);
const read = data => new TextDecoder().decode(data);
const source = (id, name, messageId = 'reply') => ({ id, name, messageId });
const file = (a, data) => ({ messageId: a.messageId, attachmentId: a.id, bytes: typeof data === 'string' ? bytes(data) : data });
const row = (a, name = a.name) => ({ state: 'received', name, origin: { messageId: a.messageId, attachmentId: a.id } });
const bundle = { buildPdf: async parts => ({ bytes: bytes(parts.map(p => read(p.bytes)).join('|')) }) };

test('한 위원의 수동 송부는 의견서와 개인 서류를 한 PDF로 합친다. ZIP 안 원문·PDF 짝과 재수신한 같은 바이트는 한 부만 넣는다', async () => {
  const a = source('a', '수신.zip'), b = source('b', '추가.hwp'), c = source('c', '중복.pdf');
  const files = [
    file(a, buildZip([
      { name: '개인/통장 사본.jpg', data: '이미지' },
      { name: '개인/이력서.docx', data: '이력서' },
      { name: '의견서.zip', data: buildZip([
        { name: '수소 설비.docx', data: '원문' }, { name: '수소 설비.pdf', data: '수소' }, { name: '화재 예방.pdf', data: '화재' },
      ]) },
    ])),
    file(b, '동의서'), file(c, '화재'), file(source('a', '별도.pdf', '거부한 회신'), '포함 금지'),
  ];
  const person = { topics: ['화재 예방', '수소 설비'], attachments: [a, b, c], rows: [{}, {}, {}, {}, row(b)] };
  const pdf = await handoffPdf(person, files, {
    ...bundle,
    toPdf: async items => {
      assert.deepEqual(items.map(f => f.name), ['이력서.docx']);
      return [bytes('Word 변환')];
    },
    officePdf: async items => {
      assert.deepEqual(items.map(f => f.name), ['추가.hwp']);
      return [{ ok: true, pdf: bytes('한글 변환') }];
    },
  });
  assert.equal(read(pdf), '화재|수소|Word 변환|한글 변환|이미지');
});

test('수동·자동 송부 모두 ZIP 안의 문서와 그림은 원본 지문으로 저장한 PDF를 쓰고 받은 PDF는 그대로 합친다', async () => {
  const a = source('a', '서류.zip'), b = source('b', '신분증.PDF');
  const files = [file(a, buildZip([
    { name: '의견서.docx', data: '문서' }, { name: '통장 사본.jpg', data: '그림' },
  ])), file(b, '신분증 원본')];
  const person = { attachments: [a, b], topics: ['의견서'], rows: [row(a, '의견서.docx'), row(b), row(a, '통장 사본.jpg')] };
  const saved = new Map([
    [await digestOf(bytes('문서')), bytes('저장한 의견서')],
    [await digestOf(bytes('그림')), bytes('저장한 그림')],
  ]);
  for (const auto of [false, true]) {
    const reads = [];
    const pdf = await handoffPdf(person, files, {
      toPdf: assert.fail, officePdf: assert.fail,
      buildPdf: async parts => {
        assert.deepEqual(parts.map(p => p.name), ['의견서.pdf', '신분증.PDF', '통장 사본.pdf']);
        return bundle.buildPdf(parts);
      },
    }, { auto, pdfByDigest: async digest => {
      reads.push(digest);
      return { state: 'converted', pdf: saved.get(digest) };
    } });
    assert.deepEqual(reads, [...saved.keys()]);
    assert.equal(read(pdf), '저장한 의견서|신분증 원본|저장한 그림');
  }
});

test('저장본이 없거나 읽을 수 없으면 Word 원본만 한 번 변환한다. 변환된 PDF를 다시 넘기지 않는다', async () => {
  const a = source('a', '[자문1] 점검.docx');
  for (const pdfByDigest of [async () => null, async () => ({ state: 'failed' }), async () => { throw new Error('읽기 실패'); }]) {
    const pdf = await handoffPdf({ attachments: [a] }, [file(a, '원본')], {
      ...bundle, officePdf: assert.fail,
      toPdf: async items => {
        assert.deepEqual(items.map(f => f.name), [a.name]);
        return [bytes('변환한 의견서')];
      },
    }, { pdfByDigest });
    assert.equal(read(pdf), '변환한 의견서');
  }
});

test('자동 송부는 회신과 첨부의 두 ID로 고른다. 같은 ZIP의 다른 파일은 제외하고 여러 항목의 근거인 한 PDF는 한 번만 넣는다', async () => {
  const a = source('a', '회신.zip'), b = source('b', '개인.pdf'), c = source('c', '참고.pdf');
  const person = { attachments: [a, b, c], topics: ['선박 점검'], rows: [row(a, '점검표.pdf'), row(b), row(b)] };
  const files = [
    file(a, buildZip([{ name: '안쪽/점검표.pdf', data: '점검' }, { name: '비공개.pdf', data: '별도' }])),
    file(b, '사본과 동의서'), file(c, '참고'), file(source('a', '다른.pdf', 'other'), '타인'),
  ];
  const auto = () => handoffPdf(person, files, bundle, { auto: true });
  assert.equal(read(await auto()), '점검|사본과 동의서');
  files[0] = file(a, buildZip([{ name: '가/점검표.pdf', data: '1' }, { name: '나/점검표.pdf', data: '2' }]));
  await assert.rejects(auto(), /특정/);
  person.rows[0].origin.attachmentId = '없음';
  await assert.rejects(auto(), /근거/);
});

test('일부 첨부 누락·빈 파일·손상 ZIP·변환 실패·0쪽 문서가 있으면 PDF 일부만 보내지 않는다', async () => {
  const a = source('a', '첫째.pdf'), b = source('b', '둘째.hwpx');
  const person = { attachments: [a, b] };
  const run = (raw, extra) => handoffPdf(person, [file(a, '첫째'), file(b, raw)], { ...bundle, ...extra });
  await assert.rejects(run(null), { code: 'MISSING_FILE' });
  await assert.rejects(run('원본'), /LibreOffice/);
  await assert.rejects(run('원본', { officePdf: async () => [{ ok: false }] }), /변환하지 못/);
  await assert.rejects(run('원본', { officePdf: async () => [] }), /파일 수/);
  b.name = '둘째.zip';
  await assert.rejects(run('손상'), /ZIP/);
  await assert.rejects(run(buildZip([{ name: '앞.pdf', data: '문서' }, { name: '뒤.pdf', data: '' }])), /비어/);
  b.name = '둘째.pdf';
  await assert.rejects(run('둘째', { buildPdf: async () => ({ bytes: bytes('첫째'), parts: [{ pages: 1 }, { pages: 0 }] }) }), /포함되지/);
});

test('ZIP 하나에 위원별 PDF만 넣고 동명이인과 한글 파일명까지 실제 바이트 수를 미리 계산한다', () => {
  const name = pdfName({ name: '이가상', org: '예시대학교 기계공학과' });
  assert.equal(name, '자문서류_이가상_예시대.pdf');
  assert.equal(pdfName(null, 'kim@example.org'), '자문서류_kim.pdf');
  const entries = [{ name, bytes: bytes('첫째') }, { name, bytes: bytes('둘째') }];
  const zip = handoffZip(entries, 1_800_000_000_000);
  assert.equal(handoffZipSize(entries), zip.length);
  assert.equal(handoffZipSize([]), 0);
  assert.deepEqual(readZip(zip).map(f => [f.name, read(f.data)]), [[name, '첫째'], ['자문서류_이가상_예시대 (2).pdf', '둘째']]);
  assert.throws(() => handoffZip([]), /PDF/);
  assert.throws(() => handoffZip([...entries, { name: '../다른.pdf', bytes: bytes('문서') }]), /이름/);
  assert.throws(() => handoffZip([...entries, { name, bytes: new Uint8Array() }]), /내용/);
});
