// 구독 품의(구매 갈래)의 셈 — src/gmsubscribe.js 와 그것을 초안에 얹는 src/gongmun.js 의 subscribeAuto·FILL.purchase(2026-12-23 사용자 지정: "구매에 구독을 넣고
// 구매 공문 작성할 수 있도록 … 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산 … 'LLM 서비스 구독 플랜.pdf' 여기있는 서비스를 기본으로 …
// 담에 새로운 견적서 넣으면 그걸로 대체 할 수도 있게"). 기본 요금표(레시피)·줄의 금액(기간·인원·환율·부가세·연 결제)·품목 표·합계·품목 요지·구매처,
// 요금표 바꾸기·더하기, 읽은 문서의 구독 줄, 실행 모드 관문을 본다. 화면(구독 칸)은 test/gmsubbox.test.mjs. 어디에도 보내지 않는다.
import assert from 'node:assert/strict';

import {
  DEFAULT_PLANS, VAT_RATE, lineOf, subLinesOf, newLine, isBuying, planOf, plansOf, mergePlans, normalizeSubBook, catalogOf, servicesOf, plansFromLines,
  priceText, planName, periodText, lineCost, itemOfLine, sumSubs, foreignOf, numOf, moneyText, lineMoney, subTotals, billText,
} from '../src/gmsubscribe.js';
import { blankDraft, fromRecord, subscribeAuto, compose, draftForRecord, overLimit, mergeDraft, applyAgent, subUserRefs, lineRefs, approvalLine, writePlan } from '../src/gongmun.js';
import { RECIPE } from '../src/gmrecipe.js';
import { structure, structureOf } from '../src/input.js';
import { ACTIONS } from '../actions/spec.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const plan = (service, name, cycle = 'month') => DEFAULT_PLANS.find((p) => p.service === service && p.plan === name && p.cycle === cycle);

console.log('기본 요금표');
t('레시피의 요금표가 한 줄도 빠지지 않고 든다 — PDF 의 아홉 줄', () => {
  const raw = RECIPE.purposes.purchase.subscription.plans;
  assert.equal(DEFAULT_PLANS.length, raw.length);
  assert.equal(DEFAULT_PLANS.length, 9);
  assert.deepEqual(servicesOf(DEFAULT_PLANS).map((s) => `${s.provider}/${s.service}`), ['Anthropic/Claude', 'OpenAI/ChatGPT', 'Google/Google AI']);
});
t('요금은 PDF 에 적힌 그대로다', () => {
  assert.deepEqual(plan('Claude', 'Pro'), { service: 'Claude', provider: 'Anthropic', plan: 'Pro', price: 22, currency: 'USD', cycle: 'month', vat: '' });
  assert.equal(plan('Claude', 'Pro', 'year').price, 220);
  assert.equal(plan('Claude', 'Max').price, 110);
  assert.equal(plan('Claude', 'Ultra').price, 220);
  assert.deepEqual([plan('ChatGPT', 'Pro 100').price, plan('ChatGPT', 'Pro 100').currency, plan('ChatGPT', 'Pro 100').vat], [159000, 'KRW', 'included']);
  assert.equal(plan('ChatGPT', 'Pro 200').price, 299000);
  assert.deepEqual(['Plus', 'Pro', 'Ultra'].map((n) => plan('Google AI', n).price), [7500, 29000, 119000]);
});
t('읽기 작업에 구독 줄과 환율 키가 있다', () => {
  const f = RECIPE.tasks['gongmun.purchase'].fields;
  assert.equal(f.subs.type, 'list');
  assert.deepEqual(Object.keys(f.subs.item), ['service', 'provider', 'plan', 'price', 'currency', 'cycle', 'vat', 'months', 'start', 'seats', 'user', 'rank']);
  assert.equal(f.fxRate.type, 'number');
});

