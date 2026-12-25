// MCP 서버(KR_MS365_mcp) 설치·업데이트·서버 시작 — native/mcpserver.mjs(다리)와 src/mcpserver.js(설정 → 연결 카드의 글).
// 실제 git·uv·서버는 부르지 않는다: 임시 폴더에 가짜 git(clone 이 .git 과 .env.example 을 만든다)·가짜 uv(.venv 를 만든다)·가짜 포트를 끼운다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.KRS_HOST_NO_MAIN = '1';
const { readSpec, dirOf, sameRepo, envState, withOrigins, extensionOrigins, ownsScript, status, runJob, launchJob, currentJob, SPEC_FILE } = await import('../native/mcpserver.mjs');
const { handle } = await import('../native/host.mjs');
const { mcpServerView, askMcpServer, mcpServerSpec } = await import('../src/mcpserver.js');
const { TEAMS_MCP_URL } = await import('../src/teams.js');

const ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const spec = readSpec();
const win = process.platform === 'win32';
const pyOf = (dir) => (win ? path.join(dir, '.venv', 'Scripts', 'python.exe') : path.join(dir, '.venv', 'bin', 'python'));
const FILLED = 'AZURE_CLIENT_ID=a\nAZURE_CLIENT_SECRET=secret-value\nAZURE_TENANT_ID=t\n';

function box(t) {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'krs mcp ')));
  t.after(() => fs.promises.rm(root, { recursive: true, force: true }));
  return { root, dir: path.join(root, 'KR_MS365_mcp'), runtime: path.join(root, 'runtime') };
}
/** 받아 둔 꼴을 만든다. */
function seed(dir, { venv = true, env = null } = {}) {
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.env.example'), 'AZURE_CLIENT_ID=your_client_id_here\r\nAZURE_CLIENT_SECRET=your_client_secret_here\r\nAZURE_TENANT_ID=your_tenant_id_here\r\n# MCP_ALLOWED_ORIGINS=\r\n');
  if (venv) { fs.mkdirSync(path.dirname(pyOf(dir)), { recursive: true }); fs.writeFileSync(pyOf(dir), ''); }
  if (env != null) fs.writeFileSync(path.join(dir, '.env'), env);
}
/** 가짜 git — 부른 것을 적고, clone 은 받아 둔 꼴을 만든다. over 로 명령마다 답을 바꾼다. */
function fakeGit(calls, over = {}) {
  return async (args, o = {}) => {
    calls.push(args.join(' '));
    const key = Object.keys(over).find((k) => args.join(' ').startsWith(k));
    if (key) return { code: 0, out: '', err: '', ...(typeof over[key] === 'function' ? over[key](args, o) : over[key]) };
    if (args[0] === 'clone') { seed(args.at(-1), { venv: false }); return { code: 0, out: '', err: '' }; }
    if (args[0] === 'remote') return { code: 0, out: spec.repo, err: '' };
    if (args[0] === 'log') return { code: 0, out: 'abc1234\x1f2026-12-25T10:00:00+09:00\x1f제목', err: '' };
    return { code: 0, out: '', err: '' };
  };
}
const fakeUv = (dir, calls) => async (bin, args, o) => { calls.push([bin, ...args].join(' ')); fs.mkdirSync(path.dirname(pyOf(o.cwd)), { recursive: true }); fs.writeFileSync(pyOf(o.cwd), ''); return { code: 0, out: '', err: '' }; };
/** 가짜 포트 — launch 가 켜고 kill 이 끈다. */
function ports(up = []) {
  const on = new Set(up);
  return { on, probe: async (p) => on.has(p), launch: (launched) => (_dir, s) => { launched.push(s.name); on.add(s.port); return 1; } };
}
const quick = { wait: async () => {}, upWaitMs: 50 };

