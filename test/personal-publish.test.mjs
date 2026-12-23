import assert from 'node:assert/strict';
import test from 'node:test';
import { CHECKPOINT, CLOUD_CHECKPOINT, DELETED_CARDS } from '../src/personalsync.js';
import { wirePersonalPublish } from '../src/personalpublish.js';

const card = (name, subject = name) => ({ card: { id: 'consult:' + name }, draft: { subject } });
const draft = (consult, ...consultOthers) => ({ consult, consultOthers });

function worker(sync = async () => ({})) {
  const data = { personalOneDriveOn: true };
  const calls = [], events = {}, waits = new Map(), alive = new Set();
  const event = key => ({ addListener(fn) { events[key] = fn; } });
  const storage = { local: { get: async keys => Object.fromEntries(keys.filter(k => k in data).map(k => [k, data[k]])) },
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
      calls.at(-1).publish = opts.publishOnly;
      calls.at(-1).state = opts.stateKey;
      return sync(opts);
    },
  });
  return {
    data, calls, events, waits,
    save(next, key = 'gongmunDraft') {
      const oldValue = data[key];
      data[key] = next;
      events.change({ [key]: { oldValue, newValue: next } }, 'local');
    },
    async run(immediate = false) {
      assert.equal(waits.size, 1);
      const [[fn, ms]] = waits;
      if (immediate) assert.equal(ms, 0);
      else assert.ok(ms > 0 && ms < 30000);
      waits.delete(fn);
      await fn();
      assert.equal(alive.size, 0);
      assert.equal(closed, calls.filter(c => c.publish).length);
    },
  };
}

test('패널 없이도 새 자문과 기존 자문의 수정·완료를 모아 OneDrive에 보낸다', async () => {
  const w = worker();
  w.data[CLOUD_CHECKPOINT] = { base: { 'card:consult:old': {} } };
  const done = card('old', '수정');
  done.card.done = true;
  w.data.gongmunDraft = draft(card('old'));
  w.save(draft(card('old', '수정')));
  await w.run();
  w.save(draft(done));
  await w.run();
  w.save(draft(card('new'), done));
  w.save(draft(card('new', '최종'), done));
  await w.run();
  assert.deepEqual(w.calls, Array(3).fill({ name: CHECKPOINT, publish: true, state: CLOUD_CHECKPOINT }));
  w.save({ ...draft(done, card('new', '최종')), edu: { draft: { subject: '다른 공문' } } });
  w.save({ ...draft(card('received')), by: 'personalSync' });
  w.events.change({ gongmunDraft: { newValue: draft(card('remote')) }, [CHECKPOINT]: {} }, 'local');
  w.events.change({ gongmunDraft: { newValue: draft(card('session')) } }, 'session');
  assert.equal(w.waits.size, 0);
});

test('명시적으로 지운 마지막 자문은 패널을 닫아도 즉시 전송하고 목록에서 빠진 것만으로는 삭제하지 않는다', async () => {
  const w = worker();
  w.data.gongmunDraft = draft(card('last'));
  w.save({});
  assert.equal(w.waits.size, 0);
  w.save(['consult:last'], DELETED_CARDS);
  await w.run(true);
  assert.equal(w.calls[0].publish, true);
  w.events.start();
  await w.run();
  assert.equal(w.calls[1].publish, true, '반영 전에 브라우저를 닫았으면 시작 때 재시도');
  w.data[CLOUD_CHECKPOINT] = { deletedCards: ['consult:last'] };
  w.events.start();
  await w.run();
  assert.equal(w.calls[2].publish, undefined, '이미 처리한 삭제 내역만 남았다');
  w.data.gongmunMail = { consult: { subject: '예전 카드' } };
  w.save(['consult:last', 'consult'], DELETED_CARDS);
  w.save({}, 'gongmunMail');
  await w.run(true);
  assert.equal(w.calls[3].publish, true, '작성 칸 정리가 이어져도 지연하지 않는다');
  w.save(draft(card('next')));
  assert.deepEqual([...w.waits.values()], [6000], '삭제가 끝나면 일반 편집은 다시 모아 보낸다');
  await w.run();
  w.events.change({ [DELETED_CARDS]: { newValue: ['consult:other'] }, [CLOUD_CHECKPOINT]: {} }, 'local');
  assert.equal(w.waits.size, 0, '동기화로 받은 삭제를 다시 올리지 않는다');
  const off = worker();
  off.data.personalOneDriveOn = false;
  off.save(['consult:last'], DELETED_CARDS);
  await off.run(true);
  assert.deepEqual(off.calls, []);
});

