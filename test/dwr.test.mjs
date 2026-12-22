// 일일 업무 — e-Class 일일업무통계 대시보드의 답 읽기와 셈(src/dwr.js), 현황 탭의 일일 업무 카드(dwrbox.js)(2026-10-27 사용자 지정:
// "현황에 eclass 에서 내일일 업무 보고 대쉬보드를 갖어와서 보는 기능 추가해줘"). 어디에도 보내지 않는다 — 답은 2026-10-27 실측의 꼴을 흉내 낸 것이다.
// 카드는 업무 비율 하나다(2026-10-27 사용자 지정: "연구개발 참여율을 월간으로 계산했을 때 해야 되는 업무 시간을 업무별 업무량이랑 같이 보이게 해줘 시간 비율로" —
// 셈은 test/workshare.test.mjs 가 본다). 여기는 그리기 · 업무 더하기/고치기/빼기 · 장부를 다시 읽는지.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { AuthError } from '../src/net.js';
import {
  rangeOf, dayOf, rowsOf, hoursText, fetchUserId, fetchDashboard, allowReferer,
  DWR_BASE, DWR_HOME, DWR_WRITE, USER_KEY, RANGE_KEY, OPEN_KEY, LOGIN_MESSAGE, REFUSED_MESSAGE, REFERER_RULE_ID,
} from '../src/dwr.js';
import { SHARE_KEY } from '../src/workshare.js';

const require = createRequire(process.env.JSDOM_BASE || import.meta.url);
const { JSDOM } = require('jsdom');

const A = '반도체 차단기 개발';
const B = '고압 드라이브 시제품 개발';
const C = '연구기획>연구기획 기타';
const D = '부서 회의';
// workdetails 한 줄 — 날짜 내림차순, 날짜 없는 칸은 {} 로 온다.
const W = (date, title, min, more = {}) => ({
  WorkDate: `${date}T00:00:00`, workContent: `${title} 작업`, wMinTotal: min, wTitle: title, WorkCategory: '국가 R&D 과제', OverMin: 0, isAlways: false, cDate: {}, sDate: '2026-01-01T00:00:00', isCpl: false, ...more,
});
const RAW = {
  vacation: { remaininG_ANNUAL_LEAVE: 5.5, remaininG_HEALTH_LEAVE: 0, totaL_REMAINING_LEAVE: 5.5 },
  workStats: {
    workloadbyWork: [{ WorkDate: '2026년 1월 8일', WorkTitle: A, WTIME: 480 }],
    workloadbyWorkCategory: [],
    workdetails: [
      W('2026-09-30', B, 480),
      W('2026-09-29', A, 480),
      W('2026-09-25', C, 240, { isAlways: true, WorkCategory: '연구기획 기타' }),
      W('2026-09-25', A, 240),
      W('2026-09-24', D, 60, { isCpl: true, WorkCategory: '사내 행사' }),
      W('2026-08-10', B, 480, { cDate: '2026-08-31T00:00:00' }),
      W('2026-03-02', A, 450, { OverMin: 30 }),
      W('2025-12-30', B, 480, { OverMin: 90 }),
      { WorkDate: {}, wTitle: 'x', wMinTotal: 10 },
    ],
  },
  yearlyActivity: [{ year: 2025, workHours: 1625, standardHours: 1920, activity: 84.6 }, { year: 2024, workHours: 1320, standardHours: 1920, activity: 68.8 }],
  surveyorYearlyStats: null, surveyorPeriodStats: null, isSurveyor: false,
};

test('기간 단추 — 대시보드와 같은 셈: 올해 1월 1일 · 지난달 같은 날 · 7일 전부터 오늘까지', () => {
  assert.deepEqual(rangeOf('year', '2026-10-27'), { from: '2026-01-01', to: '2026-10-27' });
  assert.deepEqual(rangeOf('month', '2026-10-27'), { from: '2026-09-27', to: '2026-10-27' });
  assert.deepEqual(rangeOf('week', '2026-10-27'), { from: '2026-10-20', to: '2026-10-27' });
  assert.deepEqual(rangeOf('month', '2026-01-15'), { from: '2025-12-15', to: '2026-01-15' }, '해를 넘는다');
  assert.deepEqual(rangeOf('week', '2026-03-03'), { from: '2026-02-24', to: '2026-03-03' });
});

test('날짜 칸 — ISO · 한글 꼴 · {}(없음)', () => {
  assert.deepEqual(['2026-09-30T00:00:00', '2026년 1월 8일', '2012년 10월 15일', {}, null, ''].map(dayOf), ['2026-09-30', '2026-01-08', '2012-10-15', '', '', '']);
});

test('업무 내역 — 한 꼴로, 날짜 없는 줄은 빼고 날짜 내림차순(같은 날은 받은 차례), 완료 예정일은 날짜만', () => {
  const rows = rowsOf(RAW);
  assert.equal(rows.length, 8);
  assert.deepEqual(rows[0], { date: '2026-09-30', title: B, category: '국가 R&D 과제', content: `${B} 작업`, minutes: 480, overMin: 0, always: false, done: false, due: '' });
  assert.deepEqual(rows.slice(2, 4).map((r) => [r.title, r.always]), [[C, true], [A, false]]);
  assert.equal(rows[5].due, '2026-08-31');
  assert.deepEqual(rowsOf({ workStats: { workdetails: [W('2026-01-02', A, 60), W('2026-05-01', B, 60)] } }).map((r) => r.date), ['2026-05-01', '2026-01-02'], '받은 차례가 섞여도');
  assert.deepEqual(rowsOf(null), []);
  assert.deepEqual(rowsOf({ workStats: {} }), []);
});

test('시간을 글로 — 천 단위 쉼표, 소수는 한 자리', () => {
  assert.deepEqual([1229, 0, 4.5, 16.25, 1234.56].map(hoursText), ['1,229', '0', '4.5', '16.3', '1,234.6']);
});

/** 대시보드 흉내 — 주소마다 답(글)을 준다. directFetch 처럼 { html } 을 돌려주고, 리다이렉트는 status 0 오류로 던진다. */
function fakeSite(routes) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    for (const [pre, body] of routes) {
      if (!url.startsWith(pre)) continue;
      if (body instanceof Error) throw body;
      return { html: typeof body === 'string' ? body : JSON.stringify(body), finalUrl: url };
    }
    throw new Error(`없는 주소: ${url}`);
  };
  return { fetchImpl, calls };
}
const redirect = () => Object.assign(new Error('HTTP 0'), { status: 0 });

test('대시보드 받기 — 사용자 ID 로 GetAllDashboardData 한 번, 리다이렉트를 따라가지 않는다. 리다이렉트·HTML(로그인 화면)이면 AuthError', async () => {
  const { fetchImpl, calls } = fakeSite([[`${DWR_BASE}/Home/GetAllDashboardData`, RAW]]);
  const got = await fetchDashboard('hong', { fetchImpl });
  assert.equal(calls[0][0], `${DWR_BASE}/Home/GetAllDashboardData?userId=hong`);
  assert.deepEqual(calls[0][1], { redirect: 'manual' });
  assert.deepEqual(Object.keys(got), ['rows'], '업무 내역만 — 휴가·활동성은 카드에서 뺐다');
  assert.equal(got.rows.length, 8);

  // 리다이렉트는 로그인이 풀렸거나(포털도 풀림) Referer 가 없어 막힌 것(포털은 살아 있음 — "잘못된 접근")이다. 둘을 가려 말한다.
  await assert.rejects(fetchDashboard('hong', { ...fakeSite([[DWR_BASE, redirect()]]), portal: async () => 'expired' }),
    (e) => e instanceof AuthError && e.message === LOGIN_MESSAGE && e.portal === 'expired');
  await assert.rejects(fetchDashboard('hong', { ...fakeSite([[DWR_BASE, redirect()]]), portal: async () => 'alive' }),
    (e) => !(e instanceof AuthError) && e.message === REFUSED_MESSAGE);
  await assert.rejects(fetchDashboard('hong', { ...fakeSite([[DWR_BASE, redirect()]]), portal: async () => { throw new Error('x'); } }), AuthError);
  await assert.rejects(fetchDashboard('hong', fakeSite([[DWR_BASE, '<html><form id="loginForm"></form></html>']])), AuthError);
  await assert.rejects(fetchDashboard('hong', fakeSite([[DWR_BASE, { message: 'No data found' }]])), /업무 내역을 주지 않았습니다/);
  await assert.rejects(fetchDashboard('hong', fakeSite([[DWR_BASE, Object.assign(new Error('HTTP 500'), { status: 500 })]])), /HTTP 500/, '로그인이 아닌 오류는 그대로');
});

