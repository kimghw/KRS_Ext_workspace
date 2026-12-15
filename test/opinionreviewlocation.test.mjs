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
  const push = (focusId) => receive(structuredClone({ op: 'state', card: '자문', editable: true, works, focusId }));
  push('w2');
  return { window, doc, sent, works, check, push, q: s => doc.querySelector(s) };
}

test('패널에서 고른 건으로 열고 검증 요약과 제안을 표시한다. 제안 적용과 재검증은 패널에 요청한다', () => {
  const { q, sent, check, push } = fixture();
  assert.equal(q('[aria-pressed="true"]').dataset.case, 'w2');
  assert.equal(q('[data-summary]').textContent, '위치 확인 22개 · 확인 필요 1개 · 위치 오류 1개 · 미검증 1개');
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
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  assert.equal(q('[data-act="suggest"]'), null);
  assert.equal(q('[data-result="8"]').dataset.state, 'review');
  assert.equal(q('[data-spread]').textContent, '');
  push(); // 편집 전의 결과가 늦게 도착
  assert.equal(q('[data-act="suggest"]'), null);
  assert.equal(loc.value, '표 2');
  works[1].form.areas[1][1][1][0] = '표 2';
  check.rows[6] = { n: 7, state: 'matched', reason: '표 2를 찾았습니다.' };
  push();
  assert.equal(q('[data-result="7"]').dataset.state, 'matched');
  assert.equal(doc.activeElement, loc);
  assert.equal(loc.selectionStart, 1);
  edit('question', '변경된 표의 제목이 맞는가?');
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  assert.doesNotMatch(q('[data-result="7"]').textContent, /표 2를 찾았습니다/);
});
