// mail.handoff 실행기(actions/runners/mail.js) — 자문 위원 한 사람의 서류 ZIP 을 행정 담당에게 Teams·쪽지로(2026-12-19). 보내는 함수는 가짜로 갈아 끼운다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDispatcher } from '../dispatch.js';
import { registerMail, TEAMS_FILE_MAX } from '../runners/mail.js';
import { specOf } from '../gate.js';
import { MAIL_DOMAIN } from '../../src/config.js';

const INPUT = {
  who: '이가상(가상대학교)', subject: '선적 전 점검 외 1건', project: '[SOC] 과제', docs: '자문 후 공문 D-9(2026-12-19)', state: '서류 5/5 · 12/19 21:50 확인함',
  to: { id: 'hgd', name: '홍길동' }, channel: 'teams', file: '자문서류_이가상_가상대.zip', count: 4,
};

function setup() {
  const calls = [], logs = [];
  const d = registerMail(createDispatcher({ log: (e) => logs.push(e) }), {
    teamsSendFile: async (m) => { calls.push(['teams', m]); return { messageId: 'm' }; },
    memoSend: async (m) => { calls.push(['memo', m]); return { dId: '1' }; },
  });
  return { d, calls, logs };
}

test('mail.handoff 명세 — live · confirm · write, 실행기 mail.handoff', () => {
  const e = specOf('mail.handoff');
  assert.deepEqual([e.status, e.confirm, e.effect, e.runner], ['live', true, 'write', 'mail.handoff']);
});

test('mail.handoff — Teams 는 id@회사 도메인에 글(제목·과제·자문·위원·공문·서류·첨부·개인정보 줄)과 ZIP 하나, 쪽지는 application/zip. 확인 지문이 없으면 돌지 않는다', async () => {
  const { d, calls, logs } = setup();
  const bytes = new Uint8Array([80, 75, 3, 4]);
  const { record } = d.build('mail.handoff', { input: INPUT, preset: { today: '2026-12-19' } });
  await assert.rejects(() => d.run(record, { file: { name: INPUT.file, bytes } }), /확인/, '사람이 누른 확인(confirmed)이 없으면 보내지 않는다');
  assert.equal(calls.length, 0);
  const r = await d.run(record, { confirmed: record.hash, file: { name: INPUT.file, bytes } });
  assert.deepEqual(r, { ok: true, channel: 'teams', to: 'hgd', file: INPUT.file, size: 4 });
  const [, m] = calls[0];
  assert.equal(m.email, `hgd@${MAIL_DOMAIN}`);
  assert.deepEqual([m.file.name, m.file.bytes], [INPUT.file, bytes]);
  assert.equal(m.html, ['자문 서류 송부 — 이가상(가상대학교)', '과제: [SOC] 과제', '자문: 선적 전 점검 외 1건', '위원: 이가상(가상대학교)', '관련 공문: 자문 후 공문 D-9(2026-12-19)',
    '서류: 서류 5/5 · 12/19 21:50 확인함', '첨부: 자문서류_이가상_가상대.zip (받은 파일 4개와 서류목록)', '신분증·통장 사본 등 개인정보가 들어 있습니다 — 업무에만 쓰고 보관에 유의해 주세요.'].map((l) => `<p>${l}</p>`).join(''));
  // 쪽지 — 공문 기록·과제가 없으면 그 줄을 뺀다(막지 않는다).
  const memo = d.build('mail.handoff', { input: { ...INPUT, channel: 'memo', docs: '', project: '' }, preset: { today: '2026-12-19' } }).record;
  await d.run(memo, { confirmed: memo.hash, file: { name: INPUT.file, bytes } });
  const [, n] = calls[1];
  assert.deepEqual([n.to, n.title, n.file.type], [['hgd'], '자문 서류 송부 — 이가상(가상대학교)', 'application/zip']);
  assert.ok(!n.lines.some((l) => /^과제|^관련 공문/.test(l)));
  assert.ok(logs.filter((l) => l.ok).length === 2 && !JSON.stringify(logs).includes('example.org'));
});

test('mail.handoff — ZIP 바이트가 없거나 이름이 기록과 다르면, Teams 로 약 2.9MB 를 넘으면 보내지 않는다', async () => {
  const { d, calls } = setup();
  const { record } = d.build('mail.handoff', { input: INPUT, preset: { today: '2026-12-19' } });
  await assert.rejects(() => d.run(record, { confirmed: record.hash, file: { name: 'other.zip', bytes: new Uint8Array(3) } }), /이름이 다릅니다/);
  await assert.rejects(() => d.run(record, { confirmed: record.hash }), /바이트가/);
  await assert.rejects(() => d.run(record, { confirmed: record.hash, file: { name: INPUT.file, bytes: new Uint8Array(TEAMS_FILE_MAX + 1) } }), /Teams 로 보낼 수 없습니다/);
  assert.equal(calls.length, 0);
  // 쪽지는 그 크기도 보낸다(사이트의 상한은 모른다 — 실패하면 사이트의 답).
  const memo = d.build('mail.handoff', { input: { ...INPUT, channel: 'memo' }, preset: { today: '2026-12-19' } }).record;
  await d.run(memo, { confirmed: memo.hash, file: { name: INPUT.file, bytes: new Uint8Array(TEAMS_FILE_MAX + 1) } });
  assert.equal(calls.length, 1);
});
