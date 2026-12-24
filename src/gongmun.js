// 공문(eclass 전자결재 품의) 작성의 순수 로직. 화면도 네트워크도 모른다 — 읽은 견적서·교육 안내문에서 무엇을 꺼내
// 어떤 틀(양식)에 넣을지, 결재선을 누구로 할지, 한도를 넘었는지만 정한다. 화면은 gongmunpanel.js 가, 문서 읽기는
// src/llm.js 의 gongmunSmart 가 한다.
//
// 원본은 krs-web-agents 의 ea_approval(연구업무추진품의 — eclass 전자결재 RealEANet 의 FORMID KR_EA_Research_Task)이다.
// 갈래(목적)마다의 이름·칸·제목·본문 틀·첨부, 폼의 칸 지도, 위임전결·문서설정은 원본처럼 레시피(recipes/gongmun — 유닛 → forms/<폼> →
// purposes/<목적>)에 두고, 생성기(tools/gen-gongmun.mjs)가 옮긴 src/gmrecipe.js 를 여기서 읽는다(2026-10-08 사용자 지정: "레시피구조로").
// 새 공문 창에 실제로 쓰는 것은 src/gmwrite.js 다 — 여기서는 무엇을 쓸지(writePlan)만 정한다.
//
// 갈래는 구매·교육·출장 셋이다(2026-10-07 사용자 지정). 셋 다 같은 문서 넣기(캡처·끌어다 놓기·붙여넣기·웹페이지 캡처)로 읽는다(2026-10-08 사용자 지정) —
// 출장은 행사·회의·학회 안내문·초청장(출장지·기간·목적)과 교통·숙박 견적서(예상경비)를 읽는다.
// 외부활동은 외부강의등 신고서(KR_Outside_Lecture_Report — 본문 없이 칸이 정해진 폼)로 쓴다(2026-10-15 사용자 지정: "외부활동이 외부강의등 신고서인데
// 이 양식대로 작성하도록") — 초안의 칸 하나가 신고서 칸 하나이고(writePlan 의 values.draft), 과제를 고르지 않는다.
// 구매의뢰는 총무팀에 보내는 구매요청서(KR_Purchase_Order — 역시 칸이 정해진 폼, 표 두 개)다(2026-10-17 사용자 지정: "구매 시 총무팀에 구매의뢰 하는 공문기능을
// 추가해줘. 그 의뢰서는 구매공문과 연동되어야 하고") — 구매 품의 초안에서 옮겨 만들고(orderFromPurchase), 비어 있는 칸은 orderAuto 가 채운다. 체크 칸(구매대상구분·
// 예산유형)은 칸 지도의 kind check, 구매 물품·예산 내역 표는 칸 지도의 rows 로 넣는다(writePlan 의 rows).
// 갈래마다 양식(eclass 양식·제목 틀·본문 틀)은 패널에서 보고 고친다(2026-10-07 사용자 지정 — "어떤 양식으로 할지는 거기서 보고 수정").

import { ORIGIN } from './config.js';
import { RECIPE } from './gmrecipe.js';
import { currentYear, yearsOf, fileLog, noteLogs, logLines, periodText, yearLabel, supportRefs, MAX_PROJECTS as RND_MAX_PROJECTS } from './rnd.js';
import { orderBudgetOf, acctRowFor, soleOrderRow } from './eacct.js';
import { feeSummary, isWritten, WRITTEN, WRITTEN_FEE } from './consultfee.js';
import { subLinesOf, isBuying, sumSubs, subDocLine, hasSubs, planName as subPlanName, VENDOR_SUFFIX, VAT_RATE } from './gmsubscribe.js';

/* ------------------------------------------------------------ 저장소 키 */

export const KIND_KEY = 'gongmunKind';
export const PRESET_KEY = 'gongmunPreset';
export const PROJECTS_KEY = 'gongmunProjects';
export const TEMPLATES_KEY = 'gongmunTemplates';
export const DRAFT_KEY = 'gongmunDraft';
/** R&D 과제마다 공문에만 쓰는 값(과제 개요·계정) — normalizeRndExtra. */
export const RND_EXTRA_KEY = 'gongmunRndExtra';

/**
 * 과제 한도 — R&D 탭과 같다(열 개). 처음에는 다섯 개였는데(2026-10-07 사용자 지정) 2026-10-10 사용자 지정("꼭 5개일 필요는 없어. 가끔 연장되거나
 * 겹치는 경우 몇개 더 있더라")으로 R&D 탭의 한도(src/rnd.js 의 MAX_PROJECTS)에 맞췄다 — 공문 설정의 과제는 R&D 탭이 처음 열릴 때 그대로 가져간다.
 */
export const MAX_PROJECTS = RND_MAX_PROJECTS;

/**
 * 갈래(목적) — 레시피의 purposes/<목적>/ 이다(recipes/gongmun/research-form/forms/research_task). 차례는 manifest 의 purposes 차례다.
 * limit 는 합계 한도(원, 없으면 null), account 는 계정의 기본값이다(과제에 계정을 적어 두면 그것이 이긴다).
 * doc 은 문서 없이 쓸 때의 첨부 한 줄, ask 는 문서 넣는 곳의 말, more 는 이미 읽은 초안에 더 넣을 때의 말이고(attach_rules.yaml),
 * needDocs 는 꼭 드는 첨부다 — 본문 ※ 첨부에 늘 적고, 읽은 파일에 빠졌으면 "남은 것"과 넣는 곳의 말이 그것을 짚는다(교육 — 견적서·교육 내용).
 */
export const KIND_ORDER = [...RECIPE.order];
/**
 * cut 은 견적서를 오리는 갈래다(레시피 purpose.yaml 에 quote_crop 이 있다 — 구매의 쇼핑몰 화면, 교육의 온라인 강의 페이지).
 * project 가 false 면 과제를 고르지 않는 갈래다(외부활동 — 외부강의등 신고서에는 과제 칸이 없고 결재선에 과제책임자 합의도 없다).
 */
export const KINDS = Object.fromEntries(KIND_ORDER.map((k) => {
  const p = RECIPE.purposes[k];
  const kind = {
    label: p.label, title: p.title, limit: p.limit, account: p.account, doc: p.attach.doc, ask: p.attach.ask, more: p.attach.more, cut: !!p.quote_crop,
    project: p.project !== false,
  };
  return [k, p.attach.need.length ? { ...kind, needDocs: p.attach.need } : kind];
}));

/**
 * 부서 구매 품의는 1,000만원까지(부가세 포함 합계)만 작성한다(2026-10-07 사용자 지정 100만원 이하 → 2026-10-29 "500만원 미만까지" → 2026-12-23 사용자 지정:
 * "1000만원 까지 구매작성할 수 있도록 해줘" — 레시피 purchase/purpose.yaml 의 limit). 한도를 넘으면 본문을 만들지 않는다. 품목 하나가 500만원 이상이면
 * 비교견적서가 꼭 든다(compareQuote).
 */
export const PURCHASE_LIMIT = KINDS.purchase.limit;

/**
 * eclass 전자결재 양식 — 레시피의 forms/<폼>/manifest.yaml. 본문을 넣는 양식(연구업무추진품의·기안문)과, 칸이 정해진 폼 가운데 칸 지도를 둔 것
 * (외부강의등 신고서 — 외부활동만, 구매요청서 — 구매의뢰만, only)이다. 목록에 없는 양식은 양식 ID 를 직접 적는다
 * (그 양식은 칸 지도가 없어 새 공문 창을 열기만 한다).
 */
export const FORMS = Object.values(RECIPE.forms).map((f) => ({ id: f.id, label: f.label, ...(f.only ? { only: [...f.only] } : {}) }));
export const DEFAULT_FORM = RECIPE.purposes[KIND_ORDER[0]].form;
/** 갈래의 양식 칸에서 고를 수 있는 양식 — only 가 있는 폼(외부강의등 신고서·구매요청서)은 그 갈래에서만. */
export const formsFor = (kind) => FORMS.filter((f) => !f.only || f.only.includes(kind));
/**
 * 칸이 정해진 폼인가 — 칸 지도가 있는데 본문(편집기) 칸이 없다(외부강의등 신고서·구매요청서). 그런 폼은 칸마다 넣으니 공문 탭의 본문은 미리보기일 뿐이다.
 * 칸 지도가 없는 양식(양식 ID 를 직접 적은 것)은 아니다.
 */
export const fieldForm = (formId) => !!RECIPE.forms[formId] && !RECIPE.forms[formId].fields.body;
/** 표(행추가 포스트백으로 줄을 세우는 반복 줄 — 구매요청서의 구매 물품·예산 내역)가 있는 폼인가(칸 지도의 rows). 작성 차례의 말에 쓴다. */
export const hasRows = (formId) => Object.keys(RECIPE.forms[formId]?.rows || {}).length > 0;

/* ------------------------------------------------------------ 양식(틀) */

// 본문 틀의 들여쓰기는 원본(ea_overview.yaml·body_spec.yaml)과 같다. `{이름}` 은 값으로 바뀌고, `{이름:은}` 은 값 뒤에
// 받침에 맞는 조사(은/는·이/가·을/를·과/와·으로/로)를 붙인다. `{이름?}` 이 있는 줄은 그 값이 비면 줄째 뺀다.
// `{{#품목}} … {{/품목}}` 은 품목마다 되풀이한다. `{차례}` 는 가·나·다… 를 차례로 매긴다 — 빠진 줄은 건너뛰고 잇는다.
// `{세부차례}` 는 (1)·(2)… 를 매기고 `{차례}` 줄마다 새로 센다(원본 연구공문의 '가. 과제 개요 / 나. … 내역 / (1) …' 꼴).
// 첨부 목록(`{첨부}`)은 읽은 파일마다 무슨 문서인지로 만든다(교육이면 교육 견적서·교육 내용 — 2026-10-07 사용자 지정).
//
// 교육·출장의 제목은 "[과제 별명] 수행을 위한 [교육|온라인교육|출장] 품의" 다(2026-10-07 사용자 지정). 본문은 원본 연구공문처럼
// '가. 과제 개요'(과제명·번호·연구기간·책임자 — 공문 설정의 과제 기본 내용)를 앞에 두고 '나.' 에 품의할 내용을 적는다.
// 구매도 '가. 과제 개요' 를 앞에 둔다(2026-10-16 사용자 지정 "구매양식에 과제 개요가 들어가 있질 않음" — 원본은 과제 개요를 빼는 lean 목적이었다). 제목은 "{품목요지} 구매 품의" 그대로.
// 틀의 원본은 레시피의 purposes/<목적>/body_spec.yaml 이다 — 이것이 양식 칸 메뉴의 [기본]이고, 갈래마다 등록한 내 양식은 브라우저에 따로 남는다(normalizeTemplates).
export const DEFAULT_TEMPLATES = Object.fromEntries(KIND_ORDER.map((k) => {
  const p = RECIPE.purposes[k];
  return [k, { form: p.form, title: p.template.title, body: p.template.body }];
}));

/**
 * 일을 마친 뒤의 공문(레시피 body_spec.yaml 의 after — 지금은 자문 후, 2026-12-17 사용자 지정: "공문이 자문요청 전/ 공문이 있고 자문완료 후 공문이 있거든").
 * 틀은 갈래와 따로 '<갈래>.after' 열쇠로 둔다 — 기본 틀도, 등록한 내 양식도 전·후가 섞이지 않는다.
 */
const afterOf = (kind) => RECIPE.purposes[kind]?.after || null;
export const templateKey = (kind, stage) => (stage === 'after' && afterOf(kind) ? `${kind}.after` : kind);
for (const k of KIND_ORDER) if (afterOf(k)) DEFAULT_TEMPLATES[templateKey(k, 'after')] = { form: RECIPE.purposes[k].form, title: afterOf(k).title, body: afterOf(k).body };
/**
 * 자문 후 공문의 첨부 줄 — 메일로 받은 자문의견서를 합친 PDF 하나(파일은 공문을 쓸 때 만든다). personal 이면(자문 전 공문이 없는 카드 — 2026-12-19 사용자 지정:
 * "자문전 공문이 없으면으면 수신받은 자문의견 및 개인정보를 공문에 함께 첨부해야 해.") 위원들의 개인 서류를 합친 PDF 한 줄(레시피 after.personal)을 더한다.
 */
export const afterAttach = (kind, { personal = false } = {}) => [{ label: afterOf(kind)?.attach || '', files: [] },
  ...(personal && afterOf(kind)?.personal ? [{ label: afterOf(kind).personal, files: [] }] : [])];

/**
 * 틀에 쓸 수 있는 이름 — 양식 칸 아래에 [적는 꼴, 뜻] 으로 보여 준다. 공통 이름(레시피 registries/vars.yaml)은 갈래마다 앞에 붙고, 갈래의 이름과
 * 목록은 body_spec.yaml 의 vars·lists 다.
 */
const COMMON_VARS = Object.entries(RECIPE.vars).map(([k, desc]) => [`{${k}}`, desc]);
const purposeVars = (p) => [
  ...Object.entries(p.vars).map(([k, v]) => [`{${k}}`, v.desc]),
  ...Object.entries(p.lists).map(([k, l]) => [`{{#${k}}} … {{/${k}}}`, `${l.desc} — 안에서 ${['번호', ...Object.keys(l.vars)].map((n) => `{${n}}`).join('·')}`]),
];
export const VARS = Object.fromEntries(KIND_ORDER.map((k) => [k, [...COMMON_VARS, ...purposeVars(RECIPE.purposes[k])]]));
/** 틀의 꾸밈 — 이름 뒤에 붙인다. */
export const VAR_MARKS = [
  ['{이름:은}', '받침에 맞춰 은/는 — 이/가·을/를·과/와·으로/로도 된다'], ['{이름?}', '값이 비면 그 줄을 뺀다'],
  ['{차례}', '가·나·다… 를 차례로 — 빠진 줄은 건너뛰고 잇는다'],
  ['{세부차례}', '(1)·(2)… 를 차례로 — {차례} 줄마다 새로 세고, 빠진 줄은 건너뛴다'],
  // 2026-12-14 자문 건 표("공문작성에서는 자문 내용을 테이블로 넣어줘") — 표의 칸과 표 줄.
  ['{이름~}', '값이 비면 그 자리만 비운다(줄은 둔다 — 표의 칸)'],
  ['| 머리 | 머리 |', '| 로 시작하는 줄은 표 — 이어진 줄이 한 표, 첫 줄은 머리(전자결재 본문에 표로 들어간다)'],
];

/**
 * 본문 틀 아래에 접지 않고 보이는 이름(필드명) — 무리마다 [적는 꼴, 뜻, 누르면 넣을 글](2026-10-25 사용자 지정: "어떤게 플레이스홀더로 있는지만
 * 아래 필드명을 주면 될듯"). 공통 → 갈래 → 목록마다(그 안에서 쓰는 이름) → 꾸밈. 꾸밈의 {이름:은}·{이름?} 은 꼴이라 넣을 글이 없다.
 */
export const VAR_GROUPS = Object.fromEntries(KIND_ORDER.map((k) => {
  const p = RECIPE.purposes[k];
  const one = (name, desc) => [`{${name}}`, desc || '', `{${name}}`];
  return [k, [
    { label: '공통', vars: Object.entries(RECIPE.vars).map(([name, desc]) => one(name, desc)) },
    { label: p.label, vars: Object.entries(p.vars).map(([name, v]) => one(name, v.desc)) },
    ...Object.entries(p.lists).map(([name, l]) => ({
      label: `${name}마다`,
      vars: [[`{{#${name}}} … {{/${name}}}`, l.desc, `{{#${name}}}\n{{/${name}}}`], ...['번호', ...Object.keys(l.vars)].map((n) => one(n, `${name} 안에서`))],
    })),
    { label: '꾸밈', vars: VAR_MARKS.map(([tok, desc]) => [tok, desc, tok.includes('이름') ? '' : tok]) },
  ]];
}));

/**
 * 교육 구분 — 제목의 "… 수행을 위한 교육 품의 / 온라인교육 품의"(2026-10-07 사용자 지정). 레시피 edu/purpose.yaml 의 mode 칸 options(첫째가 대면,
 * 둘째가 온라인)이고, 온라인으로 보는 말은 그 칸의 online 이다(대소문자·띄어쓰기는 보지 않는다).
 */
const EDU_MODE = RECIPE.purposes.edu?.fields.find((f) => f.key === 'mode');
export const EDU_MODES = [...(EDU_MODE?.options || ['교육', '온라인교육'])];
const squash = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
const ONLINE_WORDS = (EDU_MODE?.online || []).map(squash).filter(Boolean);

/** 교육 구분을 정한다 — 칸에 고른 것이 먼저, 없으면 교육장소·교육기관에 온라인으로 보는 말이 있으면 온라인교육. */
export function eduModeOf(draft) {
  const picked = String(draft?.mode ?? '').trim();
  if (EDU_MODES.includes(picked)) return picked;
  const text = squash(`${draft?.place ?? ''} ${draft?.provider ?? ''}`);
  return ONLINE_WORDS.some((w) => text.includes(w)) ? EDU_MODES[1] : EDU_MODES[0];
}

const text = (v, max = 4000) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, max) : '');

/*
 * 내 양식 — 갈래마다 여러 개를 등록해 두고 양식 칸 맨 위 메뉴에서 [기본](레시피의 틀) 또는 그 가운데 하나를 골라 쓴다(2026-10-25 사용자 지정:
 * "사용자가 구매 별로 양식을 등록하고 사용할 수 있도록 … 공문에 있는거 전부" · "1개 이상 등록할 수 있으면 좋지"). 저장 꼴은 갈래마다
 * { pick(쓰는 양식의 id — 기본이면 ''), list: [{ id, name, form, title, body }] } 이다. 그 전의 꼴(갈래마다 기본과 다른 칸만 — { title, … })은
 * '내 양식 1' 하나로 옮기고 그것을 고른다(고쳐 둔 틀이 그대로 서게).
 */
export const MAX_TEMPLATES = 20;
const TPL_KEYS = ['form', 'title', 'body'];
const tplText = (key, v) => (key === 'body' ? text(v, 20000) : text(v, 400).trim());
const MINE = '내 양식';

/** 아직 쓰지 않은 '내 양식 N' 의 가장 작은 N. */
function nextName(list) {
  const used = new Set(list.map((t) => t.name));
  let n = 1;
  while (used.has(`${MINE} ${n}`)) n += 1;
  return `${MINE} ${n}`;
}

/** 새 id — t1·t2… 가운데 가장 큰 것 다음(지운 id 를 다시 쓰지 않게). */
function nextId(list) {
  const top = list.reduce((m, t) => Math.max(m, Number(/^t(\d+)$/.exec(t.id)?.[1]) || 0), 0);
  return `t${top + 1}`;
}

/** 갈래 하나의 저장된 양식을 고른 꼴로. 없으면 null. */
function boxOf(kind, v) {
  if (!v || typeof v !== 'object') return null;
  if (!Array.isArray(v.list)) {
    // 옛 꼴 — 기본과 다른 칸만 있다. 비운 칸은 기본으로.
    const base = DEFAULT_TEMPLATES[kind];
    if (!base || !TPL_KEYS.some((key) => tplText(key, v[key]).trim() && tplText(key, v[key]) !== base[key])) return null;
    const one = { id: 't1', name: `${MINE} 1` };
    for (const key of TPL_KEYS) one[key] = tplText(key, v[key]).trim() ? tplText(key, v[key]) : base[key];
    return { pick: 't1', list: [one] };
  }
  const list = [];
  for (const t of v.list) {
    const id = typeof t?.id === 'string' ? t.id.trim().slice(0, 40) : '';
    if (!id || list.some((x) => x.id === id)) continue;
    const one = { id, name: text(t.name, 40).replace(/\s+/g, ' ').trim() || nextName(list) };
    for (const key of TPL_KEYS) one[key] = tplText(key, t[key]);
    list.push(one);
    if (list.length >= MAX_TEMPLATES) break;
  }
  if (!list.length) return null;
  return { pick: list.some((t) => t.id === v.pick) ? v.pick : '', list };
}

/** 저장해 둔 양식 전부를 고른 꼴로 — 등록한 것이 있는 갈래만 담는다. */
export function normalizeTemplates(saved) {
  const out = {};
  if (!saved || typeof saved !== 'object') return out;
  for (const kind of Object.keys(DEFAULT_TEMPLATES)) {
    const box = boxOf(kind, saved[kind]);
    if (box) out[kind] = box;
  }
  return out;
}

/** 갈래에 등록한 내 양식 — 메뉴의 [기본] 뒤에 선다. */
export const templatesOf = (kind, saved) => boxOf(kind, saved?.[kind])?.list || [];

/**
 * 쓰는 양식 — 고른 내 양식, 없으면 기본. 내 양식의 비운 칸은 기본으로 돌아간다. id·name 은 메뉴와 양식 칸의 머리에 쓴다(기본이면 id 가 '').
 */
export function templateOf(kind, saved) {
  const base = DEFAULT_TEMPLATES[kind] || DEFAULT_TEMPLATES.purchase;
  const box = boxOf(kind, saved?.[kind]);
  const mine = box?.list.find((t) => t.id === box.pick) || null;
  const pick = (key) => (mine?.[key]?.trim() ? mine[key] : base[key]);
  return { id: mine?.id || '', name: mine?.name || '기본', form: pick('form').trim(), title: pick('title').trim(), body: pick('body') };
}

/** 쓰는 양식이 기본 양식과 다른가. */
export function templateEdited(kind, saved) {
  const base = DEFAULT_TEMPLATES[kind];
  const now = templateOf(kind, saved);
  return !!base && (now.form !== base.form || now.title !== base.title || now.body !== base.body);
}

const withBox = (saved, kind, box) => {
  const { [kind]: _, ...rest } = normalizeTemplates(saved);
  return box?.list.length ? { ...rest, [kind]: box } : rest;
};

/** 쓸 양식을 고른다 — id 가 '' 이거나 없는 것이면 기본. */
export function pickTemplate(saved, kind, id) {
  const box = boxOf(kind, saved?.[kind]);
  if (!box) return normalizeTemplates(saved);
  return withBox(saved, kind, { ...box, pick: box.list.some((t) => t.id === id) ? id : '' });
}

/** 새 양식을 등록하고 그것을 고른다 — from(지금 보이는 틀)을 담고 이름은 '내 양식 N'. 한도에 차면 null. */
export function addTemplate(saved, kind, from = {}) {
  const box = boxOf(kind, saved?.[kind]) || { pick: '', list: [] };
  if (box.list.length >= MAX_TEMPLATES) return null;
  const one = { id: nextId(box.list), name: text(from.name, 40).trim() || nextName(box.list) };
  for (const key of TPL_KEYS) one[key] = tplText(key, from[key] ?? templateOf(kind, null)[key]);
  return { templates: withBox(saved, kind, { pick: one.id, list: [...box.list, one] }), id: one.id };
}

/** 내 양식의 칸(name·form·title·body)을 고친다. */
export function editTemplate(saved, kind, id, patch = {}) {
  const box = boxOf(kind, saved?.[kind]);
  if (!box?.list.some((t) => t.id === id)) return normalizeTemplates(saved);
  const list = box.list.map((t) => {
    if (t.id !== id) return t;
    const next = { ...t };
    if ('name' in patch) next.name = text(patch.name, 40).replace(/\s+/g, ' ').trim() || t.name;
    for (const key of TPL_KEYS) if (key in patch) next[key] = tplText(key, patch[key]);
    return next;
  });
  return withBox(saved, kind, { ...box, list });
}

/** 내 양식을 지운다 — 쓰던 것이면 기본으로. */
export function removeTemplate(saved, kind, id) {
  const box = boxOf(kind, saved?.[kind]);
  if (!box) return normalizeTemplates(saved);
  return withBox(saved, kind, { pick: box.pick === id ? '' : box.pick, list: box.list.filter((t) => t.id !== id) });
}

/* ------------------------------------------------------------ 공문 설정·과제 */

