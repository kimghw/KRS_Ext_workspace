// 메일·금고에 접근하지 않고 가상 장부만으로 자문 묶음의 자동 송부 조건을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readZip } from '../../src/zip.js';
import { consultPeople } from '../consult.js';
import { handoffScope } from '../handoffready.js';
import { handoffGroup } from '../handoff.js';
import { AUTO_STATE, createHandoffAgent, TEAMS_ZIP_MAX } from '../handoffagent.js';
import { normalizeBook } from '../model.js';

const ids = ['s1', 's2'];
function checked(item) {
  const [p] = consultPeople(item);
  item.consult.review = { people: [{
    address: p.address, stamp: p.stamp,
    checks: p.rows.map(() => ({ state: 'received', name: '서류.pdf' })),
    origins: p.rows.map(() => ({ messageId: 'reply', attachmentId: 'doc' })),
  }] };
  return p;
}
function sample() {
  const book = normalizeBook({ me: 'me@krs.co.kr', items: ids.map(id => {
    const address = id + '@example.org', key = 'addr:' + address;
    return {
      id, subject: '자문 요청', to: [address], expect: [{ key, addresses: [address], state: 'done' }],
      consult: { batch: 'b', assignments: [{ address, topics: ['A', 'B'] }] },
      replies: [{
        id: 'reply', key, from: address, kind: 'reply', review: 'accepted', counted: true, subject: '비공개 회신',
        hasAttachments: true, attachments: [{ id: 'doc', name: '서류.pdf', stored: true, size: 10 }],
      }],
    };
  }) });
  book.items.forEach(checked);
  return book;
}

test('전원 최신 수신이면 확인함 없이 준비된다. 송부 이력과 제외한 위원을 각각 구분한다', () => {
  const book = sample(), [one, two] = book.items;
  const [p] = consultPeople(one);
  one.consult.handoffs = [{ address: p.address, stamp: p.sign, at: '2026-12-23' }];
  const ready = handoffScope(book, ids);
  assert.equal(ready.key, 'batch:b');
  assert.equal(ready.why, '');
  assert.equal(ready.wait, '');
  assert.equal(ready.members.length, 2);
  assert.ok(ready.members[0].person.handoff);
  two.expect[0].state = 'excluded';
  two.replies = [];
  const subset = handoffScope(book, ids);
  assert.equal(subset.why + subset.wait, '');
  assert.deepEqual(subset.members.map(m => m.person.address), [p.address]);
  assert.notEqual(subset.fingerprint, ready.fingerprint);
  one.expect[0].state = 'excluded';
  assert.match(handoffScope(book, ids).why, /제외/);
});

test('단독 메일과 묶음을 구분하고 일부만 선택·복수 묶음·등록 대기·종료·배정 누락을 거절한다', () => {
  const book = sample();
  for (const bad of [[], ['s1'], ['s1', 's1'], [...ids, 'unknown']]) assert.ok(handoffScope(book, bad).why);
  delete book.items[0].consult.batch;
  assert.equal(handoffScope(book, ['s1']).key, 'item:s1');
  assert.ok(handoffScope(book, ids).why);
  for (const change of [
    b => { b.items[1].consult.batch = 'other'; },
    b => { b.items[0].closed = true; },
    b => { b.items[1].cleanedAt = '2026-12-23'; },
    b => { b.pendingConsults = [{ batch: 'b', messageId: 'not-yet' }]; },
    b => { b.pendingConsults = [{ messageId: 's1' }]; },
    b => { b.items[0].consult.assignments = []; },
    b => { b.items[0].consult.assignments.push({ address: 'absent@example.org', topics: [] }); },
    b => { b.items[0].expect.push({ key: 'extra', addresses: ['extra@example.org'] }); },
  ]) {
    const b = sample();
    change(b);
    assert.ok(handoffScope(b, ids).why);
  }
});

