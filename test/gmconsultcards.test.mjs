import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createGongmunPanel } from '../gongmunpanel.js';
import { createDispatcher } from '../actions/dispatch.js';
import { addedName, newCard } from '../gmconsultcards.js';
import { blankDraft } from '../src/gongmun.js';
import { consultMailAssignments, expertOf } from '../src/gmmail.js';
import { addExpert, addExpertsWork, addFiles, blankConsult, casesFrom } from '../src/consult.js';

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

  async function open(compareTab = '', show = true, deps = {}) {
    const { window } = new JSDOM(html);
    t.after(() => window.close());
    const { document, Element, HTMLElement } = window;
    const listeners = [];
    const onChanged = { addListener(fn) { listeners.push(fn); } };
    Object.assign(globalThis, { window, document, Element, HTMLElement, chrome: { storage: { local, onChanged } } });
    const $ = selector => document.querySelector(selector);
    const panel = createGongmunPanel({
      $: id => document.getElementById(id), filesBackend, compareTab, ai: () => ({}), logEvent() {}, ...deps,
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
    const remote = (draft, mail) => listeners.forEach(fn => fn({
      gongmunDraft: { newValue: structuredClone(draft) },
      ...(mail && { gongmunMail: { newValue: structuredClone(mail) } }),
    }, 'local'));
    return { $, input, click, selected, remote, state: panel.state, clear: panel.clearConsultFiles,
      ready: panel.personalSyncReady, show: panel.show };
  }
  return { open, save, files, store };
}

test('개인 동기화 — 열린 카드의 새 파일과 메일을 반영하고 다른 공문은 그대로 둔다', async t => {
  const { open, files, store, save } = fixture(t);
  const view = await open();
  await save();
  const incoming = structuredClone(store.gongmunDraft.consult);
  incoming.body = '동기화된 본문';
  files.get('consult').files[0].dataUrl = data('B');
  view.remote({ by: 'personalSync', consult: incoming, consultOthers: [
    { card: { id: 'consult:next', no: 2 }, draft: blankDraft('consult'), hasFiles: false },
  ] }, { consult: { to: 'new@example.org', subject: '수정 메일' }, 'consult:next': { subject: '추가 메일' } });
  await settle();
  assert.equal(view.state.work.consult.files[0].dataUrl, data('B'));
  assert.equal(view.$('#gmMailSubject').value, '수정 메일');
  assert.equal(view.$('#gmMailTo').value, 'new@example.org');
  assert.equal(view.$('#gmBody').value, '동기화된 본문');
  assert.equal(view.$('#gmCardCount').textContent, '2');
  await view.click('.gm-card-pick[data-card="consult:next"]');
  assert.equal(view.$('#gmMailSubject').value, '추가 메일');
  await view.click('#gmKinds [data-kind="edu"]');
  assert.equal(view.$('#gongmun [data-key="course"]').value, '기존 교육');
  await save();
  assert.equal(files.get('consult').files[0].dataUrl, data('B'));
});

test('개인 동기화 — 공문을 아직 열지 않았거나 다른 갈래에 있어도 메일과 자문 원본을 갱신한다', async t => {
  const { open, files, store, save } = fixture(t);
  const view = await open('', false);
  await settle();
  view.remote({ by: 'personalSync', consult: store.gongmunDraft.consult }, { consult: { subject: '열기 전' } });
  await view.show();
  assert.equal(view.$('#gmMailSubject').value, '열기 전');
  await save();
  await view.click('#gmKinds [data-kind="edu"]');
  files.get('consult').files[0].dataUrl = data('C');
  view.remote({ by: 'personalSync', consult: store.gongmunDraft.consult });
  await settle();
  await view.click('#gmKinds [data-kind="consult"]');
  assert.equal(view.state.work.consult.files[0].dataUrl, data('C'));
  files.delete('consult');
  view.remote({ by: 'personalSync', consult: { ...store.gongmunDraft.consult, hasFiles: false } });
  await settle();
  assert.deepEqual(view.state.work.consult.files, []);
});

test('개인 동기화 — 저장 대기 중인 메일과 비교작성 내용은 덮지 않는다', async t => {
  const { open, store, save } = fixture(t);
  const view = await open();
  await save();
  assert.equal(view.ready(), true);
  view.input('#gmMailSubject', '편집 중');
  assert.equal(view.ready(), false);
  view.remote({ by: 'personalSync', consult: store.gongmunDraft.consult }, { consult: { subject: '다른 창' } });
  await save();
  assert.equal(view.$('#gmMailSubject').value, '편집 중');
  assert.equal(store.gongmunMail.consult.subject, '편집 중');
  assert.equal(view.ready(), true);
  const compare = await open('consult');
  await save();
  await compare.click('#gmViewDoc');
  compare.input('#gmBody', '비교작성 중');
  assert.equal(compare.ready(), false);
  compare.remote({ by: 'personalSync', consult: store.gongmunDraft.consult });
  await save();
  assert.equal(store.gongmunDraft.consult.body, '비교작성 중');
});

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

test('위원 추가 카드 — 같은 내용에 위원만 비운 카드를 만들고 앞 카드의 위원 · 메일 · 공문은 그대로 둔다', async t => {
  const { open, save, files, store } = fixture(t);
  const { $, click, input, selected, state } = await open();
  await click('#gmCardAdd');
  const id = selected();
  assert.match(id, /^consult:/);
  assert.equal($('#gmCardCount').textContent, '2');
  assert.match($('.gm-card-pick[aria-pressed="true"]').textContent, /기존 주제 \(위원 추가\)/);
  assert.equal($('#gmViewExperts').getAttribute('aria-selected'), 'true', '바로 위원을 넣게');
  const made = state.work.consult;
  assert.equal(made.draft.subject, '기존 주제');
  assert.deepEqual(made.consult.works.map(w => w.report), ['보고서']);
  assert.equal(made.files[0].dataUrl, data('A'));
  assert.deepEqual([made.consult.experts, made.draft.cases, made.draft.expert, made.body], [[], [], '', null]);
  assert.match($('#gmStatus').textContent, /직접 고친 공문 본문은/);
  assert.equal($('#gmMailTo').value, '');
  await click('#gmExperts [data-act="add-expert"]');
  input('#gmExperts [data-f="name"]', '박위원');
  assert.match($('#gmBody').value, /박위원/);
  assert.doesNotMatch($('#gmBody').value, /김위원/);
  await save();
  assert.equal(files.get(id).files[0].dataUrl, data('A'));
  const old = store.gongmunDraft.consultOthers[0];
  assert.deepEqual([old.card.id, old.consult.experts[0].name, old.body], ['consult', '김위원', '기존 공문']);
  assert.equal(addedName('주제 (위원 추가)', ['주제 (위원 추가)']), '주제 (위원 추가 2)');
});

test('위원 추가 차수는 같은 자문 안에서만 센다 — 다른 자문, 재추가, 이름 변경, 다시 열기, 중간 카드 삭제', async t => {
  const { open, save } = fixture(t);
  const { $, click, input, selected } = await open();
  const pick = id => '.gm-card-pick[data-card="' + id + '"]';
  const round = (view, id) => view(pick(id) + ' strong .gm-card-round')?.textContent;
  assert.equal(round($, 'consult'), undefined);
  await click('#gmCardNew');
  const separate = selected();
  input('#gongmun [data-key="subject"]', '기존 주제');
  await click(pick('consult'));
  await click('#gmCardAdd');
  const second = selected();
  assert.equal(round($, separate), undefined);
  assert.equal(round($, 'consult'), '1차');
  assert.equal(round($, second), '2차');
  assert.match($(pick(second)).title, /^2차 기존 주제/);
  assert.match($('.gm-card-tools').getAttribute('aria-label'), /^2차 /);
  await click('.gm-card-tools');
  input('#gmCardName', '외부 위원');
  await click('#gmCardSave');
  await click('#gmCardAdd');
  const third = selected();
  assert.equal(round($, third), '3차');
  await save();
  const reopened = await open();
  assert.deepEqual(['consult', second, third].map(id => round(reopened.$, id)), ['1차', '2차', '3차']);
  await reopened.click(pick(second));
  await reopened.click('.gm-card-tools');
  await reopened.click('#gmCardDelete');
  assert.match(reopened.$('#gmCardWarning').textContent, /2차 외부 위원/);
  await reopened.click('#gmCardRemove');
  assert.equal(round(reopened.$, third), '3차');
  await reopened.click(pick('consult'));
  await reopened.click('#gmCardAdd');
  assert.equal(round(reopened.$, reopened.selected()), '4차');
});

test('새 자문을 따로 만들면 문건과 이름이 예전 위원 추가 카드와 같아도 차수를 붙이지 않는다', async t => {
  const { open, store } = fixture(t);
  const original = store.gongmunDraft.consult;
  const card = newCard([{ card: { id: 'consult', no: 1 } }]);
  card.name = '기존 주제 (위원 추가)';
  store.gongmunDraft.consultOthers = [{ ...original, card }];
  assert.equal((await open()).$('.gm-card-round'), null);
});

test('예전 위원 추가 카드는 긴 이름이 잘려도 원본과 연결하고, 다른 과제와 원본이 모호한 카드는 제외한다', async t => {
  const { open, store } = fixture(t);
  const original = store.gongmunDraft.consult;
  const subject = '선적 전 점검과 화재 예방 '.repeat(8).trim();
  original.draft.subject = subject;
  original.project = '전기차 해상운송';
  const added = (no, name) => addExpertsWork(original, { id: 'consult:c' + no, no, name });
  const second = added(4, addedName(subject, []));
  const third = added(5, addedName(subject, [second.card.name]));
  store.gongmunDraft.consult = third;
  store.gongmunDraft.consultOthers = [
    second, { ...original, project: '별도 과제', card: { id: 'consult:c2', no: 2 } }, original,
  ];
  const { $ } = await open();
  const badge = id => $('.gm-card-pick[data-card="' + id + '"] .gm-card-round');
  assert.equal(badge('consult')?.textContent, '1차');
  assert.equal(badge('consult:c2'), null);
  assert.equal(badge('consult:c4')?.textContent, '2차');
  assert.equal(badge('consult:c5')?.textContent, '3차');
  assert.equal(badge('consult:c5').nextElementSibling.tagName, 'SPAN', '제목 말줄임 바깥에서 보인다');
  assert.equal((await open('consult')).$('.gm-card-round')?.textContent, '3차');
  store.gongmunDraft.consultOthers.push({ ...original, card: { id: 'consult:c3', no: 3 } });
  assert.equal((await open()).$('.gm-card-round'), null);
});

test('위원 추가 카드는 앞 카드의 위원이 되살아날 것을 잇지 않는다 — 읽은 문서 · 위원 이력 · 위원에서 센 금액', () => {
  const consult = { ...blankConsult(), edited: true };
  addFiles(consult, 'works', [{ src: name }]);
  addFiles(consult, 'experts', [{ src: '이력.pdf' }]);
  addExpert(consult, { name: '김위원' });
  const from = {
    card: { id: 'consult' }, consult, text: '김위원 명단', touched: ['fee', 'place'], stage: 'after', title: '후 제목', otherDoc: { title: '전 제목', body: '본문' },
    draft: { ...blankDraft('consult'), fee: 100, unit: 50, cases: casesFrom(consult) },
    files: [{ name, consult: 'works' }, { name: '이력.pdf', consult: 'experts' }, { name: '의뢰서.pdf' }],
  };
  const before = structuredClone(from);
  const w = addExpertsWork(from, { id: 'consult:x' });
  assert.deepEqual([w.files.map(f => f.name), w.consult.files.map(f => f.src), w.text], [[name], [name], '']);
  assert.deepEqual([w.draft.fee, w.draft.unit, w.touched], [null, 50, ['place', 'cases']]);
  assert.deepEqual([w.title, w.stage, w.otherDoc], ['전 제목', undefined, undefined], '새 카드는 자문 전부터');
  assert.deepEqual(from, before);
});

test('메일의 위원을 이 카드의 위원과 잇는다 — 문건 이름을 일부 고쳐도 잇고, 문건이 꼭 같은 다른 카드가 있으면 잇지 않는다', () => {
  const card = reports => {
    const consult = { ...blankConsult(), edited: true };
    addFiles(consult, 'works', reports.map(src => ({ src })));
    addExpert(consult, { name: '이위원', email: 'lee@example.org' });
    addExpert(consult, { name: '김위원', email: 'kim@example.org' });
    for (const e of consult.experts) e.works = consult.works.map(w => w.id);
    return { consult, draft: { cases: casesFrom(consult) } };
  };
  const work = card(['가.pdf', '나.pdf']);
  assert.equal(expertOf('KIM@example.org', ['나', '가'], work), 1);
  assert.equal(expertOf('kim@example.org', ['가', '옛 이름'], work), 1);
  assert.equal(expertOf('kim@example.org', ['가', '옛 이름'], work, [card(['가.pdf', '옛 이름.pdf'])]), -1);
  assert.equal(expertOf('kim@example.org', ['다른 자문'], work), -1);
  assert.equal(expertOf('none@example.org', ['가', '나'], work), -1);
});

test('자문 후 공문 — 제목 · 본문 · 양식을 따로 두고, 쓸 때 메일로 받은 의견서를 한 파일로 첨부한다. 한 부도 없으면 쓰지 않는다', async t => {
  const { open, save, store } = fixture(t);
  store.gongmunPreset = { dept: '친환경연구팀', head: '부서장' };
  addExpert(store.gongmunDraft.consult.consult, { name: '이위원', email: 'lee@example.org' });
  store.gongmunDraft.consult.draft.cases = casesFrom(store.gongmunDraft.consult.consult);
  const runs = [], asked = [];
  const actions = createDispatcher({ log() {} });
  actions.run = async (record, ctx) => { runs.push({ record, files: ctx.files }); return { tabId: 7, docId: 'D1', steps: [] }; };
  let bytes = null;
  const consultOpinions = async (order, opts = {}) => {
    asked.push(opts);
    const at = order('kim@example.org', ['보고서']);
    assert.equal(at, 0);
    const people = [{ address: 'kim@example.org', order: at, state: 'ready', count: bytes ? 1 : 0, total: 1 }, { address: 'lee@example.org', order: 1, state: 'waiting', count: 0, total: 1 }];
    return opts.merge ? { bytes, people, skipped: [] } : { people };
  };
  const { $, click, input } = await open('', true, { actions, consultOpinions, me: () => '김거화' });
  await click('#gmViewDoc');
  assert.equal($('#gmStageBefore').getAttribute('aria-pressed'), 'true');
  assert.ok($('#gmOpinions').hidden);
  assert.equal($('#gmBody').value, '기존 공문');
  await click('#gmStageAfter');
  await settle();
  assert.match($('#gmBody').value, /완료되어 자문의견서를 첨부/);
  assert.match($('#gmBody').value, /1\. 전문가 자문의견서\(통합본\) 1부\. {2}끝\./);
  assert.match($('#gmTitle').value, /자문 완료 및 자문료 지급 품의$/);
  assert.match($('#gmOpinionsText').textContent, /1\/2명.*이위원 — 회신 없음/);
  input('#gmTitle', '고친 후 제목');
  // 양식을 고쳐도 자문 전의 양식은 그대로다.
  input('#gmTplTitle', '후 양식');
  await click('#gmStageBefore');
  assert.deepEqual([$('#gmBody').value, $('#gmTplPick').value], ['기존 공문', '']);
  await click('#gmStageAfter');
  assert.deepEqual([$('#gmTitle').value, $('#gmTplTitle').value], ['고친 후 제목', '후 양식']);

  await click('#gmWrite');
  await settle();
  assert.equal(runs.length, 0);
  assert.match($('#gmWriteState').textContent, /공문을 쓰지 않았습니다.*김위원\(첨부에서 의견서를 찾지 못함\), 이위원\(회신 없음\)/);
  bytes = new TextEncoder().encode('%PDF');
  await click('#gmWrite');
  await settle();
  assert.equal(runs.length, 1);
  const { record, files } = runs[0];
  assert.equal(record.input.stage, 'after');
  assert.deepEqual(files.map(f => [f.name, f.type, atob(f.base64)]), [['전문가자문의견서_통합본_1명.pdf', 'application/pdf', '%PDF']]);
  assert.deepEqual(record.input.attach.map(a => a.name), ['전문가자문의견서_통합본_1명.pdf']);
  assert.deepEqual(record.input.draft.attach.map(a => a.files), [['전문가자문의견서_통합본_1명.pdf']]);
  assert.match($('#gmStatus').textContent, /의견서가 빠진 위원: 이위원\(회신 없음\)/);
  assert.match($('#gmWriteState').textContent, /작성 완료/);
  await click('#gmStageBefore');
  assert.ok($('#gmWriteState').classList.contains('hidden'), '자문 전 공문을 쓴 것은 아니다');
  await click('#gmWrite');
  await settle();
  assert.equal(runs[1].record.input.stage, 'before');
  assert.deepEqual(runs[1].files.map(f => f.name), [name]);
  await save();
  assert.equal(store.gongmunTemplates['consult.after'].list[0].title, '후 양식');
  assert.equal(store.gongmunTemplates.consult, undefined);
});