console.log('줄의 꼴');
t('lineOf — 글은 다듬고 수는 수로, 고르는 값은 options 안의 것만', () => {
  const l = lineOf({ service: '  Claude ', plan: 'Max', price: '$110', currency: 'usd', cycle: 'weekly', vat: 'included', months: '12', seats: 0, start: '2027-02-30', user: ' 홍길동 ', rank: '책임' });
  assert.deepEqual(l, { service: 'Claude', provider: '', plan: 'Max', price: 110, currency: '', cycle: '', vat: 'included', months: 12, start: '', seats: 0, user: '홍길동', rank: '책임' });
  assert.equal(lineOf({ months: 999 }).months, 120);
  assert.equal(numOf('1,450'), 1450);
  assert.equal(numOf('-3'), null);
  assert.equal(numOf('abc'), null);
});
t('살 줄과 요금만 적힌 줄을 가른다', () => {
  assert.equal(isBuying(lineOf({ service: 'Claude', plan: 'Max', price: 110 })), false);
  assert.equal(isBuying(lineOf({ service: 'Claude', plan: 'Max', months: 6 })), true);
  assert.equal(isBuying(lineOf({ service: 'Claude', plan: 'Max', user: '홍길동' })), true);
  assert.equal(newLine(plan('Claude', 'Max')).months, 12);
});

console.log('줄의 금액');
t('원화 월 결제 — 요금 × 개월', () => {
  const c = lineCost(newLine(plan('ChatGPT', 'Pro 100'), { months: 6 }));
  assert.deepEqual([c.amount, c.units, c.unit, c.unitPrice, c.why, c.warn], [954000, 6, '개월', 159000, '', '']);
});
t('외화는 환율이 있어야 셈한다 — 없으면 까닭', () => {
  const l = newLine(plan('Claude', 'Max'));
  assert.deepEqual([lineCost(l).amount, lineCost(l).why], [null, '환율 없음(USD)']);
  const c = lineCost(l, 1450);
  assert.deepEqual([c.unitPrice, c.amount, c.warn], [159500, 1914000, '부가세 포함 여부 확인']);
});
t('부가세 별도면 부가세율을 더한다', () => {
  assert.equal(VAT_RATE, 0.1);
  const c = lineCost({ ...newLine(plan('Claude', 'Max')), vat: 'excluded' }, 1450);
  assert.deepEqual([c.unitPrice, c.amount, c.warn], [175450, 2105400, '']);
});
t('연 결제는 12개월 단위 — 햇수로 센다', () => {
  const year = newLine(plan('Claude', 'Pro', 'year'), { months: 24 });
  const c = lineCost(year, 1400);
  assert.deepEqual([c.units, c.unit, c.unitPrice, c.amount], [2, '년', 308000, 616000]);
  assert.equal(lineCost({ ...year, months: 6 }, 1400).why, '연 결제는 12개월 단위');
});
t('인원을 곱한다 · 요금·기간이 없으면 까닭', () => {
  assert.equal(lineCost(newLine(plan('Google AI', 'Pro'), { months: 3, seats: 4 })).amount, 29000 * 4 * 3);
  assert.equal(lineCost({ service: 'X', plan: 'Y', months: 3 }).why, '요금 없음');
  assert.equal(lineCost({ service: 'X', plan: 'Y', price: 10 }).why, '기간 없음');
});
// 2026-12-23 사용자 지정: "그리고 월까지만 표기 해도 되고" — 구독 칸은 시작월을 고르고 그 달 1일로 둔다.
t('기간 글 — 1일에 시작하면 월까지만, 문서에서 읽은 시작일이 1일이 아니면 끝 날짜까지', () => {
  assert.equal(periodText({ months: 12, start: '2027-01-01' }), '2027. 1. ~ 2027. 12. (12개월)');
  assert.equal(periodText({ months: 6, start: '2026-10-01' }), '2026. 10. ~ 2027. 3. (6개월)');
  assert.equal(periodText({ months: 1, start: '2027-03-01' }), '2027. 3. (1개월)');
  assert.equal(periodText({ months: 12, start: '2027-01-15' }), '2027. 1. 15. ~ 2028. 1. 14. (12개월)');
  assert.equal(periodText({ months: 1, start: '2027-01-31' }), '2027. 1. 31. ~ 2027. 2. 27. (1개월)');
  assert.equal(periodText({ months: 6, start: '' }), '6개월');
  assert.equal(periodText({ months: null }), '');
});
t('요금 글과 이름', () => {
  assert.equal(priceText(plan('Claude', 'Pro')), '월 $22');
  assert.equal(priceText(plan('Claude', 'Pro', 'year')), '연 $220');
  assert.equal(priceText(plan('ChatGPT', 'Pro 100')), '월 159,000원');
  assert.equal(planName(plan('Google AI', 'Pro')), 'Google AI Pro');
  assert.equal(planName({ service: 'Claude', plan: 'Claude Team' }), 'Claude Team');
});

