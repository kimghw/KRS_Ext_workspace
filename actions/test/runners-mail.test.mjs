// mail.handoff 실행기(actions/runners/mail.js) — 자문 위원 한 사람의 서류 ZIP 을 행정 담당에게 Teams·쪽지로(2026-12-19). 보내는 함수는 가짜로 갈아 끼운다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDispatcher } from '../dispatch.js';
import { registerMail, TEAMS_FILE_MAX } from '../runners/mail.js';
import { specOf } from '../gate.js';
import { makeRecord } from '../record.js';
import { MAIL_DOMAIN } from '../../src/config.js';
import { createConsultSend } from '../../src/consultsend.js';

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
  assert.equal(e.fields.messageTitle.max, 160);
  assert.equal(e.fields.messageBody.max, 2000);
});

test('mail.handoff — 수동·자동 송부 모두 편집한 제목과 본문을 사용하고 Teams에는 HTML을 이스케이프한다', async () => {
  const { d, calls, logs } = setup();
  const sender = createConsultSend({ actions: d, today: () => '2026-12-23' });
  const file = { name: INPUT.file, bytes: new Uint8Array([80, 75, 3, 4]) };
  const messageTitle = '[SOC] 자문비 지출 요청 <1건>';
  const messageBody = 'D-9 관련 자문비 지출을 부탁드립니다.\n\n<의견서> & 지급서류를 첨부합니다.';
  for (const channel of ['teams', 'memo']) {
    const input = { ...INPUT, channel, messageTitle, messageBody };
    await sender.send({ input, file });
    const auto = { ...input, state: '전원 필수 서류 수신 · 자동 송부' };
    delete auto.count;
    const approval = JSON.parse(JSON.stringify(sender.approve(auto)));
    await sender.sendApproved({ approval, file });
    approval.record.input.messageBody = '승인 후 바뀐 글';
    await assert.rejects(sender.sendApproved({ approval, file }), /바뀌었습니다/);
  }
  assert.deepEqual(calls.map(([channel]) => channel), ['teams', 'teams', 'memo', 'memo']);
  assert.equal(logs.length, 4);
  for (const { data } of logs) {
    assert.equal(data.record.input.who, INPUT.who);
    assert.ok(!('messageTitle' in data.record.input) && !('messageBody' in data.record.input));
    assert.doesNotMatch(JSON.stringify(data), /자문비 지출 요청|지출을 부탁드립니다/);
  }
  for (const [channel, m] of calls) {
    if (channel === 'memo') assert.deepEqual([m.title, m.lines], [messageTitle, messageBody.split('\n')]);
    else assert.equal(m.html, '<p>[SOC] 자문비 지출 요청 &lt;1건&gt;</p><p>D-9 관련 자문비 지출을 부탁드립니다.</p><p><br></p><p>&lt;의견서&gt; &amp; 지급서류를 첨부합니다.</p>');
  }
});

test('mail.handoff — 제목·본문 칸이 없던 자동 송부 승인 기록은 원래 지문과 예전 문구 그대로 실행한다', async () => {
  const { d, calls } = setup();
  const input = { ...INPUT, state: '전원 필수 서류 수신 · 자동 송부', channel: 'memo', count: null };
  // 현재 명세로 build하지 않고 예전 저장 형태로 만든다. 새 선택 칸이 추가돼도 실행 시 기존 지문이 맞아야 한다.
  const record = makeRecord('mail.handoff', { input, preset: { today: '2026-12-23' }, by: 'ui' });
  const approval = { record, confirmed: record.hash };
  const file = { name: input.file, bytes: new Uint8Array([80, 75, 3, 4]) };
  await createConsultSend({ actions: d }).sendApproved({ approval, file });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][1].title, '자문 서류 송부 — 이가상(가상대학교)');
  assert.deepEqual(calls[0][1].lines, [
    '과제: [SOC] 과제', '자문: 선적 전 점검 외 1건', '위원: 이가상(가상대학교)', '관련 공문: 자문 후 공문 D-9(2026-12-19)',
    '서류: 전원 필수 서류 수신 · 자동 송부', '첨부: 자문서류_이가상_가상대.zip', '신분증·통장 사본 등 개인정보가 들어 있습니다 — 업무에만 쓰고 보관에 유의해 주세요.',
  ]);
});

test('mail.handoff — 편집한 제목·본문이 한쪽만 있거나 제목에 줄바꿈이 있거나 길이 제한을 넘으면 전송하지 않는다', async () => {
  const { d, calls } = setup();
  const file = { name: INPUT.file, bytes: new Uint8Array([80, 75, 3, 4]) };
  const build = (messageTitle, messageBody) => d.build('mail.handoff', {
    input: { ...INPUT, messageTitle, messageBody }, preset: { today: '2026-12-23' },
  }).record;
  for (const record of [build('제목'), build(' ', '본문'), build('제목', ' \n '), build('제목\r\n다음 줄', '본문')]) {
    await assert.rejects(d.run(record, { confirmed: record.hash, file }), /제목/);
  }
  assert.throws(() => build('가'.repeat(161), '본문'), /160자/);
  assert.throws(() => build('제목', '가'.repeat(2001)), /2000자/);
  assert.equal(calls.length, 0);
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
