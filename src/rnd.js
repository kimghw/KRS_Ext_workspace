// R&D 과제 관리의 순수 로직 — 화면은 rndpanel.js 가 그리고, 저장은 패널이 chrome.storage(rndBook)에 한다.
//
// 과제마다 연구기간을 **차년도**(1차년도·2차년도 … — 시작일부터 한 해씩, 마지막은 종료일까지)로 자르고, 차년도마다
// **예산**(비목별 계획·집행)·**연구내역**(logs — 날짜·제목·내용)·**변경이력**(날짜·구분·항목·변경 전·후·사유)을 둔다.
// 연구내역 가운데 연구개발계획서(YAML)에서 온 두 줄(key 'roster'·'plan')은 화면에서 참여연구자·연구개발 계획 칸으로 따로 보이고,
// 나머지(손으로 적은 줄)는 진행 기록 칸에 보인다. 과제는 칩·머리에 별칭으로 보이니 별칭은 과제끼리 겹치지 않게 한다(aliasOwner).
// 예산 **계획**을 고치거나 비목을 빼면, 과제의 책임자·연구기간을 고치면 변경이력에 저절로 한 줄이 남는다(auto) — 사유만 사람이 적는다.
// 집행액은 쓰는 대로 바뀌는 값이라 변경이 아니다.
//
// 과제에는 **공문 참조자**(refs — 공문 종류마다 이름들)도 둔다. 연구개발계획서 YAML 의 `공문.참조자`(src/rndyaml.js)에서 오고, 공문 탭이 그 과제·그 공문
// 종류의 사람을 결재선의 참조자로 넣는다(src/gongmun.js 의 projectRefs — 2026-10-15 사용자 지정: 참조자는 공문마다·과제마다 달라 전역 공문 설정에 둘 수 없다).
// 과제의 **행정지원**(support — 행정 담당 등 이름·맡은 일·참조 여부)은 R&D 탭의 '참여인력' 칸(2026-10-17 까지는 '참여연구자 및 행정지원')에서 적는다. 참조로 고른 사람은 그 과제의
// 공문(구매·교육·출장 가리지 않고)마다 결재선의 참조자가 된다(2026-10-16 사용자 지정: "참여연구자 및 행정 지원.. 으로 해서 행정지원 사람 넣을 수 있도록",
// 담당 직원은 행정 담당으로 참조에 들고, 참조는 "과제 마다 다름. 구매교육출장 이런거랑 달리").
//
// 과제 목록은 공문 탭의 공문 설정(gongmunProjects — 과제명·별명·과제번호·책임자·연구기간 글)에서 가져올 수 있다.
// 과제번호(없으면 과제명)가 같으면 같은 과제로 보고 빈 칸만 채운다(mergeProjects). 여기 담은 것은 이 브라우저에만 남으니
// JSON 으로 내보내고(exportJson) 들여올(importJson) 수 있다.
//
// 공유 (SharePoint, 2026-10-18 사용자 지정 — kr_ext_rerp 에서 먼저 "onedrive 에 업무/shared 안에 과제별로 .. 년차별로 1개 파일이고 1개 파일에서 변경사항이랑 다 관리 … 과제 정보랑 등등" 뒤 "거기도 이렇게 진행하도록 해줘")를 위해
// 과제에는 **aliasAt**(별칭을 마지막으로 바꾼 시각 ms — 연차 파일의 project.alias 와 늦은 쪽으로 맞춘다. 별칭을 바꾸는 모든 길: 패널의 setAlias·saveForm·setAliasOf 와 여기 mergeProjects), 변경이력 한 줄에는
// **at**(적은 시각 ms)·**by**(적은 사람 — 연차 파일의 changes 칸과 같은 칸. 없던 줄은 0·'')가 있다(normalizeChange). 공유 쪽 변환은 src/rndshare.js, 배선은 rndpanel.js.

import { normalizeErp, erpSummaryLines, clock as erpClock } from './rnderp.js';
import { normalizeAcct, acctSummaryLines } from './eacct.js';
// 참여연구자의 요약 줄은 kr_ext_rerp 에서 옮긴 rerp/staff.js(staffLines) — 이어진 rERP 과제의 참여인력(years[n].erp.staff)을 보이기만 한다(2026-10-18).
import { staffLines } from '../rerp/staff.js';

