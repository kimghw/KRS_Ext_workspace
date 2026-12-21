// 자문 회신의 서류 확인. 수신자 한 명의 여러 회신을 합쳐 읽고, 보낸 양식·다른 위원의 서류·본문 인용은 넣지 않는다.
import { COPY_SEEN, collectEvidence } from './evidence.js';

const common = ['신분증 사본', '통장 사본', '개인정보 이용 동의서', '이력서'];
// Claude 가 답할 수 있는 상태. 판독 불가(unreadable — 글자를 읽지 못한 첨부가 그 서류)는 여기서만 정한다.
const answers = ['received', 'missing', 'review'];
const states = [...answers, 'unreadable'];
const lower = s => String(s || '').trim().toLowerCase();
// 판정 규칙의 판 — 올리면 이전 규칙의 결과는 보이지 않고 회신 첨부를 저절로 다시 검사한다
// (2: 2026-12-16 의견서는 서명·작성일·점수로, 신분증 사본은 파일 이름으로, 읽지 못한 첨부는 판독 불가.
//  3: 2026-12-18 PDF 의견서의 서명은 이 PC 에서 서명란을 재어 본다 — 서명 확인 불가로 남았던 위원을 한 번 다시 검사한다.
//  4: 2026-12-20 한글 옛 형식(.hwp) 읽기(12-19)를 판 3 에 얹었더니, 그 사이에 확장을 올린 브라우저는 hwp 를 읽지 못한 결과가 판 3 으로 남아 다시 검사하지 않았다
//     (2026-12-20 사용자 지정: "클로드 로 서류확인은 수신 파일이 들어 오면 알아서 자동으로 진행해줘"). 첨부를 읽는 길이 바뀌면 판을 올린다 — 다른 때 들어간 변경과 판을 나누지 않는다.
//  5: 2026-12-21 Word 통합본을 PDF 로 저장한 의견서의 ☐·☑ 칸을 세어 평가 점수를 보고(evidence.js countBoxes), 지급 서류 PDF 증빙서류 쪽 이름표 아래의 사본 그림으로
//     신분증·통장 사본 수신을 정한다(src/consultreceipt.js copyMarks) — '평가 점수 확인 불가'·미수신으로 남은 위원을 한 번 다시 검사한다
//     (2026-12-21 사용자 지정: "진행중이라고 계속 나오네" · "수신한 파일들중 수신된게 있는지 확인하면 되는데 꼭 파일별로 판단되는지 확인하고")).
const RULES = 5;

const timeOf = x => { const t = Date.parse(String(x || '')); return Number.isFinite(t) ? t : 0; };

/**
 * 위원이 보내온 서류의 지문 — 사람의 확인·송부 기록이 '지금 받은 그 서류' 에 대한 것인지 가린다(2026-12-19). 맡은 건 · 받은 첨부(회신 id · 첨부 id · 크기)로만 짓고
 * 판정 규칙의 판(RULES)은 넣지 않는다(규칙을 올려 다시 검사해도 사람이 본 서류는 그대로라 확인이 풀리지 않게). 새 회신·거부·링크로 받은 파일이 생기면 바뀐다.
 * 짧은 글(FNV-1a 두 갈래, 16진 16자) — 장부에 위원마다 남는다.
 */
