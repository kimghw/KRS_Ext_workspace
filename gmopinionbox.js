// 「자문 파일」 안의 문항 편집기. 문항과 함께 건별 DOCX 및 통합 HTML 첨부를 갱신한다.
// 답변과 서명은 새 탭 또는 내려받은 통합본에서 자문위원이 직접 작성한다.
import { opinionJobs, prepareOpinion, exportOpinion, buildOpinionFiles } from './src/opinion.js';
import { syncOpinionFiles } from './src/opinionfiles.js';
import { OPINION_LIMITS } from './src/opiniondraft.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const button = (act, label, cls = '') => `<button type="button" class="small ${cls}" data-op="${act}">${label}</button>`;
const input = (field, value, label) => `<input type="text" aria-label="${label}" data-op-field="${field}" autocomplete="off" maxlength="${OPINION_LIMITS[field]}" value="${esc(value)}">`;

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
          <textarea rows="2" aria-label="${n}번 평가 문항" data-op-field="question" data-num="${i}" maxlength="${OPINION_LIMITS.question}">${esc(question)}</textarea>`;
      }).join('')}
    </div>
    <div class="gmo-line"><span>5개 영역 · 각 5문항 · 총 100점</span>${button('redo', 'Claude로 이 건 다시 만들기', 'ghost')}</div>
  </div>`;
}