test('깃 정보 — native/mcp-server.json 이 저장소 주소·가지와 패널이 쓰는 세 서버(5001·5003·5005)를 적는다', () => {
  assert.equal(spec.repo, 'https://github.com/kimghw/KR_MS365_mcp.git');
  assert.equal(spec.branch, 'main');
  assert.deepEqual(spec.servers.map((s) => [s.name, s.port]), [['outlook', 5001], ['teams', 5003], ['onenote', 5005]]);
  assert.equal(new URL(TEAMS_MCP_URL).port, String(spec.servers[1].port), 'Teams 연결의 포트와 같다');
  assert.deepEqual(spec.env.required, ['AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET', 'AZURE_TENANT_ID']);
  assert.doesNotMatch(fs.readFileSync(SPEC_FILE, 'utf8'), /secret\s*"\s*:|password|token/i, '비밀은 두지 않는다');
});

test('깃 정보의 모양이 다르면 읽지 않는다 — 명령에 들어갈 값이다', (t) => {
  const { root } = box(t);
  const write = (patch) => { const f = path.join(root, 'spec.json'); fs.writeFileSync(f, JSON.stringify({ ...spec, ...patch })); return f; };
  assert.throws(() => readSpec(write({ repo: 'git@github.com:x/y.git' })), /repo/);
  assert.throws(() => readSpec(write({ repo: 'https://github.com/x/y.git --upload-pack=evil' })), /repo/);
  assert.throws(() => readSpec(write({ branch: '--help' })), /branch/);
  assert.throws(() => readSpec(write({ folder: '..' })), /folder/);
  assert.throws(() => readSpec(write({ servers: [{ name: 'outlook', port: 80, script: 'a.py' }] })), /port/);
  assert.throws(() => readSpec(write({ servers: [{ name: 'outlook', port: 5001, script: '../x.py' }] })), /script/);
  assert.throws(() => readSpec(path.join(root, 'none.json')), /읽지 못했습니다/);
});

test('받는 곳 — 확장 폴더의 옆이 기본, 그 PC 의 local.json·환경 변수가 이긴다', () => {
  const repoRoot = path.resolve(path.dirname(SPEC_FILE), '..');
  assert.equal(dirOf(spec, { env: {}, local: null }), path.join(path.dirname(repoRoot), 'KR_MS365_mcp'));
  assert.equal(dirOf(spec, { env: {}, local: { path: path.join(os.tmpdir(), 'x') } }), path.join(os.tmpdir(), 'x'));
  assert.equal(dirOf(spec, { env: { KRS_MCP_DIR: path.join(os.tmpdir(), 'y') }, local: { path: 'z' } }), path.join(os.tmpdir(), 'y'));
  assert.ok(sameRepo('https://GitHub.com/kimghw/KR_MS365_mcp', spec.repo));
  assert.ok(!sameRepo('https://github.com/other/KR_MS365_mcp.git', spec.repo));
  assert.ok(!sameRepo('', spec.repo));
});

test('.env — 빠진 값은 이름만, 자리 표시는 빈 것으로, 확장 주소는 허용 목록 줄에만 더한다', (t) => {
  const { root } = box(t);
  const example = 'AZURE_CLIENT_ID=your_client_id_here\r\nAZURE_CLIENT_SECRET=\r\nAZURE_TENANT_ID=tenant\r\n# MCP_ALLOWED_ORIGINS=\r\n';
  assert.deepEqual(envState(example, spec, [ORIGIN]), { missing: ['AZURE_CLIENT_ID', 'AZURE_CLIENT_SECRET'], originMissing: [ORIGIN] });
  const added = withOrigins(example, [ORIGIN]);
  assert.equal(added, `${example}MCP_ALLOWED_ORIGINS=${ORIGIN}\r\n`, '주석 줄은 그대로 두고 끝에 한 줄, 줄 끝도 그대로');
  assert.equal(withOrigins(added, [ORIGIN]), added, '이미 있으면 같은 글');
  const other = 'A=1\nMCP_ALLOWED_ORIGINS=chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba/\nB=2';
  assert.equal(withOrigins(other, [ORIGIN]), `A=1\nMCP_ALLOWED_ORIGINS=chrome-extension://ponmlkjihgfedcbaponmlkjihgfedcba,${ORIGIN}\nB=2`, '있던 주소는 남는다');
  assert.deepEqual(envState(`${FILLED}MCP_ALLOWED_ORIGINS="${ORIGIN}/"`, spec, [ORIGIN]), { missing: [], originMissing: [] });
  assert.equal(withOrigins(example, []), example, '다리 등록 전(주소 모름)이면 건드리지 않는다');

  const manifest = path.join(root, 'm.json');
  fs.writeFileSync(manifest, JSON.stringify({ allowed_origins: [`${ORIGIN}/`, 'https://evil.example/'] }));
  assert.deepEqual(extensionOrigins(manifest), [ORIGIN]);
  assert.deepEqual(extensionOrigins(path.join(root, 'none.json')), []);
});

test('형편 — 받아 둔 것·실행 환경·.env·서버에 따라 다음에 누를 것이 정해지고, .env 의 값은 답에 없다', async (t) => {
  const { dir, runtime } = box(t);
  const calls = [];
  const ask = (up = [], o = {}) => status({ dir, runtime, git: fakeGit(calls, o.git), probe: ports(up).probe, origins: [ORIGIN] });
  let s = await ask();
  assert.equal(s.ok, true);
  assert.deepEqual([s.next, s.cloned, s.venv, s.head], ['install', false, false, null]);
  assert.equal(s.repo, spec.repo);
  assert.deepEqual(calls, [], '받아 두지 않았으면 git 을 부르지 않는다');

  seed(dir, { venv: false });
  assert.equal((await ask()).next, 'install');
  seed(dir);
  s = await ask();
  assert.deepEqual([s.next, s.env.exists, s.env.missing], ['env', false, spec.env.required]);
  seed(dir, { env: FILLED });
  s = await ask();
  assert.deepEqual([s.next, s.env.linked], ['link', false]);
  seed(dir, { env: `${FILLED}MCP_ALLOWED_ORIGINS=${ORIGIN}\n` });
  s = await ask([5001]);
  assert.equal(s.next, 'start');
  assert.deepEqual(s.servers.map((x) => [x.label, x.up]), [['Outlook', true], ['Teams', false], ['OneNote', false]]);
  s = await ask([5001, 5003, 5005]);
  assert.equal(s.next, 'ready');
  assert.deepEqual(s.head, { hash: 'abc1234', date: '2026-12-25T10:00:00+09:00', subject: '제목' });
  assert.ok(!JSON.stringify(s).includes('secret-value'), '.env 의 값은 싣지 않는다');
  assert.equal((await ask([5001, 5003, 5005], { git: { remote: { out: 'https://github.com/other/repo.git' } } })).next, 'other');

  fs.mkdirSync(runtime, { recursive: true });
  fs.writeFileSync(path.join(runtime, 'job.json'), JSON.stringify({ id: 'j1', kind: 'install', state: 'running', step: '실행 환경 설치 중', lines: ['a'], startedAt: Date.now(), pid: process.pid }));
  s = await ask([5001, 5003, 5005]);
  assert.deepEqual([s.next, s.job.step], ['wait', '실행 환경 설치 중']);
});

test('설치 — 받고(clone) · uv sync --frozen · .env 를 본보기에서 만들고 확장 주소를 더한다. Azure 값이 없으면 서버는 켜지 않고 그렇게 알린다', async (t) => {
  const { dir, runtime } = box(t);
  const git = [], uv = [], launched = [];
  const p = ports();
  const job = await runJob('install', { dir, runtime, git: fakeGit(git), proc: fakeUv(dir, uv), uv: () => 'uv.exe', probe: p.probe, launch: p.launch(launched), origins: [ORIGIN], ...quick });
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(git, [`clone --quiet --branch main ${spec.repo} ${dir}`]);
  assert.deepEqual(uv, ['uv.exe sync --frozen']);
  const env = fs.readFileSync(path.join(dir, '.env'), 'utf8');
  assert.match(env, new RegExp(`\\r\\nMCP_ALLOWED_ORIGINS=${ORIGIN}\\r\\n$`));
  assert.deepEqual(launched, [], '값이 없으면 켜지 않는다');
  assert.match(job.lines.at(-1), /AZURE_CLIENT_ID · AZURE_CLIENT_SECRET · AZURE_TENANT_ID 값을 적은 뒤/);
  assert.equal((await status({ dir, runtime, git: fakeGit([]), probe: p.probe, origins: [ORIGIN] })).next, 'env');
  assert.equal(currentJob(runtime).state, 'done', '끝난 작업이 표시에 남는다');
});

test('설치 — 이미 받아 두었고 .env 가 찼으면 다시 받지 않고 꺼진 서버만 켠다', async (t) => {
  const { dir, runtime } = box(t);
  seed(dir, { venv: false, env: `${FILLED}MCP_ALLOWED_ORIGINS=${ORIGIN}\n` });
  const git = [], launched = [];
  const p = ports([5003]);
  const job = await runJob('install', { dir, runtime, git: fakeGit(git), proc: fakeUv(dir, []), uv: () => 'uv', probe: p.probe, launch: p.launch(launched), origins: [ORIGIN],
    owners: async () => { throw new Error('끄지 않는다'); }, ...quick });
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual(git, ['remote get-url origin']);
  assert.deepEqual(launched, ['outlook', 'onenote']);
  assert.match(job.lines.at(-1), /^Outlook · OneNote 서버를 켰습니다$/);
  assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8'), `${FILLED}MCP_ALLOWED_ORIGINS=${ORIGIN}\n`, '.env 는 그대로');
});

test('설치가 멈추는 곳 — 다른 저장소·git 이 아닌 폴더·로그인·uv 없음·켜지지 않는 서버', async (t) => {
  const run = async (prep, deps) => {
    const { dir, runtime } = box(t);
    prep?.(dir);
    return runJob('install', { dir, runtime, git: fakeGit([]), proc: fakeUv(dir, []), uv: () => 'uv', probe: async () => false, launch: () => 1, origins: [], ...quick, ...deps?.(dir) });
  };
  let job = await run((dir) => seed(dir), () => ({ git: fakeGit([], { remote: { out: 'https://github.com/other/x.git' } }) }));
  assert.match(job.error, /다른 저장소가 있습니다/);
  job = await run((dir) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'note.txt'), 'x'); });
  assert.match(job.error, /git 저장소가 아닙니다/);
  job = await run(null, () => ({ git: fakeGit([], { clone: { code: 128, err: 'fatal: could not read Username for https://github.com: terminal prompts disabled' } }) }));
  assert.match(job.error, /GitHub 로그인이 필요합니다.*git clone https:\/\/github\.com\/kimghw\/KR_MS365_mcp\.git/);
  job = await run(null, () => ({ uv: () => '' }));
  assert.match(job.error, /uv 가 없습니다/);
  job = await run(null, () => ({ proc: async () => ({ code: 2, out: '', err: 'error: failed to spawn python: os error 4551' }) }));
  assert.match(job.error, /서명된 Python 3\.12/);
  job = await run((dir) => seed(dir, { env: FILLED }));
  assert.equal(job.state, 'error');
  assert.match(job.error, /Outlook · Teams · OneNote 서버가 켜지지 않았습니다/);
});

