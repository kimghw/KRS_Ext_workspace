// 메일에 붙일 파일을 이 PC 의 임시 폴더에 써 주는 다리 작업 — 자문 요청 메일에 자문 파일 탭의 보고서를 붙일 때 쓴다(2026-12-14 사용자 지정: "보고서에 메일 붙여야지.").
//
// Outlook MCP(KR_MS365_mcp 의 mail_send)는 첨부를 바이트가 아니라 **서버가 읽을 이 PC 의 경로**로만 받는다. 레시피의 고정 첨부는 저장소 안의 파일이라 root 작업으로
// 경로를 만들지만, 사람이 패널에 올린 파일은 확장의 보관함(IndexedDB)에만 있다 — 확장은 디스크에 쓸 수 없으니 다리가 받아 쓴다.
//
//   stash   { name, base64, group? } → { ok, group, path, size }   한 번에 파일 하나. group 을 주면 같은 폴더에 모은다(한 메일의 첨부들)
//   unstash { group }                → { ok }                      그 폴더를 지운다(메일을 보낸 뒤 — 실패해도 하루 뒤 stash 가 치운다)
//
// 파일은 native/mailstash/<group>/<이름> 에 쓴다(깃 제외). 이름은 받는 사람이 보는 첨부 이름이 되므로 한글·확장자를 그대로 두고, 경로가 될 수 있는 글자만 바꾼다.
// 폴더 밖으로 나가는 이름·빈 파일·너무 큰 파일은 받지 않는다. 하루 지난 묶음은 stash 가 불릴 때마다 지운다 — 보고서를 디스크에 쌓아 두지 않는다.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STASH_DIR = process.env.KRS_BRIDGE_STASH_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'mailstash');
/** 파일 하나의 한도 — 확장이 올리는 파일 하나(25MB)보다 조금 넉넉히. */
export const STASH_FILE_MAX = 30 * 1024 * 1024;
const KEEP_MS = 24 * 60 * 60 * 1000;
const GROUP = /^[a-z0-9]{8,40}$/;
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;

/** 디스크에 쓸 이름 — 마지막 조각만, 경로가 될 수 있는 글자는 _ 로. 못 쓰는 이름이면 ''. */
export function safeName(name) {
  const base = String(name ?? '').replace(/\\/g, '/').split('/').pop() || '';
  // eslint-disable-next-line no-control-regex
  let out = base.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim();
  if (!out || out === '.' || out === '..') return '';
  if (RESERVED.test(out)) out = `_${out}`;
  return out.length > 180 ? `${out.slice(0, 180 - path.extname(out).length)}${path.extname(out)}` : out;
}

/** 하루 지난 묶음을 지운다 — 못 지워도 넘어간다. */
export function pruneStash({ dir = STASH_DIR, now = Date.now() } = {}) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const n of names) {
    const p = path.join(dir, n);
    try {
      if (GROUP.test(n) && now - fs.statSync(p).mtimeMs > KEEP_MS) fs.rmSync(p, { recursive: true, force: true });
    } catch { /* 다음에 */ }
  }
}

/** 파일 하나를 묶음 폴더에 쓴다. */
export function stash(msg, { dir = STASH_DIR, now = Date.now() } = {}) {
  const name = safeName(msg?.name);
  if (!name) return { ok: false, error: '파일 이름이 없습니다.' };
  const b64 = typeof msg?.base64 === 'string' ? msg.base64 : '';
  if (!b64) return { ok: false, error: `${name}: 파일 내용이 없습니다.` };
  // base64 는 4자에 3바이트 — 풀기 전에 크기부터 본다.
  if (b64.length > Math.ceil(STASH_FILE_MAX / 3) * 4 + 4) return { ok: false, error: `${name}: 파일이 너무 큽니다(${Math.round(STASH_FILE_MAX / 1048576)}MB 까지).` };
  const bytes = Buffer.from(b64, 'base64');
  if (!bytes.length) return { ok: false, error: `${name}: 파일 내용을 읽지 못했습니다.` };
  if (bytes.length > STASH_FILE_MAX) return { ok: false, error: `${name}: 파일이 너무 큽니다(${Math.round(STASH_FILE_MAX / 1048576)}MB 까지).` };
  pruneStash({ dir, now });
  const group = GROUP.test(String(msg?.group || '')) ? msg.group : crypto.randomBytes(8).toString('hex');
  const folder = path.join(dir, group);
  const target = path.join(folder, name);
  if (path.dirname(path.resolve(target)) !== path.resolve(folder)) return { ok: false, error: `${name}: 쓸 수 없는 이름입니다.` };
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(target, bytes);
  } catch (e) {
    return { ok: false, error: `${name}: 임시 폴더에 쓰지 못했습니다 — ${e.message}` };
  }
  return { ok: true, group, path: target, size: bytes.length };
}

/** 묶음 폴더를 지운다 — 없는 묶음도 됐다. */
export function unstash(msg, { dir = STASH_DIR } = {}) {
  const group = String(msg?.group || '');
  if (!GROUP.test(group)) return { ok: false, error: '묶음 이름이 틀렸습니다.' };
  try {
    fs.rmSync(path.join(dir, group), { recursive: true, force: true });
  } catch (e) {
    return { ok: false, error: `임시 폴더를 지우지 못했습니다 — ${e.message}` };
  }
  return { ok: true };
}
