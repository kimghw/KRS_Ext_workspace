// 같은 Windows 사용자의 브라우저 프로필이 함께 읽는 개인 저장소.
// 호스트 프로세스가 여러 개일 수 있어 SQLite에서 버전을 확인하고 한 번에 발행한다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const MAX = 512 * 1024; // base64와 JSON으로 보내도 Chrome이 받는 1 MiB 안에 든다.
const GRACE = 24 * 60 * 60 * 1000;
const isHash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (code, error) => ({ ok: false, code, error });
const failed = () => fail('STORE_FAILED', '개인 동기화 저장소를 사용할 수 없습니다.');
const missing = () => fail('MISSING', '개인 동기화 자료가 없습니다.');
const invalid = () => fail('INVALID', '잘못된 개인 동기화 요청입니다.');
const mismatch = () => fail('HASH_MISMATCH', '개인 동기화 자료의 내용이 일치하지 않습니다.');

// 파일 경로는 요청으로 받지 않는다. 조각 식별자는 SQL 값으로만 쓴다.
function valid(msg) {
  if (msg?.task !== 'personalSync') return false;
  const only = (...keys) => Object.keys(msg).every(k => k === 'task' || k === 'op' || keys.includes(k));
  switch (msg.op) {
    case 'head': return only();
    case 'get': return only('hash') && isHash(msg.hash);
    case 'put': return only('hash', 'data') && isHash(msg.hash) &&
      typeof msg.data === 'string' && msg.data.length <= 4 * Math.ceil(MAX / 3);
    case 'commit': return only('rev', 'root', 'hashes') && Number.isSafeInteger(msg.rev) &&
      msg.rev >= 0 && msg.rev < Number.MAX_SAFE_INTEGER && isHash(msg.root) &&
      Array.isArray(msg.hashes) && msg.hashes.includes(msg.root) && msg.hashes.every(isHash);
    default: return false;
  }
}

function readHead(db) {
  const last = db.prepare('SELECT rev, root FROM snapshots ORDER BY rev DESC LIMIT 1').get();
  return { ok: true, rev: last?.rev ?? 0, root: last?.root ?? null };
}

function publish(db, msg) {
  db.exec('BEGIN IMMEDIATE');
  const abort = result => { db.exec('ROLLBACK'); return result; };
  if (readHead(db).rev !== msg.rev) return abort(fail('STALE', '다른 프로필에서 먼저 저장했습니다. 다시 읽어 주세요.'));
  const rev = msg.rev + 1;
  const link = db.prepare('INSERT INTO refs(rev, hash) SELECT ?, hash FROM chunks WHERE hash = ?');
  for (const hash of new Set(msg.hashes)) {
    if (!link.run(rev, hash).changes) return abort(missing());
  }
  db.prepare('INSERT INTO snapshots(rev, root) VALUES (?, ?)').run(rev, msg.root);

  // 직전 버전은 복구용으로 남긴다. 그보다 오래된 조각도 다른 프로필에서 읽거나
  // 올리는 중일 수 있어 마지막 참조가 끊기거나 다시 전송된 시점부터 하루를 기다린다.
  const keepFrom = rev - 1, now = Date.now();
  db.prepare(`UPDATE chunks SET touched = ? WHERE hash IN (
    SELECT hash FROM refs WHERE rev < ? EXCEPT SELECT hash FROM refs WHERE rev >= ?
  )`).run(now, keepFrom, keepFrom);
  db.prepare('DELETE FROM refs WHERE rev < ?').run(keepFrom);
  db.prepare('DELETE FROM snapshots WHERE rev < ?').run(keepFrom);
  db.prepare('DELETE FROM chunks WHERE touched < ? AND hash NOT IN (SELECT hash FROM refs)').run(now - GRACE);
  db.exec('COMMIT');
  return { ok: true, rev, root: msg.root };
}

function handle(db, msg) {
  switch (msg.op) {
    case 'head': return readHead(db);
    case 'get': {
      const row = db.prepare('SELECT bytes FROM chunks WHERE hash = ?').get(msg.hash);
      if (!row) return missing();
      if (row.bytes.length > MAX || digest(row.bytes) !== msg.hash) return mismatch();
      return { ok: true, data: Buffer.from(row.bytes).toString('base64') };
    }
    case 'put': {
      const bytes = Buffer.from(msg.data, 'base64');
      if (bytes.length > MAX || bytes.toString('base64') !== msg.data) return invalid();
      if (digest(bytes) !== msg.hash) return mismatch();
      db.prepare('INSERT INTO chunks(hash, bytes, touched) VALUES (?, ?, ?) ON CONFLICT(hash) DO UPDATE SET touched = excluded.touched')
        .run(msg.hash, bytes, Date.now());
      return { ok: true };
    }
    case 'commit': return publish(db, msg);
  }
}

export function createPersonalStore(root) {
  return async msg => {
    if (!valid(msg)) return invalid();
    try {
      const { DatabaseSync } = await import('node:sqlite');
      fs.mkdirSync(root, { recursive: true, mode: 0o700 });
      const db = new DatabaseSync(path.join(root, 'store.sqlite'));
      try {
        db.exec(`
          PRAGMA busy_timeout = 5000;
          PRAGMA trusted_schema = OFF;
          CREATE TABLE IF NOT EXISTS chunks(hash TEXT PRIMARY KEY, bytes BLOB NOT NULL, touched INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS snapshots(rev INTEGER PRIMARY KEY, root TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS refs(rev INTEGER, hash TEXT, PRIMARY KEY(rev, hash)) WITHOUT ROWID;
        `);
        return handle(db, msg);
      } finally {
        db.close();
      }
    } catch {
      return failed();
    }
  };
}

export function handlePersonalSync(msg) {
  const base = process.env.LOCALAPPDATA;
  if (!base || !path.isAbsolute(base)) return failed();
  return createPersonalStore(path.join(base, 'KRS-Workspace', 'PersonalSync', 'v1'))(msg);
}