export function confirmStamp(person) {
  const text = JSON.stringify([person?.topics || [], (person?.attachments || []).map(a => [a.messageId, a.id, a.size || 0]).sort((x, y) => (x.join('\u0001') < y.join('\u0001') ? -1 : 1))]);
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

/** 서류 줄의 상태 이름 — 패널(consultview.js)과 서류 탭(docstab.js)이 같이 쓴다. */
export const rowLabels = { received: '수신', review: '확인 필요', unreadable: '판독 불가', missing: '미수신', ready: '검사 전', waiting: '회신 대기' };

/**
 * 사람이 이 서류 줄을 보고 수신으로 정할(또는 그 표시를 풀) 수 있는가(2026-12-20 사용자 지정: "여기서 확인할 수 있는 기능도 버튼도 추가해줘") —
 * 받아 둔 첨부가 있는 위원의 확인 필요·판독 불가·미수신 줄, 또는 이미 사람이 정한 줄. 완료해 파일을 지운 메일은 아니다(볼 것이 없다).
 */
export const rowConfirmable = (item, person, row) => !!row && !item?.cleanedAt && !!person?.attachments?.some(a => !a.gone)
  && (!!row.manual || ['review', 'unreadable', 'missing'].includes(row.state));

/** 위원 한 사람에게 받을 서류의 이름 — 배정 건마다 자문의견서, 그리고 공통 서류 넷. 회신 판정(judge.js)도 같은 이름을 쓴다. */
export const consultLabels = topics => [...topics.map((t, i) => '자문의견서 ' + (i + 1) + (t === '자문 ' + (i + 1) ? '' : ' · ' + t)), ...common];

/**
 * 앞선 검사에서 수신으로 본 서류 가운데 그 파일(회신 id · 첨부 id)이 아직 이 위원의 (거부하지 않은) 회신에 있는 것 — 회신이 더 와서(나눠 보내기) 다시 검사하기 전에도,
 * 다시 검사한 결과가 그 서류를 찾지 못해도 미수신으로 돌아가지 않게 한다(2026-12-18 사용자 지정: "2건 이성의 메일을 수락해서 자료를 나눠받는 경우도 고려해줘").
 * 판정 규칙의 판·배정 건이 같을 때만. → 줄마다 { state:'received', name, note, origin } | null, 없으면 null.
 */
function carried(prior, topics, attachments) {
  if (!prior || !Array.isArray(prior.checks) || !Array.isArray(prior.origins) || prior.checks.length !== topics.length + common.length) return null;
  let head = null;
  try { head = JSON.parse(prior.stamp); } catch { return null; }
  if (!Array.isArray(head) || head[0] !== RULES || JSON.stringify(head[1]) !== JSON.stringify(topics)) return null;
  return prior.checks.map((c, i) => {
    const o = prior.origins[i];
    if (c?.state !== 'received' || !o || !attachments.some(a => a.messageId === o.messageId && a.id === o.attachmentId)) return null;
    return { state: 'received', name: c.name || '', note: c.note || '', origin: o };
  });
}

// 검사한 회신과 첨부가 바뀌면 이전 판정은 표시하지 않는다(앞서 수신으로 본 서류는 그 파일이 남아 있으면 수신 그대로 — carried). 수락한 뒤에도 같은 첨부는 다시 읽을 필요가 없다.
// 한 위원이 여러 통으로 나눠 보낸 서류는 그 위원의 거부하지 않은 회신을 모두 합쳐 센다. 회신이 둘 이상이면 줄마다 그 서류가 온 회신의 받은 때(at)를 붙인다.
export function consultPeople(item) {
  if (!item?.consult) return [];
  const { assignments, review } = item.consult;
  const people = [];
  for (const e of item.expect || []) {
    if (e.state === 'excluded') continue;
    const address = lower(e.addresses[0]);
    const entry = assignments.find(a => lower(a.address) === address);
    if (!entry) continue;
    const replies = (item.replies || []).filter(r => r.key === e.key && r.kind === 'reply' && r.review !== 'rejected'
      && r.via !== 'block' && (lower(r.from?.address) === address || (r.manual && r.review === 'accepted')));
    const attachments = replies.flatMap(r => r.attachments.filter(a => !a.isInline).map(a => ({ ...a, messageId: r.id, receivedAt: r.receivedAt || '' })));
    const unavailable = replies.some(r => r.hasAttachments && !r.attachments.length);
    const topics = entry.topics;
    const labels = consultLabels(topics);
    const stamp = JSON.stringify([RULES, topics, replies.map(r => [r.id, r.hasAttachments]),
      attachments.map(a => [a.id, a.size, a.stored, a.missing])]);
    const prior = Array.isArray(review?.people) && review.people.find(p => p?.address === address);
    // 닫은 항목(추적 끝 · 완료해 파일을 지움)은 다시 검사하지 않으므로(consultview.js schedule), 판만 다른 앞선 결과를 그대로 보인다 — 판을 올려도 끝난 자문이 '검사 전' 으로 돌아가지 않게(2026-12-20).
    const sameButRules = () => { try { const a = JSON.parse(prior.stamp), b = JSON.parse(stamp); return JSON.stringify(a.slice(1)) === JSON.stringify(b.slice(1)); } catch { return false; } };
    const result = prior?.checks?.length === labels.length && (prior.stamp === stamp || ((item.closed || item.cleanedAt) && sameButRules())) ? prior : null;
    const kept = result ? null : carried(prior, topics, attachments);
    const initial = !replies.length ? 'waiting' : attachments.length ? 'ready' : unavailable ? 'review' : 'missing';
    const when = new Map(replies.map(r => [r.id, r.receivedAt || '']));
    const sign = confirmStamp({ topics, attachments });
    // 사람이 서류 줄 하나를 보고 수신으로 정한 것(rowConfirms — 2026-12-20 사용자 지정: "여기서 확인할 수 있는 기능도 버튼도 추가해줘"). 그 줄의 파일(회신 id · 첨부 id)이
    // 아직 이 위원의 (거부하지 않은) 회신에 있으면 살아 있다 — 다시 검사해도 · 새 회신이 와도(나눠 받기). 파일을 모르고 정한 줄(미수신 줄)은 그때 받은 서류의 지문(sign)이 같을 때만.
    // 살아 있으면 줄은 수신(manual: { at }, auto 는 검사의 상태), 아니면 검사의 상태 그대로 manualStale.
    const marks = (item.consult.rowConfirms || []).filter(m => m?.address === address);
    const has = f => !!f && attachments.some(a => a.messageId === f.messageId && a.id === f.attachmentId);
    const rows = labels.map((label, i) => {
      const check = result?.checks[i] || kept?.[i];
      const origin = result ? result.origins?.[i] : kept?.[i]?.origin;
      const state = states.includes(check?.state) ? check.state : initial;
      const row = { label, state, name: check?.name || '', note: check?.note || '' };
      // 그 서류의 파일이 온 첨부 — 사람의 줄 확인이 이 파일에 묶인다.
      if (origin?.messageId) row.origin = { messageId: origin.messageId, attachmentId: origin.attachmentId };
      // 어느 회신의 서류인지 — 회신이 둘 이상일 때만(2026-12-18 사용자 지정: 여러 통으로 나눠 받기).
      if (replies.length > 1 && origin && state !== 'missing' && when.get(origin.messageId)) row.at = when.get(origin.messageId);
      const mark = marks.find(m => m.label === label);
      if (!mark) return row;
      if (!attachments.length || !(mark.file ? has(mark.file) : mark.stamp === sign)) return { ...row, manualStale: true };
      const manual = { ...row, state: 'received', auto: state, name: mark.name || row.name, note: '직접 확인', manual: { at: mark.at || '' } };
      if (mark.file) {
        manual.origin = { messageId: mark.file.messageId, attachmentId: mark.file.attachmentId };
        delete manual.at;
        if (replies.length > 1 && when.get(mark.file.messageId)) manual.at = when.get(mark.file.messageId);
      }
      return manual;
    });
    // 사람의 확인(confirm)과 행정지원 송부(handoff) — 지금 받은 서류의 지문(confirmStamp)과 같을 때만 살아 있다. 다르면 낡은 것(…Stale — 새 회신으로 서류가 바뀜).
    const confirmed = (item.consult.confirms || []).find(c => c?.address === address) || null;
    const handoff = (item.consult.handoffs || []).find(h => h?.address === address) || null;
    people.push({ address, label: e.label, topics, attachments, unavailable, stamp, rows, result,
      stale: !!prior && !result && attachments.length > 0, received: rows.filter(row => row.state === 'received').length,
      sign, confirm: confirmed && confirmed.stamp === sign && attachments.length ? confirmed : null, confirmStale: !!confirmed && confirmed.stamp !== sign,
      handoff, handoffStale: !!handoff && handoff.stamp !== sign });
  }
  return people;
}

/** 제외하지 않은 위원의 배정 — 자문 카드와 이을 때 본다. 틀린 주소를 제외하고 카드의 주소를 고친 뒤에도 이어지게(2026-12-16). 모두 제외했으면 전부. */
export function liveAssignments(item) {
  // 주소를 고친 곳의 옛 주소(match.js editExpect — fixedFrom)도 제외한 것과 같다(2026-12-17).
  const off = new Set((item?.expect || []).flatMap(e => [...(e.state === 'excluded' ? e.addresses || [] : []), ...(e.fixedFrom ? [e.fixedFrom] : [])]).map(lower));
  const all = item?.consult?.assignments || [];
  const live = all.filter(a => !off.has(lower(a.address)));
  return live.length ? live : all;
}

/** 받은 서류 수·받을 서류 수·다시 확인할 것이 있는가 — 위원별로 따로 보낸 메일 묶음은 이것을 더해 한 줄로 보인다(panel.js batchCard). */
export function consultCounts(item) {
  const people = consultPeople(item);
  return {
    received: people.reduce((n, p) => n + p.received, 0),
    total: people.reduce((n, p) => n + p.rows.length, 0),
    stale: people.some(p => p.stale),
  };
}

export const consultText = ({ received, total, stale }) => '자문 서류 ' + received + '/' + total + (stale ? ' · 재확인 필요' : '');

/** 위원이 끝났는가 — 서류를 모두 받았거나 사람이 지금 서류를 보고 확인했다(2026-12-19). */
export const personDone = p => p.received === p.rows.length || !!p.confirm;

export function consultSummary(item) {
  const counts = consultCounts(item);
  const people = consultPeople(item);
  return { done: counts.total > 0 && people.length > 0 && people.every(personDone), text: consultText(counts) };
}

/**
 * 수신처별 표시 상태 — 자문은 회신만 와서는 완료가 아니다. 서류를 검사해 모두 수신이어야 완료이고, 그 전에는 검사의 단계로 보인다
 * (2026-12-16 사용자 지정: "수신만 했는데 완료라고 하면 안되지.. 검사하고 확인해야지"). 기다림·제외·손으로 정한 완료(완료로 표시)는 회신 상태 그대로.
 * checking(person)은 지금 검사하는 위원인가, failed(person)은 이 회신으로 검사가 실패했는가(consultview.js 가 안다).
 * @returns {Map<string, 'open'|'done'|'excluded'|'checking'|'ready'|'failed'|'review'|'missing'>} 받을 곳 키 → 상태
 */
export function consultStates(item, { checking = () => false, failed = () => false } = {}) {
  const people = new Map(consultPeople(item).map(p => [p.address, p]));
  return new Map((item?.expect || []).map(e => [e.key, stageOf(e, people.get(lower(e.addresses?.[0])), { checking, failed })]));
}

/**
 * 받을 곳 하나의 표시 상태 — 회신이 온 곳(done)은 받을 것(rows)을 다 받아야 완료이고, 그 전에는 검사의 단계. 자문 서류(consultStates)와
 * 일반 메일의 받을 것(asks.js askStates)이 같은 판정을 쓴다. p 는 그 곳의 사람({ rows:[{state}], received }), 없으면 회신 상태 그대로.
 */
export function stageOf(e, p, { checking = () => false, failed = () => false } = {}) {
  const state = e?.state === 'done' || e?.state === 'excluded' ? e.state : 'open';
  if (state !== 'done' || e.manual || !p) return state;
  // 사람이 지금 받은 서류를 보고 확인한 위원은 완료다(2026-12-19 — "검사하고 확인해야지"(12-16)의 확인을 사람이 한 것). 새 회신으로 서류가 바뀌면 풀린다(consultPeople).
  if (p.confirm) return 'done';
  if (checking(p)) return 'checking';
  if (p.received === p.rows.length) return 'done';
  const rows = p.rows.map(row => row.state);
  return rows.includes('ready') ? (failed(p) ? 'failed' : 'ready')
    : rows.includes('review') || rows.includes('unreadable') ? 'review' : 'missing';
}

// 원래 파일명에는 위원 성명 등이 들어갈 수 있다. CLI에는 종류·자문 번호와 일치하는 주제만 알린다.
const compact = s => String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const redact = s => String(s).replace(/\S+@\S+|(?:\d[\s./_()-]*){6,}/g, '***');
function documentHint(name, topics) {
  const types = name.match(/자문\s*\d{1,2}|(?:자문|검토)?의견서|신분증|주민등록증|면허증|여권|통장|계좌|동의서|이력서/gi) || [];
  const matches = topics.flatMap((t, i) => compact(t).length > 1 && compact(name).includes(compact(t)) ? [i + 1] : []);
  return [...types, ...(matches.length ? ['주제 일치 ' + matches.join(',')] : [])].join(' ');
}

// 공통 서류의 완료 판정에는 실제로 읽은 파일의 근거가 필요하다. 단순한 제출 목록이나 빈 양식은 제외한다.
function supported(text, slot, count) {
  const evidence = text.split('\n').filter(line => !/빈 양식|작성 중|확인 필요|동의하지 않음|미선택/.test(line));
  return evidence.some(line => [
    /^신분증.*식별번호 기재/, /^통장 사본.*계좌번호 기재/, /^개인정보 동의서.*기재/, /^전문가 이력서.*기재/,
  ][slot - count - 1].test(line));
}

// 요약의 자문의견서 줄(evidence.js opinionSignals) — 공통 서류 줄이 아닌 첫 줄.
const PERSONAL = /^(?:전문가 이력서|개인정보 동의서|신분증|통장 사본)(?: · |$)/;
const opinionLine = text => String(text || '').split('\n').find(line => line && !PERSONAL.test(line)) || '';

/** 서명란을 찾지 못한 의견서의 까닭 — 자문의견서 양식이 만든 PDF·DOCX 는 이 PC 에서 서명란을 재고(2026-12-18), 스캔본·다른 양식만 여기에 남는다. */
const SIGN_UNKNOWN = '서명 확인 불가 — 서명란을 찾지 못함(스캔본·다른 양식)';

/**
 * 자문의견서는 서명 유무·작성일·평가 점수(모든 문항 응답) 세 가지만 본다(2026-12-16 사용자 지정: "서명유무, 날짜, 평가 점수만 확인해줘").
 * 빠진 것을 돌려준다 — 비었으면 수신.
 */
function opinionGaps(line) {
  const gaps = [];
  const score = line.match(/ · 응답 (\d+)\/(\d+)(?= · |$)/);
  if (!score) gaps.push('평가 점수 확인 불가');
  else if (+score[1] < +score[2]) gaps.push(+score[1] ? '미응답 ' + (score[2] - score[1]) + '문항' : '평가 점수 없음');
  if (!/ · 작성일 기재(?= · |$)/.test(line)) gaps.push(/ · 작성일 없음/.test(line) ? '작성일 없음' : '작성일 확인 불가');
  if (!/ · 서명 있음(?= · |$)/.test(line)) gaps.push(/ · 서명 없음/.test(line) ? '서명 없음' : SIGN_UNKNOWN);
  return gaps;
}

/** 이름·제목(compact)이 가리키는 배정 건의 순번(0부터) — 가장 길게 맞는 주제. 없으면 -1. */
function topicIn(text, topics) {
  let best = -1;
  topics.forEach((t, i) => {
    const c = compact(t);
    if (c.length > 1 && text.includes(c) && (best < 0 || c.length > compact(topics[best]).length)) best = i;
  });
  return best;
}

// 파일 이름에 신분증 종류와 '사본'이 있는 PDF·그림은 읽지 못해도 신분증 수신이다(2026-12-16 사용자 지정: "파일이름에 사본이라고 써있으면 그냥 주민등록증으로 처리 하자").
const ID_NAME = /신분증|주민등록증|면허증|여권|외국인등록증|passport/i;
const idCopy = name => ID_NAME.test(name) && /사본/.test(name) && /\.(?:pdf|png|jpe?g|webp|bmp|tiff?|heic)$/i.test(name);
/** 요약(evidence.js)에 그 서류 줄이 '사본 그림 있음' 으로 섰는가 — 읽는 쪽이 이름표 아래 그림을 재어 준 값으로만 서는 글이다(본문 글로는 생기지 않는다). */
const copySeen = (text, head) => String(text || '').split('\n').some(line => (line === head || line.startsWith(head + ' · ')) && line.split(' · ').includes(COPY_SEEN));

/** 파일 이름으로 짐작한 서류 자리(1부터) — 글자를 읽지 못한 첨부를 판독 불가로 보일 자리. 모르면 0. */
function slotOfName(name, topics) {
  const n = topics.length;
  const topic = topicIn(compact(name.replace(/\.[^.]+$/, '')), topics);
  if (topic >= 0) return topic + 1;
  if (ID_NAME.test(name)) return n + 1;
  if (/통장|계좌/.test(name)) return n + 2;
  if (/동의서/.test(name)) return n + 3;
  return /이력서/.test(name) ? n + 4 : 0;
}

/** 한 위원의 검사 결과만 반환한다. 모델의 자유 텍스트는 장부와 화면에 넣지 않는다. */
export async function checkConsult(person, files, { readText, ask, now = Date.now, prior = null }) {
  const { address, topics, attachments, stamp, unavailable } = person;
  const inputs = attachments.map(a => ({
    name: a.name,
    bytes: files.find(f => f.messageId === a.messageId && f.attachmentId === a.id)?.bytes ?? null,
  }));
  const { documents, warnings } = await collectEvidence(inputs, readText);
  if (unavailable) warnings.push('일부 회신의 첨부 목록을 받지 못했습니다.');
  const requests = person.rows.map((row, i) => ({ slot: i + 1, label: redact(row.label).slice(0, 160) }));
  const uncertain = warnings.length > 0 || documents.some(d => !d.text);
  const count = topics.length;
  // Claude 는 읽은 글이 있을 때만 부른다. 답은 어느 서류가 어느 파일인지의 짚음이고, 수신은 아래에서 근거로 다시 정한다.
  let list = null;
  if (documents.some(d => d.text)) {
    const answer = await ask(JSON.stringify({ requests, documents: documents.map((d, i) => ({
      // 100/100은 식별번호 마스킹 대상인 연속 여섯 자리와 겹친다.
      id: i + 1, hint: documentHint(d.name, topics), text: redact(d.text.replace(/ · 응답 100\/100( · |$)/gm, ' · 100문항 평가 완료$1')),
    })) }));
    list = answer?.checks;
    if (!Array.isArray(list) || list.length !== requests.length) throw new Error('서류 확인 결과의 항목 수가 맞지 않습니다.');
    for (const { slot } of requests) {
      const row = list.find(c => c?.slot === slot);
      if (!row || !answers.includes(row.state) || !Number.isInteger(row.source) || row.source < 0 || row.source > documents.length) {
        throw new Error('서류 확인 결과에 잘못된 항목이 있습니다.');
      }
    }
  }
  // 통합본의 같은 문건은 DOCX와 PDF가 함께 온다. 번호는 전체 문건 기준이므로 배정 순번과 다를 수 있다.
  const keyOf = doc => {
    const number = opinionLine(doc.text).match(/\[자문\s*(\d+)\]/)?.[1];
    return number ? '자문' + Number(number) : '파일' + compact(doc.name.replace(/\.[^.]+$/, ''));
  };
  // 의견서의 건 — 본문 제목으로, 본문에서 제목을 찾지 못한 PDF(Word 통합본을 PDF 로 저장한 것 — 머리 꼴이 다르다)는 그 파일 이름의 주제로(2026-12-21 사용자 지정:
  // "꼭 파일별로 판단되는지 확인하고" — 백준식 위원의 '[자문2] 자문의견서 - 화재 탐지와 비상 대응_백.pdf' 들이 Claude 의 짚음에만 기대던 것).
  const titleTopic = doc => {
    const byTitle = topicIn(compact(opinionLine(doc.text).split(' · ')[0]), topics);
    return byTitle >= 0 ? byTitle : topicIn(compact(String(doc.name || '').replace(/\.[^.]+$/, '')), topics);
  };
  // 문서가 온 회신의 받은 때 — 같은 서류가 두 통에 오면 뒤의 것을 쓴다(2026-12-18).
  const recency = doc => timeOf(attachments[doc.from]?.receivedAt);
  const latestOf = docs => {
    const top = Math.max(...docs.map(recency));
    return docs.filter(d => recency(d) === top);
  };
  // 줄 → 그 근거 문서가 온 첨부(회신 id · 첨부 id) — 결과의 origins(같은 차례)로 남는다. Claude 에는 보내지 않는다.
  const origin = new Map();
  const pick = (check, doc) => {
    const a = attachments[doc?.from];
    if (a) origin.set(check, { messageId: a.messageId, attachmentId: a.id });
    return check;
  };
  const used = new Set();
  const judged = doc => {
    used.add(keyOf(doc));
    const gaps = opinionGaps(opinionLine(doc.text));
    return gaps.length ? { state: 'review', name: doc.name, note: gaps.join(' · ') } : { state: 'received', name: doc.name };
  };
  const checks = requests.map(({ slot }) => {
    if (slot <= count) {
      // 제목이 이 건인 의견서는 이 PC에서 정한다. 같은 건이 여러 부(DOCX·PDF)면 세 가지가 다 확인되는 것.
      const mine = documents.filter(d => opinionLine(d.text) && titleTopic(d) === slot - 1);
      // 같은 건이 여러 통에 왔으면 가장 늦게 온 회신의 것, 그 안에서 세 가지가 다 확인되는 것.
      const pool = mine.length ? latestOf(mine) : [];
      const best = pool.find(d => !opinionGaps(opinionLine(d.text)).length) || pool[0];
      if (best) return pick(judged(best), best);
    } else if (slot === count + 1 || slot === count + 2) {
      // 신분증은 파일 이름(사본)으로, 신분증·통장은 지급 서류 PDF 증빙서류 쪽 이름표 아래에 붙은 사본 그림으로(2026-12-21) 이 PC 에서 정한다 — 그 파일이 근거.
      const head = slot === count + 1 ? '신분증' : '통장 사본';
      const copies = documents.filter(d => (slot === count + 1 && idCopy(d.name)) || copySeen(d.text, head));
      const copy = copies.length ? latestOf(copies)[0] : null;
      if (copy) return pick({ state: 'received', name: copy.name }, copy);
    }
    const row = list?.find(c => c.slot === slot);
    const doc = row && documents[row.source - 1];
    // 확인 필요로 남기는 줄에는 무엇을 왜 못 봤는지 note 로 적는다(2026-12-18 사용자 지정: "확인 필요는 … LLM이 결정하도록" — 정하지 못한 것만 남기고 까닭을 보인다).
    if (doc && !doc.text) return pick(doc.unread ? { state: 'unreadable', name: doc.name } : { state: 'review', name: doc.name, note: doc.blank ? '읽었지만 서류의 기재 흔적을 찾지 못함' : '내용을 읽지 못함' }, doc);
    if (doc && slot <= count && row.state !== 'missing') {
      // 제목으로 건을 알 수 없는 의견서만 Claude 가 짚은 대로 — 다른 건의 제목이거나 이미 센 문건이면 확인 필요.
      if (opinionLine(doc.text) && titleTopic(doc) < 0 && !used.has(keyOf(doc))) return pick(judged(doc), doc);
      return pick({ state: 'review', name: doc.name, note: opinionLine(doc.text) ? '다른 건의 의견서이거나 이미 센 문서' : '자문의견서로 보이지 않음' }, doc);
    }
    if (doc && slot > count && row.state === 'received') {
      return pick(supported(doc.text, slot, count) ? { state: 'received', name: doc.name } : { state: 'review', name: doc.name, note: '작성 근거를 찾지 못함' }, doc);
    }
    // 근거 문서가 없다 — 글자를 읽지 못한 첨부의 이름이 이 서류면 판독 불가.
    const unread = documents.find(d => d.unread && slotOfName(d.name, topics) === slot);
    if (unread) return pick({ state: 'unreadable', name: unread.name }, unread);
    // 근거 없는 수신은 확인 필요, 읽지 못한 것이 있으면 미수신도 확인 필요.
    const state = !row ? (uncertain ? 'review' : 'missing') : row.state === 'missing' && !uncertain ? 'missing' : 'review';
    if (state === 'missing') return { state };
    // 미수신으로 단정하지 못한 까닭이 '읽었지만 서류의 흔적이 없는 첨부(blank — 다른 기관의 양식 …)' 뿐이면 그렇게 적는다 — 읽지 못했다고 하지 않는다(2026-12-19).
    const onlyBlank = documents.some(d => d.blank) && documents.every(d => d.text || d.blank) && warnings.every(w => w.endsWith('기재 흔적을 찾지 못했습니다.'));
    const note = row?.state === 'review' ? 'Claude 가 정하지 못함 — 형식이 모호하거나 일부만 작성' : row?.state === 'received' && !doc ? '근거 문서가 없음'
      : onlyBlank ? '서류의 기재 흔적을 찾지 못한 첨부가 있어 미수신으로 단정하지 않음' : '읽지 못한 첨부가 있어 미수신으로 단정하지 않음';
    return doc ? pick({ state, name: doc.name, note }, doc) : { state, note };
  });
  // 앞선 검사에서 수신이던 서류는 이번에 그 서류를 찾지 못했어도(파일이 남아 있으면) 수신 그대로 — 나눠 받은 뒤 다시 검사해도 미수신으로 돌아가지 않는다.
  const kept = carried(prior, topics, attachments);
  const final = checks.map((c, i) => (c.state !== 'received' && !c.name && kept?.[i] ? { state: 'received', name: kept[i].name, ...(kept[i].note ? { note: kept[i].note } : {}) } : c));
  const origins = checks.map((c, i) => (final[i] !== c ? kept[i].origin : origin.get(c) || null));
  return { address, stamp, checks: final, origins, checkedAt: now(), warnings: warnings.slice(0, 24) };
}
