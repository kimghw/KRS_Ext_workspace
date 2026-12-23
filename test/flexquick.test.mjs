// 유연근무 신청 — 출근시간 목록 오른쪽의 통상근무·자주 쓰는 시간대 단추(2026-12-23 사용자 지정: "여기 출근시간 우측에 9시 18시에 대해 통상 근무시간,,
// 클릭하도록 해줘, 그리고 자주 사용하는 시간대도 하나 넣어주고").
//
// 못 박는 것: 당일·전체에서 목록과 단추 둘이 한 줄에 서고(주간에는 없다), 단추를 누른 결과가 목록에서 직접 고른 것과 같다(값·필수 표시·올릴 내용·
// 결재요청 단추). 지금 값과 같은 단추만 켜지고 목록에서 바꾸면 따라간다. 자주 쓰는 시간대는 이미 읽은 신청 내역에서 세고, 화~목·전체에서 못 고르는
// 07:00·11:00 이면 잠긴다. HR 은 흉내 낸다 — **실제 사이트에는 아무것도 보내지 않는다.**
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what) => {
  for (let i = 0; i < 320 && !ok(); i++) await wait(25);
  assert.ok(ok(), `기다렸지만 되지 않았다: ${what}`);
};

const html = fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const { window } = new JSDOM(html, { url: 'https://example.org/' });
const doc = window.document;
for (const g of ['document', 'DOMParser', 'FileReader', 'Element', 'HTMLElement', 'HTMLInputElement']) globalThis[g] = window[g];
globalThis.window = window;

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// 다음 주 월~금 — 지난 날·주말이 아니어야 올릴 수 있다.
const MON = (() => { const d = new Date(); d.setDate(d.getDate() + ((1 - d.getDay() + 7) % 7 || 7)); return d; })();
const day = (n) => { const d = new Date(MON); d.setDate(d.getDate() + n); return ymd(d); };
const [MONDAY, TUESDAY, WEDNESDAY, THURSDAY, FRIDAY] = [0, 1, 2, 3, 4].map(day);

// 신청 내역: 09:00 이 가장 많지만 통상근무라 세지 않는다 → 07:00(두 번)이 자주 쓰는 시간대. 임시저장·주간은 세지 않는다.
const HR = 'https://hr.krs.co.kr';
const flexRow = (n, start, statusCode = '5') => ({
  docNo: `202612-11115-${String(n).padStart(4, '0')}`, statusCode, statusName: { 1: '임시저장', 3: '결재요청', 5: '결재완료' }[statusCode], formId: 'FW', formName: '유연근무 신청',
  workCodeKindName: '유연근무', startDate: '20261201', endDate: '20261201', startTime: start.replace(':', ''), endTime: '1800', reqRsn: '개인 사정',
  reqstDate: '2026-12-01 08:00:00', pgmUrlAd: '/uhr/docappr/apprflex100/view',
});
const hrRows = [flexRow(1, '09:00'), flexRow(2, '09:00'), flexRow(3, '09:00'), flexRow(4, '07:00'), flexRow(5, '07:00', '3'), flexRow(6, '08:30'),
  flexRow(7, '10:00', '1'), flexRow(8, '10:00', '1'), flexRow(9, '10:00', '1'),
  { ...flexRow(10, ''), startDate: 'Weekly', endDate: 'Weekly', startTime: 'Weekly', endTime: 'Weekly' }];
