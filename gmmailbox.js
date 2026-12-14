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

import { mailOf, mailTemplateKeys, mailTemplateProblem, composeMail, mailBody, mailBodySource, opinionMailFiles, opinionWebUrl, addrsOf, consultMailAssignments, leftMarks, mailProblems, ccText, MAIL_FILE_MAX, MAIL_TOTAL_MAX, MAIL_FILES_TOKEN, MAIL_SUBMISSION_TOKEN, MAIL_RATE_TOKEN } from './src/gmmail.js';
import { isOpinionWebFile } from './src/consult.js';
import { separateMailWebFiles } from './src/consultattach.js';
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
const SENT_MAX = 10;
const ARM_MS = 5000;
const SAVE_WAIT_MS = 400;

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

/** 저장소의 한 카드 — 칸 글(subject·body 가 null 이면 틀을 따른다, cc 가 null 이면 레시피의 참조)과 보낸 기록. */
function normalizeSlot(x) {
  const s = x && typeof x === 'object' ? x : {};
  const strOrNull = (v) => (typeof v === 'string' ? v : null);
  return {
    to: typeof s.to === 'string' ? s.to : '', cc: strOrNull(s.cc), subject: strOrNull(s.subject), body: strOrNull(s.body),
    sent: (Array.isArray(s.sent) ? s.sent : []).filter((r) => r && Number.isFinite(r.at)).slice(0, SENT_MAX),
  };
}

/**
 * @param {{ doc?: Document, storage?: object, actions?: object|null, current?: () => ({kind: string, cardId?: string, draft: object, ctx: object}|null),
 *   registerConsultMail?: (mail: object) => Promise<{ok: boolean, pending?: boolean, error?: {kind: string}}>,
 *   preset?: (id: string) => Promise<object>, openTab?: (url: string) => unknown, now?: () => number }} [deps]
 */
