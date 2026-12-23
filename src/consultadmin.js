// 자문 서류의 수신자 후보만 찾는다. 사내 주소록 조회와 최종 선택은 송부 창에서 한다.
import { isYmd, normalizeSupport, yearsOf } from './rnd.js';

const key = (s) => String(s ?? '').replace(/\s/g, '').toLowerCase();

/** card.id는 자문 카드 자체의 ID다. 과제 식별자가 있으면 모두 맞아야 하고, 없을 때만 과제명·별칭을 쓴다. */
export function consultProject(projects, card) {
  const id = String(card?.projectId ?? '').trim();
  const job = key(card?.jobId);
  const no = key(card?.projectNo);
  const name = key(card?.project);
  const matches = (projects || []).filter((p) => {
    if (!id && !job && !no) return name && (key(p.name) === name || key(p.alias) === name);
    if (id && p.id !== id) return false;
    if (job && key(p.job) !== job) return false;
    return !no || key(p.code) === no || Object.values(p.years || {}).some((y) => key(y.erp?.prjNo) === no);
  });
  return matches.length === 1 ? matches[0] : null;
}

// 메일 발송일을 국내 과제의 날짜와 맞춘다. 시각을 모르면 다른 연차에서 사람을 가져오지 않는다.
function sentDay(sentAt) {
  if (isYmd(sentAt)) return sentAt;
  if (typeof sentAt === 'string' && !isYmd(sentAt.slice(0, 10))) return '';
  const ms = typeof sentAt === 'number' ? sentAt : Date.parse(sentAt);
  const day = new Date(ms + 9 * 3600000);
  return Number.isFinite(day.getTime()) ? day.toISOString().slice(0, 10) : '';
}

/** 보낸 날이 포함된 차년도에 연결된 rERP 참여인력만 쓴다. 연구기간 미정이면 rERP 기간으로 구분한다. */
function staffOn(project, day) {
  if (!day) return [];
  const year = yearsOf(project).find((y) => y.start && y.start <= day && day <= y.end);
  if (project.start && !year) return [];
  const years = year ? [project.years?.[year.n]] : Object.values(project.years || {});
  const links = years.map((y) => y?.erp).filter((erp) => {
    if (!erp?.prjNo) return false;
    const { stDt, endDt } = erp;
    if (!year && (!stDt || !endDt)) return false;
    return (!stDt || (isYmd(stDt) && stDt <= day)) && (!endDt || (isYmd(endDt) && day <= endDt));
  });
  const staff = links.length === 1 && links[0].staff;
  if (!staff || staff.src !== 'erp' || staff.basis !== 'rerp') return [];
  return staff.people.filter((p) => !p.plan.length || p.plan.some((s) =>
    s.ym === day.slice(0, 7) && (!s.from || s.from <= day) && (!s.to || day <= s.to)));
}

const administrative = ({ role }) => key(role).split(/[·,;/]/).some((part) =>
  /^(?:연구|과제|사업)?행정(?:지원|업무)?(?:담당자?|인력|실무자?)?$/.test(part));
const candidate = ({ name, role }) => ({ name, role });

/** 행정지원의 공문 참조 여부는 송부 대상과 무관하다. 여러 후보가 있으면 사람이 고르도록 모두 돌려준다. */
export function consultAdmins(project, sentAt) {
  if (!project) return [];
  const support = normalizeSupport(project.support);
  if (support.length) {
    const admins = support.filter(administrative);
    if (admins.length) return admins.map(candidate);
    // 역할을 적지 않던 기존 명단을 지원하되 다른 역할이 섞이면 빈 칸 하나를 담당자로 단정하지 않는다.
    return support.every((p) => !p.role) ? support.map(candidate) : [];
  }
  return staffOn(project, sentDay(sentAt)).filter(administrative).map(candidate);
}
