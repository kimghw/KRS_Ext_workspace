// 공문 탭 구매 갈래의 구독 칸(gmsubbox.js) — jsdom 으로 그려 눌러 본다(2026-12-23 사용자 지정: "구매에 구독을 넣고 … 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면
// 알아서 계산 … 담에 새로운 견적서 넣으면 그걸로 대체 할 수도 있게"). 줄 더하기·서비스사와 플랜 고르기·기간과 사용자 적기·환율·직접 입력·줄 지우기,
// 읽은 문서의 요금으로 요금표 바꾸기·더하기·기본 요금표로, 사용자 → 직급 기억. 셈은 test/gmsubscribe.test.mjs. 저장소는 흉내 — 어디에도 보내지 않는다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { createSubBox } from '../gmsubbox.js';
import { SUB_BOOK_KEY, DEFAULT_PLANS, sumSubs } from '../src/gmsubscribe.js';
import { blankDraft, subscribeAuto } from '../src/gongmun.js';

const require = createRequire(process.env.JSDOM_BASE || import.meta.url);
const { JSDOM } = require('jsdom');

let pass = 0;
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 구독 칸 하나를 세운다 — 패널이 하는 대로 onChange 에서 subscribeAuto 로 다시 셈한다. */
async function boot({ saved = null, w = { draft: blankDraft('purchase', { me: '홍길동' }), touched: [], source: { label: '주문 화면 · Anthropic' } } } = {}) {
  const dom = new JSDOM('<!doctype html><body><section id="gmSubs" class="gm-subs hidden"></section></body>');
  const { window } = dom;
  globalThis.document = window.document;
  globalThis.Element = window.Element;
  const store = saved ? { [SUB_BOOK_KEY]: saved } : {};
  const storage = { get: async (key) => ({ [key]: store[key] }), set: async (patch) => { Object.assign(store, JSON.parse(JSON.stringify(patch))); } };
  const state = { w, changes: 0 };
  const box = window.document.getElementById('gmSubs');
  const sub = createSubBox({
    box, escapeHtml, work: () => state.w, me: () => '홍길동', today: () => '2026-12-23', storage,
    onChange: (work) => { state.changes++; work.draft = subscribeAuto(work.draft, { touched: work.touched }).draft; },
  });
  await sub.load();
  const q = (sel) => box.querySelector(sel);
  const fire = (node, type) => node.dispatchEvent(new window.Event(type, { bubbles: true }));
  const pick = (sel, value) => { const node = q(sel); node.value = value; fire(node, 'change'); };
  const type = (sel, value) => { const node = q(sel); node.value = value; fire(node, 'input'); fire(node, 'change'); };
  return { window, box, sub, state, store, q, pick, type, click: (sel) => q(sel).click() };
}

console.log('구독 칸');
await ta('초안이 없으면 숨고, 있으면 접힌 머리와 기본 요금표 줄이 선다', async () => {
  const none = await boot({ w: null });
  assert.ok(none.box.classList.contains('hidden'));
  const { box, q } = await boot();
  assert.ok(!box.classList.contains('hidden'));
  assert.equal(q('details').open, false);
  assert.match(q('.gm-subs-book').textContent, /기본.*LLM 서비스 구독 플랜\.pdf.*9건/);
  assert.equal(q('[data-act="sub-default"]'), null);
  assert.equal(box.querySelectorAll('.gm-sub').length, 0);
});

await ta('구독 품의로 시작하면 칸이 펴지고 첫 줄이 내 이름·12개월로 선다', async () => {
  const { sub, state, q } = await boot();
  sub.start();
  assert.equal(q('details').open, true);
  assert.equal(state.w.draft.subs.length, 1);
  assert.equal(q('[data-i="0"] [data-k="user"]').value, '홍길동');
  assert.equal(q('[data-i="0"] [data-k="months"]').value, '12');
  assert.deepEqual([...q('[data-k="servicePick"]').options].map((o) => o.textContent), ['서비스사 고르기', 'Anthropic · Claude', 'OpenAI · ChatGPT', 'Google · Google AI', '직접 입력']);
  assert.match(q('[data-amount]').textContent, /서비스사·플랜을 고르세요/);
});

