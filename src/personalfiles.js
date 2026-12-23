// 개인 동기화에서 자문 카드 한 장 또는 메일 추적 항목 한 건의 파일을 읽고 복원한다.
import { idbBackend } from './evidence.js';
import {
  VAULT_DB, VAULT_VERSION, BODIES, FILES, ITEM_INDEX, upgradeVault, bodyKey, fileKey,
} from '../mailtrack/store/vault.js';

const stores = [BODIES, FILES];
const mailId = (s) => typeof s === 'string' && !!s.trim() && !s.includes('\x01');

function checkId(kind, id) {
  if (kind === 'card' && typeof id === 'string' && /^consult(?::[\w-]+)?$/.test(id)) return;
  if (kind === 'mail' && mailId(id)) return;
  throw new Error('동기화할 자문 카드 또는 메일 ID가 잘못되었습니다.');
}

function checkCard(id, data) {
  if (data !== null && (data?.kind !== id || !Array.isArray(data.files)
    || data.files.some(f => !f || typeof f !== 'object' || Array.isArray(f)))) {
    throw new Error('자문 카드와 첨부 자료가 맞지 않습니다.');
  }
  return data;
}

// itemId 인덱스와 별도로 저장하는 기본 키도 같은 항목에 속해야 한다.
function keyOf(name, id, row) {
  if (row?.itemId === id && mailId(row.messageId)) {
    if (name === BODIES && typeof row.content === 'string') return bodyKey(id, row.messageId);
    if (name === FILES && mailId(row.attachmentId)
      && (row.bytes instanceof Uint8Array || row.bytes instanceof ArrayBuffer)) {
      return fileKey(id, row.messageId, row.attachmentId);
    }
  }
  throw new Error('메일 항목과 본문 또는 첨부 자료가 맞지 않습니다.');
}

// 기존 금고는 한 번에 한 스토어에 쓴다. 복원할 때는 삭제와 추가, 본문과 첨부가 모두 성공해야 한다.
async function mailTransaction(idb, id, mode, bundle) {
  const db = await new Promise((resolve, reject) => {
    if (!idb) throw new Error('이 환경에는 메일 금고(IndexedDB)가 없습니다.');
    const req = idb.open(VAULT_DB, VAULT_VERSION);
    req.onupgradeneeded = e => upgradeVault(req.result, e.oldVersion);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const result = mode === 'readonly' ? {} : undefined;
      let failure;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('메일 금고 작업을 취소했습니다.'));
      // 두 조회를 모두 걸 수 있는지 확인하고 나서만 삭제를 예약한다.
      const reads = stores.map(name => {
        const store = tx.objectStore(name);
        const index = store.index(ITEM_INDEX);
        return { name, store, req: mode === 'readonly' ? index.getAll(id) : index.getAllKeys(id) };
      });
      for (const { name, store, req } of reads) {
        if (mode === 'readonly') {
          // 같은 인덱스 값의 행은 기본 키 순으로 나온다.
          req.onsuccess = () => { result[name] = req.result; };
        } else {
          req.onsuccess = () => {
            try {
              for (const key of req.result) {
                if (typeof key !== 'string' || !key.startsWith(id + '\x01')) throw new Error('메일 금고의 항목 키가 일치하지 않습니다.');
                store.delete(key);
              }
              // add는 중복 키나 다른 항목의 키와 충돌하면 덮어쓰지 않고 트랜잭션을 중단한다.
              for (const row of bundle[name]) store.add(row, keyOf(name, id, row));
            } catch (err) {
              failure = err;
              tx.abort();
            }
          };
        }
      }
    });
  } finally {
    db.close();
  }
}

/**
 * PC 사이에서는 메일 본문·첨부를 나누지 않는다(2026-12-23 사용자 지정: "메일은 각자 따로 다운받고 하면 되니깐"). 각 PC가 Outlook에서 받는다(mailtrack/sync.js fillVault).
 * Outlook에서 다시 받을 수 없는 것 — 사람이 넣은 파일과 본문 링크에서 받은 파일('link:…') — 만 나눈다. 자문 카드의 파일은 그대로다.
 */
export function withoutMailFiles(files) {
  const own = row => String(row.attachmentId).startsWith('link:');
  // 구버전이 저장한 사본을 읽고 합칠 때도 본문과 Outlook 첨부를 다시 올리지 않는다.
  const project = (kind, data) => kind === 'mail' ? { bodies: [], files: data.files.filter(own) } : data;
  return {
    project,
    async read(kind, id) {
      return project(kind, await files.read(kind, id));
    },
    async replace(kind, id, bundle, value) {
      if (kind !== 'mail') return files.replace(kind, id, bundle);
      if (value?.cleanedAt) return files.replace(kind, id, { bodies: [], files: [] }); // 다른 PC에서 완료했다
      const here = await files.read(kind, id);
      return files.replace(kind, id, { bodies: here.bodies, files: [...here.files.filter(f => !own(f)), ...bundle.files.filter(own)] });
    },
  };
}

export function createPersonalFiles({ idb = globalThis.indexedDB } = {}) {
  const cards = idbBackend({ idb, name: 'krsGongmunFiles', store: 'files' });
  return {
    async read(kind, id) {
      checkId(kind, id);
      if (kind === 'card') return checkCard(id, (await cards.get(id)) ?? null);
      const data = await mailTransaction(idb, id, 'readonly');
      for (const name of stores) for (const row of data[name]) keyOf(name, id, row);
      return data;
    },
    async replace(kind, id, bundle) {
      checkId(kind, id);
      if (kind === 'card') {
        checkCard(id, bundle);
        if (bundle === null) await cards.delete(id);
        else await cards.set(id, bundle);
        return;
      }
      if (!Array.isArray(bundle?.bodies) || !Array.isArray(bundle.files)) throw new Error('메일 자료 형식이 잘못되었습니다.');
      await mailTransaction(idb, id, 'readwrite', bundle);
    },
  };
}
