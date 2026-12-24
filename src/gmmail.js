// 공문 탭 갈래의 메일 — 지금은 자문 갈래의 자문 요청 메일 하나(2026-12-14 사용자 지정: "여기서 자문 요청 메일을 보낼 수 있도록 해줘, 준비되면 템플릿이랑,
// 고정 파일을 제공하도록 할게"). 틀 채우기·주소 읽기·보내기 전 검사와 Outlook MCP 로 보내기.
//
// 틀은 레시피(recipes/gongmun/…/purposes/<갈래>/mail.yaml → RECIPE.purposes[갈래].mail — subject·body·bodyType·cc·files·draft)이고,
// 채우는 것은 공문 틀과 같은 함수(src/gongmun.js compose)다 — {자문위원}·{자문기간}·{과제명}·{기안자} 같은 자리가 공문 본문과 같은 값이 된다.
// 고정 첨부(files)는 레시피 폴더의 files/ 안의 파일이고 생성물에는 저장소 안의 경로(path)·크기만 있다.
//
// 발송과 임시저장은 Outlook MCP(KR_MS365_mcp — 메일 탭(mailtrack/)이 읽는 것과 같은 서버, 주소는 메일 탭 설정의 mcpUrl)를 쓴다.
//   mail_send { to_recipients, cc_recipients?, subject, body, body_type, attachments?(이 PC 의 파일 경로), user_email? }
//   mail_draft 는 같은 인자에서 받는 사람도 생략할 수 있고 성공하면 draft_id, web_link 를 돌려준다.
//     → { status: 'success', to, cc, subject, attachments } · { status: 'error', error } · 로그인이 없으면 { status: 'auth_required', auth_url }
// 첨부는 바이트가 아니라 **서버가 읽을 이 PC 의 경로**로만 받는다 — 확장은 자기 파일의 디스크 경로를 모르니 로컬 다리(native/host.mjs 의 root 작업)에게
// 저장소의 위치를 물어 레시피의 path 앞에 붙인다(attachPaths). 그래서 서버는 이 PC 에서, 한 사용자 모드(mode 0)로 돌아야 한다 — 여러 사용자 모드(mode 1)는
// 사용자 files/ 밖의 경로를 막는다.
//
// import 만으로는 아무것도 부르지 않는다(chrome·fetch 는 함수 안에서만) — 행위 실행기(actions/runners/gongmun.js)와 칸(gmmailbox.js)이 쓴다.

import { RECIPE } from './gmrecipe.js';
import { casesOf, compose, consultMethods, consultPlace, consultReportTitle, consultSubject, dotDate, fillTemplate, firstTopicSummary, varsFor, won } from './gongmun.js';
import { casesFrom, consultCosts, isOpinionWebFile, mailAssignments, mailAttachmentList, replyByOf } from './consult.js';
import { WRITTEN } from './consultfee.js';
import { connect } from './teams.js';

/** 메일 탭(mailtrack/mcp/outlook.js MCP_URL_DEFAULT)과 같은 기본 주소. */
export const OUTLOOK_MCP_URL = 'http://localhost:5001/mcp';
/** Outlook MCP 의 보내는 도구(KR_MS365_mcp spec/param_spec/outlook.yaml). */
export const SEND_TOOL = 'mail_send';
export const DRAFT_TOOL = 'mail_draft';
export const MAIL_FILES_TOKEN = '{첨부파일목록}';
export const MAIL_TABLE_TOKEN = '{검토요청문건표}';
const MAIL_SUMMARY_TOKEN = '{자문주제요약}';
export const MAIL_SUBMISSION_TOKEN = '{제출안내}';
export const MAIL_RATE_TOKEN = '{서면자문료}';
export const MAIL_REPLY_BY_TOKEN = '{회신기한}';
export const MAIL_NAME_TOKEN = '{자문위원명}';
export const MAIL_TITLE_TOKEN = '{자문위원직급}';
export const MAIL_GREETING = MAIL_NAME_TOKEN + ' ' + MAIL_TITLE_TOKEN + '님';
/** 메일 탭의 장부 — 설정(mcpUrl·userEmail)을 읽기만 한다. */
export const MAILTRACK_KEY = 'mailtrackBook';
/** 로컬 다리(src/llm.js NATIVE_HOST 와 같은 이름 — 그 모듈은 import 하지 않는다). */
export const BRIDGE_HOST = 'com.krs.meetingroom';
/** 받는 사람·참조 합계 — Outlook(Graph sendMail) 한도. */
export const MAX_RECIPIENTS = 500;
/**
 * 첨부의 한도 — 파일 수(고정 첨부 + 올린 파일), 올린 파일 하나, 모든 첨부의 합. KR_MS365_mcp 의 mail_send 한도와 같다(3MB 를 넘는 파일은 서버가 업로드 세션으로 올린다 —
 * 서버가 옛 판이면 3MB 초과를 거절하고 그 까닭이 상태 줄에 선다). 합 25MB 는 Exchange Online 의 메일 한도(35MB)에서 base64 로 늘어나는 몫을 뺀 것이다.
 */
export const MAIL_FILES_MAX = 20;
export const MAIL_FILE_MAX = 25 * 1024 * 1024;
export const MAIL_TOTAL_MAX = 25 * 1024 * 1024;
const CONNECT_MS = 4000;
const SEND_MS = 90000;
/**
 * 보내기를 기다리는 시간 — 첨부가 크면 서버가 파일을 조각조각 올리느라 오래 걸린다(3MB 를 넘으면 업로드 세션). 기본 90초에 첨부 1MB 마다 20초를 더하고 10분에서 끊는다.
 * 기다리다 끊어도 서버는 계속 보내고 있을 수 있다 — 그래서 넉넉히 기다리고, 끊겼을 때는 다시 보내기 전에 보낸 편지함을 보라고 말한다(sendOutlookMail).
 */
const SEND_PER_MB_MS = 20000;
const SEND_MAX_MS = 600000;
export const sendTimeout = (bytes = 0) => Math.min(SEND_MS + Math.ceil(Math.max(Number(bytes) || 0, 0) / 1048576) * SEND_PER_MB_MS, SEND_MAX_MS);

/** 메일 틀이 있는 갈래(레시피에 mail.yaml 이 있는 목적), 레시피 차례. */
export const MAIL_KINDS = (RECIPE.order || []).filter((k) => RECIPE.purposes[k]?.mail);
/** 그 갈래의 메일 틀 — 없으면 null. */
export const mailOf = (kind, recipe = RECIPE) => recipe.purposes?.[kind]?.mail || null;

// 편집해 둔 글에는 지금은 채워진 자리도 [이름]으로 남을 수 있다. 메일 틀에 실제로 쓰인 이름만 구별한다.
function mailKeys(m) {
  const tokens = [m.subject, m.body].join('\n').matchAll(/\{([^{}:?~\s]+)(?::[^{}\s]+)?[?~]?\}/g);
  return [...new Set(Array.from(tokens, (match) => match[1]))];
}
// 외부로 보낼 메일에 쓸 수 있는 이름만 제공한다. 공문에 쓰는 계정·내부 예산·위원별 연락처 등은 포함하지 않는다.
export function mailTemplateKeys(kind, m = mailOf(kind)) {
  if (!m) return [];
  // 자문주제목록은 이전에 저장한 공통 템플릿에서도 계속 읽는다.
  const more = kind === 'consult' ? ['자문주제', '자문주제목록', '자문방식', '자문장소', '건당자문료', '과제명', '오늘'] : [];
  return [...new Set([...mailKeys(m), ...more])];
}
const MAIL_MARKS = MAIL_KINDS.flatMap((kind) => mailTemplateKeys(kind));

