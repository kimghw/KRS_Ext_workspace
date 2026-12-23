// 자문의견서 문항 검토 탭(opinionreview.html) — 사이드 패널 왼쪽 브라우저 탭에서 한 자문 카드의 문항을 펼쳐 고친다
// (2026-12-15 "이건 왼쪽 탭에서 수정검토할 수 있게 해줘,"). 문항의 주인은 패널(gmopinionbox.js)이다 — 이 화면은 포트로 받은 상태를 그리고
// 고친 칸 하나씩을 보낸다. 건마다 제목·검토 범위·IMO 와 모든 평가 그룹과 문항을 한 화면에, 그 건의 문서(자문4-1·자문4-2 … — Claude 가 읽은 차례, 검토 위치의
// 이름표와 같다 — 2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2")를 눌러 연다.

import { consultReportTitle } from './gongmun.js';
import { REPORT_TYPES, questionMix } from './opinioncriteria.js';
import { docTag, locationLimit } from './opiniondraft.js';
import { reviewCitation } from './opinionanswer.js';
import { createReviewAgent } from './opinionagent.js';
import { opinionClock } from './opiniontime.js';
import { createQuestionLibrary } from './opinionlibraryview.js';
import { AREA, MAX_QUESTIONS, questionCount, questionNumber, questionRow, standardLayout, structureSummary } from './opinionstructure.js';
export { QUESTION_DRAG_TYPE } from './opinionlibraryview.js';