test('Referer 규칙 — 이 확장이 /dwrdashboard 로 보내는 XHR 에만 e-Class Referer 를 채우는 세션 규칙 하나(대시보드는 Referer 가 e-Class 가 아니면 막는다). declarativeNetRequest 가 없으면 걸지 않는다', async () => {
  const got = [];
  const dnr = { updateSessionRules: async (o) => { got.push(o); } };
  assert.equal(await allowReferer(dnr, 'abcdef'), true);
  assert.equal(await allowReferer(dnr, 'abcdef'), true);
  assert.deepEqual(got[0], {
    removeRuleIds: [REFERER_RULE_ID],
    addRules: [{
      id: REFERER_RULE_ID, priority: 1,
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'Referer', operation: 'set', value: 'https://eclass.krs.co.kr/' }] },
      condition: { urlFilter: '|https://eclass.krs.co.kr/dwrdashboard/', initiatorDomains: ['abcdef'], resourceTypes: ['xmlhttprequest'] },
    }],
  });
  assert.deepEqual(got[1], got[0], '다시 걸어도 같은 번호를 지우고 하나만');
  assert.equal(await allowReferer(undefined, 'abcdef'), false);
  assert.equal(await allowReferer(dnr, ''), false);
});

test('사용자 ID — e-Class 홈 머리글(src/whoami.js portalUserId), 리다이렉트를 따라가지 않는다. 로그인 폼·리다이렉트면 AuthError', async () => {
  const parse = (html) => new JSDOM(html).window.document;
  const HOME = '<html><body><nav><img id="id-navbar-user-image" src="/intra/intranet/member/pic/hong.gif" alt="hong"></nav></body></html>';
  const { fetchImpl, calls } = fakeSite([['https://eclass.krs.co.kr/eClassVer4/Home/Index', HOME]]);
  assert.equal(await fetchUserId({ fetchImpl, parse }), 'hong');
  assert.deepEqual(calls[0][1], { redirect: 'manual' });
  assert.equal(await fetchUserId({ fetchImpl: fakeSite([['https://eclass', '<html><body>x</body></html>']]).fetchImpl, parse }), '');
  await assert.rejects(fetchUserId({ fetchImpl: fakeSite([['https://eclass', redirect()]]).fetchImpl, parse }), AuthError);
  await assert.rejects(fetchUserId({ fetchImpl: fakeSite([['https://eclass', '<input id="tbUserId">']]).fetchImpl, parse }), AuthError);
});

/* ------------------------------------------------------------ 카드(dwrbox.js) */

const html = fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const { createDwrBox } = await import('../dwrbox.js');

/** R&D 장부(rndBook)의 한 차년도 — 나(홍길동)만 있는 rERP 참여인력. 월급여 1000 에 달마다 지급(amt)이면 참여율은 amt / 10 %. */
const staffOf = (from, to, amt) => ({
  erp: { staff: { people: [{ name: '홍길동', erp: { monthly: 1000, others: [] }, plan: Array.from({ length: to - from + 1 }, (_, i) => ({ ym: `2026-${String(from + i).padStart(2, '0')}`, amt })) }] } },
});
// A(별칭 SSCB)는 3~9월 30%, B 는 8~9월 20%.
const BOOK = { projects: [{ id: 'a', name: A, alias: 'SSCB', years: { 1: staffOf(3, 9, 300) } }, { id: 'b', name: B, alias: '', years: { 1: staffOf(8, 9, 200) } }] };

/** 패널 HTML 의 카드를 두고 저장소·탭·조회를 흉내 낸다. 저장소에는 처음부터 내 이름과 장부가 있다(saved 로 바꾼다). */
function boxWith({ saved = { myName: '홍길동', rndBook: BOOK }, api = {}, today = '2026-10-27', fillStaff, extra = {} } = {}) {
  const doc = new JSDOM(html).window.document;
  const store = { ...saved };
  const tabs = [];
  const asked = { user: 0, dash: 0 };
  let clock = 1_000_000;
  const box = createDwrBox({
    doc,
    storage: { get: async () => ({ ...store }), set: async (o) => { Object.assign(store, o); } },
    openTab: (url) => tabs.push(url),
    today: () => today,
    now: () => clock,
    api: {
      fetchUserId: async () => { asked.user++; return 'hong'; },
      fetchDashboard: async (id) => { asked.dash++; assert.equal(id, 'hong'); return { rows: rowsOf(RAW) }; },
      ...api,
    },
    ...(fillStaff ? { fillStaff: () => fillStaff(store) } : {}),
    ...extra,
  });
  return { doc, box, store, tabs, asked, tick: (ms) => { clock += ms; } };
}
const settle = () => new Promise((r) => setTimeout(r, 0));
const text = (doc, id) => doc.getElementById(id).textContent;
/** 업무 비율 줄 — [이름, 참여율, 실제, 목표(입력칸의 값), 붉음(5%p 넘게 벌어짐)]. */
const shares = (doc) => [...doc.querySelectorAll('#dwrTop li[data-key]')].map((li) => {
  const goal = li.querySelector('input[data-rate], input[data-goal]').value;
  return [li.querySelector('.dwr-top-name').textContent, li.querySelector('.dwr-need').textContent, li.querySelector('.dwr-real').textContent, goal ? `${goal}%` : '', li.classList.contains('dwr-off')];
});
const change = (doc, el, value) => {
  el.focus();
  el.value = value;
  el.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
};
const key = (doc, el, k) => el.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', { key: k, bubbles: true }));

test('카드 — 현황에서만 서고, 받으면 머리 줄(기간) · 마지막 작성일 · 업무 비율(내 과제 참여율 — 올해는 열두 달 평균 · 실제 · 내가 넣는 목표)을 그린다. 네 칸·진행현황·활동성·최근 업무는 없다', async () => {
  const { doc, box, store, asked } = boxWith();
  const card = doc.getElementById('dwrBox');
  assert.ok(card.classList.contains('hidden'), '처음엔 숨어 있다(현황 탭이 세운다)');
  box.toggle(true);
  assert.ok(!card.classList.contains('hidden'));
  await box.wire();
  await box.show();
  await settle();
  assert.equal(store[USER_KEY], 'hong');
  assert.equal(text(doc, 'dwrState'), '올해');
  assert.equal(text(doc, 'dwrLast'), '9/30까지 작성');
  // 참여율은 열두 달 평균 — A 3~9월 30% → 30 × 7 / 12 = 17.5, B 8~9월 20% → 20 × 2 / 12 = 3.3(2026-10-28 "4월 과제라도 12개월로 나눠야"). 실제는 기간 2430분 가운데.
  assert.deepEqual([...doc.querySelectorAll('#dwrTop li.dwr-cols > span')].map((x) => x.textContent), ['업무 비율', '', '참여율', '실제', '목표'], '첫 줄은 칸 이름');
  // 참여율은 과제 줄에만, 목표는 넣기 전엔 비었다(붉음은 참여율과 견준다).
  assert.deepEqual(shares(doc), [['SSCB', '18%', '48%', '', true], [B, '3%', '40%', '', true], ['기타', '', '12%', '', false]]);
  const first = doc.querySelector('#dwrTop li[data-key]');
  assert.equal(first.title.split('\n')[0], A, '풍선말 첫 줄은 과제 이름');
  assert.match(first.title, /실제 19\.5시간 \(48%\) · 참여율 18%\(열두 달 평균\)/);
  assert.match(first.title, /3월 100% \/ 30% {2}8월 0% \/ 30% {2}9월 48% \/ 30%/, '달마다의 실제 / 그 달 참여율');
  assert.ok(first.querySelector('.dwr-bar b:not(.dwr-goal)'), '참여율은 막대의 회색 금');
  assert.equal(first.querySelector('.dwr-bar b.dwr-goal'), null, '목표를 넣기 전엔 노란 금이 없다');
  assert.equal(doc.querySelector('#dwrTop li.dwr-k-etc .dwr-bar b'), null, '기타는 참여율이 없다');
  for (const id of ['dwrTotal', 'dwrOver', 'dwrLeave', 'dwrWeek', 'dwrProg', 'dwrYears', 'dwrRecent']) assert.equal(doc.getElementById(id), null, id);
  assert.equal(text(doc, 'dwrHint'), '');
  assert.equal(text(doc, 'dwrMsg'), '');
  assert.deepEqual([asked.user, asked.dash], [1, 1]);
});