test('승인 범위는 순서·회신·수신·검사·송부와 무관하고 계정·명단·배정·보낸 메일을 구별한다', () => {
  const book = sample();
  const { fingerprint } = handoffScope(book, ids);
  assert.doesNotMatch(fingerprint, /비공개 회신|서류\.pdf/);
  const [one, two] = book.items.reverse();
  one.consult.assignments[0].topics.reverse();
  one.expect[0].state = 'open';
  one.replies = [];
  delete one.consult.review;
  two.consult.handoffs = [{ address: two.to[0].address, stamp: 'old' }];
  const pending = handoffScope(book, [...ids].reverse());
  assert.equal(pending.why, '');
  assert.ok(pending.wait);
  assert.equal(pending.fingerprint, fingerprint);
  for (const change of [
    b => { b.me = 'new@example.org'; },
    b => { b.settings.userEmail = 'new@example.org'; },
    b => { b.settings.mcpUrl = 'http://localhost:5100/mcp'; },
    b => { b.items[0].expect[0].label = '다른 위원'; },
    b => { b.items[0].consult.assignments[0].topics.push('C'); },
    b => { b.items[1].subject = '다른 자문 요청'; },
    b => { b.items[1].followups = [{ id: 'sent3', subject: '추가 메일' }]; },
  ]) {
    const b = sample();
    change(b);
    assert.notEqual(handoffScope(b, ids).fingerprint, fingerprint);
  }
});

test('한 메일의 여러 위원과 주소 정정 전 배정을 구분하고 명단 정렬 순서는 무시한다', () => {
  const book = sample(), [first, second] = book.items;
  const old = 'old@example.org';
  first.expect[0].fixedFrom = old;
  first.to.push(...second.to, { address: old });
  first.expect.push(...second.expect);
  first.consult.assignments.push(...second.consult.assignments, { address: old, topics: ['A', 'B'] });
  book.items = [first];
  const scope = handoffScope(book, ['s1']);
  assert.equal(scope.why, '');
  assert.equal(scope.members.length, 2);
  assert.ok(scope.wait);
  first.to.reverse();
  first.expect.reverse();
  first.consult.assignments.reverse();
  assert.equal(handoffScope(book, ['s1']).fingerprint, scope.fingerprint);
});

test('위원 확인함과 앞선 수신 표시가 있어도 한 명의 미수신·재검사 대기는 발송을 막는다', () => {
  const book = sample(), item = book.items[1];
  const [p] = consultPeople(item);
  item.consult.confirms = [{ address: p.address, stamp: p.sign }];
  item.consult.review.people[0].checks[0].state = 'missing';
  assert.ok(consultPeople(item)[0].confirm);
  assert.match(handoffScope(book, ids).wait, /미수신/);
  checked(item);
  item.replies.push({ ...item.replies[0], id: 'new' });
  const [stale] = consultPeople(item);
  assert.equal(stale.received, stale.rows.length);
  assert.ok(stale.stale);
  assert.match(handoffScope(book, ids).wait, /검사/);
  checked(item);
  assert.equal(handoffScope(book, ids).wait, '');
});

test('출처가 없으면 유일한 파일명만 보강하고 모호한 동명 파일과 틀린 출처를 막는다', () => {
  const book = sample(), item = book.items[0];
  delete item.consult.review.people[0].origins;
  const before = structuredClone(book);
  const scope = handoffScope(book, ids);
  assert.equal(scope.wait, '');
  assert.deepEqual(scope.members[0].person.rows[0].origin, { messageId: 'reply', attachmentId: 'doc' });
  assert.deepEqual(book, before);
  item.consult.review.people[0].origins = [{ messageId: 'wrong', attachmentId: 'doc' }];
  assert.match(handoffScope(book, ids).wait, /근거 파일/);
  item.replies[0].attachments.push({ id: 'other', name: '서류.pdf', stored: true });
  checked(item);
  delete item.consult.review.people[0].origins;
  assert.match(handoffScope(book, ids).wait, /근거 파일/);
});

test('근거 회신이 수락되고 첨부가 실제로 저장되어야 한다', () => {
  for (const change of [
    r => { r.review = 'pending'; }, r => { r.counted = false; },
    r => { r.attachments[0].gone = true; }, r => { r.attachments[0].stored = false; },
    r => { r.attachments[0].missing = true; },
  ]) {
    const book = sample(), item = book.items[0];
    change(item.replies[0]);
    checked(item);
    const scope = handoffScope(book, ids);
    assert.equal(scope.why, '');
    assert.match(scope.wait, /수락|첨부/);
  }
});

