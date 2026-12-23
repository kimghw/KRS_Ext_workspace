// 패널이 닫혀 있거나 입력 중이어도 저장된 자문·메일·공통 틀을 OneDrive에 보낸다.
// OneDrive에서 받기와 메일 기록 병합은 편집 상태를 확인할 수 있는 패널에 맡긴다.
import { MAIL_KINDS } from './gmmail.js';
import { createCloudStore } from './personalcloud.js';
import { createPersonalFiles, withoutMailFiles } from './personalfiles.js';
import { CHECKPOINT, CLOUD_CHECKPOINT, DELETED_CARDS, SYNC_FLAGS, oneDriveEnabled, syncPersonal } from './personalsync.js';

const DELAYS = [6000, 5000, 10000]; // 연달아 저장한 입력과 IndexedDB 첨부 쓰기를 기다린다.
const list = value => Array.isArray(value) ? value : [];
const cardId = id => typeof id === 'string' && /^consult(?::[\w-]+)?$/.test(id);
const cards = draft => [draft?.consult, ...list(draft?.consultOthers)].filter(w => w?.draft && cardId(w.card?.id));
const mails = book => list(book?.items).filter(it => typeof it?.id === 'string' && it.id.trim());
const different = (a, b) => JSON.stringify(a) !== JSON.stringify(b);
const newDeletion = (next, previous) => {
  const known = new Set(list(previous));
  return list(next).some(id => cardId(id) && !known.has(id));
};

// 카드 선택 순서, 다른 공문, 메일 조회 시각과 이 프로필의 다운로드 번호는 전송 대상이 아니다.
function edited({ gongmunDraft: draft, gongmunMail: slots, gongmunMailTemplates: templates, mailtrackBook: book }) {
  if (draft && draft.newValue?.by !== 'personalSync') {
    const old = new Map(cards(draft.oldValue).map(w => [w.card.id, w]));
    if (cards(draft.newValue).some(w => different(old.get(w.card.id), w))) return true;
  }
  if (slots) {
    const ids = new Set([...Object.keys(slots.oldValue || {}), ...Object.keys(slots.newValue || {})]);
    for (const id of ids) if (cardId(id) && different(slots.oldValue?.[id], slots.newValue?.[id])) return true;
  }
  if (templates && MAIL_KINDS.some(k => different(templates.oldValue?.[k], templates.newValue?.[k]))) return true;
  if (book) {
    const old = new Map(mails(book.oldValue).map(({ downloads, ...item }) => [item.id, item]));
    if (mails(book.newValue).some(({ downloads, ...item }) => different(old.get(item.id), item))) return true;
  }
  return false;
}

function hasData(data) {
  // 공통 틀을 기본값으로 되돌린 뒤에는 기준점에만 그 갈래가 남아 있을 수 있다.
  return newDeletion(data[DELETED_CARDS], data[CLOUD_CHECKPOINT]?.deletedCards) ||
    cards(data.gongmunDraft).length || mails(data.mailtrackBook).length ||
    MAIL_KINDS.some(k => Object.hasOwn(data.gongmunMailTemplates || {}, k) || data[CLOUD_CHECKPOINT]?.templates?.[k]);
}

export function wirePersonalPublish({ api = chrome, locks = globalThis.navigator?.locks, timers = globalThis,
  sync = syncPersonal, store = createCloudStore } = {}) {
  // 패널과 한 자물쇠를 쓰지 못하는 환경에서는 패널의 다음 정상 동기화에 맡긴다.
  if (!locks?.request) return;
  const storage = api.storage.local;
  let settings = {}, timer, generation = 0, deletionQueued = false;

  function cancel() {
    generation++;
    deletionQueued = false;
    timers.clearTimeout(timer);
  }
  function schedule(round = 0) {
    const ticket = ++generation;
    timers.clearTimeout(timer);
    // 마지막 카드도 지울 수 있다. 메일 작성 칸 정리 알림이 잇달아 와도 삭제는 바로 보낸다.
    timer = timers.setTimeout(() => {
      if (ticket !== generation) return;
      // 전송 중에 생긴 다음 편집과 재시도는 다시 일반 대기 시간을 쓴다.
      deletionQueued = false;
      return publish(() => ticket === generation, round);
    }, deletionQueued ? 0 : DELAYS[round]);
  }
  async function publish(ready, round) {
    let retry = false, awake;
    try {
      const flags = await storage.get(SYNC_FLAGS);
      if (!ready()) return;
      settings = flags;
      if (!oneDriveEnabled(flags)) return;
      // 큰 첨부를 보내거나 패널의 동기화를 기다리는 동안에만 서비스 워커를 깨워 둔다.
      awake = timers.setInterval(() => api.runtime.getPlatformInfo?.(() => {}), 20000);
      await locks.request(CHECKPOINT, async () => {
        if (!ready()) return;
        const data = await storage.get([...SYNC_FLAGS, 'gongmunDraft', 'mailtrackBook', 'gongmunMailTemplates', DELETED_CARDS, CLOUD_CHECKPOINT]);
        if (!ready() || !oneDriveEnabled(data) || !hasData(data)) return;
        const remote = store({ api });
        try {
          const result = await sync({ storage, files: withoutMailFiles(createPersonalFiles()), send: remote.send,
            stateKey: CLOUD_CHECKPOINT, publishOnly: true, ready });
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
    const removed = changes[DELETED_CARDS];
    const local = !changes[CHECKPOINT] && !changes[CLOUD_CHECKPOINT];
    const immediate = local && removed && newDeletion(removed.newValue, removed.oldValue);
    if (immediate) deletionQueued = true;
    if (SYNC_FLAGS.some(key => changes[key])) {
      const was = oneDriveEnabled(settings);
      for (const key of SYNC_FLAGS) if (changes[key]) {
        if (changes[key].newValue === undefined) delete settings[key];
        else settings[key] = changes[key].newValue;
      }
      if (!oneDriveEnabled(settings)) return cancel();
      if (!was) return schedule();
    }
    // 장부와 기준점이 함께 바뀌면 동기화가 쓴 값이다.
    if (immediate || (local && edited(changes))) schedule();
  }
  const resume = () => schedule();
  api.storage.onChanged?.addListener(changed);
  api.runtime.onStartup?.addListener(resume);
  api.runtime.onInstalled?.addListener(resume);
}