const manageLabel = active => active ? '이동·삭제 숨기기' : '순서 변경·삭제';
const SAVE_HINT = '번호를 저장 문항으로 끌거나 누르면 저장됩니다. 다시 누르면 해제됩니다.';
const CHECK_LABEL = { matched: '일치', review: '근거 부족', error: '위치 오류', pending: '미검증' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 원문에서 위치만 찾은 경우에는 질문의 근거가 부족하다고 판정하지 않는다.
const rowState = r => !r || (r.checked === false && r.state === 'review') ? 'pending' : r.state;

/** 패널과 탭에서 검증 진행률과 판정별 건수를 구분해 보여 준다. */
export function locationDisplay(check, hasFiles, total = 25) {
  const { rows = [], status, checked = 0, phase } = check || {};
  const running = !!check?.busy || status === 'running';
  const stage = !running ? '' : phase === 'repair' ? '원문에서 대체 위치 찾는 중'
    : phase === 'final' ? '최종 검증 중' : check.rechecking ? '자동 재검증 중' : '검증 중';
  const counts = { matched: 0, review: 0, error: 0, pending: total - rows.length };
  for (const r of rows) counts[rowState(r)]++;
  const heading = !hasFiles ? `원문 없음 · 미검증 ${total}문항`
    : running ? `질문·위치 검증 중 ${checked}/${total}`
    : status === 'complete' ? `질문·위치 검증 완료 ${checked}/${total}`
    : status === 'failed' ? `검증 실패 · ${checked}/${total}문항 대조`
    : status === 'local' ? `위치만 대조 · 질문 검증 ${checked}/${total}`
    : `질문·위치 검증 대기 ${checked}/${total}`;
  const remaining = rows.filter(r => r.state === 'pending').length + total - rows.length;
  const detail = !hasFiles ? '' : running
    ? (remaining ? (phase ? stage + ' · ' : '') + remaining + '문항 남음' : '')
    : Object.keys(counts).filter(k => counts[k]).map(k => CHECK_LABEL[k] + ' ' + counts[k]).join(' · ');
  const button = running ? '검증 중…' : status === 'failed' ? '다시 시도' : status === 'complete' ? '다시 검사' : '검증 시작';
  const issues = rows.filter(r => ['error', 'review'].includes(rowState(r)));
  return { running, stage, heading, detail, button, issues, label: r => CHECK_LABEL[rowState(r)] };
}

/** 칸 하나가 틀렸으면 까닭(빈 칸·물음표) — 패널의 formProblem 과 같은 기준을 칸마다. */
export function fieldProblem(field, value) {
  const text = String(value ?? '').trim();
  if (field === 'imo') return '';
  if (!text) return '비어 있습니다.';
  if (field === 'question' && !/[?？]$/.test(text)) return '물음표로 끝나는 질문으로 적어 주세요.';
  return '';
}

/**
 * doc 에 검토 화면을 세운다. connect() 는 패널과 이을 포트(chrome.runtime.connect 꼴 — postMessage·onMessage·onDisconnect)를 돌려준다.
 * confirm 은 다시 만들기 전에 묻는 창(시험에서 바꾼다).
 */
export function mountReview({ doc = document, connect, confirm = (q) => doc.defaultView.confirm(q) }) {
  const root = doc.getElementById('app') || doc.body.appendChild(doc.createElement('div'));
  root.id = 'app';
  root.className = 'rv';
  root.innerHTML = '<div class="rv-scroll"><main class="rv-page"></main></div>';
  const page = root.querySelector('.rv-page');
  const clock = opinionClock(root);
  let state = null, pick = '', shape = '', live = true, note = '';
  let receipt, receiptTimer, replacement, focusAfter;
  let managing = false;

  function clearReceipt() {
    doc.defaultView.clearTimeout(receiptTimer);
    if (!receipt) return;
    receipt.textContent = '';
    receipt.closest('tr').removeAttribute('data-saved');
    receipt = null;
  }

  // 저장 응답은 검증 상태나 문항 입력 칸을 다시 그리지 않고, 해당 줄에만 알린다.
  function saved({ id, n, message, ok }) {
    if (!live || id !== pick || !Number.isInteger(n) || n < 1 || n > questionCount(current()?.form)) return;
    clearReceipt();
    receipt = root.querySelector(`[data-save-result="${n}"]`);
    if (!receipt) return;
    receipt.closest('tr').dataset.saved = ok ? 'yes' : 'no';
    receipt.textContent = message?.startsWith(n + '번') ? message :
      n + '번 · ' + (message || (ok ? '문항을 저장했습니다.' : '문항을 저장하지 못했습니다.'));
    receiptTimer = doc.defaultView.setTimeout(clearReceipt, ok ? 3500 : 6000);
  }

  const port = connect();
  port.onMessage.addListener((next) => {
    if (next?.op === 'questionAnswer' && live) return agent.receive(next);
    if (next?.op === 'questionSource' && live) {
      return void library.save(next.input).then(result => saved({ id: next.id, n: next.n, ...result }));
    }
    if (next?.op === 'questionReplaced') {
      if (replacement && next.id === replacement.id && next.n === replacement.n) {
        if (next.ok) replacement.resolve(next.message);
        else replacement.reject(new Error(next.message));
        replacement = null;
      }
      return;
    }
    if (next?.op === 'savedQuestion') return saved(next);
    if (next?.op !== 'state') return;
    state = next;
    // 패널에서 검토 탭을 열거나 다시 불러온 순간에만 패널이 고른 건으로 간다.
    if (next.focusId && next.works.some((w) => w.id === next.focusId && w.form)) pick = next.focusId;
    paint();
  });
  port.onDisconnect.addListener(() => {
    live = false;
    library.resetDrag();
    replacement?.reject(new Error('연결이 끊겨 교체 결과를 확인할 수 없습니다.'));
    replacement = null;
    clearReceipt();
    note = '사이드 패널과 연결이 끊겼습니다 — 패널을 닫았거나 다시 열었습니다. 자문 파일 탭의 `탭에서 검토` 를 다시 눌러 주세요.';
    paint();
    clock.stop();
  });
  const send = (msg) => {
    if (!live) return;
    try { port.postMessage(msg); } catch { live = false; paint(); }
  };

  const current = () => state?.works.find((x) => x.id === pick) || null;
  const editable = () => live && !!state?.editable;
  const agent = createReviewAgent({ root, current, editable, send });
  const versionOf = x => x.version ? { version: x.version } : {};
  const requestSave = (id, n) => send({ op: 'saveQuestion', id, n, ...versionOf(current()) });
  const library = createQuestionLibrary({
    review: root, requestSave,
    targets: () => editable() ? state.works.filter(w => w.form).map(w => ({ ...w, selected: w.id === pick })) : [],
    apply: msg => new Promise((resolve, reject) => {
      if (!editable() || replacement) return reject(new Error('현재 문항을 교체할 수 없습니다.'));
      replacement = { id: msg.id, n: msg.n, resolve, reject };
      try { port.postMessage({ op: 'replaceQuestion', ...msg }); }
      catch (err) { replacement = null; reject(err); }
    }),
  });
  // 의견서 제목을 고쳐도 자문 건명과 원본 파일을 확인할 수 있게 한다. 배포본에 붙었던 번호는 현재 건 번호와 다를 수 있다.
  const caseName = x => consultReportTitle(x.report) || x.form?.title || '자문 건';
  const label = x => `[자문${x.no}] ${x.form?.title || caseName(x)}`;
  const fileTag = (x, i) => x.files.length > 1 ? docTag(x.no, i + 1, x.files.length) : '';
  const guidanceScopes = x => {
    if (!x.files.length) return '';
    return [state.hasGuidance && '카드 공통', x.hasGuidance && `자문${x.no} 전용`].filter(Boolean).join(' · ');
  };
  const valueOf = (form, f, a, n) => f === 'title' || f === 'scope' ? form[f]
    : f === 'imo' ? form.imo : f === 'area' ? form.areas[a][0] : form.areas[a][1][n][f === 'location' ? 0 : 1];
  const max = (f) => f === 'location' ? locationLimit(current()?.files.length) : state?.limits?.[f] ?? 200;
  const caseButton = (id) => [...root.querySelectorAll('[data-case]')].find((b) => b.dataset.case === id);

  // 기존 양식은 유형을 새로 지정하지 않아도 분류가 보인다. 두 문서는 검토 위치 변경도 바로 집계한다.
  function syncLabels(w) {
    const b = caseButton(w.id);
    if (!b) return;
    const title = b.querySelector('[data-case-title]');
    if (title.textContent !== label(w)) title.textContent = label(w);
    if (!w.form) return;
    if (w.id === pick) {
      const name = `[자문${w.no}] ${caseName(w)}`;
      const currentName = root.querySelector('[data-current-case]');
      if (currentName.textContent !== name) currentName.textContent = name;
      const hint = root.querySelector('[data-current-guidance]');
      const scopes = guidanceScopes(w);
      const text = scopes && '새로 작성할 때 참고할 지시 · ' + scopes;
      if (hint.textContent !== text) hint.textContent = text;
      doc.title = name + ' · 문항 검토 — ' + state.card;
    }
    const markers = w.id === pick ? root.querySelectorAll('.rv-criterion') : null;
    const type = w.reportType !== 'auto' && Object.hasOwn(REPORT_TYPES, w.reportType) && REPORT_TYPES[w.reportType];
    const standard = standardLayout(w.form);
    let common = 0, custom = 0;
    for (const [a, [, rows]] of w.form.areas.entries()) {
      for (const i of rows.keys()) {
        const n = questionNumber(w.form, a, i);
        const { kind, criterion: detail } = reviewCitation(w, n);
        if (kind === '공통') common++;
        else custom++;
        const marker = markers?.[n - 1];
        if (!marker) continue;
        if (marker.dataset.kind === kind && marker.lastElementChild.textContent === detail) continue;
        marker.dataset.kind = kind;
        marker.firstElementChild.textContent = kind;
        marker.lastElementChild.textContent = detail;
        marker.title = n + '번 문항을 검토 에이전트에 인용';
        marker.setAttribute('aria-label', marker.title + ' · ' + detail);
        marker.nextElementSibling.setAttribute('aria-label', n + '번 평가 문항 · ' + kind + ' · ' + detail);
      }
    }
    const summary = '공통 ' + common + ' · 맞춤 ' + custom;
    const badge = b.querySelector('[data-case-mix]');
    if (badge.textContent !== summary) badge.textContent = summary;
    if (markers) root.querySelector('[data-current-mix]').textContent = summary + (w.files.length === 2 ? ' · 문서 번호 기준' : !standard ? ' · 직접 편집' : !type ? ' · 문항 배치 기준' : '');
  }

  function syncGroupNames(form) {
    for (const opt of root.querySelectorAll('[data-structure="moveQuestion"] option:not([value=""])')) {
      const name = AREA[opt.value] + '. ' + form.areas[opt.value][0];
      if (opt.textContent !== name) opt.textContent = name;
    }
  }

  function field(f, a, n, value, aria) {
    const at = (a != null ? ` data-a="${a}"` : '') + (n != null ? ` data-n="${n}"` : '');
    const why = fieldProblem(f, value);
    const bad = why ? ` class="bad" title="${esc(why)}"` : '';
    if (f === 'location' || f === 'question') {
      const hint = f === 'location' ? ` aria-describedby="rv-result-${questionNumber(current().form, a, n)}"` : '';
      return `<textarea data-f="${f}"${at} rows="2" maxlength="${max(f)}" aria-label="${esc(aria)}"${hint}${bad}>${esc(value)}</textarea>`;
    }
    return `<input type="text" data-f="${f}"${at} maxlength="${max(f)}" aria-label="${esc(aria)}" autocomplete="off" value="${esc(value)}"${bad}>`;
  }

  function controls(form, a, i) {
    const group = i == null;
    const pos = group ? a : i;
    const length = group ? form.areas.length : form.areas[a][1].length;
    const subject = group ? AREA[a] + ' 그룹' : questionNumber(form, a, i) + '번 문항';
    const at = `data-a="${a}"` + (group ? '' : ` data-i="${i}"`);
    const button = (action, text, label, disabled) =>
      `<button type="button" data-structure="${action}" ${at} aria-label="${subject} ${label}" title="${subject} ${label}"${disabled ? ' disabled' : ''}>${text}</button>`;
    const move = group || form.areas.length === 1 ? '' :
      `<select data-structure="moveQuestion" ${at} aria-label="${subject} 이동할 그룹"${length === 1 ? ' disabled' : ''}>
        <option value="">다른 그룹으로 이동</option>${form.areas.map(([name], k) => k === a ? '' :
          `<option value="${k}">${AREA[k]}. ${esc(name)}</option>`).join('')}</select>`;
    return `<div class="rv-order">
      ${button(group ? 'areaUp' : 'questionUp', '↑', '위로 이동', pos === 0)}
      ${button(group ? 'areaDown' : 'questionDown', '↓', '아래로 이동', pos === length - 1)}
      ${move}
      ${button(group ? 'removeArea' : 'removeQuestion', group ? '그룹 삭제' : '삭제', '삭제', length === 1)}
    </div>`;
  }

  function body(x) {
    const form = x.form;
    const full = questionCount(form) >= MAX_QUESTIONS;
    // 선택한 유형은 새로 만들 때만 쓴다. 패널이 실제 적용한 유형을 보내기 전까지 기존 문항에 기준을 붙이지 않는다.
    const type = x.reportType !== 'auto' && Object.hasOwn(REPORT_TYPES, x.reportType) ? REPORT_TYPES[x.reportType] : '';
    const options = Object.entries(REPORT_TYPES).map(([id, name]) =>
      `<option value="${id}"${id === (type ? x.reportType : 'auto') ? ' selected' : ''}>${esc(name)}</option>`).join('');
    // 문서가 하나면 이름표 없이(검토 위치에도 붙이지 않는다).
    const files = x.files.map((f, i) => `<button type="button" class="rv-src" data-open="${esc(f.key)}" title="${esc(f.name)} — 누르면 엽니다">`
      + (x.files.length > 1 ? `<b>${esc(fileTag(x, i))}</b>` : '') + `<span>${esc(f.name)}</span></button>`).join('');
    const rows = form.areas.map(([name, questions], a) => `<tbody>
      <tr class="rv-area"><th colspan="3"><div><span>${AREA[a]}.</span>${field('area', a, null, name, AREA[a] + ' 그룹 이름')}
        <em>${questions.length}문항 · ${questions.length * 4}점</em>
        <button type="button" data-structure="addQuestion" data-a="${a}" aria-label="${AREA[a]} 그룹에 문항 추가"${full ? ' disabled' : ''}>+ 문항 추가</button>
        ${controls(form, a)}
      </div></th></tr>
      ${questions.map(([where, question], n) => {
        const no = questionNumber(form, a, n);
        const input = field('question', a, n, question, no + '번 평가 문항');
        const cell = `<div class="rv-question"><button type="button" class="rv-criterion" aria-pressed="false"><b></b><span></span></button>${input}</div>`;
        const save = `<button type="button" class="rv-save" data-act="saveQuestion" data-n="${no}" draggable="true"
          aria-label="${no}번 문항 저장" aria-describedby="rv-save-hint" title="${SAVE_HINT}">${no}
          <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round">
            <path d="M4 2.5h12V18l-6-4-6 4z"/></svg></button>`;
        return `<tr data-quote="${no}"><td class="rv-no">${save}</td><td>${field('location', a, n, where, no + '번 검토 위치')}</td>
          <td>${cell}${controls(form, a, n)}<div class="rv-save-result" aria-live="polite" aria-atomic="true" data-save-result="${no}"></div></td></tr>
          <tr hidden data-result="${no}"><td></td><td colspan="2"><div class="rv-result" id="rv-result-${no}"></div></td></tr>`;
      }).join('')}
    </tbody>`).join('');
    return `<div class="rv-meta">
        <label><span>제목</span>${field('title', null, null, form.title, '의견서 제목')}</label>
        <label><span>검토 범위</span>${field('scope', null, null, form.scope, '검토 범위')}</label>
        <label class="rv-check"><input type="checkbox" data-f="imo"${form.imo ? ' checked' : ''}>IMO 정보문서 제출 의견 추가</label>
      </div>
      <div class="rv-files">${files ? `<span>원본 파일</span>${files}` : '원본 파일 없음'}</div>
      <div class="rv-criteria">
        <strong>${type ? esc(type) : '기존 양식'} · <span data-current-mix></span></strong>
        <time data-opinion-time hidden></time>
        <label>작성 유형<select data-report-type>${options}</select></label>
        <button type="button" data-act="redo" title="이 건의 문항을 교체합니다 · ${questionMix(x.files.length)}">새 기준으로 작성</button>
      </div>
      <p class="rv-warn" data-warning${x.warning ? '' : ' hidden'}>${esc(x.warning)}</p>
      <div class="rv-verify" hidden>
        <button type="button" data-act="verify" title="현재 문항과 원문을 Claude로 대조하고 최종 검증을 통과한 위치만 자동 보정합니다.">검증 시작</button>
        <div aria-live="polite"><strong data-summary></strong><div data-note></div><div class="rv-warn" data-spread></div></div>
      </div>
      <div class="rv-structure">
        <strong>평가 구성</strong><span>${structureSummary(form)}</span>
        <button type="button" data-structure="addArea"${full || form.areas.length === AREA.length ? ' disabled' : ''}>+ 그룹 추가</button>
        <button type="button" data-act="manage" aria-pressed="${managing}">${manageLabel(managing)}</button>
        <small>그룹 이름은 표에서 직접 수정합니다. 최대 ${AREA.length}개 그룹, 총 ${MAX_QUESTIONS}문항까지 추가할 수 있습니다. 각 그룹에 한 문항 이상 남겨 주세요.</small>
      </div>
      <table class="rv-q">
        <colgroup><col class="rv-c-no"><col class="rv-c-where"><col></colgroup>
        <thead><tr><th>저장</th><th>검토 위치</th><th>검토 기준 · 평가 문항
          <span id="rv-save-hint">${SAVE_HINT}</span></th></tr></thead>
        ${rows}
      </table>
      <div class="rv-acts">
        <span>${structureSummary(form)}${x.origin ? ' · ' + esc(x.origin) : ''}</span>
        <button type="button" data-act="word">DOCX 저장</button>
      </div>`;
  }

  // 편집기 자체는 그대로 두고 각 문항 아래 검증 결과만 갱신한다.
  function syncCheck(x) {
    const check = x.check;
    const box = root.querySelector('.rv-verify');
    box.hidden = !check;
    const verify = box.querySelector('[data-act="verify"]');
    const display = locationDisplay(check, x.files.length, questionCount(x.form));
    const { running, stage } = display;
    verify.disabled = running || !x.files.length;
    verify.textContent = display.button;
    const rows = new Map(check?.rows?.map((r) => [r.n, r]));
    for (const tr of root.querySelectorAll('[data-result]')) {
      const n = Number(tr.dataset.result);
      const row = rows.get(n);
      const status = rowState(row);
      const { reason, suggestion, previousLocation } = row || {};
      const label = stage && row?.state === 'pending' ? stage : CHECK_LABEL[status];
      const corrected = status === 'matched' && previousLocation != null
        ? `자동 보정 · ${previousLocation || '빈칸'} → ${questionRow(x.form, n)?.[0]}` : '';
      const sig = JSON.stringify([!!check, label, corrected, reason, suggestion, running && !!suggestion]);
      if (tr.dataset.sig === sig) continue;
      tr.hidden = !check;
      tr.dataset.sig = sig;
      tr.dataset.state = status;
      const apply = suggestion && !running ? `<button type="button" data-act="suggest" data-n="${n}"
        aria-label="${n}번 검토 위치에 ‘${esc(suggestion)}’ 적용">‘${esc(suggestion)}’ 적용</button>` : '';
      tr.querySelector('.rv-result').innerHTML = check
        ? `<strong>${label}</strong>${corrected ? `<span>${esc(corrected)}</span>` : ''}<span>${esc(reason)}</span>${apply}` : '';
    }
    const summary = [display.heading, display.detail].filter(Boolean).join(' · ');
    for (const [key, text] of Object.entries({ summary, note: !running && check?.note, spread: check?.spread })) {
      const el = box.querySelector(`[data-${key}]`);
      if (el.textContent !== (text || '')) el.textContent = text || '';
    }
  }

  // 입력한 값이 패널에 반영되기 전에는 이전 제안과 집계를 쓰지 않는다.
  function invalidate(x, a, n) {
    const no = questionNumber(x.form, a, n);
    const rows = x.check.rows.filter(r => r.n !== no);
    x.check = { ...x.check, note: '', spread: '', rows, checked: rows.filter(r => r.checked).length,
      status: x.check.busy ? 'running' : 'pending' };
  }

  function paint() {
    if (!state) {
      page.innerHTML = `<p class="rv-status${note ? ' bad' : ''}" role="status">${esc(note || '사이드 패널에서 문항을 불러오는 중입니다.')}</p>`;
      return;
    }
    if (!current()?.form) pick = state.works.find((x) => x.form)?.id || '';
    const x = current();
    if (!x) doc.title = '문항 검토 — ' + state.card;
    const sig = JSON.stringify([pick, x?.reportType, x?.version, x?.form?.areas.map(([, rows]) => rows.length), state.works.map((w) => [w.id, w.no, !!w.form, w.origin, w.files.map((f) => [f.key, f.name])])]);
    const status = note || state.why || state.message;
    const bad = !!note || (!state.why && state.bad);
    if (sig !== shape || !root.querySelector('.rv-head')) {
      clearReceipt();
      shape = sig;
      page.innerHTML = `<header class="rv-head">
          <div><small>자문의견서 문항 검토</small><h1>${esc(state.card)}</h1></div>
          <span class="rv-live" data-live></span>
        </header>
        <nav class="rv-cases" aria-label="자문 건">${state.works.map((w) =>
          `<button type="button" data-case="${esc(w.id)}" aria-pressed="${w.id === pick}"${w.form ? '' : ' disabled title="아직 문항을 만들지 않은 건 — 자문 파일 탭에서 만듭니다"'}><span data-case-title></span>${w.form ? '<span data-case-mix></span>' : ''}</button>`).join('')}</nav>
        <div class="rv-tools">
          ${x ? '<div class="rv-current"><strong data-current-case></strong><small data-current-guidance></small></div>' : ''}
          <div data-op-library></div>
        </div>
        <fieldset class="rv-body" data-body data-managing="${managing}">${x ? body(x) : '<p class="rv-empty">문항을 만든 건이 없습니다. 자문 파일 탭에서 의견서를 만들어 주세요.</p>'}</fieldset>
        <p class="rv-status" role="status" data-status></p>`;
      library.mount();
    } else if (x) {
      sync(x);
    }
    const heading = root.querySelector('.rv-head h1');
    if (heading.textContent !== state.card) heading.textContent = state.card;
    for (const w of state.works) syncLabels(w);
    if (x) {
      clock.show(root.querySelector('[data-opinion-time]'), x);
      syncCheck(x);
    }
    if (focusAfter && (focusAfter.id !== pick || bad || !editable())) focusAfter = null;
    if (focusAfter && focusAfter.version !== x.version) {
      const { a, i, select } = focusAfter;
      focusAfter = null;
      const el = root.querySelector(i == null ? `[data-f="area"][data-a="${a}"]` :
        `[data-f="question"][data-a="${a}"][data-n="${i}"]`);
      el?.focus();
      if (select) el?.select();
    }
    root.querySelector('[data-body]').disabled = !editable() || !!focusAfter;
    agent.sync();
    const line = root.querySelector('[data-status]');
    line.textContent = status || '';
    line.classList.toggle('bad', bad);
    const badge = root.querySelector('[data-live]');
    badge.textContent = !live ? '연결 끊김' : state.editable ? '패널과 연결됨' : '고칠 수 없음';
    badge.className = 'rv-live' + (!live ? ' off' : state.editable ? '' : ' wait');
  }

  // 패널 응답보다 앞서 입력한 값도 검토 기준·인용과 일치시킨다.
  function reflect(form, f, a, n, value) {
    if (f === 'title' || f === 'scope' || f === 'imo') form[f] = value;
    else if (f === 'area') form.areas[a][0] = value;
    else form.areas[a][1][n][f === 'location' ? 0 : 1] = value;
  }

  /** 포커스가 있는 위치는 보정 전 값이 그대로일 때만 갱신하고 선택 범위를 복원한다. */
  function sync(x) {
    let renamed = false;
    for (const el of root.querySelectorAll('[data-body] [data-f]')) {
      const { f, a, n } = el.dataset;
      const v = valueOf(x.form, f, a == null ? null : Number(a), n == null ? null : Number(n));
      // 다른 창에서 수정할 때도 탭의 activeElement는 마지막 입력 칸으로 남는다.
      if (el === doc.activeElement && (f !== 'question' || doc.hasFocus())) {
        if (f === 'imo' || el.value === v) continue;
        const row = f === 'location' && x.check?.rows?.find(r => r.n === questionNumber(x.form, Number(a), Number(n)));
        if (f === 'location' && row?.state === 'matched' && row.previousLocation === el.value) {
          const { selectionStart, selectionEnd, selectionDirection } = el;
          el.value = v;
          el.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
          mark(el);
        } else {
          reflect(x.form, f, a, n, el.value);
          if (n != null && x.check) invalidate(x, Number(a), Number(n));
        }
        continue;
      }
      if (f === 'imo') el.checked = !!v;
      else if (el.value !== v) {
        el.value = v;
        if (f === 'area') renamed = true;
        mark(el);
      }
    }
    if (renamed) syncGroupNames(x.form);
    const warn = x.warning || '';
    const p = root.querySelector('[data-warning]');
    p.hidden = !warn;
    p.textContent = warn;
  }

  function mark(el) {
    if (receipt && el.dataset.f === 'question' && el.closest('tr').contains(receipt)) clearReceipt();
    if (el.dataset.f === 'question') library.sync(el.closest('tr'));
    const why = fieldProblem(el.dataset.f, el.value);
    el.classList.toggle('bad', !!why);
    if (why) el.title = why;
    else el.removeAttribute('title');
  }

  function onEdit(e) {
    const el = e.target.closest?.('[data-body] [data-f]');
    const x = current();
    if (!el || !x?.form || !editable()) return;
    const { f } = el.dataset;
    const a = el.dataset.a == null ? null : Number(el.dataset.a);
    const n = el.dataset.n == null ? null : Number(el.dataset.n);
    const value = f === 'imo' ? el.checked : el.value;
    reflect(x.form, f, a, n, value);
    if (f !== 'imo') mark(el);
    if (f === 'area') syncGroupNames(x.form);
    if (f === 'title' || f === 'location' || f === 'area' || (f === 'question' && !standardLayout(x.form))) syncLabels(x);
    if (x.check && n != null) {
      invalidate(x, a, n);
      syncCheck(x);
    }
    agent.sync();
    send({ op: 'set', id: x.id, ...versionOf(x), field: f, area: a, num: n, value });
  }

  function restructure(el) {
    const x = current();
    if (!x?.form || !editable() || focusAfter || el.disabled) return;
    const action = el.dataset.structure;
    const a = Number(el.dataset.a), i = Number(el.dataset.i);
    const groups = x.form.areas;
    const rows = groups[a]?.[1];
    const msg = { op: 'structure', id: x.id, version: x.version, action };
    if (Number.isInteger(a)) msg.a = a;
    if (Number.isInteger(i)) msg.i = i;
    const focus = { id: x.id, version: x.version, a: msg.a, i: msg.i };
    switch (action) {
      case 'addArea': focus.a = groups.length; focus.select = true; break;
      case 'areaUp': focus.a--; break;
      case 'areaDown': focus.a++; break;
      case 'removeArea':
        if (!confirm(`‘${groups[a][0]}’ 그룹과 문항 ${rows.length}개를 모두 삭제할까요?`)) return;
        focus.a = Math.min(a, groups.length - 2);
        break;
      case 'addQuestion': focus.i = rows.length; break;
      case 'questionUp': focus.i--; break;
      case 'questionDown': focus.i++; break;
      case 'removeQuestion':
        if (!confirm(`${questionNumber(x.form, a, i)}번 문항과 검토 위치를 삭제할까요?\n\n${rows[i][1]}`)) return;
        focus.i = Math.min(i, rows.length - 2);
        break;
      case 'moveQuestion':
        if (!el.value) return;
        focus.a = msg.to = Number(el.value);
        focus.i = groups[msg.to][1].length;
        break;
      default: return;
    }
    focusAfter = focus;
    root.querySelector('[data-body]').disabled = true;
    send(msg);
  }

  root.addEventListener('input', (e) => { if (e.target.dataset?.f !== 'imo') onEdit(e); });
  root.addEventListener('change', (e) => {
    if (e.target.dataset?.f === 'imo') onEdit(e);
    if (e.target.dataset?.structure === 'moveQuestion') restructure(e.target);
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    const row = e.target.closest?.('tr[data-quote], tr[data-result]');
    if (row && editable() && !focusAfter && (!b || b.matches('.rv-criterion')) && !e.target.closest('.rv-order, .rv-no')) {
      return agent.cite(Number(row.dataset.quote || row.dataset.result), !!b);
    }
    if (!b || b.disabled) return;
    const x = current();
    if (b.dataset.case) {
      pick = b.dataset.case;
      shape = '';
      paint();
      return;
    }
    if (!x || !editable()) return;
    if (b.dataset.structure) return restructure(b);
    if (b.dataset.act === 'manage') {
      managing = !managing;
      b.setAttribute('aria-pressed', String(managing));
      b.textContent = manageLabel(managing);
      root.querySelector('[data-body]').dataset.managing = String(managing);
      return;
    }
    if (b.dataset.act === 'saveQuestion') {
      const n = Number(b.dataset.n);
      if (b.getAttribute('aria-pressed') === 'true') return library.unsave(b).then(result => saved({ id: x.id, n, ...result }));
      return requestSave(x.id, n);
    }
    if (b.dataset.act === 'verify' && x.check && !x.check.busy) {
      b.disabled = true;
      return send({ op: 'verify', id: x.id, ...versionOf(x) });
    }
    if (b.dataset.act === 'suggest') {
      const n = Number(b.dataset.n);
      const suggestion = x.check?.rows?.find((r) => r.n === n)?.suggestion;
      if (suggestion) send({ op: 'suggest', id: x.id, n, suggestion, ...versionOf(x) });
      return;
    }
    if (b.dataset.open) return send({ op: 'open', id: x.id, key: b.dataset.open, ...versionOf(x) });
    if (b.dataset.act === 'word') return send({ op: 'word', id: x.id, ...versionOf(x) });
    if (b.dataset.act === 'redo') {
      const reportType = root.querySelector('[data-report-type]').value;
      const scopes = guidanceScopes(x);
      const message = [
        `[자문${x.no}] ${caseName(x)} · ${REPORT_TYPES[reportType]} · ${questionMix(x.files.length)}`,
        x.files.length ? `Claude가 원본 파일 ${x.files.length}개를 다시 읽어 문항을 만듭니다.` : '본문 없이 기본 문항을 만듭니다.',
        scopes && '함께 보낼 참고 지식·작성 지시 · ' + scopes,
        ...x.files.map((f, i) => `${fileTag(x, i) || '•'} ${f.name}`),
        '직접 수정한 내용을 포함해 기존 문항을 기본 구성(5개 그룹, 25문항)으로 교체할까요?',
      ].filter(Boolean).join('\n');
      if (confirm(message)) {
        send({ op: 'redo', id: x.id, reportType, ...versionOf(x) });
      }
    }
  });

  paint();
  send({ op: 'hello' });
  return { state: () => state, port };
}