/** 이름 목록 — 쉼표·가운뎃점·줄바꿈으로 나눈다. 같은 이름은 한 번만. */
export function namesOf(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,，·\n;]+/);
  return [...new Set(list.map((s) => String(s ?? '').trim()).filter(Boolean))].slice(0, 20);
}

/**
 * 공문 설정 — 부서(본문 첫 줄), 부서장(결재 — 위임전결의 팀장), 소장·본부장(전결권자가 그 위일 때 결재선에 선다), 문서번호 부서
 * (문서설정의 Doc No. 코드 — 비면 레시피 settings.yaml 의 teams 표에서 부서 이름으로 찾는다). 실명은 공개 저장소(레시피)에 두지 않고 여기에만 둔다.
 * 부서장·소장·본부장은 어느 공문이든 같은 사람이라 전역이다. 참조자는 여기 없다(2026-10-15 사용자 지정: "참조자는 공문마다·과제마다 들어가는 사람이
 * 다르므로 전역 설정에 둘 수 없다") — R&D 과제의 행정지원(참조로 고른 사람 — src/rnd.js 의 support, 2026-10-16)과 과제의 YAML 에 공문 종류별로 적은 것
 * (src/rnd.js 의 refs)을 결재선이 그 과제·그 갈래의 것으로 읽는다(projectRefs). 예전 저장분의 refs 는 버린다.
 */
export function normalizePreset(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  return {
    dept: text(r.dept, 100).trim(), head: text(r.head, 40).trim(),
    director: text(r.director, 40).trim(), chief: text(r.chief, 40).trim(), docNo: text(r.docNo, 8).replace(/\D/g, ''),
  };
}

/**
 * 과제 — 이름은 반드시, 나머지(별명·번호·책임자(합의자)·연구기간·개요·내용·계정)는 있으면. MAX_PROJECTS 개까지.
 * 내용(content)은 연구목표·연구내용이다 — 품의의 사유(구매사유·교육사유)를 쓰는 근거가 된다(2026-10-07 사용자 지정).
 * 별명(alias)은 교육·출장 품의 제목("[과제 별명] 수행을 위한 … 품의")에, 연구기간(period)은 본문 '과제 개요'에 들어간다.
 */
export function normalizeProjects(raw) {
  const list = Array.isArray(raw) ? raw : [];
  return list
    .map((p) => ({
      name: text(p?.name, 200).trim(), alias: text(p?.alias, 60).trim(), code: text(p?.code, 40).trim(), job: text(p?.job, 20).replace(/\s+/g, ''),
      lead: text(p?.lead, 40).trim(), period: text(p?.period, 60).trim(),
      about: text(p?.about, 300).trim().replace(/[.。]+$/, ''), content: text(p?.content, 3000).trim(), account: text(p?.account, 60).trim(),
    }))
    .filter((p) => p.name)
    .slice(0, MAX_PROJECTS);
}

/**
 * R&D 과제마다 공문에만 쓰는 값 — 과제 개요(본문 첫 줄)·계정. { [R&D 과제 id]: { about, account } }.
 * R&D 탭에 과제가 있으면 공문 설정의 과제는 그 과제들이다(2026-10-10 사용자 지정: "rnd 에 과제 들어가 있는거 추가하면되잖아. 그거랑 연동되어야") —
 * 과제명·별칭·번호·책임자·연구기간·연구 내용은 R&D 탭이 원본이라 공문 설정에서는 이 둘만 적는다. 과제 id 로 묶어 과제명을 고쳐도 따라간다.
 */
export function normalizeRndExtra(raw) {
  const out = {};
  for (const [id, v] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    if (!id || !v || typeof v !== 'object') continue;
    out[id] = { about: text(v.about, 300).trim().replace(/[.。]+$/, ''), account: text(v.account, 60).trim() };
  }
  return out;
}

/** 공문 설정의 과제 줄(x)이 R&D 과제(p)와 같은 과제인가 — 과제번호·과제명·별칭 가운데 하나가 같으면(공백·대소문자는 보지 않는다). */
export const sameProject = (p, x) => !!p && !!x
  && ((p.code && keyOf(x.code) === keyOf(p.code)) || keyOf(x.name) === keyOf(p.name) || (!!p.alias && keyOf(x.alias) === keyOf(p.alias)));

/** 사유를 쓰는 근거로 넘기는 R&D 연구 내용의 한도 — 다리는 입력을 2만 자에서 자른다(native/host.mjs). */
const RND_CONTENT_MAX = 6000;

/**
 * R&D 과제(src/rnd.js 의 장부 rndBook)의 연구 내용 — 품의 사유를 쓰는 근거. 오늘이 든 차년도의 연구개발 계획(계획서에서 온 개발목표·개발내용·
 * 성능목표·주요결과물·수행일정 — 그 차년도에 없으면 계획서가 있는 앞 차년도, 그것도 없으면 가장 늦은 것)과 그 차년도의 진행 기록, 과제 비고.
 * shift 를 주면 그만큼 뒤 차년도의 것이다(1 — 다음 차년도. 2026-12-23 사용자 지정: "기본이 올해인데 차년도 누르면 내년연구내용으로") — 연구기간의 마지막 차년도를 넘지 않는다.
 * @returns {{text: string, year: number, plan: number, logs: number}} year 는 본 차년도, plan 은 계획을 가져온 차년도(없으면 0), logs 는 진행 기록 수
 */
export function rndContent(project, today = '', shift = 0) {
  const years = project?.years || {};
  const now = Math.min(currentYear(project, today || undefined) + Math.max(0, shift), yearsOf(project).at(-1).n);
  const have = Object.keys(years).map(Number).filter((n) => fileLog(years[n], 'plan')).sort((a, b) => b - a);
  const n = have.includes(now) ? now : have.find((k) => k < now) || have[0] || 0;
  const plan = n ? fileLog(years[n], 'plan').text : '';
  const notes = noteLogs(years[now]);
  const text = [
    plan ? `[연구개발 계획 — ${yearLabel(n)}]\n${plan}` : '',
    notes.length ? `[진행 기록 — ${yearLabel(now)}]\n${logLines(notes).join('\n')}` : '',
    project?.note ? `[비고]\n${project.note}` : '',
  ].filter(Boolean).join('\n\n');
  return { text: text.slice(0, RND_CONTENT_MAX), year: now, plan: n, logs: notes.length };
}

/**
 * R&D 탭의 과제를 공문의 과제로(2026-10-08 사용자 지정: "rnd 탭에 있는 어떤 과제로 할건지 … 대상 rnd 의 연구 내용을 보고 자동으로 입력").
 * 별칭(제목)·과제번호·책임자(합의자)·연구기간(과제 개요)은 그 과제의 것이고, 과제 내용은 연구 내용(rndContent)이다. 개요·계정은 공문 설정에서
 * 그 과제 몫으로 적은 것(extra — normalizeRndExtra)이고, 적은 적이 없으면 공문 설정의 같은 과제(sameProject) 줄의 것이다. R&D 쪽에 비어 있는
 * 별칭·번호·책임자·연구기간·내용도 그 줄에서 채운다. rnd 는 화면이 보여 줄 근거의 형편(과제 id·올해 차년도·계획을 가져온 차년도·진행 기록 수)이다.
 * refs 는 그 과제의 공문 참조자({ 공문 종류: 이름[] } — 계획서 YAML 의 공문.참조자, src/rnd.js)이고, support 는 R&D 탭의 행정지원([{ name, role, ref }] —
 * 참조로 고른 사람은 그 과제의 모든 공문에 참조자로 선다, 2026-10-16)이다. 둘 다 공문 설정의 과제 줄에는 없다 — R&D 탭(과 YAML)에서만 적는다.
 * io 는 회계(e-accounting)의 과제 코드(I/O), acct 는 그 과제의 회계 예산 스냅샷(계정과목별 — src/eacct.js, 2026-10-17) — 구매요청서 예산 내역(orderAuto)이 쓴다. R&D 탭에서만 온다.
 * @param {{projects?: object[]}} book src/rnd.js 의 normalizeBook 을 지난 장부
 * @param {object[]} [preset] 공문 공문 설정의 과제(gongmunProjects)
 * @param {object} [extra] R&D 과제마다 공문에만 쓰는 값(gongmunRndExtra)
 */
export function rndProjects(book, preset = [], today = '', extra = {}) {
  const pre = normalizeProjects(preset);
  const ex = normalizeRndExtra(extra);
  return (book?.projects || []).filter((p) => p?.name).map((p) => {
    const same = pre.find((x) => sameProject(p, x));
    const own = p.id ? ex[p.id] : null;
    const got = rndContent(p, today);
    return {
      name: p.name, alias: p.alias || same?.alias || '', code: p.code || same?.code || '', job: p.job || same?.job || '', lead: p.lead || same?.lead || '',
      period: periodText(p) || same?.period || '', about: own ? own.about : same?.about || '', content: got.text || same?.content || '',
      account: own ? own.account : same?.account || '',
      refs: p.refs && typeof p.refs === 'object' ? p.refs : {},
      support: Array.isArray(p.support) ? p.support : [],
      io: text(p.io, 20), acct: p.acct && typeof p.acct === 'object' ? p.acct : null,
      rnd: { id: p.id, year: got.year, plan: got.plan, logs: got.logs },
    };
  });
}

/**
 * 그 과제를 다음 차년도의 연구 내용으로 본 것(2026-12-23 사용자 지정: "이거 기본이 올해인데 차년도 누르면 내년연구내용으로 넣을 수 있도록") — 내년에 쓸 구독·구매의 사유를
 * 쓰는 근거다. 과제 내용(content)과 근거의 형편(rnd.year·plan·logs)만 다음 차년도의 것으로 바꾸고 rnd.next 를 켠다. 나머지 칸은 그대로다.
 * R&D 탭의 과제가 아니거나 다음 차년도가 없으면(마지막 차년도) null. 다음 차년도에 계획서가 없으면 rndContent 가 앞 차년도의 계획을 쓴다(rnd.plan 이 rnd.year 보다 작다).
 * @param {{projects?: object[]}} book src/rnd.js 의 장부
 * @param {object|null} project rndProjects 가 만든 과제
 */
export function nextYearProject(book, project, today = '') {
  const raw = project?.rnd?.id ? (book?.projects || []).find((p) => p?.id === project.rnd.id) : null;
  if (!raw) return null;
  const got = rndContent(raw, today, 1);
  // 오늘이 든 차년도가 마지막이면 다음이 없다(과제에 적힌 rnd.year 가 아니라 오늘로 다시 본다 — 날이 바뀐 뒤의 과제여도 맞게).
  if (!(got.year > currentYear(raw, today || undefined))) return null;
  return { ...project, content: got.text || project.content, rnd: { ...project.rnd, year: got.year, plan: got.plan, logs: got.logs, next: true } };
}

/* ------------------------------------------------------------ 글 다듬기 */

export const won = (n) => (Number.isFinite(n) ? `${Math.round(n).toLocaleString('ko-KR')}원` : '');