/** 저장하거나 다시 읽을 때, 모르는 이름·잘못된 괄호가 그대로 발송되지 않게 검사한다. */
export function mailTemplateProblem(kind, template) {
  const keys = mailTemplateKeys(kind);
  for (const [field, label, max] of [['subject', '제목', 300], ['body', '본문', 20000]]) {
    const value = template?.[field];
    const problem = (message) => ({ field, message });
    if (typeof value !== 'string' || !value.trim()) return problem(label + '을 입력해 주세요.');
    if (value.length > max) return problem(label + '은 ' + max + '자까지 입력할 수 있습니다.');
    if (field === 'subject' && /[\r\n]/.test(value)) return problem('제목은 한 줄로 입력해 주세요.');
    if (value.split(MAIL_FILES_TOKEN).length > 2) return problem('첨부파일 목록은 본문에 한 번만 넣어 주세요.');
    if (value.split(MAIL_TABLE_TOKEN).length > 2) return problem('검토요청 문건 표는 본문에 한 번만 넣어 주세요.');
    if (value.split(MAIL_SUBMISSION_TOKEN).length > 2) return problem('제출 안내는 본문에 한 번만 넣어 주세요.');
    if (value.split(MAIL_RATE_TOKEN).length > 2) return problem('서면 자문료는 본문에 한 번만 넣어 주세요.');
    if (value.split(MAIL_REPLY_BY_TOKEN).length > 2) return problem('회신 기한은 본문에 한 번만 넣어 주세요.');
    for (const token of value.match(/\{[^{}]*\}|[{}]/g) || []) {
      const match = /^\{([^{}:?~\s]+)(?::(?:은|는|이|가|을|를|과|와|으로|로)|[?~])?\}$/.exec(token);
      if (!match || !keys.includes(match[1])) return problem('자동 입력 항목을 확인해 주세요. ' + token);
      if (['자문위원명', '자문위원직급'].includes(match[1]) && token !== '{' + match[1] + '}') return problem('자동 입력 항목을 확인해 주세요. ' + token);
      if (match[1] === '첨부파일목록' && (field !== 'body' || token !== MAIL_FILES_TOKEN)) return problem('본문에 {첨부파일목록}을 넣어 주세요.');
      if (match[1] === '검토요청문건표' && (field !== 'body' || token !== MAIL_TABLE_TOKEN || !value.split(/\r?\n/).some((line) => line.trim() === token))) {
        return problem('본문에 {검토요청문건표}를 한 줄로 따로 넣어 주세요.');
      }
      if (match[1] === '제출안내' && (field !== 'body' || token !== MAIL_SUBMISSION_TOKEN)) return problem('본문에 {제출안내}를 넣어 주세요.');
      if (match[1] === '서면자문료' && (field !== 'body' || token !== MAIL_RATE_TOKEN)) return problem('본문에 {서면자문료}를 넣어 주세요.');
      if (match[1] === '회신기한' && (field !== 'body' || token !== MAIL_REPLY_BY_TOKEN)) return problem('본문에 {회신기한}을 넣어 주세요.');
      if (field === 'subject' && match[1] === '자문주제목록') return problem('제목에는 {자문주제요약}을 써 주세요. {자문주제목록}은 본문에만 넣을 수 있습니다.');
    }
  }
  return null;
}

const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;
export const isEmail = (s) => EMAIL_RE.test(String(s || '').trim());

function err(kind, message, extra = {}) {
  const e = new Error(message);
  e.kind = kind;
  return Object.assign(e, extra);
}

/** 글 안의 메일 주소 — 어디에 섞여 있어도(Outlook 주소 줄 `이름 <주소>;` · 엑셀 열 · `홍길동(부산대) a@b.ac.kr` · mailto:) 주소만 뽑는다. */
const EMAIL_FIND = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
export const emailsIn = (text) => String(text || '').match(EMAIL_FIND) || [];

/**
 * 칸에 적거나 붙여 넣은 글 → { list, bad }. 메일 목록을 복사해 붙여 넣으면 주소만 뽑아 쓴다(2026-12-14 사용자 지정: "메일 리스트는 복사해서 받는 사람에게
 * 넣으면 자동으로 들어 가게 해주고, 파싱하면 되니깐") — 이름·소속 같은 글은 버리고, 같은 주소(대소문자 무시)는 한 번, 차례는 처음 나온 대로.
 * bad 는 주소처럼 보이는데(@ 가 있는데) 주소를 뽑지 못한 조각(a@b 같은 것)뿐이다.
 */
export function addrsOf(text) {
  const list = [];
  const seen = new Set();
  for (const a of emailsIn(text)) {
    const key = a.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(a);
  }
  const bad = String(text || '').split(/[\s,;<>()"'[\]]+/).filter((s) => s.includes('@') && !emailsIn(s).length);
  return { list, bad };
}

/** 발송을 확인한 시점의 받는 주소별 의견서 목록. 병합한 건은 파일 수와 무관하게 의견서 한 부다. */
export function consultMailAssignments(to, cases, model) {
  const rows = Array.isArray(cases) ? casesOf(cases) : casesFrom(model);
  const topics = new Map();
  // 배정할 건이 있는데 맡은 건이 없는 위원은 공통 서류만 확인한다.
  if (model?.works?.length || rows.some((r) => r.report || r.topic)) {
    for (const person of model?.experts || rows) {
      for (const email of addrsOf(person.email).list) topics.set(email.toLowerCase(), []);
    }
  }
  for (const row of rows) {
    const title = consultReportTitle(row.report) || row.topic;
    if (!title && !model?.works?.length) continue;
    for (const email of addrsOf(row.email).list) {
      const key = email.toLowerCase();
      const assigned = topics.get(key) || [];
      assigned.push(title || `자문 ${assigned.length + 1}`);
      topics.set(key, assigned);
    }
  }
  // 예전 메일이나 직접 적은 주소 등 배정 정보가 없을 때만 요청한 기본 네 건을 둔다.
  return to.map((address) => ({
    address, topics: topics.get(address.toLowerCase()) ?? ['자문 1', '자문 2', '자문 3', '자문 4'],
  }));
}

/**
 * 보낸 메일의 배정(assignments — 위원 주소와 맡은 문건)이 이 카드의 것인가 — 위원이 모두 카드에 있고 맡은 문건도 같을 때만. 메일에는 카드 번호가 없어
 * 완료할 때 어느 카드의 파일을 지울지 이것으로 정한다(틀린 카드를 지우지 않게 비슷한 것은 치지 않는다).
 */
export function sameAssignments(assignments, cases, model) {
  if (!assignments?.length) return false;
  const known = new Set([...(model?.experts || []), ...casesOf(cases)].flatMap((p) => addrsOf(p.email).list.map((a) => a.toLowerCase())));
  if (assignments.some((a) => !known.has(a.address.toLowerCase()))) return false;
  const titles = (list) => JSON.stringify(list.map((s) => String(s).normalize('NFC').trim()).sort());
  const now = consultMailAssignments(assignments.map((a) => a.address), cases, model);
  return assignments.every((a, i) => titles(a.topics) === titles(now[i].topics));
}

/**
 * 보낸 메일의 배정 한 줄(위원 주소 · 맡은 문건)이 이 카드의 위원인가 — 자문 후 공문에 붙일 의견서를 찾을 때(2026-12-17). 같은 주소에 맡은 문건도 같으면 그렇다.
 * 보낸 뒤 카드에서 문건 이름을 고쳤을 수 있어 하나라도 같으면 받되, 문건이 꼭 같은 다른 카드가 있으면 그 카드의 것이다.
 * @param {object} work 이 카드 @param {object[]} others 다른 카드들
 * @returns {number} 카드의 위원 차례(0부터), 아니면 -1
 */
export function expertOf(address, topics, work, others = []) {
  const key = String(address).toLowerCase();
  const clean = (list) => list.map((s) => String(s).normalize('NFC').trim()).sort();
  const want = clean(topics);
  const look = (w) => {
    const people = w.consult?.edited ? w.consult.experts : casesOf(w.draft.cases);
    const index = people.findIndex((p) => addrsOf(p.email).list.some((a) => a.toLowerCase() === key));
    if (index < 0) return { index };
    const have = clean(consultMailAssignments([address], w.draft.cases, w.consult)[0].topics);
    return { index, same: JSON.stringify(have) === JSON.stringify(want), some: want.some((t) => have.includes(t)) };
  };
  const mine = look(work);
  if (mine.index < 0 || (!mine.same && (!mine.some || others.some((w) => look(w).same)))) return -1;
  return mine.index;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** 위원별로 따로 보낸 메일 본문의 표 머리 — 그 위원의 행만 든다. */
export const ONE_TABLE_HEADING = '검토요청 문건';

// 기존 공통 틀의 인사와 주제 목록 자리만 바꾼다. 직접 쓴 인사와 변경 안내는 유지한다.
export function consultMailTemplateBody(text) {
  return text.replace(/^(\s*)수신자[ \t]+제위(?=[ \t]*[,.]?[ \t]*(?:\r?\n|$))/, '$1' + MAIL_GREETING)
    .replace(/^[ \t]*\{자문주제목록\}[ \t]*$/gm, MAIL_TABLE_TOKEN);
}

// 이전 양식과 직접 고친 카드에는 {회신기한}이 없을 수 있다. 저장한 원문은 유지하고
// 수신자별로 렌더링할 때만 보완한다. 기간이 있는 자문이나 별도 일정은 바꾸지 않는다.
const DATE_LINE = /^[ \t]*(?:2[.)][ \t]*)?자문[ \t]*일자[ \t]*[:：][^\r\n]*$/m;
const EMPTY_PERIOD = /^([ \t]*(?:2[.)][ \t]*)?)자문[ \t]*일자[ \t]*[:：][ \t]*(?:\[자문기간\]|\{자문기간\})?[ \t]*$/m;
const DEADLINE_LINE = /^[ \t]*회신[ \t]*기한[ \t]*[:：][ \t]*\{회신기한\}[ \t]*(?:\r?\n|$)/m;
// 한 통에 함께 받는 위원의 기한이 비면 이름 옆에 남기는 빈 자리 — '2. 회신 기한: 홍길동 2027. 1. 20. · 이몽룡 [회신기한]'
const REPLY_BY_BLANK = '[회신기한]';
const LATE_LINE = /^[ \t]*(?:2[.)][ \t]*)?회신 기한: (.*\[회신기한\])/m;
const lateNames = (body) => (LATE_LINE.exec(body)?.[1] || '').split(' · ').filter(s => s.endsWith(' ' + REPLY_BY_BLANK))
  .map(s => s.slice(0, -REPLY_BY_BLANK.length).trim());
