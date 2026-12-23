// 이 PC 의 파일 하나를 확장으로 읽어 보낸다 — 공문 탭 구독 칸에 요금 견적서·플랜 캡처를 **경로로** 줬을 때
// (2026-12-23 사용자 지정: "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지"). 확장은 디스크를 읽지 못한다.
//
//   fileRead { path, offset? } → { ok, file: { name, type, size }, base64, next }   next 가 null 이면 끝
//                              → { ok: false, error }                              받지 않는 까닭(한국어)
//
// 받는 것은 문서로 붙일 수 있는 파일뿐이다 — 확장자가 pdf·png·jpg·jpeg·webp·gif 이고, 내용의 머리(매직 바이트)가 그 다섯 형식 가운데 하나이며, 10MB 까지.
// 그 밖의 파일(글·설정·키 …)은 경로가 맞아도 읽지 않는다. 형식(type)은 확장자로 정하되 내용이 다른 형식이면(png 인데 이름이 .jpg) 내용을 따른다.
// 다리가 확장으로 보내는 메시지는 1MB 까지라 조각으로 보낸다(native/topdf.mjs 의 stashRead 와 같은 꼴) — 조각마다 처음부터 다시 검사한다(부를 때마다 새 프로세스다).
// 붙이는 쪽은 src/llm.js 의 readLocalFile 이다.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** 한 조각 — base64 로 늘어도 1MB 아래(3 의 배수라 조각의 base64 를 그대로 이어 붙일 수 있다). */
export const FILE_CHUNK = 600 * 1024;
export const FILE_MAX = 10 * 1024 * 1024;
/** 받는 확장자 → 형식. */
export const FILE_TYPES = Object.freeze({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' });
/** PDF 의 머리(%PDF-)는 앞에 다른 바이트가 조금 붙어 있기도 하다 — 이만큼 안에서 찾는다. */
const SNIFF = 1024;

const refuse = (error) => ({ ok: false, error });
const mb = (n) => (n % (1024 * 1024) === 0 ? `${n / 1024 / 1024}MB` : `${(n / 1024 / 1024).toFixed(1)}MB`);

/**
 * 사용자가 적은 경로를 이 PC 의 절대 경로로 — 탐색기의 "경로로 복사"가 붙이는 따옴표를 떼고, file:/// 주소를 풀고, 맨 앞의 %USERPROFILE% 같은
 * 환경변수와 ~ 를 편다. 절대 경로가 아니면(상대 경로·그냥 이름) '' 이다 — 다리가 어느 폴더에서 떴는지에 기대지 않는다.
 * @param {{home?: string, env?: object}} [at] 테스트가 갈아 끼운다
 */
export function localPath(raw, { home = os.homedir(), env = process.env } = {}) {
  let p = typeof raw === 'string' ? raw.trim() : '';
  const quoted = p.match(/^(["'])(.*)\1$/);
  if (quoted) p = quoted[2].trim();
  if (!p || p.includes('\0') || p.length > 1000) return '';
  if (/^file:/i.test(p)) {
    try { p = fileURLToPath(new URL(p)); } catch { return ''; }
  } else {
    const key = Object.keys(env).find((k) => p.toLowerCase().startsWith(`%${k.toLowerCase()}%`));
    if (key && env[key]) p = env[key] + p.slice(key.length + 2);
    else if (/^~(?=$|[\\/])/.test(p)) p = home + p.slice(1);
  }
  // Windows 는 드라이브 글자(C:\…)나 공유 폴더(\\서버\공유\…)로 시작해야 한다 — \폴더\… 는 지금 드라이브에 기대는 경로이고, \\.\ · \\?\ 는 장치 경로다.
  const absolute = process.platform === 'win32' ? /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/.?][^\\/]*[\\/][^\\/]+)/.test(p) : path.isAbsolute(p);
  return absolute ? path.normalize(p) : '';
}

/** 내용의 머리로 본 형식 — 받는 다섯 형식이 아니면 ''. */
export function sniffType(head) {
  const b = Buffer.isBuffer(head) ? head : Buffer.from(head || []);
  const ascii = (from, to) => b.subarray(from, to).toString('latin1');
  if (b.length >= 8 && b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a$/.test(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (ascii(0, SNIFF).includes('%PDF-')) return 'application/pdf';
  return '';
}

/**
 * 파일을 offset 부터 한 조각 읽어 돌려준다. 받지 않는 파일이면 까닭을 적어 거절한다(던지지 않는다).
 * @param {{path?: string, offset?: number}} msg
 * @param {{home?: string, env?: object, chunk?: number, max?: number}} [at] 테스트가 갈아 끼운다
 * @returns {{ok: true, file: {name: string, type: string, size: number}, base64: string, next: number|null} | {ok: false, error: string}}
 */
export function fileRead(msg, { home, env, chunk = FILE_CHUNK, max = FILE_MAX } = {}) {
  if (typeof msg?.path !== 'string' || !msg.path.trim()) return refuse('파일 경로가 비어 있습니다.');
  const file = localPath(msg.path, { ...(home ? { home } : {}), ...(env ? { env } : {}) });
  if (!file) return refuse('전체 경로를 적어 주세요(예: C:\\Users\\…\\요금표.pdf).');
  const name = path.basename(file);
  const ext = (name.match(/\.([A-Za-z0-9]+)$/) || [])[1]?.toLowerCase() || '';
  if (!Object.hasOwn(FILE_TYPES, ext)) return refuse(`받을 수 없는 형식입니다(${ext ? `.${ext}` : '확장자 없음'}) — PDF 와 그림(png·jpg·webp·gif)만 받습니다.`);
  const offset = Math.max(0, Math.floor(Number(msg.offset) || 0));
  let fd = null;
  try {
    const st = fs.statSync(file);
    if (st.isDirectory()) return refuse('폴더입니다 — 파일의 경로를 적어 주세요.');
    if (!st.isFile()) return refuse('읽을 수 있는 파일이 아닙니다.');
    if (!st.size) return refuse('빈 파일입니다.');
    if (st.size > max) return refuse(`파일이 너무 큽니다(${mb(st.size)}) — ${mb(max)} 까지 받습니다.`);
    if (offset >= st.size) return refuse('파일의 끝을 넘었습니다.');
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(Math.min(SNIFF, st.size));
    fs.readSync(fd, head, 0, head.length, 0);
    const type = sniffType(head);
    if (!type) return refuse(`파일 내용이 PDF 나 그림이 아닙니다(.${ext}).`);
    const buf = Buffer.alloc(Math.min(chunk, st.size - offset));
    const got = fs.readSync(fd, buf, 0, buf.length, offset);
    if (got !== buf.length) return refuse('파일을 끝까지 읽지 못했습니다 — 다시 시도하세요.');
    return { ok: true, file: { name, type, size: st.size }, base64: buf.toString('base64'), next: offset + got < st.size ? offset + got : null };
  } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return refuse('파일을 찾지 못했습니다 — 경로를 확인하세요.');
    if (e?.code === 'EACCES' || e?.code === 'EPERM' || e?.code === 'EBUSY') return refuse('파일을 열 수 없습니다(권한이 없거나 다른 프로그램이 쓰는 중).');
    return refuse(`파일을 읽지 못했습니다 — ${String(e?.message || e).slice(0, 160)}`);
  } finally {
    if (fd !== null) try { fs.closeSync(fd); } catch { /* 이미 닫혔다 */ }
  }
}
