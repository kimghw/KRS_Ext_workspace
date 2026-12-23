// 공문을 쓸 때만 카드별 배정을 모은다. 명단과 발송 내역, 파일은 원래 카드에 그대로 둔다.
import { casesOf, consultAuto, consultSubject } from './gongmun.js';
import { consultCosts } from './consult.js';
import { feeSummary } from './consultfee.js';
import { consultPeriodDraft } from './consultterms.js';
import { addrsOf, expertOf } from './gmmail.js';

const identity = (e) => JSON.stringify([e.name, e.org, e.title, e.email].map(x => String(x || '').trim().toLowerCase()));
const unique = (arr) => [...new Set(arr.filter(Boolean))];

// 메일 장부의 order는 원본 위원 순번이다. 예전 카드에는 한 사람이 보고서마다 한 줄씩 들어 있다.
export function sourcePeople(work, limits = {}, sources = work.files, costs) {
  const { draft, consult, card } = work;
  const edited = consult?.edited && Array.isArray(consult.experts);
  const experts = edited ? consult.experts : casesOf(draft.cases);
  // 아직 열지 않은 카드도 한 번만 계산하고, 선택할 때는 위원이 맡은 줄과 그 줄의 조건을 함께 옮긴다.
  const model = edited && Array.isArray(consult.works) ? consult : null;
  if (!costs || (model && experts.some(e => !costs.byExpert.has(e)))) {
    costs = consultCosts(model, draft, sources, limits);
  }
  const byName = new Map();
  experts.forEach((expert, index) => {
    const name = String(expert.name || '').trim();
    if (!name) return;
    const id = identity(expert);
    if (!byName.has(id)) {
      const key = JSON.stringify([card.id, expert.id || id]);
      byName.set(id, { key, expert, experts: [], index, lines: [], docs: { ...card.docs, ...work.partialDocs?.[key] } });
    }
    const person = byName.get(id);
    person.experts.push(expert);
    if (model) person.lines.push(...(costs.byExpert.get(expert)?.lines || []));
  });
  if (!model) for (const line of costs.lines) {
    byName.get(identity(line.row))?.lines.push(line);
  }
  return [...byName.values()].map(p => {
    const summary = model && p.experts.length === 1 ? costs.byExpert.get(p.expert) : feeSummary(p.lines);
    return { ...p, rows: p.lines.map(line => line.row), total: summary.total };
  });
}

export function mergeCandidates(works, limits, filesOf = w => w.files, activeCosts) {
  const project = works[0]?.project;
  if (!String(project || '').trim()) return [];
  return works.filter(w => w.project === project)
    .sort((a, b) => a.card.no - b.card.no || a.card.id.localeCompare(b.card.id))
    .map(work => ({ work, people: sourcePeople(work, limits, filesOf(work), work === works[0] ? activeCosts : undefined) }));
}

// 선택 순서와 무관하게 카드·위원·건 순서를 보존한다. 문건이 있을 때 미배정인 위원은 비용도 배정도 없다.
export function selectedParts(groups, selected) {
  return groups.flatMap(({ work, people }) => {
    const members = people.filter(p => p.rows.length && selected.has(p.key));
    if (!members.length) return [];
    return [{ work, members, full: people.length === members.length,
      experts: members.flatMap(p => p.experts), lines: members.flatMap(p => p.lines), rows: members.flatMap(p => p.rows) }];
  });
}

