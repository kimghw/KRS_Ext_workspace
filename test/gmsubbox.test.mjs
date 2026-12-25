// 공문 탭 구매 갈래의 구독 칸(gmsubbox.js) — jsdom 으로 그려 눌러 본다(2026-12-23 사용자 지정: "구매에 구독을 넣고 … 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면
// 알아서 계산 … 담에 새로운 견적서 넣으면 그걸로 대체 할 수도 있게"). 줄 더하기·서비스사와 플랜 고르기·기간과 사용자 적기·환율·직접 입력·줄 지우기,
// 읽은 문서의 요금으로 요금표 바꾸기·더하기·기본 요금표로, 사용자 → 직급 기억. 셈은 test/gmsubscribe.test.mjs. 저장소는 흉내 — 어디에도 보내지 않는다.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

import { createSubBox } from '../gmsubbox.js';
import { SUB_BOOK_KEY, DEFAULT_PLANS, sumSubs } from '../src/gmsubscribe.js';
import { createShotStore } from '../src/gmsubshots.js';
import { sourceKind } from '../src/urlcap.js';
import { blankDraft, subscribeAuto } from '../src/gongmun.js';

const require = createRequire(process.env.JSDOM_BASE || import.meta.url);
const { JSDOM } = require('jsdom');

let pass = 0;
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 구독 칸 하나를 세운다 — 패널이 하는 대로 onChange 에서 subscribeAuto 로 다시 셈한다. */
async function boot({ saved = null, w = { draft: blankDraft('purchase', { me: '홍길동' }), touched: [], source: { label: '주문 화면 · Anthropic' } }, more = {} } = {}) {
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
    ...more,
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
  assert.deepEqual([d.total, d.gist, d.vendor, d.items.length], [1794000, 'ChatGPT Pro 200 구독', 'OpenAI 웹페이지', 1]);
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

// 2026-12-23 사용자 지정: "추가 하면,, 1개가 아니라 2개 이상 다른 종을 추가해서 넣을 수 있게 해줘, 그리고 사용자도 추가할 수 있게 해줘, 같은 요금제에 … 구독줄을 접었다 편ㅆ다 할 수 있게 해줘"
await ta('＋ 구독 줄은 다른 종을 넣는 새 줄이다 — 서비스사를 비우고 앞 줄의 기간·시작월만 잇는다(사용자는 내 이름). 여러 종의 합계를 셈한다', async () => {
  const { sub, state, box, q, pick, type, click } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'Google AI');
  type('[data-i="0"] [data-k="months"]', '3');
  type('[data-i="0"] [data-k="start"]', '2027-02');
  click('[data-act="sub-add"]');
  assert.equal(box.querySelectorAll('.gm-sub').length, 2);
  const added = state.w.draft.subs[1];
  assert.deepEqual([added.service, added.plan, added.price, added.months, added.start, added.user], ['', '', null, 3, '2027-02-01', '홍길동']);
  assert.equal(q('[data-i="1"] [data-k="servicePick"]').value, '', '서비스사를 고르게 비어 있다');
  // 적어 둔 줄과 새 줄이 갈린다 — 번호가 붙고, 서비스를 고르기 전의 줄만 강조색 '새 구독'이다.
  assert.deepEqual([...box.querySelectorAll('.gm-sub')].map((li) => [li.querySelector('.gm-sub-no').textContent, li.querySelector('.gm-sub-name').textContent, li.querySelector('.gm-sub-name').classList.contains('new'), li.querySelector('details').open]),
    [['1', 'Google AI Plus', false, false], ['2', '새 구독', true, true]]);
  pick('[data-i="1"] [data-k="servicePick"]', 'ChatGPT');
  click('[data-act="sub-add"]');
  pick('[data-i="2"] [data-k="servicePick"]', 'Google AI');
  pick('[data-i="2"] [data-k="planPick"]', 'Pro\u0001month');
  assert.deepEqual(state.w.draft.subs.map((l) => `${l.service} ${l.plan}`), ['Google AI Plus', 'ChatGPT Pro 100', 'Google AI Pro']);
  assert.equal(state.w.draft.total, (7500 + 159000 + 29000) * 3);
  assert.equal(state.w.draft.gist, 'Google AI Plus 외 2건 구독');
  assert.match(q('.gm-subs-add').title, /다른 서비스·플랜/);
});