function deadlineSource(text, partial) {
  if (EMPTY_PERIOD.test(text) && (!text.includes(MAIL_REPLY_BY_TOKEN) || DEADLINE_LINE.test(text))) {
    return text.replace(DEADLINE_LINE, '').replace(EMPTY_PERIOD, '$1회신 기한: ' + MAIL_REPLY_BY_TOKEN);
  }
  if (text.includes(MAIL_REPLY_BY_TOKEN)) return text;
  // '12월 28일 오전 회신(…)'처럼 기한을 직접 적은 안내의 시각과 부연은 남긴다.
  const label = /^[ \t]*(?:2[.)][ \t]*)?(회신[ \t]*기한|자문[ \t]*일자)[ \t]*[:：][ \t]*/m.exec(text);
  if (label) {
    const at = label.index + label[0].length;
    const date = /^(?:(?:\d{4}년[ \t]*)?\d{1,2}월[ \t]*\d{1,2}일|(?:\d{4}[./-][ \t]*)?\d{1,2}[./-][ \t]*\d{1,2}\.?)/.exec(text.slice(at));
    if (date) {
      const rest = text.slice(at + date[0].length);
      const due = label[1].startsWith('회신') || /^[ \t]*(?:오전|오후)?[ \t]*(?:\d{1,2}시)?[ \t]*(?:까지)?[ \t]*회신/.test(rest);
      if (due && !/^[ \t]*(?:[~～–-]|부터)/.test(rest)) {
        if (!partial) return text.slice(0, at) + MAIL_REPLY_BY_TOKEN + rest;
        // 한 통에 기한이 없는 위원도 받으면 적어 둔 날짜가 그 위원의 날짜다. 덮어쓰지 않고 고른 기한을 아래 줄에 더한다.
        return text.slice(0, at) + text.slice(at).replace(/\r?\n|$/, eol => '\n회신 기한: ' + MAIL_REPLY_BY_TOKEN + eol);
      }
    }
  }
  if (/^[ \t]*회신[ \t]*기한[ \t]*[:：]/m.test(text)) return text;
  return text.replace(DATE_LINE, line => line + '\n회신 기한: ' + MAIL_REPLY_BY_TOKEN);
}

// 제목·본문의 공통 원문은 유지하고 수신자가 정해진 뒤에만 호칭과 회신 기한을 채운다.
export function consultMailValue(text, person, recipients = [], autoDeadline = false) {
  if (!person) text = text.replace(/\{자문위원명\}[ \t]*\{자문위원직급\}님?/g, '수신자 제위');
  let deadline = '';
  if (autoDeadline || text.includes(MAIL_REPLY_BY_TOKEN)) {
    const people = person ? [person] : recipients;
    const datesOf = list => list.map(p => (people.length > 1 ? p.name + ' ' : '') + (dotDate(p.replyBy) || REPLY_BY_BLANK)).join(' · ');
    deadline = datesOf(people.filter(p => p.replyBy));
    if (deadline && autoDeadline) {
      const source = deadlineSource(text, people.some(p => !p.replyBy));
      // 빈 자문 일자 줄이 회신 기한으로 바뀌면 기한이 없는 위원은 날짜를 하나도 받지 못한다. 그 이름에 빈 자리를 남겨 보내기 전에 막는다.
      if (EMPTY_PERIOD.test(text) && !EMPTY_PERIOD.test(source)) deadline = datesOf(people);
      text = source;
    }
    // 빈 기본 안내는 한 줄째 뺀다. 직접 쓴 문장에 자리를 끼운 경우에는 문장을 남긴다.
    if (!deadline) text = text.replace(/^[ \t]*(?:회신[ \t]*기한[ \t]*[:：][ \t]*)?\{회신기한\}[ \t]*(?:\r?\n|$)/m, '');
  }
  return text.replace(/\{자문위원명\}|\{자문위원직급\}|\{회신기한\}/g, (token) => {
    if (token === MAIL_REPLY_BY_TOKEN) return deadline || '미정';
    return token === MAIL_NAME_TOKEN ? person?.name || '자문위원' : person?.title || '위원';
  });
}

// 전체 주제에서 만든 제목만 위원별로 요약한다. 직접 입력한 제목은 공통으로 쓴다.
export function consultMailSubject(composed, person) {
  const summary = person && composed.byAssignment ? person.summary || '공통 안내' : composed.summary;
  let source = composed.subjectSource ?? composed.subject;
  if (composed.autoType && person?.cost) source = source.replace(/^\[(?:서면 )?자문 요청\]/, '[' + person.cost.type + ' 요청]');
  return consultMailValue(source.replaceAll(MAIL_SUMMARY_TOKEN, () => summary || '[자문주제요약]'), person);
}

export function consultMailOpening(text) {
  const prefix = text.match(/^\s*(?:수신자[ \t]+제위[ \t]*[,.]?|\{자문위원명\} \{자문위원직급\}님)[ \t]*(?:\r?\n(?:[ \t]*\r?\n)?|$)/)?.[0] || '';
  return { prefix, body: text.slice(prefix.length) };
}

const mailTitle = (value) => String(value || '').trim().replace(/\s*님$/, '').replace(/^[-–—]$/, '');