/** 숫자로 적힌 금액("1,239,000원", "1239000")을 수로. 못 읽으면 null. */
export function moneyOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? v : null;
  const s = String(v ?? '').replace(/[,\s원₩]/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

/** 공문의 날짜 표기 — 2026. 10. 7. */
export const dotDate = (ymd) => {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[1]}. ${+m[2]}. ${+m[3]}.` : '';
};

const DIGIT_BATCHIM = [true, true, false, true, false, false, true, true, true, false]; // 영 일 이 삼 사 오 육 칠 팔 구

/** 끝 글자에 받침이 있는가. 한글·숫자만 가린다 — 영문 등 모르면 null. 끝의 괄호(모델명 등)는 건너뛴다. */
export function hasBatchim(word) {
  const s = String(word ?? '').trim().replace(/\s*[([（][^)\]）]*[)\]）]$/, '').trim();
  const c = s.at(-1);
  if (!c) return null;
  const code = c.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28 !== 0;
  if (/\d/.test(c)) return DIGIT_BATCHIM[+c];
  return null;
}

/** ㄹ 받침인가 — '으로/로' 는 ㄹ 받침 뒤에 '로' 다. */
const rieul = (word) => {
  const c = String(word ?? '').trim().at(-1);
  const code = c ? c.charCodeAt(0) : 0;
  return code >= 0xac00 && code <= 0xd7a3 && (code - 0xac00) % 28 === 8;
};

const JOSA = { 은: ['은', '는'], 는: ['은', '는'], 이: ['이', '가'], 가: ['이', '가'], 을: ['을', '를'], 를: ['을', '를'], 과: ['과', '와'], 와: ['과', '와'], 으로: ['으로', '로'], 로: ['으로', '로'] };

/** 낱말 뒤에 받침에 맞는 조사를 붙인다. 받침을 모르면 '을(를)' 처럼 둘 다 적는다. */
export function josa(word, mark) {
  const pair = JOSA[mark];
  if (!pair) return `${word}${mark}`;
  const b = hasBatchim(word);
  if (b == null) return `${word}${pair[0]}(${pair[1]})`;
  if (pair[0] === '으로') return `${word}${b && !rieul(word) ? '으로' : '로'}`;
  return `${word}${b ? pair[0] : pair[1]}`;
}

/* ------------------------------------------------------------ 틀 채우기 */

/**
 * 틀을 값으로 채운다.
 *   {이름}      값. 값이 비면 [이름] 으로 남겨 눈에 띄게 하고 missing 에 적는다
 *   {이름:은}   값 + 받침에 맞는 조사
 *   {이름?}     값이 비면 그 줄을 뺀다(빠져도 되는 칸)
 *   {이름~}     값이 비면 그 자리만 비운다 — 줄은 둔다(표의 칸·줄 끝에 덧붙이는 말, 2026-12-14 자문 건 표)
 *   {{#목록}}…{{/목록}}  목록의 항목마다 되풀이한다. 안에서는 항목의 이름이 먼저 보인다
 *   {차례}      가·나·다… 를 차례로 매긴다 — 빠진 줄을 건너뛰고 남은 줄끼리 잇는다
 *   {세부차례}  (1)·(2)… 를 차례로 매긴다 — {차례} 줄을 만날 때마다 새로 센다
 * 모르는 이름은 그대로 둔다 — 오타가 화면에 보이게. 값에 줄바꿈이 있으면 여러 줄이 된다({첨부}).
 * | 로 시작하는 줄은 표의 한 행이다 — 글로는 그대로 두고, 전자결재 본문에 넣을 때 표가 된다(bodyHtml).
 * @returns {{text: string, missing: string[]}}
 */
export function fillTemplate(tpl, vars = {}, lists = {}) {
  const missing = new Set();
  const known = (scope, key) => Object.hasOwn(scope, key);
  const one = (line, scope) => {
    let drop = false;
    let emptied = false;
    const out = line.replace(/\{([^{}:?~\s]+)(?::([^{}\s]+))?([?~])?\}/g, (whole, key, mark, opt) => {
      if (!known(scope, key)) return whole;
      const raw = scope[key] == null ? '' : String(scope[key]);
      const v = raw.trim();
      if (!v) {
        if (opt === '~') { emptied = true; return ''; }
        if (opt) drop = true;
        else missing.add(key);
        return opt ? '' : `[${key}]`;
      }
      if (mark) return josa(v, mark);
      // 한 줄을 혼자 차지한 값({첨부})은 제 들여쓰기가 꼴이다 — 앞 빈칸을 지킨다.
      return line.trim() === whole ? raw.replace(/\s+$/, '') : v;
    });
    // {이름~} 가 비어 줄 끝에 남은 빈칸({자문료} {자문료산식~})은 지운다.
    return drop ? null : emptied ? out.replace(/[ \t]+$/, '') : out;
  };
  const lines = (src, scope) => src.split('\n').map((l) => one(l, scope)).filter((l) => l != null);
  const expanded = String(tpl ?? '').replace(/\{\{#([^{}\s]+)\}\}\n?([\s\S]*?)\{\{\/\1\}\}\n?/g, (whole, name, inner) => {
    const rows = lists[name];
    if (!Array.isArray(rows)) return whole;
    const body = inner.replace(/\n$/, '');
    // 줄이 다 빠진 항목은 빈 줄도 남기지 않는다.
    return rows.map((row, i) => {
      const got = lines(body, { ...vars, 번호: String(i + 1), ...row });
      return got.length ? `${got.join('\n')}\n` : '';
    }).join('');
  });
  let n = 0;
  let sub = 0;
  const out = lines(expanded, vars).map((line) => line
    .replace(/\{차례\}/g, () => { sub = 0; return ORDER[n++] || ORDER.at(-1); })
    .replace(/\{세부차례\}/g, () => `(${++sub})`)).join('\n');
  return { text: out, missing: [...missing] };
}

/** 공문의 항목 차례. */
const ORDER = [...'가나다라마바사아자차카타파하'];

/* ------------------------------------------------------------ 초안의 칸 */

/**
 * 초안의 칸 — 화면이 이 차례로 그린다. 원본은 레시피의 purposes/<목적>/purpose.yaml 의 fields 다.
 * type: money(원, 쉼표로 보인다)·date·choice(options 중 하나), 그 밖은 글. area 는 여러 줄, wide 는 한 줄을 다 쓴다.
 * from 은 값이 어디서 오는지(document 면 read 가 읽는 법 — 문서 읽기의 지시문이 된다), need 는 비면 '남은 것'에 뜨는 이름이다.
 * open 은 펼쳐 두는 칸이다 — 용도(교육목적)·사유만 늘 보이고, 읽은 칸은 "읽은 문서" 아래에 접혀 있다(2026-10-08 사용자 지정:
 * "이건 접힌 상태로 두고, 용도, 구매사유, 결재선.. 그리고 rnd 탭에 있는 어떤 과제로 할건지에 대해서만 펼쳐서 작성/선택").
 */
export const FIELDS = Object.fromEntries(KIND_ORDER.map((k) => [k, RECIPE.purposes[k].fields.map((f) => ({ ...f }))]));

/** 구매의 요약 줄 — "모니터 외 1건을 구매하고자". 품목 요지를 고치면 요약도 따라간다(요약을 손대지 않았을 때). */
export const summaryOf = (gist) => (String(gist ?? '').trim() ? `${josa(String(gist).trim(), '을')} 구매하고자` : '');

/* ------------------------------------------------------------ 읽은 문서 → 초안 */

const sum = (list) => list.reduce((a, b) => a + b, 0);

/** 부가세 별도 금액(공급가액)만 적힌 문서의 알림 — name 은 그 금액 칸의 이름(합계·교육비). VAT 불포함을 켜면 패널이 거둔다(isVatNote). */
const supplyNote = (supply, name) => `문서에 부가세 별도 금액(공급가액 ${won(supply)})만 있습니다 — ${name} 칸의 VAT 불포함을 켜거나, 부가세를 더한 금액을 적어 주세요`;
export const isVatNote = (note) => /^문서에 부가세 별도 금액\(/.test(String(note ?? ''));

/** 구매의 합계. 문서의 최종 금액이 먼저고, 없으면 공급가액+부가세, 그것도 없으면 품목 금액을 더한다(부가세 포함인지 모른다). */
export function totalOf(rec) {
  if (Number.isFinite(rec?.total)) return { total: rec.total, note: '' };
  if (Number.isFinite(rec?.supply) && Number.isFinite(rec?.vat)) return { total: rec.supply + rec.vat, note: '' };
  const amounts = (rec?.items || []).map((it) => it?.amount).filter(Number.isFinite);
  if (amounts.length && amounts.length === (rec?.items || []).length) {
    return { total: sum(amounts), note: Number.isFinite(rec?.supply) ? supplyNote(rec.supply, '합계') : '문서에 합계가 없어 품목 금액을 더했습니다 — 부가세가 들었는지 확인해 주세요' };
  }
  return { total: null, note: Number.isFinite(rec?.supply) ? supplyNote(rec.supply, '합계') : '합계를 읽지 못했습니다 — 직접 적어 주세요' };
}

/**
 * 금액 칸의 부가세(레시피 구매·교육·구매의뢰 purpose.yaml 의 vatMode — 2026-12-24 사용자 지정: "계약서나 견적서의 경우 vat 불포함 옵션을 사용할 수 있게 해줘, 기본적으로 옵션이며,
 * 일반적으로 vat 포함으로"). 첫째가 처음 값(VAT 포함), 둘째가 켰을 때(VAT 불포함)다.
 */
export const VAT_MODES = [...(RECIPE.purposes.purchase?.fields.find((f) => f.key === 'vatMode')?.options || ['VAT 포함', 'VAT 불포함'])];
/** 금액을 부가세 빼고 적는 초안인가. 구독 줄로 셈하는 초안은 아니다 — 그 합계는 줄마다의 부가세 표시로 부가세까지 셈한 금액이다(src/gmsubscribe.js). */
export const exVat = (draft) => draft?.vatMode === VAT_MODES[1] && !hasSubs(draft.subs);
/** 칸의 이름 — 'VAT 포함' 이 든 이름(합계·교육비)은 부가세를 빼고 적는 초안이면 'VAT 불포함' 이다. */
export const fieldLabel = (f, draft) => (exVat(draft) ? String(f?.label ?? '').replace(VAT_MODES[0], VAT_MODES[1]) : f?.label ?? '');

/**
 * 부가세를 바꾼 초안의 금액 — 문서의 공급가액(supply)을 알 때만 옮긴다: 불포함이면 공급가액으로, 포함으로 되돌리면 공급가액 + 부가세(모르면 처음 읽었을 때처럼 품목의 합)로.
 * 지금 금액이 문서의 그 금액이 아니면(사람이 고쳤거나 할인이 들었다) 그대로 둔다 — 1.1 로 나눈 금액을 지어 넣지 않는다(면세일 수 있다). 부가세를 모르고 공급가액보다 큰
 * 합계만 알면 그 차이가 부가세다(되돌릴 수 있게 남긴다).
 */
export function vatSwitched(draft = {}) {
  const key = [...AMOUNT_KEYS].find((k) => k in draft);
  const supply = moneyOf(draft.supply);
  if (!key || supply == null || hasSubs(draft.subs)) return draft;
  const amount = moneyOf(draft[key]);
  const vat = moneyOf(draft.vat);
  const gross = totalOf({ supply, vat, items: draft.items }).total;
  if (!exVat(draft)) return amount === supply ? { ...draft, [key]: gross } : draft;
  if (amount == null || amount === gross) return { ...draft, [key]: supply };
  return vat == null && amount > supply ? { ...draft, [key]: supply, vat: amount - supply } : draft;
}

/**
 * 부가세를 넣은 금액(원) — 한도·비교견적·위임전결·예산이 보는 금액이다(모두 부가세 포함이 기준 — 2026-12-23 사용자 지정의 1,000만원도). 부가세를 빼고 적은 초안이면 문서의
 * 부가세를, 모르면 10%(VAT_RATE)를 더한다. 화면과 본문에 적는 금액은 amountOf 다.
 */
export function grossOf(kind, draft, costs) {
  const amount = moneyOf(amountOf(kind, draft, costs));
  if (amount == null || !exVat(draft)) return amount;
  const vat = moneyOf(draft.vat);
  return vat != null && moneyOf(draft.supply) === amount ? amount + vat : Math.round(amount * (1 + VAT_RATE));
}

/** 제목에 쓸 품목 이름 — 첫 품목에 "외 N건". */
export function gistOf(items, fallback = '') {
  const first = String(items?.[0]?.name || '').trim();
  if (!first) return String(fallback || '').trim();
  return items.length > 1 ? `${first} 외 ${items.length - 1}건` : first;
}

/**
 * 첨부 목록에 적는 문서 이름 — 읽은 파일의 종류(레시피 registries/reading.yaml 의 parts.kind)마다. 구매로 강의(인프런 같은 교육 상품)를 사면 강의 소개·커리큘럼
 * 화면은 강의 내용이다 — 오린 견적서와 함께 첨부한다(2026-10-08 사용자 지정: "공문에는 견적서 랑,, 강의 내용도 첨부파일로").
 * 교육의 첨부는 교육 견적서와 교육 내용 둘이다(2026-10-08 사용자 지정) — 금액이 든 문서(견적서·청구서·신청·결제 화면)는 교육 견적서, 그 밖의
 * 장(교육 안내문·커리큘럼·강의 소개)은 교육 내용이다.
 */
/** 읽기가 가린 파일 종류 → 첨부 목록의 문서 이름(레시피 attach_rules.yaml 의 parts). */
const PART_LABEL = Object.fromEntries(KIND_ORDER.map((k) => [k, RECIPE.purposes[k].attach.parts]));

/**
 * 첨부 목록 — 읽은 파일을 문서 종류로 묶는다. 교육이면 교육 견적서·교육 내용이 따로 한 줄씩이 된다(2026-10-07 사용자 지정).
 * 파일이 없으면(글을 붙여 넣었거나 손으로 쓴다) 갈래의 기본 문서(견적서) 한 줄이다. 꼭 드는 문서(KINDS.needDocs — 교육 견적서·교육 내용)는
 * 읽은 파일에 없어도 그 차례로 앞에 세운다(파일 없이) — 본문 ※ 첨부에 늘 적히고, 빠진 것은 missingDocs 가 짚는다.
 * @param {{file:string, kind:string}[]} parts 읽기가 가린 파일마다의 종류
 * @param {string[]} files 읽은 파일 이름(넣은 차례)
 * @returns {{label: string, files: string[]}[]}
 */
export function attachList(kind, parts = [], files = []) {
  // 자문 품의의 참고 문서는 읽기용이다. 첨부는 자문 파일 탭에서 선택한 보고서와 의견서로 만든다.
  if (kind === 'consult') return [];
  const names = PART_LABEL[kind] || PART_LABEL.purchase;
  const out = (KINDS[kind]?.needDocs || []).map((d) => ({ label: d.label, files: [] }));
  for (const file of files) {
    const part = (parts || []).find((p) => p?.file === file);
    const label = names[part?.kind] || KINDS[kind]?.doc || '첨부';
    const group = out.find((g) => g.label === label);
    if (group) group.files.push(file);
    else out.push({ label, files: [file] });
  }
  return out.length ? out : [{ label: KINDS[kind]?.doc || '첨부', files: [] }];
}

/**
 * 꼭 드는 첨부(KINDS.needDocs) 가운데 읽은 파일에 없는 것 — 파일을 하나도 넣지 않았으면(손으로 쓰거나 글만 붙여 넣었다) 짚지 않는다.
 * draft 를 주면 비교견적서도 본다(compareQuote — 품목 하나가 500만원 이상인 구매) — 이것은 파일을 하나도 넣지 않았어도 짚는다(금액이 정한 필수 첨부다).
 * @param {{label: string, files?: string[]}[]} attach 초안의 첨부 목록(attachList)
 * @param {object|null} [draft] 초안 — 비교견적서가 드는지 본다
 * @returns {{label: string, more: string}[]}
 */
export function missingDocs(kind, attach = [], draft = null) {
  const list = attach || [];
  const compare = draft ? compareQuote(kind, { ...draft, attach: list }) : null;
  const out = compare && !compare.attached ? [{ label: compare.label, more: compare.more }] : [];
  if (!list.some((a) => a?.files?.length)) return out;
  return [...(KINDS[kind]?.needDocs || []).filter((d) => !list.find((a) => a?.label === d.label)?.files?.length), ...out];
}

/** 이미 읽은 초안에 더 넣을 때 넣는 곳의 말 — 꼭 드는 첨부가 빠졌으면 그것을 넣으라고 한다(교육 내용만 넣었으면 교육 견적서, 비교견적서가 들 구매면 비교견적서). */
export const moreLead = (kind, attach, draft = null) => missingDocs(kind, attach, draft)[0]?.more || KINDS[kind]?.more || '';

/** 비교견적서의 종류(레시피 reading.yaml parts.kind 의 compare) — 첨부 목록의 이름은 갈래의 attach_rules.yaml parts 가 정한다(구매: 비교견적서). */
export const COMPARE_PART = 'compare';

/** 품목 한 줄의 금액(원) — 금액 칸, 없으면 수량 × 단가. 못 읽으면 null. */
const itemAmount = (r) => {
  const amount = moneyOf(r?.amount);
  if (amount != null) return amount;
  const qty = moneyOf(r?.qty);
  const unit = moneyOf(r?.unitPrice);
  return qty != null && unit != null ? qty * unit : null;
};

/**
 * 비교견적서가 꼭 드는 초안인가(2026-12-23 사용자 지정: "부서 구매 품의는 단일 품목 500만원 이상일 경우 필수로 비교견적을 첨부하도록 해줘") — 레시피 purpose.yaml 의
 * compare_quote 가 있는 갈래(구매)에서 품목 하나의 금액이 item_amount 이상일 때다. 품목의 금액은 품목 표의 금액(없으면 수량 × 단가)이고, 품목이 하나뿐이면
 * 부가세 포함 합계와 견줘 큰 쪽으로 본다(품목 표의 금액이 공급가액일 수 있다). 품목 표가 없으면(품목 요지와 합계만 있는 초안) 합계를 품목 하나로 본다.
 * 원화가 아닌 초안은 가리지 못해 묻지 않는다(한도가 먼저 원화 합계를 적으라고 한다).
 * @returns {{label: string, more: string, threshold: number, item: string, amount: number, attached: boolean}|null} 들지 않으면 null.
 *   item·amount 는 걸린 품목(가장 큰 것), attached 는 첨부 목록에 비교견적서 파일이 있는가
 */
export function compareQuote(kind, draft) {
  const rule = RECIPE.purposes[kind]?.compare_quote;
  const label = PART_LABEL[kind]?.[COMPARE_PART];
  const d = draft || {};
  if (!rule || !label || !(rule.item_amount > 0) || (d.currency && d.currency !== 'KRW')) return null;
  const total = grossOf(kind, d);
  const rows = (Array.isArray(d.items) ? d.items : []).map((r) => ({ item: String(r?.name || '').trim(), amount: itemAmount(r) })).filter((r) => r.amount != null);
  if (rows.length === 1 && total != null) rows[0].amount = Math.max(rows[0].amount, total);
  if (!rows.length && total != null) rows.push({ item: String(d.gist || '').trim(), amount: total });
  const hit = rows.filter((r) => r.amount >= rule.item_amount).sort((a, b) => b.amount - a.amount)[0];
  if (!hit) return null;
  const attached = (Array.isArray(d.attach) ? d.attach : []).some((a) => a?.label === label && a.files?.length);
  return { label, more: String(rule.more || `${label} 넣기`), threshold: rule.item_amount, item: hit.item, amount: hit.amount, attached };
}

/**
 * 비교견적서가 꼭 드는 초안이면 첨부 목록에 그 줄을 세운다(파일이 없어도 — 본문 ※ 첨부에 적힌다. 꼭 드는 문서 needDocs 와 같다). 견적서 줄 바로 뒤에 선다.
 * 이미 줄이 있거나 들지 않는 초안이면 그대로다.
 */
export function withCompare(kind, draft, attach) {
  const need = compareQuote(kind, draft);
  const list = Array.isArray(attach) ? attach : [];
  if (!need || list.some((a) => a?.label === need.label)) return list;
  const at = list.findIndex((a) => a?.label === KINDS[kind]?.doc);
  return [...list.slice(0, at + 1), { label: need.label, files: [] }, ...list.slice(at + 1)];
}

/**
 * 견적서를 오렸으면(구매 — 쇼핑몰 화면에서 가격과 그 둘레만, src/quotecut.js) 첨부는 오린 그림이 견적서로 앞에 오고, 오려 낸 화면(같은 묶음의
 * 장들 — cut.drop)은 빠진다(2026-10-08 사용자 지정). 오린 것을 껐으면(on: false — 원래 장으로) 넣은 파일 그대로다.
 * @param {{name: string, drop?: string[], on?: boolean}|null} cut
 */
export function attachWithCut(kind, parts = [], files = [], cut = null) {
  if (!cut?.on || !cut.name) return attachList(kind, parts, files);
  const drop = new Set(cut.drop || []);
  return attachList(kind, [{ file: cut.name, kind: 'quote' }, ...(parts || [])], [cut.name, ...(files || []).filter((n) => !drop.has(n))]);
}

/**
 * 읽기가 가린 파일 종류(parts)를 같은 묶음의 나머지 파일에도 편다 — 웹페이지를 통째로 캡처한 장들(src/pagecap.js)은 한 묶음(group)인데,
 * 읽기에는 앞의 몇 장만 보내고 나머지는 첨부에만 넣으니(gongmunpanel.js 의 MAX_FILES) 그 장들은 parts 에 없다. 묶음 안에서 앞서 가린
 * 종류를 이어 받는다(앞 장이 교육 내용이면 뒤 장도 교육 내용). 묶음에 가린 것이 하나도 없으면 그대로 둔다 — 갈래의 기본 문서가 된다.
 * @param {{file:string, kind:string}[]|null} parts 읽기의 답
 * @param {{name:string, group?:string}[]} files 넣은 차례의 파일
 * @returns {{file:string, kind:string}[]}
 */
export function spreadParts(parts, files = []) {
  const out = (Array.isArray(parts) ? parts : []).filter((p) => p && typeof p.file === 'string' && p.kind).map((p) => ({ file: p.file, kind: p.kind }));
  const last = {};
  for (const f of files || []) {
    const have = out.find((p) => p.file === f?.name);
    if (have) {
      if (f.group) last[f.group] = have.kind;
      continue;
    }
    if (f?.group && last[f.group]) out.push({ file: f.name, kind: last[f.group] });
  }
  return out;
}

/** 파일 이름으로 가리는 문서 종류 — 견적서(견적서_OO상사.xlsx · Quotation.pdf)와 비교견적서(비교견적서_△△상사.pdf — 이름에 '비교'가 함께 있을 때). */
const QUOTE_NAME = /견적|quotation|estimate/i;
const COMPARE_NAME = /비교\s*견적|비교\s*quot|compar/i;

/**
 * 원본 첨부(메일 첨부·끌어 넣은 엑셀·한글·워드 …) 가운데 읽기가 종류를 가리지 못한 것(parts 에 없음 — 문서 파일은 글만 넘어가니 parts 가 비기 쉽다)의
 * 종류를 짐작해 parts 에 더한다(2026-10-29 사용자 지정: "참고문서 넣을 때 견적서를 넣었더니. 왜 첨부파일에 이걸 넣지 않지? … 판별해서 견적서면 첨부하도록").
 * 이름에 '견적'이 있거나, 넣은 파일이 그것 하나뿐이고 읽기가 견적서로 보았으면(docType quote) 견적서다. 그 밖의 종류는 짐작하지 않는다.
 * 가리지 못한 것은 그대로 둔다 — 첨부 목록에 파일 이름으로 한 줄씩 선다(gongmunpanel.js attachOf).
 * @param {{file:string, kind:string}[]|null} parts 읽기의 답(spreadParts 뒤)
 * @param {{name:string, original?:boolean}[]} files 넣은 차례의 파일
 * @param {string} [docType] 읽기가 본 문서 종류(레시피 reading.yaml 의 docType)
 * @returns {{file:string, kind:string}[]}
 */
export function guessParts(parts, files = [], docType = '') {
  const out = Array.isArray(parts) ? [...parts] : [];
  const loose = (files || []).filter((f) => f?.original && !out.some((p) => p?.file === f.name));
  const alone = loose.length === 1 && (files || []).length === 1;
  for (const f of loose) {
    if (COMPARE_NAME.test(f.name)) out.push({ file: f.name, kind: COMPARE_PART });
    else if (QUOTE_NAME.test(f.name) || (alone && docType === 'quote')) out.push({ file: f.name, kind: 'quote' });
  }
  return out;
}

/** 본문의 첨부 줄 — "    1. 교육 견적서 1부." … 마지막 줄 끝에 "  끝." */
export function attachBlock(attach) {
  const list = (attach || []).filter((a) => String(a?.label || '').trim());
  return list.map((a, i) => `    ${i + 1}. ${a.label} ${a.count || 1}부.${i === list.length - 1 ? '  끝.' : ''}`).join('\n');
}

/**
 * 칸의 처음 값 — 레시피 purpose.yaml 의 from 대로. document 는 읽은 값(읽기의 키가 칸의 key 와 같다), me 는 내 이름,
 * 고르는 칸(choice)은 읽은 값이 없으면 options 의 첫째, 그 밖(write·setup·auto)은 빈 값이다.
 */
function startValue(f, rec, me) {
  if (f.from === 'me') return me;
  const v = f.from === 'document' ? rec[f.key] : null;
  if (f.type === 'money' || f.type === 'number') return Number.isFinite(v) ? v : null;
  if (f.type === 'choice') return f.options.includes(v) ? v : f.options[0];
  if (f.type === 'time') return timeOf(v);
  return v == null ? '' : String(v);
}

/**
 * 시각을 24시간 HH:MM 으로 — "14:00"·"9:30"·"14시"·"14시 30분"·"오후 2:00"·"2:00 PM" 을 읽는다. 못 읽으면 빈 글.
 * 외부강의등 신고서의 시작·종료 시간(Telerik 시각 칸)에 넣는 꼴이다.
 */
export function timeOf(v) {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  const m = s.match(/^(오전|오후|AM|PM)?\s*(\d{1,2})\s*(?::\s*(\d{2})|시\s*(?:(\d{1,2})\s*분)?)\s*(AM|PM)?$/i);
  if (!m) return '';
  let h = +m[2];
  const min = +(m[3] ?? m[4] ?? 0);
  const half = String(m[1] || m[5] || '').toUpperCase();
  if ((half === '오후' || half === 'PM') && h < 12) h += 12;
  if ((half === '오전' || half === 'AM') && h === 12) h = 0;
  return h <= 23 && min <= 59 ? `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` : '';
}

const minutesOf = (hhmm) => { const t = timeOf(hhmm); return t ? +t.slice(0, 2) * 60 + +t.slice(3) : null; };
const ymdOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : '');

/**
 * 외부강의등 신고서의 총 시간(분) — 시작·종료 시간의 차이에 날수(시작일~종료일)를 곱한다. 모르면(시각이 비었거나 종료가 앞서면) null.
 */
export function minutesTotal(draft = {}) {
  const a = minutesOf(draft.start);
  const b = minutesOf(draft.end);
  if (a == null || b == null || b <= a) return null;
  const from = ymdOf(draft.from);
  const to = ymdOf(draft.to) || from;
  const days = from && to >= from ? Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / 86_400_000) + 1 : 1;
  return (b - a) * days;
}

/** 셈하는 칸에 쓰는 값이 같은가 — 수 칸은 수로 본다(1 과 '1'). */
const sameValue = (a, b) => (a == null || a === '' ? b == null || b === '' : String(a) === String(b));

/**
 * 외부강의등 신고서의 셈하는 칸(레시피 outside/purpose.yaml 의 from: auto)을 채운다 — 사용자가 고친 칸(touched)은 두고:
 *   총 시간(hours·mins) — 시작·종료 시간과 날수로(minutesTotal). 셀 수 없으면 있던 값을 둔다.
 *   hist 가 있으면(공문 이력을 읽었으면 — src/gmlist.js 의 outsideHistory) 당해 연도 누적 합계·당월 누적은 늘 그 값으로 다시 셈하고(사례비·시작일을
 *   고치면 따라간다), 직급과 요청인의 대표자·담당부서(담당자)·연락처는 칸이 비었을 때만 지난 신고서의 값으로 채운다(같은 기관에 낸 신고서가 있을 때).
 * @param {{touched?: string[], hist?: {yearTotal:number|null, monthCount:number|null, rank:string, representative:string, contact:string, contactTel:string}|null}} [opts]
 * @returns {{draft: object, changed: string[]}}
 */
export function outsideAuto(draft = {}, { touched = [], hist = null } = {}) {
  const out = { ...draft };
  const changed = [];
  const put = (key, value) => {
    if (touched.includes(key) || sameValue(out[key], value)) return;
    out[key] = value;
    changed.push(key);
  };
  const total = minutesTotal(out);
  if (total != null && !touched.includes('hours') && !touched.includes('mins')) {
    put('hours', Math.floor(total / 60));
    put('mins', total % 60 || null);
  }
  if (hist) {
    if (hist.yearTotal != null) put('yearTotal', hist.yearTotal);
    if (hist.monthCount != null) put('monthCount', hist.monthCount);
    for (const key of ['rank', 'representative', 'contact', 'contactTel']) if (hist[key] && !String(out[key] ?? '').trim()) put(key, hist[key]);
  }
  return { draft: out, changed };
}

/* ------------------------------------------------------------ 자문 건 표 */

/**
 * 자문 건 한 줄의 칸(레시피 consult/purpose.yaml reads 의 cases item) — 화면(자문 내역 탭의 표)의 열 차례이기도 하다(2026-12-14 사용자 지정:
 * "자문위원 정보를 넣으면 메일이랑 자문내역 공문작성이 추가 되어야지" · "테이블에는 자문 내역, 어떤 보고서 인지 넣어야지?"). 한 줄 = 자문위원 한 사람 × 보고서 하나.
 */
export const CASE_KEYS = ['name', 'org', 'title', 'email', 'topic', 'report', 'fee'];

/** 자문 건 한 줄 — 글 칸은 앞뒤 빈칸을 떼고, 금액은 수(원)나 null. */
export function caseOf(x = {}) {
  const s = (v) => (v == null ? '' : String(v).trim());
  return { name: s(x.name), org: s(x.org), title: s(x.title), email: s(x.email), topic: s(x.topic), report: s(x.report), fee: moneyOf(x.fee) };
}
/** 자문 건 표 — 객체가 아닌 줄은 뺀다(빈 줄은 둔다 — 화면에서 더하고 아직 적지 않은 줄). */
export const casesOf = (list) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === 'object').map(caseOf);

/** 자문 주제와 메일의 담당 문건 표에 공통으로 쓰는 제목. 배포용 파일명 앞의 '[자문1] 본문 - '과 확장자를 뗀다. */
export const consultReportTitle = (report) => String(report ?? '').trim()
  .replace(/^(?:\[\s*자문\s*\d+\s*(?:-\s*\d+\s*)?\]\s*)?(?:본문\s*\d*\s*[-–—_:：]\s*)?/, '')
  .replace(/\.(?:pdf|docx?|hwpx?|pptx?|xlsx?|txt|md)$/i, '').trim();

/** 자문 파일의 건이나 자문위원별 표에서 주제를 뽑는다. 내역이 없는 건은 보고서 제목을 쓰고 같은 주제는 한 번만 적는다. */
export function consultSubject(rows) {
  const titles = new Set();
  for (const { topic, report } of casesOf(rows)) {
    const title = topic || consultReportTitle(report);
    if (title) titles.add(title);
  }
  return [...titles].join('\n');
}

export function taggedConsultCases(cases) {
  // 건 목록이 없는 예전 초안은 파일명에 남은 번호를 우선하고 같은 문서는 처음 등장한 번호를 공유한다.
  const rows = casesOf(cases);
  const tags = new Map(), used = new Set();
  for (const row of rows) {
    const prefix = /^\[\s*자문\s*(\d+)\s*(?:-\s*(\d+)\s*)?\]/.exec(row.report);
    row.report = consultReportTitle(row.report) || row.topic;
    if (!prefix) continue;
    used.add(Number(prefix[1]));
    row.tag = '자문' + prefix[1] + (prefix[2] ? '-' + prefix[2] : '');
    tags.set(row.report, row.tag);
  }
  let next = 1;
  for (const row of rows) {
    if (!row.report) continue;
    if (!tags.has(row.report)) {
      while (used.has(next)) next++;
      tags.set(row.report, '자문' + next++);
    }
    row.tag ||= tags.get(row.report);
  }
  return rows;
}

/** 한 건의 자문료 — 그 줄에 적은 금액, 없으면 건당 자문료. 둘 다 없으면 null. */
export const caseFee = (row, unit) => moneyOf(row?.fee) ?? moneyOf(unit);

const namedCases = (rows) => casesOf(rows).filter((r) => r.name);

/** 한 사람이 맡은 문서가 여러 개여도 명단에는 한 번만 올린다. 동명이인은 소속·직위·메일로 구분한다. */
function consultPeople(rows) {
  const people = new Map();
  for (const r of rows) {
    const key = JSON.stringify([r.name, r.org, r.title, r.email.toLowerCase()]);
    if (!people.has(key)) people.set(key, r);
  }
  return [...people.values()];
}

// 옛 초안에서 위원 탭에는 이름만, 자문 건에는 소속·직급도 남아 있을 수 있다.
// 양쪽 모두 한 사람으로 특정할 수 있을 때만 비어 있는 칸을 보완한다.
function consultRosterPeople(rows, experts) {
  const assigned = consultPeople(rows);
  if (!experts) return assigned;
  const people = consultPeople(namedCases(experts));
  const compatible = (a, b) => a.name === b.name
    && (!a.org || !b.org || a.org === b.org)
    && (!a.title || !b.title || a.title === b.title)
    && (!a.email || !b.email || a.email.toLowerCase() === b.email.toLowerCase());
  return people.map((p) => {
    if (p.org && p.title) return p;
    const matches = assigned.filter((a) => compatible(p, a));
    if (matches.length !== 1 || people.some((other) => other !== p && compatible(other, matches[0]))) return p;
    return { ...p, org: p.org || matches[0].org, title: p.title || matches[0].title };
  });
}

function consultNames(people) {
  return people.map((p) => {
    const same = people.some((x) => x !== p && x.name === p.name);
    return same && p.org ? `${p.name}(${p.org})` : p.name;
  }).join(' · ');
}

// 명단과 같은 순서로 두고, 한 사람의 정보가 비어도 다음 사람의 소속이 앞으로 당겨지지 않게 한다.
function consultAffiliations(people) {
  if (!people.some((p) => p.org || p.title)) return '';
  return people.map((p) => [p.org, p.title].filter(Boolean).join(' ') || '-').join(' · ');
}

/** 자문 개요용 명단. 성명만 쓰는 메일·사유의 {자문위원}은 그대로 둔다. */
function consultRoster(expert, affiliation, people = []) {
  // 기관명 안에도 ' · '가 들어간다. 명단과 요약을 다시 짝짓기보다 같은 사람의 원본 줄을 먼저 쓴다.
  const text = String(expert ?? '').trim();
  const sameOrder = text === consultNames(people);
  const names = sameOrder ? people.map((p) => p.name) : text.split(/\s*·\s*/);
  const details = String(affiliation ?? '').trim().split(/\s+·\s+/);
  return names.map((name, i) => {
    const matches = sameOrder ? [] : people.filter((p) => p.name === name || (p.org && name === `${p.name}(${p.org})`));
    const person = sameOrder ? people[i] : matches.length === 1 ? matches[0] : null;
    const role = person && [person.org, person.title].filter(Boolean).join(' ');
    if (role) return `${person.name}(${role})`;
    // 표가 없는 이전 초안은 이름과 소속의 개수가 맞을 때만 차례대로 표시한다.
    const detail = names.length === details.length ? details[i] : '';
    if (!detail || detail === '-' || !name) return name;
    // 동명이인을 구분하려고 이미 붙인 소속은 직책과 같은 괄호에 넣는다.
    const org = name.match(/\(([^()]+)\)$/)?.[1];
    const bare = org && (detail === org || detail.startsWith(org + ' ')) ? name.slice(0, -org.length - 2) : name;
    return `${bare}(${detail})`;
  }).filter(Boolean).join(' · ');
}

/** 이전 양식·직접 편집한 공문의 개요에서 표준 주제·일자·위원 줄을 보완한다. */
export function refreshConsultOverview(body, vars, subject) {
  // 제목 안에도 가운데점이 있을 수 있다. 공문 주제 줄이 원본과 일치할 때만 입력한 줄 단위로 나눈다.
  const topics = linesOf(subject);
  if (topics.length > 1) {
    body = body.replace(/^([ \t]*)((?:\(?\d+[.)][ \t]*)?자문[ \t]*주제[ \t]*[:：])[ \t]*([^\r\n]*?)[ \t]*$/m,
      (line, indent, label, value) => {
        if (value !== vars.자문주제 && value !== '[자문주제]') return line;
        const items = topics.map(title => indent + '    - ' + title.replace(/^-\s+/, ''));
        return [indent + label, ...items].join(body.includes('\r\n') ? '\r\n' : '\n');
      });
  }
  // 다른 문구를 고칠 때 본문에 같이 저장된 기간도 갱신한다. 시각·부연 등을 직접 적은 줄은 그대로 둔다.
  if (vars.자문기간) {
    body = body.replaceAll('[자문기간]', vars.자문기간).replace(
      /^([ \t]*(?:\(?\d+[.)][ \t]*)?자문일자[ \t]*[:：][ \t]*)\d{4}\. \d{1,2}\. \d{1,2}\.(?: ~ \d{4}\. \d{1,2}\. \d{1,2}\.)? \(\d+일\)([ \t]*)$/m,
      (_, prefix, spaces) => prefix + vars.자문기간 + spaces);
  }
  const names = vars.자문위원;
  const roster = vars.자문위원명단;
  if (!names || !roster || names === roster) return body;
  return body.replace(/^([ \t]*(?:\(?\d+[.)][ \t]*)?자문위원[ \t]*[:：][ \t]*)([^\r\n]*?)([ \t]*)$/m,
    (line, prefix, value, spaces) => value === names ? prefix + roster + spaces : line);
}

/**
 * 전체 예산 — 성명이 있는 건마다의 자문료(caseFee)의 합(2026-12-14 사용자 지정: "자문 금액은 건별 얼마,, 전체 예산 얼마.. 이렇게 계산하도록 해줘").
 * 건이 없거나 한 건이라도 금액을 모르면 null.
 */
export function consultTotal(draft = {}, costs) {
  if (costs) return costs.total;
  return feeSummary(namedCases(draft.cases).map(row => ({ fee: caseFee(row, draft.unit) }))).total;
}

/** '기관 직위' 한 조각을 소속·직위로 — 빈칸이 있으면 마지막 낱말이 직위(HD한국조선해양 팀장 → HD한국조선해양 · 팀장). */
const splitAffiliation = (s) => {
  const t = String(s ?? '').trim();
  const i = t.lastIndexOf(' ');
  return i > 0 ? { org: t.slice(0, i).trim(), title: t.slice(i + 1).trim() } : { org: t, title: '' };
};

/**
 * 자문 건 표에서 세는 칸(2026-12-14) — 사용자가 고친 칸(touched)은 둔다. 표에 성명이 있는 건이 없으면 자문위원·소속직위는 그대로 둔다.
 *   초안에 표(cases 키)가 아예 없는데 자문위원 글이 있으면(표가 생기기 전의 초안 — 자문위원 · 로 나열) 그 이름·소속직위로 표를 한 번 짓는다.
 *   표가 있으면(빈 표여도) 표는 건드리지 않는다 — 표를 짓는 것은 자문위원·자문 파일 탭이다.
 *   자문위원(expert)·소속직위(affiliation): 표의 차례대로 같은 사람은 한 번, ' · ' 로. 소속직위는 '소속 직위'(둘 다 비면 '-').
 *   자문 주제(subject): 비었거나 자동으로 채운 주제만 자문 파일의 건(없으면 표)을 따라간다. 자문위원 배정 전에도 제목을 쓸 수 있다.
 *   건당 자문료(unit): 서면은 기본 20만원. 문서에서 읽은 동일 단가만 추정하고 위원의 등급 금액은 공통 단가로 복사하지 않는다.
 *   전체 예산(fee): 건별 자문료의 합(consultTotal). 편집 중 배정이 사라지면 이전 합계도 지운다.
 * @returns {{draft: object, changed: string[]}}
 */
export function consultAuto(draft = {}, { touched = [], works, experts, autoSubject = false, costs, calculated = false } = {}) {
  const out = { ...draft };
  const changed = [];
  const put = (key, value) => {
    if (touched.includes(key) || sameValue(out[key], value)) return;
    out[key] = value;
    changed.push(key);
  };
  if (!('cases' in out) && String(out.expert ?? '').trim()) {
    const affs = String(out.affiliation ?? '').split(/\s*·\s*/);
    out.cases = String(out.expert).split(/\s*·\s*/).map((n) => n.trim()).filter(Boolean)
      .map((name, i) => caseOf({ name, ...splitAffiliation(affs[i] === '-' ? '' : affs[i]) }));
    changed.push('cases');
  }
  if (autoSubject || blank(out.subject)) put('subject', consultSubject(works ?? out.cases));
  const rows = namedCases(out.cases);
  const people = consultRosterPeople(rows, experts);
  if (people.length || experts) {
    put('expert', consultNames(people));
    put('affiliation', consultAffiliations(people));
  }
  if (!calculated && !works && !isWritten(out) && moneyOf(out.unit) == null && rows.length) {
    const fees = rows.map((r) => r.fee);
    if (fees[0] != null && new Set(fees).size === 1) put('unit', fees[0]);
  }
  // 서면 자문은 건당 20만원(2026-12-14 사용자 지정: "다만 서면은 건당 20이야" — src/consultfee.js) — 건당 자문료가 비어 있을 때의 처음 값이다(문서의 금액·사람이 적은 금액이 먼저).
  if (!calculated && isWritten(out) && moneyOf(out.unit) == null) put('unit', WRITTEN_FEE);
  const total = consultTotal(out, changed.includes('cases') ? undefined : costs);
  if (total != null || works) put('fee', total ?? (works?.length && !rows.length ? 0 : null));
  return { draft: out, changed };
}

/** 입력값은 원본에 남긴다. 공문·결재선·기록에는 현재 배정과 계산한 금액만 전달한다. */
export function pricedConsult(draft, costs) {
  if (!costs?.lines.length) return draft;
  return { ...draft, cases: costs.cases, fee: costs.total ?? draft.fee, unit: costs.unit };
}

function consultDocument(draft, experts, costs) {
  draft = pricedConsult(draft, costs);
  const cases = costs?.cases ?? namedCases(draft.cases);
  const people = consultRosterPeople(cases, experts?.length ? experts : undefined);
  const names = consultNames(people);
  const expert = draft.expert || names;
  const affiliation = draft.affiliation || (expert === names ? consultAffiliations(people) : '');
  // 명단을 그릴 원본 줄에는 메일 주소 등도 있다. 행위 기록의 초안에 별도 필드로 남기지 않는다.
  return { people, draft: { ...draft, cases, expert, affiliation, fee: consultTotal(draft, costs) ?? draft.fee } };
}

/**
 * 기록에 넣을 초안 — 목록 칸(레시피 reads 의 list)에서 꼭 있어야 할 키(required)가 빈 줄을 뺀다. 화면에서 더하고 아직 적지 않은 줄(자문 건 표)을
 * 관문(실행 모드)이 '잃는 보정' 으로 보고 공문 쓰기를 막지 않게.
 */
export function draftForRecord(kind, draft = {}, costs) {
  const out = kind === 'consult' ? consultDocument(draft, undefined, costs).draft : { ...draft };
  // 부수는 본문용이다. 기록에는 명세에 있는 문서 이름과 원본 파일명만 남긴다.
  if (kind === 'consult' && out.attach) out.attach = out.attach.map(({ label, files }) => ({ label, files }));
  for (const r of RECIPE.purposes[kind]?.reads || []) {
    if (r.type !== 'list' || !Array.isArray(out[r.key])) continue;
    const need = (r.item || []).filter((x) => x.required).map((x) => x.key);
    out[r.key] = out[r.key].filter((row) => need.every((k) => !blank(row?.[k])));
  }
  return out;
}

/**
 * 갈래마다 칸끼리 정하는 것 — 레시피에서 from: auto 이거나, 비어 왔을 때 채우는 법을 주석에 적은 칸.
 * 구매는 품목 표·견적일(reads)을 옮기고, 합계가 비면 공급가액+부가세·품목 금액의 합으로, 품목 요지가 비면 첫 품목으로 채운다.
 * 교육은 교육비가 비면 공급가액+부가세로 채우고, 교육 구분(제목)을 교육장소·교육기관으로 정한다.
 */
/** 문서에 적힌 공급가액·부가세를 초안에 둔다 — VAT 불포함을 켤 때의 금액이다(vatSwitched). */
const putVat = (d, r) => { d.supply = Number.isFinite(r.supply) ? r.supply : null; d.vat = Number.isFinite(r.vat) ? r.vat : null; };

const FILL = {
  purchase(d, r, notes) {
    d.items = (r.items || []).map((it) => ({
      name: it.name || '', spec: it.spec || '', qty: it.qty ?? null, unit: it.unit || '', unitPrice: it.unitPrice ?? null, amount: it.amount ?? null,
    }));
    d.quoteDate = r.quoteDate || '';
    putVat(d, r);
    // 구독(2026-12-23) — 읽은 구독 줄 가운데 살 줄(기간·사용자·인원이 적힌 것)만 초안에 든다. 요금만 적힌 줄(요금제 화면)은 패널이 요금표 후보로 든다.
    const read = subLinesOf(r.subs);
    d.subs = read.filter(isBuying);
    d.fxRate = Number.isFinite(r.fxRate) && r.fxRate > 0 ? r.fxRate : null;
    const { total, note } = totalOf(r);
    d.total = total;
    d.gist = d.gist.trim() || gistOf(d.items);
    d.summary = summaryOf(d.gist);
    if (d.subs.length && !d.items.length) {
      // 품목 표 없이 구독 줄만 읽혔으면 구독 줄로 셈한다(문서의 합계가 있으면 그것이 이긴다).
      const got = subscribeAuto(d, { touched: ['total', 'gist', 'vendor'].filter((k) => !blank(r[k])) });
      Object.assign(d, got.draft);
      notes.push(...got.notes);
    } else if (!d.subs.length && !d.items.length && read.length && total == null) {
      notes.push(`구독 요금 ${read.length}건을 읽었습니다 — 작성 내용의 구독 칸에서 요금표로 쓰고 플랜·기간·사용자를 넣으면 셈합니다`);
    } else if (note) notes.push(note);
  },
  edu(d, r, notes) {
    putVat(d, r);
    if (d.fee == null && Number.isFinite(r.supply) && Number.isFinite(r.vat)) d.fee = r.supply + r.vat;
    if (d.fee == null) notes.push(Number.isFinite(r.supply) ? supplyNote(r.supply, '교육비') : '교육비를 읽지 못했습니다 — 직접 적어 주세요');
    d.mode = eduModeOf({ ...d, mode: '' });
  },
  // 자문 — 자문 건 표(reads 의 cases)를 옮기고 자문위원·소속직위·자문 주제·전체 예산을 표에서 센다(consultAuto).
  consult(d, r, notes) {
    // 문서가 장소에만 '서면'을 적었다면 방식 칸의 기본값(대면)으로 덮지 않는다.
    if (blank(r.method) && d.place.trim() === WRITTEN) d.method = WRITTEN;
    d.cases = casesOf(r.cases);
    const doc = moneyOf(d.fee);
    Object.assign(d, consultAuto(d).draft);
    if (!d.cases.length) notes.push('자문 건(자문위원·보고서)을 읽지 못했습니다 — 자문위원 탭·자문 파일 탭에서 더해 주세요');
    else if (moneyOf(d.fee) == null) notes.push('자문료를 읽지 못했습니다 — 자문 내역 탭에 건당 자문료를 적으면 전체 예산을 셉니다');
    else if (doc != null && doc !== moneyOf(d.fee)) notes.push(`문서의 총액 ${won(doc)} 과 건별 합계 ${won(d.fee)} 가 다릅니다 — 자문 내역 탭에서 확인해 주세요`);
  },
  // 외부강의등 신고서 — 담당자 연락처는 숫자만(양식이 ^\d+$ 로 검사한다), 총 시간은 시작·종료 시간으로 센다.
  outside(d, r, notes) {
    d.contactTel = String(d.contactTel ?? '').replace(/\D/g, '');
    if (d.fee == null) notes.push('사례금이 문서에 없습니다 — 받는 금액을 적어 주세요(없으면 0)');
    Object.assign(d, outsideAuto(d).draft);
  },
  // 구매요청서(구매의뢰) — 구매처럼 품목 표·견적일·합계·품목 요지를 옮긴다. 한도는 없지만 500만원 이상이면 비교견적서가 든다고 알린다(QI-01K 구매 규정 — 막지는 않는다).
  order(d, r, notes) {
    d.items = (r.items || []).map((it) => ({
      name: it.name || '', spec: it.spec || '', qty: it.qty ?? null, unit: it.unit || '', unitPrice: it.unitPrice ?? null, amount: it.amount ?? null,
    }));
    d.quoteDate = r.quoteDate || '';
    putVat(d, r);
    const { total, note } = totalOf(r);
    d.total = total;
    if (note) notes.push(note);
    d.gist = String(d.gist ?? '').trim() || gistOf(d.items);
    if (Number.isFinite(d.total) && d.total >= ORDER_COMPARE_QUOTE) notes.push('구매 총액 500만원 이상 — 비교견적서(업체 2곳 이상)도 첨부하세요');
  },
};

/**
 * 구독 품의(구매 갈래 — 2026-12-23 사용자 지정: "서비스사, 플랜종류, 기간, 사용자, 직급 이렇게 넣으면 알아서 계산")의 셈하는 칸 — 초안의 구독 줄(subs)과
 * 환율(fxRate)로 품목 표·합계·품목 요지·구매처·요약을 채운다(셈은 src/gmsubscribe.js sumSubs). outsideAuto·orderAuto 와 같은 꼴이다.
 * 품목 표는 늘 구독 줄을 따라가고(구독 줄이 품목의 원본이다), 합계·품목 요지·구매처·요약은 사용자가 고친 칸(touched)이면 둔다. 셈한 금액은 원화라 화폐는 KRW 가 된다.
 * 구독 줄이 하나도 없으면(다 지움) 품목 표·합계와 손대지 않은 품목 요지·구매처를 비운다 — 구독 칸에서 줄을 고칠 때만 부른다(패널 onSubsChange·문서 읽기 FILL.purchase).
 * @param {{touched?: string[]}} [opts]
 * @returns {{draft: object, changed: string[], notes: string[]}}
 */
export function subscribeAuto(draft = {}, { touched = [] } = {}) {
  const out = { ...draft };
  const changed = [];
  const equal = (a, b) => (Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a ?? []) === JSON.stringify(b ?? []) : sameValue(a, b));
  const put = (key, value, keep = true) => {
    if ((keep && touched.includes(key)) || equal(out[key], value)) return;
    out[key] = value;
    changed.push(key);
  };
  const got = sumSubs(out.subs, out.fxRate);
  put('items', got.items, false);
  put('total', got.total);
  put('gist', got.gist);
  put('vendor', got.vendor);
  put('summary', summaryOf(out.gist));
  if (got.total != null) put('currency', 'KRW', false);
  return { draft: out, changed, notes: got.notes };
}

/** 구매요청서에 비교견적서(업체 2곳 이상)가 드는 구매 총액(원) — 2026-10-17 계약. 막지 않고 알리기만 한다. */
const ORDER_COMPARE_QUOTE = 5_000_000;
/** 구매요청서 구매 물품 표에서 단위가 비었을 때 넣는 단위(orderAuto). */
const ORDER_UNIT = 'EA';

/** 날짜(YYYY-MM-DD)에 며칠을 더한다 — 꼴이 틀리면 빈 글. */
const plusDays = (ymd, n) => {
  if (!ymdOf(ymd)) return '';
  const d = new Date(`${ymd}T00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 구매요청서의 특기사항 — 선행 품의(구매 품의 문서번호)가 있으면 그 승인에 따른 요청, 없으면 '해당 없음'(양식이 비면 막는다). */
const featureOf = (doc, title) => (doc ? `연구업무추진품의 ${doc}${title ? `(${title})` : ''} 승인에 따른 구매 요청` : '해당 없음');
/** orderAuto 가 쓴 특기사항인가 — 손대지 않았으면 선행 품의 칸을 고칠 때 따라간다(구매의 요약 줄이 품목 요지를 따라가듯). */
const AUTO_FEATURE_RE = /^(해당 없음|연구업무추진품의 .* 승인에 따른 구매 요청)$/;

/** 구매요청서의 첨부자료 안내문구 — 첨부 목록의 문서마다 "1. 견적서 1부." 한 줄씩, 목록이 비면 갈래의 기본 문서(견적서) 한 줄. */
const attachNoteOf = (attach) => {
  const labels = (attach || []).map((a) => String(a?.label ?? '').trim()).filter(Boolean);
  return (labels.length ? labels : [KINDS.order?.doc || '견적서']).map((label, i) => `${i + 1}. ${label} 1부.`).join('\n');
};

/**
 * 구매요청서(구매의뢰)의 셈하는 칸(레시피 order/purpose.yaml 의 from: auto·setup)을 채운다 — outsideAuto 와 같은 꼴, 사용자가 고친 칸(touched)은 둔다:
 *   수요시기(demandDate) 비면 오늘+14일(원본 purchase_order fieldmap 의 derived.demand_date).
 *   특기사항(feature) 비면 선행 품의(sourceDoc — 구매 품의에서 넘어온 문서번호)가 있으면 "연구업무추진품의 {번호}({제목}) 승인에 따른 구매 요청", 없으면 "해당 없음"
 *     (상신 검사가 빈 특기사항을 막는다 — 2026-10-17 실측). 이 함수가 쓴 글이면 손대지 않은 한 선행 품의 칸을 고칠 때 따라간다.
 *   계정과목명(subjectName) 비면 고른 과제의 계정.
 *   I/O 코드·I/O 명·계정과목코드·계정과목명·예산금액 — 과제에 회계 I/O 와 회계 예산 스냅샷(R&D 탭의 회계 조회, src/eacct.js orderBudgetOf)이 있으면 빈 칸만 채운다(2026-10-17).
 *   첨부자료 안내문구(attachNote) 비었거나 손대지 않았으면 첨부 목록으로 "1. 견적서 1부." 줄들.
 * @param {{project?: object|null, today?: string, touched?: string[]}} [opts]
 * @returns {{draft: object, changed: string[]}}
 */
export function orderAuto(draft = {}, { project = null, today = '', touched = [] } = {}) {
  const out = { ...draft };
  const changed = [];
  const put = (key, value) => {
    if (touched.includes(key) || sameValue(out[key], value)) return;
    out[key] = value;
    changed.push(key);
  };
  const empty = (key) => blank(out[key]);
  const due = plusDays(today, 14);
  if (empty('demandDate') && due) put('demandDate', due);
  const feature = String(out.feature ?? '').trim();
  if (!feature || (!touched.includes('feature') && AUTO_FEATURE_RE.test(feature))) {
    put('feature', featureOf(String(out.sourceDoc ?? '').trim(), String(out.sourceTitle ?? '').trim()));
  }
  // 예산 내역 — 과제에 회계 I/O(R&D 탭의 회계 조회 — src/eacct.js, 2026-10-17)가 있으면 I/O 코드·I/O 명과, 과제의 계정에 맞는 계정 줄의 계정과목코드·계정과목명·예산금액(기초+전용).
  // 빈 칸만 채운다(사람이 고친 값·다른 계정을 적은 값은 둔다). 계정 줄이 없으면 계정과목명은 전처럼 과제의 계정 이름.
  const ea = orderBudgetOf(project);
  if (ea) {
    if (empty('ioCode')) put('ioCode', ea.ioCode);
    if (empty('ioName') && ea.ioName) put('ioName', ea.ioName);
    // 계정과목명이 이미 적혀 있으면(선행 품의의 구매계정 '연구활동비(문헌구입비)' 꼴) 그 이름의 계정 줄이 과제의 계정보다 먼저다 — 코드·예산금액은 그 줄로
    // (2026-10-29 사용자 지정: "계정과목코드, 예산부서명 또는 I/O명 예산금액을 갖어와야 하는데"). 이름은 사람이 읽기 좋은 적힌 글 그대로 둔다.
    const acct = project?.acct?.io === ea.ioCode ? project.acct : null;
    const named = empty('subjectCode') && !empty('subjectName') ? acctRowFor(acct, out.subjectName) : null;
    if (named) put('subjectCode', named.code);
    else if (ea.subjectCode) {
      if (empty('subjectCode')) put('subjectCode', ea.subjectCode);
      if (empty('subjectName')) put('subjectName', ea.subjectName);
      if (empty('budgetAmount') && ea.budgetAmount != null) put('budgetAmount', ea.budgetAmount);
    } else if (empty('subjectCode') && empty('subjectName') && !String(project?.account ?? '').trim()) {
      // 과제의 계정도 적힌 계정도 없으면 — 구매에 쓸 수 있는 줄(인건비·연구수당·간접비·위탁이 아니고 예산이 있는 줄)이 하나뿐일 때만 그 줄(src/eacct.js soleOrderRow, 2026-10-29).
      const sole = soleOrderRow(acct);
      if (sole) {
        put('subjectCode', sole.code);
        put('subjectName', sole.name);
      }
    }
    // 과제의 계정과 맞는 줄이 없어도 계정과목코드가 적혀 있으면(선행 품의·사람이 적음) 그 줄의 예산금액(2026-10-29 사용자 지정: "요건 네가 못찾냐?").
    const code = String(out.subjectCode ?? '').trim();
    const row = code && project?.acct?.io === ea.ioCode ? (project.acct.rows || []).find((r) => r.code === code) : null;
    if (row && empty('budgetAmount')) put('budgetAmount', row.budget);
  }
  const account = String(project?.account ?? '').trim();
  if (empty('subjectName') && account) put('subjectName', account);
  // 구매 물품 표의 단위·예상단가 — 견적서에 없어 비었으면 단위는 EA, 예상단가는 예상금액 ÷ 수량(0 으로 읽힌 것도 빈 것으로). 적힌 값은 둔다(2026-10-29 사용자 지정: "단위랑 예상단가도 넣어줘야하는데").
  if (Array.isArray(out.items) && out.items.length) {
    const items = out.items.map((it) => {
      if (!it || typeof it !== 'object') return it;
      const qty = Number(it.qty);
      const amount = Number(it.amount);
      const price = Number(it.unitPrice);
      const next = { ...it };
      if (blank(it.unit)) next.unit = ORDER_UNIT;
      if ((it.unitPrice == null || it.unitPrice === '' || price === 0) && amount > 0 && qty > 0) next.unitPrice = Math.round(amount / qty);
      return next;
    });
    if (JSON.stringify(out.items) !== JSON.stringify(items)) {
      out.items = items;
      changed.push('items');
    }
  }
  if (empty('attachNote') || !touched.includes('attachNote')) put('attachNote', attachNoteOf(out.attach));
  return { draft: out, changed };
}

/**
 * 읽은 문서(레시피가 만든 읽기 작업 gongmun.<갈래>의 답)로 갈래의 초안을 만든다. 화면의 칸이 이것을 들고, 사용자가 고친다.
 * 칸마다 어디서 오는지는 레시피 purpose.yaml 의 from 이다 — 문서에서 읽는 칸은 읽기의 키가 칸의 key 와 같다.
 * @param {'purchase'|'edu'|'trip'|'order'|'outside'} kind
 * @param {object} rec 관문(src/input.js structure)을 지난 기록
 * @param {{me?: string, files?: string[], cut?: object|null}} [ctx] files 는 읽은 파일 이름 — 첨부 목록이 된다. cut 은 오린 견적서(attachWithCut)
 * @returns {{draft: object, notes: string[]}}
 */
export function fromRecord(kind, rec, { me = '', files = [], cut = null } = {}) {
  const k = FIELDS[kind] ? kind : 'purchase';
  const r = rec && typeof rec === 'object' ? rec : {};
  const notes = [];
  if (r.currency && r.currency !== 'KRW') notes.push(`${r.currency} 문서입니다 — 합계를 원화로 고쳐 주세요`);
  const draft = Object.fromEntries(FIELDS[k].map((f) => [f.key, startValue(f, r, me)]));
  draft.currency = r.currency || 'KRW';
  draft.attach = attachWithCut(k, r.parts, files, cut);
  FILL[k]?.(draft, r, notes);
  return { draft, notes };
}

const blank = (v) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
/** 갈래마다 합계가 드는 칸(레시피 purpose.yaml 의 amount_field — 구매 total · 교육 fee · 출장 cost …). */
const AMOUNT_KEYS = new Set(Object.values(RECIPE.purposes).map((p) => p.amount_field).filter(Boolean));

/**
 * 문서를 더 넣어 다시 읽었을 때(교육 견적서 뒤에 교육 내용 캡처 등) 새로 읽은 초안을 쓰던 초안에 얹는다.
 * 사용자가 고친 칸(touched)과, 새로 읽은 값이 빈 칸은 쓰던 값을 둔다. 첨부 목록은 새로 읽은 것(모든 파일)이다.
 */
export function mergeDraft(prev, next, touched = []) {
  const out = { ...next };
  for (const [key, value] of Object.entries(prev || {})) {
    if (key === 'attach') continue;
    if (touched.includes(key) || blank(out[key])) out[key] = value;
  }
  // 고친 합계는 고칠 때의 화폐다 — 원화로 고친 초안에 외화 문서를 더 넣어도 다시 외화가 되지 않게.
  if (prev?.currency && touched.some((k) => AMOUNT_KEYS.has(k))) out.currency = prev.currency;
  // 구매의 요약 줄은 손대지 않았으면 (고쳤을 수도 있는) 품목 요지를 따라간다.
  if ('gist' in out && !touched.includes('summary')) out.summary = summaryOf(out.gist);
  // 교육 구분도 손대지 않았으면 (고쳤을 수도 있는) 교육장소·교육기관을 따라간다.
  if ('mode' in out && !touched.includes('mode')) out.mode = eduModeOf({ ...out, mode: '' });
  // VAT 불포함을 켜 둔 초안이면 새로 읽은 합계(부가세 포함)도 공급가액으로 — 사용자가 고친 합계는 둔다.
  return exVat(out) && !touched.some((k) => AMOUNT_KEYS.has(k)) ? vatSwitched(out) : out;
}

/** 빈 초안 — 문서를 넣지 않고 손으로 쓸 때. */
export function blankDraft(kind, { me = '' } = {}) {
  return fromRecord(kind, {}, { me }).draft;
}

/** 구매 품의 초안에서 구매의뢰 초안으로 그대로 옮기는 칸 — 둘 다 같은 문서(견적서)를 읽어 같은 이름이다(reads 의 items·quoteDate·supply·vat 도). */
const ORDER_CARRY = ['gist', 'vendor', 'total', 'items', 'quoteDate', 'supply', 'vat', 'currency', 'attach'];

/**
 * 구매 품의 초안으로 구매의뢰(구매요청서) 초안을 만든다(2026-10-17 사용자 지정: "그 의뢰서는 구매공문과 연동되어야 하고 … 구매할때 같이 작성할 수 있던지").
 * 빈 구매의뢰 초안 위에 구매 초안의 품목 요지·구매처·합계·품목 표·견적일·공급가액·부가세·통화·첨부를 옮기고, 사업내용은 구매사유(용도가 있으면 " (용도: …)" 를 붙여),
 * 선행 품의 문서번호·제목은 공문 이력의 줄(doc — 구매 품의에서 바로 만들면 없다)에서 온다. 나머지(납품장소·계정과목코드·I/O·예산금액)는 사람이 적고,
 * 수요시기·특기사항·계정과목명·첨부자료 안내문구는 orderAuto 가 채운다.
 * 실행 모드 관문을 지나야 하니 초안의 키는 레시피 order 의 fields ∪ reads ∪ { currency, attach } 밖으로 나가지 않는다.
 * @param {object} purchaseDraft 구매 초안(fromRecord('purchase') 의 꼴 — 비어도 된다)
 * @param {{me?: string, doc?: {id?: string, title?: string}|null}} [opts]
 */
export function orderFromPurchase(purchaseDraft, { me = '', doc = null } = {}) {
  const p = purchaseDraft && typeof purchaseDraft === 'object' ? purchaseDraft : {};
  const out = blankDraft('order', { me });
  for (const key of ORDER_CARRY) {
    if (!(key in p) || blank(p[key])) continue;
    out[key] = Array.isArray(p[key]) ? p[key].map((x) => (x && typeof x === 'object' ? { ...x, ...(Array.isArray(x.files) ? { files: [...x.files] } : {}) } : x)) : p[key];
  }
  if (exVat(p)) out.vatMode = p.vatMode;
  const reason = String(p.reason ?? '').trim();
  const use = String(p.use ?? '').trim();
  out.business = reason ? (use ? `${reason} (용도: ${use})` : reason) : '';
  out.sourceDoc = String(doc?.id ?? '').trim();
  out.sourceTitle = String(doc?.title ?? '').trim();
  return out;
}

/** 초안의 합계(원) — 레시피 purpose.yaml 의 amount_field 칸. 구매는 total, 교육은 fee, 출장은 cost(예상경비), 외부활동은 없다. */
export const amountOf = (kind, draft, costs) => {
  if (kind === 'consult') return consultTotal(draft, costs) ?? draft?.fee;
  const key = RECIPE.purposes[kind]?.amount_field;
  return key ? draft?.[key] : null;
};

/**
 * 한도에 걸렸는가 — limit 까지 쓴다(딱 limit 이면 쓰고, 넘으면 걸린다 — 2026-12-23 사용자 지정: "1000만원 까지 구매작성할 수 있도록").
 * 원화가 아니면 가리지 못한다(unknown) — 합계를 원화로 고치면 다시 본다. amount 는 부가세를 넣은 금액이다(grossOf — VAT 불포함으로 적은 초안도 한도는 부가세 포함으로 본다).
 * @returns {{over: boolean, unknown: boolean, limit: number|null, amount: number|null}}
 */
export function overLimit(kind, draft, costs) {
  const limit = KINDS[kind]?.limit ?? null;
  const amount = grossOf(kind, draft, costs);
  if (!limit) return { over: false, unknown: false, limit, amount };
  if (amount == null || (draft?.currency && draft.currency !== 'KRW')) return { over: false, unknown: true, limit, amount };
  return { over: amount > limit, unknown: false, limit, amount };
}

/* ------------------------------------------------------------ 채팅으로 공문 설정 채우기 */

const TITLE_RE = /\s*(수석|책임|선임|원급|연구원|연구위원|위원|팀장|부장|본부장|소장|박사|PI|님)\.?$/i;
const PERSON_RE = /^[가-힣]{2,4}$/;
const CODE_RE = /^(?=.*\d)[A-Za-z]{1,8}[-_A-Za-z0-9]*\d[-_A-Za-z0-9]*$|^\d{4}[A-Za-z]{2}\d{3,}$/;
const HEADER_RE = /^(no\.?|순번|과제명?|과제\s*이름|과제\s*번호|번호|코드|(연구|과제)?책임자|합의자|pi|비고|기간)$/i;

/** 사람 이름만 남긴다 — "박기도 책임" → "박기도". */
const personOf = (s) => String(s ?? '').trim().replace(TITLE_RE, '').replace(TITLE_RE, '').trim();

/**
 * 붙여 넣은 글에서 공문 설정 조각을 규칙으로 읽는다 — Claude 가 닿지 않을 때(레시피 registries/setup.yaml 의 gongmunSetup 과 같은 모양).
 * 읽는 꼴: 표를 복사한 줄(탭·| 로 나뉜 과제명·과제번호·책임자), "과제: …, 책임자 ○○○", "부서장 ○○○", "부서 …",
 * 그리고 과제 줄 뒤의 "내용: …"(연구목표·연구내용 — 사유를 만드는 근거)·"개요: …"(본문 첫 줄). 과제로 볼 근거(번호·책임자·"과제" 표시·
 * 표의 여러 칸)가 없는 글은 과제로 받지 않는다 — 인사말이 과제가 되면 안 된다. "참조 ○○○" 줄은 받지 않고 넘긴다(참조자는 과제 YAML 의 공문.참조자 —
 * 2026-10-15) — 답에 그렇다고 적는다.
 * @returns {{patch: object, reply: string}}
 */
export function parseSetupLocal(text) {
  const patch = {};
  const projects = [];
  let refsSeen = false;
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // 과제의 내용·개요·별명·연구기간 — 바로 앞 과제에 붙는다(과제가 없으면 지금 고른 과제 몫으로 둔다).
    let m = line.match(/^(?:과제\s*)?(내용|연구\s*내용|연구\s*목표|목표|개요|별명|약칭|연구\s*기간|기간)\s*[:：=]\s*(.+)$/);
    if (m) {
      const key = { 개요: 'about', 별명: 'alias', 약칭: 'alias' }[m[1]] || (/기간$/.test(m[1]) ? 'period' : 'content');
      if (key === 'alias' || key === 'period') {
        (projects.at(-1) || patch)[key] = m[2].trim();
        continue;
      }
      const to = projects.at(-1) || patch;
      to[key] = to[key] ? `${to[key]}\n${m[2].trim()}` : m[2].trim();
      continue;
    }
    m = line.match(/^(?:부서장|팀장|결재자?)\s*[:：=]?\s*(.+)$/);
    if (m) { patch.head = personOf(m[1].split(/[,，]/)[0]); continue; }
    // 참조자는 여기서 받지 않는다 — 과제 YAML 의 공문.참조자(2026-10-15). 줄은 넘기고(과제 줄로 잘못 읽히지 않게) 답에 말한다.
    if (/^참조자?\s*[:：=]?\s*\S/.test(line)) { refsSeen = true; continue; }
    m = line.match(/^(?:기안\s*)?부서\s*[:：=]?\s*(.+)$/);
    if (m) { patch.dept = m[1].trim(); continue; }
    const cells = line.split(/\t|\s*[|│]\s*|\s{2,}|\s*[,，;]\s*/).map((c) => c.trim()).filter(Boolean);
    if (cells.every((c) => HEADER_RE.test(c))) continue;
    const p = { name: '' };
    let labeled = false;
    for (const cell of cells) {
      const lead = cell.match(/^(?:과제\s*|연구\s*)?(?:책임자|합의자?|PI)\s*[:：=]?\s*(.+)$/i);
      if (lead) { p.lead = personOf(lead[1]); continue; }
      const code = cell.match(/^(?:과제\s*)?(?:번호|코드)\s*[:：=]?\s*(.+)$/);
      if (code) { p.code = code[1].trim(); continue; }
      const c = cell.replace(/^과제(?:명|\s*이름|\s*제목)?\s*[:：=]\s*/, '').trim();
      if (c !== cell) labeled = true;
      if (!c || HEADER_RE.test(c)) continue;
      if (!p.code && CODE_RE.test(c)) { p.code = c; continue; }
      if (!p.lead && PERSON_RE.test(personOf(c)) && c.length <= 10) { p.lead = personOf(c); continue; }
      if (c.length > p.name.length) p.name = c;
    }
    if (p.name.length >= 4 && (labeled || p.code || p.lead || cells.length > 1)) projects.push(p);
    // 과제 없이 사람만 — "합의자 박기도". 지금 고른 과제의 합의자가 된다(mergeSetup).
    else if (p.lead && !p.code && cells.length === 1) patch.lead = p.lead;
  }
  if (projects.length) patch.projects = projects.slice(0, MAX_PROJECTS);
  const leads = projects.filter((p) => p.lead).length;
  const bits = [
    projects.length ? `과제 ${Math.min(projects.length, MAX_PROJECTS)}개${leads ? '와 합의자' : ''}` : '',
    patch.lead ? '합의자' : '', patch.alias ? '과제 별명' : '', patch.period ? '연구기간' : '',
    patch.head ? '부서장' : '', patch.dept ? '부서' : '',
  ].filter(Boolean);
  const over = projects.length > MAX_PROJECTS ? ` 과제는 ${MAX_PROJECTS}개까지라 나머지 ${projects.length - MAX_PROJECTS}개는 뺐습니다.` : '';
  const refsNote = refsSeen ? '참조자는 공문 설정이 아니라 과제 YAML(공문.참조자)에 공문 종류별로 적습니다 — 넘겼습니다.' : '';
  return { patch, reply: bits.length ? `${bits.join(' · ')}를 채웠습니다.${over}${refsNote ? ` ${refsNote}` : ''}` : refsNote };
}