console.log('품목 표·합계');
const LINES = [
  newLine(plan('Claude', 'Max'), { user: '홍길동', rank: '책임연구원', start: '2027-01-01' }),
  newLine(plan('ChatGPT', 'Pro 100'), { user: '김철수', months: 6 }),
];
t('줄 → 품목 — 이름·사양(사용자·기간·요금·환율)·수량·단가·금액', () => {
  assert.deepEqual(itemOfLine(LINES[0], 1450), {
    name: 'Claude Max 구독', spec: '사용자 홍길동 책임연구원 · 2027. 1. ~ 2027. 12. (12개월) · 월 $110 · 합계 $1,320 · 환율 1,450원/USD', qty: 12, unit: '개월', unitPrice: 159500, amount: 1914000,
  });
  assert.equal(itemOfLine(newLine(plan('Claude', 'Pro', 'year')), 1400).name, 'Claude Pro 연간 구독');
  assert.equal(itemOfLine({ months: 3 }), null);
});
// 2026-12-23 사용자 지정: "원화/ 달러와.. 만약 달러로 받는다면 병기해주고, 월/년단위 합계도 표기해줘"
t('줄의 월·연 금액과 외화 병기 — 연 결제는 12로 나눠 월로, 월 결제는 12를 곱해 연으로. 외화 금액은 환율이 없어도 셈한다', () => {
  assert.equal(moneyText(159000), '159,000원');
  assert.equal(moneyText(2640, 'USD'), '$2,640');
  assert.equal(moneyText(18.333, 'USD'), '$18.33');
  assert.deepEqual(lineMoney(LINES[0], 1450), { amount: 1914000, monthly: 159500, yearly: 1914000, fx: { currency: 'USD', amount: 1320, monthly: 110, yearly: 1320 } });
  assert.deepEqual(lineMoney(LINES[0]), { amount: null, monthly: null, yearly: null, fx: { currency: 'USD', amount: 1320, monthly: 110, yearly: 1320 } });
  assert.deepEqual(lineMoney(LINES[1]), { amount: 954000, monthly: 159000, yearly: 1908000, fx: null }, '원화 줄은 병기하지 않는다 — 6개월이어도 연 금액은 12개월 몫');
  const yearly = lineMoney(newLine(plan('Claude', 'Pro', 'year'), { seats: 2 }), 1400);
  assert.deepEqual([yearly.amount, yearly.monthly, yearly.yearly, yearly.fx.monthly, yearly.fx.yearly], [616000, 51333, 616000, 36.67, 440]);
  // 부가세 별도면 외화 금액에도 더한다. 기간이 없으면 외화 합만 비고 월·연은 남는다.
  assert.equal(lineMoney({ ...LINES[0], vat: 'excluded' }, 1450).fx.amount, 1452);
  assert.deepEqual(lineMoney({ ...LINES[0], months: null }, 1450).fx, { currency: 'USD', amount: null, monthly: 110, yearly: 1320 });
});
t('월 합계·연 합계·합계 — 외화 줄이 있으면 내는 화폐대로의 몫을 병기하고(외화 먼저), 못 셈하면 비운다', () => {
  const got = subTotals(LINES, 1450);
  assert.deepEqual([got.monthly, got.yearly, got.total], [318500, 3822000, 2868000]);
  assert.deepEqual([billText(got.bill.monthly), billText(got.bill.yearly), billText(got.bill.total)], ['$110 + 159,000원', '$1,320 + 1,908,000원', '$1,320 + 954,000원']);
  assert.equal(got.total, sumSubs(LINES, 1450).total, '합계는 품목 표의 합계와 같다');
  assert.equal(billText(subTotals([LINES[0]], 1450).bill.total), '$1,320');
  assert.deepEqual(subTotals([LINES[1]]), { total: 954000, monthly: 159000, yearly: 1908000, bill: { total: [], monthly: [], yearly: [] } }, '원화 줄뿐이면 병기할 것이 없다');
  assert.deepEqual(subTotals(LINES), { total: null, monthly: null, yearly: null, bill: { total: [], monthly: [], yearly: [] } }, '환율이 없으면 셈하지 못한다');
  assert.deepEqual(subTotals([{ months: 3 }]), { total: null, monthly: null, yearly: null, bill: { total: [], monthly: [], yearly: [] } }, '이름 없는 줄은 세지 않는다');
});
t('합계·품목 요지·구매처 — 환율이 없으면 합계는 비고 까닭을 알린다', () => {
  const no = sumSubs(LINES);
  assert.equal(no.total, null);
  assert.deepEqual(no.notes, ['구독 1번째 줄(Claude Max) — 환율 없음(USD)']);
  const got = sumSubs(LINES, 1450);
  assert.equal(got.total, 1914000 + 954000);
  assert.equal(got.gist, 'Claude Max·ChatGPT Pro 100 구독');
  assert.equal(got.vendor, 'Anthropic, OpenAI 웹페이지', '구독의 구매처는 서비스사 뒤에 웹페이지(2026-12-23 사용자 지정: "라. 구매처 : Anthropic, OpenAI 웹페이지")');
  assert.deepEqual(got.notes, ['구독 1번째 줄(Claude Max) — 부가세 포함 여부 확인']);
  assert.deepEqual(foreignOf(LINES), ['USD']);
});
t('같은 플랜은 요지에 한 번, 셋부터는 "외 N건"', () => {
  const two = sumSubs([newLine(plan('Claude', 'Max'), { user: '가' }), newLine(plan('Claude', 'Max'), { user: '나' })], 1400);
  assert.equal(two.gist, 'Claude Max 구독');
  assert.equal(two.items.length, 2);
  const three = sumSubs([newLine(plan('Claude', 'Max')), newLine(plan('ChatGPT', 'Pro 100')), newLine(plan('Google AI', 'Pro'))], 1400);
  assert.equal(three.gist, 'Claude Max 외 2건 구독');
  assert.deepEqual(sumSubs([]), { items: [], total: null, gist: '', vendor: '', notes: [] });
});

