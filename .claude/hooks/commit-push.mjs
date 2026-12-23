// Stop 후크 — Claude 가 작업을 마칠 때 커밋되지 않은 변경이나 푸시하지 않은 커밋이 남았으면 끝내지 않고 커밋·푸시하게 한다
// (2026-12-23 사용자 지정: "claude.md 이 프로젝트 후크로 github 커밋하고 푸쉬하도록 해줘").
// 후크가 직접 커밋하지 않는 까닭: 이 저장소의 커밋 메시지는 무엇을 왜 바꿨는지와 사용자 인용을 적는다 — 그것은 Claude 가 쓴다. 여기는 남은 것이 있는지만 본다.
// 한 번 돌려보낸 뒤(stop_hook_active)에는 다시 막지 않는다 — 검사가 빨개 일부러 남긴 변경 때문에 끝없이 돌지 않게.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

let input = {};
try { input = JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { /* 입력이 없어도 본다 */ }
if (input.stop_hook_active) process.exit(0);

const cwd = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd();

let dirty = '', ahead = 0;
try { dirty = git('-c', 'core.quotepath=false', 'status', '--porcelain'); } catch { process.exit(0); }   // 깃 저장소가 아니면 아무것도 하지 않는다
try { ahead = Number(git('rev-list', '--count', '@{u}..HEAD')) || 0; } catch { /* 올림 가지가 없으면 0 */ }
if (!dirty && !ahead) process.exit(0);

const files = dirty ? dirty.split('\n') : [];
const shown = files.slice(0, 20).join('\n') + (files.length > 20 ? `\n… 외 ${files.length - 20}개` : '');
const reason = [
  '끝내기 전에 GitHub 에 커밋·푸시하세요(프로젝트 후크 — CLAUDE.md 「커밋·푸시」).',
  files.length ? `커밋되지 않은 변경 ${files.length}개:\n${shown}` : '',
  ahead ? `푸시하지 않은 커밋 ${ahead}개.` : '',
  '차례: 고친 것에 맞는 검사를 돌린다 → git add 로 파일을 골라 담는다(비밀·.env·토큰은 담지 않는다) → 이 저장소 꼴의 메시지로 커밋(무엇을 왜 — 사용자 인용 포함) → git push origin.',
  '푸시가 거절되면 git fetch 뒤 rebase(충돌이면 병합해 풀고) 하고 다시 푸시합니다. 강제 푸시는 하지 않습니다.',
  '검사가 빨갛거나 이 세션이 고치지 않은 반쯤 된 변경은 커밋하지 말고 남긴 뒤, 무엇을 왜 남겼는지 사용자에게 알리세요.',
].filter(Boolean).join('\n');
process.stdout.write(JSON.stringify({ decision: 'block', reason }));
