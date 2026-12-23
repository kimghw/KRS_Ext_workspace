// rerp/ 폴더(kr_ext_rerp 에서 옮긴 코드)가 원본과 같게 도는지 — kr_ext_rerp tests/plan-sync.test.js 를 ESM 으로 옮긴 검사(plansync 의 병합 규칙 — flatten/unflatten · merge(ts · 묘비 · 원격 없음 · 같음) · gcTomb · delSlice/putBack)에
// R&D 탭이 쓰는 plan.js(월간 구독·금액)와 erp.js(흉내 fetch — _JSON_ 이중 인코딩·EUC-KR·GWM0001 로그인 판정·비목별 잔액·본예산 대체·미청구 합산·SSO)를 보탰다.
// 2026-12-24 원본 3534659 를 옮기며 kr_ext_rerp tests/plan-auto(인건비·간접비 자동 줄·비목별 YAML·이월금) · rnd-api-cancel(취소쌍·마이너스·3개월) · rnd-api-down(404·5xx) 가운데 옮긴 코드에 닿는 것을 더했다
// (collect · keepOnDown · 패널 전체 그리기는 옮기지 않아 fetchCards · call · budgetTable 로 본다. 과제번호·이름·카드번호는 지어낸 것으로 바꿨다).
// 원노트·MCP(onenote.js · mcp.js · plussync.js) 검사는 2026-10-18 원본이 걷어 내어(사용자 "mcp 없이 … 브라우저 토큰으로") 같이 지웠다 — 그 자리의 SharePoint 폴더 저장소·문서·차례·배선 검사는 test/rerp-share.test.mjs.
// 어디에도 보내지 않는다. 복사본이 원본과 어긋났는지는 `node tools/rerp.mjs check` 가 본다.
import assert from 'node:assert/strict';

import S from '../rerp/plansync.js';
import KRX_PLAN from '../rerp/plan.js';
import F from '../rerp/fmt.js';
import { budgetTable } from '../rerp/planui.js';
import ERP, { settingsOf, withPending, execRate, trunc } from '../rerp/erp.js';
import * as YAML from '../vendor/yaml/index.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };

console.log('plansync — kr_ext_rerp tests/plan-sync.test.js 그대로');
t('flatten/unflatten 왕복 · 과제 하나만', () => {
  const plans = { P1: { '10|연구활동비': [{ id: 'a', name: 'x', qty: 2, unit: 10, amt: 20, ts: 5 }], '10|장비비': [{ id: 'b', name: 'y', qty: 1, unit: 3, amt: 3, ts: 6, sub: { date: '2026-09-02' }, by: '홍' }] }, P2: { K: [{ id: 'c', name: 'z', qty: 1, unit: 1, amt: 1, ts: 1 }] } };
  const items = S.flatten(plans);
  assert.strictEqual(items.length, 3);
  assert.deepStrictEqual(S.unflatten(items), plans);
  assert.deepStrictEqual(S.flatten(plans, 'P2').map((e) => e.id), ['c']);
  assert.deepStrictEqual(S.unflatten([{ id: 'x' }, null, { id: 'y', prj: 'P', key: '' }]), {}, 'prj·key 없는 항목은 버림');
});
t('merge: ts 큰 쪽이 이김, 같으면 로컬', () => {
  const L = { items: [{ id: 'a', prj: 'P', key: 'K', name: 'local', qty: 1, unit: 1, amt: 1, ts: 10 }, { id: 'b', prj: 'P', key: 'K', name: 'same-local', qty: 1, unit: 1, amt: 1, ts: 5 }], del: {} };
  const R = { items: [{ id: 'a', prj: 'P', key: 'K', name: 'remote', qty: 1, unit: 1, amt: 1, ts: 20 }, { id: 'b', prj: 'P', key: 'K', name: 'same-remote', qty: 1, unit: 1, amt: 1, ts: 5 }], del: {} };
  const m = S.merge(L, R, 1000);
  const by = Object.fromEntries(m.items.map((e) => [e.id, e.name]));
  assert.strictEqual(by.a, 'remote');
  assert.strictEqual(by.b, 'same-local');
  assert.strictEqual(m.localChanged, true);
  assert.strictEqual(m.remoteChanged, true);
});
t('merge: 묘비(숫자·객체)가 항목보다 새로우면 삭제, 항목이 더 새로우면 묘비 폐기', () => {
  const L = { items: [{ id: 'a', prj: 'P', key: 'K', name: 'a', qty: 1, unit: 1, amt: 1, ts: 10 }, { id: 'b', prj: 'P', key: 'K', name: 'b', qty: 1, unit: 1, amt: 1, ts: 50 }], del: { c: { ts: 30, prj: 'P' } } };
  const R = { items: [{ id: 'c', prj: 'P', key: 'K', name: 'c', qty: 1, unit: 1, amt: 1, ts: 20 }], del: { a: 20, b: 40 } };
  const m = S.merge(L, R, 1000);
  assert.deepStrictEqual(m.items.map((e) => e.id).sort(), ['b']);
  assert.deepStrictEqual(m.del, { a: 20, c: 30 });
});
t('merge: 원격 없음(파일 없음) → remoteChanged, 로컬 그대로 · 같으면 아무것도 안 바뀜 · 구독·작성자 보존', () => {
  const items = [{ id: 'a', prj: 'P', key: 'K', name: 'a', qty: 1, unit: 1, amt: 1, ts: 10, sub: { date: '2026-09-02' }, by: '김거화' }];
  const m = S.merge({ items, del: { z: 999 } }, null, 1000);
  assert.strictEqual(m.localChanged, false); assert.strictEqual(m.remoteChanged, true); assert.strictEqual(m.items.length, 1);
  assert.deepStrictEqual(m.items[0].sub, { date: '2026-09-02' }); assert.strictEqual(m.items[0].by, '김거화');
  const m2 = S.merge({ items, del: {} }, { items: items.map((e) => Object.assign({}, e)), del: {} }, 1000);
  assert.strictEqual(m2.localChanged, false); assert.strictEqual(m2.remoteChanged, false);
  const m3 = S.merge({ items: [], del: {} }, { items: [], del: {} }, 1000);
  assert.deepStrictEqual([m3.items, m3.del, m3.localChanged, m3.remoteChanged], [[], {}, false, false], '둘 다 비어도 같음');
});
t('gcTomb: 90일 지난 묘비 버림 (객체 값도)', () => {
  const now = 100 * 24 * 3600 * 1000;
  assert.deepStrictEqual(S.gcTomb({ old: 1, fresh: now - 1000, obj: { ts: now - 5, prj: 'P' } }, now), { fresh: now - 1000, obj: now - 5 });
});
t('delSlice: 그 과제 묘비(prj 없는 옛 숫자 포함)만 숫자 맵으로 · putBack: 그 과제 몫만 바꾸고 다른 과제는 그대로', () => {
  const del = { a: { ts: 10, prj: 'P1' }, b: { ts: 20, prj: 'P2' }, c: 30 };
  assert.deepStrictEqual(S.delSlice(del, 'P1'), { a: 10, c: 30 });
  assert.deepStrictEqual(S.delSlice(del, 'P2'), { b: 20, c: 30 });
  const local = { plans: { P1: { K: [{ id: 'a', name: 'old', qty: 1, unit: 1, amt: 1, ts: 1 }] }, P2: { K: [{ id: 'p2', name: 'p2', qty: 1, unit: 1, amt: 1, ts: 1 }] } }, del };
  const back = S.putBack(local, 'P1', [{ id: 'n', prj: 'P1', key: 'K2', name: 'new', qty: 2, unit: 5, amt: 10, ts: 100 }], { a: 10, z: 50 });
  assert.deepStrictEqual(Object.keys(back.plans).sort(), ['P1', 'P2']);
  assert.deepStrictEqual(back.plans.P1, { K2: [{ id: 'n', name: 'new', qty: 2, unit: 5, amt: 10, ts: 100 }] });
  assert.deepStrictEqual(back.plans.P2, local.plans.P2, '다른 과제는 그대로');
  assert.deepStrictEqual(back.del, { a: { ts: 10, prj: 'P1' }, b: { ts: 20, prj: 'P2' }, z: { ts: 50, prj: 'P1' } }, 'P1 몫(prj 없는 c 포함)은 새 묘비로 바뀌고 P2 는 그대로');
  const gone = S.putBack(local, 'P1', [], {});
  assert.ok(!('P1' in gone.plans), '항목이 모두 없어지면 과제 키도 사라짐');
});