export function mergedDraft(active, parts) {
  const cases = parts.flatMap(p => p.rows);
  const drafts = parts.map(p => consultPeriodDraft(p.work, p.experts));
  const base = parts.find(p => p.work === active)?.work.draft || drafts[0] || active.draft;
  const dates = drafts.flatMap(d => [d.from, d.to]).filter(Boolean).sort();
  const subjects = parts.flatMap(({ work, rows }) => {
    const value = (!work.autoSubject && work.draft.subject) || consultSubject(rows);
    return value.split(/\r?\n/).map(s => s.trim());
  });
  const costs = feeSummary(cases);
  const draft = {
    ...base, cases, expert: '', affiliation: '', fee: null, attach: [],
    subject: unique(subjects).join('\n'), unit: costs.unit,
    from: dates[0] || '', to: dates.at(-1) || '',
  };
  // 서로 다른 단가는 각 행에서 이미 계산했다. 비어 있는 다른 방식의 단가를 서면 단가로 채우지 않는다.
  return consultAuto(draft, { touched: ['unit'], calculated: true, costs }).draft;
}

// 같은 위원의 서로 다른 라운드 배정도 각각의 원본 메일로 찾는다. 선택하지 않은 배정을 합친 표로 재매칭하지 않는다.
export function mergedOrder(parts, all, mail = {}) {
  const slots = new Map();
  let next = 0;
  for (const { work, members } of parts) {
    slots.set(work, new Map(members.map(p => [p.index, next++])));
  }
  // 위원별 발송 묶음을 기록한 카드가 하나면 같은 주소·문건을 다시 보낸 라운드도 구별할 수 있다.
  const batches = new Map();
  for (const work of all) {
    const slot = mail[work.card.id];
    for (const batch of unique([slot?.batch?.id, ...(slot?.sent || []).map(s => s.batch)])) {
      batches.set(batch, batches.has(batch) ? null : work);
    }
  }
  return (address, topics, batch) => {
    const source = batches.get(batch);
    if (source) return slots.get(source)?.get(expertOf(address, topics, source)) ?? -1;
    const matches = [];
    for (const work of all) {
      const index = expertOf(address, topics, work, all.filter(w => w !== work));
      if (index >= 0) matches.push(slots.get(work)?.get(index));
    }
    // 주소와 문건만으로 다른 과제·미선택 라운드와 구별할 수 없는 회신은 자동 첨부하지 않는다.
    return matches.length === 1 && matches[0] != null ? matches[0] : -1;
  };
}

// 자문 전 공문이 없는 배정에서만 개인 서류를 가져온다. 단일 카드에서 일부만 먼저 공문을 쓴 경우도 같다.
export function personalPolicy(work) {
  if (!work.merge && !work.partialDocs) return !work.card?.docs?.before;
  const members = work.merge?.members || sourcePeople(work);
  const need = new Set();
  members.forEach((p, i) => { if (!p.docs.before) need.add(work.merge ? i : p.index); });
  if (!need.size) return false;
  return need.size === members.length || (index => need.has(index));
}

export function docsForAssignments(work, assignments) {
  if (!work.partialDocs) return work.card.docs || null;
  const addresses = new Set(assignments.map(a => a.address.toLowerCase()));
  const people = sourcePeople(work).filter(p => addrsOf(p.expert.email).list.some(a => addresses.has(a.toLowerCase())));
  const docs = {};
  for (const stage of ['before', 'after']) {
    const rec = people[0]?.docs[stage];
    if (rec && people.every(p => p.docs[stage]?.docNo === rec.docNo)) docs[stage] = rec;
  }
  return Object.keys(docs).length ? docs : null;
}

// 전체 참여 카드에만 기존 공문 표시를 적용한다. 부분 참여는 위원별로 보관해 다음 공문에서 제외 여부를 확인할 수 있다.
export function recordConsultDoc({ work, full, members }, stage, doc) {
  if (full) work.card.docs = { ...work.card.docs, [stage]: doc };
  else {
    work.partialDocs ||= {};
    for (const p of members) work.partialDocs[p.key] = { ...work.partialDocs[p.key], [stage]: doc };
  }
  if (full && work.partialDocs) {
    for (const key of Object.keys(work.partialDocs)) {
      delete work.partialDocs[key][stage];
      if (!Object.keys(work.partialDocs[key]).length) delete work.partialDocs[key];
    }
    if (!Object.keys(work.partialDocs).length) delete work.partialDocs;
  }
}
