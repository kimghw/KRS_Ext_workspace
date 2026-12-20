// 워드 문서를 이 PC 의 Word 로 PDF 로 바꾸는 다리 작업 — 메일 탭의 자문 서류 합본이 워드로 온 서류를 PDF 로 합칠 때 쓴다
// (2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,"). 브라우저 안에서는 워드를 PDF 로 그릴 길이 없다.
//
//   topdf     { group, names }          → { ok, files: [{ name, pdf, size }], errors: [{ name, error }] }
//             stash 로 묶음 폴더(native/mailstash/<group>)에 써 둔 워드 문서들을 Word 한 번 띄워 차례로 PDF 로(native/topdf.ps1). PDF 는 같은 폴더에.
//   stashRead { group, name, offset }   → { ok, base64, size, next }   그 폴더의 파일을 조각으로 읽는다 — 다리가 확장으로 보내는 메시지는 1MB 까지라서.
//
// 다 읽은 뒤 확장이 unstash 로 묶음을 지운다(못 지워도 하루 뒤 stash 가 치운다). 파일 내용은 기록에 남기지 않는다.
//
// 변환기는 LibreOffice 가 먼저다(2026-12-20 사용자 지정: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘" — 변환 도구는 "LibreOffice 설치").
// native/setup-office.ps1 이 준비한 다리 전용 실행 환경(native/office-runtime/ — Java·H2Orestart 를 넣은 LibreOffice 프로필)이 있으면 워드·한글(hwp·hwpx)·엑셀·파워포인트를
// LibreOffice 로 화면 없이 바꾸고, 없으면 예전처럼 Word 로 워드 문서만 바꾼다(2026-12-20 사용자 지정: "이건 설치되지 않으면 기존대로 하도록 해줘").
//   officeCheck {}                      → { ok, ready, soffice, java, profile }   확장이 받은 첨부를 PDF 로 바꿀지 정할 때 묻는다(없으면 예전처럼 원본으로).

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { STASH_DIR, safeName } from './mailstash.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, 'topdf.ps1');
const GROUP = /^[a-z0-9]{8,40}$/;
/** Word 를 PDF 로 바꿀 수 있는 형식. */
const WORD = /\.(docx|docm|doc|rtf|odt)$/i;
/** LibreOffice 로 PDF 로 바꿀 수 있는 형식 — hwp·hwpx 는 프로필의 H2Orestart 확장이 연다. */
export const OFFICE = /\.(docx|docm|doc|dot|dotx|rtf|odt|txt|xlsx|xlsm|xls|ods|csv|pptx|ppt|odp|hwp|hwpx)$/i;
/** 다리 전용 LibreOffice 실행 환경(native/setup-office.ps1). */
export const OFFICE_RUNTIME = path.join(HERE, 'office-runtime');
/** 한 번에 바꾸는 파일 수와 기다리는 시간(첫 Word·LibreOffice·Java 기동 포함). */
const MAX_FILES = 40;
const LIMIT_MS = 180_000;
/** LibreOffice 는 프로필 하나를 한 번에 하나만 쓴다 — 다른 부름이 쓰고 있으면 이만큼 기다리고, 이보다 오래된 잠금은 버려진 것으로 본다. */
const LOCK_WAIT_MS = 120_000;
const LOCK_STALE_MS = 10 * 60_000;

/** setup-office.ps1 이 확인을 마치고 쓰는 표시 — soffice 경로와 H2Orestart 를 넣었다는 것. 없으면 준비 안 됨(폴더만 있어도). */
export const OFFICE_MARK = 'ready.json';

/**
 * 이 PC 의 LibreOffice 와 다리 전용 실행 환경. ready 면 LibreOffice 로 바꾼다. 하나라도 없으면 예전처럼 Word 로(워드 문서만).
 * soffice 는 setup-office.ps1 이 표시(ready.json)에 적은 곳이 먼저다 — 레지스트리로 찾은, 기본 폴더가 아닌 설치도 같은 것을 쓴다(2026-12-20 검토).
 * @returns {{ ready: boolean, soffice: string, java: string, profile: string }}
 */
export function findOffice({ env = process.env, exists = fs.existsSync, runtime = OFFICE_RUNTIME, read = (p) => fs.readFileSync(p, 'utf8') } = {}) {
  let mark = null;
  try { mark = JSON.parse(String(read(path.join(runtime, OFFICE_MARK))).replace(/^\uFEFF/, '')); } catch { mark = null; }
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)']].filter(Boolean);
  const soffice = [mark?.soffice, env.KRS_SOFFICE, ...roots.map((r) => path.join(r, 'LibreOffice', 'program', 'soffice.com'))]
    .filter((p) => typeof p === 'string' && p).find((p) => exists(p)) || '';
  const jre = path.join(runtime, 'jre');
  const java = exists(path.join(jre, 'bin', 'java.exe')) ? jre : '';
  const profile = path.join(runtime, 'profile');
  const installed = !!mark && exists(path.join(profile, 'user'));
  return { ready: !!(soffice && java && installed), soffice, java, profile: installed ? profile : '' };
}

