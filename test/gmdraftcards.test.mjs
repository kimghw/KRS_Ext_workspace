// 공문 탭의 초안 카드(자문 밖의 갈래 — gmdraftcards.js · gongmunpanel.js). 2026-12-24 사용자 지정: "내가 구매를 작성하다가 … 교육으로 갔으면 구매는 그대로 두고 이제 교육을
// 작성할 수 있게 해야 하는데 아직 내용은 구매에 머물러 있는거 같음. 작성하던 내용도 '정리' 삭제/취소? … 구매구독이라면 이것도 카드를 두고 2개 이상 동시에 만들수도 있으면 좋겠어".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createGongmunPanel } from '../gongmunpanel.js';
import { blankDraft } from '../src/gongmun.js';

const html = readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const png = (letter) => `data:image/png;base64,${btoa(letter)}`;

function fixture(t, { kind = 'purchase', draft = {} } = {}) {
  const store = {
    gongmunKind: kind,
    gongmunDraft: {
      purchase: { draft: { ...blankDraft('purchase'), gist: '노트북', vendor: '가게', total: '1200000', attach: [{ label: '견적서', files: ['견적서.png'] }] }, source: { label: '견적서 · 가게' }, project: '' },
      ...draft,
    },
  };
  const files = new Map([['purchase', { kind: 'purchase', files: [{ name: '견적서.png', type: 'image/png', size: 1, dataUrl: png('A') }], cut: null }]]);
  const filesBackend = {
    get: async (k) => structuredClone(files.get(k)),
    set: async (k, v) => files.set(k, structuredClone(v)),
    delete: async (k) => files.delete(k),
  };
  const local = { get: async () => structuredClone(store), set: async (obj) => Object.assign(store, structuredClone(obj)) };
  const globals = ['chrome', 'window', 'document', 'Element', 'HTMLElement'];
  const before = new Map(globals.map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  t.after(() => {
    for (const [k, desc] of before) if (desc) Object.defineProperty(globalThis, k, desc); else delete globalThis[k];
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const save = async () => { t.mock.timers.tick(500); await settle(); await settle(); };

  async function open(compareTab = '') {
    const { window } = new JSDOM(html, { url: 'https://panel.test/sidepanel.html' });
    t.after(() => window.close());
    const { document, Element, HTMLElement } = window;
    const listeners = [];
    const onChanged = { addListener(fn) { listeners.push(fn); } };
    const use = () => Object.assign(globalThis, { window, document, Element, HTMLElement, chrome: { storage: { local, onChanged } } });
    use();
    const $ = (selector) => document.querySelector(selector);
    const panel = createGongmunPanel({
      $: (id) => document.getElementById(id), filesBackend, compareTab, ai: () => ({}), logEvent() {}, subShots: { get: async () => null, has: async () => true },
      escapeHtml: (s) => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    });
    panel.wire();
    await panel.show();
    const click = async (sel) => { use(); $(sel).click(); await settle(); await settle(); };
    const input = (sel, val) => {
      use();
      const el = $(sel);
      el.value = val;
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const cards = () => [...document.querySelectorAll('#gmDraftCards .gm-dc-item')].map((li) => ({
      title: li.querySelector('strong').textContent, meta: li.querySelector('small')?.textContent || '', active: li.classList.contains('active'),
      key: li.querySelector('[data-dc="pick"]').dataset.key,
    }));
    const remote = (draft) => { use(); listeners.forEach((fn) => fn(structuredClone({ gongmunDraft: { newValue: draft } }), 'local')); };
    return { $, click, input, cards, remote, state: panel.state, window };
  }
  return { open, save, files, store };
}

test('초안 카드 — 쓰던 초안을 카드로 두고 새 초안을 쓰며, 카드를 눌러 오가고, 삭제는 두 번 눌러 그 초안과 읽은 파일을 지운다', async (t) => {
  const { open, save, files, store } = fixture(t);
  const p = await open();

  assert.deepEqual(p.cards().map((c) => [c.title, c.active]), [['노트북', true]], '쓰던 초안이 카드 한 장으로 선다');
  assert.match(p.cards()[0].meta, /1,200,000원/);
  assert.ok(p.$('#gmKinds [data-kind="purchase"]').classList.contains('has-draft'), '갈래 단추에 쓰고 있는 초안의 점');
  assert.ok(!p.$('#gmKinds [data-kind="edu"]').classList.contains('has-draft'));

  // ＋ 새 초안 — 쓰던 것은 카드로, 넣는 곳이 다시 선다.
  await p.click('#gmDraftCards [data-dc="add"]');
  assert.ok(p.$('#gmWorkspace').classList.contains('hidden'));
  assert.ok(!p.$('#gmManual').hidden);
  assert.deepEqual(p.cards().map((c) => [c.title, c.active]), [['노트북', false]]);
  assert.ok(p.$('#gmDraftCards [data-dc="add"]').disabled, '새 초안을 시작하려는 참에는 다시 누르지 못한다');
  await save();
  assert.equal(store.gongmunDraft.purchase, undefined);
  assert.equal(store.gongmunDraft.parked.purchase[0].draft.gist, '노트북');
  assert.equal(files.get('purchase').files.length, 1, '카드로 둔 초안의 읽은 파일은 그대로다');

  // 문서 없이 쓰기 → 두 번째 카드. 칸을 적으면 카드 글이 따라간다.
  await p.click('#gmManual');
  assert.ok(!p.$('#gmWorkspace').classList.contains('hidden'));
  p.input('#gongmun [data-key="gist"]', '모니터');
  assert.deepEqual(p.cards().map((c) => [c.title, c.active]), [['노트북', false], ['모니터', true]]);
  await save();
  const second = store.gongmunDraft.purchase;
  assert.match(second.fid, /^purchase:/, '갈래 이름 자리가 차 있으면 새 자리를 받는다');
  assert.equal(second.draft.gist, '모니터');
  assert.equal(store.gongmunDraft.parked.purchase.length, 1);

  // 앞 카드로 — 읽은 파일을 그때 읽고, 화면의 칸이 그 초안의 것이 된다.
  await p.click('#gmDraftCards [data-dc="pick"][data-key="purchase"]');
  assert.equal(p.$('#gongmun [data-key="gist"]').value, '노트북');
  assert.equal(p.state.work.purchase.files.length, 1);
  assert.deepEqual(p.cards().map((c) => [c.title, c.active]), [['노트북', true], ['모니터', false]], '오가도 카드 자리는 바뀌지 않는다');
  await save();
  assert.equal(store.gongmunDraft.purchase.draft.gist, '노트북');
  assert.equal(store.gongmunDraft.parked.purchase[0].draft.gist, '모니터');

  // 삭제 — 한 번 눌러서는 지우지 않는다.
  const del = `#gmDraftCards [data-dc="del"][data-key="purchase"]`;
  await p.click(del);
  assert.equal(p.$(del).textContent, '한 번 더');
  assert.equal(p.cards().length, 2);
  await p.click(del);
  assert.deepEqual(p.cards().map((c) => [c.title, c.active]), [['모니터', true]], '고르고 있던 것을 지우면 남은 카드로 간다');
  assert.equal(p.$('#gongmun [data-key="gist"]').value, '모니터');
  await save();
  assert.equal(files.has('purchase'), false, '지운 초안의 읽은 파일도 지운다');
  assert.equal(store.gongmunDraft.purchase.draft.gist, '모니터');
  assert.equal(store.gongmunDraft.parked, undefined);

  // 마지막 카드까지 지우면 넣는 곳만 남고 점도 꺼진다.
  const last = `#gmDraftCards [data-dc="del"][data-key="${second.fid}"]`;
  await p.click(last);
  await p.click(last);
  assert.ok(p.$('#gmDraftCards').hidden);
  assert.ok(p.$('#gmWorkspace').classList.contains('hidden'));
  assert.ok(!p.$('#gmKinds [data-kind="purchase"]').classList.contains('has-draft'));
  await save();
  assert.equal(store.gongmunDraft.purchase, undefined);
});

test('합계를 모르는 구매 초안 — 한도 알림은 띄우지 않고 남은 것에만 합계가 선다(2026-12-24 "구지 이걸 넣을 필요가 없을거 같은데")', async (t) => {
  const { open } = fixture(t, { draft: { purchase: { draft: { ...blankDraft('purchase'), gist: '구독' }, source: { label: '직접 입력' }, project: '' } } });
  const p = await open();
  assert.ok(p.$('#gmLimit').classList.contains('hidden'));
  assert.match(p.$('#gmNeed').textContent, /합계/);
  assert.ok(p.$('#gmViewDoc').disabled, '공문은 합계를 알아야 선다');
  p.input('#gongmun [data-key="total"]', '12,000,000');
  assert.ok(!p.$('#gmLimit').classList.contains('hidden'), '1,000만원을 넘으면 알린다');
  p.input('#gongmun [data-key="total"]', '1,200,000');
  assert.ok(p.$('#gmLimit').classList.contains('hidden'));
  assert.ok(!p.$('#gmViewDoc').disabled);
});

test('외화 견적서로 세운 구매 — 합계 칸에 원 금액을 적으면 공문 탭이 열리고, 고쳐 달라던 알림도 바뀐다', async (t) => {
  const { open, save, store } = fixture(t, { draft: { purchase: {
    draft: { ...blankDraft('purchase'), gist: '노트북', vendor: '가게', total: 1200, currency: 'USD' }, source: { label: '견적서 · 가게' }, notes: ['USD 문서입니다 — 합계를 원화로 고쳐 주세요'], project: '' } } });
  const p = await open();
  assert.ok(p.$('#gmViewDoc').disabled, '외화 합계로는 한도를 가리지 못한다');
  assert.match(p.$('#gmSource').textContent, /합계를 원화로 고쳐 주세요/);
  p.input('#gongmun [data-key="total"]', '1,740,000');
  assert.ok(!p.$('#gmViewDoc').disabled, '시키는 대로 고치면 열린다');
  assert.match(p.$('#gmSource').textContent, /USD 문서입니다 — 금액 칸에 적은 값을 원화로 봅니다/);
  await save();
  assert.equal(store.gongmunDraft.purchase.draft.currency, 'KRW');
  p.input('#gongmun [data-key="total"]', '');
  assert.ok(p.$('#gmViewDoc').disabled, '비우면 다시 모르는 것이다');
});

test('너무 긴 칸이 있어 막히면 그 칸의 이름으로 말하고, 단추는 그 칸이 있는 탭을 연다', async (t) => {
  const { open } = fixture(t, { draft: { purchase: { draft: { ...blankDraft('purchase'), gist: '노트북', vendor: '가'.repeat(240), total: 1_200_000 }, source: { label: '직접 입력' }, project: '' } } });
  const p = await open();
  await p.click('#gmViewDoc');
  await p.click('#gmWrite');
  for (let i = 0; i < 20 && !p.$('#gmWriteState .jump'); i++) await settle();
  assert.match(p.$('#gmWriteState').textContent, /구매처 칸이 200자를 넘습니다\(240자\)/);
  assert.doesNotMatch(p.$('#gmWriteState').textContent, /draft\./);
  const go = p.$('#gmWriteState .jump[data-jump="input:draft"]');
  assert.equal(go.textContent, '구매처 고치기 →');
  go.click();
  assert.equal(p.$('#gmViewRead').getAttribute('aria-selected'), 'true', '구매처는 읽은 내용 탭에 있다');
  assert.equal(p.window.document.activeElement, p.$('#gongmun [data-key="vendor"]'));
});

test('갈래를 바꾸면 앞 갈래의 알림이 남지 않고, 돌아오면 쓰던 초안이 그대로다', async (t) => {
  // 한도를 넘은 구매 초안 — 한도 알림이 선다.
  const { open } = fixture(t, { draft: { purchase: { draft: { ...blankDraft('purchase'), gist: '구독', total: 12_000_000 }, source: { label: '직접 입력' }, project: '' } } });
  const p = await open();
  assert.ok(!p.$('#gmLimit').classList.contains('hidden'), '구매 — 1,000만원을 넘어 한도 알림');

  await p.click('#gmKinds [data-kind="edu"]');
  assert.ok(p.$('#gmLimit').classList.contains('hidden'), '교육에는 구매의 한도 알림이 남지 않는다');
  assert.ok(p.$('#gmWorkspace').classList.contains('hidden'));
  assert.ok(p.$('#gmDraftCards').hidden, '교육에는 초안 카드가 없다');
  assert.ok(p.$('#gmKinds [data-kind="purchase"]').classList.contains('has-draft'), '구매에 쓰던 것이 남아 있음이 단추에 보인다');

  await p.click('#gmManual');
  p.input('#gongmun [data-key="course"]', '안전 교육');
  assert.deepEqual(p.cards().map((c) => c.title), ['안전 교육']);

  await p.click('#gmKinds [data-kind="purchase"]');
  assert.equal(p.$('#gongmun [data-key="gist"]').value, '구독');
  assert.deepEqual(p.cards().map((c) => c.title), ['구독']);
  assert.ok(p.$('#gmKinds [data-kind="edu"]').classList.contains('has-draft'));
});

test('비교작성 탭 — 초안이 없는 갈래로 가도 문서 없이 쓰기로 바로 쓰고, 다른 창의 초안 카드를 따라간다', async (t) => {
  const { open, save, store } = fixture(t);
  const tab = await open('purchase');
  await tab.click('#gmKinds [data-kind="edu"]');
  assert.match(tab.$('#gmStatus').textContent, /문서 없이 쓰기로 여기서 바로 쓰거나/);
  assert.ok(!tab.$('#gmManual').hidden);
  assert.equal(tab.window.document.title, '공문 비교작성 — 교육');
  assert.equal(tab.window.location.search, '?compare=edu');
  await tab.click('#gmManual');
  assert.ok(!tab.$('#gmWorkspace').classList.contains('hidden'));
  assert.equal(tab.$('#gmStatus').textContent, '');
  await save();
  assert.ok(store.gongmunDraft.edu?.draft, '비교작성 탭에서 시작한 교육 초안이 남는다');
  assert.equal(store.gongmunDraft.purchase.draft.gist, '노트북', '구매 초안은 그대로다');

  // 자문 카드는 사이드패널에서 만든다.
  await tab.click('#gmKinds [data-kind="consult"]');
  assert.ok(tab.$('#gmManual').hidden);
  assert.match(tab.$('#gmStatus').textContent, /자문 카드는 사이드패널의 공문 탭에서 만듭니다/);

  // 다른 창이 구매 초안 카드를 하나 더 만들어 그것을 골랐다 — 여기서도 그 카드가 고른 것이 되고 앞의 것은 카드로 남는다.
  await tab.click('#gmKinds [data-kind="purchase"]');
  tab.remote({
    by: 'other', lastProject: '',
    purchase: { fid: 'purchase:zz', no: 2, draft: { ...blankDraft('purchase'), gist: '모니터' }, source: { label: '직접 입력' }, project: '' },
    parked: { purchase: [store.gongmunDraft.purchase] },
    edu: store.gongmunDraft.edu,
  });
  await settle();
  assert.deepEqual(tab.cards().map((c) => [c.title, c.active]), [['노트북', false], ['모니터', true]]);
  assert.equal(tab.$('#gongmun [data-key="gist"]').value, '모니터');
});