await ta('서비스사·플랜을 고르고 기간·직급을 적으면 금액과 합계를 셈해 초안의 품목 표·합계·품목 요지·구매처가 된다', async () => {
  const { sub, state, q, pick, type } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'ChatGPT');
  // 서비스사를 고르면 그 서비스의 첫 플랜이 든다 — 플랜을 Pro 200 으로 바꾼다.
  assert.equal(state.w.draft.subs[0].plan, 'Pro 100');
  assert.deepEqual([...q('[data-k="planPick"]').options].map((o) => o.textContent), ['플랜 고르기', 'Pro 100 · 월 159,000원', 'Pro 200 · 월 299,000원', '직접 입력']);
  pick('[data-i="0"] [data-k="planPick"]', 'Pro 200\u0001month');
  type('[data-i="0"] [data-k="months"]', '6');
  type('[data-i="0"] [data-k="rank"]', '책임연구원');
  assert.match(q('[data-amount]').textContent, /1,794,000원.*299,000원 × 6개월/);
  assert.equal(q('[data-total]').textContent, '합계 1,794,000원');
  const d = state.w.draft;
  assert.deepEqual([d.total, d.gist, d.vendor, d.items.length], [1794000, 'ChatGPT Pro 200 구독', 'OpenAI', 1]);
  assert.equal(d.items[0].spec, '사용자 홍길동 책임연구원 · 6개월 · 월 299,000원 · 부가세 포함');
  // 원화 줄뿐이면 환율 칸은 없다.
  assert.equal(q('[data-sub="rate"]'), null);
});

await ta('외화 플랜은 환율 칸이 서고, 환율을 적으면 셈하며 마지막 환율로 남는다', async () => {
  const { sub, state, store, q, pick, type } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'Claude');
  pick('[data-i="0"] [data-k="planPick"]', 'Max\u0001month');
  assert.ok(q('[data-sub="rate"]'));
  assert.match(q('[data-amount]').textContent, /환율 없음\(USD\)/);
  assert.equal(state.w.draft.total, null);
  type('[data-sub="rate"]', '1450');
  assert.equal(state.w.draft.fxRate, 1450);
  assert.equal(state.w.draft.total, 1914000);
  assert.match(q('[data-amount]').textContent, /1,914,000원.*부가세 포함 여부 확인/);
  assert.equal(q('[data-sub="rate"]').value, '1,450');
  assert.equal(store[SUB_BOOK_KEY].rate, 1450);
  // 부가세를 별도로 바꾸면 10% 를 더한다.
  pick('[data-i="0"] [data-k="vat"]', 'excluded');
  assert.equal(state.w.draft.total, 2105400);
  // 결제를 연으로 바꾸면 요금표에 연 요금이 있는 플랜(Pro)은 그 요금으로.
  pick('[data-i="0"] [data-k="planPick"]', 'Pro\u0001month');
  pick('[data-i="0"] [data-k="cycle"]', 'year');
  assert.deepEqual([state.w.draft.subs[0].price, state.w.draft.subs[0].cycle], [220, 'year']);
  assert.equal(state.w.draft.items[0].name, 'Claude Pro 연간 구독');
});

await ta('남겨 둔 환율은 다음 초안의 첫 외화 줄에 저절로 든다', async () => {
  const { sub, state, pick } = await boot({ saved: { rate: 1400 } });
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'Claude');
  assert.equal(state.w.draft.fxRate, 1400);
  assert.equal(state.w.draft.total, 22 * 1400 * 12);
});

await ta('＋ 구독 줄은 앞 줄의 플랜·기간을 잇고 사용자는 비운다 — 삭제하면 다시 셈한다', async () => {
  const { sub, state, box, q, pick, type, click } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'Google AI');
  type('[data-i="0"] [data-k="months"]', '3');
  click('[data-act="sub-add"]');
  assert.equal(box.querySelectorAll('.gm-sub').length, 2);
  assert.deepEqual([state.w.draft.subs[1].plan, state.w.draft.subs[1].months, state.w.draft.subs[1].user], ['Plus', 3, '']);
  type('[data-i="1"] [data-k="user"]', '김철수');
  assert.equal(state.w.draft.total, 7500 * 3 * 2);
  assert.equal(state.w.draft.gist, 'Google AI Plus 구독');
  click('[data-i="0"] [data-act="sub-del"]');
  assert.equal(state.w.draft.subs.length, 1);
  assert.equal(state.w.draft.subs[0].user, '김철수');
  assert.equal(state.w.draft.total, 22500);
  click('[data-i="0"] [data-act="sub-del"]');
  assert.deepEqual([state.w.draft.items, state.w.draft.total, state.w.draft.gist], [[], null, '']);
});

await ta('직접 입력 — 요금표에 없는 서비스·플랜과 요금을 적는다', async () => {
  const { sub, state, q, pick, type } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', '__custom');
  assert.equal(q('[data-k="planPick"]'), null);
  type('[data-i="0"] [data-k="provider"]', 'GitHub');
  type('[data-i="0"] [data-k="service"]', 'Copilot');
  type('[data-i="0"] [data-k="plan"]', 'Business');
  type('[data-i="0"] [data-k="price"]', '29,000');
  assert.deepEqual([state.w.draft.total, state.w.draft.gist, state.w.draft.vendor], [348000, 'Copilot Business 구독', 'GitHub']);
  // 다시 그려도 직접 입력 칸이 남는다.
  sub.paint();
  assert.equal(q('[data-i="0"] [data-k="service"]').value, 'Copilot');
  assert.equal(q('[data-k="servicePick"]').value, '__custom');
});

