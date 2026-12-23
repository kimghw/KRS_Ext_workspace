// 「자문 파일」 안의 문항 편집기. 문항과 함께 건별 DOCX 및 통합 HTML 첨부를 갱신한다.
// 답변과 서명은 새 탭 또는 내려받은 통합본에서 자문위원이 직접 작성한다.
// `탭에서 검토` 는 사이드 패널 왼쪽 브라우저 탭에 문항 검토 화면(opinionreview.html · src/opinionreview.js)을 연다 — 그 탭은 포트로 이 상자에 붙어
// 같은 문항을 고친다(2026-12-15 "이건 왼쪽 탭에서 수정검토할 수 있게 해줘,"). 문항의 주인은 늘 패널이다 — 탭은 보이고 고친 칸을 보낼 뿐.
import { opinionJobs, prepareOpinion, exportOpinion, buildOpinionFiles } from './src/opinion.js';
import { consultReportTitle } from './src/gongmun.js';
import { syncOpinionFiles } from './src/opinionfiles.js';
import { OPINION_GUIDANCE_LIMIT, OPINION_LIMITS, docTag, limitOpinionGuidance, locationLimit, questionLabel } from './src/opiniondraft.js';
import { REPORT_TYPES, kindOf, questionMix } from './src/opinioncriteria.js';
import { createLocationChecks } from './src/opinionchecks.js';
import { opinionClock } from './src/opiniontime.js';
import { AREA, changeStructure, questionCount, questionNumber, questionIndex, questionRow, structureSummary } from './src/opinionstructure.js';
import { locationDisplay } from './src/opinionreview.js';
import { answerOpinion, reviewCitation } from './src/opinionanswer.js';

// 배분은 문항 수정 때마다 다시 세므로 최초 생성 당시의 배분 경고는 중복 표시하지 않는다.
const warningOf = opinion => (opinion?.warning || '').replace(/(?: · )?문서별 문항이 공통 .*?검토 위치와 문항을 확인해 주세요\.$/, '');

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const button = (act, label, cls = '', tip = '') => `<button type="button" class="small ${cls}" data-op="${act}"${tip ? ` title="${tip}"` : ''}>${label}</button>`;
const knownType = type => typeof type === 'string' && Object.hasOwn(REPORT_TYPES, type);
const currentType = opinion => knownType(opinion?.reportType) && opinion.reportType !== 'auto' ? opinion.reportType : '';
const typeSelect = (job, choice) => {
  const guess = kindOf([job.work.report, job.work.topic].filter(Boolean).join(' '));
  const tip = guess !== 'other' ? ` title="제목과 검토 범위로 예상한 유형 · ${esc(REPORT_TYPES[guess])}"` : '';
  return `<select data-op="reportType" data-index="${job.no - 1}" aria-label="자문${job.no} 새 문항의 보고서 유형">` +
    Object.entries(REPORT_TYPES).map(([key, label]) =>
      `<option value="${key}"${key === 'auto' ? tip : ''}${choice === key ? ' selected' : ''}>${esc(label)}</option>`).join('') + '</select>';
};
const input = (field, value, label) => `<input type="text" aria-label="${label}" data-op-field="${field}" autocomplete="off" maxlength="${OPINION_LIMITS[field]}" value="${esc(value)}">`;
const since = t => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? s + '초' : Math.floor(s / 60) + '분 ' + String(s % 60).padStart(2, '0') + '초';
};
// 문항을 만드는 동안 칸 머리 바로 아래 띠 — 도는 표시 · 지금 단계 · 흐른 시간(초마다). 2026-12-15 "자문의견을 만들고 있는지 어쩐지 알 수가 없다".
// 단계 글은 aria-live 로만 알린다 — role="status" 는 맨 아래 상태 줄(status())의 자리다.
const progressHtml = task => `<div class="gmo-progress"><span class="gmo-spin" aria-hidden="true"></span>`
  + `<span class="gmo-step" aria-live="polite">${esc(task.step || '의견서를 준비하고 있습니다')}</span>`
  + `<span class="gmo-time" data-op-elapsed title="흐른 시간">${since(task.started)}</span></div>`;

const jobTitle = j => j.opinion?.form.title || consultReportTitle(j.work.report) || j.work.topic || j.files[0]?.name || '제목 없음';
const fileTag = (j, i) => docTag(j.no, i + 1, j.files.length);
const jobDescription = j => [`[자문${j.no}] ${jobTitle(j)}`, ...j.files.map((f, i) => `${fileTag(j, i)} · ${f.name}`)].join('\n');

// 편집 가능한 제목과 달리 원본 파일명은 그대로 둔다. 작업 대상은 미작성 건도 미리 고를 수 있다.
function targetHtml(jobs, selected) {
  const job = jobs[selected];
  const options = jobs.map((j, i) => `<option value="${i}"${i === selected ? ' selected' : ''}>[자문${j.no}] ${esc(jobTitle(j))}${j.opinion ? '' : ' · 미작성'}</option>`);
  const title = consultReportTitle(job.work.report) || job.work.topic || jobTitle(job);
  const showTitle = job.files.length && !job.files.some(f => consultReportTitle(f.name) === title);
  const files = job.files.map((f, i) => `<div class="gmo-source">
    <span>${job.files.length === 1 ? '원본' : fileTag(job, i)}</span>
    <button type="button" data-op="source" data-key="${esc(f.key)}" title="원본 열기">${esc(f.name)}</button>
  </div>`);
  return `<div class="gmo-target" data-target-id="${esc(job.work.id)}">
    <label>작업 대상<select data-op="case" aria-label="자문의견서 선택" aria-describedby="gmo-sources">${options.join('')}</select></label>
    <div id="gmo-sources" aria-live="polite">
      ${showTitle ? `<div class="gmo-source"><span>건명</span><strong>${esc(title)}</strong></div>` : ''}
      ${files.join('') || `<p>${esc(title)} · 본문 파일 없음</p>`}
    </div>
  </div>`;
}

function guidanceField(job) {
  const field = job ? 'workGuidance' : 'guidance';
  const name = job ? `자문${job.no} 전용` : '카드 공통';
  const hint = job ? '이 자문 건에서만 검토할 내용이나 용어를 적어 주세요.' : '모든 자문 건에 함께 적용할 내용을 적어 주세요.';
  return `<div class="gmo-note-field">
    <div class="gmo-line"><label for="gmo-${field}">${name}</label><span data-guidance-length="${field}"></span>
      <button type="button" class="small ghost" data-op="${job ? 'clearWorkGuidance' : 'clearGuidance'}" aria-label="${name} 지시 지우기">지우기</button></div>
    <textarea id="gmo-${field}" data-op="${field}" rows="2" maxlength="${OPINION_GUIDANCE_LIMIT}" aria-describedby="gmo-notes-help" placeholder="${hint}"></textarea>
  </div>`;
}