console.log('요금표 바꾸기·더하기');
t('읽은 줄에서 요금표 후보 — 요금이 없는 줄·무료 플랜은 뺀다', () => {
  const got = plansFromLines([{ service: 'Claude', plan: 'Free', price: 0 }, { service: 'Claude', plan: 'Team', price: 30, currency: 'USD' }, { service: 'Claude', plan: 'Enterprise' }]);
  assert.deepEqual(got, [{ service: 'Claude', provider: '', plan: 'Team', price: 30, currency: 'USD', cycle: 'month', vat: '' }]);
  assert.equal(planOf({ service: 'A', plan: 'B', price: 5000 }).currency, 'KRW');
});
t('더하기 — 같은 서비스·플랜·주기는 새 요금으로, 새 것은 뒤에', () => {
  const next = mergePlans(DEFAULT_PLANS, [{ service: 'claude', plan: 'max', price: 120, currency: 'USD' }, { service: 'Copilot', plan: 'Pro', price: 29000 }]);
  assert.equal(next.length, 10);
  assert.equal(next.find((p) => p.plan === 'max').price, 120);
  assert.equal(next.indexOf(next.find((p) => p.plan === 'max')), 2);
  assert.equal(next.at(-1).service, 'Copilot');
  assert.equal(plansOf([{ service: 'A', plan: 'B', price: 1 }, { service: 'a', plan: 'b', price: 2 }]).length, 1);
});
t('구독 장부 — 바꾼 요금표가 없으면 기본, 환율·사용자 직급을 남긴다', () => {
  const empty = normalizeSubBook(null);
  assert.deepEqual(empty, { plans: [], rate: null, people: {}, source: '', at: '' });
  assert.deepEqual(catalogOf(empty), [...DEFAULT_PLANS]);
  const book = normalizeSubBook({ plans: [{ service: 'X', plan: 'Y', price: 9 }], rate: '1,450', people: { 홍길동: '책임연구원', '': 'x', 빈: '' }, source: '견적서', at: '2026-12-23' });
  assert.equal(catalogOf(book).length, 1);
  assert.equal(book.rate, 1450);
  assert.deepEqual(book.people, { 홍길동: '책임연구원' });
});

