// 자문 요청 한 벌이 카드 하나다. 자문료를 세는 위원 × 문건 표(draft.cases)와는 별개다.
import { casesOf, consultSubject, consultTotal, won } from './src/gongmun.js';
import { sourcePeople } from './src/consultmerge.js';
import { consultMethod, consultPeriodDraft } from './src/consultterms.js';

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

const STAGES = ['before', 'after'];

/**
 * 카드의 공문 기록(2026-12-19 사용자 지정: "이건 공문을 받은 건 인지 안받은 건 인지 확인이 가능해야함") — { before?, after? }, 시점마다 { at(쓴 날 — 사람이 고른 것은 빈 글),
 * docNo(문서번호 — 아는 만큼), by(panel — 패널이 씀 · user — 사람이 카드에서 고름) }. 둘 다 없으면 undefined(기록 없음 — 공문 없음).
 */
export function normalizeDocs(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const out = {};
  for (const stage of STAGES) {
    const d = raw[stage];
    if (!d || typeof d !== 'object') continue;
    out[stage] = { at: /^\d{4}-\d{2}-\d{2}$/.test(d.at) ? d.at : '', docNo: String(d.docNo ?? '').trim().slice(0, 60), by: d.by === 'panel' ? 'panel' : 'user' };
  }
  return Object.keys(out).length ? out : undefined;
}

/** 위원 추가 카드의 원 카드(src/consult.js addExpertsWork 가 적는다) — { id, name, subject, works, docs? }. 아니면 undefined. */
export function normalizeOrigin(raw) {
  if (!raw || typeof raw !== 'object') return undefined;
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  const docs = normalizeDocs(raw.docs);
  return {
    id: str(raw.id, 120), name: str(raw.name, 200), subject: str(raw.subject, 2000),
    works: (Array.isArray(raw.works) ? raw.works : []).map((x) => str(x, 300)).filter(Boolean).slice(0, 60), ...(docs ? { docs } : {}),
  };
}

/** 카드의 공문 기록이 어느 쪽인가 — none · before · after · both. */
export const docsStage = (docs) => (docs?.before && docs?.after ? 'both' : docs?.before ? 'before' : docs?.after ? 'after' : 'none');
export const STAGE_LABEL = { none: '공문 없음', before: '자문 전 공문', after: '자문 후 공문', both: '자문 전·후 공문' };
/** 결재 상태(src/gmlist.js stateOf) → 카드 칩에 붙이는 말. */
const STATE_LABEL = { going: '결재중', done: '결재 완료', back: '반려', kept: '임시보관' };

/**
 * 공문 기록 한 칸의 상태 말 — 읽어 둔 공문 이력에서 문서번호가 같은 줄의 결재 상태(state(docNo) 가 { state, date }). 이력에 없는데 패널이 남긴 것(공문 창을 열었을 뿐
 * 임시저장·상신은 사람이 창에서 한다)이면 '상신 미확인'(2026-12-19 fable·astra 협의 — 쓰다 버린 공문이 공문을 한 것처럼 보이지 않게). 사람이 고른 것은 이력에 없으면 빈 글.
 */
export function docStateLabel(rec, state = () => null) {
  if (!rec) return '';
  const row = rec.docNo ? state(rec.docNo) : null;
  return STATE_LABEL[row?.state] || (rec.by === 'panel' && !row ? '상신 미확인' : '');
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
    const docs = normalizeDocs(w.card?.docs);
    const from = normalizeOrigin(w.card?.from);
    if (docs) card.docs = docs;
    if (from) card.from = from;
    const work = { ...w, card };
    if (w.partialDocs) {
      const entries = sourcePeople(work).map(p => [p.key, normalizeDocs(w.partialDocs[p.key])]).filter(([, d]) => d);
      if (entries.length) work.partialDocs = Object.fromEntries(entries);
      else delete work.partialDocs;
    }
    result.push(work);
  }
  return result;
}

/** 카드의 보이는 이름 — 사람이 붙인 이름, 없으면 자동(첫 주제 외 n건). 메일 탭의 자문 서류 송부 글에도 쓴다(2026-12-19). */
export const cardTitle = (w) => String(w?.card?.name || '').trim() || caption(w);

