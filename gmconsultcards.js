// 자문 요청 한 벌이 카드 하나다. 자문료를 세는 위원 × 문건 표(draft.cases)와는 별개다.
import { casesOf, consultSubject, consultTotal, won } from './src/gongmun.js';

export function newCard(works) {
  const no = 1 + Math.max(0, ...works.map(w => w.card.no));
  return { id: 'consult:' + crypto.randomUUID(), no, name: '', done: false };
}

// 첫 버전의 초안과 파일·메일이 쓰던 키 'consult'는 그 카드에서만 계속 쓴다.
export function savedConsults(kept) {
  const seen = new Set();
  const result = [];
  for (const w of [kept.consult, ...(Array.isArray(kept.consultOthers) ? kept.consultOthers : [])]) {
    if (!w?.draft || typeof w.draft !== 'object') continue;
    const id = w.card?.id ?? 'consult';
    if (!/^consult(?::[\w-]+)?$/.test(id) || seen.has(id)) continue;
    seen.add(id);
    const { no, name, done } = w.card || {};
    result.push({ ...w, card: { id, no: Number.isSafeInteger(no) && no > 0 ? no : 1, name: String(name || ''), done: !!done } });
  }
  return result;
}

function caption(w) {
  const d = w.draft;
  const topics = (String(d.subject || '').trim() || consultSubject(w.consult?.works ?? d.cases)).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  return topics.length ? topics[0] + (topics.length > 1 ? ' 외 ' + (topics.length - 1) + '건' : '')
    : String(d.purpose || w.title || '').trim() || '자문 ' + w.card.no;
}

function summary(w, project) {
  const { draft: d, consult: m } = w;
  const date = s => String(s || '').replaceAll('-', '.');
  const start = date(d.from);
  const end = date(d.to);
  const period = start && end && start !== end ? start + ' – ' + (start.slice(0, 5) === end.slice(0, 5) ? end.slice(5) : end) : start || end;
  const rows = casesOf(d.cases);
  const count = m?.edited && Array.isArray(m.experts) ? m.experts.filter(e => String(e?.name || '').trim()).length
    : new Set(rows.filter(r => r.name).map(r => [r.name, r.org, r.title, r.email.toLowerCase()].join('|'))).size;
  const docs = m?.edited && Array.isArray(m.works) ? m.works.length : new Set(rows.map(r => r.report || r.topic).filter(Boolean)).size;
  const total = consultTotal(d) ?? d.fee;
  const name = String(project?.name || w.project || '').trim();
  const alias = String(project?.alias || '').trim();
  const projectName = alias && alias !== name ? `[${alias}] ${name}` : name || '미선택';
  const details = [d.method, period].filter(Boolean).join(' · ');
  const stats = ['위원 ' + count + '명', '문건 ' + docs + '개', total != null && won(total)].filter(Boolean).join(' · ');
  return { projectName, lines: [details, stats].filter(Boolean) };
}

/** 위원을 추가하는 카드의 이름 — '원래 이름 (위원 추가)', 이미 있으면 (위원 추가 2) … */
export function addedName(base, taken) {
  const head = base.replace(/ \(위원 추가(?: \d+)?\)$/, '').slice(0, 88);
  for (let n = 1; ; n++) {
    const name = head + ' (위원 추가' + (n > 1 ? ' ' + n : '') + ')';
    if (!taken.includes(name)) return name;
  }
}

export function createConsultCards({ $, escapeHtml: esc, project, select, add, change, remove }) {
  const root = $('gmConsultCards');
  const list = $('gmCardList');
  const edit = $('gmCardEdit');
  const name = $('gmCardName');
  const confirm = $('gmCardConfirm');
  let active = null;
  let last = '';
  const tools = () => list.querySelector('.gm-card-tools');
  const title = w => w.card.name || caption(w);
  const close = () => {
    edit.hidden = true;
    confirm.hidden = true;
    tools()?.setAttribute('aria-expanded', 'false');
  };
  const cancel = () => { close(); tools()?.focus(); };

  function paint(works, compare) {
    root.hidden = !works || (compare && !works.length);
    const next = works?.[0] || null;
    const switched = active?.card.id !== next?.card.id;
    if (switched || root.hidden) close();
    active = next;
    if (root.hidden) return;
    $('gmCardCount').textContent = compare ? '' : works.length;
    $('gmCardNew').hidden = compare;
    $('gmCardAdd').hidden = compare || !works.length;
    const focus = list.contains(document.activeElement);
    const visible = compare ? [active] : [...works].sort((a, b) => b.card.no - a.card.no);
    const html = visible.map(w => {
      const selected = w === active;
      const label = title(w);
      const { projectName, lines } = summary(w, project(w));
      const check = selected ? '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor" stroke="none"/><path d="m6 10 2.6 2.7 5.5-5.6" stroke="white"/></svg>' : '';
      return `<div class="gm-card-item"><button type="button" class="gm-card-pick" data-card="${esc(w.card.id)}" aria-pressed="${selected}"
        aria-controls="gmWorkspace" title="${esc([label, '과제 ' + projectName, ...lines].join('\n'))}"${compare ? ' disabled' : ''}>
        <strong>${check}<span>${esc(label)}</span>${w.card.done ? '<em>완료</em>' : ''}</strong>
        <small class="gm-card-project"><b>과제</b> ${esc(projectName)}</small>
        <span class="gm-card-meta">${lines.map(s => '<small>' + esc(s) + '</small>').join('')}</span></button>`
        + (selected && !compare ? `<button type="button" class="gm-card-tools" aria-label="${esc(label)} 카드 관리" title="카드 관리" aria-controls="gmCardEdit" aria-expanded="${!edit.hidden}">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg></button>` : '') + '</div>';
    }).join('');
    if (html === last) return;
    last = html;
    list.innerHTML = html;
    const picked = list.querySelector('[aria-pressed="true"]');
    if (focus) picked?.focus({ preventScroll: true });
    if (switched && picked) {
      const box = list.getBoundingClientRect();
      const rect = picked.getBoundingClientRect();
      if (rect.top < box.top) list.scrollTop += rect.top - box.top;
      else if (rect.bottom > box.bottom) list.scrollTop += rect.bottom - box.bottom;
    }
  }

  $('gmCardNew').addEventListener('click', () => select(''));
  $('gmCardAdd').addEventListener('click', () => add(title(active)));
  list.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn.dataset.card) return select(btn.dataset.card);
    if (!edit.hidden) return cancel();
    edit.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    name.value = active.card.name;
    name.placeholder = '자동 · ' + caption(active);
    $('gmCardDone').textContent = active.card.done ? '완료 해제' : '완료 표시';
    name.focus();
    name.select();
  });
  function save(done) {
    change({ name: name.value.trim(), done });
    cancel();
  }
  $('gmCardCancel').addEventListener('click', cancel);
  $('gmCardSave').addEventListener('click', () => save(active.card.done));
  $('gmCardDone').addEventListener('click', () => save(!active.card.done));
  $('gmCardDelete').addEventListener('click', () => {
    $('gmCardWarning').textContent = '「' + title(active) + '」 카드를 삭제할까요? 이 브라우저에 저장한 자문 내역, 첨부 파일, 메일 작성 내용이 함께 삭제됩니다.';
    confirm.hidden = false;
    $('gmCardKeep').focus();
  });
  $('gmCardKeep').addEventListener('click', () => { confirm.hidden = true; name.focus(); });
  $('gmCardRemove').addEventListener('click', () => remove(active.card.id));
  edit.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') cancel();
    if (e.key === 'Enter' && e.target === name) save(active.card.done);
  });
  return { paint };
}