/** 확장이 묻는 준비 상태 — 경로는 돌려주지 않는다. */
export function officeCheck(_msg, { find = findOffice } = {}) {
  const o = find();
  return { ok: true, ready: o.ready, soffice: !!o.soffice, java: !!o.java, profile: !!o.profile };
}

/** 그 프로세스가 살아 있는가(잠금을 쥔 다리가 브라우저에 끊겨 죽었으면 잠금을 버린다). */
const pidAlive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 프로필 잠금 — 얻으면 풀기 함수를, 기다려도 못 얻으면 null. 잠금을 쥔 프로세스가 죽었거나(패널을 닫아 다리가 끊김) 오래된 잠금은 버린다.
 * 잠금 파일을 만들지 못하는 까닭이 '이미 있음' 이 아니면(폴더 없음·권한) 기다리지 않고 null.
 */
export async function lockOffice(runtime, { waitMs = LOCK_WAIT_MS, staleMs = LOCK_STALE_MS, alive = pidAlive } = {}) {
  const file = path.join(runtime, '.convert.lock');
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
      return () => { try { fs.rmSync(file, { force: true }); } catch { /* 이미 없음 */ } };
    } catch (e) {
      if (e?.code !== 'EEXIST') return null;
    }
    let stale = false;
    try {
      const pid = Number(fs.readFileSync(file, 'utf8'));
      stale = Date.now() - fs.statSync(file).mtimeMs > staleMs || (pid > 0 && !alive(pid));
    } catch { /* 그새 풀렸다 — 다시 잡아 본다 */ }
    if (stale) {
      try { fs.rmSync(file, { force: true }); } catch { /* 아래에서 기다린다 */ }
    } else if (Date.now() > until) {
      return null;
    }
    await sleep(stale ? 20 : 500);
  }
}

/**
 * Word 를 띄우지 못한 때를 기억한다(office-runtime/word.json) — 이 PC 처럼 Word 자동화가 안 되는 곳(0x8000FFFF)은 Word 가 한참 매달렸다 실패해(다리에서 1분 넘게)
 * 합본마다 기다리게 되므로, 하루 동안은 Word 를 건너뛰고 LibreOffice 로 바로 간다(2026-12-20 실측). LibreOffice 실행 환경이 있을 때만 쓴다.
 */
export const WORD_DOWN_MS = 24 * 60 * 60_000;
export const wordState = {
  down(runtime = OFFICE_RUNTIME, now = Date.now()) {
    try { return now - Number(JSON.parse(fs.readFileSync(path.join(runtime, 'word.json'), 'utf8')).downAt || 0) < WORD_DOWN_MS; } catch { return false; }
  },
  mark(runtime = OFFICE_RUNTIME, now = Date.now()) {
    try { fs.writeFileSync(path.join(runtime, 'word.json'), JSON.stringify({ downAt: now })); } catch { /* 다음에 다시 띄워 본다 */ }
  },
};

