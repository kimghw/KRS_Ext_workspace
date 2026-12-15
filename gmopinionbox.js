// 「자문 파일」 안의 문항 편집기. 문항과 함께 건별 DOCX 및 통합 HTML 첨부를 갱신한다.
// 답변과 서명은 새 탭 또는 내려받은 통합본에서 자문위원이 직접 작성한다.
// `탭에서 검토` 는 사이드 패널 왼쪽 브라우저 탭에 문항 검토 화면(opinionreview.html · src/opinionreview.js)을 연다 — 그 탭은 포트로 이 상자에 붙어
// 같은 문항을 고친다(2026-12-15 "이건 왼쪽 탭에서 수정검토할 수 있게 해줘,"). 문항의 주인은 늘 패널이다 — 탭은 보이고 고친 칸을 보낼 뿐.
import { opinionJobs, prepareOpinion, exportOpinion, buildOpinionFiles } from './src/opinion.js';
import { syncOpinionFiles } from './src/opinionfiles.js';
import { OPINION_LIMITS } from './src/opiniondraft.js';
import { createLocationChecks } from './src/opinionchecks.js';

// 배분은 문항 수정 때마다 다시 세므로 최초 생성 당시의 배분 경고는 중복 표시하지 않는다.
const warningOf = opinion => (opinion?.warning || '').replace(/(?: · )?문서별 문항이 공통 .*?검토 위치와 문항을 확인해 주세요\.$/, '');

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const button = (act, label, cls = '', tip = '') => `<button type="button" class="small ${cls}" data-op="${act}"${tip ? ` title="${tip}"` : ''}>${label}</button>`;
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

function editor(form, area) {
  const [heading, questions] = form.areas[area];
  const menu = form.areas.map(([name], i) => `<option value="${i}"${i === area ? ' selected' : ''}>${'가나다라마'[i]}. ${esc(name)}</option>`).join('');
  return `<div class="gmo-editor">
    <label>제목${input('title', form.title, '의견서 제목')}</label>
    <label>검토 범위${input('scope', form.scope, '검토 범위')}</label>
    <label class="gmo-check"><input type="checkbox" data-op-field="imo"${form.imo ? ' checked' : ''}>IMO 정보문서 제출 의견 추가</label>
    <select data-op="area" aria-label="편집할 평가 영역">${menu}</select>
    <label>영역 이름${input('area', heading, '평가 영역 이름')}</label>
    <div class="gmo-grid"><span></span><span>검토 위치</span><span>평가 문항</span>
      ${questions.map(([location, question], i) => {
        const n = area * 5 + i + 1;
        return `<span class="gmc-no">${n}</span><textarea rows="2" aria-label="${n}번 검토 위치" data-op-field="location" data-num="${i}" maxlength="${OPINION_LIMITS.location}">${esc(location)}</textarea>
          <textarea rows="2" aria-label="${n}번 평가 문항" data-op-field="question" data-num="${i}" maxlength="${OPINION_LIMITS.question}">${esc(question)}</textarea>
          <p data-check-row="${n}" hidden></p>`;
      }).join('')}
    </div>
    <div class="gmo-line"><span>5개 영역 · 각 5문항 · 총 100점</span>${button('redo', 'Claude로 이 건 다시 만들기', 'ghost')}</div>
  </div>`;
}