// 메일·사내 검색·원격 전송을 모두 대역으로 두고 같은 프로필의 다른 창에서도 승인 상태를 다시 읽는다.
async function armed({ channel = 'memo', book = sample(), edit } = {}) {
  const store = {}, sent = [], saved = [], approved = [];
  const to = { id: 'admin', name: '담당자', dept: '지원팀' };
  const plan = { to, project: '과제' };
  const bundle = { buildPdf: async files => ({ bytes: files[0].bytes }) };
  const handoff = {
    plan: async () => plan, find: async () => [to],
    approve: input => {
      const approval = { record: { input, hash: '확인' }, confirmed: '확인' };
      approved.push(approval);
      return approval;
    },
    sendApproved: async request => { sent.push(request); return { ok: true }; },
  };
  const storage = {
    get: async () => structuredClone(store),
    set: async data => Object.assign(store, structuredClone(data)),
  };
  const sync = {
    files: async id => [{ messageId: 'reply', attachmentId: 'doc', bytes: new TextEncoder().encode('%PDF ' + id) }],
    saveConsultHandoffs: async entries => {
      saved.push(entries);
      for (const { itemId, ...rec } of entries) {
        const it = book.items.find(x => x.id === itemId);
        it.consult.handoffs = [{ ...rec, at: '2026-12-23' }];
      }
      return true;
    },
  };
  let queue = Promise.resolve();
  const lock = fn => (queue = queue.then(fn, fn));
  const open = () => createHandoffAgent({ storage, sync, bundle, handoff, lock, loadBook: async () => structuredClone(book) });
  const agent = open(), scope = agent.scope(book, ids);
  const members = scope.members.map(({ item, person }) => ({
    itemId: item.id, address: person.address, person, who: item.id, subject: item.subject, name: item.id + '.pdf', plan,
  }));
  const input = {
    ...handoffGroup(members.filter(m => !m.person.handoff)), to: { id: to.id, name: to.name }, channel, state: AUTO_STATE,
    messageTitle: '자문비 지출 요청', messageBody: '의견서를 보냅니다.\n지출을 요청드립니다.',
  };
  const c = { ids, scope, to, channel, members, input };
  edit?.(c);
  await agent.enable(c);
  return { book, agent, open, sent, sync, plan, members, store, approved, saved, bundle, handoff };
}

test('창을 다시 열거나 동시에 확인해도 위원별 PDF를 한 통으로 한 번만 승인·발송하고 일괄 기록한다', async () => {
  const { book, agent, open, sent, approved, saved } = await armed();
  book.lastSync = { ok: true, at: 1, error: '다른 메일 첨부 경고' };
  book.items.reverse();
  await Promise.all([agent.check(), open().check()]);
  assert.deepEqual([approved.length, sent.length, saved.length], [1, 1, 1]);
  assert.deepEqual(sent[0].approval, approved[0]);
  assert.equal(sent[0].file.name, '자문서류_2명.zip');
  const pdfs = readZip(sent[0].file.bytes);
  assert.deepEqual(pdfs.map(f => [f.name, new TextDecoder().decode(f.data)]), [['s1.pdf', '%PDF s1'], ['s2.pdf', '%PDF s2']]);
  assert.deepEqual(saved[0].map(e => [e.itemId, e.file, e.auto]), ids.map(id => [id, sent[0].file.name, true]));
  assert.ok(book.items.every(it => !consultPeople(it)[0].handoffStale));
  assert.equal(agent.status(ids), undefined);
});

test('명단 일부·미리보기와 다른 한 통의 승인 요청을 거절하고 기존 위원별 승인은 재사용하지 않는다', async () => {
  for (const edit of [
    c => { c.members.pop(); }, c => { c.input.who = '다른 위원'; }, c => { c.input.file = '다른.zip'; },
    c => { c.input.channel = 'teams'; }, c => { c.input.messageBody = ''; }, c => { c.input.to.id = 'other'; },
  ]) await assert.rejects(armed({ edit }), /다시 확인/);
  const { open, sent, store } = await armed();
  const job = store.mailtrackHandoffJobs[0];
  for (const entry of job.entries) entry.approval = job.approval;
  delete job.approval;
  const agent = open();
  await agent.read();
  assert.equal(agent.active(), false);
  assert.match(agent.status(ids).why, /다시 승인/);
  await open().check();
  assert.equal(sent.length, 0);
});

