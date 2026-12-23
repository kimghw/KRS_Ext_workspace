// 자동 송부를 승인한 범위와, 그 범위 전원의 서류가 지금 준비됐는지 가린다. 장부·금고는 바꾸지 않는다.
import { consultPeople } from './consult.js';
import { toAddr } from './model.js';

// 장부의 정렬·회신·검사·송부 이력은 승인 범위를 바꾸지 않는다. 배열은 첫 칸의 고유 키로 정렬한다.
const ordered = (list, fields) => (list || []).map(fields).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const recipients = list => ordered(list, x => { const { address, name } = toAddr(x); return [address, name]; });
const sent = mail => [
  mail.id, mail.internetMessageId, mail.conversationId, mail.subject, mail.sentAt, toAddr(mail.from).address,
  recipients(mail.to), recipients(mail.cc), ordered(mail.attachments, a => [a.id, a.name, a.size]),
];
function fingerprint(book, key, items) {
  const settings = book.settings || {};
  return JSON.stringify([key, book.me, settings.userEmail, settings.mcpUrl, !!settings.requireAccept, ordered(items, item => [
    ...sent(item), !!item.closed, ordered(item.followups, sent),
    ordered(item.expect, e => [e.key, e.label, [...e.addresses].sort(), e.fixedFrom, e.state === 'excluded']),
    ordered(item.consult.assignments, a => [a.address, [...a.topics].sort()]),
  ])]);
}

// consultPeople은 배정이 없는 줄을 건너뛴다. 제외·주소 정정 전의 배정을 빼고 양쪽 명단이 딱 맞아야 한다.
function assigned(item, people) {
  const active = item.expect.filter(e => e.state !== 'excluded');
  if (!item.expect.length || active.length !== people.length || active.some(e => e.addresses.length !== 1)) return false;
  const off = new Set(item.expect.flatMap(e => [e.fixedFrom, ...(e.state === 'excluded' ? e.addresses : [])]).filter(Boolean));
  const addresses = item.consult.assignments.map(a => a.address).filter(a => !off.has(a));
  const unique = new Set(addresses);
  return addresses.length === people.length && unique.size === people.length && people.every(p => unique.has(p.address));
}

// 위원 전체의 '확인함'은 개별 서류의 수신 근거가 아니다. 이전 검사에서 이어 보인 줄도 최신 검사가 끝나야 쓴다.
function waiting({ item, person }) {
  if (item.restorePending || person.unavailable) return '받지 못한 회신 첨부가 있습니다. 파일을 다시 불러오세요.';
  if (!person.attachments.length) return '위원 전원의 회신 첨부를 기다리고 있습니다.';
  if (!person.result || person.result.stamp !== person.stamp) return '새로 받은 첨부의 서류 검사를 기다리고 있습니다.';
  if (person.received !== person.rows.length) return '필수 서류 중 미수신이거나 확인이 필요한 항목이 있습니다.';
  for (const row of person.rows) {
    // 이전 기록에 출처가 없을 때만 파일명이 유일한 첨부를 쓴다. 행은 consultPeople이 새로 만든 객체다.
    const matches = person.attachments.filter(a => row.origin
      ? a.messageId === row.origin.messageId && a.id === row.origin.attachmentId
      : row.name && a.name === row.name);
    if (matches.length !== 1) return '필수 서류의 근거 파일을 특정할 수 없습니다. 서류를 다시 검사하세요.';
    const [file] = matches;
    const reply = item.replies.find(r => r.id === file.messageId);
    if (reply?.review !== 'accepted' || !reply.counted) return '필수 서류가 첨부된 회신을 수락해야 합니다.';
    if (!file.stored || file.gone || file.missing) return '필수 서류의 첨부가 저장되지 않았습니다. 파일을 다시 불러오세요.';
    row.origin = { messageId: file.messageId, attachmentId: file.id };
  }
  return '';
}

/** why가 있으면 등록할 수 없고, wait가 있으면 등록해도 발송은 기다린다. 송부 이력과 무관하게 전원을 반환한다. */
export function handoffScope(book, ids) {
  const scope = { key: '', fingerprint: '', members: [], why: '', wait: '' };
  const block = why => ({ ...scope, why });
  const wanted = new Set(Array.isArray(ids) ? ids : []);
  const items = (book?.items || []).filter(item => wanted.has(item.id));
  if (!items.length || wanted.size !== ids.length || items.length !== ids.length ||
      items.some(i => !Array.isArray(i.consult?.assignments) || !Array.isArray(i.expect))) {
    return block('자동 송부할 자문 메일을 다시 선택하세요.');
  }
  const batch = items[0].consult.batch;
  scope.key = batch ? 'batch:' + batch : 'item:' + items[0].id;
  if (batch ? book.items.some(i => (i.consult?.batch === batch) !== wanted.has(i.id)) : items.length !== 1) {
    return block('자문 묶음 전체를 선택해야 합니다.');
  }
  if (book.pendingConsults?.some(p => (p.batch && (p.batch === batch || items.some(i => i.consult.sourceBatch === p.batch))) || wanted.has(p.messageId))) {
    return block('보낸 자문 메일이 아직 등록 대기 중입니다.');
  }
  for (const item of items) {
    const people = consultPeople(item);
    if (!assigned(item, people)) return block('자문위원 명단과 서류 배정이 맞지 않습니다. 받는 사람과 배정을 확인하세요.');
    if (people.length && (item.cleanedAt || (item.closed && !item.restoredAt))) return block('완료한 메일의 파일을 다시 불러오고 추적을 재개해 주세요.');
    if (item.closed && people.some(person => waiting({ item, person }))) return block('완료한 메일 중 서류 검사가 필요한 위원이 있습니다. 다시 추적해 주세요.');
    for (const person of people) scope.members.push({ item, person });
  }
  if (!scope.members.length) return block('제외한 위원을 빼면 송부할 위원이 없습니다.');
  if (new Set(scope.members.map(m => m.person.address)).size !== scope.members.length) {
    return block('묶음에 같은 위원이 여러 번 배정되어 있습니다.');
  }
  scope.fingerprint = fingerprint(book, scope.key, items);
  scope.wait = scope.members.map(waiting).find(Boolean) || '';
  return scope;
}
