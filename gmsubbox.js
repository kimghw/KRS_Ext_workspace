// 공문 탭 구매 갈래의 구독 칸(작성 내용 탭 — sidepanel.html 의 gmSubs). 2026-12-23 사용자 지정: "구매에 구독을 넣고 구매 공문 작성할 수 있도록 …
// 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산 … 'LLM 서비스 구독 플랜.pdf' 여기있는 서비스를 기본으로 … 담에 새로운 견적서 넣으면
// 그걸로 대체 할 수도 있게".
//
// 줄마다 서비스사·플랜(요금표에서 고르거나 직접 적는다)·기간·시작일·인원·사용자·직급과 요금(요금·화폐·결제 주기·부가세 — 요금표에서 베껴 오고 고칠 수 있다)을 적으면
// 줄의 금액과 합계를 셈해 보이고, 초안의 구독 줄(draft.subs)·환율(draft.fxRate)을 고친 뒤 onChange 를 부른다 — 패널이 품목 표·합계·품목 요지·구매처를 다시 셈한다
// (src/gongmun.js subscribeAuto). 셈은 src/gmsubscribe.js 다.
// 요금표는 기본(레시피 purchase/purpose.yaml 의 subscription — 사용자가 준 PDF)이고, 문서를 읽혀 얻은 요금(작업의 readPlans)으로 바꾸거나 더하면 브라우저 저장소
// (SUB_BOOK_KEY)에 남는다. 마지막에 적은 환율과 사용자 → 직급도 거기 남아 다음 줄에 저절로 든다.
//
// 요금제 가져오기(2026-12-23 사용자 지정: "사용자가 예로 spark 하면,, 없는 경우 에이전트가 조사해서 리스트 갖어오고 플랜도 캡쳐해서 갖어와서 첨부로 넣어줘야지 …
// 기본적으로 플랜에 대한 캡쳐를 가지고 있어야지" · "사용자가 주던가" · "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지") — 가져오기 칸에 적은 글의 갈래대로:
//   서비스 이름   에이전트가 웹에서 공식 요금제를 조사해 요금표에 더하고, 그 요금제 화면을 찍어 온다(로컬 Claude CLI 가 있어야 한다)
//   웹 주소       그 화면을 찍고 요금을 읽어 요금표에 더한다
//   파일 경로     내 PC 의 그림·PDF 를 읽어(다리) 요금을 읽고 요금표에 더한다
// 찍거나 받은 화면은 서비스마다의 요금제 화면(src/gmsubshots.js)으로 남아, 구독 줄에 그 서비스가 있으면 패널이 첨부(요금제 화면)에 넣는다. 조사·찍기·읽기는 패널이
// 건넨 길(source)로 하고, 길이 없으면(검사·비교작성 탭) 가져오기 칸은 서지 않는다.
//
// 줄 더하기·접기·합계(2026-12-23 사용자 지정: "추가 하면,, 1개가 아니라 2개 이상 다른 종을 추가해서 넣을 수 있게 해줘, 그리고 사용자도 추가할 수 있게 해줘, 같은 요금제에 …
// 구독줄을 접었다 편ㅆ다 할 수 있게 해줘" · "월까지만 표기 해도 되고, 원화/ 달러와.. 만약 달러로 받는다면 병기해주고, 월/년단위 합계도 표기해줘"):
//   ＋ 구독 줄    다른 종 — 서비스사를 비운 새 줄(기간·시작월만 잇는다)       줄의 `사용자`   같은 요금제에 사용자만 비운 줄을 바로 아래에
//   사용자 기본값  첫 줄과 ＋ 구독 줄의 사용자는 e-Class 에 로그인한 나, 직급은 적어 둔 것 — 없으면 e-Class 인명에서 찾는다(2026-12-26 사용자 지정:
//                 "기본 eclass 로그인한 사용자 넣고,, 직급은 자동 조회 되지?"). 사용자를 다른 사람으로 고치면 직급도 그 사람 것으로 바뀐다
//   접기          줄은 details 다 — 접힌 줄은 플랜 · 사용자 · 기간 · 금액 한 줄이고 `사용자`·`삭제` 는 접힌 줄에도 있다. 줄을 더하면 셈이 끝난 다른 줄은 접힌다
//   시작월        월까지만 고른다(초안에는 그 달 1일로)                         병기·합계    외화 줄은 원화 옆에 외화 금액을, 줄 아래에 월 합계·연 합계·합계를
// 환율(2026-12-24 사용자 지정: "달러 환율은 에이전트가 찾아서 입력하고") — 외화 줄이 있고 환율이 비었으면 패널이 건넨 길(fx — src/fxrate.js 의 고시 환율)로 오늘 환율을 찾아
// 넣고, 고시한 날과 곳을 칸 아래에 적는다. 적힌 환율은 바꾸지 않는다 — 오늘 환율과 다르면 `오늘 환율로` 단추만 보인다. 찾지 못하면 마지막에 적은 환율을 넣고 그렇다고 알린다.
// 등록된 요금제는 요금제 화면을 모두 가져야 한다(같은 날: "지금 등록된 요금제는 플랜 캡쳐본을 모두 가지고 있어야 함") — 요금표의 서비스 가운데 화면이 없는 것은 구독 줄에 없어도
// 요금제 화면 줄에 `없음` 으로 드러난다.

import {
  SUB_BOOK_KEY, CURRENCIES, CYCLES, VATS, CYCLE_LABEL, MAX_LINES, DEFAULT_SOURCE,
  normalizeSubBook, catalogOf, servicesOf, mergePlans, lineOf, subLinesOf, newLine, lineCost, sumSubs, foreignOf, numOf, priceText, planName, samePlan,
  plansOf, servicesIn, serviceKey, lineMoney, subTotals, billText, moneyText,
} from './src/gmsubscribe.js';
import { shotType } from './src/gmsubshots.js';

const CUSTOM = '__custom';
const VAT_SHORT = { '': '모름', included: '포함', excluded: '별도' };
/** 찾은 환율을 다시 찾지 않고 쓰는 시간 · 찾지 못했을 때 다시 찾기까지. */
const FX_KEEP_MS = 60 * 60 * 1000;
const FX_RETRY_MS = 5 * 60 * 1000;
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
/** 사람 + 더하기(자문위원 탭의 '위원 추가' 와 같은 그림). */
const ICON_USER_ADD = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 19.5v-.5A5 5 0 0 1 7.5 14h3a5 5 0 0 1 5 5v.5M19 8v6M16 11h6"/></svg>';

