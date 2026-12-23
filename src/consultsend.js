// 메일 탭 자문 서류 송부의 바깥 쪽 — 자문 카드·과제·행정 담당 찾기, 보내는 글, 디스패처로 보내기(행위 mail.handoff — actions/spec/mail/handoff.yaml).
// 2026-12-19 사용자 지정: "다운받아 송부하기로 하고 행정 담당자에게 보낸 공문과 함께 보낼 수 있도록 해줘, 여기에서도 각 위원별 확인된 자문위원의 내용을 각 zip 파일로
// 담당 행정지원에게 보내도록 해줘, 각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘". 계획은 fable·astra 와 정함(spec/mail.md 2026-12-19).
//
// 메일 탭(mailtrack/)은 이 파일을 import 하지 않는다 — sidepanel.js 가 createConsultSend(...) 를 createMailPanel 의 consultHandoff 로 꽂는다(mailtrack/CLAUDE.md 의 경계).
// 메일 탭은 위원별 PDF와 ZIP(mailtrack/handoffpdf.js)과 팝업·기록을 맡고, 여기는 받는 사람을 찾고 행위를 돌린다.
//
// 카드와 과제가 하나로 확인되면 그 과제의 행정담당자를 사내 주소록에서 찾는다.
// 기안함의 같은 자문 품의에서 찾은 연구지원팀 참조자는 후보로만 보여 준다.

import { BOOK_KEY as RND_KEY, normalizeBook } from './rnd.js';
import { adminHit, channelOf, teamsWhy } from './send.js';
import { consultAdmins, consultProject } from './consultadmin.js';
import { findConsultPrior } from './consultprior.js';
import { memoSuggest } from './memo.js';
import { teamsState } from './teams.js';
import { docUrl, isDocId } from './consultdoc.js';
import { ORIGIN } from './config.js';