const keyOf = (s) => String(s ?? '').replace(/\s/g, '').toLowerCase();
/** 공문 설정 칸의 과제 한 줄. */
export const EMPTY_ROW = Object.freeze({ name: '', alias: '', code: '', job: '', lead: '', period: '', about: '', content: '', account: '' });
/** 과제 없이 와도 지금 고른 과제 몫으로 넣는 칸 — [칸, 사람에게 부르는 이름]. */
const CURRENT_KEYS = [['lead', '합의자'], ['alias', '과제 별명'], ['period', '연구기간'], ['content', '과제 내용']];

/**
 * 채팅으로 받은 조각(레시피 registries/setup.yaml 의 gongmunSetup)을 공문 설정에 얹는다. 과제는 이름이나 번호가 같은 것을 고치고, 없으면 빈 줄에
 * 넣거나 더한다(MAX_PROJECTS 개까지 — 넘치는 것은 skipped). 조각에 없는 칸은 그대로 둔다. 조각의 refs 는 받지 않는다(참조자는 과제 YAML — 2026-10-15).
 * 과제 없이 사람만 왔으면(patch.lead) 지금 고른 과제(current)의 합의자로 넣는다 — 고른 과제가 없으면 skipped 에 적는다.
 * @param {object[]} rows 공문 설정 칸의 과제 줄(이름을 아직 적지 않은 줄도 있다)
 * @param {{current?: string}} [opts] current 는 초안에서 고른 과제의 이름
 * @returns {{rows: object[], preset: object, done: string[], skipped: string[]}}
 */
