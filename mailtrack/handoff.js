import { shortOrg } from './consultbundle.js';

/** 미리보기·수동 송부·자동 송부 승인에 같은 문구를 넣는다. */
export function handoffMessage({ message }) {
  return message ? { messageTitle: message.messageTitle.trim(), messageBody: message.messageBody.trim() } : {};
}

const safe = (s) => String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
/** 위원 ZIP 의 이름 — '자문서류_최정환_한국해양대.zip'(합본 이름과 같은 셈 — 소속은 기관 이름만). 성명을 모르면 '자문서류_주소앞.zip'. */
export function handoffName({ name = '', org = '' } = {}, address = '') {
  return ['자문서류', safe(name) || safe(String(address).split('@')[0]) || '위원', safe(shortOrg(org))].filter(Boolean).join('_') + '.zip';
}

/** 한 통으로 보낼 위원 묶음의 표시와 행위 입력. 위원별 주소는 장부에만 둔다. */
export function handoffGroup(members) {
  const [first] = members;
  const n = members.length;
  const unique = values => [...new Set(values.filter(Boolean))];
  const subjects = unique(members.map(m => m.subject));
  const projects = unique(members.map(m => m.plan?.project));
  const docs = unique(members.map(m => m.plan?.docs));
  const suffix = n > 1 ? ` 외 ${n - 1}명` : '';
  return {
    who: first.who.slice(0, 100 - suffix.length) + suffix,
    subject: subjects.length > 1 ? `자문 ${subjects.length}건` : subjects[0] || '(제목 없음)',
    project: projects.length === 1 ? projects[0] : '',
    docs: docs.join(' / '),
    file: n === 1 ? first.name.replace(/\.pdf$/i, '.zip') : `자문서류_${n}명.zip`,
  };
}