console.log('초안에 얹기');
t('빈 초안에 구독 줄·환율 자리가 있다', () => {
  const d = blankDraft('purchase', { me: '홍길동' });
  assert.deepEqual(d.subs, []);
  assert.equal(d.fxRate, null);
});
t('subscribeAuto — 품목 표·합계·품목 요지·구매처·요약을 채우고 본문이 된다', () => {
  const d = { ...blankDraft('purchase'), subs: LINES, fxRate: 1450 };
  const got = subscribeAuto(d);
  assert.deepEqual(got.changed, ['items', 'total', 'gist', 'vendor', 'summary']);
  assert.equal(got.draft.total, 2868000);
  assert.equal(got.draft.summary, 'Claude Max·ChatGPT Pro 100 구독을 구매하고자');
  const c = compose('purchase', got.draft, { me: '홍길동', today: '2026-12-23' });
  assert.equal(c.title, 'Claude Max·ChatGPT Pro 100 구독 구매 품의');
  // 2026-12-23 사용자 지정: "구매 공문에서 템플릿을 이렇게 수정해줘" · "앞 공간에 탭을 하나씩 넣어줘" — 구독 플랜·사용자·사용 기간·구매 금액, 항목은 한 단계 들여 쓴다.
  assert.ok(c.body.includes([
    '    나. 구매 내역',
    '        (1) 구독 플랜 : Claude Max 구독',
    '            - 사용자 : 홍길동 책임연구원',
    '            - 사용 기간 : 2027. 1. ~ 2027. 12. (12개월)',
    '            - 구매 금액 : 1,914,000원(월 $110, 합계 $1,320 · 환율 1,450원/USD)',
    '        (2) 구독 플랜 : ChatGPT Pro 100 구독',
    '            - 사용자 : 김철수',
    '            - 사용 기간 : 6개월',
    '            - 구매 금액 : 954,000원(월 159,000원, 부가세 포함)',
    '    다. 구매금액 : 2,868,000원 (VAT 포함)',
  ].join('\n')), c.body);
  assert.doesNotMatch(c.body, /구매품 :|- 사양 :/, '구독 줄에서 지은 품목 표는 본문에 한 번 더 적지 않는다');
  assert.match(c.body, /구매금액 : 2,868,000원 \(VAT 포함\)/);
  assert.match(c.body, /\n {4}라\. 구매처 : Anthropic, OpenAI 웹페이지\n/);
  assert.equal(overLimit('purchase', got.draft).over, false);
  // 다시 셈해도 바뀌는 것이 없다.
  assert.deepEqual(subscribeAuto(got.draft).changed, []);
});
t('사용자가 고친 품목 요지·구매처·합계는 두고 품목 표는 늘 따라간다', () => {
  const d = { ...blankDraft('purchase'), subs: LINES, fxRate: 1450, gist: '생성형 AI 서비스 구독', vendor: '직접 결제', total: 3000000 };
  const got = subscribeAuto(d, { touched: ['gist', 'vendor', 'total'] });
  assert.deepEqual([got.draft.gist, got.draft.vendor, got.draft.total], ['생성형 AI 서비스 구독', '직접 결제', 3000000]);
  assert.equal(got.draft.items.length, 2);
  assert.equal(got.draft.summary, '생성형 AI 서비스 구독을 구매하고자');
});
t('줄을 다 지우면 품목 표·합계·품목 요지·구매처를 비운다', () => {
  const full = subscribeAuto({ ...blankDraft('purchase'), subs: LINES, fxRate: 1450 }).draft;
  const got = subscribeAuto({ ...full, subs: [] }).draft;
  assert.deepEqual([got.items, got.total, got.gist, got.vendor, got.summary], [[], null, '', '', '']);
});
t('환율이 없어 못 셈하면 합계는 비고 한도는 가리지 못한다', () => {
  const got = subscribeAuto({ ...blankDraft('purchase'), subs: LINES });
  assert.equal(got.draft.total, null);
  assert.deepEqual(got.notes, ['구독 1번째 줄(Claude Max) — 환율 없음(USD)']);
  assert.equal(overLimit('purchase', got.draft).unknown, true);
});