/**
 * @param {{box: HTMLElement, escapeHtml: (s: string) => string, work: () => object|null, me?: () => string, today?: () => string,
 *   onChange: (w: object) => void, storage?: {get: Function, set: Function}}} deps
 *   work 는 지금의 구매 작업(초안이 든 것 — 구매 갈래가 아니거나 초안이 없으면 null), onChange 는 구독 줄·환율을 고친 뒤 부른다.
 * @param {object|null} [deps.shots] 요금제 화면 보관함(src/gmsubshots.js createShotStore) — 없으면 요금제 화면 줄이 서지 않는다
 * @param {{kindOf: Function, allow?: Function, research?: Function, capture?: Function, local?: Function, read?: Function}|null} [deps.source] 요금제를 가져오는 길(패널이 건넨다):
 *   kindOf(글) → 'name'|'url'|'path'|'' · allow() 사이트 접근 권한(누른 자리에서) · research(이름) → {service, provider, url, plans, note} ·
 *   capture(주소) → {files, text, url} · local(경로) → 파일 · read(files, text) → 요금표 줄들. 없으면 가져오기 칸이 서지 않는다.
 * @param {Function} [deps.onShots] 요금제 화면이 바뀐 뒤 부른다(패널이 첨부를 다시 맞춘다)
 * @param {((name: string) => Promise<string[]>)|null} [deps.ranks] 사람 이름의 직급 후보(패널이 e-Class 인명에서 찾는다 — 2026-12-23 사용자 지정: "사람 이름 넣으면 직급을
 *   추천해주거나 자동을 넣어 줄 수 있을거 같은데"). 하나면 직급 칸에 저절로 넣고, 여럿이면(동명이인) 직급 칸의 추천 목록으로 보인다. 없으면 전에 적어 둔 직급만 쓴다.
 * @param {((currency: string) => Promise<{rate: number, date: string, source: string}>)|null} [deps.fx] 오늘 환율을 찾는 길(src/fxrate.js fetchRate). 없으면 마지막에 적은 환율만 쓴다.
 */