export const BOOK_KEY = 'rndBook';
export const MAX_PROJECTS = 10;
/** 한 과제를 자를 수 있는 차년도 수의 한도 — 연구기간을 잘못 적어도(2026~2099) 끝없이 자르지 않는다. */
export const MAX_YEARS = 20;
/** 국가연구개발사업 연구개발비 사용 기준의 비목 차례 — 빈 차년도에 처음 까는 줄. 더하고 빼고 이름을 고칠 수 있다. */
export const BUDGET_ITEMS = Object.freeze(['인건비', '연구시설·장비비', '연구재료비', '연구활동비', '연구수당', '간접비']);
/** 변경이력의 구분. 저절로 남는 줄은 예산(계획·비목)·연구기간·연구진(과제책임자)이다. */
export const CHANGE_KINDS = Object.freeze(['예산', '연구내용', '연구기간', '연구진', '기타']);
/** calendar 는 차년도를 1월 1일에 끊는 과제(산업부 과제처럼 첫 해만 협약일~12.31, 그 뒤는 해마다) — 아니면 시작일부터 한 해씩. */
// job 은 전자결재 과제 찾기의 Job Id(RND00202026 꼴 — 2026-10-16 사용자 지정으로 과제번호와 따로 둔다. 과제번호는 국가과제 번호일 수 있다 — rERP 잇기의 열쇠).
// io 는 회계(e-accounting)의 과제 코드(I/O — 2145NR0124 꼴, 2026-10-17 사용자 지정) — 구매요청서 예산 내역의 I/O 코드이고, 과제의 회계 예산 스냅샷(acct — src/eacct.js normalizeAcct:
// 그 해의 계정과목(보조세목)별 기초·전용·실적·가용)은 io 가 있을 때만 붙는다(없으면 칸 자체가 없다 — rERP 의 years[n].erp 와 같다).
// aliasAt 은 별칭을 마지막으로 바꾼 시각(ms, 공유의 병합 기준 — 2026-10-18). 별칭이 없으면 0.
// supportAt 은 행정지원을 마지막으로 바꾼 시각(ms — 연차 파일의 project.support·supportAt 과 늦은 쪽으로 맞춘다, 2026-10-19 사용자 "행정지원은 공유가 안되냐? 과제마다 동일해야지" — 공유 변환은 src/rndshare.js projectOf·applyProject, 배선은 rndpanel.js shareLoadLocal·shareSaveLocal). 다 지워도 그 시각은 남긴다(지움이 파일로 가게).
export const EMPTY_PROJECT = Object.freeze({ id: '', name: '', alias: '', aliasAt: 0, code: '', job: '', io: '', lead: '', start: '', end: '', note: '', calendar: false, refs: {}, support: [], supportAt: 0, years: {} });

const text = (v, max = 2000) => (typeof v === 'string' ? v.replace(/\r\n?/g, '\n').slice(0, max).trim() : '');
/** 시각(ms) — 양의 정수만, 아니면 0. */
const stamp = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.round(n) : 0; };
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (s) => String(s ?? '').replace(/\s/g, '').toLowerCase();

/* ------------------------------------------------------------ 날짜 */

export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayStr = () => ymd(new Date());
/** "2026-04-01" → "2026.04.01" */
export const dot = (s) => (s ? String(s).replace(/-/g, '.') : '');
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
/** 달력에 있는 날짜인가(2026-02-30 은 아니다). */
export const isYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && ymd(parse(s)) === s;
const addYears = (s, n) => { const d = parse(s); d.setFullYear(d.getFullYear() + n); return ymd(d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };

/**
 * 연구기간 글 → 시작일·종료일. "2026.04.01 ~ 2029.12.31" · "2026-04-01~2029-12-31" · "2026.4.1 - 2029.12.31" 을 읽는다.
 * 날짜가 하나뿐이면 시작일만, 하나도 없으면 null.
 */
export function periodOf(s) {
  const found = [...String(s ?? '').matchAll(/(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/g)]
    .map((m) => `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`)
    .filter(isYmd);
  if (!found.length) return null;
  return { start: found[0], end: found[1] && found[1] >= found[0] ? found[1] : '' };
}

/** { start, end } → "2026.04.01 ~ 2029.12.31". 종료일이 없으면 "2026.04.01 ~". 시작일이 없으면 빈 글. */
export const periodText = (p) => (p?.start ? `${dot(p.start)} ~${p.end ? ` ${dot(p.end)}` : ''}` : '');

/* ------------------------------------------------------------ 돈 */

/**
 * 금액 글 → 원. "1,500,000" · "1500000원" · "150만" · "1.5억" · "3천만" 을 읽는다. 비었거나 못 읽으면 null.
 * 숫자가 오면 그대로(음수·무한은 null).
 */
export function amountOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
  const s = String(v ?? '').replace(/[,\s원₩]/g, '');
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)(억|천만|백만|만|천)?$/);
  if (!m) return null;
  const mul = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 }[m[2]] || 1;
  return Math.round(Number(m[1]) * mul);
}
export const comma = (n) => (Number.isFinite(n) ? Math.round(n).toLocaleString('ko-KR') : '');
export const won = (n) => (Number.isFinite(n) ? `${comma(n)}원` : '');
/** 예산 칸은 **천원** 단위로 보인다(2026-10-11 사용자 지정 — 연구개발계획서의 단위). 원 → 천원 글 "31,425". 저장은 원 그대로다. */
export const thousand = (n) => (Number.isFinite(n) ? comma(Math.round(n / 1000)) : '');
/**
 * 천원 단위 칸에 적은 글 → 원. 숫자만 적으면 천원(31,425 → 31,425,000), 만·억·천·원 같은 단위를 붙이면 그 단위 그대로(150만 → 1,500,000 · 3천만 → 30,000,000 · 500,000원 → 500,000).
 * 비었거나 못 읽으면 null.
 */
export function amountOfThousand(v) {
  if (typeof v === 'number') return amountOf(v);
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (/(억|만|천|원|₩)\s*$/.test(s)) return amountOf(s);
  const n = amountOf(s);
  return n == null ? null : n * 1000;
}
/** 1.2억 · 3,500만 · 5,000원 처럼 짧게 — 접힌 칸의 머리와 과제 칩에 쓴다. */
export function shortWon(n) {
  if (!Number.isFinite(n)) return '';
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(Math.round(n));
  if (a >= 1e8) return `${sign}${(Math.round(a / 1e7) / 10).toLocaleString('ko-KR')}억`;
  if (a >= 1e4) return `${sign}${Math.round(a / 1e4).toLocaleString('ko-KR')}만`;
  return `${sign}${a.toLocaleString('ko-KR')}원`;
}

/* ------------------------------------------------------------ 차년도 */

export const yearLabel = (n) => `${n}차년도`;