test('이미 발송된 위원은 승인에서 제외하고, 승인 뒤 새 송부 이력이 생기면 묶음 전체를 중지한다', async () => {
  function mark(book) {
    const [it] = book.items;
    const [p] = consultPeople(it);
    it.consult.handoffs = [{ address: p.address, stamp: p.sign, at: '2026-12-23' }];
  }
  const book = sample();
  mark(book);
  const a = await armed({ book });
  await a.agent.check();
  assert.deepEqual(a.sent.map(s => s.file.name), ['s2.zip']);
  assert.deepEqual(a.saved[0].map(e => e.itemId), ['s2']);
  const b = await armed();
  mark(b.book);
  await b.agent.check();
  assert.equal(b.agent.status(ids).state, 'stopped');
  assert.equal(b.sent.length, 0);
});

test('준비 중인 두 번째 위원의 원본이 누락됐을 때와 사용자가 해제했을 때는 한 통도 나가지 않는다', async () => {
  const { agent, sync, open, sent } = await armed();
  const files = sync.files;
  sync.files = async id => id === 's2' ? [] : files(id);
  await agent.check();
  assert.equal(agent.status(ids).state, 'waiting');
  await agent.cancel(ids);
  sync.files = files;
  await open().check();
  assert.equal(sent.length, 0);
});

test('수신자·위원·메일·공문 또는 승인 지문이 달라지면 보내지 않고 새 확인을 기다린다', async () => {
  for (const change of [
    x => { x.plan.to = { id: 'other' }; }, x => { x.book.items[0].expect[0].state = 'excluded'; },
    x => { x.book.items[1].subject = '변경'; }, x => { x.plan.docs = '추가 공문'; }, x => { x.plan.project = '다른 과제'; },
    x => { x.store.mailtrackHandoffJobs[0].approval.confirmed = '새 지문'; },
    x => { x.store.mailtrackHandoffJobs[0].entries[1].name = '다른 위원.pdf'; },
    x => { x.handoff.find = async () => { x.book.items[0].consult.review.people[0].checks[0].name = '수정본.pdf'; return [x.plan.to]; }; },
  ]) {
    const x = await armed();
    change(x);
    await x.agent.check();
    assert.equal(x.agent.status(ids).state, 'stopped');
    assert.equal(x.sent.length, 0);
  }
});

test('각 PDF가 Teams 한도 이내여도 합본 ZIP이 한도를 넘으면 한 통도 보내지 않는다', async () => {
  const { agent, bundle, sent } = await armed({ channel: 'teams' });
  bundle.buildPdf = async () => ({ bytes: new Uint8Array(TEAMS_ZIP_MAX / 2) });
  await agent.check();
  assert.match(agent.status(ids).why, /Teams/);
  assert.equal(sent.length, 0);
});

test('수동 송부도 전체 선택을 한 번 잠그고 다른 창에서 한 사람이라도 이미 보냈으면 중지한다', async () => {
  const { agent, book, members } = await armed();
  let sends = 0;
  const send = async () => ++sends;
  await assert.rejects(agent.manual(members, send), /자동 송부/);
  await agent.cancel(ids);
  for (const it of book.items) {
    const [p] = consultPeople(it);
    it.consult.confirms = [{ address: p.address, stamp: p.sign, at: '2026-12-23' }];
  }
  await agent.manual(members, send);
  book.items[1].consult.handoffs = book.items[1].consult.confirms;
  await assert.rejects(agent.manual(members, send), /이력이 바뀌었습니다/);
  assert.equal(sends, 1);
});

test('한 통 전송 후 기록에 실패해도 재시작 때 자동으로 다시 보내지 않는다', async () => {
  const { agent, sync, open, sent } = await armed();
  sync.saveConsultHandoffs = async () => { throw new Error('기록 실패'); };
  await agent.check();
  await open().check();
  assert.equal(sent.length, 1);
  assert.match(agent.status(ids).why, /발송됨.*저장하지 못/);
  assert.equal(agent.status(ids).state, 'stopped');
});