test('카드 — 기간 단추를 누르면 그 자리에서 다시 셈한다(다시 받지 않는다). 고른 기간은 저장소에', async () => {
  const { doc, box, store, asked } = boxWith();
  await box.wire();
  await box.show();
  await settle();
  doc.querySelector('#dwrRanges [data-range="month"]').click();
  assert.equal(store[RANGE_KEY], 'month');
  assert.equal(doc.querySelector('#dwrRanges [data-range="month"]').getAttribute('aria-pressed'), 'true');
  assert.equal(text(doc, 'dwrState'), '한 달');
  // 9/27~10/27: 실제는 9월의 A 480 · B 480, 참여율은 걸친 9·10월의 평균 — A (30 + 0) / 2 · B (20 + 0) / 2.
  assert.deepEqual(shares(doc), [['SSCB', '15%', '50%', '', true], [B, '10%', '50%', '', true]]);
  doc.querySelector('#dwrRanges [data-range="week"]').click();
  assert.equal(text(doc, 'dwrState'), '7일');
  assert.equal(doc.querySelector('#dwrTop li.dwr-none').textContent, '이 기간에 적은 업무가 없습니다');
  assert.equal(asked.dash, 1);
});

test('카드 — 늘 있는 더하기 줄로 업무(이름 · 목표 %)를 더하면 저장소에 남는다(과제 참여율은 그대로). 목표 칸을 고치면 바뀌고 × 로 뺀다', async () => {
  const { doc, box, store } = boxWith();
  await box.wire();
  await box.show();
  await settle();
  const adding = doc.querySelector('#dwrTop li.dwr-adding');
  assert.ok(adding, '누르지 않아도 더하기 줄이 있다');
  assert.equal(adding.nextElementSibling.querySelector('.dwr-top-name').textContent, '기타', '더하기 줄은 기타 위');
  doc.getElementById('dwrNewName').value = 'AIP';
  doc.getElementById('dwrNewRate').value = '5';
  doc.querySelector('#dwrTop [data-save]').click();
  assert.deepEqual(store[SHARE_KEY], { items: [{ name: 'AIP', rate: 5 }], goals: {}, links: {} });
  assert.deepEqual([doc.getElementById('dwrNewName').value, doc.getElementById('dwrNewRate').value], ['', ''], '더하면 더하기 줄은 비운다');
  // 더한 업무는 과제 참여율을 바꾸지 않는다(2026-10-28 — 남은 몫을 나누던 셈의 철회). 더한 업무는 과제가 아니라 참여율 칸이 비었다.
  assert.deepEqual(shares(doc), [['SSCB', '18%', '48%', '', true], [B, '3%', '40%', '', true], ['AIP', '', '0%', '5%', true], ['기타', '', '12%', '', false]]);

  change(doc, doc.querySelector('#dwrTop input[data-rate="AIP"]'), '10');
  assert.deepEqual(store[SHARE_KEY], { items: [{ name: 'AIP', rate: 10 }], goals: {}, links: {} });
  assert.deepEqual(shares(doc)[2], ['AIP', '', '0%', '10%', true]);
  assert.equal(doc.activeElement?.dataset.rate, 'AIP', '고친 목표 칸에 커서가 남는다(이어서 고친다)');

  doc.querySelector('#dwrTop [data-save]').click();
  assert.equal(store[SHARE_KEY].items.length, 1, '이름이 없으면 더하지 않는다');
  doc.getElementById('dwrNewName').value = '교육';
  doc.getElementById('dwrNewName').focus();
  doc.querySelector('#dwrRanges [data-range="month"]').click();
  assert.equal(doc.getElementById('dwrNewName').value, '교육', '다시 그려도 쓰던 글은 그대로');
  assert.equal(doc.activeElement, doc.getElementById('dwrNewName'), '커서도');
  doc.getElementById('dwrNewRate').value = '3';
  key(doc, doc.getElementById('dwrNewRate'), 'Enter');
  assert.deepEqual(store[SHARE_KEY], { items: [{ name: 'AIP', rate: 10 }, { name: '교육', rate: 3 }], goals: {}, links: {} });
  doc.getElementById('dwrNewName').value = '연수';
  key(doc, doc.getElementById('dwrNewName'), 'Escape');
  assert.equal(doc.getElementById('dwrNewName').value, '', 'Esc 는 비우기만');
  assert.equal(store[SHARE_KEY].items.length, 2);

  doc.querySelector('#dwrTop [data-del="AIP"]').click();
  assert.deepEqual(store[SHARE_KEY], { items: [{ name: '교육', rate: 3 }], goals: {}, links: {} });
  assert.deepEqual(shares(doc).map((r) => r[0]), ['SSCB', B, '교육']);
});

test('카드 — 과제·기타 줄에도 목표 % 를 넣는다(2026-10-28). 저장소에 남고 노란 금으로 서며, 붉음은 목표와 견준다. 참여율 칸은 바뀌지 않는다. 비우면 지운다', async () => {
  const { doc, box, store } = boxWith();
  await box.wire();
  await box.show();
  await settle();
  change(doc, doc.querySelector('#dwrTop input[data-goal="prj:a"]'), '50');
  assert.deepEqual(store[SHARE_KEY], { items: [], goals: { 'prj:a': 50 }, links: {} });
  assert.deepEqual(shares(doc)[0], ['SSCB', '18%', '48%', '50%', false], '실제 48% 는 목표 50% 와 2%p — 붉지 않다(참여율 18% 와는 견주지 않는다)');
  assert.ok(doc.querySelector('#dwrTop li[data-key="prj:a"] .dwr-bar b.dwr-goal'));
  assert.equal(doc.activeElement?.dataset.goal, 'prj:a', '커서는 그 칸에 남는다');
  change(doc, doc.querySelector('#dwrTop input[data-goal="etc"]'), '20');
  assert.deepEqual(shares(doc), [['SSCB', '18%', '48%', '50%', false], [B, '3%', '40%', '', true], ['기타', '', '12%', '20%', true]], '기타의 목표는 견주기만 — 과제들의 참여율은 그대로');
  change(doc, doc.querySelector('#dwrTop input[data-goal="prj:a"]'), '');
  assert.deepEqual(store[SHARE_KEY].goals, { etc: 20 });
  assert.deepEqual(shares(doc)[0], ['SSCB', '18%', '48%', '', true], '비우면 다시 참여율과 견준다');
});

test('카드 — R&D 탭에서 열지 않아 참여인력이 없던 과제를 그 탭이 받아 오면(fillStaff) 참여율을 다시 그린다(2026-10-28 "rerp 에 보면 참여율 정보가 있잖아 그게 반영이 안된듯 한데")', async () => {
  const noB = { projects: [BOOK.projects[0], { id: 'b', name: B, alias: '', years: { 1: {} } }] };
  let filled = 0;
  const { doc, box } = boxWith({ saved: { myName: '홍길동', rndBook: noB }, fillStaff: async (store) => { filled++; store.rndBook = BOOK; return 1; } });
  await box.wire();
  await box.show();
  await settle();
  assert.equal(filled, 1, '받을 때 한 번 부른다');
  assert.deepEqual(shares(doc)[1], [B, '3%', '40%', '', true], 'B 의 참여인력이 들어와 참여율이 선다');
});

