// 자문의견서 문항 검토 탭(src/opinionreview.js)과 패널(gmopinionbox.js)의 포트 — 2026-12-15 "이건 왼쪽 탭에서 수정검토할 수 있게 해줘,"
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { addFiles, blankConsult } from '../src/consult.js';
import { buildZip } from '../src/zip.js';
import { zipList } from '../src/officetext.js';
import { createConsultBox } from '../gmconsultbox.js';
import { mountReview, fieldProblem } from '../src/opinionreview.js';

const toURL = bytes => 'data:application/zip;base64,' + Buffer.from(bytes).toString('base64');
function upload(entries) {
  const zip = buildZip(entries);
  const model = blankConsult();
  model.edited = true;
  addFiles(model, 'works', zipList(zip).map(f => ({ src: '검토.zip', path: f.name, size: f.size })));
  return { model, sources: [{ name: '검토.zip', consult: 'works', dataUrl: toURL(zip) }] };
}

/** chrome.runtime.connect 꼴의 포트 한 쌍 — 보낸 것은 JSON 으로 복사해 다음 틱에 건넨다. */
function portPair(name, sender) {
  const end = () => {
    const e = {
      name, sender, open: true, msgs: new Set(), discs: new Set(),
      onMessage: { addListener: f => e.msgs.add(f) }, onDisconnect: { addListener: f => e.discs.add(f) },
      postMessage(m) {
        if (!e.open) throw new Error('포트가 닫혔습니다');
        const copy = JSON.parse(JSON.stringify(m));
        queueMicrotask(() => { if (e.other.open) for (const f of e.other.msgs) f(copy); });
      },
      disconnect() {
        if (!e.open) return;
        e.open = e.other.open = false;
        queueMicrotask(() => { for (const f of e.other.discs) f(e.other); });
      },
    };
    return e;
  };
  const a = end(), b = end();
  a.other = b;
  b.other = a;
  return [a, b];
}

function fakeChrome() {
  const connects = [], created = [], opened = [];
  globalThis.chrome = {
    runtime: { onConnect: { addListener: f => connects.push(f) }, getURL: p => 'chrome-extension://ext/' + p },
    tabs: {
      create: async o => { created.push(o); return { id: 40 + created.length, ...o }; },
      query: async () => [{ index: 3, windowId: 9 }],
      get: async id => ({ id, windowId: 9, url: created[id - 41]?.url }),
      update: async (id, o) => { opened.push([id, o]); return { id }; },
    },
    windows: { update: async () => ({}) },
  };
  /** 탭 쪽에서 부르는 connect — 패널의 onConnect 들에 다른 끝을 준다. */
  const connect = name => () => {
    const [page, panel] = portPair(name, { tab: { id: 41 } });
    for (const f of connects) f(panel);
    return page;
  };
  return { created, opened, connect };
}

test('문서가 둘 이상인 건의 문서 단추는 "자문4-1" · "자문4-2" — 검토 위치의 이름표와 같다(2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2")', async () => {
  const page = new JSDOM('<div id="app"></div>').window;
  const listeners = new Set();
  const sent = [];
  const port = { onMessage: { addListener: (f) => listeners.add(f) }, onDisconnect: { addListener() {} }, postMessage: (m) => sent.push(m) };
  mountReview({ doc: page.document, connect: () => port, confirm: () => true });
  const { blankOpinion } = await import('../src/opiniondraft.js');
  const files = [{ key: 'f1', name: '[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf' }, { key: 'f2', name: '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf' }];
  for (const f of listeners) f({ op: 'state', card: '전기차 화재', editable: true, works: [{ id: 'w4', no: 4, report: '[자문4] 본문 - 2차 폭발', form: blankOpinion({ report: '2차 폭발' }), files, warning: '', origin: '' }] });
  const tags = [...page.document.querySelectorAll('.rv-src b')].map((b) => b.textContent);
  assert.deepEqual(tags, ['자문4-1', '자문4-2']);
  page.document.querySelectorAll('.rv-src')[1].click();
  assert.deepEqual(sent.at(-1), { op: 'open', id: 'w4', key: 'f2' });
});

test('칸마다 빈 칸·물음표를 본다', () => {
  assert.equal(fieldProblem('question', '맞는가?'), '');
  assert.match(fieldProblem('question', '맞는가'), /물음표/);
  assert.match(fieldProblem('location', ' '), /비어/);
  assert.equal(fieldProblem('imo', false), '');
});