export function createSubBox({ box, escapeHtml, work, me = () => '', today = () => '', onChange, storage = null, shots = null, source = null, onShots = () => {}, ranks = null, fx = null }) {
  /** 저장소 — 따로 주지 않으면 확장의 것(부를 때 본다 — 검사는 패널을 만든 뒤에 갈아 끼우기도 한다). */
  const store = () => storage || globalThis.chrome?.storage?.local;
  let book = normalizeSubBook(null);
  /** 접힘 — null 이면 줄이 있을 때 편다(처음), 사용자가 접거나 펴면 그대로. */
  let open = null;
  /** 가져오기 칸에 적던 글과 가져오는 중의 말 — 다시 그려도 남는다. */
  let ask = '';
  let fetching = { busy: false, text: '', tone: '' };
  /** 서비스마다의 요금제 화면(열쇠 → {origin, at, n, url} 또는 null — 없음). 보관함을 읽어 채운다(refreshShots). */
  const shotInfo = new Map();
  /** 요금표에 등록됐는데 요금제 화면이 없는 서비스(구독 줄에 없는 것) — refreshShots 가 채운다. */
  let unshot = [];
  /** 직급 칸의 추천 목록 — 마지막에 찾은 이름의 직급 후보(동명이인이라 여럿일 때). */
  let rankHints = [];
  /** 찾은 오늘 환율(화폐 → { busy } · { rate, date, source, at } · { fail, at }). */
  const fxInfo = new Map();
  /** 줄마다의 접힘 — 작업(초안)마다 따로, true 면 접힌 줄. 줄을 더하고 지울 때 자리를 맞춘다. 기록에는 들지 않는다. */
  const folds = new WeakMap();

  const lines = (w) => subLinesOf(w?.draft?.subs);
  const raw = (w) => (Array.isArray(w?.draft?.subs) ? w.draft.subs : []);
  /** 줄을 꼴에 맞추되 화면만의 표시(custom — 직접 입력: 'service' 서비스사부터 · 'plan' 플랜만)는 둔다. 기록에는 들지 않는다(레시피 subs 의 키가 아니다). */
  const tidy = (x) => ({ ...lineOf(x), ...(x?.custom ? { custom: x.custom } : {}) });
  const catalog = () => catalogOf(book);
  const computed = (l, rate) => lineCost(l, rate).amount != null;
  /** 그 작업의 접힘 — 처음 볼 때 줄이 둘 이상이면 셈이 끝난 줄은 접어 둔다(다시 연 초안이 길게 늘어서지 않게). */
  function foldsOf(w) {
    if (!folds.has(w)) {
      const list = lines(w);
      const rate = numOf(w.draft?.fxRate);
      folds.set(w, list.length > 1 ? list.map((l) => computed(l, rate)) : []);
    }
    return folds.get(w);
  }
  const keep = () => { try { Promise.resolve(store()?.set({ [SUB_BOOK_KEY]: book })).catch(() => {}); } catch { /* 저장소가 없는 창 */ } };

  async function load() {
    try {
      book = normalizeSubBook((await store()?.get(SUB_BOOK_KEY))?.[SUB_BOOK_KEY]);
    } catch { /* 못 읽으면 기본 요금표 */ }
    paint();
  }

  /** 줄을 고친다 — 초안에 넣고 패널에 알린다. */
  function commit(w, list, patch = {}) {
    w.draft = { ...w.draft, subs: list.map(tidy), ...patch };
    onChange(w);
  }

  const option = (value, label, on) => `<option value="${escapeHtml(value)}"${on ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  const input = (k, value, { type = 'text', mode = '', ph = '', list = '' } = {}) => `<input data-k="${k}" type="${type}"${mode ? ` inputmode="${mode}"` : ''}`
    + `${list ? ` list="${list}"` : ''} value="${escapeHtml(value ?? '')}" placeholder="${escapeHtml(ph)}" autocomplete="off" />`;
  const field = (label, inner, cls = '') => `<label class="gm-sub-field${cls ? ` ${cls}` : ''}"><span>${escapeHtml(label)}</span>${inner}</label>`;

  /** 줄의 금액 글 — 셈했으면 금액(외화 줄은 외화 금액을 병기)과 "단가 × 횟수", 못 셈했으면 까닭(외화 금액은 환율 없이도 보인다). */
  function amountHtml(l, rate) {
    const c = lineCost(l, rate);
    const fx = lineMoney(l, rate).fx;
    const also = fx?.amount != null ? moneyText(fx.amount, fx.currency) : '';
    if (c.amount == null) return `<span class="gm-miss">${escapeHtml(planName(l) ? c.why : '서비스사·플랜을 고르세요')}</span>${also && planName(l) ? ` <small>${escapeHtml(also)}</small>` : ''}`;
    return `<b>${escapeHtml(won(c.amount))}</b>${also ? ` <span class="gm-sub-fx">(${escapeHtml(also)})</span>` : ''} <small>${escapeHtml(`${won(c.unitPrice)} × ${c.units}${c.unit}${c.seats > 1 ? ` (${c.seats}명)` : ''}`)}${c.warn ? ` · ${escapeHtml(c.warn)}` : ''}</small>`;
  }

  /** 줄의 머리 — 접힌 줄에 보이는 한 줄: 플랜 · 사용자·직급·기간 · 금액(원 — 환율이 없으면 외화 금액). */
  function headHtml(l, rate) {
    const who = [[l.user, l.rank].filter(Boolean).join(' '), l.seats > 1 ? `${l.seats}명` : '', l.months > 0 ? `${l.months}개월` : ''].filter(Boolean).join(' · ');
    const m = lineMoney(l, rate);
    const sum = m.amount != null ? won(m.amount) : m.fx?.amount != null ? moneyText(m.fx.amount, m.fx.currency) : '';
    return `<span class="gm-sub-name${planName(l) ? '' : ' new'}">${escapeHtml(planName(l) || '새 구독')}</span><span class="gm-sub-who">${escapeHtml(who)}</span><b class="gm-sub-sum">${escapeHtml(sum)}</b>`;
  }

  /** 줄 아래의 합계 — 월 합계 · 연 합계 · 합계. 외화 줄이 있으면 내는 화폐대로의 몫을 괄호로 병기한다. 못 셈한 줄이 있으면 서지 않는다(머리가 그렇다고 알린다). */
  function sumsHtml(list, rate) {
    const t = subTotals(list, rate);
    if (t.total == null) return '';
    const cell = (label, n, bill, title) => `<span class="gm-subs-sum" title="${escapeHtml(title)}"><span>${label}</span> <b>${escapeHtml(won(n))}</b>${bill.length ? ` <small>(${escapeHtml(billText(bill))})</small>` : ''}</span>`;
    return cell('월 합계', t.monthly, t.bill.monthly, '한 달 몫 — 연 결제는 12로 나눕니다')
      + cell('연 합계', t.yearly, t.bill.yearly, '한 해(12개월) 몫 — 월 결제는 12를 곱합니다')
      + cell('합계', t.total, t.bill.total, '줄마다의 구독 기간대로 셈한 합 — 품의 합계입니다');
  }

  function lineHtml(l, i, rate, closed = false, full = false) {
    const plans = catalog();
    const services = servicesOf(plans);
    const known = services.find((s) => sameText(s.service, l.service));
    const mine = known ? plans.filter((p) => sameText(p.service, l.service)) : [];
    const picked = mine.find((p) => samePlan(p, l));
    const customService = !known && (!!l.service || l.custom === 'service');
    const serviceSel = `<select data-k="servicePick">${option('', '서비스사 고르기', !known && !customService)}`
      + services.map((s) => option(s.service, s.provider && !sameText(s.provider, s.service) ? `${s.provider} · ${s.service}` : s.service, !!known && sameText(s.service, l.service))).join('')
      + `${option(CUSTOM, '직접 입력', customService)}</select>`;
    const customPlan = !!known && !picked && (!!l.plan || l.custom === 'plan');
    const planSel = customService ? '' : `<select data-k="planPick"${known ? '' : ' disabled'}>${option('', '플랜 고르기', !picked && !customPlan)}`
      + mine.map((p) => option(`${p.plan}\u0001${p.cycle}`, `${p.plan} · ${priceText(p)}`, p === picked)).join('')
      + `${option(CUSTOM, '직접 입력', customPlan)}</select>`;
    const names = customService
      ? `<div class="gm-sub-row">${field('서비스사(회사)', input('provider', l.provider, { ph: '예) Anthropic' }))}${field('서비스', input('service', l.service, { ph: '예) Claude' }))}${field('플랜', input('plan', l.plan, { ph: '예) Team' }))}</div>`
      : customPlan ? `<div class="gm-sub-row">${field('플랜 이름', input('plan', l.plan, { ph: '예) Team' }))}</div>` : '';
    return `<li class="gm-sub" data-i="${i}"><details class="gm-sub-fold"${closed ? '' : ' open'}>`
      // 머리 — 눌러 접고 편다. 줄의 단추(사용자·삭제)는 접힌 줄에도 있게 여기 둔다.
      // 번호 — 줄을 가른다(2026-12-23 사용자 지정: "이전구독 새로운 구독  구분이 안간다"). 펴서 적는 줄은 강조색, 접힌 줄은 옅게(sidepanel.css).
      + `<summary><span class="gm-sub-no" aria-hidden="true">${i + 1}</span><span class="gm-sub-head" data-head>${headHtml(l, rate)}</span>`
      + `<button type="button" class="ghost small gm-sub-user" data-act="sub-user"${full ? ' disabled' : ''} title="이 줄과 같은 요금제에 사용자를 더합니다 — 사용자만 비운 줄이 바로 아래에 섭니다" aria-label="구독 ${i + 1}번째 줄과 같은 요금제에 사용자 더하기">${ICON_USER_ADD}사용자</button>`
      + `<button type="button" class="ghost small" data-act="sub-del" aria-label="구독 ${i + 1}번째 줄 지우기">삭제</button></summary><div class="gm-sub-body">`
      + `<div class="gm-sub-row">${field('서비스사', serviceSel)}${customService ? '' : field('플랜 종류', planSel, 'wide')}</div>${names}`
      + `<div class="gm-sub-row">${field('기간(개월)', input('months', l.months ?? '', { mode: 'numeric', ph: '12' }), 'narrow')}`
      // 시작은 월까지만 고른다 — 초안에는 그 달 1일로 든다(onInput).
      + `${field('시작월', input('start', String(l.start || '').slice(0, 7), { type: 'month' }))}${field('인원', input('seats', l.seats ?? '', { mode: 'numeric', ph: '1' }), 'narrow')}</div>`
      + `<div class="gm-sub-row">${field('사용자', input('user', l.user, { ph: '이름', list: 'gmSubPeople' }))}${field('직급', input('rank', l.rank, { ph: '예) 책임', list: 'gmSubRanks' }))}</div>`
      + `<div class="gm-sub-row gm-sub-price">${field('요금', input('price', l.price != null ? l.price.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '', { mode: 'decimal', ph: '요금' }))}`
      + `${field('화폐', `<select data-k="currency">${CURRENCIES.map((c) => option(c, c, (l.currency || 'KRW') === c)).join('')}</select>`, 'narrow')}`
      + `${field('결제', `<select data-k="cycle">${CYCLES.map((c) => option(c, CYCLE_LABEL[c] || c, (l.cycle || 'month') === c)).join('')}</select>`, 'narrow')}`
      + `${field('부가세', `<select data-k="vat">${['', ...VATS].map((v) => option(v, VAT_SHORT[v] || v, l.vat === v)).join('')}</select>`, 'narrow')}</div>`
      + `<div class="gm-sub-foot"><span class="gm-sub-amount" data-amount>${amountHtml(l, rate)}</span>`
      // 요금표에 없는 서비스 — 에이전트가 공식 요금제를 조사해 요금표와 이 줄에 넣고 요금제 화면도 찍어 온다.
      + `${customService && l.service && source?.research ? `<button type="button" class="small" data-act="sub-research"${fetching.busy ? ' disabled' : ''} title="에이전트가 웹에서 ${escapeHtml(l.service)} 의 공식 요금제를 조사해 요금표에 더하고 요금제 화면을 찍어 첨부합니다">요금 조사</button>` : ''}</div></div></details></li>`;
  }

  const totalText = (list, rate) => {
    if (!list.length) return '';
    const { total } = sumSubs(list, rate);
    const bill = billText(subTotals(list, rate).bill.total);
    return total != null ? `합계 ${won(total)}${bill ? ` (${bill})` : ''}` : '셈하지 못한 줄이 있습니다';
  };

  /** 요금표 줄 — 지금 쓰는 요금표가 무엇인지와 되돌리기. */
  function bookHtml() {
    const changed = book.plans.length > 0;
    const src = changed ? [book.source, book.at].filter(Boolean).join(' · ') : DEFAULT_SOURCE;
    return `<p class="gm-subs-book">요금표 <b>${changed ? '바꾼 요금표' : '기본'}</b> <small>${escapeHtml([src, `${catalog().length}건`].filter(Boolean).join(' · '))}</small>`
      + `${changed ? '<button type="button" class="ghost small" data-act="sub-default" title="문서로 바꾼 요금표를 버리고 기본 요금표로 되돌립니다">기본 요금표로</button>' : ''}</p>`;
  }

  /** 읽은 문서의 요금(작업의 readPlans)을 요금표로 쓰는 줄. */
  function readHtml(w) {
    const got = Array.isArray(w.readPlans) ? w.readPlans : [];
    if (!got.length) return '';
    const names = got.slice(0, 4).map((p) => `${planName(p)} ${priceText(p)}`).join(' · ');
    return `<p class="gm-subs-read">읽은 문서의 요금 <b>${got.length}건</b> <small>${escapeHtml(names)}${got.length > 4 ? ' …' : ''}</small>`
      + '<span class="gm-subs-read-acts"><button type="button" class="small" data-act="sub-replace" title="요금표를 읽은 문서의 요금으로 통째로 바꿉니다">요금표 바꾸기</button>'
      + '<button type="button" class="ghost small" data-act="sub-merge" title="같은 서비스·플랜은 읽은 요금으로 바꾸고 새 플랜은 더합니다">요금표에 더하기</button></span></p>';
  }

  /**
   * 요금제 화면 줄 — 구독 줄의 서비스마다 첨부할 화면이 있는지(기본·받은 것·없음). 받은 것은 버리고 기본으로 되돌릴 수 있다.
   * 요금표에 등록된 서비스는 화면을 모두 가져야 하므로, 구독 줄에 없어도 화면이 없는 등록 서비스는 `없음` 으로 함께 보인다(unshot).
   */
  function shotsHtml(w) {
    if (!shots) return '';
    const names = servicesIn(w.draft.subs);
    if (!names.length && !unshot.length) return '';
    const lacking = unshot.map((name) => `<span class="gm-subs-shot none" data-unshot title="요금표에 등록된 서비스인데 요금제 화면이 없습니다 — 가져오기 칸에 요금제 주소나 캡처 파일 경로를 주면 받아 둡니다">${escapeHtml(name)} 없음</span>`).join('');
    const chips = names.map((name) => {
      const info = shotInfo.get(serviceKey(name));
      if (info === undefined) return `<span class="gm-subs-shot">${escapeHtml(name)} …</span>`;
      if (!info) return `<span class="gm-subs-shot none" title="첨부할 요금제 화면이 없습니다 — 가져오기 칸에 요금제 주소나 파일 경로를 주면 찍어서 첨부합니다">${escapeHtml(name)} 없음</span>`;
      const what = [info.origin === 'default' ? '기본' : info.source || '받은 것', info.at, info.n > 1 ? `${info.n}장` : ''].filter(Boolean).join(' · ');
      return `<span class="gm-subs-shot has" title="공문에 '구독 요금제(플랜)'로 첨부합니다${info.url ? ` — ${escapeHtml(info.url)}` : ''}">${escapeHtml(name)} <small>${escapeHtml(what)}</small>`
        + `${info.origin === 'saved' ? `<button type="button" class="ghost small" data-act="shot-drop" data-service="${escapeHtml(name)}" title="받은 요금제 화면을 버립니다 — 기본 화면이 있으면 그것으로 돌아갑니다" aria-label="${escapeHtml(name)} 요금제 화면 버리기">×</button>` : ''}</span>`;
    }).join('');
    return `<p class="gm-subs-shots"><span class="gm-subs-shots-label">요금제 화면</span>${chips}${lacking}</p>`;
  }

  /** 가져오기 칸 — 서비스 이름(조사)·요금제 주소(찍기)·파일 경로(읽기)를 한 칸에 받는다. 길(source)이 없으면 서지 않는다. */
  function fetchHtml() {
    if (!source) return '';
    return `<div class="gm-subs-fetch"><input data-sub="ask" type="text" value="${escapeHtml(ask)}" placeholder="서비스 이름 · 요금제 주소(URL) · 파일 경로" autocomplete="off" spellcheck="false"${fetching.busy ? ' disabled' : ''}`
      + ' title="요금표에 없는 서비스 이름을 적으면 에이전트가 요금제를 조사하고, 요금제 화면의 주소나 내 PC 의 캡처·PDF 경로를 주면 그것을 읽습니다. 화면은 공문에 요금제 화면으로 첨부합니다" aria-label="요금제 가져오기 — 서비스 이름·주소·파일 경로" />'
      + `<button type="button" class="small" data-act="sub-fetch"${fetching.busy ? ' disabled' : ''}>${fetching.busy ? '가져오는 중…' : '가져오기'}</button></div>`
      + `<p class="gm-subs-state${fetching.tone ? ` ${fetching.tone}` : ''}" role="status" aria-live="polite" data-state>${escapeHtml(fetching.text)}</p>`;
  }

  /** 가져오는 중의 말 — 칸을 다시 그리지 않고 그 줄만 고친다. */
  function say(text, tone = '') {
    fetching = { ...fetching, text, tone };
    const node = box.querySelector('[data-state]');
    if (node) { node.textContent = text; node.className = `gm-subs-state${tone ? ` ${tone}` : ''}`; }
  }

  let shotRun = 0;
  /** 구독 줄의 서비스마다 요금제 화면이 있는지 보관함에서 읽어 그 줄만 다시 그린다. */
  async function refreshShots() {
    const w = work();
    if (!shots || !w) return;
    const run = ++shotRun;
    const onLines = servicesIn(w.draft.subs);
    for (const name of onLines) {
      const got = await Promise.resolve().then(() => shots.get(name)).catch(() => null);
      shotInfo.set(serviceKey(name), got?.files?.length ? { origin: got.origin, at: got.at, n: got.files.length, url: got.url, source: got.source } : null);
    }
    // 등록된 요금제는 요금제 화면을 모두 가져야 한다 — 줄에 없는 서비스도 화면이 있는지 본다(그림은 읽지 않는다). 못 읽으면 없다고 하지 않는다.
    const seen = new Set(onLines.map(serviceKey));
    const lacking = [];
    for (const s of servicesOf(catalog())) {
      if (seen.has(serviceKey(s.service))) continue;
      const has = await Promise.resolve().then(() => (shots.has ? shots.has(s.service) : shots.get(s.service).then((x) => !!x?.files?.length))).catch(() => true);
      if (!has) lacking.push(s.service);
    }
    if (run !== shotRun || work() !== w) return;
    unshot = lacking;
    const slot = box.querySelector('[data-shots]');
    if (slot) slot.innerHTML = shotsHtml(w);
  }

  function rateHtml(list, rate) {
    const foreign = foreignOf(list);
    if (!foreign.length) return '';
    return `<div class="gm-subs-rate"><label><span>환율</span><input data-sub="rate" inputmode="decimal" value="${escapeHtml(rate != null ? rate.toLocaleString('ko-KR') : '')}" placeholder="예) 1,450" autocomplete="off" /></label>`
      + `<span>원/${escapeHtml(foreign.join('·'))}</span><small data-fx role="status">${fxHtml(list, rate)}</small></div>`;
  }

  /** 환율을 찾을 화폐 — 외화가 하나일 때만(환율 칸이 하나라 달러와 유로를 함께 찾아 넣을 수 없다). */
  const fxCurrency = (list) => { const f = fx ? foreignOf(list) : []; return f.length === 1 ? f[0] : ''; };

  /** 환율 칸 아래의 말 — 어느 날 어디의 고시 환율인지, 적힌 것이 오늘 환율과 다르면 바꾸는 단추. */
  function fxHtml(list, rate) {
    const cur = fxCurrency(list);
    if (!cur) return '외화 요금을 원화로 셈할 때 곱합니다 — 결제일 환율에 따라 달라집니다';
    const info = fxInfo.get(cur);
    if (!info || info.busy) return '오늘 환율을 찾는 중입니다…';
    if (info.fail) return '오늘 환율을 찾지 못했습니다 — 환율을 확인해 주세요 <button type="button" class="ghost small" data-act="fx-retry">다시 찾기</button>';
    const from = [info.date, info.source].filter(Boolean).map(escapeHtml).join(' ');
    if (rate === info.rate) return `${from} 고시 환율 — 결제일 환율에 따라 달라집니다`;
    return `오늘 환율 <b>${escapeHtml(info.rate.toLocaleString('ko-KR'))}원</b> (${from} 고시) <button type="button" class="ghost small" data-act="fx-use">오늘 환율로</button>`;
  }

  function paintFx() {
    const w = work();
    const node = w && box.querySelector('[data-fx]');
    if (node) node.innerHTML = fxHtml(lines(w), numOf(w.draft.fxRate));
  }

  /** 환율이 비었으면 찾은 오늘 환율을, 못 찾았으면 마지막에 적은 환율을 넣는다. 적힌 환율과 적는 중인 칸은 건드리지 않는다. */
  function fillRate(w, cur) {
    const info = fxInfo.get(cur);
    const rate = info?.rate || (info?.fail ? book.rate : null);
    const node = box.querySelector('[data-sub="rate"]');
    if (!(rate > 0) || numOf(w.draft.fxRate) != null || node?.value.trim()) return;
    putRate(w, rate);
  }

  function putRate(w, rate) {
    commit(w, raw(w), { fxRate: rate });
    const node = box.querySelector('[data-sub="rate"]');
    if (node) node.value = rate.toLocaleString('ko-KR');
    refresh(w);
  }

  async function lookRate(cur) {
    fxInfo.set(cur, { busy: true });
    paintFx();
    try {
      const got = await fx(cur);
      if (!(got?.rate > 0)) throw new Error('환율 없음');
      fxInfo.set(cur, { rate: got.rate, date: got.date || '', source: got.source || '', at: Date.now() });
    } catch {
      fxInfo.set(cur, { fail: true, at: Date.now() });
    }
    // 찾는 사이 다른 초안으로 옮겼거나 외화 줄을 지웠으면 넣지 않는다.
    const w = work();
    if (!w || fxCurrency(lines(w)) !== cur) return;
    fillRate(w, cur);
    paintFx();
  }

  /** 외화 줄이 있으면 오늘 환율을 알아 둔다 — 그릴 때마다 부르고, 찾은 것이 있으면 다시 찾지 않는다. */
  function ensureRate(w) {
    const cur = fxCurrency(lines(w));
    if (!cur) return;
    const info = fxInfo.get(cur);
    if (info?.busy) return;
    if (info && Date.now() - info.at < (info.fail ? FX_RETRY_MS : FX_KEEP_MS)) fillRate(w, cur);
    else lookRate(cur);
  }

  /** 다시 그린다 — 줄 수·고르는 값이 바뀔 때. 쓰던 칸(줄·키)에 초점을 돌려준다. */
  function paint() {
    const w = work();
    box.classList.toggle('hidden', !w);
    if (!w) {
      box.innerHTML = '';
      return;
    }
    const active = box.contains(document.activeElement) ? document.activeElement : null;
    const at = active ? { i: active.closest('[data-i]')?.dataset.i, k: active.dataset.k, sub: active.dataset.sub } : null;
    const list = lines(w);
    const rate = numOf(w.draft.fxRate);
    const isOpen = open ?? (list.length > 0 || (Array.isArray(w.readPlans) && w.readPlans.length > 0));
    const closed = foldsOf(w);
    box.innerHTML = `<details class="gm-subs-fold"${isOpen ? ' open' : ''}>`
      + `<summary><span class="gm-subs-title">구독</span><span class="gm-subs-hint">서비스사·플랜·기간·사용자·직급으로 셈하기</span><b class="gm-subs-total" data-total>${escapeHtml(totalText(list, rate))}</b></summary>`
      + `<div class="gm-subs-body">${bookHtml()}${readHtml(w)}${fetchHtml()}<div data-shots>${shotsHtml(w)}</div><div data-rate>${rateHtml(list, rate)}</div>`
      + `<ol class="gm-subs-list">${list.map((l, i) => lineHtml({ ...l, custom: raw(w)[i]?.custom }, i, rate, !!closed[i], list.length >= MAX_LINES)).join('')}</ol>`
      + `<p class="gm-subs-sums" data-sums>${sumsHtml(list, rate)}</p>`
      + `<button type="button" class="ghost small gm-subs-add" data-act="sub-add"${list.length >= MAX_LINES ? ' disabled' : ''} title="다른 서비스·플랜의 줄을 더합니다 — 같은 요금제에 사용자를 더하려면 그 줄의 '사용자'">＋ 구독 줄</button>`
      + `<datalist id="gmSubPeople">${Object.keys(book.people).map((n) => `<option value="${escapeHtml(n)}"></option>`).join('')}</datalist>`
      + `<datalist id="gmSubRanks">${rankHints.map((r) => `<option value="${escapeHtml(r)}"></option>`).join('')}</datalist></div></details>`;
    if (at) {
      const node = at.sub ? box.querySelector(`[data-sub="${at.sub}"]`) : box.querySelector(`[data-i="${at.i}"] [data-k="${at.k}"]`);
      node?.focus();
    }
    refreshShots();
    ensureRate(w);
  }

  /**
   * 요금제를 가져온다 — 글의 갈래대로 조사(서비스 이름)·찍기(주소)·읽기(파일 경로)하고, 얻은 요금은 요금표에 더하고 화면은 그 서비스의 요금제 화면으로 둔다.
   * line 이 있으면(줄의 요금 조사) 그 줄을, 없으면 서비스를 아직 고르지 않은 첫 줄을 얻은 서비스의 첫 플랜으로 채운다.
   */
  async function fetchPlans(text, { line = null } = {}) {
    const w = work();
    const q = String(text ?? '').trim();
    if (!source || !w || fetching.busy) return;
    const kind = source.kindOf(q);
    if (!kind) { say('서비스 이름이나 요금제 주소·파일 경로를 적어 주세요', 'error'); return; }
    fetching = { busy: true, text: '', tone: '' };
    paint();
    let done = '';
    try {
      // 사이트 접근 권한은 누른 이 자리에서 — 조사가 끝난 뒤에는 브라우저가 물어 주지 않는다.
      if (kind !== 'path' && source.allow && !(await source.allow())) throw new Error('웹페이지를 찍으려면 사이트 접근 권한이 필요합니다 — 다시 누르고 허용해 주세요.');
      let plans = [];
      let files = [];
      let url = '';
      let from = '';
      const notes = [];
      if (kind === 'name') {
        if (!source.research) throw new Error('요금 조사는 로컬 Claude CLI 연결이 있어야 합니다 — 요금제 주소나 파일 경로를 주면 그것을 읽습니다.');
        say(`${q} 의 요금제를 조사하는 중입니다… (1~3분)`);
        const got = await source.research(q);
        plans = plansOf((got?.plans || []).map((p) => ({ ...p, service: got.service || q, provider: got.provider || '' })));
        if (got?.note) notes.push(got.note);
        if (!plans.length) throw new Error(`${q} 의 요금을 찾지 못했습니다${got?.note ? ` — ${got.note}` : ''}`);
        url = String(got.url || '');
        from = '조사';
        if (url && source.capture) {
          say(`${plans[0].service} 의 요금제 화면을 찍는 중입니다…`);
          try {
            files = (await source.capture(url)).files || [];
          } catch (e) {
            notes.push(`요금제 화면은 찍지 못했습니다(${e.message}) — 주소나 캡처 파일을 주면 첨부합니다`);
          }
        }
      } else {
        let pageText = '';
        if (kind === 'url') {
          say('요금제 화면을 찍는 중입니다…');
          const cap = await source.capture(q);
          files = cap.files || [];
          pageText = cap.text || '';
          url = cap.url || q;
          from = '웹페이지';
        } else {
          say('파일을 읽는 중입니다…');
          files = [await source.local(q)];
          from = '파일';
        }
        files = files.filter((x) => shotType(x));
        if (!files.length) throw new Error('그림·PDF 만 읽습니다.');
        say('요금을 읽는 중입니다…');
        plans = plansOf(await source.read(files, pageText));
        if (!plans.length) throw new Error('요금을 읽지 못했습니다 — 요금제(플랜 이름과 요금)가 보이는 화면인지 확인해 주세요.');
      }
      if (work() !== w) return;
      const found = servicesOf(plans);
      book = normalizeSubBook({ ...book, plans: mergePlans(catalog(), plans), source: `${from} · ${found.map((x) => x.service).join('·')}`.slice(0, 80), at: today() });
      keep();
      if (shots && files.length) for (const x of found) await shots.put(x.service, { files, url, source: from, at: today() });
      // 채울 줄 — 조사를 누른 줄, 없으면 서비스를 아직 고르지 않은 첫 줄. 얻은 서비스의 첫 플랜으로(플랜은 바로 옆에서 바꾼다).
      const list = raw(w);
      const target = line != null && list[line] ? line : list.findIndex((x) => !String(x?.service || '').trim() && !String(x?.plan || '').trim());
      const next = target >= 0 ? list.map((x, n) => (n === target ? priced({ ...x, custom: '' }, plans[0]) : x)) : list;
      open = true;
      ask = '';
      commit(w, next, rateFor(w, next));
      onShots(w);
      done = [`요금표에 ${plans.length}건을 더했습니다 — ${found.map((x) => x.service).join('·')}`, files.length ? `요금제 화면 ${files.length}장을 받아 두었습니다` : '', ...notes].filter(Boolean).join(' · ');
      fetching = { busy: false, text: done, tone: '' };
    } catch (e) {
      fetching = { busy: false, text: e?.message || String(e), tone: 'error' };
    } finally {
      if (fetching.busy) fetching = { busy: false, text: '', tone: '' };
      paint();
    }
  }

  /** 금액 글만 고친다 — 글 칸을 치는 동안(다시 그리면 초점을 잃는다). */
  function refresh(w) {
    const list = lines(w);
    const rate = numOf(w.draft.fxRate);
    box.querySelectorAll('[data-i]').forEach((li) => {
      const l = list[+li.dataset.i];
      const node = li.querySelector('[data-amount]');
      if (l && node) node.innerHTML = amountHtml(l, rate);
      const head = li.querySelector('[data-head]');
      if (l && head) head.innerHTML = headHtml(l, rate);
    });
    const sums = box.querySelector('[data-sums]');
    if (sums) sums.innerHTML = sumsHtml(list, rate);
    const total = box.querySelector('[data-total]');
    if (total) total.textContent = totalText(list, rate);
    // 환율 칸은 외화 줄이 생기거나 없어질 때만 다시 그린다(쓰는 중인 칸을 건드리지 않는다).
    const slot = box.querySelector('[data-rate]');
    if (slot && !!slot.firstElementChild !== foreignOf(list).length > 0) slot.innerHTML = rateHtml(list, rate);
    else paintFx();
  }

  /**
   * 사용자 이름의 직급을 찾아 넣는다 — 적어 둔 적이 없는 사람이고 직급 칸이 비었을 때(deps.ranks — e-Class 인명). 후보가 하나면 직급 칸에 넣고 다음을 위해 남기며,
   * 여럿이면 직급 칸의 추천 목록으로 보인다. 찾는 사이 사용자를 바꿨거나 직급을 적었으면 건드리지 않는다. 못 찾으면(로그인 풀림 …) 그대로 둔다.
   */
  async function fillRank(w, i, name) {
    const got = await Promise.resolve().then(() => ranks(name)).catch(() => []);
    const cur = subLinesOf([raw(w)[i]])[0];
    if (work() !== w || !cur || cur.user !== name || cur.rank || !Array.isArray(got) || !got.length) return;
    if (got.length > 1) {
      rankHints = got.slice(0, 8);
      const list = box.querySelector('#gmSubRanks');
      if (list) list.innerHTML = rankHints.map((r) => `<option value="${escapeHtml(r)}"></option>`).join('');
      return;
    }
    commit(w, raw(w).map((x, n) => (n === i ? { ...x, rank: got[0] } : x)));
    book = normalizeSubBook({ ...book, people: { ...book.people, [name]: got[0] } });
    keep();
    const node = box.querySelector(`[data-i="${i}"] [data-k="rank"]`);
    if (node && !node.value.trim()) node.value = got[0];
    refresh(w);
  }

  /**
   * 새 줄의 사용자 기본값 — e-Class 에 로그인한 나(패널이 건넨 me)와 적어 둔 직급(2026-12-26 사용자 지정: "기본 eclass 로그인한 사용자 넣고,, 직급은 자동 조회 되지?").
   * 직급을 적어 둔 적이 없으면 줄을 세운 뒤 mineRank 가 e-Class 인명에서 찾아 넣는다.
   */
  const myself = () => { const user = String(me() || '').trim(); return { user, rank: book.people[user] || '' }; };
  /** 내 이름으로 세운 줄(i)의 직급이 비었으면 찾아 넣는다 — 이름을 손으로 적었을 때와 같은 길(fillRank). */
  const mineRank = (w, i) => { const l = subLinesOf([raw(w)[i]])[0]; if (ranks && l?.user && !l.rank) fillRank(w, i, l.user); };

  /** 요금표의 줄에서 요금을 베낀다. */
  const priced = (l, p) => ({ ...l, service: p.service, provider: p.provider, plan: p.plan, price: p.price, currency: p.currency, cycle: p.cycle, vat: p.vat });

  /** 외화 줄이 처음 생겼는데 환율이 비었으면 마지막에 적은 환율을 넣는다. 오늘 환율을 찾는 길이 있으면 그쪽(ensureRate)이 넣는다 — 못 찾았을 때만 마지막 환율이다. */
  const rateFor = (w, list) => (numOf(w.draft.fxRate) == null && book.rate && foreignOf(list).length && !fxCurrency(list) ? { fxRate: book.rate } : {});

  function onInput(e) {
    const node = e.target instanceof Element ? e.target : null;
    const w = work();
    if (!node || !w) return;
    if (node.dataset.sub === 'ask') { ask = node.value; return; }
    if (node.dataset.sub === 'rate') {
      const rate = numOf(node.value);
      w.draft = { ...w.draft, fxRate: rate > 0 ? rate : null };
      if (rate > 0) book = { ...book, rate };
      onChange(w);
      refresh(w);
      return;
    }
    const li = node.closest('[data-i]');
    const k = node.dataset.k;
    if (!li || !k || node.tagName === 'SELECT') return;
    const i = +li.dataset.i;
    // 시작월은 그 달 1일로 둔다(기간 글은 월까지만 적힌다 — src/gmsubscribe.js periodText).
    const value = k === 'months' || k === 'seats' || k === 'price' ? numOf(node.value) : k === 'start' ? (/^\d{4}-\d{2}$/.test(node.value) ? `${node.value}-01` : '') : node.value;
    const patch = { [k]: value };
    if (k === 'user') {
      // 직급은 사람을 따라간다 — 줄이 내 이름·내 직급으로 서므로, 사용자를 다른 사람으로 고치면 앞사람의 것으로 알던 직급은 비우고 그 사람의 직급을 다시 넣는다
      // (적어 둔 것은 바로, 없으면 칸을 떠날 때 e-Class 인명에서 — onChangeEvent). 사용자 없이 손으로 먼저 적은 직급은 둔다.
      const was = subLinesOf([raw(w)[i]])[0];
      const name = String(value).trim();
      const stale = !!was?.rank && !!was.user && was.user !== name && book.people[was.user] === was.rank;
      if (stale || !was?.rank) {
        const rank = book.people[name] || '';
        if (stale || rank) {
          patch.rank = rank;
          const rankNode = li.querySelector('[data-k="rank"]');
          if (rankNode) rankNode.value = rank;
        }
      }
    }
    const list = raw(w).map((x, n) => (n === i ? { ...x, ...patch } : x));
    commit(w, list);
    refresh(w);
  }

  function onChangeEvent(e) {
    const node = e.target instanceof Element ? e.target : null;
    const w = work();
    if (!node || !w) return;
    if (node.dataset.sub === 'ask') return;
    if (node.dataset.sub === 'rate') {
      // 쉼표를 넣어 다시 보이고, 마지막 환율로 남긴다.
      const rate = numOf(node.value);
      if (rate > 0) node.value = rate.toLocaleString('ko-KR');
      keep();
      return;
    }
    const li = node.closest('[data-i]');
    const k = node.dataset.k;
    if (!li || !k) return;
    const i = +li.dataset.i;
    const cur = raw(w)[i] || {};
    if (node.tagName !== 'SELECT') {
      // 사용자 이름을 적으면 지난번 직급을 넣고, 이름과 직급이 다 있으면 다음을 위해 남긴다.
      const l = subLinesOf([cur])[0];
      if (k === 'user' && l.user && !l.rank && book.people[l.user]) {
        commit(w, raw(w).map((x, n) => (n === i ? { ...x, rank: book.people[l.user] } : x)));
        const rank = li.querySelector('[data-k="rank"]');
        if (rank && document.activeElement !== rank) rank.value = book.people[l.user];
        refresh(w);
      } else if ((k === 'user' || k === 'rank') && l.user && l.rank && book.people[l.user] !== l.rank) {
        book = normalizeSubBook({ ...book, people: { ...book.people, [l.user]: l.rank } });
        keep();
      } else if (k === 'user' && l.user && !l.rank && ranks) fillRank(w, i, l.user);
      return;
    }
    const plans = catalog();
    let next = { ...cur };
    if (k === 'servicePick') {
      if (node.value === CUSTOM) next = { ...cur, custom: 'service', service: '', provider: '', plan: '' };
      else {
        // 서비스사를 고르면 그 서비스의 첫 플랜으로 — 플랜은 바로 옆에서 바꾼다.
        const first = plans.find((p) => sameText(p.service, node.value));
        next = first ? priced({ ...cur, custom: '' }, first) : { ...cur, custom: '', service: '', provider: '', plan: '', price: null };
      }
    } else if (k === 'planPick') {
      const [plan, cycle] = node.value.split('\u0001');
      const p = plans.find((x) => sameText(x.service, cur.service) && samePlan(x, { service: cur.service, plan, cycle }));
      // 직접 입력 — 요금표에 없는 플랜 이름을 적는다(요금은 쓰던 것을 두고 고친다).
      next = p ? priced({ ...cur, custom: '' }, p) : node.value === CUSTOM ? { ...cur, custom: 'plan', plan: plans.some((x) => samePlan(x, cur)) ? '' : cur.plan }
        : { ...cur, custom: '', plan: '', price: null };
    } else if (k === 'cycle') {
      // 결제 주기를 바꾸면 요금표에 그 주기의 요금이 있을 때 그것으로(Pro 월 ↔ 연).
      const p = plans.find((x) => samePlan(x, { ...cur, cycle: node.value }));
      next = p ? priced(cur, p) : { ...cur, cycle: node.value };
    } else next = { ...cur, [k]: node.value };
    const list = raw(w).map((x, n) => (n === i ? next : x));
    commit(w, list, rateFor(w, list));
    paint();
  }

  function onClick(e) {
    const btn = e.target instanceof Element ? e.target.closest('[data-act]') : null;
    const w = work();
    if (!btn || !w) return;
    const act = btn.dataset.act;
    const list = raw(w);
    // 줄 머리(summary) 안의 단추는 줄을 접거나 펴지 않는다.
    if (btn.closest('summary')) e.preventDefault();
    /** 새 줄이 설 자리를 펴 두고, 셈이 끝난 다른 줄은 접는다 — 여러 종·여러 사람을 넣어도 한눈에 보이게. */
    const foldOthers = (at) => {
      const closed = foldsOf(w);
      const rate = numOf(w.draft.fxRate);
      const now = lines(w);
      while (closed.length < now.length) closed.push(false);
      now.forEach((l, n) => { if (computed(l, rate)) closed[n] = true; });
      closed.splice(at, 0, false);
    };
    if (act === 'sub-add') {
      if (list.length >= MAX_LINES) return;
      // 다른 종 — 서비스사를 비운 새 줄. 앞 줄의 기간·시작월만 잇는다(같은 요금제에 사람을 더하는 것은 그 줄의 '사용자'). 사용자는 어느 줄이든 내 이름으로 시작한다.
      const prev = list.length ? subLinesOf([list.at(-1)])[0] : null;
      const line = newLine(null, { ...(prev ? { months: prev.months || 12, start: prev.start } : {}), ...myself() });
      open = true;
      foldOthers(list.length);
      commit(w, [...list, line]);
      paint();
      box.querySelector(`[data-i="${list.length}"] select, [data-i="${list.length}"] input`)?.focus();
      mineRank(w, list.length);
    } else if (act === 'sub-user') {
      const i = +btn.closest('[data-i]').dataset.i;
      if (list.length >= MAX_LINES || !list[i]) return;
      // 같은 요금제에 사용자를 더한다 — 그 줄의 플랜·요금·기간·시작월을 잇고 사용자·직급·인원만 비운 줄을 바로 아래에.
      const line = { ...newLine(list[i], { user: '', rank: '', seats: null }), custom: list[i].custom };
      foldOthers(i + 1);
      commit(w, [...list.slice(0, i + 1), line, ...list.slice(i + 1)]);
      paint();
      box.querySelector(`[data-i="${i + 1}"] [data-k="user"]`)?.focus();
    } else if (act === 'sub-del') {
      const i = +btn.closest('[data-i]').dataset.i;
      foldsOf(w).splice(i, 1);
      commit(w, list.filter((_, n) => n !== i));
      paint();
    } else if (act === 'sub-replace' || act === 'sub-merge') {
      const got = Array.isArray(w.readPlans) ? w.readPlans : [];
      if (!got.length) return;
      const source = String(w.source?.label || w.source?.summary || '읽은 문서').slice(0, 80);
      book = normalizeSubBook({ ...book, plans: act === 'sub-replace' ? got : mergePlans(catalog(), got), source, at: today() });
      keep();
      // 읽힌 문서(사용자가 넣은 요금제 캡처·견적서)는 그 서비스들의 요금제 화면으로도 남긴다 — 다음 구독 품의에 저절로 첨부된다("사용자가 주던가").
      const given = (w.files || []).filter((x) => !x.sub && !x.original && shotType(x));
      if (shots && given.length) Promise.all(servicesOf(got).map((x) => shots.put(x.service, { files: given, source: '읽은 문서', at: today() }))).then(() => refreshShots()).catch(() => {});
      w.readPlans = [];
      open = true;
      onChange(w);
      paint();
    } else if (act === 'sub-default') {
      book = normalizeSubBook({ ...book, plans: [], source: '', at: '' });
      keep();
      paint();
    } else if (act === 'fx-use') {
      const info = fxInfo.get(fxCurrency(lines(w)));
      if (info?.rate) putRate(w, info.rate);
    } else if (act === 'fx-retry') {
      const cur = fxCurrency(lines(w));
      if (cur && !fxInfo.get(cur)?.busy) lookRate(cur);
    } else if (act === 'sub-fetch') {
      fetchPlans(ask);
    } else if (act === 'sub-research') {
      const i = +btn.closest('[data-i]').dataset.i;
      fetchPlans(subLinesOf([list[i]])[0]?.service, { line: i });
    } else if (act === 'shot-drop') {
      Promise.resolve().then(() => shots?.remove(btn.dataset.service)).then(() => { shotInfo.delete(serviceKey(btn.dataset.service)); onShots(w); return refreshShots(); });
    }
  }

  box.addEventListener('input', onInput);
  box.addEventListener('change', onChangeEvent);
  box.addEventListener('click', onClick);
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target instanceof Element && e.target.dataset.sub === 'ask' && !e.isComposing) { e.preventDefault(); fetchPlans(ask); }
  });
  box.addEventListener('toggle', (e) => {
    const node = e.target instanceof Element ? e.target : null;
    // 다시 그리기 전의 줄이 뒤늦게 알리는 것은 버린다(자리가 달라졌을 수 있다).
    if (!node || !box.contains(node)) return;
    if (node.matches('details.gm-subs-fold')) open = node.open;
    else if (node.matches('details.gm-sub-fold')) {
      const w = work();
      const li = node.closest('[data-i]');
      if (w && li) foldsOf(w)[+li.dataset.i] = !node.open;
    }
  }, true);

  return {
    paint, load, fetchPlans,
    /** 구독 품의로 시작한다 — 칸을 펴고 줄이 없으면 첫 줄을 세운다. */
    start() {
      const w = work();
      if (!w) return;
      open = true;
      const fresh = !raw(w).length;
      if (fresh) commit(w, [newLine(null, myself())]);
      paint();
      box.querySelector('[data-i="0"] select')?.focus();
      if (fresh) mineRank(w, 0);
    },
    /** 칸만 편다 — 줄은 세우지 않는다(견적서로 읽은 품목이 있는 초안: 첫 줄을 세우면 품목 표가 구독 줄을 따라가 읽은 품목이 지워진다). */
    open() {
      if (!work()) return;
      open = true;
      paint();
      box.querySelector('[data-act="sub-add"]')?.focus();
    },
    /** 에이전트(채팅)에 보일 요금표 한 줄 — 말로 시킨 구독 줄을 이 요금으로 적게 한다. 구독 줄만 고치면 품목 표·합계는 패널이 다시 셈한다. */
    hint() {
      const rates = [...fxInfo].filter(([, x]) => x.rate).map(([cur, x]) => `1 ${cur} = ${x.rate.toLocaleString('ko-KR')}원(${[x.date, x.source].filter(Boolean).join(' ')} 고시)`).join(' · ');
      const plans = catalog().map((p) => `${[p.provider, planName(p)].filter(Boolean).join(' ')} ${priceText(p)}${p.vat ? `(${VAT_SHORT[p.vat] === '포함' ? '부가세 포함' : '부가세 별도'})` : ''}`).join(' · ');
      return `구독 요금표: ${plans} — 구독을 넣거나 고칠 때는 구독 줄(subs — 줄마다 service·provider·plan·price·currency·cycle·vat 는 요금표대로, months·start·seats·user·rank 는 말한 대로. start 는 시작하는 달의 1일 YYYY-MM-01)과 환율(fxRate)만 고칩니다. 서비스·플랜이 여럿이거나 사용자가 여럿이면 플랜 × 사용자마다 한 줄입니다. 품목 표·합계·품목 요지·구매처는 화면이 구독 줄로 다시 셈합니다.`
        + ' 요금표에 없는 서비스·플랜의 요금은 지어내지 않습니다 — 그 줄에는 service(와 말한 plan)만 적고 price 는 비워 두며, 구독 칸 그 줄의 `요금 조사`(또는 가져오기 칸에 서비스 이름·요금제 주소·파일 경로)가 공식 요금과 요금제 화면을 가져온다고 reply 에 알립니다.'
        + (fx ? ` 환율(fxRate)은 화면이 오늘 고시 환율을 찾아 넣으니 말한 환율이 있을 때만 고치고 지어내지 않습니다.${rates ? ` 오늘 환율: ${rates}.` : ''}` : '');
    },
    /** 지금의 구독 장부(요금표·환율·사용자 직급) — 검사가 본다. */
    book: () => book,
  };
}
