// 개인 동기화 저장소 — OneDrive의 공유하지 않은 폴더. native/personal-sync.mjs와 같은
// head·get·put·commit을 SharePoint 파일로 한다. 읽기·쓰기는 rerp/spstore.js(브라우저 로그인)를 그대로 부른다.
//
//   heads/head-<판>.json   판마다 새 파일. "이미 있으면 실패"로 만들므로 두 PC가 같은 판을 동시에 낼 수 없다.
//                          체크아웃은 사용자 단위라 같은 사람의 두 PC 사이에서는 잠금이 되지 않는다.
//   chunks/<sha256>.txt    조각(base64). 이름이 곧 내용이라 고쳐 쓰지 않는다.
import SPX from '../rerp/spstore.js';

const TOP = 'KRS-Workspace';
const HOME = TOP + '/PersonalSync/v1'; // 참여연구원과 나누는 업무/shared 밖
const HOUR = 60 * 60 * 1000;
const FRESH = 12 * HOUR; // 이보다 오래된 미참조 조각은 다른 PC가 지우는 중일 수 있어 다시 올린다.
const GRACE = 24 * HOUR;
const SMALL = 64 * 1024;
const WORKER_TAB = 'personalCloudTab';
const HEAD = /^head-(\d{10})\.json$/;
const CHUNK = /^([0-9a-f]{64})\.txt$/;

const fail = (code, message) => Object.assign(new Error(message), { code });
const stale = () => fail('STALE', 'OneDrive에 새 변경 사항이 있습니다. 다시 동기화하세요.');
const missing = () => fail('MISSING', 'OneDrive의 동기화 자료가 일부 없습니다. 원본 파일을 확인하세요.');
const headName = rev => 'head-' + String(rev).padStart(10, '0') + '.json';
const chunkName = hash => hash + '.txt';

