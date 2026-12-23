// 메일 탭 실행기 어댑터 — mail.* 가운데 live 인 것(2026-12-19 의 mail.handoff 하나)을 등록한다. 나머지 종류는 planned 라 메일 탭(mailtrack/)이 sync 를 바로 부른다.
//
//   registerMail(d, deps)   디스패처에 mail.handoff 를 등록한다. deps 의 키는 실제 함수 이름과 같고 기본값은 src 모듈의 진짜 함수다(테스트는 가짜를 넣는다)
//
//   mail.handoff   (rec, { file: { name, bytes }, onStage })  → 자문 위원들의 PDF를 담은 ZIP 을 행정 담당에게 —
//                  Teams: teamsSendFile({ email: `${to.id}@${MAIL_DOMAIN}`, html: memoHtml([title, ...lines]), file }) · 쪽지: memoSend({ to: [to.id], title, lines, file(application/zip) }).
//                  글은 src/consultsend.js 의 consultSendTitle·consultSendLines 두 함수에만 있다(기록의 칸으로 짓는다). 돌려주는 것은 { ok: true, channel, to, file, size }.
//
// 보내기만 한다 — ZIP 을 짓는 일(mailtrack/handoffpdf.js)·받는 사람 찾기·팝업은 앞에서 끝났다. ctx.file 의 이름이 기록의 file 과 다르면 보내지 않는다(지은 뒤에 바뀐 파일).
// Teams MCP 는 요청 한 번이 4MiB 를 넘지 못한다(KR_MS365_mcp — SDK 기본 상한, base64 로 부푼다) — 넘을 ZIP 은 여기서 막는다(TEAMS_FILE_MAX). 쪽지의 상한은 모른다.

import { consultSendTitle, consultSendLines } from '../../src/consultsend.js';
import { teamsSendFile } from '../../src/teams.js';
import { memoSend, memoHtml } from '../../src/memo.js';
import { MAIL_DOMAIN } from '../../src/config.js';
import { ActionError } from '../gate.js';

/** Teams MCP 로 보낼 수 있는 파일의 크기 — 요청 본문 4MiB(JSON-RPC·글·base64 의 4/3) 안에 들도록 넉넉히 뺀 값. */
export const TEAMS_FILE_MAX = 2_900_000;

const defaults = { consultSendTitle, consultSendLines, teamsSendFile, memoSend, memoHtml };

/** 디스패처에 mail.* 실행기를 등록한다. */
export function registerMail(d, deps = {}) {
  const f = { ...defaults, ...deps };
  d.register('mail.handoff', async (rec, ctx = {}) => {
    const i = rec.input;
    // 편집 기능이 생기기 전에 승인한 기록에는 제목과 본문이 모두 없다. 한쪽만 기본 문구로 바꿔 보내지 않는다.
    if (i.messageTitle != null || i.messageBody != null) {
      if (!i.messageTitle?.trim() || !i.messageBody?.trim()) {
        throw new ActionError(rec.action, ['송부 제목과 본문을 모두 입력해 주세요.']);
      }
      if (/[\r\n\u2028\u2029]/.test(i.messageTitle)) {
        throw new ActionError(rec.action, ['송부 제목은 한 줄로 입력해 주세요.']);
      }
    }
    const file = ctx.file;
    const bytes = file?.bytes instanceof Uint8Array ? file.bytes : null;
    if (!bytes?.length || file.name !== i.file) {
      throw new ActionError(rec.action, [`보낼 ZIP(${i.file})의 바이트가 ctx.file 에 없거나 이름이 다릅니다`]);
    }
    if (i.channel === 'teams' && bytes.length > TEAMS_FILE_MAX) {
      throw new ActionError(rec.action, [`ZIP 이 ${(bytes.length / 1048576).toFixed(1)}MB 라 Teams 로 보낼 수 없습니다(약 2.9MB 까지) — 쪽지로 보내거나 내려받아 직접 보내세요`]);
    }
    const onStage = typeof ctx.onStage === 'function' ? ctx.onStage : () => {};
    const title = f.consultSendTitle(i);
    const lines = f.consultSendLines(i);
    onStage(`${i.who} — ${i.channel === 'teams' ? 'Teams' : '쪽지'}로 보내는 중...`);
    if (i.channel === 'teams') await f.teamsSendFile({ email: `${i.to.id}@${MAIL_DOMAIN}`, html: f.memoHtml([title, ...lines]), file: { name: i.file, bytes } });
    else await f.memoSend({ to: [i.to.id], title, lines, file: { name: i.file, bytes, type: 'application/zip' }, onStage });
    return { ok: true, channel: i.channel, to: i.to.id, file: i.file, size: bytes.length };
  });
  return d;
}