/**
 * 위원별로 따로 보낼 메일(2026-12-15 사용자 지정: "이거 자문위원별로 따로따로 메일 보낼 수 있게 해줘, 본문 표도 따로따로.") — 자문위원마다 한 통.
 * people 은 자문위원 명단(자문위원 탭의 experts — 그 탭을 고치기 전이면 초안의 자문 건 표, 같은 사람의 여러 줄은 하나로). to 는 그 사람의 메일 칸에서 뽑은 주소들이고
 * (없으면 빈 목록 — 보내지 못한다) table 에는 그 사람이 맡은 문건의 행 하나만 든다(mailAssignments 를 그 사람의 줄로만 — 병합 건을 파일별로 펼치는 것도 한 통으로 보낼 때와 같다).
 * key 는 주소(소문자, 여럿이면 쉼표로 이은 것), 주소가 없으면 'name:성명' — 같은 key 의 사람은 한 번.
 * @returns {{key: string, name: string, org: string, title: string, greeting: string, to: string[], replyBy: string, count:number, rate:string, summary:string, documents: string[], table: string}[]}
 */
export function consultMailPeople(people, cases, model, draft = {}, sources, costs = consultCosts(model, { ...draft, cases }, sources)) {
  const keyOf = (list) => list.map((a) => a.toLowerCase()).join(',');
  const out = [];
  const seen = new Set();
  for (const p of Array.isArray(people) ? people : []) {
    const name = String(p?.name || '').trim();
    if (!name) continue;
    const to = addrsOf(p.email).list;
    const key = to.length ? keyOf(to) : 'name:' + name;
    if (seen.has(key)) continue;
    seen.add(key);
    const same = (r) => String(r?.name || '').trim() === name && keyOf(addrsOf(r?.email).list) === keyOf(to);
    const org = String(p.org || '').trim();
    let title = mailTitle(p.title);
    if (!title && Array.isArray(cases)) {
      // 옛 카드에서 직위가 배정된 건에만 남아 있으면 같은 위원의 일치하는 직위 하나만 쓴다.
      const matches = cases.filter((r) => same(r) && (!org || !r.org || String(r.org).trim() === org));
      const titles = new Set(matches.map((r) => mailTitle(r.title)).filter(Boolean));
      if (titles.size === 1) [title] = titles;
    }
    const greeting = `${name} ${title || '위원'}님`;
    // 예전 카드에서 같은 사람의 여러 행은 같은 위원별 합계를 가리킨다. 표의 파일 수와 지급 건수는 다를 수 있다.
    const group = costs.byExpert.get(p) ?? costs.byExpert.get(costs.lines.find(line => same(line.row))?.expert) ?? { lines: [] };
    const count = group.lines.length;
    const cost = mailCost(costs, draft, group);
    const summary = firstTopicSummary(consultSubject(group.lines.map(line => line.row)));
    const own = mailAssignments(costs.cases, model, same);
    out.push({ key, name, org, title, greeting, to, replyBy: replyByOf(p.replyBy), count, rate: cost.rate, cost, summary, documents: own.flatMap((r) => r.documents), table: assignmentTable(own.map((r) => ({ ...r, name }))) });
  }
  return out;
}

/** 본문 편집 칸과 별도로 관리하는 표. 메일에서도 읽을 수 있도록 테두리와 여백은 표 자체에 둔다. */
function assignmentTable(rows) {
  if (!rows.length) return '';
  const body = rows.map(({ name, documents }) => {
    const docs = documents.map(esc).join('<br>');
    return `<tr><td align="center">${esc(name)}</td><td>${docs}</td></tr>`;
  }).join('');
  return '<table border="1" bordercolor="#b5c4d5" cellspacing="0" cellpadding="7" width="100%" style="border-collapse:collapse;max-width:680px;table-layout:fixed;overflow-wrap:anywhere;font:inherit;color:#182c43;background:#fff">'
    + `<thead><tr bgcolor="#edf3fa"><th scope="col" width="24%">자문위원</th><th scope="col">${ONE_TABLE_HEADING}</th></tr></thead>`
    + `<tbody>${body}</tbody></table>`;
}

// 이전 메일에서 복사한 목록도 현재 선택에 맞춘다. 머리말과 번호가 붙은 자동 목록만 처리한다.
const FILES_BLOCK = /^\[첨부파일 목록\](?:\r?\n\d+\) (?:[^\r\n]+ — [^\r\n]+|[^\r\n]+\.zip$)(?:\r?\n   [^\r\n]+ \d+개$)?)+/im;
export function mailBodySource(text, list) {
  if (FILES_BLOCK.test(text)) return text.replace(FILES_BLOCK, MAIL_FILES_TOKEN);
  return list ? text.replace(list, MAIL_FILES_TOKEN) : text;
}

// 템플릿의 지정 위치를 우선한다. 이미 직접 편집한 메일에도 미리보기와 발송 때 끝인사 앞에 최신 목록을 넣는다.
function withAttachments(text, list) {
  if (!text.trim()) return text;
  text = mailBodySource(text, list);
  if (text.includes(MAIL_FILES_TOKEN)) return text.replace(MAIL_FILES_TOKEN, () => list);
  if (!list) return text;
  const close = text.search(/^(?:바쁘신 중에|[^\r\n]*[ \t]드림[. ]*$)/m);
  if (close < 0) return text.trimEnd() + '\n\n' + list;
  return [text.slice(0, close).trimEnd(), list, text.slice(close)].filter(Boolean).join('\n\n');
}

const price = (n) => !n || n % 10000 ? won(n) : (n / 10000).toLocaleString('ko-KR') + '만원';

// 금액·시간·건수는 공문과 같은 산출표를 읽는다. 한 통에는 공통 단가만, 위원별로는 본인 몫만 적는다.
function mailCost(costs, draft, person) {
  const { lines, total, unit } = person || costs;
  const works = [...costs.byWork.keys()];
  const selected = person && lines.length ? lines : works.length ? costs.byWork.values() : costs.lines;
  const methods = consultMethods(Array.from(selected, line => line.terms));
  const method = methods.length > 1 ? methods.map(m => consultPlace(m, '')).join(' · ') : methods[0] || draft.method;
  const mode = consultPlace(method, draft.place) || '[자문방식장소]';
  const written = mode === WRITTEN;
  const type = written ? '서면 자문' : '자문';
  const common = unit ?? (!lines.length && written ? costs.byWork.get(works[0])?.terms.fee ?? costs.defaultUnit : null);
  const each = common == null ? '' : '1건당 ' + price(common);
  if (!person) {
    const rate = each && methods.length <= 1 ? '(' + each + ')' : '';
    return { type, method, mode, rate, line: mode + rate };
  }
  if (!lines.length || total == null || !method) return { type, method, mode, rate: '', line: mode };
  const sum = price(total);
  const rate = '(' + (written && each && lines.length > 1 ? each + ', ' : '') + lines.length + '건 : ' + sum + ')';
  if (written || !works.length) return { type, method, mode, rate, line: mode + rate };
  const details = lines.map(({ work, terms, fee }) => {
    const tag = lines.length > 1 ? '[자문' + (works.indexOf(work) + 1) + '] ' : '';
    const time = terms.method === WRITTEN ? '' : ' ' + terms.hours + '시간';
    return tag + consultPlace(terms.method, draft.place) + time + ' ' + price(fee);
  });
  const suffix = lines.length > 1 ? ' (' + lines.length + '건 합계 ' + sum + ')' : '';
  return { type, method, mode, rate, line: details.join(' · ') + suffix };
}

// 구형 양식은 방식과 비용을 두 줄에 쓰기도 했다. 정형 금액만 치환하고 별도 협의 등 자유 문구는 남긴다.
const METHOD_LINE = /^([ \t]*3[.)][ \t]*자문[ \t]*방식)(?:[ \t]*및[ \t]*비용)?([ \t]*[:：][ \t]*)([^\r\n]*)$/m;
const FEE_LINE = /^([ \t]*(?:4[.)][ \t]*)?(?:비용|자문[ \t]*(?:료|비용?))[ \t]*[:：][ \t]*)([^\r\n]*)$/m;
function fixedPrice(value) {
  return /\d[ \t]*만?[ \t]*원/.test(value) &&
    !value.replace(/서면|면담|대면|온라인|자문|시간|건인 경우|합계|총액|[\d\s,.:：()·\[\]×x*=+\/원만각건당총인]/g, '');
}