function caption(w) {
  const d = w.draft;
  const topics = (String(d.subject || '').trim() || consultSubject(w.consult?.works ?? d.cases)).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  return topics.length ? topics[0] + (topics.length > 1 ? ' 외 ' + (topics.length - 1) + '건' : '')
    : String(d.purpose || w.title || '').trim() || '자문 ' + w.card.no;
}

function summary(w, project) {
  const { draft: d, consult: m } = w;
  const date = s => String(s || '').replaceAll('-', '.');
  const { from, to } = consultPeriodDraft(w);
  const start = date(from);
  const end = date(to);
  const period = start && end && start !== end ? start + ' – ' + (start.slice(0, 5) === end.slice(0, 5) ? end.slice(5) : end) : start || end;
  const rows = casesOf(d.cases);
  const count = m?.edited && Array.isArray(m.experts) ? m.experts.filter(e => String(e?.name || '').trim()).length
    : new Set(rows.filter(r => r.name).map(r => [r.name, r.org, r.title, r.email.toLowerCase()].join('|'))).size;
  const docs = m?.edited && Array.isArray(m.works) ? m.works.length : new Set(rows.map(r => r.report || r.topic).filter(Boolean)).size;
  const total = consultTotal(d) ?? d.fee;
  const name = String(project?.name || w.project || '').trim();
  const alias = String(project?.alias || '').trim().replace(/^\[([^\[\]]+)\]$/, '$1').trim();
  const prefix = alias && alias !== name ? `[${alias}]` : '';
  const projectName = prefix ? `${prefix} ${name}` : name || '미선택';
  const details = [consultMethod(w), period].filter(Boolean).join(' · ');
  const stats = ['위원 ' + count + '명', '문건 ' + docs + '개', total != null && won(total)].filter(Boolean).join(' · ');
  return { prefix, projectName, lines: [details, stats].filter(Boolean) };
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

/**
 * 카드 메타 줄의 공문 칩 — 공문 없음 · 자문 전 공문 · 자문 후 공문 · 자문 전·후 공문. 결재 상태를 알면(읽어 둔 공문 이력에서 문서번호가 같은 줄 — state(docNo) 가 { state, date })
 * ' · 결재중' 따위를 붙인다. 둘 다 있으면 자문 후 공문의 상태. tip 은 카드 툴팁에 넣을 줄(시점 · 문서번호 · 날짜 · 상태).
 */
export function docChip(docs, state = () => null) {
  const stage = docsStage(docs);
  const pick = docs?.after || docs?.before;
  const said = docStateLabel(pick, state);
  const tip = STAGES.filter((k) => docs?.[k]).map((k) => {
    const d = docs[k];
    const r = d.docNo ? state(d.docNo) : null;
    return [STAGE_LABEL[k], d.docNo, (d.at || r?.date || '').replaceAll('-', '.'), docStateLabel(d, state)].filter(Boolean).join(' · ');
  });
  return { stage, label: STAGE_LABEL[stage] + (said ? ' · ' + said : ''), tip: tip.length ? tip : [STAGE_LABEL.none] };
}

/** 위원을 추가하는 카드의 이름 — '원래 이름 (위원 추가)', 이미 있으면 (위원 추가 2) … */
export function addedName(base, taken) {
  const head = addedBase(base);
  for (let n = 1; ; n++) {
    const name = head + ' (위원 추가' + (n > 1 ? ' ' + n : '') + ')';
    if (!taken.includes(name)) return name;
  }
}

export function createConsultCards({ $, escapeHtml: esc, project, projects = () => [], select, add, change, remove, docState = () => null }) {
  const root = $('gmConsultCards');
  const list = $('gmCardList');
  const edit = $('gmCardEdit');
  const name = $('gmCardName');
  const projRow = $('gmCardProjRow');
  const projSel = $('gmCardProject');
  const docStage = $('gmCardDocStage');
  const docNo = $('gmCardDocNo');
  const partial = $('gmCardPartialDocs');
  const confirm = $('gmCardConfirm');
  const more = $('gmCardMore');
  let active = null;
  let activeLabel = '';
  let last = '';
  // 목록은 고른 카드 한 장만 보인다. open 이면 진행중(완료 표시 없는) 카드를 펼치고, withDone 이면 완료한 카드도(2026-12-22 사용자 지정: "자문카드는 자문내역을
  // 입력할때 해당되는 자문 내역만 보이면 되지 다른 것들은 필요 없을거 같아, 진행중인 자문 내역만 따로 보여주는게 있으면 될거 같아."). 카드를 고르면 다시 접는다.
  // 숨긴 카드도 목록에 남아 있다(hidden) — 고르기·차수 표시는 그대로다.
  let open = false;
  let withDone = false;
  let shown = null;
  const repaint = () => { if (shown) paint(...shown); };
  const tools = () => list.querySelector('.gm-card-tools');
  const close = () => {
    edit.hidden = true;
    confirm.hidden = true;
    tools()?.setAttribute('aria-expanded', 'false');
  };
  const cancel = () => { close(); tools()?.focus(); };
  const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"><path d="m6 9 6 6 6-6"/></svg>';

  function paint(works, compare) {
    shown = [works, compare];
    root.hidden = !works || (compare && !works.length);
    const next = works?.[0] || null;
    const switched = active?.card.id !== next?.card.id;
    if (switched || root.hidden) close();
    if (switched || root.hidden || compare) open = withDone = false;
    active = next;
    if (root.hidden) return;
    $('gmCardCount').textContent = compare ? '' : works.length;
    $('gmCardNew').hidden = compare;
    $('gmCardAdd').hidden = compare || !works.length;
    const going = works.filter(w => !w.card.done);
    const doneOthers = works.filter(w => w.card.done && w !== active);
    more.hidden = compare || works.length < 2;
    const moreHtml = '진행중 ' + going.length + CHEVRON;
    if (more.innerHTML !== moreHtml) more.innerHTML = moreHtml;
    more.setAttribute('aria-expanded', String(open));
    more.title = open ? '접기 — 고른 카드만 보입니다' : '진행중인 자문 카드 ' + going.length + '장을 펼쳐 고릅니다' + (doneOthers.length ? ' (완료 ' + doneOthers.length + '장은 펼친 뒤 아래에서)' : '');
    list.classList.toggle('open', open);
    const focus = list.contains(document.activeElement);
    const roots = new Set(works.map(w => w.card.rootId));
    const visible = compare ? [active] : [...works].sort((a, b) => b.card.no - a.card.no);
    const seen = w => w === active || (open && (!w.card.done || withDone));
    const foot = !open || compare ? ''
      : '<div class="gm-card-foot">' + (going.filter(w => w !== active).length ? '' : '<span>다른 진행중 자문이 없습니다</span>')
        + (doneOthers.length ? '<button type="button" class="ghost small" data-done-toggle aria-pressed="' + withDone + '">' + (withDone ? '완료 ' + doneOthers.length + '건 숨기기' : '완료 ' + doneOthers.length + '건도 보기') + '</button>' : '')
        + '</div>';
    const html = visible.map(w => {
      const selected = w === active;
      const round = w.card.round || (roots.has(w.card.id) ? 1 : 0);
      const badge = round ? '<b class="gm-card-round">' + round + 'R</b>' : '';
      // 과제 약칭은 카드에서만 보인다. 위원 추가와 메일이 쓰는 원래 이름에는 붙이지 않는다.
      const { prefix, projectName, lines } = summary(w, project(w));
      const base = w.card.round ? title(w).replace(addedSuffix, ' (위원 추가)') : title(w);
      const text = prefix && !base.startsWith(prefix) ? `${prefix} ${base}` : base;
      const label = round ? round + 'R ' + text : text;
      if (selected) activeLabel = label;
      const chip = docChip(w.card.docs, docState);
      if (w.partialDocs) {
        const people = sourcePeople(w).filter(p => w.partialDocs[p.key]);
        if (people.length) {
          chip.label = (chip.stage === 'none' ? '' : chip.label + ' · ') + '부분 공문 ' + people.length + '명';
          if (chip.stage === 'none') { chip.stage = 'partial'; chip.tip = []; }
          for (const p of people) chip.tip.push(p.expert.name + ' · ' + docChip(w.partialDocs[p.key], docState).tip.join(', '));
        }
      }
      const origin = w.card.from ? ['위원 추가 — 원 카드 「' + (w.card.from.name || w.card.from.subject || '이름 없음') + '」'] : [];
      const check = selected ? '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="9" fill="currentColor" stroke="none"/><path d="m6 10 2.6 2.7 5.5-5.6" stroke="white"/></svg>' : '';
      return `<div class="gm-card-item"${seen(w) ? '' : ' hidden'}><button type="button" class="gm-card-pick" data-card="${esc(w.card.id)}" aria-pressed="${selected}"
        aria-controls="gmWorkspace" title="${esc([label, '과제 ' + projectName, ...lines, ...chip.tip, ...origin].join('\n'))}"${compare ? ' disabled' : ''}>
        <strong>${check}${badge}<span>${esc(text)}</span>${w.card.done ? '<em>완료</em>' : ''}</strong>
        <small class="gm-card-project"><b>과제</b> ${esc(projectName)}</small>
        <span class="gm-card-meta"><small><i class="gm-card-doc" data-doc="${chip.stage}">${esc(chip.label)}</i>${esc(lines[0] || '')}</small>${lines.slice(1).map(s => '<small>' + esc(s) + '</small>').join('')}</span></button>`
        + (selected && !compare ? `<button type="button" class="gm-card-tools" aria-label="${esc(label)} 카드 관리" title="카드 관리" aria-controls="gmCardEdit" aria-expanded="${!edit.hidden}">
          <svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg></button>` : '') + '</div>';
    }).join('') + foot;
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
  more.addEventListener('click', () => {
    open = !open;
    if (!open) withDone = false;
    repaint();
  });
  list.addEventListener('click', e => {
    const btn = e.target.closest('button');
    if (!btn || btn.disabled) return;
    if ('doneToggle' in btn.dataset) {
      withDone = !withDone;
      repaint();
      list.querySelector('[data-done-toggle]')?.focus();
      return;
    }
    if (btn.dataset.card) {
      // 고르면 접는다 — 이미 고른 카드를 눌러도(패널은 같은 카드면 다시 그리지 않을 수 있다).
      if (open) {
        open = withDone = false;
        repaint();
      }
      return select(btn.dataset.card);
    }
    if (!edit.hidden) return cancel();
    edit.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    name.value = active.card.name;
    name.placeholder = '자동 · ' + caption(active);
    paintProjEdit();
    paintDocEdit();
    $('gmCardDone').textContent = active.card.done ? '완료 해제' : '완료 표시';
    name.focus();
    name.select();
  });
  // 과제 — 카드의 과제를 바꾸는 단 하나의 길이다(2026-12-19 사용자 지정: "자문은 과제가 픽스되어야 하는데 …" — 연결 과제 줄은 과제가 정해진 카드를 바꾸지 않는다).
  // 저장을 눌러야 바뀐다. 목록에 없는 지금 과제(R&D 탭에서 뺀 과제)는 그대로 남게 앞에 둔다. 고를 과제가 없으면 칸을 숨긴다.
  function paintProjEdit() {
    const list = projects() || [];
    const now = active.project || '';
    const opts = list.map(p => [p.name, p.alias && p.alias !== p.name ? '[' + p.alias + '] ' + p.name : p.name]);
    if (now && !list.some(p => p.name === now)) opts.unshift([now, now + ' (목록에 없음)']);
    if (!now) opts.unshift(['', '미선택']);
    projSel.innerHTML = opts.map(([value, text]) => '<option value="' + esc(value) + '">' + esc(text) + '</option>').join('');
    projSel.value = now;
    projRow.hidden = !list.length;
  }
  // 공문 — 이미 나간 자문(패널로 쓰지 않은 카드)도 사람이 고른다(2026-12-19). 자문 전·후 둘 다 있는 카드(패널로 둘 다 썼다)에만 '자문 전·후 공문' 이 선다.
  // 문서번호는 한쪽만 고른 때 그 쪽의 것 — 비워도 된다.
  function paintDocEdit() {
    const rows = active.partialDocs ? sourcePeople(active).flatMap(p => STAGES.flatMap(stage => {
      const rec = active.partialDocs[p.key]?.[stage];
      if (!rec) return [];
      const text = [p.expert.name, STAGE_LABEL[stage], rec.docNo, docStateLabel(rec, docState)].filter(Boolean).join(' · ');
      return [`<label><input type="checkbox" value="${esc(p.key)}" data-stage="${stage}">${esc(text)}</label>`];
    })) : [];
    partial.hidden = !rows.length;
    partial.innerHTML = rows.length ? '부분 공문 기록 해제 · 지울 기록을 체크하고 저장하세요.' + rows.join('') : '';
    const stage = docsStage(active.card.docs);
    docStage.querySelector('option[value="both"]')?.remove();
    if (stage === 'both') docStage.insertAdjacentHTML('beforeend', '<option value="both">' + STAGE_LABEL.both + '</option>');
    docStage.value = stage;
    docNo.value = stage === 'before' || stage === 'after' ? active.card.docs[stage].docNo : '';
    paintDocNo();
  }
  function paintDocNo() {
    docNo.disabled = docStage.value === 'none' || docStage.value === 'both';
    docNo.placeholder = docStage.value === 'both' ? '자문 전·후 각각 남아 있습니다' : docNo.disabled ? '' : '문서번호(모르면 비워 둡니다)';
  }
  function docsPicked() {
    const was = active.card.docs;
    const stage = docStage.value;
    if (stage === 'both') return was;
    if (stage !== 'before' && stage !== 'after') return undefined;
    return { [stage]: { ...(was?.[stage] || { at: '', by: 'user' }), docNo: docNo.value.trim().slice(0, 60) } };
  }
  // 과제는 저장(칸에서 Enter 도 저장)으로만 바꾼다 — 완료 표시는 과제 칸에서 고른 것을 쓰지 않는다(2026-12-19 fable·astra 협의).
  function save(done, withProject = true) {
    const forget = withProject ? [...partial.querySelectorAll('input:checked')].map(el => [el.value, el.dataset.stage]) : [];
    change({ name: name.value.trim(), done, docs: docsPicked(), forget, ...(withProject && !projRow.hidden ? { project: projSel.value } : {}) });
    cancel();
  }
  docStage.addEventListener('change', () => {
    // 고른 쪽에 기록이 있고 칸이 비었으면 그 번호를 채운다(둘 다 있던 카드에서 한쪽을 고르면 칸이 비어 있다). 적어 둔 번호는 그대로 둔다.
    const rec = active.card.docs?.[docStage.value];
    if (rec && !docNo.value.trim()) docNo.value = rec.docNo;
    paintDocNo();
    if (!docNo.disabled) docNo.focus();
  });
  $('gmCardCancel').addEventListener('click', cancel);
  $('gmCardSave').addEventListener('click', () => save(active.card.done));
  $('gmCardDone').addEventListener('click', () => save(!active.card.done, false));
  $('gmCardDelete').addEventListener('click', () => {
    $('gmCardWarning').textContent = '「' + activeLabel + '」 카드의 초안, 첨부 파일과 메일 작성 기록을 삭제할까요? 동기화하면 OneDrive와 다른 PC에서도 삭제되며 다시 받을 수 없습니다. Outlook 메일과 전자결재 문서는 유지됩니다.';
    confirm.hidden = false;
    $('gmCardKeep').focus();
  });
  $('gmCardKeep').addEventListener('click', () => { confirm.hidden = true; name.focus(); });
  $('gmCardRemove').addEventListener('click', () => remove(active.card.id));
  edit.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'Escape') cancel();
    if (e.key === 'Enter' && (e.target === name || e.target === docNo)) save(active.card.done);
  });
  return { paint };
}
