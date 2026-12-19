// 메일 탭(mailtrack/)의 일반 메일 — 받을 것 제안(mailAsk)·회신 확인(mailReceipt)을 로컬 Claude CLI 로만 묻는다(자문 서류 확인 src/consultreceipt.js 와 같은 길).
// 2026-12-17 사용자 지정: "메일을 선택하고 메일을 읽고 받아야 하는 파일과 내용과 어떤 내용을 수신시 … 수신내용을 확인해야 하는 UI가 없는거 같아".
// 보낸 메일·회신의 원문은 mailtrack/asks.js 가 이 PC 에서 인용을 떼고 주소·긴 숫자를 가려 앞부분만 넘긴다. API 키 길은 쓰지 않는다(회신 본문이 가므로 — fable·astra 와 정함).
// 다리(native/host.mjs)는 두 작업을 도구 없는 단일 호출로 부르고 입력·결과 원문을 호출 기록에 남기지 않는다(PRIVATE_TASKS). sidepanel.js 가 메일 탭에 꽂는다.
import { askClaude } from './llm.js';

/** 보낸 메일(제목·본문·첨부 이름 — JSON 글) → { asks: [{ kind, label, check }] }. CLI 가 아니거나 답이 없으면 던진다. */
export async function askMailAsks(input) {
  const result = await askClaude('mailAsk', input, { useNative: true });
  if (!result.data || result.via !== 'cli') throw new Error('Claude CLI의 받을 것 제안을 읽지 못했습니다.');
  return result.data;
}

/**
 * 새로 이어진 회신 한 통(바란 것·요청·회신의 제목·본문·첨부 이름 — JSON 글, mailtrack/judge.js judgeInput) → { decision, reason, covers }.
 * 2026-12-18 사용자 지정: "확인 필요는 수신하면 열어서 사용자의 필요 요구사항을 만족했는지 확인 하고 LLM이 결정하도록 해줘". 자문 회신도 이 길이다(본문이 가므로 CLI 만).
 * 칸 하나라도 틀리면 던진다 — 메일 탭은 확인 필요로 남기고 까닭을 보인다.
 */
export async function askMailReply(input) {
  const result = await askClaude('mailReply', input, { useNative: true });
  if (!result.data || result.via !== 'cli' || result.notes.length) throw new Error('Claude CLI의 회신 판정을 읽지 못했습니다.');
  return result.data;
}

/** 받을 곳 한 곳의 회신(요청 목록·본문·첨부 단서 — JSON 글) → { checks: [{ slot, state, source }] }. 칸 하나라도 틀리면 던진다(자문 서류 확인과 같다). */
export async function askMailReceipt(input) {
  const result = await askClaude('mailReceipt', input, { useNative: true });
  if (!result.data || result.via !== 'cli' || result.notes.length) throw new Error('Claude CLI의 회신 확인 결과를 읽지 못했습니다.');
  return result.data;
}