/** 작업을 바꾼 뒤 도착한 답은 버린다. 건을 추가하면 새 건만 채워 나머지 건에서 편집한 문항은 유지한다. */
export function createOpinionBox({ panel, current, save, ask, download }) {
  let owner, host, shape, message = '', error = false, busy = null;
  let selected = 0, area = 0, editing = false, bodies = true;
  let pendingBuild = null, timer, buildError = '';

  function cancelBuild() {
    clearTimeout(timer);
    pendingBuild = null;
    buildError = '';
  }

  function reset(model = null) {
    cancelBuild();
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
    const warnings = jobs.map((j, i) => j.opinion?.warning ? i + 1 : 0).filter(Boolean);
    const buttonText = pending.length === jobs.length ? '의견서 만들기' : '남은 ' + pending.length + '건 만들기';
    const hint = paired === pending.length ? '기존 양식에서 문항을 불러옵니다. 작성자 정보와 답변은 제외합니다.'
      : !count ? '본문 없이 기본 문항으로 시작합니다. 제목과 문항을 직접 편집할 수 있습니다.'
      : (paired ? '기존 양식 ' + paired + '건을 불러오고 나머지는 ' : '') + 'Claude로 본문을 읽어 문항을 만듭니다. 직접 편집하려면 기본 문항을 선택하세요.';
    host.innerHTML = `<fieldset class="gmo-box"${busy ? ' disabled' : ''}>
      <div class="gmo-line"><strong>자문의견서</strong><span>${ready ? 'DOCX ' + jobs.length + '부 · 통합 HTML 1개' : '건당 25문항 · 100점'}</span></div>
      ${!ready ? `<p>${hint}</p><div class="gmo-line">${count ? button('auto', buttonText, 'primary') : ''}${button('manual', '기본 문항으로 시작', count ? 'ghost' : 'primary')}</div>` : ''}
      ${warnings.length ? `<p class="gmo-warn">자문 ${warnings.join('·')}번은 문항과 검토 위치를 확인해 주세요.</p>` : ''}
      ${active ? `<div class="gmo-pick">
        <select data-op="case" aria-label="자문의견서 선택">${jobs.map((j, i) =>
          `<option value="${i}"${selected === i ? ' selected' : ''}${j.opinion ? '' : ' disabled'}>[자문${i + 1}] ${esc(j.opinion?.form.title || j.work.report)}</option>`).join('')}</select>
        ${button('edit', editing ? '편집 닫기' : '문항 수정')}${button('word', 'DOCX 저장')}</div>
        ${active.warning ? `<p class="gmo-warn">${esc(active.warning)}</p>` : ''}
        ${editing ? editor(active.form, area) : ''}` : ''}
      ${ready ? `<div class="gmo-line gmo-export">
        ${button('web', '웹에서 작성', 'primary')}${button('html', '통합 HTML')}${button('zip', '일괄 ZIP')}
        ${count ? `<label class="gmo-check"><input type="checkbox" data-op="bodies"${bodies ? ' checked' : ''}>본문 ${count}개 포함</label>` : ''}
      </div>` : ''}
      <p role="status" class="gmc-status${error ? ' bad' : ''}">${esc(message)}</p>
      <button type="button" class="small" data-op="retry"${ready && buildError ? '' : ' hidden'}>첨부 다시 만들기</button>
    </fieldset>`;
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
    if (opinionJobs(owner).every(j => j.opinion)) scheduleBuild();
    else owner.opinionDirty = true;
    save();
  });
  panel.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset?.op === 'bodies') bodies = t.checked;
    else if (t.dataset?.op === 'case') { selected = Number(t.value); area = 0; message = ''; paint(true); }
    else if (t.dataset?.op === 'area') { area = Number(t.value); paint(true); }
  });
  panel.addEventListener('click', async e => {
    const act = e.target.closest('button[data-op]')?.dataset.op;
    const w = current();
    if (!act || busy || !w?.consult || w.consult !== owner) return;
    if (act === 'edit') { editing = !editing; paint(true); return; }
    if (act === 'retry') { scheduleBuild(0); save(); return; }
    if (act === 'redo' && !panel.ownerDocument.defaultView.confirm('이 건의 본문을 Claude로 읽고 편집한 문항을 교체할까요?')) return;
    const jobs = opinionJobs(w.consult);
    const sources = (w.files || []).filter(s => s.consult === 'works');
    const active = () => current() === w && w.consult === owner && owner.works.length === jobs.length
      && opinionJobs(owner).every((j, i) => j.work === jobs[i].work && j.key === jobs[i].key);
    // 이전 카드로 돌아와도 전환 전에 시작한 요청이 새 편집기를 건드리지 않게 한다.
    const task = busy = {};
    error = false;
    try {
      if (['auto', 'manual', 'redo'].includes(act)) {
        task.preparing = true;
        if (act !== 'redo') cancelBuild();
        const todo = act === 'redo' ? [jobs[selected]] : jobs.filter(j => !j.opinion);
        for (const [i, job] of todo.entries()) {
          message = `문항 준비 중 (${i + 1}/${todo.length}) · ${job.work.report || '자문 문서'}`;
          paint(true);
          const opinion = await prepareOpinion(job, sources, { ask, mode: act, Parser: panel.ownerDocument.defaultView.DOMParser });
          if (busy !== task) return;
          if (!active()) { message = '자문 건이 바뀌어 생성을 멈췄습니다.'; return; }
          job.work.opinion = opinion;
          owner.opinionDirty = true;
          save();
        }
        task.preparing = false;
        if (act !== 'redo') {
          const firstWarning = jobs.findIndex(j => j.work.opinion.warning);
          selected = firstWarning >= 0 ? firstWarning : jobs.indexOf(todo[0]);
          area = 0;
          editing = act === 'manual';
        }
        if (opinionJobs(owner).every(j => j.opinion)) {
          paint(true);
          await scheduleBuild(0);
        } else message = '남은 건을 만들면 DOCX와 통합 HTML을 첨부에 반영합니다.';
      } else {
        message = act === 'web' ? '작성 화면을 여는 중입니다.' : '파일을 준비하고 있습니다.';
        paint(true);
        await exportOpinion({ format: act, jobs, sources, bodies: bodies && jobs.some(j => j.files.length), index: selected, download });
        if (busy !== task) return;
        message = act === 'web' ? '새 탭에서 작성하고 Word 또는 PDF로 저장하세요.' : '다운로드 목록에서 파일을 확인하세요.';
      }
    } catch (err) {
      if (busy !== task) return;
      error = true;
      message = err?.message || '의견서를 만들지 못했습니다.';
    } finally {
      if (busy === task) {
        busy = null;
        if (current() !== w) message = '';
        paint(true);
        // 다시 만들기에 실패했을 때도 기존 문항과 첨부로 메일을 계속 작성할 수 있다.
        if (task.preparing && current() === w && w.consult === owner) save();
      }
    }
  });
  return { paint, reset, restore, attachmentIssue, isBusy: () => !!busy || !!pendingBuild };
}