/**
 * 연구기간을 차년도로 자른다 — 시작일부터 한 해씩(4월 1일 시작이면 이듬해 3월 31일까지), 마지막은 종료일까지.
 * calendar 과제는 1월 1일에 끊는다 — 1차년도는 시작일부터 그해 12월 31일까지, 그 뒤는 해마다 1월 1일부터(산업부 과제의 연차).
 * 종료일이 없으면 한 해, 시작일이 없으면 기간 없는 1차년도 하나(span 이 비어 있다 — 연구기간을 적으라고 보인다).
 * @returns {{ n:number, start:string, end:string }[]}
 */
export function yearsOf(project) {
  const start = isYmd(project?.start) ? project.start : '';
  const end = isYmd(project?.end) ? project.end : '';
  if (!start) return [{ n: 1, start: '', end: '' }];
  const last = end && end >= start ? end : project?.calendar ? `${start.slice(0, 4)}-12-31` : addDays(addYears(start, 1), -1);
  const out = [];
  for (let n = 1, from = start; from <= last && n <= MAX_YEARS; n++) {
    const to = project?.calendar ? `${from.slice(0, 4)}-12-31` : addDays(addYears(start, n), -1);
    out.push({ n, start: from, end: to < last ? to : last });
    from = addDays(to, 1);
  }
  return out;
}

/** n차년도의 끝날(과제의 차년도 규칙대로 — 지금 종료일과 무관): calendar 면 그 해 12월 31일, 아니면 시작일부터 n해째의 전날. 시작일이 없으면 ''. 연구기간 밖의 차년도를 넣을 때 종료일을 여기까지 늘린다(2026-10-19). */
export function yearEndFor(project, n) {
  const start = isYmd(project?.start) ? project.start : '';
  const k = Number(n);
  if (!start || !Number.isInteger(k) || k < 1 || k > MAX_YEARS) return '';
  return project?.calendar ? `${Number(start.slice(0, 4)) + k - 1}-12-31` : addDays(addYears(start, k), -1);
}

/** "1차년도" · "3차년도" · 3 → 3. 못 읽으면 0. */
export const yearNo = (v) => {
  const m = String(v ?? '').match(/(\d{1,2})\s*차/);
  const n = m ? Number(m[1]) : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_YEARS ? n : 0;
};

/** 오늘이 든 차년도. 시작 전이면 1차년도, 끝난 뒤면 마지막 차년도. */
export function currentYear(project, today = todayStr()) {
  const ys = yearsOf(project);
  const hit = ys.find((y) => y.start && y.start <= today && today <= y.end);
  if (hit) return hit.n;
  if (ys[0].start && today < ys[0].start) return 1;
  return ys[ys.length - 1].n;
}

/** 차년도의 형편 — 진행 중(올해) · 예정 · 지남 · 연구기간 미정. */
export function yearState(y, today = todayStr()) {
  if (!y?.start) return '연구기간 미정';
  if (today < y.start) return '예정';
  if (today > y.end) return '지남';
  return '진행 중';
}

/* ------------------------------------------------------------ 모양 */

export function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** 빈 차년도 — 기본 비목 여섯 줄, 연구내역·변경이력 없음. */
export function blankYear() {
  return { budget: BUDGET_ITEMS.map((item) => ({ id: newId(), item, plan: null, used: null })), logs: [], changes: [] };
}

/** key 는 파일에서 들여온 줄의 꼬리표(src/rndyaml.js) — 같은 파일을 다시 넣어도 그 줄을 다시 만들지 않는다. 손으로 적은 줄에는 없다. */
const withKey = (o, raw) => (text(raw?.key, 120) ? { ...o, key: text(raw.key, 120) } : o);
/** erpKey 는 rERP 집행내역과 맞춰진 비목의 '재원코드|비목명'(src/rnderp.js) — 있으면 집행은 rERP 승인액이고 손으로 못 고친다. */
const normalizeRow = (r) => {
  const row = { id: text(r?.id, 40) || newId(), item: text(r?.item, 60), plan: amountOf(r?.plan), used: amountOf(r?.used) };
  if (text(r?.erpKey, 120)) row.erpKey = text(r.erpKey, 120);
  return row;
};
const normalizeLog = (l) => withKey({ id: text(l?.id, 40) || newId(), date: isYmd(l?.date) ? l.date : '', title: text(l?.title, 200), text: text(l?.text, 4000) }, l);
// at·by 는 공유(연차 파일의 changes 칸 — 2026-10-18)와 같은 칸: 적은 시각(ms)·적은 사람. 없던 줄(계획서 YAML 에서 온 것·옛 저장분)은 0·''.
const normalizeChange = (c) => withKey({
  id: text(c?.id, 40) || newId(), date: isYmd(c?.date) ? c.date : '', kind: CHANGE_KINDS.includes(c?.kind) ? c.kind : '기타',
  item: text(c?.item, 100), before: text(c?.before, 300), after: text(c?.after, 300), reason: text(c?.reason, 1000), by: text(c?.by, 40), at: stamp(c?.at), auto: c?.auto === true,
}, c);

/**
 * 저장된 차년도를 지금 모양으로. 비목 줄은 이름이 빈 것도 둔다(적는 중일 수 있다) — 내용 없는 연구내역·변경이력은 버린다.
 * snapshot 은 마지막으로 들여온 연구개발계획서 스냅샷(src/rndyaml.js — rev·날짜·파일 이름). 없으면 아직 안 들여온 차년도다.
 */
