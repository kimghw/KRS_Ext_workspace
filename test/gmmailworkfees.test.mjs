// 자문 요청 메일의 표시·발송 금액은 공문에 쓰는 위원별 배정 내역을 따른다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createMailBox, MAIL_KEY } from '../gmmailbox.js';
import { composeMail, consultMailSubject, consultMailText } from '../src/gmmail.js';
import { consultCosts } from '../src/consult.js';

const draft = { subject: '', from: '2026-12-10', to: '2026-12-16', method: '서면', unit: 250000 };
function context() {
  const works = [
    { id: 'w1', topic: '도면', method: '서면', fee: 155000 },
    { id: 'w2', topic: '시험', method: '대면', hours: 2, feeMode: 'grade' },
    { id: 'w3', topic: '규격', method: '온라인', hours: 1.5, feeMode: 'flat', fee: 350000 },
  ];
  const experts = [
    { name: '김하늘', email: 'kim@example.org', grade: 'AAA', replyBy: '2026-12-28', works: ['w1', 'w2'] },
    { name: '이바다', email: 'lee@example.org', grade: 'A', replyBy: '2027-01-05', works: ['w2', 'w3'] },
    { name: '박누리', email: 'park@example.org', grade: 'S', works: ['w1'] },
  ];
  return { me: '한담당', preset: { dept: '연구팀' }, consult: { edited: true, experts, works, files: [] } };
}

test('서면 2건씩 네 위원의 요청은 공통 산출표에서 각 40만원을 읽고 옛 비용 안내를 한 줄로 바꾼다', () => {
  const ctx = context();
  const works = [{ id: 'w1', topic: '도면' }, { id: 'w2', topic: '규격' }];
  const experts = ['A', '', 'AA', 'AAA'].map((grade, i) => ({
    name: '검토위원' + i, email: 'expert' + i + '@example.org', grade, works: ['w1', 'w2'],
  }));
  Object.assign(ctx.consult, { works, experts });
  ctx.consultCosts = consultCosts(ctx.consult, draft);
  assert.equal(ctx.consultCosts.total, 1600000);
  const body = '3. 자문 방식 및 비용: 서면\n4. 비용: 각20만원 총 40만원\n별도 안내는 내일 드립니다.';
  // 산출표를 받은 뒤에도 초안에 이전 등급 금액이 남아 있을 수 있다. 메일이 따로 재계산하지 않아야 한다.
  const stale = { ...draft, method: '대면', fee: 2200000 };
  for (const input of [{ template: { subject: '검토 요청', body } }, { edits: { body } }]) {
    const c = composeMail('consult', stale, { ...ctx, ...input });
    assert.match(c.body, /서면\(1건당 20만원\)\n별도 안내/);
    assert.doesNotMatch(c.body, /4\. 비용|40만원|160만원|220만원/);
    assert.equal(c.people.length, 4);
    for (const person of c.people) {
      const text = consultMailText(c, person);
      assert.match(text, /3\. 자문 방식 및 비용: 서면\(1건당 20만원, 2건 : 40만원\)\n별도 안내/);
      assert.equal(text.match(/40만원/g).length, 1);
      assert.doesNotMatch(text, /4\. 비용|60만원|80만원|160만원|220만원/);
    }
  }
});

test('구형 서면 표와 고정 비용 문구도 배정에 따라 바꾸며 비용과 무관한 직접 쓴 문구는 남긴다', () => {
  const cases = [
    { name: '가', email: 'a@example.org', report: '규격', fee: 400000 },
    { name: '가', email: 'a@example.org', report: '도면', fee: 400000 },
    { name: '나', email: 'b@example.org', report: '도면', fee: 300000 },
  ];
  const custom = '4. 비용: 추가 출장비는 별도 협의합니다.';
  const body = '3. 자문 방식: 서면(1건당 30만원, 2건 : 60만원)\n4) 자문료 : 각 30만 원, 총 60만 원\n' + custom;
  const c = composeMail('consult', { ...draft, cases }, { edits: { body } });
  assert.match(consultMailText(c, c.people[0]), /서면\(1건당 20만원, 2건 : 40만원\)/);
  assert.match(consultMailText(c, c.people[1]), /서면\(1건 : 20만원\)/);
  assert.ok(c.body.includes(custom));
  assert.doesNotMatch(c.body, /30만|60만|4\) 자문료/);
});