test('카드 — 10분 안이면 다시 받지 않고 장부·내 이름만 다시 읽는다. ↻(force)나 10분 뒤에는 받는다. 저장해 둔 ID·기간·접힘·더한 업무를 쓴다', async () => {
  const { doc, box, store, asked, tick } = boxWith({ saved: { [USER_KEY]: 'hong', [RANGE_KEY]: 'week', [OPEN_KEY]: false, [SHARE_KEY]: { items: [{ name: 'AIP', rate: 5 }] } } });
  box.wire();
  await box.show();
  await settle();
  assert.equal(asked.user, 0, '저장해 둔 ID');
  assert.equal(doc.getElementById('dwrBox').open, false);
  assert.equal(text(doc, 'dwrState'), '7일');
  assert.deepEqual(shares(doc), [['AIP', '', '0%', '5%', false]], '기간에 적은 게 없어도 더한 업무 줄은 선다');
  assert.match(text(doc, 'dwrHint'), /^설정 › 일반의 내 이름이 있어야/);
  Object.assign(store, { myName: '김철수', rndBook: BOOK });
  await box.show();
  assert.match(text(doc, 'dwrHint'), /김철수 님의 참여율을 찾지 못했습니다/, '열 때마다 장부·내 이름을 다시 읽는다');
  store.myName = '홍길동';
  tick(9 * 60 * 1000);
  await box.show();
  assert.equal(text(doc, 'dwrHint'), '');
  assert.equal(asked.dash, 1);
  await box.show({ force: true });
  tick(11 * 60 * 1000);
  await box.show();
  assert.equal(asked.dash, 3);
});

test('카드 — 로그인이 풀렸으면 까닭과 eclass 열기, 다시 보면 다시 받는다. 머리의 두 아이콘은 작성 화면과 대시보드를 새 탭으로', async () => {
  let fail = true;
  const { doc, box, tabs } = boxWith({ api: { fetchDashboard: async () => { if (fail) throw new AuthError(LOGIN_MESSAGE); return { rows: [] }; } } });
  await box.wire();
  await box.show();
  assert.equal(text(doc, 'dwrState'), '읽지 못함');
  assert.match(text(doc, 'dwrMsg'), /^로그인이 필요합니다.*eclass 열기$/);
  assert.ok(doc.getElementById('dwrMsg').classList.contains('error'));
  assert.equal(doc.getElementById('dwrNewName'), null, '받기 전에는 더하기 줄이 없다');
  doc.querySelector('#dwrMsg [data-login]').click();
  doc.getElementById('dwrWrite').click();
  doc.getElementById('dwrOpen').click();
  assert.deepEqual(tabs, ['https://eclass.krs.co.kr/eClassVer4/Home/Index', DWR_WRITE, DWR_HOME]);
  assert.equal(doc.getElementById('dwrBox').open, true, '머리 줄의 아이콘을 눌러도 접히지 않는다');
  fail = false;
  await box.show();
  await settle();
  assert.equal(text(doc, 'dwrState'), '올해');
  assert.equal(text(doc, 'dwrLast'), '작성한 날 없음');
  assert.equal(doc.querySelector('#dwrTop li.dwr-none').textContent, '이 기간에 적은 업무가 없습니다');
  assert.equal(text(doc, 'dwrMsg'), '');
});

/* ------------------------------------------------------------ 일일 업무 짜기(2026-10-29) */
// "여기 목표에 맞도록 일일 업무보고를 신청할 수 있도록 해줘. 꼭 딱 맞출 필요는 없고 목표 총 합을 100%로 변경해서 목표와 실제 값이 비슷하게 달성할 수 있도록 해줘.
// 다만, 근태 내역을 보고 출장/외근의 경우 과제에 맞도록 없거나 모모하면 나두고". 짜는 셈은 test/dwrplan.test.mjs, 쓰기는 test/dwrwrite.test.mjs 가 본다 — 여기는 카드.

const { createDispatcher } = await import('../actions/dispatch.js');
const { registerDwr } = await import('../actions/runners/dwr.js');
const { DAYS_KEY, DONE_KEY, TAB_KEY, AUTO_KEY } = await import('../dwrbox.js');

/** HR 근태현황의 줄(krs-web-agents 러너가 읽던 꼴). */
const HRROW = (date, more = {}) => ({ workDate: date.replace(/-/g, ''), sWorkHour: '8', sStartTime: '0830', planWorkHour: '8', workCodeKindName: '통상근무', workRsn: '', workStatus: '', ...more });
const HRROWS = [
  HRROW('2026-10-01'),
  HRROW('2026-10-02', { sWorkHour: '', workCodeKindName: '외근', workRsn: '고압 드라이브 시제품 회의', workStatus: '외근(09:00~18:00)' }),
  HRROW('2026-10-03', { sWorkHour: '', sStartTime: '', workCodeKindName: '' }),
  HRROW('2026-10-05', { sWorkHour: '', workCodeKindName: '국내출장', workRsn: 'K-Battery Show 참석', workStatus: '국내출장(07:00~23:59)' }),
];

/** 짜기를 켠 카드 — HR(workPlan)·디스패처(dwr.write 등록)·작성기를 흉내 낸다. 목표는 SSCB 30 · B 20(합 50 → 60 · 40). */
function planBox({ hr = async () => HRROWS, writeDay, saved = {}, works = null, now = null, api = {} } = {}) {
  const asked = { hr: [], writes: [], closed: 0, logs: [] };
  const actions = createDispatcher({ log: (e) => asked.logs.push(e) });
  registerDwr(actions);
  const createWriter = () => ({
    writeDay: async (day, opts) => {
      asked.writes.push(day);
      opts?.onStage?.('저장 중…');
      return writeDay ? writeDay(day) : { ok: true, status: day.op === 'submit' ? 'submitted' : 'saved', row: '8', rowName: day.title, note: '' };
    },
    close: async () => { asked.closed++; },
  });
  const t = boxWith({
    saved: { myName: '홍길동', rndBook: BOOK, [SHARE_KEY]: { items: [], goals: { 'prj:a': 30, 'prj:b': 20 } }, ...saved },
    api,
    extra: {
      workPlan: async (range) => { asked.hr.push(range); return hr(range); }, actions, createWriter, ...(works ? { workList: async () => { asked.works = (asked.works || 0) + 1; return works(); } } : {}),
      // 매일 자동 저장의 시계 — 검사가 asked.every() 로 부른다.
      every: (fn) => { asked.every = fn; }, ...(now ? { now } : {}),
    },
  });
  return { ...t, asked };
}
const ready = async (box) => { await box.wire(); await box.show(); for (let i = 0; i < 5; i++) await settle(); };
/** 짠 날 줄 — [날짜, 고른 업무(두기면 ''), 시간, 상태, 내용 또는 까닭]. */
const planDaysOf = (doc) => [...doc.querySelectorAll('#dwrPlan .dwr-day')].map((li) => {
  const sel = li.querySelector('select');
  return [li.querySelector('.dwr-day-date').textContent, sel.selectedOptions[0].textContent === '두기' ? '' : sel.selectedOptions[0].textContent,
    li.querySelector('[data-day-hours]').value, li.querySelector('.dwr-day-state').textContent,
    li.querySelector('.dwr-day-text')?.value ?? li.querySelector('.dwr-day-why').textContent];
});
const goalRows = (doc) => [...doc.querySelectorAll('#dwrPlan .dwr-goals li')].map((li) => [...li.children].map((x) => x.textContent));