function costSource(text, cost) {
  let found = false;
  const lines = text.split(/\r?\n/).map(line => {
    const match = METHOD_LINE.exec(line);
    if (!match) return line;
    const raw = match[3].replace(MAIL_RATE_TOKEN, '').trim();
    const mode = /^(?:서면|대면|면담|온라인)(?: · (?:서면|대면|면담|온라인))*$/;
    const generated = match[3].includes(MAIL_RATE_TOKEN) &&
      (['{자문방식장소}', '[자문방식장소]'].includes(raw) || mode.test(raw.replace(/ \(.+\)$/, '')));
    if (raw !== cost.mode && !mode.test(raw) && !fixedPrice(raw) && !generated) return line;
    if (found) return null;
    found = true;
    return match[1] + ' 및 비용' + match[2] + (/^서면(?:\(|$)/.test(raw) ? '서면' : '{자문방식장소}') + MAIL_RATE_TOKEN;
  });
  return lines.map(line => {
    const match = line && FEE_LINE.exec(line);
    if (!match || !(fixedPrice(match[2]) || match[2].trim() === MAIL_RATE_TOKEN)) return line;
    if (found) return null;
    found = true;
    return match[1] + MAIL_RATE_TOKEN;
  }).filter(line => line !== null).join('\n');
}

function consultBodySource(text, table, cost) {
  if (!cost) return text;
  text = costSource(text, cost);
  // 옛 초안의 전체 주제 목록은 배정표로 대체한다. 다른 단락의 번호나 직접 작성한 설명은 그대로 둔다.
  return text.replace(/(^1[.)][ \t]*자문 주제[ \t]*\r?\n)([\s\S]*?)(?=^2[.)][ \t]*자문 일자)/m, (_, header, topics) => {
    if (!table) return header + topics.replace(/^([ \t]*)(\d+)\)[ \t]+(?:\[자문\d+\][ \t]*)?/gm, '$1[자문$2] ');
    if (text.includes(MAIL_TABLE_TOKEN)) return header + topics;
    const keep = topics.replace(/^[ \t]*(?:\d+\)|\[자문\d+(?:-\d+)?\])[ \t]+[^\r\n]*\r?\n/gm, '');
    return header + MAIL_TABLE_TOKEN + '\n' + keep;
  });
}

// 표준 안내와 공통 초안을 오갈 때 금액이 있는 줄 전체를 바꾼다. 직접 쓴 나머지 문구는 손대지 않는다.
function costLine(composed, person) {
  const cost = person?.cost || composed.cost;
  if (!cost) return null;
  const match = METHOD_LINE.exec(composed.bodySource);
  if (match && /^(?:서면|\{자문방식장소\})\{서면자문료\}$/.test(match[3])) {
    return { original: match[0], rendered: match[1] + ' 및 비용' + match[2] + cost.line };
  }
  const fee = FEE_LINE.exec(composed.bodySource);
  if (!fee || fee[2] !== MAIL_RATE_TOKEN) return null;
  return { original: fee[0], rendered: cost.rate ? fee[1] + cost.rate.slice(1, -1) : '' };
}

/** 편집할 때 호칭은 공통 원문을 유지하고, 자문료는 현재 배정 금액을 표시한다. */
export function consultMailDraftText(composed, person = null) {
  const line = costLine(composed, person);
  let text = line ? composed.bodySource.replace(line.original, () => line.rendered) : composed.bodySource;
  const cost = person?.cost || composed.cost;
  if (cost) text = text.replace(/^(유선으로 말씀드린 바와 같이 )(?:서면 )?자문을 요청드립니다\.$/m,
    '$1' + cost.type + '을 요청드립니다.');
  return text.replaceAll(MAIL_RATE_TOKEN, person ? person.rate : composed.rate);
}

/** 한 통 발송과 위원별 발송 모두 같은 원문을 사용한다. */
export function consultMailText(composed, person = null, recipients = composed.people) {
  const text = consultMailDraftText(composed, person);
  return consultMailValue(person ? consultMailTemplateBody(text) : text, person, recipients, composed.autoDeadline);
}

// 다른 문장을 편집할 때 현재 위원의 금액이 다음 위원의 초안으로 복사되지 않도록 한다.
export function consultMailEditSource(text, composed, person) {
  const line = costLine(composed, person);
  if (line?.rendered) text = text.replace(line.rendered, () => line.original);
  const rate = person ? person.rate : composed.rate;
  if (rate && composed.bodySource.includes(MAIL_RATE_TOKEN) && !text.includes(MAIL_RATE_TOKEN)) text = text.replace(rate, MAIL_RATE_TOKEN);
  return consultBodySource(text, composed.table, composed.cost);
}

export function opinionMailFiles(files) {
  const names = files.filter((f) => isOpinionWebFile(f.name)).map((f) => f.name.replace(/[\r\n]+/g, ' '));
  return names.length ? { names } : null;
}

// 바뀌기 전의 자동 문구만 교체한다. 사용자가 따로 적은 안내는 남긴다.
const OLD_SUBMISSION = /^아울러 (?:자문의견서와 함께 아래 자료를 제출|아래 자료를 함께 제출)하여 주시기 바랍니다\.\n   1\) 전문가 이력서\n   2\) 개인정보동의서\n   3\) 신분증 사본\n   4\) 통장 사본$/m;
const OLD_WEB_SUBMISSION = /^\[작성 및 회신 방법\]\n첨부한 통합 HTML 파일 하나로 자문의견서와 자문료 지급 서류를 모두 준비하실 수 있습니다\. DOCX 양식은 따로 작성하지 않으셔도 됩니다\.\n\n1\) 통합 HTML 파일을 컴퓨터에 저장[^\n]*\n2\) [^\n]*\n3\) 신분증 사본과 통장 사본[^\n]*\n4\) ‘첨부 확인 및 ZIP 저장’[^\n]*\n\n저장한 ZIP 파일 하나를 이 메일에 첨부해 회신해 주시기 바랍니다\.$/m;

function withSubmission(text, mail, web) {
  if (!text.trim() || !mail?.submission) return text;
  const name = web?.names?.length === 1 ? '‘' + web.names[0] + '’' : '통합 HTML 파일';
  const guide = mail.submission + (web ? '\n' + mail.webSubmission.replace('{웹파일명}', () => name) : '');
  text = text.replace(OLD_SUBMISSION, MAIL_SUBMISSION_TOKEN).replace(OLD_WEB_SUBMISSION, MAIL_SUBMISSION_TOKEN);
  if (text.includes(MAIL_SUBMISSION_TOKEN)) return text.replace(MAIL_SUBMISSION_TOKEN, () => guide);
  if (text.includes(mail.submission)) {
    const at = text.indexOf(mail.submission) + mail.submission.length;
    const tail = text.slice(at).replace(/^\n- 첨부된 [^\n]*통합본 사용은 선택 사항입니다\.(?=\n|$)/, '');
    return text.slice(0, at - mail.submission.length) + guide + tail;
  }
  // 이전 템플릿에 안내 자리가 없으면 통합본을 첨부할 때만 목록 앞에 추가한다.
  if (!web || text.includes('[작성 및 회신 방법]')) return text;
  const start = text.search(/^(?:\{첨부파일목록\}|\[첨부파일 목록\]|바쁘신 중에|[^\r\n]*[ \t]드림[. ]*$)/m);
  if (start < 0) return text.trimEnd() + '\n\n' + guide;
  return [text.slice(0, start).trimEnd(), guide, text.slice(start)].filter(Boolean).join('\n\n');
}

/** 수신자에게 보낼 웹 주소만 허용한다. 이 PC의 로컬 파일이나 확장 탭 주소는 전달하지 않는다. */
export function opinionWebUrl(value) {
  const raw = String(value || '').trim();
  if (!/^https:\/\/[^/\s]/i.test(raw) || /[\s\\]/.test(raw)) return '';
  try {
    const url = new URL(raw);
    if (url.username || url.password || /(^|\.)localhost\.?$|^127\.|^\[::1\]$|^0\.0\.0\.0$/i.test(url.hostname)) return '';
    return url.href;
  } catch { return ''; }
}