test('업데이트 — 빨리 감기로 받고, 받은 것이 있으면 켜져 있던 서버를 다시 켠다. 명령줄이 그 서버가 아닌 포트는 끄지 않는다', async (t) => {
  const { dir, runtime } = box(t);
  seed(dir, { env: `${FILLED}MCP_ALLOWED_ORIGINS=${ORIGIN}\n` });
  const git = [], launched = [], killed = [];
  const p = ports([5001, 5003]);
  let head = 'aaaaaaa1';
  const over = {
    'rev-parse HEAD': () => ({ out: head }),
    merge: () => { head = 'bbbbbbb2'; return {}; },
    'rev-list': { out: '2' },
    'diff --name-only aaaaaaa1': { out: 'mcp_outlook/x.py' },
  };
  const job = await runJob('update', { dir, runtime, git: fakeGit(git, over), proc: fakeUv(dir, []), uv: () => 'uv', probe: p.probe, launch: p.launch(launched), origins: [ORIGIN],
    owners: async (list) => { assert.deepEqual(list, [5001, 5003]); return [{ port: 5001, pid: 11, cmd: '"C:\\Py\\python.exe" mcp_outlook/mcp_server/server_stream.py' }, { port: 5003, pid: 22, cmd: 'node other-app.js' }]; },
    kill: async (pid) => { killed.push(pid); p.on.delete(5001); }, ...quick });
  assert.equal(job.state, 'done', job.error);
  assert.ok(git.includes('merge --ff-only --autostash --quiet @{u}'), '빨리 감기로만 받는다');
  assert.deepEqual(killed, [11], '그 서버의 스크립트를 돌리는 프로세스만 끈다');
  assert.deepEqual(launched, ['outlook', 'onenote'], 'Teams 포트는 다른 프로그램이라 그대로 둔다');
  assert.ok(job.lines.includes('새 커밋 2개를 받았습니다(aaaaaaa → bbbbbbb)'));
  assert.ok(job.lines.some((l) => /Teams 포트\(5003\)를 쓰는 프로그램을 알아보지 못해 그대로 두었습니다/.test(l)));
  assert.equal(job.lines.at(-1), 'Outlook · OneNote 서버를 다시 켰습니다');
  assert.ok(ownsScript('python.exe mcp_teams\\mcp_server\\server_stream.py', 'mcp_teams/mcp_server/server_stream.py'));

  // 받은 것이 없으면 켜진 서버는 그대로 둔다.
  const git2 = [], launched2 = [];
  const q = ports([5001, 5003, 5005]);
  const same = await runJob('update', { dir, runtime, git: fakeGit(git2, { 'rev-parse HEAD': { out: 'aaaaaaa1' } }), proc: fakeUv(dir, []), uv: () => 'uv', probe: q.probe, launch: q.launch(launched2), origins: [ORIGIN],
    owners: async () => { throw new Error('끄지 않는다'); }, ...quick });
  assert.equal(same.state, 'done', same.error);
  assert.deepEqual(launched2, []);
  assert.deepEqual(same.lines.slice(-1), ['서버가 이미 켜져 있습니다']);
  assert.ok(same.lines.includes('이미 최신입니다'));

  const none = box(t);
  assert.match((await runJob('update', { dir: none.dir, runtime: none.runtime, git: fakeGit([]), ...quick })).error, /아직 설치하지 않았습니다/);
});