const site = { jobs: [] };
const store = { attendKind: 'flex', myName: '설정이름' };
globalThis.chrome = {
  storage: { local: {
    get: async () => store,
    set: async (obj) => { Object.assign(store, obj); },
    remove: async (keys) => { for (const k of [].concat(keys)) delete store[k]; },
  } },
  runtime: { sendNativeMessage: async () => { throw new Error('no host'); } },
  tabs: {
    get: async (id) => ({ id, url: `${HR}/`, status: 'complete' }),
    create: async () => ({ id: 7, url: `${HR}/`, status: 'complete' }),
    update: async (id) => ({ id }), remove: async () => {}, query: async () => [],
  },
  scripting: {
    executeScript: async ({ func, args }) => {
      if (func.name === 'pageShell') return [{ result: { href: `${HR}/`, shell: true, login: false } }];
      if (func.name === 'frameProbe') return [{ frameId: 1, result: { ready: true } }];
      if (func.name === 'frameRun') { site.jobs.push(args[0]); return [{ result: { ok: false, errors: ['보내지 않는다'], dialogs: [], read: {}, stage: 'done' } }]; }
      if (func.name !== 'pageFetch') return [{ result: null }];
      const path = String(args[0]);
      const ok = (data) => [{ result: { status: 200, url: '', text: JSON.stringify(data) } }];
      if (path === '/api/user') return ok({ loginUserId: '11115', loginUserNm: '김거화' });
      if (path.startsWith('/empmenu/docappr/docapprdocmstremp100')) return ok(hrRows);
      if (path.startsWith('/wrk/')) return ok([]);
      return ok({});
    },
  },
};
globalThis.fetch = async (url, init = {}) => {
  if (init.method === 'POST') throw new Error('모르는 쓰기 주소 ' + url);
  return new Response('<html><body>home</body></html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
};

const { createAttendPanel } = await import('../attendpanel.js');
const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const panel = createAttendPanel({
  $: (id) => doc.getElementById(id), escapeHtml, logEvent: () => {}, ai: () => ({ apiKey: '', cli: false }),
  evidence: { list: async () => [], keep: async () => {}, remove: async () => {} },
});
panel.wire();
const st = panel.state;
const $ = (id) => doc.getElementById(id);
const fire = (node, type) => node.dispatchEvent(new window.Event(type, { bubbles: true }));
const pick = (id, value) => { $(id).value = value; fire($(id), 'change'); };
const quick = () => [...doc.querySelectorAll('#atFields .at-quick button[data-quick]')];
const shown = () => quick().map((b) => [b.textContent, b.dataset.quick, b.classList.contains('active'), b.getAttribute('aria-pressed'), b.disabled]);
const modes = () => [...doc.querySelectorAll('.at-field[data-key="flexMode"] .at-chip')];
const keys = () => [...doc.querySelectorAll('#atFields .at-field')].map((n) => n.dataset.key);
/** 직접 고른 것과 단추로 고른 것을 견줄 화면의 상태 — 값, 필수 표시, 올릴 내용, 결재요청·임시저장 단추. */
const outcome = () => {
  const field = doc.querySelector('.at-field[data-key="flexStart"]');
  return { select: $('at_flexStart').value, form: st.form.flexStart, need: field.classList.contains('need'), bad: field.classList.contains('bad'),
    msg: $('at_flexStart_msg').textContent, line: $('atNeed').textContent, submit: $('atSubmit').disabled, save: $('atSave').disabled };
};

console.log('패널 — 유연근무 출근시간 단추');
await panel.show();
await until(() => st.loadedOnce, '신청 내역');
await until(() => quick()[1]?.textContent === '07:00~16:00', '신청 내역으로 센 자주 쓰는 시간대');

t('당일: 출근시간 목록과 단추 둘이 한 줄(.at-flexq-row)에 나란히 선다 — 단추는 칸(.at-field)이 아니라 칸 목록은 그대로다', () => {
  const row = doc.querySelector('#atFields .at-flexq .at-flexq-row');
  assert.ok(row);
  assert.deepEqual([...row.children].map((n) => n.dataset.key || n.className), ['flexStart', 'at-quick']);
  assert.deepEqual(keys(), ['flexMode', 'dateFrom', 'flexStart', 'purpose']);
  assert.deepEqual(quick().map((b) => b.className.split(' ')), [['at-chip'], ['at-chip']], '기존 칩 모양');
  assert.equal(doc.querySelector('.at-quick').getAttribute('role'), 'group');
});
pick('at_dateFrom', MONDAY);   // 날짜의 기본은 오늘이다 — 화~목이면 07:00 이 잠기므로 월요일로 둔다
t('자주 쓰는 시간대는 이미 읽은 신청 내역에서 센다 — 09:00·임시저장·주간은 빼고 07:00(두 번)', () => {
  assert.deepEqual(shown(), [['통상근무', '09:00', false, 'false', false], ['07:00~16:00', '07:00', false, 'false', false]]);
  assert.equal(quick()[0].title, '통상근무 09:00 ~ 18:00');
  assert.equal(quick()[1].title, '자주 쓰는 시간대 07:00 ~ 16:00');
});

pick('at_dateFrom', MONDAY);
$('at_purpose').value = '개인 사정';
fire($('at_purpose'), 'input');
const empty = outcome();
quick()[0].click();
const byButton = outcome();
t('통상근무를 누르면 목록이 09:00 ~ 18:00 이 되고 그 단추가 켜진다 — 필수 표시가 걷히고 결재요청이 풀린다', () => {
  assert.deepEqual([empty.need, empty.submit], [true, true], '누르기 전에는 출근시간이 비어 있다');
  assert.deepEqual([byButton.select, byButton.form, byButton.need, byButton.submit], ['09:00', '09:00', false, false]);
  assert.match(byButton.line, /09:00 ~ 18:00 · 개인 사정$/);
  assert.deepEqual(shown().map((s) => s[2]), [true, false]);
  assert.equal(quick()[0].getAttribute('aria-pressed'), 'true');
});
pick('at_flexStart', '');
pick('at_flexStart', '09:00');
t('단추로 고른 것과 목록에서 직접 고른 것의 화면이 같다(값·필수 표시·올릴 내용·결재요청·임시저장)', () => {
  assert.deepEqual(outcome(), byButton);
  assert.deepEqual(shown().map((s) => s[2]), [true, false], '목록에서 골라도 같은 단추가 켜진다');
});
quick()[1].click();
t('자주 쓰는 시간대를 누르면 그 시간(07:00 ~ 16:00)이 되고 켜짐이 옮겨 간다 — 월요일이라 고를 수 있다', () => {
  assert.deepEqual([$('at_flexStart').value, st.form.flexStart], ['07:00', '07:00']);
  assert.deepEqual(shown().map((s) => s[2]), [false, true]);
  assert.equal($('atSubmit').disabled, false);
});
pick('at_flexStart', '09:30');
t('목록에서 다른 시간을 고르면 두 단추가 다 꺼진다', () => assert.deepEqual(shown().map((s) => s[2]), [false, false]));

pick('at_flexStart', '07:00');
pick('at_dateFrom', TUESDAY);
t('화요일로 옮기면 07:00 단추가 잠기고(목록과 같다) 값이 07:00 이어도 켜 보이지 않는다 — 목록 칸은 붉게 알린다', () => {
  assert.deepEqual(shown(), [['통상근무', '09:00', false, 'false', false], ['07:00~16:00', '07:00', false, 'false', true]]);
  assert.equal($('at_flexStart').querySelector('option[value="07:00"]').disabled, true);
  assert.match(quick()[1].title, /월·금요일 당일에만 고를 수 있습니다$/);
  assert.equal(outcome().bad, true);
  quick()[1].click();
  assert.equal(st.form.flexStart, '07:00', '잠긴 단추는 눌러도 아무 일이 없다');
  quick()[0].click();
  assert.deepEqual([st.form.flexStart, outcome().bad, $('atSubmit').disabled], ['09:00', false, false], '통상근무는 화요일에도 된다');
});
t('수·목도 잠기고 금요일이면 다시 풀린다', () => {
  for (const d of [WEDNESDAY, THURSDAY]) {
    pick('at_dateFrom', d);
    assert.equal(quick()[1].disabled, true, d);
  }
  pick('at_dateFrom', FRIDAY);
  assert.equal(quick()[1].disabled, false);
  quick()[1].click();
  assert.equal(st.form.flexStart, '07:00');
});

modes()[1].click();
await wait(80);   // 근무시간표를 읽고 끝나기를 기다린다
t('주간은 요일 다섯 칸 그대로다 — 단추가 없다', () => {
  assert.deepEqual(keys(), ['flexMode', 'flexMon', 'flexTue', 'flexWed', 'flexThu', 'flexFri']);
  assert.equal(doc.querySelector('#atFields .at-quick'), null);
  assert.equal(doc.querySelector('#atFields .at-flexq'), null);
});
modes()[2].click();
t('전체: 출근시간 하나와 단추 둘 — 07:00 은 다섯 요일에 다 있지 않아 잠기고, 통상근무로 고를 수 있다', () => {
  assert.deepEqual(keys(), ['flexMode', 'flexStart']);
  assert.deepEqual(shown().map((s) => s[4]), [false, true]);
  quick()[0].click();
  assert.deepEqual([st.form.flexStart, $('atSubmit').disabled], ['09:00', false]);
  assert.equal($('atNeed').textContent, '올릴 내용 — 유연근무 주간 월~금 09:00 ~ 18:00');
  assert.deepEqual(shown().map((s) => s[2]), [true, false]);
});
modes()[0].click();
t('당일로 돌아오면 단추도 돌아온다', () => {
  assert.deepEqual(keys(), ['flexMode', 'dateFrom', 'flexStart', 'purpose']);
  assert.equal(quick().length, 2);
});
t('HR 에는 아무것도 보내지 않았다', () => assert.equal(site.jobs.length, 0));

console.log(`\n통과 ${pass}건`);
process.exit(0);