/**
 * 발송 미리보기와 발송 기록에 같은 본문을 쓴다. 직접 편집한 글도 일반 텍스트이므로 HTML로 해석하지 않는다.
 * heading 은 표 위의 머리 — 위원별로 따로 보내면 ONE_TABLE_HEADING(그 위원의 행만 든 표).
 */
export function mailBody(text, table, bodyType = 'text', attachmentList, web = null, heading = '자문위원별 ' + ONE_TABLE_HEADING) {
  if (attachmentList != null) text = withAttachments(text, attachmentList);
  if (web) text = withSubmission(text, mailOf('consult'), web);
  // 다른 위원에게만 배정된 문건이 있을 때는 전체 목록을 대신 표시하지 않는다.
  if (!table) text = text.replaceAll(MAIL_TABLE_TOKEN, '배정된 검토요청 문건이 없습니다.');
  const url = opinionWebUrl(web?.url);
  if (!table && !url) return { body: text, bodyType };
  const lines = text.split(/\r?\n/);
  const method = lines.findIndex((line) => /^\s*(?:[-•·]|\d+[.)])?\s*자문\s*방식(?:\s*및\s*비용)?\s*[:：]/.test(line));
  // 웹 링크와 표 자리가 없는 자유 형식의 표는 자문 방식 뒤나 끝인사 앞에 둔다.
  const next = lines.findIndex((line) => /^\s*(?:아울러|\[작성 및 회신 방법\]|\[첨부파일 목록\]|바쁘신 중에|.*\s드림\s*$)/.test(line));
  const index = method >= 0 ? method + 1 : next >= 0 ? next : lines.length;
  let remainingTable = table;
  const html = (part) => part.map((line) => esc(line).replace(/^ +/, (s) => '&nbsp;'.repeat(s.length))).join('<br>')
    .replace(/(?:<br>)?\{검토요청문건표\}(?:<br>)?/g, () => {
      if (!remainingTable) return '';
      remainingTable = '';
      return '<div style="margin:6px 0 10px">' + table + '</div>';
    });
  const before = html(lines.slice(0, index));
  const after = html(lines.slice(index));
  const body = '<div style="font-family:맑은 고딕,Malgun Gothic,sans-serif;font-size:14px;line-height:1.6">'
    + (before ? `<div>${before}</div>` : '')
    + (remainingTable ? `<div style="margin:14px 0 6px"><strong>${esc(heading)}</strong></div>` + remainingTable : '')
    + (url ? `<div style="margin:16px 0"><a href="${esc(url)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#154f86;color:#fff;text-decoration:underline;font-weight:bold">웹 자문의견서 열기</a></div>`
      : '')
    + (after ? `<div>${after}</div>` : '') + '</div>';
  return { body, bodyType: 'html' };
}

/**
 * 메일 틀을 초안 값으로 채운다 — 공문 틀과 같은 자리·같은 값(compose). ctx.works 는 위원 배정 전에도 쓸 수 있는 자문 파일 탭의 건이다.
 * ctx.template 은 이 브라우저에서 저장한 제목·본문 틀이다. ctx.edits 에 직접 고친 제목·본문이 있으면 그쪽을 우선한다.
 * @returns {{subject: string, body: string, bodySource:string, rate:string, table: string, people: object[], attachmentList: string, missing: string[]} | null}
 *   people 은 위원별로 따로 보낼 때의 한 통씩(consultMailPeople)
 */
export function composeMail(kind, draft, ctx = {}, recipe = RECIPE) {
  const m = mailOf(kind, recipe);
  if (!m) return null;
  // 주제 칸을 직접 비웠거나 예전 초안을 열어도 메일에는 건별 제목을 쓴다. 초안 자체는 고치지 않는다.
  const works = ctx.works ?? ctx.consult?.works;
  const topics = kind === 'consult' ? consultSubject(works?.length ? works : draft?.cases) : '';
  const d = kind === 'consult' && !String(draft?.subject ?? '').trim()
    ? { ...draft, subject: topics } : draft || {};
  const costs = kind === 'consult' ? ctx.consultCosts ?? consultCosts(ctx.consult, d, ctx.consultSources) : null;
  const cost = costs && mailCost(costs, d);
  const rate = cost?.rate || '';
  const table = costs ? assignmentTable(mailAssignments(costs.cases, ctx.consult)) : '';
  // 위원별로 따로 보낼 때의 받는 사람·표 — 명단은 자문위원 탭(고친 뒤)이나 초안의 자문 건 표. 미배정 위원도 선다(표 없이 공통 안내만 받는다).
  const people = costs ? consultMailPeople(ctx.consult?.experts || d.cases, d.cases, ctx.consult, d, ctx.consultSources, costs) : [];
  const files = [...(m.files || []).map((f) => ({ name: f.name, fixed: true })), ...(ctx.extras || [])];
  const attachmentList = mailAttachmentList(files, ctx.consult);
  const web = opinionMailFiles(files);
  const tpl = ctx.template && !mailTemplateProblem(kind, ctx.template) ? ctx.template : m;
  // 한국선급을 이미 적은 부서명이나 상위 본부가 함께 저장된 경우에도 인사말에 팀 이름만 한 번 넣는다.
  const dept = String(ctx.preset?.dept || '').trim().replace(/^한국선급\s*/, '').replace(/^연구본부\s+(?=.+팀$)/, '');
  const mailCtx = costs ? { ...ctx, consultCosts: costs, ...(tpl.body.includes('한국선급 {부서}') && { preset: { ...ctx.preset, dept } }) } : ctx;
  // 배정 전에는 기존 주제 목록을 쓰고, 배정 후에는 수신자가 정해질 때까지 표 자리를 남겨 둔다.
  const source = kind === 'consult' ? consultMailTemplateBody(tpl.body) : tpl.body;
  const body = table ? source : source.replaceAll(MAIL_TABLE_TOKEN, '{자문주제목록}');
  const forTemplate = cost ? { ...d, method: cost.method, cases: costs.cases, unit: costs.lines.length ? costs.unit : costs.defaultUnit } : d;
  const c = compose(kind, forTemplate, mailCtx, { title: tpl.subject, body, form: '' });
  const out = { subject: c.title, bodySource: consultBodySource(withAttachments(withSubmission(c.body.trimEnd(), m, web), attachmentList), table, cost), rate, table, people, attachmentList, missing: c.missing };
  if (cost) {
    out.cost = cost;
    out.autoType = ctx.edits?.subject == null && tpl.subject.includes('{자문종류}');
  }
  if (kind === 'consult' && !tpl.omitReplyBy && people.some(p => p.replyBy)) out.autoDeadline = true;
  out.summary = firstTopicSummary(d.subject);
  out.byAssignment = !!table && !!topics && String(d.subject).trim() === topics;
  if (out.byAssignment && ctx.edits?.subject == null && tpl.subject.includes(MAIL_SUMMARY_TOKEN)) {
    // 제목을 편집할 때에도 첫 위원의 건수가 공통 제목으로 굳지 않게 원문을 구분한다.
    out.subjectSource = fillTemplate(tpl.subject, { ...varsFor(kind, forTemplate, mailCtx), 자문주제요약: MAIL_SUMMARY_TOKEN }).text;
  }
  out.body = consultMailText(out);
  if (out.autoDeadline) out.missing = leftMarks([...out.missing, '회신기한'], out.subject, out.body);
  const edits = ctx.edits;
  if (edits?.subject == null && edits?.body == null) return out;
  const keys = mailTemplateKeys(kind, m);
  let vars;
  const fill = (s) => s.replace(/\[([^\[\]\s]+)\]/g, (mark, key) => {
    if (!keys.includes(key)) return mark;
    vars ??= varsFor(kind, forTemplate, mailCtx);
    return vars[key] || mark;
  });
  if (edits.subject != null) out.subject = fill(edits.subject);
  if (edits.body != null) {
    // 예전 틀의 제출 안내와 주제 번호·서면 비용 예시를 갱신한다.
    const body = kind === 'consult' ? edits.body.replace(/^아울러 아래 자료를 함께 제출하여 주시기 바랍니다\.$/m,
      '아울러 자문의견서와 함께 아래 자료를 제출하여 주시기 바랍니다.') : edits.body;
    const edited = table ? body.replaceAll('[자문주제목록]', MAIL_TABLE_TOKEN) : body.replaceAll(MAIL_TABLE_TOKEN, '[자문주제목록]');
    out.bodySource = consultBodySource(withSubmission(fill(mailBodySource(edited, attachmentList)), m, web).replace(MAIL_FILES_TOKEN, () => attachmentList), table, cost);
    out.body = consultMailText(out);
  }
  out.missing = leftMarks(keys, out.subject, out.body);
  return out;
}

