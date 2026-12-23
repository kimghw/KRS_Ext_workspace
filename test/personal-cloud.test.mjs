import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';
import { createCloudStore } from '../src/personalcloud.js';
import { createPersonalFiles } from '../src/personalfiles.js';
import { wirePersonalSync } from '../src/personalpanel.js';
import { CLOUD_CHECKPOINT, syncPersonal } from '../src/personalsync.js';
import { projectSources } from '../src/consultshare.js';
import SPX from '../rerp/spstore.js';

const HOUR = 3600000;
const err = (kind, message = kind) => Object.assign(new Error(message), { kind });

// rerp/spstore.js의 손잡이만 흉내 낸 OneDrive. 주소 만들기는 실물을 쓴다.
function drive() {
  const site = { files: new Map(), folders: new Set(), shared: new Set(), now: Date.parse('2026-12-23T00:00:00Z'), open: 0, writes: 0 };
  const path = (cfg, name) => cfg.folderPath + '/' + name;
  const sp = {
    WORKER_PAGE: SPX.WORKER_PAGE,
    childCfg: SPX.childCfg,
    resolveMyFolder: async ({ name }) => SPX.parseFolder('https://krclass-my.sharepoint.com/personal/me/Documents/' + name),
    async listFiles(cfg) {
      if (site.auth) throw err('auth', '로그인하세요');
      if (!site.folders.has(cfg.folderPath)) throw err('nofolder');
      return [...site.files].filter(([p]) => p.slice(0, p.lastIndexOf('/')) === cfg.folderPath)
        .map(([p, f]) => ({ name: p.split('/').pop(), length: f.text.length, modified: new Date(f.at).toISOString() }));
    },
    async readFile(cfg, name) {
      const f = site.files.get(path(cfg, name));
      return f ? { text: f.text, meta: {} } : null;
    },
    permissions: async cfg => ({ unique: site.shared.has(cfg.name), people: [], links: [] }),
    async openWriter(root) {
      site.open++;
      const at = cfg => ({
        tabId: 7,
        at,
        ensurePath: async c => { site.folders.add(c.folderPath); },
        async modify(name, transform) {
          await site.beforeWrite?.(name);
          const old = site.files.get(path(cfg, name));
          const r = await transform(old ? old.text : null);
          if (r.changed) { site.files.set(path(cfg, name), { text: r.text, at: site.now }); site.writes++; await site.afterWrite?.(name); }
          return { changed: r.changed, created: r.changed && !old, meta: { modified: new Date(site.now).toISOString() } };
        },
        remove: async name => ({ removed: site.files.delete(path(cfg, name)) }),
        close: async () => { site.open--; },
      });
      return at(root);
    },
  };
  return { site, sp };
}

const item = id => ({ id, subject: '메일 ' + id, replies: [{ id: 'reply' }] });
function pc({ site, sp }, ids = []) {
  const state = { myName: '사용자', mailtrackBook: { v: 2, items: ids.map(item), settings: {} }, gongmunDraft: {} };
  const files = createPersonalFiles({ idb: new IDBFactory() });
  const storage = { get: async () => structuredClone(state), set: async p => Object.assign(state, structuredClone(p)) };
  const cloud = createCloudStore({ sp, api: {}, now: () => site.now, wait: async () => {} });
  const run = async options => {
    try { return await syncPersonal({ files, storage, send: cloud.send, full: true, stateKey: CLOUD_CHECKPOINT, ...options }); }
    finally { await cloud.close(); }
  };
  return { state, files, storage, cloud, run };
}
const names = (site, dir) => [...site.files.keys()].filter(p => p.includes('/' + dir + '/')).map(p => p.split('/').pop());

