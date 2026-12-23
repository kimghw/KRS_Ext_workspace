// 회신 기한은 공문 자문 기간과 별개다. 실제 Outlook 호출 없이 패널이 넘기는 본문까지 확인한다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createMailBox, MAIL_KEY, MAIL_TEMPLATES_KEY } from '../gmmailbox.js';
import { composeMail, consultMailText, mailOf, mailTemplateProblem } from '../src/gmmail.js';

const draft = { subject: '시험 절차', from: '2026-12-10', to: '2026-12-16', method: '서면' };
function context() {
  const experts = [
    { name: '김하늘', email: 'kim@example.org', replyBy: '2026-12-29', works: ['w1'] },
    { name: '이바다', email: 'lee@example.org', replyBy: '2027-01-05', works: ['w1'] },
    { name: '박누리', email: 'park@example.org', works: ['w1'] },
  ];
  return { me: '한담당', preset: { dept: '연구팀' }, consult: { edited: true, experts, works: [{ id: 'w1', report: '절차.pdf' }], files: [] } };
}

test('기한이 없는 위원은 기본 안내를 생략하고, 자유 양식은 지정한 자리에만 날짜를 넣는다', () => {
  const ctx = context();
  const c = composeMail('consult', draft, ctx);
  assert.match(c.body, /회신 기한: 김하늘 2026\. 12\. 29\. · 이바다 2027\. 1\. 5\.\n/);
  const individual = consultMailText(c, c.people[0]);
  assert.match(individual, /회신 기한: 2026\. 12\. 29\./);
  assert.doesNotMatch(individual, /이바다|2027/);
  assert.doesNotMatch(consultMailText(c, c.people[2]), /회신 기한|회신기한|미정/);
  ctx.consult.experts[0].replyBy = '2026-02-30';
  ctx.consult.experts[1].replyBy = '';
  assert.doesNotMatch(composeMail('consult', draft, ctx).body, /회신 기한|회신기한/);
  const template = { subject: '검토 부탁드립니다', body: '협의한 일정대로 진행 부탁드립니다.' };
  assert.ok(!composeMail('consult', draft, { ...context(), template }).body.includes('회신 기한'));
  for (const body of ['{회신기한?}', '{회신기한}\n{회신기한}']) {
    assert.equal(mailTemplateProblem('consult', { ...template, body }).field, 'body');
  }
  assert.equal(mailTemplateProblem('consult', { ...template, subject: '{회신기한}' }).field, 'subject');
});

const html = readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const settle = () => new Promise(resolve => setTimeout(resolve, 0));
async function panel(t, saved = {}) {
  const { window } = new JSDOM(html);
  const doc = window.document;
  const $ = id => doc.getElementById(id);
  const ctx = context();
  const runs = [];
  const box = createMailBox({
    doc, current: () => ({ kind: 'consult', draft, ctx }), waitForNext: async () => {},
    storage: { get: async () => structuredClone(saved), set: async value => Object.assign(saved, structuredClone(value)) },
    actions: {
      build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async record => { runs.push(record); return { ok: true, draftId: 'd' }; },
    },
  });
  t.after(async () => { await box.flush(); window.close(); });
  await settle();
  const type = (el, value) => { el.value = value; el.dispatchEvent(new window.Event('input', { bubbles: true })); };
  return { $, box, type, runs, experts: ctx.consult.experts };
}

test('기존 양식과 직접 수정한 본문에서도 선택한 위원의 회신 기한을 표시하고 발송한다', async t => {
  const template = { subject: '요청', body: '2. 자문 일자: {자문기간}\n3. 자문 방식: {자문방식장소}' };
  const ctx = context();
  ctx.consult.experts[0].replyBy = '2026-12-28';
  for (const tpl of [template, mailOf('consult')]) {
    const c = composeMail('consult', { ...draft, from: '', to: '' }, { ...ctx, template: tpl });
    const one = consultMailText(c, c.people[0]);
    assert.match(one, /2\. 회신 기한: 2026\. 12\. 28\./);
    assert.equal(one.match(/2026\. 12\. 28\./g).length, 1);
    assert.doesNotMatch(one, /\[자문기간\]|2027/);
    assert.ok(!c.missing.includes('자문기간'));
  }
  const separate = composeMail('consult', draft, { ...ctx, template });
  assert.match(consultMailText(separate, separate.people[0]), /자문 일자: 2026\. 12\. 10\..*12\. 16\..*\n회신 기한: 2026\. 12\. 28\./);

  const body = '안내\n2. 자문 일자: 12월 22일 오전 회신(일정 확인 부탁드립니다)\n추가 안내';
  const saved = { [MAIL_KEY]: { consult: { body, split: true } }, [MAIL_TEMPLATES_KEY]: { consult: template } };
  const { $, box, experts, runs } = await panel(t, saved);
  experts[0].replyBy = '2026-12-28';
  box.update();
  assert.match($('gmMailBody').value, /2026\. 12\. 28\. 오전 회신\(일정 확인 부탁드립니다\)/);
  assert.match($('gmMailPeople').textContent, /회신 12\/28/);
  $('gmMailPreview').click();
  assert.match($('gmMailRendered').textContent, /2026\. 12\. 28\. 오전 회신/);
  $('gmMailDraft').click();
  await settle();
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  assert.equal(runs.length, 6);
  for (const offset of [0, 3]) {
    assert.match(runs[offset].input.body, /2026\. 12\. 28\. 오전 회신/);
    assert.match(runs[offset + 1].input.body, /2027\. 1\. 5\. 오전 회신/);
    assert.doesNotMatch(runs[offset + 1].input.body, /12\. 28\.|12월 22일/);
  }
  assert.equal(saved[MAIL_KEY].consult.body, body);
});

