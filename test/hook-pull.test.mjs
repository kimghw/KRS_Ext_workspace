// 프로젝트 후크 .claude/hooks/pull.mjs — 세션을 열 때·말을 보낼 때 GitHub 의 새 커밋을 받아 오는 것(자동 동기화, 2026-12-23).
// 임시 폴더에 원격(bare)·여기(here)·다른 PC(other)를 만들어 실제 git 으로 돌려 본다. 이 저장소는 건드리지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('../.claude/hooks/pull.mjs', import.meta.url));

function world(t) {
  const root = mkdtempSync(join(tmpdir(), 'krs-hook-pull-'));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trimEnd();
  const origin = join(root, 'origin.git'), here = join(root, 'here'), other = join(root, 'other');
  git(root, 'init', '--quiet', '--bare', '--initial-branch=main', origin);
  for (const dir of [here, other]) {
    git(root, 'clone', '--quiet', origin, dir);
    for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.invalid'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(dir, 'config', k, v);
  }
  const commit = (dir, file, text, msg) => { writeFileSync(join(dir, file), text); git(dir, 'add', file); git(dir, 'commit', '--quiet', '-m', msg); };
  commit(here, 'a.txt', 'one\n', '처음');
  git(here, 'push', '--quiet', '-u', 'origin', 'main');
  git(other, 'pull', '--quiet', 'origin', 'main');
  /** 다른 PC 가 커밋해 올린다. */
  const remote = (file, text, msg) => { commit(other, file, text, msg); git(other, 'push', '--quiet', 'origin', 'HEAD:main'); };
  const run = (event = 'SessionStart') => {
    const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ hook_event_name: event }), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: here } });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout) : null;
  };
  const counts = () => git(here, 'rev-list', '--left-right', '--count', 'HEAD...origin/main').split(/\s+/).map(Number);   // [여기에만, 원격에만]
  return { git, here, origin, commit, remote, run, counts };
}

test('받을 것이 없으면 아무 말도 하지 않는다', (t) => {
  const w = world(t);
  assert.equal(w.run(), null);
});

test('새 커밋을 빨리 감기로 받고 Claude 와 사람에게 알린다', (t) => {
  const w = world(t);
  w.remote('b.txt', 'two\n', '다른 PC 의 커밋');
  const out = w.run('UserPromptSubmit');
  assert.deepEqual(w.counts(), [0, 0]);
  assert.ok(existsSync(join(w.here, 'b.txt')));
  assert.match(out.systemMessage, /새 커밋 1개를 받았습니다/);
  assert.match(out.systemMessage, /다른 PC 의 커밋/);
  assert.deepEqual(out.hookSpecificOutput, { hookEventName: 'UserPromptSubmit', additionalContext: out.systemMessage });
});

test('고치던 파일이 받을 커밋과 겹치지 않으면 그대로 두고 받는다', (t) => {
  const w = world(t);
  writeFileSync(join(w.here, 'a.txt'), 'one\n고치는 중\n');
  w.remote('b.txt', 'two\n', '겹치지 않는 커밋');
  assert.match(w.run().systemMessage, /받았습니다/);
  assert.deepEqual(w.counts(), [0, 0]);
  assert.equal(readFileSync(join(w.here, 'a.txt'), 'utf8'), 'one\n고치는 중\n');
});

test('고치던 파일과 겹치면 덮어쓰지 않고 받지 못했다고 알린다', (t) => {
  const w = world(t);
  writeFileSync(join(w.here, 'a.txt'), 'one\n고치는 중\n');
  w.remote('a.txt', 'one\n다른 PC\n', '겹치는 커밋');
  const out = w.run();
  assert.match(out.systemMessage, /자동으로 받지 못했습니다 — 고치고 있는 파일과 겹칩니다/);
  assert.match(out.hookSpecificOutput.additionalContext, /git fetch 뒤 rebase/);
  assert.deepEqual(w.counts(), [0, 1]);
  assert.equal(readFileSync(join(w.here, 'a.txt'), 'utf8'), 'one\n고치는 중\n');
});

test('여기에만 있는 커밋은 받은 커밋 위에 다시 얹는다(올리지는 않는다)', (t) => {
  const w = world(t);
  w.commit(w.here, 'c.txt', 'mine\n', '여기 커밋');
  w.remote('b.txt', 'two\n', '다른 PC 의 커밋');
  assert.match(w.run().systemMessage, /다시 얹었습니다/);
  assert.deepEqual(w.counts(), [1, 0]);
  assert.equal(w.git(w.here, 'log', '-1', '--format=%s'), '여기 커밋');
});

test('여기 커밋과 충돌하면 rebase 를 되돌리고 Claude 에게 넘긴다', (t) => {
  const w = world(t);
  w.commit(w.here, 'a.txt', 'one\n여기\n', '여기 커밋');
  const before = w.git(w.here, 'rev-parse', 'HEAD');
  w.remote('a.txt', 'one\n다른 PC\n', '충돌하는 커밋');
  assert.match(w.run().systemMessage, /충돌해 자동으로 받지 못했습니다/);
  assert.equal(w.git(w.here, 'rev-parse', 'HEAD'), before);
  assert.equal(w.git(w.here, 'status', '--porcelain'), '');
  assert.ok(!existsSync(join(w.here, '.git', 'rebase-merge')) && !existsSync(join(w.here, '.git', 'rebase-apply')));
});

test('여기 커밋도 있고 고치던 것도 있으면 건드리지 않는다', (t) => {
  const w = world(t);
  w.commit(w.here, 'c.txt', 'mine\n', '여기 커밋');
  writeFileSync(join(w.here, 'c.txt'), 'mine\n고치는 중\n');
  w.remote('b.txt', 'two\n', '다른 PC 의 커밋');
  assert.match(w.run().systemMessage, /자동으로 받지 않았습니다/);
  assert.deepEqual(w.counts(), [1, 1]);
  assert.equal(readFileSync(join(w.here, 'c.txt'), 'utf8'), 'mine\n고치는 중\n');
});

test('GitHub 에 닿지 않으면 조용히 넘어간다', (t) => {
  const w = world(t);
  w.remote('b.txt', 'two\n', '다른 PC 의 커밋');
  rmSync(w.origin, { recursive: true, force: true });
  assert.equal(w.run(), null);
  assert.ok(!existsSync(join(w.here, 'b.txt')));
});

test('병합·rebase 를 풀고 있는 중이면 건드리지 않는다', (t) => {
  const w = world(t);
  w.remote('b.txt', 'two\n', '다른 PC 의 커밋');
  writeFileSync(join(w.here, '.git', 'MERGE_HEAD'), `${w.git(w.here, 'rev-parse', 'HEAD')}\n`);
  assert.equal(w.run(), null);
  assert.ok(!existsSync(join(w.here, 'b.txt')));
});
