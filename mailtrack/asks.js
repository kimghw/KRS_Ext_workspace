// 일반 메일(자문이 아닌 것)의 받을 것 — 회신으로 받을 파일(file)과 회신에서 확인할 내용(content)을 받을 곳마다 세고 확인한다
// (2026-12-17 사용자 지정: "메일을 선택하고 메일을 읽고 받아야 하는 파일과 내용과 어떤 내용을 수신시 … 수신내용을 확인해야 하는 UI가 없는거 같아").
// 자문 서류(consult.js)와 같은 꼴이다 — 받을 곳마다 사람(people) 하나, 받을 것마다 줄(rows) 하나, 판정은 그때의 회신·첨부·목록(stamp)이 같을 때만 보이고,
// 회신 뒤 단계(검사 전·확인 필요·부족·완료)는 consult.js stageOf 를 같이 쓴다. 받을 곳마다 같은 목록이다(fable·astra 와 정함 — 사람마다 다르게는 나중에).
//
// 판정(checkAsks)은 Claude CLI 에 묻는다 — 보내는 것은 받을 것 목록, 회신 본문(인용한 원문은 떼고 메일 주소·긴 숫자는 가린 앞부분), 첨부마다 이름과 이 PC 에서 읽은 글 앞부분.
// 받음은 근거가 있어야 한다(파일은 첨부, 내용은 본문이나 첨부). 잘렸거나 읽지 못한 것이 있으면 미수신으로 단정하지 않고 확인 필요. 모델의 글은 장부·화면에 넣지 않는다(상태와 근거 번호만).
// 사람이 줄마다 받음·안 옴으로 덮어쓸 수 있다(asks.marks — 다시 검사해도 그대로).
// 제안(suggestAsks)은 보낸 메일의 제목·본문(인용 뗌·가림)·첨부 이름을 주고 받을 것 목록을 받는다 — 사람이 고쳐 저장한다.
//
// chrome·네트워크·시계를 모른다 — 글자 읽기(readText)·Claude(ask)·시각(now)은 받는다. 메일에서 온 글은 화면에서 escape 한다(panel.js · askview.js).
import { stageOf } from './consult.js';
import { ASK_KINDS, ASK_MAX, hasAsks } from './model.js';
import { asBytes, unzip } from './ooxml/zipread.js';
import { findAll, unesc, xmlText } from './ooxml/xml.js';
import { readHwp } from './ooxml/hwp.js';

/** 판정 규칙의 판 — 올리면 이전 판정은 보이지 않고 회신을 저절로 다시 확인한다. */
const RULES = 1;
const STATES = ['received', 'missing', 'review', 'unreadable'];
const ANSWERS = ['received', 'missing', 'review'];
const MiB = 1024 * 1024;
/** 묻는 글의 한도 — 회신 본문 앞 4000자, 첨부마다 글 앞 800자, 첨부 12개(입력 한도 2만 자 안 — src/tasktune.js mailReceipt). 제안은 보낸 본문 앞 6000자. */
const BODY_MAX = 4000;
const DOC_MAX = 800;
const MAX_DOCS = 12;
const SUGGEST_BODY_MAX = 6000;

