// 공문 탭 구매 갈래의 구독 칸(작성 내용 탭 — sidepanel.html 의 gmSubs). 2026-12-23 사용자 지정: "구매에 구독을 넣고 구매 공문 작성할 수 있도록 …
// 서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산 … 'LLM 서비스 구독 플랜.pdf' 여기있는 서비스를 기본으로 … 담에 새로운 견적서 넣으면
// 그걸로 대체 할 수도 있게".
//
// 줄마다 서비스사·플랜(요금표에서 고르거나 직접 적는다)·기간·시작일·인원·사용자·직급과 요금(요금·화폐·결제 주기·부가세 — 요금표에서 베껴 오고 고칠 수 있다)을 적으면
// 줄의 금액과 합계를 셈해 보이고, 초안의 구독 줄(draft.subs)·환율(draft.fxRate)을 고친 뒤 onChange 를 부른다 — 패널이 품목 표·합계·품목 요지·구매처를 다시 셈한다
// (src/gongmun.js subscribeAuto). 셈은 src/gmsubscribe.js 다.
// 요금표는 기본(레시피 purchase/purpose.yaml 의 subscription — 사용자가 준 PDF)이고, 문서를 읽혀 얻은 요금(작업의 readPlans)으로 바꾸거나 더하면 브라우저 저장소
// (SUB_BOOK_KEY)에 남는다. 마지막에 적은 환율과 사용자 → 직급도 거기 남아 다음 줄에 저절로 든다. 어디에도 보내지 않는다.

import {
  SUB_BOOK_KEY, CURRENCIES, CYCLES, VATS, CYCLE_LABEL, MAX_LINES, DEFAULT_SOURCE,
  normalizeSubBook, catalogOf, servicesOf, mergePlans, lineOf, subLinesOf, newLine, lineCost, sumSubs, foreignOf, numOf, priceText, planName, samePlan,
} from './src/gmsubscribe.js';

const CUSTOM = '__custom';
const VAT_SHORT = { '': '모름', included: '포함', excluded: '별도' };
const won = (n) => `${Math.round(n).toLocaleString('ko-KR')}원`;
const sameText = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/**
 * @param {{box: HTMLElement, escapeHtml: (s: string) => string, work: () => object|null, me?: () => string, today?: () => string,
 *   onChange: (w: object) => void, storage?: {get: Function, set: Function}}} deps
 *   work 는 지금의 구매 작업(초안이 든 것 — 구매 갈래가 아니거나 초안이 없으면 null), onChange 는 구독 줄·환율을 고친 뒤 부른다.
 */
