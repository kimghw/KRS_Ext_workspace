// recipes/gongmun → src/gmrecipe.js
//
// 공문 레시피(krs-web-agents ea_recipes 와 같은 층: 유닛 → forms/<폼> → purposes/<목적>)를 확장이 읽는 JS 모듈 하나로 옮긴다.
// 확장은 번들러 없는 순수 ES 모듈이라 YAML 을 읽지 못한다. 레시피를 고친 뒤 `node tools/gen-gongmun.mjs`(npm run gen)를 돌린다.
// `--check` 는 쓰지 않고 어긋났는지만 본다. 틀린 레시피는 무엇이 틀렸는지만 말하고 끝낸다 — 틀린 레시피로 공문을 쓰면 조용히 틀린다.
// `--prompt <갈래>` 는 그 갈래의 문서를 읽을 때 Claude 가 받는 지시문 전문을, `--prompt <갈래> reason` 은 사유 쓰기의 지시문을,
// `--prompt setup` 은 공문 설정 채우기의 지시문을 보인다(레시피에서 바로 만든다 — 생성물을 다시 만들지 않는다).
//
//   recipes/gongmun/
//     registries/delegation.yaml   위임전결(rule_key → 기준·전결권자·근거)
//     registries/settings.yaml     문서설정(프로파일·부서 코드·선택지)
//     registries/reading.yaml      문서 읽기의 공통 지시문(역할·문서 종류·첨부 파일 종류·요약·견적서 오릴 칸·규칙)
//     registries/writing.yaml      사유 쓰기의 공통 지시문(역할·답 한 줄·규칙)
//     registries/agent.yaml        에이전트(채팅)의 공통 지시문(역할·출력 키의 설명·규칙) — 초안의 모든 칸과 공문 제목·본문을 고친다
//     registries/setup.yaml        공문 설정 채우기의 지시문(과제·과제책임자·부서장 — 참조자는 받지 않는다, 과제 YAML 의 공문.참조자)
//     registries/vars.yaml         틀의 공통 자리(부서·과제명·첨부 …)의 뜻
//     <유닛>/forms/<폼>/manifest.yaml · fieldmap.yaml
//     <유닛>/forms/<폼>/purposes/<목적>/purpose.yaml · body_spec.yaml · attach_rules.yaml
//     <유닛>/forms/<폼>/purposes/<목적>/mail.yaml · files/   (있을 때만 — 그 갈래에서 보내는 메일의 틀과 고정 첨부, 2026-12-14 자문 요청 메일)
//
// Claude 에게 주는 작업(input.yaml 과 같은 꼴)을 넷 만들어 생성물의 tasks 에 둔다 — src/input.js 가 input.yaml 의 작업과 함께 쓴다.
//   gongmun.<목적>        문서 읽기 — reading.yaml + 갈래의 purpose.yaml(칸마다 read·example, reads, reading, quote_crop)
//   gongmunReason.<목적>  사유 쓰기 — writing.yaml + 갈래의 purpose.yaml(칸마다 write·example, writing)
//   gongmunAgent.<목적>   에이전트(채팅) — agent.yaml + 갈래의 purpose.yaml(fields·reads 의 칸 모두 — 고칠 칸의 목록 set·비울 칸 clear·목록 칸·제목·본문·답)
//   gongmunSetup          공문 설정 채우기 — setup.yaml

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { checkSpec } from './gen-input.mjs';

const ROOT = fileURLToPath(new URL('../recipes/gongmun/', import.meta.url));
const TARGET = new URL('../src/gmrecipe.js', import.meta.url);

/** 칸 지도의 칸 종류 — date·time 은 Telerik 날짜·시각 피커(외부강의등 신고서 fieldmap.yaml 머리말), check 는 체크박스(구매요청서 fieldmap.yaml 머리말). */
const FIELD_KINDS = new Set(['text', 'title', 'picker', 'dext5', 'date', 'time', 'check']);
/** source: draft 가 되는 칸 종류 — 작성기(src/gmwrite.js pageForm)가 초안 값을 넣을 줄 아는 것. picker·dext5 는 안 된다. */
const DRAFT_KINDS = ['text', 'date', 'time', 'check'];
/** 칸 지도의 source — draft 는 초안 칸의 값(from)이다(칸이 정해진 폼 — 외부강의등 신고서). */
const SOURCES = new Set(['title', 'recipient', 'reference', 'degree', 'job', 'jobText', 'body', 'draft']);
/** 초안 칸(purpose.yaml fields)의 형 — time 은 24시간 HH:MM, number 는 쉼표 없는 수. 읽기만 하는 키(reads·reading.yaml)는 list(목록)도 쓴다. */
const FIELD_TYPES = new Set(['text', 'money', 'date', 'choice', 'time', 'number']);
const READ_TYPES = new Set([...FIELD_TYPES, 'list']);
/** 칸의 값이 어디서 오는가 — purchase/purpose.yaml 머리말. */
const FROMS = new Set(['document', 'write', 'me', 'user', 'auto', 'setup']);
/** 틀 자리의 꼴 — purchase/body_spec.yaml 머리말. 두 칸을 쓰는 꼴(period·qty·clock·duration·rate)은 from 이 [앞, 뒤] 다. */
const PAIR_SHOWS = new Set(['period', 'qty', 'clock', 'duration', 'rate', 'consultType', 'consultPlace', 'consultRoster', 'subUser', 'subPeriod']);
/** 묶은 목록(lists 의 group)의 줄에서만 쓰는 꼴 — rows 는 묶인 줄 수, sum 은 묶인 줄의 금액 합(2026-12-19 자문 공문 본문의 위원별 표). */
const GROUP_SHOWS = new Set(['rows', 'sum']);
// subPlan·subUser·subPeriod·subCost — 구독 줄(reads 의 subs)의 꼴(2026-12-23 구독 품의 본문 — src/gmsubscribe.js subDocLine).
const SHOWS = new Set(['text', 'won', 'date', 'count', 'join', 'first', 'numbered', 'consultTopics', 'consultOrigin', 'subPlan', 'subCost', ...PAIR_SHOWS, ...GROUP_SHOWS]);
/** 틀의 공통 자리 — src/gongmun.js 의 varsFor 가 채우는 이름. registries/vars.yaml 의 common 이 이것과 같아야 한다. */
export const COMMON_VARS = ['부서', '기안자', '과제명', '과제별명', '과제번호', '연구기간', '과제책임자', '과제개요', '계정', '오늘', '첨부'];
const TPL_MARKS = new Set(['차례', '세부차례']);
/** 지시문의 역할에 쓸 수 있는 자리 — 읽기(reading.yaml)와 사유 쓰기(writing.yaml). */
const ROLE_SLOTS = new Set(['품의', '문서']);
const WRITE_SLOTS = new Set(['품의', '칸']);
/** 값이 Claude 에게 가는 지시문인 칸의 from — 읽는 칸(document)과 쓰는 칸(write). */
const PROMPTED = new Set(['document', 'write']);
/** 에이전트(agent.yaml)의 출력 키 가운데 설명이 있어야 하는 것 · 길이 한도 · 칸의 뜻이 따로 없을 때 붙이는 말의 from. */
const AGENT_KEYS = ['set', 'set_key', 'set_value', 'clear', 'title', 'body', 'reply'];
const AGENT_MAX = ['set', 'value', 'title', 'body', 'reply'];
const AGENT_FROMS = ['auto', 'setup', 'me', 'user'];
/** 에이전트의 답에서 갈래의 목록 칸(reads 의 list)과 겹치면 안 되는 이름. */
const AGENT_RESERVED = new Set(['set', 'clear', 'title', 'body', 'reply']);
const BASES = new Set(['amount', 'division', 'none']);
const PURPOSE_FILES = ['purpose.yaml', 'body_spec.yaml', 'attach_rules.yaml'];
/**
 * 목적 폴더에 있으면 읽는 메일 틀(consult/mail.yaml — 2026-12-14 자문 요청 메일)과 그 고정 첨부 폴더. 없는 목적은 메일 칸이 없다.
 * 고정 첨부는 Outlook MCP 의 mail_send 가 이 PC 의 경로로 받아 Graph 에 바로 싣는다 — 그쪽 한도(파일 하나 3MB, 모두 20개)를 여기서 먼저 막는다.
 */
const MAIL_FILE = 'mail.yaml';
const MAIL_DIR = 'files';
const MAIL_KEYS = new Set(['subject', 'body', 'body_type', 'cc', 'files', 'draft', 'submission', 'web_submission']);
const MAIL_BODY_TYPES = new Set(['text', 'html']);
const MAIL_FILE_MAX = 3 * 1024 * 1024;
const MAIL_FILES_MAX = 20;
const EMAIL_RE = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

const isStr = (v) => typeof v === 'string' && !!v.trim();
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v : []);
const typeOf = (k) => k?.type ?? 'text';

/** 예시(example)가 그 형의 모양인가 — 틀리면 무엇이 틀렸는지. 예시는 Claude 가 따라 쓰는 꼴이라 틀리면 답도 틀린다. */
function exampleProblem(k) {
  const v = k.example;
  switch (typeOf(k)) {
    case 'date': {
      const m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const d = m && new Date(+m[1], +m[2] - 1, +m[3]);
      return d && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? '' : `example(${v})은 YYYY-MM-DD 날짜여야 합니다`;
    }
    case 'time': return typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? '' : `example(${v})은 24시간 HH:MM 글이어야 합니다`;
    case 'money':
    case 'number': return Number.isFinite(v) && v >= 0 ? '' : `example(${v})은 쉼표·원 없는 수여야 합니다`;
    case 'choice': return list(k.options).includes(v) ? '' : `example(${v})이 options 에 없습니다`;
    case 'list': return 'list 에는 example 을 두지 않습니다 — 줄의 키(item)마다 둡니다';
    default: return typeof v === 'string' || Number.isFinite(v) ? '' : 'example 은 글이어야 합니다';
  }
}