export function normalizeYear(raw) {
  const y = blankYear();
  if (!raw || typeof raw !== 'object') return y;
  if (Array.isArray(raw.budget)) y.budget = raw.budget.map(normalizeRow);
  if (Array.isArray(raw.logs)) y.logs = raw.logs.map(normalizeLog).filter((l) => l.title || l.text);
  if (Array.isArray(raw.changes)) y.changes = raw.changes.map(normalizeChange).filter((c) => c.item || c.before || c.after || c.reason);
  if (raw.snapshot && typeof raw.snapshot === 'object') {
    y.snapshot = {
      rev: text(raw.snapshot.rev, 20), date: isYmd(raw.snapshot.date) ? raw.snapshot.date : '', file: text(raw.snapshot.file, 200),
      // 그 스냅샷이 계획을 적어 준 비목들 — 다음 스냅샷에 빠진 비목은 계획을 비운다.
      items: (Array.isArray(raw.snapshot.items) ? raw.snapshot.items : []).map((s) => text(s, 60)).filter(Boolean),
    };
  }
  // 이 차년도에 이어 둔 rERP 과제와 마지막 집행내역 스냅샷(src/rnderp.js) — 없으면 이어지지 않은 차년도.
  const erp = normalizeErp(raw.erp);
  if (erp) y.erp = erp;
  return y;
}

/** 공문 참조자의 한도 — 공문 종류 열 개, 종류마다 이름 스무 명(공문 탭의 namesOf 와 같다). */
const REFS_MAX_KINDS = 10;
const REFS_MAX_NAMES = 20;
/**
 * 공문 참조자 — { [공문 종류]: 이름[] }. 연구개발계획서 YAML 의 `공문.참조자`(src/rndyaml.js)에서 오고, 공문 탭이 그 과제의 그 공문 종류에 적힌 사람을
 * 결재선의 참조자로 넣는다(src/gongmun.js 의 projectRefs — 2026-10-15 사용자 지정: "참조자는 공문마다·과제마다 들어가는 사람이 다르므로 전역 설정에 둘 수 없다").
 * 종류 이름은 적힌 그대로(앞뒤 공백만 뗌 — 구매·교육·출장이나 purchase·edu·trip), 이름은 배열이나 쉼표·가운뎃점·줄바꿈으로 나눈 글. 이름이 없는 종류는 버린다.
 */
export function normalizeRefs(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    const kind = text(k, 40);
    if (!kind || Object.keys(out).length >= REFS_MAX_KINDS) continue;
    const list = Array.isArray(v) ? v : String(v ?? '').split(/[,，·\n;]+/);
    const names = [...new Set(list.map((s) => text(String(s ?? ''), 40)).filter(Boolean))].slice(0, REFS_MAX_NAMES);
    if (names.length) out[kind] = names;
  }
  return out;
}
/** 공문 참조자를 한 줄로 — "구매 홍길동, 이몽룡 / 교육 성춘향". 없으면 빈 글. */
export const refsText = (refs) => Object.entries(refs || {}).map(([k, v]) => `${k} ${(v || []).join(', ')}`).join(' / ');

/** 행정지원의 한도 — 과제마다 열 명. */
export const SUPPORT_MAX = 10;
/**
 * 행정지원 — [{ name, role, ref }]. name 은 이름(공문 결재선에서 조직도로 찾는 이름), role 은 맡은 일(행정 담당·연구지원 …), ref 는 공문 참조자로 넣는가.
 * 이름이 빈 줄(화면에서 이름을 적기 전의 줄)은 버린다. 같은 이름은 한 번만(공백은 보지 않는다).
 */
export function normalizeSupport(raw) {
  const seen = new Set();
  const out = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    if (out.length >= SUPPORT_MAX) break;
    const name = text(s?.name, 40);
    const key = name.replace(/\s/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, role: text(s?.role, 40), ref: s?.ref !== false });
  }
  return out;
}
/** 행정지원 가운데 공문 참조자로 넣는 사람의 이름. */
export const supportRefs = (project) => normalizeSupport(project?.support).filter((s) => s.ref).map((s) => s.name);
/** 행정지원을 한 줄로 — "홍길동(행정 담당·참조), 이몽룡(연구지원)". 없으면 빈 글. */
export const supportText = (support) => normalizeSupport(support)
  .map((s) => `${s.name}${s.role || s.ref ? `(${[s.role, s.ref ? '참조' : ''].filter(Boolean).join('·')})` : ''}`).join(', ');

/**
 * 저장된 과제를 지금 모양으로. start·end 는 날짜 칸이고, period 는 공문 탭에서 오는 "2026.04.01 ~ 2029.12.31" 글 —
 * 날짜 칸이 비었을 때만 글에서 읽는다. 시작일보다 앞선 종료일은 버린다. refs 는 공문 참조자(normalizeRefs), support 는 행정지원(normalizeSupport).
 */
