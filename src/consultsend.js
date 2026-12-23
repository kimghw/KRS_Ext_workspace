// 메일 탭 자문 서류 송부의 바깥 쪽 — 자문 카드·과제·행정 담당 찾기, 보내는 글, 디스패처로 보내기(행위 mail.handoff — actions/spec/mail/handoff.yaml).
// 2026-12-19 사용자 지정: "다운받아 송부하기로 하고 행정 담당자에게 보낸 공문과 함께 보낼 수 있도록 해줘, 여기에서도 각 위원별 확인된 자문위원의 내용을 각 zip 파일로
// 담당 행정지원에게 보내도록 해줘, 각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘". 계획은 fable·astra 와 정함(spec/mail.md 2026-12-19).
//
// 메일 탭(mailtrack/)은 이 파일을 import 하지 않는다 — sidepanel.js 가 createConsultSend(...) 를 createMailPanel 의 consultHandoff 로 꽂는다(mailtrack/CLAUDE.md 의 경계).
// 메일 탭은 위원 ZIP(mailtrack/handoff.js)과 팝업·기록을 맡고, 여기는 받는 사람을 찾고 행위를 돌린다.
//
// 받는 사람: 보낸 메일의 배정(위원 주소 · 맡은 문건)과 같은 자문 카드가 꼭 하나일 때(공문 탭 consultCardOf — sameAssignments) 그 카드의 과제 → R&D 장부의 과제 → 행정지원의
// 행정 담당(src/send.js adminOf — 맡은 일에 '행정' 이 든 첫 사람, 없으면 첫 사람) → 쪽지의 받는 사람 찾기(memoSuggest)에서 이름이 꼭 하나(adminHit)면 그 사람.
// 어느 단계에서든 하나로 정하지 못하면 까닭을 돌려주고, 팝업이 이름·ID 로 찾는 칸을 연다 — 추측한 사람에게 보내지 않는다. 수동 송부와 자동 송부 모두 사람이 받는 사람을 확인한다.
// "공문과 함께": 그 자문 카드의 공문 기록(자문 전/후 공문 · 문서번호 · 날짜 — 공문 탭이 남기거나 사람이 카드에서 고른 것)을 보내는 글에 적는다. 기록이 없으면 줄을 뺀다(막지 않는다).

import { BOOK_KEY as RND_KEY, normalizeBook } from './rnd.js';
import { adminOf, adminHit, channelOf, teamsWhy } from './send.js';
import { memoSuggest } from './memo.js';
import { teamsState } from './teams.js';

const STAGES = [['before', '자문 전 공문'], ['after', '자문 후 공문']];
const isAuto = (input) => input?.state === '전원 필수 서류 수신 · 자동 송부' && input.count == null;
const squash = (s) => String(s || '').replace(/\s/g, '').toLowerCase();
/** 오늘(이 PC 의 날짜, YYYY-MM-DD) — 행위의 사전설정 today. sidepanel 은 todayStr 을 준다. */
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** 보내는 글의 제목 — '자문 서류 송부 — 최정환(한국해양대학교)'. 기록의 칸(actions/spec/mail/handoff.yaml)으로만 짓는다. */
export function consultSendTitle(i) {
  return `자문 서류 송부 — ${i.who}`;
}

/** 보내는 글의 줄 — 과제 · 자문 · 위원 · 관련 공문 · 서류 상태 · 첨부, 그리고 개인정보 한 줄. 빈 칸의 줄은 뺀다. */
export function consultSendLines(i) {
  return [
    i.project ? `과제: ${i.project}` : '',
    `자문: ${i.subject}`,
    `위원: ${i.who}`,
    i.docs ? `관련 공문: ${i.docs}` : '',
    i.state ? `서류: ${i.state}` : '',
    `첨부: ${i.file}${i.count ? ` (받은 파일 ${i.count}개와 서류목록)` : ''}`,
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
export function createConsultSend({ actions, cardOf, storage = (keys) => chrome.storage.local.get(keys), suggest = memoSuggest, teams = teamsState, today = localToday, now = () => Date.now() } = {}) {
  // 묶음의 위원마다 plan 을 부르면 같은 행정 담당을 eclass 에 되풀이해 묻게 된다 — 이름으로 찾은 결과를 5분 기억한다(실패는 기억하지 않는다).
  const hitsKept = new Map();
  async function hitsOf(name) {
    const kept = hitsKept.get(name);
    if (kept && now() - kept.at < 5 * 60_000) return kept.hits;
    const hits = await suggest(name);
    hitsKept.set(name, { at: now(), hits });
    return hits;
  }

  /** R&D 장부의 과제 — 이름(없으면 별칭)이 같은 것. 장부를 못 읽으면 null. */
  async function projectOf(name) {
    if (!name) return null;
    const raw = (await storage(RND_KEY).catch(() => ({})))?.[RND_KEY];
    const projects = normalizeBook(raw || {}).projects;
    return projects.find((p) => p.name === name) || projects.find((p) => squash(p.alias) === squash(name)) || null;
  }

  /**
   * 보낼 곳을 찾는다 — 던지지 않는다. why 는 받는 사람을 저절로 정하지 못한 까닭(정했으면 빈 글).
   * @param {{ assignments: object[] }} o 보낸 메일의 배정(mailtrack consult.js liveAssignments)
   * @returns {Promise<{ card: object|null, cards: number, project: string, docs: string, admin: { name: string, role: string }|null, to: object|null, hits: object[], why: string }>}
   */
  async function plan({ assignments }) {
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
    const project = await projectOf(card.project);
    out.project = projectLabel(project) || card.project || '';
    if (!project) { out.why = card.project ? `R&D 탭에서 과제 '${card.project}' 를 찾지 못했습니다` : '자문 카드에 과제가 없습니다'; return out; }
    out.admin = adminOf(project);
    if (!out.admin) { out.why = `과제 '${projectLabel(project)}' 에 행정지원이 없습니다 — R&D 탭의 참여인력에서 더할 수 있습니다`; return out; }
    try {
      out.hits = await hitsOf(out.admin.name);
    } catch (e) {
      out.why = `행정 담당 ${out.admin.name} 의 사내 ID 를 찾지 못했습니다 — ${String(e?.message || e).slice(0, 120)}`;
      return out;
    }
    out.to = adminHit(out.hits, out.admin);
    if (!out.to) out.why = out.hits.length ? `행정 담당 ${out.admin.name} 와 이름이 같은 사람이 ${out.hits.filter((h) => squash(h.name) === squash(out.admin.name)).length || out.hits.length}명입니다 — 골라 주세요` : `행정 담당 ${out.admin.name} 을 사내에서 찾지 못했습니다`;
    return out;
  }

  /** 보내는 길 — Teams MCP 가 닿고 파일 도구가 있으면 Teams, 아니면 쪽지. why 는 Teams 로 갈 수 없는 까닭. 던지지 않는다. */
  async function way(want = '') {
    const t = await teams().catch(() => null);
    const c = channelOf(t, want);
    return { channel: c.channel, teams: !teamsWhy(t), why: teamsWhy(t) };
  }

  /** 사람이 보내기를 누르거나 자동 송부를 켠 순간에만 위원별 기록과 그 확인 지문을 짝짓는다. */
  function confirmInput(input) {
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

  return { plan, way, send, approve, sendApproved, find: (q) => suggest(q), title: consultSendTitle, lines: consultSendLines };
}
