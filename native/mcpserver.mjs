// MCP 서버(KR_MS365_mcp — 메일·Teams·OneNote 가 쓰는 이 PC 의 서버)를 받아 설치하고 켠다
// (2026-12-25 사용자 지정: "mcp 서버 깃 정보를 이 프로젝트 브릿지에 두고, 연결해 두고 설치할 수 있게 해줘").
// 설정 → 연결의 「MCP 서버」 카드(src/mcpserver.js)가 다리(host.mjs 의 mcpStatus·mcpInstall·mcpStart)를 거쳐 부르고, 명령줄로도 같은 일을 한다:
//   node native/mcpserver.mjs status | install [--path <폴더>] | update | start
//
// 깃 정보의 정본은 native/mcp-server.json(저장소 주소·가지·쓰는 서버와 포트) — 확장이 넘기는 값은 없다(무엇을 할지 셋 중 하나만 고른다).
// 받는 곳은 확장 폴더의 옆(<확장 폴더의 위>/KR_MS365_mcp)이고, 다른 곳이면 native/mcp-server.local.json 의 path(그 PC 만 — 깃 제외)로 가리킨다.
//
// 세 가지 일(오래 걸려 다리가 실행기를 떼어 띄우고, 패널은 status 로 이어 본다 — native/mcp-runtime/job.json):
//  - install: 없으면 git clone → uv sync --frozen(.venv) → .env 준비(없으면 .env.example 에서, 이 확장의 주소를 MCP_ALLOWED_ORIGINS 에) → 서버 켜기
//  - update : 새 커밋을 빨리 감기로만 받고(native/gitsync.mjs 의 gitPull — 고치던 것을 덮지 않는다) 위와 같이, 받은 것이 있으면 서버를 다시 켠다
//  - start  : 꺼진 서버만 켠다
// Azure 앱 값(AZURE_CLIENT_ID·SECRET·TENANT_ID)은 비밀이라 이 저장소에 없다 — .env 에 사용자가 적고, 비어 있으면 서버를 켜지 않고 그렇게 알린다.
// .env 의 값은 읽어서 비었는지만 보고 기록·응답에 싣지 않는다.
// 서버를 다시 켤 때 끄는 것은 그 포트를 듣는 프로세스의 명령줄이 그 서버의 스크립트일 때뿐이다 — 다른 프로그램이 쓰는 포트는 건드리지 않는다.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runGit, gitPull, gitError } from './gitsync.mjs';

const SELF = fileURLToPath(import.meta.url);
const HERE = path.dirname(SELF);
export const SPEC_FILE = path.join(HERE, 'mcp-server.json');
export const LOCAL_FILE = path.join(HERE, 'mcp-server.local.json');
const MANIFEST_FILE = path.join(HERE, 'com.krs.meetingroom.json');
/** 작업 표시(job.json)와 서버 기록(logs/)을 두는 곳 — 깃 제외. */
const RUNTIME = process.env.KRS_MCP_RUNTIME || path.join(HERE, 'mcp-runtime');
const WIN = process.platform === 'win32';

export const KINDS = ['install', 'update', 'start'];
/** 이보다 오래 '도는 중'이면 멈춘 것으로 본다. */
const JOB_MAX_MS = 40 * 60_000;
const CLONE_MS = 10 * 60_000;
const SYNC_MS = 20 * 60_000;
/** 켠 서버가 포트를 열 때까지 기다리는 시간. */
const UP_WAIT_MS = 45_000;
const DOWN_WAIT_MS = 10_000;
const LOG_KEEP_MS = 14 * 24 * 3600_000;
const LINES_MAX = 60;