console.log('문서 읽기');
const answer = (more) => ({ docType: 'quote', summary: '구독 견적', ...more });
t('읽기 관문이 구독 줄을 받는다 — 필수(서비스·플랜)가 없는 줄은 뺀다', () => {
  const { data } = structure('gongmun.purchase', answer({
    subs: [{ service: 'Claude', provider: 'Anthropic', plan: 'Max', price: 110, currency: 'USD', cycle: 'month', months: 12, user: '홍길동', rank: '책임연구원' }, { service: 'Claude', price: 20 }],
    fxRate: 1450,
  }), { kind: 'purchase' });
  assert.equal(data.subs.length, 1);
  assert.equal(data.fxRate, 1450);
});
t('구독 줄만 읽혔으면 구독 줄로 품목 표·합계를 셈한다', () => {
  const { draft, notes } = fromRecord('purchase', answer({ subs: [{ service: 'ChatGPT', provider: 'OpenAI', plan: 'Pro 100', price: 159000, currency: 'KRW', cycle: 'month', vat: 'included', months: 12, user: '홍길동' }] }));
  assert.equal(draft.subs.length, 1);
  assert.equal(draft.total, 1908000);
  assert.equal(draft.gist, 'ChatGPT Pro 100 구독');
  assert.equal(draft.items[0].qty, 12);
  assert.deepEqual(notes, []);
});
t('요금제 화면(요금만 적힌 줄)은 초안의 구독 줄이 되지 않고 요금표로 쓰라고 알린다', () => {
  const rec = answer({ docType: 'order', subs: [{ service: 'Claude', plan: 'Pro', price: 22, currency: 'USD', cycle: 'month' }, { service: 'Claude', plan: 'Max', price: 110, currency: 'USD', cycle: 'month' }] });
  const { draft, notes } = fromRecord('purchase', rec);
  assert.deepEqual(draft.subs, []);
  assert.deepEqual(draft.items, []);
  assert.deepEqual(notes, ['구독 요금 2건을 읽었습니다 — 작성 내용의 구독 칸에서 요금표로 쓰고 플랜·기간·사용자를 넣으면 셈합니다']);
  assert.equal(plansFromLines(rec.subs).length, 2);
});
t('품목 표가 있는 견적서는 문서의 품목·합계를 그대로 두고 구독 줄은 곁에 든다', () => {
  const { draft } = fromRecord('purchase', answer({
    total: 2000000, items: [{ name: 'Claude Max 12개월', amount: 2000000 }],
    subs: [{ service: 'Claude', plan: 'Max', price: 110, currency: 'USD', cycle: 'month', months: 12 }],
  }));
  assert.equal(draft.total, 2000000);
  assert.equal(draft.items[0].name, 'Claude Max 12개월');
  assert.equal(draft.subs.length, 1);
});
t('문서를 더 넣어 다시 읽어도 쓰던 구독 줄·환율은 남는다', () => {
  const prev = subscribeAuto({ ...blankDraft('purchase'), subs: LINES, fxRate: 1450 }).draft;
  const next = mergeDraft(prev, fromRecord('purchase', answer({})).draft, []);
  assert.equal(next.subs.length, 2);
  assert.equal(next.fxRate, 1450);
  assert.equal(next.total, 2868000);
});

console.log('에이전트(채팅)');
t('에이전트가 구독 줄·환율을 고치면(관문을 지난 답) 초안에 들고, 다시 셈하면 품목 표·합계가 선다', () => {
  const { data } = structure('gongmunAgent.purchase', {
    set: [{ key: 'fxRate', value: '1450' }], reply: 'Claude Max 12개월을 넣었습니다',
    subs: [{ service: 'Claude', provider: 'Anthropic', plan: 'Max', price: 110, currency: 'USD', cycle: 'month', months: 12, user: '홍길동', rank: '책임연구원' }],
  });
  const done = applyAgent('purchase', blankDraft('purchase'), data);
  assert.deepEqual(done.changed, ['fxRate', 'subs']);
  const got = subscribeAuto(done.draft, { touched: done.changed }).draft;
  assert.deepEqual([got.total, got.gist, got.vendor, got.items[0].qty], [1914000, 'Claude Max 구독', 'Anthropic 웹페이지', 12]);
});

