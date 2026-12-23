// SessionStart · UserPromptSubmit 후크 — Claude 가 일을 시작하기 전에 GitHub(origin)의 새 커밋을 받아 온다
// (2026-12-23 사용자 지정: "이 프로젝트는 상시 동기화를 자동으로 하도록 해줘"). 올리는 쪽은 Stop 후크(commit-push.mjs)다.
// 받는 법은 안전한 것만: 여기에만 있는 커밋이 없으면 빨리 감기(고치던 파일과 겹치면 git 이 스스로 거절한다 — 덮어쓰지 않는다),
// 있으면 작업 트리가 깨끗할 때만 rebase 하고 충돌이면 되돌린다. 못 받은 것은 Claude 에게 알려 병합해 풀게 한다 — 후크가 충돌을 풀지 않는다.
// 받을 것이 없거나 GitHub 에 닿지 않으면 아무 말도 하지 않는다(오프라인에서도 일은 한다).
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

/** 말을 보낼 때마다 도는 후크라 방금 받아 왔으면 GitHub 에 다시 묻지 않는다. */
const FETCH_EVERY_MS = 60_000;
const FETCH_TIMEOUT_MS = 20_000;
const SHOW_COMMITS = 5;

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { /* 입력이 없어도 본다 */ }
const event = input.hook_event_name === 'SessionStart' ? 'SessionStart' : 'UserPromptSubmit';

const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const git = (args, opts = {}) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trimEnd();
const count = (range) => { try { return Number(git(['rev-list', '--count', range])) || 0; } catch { return 0; } };

/** Claude 에게(additionalContext)와 사람에게(systemMessage) 같은 말을 남기고 끝낸다. */
function say(text) {
  process.stdout.write(JSON.stringify({ systemMessage: text, hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
  process.exit(0);
}

let gitDir, upstream;
try {
  gitDir = git(['rev-parse', '--git-dir']);
  upstream = git(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']);
} catch { process.exit(0); }   // 깃 저장소가 아니거나 올림 가지가 없으면 아무것도 하지 않는다
if (!isAbsolute(gitDir)) gitDir = join(cwd, gitDir);

// 병합·rebase 를 풀고 있는 중이면 건드리지 않는다(다른 세션이 같은 작업 트리에서 풀고 있을 수 있다).
if (['rebase-merge', 'rebase-apply', 'MERGE_HEAD', 'CHERRY_PICK_HEAD'].some((f) => existsSync(join(gitDir, f)))) process.exit(0);

let fetchedAt = 0;
try { fetchedAt = statSync(join(gitDir, 'FETCH_HEAD')).mtimeMs; } catch { /* 한 번도 받아 온 적 없음 */ }
if (event === 'SessionStart' || Date.now() - fetchedAt > FETCH_EVERY_MS) {
  try { git(['fetch', '--quiet', upstream.split('/')[0]], { timeout: FETCH_TIMEOUT_MS }); } catch { process.exit(0); }   // 닿지 않으면 조용히
}

const behind = count('HEAD..@{u}');
if (!behind) process.exit(0);
const ahead = count('@{u}..HEAD');
let list = '';
try { list = git(['log', '--format=· %h %s', `-${SHOW_COMMITS}`, 'HEAD..@{u}']); } catch { /* 목록 없이 */ }
const commits = `${list}${behind > SHOW_COMMITS ? `\n… 외 ${behind - SHOW_COMMITS}개` : ''}`;
const head = `GitHub(${upstream})의 새 커밋 ${behind}개`;
const byHand = '일을 시작하기 전에 받으세요: 커밋할 것은 커밋하고 git fetch 뒤 rebase, 충돌이면 병합해 풉니다(강제 푸시·남의 변경 덮어쓰기는 하지 않습니다 — CLAUDE.md 「커밋·푸시」).';

if (!ahead) {
  // 고치던 것이 있어도 받을 커밋과 파일이 겹치지 않으면 그대로 두고 받는다. 겹치면 git 이 아무것도 바꾸지 않고 거절한다.
  try { git(['merge', '--ff-only', '--quiet', '@{u}']); } catch (e) {
    say(`${head}를 자동으로 받지 못했습니다 — 고치고 있는 파일과 겹칩니다.\n${commits}\n${String(e.stderr || '').trim().split('\n').slice(0, 8).join('\n')}\n${byHand}`);
  }
  say(`${head}를 받았습니다(프로젝트 후크 — 자동 동기화).\n${commits}`);
}

let dirty = '';
try { dirty = git(['status', '--porcelain']); } catch { /* 모르면 깨끗하지 않은 것으로 */ dirty = '?'; }
if (dirty) say(`${head}가 있는데 여기에만 있는 커밋 ${ahead}개와 커밋하지 않은 변경이 있어 자동으로 받지 않았습니다.\n${commits}\n${byHand}`);
try { git(['rebase', '--quiet', '@{u}']); } catch {
  try { git(['rebase', '--abort']); } catch { /* 시작도 못 했으면 되돌릴 것이 없다 */ }
  say(`${head}가 여기에만 있는 커밋 ${ahead}개와 충돌해 자동으로 받지 못했습니다(rebase 는 되돌렸습니다).\n${commits}\n${byHand}`);
}
say(`${head}를 받아 여기에만 있던 커밋 ${ahead}개를 그 위에 다시 얹었습니다(프로젝트 후크 — 자동 동기화). 아직 올리지 않았습니다 — 작업을 마칠 때 푸시합니다.\n${commits}`);