function editor(form, area, documentCount) {
  const [heading, questions] = form.areas[area];
  const menu = form.areas.map(([name], i) => `<option value="${i}"${i === area ? ' selected' : ''}>${AREA[i]}. ${esc(name)}</option>`).join('');
  return `<div class="gmo-editor">
    <label>제목${input('title', form.title, '의견서 제목')}</label>
    <label>검토 범위${input('scope', form.scope, '검토 범위')}</label>
    <label class="gmo-check"><input type="checkbox" data-op-field="imo"${form.imo ? ' checked' : ''}>IMO 정보문서 제출 의견 추가</label>
    <select data-op="area" aria-label="편집할 평가 영역">${menu}</select>
    <label>영역 이름${input('area', heading, '평가 영역 이름')}</label>
    <div class="gmo-grid"><span></span><span>검토 위치</span><span>평가 문항</span>
      ${questions.map(([location, question], i) => {
        const n = questionNumber(form, area, i);
        return `<span class="gmc-no">${n}</span><textarea rows="2" aria-label="${n}번 검토 위치" data-op-field="location" data-num="${i}" maxlength="${locationLimit(documentCount)}">${esc(location)}</textarea>
          <textarea rows="2" aria-label="${n}번 평가 문항" data-op-field="question" data-num="${i}" maxlength="${OPINION_LIMITS.question}">${esc(question)}</textarea>
          <p data-check-row="${n}" hidden></p>`;
      }).join('')}
    </div>
    <div class="gmo-line"><span>${structureSummary(form)}</span>${button('review', '그룹·문항 구성', 'ghost', '검토 탭에서 그룹과 문항을 추가하거나 옮기고 삭제합니다.')}</div>
  </div>`;
}