await ta('줄의 사용자 단추는 같은 요금제에 사용자만 비운 줄을 바로 아래에 더한다 — 삭제하면 다시 셈한다', async () => {
  const { sub, state, box, q, pick, type, click } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'Google AI');
  type('[data-i="0"] [data-k="months"]', '3');
  type('[data-i="0"] [data-k="rank"]', '책임연구원');
  click('[data-act="sub-add"]');
  pick('[data-i="1"] [data-k="servicePick"]', 'ChatGPT');
  // 첫 줄(Google AI Plus)에 사용자를 더한다 — ChatGPT 줄 앞, 첫 줄 바로 아래에 선다.
  click('[data-i="0"] [data-act="sub-user"]');
  assert.equal(box.querySelectorAll('.gm-sub').length, 3);
  assert.deepEqual(state.w.draft.subs.map((l) => `${l.service} ${l.plan} ${l.months} ${l.user}${l.rank}`), ['Google AI Plus 3 홍길동책임연구원', 'Google AI Plus 3 ', 'ChatGPT Pro 100 3 홍길동책임연구원']);
  assert.match(q('[data-i="0"] [data-act="sub-user"]').textContent, /사용자/);
  assert.match(q('[data-i="0"] [data-act="sub-user"]').getAttribute('aria-label'), /같은 요금제에 사용자 더하기/);
  click('[data-i="2"] [data-act="sub-del"]');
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

await ta('구독 줄은 접었다 편다 — 접힌 줄의 머리에 플랜 · 사용자 · 기간 · 금액이 보이고, 줄을 더하면 셈이 끝난 줄은 접힌다', async () => {
  const { sub, state, box, window, q, pick, type, click } = await boot();
  sub.start();
  const fold = (i) => q(`[data-i="${i}"] details.gm-sub-fold`);
  assert.equal(fold(0).open, true, '첫 줄은 펴져 있다');
  assert.equal(q('[data-i="0"] .gm-sub-name').textContent, '새 구독');
  pick('[data-i="0"] [data-k="servicePick"]', 'ChatGPT');
  type('[data-i="0"] [data-k="rank"]', '수석연구원');
  // 치는 동안에도 머리가 따라온다(다시 그리지 않는다).
  assert.equal(q('[data-i="0"] [data-head]').textContent, 'ChatGPT Pro 100홍길동 수석연구원 · 12개월1,908,000원');
  // 머리의 단추는 줄을 접지 않는다 — 접고 펴는 것은 머리를 누를 때만.
  assert.ok(q('[data-i="0"] summary [data-act="sub-user"]') && q('[data-i="0"] summary [data-act="sub-del"]'), '사용자·삭제는 접힌 줄에도 있게 머리에 둔다');
  click('[data-i="0"] [data-act="sub-user"]');
  assert.deepEqual([fold(0).open, fold(1).open], [false, true], '셈이 끝난 줄은 접히고 새 줄이 펴진다');
  // 줄마다 번호가 붙고, 아직 서비스를 고르지 않은 줄만 '새 구독'(강조)이다(2026-12-23 사용자 지정: "이전구독 새로운 구독  구분이 안간다").
  assert.deepEqual([...box.querySelectorAll('.gm-sub summary .gm-sub-no')].map((n) => n.textContent), ['1', '2']);
  assert.deepEqual([...box.querySelectorAll('.gm-sub-name')].map((n) => [n.textContent, n.classList.contains('new')]), [['ChatGPT Pro 100', false], ['ChatGPT Pro 100', false]]);
  // 사용자가 접힌 줄을 펴면 다시 그려도 펴진 채다.
  fold(0).open = true;
  fold(0).dispatchEvent(new window.Event('toggle'));
  sub.paint();
  assert.deepEqual([fold(0).open, fold(1).open], [true, true]);
  fold(1).open = false;
  fold(1).dispatchEvent(new window.Event('toggle'));
  sub.paint();
  assert.deepEqual([fold(0).open, fold(1).open], [true, false]);
  // 줄을 지우면 접힘도 자리를 따라간다.
  click('[data-i="0"] [data-act="sub-del"]');
  assert.equal(box.querySelectorAll('.gm-sub').length, 1);
  assert.equal(fold(0).open, false);
  assert.equal(state.w.draft.subs[0].user, '');
});

await ta('다시 연 초안 — 줄이 둘 이상이면 셈이 끝난 줄은 접혀 있고 못 셈한 줄은 펴져 있다', async () => {
  const draft = { ...blankDraft('purchase', { me: '홍길동' }), subs: [
    { service: 'ChatGPT', provider: 'OpenAI', plan: 'Pro 100', price: 159000, currency: 'KRW', cycle: 'month', vat: 'included', months: 12, user: '홍길동' },
    { service: 'Claude', provider: 'Anthropic', plan: 'Max', price: 110, currency: 'USD', cycle: 'month', months: 12, user: '김철수' },
  ] };
  const { q } = await boot({ w: { draft, touched: [] } });
  assert.deepEqual([q('[data-i="0"] details').open, q('[data-i="1"] details').open], [false, true], '환율이 없어 못 셈한 Claude 줄은 펴져 있다');
  assert.equal(q('[data-i="1"] .gm-sub-sum').textContent, '$1,320', '환율이 없으면 머리에 외화 금액');
});

// 2026-12-23 사용자 지정: "그리고 월까지만 표기 해도 되고, 원화/ 달러와.. 만약 달러로 받는다면 병기해주고, 월/년단위 합계도 표기해줘"
await ta('시작은 월까지만 고르고(그 달 1일로 든다) 기간도 월까지만 적힌다', async () => {
  const { sub, state, q, pick, type } = await boot();
  sub.start();
  pick('[data-i="0"] [data-k="servicePick"]', 'ChatGPT');
  assert.equal(q('[data-i="0"] [data-k="start"]').type, 'month');
  type('[data-i="0"] [data-k="start"]', '2027-01');
  assert.equal(state.w.draft.subs[0].start, '2027-01-01');
  assert.equal(state.w.draft.items[0].spec, '사용자 홍길동 · 2027. 1. ~ 2027. 12. (12개월) · 월 159,000원 · 부가세 포함');
  sub.paint();
  assert.equal(q('[data-i="0"] [data-k="start"]').value, '2027-01');
  type('[data-i="0"] [data-k="start"]', '');
  assert.equal(state.w.draft.subs[0].start, '');
});

await ta('달러로 내는 줄은 원화 옆에 달러를 병기하고, 줄 아래에 월 합계 · 연 합계 · 합계가 선다', async () => {
  const { sub, state, q, pick, type, click } = await boot({ saved: { rate: 1400 } });
  sub.start();
  assert.equal(q('[data-sums]').textContent, '', '셈하기 전에는 합계 줄이 비어 있다');
  pick('[data-i="0"] [data-k="servicePick"]', 'Claude');
  pick('[data-i="0"] [data-k="planPick"]', 'Ultra\u0001month');
  assert.match(q('[data-amount]').textContent, /^3,696,000원 \(\$2,640\) 308,000원 × 12개월/);
  assert.equal(q('[data-total]').textContent, '합계 3,696,000원 ($2,640)');
  assert.deepEqual([...q('[data-sums]').children].map((n) => n.textContent), ['월 합계 308,000원 ($220)', '연 합계 3,696,000원 ($2,640)', '합계 3,696,000원 ($2,640)']);
  // 원화 줄이 섞이면 내는 화폐대로 — 6개월이면 연 합계는 12개월 몫이다.
  click('[data-act="sub-add"]');
  pick('[data-i="1"] [data-k="servicePick"]', 'ChatGPT');
  type('[data-i="1"] [data-k="months"]', '6');
  assert.deepEqual([...q('[data-sums]').children].map((n) => n.textContent),
    ['월 합계 467,000원 ($220 + 159,000원)', '연 합계 5,604,000원 ($2,640 + 1,908,000원)', '합계 4,650,000원 ($2,640 + 954,000원)']);
  assert.equal(state.w.draft.total, 4650000);
  // 연 결제는 12로 나눠 월 합계에 든다.
  pick('[data-i="0"] [data-k="planPick"]', 'Pro\u0001year');
  assert.equal(q('[data-sums]').children[0].textContent, '월 합계 184,667원 ($18.33 + 159,000원)');
  // 환율을 지우면 못 셈한다 — 합계 줄은 비고 줄에는 달러 금액이 남는다.
  type('[data-sub="rate"]', '');
  assert.equal(q('[data-sums]').textContent, '');
  assert.equal(q('[data-total]').textContent, '셈하지 못한 줄이 있습니다');
  assert.match(q('[data-i="0"] [data-amount]').textContent, /환율 없음\(USD\) \$220/);
  // 원화 줄뿐이면 병기하지 않는다.
  click('[data-i="0"] [data-act="sub-del"]');
  assert.deepEqual([...q('[data-sums]').children].map((n) => n.textContent), ['월 합계 159,000원', '연 합계 1,908,000원', '합계 954,000원']);
  assert.equal(q('[data-total]').textContent, '합계 954,000원');
});

await ta('에이전트에 보이는 요금표 한 줄 — 요금표에 없는 서비스의 요금은 지어내지 않고 요금 조사에 맡기게 한다', async () => {
  const { sub } = await boot();
  const hint = sub.hint();
  assert.match(hint, /구독 요금표: Anthropic Claude Pro 월 \$22/);
  assert.match(hint, /start 는 시작하는 달의 1일 YYYY-MM-01/);
  assert.match(hint, /플랜 × 사용자마다 한 줄/);
  assert.match(hint, /요금표에 없는 서비스·플랜의 요금은 지어내지 않습니다.*price 는 비워 두며.*요금 조사/);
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
  assert.deepEqual([state.w.draft.total, state.w.draft.gist, state.w.draft.vendor], [348000, 'Copilot Business 구독', 'GitHub 웹페이지']);
  // 다시 그려도 직접 입력 칸이 남는다.
  sub.paint();
  assert.equal(q('[data-i="0"] [data-k="service"]').value, 'Copilot');
  assert.equal(q('[data-k="servicePick"]').value, '__custom');
});

// 2026-12-23 사용자 지정: "사람 이름 넣으면 직급을 추천해주거나 자동을 넣어 줄 수 있을거 같은데"
await ta('사용자 이름을 적으면 직급을 찾아 넣는다 — 하나면 저절로, 동명이인이면 직급 칸의 추천 목록, 적어 둔 직급·못 찾은 이름은 그대로', async () => {
  const asked = [];
  const table = { 윤세웅: ['책임'], 김철수: ['선임', '수석'], 없는사람: [] };
  const ranks = async (name) => { asked.push(name); if (name === '오류') throw new Error('로그인 필요'); return table[name] || []; };
  const wait = () => new Promise((r) => setTimeout(r, 10));
  const { sub, state, store, q, type, click } = await boot({ more: { ranks } });
  sub.start();
  type('[data-i="0"] [data-k="user"]', '윤세웅');
  await wait();
  assert.deepEqual([state.w.draft.subs[0].user, state.w.draft.subs[0].rank, q('[data-i="0"] [data-k="rank"]').value], ['윤세웅', '책임', '책임']);
  assert.equal(q('[data-i="0"] [data-k="rank"]').getAttribute('list'), 'gmSubRanks');
  assert.deepEqual(store[SUB_BOOK_KEY].people, { 윤세웅: '책임' }, '다음을 위해 남긴다');
  // 동명이인 — 넣지 않고 추천만.
  click('[data-act="sub-add"]');
  type('[data-i="1"] [data-k="user"]', '김철수');
  await wait();
  assert.equal(state.w.draft.subs[1].rank, '');
  assert.deepEqual([...q('#gmSubRanks').options].map((o) => o.value), ['선임', '수석']);
  // 못 찾았거나 조회가 실패하면 그대로 둔다.
  type('[data-i="1"] [data-k="user"]', '없는사람');
  type('[data-i="1"] [data-k="user"]', '오류');
  await wait();
  assert.equal(state.w.draft.subs[1].rank, '');
  // 직급을 이미 적은 줄은 묻지 않고(사용자보다 직급을 먼저 적은 줄), 적어 둔 사람은 조회 없이 바로 든다.
  type('[data-i="1"] [data-k="user"]', '');
  const before = asked.length;
  type('[data-i="1"] [data-k="rank"]', '원급');
  type('[data-i="1"] [data-k="user"]', '윤세웅');
  await wait();
  assert.deepEqual([state.w.draft.subs[1].rank, asked.length], ['원급', before], '적은 직급을 덮지 않는다');
  click('[data-i="1"] [data-act="sub-user"]');
  type('[data-i="2"] [data-k="user"]', '윤세웅');
  assert.deepEqual([state.w.draft.subs[2].rank, asked.length], ['원급', before], '마지막에 적어 둔 직급이 조회 없이 든다');
  // 찾는 사이 사용자를 바꾸면 넣지 않는다.
  click('[data-act="sub-add"]');
  const slow = q('[data-i="3"] [data-k="user"]');
  table.느린사람 = ['수석'];
  type('[data-i="3"] [data-k="user"]', '느린사람');
  type('[data-i="3"] [data-k="user"]', '없는사람');
  await wait();
  assert.deepEqual([state.w.draft.subs[3].user, state.w.draft.subs[3].rank, slow.isConnected], ['없는사람', '', true]);
});

// 2026-12-26 사용자 지정: "기본 eclass 로그인한 사용자 넣고,, 직급은 자동 조회 되지?"
await ta('새 줄의 사용자는 로그인한 나로 서고 직급을 찾아 넣는다 — 첫 줄도 ＋ 구독 줄도. 줄의 사용자 단추로 더한 줄은 비워 둔다', async () => {
  const asked = [];
  const ranks = async (name) => { asked.push(name); return { 홍길동: ['수석'], 윤세웅: ['책임'] }[name] || []; };
  const wait = () => new Promise((r) => setTimeout(r, 10));
  const { sub, state, store, q, pick, type, click } = await boot({ more: { ranks } });
  sub.start();
  await wait();
  assert.deepEqual([state.w.draft.subs[0].user, state.w.draft.subs[0].rank, q('[data-i="0"] [data-k="rank"]').value, asked], ['홍길동', '수석', '수석', ['홍길동']]);
  assert.deepEqual(store[SUB_BOOK_KEY].people, { 홍길동: '수석' });
  pick('[data-i="0"] [data-k="servicePick"]', 'Claude');
  // ＋ 구독 줄 — 다른 종의 줄도 내 이름·직급으로 선다(알아 둔 직급은 다시 묻지 않는다).
  click('[data-act="sub-add"]');
  assert.deepEqual([state.w.draft.subs[1].user, state.w.draft.subs[1].rank, q('[data-i="1"] [data-k="user"]').value, q('[data-i="1"] [data-k="rank"]').value, asked.length], ['홍길동', '수석', '홍길동', '수석', 1]);
  // 같은 요금제에 사람을 더하는 줄은 다른 사람의 자리다 — 비워 둔다.
  click('[data-i="0"] [data-act="sub-user"]');
  assert.deepEqual([state.w.draft.subs[1].user, state.w.draft.subs[1].rank], ['', '']);
  // 사용자를 다른 사람으로 고치면 내 직급이 따라가지 않는다 — 그 사람의 직급을 찾아 넣고, 내 이름으로 되돌리면 내 직급이 바로 든다.
  type('[data-i="2"] [data-k="user"]', '윤세웅');
  assert.equal(state.w.draft.subs[2].rank, '', '찾기 전에는 비어 있다');
  await wait();
  assert.deepEqual([state.w.draft.subs[2].rank, q('[data-i="2"] [data-k="rank"]').value], ['책임', '책임']);
  assert.deepEqual(store[SUB_BOOK_KEY].people, { 홍길동: '수석', 윤세웅: '책임' }, '내 직급이 다른 사람의 것으로 남지 않는다');
  type('[data-i="2"] [data-k="user"]', '홍길동');
  assert.deepEqual([state.w.draft.subs[2].rank, q('[data-i="2"] [data-k="rank"]').value], ['수석', '수석']);
  // 내 이름을 모르면(설정의 내 이름이 비었다) 비운 줄이고 묻지 않는다.
  const none = await boot({ more: { ranks, me: () => '' } });
  none.sub.start();
  await wait();
  assert.deepEqual([none.state.w.draft.subs[0].user, none.state.w.draft.subs[0].rank, asked.filter((n) => !n).length], ['', '', 0]);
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

console.log('요금제 가져오기(2026-12-23 사용자 지정: "없는 경우 에이전트가 조사해서 리스트 갖어오고 플랜도 캡쳐해서 … 첨부로" · "url 이나 로컬 경로를 줘도 받아서 처리")');
{
  const png = (name) => ({ name, type: 'image/png', size: 9, dataUrl: `data:image/png;base64,${name}` });
  const memory = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); } }; };
  const settle = (ms = 20) => new Promise((r) => setTimeout(r, ms));
  /** 가져오는 길의 흉내 — 무엇을 불렀는지 남긴다. */
  const kit = (over = {}) => {
    const calls = [];
    const shots = createShotStore({ backend: memory(), load: async (p) => ({ type: 'image/png', size: 5, dataUrl: `data:image/png;base64,${p.split('/').pop()}` }) });
    const source = {
      kindOf: sourceKind,
      allow: async () => { calls.push('allow'); return true; },
      research: async (name) => { calls.push(`research:${name}`); return { service: 'Spark', provider: 'Spark Labs', url: 'https://spark.example/pricing', note: '개인용 요금 기준', plans: [{ plan: 'Pro', price: 20, currency: 'USD', cycle: 'month' }, { plan: 'Team', price: 300000, currency: 'KRW', cycle: 'year', vat: 'excluded' }] }; },
      capture: async (url) => { calls.push(`capture:${url}`); return { files: [png('cap1.png'), png('cap2.png')], text: 'Pro $20', url }; },
      local: async (p) => { calls.push(`local:${p}`); return png('plan.png'); },
      read: async (files, text) => { calls.push(`read:${files.length}:${text}`); return [{ service: 'Notion', provider: 'Notion Labs', plan: 'Plus', price: 12, currency: 'USD', cycle: 'month' }]; },
      ...over,
    };
    const shotted = [];
    return { calls, shots, source, shotted, more: { shots, source, onShots: (w) => shotted.push(w) } };
  };

  await ta('가져오기 칸은 길이 있을 때만 서고, 구독 줄의 서비스마다 요금제 화면이 있는지 보인다', async () => {
    const plain = await boot();
    plain.sub.start();
    assert.equal(plain.q('[data-sub="ask"]'), null, '길이 없으면(검사·비교작성 탭) 서지 않는다');
    const k = kit();
    const { sub, q, pick, box } = await boot({ more: k.more });
    sub.start();
    assert.ok(q('[data-sub="ask"]'));
    assert.equal(q('.gm-subs-shots'), null, '서비스를 고르기 전에는 요금제 화면 줄이 없다');
    pick('[data-i="0"] [data-k="servicePick"]', 'ChatGPT');
    await settle();
    assert.match(q('.gm-subs-shots').textContent, /요금제 화면.*ChatGPT.*기본 · 2026-12-23 · 2장/);
    assert.equal(box.querySelector('[data-act="shot-drop"]'), null, '기본 화면에는 버리기가 없다');
  });

  // 2026-12-23 사용자 지정: "일단 지금 등록된 요금제는 플랜 캡쳐본을 모두 가지고 있어야 함"
  await ta('등록된 요금제는 요금제 화면을 모두 가져야 한다 — 기본 요금표는 모두 있고, 화면 없이 등록된 서비스는 구독 줄에 없어도 없음으로 드러난다', async () => {
    const k = kit();
    for (const s of ['Claude', 'ChatGPT', 'Google AI']) assert.equal(await k.shots.has(s), 'default', `${s} 의 기본 요금제 화면`);
    assert.equal(await k.shots.has('Spark'), '');
    const base = await boot({ more: k.more });
    base.sub.start();
    await settle();
    assert.equal(base.q('.gm-subs-shots'), null, '기본 요금표는 화면이 모두 있어 드러낼 것이 없다');
    // 화면 없이 요금만 등록된 서비스(Spark) — 줄은 ChatGPT 뿐이어도 Spark 없음이 보인다.
    const saved = { plans: [...DEFAULT_PLANS, { service: 'Spark', provider: 'Spark Labs', plan: 'Pro', price: 20, currency: 'USD', cycle: 'month' }] };
    const { sub, q, pick, box } = await boot({ saved, more: k.more });
    sub.start();
    await settle();
    assert.deepEqual([...box.querySelectorAll('[data-unshot]')].map((n) => n.textContent), ['Spark 없음']);
    assert.match(q('[data-unshot]').title, /요금표에 등록된 서비스인데 요금제 화면이 없습니다/);
    pick('[data-i="0"] [data-k="servicePick"]', 'ChatGPT');
    await settle();
    assert.match(q('.gm-subs-shots').textContent, /요금제 화면.*ChatGPT.*기본.*Spark 없음/);
    // 화면을 받아 두면 사라진다.
    await k.shots.put('Spark', { files: [png('spark.png')], source: '파일', at: '2026-12-23' });
    assert.equal(await k.shots.has('spark'), 'saved');
    sub.paint();
    await settle();
    assert.equal(box.querySelector('[data-unshot]'), null);
  });

  await ta('서비스 이름 — 에이전트가 조사한 요금이 요금표에 들고, 요금제 화면을 찍어 그 서비스의 화면으로 두고, 빈 줄을 첫 플랜으로 채운다', async () => {
    const k = kit();
    const { sub, state, store, q } = await boot({ more: k.more });
    sub.start();
    await sub.fetchPlans(' spark ');
    assert.deepEqual(k.calls, ['allow', 'research:spark', 'capture:https://spark.example/pricing']);
    assert.deepEqual(store[SUB_BOOK_KEY].plans.filter((p) => p.service === 'Spark').map((p) => `${p.provider} ${p.plan} ${p.price} ${p.currency} ${p.cycle} ${p.vat}`), ['Spark Labs Pro 20 USD month ', 'Spark Labs Team 300000 KRW year excluded']);
    assert.equal(store[SUB_BOOK_KEY].plans.length, DEFAULT_PLANS.length + 2, '기본 요금표에 더한다');
    assert.deepEqual([state.w.draft.subs[0].service, state.w.draft.subs[0].provider, state.w.draft.subs[0].plan, state.w.draft.subs[0].price, state.w.draft.subs[0].user], ['Spark', 'Spark Labs', 'Pro', 20, '홍길동']);
    const kept = await k.shots.get('spark');
    assert.deepEqual([kept.origin, kept.source, kept.url, kept.at, kept.files.map((f) => f.name).join()], ['saved', '조사', 'https://spark.example/pricing', '2026-12-23', '요금제_Spark_2026-12-23_1.png,요금제_Spark_2026-12-23_2.png']);
    assert.equal(k.shotted.length, 1, '패널에 알려 첨부를 다시 맞춘다');
    assert.match(q('[data-state]').textContent, /요금표에 2건을 더했습니다 — Spark · 요금제 화면 2장을 받아 두었습니다 · 개인용 요금 기준/);
    assert.deepEqual([...q('[data-i="0"] [data-k="servicePick"]').options].map((o) => o.textContent).slice(-2), ['Spark Labs · Spark', '직접 입력']);
    await settle();
    assert.match(q('.gm-subs-shots').textContent, /Spark.*조사 · 2026-12-23 · 2장/);
    q('[data-act="shot-drop"]').click();
    await settle();
    assert.equal(await k.shots.get('Spark'), null, '받은 화면을 버리면(기본이 없는 서비스) 없음이 된다');
    assert.match(q('.gm-subs-shots').textContent, /Spark 없음/);
  });

  await ta('요금표에 없는 서비스를 직접 적은 줄에는 요금 조사 단추가 서고, 누르면 그 줄이 조사한 서비스의 첫 플랜이 된다', async () => {
    const k = kit();
    const { sub, state, q, pick, type, box } = await boot({ more: k.more });
    sub.start();
    assert.equal(q('[data-act="sub-research"]'), null);
    pick('[data-i="0"] [data-k="servicePick"]', '__custom');
    type('[data-i="0"] [data-k="service"]', 'spark');
    sub.paint();
    q('[data-act="sub-research"]').click();
    await settle(40);
    assert.deepEqual(k.calls.slice(0, 2), ['allow', 'research:spark']);
    assert.deepEqual([state.w.draft.subs[0].service, state.w.draft.subs[0].plan, state.w.draft.subs[0].price], ['Spark', 'Pro', 20]);
    assert.equal(box.querySelector('[data-act="sub-research"]'), null, '요금표에 든 서비스가 됐다');
  });

  await ta('웹 주소 — 그 화면을 찍고 요금을 읽어 요금표에 더한다 · 파일 경로 — 다리가 읽은 파일로 같은 일을 한다', async () => {
    const k = kit();
    const { sub, state, store, q } = await boot({ more: k.more });
    sub.start();
    await sub.fetchPlans('notion.com/pricing');
    assert.deepEqual(k.calls, ['allow', 'capture:notion.com/pricing', 'read:2:Pro $20']);
    assert.ok(store[SUB_BOOK_KEY].plans.some((p) => p.service === 'Notion' && p.plan === 'Plus' && p.price === 12));
    assert.deepEqual([(await k.shots.get('Notion')).source, (await k.shots.get('Notion')).files.length], ['웹페이지', 2]);
    assert.equal(state.w.draft.subs[0].service, 'Notion');
    k.calls.length = 0;
    await sub.fetchPlans('"C:\\Users\\me\\요금제.png"');
    assert.deepEqual(k.calls, ['local:"C:\\Users\\me\\요금제.png"', 'read:1:'], '파일은 사이트 권한을 묻지 않는다');
    assert.deepEqual([(await k.shots.get('Notion')).source, (await k.shots.get('Notion')).files[0].dataUrl], ['파일', 'data:image/png;base64,plan.png']);
    assert.match(q('[data-state]').textContent, /요금표에 1건을 더했습니다 — Notion · 요금제 화면 1장/);
  });

  await ta('못 가져오면 까닭을 적고 요금표·줄은 그대로다 — 권한 거절·요금 없음·화면만 못 찍음', async () => {
    const denied = kit({ allow: async () => false });
    const a = await boot({ more: denied.more });
    a.sub.start();
    await a.sub.fetchPlans('spark');
    assert.match(a.q('[data-state]').textContent, /사이트 접근 권한이 필요합니다/);
    assert.ok(a.q('[data-state]').classList.contains('error'));
    assert.equal(a.store[SUB_BOOK_KEY], undefined);
    const none = kit({ research: async () => ({ service: 'Spark', plans: [], note: '공식 요금 화면을 찾지 못했습니다' }) });
    const b = await boot({ more: none.more });
    b.sub.start();
    await b.sub.fetchPlans('spark');
    assert.match(b.q('[data-state]').textContent, /spark 의 요금을 찾지 못했습니다 — 공식 요금 화면을 찾지 못했습니다/);
    assert.equal(b.state.w.draft.subs[0].service, '');
    const noshot = kit({ capture: async () => { throw new Error('로그인 화면'); } });
    const c = await boot({ more: noshot.more });
    c.sub.start();
    await c.sub.fetchPlans('spark');
    assert.match(c.q('[data-state]').textContent, /요금표에 2건을 더했습니다 — Spark · 개인용 요금 기준 · 요금제 화면은 찍지 못했습니다\(로그인 화면\)/);
    assert.equal(await noshot.shots.get('Spark'), null);
    assert.equal(c.state.w.draft.subs[0].plan, 'Pro', '요금은 들어간다');
    await c.sub.fetchPlans('   ');
    assert.match(c.q('[data-state]').textContent, /서비스 이름이나 요금제 주소·파일 경로를 적어 주세요/);
  });

  await ta('읽은 문서의 요금을 요금표로 쓰면 그 문서가 그 서비스들의 요금제 화면으로도 남는다(사용자가 준 캡처)', async () => {
    const k = kit();
    const w = read();
    w.files = [png('사용자캡처.png'), { ...png('요금제_Claude_2026-12-23.png'), sub: 'claude' }, { name: '메일.eml', type: 'message/rfc822', dataUrl: 'data:x', original: true }];
    const { click } = await boot({ w, more: k.more });
    click('[data-act="sub-merge"]');
    await settle();
    const kept = await k.shots.get('Claude');
    assert.deepEqual([kept.origin, kept.source, kept.files.length, kept.files[0].dataUrl], ['saved', '읽은 문서', 1, 'data:image/png;base64,사용자캡처.png']);
  });
}

console.log(`\n${pass}개 통과`);