test('짜기 — 오늘에서 석 달 앞부터 오늘까지 HR 근태현황을 읽어(하루 한 번 담아 둔다) 날마다 업무를 짜고, 목표를 합 100% 로 늘인 표와 날마다 한 줄을 그린다', async () => {
  const { doc, box, store, asked } = planBox();
  await ready(box);
  assert.deepEqual(asked.hr, [{ from: '2026-07-27', to: '2026-10-27' }], '석 달 앞부터(2026-12-04 — 마지막으로 적은 날과 상관없이) — 적은 날은 짜기가 뺀다');
  assert.equal(store[DAYS_KEY].day, '2026-10-27');
  assert.equal(doc.querySelector('#dwrPlan .dwr-plan-span').textContent, '7/27~10/27 · 2일 (둘 1일)', '계획 탭의 머리 — 탭 이름이 제목이다');
  assert.deepEqual([...doc.querySelectorAll('#dwrPlan [data-plan]')].map((b) => b.dataset.plan), ['reload', 'save', 'submit'], '머리의 아이콘 — 근태 다시 읽기·저장·제출');
  // 올해 적은 2430분(SSCB 1170 · B 960) + 짠 960분 — 쓴 뒤 SSCB 1650 / 3390 · B 1440 / 3390(기타 300분은 그대로라 딱 맞지는 않는다).
  assert.deepEqual(goalRows(doc), [['목표 50% → 100%', '목표', '지금', '쓴 뒤'], ['SSCB', '60%', '48%', '49%'], [B, '40%', '40%', '42%']]);
  // 외근은 사유(고압 드라이브 시제품)의 과제, 출장(K-Battery Show)은 맞는 과제가 없어 둔다, 10/3 은 근무가 없다. 10/1 은 목표에 가장 못 미친 SSCB.
  assert.deepEqual(planDaysOf(doc), [
    ['10/1 목', 'SSCB', '8', '', `${A} 작업`],
    ['10/2 금', B, '8', '외근', '고압 드라이브 시제품 회의'],
    ['10/5 월', '', '8', '국내출장', '사유에 맞는 업무가 없습니다 — K-Battery Show 참석'],
  ]);
  assert.equal(doc.querySelector('#dwrPlan .dwr-day[data-date="2026-10-01"] select').title, A, '업무명은 풍선말에');
  // 10분 안에 다시 보면 근태도 다시 읽지 않는다. 근태 다시 읽기 아이콘은 읽는다.
  await box.show();
  await settle();
  assert.equal(asked.hr.length, 1);
  doc.querySelector('#dwrPlan [data-plan="reload"]').click();
  await settle();
  assert.equal(asked.hr.length, 2);
});

test('짜기 — 사람이 고른·두기·고친 날은 그대로 두고 나머지를 다시 짠다. 목표를 바꾸면 다시 짠다', async () => {
  const { doc, box } = planBox();
  await ready(box);
  const pick = (date, value) => change(doc, doc.querySelector(`#dwrPlan [data-day-key="${date}"]`), value);
  pick('2026-10-05', 'prj:a');
  assert.deepEqual(planDaysOf(doc)[2], ['10/5 월', 'SSCB', '8', '국내출장', 'K-Battery Show 참석'], '둔 출장 날도 고르면 그 업무 — 내용은 출장 사유(원본 러너와 같다)');
  pick('2026-10-01', '');
  assert.deepEqual(planDaysOf(doc)[0], ['10/1 목', '', '8', '', '두기']);
  change(doc, doc.querySelector('#dwrPlan [data-day-content="2026-10-02"]'), '드라이브 시제품 착수 회의');
  change(doc, doc.querySelector('#dwrPlan [data-day-hours="2026-10-02"]'), '4');
  assert.deepEqual(planDaysOf(doc)[1], ['10/2 금', B, '4', '외근', '드라이브 시제품 착수 회의']);
  change(doc, doc.querySelector('#dwrPlan [data-day-hours="2026-10-02"]'), '0');
  assert.equal(planDaysOf(doc)[1][2], '4', '0 시간은 받지 않는다');
  // 목표 칸을 바꾸면 표가 따라온다(정한 날은 그대로).
  change(doc, doc.querySelector('#dwrTop input[data-goal="prj:b"]'), '30');
  assert.deepEqual(goalRows(doc)[0][0], '목표 60% → 100%');
  assert.deepEqual(planDaysOf(doc).map((d) => d[1]), ['', B, 'SSCB']);
  // 근태 다시 읽기는 정한 것을 지운다.
  doc.querySelector('#dwrPlan [data-plan="reload"]').click();
  for (let i = 0; i < 3; i++) await settle();
  assert.deepEqual(planDaysOf(doc).map((d) => d[1]), ['SSCB', B, '']);
});

test('저장·제출 — 짠 날마다 dwr.write 기록 하나를 디스패처로(작성기 하나로 쓰고 닫는다). 저장한 날은 적어 두고 그대로 다시 서며, 제출은 두 번 눌러 그 날들을 제출한다', async () => {
  const { doc, box, store, asked } = planBox();
  await ready(box);
  doc.querySelector('#dwrPlan [data-plan="save"]').click();
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(asked.writes.map((d) => [d.date, d.title, d.hours, d.trip, d.op, d.content]), [
    ['2026-10-01', A, 8, false, 'save', `${A} 작업`],
    ['2026-10-02', B, 8, true, 'save', '고압 드라이브 시제품 회의'],
  ], '둔 날(10/5)은 쓰지 않는다');
  assert.equal(asked.closed, 1);
  assert.deepEqual(asked.logs.map((e) => [e.kind, e.ok, e.text]), [['dwr', true, '일일 업무 10/1 SSCB 8시간 저장'], ['dwr', true, `일일 업무 10/2 ${B} 8시간 저장`]]);
  assert.equal(asked.logs[0].data.record.action, 'dwr.write');
  assert.deepEqual(Object.keys(store[DONE_KEY]), ['2026-10-01', '2026-10-02']);
  assert.equal(store[DONE_KEY]['2026-10-01'].status, 'saved');
  // 대시보드를 다시 받는다 — 저장만 한 날은 대시보드에 없어도 저장함으로 서고 고칠 수 없다.
  assert.deepEqual(planDaysOf(doc).map((d) => [d[0], d[1], d[3]]), [['10/1 목', 'SSCB', '저장함'], ['10/2 금', B, '저장함'], ['10/5 월', '', '국내출장']]);
  assert.ok(doc.querySelector('#dwrPlan [data-day-key="2026-10-01"]').disabled);
  assert.equal(doc.querySelector('#dwrPlan .dwr-plan-note').textContent, '저장함 2일');

  const send = () => doc.querySelector('#dwrPlan [data-plan="submit"]');
  send().click();
  assert.ok(send().classList.contains('armed'), '첫 누름은 준비만');
  assert.equal(send().title, '한 번 더 누르면 제출합니다');
  assert.equal(asked.writes.length, 2);
  send().click();
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(asked.writes.slice(2).map((d) => [d.date, d.op, d.content]), [['2026-10-01', 'submit', `${A} 작업`], ['2026-10-02', 'submit', '고압 드라이브 시제품 회의']], '저장해 둔 그 내용 그대로');
  assert.equal(store[DONE_KEY]['2026-10-02'].status, 'submitted');
  assert.deepEqual(planDaysOf(doc).map((d) => d[0]), ['10/5 월'], '제출한 날은 빠진다');
  assert.equal(doc.querySelector('#dwrPlan [data-plan="save"]'), null, '쓸 날이 없으면 저장·제출 아이콘이 없다');
});

