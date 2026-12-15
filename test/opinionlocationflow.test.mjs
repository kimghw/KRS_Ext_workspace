import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { createConsultBox } from '../gmconsultbox.js';
import { addFiles, blankConsult } from '../src/consult.js';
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

test('선택한 건의 검토 탭에서 위치를 재검증하고 제안과 질문 수정을 반영한다', async t => {
  const fake = fakeChrome(t);
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const wait = fn => t.waitFor(fn, { timeout: 10_000 });
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const page = new JSDOM('<div id="app"></div>').window;
  const $ = s => panel.document.querySelector(s);
  const q = s => page.document.querySelector(s);
  const files = [['첫째.txt', '표 1 다른 건의 내용'], ['둘째.txt', '표 2 측정값과 단위']].map(([name, text]) => ({
    name, consult: 'works', type: 'text/plain', size: Buffer.byteLength(text),
    dataUrl: 'data:text/plain;base64,' + Buffer.from(text).toString('base64'),
  }));
  const consult = blankConsult();
  consult.edited = true;
  addFiles(consult, 'works', files.map(f => ({ src: f.name, size: f.size })));
  const work = { draft: {}, consult, files };
  const requests = [];
  const askLocation = async (input, views) => {
    const { rows } = JSON.parse(input.split('\n')[0]);
    requests.push({ rows, input, views });
    const checks = rows.map(({ n, location }) => n === 7 && location !== '표 2'
      ? { n, state: 'error', reason: '측정값은 표 2에 있습니다.', suggestion: '표 2' }
      : { n, state: 'matched', reason: '해당 위치에 근거가 있습니다.', suggestion: '' });
    return { data: { checks } };
  };
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', work }), askLocation });
  box.update();
  $('[data-op="manual"]').click();
  await wait(() => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  const [first, second] = work.consult.works;
  const unchanged = structuredClone(first.opinion);
  const before = structuredClone(second.opinion.form);
  assert.equal(requests.length, 0, '기본 문항으로 시작하면 기기에서만 대조한다');
  const select = (op, value) => {
    const el = $(`[data-op="${op}"]`);
    el.value = value;
    el.dispatchEvent(new panel.Event('change', { bubbles: true }));
  };
  select('case', '1');
  select('area', '1');
  $('[data-op="review"]').click();
  await wait(() => assert.ok(fake.url));
  mountReview({ doc: page.document, connect: fake.connect });
  const selected = () => q('[data-case][aria-pressed="true"]').dataset.case;
  await wait(() => assert.equal(selected(), second.id));
  q(`[data-case="${first.id}"]`).click();
  assert.equal(selected(), first.id);
  $('[data-op="review"]').click();
  await wait(() => assert.equal(selected(), second.id, '이미 열린 탭도 패널이 고른 건으로 돌아간다'));

  q('[data-act="verify"]').click();
  await wait(() => assert.ok(q('[data-act="suggest"][data-n="7"]')));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].rows.length, 25);
  assert.match(requests[0].input, /표 2 측정값과 단위/);
  assert.doesNotMatch(requests[0].input, /다른 건의 내용/);
  assert.deepEqual(requests[0].views, []);
  assert.deepEqual(second.opinion.form, before, '검증만으로는 문항을 바꾸지 않는다');
  assert.match($('[data-check-row="7"]').textContent, /표 2/);

  const seventh = field => q(`[data-f="${field}"][data-a="1"][data-n="1"]`);
  q('[data-act="suggest"][data-n="7"]').click();
  await wait(() => assert.equal(seventh('location').value, '표 2'));
  await wait(() => assert.equal(q('[data-result="7"]').dataset.state, 'matched'));
  assert.equal($('[data-op-field="location"][data-num="1"]').value, '표 2');
  assert.deepEqual(requests[1].rows, [{ n: 7, location: '표 2', question: before.areas[1][1][1][1] }]);

  const question = '측정값의 단위가 명확한가?';
  const el = seventh('question');
  el.focus();
  el.value = question;
  el.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.equal(q('[data-result="7"]').dataset.state, 'pending');
  await wait(() => assert.equal(requests.length, 3));
  await wait(() => assert.equal(q('[data-result="7"]').dataset.state, 'matched'));
  assert.deepEqual(requests[2].rows, [{ n: 7, location: '표 2', question }]);
  assert.equal(page.document.activeElement, el);
  assert.equal($('[data-op-field="question"][data-num="1"]').value, question);
  assert.deepEqual(first.opinion, unchanged);

  // 상태 문구에 의존하지 않고 실제 첨부의 문항과 Word 메모를 확인한다.
  await wait(() => assert.equal(box.attachmentIssue(), ''));
  const bytes = id => {
    const row = work.consult.files.find(f => f.opinionFor === id);
    return fromDataUrl(work.files.find(f => f.name === row.src).dataUrl);
  };
  const decode = b => new TextDecoder().decode(b);
  const forms = JSON.parse(/id="opinionForms">([^<]+)</.exec(decode(bytes('all')))[1]);
  assert.deepEqual(forms[0].areas, unchanged.form.areas);
  assert.deepEqual(forms[1].areas[1][1][1], ['표 2', question]);
  const parts = await unzipEntries(bytes(second.id), { want: ['word/document.xml', 'word/comments.xml'] });
  assert.ok(decode(parts.get('word/document.xml')).includes(question));
  assert.match(decode(parts.get('word/comments.xml')), />표 2</);
});