export function mergeSetup(rows, preset, patch = {}, { current = '' } = {}) {
  const out = (Array.isArray(rows) ? rows : []).map((r) => ({ ...EMPTY_ROW, ...r }));
  const next = normalizePreset(preset);
  const done = [];
  const skipped = [];
  for (const it of Array.isArray(patch?.projects) ? patch.projects : []) {
    const name = String(it?.name ?? '').trim();
    if (!name) continue;
    const fill = {};
    for (const k of ['alias', 'code', 'lead', 'period', 'about', 'content']) if (String(it[k] ?? '').trim()) fill[k] = k === 'lead' ? personOf(it[k]) : String(it[k]).trim();
    const hit = out.find((r) => (r.name && keyOf(r.name) === keyOf(name)) || (fill.code && r.code && keyOf(r.code) === keyOf(fill.code)));
    const target = hit || out.find((r) => !String(r.name).trim()) || (out.length < MAX_PROJECTS ? out[out.push({ ...EMPTY_ROW }) - 1] : null);
    if (!target) { skipped.push(name); continue; }
    Object.assign(target, fill, { name: hit ? target.name || name : name });
    const extra = [fill.alias ? `별명 ${fill.alias}` : '', fill.period ? '연구기간' : '', fill.content ? '내용' : ''].filter(Boolean);
    done.push(`${hit ? '과제 고침' : '과제 등록'} — ${target.name}${fill.lead ? ` (합의자 ${fill.lead})` : ''}${extra.map((x) => ` · ${x}`).join('')}`);
  }
  // 과제 없이 사람·별명·연구기간·내용만 — 지금 고른 과제 몫이다.
  const row = current ? out.find((r) => keyOf(r.name) === keyOf(current)) : null;
  const unknown = '어느 과제인지 모릅니다 — 과제를 고르거나 과제명과 함께 적어 주세요';
  for (const [key, label] of CURRENT_KEYS) {
    const raw = String(patch?.[key] ?? '').trim();
    if (!raw) continue;
    const value = key === 'lead' ? personOf(raw) : raw;
    // 사람·별명은 무엇을 넣었는지 말하고, 긴 글(연구기간·내용)은 칸 이름만 말한다.
    const said = key === 'lead' || key === 'alias' ? `${label} ${value}` : label;
    if (row) { row[key] = value; done.push(`${said} — ${row.name}`); }
    else skipped.push(`${said}(${unknown})`);
  }
  if (String(patch?.dept ?? '').trim()) { next.dept = String(patch.dept).trim(); done.push(`부서 ${next.dept}`); }
  if (String(patch?.head ?? '').trim()) { next.head = personOf(patch.head); done.push(`부서장(결재자) ${next.head}`); }
  if (patch?.refs != null && String(patch.refs).trim()) skipped.push('참조자(공문 설정이 아니라 과제 YAML 의 공문.참조자에 공문 종류별로 적습니다)');
  return { rows: out, preset: normalizePreset(next), done, skipped };
}

/* ------------------------------------------------------------ 결재선 */

const same = (a, b) => !!a && !!b && String(a).replace(/\s/g, '') === String(b).replace(/\s/g, '');

/**
 * 결재선. 부서 품의라 부서장이 결재(전결)하고, 과제 예산을 쓰므로 과제책임자가 합의한다(2026-10-07 사용자 지정).
 * 합의는 마지막 자리에 둘 수 없다(전자결재 결재선 화면의 제약 — 원본 appline.py) — 그래서 기안 → 합의 → 결재 순이다.
 * 과제책임자가 기안자 본인이면 합의는 뺀다. 본인이 아니면 언제나 합의자다 — 부서장이 과제책임자여도 합의에 넣고 그렇다고 적는다
 * (2026-10-08 사용자 지정: "과제 책임자가 본인이 아니면 과제 책임자 합의로 들어가야 함". 원본 rules.py 의 resolve_internal_agreement 는 부서장이면 뺐다).
 *
 * 결재는 부서장(팀장)부터 위임전결의 전결권자까지 아래에서 위로 선다 — 마지막 결재자가 전결이다(delegationOf, 2026-10-08 사용자 지정
 * "위임전결도 같이 입력"). 갈래(kind)를 주지 않으면 부서장 전결이다. 공문 설정에 이름이 없는 직책은 missing 에 남는다 — 화면이 채우라고 보인다.
 * 참조자는 고른 과제의 사람(projectRefs — R&D 탭 행정지원에서 참조로 고른 사람과 과제 YAML 의 공문.참조자에 이 갈래로 적힌 사람)과, 구독 줄의 사용자 가운데
 * 기안자가 아닌 사람(subUserRefs — 2026-12-23)이다(lineRefs).
 * 결재선에 이미 선 사람은 참조에서 뺀다. lead·refs 를 주면(공문 기록의 과제 책임자·참조자 칸 — actions/spec/gongmun) 과제의 것 대신 그것을 쓴다.
 * @param {{kind?: string, draft?: object, rank?: string, lead?: string|null, refs?: string[]|null}} [opts] rank 는 이 공문에서 고른 전결권자(비면 규정대로)
 * @returns {{steps: {role:string, name:string, why?:string}[], refs: string[], notes: string[], missing: string[], delegation: object|null}}
 */
export function approvalLine({ me = '', preset = {}, project = null, kind = '', draft = {}, rank = '', lead: leadIn = null, refs: refsIn = null, consultCosts } = {}) {
  const p = normalizePreset(preset);
  const notes = [];
  const steps = [{ role: '기안', name: me || '나' }];
  // 과제를 고르지 않는 갈래(외부강의등 신고서)는 합의가 없다 — 담당 → 팀장(지난 신고서의 결재선). 과제의 참조자도 없다.
  const picks = KINDS[kind]?.project !== false;
  const lead = picks ? String(leadIn || project?.lead || '').trim() : '';
  if (lead && same(lead, me)) notes.push('과제책임자가 기안자라 합의는 뺐습니다');
  else if (lead) {
    steps.push({ role: '합의', name: lead, why: '과제책임자' });
    if (same(lead, p.head)) notes.push('과제책임자가 부서장이라 합의와 결재가 같은 사람입니다');
  }
  const delegation = kind ? delegationOf(kind, draft, { rank, consultCosts }) : null;
  const missing = [];
  for (const r of RANKS.slice(0, RANKS.indexOf(delegation?.rank || RANKS[0]) + 1)) {
    const name = p[RANK_KEY[r]];
    if (name) steps.push({ role: '결재', name, why: RANK_WHY[r] || r });
    else missing.push(r);
  }
  const refs = !picks ? [] : Array.isArray(refsIn) ? namesOf(refsIn) : lineRefs(project, kind, draft, me);
  return { steps, refs: refs.filter((n) => !steps.some((s) => same(s.name, n))), notes, missing, delegation };
}

/**
 * 이 과제의 이 갈래의 참조자 — 먼저 R&D 탭의 행정지원에서 참조로 고른 사람(support — 갈래를 가리지 않는다, 2026-10-16 사용자 지정: 담당 직원은
 * 행정 담당으로 참조에 들고 참조는 "과제 마다 다름. 구매교육출장 이런거랑 달리"), 그 뒤에 과제의 refs({ 공문 종류: 이름[] }, 연구개발계획서 YAML 의
 * 공문.참조자 — src/rnd.js 의 normalizeRefs)에서 갈래의 키(purchase)·이름(구매)·제목(구매품의)으로 찾은 사람(공백·대소문자는 보지 않는다).
 * 같은 이름은 한 번. 어디에도 없으면 빈 목록 — 참조 없이 쓴다. 갈래를 모르면 비운다.
 */
export function projectRefs(project, kind = '') {
  const map = project?.refs && typeof project.refs === 'object' ? project.refs : {};
  const keys = [kind, KINDS[kind]?.label, KINDS[kind]?.title].filter(Boolean).map(keyOf);
  if (!keys.length) return [];
  const hit = Object.entries(map).find(([k]) => keys.includes(keyOf(k)));
  return namesOf([...supportRefs(project), ...(hit ? namesOf(hit[1]) : [])]);
}

/**
 * 구독 줄의 사용자 가운데 기안자가 아닌 사람 — 참조자로 선다(2026-12-23 사용자 지정: "사용자를 넣으면 기안자랑 사용자가 같지 않으면 참조로 사용자를 넣어줘").
 * 구독 줄이 있는 갈래(레시피 purpose.yaml 의 subscription — 구매)에서만. 처음 나온 차례, 같은 이름은 한 번(공백은 보지 않는다).
 */
export function subUserRefs(kind, draft, me = '') {
  if (!RECIPE.purposes[kind]?.subscription) return [];
  const out = [];
  for (const l of subLinesOf(draft?.subs)) if (l.user && !same(l.user, me) && !out.some((n) => same(n, l.user))) out.push(l.user);
  return namesOf(out);
}

/** 이 공문의 참조자 — 과제의 참조자(projectRefs) 뒤에 구독 줄의 사용자(subUserRefs). 같은 사람은 한 번. 결재선에 이미 선 사람은 approvalLine 이 뺀다. */
export function lineRefs(project, kind, draft = {}, me = '') {
  const own = projectRefs(project, kind);
  return namesOf([...own, ...subUserRefs(kind, draft, me).filter((n) => !own.some((o) => same(o, n)))]);
}

/* ------------------------------------------------------------ 위임전결 */

/** 전결권자의 직책 — 아래에서 위로(레시피 registries/delegation.yaml 의 ranks). */
export const RANKS = [...RECIPE.delegation.ranks];
/** 직책 → 공문 설정의 이름 칸. 팀장은 부서장 칸이다. */
export const RANK_KEY = { 팀장: 'head', 소장: 'director', 본부장: 'chief' };
/** 결재선 화면에서 직책을 부르는 이름 — 팀장은 이 확장이 처음부터 '부서장'이라 불렀다. */
export const RANK_WHY = { 팀장: '부서장' };

/**
 * 이 공문의 전결권자 — 레시피의 rule_key 가 가리키는 위임전결 규정(금액 구간·국내/해외 구분·고정)으로 정한다. rank 를 주면 그것이 이긴다(사용자가 고른 것).
 * 금액 기준인데 금액을 모르면 맨 아래 구간으로 두고 unknown 으로 알린다.
 * @returns {{rank:string, auto:string, overridden:boolean, rule:string, label:string, source:string, basis:string, unknown:boolean}|null}
 */