/**
 * Claude 에게 주는 키 하나(reading.yaml·setup.yaml 의 키, reads, 목록의 줄 키 — verb 'read' / writing.yaml 의 키 — verb 'write')의 모양.
 * names 는 화면이 그 값(고르는 키의 options)을 부르는 이름이다 — Claude 에게는 가지 않는다.
 */
function checkReadKey(at, where, k, nested = false, verb = 'read') {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(k?.key || '')) return at(where, `key(${k?.key})는 영문·숫자 이름이어야 합니다`);
  const w = `${where} ${k.key}`;
  const type = typeOf(k);
  if (!READ_TYPES.has(type)) at(w, `모르는 type ${type}`);
  if (!isStr(k[verb])) at(w, `${verb}(${verb === 'read' ? '읽는' : '쓰는'} 법 — Claude 에게 가는 지시문)가 비어 있습니다`);
  if (type === 'choice' && !(list(k.options).length && k.options.every(isStr))) at(w, 'choice 는 options 가 있어야 합니다');
  if ('names' in k && !(type === 'choice' && isObj(k.names) && Object.entries(k.names).every(([v, n]) => k.options.includes(v) && isStr(n)))) {
    at(w, 'names 는 options 의 값: 화면 이름 꼴이어야 합니다');
  }
  if ('max' in k && !(Number.isFinite(k.max) && k.max > 0)) at(w, 'max 는 양의 수여야 합니다');
  if ('required' in k && typeof k.required !== 'boolean') at(w, 'required 는 true·false 여야 합니다');
  if ('example' in k) { const bad = exampleProblem(k); if (bad) at(w, bad); }
  if (type !== 'list') return undefined;
  if (nested) return at(w, '목록 안에 목록을 둘 수 없습니다');
  if (!list(k.item).length) at(w, '목록은 줄의 키(item)가 있어야 합니다');
  for (const x of list(k.item)) checkReadKey(at, `${w}.item`, x, true, verb);
  return dupes(at, `${w}.item`, list(k.item).map((x) => x?.key));
}

function dupes(at, where, keys) {
  const seen = new Set();
  for (const k of keys) {
    if (k && seen.has(k)) at(where, `key ${k} 가 두 번 나옵니다`);
    seen.add(k);
  }
}

/** 틀에 쓴 이름. {이름} · {이름:은} · {이름?} · {이름~} — src/gongmun.js 의 fillTemplate 과 같은 꼴. */
const tokensOf = (s) => [...String(s).matchAll(/\{([^{}:?~\s]+)(?::[^{}\s]+)?[?~]?\}/g)].map((m) => m[1]);

