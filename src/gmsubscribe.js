// 구독 품의(구매 갈래)의 셈 — 구독 줄(서비스사·플랜·기간·사용자·직급)과 요금표로 품목 표·합계·품목 요지·구매처를 만든다
// (2026-12-23 사용자 지정: "구매에 구독을 넣고 구매 공문 작성할 수 있도록 … 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산 …
// 'LLM 서비스 구독 플랜.pdf' 여기있는 서비스를 기본으로 … 담에 새로운 견적서 넣으면 그걸로 대체 할 수도 있게").
//
// 순수 로직이다 — 화면은 gmsubbox.js(작성 내용 탭의 구독 칸), 초안에 얹는 것은 src/gongmun.js 의 subscribeAuto·FILL.purchase.
//   구독 줄    초안의 subs(레시피 purchase/purpose.yaml reads 의 subs — 줄의 키도 거기 것이다). 한 줄 = 플랜 하나 × 사용자(인원).
//   요금표    고를 수 있는 플랜과 요금. 기본은 레시피 purpose.yaml 의 subscription.plans(사용자가 준 PDF), 문서를 읽혀 바꾸거나 더한 것은
//             브라우저 저장소(SUB_BOOK_KEY)에 남는다. 줄은 요금표에서 고를 때 요금·화폐·주기·부가세를 베껴 가진다(요금표가 바뀌어도 쓰던 줄은 그대로).
//   셈        요금 × 기간(연 결제는 12개월 단위) × 인원. 외화는 초안의 환율(fxRate)을 곱하고, 부가세 별도(excluded)면 VAT_RATE 를 더한다.
//             부가세 표시가 없는 줄은 요금 그대로 셈하고 확인하라고 알린다. 어디에도 보내지 않는다.

import { RECIPE } from './gmrecipe.js';

const PURCHASE = RECIPE.purposes.purchase || {};
const SPEC = PURCHASE.subscription || {};
const SUBS = (PURCHASE.reads || []).find((k) => k.key === 'subs') || { item: [] };
const itemOf = (key) => SUBS.item.find((x) => x.key === key) || {};

/** 브라우저 저장소의 구독 장부 — { plans(바꾼 요금표, 비면 기본), rate(마지막에 적은 환율), people(사용자 → 직급), source, at }. */
export const SUB_BOOK_KEY = 'gongmunSubPlans';
export const VAT_RATE = Number.isFinite(SPEC.vat_rate) && SPEC.vat_rate >= 0 ? SPEC.vat_rate : 0.1;
export const CURRENCIES = [...(itemOf('currency').options || ['KRW', 'USD'])];
export const CYCLES = [...(itemOf('cycle').options || ['month', 'year'])];
export const VATS = [...(itemOf('vat').options || ['included', 'excluded'])];
export const MAX_LINES = SUBS.max ?? 30;
export const MAX_PLANS = 60;
export const MAX_PEOPLE = 50;
export const CYCLE_LABEL = { month: '월', year: '연' };
export const VAT_LABEL = { included: '부가세 포함', excluded: '부가세 별도', '': '부가세 확인 필요' };
const SYMBOL = { KRW: '₩', USD: '$', EUR: '€', JPY: '¥', CNY: 'CN¥', GBP: '£' };
/** 품목 표의 사양 글 한도(레시피 reads items 의 spec). */
const SPEC_MAX = (PURCHASE.reads || []).find((k) => k.key === 'items')?.item?.find((x) => x.key === 'spec')?.max ?? 300;

