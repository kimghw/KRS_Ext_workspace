// 현황 탭의 일일 업무 카드 — 진짜 카드(dwrbox.js)에 지어낸 답을 주고, 읽는 중·못 읽음·로그인·짜기·제출마다 가이드가 맞는 자리를 가리키는지 본다.
// 카드의 그림이 바뀌면(칸 이름·끝 글·붉은 글) 여기가 먼저 빨갛게 된다. 어디에도 보내지 않는다.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { AuthError } from '../../src/net.js';
import { SHARE_KEY } from '../../src/workshare.js';
import { createDispatcher } from '../../actions/dispatch.js';
import { registerDwr } from '../../actions/runners/dwr.js';
import { createDwrBox } from '../../dwrbox.js';
import { createLook } from '../look.js';
import { createEngine } from '../engine.js';
import { FLOWS } from '../flows/index.js';

const html = fs.readFileSync(new URL('../../sidepanel.html', import.meta.url), 'utf8');
const TODAY = '2026-10-06';
const A = '차단기 개발';
const B = '드라이브 시제품';
const staff = (amt) => ({ erp: { staff: { people: [{ name: '홍길동', erp: { monthly: 1000, others: [] }, plan: Array.from({ length: 12 }, (_, i) => ({ ym: `2026-${String(i + 1).padStart(2, '0')}`, amt })) }] } } });
const BOOK = { projects: [{ id: 'a', name: A, alias: '', years: { 1: staff(300) } }, { id: 'b', name: B, alias: '', years: { 1: staff(200) } }] };
const HRROW = (date, more = {}) => ({ workDate: date.replace(/-/g, ''), sWorkHour: '8', sStartTime: '0830', planWorkHour: '8', workCodeKindName: '통상근무', workRsn: '', workStatus: '', ...more });
/** 하루는 보통 근무, 하루는 맞는 과제가 없는 출장(‘두기’로 남는다). */
const DAYS = [HRROW('2026-10-01'), HRROW('2026-10-05', { sWorkHour: '', workCodeKindName: '국내출장', workRsn: '전시회 참석', workStatus: '국내출장(07:00~23:59)' })];
const tick = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

/** 카드와 엔진을 한 화면에 세운다. goals 는 업무마다의 목표 %, dash·hr·works 는 그 답을 주는 함수. */
async function boot({ goals = { 'prj:a': 30, 'prj:b': 20 }, dash = async () => ({ rows: [] }), hr = async () => DAYS, works = async () => [{ id: '1', name: A, from: '2026-01-01' }, { id: '2', name: B, from: '2026-01-01' }] } = {}) {
  const doc = new JSDOM(html).window.document;
  const store = { myName: '홍길동', rndBook: BOOK, [SHARE_KEY]: { items: [], goals } };
  const actions = createDispatcher();
  registerDwr(actions);
  const box = createDwrBox({
    doc, storage: { get: async () => ({ ...store }), set: async (o) => { Object.assign(store, o); } }, openTab: () => {}, today: () => TODAY,
    api: { fetchUserId: async () => 'hong', fetchDashboard: dash }, workPlan: hr, actions, workList: works, every: () => {},
    createWriter: () => ({ writeDay: async (day) => ({ ok: true, status: day.op === 'submit' ? 'submitted' : 'saved', row: '1', rowName: day.title, note: '' }), close: async () => {} }),
  });
  box.toggle(true);
  await box.wire();
  let clock = 1000;
  const engine = createEngine({ flows: FLOWS, look: createLook(doc), where: () => ({ mode: 'mine', settings: false }), now: () => clock, strict: true });
  const $ = (sel) => doc.querySelector(sel);
  /** 사람이 누른 것 — 가이드가 먼저 듣고(index.js 의 capture) 패널이 다시 그린다. 누름과 누름 사이는 2초. */
  const press = async (sel) => { const n = $(sel); assert.ok(n, `누를 것이 없다: ${sel}`); at(); clock += 2000; engine.touched(n); n.click(); await tick(); };
  const at = () => { const v = engine.view(); return v.step ? `${v.scene.id}/${v.step.id}` : `${v.scene?.id}/${v.phase}`; };
  return { doc, box, engine, $, press, at };
}

test('계획 — 짠 날을 훑고 ‘두기’로 남은 날을 고른 뒤 저장·제출을 차례로 가리킨다. 제출은 두 번이라 둘째 누름을 따로 말한다', async () => {
  const { box, doc, engine, $, press, at } = await boot();
  await box.show();
  await tick();
  await press('#dwrTabPlan');
  assert.equal(at(), 'mine.plan/check');
  assert.equal(engine.view().node, $('#dwrPlan .dwr-days'));
  engine.next();
  assert.equal(at(), 'mine.plan/off', '맞는 과제가 없는 출장 날');
  engine.next();
  assert.equal(at(), 'mine.plan/text', '내용이 빈 날');
  const field = engine.view().node;
  engine.touched(field);
  field.value = '설계 검토 회의';
  field.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
  engine.release();
  await tick();
  assert.equal(at(), 'mine.plan/save');
  engine.next();
  assert.equal(at(), 'mine.plan/submit', '저장은 안 해도 된다');
  await press('#dwrPlan [data-plan="submit"]');
  assert.equal(at(), 'mine.plan/confirm');
  assert.ok(engine.view().step.care, '여기서 실제로 나간다');
  await press('#dwrPlan [data-plan="submit"]');
  assert.match($('#dwrPlan .dwr-plan-note').textContent, /제출함 1일/);
  assert.ok(!/submit|confirm/.test(at()), `제출하고도 또 누르라고 한다: ${at()}`);
});