const clip = (s, n = 300) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}…` : t; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };

/* ------------------------------------------------------------ 깃 정보·자리 */

/** native/mcp-server.json 을 읽는다. 명령에 들어갈 값이라 모양이 다르면 던진다. */
export function readSpec(file = SPEC_FILE) {
  const s = readJson(file);
  if (!s) throw new Error('MCP 서버의 깃 정보(native/mcp-server.json)를 읽지 못했습니다.');
  const bad = (what) => new Error(`native/mcp-server.json 의 ${what} 모양이 맞지 않습니다.`);
  if (!/^https:\/\/[\w.-]+\/[\w./-]+$/.test(String(s.repo || ''))) throw bad('repo(https 주소)');
  if (!/^[\w][\w./-]*$/.test(String(s.branch || '')) || String(s.branch).includes('..')) throw bad('branch');
  if (!/^[\w.-]+$/.test(String(s.folder || '')) || /^\.+$/.test(String(s.folder))) throw bad('folder');
  if (!Array.isArray(s.sync) || !s.sync.length || !s.sync.every((a) => /^[\w=.-]+$/.test(String(a)))) throw bad('sync');
  if (!Array.isArray(s.servers) || !s.servers.length) throw bad('servers');
  for (const v of s.servers) {
    if (!/^[a-z][a-z0-9_]*$/.test(String(v.name || ''))) throw bad('servers.name');
    if (!Number.isInteger(v.port) || v.port < 1024 || v.port > 65535) throw bad('servers.port');
    if (!/^[\w./-]+\.py$/.test(String(v.script || '')) || String(v.script).includes('..') || String(v.script).startsWith('/')) throw bad('servers.script');
  }
  const env = s.env || {};
  if (![env.file, env.example].every((f) => /^[\w.-]+$/.test(String(f || ''))) || !/^[A-Z0-9_]+$/.test(String(env.origins || ''))
    || !Array.isArray(env.required) || !env.required.every((k) => /^[A-Z0-9_]+$/.test(String(k)))) throw bad('env');
  return s;
}

/** 받는 곳 — 환경 변수(검사) → 그 PC 의 local.json → 확장 폴더의 옆. */
export function dirOf(spec, { env = process.env, local = readJson(LOCAL_FILE) } = {}) {
  return path.resolve(env.KRS_MCP_DIR || (typeof local?.path === 'string' && local.path) || path.join(HERE, '..', '..', spec.folder));
}

const pythonOf = (dir) => (WIN ? path.join(dir, '.venv', 'Scripts', 'python.exe') : path.join(dir, '.venv', 'bin', 'python'));

/** 같은 저장소인가 — 대소문자·끝의 .git·/ 는 가리지 않는다. */
export const sameRepo = (a, b) => {
  const norm = (u) => String(u || '').trim().toLowerCase().replace(/\.git$/, '').replace(/\/+$/, '');
  return !!norm(a) && norm(a) === norm(b);
};

/** 이 확장의 주소(chrome-extension://<ID>) — 다리 등록(install.ps1)이 쓴 매니페스트에서. 등록 전이면 없다. */
export function extensionOrigins(file = MANIFEST_FILE) {
  const list = readJson(file)?.allowed_origins;
  return (Array.isArray(list) ? list : []).map((o) => String(o).trim().replace(/\/+$/, '')).filter((o) => /^chrome-extension:\/\/[a-p]{32}$/.test(o));
}

/* ------------------------------------------------------------ .env */

const listOf = (v) => String(v || '').trim().replace(/^["']|["']$/g, '').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);

function envValues(text) {
  const vals = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m) vals[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return vals;
}

/**
 * .env 가 서버를 켤 만한가 — 빠진 필수 값의 이름(값은 돌려주지 않는다)과, 허용 목록에 아직 없는 이 확장의 주소.
 * 본보기의 자리 표시(your_…_here)는 빈 것으로 친다.
 */
export function envState(text, spec, origins = []) {
  const vals = envValues(text);
  const missing = spec.env.required.filter((k) => !vals[k] || /^your_.*_here$/i.test(vals[k]));
  const allowed = listOf(vals[spec.env.origins]);
  return { missing, originMissing: origins.filter((o) => !allowed.includes(o)) };
}

/** 허용 목록 줄에 이 확장의 주소를 더한 글. 이미 다 있으면 받은 글 그대로(같은 문자열). 다른 줄은 건드리지 않는다. */
export function withOrigins(text, origins, key = 'MCP_ALLOWED_ORIGINS') {
  if (!origins.length) return text;
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const lines = String(text).split(/\r?\n/);
  const at = lines.findIndex((l) => new RegExp(`^\\s*${key}\\s*=`).test(l));
  const have = at < 0 ? [] : listOf(lines[at].slice(lines[at].indexOf('=') + 1));
  const add = origins.filter((o) => !have.includes(o));
  if (!add.length) return text;
  const line = `${key}=${[...have, ...add].join(',')}`;
  if (at >= 0) lines[at] = line;
  else if (lines.at(-1) === '') lines.splice(-1, 0, line);
  else lines.push(line);
  return lines.join(eol);
}

/* ------------------------------------------------------------ 프로세스·포트 */

/** 물려받은 파이썬 환경이 서버의 .venv 를 가리지 않게 뺀다. */
function cleanEnv(env = process.env) {
  const drop = new Set(['VIRTUAL_ENV', 'PYTHONHOME', 'PYTHONPATH', 'UV_PROJECT_ENVIRONMENT']);
  return Object.fromEntries(Object.entries(env).filter(([k]) => !drop.has(k.toUpperCase())));
}

/** 프로그램을 한 번 부른다. 던지지 않는다 — 실행이 안 되거나 시간이 다 되면 code 가 -1. */
export function runProc(bin, args, { cwd, timeoutMs = 60_000, env = process.env } = {}) {
  return new Promise((resolve) => {
    let out = '', err = '', done = false;
    const finish = (code, why = '') => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out: out.trim(), err: (why || err).trim() }); };
    let child;
    try { child = spawn(bin, args, { cwd, shell: false, windowsHide: true, env }); } catch (e) { resolve({ code: -1, out: '', err: `실행 실패: ${e.message}` }); return; }
    const timer = setTimeout(() => { child.kill(); finish(-1, `${path.basename(bin)} 이 ${Math.round(timeoutMs / 1000)}초 안에 끝나지 않았습니다.`); }, timeoutMs);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out = (out + d).slice(-20_000); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-20_000); });
    child.on('error', (e) => finish(-1, `실행 실패: ${e.message}`));
    child.on('close', (code) => finish(code ?? -1));
  });
}

/** 이 PC 의 그 포트가 열려 있는가(서버는 127.0.0.1 에 선다). */
export function portUp(port, timeoutMs = 500) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    const end = (up) => { sock.destroy(); resolve(up); };
    sock.setTimeout(timeoutMs, () => end(false));
    sock.once('connect', () => end(true));
    sock.once('error', () => end(false));
  });
}

/** uv 를 찾는다 — PATH → 사용자 설치 자리 → KTX 실행 환경이 받아 둔 것(native/setup-ktx.ps1 이 해시를 확인한 uv). */
export function findUv({ env = process.env, exists = fs.existsSync, home = os.homedir(), ktx = path.join(HERE, 'ktx-runtime', 'bootstrap'), list = fs.readdirSync } = {}) {
  const exe = WIN ? 'uv.exe' : 'uv';
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  dirs.push(path.join(home, '.local', 'bin'), path.join(home, '.cargo', 'bin'));
  try { for (const d of list(ktx).filter((n) => /^uv-[\d.]+$/.test(n)).sort().reverse()) dirs.push(path.join(ktx, d)); } catch { /* KTX 환경이 없다 */ }
  for (const d of dirs) { const f = path.join(d, exe); if (exists(f)) return f; }
  return '';
}

/** 그 포트들을 듣는 프로세스 — [{ port, pid, cmd }]. 못 알아내면 빈 목록(그러면 아무것도 끄지 않는다). */
export async function portOwners(ports, { proc = runProc } = {}) {
  const list = ports.filter((p) => Number.isInteger(p));
  if (!WIN || !list.length) return [];
  const script = `$ErrorActionPreference='SilentlyContinue'; Get-NetTCPConnection -State Listen -LocalPort ${list.join(',')} | Sort-Object LocalPort -Unique | ForEach-Object { `
    + '$p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"; [pscustomobject]@{ port = [int]$_.LocalPort; pid = [int]$_.OwningProcess; cmd = [string]$p.CommandLine } } | ConvertTo-Json -Compress';
  const r = await proc('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { timeoutMs: 20_000 });
  if (r.code !== 0 || !r.out) return [];
  try { const j = JSON.parse(r.out); return (Array.isArray(j) ? j : [j]).filter((o) => o && Number.isInteger(o.pid) && o.pid > 0); } catch { return []; }
}

/** 그 명령줄이 이 서버의 스크립트를 돌리는 것인가. */
export const ownsScript = (cmd, script) => String(cmd || '').replaceAll('\\', '/').includes(script);

const killTree = (pid, { proc = runProc } = {}) => (WIN ? proc('taskkill', ['/PID', String(pid), '/T', '/F'], { timeoutMs: 15_000 })
  : Promise.resolve().then(() => { try { process.kill(pid); } catch { /* 이미 없음 */ } }));

const stampOf = (d) => { const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

/** 서버 하나를 떼어 띄운다 — 다리가 끊겨도 산다. 말(표준 출력·오류)은 native/mcp-runtime/logs 에 남긴다. */
function launchServer(dir, server, python, runtime) {
  const logs = path.join(runtime, 'logs');
  fs.mkdirSync(logs, { recursive: true });
  for (const name of fs.readdirSync(logs)) {
    const f = path.join(logs, name);
    try { if (Date.now() - fs.statSync(f).mtimeMs > LOG_KEEP_MS) fs.unlinkSync(f); } catch { /* 쓰는 중 */ }
  }
  const base = path.join(logs, `${server.name}-${stampOf(new Date())}`);
  const out = fs.openSync(`${base}.out.log`, 'a');
  const err = fs.openSync(`${base}.err.log`, 'a');
  try {
    const child = spawn(python, [server.script], { cwd: dir, detached: true, stdio: ['ignore', out, err], windowsHide: true, env: cleanEnv() });
    child.on('error', () => {});   // 못 뜬 것은 포트가 안 열리는 것으로 드러난다
    child.unref();
    return child.pid || 0;
  } finally { fs.closeSync(out); fs.closeSync(err); }
}

/* ------------------------------------------------------------ 작업 표시(job.json) */

const jobPath = (runtime) => path.join(runtime, 'job.json');
const newId = () => `${stampOf(new Date())}-${crypto.randomBytes(3).toString('hex')}`;

function writeJob(runtime, job) {
  fs.mkdirSync(runtime, { recursive: true });
  const tmp = `${jobPath(runtime)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(job));
  fs.renameSync(tmp, jobPath(runtime));
}