test('저장·제출 — 이미 적은 날·실패는 그 날 줄에 적고 다음 날로 간다. 로그인이 풀리면 멈춘다. 내용이 빈 날은 건너뛴다', async () => {
  let n = 0;
  const { doc, box, store, asked } = planBox({
    hr: async () => [HRROW('2026-10-01'), HRROW('2026-10-02'), HRROW('2026-10-06'), HRROW('2026-10-07')],
    writeDay: async () => {
      n += 1;
      if (n === 1) return { ok: false, status: 'exists', row: '8', rowName: A, note: '그 날 이미 적은 업무가 있어 쓰지 않았습니다(부서소통회)' };
      if (n === 2) throw new Error('작성 화면의 업무 목록에 "x" 이 없습니다');
      throw new AuthError(LOGIN_MESSAGE);
    },
  });
  await ready(box);
  change(doc, doc.querySelector('#dwrPlan [data-day-content="2026-10-07"]'), '');
  doc.querySelector('#dwrPlan [data-plan="save"]').click();
  for (let i = 0; i < 6; i++) await settle();
  assert.equal(asked.writes.length, 3, '로그인이 풀린 뒤로는 쓰지 않는다');
  const st = [...doc.querySelectorAll('#dwrPlan .dwr-day-state')].map((x) => [x.textContent, x.title]);
  assert.deepEqual(st.slice(0, 3), [
    ['이미 있음', '그 날 이미 적은 업무가 있어 쓰지 않았습니다(부서소통회)'],
    ['안 됨', '작성 화면의 업무 목록에 "x" 이 없습니다'],
    ['안 됨', LOGIN_MESSAGE],
  ]);
  assert.equal(store[DONE_KEY], undefined, '쓴 날이 없다');
  assert.match(text(doc, 'dwrMsg'), /로그인이 필요합니다/);
  assert.deepEqual(asked.logs.map((e) => e.ok), [false, false, false]);
});

test('e-Class 업무(2026-10-30 "어떤걸 매칭할 건지 선택할 수 있게") — 업무 줄마다 e-Class 업무 목록에서 고르는 칸(처음엔 저절로 맞춘 것). 고르면 남고 짜기·쓰기가 그 번호·업무명을 쓴다. 맞는 업무가 없는 줄은 붉고 짜지 않는다', async () => {
  const AIP = '시험/인증업무>AIP 기술검토 및 관리';
  // 2026-10-30 실측 목록의 꼴 — 차단기는 같은 이름이 둘(시작일로 가린다). B 과제는 목록에 없다.
  const WORKS = [{ id: '242546', name: A, from: '2026-04-01' }, { id: '245852', name: A, from: '상시' }, { id: '247920', name: AIP, from: '2026-10-01' }];
  // 2026-10-29 에 더한 업무에 적어 둔 업무명(title)은 그 줄의 고른 업무로 이어진다.
  const { doc, box, store, asked } = planBox({ works: async () => WORKS, saved: { [SHARE_KEY]: { items: [{ name: 'AIP', rate: 6, title: AIP }], goals: { 'prj:a': 30, 'prj:b': 20 } } } });
  await ready(box);
  assert.equal(asked.works, 1, '패널을 연 동안 한 번');
  // 업무할당 탭(2026-10-30 "업무할당도 탭으로") — 머리는 업무 수 · 다시 읽기, 탭의 수는 맞는 업무가 없는 줄.
  const rows = () => [...doc.querySelectorAll('#dwrAssign .dwr-links li')].map((li) => [li.querySelector('.dwr-top-name').textContent, li.querySelector('select').selectedOptions[0].textContent, li.className]);
  assert.equal(doc.querySelector('#dwrAssign .dwr-plan-span').textContent, 'e-Class 업무 3개');
  assert.deepEqual(rows(), [['SSCB', `${A} (2026-04-01~)`, ''], [B, '맞는 업무 없음', 'dwr-link-none'], ['AIP', AIP, 'dwr-link-on']]);
  assert.equal(text(doc, 'dwrAssignN'), '1');
  assert.deepEqual([...doc.querySelector('#dwrAssign [data-link="prj:a"]').options].map((o) => [o.value, o.textContent]),
    [['', '저절로 맞추기'], ['242546', `${A} (2026-04-01~)`], ['245852', `${A} (상시)`], ['247920', AIP]]);
  assert.equal(doc.querySelector('#dwrPlan .dwr-links'), null, '계획 탭에는 없다');
  assert.ok(planDaysOf(doc).every((d) => d[1] !== B), '목록에 없는 B 는 짜지 않는다');
  assert.ok(![...doc.querySelectorAll('#dwrPlan [data-day-key="2026-10-01"] option')].some((o) => o.value === 'prj:b'), '날마다 고를 수도 없다');

  // B 에 차단기의 둘째 업무(상시)를 고르면 남고, 그 줄이 짜기에 들며 쓰는 기록이 그 번호·업무명이다.
  change(doc, doc.querySelector('#dwrAssign [data-link="prj:b"]'), '245852');
  assert.deepEqual(store[SHARE_KEY].links, { 'item:AIP': { id: '', name: AIP }, 'prj:b': { id: '245852', name: A } });
  assert.deepEqual(rows()[1], [B, `${A} (상시)`, 'dwr-link-on']);
  assert.equal(text(doc, 'dwrAssignN'), '', '맞는 업무가 없는 줄이 없으면 수도 없다');
  change(doc, doc.querySelector('#dwrPlan [data-day-key="2026-10-01"]'), 'prj:b');
  change(doc, doc.querySelector('#dwrPlan [data-day-content="2026-10-01"]'), '시제품 회의');
  doc.querySelector('#dwrPlan [data-plan="save"]').click();
  for (let i = 0; i < 6; i++) await settle();
  const w = asked.writes.find((d) => d.date === '2026-10-01');
  assert.deepEqual([w.title, w.work, w.content], [A, '245852', '시제품 회의']);
  assert.equal(store[DONE_KEY]['2026-10-01'].rows[0].work, '245852');

  // 첫 칸(저절로 맞추기)은 고른 것을 지운다.
  change(doc, doc.querySelector('#dwrAssign [data-link="prj:b"]'), '');
  assert.deepEqual(store[SHARE_KEY].links, { 'item:AIP': { id: '', name: AIP } });
  assert.deepEqual(rows()[1], [B, '맞는 업무 없음', 'dwr-link-none']);
  // 머리의 다시 읽기는 목록을 다시 읽는다.
  doc.querySelector('#dwrAssign [data-assign="reload"]').click();
  await settle();
  assert.equal(asked.works, 2);
});

test('e-Class 업무 목록을 못 읽으면 까닭(로그인이면 eclass 열기) — 업무명만으로 짠다. workList 가 없으면 칸이 서지 않는다', async () => {
  const { doc, box } = planBox({ works: async () => { throw new AuthError(LOGIN_MESSAGE); } });
  await ready(box);
  assert.match(doc.querySelector('#dwrAssign .dwr-msg.error').textContent, /^e-Class 업무 목록을 읽지 못했습니다 — 로그인이 필요합니다.*eclass 열기$/);
  assert.equal(text(doc, 'dwrAssignN'), '!', '업무할당 탭에 ! — 계획 탭에서도 보인다');
  assert.deepEqual(planDaysOf(doc).map((d) => d[1]), ['SSCB', B, '']);
  const off = planBox();
  await ready(off.box);
  assert.equal(off.doc.getElementById('dwrAssign').innerHTML, '');
  assert.ok(off.doc.getElementById('dwrTabAssign').hidden, '업무할당 탭도 없다');
});

test('짜기 — 근태를 못 읽으면 까닭(로그인이면 eclass 열기). 목표가 없으면 그렇다고 적고, 다 적었으면·HR 이 없으면 칸이 서지 않는다', async () => {
  const { doc, box, tabs } = planBox({ hr: async () => { throw new AuthError(LOGIN_MESSAGE); } });
  await ready(box);
  assert.match(doc.querySelector('#dwrPlan .dwr-msg.error').textContent, /^근태현황을 읽지 못했습니다 — 로그인이 필요합니다.*eclass 열기$/);
  doc.querySelector('#dwrPlan [data-login]').click();
  assert.deepEqual(tabs, ['https://eclass.krs.co.kr/eClassVer4/Home/Index']);

  const none = planBox({ saved: { [SHARE_KEY]: { items: [], goals: {} } } });
  await ready(none.box);
  assert.equal(none.doc.querySelector('#dwrPlan .dwr-plan-none').textContent, '모니터링의 목표 칸에 % 를 넣으면 그 비율에 맞춰 짭니다');
  assert.deepEqual(planDaysOf(none.doc).map((d) => [d[1], d[4]]), [['', '목표 % 를 넣은 업무가 없습니다'], [B, '고압 드라이브 시제품 회의'], ['', '사유에 맞는 업무가 없습니다 — K-Battery Show 참석']]);

  const late = boxWith({ today: '2026-09-30', extra: { workPlan: async () => HRROWS, actions: createDispatcher(), createWriter: () => ({}) } });
  await ready(late.box);
  assert.equal(late.doc.querySelector('#dwrPlan .dwr-plan-span').textContent, '6/30~9/30 · 적지 않은 근무일 없음', '계획 탭이 비어 보이지 않게');
  assert.ok(late.doc.querySelector('#dwrPlan [data-auto="daily"]'), '수동 · 매일은 그래도 선다');
  const off = boxWith();
  await ready(off.box);
  assert.equal(off.doc.getElementById('dwrPlan').innerHTML, '', 'HR·디스패처를 주지 않으면 서지 않는다');
});