test('예전 기본 본문은 기한을 반영하고, 한 통의 받는 사람을 바꾸면 그 위원의 기한만 남는다', async t => {
  const old = mailOf('consult').body.replace('회신 기한: {회신기한}\n', '');
  const saved = { [MAIL_TEMPLATES_KEY]: { consult: { subject: '저장한 제목', body: old } } };
  const { $, box, type, experts, runs } = await panel(t, saved);
  assert.equal($('gmMailSubject').value, '저장한 제목');
  assert.match($('gmMailBody').value, /김하늘 2026\. 12\. 29\. · 이바다 2027\. 1\. 5\./);
  type($('gmMailTo'), 'LEE@example.org');
  assert.doesNotMatch($('gmMailBody').value, /12\. 29\./);
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  experts[1].replyBy = '2027-01-08';
  box.update();
  assert.equal(box.state.armed, 0);
  $('gmMailDraft').click();
  await settle();
  assert.match(runs[0].input.body, /회신 기한: 2027\. 1\. 8\./);
  assert.doesNotMatch(runs[0].input.body, /12\. 29\.|1\. 5\.|회신기한/);
});

test('공통 템플릿과 직접 고친 초안에 날짜 대신 자리를 남기고 미리보기대로 위원별 임시저장·발송한다', async t => {
  const saved = {};
  const { $, type, runs, box } = await panel(t, saved);
  $('gmMailModeEach').click();
  $('gmMailTplOpen').click();
  const text = $('gmMailTplBody');
  type(text, '검토 부탁드립니다.\n회신 기한: ');
  text.focus();
  text.setSelectionRange(text.value.length, text.value.length);
  [...$('gmMailTplVars').children].find(b => b.textContent === '{회신기한}').click();
  assert.ok(text.value.endsWith('회신 기한: {회신기한}'));
  $('gmMailTplPreview').click();
  assert.match($('gmMailTplResultBody').textContent, /회신 기한: 2026\. 12\. 29\./);
  $('gmMailTplSave').click();
  await settle();
  const edit = $('gmMailBody');
  edit.focus();
  assert.match(edit.value, /회신 기한: \{회신기한\}/);
  type(edit, '공통 공지\n' + edit.value);
  edit.blur();
  await box.flush();
  assert.match(saved[MAIL_KEY].consult.body, /회신 기한: \{회신기한\}/);
  assert.doesNotMatch(saved[MAIL_KEY].consult.body, /12\. 29\./);
  $('gmMailPreview').click();
  const previews = box.state.composed.people.map(({ key }) => {
    // 위원을 고를 때마다 목록을 다시 그린다.
    $('gmMailPeople').querySelector('[data-pick="' + key + '"]').click();
    return $('gmMailRendered').innerHTML;
  });
  assert.match(previews[0], /공통 공지.*회신 기한: 2026\. 12\. 29\./);
  assert.match(previews[1], /공통 공지.*회신 기한: 2027\. 1\. 5\./);
  assert.doesNotMatch(previews[1], /12\. 29\./);
  assert.doesNotMatch(previews[2], /회신 기한|회신기한/);
  $('gmMailDraft').click();
  await settle();
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  assert.deepEqual(runs.map(r => r.action), [...Array(3).fill('gongmun.maildraft'), ...Array(3).fill('gongmun.mail')]);
  assert.deepEqual(runs.map(r => r.input.body), [...previews, ...previews]);
});
