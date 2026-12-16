// 워드 문서를 이 PC 의 Word 로 PDF 로 바꾸는 다리 작업 — 메일 탭의 자문 서류 합본이 워드로 온 서류를 PDF 로 합칠 때 쓴다
// (2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,"). 브라우저 안에서는 워드를 PDF 로 그릴 길이 없다.
//
//   topdf     { group, names }          → { ok, files: [{ name, pdf, size }], errors: [{ name, error }] }
//             stash 로 묶음 폴더(native/mailstash/<group>)에 써 둔 워드 문서들을 Word 한 번 띄워 차례로 PDF 로(native/topdf.ps1). PDF 는 같은 폴더에.
//   stashRead { group, name, offset }   → { ok, base64, size, next }   그 폴더의 파일을 조각으로 읽는다 — 다리가 확장으로 보내는 메시지는 1MB 까지라서.
//
// 다 읽은 뒤 확장이 unstash 로 묶음을 지운다(못 지워도 하루 뒤 stash 가 치운다). 파일 내용은 기록에 남기지 않는다.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STASH_DIR, safeName } from './mailstash.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'topdf.ps1');
const GROUP = /^[a-z0-9]{8,40}$/;
/** Word 를 PDF 로 바꿀 수 있는 형식. */
const WORD = /\.(docx|docm|doc|rtf|odt)$/i;
/** 한 번에 바꾸는 파일 수와 기다리는 시간(첫 Word 기동 포함). */
const MAX_FILES = 40;
const LIMIT_MS = 180_000;
/** stashRead 한 조각 — base64 로 늘어도 1MB 아래. */
export const READ_CHUNK = 600 * 1024;

/** 묶음 폴더 안의 파일 경로 — 폴더 밖으로 나가는 이름이면 ''. */
function inGroup(dir, group, name) {
  if (!GROUP.test(String(group || ''))) return '';
  const safe = safeName(name);
  if (!safe || safe !== String(name)) return '';
  const folder = path.resolve(dir, group);
  const file = path.resolve(folder, safe);
  return path.dirname(file) === folder ? file : '';
}

/** PowerShell 로 native/topdf.ps1 을 돌린다. 결과 파일의 JSON 을 돌려준다. */
export function runWord(jobsPath, resultPath, { limitMs = LIMIT_MS } = {}) {
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT, '-Jobs', jobsPath, '-Result', resultPath],
      { timeout: limitMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, _out, stderr) => {
        let list = null;
        try {
          list = JSON.parse(fs.readFileSync(resultPath, 'utf8').replace(/^﻿/, ''));
        } catch { /* 아래 */ }
        if (Array.isArray(list)) return resolve(list);
        const why = err?.killed ? `Word 가 ${Math.round(limitMs / 1000)}초 안에 끝내지 못했습니다` : String(stderr || err?.message || '결과가 없습니다').trim().slice(0, 300);
        resolve([{ ok: false, error: why }]);
      });
  });
}

/**
 * 묶음 폴더의 워드 문서들을 PDF 로. PDF 이름은 원래 이름의 확장자만 .pdf 로(겹치면 앞에 pdf_).
 * @param {{ group: string, names: string[] }} msg
 */
export async function topdf(msg, { dir = STASH_DIR, run = runWord } = {}) {
  const group = String(msg?.group || '');
  const names = Array.isArray(msg?.names) ? msg.names.map(String) : [];
  if (!GROUP.test(group)) return { ok: false, error: '묶음 이름이 틀렸습니다.' };
  if (!names.length) return { ok: false, error: '바꿀 파일이 없습니다.' };
  if (names.length > MAX_FILES) return { ok: false, error: `한 번에 ${MAX_FILES}개까지 바꿉니다.` };
  const jobs = [];
  const taken = new Set();
  for (const name of names) {
    const input = inGroup(dir, group, name);
    if (!input || !WORD.test(name) || !fs.existsSync(input)) return { ok: false, error: `${name}: 바꿀 수 없는 파일입니다.` };
    let pdf = name.replace(/\.[^.]+$/, '') + '.pdf';
    while (taken.has(pdf.toLowerCase()) || names.some((n) => n.toLowerCase() === pdf.toLowerCase())) pdf = 'pdf_' + pdf;
    taken.add(pdf.toLowerCase());
    jobs.push({ name, in: input, out: path.resolve(dir, group, pdf), pdf });
  }
  const folder = path.resolve(dir, group);
  const jobsPath = path.join(folder, '_topdf_jobs.json');
  const resultPath = path.join(folder, '_topdf_result.json');
  try {
    fs.writeFileSync(jobsPath, JSON.stringify(jobs.map(({ name, in: input, out }) => ({ name, in: input, out }))), 'utf8');
    try { fs.rmSync(resultPath, { force: true }); } catch { /* 없음 */ }
  } catch (e) {
    return { ok: false, error: `임시 폴더에 쓰지 못했습니다 — ${e.message}` };
  }
  const list = await run(jobsPath, resultPath);
  const files = [], errors = [];
  for (const job of jobs) {
    const r = list.find((x) => x?.name === job.name);
    let size = 0;
    try { size = fs.statSync(job.out).size; } catch { /* 없음 */ }
    if (r?.ok && size > 0) files.push({ name: job.name, pdf: job.pdf, size });
    else errors.push({ name: job.name, error: String(r?.error || list.find((x) => x && !x.name)?.error || 'PDF 를 만들지 못했습니다').slice(0, 300) });
  }
  return { ok: errors.length === 0, files, errors };
}

/** 묶음 폴더의 파일을 offset 부터 한 조각. next 가 null 이면 끝. */
export function stashRead(msg, { dir = STASH_DIR } = {}) {
  const file = inGroup(dir, msg?.group, msg?.name);
  if (!file) return { ok: false, error: '읽을 수 없는 파일입니다.' };
  const offset = Math.max(0, Math.floor(Number(msg?.offset) || 0));
  let fd = null;
  try {
    const size = fs.statSync(file).size;
    const length = Math.max(0, Math.min(READ_CHUNK, size - offset));
    const buf = Buffer.alloc(length);
    fd = fs.openSync(file, 'r');
    if (length) fs.readSync(fd, buf, 0, length, offset);
    return { ok: true, base64: buf.toString('base64'), size, next: offset + length < size ? offset + length : null };
  } catch (e) {
    return { ok: false, error: `파일을 읽지 못했습니다 — ${e.message}` };
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}
