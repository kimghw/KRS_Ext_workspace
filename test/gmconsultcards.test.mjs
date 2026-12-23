import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate as settle } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createGongmunPanel } from '../gongmunpanel.js';
import { createDispatcher } from '../actions/dispatch.js';
import { addedName, newCard } from '../gmconsultcards.js';
import { blankDraft, consultDetail, draftForRecord } from '../src/gongmun.js';
import { consultMailAssignments, expertOf } from '../src/gmmail.js';
import { addExpert, addExpertsWork, addFiles, blankConsult, casesFrom, mailFilesOf } from '../src/consult.js';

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
      $: id => document.getElementById(id), filesBackend, compareTab, ai: () => ({}), logEvent() {},
      // 세부내역 PDF 는 캔버스로 그린다 — jsdom 에는 없으니 위원 이름을 적은 가짜 PDF(2026-12-19).
      detailPdf: async d => ({ name: '자문세부내역.pdf', bytes: new TextEncoder().encode('%PDF-detail ' + d.groups.map(g => g.name).join(',')), pages: 1 }),
      ...deps,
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
    const changed = changes => listeners.forEach(fn => fn(structuredClone(changes), 'local'));
    const remote = (draft, mail) => changed({
      gongmunDraft: { newValue: draft },
      ...(mail && { gongmunMail: { newValue: mail } }),
    });
    return { $, input, click, selected, changed, remote, state: panel.state, clear: panel.clearConsultFiles, cardOf: panel.consultCardOf,
      ready: panel.personalSyncReady, show: panel.show };
  }
  return { open, save, files, store };
}

/** 자문 공문의 첨부 맨 앞은 세부내역 PDF(2026-12-19) — 그것을 확인하고 나머지를 돌려준다. 가짜 PDF 는 위원 이름을 적는다. */
function detailFirst(files) {
  assert.equal(files[0]?.name, '자문세부내역.pdf');
  assert.match(new TextDecoder().decode(Uint8Array.from(atob(files[0].base64), c => c.charCodeAt(0))), /^%PDF-detail /);
  return files.slice(1);
}

test('공문 설정 부서장 이름이 비면 결재선에서 이름 칸으로 이동하고 입력·변경·삭제를 자문 카드와 비교작성 창에 반영한다', async t => {
  const { open, save, store } = fixture(t);
  store.gongmunProjects = [{ name: '시험 과제' }];
  const compare = await open('consult');
  const view = await open();
  const missing = '#gmLine button[data-preset="head"]';
  const notify = async oldValue => {
    const change = { oldValue };
    if (store.gongmunPreset) change.newValue = store.gongmunPreset;
    for (const panel of [view, compare]) panel.changed({ gongmunPreset: change });
    await settle();
  };
  const check = (panel, name) => {
    assert.equal(panel.$('#gmHead').value, name);
    assert.equal(!!panel.$(missing), !name && panel === view);
    const line = panel.$('#gmLine').textContent;
    if (name) assert.ok(line.replace(/\s/g, '').includes('결재자' + name));
    else if (panel === compare) assert.match(line, /사이드패널.*부서장/);
  };

  check(view, '');
  await view.click(missing);
  assert.ok(view.$('#gmPresetBox').open);
  const head = view.$('#gmHead');
  assert.equal(head.ownerDocument.activeElement, head);
  view.input('#gmHead', '시험결재자A');
  await settle();
  assert.equal(store.gongmunPreset?.head, '시험결재자A', '타이머를 진행하지 않아도 즉시 저장한다');
  check(view, '시험결재자A');
  await notify();
  check(compare, '시험결재자A');
  await view.click('#gmCardNew');
  assert.notEqual(view.selected(), 'consult');
  check(view, '시험결재자A');

  // 다른 창에서 이름을 바꿨지만 아직 이 창에 변경 알림이 도착하지 않은 사이에 과제 저장이 끝난다.
  const first = store.gongmunPreset;
  store.gongmunPreset = { ...first, head: '시험결재자B' };
  view.input('#gmProjList [data-k="alias"]', '새 별명');
  await save();
  assert.equal(store.gongmunProjects[0].alias, '새 별명');
  assert.equal(store.gongmunPreset.head, '시험결재자B');
  await notify(first);
  for (const panel of [view, compare]) check(panel, '시험결재자B');

  // 알림이 오기 전에 다른 설정을 고치면 저장된 이름을 함께 읽어 결재선에 반영한다.
  store.gongmunPreset = { ...store.gongmunPreset, head: '시험결재자C' };
  view.input('#gmDirector', '시험소장');
  await settle();
  assert.equal(store.gongmunPreset.director, '시험소장');
  assert.equal(store.gongmunPreset.head, '시험결재자C');
  check(view, '시험결재자C');
  await compare.show();
  check(compare, '시험결재자C');
  const second = store.gongmunPreset;
  view.input('#gmHead', '');
  await settle();
  assert.equal(store.gongmunPreset.head, '');
  await notify(second);
  for (const panel of [view, compare]) check(panel, '');

  const cleared = store.gongmunPreset;
  store.gongmunPreset = second;
  await notify(cleared);
  check(compare, '시험결재자C');
  delete store.gongmunPreset;
  await notify(second);
  for (const panel of [view, compare]) {
    check(panel, '');
    assert.doesNotMatch(panel.$('#gmLine').textContent, /시험결재자/);
  }

  view.input('#gmHead', '시험결재자');
  view.input('#gmHead', '시험결재자D');
  window.dispatchEvent(new window.Event('pagehide'));
  assert.equal(store.gongmunPreset?.head, '시험결재자D', '입력 도중 닫아도 마지막 글자까지 저장을 요청한다');
  await settle();
  assert.equal(store.gongmunPreset.head, '시험결재자D');
});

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