test('`탭에서 검토` 는 카드에 묶인 탭을 열고, 탭에서 고친 칸이 패널의 문항과 첨부로 들어간다', async t => {
  const fake = fakeChrome();
  t.after(() => { delete globalThis.chrome; });
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { model, sources } = upload([{ name: '보고서.txt', data: '첫 본문' }, { name: '가이드라인.txt', data: '둘째 본문' }]);
  const work = { draft: { subject: '화재 안전 자문' }, consult: model, files: sources, card: { no: 1, name: '' } };
  const other = { draft: {}, consult: upload([{ name: '다른.txt', data: '다른 본문' }]).model, files: [] };
  let shown = work;
  const panel = new JSDOM('<div id="gmExperts"></div><div id="gmWorks"></div>').window;
  const $ = s => panel.document.querySelector(s);
  const saved = [];
  const box = createConsultBox({ doc: panel.document, current: () => ({ kind: 'consult', work: shown }), openBlob: (blob, name) => { saved.push(name); } });
  box.update();
  $('[data-op="manual"]').click();
  await t.waitFor(() => assert.ok($('.gmo-box:not([disabled]) [data-op="review"]')));
  await t.waitFor(() => assert.ok(work.consult.files.some(f => f.opinionFor === 'all')));

  // 패널의 단추 — 지금 탭 바로 옆에 #토큰 으로 연다. 다시 누르면 그 탭으로 간다.
  $('[data-op="review"]').click();
  await t.waitFor(() => assert.equal(fake.created.length, 1));
  const { url, index, windowId } = fake.created[0];
  assert.match(url, /^chrome-extension:\/\/ext\/opinionreview\.html#[0-9a-f-]{36}$/);
  assert.deepEqual([index, windowId], [4, 9]);
  $('[data-op="review"]').click();
  await t.waitFor(() => assert.equal(fake.opened.length, 1));
  assert.equal(fake.created.length, 1);

  // 탭 — 건 두 개, 25문항을 한 화면에.
  const page = new JSDOM('<div id="app"></div>').window;
  const q = s => page.document.querySelector(s);
  const token = url.split('#')[1];
  mountReview({ doc: page.document, connect: fake.connect('opinion-review:' + token), confirm: () => true });
  await t.waitFor(() => assert.ok(q('.rv-head')));
  assert.equal(q('h1').textContent, '화재 안전 자문');
  assert.equal(page.document.querySelectorAll('[data-case]').length, 2);
  assert.equal(page.document.querySelectorAll('textarea[data-f="question"]').length, 25);
  assert.equal(q('[data-live]').textContent, '패널과 연결됨');
  assert.equal(q('[data-body]').disabled, false);
  assert.equal(q('.rv-src').textContent, '보고서.txt', '문서가 하나면 이름표를 붙이지 않는다');

  // 7번(나 영역 둘째) 문항을 고친다 → 패널의 문항이 바뀌고 첨부를 다시 만든다.
  const seven = page.document.querySelectorAll('textarea[data-f="question"]')[6];
  seven.value = '용어를 바꿔 썼는가';
  seven.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.ok(seven.classList.contains('bad'));
  await t.waitFor(() => assert.equal(work.consult.works[0].opinion.form.areas[1][1][1][1], '용어를 바꿔 썼는가'));
  seven.value = '용어를 바꿔 썼는가?';
  seven.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.ok(!seven.classList.contains('bad'));
  await t.waitFor(() => assert.equal(work.consult.works[0].opinion.form.areas[1][1][1][1], '용어를 바꿔 썼는가?'));
  await t.waitFor(() => assert.match($('.gmo-box [role="status"]').textContent, /반영했습니다/));

  // 제목도 — 건 단추의 이름이 따라간다.
  const title = q('[data-f="title"]');
  title.value = '보고서 검토';
  title.dispatchEvent(new page.Event('input', { bubbles: true }));
  assert.match(page.document.querySelectorAll('[data-case]')[0].textContent, /\[자문1\] 보고서 검토/);
  await t.waitFor(() => assert.equal(work.consult.works[0].opinion.form.title, '보고서 검토'));

  // 패널에서 고치면 탭에 온다(적고 있는 칸이 아니면).
  // (기본 문항으로 시작하면 패널 편집기가 펼쳐져 있다)
  const scope = $('[data-op-field="scope"]');
  scope.value = '본문 전체';
  scope.dispatchEvent(new panel.Event('input', { bubbles: true }));
  await t.waitFor(() => assert.equal(q('[data-f="scope"]').value, '본문 전체'));

  // 둘째 건으로 — 그 건의 문항.
  page.document.querySelectorAll('[data-case]')[1].click();
  assert.equal(q('[data-case][aria-pressed="true"]').textContent, '[자문2] 가이드라인');
  assert.match(q('.rv-src').textContent, /가이드라인\.txt/);
  // 탭의 DOCX 저장은 탭에서 고른 건 — 패널에서 고른 건이 아니다.
  q('[data-act="word"]').click();
  await t.waitFor(() => assert.deepEqual(saved, ['[자문2] 자문의견서 - 가이드라인.docx']));

  // 패널이 다른 카드를 보이면 탭은 고치지 못한다고 보인다.
  shown = other;
  box.update();
  await t.waitFor(() => assert.equal(q('[data-body]').disabled, true));
  assert.equal(q('[data-live]').textContent, '고칠 수 없음');
  assert.match(q('[data-status]').textContent, /이 자문 카드를 열어/);
  shown = work;
  box.update();
  await t.waitFor(() => assert.equal(q('[data-body]').disabled, false));

  // 모르는 토큰(패널을 다시 연 뒤의 탭)은 끊긴다.
  const stale = new JSDOM('<div id="app"></div>').window;
  mountReview({ doc: stale.document, connect: fake.connect('opinion-review:00000000-0000-0000-0000-000000000000') });
  await t.waitFor(() => assert.equal(stale.document.querySelector('[role="status"]').textContent.includes('연결이 끊겼습니다'), true));
});