test('탭 셋(2026-10-30 "여건 모니털이 계획이랑 탭으로 넣어주고. 업무할당도 탭으로 넣어줘") — 모니터링(기간 · 업무 비율) · 계획(짜기) · 업무할당(e-Class 업무). 고른 탭의 칸만 서고 저장소에 남는다. 짜기가 서지 않으면 탭 줄 없이 모니터링만', async () => {
  const WORKS = [{ id: '242546', name: A, from: '2026-04-01' }];
  const { doc, box, store } = planBox({ works: async () => WORKS });
  await ready(box);
  const tabs = (d) => [...d.querySelectorAll('#dwrTabs [data-tab]')].filter((b) => !b.hidden).map((b) => [b.dataset.tab, b.getAttribute('aria-selected')]);
  const shown = (d) => ['dwrWatch', 'dwrPlan', 'dwrAssign'].filter((id) => !d.getElementById(id).hidden);
  assert.ok(!doc.getElementById('dwrTabs').hidden);
  assert.deepEqual(tabs(doc), [['watch', 'true'], ['plan', 'false'], ['assign', 'false']], '처음엔 모니터링');
  assert.deepEqual(shown(doc), ['dwrWatch']);
  assert.ok(doc.querySelector('#dwrWatch #dwrRanges') && doc.querySelector('#dwrWatch #dwrTop'), '모니터링은 기간 단추와 업무 비율');
  assert.equal(text(doc, 'dwrAssignN'), '1', 'B 는 맞는 업무가 없다 — 업무할당 탭의 수');
  assert.equal(doc.getElementById('dwrAssignN').title, '맞는 e-Class 업무가 없어 짜지 않는 업무 1줄');

  doc.querySelector('#dwrTabs [data-tab="plan"]').click();
  assert.deepEqual(tabs(doc).map((t) => t[1]), ['false', 'true', 'false']);
  assert.deepEqual(shown(doc), ['dwrPlan']);
  assert.equal(store[TAB_KEY], 'plan');
  // 다시 그려도(목표를 바꿔도) 고른 탭 그대로.
  change(doc, doc.querySelector('#dwrTop input[data-goal="prj:b"]'), '25');
  assert.deepEqual(shown(doc), ['dwrPlan']);
  doc.querySelector('#dwrTabs [data-tab="assign"]').click();
  assert.deepEqual(shown(doc), ['dwrAssign']);
  assert.equal(store[TAB_KEY], 'assign');

  // 저장해 둔 탭으로 열린다.
  const again = planBox({ works: async () => WORKS, saved: { [TAB_KEY]: 'plan' } });
  await ready(again.box);
  assert.deepEqual(shown(again.doc), ['dwrPlan']);
  // 짜기가 서지 않으면(HR·디스패처 없음) 탭 줄이 없고 저장해 둔 탭이 계획이어도 모니터링만.
  const off = boxWith({ saved: { myName: '홍길동', rndBook: BOOK, [TAB_KEY]: 'plan' } });
  await ready(off.box);
  assert.ok(off.doc.getElementById('dwrTabs').hidden);
  assert.deepEqual(shown(off.doc), ['dwrWatch']);
});

test('업무할당 탭의 더하기 줄·×(2026-10-30 "업무할당 추가하고 배제하는게 사라졌어") — 더하고 빼면 저장소에 남고 모니터링·업무할당이 따라온다. 그 탭이 서면 모니터링에는 더하기 줄·× 가 없다(목표 % 는 모니터링)', async () => {
  const { doc, box, store } = planBox({ works: async () => [{ id: '242546', name: A, from: '2026-04-01' }] });
  await ready(box);
  assert.equal(doc.querySelector('#dwrTop .dwr-adding'), null, '모니터링에는 더하기 줄이 없다');
  assert.ok(doc.querySelector('#dwrAssign .dwr-assign-add #dwrNewName'), '업무할당 탭 끝에 늘 있다');
  doc.getElementById('dwrNewName').value = 'AIP';
  doc.getElementById('dwrNewRate').value = '6';
  key(doc, doc.getElementById('dwrNewName'), 'Enter');
  assert.deepEqual(store[SHARE_KEY].items, [{ name: 'AIP', rate: 6 }]);
  assert.equal(doc.getElementById('dwrNewName').value, '', '더하면 그 줄을 비운다');
  const names = () => [...doc.querySelectorAll('#dwrAssign .dwr-links li')].map((li) => li.querySelector('.dwr-top-name').textContent + (li.querySelector('[data-del]') ? ' ×' : ''));
  assert.deepEqual(names(), ['SSCB', B, 'AIP ×'], '더한 업무 줄 끝에만 ×');
  assert.equal(doc.querySelector('#dwrTop [data-del]'), null, '모니터링에는 × 가 없다');
  assert.ok(doc.querySelector('#dwrTop li[data-key="item:AIP"] input[data-rate="AIP"]'), '목표 % 는 모니터링에서 고친다');
  // 더하기 줄에 쓰던 글은 다시 그려도(업무를 골라도) 그대로.
  doc.getElementById('dwrNewName').value = 'KR';
  change(doc, doc.querySelector('#dwrAssign [data-link="prj:a"]'), '242546');
  assert.equal(doc.getElementById('dwrNewName').value, 'KR');
  doc.querySelector('#dwrAssign [data-del="AIP"]').click();
  assert.deepEqual(store[SHARE_KEY].items, []);
  assert.deepEqual(names(), ['SSCB', B]);
  assert.equal(doc.querySelector('#dwrTop li[data-key="item:AIP"]'), null);
});

