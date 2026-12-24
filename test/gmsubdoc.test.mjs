// 구독 품의의 공문 — 2026-12-24 사용자 지정 세 가지를 패널째 본다: "달러 환율은 에이전트가 찾아서 입력하고, 과제 정보는 접어주고" ·
// "견적서랑 강의내용은 필요없고, 그냥 따라 온거 같아 그리고 사양 아니고 사용자 , 수량아니고 사용기간 … 기간, 사용금액으로 나눠줘야 하고 반영이 안되었네".
// 그때의 초안대로 — 강의 페이지를 읽혀 견적서·강의 내용이 든 구매 초안에 Claude Pro 연간 구독 줄을 적고, {{#구독}} 이 생기기 전에 등록한 내 양식을 고른 채 — 세운다.
// 환율 조회(src/fxrate.js)는 흉내 — 네트워크에 묻지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createGongmunPanel } from '../gongmunpanel.js';
import { createShotStore } from '../src/gmsubshots.js';
import { fetchRate, roundRate, FX_SOURCES } from '../src/fxrate.js';
import { DEFAULT_PLANS, hasSubs } from '../src/gmsubscribe.js';
import { DEFAULT_TEMPLATES, blankDraft, compose, subscribeAuto } from '../src/gongmun.js';

const html = readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const png = (s) => `data:image/png;base64,${Buffer.from(s).toString('base64')}`;
const PRO_YEAR = DEFAULT_PLANS.find((p) => p.plan === 'Pro' && p.cycle === 'year');
const LINE = { ...PRO_YEAR, months: 12, start: '2027-01-01', user: '백재하', rank: '수석' };
/** {{#구독}} 이 생기기 전의 기본 틀 — 들여쓰기가 한 단계 얕다. 이것을 복사해 등록한 내 양식이 남아 있다. */
const OLD_BODY = DEFAULT_TEMPLATES.purchase.body.replace(/\{\{#구독\}\}[\s\S]*?\{\{\/구독\}\}\n/, '').replace(/^ {4}(?=\s*(?:\{차례\}|\{세부차례\}|\(\{번호\}\)|- ))/gm, '');
const OLD_TPL = { purchase: { pick: 't2', list: [{ id: 't2', name: '내 양식 2', form: 'KR_EA_Research_Task', title: '{품목요지} 구매 품의', body: OLD_BODY }] } };

async function open(t, { draft = {}, work = {}, templates = OLD_TPL, fxRate = async () => ({ rate: 1339, date: '2026-12-23', source: '유럽중앙은행' }) } = {}) {
  const made = subscribeAuto({ ...blankDraft('purchase', { me: '김거화' }), subs: [LINE], use: 'AI 개발 도구 역량 강화', reason: '과제에 필요함', ...draft }).draft;
  const store = {
    gongmunKind: 'purchase', gongmunView: { tab: 'draft', evidenceOpen: true, workspaceOpen: true }, gongmunTemplates: templates,
    gongmunProjects: [{ name: '갑판 크레인 기술개발', alias: '크레인', code: 'RS-2026-1', period: '2026.07.01 ~ 2029.12.31', lead: '백재하', content: '연구 내용' }],
    gongmunDraft: { purchase: {
      draft: { ...made, attach: [{ label: '견적서', files: ['강의_1.png'] }, { label: '강의 내용', files: ['강의_2.png'] }] },
      parts: [{ file: '강의_1.png', kind: 'quote' }, { file: '강의_2.png', kind: 'content' }],
      source: { label: '주문 화면' }, project: '갑판 크레인 기술개발', title: null, body: null, touched: [], notes: [], ...work,
    } },
  };
  const files = new Map([['purchase', { kind: 'purchase', files: ['강의_1.png', '강의_2.png'].map((name) => ({ name, type: 'image/png', size: 3, dataUrl: png(name) })) }]]);
  const filesBackend = { get: async (k) => structuredClone(files.get(k)), set: async (k, v) => { files.set(k, structuredClone(v)); }, delete: async (k) => { files.delete(k); } };
  const { window } = new JSDOM(html);
  const names = ['chrome', 'window', 'document', 'Element', 'HTMLElement'];
  const before = new Map(names.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  t.after(async () => {
    await sleep(450);   // 초안 저장(늦춘 쓰기)이 끝난 뒤에 창을 거둔다
    window.close();
    for (const [k, d] of before) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k];
  });
  const local = { get: async () => structuredClone(store), set: async (o) => { Object.assign(store, structuredClone(o)); } };
  Object.assign(globalThis, { window, document: window.document, Element: window.Element, HTMLElement: window.HTMLElement, chrome: { storage: { local, onChanged: { addListener() {} } } } });
  const log = [];
  const asked = [];
  const panel = createGongmunPanel({
    $: (id) => window.document.getElementById(id), filesBackend, ai: () => ({}), me: () => '김거화', logEvent: (...a) => log.push(a.join(' ')),
    escapeHtml: (s) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    subShots: createShotStore({ backend: { get: async () => null, set: async () => {}, delete: async () => {} }, load: async (p) => ({ type: 'image/png', size: 3, dataUrl: png(p) }) }),
    fxRate: async (c) => { asked.push(c); return fxRate(c); },
  });
  panel.wire();
  await panel.show();
  await sleep(60);
  const $ = (sel) => window.document.querySelector(sel);
  const type = (sel, v) => { const n = $(sel); n.value = v; for (const e of ['input', 'change']) n.dispatchEvent(new window.Event(e, { bubbles: true })); };
  const click = async (sel) => { $(sel).click(); await sleep(60); };
  return { $, type, click, store, log, asked, body: () => $('#gmBody').value };
}

test('예전에 등록한 내 양식이어도 구독 줄은 구독 플랜·사용자·사용 기간·구매 금액으로 적히고, 첨부는 구독 요금제뿐이다', async (t) => {
  assert.ok(!OLD_BODY.includes('{{#구독}}') && /^\{차례\}\. 구매 내역$/m.test(OLD_BODY) && /^ {8}- 사양/m.test(OLD_BODY), '옛 틀');
  const { body, $ } = await open(t);
  assert.match(body(), new RegExp(['나\\. 구매 내역', ' {4}\\(1\\) 구독 플랜 : Claude Pro 연간 구독', ' {8}- 사용자 : 백재하 수석', ' {8}- 사용 기간 : 2027\\. 1\\. ~ 2027\\. 12\\. \\(12개월\\)',
    ' {8}- 구매 금액 : 294,580원\\(연 \\$220, 합계 \\$220 · 환율 1,339원/USD\\)', '다\\. 구매금액 : 294,580원 \\(VAT 포함\\)', '라\\. 구매처 : Anthropic 웹페이지'].join('\\n')));
  assert.doesNotMatch(body(), /구매품|사양|수량/);
  assert.match(body(), /※ 첨 부\n {4}1\. 구독 요금제\(플랜\) 1부\. {2}끝\.$/);
  assert.match($('#gmSource').textContent, /첨부 · 구독 요금제\(플랜\).*읽은 문서 2개는 첨부하지 않습니다/);
});

test('읽은 내용 탭에서 첨부하기를 누르면 읽은 문서도 들고, 빼기를 누르면 다시 빠진다', async (t) => {
  const { body, click, store } = await open(t);
  await click('[data-subdocs="on"]');
  assert.match(body(), /1\. 견적서 1부\.\n {4}2\. 강의 내용 1부\.\n {4}3\. 구독 요금제\(플랜\) 1부\. {2}끝\.$/);
  await sleep(450);
  assert.equal(store.gongmunDraft.purchase.subDocs, true, '고른 것은 초안에 남는다');
  await click('[data-subdocs="off"]');
  assert.match(body(), /※ 첨 부\n {4}1\. 구독 요금제\(플랜\) 1부\. {2}끝\.$/);
});

test('구독 줄을 다 지우면 보통 구매로 돌아와 읽은 문서를 첨부한다', async (t) => {
  const { click, $, store } = await open(t);
  await click('#gmSubs [data-act="sub-del"]');
  await sleep(450);
  assert.deepEqual(store.gongmunDraft.purchase.draft.attach.map((a) => a.label), ['견적서', '강의 내용']);
  assert.equal($('[data-subdocs]'), null);
});

test('환율이 비었으면 오늘 환율을 찾아 넣고 고시한 날과 곳을 적는다 — 한 번만 묻는다', async (t) => {
  const { $, type, asked, store, log } = await open(t);
  assert.equal($('#gmSubs [data-sub="rate"]').value, '1,339');
  assert.match($('#gmSubs [data-fx]').textContent, /^2026-12-23 유럽중앙은행 고시 환율/);
  assert.match($('#gmSubs [data-total]').textContent, /294,580원/);
  assert.ok(log.some((l) => /환율 조회 · 1 USD = 1,339원/.test(l)));
  // 고친 환율은 그대로 두고, 오늘 환율로 되돌리는 단추를 보인다.
  type('#gmSubs [data-sub="rate"]', '1400');
  assert.match($('#gmSubs [data-total]').textContent, /308,000원/);
  assert.match($('#gmSubs [data-fx]').textContent, /오늘 환율 1,339원.*오늘 환율로/);
  $('#gmSubs [data-act="fx-use"]').click();
  assert.equal($('#gmSubs [data-sub="rate"]').value, '1,339');
  await sleep(450);
  assert.equal(store.gongmunDraft.purchase.draft.fxRate, 1339);
  assert.deepEqual(asked, ['USD']);
});

test('이미 적힌 환율은 바꾸지 않는다', async (t) => {
  const { $ } = await open(t, { draft: { fxRate: 1450 } });
  assert.equal($('#gmSubs [data-sub="rate"]').value, '1,450');
  assert.match($('#gmSubs [data-fx]').textContent, /오늘 환율 1,339원/);
});

test('환율을 찾지 못하면 비워 두고 알린다 — 다시 찾기로 다시 묻는다', async (t) => {
  let down = true;
  const { $, click } = await open(t, { fxRate: async () => { if (down) throw new Error('offline'); return { rate: 1340, date: '2026-12-24', source: 'x' }; } });
  assert.equal($('#gmSubs [data-sub="rate"]').value, '');
  assert.match($('#gmSubs [data-fx]').textContent, /찾지 못했습니다/);
  down = false;
  await click('#gmSubs [data-act="fx-retry"]');
  assert.equal($('#gmSubs [data-sub="rate"]').value, '1,340');
});

test('과제 기본 내용은 접혀 있고 접힌 줄에 이름과 단추가 있다 — 펴 두면 다시 그려도 펴져 있다', async (t) => {
  const { $, type } = await open(t);
  const fold = () => $('#gmProjInfo details');
  assert.equal(fold().open, false);
  assert.match(fold().querySelector('summary').textContent, /과제 기본 내용.*크레인.*고치기/);
  assert.equal(fold().querySelector('summary .gm-miss'), null, '빠진 것이 없으면 적지 않는다');
  assert.match(fold().querySelector('.gm-proj-bits').textContent, /번호 RS-2026-1.*책임자 백재하/);
  fold().open = true;
  await sleep(20);
  type('#gmSubs [data-i="0"] [data-k="rank"]', '책임');
  assert.equal(fold().open, true);
});

test('기본 양식의 구독 품의와 구독이 아닌 구매의 본문은 전과 같다', () => {
  const sub = subscribeAuto({ ...blankDraft('purchase'), subs: [LINE], fxRate: 1400 }).draft;
  assert.match(compose('purchase', sub).body, / {8}\(1\) 구독 플랜 : Claude Pro 연간 구독\n {12}- 사용자 : 백재하 수석/);
  const plain = { ...blankDraft('purchase'), items: [{ name: '모니터', spec: 'WQHD', qty: 2, unit: '대', amount: 1000 }] };
  assert.match(compose('purchase', plain, {}, { title: '', form: '', body: OLD_BODY }).body, / {4}\(1\) 구매품 : 모니터\n {8}- 사양 : WQHD\n {8}- 수량 : 2대/);
  assert.equal(compose('purchase', sub, {}, { title: '', form: '', body: '{합계}' }).body, '308,000원', '품목 묶음도 없는 틀은 그대로');
  assert.deepEqual([hasSubs([LINE]), hasSubs([{ months: 12, user: '홍길동' }]), hasSubs(null)], [true, false, false]);
});

test('환율 조회 — 첫 곳이 답하지 않으면 다음 곳, 화폐 코드만 보내고, 원 단위로 다듬는다', async () => {
  const urls = [];
  const ok = (body) => ({ ok: true, status: 200, json: async () => body });
  const first = await fetchRate('usd', { fetchImpl: async (url, init) => { urls.push([url, init.credentials]); return ok({ date: '2026-12-23', rates: { KRW: 1338.7 } }); } });
  assert.deepEqual(first, { rate: 1339, date: '2026-12-23', source: '유럽중앙은행' });
  assert.deepEqual(urls, [['https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW', 'omit']]);
  const second = await fetchRate('USD', { fetchImpl: async (url) => (url.includes('frankfurter') ? { ok: false, status: 503 } : ok({ time_last_update_unix: 1798070551, rates: { KRW: 1338.187 } })) });
  assert.deepEqual(second, { rate: 1338, date: '2026-12-24', source: 'ExchangeRate-API' });
  await assert.rejects(fetchRate('USD', { fetchImpl: async () => ok({ rates: {} }) }), /찾지 못했습니다/);
  await assert.rejects(fetchRate('KRW'), /화폐/);
  assert.equal(FX_SOURCES.length, 2);
  assert.equal(roundRate(8.9412), 8.94);
});