/** 틀에 쓴 이름이 다 있는가 — 목록({{#이름}} … {{/이름}}) 안은 그 목록의 자리와 {번호}도 쓴다. */
function templateProblems(tpl, outer, lists) {
  const out = [];
  const rest = String(tpl).replace(/\{\{#([^{}\s]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_w, name, inner) => {
    if (!lists[name]) out.push(`{{#${name}}} 목록이 lists 에 없습니다`);
    else for (const t of tokensOf(inner)) if (!(t in lists[name].vars) && t !== '번호' && !outer.has(t)) out.push(`{{#${name}}} 안의 {${t}} 가 그 목록의 vars·공통 자리에 없습니다`);
    return '';
  });
  if (/\{\{[#/]/.test(rest)) out.push('{{#…}} 과 {{/…}} 의 짝이 맞지 않습니다');
  for (const t of tokensOf(rest)) if (!outer.has(t) && !TPL_MARKS.has(t)) out.push(`{${t}} 가 vars·공통 자리(registries/vars.yaml)에 없습니다`);
  return [...new Set(out)];
}

/**
 * 메일 틀(mail.yaml) — 제목·본문은 공문 틀과 같은 자리를 쓰고(outer·lists), 참조는 메일 주소, 고정 첨부는 files/ 에 있는 파일이어야 한다.
 * files 는 그 폴더의 이름 → 크기(readRecipe). Outlook 의 바로 첨부 한도(파일 하나 3MB · 모두 20개)를 넘으면 막는다 — 보내는 순간에 서버가 거절하기 전에.
 */
function checkMail(at, mw, mail, files, outer, lists) {
  for (const k of Object.keys(mail)) if (!MAIL_KEYS.has(k)) at(mw, `모르는 키 ${k} — ${[...MAIL_KEYS].join('·')}`);
  if (!isStr(mail.subject) || !isStr(mail.body)) at(mw, 'subject(제목 틀)와 body(본문 틀)가 있어야 합니다');
  if ('submission' in mail || 'web_submission' in mail) {
    if (!isStr(mail.submission) || !isStr(mail.web_submission)) at(mw, '제출안내는 submission과 web_submission을 모두 입력해 주세요');
  }
  for (const part of ['subject', 'body']) {
    // 메일 본문에서만 사용한다. 공문 첨부와 실제로 메일에 붙일 파일은 서로 다를 수 있다.
    const keys = part === 'body' ? new Set([...outer, '첨부파일목록', ...(mail.submission ? ['제출안내', '서면자문료', '검토요청문건표', '회신기한'] : [])]) : outer;
    for (const bad of templateProblems(mail[part] || '', keys, lists)) at(`${mw} ${part}`, bad);
  }
  if ('body_type' in mail && !MAIL_BODY_TYPES.has(mail.body_type)) at(mw, `body_type 은 ${[...MAIL_BODY_TYPES].join('·')} 가운데 하나여야 합니다`);
  if ('draft' in mail && typeof mail.draft !== 'boolean') at(mw, 'draft 는 true·false 여야 합니다(임시 틀이면 true)');
  if ('cc' in mail && !Array.isArray(mail.cc)) at(mw, 'cc 는 메일 주소의 목록이어야 합니다(없으면 [])');
  for (const c of list(mail.cc)) if (!(typeof c === 'string' && EMAIL_RE.test(c.trim()))) at(`${mw} cc`, `${c} 는 메일 주소가 아닙니다`);
  if ('files' in mail && !Array.isArray(mail.files)) at(mw, `files 는 ${MAIL_DIR}/ 안의 파일 이름 목록이어야 합니다(없으면 [])`);
  const names = list(mail.files);
  dupes(at, `${mw} files`, names);
  if (names.length > MAIL_FILES_MAX) at(`${mw} files`, `고정 첨부는 ${MAIL_FILES_MAX}개까지입니다(Outlook 바로 첨부 한도)`);
  for (const n of names) {
    if (!isStr(n) || /[\\/]/.test(n)) { at(`${mw} files`, `${n} — ${MAIL_DIR}/ 안의 파일 이름만 적습니다(경로 없이)`); continue; }
    if (!(n in files)) at(`${mw} files`, `${n} 가 ${MAIL_DIR}/ 폴더에 없습니다`);
    else if (files[n] > MAIL_FILE_MAX) at(`${mw} files`, `${n} 가 ${(files[n] / 1048576).toFixed(1)}MB 입니다 — 파일 하나 3MB 까지(Outlook 바로 첨부 한도)`);
    else if (!files[n]) at(`${mw} files`, `${n} 가 빈 파일입니다`);
  }
}

/**
 * 틀 자리 하나({ from, show, or, desc }) — keys 는 from 으로 가리킬 수 있는 칸, lists 는 그 가운데 목록인 칸. orKeys 는 or 로 가리킬 수 있는 칸(비면 keys) —
 * 목록 자리는 그 줄의 키와 초안의 칸(줄에 없으면 초안 — 자문 건의 금액이 비면 건당 자문료, 2026-12-14).
 */
function checkVar(at, where, v, keys, lists, { needDesc = true, orKeys = keys } = {}) {
  if (!isObj(v)) return at(where, '{ from, show, desc } 꼴이어야 합니다');
  const show = v.show ?? 'text';
  if (!SHOWS.has(show)) at(where, `모르는 show ${show} — ${[...SHOWS].join('·')}`);
  const from = Array.isArray(v.from) ? v.from : [v.from];
  if (PAIR_SHOWS.has(show) ? from.length !== 2 : from.length !== 1) at(where, `show ${show} 는 from 이 ${PAIR_SHOWS.has(show) ? '[앞, 뒤] 두 칸' : '한 칸'}이어야 합니다`);
  for (const k of from) if (!keys.has(k)) at(where, `from 의 ${k} 가 칸(key)에 없습니다`);
  if (show === 'count' && !lists.has(from[0])) at(where, 'show count 는 목록(list) 칸을 가리켜야 합니다');
  // rate — [건당 금액, 목록](2026-12-14 자문 "건별 얼마,, 전체 예산 얼마") — 뒤 칸이 목록이어야 줄마다의 금액(fee)을 본다.
  if (show === 'rate' && !lists.has(from[1])) at(where, 'show rate 는 from 이 [건당 금액, 목록(list) 칸]이어야 합니다');
  // or — 비면 대신: me(내 이름) 또는 다른 칸의 글.
  if ('or' in v && v.or !== 'me' && !orKeys.has(v.or)) at(where, `or(${v.or})는 me(내 이름)나 칸(key)이어야 합니다`);
  if (needDesc && !isStr(v.desc)) at(where, 'desc(양식 칸 아래 보이는 뜻)가 비어 있습니다');
  return undefined;
}
const dirs = (p) => (fs.existsSync(p) ? fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('_')).map((d) => d.name).sort() : []);

/** 레시피 폴더를 읽어 하나의 덩어리로. 파일을 읽지 못하면 errors 에 적는다(검사는 checkRecipe). */
export function readRecipe(root = ROOT) {
  const errors = [];
  const load = (file) => {
    const rel = path.relative(root, file).replaceAll('\\', '/');
    if (!fs.existsSync(file)) { errors.push(`${rel} 가 없습니다`); return null; }
    try {
      const data = parse(fs.readFileSync(file, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) { errors.push(`${rel}: 맨 위는 이름: 값 꼴이어야 합니다`); return null; }
      return data;
    } catch (err) { errors.push(`${rel}: ${err.message.split('\n')[0]}`); return null; }
  };
  const delegation = load(path.join(root, 'registries', 'delegation.yaml'));
  const settings = load(path.join(root, 'registries', 'settings.yaml'));
  const reading = load(path.join(root, 'registries', 'reading.yaml'));
  const writing = load(path.join(root, 'registries', 'writing.yaml'));
  const agent = load(path.join(root, 'registries', 'agent.yaml'));
  const setup = load(path.join(root, 'registries', 'setup.yaml'));
  const vars = load(path.join(root, 'registries', 'vars.yaml'));
  const forms = [];
  for (const unit of dirs(root).filter((d) => d !== 'registries')) {
    for (const slug of dirs(path.join(root, unit, 'forms'))) {
      const dir = path.join(root, unit, 'forms', slug);
      const manifest = load(path.join(dir, 'manifest.yaml'));
      const fieldmap = load(path.join(dir, 'fieldmap.yaml'));
      const purposes = dirs(path.join(dir, 'purposes')).map((id) => {
        const pdir = path.join(dir, 'purposes', id);
        const [purpose, body, attach] = PURPOSE_FILES.map((f) => load(path.join(pdir, f)));
        // 메일 틀은 있을 때만 — 고정 첨부 폴더의 파일(이름 → 크기)도 같이 본다(틀의 files 가 가리키는지·한도는 checkRecipe).
        const mail = fs.existsSync(path.join(pdir, MAIL_FILE)) ? load(path.join(pdir, MAIL_FILE)) : null;
        const fdir = path.join(pdir, MAIL_DIR);
        const mailFiles = mail && fs.existsSync(fdir)
          ? Object.fromEntries(fs.readdirSync(fdir, { withFileTypes: true }).filter((d) => d.isFile()).map((d) => [d.name, fs.statSync(path.join(fdir, d.name)).size]))
          : {};
        const mailDir = path.relative(path.join(root, '..', '..'), fdir).replaceAll('\\', '/');
        return { id, purpose, body, attach, mail, mailFiles, mailDir };
      });
      forms.push({ unit, slug, manifest, fieldmap, purposes });
    }
  }
  return { delegation, settings, reading, writing, agent, setup, vars, forms, errors };
}

/** 레시피의 모양과 서로 가리키는 것(rule_key·프로파일·칸)을 본다. */
export function checkRecipe({ delegation, settings, reading, writing, agent, setup, vars, forms, errors: readErrors = [] }) {
  const errors = [...readErrors];
  if (readErrors.length) return errors;
  const at = (where, msg) => errors.push(`${where}: ${msg}`);

  // 위임전결
  const ranks = Array.isArray(delegation.ranks) ? delegation.ranks : [];
  if (!ranks.length || ranks.some((r) => !isStr(r))) at('delegation.yaml', 'ranks 는 직책 이름의 목록이어야 합니다');
  for (const [key, r] of Object.entries(delegation.rules || {})) {
    const w = `delegation.yaml rules.${key}`;
    if (!isStr(r?.source)) at(w, 'source(규정 근거)가 없습니다 — 근거 없는 전결권자는 넣지 않습니다');
    if (!BASES.has(r?.basis)) at(w, `모르는 basis ${r?.basis}`);
    const known = (a) => ranks.includes(a);
    if (r?.basis === 'amount') {
      const steps = Array.isArray(r.steps) ? r.steps : [];
      if (!steps.length) at(w, 'steps 가 비어 있습니다');
      steps.forEach((s, i) => {
        if (!known(s?.approver)) at(w, `steps[${i}] 의 전결권자 ${s?.approver} 가 ranks 에 없습니다`);
        const last = i === steps.length - 1;
        if (last ? s.max !== null : !(Number.isFinite(s.max) && s.max > 0)) at(w, `steps[${i}] 의 max 는 ${last ? '마지막 줄이라 null' : '양의 금액'}이어야 합니다`);
        if (i && Number.isFinite(s.max) && !(s.max > steps[i - 1].max)) at(w, `steps[${i}] 의 max 가 앞 줄보다 커야 합니다`);
      });
    } else if (r?.basis === 'division') {
      if (!isStr(r.division_field)) at(w, 'division_field 가 없습니다');
      const ds = Object.entries(r.divisions || {});
      if (!ds.length) at(w, 'divisions 가 비어 있습니다');
      for (const [d, a] of ds) if (!known(a)) at(w, `divisions.${d} 의 전결권자 ${a} 가 ranks 에 없습니다`);
    } else if (r?.basis === 'none' && !known(r.approver)) at(w, `전결권자 ${r.approver} 가 ranks 에 없습니다`);
  }

  // 문서설정
  const opt = settings.options || {};
  const checkSetting = (where, s) => {
    if (!s || typeof s !== 'object') return at(where, '이름: 값 꼴이어야 합니다');
    if ('retention' in s && !(String(s.retention) in (opt.retention || {}))) at(where, `보존년한 ${s.retention} 가 options.retention 에 없습니다`);
    if ('scope' in s && !(s.scope in (opt.scope || {}))) at(where, `공개범위 ${s.scope} 가 options.scope 에 없습니다`);
    if ('receiver' in s && !(opt.receiver || []).includes(s.receiver)) at(where, `수신처 ${s.receiver} 가 options.receiver 에 없습니다`);
    for (const k of ['emergency', 'approving_open', 'drm']) if (k in s && typeof s[k] !== 'boolean') at(where, `${k} 는 true·false 여야 합니다`);
    return undefined;
  };
  checkSetting('settings.yaml defaults', settings.defaults);
  for (const [name, p] of Object.entries(settings.profiles || {})) checkSetting(`settings.yaml profiles.${name}`, p || {});
  for (const [team, code] of Object.entries(settings.teams || {})) if (!/^\d{4}$/.test(String(code))) at('settings.yaml teams', `${team} 의 코드 ${code} 는 네 자리 숫자여야 합니다`);
  const docNoOpts = settings.doc_no_options || {};
  for (const [code, name] of Object.entries(docNoOpts)) if (!/^\d{4}$/.test(String(code)) || !String(name ?? '').trim()) at('settings.yaml doc_no_options', `${code} 는 네 자리 숫자 코드와 이름이어야 합니다`);
  for (const [team, code] of Object.entries(settings.teams || {})) if (Object.keys(docNoOpts).length && !(String(code) in docNoOpts)) at('settings.yaml teams', `${team} 의 코드 ${code} 가 doc_no_options 에 없습니다`);
  // 부서 수신처 — 수신처 고르기 창의 부서 코드·글(SetReceiverValue('<code>-,-<text>')). 이름은 options.receiver 에 있어야 프로파일이 고를 수 있다.
  if ('receivers' in settings && !isObj(settings.receivers)) at('settings.yaml', 'receivers 는 수신처 이름: { code, text } 꼴이어야 합니다');
  for (const [name, r] of Object.entries(isObj(settings.receivers) ? settings.receivers : {})) {
    const rw = `settings.yaml receivers.${name}`;
    if (!(opt.receiver || []).includes(name)) at(rw, 'options.receiver 에 없는 수신처입니다');
    if (!isObj(r) || !/^\d+$/.test(String(r.code ?? ''))) at(rw, 'code 는 숫자 글이어야 합니다(수신처 창의 부서 값)');
    if (!isObj(r) || !isStr(r.text)) at(rw, 'text(수신처 창의 부서 글)가 비어 있습니다');
  }

  // 문서 읽기의 공통 지시문
  if (!isStr(reading.role)) at('reading.yaml', 'role 이 비어 있습니다');
  for (const t of tokensOf(reading.role || '')) if (!ROLE_SLOTS.has(t)) at('reading.yaml role', `{${t}} 는 쓸 수 없는 자리입니다 — {품의}·{문서}만`);
  for (const part of ['before', 'after']) for (const k of list(reading[part])) checkReadKey(at, `reading.yaml ${part}`, k);
  const qa = reading.quote_area;
  if (!isObj(qa) || typeOf(qa) !== 'list') at('reading.yaml', 'quote_area 는 견적서로 오릴 칸의 목록(type: list)이어야 합니다');
  else checkReadKey(at, 'reading.yaml quote_area', qa);
  if (!list(reading.rules).every(isStr)) at('reading.yaml', 'rules 는 글의 목록이어야 합니다');
  const commonKeys = [...list(reading.before), ...list(reading.after), ...(isObj(qa) ? [qa] : [])].map((k) => k?.key);
  dupes(at, 'reading.yaml', commonKeys);

  // 사유 쓰기의 공통 지시문
  if (!isStr(writing.role)) at('writing.yaml', 'role 이 비어 있습니다');
  for (const t of tokensOf(writing.role || '')) if (!WRITE_SLOTS.has(t)) at('writing.yaml role', `{${t}} 는 쓸 수 없는 자리입니다 — {품의}·{칸}만`);
  for (const k of list(writing.after)) checkReadKey(at, 'writing.yaml after', k, false, 'write');
  if (!list(writing.rules).every(isStr)) at('writing.yaml', 'rules 는 글의 목록이어야 합니다');

  // 에이전트(채팅)의 공통 지시문 — 출력 키의 꼴은 생성기가 갈래의 칸으로 만들고(agentTaskOf), 여기에는 그 설명·한도·규칙만 있다.
  if (!isObj(agent)) at('agent.yaml', '에이전트의 지시문이 없습니다');
  else {
    if (!isStr(agent.role)) at('agent.yaml', 'role 이 비어 있습니다');
    for (const t of tokensOf(agent.role || '')) if (t !== '품의') at('agent.yaml role', `{${t}} 는 쓸 수 없는 자리입니다 — {품의}만`);
    for (const k of AGENT_KEYS) if (!isStr(agent.keys?.[k])) at('agent.yaml keys', `${k} 의 설명이 비어 있습니다`);
    for (const k of AGENT_MAX) if (!(Number.isFinite(agent.max?.[k]) && agent.max[k] > 0)) at('agent.yaml max', `${k} 는 양의 수여야 합니다`);
    if (!(list(agent.rules).length && agent.rules.every(isStr))) at('agent.yaml', 'rules 는 글의 목록이어야 합니다');
    for (const f of AGENT_FROMS) if (!isStr(agent.from?.[f])) at('agent.yaml from', `${f} 의 말이 비어 있습니다`);
  }

  // 공문 설정 채우기
  if (!isStr(setup.role)) at('setup.yaml', 'role 이 비어 있습니다');
  if (!list(setup.keys).length) at('setup.yaml', 'keys 가 비어 있습니다');
  for (const k of list(setup.keys)) checkReadKey(at, 'setup.yaml keys', k);
  dupes(at, 'setup.yaml keys', list(setup.keys).map((k) => k?.key));
  if (!list(setup.rules).every(isStr)) at('setup.yaml', 'rules 는 글의 목록이어야 합니다');

  // 틀의 공통 자리 — 코드가 채우는 이름과 같아야 한다.
  const common = isObj(vars.common) ? vars.common : {};
  for (const name of COMMON_VARS) if (!isStr(common[name])) at('vars.yaml common', `${name} 의 뜻이 비어 있습니다`);
  for (const name of Object.keys(common)) if (!COMMON_VARS.includes(name)) at('vars.yaml common', `${name} 는 코드가 채우지 않는 자리입니다 — 갈래만의 자리는 body_spec.yaml 의 vars 에 둡니다`);

  // 폼과 목적
  const formIds = new Set();
  const purposeIds = new Set();
  for (const f of forms) {
    const w = `${f.unit}/forms/${f.slug}`;
    const m = f.manifest || {};
    if (!/^[A-Za-z0-9_]+$/.test(m.form_id || '')) at(`${w}/manifest.yaml`, `form_id ${m.form_id} 가 틀렸습니다`);
    if (formIds.has(m.form_id)) at(`${w}/manifest.yaml`, `form_id ${m.form_id} 가 두 번 나옵니다`);
    formIds.add(m.form_id);
    if (!isStr(m.label)) at(`${w}/manifest.yaml`, 'label 이 비어 있습니다');
    const listed = Array.isArray(m.purposes) ? m.purposes : [];
    const have = f.purposes.map((p) => p.id);
    for (const id of listed) if (!have.includes(id)) at(`${w}/manifest.yaml`, `purposes 의 ${id} 폴더가 없습니다`);
    for (const id of have) if (!listed.includes(id)) at(`${w}/manifest.yaml`, `purposes/${id} 폴더가 purposes 목록에 없습니다`);
    if ('order' in m && !Number.isFinite(m.order)) at(`${w}/manifest.yaml`, 'order(갈래 차례)는 수여야 합니다');
    if ('only' in m && !(Array.isArray(m.only) && m.only.length && m.only.every(isStr))) at(`${w}/manifest.yaml`, 'only 는 이 폼을 고를 수 있는 갈래(목적 id)의 목록이어야 합니다');
    for (const id of listed) if (Array.isArray(m.only) && !m.only.includes(id)) at(`${w}/manifest.yaml`, `only 에 이 폼의 목적 ${id} 가 없습니다`);
    const fm = f.fieldmap || {};
    if (!isStr(fm.anchor)) at(`${w}/fieldmap.yaml`, 'anchor 가 없습니다');
    // source: draft 는 이 폼의 목적마다 그 초안 칸이 있어야 한다 — 없는 칸이면 늘 빈 값이라 신고서 칸이 조용히 빈다.
    const draftKeys = f.purposes.map((p) => new Set(list(p.purpose?.fields).map((x) => x?.key)));
    for (const [key, fld] of Object.entries(fm.fields || {})) {
      const fw = `${w}/fieldmap.yaml fields.${key}`;
      if (!FIELD_KINDS.has(fld?.kind)) at(fw, `모르는 kind ${fld?.kind}`);
      if (!SOURCES.has(fld?.source)) at(fw, `모르는 source ${fld?.source}`);
      if (['text', 'title', 'check'].includes(fld?.kind) && !isStr(fld.selector)) at(fw, 'selector 가 없습니다');
      if (fld?.kind === 'picker' && !(isStr(fld.hidden) && isStr(fld.callback) && isStr(fld.list))) at(fw, 'picker 는 hidden·callback·list 가 있어야 합니다');
      if (['dext5', 'date', 'time'].includes(fld?.kind) && !isStr(fld.control)) at(fw, `${fld.kind} 는 control 이 있어야 합니다`);
      if (['date', 'time', 'check'].includes(fld?.kind) && fld.source !== 'draft') at(fw, `${fld.kind} 는 source: draft 칸이어야 합니다`);
      if (fld?.source !== 'draft') {
        for (const k of ['from', 'default', 'digits', 'on']) if (k in fld) at(fw, `${k} 는 source: draft 칸에만 씁니다`);
        continue;
      }
      if (!draftKeys.length) at(fw, 'source: draft 는 목적이 있는 폼에서만 씁니다');
      // 작성기(src/gmwrite.js pageForm)가 넣을 줄 아는 칸 종류만 — picker·dext5 를 적으면 생성은 지나고 작성 때 조용히 비거나 "칸이 없습니다" 가 된다(2026-10-17 Codex 검토).
      if (!DRAFT_KINDS.includes(fld.kind)) at(fw, `source: draft 는 ${DRAFT_KINDS.join('·')} 칸에만 씁니다(작성기 pageForm 이 넣는 종류 — ${fld.kind} 는 안 됩니다)`);
      const from = 'from' in fld ? [].concat(fld.from) : [];
      if (!from.length && !isStr(fld.default)) at(fw, 'source: draft 칸은 from(초안 칸)이나 default 가 있어야 합니다');
      if ('default' in fld && typeof fld.default !== 'string') at(fw, "default 는 글이어야 합니다(수도 '0' 처럼)");
      if ('digits' in fld && typeof fld.digits !== 'boolean') at(fw, 'digits 는 true·false 여야 합니다');
      // on — time 은 시각을 얹을 날짜 칸(초안 칸의 key), check 는 초안 칸의 값이 이것과 같으면 켜는 글(구매요청서 fieldmap.yaml 머리말).
      if (fld.kind === 'time' && !isStr(fld.on)) at(fw, 'time 은 on(시각을 얹을 날짜 칸)이 있어야 합니다');
      else if (fld.kind === 'check') {
        if (from.length !== 1) at(fw, 'check 는 from(초안 칸)이 하나여야 합니다');
        if (!isStr(fld.on)) at(fw, 'check 는 on(초안 칸의 값이 이것과 같으면 켠다)이 있어야 합니다');
        for (const k of ['default', 'digits']) if (k in fld) at(fw, `${k} 는 check 에 쓰지 않습니다 — 값이 on 과 같을 때만 켜고 아니면 넣지 않습니다`);
      } else if ('on' in fld && fld.kind !== 'time') at(fw, 'on 은 time·check 칸에만 씁니다');
      for (const k of [...from, ...(fld.kind === 'time' && isStr(fld.on) ? [fld.on] : [])]) {
        if (!isStr(k)) at(fw, 'from 은 초안 칸의 key(목록이면 key 들)여야 합니다');
        else draftKeys.forEach((keys, i) => { if (!keys.has(k)) at(fw, `${k} 가 ${f.purposes[i].id}/purpose.yaml 의 fields 에 없습니다`); });
      }
      // check 의 on 은 초안 칸이 고르는 칸(choice)이면 그 options 의 하나여야 한다 — 아니면 어떤 값에도 켜지지 않아 상신 검사(하나는 체크)에 막힌다.
      if (fld.kind === 'check' && isStr(fld.on) && isStr(from[0])) {
        f.purposes.forEach((p) => {
          const df = list(p.purpose?.fields).find((x) => x?.key === from[0]);
          if (df && typeOf(df) === 'choice' && !list(df.options).includes(fld.on)) at(fw, `on(${fld.on})이 ${p.id}/purpose.yaml 의 ${from[0]} 칸 options 에 없습니다`);
        });
      }
    }
    if (!Object.values(fm.fields || {}).some((x) => x?.source === 'title')) at(`${w}/fieldmap.yaml`, '제목(source: title) 칸이 없습니다');
    // 표(rows) — 구매요청서의 구매 물품·예산 내역처럼 행추가 포스트백으로 행을 세우고 셀마다 넣는 반복 줄(구매요청서 fieldmap.yaml 머리말).
    // 행 단위 from 이 있으면 이 폼의 모든 목적의 reads 에 있는 목록(list) 키이고 셀의 from 은 그 줄(item)의 키, 없으면 셀의 from 은 초안 칸(fields)의 key 다.
    const rows = isObj(fm.rows) ? fm.rows : {};
    if ('rows' in fm && !isObj(fm.rows)) at(`${w}/fieldmap.yaml`, 'rows 는 이름: { from, add, probe, cell, cells } 꼴이어야 합니다');
    for (const [name, r] of Object.entries(rows)) {
      const rw = `${w}/fieldmap.yaml rows.${name}`;
      if (!isObj(r)) { at(rw, '{ from, add, probe, cell, cells } 꼴이어야 합니다'); continue; }
      if (!draftKeys.length) at(rw, 'rows 는 목적이 있는 폼에서만 씁니다');
      for (const k of ['add', 'probe', 'cell']) if (!isStr(r[k])) at(rw, `${k}(selector)가 없습니다`);
      if (isStr(r.cell) && !(r.cell.includes('{nn}') && r.cell.includes('{cell}'))) at(rw, 'cell 에는 {nn}(행 번호)과 {cell}(셀 이름)이 들어야 합니다');
      if (!isObj(r.cells) || !Object.keys(r.cells).length) at(rw, 'cells(셀 이름 → { from, digits })가 비어 있습니다');
      if ('from' in r && !isStr(r.from)) at(rw, 'from 은 초안의 목록 칸(reads 의 list) 이름이어야 합니다');
      const cellKeys = f.purposes.map((p, i) => {
        if (!isStr(r.from)) return draftKeys[i];
        const l = list(p.purpose?.reads).find((k) => k?.key === r.from && typeOf(k) === 'list');
        if (!l) { at(rw, `from 의 ${r.from} 가 ${p.id}/purpose.yaml 의 reads 에 목록(list)으로 없습니다`); return null; }
        return new Set(list(l.item).map((x) => x?.key));
      });
      for (const [cell, c] of Object.entries(isObj(r.cells) ? r.cells : {})) {
        const cw = `${rw}.cells.${cell}`;
        if (!isObj(c) || !isStr(c.from)) { at(cw, '{ from, digits } 꼴이어야 합니다'); continue; }
        if ('digits' in c && typeof c.digits !== 'boolean') at(cw, 'digits 는 true·false 여야 합니다');
        cellKeys.forEach((keys, i) => {
          if (keys && !keys.has(c.from)) at(cw, `${c.from} 가 ${f.purposes[i].id}/purpose.yaml 의 ${isStr(r.from) ? `reads ${r.from} 의 item` : 'fields'} 에 없습니다`);
        });
      }
    }
    // 칸이 정해진 폼(초안의 칸을 넣는 source: draft 나 표(rows)가 있는 폼)은 그 초안이 있는 갈래에서만 고를 수 있어야 한다 — only 가 없으면 다른 갈래의 양식 칸에도 서고(src/gongmun.js formsFor),
    // 그 갈래의 초안에는 이 칸들이 없어 빈 양식이 된다(2026-10-17 Codex 검토).
    const fixed = Object.values(fm.fields || {}).some((x) => x?.source === 'draft') ? 'source: draft 칸이 있는 폼' : Object.keys(rows).length ? '표(rows)가 있는 폼' : '';
    if (fixed && !Array.isArray(m.only)) at(`${w}/manifest.yaml`, `칸이 정해진 폼(${fixed})은 only(이 폼을 고를 수 있는 갈래)를 적어야 합니다`);
    for (const p of f.purposes) {
      const pw = `${w}/purposes/${p.id}`;
      const pu = p.purpose || {};
      if (pu.purpose_id !== p.id) at(`${pw}/purpose.yaml`, `purpose_id(${pu.purpose_id})가 폴더 이름과 다릅니다`);
      if (purposeIds.has(p.id)) at(pw, '같은 목적이 두 폼에 있습니다');
      purposeIds.add(p.id);
      for (const k of ['label', 'title', 'rule_key', 'document_setting']) if (!isStr(pu[k])) at(`${pw}/purpose.yaml`, `${k} 가 비어 있습니다`);
      if (pu.limit !== null && !(Number.isFinite(pu.limit) && pu.limit > 0)) at(`${pw}/purpose.yaml`, 'limit 는 양의 금액이나 null 이어야 합니다');
      if (typeof pu.account !== 'string') at(`${pw}/purpose.yaml`, 'account 는 글이어야 합니다(없으면 빈 글)');
      if ('project' in pu && typeof pu.project !== 'boolean') at(`${pw}/purpose.yaml`, 'project 는 true·false 여야 합니다(false 면 과제를 고르지 않는다)');
      const fields = Array.isArray(pu.fields) ? pu.fields : [];
      if (!fields.length) at(`${pw}/purpose.yaml`, 'fields 가 비어 있습니다');
      const keys = fields.map((x) => x?.key);
      fields.forEach((x, i) => {
        const fw = `${pw}/purpose.yaml fields[${i}]${isStr(x?.key) ? `(${x.key})` : ''}`;
        if (!isStr(x?.key) || !isStr(x?.label)) at(fw, 'key·label 이 있어야 합니다');
        if (!FIELD_TYPES.has(typeOf(x))) at(fw, `모르는 type ${x?.type} — ${[...FIELD_TYPES].join('·')}`);
        if (x?.type === 'choice' && !(Array.isArray(x.options) && x.options.length && x.options.every(isStr))) at(fw, 'choice 는 options 가 있어야 합니다');
        if (!FROMS.has(x?.from)) at(fw, `from 은 ${[...FROMS].join('·')} 가운데 하나여야 합니다(지금 ${x?.from})`);
        // read·write·example 은 Claude 에게 가는 글이다 — 그 글이 가지 않는 칸에 적으면 아무 데도 가지 않아 고친 사람이 속는다.
        if (x?.from === 'document' && !isStr(x.read)) at(fw, 'from: document 칸은 read(읽는 법 — Claude 에게 가는 지시문)가 있어야 합니다');
        if (x?.from === 'write' && !isStr(x.write)) at(fw, 'from: write 칸은 write(쓰는 법 — Claude 에게 가는 지시문)가 있어야 합니다');
        if (x && x.from !== 'document' && 'read' in x) at(fw, 'read 는 from: document 칸에만 씁니다 — 이 칸은 문서에서 읽지 않아 Claude 에게 가지 않습니다');
        if (x && !PROMPTED.has(x.from)) for (const k of ['write', 'example']) if (k in x) at(fw, `${k} 는 from: document·write 칸에만 씁니다 — 이 칸의 값은 Claude 가 정하지 않습니다`);
        if (x && 'write' in x && !isStr(x.write)) at(fw, 'write 가 비어 있습니다');
        if (x && 'example' in x) { const bad = exampleProblem(x); if (bad) at(fw, bad); }
        if (x && 'online' in x && !(x.key === 'mode' && list(x.online).length && x.online.every(isStr))) at(fw, 'online 은 교육 구분(mode) 칸의 말 목록이어야 합니다');
        if (x && 'beside' in x && !(typeOf(x) === 'choice' && list(x.options).length === 2 && x.beside !== x.key && keys.includes(x.beside))) {
          at(fw, `beside(${x.beside})는 선택지가 둘인 choice 칸이 다른 칸의 key 를 가리켜야 합니다`);
        }
        if (x && 'required' in x) at(fw, 'fields 에는 required 대신 need(남은 것에 뜨는 이름)를 씁니다');
        if (x && 'need' in x && !isStr(x.need)) at(fw, 'need 는 남은 것에 뜨는 이름(글)이어야 합니다');
        if (x && 'max' in x && !(Number.isFinite(x.max) && x.max > 0)) at(fw, 'max 는 양의 수여야 합니다');
        if (x && 'not_before' in x) {
          const to = fields.find((f) => f?.key === x.not_before);
          if (typeOf(x) !== 'date' || typeOf(to) !== 'date' || to === x) at(fw, `not_before(${x.not_before})는 날짜 칸이 다른 날짜 칸의 key 를 가리켜야 합니다`);
        }
      });
      if (new Set(keys).size !== keys.length) at(`${pw}/purpose.yaml`, 'fields 의 key 가 겹칩니다');
      // 문서 읽기 — 이 갈래에 넣는 문서·규칙, 칸에 없이 더 읽는 것(reads), 견적서 오리기(quote_crop).
      const rd = pu.reading;
      if (!isObj(rd) || !isStr(rd.docs)) at(`${pw}/purpose.yaml`, 'reading.docs(이 갈래에 넣는 문서)가 비어 있습니다');
      if (isObj(rd) && !(Array.isArray(rd.rules) && rd.rules.every(isStr))) at(`${pw}/purpose.yaml`, 'reading.rules 는 글의 목록이어야 합니다(없으면 [])');
      const reads = list(pu.reads);
      if ('reads' in pu && !Array.isArray(pu.reads)) at(`${pw}/purpose.yaml`, 'reads 는 { key, type, read } 의 목록이어야 합니다');
      for (const k of reads) checkReadKey(at, `${pw}/purpose.yaml reads`, k);
      // 에이전트의 답은 목록 칸을 제 이름의 키로 받는다 — 답의 공통 키(set·clear·title·body·reply)와 겹치면 안 된다.
      for (const k of reads) if (typeOf(k) === 'list' && AGENT_RESERVED.has(k?.key)) at(`${pw}/purpose.yaml reads`, `목록 칸의 key ${k.key} 는 에이전트 답의 키와 겹칩니다 — 다른 이름으로`);
      const crop = pu.quote_crop;
      if (crop != null) {
        const cw = `${pw}/purpose.yaml quote_crop`;
        if (!isObj(crop)) at(cw, '{ when, keep, drop, read } 꼴이어야 합니다');
        else {
          if (!isStr(crop.when)) at(cw, 'when(오리는 때)이 비어 있습니다');
          if (!(list(crop.keep).length && crop.keep.every(isStr))) at(cw, 'keep(오린 칸에 꼭 들어갈 것)은 글의 목록이어야 합니다');
          if (!list(crop.drop).every(isStr)) at(cw, 'drop(넣지 않을 것)은 글의 목록이어야 합니다');
          if ('read' in crop && !isStr(crop.read)) at(cw, 'read 가 비어 있습니다');
        }
      }
      // 읽는 키는 한 답 안에서 겹치면 안 된다 — 공통 키·문서에서 읽는 칸·reads·오릴 칸.
      const docKeys = fields.filter((x) => x?.from === 'document').map((x) => x.key);
      dupes(at, `${pw}/purpose.yaml 의 읽는 키(reading.yaml 공통 키 포함)`, [...commonKeys.filter((k) => k !== qa?.key), ...docKeys, ...reads.map((k) => k?.key), ...(crop ? [qa?.key] : [])]);
      const rule = delegation.rules?.[pu.rule_key];
      if (!rule) at(`${pw}/purpose.yaml`, `rule_key ${pu.rule_key} 가 delegation.yaml 에 없습니다`);
      if (rule?.basis === 'amount' && !keys.includes(pu.amount_field)) at(`${pw}/purpose.yaml`, `금액 기준 전결이라 amount_field(${pu.amount_field})가 fields 에 있어야 합니다`);
      if (rule?.basis === 'division') {
        const df = fields.find((x) => x?.key === rule.division_field);
        if (!df) at(`${pw}/purpose.yaml`, `구분 기준 전결이라 ${rule.division_field} 칸이 있어야 합니다`);
        else if (!Object.keys(rule.divisions || {}).every((d) => (df.options || []).includes(d))) at(`${pw}/purpose.yaml`, `${rule.division_field} 칸의 options 가 divisions 를 다 담지 않습니다`);
      }
      if (pu.amount_field != null && !keys.includes(pu.amount_field)) at(`${pw}/purpose.yaml`, `amount_field(${pu.amount_field})가 fields 에 없습니다`);
      if (!(pu.document_setting in (settings.profiles || {}))) at(`${pw}/purpose.yaml`, `document_setting ${pu.document_setting} 가 settings.yaml profiles 에 없습니다`);
      const b = p.body || {};
      if (!isStr(b.title) || !isStr(b.body)) at(`${pw}/body_spec.yaml`, 'title 과 body 가 있어야 합니다');
      // 틀의 자리 — from 은 초안의 칸(fields·reads), 목록 자리의 from 은 그 줄의 키.
      const bw = `${pw}/body_spec.yaml`;
      const draftKeys = new Set([...keys, ...reads.map((k) => k?.key)]);
      const listKeys = new Set(reads.filter((k) => typeOf(k) === 'list').map((k) => k.key));
      if (!isObj(b.vars)) at(bw, 'vars 는 이름: { from, show, desc } 꼴이어야 합니다');
      for (const [name, v] of Object.entries(isObj(b.vars) ? b.vars : {})) {
        if (COMMON_VARS.includes(name) || TPL_MARKS.has(name)) at(`${bw} vars.${name}`, '공통 자리와 이름이 같습니다');
        checkVar(at, `${bw} vars.${name}`, v, draftKeys, listKeys);
      }
      if ('lists' in b && !isObj(b.lists)) at(bw, 'lists 는 이름: { from, desc, vars } 꼴이어야 합니다');
      for (const [name, l] of Object.entries(isObj(b.lists) ? b.lists : {})) {
        const lw = `${bw} lists.${name}`;
        if (!isObj(l) || !listKeys.has(l.from)) { at(lw, `from(${l?.from})은 reads 의 목록(list) 칸이어야 합니다`); continue; }
        if (!isStr(l.desc)) at(lw, 'desc 가 비어 있습니다');
        const itemKeys = new Set(list(reads.find((k) => k.key === l.from).item).map((x) => x?.key));
        if (!isObj(l.vars) || !Object.keys(l.vars).length) at(lw, 'vars(줄 안의 자리)가 비어 있습니다');
        // instead — 이 목록에 줄이 있으면 비울 다른 목록(구독 줄이 있으면 품목은 적지 않는다, 2026-12-23).
        if ('instead' in l && !(isStr(l.instead) && l.instead !== name && isObj(b.lists[l.instead]))) at(`${lw}.instead`, 'instead 는 같은 틀의 다른 목록 이름이어야 합니다');
        // group — 같은 값의 줄을 한 줄로 묶는다(자문 건 → 자문위원마다 한 줄, 2026-12-19). 줄의 키 목록이고, 묶은 목록에서만 rows·sum 을 쓴다.
        if ('group' in l && !(Array.isArray(l.group) && l.group.length && l.group.every((k) => itemKeys.has(k)))) at(`${lw}.group`, 'group 은 그 줄의 키(item) 목록이어야 합니다');
        for (const [n, v] of Object.entries(isObj(l.vars) ? l.vars : {})) {
          checkVar(at, `${lw}.vars.${n}`, v, itemKeys, new Set(), { needDesc: false, orKeys: new Set([...itemKeys, ...draftKeys]) });
          if (GROUP_SHOWS.has(v?.show) && !('group' in l)) at(`${lw}.vars.${n}`, `show ${v.show} 는 group 이 있는 목록에서만 씁니다`);
        }
      }
      for (const [name, v] of Object.entries(isObj(b.vars) ? b.vars : {})) if (GROUP_SHOWS.has(v?.show)) at(`${bw} vars.${name}`, `show ${v.show} 는 group 이 있는 목록에서만 씁니다`);
      // detail — 본문 표에서 뺀 세부내역을 붙이는 첨부 한 줄의 이름(자문 세부내역, 2026-12-19). 있으면 글이어야 한다.
      if ('detail' in b && !isStr(b.detail)) at(`${bw} detail`, '첨부 한 줄의 이름(글)이어야 합니다');
      const outer = new Set([...COMMON_VARS, ...Object.keys(isObj(b.vars) ? b.vars : {})]);
      const lists = Object.fromEntries(Object.entries(isObj(b.lists) ? b.lists : {}).map(([n, l]) => [n, { vars: isObj(l?.vars) ? l.vars : {} }]));
      for (const part of ['title', 'body']) for (const bad of templateProblems(b[part] || '', outer, lists)) at(`${bw} ${part}`, bad);
      // after — 일이 끝난 뒤에 쓰는 공문의 틀(자문 후, 2026-12-17). 자리는 위와 같고 attach 는 그때의 첨부 한 줄이다.
      if ('after' in b) {
        if (!isObj(b.after) || !['title', 'body', 'attach'].every((k) => isStr(b.after[k]))) at(`${bw} after`, 'title·body·attach 가 있어야 합니다');
        else for (const part of ['title', 'body']) for (const bad of templateProblems(b.after[part], outer, lists)) at(`${bw} after.${part}`, bad);
        // personal — 앞 공문(자문 전)이 없을 때 더하는 첨부 한 줄(자문 후 공문의 개인 서류 통합본, 2026-12-19). 있으면 글이어야 한다.
        if (isObj(b.after) && 'personal' in b.after && !isStr(b.after.personal)) at(`${bw} after.personal`, '첨부 한 줄의 이름(글)이어야 합니다');
      }
      // 사유 쓰기 — write 가 있는 칸이 있으면 '품의할 것' 줄(writing.context — 틀과 같은 꼴, 자리 이름도 같다)이 있어야 하고, 사유 칸(from: write)은 하나다.
      const writes = fields.filter((x) => x && 'write' in x);
      const wr = pu.writing;
      if (writes.length) {
        if (fields.filter((x) => x?.from === 'write').length !== 1) at(`${pw}/purpose.yaml`, '과제 내용으로 쓰는 칸(from: write — 사유)은 하나여야 합니다');
        if (!isObj(wr) || !isStr(wr.context)) at(`${pw}/purpose.yaml`, 'writing.context(Claude 에게 보여 줄 품의할 것)가 비어 있습니다');
        else for (const bad of templateProblems(wr.context, outer, lists)) at(`${pw}/purpose.yaml writing.context`, bad);
        if (isObj(wr) && !(Array.isArray(wr.rules) && wr.rules.every(isStr))) at(`${pw}/purpose.yaml`, 'writing.rules 는 글의 목록이어야 합니다(없으면 [])');
        dupes(at, `${pw}/purpose.yaml 의 쓰는 키(writing.yaml 공통 키 포함)`, [...writes.map((x) => x.key), ...list(writing.after).map((k) => k?.key)]);
      } else if (wr != null) at(`${pw}/purpose.yaml`, 'writing 이 있는데 write 가 있는 칸이 없습니다');
      const a = p.attach || {};
      for (const k of ['doc', 'ask', 'more']) if (!isStr(a[k])) at(`${pw}/attach_rules.yaml`, `${k} 가 비어 있습니다`);
      if (!keys.includes(a.who)) at(`${pw}/attach_rules.yaml`, `who(${a.who})는 첨부 이름에 붙일 초안 칸 — purpose.yaml 의 fields key 여야 합니다`);
      if (!Array.isArray(a.need) || a.need.some((d) => !isStr(d?.label) || !isStr(d?.more))) at(`${pw}/attach_rules.yaml`, 'need 는 {label, more} 의 목록이어야 합니다');
      if (!a.parts || typeof a.parts !== 'object' || Object.values(a.parts).some((v) => !isStr(v))) at(`${pw}/attach_rules.yaml`, 'parts 는 종류: 이름 꼴이어야 합니다');
      if (p.mail) {
        const mailVars = p.id === 'consult' ? new Set([...outer, '자문위원명', '자문위원직급']) : outer;
        checkMail(at, `${pw}/${MAIL_FILE}`, p.mail, p.mailFiles || {}, mailVars, lists);
      }
    }
  }
  if (!purposeIds.size) errors.push('목적(purposes)이 하나도 없습니다');
  for (const f of forms) for (const id of list(f.manifest?.only)) if (isStr(id) && !purposeIds.has(id)) at(`${f.unit}/forms/${f.slug}/manifest.yaml`, `only 의 ${id} 는 없는 목적입니다`);
  return errors;
}

/* ------------------------------------------------------------ 문서 읽기의 지시문 */

/** 레시피의 형 → input.yaml 의 형(src/input.js 가 지시문·스키마·관문을 만든다). money 는 원 단위 수, time 은 HH:MM 글이다(초안이 꼴을 다시 맞춘다). */
const SPEC_TYPE = { text: 'string', time: 'string', money: 'number', number: 'number', date: 'date', choice: 'enum', list: 'list' };
const sentence = (s) => String(s).replace(/\s+/g, ' ').trim().replace(/[.。]?$/, '.');
const exampleText = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
/** 끝 글자에 받침이 있는가(한글만 — 모르면 없다고 본다). */
const batchim = (w) => { const c = String(w).trim().at(-1)?.charCodeAt(0) ?? 0; return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 !== 0; };

/** 읽는 키 하나 → input.yaml 꼴의 칸. 설명(desc)은 read 에 예시를 붙인 것 — 그대로 Claude 에게 간다. */
function specField(k) {
  const type = typeOf(k);
  const read = String(k.read).replace(/\s+/g, ' ').trim();
  const desc = 'example' in k ? `${sentence(read)} 예: ${exampleText(k.example)}` : read;
  const out = { type: SPEC_TYPE[type], desc };
  if (k.required) out.required = true;
  if (type === 'choice') out.values = [...k.options];
  if (type === 'money' || type === 'number') {
    out.min = 0;
    if (k.max != null) out.max = k.max;
  }
  if (type === 'text') out.max = k.max ?? (k.area ? 1000 : 200);
  if (type === 'time') out.max = 5;
  if (type === 'list') {
    out.max = k.max ?? 30;
    out.item = Object.fromEntries(k.item.map((x) => [x.key, specField(x)]));
  }
  return out;
}

/** 견적서로 오릴 칸 — 공통 꼴(reading.yaml quote_area)에 갈래의 quote_crop(오리는 때·꼭 들어갈 것·넣지 않을 것·잡는 법)을 붙인다. */
function cropField(qa, crop) {
  const read = [
    sentence(qa.read), sentence(`오리는 때: ${crop.when}`), sentence(`오린 칸에 꼭 들어갈 것: ${crop.keep.join('·')}`),
    crop.drop?.length ? sentence(`넣지 않을 것: ${crop.drop.join('·')}`) : '', crop.read ? sentence(crop.read) : '',
  ].filter(Boolean).join(' ');
  return specField({ ...qa, read });
}

/**
 * 갈래 하나의 문서 읽기 작업(input.yaml 의 작업과 같은 꼴 — gongmun.<목적>). 키의 차례는 reading.yaml before → 문서에서 읽는 칸 → reads →
 * 오릴 칸 → after 다. 종료일이 시작일보다 앞서면(not_before) 종료일만 비우고 알린다.
 */
export function taskOf(purpose, reading) {
  const docFields = purpose.fields.filter((f) => f.from === 'document');
  const fields = Object.fromEntries([
    ...list(reading.before).map((k) => [k.key, specField(k)]),
    ...docFields.map((f) => [f.key, specField(f)]),
    ...list(purpose.reads).map((k) => [k.key, specField(k)]),
    ...(purpose.quote_crop ? [[reading.quote_area.key, cropField(reading.quote_area, purpose.quote_crop)]] : []),
    ...list(reading.after).map((k) => [k.key, specField(k)]),
  ]);
  const label = (key) => purpose.fields.find((f) => f.key === key)?.label || key;
  const checks = docFields.filter((f) => f.not_before).map((f) => {
    const [to, from] = [label(f.key), label(f.not_before)];
    return {
      left: f.not_before, op: '<=', right: f.key, drop: f.key,
      message: `${purpose.label} ${to}${batchim(to) ? '이' : '가'} ${from}보다 앞서 ${to}${batchim(to) ? '은' : '는'} 뺐습니다`,
    };
  });
  return {
    title: `${purpose.title}에 넣을 문서 읽기 — ${purpose.reading.docs}`,
    kinds: [purpose.id],
    consumer: { module: 'src/gongmun.js', export: 'fromRecord' },
    next: 'src/gongmun.js fromRecord 가 초안으로 바꾼다 → 사용자가 과제를 고르고 칸을 고친다 → compose 가 틀에 넣어 제목·본문을 만든다',
    role: String(reading.role).replace(/\s+/g, ' ').trim().replaceAll('{품의}', purpose.title).replaceAll('{문서}', purpose.reading.docs),
    fields,
    ...(checks.length ? { checks } : {}),
    rules: [...reading.rules, ...purpose.reading.rules].map((r) => String(r).replace(/\s+/g, ' ').trim()),
  };
}

/* ------------------------------------------------------------ 사유 쓰기·공문 설정 채우기의 지시문 */

/**
 * 갈래 하나의 사유 쓰기 작업(gongmunReason.<목적>). 출력 키는 write 가 있는 칸(사유 — from: write, 그리고 다듬어 쓰는 용도·목적)이고 키 이름이
 * 초안 칸의 key 다. 사유 칸은 꼭 있어야 한다 — 없는 답은 버린다.
 */
export function writeTaskOf(purpose, writing) {
  const writes = purpose.fields.filter((f) => isStr(f.write));
  const names = writes.map((f) => f.label).join('·');
  return {
    title: `${purpose.title}의 ${names} 쓰기`,
    kinds: [purpose.id],
    consumer: { module: 'src/gongmun.js', export: 'applyReason' },
    next: 'src/gongmun.js applyReason 이 초안의 칸에 넣는다 → 사용자가 고친다 → compose 가 본문에 넣는다',
    role: String(writing.role).replace(/\s+/g, ' ').trim().replaceAll('{품의}', purpose.title).replaceAll('{칸}', names),
    fields: Object.fromEntries([
      ...writes.map((f) => [f.key, specField({ ...f, read: f.write, required: f.from === 'write' })]),
      ...list(writing.after).map((k) => [k.key, specField({ ...k, read: k.write })]),
    ]),
    rules: [...writing.rules, ...purpose.writing.rules].map((r) => String(r).replace(/\s+/g, ' ').trim()),
  };
}

/** 에이전트가 고칠 수 있는 칸 하나의 뜻 한 줄 — "칸 key(이름 — 꼴): 뜻". 뜻은 write(없으면 read, 그것도 없으면 agent.yaml 의 from 말)다. */
function agentFieldLine(f, agent) {
  const type = typeOf(f);
  const shape = { money: '금액(원) — 숫자만', number: '수', date: '날짜 YYYY-MM-DD', time: '시각 HH:MM' }[type]
    || (type === 'choice' ? `${f.options.map((o) => `"${o}"`).join(' | ')} 가운데 하나` : '글');
  const what = isStr(f.write) ? f.write : isStr(f.read) ? f.read : agent.from[f.from] || '';
  const text = String(what).replace(/\s+/g, ' ').trim();
  const example = 'example' in f ? ` 예: ${exampleText(f.example)}` : '';
  return `칸 ${f.key}(${f.label || f.key} — ${shape})${text ? `: ${sentence(text)}` : ''}${example}`;
}

/**
 * 갈래 하나의 에이전트 작업(gongmunAgent.<목적> — 2026-12-23 사용자 지정: 채팅 칸이 초안의 모든 칸과 공문을 읽고 고친다). 출력 키는
 * set(고칠 칸의 목록 — key 는 fields 와 reads 가운데 목록이 아닌 칸 모두) · clear(비울 칸) · reads 의 목록 칸(표 전체를 다시 적는다) · title · body · reply.
 * 칸을 키 하나씩으로 두지 않고 목록 하나로 받는다 — 칸이 스무 개를 넘는 갈래(구매의뢰·외부활동)도 답의 꼴이 작다. 값은 글로 받아 src/gongmun.js applyAgent 가 칸의 형으로 바꾼다.
 * 칸마다의 뜻은 규칙 뒤에 한 줄씩 붙는다.
 */
export function agentTaskOf(purpose, agent) {
  const scalars = [...purpose.fields, ...list(purpose.reads).filter((k) => typeOf(k) !== 'list')];
  const lists = list(purpose.reads).filter((k) => typeOf(k) === 'list');
  const keys = scalars.map((f) => f.key);
  const flat = (s) => String(s).replace(/\s+/g, ' ').trim();
  return {
    title: `${purpose.title} 에이전트 — 채팅으로 초안의 칸과 공문을 고친다`,
    kinds: [purpose.id],
    consumer: { module: 'src/gongmun.js', export: 'applyAgent' },
    next: 'src/gongmun.js applyAgent 가 고칠 칸을 초안에 넣는다(값을 칸의 형으로 바꾼다) → 패널이 제목·본문을 고친 글로 두고 답을 채팅 칸에 보인다 → 사용자가 칸에서 확인한다',
    role: flat(agent.role).replaceAll('{품의}', purpose.title),
    fields: {
      set: {
        type: 'list', desc: flat(agent.keys.set), max: agent.max.set,
        item: {
          key: { type: 'enum', desc: flat(agent.keys.set_key), required: true, values: keys },
          value: { type: 'string', desc: flat(agent.keys.set_value), required: true, max: agent.max.value },
        },
      },
      clear: { type: 'tags', desc: flat(agent.keys.clear), values: keys },
      ...Object.fromEntries(lists.map((k) => [k.key, specField({ ...k, read: `${sentence(k.read)} 고칠 때만 표 전체를 다시 적고, 그대로 두면 null 입니다.`, required: false })])),
      title: { type: 'string', desc: flat(agent.keys.title), max: agent.max.title },
      body: { type: 'string', desc: flat(agent.keys.body), max: agent.max.body },
      reply: { type: 'string', desc: flat(agent.keys.reply), required: true, max: agent.max.reply },
    },
    rules: [...agent.rules.map(flat), ...scalars.map((f) => agentFieldLine(f, agent))],
  };
}

/** 공문 설정 채우기 작업(gongmunSetup) — 부분 수정이다(말하지 않은 칸은 빠진다). */
export function setupTaskOf(setup) {
  return {
    title: '공문 공문 설정(과제·과제책임자·과제 별명·연구기간·부서장) 조각',
    kinds: ['gongmun'],
    partial: true,
    consumer: { module: 'src/gongmun.js', export: 'mergeSetup' },
    next: 'src/gongmun.js mergeSetup 이 공문 설정에 얹는다 → 사용자가 공문 설정 칸에서 확인한다(저장은 패널이 한다)',
    role: String(setup.role).replace(/\s+/g, ' ').trim(),
    fields: Object.fromEntries(setup.keys.map((k) => [k.key, specField(k)])),
    rules: setup.rules.map((r) => String(r).replace(/\s+/g, ' ').trim()),
  };
}

/** 확장이 쓰는 꼴로 — 목적이 있는 폼이 앞이고(그끼리는 manifest 의 order 차례), 폼 안의 갈래 차례는 manifest 의 purposes 차례다. */
export function buildRecipe(raw) {
  const order = (f) => (Number.isFinite(f.manifest.order) ? f.manifest.order : Infinity);
  const forms = [...raw.forms].sort((a, b) => (b.purposes.length > 0) - (a.purposes.length > 0) || order(a) - order(b) || a.unit.localeCompare(b.unit));
  const docType = list(raw.reading.before).concat(list(raw.reading.after)).find((k) => k.key === 'docType');
  const out = {
    forms: {}, order: [], purposes: {}, delegation: raw.delegation, settings: raw.settings, vars: raw.vars.common,
    docNames: docType?.names || {}, tasks: { gongmunSetup: setupTaskOf(raw.setup) },
  };
  for (const f of forms) {
    const m = f.manifest;
    out.forms[m.form_id] = {
      id: m.form_id, label: m.label, unit: f.unit, slug: f.slug, ...(m.only ? { only: [...m.only] } : {}), anchor: f.fieldmap.anchor, fields: f.fieldmap.fields,
      // 표(구매요청서의 구매 물품·예산 내역) — 칸 지도의 rows 그대로(이름 → { from?, add, probe, cell, cells }). 없으면 빈 것.
      // src/gongmun.js writePlan 이 초안으로 plan.rows 를 만들고 src/gmwrite.js 가 행을 세워 넣는다.
      rows: f.fieldmap.rows || {},
    };
    for (const id of m.purposes || []) {
      const p = f.purposes.find((x) => x.id === id);
      const { purpose_id: _id, fields, reads = [], reading, quote_crop: crop = null, writing = null, ...rest } = p.purpose;
      out.order.push(id);
      out.purposes[id] = {
        id, form: m.form_id, ...rest, fields, reads, reading, quote_crop: crop, writing,
        template: { title: p.body.title, body: p.body.body },
        ...(p.body.after ? { after: { title: p.body.after.title, body: p.body.after.body, attach: p.body.after.attach, ...(p.body.after.personal ? { personal: p.body.after.personal } : {}) } } : {}),
        vars: p.body.vars, lists: p.body.lists || {}, ...(p.body.detail ? { detail: p.body.detail } : {}),
        attach: { doc: p.attach.doc, ask: p.attach.ask, more: p.attach.more, need: p.attach.need, parts: p.attach.parts, who: p.attach.who },
        // 메일 틀(mail.yaml)이 있는 목적만 — 고정 첨부는 저장소 안의 경로(path — 이 PC 의 저장소 위치를 앞에 붙여 Outlook MCP 에 넘긴다)와 크기.
        ...(p.mail ? { mail: {
          subject: p.mail.subject, body: p.mail.body, bodyType: p.mail.body_type || 'text', cc: list(p.mail.cc).map((c) => c.trim()),
          ...(p.mail.submission ? { submission: p.mail.submission, webSubmission: p.mail.web_submission } : {}),
          files: list(p.mail.files).map((name) => ({ name, path: `${p.mailDir}/${name}`, size: p.mailFiles[name] })), draft: p.mail.draft === true,
        } } : {}),
      };
      out.tasks[`gongmun.${id}`] = taskOf(out.purposes[id], raw.reading);
      if (writing) out.tasks[`gongmunReason.${id}`] = writeTaskOf(out.purposes[id], raw.writing);
      out.tasks[`gongmunAgent.${id}`] = agentTaskOf(out.purposes[id], raw.agent);
    }
  }
  return out;
}

/** 레시피를 읽고 검사해 확장이 쓰는 꼴로. 틀린 레시피는 무엇이 틀렸는지 적어 던진다. */
export function build(root = ROOT) {
  const raw = readRecipe(root);
  const errors = checkRecipe(raw);
  if (errors.length) throw new Error(`공문 레시피(recipes/gongmun)가 틀렸습니다:\n- ${errors.join('\n- ')}`);
  const out = buildRecipe(raw);
  // 만든 읽기 작업도 input.yaml 의 작업과 같은 검사를 지난다 — 지시문·스키마·관문이 같은 꼴을 읽는다.
  const specErrors = checkSpec({ tasks: out.tasks });
  if (specErrors.length) throw new Error(`공문 레시피의 문서 읽기 작업이 틀렸습니다:\n- ${specErrors.join('\n- ')}`);
  return out;
}

/** 레시피 폴더를 읽어 src/gmrecipe.js 의 글을 만든다. */
export function render(root = ROOT) {
  return '// 생성물 — 고치지 않는다. recipes/gongmun 을 고치고 `node tools/gen-gongmun.mjs` 를 돌린다.\n'
    + `export const RECIPE = ${JSON.stringify(build(root), null, 2)};\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--prompt')) {
  // 지시문 전문 — 레시피에서 바로 만든다. 글로 바꾸는 것은 확장과 같은 함수(src/input.js 의 promptOf)다.
  // --prompt <갈래>(문서 읽기) · --prompt <갈래> reason(사유 쓰기) · --prompt <갈래> agent(에이전트) · --prompt setup(공문 설정 채우기)
  const [what, how] = process.argv.slice(process.argv.indexOf('--prompt') + 1);
  let recipe;
  try { recipe = build(); } catch (err) { console.error(err.message); process.exit(1); }
  const task = recipe.tasks[what === 'setup' ? 'gongmunSetup' : how === 'reason' ? `gongmunReason.${what}` : how === 'agent' ? `gongmunAgent.${what}` : `gongmun.${what}`];
  if (!task) {
    console.error(`갈래를 적어 주세요 — ${recipe.order.join(' · ')} (예: --prompt edu · --prompt edu reason · --prompt edu agent · --prompt setup)`);
    process.exit(1);
  }
  const { promptOf } = await import('../src/input.js');
  console.log(promptOf(task));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let next;
  try { next = render(); } catch (err) { console.error(err.message); process.exit(1); }
  const now = fs.existsSync(TARGET) ? fs.readFileSync(TARGET, 'utf8') : '';
  if (process.argv.includes('--check')) {
    if (now !== next) {
      console.error('src/gmrecipe.js 가 recipes/gongmun 과 어긋났습니다. `node tools/gen-gongmun.mjs` 를 돌리세요.');
      process.exit(1);
    }
    console.log('src/gmrecipe.js 는 레시피와 같습니다.');
  } else if (now === next) {
    console.log('src/gmrecipe.js — 바뀐 것 없음');
  } else {
    fs.writeFileSync(TARGET, next);
    console.log('src/gmrecipe.js 를 다시 만들었습니다.');
  }
}
