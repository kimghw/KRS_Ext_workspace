import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRouter, frame } from '../native/entry.mjs';
import { createPersonalStore } from '../native/personal-sync.mjs';

const message = (op, fields) => ({ task: 'personalSync', op, ...fields });
const head = message('head');
const empty = { ok: true, rev: 0, root: null };
function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krs-personal-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}
function part(text) {
  const bytes = Buffer.from(text);
  return { hash: createHash('sha256').update(bytes).digest('hex'), data: bytes.toString('base64') };
}
const put = p => message('put', p);
const get = p => message('get', { hash: p.hash });
const commit = (rev, p, ...more) => message('commit', { rev, root: p.hash, hashes: [p, ...more].map(x => x.hash) });
const published = (rev, p) => ({ ok: true, rev, root: p.hash });

test('personalSync routes separately from the legacy host and persists across store instances', async t => {
  const dir = temp(t);
  const router = () => createRouter({
    loadLegacy: () => ({ handle: () => ({ ok: false, code: 'LEGACY' }) }),
    loadPersonal: () => ({ handlePersonalSync: createPersonalStore(dir) }),
  });
  const send = router();
  assert.deepEqual(await send(head), empty);
  const p = part('자문');
  assert.equal((await send(put(p))).ok, true);
  assert.deepEqual(await send(commit(0, p)), published(1, p));
  assert.deepEqual(await router()(head), published(1, p));
  assert.deepEqual(await router()(get(p)), { ok: true, data: p.data });
});

// 별개 프로세스의 실제 native messaging 입출력. 실제 사용자 폴더 대신 임시 폴더를 쓴다.
function host(base, ...requests) {
  return new Promise((resolve, reject) => {
    const entry = fileURLToPath(new URL('../native/entry.mjs', import.meta.url));
    const child = spawn(process.execPath, [entry], {
      windowsHide: true, timeout: 15000, env: { ...process.env, LOCALAPPDATA: base },
    });
    const out = [];
    child.on('error', reject);
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.resume();
    child.on('close', code => {
      try {
        assert.equal(code, 0);
        const data = Buffer.concat(out), results = [];
        for (let offset = 0; offset < data.length;) {
          const length = data.readUInt32LE(offset);
          assert.ok(length <= 1024 * 1024);
          offset += 4;
          results.push(JSON.parse(data.subarray(offset, offset + length)));
          offset += length;
        }
        assert.equal(results.length, requests.length);
        resolve(results);
      } catch (error) { reject(error); }
    });
    child.stdin.end(Buffer.concat(requests.map(frame)));
  });
}

test('parallel hosts cannot replace a newer revision with a stale one', async t => {
  const base = temp(t), a = part('A'), b = part('B');
  const ready = await host(base, head, put(a), put(b));
  assert.deepEqual(ready[0], empty);
  assert.ok(ready.every(r => r.ok));
  const results = (await Promise.all([a, b].map(p => host(base, commit(0, p))))).flat();
  assert.deepEqual(results.map(r => r.ok ? r.rev : r.code).sort(), [1, 'STALE']);
  const winner = results[0].ok ? a : b;
  assert.deepEqual(await host(base, head), [published(1, winner)]);
  assert.deepEqual(await host(temp(t), head), [empty]);
});

test('a missing part fails atomically and retries accept repeated content hashes', async t => {
  const send = createPersonalStore(temp(t));
  const p = part('목록'), q = part('문서');
  await send(put(p));
  assert.equal((await send(commit(0, p, q))).code, 'MISSING');
  assert.deepEqual(await send(head), empty);
  await send(put(q));
  await send(put(q));
  assert.deepEqual(await send(commit(0, p, q, q)), published(1, p));
  assert.deepEqual(await send(get(q)), { ok: true, data: q.data });
});

test('malformed messages and forged hashes cannot write, move, or publish any data', async t => {
  const base = temp(t), send = createPersonalStore(base), p = part('A');
  const bad = [
    { ...head, path: 'outside' }, { ...head, root: 'outside' }, { ...head, task: 'other' },
    message('get', { hash: '../file' }), message('get', { hash: p.hash.toUpperCase() }),
    message('put', { hash: p.hash, data: 'QQ== ' }), message('put', { hash: p.hash, data: 'QR==' }),
    message('commit', { rev: 0, root: p.hash, hashes: [part('B').hash] }),
    message('commit', { rev: 0, root: p.hash, hashes: [p.hash, '../file'] }),
    commit(-1, p), commit(0.5, p), commit('0', p), message('delete'), null,
  ];
  for (const input of bad) assert.equal((await send(input)).code, 'INVALID');
  assert.equal((await send({ ...put(p), data: part('B').data })).code, 'HASH_MISMATCH');
  assert.equal((await send(get(p))).code, 'MISSING');
  assert.deepEqual(await send(head), empty);
});

test('exactly 512 KiB fits a native reply and larger chunks are refused', async t => {
  const max = part(Buffer.alloc(512 * 1024, 0x9a));
  const over = part(Buffer.alloc(512 * 1024 + 1, 0x9a));
  const [written, read, refused] = await host(temp(t), put(max), get(max), put(over));
  assert.equal(written.ok, true);
  assert.equal(read.data, max.data);
  assert.equal(refused.code, 'INVALID');
});

test('storage errors fail closed without echoing the request or local path', async t => {
  const dir = temp(t);
  const blocked = path.join(dir, 'blocked');
  fs.writeFileSync(blocked, 'not a directory');
  const msg = put(part('개인자료'));
  const result = await createPersonalStore(blocked)(msg);
  assert.equal(result.code, 'STORE_FAILED');
  assert.ok(result.error && !result.error.includes(dir) && !result.error.includes(msg.data));
  const [noBase] = await host('', head);
  assert.equal(noBase.code, 'STORE_FAILED');
});

test('keep the previous snapshot and give abandoned or unlinked parts 24 hours before collection', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const day = 24 * 60 * 60 * 1000;
  const send = createPersonalStore(temp(t));
  const [a, b, c, d, shared, retry, orphan] = ['A', 'B', 'C', 'D', '첨부', '재전송', '중단'].map(part);
  for (const p of [a, shared, retry, orphan]) await send(put(p));
  assert.deepEqual(await send(commit(0, a, shared)), published(1, a));
  now += day + 1;
  await send(put(retry)); // 다른 프로필이 중복 조각을 전송하고 아직 발행하지 않았다.
  await send(put(b));
  assert.deepEqual(await send(commit(1, b, shared)), published(2, b));
  assert.equal((await send(get(orphan))).code, 'MISSING');
  assert.equal((await send(get(a))).ok, true);
  await send(put(c));
  assert.deepEqual(await send(commit(2, c)), published(3, c));
  assert.equal((await send(get(a))).ok, true);
  assert.equal((await send(get(retry))).ok, true);
  now += day + 1;
  await send(put(d));
  assert.deepEqual(await send(commit(3, d)), published(4, d));
  assert.equal((await send(get(a))).code, 'MISSING');
  assert.equal((await send(get(retry))).code, 'MISSING');
  assert.equal((await send(get(shared))).ok, true);
  assert.equal((await send(get(c))).ok, true);
  assert.equal((await send(get(d))).ok, true);
});