export function delegationOf(kind, draft = {}, { rank = '', consultCosts } = {}) {
  const p = RECIPE.purposes[kind];
  const rule = p && RECIPE.delegation.rules[p.rule_key];
  if (!rule) return null;
  let auto = '';
  let basis = '';
  let unknown = false;
  if (rule.basis === 'amount') {
    const amount = grossOf(kind, draft, consultCosts);
    unknown = amount == null;
    auto = (unknown ? rule.steps[0] : rule.steps.find((s) => s.max == null || amount <= s.max)).approver;
    basis = unknown ? '금액 모름' : `${won(amount)}${exVat(draft) ? '(VAT 포함)' : ''}`;
  } else if (rule.basis === 'division') {
    const keys = Object.keys(rule.divisions);
    basis = keys.includes(draft?.[rule.division_field]) ? draft[rule.division_field] : keys[0];
    auto = rule.divisions[basis];
  } else auto = rule.approver;
  const chosen = RANKS.includes(rank) ? rank : auto;
  return { rank: chosen, auto, overridden: chosen !== auto, rule: p.rule_key, label: rule.label, source: rule.source, basis, unknown };
}

/* ------------------------------------------------------------ 문서설정 */

const DS_KEYS = ['retention', 'docNo', 'receiver', 'scope', 'emergency', 'approvingOpen', 'drm', 'tag'];
/** 문서설정의 선택지 — 보존년한(코드 → 이름)·공개범위(이름 → 코드)·수신처(레시피 settings.yaml 의 options). */
export const SETTING_OPTIONS = RECIPE.settings.options;

/** 이 공문에서 바꾼 문서설정만 — 아는 칸·아는 값만 남긴다(패널이 초안에 담아 둔다). */
export function settingPatch(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  for (const k of DS_KEYS) {
    if (!(k in r) || r[k] == null) continue;
    if (['emergency', 'approvingOpen', 'drm'].includes(k)) out[k] = !!r[k];
    else if (k === 'docNo') out[k] = String(r[k]).replace(/\D/g, '').slice(0, 8);
    else out[k] = String(r[k]).trim().slice(0, 60);
  }
  if (out.retention && !(out.retention in SETTING_OPTIONS.retention)) delete out.retention;
  if (out.scope && !(out.scope in SETTING_OPTIONS.scope)) delete out.scope;
  if (out.receiver && !SETTING_OPTIONS.receiver.includes(out.receiver)) delete out.receiver;
  return out;
}

/**
 * 공문 설정의 부서에서 팀 이름 — 레시피 settings.yaml 의 teams 표에 있는 팀('연구본부 수소전기추진연구팀' 처럼 앞말이 붙어도 찾는다), 없으면 부서 칸의 마지막 말.
 * 문서설정의 Doc No. 찾기와, 결재선 조직도에서 이름이 같은 사람을 가르는 기준('이름[팀]' 의 팀)이 같이 쓴다.
 */
export function teamOf(preset = {}) {
  const pre = normalizePreset(preset);
  const known = Object.keys(RECIPE.settings.teams || {}).find((t) => keyOf(pre.dept).includes(keyOf(t)));
  return known || pre.dept.trim().split(/\s+/).pop() || '';
}

/**
 * 문서번호 코드(문서설정 Doc No.) 후보 — 레시피 settings.yaml 의 doc_no_options(문서설정 창 ddlDocNo 의 코드와 영문 팀 이름 전부, 2026-10-08 캡처)와
 * teams(한글 팀 이름 → 코드)로 부서 칸의 글에 맞는 코드를 찾는다(2026-10-09 사용자 지정: "부서는 내 부서를 입력하면 되고 2개면 선택하라고").
 * 코드가 적혀 있으면 그 코드가 목록에 있는지만 본다(set | unknown). 비어 있으면 부서로 찾는다 — 한글 팀 이름이 부서 글에 들어 있거나, 영문 이름이 부서 글에
 * 들어 있거나(영문으로 적었을 때), 부서 글(넉 자 이상)이 영문 이름에 들어 있으면 후보다: one | many | none, 부서도 비면 empty.
 * @returns {{state:'set'|'unknown'|'one'|'many'|'none'|'empty', code:string, name:string, matches:{code:string,name:string,team:string}[], all:{code:string,name:string,team:string}[]}}
 */
export function docNoCandidates(dept = '', docNo = '') {
  const S = RECIPE.settings;
  const koOf = Object.fromEntries(Object.entries(S.teams || {}).map(([ko, code]) => [String(code), ko]));
  const all = Object.entries(S.doc_no_options || {}).map(([code, name]) => ({ code: String(code), name: String(name), team: koOf[String(code)] || '' }));
  const code = String(docNo || '').trim();
  if (code) {
    const hit = all.find((o) => o.code === code);
    return { state: hit ? 'set' : 'unknown', code, name: hit?.name || '', matches: hit ? [hit] : [], all };
  }
  const key = keyOf(dept);
  if (!key) return { state: 'empty', code: '', name: '', matches: [], all };
  const matches = all.filter((o) => (o.team && key.includes(keyOf(o.team))) || key.includes(keyOf(o.name)) || (key.length >= 4 && keyOf(o.name).includes(key)));
  const one = matches.length === 1 ? matches[0] : null;
  return { state: one ? 'one' : matches.length ? 'many' : 'none', code: one?.code || '', name: one?.name || '', matches, all };
}

/**
 * 문서설정 — 레시피의 defaults < 갈래의 프로파일(purpose.yaml 의 document_setting) < 이 공문에서 바꾼 것(override). 문서번호(Doc No.)는
 * 기안 팀 채번이다 — 공문 설정의 문서번호 부서, 비면 부서 이름으로 teams 표에서 찾는다(부서 칸에 '연구본부 …' 처럼 앞말이 붙어도 찾는다).
 * 검색 키워드(tag)는 레시피 글의 {과제별명} 자리를 고른 과제(ctx.project)의 별명으로 바꾼다 — 별명이 없거나 과제를 고르지 않았으면 빈 칸.
 * 출장·외부활동은 프로파일(출장품의·외부활동)이 '출장'·'외부활동' 으로 둔다(2026-10-12 사용자 지정: "연구개발 별칭이 있다면 그걸 넣어줘,
 * 외부활동이면 외부활동, 출장이면 출장"). 패널은 과제를 바꿀 때마다 다시 셈하고, 칸에서 고친 것(override.tag)만 이 공문에 남긴다.
 * receiverValue 는 문서설정 창의 SetReceiverValue 에 그대로 가는 '<코드>-,-<글>' 이다 — 부서 수신(총무팀)은 레시피 settings.yaml 의 receivers 표(수신처 고르기 창의
 * 부서 목록 값과 글, 2026-10-17 실측)에서, 내부결재·KRE 는 값과 글이 이름 그대로다.
 * @param {{project?:object|null}} [ctx] 고른 과제(alias 가 별명)
 * @returns {{profile:string, retention:string, retentionText:string, docNo:string, docNoFrom:string, receiver:string, receiverValue:string, scope:string, scopeCode:string,
 *   emergency:boolean, approvingOpen:boolean, drm:boolean, tag:string}}
 */
export function docSettingOf(kind, preset = {}, override = {}, { project = null } = {}) {
  const S = RECIPE.settings;
  const profile = RECIPE.purposes[kind]?.document_setting || Object.keys(S.profiles)[0];
  const base = { ...S.defaults, ...(S.profiles[profile] || {}) };
  const pre = normalizePreset(preset);
  const team = Object.keys(S.teams || {}).find((t) => keyOf(pre.dept).includes(keyOf(t)));
  const auto = base.doc_no === 'team' ? (pre.docNo || (team ? String(S.teams[team]) : '')) : String(base.doc_no || '');
  const o = settingPatch(override);
  const tag = String(base.tag || '').split('{과제별명}').join(String(project?.alias || '').trim()).trim().slice(0, 60);
  const out = {
    profile, retention: String(base.retention), docNo: auto, receiver: base.receiver, scope: base.scope,
    emergency: !!base.emergency, approvingOpen: !!base.approving_open, drm: !!base.drm, tag, ...o,
  };
  out.docNoFrom = o.docNo ? '이 공문' : pre.docNo ? '공문 설정' : team ? `부서(${team})` : '';
  out.retentionText = S.options.retention[out.retention] || out.retention;
  out.scopeCode = S.options.scope[out.scope] || '';
  const dept = S.receivers?.[out.receiver];
  out.receiverValue = dept ? `${dept.code}-,-${dept.text}` : `${out.receiver}-,-${out.receiver}`;
  return out;
}

/** 문서설정을 한 줄로 — 보존 10년 · Doc No. 8100 · 수신 내부결재 · 공개 결재선 · 키워드 차단기 과제(검색 키워드는 있을 때만) */
export function settingText(s) {
  const flags = [s.emergency ? '긴급' : '', s.approvingOpen ? '진행공개' : '', s.drm ? 'DRM' : '', s.tag ? `키워드 ${s.tag}` : ''].filter(Boolean);
  return [`보존 ${s.retentionText}`, `Doc No. ${s.docNo || '없음'}`, `수신 ${s.receiver}`, `공개 ${s.scope}`, ...flags].join(' · ');
}

/** 결재선 자리를 사람에게 부르는 이름. 과제책임자는 '합의자'로 넣는다(2026-10-07 사용자 지정). 전자결재 결재선 화면의 단추는 결재·합의·참조다. */
export const ROLE_LABEL = { 기안: '기안자', 합의: '합의자', 결재: '결재자', 참조: '참조자' };

/** 결재선을 한 줄로 — 기안자 김거화 → 합의자 박기도 → 결재자 노길태 · 참조자 홍길동, 이몽룡 */
export function lineText(line) {
  const head = line.steps.map((s) => `${ROLE_LABEL[s.role] || s.role} ${s.name}`).join(' → ');
  return line.refs.length ? `${head} · ${ROLE_LABEL.참조} ${line.refs.join(', ')}` : head;
}

/* ------------------------------------------------------------ 공문 만들기 */

const span = (from, to) => {
  if (!from) return '';
  if (!to || to === from) return `${dotDate(from)} (1일)`;
  if (to < from) return `${dotDate(from)} ~ ${dotDate(to)}`;   // 끝나는 날이 앞서면 날수를 세지 않는다 — needs 가 알린다
  const days = Math.round((new Date(`${to}T00:00`) - new Date(`${from}T00:00`)) / 86_400_000) + 1;
  return `${dotDate(from)} ~ ${dotDate(to)} (${days}일)`;
};

/** 여러 줄 칸(한 줄에 하나 — 자문 주제 여러 건, 2026-12-14)의 줄들 — 빈 줄은 뺀다. */
const linesOf = (v) => String(v ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

export function firstTopicSummary(value) {
  const lines = linesOf(value);
  return lines.length > 1 ? lines[0] + ' 외 ' + (lines.length - 1) + '건' : (lines[0] || '');
}

// 메일 주제는 검토요청 문건 표와 같은 자문 건 번호를 쓴다. 여러 문서를 묶은 건도 주제는 한 줄이다.
function consultTopics(subject, works, cases) {
  const lines = linesOf(subject);
  if (!lines.length) return '';
  const topics = works?.length
    ? works.map(({ topic, report }, i) => ({ title: String(topic || '').trim() || consultReportTitle(report), number: i + 1 }))
    : taggedConsultCases(cases).filter(r => r.tag).map(r => ({ title: r.topic || r.report, number: Number(r.tag.match(/\d+/)[0]) }));
  const tag = /^\[\s*자문\s*(\d+)\s*(?:-\s*\d+\s*)?\]/;
  const numbers = lines.map((line, i) => Number(tag.exec(line)?.[1])
    || (topics[i]?.title === line ? topics[i] : topics.find(t => t.title === line))?.number);
  // 여러 건을 아우르는 제목을 직접 한 줄로 썼으면 특정 건에만 붙이지 않는다.
  if (lines.length === 1 && !numbers[0] && new Set(topics.map(t => t.number)).size > 1) return `   ${lines[0]}`;
  // 일부 제목을 직접 바꿔도 명시된 번호나 건과 일치하는 번호를 중복 배정하지 않는다.
  const used = new Set(numbers);
  let next = 1;
  return lines.map((line, i) => {
    if (tag.test(line)) return `   ${line}`;
    while (used.has(next)) next++;
    return `   [자문${numbers[i] || next++}] ${line}`;
  }).join('\n');
}

/**
 * 위원 추가 카드의 원 자문 한 줄(2026-12-19 사용자 지정: "추가로 참여하는 사람 어떤 자문문서인지 공문을 작성할 수 있도록") — 본문 틀의 {위원추가?}.
 * origin 은 패널이 원 카드에서 짓는 것 { name, subject, works: ['[자문1] 문건' …], doc: { stage, docNo, date } | null }. 문건은 이 카드의 위원에게 배정한 건만(works 의 차례가
 * 원 카드와 같다 — [자문N] 도 같다), 아직 배정이 없으면 원 카드의 문건 전부. 원 공문은 문서번호를 알 때만 적는다. 위원 추가 카드가 아니면 빈 글(줄이 빠진다).
 */
function consultOrigin(subject, origin, works, cases) {
  if (!origin || typeof origin !== 'object') return '';
  const name = String(origin.name || '').trim() || firstTopicSummary(origin.subject || subject);
  const d = origin.doc;
  const doc = d?.docNo ? `${d.stage === 'after' ? '자문 후' : '자문 전'} 공문 ${d.docNo}${dotDate(d.date) ? `, ${dotDate(d.date)}` : ''}` : '';
  const rows = namedCases(cases);
  const mine = (Array.isArray(works) ? works : []).map((w, i) => ({ w, label: `[자문${i + 1}] ${String(w?.topic || '').trim() || consultReportTitle(w?.report)}` }))
    .filter(({ w }) => rows.some((r) => r.report === String(w?.report || '').trim() && r.topic === String(w?.topic || '').trim())).map((x) => x.label);
  const docs = mine.length ? mine : (Array.isArray(origin.works) ? origin.works : []).map((x) => String(x || '').trim()).filter(Boolean);
  return `「${name}」 자문${doc ? `(${doc})` : ''}에 위 자문위원 추가${docs.length ? ` — ${docs.join(' · ')}` : ''}`;
}

// 서면으로 바꾼 뒤에도 장소 칸에 예전 회의실이 남을 수 있다. 반대로 대면·온라인으로 바꾸면 이전의 '서면'은 장소로 쓰지 않는다.
export function consultPlace(method, place) {
  const where = String(place ?? '').trim();
  const mode = String(method ?? '').trim();
  if (mode === WRITTEN) return WRITTEN;
  const label = mode === '대면' ? '면담' : mode;
  if (!label) return where === '대면' ? '면담' : where;
  if (!where || [WRITTEN, '대면', '면담', '온라인'].includes(where)) return label;
  return where.startsWith(label) ? where : label + ' (' + where + ')';
}

/** 공문·카드 요약용. 명세의 자문 방식은 하나이므로 혼합 표시는 출력할 때만 만든다. */
export const consultMethods = terms => [...new Set((terms || []).map(t => t.method).filter(Boolean))];

/** 틀 자리의 꼴 — 레시피 body_spec.yaml 의 show. period·qty 는 두 칸([시작, 끝]·[수량, 단위])을 받는다. join·first·numbered 는 여러 줄 칸을 한 줄에 ` · ` 로 · '첫 줄 외 n건' · 줄마다 번호(혼자 한 줄을 차지하는 자리). */
const SHOW = {
  text: (v) => (v == null ? '' : String(v)),
  won: (v) => won(moneyOf(v)),
  date: (v) => dotDate(v),
  period: (from, to) => span(from, to),
  count: (v) => (Array.isArray(v) && v.length ? String(v.length) : ''),
  qty: (qty, unit) => (qty != null && qty !== '' ? `${Number(qty).toLocaleString('ko-KR')}${unit || ''}` : ''),
  clock: (start, end) => [timeOf(start), timeOf(end)].filter(Boolean).join(' ~ '),
  duration: (hours, mins) => {
    const [h, m] = [moneyOf(hours), moneyOf(mins)];
    return [h ? `${h}시간` : '', m ? `${m}분` : ''].filter(Boolean).join(' ') || (h === 0 && m == null ? '0시간' : '');
  },
  join: (v) => linesOf(v).join(' · '),
  consultType: (method, place) => consultPlace(method, place) === WRITTEN ? '서면 자문' : '자문',
  consultPlace,
  consultRoster,
  consultTopics,
  consultOrigin,
  first: firstTopicSummary,
  // 자리가 한 줄을 혼자 차지할 때 쓴다(fillTemplate 이 그 값의 앞 빈칸을 지킨다) — 한 건이면 번호 없이, 여러 건이면 1) 2) … 줄마다. 들여쓰기는 세 칸.
  numbered: (v) => { const l = linesOf(v); return l.length > 1 ? l.map((x, i) => `   ${i + 1}) ${x}`).join('\n') : (l[0] ? `   ${l[0]}` : ''); },
  // 건당 금액 × 건수 — [건당 금액, 목록]. 목록의 줄마다 금액(fee)이 비었거나 건당 금액과 같을 때만 '(건당 500,000원 × 8건)', 아니면 빈 글(건마다 다르면 합계만 —
  // 2026-12-14 자문 "자문 금액은 건별 얼마,, 전체 예산 얼마.. 이렇게 계산하도록 해줘"). 합계 뒤에 붙이는 자리라 {자문료} {자문료산식~} 처럼 쓴다(비면 줄 끝 빈칸도 지운다).
  rate: (unit, rows) => {
    const u = moneyOf(unit);
    const list = Array.isArray(rows) ? rows : [];
    if (u == null || !list.length || !list.every((r) => moneyOf(r?.fee) == null || moneyOf(r.fee) === u)) return '';
    return `(건당 ${won(u)} × ${list.length}건)`;
  },
};

/**
 * 틀 자리 하나의 값 — row 는 초안(목록 자리면 그 줄)이다. 비었고 or 가 me 면 내 이름, 칸 이름이면 그 칸의 값(자리의 꼴로 — 한 칸 꼴일 때).
 * 목록 자리의 or 는 그 줄의 키가 먼저고, 줄에 없으면 초안(parent)의 칸이다(자문 건의 금액 — 비면 건당 금액).
 */
/** 구독 줄의 꼴(레시피 body_spec.yaml 의 show subPlan·subUser·subPeriod·subCost) → src/gmsubscribe.js subDocLine 의 키. 환율은 초안(parent)의 fxRate 다. */
const SUB_SHOW = { subPlan: 'plan', subUser: 'user', subPeriod: 'period', subCost: 'cost' };

const slotValue = (slot, row, me, parent = null) => {
  if (SUB_SHOW[slot.show]) return subDocLine(row, parent?.fxRate)[SUB_SHOW[slot.show]];
  const from = [].concat(slot.from);
  const args = from.map((k) => row?.[k]);
  if (slot.show === 'consultRoster') args.push(row.people);
  if (slot.show === 'consultTopics') args.push(row.works, row.cases);
  if (slot.show === 'consultOrigin') args.push(row.origin, row.works, row.cases);
  const out = SHOW[slot.show || 'text'](...args);
  if (String(out).trim() || !slot.or) return out;
  if (slot.or === 'me') return me;
  const v = blank(row?.[slot.or]) && parent ? parent[slot.or] : row?.[slot.or];
  return from.length === 1 ? SHOW[slot.show || 'text'](v) : SHOW.text(v);
};

/**
 * 묶은 목록(lists 의 group)의 줄 — group 의 키 값이 같은 줄을 처음 나온 차례로 모은다(자문 건 → 자문위원마다, 2026-12-19 사용자 지정: "각 위원별 자문 건수 및
 * 비용/소속/직위 정도만 테이블로"). 값은 앞뒤 빈칸을 떼고 대소문자를 가리지 않는다(메일).
 */
function groupRows(rows, keys) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify(keys.map((k) => String(row?.[k] ?? '').trim().toLowerCase()));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}

/** 묶인 줄들의 값 — rows 는 줄 수, sum 은 금액의 합(줄의 금액이 비면 or 칸 — 줄에 없으면 초안의 칸, 한 줄이라도 모르면 빈 값), 그 밖은 첫 줄의 값. */
function groupValue(slot, rows, me, parent) {
  if (slot.show === 'rows') return String(rows.length);
  if (slot.show === 'sum') {
    const fees = rows.map((r) => moneyOf(r?.[slot.from]) ?? (slot.or ? moneyOf(blank(r?.[slot.or]) && parent ? parent[slot.or] : r?.[slot.or]) : null));
    return won(feeSummary(fees.map(fee => ({ fee }))).total);
  }
  return slotValue(slot, rows[0], me, parent);
}

/** 틀의 목록({{#이름}} … {{/이름}})마다 줄의 값 — 레시피 body_spec.yaml 의 lists. group 이 있으면 묶은 줄마다 한 줄이다. */
const listsFor = (kind, draft = {}, me = '') => Object.fromEntries(Object.entries((RECIPE.purposes[kind] || RECIPE.purposes.purchase).lists)
  .map(([name, l]) => {
    // 구독 줄은 이름이 있는 줄(품목이 되는 줄)만 적는다 — 서비스·플랜을 아직 고르지 않은 줄은 뺀다.
    const rows = l.from === 'subs' ? subLinesOf(draft?.subs).filter((r) => subPlanName(r)) : Array.isArray(draft?.[l.from]) ? draft[l.from] : [];
    const slots = Object.entries(l.vars);
    if (l.group) return [name, groupRows(rows, l.group).map((g) => Object.fromEntries(slots.map(([n, slot]) => [n, groupValue(slot, g, me, draft)])))];
    return [name, rows.map((row) => Object.fromEntries(slots.map(([n, slot]) => [n, slotValue(slot, row, me, draft)])))];
  }));

/** 자문 공문의 ※ 첨부 맨 앞 한 줄 — 본문 표에서 뺀 세부내역(레시피 consult/body_spec.yaml 의 detail, 2026-12-19). */
export const CONSULT_DETAIL = RECIPE.purposes.consult?.detail || '';

/** 자문 공문이면 첨부 목록 맨 앞에 세부내역 줄을 더한다 — 성명이 있는 자문 건이 있을 때만, 이미 있으면 그대로. */
export function withDetail(kind, attach, draft) {
  const list = Array.isArray(attach) ? attach : [];
  if (kind !== 'consult' || !CONSULT_DETAIL || !namedCases(draft?.cases).length || list.some((a) => a?.label === CONSULT_DETAIL)) return list;
  return [{ label: CONSULT_DETAIL, files: [] }, ...list];
}

/**
 * 자문 세부내역 — 공문 본문 표에서 뺀 자문위원 × 대상 보고서(2026-12-19 사용자 지정: "공문 내용에 자문 세부내역을 넣지 말고 저건 PDF 첨부파일로 넣도록").
 * 위원은 본문 표의 자문위원별과 같은 차례·연번이고, 줄의 값은 {{#자문건}} 과 같다(금액이 비면 건당 자문료). 첨부 PDF 는 src/consultdetail.js 가 그린다.
 * @returns {{title: string, info: string[][], head: string[], groups: {no: number, name: string, org: string, title: string, items: {report: string, fee: string}[]}[], count: number, total: string}}
 */
export function consultDetail(draft = {}, ctx = {}) {
  draft = pricedConsult(draft, ctx.consultCosts);
  const lists = RECIPE.purposes.consult.lists;
  const slots = Object.entries(lists.자문건.vars);
  const value = (row) => Object.fromEntries(slots.map(([n, slot]) => [n, slotValue(slot, row, ctx.me || '', draft)]));
  // 위원으로 묶고 나면 라운드 사이의 순서가 달라질 수 있어 각 줄에 먼저 그 건의 방식을 붙인다.
  const cases = namedCases(draft.cases);
  if (ctx.terms?.length === cases.length) cases.forEach((row, i) => {
    const { method, feeMode, hours } = ctx.terms[i];
    if (!method) return;
    const when = feeMode === 'grade' && hours ? ' ' + hours + '시간' : '';
    row.report = [row.report, method + when].filter(Boolean).join('\n');
  });
  const groups = groupRows(cases, lists.자문위원별?.group || ['name', 'org', 'title', 'email']).map((rows, i) => {
    const first = value(rows[0]);
    return { no: i + 1, name: first.성명, org: first.소속, title: first.직위, items: rows.map((r) => ({ report: value(r).보고서, fee: value(r).금액 })) };
  });
  const vars = varsFor('consult', draft, ctx);
  return {
    title: CONSULT_DETAIL,
    info: [['과제명', vars.과제명], ['자문주제', vars.자문주제], ['자문일자', vars.자문기간]].filter(([, v]) => String(v ?? '').trim()),
    head: ['연번', '자문위원', '소속', '직위', '대상 보고서', '자문료'],
    groups, count: groups.reduce((n, g) => n + g.items.length, 0), total: vars.자문료 || '',
  };
}