test('서버 시작 — 받지도 설치하지도 않고 꺼진 것만 켠다. .env 에 값이 없으면 실패로 알린다', async (t) => {
  const { dir, runtime } = box(t);
  seed(dir, { env: FILLED });
  const git = [], uv = [], launched = [];
  const p = ports([5005]);
  const job = await runJob('start', { dir, runtime, git: fakeGit(git), proc: fakeUv(dir, uv), uv: () => 'uv', probe: p.probe, launch: p.launch(launched), origins: [ORIGIN], ...quick });
  assert.equal(job.state, 'done', job.error);
  assert.deepEqual([git, uv], [[], []]);
  assert.deepEqual(launched, ['outlook', 'teams']);
  assert.equal(fs.readFileSync(path.join(dir, '.env'), 'utf8'), FILLED, '서버 시작은 .env 를 고치지 않는다');

  fs.writeFileSync(path.join(dir, '.env'), 'AZURE_CLIENT_ID=a\n');
  const bad = await runJob('start', { dir, runtime, probe: p.probe, launch: p.launch(launched), origins: [], ...quick });
  assert.match(bad.error, /\.env 에 AZURE_CLIENT_SECRET · AZURE_TENANT_ID 값을 적은 뒤/);
  const empty = box(t);
  assert.match((await runJob('start', { dir: empty.dir, runtime: empty.runtime, ...quick })).error, /먼저 설치를 누르세요/);
});

