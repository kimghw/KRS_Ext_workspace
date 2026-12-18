// 메일 탭 일반 메일의 받을 것 제안·회신 확인(src/mailasks.js) — 로컬 Claude CLI 만 쓰고, 명세(input.yaml mailAsk·mailReceipt)를 지난 답만 받는다.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askMailAsks, askMailReceipt, askMailReply } from '../src/mailasks.js';

test('받을 것 제안·회신 확인은 네이티브 Claude CLI만 이용하고 유효한 답만 받는다', async (t) => {
  const before = globalThis.chrome;
  t.after(() => { if (before) globalThis.chrome = before; else delete globalThis.chrome; });
  const calls = [];
  let result = null;
  globalThis.chrome = { runtime: { sendNativeMessage: async (_, msg) => { calls.push(msg); return result; } } };

  result = { ok: true, data: { asks: [{ kind: 'file', label: '사업자등록증 사본', check: null }, { kind: 'content', label: '참석 여부', check: '날짜 포함' }] } };
  assert.deepEqual(await askMailAsks('보낸 메일'), result.data);
  result = { ok: true, data: { asks: [] } };
  assert.deepEqual(await askMailAsks('보낸 메일'), { asks: [] }, '요청이 없는 메일은 빈 목록');
  result = { ok: false, error: '테스트 오류' };
  await assert.rejects(askMailAsks('보낸 메일'), /Claude CLI/);

  const checks = [{ slot: 1, state: 'received', source: 2 }];
  result = { ok: true, data: { checks } };
  assert.deepEqual(await askMailReceipt('회신'), { checks });
  result = { ok: true, data: { checks: [...checks, { slot: 2, state: 'invalid', source: 0 }] } };
  await assert.rejects(askMailReceipt('회신'), /Claude CLI/, '틀린 칸이 있으면 받지 않는다');
  result = { ok: false, error: '테스트 오류' };
  await assert.rejects(askMailReceipt('회신'), /Claude CLI/);

  // 회신 판정(2026-12-18) — 판정 코드만 받는다. 명세 밖의 코드나 칸이면 받지 않는다(메일 탭은 확인 필요로 남긴다).
  const verdict = { decision: 'accept', reason: 'partial', covers: [{ slot: 1 }, { slot: 3 }] };
  result = { ok: true, data: verdict };
  assert.deepEqual(await askMailReply('회신'), verdict);
  result = { ok: true, data: { ...verdict, reason: 'because' } };
  await assert.rejects(askMailReply('회신'), /Claude CLI/, '모르는 까닭 코드는 받지 않는다');
  result = { ok: false, error: '테스트 오류' };
  await assert.rejects(askMailReply('회신'), /Claude CLI/);

  assert.deepEqual(calls.map((c) => c.task), ['mailAsk', 'mailAsk', 'mailAsk', 'mailReceipt', 'mailReceipt', 'mailReceipt', 'mailReply', 'mailReply', 'mailReply']);
  assert.deepEqual(calls[0], { task: 'mailAsk', input: '보낸 메일' });
});