/**
 * 틀에 넣을 값. 공통 자리(부서·과제·계정·첨부 — 레시피 registries/vars.yaml)는 여기서 채우고, 갈래의 자리는 레시피 body_spec.yaml 의 vars
 * (어느 칸을 어떤 꼴로)대로 채운다.
 */
/** 사람 이름의 열쇠 — 공백을 뺀 이름(직급 표 ranks 의 키). */
export const rankKey = (name) => String(name ?? '').replace(/\s/g, '');

/**
 * 이름에 직급을 붙인다 — "김거화" → "김거화 수석"(2026-12-23 사용자 지정: "공문에도 직급을 같이 넣어줘"). ranks 는 { 이름(공백 없이): 직급 } —
 * 패널이 e-Class 인명에서 알아 둔 것이다. 모르는 사람·이미 그 직급으로 끝나는 이름은 그대로.
 */
export function withRank(name, ranks) {
  const n = String(name ?? '').trim();
  const rank = n ? String(ranks?.[rankKey(n)] ?? '').trim() : '';
  return rank && !n.endsWith(rank) ? `${n} ${rank}` : n;
}

export function varsFor(kind, draft = {}, { me = '', preset = {}, project = null, today = '', consult, works, origin = null, terms, consultCosts, ranks = null } = {}) {
  if (kind === 'consult') draft = pricedConsult(draft, consultCosts);
  const p = normalizePreset(preset);
  const name = project?.name || '';
  const vars = {
    부서: p.dept, 기안자: me, 과제명: name, 과제별명: project?.alias || name, 과제번호: project?.code || '', 연구기간: project?.period || '',
    // 과제책임자는 직급을 알면 같이 적는다(ranks — withRank).
    과제책임자: withRank(project?.lead || '', ranks),
    과제개요: project?.about || (name ? `「${name}」 과제를 수행하고 있습니다` : ''),
    계정: String(draft.account || '').trim() || project?.account || KINDS[kind]?.account || '',
    오늘: dotDate(today),
    // 자문은 본문 표에서 뺀 세부내역 PDF 가 ※ 첨부 맨 앞에 선다(withDetail).
    // 비교견적서가 드는 구매(품목 하나가 500만원 이상)면 넣지 않았어도 ※ 첨부에 선다(withCompare).
    첨부: attachBlock(withDetail(kind, withCompare(kind, draft, draft.attach?.length ? draft.attach : attachList(kind)), draft)),
  };
  // 교육 구분(제목)은 칸이 비었거나 예전 초안이어도 교육장소·교육기관으로 정한다(eduModeOf — 고른 것이 먼저).
  let d = kind === 'edu' ? { ...draft, mode: eduModeOf(draft) } : draft;
  if (kind === 'consult') {
    const doc = consultDocument(draft, consult?.experts, consultCosts);
    // origin — 위원 추가 카드의 원 자문(consultOrigin). 패널이 카드에서 짓는다.
    d = { ...doc.draft, people: doc.people, works: works ?? consult?.works, origin };
    if (terms?.length && terms.length === d.cases.length) {
      const methods = consultMethods(terms);
      if (methods.length) d.method = methods.join(' · ');
      if ((d.method === WRITTEN) !== (d.place === WRITTEN)) d.place = '';
      if (!consultCosts) d.unit = feeSummary(d.cases.map(r => ({ fee: caseFee(r, d.unit) }))).unit;
    }
  }
  // 부가세 — 칸이 없던 예전 초안과 구독 품의(부가세까지 셈한 합계)는 VAT 포함이다.
  if (FIELDS[kind]?.some((f) => f.key === 'vatMode')) d = { ...d, vatMode: VAT_MODES[exVat(d) ? 1 : 0] };
  for (const [name, slot] of Object.entries((RECIPE.purposes[kind] || RECIPE.purposes.purchase).vars)) vars[name] = slotValue(slot, d, me);
  if (kind === 'consult' && !d.cases.length) vars.자문건수 = '0';
  return vars;
}

/** 틀의 목록 묶음 {{#이름}} … {{/이름}} 을 찾는다 — [온 글, 안의 줄들]. */
const blockOf = (body, name) => new RegExp(`\\{\\{#${name}\\}\\}\\n?([\\s\\S]*?)\\{\\{/${name}\\}\\}`).exec(body);
const indentOf = (src) => /^[ \t]*/.exec(String(src || '').split('\n').find((l) => l.trim()) || '')[0].length;

/**
 * 대신할 목록(레시피 lists 의 instead)의 자리가 없는 틀에 그 자리를 세운다 — 구독 줄이 있는데 틀에 {{#구독}} 이 없으면(그 자리가 생기기 전에 등록한 내 양식)
 * {{#품목}} 묶음을 기본 틀의 {{#구독}} 묶음으로 바꾼다. 들여쓰기는 그 틀의 품목 줄을 따른다. 전에는 품목으로 적혀 사용자·사용 기간이 '사양' 한 줄에 뭉쳐 나갔다
 * (2026-12-24 사용자 지정: "사양 아니고 사용자, 수량아니고 사용기간 … 기간, 사용금액으로 나눠줘야 하고 반영이 안되었네"). 저장된 양식은 고치지 않는다.
 */
function withInstead(kind, body, lists) {
  let out = String(body || '');
  for (const [name, l] of Object.entries(RECIPE.purposes[kind]?.lists || {})) {
    if (!l.instead || !lists[name]?.length || out.includes(`{{#${name}}}`)) continue;
    const old = blockOf(out, l.instead);
    const base = blockOf(DEFAULT_TEMPLATES[kind].body, name);
    if (!old || !base) continue;
    const shift = indentOf(old[1]) - indentOf(base[1]);
    const inner = base[1].split('\n').map((line) => (shift >= 0 ? (line.trim() ? ' '.repeat(shift) + line : line) : line.replace(new RegExp(`^ {0,${-shift}}`), ''))).join('\n');
    out = out.replace(old[0], () => `{{#${name}}}\n${inner}{{/${name}}}`);
  }
  return out;
}

/**
 * 제목과 본문을 만든다. 비어 있는 값은 [이름] 으로 남고 missing 에 적힌다.
 * @returns {{title: string, body: string, form: string, missing: string[]}}
 */
export function compose(kind, draft, ctx = {}, tpl = templateOf(kind, null)) {
  const vars = varsFor(kind, draft, ctx);
  const lists = listsFor(kind, kind === 'consult' ? { ...draft, cases: ctx.consultCosts?.cases ?? namedCases(draft?.cases) } : draft, ctx.me);
  // instead — 그 목록에 줄이 있고 이 틀이 그 목록을 쓰면 대신할 목록은 비운다(구독 품의: {{#구독}} 로 적고 {{#품목}} 은 적지 않는다). 틀에 그 자리가 없으면
  // (예전에 등록한 내 양식) 품목 묶음을 그 자리로 바꿔 쓴다(withInstead). 품목 묶음도 없는 틀은 그대로 둔다.
  tpl = { ...tpl, body: withInstead(kind, tpl.body, lists) };
  // {부가세} 자리가 생기기 전에 등록한 내 양식에는 'VAT 포함' 이 글자로 적혀 있다 — 부가세를 빼고 적는 초안이면 그 글자도 바꿔 쓴다(저장된 양식은 고치지 않는다).
  if (exVat(draft)) tpl.body = tpl.body.replace(/(VAT|부가세)(\s*)포함/g, '$1$2불포함');
  for (const [name, l] of Object.entries((RECIPE.purposes[kind] || {}).lists || {})) {
    if (l.instead && lists[name]?.length && String(tpl.body || '').includes(`{{#${name}}}`)) lists[l.instead] = [];
  }
  const title = fillTemplate(tpl.title, vars, lists);
  const template = kind === 'consult' && !vars.첨부 ? tpl.body.replace(/^※ 첨 *부\s*\n\{첨부\}$/m, '끝.') : tpl.body;
  const body = fillTemplate(template, vars, lists);
  // 메일은 공문 양식(form) 없이 같은 채우기 함수를 쓴다. 주제 목록은 메일의 자체 형식을 따른다.
  if (kind === 'consult') body.text = refreshConsultOverview(body.text, vars, tpl.form ? draft.subject : undefined);
  return { title: title.text.trim(), body: body.text, form: tpl.form, missing: [...new Set([...title.missing, ...body.missing])] };
}

/**
 * 올리기 전에 채워야 할 것. 화면의 "남은 것" 줄에 적는다 — 막지는 않는다(본문은 사용자가 고칠 수 있다). 한도는 따로 막는다.
 * @returns {string[]}
 */
export function needs(kind, draft, { preset = {}, project = null, projects = [], rank = '', setting = {}, consultCosts } = {}) {
  const out = [];
  // 과제를 고르지 않는 갈래(외부활동 — 외부강의등 신고서)는 과제를 묻지 않는다.
  const pick = KINDS[kind]?.project !== false;
  if (pick && !projects.length) out.push('과제 등록(R&D 탭)');
  else if (pick && !project) out.push('과제 선택');
  else if (pick) {
    if (!String(project.lead || '').trim()) out.push('합의자(과제책임자)');
    // 제목 틀에 {과제별명} 이 있는 갈래(교육·출장)는 과제 별명으로 쓴다 — 비면 과제명이 그대로 들어가 길어진다(막지는 않는다).
    if (DEFAULT_TEMPLATES[kind]?.title.includes('{과제별명}') && !String(project.alias || '').trim()) out.push('과제 별명(공문 설정 — 제목)');
  }
  if (!normalizePreset(preset).head) out.push('부서장 이름(공문 설정)');
  if (!normalizePreset(preset).dept) out.push('부서(공문 설정)');
  // 전결권자가 부서장보다 위면(소장·본부장) 그 이름도 있어야 결재선을 세운다. 부서 이름으로 문서번호 부서를 찾지 못하면 적어 달라고 한다.
  for (const r of approvalLine({ preset, kind, draft, rank, consultCosts }).missing) if (r !== RANKS[0]) out.push(`${r} 이름(공문 설정 — 위임전결)`);
  if (normalizePreset(preset).dept && !docSettingOf(kind, preset, setting).docNo) out.push('문서번호 부서(공문 설정)');
  // 꼭 채울 칸 — 레시피 purpose.yaml 에 need 를 적은 칸이 비면 그 이름으로. 꼭 드는 첨부(교육 — 교육 견적서·교육 내용)가 빠졌으면 그것도.
  const d = draft || {};
  for (const f of FIELDS[kind] || []) {
    if (f.need && (f.type === 'money' || f.type === 'number' ? moneyOf(d[f.key]) == null : !String(d[f.key] ?? '').trim())) out.push(f.need);
  }
  const last = (FIELDS[kind] || []).find((f) => f.key === 'to');
  if (last && ymdOf(d.from) && ymdOf(d.to) && d.to < d.from) out.push(`${last.label}(시작하는 날보다 앞섭니다)`);
  for (const doc of missingDocs(kind, d.attach, d)) out.push(`${doc.label}(첨부)`);
  return out;
}

/* ------------------------------------------------------------ 과제 내용으로 사유 쓰기 */

/**
 * 사유 쓰기가 쓰는 칸 — 레시피 purpose.yaml 에서 write 가 있는 칸이다. 사유(from: write)는 하나이고, 용도(교육목적·출장목적·활동목적)는 문서에서
 * 읽은 칸을 다듬어 쓴다. 사유 쓰기가 없는 갈래(write 가 있는 칸이 없다)는 빠진다.
 */
const WRITES = Object.fromEntries(KIND_ORDER.map((k) => [k, FIELDS[k].filter((f) => f.write)]).filter(([, list]) => list.length));
/** 사유 칸과 용도 칸의 key — 갈래마다 이름이 다르다(구매는 use, 교육·출장·외부활동은 purpose). */
export const REASON_KEYS = Object.fromEntries(Object.entries(WRITES).map(([k, list]) => [k, {
  reason: list.find((f) => f.from === 'write').key, use: list.find((f) => f.from !== 'write')?.key,
}]));
/** 사유 칸을 사람에게 부르는 이름(그 칸의 label). */
export const REASON_LABEL = Object.fromEntries(Object.entries(WRITES).map(([k, list]) => [k, list.find((f) => f.from === 'write').label]));

/**
 * 사유를 쓰라고 Claude 에 줄 글(레시피가 만든 작업 gongmunReason.<갈래>의 입력). 과제 내용이 근거이고(R&D 탭의 과제면 연구 내용 — rndProjects),
 * 품의할 것은 레시피 purpose.yaml 의 writing.context(틀과 같은 꼴 — 금액·업체는 넣지 않는다)를 초안으로 채운 줄이다.
 * ask 는 초안의 에이전트 칸에 사용자가 적은 말이다("사유를 시험 장비 쪽으로 다시") — 있으면 지금 적힌 사유와 함께 넘겨 그 말대로 고쳐 쓰게 한다.
 */
export function reasonInput(kind, draft = {}, project = null, { ask = '' } = {}) {
  const p = project || {};
  const k = REASON_KEYS[kind] ? kind : 'purchase';
  const keys = REASON_KEYS[k];
  const said = String(ask || '').trim().slice(0, 1000);
  const context = RECIPE.purposes[k].writing.context;
  const what = fillTemplate(context, varsFor(k, draft, { project }), listsFor(k, draft)).text.split('\n');
  return [
    `품의 종류: ${KINDS[kind]?.title || kind}`,
    `과제명: ${p.name || '(없음)'}`,
    p.code ? `과제번호: ${p.code}` : '',
    p.about ? `과제 개요: ${p.about}` : '',
    `${contentHead(p)}:\n<<<\n${p.content || '(없음)'}\n>>>`,
    nextYearLine(p),
    '',
    '품의할 것:',
    ...what.filter((l) => l.trim()),
    ...(said ? [
      draft[keys.reason] ? `지금 적힌 ${REASON_LABEL[k]}: ${draft[keys.reason]}` : '',
      `사용자의 말:\n<<<\n${said}\n>>>`,
    ] : []),
  ].filter((l) => l !== '').join('\n');
}

/** 과제 내용 줄의 머리 — R&D 탭의 연구 내용이면 그렇다고, 다음 차년도로 본 것(nextYearProject)이면 그 차년도라고 적는다. */
const contentHead = (p) => `과제 내용${p.rnd ? `(R&D 탭의 연구 내용 — ${p.rnd.next ? `다음 차년도인 ${yearLabel(p.rnd.year)}의 ` : ''}연구개발 계획·진행 기록)` : ''}`;
/** 다음 차년도로 볼 때 덧붙이는 한 줄 — 내년에 쓸 것이라 그 차년도의 연구 내용을 근거로 쓰게 한다. */
const nextYearLine = (p) => (p.rnd?.next ? `집행 시기: 다음 차년도(${yearLabel(p.rnd.year)}) — 그 차년도에 쓸 것이므로 그 차년도의 연구 내용을 근거로 씁니다` : '');

/**
 * 써 온 사유·용도를 초안에 넣는다 — 답의 키는 칸의 key 다(레시피 purpose.yaml 에서 write 가 있는 칸). 사유(from: write)는 넣고(누른 사람이 원한 것이다),
 * 문서에서 읽은 칸(용도·교육목적…)은 사용자가 고치지 않았을 때만 바꾼다. 에이전트 칸에 적은 말로 쓴 것(asked)이면 그 칸도 넣는다 — 고쳐 달라고 한 사람이 원한 것이다.
 * @param {object} data 관문을 지난 답(gongmunReason.<갈래>)
 * @param {{touched?: string[], asked?: boolean}} [opts] touched 는 사용자가 고친 칸
 */
export function applyReason(kind, draft, data, { touched = [], asked = false } = {}) {
  const out = { ...draft };
  for (const f of WRITES[kind] || []) {
    const value = String(data?.[f.key] || '').trim();
    const kept = f.from !== 'write' && !asked && touched.includes(f.key) && String(draft?.[f.key] || '').trim();
    if (value && !kept) out[f.key] = value;
  }
  return out;
}

/* ------------------------------------------------------------ 에이전트(채팅) — 초안의 모든 칸과 공문을 읽고 고친다 */

/**
 * 에이전트가 고칠 수 있는 칸 — 갈래마다 레시피의 fields 모두와 reads(칸에는 없지만 초안에 든 것 — 품목 표·견적일·공급가액…) 모두다
 * (2026-12-23 사용자 지정: "채팅은 에이전트지, 공문/작성내용/읽은내용 같이 사용할 수 있게 … 쓰기읽기권한도 다 주고"). 목록(list)은 표 전체를 바꾸고, 나머지는 칸 하나씩 바꾼다.
 */