export function normalizeProject(raw) {
  const p = { ...EMPTY_PROJECT, refs: {}, support: [], years: {} };
  if (!raw || typeof raw !== 'object') return p;
  p.id = text(raw.id, 40) || newId();
  p.name = text(raw.name, 200);
  p.alias = text(raw.alias, 60);
  p.aliasAt = p.alias ? stamp(raw.aliasAt) : 0;
  p.code = text(raw.code, 40);
  p.job = text(raw.job, 20).replace(/\s+/g, '');
  p.io = text(raw.io, 20).replace(/\s+/g, '').toUpperCase();
  const acct = p.io ? normalizeAcct(raw.acct) : null;
  if (acct && acct.io === p.io) p.acct = acct;
  p.lead = text(raw.lead, 40);
  const per = periodOf(raw.period);
  p.start = isYmd(raw.start) ? raw.start : per?.start || '';
  p.end = isYmd(raw.end) ? raw.end : per?.end || '';
  if (!p.start || (p.end && p.end < p.start)) p.end = '';
  p.note = text(raw.note, 1000);
  p.calendar = raw.calendar === true;
  p.refs = normalizeRefs(raw.refs);
  p.support = normalizeSupport(raw.support);
  p.supportAt = stamp(raw.supportAt);
  const years = raw.years && typeof raw.years === 'object' ? raw.years : {};
  for (const [k, v] of Object.entries(years)) {
    const n = Number(k);
    if (Number.isInteger(n) && n >= 1 && n <= MAX_YEARS) p.years[n] = normalizeYear(v);
  }
  return p;
}

/**
 * 저장된 장부(rndBook)를 지금 모양으로. 이름 없는 과제는 버리고 열 개까지 둔다.
 * current 는 보고 있던 과제와, 과제마다 보고 있던 차년도(없으면 오늘이 든 차년도).
 */
export function normalizeBook(raw) {
  const projects = (Array.isArray(raw?.projects) ? raw.projects : []).map(normalizeProject).filter((p) => p.name).slice(0, MAX_PROJECTS);
  const cur = raw?.current && typeof raw.current === 'object' ? raw.current : {};
  const project = projects.some((p) => p.id === cur.project) ? cur.project : projects[0]?.id || '';
  const year = {};
  for (const [id, n] of Object.entries(cur.year && typeof cur.year === 'object' ? cur.year : {})) {
    if (projects.some((p) => p.id === id) && Number.isInteger(n) && n >= 1 && n <= MAX_YEARS) year[id] = n;
  }
  return { projects, current: { project, year } };
}

/** 장부에서 과제 하나. 없으면 null. */
export const projectOf = (book, id) => book.projects.find((p) => p.id === id) || null;

/** 별칭이 같은(띄어쓰기·대소문자는 가리지 않는다) 과제 — exceptId 의 과제는 빼고. 없거나 별칭이 비었으면 null. */
export const aliasOwner = (book, alias, exceptId = '') =>
  (keyOf(alias) ? book.projects.find((p) => p.id !== exceptId && keyOf(p.alias) === keyOf(alias)) || null : null);

/**
 * 과제의 보고 있는 차년도 — 골라 둔 것이 아직 있는 차년도면 그것, 아니면 오늘이 든 차년도.
 * 연구기간을 고쳐 차년도 수가 줄면 골라 둔 것이 없어질 수 있다.
 */
export function viewYear(book, project, today = todayStr()) {
  const n = book.current.year[project.id];
  return n && yearsOf(project).some((y) => y.n === n) ? n : currentYear(project, today);
}

/** 차년도 장부 — 없으면 빈 것을 만들어 과제에 둔다. */
export function yearBook(project, n) {
  if (!project.years[n]) project.years[n] = blankYear();
  return project.years[n];
}

/* ------------------------------------------------------------ 예산 */

/** 비목 줄들의 합계·잔액·집행률(%). 계획이 없으면 집행률은 null. */
export function budgetTotals(rows) {
  let plan = 0;
  let used = 0;
  for (const r of rows || []) {
    plan += r.plan || 0;
    used += r.used || 0;
  }
  return { plan, used, left: plan - used, rate: plan > 0 ? Math.round((used / plan) * 100) : null };
}

/**
 * 차년도에 예산 정보가 들어 있는가 — 비목 줄 가운데 계획이나 집행이 적힌 줄이 하나라도 있으면(손으로 적은 것·계획서 YAML·rERP 집행내역 다 같다).
 * 없는 차년도(아직 장부에 없음)나 기본 비목 여섯 줄만 깔린 차년도는 아니다. 차년도 칩은 이것이 없으면 회색으로 잠긴다(rndpanel.js — 2026-10-11 사용자 지정).
 */
export const hasBudget = (y) => !!y && (y.budget || []).some((r) => r.plan != null || r.used != null);

/**
 * 예산 계획이 바뀐 줄을 변경이력으로. 전에 적어 둔 계획(0 보다 큼)이 있던 줄만 — 처음 적는 것은 변경이 아니다.
 * 계획이 있던 비목을 뺀 것도 남긴다. 줄은 id 로 맞춘다(비목 이름을 고쳐도 같은 줄).
 */
export function budgetChanges(before, after, date = todayStr()) {
  const out = [];
  const entry = (item, b, a) => ({ id: newId(), date, kind: '예산', item, before: b, after: a, reason: '', auto: true });
  const prev = new Map((before || []).map((r) => [r.id, r]));
  for (const r of after || []) {
    const b = prev.get(r.id);
    if (!b || !(b.plan > 0) || b.plan === r.plan) continue;
    out.push(entry(r.item || b.item, won(b.plan), r.plan == null ? '(비움)' : won(r.plan)));
  }
  const kept = new Set((after || []).map((r) => r.id));
  for (const b of before || []) {
    if (!kept.has(b.id) && b.plan > 0) out.push(entry(b.item, won(b.plan), '(비목 뺌)'));
  }
  return out;
}

