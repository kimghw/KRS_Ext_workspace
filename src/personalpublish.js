// 패널이 닫혀 있거나 입력 중이어도 이미 저장한 새 자문을 다른 PC에서 이어 쓸 수 있게 한다.
// 받은 카드, 기존 카드의 수정·충돌과 메일은 패널에서 처리한다. 별도 장부 없이 매번 기준점으로 거른다.
import { savedConsults } from '../gmconsultcards.js';
import { createCloudStore } from './personalcloud.js';
import { createPersonalFiles } from './personalfiles.js';
import { CHECKPOINT, CLOUD_CHECKPOINT, syncPersonal } from './personalsync.js';

const FLAGS = ['personalSyncOn', 'personalCloudOn'];
const DELAYS = [6000, 5000, 10000]; // 연달아 저장한 입력과 IndexedDB 첨부 쓰기를 기다린다.
const enabled = data => FLAGS.every(key => data[key] === true);
const cards = draft => savedConsults(draft || {}).filter(w => !w.card.done && w.card.id.startsWith('consult:'));

export function wirePersonalPublish({ api = chrome, locks = globalThis.navigator?.locks, timers = globalThis,
  sync = syncPersonal, store = createCloudStore } = {}) {
  // 패널과 한 자물쇠를 쓰지 못하는 환경에서는 패널의 다음 정상 동기화에 맡긴다.
  if (!locks?.request) return;
  const storage = api.storage.local;
  const pending = new Set();
  let all = false, timer, generation = 0;

  function cancel() {
    generation++;
    timers.clearTimeout(timer);
    pending.clear();
    all = false;
  }
  function schedule(round = 0) {
    const ticket = ++generation;
    timers.clearTimeout(timer);
    timer = timers.setTimeout(() => publish(() => ticket === generation, round), DELAYS[round]);
  }
  async function publish(ready, round) {
    let retry = false, awake;
    try {
      if (!ready() || !enabled(await storage.get(FLAGS))) return;
      // 큰 첨부를 보내거나 패널의 동기화를 기다리는 동안에만 서비스 워커를 깨워 둔다.
      awake = timers.setInterval(() => api.runtime.getPlatformInfo?.(() => {}), 20000);
      await locks.request(CHECKPOINT, async () => {
        if (!ready()) return;
        const data = await storage.get([...FLAGS, 'gongmunDraft', CHECKPOINT, CLOUD_CHECKPOINT]);
        if (!ready() || !enabled(data)) return;
        const cloud = data[CLOUD_CHECKPOINT];
        const received = new Set([...(data[CHECKPOINT]?.received || []), ...(cloud?.received || [])]);
        const publishCards = cards(data.gongmunDraft).map(w => w.card.id).filter(id =>
          (all || pending.has(id)) && !cloud?.base?.['card:' + id] && !received.has('card:' + id));
        if (!publishCards.length) return;
        const remote = store({ api });
        try {
          const result = await sync({ storage, files: createPersonalFiles(), send: remote.send,
            stateKey: CLOUD_CHECKPOINT, publishCards, ready });
          retry = result?.retry;
        } finally { await remote.close(); }
      });
    } catch (e) {
      // 로그인·권한 오류는 패널에서 안내한다. 동시에 저장했을 때만 다시 확인한다.
      retry = e?.code === 'BUSY' || e?.code === 'STALE';
    } finally {
      timers.clearInterval(awake);
      if (ready()) {
        if (retry && round + 1 < DELAYS.length) schedule(round + 1);
        else cancel();
      }
    }
  }
  function changed(changes, area) {
    if (area !== 'local') return;
    if (FLAGS.some(key => changes[key] && changes[key].newValue !== true)) return cancel();
    const draft = changes.gongmunDraft;
    if (!draft || changes[CHECKPOINT] || changes[CLOUD_CHECKPOINT] || draft.newValue?.by === 'personalSync') return;
    const before = new Map(cards(draft.oldValue).map(w => [w.card.id, w]));
    let edited = false;
    for (const w of cards(draft.newValue)) {
      if (JSON.stringify(w) === JSON.stringify(before.get(w.card.id))) continue;
      pending.add(w.card.id);
      edited = true;
    }
    if (edited) schedule();
  }
  function resume() {
    all = true;
    schedule();
  }
  api.storage.onChanged?.addListener(changed);
  api.runtime.onStartup?.addListener(resume);
  api.runtime.onInstalled?.addListener(resume);
}