const text = (v, key) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, itemOf(key).max ?? 200);
/** 수 — 쉼표·통화 기호가 섞인 글도 받는다("1,450" · "$22"). 음수·글은 null. */
export const numOf = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  const s = String(v ?? '').replace(/[,\s₩$€£¥원]/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
};
const capped = (n, key) => (n == null ? null : Math.min(n, itemOf(key).max ?? Infinity));
const ymd = (v) => {
  const m = String(v ?? '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m && new Date(+m[1], +m[2] - 1, +m[3]);
  return d && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? m[0] : '';
};
const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** 구독 줄 하나를 꼴에 맞춘다 — 글은 다듬고, 수는 수로(틀리면 null), 고르는 값은 options 안의 것만(아니면 빈 글). */
export function lineOf(x = {}) {
  const r = x && typeof x === 'object' ? x : {};
  const months = numOf(r.months);
  const seats = numOf(r.seats);
  return {
    service: text(r.service, 'service'), provider: text(r.provider, 'provider'), plan: text(r.plan, 'plan'),
    price: numOf(r.price),
    currency: CURRENCIES.includes(r.currency) ? r.currency : '',
    cycle: CYCLES.includes(r.cycle) ? r.cycle : '',
    vat: VATS.includes(r.vat) ? r.vat : '',
    months: months == null ? null : capped(Math.round(months), 'months'),
    start: ymd(r.start),
    seats: seats == null ? null : capped(Math.round(seats), 'seats'),
    user: text(r.user, 'user'), rank: text(r.rank, 'rank'),
  };
}

export const subLinesOf = (list) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').slice(0, MAX_LINES).map(lineOf);
/** 새 줄 — 요금표의 줄(plan)에서 요금을 베끼고 기간은 12개월. */
export const newLine = (plan = null, more = {}) => lineOf({ months: 12, ...(plan || {}), ...more });

/** 살 줄인가 — 기간·사용자·인원 가운데 하나라도 적힌 줄. 요금만 적힌 줄(요금제 화면에서 읽은 것)은 요금표 후보다. */
export const isBuying = (l) => (l?.months ?? 0) > 0 || !!l?.user || (l?.seats ?? 0) > 0;

/** 요금표의 줄 — 서비스·플랜·요금이 있어야 한다(무료 플랜은 뺀다). */
export function planOf(x = {}) {
  const l = lineOf(x);
  if (!l.service || !l.plan || !(l.price > 0)) return null;
  return { service: l.service, provider: l.provider, plan: l.plan, price: l.price, currency: l.currency || 'KRW', cycle: l.cycle || 'month', vat: l.vat };
}

/** 같은 요금 줄인가 — 서비스·플랜·결제 주기. */
export const samePlan = (a, b) => same(a?.service, b?.service) && same(a?.plan, b?.plan) && (a?.cycle || 'month') === (b?.cycle || 'month');

/** 요금표 — 틀린 줄과 겹친 줄(뒤의 것)을 뺀다. */
export function plansOf(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const p = planOf(x);
    if (p && !out.some((o) => samePlan(o, p))) out.push(p);
  }
  return out.slice(0, MAX_PLANS);
}

/** 기본 요금표(레시피 — 사용자가 준 PDF)와 그 출처. */
export const DEFAULT_PLANS = Object.freeze(plansOf(SPEC.plans));
export const DEFAULT_SOURCE = String(SPEC.source || '').trim();

/** 서비스 이름의 열쇠 — 요금표·요금제 화면에서 서비스를 가리는 이름(대소문자·공백을 가리지 않는다). */
export const serviceKey = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
/** 구독 줄에 나온 서비스(이름이 있는 것) — 처음 나온 차례, 겹친 것은 한 번. 요금제 화면을 첨부할 서비스다. */
export function servicesIn(lines) {
  const seen = new Map();
  for (const l of subLinesOf(lines)) if (l.service && !seen.has(serviceKey(l.service))) seen.set(serviceKey(l.service), l.service);
  return [...seen.values()];
}

/**
 * 기본 요금제 화면(레시피 subscription.captures) — 서비스마다 요금제 화면 캡처(확장 폴더의 그림 경로)와 그 화면의 주소·찍은 날.
 * 그림을 읽고 받은 것(사용자가 준 것·조사해 온 것)과 견주는 일은 src/gmsubshots.js 가 한다.
 */
export const DEFAULT_SHOTS = Object.freeze((Array.isArray(SPEC.captures) ? SPEC.captures : [])
  .map((c) => ({
    service: String(c?.service ?? '').trim(), url: String(c?.url ?? '').trim(), taken: String(c?.taken ?? '').trim(),
    files: (Array.isArray(c?.files) ? c.files : []).map((f) => String(f ?? '').trim()).filter(Boolean),
  }))
  .filter((c) => c.service && c.files.length));