const AGENT_FIELDS = Object.fromEntries(KIND_ORDER.map((k) => [k, [...FIELDS[k],
  // reads 에는 화면 이름(label)이 없다 — 읽는 법의 첫 마디("견적일·발행일·주문일")를 이름으로 쓴다.
  ...(RECIPE.purposes[k].reads || []).map((r) => ({ ...r, label: r.label || String(r.read || '').split(/[.—(]/)[0].trim() || r.key, extra: true }))]]));
/** 에이전트 작업(gongmunAgent.<갈래>)이 있는 갈래인가. */
export const hasAgent = (kind) => !!RECIPE.tasks[`gongmunAgent.${kind}`];
/** 에이전트에 넘기는 글의 몫(자) — 다리가 입력을 2만 자에서 자른다(src/tasktune.js DEFAULT_TUNE.inputMax). 사용자의 말이 맨 끝이라 그 안에 들게 여기서 먼저 맞춘다. */
const AGENT_ROOM = 19000;
const AGENT_CAP = { ask: 2000, said: 400, turns: 10, value: 1200, list: 4000, title: 200, body: 5000, text: 6000 };
const clipTo = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}…(줄임)` : t; };

/** 칸의 지금 값을 에이전트에게 보이는 글로 — 금액은 숫자, 빈 칸은 (비어 있음). */
function agentShown(f, raw) {
  if (f.type === 'money' || f.type === 'number') return moneyOf(raw) != null ? String(moneyOf(raw)) : '(비어 있음)';
  const s = String(raw ?? '').trim();
  return s ? JSON.stringify(clipTo(s, AGENT_CAP.value)) : '(비어 있음)';
}

/**
 * 에이전트(레시피가 만든 작업 gongmunAgent.<갈래>)에 줄 글 — 화면의 세 탭에 보이는 것을 모두 담는다: 초안의 칸(작성 내용·읽은 내용)과 목록, 지금 공문(제목·본문),
 * 화면의 알림(남은 것·한도·예산·결재선), 과제, 읽은 문서(출처·요약·붙여 넣은 글 — 넣은 파일은 첨부로 따로 간다), 앞서 주고받은 말, 그리고 사용자의 말.
 * 긴 것(붙여 넣은 글)부터 줄여 한도(AGENT_ROOM) 안에 맞춘다 — 사용자의 말은 맨 끝이고 잘리지 않는다.
 * @param {object} [ctx]
 * @param {string} [ctx.ask] 채팅 칸에 적은 말
 * @param {string} [ctx.today] 오늘(YYYY-MM-DD)
 * @param {{title?: string, body?: string, edited?: boolean, form?: string, fixed?: boolean, none?: string}|null} [ctx.doc] 지금 공문 — none 은 아직 만들지 못한 까닭,
 *   fixed 는 칸이 정해진 폼(외부강의등 신고서 — 본문이 칸의 미리보기라 직접 고칠 수 없다)
 * @param {string[]} [ctx.screen] 화면의 알림 줄(남은 것·한도·예산·결재선)
 * @param {{label?: string, from?: string, summary?: string}|null} [ctx.source] 읽은 문서의 머리
 * @param {string[]} [ctx.notes] 읽을 때의 알림
 * @param {string} [ctx.text] 붙여 넣은 글·화면 글자·문서 파일에서 뽑은 글
 * @param {string[]} [ctx.files] 첨부로 같이 보내는 파일 이름
 * @param {{who: 'me'|'ai', text: string}[]} [ctx.history] 앞서 주고받은 말(이번 말은 빼고)
 */
export function agentInput(kind, draft = {}, project = null, { ask = '', today = '', doc = null, screen = [], source = null, notes = [], text = '', files = [], history = [] } = {}) {
  const k = AGENT_FIELDS[kind] ? kind : 'purchase';
  const p = project || {};
  const d = draft || {};
  const scalars = AGENT_FIELDS[k].filter((f) => f.type !== 'list');
  const lists = AGENT_FIELDS[k].filter((f) => f.type === 'list');
  const where = (f) => (f.extra ? '읽은 내용 · 화면에 칸 없음' : f.open ? '작성 내용' : '읽은 내용');
  const attach = (Array.isArray(d.attach) ? d.attach : []).map((a) => `${a.label}${a.files?.length ? `(${a.files.join(', ')})` : ''}`).join(' · ');
  const head = [
    today ? `오늘은 ${today} 입니다.` : '',
    `품의 종류: ${KINDS[k].title}`,
    usesProjectOf(k) ? `과제명: ${p.name || '(고르지 않음)'}` : '',
    p.code ? `과제번호: ${p.code}` : '',
    p.about ? `과제 개요: ${p.about}` : '',
    usesProjectOf(k) ? `${contentHead(p)}:\n<<<\n${p.content || '(없음)'}\n>>>` : '',
    usesProjectOf(k) ? nextYearLine(p) : '',
    '',
    '초안의 칸 — key · 이름 [탭]: 지금 값',
    ...scalars.map((f) => `- ${f.key} · ${fieldLabel(f, d)} [${where(f)}]: ${agentShown(f, d[f.key])}`),
    d.currency && d.currency !== 'KRW' ? `- (읽은 문서의 통화: ${d.currency} — 금액 칸은 원화로 적어야 합니다)` : '',
    ...lists.map((f) => `목록 ${f.key}(${f.label}) — 지금 ${Array.isArray(d[f.key]) ? d[f.key].length : 0}줄:\n${clipTo(JSON.stringify(Array.isArray(d[f.key]) ? d[f.key] : []), AGENT_CAP.list)}`),
    attach ? `첨부 목록: ${attach}` : '',
    '',
    doc?.none ? `지금 공문: 아직 만들지 못했습니다 — ${doc.none}`
      : doc ? `지금 공문${doc.form ? `(양식 ${doc.form})` : ''}${doc.fixed ? ' — 칸마다 양식에 넣는 폼이라 본문은 칸의 미리보기입니다(body 로 고칠 수 없습니다 — 칸을 고칩니다)' : doc.edited ? ' — 사용자가 직접 고친 글이라 칸을 바꿔도 그대로입니다(칸의 값을 본문에도 넣으려면 body 로 고칩니다)' : ' — 칸으로 만든 글이라 칸을 고치면 따라 바뀝니다'}\n제목: ${clipTo(doc.title, AGENT_CAP.title)}\n본문:\n<<<\n${clipTo(doc.body, AGENT_CAP.body)}\n>>>` : '',
    screen.filter(Boolean).length ? `화면의 알림:\n${screen.filter(Boolean).map((l) => `- ${l}`).join('\n')}` : '',
    '',
    source?.label || source?.summary || source?.from ? `읽은 문서: ${[source.label, source.summary, source.from].filter(Boolean).join(' · ')}` : '',
    notes.filter(Boolean).length ? `읽을 때의 알림: ${notes.filter(Boolean).join(' · ')}` : '',
    files.length ? `첨부한 파일 ${files.length}개(${files.join(', ')})는 사용자가 넣은 원래 문서입니다 — 칸에 없는 값(단가·기간·조건)은 여기서 찾습니다.` : '',
  ].filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== '')).join('\n');
  const said = String(ask || '').trim().slice(0, AGENT_CAP.ask);
  const turns = (Array.isArray(history) ? history : []).filter((m) => m && String(m.text || '').trim() && !m.error).slice(-AGENT_CAP.turns)
    .map((m) => `${m.who === 'me' ? '사용자' : '에이전트'}: ${clipTo(String(m.text).trim(), AGENT_CAP.said)}`);
  const tail = [
    turns.length ? `앞서 주고받은 말(오래된 것부터):\n${turns.join('\n')}` : '',
    `사용자의 말:\n<<<\n${said}\n>>>`,
  ].filter(Boolean).join('\n\n');
  const pasted = String(text || '').trim();
  const room = Math.min(AGENT_CAP.text, AGENT_ROOM - head.length - tail.length - 80);
  const body = pasted && room > 200 ? `읽은 글(붙여 넣은 글·화면 글자·문서에서 뽑은 글):\n<<<\n${clipTo(pasted, room)}\n>>>` : '';
  return [head.trimEnd(), body, tail].filter(Boolean).join('\n\n');
}

/** 과제를 고르는 갈래인가(외부활동은 아니다) — KINDS 의 project. */
function usesProjectOf(kind) { return KINDS[kind]?.project !== false; }

/** 에이전트가 글로 준 값을 칸의 형으로 — 받을 수 없으면 undefined(그 칸은 그대로 둔다). */
function agentValue(f, raw) {
  const s = String(raw ?? '').trim();
  if (!s) return undefined;
  switch (f.type || 'text') {
    case 'money':
    case 'number': { const n = moneyOf(s); return n == null ? undefined : n; }
    case 'date': {
      const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const day = m && new Date(+m[1], +m[2] - 1, +m[3]);
      return day && day.getMonth() === +m[2] - 1 && day.getDate() === +m[3] ? s : undefined;
    }
    case 'time': return timeOf(s) || undefined;
    case 'choice': return (f.options || []).includes(s) ? s : undefined;
    default: return s.slice(0, f.max ?? (f.area ? 1000 : 200));
  }
}

/**
 * 에이전트의 답(관문을 지난 gongmunAgent.<갈래>)을 초안에 넣는다 — set 의 줄마다 그 칸을 칸의 형으로 바꿔 넣고, clear 의 칸은 비우고, 목록 칸은 표 전체를 바꾼다.
 * 사용자가 말로 시킨 것이라 손으로 고친 칸(touched)이어도 바꾼다 — 바꾼 칸은 changed 로 돌려주고, 패널이 touched 에 더해 문서를 다시 읽어도 두게 한다.
 * 따라가는 칸은 손으로 고칠 때와 같다: 요약은 품목 요지를(구매 — 손대지 않았을 때), 교육 구분은 교육장소·교육기관을. 합계 칸(amount_field)을 넣으면 원화다(통화를 KRW 로).
 * 제목·본문·답(title·body·reply)은 초안의 칸이 아니라 패널이 쓴다.
 * @param {object} data 관문을 지난 답
 * @param {{touched?: string[], skip?: string[]}} [opts] skip 은 이번에 받지 않을 칸(자문 건 표처럼 다른 탭이 짓는 것)
 * @returns {{draft: object, changed: string[], bad: string[], skipped: string[]}} bad 는 값이 그 칸의 꼴이 아니라 넣지 못한 칸의 이름, skipped 는 skip 에 걸려 두고 온 칸의 이름
 */
export function applyAgent(kind, draft, data, { touched = [], skip = [] } = {}) {
  const fields = Object.fromEntries((AGENT_FIELDS[kind] || []).map((f) => [f.key, f]));
  const out = { ...draft };
  const changed = [];
  const bad = [];
  const skipped = [];
  const put = (key, value) => {
    if (JSON.stringify(out[key] ?? null) === JSON.stringify(value ?? null)) return;
    out[key] = value;
    if (!changed.includes(key)) changed.push(key);
  };
  const held = (f) => { if (!skip.includes(f.key)) return false; if (!skipped.includes(f.label)) skipped.push(f.label); return true; };
  for (const row of Array.isArray(data?.set) ? data.set : []) {
    const f = fields[row?.key];
    if (!f || f.type === 'list' || held(f)) continue;
    const value = agentValue(f, row.value);
    if (value === undefined) { if (!bad.includes(f.label)) bad.push(f.label); continue; }
    put(f.key, value);
  }
  for (const key of Array.isArray(data?.clear) ? data.clear : []) {
    const f = fields[key];
    // 고르는 칸은 비울 수 없다(선택지 가운데 하나여야 한다).
    if (!f || f.type === 'list' || f.type === 'choice' || held(f)) continue;
    put(key, f.type === 'money' || f.type === 'number' ? null : '');
  }
  for (const f of Object.values(fields)) {
    if (f.type !== 'list' || !Array.isArray(data?.[f.key]) || held(f)) continue;
    put(f.key, data[f.key]);
  }
  if (changed.includes('gist') && !changed.includes('summary') && 'summary' in out && (draft?.summary ?? '') === summaryOf(draft?.gist)) out.summary = summaryOf(out.gist);
  if ((changed.includes('place') || changed.includes('provider')) && 'mode' in out && !changed.includes('mode') && !touched.includes('mode')) out.mode = eduModeOf({ ...out, mode: '' });
  const amount = RECIPE.purposes[kind]?.amount_field;
  // 부가세만 바꿨으면 금액도 손으로 켤 때처럼 따라간다(금액을 함께 적었으면 그 금액).
  if (changed.includes('vatMode') && !changed.includes(amount)) Object.assign(out, vatSwitched(out));
  if (amount && changed.includes(amount) && out[amount] != null && out.currency && out.currency !== 'KRW') out.currency = 'KRW';
  return { draft: out, changed, bad, skipped };
}

/* ------------------------------------------------------------ 붙여 넣을 꼴 */

const esc =(s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * 본문을 편집기(DEXT5)에 넣을 HTML 로. 줄마다 <div> 이고 앞의 빈칸은 &nbsp; 로 지킨다(들여쓰기가 공문의 꼴이다). 빈 줄은 <div><br></div>.
 * '아 래' 줄은 가운데에 둔다(원본 body.py 의 _CENTER_JS 와 같은 판정). 꼴은 ApprovalInPrinciple fieldfill.py 의 _plain_richtext_html 과 같다 —
 * <control>_SetHTMLBody 로 넣어 임시저장 뒤에도 그대로 남은 꼴이다(references/realeanet_dext5.md).
 */
export function bodyHtml(body, cases) {
  const center = /(^|[\s\-─–—])아\s*래([\s\-─–—]|$)/;
  const out = [];
  let rows = [];
  const flush = () => {
    if (rows.length) out.push(tableHtml(rows, cases));
    rows = [];
  };
  for (const line of String(body ?? '').split('\n')) {
    // 표의 행(| 로 시작하는 줄 — 2026-12-14 자문 건 표, 사용자 지정: "공문작성에서는 자문 내용을 테이블로 넣어줘") — 이어진 줄을 모아 표 하나로.
    if (isTableLine(line)) { rows.push(cellsOf(line)); continue; }
    flush();
    const lead = line.match(/^ */)[0].length;
    if (!line.trim()) { out.push('<div><br></div>'); continue; }
    const inner = `${'&nbsp;'.repeat(lead)}${esc(line.slice(lead))}`;
    out.push(center.test(line) ? `<div style="text-align:center;">${inner}</div>` : `<div>${inner}</div>`);
  }
  flush();
  return out.join('');
}

/** 본문의 표 행 — 앞 빈칸을 뗀 줄이 | 로 시작한다. */
export const isTableLine = (line) => /^\s*\|/.test(String(line ?? ''));
/** 표 행의 칸들 — 양 끝의 | 를 떼고 | 로 나눈다. 칸의 앞뒤 빈칸은 뗀다. */
export const cellsOf = (line) => String(line ?? '').trim().replace(/^\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim());

const CONSULT_HEADER = '연번|자문위원|소속|직위|대상 보고서|자문료';
const OLD_CONSULT_HEADER = '연번|자문위원|소속|직위|자문 내역|대상 보고서|자문료';
/** 위원마다 한 줄인 자문 내용 표(2026-12-19 — 세부내역은 첨부 PDF). 인적 사항은 가운데, 건수는 가운데, 금액은 오른쪽이다. */
const CONSULT_SUMMARY_HEADER = '연번|자문위원|소속|직위|자문 건수|자문료';

/**
 * 자문 내용 표만 사람별로 묶는다. 본문에서 고칠 수 있는 건별 원문은 그대로 두고, 처음 나온 사람 순서와 각 사람의 보고서 순서를 지킨다.
 * 동명이인을 가리기 위해 원래 연번의 자문위원이 맞으면 메일도 비교한다. 메일은 표에 쓰지 않는다.
 */
function consultGroups(rows, cases) {
  const header = rows[0]?.join('|');
  if (header !== CONSULT_HEADER && header !== OLD_CONSULT_HEADER) return null;
  if (rows.some((row) => row.length !== rows[0].length)) return null;
  const items = rows.slice(1);
  const total = items.at(-1)?.[0] === '합계' ? items.pop() : null;
  const people = new Map();
  for (const [i, row] of items.entries()) {
    const [no, name, org, title] = row;
    // 직접 고친 연번이나 작성 중인 불완전한 표는 원문대로 보인다.
    if (no !== String(i + 1) || !name || name === '[성명]') return null;
    const source = cases?.[i];
    const email = source?.name === name ? String(source.email || '').trim().toLowerCase() : '';
    const key = JSON.stringify([name, org, title, email]);
    if (!people.has(key)) people.set(key, []);
    people.get(key).push(row);
  }
  return { people, total };
}

/** 좁은 패널에서도 짧은 인적 사항과 금액은 한 줄에, 보고서 제목은 낱말 단위로 보인다. */
function consultWrap(column, text) {
  if (column === '대상 보고서' || column === '자문 내역') return 'word-break:keep-all;overflow-wrap:anywhere;';
  if (column === '소속') return 'text-wrap:balance;';
  if (column === '자문료' ? /^[\d,]+원$/.test(text) : text.length <= 4) return 'white-space:nowrap;';
  return '';
}

/**
 * 표 하나의 HTML — 첫 행은 머리(회색 바탕·굵게), 칸 수가 모자란 행은 빈 칸으로 채운다. 전자결재 편집기(DEXT5)가 그대로 받는 꼴(테두리·여백을 칸마다 style 로)이고,
 * 패널의 공문작성 탭 표 미리보기도 이것을 쓴다. 금액·연번처럼 숫자만 든 칸은 가운데·오른쪽에 맞춘다.
 * @param {string[][]} rows
 * @param {object[]} [cases] 초안의 자문 건
 */
export function tableHtml(rows, cases) {
  // 예전 초안의 자문 내역 열이 통째로 비었을 때만 출력에서 뺀다. 직접 적은 내용과 원본은 보존한다.
  if (rows[0]?.join('|') === OLD_CONSULT_HEADER && rows.slice(1).every((row) => row.length === 7 && !row[4])) {
    rows = rows.map((row) => row.filter((_, i) => i !== 4));
  }
  const n = Math.max(...rows.map((r) => r.length));
  const consult = consultGroups(rows, cases);
  const summary = rows[0]?.join('|') === CONSULT_SUMMARY_HEADER;
  // 자문위원의 첫 줄에서 앞 네 칸을 합치고, 이어지는 줄(span = 0)은 건별 내역부터 쓴다.
  const tr = (row, head = false, span = 1) => {
    const tag = head ? 'th' : 'td';
    const bg = head ? 'background-color:#f2f2f2;font-weight:bold;' : '';
    const cells = Array.from({ length: n }, (_, i) => {
      const who = (consult || summary) && i < 4;
      if (who && span === 0) return '';
      const t = String(row[i] ?? '');
      const align = head || who || /^\d{1,3}건?$/.test(t) ? 'center' : /^[\d,]+원?$/.test(t) ? 'right' : 'left';
      const merge = who && span > 1 ? ` rowspan="${span}"` : '';
      const wrap = consult || summary ? consultWrap(rows[0][i], t) : '';
      return `<${tag}${merge} style="border:1px solid #000000;padding:3px ${consult ? 4 : 6}px;text-align:${align};vertical-align:middle;${bg}${wrap}">${t ? esc(t) : '&nbsp;'}</${tag}>`;
    });
    return `<tr>${cells.join('')}</tr>`;
  };
  let html = '';
  if (consult) {
    html = tr(rows[0], true);
    let no = 0;
    for (const [first, ...rest] of consult.people.values()) {
      html += tr([String(++no), ...first.slice(1)], false, 1 + rest.length);
      for (const row of rest) html += tr(row, false, 0);
    }
    if (consult.total) html += tr(consult.total);
  } else {
    html = rows.map((r, i) => tr(r, i === 0)).join('');
  }
  return '<table style="border-collapse:collapse;width:100%;font-size:inherit;" border="1" cellspacing="0" cellpadding="0">'
    + `<tbody>${html}</tbody></table>`;
}

/**
 * 전자결재에 넣을 글 — 긴 줄표(—·–)는 '-' 로 바꾼다. 저장할 때 "@Resources.Message.EncodingError" 창이 뜬다(ApprovalInPrinciple 실측,
 * U+2014 — 저장은 되지만 사용자를 멈춰 세운다). 사유를 쓰는 Claude 가 줄표를 자주 쓴다.
 */
export const eclassText = (s) => String(s ?? '').replace(/[–—―]/g, '-');

/** 제목의 길이 한도 — 전자결재가 99자에서 자른다(ApprovalInPrinciple 실측). 레시피 fieldmap 의 title.max. */
export const TITLE_MAX = 99;

/**
 * 차수(년차) — R&D 탭 과제면 오늘이 든 차년도(1차년도 = 1, 단년도 과제도 1). 공문 설정의 과제만 고른 것이면 모른다(빈 글 — 그때는
 * 새 공문 창의 과제 목록이 알려 주는 차수를 쓴다, src/gmwrite.js).
 */
export const degreeOf = (project) => (project?.rnd?.year > 0 ? String(project.rnd.year) : '');

/** 칸 지도에서 초안 칸의 값을 넣는 칸들(source: draft) — [key, 칸]. */
const draftFields = (fm) => Object.entries(fm?.fields || {}).filter(([, f]) => f.source === 'draft');

/**
 * 칸 지도의 source: draft 칸 하나에 넣을 값(레시피 외부강의등 신고서 fieldmap.yaml 머리말) — from 의 초안 칸 가운데 앞에서부터 비지 않은 것,
 * 다 비면 default. date 는 YYYY-MM-DD, time 은 'YYYY-MM-DD HH:MM'(날짜는 on 칸 — 피커가 날짜와 시각을 같이 받는다), digits 는 숫자만이다.
 * check(구매요청서의 구매대상구분·예산유형 — 체크박스 하나가 칸 하나)는 초안 칸의 값(글이나 목록)이 on 과 같으면 '1', 아니면 빈 글(체크 안 함).
 * 글은 전자결재가 받는 꼴로(eclassText — 긴 줄표). 넣을 것이 없으면 빈 글이다(작성기가 그 칸은 건드리지 않는다).
 */
export function draftValue(f, draft = {}) {
  if (f.kind === 'check') {
    const picked = [].concat(f.from ?? []).flatMap((k) => [].concat(draft?.[k] ?? [])).map((v) => String(v ?? '').trim());
    return picked.includes(String(f.on ?? '').trim()) ? '1' : '';
  }
  const raw = [].concat(f.from ?? []).map((k) => draft?.[k]).find((v) => !blank(v));
  if (f.kind === 'date') return ymdOf(raw);
  if (f.kind === 'time') {
    const day = ymdOf(draft?.[f.on]);
    const t = timeOf(raw);
    return day && t ? `${day} ${t}` : '';
  }
  let v = blank(raw) ? f.default ?? '' : typeof raw === 'number' ? String(Math.round(raw)) : eclassText(raw).trim();
  if (f.digits) v = String(v).replace(/\D/g, '') || (f.default ?? '');
  return String(v);
}

/** 표의 셀 값 — digits 면 수를 자리수 글로(쉼표 없음, Math.round), 글은 전자결재가 받는 꼴(eclassText)로 다듬는다. 비면 빈 글. */
const cellValue = (spec, row) => {
  const raw = row?.[spec.from];
  if (blank(raw)) return '';
  if (spec.digits) {
    const n = moneyOf(raw);
    return n == null ? String(raw).replace(/\D/g, '') : String(Math.round(n));
  }
  return typeof raw === 'number' ? String(raw) : eclassText(raw).trim();
};

/**
 * 폼의 표(레시피 fieldmap.yaml 의 rows — 구매요청서의 구매 물품·예산 내역)마다 넣을 행. 표의 from 이 있으면 초안의 그 목록(reads 의 items) 줄마다 한 행,
 * 없으면 초안의 평평한 칸으로 한 행(예산 내역 — 계정과목·I/O·예산금액). 행은 { 셀 suffix: 글 } 이고 빈 셀은 빼며, 셀이 모두 빈 행은 뺀다.
 * src/gmwrite.js 가 행 수만큼 행추가를 누르고 cell 의 {nn}(두 자리, 01 부터)·{cell} 자리를 채워 넣는다.
 * @returns {{key: string, add: string, probe: string, cell: string, rows: object[]}[]}
 */
export function rowsPlan(fm, draft = {}) {
  return Object.entries(fm?.rows || {}).map(([key, spec]) => {
    const source = spec.from ? (Array.isArray(draft?.[spec.from]) ? draft[spec.from] : []) : [draft || {}];
    const rows = source
      .map((row) => Object.fromEntries(Object.entries(spec.cells || {}).map(([cell, c]) => [cell, cellValue(c, row)]).filter(([, v]) => v !== '')))
      .filter((row) => Object.keys(row).length);
    return { key, add: spec.add, probe: spec.probe, cell: spec.cell, rows };
  });
}

/**
 * 새 공문 창에 쓸 것 — src/gmwrite.js 가 이것만 보고 쓴다. 폼의 칸 지도(레시피 fieldmap)·값·문서설정·결재선, 표(rows — 구매요청서)를 한데 묶는다.
 * 레시피에 칸 지도가 없는 양식(양식 ID 를 직접 적은 것)은 fields 가 비어 있다 — 창을 열기만 한다.
 * @param {{title:string, body:string, draft:object, form?:string, setting?:object, rank?:string, lead?:string|null, refs?:string[]|null}} doc 화면의 제목·본문(직접 고친 것이면 그 글)과 초안,
 *   합의자(과제 책임자)·참조자 — 비면(null) 고른 과제의 것
 * @param {{me?:string, preset?:object, project?:object|null}} ctx
 */
export function writePlan(kind, { title = '', body = '', draft = {}, form = DEFAULT_FORM, setting = {}, rank = '', lead = null, refs = null } = {}, ctx = {}) {
  const fm = RECIPE.forms[form] || null;
  const project = KINDS[kind]?.project === false ? null : ctx.project || null;
  // 합의자(과제 책임자)·참조자 — 기록에 적혀 있으면 그것, 없으면(예전 기록) 고른 과제의 것.
  const line = approvalLine({ ...ctx, project, kind, draft, rank, lead, refs });
  const text = eclassText(body);
  return {
    kind, form: fm ? fm.id : form, formLabel: fm?.label || '', url: draftUrl(form), known: !!fm,
    anchor: fm?.anchor || '', fields: fm?.fields || {},
    // 표(구매요청서의 구매 물품·예산 내역) — 표가 없는 폼은 빈 목록.
    rows: rowsPlan(fm, draft),
    values: {
      title: eclassText(title).replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX), body: text, html: bodyHtml(text, draft?.cases),
      recipient: '', reference: '', degree: degreeOf(project),
      // 과제 찾기 — Job Id(R&D 탭에서 고른 것)가 있으면 그것, 없으면 과제번호(RND-… 꼴일 때만 번호로 찾는다). 못 찾으면 책임자·과제명 유사도로 고른다(src/jobid.js).
      job: { name: project?.name || '', code: project?.job || project?.code || '', lead: project?.lead || '' },
      // 칸이 정해진 폼(외부강의등 신고서)의 칸마다 넣을 값 — 칸 지도의 key → 값(draftValue). names 는 작성 기록이 부르는 이름과 꼭 채울 칸인가(초안 칸의 need).
      draft: Object.fromEntries(draftFields(fm).map(([key, f]) => [key, draftValue(f, draft)])),
      names: Object.fromEntries(draftFields(fm).map(([key, f]) => {
        const field = (FIELDS[kind] || []).find((x) => x.key === [].concat(f.from ?? [])[0]);
        return [key, { name: field ? field.label.replace(/\s+\(.*\)$/, '') : key, need: !!field?.need }];
      })),
    },
    setting: docSettingOf(kind, ctx.preset, setting, { project }),
    line: {
      approvers: line.steps.filter((s) => s.role === '결재').map((s) => s.name),
      agree: line.steps.filter((s) => s.role === '합의').map((s) => s.name),
      refs: line.refs, missing: line.missing, rank: line.delegation?.rank || RANKS[0],
      // 조직도에 이름이 같은 사람이 여럿이면 이 팀('이름[팀]')인 사람 하나만 고른다(2026-10-09 실측 — 참조자 한 명이 네 팀에 있었다).
      team: teamOf(ctx.preset),
    },
  };
}

/**
 * 새 공문 창 주소. 전자결재(RealEANet)는 이미 로그인된 세션에서 DocumentView 를 바로 열면 "상신하실 수 없습니다" 로 튕긴다 —
 * 언제나 loginbyname 을 거쳐 연다(세션이 살아 있으면 성명 입력 없이 지나간다). 원본 ea_core/doc.py 의 build_entry_url.
 * DOCID 를 비우면 새 문서다.
 */
export function draftUrl(formId = DEFAULT_FORM) {
  const id = /^[A-Za-z0-9_]+$/.test(String(formId || '')) ? formId : DEFAULT_FORM;
  const doc = `/RealEANet/Main/DocumentView.aspx?FORMID=${id}&DOCID=&GROUPID=0&MDTID=0&DID=0&ISMODIFY=0&OLDDOC=&ATTYN=0`
    + '&ALERTMAIL=0&DOCCNT=0&EXEMTD=RETMTD&ACTYPE=0';
  return `${ORIGIN}/RealEANET/loginbyname.aspx?ReturnUrl=${encodeURIComponent(doc)}`;
}

/** 누구의 문서인가 — 레시피 attach_rules.yaml 의 who 칸(구매처·교육기관·출장지·요청 기관)의 값. 첨부 파일 이름과 읽은 문서의 머리에 붙는다. */
export const whoOf = (kind, draft) => String(draft?.[(RECIPE.purposes[kind] || RECIPE.purposes.purchase).attach.who] || '').trim();

/** 읽은 문서의 종류(docType)를 화면이 부르는 이름 — 레시피 registries/reading.yaml 의 docType names. */
export const DOC_NAMES = { ...RECIPE.docNames };

/** 첨부로 저장할 파일 이름 — 견적서_업체_2026-10-07.pdf. label 은 첨부 목록의 문서 이름(교육 견적서·교육 내용 …). */
export function attachName(kind, draft, today, label = '') {
  // 구독의 구매처 뒤에 붙는 말("… 웹페이지")은 파일 이름에 넣지 않는다 — 구독요금제(플랜)_Anthropic,OpenAI_2026-12-23.pdf.
  const who = whoOf(kind, draft).replace(new RegExp(`\\s*${VENDOR_SUFFIX}$`), '').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 30);
  const doc = (label || KINDS[kind]?.doc || '첨부').replace(/[\\/:*?"<>|\s]+/g, '');
  return `${doc}${who ? `_${who}` : ''}_${today || ''}.pdf`.replace(/_\.pdf$/, '.pdf');
}
