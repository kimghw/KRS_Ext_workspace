// 자문 회신의 서류 확인. 수신자 한 명의 여러 회신을 합쳐 읽고, 보낸 양식·다른 위원의 서류·본문 인용은 넣지 않는다.
import { collectEvidence } from './evidence.js';

const common = ['신분증 사본', '통장 사본', '개인정보 이용 동의서', '이력서'];
const states = ['received', 'missing', 'review'];
const lower = s => String(s || '').trim().toLowerCase();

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
    const stamp = JSON.stringify([topics, replies.map(r => [r.id, r.hasAttachments]),
      attachments.map(a => [a.id, a.size, a.stored, a.missing])]);
    const prior = Array.isArray(review?.people) && review.people.find(p => p?.address === address);
    const result = prior?.stamp === stamp && prior.checks?.length === labels.length ? prior : null;
    const initial = !replies.length ? 'waiting' : attachments.length ? 'ready' : unavailable ? 'review' : 'missing';
    const rows = labels.map((label, i) => {
      const check = result?.checks[i];
      return { label, state: states.includes(check?.state) ? check.state : initial, name: check?.name || '' };
    });
    people.push({ address, label: e.label, topics, attachments, unavailable, stamp, rows, result,
      stale: !!prior && !result && attachments.length > 0, received: rows.filter(row => row.state === 'received').length });
  }
  return people;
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
  return new Map((item?.expect || []).map(e => {
    const state = e.state === 'done' || e.state === 'excluded' ? e.state : 'open';
    const p = people.get(lower(e.addresses?.[0]));
    if (state !== 'done' || e.manual || !p) return [e.key, state];
    if (checking(p)) return [e.key, 'checking'];
    if (p.received === p.rows.length) return [e.key, 'done'];
    const rows = p.rows.map(row => row.state);
    return [e.key, rows.includes('ready') ? (failed(p) ? 'failed' : 'ready') : rows.includes('review') ? 'review' : 'missing'];
  }));
}

// 원래 파일명에는 위원 성명 등이 들어갈 수 있다. CLI에는 종류·자문 번호와 일치하는 주제만 알린다.
const compact = s => String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const redact = s => String(s).replace(/\S+@\S+|(?:\d[\s./_()-]*){6,}/g, '***');
function documentHint(name, topics) {
  const types = name.match(/자문\s*\d{1,2}|(?:자문|검토)?의견서|신분증|주민등록증|면허증|여권|통장|계좌|동의서|이력서/gi) || [];
  const matches = topics.flatMap((t, i) => compact(t).length > 1 && compact(name).includes(compact(t)) ? [i + 1] : []);
  return [...types, ...(matches.length ? ['주제 일치 ' + matches.join(',')] : [])].join(' ');
}

// 완료 판정에는 실제로 읽은 파일의 근거가 필요하다. 단순한 제출 목록이나 빈 양식은 제외한다.
function supported(text, slot, count) {
  const evidence = text.split('\n').filter(line => !/빈 양식|작성 중|확인 필요|동의하지 않음|미선택/.test(line));
  if (slot <= count) return evidence.some(line => /응답 25\/25|의견 기재 흔적/.test(line));
  return evidence.some(line => [
    /^신분증.*식별번호 기재/, /^통장 사본.*계좌번호 기재/, /^개인정보 동의서.*기재/, /^전문가 이력서.*기재/,
  ][slot - count - 1].test(line));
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
  let checks;
  if (!documents.some(d => d.text)) {
    checks = requests.map(() => ({ state: uncertain ? 'review' : 'missing' }));
  } else {
    const answer = await ask(JSON.stringify({ requests, documents: documents.map((d, i) => ({
      id: i + 1, hint: documentHint(d.name, topics), text: redact(d.text),
    })) }));
    const list = answer?.checks;
    if (!Array.isArray(list) || list.length !== requests.length) throw new Error('서류 확인 결과의 항목 수가 맞지 않습니다.');
    const opinions = new Set();
    checks = requests.map(({ slot }) => {
      const row = list.find(c => c?.slot === slot);
      if (!row || !states.includes(row.state) || !Number.isInteger(row.source) || row.source < 0 || row.source > documents.length) {
        throw new Error('서류 확인 결과에 잘못된 항목이 있습니다.');
      }
      const doc = documents[row.source - 1];
      let state = row.state;
      if (state === 'missing' && uncertain) state = 'review';
      if (state === 'received') {
        if (!doc || !supported(doc.text, slot, topics.length)) state = 'review';
        else if (slot <= topics.length) {
          // 통합본의 같은 문건은 DOCX와 PDF가 함께 온다. 번호는 전체 문건 기준이므로 배정 순번과 다를 수 있다.
          const number = doc.text.match(/\[자문\s*(\d+)\]/)?.[1];
          const key = number ? '자문' + Number(number) : '파일' + compact(doc.name.replace(/\.[^.]+$/, ''));
          const title = compact(doc.text.split(' · ')[0]);
          const matches = topics.map(compact).map(t => t.length > 1 && title.includes(t));
          if (opinions.has(key) || (matches.includes(true) && !matches[slot - 1])) state = 'review';
          else opinions.add(key);
        }
      }
      return { state, ...(doc && state !== 'missing' ? { name: doc.name } : {}) };
    });
  }
  return { address, stamp, checks, checkedAt: now(), warnings: warnings.slice(0, 24) };
}