test('같은 카드를 다른 창에서 고치면 이전 버전의 첨부를 쓰지 않고 동기화 후 같은 버전을 불러온다', async t => {
  const { open, files, store, save } = fixture(t);
  const view = await open();
  await save();
  assert.equal(view.state.work.consult.files[0].dataUrl, data('A'));
  const consult = { ...store.gongmunDraft.consult, hasFiles: true, fileRevision: 'v2:new' };
  view.remote({ by: 'other', consult });
  await settle();
  assert.equal(view.state.work.consult.files, undefined);
  assert.ok(view.$('#gmMailSend').disabled);
  files.get('consult').fileRevision = consult.fileRevision;
  files.get('consult').files[0].dataUrl = data('B');
  view.remote({ by: 'personalSync', consult });
  await settle();
  assert.equal(view.state.work.consult.files[0].dataUrl, data('B'));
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

test('개인 동기화 — 자문 변경 없이 받은 공통 메일 틀과 기본값 복원도 열린 메일에 반영한다', async t => {
  const { open, store, save } = fixture(t);
  store.gongmunMail.consult.subject = null;
  const view = await open();
  await save();
  await view.click('#gmViewMail');
  const selected = view.selected();
  const template = { subject: '공통 {자문주제요약}', body: '다른 PC에서 작성한 안내' };
  view.changed({ gongmunMailTemplates: { newValue: { consult: template } }, personalCloudState: { newValue: { rev: 2 } } });
  assert.equal(view.$('#gmMailSubject').value, '공통 기존 주제');
  assert.match(view.$('#gmMailBody').value, /다른 PC에서 작성한 안내/);
  assert.equal(view.$('#gmMailTo').value, 'old@example.org');
  assert.equal(view.selected(), selected);
  await view.click('#gmMailTplOpen');
  assert.equal(view.$('#gmMailTplBody').value, template.body);
  await view.click('#gmMailTplCancel');
  view.changed({ gongmunMailTemplates: { newValue: {} }, personalSyncState: { newValue: { rev: 3 } } });
  assert.doesNotMatch(view.$('#gmMailSubject').value, /^공통 /);
  assert.doesNotMatch(view.$('#gmMailBody').value, /다른 PC에서 작성한 안내/);
  assert.equal(view.$('#gmMailTo').value, 'old@example.org');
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
  assert.match(store.gongmunDraft.consult.fileRevision, /^v2:/);
  assert.equal(files.get(id).fileRevision, store.gongmunDraft.consult.fileRevision);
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

test('자문 카드 제목 앞에 과제 약칭을 한 번만 표시하고 위원 추가 이름과 메일 제목은 유지한다', async t => {
  const { open, store } = fixture(t);
  store.gongmunProjects = [{ name: '전력망 안전 검토', alias: 'SSCB' }, { name: '설비 연구' }];
  const { $, click, input, state } = await open();
  const picked = '.gm-card-pick[aria-pressed="true"]';
  const heading = () => $(picked + ' strong span').textContent;
  assert.equal(heading(), '기존 주제');
  await click('#gmPick [data-proj="0"]');
  assert.equal(heading(), '[SSCB] 기존 주제');
  assert.equal($('#gmMailSubject').value, '기존 메일');
  assert.equal(state.work.consult.draft.subject, '기존 주제');
  await click('#gmCardAdd');
  assert.equal(state.work.consult.card.name, '기존 주제 (위원 추가)');
  assert.equal(heading(), '[SSCB] 기존 주제 (위원 추가)');
  assert.equal($(picked).title.split('\n')[0], '2R [SSCB] 기존 주제 (위원 추가)');
  await click('.gm-card-tools');
  input('#gmCardName', '[SSCB] 직접 정한 이름');
  await click('#gmCardSave');
  assert.equal(heading(), '[SSCB] 직접 정한 이름');
});

test('자문 카드마다 연결한 과제의 별명과 정식 이름을 보여 주고 과제를 고르면 해당 카드만 갱신한다', async t => {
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
  // 과제가 정해진 카드에서 누른 과제는 다음 새 자문의 과제가 된다(2026-12-19 — 자문 카드의 과제는 고정).
  await click('#gmPick [data-proj="1"]');
  assert.equal(project(first), '과제 [SOC] ' + name);
  await click('#gmCardNew');
  assert.equal(project(picked), '과제 설비 연구');
  assert.equal(project(first), '과제 [SOC] ' + name);
  await save();
  store.gongmunProjects = [];
  const reopened = await open();
  assert.equal(reopened.$(first + ' .gm-card-project').textContent, '과제 ' + name);
});

// 2026-12-19 사용자 지정: "자문은 과제가 픽스되어야 하는데 이건 연결과제를 다른걸 선택하면 이게 변경이 되네" — 자문 카드의 과제는 카드마다 고정, 바꾸는 길은 카드의 ⋯.
const SOC = '전기차 해상운송 중 화재예방';
const MMC = '선박 모니터링 고도화';
const twoProjects = store => { store.gongmunProjects = [{ name: SOC, alias: 'SOC' }, { name: MMC, alias: 'MMC' }]; };
const cardProject = view => view.$('.gm-card-pick[aria-pressed="true"] .gm-card-project').textContent;
const litChips = view => [...view.$('#gmPick').querySelectorAll('.gm-pick.active')].map(b => b.textContent);
const FIXED = alias => `이 자문 카드의 과제는 ${alias} 로 정해져 있습니다 — 다른 과제의 자문은 ＋ 새 자문으로 만드세요`;

test('자문 카드의 과제는 고정 — 과제가 있는 카드를 고른 채 다른 과제 칩을 눌러도 카드의 과제와 켜진 칩이 그대로이고 안내가 서며, 누른 과제는 다음 ＋ 새 자문의 과제가 된다', async t => {
  const { open, save, store } = fixture(t);
  twoProjects(store);
  store.gongmunDraft.consult.project = SOC;
  const view = await open();
  const { $, click, state } = view;
  assert.equal(cardProject(view), '과제 [SOC] ' + SOC);
  assert.deepEqual(litChips(view), ['SOC']);
  await click('#gmPick [data-proj="1"]');
  assert.equal(state.work.consult.project, SOC);
  assert.equal(cardProject(view), '과제 [SOC] ' + SOC);
  assert.deepEqual(litChips(view), ['SOC'], '켜진 칩은 늘 고른 카드의 과제');
  assert.equal($('#gmStatus').textContent, FIXED('SOC'));
  await save();
  assert.equal(store.gongmunDraft.consult.project, SOC);
  assert.equal(store.gongmunDraft.lastProject, MMC, '누른 과제는 기억한다');
  await click('#gmCardNew');
  assert.equal(cardProject(view), '과제 [MMC] ' + MMC, '새 자문은 기억해 둔 과제로 시작한다');
  assert.deepEqual(litChips(view), ['MMC']);
  assert.equal($('[data-card="consult"] .gm-card-project').textContent, '과제 [SOC] ' + SOC, '앞 카드는 그대로');
});

test('과제 없는 자문 카드는 처음 고른 과제가 들고 그 뒤로는 바뀌지 않는다 — ＋ 새 자문은 기억해 둔 과제로 시작해 아무것도 넣기 전부터 고정이다', async t => {
  const { open, save, store } = fixture(t);
  twoProjects(store);
  const view = await open();
  const { $, click, state } = view;
  // 기억해 둔 과제가 없고 과제가 둘이면 새 자문은 과제 없이 연다.
  await click('#gmCardNew');
  const picked = view.selected();
  assert.equal(cardProject(view), '과제 미선택');
  assert.deepEqual(litChips(view), []);
  await click('#gmPick [data-proj="1"]');
  assert.equal(state.work.consult.project, MMC, '처음 고른 과제가 카드의 과제');
  await click('#gmPick [data-proj="0"]');
  assert.equal(state.work.consult.project, MMC, '그 뒤로는 칩이 바꾸지 않는다');
  assert.deepEqual(litChips(view), ['MMC']);
  assert.equal($('#gmStatus').textContent, FIXED('MMC'));
  // 기억해 둔 과제(SOC — 바로 앞에서 누른 것)로 연 새 자문은 아무것도 넣지 않았어도 고정이다(2026-12-19 fable·astra 협의).
  await click('#gmCardNew');
  const fresh = view.selected();
  assert.equal(cardProject(view), '과제 [SOC] ' + SOC);
  await click('#gmPick [data-proj="1"]');
  assert.equal(state.work.consult.project, SOC, '빈 새 카드도 칩이 바꾸지 않는다');
  assert.deepEqual(litChips(view), ['SOC']);
  assert.equal($('#gmStatus').textContent, FIXED('SOC'));
  await save();
  const reopened = await open();
  for (const [id, project] of [[fresh, SOC], [picked, MMC]]) {
    await reopened.click(`.gm-card-pick[data-card="${id}"]`);
    await reopened.click(`#gmPick [data-proj="${project === SOC ? 1 : 0}"]`);
    assert.equal(reopened.state.work.consult.project, project, '다시 열어도 고정');
  }
});

test('카드 고치기 줄(⋯)의 과제 — 저장해야 바뀌고(취소·완료 표시는 그대로), 과제를 따라 정해지는 것이 따라가며, 목록에서 빠진 지금 과제는 그대로 남는다', async t => {
  const { open, save, store } = fixture(t);
  twoProjects(store);
  store.gongmunDraft.consult.project = SOC;
  const view = await open();
  const { $, click, state } = view;
  const options = v => [...v.$('#gmCardProject').options].map(o => [o.value, o.textContent]);
  const choose = (v, value) => {
    v.$('#gmCardProject').value = value;
    v.$('#gmCardProject').dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  await click('.gm-card-tools');
  assert.ok(!$('#gmCardProjRow').hidden);
  assert.deepEqual(options(view), [[SOC, '[SOC] ' + SOC], [MMC, '[MMC] ' + MMC]]);
  assert.equal($('#gmCardProject').value, SOC);
  choose(view, MMC);
  await click('#gmCardCancel');
  assert.equal(state.work.consult.project, SOC, '취소하면 그대로');
  await click('.gm-card-tools');
  assert.equal($('#gmCardProject').value, SOC, '다시 펴면 카드의 과제');
  choose(view, MMC);
  await click('#gmCardDone');
  assert.equal(state.work.consult.card.done, true);
  assert.equal(state.work.consult.project, SOC, '완료 표시는 과제를 바꾸지 않는다 — 저장으로만');
  await click('.gm-card-tools');
  assert.equal($('#gmCardProject').value, SOC);
  choose(view, MMC);
  await click('#gmCardSave');
  assert.equal(state.work.consult.project, MMC);
  assert.equal(cardProject(view), '과제 [MMC] ' + MMC);
  assert.deepEqual(litChips(view), ['MMC'], '켜진 칩이 따라간다');
  assert.match($('#gmProjInfo').textContent, /별명 MMC/, '과제 기본 내용이 따라간다');
  await click('#gmPick [data-proj="0"]');
  assert.equal(state.work.consult.project, MMC, '바꾼 뒤에도 칩은 바꾸지 않는다');
  await save();
  assert.equal(store.gongmunDraft.consult.project, MMC);
  store.gongmunProjects = [{ name: SOC, alias: 'SOC' }];
  const reopened = await open();
  await reopened.click('.gm-card-tools');
  assert.deepEqual(options(reopened), [[MMC, MMC + ' (목록에 없음)'], [SOC, '[SOC] ' + SOC]]);
  assert.equal(reopened.$('#gmCardProject').value, MMC);
  await reopened.click('#gmCardSave');
  assert.equal(reopened.state.work.consult.project, MMC, '그대로 저장하면 과제가 빠지지 않는다');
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
  assert.match($('#gmCardWarning').textContent, /OneDrive와 다른 PC/);
  await click('#gmCardKeep');
  assert.equal(store.personalDeletedCards, undefined);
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
  assert.deepEqual(store.personalDeletedCards, ['consult']);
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

// 2026-12-19 — 메일 탭의 자문 서류 송부가 그 메일의 자문 카드(이름·과제·공문 기록)를 묻는다. 위원 주소와 맡은 문건이 꼭 같은 카드가 하나일 때만.
test('consultCardOf — 보낸 메일의 배정과 같은 카드가 하나면 그 카드의 이름·과제·공문 기록, 아니면 수만(열기 전에도 저장소의 카드로)', async t => {
  const { open, store } = fixture(t);
  const { draft, consult } = store.gongmunDraft.consult;
  const mail = consultMailAssignments(['kim@example.org'], draft.cases, consult);
  store.gongmunDraft.consult.project = '전기차 과제';
  store.gongmunDraft.consult.card = { id: 'consult', no: 1, docs: { after: { at: '2026-12-19', docNo: 'D-9', by: 'user' } } };
  const before = await open('', false);
  assert.deepEqual(await before.cardOf(mail), { count: 1, id: 'consult', name: '기존 주제', project: '전기차 과제', docs: { after: { at: '2026-12-19', docNo: 'D-9', by: 'user' } } });
  const roster = await before.cardOf(mail, { roster: true });
  assert.deepEqual(roster.names, ['김위원']);
  assert.deepEqual(roster.assignments, mail);
  assert.deepEqual(await before.cardOf([{ ...mail[0], topics: ['다른 문건'] }]), { count: 0 });
  const view = await open();
  assert.equal((await view.cardOf(mail)).name, '기존 주제', '열어 둔 카드(메모리)로도 같다');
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
  store.personalDeletedCards = ['consult:previous'];
  const { $, click, selected } = await open();
  await click('.gm-card-tools');
  await click('#gmCardDelete');
  await click('#gmCardRemove');
  assert.equal($('#gmCardCount').textContent, '0');
  assert.ok(!store.gongmunDraft.consult && !$('#gmStartOpinions').hidden);
  assert.deepEqual(store.personalDeletedCards, ['consult:previous', 'consult']);
  assert.ok(!store.gongmunMail.consult);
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
  // 원 카드는 자문 전 공문을 했다(2026-12-19 — 위원 추가 카드의 공문이 원 자문을 밝힌다).
  const docs = { before: { at: '2026-12-14', docNo: 'HER-2026-000001', by: 'user' } };
  store.gongmunDraft.consult.card = { id: 'consult', no: 1, name: '', done: false, docs };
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
  assert.deepEqual(made.card.from, { id: 'consult', name: '기존 주제', subject: '기존 주제', works: ['[자문1] 보고서'], docs }, '원 카드를 적어 둔다');
  assert.equal(made.card.docs, undefined, '공문 기록은 그 카드 자신의 것');
  assert.equal($('.gm-card-pick[aria-pressed="true"] .gm-card-doc').textContent, '공문 없음');
  assert.deepEqual(mailFilesOf(made).map(f => [f.name, f.dataUrl]), mailFilesOf(files.get('consult')).map(f => [f.name, f.dataUrl]), '메일 첨부도 원 카드와 같다');
  assert.equal($('#gmMailTo').value, '');
  await click('#gmExperts [data-act="add-expert"]');
  input('#gmExperts [data-f="name"]', '박위원');
  assert.match($('#gmBody').value, /박위원/);
  assert.doesNotMatch($('#gmBody').value, /김위원/);
  const joined = /추가참여 : 「기존 주제」 자문\(자문 전 공문 HER-2026-000001, 2026\. 12\. 14\.\)에 위 자문위원 추가 — \[자문1\] 보고서/;
  assert.match($('#gmBody').value, joined, '공문 본문에 추가로 참여하는 위원과 원 자문');
  await click('#gmStageAfter');
  assert.match($('#gmBody').value, joined, '자문 후 공문에도');
  assert.match($('#gmBody').value, /3\. 전문가 개인 서류\(통합본\) 1부\./, '원 카드가 자문 전 공문을 했어도 이 카드에 없으면 개인 서류까지');
  await click('#gmStageBefore');
  await save();
  assert.equal(files.get(id).files[0].dataUrl, data('A'));
  const kept = store.gongmunDraft.consultOthers[0];
  assert.deepEqual([kept.card.id, kept.consult.experts[0].name, kept.body], ['consult', '김위원', '기존 공문']);
  assert.deepEqual(store.gongmunDraft.consult.card.from.works, ['[자문1] 보고서']);
  assert.equal(addedName('주제 (위원 추가)', ['주제 (위원 추가)']), '주제 (위원 추가 2)');
  // 원 카드를 지워도 새 카드의 공문은 적어 둔 원 자문을 쓴다.
  const again = await open();
  await again.click('.gm-card-pick[data-card="consult"]');
  await again.click('.gm-card-tools');
  await again.click('#gmCardDelete');
  await again.click('#gmCardRemove');
  assert.equal(again.selected(), id);
  await again.click('#gmViewDoc');
  assert.match(again.$('#gmBody').value, joined);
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
  assert.equal(round($, 'consult'), '1R');
  assert.equal(round($, second), '2R');
  assert.match($(pick(second)).title, /^2R 기존 주제/);
  assert.match($('.gm-card-tools').getAttribute('aria-label'), /^2R /);
  await click('.gm-card-tools');
  input('#gmCardName', '외부 위원');
  await click('#gmCardSave');
  await click('#gmCardAdd');
  const third = selected();
  assert.equal(round($, third), '3R');
  await save();
  const reopened = await open();
  assert.deepEqual(['consult', second, third].map(id => round(reopened.$, id)), ['1R', '2R', '3R']);
  await reopened.click(pick(second));
  await reopened.click('.gm-card-tools');
  await reopened.click('#gmCardDelete');
  assert.match(reopened.$('#gmCardWarning').textContent, /2R 외부 위원/);
  await reopened.click('#gmCardRemove');
  assert.equal(round(reopened.$, third), '3R');
  await reopened.click(pick('consult'));
  await reopened.click('#gmCardAdd');
  assert.equal(round(reopened.$, reopened.selected()), '4R');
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
  assert.equal(badge('consult')?.textContent, '1R');
  assert.equal(badge('consult:c2'), null);
  assert.equal(badge('consult:c4')?.textContent, '2R');
  assert.equal(badge('consult:c5')?.textContent, '3R');
  assert.equal(badge('consult:c5').nextElementSibling.tagName, 'SPAN', '제목 말줄임 바깥에서 보인다');
  assert.equal((await open('consult')).$('.gm-card-round')?.textContent, '3R');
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

test('공문 자문 기간은 참여 위원의 기한을 모아 전·후 본문과 세부내역에 쓰고 개인 메일과 분리한다', async t => {
  const { open, store } = fixture(t);
  store.gongmunPreset = { dept: '친환경연구팀', head: '부서장' };
  const w = store.gongmunDraft.consult;
  w.body = '직접 쓴 문구\n    (2) 자문일자 : [자문기간]';
  w.draft.method = '서면';
  w.consult.experts[0].replyBy = '2027-01-02';
  addExpert(w.consult, { name: '이위원', email: 'lee@example.org', replyBy: '2026-12-29' });
  addExpert(w.consult, { name: '미배정', replyBy: '2027-02-05' }).works = [];
  w.draft.cases = casesFrom(w.consult);
  const actions = createDispatcher({ log() {} });
  let sent, detail;
  actions.run = async record => { sent = record.input; return { tabId: 7, docId: 'D1', steps: [] }; };
  const detailPdf = async d => { detail = d; return { name: '세부내역.pdf', bytes: new Uint8Array([1]), pages: 1 }; };
  const { $, click, input } = await open('', true, { actions, detailPdf, me: () => '기안자' });
  const period = '2026. 12. 29. ~ 2027. 1. 2. (5일)';
  const first = '#gmExperts [data-f="replyBy"]';
  const second = '#gmExperts .gmc-experts li:nth-child(2) [data-f="replyBy"]';
  assert.equal($('#gmBody').value, '직접 쓴 문구\n    (2) 자문일자 : ' + period);
  assert.doesNotMatch($('#gmNeed').textContent, /자문 일자/);
  assert.match($('.gm-card-meta').textContent, /2026\.12\.29 – 2027\.01\.02/);
  await click('#gmViewMail');
  await click('#gmMailModeEach');
  assert.match($('#gmMailBody').value, /회신 기한: 2027\. 1\. 2\./);
  assert.doesNotMatch($('#gmMailBody').value, /2026\. 12\. 29\./);
  await click('#gmViewExperts');
  input(first, '');
  assert.match($('#gmBody').value, /2026\. 12\. 29\. \(1일\)$/);
  input(second, '');
  assert.equal($('#gmBody').value, w.body);
  assert.match($('#gmNeed').textContent, /자문 일자/);
  input(second, '2026-12-29');
  input(first, '2027-01-02');
  await click('#gmViewDoc');
  await click('#gmStageAfter');
  assert.ok($('#gmBody').value.includes('자문일자 : ' + period));
  await click('#gmStageBefore');
  await click('#gmWrite');
  await settle();
  assert.ok(sent, $('#gmWriteState').textContent);
  assert.deepEqual([sent.draft.from, sent.draft.to], ['2026-12-29', '2027-01-02']);
  assert.ok(sent.body.includes('자문일자 : ' + period));
  assert.equal(new Map(detail.info).get('자문일자'), period);
  assert.equal($('#gmF_from').value, '');
  assert.equal($('#gmF_to').value, '');
});

test('건별 자문료 — 자문 내역과 파일 양쪽에서 서면·대면 시간·동일 금액을 바꿔도 공문과 저장한 합계가 같다', async t => {
  const { open, save, store } = fixture(t);
  const w = store.gongmunDraft.consult;
  w.body = null;
  w.draft.method = '대면';
  w.draft.unit = 350000;
  const m = w.consult;
  m.experts[0].grade = 'A';
  addExpert(m, { name: '이위원', grade: 'A' });
  addExpert(m, { name: '박위원', grade: 'AA' });
  addFiles(m, 'works', [{ src: '다른 문서.pdf', size: 1 }]);
  for (const e of m.experts) e.works = m.works.map(x => x.id);
  const { $, click, input, state } = await open();
  const cost = () => state.work.consult.draft.fee;
  assert.equal(cost(), 1400000);
  await click('#gmWorkFees [data-all-method="서면"]');
  assert.equal(cost(), 1200000);
  assert.equal($('#gmF_method').value, '서면');
  assert.deepEqual(state.work.consult.draft.cases.map(c => c.fee), Array(6).fill(200000));
  const draft = '#gmWorkFees .gmc-fee-item:last-child ';
  const files = '#gmWorks .gmc-works > li:last-child ';
  assert.equal($(draft + '[data-basis]').textContent, '200,000원 × 3명');
  assert.equal($(draft + '[data-work-terms]').textContent.match(/200,000원/g)?.length, 1, '서면 단가는 한 번만 표시한다');
  assert.match($(files + '[data-basis]').title, /1인 200,000원 고정/);
  input(draft + '[data-f="method"]', '대면');
  assert.ok(!$(draft + '[data-work-terms]').classList.contains('is-written'));
  assert.equal($(files + '[data-f="feeMode"]').hidden, false);
  input(draft + '[data-f="hours"]', '2');
  assert.equal($(files + '[data-f="hours"]').value, '2');
  assert.equal($(files + '[data-subtotal]').textContent, '1,400,000원');
  assert.equal(cost(), 2000000);
  assert.match($('#gmBody').value, /서면 · 대면/);
  assert.match($('#gmBody').value, /2,000,000원/);
  input(files + '[data-f="feeMode"]', 'flat');
  input(files + '[data-f="fee"]', '250000');
  assert.equal(cost(), 1350000);
  assert.equal($(draft + '[data-subtotal]').textContent, '750,000원');
  input(draft + '[data-f="method"]', '서면');
  assert.ok($(files + '[data-work-terms]').classList.contains('is-written'));
  assert.equal($(draft + '[data-basis]').textContent, '200,000원 × 3명');
  assert.equal(cost(), 1200000, '기존 금액과 등급은 서면에 적용되지 않는다');
  input(draft + '[data-f="method"]', '대면');
  input(draft + '[data-f="feeMode"]', 'grade');
  input(draft + '[data-f="hours"]', '1.5');
  assert.equal(cost(), 1650000);
  await save();
  const reopened = await open();
  assert.equal(reopened.state.work.consult.draft.fee, 1650000);
  assert.equal(reopened.$(files + '[data-f="hours"]').value, '1.5');
  assert.deepEqual(reopened.state.work.consult.consult.experts.map(x => x.grade), ['A','A','AA']);
});

test('저장된 등급 금액이 남아도 서면 4명 × 2건은 두 탭·공문 표 모두 위원별 40만원, 전체 160만원이다', async t => {
  const { open, store } = fixture(t);
  const w = store.gongmunDraft.consult;
  const m = w.consult;
  addFiles(m, 'works', [{ src: '두 번째 보고서.pdf', size: 1 }]);
  m.experts[0].grade = 'A';
  for (const [name, grade] of [['이위원', 'A'], ['박위원', 'AA'], ['최위원', 'AAA']]) addExpert(m, { name, grade, email: 'expert' + m.experts.length + '@example.org' });
  for (const e of m.experts) e.works = m.works.map(x => x.id);
  w.body = null;
  Object.assign(w.draft, { method: '대면', unit: 200000, fee: 2200000, cases: casesFrom(m, {}, { method: '대면' }) });
  store.gongmunMail.consult.body = '3. 자문 방식 및 비용: 서면\n4. 비용: 각20만원 총 40만원\n별도 안내';
  const { $, state, click, input } = await open();
  const all = selector => [...$('#gmWorkspace').querySelectorAll(selector)];
  assert.match($('#gmBody').value, /2,200,000원/);
  input('#gmBody', $('#gmBody').value + '\n추가 안내');
  await click('#gmWorkFees [data-all-method="서면"]');
  assert.equal(state.work.consult.draft.fee, 1600000);
  assert.deepEqual(state.work.consult.draft.cases.map(row => row.fee), Array(8).fill(200000));
  for (const id of ['gmWorkFees', 'gmWorks']) {
    assert.deepEqual(all('#' + id + ' [data-subtotal]').map(n => n.textContent), ['800,000원', '800,000원']);
    assert.equal($('#' + id + ' [data-sum]').textContent, '전체 예산 1,600,000원');
  }
  assert.match($('#gmExperts [data-sum]').textContent, /표 8줄 · 전체 예산 1,600,000원/);
  assert.equal(all('#gmExperts [data-act="pick"]').filter(n => n.title.includes('200,000원')).length, 8);
  assert.equal($('#gmBody').value.match(/2건 \| 400,000원/g)?.length, 4);
  assert.match($('#gmBody').value, /8건 \| 1,600,000원/);
  assert.match($('#gmBody').value, /추가 안내/);
  const record = draftForRecord('consult', state.work.consult.draft);
  assert.equal(record.fee, 1600000);
  const detail = consultDetail(record);
  assert.equal(detail.groups.length, 4);
  assert.deepEqual(detail.groups.flatMap(g => g.items.map(i => i.fee)), Array(8).fill('200,000원'));
  await click('#gmViewMail');
  await click('#gmMailModeEach');
  assert.equal(all('#gmMailPeople [data-pick]').length, 4);
  for (let i = 0; i < 4; i++) {
    all('#gmMailPeople [data-pick]')[i].click();
    assert.match($('#gmMailBody').value, /서면\(1건당 20만원, 2건 : 40만원\)\n별도 안내/);
    assert.doesNotMatch($('#gmMailBody').value, /4\. 비용|60만원|80만원/);
  }
});

test('배정 모형이 없는 대면 초안에서는 같은 보고서라도 위원별 금액으로 건별 소계를 보여 준다', async t => {
  const { open, store } = fixture(t);
  const w = store.gongmunDraft.consult;
  delete w.consult;
  w.body = null;
  Object.assign(w.draft, { method: '대면', unit: null, cases: [
    { name: '가위원', report: '공통 보고서', fee: 310000 },
    { name: '나위원', report: '공통 보고서', fee: 420000 },
  ] });
  const { $ } = await open();
  assert.equal($('#gmWorkFees [data-subtotal]').textContent, '730,000원');
  assert.equal($('#gmWorks [data-basis]').title, '가위원 · 310,000원\n나위원 · 420,000원');
  assert.match($('#gmExperts .gmc-experts li:last-child [data-act="pick"]').title, /420,000원/);
});

test('라운드 병합 — 같은 과제의 위원만 골라 본문·세부내역·회신을 합치고, 일부만 쓴 카드는 전체 완료로 남기지 않는다', async t => {
  const { open, save, store, files: savedFiles } = fixture(t);
  twoProjects(store);
  store.gongmunPreset = { dept: '친환경연구팀', head: '부서장' };
  const first = store.gongmunDraft.consult;
  first.card = { id: 'consult', no: 1, rootId: null };
  first.project = SOC;
  addExpert(first.consult, { name: '이위원', email: 'lee@example.org' });
  store.gongmunMail.consult.sent = [{ at: 1, name: '김위원', to: ['old@example.org'], subject: '요청' }];
  Object.assign(first.draft, { method: '대면', unit: 200000, cases: casesFrom(first.consult, {}, {method:'대면',unit:200000}) });
  const second = addExpertsWork(first, { id: 'consult:two', no: 2, rootId: 'consult', round: 2 });
  savedFiles.set(second.card.id, { kind: second.card.id, files: structuredClone(savedFiles.get('consult').files) });
  second.hasFiles = true;
  second.card.docs = { before: { docNo: 'D1', at: '', by: 'user' } };
  addExpert(second.consult, { name: '박위원', email: 'park@example.org' });
  addExpert(second.consult, { name: '최위원', email: 'choi@example.org' });
  Object.assign(second.draft, { unit: 300000, cases: casesFrom(second.consult) });
  // 같은 원본에서 추가했어도 과제를 옮긴 카드는 섞을 수 없다.
  const other = addExpertsWork(first, { id: 'consult:other', no: 3, rootId: 'consult', round: 3 });
  other.project = MMC;
  addExpert(other.consult, { name: '정위원', email: 'jung@example.org' });
  other.draft.cases = casesFrom(other.consult);
  store.gongmunDraft.consultOthers = [second, other];
  const sources = [first, second, other];
  const addresses = sources.flatMap(w => w.consult.experts.map(e => e.email));
  const originals = sources.map(w => w.draft.cases);
  const runs = [], merged = [];
  const actions = createDispatcher({ log() {} });
  actions.run = async (record, ctx) => { runs.push({ record, files: ctx.files }); return { tabId: 7, docId: 'D2', steps: [] }; };
  const consultOpinions = async (order, opts = {}) => {
    const positions = addresses.map(address => order(address, ['보고서']));
    const people = addresses.map((address, i) => ({ address, order: positions[i], state: 'ready', count: 1, total: 1,
      personal: { checked: true, received: 4, total: 4 } })).filter(p => p.order >= 0);
    if (!opts.merge) return { people };
    const own = people.filter(p => typeof opts.personal === 'function' ? opts.personal(p.order) : opts.personal);
    merged.push({ positions, personal: own.map(p => p.address) });
    return { people, bytes: new Uint8Array([1]), personal: { bytes: new Uint8Array([2]),
      people: own.map(p => ({ address: p.address, count: 4, missing: [] })) } };
  };
  const { $, click } = await open('', true, { actions, consultOpinions, me: () => '기안자' });
  await click('#gmViewDoc');
  assert.ok(!$('#gmMerge').hidden);
  await click('#gmMerge summary');
  const group = 'input[data-merge-card="consult:two"]';
  assert.equal($(group).checked, false);
  assert.equal($('input[data-merge-card="consult:other"]'), null);
  await click('#gmMergeSent');
  assert.match($('#gmBody').value, /김위원/);
  assert.doesNotMatch($('#gmBody').value, /이위원|박위원/);
  await click('input[data-merge-card="consult"]');
  await click('input[data-merge-card="consult"]');
  assert.ok($('#gmWrite').disabled, '선택한 위원이 없으면 공문 작성을 막는다');
  await click('#gmMergeAll');
  assert.match($('#gmBody').value, /김위원.*이위원.*박위원.*최위원/);
  assert.match($('#gmBody').value, /4건 \| 1,000,000원/);
  assert.match($('#gmBody').value, /자문 대상 보고서 1부/, '다른 카드에 복사된 동일 문건은 한 번만 첨부');
  assert.doesNotMatch($('#gmBody').value, /정위원|기존 공문/);
  await click('#gmMergeReset');
  assert.equal($('#gmBody').value, '기존 공문');
  assert.equal($(group).checked, false);

  await click('#gmStageAfter');
  await click(group);
  await click('input[data-source="consult"][data-merge-person="1"]');
  const body = $('#gmBody').value;
  assert.match(body, /김위원.*박위원.*최위원/);
  assert.doesNotMatch(body, /이위원|정위원/);
  assert.match(body, /3건 \| 800,000원/);
  await click('#gmWrite');
  await settle();
  assert.deepEqual(merged, [{ positions: [0, -1, 1, 2, -1], personal: ['kim@example.org'] }]);
  assert.equal(runs.length, 1, $('#gmWriteState').textContent);
  const { record, files } = runs[0];
  assert.equal(record.action, 'gongmun.consult');
  assert.equal(record.input.stage, 'after');
  assert.equal(record.input.body, body);
  assert.equal(record.input.draft.fee, 800000);
  assert.deepEqual(record.input.draft.cases.map(r => r.name), ['김위원', '박위원', '최위원']);
  assert.deepEqual(detailFirst(files).map(f => f.name), ['전문가자문의견서_통합본_3명.pdf', '전문가개인정보_통합본_1명.pdf']);
  assert.equal(new TextDecoder().decode(Uint8Array.from(atob(files[0].base64), c => c.charCodeAt(0))), '%PDF-detail 김위원,박위원,최위원');
  await click('#gmDone');
  await save();
  const saved = [store.gongmunDraft.consult, ...store.gongmunDraft.consultOthers];
  assert.deepEqual(saved.map(w => w.draft.cases), originals);
  assert.equal(saved[0].card.done, false);
  assert.equal(saved[0].card.docs?.after, undefined);
  assert.equal(saved[1].card.docs.before.docNo, 'D1');
  assert.equal(saved[1].card.docs.after.docNo, 'D2');
  assert.equal(saved[2].card.docs, undefined);
  const reopened = await open();
  const lookup = async address => (await reopened.cardOf([{ address, topics: ['보고서'] }])).docs;
  assert.match(reopened.$('.gm-card-pick[aria-pressed="true"] .gm-card-doc').textContent, /부분 공문 1명/);
  assert.equal((await lookup('kim@example.org')).after.docNo, 'D2');
  assert.equal(await lookup('lee@example.org'), null);
  await reopened.click('.gm-card-tools');
  await reopened.click('#gmCardPartialDocs input');
  await reopened.click('#gmCardSave');
  assert.equal(await lookup('kim@example.org'), null);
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
  const { $, click, input, state } = await open('', true, { actions, consultOpinions, me: () => '김거화' });
  await click('#gmViewDoc');
  assert.equal($('#gmStageBefore').getAttribute('aria-pressed'), 'true');
  assert.ok($('#gmOpinions').hidden);
  assert.equal($('#gmBody').value, '기존 공문');
  await click('#gmStageAfter');
  await settle();
  assert.match($('#gmBody').value, /완료되어 자문의견서를 첨부/);
  assert.match($('#gmBody').value, /1\. 자문 세부내역 1부\.\n {4}2\. 전문가 자문의견서\(통합본\) 1부\.\n {4}3\. 전문가 개인 서류\(통합본\) 1부\. {2}끝\./, '자문 전 공문이 없는 카드 — 개인 서류 줄도');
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
  assert.deepEqual(detailFirst(files).map(f => [f.name, f.type, atob(f.base64)]), [['전문가자문의견서_통합본_1명.pdf', 'application/pdf', '%PDF']]);
  assert.deepEqual(record.input.attach.map(a => a.name), ['자문세부내역.pdf', '전문가자문의견서_통합본_1명.pdf'], '세부내역 PDF 가 맨 앞(2026-12-19)');
  assert.deepEqual(record.input.draft.attach.map(a => a.files), [['자문세부내역.pdf'], ['전문가자문의견서_통합본_1명.pdf']]);
  assert.equal(asked.at(-1).personal, true, '자문 전 공문이 없으니 개인 서류도 달라고 한다');
  assert.doesNotMatch(record.input.body, /개인 서류/, '개인 서류를 하나도 못 찾으면 틀로 만든 본문의 첨부 줄에서 뺀다');
  assert.match($('#gmStatus').textContent, /의견서가 빠진 위원: 이위원\(회신 없음\).*개인 서류를 한 부도 찾지 못해 자문의견서만 첨부했습니다/);
  assert.match($('#gmWriteState').textContent, /작성 완료/);
  const chip = () => $('.gm-card-pick[aria-pressed="true"] .gm-card-doc').textContent;
  assert.equal(chip(), '자문 후 공문 · 상신 미확인', '패널로 쓴 공문은 카드에 남는다 — 이력에 없으면 상신 미확인');
  assert.deepEqual([state.work.consult.card.docs.after.docNo, state.work.consult.card.docs.after.by], ['D1', 'panel']);
  assert.match(state.work.consult.card.docs.after.at, /^\d{4}-\d{2}-\d{2}$/);
  await click('#gmStageBefore');
  assert.ok($('#gmWriteState').classList.contains('hidden'), '자문 전 공문을 쓴 것은 아니다');
  assert.equal($('#gmStageNote').textContent, '이 카드는 자문 후 공문을 했습니다(D1 · 상신 미확인) — 둘 중 하나만 하면 됩니다.');
  assert.ok(!$('#gmStageNote').hidden);
  await click('#gmWrite');
  await settle();
  assert.equal(runs[1].record.input.stage, 'before');
  assert.deepEqual(runs[1].files.map(f => f.name), ['자문세부내역.pdf', name], '자문 전 공문도 세부내역 PDF 가 맨 앞');
  assert.equal(chip(), '자문 전·후 공문 · 상신 미확인', '둘 다 써도 막지 않는다 — 둘 다 남긴다');
  await save();
  assert.deepEqual(Object.keys(store.gongmunDraft.consult.card.docs), ['after', 'before']);
  assert.equal(store.gongmunTemplates['consult.after'].list[0].title, '후 양식');
  assert.equal(store.gongmunTemplates.consult, undefined);
});

// 2026-12-19 사용자 지정: "자문이 이미 하나 나갔어. 이건 공문을 받은 건 인지 안받은 건 인지 확인이 가능해야함" · "2개중 하나 만 하면 되거든"
test('자문 카드마다 공문 칩 — 이미 나간 자문은 카드 고치기 줄에서 고르고(문서번호는 비워도 된다) 다시 열어도 남으며, 읽어 둔 공문 이력의 결재 상태를 붙인다. 다른 쪽을 고르면 둘 중 하나 안내', async t => {
  const { open, save, store } = fixture(t);
  const first = await open();
  const chip = view => view.$('.gm-card-pick[aria-pressed="true"] .gm-card-doc').textContent;
  const pickStage = (view, value) => {
    view.$('#gmCardDocStage').value = value;
    view.$('#gmCardDocStage').dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  assert.equal(chip(first), '공문 없음');
  await first.click('.gm-card-tools');
  assert.equal(first.$('#gmCardDocStage').value, 'none');
  assert.ok(first.$('#gmCardDocNo').disabled);
  pickStage(first, 'before');
  assert.ok(!first.$('#gmCardDocNo').disabled);
  await first.click('#gmCardSave');
  assert.equal(chip(first), '자문 전 공문');
  await save();
  assert.deepEqual(store.gongmunDraft.consult.card.docs, { before: { at: '', docNo: '', by: 'user' } });
  store.gongmunHist = { at: 1, rows: [{ id: 'HER-2026-001234', form: 'KR_EA_Research_Task', status: '결재처리중', box: 'requested', date: '2026-12-14', title: '자문 품의' }] };
  const view = await open();
  const { $, click, input } = view;
  assert.equal(chip(view), '자문 전 공문', '다시 열어도 남는다');
  await click('.gm-card-tools');
  assert.equal($('#gmCardDocStage').value, 'before');
  input('#gmCardDocNo', 'her-2026-001234');
  await click('#gmCardSave');
  assert.equal(chip(view), '자문 전 공문 · 결재중', '문서번호가 같은 이력 줄의 결재 상태');
  assert.match($('.gm-card-pick[aria-pressed="true"]').title, /자문 전 공문 · her-2026-001234 · 2026\.12\.14 · 결재중/);
  await click('#gmViewDoc');
  assert.ok($('#gmStageNote').hidden);
  await click('#gmStageAfter');
  assert.equal($('#gmStageNote').textContent, '이 카드는 자문 전 공문을 했습니다(her-2026-001234 · 결재중) — 둘 중 하나만 하면 됩니다. 그래서 개인 서류는 붙이지 않습니다 — 상신하지 않은 공문이면 카드의 ⋯ 공문 칸에서 고치세요.');
  assert.doesNotMatch($('#gmBody').value, /개인 서류/, '자문 전 공문을 한 카드의 자문 후 공문은 의견서만');
  assert.ok($('#gmWriteState').classList.contains('hidden'));
  await click('.gm-card-tools');
  pickStage(view, 'none');
  assert.ok($('#gmCardDocNo').disabled);
  await click('#gmCardSave');
  assert.equal(chip(view), '공문 없음');
  assert.ok($('#gmStageNote').hidden);
  assert.match($('#gmBody').value, /3\. 전문가 개인 서류\(통합본\) 1부\./, '자문 전 공문이 없어졌으니 개인 서류 줄');
  assert.match($('#gmWriteState').textContent, /개인 서류도 한 파일로 첨부합니다 — 문서설정의 공개 범위를 확인하세요/);
  await save();
  assert.equal(store.gongmunDraft.consult.card.docs, undefined);
});

// 2026-12-19 사용자 지정: "자문전 공문이 없으면으면 수신받은 자문의견 및 개인정보를 공문에 함께 첨부해야 해."
test('자문 전 공문이 없는 카드의 자문 후 공문 — 의견서 통합본과 개인 서류 통합본 두 파일을 붙이고 빠진 위원을 알린다. 자문 전 공문을 표시한 카드는 의견서만', async t => {
  const { open, store } = fixture(t);
  store.gongmunPreset = { dept: '친환경연구팀', head: '부서장' };
  addExpert(store.gongmunDraft.consult.consult, { name: '이위원', email: 'lee@example.org' });
  store.gongmunDraft.consult.draft.cases = casesFrom(store.gongmunDraft.consult.consult);
  const runs = [], asked = [];
  const actions = createDispatcher({ log() {} });
  actions.run = async (record, ctx) => { runs.push({ record, files: ctx.files }); return { tabId: 7, docId: 'D2', steps: [] }; };
  const pdf = s => new TextEncoder().encode(s);
  const consultOpinions = async (order, opts = {}) => {
    asked.push(opts);
    const people = [
      { address: 'kim@example.org', order: 0, state: 'ready', count: 1, total: 1, personal: { received: 4, total: 4, checked: true } },
      { address: 'lee@example.org', order: 1, state: 'ready', count: 1, total: 1, personal: { received: 2, total: 4, checked: true } },
    ];
    if (!opts.merge) return { people };
    const personal = { bytes: pdf('%PDF P'), skipped: [], people: [
      { address: 'kim@example.org', count: 4, missing: [] }, { address: 'lee@example.org', count: 2, missing: ['신분증 사본', '통장 사본'] }] };
    return { bytes: pdf('%PDF O'), people, skipped: [], ...(opts.personal ? { personal } : {}) };
  };
  const { $, click, state } = await open('', true, { actions, consultOpinions, me: () => '김거화' });
  await click('#gmViewDoc');
  await click('#gmStageAfter');
  await settle();
  assert.match($('#gmOpinionsText').textContent, /회신 첨부를 받은 위원 2\/2명 · 개인 서류 1\/2명.*이위원 — 개인 서류 2\/4종/);
  assert.match($('#gmWriteState').textContent, /개인 서류도 한 파일로 첨부합니다 — 문서설정의 공개 범위를 확인하세요/);
  await click('#gmWrite');
  await settle();
  assert.equal(asked.at(-1).personal, true);
  const { record, files } = runs[0];
  assert.deepEqual(detailFirst(files).map(f => [f.name, atob(f.base64)]), [['전문가자문의견서_통합본_2명.pdf', '%PDF O'], ['전문가개인정보_통합본_2명.pdf', '%PDF P']]);
  assert.deepEqual(record.input.attach.map(a => [a.name, a.kind]), [
    ['자문세부내역.pdf', '자문 세부내역'], ['전문가자문의견서_통합본_2명.pdf', '전문가 자문의견서(통합본)'], ['전문가개인정보_통합본_2명.pdf', '전문가 개인 서류(통합본)']]);
  assert.deepEqual(record.input.draft.attach.map(a => [a.label, a.files]), [
    ['자문 세부내역', ['자문세부내역.pdf']], ['전문가 자문의견서(통합본)', ['전문가자문의견서_통합본_2명.pdf']], ['전문가 개인 서류(통합본)', ['전문가개인정보_통합본_2명.pdf']]]);
  assert.match(record.input.body, /1\. 자문 세부내역 1부\.\n {4}2\. 전문가 자문의견서\(통합본\) 1부\.\n {4}3\. 전문가 개인 서류\(통합본\) 1부\. {2}끝\./);
  assert.match($('#gmWriteState').textContent, /작성 완료.*개인 서류 2명분을 첨부했습니다 — 공개 범위를 확인하세요/);
  assert.match($('#gmStatus').textContent, /개인 서류가 빠진 위원: 이위원\(신분증 사본·통장 사본 없음\)/);
  assert.deepEqual([state.work.consult.card.docs.after.docNo, state.work.consult.card.docs.after.by], ['D2', 'panel']);
  // 자문 전 공문을 했다고 표시하면 의견서만.
  await click('.gm-card-tools');
  $('#gmCardDocStage').value = 'before';
  $('#gmCardDocStage').dispatchEvent(new window.Event('change', { bubbles: true }));
  await click('#gmCardSave');
  assert.equal($('.gm-card-pick[aria-pressed="true"] .gm-card-doc').textContent, '자문 전 공문');
  assert.doesNotMatch($('#gmBody').value, /개인 서류/);
  assert.doesNotMatch($('#gmOpinionsText').textContent, /개인 서류/);
  assert.equal($('#gmStageNote').textContent, '이 카드는 자문 전 공문을 했습니다(D2) — 둘 중 하나만 하면 됩니다. 그래서 개인 서류는 붙이지 않습니다 — 상신하지 않은 공문이면 카드의 ⋯ 공문 칸에서 고치세요.', '고르기를 바꿔도 적어 둔 문서번호는 그대로 — 사람이 고른 것은 이력에 없어도 상신 미확인을 붙이지 않는다');
  await click('#gmWrite');
  await settle();
  assert.equal(asked.at(-1).personal, false);
  assert.deepEqual(runs[1].files.map(f => f.name), ['자문세부내역.pdf', '전문가자문의견서_통합본_2명.pdf']);
  assert.doesNotMatch(runs[1].record.input.body, /개인 서류/);
});

// 2026-12-19 fable·astra 협의 — 패널이 남긴 공문 기록은 창을 연 것뿐이라 이력에서 확인되기 전에는 상신 미확인으로 보이고, 그 문서를 임시보관함에서 지우면 카드 기록도 걷혀
// 자문 후 공문에 개인 서류가 다시 붙는다. 사람이 고른 같은 번호의 기록은 남는다. 개인 서류를 붙일지의 규칙(자문 전 기록이 있는가)은 그대로다.
test('패널이 남긴 자문 전 공문을 임시보관함에서 지우면 그 카드 기록도 걷혀 개인 서류가 다시 붙고, 사람이 고른 같은 번호의 기록은 남는다. 기록이 있는 동안 자문 후 쪽에 까닭 한 줄', async t => {
  const { open, save, store } = fixture(t);
  store.gongmunPreset = { dept: '친환경연구팀', head: '부서장' };
  const T = { id: 'D3', form: 'KR_EA_Research_Task', box: 'temp', status: '임시저장', date: '2026-12-19', title: '기존 주제 자문 품의' };
  store.gongmunHist = { at: Date.now(), from: '2000-01-01', to: '2099-12-31', span: '3m', rows: [T], reports: {}, notes: [] };
  const user = { before: { at: '', docNo: 'D3', by: 'user' } };
  store.gongmunDraft.consultOthers = [{ card: { id: 'consult:u', no: 2, name: '손으로 표시한 카드', done: false, docs: user }, draft: blankDraft('consult') }];
  const runs = [];
  const actions = createDispatcher({ log() {} });
  actions.run = async (record, ctx) => {
    runs.push({ record, files: ctx.files });
    return record.action === 'gongmun.delete' ? { absent: false } : { tabId: 7, docId: 'D3', steps: [] };
  };
  const pdf = s => new TextEncoder().encode(s);
  const consultOpinions = async (order, opts = {}) => {
    const people = [{ address: 'kim@example.org', order: 0, state: 'ready', count: 1, total: 1, personal: { received: 4, total: 4, checked: true } }];
    if (!opts.merge) return { people };
    return { bytes: pdf('%PDF O'), people, skipped: [], ...(opts.personal ? { personal: { bytes: pdf('%PDF P'), people: [{ address: 'kim@example.org', count: 4, missing: [] }], skipped: [] } } : {}) };
  };
  const { $, click, state } = await open('', true, { actions, consultOpinions, me: () => '김거화' });
  const chip = () => $('.gm-card-pick[aria-pressed="true"] .gm-card-doc').textContent;
  await click('#gmViewDoc');
  await click('#gmWrite');
  await settle();
  assert.equal(runs.at(-1).record.input.stage, 'before');
  assert.equal(chip(), '자문 전 공문 · 임시보관', '이력에 임시보관으로 있으면 그 상태');
  await click('#gmStageAfter');
  await settle();
  assert.equal($('#gmStageNote').textContent, '이 카드는 자문 전 공문을 했습니다(D3 · 임시보관) — 둘 중 하나만 하면 됩니다. 그래서 개인 서류는 붙이지 않습니다 — 상신하지 않은 공문이면 카드의 ⋯ 공문 칸에서 고치세요.');
  assert.doesNotMatch($('#gmBody').value, /개인 서류/);
  // 공문 이력의 임시보관 카드를 펴고 삭제를 두 번 누른다(행위 gongmun.delete — 가짜).
  const card = id => $(`#gmHistList [data-id="${id}"]`);
  card('D3').querySelector('.gm-hist-head').click();
  await settle();
  card('D3').querySelector('[data-act="del"]').click();
  await settle();
  card('D3').querySelector('[data-act="del"]').click();
  for (let i = 0; i < 40 && !/지웠습니다|지우지 못했습니다/.test($('#gmStatus').textContent); i++) await settle();
  assert.match($('#gmStatus').textContent, /임시보관 공문을 지웠습니다 — D3/);
  assert.equal(runs.at(-1).record.action, 'gongmun.delete');
  assert.equal(chip(), '공문 없음', '패널이 남긴 기록은 걷힌다');
  assert.equal(state.work.consult.card.docs, undefined);
  assert.ok($('#gmStageNote').hidden);
  assert.match($('#gmBody').value, /3\. 전문가 개인 서류\(통합본\) 1부\./, '자문 전 공문이 없어졌으니 개인 서류 줄');
  assert.match($('#gmOpinionsText').textContent, /개인 서류 1\/1명/);
  assert.deepEqual(state.consultOthers.find(w => w.card.id === 'consult:u').card.docs, user, '사람이 고른 같은 번호의 기록은 남는다');
  await click('#gmWrite');
  await settle();
  assert.deepEqual(runs.at(-1).files.map(f => f.name), ['자문세부내역.pdf', '전문가자문의견서_통합본_1명.pdf', '전문가개인정보_통합본_1명.pdf'], '자문 후 공문에 개인 서류가 다시 붙는다');
  await save();
  assert.equal(store.gongmunDraft.consult.card.docs.before, undefined);
  assert.deepEqual(store.gongmunDraft.consultOthers.find(w => w.card.id === 'consult:u').card.docs, user);
});

// 2026-12-19 사용자 지정: "공문 내용에 자문 세부내역을 넣지 말고 저건 PDF 첨부파일로 넣도록 하고 각 위원별 자문 건수 및 비용/소속/직위 정도만 테이블로 넣도록 해줘"
test('자문 공문 — 본문 표는 위원마다 한 줄(미리보기도), 쓸 때 세부내역 PDF 를 맨 앞에 붙이고, 못 만들면 쓰지 않는다', async t => {
  const { open, store } = fixture(t);
  store.gongmunPreset = { dept: '친환경연구팀', head: '부서장' };
  addExpert(store.gongmunDraft.consult.consult, { name: '이위원', email: 'lee@example.org' });
  store.gongmunDraft.consult.draft.cases = casesFrom(store.gongmunDraft.consult.consult);
  store.gongmunDraft.consult.body = null;
  const runs = [];
  const actions = createDispatcher({ log() {} });
  actions.run = async (record, ctx) => { runs.push({ record, files: ctx.files }); return { tabId: 7, docId: 'D5', steps: [] }; };
  let fail = true;
  const seen = [];
  const detailPdf = async d => {
    seen.push(d);
    if (fail) throw new Error('캔버스가 없습니다');
    return { name: '자문세부내역.pdf', bytes: new TextEncoder().encode('%PDF-detail'), pages: 1 };
  };
  const { $, click } = await open('', true, { actions, detailPdf, me: () => '김거화' });
  await click('#gmViewDoc');
  const body = $('#gmBody').value;
  assert.match(body, /\| 연번 \| 자문위원 \| 소속 \| 직위 \| 자문 건수 \| 자문료 \|\n\| 1 \| 김위원 \|[^\n]*\| 1건 \|[^\n]*\n\| 2 \| 이위원 \|[^\n]*\| 1건 \|/);
  assert.doesNotMatch(body, /\| 대상 보고서 \|/, '표에 대상 보고서 칸이 없다');
  assert.match(body, /※ 첨 부\n {4}1\. 자문 세부내역 1부\./);
  const head = [...document.querySelectorAll('table th')].map(c => c.textContent);
  assert.ok(head.includes('자문 건수') && !head.includes('대상 보고서'), '본문 표 미리보기도 위원별 표');
  await click('#gmWrite');
  await settle();
  assert.equal(runs.length, 0, '세부내역 PDF 를 못 만들면 본문(※ 첨부 1. 자문 세부내역)과 어긋나므로 쓰지 않는다');
  assert.match($('#gmWriteState').textContent, /자문 세부내역 PDF 를 만들지 못해 공문을 쓰지 않았습니다\. 캔버스가 없습니다/);
  fail = false;
  await click('#gmWrite');
  await settle();
  assert.equal(runs.length, 1);
  assert.deepEqual(seen.at(-1).groups.map(g => [g.no, g.name, g.items.length]), [[1, '김위원', 1], [2, '이위원', 1]]);
  assert.equal(runs[0].files[0].name, '자문세부내역.pdf');
  assert.deepEqual(runs[0].record.input.attach[0], { name: '자문세부내역.pdf', kind: '자문 세부내역' });
  assert.deepEqual(runs[0].record.input.draft.attach[0], { label: '자문 세부내역', files: ['자문세부내역.pdf'] });
});

// 2026-12-22 사용자 지정: "자문카드는 자문내역을 입력할때 해당되는 자문 내역만 보이면 되지 다른 것들은 필요 없을거 같아, 진행중인 자문 내역만 따로 보여주는게 있으면 될거 같아."
test('자문 카드 목록은 고른 카드 한 장만 — 진행중 n 으로 완료하지 않은 카드를 펼쳐 고르고(완료한 카드는 아래 단추로), 고르면 다시 그 카드만 남는다', async t => {
  const { open } = fixture(t);
  const { $, click, selected } = await open();
  const shownIds = () => [...document.querySelectorAll('#gmCardList .gm-card-item:not([hidden]) .gm-card-pick')].map(b => b.dataset.card);
  assert.ok($('#gmCardMore').hidden, '카드가 한 장이면 펼칠 것이 없다');
  await click('#gmCardNew');
  const second = selected();
  await click('#gmCardNew');
  const third = selected();
  assert.deepEqual(shownIds(), [third], '새 카드를 만들어도 고른 카드 한 장만');
  assert.equal($('#gmCardMore').hidden, false);
  assert.match($('#gmCardMore').textContent, /^진행중 3$/);
  // 둘째 카드를 완료로 — 진행중 수에서 빠지고 펼쳐도 보이지 않는다.
  await click(`.gm-card-pick[data-card="${second}"]`);
  await click('.gm-card-tools');
  await click('#gmCardDone');
  assert.deepEqual(shownIds(), [second], '완료한 카드라도 고른 카드는 보인다');
  assert.match($('#gmCardMore').textContent, /^진행중 2$/);
  await click(`.gm-card-pick[data-card="${third}"]`);
  await click('#gmCardMore');
  assert.equal($('#gmCardMore').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(shownIds(), [third, 'consult'], '펼치면 진행중 카드만');
  assert.match($('[data-done-toggle]').textContent, /완료 1건도 보기/);
  await click('[data-done-toggle]');
  assert.deepEqual(shownIds(), [third, second, 'consult'], '완료한 카드도');
  assert.match($('[data-done-toggle]').textContent, /완료 1건 숨기기/);
  // 고르면 접히고 그 카드만 남는다.
  await click('.gm-card-pick[data-card="consult"]');
  assert.equal(selected(), 'consult');
  assert.equal($('#gmCardMore').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(shownIds(), ['consult']);
  // 펼친 채 이미 고른 카드를 눌러도 접힌다. 단추를 다시 눌러도 접힌다.
  await click('#gmCardMore');
  await click('.gm-card-pick[data-card="consult"]');
  assert.deepEqual(shownIds(), ['consult']);
  await click('#gmCardMore');
  await click('#gmCardMore');
  assert.deepEqual(shownIds(), ['consult']);
  assert.equal($('[data-done-toggle]'), null);
});
