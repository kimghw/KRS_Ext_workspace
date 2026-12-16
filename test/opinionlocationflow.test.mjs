import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createConsultBox } from '../gmconsultbox.js';
import { addFiles, addWork, blankConsult } from '../src/consult.js';
import { unzipEntries } from '../src/officetext.js';
import { mountReview } from '../src/opinionreview.js';
import { fromDataUrl } from '../doctext/core.js';

// 패널과 검토 탭을 별개 문서로 두고 실제 포트처럼 값의 복사본을 다음 틱에 전달한다.
function fakeChrome(t) {
  let onConnect, tab;
  globalThis.chrome = {
    runtime: { onConnect: { addListener: f => { onConnect = f; } }, getURL: path => 'chrome-extension://ext/' + path },
    tabs: {
      query: async () => [],
      create: async ({ url }) => (tab = { id: 1, url }),
      get: async () => tab,
      update: async () => tab,
    },
  };
  t.after(() => { delete globalThis.chrome; });
  return {
    get url() { return tab?.url; },
    connect() {
      const name = 'opinion-review:' + tab.url.split('#')[1];
      const listeners = [];
      const port = i => ({
        name, sender: { tab },
        onMessage: { addListener: f => { listeners[i] = f; } },
        onDisconnect: { addListener() {} },
        postMessage(message) {
          const copy = structuredClone(message);
          queueMicrotask(() => listeners[1 - i](copy));
        },
      });
      onConnect(port(0));
      return port(1);
    },
  };
}

