// 메일·금고에 접근하지 않고 가상 장부만으로 자문 묶음의 자동 송부 조건을 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consultPeople } from '../consult.js';
import { handoffScope } from '../handoffready.js';
import { createHandoffAgent } from '../handoffagent.js';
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
async function armed() {
  const book = sample(), store = {}, sent = [];
  const to = { id: 'admin', name: '담당자', dept: '지원팀' };
  const plan = { to, project: '과제' };
  const handoff = {
    plan: async () => plan, find: async () => [to],
    approve: input => ({ record: { input } }),
    sendApproved: async request => { sent.push(request); return { ok: true }; },
  };
  const storage = {
    get: async () => structuredClone(store),
    set: async data => Object.assign(store, structuredClone(data)),
  };
  const sync = {
    files: async () => [{ messageId: 'reply', attachmentId: 'doc', bytes: new Uint8Array(10) }],
    saveConsultHandoff: async (id, rec) => {
      const it = book.items.find(x => x.id === id);
      it.consult.handoffs = [{ ...rec, at: '2026-12-23' }];
      return it;
    },
  };
  let queue = Promise.resolve();
  const lock = fn => (queue = queue.then(fn));
  const open = () => createHandoffAgent({ storage, sync, handoff, lock, loadBook: async () => structuredClone(book) });
  const agent = open(), scope = agent.scope(book, ids);
  const members = scope.members.map(({ item, person }) => ({
    itemId: item.id, address: person.address, person, who: item.id, subject: item.subject, name: item.id + '.zip', plan,
  }));
  await agent.enable({ ids, scope, to, channel: 'memo', members });
  return { book, agent, open, sent, sync, plan };
}

test('창을 다시 열거나 동시에 확인해도 위원별 한 번만 보낸다. 다른 메일의 경고는 해당 묶음을 막지 않는다', async () => {
  const { book, agent, open, sent } = await armed();
  book.lastSync = { ok: true, at: 1, error: '다른 메일 첨부 경고' };
  await Promise.all([agent.check(), open().check()]);
  assert.deepEqual(sent.map(s => s.file.name), ['s1.zip', 's2.zip']);
  assert.equal(agent.status(ids), undefined);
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

test('수신자 또는 위원 명단이 바뀌면 보내지 않고 새 확인을 기다린다', async () => {
  for (const change of [x => { x.plan.to = { id: 'other' }; }, x => { x.book.items[0].expect[0].state = 'excluded'; }]) {
    const x = await armed();
    change(x);
    await x.agent.check();
    assert.equal(x.agent.status(ids).state, 'stopped');
    assert.equal(x.sent.length, 0);
  }
});

test('전송 후 기록에 실패하면 나머지 송부와 재시작 후 자동 재시도를 중지한다', async () => {
  const { agent, sync, open, sent } = await armed();
  sync.saveConsultHandoff = async () => { throw new Error('기록 실패'); };
  await agent.check();
  await open().check();
  assert.equal(sent.length, 1);
  assert.equal(agent.status(ids).state, 'stopped');
});