test('다리 — 작업을 떼어 띄우고 곧바로 답한다. 도는 중이면 busy, 실행기가 사라진 작업은 멈춘 것으로 적는다', (t) => {
  const { runtime } = box(t);
  const ran = [];
  const r = launchJob('install', { runtime, runner: (kind, id) => { ran.push([kind, id]); return process.pid; } });
  assert.equal(r.ok, true);
  assert.deepEqual(ran, [['install', r.id]]);
  assert.deepEqual([currentJob(runtime).state, currentJob(runtime).kind], ['running', 'install']);
  assert.deepEqual(launchJob('start', { runtime, runner: () => { throw new Error('띄우지 않는다'); } }), { ok: false, kind: 'busy', error: '앞선 작업이 돌고 있습니다.' });
  const lost = currentJob(runtime, { isAlive: () => false });
  assert.deepEqual([lost.state, lost.error], ['error', '작업이 끝을 알리지 않고 멈췄습니다 — 다시 누르세요.']);
  assert.equal(launchJob('start', { runtime, runner: () => process.pid }).ok, true, '멈춘 뒤에는 다시 누를 수 있다');
  assert.equal(launchJob('rm -rf', { runtime }).ok, false);
  assert.match(launchJob('update', { runtime: path.join(runtime, 'x'), runner: () => { throw new Error('ENOENT'); } }).error, /실행기를 띄우지 못했습니다/);
});

