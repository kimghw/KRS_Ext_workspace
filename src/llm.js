// 질의 해석과 실패 원인 분석을 어디에 맡길지 고른다.
//
//   1) 로컬 Claude Code CLI (네이티브 메시징) — API 키가 필요 없다
//   2) Anthropic API 키
//   3) 규칙 기반 해석 — 아무 설정 없이도 흔한 문장은 처리된다
//
// 명확한 항목:값 입력과 흔한 조회는 규칙으로 먼저 처리한다. 그 밖의 문장은 위 순서로 내려가고, 무엇을 썼는지 돌려준다.
//
// 첨부(출장 증빙·공문 문서)는 어느 길이든 글자를 먼저 뽑는다 — 다리는 다리에서(native/doctext.mjs), API 길은 브라우저에서(doctext/).
// 글자 층이 있는 PDF 는 글자만 보내고 파일을 붙이지 않으며, 그림·스캔본은 OCR 글자를 입력에 적고 파일도 붙인다. 어떻게 읽었는지는
// 첨부마다 한 줄씩 read 로 온다(API 길만 — 다리 길은 다리 기록에 남는다).
//
// **어느 길로 온 답이든 명세(input.yaml·공문 레시피·행위 명세 actions/spec — src/input.js 의 TASKS)의 관문을 지난 것만 돌려준다**(structure).
// 답이 명세와 다르면 그 길은 실패한 것으로 치고 다음 길로 내려간다. 여기서 나간 것은 그대로 실행자 쪽
// (findSlots, applyPatch)으로 가므로, 구조가 틀린 것이 여기를 지나면 안 된다.
//
// 회의실·차량 조회(search.room·search.car)와 근태 조각(attend)의 작업은 행위 명세(actions/spec/<갈래>/*.yaml → tools/gen-actions.mjs →
// actions/spec.js 의 tasks)가 만든다. fillAction(행위 ID) 이 행위에서 작업 이름과 입력 글의 꼴(갈래 llm.input → INPUTS)을 정해 같은 사다리를
// 탄다 — parseSmart·fillAttendSmart·ktxSmart(KTX 말로 찾기 search.ktx — 답은 조각, 2026-11-06)는 그 위에 규칙 해석(3)을 더한 것이다.

import { callClaude } from './ai.js';
import { structure, InputError, TASKS } from './input.js';
import { ACTIONS } from '../actions/spec.js';
import { parseLocal, simpleQuery } from './nlq.js';
import { parseKtxLocal, simpleKtxRequest } from './ktxnlq.js';
import { explicitAttendFields } from './quickinput.js';
import { parseAttendLocal, fixRelativeDates } from './attend.js';
import { parseSetupLocal, reasonInput, KINDS, REASON_KEYS, hasAgent } from './gongmun.js';
import { RECIPE } from './gmrecipe.js';
// 정적으로 가져온다 — 서비스 워커(background.js 의 readReceipt·keepEvidence 가 receiptSmart 를 부른다)는 import() 를 막아
// 느리게 가져오면 거기서는 늘 실패해 offscreen 길이 영영 닿지 않는다. 가져오기만으로는 chrome·document·Worker 를 만지지 않는다.
import { docText as defaultDocText } from '../doctext/index.js';

export const NATIVE_HOST = 'com.krs.meetingroom';

/**
 * 네이티브 다리에 닿는지 본다. 닿지 않으면 브라우저가 댄 까닭을 같이 돌려준다 —
 * 등록이 없는 것("not found")과 확장 ID 가 어긋난 것("forbidden")은 고치는 길이 다르다.
 * @returns {Promise<{ok: boolean, error: string}>}
 */
export async function nativeProbe() {
  try {
    const r = await chrome.runtime.sendNativeMessage(NATIVE_HOST, { task: 'ping' });
    return r?.pong ? { ok: true, error: '' } : { ok: false, error: '다리가 ping 에 답하지 않았습니다' };
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  }
}

/**
 * 다리가 native/logs 에 남긴 최근 호출 기록을 받아 온다.
 * 로그 복사는 클릭 직후 클립보드에 써야 하므로 오래 기다리지 않는다.
 * @returns {Promise<{entries: object[]|null, error?: string}>}
 */