test('두 PC가 내 OneDrive의 공유하지 않은 폴더로 카드·메일·첨부를 주고받고, 바뀐 것이 없으면 창을 열지 않는다', async () => {
  const d = drive(), a = pc(d, ['one']), b = pc(d);
  const bytes = new Uint8Array(1300000).map((_, i) => i * 7);
  await a.files.replace('mail', 'one', { bodies: [{ itemId: 'one', messageId: 'reply', content: '회신' }],
    files: [{ itemId: 'one', messageId: 'reply', attachmentId: 'f', bytes }] });
  assert.equal((await b.run()).rev, 0);
  assert.equal(d.site.writes, 0, '빈 PC는 아무것도 올리지 않는다');
  assert.equal((await a.run()).pushed, 1);
  assert.equal((await b.run()).pulled, 1);
  assert.deepEqual((await b.files.read('mail', 'one')).files[0].bytes, bytes);
  b.state.mailtrackBook.items[0].note = '수정';
  await b.run();
  await a.run();
  assert.equal(a.state.mailtrackBook.items[0].note, '수정');
  assert.ok([...d.site.files.keys()].every(p => p.startsWith('/personal/me/Documents/KRS-Workspace/PersonalSync/v1/')));
  assert.equal(d.site.open, 0, '작업 창을 닫는다');
  const writes = d.site.writes;
  d.site.beforeWrite = () => assert.fail('쓰지 않는다');
  assert.equal((await a.run()).pushed, 0);
  assert.equal(d.site.writes, writes);
  assert.deepEqual(projectSources(b.state).items, [], '받은 사본은 과제 공유로 다시 올리지 않는다');
});

test('두 PC가 같은 판을 동시에 올리면 하나만 되고, 진 쪽은 다시 읽어 둘 다 남는다', async () => {
  const d = drive(), a = pc(d, ['one']), b = pc(d, ['two']);
  d.site.beforeWrite = async name => {
    if (!name.startsWith('head-')) return;
    d.site.beforeWrite = null;
    await b.run();
  };
  await assert.rejects(a.run(), { code: 'STALE' });
  assert.equal(a.state[CLOUD_CHECKPOINT], undefined);
  await a.run();
  await b.run();
  for (const x of [a, b]) assert.deepEqual(x.state.mailtrackBook.items.map(i => i.id).sort(), ['one', 'two']);
});

test('SharePoint의 일시적인 오류는 다시 시도하고, 저장된 뒤에 난 오류도 한 판으로 끝난다', async () => {
  const d = drive(), a = pc(d, ['one']);
  const seen = new Set();
  d.site.beforeWrite = name => { if (!seen.has(name)) { seen.add(name); throw Object.assign(err('http'), { status: 500 }); } };
  let lost = true;
  d.site.afterWrite = name => { if (lost && name.startsWith('head-')) { lost = false; throw Object.assign(err('http'), { status: 503 }); } };
  assert.equal((await a.run()).rev, 1);
  assert.equal(lost, false);
  assert.deepEqual(names(d.site, 'heads'), ['head-0000000001.json']);
  d.site.beforeWrite = () => { throw Object.assign(err('http'), { status: 500 }); };
  a.state.mailtrackBook.items[0].note = '1';
  await assert.rejects(a.run(), { status: 500 }, '계속 안 되면 멈추고 알린다');
});

test('올리다 끊기면 올린 조각부터 이어 가고, 조각이 빠진 판은 내지 않는다', async () => {
  const d = drive(), a = pc(d, ['one', 'two']);
  let left = 3;
  d.site.beforeWrite = () => { if (!left--) throw err('offline'); };
  await assert.rejects(a.run(), { kind: 'offline' });
  assert.equal(d.site.open, 0);
  assert.equal(names(d.site, 'heads').length, 0);
  const done = names(d.site, 'chunks');
  assert.equal(done.length, 3);
  d.site.beforeWrite = name => assert.ok(!done.includes(name), '이미 올린 조각은 다시 보내지 않는다');
  assert.equal((await a.run()).pushed, 2);

  const hash = '0'.repeat(64);
  await assert.rejects(a.cloud.send({ op: 'commit', rev: 1, root: hash, hashes: [hash] }), { code: 'MISSING' });
  await a.cloud.close();
  assert.equal(names(d.site, 'heads').length, 1);
});

test('직전 판까지 남기고 하루 지난 옛 조각만 지운다', async () => {
  const d = drive(), a = pc(d, ['one']);
  const edit = async (note, hours) => { d.site.now += hours * HOUR; a.state.mailtrackBook.items[0].note = note; await a.run(); };
  await a.run();
  const first = names(d.site, 'chunks');
  await edit('1', 1);
  await edit('2', 1);
  assert.ok(first.every(n => names(d.site, 'chunks').includes(n)), '하루 안에는 다른 PC가 읽는 중일 수 있다');
  assert.deepEqual(names(d.site, 'heads').sort(), ['head-0000000002.json', 'head-0000000003.json']);
  await edit('3', 30);
  assert.ok(!first.every(n => names(d.site, 'chunks').includes(n)));
  const b = pc(d);
  await b.run();
  assert.equal(b.state.mailtrackBook.items[0].note, '3', '정리한 뒤에도 새 PC가 받는다');
});