/** 작업을 바꾼 뒤 도착한 답은 버린다. 건을 추가하면 새 건만 채워 나머지 건에서 편집한 문항은 유지한다. */
export function createOpinionBox({ panel, current, save, ask, askLocation, download, open = () => {} }) {
  let owner, host, shape, message = '', error = false, busy = null;
  let selected = 0, area = 0, editing = false, bodies = true;
  let pendingBuild = null, timer, buildError = '', ticker;
  // 검토 탭 — 토큰 하나가 자문 카드(작업) 하나. 패널이 닫히면 포트가 끊기고 탭은 고치지 못한다고 보인다.
  const reviews = new Map();
  let pushTimer, refreshTimer;
  const runtime = globalThis.chrome?.runtime;
  runtime?.onConnect?.addListener(connectReview);
  const checks = createLocationChecks({
    currentJob: id => current()?.consult === owner && owner ? opinionJobs(owner).find(j => j.work.id === id) : null,
    sources: () => (current()?.files || []).filter(f => f.consult === 'works'),
    ask: askLocation,
    changed: () => { paintCheck(); save(); notify(); },
  });

  function cancelBuild() {
    clearTimeout(timer);
    pendingBuild = null;
    buildError = '';
  }

  function reset(model = null) {
    checks.reset();
    notify();
    cancelBuild();
    clearInterval(ticker);
    owner = model;
    host = shape = busy = null;
    selected = area = 0;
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
    const { rows, busy: running, note, spread } = checks.state(job);
    const counts = ['matched', 'review', 'error', 'pending'].map(s => rows.filter(r => r.state === s).length);
    const text = ['일치', '확인 필요', '오류', '미검증'].flatMap((s, i) => counts[i] ? [s + ' ' + counts[i]] : []);
    const issues = jobs.flatMap((j, i) => j.opinion && checks.state(j).rows.some(r => r.state === 'error') ? [i + 1] : []);
    const summary = box.querySelector('[data-check-text]');
    summary.textContent = running ? '검토 위치 대조 중…' : text.join(' · ');
    box.querySelector('[data-op="verify"]').disabled = running || !job.files.length;
    const info = box.querySelector('[data-check-note]');
    info.textContent = [issues.length ? '위치 오류가 있는 자문 ' + issues.join('·') + '번' : '',
      spread, !running && note, !running && !note && counts[3] ? '탭에서 검토를 열어 문항별 근거를 확인하세요.' : ''].filter(Boolean).join(' · ');
    info.hidden = !info.textContent;
    info.classList.toggle('gmo-warn', !!issues.length || !!spread);
    for (const line of host.querySelectorAll('[data-check-row]')) {
      const r = rows[Number(line.dataset.checkRow) - 1];
      line.hidden = r.state === 'matched';
      line.classList.toggle('gmo-warn', r.state === 'error');
      line.textContent = r.state === 'pending' ? (running ? '대조 중…' : '미검증') :
        (r.state === 'error' ? '오류 · ' : '확인 필요 · ') + r.reason;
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
    for (const li of panel.querySelectorAll('li.gmc-item[data-work]')) {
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

  function draw(force) {
    const next = panel.querySelector('[data-opinions]');
    const model = current()?.consult;
    if (owner !== model) reset(model);
    if (!model) return;
    if (!model.works.length) {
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
    const sig = JSON.stringify(jobs.map(j => [j.work.id, j.key, j.opinion?.origin]));
    if (!force && host === next && shape === sig) return;
    if (shape !== sig && !busy && !pendingBuild && !buildError) message = '';
    shape = sig;
    host = next;
    if (!jobs[selected]?.opinion) selected = Math.max(0, jobs.findIndex(j => j.opinion));
    const active = jobs[selected].opinion;
    const paired = pending.filter(j => j.word || j.html).length;
    const changed = pending.filter(j => j.work.opinion?.form && j.files.length);
    const warnings = jobs.map((j, i) => warningOf(j.opinion) ? i + 1 : 0).filter(Boolean);
    const buttonText = pending.length === jobs.length ? '의견서 만들기' : '남은 ' + pending.length + '건 만들기';
    const hint = changed.length ? '직접 고친 문항을 보존하려면 위에서 기존 문항 유지·재검증을 선택하세요. 아래에서 새로 만들면 이전 문항이 교체됩니다.'
      : paired === pending.length ? '기존 양식의 문항을 유지하고 위치를 대조합니다. 추가 자료로 새 질문을 만들려면 건별 의견서 만들기를 누르세요.'
      : !count ? '본문 없이 기본 문항으로 시작합니다. 제목과 문항을 직접 편집할 수 있습니다.'
      : (paired ? '기존 양식 ' + paired + '건을 불러오고 나머지는 ' : '') + 'Claude로 본문을 읽어 문항을 만듭니다. 직접 편집하려면 기본 문항을 선택하세요.';
    host.innerHTML = `<fieldset class="gmo-box"${busy ? ' disabled' : ''}>
      <div class="gmo-line"><strong>자문의견서</strong><span>${ready ? 'DOCX ' + jobs.length + '부 · 통합 HTML 1개' : '건당 25문항 · 100점'}</span></div>
      ${busy?.preparing ? progressHtml(busy) : ''}
      ${changed.map(j => `<div class="gmo-line"><span>자문${j.no} · 자료 또는 검토 범위 변경</span>
        <button type="button" class="small ghost" data-op="reuse" data-index="${j.no - 1}" title="기존 질문과 위치를 유지하고 변경된 본문을 Claude로 대조합니다.">기존 문항 유지·재검증</button></div>`).join('')}
      ${!ready ? `<p>${hint}</p><div class="gmo-line">${count ? button('auto', buttonText, 'primary') : ''}${button('manual', '기본 문항으로 시작', count ? 'ghost' : 'primary')}</div>` : ''}
      ${warnings.length ? `<p class="gmo-warn">자문 ${warnings.join('·')}번은 문항과 검토 위치를 확인해 주세요.</p>` : ''}
      ${active ? `<div class="gmo-pick">
        <select data-op="case" aria-label="자문의견서 선택">${jobs.map((j, i) =>
          `<option value="${i}"${selected === i ? ' selected' : ''}${j.opinion ? '' : ' disabled'}>[자문${i + 1}] ${esc(j.opinion?.form.title || j.work.report)}</option>`).join('')}</select>
        ${button('edit', editing ? '편집 닫기' : '문항 수정')}${button('review', '탭에서 검토')}${button('word', 'DOCX 저장')}</div>
        ${warningOf(active) ? `<p class="gmo-warn">${esc(warningOf(active))}</p>` : ''}
        <div class="gmo-locations" data-location-check>
          <div class="gmo-line"><span data-check-text aria-live="polite"></span>
          ${button('verify', '검토 위치 재검증', 'ghost', '이 건의 원문과 현재 문항을 Claude로 대조합니다. 문항을 변경하지 않습니다.')}</div>
          <p data-check-note hidden></p>
        </div>
        ${editing ? editor(active.form, area) : ''}` : ''}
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
    paintCheck();
  }

  panel.addEventListener('input', e => {
    const t = e.target;
    const field = t.dataset?.opField;
    if (!field || busy || current()?.consult !== owner) return;
    const form = owner.works[selected].opinion.form;
    if (field === 'title' || field === 'scope') form[field] = t.value;
    else if (field === 'imo') form.imo = t.checked;
    else if (field === 'area') form.areas[area][0] = t.value;
    else form.areas[area][1][Number(t.dataset.num)][field === 'location' ? 0 : 1] = t.value;
    if (field === 'title') host.querySelector('[data-op="case"]').options[selected].textContent = '[자문' + (selected + 1) + '] ' + t.value;
    if (field === 'area') host.querySelector('[data-op="area"]').options[area].textContent = '가나다라마'[area] + '. ' + t.value;
    edited(selected, field, area, Number(t.dataset.num));
  });

  /** 문항을 고친 뒤 — 모든 건이 갖춰졌으면 첨부를 다시 만들고, 아니면 다 만들 때까지 미룬다. 검토 탭에도 알린다. */
  function edited(index, field, a, num) {
    if (field === 'location' || field === 'question') {
      checks.start(opinionJobs(owner)[index], { edited: a * 5 + num + 1 });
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
    else if (t.dataset?.op === 'case') { selected = Number(t.value); area = 0; message = ''; paint(true); }
    else if (t.dataset?.op === 'area') { area = Number(t.value); paint(true); }
  });
  panel.addEventListener('click', e => {
    const suggest = e.target.closest('button[data-suggest]');
    if (suggest) return applySuggestion(selected, Number(suggest.dataset.suggest), suggest.dataset.value);
    const act = e.target.closest('button[data-op]')?.dataset.op;
    if (act === 'reuse') return void run(act, Number(e.target.closest('button').dataset.index));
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
    edited(index, 'location', Math.floor((n - 1) / 5), (n - 1) % 5);
    if (index === selected) paint(true);
  }

  /**
   * act 'one' 은 자문 파일 탭 건 줄의 아이콘이다(2026-12-15 "특정 파일에 대해서만 의견서 만들기 … 그 해당 자문건에 대해서").
   * 그 건에 든 파일을 모두 Claude 로 읽어 그 건의 문항만 만든다 — 짝 양식을 불러오지 않고, 다른 건은 건드리지 않는다. 파일이 없으면 기본 문항.
   */
  async function run(act, index = selected, { confirmed = false } = {}) {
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
    if (act === 'auto' || act === 'manual') {
      const replace = jobs.filter(j => !j.opinion && j.work.opinion?.form).map(j => j.no);
      if (replace.length && !confirm(`자문 ${replace.join('·')}번의 기존 문항과 직접 편집한 내용을 교체할까요?`)) return;
    }
    if (act === 'redo' && !confirm('이 건의 본문을 Claude로 읽고 편집한 문항을 교체할까요?')) return;
    if (!reuse && one?.work.opinion && !confirmed && !confirm(one.files.length
      ? `[자문${index + 1}]에 든 파일 ${one.files.length}개를 Claude로 다시 읽어 편집한 문항을 교체할까요?`
      : `[자문${index + 1}]은 파일이 없어 기본 문항으로 바꿉니다. 편집한 문항을 교체할까요?`)) return;
    const sources = (w.files || []).filter(s => s.consult === 'works');
    // 건 하나만 만들 때는 그 건만 그대로면 된다 — Claude 가 읽는 동안 다른 건을 고쳐도 버리지 않는다.
    const active = () => current() === w && w.consult === owner && (one
      ? opinionJobs(owner).some(j => j.work === one.work && j.key === one.key)
      : owner.works.length === jobs.length && opinionJobs(owner).every((j, i) => j.work === jobs[i].work && j.key === jobs[i].key));
    // 이전 카드로 돌아와도 전환 전에 시작한 요청이 새 편집기를 건드리지 않게 한다.
    const task = busy = {};
    error = false;
    try {
      if (['auto', 'manual', 'redo', 'one', 'reuse'].includes(act)) {
        task.preparing = true;
        task.started = Date.now();
        message = '';
        ticking(task);
        if (act !== 'redo' && act !== 'one') cancelBuild();
        const todo = act === 'redo' ? [jobs[selected]] : one ? [one] : jobs.filter(j => !j.opinion);
        const mode = one ? (one.files.length ? 'redo' : 'manual') : act;
        for (const [i, job] of todo.entries()) {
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
          const opinion = reuse
            ? { key: job.key, form: job.work.opinion.form, origin: '기존 문항 유지', warning: '' }
            : await prepareOpinion(job, sources, { ask, mode, Parser: panel.ownerDocument.defaultView.DOMParser,
              progress: step, onSources: data => { material = data; } });
          if (busy !== task) return;
          if (!active()) { message = '자문 건이 바뀌어 생성을 멈췄습니다.'; return; }
          checks.cancel(job.work.opinion);
          job.work.opinion = opinion;
          owner.opinionDirty = true;
          task.step = head + ((reuse || opinion.origin === '본문 검토') && askLocation
            ? '원문과 25문항의 검토 위치 및 근거를 재검증하고 있습니다' : 'PC에서 원문과 검토 위치를 대조하고 있습니다');
          const currentJob = opinionJobs(owner).find(j => j.work === job.work);
          const verifying = checks.start(currentJob, { material, manual: reuse });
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
          selected = index = owner.works.indexOf(one.work);
          area = 0;
        } else if (act !== 'redo') {
          const firstWarning = jobs.findIndex(j => j.work.opinion.warning || j.work.opinion.check?.rows.some(r => r.state === 'error'));
          selected = firstWarning >= 0 ? firstWarning : jobs.indexOf(todo[0]);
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
      op: 'state', card: cardName(w), editable: ok && !busy,
      why: !ok ? '사이드 패널에서 이 자문 카드를 열어 두어야 고칠 수 있습니다.' : busy ? (busy.step || '의견서를 준비하고 있습니다.') : '',
      message: note || (ok ? message : ''), bad: !!note || (ok && error), limits: OPINION_LIMITS,
      works: jobs.map((j, i) => ({
        id: j.work.id, no: i + 1, report: j.work.report || '', form: j.opinion?.form || null,
        origin: j.opinion?.origin || '', warning: warningOf(j.opinion), check: checks.state(j),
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
  function setField(form, { field, area: a, num, value }) {
    const text = typeof value === 'string' ? value.slice(0, OPINION_LIMITS[field] ?? 0) : null;
    const row = Number.isInteger(a) && a >= 0 && a < 5 ? form.areas[a] : null;
    if (field === 'imo') return void (form.imo = value === true);
    if (text === null) return false;
    if (field === 'title' || field === 'scope') form[field] = text;
    else if (field === 'area' && row) row[0] = text;
    else if ((field === 'location' || field === 'question') && row && Number.isInteger(num) && num >= 0 && num < 5) row[1][num][field === 'location' ? 0 : 1] = text;
    else return false;
  }

  async function reviewMessage(r, port, msg) {
    const reply = note => port.postMessage(reviewState(r, note));
    if (msg?.op === 'hello') return reply();
    if (!here(r.w)) return reply('사이드 패널에서 이 자문 카드를 열어 두어야 고칠 수 있습니다.');
    const jobs = opinionJobs(owner);
    const index = jobs.findIndex(j => j.work.id === msg?.id);
    if (index < 0) return reply('그 자문 건이 없습니다. 패널에서 다시 열어 주세요.');
    if (msg.op === 'open') return void open(msg.key);
    if (busy) return reply('의견서를 준비하고 있습니다. 끝나면 다시 고쳐 주세요.');
    if (msg.op === 'redo') return void run('one', index, { confirmed: true });
    const form = jobs[index].opinion?.form;
    if (!form) return reply('이 건은 아직 문항이 없습니다. 자문 파일 탭에서 먼저 만들어 주세요.');
    if (msg.op === 'verify') return verify(index);
    if (msg.op === 'suggest') return applySuggestion(index, msg.n, msg.suggestion);
    if (msg.op === 'word') return void run('word', index);
    if (msg.op !== 'set' || setField(form, msg) === false) return;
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