/** 글에 아직 남은 빈 자리([이름]) — composeMail 의 missing 가운데 제목·본문에 그대로 있는 것. 사람이 고쳐 채웠으면 빠진다. */
export const leftMarks = (missing, ...texts) => (missing || []).filter((n) => texts.some((t) => String(t || '').includes(`[${n}]`)));

/**
 * 보내기 전에 막는 것 — 사람이 읽을 글의 목록(비면 보낸다).
 * @param {{to: string, cc?: string, subject: string, body: string, missing?: string[], files?: {name: string, size: number}[], draft?: boolean}} m 칸의 글 그대로. 임시저장은 받는 사람과 틀의 자리를 비워도 된다.
 *   files 는 붙일 모든 첨부(고정 첨부 + 올린 파일)의 이름·크기 — 한도를 넘으면 보내지 않는다(attachProblems)
 */
export function mailProblems({ to, cc = '', subject, body, missing = [], files = [], draft = false }) {
  const out = [...attachProblems(files)];
  const t = addrsOf(to);
  const c = addrsOf(cc);
  if (!t.list.length && (!draft || String(to || '').trim())) out.push('받는 사람 메일 주소');
  for (const b of t.bad) out.push(`받는 사람의 "${b}" 는 메일 주소가 아닙니다`);
  for (const b of c.bad) out.push(`참조의 "${b}" 는 메일 주소가 아닙니다`);
  if (t.list.length + c.list.length > MAX_RECIPIENTS) out.push(`받는 사람·참조는 모두 ${MAX_RECIPIENTS}명까지입니다`);
  if (!String(subject || '').trim()) out.push('제목');
  if (!String(body || '').trim()) out.push('본문');
  // 한 통에 여러 위원이면 누구의 회신 기한이 비었는지 위원별로 보낼 때처럼 이름을 앞에 적는다.
  const late = lateNames(body);
  const left = leftMarks([...new Set([...(missing || []), ...MAIL_MARKS])], subject, body).filter((n) => !late.length || n !== '회신기한');
  if (!draft && left.length) {
    const hint = left.includes('자문주제요약') || left.includes('자문주제목록')
      ? '읽은 내용 탭에서 자문 주제를 입력하거나 자문 파일 탭에 보고서를 추가해 주세요'
      : '자문 칸을 채우거나 글을 고쳐 주세요';
    out.push(`빈 자리 ${left.map((n) => `[${n}]`).join(' ')} — ${hint}`);
  }
  if (!draft && late.length) out.push(`${late.join('·')} — 빈 자리 ${REPLY_BY_BLANK} — 자문위원 탭에서 회신 기한을 고르거나 읽은 내용 탭에서 자문 일자를 입력해 주세요`);
  return out;
}

const mb = (n) => `${(n / 1048576).toFixed(1)}MB`;

/**
 * 첨부가 한도를 넘는가 — 사람이 읽을 글의 목록(비면 됐다). 파일 수·파일 하나·모두의 합(MAIL_FILES_MAX·MAIL_FILE_MAX·MAIL_TOTAL_MAX).
 * @param {{name: string, size: number}[]} files 붙일 모든 첨부
 */
export function attachProblems(files) {
  const list = (files || []).filter((f) => f && f.name);
  const out = [];
  if (list.length > MAIL_FILES_MAX) out.push(`첨부는 ${MAIL_FILES_MAX}개까지입니다(지금 ${list.length}개)`);
  for (const f of list) if (f.size > MAIL_FILE_MAX) out.push(`${f.name} 이(가) ${mb(f.size)} 입니다 — 첨부 하나 ${mb(MAIL_FILE_MAX)} 까지`);
  const total = list.reduce((n, f) => n + (Number.isFinite(f.size) ? f.size : 0), 0);
  if (total > MAIL_TOTAL_MAX) out.push(`첨부의 합이 ${mb(total)} 입니다 — 모두 ${mb(MAIL_TOTAL_MAX)} 까지(자문 파일 탭에서 '메일 첨부' 를 꺼 줄이세요)`);
  return out;
}

/** 레시피 참조 주소에 칸에서 더한 참조를 합친 글(칸의 처음 값). */
export const ccText = (kind, recipe = RECIPE) => (mailOf(kind, recipe)?.cc || []).join(', ');

/**
 * 고정 첨부의 이 PC 경로 — 저장소 위치(root, 로컬 다리가 준 것) + 레시피의 저장소 안 경로. root 가 \ 를 쓰면(Windows) \ 로 잇는다.
 * @param {string} root
 * @param {{name: string, path: string}[]} files
 * @returns {{name: string, path: string}[]}
 */
export function attachPaths(root, files) {
  const base = String(root || '').replace(/[\\/]+$/, '');
  if (!base && (files || []).length) throw err('bridge', '저장소 위치를 몰라 고정 첨부를 붙일 수 없습니다');
  const sep = base.includes('\\') ? '\\' : '/';
  return (files || []).map((f) => ({ name: f.name, path: `${base}${sep}${String(f.path).replace(/[\\/]+/g, sep)}` }));
}

/** 메일 탭의 Outlook MCP 설정 — 주소(비면 기본)와 내 메일 주소(비면 서버의 기본 사용자). 읽기만 한다. */
export async function outlookSettings(storage = globalThis.chrome?.storage?.local) {
  const got = (await storage?.get?.(MAILTRACK_KEY)) || {};
  const s = got[MAILTRACK_KEY]?.settings || {};
  return { url: String(s.mcpUrl || '').trim() || OUTLOOK_MCP_URL, userEmail: String(s.userEmail || '').trim() };
}

/** 로컬 다리가 선 저장소의 위치(native/host.mjs 의 root 작업). 다리가 없거나 옛 다리면 까닭을 적어 던진다(kind 'bridge'). */
export async function bridgeRoot(api = globalThis.chrome) {
  if (typeof api?.runtime?.sendNativeMessage !== 'function') throw err('bridge', '로컬 다리에 닿을 수 없어 고정 첨부의 위치를 모릅니다');
  let r;
  try {
    r = await api.runtime.sendNativeMessage(BRIDGE_HOST, { task: 'root' });
  } catch (e) {
    throw err('bridge', `로컬 다리에 닿지 않습니다 — ${e?.message || e} (설정 › LLM 의 다리 배지를 확인하세요)`);
  }
  if (!r?.ok || !r.root) throw err('bridge', r?.error ? `로컬 다리가 저장소 위치를 알려 주지 않습니다 — ${r.error}(다리를 이 폴더로 다시 등록하세요)` : '로컬 다리가 저장소 위치를 알려 주지 않습니다');
  return String(r.root);
}

/**
 * 올린 파일(자문 파일 탭의 보고서 — 바이트는 확장의 보관함에만 있다)을 로컬 다리에게 이 PC 의 임시 폴더에 쓰게 하고 경로를 받는다(native/mailstash.mjs 의 stash 작업 —
 * 2026-12-14 사용자 지정: "보고서에 메일 붙여야지."). 한 번에 파일 하나씩 보내고(다리로 가는 메시지 하나의 한도 안에) 같은 묶음(group)에 모은다.
 * 하나라도 못 쓰면 그때까지 쓴 묶음을 지우고 던진다(kind 'bridge').
 * @param {{name: string, dataUrl: string}[]} files
 * @returns {Promise<{group: string, files: {name: string, path: string}[]}>} group 은 보낸 뒤 dropStash 에 준다(파일이 없으면 '')
 */