console.log('plan — 월간 구독·금액 · 백그라운드로 보내는 길(api.send)');
t('월간 구독: 오늘(2026-10-11)부터 올해 12월까지 남은 결제 횟수 — 짧은 달은 말일, 내년 시작은 0회', () => {
  const was = KRX_PLAN._now;
  KRX_PLAN._now = () => new Date(2026, 9, 11);
  try {
    // 결제일이 2일이면 10월 2일은 이미 지나 11·12월 두 번, 11일이면 오늘 포함 세 번, 10일이면 두 번
    assert.deepEqual([KRX_PLAN.subRemaining('2026-09-02').qty, KRX_PLAN.subRemaining('2026-10-11').qty, KRX_PLAN.subRemaining('2026-10-10').qty, KRX_PLAN.subRemaining('2027-01-05').qty, KRX_PLAN.subRemaining('2025-01-31').qty], [2, 3, 2, 0, 3]);
    assert.equal(KRX_PLAN.subRemaining('2025-01-31').dates.map((d) => d.getDate()).join(','), '31,30,31');
    const e = { id: 'x', name: 'azure', qty: 9, unit: 100, amt: 900, sub: { date: '2026-09-02' } };
    assert.equal(KRX_PLAN.qtyOf(e), 2, '저장값이 아니라 다시 센다');
    assert.equal(KRX_PLAN.amtOf(e), 200);
    assert.deepEqual(KRX_PLAN.projectTotal({ P: { K: [e, { id: 'y', qty: 2, unit: 5, amt: 10 }] } }, 'P'), { sum: 210, count: 2 });
    assert.equal(KRX_PLAN.itemKey({ resCd: '10', exp: '연구활동비' }), '10|연구활동비');
    assert.equal(KRX_PLAN.keyName('10|연구활동비'), '연구활동비');
  } finally { KRX_PLAN._now = was; }
});
t('api.send 는 기본이 chrome.runtime.sendMessage 이고 WORKSPACE 가 끼울 수 있다 · 저장 키는 rerp 그대로(plusPlanPages 는 없어짐) · pageOf 는 planSyncState 의 planUrl → folderUrl', () => {
  assert.equal(typeof KRX_PLAN.send, 'function');
  assert.deepEqual([KRX_PLAN.KEY, KRX_PLAN.DKEY, KRX_PLAN.SKEY, 'PKEY' in KRX_PLAN], ['plannedExpenses', 'plannedDeleted', 'planSyncState', false]);
  const st = { planSync: { pages: { P1: { title: '차단기', folder: 'SSCB', folderUrl: 'https://x/folder', planUrl: 'https://x/folder/예상비용.json' }, P2: { title: '수소', folderUrl: 'https://x/f2' } } } };
  assert.deepEqual(KRX_PLAN.pageOf(st, 'P1'), { webUrl: 'https://x/folder/예상비용.json', title: '차단기', folder: 'SSCB', isFile: true });
  assert.deepEqual([KRX_PLAN.pageOf(st, 'P2').isFile, KRX_PLAN.linkOf(st, 'P2'), KRX_PLAN.pageOf(st, 'P9')], [false, 'https://x/f2', null]);
});

