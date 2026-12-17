// 자문 회신의 서류 확인. 수신자 한 명의 여러 회신을 합쳐 읽고, 보낸 양식·다른 위원의 서류·본문 인용은 넣지 않는다.
import { collectEvidence } from './evidence.js';

const common = ['신분증 사본', '통장 사본', '개인정보 이용 동의서', '이력서'];
// Claude 가 답할 수 있는 상태. 판독 불가(unreadable — 글자를 읽지 못한 첨부가 그 서류)는 여기서만 정한다.
const answers = ['received', 'missing', 'review'];
const states = [...answers, 'unreadable'];
const lower = s => String(s || '').trim().toLowerCase();
// 판정 규칙의 판 — 올리면 이전 규칙의 결과는 보이지 않고 회신 첨부를 저절로 다시 검사한다
// (2: 2026-12-16 의견서는 서명·작성일·점수로, 신분증 사본은 파일 이름으로, 읽지 못한 첨부는 판독 불가).
const RULES = 2;

// 검사한 회신과 첨부가 바뀌면 이전 판정은 표시하지 않는다. 수락한 뒤에도 같은 첨부는 다시 읽을 필요가 없다.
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
    const attachments = replies.flatMap(r => r.attachments.filter(a => !a.isInline).map(a => ({ ...a, messageId: r.id })));
    const unavailable = replies.some(r => r.hasAttachments && !r.attachments.length);
    const topics = entry.topics;
    const labels = [...topics.map((t, i) => '자문의견서 ' + (i + 1) + (t === '자문 ' + (i + 1) ? '' : ' · ' + t)), ...common];
    const stamp = JSON.stringify([RULES, topics, replies.map(r => [r.id, r.hasAttachments]),
      attachments.map(a => [a.id, a.size, a.stored, a.missing])]);
    const prior = Array.isArray(review?.people) && review.people.find(p => p?.address === address);
    const result = prior?.stamp === stamp && prior.checks?.length === labels.length ? prior : null;
    const initial = !replies.length ? 'waiting' : attachments.length ? 'ready' : unavailable ? 'review' : 'missing';
    const rows = labels.map((label, i) => {
      const check = result?.checks[i];
      return { label, state: states.includes(check?.state) ? check.state : initial, name: check?.name || '', note: check?.note || '' };
    });
    people.push({ address, label: e.label, topics, attachments, unavailable, stamp, rows, result,
      stale: !!prior && !result && attachments.length > 0, received: rows.filter(row => row.state === 'received').length });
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

export function consultSummary(item) {
  const counts = consultCounts(item);
  return { done: counts.total > 0 && counts.received === counts.total, text: consultText(counts) };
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
  if (!/ · 서명 있음(?= · |$)/.test(line)) gaps.push(/ · 서명 없음/.test(line) ? '서명 없음' : '서명 확인 불가');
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
export async function checkConsult(person, files, { readText, ask, now = Date.now }) {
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
  const titleTopic = doc => topicIn(compact(opinionLine(doc.text).split(' · ')[0]), topics);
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
      const best = mine.find(d => !opinionGaps(opinionLine(d.text)).length) || mine[0];
      if (best) return judged(best);
    } else if (slot === count + 1) {
      const copy = documents.find(d => idCopy(d.name));
      if (copy) return { state: 'received', name: copy.name };
    }
    const row = list?.find(c => c.slot === slot);
    const doc = row && documents[row.source - 1];
    if (doc && !doc.text) return { state: doc.unread ? 'unreadable' : 'review', name: doc.name };
    if (doc && slot <= count && row.state !== 'missing') {
      // 제목으로 건을 알 수 없는 의견서만 Claude 가 짚은 대로 — 다른 건의 제목이거나 이미 센 문건이면 확인 필요.
      if (opinionLine(doc.text) && titleTopic(doc) < 0 && !used.has(keyOf(doc))) return judged(doc);
      return { state: 'review', name: doc.name };
    }
    if (doc && slot > count && row.state === 'received') {
      return { state: supported(doc.text, slot, count) ? 'received' : 'review', name: doc.name };
    }
    // 근거 문서가 없다 — 글자를 읽지 못한 첨부의 이름이 이 서류면 판독 불가.
    const unread = documents.find(d => d.unread && slotOfName(d.name, topics) === slot);
    if (unread) return { state: 'unreadable', name: unread.name };
    // 근거 없는 수신은 확인 필요, 읽지 못한 것이 있으면 미수신도 확인 필요.
    const state = !row ? (uncertain ? 'review' : 'missing') : row.state === 'missing' && !uncertain ? 'missing' : 'review';
    return { state, ...(doc && state !== 'missing' ? { name: doc.name } : {}) };
  });
  return { address, stamp, checks, checkedAt: now(), warnings: warnings.slice(0, 24) };
}