test('매일 자동 저장(2026-10-30 "매일 5시 이후에 자동으로 실행할건지 옵션 넣어줘") — 계획 머리의 수동 · 매일. 매일이면 오후 5시 이후 그날 하루만 저장(작성중) — 제출·밀린 날은 하지 않고 하루 한 번', async () => {
  let hour = 16;
  const now = () => new Date(2026, 9, 27, hour, 30).getTime();
  const { doc, box, store, asked } = planBox({ hr: async () => [...HRROWS, HRROW('2026-10-27')], now });
  await ready(box);
  const auto = () => [...doc.querySelectorAll('#dwrPlan [data-auto]')].map((b) => [b.textContent, b.getAttribute('aria-pressed')]);
  assert.deepEqual(auto(), [['수동', 'true'], ['매일', 'false']], '처음엔 수동');
  hour = 18;
  asked.every();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(asked.writes.length, 0, '수동이면 쓰지 않는다');
  hour = 16;
  doc.querySelector('#dwrPlan [data-auto="daily"]').click();
  for (let i = 0; i < 8; i++) await settle();
  assert.deepEqual(store[AUTO_KEY], { mode: 'daily', last: '' });
  assert.deepEqual(auto().map((a) => a[1]), ['false', 'true']);
  assert.equal(asked.writes.length, 0, '5시 전에는 쓰지 않는다');

  hour = 17;
  asked.every();
  for (let i = 0; i < 12; i++) await settle();
  assert.deepEqual(asked.writes.map((d) => [d.date, d.op]), [['2026-10-27', 'save']], '그날 하루만 저장 — 밀린 10/1·10/2 는 쓰지 않는다');
  assert.match(asked.logs[0].text, /^일일 업무 10\/27 .+ 8시간 저장 \(매일 자동\)$/);
  assert.equal(store[AUTO_KEY].last, '2026-10-27');
  assert.equal(store[DONE_KEY]['2026-10-27'].status, 'saved');
  assert.equal(doc.querySelector('#dwrPlan .dwr-plan-note').textContent, '매일 자동 저장(10/27) — 저장함 1일');
  asked.every();
  for (let i = 0; i < 8; i++) await settle();
  assert.equal(asked.writes.length, 1, '하루 한 번');

  // 매일을 켜 둔 채 5시 넘어 패널을 열면 현황을 받은 뒤에 본다. 오늘이 근무일이 아니면 쓰지 않고 그렇다고 적는다(그날은 다시 보지 않는다).
  const off = planBox({ now: () => new Date(2026, 9, 27, 17, 40).getTime(), saved: { [AUTO_KEY]: { mode: 'daily', last: '2026-10-26' } } });
  await ready(off.box);
  for (let i = 0; i < 12; i++) await settle();
  assert.equal(off.asked.writes.length, 0);
  assert.equal(off.store[AUTO_KEY].last, '2026-10-27');
  assert.equal(off.doc.querySelector('#dwrPlan .dwr-plan-note').textContent, '매일 자동 저장(10/27) — 쓸 날이 아닙니다(이미 적었거나 근무일이 아님)');

  // 로그인이 풀렸으면 그날로 치지 않고 다음에 다시 본다 — 들어간 뒤의 시계에서 오늘을 저장.
  let lost = true;
  const late = planBox({
    hr: async () => [...HRROWS, HRROW('2026-10-27')], now: () => new Date(2026, 9, 27, 17, 40).getTime(), saved: { [AUTO_KEY]: { mode: 'daily', last: '' } },
    api: { fetchDashboard: async () => { if (lost) throw new AuthError(LOGIN_MESSAGE); return { rows: rowsOf(RAW) }; } },
  });
  await ready(late.box);
  for (let i = 0; i < 12; i++) await settle();
  assert.deepEqual([late.asked.writes.length, late.store[AUTO_KEY].last], [0, '']);
  lost = false;
  late.asked.every();
  for (let i = 0; i < 12; i++) await settle();
  assert.deepEqual(late.asked.writes.map((d) => [d.date, d.op]), [['2026-10-27', 'save']]);
  assert.equal(late.store[AUTO_KEY].last, '2026-10-27');
});

test('짤 날은 석 달 앞부터(2026-12-04 "업무를 할당하지 못하면 날짜기관 상관없이 3개월까지는 그냥 볼 수 있게") — 마지막으로 적은 날보다 앞이어도 적지 않은 근무일은 선다. 석 달보다 앞은 아니다', async () => {
  const hr = async () => [HRROW('2026-07-24'), HRROW('2026-07-27'), HRROW('2026-09-28'), HRROW('2026-09-29'), HRROW('2026-10-01')];
  const { doc, box } = planBox({ hr });
  await ready(box);
  assert.deepEqual(planDaysOf(doc).map((d) => d[0]), ['7/27 월', '9/28 월', '10/1 목'], '9/29 는 적었다 · 7/24 는 석 달 밖');
});

test('일부만 외근인 날(2026-12-04 "외근의 경우 외근 따로, 업무 따로") — 외근 줄(외근 시각 · 사유에 맞는 업무 · 내용은 사유)과 업무 줄(나머지 · 목표에 맞춰)로 서고, 한 기록(more)으로 같이 쓴다', async () => {
  const hr = async () => [HRROW('2026-10-01'), HRROW('2026-10-02', { sWorkHour: '', workCodeKindName: '외근', workRsn: '고압 드라이브 시제품 회의', workStatus: '외근(13:00~17:00)' })];
  const { doc, box, store, asked } = planBox({ hr });
  await ready(box);
  assert.deepEqual(planDaysOf(doc), [
    ['10/1 목', 'SSCB', '8', '', `${A} 작업`],
    ['10/2 금', B, '4', '외근', '고압 드라이브 시제품 회의'],
    ['10/2 금', 'SSCB', '4', '외근 외', `${A} 작업`],
  ]);
  assert.equal(doc.querySelector('#dwrPlan .dwr-plan-span').textContent, '7/27~10/27 · 2일', '날 수는 날짜로 센다');
  assert.ok(doc.querySelector('#dwrPlan [data-day-key="2026-10-02~out"]') && doc.querySelector('#dwrPlan [data-day-key="2026-10-02~work"]'));
  // 업무 줄만 고친다 — 외근 줄은 그대로.
  change(doc, doc.querySelector('#dwrPlan [data-day-content="2026-10-02~work"]'), '시험 준비');
  doc.querySelector('#dwrPlan [data-plan="save"]').click();
  for (let i = 0; i < 6; i++) await settle();
  const w = asked.writes.find((d) => d.date === '2026-10-02');
  assert.deepEqual([w.title, w.hours, w.content, w.trip, w.more], [B, 4, '고압 드라이브 시제품 회의', false, [{ title: A, hours: 4, content: '시험 준비' }]], '근무시간 09~18 은 종일 외근일 때만');
  assert.equal(asked.writes.length, 2, '날마다 한 번');
  assert.equal(asked.logs[1].text, `일일 업무 10/2 외근 ${B} 4시간 + SSCB 4시간 저장`);
  assert.deepEqual(store[DONE_KEY]['2026-10-02'].rows.map((r) => [r.id, r.part, r.key, r.hours]), [['2026-10-02~out', 'out', 'prj:b', 4], ['2026-10-02~work', 'work', 'prj:a', 4]]);
  assert.deepEqual(planDaysOf(doc).slice(1).map((d) => [d[1], d[2], d[3]]), [[B, '4', '저장함'], ['SSCB', '4', '저장함']], '저장한 두 줄이 그대로 다시 선다');
});

test('일부만 외근인 날 — 외근 줄의 업무를 못 맞추면 그 날은 쓰지 않고 남긴다. 외근 줄을 두기로 정하면 업무 줄만 쓴다. 예전 꼴로 저장해 둔 날은 한 줄로 읽는다', async () => {
  const hr = async () => [HRROW('2026-10-01'), HRROW('2026-10-02', { sWorkHour: '', workCodeKindName: '외근', workRsn: 'SOC 자문', workStatus: '외근(09:00~11:00)' })];
  const { doc, box, asked } = planBox({ hr });
  await ready(box);
  assert.deepEqual(planDaysOf(doc).slice(1).map((d) => [d[1], d[2], d[4]]), [['', '2', '사유에 맞는 업무가 없습니다 — SOC 자문'], [B, '6', `${B} 작업`]]);
  assert.equal(doc.querySelector('#dwrPlan .dwr-plan-span').textContent, '7/27~10/27 · 1일 (둘 1일)');
  doc.querySelector('#dwrPlan [data-plan="save"]').click();
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(asked.writes.map((d) => d.date), ['2026-10-01']);
  assert.equal(doc.querySelector('#dwrPlan .dwr-plan-note').textContent, '저장함 1일 · 외근·업무 줄의 업무를 못 맞춘 1일은 건너뜀');
  // 외근 줄을 두기로 정하면(사람이) 업무 줄만 쓴다.
  change(doc, doc.querySelector('#dwrPlan [data-day-key="2026-10-02~out"]'), '');
  doc.querySelector('#dwrPlan [data-plan="save"]').click();
  for (let i = 0; i < 6; i++) await settle();
  assert.deepEqual(asked.writes.slice(1).map((d) => [d.date, d.title, d.hours, d.more]), [['2026-10-02', B, 6, undefined]]);

  const old = planBox({ hr, saved: { [DONE_KEY]: { '2026-10-01': { status: 'saved', key: 'prj:b', label: B, title: B, work: '', hours: 8, content: '예전 저장', trip: false, at: 1 } } } });
  await ready(old.box);
  assert.deepEqual(planDaysOf(old.doc)[0], ['10/1 목', B, '8', '저장함', '예전 저장']);
});
