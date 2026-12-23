import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { blankOpinion } from '../src/opiniondraft.js';
import { mountReview } from '../src/opinionreview.js';

function fixture() {
  const { window } = new JSDOM('<div id="app"></div>');
  const doc = window.document;
  const sent = [];
  let receive;
  const port = {
    onMessage: { addListener: (f) => { receive = f; } },
    onDisconnect: { addListener() {} },
    postMessage: (m) => sent.push(m),
  };
  mountReview({ doc, connect: () => port });
  const works = [1, 2].map(no => ({
    id: 'w' + no, no, files: [{ key: 'f' + no, name: no + '.txt' }],
    form: blankOpinion({ report: '보고서 ' + no }),
  }));
  const rows = Array.from({ length: 25 }, (_, i) => ({ n: i + 1, state: 'matched', reason: '원문에 있습니다.' }));
  rows[6] = { n: 7, state: 'error', reason: '표 999가 없습니다.', suggestion: '표 1' };
  rows[7] = { n: 8, state: 'review', reason: '<그림> 번호를 확인하세요.' };
  rows[8] = { n: 9, state: 'pending' };
  const check = works[1].check = { rows, note: '본문 일부만 읽었습니다.', spread: '자료별 문항 수를 확인하세요.' };
  const push = (focusId) => {
    const next = structuredClone(works);
    const c = next[1].check;
    for (const row of c.rows) row.checked ??= row.state !== 'pending';
    c.checked = c.rows.filter(r => r.checked).length;
    c.status = c.busy ? 'running' : c.status || (c.checked === 25 ? 'complete' : 'pending');
    receive({ op: 'state', card: '자문', editable: true, works: next, focusId });
  };
  push('w2');
  return { window, doc, sent, works, check, push, q: s => doc.querySelector(s) };
}

test('패널에서 고른 건으로 열고 검증 요약과 제안을 표시한다. 제안 적용과 재검증은 패널에 요청한다', () => {
  const { q, sent, check, push } = fixture();
  assert.equal(q('[aria-pressed="true"]').dataset.case, 'w2');
  assert.equal(q('[data-summary]').textContent, '질문·위치 검증 대기 24/25 · 일치 22 · 근거 부족 1 · 위치 오류 1 · 미검증 1');
  assert.equal(q('[data-note]').textContent, check.note);
  assert.equal(q('[data-spread]').textContent, check.spread);
  assert.match(q('[data-result="7"]').textContent, /표 999가 없습니다/);
  assert.match(q('[data-result="8"]').textContent, /<그림>/);
  const apply = q('[data-act="suggest"]');
  assert.match(apply.textContent, /표 1/);
  apply.click();
  assert.deepEqual(sent.at(-1), { op: 'suggest', id: 'w2', n: 7, suggestion: '표 1' });
  q('[data-act="verify"]').click();
  assert.deepEqual(sent.at(-1), { op: 'verify', id: 'w2' });
  q('[data-act="verify"]').click();
  assert.equal(sent.filter(m => m.op === 'verify').length, 1, '패널 응답 전 연타를 막는다');
  check.busy = true;
  push();
  assert.ok(q('[data-act="verify"]').disabled);
  assert.ok(!q('[data-body]').disabled);
  assert.equal(q('[data-act="suggest"]'), null, '재검증 중에는 이전 제안을 적용하지 않는다');
  q('[data-act="word"]').click();
  assert.deepEqual(sent.at(-1), { op: 'word', id: 'w2' });
  q('[data-case="w1"]').click();
  push();
  assert.equal(q('[aria-pressed="true"]').dataset.case, 'w1');
  assert.ok(q('.rv-verify').hidden, '검증 데이터가 없는 예전 카드');
  assert.equal(q('[data-result]:not([hidden])'), null);
  push('w2');
  assert.equal(q('[aria-pressed="true"]').dataset.case, 'w2');
});