/** 요금표에 얹는다 — 같은 서비스·플랜·주기는 새 요금으로 바꾸고(그 자리에), 새 것은 뒤에 더한다. */
export function mergePlans(base, add) {
  const out = plansOf(base);
  for (const p of plansOf(add)) {
    const i = out.findIndex((o) => samePlan(o, p));
    if (i >= 0) out[i] = p;
    else out.push(p);
  }
  return out.slice(0, MAX_PLANS);
}

/** 저장소의 구독 장부를 꼴에 맞춘다. plans 가 비면 기본 요금표를 쓴다는 뜻이다. */
export function normalizeSubBook(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const rate = numOf(s.rate);
  const people = {};
  for (const [name, rank] of Object.entries(s.people && typeof s.people === 'object' ? s.people : {}).slice(-MAX_PEOPLE)) {
    const n = text(name, 'user');
    const r = text(rank, 'rank');
    if (n && r) people[n] = r;
  }
  return { plans: plansOf(s.plans), rate: rate > 0 ? rate : null, people, source: String(s.source || '').trim().slice(0, 200), at: String(s.at || '').trim().slice(0, 30) };
}

/** 지금 쓰는 요금표 — 바꾼 것이 있으면 그것, 없으면 기본. */
export const catalogOf = (book) => (book?.plans?.length ? book.plans : [...DEFAULT_PLANS]);
/** 요금표의 서비스(서비스사) 목록 — 처음 나온 차례. */
export const servicesOf = (plans) => [...new Map((plans || []).map((p) => [p.service.toLowerCase(), { service: p.service, provider: p.provider }])).values()];

/** 읽은 구독 줄에서 요금표 후보 — 요금이 적힌 줄. */
export const plansFromLines = (lines) => plansOf(subLinesOf(lines));

/** 금액 글 — 원화는 "159,000원", 외화는 "$2,640" · "$18.34"(소수 둘째 자리까지). */
export const moneyText = (amount, currency = 'KRW') => (!currency || currency === 'KRW'
  ? `${Math.round(amount).toLocaleString('ko-KR')}원`
  : `${SYMBOL[currency] || `${currency} `}${amount.toLocaleString('en-US', { maximumFractionDigits: 2 })}`);

/** 요금 글 — "월 $22" · "연 $220" · "월 159,000원". */
export function priceText(l) {
  if (!(l?.price > 0)) return '';
  return `${CYCLE_LABEL[l.cycle || 'month']} ${moneyText(l.price, l.currency || 'KRW')}`;
}

/** 요금표 줄의 이름 — "Claude Pro" (플랜 이름이 서비스 이름으로 시작하면 겹쳐 적지 않는다). */
export const planName = (l) => {
  const service = String(l?.service || '').trim();
  const plan = String(l?.plan || '').trim();
  return !service || plan.toLowerCase().startsWith(service.toLowerCase()) ? plan : `${service} ${plan}`.trim();
};

/** 구독 품의인가 — 이름이 있는 구독 줄(품목이 되는 줄)이 하나라도 있다. */
export const hasSubs = (lines) => subLinesOf(lines).some((l) => !!planName(l));