await ta('사용자와 직급을 적어 두면 다음에 이름만 적어도 직급이 든다', async () => {
  const first = await boot();
  first.sub.start();
  first.type('[data-i="0"] [data-k="rank"]', '책임연구원');
  assert.deepEqual(first.store[SUB_BOOK_KEY].people, { 홍길동: '책임연구원' });
  const { sub, state, q, type, click } = await boot({ saved: first.store[SUB_BOOK_KEY] });
  sub.start();
  assert.equal(state.w.draft.subs[0].rank, '책임연구원');
  click('[data-act="sub-add"]');
  type('[data-i="1"] [data-k="user"]', '홍길동');
  assert.equal(state.w.draft.subs[1].rank, '책임연구원');
  assert.equal(q('[data-i="1"] [data-k="rank"]').value, '책임연구원');
});

console.log('요금표');
const READ = [{ service: 'Claude', provider: 'Anthropic', plan: 'Max', price: 120, currency: 'USD', cycle: 'month', vat: 'excluded' }, { service: 'Claude', provider: 'Anthropic', plan: 'Team', price: 30, currency: 'USD', cycle: 'month', vat: 'excluded' }];
const read = () => ({ draft: blankDraft('purchase', { me: '홍길동' }), touched: [], source: { label: '견적서 · Anthropic · 2027-01-05' }, readPlans: READ.map((p) => ({ ...p })) });

await ta('읽은 문서의 요금이 있으면 칸이 펴지고 요금표 바꾸기·더하기가 선다', async () => {
  const { q } = await boot({ w: read() });
  assert.equal(q('details').open, true);
  assert.match(q('.gm-subs-read').textContent, /읽은 문서의 요금 2건.*Claude Max 월 \$120.*Claude Team 월 \$30/);
  assert.ok(q('[data-act="sub-replace"]') && q('[data-act="sub-merge"]'));
});

await ta('요금표 바꾸기 — 읽은 요금만 남고 저장되며, 기본 요금표로 되돌린다', async () => {
  const { sub, state, store, q, click } = await boot({ w: read() });
  click('[data-act="sub-replace"]');
  assert.deepEqual(sub.book().plans.map((p) => `${p.plan} ${p.price}`), ['Max 120', 'Team 30']);
  assert.deepEqual([store[SUB_BOOK_KEY].source, store[SUB_BOOK_KEY].at], ['견적서 · Anthropic · 2027-01-05', '2026-12-23']);
  assert.deepEqual(state.w.readPlans, []);
  assert.equal(q('.gm-subs-read'), null);
  assert.match(q('.gm-subs-book').textContent, /바꾼 요금표.*견적서 · Anthropic.*2건/);
  click('[data-act="sub-add"]');
  assert.deepEqual([...q('[data-k="servicePick"]').options].map((o) => o.textContent), ['서비스사 고르기', 'Anthropic · Claude', '직접 입력']);
  click('[data-act="sub-default"]');
  assert.deepEqual(store[SUB_BOOK_KEY].plans, []);
  assert.match(q('.gm-subs-book').textContent, /기본.*9건/);
  assert.equal(q('[data-k="servicePick"]').options.length, 5);
});

await ta('요금표에 더하기 — 같은 플랜은 읽은 요금으로 바꾸고 새 플랜은 더한다(다른 서비스는 그대로)', async () => {
  const { sub, click } = await boot({ w: read() });
  click('[data-act="sub-merge"]');
  const plans = sub.book().plans;
  assert.equal(plans.length, DEFAULT_PLANS.length + 1);
  assert.deepEqual([plans.find((p) => p.plan === 'Max').price, plans.find((p) => p.plan === 'Max').vat], [120, 'excluded']);
  assert.equal(plans.at(-1).plan, 'Team');
  assert.ok(plans.some((p) => p.service === 'ChatGPT'));
});

await ta('요금표를 바꿔도 쓰던 줄의 요금은 그대로다(줄이 요금을 베껴 가진다)', async () => {
  const w = read();
  w.draft = subscribeAuto({ ...w.draft, subs: [{ ...DEFAULT_PLANS[2], months: 12, user: '홍길동' }], fxRate: 1000 }).draft;
  const { state, click } = await boot({ w });
  click('[data-act="sub-replace"]');
  assert.equal(state.w.draft.subs[0].price, 110);
  assert.equal(state.w.draft.total, sumSubs(state.w.draft.subs, 1000).total);
});

console.log(`\n${pass}개 통과`);
