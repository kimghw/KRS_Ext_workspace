import assert from 'node:assert/strict';
import test from 'node:test';
import { CHECKPOINT, CLOUD_CHECKPOINT } from '../src/personalsync.js';
import { wirePersonalPublish } from '../src/personalpublish.js';

const card = (name, subject = name) => ({ card: { id: 'consult:' + name }, draft: { subject } });
const draft = (consult, ...consultOthers) => ({ consult, consultOthers });

function worker(sync = async () => ({})) {
  const data = { personalSyncOn: true, personalCloudOn: true };
  const calls = [], events = {}, waits = new Map(), alive = new Set();
  const event = key => ({ addListener(fn) { events[key] = fn; } });
  const storage = { local: { get: async keys => Object.fromEntries(keys.map(k => [k, data[k]])) },
    onChanged: event('change') };
  const api = { storage, runtime: { onStartup: event('start'), onInstalled: event('install') } };
  const timers = {
    setTimeout(fn, ms) { waits.set(fn, ms); return fn; },
    clearTimeout(fn) { waits.delete(fn); },
    setInterval(fn) { alive.add(fn); return fn; },
    clearInterval(fn) { alive.delete(fn); },
  };
  let closed = 0;
  const locks = { async request(name, fn) {
    calls.push({ name });
    return fn();
  } };
  wirePersonalPublish({ api, timers, locks,
    store: () => ({ send: () => assert.fail('실제 통신 금지'), close: async () => { closed++; } }),
    sync: async opts => {
      assert.equal(alive.size, 1);
      calls.at(-1).ids = opts.publishCards;
      calls.at(-1).state = opts.stateKey;
      return sync(opts);
    },
  });
  return {
    data, calls, events, waits,
    save(next) {
      const oldValue = data.gongmunDraft;
      data.gongmunDraft = next;
      events.change({ gongmunDraft: { oldValue, newValue: next } }, 'local');
    },
    async run() {
      assert.equal(waits.size, 1);
      const [[fn, ms]] = waits;
      assert.ok(ms > 0 && ms < 30000);
      waits.delete(fn);
      await fn();
      assert.equal(alive.size, 0);
      assert.equal(closed, calls.filter(c => c.ids).length);
    },
  };
}

test('패널 없이도 새로 저장하거나 이어서 고친 미전송 자문만 묶어서 보낸다', async () => {
  const w = worker();
  w.data[CLOUD_CHECKPOINT] = { base: { 'card:consult:old': {} } };
  const unchanged = card('other');
  w.data.gongmunDraft = draft(unchanged, card('old'), card('edited'));
  w.save(draft(card('new'), unchanged, card('old', '고침'), card('edited')));
  w.save(draft(card('new', '최종'), unchanged, card('old', '고침'), card('edited', '추가')));
  await w.run();
  assert.deepEqual(w.calls, [{ name: CHECKPOINT, ids: ['consult:new', 'consult:edited'], state: CLOUD_CHECKPOINT }]);
  w.save({ ...w.data.gongmunDraft, by: '다른 공문만 바꿈' });
  w.save({ ...draft(card('received')), by: 'personalSync' });
  w.events.change({ gongmunDraft: { newValue: draft(card('remote')) }, [CHECKPOINT]: {} }, 'local');
  w.events.change({ gongmunDraft: { newValue: draft(card('session')) } }, 'session');
  assert.equal(w.waits.size, 0);
});

test('시작과 확장 갱신 뒤에는 기존·완료·수신 카드를 뺀 나머지를 재확인한다', async () => {
  const w = worker();
  w.data[CHECKPOINT] = { received: ['card:consult:fromLocal'] };
  w.data[CLOUD_CHECKPOINT] = { base: { 'card:consult:sent': {} }, received: ['card:consult:fromCloud'] };
  const done = card('done');
  done.card.done = true;
  w.data.gongmunDraft = draft(card('sent'), card('fromLocal'), done, card('fromCloud'), card('new'));
  w.events.start();
  await w.run();
  assert.deepEqual(w.calls[0].ids, ['consult:new']);
  w.events.install();
  w.data[CLOUD_CHECKPOINT].base['card:consult:new'] = {}; // 먼저 자물쇠를 얻은 패널이 올렸다.
  await w.run();
  assert.equal(w.calls[1].ids, undefined);
});

test('스위치가 꺼져 있으면 보내지 않고, 보내는 중에 끄면 재시도도 중단한다', async () => {
  for (const key of ['personalSyncOn', 'personalCloudOn']) {
    let stopped = false;
    const w = worker(async ({ ready }) => {
      assert.ok(ready());
      w.data[key] = false;
      w.events.change({ [key]: { newValue: false } }, 'local');
      stopped = !ready();
      return { retry: true };
    });
    w.data[key] = false;
    w.save(draft(card('one')));
    await w.run();
    assert.deepEqual(w.calls, []);
    w.data[key] = true;
    w.save(draft(card('one', '전송 중')));
    await w.run();
    assert.equal(stopped, true);
    assert.equal(w.waits.size, 0);
  }
});

test('첨부 대기·동시 저장은 두 번까지만 재시도하고 인증 오류는 패널에 맡긴다', async () => {
  let count = 0;
  const w = worker(async () => {
    if (++count === 1) return { retry: true };
    throw Object.assign(new Error(), { code: count === 2 ? 'STALE' : 'BUSY' });
  });
  w.save(draft(card('new')));
  for (let i = 0; i < 3; i++) await w.run();
  assert.equal(count, 3);
  assert.equal(w.waits.size, 0);
  const auth = worker(async () => { throw Object.assign(new Error(), { kind: 'auth' }); });
  auth.save(draft(card('other')));
  await auth.run();
  assert.equal(auth.waits.size, 0);
});