test('원문 위치만 대조한 상태와 검증 실패, 전체 검증 뒤 근거가 부족한 문항을 구분한다', () => {
  const { q, check, push } = fixture();
  const button = q('[data-act="verify"]');
  const summary = q('[data-summary]');
  check.status = 'local';
  check.rows.forEach(r => Object.assign(r, { state: 'review', checked: false, suggestion: '' }));
  push();
  assert.match(summary.textContent, /위치만 대조.*질문 검증 0\/25.*미검증 25/);
  assert.doesNotMatch(summary.textContent, /근거 부족|완료/);
  assert.equal(q('[data-result="2"]').dataset.state, 'pending');
  assert.equal(button.textContent, '검증 시작');
  check.status = 'failed';
  check.rows[0] = { n: 1, state: 'matched', checked: true };
  push();
  assert.match(summary.textContent, /검증 실패.*1\/25.*일치 1 · 미검증 24/);
  assert.equal(button.textContent, '다시 시도');
  assert.equal(button.disabled, false);
  check.status = 'complete';
  check.rows.forEach(r => Object.assign(r, { state: r.n <= 18 ? 'matched' : 'review', checked: true }));
  push();
  assert.match(summary.textContent, /검증 완료 25\/25.*일치 18 · 근거 부족 7/);
  assert.equal(button.textContent, '다시 검사');
  assert.equal(button.disabled, false);
});

test('인용 없이 묻는 질문과 작성 중인 내용은 자문 건별로 분리하고 양식 교체 시 초기화한다', () => {
  const { window, doc, q, sent, works, push } = fixture();
  const input = q('[data-agent="input"]');
  const send = q('[data-agent="send"]');
  q('[data-agent="toggle"]').click();
  assert.equal(doc.activeElement, input);
  assert.equal(send.disabled, true);
  input.value = '본문의 주요 쟁점은?';
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
  q('[data-case="w1"]').click();
  assert.equal(input.value, '');
  q('[data-case="w2"]').click();
  assert.equal(input.value, '본문의 주요 쟁점은?');
  send.click();
  const request = sent.at(-1);
  assert.equal(request.op, 'askQuestion');
  assert.equal(request.id, 'w2');
  assert.equal(request.citation.n, 0);
  assert.equal(request.citation.question, undefined);
  works[1].version = 'new';
  push();
  assert.equal(input.value, '');
  assert.equal(input.disabled, false);
  q('[data-agent="toggle"]').click();
  assert.equal(q('#rv-chat').hidden, true);
  window.close();
});

test('검토 위치와 질문 편집 중에는 해당 행의 예전 판정을 숨기고, 결과가 와도 커서를 유지한다', () => {
  const { window, doc, q, check, works, push } = fixture();
  const edit = (field, value) => {
    const el = q(`[data-f="${field}"][data-a="1"][data-n="1"]`);
    el.focus();
    el.value = value;
    el.setSelectionRange(1, 1);
    el.dispatchEvent(new window.Event('input', { bubbles: true }));
    return el;
  };
  const loc = edit('location', '표 2');
  loc.click();
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  assert.equal(q('[data-act="suggest"]'), null);
  assert.equal(q('[data-result="8"]').dataset.state, 'review');
  assert.equal(q('[data-spread]').textContent, '');
  push(); // 편집 전의 결과가 늦게 도착
  assert.equal(q('[data-act="suggest"]'), null);
  assert.equal(loc.value, '표 2');
  assert.match(q('[data-agent="meta"]').textContent, /표 2$/);
  works[1].form.areas[1][1][1][0] = '표 2';
  check.rows[6] = { n: 7, state: 'matched', reason: '표 2를 찾았습니다.' };
  push();
  assert.equal(q('[data-result="7"]').dataset.state, 'matched');
  assert.equal(doc.activeElement, loc);
  assert.equal(loc.selectionStart, 1);
  edit('question', '변경된 표의 제목이 맞는가?');
  push();
  assert.equal(q('[data-agent="quote"]').textContent, '변경된 표의 제목이 맞는가?');
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  assert.doesNotMatch(q('[data-result="7"]').textContent, /표 2를 찾았습니다/);
});

test('탭에서 편집 중인 질문은 보호하고 다른 창으로 포커스가 옮겨 가면 수정 사항을 반영한다', () => {
  const { doc, q, works, push, sent } = fixture();
  const field = q('[data-f="question"][data-a="1"][data-n="1"]');
  field.focus();
  field.value = '편집 중인 문항';
  push();
  assert.equal(field.value, '편집 중인 문항');
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');

  doc.hasFocus = () => false;
  works[1].form.areas[1][1][1][1] = '판정 기준을 제시하였는가?';
  push();
  assert.equal(doc.activeElement, field);
  assert.equal(field.value, '판정 기준을 제시하였는가?');
  assert.deepEqual(sent, [{ op: 'hello' }]);
});

