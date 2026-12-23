// 공문 탭 작성 카드의 **메일** 탭 — 메일 틀(레시피 mail.yaml)이 있는 갈래에서만 선다. 지금은 자문 하나(2026-12-14 사용자 지정: "여기서 자문 요청 메일을 보낼 수 있도록 해줘,
// 준비되면 템플릿이랑, 고정 파일을 제공하도록 할게" · 같은 날 "자문요청메일보다는 자문 내역 으로 두고, 메일 그리고 공문작성 탭을 각각 넣어줘" — 처음에는 따로 선 칸이었다).
// 탭을 세우고 숨기는 것·탭 이름(자문 내역 · 메일 · 공문작성)은 gongmunpanel.js paintView 가 한다. 여기는 패널 안(#gmMail)만 그린다.
//
// 받는 사람·참조·제목·본문·고정 첨부를 보이고, 보내기를 **두 번** 누르면(한 번 누르면 '한 번 더 눌러 보내기 · n명' 이 몇 초 선다) gongmun.mail 기록을 지어 디스패처로
// 보낸다(actions/spec/gongmun/mail.yaml — 그 두 번째 누름이 확인이다). 보내는 일(로컬 다리에 저장소 위치 묻기 → 고정 첨부 경로 → Outlook MCP mail_send)은 실행기
// (actions/runners/gongmun.js → src/gmmail.js)가 한다. 발송 성공 후 메일 탭에 회신 추적을 등록한다.
// Outlook에서 직접 보낸 경우에는 '메일 보내기 완료'로 보낸 편지함을 확인하고 회신 추적만 등록한다.
// 임시저장은 한 번 눌러 Outlook 임시보관함에 초안을 만든다. gongmun.maildraft만 실행하고 보낸 기록에는 넣지 않는다.
//
// 제목·본문은 레시피의 틀을 지금 갈래의 초안(자문 칸 — 자문위원·자문주제·자문 일자 …)과 고른 과제·공문 설정·내 이름으로 채운 것이다(src/gmmail.js composeMail —
// 공문 본문과 같은 자리). 고치지 않았으면 자문 칸을 바꿀 때마다 따라 바뀌고, 한 번 고치면 [이름]으로 남은 자리만 채운다. '틀로 다시 채우기' 가 되돌린다.
// 빈 자리는 [이름] 으로 남아 '남은 것' 줄에 서고, 그것이 남아 있으면 보내지 않는다. 받는 사람·참조와 고친 글, 보낸 기록(열까지)은 카드마다 이 브라우저에 남는다
// (chrome.storage.local 의 MAIL_KEY). 비교작성 탭에서는 서지 않는다(paintView). 탭 단추의 툴팁에 첨부 수·마지막으로 보낸 때를 적는다.
//
// gongmunpanel.js 가 만들고, 갈래·카드·초안·과제가 바뀔 때마다 update() 를 부른다 — current() 가 { kind, cardId, draft, ctx }(ctx 는 compose 의 { me, preset, project, today }).
//
// 받는 사람의 기본값은 초안의 자문 건 표(draft.cases)의 메일 주소다(2026-12-14 사용자 지정: "자문위원 정보를 넣으면 메일이랑 자문내역 공문작성이 추가 되어야지") —
// 받는 사람 칸을 사람이 적은 적이 없거나 비웠을 때만(칸의 저장값이 빈 글) 표의 주소가 보이고 그대로 보내진다. 한 번 고치면 그 글이 남는다.
// 표에 메일 주소가 없는 자문위원은 '남은 것' 아래에 이름을 적는다(막지는 않는다).
//
// 첨부는 레시피의 고정 첨부에 **올린 파일**(current() 의 extras — '메일 첨부'를 켠 원본, ZIP 안의 HTML은 별첨)을 더한 것이다(2026-12-14 사용자 지정:
// "보고서에 메일 붙여야지."). 목록에 이름·크기와 합을 보이고, 한도(파일 하나·합 25MB · 20개 — src/gmmail.js attachProblems)를 넘으면 '남은 것' 에 서서 보내지 않는다.
// 기록에는 올린 파일의 이름만 넣고(extras) 바이트는 실행 때 ctx 로 건넨다 — 실행기가 로컬 다리로 이 PC 의 임시 폴더에 써서 경로로 싣는다.
//
// 보내는 방식(2026-12-15 사용자 지정: "이거 자문위원별로 따로따로 메일 보낼 수 있게 해줘, 본문 표도 따로따로.")은 카드마다 **한 통으로**(받는 사람 칸의 모두에게 한 통 —
// 표에 모든 위원)와 **위원별로**(자문위원마다 한 통 — 받는 사람은 그 위원의 주소뿐, 표에는 그 위원의 행만 — src/gmmail.js consultMailPeople)를 고른다. 위원별이면 받는 사람 칸
// 대신 위원 줄이 서고(체크한 위원에게 보낸다, 이름을 누르면 그 위원의 표·발송 미리보기), 보내기 두 번에 체크한 위원마다 gongmun.mail 기록 하나씩을 차례로 디스패처에 보낸다.
// 보낸 위원은 체크가 풀리고 '보냄' 이 선다 — 하나가 실패하면 거기서 멈추고, 다시 누르면 남은(체크된) 위원에게만 간다. 임시저장·메일 보내기 완료도 위원마다 한 통씩.
// 한 번 누름으로 나간 메일들에는 묶음 표시(batch — 같은 카드에서 이어 보내면 같은 값)를 붙여 회신 추적에 넘긴다 — 메일 탭이 카드 한 장으로 묶는다(같은 날 "메일 수신대기는...
// 알아서 잘 처리해주고", mailtrack/panel.js batchCard).

import {
  mailOf, mailTemplateKeys, mailTemplateProblem, composeMail, mailBody, mailBodySource, opinionMailFiles, opinionWebUrl, addrsOf,
  consultMailAssignments, consultMailOpening, consultMailText, consultMailEditSource, consultMailDraftText, consultMailTemplateBody, consultMailValue, consultMailSubject,
  leftMarks, mailProblems, ccText, MAILTRACK_KEY, MAIL_FILE_MAX, MAIL_TOTAL_MAX, MAIL_FILES_TOKEN, MAIL_SUBMISSION_TOKEN, MAIL_RATE_TOKEN,
  MAIL_NAME_TOKEN, MAIL_TITLE_TOKEN, MAIL_GREETING, MAIL_TABLE_TOKEN, MAIL_REPLY_BY_TOKEN, ONE_TABLE_HEADING,
} from './src/gmmail.js';
import { isOpinionWebFile } from './src/consult.js';
import { firstConsultBatch } from './src/consultmailgroup.js';
import { mailAttachmentKey, prepareMailPdfs, separateMailWebFiles } from './src/consultattach.js';
import { openOpinionAttachment } from './src/opinion.js';
import { KINDS, VAR_GROUPS, casesOf } from './src/gongmun.js';

/** 자문 건 표의 받는 사람 — 메일 주소(같은 주소는 한 번)와 주소가 없는 자문위원 이름(같은 이름은 한 번). */
export function caseRecipients(draft) {
  const rows = casesOf(draft?.cases).filter((r) => r.name);
  const to = addrsOf(rows.map((r) => r.email).join('\n')).list;
  const noMail = [...new Set(rows.filter((r) => !addrsOf(r.email).list.length).map((r) => r.name))];
  return { to, noMail };
}

/** 기존 자문은 consult, 새 카드는 consult:<id>에 칸 글·보낸 기록을 남긴다. */
export const MAIL_KEY = 'gongmunMail';
// 개별 메일의 자동 저장과 분리한다. 템플릿 저장을 눌렀을 때만 원문을 기록한다.
export const MAIL_TEMPLATES_KEY = 'gongmunMailTemplates';
const OLD_COMMON = 'consult:each';
const OLD_GROUP = 'consult:group';
const BEFORE_APPLY = 'consult:beforeApply';
const previousKey = (key) => [OLD_COMMON, OLD_GROUP, BEFORE_APPLY].includes(key) || key.startsWith('consult:to:');
// 구버전의 기본 본문과 똑같은 경우만 갱신한다. 자유 양식이나 카드에서 직접 고친 글은 그대로 둔다.
const oldConsultBody = (body) => consultMailTemplateBody(body) === mailOf('consult').body.replace('회신 기한: ' + MAIL_REPLY_BY_TOKEN + '\n', '');
// 위원별로 보내면 위원마다 한 줄이 남는다 — 자문위원 한도(src/consult.js MAX_EXPERTS 60)만큼. 화면에는 묶음을 한 줄로 해 SENT_LINES 줄까지.
const SENT_MAX = 60;
const SENT_LINES = 10;
const ARM_MS = 5000;
const SAVE_WAIT_MS = 400;
const EACH_GAP_MS = 5 * 60_000;

function waitForMail(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(finish, ms);
    function finish() {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    }
    signal.addEventListener('abort', finish, { once: true });
  });
}