export async function stashFiles(files, api = globalThis.chrome) {
  const list = [...(files || [])];
  if (!list.length) return { group: '', files: [] };
  if (typeof api?.runtime?.sendNativeMessage !== 'function') throw err('bridge', '로컬 다리에 닿을 수 없어 올린 파일을 메일에 붙일 수 없습니다');
  let group = '';
  const out = [];
  try {
    for (const f of list) {
      const url = String(f?.dataUrl || '');
      const base64 = url.slice(url.indexOf(',') + 1);
      if (!url.startsWith('data:') || !base64) throw err('bridge', `${f?.name || '파일'} 의 내용이 남아 있지 않습니다 — 자문 파일 탭에 다시 넣어 주세요`);
      let r;
      try {
        r = await api.runtime.sendNativeMessage(BRIDGE_HOST, { task: 'stash', name: f.name, base64, ...(group ? { group } : {}) });
      } catch (e) {
        throw err('bridge', `로컬 다리에 닿지 않습니다 — ${e?.message || e} (설정 › LLM 의 다리 배지를 확인하세요)`);
      }
      if (!r?.ok || !r.path) throw err('bridge', r?.error ? `첨부를 이 PC 에 쓰지 못했습니다 — ${r.error}` : '로컬 다리가 첨부 쓰기(stash)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요');
      group = r.group || group;
      out.push({ name: f.name, path: String(r.path) });
    }
  } catch (e) {
    if (group) await dropStash(group, api);
    throw e;
  }
  return { group, files: out };
}

/** 써 둔 묶음을 지운다(보낸 뒤·실패한 뒤) — 못 지워도 넘어간다(다리가 하루 뒤 치운다). */
export async function dropStash(group, api = globalThis.chrome) {
  if (!group) return;
  try {
    await api.runtime.sendNativeMessage(BRIDGE_HOST, { task: 'unstash', group });
  } catch { /* 하루 뒤 다리가 치운다 */ }
}

/** 도구의 답(content 의 글) → JSON. 글로 답했으면 null. */
function replyOf(result) {
  const text = (result?.content || []).map((c) => c?.text || '').join('');
  let out = null;
  try { out = JSON.parse(text); } catch { /* 글로 답했다 */ }
  return { text, out };
}

/** 발송과 임시저장은 실행기가 각각 다른 함수를 부른다. 도구가 없거나 실패해도 다른 도구를 대신 부르지 않는다. */
export function sendOutlookMail(msg, opts) {
  return outlookMessage(SEND_TOOL, msg, opts);
}
export function saveOutlookDraft(msg, opts) {
  return outlookMessage(DRAFT_TOOL, msg, opts);
}

/**
 * Outlook MCP 로 발송 또는 임시저장을 한 번 요청한다.
 * @param {{to?: string[], cc?: string[], subject: string, body: string, bodyType?: 'text'|'html', attachments?: {name: string, path: string}[], bytes?: number}} msg
 *   bytes 는 첨부 크기의 합 — 기다리는 시간을 정한다(sendTimeout). 서버로는 가지 않는다
 * @param {{url?: string, userEmail?: string, fetchFn?: typeof fetch, beforeOutlook?: () => Promise<void>}} [opts]
 * @returns {Promise<{ok: true, to: string[], cc: string[], subject: string, attachments: string[], draftId?: string, webLink?: string}>}
 *   못 보내면 던진다 — e.kind: 'down'(서버에 닿지 않음) · 'tool'(보내는 도구가 없음) · 'auth'(Outlook 로그인 — e.authUrl) · 'send'(서버가 거절)
 */
async function outlookMessage(tool, msg, { url = OUTLOOK_MCP_URL, userEmail = '', fetchFn = globalThis.fetch, beforeOutlook } = {}) {
  const draft = tool === DRAFT_TOOL;
  const to = [...(msg.to || [])];
  const cc = [...(msg.cc || [])];
  const files = [...(msg.attachments || [])];
  if (!draft && !to.length) throw err('send', '받는 사람이 없습니다');
  let mcp;
  try {
    mcp = await connect(url, fetchFn, CONNECT_MS, 'Outlook MCP');
  } catch (e) {
    throw err('down', `Outlook MCP(${url})에 닿지 않습니다 — 서버를 켠 뒤 다시 ${draft ? '저장' : '전송'}하세요 (${e?.message || e})`);
  }
  const tools = ((await mcp.call('tools/list', {}))?.tools || []).map((t) => t.name);
  if (!tools.includes(tool)) throw err('tool', `Outlook MCP 에 메일을 ${draft ? '임시저장하는' : '보내는'} 도구(${tool})가 없습니다 — KR_MS365_mcp 를 새로 받아 서버를 다시 띄우세요`);
  const args = {
    ...(to.length ? { to_recipients: to } : {}), subject: msg.subject, body: msg.body, body_type: msg.bodyType === 'html' ? 'html' : 'text',
    ...(cc.length ? { cc_recipients: cc } : {}),
    ...(files.length ? { attachments: files.map((f) => f.path) } : {}),
    ...(userEmail ? { user_email: userEmail } : {}),
  };
  // msg.bytes 는 첨부의 합(실행기가 안다) — 클수록 오래 기다린다. 기다리다 끊기면 보냈는지 알 수 없다 — 그렇다고 말한다(서버는 끊긴 뒤에도 끝까지 보낼 수 있다).
  const wait = sendTimeout(msg.bytes);
  let result;
  // 연결과 도구 조회가 끝난 뒤, 실제 요청 전에 확인한다. 이 단계에서 중지되면 발송 여부가 불명확한 경우가 아니다.
  if (beforeOutlook) await beforeOutlook();
  try {
    result = await mcp.call('tools/call', { name: tool, arguments: args }, wait);
  } catch (e) {
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError' || /timed? ?out|aborted/i.test(String(e?.message || ''))) {
      if (draft) throw err('draft', `Outlook MCP 가 ${Math.round(wait / 1000)}초 안에 답하지 않았습니다. 다시 저장하기 전에 Outlook 임시보관함을 확인해 주세요.`);
      throw err('send', `Outlook MCP 가 ${Math.round(wait / 1000)}초 안에 답하지 않았습니다 — 서버가 아직 보내는 중일 수 있습니다. Outlook 보낸 편지함을 확인하고, 가지 않았을 때만 다시 보내세요`);
    }
    throw e;
  }
  const { text, out } = replyOf(result);
  if (!result?.isError && out?.status === 'success') {
    const saved = { ok: true, to, cc, subject: msg.subject, attachments: Array.isArray(out.attachments) ? out.attachments : files.map((f) => f.name) };
    if (!draft) return saved;
    if (!out.draft_id) throw err('draft', '초안 ID를 받지 못했습니다. 다시 저장하기 전에 Outlook 임시보관함을 확인해 주세요.');
    return { ...saved, draftId: out.draft_id, webLink: out.web_link || '' };
  }
  if (out?.status === 'auth_required' || /auth_required|access token|토큰 획득|no_authenticated_user/i.test(text)) {
    throw err('auth', `Outlook 로그인이 필요합니다 — 설정 › 연결의 Outlook MCP 연결 확인으로 로그인한 뒤 다시 ${draft ? '저장하세요' : '보내세요'}`, { authUrl: out?.auth_url || '' });
  }
  const reason = out?.error || out?.message || text.slice(0, 300) || '서버가 까닭을 말하지 않았습니다';
  if (draft) throw err('draft', `메일을 임시저장하지 못했습니다 — ${reason}`);
  throw err('send', `메일을 보내지 못했습니다 — ${reason}`);
}