/** 시간을 넘긴 LibreOffice 를 자식까지 끝낸다(soffice.com 만 죽이면 soffice.bin 이 남아 같은 프로필의 다음 변환을 붙잡는다). */
const killTree = (pid) => {
  if (!pid) return;
  try { execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch { /* 이미 끝남 */ }
};

/**
 * LibreOffice 로 jobs 를 PDF 로 — 한 번 띄워 차례로(같은 줄기 이름은 나눠서). 결과는 runWord 와 같은 꼴 [{ name, ok, error, retry? }].
 * LibreOffice 는 outdir 에 '<줄기>.pdf' 로 쓰므로 묶음 폴더 안의 _lo 에 받아 job.out 으로 옮긴다.
 * retry 는 그 파일 탓이 아닌 실패(다른 바꾸기가 프로필을 쥐고 있음 · 시간 초과) — 확장은 담지 않고 다음에 다시 한다(2026-12-20 검토).
 */
export async function runOffice(jobs, office = findOffice(), { limitMs = LIMIT_MS, exec = execFile, runtime = OFFICE_RUNTIME, kill = killTree, lock = lockOffice } = {}) {
  if (!jobs.length) return [];
  const release = await lock(runtime);
  if (!release) return jobs.map((j) => ({ name: j.name, ok: false, error: '다른 PDF 바꾸기가 끝나지 않았습니다 — 잠시 뒤 다시 합니다', retry: true }));
  const out = [];
  try {
    const stem = (p) => path.basename(p).replace(/\.[^.]+$/, '').toLowerCase();
    const batches = [];
    for (const job of jobs) {
      const b = batches.find((x) => !x.some((j) => stem(j.in) === stem(job.in)));
      if (b) b.push(job); else batches.push([job]);
    }
    for (const batch of batches) {
      const outDir = path.join(path.dirname(batch[0].in), '_lo');
      fs.rmSync(outDir, { recursive: true, force: true });
      fs.mkdirSync(outDir, { recursive: true });
      const args = ['--headless', '--norestore', '--nologo', '--nodefault', '--nolockcheck', `-env:UserInstallation=${pathToFileURL(office.profile).href}`,
        '--convert-to', 'pdf', '--outdir', outDir, ...batch.map((j) => j.in)];
      let late = false;
      const err = await new Promise((resolve) => {
        let timer = null, done = false;
        const child = exec(office.soffice, args, { windowsHide: true, maxBuffer: 1024 * 1024, env: { ...process.env, JAVA_HOME: office.java } },
          (e, _o, stderr) => {
            done = true;
            clearTimeout(timer);
            resolve(late ? `LibreOffice 가 ${Math.round(limitMs / 1000)}초 안에 끝내지 못했습니다` : e ? String(stderr || e.message || '').trim().slice(0, 300) : '');
          });
        if (!done) timer = setTimeout(() => { late = true; kill(child?.pid); }, limitMs);
      });
      for (const job of batch) {
        const made = path.join(outDir, path.basename(job.in).replace(/\.[^.]+$/, '') + '.pdf');
        try {
          if (fs.statSync(made).size > 0) {
            fs.renameSync(made, job.out);
            out.push({ name: job.name, ok: true });
            continue;
          }
        } catch { /* 아래 */ }
        out.push({ name: job.name, ok: false, error: err || 'LibreOffice 가 PDF 를 만들지 못했습니다(암호가 걸렸거나 열 수 없는 파일)', ...(late ? { retry: true } : {}) });
      }
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  } finally {
    release();
  }
  return out;
}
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
export async function topdf(msg, { dir = STASH_DIR, run = runWord, find = findOffice, runLo = runOffice, word = wordState } = {}) {
  const group = String(msg?.group || '');
  const names = Array.isArray(msg?.names) ? msg.names.map(String) : [];
  if (!GROUP.test(group)) return { ok: false, error: '묶음 이름이 틀렸습니다.' };
  if (!names.length) return { ok: false, error: '바꿀 파일이 없습니다.' };
  if (names.length > MAX_FILES) return { ok: false, error: `한 번에 ${MAX_FILES}개까지 바꿉니다.` };
  // LibreOffice 실행 환경이 있으면 그것으로(워드·한글·엑셀·파워포인트), 없으면 예전처럼 Word 로 워드 문서만.
  const office = find();
  const can = office.ready ? OFFICE : WORD;
  const jobs = [];
  const taken = new Set();
  for (const name of names) {
    const input = inGroup(dir, group, name);
    if (!input || !can.test(name) || !fs.existsSync(input)) return { ok: false, error: `${name}: 바꿀 수 없는 파일입니다.` };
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
  const sizeOf = (job) => { try { return fs.statSync(job.out).size; } catch { return 0; } };
  // 합본(prefer: 'word')은 Word 가 먼저다 — 자문의견서 PDF 는 Word 로 만든 모양을 지킨다. Word 로 못 바꾼 것만 LibreOffice 로(2026-12-20 검토).
  // 받은 첨부(그 밖)는 LibreOffice 로. 실행 환경이 없으면 예전처럼 Word 로만.
  let list;
  if (!office.ready || (msg?.prefer === 'word' && jobs.every((j) => WORD.test(j.name)) && !word.down())) {
    list = await run(jobsPath, resultPath);
    // 이름 없는 실패 한 줄은 Word 를 띄우지 못한 것 — 하루 동안 건너뛴다(LibreOffice 가 있을 때만 기억한다).
    if (office.ready && list.some((x) => x && !x.name && !x.ok)) word.mark();
    const left = office.ready ? jobs.filter((j) => !(list.find((x) => x?.name === j.name)?.ok && sizeOf(j) > 0)) : [];
    if (left.length) list = [...list.filter((x) => x?.name && !left.some((j) => j.name === x.name)), ...await runLo(left, office)];
  } else {
    list = await runLo(jobs, office);
  }
  const files = [], errors = [];
  for (const job of jobs) {
    const r = list.find((x) => x?.name === job.name);
    const size = sizeOf(job);
    if (r?.ok && size > 0) files.push({ name: job.name, pdf: job.pdf, size });
    else errors.push({ name: job.name, error: String(r?.error || list.find((x) => x && !x.name)?.error || 'PDF 를 만들지 못했습니다').slice(0, 300), ...(r?.retry ? { retry: true } : {}) });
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