/** 작업을 바꾼 뒤 도착한 답은 버린다. 건을 추가하면 새 건만 채워 나머지 건에서 편집한 문항은 유지한다. */
export function createOpinionBox({ panel, current, save, started = () => {}, ask, askLocation, askAnswer, download, open = () => {} }) {
  const clock = opinionClock(panel);
  let owner, host, shape, message = '', error = false, busy = null;
  let selected = 0, selectedId = '', area = 0, editing = false, bodies = true;
  // 번호는 삭제·재정렬로 달라질 수 있다. 같은 건을 계속 편집하도록 ID를 함께 기억한다.
  function selectJob(index) {
    const id = owner.works[index].id;
    if (id !== selectedId) area = 0;
    selectedId = id;
    selected = index;
  }
  let pendingBuild = null, timer, buildError = '', ticker;
  // 선택은 새로 작성할 때만 쓴다. 건을 옮기거나 화면을 다시 그려도 다른 건으로 옮겨 가지 않는다.
  const typeChoices = new WeakMap();
  const choiceOf = job => typeChoices.get(job.work) || currentType(job.opinion) || 'auto';
  // 검토 탭 — 토큰 하나가 자문 카드(작업) 하나. 패널이 닫히면 포트가 끊기고 탭은 고치지 못한다고 보인다.
  const reviews = new Map();
  // 검토 탭에서 교체를 확인하는 사이에 같은 건의 양식을 새로 만든 경우를 구별한다.
  const formVersions = new WeakMap();
  function formVersion(form) {
    if (!form) return '';
    if (!formVersions.has(form)) formVersions.set(form, crypto.randomUUID());
    return formVersions.get(form);
  }
  let pushTimer, refreshTimer;
  const runtime = globalThis.chrome?.runtime;
  runtime?.onConnect?.addListener(connectReview);
  const checkOptions = {
    sources: () => (current()?.files || []).filter(f => f.consult === 'works'),
    ask: askLocation,
    progress: (job, count, phase) => {
      if (busy?.preparing && busy.work === job.work.id) {
        busy.step = `[자문${job.no}] ${count}문항의 ` + (phase === 'final'
          ? '대체 위치를 최종 검증하고 있습니다' : '대체 위치를 원문에서 찾고 있습니다');
        const label = host?.querySelector('.gmo-step');
        if (label) label.textContent = busy.step;
      }
      paintCheck();
      notify();
    },
  };
  const checks = createLocationChecks({
    ...checkOptions,
    currentJob: id => current()?.consult === owner && owner ? opinionJobs(owner).find(j => j.work.id === id) : null,
    changed: (job, corrected) => {
      if (corrected.length) {
        // 자동 보정으로 바뀐 위치만 편집기에 반영한다. 입력 이벤트를 다시 일으키지 않는다.
        if (editing && owner.works[selected] === job.work) {
          for (const n of corrected) {
            const at = questionIndex(job.opinion.form, n);
            if (at?.a !== area) continue;
            const num = at.i;
            const input = host?.querySelector(`[data-op-field="location"][data-num="${num}"]`);
            if (input) input.value = job.opinion.form.areas[area][1][num][0];
          }
        }
        owner.opinionDirty = true;
        // 새 문항을 만드는 중이면 생성 작업 끝에서 한 번만 조립한다.
        if (!busy?.preparing && opinionJobs(owner).every(j => j.opinion)) scheduleBuild(0);
      }
      paintCheck();
      save();
      notify();
    },
  });

  function cancelBuild() {
    clearTimeout(timer);
    pendingBuild = null;
    buildError = '';
  }

  function reset(model = null) {
    clock.stop();
    checks.reset();
    notify();
    cancelBuild();
    clearTimeout(refreshTimer);
    clearInterval(ticker);
    owner = model;
    host = shape = busy = null;
    selected = area = 0;
    selectedId = '';
    editing = error = false;
    message = '';
    bodies = true;
  }

  function attachmentIssue() {
    const m = current()?.consult;
    if (!m) return '';
    if (m === owner && busy?.preparing) return '자문의견서 문항을 준비하고 있습니다.';
    const generated = m.files.filter(f => f.opinionFor);
    if (!m.opinionDirty && !generated.length) return '';
    const jobs = opinionJobs(m);
    if (jobs.some(j => !j.opinion)) return '자문 파일에서 변경된 건의 의견서를 만들어 주세요.';
    if (m === owner && buildError) return '자문 파일에서 의견서를 확인해 주세요. ' + buildError;
    if (m.opinionDirty || (m === owner && pendingBuild)) return '자문의견서 첨부를 갱신하고 있습니다.';
    if (m === owner && checks.correcting()) return '자문의견서 검토 위치를 확인하고 있습니다.';
    return '';
  }

  // 입력 중에는 편집기와 커서를 유지하고, 마지막 수정 내용으로 만든 파일만 반영한다.
  function status(text, bad = false) {
    message = text;
    error = bad;
    const line = host?.querySelector('[role="status"]');
    if (line) {
      line.textContent = text;
      line.classList.toggle('bad', bad);
    }
    const retry = host?.querySelector('[data-op="retry"]');
    if (retry) retry.hidden = !buildError;
    notify();
  }

  function scheduleBuild(delay = 450, restoreKey) {
    cancelBuild();
    const w = current();
    const m = owner;
    const token = pendingBuild = {};
    m.opinionDirty = true;
    status('DOCX와 통합 HTML을 첨부에 반영하고 있습니다…');
    const run = async () => {
      const active = () => token === pendingBuild && current() === w && w.consult === m;
      if (!active()) return;
      const jobs = opinionJobs(m);
      const files = w.files, seq = m.seq;
      try {
        const output = jobs.length ? await buildOpinionFiles(jobs) : undefined;
        if (!active()) return;
        const updated = await syncOpinionFiles(w, jobs, output, restoreKey);
        if (!active()) return;
        const latest = opinionJobs(m);
        if (w.files !== files || seq !== m.seq || latest.length !== jobs.length ||
            latest.some((job, i) => job.work !== jobs[i].work || job.key !== jobs[i].key)) {
          pendingBuild = null;
          if (latest.every(j => j.opinion)) scheduleBuild(450, restoreKey);
          else status('자문 건이 바뀌었습니다. 변경된 건의 의견서를 만들어 주세요.');
          return;
        }
        w.files = updated.files;
        m.files = updated.rows;
        m.seq = updated.seq;
        delete m.opinionDirty;
        pendingBuild = null;
        const custom = m.files.filter(f => f.opinionFor && f.custom).length;
        status('건별 DOCX와 통합 HTML을 첨부에 반영했습니다.' + (custom ? ' 직접 교체한 파일 ' + custom + '개는 유지했습니다.' : ''));
        save({ files: true });
      } catch (err) {
        if (!active()) return;
        pendingBuild = null;
        buildError = err?.message || '첨부를 갱신하지 못했습니다.';
        status(buildError, true);
        save();
      }
    };
    if (delay) timer = setTimeout(run, delay);
    else return run();
  }

  function restore(row) {
    if (busy || pendingBuild || current()?.consult !== owner || !owner.files.includes(row)) return;
    if (opinionJobs(owner).some(j => !j.opinion)) return status('변경된 건의 의견서를 먼저 만들어 주세요.', true);
    const task = scheduleBuild(0, row.key);
    save();
    return task;
  }

  function paint(force = false) {
    draw(force);
    if (!busy && owner && host && current()?.files && checks.resume(opinionJobs(owner))) paintCheck();
    markRow();
    notify();
  }

  // 입력 중 위치 대조가 끝나도 편집기와 커서는 그대로 둔다.
  function paintCheck() {
    const box = host?.querySelector('[data-location-check]');
    if (!box || !owner) return;
    const jobs = opinionJobs(owner);
    const job = jobs[selected];
    if (!job?.opinion) return;
    const states = jobs.map(j => checks.state(j));
    const { rows, note, spread } = states[selected];
    const view = locationDisplay(states[selected], job.files.length, questionCount(job.opinion.form));
    const { running, issues } = view;
    const others = states.flatMap((s, i) => i !== selected && s?.busy ? [i + 1] : []);
    const errors = states.flatMap((s, i) => i !== selected && s?.rows.some(r => r.state === 'error') ? [i + 1] : []);
    const summary = box.querySelector('[data-check-text]');
    summary.querySelector('b').textContent = view.heading;
    summary.querySelector('span').textContent = view.detail;
    const verify = box.querySelector('[data-op="verify"]');
    verify.disabled = running || !job.files.length;
    verify.textContent = view.button;
    const info = box.querySelector('[data-check-note]');
    info.textContent = [!running && note, spread,
      others.length && '자문 ' + others.join('·') + '번 검증 중'].filter(Boolean).join(' · ');
    info.hidden = !info.textContent;
    info.classList.toggle('gmo-warn', !!spread || states[selected].status === 'failed');
    const otherIssues = box.querySelector('[data-other-issues]');
    otherIssues.hidden = !errors.length;
    otherIssues.textContent = errors.map(no =>
      '[자문' + no + '] 위치 오류 ' + states[no - 1].rows.filter(r => r.state === 'error').length + '개').join(' · ');
    const details = box.querySelector('[data-check-issues]');
    details.hidden = !issues.length;
    details.querySelector('summary').textContent = `문항별 사유 보기 (${issues.length})`;
    details.querySelector('ul').innerHTML = issues.map(r => {
      const location = questionRow(job.opinion.form, r.n)?.[0];
      return `<li><b>${esc(r.n)}번 · ${view.label(r)} · ${esc(location || '빈칸')}</b><p>${esc(r.reason)}</p></li>`;
    }).join('');
    for (const line of host.querySelectorAll('[data-check-row]')) {
      const r = rows[Number(line.dataset.checkRow) - 1];
      if (!r) { line.hidden = true; continue; }
      line.hidden = r.state === 'matched' && r.previousLocation == null;
      line.classList.toggle('gmo-warn', r.state === 'error');
      line.textContent = r.state === 'matched' ? `자동 보정 · 이전 위치 ‘${r.previousLocation || '빈칸'}’ · 최종 검증 완료` :
        r.state === 'pending' ? (running ? '대조 중…' : '미검증') :
        view.label(r) + ' · ' + r.reason;
      if (r.suggestion && !running) {
        const b = panel.ownerDocument.createElement('button');
        b.type = 'button';
        b.className = 'small ghost';
        b.dataset.suggest = r.n;
        b.dataset.value = r.suggestion;
        b.textContent = '‘' + r.suggestion + '’ 적용';
        line.append(b);
      }
    }
  }

  /** 문항을 만드는 건의 줄(자문 파일 탭)에 표시 — 그 줄의 의견서 아이콘이 돈다. 줄은 상자 밖(panel)에 있어 그릴 때마다 다시 붙인다. */
  function markRow() {
    const id = busy?.preparing ? busy.work : null;
    const jobs = owner ? opinionJobs(owner) : [];
    for (const li of panel.querySelectorAll('li.gmc-item[data-work]')) {
      const job = jobs.find(j => j.work.id === li.dataset.work);
      clock.show(li.querySelector('[data-opinion-time]'), job?.opinion);
      const on = li.dataset.work === id;
      li.classList.toggle('gmo-working', on);
      if (on) li.setAttribute('aria-busy', 'true');
      else li.removeAttribute('aria-busy');
    }
  }

  /** 흐른 시간만 초마다 고친다 — 상자를 다시 그리지 않으니 펼친 편집기·선택이 흔들리지 않는다. */
  function ticking(task) {
    clearInterval(ticker);
    ticker = setInterval(() => {
      if (busy !== task || !task.preparing) return void clearInterval(ticker);
      const span = host?.querySelector('[data-op-elapsed]');
      if (span) span.textContent = since(task.started);
    }, 1000);
  }

  // 지시를 고쳐도 이미 만든 문항과 배포용 첨부는 바꾸지 않는다. 입력 중인 칸도 다시 그리지 않는다.
  function syncGuidance() {
    function sync(field, value = '') {
      const input = host.querySelector(`[data-op="${field}"]`);
      if (input.value !== value) input.value = value;
      const wrap = input.closest('.gmo-note-field');
      wrap.querySelector('[data-guidance-length]').textContent = `${value.length} / ${OPINION_GUIDANCE_LIMIT}자`;
      wrap.querySelector('button').hidden = !value;
      return value.split('\n').filter(line => line.trim()).length;
    }
    const local = sync('workGuidance', owner.works[selected].opinionGuidance);
    const common = sync('guidance', owner.opinionGuidance);
    host.querySelector('[data-guidance-count]').textContent = `자문${selected + 1} 전용 ${local}개 · 공통 ${common}개`;
  }

  function setGuidance(field, text) {
    if (busy || !owner || current()?.consult !== owner || owner.works[selected]?.id !== selectedId) return;
    const target = field === 'workGuidance' ? owner.works[selected] : owner;
    const value = limitOpinionGuidance(text);
    if (value) target.opinionGuidance = value;
    else delete target.opinionGuidance;
    syncGuidance();
    save();
    notify();
  }

  function draw(force) {
    const next = panel.querySelector('[data-opinions]');
    const w = current();
    const model = w?.consult;
    // 개인 동기화는 같은 카드도 새 객체로 복원한다. 검토 탭만 새 작업에 잇고, 진행 중인 요청의 객체·양식 검사는 그대로 둔다.
    if (w?.card?.id) {
      for (const r of reviews.values()) if (r.w.card?.id === w.card.id) r.w = w;
    }
    if (owner !== model) reset(model);
    if (!model) return;
    if (!model.works.length) {
      selectedId = '';
      // 마지막 건을 지우면 따로 남은 자동 첨부도 뺀다. 보고서와 사용자가 올린 다른 파일은 남긴다.
      if (host) {
        host = shape = null;
        buildError = '';
      }
      if (current().files && !busy && !pendingBuild && !buildError &&
          (model.opinionDirty || model.files.some(f => f.opinionFor))) scheduleBuild(0);
      return;
    }
    if (!next) return;
    const jobs = opinionJobs(model);
    const pending = jobs.filter(j => !j.opinion);
    const ready = !pending.length;
    // 문항만 저장했던 예전 카드, 패널을 닫아 첨부 갱신을 끝내지 못한 카드도 복구한다.
    const attached = model.files.filter(f => f.opinionFor);
    if (ready && !busy && !pendingBuild && !buildError && current().files &&
        (model.opinionDirty || !attached.some(f => f.opinionFor === 'all') ||
          attached.length !== jobs.length + 1 || jobs.some(j => !attached.some(f => f.opinionFor === j.work.id)))) {
      scheduleBuild();
    }
    const count = jobs.reduce((n, j) => n + j.files.length, 0);
    const sig = JSON.stringify(jobs.map(j => [j.work.id, j.key, j.files.map(f => f.name), j.opinion?.origin, j.opinion?.reportType, formVersion(j.opinion?.form), j.word?.key, j.html?.key]));
    if (!force && host === next && shape === sig) return;
    if (shape !== sig && !busy && !pendingBuild && !buildError) message = '';
    const guidanceOpen = host?.querySelector('.gmo-notes')?.open ?? !ready;
    shape = sig;
    host = next;
    const at = jobs.findIndex(j => j.work.id === selectedId);
    selectJob(at >= 0 ? at : Math.max(0, jobs.findIndex(j => j.opinion)));
    const active = jobs[selected].opinion;
    if (!active?.form.areas[area]) area = 0;
    const paired = pending.filter(j => j.word || j.html).length;
    const changed = pending.filter(j => j.work.opinion?.form && j.files.length);
    const warnings = jobs.map((j, i) => warningOf(j.opinion) ? i + 1 : 0).filter(Boolean);
    const buttonText = paired === pending.length ? '기존 양식 불러오기' : pending.length === jobs.length ? (pending.length > 1 ? `전체 ${pending.length}건 만들기` : '의견서 만들기') : '남은 ' + pending.length + '건 만들기';
    const hint = changed.length ? '직접 고친 문항을 보존하려면 위에서 기존 문항 유지·재검증을 선택하세요. 아래에서 새로 만들면 이전 문항이 교체됩니다.'
      : paired === pending.length ? '기존 양식을 불러오면 원래 문항과 검토 위치를 유지합니다.'
      : !count ? '본문 없이 기본 문항으로 시작합니다. 제목과 문항을 직접 편집할 수 있습니다.'
      : (paired ? '기존 양식 ' + paired + '건을 불러오고 나머지는 ' : '') + 'Claude로 본문을 읽어 문항을 만듭니다. 직접 편집하려면 기본 문항을 선택하세요.';
    host.innerHTML = `<fieldset class="gmo-box"${busy ? ' disabled' : ''}>
      <div class="gmo-line"><strong>자문의견서</strong><span>${ready ? 'DOCX ' + jobs.length + '부 · 통합 HTML 1개' : '기본 25문항 · 100점'}</span></div>
      ${targetHtml(jobs, selected)}
      ${busy?.preparing ? progressHtml(busy) : ''}
      <details class="gmo-guidance">
        <summary>기본 작성 지침 · ${questionMix(jobs[selected].files.length)}</summary>
        <p>한 건에 문서가 두 개면 영역마다 두 문서에 공통으로 묻는 질문 3개, 첫 문서와 둘째 문서에 각각 묻는 질문 1개씩을 둡니다. 공통 문항은 전체의 60%입니다.</p>
        <p>맞춤 문항은 보고서에 맞춰 한 가지 기준만 간결하게 묻습니다. 근거 제시, 내용의 일관성과 현장 활용성을 중심으로 평가합니다. 표·조항 번호는 검토 위치에 표시합니다.</p>
        <p>구성·일관성·가독성·편집을 묻는 21~24번은 보고서 전체를 검토합니다. ‘참고’에 표시한 쪽이나 도표부터 살펴보세요.</p>
        <p>예시 질문　지침의 적용 대상과 예외 사항을 명확하게 구분했는가?</p>
        <p>검토 위치는 보고서에 인쇄된 쪽수와 표·절 번호로 적습니다. 예를 들어 18쪽 표 6-7처럼 씁니다. 쪽수가 없으면 실제 표나 절 번호를 씁니다.</p>
        <p>같은 지침을 나눈 두 편을 함께 작성할 때 화재 탐지와 비상 대응 편은 3·6·17·19번을 적용 범위, 탐지 설비, 대응 방안, 훈련에 맞춥니다.</p>
      </details>
      <details class="gmo-guidance gmo-notes"${guidanceOpen ? ' open' : ''}>
        <summary>참고 지식·작성 지시 <span data-guidance-count></span></summary>
        ${guidanceField(jobs[selected])}
        ${guidanceField(null)}
        <p id="gmo-notes-help">한 줄에 하나씩 입력하세요. Claude로 새로 작성할 때 이 건의 전용 지시와 공통 지시를 함께 반영합니다. 기존 양식과 기본 문항에는 적용되지 않습니다.</p>
      </details>
      ${changed.map(j => `<div class="gmo-line"><span>자문${j.no} · ${esc(jobTitle(j))} · 자료 또는 검토 범위 변경</span>
        <button type="button" class="small ghost" data-op="reuse" data-index="${j.no - 1}" title="기존 질문과 위치를 유지하고 변경된 본문을 Claude로 대조합니다.">기존 문항 유지·재검증</button></div>`).join('')}
      ${!ready ? `<div class="gmo-types" role="group" aria-label="미작성 건별 보고서 유형">${pending.map(j => {
        const label = esc('자문' + j.no + ' · ' + jobTitle(j));
        return `<div class="gmo-type"${j.no === selected + 1 ? ' aria-current="true"' : ''}><span title="${label}">${label}</span>${typeSelect(j, choiceOf(j))}
          ${j.word || j.html || (pending.length > 1 && j.files.length) ? `<button type="button" class="small ghost" data-op="one" data-index="${j.no - 1}" title="자문${j.no}의 본문과 선택한 유형으로 문항을 만듭니다.">${j.word || j.html ? '새로 작성' : '이 건만 작성'}</button>` : ''}</div>`;
      }).join('')}</div>
        <p>${hint}</p>
        ${paired ? '<p>기존 양식에는 유형 선택이 적용되지 않습니다. 선택한 유형으로 만들려면 해당 건의 ‘새로 작성’을 누르세요.</p>' : ''}
        <div class="gmo-line">${count ? button('auto', buttonText, 'primary') : ''}${button('manual', '기본 문항으로 시작', count ? 'ghost' : 'primary')}</div>` : ''}
      ${warnings.length ? `<p class="gmo-warn">자문 ${warnings.join('·')}번은 문항과 검토 위치를 확인해 주세요.</p>` : ''}
      ${active ? `<div class="gmo-pick">
        <strong>자문${selected + 1}</strong>
        ${button('edit', editing ? '편집 닫기' : '문항 수정')}${button('review', '탭에서 검토')}${button('word', 'DOCX 저장')}</div>
        <div class="gmo-type"><span data-current-type>현재 · ${esc(REPORT_TYPES[currentType(active)] || '기존 양식')}<time data-opinion-time hidden></time></span>
          ${typeSelect(jobs[selected], choiceOf(jobs[selected]))}
          ${button('redo', '새 기준으로 작성', 'ghost', '확인 후 이 건의 기존 문항을 선택한 유형의 새 문항으로 교체합니다.')}</div>
        ${warningOf(active) ? `<p class="gmo-warn">${esc(warningOf(active))}</p>` : ''}
        <div class="gmo-locations" data-location-check>
          <div class="gmo-line"><span data-check-text aria-live="polite"><b></b> <span></span></span>
          ${button('verify', '검증 시작', 'ghost', '이 건의 원문과 질문을 Claude로 대조하고 최종 검증된 위치만 자동 보정합니다.')}</div>
          <p data-check-note hidden></p>
          <p class="gmo-warn" data-other-issues hidden></p>
          <details data-check-issues hidden><summary></summary><ul></ul></details>
        </div>
        ${editing ? editor(active.form, area, jobs[selected].files.length) : ''}` : ''}
      ${ready ? `<div class="gmo-line gmo-export">
        <span class="gmo-export-label">결과물 확인</span>
        ${button('web', '위원 화면 보기', '', '자문위원이 받는 통합 HTML 작성 화면을 새 탭에서 봅니다 — 문항은 여기서 고치지 않습니다(문항 수정 · 탭에서 검토)')}${
          button('html', '통합 HTML 받기', '', '자문위원에게 보낼 통합 HTML 을 내려받습니다')}${
          button('zip', '일괄 ZIP 받기', '', '건별 DOCX 와 통합 HTML(본문 포함을 켜면 본문도)을 ZIP 하나로 내려받습니다')}
        ${count ? `<label class="gmo-check"><input type="checkbox" data-op="bodies"${bodies ? ' checked' : ''}>본문 ${count}개 포함</label>` : ''}
      </div>` : ''}
      <p role="status" class="gmc-status${error ? ' bad' : ''}">${esc(message)}</p>
      <button type="button" class="small" data-op="retry"${ready && buildError ? '' : ' hidden'}>첨부 다시 만들기</button>
    </fieldset>`;
    syncGuidance();
    clock.show(host.querySelector('[data-opinion-time]'), active);
    paintCheck();
  }

  panel.addEventListener('input', e => {
    const t = e.target;
    if (['guidance', 'workGuidance'].includes(t.dataset?.op)) return setGuidance(t.dataset.op, t.value);
    const field = t.dataset?.opField;
    if (!field || busy || current()?.consult !== owner) return;
    const form = owner.works[selected].opinion.form;
    if (field === 'title' || field === 'scope') form[field] = t.value;
    else if (field === 'imo') form.imo = t.checked;
    else if (field === 'area') form.areas[area][0] = t.value;
    else form.areas[area][1][Number(t.dataset.num)][field === 'location' ? 0 : 1] = t.value;
    if (field === 'title') host.querySelector('[data-op="case"]').options[selected].textContent = '[자문' + (selected + 1) + '] ' + t.value;
    if (field === 'area') host.querySelector('[data-op="area"]').options[area].textContent = AREA[area] + '. ' + t.value;
    edited(selected, field, area, Number(t.dataset.num));
  });

  /** 문항을 고친 뒤 — 모든 건이 갖춰졌으면 첨부를 다시 만들고, 아니면 다 만들 때까지 미룬다. 검토 탭에도 알린다. */
  function edited(index, field, a, num) {
    if (field === 'location' || field === 'question') {
      const job = opinionJobs(owner)[index];
      checks.start(job, { edited: questionNumber(job.opinion.form, a, num) });
      paintCheck();
    }
    if (opinionJobs(owner).every(j => j.opinion)) scheduleBuild();
    else owner.opinionDirty = true;
    save();
    notify();
  }
  panel.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset?.op === 'bodies') bodies = t.checked;
    else if (t.dataset?.op === 'reportType' && !busy && owner && current()?.consult === owner) {
      const work = owner.works[Number(t.dataset.index)];
      if (work && knownType(t.value)) typeChoices.set(work, t.value);
    }
    else if (t.dataset?.op === 'case' && !busy && owner && current()?.consult === owner) {
      selectJob(Number(t.value));
      message = '';
      paint(true);
      host.querySelector('[data-op="case"]').focus({ preventScroll: true });
    }
    else if (t.dataset?.op === 'area') { area = Number(t.value); paint(true); }
  });
  panel.addEventListener('click', e => {
    const suggest = e.target.closest('button[data-suggest]');
    if (suggest) return applySuggestion(selected, Number(suggest.dataset.suggest), suggest.dataset.value);
    const act = e.target.closest('button[data-op]')?.dataset.op;
    if (act === 'source') return void open(e.target.closest('button').dataset.key);
    if (act === 'clearGuidance' || act === 'clearWorkGuidance') {
      const field = act === 'clearWorkGuidance' ? 'workGuidance' : 'guidance';
      setGuidance(field, '');
      host?.querySelector(`[data-op="${field}"]`)?.focus();
      return;
    }
    if (act === 'reuse' || act === 'one') return void run(act, Number(e.target.closest('button').dataset.index));
    if (act === 'redo') return void run('one', selected);
    if (act === 'verify') return verify(selected);
    if (act === 'review') return void openReview().catch(err => status(err?.message || '검토 탭을 열지 못했습니다.', true));
    if (act) void run(act);
  });

  function verify(index) {
    if (busy || !owner || current()?.consult !== owner) return;
    const job = opinionJobs(owner)[index];
    if (!job?.opinion || !job.files.length || checks.state(job).busy) return;
    void checks.start(job, { manual: true });
    paintCheck();
    notify();
  }

  function applySuggestion(index, n, value) {
    if (busy || !owner || current()?.consult !== owner) return;
    const job = opinionJobs(owner)[index];
    if (!job || !checks.suggestion(job, n, value)) return notify();
    const at = questionIndex(job.opinion.form, n);
    if (at) edited(index, 'location', at.a, at.i);
    if (index === selected) paint(true);
  }

  /**
   * act 'one' 은 자문 파일 탭 건 줄의 아이콘이다(2026-12-15 "특정 파일에 대해서만 의견서 만들기 … 그 해당 자문건에 대해서").
   * 그 건에 든 파일을 모두 Claude 로 읽어 그 건의 문항만 만든다 — 짝 양식을 불러오지 않고, 다른 건은 건드리지 않는다. 파일이 없으면 기본 문항.
   */
  async function run(act, index = selected, { confirmed = false, reportType } = {}) {
    const w = current();
    if (busy || !w?.consult || w.consult !== owner) return;
    if (act === 'edit') { editing = !editing; paint(true); return; }
    if (act === 'retry') { scheduleBuild(0); save(); return; }
    const jobs = opinionJobs(w.consult);
    const reuse = act === 'reuse';
    const one = act === 'one' || reuse ? jobs[index] : null;
    if (reuse && (!one?.work.opinion?.form || one.opinion || !one.files.length)) return;
    if (act === 'one' && !one) return;
    const confirm = text => panel.ownerDocument.defaultView.confirm(text);
    const guidance = owner.opinionGuidance?.trim();
    if (act === 'auto' || act === 'manual') {
      const replace = jobs.filter(j => !j.opinion && j.work.opinion?.form);
      if (replace.length && !confirm(`${replace.map(jobDescription).join('\n\n')}\n\n자문 ${replace.map(j => j.no).join('·')}번의 기존 문항과 직접 편집한 내용을 교체할까요?`)) return;
    }
    const typeFor = job => knownType(reportType) ? reportType : choiceOf(job);
    if (!reuse && one && !confirmed && (one.work.opinion || one.word || one.html)) {
      const how = one.files.length ? `Claude로 파일 ${one.files.length}개를 읽어 새 문항을 만듭니다.`
        : '본문이 없어 기본 문항으로 만듭니다.';
      const what = one.work.opinion ? '이 건의 기존 문항과 직접 편집한 내용을 기본 구성(5개 그룹, 25문항)으로 교체할까요?' : '기존 양식을 불러오지 않고 새로 작성할까요?';
      const scopes = [guidance && '카드 공통', one.work.opinionGuidance?.trim() && `자문${one.no} 전용`].filter(Boolean);
      const note = scopes.length && one.files.length ? ` ${scopes.join(' · ')} 작성 지시를 함께 보냅니다.` : '';
      if (!confirm(`${jobDescription(one)}\n${REPORT_TYPES[typeFor(one)]} · ${questionMix(one.files.length)}\n${how}${note}\n${what}`)) return;
    }
    const sources = (w.files || []).filter(s => s.consult === 'works');
    // 건 하나만 만들 때는 그 건만 그대로면 된다 — Claude 가 읽는 동안 다른 건을 고쳐도 버리지 않는다.
    const active = () => current() === w && w.consult === owner && (one
      ? owner.works[one.no - 1] === one.work && opinionJobs(owner)[one.no - 1]?.key === one.key
      : owner.works.length === jobs.length && opinionJobs(owner).every((j, i) => j.work === jobs[i].work && j.key === jobs[i].key));
    // 이전 카드로 돌아와도 전환 전에 시작한 요청이 새 편집기를 건드리지 않게 한다.
    const task = busy = {};
    error = false;
    try {
      if (['auto', 'manual', 'one', 'reuse'].includes(act)) {
        task.preparing = true;
        task.started = Date.now();
        message = '';
        ticking(task);
        if (!one) cancelBuild();
        started();
        const todo = one ? [one] : jobs.filter(j => !j.opinion);
        const mode = one ? (one.files.length ? 'redo' : 'manual') : act;
        for (const [i, job] of todo.entries()) {
          selectJob(job.no - 1);
          const head = `[자문${jobs.indexOf(job) + 1}]` + (todo.length > 1 ? ` (${i + 1}/${todo.length})` : '');
          const step = (p = {}) => {
            task.step = head + ' ' + (p.step === 'ask' ? `Claude가 파일 ${p.total}개를 읽고 문항을 만들고 있습니다`
              : p.step === 'read' ? `파일을 읽고 있습니다 (${p.index + 1}/${p.total}) · ${p.name}`
              : mode === 'auto' && (job.word || job.html) ? '기존 양식에서 문항을 불러오고 있습니다'
              : mode === 'manual' || !job.files.length ? '기본 문항을 준비하고 있습니다'
              : `파일 ${job.files.length}개를 읽고 있습니다`);
            task.work = job.work.id;
            if (busy === task) paint(true);
          };
          if (!reuse) step();
          else task.work = job.work.id;
          let material;
          const prior = job.work.opinion;
          const opinion = reuse
            ? { key: job.key, form: prior.form, origin: '기존 문항 유지', warning: '',
              createdAt: prior.createdAt, importedAt: prior.importedAt, ...(currentType(prior) && { reportType: prior.reportType }) }
            : await prepareOpinion(job, sources, { ask, mode, guidance, reportType: typeFor(job), Parser: panel.ownerDocument.defaultView.DOMParser,
              progress: step, onSources: data => { material = data; } });
          if (busy !== task) return;
          if (!active()) { message = '자문 건이 바뀌어 생성을 멈췄습니다.'; return; }
          task.step = head + ((reuse || opinion.origin === '본문 검토') && askLocation
            ? '원문과 각 문항의 검토 위치 및 근거를 재검증하고 있습니다' : 'PC에서 원문과 검토 위치를 대조하고 있습니다');
          // 이미 작성한 건의 새 문항은 별도로 검증한다. 도중에 저장하거나 카드를 바꿔도 원본은 그대로다.
          const replacing = prior?.form && !reuse;
          if (replacing) {
            if (mode === 'auto' && job.files.length && opinion.origin === '기본 문항') {
              throw new Error(head + ' 기존 문항을 유지했습니다. 본문이나 기존 양식을 읽지 못했습니다.');
            }
            const candidate = { ...job, opinion };
            const stillHere = () => busy === task && active() && job.work.opinion === prior && owner.works[job.no - 1] === job.work;
            const trial = createLocationChecks({ ...checkOptions, currentJob: () => stillHere() ? candidate : null, changed: () => {} });
            paint(true);
            await trial.start(candidate, { material });
            if (busy !== task) return;
            if (!stillHere()) { message = '자문 건이 바뀌어 교체를 멈췄습니다.'; return; }
            if (opinion.check?.failed) throw new Error(head + ' 검증을 마치지 못해 기존 문항을 유지했습니다. ' + opinion.check.note);
          }
          checks.cancel(prior);
          job.work.opinion = opinion;
          if (currentType(opinion) && !reuse) typeChoices.delete(job.work);
          owner.opinionDirty = true;
          const verifying = replacing ? null : checks.start(opinionJobs(owner).find(j => j.work === job.work), { material });
          save();
          paint(true);
          await verifying;
          if (busy !== task) return;
          if (!active()) { message = '자문 건이 바뀌어 검증을 멈췄습니다.'; return; }
        }
        task.preparing = false;
        clearInterval(ticker);
        const took = Date.now() - task.started >= 1000 ? `(${since(task.started)})` : '';
        if (one) {
          index = owner.works.indexOf(one.work);
          selectJob(index);
          area = 0;
        } else {
          const firstWarning = jobs.findIndex(j => j.work.opinion.warning || j.work.opinion.check?.rows.some(r => r.state === 'error'));
          selectJob(firstWarning >= 0 ? firstWarning : jobs.indexOf(todo[0]));
          area = 0;
          editing = act === 'manual';
        }
        const made = reuse ? `[자문${index + 1}] 기존 문항을 유지했습니다${took}. 검증 결과를 확인해 주세요.`
          : (todo.length > 1 ? `${todo.length}건의` : `[자문${(one ? index : jobs.indexOf(todo[0])) + 1}]`) + ` 문항을 만들었습니다${took}.`;
        const left = opinionJobs(owner).filter(j => !j.opinion).length;
        if (!left) {
          message = made;
          paint(true);
          await scheduleBuild(0);
          if (busy === task && !error) message = made + ' ' + message;
        } else message = `${made} 남은 ${left}건을 만들면 DOCX와 통합 HTML을 첨부에 반영합니다.`;
      } else {
        message = act === 'web' ? '위원 화면을 여는 중입니다.' : '내려받을 파일을 준비하고 있습니다.';
        paint(true);
        await exportOpinion({ format: act, jobs, sources, bodies: bodies && jobs.some(j => j.files.length), index, download });
        if (busy !== task) return;
        // 결과물 확인 줄 — 고치는 곳이 아니다(2026-12-15 "이건 다운로드 받아서 확인하는 거잖아. 명확히 해줘. 웹/탭에서 수정하는 걸로 오해할 수 있어.").
        message = act === 'web' ? '새 탭에 자문위원이 받는 작성 화면을 열었습니다 — 확인용이고, 문항은 위의 문항 수정 · 탭에서 검토로 고칩니다.'
          : '내려받았습니다 — 다운로드 목록에서 파일을 확인하세요.';
      }
    } catch (err) {
      if (busy !== task) return;
      error = true;
      message = err?.message || '의견서를 만들지 못했습니다.';
    } finally {
      if (busy === task) {
        clearInterval(ticker);
        busy = null;
        if (current() !== w) message = '';
        paint(true);
        // 다시 만들기에 실패했을 때도 기존 문항과 첨부로 메일을 계속 작성할 수 있다.
        if (task.preparing && current() === w && w.consult === owner) save();
      }
    }
  }

  /** 자문 파일 탭 건 줄의 `이 건 의견서 만들기` — id 의 건 하나만. 바쁘거나 다른 카드면 아무것도 하지 않는다. */
  function make(id) {
    const m = current()?.consult;
    const index = m && m === owner ? m.works.findIndex(x => x.id === id) : -1;
    return index < 0 ? undefined : run('one', index);
  }

  // ── 검토 탭 ──────────────────────────────────────────────────────────────

  const here = w => !!w && current() === w && w.consult === owner && !!owner;

  // 저장소와 목록은 검토 탭에서만 다룬다. 연결된 탭이 요청한 최신 문항만 돌려준다.
  function reviewQuestion(r, { id, n, version }) {
    if (!here(r.w)) throw new Error('같은 자문 카드에서 검토 탭을 다시 열어 주세요.');
    if (busy) throw new Error('의견서 준비가 끝난 뒤 다시 저장해 주세요.');
    const job = opinionJobs(owner).find(j => j.work.id === id);
    const opinion = job?.opinion;
    const at = questionIndex(opinion?.form, n);
    if (!at || (version && formVersion(opinion.form) !== version)) throw new Error('저장할 문항을 찾지 못했습니다.');
    const [area, rows] = opinion.form.areas[at.a];
    const reportType = currentType(opinion);
    const [location, question] = rows[at.i];
    return { n, question, area, reportType, kind: questionLabel(job.files.length, n, location, opinion.form).kind };
  }

  function replaceQuestion(r, { id, version, n, previous, question }) {
    if (busy) throw new Error('의견서 준비가 끝난 뒤 다시 적용해 주세요.');
    if (typeof question !== 'string' ||
        question.length > OPINION_LIMITS.question || !/[^?？\s].*[?？]$/.test(question)) {
      throw new Error('교체할 문항과 번호를 확인해 주세요.');
    }
    const index = here(r.w) ? owner.works.findIndex(w => w.id === id) : -1;
    const form = index >= 0 && opinionJobs(owner)[index].opinion?.form;
    const at = questionIndex(form, n);
    if (!at || formVersion(form) !== version || form.areas[at.a][1][at.i][1] !== previous) {
      throw new Error('대상 문항이 바뀌었습니다. 다시 선택해 주세요.');
    }
    const { a, i: num } = at;
    if (previous === question) return '이미 같은 문항입니다.';
    form.areas[a][1][num][1] = question;
    if (editing && selected === index && area === a) {
      const field = host?.querySelector(`[data-op-field="question"][data-num="${num}"]`);
      if (field) field.value = question;
    }
    edited(index, 'question', a, num);
    return `자문${index + 1}의 ${n}번 문항을 교체했습니다.`;
  }
  const cardName = w => String(w.card?.name || '').trim() || String(w.draft?.subject || '').split(/\r?\n/)[0].trim() || '자문' + (w.card?.no ? ' ' + w.card.no : '');

  /** 지금 카드의 검토 탭을 연다 — 이미 열어 둔 탭이 있으면 그 탭으로 간다. 새 탭은 지금 탭 바로 옆. */
  async function openReview() {
    const w = current();
    if (!w?.consult || !runtime) return;
    let token = [...reviews].find(([, r]) => r.w === w)?.[0];
    if (!token) reviews.set(token = crypto.randomUUID(), { w, ports: new Set(), tab: null });
    const r = reviews.get(token);
    r.focusId = w.consult.works[selected]?.id;
    const url = runtime.getURL('opinionreview.html') + '#' + token;
    if (r.tab != null) {
      const tab = await chrome.tabs.get(r.tab).catch(() => null);
      if (tab?.url === url) {
        for (const port of r.ports) port.postMessage({ ...reviewState(r), focusId: r.focusId });
        await chrome.tabs.update(tab.id, { active: true });
        if (chrome.windows) await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
        return;
      }
    }
    const [now] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    const tab = await chrome.tabs.create({ url, ...(now ? { windowId: now.windowId, index: now.index + 1 } : {}) });
    r.tab = tab?.id ?? null;
  }

  function connectReview(port) {
    if (!port?.name?.startsWith('opinion-review:')) return;
    const r = reviews.get(port.name.slice('opinion-review:'.length));
    // 다른 창의 패널이 연 탭이거나 패널을 다시 연 뒤의 탭 — 이 패널은 붙지 않는다(모두 떼면 탭이 끊겼다고 보인다).
    if (!r) return port.disconnect();
    r.ports.add(port);
    if (port.sender?.tab?.id != null) r.tab = port.sender.tab.id;
    port.onDisconnect.addListener(() => r.ports.delete(port));
    port.onMessage.addListener(msg => { void reviewMessage(r, port, msg); });
    port.postMessage({ ...reviewState(r), focusId: r.focusId });
  }

  function reviewState(r, note = '') {
    const { w } = r;
    const ok = here(w);
    const jobs = w.consult ? opinionJobs(w.consult) : [];
    return {
      op: 'state', card: cardName(w), editable: ok && !busy, hasGuidance: !!w.consult?.opinionGuidance?.trim(),
      why: !ok ? '사이드 패널에서 이 자문 카드를 열어 두어야 고칠 수 있습니다.' : busy ? (busy.step || '의견서를 준비하고 있습니다.') : '',
      message: note || (ok ? message : ''), bad: !!note || (ok && error), limits: OPINION_LIMITS,
      works: jobs.map((j, i) => ({
        id: j.work.id, no: i + 1, report: j.work.report || '', hasGuidance: !!j.work.opinionGuidance?.trim(), form: j.opinion?.form || null, version: formVersion(j.opinion?.form),
        createdAt: j.opinion?.createdAt, importedAt: j.opinion?.importedAt,
        origin: j.opinion?.origin || '', reportType: j.opinion?.reportType || '', warning: warningOf(j.opinion), check: checks.state(j),
        files: j.files.map(f => ({ key: f.key, name: f.name })),
      })),
    };
  }

  /** 패널의 문항·상태가 바뀌면 검토 탭에 새 상태를 보낸다 — 입력이 이어지는 동안은 모아서 한 번. */
  function notify() {
    if (!reviews.size) return;
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => {
      for (const r of reviews.values()) {
        for (const port of r.ports) {
          try { port.postMessage(reviewState(r)); } catch { r.ports.delete(port); }
        }
      }
    }, 120);
  }

  /** 탭에서 고친 칸 하나를 문항에 넣는다. 값은 패널 편집기와 같은 한도로 자른다. */
  function setField(form, { field, area: a, num, value }, documentCount) {
    const limit = field === 'location' ? locationLimit(documentCount) : OPINION_LIMITS[field];
    const text = typeof value === 'string' ? value.slice(0, limit ?? 0) : null;
    const row = Number.isInteger(a) && a >= 0 ? form.areas[a] : null;
    if (field === 'imo') return void (form.imo = value === true);
    if (text === null) return false;
    if (field === 'title' || field === 'scope') form[field] = text;
    else if (field === 'area' && row) row[0] = text;
    else if ((field === 'location' || field === 'question') && row && Number.isInteger(num) && num >= 0 && num < row[1].length) row[1][num][field === 'location' ? 0 : 1] = text;
    else return false;
  }

  // 답변은 요청한 탭에만 돌려준다. 문항 편집·검증·첨부 갱신과 독립적으로 진행한다.
  async function answerReview(r, port, msg) {
    const { id, requestId, version, citation } = msg;
    const work = r.w;
    const reply = data => {
      if (r.ports.has(port)) port.postMessage({ op: 'questionAnswer', id, requestId, ...data });
    };
    function validate() {
      if (!r.ports.has(port) || !here(work)) throw new Error('사이드 패널에서 같은 자문 카드를 열어 주세요.');
      const job = opinionJobs(owner).find(j => j.work.id === id);
      const form = job?.opinion?.form;
      const current = form && reviewCitation({ ...job, form, reportType: job.opinion.reportType }, citation?.n);
      if (!current || formVersion(form) !== version || Object.keys(current).some(k => current[k] !== citation[k])) {
        throw new Error('검토 내용이 바뀌었습니다. 문항을 다시 확인해 주세요.');
      }
      return { job, current };
    }
    try {
      const { job, current } = validate();
      if (busy) throw new Error('의견서 준비가 끝난 뒤 다시 질문해 주세요.');
      const check = current.n ? checks.state(job).rows.find(row => row.n === current.n) : null;
      const result = await answerOpinion({ job, sources: checkOptions.sources(), citation: current, check,
        message: msg.message, history: msg.history, ask: askAnswer, validate });
      reply(result);
    } catch (err) {
      reply({ error: err.message || '답변을 받지 못했습니다. 다시 시도해 주세요.' });
    }
  }

  async function reviewMessage(r, port, msg) {
    const reply = note => port.postMessage(reviewState(r, note));
    if (msg?.op === 'hello') return reply();
    if (msg?.op === 'askQuestion') return answerReview(r, port, msg);
    if (msg?.op === 'saveQuestion' || msg?.op === 'replaceQuestion') {
      if (!r.ports.has(port)) return;
      const { id, n } = msg;
      const saving = msg.op === 'saveQuestion';
      try {
        if (saving) port.postMessage({ op: 'questionSource', id, n, input: reviewQuestion(r, msg) });
        else port.postMessage({ op: 'questionReplaced', id, n, ok: true, message: replaceQuestion(r, msg) });
      } catch (err) {
        port.postMessage({ op: saving ? 'savedQuestion' : 'questionReplaced', id, n, ok: false, message: err.message });
      }
      return;
    }
    if (!here(r.w)) return reply('사이드 패널에서 이 자문 카드를 열어 두어야 고칠 수 있습니다.');
    const jobs = opinionJobs(owner);
    const index = jobs.findIndex(j => j.work.id === msg?.id);
    if (index < 0) return reply('그 자문 건이 없습니다. 패널에서 다시 열어 주세요.');
    const form = jobs[index].opinion?.form;
    if ((msg.op === 'structure' || msg.version) && msg.version !== formVersion(form)) {
      return reply('평가 구성이 변경됐습니다. 문항을 다시 선택해 주세요.');
    }
    if (msg.op === 'open') return void open(msg.key);
    if (busy) return reply('의견서를 준비하고 있습니다. 끝나면 다시 고쳐 주세요.');
    if (msg.op === 'redo') return void run('one', index, { confirmed: true, reportType: msg.reportType });
    if (!form) return reply('이 건은 아직 문항이 없습니다. 자문 파일 탭에서 먼저 만들어 주세요.');
    if (msg.op === 'structure') {
      const job = jobs[index];
      let next;
      try { next = changeStructure(form, msg); }
      catch (err) { return reply(err.message); }
      // 기존 검증 작업과 저장 문항 교체 요청이 변경된 번호에 적용되지 않게 한다.
      job.opinion.form = next;
      checks.start(job, { restructured: true });
      edited(index, 'structure');
      paint(true);
      return reply();
    }
    if (msg.op === 'verify') return verify(index);
    if (msg.op === 'suggest') return applySuggestion(index, msg.n, msg.suggestion);
    if (msg.op === 'word') return void run('word', index);
    if (msg.op !== 'set' || setField(form, msg, jobs[index].files.length) === false) return;
    edited(index, msg.field, msg.area, msg.num);
    if (msg.field === 'title') {
      const option = host?.querySelector('[data-op="case"]')?.options[index];
      if (option) option.textContent = '[자문' + (index + 1) + '] ' + form.title;
    }
    // 패널 편집기가 그 건을 펼쳐 두었으면 고친 값으로 다시 그린다(입력이 멎은 뒤 한 번).
    if (editing && selected === index) {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => { if (!busy && here(r.w)) draw(true); }, 300);
    }
  }

  return { paint, reset, restore, make, openReview, attachmentIssue, isBusy: () => !!busy || !!pendingBuild };
}