const STAGES = [['before', '자문 전 공문'], ['after', '자문 후 공문']];
const isAuto = (input) => input?.state === '전원 필수 서류 수신 · 자동 송부' && input.count == null;
const squash = (s) => String(s || '').replace(/\s/g, '').toLowerCase();
/** 오늘(이 PC 의 날짜, YYYY-MM-DD) — 행위의 사전설정 today. sidepanel 은 todayStr 을 준다. */
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** 새 송부의 편집 초안. 선택한 위원에 맞춰 만들고 원문 번호를 확인하지 못했으면 공문 표현을 뺀다. */
export function paymentDraft({ who, plan = {}, count = 1 }) {
  const label = (plan.alias || plan.project || '').trim().replace(/^\[(.+)\]$/, '$1');
  const name = String(who || '').split(/[(（]/)[0].trim();
  const person = count > 1 ? `자문위원 ${count}명의 ` : name && !name.includes('@') ? name + ' 위원의 ' : '';
  const attachment = count > 1 ? '위원별 증빙 서류를 PDF로 병합해 ZIP 한 파일로 첨부합니다.' : '증빙 서류를 첨부합니다.';
  const doc = plan.docTitle ? `「${plan.docTitle}」${plan.documentNumber ? `(${plan.documentNumber})` : ''}` : plan.documentNumber || '';
  const ref = doc ? `공문 ${doc}에 따라 ` : '';
  return {
    messageTitle: (label ? `[${label}] ` : '') + '자문비 지출 요청',
    messageBody: `${ref}${person}자문비 지출을 요청드립니다.\n${attachment}`,
  };
}

/** 새 기록은 편집한 두 칸을 쓴다. 기존에 승인한 자동 송부는 승인할 때의 문구를 그대로 유지한다. */
export function consultSendTitle(i) {
  return i.messageTitle || `자문 서류 송부 — ${i.who}`;
}

/** 새 본문은 빈 줄도 유지한다. 이전 승인에만 당시 서식을 적용한다. */
export function consultSendLines(i) {
  if (i.messageBody) {
    // 공문 링크는 주소가 길어 본문 칸에 적지 않고 끝에 글자 링크 한 줄로 붙인다(2026-12-24). eclass 주소만.
    const link = String(i.docUrl || '').startsWith(ORIGIN + '/') ? [{ text: `공문 보기: ${i.docTitle || '관련 공문'}`, href: i.docUrl }] : [];
    return [...i.messageBody.split(/\r\n?|\n/), ...link];
  }
  return [
    i.project ? `과제: ${i.project}` : '',
    `자문: ${i.subject}`,
    `위원: ${i.who}`,
    i.docs ? `관련 공문: ${i.docs}` : '',
    i.state ? `서류: ${i.state}` : '',
    `첨부: ${i.file}${i.count ? ` (위원별 PDF ${i.count}개)` : ''}`,
    '신분증·통장 사본 등 개인정보가 들어 있습니다 — 업무에만 쓰고 보관에 유의해 주세요.',
  ].filter(Boolean);
}

/**
 * 자문 카드의 공문 기록 한 줄 — '자문 후 공문 KRS-2026-0123(2026-12-19)', 둘 다면 ' · ' 로. 기록이 없으면 빈 글.
 * @param {{ before?: { at?: string, docNo?: string }, after?: { at?: string, docNo?: string } }|null} docs gmconsultcards.js normalizeDocs 의 꼴
 */
export function docsLine(docs) {
  return STAGES.filter(([k]) => docs?.[k]).map(([k, label]) => {
    const d = docs[k];
    const no = String(d.docNo || '').trim();
    const at = /^\d{4}-\d{2}-\d{2}$/.test(d.at || '') ? d.at : '';
    return `${label}${no ? ` ${no}` : ''}${at ? `(${at})` : ''}`;
  }).join(' · ');
}

/** 과제의 보이는 이름 — '[별칭] 과제명'(별칭이 이름과 같거나 없으면 과제명만). */
export const projectLabel = (p) => (p ? (p.alias && squash(p.alias) !== squash(p.name) ? `[${p.alias}] ${p.name}` : p.name) : '');

/**
 * @param {{ actions: object, cardOf: (assignments: object[]) => Promise<{ count: number, name?: string, project?: string, docs?: object|null }>,
 *   storage?: (keys: string|string[]) => Promise<object>, suggest?: typeof memoSuggest, teams?: typeof teamsState, today?: () => string }} deps
 *   actions 는 디스패처(mail.handoff 가 등록된 것 — actions/runners/mail.js registerMail), cardOf 는 공문 탭의 consultCardOf.
 */
export function createConsultSend({ actions, cardOf, storage = (keys) => chrome.storage.local.get(keys), suggest = memoSuggest, teams = teamsState, today = localToday, prior = findConsultPrior, docTitle = async () => '' } = {}) {
  // 한 번 연 송부 창 또는 한 번의 발송 직전 검사 안에서만 같은 조회를 공유한다.
  function once(cache, key, read) {
    if (!cache.has(key)) cache.set(key, Promise.resolve().then(read));
    return cache.get(key);
  }

  /**
   * 보낼 곳을 찾는다 — 던지지 않는다. why 는 받는 사람을 저절로 정하지 못한 까닭(정했으면 빈 글).
   * @param {{ assignments: object[] }} o 보낸 메일의 배정(mailtrack consult.js liveAssignments)
   * @returns {Promise<{ card: object|null, cards: number, project: string, docs: string, admin: { name: string, role: string }|null, to: object|null, hits: object[], why: string }>}
   */
  async function plan({ assignments, sentAt, lookups = new Map() }) {
    const out = { card: null, cards: 0, project: '', docs: '', admin: null, to: null, hits: [], why: '' };
    let card = null;
    try { card = typeof cardOf === 'function' ? await cardOf(assignments) : null; } catch { card = null; }
    out.cards = card?.count || 0;
    if (!card || card.count !== 1) {
      out.why = out.cards > 1 ? `이 위원이 든 자문 카드가 ${out.cards}장이라 과제를 하나로 정하지 못했습니다` : '이 메일의 자문 카드를 찾지 못했습니다(지웠거나 위원·문건이 바뀜)';
      return out;
    }
    out.card = { name: card.name || '', project: card.project || '' };
    out.docs = docsLine(card.docs);
    const docNo = String(card.docs?.before?.docNo || card.docs?.after?.docNo || '').trim();
    // 기안함의 DOCID와 품의서 머리의 EA Id./Doc No.는 다른 번호다.
    out.documentNumber = isDocId(docNo) ? '' : docNo;
    out.docUrl = docUrl(docNo);
    if (out.docUrl) out.docTitle = await once(lookups, 'doc:' + docNo, () => docTitle(docNo)).catch(() => '');
    const projects = await once(lookups, 'projects', async () => {
      const raw = await storage(RND_KEY);
      return normalizeBook(raw?.[RND_KEY] || {}).projects;
    }).catch(() => []);
    const project = consultProject(projects, card);
    out.project = projectLabel(project) || card.project || '';
    if (!project) { out.why = card.project ? `R&D 탭에서 과제 '${card.project}' 를 찾지 못했습니다. 일치하는 과제가 하나인지 확인해 주세요.` : '자문 카드에 과제가 없습니다'; return out; }
    out.alias = project.alias || '';
    const admins = consultAdmins(project, sentAt);
    const names = card.names || [];
    let match = null;
    if (sentAt && names.length && (!out.documentNumber || !admins.length || !card.docs?.before)) {
      const topics = card.assignments?.length ? card.assignments : assignments;
      const time = Date.parse(sentAt);
      const day = Number.isFinite(time) ? Math.floor((time + 9 * 3600000) / 86400000) : null;
      const key = JSON.stringify(['prior', card.id, project.id, day, names, topics, card.docs]);
      match = await once(lookups, key, () => prior({ project, assignments: topics, names, sentAt, docs: card.docs }))
        .catch(() => { out.lookupFailed = true; return null; });
      if (match?.docNo) {
        out.documentNumber = match.docNo;
        out.docUrl = docUrl(match.id) || out.docUrl;
        out.docTitle = match.title || out.docTitle;
        out.docs = docsLine({ ...card.docs, before: { docNo: match.docNo, at: match.at } });
      }
    }
    if (admins.length > 1) {
      out.why = '행정담당자 후보가 여러 명입니다. 받는 사람을 선택해 주세요.';
      const groups = await Promise.all(admins.map(a => once(lookups, 'name:' + a.name, () => suggest(a.name)).catch(() => [])));
      out.hits = [...new Map(groups.flatMap((group, k) => group.filter(h => h.id && squash(h.name) === squash(admins[k].name))).map(h => [h.id, h])).values()];
      return out;
    }
    out.admin = admins[0] || null;
    if (!out.admin && match?.reference?.name) {
      const ref = match.reference;
      out.candidate = ref;
      out.why = '이 공문의 참조자입니다. 자문비 담당자가 맞으면 선택해 주세요.';
      const hits = await once(lookups, 'name:' + ref.name, () => suggest(ref.name)).catch(() => []);
      out.hits = hits.filter(h => h.id && squash(h.name) === squash(ref.name) && squash(h.dept) === squash(ref.dept));
      return out;
    }
    if (!out.admin) {
      const path = `R&D › ${project.alias || project.name} › 참여인력`;
      out.why = project.support.length
        ? `${path}의 행정지원 ${project.support.length}명 중 행정담당자를 구분할 수 없습니다. 맡은 일을 확인하거나 이름 또는 ID로 찾아 주세요.`
        : `${path}에 등록된 행정지원이 없습니다. 해당 과제에 담당자를 추가하거나 여기서 이름 또는 ID로 찾아 주세요.`;
      return out;
    }
    try {
      out.hits = await once(lookups, 'name:' + out.admin.name, () => suggest(out.admin.name));
    } catch (e) {
      out.why = `행정 담당 ${out.admin.name} 의 사내 ID 를 찾지 못했습니다 — ${String(e?.message || e).slice(0, 120)}`;
      return out;
    }
    const hit = adminHit(out.hits, out.admin);
    out.to = hit?.id ? hit : null;
    if (!out.to) out.why = out.hits.length ? `행정 담당 ${out.admin.name} 와 이름이 같은 사람이 ${out.hits.filter((h) => squash(h.name) === squash(out.admin.name)).length || out.hits.length}명입니다 — 골라 주세요` : `행정 담당 ${out.admin.name} 을 사내에서 찾지 못했습니다`;
    return out;
  }

  /** 보내는 길 — Teams MCP 가 닿고 파일 도구가 있으면 Teams, 아니면 쪽지. why 는 Teams 로 갈 수 없는 까닭. 던지지 않는다. */
  async function way(want = '') {
    const t = await teams().catch(() => null);
    const c = channelOf(t, want);
    return { channel: c.channel, teams: !teamsWhy(t), why: teamsWhy(t) };
  }

  /** 사람이 보내기를 누르거나 자동 송부를 켠 순간에만 묶음 기록과 그 확인 지문을 짝짓는다. */
  function confirmInput(input) {
    if (input.messageTitle != null || input.messageBody != null) {
      if (!input.messageTitle?.trim() || !input.messageBody?.trim() || /[\r\n\u2028\u2029]/.test(input.messageTitle)) {
        throw new Error('한 줄 제목과 본문을 모두 입력해 주세요.');
      }
    }
    const { record } = actions.build('mail.handoff', { input, preset: { today: today() } });
    return { record, confirmed: record.hash };
  }

  /** 자동 송부를 켤 때 확인한 기록을 저장용으로 돌려준다. 아직 받지 않은 파일 수는 적지 않는다. */
  function approve(input) {
    if (!isAuto(input)) throw new Error('자동 송부는 전원 수신 문구만 쓰고 파일 수는 비워 주세요.');
    return confirmInput(input);
  }

  /** 실행 직전 디스패처가 관문을 다시 거쳐 기록과 사람이 확인한 지문이 같은지 검사한다. */
  function run({ record, confirmed }, file, onStage) {
    const input = record.input;
    return actions.run(record, {
      confirmed, file, onStage,
      text: `자문 서류 송부 실패: ${input.who}`, data: { channel: input.channel, to: input.to?.id, file: input.file },
      outcome: async (r) => ({ text: `자문 서류 송부(${r.channel === 'teams' ? 'Teams' : '쪽지'}): ${input.who} → ${input.to?.name || input.to?.id}`, data: { channel: r.channel, to: r.to, file: r.file, size: r.size } }),
    });
  }

  /** 송부 팝업의 보내기를 누른 핸들러에서 바로 보낸다. */
  async function send({ input, file, onStage }) {
    return run(confirmInput(input), file, onStage);
  }

  /** 전원 수신 뒤에는 저장했던 승인만 쓴다. 날짜·받는 사람·채널을 다시 정하거나 지문을 새로 만들지 않는다. */
  async function sendApproved({ approval, file, onStage }) {
    const record = approval?.record;
    if (record?.action !== 'mail.handoff' || record.v !== 1 || record.by !== 'ui' || !isAuto(record.input)) {
      throw new Error('사람이 확인한 자문 서류 자동 송부 기록이 없습니다.');
    }
    return run(approval, file, onStage);
  }

  return { plan, way, send, approve, sendApproved, find: (q) => suggest(q), draft: paymentDraft, title: consultSendTitle, lines: consultSendLines };
}