test('계획 — 목표 % 가 없으면 모니터링에서 정하라고 하고, 모니터링에서는 그 칸을 가리킨다', async () => {
  const { box, press, at, engine } = await boot({ goals: {}, dash: async () => ({ rows: [{ date: '2026-09-30', title: A, category: '국가 R&D 과제', content: '시험', minutes: 480 }] }) });
  await box.show();
  await tick();
  await press('#dwrTabPlan');
  assert.equal(at(), 'mine.plan/goal');
  await press('#dwrTabWatch');
  assert.equal(at(), 'mine.watch/goal');
  assert.ok(engine.view().node.matches('#dwrTop .dwr-rate'));
});

test('적은 일일 업무가 하나도 없으면 목표를 넣을 줄도 없다 — 모니터링과 계획을 맴돌지 않고 업무할당에서 더하게 한다', async () => {
  const { box, doc, $, press, at, engine } = await boot({ goals: {} });
  await box.show();
  await tick();
  await press('#dwrTabPlan');
  assert.equal(at(), 'mine.plan/goal');
  await press('#dwrTabWatch');
  await press('#dwrRanges [data-range="month"]');
  assert.equal(at(), 'mine.watch/range');
  await press('#dwrRanges [data-range="year"]');
  assert.equal(at(), 'mine.watch/none');
  await press('#dwrTabAssign');
  assert.equal(at(), 'mine.assign/name');
  $('#dwrNewName').value = '차단기';
  $('#dwrNewRate').value = '20';
  engine.touched($('#dwrNewRate'));
  engine.release();
  assert.equal(at(), 'mine.assign/add');
  await press('#dwrAssign .dwr-adding [data-save]');
  assert.equal(at(), 'mine.assign/name', '더 더할 것이 있을 수 있다');
  engine.next();
  assert.equal(at(), 'mine.assign/plan', '없으면 계획으로 잇는다');
  await press('#dwrTabPlan');
  assert.equal(at(), 'mine.plan/check', '이제 짜인 날이 있다');
  assert.ok(doc.querySelector('#dwrPlan .dwr-day'));
});

test('업무할당 — 맞는 e-Class 업무가 없는 줄부터, 더할 업무의 이름을 적으면 목표와 ✓ 로 잇는다', async () => {
  const { box, doc, $, press, at, engine } = await boot({ works: async () => [{ id: '1', name: A, from: '2026-01-01' }] });
  await box.show();
  await tick();
  await press('#dwrTabAssign');
  assert.equal(at(), 'mine.assign/link');
  assert.ok(engine.view().node.closest('.dwr-link-none'));
  engine.next();
  assert.equal(at(), 'mine.assign/name');
  $('#dwrNewName').value = '표준화 지원';
  engine.touched($('#dwrNewName'));
  engine.release();
  assert.equal(at(), 'mine.assign/rate');
  $('#dwrNewRate').value = '20';
  engine.release();
  assert.equal(at(), 'mine.assign/add');
  assert.equal(engine.view().node, doc.querySelector('#dwrAssign .dwr-adding [data-save]'));
});

test('읽는 중이면 기다리라고, 읽지 못했으면 새로고침을, 로그인이 풀렸으면 로그인을 가리킨다 — 빈 칸을 두고 끝났다고 하지 않는다', async () => {
  let answer;
  const { box, $, press, at } = await boot({ dash: () => new Promise((ok, no) => { answer = { ok, no }; }) });
  box.show();
  await tick();
  for (const [tab, scene] of [['#dwrTabPlan', 'mine.plan'], ['#dwrTabAssign', 'mine.assign'], ['#dwrTabWatch', 'mine.watch']]) {
    await press(tab);
    assert.equal(at(), `${scene}/wait`);
  }
  answer.no(new Error('Failed to fetch'));
  await tick();
  for (const [tab, scene] of [['#dwrTabPlan', 'mine.plan'], ['#dwrTabAssign', 'mine.assign'], ['#dwrTabWatch', 'mine.watch']]) {
    await press(tab);
    assert.equal(at(), `${scene}/again`);
  }
  $('#refresh').disabled = true;
  assert.equal(at(), 'mine.watch/why', '예약을 찾는 동안에는 새로고침이 잠긴다');
  $('#refresh').disabled = false;
  box.show({ force: true });
  await tick();
  answer.no(new AuthError('로그인이 필요합니다.'));
  await tick();
  for (const [tab, scene] of [['#dwrTabPlan', 'mine.plan'], ['#dwrTabAssign', 'mine.assign'], ['#dwrTabWatch', 'mine.watch']]) {
    await press(tab);
    assert.equal(at(), `${scene}/login`);
  }
});

test('근태나 업무 목록만 읽지 못했으면 그 칸의 다시 읽기를 가리킨다', async () => {
  const no = async () => { throw new Error('HTTP 500'); };
  const { box, press, at, engine } = await boot({ hr: no, works: no });
  await box.show();
  await tick();
  await press('#dwrTabPlan');
  assert.equal(at(), 'mine.plan/reread');
  assert.equal(engine.view().node.dataset.plan, 'reload');
  await press('#dwrTabAssign');
  assert.equal(at(), 'mine.assign/reread');
  assert.equal(engine.view().node.dataset.assign, 'reload');
});
