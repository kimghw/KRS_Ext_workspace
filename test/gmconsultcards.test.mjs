import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createGongmunPanel } from '../gongmunpanel.js';
import { blankDraft } from '../src/gongmun.js';
import { consultMailAssignments } from '../src/gmmail.js';
import { addExpert, addFiles, blankConsult, casesFrom } from '../src/consult.js';

const html = readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const name = '보고서.pdf';
const type = 'application/pdf';
const data = letter => 'data:application/pdf;base64,' + btoa(letter);

// 카드 도입 전에는 초안, 메일, 원본 파일 모두 'consult' 한 칸을 썼다.
function fixture(t) {
  const consult = { ...blankConsult(), edited: true };
  addFiles(consult, 'works', [{ src: name, size: 1 }]);
  addExpert(consult, { name: '김위원', email: 'kim@example.org' });
  const draft = { ...blankDraft('consult'), subject: '기존 주제', cases: casesFrom(consult) };
  const store = {
    gongmunKind: 'consult',
    gongmunDraft: { consult: { draft, consult, body: '기존 공문' }, edu: { draft: { ...blankDraft('edu'), course: '기존 교육' } } },
    gongmunMail: { consult: { to: 'old@example.org', subject: '기존 메일' } },
  };
  const files = new Map([['consult', { kind: 'consult', files: [
    { name, type, size: 1, dataUrl: data('A'), original: true, attachOnly: true, consult: 'works' },
  ] }]]);
  const filesBackend = {
    get: async k => structuredClone(files.get(k)),
    set: async (k, v) => files.set(k, structuredClone(v)),
    delete: async k => files.delete(k),
  };
  const local = { get: async () => structuredClone(store), set: async obj => Object.assign(store, structuredClone(obj)) };
  const globals = ['chrome', 'window', 'document', 'Element', 'HTMLElement'];
  const before = new Map(globals.map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  t.after(() => {
    for (const [k, desc] of before) if (desc) Object.defineProperty(globalThis, k, desc); else delete globalThis[k];
  });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const save = async () => { t.mock.timers.tick(500); await settle(); };

  async function open(compareTab = '', show = true) {
    const { window } = new JSDOM(html);
    t.after(() => window.close());
    const { document, Element, HTMLElement } = window;
    const listeners = [];
    const onChanged = { addListener(fn) { listeners.push(fn); } };
    Object.assign(globalThis, { window, document, Element, HTMLElement, chrome: { storage: { local, onChanged } } });
    const $ = selector => document.querySelector(selector);
    const panel = createGongmunPanel({
      $: id => document.getElementById(id), filesBackend, compareTab, ai: () => ({}), logEvent() {},
      escapeHtml: s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;'),
    });
    panel.wire();
    if (show) await panel.show();
    const input = (sel, val) => {
      const el = $(sel);
      el.value = val;
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    };
    const click = async sel => { $(sel).click(); await settle(); };
    const selected = () => $('.gm-card-pick[aria-pressed="true"]').dataset.card;
    const remote = draft => listeners.forEach(fn => fn({ gongmunDraft: { newValue: structuredClone(draft) } }, 'local'));
    return { $, input, click, selected, remote, state: panel.state, clear: panel.clearConsultFiles };
  }
  return { open, save, files, store };
}

test('자문 카드 한 장에 주제·위원·첨부·메일·공문을 보존하고 전환과 재실행 때 같은 이름의 파일도 구분한다', async t => {
  const { open, files, store, save } = fixture(t);
  const first = await open();
  const { $, click, input } = first;
  const subject = '#gongmun [data-key="subject"]';
  const expert = '#gmExperts [data-f="name"]';
  const pick = id => `.gm-card-pick[data-card="${id}"]`;
  const snapshot = view => ({
    id: view.selected(), topic: view.$(subject).value, who: view.$(expert).value,
    to: view.$('#gmMailTo').value, mail: view.$('#gmMailSubject').value,
    doc: view.$('#gmBody').value, file: view.state.work.consult.files[0].dataUrl,
  });
  const original = { id: 'consult', topic: '기존 주제', who: '김위원', to: 'old@example.org', mail: '기존 메일', doc: '기존 공문', file: data('A') };
  assert.deepEqual(snapshot(first), original);
  await click('#gmCardNew');
  const id = first.selected();
  assert.match(id, /^consult:/);
  assert.equal($('#gmCardCount').textContent, '2');
  assert.equal($(subject).value, '');
  assert.equal($(expert), null);
  assert.equal($('#gmMailTo').value, '');
  assert.doesNotMatch($('#gmMailFiles').textContent, /보고서\.pdf/);
  assert.notEqual($('#gmBody').value, '기존 공문');
  input(subject, '새 주제');
  await click('#gmViewWorks');
  const drop = new window.Event('drop', { bubbles: true, cancelable: true });
  drop.dataTransfer = { types: ['Files'], files: [new File(['B'], name, { type })] };
  $('#gmWorks').dispatchEvent(drop);
  await settle();
  await click('#gmViewExperts');
  await click('#gmExperts [data-act="add-expert"]');
  input(expert, '이위원');
  await click('#gmViewMail');
  input('#gmMailTo', 'new@example.org');
  input('#gmMailSubject', '새 메일');
  await click('#gmViewDoc');
  input('#gmBody', '새 공문');
  // 저장 타이머가 울리기 전에도 서로의 내용을 덮어쓰지 않는다.
  const added = { id, topic: '새 주제', who: '이위원', to: 'new@example.org', mail: '새 메일', doc: '새 공문', file: data('B') };
  await click(pick('consult'));
  assert.deepEqual(snapshot(first), original);
  await click(pick(id));
  assert.deepEqual(snapshot(first), added);
  await save();
  assert.equal(store.gongmunDraft.consult.card.id, id);
  assert.equal(store.gongmunDraft.consultOthers[0].card.id, 'consult');
  assert.doesNotMatch(JSON.stringify(store.gongmunDraft), /data:application/);
  assert.equal(files.get(id).files[0].dataUrl, data('B'));
  assert.equal(files.get('consult').files[0].dataUrl, data('A'));
  const reopened = await open();
  assert.deepEqual(snapshot(reopened), added);
  await reopened.click(pick('consult'));
  assert.deepEqual(snapshot(reopened), original);
  await reopened.click('#gmKinds [data-kind="edu"]');
  assert.ok(reopened.$('#gmConsultCards').hidden);
  assert.equal(reopened.$('#gongmun [data-key="course"]').value, '기존 교육');
  await reopened.click('#gmKinds [data-kind="consult"]');
  assert.deepEqual(snapshot(reopened), original);
});

test('자문 카드마다 연결한 과제의 별명과 정식 이름을 보여 주고 과제를 바꾸면 해당 카드만 갱신한다', async t => {
  const { open, save, store } = fixture(t);
  const name = '전력망 <안전> 검토';
  store.gongmunProjects = [{ name, alias: 'SOC' }, { name: '설비 연구' }];
  const { $, click } = await open();
  const project = selector => $(selector + ' .gm-card-project').textContent;
  const first = '[data-card="consult"]';
  const picked = '.gm-card-pick[aria-pressed="true"]';
  assert.equal(project(first), '과제 미선택');
  await click('#gmPick [data-proj="0"]');
  assert.equal(project(first), '과제 [SOC] ' + name);
  assert.ok($(first).title.includes(name));
  await click('#gmCardNew');
  await click('#gmPick [data-proj="1"]');
  assert.equal(project(picked), '과제 설비 연구');
  assert.equal(project(first), '과제 [SOC] ' + name);
  await save();
  store.gongmunProjects = [];
  const reopened = await open();
  assert.equal(reopened.$(first + ' .gm-card-project').textContent, '과제 ' + name);
});

test('카드 이름과 완료 표시를 보존하고 삭제를 확인한 카드의 초안·메일·파일만 지운다', async t => {
  const { open, save, store, files } = fixture(t);
  const first = await open();
  await first.click('#gmCardNew');
  const other = first.selected();
  first.input('#gmMailSubject', '남길 메일');
  await first.click('.gm-card-pick[data-card="consult"]');
  await first.click('.gm-card-tools');
  first.input('#gmCardName', '화재 검토');
  await first.click('#gmCardSave');
  await first.click('.gm-card-tools');
  await first.click('#gmCardDone');
  await save();
  const { $, click, selected } = await open();
  assert.equal(selected(), 'consult');
  const picked = $('.gm-card-pick[aria-pressed="true"]');
  assert.equal(picked.querySelector('strong span').textContent, '화재 검토');
  assert.equal(picked.querySelector('em').textContent, '완료');
  await click('.gm-card-tools');
  await click('#gmCardDelete');
  assert.equal($('#gmCardConfirm').hidden, false);
  await click('#gmCardKeep');
  assert.ok($('#gmCardConfirm').hidden);
  assert.equal(selected(), 'consult');
  assert.ok(files.has('consult'));
  await click('#gmCardDelete');
  await click('#gmCardRemove');
  await save();
  assert.equal(selected(), other);
  assert.equal($('#gmCardCount').textContent, '1');
  assert.equal(store.gongmunDraft.consult.card.id, other);
  assert.equal(store.gongmunDraft.consultOthers?.length ?? 0, 0);
  assert.equal(store.gongmunMail[other].subject, '남길 메일');
  assert.ok(!store.gongmunMail.consult && !files.has('consult'));
  assert.equal(store.gongmunDraft.edu.draft.course, '기존 교육');
});

// 2026-12-16 사용자 지정: "'완료' 하면 다운받고 생성한 모든 파일을 삭제하도록 해줘"
test('메일을 완료하면 그 메일이 나온 카드의 파일만 지우고 적은 내용과 파일 목록은 남긴다', async t => {
  const { open, save, store, files } = fixture(t);
  const view = await open();
  const mail = [{ address: 'kim@example.org', topics: consultMailAssignments(['kim@example.org'], store.gongmunDraft.consult.draft.cases, store.gongmunDraft.consult.consult)[0].topics }];
  assert.deepEqual(await view.clear([[{ ...mail[0], topics: ['다른 문건'] }], [{ address: 'lee@example.org', topics: mail[0].topics }]]), { files: 0, waiting: 0, unmatched: 2 });
  assert.deepEqual(await view.clear([mail], [mail]), { files: 0, waiting: 1, unmatched: 0 });
  assert.ok(files.has('consult'), '맞는 카드가 아니거나 같은 카드의 다른 메일이 진행 중이면 남긴다');
  assert.deepEqual(await view.clear([mail, mail]), { files: 1, waiting: 0, unmatched: 0 });
  assert.ok(!files.has('consult'));
  await view.click('#gmViewWorks');
  assert.match(view.$('#gmWorks').textContent, /보고서\.pdf[\s\S]*파일이 남아 있지 않습니다/);
  await save();
  assert.ok(!files.has('consult'), '다시 저장해도 돌아오지 않는다');
  assert.equal(store.gongmunDraft.consult.hasFiles, false);
  const again = await open();
  assert.equal(again.$('#gmBody').value, '기존 공문');
  assert.equal(again.state.work.consult.consult.files.length, 1);
});

test('공문 탭을 열기 전에 메일을 완료해도 카드의 파일을 지운다', async t => {
  const { open, store, files } = fixture(t);
  const { draft, consult } = store.gongmunDraft.consult;
  const mail = consultMailAssignments(['kim@example.org'], draft.cases, consult);
  const view = await open('', false);
  assert.deepEqual(await view.clear([mail]), { files: 1, waiting: 0, unmatched: 0 });
  assert.ok(!files.has('consult'));
  assert.equal(store.gongmunDraft.consult.hasFiles, false);
  assert.equal(store.gongmunDraft.edu.draft.course, '기존 교육');
});

test('마지막 카드를 삭제한 뒤 자문 파일로 시작하면 새 카드의 수신자와 파일이 비어 있다', async t => {
  const { open, store } = fixture(t);
  const { $, click, selected } = await open();
  await click('.gm-card-tools');
  await click('#gmCardDelete');
  await click('#gmCardRemove');
  assert.equal($('#gmCardCount').textContent, '0');
  assert.ok(!store.gongmunDraft.consult && !$('#gmStartOpinions').hidden);
  await click('#gmStartOpinions');
  assert.match(selected(), /^consult:/);
  assert.ok(!$('#gmWorks').hidden);
  assert.equal($('#gmMailTo').value, '');
  assert.equal($('#gmWorks .gmc-file'), null);
});

test('공문 창과 완료 처리는 해당 카드에만 남고, 완료해도 작성 내역과 파일은 유지한다', async t => {
  const { open, store, files, save } = fixture(t);
  const { $, click, state, selected } = await open();
  // 외부 결재 창을 열지 않고 작성 중과 완료 직후의 결과를 재현한다.
  state.writing = true;
  await click('#gmCardNew');
  assert.equal(selected(), 'consult');
  state.writing = false;
  state.lastTab = 27;
  state.writeDone = { ok: true, docId: 'local', bad: [] };
  await click('#gmCardNew');
  assert.ok($('#gmShowDoc').disabled && $('#gmDone').disabled);
  assert.equal(state.lastTab, null);
  assert.equal($('#gmWriteState').textContent, '');
  await click('[data-card="consult"]');
  assert.equal(state.lastTab, 27);
  assert.ok(!$('#gmShowDoc').disabled && !$('#gmDone').disabled);
  await click('#gmDone');
  await save();
  assert.equal(selected(), 'consult');
  assert.equal(store.gongmunDraft.consult.card.done, true);
  assert.equal(store.gongmunDraft.consultOthers[0].card.done, false);
  assert.equal(store.gongmunDraft.consult.body, '기존 공문');
  assert.equal(files.get('consult').files[0].dataUrl, data('A'));
  assert.equal($('#gmCardCount').textContent, '2');
});

test('비교작성에서 공문을 편집하는 도중 패널이 다른 카드를 열면 수정분은 원래 카드에 남는다', async t => {
  const { open, save, store } = fixture(t);
  const { $, input, click, remote, selected } = await open('consult');
  assert.ok($('#gmCardNew').hidden);
  await click('#gmViewDoc');
  $('#gmBody').focus();
  input('#gmBody', '비교작성에서 수정');
  remote({
    by: 'panel', consult: { card: { id: 'consult:next', no: 2 }, draft: blankDraft('consult'), body: '다음 공문' },
    consultOthers: [store.gongmunDraft.consult],
  });
  await settle();
  assert.equal(selected(), 'consult:next');
  assert.equal($('#gmBody').value, '다음 공문');
  await save();
  assert.equal(store.gongmunDraft.consult.body, '다음 공문');
  assert.equal(store.gongmunDraft.consultOthers[0].body, '비교작성에서 수정');
});
