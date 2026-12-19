// 자문 요청 한 벌이 카드 하나다. 자문료를 세는 위원 × 문건 표(draft.cases)와는 별개다.
import { casesOf, consultSubject, consultTotal, won } from './src/gongmun.js';

const cardId = /^consult(?::[\w-]+)?$/;
const addedSuffix = / \(위원 추가(?: \d+)?\)$/;
const title = w => w.card.name || caption(w);
const addedBase = name => name.replace(addedSuffix, '').slice(0, 88);

export function newCard(works, source) {
  const no = 1 + Math.max(0, ...works.map(w => w.card.no));
  // null은 직접 만든 새 자문이다. 원본 정보가 없는 예전 카드만 이름으로 대조한다.
  const card = { id: 'consult:' + crypto.randomUUID(), no, name: '', done: false, rootId: null };
  if (source) {
    card.rootId = source.rootId || source.id;
    const siblings = works.filter(w => w.card.rootId === card.rootId);
    card.round = 1 + Math.max(1, ...siblings.map(w => w.card.round || 1));
  }
  return card;
}

// 첫 버전의 초안과 파일·메일이 쓰던 키 'consult'는 그 카드에서만 계속 쓴다.
export function savedConsults(kept) {
  const seen = new Set();
  const result = [];
  for (const w of [kept.consult, ...(Array.isArray(kept.consultOthers) ? kept.consultOthers : [])]) {
    if (!w?.draft || typeof w.draft !== 'object') continue;
    const id = w.card?.id ?? 'consult';
    if (typeof id !== 'string' || !cardId.test(id) || seen.has(id)) continue;
    seen.add(id);
    const { no, name, done, rootId = w.card?.from?.id, round } = w.card || {};
    const card = { id, no: Number.isSafeInteger(no) && no > 0 ? no : 1, name: String(name || ''), done: !!done };
    if (rootId === null) card.rootId = null;
    else if (typeof rootId === 'string' && cardId.test(rootId) && rootId !== id) {
      card.rootId = rootId;
      if (Number.isSafeInteger(round) && round > 1) card.round = round;
    }
    result.push({ ...w, card });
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

// 옛 추가 카드는 이름에만 표시가 있다. 위원마다 달라지는 배정·금액을 빼고 원본과 대조한다.
function consultKey(w) {
  const d = w.draft;
  const rows = casesOf(w.consult?.edited ? w.consult.works : d.cases);
  const docs = new Set(rows.map(r => JSON.stringify([r.report, r.topic])));
  return JSON.stringify([addedBase(title(w)), w.project || '', d.subject, d.from, d.to, d.method, [...docs].sort()]);
}

// 패널에서 복원한 사본에만 차수를 보완한다. 선택 순서나 동기화로 들어온 순서에 의존하지 않는다.
export function restoreCardRounds(works) {
  const roots = new Map();
  const last = new Map();
  const ordered = [...works].sort((a, b) => a.card.no - b.card.no || a.card.id.localeCompare(b.card.id));
  for (const w of ordered) {
    const { card } = w;
    if (card.rootId === null) continue;
    if (!card.rootId) {
      const key = consultKey(w);
      if (!addedSuffix.test(card.name)) {
        roots.set(key, roots.has(key) ? null : card);
        continue;
      }
      const root = roots.get(key);
      if (!root || root.no >= card.no) continue;
      card.rootId = root.id;
    }
    // 중간 카드를 지워도 뒷번호는 유지하고, 두 프로필에서 같은 차수를 만든 경우에는 뒤로 민다.
    card.round = Math.max(card.round || 0, (last.get(card.rootId) || 1) + 1);
    last.set(card.rootId, card.round);
  }
}

/** 위원을 추가하는 카드의 이름 — '원래 이름 (위원 추가)', 이미 있으면 (위원 추가 2) … */
export function addedName(base, taken) {
  const head = addedBase(base);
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
  let activeLabel = '';
  let last = '';
  const tools = () => list.querySelector('.gm-card-tools');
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
    const roots = new Set(works.map(w => w.card.rootId));
    const visible = compare ? [active] : [...works].sort((a, b) => b.card.no - a.card.no);
    const html = visible.map(w => {
      const selected = w === active;
      const round = w.card.round || (roots.has(w.card.id) ? 1 : 0);
      const badge = round ? '<b class="gm-card-round">' + round + '차</b>' : '';
      const text = w.card.round ? title(w).replace(addedSuffix, ' (위원 추가)') : title(w);
      const label = round ? round + '차 ' + text : text;
      if (selected) activeLabel = label;
      const { projectName, lines } = summary(w, project(w));
      const check = selected ? '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor" stroke="none"/><path d="m6 10 2.6 2.7 5.5-5.6" stroke="white"/></svg>' : '';
      return `<div class="gm-card-item"><button type="button" class="gm-card-pick" data-card="${esc(w.card.id)}" aria-pressed="${selected}"
        aria-controls="gmWorkspace" title="${esc([label, '과제 ' + projectName, ...lines].join('\n'))}"${compare ? ' disabled' : ''}>
        <strong>${check}${badge}<span>${esc(text)}</span>${w.card.done ? '<em>완료</em>' : ''}</strong>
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
    $('gmCardWarning').textContent = '「' + activeLabel + '」 카드를 삭제할까요? 이 브라우저에 저장한 자문 내역, 첨부 파일, 메일 작성 내용이 함께 삭제됩니다.';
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