/** 과제의 책임자·연구기간을 고치면 변경이력으로 — 전에 적힌 값이 있을 때만(처음 적는 것은 변경이 아니다). */
export function projectChanges(before, after, date = todayStr()) {
  const out = [];
  const entry = (kind, item, b, a) => out.push({ id: newId(), date, kind, item, before: b, after: a, reason: '', auto: true });
  if (before.lead && after.lead !== before.lead) entry('연구진', '과제책임자', before.lead, after.lead || '(비움)');
  const pb = periodText(before);
  const pa = periodText(after);
  if (pb && pa !== pb) entry('연구기간', '연구기간', pb, pa || '(비움)');
  if (pb && !!before.calendar !== !!after.calendar) entry('연구기간', '차년도 끊는 기준', calendarLabel(before.calendar), calendarLabel(after.calendar));
  return out;
}

export const calendarLabel = (calendar) => (calendar ? '1월 1일(첫 해는 시작일부터 12월 31일까지)' : '시작일부터 한 해씩');

/** 계획서에서 온 연구내역 한 줄 — src/rndyaml.js 가 key 'roster'(참여연구자)·'plan'(연구개발 계획)으로 넣는다. 없으면 null. */
export const fileLog = (y, key) => (y?.logs || []).find((l) => l.key === key) || null;
/** 손으로 적은 진행 기록 — 계획서에서 온 줄(key 가 있는 것)은 뺀다. */
export const noteLogs = (y) => (y?.logs || []).filter((l) => !l.key);

/** 날짜가 늦은 것부터. 같은 날은 넣은 차례 그대로(뒤에 넣은 것이 앞). */
export const newestFirst = (list) => [...(list || [])].map((x, i) => [x, i]).sort((a, b) => (b[0].date || '').localeCompare(a[0].date || '') || b[1] - a[1]).map(([x]) => x);

/* ------------------------------------------------------------ 가져오기·내보내기 */

/** 공문 탭의 공문 설정 과제(gongmunProjects)를 이 모양으로. 연구기간 글은 시작일·종료일로 읽는다. */
export function fromGongmun(list) {
  return (Array.isArray(list) ? list : [])
    .filter((p) => text(p?.name))
    .map((p) => normalizeProject({ name: p.name, alias: p.alias, code: p.code, job: p.job, lead: p.lead, period: p.period }));
}

/**
 * 과제를 보탠다 — 과제번호(둘 다 있으면)나 과제명이 같으면 같은 과제로 보고 빈 칸만 채운다. 열 개를 넘는 것은 넣지 않는다(skipped).
 * 별칭이 새로 서면(더한 과제·채운 칸) aliasAt 은 지금(들어온 것에 시각이 있으면 그것) — 공유의 병합 기준(2026-10-18).
 * @returns {{ book: object, added: string[], filled: string[], skipped: string[] }}
 */
export function mergeProjects(book, incoming, now = Date.now()) {
  const projects = book.projects.map((p) => ({ ...p }));
  const added = [];
  const filled = [];
  const skipped = [];
  const same = (a, b) => (a.code && b.code ? keyOf(a.code) === keyOf(b.code) : keyOf(a.name) === keyOf(b.name));
  for (const inc of incoming || []) {
    if (!inc?.name) continue;
    const hit = projects.find((p) => same(p, inc));
    if (!hit) {
      if (projects.length >= MAX_PROJECTS) {
        skipped.push(inc.name);
        continue;
      }
      const fresh = normalizeProject(inc);
      projects.push({ ...fresh, id: newId(), aliasAt: fresh.alias ? fresh.aliasAt || now : 0, years: {} });
      added.push(inc.name);
      continue;
    }
    let touched = false;
    for (const k of ['alias', 'code', 'job', 'io', 'lead', 'start', 'end', 'calendar']) {
      if (!hit[k] && inc[k]) {
        hit[k] = inc[k];
        if (k === 'alias') hit.aliasAt = stamp(inc.aliasAt) || now;
        touched = true;
      }
    }
    if (touched) filled.push(hit.name);
  }
  return { book: normalizeBook({ ...book, projects }), added, filled, skipped };
}

/** 장부를 파일로. 무엇의 파일인지 머리에 적는다 — 들여올 때 가린다. */
export const exportJson = (book, now = new Date()) =>
  JSON.stringify({ app: 'KRS WORKSPACE', kind: 'rndBook', version: 1, savedAt: now.toISOString(), ...book }, null, 2);

export const exportName = (today = todayStr()) => `R&D과제_${today}.json`;

/**
 * 파일에서 들여온 장부를 지금 장부에 얹는다 — 같은 id 의 과제는 파일 것으로 바꾸고, 없던 과제는 더하고, 파일에 없는 과제는 그대로 둔다.
 * 통째로 갈아 끼우지 않는 까닭: 다른 PC 의 파일을 들여오다 이 PC 에서만 적어 둔 과제를 잃지 않게.
 * 과제 수의 한도(MAX_PROJECTS)를 넘는 것은 넣지 못한다 — 말없이 빠지지 않게 skipped 로 돌려준다.
 * @returns {{ book: object, replaced: string[], added: string[], skipped: string[] }}
 */
export function restoreBook(book, incoming) {
  const replaced = [];
  const added = [];
  const skipped = [];
  const projects = book.projects.map((p) => {
    const q = incoming.projects.find((x) => x.id === p.id);
    if (q) replaced.push(q.name);
    return q || p;
  });
  for (const q of incoming.projects) {
    if (projects.some((p) => p.id === q.id)) continue;
    if (projects.length >= MAX_PROJECTS) { skipped.push(q.name); continue; }
    projects.push(q);
    added.push(q.name);
  }
  const out = normalizeBook({ projects, current: { project: incoming.current.project, year: { ...book.current.year, ...incoming.current.year } } });
  return { book: out, replaced, added, skipped };
}