test('공유 권한이 있는 폴더에는 올리지 않는다', async () => {
  for (const name of ['KRS-Workspace', 'PersonalSync', 'v1', 'heads', 'chunks']) {
    const d = drive(), a = pc(d, ['one']);
    d.site.shared.add(name);
    await assert.rejects(a.run(), { code: 'SHARED' });
    assert.equal(d.site.files.size, 0);
    assert.equal(d.site.open, 0);
  }
});

test('같은 PC 저장소와 기준점이 따로이고, 사용자가 폴더를 지웠으면 다시 켤 때 새로 올린다', async () => {
  const d = drive(), a = pc(d, ['one']);
  a.state.personalSyncState = { rev: 29, root: 'f'.repeat(64), base: { 'mail:gone': { tag: 'x', meta: 'y' } }, received: [] };
  const local = structuredClone(a.state.personalSyncState);
  assert.equal((await a.run()).pushed, 1);
  assert.deepEqual(a.state.personalSyncState, local);
  a.state.mailtrackBook.items[0].note = '1';
  await a.run();
  d.site.files.clear();
  await assert.rejects(createRun(a, d)(), /오래되었습니다/);
  assert.equal((await createRun(a, d)({ fresh: true })).pushed, 1);
});
// 패널을 다시 연 것처럼 읽어 둔 것 없이 같은 장부로 맞춘다.
function createRun(a, { site, sp }) {
  const cloud = createCloudStore({ sp, api: {}, now: () => site.now });
  return options => syncPersonal({ files: a.files, storage: a.storage, send: cloud.send, full: true, stateKey: CLOUD_CHECKPOINT, ...options });
}

test('PC 사이 맞춤은 따로 켜고, 자동일 때는 띄엄띄엄 돌며 로그인이 풀리면 단추를 보인다', async () => {
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
  const $ = id => window.document.getElementById(id);
  const wait = () => new Promise(r => setTimeout(r, 10));
  const saved = {}, calls = { local: 0, cloud: [] };
  let changed, failure, time = 0;
  const ok = { rev: 1, pulled: 0, pushed: 0, skipped: 0, conflicts: [] };
  const conflict = { key: 'mail:A', title: '제목', here: '1', there: '2' };
  const api = { storage: { local: { get: async () => saved, set: async p => Object.assign(saved, p) }, onChanged: { addListener(fn) { changed = fn; } } } };
  const ui = await wirePersonalSync({ $, api, now: () => time,
    run: async () => { calls.local++; return ok; },
    runCloud: async o => { calls.cloud.push(o); if (failure) throw failure; return { ...ok, conflicts: o.resolve ? [] : [conflict] }; } });
  try {
    assert.equal($('personalCloudOn').disabled, true);
    $('personalOn').click(); await wait();
    assert.deepEqual([calls.local, calls.cloud.length], [1, 0]);
    $('personalCloudOn').click(); await wait();
    assert.equal(saved.personalCloudOn, true);
    assert.equal(calls.cloud[0].fresh, true);
    window.confirm = () => true;
    const locals = calls.local;
    $('personalConflicts').querySelector('[data-store=cloud][data-choice=remote]').click(); await wait();
    assert.equal(calls.cloud[1].resolve.choice, 'remote');
    assert.equal(calls.local, locals, 'OneDrive 쪽 충돌은 OneDrive만 푼다');

    failure = err('auth', '로그인하세요');
    $('personalRun').click(); await wait();
    assert.equal($('personalCloudOpen').hidden, false);
    assert.match($('personalCloudStatus').textContent, /로그인하세요/);
    assert.doesNotMatch($('personalStatus').textContent, /중단/);

    // 고친 직후라도 1분이 지나야 다시 올린다
    failure = null;
    const before = calls.cloud.length;
    time += 30000;
    changed({ mailtrackBook: {} }, 'local');
    await new Promise(r => setTimeout(r, 2600));
    assert.equal(calls.cloud.length, before);
    time += 40000;
    changed({ mailtrackBook: {} }, 'local');
    await new Promise(r => setTimeout(r, 2600));
    assert.equal(calls.cloud.length, before + 1);
    assert.equal($('personalCloudOpen').hidden, true);
  } finally { ui.stop(); window.close(); }
});
