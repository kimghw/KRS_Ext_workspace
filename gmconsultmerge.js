// 공문작성 탭의 선택은 이 패널에서만 유지한다. 일반 카드/메일 목록에 가상 카드를 보태지 않는다.
import { cardTitle, docChip } from './gmconsultcards.js';
import { mergeCandidates, mergedDraft, selectedParts } from './src/consultmerge.js';
import { mergeAttachments } from './src/consultmergeattach.js';
import { mergedTerms } from './src/consultterms.js';
import { addrsOf } from './src/gmmail.js';
import { consultTotal, won } from './src/gongmun.js';
import { caseLimits } from './gmconsultbox.js';

export function createMergePicker({ $, escapeHtml: esc, changed, readFiles }) {
  const root = $('gmMerge'), list = $('gmMergeList'), note = $('gmMergeNote');
  const picker = $('gmMergePicker');
  let groups = [], selected = null, owner = '', last = '', edits = {}, signature = '';
  // 1R과 2R에 같은 자료가 있어도 한 부만 세려면 파일을 대조해야 한다. 선택한 카드만 읽고 해제하면 놓는다.
  const loaded = new Map();
  const filesOf = work => work.files || loaded.get(work)?.files;
  function prepareFiles(parts, after) {
    // 자문 후에도 여러 ZIP을 올린 카드에서는 같은 문건을 두 번 청구하지 않도록 원본을 대조한다.
    const wanted = new Set(parts.map(p => p.work).filter(w => !after ||
      new Set((w.consult?.files || []).filter(f => f.tab === 'works' && f.path).map(f => f.src)).size > 1));
    for (const w of loaded.keys()) if (!wanted.has(w)) loaded.delete(w);
    for (const w of wanted) {
      if (w.files || loaded.has(w)) continue;
      const item = { pending: true };
      loaded.set(w, item);
      readFiles(w.card.id).then(files => { item.files = files; }, () => { item.failed = true; }).finally(() => {
        item.pending = false;
        if (loaded.get(w) === item) changed();
      });
    }
    return mergeAttachments(after ? [] : parts.map(part => {
      const w = part.work;
      return { ...part, work: { ...w, files: filesOf(w) } };
    }));
  }

  function choose(keys) {
    if (picker.disabled) return;
    selected = keys;
    changed();
  }
  const eligible = () => groups.flatMap(g => g.people).filter(p => p.rows.length);
  $('gmMergeAll').addEventListener('click', () => choose(new Set(eligible().map(p => p.key))));
  $('gmMergeSent').addEventListener('click', () => choose(new Set(eligible().filter(p => p.sent).map(p => p.key))));
  $('gmMergeReset').addEventListener('click', () => choose(null));
  list.addEventListener('change', e => {
    const { mergeCard, source, mergePerson } = e.target.dataset;
    const group = groups.find(g => g.work.card.id === (mergeCard || source));
    if (!group) return;
    const keys = new Set(eligible().filter(p => p.checked).map(p => p.key));
    for (const p of group.people) {
      if (!p.rows.length || (!mergeCard && p.index !== Number(mergePerson))) continue;
      if (e.target.checked) keys.add(p.key);
      else keys.delete(p.key);
    }
    choose(keys);
  });

  function draw(active, mail) {
    const roots = new Set(groups.map(g => g.work.card.rootId));
    let hasSent = false;
    const html = groups.map(({ work, people }) => {
      const card = work.card;
      const id = esc(card.id);
      const round = card.round || (roots.has(card.id) ? 1 : 0);
      const label = (round ? round + 'R · ' : '') + cardTitle(work);
      const records = mail[card.id]?.sent || [];
      const sent = new Set(records.flatMap(s => s.to || []).map(a => String(a).toLowerCase()));
      const rows = people.map(p => {
        const e = p.expert;
        // 발송 뒤 주소를 고친 경우, 위원별 발송에 남은 성명은 선택에만 쓴다. 회신·서류는 주소와 문건으로만 찾는다.
        const byAddress = addrsOf(e.email).list.some(a => sent.has(a.toLowerCase()));
        const named = records.some(s => s.name === e.name) && people.filter(x => x.expert.name === e.name).length === 1;
        p.sent = byAddress || named;
        hasSent ||= p.sent;
        const cost = consultTotal({ cases: p.rows });
        const doc = docChip(p.docs);
        const sub = [e.org, e.title, byAddress ? '발송함' : named && '발송 기록(이름 일치)', doc.stage !== 'none' && doc.label].filter(Boolean).join(' · ');
        const details = [e.email, ...p.rows.map(r => r.report || r.topic), ...doc.tip].filter(Boolean).join('\n');
        return `<label title="${esc(details)}"><input type="checkbox" data-source="${id}" data-merge-person="${p.index}"${p.rows.length ? '' : ' disabled'}>
          <span>${esc(e.name)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>
          <b>${p.rows.length ? p.rows.length + '건' + (cost == null ? '' : ' · ' + won(cost)) : '미배정'}</b></label>`;
      }).join('');
      const count = people.filter(p => p.rows.length).length;
      return `<details class="gm-merge-source">
        <summary title="${esc(label)} · 위원 목록 펼치기/접기"><input type="checkbox" data-merge-card="${id}" aria-label="${esc(label)} 위원 전체 선택"${count ? '' : ' disabled'}>
          <span>${esc(label)}</span>${work === active ? '<small>현재</small>' : ''}${card.done ? '<small>완료</small>' : ''}<b></b></summary>
        ${rows || '<p>등록된 위원이 없습니다.</p>'}</details>`;
    }).join('');
    $('gmMergeSent').hidden = !hasSent;
    if (html !== last) {
      const scroll = list.scrollTop;
      const open = new Map([...list.querySelectorAll('[data-merge-card]')].map(el => [el.dataset.mergeCard, el.closest('details').open]));
      list.innerHTML = last = html;
      list.querySelectorAll('.gm-merge-source').forEach((el, i) => {
        el.open = open.get(groups[i].work.card.id) ?? groups[i].people.length <= 3;
      });
      list.scrollTop = scroll;
    }
    // 체크 때마다 줄을 다시 만들면 키보드 초점과 스크롤을 잃는다.
    const checks = list.querySelectorAll('[data-merge-card]');
    const people = list.querySelectorAll('[data-merge-person]');
    let i = 0;
    groups.forEach((group, j) => {
      let count = 0, total = 0;
      for (const p of group.people) {
        p.checked = !!p.rows.length && (selected ? selected.has(p.key) : group.work === active);
        people[i++].checked = p.checked;
        if (p.rows.length) total++;
        if (p.checked) count++;
      }
      checks[j].checked = total > 0 && total === count;
      checks[j].indeterminate = count > 0 && count < total;
      checks[j].parentElement.querySelector('b').textContent = `${count}/${total}명`;
    });
  }

  function update(works, mail) {
    const active = works[0];
    const next = JSON.stringify([active?.card.id, active?.project]);
    if (owner !== next) {
      owner = next;
      selected = null;
      root.open = false;
    }
    const limits = caseLimits('consult');
    groups = mergeCandidates(works, limits, filesOf);
    root.hidden = !groups.length || (groups.length < 2 && !active.partialDocs);
    if (root.hidden) {
      selected = null;
      list.textContent = last = '';
    } else draw(active, mail);
    root.classList.toggle('merged', !!selected);
    if (!selected) {
      loaded.clear();
      signature = '';
      edits = {};
      $('gmMergeSummary').textContent = `같은 과제 ${groups.length}개 카드 · 현재 카드만`;
      note.hidden = true;
      return null;
    }
    const parts = selectedParts(groups, selected);
    const members = parts.flatMap(p => p.members);
    const draft = mergedDraft(active, parts);
    const terms = mergedTerms(parts, filesOf);
    const after = active.stage === 'after';
    const { groups: attachments, sources } = prepareFiles(parts, after);
    draft.attach = attachments.map(({ label, files, count }) => ({ label, files, count }));
    const keys = members.map(p => p.key);
    const key = JSON.stringify(keys);
    const sig = JSON.stringify([key, draft.cases, terms, draft.subject, draft.from, draft.to, draft.method, draft.place, draft.purpose, draft.reason, draft.account]);
    if (sig !== signature) { edits = {}; signature = sig; }
    const edit = edits[after ? 'after' : 'before'] ||= {};
    const count = new Set(draft.cases.map(r => JSON.stringify([r.name, r.org, r.title, r.email.toLowerCase()]))).size;
    const limit = limits.rows;
    const issue = !members.length ? '공문에 넣을 위원을 선택하세요.'
      : members.length !== selected.size ? '배정이 바뀌었습니다. 공문에 넣을 위원을 다시 선택하세요.'
      : draft.cases.length > limit ? `공문 한 건에는 자문 ${limit}건까지 넣을 수 있습니다. 위원을 나누어 선택하세요.`
      : [...loaded.values()].some(x => x.pending) ? '선택한 카드의 첨부를 확인하고 있습니다.'
      : [...loaded.values()].some(x => x.failed) ? '선택한 카드의 첨부를 읽지 못했습니다. 카드를 다시 선택하세요.'
      : !after && parts.some(p => p.work.consult?.opinionDirty) ? '선택한 카드의 자문의견서 양식을 먼저 갱신하세요.' : '';
    $('gmMergeSummary').textContent = [`${parts.length}개 카드`, `${count}명`, `${draft.cases.length}건`, draft.fee != null && won(draft.fee)].filter(Boolean).join(' · ');
    const differs = ['method', 'place', 'purpose', 'reason', 'account'].some(k => new Set(parts.map(p => p.work.draft[k] || '')).size > 1);
    note.textContent = issue || (differs ? '카드마다 자문 조건이 다릅니다. 선택한 카드 중 현재 카드 또는 첫 카드의 공통 내용을 사용하니 본문을 확인하세요.' : '');
    note.hidden = !note.textContent;
    return { card: { id: active.card.id }, project: active.project, stage: active.stage, setting: active.setting, rank: active.rank,
      draft, ...edit, files: sources, merge: { key, parts, members, terms, attachments, edit, issue } };
  }
  return { update, lock: value => { picker.disabled = value; } };
}