/** 파일 글 → 장부. JSON 이 아니거나 과제 목록이 없으면 Error. */
export function importJson(raw) {
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error('JSON 파일이 아닙니다.');
  }
  if (!obj || typeof obj !== 'object' || !Array.isArray(obj.projects)) throw new Error('R&D 과제 파일이 아닙니다 — projects 목록이 없습니다.');
  const book = normalizeBook(obj);
  if (!book.projects.length) throw new Error('파일에 과제가 없습니다.');
  return book;
}

/* ------------------------------------------------------------ 연구내역 글의 꼴 */

/**
 * 계획서에서 온 참여연구자 글("홍길동 — 수석 · 20% · 9개월 · 인건비 15,000,000원" 줄들)을 표의 줄로. 그 꼴이 아니면 null.
 * @returns {{ name:string, role:string, rate:string, months:string, pay:string }[]|null}
 */
export function parseRoster(text) {
  const lines = String(text ?? '').split('\n').filter((s) => s.trim());
  if (!lines.length) return null;
  const out = [];
  for (const s of lines) {
    const m = s.trim().match(/^(\S+)(?: — (.+))?$/);
    if (!m) return null;
    const p = { name: m[1], role: '', rate: '', months: '', pay: '' };
    for (const bit of (m[2] || '').split(' · ')) {
      const b = bit.trim();
      if (!b) continue;
      if (/^\d+(\.\d+)?%$/.test(b)) p.rate = b;
      else if (/^\d+개월$/.test(b)) p.months = b;
      else if (/^인건비 /.test(b)) p.pay = b.replace(/^인건비 /, '');
      else p.role = p.role ? `${p.role} ${b}` : b;
    }
    out.push(p);
  }
  return out.some((p) => p.rate || p.pay || p.months) ? out : null;
}

/**
 * 계획서에서 온 연구개발 계획 글(■ 절 · "1. " 번호 · "- " 줄표 · "  · " 점)을 절과 항목으로. ■ 절이 하나도 없으면 null.
 * 절 제목 뒤의 괄호("■ 수행일정 (9개월)")는 note 로. 항목의 n 은 번호(없으면 0), subs 는 그 항목 아래의 점 줄.
 * @returns {{ title:string, note:string, items:{ n:number, text:string, subs:string[] }[] }[]|null}
 */
export function parseSections(text) {
  const lines = String(text ?? '').split('\n');
  if (!lines.some((s) => /^■ /.test(s))) return null;
  const out = [];
  let cur = null;
  for (const raw of lines) {
    const s = raw.replace(/\s+$/, '');
    if (!s.trim()) continue;
    const head = s.match(/^■ (.+?)(?: \((.+)\))?$/);
    if (head) {
      cur = { title: head[1], note: head[2] || '', items: [] };
      out.push(cur);
      continue;
    }
    if (!cur) {
      cur = { title: '', note: '', items: [] };
      out.push(cur);
    }
    const num = s.match(/^(\d+)\. (.+)$/);
    if (num) {
      cur.items.push({ n: +num[1], text: num[2], subs: [] });
      continue;
    }
    const sub = s.match(/^\s+[·•] (.+)$/);
    if (sub && cur.items.length) {
      cur.items[cur.items.length - 1].subs.push(sub[1]);
      continue;
    }
    const dash = s.match(/^- (.+)$/);
    cur.items.push({ n: 0, text: dash ? dash[1] : s.trim(), subs: [] });
  }
  return out;
}

/* ------------------------------------------------------------ 복사할 글 */

/** 비목별 계획·집행·잔액·집행률과 합계를 탭으로 나눈 표로 — 엑셀·한글 표에 그대로 붙는다. 적은 것이 없는 줄은 뺀다. 금액은 예산 칸처럼 **천원**. */
export function budgetTsv(rows) {
  const list = (rows || []).filter((r) => r.item && (r.plan != null || r.used != null));
  const sum = budgetTotals(list);
  const line = (name, plan, used) => [name, thousand(plan), thousand(used), thousand(plan - used), plan > 0 ? `${Math.round((used / plan) * 100)}%` : ''].join('\t');
  return ['비목\t계획(천원)\t집행(천원)\t잔액(천원)\t집행률', ...list.map((r) => line(r.item, r.plan || 0, r.used || 0)), ...(list.length ? [line('합계', sum.plan, sum.used)] : [])].join('\n');
}

/** 연구내역 한 줄을 복사할 글로 — 참여연구자(표의 줄들)는 탭으로 나눈 표, 그 밖은 제목 줄 아래 글 그대로. */
export function entryText(l) {
  const people = parseRoster(l.text);
  if (people) {
    const cols = [['name', '성명'], ['role', '직위'], ['rate', '계상률'], ['months', '참여'], ['pay', '계상인건비']].filter(([k]) => people.some((x) => x[k]));
    return [l.title, cols.map(([, h]) => h).join('\t'), ...people.map((x) => cols.map(([k]) => x[k]).join('\t'))].filter(Boolean).join('\n');
  }
  return [l.title, l.text].filter(Boolean).join('\n');
}

/** 연구내역들을 이른 것부터 한 줄씩 — 한 줄 내용은 제목 뒤에 잇고, 여러 줄은 제목 아래 들여 쓴다. */
export function logLines(logs) {
  const out = [];
  for (const l of [...(logs || [])].sort((a, b) => (a.date || '').localeCompare(b.date || ''))) {
    const head = `- ${dot(l.date) || '날짜 없음'} ${l.title}`;
    const body = String(l.text ?? '').split('\n').filter((s) => s.trim());
    if (!body.length) out.push(head);
    else if (body.length === 1) out.push(`${head}${l.title ? ' — ' : ''}${body[0]}`);
    else out.push(head, ...body.map((s) => `  ${s}`));
  }
  return out;
}