console.log('plan · planui — 인건비·간접비 "남은 잔액 모두 사용"(itemPlan · projectView) · 비목별 YAML(yamlOf) · 과제집행비율 표 — kr_ext_rerp tests/plan-auto.test.js');
/** 오늘을 2026-12-02 로 두고 돌린다(기준일 · 월간 구독의 남은 횟수). */
const onDec2 = (fn) => { const was = KRX_PLAN._now; KRX_PLAN._now = () => new Date(2026, 11, 2); try { return fn(); } finally { KRX_PLAN._now = was; } };
const bgtItem = (exp, bgt, appr, bal, extra) => Object.assign({ res: '정부', resCd: '10', exp, item: exp, bgt, appr, req: 0, bal, rate: bgt ? appr / bgt * 100 : null, excluded: false }, extra || {});
const bgtProject = () => ({
  prjNo: 'P1', prjNm: '시험 과제', rspr: '홍길동', stDt: '20260401', endDt: '20261231',
  budget: {
    items: [
      bgtItem('연구재료비', 1000000, 300000, 700000),
      bgtItem('학생인건비', 5000000, 4000000, 1000000),                       // 합계에 넣음 → 자동분이 합계에도
      bgtItem('간접비', 800000, 600000, 200000, { excluded: true }),           // 설정에서 제외 → 행에는 자동분, 합계에는 안 넣음
      bgtItem('연구수당', 400000, 0, 400000, { excluded: true }),             // 자동 대상 아님
      bgtItem('연구활동비', 600000, 100000, 450000, { req: 50000 }),
    ],
    resCount: 1, bgtAmt: 7600000, apprAmt: 4400000, balAmt: 2150000, reqAmt: 50000,
    unbilled: 30000, pending: 80000, execAmt: 4480000, balAfter: 2120000, rateAll: 58.9,
  },
});
const bgtPlans = () => ({ P1: {
  '10|연구재료비': [{ id: 'a1', name: '시약 "A"', qty: 2, unit: 100000, amt: 200000, ts: 1, by: '김' }],
  '10|학생인건비': [{ id: 'b1', name: '추가 채용', qty: 1, unit: 300000, amt: 300000, ts: 1 }],
  '10|없어진비목': [{ id: 'c1', name: '옛 항목', qty: 1, unit: 5000, amt: 5000, ts: 1 }],
} });
t('인건비·간접비는 적어 둔 항목을 빼고 남은 잔액이 자동 — 예상 잔액 0, 그 밖의 비목·연구수당은 자동 없음 (설정 planAutoFull 이 없으면 켜진 것 — WORKSPACE 에는 그 설정이 없다)', () => {
  const p = bgtProject(), pl = bgtPlans(), [mat, psn, ind, allow] = p.budget.items;
  const a = KRX_PLAN.itemPlan(pl, 'P1', psn, {});
  assert.deepStrictEqual([a.isAuto, a.user, a.auto, a.sum], [true, 300000, 700000, 1000000]);
  assert.strictEqual(psn.bal - a.sum, 0);
  const b = KRX_PLAN.itemPlan(pl, 'P1', ind);
  assert.deepStrictEqual([b.isAuto, b.auto, b.sum], [true, 200000, 200000]);
  assert.strictEqual(KRX_PLAN.itemPlan(pl, 'P1', mat, {}).auto, 0);
  assert.strictEqual(KRX_PLAN.itemPlan(pl, 'P1', allow, {}).isAuto, false);
});
t('적어 둔 항목이 잔액보다 크면 자동 0 (예상 잔액은 음수 그대로) · 설정을 끄면(planAutoFull false) 자동 없음', () => {
  const p = bgtProject(), pl = bgtPlans();
  pl.P1['10|간접비'] = [{ id: 'd1', name: '큰 항목', qty: 1, unit: 250000, amt: 250000, ts: 1 }];
  const r = KRX_PLAN.itemPlan(pl, 'P1', p.budget.items[2], {});
  assert.deepStrictEqual([r.auto, r.sum], [0, 250000]);
  const off = KRX_PLAN.itemPlan(bgtPlans(), 'P1', p.budget.items[1], { planAutoFull: false });
  assert.deepStrictEqual([off.isAuto, off.auto, off.sum], [false, 0, 300000]);
});
t('과제 합계: 적어 둔 항목 전부 + 합계에 넣는 비목의 자동분만 (제외한 간접비 자동분은 뺌)', () => {
  const p = bgtProject();
  assert.deepStrictEqual(KRX_PLAN.projectView(bgtPlans(), p, {}), { sum: 200000 + 300000 + 5000 + 700000, count: 3, auto: 700000 });
  assert.deepStrictEqual(KRX_PLAN.projectView(bgtPlans(), p, { planAutoFull: false }), { sum: 505000, count: 3, auto: 0 });
  assert.deepStrictEqual(KRX_PLAN.projectView({}, p, {}), { sum: 1000000, count: 0, auto: 1000000 });   // 항목이 없어도 인건비 잔액
});
t('YAML: 비목마다 현재사용·추가집행예상·사용예상·예상잔액과 추가 집행 항목, 제외 비목·표에 없는 비목·합계 — vendor/yaml 로 풀림', () => {
  const o = YAML.parse(onDec2(() => KRX_PLAN.yamlOf(bgtProject(), bgtPlans(), {})));
  assert.strictEqual(o.과제.과제번호, 'P1');
  assert.strictEqual(o.기준일, '2026-12-02');
  assert.strictEqual(o.인건비간접비잔액모두사용, true);
  assert.strictEqual(o.비목.length, 5);
  const by = Object.fromEntries(o.비목.map((x) => [x.비목, x]));
  assert.deepStrictEqual([by.연구재료비.현재사용, by.연구재료비.추가집행예상, by.연구재료비.사용예상, by.연구재료비.예상잔액], [300000, 200000, 500000, 500000]);
  assert.deepStrictEqual(by.연구재료비.추가집행[0], { 세목: '시약 "A"', 수량: 2, 단가: 100000, 금액: 200000, 작성: '김' });
  assert.strictEqual(by.학생인건비.예상잔액, 0);
  assert.deepStrictEqual(by.학생인건비.추가집행.map((e) => e.금액), [300000, 700000]);
  assert.ok(/자동/.test(by.학생인건비.추가집행[1].세목));
  assert.strictEqual(by.간접비.합계제외, true);
  assert.strictEqual(by.간접비.예상잔액, 0);
  assert.deepStrictEqual(by.연구수당.추가집행, []);
  assert.deepStrictEqual([by.연구활동비.현재사용, by.연구활동비.승인액, by.연구활동비.승인전], [150000, 100000, 50000]);
  assert.strictEqual(o.표에없는비목[0].비목, '없어진비목');
  assert.strictEqual(o.합계.현재사용, 4480000);
  assert.strictEqual(o.합계.추가집행예상, 1205000);
  assert.strictEqual(o.합계.예상잔액, 2120000 - 1205000);
});
/** 표만 그린다 — 원본 검사는 패널 전체(KRX_RENDER.render)를 그려 보지만 여기 옮긴 것은 표(budgetTable)뿐이다. */
const tableOf = (p, s, state) => budgetTable(p, s || {}, Object.assign({ plans: {}, planShown: new Set() }, state));
t('표: 인건비 밑에 "남은 잔액 모두 사용" 자동 줄과 예상 반영 · 끄면 없음 · 적어 둔 항목이 있는 과제는 눈 아이콘으로 펼쳤을 때만', () => {
  const h = tableOf(bgtProject());
  assert.ok(h.includes('krext-bgt-auto') && h.includes('남은 잔액 모두 사용'), '자동 줄');
  assert.match(h, /예상 반영 <span class="krext-dim">\(예상 잔액 모두 사용 · 1,000,000원\)<\/span><\/td><td class="krext-num krext-dim">-<\/td><td class="krext-num">1,120,000<\/td>/, '합계의 예상 잔액 (2,120,000 − 학생인건비 자동 1,000,000)');
  assert.ok(!tableOf(bgtProject(), { planAutoFull: false }).includes('krext-bgt-auto'), '끄면 자동 줄 없음');
  assert.ok(!tableOf(bgtProject(), {}, { plans: bgtPlans() }).includes('krext-bgt-auto'), '감춘 동안은 자동 줄도 없음');
  const open = tableOf(bgtProject(), {}, { plans: bgtPlans(), planShown: new Set(['P1']) });
  assert.match(open, /예상 반영 <span class="krext-dim">1건 · 1,000,000원<\/span>/, '학생인건비: 적어 둔 300,000 + 자동 700,000');
  assert.match(open, /\(예상 3건 \+ 잔액 모두 사용 · 1,205,000원\)/);
});
t('이월금: 표의 예산 칸은 올해 예산 + 밑에 +이월, 잔액·집행비율은 이월 포함 예산액 그대로, YAML 은 예산·이월·예산액', () => {
  const p = bgtProject();
  Object.assign(p.budget.items[4], { cary: 150000, inter: 0, calcBgt: 450000 });   // 연구활동비 예산액 600,000 = 올해 450,000 + 이월 150,000
  const h = tableOf(p);
  assert.ok(/<td class="krext-num">450,000<span class="krext-bgt-cary"[^>]*>\+이월 150,000<\/span><\/td><td class="krext-num">450,000<\/td>/.test(h), '연구활동비: 예산 칸 올해 450,000 + 이월, 잔액 칸은 ERP 잔액(이월 포함) 450,000');
  assert.ok(/<tr class="krext-bgt-total"><td>합계[^]*?<td class="krext-num" title="올해 예산 7,450,000 \+ 이월 150,000 = 예산액 7,600,000">7,450,000<span class="krext-bgt-cary"/.test(h), '합계 예산 칸도 올해 + 이월');
  assert.ok(!/학생인건비[^]*?5,000,000<span class="krext-bgt-cary"/.test(h.split('연구활동비')[0]), '이월 없는 비목에는 표시 없음');
  const o = YAML.parse(onDec2(() => KRX_PLAN.yamlOf(p, bgtPlans(), {})));
  const by = Object.fromEntries(o.비목.map((x) => [x.비목, x]));
  assert.deepStrictEqual([by.연구활동비.예산, by.연구활동비.이월, by.연구활동비.예산액, by.연구활동비.예산잔액, by.연구활동비.집행비율], [450000, 150000, 600000, 450000, 25]);
  assert.deepStrictEqual([by.연구재료비.예산, '이월' in by.연구재료비, '예산액' in by.연구재료비], [1000000, false, false], '이월 없는 비목은 예산 하나');
  assert.deepStrictEqual([o.합계.예산, o.합계.이월, o.합계.예산액], [7450000, 150000, 7600000]);
});
t('표 위 한 줄(이전 기록): 공유 폴더에서 받은 집행 현황(budgetShared) · 마지막 조회(data.staleSince) · 둘 다 없으면 표만', () => {
  const at = new Date(2026, 11, 4, 9, 5).getTime();
  assert.match(tableOf(Object.assign(bgtProject(), { budgetShared: { at, by: '<동료>' } })), /^<div class="krext-sub krext-stale-line"[^>]*>⚠ 이전 기록 — 공유 폴더 · &lt;동료&gt; 12-04 09:05 조회<\/div><table/);
  assert.match(tableOf(bgtProject(), {}, { data: { staleSince: at } }), /^<div class="krext-sub krext-stale-line"[^>]*>⚠ 이전 기록 — 12-04 09:05 조회 \(R&amp;D ERP 접속 안 됨\)<\/div><table/);
  assert.match(tableOf(bgtProject()), /^<table class="krext-cards krext-bgt">/);
});
t('[workspace] 톱니(제외 비목까지 보기 bgt-all)와 YAML 복사(plan-yaml)는 그것을 받는 화면에서만 그린다 — 지금 R&D 탭의 상태(bgtAll · data.projects 없음)에는 없다: 눌러도 아무 일이 없는 단추를 두지 않는다', () => {
  const p = bgtProject(), other = Object.assign(bgtProject(), { prjNo: 'P2' });
  const now = tableOf(p, {}, { data: { settings: {}, myNames: ['나'] } });
  assert.ok(!/data-act="(bgt-all|plan-yaml)"|krext-plan-ico|krext-bgt-excl|>연구수당/.test(now));
  assert.ok(!tableOf(p, {}, { data: { projects: [other] } }).includes('plan-yaml'), '그 과제가 목록에 없으면 복사할 것도 없다');
  const on = tableOf(p, {}, { bgtAll: new Set(), data: { projects: [other, p] } });
  assert.match(on, /<th>비목<button type="button" class="krext-ico-btn" data-act="bgt-all" data-prj="P1" aria-pressed="false" title="모든 비목 보기 — 설정에서 제외한 비목\(인건비·연구수당·간접비 등\) 2개도/);
  assert.match(on, /<span class="krext-plan-ico"><button type="button" class="krext-ico-btn" data-act="plan-yaml" data-prj="P1"/);
  assert.ok(!/krext-bgt-excl|>연구수당/.test(on), '누르기 전에는 제외 비목을 감춘다');
  const all = tableOf(p, {}, { bgtAll: new Set(['P1']), data: { projects: [p] } });
  assert.deepEqual([(all.match(/<tr class="krext-bgt-excl"/g) || []).length, all.includes('aria-pressed="true"'), all.includes('>연구수당 <span class="krext-tag krext-tag-grey"')], [2, true, true]);
  assert.equal(all.split('<tfoot>')[1], on.split('<tfoot>')[1], '합계·집행비율은 그대로');
  // 제외 비목뿐인 과제 — 톱니를 받지 않는 화면은 전처럼 안내, 받는 화면은 톱니가 있는 빈 표
  const only = bgtProject(); only.budget.items = only.budget.items.filter((x) => x.excluded); Object.assign(only.budget, { unbilled: 0, reqAmt: 0, pending: 0 });
  assert.match(tableOf(only), /^<div class="krext-sub krext-dim">설정에서 제외한 비목을 빼면 남는 비목이 없습니다/);
  assert.match(tableOf(only, {}, { bgtAll: new Set() }), /^<table[^]*data-act="bgt-all"/);
});
await ta('plan-yaml 을 누르면(plan.js bind) state.data.projects 의 그 과제를 YAML 로 클립보드에 · 모르는 과제면 까닭', async () => {
  const wasSend = KRX_PLAN.send, wasNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), realTimeout = globalThis.setTimeout;
  const copied = [], on = {};
  KRX_PLAN.send = async () => ({ ok: true });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async (x) => { copied.push(x); } } } });
  globalThis.setTimeout = (fn, ms, ...a) => { const h = realTimeout(fn, ms, ...a); h.unref?.(); return h; };   // "복사됨" 글을 지우는 몇 초짜리 타이머가 검사를 붙들지 않게
  try {
    const p = bgtProject(), state = { data: { projects: [p], settings: {} } };
    KRX_PLAN.bind({ addEventListener: (type, fn) => { on[type] = fn; }, querySelector: () => null }, state, () => {});
    state.plans = bgtPlans();
    const press = async (prj) => { on.click({ target: { closest: () => ({ dataset: { act: 'plan-yaml', prj } }) }, preventDefault() {} }); await new Promise((r) => setImmediate(r)); return state.planSaved; };
    assert.deepEqual([(await press('P1')).text, state.planSaved.error, copied], ['비목 5개 YAML 복사됨 (현재 사용 · 사용 예상 · 추가 집행)', false, [KRX_PLAN.yamlOf(p, state.plans, {})]]);
    assert.deepEqual([(await press('P9')).text, state.planSaved.error, copied.length], ['과제를 찾지 못했습니다', true, 1]);
  } finally {
    KRX_PLAN.send = wasSend; globalThis.setTimeout = realTimeout;
    if (wasNav) Object.defineProperty(globalThis, 'navigator', wasNav); else delete globalThis.navigator;
  }
});