test('삭제 전송 중에 새 편집을 저장해도 다음 발행은 일반 간격을 쓴다', async () => {
  const w = worker(async () => {
    if (w.calls.length === 1) w.save(draft(card('next')));
  });
  w.save(['consult:last'], DELETED_CARDS);
  await w.run(true);
  assert.deepEqual([...w.waits.values()], [6000]);
  await w.run();
  assert.equal(w.waits.size, 0);
});

test('발송 내역·추적 메일과 공통 틀을 전송하고 동기화로 받은 값과 조회 시각은 다시 보내지 않는다', async () => {
  const w = worker();
  w.data.gongmunDraft = draft(card('one'));
  w.save({ 'consult:one': { sent: ['sent'] } }, 'gongmunMail');
  await w.run();
  const mail = { id: 'one', subject: '회신' };
  w.save({ items: [mail] }, 'mailtrackBook');
  await w.run();
  w.save({ items: [{ ...mail, downloads: [12] }], syncedUntil: '오늘' }, 'mailtrackBook');
  w.save({ ...w.data.gongmunMail, other: { subject: '다른 공문' } }, 'gongmunMail');
  w.events.change({ [CLOUD_CHECKPOINT]: {}, mailtrackBook: { newValue: { items: [mail] } },
    gongmunMailTemplates: { newValue: { consult: {} } } }, 'local');
  assert.equal(w.waits.size, 0);
  w.data.gongmunDraft = {};
  w.data.mailtrackBook = {};
  w.save({ consult: { subject: '제목', body: '본문' } }, 'gongmunMailTemplates');
  await w.run();
  w.data[CLOUD_CHECKPOINT] = { templates: { consult: { tag: '기존' } } };
  w.save({}, 'gongmunMailTemplates');
  await w.run();
  assert.equal(w.calls.filter(c => c.publish).length, 4);
});

test('브라우저 시작과 확장 갱신 때 이미 저장한 자료를 점검하고 빈 자료는 건너뛴다', async () => {
  const w = worker();
  w.save(draft({ draft: { subject: 'ID 없음' } }));
  w.save({ items: [{ subject: 'ID 없음' }] }, 'mailtrackBook');
  assert.equal(w.waits.size, 0);
  w.events.start();
  await w.run();
  assert.equal(w.calls[0].publish, undefined);
  w.data[CLOUD_CHECKPOINT] = { base: { 'card:consult:sent': {} }, received: ['card:consult:sent'] };
  w.data.gongmunDraft = draft(card('sent'));
  w.events.start();
  await w.run();
  assert.equal(w.calls[1].publish, true);
  w.data.gongmunDraft = {};
  w.data.mailtrackBook = { items: [{ id: 'confirmed' }] };
  w.events.install();
  await w.run();
  assert.equal(w.calls[2].publish, true);
});

test('OneDrive 선택이 예전 설정보다 우선하며 전송 중에 끄면 재시도도 중단한다', async () => {
  for (const key of ['personalOneDriveOn', 'personalSyncOn', 'personalCloudOn']) {
    let stopped = false;
    const w = worker(async ({ ready }) => {
      assert.ok(ready());
      if (key === 'personalOneDriveOn') {
        w.save(false, 'personalSyncOn');
        assert.ok(ready());
      }
      w.save(false, key);
      stopped = !ready();
      return { retry: true };
    });
    if (key !== 'personalOneDriveOn') delete w.data.personalOneDriveOn;
    Object.assign(w.data, { personalSyncOn: true, personalCloudOn: true });
    w.data[key] = false;
    w.save(draft(card('one')));
    await w.run();
    assert.deepEqual(w.calls, []);
    w.save(true, key);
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