// 2026-12-23 사용자 지정: "사용자를 넣으면 기안자랑 사용자가 같지 않으면 참조로 사용자를 넣어줘"
console.log('결재선 — 구독 사용자');
{
  const sub = (user, more = {}) => newLine(plan('ChatGPT', 'Pro 100'), { user, ...more });
  const project = { name: '차단기 과제', lead: '박기도', refs: {}, support: [{ name: '조주희', role: '행정', ref: true }] };
  const preset = { dept: '수소전기추진연구팀', head: '노길태' };
  t('구독 줄의 사용자가 기안자와 다르면 참조자로 선다 — 과제의 참조자 뒤에, 같은 사람은 한 번', () => {
    const draft = { subs: [sub('윤세웅'), sub('김거화'), sub('윤 세웅'), sub('이몽룡'), sub('')] };
    assert.deepEqual(subUserRefs('purchase', draft, '김거화'), ['윤세웅', '이몽룡'], '기안자 본인과 빈 사용자는 빠진다');
    assert.deepEqual(lineRefs(project, 'purchase', draft, '김거화'), ['조주희', '윤세웅', '이몽룡']);
    assert.deepEqual(approvalLine({ me: '김거화', preset, project, kind: 'purchase', draft }).refs, ['조주희', '윤세웅', '이몽룡']);
    assert.deepEqual(approvalLine({ me: '김거화', preset, project: null, kind: 'purchase', draft }).refs, ['윤세웅', '이몽룡'], '과제를 고르기 전에도 선다');
  });
  t('사용자가 기안자뿐이거나 구독 줄이 없으면 과제의 참조자 그대로 — 결재선에 이미 선 사람과 과제의 참조자는 다시 넣지 않는다', () => {
    assert.deepEqual(approvalLine({ me: '김거화', preset, project, kind: 'purchase', draft: { subs: [sub('김거화')] } }).refs, ['조주희']);
    assert.deepEqual(approvalLine({ me: '김거화', preset, project, kind: 'purchase', draft: {} }).refs, ['조주희']);
    assert.deepEqual(approvalLine({ me: '김거화', preset, project, kind: 'purchase', draft: { subs: [sub('박기도'), sub('노길태'), sub('조주희')] } }).refs, ['조주희'], '합의자·결재자·과제 참조자인 사용자');
    assert.deepEqual(subUserRefs('edu', { subs: [sub('윤세웅')] }, '김거화'), [], '구독 줄이 없는 갈래');
  });
  t('공문 작성 계획의 참조자에도 든다 — 기록이 참조자를 주면 그것을 쓴다', () => {
    const draft = { ...blankDraft('purchase', { me: '김거화' }), gist: 'ChatGPT Pro 100 구독', total: 1908000, subs: [sub('윤세웅')] };
    const ctx = { me: '김거화', preset, project, today: '2026-12-23' };
    assert.deepEqual(writePlan('purchase', { title: '구독 구매 품의', body: '본문', draft }, ctx).line.refs, ['조주희', '윤세웅']);
    assert.deepEqual(writePlan('purchase', { title: '구독 구매 품의', body: '본문', draft, refs: lineRefs(project, 'purchase', draft, '김거화') }, ctx).line.refs, ['조주희', '윤세웅']);
    assert.deepEqual(writePlan('purchase', { title: '구독 구매 품의', body: '본문', draft, refs: [] }, ctx).line.refs, []);
  });
}

console.log('실행 모드 관문');
t('구독 줄이 든 구매 초안이 행위 명세의 초안 칸을 그대로 지난다 — 화면만의 표시(custom)와 덜 적은 줄은 기록에 들지 않는다', () => {
  const draft = subscribeAuto({ ...blankDraft('purchase', { me: '홍길동' }), subs: [...LINES.map((l) => ({ ...l, custom: 'plan' })), newLine(null, { user: '아직' })], fxRate: 1450, use: '문헌 조사용', reason: '필요함' }).draft;
  const out = draftForRecord('purchase', draft);
  assert.equal(out.subs.length, 2);
  const spec = ACTIONS.actions['gongmun.purchase'].fields.draft;
  const { data } = structureOf({ fields: { draft: spec } }, { draft: out }, { mode: 'execute', name: 'gongmun.purchase' });
  assert.equal(data.draft.subs.length, 2);
  assert.equal('custom' in data.draft.subs[0], false);
  assert.equal(data.draft.subs[0].start, '2027-01-01');
  assert.equal(data.draft.subs[1].start, null);
  assert.equal(data.draft.fxRate, 1450);
  assert.equal(data.draft.items.length, 2);
  assert.equal(subLinesOf(data.draft.subs).length, 2);
});

console.log(`\n${pass}개 통과`);