test('검토 탭 재검증 후 최종 확인된 위치만 자동 보정하고 패널·DOCX·통합 HTML에 반영한다', async t => {
  const fake = fakeChrome(t);
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const wait = fn => t.waitFor(fn, { timeout: 10_000 });
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const page = new JSDOM('<div id="app"></div>').window;
  t.after(() => { panel.close(); page.close(); });
  const $ = s => panel.document.querySelector(s);
  const q = s => page.document.querySelector(s);
  const files = [['첫째.txt', '표 1 다른 건의 내용'], ['둘째.txt', '표 2 측정값과 단위']].map(([name, text]) => ({
    name, consult: 'works', type: 'text/plain', size: Buffer.byteLength(text),
    dataUrl: 'data:text/plain;base64,' + Buffer.from(text).toString('base64'),
  }));
  const consult = blankConsult();
  consult.edited = true;
  addFiles(consult, 'works', files.map(f => ({ src: f.name, size: f.size })));
  addWork(consult, { report: '본문 없는 양식' });
  const work = { draft: {}, consult, files };
  const requests = [];
  const final = Promise.withResolvers();
  t.after(() => final.resolve());
  const askLocation = async (input, views) => {
    const { rows, phase } = JSON.parse(input.split('\n')[0]);
    requests.push({ rows, phase, input, views });
    if (phase === 'final') await final.promise;
    const checks = rows.map(({ n, location }) => n === 7 && location !== '표 2'
      ? { n, state: 'error', reason: '측정값은 표 2에 있습니다.', suggestion: '표 2' }
      : { n, state: 'matched', reason: '해당 위치에 근거가 있습니다.', suggestion: '' });
    return { data: { checks } };
  };
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', work }), askLocation });
  box.update();
  $('[data-op="manual"]').click();
  await wait(() => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  const [first, second, empty] = work.consult.works;
  const unchanged = structuredClone(first.opinion);
  const template = structuredClone(empty.opinion);
  const before = structuredClone(second.opinion.form);
  const [original, originalQuestion] = before.areas[1][1][1];
  assert.notEqual(original, '표 2');
  assert.equal(requests.length, 0, '기본 문항으로 시작하면 기기에서만 대조한다');
  const select = (op, value) => {
    const el = $(`[data-op="${op}"]`);
    el.value = value;
    el.dispatchEvent(new panel.Event('change', { bubbles: true }));
  };
  select('case', '1');
  select('area', '1');
  assert.match($('[data-check-text]').textContent, /위치만 대조.*질문 검증 0\/25/);
  assert.equal($('[data-op="verify"]').textContent, '검증 시작');
  assert.ok($('[data-check-issues]').hidden);
  $('[data-op="review"]').click();
  await wait(() => assert.ok(fake.url));
  mountReview({ doc: page.document, connect: fake.connect });
  const selected = () => q('[data-case][aria-pressed="true"]').dataset.case;
  await wait(() => assert.equal(selected(), second.id));
  q(`[data-case="${empty.id}"]`).click();
  assert.equal(q('[data-act="verify"]').disabled, true, '본문이 없는 양식은 대조할 수 없다');
  assert.match(q('[data-summary]').textContent, /원문 없음.*미검증/);
  q(`[data-case="${first.id}"]`).click();
  assert.equal(selected(), first.id);
  $('[data-op="review"]').click();
  await wait(() => assert.equal(selected(), second.id, '이미 열린 탭도 패널이 고른 건으로 돌아간다'));

  const seventh = field => q(`[data-f="${field}"][data-a="1"][data-n="1"]`);
  q('[data-act="verify"]').click();
  // 다른 문항의 불확실한 위치를 추가로 대조할 수도 있다. 새 위치를 검증하는 요청으로 구별한다.
  const candidate = () => requests.find(r => r.phase === 'final');
  await wait(() => assert.ok(candidate(), '7번의 대체 위치를 자동으로 최종 검증해야 한다'));
  assert.deepEqual(requests[0].rows, before.areas.flatMap(([, pairs]) => pairs)
    .map(([location, question], i) => ({ n: i + 1, location, question })));
  assert.match(requests[0].input, /표 2 측정값과 단위/);
  assert.deepEqual(candidate().rows, [{ n: 7, location: '표 2', question: originalQuestion }]);
  assert.match(candidate().input, /표 2 측정값과 단위/);
  assert.doesNotMatch(candidate().input, /측정값은 표 2에 있습니다/, '최종 검증에 이전 판정을 알려주지 않는다');
  assert.deepEqual(second.opinion.form, before, '최종 확인 전에는 위치를 덮어쓰지 않는다');
  assert.equal(seventh('location').value, original);
  assert.equal($('[data-op-field="location"][data-num="1"]').value, original);
  await wait(() => assert.match(q('[data-summary]').textContent, /최종 검증 중/));
  assert.ok(q('[data-act="verify"]').disabled);
  assert.ok($('[data-op="verify"]').disabled);
  select('case', '0');
  assert.match($('[data-check-note]').textContent, /자문 2번 검증 중/);
  select('case', '1');
  select('area', '1');
  assert.match($('[data-check-text]').textContent, /최종 검증 중.*1문항/);
  final.resolve();
  await wait(() => assert.equal(seventh('location').value, '표 2'));
  await wait(() => assert.equal(q('[data-result="7"]').dataset.state, 'matched'));
  await wait(() => assert.equal($('[data-op-field="location"][data-num="1"]').value, '표 2'));
  assert.equal(second.opinion.check.rows[6].previousLocation, original);
  assert.equal(q('[data-act="suggest"][data-n="7"]'), null);
  assert.match(q('[data-summary]').textContent, /검증 완료 25\/25.*근거 부족/);
  assert.match($('[data-check-text]').textContent, /검증 완료 25\/25.*근거 부족/);
  assert.equal($('[data-op="verify"]').textContent, '다시 검사');
  const issues = $('[data-check-issues]');
  assert.ok(!issues.hidden && !issues.open);
  issues.querySelector('summary').click();
  assert.ok(issues.open);
  const problems = second.opinion.check.rows.filter(r => ['review', 'error'].includes(r.state));
  const reasons = [...issues.querySelectorAll('li')];
  assert.equal(reasons.length, problems.length);
  for (const [i, r] of problems.entries()) {
    assert.ok(reasons[i].textContent.startsWith(r.n + '번'));
    assert.ok(reasons[i].textContent.includes(r.reason), '선택한 영역 이외의 사유도 모두 표시한다');
  }
  const corrected = structuredClone(before);
  corrected.areas[1][1][1][0] = '표 2';
  assert.deepEqual(second.opinion.form, corrected, '질문과 나머지 24개 위치를 보존한다');

  // 질문 수정이 별도 첨부 갱신을 일으키기 전에 보정만으로 새 파일이 생성되는지 확인한다.
  const bytes = id => {
    const row = work.consult.files.find(f => f.opinionFor === id);
    return fromDataUrl(work.files.find(f => f.name === row.src).dataUrl);
  };
  const decode = b => new TextDecoder().decode(b);
  async function checkAttachments(question) {
    await wait(() => assert.equal(box.attachmentIssue(), ''));
    const forms = JSON.parse(/id="opinionForms">([^<]+)</.exec(decode(bytes('all')))[1]);
    assert.deepEqual(forms[0].areas, unchanged.form.areas);
    assert.deepEqual(forms[1].areas[1][1][1], ['표 2', question]);
    assert.deepEqual(forms[2].areas, template.form.areas);
    const parts = await unzipEntries(bytes(second.id), { want: ['word/document.xml', 'word/comments.xml'] });
    assert.ok(decode(parts.get('word/document.xml')).includes(question));
    const xml = new page.DOMParser().parseFromString(decode(parts.get('word/comments.xml')), 'application/xml');
    const memo = [...xml.getElementsByTagName('w:comment')].find(el => el.getAttribute('w:id') === '6');
    assert.equal(memo?.textContent, '표 2', '7번 문항의 Word 메모');
  }
  await checkAttachments(originalQuestion);

  const startEdit = requests.length;
  const question = '측정값의 단위가 명확한가?';
  const el = seventh('question');
  el.focus();
  el.value = question;
  el.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  assert.match(q('[data-summary]').textContent, /검증 대기 24\/25/);
  await wait(() => assert.ok(requests.length > startEdit));
  await wait(() => assert.equal(q('[data-result="7"]').dataset.state, 'matched'));
  for (const request of requests.slice(startEdit)) {
    assert.deepEqual(request.rows, [{ n: 7, location: '표 2', question }]);
  }
  assert.equal(page.document.activeElement, el);
  await wait(() => assert.equal($('[data-op-field="question"][data-num="1"]').value, question));
  assert.deepEqual(first.opinion, unchanged);
  assert.deepEqual(empty.opinion, template);
  for (const { input, views } of requests) {
    assert.doesNotMatch(input, /다른 건의 내용|본문 없는 양식/);
    assert.deepEqual(views, []);
  }
  await checkAttachments(question);
});