console.log('erp — R&D ERP 호출(흉내 fetch)');
/** rERP 서버 흉내 — 서비스 이름마다 답을 정한다. 답은 EUC-KR 이 아니라 UTF-8 로 주되 charset 은 실서버처럼 적는다. { status, ct?, body? } 면 그 상태의 오류 응답. */
function fakeErp(routes) {
  const calls = [];
  const enc = new TextEncoder();
  globalThis.fetch = async (url, init) => {
    const u = String(url);
    const m = /rnd\.krs\.co\.kr\/(.+)\.jct$/.exec(u);
    if (m) {
      const input = JSON.parse(decodeURIComponent(decodeURIComponent(String(init.body).replace(/^_JSON_=/, ''))));
      calls.push({ service: m[1], input });
      const r = routes[m[1]];
      const out = typeof r === 'function' ? r(input) : r;
      if (out && out.status) return { ok: false, status: out.status, headers: { get: (h) => (h === 'content-type' ? out.ct || null : null) }, arrayBuffer: async () => enc.encode(out.body || '').buffer };
      if (out && out.html) return { ok: true, status: 200, headers: { get: (h) => (h === 'content-type' ? 'text/html; charset=utf-8' : null) }, arrayBuffer: async () => enc.encode('<html>login</html>').buffer };
      return { ok: true, status: 200, headers: { get: (h) => (h === 'content-type' ? 'application/json; charset=utf-8' : null) }, arrayBuffer: async () => enc.encode(JSON.stringify(out || { COMMON_HEAD: { ERROR: true, CODE: 'X', MESSAGE: `no route ${m[1]}` } })).buffer };
    }
    calls.push({ service: u, input: init || {} });
    const r = routes[u];
    const out = typeof r === 'function' ? r(init) : r;
    return { ok: true, status: 200, redirected: false, url: u, headers: { get: () => null }, text: async () => String(out ?? ''), arrayBuffer: async () => new ArrayBuffer(0) };
  };
  return calls;
}
const BUDGET_REC = [
  { RES_NM: '산업부', RES_CD: '10', MARK_EXP_NM: '인건비', BGT_AMT: '31425000', APPR_AMT: '12345000', REQ_AMT: '0', BAL_AMT: '19080000', DIR_COST_YN: 'N', PSNL_COST_YN: 'Y' },
  { RES_NM: '산업부', RES_CD: '10', MARK_EXP_NM: '연구활동비', BGT_AMT: '43700000', APPR_AMT: '19712839', REQ_AMT: '148500', BAL_AMT: '23838661', DIR_COST_YN: 'Y', PSNL_COST_YN: 'N' },
  { RES_NM: '산업부', RES_CD: '10', MARK_EXP_NM: '연구시설·장비비', BGT_AMT: '15000000', APPR_AMT: '0', REQ_AMT: '0', BAL_AMT: '15000000', DIR_COST_YN: 'Y', PSNL_COST_YN: 'N' },
  { RES_NM: '산업부', RES_CD: '10', MARK_EXP_NM: '간접비', BGT_AMT: '23629000', APPR_AMT: '5000000', REQ_AMT: '0', BAL_AMT: '18629000', DIR_COST_YN: 'N', PSNL_COST_YN: 'N' },
];
await ta('call: _JSON_ 이중 인코딩으로 보내고 COMMON_HEAD 오류는 kind 로 — GWM0001·HTML 은 login', async () => {
  const calls = fakeErp({ ok_svc: { COMMON_HEAD: { ERROR: false }, REC: [{ A: 1 }] }, bad_svc: { COMMON_HEAD: { ERROR: true, CODE: 'GWM0001', MESSAGE: '사용자 정보가 존재하지 않습니다' } }, html_svc: { html: true }, svc_err: { COMMON_HEAD: { ERROR: true, CODE: 'E1', MESSAGE: '잘못된 요청' } } });
  assert.deepEqual((await ERP.call('ok_svc', { PRJ_NO: 'P1', NM: '한글' })).REC, [{ A: 1 }]);
  assert.deepEqual(calls[0].input, { PRJ_NO: 'P1', NM: '한글' });
  await assert.rejects(() => ERP.call('bad_svc', {}), (e) => e.kind === 'login' && e.code === 'GWM0001');
  await assert.rejects(() => ERP.call('html_svc', {}), (e) => e.kind === 'login');
  await assert.rejects(() => ERP.call('svc_err', {}), (e) => e.kind === 'service' && /잘못된 요청/.test(e.message));
});
await ta('call: 빈 본문 404 · 5xx(HTML 오류 페이지여도)는 서버가 내려간 것(down) — 로그인 필요로 보아 SSO 를 돌리지 않는다 · 200 HTML 은 그대로 login (kr_ext_rerp tests/rnd-api-down.test.js)', async () => {
  fakeErp({ gone: { status: 404 }, bad: { status: 502, ct: 'text/html', body: '<html><body>Bad Gateway</body></html>' }, page: { html: true } });
  await assert.rejects(() => ERP.call('gone', {}), (e) => e.kind === 'down' && /서버가 응답하지 않습니다 \(HTTP 404\)/.test(e.message));
  await assert.rejects(() => ERP.call('bad', {}), (e) => e.kind === 'down' && /HTTP 502/.test(e.message));
  await assert.rejects(() => ERP.call('page', {}), (e) => e.kind === 'login');
});
await ta('fetchBudget: 비목별 잔액 — 제외 비목(인건비·연구수당·간접비)은 합계에서 빠지고, 집행비율은 둘 다 양수일 때 소수 2자리 절사 · withPending 으로 미청구·승인전 반영', async () => {
  fakeErp({ rcomm_0041_01_r004: (input) => (input.PRJ_NO === 'P1' && input.REQ_CNT === '-1' && input.INCLUDE_TAX === 'Y' ? { COMMON_HEAD: {}, REC: BUDGET_REC } : { COMMON_HEAD: {}, REC: [] }) });
  const b = await ERP.fetchBudget('P1', settingsOf());
  assert.equal(b.std, '10');
  assert.deepEqual(b.items.map((x) => [x.exp, x.excluded, x.rate]), [['인건비', true, 39.28], ['연구활동비', false, 45.1], ['연구시설·장비비', false, 0], ['간접비', true, 21.16]]);
  assert.deepEqual([b.bgtAmt, b.apprAmt, b.balAmt, b.reqAmt, b.rate, b.resCount, b.exclNames], [58700000, 19712839, 38838661, 148500, 33.58, 1, ['인건비', '간접비']]);
  withPending(b, 523000, 2);
  assert.deepEqual([b.pending, b.execAmt, b.balAfter, b.rateAll, b.pendingRate], [671500, 20384339, 38315661, 34.72, 1.14]);
  assert.equal(execRate(19712839, 43700000), 45.1);
  assert.equal(trunc(45.109, 2), 45.1);
  const b2 = await ERP.fetchBudget('P1', settingsOf({ budgetItemInclude: { 인건비: true } }));
  assert.equal(b2.bgtAmt, 58700000 + 31425000, '설정에서 고른 비목은 들어간다');
});
await ta('fetchBudget: 과제예산(r004)이 0건이면 과제 상세의 예산기준이 본예산(20)일 때 r006 으로 대체', async () => {
  const calls = fakeErp({
    rcomm_0041_01_r004: { COMMON_HEAD: {}, REC: [] },
    rcomm_0102_01_r001: { COMMON_HEAD: {}, BGT_STD_CD: '20', BIZSECTION_CD: 'B1' },
    rcomm_0041_01_r006: (input) => ({ COMMON_HEAD: {}, REC: input.BIZSECTION_CD === 'B1' ? [{ BGT_ITEM_NM: '연구활동비', ATIT_NM: '회의비', BGT_AMT: '1000', APPR_AMT: '100', BAL_AMT: '900' }] : [] }),
  });
  const b = await ERP.fetchBudget('P2', settingsOf());
  assert.equal(b.std, '20');
  assert.deepEqual(b.items.map((x) => [x.exp, x.item, x.bal]), [['연구활동비', '회의비', 900]]);
  assert.deepEqual(calls.map((c) => c.service), ['rcomm_0041_01_r004', 'rcomm_0102_01_r001', 'rcomm_0041_01_r006']);
});
await ta('fetchProjectRecs / fetchProjects: 과제번호×연차 행 → 과제마다 연차 큰 행 하나, 진행 과제만', async () => {
  const recs = [
    { PRJ_NO: 'P1', ANL: '1', PRJ_NM: 'MW급 차단기', PRJ_RSPR_EMP_NM: '박기도', PROG_STS_NM: '진행', RCH_ST_DT: '20260401', RCH_END_DT: '20270331' },
    { PRJ_NO: 'P1', ANL: '2', PRJ_NM: 'MW급 차단기', PRJ_RSPR_EMP_NM: '박기도', PROG_STS_NM: '진행', RCH_ST_DT: '20270401', RCH_END_DT: '20280331' },
    { PRJ_NO: 'P9', ANL: '1', PRJ_NM: '끝난 과제', PRJ_RSPR_EMP_NM: '홍길동', PROG_STS_NM: '완료', RCH_ST_DT: '20200101', RCH_END_DT: '20201231' },
  ];
  const calls = fakeErp({ rcomm_0009_01_r001: { COMMON_HEAD: {}, REC: recs } });
  const pr = await ERP.fetchProjectRecs(settingsOf());
  assert.equal(pr.recs.length, 3);
  assert.deepEqual(calls[0].input, { SEARCH_NM: '', SEARCH_GB: '10', GUBUN: 'A', PRJ_AUTH: '' });
  const list = await ERP.fetchProjects(settingsOf());
  assert.deepEqual(list.map((p) => [p.prjNo, p.anl, p.rspr, p.stDt]), [['P1', '2', '박기도', '20270401']]);
});
await ta('fetchCards: 미청구 카드 사용내역 — 조회 기간은 설정의 N개월, 과제번호 고정', async () => {
  const calls = fakeErp({ rtask_0008_t05_01_r001: { COMMON_HEAD: {}, REC: [{ CARD_NO: '1234567890123456', USER_NM: '김거화', USED_DATE: '20261001', USED_TIME: '120000', SHOP_NAME: '커피', USED_COST: '5000', APPRNO: 'A1', PRJ_NO: 'P1' }] } });
  const cards = await ERP.fetchCards('P1', settingsOf({ monthsBack: 1, monthsForward: 1 }));
  assert.deepEqual(cards.map((c) => [c.tail, c.amount, c.shop]), [['9012-3456', 5000, '커피']]);
  assert.equal(calls[0].input.SEARCH_GB, '1');
  assert.match(calls[0].input.START_DATE, /^\d{8}$/);
});
await ta('fetchCards: 취소쌍(같은 카드·일시·금액의 승인 + 승인취소)도 짝 없는 승인취소(마이너스)도 뺀다 — 원본은 collect 가 과제마다 거른다(kr_ext_rerp tests/rnd-api-cancel.test.js), 여기는 받은 것을 그대로 더해 미청구로 쓰므로 받는 자리에서', async () => {
  const tx = (card, date, time, shop, cost) => ({ PRJ_NO: 'P1', CARD_NO: card, USED_DATE: date, USED_TIME: time, SHOP_NAME: shop, USED_COST: String(cost), APPRNO: '1', USER_NM: '홍길동' });
  const A = '1111222233334444', B = '1111-2222-5555-6666', b = '1111222255556666';
  const amounts = async (rec) => { fakeErp({ rtask_0008_t05_01_r001: { COMMON_HEAD: {}, REC: rec } }); return (await ERP.fetchCards('P1', settingsOf())).map((c) => c.amount); };
  assert.deepEqual(await amounts([tx(A, '20261119', '145908', '가', 52870), tx(A, '20260916', '132039', '가', -89200), tx(A, '20260828', '000000', '나', 277666)]), [52870, 277666], '짝 없는 승인취소');
  assert.deepEqual(await amounts([tx(B, '20260828', '143326', '가', 31920), tx(b, '20260828', '143326', '가', -31920), tx(B, '20260828', '000000', '다', 309446)]), [309446], '취소쌍은 둘 다(카드번호의 하이픈은 무시)');
  assert.deepEqual(await amounts([tx(A, '20260828', '143326', '가', 100), tx(A, '20260828', '143326', '가', 100), tx(A, '20260828', '143326', '가', -100)]), [100], '같은 거래 둘에 취소 하나면 하나는 남는다');
  assert.deepEqual(await amounts([tx(A, '20260828', '143326', '가', 100), tx(B, '20260828', '143326', '가', -100), tx(A, '20260828', '143327', '가', -100)]), [100], '카드나 시각이 다르면 짝이 아니다');
  const budget = withPending({ reqAmt: 0, apprAmt: 0, bgtAmt: 1000000, balAmt: 1000000 }, 52870 + 277666, 2);
  assert.deepEqual([budget.unbilled, budget.unbilledCount, budget.balAfter], [330536, 2, 669464]);
});
await ta('fetchCards: 사용일자 조회는 기본 3개월 전부터(원본 2026-11-26) · 설정한 달 수는 그대로 — src/rnderp.js fetchSnapshot 은 늘 제 값을 넘긴다', async () => {
  const calls = fakeErp({ rtask_0008_t05_01_r001: { COMMON_HEAD: {}, REC: [] } });
  const from = (n) => F.ymd(F.addMonths(new Date(), -n));
  await ERP.fetchCards('P1', settingsOf());
  await ERP.fetchCards('P1', settingsOf({ monthsBack: 6 }));
  assert.deepEqual(calls.map((c) => c.input.START_DATE), [from(3), from(6)]);
});
await ta('ssoLogin: eClass loginCheck 의 UID·SID → sso_login_krs.jct → SYS_LOGIN POST. eClass 세션이 없으면 eclass-login', async () => {
  const calls = fakeErp({
    'https://eclass.krs.co.kr/intra/intranet/Main_N/json/loginCheck_json.aspx?callback=cb&_=1': 'cb({"UID":"u123","SID":"s456"})',
    'jsp/rderp/main/sso_login_krs': (input) => ({ COMMON_HEAD: {}, URL: input.UID === 'u123' && input.SID === 's456' ? 'rderp_layoutMain.act' : '' }),
    'https://rnd.krs.co.kr/jsp/rderp/main/rderp_layoutMain.act': '<html>layout</html>',
  });
  const realNow = Date.now; Date.now = () => 1;
  try {
    const r = await ERP.ssoLogin();
    assert.equal(r.ok, true);
    assert.equal(calls.at(-1).input.body, 'SYS_LOGIN=Y&SSO_PAGE_GB=A');
  } finally { Date.now = realNow; }
  fakeErp({ 'https://eclass.krs.co.kr/intra/intranet/Main_N/json/loginCheck_json.aspx?callback=cb&_=1': 'cb({"UID":"","SID":""})' });
  Date.now = () => 1;
  try { await assert.rejects(() => ERP.ssoLogin(), (e) => e.kind === 'eclass-login'); } finally { Date.now = realNow; }
});

console.log(`\n${pass} passed`);