export function createSubBox({ box, escapeHtml, work, me = () => '', today = () => '', onChange, storage = null }) {
  /** 저장소 — 따로 주지 않으면 확장의 것(부를 때 본다 — 검사는 패널을 만든 뒤에 갈아 끼우기도 한다). */
  const store = () => storage || globalThis.chrome?.storage?.local;
  let book = normalizeSubBook(null);
  /** 접힘 — null 이면 줄이 있을 때 편다(처음), 사용자가 접거나 펴면 그대로. */
  let open = null;

  const lines = (w) => subLinesOf(w?.draft?.subs);
  const raw = (w) => (Array.isArray(w?.draft?.subs) ? w.draft.subs : []);
  /** 줄을 꼴에 맞추되 화면만의 표시(custom — 직접 입력: 'service' 서비스사부터 · 'plan' 플랜만)는 둔다. 기록에는 들지 않는다(레시피 subs 의 키가 아니다). */
  const tidy = (x) => ({ ...lineOf(x), ...(x?.custom ? { custom: x.custom } : {}) });
  const catalog = () => catalogOf(book);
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

  /** 줄의 금액 글 — 셈했으면 금액과 "단가 × 횟수", 못 셈했으면 까닭. */
  function amountHtml(l, rate) {
    const c = lineCost(l, rate);
    if (c.amount == null) return `<span class="gm-miss">${escapeHtml(planName(l) ? c.why : '서비스사·플랜을 고르세요')}</span>`;
    return `<b>${escapeHtml(won(c.amount))}</b> <small>${escapeHtml(`${won(c.unitPrice)} × ${c.units}${c.unit}${c.seats > 1 ? ` (${c.seats}명)` : ''}`)}${c.warn ? ` · ${escapeHtml(c.warn)}` : ''}</small>`;
  }

  function lineHtml(l, i, rate) {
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
    return `<li class="gm-sub" data-i="${i}">`
      + `<div class="gm-sub-row">${field('서비스사', serviceSel)}${customService ? '' : field('플랜 종류', planSel, 'wide')}</div>${names}`
      + `<div class="gm-sub-row">${field('기간(개월)', input('months', l.months ?? '', { mode: 'numeric', ph: '12' }), 'narrow')}`
      + `${field('시작일', input('start', l.start, { type: 'date' }))}${field('인원', input('seats', l.seats ?? '', { mode: 'numeric', ph: '1' }), 'narrow')}</div>`
      + `<div class="gm-sub-row">${field('사용자', input('user', l.user, { ph: '이름', list: 'gmSubPeople' }))}${field('직급', input('rank', l.rank, { ph: '예) 책임연구원' }))}</div>`
      + `<div class="gm-sub-row gm-sub-price">${field('요금', input('price', l.price != null ? l.price.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '', { mode: 'decimal', ph: '요금' }))}`
      + `${field('화폐', `<select data-k="currency">${CURRENCIES.map((c) => option(c, c, (l.currency || 'KRW') === c)).join('')}</select>`, 'narrow')}`
      + `${field('결제', `<select data-k="cycle">${CYCLES.map((c) => option(c, CYCLE_LABEL[c] || c, (l.cycle || 'month') === c)).join('')}</select>`, 'narrow')}`
      + `${field('부가세', `<select data-k="vat">${['', ...VATS].map((v) => option(v, VAT_SHORT[v] || v, l.vat === v)).join('')}</select>`, 'narrow')}</div>`
      + `<div class="gm-sub-foot"><span class="gm-sub-amount" data-amount>${amountHtml(l, rate)}</span>`
      + `<button type="button" class="ghost small" data-act="sub-del" aria-label="구독 ${i + 1}번째 줄 지우기">삭제</button></div></li>`;
  }

  const totalText = (list, rate) => {
    if (!list.length) return '';
    const { total } = sumSubs(list, rate);
    return total != null ? `합계 ${won(total)}` : '셈하지 못한 줄이 있습니다';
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

  function rateHtml(list, rate) {
    const foreign = foreignOf(list);
    if (!foreign.length) return '';
    return `<label class="gm-subs-rate"><span>환율</span><input data-sub="rate" inputmode="decimal" value="${escapeHtml(rate != null ? rate.toLocaleString('ko-KR') : '')}" placeholder="예) 1,450" autocomplete="off" />`
      + `<span>원/${escapeHtml(foreign.join('·'))}</span><small>외화 요금을 원화로 셈할 때 곱합니다 — 결제일 환율에 따라 달라집니다</small></label>`;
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
    box.innerHTML = `<details class="gm-subs-fold"${isOpen ? ' open' : ''}>`
      + `<summary><span class="gm-subs-title">구독</span><span class="gm-subs-hint">서비스사·플랜·기간·사용자·직급으로 셈하기</span><b class="gm-subs-total" data-total>${escapeHtml(totalText(list, rate))}</b></summary>`
      + `<div class="gm-subs-body">${bookHtml()}${readHtml(w)}<div data-rate>${rateHtml(list, rate)}</div>`
      + `<ol class="gm-subs-list">${list.map((l, i) => lineHtml({ ...l, custom: raw(w)[i]?.custom }, i, rate)).join('')}</ol>`
      + `<button type="button" class="ghost small gm-subs-add" data-act="sub-add"${list.length >= MAX_LINES ? ' disabled' : ''}>＋ 구독 줄</button>`
      + `<datalist id="gmSubPeople">${Object.keys(book.people).map((n) => `<option value="${escapeHtml(n)}"></option>`).join('')}</datalist></div></details>`;
    if (at) {
      const node = at.sub ? box.querySelector(`[data-sub="${at.sub}"]`) : box.querySelector(`[data-i="${at.i}"] [data-k="${at.k}"]`);
      node?.focus();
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
    });
    const total = box.querySelector('[data-total]');
    if (total) total.textContent = totalText(list, rate);
    // 환율 칸은 외화 줄이 생기거나 없어질 때만 다시 그린다(쓰는 중인 칸을 건드리지 않는다).
    const slot = box.querySelector('[data-rate]');
    if (slot && !!slot.firstElementChild !== foreignOf(list).length > 0) slot.innerHTML = rateHtml(list, rate);
  }

  /** 요금표의 줄에서 요금을 베낀다. */
  const priced = (l, p) => ({ ...l, service: p.service, provider: p.provider, plan: p.plan, price: p.price, currency: p.currency, cycle: p.cycle, vat: p.vat });

  /** 외화 줄이 처음 생겼는데 환율이 비었으면 마지막에 적은 환율을 넣는다. */
  const rateFor = (w, list) => (numOf(w.draft.fxRate) == null && book.rate && foreignOf(list).length ? { fxRate: book.rate } : {});

  function onInput(e) {
    const node = e.target instanceof Element ? e.target : null;
    const w = work();
    if (!node || !w) return;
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
    const list = raw(w).map((x, n) => (n === i ? { ...x, [k]: k === 'months' || k === 'seats' || k === 'price' ? numOf(node.value) : node.value } : x));
    commit(w, list);
    refresh(w);
  }

  function onChangeEvent(e) {
    const node = e.target instanceof Element ? e.target : null;
    const w = work();
    if (!node || !w) return;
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
      }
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
    if (act === 'sub-add') {
      if (list.length >= MAX_LINES) return;
      // 앞 줄의 플랜·기간·시작일을 잇는다(같은 플랜을 다른 사람에게) — 첫 줄은 내 이름으로.
      const prev = list.at(-1);
      const user = prev ? '' : String(me() || '').trim();
      const line = prev ? { ...newLine(prev, { user: '', rank: '', seats: null }), custom: prev.custom } : newLine(null, { user, rank: book.people[user] || '' });
      open = true;
      commit(w, [...list, line]);
      paint();
      box.querySelector(`[data-i="${list.length}"] select, [data-i="${list.length}"] input`)?.focus();
    } else if (act === 'sub-del') {
      const i = +btn.closest('[data-i]').dataset.i;
      commit(w, list.filter((_, n) => n !== i));
      paint();
    } else if (act === 'sub-replace' || act === 'sub-merge') {
      const got = Array.isArray(w.readPlans) ? w.readPlans : [];
      if (!got.length) return;
      const source = String(w.source?.label || w.source?.summary || '읽은 문서').slice(0, 80);
      book = normalizeSubBook({ ...book, plans: act === 'sub-replace' ? got : mergePlans(catalog(), got), source, at: today() });
      keep();
      w.readPlans = [];
      open = true;
      onChange(w);
      paint();
    } else if (act === 'sub-default') {
      book = normalizeSubBook({ ...book, plans: [], source: '', at: '' });
      keep();
      paint();
    }
  }

  box.addEventListener('input', onInput);
  box.addEventListener('change', onChangeEvent);
  box.addEventListener('click', onClick);
  box.addEventListener('toggle', (e) => { if (e.target instanceof Element && e.target.matches('details.gm-subs-fold')) open = e.target.open; }, true);

  return {
    paint, load,
    /** 구독 품의로 시작한다 — 칸을 펴고 줄이 없으면 첫 줄을 세운다. */
    start() {
      const w = work();
      if (!w) return;
      open = true;
      if (!raw(w).length) {
        const user = String(me() || '').trim();
        commit(w, [newLine(null, { user, rank: book.people[user] || '' })]);
      }
      paint();
      box.querySelector('[data-i="0"] select')?.focus();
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
      const plans = catalog().map((p) => `${[p.provider, planName(p)].filter(Boolean).join(' ')} ${priceText(p)}${p.vat ? `(${VAT_SHORT[p.vat] === '포함' ? '부가세 포함' : '부가세 별도'})` : ''}`).join(' · ');
      return `구독 요금표: ${plans} — 구독을 넣거나 고칠 때는 구독 줄(subs — 줄마다 service·provider·plan·price·currency·cycle·vat 는 요금표대로, months·start·seats·user·rank 는 말한 대로)과 환율(fxRate)만 고칩니다. 품목 표·합계·품목 요지·구매처는 화면이 구독 줄로 다시 셈합니다.`;
    },
    /** 지금의 구독 장부(요금표·환율·사용자 직급) — 검사가 본다. */
    book: () => book,
  };
}