const dot = (d) => `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
const dotMonth = (d) => `${d.getFullYear()}. ${d.getMonth() + 1}.`;

/**
 * 구독 기간 글 — 시작이 있으면 월까지만 "2027. 1. ~ 2027. 12. (12개월)"(2026-12-23 사용자 지정: "월까지만 표기 해도 되고" — 구독 칸은 시작월을 고르고 1일로 둔다),
 * 문서에서 읽은 시작일이 1일이 아니면 날짜까지 "2027. 1. 15. ~ 2028. 1. 14. (12개월)", 시작이 없으면 "12개월". 기간이 없으면 빈 글.
 */
export function periodText(l) {
  const months = l?.months ?? 0;
  if (!(months > 0)) return '';
  if (!l.start) return `${months}개월`;
  const [y, m, d] = l.start.split('-').map(Number);
  if (d === 1) return `${dotMonth(new Date(y, m - 1, 1))}${months > 1 ? ` ~ ${dotMonth(new Date(y, m - 2 + months, 1))}` : ''} (${months}개월)`;
  // 끝 = 시작 + 기간 − 하루. 달의 날 수가 모자라면(1월 31일 + 1개월) 그 달의 말일로.
  const end = new Date(y, m - 1 + months, d);
  if (end.getDate() !== d) end.setDate(0);
  end.setDate(end.getDate() - 1);
  return `${dot(new Date(y, m - 1, d))} ~ ${dot(end)} (${months}개월)`;
}

/**
 * 줄 하나의 금액(원). units 는 결제 횟수(월 결제면 개월 수, 연 결제면 햇수), unitPrice 는 한 번에 내는 금액(인원·환율·부가세를 넣은 원 단위)이다.
 * 셈할 수 없으면 amount 는 null 이고 why 가 까닭이다. warn 은 셈은 했지만 확인할 것(부가세 표시 없음)이다.
 * @returns {{amount: number|null, units: number|null, unit: string, unitPrice: number|null, seats: number, why: string, warn: string}}
 */
export function lineCost(line, rate = null) {
  const l = lineOf(line);
  const seats = l.seats > 0 ? l.seats : 1;
  const cycle = l.cycle || 'month';
  const base = { amount: null, units: null, unit: cycle === 'year' ? '년' : '개월', unitPrice: null, seats, why: '', warn: '' };
  if (!(l.price > 0)) return { ...base, why: '요금 없음' };
  if (!(l.months > 0)) return { ...base, why: '기간 없음' };
  if (cycle === 'year' && l.months % 12) return { ...base, why: '연 결제는 12개월 단위' };
  const foreign = !!l.currency && l.currency !== 'KRW';
  const fx = foreign ? numOf(rate) : 1;
  if (!(fx > 0)) return { ...base, why: `환율 없음(${l.currency})` };
  const units = cycle === 'year' ? l.months / 12 : l.months;
  const unitPrice = Math.round(l.price * fx * (l.vat === 'excluded' ? 1 + VAT_RATE : 1) * seats);
  return { ...base, units, unitPrice, amount: unitPrice * units, warn: l.vat ? '' : '부가세 포함 여부 확인' };
}

const cents = (n) => Math.round(n * 100) / 100;

/**
 * 줄 하나의 월·연 단위 금액과 외화 병기(2026-12-23 사용자 지정: "원화/ 달러와.. 만약 달러로 받는다면 병기해주고, 월/년단위 합계도 표기해줘").
 *   amount·monthly·yearly  원. monthly 는 한 달 몫(연 결제는 12로 나눈다), yearly 는 한 해 몫(월 결제는 12를 곱한다). 셈할 수 없으면 null.
 *   fx                     외화로 내는 줄이면 그 화폐의 { currency, amount, monthly, yearly } — 부가세·인원을 넣은 값이고 환율이 없어도 셈한다(기간이 없으면 amount 만 null). 원화 줄은 null.
 */
export function lineMoney(line, rate = null) {
  const l = lineOf(line);
  const cost = lineCost(l, rate);
  const yearly = (l.cycle || 'month') === 'year';
  const per = (n) => (yearly ? { monthly: n / 12, yearly: n } : { monthly: n, yearly: n * 12 });
  const won = cost.unitPrice == null ? null : per(cost.unitPrice);
  let fx = null;
  if (l.currency && l.currency !== 'KRW' && l.price > 0) {
    const unit = l.price * (l.vat === 'excluded' ? 1 + VAT_RATE : 1) * cost.seats;
    const units = l.months > 0 && !(yearly && l.months % 12) ? (yearly ? l.months / 12 : l.months) : null;
    fx = { currency: l.currency, amount: units == null ? null : cents(unit * units), monthly: cents(per(unit).monthly), yearly: cents(per(unit).yearly) };
  }
  return { amount: cost.amount, monthly: won ? Math.round(won.monthly) : null, yearly: won ? Math.round(won.yearly) : null, fx };
}

/**
 * 구독 줄들의 월 합계·연 합계·합계(원)와, 외화로 내는 줄이 있을 때 내는 화폐대로의 몫(bill — 외화 먼저, 원화 줄이 섞였으면 그 뒤에).
 * 이름이 있는 줄(품목이 되는 줄)만 센다. 하나라도 못 셈하면 그 합은 null 이다. 외화 줄이 없으면 bill 의 목록은 비어 있다.
 * @returns {{total: number|null, monthly: number|null, yearly: number|null, bill: Record<'total'|'monthly'|'yearly', {currency: string, amount: number}[]>}}
 */
export function subTotals(lines, rate = null) {
  const keys = ['total', 'monthly', 'yearly'];
  const sum = { total: 0, monthly: 0, yearly: 0 };
  const parts = { total: new Map(), monthly: new Map(), yearly: new Map() };
  let any = false;
  let foreign = false;
  for (const l of subLinesOf(lines)) {
    if (!planName(l)) continue;
    any = true;
    const m = lineMoney(l, rate);
    const won = { total: m.amount, monthly: m.monthly, yearly: m.yearly };
    const own = m.fx ? { total: m.fx.amount, monthly: m.fx.monthly, yearly: m.fx.yearly } : won;
    const cur = m.fx ? m.fx.currency : 'KRW';
    if (m.fx) foreign = true;
    for (const k of keys) {
      if (won[k] == null) sum[k] = null;
      else if (sum[k] != null) sum[k] += won[k];
      if (own[k] != null) parts[k].set(cur, cents((parts[k].get(cur) || 0) + own[k]));
    }
  }
  const billOf = (k) => (!foreign || sum[k] == null ? [] : [...parts[k]].map(([currency, amount]) => ({ currency, amount })).sort((a, b) => (a.currency === 'KRW') - (b.currency === 'KRW')));
  return {
    total: any ? sum.total : null, monthly: any ? sum.monthly : null, yearly: any ? sum.yearly : null,
    bill: { total: billOf('total'), monthly: billOf('monthly'), yearly: billOf('yearly') },
  };
}

/** 내는 화폐대로의 몫을 글로 — "$220" · "$220 + 159,000원". 없으면 빈 글. */
export const billText = (parts) => (parts || []).map((p) => moneyText(p.amount, p.currency)).join(' + ');

/** 줄 하나 → 품목 표의 줄(레시피 reads items 의 꼴). 이름이 없으면(서비스·플랜을 아직 안 고름) null. */
export function itemOfLine(line, rate = null) {
  const l = lineOf(line);
  const name = planName(l);
  if (!name) return null;
  const cost = lineCost(l, rate);
  const who = [l.user, l.rank].filter(Boolean).join(' ');
  const foreign = !!l.currency && l.currency !== 'KRW';
  // 외화로 내는 줄은 원화 금액 옆에 외화 합계를 병기한다(품목 표의 금액은 원화다 — 사양에 "합계 $1,320 · 환율 1,450원/USD").
  const fx = foreign ? lineMoney(l, rate).fx : null;
  const spec = [
    who ? `사용자 ${who}` : '', cost.seats > 1 ? `${cost.seats}명` : '', periodText(l),
    [priceText(l), l.vat ? VAT_LABEL[l.vat] : ''].filter(Boolean).join(' · '),
    fx?.amount != null ? `합계 ${moneyText(fx.amount, fx.currency)}` : '',
    foreign && numOf(rate) > 0 ? `환율 ${numOf(rate).toLocaleString('ko-KR')}원/${l.currency}` : '',
  ].filter(Boolean).join(' · ').slice(0, SPEC_MAX);
  return {
    name: `${name}${(l.cycle || 'month') === 'year' ? ' 연간' : ''} 구독`, spec,
    qty: cost.units ?? (l.months > 0 && (l.cycle || 'month') === 'month' ? l.months : null), unit: cost.unit, unitPrice: cost.unitPrice, amount: cost.amount,
  };
}

/** 구독의 구매처 뒤에 붙는 말 — "Anthropic, OpenAI 웹페이지". */
export const VENDOR_SUFFIX = '웹페이지';

/**
 * 구독 줄 하나 → 공문 본문의 네 줄(2026-12-23 사용자 지정: "구매 공문에서 템플릿을 이렇게 수정해줘" — 레시피 purchase/body_spec.yaml 의 lists.구독):
 *   plan    구독 플랜 — "Claude Max 구독"(품목 표의 이름과 같다)        user    사용자 — "윤세웅 책임"(인원이 둘 이상이면 " · 2명")
 *   period  사용 기간 — "2027. 1. ~ 2027. 12. (12개월)"                 cost    구매 금액 — "1,848,000원(월 $110, 합계 $1,320 · 환율 1,400원/USD, 부가세 포함)"
 * 구매 금액의 괄호는 요금(인원이 둘 이상이면 × n명) · 외화면 외화 합계와 환율 · 부가세 표시(모르면 뺀다)다. 셈하지 못한 줄의 구매 금액은 빈 글이다.
 */
export function subDocLine(line, rate = null) {
  const l = lineOf(line);
  const name = planName(l);
  const cost = lineCost(l, rate);
  const fx = lineMoney(l, rate).fx;
  const foreign = !!l.currency && l.currency !== 'KRW';
  const detail = [
    `${priceText(l)}${priceText(l) && cost.seats > 1 ? ` × ${cost.seats}명` : ''}`,
    [fx?.amount != null ? `합계 ${moneyText(fx.amount, fx.currency)}` : '', foreign && numOf(rate) > 0 ? `환율 ${numOf(rate).toLocaleString('ko-KR')}원/${l.currency}` : ''].filter(Boolean).join(' · '),
    l.vat ? VAT_LABEL[l.vat] : '',
  ].filter(Boolean).join(', ');
  return {
    plan: name ? `${name}${(l.cycle || 'month') === 'year' ? ' 연간' : ''} 구독` : '',
    user: [[l.user, l.rank].filter(Boolean).join(' '), cost.seats > 1 ? `${cost.seats}명` : ''].filter(Boolean).join(' · '),
    period: periodText(l),
    cost: cost.amount == null ? '' : `${moneyText(cost.amount)}${detail ? `(${detail})` : ''}`,
  };
}

/**
 * 구독 줄들 → 품목 표·합계·품목 요지·구매처와 알림.
 *   items  이름이 있는 줄마다 한 줄            total  모든 줄을 셈했으면 그 합, 하나라도 못 셈했으면 null
 *   gist   플랜 이름(겹친 것은 한 번) + " 구독" — 둘까지는 가운뎃점으로 잇고 셋부터 "… 외 N건 구독"
 *   vendor 서비스사(없으면 서비스 이름)를 처음 나온 차례로 + " 웹페이지"      notes  못 셈한 까닭·확인할 것(줄 번호와 함께)
 */
export function sumSubs(lines, rate = null) {
  const list = subLinesOf(lines);
  const items = [];
  const notes = [];
  const names = [];
  const vendors = [];
  let total = 0;
  list.forEach((l, i) => {
    const item = itemOfLine(l, rate);
    if (!item) return;
    items.push(item);
    const cost = lineCost(l, rate);
    if (cost.amount == null) { total = null; notes.push(`구독 ${i + 1}번째 줄(${planName(l)}) — ${cost.why}`); } else if (total != null) total += cost.amount;
    if (cost.warn) notes.push(`구독 ${i + 1}번째 줄(${planName(l)}) — ${cost.warn}`);
    const name = planName(l);
    if (!names.some((n) => same(n, name))) names.push(name);
    const vendor = l.provider || l.service;
    if (vendor && !vendors.some((v) => same(v, vendor))) vendors.push(vendor);
  });
  const gist = !names.length ? '' : names.length <= 2 ? `${names.join('·')} 구독` : `${names[0]} 외 ${names.length - 1}건 구독`;
  // 구독은 서비스사의 웹페이지에서 산다 — 구매처에 그렇게 적는다(2026-12-23 사용자 지정: "라. 구매처 : Anthropic, OpenAI 웹페이지 -- 이것도 이렇게").
  return { items, total: items.length ? total : null, gist, vendor: vendors.length ? `${vendors.join(', ')} ${VENDOR_SUFFIX}` : '', notes };
}

/** 줄에 외화가 있는가 — 있으면 그 화폐들(환율 칸을 보일지·이름). */
export const foreignOf = (lines) => [...new Set(subLinesOf(lines).map((l) => l.currency).filter((c) => c && c !== 'KRW'))];