test('방식이 섞인 자문은 각 위원에게 배정한 건의 시간·금액과 합계만 표시한다', () => {
  const c = composeMail('consult', draft, context());
  assert.match(c.body, /3\. 자문 방식 및 비용: 서면 · 면담 · 온라인\n/);
  assert.doesNotMatch(c.body, /만원|155,000원|시간당/);
  const [a, b, written] = c.people;
  assert.equal(consultMailSubject(c, a), '[자문 요청] 도면 외 1건');
  assert.equal(consultMailSubject(c, written), '[서면 자문 요청] 도면');
  assert.match(consultMailText(c, a), /\[자문1\] 서면 20만원 · \[자문2\] 면담 2시간 80만원 \(2건 합계 100만원\)/);
  assert.doesNotMatch(consultMailText(c, a), /온라인|35만원|75만원|2027/);
  assert.match(consultMailText(c, b), /\[자문2\] 면담 2시간 40만원 · \[자문3\] 온라인 1\.5시간 35만원 \(2건 합계 75만원\)/);
  assert.doesNotMatch(consultMailText(c, b), /80만원|100만원|155,000원|12\. 28\./);
  assert.match(consultMailText(c, written), /서면 자문을 요청드립니다\.[\s\S]*서면\(1건 : 20만원\)/);
  assert.doesNotMatch(consultMailText(c, written), /면담|온라인|155,000원|회신 기한/);
});

test('편집해 둔 표준 방식 줄에 서면만 남아 있어도 새로 정한 건별 시간과 금액을 반영한다', () => {
  const edits = { body: '3. 자문 방식 및 비용: 서면\n추가 안내' };
  const c = composeMail('consult', draft, { ...context(), edits });
  assert.match(consultMailText(c, c.people[0]), /\[자문1\] 서면 20만원 · \[자문2\] 면담 2시간 80만원 \(2건 합계 100만원\)\n추가 안내/);
});

test('기본 방식과 개별 방식이 서면이면 이전의 단가와 위원 등급을 무시하고, 직접 적은 안내는 유지한다', () => {
  const ctx = context();
  ctx.consult.works = [ctx.consult.works[0], { id: 'w2', topic: '시험', fee: 800000 }];
  const c = composeMail('consult', draft, ctx);
  assert.match(c.body, /서면\(1건당 20만원\)/);
  assert.match(consultMailText(c, c.people[0]), /서면\(1건당 20만원, 2건 : 40만원\)/);
  assert.doesNotMatch(consultMailText(c, c.people[0]), /25만원|80만원|155,000원/);
  const template = { subject: '검토 요청', body: '장소: {자문장소}\n3. 자문 방식 및 비용: 별도 협의한 일정과 조건으로 진행합니다.' };
  const custom = composeMail('consult', { ...draft, place: '회의실' }, { ...context(), template });
  assert.match(consultMailText(custom, custom.people[0]), /장소: 회의실\n3\. 자문 방식 및 비용: 별도 협의한 일정과 조건으로 진행합니다\./);
});

test('다른 문장을 고쳐도 위원별 금액은 공통 초안에 남지 않고 미리보기·임시저장·발송이 일치한다', async t => {
  const { window } = new JSDOM(readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
  const doc = window.document;
  const $ = id => doc.getElementById(id);
  const ctx = context();
  const runs = [];
  const saved = { [MAIL_KEY]: { consult: { split: true } } };
  const box = createMailBox({
    doc, current: () => ({ kind: 'consult', draft, ctx }), waitForNext: async () => {},
    storage: { get: async () => structuredClone(saved), set: async value => Object.assign(saved, structuredClone(value)) },
    actions: {
      build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async ({ input }) => { runs.push(input); return { ok: true, draftId: 'd' }; },
    },
  });
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  t.after(async () => { await box.flush(); window.close(); });
  await settle();
  const editor = $('gmMailBody');
  assert.match(editor.value, /2건 합계 100만원/);
  editor.focus();
  editor.value += '\n추가 안내';
  editor.dispatchEvent(new window.Event('input', { bubbles: true }));
  editor.blur();
  assert.match(box.state.all.consult.body, /\{서면자문료\}/);
  assert.doesNotMatch(box.state.all.consult.body, /100만원|80만원|12\. 28\./);
  $('gmMailPeople').querySelector('[data-pick="lee@example.org"]').click();
  assert.match(editor.value, /2건 합계 75만원/);
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  // 동일 금액 지급은 시간을 바꿔도 총액은 같다. 안내가 달라지므로 발송 확인은 다시 받아야 한다.
  ctx.consult.works[2].hours = 3;
  box.update();
  assert.equal(box.state.armed, 0);
  assert.match(editor.value, /온라인 3시간 35만원/);
  $('gmMailPreview').click();
  const preview = $('gmMailRendered').innerHTML;
  $('gmMailDraft').click();
  await settle();
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  assert.equal(runs.length, 6);
  for (const offset of [0, 3]) {
    assert.match(runs[offset].body, /2건 합계 100만원.*2026\. 12\. 28\./);
    assert.equal(runs[offset + 1].body, preview);
    assert.match(runs[offset + 1].body, /온라인 3시간 35만원.*2건 합계 75만원.*2027\. 1\. 5\./);
    assert.doesNotMatch(runs[offset + 2].body, /온라인|100만원|75만원/);
  }
  assert.ok(runs.every(m => m.body.includes('추가 안내')));
  $('gmMailModeOne').click();
  assert.doesNotMatch(editor.value, /만원|155,000원/);
});