const lower = (s) => String(s || '').trim().toLowerCase();
const oneLine = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const DATE = /^(?:19|20)\d{2}[-./]\d{1,2}[-./]\d{1,2}$/;
/** 메일 주소와 여섯 자리가 넘는 숫자(전화·계좌·등록번호 — 날짜 꼴은 남긴다)를 가린다. */
export const redact = (s) => String(s ?? '')
  .replace(/[^\s<>()"',;]+@[^\s<>()"',;]+/g, '***')
  .replace(/\d(?:[./_()-]*\d){5,}/g, (m) => (DATE.test(m) ? m : '***'));
/** 첨부 이름 — 경로를 떼고 제어 글자·꺾쇠를 빈칸으로, 가리고 120자. */
export const attachName = (name) => redact(String(name || '').split(/[\\/]/).pop().normalize('NFKC').replace(/[\u0000-\u001f​-‏‪-‮⁦-⁩<>]/g, ' ')).trim().slice(0, 120);
const squash = (s) => String(s || '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').replace(/[ \t ]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();

// 회신이 인용한 원문의 머리 — 이 줄부터 아래는 내가 보낸 글이다(그 속의 요청 문구가 "받음" 의 근거가 되지 않게).
const QUOTE_HEAD = /^\s*(?:-{2,}\s*(?:original message|원본 메시지|원래 메시지|forwarded message|전달된 메시지)\s*-{2,}|_{8,}\s*$|(?:from|보낸 사람|보낸사람|발신|발신자)\s*[:：]|on .{4,160}wrote:?\s*$|.{1,80}님이 (?:작성|쓴 글|보낸 메일)\s*:?\s*$)/i;
/** 회신 본문에서 그 사람이 쓴 것만 — 인용 머리(-----Original Message----- · From: · 보낸 사람: · On … wrote: …)부터 아래와 > 로 시작하는 줄을 뗀다. */
export function ownText(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (QUOTE_HEAD.test(line)) break;
    if (/^\s*>/.test(line)) continue;
    out.push(line);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 새 받을 것의 id — 쓴 적 있는 id(지금 줄 · 저장한 목록)와 겹치지 않는 k<n>. 지운 항목의 사람 표시(marks)가 새 항목에 붙지 않게 저장 때 지운다(sync.saveAsks). */
export function nextAskId(used) {
  let n = 0;
  for (const id of used || []) { const m = /^k(\d+)$/.exec(String(id)); if (m) n = Math.max(n, Number(m[1])); }
  return `k${n + 1}`;
}

/**
 * Claude 의 제안(또는 손으로 적은 줄) → 받을 것 목록. 이름이 빈 줄과 같은 이름은 버리고 ASK_MAX 개까지, id 는 used 와 겹치지 않게 새로 준다.
 * @param {{kind?:string, label?:string, check?:string|null}[]} list
 */
export function toAsks(list, used = []) {
  const seen = new Set();
  const ids = [...used];
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const label = oneLine(x?.label, 120);
    const k = lower(label).replace(/\s+/g, '');
    if (!label || seen.has(k)) continue;
    seen.add(k);
    const id = nextAskId(ids);
    ids.push(id);
    out.push({ id, kind: ASK_KINDS.includes(x?.kind) ? x.kind : 'file', label, check: oneLine(x?.check, 200) });
    if (out.length >= ASK_MAX) break;
  }
  return out;
}

/**
 * 받을 곳마다의 받을 것 — 제외한 곳은 빼고, 그 곳에 이어진 회신(거부·메일 보안 알림 빼고)과 그 첨부, 판정(stamp 가 같을 때만), 사람의 표시(marks)를 줄마다 얹는다.
 * 줄의 상태: received(수신) · missing(미수신) · review(확인 필요) · unreadable(판독 불가) · ready(검사 전 — 회신이 왔고 아직 확인 안 함) · waiting(회신 대기).
 */
export function askPeople(item) {
  if (!hasAsks(item)) return [];
  const { list, review, marks = {} } = item.asks;
  const people = [];
  for (const e of item.expect || []) {
    if (e.state === 'excluded') continue;
    const replies = (item.replies || []).filter((r) => r.key === e.key && r.kind === 'reply' && r.review !== 'rejected' && r.via !== 'block');
    const attachments = replies.flatMap((r) => (r.attachments || []).filter((a) => !a.isInline).map((a) => ({ ...a, messageId: r.id })));
    const unavailable = replies.some((r) => r.hasAttachments && !(r.attachments || []).length);
    const stamp = JSON.stringify([RULES, list.map((a) => [a.id, a.kind, a.label, a.check]), replies.map((r) => [r.id, r.hasAttachments, r.bodyStored]),
      attachments.map((a) => [a.id, a.size, a.stored, a.missing])]);
    const prior = Array.isArray(review?.people) ? review.people.find((p) => p?.key === e.key) : null;
    const result = prior?.stamp === stamp && Array.isArray(prior.checks) ? prior : null;
    const rows = list.map((a) => {
      const check = result?.checks.find((c) => c?.id === a.id);
      const initial = !replies.length ? 'waiting' : a.kind === 'file' && !attachments.length ? (unavailable ? 'review' : 'missing') : 'ready';
      const auto = STATES.includes(check?.state) ? check.state : initial;
      const mark = marks[`${e.key}\u0001${a.id}`];
      return { id: a.id, kind: a.kind, label: a.label, check: a.check, state: mark || auto, auto, manual: !!mark, name: check?.name || '', note: check?.note || '' };
    });
    people.push({
      key: e.key, label: e.label, address: lower(e.addresses?.[0]), replies, attachments, unavailable, stamp, rows, result,
      // 손으로 완료로 표시한 곳은 받을 것을 다 받지 않아도 끝난 것으로 친다(메일의 완료 판정 — askSummary).
      settled: e.state === 'done' && e.manual === true,
      stale: !!prior && !result && replies.length > 0, received: rows.filter((r) => r.state === 'received').length,
    });
  }
  return people;
}

/** 받을 곳 키 → 표시 상태(consult.js stageOf — 자문 서류와 같은 판정). checking·failed 는 askview.js 가 안다. */
export function askStates(item, { checking = () => false, failed = () => false } = {}) {
  const people = new Map(askPeople(item).map((p) => [p.key, p]));
  return new Map((item?.expect || []).map((e) => [e.key, stageOf(e, people.get(e.key), { checking, failed })]));
}

/** 받은 수·받을 수·다시 확인할 것이 있는가, 그리고 메일이 받을 것으로 끝났는가(손으로 완료로 표시한 곳은 끝난 것으로). */
export function askCounts(item) {
  const people = askPeople(item);
  return {
    received: people.reduce((n, p) => n + p.received, 0),
    total: people.reduce((n, p) => n + p.rows.length, 0),
    stale: people.some((p) => p.stale),
    done: people.length > 0 && people.every((p) => p.settled || p.received === p.rows.length),
  };
}
export const askText = ({ received, total, stale }) => `받을 것 ${received}/${total}${stale ? ' · 재확인 필요' : ''}`;
export function askSummary(item) {
  const counts = askCounts(item);
  return { done: counts.done, text: askText(counts) };
}

/* ------------------------------------------------------------ 첨부 글 읽기(일반 문서 — 자문의 evidence.js 는 자문 서류의 신호만 돌려준다) */

const OFFICE = /\.(?:docx|hwpx|pptx|xlsx)$/i;
// 한글 옛 형식은 글만 읽는다(hwp.js — 2026-12-19). 그림 OCR 은 자문 서류(evidence.js)만.
const HWP = /\.hwp$/i;
const OFFICE_TEXT = /^(?:word\/document\.xml|Contents\/section\d+\.xml|ppt\/slides\/slide\d+\.xml|xl\/sharedStrings\.xml)$/i;
const SCAN = /\.(?:pdf|png|jpe?g|webp|bmp|tiff?)$/i;
const PLAIN = /\.(?:txt|csv|md)$/i;
const JUNK = /(^|\/)(?:__MACOSX|\.DS_Store|\._|~\$)/;

/**
 * 한 받을 곳의 회신 첨부들 → 이름과 글 앞부분(가림). 글을 읽지 못한 것은 text 가 비고 unread(바이트는 있었다). ZIP 은 한 겹 푼다.
 * @param {{name:string, bytes:Uint8Array|null}[]} files
 * @param {(file:{name:string, bytes:Uint8Array}) => Promise<string>} [readText] PDF 글자 층·그림 OCR(이 PC)
 */
export async function readDocs(files, readText) {
  const documents = [];
  const warnings = new Set();
  const budget = { left: 48 * MiB };
  let scans = 12;
  async function officeText(bytes) {
    const parts = await unzip(bytes, { maxEntries: 2000, maxBytes: Math.min(budget.left, 16 * MiB), want: (n) => OFFICE_TEXT.test(n) });
    const chunks = [];
    for (const [, data] of [...parts].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) {
      budget.left -= data.byteLength;
      const xml = xmlText(data);
      chunks.push(findAll(xml, 't', 0, xml.length, 20000).map((t) => unesc(t.inner)).join(' '));
      if (chunks.join('\n').length > DOC_MAX * 4) break;
    }
    return chunks.join('\n');
  }
  async function visit(file, depth) {
    if (documents.length >= MAX_DOCS) {
      warnings.add(`첨부는 받을 곳마다 ${MAX_DOCS}개까지 봅니다.`);
      return;
    }
    const filename = String(file?.name || '').split(/[\\/]/).pop();
    const name = attachName(filename) || '첨부';
    let text = '';
    let size = 0;
    try {
      const bytes = file?.bytes ? asBytes(file.bytes) : new Uint8Array(0);
      size = bytes.length;
      if (size && size <= 25 * MiB && budget.left > 0) {
        if (/\.zip$/i.test(filename) && depth < 1) {
          const parts = await unzip(bytes, { maxEntries: 200, maxBytes: budget.left, want: (n) => !JUNK.test(n) && (OFFICE.test(n) || HWP.test(n) || SCAN.test(n) || PLAIN.test(n)) });
          for (const data of parts.values()) budget.left -= data.byteLength;
          for (const [path, data] of parts) await visit({ name: path, bytes: data }, depth + 1);
          if (parts.size) return;
        } else if (OFFICE.test(filename)) text = await officeText(bytes);
        else if (HWP.test(filename)) {
          const doc = await readHwp(bytes, { maxBytes: Math.min(budget.left, 16 * MiB), images: false });
          budget.left -= doc.used;
          text = doc.text;
        } else if (SCAN.test(filename) && typeof readText === 'function' && scans-- > 0) text = String(await readText({ name: filename, bytes: new Uint8Array(bytes) }) || '');
        else if (PLAIN.test(filename)) text = xmlText(bytes.subarray(0, 256000));
      }
    } catch { /* 암호·손상·글자 추출 오류 — 원문이나 예외 메시지를 밖으로 내보내지 않는다 */ }
    text = redact(squash(text).slice(0, DOC_MAX * 2)).slice(0, DOC_MAX);
    if (!text && size) warnings.add(`${name} — 내용을 읽지 못했습니다.`);
    documents.push({ name, text, ...(!text && size ? { unread: true } : {}) });
  }
  for (const f of files || []) await visit(f, 0);
  return { documents, warnings: [...warnings] };
}

/* ------------------------------------------------------------ Claude 에 묻기 */

/**
 * 보낸 메일 → 받을 것 제안(input.yaml mailAsk). 메일이 아무것도 요청하지 않았으면 빈 목록 — 정상이다(받을 것 없이 회신만 센다).
 * @param {{subject?:string, body?:string, attachments?:{name:string}[]}} mail body 는 글자(HTML 은 panel.js htmlToText 로 바꾼 것)
 * @param {{ask:(input:string) => Promise<{asks?:object[]}>, used?:string[]}} deps
 * @returns {Promise<{id:string, kind:string, label:string, check:string}[]>}
 */
export async function suggestAsks({ subject = '', body = '', attachments = [] } = {}, { ask, used = [] } = {}) {
  if (typeof ask !== 'function') throw new Error('Claude 를 쓸 수 없습니다');
  const input = JSON.stringify({
    subject: redact(oneLine(subject, 200)),
    body: redact(ownText(body).slice(0, SUGGEST_BODY_MAX)),
    attachments: (attachments || []).filter((a) => !a?.isInline).map((a) => attachName(a?.name)).filter(Boolean).slice(0, 20),
  });
  const answer = await ask(input);
  // 받을 것이 없는 메일이면 빈 목록(또는 칸 없음 — 관문이 빈 칸을 null 로 둔다).
  const asks = answer && typeof answer === 'object' ? answer.asks ?? [] : null;
  if (!Array.isArray(asks)) throw new Error('Claude 의 제안을 읽지 못했습니다');
  return toAsks(asks.map((a) => ({ kind: a?.kind, label: a?.label, check: a?.check })), used);
}

/**
 * 받을 곳 한 곳의 회신 → 받을 것마다의 판정(input.yaml mailReceipt). 첨부가 없으면 파일 항목은 이 PC 에서 미수신으로 정하고, 물을 것과 읽을 것이 있을 때만 Claude 에 묻는다.
 * @param {ReturnType<typeof askPeople>[number]} person
 * @param {{files?:{messageId:string, attachmentId:string, bytes:Uint8Array}[], body?:string}} got body 는 그 곳의 회신 본문들(글자, 받은 차례로 이은 것)
 * @param {{readText?:Function, ask?:(input:string) => Promise<{checks?:object[]}>, now?:() => number}} deps
 */
export async function checkAsks(person, { files = [], body = '' } = {}, { readText, ask, now = Date.now } = {}) {
  const { key, rows, attachments, stamp, unavailable } = person;
  const inputs = attachments.map((a) => ({ name: a.name, bytes: files.find((f) => f.messageId === a.messageId && f.attachmentId === a.id)?.bytes ?? null }));
  const { documents, warnings } = await readDocs(inputs, readText);
  if (unavailable) warnings.push('일부 회신의 첨부 목록을 받지 못했습니다.');
  const own = ownText(body);
  const clipped = own.length > BODY_MAX;
  // documents 의 1 은 회신 본문, 2 부터 첨부.
  const docs = [{ name: '회신 본문', text: redact(own.slice(0, BODY_MAX)) }, ...documents];
  const hasFile = documents.length > 0;
  const requests = rows.map((r, i) => ({ slot: i + 1, kind: r.kind, label: redact(r.label), check: redact(r.check) || null }));
  const needs = rows.some((r) => r.kind === 'content' || hasFile);
  const readable = !!docs[0].text || hasFile;
  let list = null;
  if (needs && readable) {
    if (typeof ask !== 'function') throw new Error('Claude 를 쓸 수 없습니다');
    const answer = await ask(JSON.stringify({ requests, documents: docs.map((d, i) => ({ id: i + 1, name: d.name, text: d.text })) }));
    list = answer?.checks;
    if (!Array.isArray(list) || list.length !== requests.length) throw new Error('받을 것 확인 결과의 항목 수가 맞지 않습니다.');
    for (const { slot } of requests) {
      const c = list.find((x) => x?.slot === slot);
      if (!c || !ANSWERS.includes(c.state) || !Number.isInteger(c.source) || c.source < 0 || c.source > docs.length) throw new Error('받을 것 확인 결과에 잘못된 항목이 있습니다.');
    }
  }
  // 덜 읽은 것(잘린 본문·읽지 못한 첨부·받지 못한 첨부 목록)이 있으면 미수신으로 단정하지 않는다.
  const uncertain = clipped || warnings.length > 0;
  const checks = rows.map((r, i) => {
    if (r.kind === 'file' && !hasFile) return { id: r.id, state: unavailable ? 'review' : 'missing' };
    const c = list?.find((x) => x.slot === i + 1);
    if (!c) return { id: r.id, state: 'review', note: '읽을 회신이 없습니다' };
    const doc = c.source > 1 ? docs[c.source - 1] : null;
    const named = doc ? { name: doc.name } : {};
    if (c.state === 'received') {
      // 받음은 근거가 있어야 — 파일은 첨부, 내용은 본문이나 첨부. 근거가 글을 읽지 못한 첨부면 이름으로만 본 것이라 확인 필요.
      if (r.kind === 'file' ? !!doc : c.source > 0) return doc?.unread ? { id: r.id, state: 'unreadable', ...named } : { id: r.id, state: 'received', ...named };
      return { id: r.id, state: 'review', ...named };
    }
    if (c.state === 'missing') return { id: r.id, state: uncertain ? 'review' : 'missing' };
    return { id: r.id, state: 'review', ...named };
  });
  return { key, stamp, checks, checkedAt: now(), warnings: warnings.slice(0, 12) };
}