export async function nativeLogs(limit = 30, timeoutMs = 3000) {
  let timer;
  try {
    const r = await Promise.race([
      chrome.runtime.sendNativeMessage(NATIVE_HOST, { task: 'logs', limit }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${timeoutMs / 1000}초 안에 응답 없음`)), timeoutMs);
      }),
    ]);
    if (!r?.ok || !Array.isArray(r.entries)) return { entries: null, error: r?.error || '다리가 기록을 돌려주지 않았습니다' };
    return { entries: r.entries };
  } catch (err) {
    return { entries: null, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function nativeTask(task, input, files = []) {
  const r = await chrome.runtime.sendNativeMessage(NATIVE_HOST, files.length ? { task, input, files } : { task, input });
  if (!r?.ok) throw new Error(r?.error || '로컬 Claude 호출이 실패했습니다.');
  return r;
}

/** 다리가 한 번에 보내는 조각 수의 한도 — 10MB 를 600KB 조각으로 나누면 18조각이다(native/localfile.mjs 의 FILE_MAX·FILE_CHUNK). */
const FILE_PARTS_MAX = 40;

/**
 * 이 PC 의 파일 하나를 다리로 읽어 온다 — 공문 탭 구독 칸에 요금 견적서·플랜 캡처를 **경로로** 줬을 때(2026-12-23 사용자 지정:
 * "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지"). 확장은 디스크를 읽지 못한다. 다리(native/localfile.mjs 의 fileRead)가 받는 것은
 * PDF 와 그림(png·jpg·jpeg·webp·gif), 10MB 까지다 — Windows 경로·따옴표로 싼 경로("경로로 복사")·file:/// 주소·맨 앞의 %USERPROFILE%·~ 를 받는다.
 * 다리가 보내는 메시지는 1MB 까지라 조각으로 오고, 여기서 이어 붙여 다른 첨부와 같은 꼴(dataUrl)로 돌려준다.
 * @param {string} path
 * @returns {Promise<{name: string, type: string, size: number, dataUrl: string}>} 못 읽으면 까닭(한국어)을 담아 던진다
 */
export async function readLocalFile(path) {
  const where = String(path ?? '').trim();
  if (!where) throw new Error('파일 경로가 비어 있습니다.');
  const send = async (offset) => {
    let r;
    try {
      r = await chrome.runtime.sendNativeMessage(NATIVE_HOST, offset ? { task: 'fileRead', path: where, offset } : { task: 'fileRead', path: where });
    } catch (err) {
      throw new Error(`로컬 다리에 닿을 수 없어 파일을 읽지 못했습니다(${String(err?.message || err)})`);
    }
    if (r?.ok) return r;
    // 옛 다리는 이 작업을 모른다("알 수 없는 작업: fileRead").
    if (!r?.error || /알 수 없는 작업/.test(r.error)) throw new Error('로컬 다리가 파일 읽기(fileRead)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요');
    throw new Error(r.error);
  };
  const first = await send(0);
  const { name, type, size } = first.file || {};
  if (typeof name !== 'string' || typeof type !== 'string' || !Number.isFinite(size)) throw new Error('로컬 다리가 파일 정보를 돌려주지 않았습니다.');
  // 한 번에 통째로 준 답(file.dataUrl)도 받는다.
  if (typeof first.file.dataUrl === 'string') return { name, type, size, dataUrl: first.file.dataUrl };
  const parts = [];
  for (let r = first; ; r = await send(r.next)) {
    if (typeof r.base64 !== 'string' || r.file?.size !== size) throw new Error('읽는 동안 파일이 바뀌었습니다 — 다시 시도하세요.');
    parts.push(r.base64);
    if (r.next == null) break;
    if (!Number.isInteger(r.next) || r.next <= 0 || parts.length >= FILE_PARTS_MAX) throw new Error('파일을 끝까지 읽지 못했습니다.');
  }
  // 조각은 3 바이트의 배수라 base64 를 그대로 이어 붙일 수 있다(마지막 조각만 = 로 끝난다). 크기가 다르면 읽는 사이에 파일이 바뀐 것이다.
  const base64 = parts.join('');
  const bytes = (base64.length / 4) * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
  if (bytes !== size) throw new Error('읽는 동안 파일이 바뀌었습니다 — 다시 시도하세요.');
  return { name, type, size, dataUrl: `data:${type};base64,${base64}` };
}

const joined = (...parts) => parts.flat().filter(Boolean).join(', ');

/**
 * 로컬 CLI 다리로만 도는 작업 — 웹에서 찾아 읽어야 답할 수 있는 것(구독 요금 조사 subPlans — 다리의 WEB_TASKS). API 키 길(src/ai.js)에는 웹 도구가 없어
 * 거기로 내려가면 기억으로 요금을 지어낸다. askClaude 는 이 작업을 API 로 보내지 않는다.
 */
export const CLI_ONLY = new Set(['subPlans']);

/**
 * 첨부에서 글자를 먼저 뽑는 작업 — 출장 증빙(receipt)과 공문 문서(gongmun.<갈래>). 다리(native/host.mjs 의 TEXT_FIRST)와 같은 규칙이다.
 * 글만 받는 작업(search.room·search.car·attend·diagnose·공문 설정 채팅 gongmunSetup·사유 쓰기 gongmunReason.*)은 아니다.
 * 공문 에이전트(gongmunAgent.<갈래>)는 사용자가 넣은 원래 문서를 같이 보니 문서 읽기처럼 글자를 먼저 뽑는다(2026-12-23).
 */
export const textFirst = (task) => task === 'receipt' || task.startsWith('gongmun.') || task.startsWith('gongmunAgent.');

/**
 * API 길의 글자 먼저 뽑기 — doctext/index.js 의 docText(어디서 불렸든 한 진입점: 확장 페이지면 바로, 서비스 워커면 offscreen 문서로).
 * docText 는 못 뽑으면(꾸러미 없음·뽑을 수 없는 환경) 던지지 않고 파일째 돌려주며 까닭을 read 에 적는다. 그래도 던지면 여기서 받아
 * 전처럼 파일째 읽히고 그 까닭이 read 에 남는다 — 다리(native/host.mjs 의 extractText)와 같은 문구다. 여기서는 절대 던지지 않는다.
 * @param {Function} [docText] 테스트가 끼우는 가짜 — 패널은 넘기지 않는다
 * @returns {Promise<{input: string, files: object[], read: string[], lean: boolean}>}
 */
async function extractText(input, files, docText = defaultDocText) {
  try {
    return await docText(input, files);
  } catch (e) {
    return { input, files, read: [`글자 뽑기를 건너뜀(${String(e?.message || e).slice(0, 160)}) — 파일째 보냄`], lean: false };
  }
}

/**
 * 로컬 CLI → API 키 순으로 물어, **명세를 통과한 첫 답**을 돌려준다.
 * 둘 다 안 되면 data 가 없다. 왜 내려왔는지는 fails 에 남는다 — 답이 명세와 달랐던 것도 실패다.
 * 첨부가 있는 글자 먼저 뽑기 작업(textFirst)은 API 길에서 여기서 뽑아 보낸다. CLI 길은 다리가 뽑고 read 를 다리 기록에 남기므로 돌려주지 않는다.
 *
 * @param {string} task 작업 이름 — src/input.js 의 TASKS(input.yaml·공문 레시피·행위 명세에서 만든 작업)
 * @param {{apiKey?:string, useNative?:boolean, kind?:string, files?:{name:string,type:string,dataUrl:string}[], docText?:Function}} opts
 *   kind 는 화면이 정한 종류(관문의 variants — 차량이 받지 않는 칸), files 는 첨부, docText 는 테스트가 끼우는 글자 뽑기(패널은 넘기지 않는다)
 * @returns {Promise<{data?: object, notes?: string[], via?: 'cli'|'api', costUsd?: number, read?: string[], fails: string[]}>}
 */
export async function askClaude(task, input, { apiKey, useNative, kind, files = [], docText } = {}) {
  const fails = [];
  if (useNative) {
    try {
      const r = await nativeTask(task, input, files);
      return { ...structure(task, r.data, { kind }), via: 'cli', costUsd: r.costUsd, fails };
    } catch (err) {
      fails.push(`로컬 CLI 실패(${err.message})`);
    }
  }
  if (apiKey && !CLI_ONLY.has(task)) {
    try {
      let call = { input, files, read: [], lean: false };
      if (textFirst(task) && files.length) call = await extractText(input, files, docText);
      const data = await callClaude(task, call.input, { apiKey, files: call.files });
      return { ...structure(task, data, { kind }), via: 'api', read: call.read, fails };
    } catch (err) {
      fails.push(`API 실패(${err.message})`);
    }
  }
  return { fails };
}

/**
 * 조회 조건 읽기에 줄 글 — 오늘과 찾는 대상(회의실·차량)을 머리에 적는다. 행위 명세의 갈래 llm.input: search(room·car 의 _domain.yaml).
 * @param {{today: string, kind?: 'room'|'car'}} ctx
 */
export function searchInput(text, { today, kind = 'room' } = {}) {
  const what = kind === 'car' ? '차량' : '회의실';
  return `오늘은 ${today} 입니다.\n찾는 대상: ${what}\n\n요청: ${text}`;
}

/**
 * 자연어를 조회 조건으로 바꾼다.
 *
 * 회의실과 차량은 **조건의 모양이 같다**(날짜·시간·길이). 다른 것은 말투뿐이라 무엇을 찾는지만 알려주고 같은 길을 쓴다.
 * 작업은 행위 명세가 종류마다 만든 search.room·search.car(actions/spec/<갈래>/search.yaml 의 llm.task)다 — 차량 작업은 받지 않는 조건
 * (좌석 수·지역)을 variants.car.clear 로 비우고 note 에 적는다. 규칙 해석(parseLocal)도 같은 작업의 관문을 지난다.
 *
 * @param {{apiKey?:string, today:string, useNative?:boolean, kind?:'room'|'car', preferLocal?:boolean}} opts preferLocal:false 는 기존 백엔드 순서를 명시한다.
 * @returns {Promise<{filter: object, via: 'cli'|'api'|'local', costUsd?: number, note?: string, guessed?: boolean}>}
 *   guessed 는 규칙 해석이 날짜도 시간도 못 읽어 기본값으로 돌았다는 뜻이다.
 */
export async function parseSmart(text, opts) {
  const { today } = opts;
  const kind = opts.kind === 'car' ? 'car' : 'room';
  const task = `search.${kind}`;
  const quick = parseLocal(text, today);
  if (opts.preferLocal !== false && simpleQuery(text, quick)) {
    const out = structure(task, quick, { kind });
    return { filter: out.data, via: 'local', guessed: false, note: joined(out.notes) };
  }
  const got = await askClaude(task, searchInput(text, { today, kind }), { ...opts, kind });
  if (got.data) return { filter: got.data, via: got.via, costUsd: got.costUsd, note: joined(got.fails, got.notes) };

  // 규칙 해석도 같은 관문을 지난다. 여기서도 어긋나면 더 내려갈 길이 없다 — 찾지 않고 다시 적게 한다.
  const local = quick;
  try {
    const out = structure(task, local, { kind });
    return { filter: out.data, via: 'local', guessed: !!local.guessed, note: joined(got.fails, out.notes) };
  } catch (err) {
    if (!(err instanceof InputError)) throw err;
    throw new Error(`조건을 읽지 못했습니다(${err.problems.join(', ')}). 날짜와 시간을 다르게 적어 주세요.`);
  }
}

/**
 * 출장 증빙(숙박 영수증·예약서·항공권) 한 장을 읽어 사후정산에 넣을 값을 뽑는다(input.yaml 의 receipt). 글이 아니라 파일을
 * 읽는 일이라 규칙 해석(local)은 없다 — 로컬 CLI 도 API 키도 안 되면 던진다. 묶는 것은 src/after.js 가 한다.
 * @param {{name:string,type:string,dataUrl:string}} file
 * @param {{trip:{from?:string,to?:string,location?:string}, me?:string}} ctx
 * @returns {Promise<{record: object, via: 'cli'|'api', costUsd?: number, note?: string, read: string[]}>}
 *   read 는 API 길에서 첨부를 어떻게 읽었는지(글자 층·OCR·건너뜀) 한 줄 — CLI 길은 다리 기록에 있어 빈 배열이다.
 */
export async function receiptSmart(file, ctx, opts) {
  const got = await askClaude('receipt', receiptInput(file, ctx), { ...opts, kind: 'trip', files: [file] });
  if (!got.data) throw new Error(`증빙을 읽지 못했습니다 — ${joined(got.fails) || 'Claude 연결(로컬 CLI 또는 API 키)이 필요합니다'}`);
  return { record: got.data, via: got.via, costUsd: got.costUsd, note: joined(got.notes), read: got.read || [] };
}

/** 증빙 읽기에 같이 주는 화면 글자의 한도 — 예약 확인 화면은 이보다 훨씬 짧다. 다리는 입력을 2만 자에서 자르고 OCR 글자가 그 뒤에 붙는다. */
const RECEIPT_PAGE_MAX = 12000;

/**
 * 증빙 읽기에 줄 글. text 는 웹페이지를 통째로 캡처한 증빙(예약 확인·결제 완료 화면 — 출장 카드의 웹페이지 캡처, 2026-10-08)의 화면
 * 글자다(src/pagecap.js 의 normalizeText — 머리에 [웹페이지 글자 — 제목] 주소). 그림보다 정확해 같이 준다.
 */
export function receiptInput(file, { trip = {}, me = '', text = '' } = {}) {
  const page = String(text || '').trim();
  return `출장 정보: ${trip.from || '?'} ~ ${trip.to || trip.from || '?'}${trip.location ? ` · 출장지 ${trip.location}` : ''}${me ? ` · 출장자 ${me}` : ''}\n`
    + `첨부한 문서(파일 이름: ${file.name})를 읽어 출력 키를 채웁니다. 이 문서 한 장만 봅니다.`
    + (page ? `\n이 문서는 웹페이지를 통째로 캡처한 것입니다 — 그 화면의 글자도 함께 봅니다(같은 문서입니다).\n<<<\n${page.slice(0, RECEIPT_PAGE_MAX)}\n>>>` : '');
}

/**
 * 공문(구매·교육·출장 품의·외부활동 허가 신청서)에 넣을 문서를 읽는다. 지시문은 갈래마다 다르다 — 공문 레시피의 칸마다 적힌 읽는 법으로 만든
 * 작업 gongmun.<갈래>(recipes/gongmun 의 purpose.yaml·registries/reading.yaml → src/gmrecipe.js 의 tasks). 파일(이미지·PDF) 여러 장은 한 문서의 여러 쪽으로 보고 한 번에
 * 보내며, 글을 붙여 넣었으면 글만 보낸다. 규칙 해석(local)은 없다 — 로컬 CLI 도 API 키도 안 되면 던진다.
 * 초안으로 바꾸는 것은 src/gongmun.js 의 fromRecord 다.
 * @param {{files?: {name:string,type:string,dataUrl:string}[], text?: string}} source
 * @param {{kind: 'purchase'|'edu'|'trip'|'outside', today?: string}} ctx 화면이 고른 갈래
 * @returns {Promise<{record: object, via: 'cli'|'api', costUsd?: number, note?: string, read: string[]}>}
 *   read 는 API 길에서 첨부마다 어떻게 읽었는지(글자 층·OCR·건너뜀) 한 줄씩 — CLI 길은 다리 기록에 있어 빈 배열이다.
 */
export async function gongmunSmart(source, ctx, opts) {
  const files = source?.files || [];
  const kind = KINDS[ctx?.kind] ? ctx.kind : 'purchase';
  const got = await askClaude(`gongmun.${kind}`, gongmunInput(source, { ...ctx, kind }), { ...opts, kind, files });
  if (!got.data) throw new Error(`문서를 읽지 못했습니다 — ${joined(got.fails) || 'Claude 연결(로컬 CLI 또는 API 키)이 필요합니다'}`);
  return { record: got.data, via: got.via, costUsd: got.costUsd, note: joined(got.notes), read: got.read || [] };
}

/**
 * 공문 탭의 채팅 칸 — 붙여 넣은 글(과제 목록 표·메모)에서 공문 설정 조각(과제·과제책임자(합의자)·부서장 — 참조자는 과제 YAML 의 공문.참조자라 받지 않는다)을 뽑는다
 * (공문 레시피 registries/setup.yaml 의 gongmunSetup). Claude 가 닿지 않으면 규칙 해석(src/gongmun.js 의 parseSetupLocal)으로 내려간다.
 * 얹는 것은 src/gongmun.js 의 mergeSetup 이다.
 * @param {{preset?: object, projects?: object[], current?: string}} now 지금 등록된 공문 설정과 초안에서 고른 과제
 * @returns {Promise<{patch: object, reply: string, via: 'cli'|'api'|'local', costUsd?: number, note?: string}>}
 */
export async function gongmunSetupSmart(text, now = {}, opts = {}) {
  const input = `지금 등록된 공문 설정: ${JSON.stringify({ ...(now.preset || {}), projects: now.projects || [] })}\n`
    + `지금 고른 과제: ${now.current || '없음'}\n\n새 글:\n<<<\n${String(text).slice(0, 8000)}\n>>>`;
  const got = await askClaude('gongmunSetup', input, { ...opts, kind: 'gongmun' });
  if (got.data) {
    const { reply = '', ...patch } = got.data;
    return { patch, reply, via: got.via, costUsd: got.costUsd, note: joined(got.fails, got.notes) };
  }
  const local = parseSetupLocal(text);
  const out = structure('gongmunSetup', local.patch, { kind: 'gongmun' });
  return { patch: out.data, reply: local.reply, via: 'local', note: joined(got.fails, out.notes) };
}

/** 읽기 입력의 '품의 종류' 줄 — 갈래 이름과 넣는 문서(레시피 purpose.yaml 의 reading.docs). */
const GONGMUN_DOC = Object.fromEntries(Object.values(RECIPE.purposes).map((p) => [p.id, `${p.label}(${p.reading.docs})`]));

/**
 * 문서 읽기에 줄 글. 파일 여러 장은 같은 건의 문서들이다(교육이면 교육 견적서와 교육 내용 캡처 — 2026-10-07 사용자 지정).
 * 파일과 붙여 넣은 글이 같이 있으면 둘 다 본다.
 */
export function gongmunInput({ files = [], text = '' } = {}, { kind = 'purchase', today = '' } = {}) {
  const head = `품의 종류: ${GONGMUN_DOC[kind] || GONGMUN_DOC.purchase}\n${today ? `오늘은 ${today} 입니다.\n` : ''}`;
  // 웹페이지를 통째로 캡처하면 화면 글자가 같이 온다(src/pagecap.js 의 TEXT_MAX) — 다리가 입력을 자르는 2만 자 안에 머리말과 함께 든다.
  const pasted = String(text || '').trim() ? `\n<<<\n${String(text).slice(0, 18000)}\n>>>` : '';
  if (files.length) {
    return `${head}첨부한 문서 ${files.length}장(파일 이름: ${files.map((f) => f.name).join(', ')})을 읽어 출력 키를 채웁니다.`
      + (files.length > 1 ? ' 여러 장은 같은 건의 문서들(여러 쪽, 또는 견적서와 교육 내용 등)이니 함께 보고, parts 에 파일마다 무슨 문서인지 적습니다.' : '')
      + (pasted ? `\n사용자가 붙여 넣은 글도 함께 봅니다.${pasted}` : '');
  }
  return `${head}아래는 사용자가 붙여 넣은 글입니다. 이 글을 읽어 출력 키를 채웁니다.${pasted}`;
}

/**
 * 과제 내용으로 품의 사유(구매사유·교육사유…)와 용도(교육목적…)를 쓴다(2026-10-07 사용자 지정). 지시문은 갈래마다 다르다 — 공문 레시피의
 * 칸마다 적힌 쓰는 법으로 만든 작업 gongmunReason.<갈래>(purpose.yaml 의 write·writing, registries/writing.yaml). 답의 키는 초안 칸의 key 다.
 * 쓰는 일이라 규칙 해석은 없다 — 로컬 CLI 도 API 키도 안 되면 던진다. 초안에 넣는 것은 src/gongmun.js 의 applyReason 이다.
 * ask 는 초안의 에이전트 칸에 사용자가 적은 말이다 — 있으면 그 말대로 고쳐 쓰고 reply 에 한 줄로 답한다(2026-10-08 사용자 지정).
 * @returns {Promise<{data: {reason: string, reply: string|null, [use: string]: string|null}, via: 'cli'|'api', costUsd?: number, note?: string}>}
 */
export async function gongmunReasonSmart(kind, draft, project, opts, { ask = '' } = {}) {
  if (!REASON_KEYS[kind]) throw new Error(`${KINDS[kind]?.title || kind} 에는 사유 쓰기가 없습니다`);
  const got = await askClaude(`gongmunReason.${kind}`, reasonInput(kind, draft, project, { ask }), { ...opts, kind });
  if (!got.data) throw new Error(`사유를 쓰지 못했습니다 — ${joined(got.fails) || 'Claude 연결(로컬 CLI 또는 API 키)이 필요합니다'}`);
  return { data: got.data, via: got.via, costUsd: got.costUsd, note: joined(got.notes) };
}

/**
 * 공문 탭의 에이전트(채팅 칸) — 적은 말대로 초안의 모든 칸(작성 내용·읽은 내용·품목 표)과 공문의 제목·본문을 읽고 고친다(2026-12-23 사용자 지정:
 * "채팅으로 요청하면 내용을 작성해줘야지. 채팅은 에이전트지, 공문/작성내용/읽은내용 같이 사용할 수 있게 … 쓰기읽기권한도 다 주고"). 작업은 레시피가 갈래마다 만든
 * gongmunAgent.<갈래>(registries/agent.yaml + purpose.yaml 의 칸)이고, 입력은 src/gongmun.js 의 agentInput(화면의 세 탭에 보이는 것 + 과제 + 앞서 주고받은 말)이다.
 * files 는 사용자가 넣은 원래 문서(그림·PDF) — 칸에 없는 값(단가·기간)을 찾게 같이 보낸다(글자를 먼저 뽑는다 — textFirst). 규칙 해석은 없다 — 로컬 CLI 도 API 키도 안 되면 던진다.
 * 초안에 넣는 것은 src/gongmun.js 의 applyAgent, 제목·본문·답은 패널(gongmunpanel.js runAgent)이 쓴다.
 * @param {string} input agentInput 이 만든 글
 * @param {{apiKey?: string, useNative?: boolean, files?: {name:string,type:string,dataUrl:string}[]}} opts
 * @returns {Promise<{data: {set: object[]|null, clear: string[]|null, title: string|null, body: string|null, reply: string}, via: 'cli'|'api', costUsd?: number, note?: string}>}
 */
export async function gongmunAgentSmart(kind, input, opts = {}) {
  if (!hasAgent(kind)) throw new Error(`${KINDS[kind]?.title || kind} 에는 에이전트가 없습니다`);
  const got = await askClaude(`gongmunAgent.${kind}`, input, { ...opts, kind });
  if (!got.data) throw new Error(`에이전트가 답하지 못했습니다 — ${joined(got.fails) || 'Claude 연결(로컬 CLI 또는 API 키)이 필요합니다'}`);
  return { data: got.data, via: got.via, costUsd: got.costUsd, note: joined(got.notes) };
}

/** 웹 주소(http·https)면 다듬어 돌려주고 아니면 ''. onlyHttps 면 https 만. */
function webUrl(v, { onlyHttps = false } = {}) {
  const s = String(v ?? '').trim();
  if (!s || s.length > 300 || /\s/.test(s)) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || (!onlyHttps && u.protocol === 'http:') ? s : '';
  } catch {
    return '';
  }
}

/**
 * 구독 요금 조사에 줄 글 — 오늘(지금 파는 요금을 찾게)·사용자가 적은 서비스 이름·있으면 주소 힌트. 그 밖의 것(초안·사용자 이름)은 넣지 않는다 — 웹으로 나가는 작업이다.
 * @param {{url?: string, today?: string}} [ctx] url 은 사용자가 준 요금 페이지 주소(http·https 만 힌트로 적는다)
 */
export function subPlansInput(query, { url = '', today = '' } = {}) {
  const name = String(query ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const hint = webUrl(url);
  return `${/^\d{4}-\d{2}-\d{2}$/.test(today) ? `오늘은 ${today} 입니다.\n` : ''}서비스 이름: ${name}${hint ? `\n주소 힌트: ${hint}` : ''}`;
}

/**
 * 요금표(src/gmsubscribe.js)에 없는 구독 서비스의 플랜과 요금을 웹에서 조사한다(input.yaml 의 subPlans — 2026-12-23 사용자 지정:
 * "사용자가 예로 spark 하면,, 없는 경우 에이전트가 조사해서 리스트 갖어오고 플랜도 캡쳐해서 갖어와서 첨부로 넣어줘야지").
 * **로컬 CLI 다리로만 돈다** — 다리가 이 작업에만 웹 도구(WebSearch·WebFetch)를 주고(native/host.mjs 의 WEB_TASKS), API 키 길에는 웹 도구가 없어
 * 부르지 않는다(apiKey 를 줘도 쓰지 않는다 — 기억으로 지어낸 요금이 품의에 들어가면 안 된다). 몇 분 걸린다(src/tasktune.js).
 * 던지지 않고 askClaude 와 같은 꼴로 돌려준다 — data 가 없으면 fails 에 까닭이 있다. data.plans 가 빈 목록이면 찾지 못한 것이고 까닭은 data.note 다.
 * 요금 페이지를 캡처해 첨부로 넣고 요금표에 더하는 것은 패널(gmsubbox.js)이 한다.
 * @param {string} query 사용자가 적은 서비스 이름("spark")
 * @param {{apiKey?: string, useNative?: boolean, url?: string, today?: string}} [opts] url 은 주소 힌트, today 는 YYYY-MM-DD
 * @returns {Promise<{data?: {service: string, provider: string|null, url: string|null, plans: {plan: string, price: number, currency: string, cycle: string, vat: string|null}[], note: string|null},
 *   notes?: string[], via?: 'cli', costUsd?: number, fails: string[]}>}
 */
export async function subPlansSmart(query, { useNative, url, today } = {}) {
  if (!String(query ?? '').trim()) return { fails: ['조사할 서비스 이름을 적어 주세요'] };
  if (!useNative) return { fails: ['요금 조사는 로컬 Claude CLI 연결이 있어야 합니다'] };
  const got = await askClaude('subPlans', subPlansInput(query, { url, today }), { useNative: true, kind: 'purchase' });
  if (!got.data) return { fails: got.fails };
  const notes = [...got.notes];
  const data = { ...got.data, plans: got.data.plans || [] };
  // 캡처하러 열 주소다 — https 만 남긴다.
  if (data.url && !webUrl(data.url, { onlyHttps: true })) {
    data.url = null;
    notes.push('요금 페이지 주소는 https 가 아니어서 뺐습니다');
  }
  return { ...got, data, notes };
}

/**
 * 예약 실패 원인을 설명한다. 성공 여부 판정은 재조회가 이미 했다.
 * 설명을 못 얻으면(연결 없음·답이 명세와 다름) 조용히 null 이다 — 분석 없이 넘어간다.
 * @param {object} digest 종류별 실행자가 만든 요약(대상·보낸 값·응답에서 달라진 것)
 * @returns {Promise<{result: object, via: 'cli'|'api'} | null>}
 */
export async function diagnoseSmart(digest, opts) {
  const got = await askClaude('diagnose', JSON.stringify(digest, null, 2), opts);
  return got.data ? { result: got.data, via: got.via } : null;
}

const WEEKDAYS = '일월화수목금토';

/** 입력 글의 머리 — 오늘(요일)과 석 주 치 달력. 요일 셈을 모델에게 맡기지 않는다 — 달력을 적어 주고 거기서 찾게 한다(근태 attendInput·KTX ktxInput 이 같이 쓴다). */
function calendarHead(today) {
  const [y, m, d] = today.split('-').map(Number);
  const days = Array.from({ length: 21 }, (_, i) => {
    const x = new Date(y, m - 1, d + i);
    return `${x.getMonth() + 1}/${x.getDate()}(${WEEKDAYS[x.getDay()]})`;
  }).join(' ');
  return `오늘은 ${today} (${WEEKDAYS[new Date(y, m - 1, d).getDay()]}요일) 입니다.\n`
    + `달력(오늘부터, 한 주는 월요일에 시작): ${days}\n`;
}

/** Claude 에게 줄 글. 오늘(요일 포함)·지금 폼·앞선 대화·새 말을 한데 묶는다. 첨부파일 내용은 넣지 않는다. */
export function attendInput(text, { form = {}, today, history = [] }) {
  const shown = { ...form, file: form.file ? '(첨부 있음)' : null };
  const turns = history.slice(-6).map((h) => `${h.who === 'me' ? '사용자' : '도우미'}: ${h.text}`).join('\n');
  return calendarHead(today)
    + `지금 폼: ${JSON.stringify(shown)}\n`
    + (turns ? `앞선 대화:\n${turns}\n` : '')
    + `\n새 요청: ${text}`;
}

/** "내일"·"다음 주 수요일" 같은 상대 날짜는 규칙으로 다시 셈해 Claude 의 답을 바로잡는다. */
function dated(data, text, today) {
  const { patch, fixed } = fixRelativeDates(data, text, today);
  return fixed ? { patch, note: '날짜는 달력으로 다시 셈했습니다' } : { patch };
}

/**
 * 말로 근태 폼을 채운다. 명시적인 항목:값은 즉시 검증하고, 그 밖의 문장은 CLI → API → 규칙 순으로 읽는다.
 * 돌려주는 patch 는 명세의 관문을 지난 **부분 수정**이다(말하지 않은 칸은 들어 있지 않다). 종류와 갈래의
 * 짝 같은 폼 규칙은 여기서 보지 않는다 — 부르는 쪽이 src/attend.js 의 applyPatch 로 폼에 얹으며 가린다.
 * 받을 수 없어 뺀 값이 있으면 note 에 적는다.
 *
 * @param {{apiKey?:string, today:string, useNative?:boolean, form?:object, history?:object[], preferLocal?:boolean}} opts
 * @returns {Promise<{patch: object, reply: string, via: 'cli'|'api'|'local', costUsd?: number, note?: string}>}
 */
export async function fillAttendSmart(text, opts) {
  const { today, form = {} } = opts;
  const quick = opts.preferLocal !== false && explicitAttendFields(text, form);
  if (quick) {
    const out = structure('attend', quick, { kind: 'attend' });
    if (!out.notes.length) return { patch: out.data, reply: `${Object.keys(out.data).length}칸을 채웠습니다.`, via: 'local', note: '' };
  }
  const got = await askClaude('attend', attendInput(text, opts), { ...opts, kind: 'attend' });
  if (got.data) {
    const { reply = '', ...patch } = got.data;
    const out = dated(patch, text, today);
    return { patch: out.patch, reply, via: got.via, costUsd: got.costUsd, note: joined(got.fails, got.notes, out.note) };
  }

  const local = parseAttendLocal(text, today, form);
  const out = structure('attend', local.patch, { kind: 'attend' });
  return { patch: out.data, reply: local.reply, via: 'local', note: joined(got.fails, out.notes) };
}

/* ------------------------------------------------------------ KTX 말로 찾기 */

/**
 * KTX 조회 조건 읽기에 줄 글 — 오늘(요일)·석 주 달력·지금 조회 칸·요청. 행위 명세의 갈래 llm.input: ktx(actions/spec/ktx/_domain.yaml).
 * 지금 칸을 적어 주는 것은 "2명으로"·"오후로" 처럼 한 칸만 바꾸는 말을 받으려는 것이다 — 답은 조각(partial)이라 말하지 않은 칸은 null 로 온다.
 * @param {{today: string, form?: {from?:string, to?:string, date?:string, hour?:number, adults?:number}}} ctx form 은 지금 조회 칸(ktxbox.js 의 inputNow)
 */
export function ktxInput(text, { today, form = {} } = {}) {
  const v = (x) => (x == null || x === '' ? '?' : x);
  return calendarHead(today)
    + `지금 조회 칸: 출발역 ${v(form.from)} · 도착역 ${v(form.to)} · 출발일 ${v(form.date)} · 출발 시 ${v(form.hour)} · 인원 ${v(form.adults)}\n`
    + `\n요청: ${text}`;
}

/** 읽은 조각을 사람이 확인할 한 줄 — "부산→서울 · 2026-11-07 · 9시~ · 2명". 규칙 해석은 제 summary(parseKtxLocal)를 쓴다. */
const ktxSummary = (p) => [
  p.from || p.to ? `${p.from || '…'}→${p.to || '…'}` : '', p.date || '', p.hour != null ? `${p.hour}시~` : '', p.adults != null ? `${p.adults}명` : '',
].filter(Boolean).join(' · ');

/**
 * 말로 KTX 조회 조건을 읽는다 — 흔한 조건은 즉시 읽고, 그 밖의 문장은 CLI → API → 규칙 순으로 읽는다.
 * (2026-11-06 사용자 지정: "차량 ktx 부분에도 채팅으로 조회 하는거 기능 차량이랑 동일하게 넣어줘").
 * 작업은 행위 명세가 만든 search.ktx(actions/spec/ktx/search.yaml) — 답은 **조각**(partial)이라 말한 칸만 들어 있고, 지금 칸 위에 얹는 것은 부르는 쪽(ktxbox.js ask)이다.
 * "내일"·"다음 주 수요일" 같은 상대 날짜는 규칙으로 다시 셈해 Claude 의 답을 바로잡는다(근태의 dated 와 같다).
 * 어느 길로도 읽은 칸이 하나도 없으면 던진다 — 조회할 조건이 없다(지금 칸 그대로 조회하려면 조회 단추다).
 *
 * @param {{apiKey?:string, today:string, useNative?:boolean, form?:object, preferLocal?:boolean}} opts form 은 지금 조회 칸(입력 글에 적는다)
 * @returns {Promise<{patch: object, summary: string, via: 'cli'|'api'|'local', costUsd?: number, note?: string}>}
 */
export async function ktxSmart(text, opts) {
  const { today } = opts;
  const local = parseKtxLocal(text, today);
  if (opts.preferLocal !== false && simpleKtxRequest(text, local)) {
    const out = structure('search.ktx', local.patch, { kind: 'ktx' });
    return { patch: out.data, summary: local.summary, via: 'local', note: joined(out.notes) };
  }
  const got = await askClaude('search.ktx', ktxInput(text, opts), { ...opts, kind: 'ktx' });
  const fails = [...got.fails];
  if (got.data) {
    const patch = { ...got.data };
    let fixed = '';
    if (local.relative && patch.date !== local.patch.date) { patch.date = local.patch.date; fixed = '날짜는 달력으로 다시 셈했습니다'; }
    if (Object.keys(patch).length) return { patch, summary: ktxSummary(patch), via: got.via, costUsd: got.costUsd, note: joined(fails, got.notes, fixed) };
    fails.push(`${got.via === 'cli' ? '로컬 CLI' : 'API'} 가 읽은 조건이 없음`);
  }

  // 규칙 해석도 같은 관문을 지난다.
  if (Object.keys(local.patch).length) {
    const out = structure('search.ktx', local.patch, { kind: 'ktx' });
    if (Object.keys(out.data).length) return { patch: out.data, summary: local.summary, via: 'local', note: joined(fails, out.notes) };
  }
  throw new Error(`조건을 읽지 못했습니다${fails.length ? `(${fails.join(', ')})` : ''} — 역·날짜·시각·인원 가운데 하나는 적어 주세요. 예) 내일 아침 9시 부산에서 서울 2명`);
}

/* ------------------------------------------------------------ 행위 명세(actions/)의 LLM 어댑터 */

/**
 * 갈래 llm.input → 입력 글을 짓는 법. 행위 명세의 갈래마다 _domain.yaml 의 llm.input 이 여기의 키다(생성기는 이 표를 모른다 — 없는 이름이면 fillAction 이 던진다).
 *   input(text, ctx)       Claude 에게 줄 글 — attend 는 attendInput(오늘·달력·지금 폼·앞선 대화), search 는 searchInput(오늘·찾는 대상), ktx 는 ktxInput(오늘·달력·지금 조회 칸)
 *   fix(data, text, ctx)   답을 받은 뒤의 규칙 보정 — attend 는 상대 날짜 되셈(dated, fillAttendSmart 와 같다)
 */
const INPUTS = {
  attend: {
    input: (text, { form, today, history }) => attendInput(text, { form, today, history }),
    fix: (data, text, { today }) => dated(data, text, today),
  },
  search: {
    input: (text, { today, kind }) => searchInput(text, { today, kind }),
  },
  ktx: {
    input: (text, { today, form }) => ktxInput(text, { today, form }),
  },
};

/**
 * 행위 ID → 말로 채우는 작업. 갈래 llm.mode 가 merged 면 갈래의 작업 하나(attend), per-kind 면 종류 파일이 적은 작업(search.room·search.car) —
 * 둘 다 생성기가 entry.task 에 적는다. recipe(공문 — 레시피의 작업은 gongmunSmart·gongmunReasonSmart 가 부른다)·none·llm: false 인 행위는 말로 채우지 않는다.
 * @returns {{entry: object, domain: object, task: string}}
 */
function llmTaskOf(id) {
  if (typeof id !== 'string' || !Object.hasOwn(ACTIONS.actions, id)) throw new Error(`모르는 행위 ${id}`);
  const entry = ACTIONS.actions[id];
  const domain = ACTIONS.domains[entry.domain];
  const mode = domain?.llm?.mode || 'none';
  const makes = mode === 'merged' || mode === 'per-kind';
  const task = makes && entry.llm === true ? entry.task || (mode === 'merged' ? domain.llm.task : null) : null;
  if (!task) {
    const why = mode === 'recipe' ? '공문 레시피의 작업은 gongmunSmart·gongmunReasonSmart 가 부릅니다'
      : !makes ? `갈래 ${entry.domain} 에는 LLM 작업이 없습니다(mode ${mode})`
        : 'UI 가 고른 칸으로만 짓습니다(llm: false)';
    throw new Error(`이 행위는 말로 채우지 않습니다 — ${id}: ${why}`);
  }
  if (!Object.hasOwn(TASKS, task)) throw new Error(`행위 ${id} 의 작업 ${task} 이 명세(TASKS)에 없습니다`);
  return { entry, domain, task };
}

/**
 * 행위 ID 로 말을 그 행위의 입력 칸으로 바꾼다 — 행위 명세(actions/spec)가 작업 이름과 입력 글의 꼴을 정하고, 길은 askClaude 의 사다리(로컬 CLI → API 키)다.
 * 답은 작업의 관문(초안 모드 — 틀린 칸은 비우고 note 에 적는다)을 지난 것이고, reply(답 한 줄 — 근태)는 떼어 돌려준다. 돌려준 input 은 디스패처에
 * 넣을 때 actions.build(id, { input, preset… }) 로 다시 실행 모드 검사를 지난다. 규칙 해석(3)은 여기 없다 — 둘 다 안 되면 던지지 않고 input 이 null 이다
 * (부르는 쪽이 parseSmart·fillAttendSmart 처럼 내려갈지 정한다).
 *
 * @param {string} id 행위 ID(room.search·car.search·attend.out …). 근태는 merged 라 어느 종류 ID 로 불러도 작업 attend 하나다
 * @param {string} text 사용자의 말
 * @param {{today: string, form?: object, history?: object[]}} ctx 입력 글에 드는 맥락 — today 는 늘 필요하고, form·history 는 attend
 * @param {{apiKey?: string, useNative?: boolean, docText?: Function}} opts askClaude 의 길 — kind 는 행위의 갈래로 정하므로 받지 않는다
 * @returns {Promise<{input: object|null, reply?: string, via?: 'cli'|'api', costUsd?: number, note?: string, fails: string[]}>}
 *   note 는 parseSmart 와 같이 내려온 까닭(fails)·관문의 알림·날짜 되셈을 한 줄로 합친 것이다
 */
export async function fillAction(id, text, ctx = {}, opts = {}) {
  const { entry, domain, task } = llmTaskOf(id);
  const make = INPUTS[domain.llm.input];
  if (!make) throw new Error(`행위 ${id} — 모르는 입력 꼴 ${domain.llm.input}(src/llm.js 의 INPUTS 에 없습니다)`);
  if (!ctx.today) throw new Error(`행위 ${id} — ctx.today(오늘, YYYY-MM-DD)가 필요합니다`);
  // 관문의 종류(variants — 차량의 좌석 수·지역)와 입력 글의 찾는 대상은 행위의 갈래(room·car·attend)다. 패널이 opts.kind 를 줘도 행위가 정한다.
  const kind = entry.domain;
  const got = await askClaude(task, make.input(text, { ...ctx, kind }), { ...opts, kind });
  if (!got.data) return { input: null, fails: got.fails };
  const { reply = '', ...data } = got.data;
  const out = make.fix ? make.fix(data, text, ctx) : { patch: data };
  return { input: out.patch, reply, via: got.via, costUsd: got.costUsd, note: joined(got.fails, got.notes, out.note), fails: got.fails };
}