test('자동 재검증 중 남은 문항 수가 바뀌어도 편집을 유지하고 완료 후 전체 재검증을 허용한다', () => {
  const { window, doc, q, sent, works, check, push } = fixture();
  const field = q('[data-f="location"][data-a="1"][data-n="1"]');
  const verify = q('[data-act="verify"]');
  field.focus();
  check.busy = check.rechecking = true;
  push();
  assert.equal(verify.textContent, '검증 중…');
  assert.ok(verify.disabled);
  assert.match(q('[data-summary]').textContent, /검증 중 24\/25.*1문항 남음/);
  assert.match(q('[data-result="9"]').textContent, /재검증 중/);
  assert.ok(!q('[data-body]').disabled);
  assert.equal(doc.activeElement, field);

  field.value = '표 2';
  field.setSelectionRange(1, 1);
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(sent.at(-1).op, 'set');
  assert.match(q('[data-summary]').textContent, /검증 중 23\/25.*2문항 남음/);
  works[1].form.areas[1][1][1][0] = field.value;
  check.rows[6] = { n: 7, state: 'pending' };
  check.rows[8] = { n: 9, state: 'matched' };
  push();
  assert.match(q('[data-summary]').textContent, /검증 중 24\/25.*1문항 남음/);
  check.rows[6] = { n: 7, state: 'matched' };
  check.busy = check.rechecking = false;
  push();
  assert.equal(doc.activeElement, field);
  assert.equal(field.selectionStart, 1);
  assert.match(q('[data-summary]').textContent, /검증 완료 25\/25/);
  assert.equal(verify.textContent, '다시 검사');
  verify.click();
  assert.deepEqual(sent.at(-1), { op: 'verify', id: 'w2' });
});

test('대체 위치 탐색과 최종 검증을 구분하고 포커스가 있는 칸에도 검증한 위치를 반영한다', () => {
  const { doc, q, check, works, push, sent } = fixture();
  const verify = q('[data-act="verify"]');
  const field = q('[data-f="location"][data-a="1"][data-n="1"]');
  const result = q('[data-result="7"]');
  const pair = works[1].form.areas[1][1][1];
  const previousLocation = pair[0] = '본문·부록';
  check.busy = check.rechecking = true;
  check.phase = 'repair';
  check.rows[6] = { n: 7, state: 'pending' };
  push();
  assert.match(q('[data-summary]').textContent, /원문에서 대체 위치 찾는 중/);
  assert.match(result.textContent, /대체 위치/);
  field.focus();
  field.setSelectionRange(1, 3, 'backward');
  check.phase = 'final';
  push();
  assert.match(q('[data-summary]').textContent, /최종 검증 중/);
  assert.match(result.textContent, /최종 검증 중/);
  assert.equal(field.value, previousLocation);
  assert.doesNotMatch(result.textContent, /자동 보정/);

  check.busy = check.rechecking = false;
  pair[0] = '표 12';
  check.rows[6] = { n: 7, state: 'matched', previousLocation, reason: '근거를 확인했습니다.' };
  check.rows[8] = { n: 9, state: 'matched', previousLocation: '' };
  works[1].form.areas[1][1][3][0] = '제3장';
  push();
  assert.match(result.textContent, /자동 보정.*본문·부록 → 표 12/);
  assert.match(q('[data-result="9"]').textContent, /자동 보정.*빈칸 → 제3장/);
  assert.equal(field.value, pair[0]);
  assert.equal(doc.activeElement, field);
  assert.deepEqual([field.selectionStart, field.selectionEnd, field.selectionDirection], [1, 3, 'backward']);
  assert.equal(verify.textContent, '다시 검사');
  assert.match(verify.title, /최종 검증을 통과한 위치만 자동 보정/);
  assert.deepEqual(sent, [{ op: 'hello' }], '보정 결과를 새 편집으로 되돌려 보내지 않는다');
});

test('자동 보정 전 직접 고친 위치가 있으면 늦은 결과로 덮어쓰지 않는다', () => {
  const { window, q, check, works, push } = fixture();
  const field = q('[data-f="location"][data-a="1"][data-n="1"]');
  const previousLocation = field.value;
  field.focus();
  field.value = '제2장';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  works[1].form.areas[1][1][1][0] = '표 12';
  check.rows[6] = { n: 7, state: 'matched', previousLocation };
  push();
  assert.equal(field.value, '제2장');
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  assert.doesNotMatch(q('[data-result="7"]').textContent, /자동 보정/);
});