export function createCloudStore({ sp = SPX, api = globalThis.chrome, fetch = (...a) => globalThis.fetch(...a), now = Date.now,
  wait = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  const io = { fetch, chrome: api };
  const small = new Map(); // 목록 조각은 확인할 때마다 읽으므로 패널이 열린 동안 둔다.
  let dirs, head, writer, stored;

  async function folders() {
    if (dirs) return dirs;
    const home = await sp.resolveMyFolder({ fetch, name: HOME });
    dirs = { home, top: await sp.resolveMyFolder({ fetch, name: TOP }),
      heads: sp.childCfg(home, 'heads'), chunks: sp.childCfg(home, 'chunks') };
    return dirs;
  }

  async function files(cfg) {
    try { return await sp.listFiles(cfg, io); }
    catch (e) {
      if (e.kind === 'nofolder') return []; // 아직 올린 적이 없다
      throw e;
    }
  }

  async function revisions() {
    const list = await files((await folders()).heads);
    return list.map(f => Number(HEAD.exec(f.name)?.[1] || 0)).filter(Boolean).sort((a, b) => b - a);
  }

  async function readRevision(rev) {
    const file = await sp.readFile((await folders()).heads, headName(rev), io);
    let data;
    try { data = JSON.parse(file?.text); } catch { /* 아래에서 거른다 */ }
    if (data?.v !== 1 || data.rev !== rev || !CHUNK.test(data.root + '.txt') || !Array.isArray(data.hashes)) throw missing();
    return data;
  }

  function useHead(next) {
    head = next;
    if (small.size) {
      const used = new Set(head.hashes);
      for (const hash of small.keys()) if (!used.has(hash)) small.delete(hash);
    }
  }

  async function readHead() {
    const [rev = 0] = await revisions();
    if (!rev) useHead({ rev: 0, root: null, hashes: [] });
    else if (head?.rev !== rev) useHead(await readRevision(rev));
    return head;
  }

  async function get(hash) {
    if (small.has(hash)) return { data: small.get(hash) };
    const file = await sp.readFile((await folders()).chunks, chunkName(hash), io);
    if (!file) {
      // 읽는 사이 다른 PC가 새 판을 내고 옛 조각을 정리했으면 새 판부터 다시 읽는다.
      const rev = head?.rev;
      throw (await readHead()).rev === rev ? missing() : stale();
    }
    const data = file.text.trim();
    if (data.length <= SMALL) small.set(hash, data);
    return { data };
  }

  // 공유하면 권한 상속이 끊긴다. 사람·링크·그룹을 가리지 않고 끊겨 있기만 해도 올리지 않는다.
  async function assertPrivate() {
    const { top, home, heads, chunks } = await folders();
    const parent = sp.childCfg(top, 'PersonalSync');
    for (const cfg of [top, parent, home, heads, chunks]) {
      if ((await sp.permissions(cfg, io)).unique) {
        throw fail('SHARED', `OneDrive의 ${cfg.name} 폴더에 따로 준 공유 권한이 있어 올리지 않았습니다. 공유를 없애고 권한 상속을 되돌리세요.`);
      }
    }
  }

  // 패널이 쓰는 도중 닫히면 최소화된 작업 창이 남는다. 다음에 쓸 때 그 창만 거둔다.
  async function closeLeftover() {
    const session = api?.storage?.session;
    const id = (await session?.get(WORKER_TAB))?.[WORKER_TAB];
    if (id == null) return;
    try {
      const tab = await api.tabs.get(id);
      if (String(tab?.url || '').includes(sp.WORKER_PAGE)) await api.tabs.remove(id);
    } catch { /* 이미 닫혔다 */ }
    await session.remove(WORKER_TAB);
  }

  async function open() {
    if (writer) return writer;
    const { home, heads, chunks } = await folders();
    await closeLeftover();
    const top = await sp.openWriter(home, io);
    try {
      await api?.storage?.session?.set({ [WORKER_TAB]: top.tabId });
      await top.ensurePath(heads);
      await top.ensurePath(chunks);
      await assertPrivate();
      await readHead();
      stored = new Map((await files(chunks)).map(f => [f.name, f]));
    } catch (e) {
      await top.close();
      throw e;
    }
    writer = { top, heads: top.at(heads), chunks: top.at(chunks) };
    return writer;
  }

  // 두 PC가 같은 폴더에 동시에 만들면 SharePoint가 한쪽에 500을 낸다(2026-12-23 실측). 요청이 많으면 429·503이다.
  // 만들어진 뒤에 난 오류여도 다시 부르면 있는 파일을 보게 되므로 겹쳐 쓰지 않는다.
  async function modify(folder, name, transform) {
    for (let n = 0; ; n++) {
      try { return await folder.modify(name, transform, { comment: '개인 동기화' }); }
      catch (e) {
        if (n === 3 || !(e.status === 429 || e.status >= 500)) throw e;
        await wait(1000 * 2 ** n + Math.random() * 500);
      }
    }
  }

  async function put(hash, data) {
    const w = await open();
    const name = chunkName(hash), old = stored.get(name);
    const kept = head.hashes.includes(hash) || now() - Date.parse(old?.modified) < FRESH;
    if (old?.length === data.length && kept) return {};
    const { meta } = await modify(w.chunks, name, () => ({ changed: true, text: data }));
    stored.set(name, { name, length: data.length, modified: meta?.modified || new Date(now()).toISOString() });
    return {};
  }

  async function commit({ rev, root, hashes, removedCards }) {
    const w = await open();
    if ((await readHead()).rev !== rev) throw stale();
    const present = new Set((await files((await folders()).chunks)).filter(f => f.length > 0).map(f => f.name));
    if (!hashes.includes(root) || !hashes.every(h => present.has(chunkName(h)))) throw missing();

    // id가 있어 같은 내용을 낸 다른 PC의 파일을 내 것으로 여기지 않는다.
    const mine = { v: 1, rev: rev + 1, root, hashes, id: crypto.randomUUID() };
    // 마지막 카드 삭제 후 더 이상 편집하지 않아도 유예가 지난 다음 맞춤에서 이전 판을 정리한다.
    // 실제 파일 삭제는 tidy가 서버 시각·참조를 다시 확인한 뒤에만 한다.
    if (removedCards) mine.cleanupAfter = now() + GRACE + HOUR;
    else if (head.cleanupAfter > now()) mine.cleanupAfter = head.cleanupAfter;
    const text = JSON.stringify(mine);
    let found = null, made;
    try {
      made = await modify(w.heads, headName(rev + 1), cur => {
        found = cur;
        return cur === null ? { changed: true, text } : { changed: false };
      });
    } catch (e) {
      throw e.kind === 'locked' ? stale() : e;
    }
    if (!made.created && found !== text) throw stale();
    const before = head;
    useHead(mine);
    // 정리가 안 돼도 저장은 끝났다. 남은 것은 다음 저장 때 지운다.
    await tidy(w, before, Date.parse(made.meta?.modified) || now()).catch(() => {});
    return { rev: head.rev, root };
  }

  // 현재와 직전 판만 남긴다. 나이는 서버 시각끼리 견준다.
  async function tidy(w, before, at) {
    const keep = new Set([...head.hashes, ...before.hashes].map(chunkName));
    for (const f of await files((await folders()).chunks)) {
      if (CHUNK.test(f.name) && !keep.has(f.name) && at - Date.parse(f.modified) > GRACE) {
        await w.chunks.remove(f.name);
        stored.delete(f.name);
      }
    }
    for (const rev of await revisions()) if (rev < head.rev - 1) await w.heads.remove(headName(rev));
  }

  return {
    async send(msg) {
      switch (msg.op) {
        case 'head': {
          const { rev, root, cleanupAfter } = await readHead();
          return { rev, root, ...(cleanupAfter && cleanupAfter <= now() ? {cleanupDue:true} : {}) };
        }
        case 'get': return get(msg.hash);
        case 'put': return put(msg.hash, msg.data);
        case 'commit': return commit(msg);
        default: throw new Error('잘못된 개인 동기화 요청입니다.');
      }
    },
    /** 한 번의 맞춤이 끝나면 작업 창을 닫는다. 읽어 둔 목록 조각은 다음 확인에 쓴다. */
    async close() {
      const w = writer;
      writer = stored = undefined;
      if (!w) return;
      await w.top.close();
      await api?.storage?.session?.remove(WORKER_TAB);
    },
  };
}
