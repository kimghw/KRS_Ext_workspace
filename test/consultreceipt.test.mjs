import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readConsultText, askConsultReceipt } from '../src/consultreceipt.js';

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