/** 변경이력 한 줄 — "2026.07.15 [예산] 연구활동비: 50,000,000원 → 40,000,000원 (사유)". */
export function changeLine(c) {
  const diff = c.before || c.after ? `: ${c.before || '(없음)'} → ${c.after || '(없음)'}` : '';
  return `${dot(c.date) || '날짜 없음'} [${c.kind}] ${c.item}${diff}${c.reason ? ` (${c.reason})` : ''}`;
}

/** 변경이력들을 이른 것부터 한 줄씩. */
export const changeLines = (changes) => [...(changes || [])].sort((a, b) => (a.date || '').localeCompare(b.date || '')).map((c) => `- ${changeLine(c)}`);

/* ------------------------------------------------------------ 요약 */

/** 과제 한 차년도를 붙여 넣을 글로 — 과제 개요 · 예산표 · 참여연구자 · 연구개발 계획(계획서에서 온 것이 있을 때) · 진행 기록 · 변경이력. */
export function summaryText(project, n, today = todayStr()) {
  const ys = yearsOf(project);
  const y = ys.find((x) => x.n === n) || ys[0];
  const book = project.years[y.n] || blankYear();
  const lines = [];
  lines.push(`[${project.alias || project.name}] ${yearLabel(y.n)}${y.start ? ` (${dot(y.start)} ~ ${dot(y.end)})` : ''} — ${yearState(y, today)}`);
  lines.push(`과제명: ${project.name}`);
  if (project.code) lines.push(`과제번호: ${project.code}`);
  if (project.job) lines.push(`Job Id: ${project.job}`);
  if (project.io) lines.push(`회계 I/O: ${project.io}${project.acct?.ioName ? ` (${project.acct.ioName})` : ''}`);
  if (project.lead) lines.push(`과제책임자: ${project.lead}`);
  if (Object.keys(project.refs || {}).length) lines.push(`공문 참조자: ${refsText(project.refs)}`);
  if (normalizeSupport(project.support).length) lines.push(`행정지원: ${supportText(project.support)}`);
  if (project.start) lines.push(`연구기간: ${periodText(project)} (총 ${ys.length}차년도)`);
  if (project.note) lines.push(`비고: ${project.note}`);

  const rows = book.budget.filter((r) => r.item && (r.plan != null || r.used != null));
  const sum = budgetTotals(rows);
  lines.push('', `■ 예산 (${yearLabel(y.n)})`);
  if (!rows.length) lines.push('- 적은 것 없음');
  for (const r of rows) {
    const rate = r.plan > 0 ? ` · 집행률 ${Math.round(((r.used || 0) / r.plan) * 100)}%` : '';
    lines.push(`- ${r.item}: 계획 ${won(r.plan || 0)} · 집행 ${won(r.used || 0)} · 잔액 ${won((r.plan || 0) - (r.used || 0))}${rate}`);
  }
  if (rows.length) lines.push(`- 합계: 계획 ${won(sum.plan)} · 집행 ${won(sum.used)} · 잔액 ${won(sum.left)}${sum.rate == null ? '' : ` · 집행률 ${sum.rate}%`}`);
  // rERP 로 이어진 차년도면 집행은 rERP 승인액이고, 집행비율(미청구·승인전 반영)·조회 시각도 같이 적는다(src/rnderp.js).
  lines.push(...erpSummaryLines(book.erp));
  // 회계(e-accounting)의 계정과목별 예산 스냅샷이 있으면 그 줄도(src/eacct.js — 회계연도 기준이라 차년도와 상관없이 과제에 하나).
  lines.push(...acctSummaryLines(project.acct));

  const roster = fileLog(book, 'roster');
  // rERP 에 이어진 차년도면 rERP 참여인력의 지급계획(rerp/staff.js staffLines — 사람마다 월급여·참여기간·지급 합·연간/월 최대 참여율·월별)을, 아니면 계획서 글 그대로.
  // 머리 줄은 rERP 과제번호·조회 시각 — 계산·변경은 kr_ext_rerp 의 사업비 변경 메뉴 몫이라 월급여 기준·예산 줄은 적지 않는다(2026-10-18).
  const staff = book.erp?.staff || null;
  if (staff) lines.push('', `■ 참여연구자 (${staff.people.length}명) — rERP ${book.erp.prjNo} 참여인력 · 조회 ${erpClock(staff.at)}`, ...staffLines(staff, 'rerp').slice(1));
  else if (roster) {
    const people = parseRoster(roster.text);
    lines.push('', `■ 참여연구자${people ? ` (${people.length}명)` : ''}`, ...roster.text.split('\n').filter((s) => s.trim()).map((s) => `- ${s.trim()}`));
  }
  // 계획 글에는 ■ 절이 있으니 한 칸 들여 이 절 아래로 넣는다.
  const plan = fileLog(book, 'plan');
  if (plan) lines.push('', '■ 연구개발 계획', ...plan.text.split('\n').filter((s) => s.trim()).map((s) => `  ${s}`));

  const notes = noteLogs(book);
  lines.push('', `■ 진행 기록 (${notes.length}건)`);
  lines.push(...(notes.length ? logLines(notes) : ['- 적은 것 없음']));

  lines.push('', `■ 변경이력 (${book.changes.length}건)`);
  lines.push(...(book.changes.length ? changeLines(book.changes) : ['- 적은 것 없음']));
  return lines.join('\n');
}