export function createMailBox({
  doc = document, storage = globalThis.chrome?.storage?.local, actions = null, current = () => null, preset = async () => ({}),
  registerConsultMail, openTab = (url) => chrome.tabs.create({ url }), now = () => Date.now(),
} = {}) {
  const $ = (id) => doc.getElementById(id);
  const el = {
    panel: $('gmMail'), tab: $('gmViewMail'), note: $('gmMailNote'), to: $('gmMailTo'), cc: $('gmMailCc'),
    subject: $('gmMailSubject'), body: $('gmMailBody'), edited: $('gmMailEdited'), regen: $('gmMailRegen'), files: $('gmMailFiles'),
    preview: $('gmMailPreview'), assignments: $('gmMailAssignments'), rendered: $('gmMailRendered'),
    web: $('gmMailWeb'), webUrl: $('gmMailWebUrl'),
    draft: $('gmMailDraft'), send: $('gmMailSend'), complete: $('gmMailComplete'), need: $('gmMailNeed'), status: $('gmMailStatus'), sent: $('gmMailSent'),
  };
  if (!el.panel) return { update() {}, removeCard() {}, flush() {}, state: {} };
  const editor = {
    panel: $('gmMailTpl'), compose: $('gmMailCompose'), open: $('gmMailTplOpen'), state: $('gmMailTplState'),
    fields: $('gmMailTplFields'), subject: $('gmMailTplSubject'), body: $('gmMailTplBody'), vars: $('gmMailTplVars'),
    preview: $('gmMailTplPreview'), result: $('gmMailTplResult'), resultNote: $('gmMailTplResultNote'),
    resultSubject: $('gmMailTplResultSubject'), resultBody: $('gmMailTplResultBody'),
    help: $('gmMailTplHelp'), status: $('gmMailTplStatus'), reset: $('gmMailTplReset'), cancel: $('gmMailTplCancel'), save: $('gmMailTplSave'),
  };
  // kind: 템플릿과 실행에 쓸 갈래 · key: 보이는 카드 · all: 카드 → 칸 글·보낸 기록 · armed: 한 번 누른 받는 사람 수(0 이면 아님)
  // caseTo: 자문 건 표의 받는 사람(caseRecipients) — 받는 사람 칸이 빈 글일 때의 기본값.
  // extras: 올린 파일 가운데 메일에 붙일 것({ name, type, size, dataUrl } — 자문 파일 탭의 '메일 첨부').
  const st = { kind: '', key: '', all: {}, loaded: false, templates: {}, savingTemplate: false, composed: null, preview: false, caseTo: { to: [], noMail: [] }, extras: [], sending: false, armed: 0, armTimer: null, saveTimer: null, authUrl: '' };
  const keyOf = (cur) => cur?.kind === 'consult' ? cur.cardId ?? cur.kind : cur?.kind || '';
  const slot = () => (st.all[st.key] ||= normalizeSlot(null));
  const tpl = () => mailOf(st.kind);

  function persist() {
    clearTimeout(st.saveTimer);
    st.saveTimer = null;
    return Promise.resolve(storage?.set?.({ [MAIL_KEY]: st.all })).catch(() => {});
  }
  const flush = () => st.saveTimer == null ? undefined : persist();
  const save = () => {
    clearTimeout(st.saveTimer);
    st.saveTimer = setTimeout(persist, SAVE_WAIT_MS);
  };
  function removeCard(cardId) {
    if (!st.loaded) return loaded.then(() => removeCard(cardId));
    if (!cardId || !st.all[cardId]) return;
    delete st.all[cardId];
    return persist();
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
    el.send.textContent = '메일 보내기';
    el.send.title = '두 번 누르면 Outlook 으로 보냅니다';
  }
  function arm(n) {
    st.armed = n;
    el.send.classList.add('armed');
    el.send.textContent = `한 번 더 눌러 보내기 · ${n}명`;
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
    const left = mailProblems({ to: el.to.value, cc: el.cc.value, subject: el.subject.value, body: el.body.value, missing: st.composed?.missing || [], files: attachments(), draft });
    const url = webInfo()?.url;
    if (url && !opinionWebUrl(url)) left.push('웹 자문의견서 주소에 수신자가 열 수 있는 https:// 주소를 입력하거나 비워 두세요');
    if (fileProblem) left.push(fileProblem);
    if (attachmentIssue) left.push(attachmentIssue);
    return left;
  }

  // 표는 저장한 본문에 섞지 않는다. 편집할 때는 표만, 발송 미리보기에서는 표를 끼운 본문 전체를 보인다.
  const outgoing = () => mailBody(el.body.value, st.composed?.table, tpl().bodyType, st.composed?.attachmentList, webInfo());
  function showBody(node, message) {
    if (message.bodyType === 'html') node.innerHTML = message.body;
    else node.textContent = message.body;
  }
  function paintBody() {
    const table = st.composed?.table || '';
    el.preview.hidden = false;
    el.assignments.hidden = !table && !st.preview;
    el.body.hidden = st.preview;
    el.edited.classList.toggle('hidden', st.preview || (slot().subject == null && slot().body == null));
    el.preview.textContent = st.preview ? '본문 편집' : '발송 미리보기';
    el.preview.setAttribute('aria-pressed', String(st.preview));
    el.assignments.classList.toggle('preview', st.preview);
    el.rendered.setAttribute('aria-label', st.preview ? '발송 미리보기' : '담당 문건 표');
    if (st.preview) showBody(el.rendered, outgoing());
    else el.rendered.innerHTML = table;
  }

  function paintState() {
    const t = tpl();
    const s = slot();
    const last = s.sent[0];
    if (el.tab) el.tab.title = ['자문위원에게 보내는 메일', t?.draft ? '임시 틀' : '', `고정 첨부 ${t?.files.length || 0}`, st.extras.length ? `자문 파일 ${st.extras.length}` : '', last ? `마지막으로 보냄 ${whenText(last.at)}` : ''].filter(Boolean).join(' · ');
    const left = problemsNow();
    const miss = !s.to.trim() && st.caseTo.noMail.length ? `메일 주소가 없는 자문위원 ${st.caseTo.noMail.length}명: ${st.caseTo.noMail.join(' · ')}` : '';
    el.need.textContent = [left.length ? `남은 것: ${left.join(' · ')}` : '', miss].filter(Boolean).join(' — ');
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
    const c = st.composed || { subject: '', body: '', missing: [] };
    el.note.hidden = !t.draft;
    setVal(el.to, s.to || st.caseTo.to.join(', '));
    el.to.placeholder = '자문 건 표의 메일 주소가 들어갑니다 — 메일 목록을 붙여 넣어도 됩니다';
    setVal(el.cc, s.cc ?? ccText(st.kind));
    setVal(el.subject, c.subject);
    setVal(el.body, c.body);
    paintBody();
    // 첨부 목록 — 고정 첨부, 그 뒤에 올린 파일(자문 파일 탭의 '메일 첨부'). 올린 파일이 있으면 합을 한 줄 더 보이고, 한도를 넘은 줄·합은 붉게.
    const all = attachments();
    const total = all.reduce((n, f) => n + (f.size || 0), 0);
    el.files.innerHTML = all.length
      ? t.files.map((f) => `<li><span class="gm-mail-file" title="${esc(f.path)}">${esc(f.name)}</span><span class="gm-mail-size">${sizeText(f.size)}</span></li>`).join('')
        + st.extras.map(attachmentRow).join('')
        + (st.extras.length ? `<li class="gm-mail-total${total > MAIL_TOTAL_MAX ? ' over' : ''}">모두 ${all.length}개 · ${sizeText(total)}${total > MAIL_TOTAL_MAX ? ` — ${sizeText(MAIL_TOTAL_MAX)} 까지` : ''}</li>` : '')
      : `<li class="gm-mail-empty">${t.draft ? '고정 파일을 받으면 여기에 붙습니다' : '없음'}</li>`;
    el.sent.innerHTML = s.sent.map((r) => `<li><span>${esc(whenText(r.at))}</span> ${esc((r.to || []).join(', '))}${r.cc?.length ? ` · 참조 ${r.cc.length}` : ''}`
      + `${r.files ? ` · 첨부 ${r.files}` : ''}<span class="gm-mail-sent-sub">${esc(r.subject || '')}</span></li>`).join('');
    editor.state.textContent = st.templates[st.kind] ? '내 템플릿' : '기본 템플릿';
    editor.open.disabled = st.sending || st.savingTemplate;
    el.web.hidden = !webInfo();
    el.draft.disabled = el.send.disabled = st.sending || !actions || !editor.panel.hidden || !!fileProblem || !!attachmentIssue;
    el.complete.disabled = st.sending || !editor.panel.hidden || st.kind !== 'consult' || !registerConsultMail;
    paintState();
  }

  // 메일 본문을 고칠 때마다 큰 ZIP을 다시 풀지 않는다. 준비 도중 선택이 바뀌면 이전 결과를 버린다.
  let sources = null;
  let fileProblem = '';
  let attachmentIssue = '';
  function updateFiles(cur) {
    const files = (Array.isArray(cur.extras) ? cur.extras : []).filter((f) => f?.name && f.dataUrl);
    if (sources?.length === files.length && files.every((f, i) =>
      f.name === sources[i].name && f.type === sources[i].type && f.size === sources[i].size && f.dataUrl === sources[i].dataUrl)) return;
    disarm();
    sources = files;
    st.extras = [];
    fileProblem = '';
    el.webUrl.value = ''; // 주소를 다른 자문 건이나 다른 첨부에 재사용하지 않는다.
    const prepared = separateMailWebFiles(files, cur.ctx?.consult);
    if (Array.isArray(prepared)) {
      st.extras = prepared;
      return;
    }
    fileProblem = '메일에 따로 첨부할 웹 파일을 준비하고 있습니다…';
    const finish = (result, error) => {
      if (sources !== files) return;
      st.extras = result;
      fileProblem = error ? '웹 파일을 분리하지 못했습니다. ' + messageOf(error) : '';
      update();
    };
    prepared.then((result) => finish(result), (error) => finish([], error));
  }

  /** 갈래·카드·초안·과제가 바뀌었다 — 틀이 있는 갈래면 다시 채운다(탭을 세우고 숨기는 것은 gongmunpanel.js). */
  function update() {
    const cur = current() || {};
    const t = mailOf(cur.kind);
    const key = keyOf(cur);
    const switched = cur.kind !== st.kind || key !== st.key;
    if (switched) {
      editor.panel.hidden = true;
      editor.compose.hidden = false;
      st.kind = cur.kind || '';
      st.key = key;
      sources = null;
      fileProblem = '';
      st.extras = [];
      st.composed = null;
      st.caseTo = { to: [], noMail: [] };
      el.webUrl.value = '';
      el.body.scrollTop = el.rendered.scrollTop = 0;
      st.preview = false;
      st.authUrl = '';
      disarm();
      setStatus('');
      if (!key) {
        el.to.value = el.cc.value = el.subject.value = el.body.value = '';
        el.sent.textContent = el.files.textContent = el.need.textContent = el.rendered.textContent = '';
        el.complete.disabled = el.draft.disabled = el.send.disabled = true;
      }
    }
    if (!t || !st.loaded || !key) return;
    attachmentIssue = cur.attachmentIssue || '';
    if (attachmentIssue) disarm();
    updateFiles(cur);
    const composed = composeMail(st.kind, cur.draft || {}, { ...cur.ctx, template: st.templates[st.kind], edits: slot(), extras: st.extras });
    if (st.armed && (st.composed?.table !== composed.table || st.composed?.attachmentList !== composed.attachmentList)) disarm();
    st.composed = composed;
    // 미배정 위원도 기존처럼 받는 사람 명단에 둔다. 공문 표에는 배정된 건만 있다.
    st.caseTo = caseRecipients(cur.ctx?.consult?.experts ? { cases: cur.ctx.consult.experts } : cur.draft);
    paint(switched);
    if (!editor.panel.hidden && !editor.result.hidden) previewTemplate(cur);
  }

  // 템플릿을 보는 동안에는 편집 중인 원문을 update()로 덮어쓰지 않는다.
  let target = editor.body;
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
    editor.body.value = t.body;
    editor.body.scrollTop = 0;
    target = editor.body;
    target.setSelectionRange(0, 0);
    templateStatus();
  }
  function readTemplate() {
    const value = { subject: editor.subject.value, body: editor.body.value };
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
    editor.resultSubject.textContent = c.subject;
    showBody(editor.resultBody, mailBody(c.body, c.table, tpl().bodyType, c.attachmentList, webInfo()));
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
    const s = slot();
    editor.help.textContent = '저장한 템플릿은 이 브라우저에서 계속 사용합니다.'
      + (s.subject != null || s.body != null ? ' 직접 고친 글은 유지됩니다. 새 템플릿으로 덮어쓰려면 저장 후 ‘틀로 다시 채우기’를 누르세요.' : '');
    const keys = mailTemplateKeys(st.kind);
    const options = VAR_GROUPS[st.kind].flatMap((g) => g.vars);
    options.push([MAIL_FILES_TOKEN, '실제 메일 첨부파일을 용도별로 정리한 목록']);
    options.push([MAIL_SUBMISSION_TOKEN, '통합 HTML 첨부 여부에 따른 작성 및 회신 방법']);
    options.push([MAIL_RATE_TOKEN, '서면 자문일 때 위원 한 명의 건당 금액과 전체 문건을 맡을 경우의 금액']);
    editor.vars.innerHTML = options
      .filter(([tok]) => keys.includes(tok.slice(1, -1)))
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
    if (token === '{자문주제목록}' || token === MAIL_FILES_TOKEN) target = editor.body;
    if (token === MAIL_FILES_TOKEN && target.value.includes(token)) {
      const at = target.value.indexOf(token);
      target.setSelectionRange(at, at + token.length);
      target.focus();
      templateStatus('이미 넣은 첨부파일 목록을 선택했습니다. 잘라내어 원하는 위치로 옮길 수 있습니다.');
      return;
    }
    target.setRangeText(token, target.selectionStart, target.selectionEnd, 'end');
    target.focus();
    templateStatus();
  });
  editor.preview.addEventListener('click', () => {
    if (editor.result.hidden) previewTemplate(current());
    else templateView(false);
  });
  editor.reset.addEventListener('click', () => {
    loadTemplate(tpl());
    templateStatus('기본값을 불러왔습니다. 템플릿 저장을 누르면 적용됩니다.');
  });
  editor.cancel.addEventListener('click', closeTemplate);
  editor.save.addEventListener('click', async () => {
    if (st.savingTemplate || editor.panel.hidden) return;
    const value = readTemplate();
    if (!value) return;
    const kind = st.kind;
    const next = { ...st.templates };
    if (value.subject === tpl().subject && value.body === tpl().body) delete next[kind];
    else next[kind] = value;
    const controls = editor.panel.querySelectorAll('input, textarea, button');
    st.savingTemplate = true;
    for (const item of controls) item.disabled = true;
    try {
      await storage.set({ [MAIL_TEMPLATES_KEY]: next });
      st.templates = next;
    } catch (err) {
      templateStatus('템플릿을 저장하지 못했습니다. ' + messageOf(err), true);
      return;
    } finally {
      st.savingTemplate = editor.open.disabled = false;
      for (const item of controls) item.disabled = false;
    }
    if (kind !== st.kind || editor.panel.hidden) { update(); return; }
    closeTemplate();
    editor.state.textContent = next[kind] ? '내 템플릿 저장됨' : '기본 템플릿 적용됨';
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
    editor.open.disabled = el.complete.disabled = el.draft.disabled = el.send.disabled = true;
  }

  // Outlook에서 보낸 메일을 확인할 때는 본문·참조·첨부의 발송 전 검사나 발송 실행기를 거치지 않는다.
  async function complete() {
    const cur = current();
    if (!st.loaded || !st.key || st.key !== keyOf(cur) || st.kind !== 'consult' || st.sending || !editor.panel.hidden || !registerConsultMail) return;
    disarm();
    st.authUrl = '';
    const { list: to, bad } = addrsOf(el.to.value);
    const subject = el.subject.value.trim();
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
    beginMailAction();
    setStatus('Outlook 보낸 편지함에서 메일을 찾고 있습니다…', 'busy');
    let result;
    try {
      result = await registerConsultMail({ fromSent: true, subject, to, assignments });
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
    const subject = el.subject.value.trim();
    const title = `${KINDS[st.kind]?.label || ''} 요청 메일${draft ? ' 임시저장' : ''}`;
    const s = slot();
    // 보낸 기록은 시작한 카드에만 남기고, 다른 카드에는 완료·오류나 초안 링크를 띄우지 않는다.
    const active = () => st.all[st.key] === s;
    try {
      const input = { purpose: st.kind, to, cc, subject, ...outgoing(), files: t.files.map((f) => f.name), ...(extras.length ? { extras: extras.map((f) => f.name) } : {}) };
      // 다른 카드로 옮기거나 배정을 고쳐도 보낸 순간의 주소와 담당 건으로 등록한다.
      const assignments = !draft && input.purpose === 'consult' && registerConsultMail
        ? consultMailAssignments(to, cur.draft?.cases, cur.ctx?.consult) : null;
      const { record } = actions.build(action, { input, preset: await preset(action) });
      const sentAt = now();
      const res = await actions.run(record, { confirmed: record.hash, extras, text: `${title} · ${subject}${to.length ? ` → ${to.join(', ')}` : ''}${extras.length ? ` · 올린 파일 ${extras.length}개` : ''}` });
      const files = Array.isArray(res?.attachments) ? res.attachments.length : input.files.length + extras.length;
      if (draft) {
        if (!res?.ok || !res.draftId) throw new Error('초안 저장 여부를 확인할 수 없습니다. Outlook 임시보관함을 확인해 주세요.');
        if (active()) showDraft(res, files);
        return;
      }
      if (res?.ok !== true) throw new Error('발송 여부를 확인할 수 없습니다. 다시 보내기 전에 Outlook 보낸 편지함을 확인해 주세요.');
      s.sent = [{ at: now(), to, cc, subject, files }, ...s.sent].slice(0, SENT_MAX);
      save();
      const sent = `보냈습니다 — ${to.join(', ')}${cc.length ? ` · 참조 ${cc.length}` : ''}${files ? ` · 첨부 ${files}` : ''}`;
      if (!assignments) {
        if (active()) setStatus(`${sent} · 메일 탭에서 회신 추적을 등록할 수 있습니다.`, 'ok');
        return;
      }
      if (active()) setStatus(`${sent} · 회신 추적 등록 중…`, 'busy');
      let tracking;
      try {
        tracking = await registerConsultMail({ subject, to, sentAt, assignments, ...(res.messageId ? { messageId: res.messageId } : {}) });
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
  el.to.addEventListener('input', () => { slot().to = el.to.value; disarm(); save(); paintState(); });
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
  el.subject.addEventListener('input', () => { slot().subject = el.subject.value; disarm(); save(); el.edited.classList.remove('hidden'); paintState(); });
  el.body.addEventListener('input', () => {
    // 다른 문구를 수정해도 파일명을 초안에 고정하지 않는다. 파일 선택이 바뀌면 이 자리만 다시 채운다.
    slot().body = mailBodySource(el.body.value, st.composed?.attachmentList);
    disarm(); save(); el.edited.classList.remove('hidden'); paintState();
  });
  el.regen.addEventListener('click', () => {
    const s = slot();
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

  const loaded = Promise.resolve(storage?.get?.([MAIL_KEY, MAIL_TEMPLATES_KEY])).then((got) => {
    const all = got?.[MAIL_KEY] && typeof got[MAIL_KEY] === 'object' ? got[MAIL_KEY] : {};
    for (const [k, v] of Object.entries(all)) if (mailOf(k) || k.startsWith('consult:')) st.all[k] = normalizeSlot(v);
    for (const [kind, value] of Object.entries(got?.[MAIL_TEMPLATES_KEY] || {})) {
      if (mailOf(kind) && !mailTemplateProblem(kind, value)) st.templates[kind] = { subject: value.subject, body: value.body };
    }
  }).catch(() => {}).then(() => {
    st.loaded = true;
    update();
  });
  disarm();

  return { update, removeCard, flush, state: st };
}