const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)}MB` : `${Math.max(1, Math.round((n || 0) / 1024))}KB`);
const messageOf = (err) => (Array.isArray(err?.problems) && err.problems.length ? err.problems.join(', ') : String(err?.message || err));
const pad = (n) => String(n).padStart(2, '0');
const whenText = (ms) => { const d = new Date(ms); return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function trackingNote(result) {
  if (result?.ok && result.already) return '이미 메일 탭에 회신 추적이 등록된 메일입니다.';
  if (result?.ok) return '메일 탭에 회신 추적을 등록했습니다.';
  if (result?.error?.kind === 'ambiguous') return '같은 제목과 수신자의 메일이 여러 건입니다. 메일 탭의 ‘메일 등록’에서 보낸 메일을 선택해 주세요.';
  if (result?.pending) return '회신 추적 등록 대기 중입니다. 메일 탭을 새로고침하면 다시 확인합니다.';
  if (result?.error?.kind === 'notfound') return 'Outlook 보낸 편지함에 일치하는 메일이 없습니다. 제목과 받는 사람을 확인한 뒤 ‘메일 보내기 완료’를 다시 눌러 주세요.';
  if (result?.error?.kind === 'auth') return '회신 추적을 등록하려면 Outlook에 로그인해 주세요.';
  return '회신 추적을 등록하지 못했습니다. 메일 탭에서 보낸 메일을 등록해 주세요.';
}

/** 위원별로 보낸 메일 여러 통의 회신 추적 결과 — 하나면 trackingNote 그대로. */
function trackingSummary(results) {
  if (results.length === 1) return trackingNote(results[0]);
  const ok = results.filter((r) => r?.ok).length;
  const wait = results.filter((r) => !r?.ok && r?.pending && r.error?.kind !== 'ambiguous').length;
  const rest = results.length - ok - wait;
  if (ok === results.length) return `메일 탭에 회신 추적 ${ok}건을 등록했습니다.`;
  return [ok ? `회신 추적 ${ok}건 등록` : '', wait ? `${wait}건 등록 대기(메일 탭을 새로고침하면 다시 확인합니다)` : '',
    rest ? `${rest}건은 메일 탭의 ‘메일 등록’에서 등록해 주세요` : ''].filter(Boolean).join(' · ') + '.';
}

const lowerAll = (list) => (list || []).map((a) => String(a).toLowerCase());
/** 그 위원에게 마지막으로 보낸 기록(한 통으로 보낸 것도) — 없으면 undefined. */
const lastSentTo = (slot, p) => p.to.length ? slot.sent.find((r) => lowerAll(r.to).some((a) => lowerAll(p.to).includes(a))) : undefined;
/** 보낸 기록의 줄 — 위원별로 한 번에 보낸 것(같은 batch)은 한 줄로, 최근 것부터. */
function sentGroups(sent) {
  const out = [];
  const at = new Map();
  for (const r of sent) {
    if (r.batch && at.has(r.batch)) { at.get(r.batch).push(r); continue; }
    const group = [r];
    if (r.batch) at.set(r.batch, group);
    out.push(group);
  }
  return out;
}

/** 저장소의 한 카드 — 칸 글(subject·body 가 null 이면 틀을 따른다, cc 가 null 이면 레시피의 참조)과 보낸 기록. */
function normalizeSlot(x) {
  const s = x && typeof x === 'object' ? x : {};
  const strOrNull = (v) => (typeof v === 'string' ? v : null);
  // split: 위원별로 보내는가 · off: 위원 줄에서 체크를 푼 위원(consultMailPeople 의 key) · batch: 마지막 발송 묶음과 그때의 제목·첨부 정보.
  return {
    to: typeof s.to === 'string' ? s.to : '', cc: strOrNull(s.cc), subject: strOrNull(s.subject), body: strOrNull(s.body),
    scoped: Object.fromEntries(Object.entries(s.scoped || {}).filter(([key]) => previousKey(key))
      .map(([key, v]) => [key, { subject: strOrNull(v?.subject), body: strOrNull(v?.body) }])),
    sent: (Array.isArray(s.sent) ? s.sent : []).filter((r) => r && Number.isFinite(r.at)).slice(0, SENT_MAX),
    split: s.split === true,
    off: [...new Set((Array.isArray(s.off) ? s.off : []).filter((k) => typeof k === 'string'))].slice(0, 200),
    batch: s.batch && typeof s.batch.id === 'string' && typeof s.batch.subject === 'string' ? {
      id: s.batch.id, subject: s.batch.subject, source: strOrNull(s.batch.source),
      autoType: s.batch.autoType === true, filesKey: strOrNull(s.batch.filesKey),
    } : null,
  };
}

// 카드에서 고친 글이 새 공통 템플릿을 덮지 않도록 이전 글만 별도로 보관한다.
function withTemplate(s) {
  if (s.subject == null && s.body == null) return s;
  const before = { subject: s.subject, body: s.body };
  return { ...s, subject: null, body: null, scoped: { ...s.scoped, [BEFORE_APPLY]: before } };
}

/**
 * @param {{ doc?: Document, storage?: object, actions?: object|null, current?: () => ({kind: string, cardId?: string, draft: object, ctx: object}|null),
 *   registerConsultMail?: (mail: object) => Promise<{ok: boolean, pending?: boolean, error?: {kind: string}}>,
 *   checkConsultCard?: (id: string) => Promise<void>,
 *   saveMailPdfs?: (changes: Map<string, object[]>) => void,
 *   waitForNext?: (ms: number, signal: AbortSignal) => Promise<void>,
 *   preset?: (id: string) => Promise<object>, openTab?: (url: string) => unknown, now?: () => number }} [deps]
 */
export function createMailBox({
  doc = document, storage = globalThis.chrome?.storage?.local, actions = null, current = () => null, preset = async () => ({}),
  registerConsultMail, checkConsultCard, saveMailPdfs, openTab = (url) => chrome.tabs.create({ url }), now = () => Date.now(), waitForNext = waitForMail,
} = {}) {
  const $ = (id) => doc.getElementById(id);
  const el = {
    panel: $('gmMail'), tab: $('gmViewMail'), note: $('gmMailNote'), to: $('gmMailTo'), cc: $('gmMailCc'),
    subject: $('gmMailSubject'), body: $('gmMailBody'), edited: $('gmMailEdited'), regen: $('gmMailRegen'), files: $('gmMailFiles'),
    greeting: $('gmMailGreeting'), preview: $('gmMailPreview'), assignments: $('gmMailAssignments'), assignLabel: $('gmMailAssignLabel'), rendered: $('gmMailRendered'),
    modeLabel: $('gmMailModeLabel'), mode: $('gmMailMode'), modeOne: $('gmMailModeOne'), modeEach: $('gmMailModeEach'), people: $('gmMailPeople'),
    web: $('gmMailWeb'), webUrl: $('gmMailWebUrl'),
    pdfs: $('gmMailPdfs'), pdfNote: $('gmMailPdfNote'), pdfPick: $('gmMailPdfPick'), pdfInput: $('gmMailPdfInput'), pdfReset: $('gmMailPdfReset'),
    draft: $('gmMailDraft'), send: $('gmMailSend'), complete: $('gmMailComplete'), need: $('gmMailNeed'), status: $('gmMailStatus'), sent: $('gmMailSent'),
    cadence: $('gmMailCadence'), stop: $('gmMailStop'),
    resumeRow: $('gmMailContinueRow'), resume: $('gmMailContinue'),
  };
  if (!el.panel) return { update() {}, removeCard() {}, flush() {}, applySynced() {}, applyTracking() {}, personalSyncReady: () => true, state: {} };
  const editor = {
    panel: $('gmMailTpl'), compose: $('gmMailCompose'), open: $('gmMailTplOpen'), state: $('gmMailTplState'),
    scope: $('gmMailScope'), previous: $('gmMailTplPrevious'), previousText: $('gmMailTplPreviousText'),
    fields: $('gmMailTplFields'), subject: $('gmMailTplSubject'), body: $('gmMailTplBody'), vars: $('gmMailTplVars'),
    preview: $('gmMailTplPreview'), result: $('gmMailTplResult'), resultNote: $('gmMailTplResultNote'),
    resultSubject: $('gmMailTplResultSubject'), resultBody: $('gmMailTplResultBody'),
    help: $('gmMailTplHelp'), status: $('gmMailTplStatus'), reset: $('gmMailTplReset'), cancel: $('gmMailTplCancel'), save: $('gmMailTplSave'),
  };
  // kind: 템플릿과 실행에 쓸 갈래 · key: 보이는 카드 · all: 카드 → 칸 글·보낸 기록 · armed: 한 번 누른 받는 사람 수(0 이면 아님)
  // caseTo: 자문 건 표의 받는 사람(caseRecipients) — 받는 사람 칸이 빈 글일 때의 기본값.
  // extras: 올린 파일 가운데 메일에 붙일 것({ name, type, size, dataUrl } — 자문 파일 탭의 '메일 첨부').
  // pick: 위원별로 보낼 때 표·발송 미리보기를 보이는 위원(key — 비면 첫 위원).
  const st = { kind: '', key: '', all: {}, loaded: false, templates: {}, savingTemplate: false, composed: null, preview: false, caseTo: { to: [], noMail: [] }, extras: [], sending: false, armed: 0, armTimer: null, saveTimer: null, authUrl: '', pick: '' };
  const removed = new Set();
  const keyOf = (cur) => {
    const key = cur?.kind === 'consult' ? cur.cardId ?? cur.kind : cur?.kind || '';
    return removed.has(key) ? '' : key;
  };
  const slot = () => (st.all[st.key] ||= normalizeSlot(null));
  const tpl = () => mailOf(st.kind);
  /** 위원별로 보내는가 — 자문 갈래에서 카드마다 고른 것. */
  const eachMode = () => st.kind === 'consult' && slot().split === true;
  // 예전 발송에는 첨부 개수만 있다. 같은 카드의 추적 장부에서 원래 첨부 이름을 보완한다.
  const namesOf = files => JSON.stringify(files.map(f => f.name).sort());
  const tracked = new Map();
  function applyTracking(book) {
    const id = firstConsultBatch(st.all[st.key])?.id;
    const prior = tracked.get(id);
    tracked.clear();
    const items = Array.isArray(book?.items) ? book.items.filter(it => it?.consult?.batch) : [];
    for (const { consult, subject, attachments } of items) {
      if (Object.hasOwn(consult, 'sourceBatch')) continue;
      const files = Array.isArray(attachments) ? attachments.filter(f => f?.name && !f.isInline) : [];
      tracked.set(consult.batch, { id: consult.batch, subject, names: files.length ? namesOf(files) : '' });
    }
    if (st.loaded && !st.sending && JSON.stringify(prior) !== JSON.stringify(tracked.get(id))) update();
  }
  // 발송 성공 기록이 있는 이 카드의 묶음만 잇는다. 제목이 비슷한 다른 카드로 넘어가지 않는다.
  const previousBatch = () => {
    if (st.kind !== 'consult' || !st.key) return null;
    const s = slot();
    const batch = firstConsultBatch(s);
    if (!batch || !(tracked.has(batch.id) || s.sent.some(r => r.batch === batch.id))) return null;
    return batch.subject ? batch : tracked.get(batch.id) || null;
  };
  const continuing = () => el.resume.checked && previousBatch();
  const peopleNow = () => st.composed?.people || [];
  /** 보낼 위원 — 주소가 있고 체크한 위원. */
  const targets = () => peopleNow().filter((p) => p.to.length && !slot().off.includes(p.key));
  const picked = () => {
    const list = peopleNow();
    return list.find((p) => p.key === st.pick) || targets()[0] || list[0] || null;
  };
  const selected = () => eachMode() ? picked() : null;
  const subjectFor = (p, c = st.composed) => consultMailSubject(c, p).trim();
  const peopleSig = (c) => (c?.people || []).map((p) => [p.key, subjectFor(p, c), p.greeting, p.replyBy, p.rate, p.cost?.line, p.count, p.table].join('\u0001')).join('\u0002');
  // 한 통으로 보낼 때도 받는 사람 칸에서 뺀 위원의 기한이 본문에 남지 않게 한다.
  function recipients(c = st.composed) {
    const to = new Set(lowerAll(addrsOf(el.to.value).list));
    return c.people.filter(p => lowerAll(p.to).some(a => to.has(a)));
  }

  let saving = 0;
  function persist() {
    clearTimeout(st.saveTimer);
    st.saveTimer = null;
    saving++;
    return Promise.resolve(storage?.set?.({ [MAIL_KEY]: st.all })).catch(() => {}).finally(() => { saving--; });
  }
  const flush = () => st.saveTimer == null ? undefined : persist();
  // 대기만 취소한다. 이미 Outlook에 요청한 한 통은 결과를 확인한 후 기록한다.
  let sequence = null;
  function stopRemaining() {
    sequence?.abort();
    el.stop.hidden = true;
  }
  el.stop.addEventListener('click', () => {
    stopRemaining();
    setStatus('남은 발송을 중지했습니다. 이미 요청한 메일의 처리 결과를 확인하고 있습니다.', 'busy');
  });
  const save = () => {
    clearTimeout(st.saveTimer);
    st.saveTimer = setTimeout(persist, SAVE_WAIT_MS);
  };
  function removeCard(cardId, saved = false) {
    if (!st.loaded) return loaded.then(() => removeCard(cardId, saved));
    if (!cardId || removed.has(cardId)) return;
    removed.add(cardId);
    delete st.all[cardId];
    // 초안보다 삭제 알림이 먼저 와도 이전 수신자·첨부와 두 번째 누름을 모두 취소한다.
    if (cardId === st.key) update();
    if (!saved) return persist();
  }

  function setStatus(text, cls = '') {
    el.status.className = `gm-write-state${text ? '' : ' hidden'}${cls ? ` ${cls}` : ''}`;
    el.status.textContent = text;
    if (st.authUrl && cls === 'bad') {
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'jump';
      b.dataset.auth = '1';
      b.textContent = 'Outlook 로그인';
      el.status.append(' ', b);
    }
  }

  function disarm() {
    clearTimeout(st.armTimer);
    st.armed = 0;
    el.send.classList.remove('armed');
    el.send.textContent = st.key && eachMode() ? '위원별로 보내기' : '메일 보내기';
    el.send.title = st.key && eachMode() ? '두 번 누르면 체크한 위원마다 한 통씩 Outlook 으로 보냅니다' : '두 번 누르면 Outlook 으로 보냅니다';
  }
  function arm(n, each = false) {
    st.armed = n;
    el.send.classList.add('armed');
    el.send.textContent = each ? `한 번 더 눌러 보내기 · 위원별 ${n}통` : `한 번 더 눌러 보내기 · ${n}명`;
    el.send.title = '한 번 더 누르면 지금 칸의 글과 첨부를 Outlook 으로 보냅니다 — 되돌릴 수 없습니다';
    clearTimeout(st.armTimer);
    st.armTimer = setTimeout(disarm, ARM_MS);
  }

  /** 붙일 모든 첨부 — 고정 첨부(레시피) 뒤에 올린 파일. */
  const attachments = () => [...(tpl()?.files || []).map((f) => ({ name: f.name, size: f.size, fixed: true })), ...st.extras.map((f) => ({ name: f.name, size: f.size, fixed: false }))];
  const webInfo = () => {
    const web = opinionMailFiles(st.extras);
    return web && { ...web, url: el.webUrl.value.trim() };
  };
  function problemsNow(draft = false) {
    const shared = { cc: el.cc.value, files: attachments(), draft };
    const left = [];
    if (eachMode()) {
      const list = targets();
      if (!list.length) left.push('보낼 자문위원');
      // 화면에 보이지 않는 위원도 첫 발송 전에 모두 검사한다.
      const issues = new Map();
      for (const p of list) {
        const { body } = consultMailOpening(consultMailDraftText(st.composed, p));
        for (const issue of mailProblems({ ...shared, to: p.to.join(', '), subject: subjectFor(p), body: consultMailValue(body, p, [p], st.composed.autoDeadline), missing: st.composed.missing })) {
          if (!issues.has(issue)) issues.set(issue, []);
          issues.get(issue).push(p.name);
        }
      }
      for (const [issue, names] of issues) left.push(names.length === list.length ? issue : names.join('·') + ' — ' + issue);
    } else {
      left.push(...mailProblems({ ...shared, to: el.to.value, subject: el.subject.value, body: el.body.value, missing: st.composed?.missing }));
    }
    const url = webInfo()?.url;
    if (url && !opinionWebUrl(url)) left.push('웹 자문의견서 주소에 수신자가 열 수 있는 https:// 주소를 입력하거나 비워 두세요');
    if (fileProblem) left.push(fileProblem);
    const previous = continuing();
    if (st.kind === 'consult' && !left.length && !attachmentIssue && !preparingPdfs && !filesKey()) {
      left.push('메일 첨부를 읽지 못했습니다. 자문 파일을 확인해 주세요.');
    }
    if (previous && !left.length && !attachmentIssue && !preparingPdfs) {
      const last = slot().sent.find(r => r.batch === previous.id);
      const names = tracked.get(previous.id)?.names;
      const different = previous.filesKey ? previous.filesKey !== filesKey()
        : names ? names !== namesOf(shared.files) : Number.isFinite(last?.files) && last.files !== shared.files.length;
      if (different) {
        left.push('이전 발송과 첨부가 다릅니다. 같은 파일을 복원하거나 이어 보내기를 해제해 주세요.');
      }
    }
    if (preparingPdfs) left.push('메일용 PDF를 확인하고 있습니다.');
    if (attachmentIssue) left.push(attachmentIssue);
    return left;
  }

  // 기본 인사는 편집 칸 밖에 그린다. 초안에는 위원 이름을 채우기 전의 원문을 남긴다.
  let groupOpening = '';
  function outgoing(p = null, c = st.composed) {
    const text = consultMailText(c, p, p ? [p] : recipients(c));
    return mailBody(text, p ? p.table : c.table, tpl().bodyType, c.attachmentList, webInfo(), p ? ONE_TABLE_HEADING : undefined);
  }
  function showBody(node, message) {
    if (message.bodyType === 'html') node.innerHTML = message.body;
    else node.textContent = message.body;
  }
  function paintBody(switched = false) {
    const each = eachMode();
    const p = selected();
    const c = st.composed;
    const edits = slot();
    const text = consultMailDraftText(c, p);
    const opening = each ? consultMailOpening(text) : { prefix: '', body: text };
    if (switched || el.subject.readOnly || doc.activeElement !== el.subject) el.subject.value = consultMailSubject(c, p);
    if (switched || doc.activeElement !== el.body) el.body.value = consultMailValue(opening.body, p, p ? [p] : recipients(c), c.autoDeadline);
    groupOpening = opening.prefix;
    const table = each ? p?.table || '' : st.composed?.table || '';
    el.preview.hidden = false;
    el.assignments.hidden = !table && !st.preview;
    el.body.hidden = st.preview;
    el.greeting.hidden = st.preview || !groupOpening || !p;
    el.greeting.textContent = p?.greeting || '';
    el.edited.classList.toggle('hidden', st.preview || (edits?.subject == null && edits?.body == null));
    editor.scope.hidden = !each;
    editor.open.disabled = st.sending || st.savingTemplate;
    editor.state.textContent = each ? p?.name || '' : st.templates[st.kind] ? '내 템플릿' : '기본 템플릿';
    el.preview.textContent = st.preview ? '본문 편집' : '발송 미리보기';
    el.preview.setAttribute('aria-pressed', String(st.preview));
    el.assignments.classList.toggle('preview', st.preview);
    el.assignments.classList.toggle('each', !!p);
    // 위원별이면 누구의 표·메일인지 머리에 적는다(미리보기에서도 선다).
    el.assignLabel.innerHTML = !p ? `자문위원별 ${ONE_TABLE_HEADING} <small>본문에 자동 삽입 · 모든 수신자에게 표시</small>`
      : st.preview ? `${esc(p.name)} 위원에게 가는 메일 <small>${esc(p.to.join(', ') || '메일 주소 없음')}</small>`
        : `${esc(p.name)} 위원 ${ONE_TABLE_HEADING} <small>이 위원에게 가는 메일에만 들어갑니다</small>`;
    el.rendered.setAttribute('aria-label', st.preview ? '발송 미리보기' : ONE_TABLE_HEADING + ' 표');
    if (st.preview) showBody(el.rendered, outgoing(p));
    else el.rendered.innerHTML = table;
  }

  /** 보내는 방식 단추와 위원 줄(위원별로 보낼 때 받는 사람 칸 대신). */
  function paintPeople() {
    const each = eachMode();
    el.mode.hidden = el.modeLabel.hidden = st.kind !== 'consult';
    for (const b of [el.modeOne, el.modeEach]) {
      b.setAttribute('aria-pressed', String((b === el.modeEach) === each));
      b.disabled = st.sending;
    }
    el.to.hidden = each;
    el.people.hidden = !each;
    if (!each) return;
    const s = slot();
    const list = peopleNow();
    const pick = picked();
    const sendable = list.filter((p) => p.to.length);
    const on = targets();
    const off = (p) => !p.to.length || st.sending;
    el.people.innerHTML = !list.length ? '<li class="gm-mail-empty">자문위원 탭에 위원을 넣으면 위원마다 한 통씩 보냅니다</li>'
      : `<li class="gm-mail-people-head"><label><input type="checkbox" data-all${sendable.length && on.length === sendable.length ? ' checked' : ''}${sendable.length && !st.sending ? '' : ' disabled'}> 모두</label><span>${on.length}/${list.length}명</span></li>`
        + list.map((p) => {
          const last = lastSentTo(s, p);
          return `<li class="gm-mail-person${p === pick ? ' picked' : ''}${p.to.length ? '' : ' nomail'}">`
            + `<input type="checkbox" data-key="${esc(p.key)}" aria-label="${esc(p.name)} 위원에게 보내기"${p.to.length && !s.off.includes(p.key) ? ' checked' : ''}${off(p) ? ' disabled' : ''}>`
            + `<button type="button" class="gm-mail-who" data-pick="${esc(p.key)}" aria-pressed="${p === pick}" title="이 위원의 메일과 템플릿을 봅니다">`
            + `<span class="gm-mail-name">${esc(p.name)}</span><span class="gm-mail-to1">${esc(p.to.join(', ') || '메일 주소 없음')}</span></button>`
            + (p.replyBy ? `<span class="gm-mail-count" title="회신 기한 ${esc(p.replyBy)}">회신 ${esc(p.replyBy.slice(5).replace('-', '/'))}</span>` : '')
            + (p.count ? `<span class="gm-mail-count" title="${esc(p.documents.join('\n'))}">${p.count}건</span>` : '')
            + (last ? `<span class="gm-mail-when" title="마지막으로 보낸 때">보냄 ${esc(whenText(last.at))}</span>` : '')
            + '</li>';
        }).join('');
    const all = el.people.querySelector('[data-all]');
    if (all) all.indeterminate = on.length > 0 && on.length < sendable.length;
  }

  function paintState() {
    const t = tpl();
    const s = slot();
    const last = s.sent[0];
    if (el.tab) el.tab.title = ['자문위원에게 보내는 메일', eachMode() ? '위원별로' : '', t?.draft ? '임시 틀' : '', `고정 첨부 ${t?.files.length || 0}`, st.extras.length ? `자문 파일 ${st.extras.length}` : '', last ? `마지막으로 보냄 ${whenText(last.at)}` : ''].filter(Boolean).join(' · ');
    const left = problemsNow();
    const noMail = eachMode() ? peopleNow().filter((p) => !p.to.length).map((p) => p.name) : !s.to.trim() ? st.caseTo.noMail : [];
    const miss = noMail.length ? `메일 주소가 없는 자문위원 ${noMail.length}명: ${noMail.join(' · ')}` : '';
    el.need.textContent = [left.length ? `남은 것: ${left.join(' · ')}` : '', miss].filter(Boolean).join(' — ');
    const list = eachMode() ? targets() : [];
    el.cadence.hidden = !list.length;
    el.cadence.textContent = !list.length ? '' : sequence || list.length > 1
      ? '첫 통은 바로 보내고 이후에는 5분 간격으로 보냅니다. 발송이 끝날 때까지 이 자문 카드와 측면 패널을 열어 두세요.'
      : `발송 대상 1명 · ${list[0].name} 위원 (참조 별도) · 대기 없이 보냅니다.`;
  }

  function attachmentRow(f, index) {
    const web = isOpinionWebFile(f.name);
    const file = web
      ? `<button type="button" class="gm-mail-file" data-opinion="${index}" title="첨부한 통합본의 자문 문항을 새 탭에서 확인합니다">${esc(f.name)}</button>`
      : `<span class="gm-mail-file" title="자문 파일 탭의 '메일 첨부'를 끄면 빠집니다">${esc(f.name)}</span>`;
    return `<li class="gm-mail-extra${f.size > MAIL_FILE_MAX ? ' over' : ''}">${file}<span class="gm-mail-tag">${web ? '웹 작성용' : '자문 파일'}</span><span class="gm-mail-size">${sizeText(f.size)}</span></li>`;
  }

  function paint(switched) {
    const t = tpl();
    if (!t) return;
    // 같은 카드에서 입력 중일 때만 커서를 유지한다. 카드가 바뀌면 포커스가 남아 있어도 이전 값을 모두 바꾼다.
    const setVal = (input, v) => { if ((switched || doc.activeElement !== input) && input.value !== v) input.value = v; };
    const s = slot();
    el.resumeRow.hidden = !previousBatch();
    el.resume.disabled = st.sending;
    el.subject.readOnly = !!continuing();
    el.note.hidden = !t.draft;
    setVal(el.to, s.to || st.caseTo.to.join(', '));
    el.to.placeholder = '자문 건 표의 메일 주소가 들어갑니다 — 메일 목록을 붙여 넣어도 됩니다';
    setVal(el.cc, s.cc ?? ccText(st.kind));
    paintPeople();
    paintBody(switched);
    // 첨부 목록 — 고정 첨부, 그 뒤에 올린 파일(자문 파일 탭의 '메일 첨부'). 올린 파일이 있으면 합을 한 줄 더 보이고, 한도를 넘은 줄·합은 붉게.
    const all = attachments();
    const total = all.reduce((n, f) => n + (f.size || 0), 0);
    el.files.innerHTML = all.length
      ? t.files.map((f) => `<li><span class="gm-mail-file" title="${esc(f.path)}">${esc(f.name)}</span><span class="gm-mail-size">${sizeText(f.size)}</span></li>`).join('')
        + st.extras.map(attachmentRow).join('')
        + (st.extras.length ? `<li class="gm-mail-total${total > MAIL_TOTAL_MAX ? ' over' : ''}">모두 ${all.length}개 · ${sizeText(total)}${total > MAIL_TOTAL_MAX ? ` — ${sizeText(MAIL_TOTAL_MAX)} 까지` : ''}</li>` : '')
      : `<li class="gm-mail-empty">${t.draft ? '고정 파일을 받으면 여기에 붙습니다' : '없음'}</li>`;
    // 위원별로 한 번에 보낸 것은 한 줄 — '위원별 n통 — 이름 · 이름'(보낸 차례).
    el.sent.innerHTML = sentGroups(s.sent).slice(0, SENT_LINES).map((g) => {
      const r = g[0];
      const who = r.batch && (g.length > 1 || r.name) ? `위원별 ${g.length}통 — ${g.map((x) => x.name || (x.to || []).join(', ')).reverse().join(' · ')}` : (r.to || []).join(', ');
      const titles = g.every((x) => x.subject === r.subject) ? esc(r.subject || '')
        : g.map((x) => esc(x.name) + ' · ' + esc(x.subject)).reverse().join('<br>');
      return `<li><span>${esc(whenText(r.at))}</span> ${esc(who)}${r.cc?.length ? ` · 참조 ${r.cc.length}` : ''}`
        + `${r.files ? ` · 첨부 ${r.files}` : ''}<span class="gm-mail-sent-sub">${titles}</span></li>`;
    }).join('');
    el.web.hidden = !webInfo();
    const copies = sources?.flatMap(f => f.mailPdfs || []) || [];
    el.pdfs.hidden = !saveMailPdfs || (!copies.length && (total <= MAIL_TOTAL_MAX || !sources?.some(f => /\.(zip|pdf)$/i.test(f.name))));
    el.pdfReset.hidden = !copies.length;
    el.pdfPick.disabled = el.pdfReset.disabled = st.sending || preparingPdfs;
    el.pdfNote.textContent = preparingPdfs ? '메일용 PDF 확인 중…' : fileProblem ? fileProblem
      : copies.length ? '경량 PDF ' + copies.length + '개를 메일에만 적용했습니다. '
        : '보고서와 파일명이 같은 경량 PDF를 선택하세요. ZIP 안의 PDF도 적용되며 공문 원본은 유지됩니다. ';
    el.draft.disabled = el.send.disabled = preparingPdfs || st.sending || !actions || !editor.panel.hidden || !!fileProblem || !!attachmentIssue;
    el.draft.title = eachMode() ? '발송하지 않고 체크한 위원마다 한 통씩 Outlook 임시보관함에 새 초안을 저장합니다.'
      : '발송하지 않고 Outlook 임시보관함에 새 초안을 저장합니다. 받는 사람은 비워도 됩니다.';
    if (!st.armed) disarm();
    el.complete.disabled = st.sending || !editor.panel.hidden || st.kind !== 'consult' || !registerConsultMail;
    paintState();
  }

  // 메일 본문을 고칠 때마다 큰 ZIP을 다시 풀지 않는다. 준비 도중 선택이 바뀌면 이전 결과를 버린다.
  let sources = null;
  let preparingPdfs = false;
  let fileProblem = '';
  let attachmentIssue = '';
  // 수신자나 본문을 편집할 때마다 대용량 파일을 다시 읽지 않는다.
  let keyedFiles, cachedKey;
  function filesKey() {
    if (keyedFiles !== st.extras) {
      try { cachedKey = mailAttachmentKey(tpl().files, st.extras); }
      catch { cachedKey = ''; }
      keyedFiles = st.extras;
    }
    return cachedKey;
  }
  function updateFiles(cur) {
    const files = (Array.isArray(cur.extras) ? cur.extras : []).filter((f) => f?.name && f.dataUrl);
    const sameOriginals = sources?.length === files.length && files.every((f, i) =>
      f.name === sources[i].name && f.type === sources[i].type && f.size === sources[i].size && f.dataUrl === sources[i].dataUrl);
    if (sameOriginals && files.every((f, i) => f.mailPdfs === sources[i].mailPdfs)) return;
    disarm();
    preparingPdfs = false;
    sources = files;
    keyedFiles = null;
    st.extras = [];
    fileProblem = '';
    if (!sameOriginals) el.webUrl.value = ''; // PDF 사본만 바뀌면 웹 안내 주소는 유지한다.
    const prepared = separateMailWebFiles(files, cur.ctx?.consult);
    if (Array.isArray(prepared)) {
      st.extras = prepared;
      return;
    }
    const compact = files.some(f => f.mailPdfs?.length);
    fileProblem = compact ? '경량 PDF를 메일 첨부에 적용하고 있습니다…' : '메일에 따로 첨부할 웹 파일을 준비하고 있습니다…';
    const finish = (result, error) => {
      if (sources !== files) return;
      st.extras = result;
      fileProblem = error ? (compact ? '경량 PDF를 적용하지 못했습니다. ' : '웹 파일을 분리하지 못했습니다. ') + messageOf(error) : '';
      update();
    };
    prepared.then((result) => finish(result), (error) => finish([], error));
  }

  let syncedTemplates;
  /** 갈래·카드·초안·과제가 바뀌었다 — 틀이 있는 갈래면 다시 채운다(탭을 세우고 숨기는 것은 gongmunpanel.js). */
  function update() {
    // 이미 확인하고 발송 중인 메일은 끝까지 같은 틀을 쓴다. 편집기의 미저장 원문은 loadTemplate을 부르지 않아 보존된다.
    if (syncedTemplates !== undefined && !st.sending && !st.savingTemplate) {
      st.templates = syncedTemplates;
      syncedTemplates = undefined;
    }
    const cur = current() || {};
    const t = mailOf(cur.kind);
    const key = keyOf(cur);
    const switched = cur.kind !== st.kind || key !== st.key;
    if (switched) {
      stopRemaining();
      editor.panel.hidden = true;
      editor.compose.hidden = false;
      st.kind = cur.kind || '';
      st.key = key;
      el.resume.checked = true;
      el.resumeRow.hidden = true;
      sources = null;
      keyedFiles = null;
      preparingPdfs = false;
      fileProblem = '';
      st.extras = [];
      st.composed = null;
      st.pick = '';
      st.caseTo = { to: [], noMail: [] };
      el.webUrl.value = '';
      el.body.scrollTop = el.rendered.scrollTop = 0;
      st.preview = false;
      st.authUrl = '';
      disarm();
      setStatus('');
      if (!key) {
        el.to.value = el.cc.value = el.subject.value = el.body.value = '';
        el.sent.textContent = el.files.textContent = el.need.textContent = el.rendered.textContent = el.people.textContent = '';
        el.complete.disabled = el.draft.disabled = el.send.disabled = true;
      }
    }
    if (!t || !st.loaded || !key) return;
    attachmentIssue = cur.attachmentIssue || '';
    if (attachmentIssue) disarm();
    updateFiles(cur);
    const composed = composeMail(st.kind, cur.draft || {}, { ...cur.ctx, template: st.templates[st.kind], edits: slot(), extras: st.extras });
    const previousBatchInfo = continuing();
    if (previousBatchInfo) {
      // 달라질 수 있는 공통 템플릿 대신 발송 당시의 제목 원문만 쓴다. 본문과 위원별 치환은 현재 값을 따른다.
      composed.subject = previousBatchInfo.subject;
      composed.subjectSource = previousBatchInfo.source ?? previousBatchInfo.subject;
      composed.autoType = previousBatchInfo.autoType;
    }
    if (st.armed && (st.composed?.subject !== composed.subject || st.composed?.bodySource !== composed.bodySource || st.composed?.cost?.line !== composed.cost?.line
      || st.composed?.table !== composed.table || st.composed?.attachmentList !== composed.attachmentList || peopleSig(st.composed) !== peopleSig(composed))) disarm();
    const previous = selected();
    const tableChanged = !!st.composed?.table !== !!composed.table;
    st.composed = composed;
    // 미배정 위원도 기존처럼 받는 사람 명단에 둔다. 공문 표에는 배정된 건만 있다.
    st.caseTo = caseRecipients(cur.ctx?.consult?.experts ? { cases: cur.ctx.consult.experts } : cur.draft);
    paint(switched || previous?.key !== selected()?.key || tableChanged);
    if (!editor.panel.hidden && !editor.result.hidden) previewTemplate(cur);
  }

  // 템플릿을 보는 동안에는 편집 중인 원문을 update()로 덮어쓰지 않는다.
  let target = editor.body;
  const templateBody = (body) => st.kind === 'consult' ? consultMailTemplateBody(body) : body;
  function templateStatus(text = '', bad = false) {
    editor.status.hidden = !text;
    editor.status.textContent = text;
    editor.status.classList.toggle('bad', bad);
  }
  function templateView(preview) {
    editor.fields.hidden = preview;
    editor.result.hidden = !preview;
    editor.preview.setAttribute('aria-pressed', String(preview));
    editor.preview.textContent = preview ? '템플릿 편집' : '미리보기';
  }
  function loadTemplate(t) {
    templateView(false);
    editor.subject.value = t.subject;
    editor.body.value = templateBody(t.body);
    editor.body.scrollTop = 0;
    target = editor.body;
    target.setSelectionRange(0, 0);
    templateStatus();
  }
  function readTemplate() {
    const value = { subject: editor.subject.value, body: templateBody(editor.body.value) };
    const issue = mailTemplateProblem(st.kind, value);
    if (!issue) return value;
    templateView(false);
    templateStatus(issue.message, true);
    editor[issue.field].focus();
    return null;
  }
  function previewTemplate(cur) {
    const template = readTemplate();
    if (!template || cur?.kind !== st.kind) return;
    const c = composeMail(st.kind, cur.draft || {}, { ...cur.ctx, template, edits: null, extras: st.extras });
    editor.resultNote.textContent = c.missing.length ? '아직 입력하지 않은 항목 · ' + c.missing.join(', ') : '현재 자문 내역으로 채운 예시입니다.';
    editor.resultSubject.textContent = subjectFor(selected(), c);
    showBody(editor.resultBody, outgoing(selected(), c));
    templateView(true);
  }
  function closeTemplate() {
    editor.panel.hidden = true;
    editor.compose.hidden = false;
    update();
    editor.open.focus();
  }
  editor.open.addEventListener('click', () => {
    if (!st.loaded || !tpl() || st.sending || st.savingTemplate) return;
    disarm();
    st.preview = false;
    editor.compose.hidden = true;
    editor.panel.hidden = false;
    el.complete.disabled = el.draft.disabled = el.send.disabled = true;
    loadTemplate(st.templates[st.kind] || tpl());
    const p = selected();
    const s = slot();
    editor.help.textContent = '모든 위원이 이 템플릿을 함께 사용합니다. '
      + (p ? '‘' + MAIL_GREETING + '’ 자리에 ‘' + p.greeting + '’처럼 각 위원의 호칭이 들어갑니다.' : '위원별 발송은 이름과 직급을, 한 통 발송은 단체 인사를 사용합니다.')
      + (s.subject != null || s.body != null ? ' 저장하면 이 카드에 즉시 적용됩니다. 직접 고친 글은 이전 문구에서 다시 볼 수 있습니다.' : '');
    const oldKeys = [BEFORE_APPLY, OLD_GROUP, OLD_COMMON];
    if (p?.to.length) oldKeys.push('consult:to:' + lowerAll(p.to).sort().join(','));
    const old = oldKeys.flatMap((key) => [st.templates[key], s.scoped[key]]).filter((v) => v?.subject || v?.body);
    editor.previous.open = false;
    editor.previous.hidden = !old.length;
    editor.previousText.value = old.map((v) => [v.subject, v.body].filter(Boolean).join('\n\n')).join('\n\n────\n\n');
    const keys = mailTemplateKeys(st.kind);
    const options = VAR_GROUPS[st.kind].flatMap((g) => g.vars);
    options.unshift([MAIL_NAME_TOKEN, '자문위원 탭의 성명'], [MAIL_TITLE_TOKEN, '직급에서 님을 뺀 값입니다. 직급이 없으면 위원으로 표시합니다.']);
    options.push([MAIL_TABLE_TOKEN, '위원별 발송은 해당 위원에게 배정한 문건만, 한 통 발송은 모든 위원의 배정표를 표시합니다.']);
    options.push([MAIL_FILES_TOKEN, '실제 메일 첨부파일을 용도별로 정리한 목록']);
    options.push([MAIL_SUBMISSION_TOKEN, '통합 HTML 첨부 여부에 따른 작성 및 회신 방법']);
    options.push([MAIL_RATE_TOKEN, '위원별 발송에는 해당 위원의 배정 건수와 합계를 표시합니다. 한 통 발송에는 방식과 단가가 같을 때 공통 단가만 표시합니다.']);
    options.push([MAIL_REPLY_BY_TOKEN, '자문위원 탭에서 정한 회신 기한입니다. 여러 위원에게 한 통으로 보내면 이름과 날짜를 함께 표시합니다.']);
    editor.vars.innerHTML = options
      .filter(([tok]) => tok !== '{자문주제목록}' && keys.includes(tok.slice(1, -1)))
      .map(([tok, desc]) => '<button type="button" class="gm-var" title="' + esc(desc) + '">' + esc(tok) + '</button>').join('');
    editor.subject.focus();
  });
  for (const field of [editor.subject, editor.body]) {
    field.addEventListener('focus', () => { target = field; });
    field.addEventListener('input', () => templateStatus());
  }
  editor.vars.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    const token = button.textContent;
    const block = token === MAIL_TABLE_TOKEN || token === MAIL_FILES_TOKEN || token === MAIL_REPLY_BY_TOKEN;
    if (block) target = editor.body;
    if (block && target.value.includes(token)) {
      const at = target.value.indexOf(token);
      target.setSelectionRange(at, at + token.length);
      target.focus();
      const label = token === MAIL_TABLE_TOKEN ? '검토요청 문건 표를' : token === MAIL_REPLY_BY_TOKEN ? '회신 기한을' : '첨부파일 목록을';
      templateStatus('이미 넣은 ' + label + ' 선택했습니다. 잘라내어 원하는 위치로 옮길 수 있습니다.');
      return;
    }
    const start = target.selectionStart;
    const end = target.selectionEnd;
    const before = token === MAIL_TABLE_TOKEN && start && target.value[start - 1] !== '\n' ? '\n' : '';
    const after = token === MAIL_TABLE_TOKEN && end < target.value.length && target.value[end] !== '\n' ? '\n' : '';
    target.setRangeText(before + token + after, start, end, 'end');
    target.focus();
    templateStatus();
  });
  editor.preview.addEventListener('click', () => {
    if (editor.result.hidden) previewTemplate(current());
    else templateView(false);
  });
  editor.reset.addEventListener('click', () => {
    loadTemplate(tpl());
    templateStatus('기본값을 불러왔습니다. ‘저장하고 적용’을 누르면 반영됩니다.');
  });
  editor.cancel.addEventListener('click', closeTemplate);
  editor.save.addEventListener('click', async () => {
    if (st.savingTemplate || editor.panel.hidden) return;
    const value = readTemplate();
    if (!value) return;
    const key = st.kind;
    const card = st.key;
    const before = slot();
    const applied = withTemplate(before);
    const next = { ...st.templates };
    // 사용자가 새 기본값에서 기한만 직접 뺀 경우에는 다음에 열어도 되살리지 않는다.
    if (key === 'consult' && oldConsultBody(value.body)) value.omitReplyBy = true;
    if (value.subject === tpl().subject && value.body === templateBody(tpl().body)) delete next[key];
    else next[key] = value;
    const controls = editor.panel.querySelectorAll('input, textarea, button');
    st.savingTemplate = true;
    for (const item of controls) item.disabled = true;
    const pendingSave = st.saveTimer != null;
    clearTimeout(st.saveTimer);
    st.saveTimer = null;
    try {
      // 템플릿과 현재 카드의 이전 글을 함께 기록한다. 실패하면 쓰던 글을 그대로 둔다.
      await storage.set({ [MAIL_TEMPLATES_KEY]: next, [MAIL_KEY]: { ...st.all, [card]: applied } });
      st.templates = next;
      if (st.all[card] === before) st.all[card] = applied;
    } catch (err) {
      if (pendingSave) save();
      templateStatus('템플릿을 저장하지 못했습니다. ' + messageOf(err), true);
      return;
    } finally {
      st.savingTemplate = editor.open.disabled = false;
      for (const item of controls) item.disabled = false;
    }
    if (key !== st.kind || card !== st.key || editor.panel.hidden) { update(); return; }
    closeTemplate();
    el.body.scrollTop = el.rendered.scrollTop = 0;
    editor.state.textContent = eachMode() ? '공통 템플릿 적용됨 · ' + peopleNow().length + '명' : '공통 템플릿 적용됨';
  });

  function showDraft(res, files) {
    setStatus(`Outlook 임시보관함에 저장했습니다${files ? ` · 첨부 ${files}개` : ''}`, 'ok');
    if (!/^https:\/\/outlook\.(?:office365|office|live)\.com\//i.test(res.webLink || '')) return;
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'jump';
    button.textContent = '초안 열기';
    button.addEventListener('click', () => openTab(res.webLink));
    el.status.append(' ', button);
  }

  function beginMailAction() {
    disarm();
    st.sending = true;
    st.authUrl = '';
    el.resume.disabled = editor.open.disabled = el.complete.disabled = el.draft.disabled = el.send.disabled = true;
  }

  // 확인한 카드와 작성 칸을 고정한다. 첨부 준비·Outlook 연결 중에도 삭제 또는 중지가 가능하다.
  function mailGuard(cur, s, signal) {
    const key = keyOf(cur);
    const files = st.extras;
    const active = () => !!key && st.key === key && st.all[key] === s && keyOf(current()) === key;
    const check = () => {
      if (!active() || signal?.aborted) throw new Error('자문 카드가 바뀌었거나 발송이 중지되어 메일을 요청하지 않았습니다.');
      if (files !== st.extras || current()?.attachmentIssue) throw new Error('자문 첨부가 바뀌었습니다. 파일을 다시 확인해 주세요.');
    };
    const beforeOutlook = async () => {
      check();
      if (cur.kind === 'consult' && checkConsultCard) await checkConsultCard(key);
      check();
    };
    return { active, check, beforeOutlook };
  }

  // Outlook에서 보낸 메일을 확인할 때는 본문·참조·첨부의 발송 전 검사나 발송 실행기를 거치지 않는다.
  async function complete() {
    const cur = current();
    if (!st.loaded || !st.key || st.key !== keyOf(cur) || st.kind !== 'consult' || st.sending || !editor.panel.hidden || !registerConsultMail) return;
    disarm();
    st.authUrl = '';
    if (eachMode()) return completeEach(cur);
    const { list: to, bad } = addrsOf(el.to.value);
    const subject = subjectFor(null);
    if (!to.length || bad.length) {
      setStatus('보낸 메일의 받는 사람 주소를 확인해 주세요.', 'bad');
      el.to.focus();
      return;
    }
    if (!subject || leftMarks(mailTemplateKeys(st.kind), subject).length) {
      setStatus('보낸 메일의 제목을 입력해 주세요.', 'bad');
      el.subject.focus();
      return;
    }
    const s = slot();
    const assignments = consultMailAssignments(to, cur.draft?.cases, cur.ctx?.consult);
    const group = cur.cardId ? batchFor(s) : null;
    beginMailAction();
    setStatus('Outlook 보낸 편지함에서 메일을 찾고 있습니다…', 'busy');
    let result;
    try {
      result = await registerConsultMail({ fromSent: true, subject, to, assignments, ...(group && { batch: group.id }) });
      if (result?.ok && group && st.all[st.key] === s) {
        s.batch = group;
        el.resume.checked = true;
        save();
      }
    } catch (error) {
      result = { ok: false, error };
    } finally {
      st.sending = false;
      update();
    }
    if (st.all[st.key] !== s) return;
    st.authUrl = result?.error?.kind === 'auth' ? result.error.authUrl : '';
    setStatus(trackingNote(result), result?.ok ? 'ok' : result?.pending && result.error?.kind !== 'ambiguous' ? '' : 'bad');
  }

  /** 수신자 이름·직급과 배정 문건을 채우기 전의 제목을 남긴다. 실패한 시도는 마지막 발송을 덮지 않는다. */
  function batchFor(s) {
    const previous = continuing();
    if (previous) return previous;
    const subject = st.composed.subject.trim();
    // 제목·첨부를 직접 고쳐도 같은 카드에서 보낸 메일은 같이 추적한다.
    const id = firstConsultBatch(s)?.id || 'b' + crypto.randomUUID();
    return { id, subject, source: st.composed.subjectSource, autoType: !!st.composed.autoType };
  }

  // Outlook에서 위원마다 따로 보냈으면(임시저장한 초안을 보냈을 때 등) 체크한 위원마다 보낸 편지함을 찾아 회신 추적만 등록한다.
  async function completeEach(cur) {
    const list = targets().map((p) => ({ p, subject: subjectFor(p) }));
    if (!list.length) {
      setStatus('Outlook에서 보낸 위원을 체크해 주세요.', 'bad');
      el.people.querySelector('input:not([disabled])')?.focus();
      return;
    }
    const invalid = list.find(({ subject }) => !subject || leftMarks(mailTemplateKeys(st.kind), subject).length);
    if (invalid) {
      st.pick = invalid.p.key;
      paintPeople();
      paintBody(true);
      setStatus(invalid.p.name + ' 위원에게 보낸 메일의 제목을 입력해 주세요.', 'bad');
      el.subject.focus();
      return;
    }
    const s = slot();
    const group = batchFor(s);
    const batch = group.id;
    beginMailAction();
    paintPeople();
    const results = [];
    try {
      for (const [i, { p, subject }] of list.entries()) {
        if (st.all[st.key] !== s) break;
        setStatus(`Outlook 보낸 편지함에서 위원별 메일을 찾고 있습니다… ${i + 1}/${list.length} · ${p.name}`, 'busy');
        try {
          results.push(await registerConsultMail({ fromSent: true, subject, to: p.to, assignments: consultMailAssignments(p.to, cur.draft?.cases, cur.ctx?.consult), batch }));
        } catch (error) {
          results.push({ ok: false, error });
        }
      }
      if (st.all[st.key] === s && results.some(r => r?.ok)) {
        s.batch = group;
        el.resume.checked = true;
        save();
      }
    } finally {
      st.sending = false;
      update();
    }
    if (st.all[st.key] !== s) return;
    const auth = results.find((r) => r?.error?.kind === 'auth');
    st.authUrl = auth ? auth.error.authUrl || '' : '';
    const ok = results.filter((r) => r?.ok).length;
    if (ok === list.length) { setStatus(trackingSummary(results), 'ok'); return; }
    const missed = list.filter((_, i) => !results[i]?.ok).map(({ p }) => p.name);
    setStatus(`${ok ? `회신 추적 ${ok}/${list.length}건 등록 — ` : ''}${missed.join(' · ')}: ${trackingNote(results.find((r) => !r?.ok))}`, 'bad');
  }

  // 다음 통을 기다리는 동안에도 이미 보낸 메일은 추적한다. 등록 실패로 발송을 반복하지 않는다.
  async function trackSent(d, batch) {
    try {
      d.tracking = await registerConsultMail({ subject: d.input.subject, to: d.p.to, sentAt: d.sentAt, assignments: d.assignments, batch, ...(d.res.messageId ? { messageId: d.res.messageId } : {}) });
    } catch { /* 발송 성공은 그대로 둔다. */ }
  }

  // 위원별로 보내기·임시저장 — 보낸 위원은 바로 체크를 풀고, 하나가 실패하면 거기서 멈춘다.
  async function goEach(action, cur, t) {
    const draft = action === 'gongmun.maildraft';
    const left = problemsNow(draft);
    if (left.length) {
      disarm();
      setStatus(`${draft ? '임시저장할 수 없습니다' : '보내지 못합니다'} — ${left.join(' · ')}`, 'bad');
      const empty = [el.subject, el.body].find((x) => !x.value.trim());
      if (empty === el.body && st.preview) { st.preview = false; paintBody(); }
      (empty || el.people.querySelector('input:not([disabled])') || el.subject).focus();
      return;
    }
    const list = targets();
    if (!draft && !st.armed) { arm(list.length, true); return; }
    beginMailAction();
    paintPeople();
    const extras = [...st.extras];
    const cc = addrsOf(el.cc.value).list;
    const title = `${KINDS[st.kind]?.label || ''} 요청 메일${draft ? ' 임시저장' : ''}`;
    const s = slot();
    const group = draft ? null : { ...batchFor(s), filesKey: filesKey() };
    const batch = group?.id;
    // 두 번째로 눌러 확인한 글·수신자·첨부·배정으로만 보낸다.
    const jobs = list.map((p) => ({
      p,
      input: { purpose: st.kind, to: p.to, cc, subject: subjectFor(p), ...outgoing(p), files: t.files.map((f) => f.name), ...(extras.length ? { extras: extras.map((f) => f.name) } : {}) },
      assignments: !draft && registerConsultMail ? consultMailAssignments(p.to, cur.draft?.cases, cur.ctx?.consult) : null,
    }));
    const done = [];
    let failed = null;
    const controller = !draft && jobs.length > 1 ? new AbortController() : null;
    const { active, check, beforeOutlook } = mailGuard(cur, s, controller?.signal);
    sequence = controller;
    if (controller) doc.defaultView?.addEventListener('pagehide', stopRemaining);
    const stopped = () => controller?.signal.aborted || !active();
    try {
      const presetValue = await preset(action);
      for (const [i, job] of jobs.entries()) {
        if (stopped()) break;
        const next = controller && jobs[i + 1];
        el.stop.hidden = !next;
        if (active()) setStatus(`${draft ? 'Outlook에 임시저장 중' : '보내는 중'}… ${i + 1}/${jobs.length} · ${job.p.name}${extras.length ? ` (올린 파일 ${extras.length}개를 붙입니다 — 큰 파일은 조금 걸립니다)` : ''}`, 'busy');
        try {
          const { subject } = job.input;
          const { record } = actions.build(action, { input: job.input, preset: presetValue });
          check();
          const sentAt = now();
          const res = await actions.run(record, { confirmed: record.hash, extras, beforeOutlook, text: `${title} · ${subject} → ${job.p.to.join(', ')}${extras.length ? ` · 올린 파일 ${extras.length}개` : ''}` });
          if (draft ? !(res?.ok && res.draftId) : res?.ok !== true) {
            throw new Error(draft ? '초안 저장 여부를 확인할 수 없습니다. Outlook 임시보관함을 확인해 주세요.' : '발송 여부를 확인할 수 없습니다. 다시 보내기 전에 Outlook 보낸 편지함을 확인해 주세요.');
          }
          const files = Array.isArray(res?.attachments) ? res.attachments.length : job.input.files.length + extras.length;
          const sent = { ...job, sentAt, files, res, tracking: null };
          done.push(sent);
          if (draft) continue;
          s.batch = group;
          if (active()) el.resume.checked = true;
          s.sent = [{ at: now(), to: job.p.to, cc, subject, files, name: job.p.name, batch }, ...s.sent].slice(0, SENT_MAX);
          if (!s.off.includes(job.p.key)) s.off = [...s.off, job.p.key];
          const saved = persist();
          const tracking = registerConsultMail && trackSent(sent, batch);
          if (active()) paint(true);
          if (next && !stopped()) {
            const due = new Date(now() + EACH_GAP_MS).toTimeString().slice(0, 8);
            setStatus(`${done.length}/${jobs.length}통 발송 완료 · 다음 발송 예정 ${due} · ${next.p.name} 위원`, 'busy');
            await Promise.all([saved, tracking, waitForNext(EACH_GAP_MS, controller.signal)]);
          } else {
            if (active() && tracking) setStatus(`보냈습니다 — 위원별 ${done.length}통 · 회신 추적 등록 중…`, 'busy');
            await Promise.all([saved, tracking]);
          }
        } catch (err) {
          failed = { p: job.p, err };
          break;
        }
      }
    } catch (err) {
      failed = { p: null, err };
    } finally {
      if (controller) doc.defaultView?.removeEventListener('pagehide', stopRemaining);
      sequence = null;
      el.stop.hidden = true;
      st.sending = false;
      update();
    }
    if (!active()) return;
    const remaining = jobs.length - done.length - (failed?.p ? 1 : 0);
    const failText = failed ? `${failed.p ? `${failed.p.name} 위원 — ` : ''}${messageOf(failed.err)}${remaining > 0 ? ` · 남은 ${remaining}명은 ${draft ? '저장하지' : '보내지'} 않았습니다` : ''}` : '';
    st.authUrl = failed?.err?.kind === 'auth' && failed.err.authUrl ? failed.err.authUrl : '';
    if (!done.length) { setStatus(failText, 'bad'); return; }
    if (draft) {
      if (done.length === 1 && !failed) { showDraft(done[0].res, done[0].files); return; }
      setStatus(`Outlook 임시보관함에 위원별 ${done.length}통 저장했습니다${failText ? ` — ${failText}` : ''}`, failed ? 'bad' : 'ok');
      return;
    }
    const files = done[0].files;
    const sent = `보냈습니다 — 위원별 ${done.length}통(${done.map((d) => d.p.name).join(' · ')})${cc.length ? ` · 참조 ${cc.length}` : ''}${files ? ` · 첨부 ${files}` : ''}`;
    const track = registerConsultMail ? trackingSummary(done.map((d) => d.tracking)) : '메일 탭에서 회신 추적을 등록할 수 있습니다.';
    const stoppedText = !failed && remaining ? ` · 남은 ${remaining}명 발송을 중지했습니다.` : '';
    setStatus(`${sent}${stoppedText} · ${track}${failText ? ` — ${failText}` : ''}`, failed ? 'bad' : 'ok');
  }

  async function go(action) {
    const cur = current();
    if (!st.loaded || !st.key || st.key !== keyOf(cur) || st.sending || !editor.panel.hidden) return;
    const t = tpl();
    if (!t || !actions) return;
    if (cur.attachmentIssue) {
      disarm();
      setStatus(cur.attachmentIssue, 'bad');
      return;
    }
    if (eachMode()) return goEach(action, cur, t);
    const draft = action === 'gongmun.maildraft';
    const left = problemsNow(draft);
    if (left.length) {
      disarm();
      setStatus(`${draft ? '임시저장할 수 없습니다' : '보내지 못합니다'} — ${left.join(' · ')}`, 'bad');
      const empty = (draft ? [el.subject, el.body] : [el.to, el.subject, el.body]).find((x) => !x.value.trim());
      if (empty === el.body && st.preview) { st.preview = false; paintBody(); }
      (empty || el.to).focus();
      return;
    }
    const to = addrsOf(el.to.value).list;
    const cc = addrsOf(el.cc.value).list;
    if (!draft && !st.armed) { arm(to.length + cc.length); return; }
    beginMailAction();
    // 누른 순간의 올린 파일을 잡아 둔다 — 보내는 동안 자문 파일 탭에서 바꿔도 기록의 이름과 건네는 바이트가 어긋나지 않게.
    const extras = [...st.extras];
    const progress = draft ? 'Outlook에 임시저장 중…' : '보내는 중…';
    setStatus(extras.length ? `${progress} (올린 파일 ${extras.length}개를 붙입니다 — 큰 파일은 조금 걸립니다)` : progress, 'busy');
    const subject = subjectFor(null);
    const title = `${KINDS[st.kind]?.label || ''} 요청 메일${draft ? ' 임시저장' : ''}`;
    const s = slot();
    // 보낸 기록은 시작한 카드에만 남기고, 다른 카드에는 완료·오류나 초안 링크를 띄우지 않는다.
    const group = !draft && cur.kind === 'consult' && cur.cardId ? { ...batchFor(s), filesKey: filesKey() } : null;
    const { active, check, beforeOutlook } = mailGuard(cur, s);
    try {
      const input = { purpose: st.kind, to, cc, subject, ...outgoing(), files: t.files.map((f) => f.name), ...(extras.length ? { extras: extras.map((f) => f.name) } : {}) };
      // 다른 카드로 옮기거나 배정을 고쳐도 보낸 순간의 주소와 담당 건으로 등록한다.
      const assignments = !draft && input.purpose === 'consult' && registerConsultMail
        ? consultMailAssignments(to, cur.draft?.cases, cur.ctx?.consult) : null;
      const { record } = actions.build(action, { input, preset: await preset(action) });
      check();
      const sentAt = now();
      const res = await actions.run(record, { confirmed: record.hash, extras, beforeOutlook, text: `${title} · ${subject}${to.length ? ` → ${to.join(', ')}` : ''}${extras.length ? ` · 올린 파일 ${extras.length}개` : ''}` });
      const files = Array.isArray(res?.attachments) ? res.attachments.length : input.files.length + extras.length;
      if (draft) {
        if (!res?.ok || !res.draftId) throw new Error('초안 저장 여부를 확인할 수 없습니다. Outlook 임시보관함을 확인해 주세요.');
        if (active()) showDraft(res, files);
        return;
      }
      if (res?.ok !== true) throw new Error('발송 여부를 확인할 수 없습니다. 다시 보내기 전에 Outlook 보낸 편지함을 확인해 주세요.');
      if (group) {
        s.batch = group;
        if (active()) el.resume.checked = true;
      }
      s.sent = [{ at: now(), to, cc, subject, files, ...(group && { batch: group.id }) }, ...s.sent].slice(0, SENT_MAX);
      save();
      const sent = `보냈습니다 — ${to.join(', ')}${cc.length ? ` · 참조 ${cc.length}` : ''}${files ? ` · 첨부 ${files}` : ''}`;
      if (!assignments) {
        if (active()) setStatus(`${sent} · 메일 탭에서 회신 추적을 등록할 수 있습니다.`, 'ok');
        return;
      }
      if (active()) setStatus(`${sent} · 회신 추적 등록 중…`, 'busy');
      let tracking;
      try {
        tracking = await registerConsultMail({ subject, to, sentAt, assignments, ...(group && { batch: group.id }), ...(res.messageId ? { messageId: res.messageId } : {}) });
      } catch { /* 발송 성공은 그대로 둔다. 등록 오류로 재발송하지 않는다. */ }
      if (active()) setStatus(`${sent} · ${trackingNote(tracking)}`, 'ok');
    } catch (err) {
      if (!active()) return;
      st.authUrl = err?.kind === 'auth' && err.authUrl ? err.authUrl : '';
      setStatus(messageOf(err), 'bad');
    } finally {
      st.sending = false;
      update();
    }
  }

  // 칸을 고치면 그 카드에 남긴다 — 제목·본문은 고친 순간부터 틀을 따르지 않는다.
  el.pdfPick.addEventListener('click', () => {
    if (st.sending || preparingPdfs) return;
    disarm();
    el.pdfInput.click();
  });
  el.pdfInput.addEventListener('change', async () => {
    const files = Array.from(el.pdfInput.files);
    el.pdfInput.value = '';
    if (!files.length || !saveMailPdfs || st.sending || preparingPdfs || !sources) return;
    const original = sources;
    disarm();
    preparingPdfs = true;
    paint();
    try {
      const changes = await prepareMailPdfs(original, files);
      if (sources !== original) return;
      // 사본을 하나씩 골라도 이미 적용한 다른 보고서는 유지한다.
      for (const file of original) {
        const items = changes.get(file.name);
        if (!items || !file.mailPdfs) continue;
        changes.set(file.name, [...file.mailPdfs.filter(old => !items.some(item => item.path === old.path)), ...items]);
      }
      saveMailPdfs(changes);
      setStatus('');
    } catch (err) {
      if (sources === original) setStatus(messageOf(err), 'bad');
    } finally {
      if (sources === original) { preparingPdfs = false; update(); }
    }
  });
  el.pdfReset.addEventListener('click', () => {
    if (!saveMailPdfs || !sources || st.sending || preparingPdfs) return;
    disarm();
    saveMailPdfs(new Map(sources.filter(f => f.mailPdfs?.length).map(f => [f.name, []])));
    setStatus('');
    update();
  });
  el.files.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-opinion]');
    if (!button) return;
    const file = st.extras[Number(button.dataset.opinion)];
    if (!file || !isOpinionWebFile(file.name)) return;
    disarm();
    try { await openOpinionAttachment(file); }
    catch (error) { if (st.extras.includes(file)) setStatus(messageOf(error), 'bad'); }
  });
  el.webUrl.addEventListener('input', () => { disarm(); paintBody(); paintState(); });
  el.resume.addEventListener('change', () => {
    disarm();
    setStatus('');
    el.resume.focus({ preventScroll: true });
    update();
  });
  // 보내는 방식 — 카드마다 남긴다.
  el.mode.addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    if (!b || st.sending || !st.key || st.kind !== 'consult') return;
    const each = b === el.modeEach;
    if (eachMode() === each) return;
    // 미리보기에서 돌아온 뒤에도 편집 칸에 초점이 남아 본문 갱신을 건너뛰지 않도록 한다.
    b.focus({ preventScroll: true });
    slot().split = each;
    disarm();
    setStatus('');
    save();
    update();
  });
  // 위원 줄 — 체크는 보낼 위원(모두 단추는 주소가 있는 위원 모두), 이름은 표·발송 미리보기를 그 위원으로.
  const refocus = (attr, value) => [...el.people.querySelectorAll(`[${attr}]`)].find((x) => x.getAttribute(attr) === value)?.focus();
  el.people.addEventListener('change', (e) => {
    const box = e.target;
    if (box?.type !== 'checkbox' || st.sending) return;
    const s = slot();
    if (box.hasAttribute('data-all')) {
      const keys = peopleNow().filter((p) => p.to.length).map((p) => p.key);
      s.off = box.checked ? s.off.filter((k) => !keys.includes(k)) : [...new Set([...s.off, ...keys])];
    } else {
      const key = box.dataset.key;
      s.off = box.checked ? s.off.filter((k) => k !== key) : [...new Set([...s.off, key])];
    }
    disarm();
    save();
    paintPeople();
    paintBody(true);
    paintState();
    if (box.hasAttribute('data-all')) refocus('data-all', '');
    else refocus('data-key', box.dataset.key);
  });
  el.people.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-pick]');
    if (!b) return;
    st.pick = b.dataset.pick;
    paintPeople();
    paintBody(true);
    el.rendered.scrollTop = 0;
    refocus('data-pick', st.pick);
  });
  el.to.addEventListener('input', () => { slot().to = el.to.value; disarm(); save(); paintBody(); paintState(); });
  el.cc.addEventListener('input', () => { slot().cc = el.cc.value; disarm(); save(); paintState(); });
  // 메일 목록을 붙여 넣으면 주소만 뽑아 지금 칸의 주소 뒤에 잇는다(2026-12-14 사용자 지정: "메일 리스트는 복사해서 받는 사람에게 넣으면 자동으로 들어 가게 해주고,
  // 파싱하면 되니깐") — Outlook 주소 줄·엑셀 열·이름이 섞인 글 모두. 주소가 하나도 없는 글은 그대로 붙는다.
  const onPaste = (input, key, label) => input.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text/plain') || e.clipboardData?.getData('text') || '';
    const found = addrsOf(text).list;
    if (!found.length) return;
    e.preventDefault();
    const before = addrsOf(input.value).list;
    const merged = addrsOf([...before, ...found].join('\n')).list;
    input.value = merged.join(', ');
    slot()[key] = input.value;
    disarm();
    save();
    if (key === 'to') paintBody();
    paintState();
    const added = merged.length - before.length;
    setStatus(`붙여 넣은 글에서 메일 주소 ${found.length}개를 찾았습니다 — ${added ? `${added}명 더함` : '모두 이미 있음'}, ${label} ${merged.length}명`);
  });
  onPaste(el.to, 'to', '받는 사람');
  onPaste(el.cc, 'cc', '참조');
  el.preview.addEventListener('click', () => {
    st.preview = !st.preview;
    paintBody();
    el.rendered.scrollTop = 0;
    if (!st.preview) el.body.focus();
  });
  // 공통 글을 직접 고칠 때도 위원 한 사람의 이름·직급이 다음 사람의 글에 남지 않도록 원문을 편집한다.
  for (const field of [el.subject, el.body]) {
    field.addEventListener('focus', () => {
      if (!st.composed || field.readOnly) return;
      const raw = field === el.subject ? st.composed.subjectSource ?? st.composed.subject : consultMailDraftText(st.composed, selected()).slice(groupOpening.length);
      if (raw !== field.value && (field === el.subject || st.composed.autoDeadline || raw.includes(MAIL_NAME_TOKEN) || raw.includes(MAIL_TITLE_TOKEN) || raw.includes(MAIL_REPLY_BY_TOKEN))) field.value = raw;
    });
    field.addEventListener('blur', () => {
      if (!st.composed) return;
      const p = selected();
      if (field === el.subject) field.value = consultMailSubject(st.composed, p);
      else {
        const raw = consultMailDraftText(st.composed, p).slice(groupOpening.length);
        field.value = consultMailValue(raw, p, p ? [p] : recipients(), st.composed.autoDeadline);
      }
    });
  }
  el.subject.addEventListener('input', () => {
    if (el.subject.readOnly) return;
    delete st.composed.subjectSource;
    delete st.composed.autoType;
    st.composed.subject = slot().subject = el.subject.value;
    disarm(); save(); el.edited.classList.remove('hidden'); paintState();
  });
  el.body.addEventListener('input', () => {
    // 단체 인사까지 포함한 기존 메일을 붙여 넣어도 첫 줄은 한 번만 보인다.
    if (eachMode()) {
      const { prefix, body } = consultMailOpening(el.body.value);
      if (prefix && body) {
        groupOpening = prefix;
        el.body.setRangeText('', 0, prefix.length, 'preserve');
      }
    }
    const p = selected();
    const c = st.composed;
    c.bodySource = consultMailEditSource(groupOpening + el.body.value, c, p);
    slot().body = mailBodySource(c.bodySource, c.attachmentList);
    paintBody();
    disarm(); save(); el.edited.classList.remove('hidden'); paintState();
  });
  el.regen.addEventListener('click', () => {
    const s = slot();
    el.regen.focus({ preventScroll: true });
    s.subject = null;
    s.body = null;
    disarm();
    save();
    update();
  });
  el.draft.addEventListener('click', () => go('gongmun.maildraft'));
  el.send.addEventListener('click', () => go('gongmun.mail'));
  el.complete.addEventListener('click', complete);
  el.status.addEventListener('click', (e) => { if (e.target.closest?.('[data-auth]') && st.authUrl) openTab(st.authUrl); });

  const personalSyncReady = () => st.loaded && !st.sending && !st.savingTemplate && !preparingPdfs
    && !st.armed && !saving && st.saveTimer == null && editor.panel.hidden;

  function readSlots(all) {
    return Object.fromEntries(Object.entries(all || {}).filter(([k]) => !removed.has(k) && (mailOf(k) || k.startsWith('consult:')))
      .map(([k, v]) => [k, normalizeSlot(v)]));
  }

  function readTemplates(all) {
    const templates = {};
    for (const [key, value] of Object.entries(all || {})) {
      const kind = previousKey(key) ? 'consult' : key;
      if (!mailOf(kind) || mailTemplateProblem(kind, value)) continue;
      const t = { subject: value.subject, body: value.body };
      if ((key === 'consult' || key === OLD_COMMON) && oldConsultBody(t.body)) {
        if (value.omitReplyBy) t.omitReplyBy = true;
        else t.body = mailOf(kind).body;
      }
      templates[key] = t;
    }
    return templates;
  }

  // 카드와 공통 틀은 따로 바뀔 수 있다. undefined는 유지, 빈 객체는 기본값 복원이다.
  function applySynced(all, templates) {
    if (!st.loaded) return loaded.then(() => applySynced(all, templates));
    if (all !== undefined) {
      const next = readSlots(all);
      if (st.key && !personalSyncReady() && st.all[st.key]) next[st.key] = st.all[st.key];
      st.all = next;
    }
    if (templates !== undefined) syncedTemplates = readTemplates(templates);
    update();
  }

  const loaded = Promise.resolve(storage?.get?.([MAIL_KEY, MAIL_TEMPLATES_KEY, MAILTRACK_KEY])).then((got) => {
    st.all = readSlots(got?.[MAIL_KEY]);
    applyTracking(got?.[MAILTRACK_KEY]);
    st.templates = readTemplates(got?.[MAIL_TEMPLATES_KEY]);
    // 구버전의 ‘위원별 발송 공통 템플릿’은 개인별 문구와 달리 모든 위원에게 쓰던 원문이다.
    // 한 번만 옮겨야 다음 저장이나 기본값 복원 뒤에 예전 글이 다시 나타나지 않는다.
    const shared = st.templates[OLD_COMMON];
    if (shared) {
      if (st.templates.consult) st.templates[OLD_GROUP] = st.templates.consult;
      st.templates.consult = { subject: shared.subject, body: consultMailTemplateBody(shared.body) };
      delete st.templates[OLD_COMMON];
      for (const [key, s] of Object.entries(st.all)) {
        if (s.split) st.all[key] = withTemplate(s);
      }
      return storage?.set?.({ [MAIL_TEMPLATES_KEY]: st.templates, [MAIL_KEY]: st.all });
    }
  }).catch(() => {}).then(() => {
    st.loaded = true;
    update();
  });
  disarm();

  return { update, removeCard, flush, applySynced, applyTracking, personalSyncReady, state: st };
}