const alive = (pid) => { if (!pid) return false; try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** 마지막 작업. '도는 중'인데 실행기가 없거나 너무 오래됐으면 멈춘 것으로 적어 둔다. */
export function currentJob(runtime = RUNTIME, { isAlive = alive, now = Date.now() } = {}) {
  const j = readJson(jobPath(runtime));
  if (!j || typeof j !== 'object') return null;
  if (j.state === 'running' && (!isAlive(j.pid) || now - j.startedAt > JOB_MAX_MS)) {
    Object.assign(j, { state: 'error', step: '', error: '작업이 끝을 알리지 않고 멈췄습니다 — 다시 누르세요.', endedAt: now });
    try { writeJob(runtime, j); } catch { /* 읽기만 되는 곳 */ }
  }
  return j;
}

const brief = (j) => (j ? { id: j.id, kind: j.kind, state: j.state, step: j.step || '', error: j.error || '', startedAt: j.startedAt, endedAt: j.endedAt || 0, lines: (j.lines || []).slice(-8) } : null);

/* ------------------------------------------------------------ 형편 */

/**
 * 지금 형편 — 받아 두었는지·실행 환경·.env·서버마다 켜졌는지·마지막 작업, 그리고 다음에 누를 것(next):
 * wait(작업 중) · other(그 폴더에 다른 저장소) · install · env(.env 에 값 필요) · link(확장 주소가 허용 목록에 없음) · start(꺼진 서버) · ready.
 */
export async function status({ file = SPEC_FILE, dir, runtime = RUNTIME, git = runGit, probe = portUp, origins = extensionOrigins(), isAlive = alive } = {}) {
  let spec;
  try { spec = readSpec(file); } catch (e) { return { ok: false, error: e.message }; }
  const where = dir || dirOf(spec);
  const cloned = fs.existsSync(path.join(where, '.git'));
  let head = null, remoteOk = true;
  if (cloned) {
    const [url, log] = await Promise.all([git(['remote', 'get-url', 'origin'], { cwd: where }), git(['log', '-1', '--format=%h%x1f%cI%x1f%s'], { cwd: where })]);
    remoteOk = url.code === 0 && sameRepo(url.out, spec.repo);
    if (log.code === 0 && log.out) { const [hash, date, subject] = log.out.split('\x1f'); head = { hash, date, subject: clip(subject, 120) }; }
  }
  const venv = fs.existsSync(pythonOf(where));
  const envFile = path.join(where, spec.env.file);
  const hasEnv = cloned && fs.existsSync(envFile);
  const es = hasEnv ? envState(fs.readFileSync(envFile, 'utf8'), spec, origins) : { missing: [...spec.env.required], originMissing: [...origins] };
  const ups = await Promise.all(spec.servers.map((s) => probe(s.port)));
  const servers = spec.servers.map((s, i) => ({ name: s.name, label: s.label || s.name, port: s.port, up: !!ups[i] }));
  const job = brief(currentJob(runtime, { isAlive }));
  const next = job?.state === 'running' ? 'wait' : cloned && !remoteOk ? 'other' : !cloned || !venv ? 'install'
    : es.missing.length ? 'env' : es.originMissing.length ? 'link' : servers.some((s) => !s.up) ? 'start' : 'ready';
  return {
    ok: true, name: spec.name, repo: spec.repo, branch: spec.branch, dir: where, cloned, remoteOk, head, venv,
    env: { file: envFile, exists: hasEnv, missing: es.missing, linked: !es.originMissing.length }, servers, job, next,
  };
}

/* ------------------------------------------------------------ 작업 */

const AUTH = /authentication failed|could not read username|terminal prompts disabled|permission denied|repository not found/i;

/** uv 가 실패한 말을 할 일로. 내려받은 서명 없는 Python 은 스마트 앱 컨트롤이 막는다(os error 4551 — spec/settings.md 2026-11-09). */
function syncError(r) {
  const s = `${r.err}\n${r.out}`;
  if (/4551|Application Control|Smart App Control/i.test(s)) return '내려받은 Python 을 Windows(스마트 앱 컨트롤)가 막았습니다 — python.org 의 서명된 Python 3.12 를 설치한 뒤 다시 누르세요.';
  if (/failed to (fetch|download)|dns error|connection|timed out|tls/i.test(s)) return `꾸러미를 받지 못했습니다(네트워크) — ${clip(r.err.split('\n').filter(Boolean).at(-1) || '', 200)}`;
  return `실행 환경 설치(uv sync)가 실패했습니다 — ${clip(r.err.split('\n').filter(Boolean).slice(-3).join(' / ') || `종료 코드 ${r.code}`, 400)}`;
}

/**
 * 작업 하나를 끝까지 한다(명령줄과 떼어 띄운 실행기가 부른다). 걸음마다 job.json 에 적는다. 던지지 않고 끝난 작업 표시를 돌려준다.
 * @param {'install'|'update'|'start'} kind
 */
export async function runJob(kind, { file = SPEC_FILE, dir, runtime = RUNTIME, id = newId(), git = runGit, proc = runProc, probe = portUp, uv = findUv,
  origins = extensionOrigins(), owners = portOwners, kill = killTree, launch = launchServer, wait = sleep, echo = null, upWaitMs = UP_WAIT_MS } = {}) {
  const job = { id, kind, state: 'running', step: '준비 중', lines: [], error: '', startedAt: Date.now(), endedAt: 0, pid: process.pid };
  const save = () => { try { writeJob(runtime, job); } catch { /* 표시를 못 써도 일은 한다 */ } };
  const say = (text) => { job.lines.push(text); if (job.lines.length > LINES_MAX) job.lines.shift(); echo?.(text); save(); };
  const step = (name) => { job.step = name; save(); };
  save();
  try {
    if (!KINDS.includes(kind)) throw new Error(`알 수 없는 작업: ${kind}`);
    const spec = readSpec(file);
    const where = dir || dirOf(spec);
    const python = pythonOf(where);
    const inRepo = (args, o = {}) => git(args, { ...o, cwd: where });
    let restart = false;

    if (kind === 'install') {
      step('저장소 받는 중');
      if (fs.existsSync(path.join(where, '.git'))) {
        const url = await inRepo(['remote', 'get-url', 'origin']);
        if (url.code !== 0 || !sameRepo(url.out, spec.repo)) throw new Error(`${where} 에 다른 저장소가 있습니다 — 폴더를 옮기거나 native/mcp-server.local.json 의 path 로 받을 곳을 바꾸세요.`);
        say('이미 받아 둔 저장소를 씁니다');
      } else {
        if (fs.existsSync(where) && fs.readdirSync(where).length) throw new Error(`${where} 폴더가 이미 있고 git 저장소가 아닙니다 — 비우거나 옮긴 뒤 다시 누르세요.`);
        fs.mkdirSync(path.dirname(where), { recursive: true });
        const r = await git(['clone', '--quiet', '--branch', spec.branch, spec.repo, where], { cwd: path.dirname(where), timeoutMs: CLONE_MS });
        if (r.code !== 0) {
          throw new Error(AUTH.test(r.err) ? `GitHub 로그인이 필요합니다 — 터미널에서 한 번 "git clone ${spec.repo}" 로 로그인한 뒤 다시 누르세요.` : `저장소를 받지 못했습니다 — ${gitError(r.err)}`);
        }
        say(`저장소를 받았습니다 — ${where}`);
      }
    }
    if (kind === 'update') {
      step('새 커밋 받는 중');
      if (!fs.existsSync(path.join(where, '.git'))) throw new Error('아직 설치하지 않았습니다 — 먼저 설치를 누르세요.');
      const url = await inRepo(['remote', 'get-url', 'origin']);
      if (url.code !== 0 || !sameRepo(url.out, spec.repo)) throw new Error(`${where} 에 다른 저장소가 있어 받지 않았습니다.`);
      const r = await gitPull({ git: inRepo });
      if (!r.ok) throw new Error(r.error);
      say(r.pulled ? `새 커밋 ${r.pulled}개를 받았습니다(${r.from} → ${r.to})` : '이미 최신입니다');
      restart = r.pulled > 0;
    }

    const envFile = path.join(where, spec.env.file);
    if (kind !== 'start') {
      step('실행 환경 설치 중');
      const bin = uv();
      if (!bin) throw new Error('uv 가 없습니다 — native\\setup-ktx.ps1 을 한 번 돌리거나(브릿지 설치가 함께 받습니다) uv 를 설치한 뒤 다시 누르세요.');
      const r = await proc(bin, spec.sync, { cwd: where, timeoutMs: SYNC_MS, env: cleanEnv() });
      if (r.code !== 0) throw new Error(syncError(r));
      if (!fs.existsSync(python)) throw new Error('uv sync 는 끝났지만 실행 환경(.venv)이 보이지 않습니다.');
      say('실행 환경(.venv)을 준비했습니다');

      step('.env 확인 중');
      if (!fs.existsSync(envFile)) {
        const example = path.join(where, spec.env.example);
        if (!fs.existsSync(example)) throw new Error(`${spec.env.example} 이 없어 .env 를 만들지 못했습니다.`);
        fs.copyFileSync(example, envFile);
        say(`.env 를 본보기(${spec.env.example})에서 만들었습니다`);
      }
      const text = fs.readFileSync(envFile, 'utf8');
      const linked = withOrigins(text, origins, spec.env.origins);
      if (linked !== text) {
        fs.writeFileSync(envFile, linked);
        say(`이 확장의 주소를 서버의 허용 목록(${spec.env.origins})에 더했습니다`);
        restart = true;
      }
    }

    step('서버 켜는 중');
    if (!fs.existsSync(python)) throw new Error('실행 환경(.venv)이 없습니다 — 먼저 설치를 누르세요.');
    const es = fs.existsSync(envFile) ? envState(fs.readFileSync(envFile, 'utf8'), spec, origins) : { missing: [...spec.env.required] };
    if (es.missing.length) {
      const need = `.env 에 ${es.missing.join(' · ')} 값을 적은 뒤 ‘서버 시작’을 누르세요 — ${envFile}`;
      if (kind === 'start') throw new Error(need);
      say(need);
    } else {
      const ups = await Promise.all(spec.servers.map((s) => probe(s.port)));
      const skip = new Set();
      const running = spec.servers.filter((_, i) => ups[i]);
      if (restart && running.length) {
        const found = await owners(running.map((s) => s.port));
        for (const s of running) {
          const o = found.find((f) => f.port === s.port);
          if (o && ownsScript(o.cmd, s.script)) await kill(o.pid);
          else { skip.add(s.name); say(`${s.label || s.name} 포트(${s.port})를 쓰는 프로그램을 알아보지 못해 그대로 두었습니다 — 직접 다시 켜야 새 설정이 듭니다`); }
        }
        for (const t0 = Date.now(); Date.now() - t0 < DOWN_WAIT_MS;) {
          const still = await Promise.all(running.filter((s) => !skip.has(s.name)).map((s) => probe(s.port)));
          if (!still.some(Boolean)) break;
          await wait(500);
        }
      }
      const targets = spec.servers.filter((s, i) => !skip.has(s.name) && (!ups[i] || restart));
      if (!targets.length) say('서버가 이미 켜져 있습니다');
      else {
        for (const s of targets) launch(where, s, python, runtime);
        let down = targets;
        for (const t0 = Date.now(); down.length && Date.now() - t0 < upWaitMs;) {
          await wait(1000);
          const now = await Promise.all(down.map((s) => probe(s.port)));
          down = down.filter((_, i) => !now[i]);
        }
        const names = (list) => list.map((s) => s.label || s.name).join(' · ');
        const up = targets.filter((s) => !down.includes(s));
        if (up.length) say(`${names(up)} 서버를 ${restart ? '다시 ' : ''}켰습니다`);
        if (down.length) throw new Error(`${names(down)} 서버가 켜지지 않았습니다 — 기록: ${path.join(runtime, 'logs')}`);
      }
    }
    job.state = 'done';
  } catch (e) {
    job.state = 'error';
    job.error = clip(String(e?.message || e), 600);
    echo?.(`실패: ${job.error}`);
  }
  job.step = '';
  job.endedAt = Date.now();
  save();
  return job;
}

/** 실행기를 떼어 띄운다 — 다리가 끊겨도, 패널을 닫아도 끝까지 한다. */
function spawnRunner(kind, id, runtime) {
  const child = spawn(process.execPath, [SELF, 'run', kind, id], { cwd: HERE, detached: true, stdio: 'ignore', windowsHide: true, env: { ...process.env, KRS_MCP_RUNTIME: runtime } });
  child.unref();
  return child.pid || 0;
}

/**
 * 다리가 부른다 — 작업을 떼어 띄우고 곧바로 답한다. 앞선 작업이 돌고 있으면 busy.
 * @returns {{ok: true, id: string, kind: string} | {ok: false, kind?: 'busy', error: string}}
 */
export function launchJob(kind, { runtime = RUNTIME, runner = spawnRunner, isAlive = alive } = {}) {
  if (!KINDS.includes(kind)) return { ok: false, error: `알 수 없는 작업: ${kind}` };
  const cur = currentJob(runtime, { isAlive });
  if (cur?.state === 'running') return { ok: false, kind: 'busy', error: '앞선 작업이 돌고 있습니다.' };
  const id = newId();
  let pid = 0;
  try { pid = runner(kind, id, runtime); } catch (e) { return { ok: false, error: `실행기를 띄우지 못했습니다: ${e.message}` }; }
  try { writeJob(runtime, { id, kind, state: 'running', step: '준비 중', lines: [], error: '', startedAt: Date.now(), endedAt: 0, pid }); } catch (e) { return { ok: false, error: `작업 표시를 쓰지 못했습니다: ${e.message}` }; }
  return { ok: true, id, kind };
}

/* ---------------------------------------------------------------- 명령줄 */

if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'run') {
    await runJob(rest[0], { id: rest[1] || newId() });
  } else if (cmd === 'status') {
    console.log(JSON.stringify(await status(), null, 2));
  } else if (KINDS.includes(cmd)) {
    const at = rest.indexOf('--path');
    if (at >= 0) {
      if (!rest[at + 1]) { console.error('--path 뒤에 받을 폴더를 적으세요.'); process.exit(2); }
      fs.writeFileSync(LOCAL_FILE, `${JSON.stringify({ path: path.resolve(rest[at + 1]) }, null, 2)}\n`);
    }
    if (currentJob()?.state === 'running') { console.error('앞선 작업이 돌고 있습니다.'); process.exit(1); }
    const job = await runJob(cmd, { echo: (line) => console.log(line) });
    process.exit(job.state === 'done' ? 0 : 1);
  } else {
    console.log('사용법: node native/mcpserver.mjs status | install [--path <폴더>] | update | start');
    process.exit(cmd ? 2 : 0);
  }
}