test('다리의 세 작업 — mcpStatus 는 남기지 않고, mcpInstall(update)·mcpStart 는 무엇을 할지만 골라 남긴다', async () => {
  const logged = [], kinds = [];
  const deps = { log: (e) => logged.push(e), mcp: { status: async () => ({ ok: true, next: 'ready' }), launch: (kind) => { kinds.push(kind); return kind === 'start' ? { ok: false, kind: 'busy', error: '앞선 작업이 돌고 있습니다.' } : { ok: true, id: 'j', kind }; } } };
  assert.deepEqual(await handle({ task: 'mcpStatus' }, deps), { ok: true, next: 'ready' });
  assert.deepEqual(logged, []);
  assert.equal((await handle({ task: 'mcpInstall', repo: 'https://evil.example/x.git', dir: 'C:\\' }, deps)).ok, true);
  assert.equal((await handle({ task: 'mcpInstall', update: true }, deps)).kind, 'update');
  assert.equal((await handle({ task: 'mcpInstall', update: 'yes' }, deps)).kind, 'install', 'update 는 true 일 때만');
  assert.equal((await handle({ task: 'mcpStart' }, deps)).kind, 'busy');
  assert.deepEqual(kinds, ['install', 'update', 'install', 'start'], '확장이 넘긴 주소·폴더는 쓰지 않는다');
  assert.deepEqual(logged.map((e) => [e.task, e.kind, e.ok]), [['mcpInstall', 'install', true], ['mcpInstall', 'update', true], ['mcpInstall', 'install', true], ['mcpStart', 'start', false]]);
});

test('카드의 글 — 형편마다 배지·한 줄·단추', () => {
  const base = { ok: true, repo: spec.repo, dir: 'C:\\x\\KR_MS365_mcp', cloned: true, venv: true, head: { hash: 'abc1234', subject: '제목' }, job: null,
    env: { file: 'C:\\x\\KR_MS365_mcp\\.env', exists: true, missing: [], linked: true },
    servers: [{ label: 'Outlook', up: true }, { label: 'Teams', up: true }, { label: 'OneNote', up: true }] };
  const pick = (v) => [v.badge, v.tone, v.install, v.update, v.start, v.busy];
  assert.deepEqual(pick(mcpServerView(null)), ['확인 전', '', '', false, false, false]);
  assert.deepEqual(pick(mcpServerView({ ...base, next: 'ready' })), ['실행 중 · abc1234', 'on', '', true, false, false]);
  assert.deepEqual(pick(mcpServerView({ ...base, cloned: false, venv: false, head: null, next: 'install' })), ['설치 안 됨', 'off', '설치', false, false, false]);
  assert.deepEqual(pick(mcpServerView({ ...base, venv: false, next: 'install' })), ['받아 둠 · 실행 환경 없음', 'off', '설치', false, false, false]);
  const env = mcpServerView({ ...base, next: 'env', env: { ...base.env, missing: ['AZURE_CLIENT_ID', 'AZURE_TENANT_ID'] } });
  assert.deepEqual(pick(env), ['설치됨 · .env 값 필요', 'off', '', true, true, false]);
  assert.equal(env.note, 'C:\\x\\KR_MS365_mcp\\.env 에 AZURE_CLIENT_ID · AZURE_TENANT_ID 값을 적은 뒤 ‘서버 시작’을 누르세요.');
  assert.deepEqual(pick(mcpServerView({ ...base, next: 'link' })), ['설치됨 · 확장 주소 미등록', 'off', '확장 연결', true, false, false]);
  const some = { ...base, next: 'start', servers: [{ label: 'Outlook', up: true }, { label: 'Teams', up: false }, { label: 'OneNote', up: false }] };
  assert.deepEqual(pick(mcpServerView(some)), ['일부 꺼짐 — Teams · OneNote', 'off', '', true, true, false]);
  assert.equal(mcpServerView({ ...some, servers: some.servers.map((x) => ({ ...x, up: false })) }).badge, '꺼짐 — Outlook · Teams · OneNote');
  assert.equal(mcpServerView({ ...base, next: 'other' }).badge, '다른 저장소가 있음');

  const running = mcpServerView({ ...base, next: 'wait', job: { kind: 'install', state: 'running', step: '실행 환경 설치 중', lines: ['저장소를 받았습니다'] } });
  assert.deepEqual(pick(running), ['설치 중 — 실행 환경 설치 중', 'checking', '', false, false, true]);
  assert.equal(running.note, '저장소를 받았습니다');
  const now = 1_000_000_000;
  const failed = mcpServerView({ ...base, next: 'start', servers: some.servers, job: { kind: 'update', state: 'error', error: 'GitHub 에 닿지 못했습니다(네트워크).', endedAt: now - 60_000, lines: [] } }, { now });
  assert.deepEqual([failed.note, failed.bad], ['업데이트 실패 — GitHub 에 닿지 못했습니다(네트워크).', true]);
  const done = { kind: 'start', state: 'done', endedAt: now - 60_000, lines: ['Outlook 서버를 켰습니다'] };
  assert.equal(mcpServerView({ ...base, next: 'ready', job: done }, { now }).note, 'Outlook 서버를 켰습니다');
  assert.equal(mcpServerView({ ...base, next: 'ready', job: { ...done, endedAt: now - 3_600_000 } }, { now }).note, '', '오래된 결과는 남기지 않는다');

  assert.equal(mcpServerView({ ok: false, bridge: false, error: 'Specified native messaging host not found.' }).badge, '브릿지 없음');
  assert.equal(mcpServerView({ ok: false, old: true }).badge, '브릿지가 옛 판');
  assert.deepEqual(pick(mcpServerView({ ok: false, error: '깃 정보를 읽지 못했습니다.' })), ['확인 실패', 'off', '', false, false, false]);
});

