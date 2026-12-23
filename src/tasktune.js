// 작업(task)마다 다른 LLM 호출 한도 — 생각의 깊이(effort)·답의 한도(max_tokens)·다리가 받는 입력 글의 길이·CLI 를 기다리는 시간.
//
// 거의 모든 작업은 짧은 글을 읽어 칸 몇 개를 채운다(말로 찾기·근태 조각·증빙·공문 문서) — 그 값이 DEFAULT_TUNE 이고 지금까지 쓰던 값 그대로다.
// R&D 사업계획서에서 KR 스냅샷 YAML 을 뽑거나(rnd.extract) 변경사항으로 YAML 전문을 고치는 일(rnd.revise)은 입력이 수만 자이고 답도 YAML 전문이라
// 깊이·한도·시간을 키운다(2026-10-16 — rndgen/llm.js). 자문의견서 작성은 입력과 시간만 늘린다.
// 답이 몇 분 걸리는 작업은 API 길을 스트리밍(stream: true — SSE)으로 부른다. 조용한 연결을 사내망 프록시가 끊지 않게 하려는 것이다.
// stream 이 없는(DEFAULT_TUNE) 작업은 본문에 stream 키조차 넣지 않는다(src/ai.js).
//
// 확장의 API 길(src/ai.js)과 로컬 CLI 다리(native/host.mjs)가 같이 읽는다 — import 도 chrome·Node API 도 없다.

/** 작업마다 다른 한도 — 없는 작업은 DEFAULT_TUNE(지금 값 그대로). */
export const DEFAULT_TUNE = Object.freeze({ effort: 'low', maxTokens: 16000, inputMax: 20_000, timeoutMs: 60_000, timeoutFilesMs: 120_000 });
export const TASK_TUNE = Object.freeze({
  // 사업계획서(작은 PDF 와 글자 재료 ~10만 자) → 스냅샷 YAML 전문(15~30KB). 표를 맞춰 보며 당해 차년도·KR 행만 골라야 해 한 단계 깊게 생각한다.
  'rnd.extract': Object.freeze({ effort: 'medium', maxTokens: 32000, inputMax: 150_000, timeoutMs: 600_000, timeoutFilesMs: 600_000, stream: true }),
  // 기준 YAML 전문 + 변경 글 → 고친 YAML 전문. 합계·소계를 다시 맞춘다.
  'rnd.revise': Object.freeze({ effort: 'medium', maxTokens: 32000, inputMax: 150_000, timeoutMs: 600_000, timeoutFilesMs: 600_000, stream: true }),
  // 여러 자문 파일을 한 건으로 읽어 검토 위치와 질문 25개를 쓴다.
  consultOpinion: Object.freeze({ inputMax: 80_000, timeoutMs: 180_000, timeoutFilesMs: 180_000, stream: true }),
  consultReceipt: Object.freeze({ inputMax: 40_000, timeoutMs: 120_000 }),
  consultLocation: Object.freeze({ inputMax: 80_000, timeoutMs: 180_000, timeoutFilesMs: 180_000, stream: true }),
  consultAnswer: Object.freeze({ inputMax: 80_000, timeoutMs: 180_000, timeoutFilesMs: 180_000, stream: true }),
  // 자문 파일 하나를 Part 로 나누고 표지 글을 쓴다(2026-12-22) — 쪽마다의 머리 줄과 앞 몇 쪽의 글(src/consultsplit.js splitInput 이 이 한도 안으로 맞춘다).
  consultSplit: Object.freeze({ inputMax: 80_000, timeoutMs: 240_000, timeoutFilesMs: 240_000, stream: true }),
  // 메일 탭의 일반 메일 — 보낸 메일 한 통에서 받을 것 제안, 받을 곳 한 곳의 회신으로 받을 것 확인(mailtrack/asks.js 가 입력을 2만 자 안으로 자른다).
  mailAsk: Object.freeze({ inputMax: 20_000, timeoutMs: 90_000 }),
  mailReceipt: Object.freeze({ inputMax: 20_000, timeoutMs: 120_000 }),
  // 회신 한 통의 수락·거부(mailtrack/judge.js 가 입력을 2만 자 안으로 자른다 — 답은 판정 코드뿐이라 짧다).
  mailReply: Object.freeze({ inputMax: 20_000, timeoutMs: 90_000 }),
  // 구독 요금 조사(2026-12-23) — 로컬 CLI 다리가 웹 도구(WebSearch·WebFetch)로 공식 요금 페이지를 찾아 읽는다(native/host.mjs 의 WEB_TASKS).
  // 검색하고 페이지를 여는 차례가 여럿이라 몇 분 걸린다. 입력은 서비스 이름과 주소 힌트뿐이다(src/llm.js 의 subPlansInput).
  subPlans: Object.freeze({ effort: 'medium', inputMax: 1000, timeoutMs: 240_000, timeoutFilesMs: 240_000 }),
});

/**
 * 작업 하나의 한도 — 새 객체라 고쳐도 표는 그대로다. 'constructor' 같은 이름이 객체의 내장 속성에 걸리지 않게 hasOwn 으로 본다.
 * stream 은 TASK_TUNE 의 작업에만 있다(API 길만 본다 — CLI 다리는 쓰지 않는다).
 * @returns {{effort:string, maxTokens:number, inputMax:number, timeoutMs:number, timeoutFilesMs:number, stream?:boolean}}
 */
export function tuneOf(task) { return { ...DEFAULT_TUNE, ...(Object.hasOwn(TASK_TUNE, task) ? TASK_TUNE[task] : {}) }; }

/** 첨부 유무에 따른 CLI 시간 한도. */
export const limitOf = (tune, files = []) => (files.length ? tune.timeoutFilesMs : tune.timeoutMs);