test('다리에 묻기 — 다리가 없거나 이 기능을 모르면 던지지 않고 그렇게 답한다. 깃 정보는 확장 꾸러미에서도 읽는다', async () => {
  const sent = [];
  const api = (reply) => ({ runtime: { sendNativeMessage: async (host, msg) => { sent.push([host, msg]); return reply(); }, getURL: (p) => `chrome-extension://x/${p}` } });
  assert.deepEqual(await askMcpServer('mcpInstall', { update: true }, { api: api(() => ({ ok: true, id: 'j', kind: 'update' })) }), { ok: true, id: 'j', kind: 'update' });
  assert.deepEqual(sent, [['com.krs.meetingroom', { update: true, task: 'mcpInstall' }]]);
  assert.equal((await askMcpServer('mcpStatus', {}, { api: api(() => { throw new Error('Specified native messaging host not found.'); }) })).bridge, false);
  assert.equal((await askMcpServer('mcpStatus', {}, { api: api(() => ({ ok: false, error: '알 수 없는 작업: mcpStatus' })) })).old, true);
  assert.equal((await askMcpServer('mcpStatus', {}, { api: {} })).bridge, false);
  const fetched = [];
  const got = await mcpServerSpec({ api: api(() => ({})), fetchFn: async (url) => { fetched.push(url); return { json: async () => spec }; } });
  assert.deepEqual([got.repo, fetched], [spec.repo, ['chrome-extension://x/native/mcp-server.json']]);
  assert.equal(await mcpServerSpec({ api: {}, fetchFn: async () => { throw new Error('x'); } }), null);
});

test('설치기와 깃 제외 — install.ps1 은 -WithMcp 일 때만 받고, 그 PC 의 작업 표시·받는 곳은 올리지 않는다', () => {
  const ps = fs.readFileSync(new URL('../native/install.ps1', import.meta.url), 'utf8');
  assert.match(ps, /\[switch\]\$WithMcp/);
  assert.match(ps, /if \(\$WithMcp\) \{[\s\S]*mcpserver\.mjs'\) install/);
  const ignore = fs.readFileSync(new URL('../.gitignore', import.meta.url), 'utf8').split(/\r?\n/);
  for (const line of ['native/mcp-runtime/', 'native/mcp-server.local.json']) assert.ok(ignore.includes(line), line);
  assert.ok(!ignore.includes('native/mcp-server.json'), '깃 정보의 정본은 올린다');
});
