// 기안함 완료함에서 자문 전 품의를 대조한다. 목록의 DOCID는 원문을 찾는 키이고, 보낼 문서번호는 원문 표의 값이다.
import { bodyUrl, listBox, LOGIN, looksLogin, RESEARCH_FORM, stateOf } from './gmlist.js';
import { bodyLines } from './gmprior.js';
import { isJobCode } from './jobid.js';
import { AuthError, siteFetch } from './net.js';

const DAY = 86_400_000;
const day = ms => new Date(ms + 9 * 3600_000).toISOString().slice(0, 10);
const text = node => (node?.textContent || '').trim();
const key = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const jobKey = value => key(value).replace(/^rnd0+(\d{5,})$/, 'rnd$1');
const number = value => String(value || '').trim().toUpperCase();
const priorTitle = title => /자문(?:실시|시행|의뢰|요청|추진|계획)?품의/.test(key(title))
  && !/자문(?:완료|결과|후)|지급품의|지출품의|정산품의/.test(key(title));

// 메일의 '… 외 1건'과 본문의 '… 보고서 검토' 등, 같은 안건의 표시 차이만 허용한다.
function topic(value) {
  return key(String(value || '').replace(/^\s*(?:[-•·]|\[\s*자문\s*\d+\s*\]|\(\d+\)|\d+[.)])\s*/, ''))
    .replace(/외\d+건$/, '').replace(/검토$/, '');
}

// 줄바꿈·글머리·구분 기호가 달라도, 모든 공문 주제가 배정 안건 하나씩으로 남김없이 설명되어야 한다.
function sameTopics(subject, topics) {
  let rest = key(subject.replace(/\[자문\d+\]|\(\d+\)|(?:^|[\n·;,])\d+[.)]/g, ''));
  const left = new Set(topics);
  while (rest) {
    const hits = [...left].filter(t => rest.startsWith(t));
    if (hits.length !== 1) return false;
    left.delete(hits[0]);
    rest = rest.slice(hits[0].length).replace(/^(?:가이드라인|보고서)?검토/, '');
  }
  return !left.size;
}

function header(doc, label) {
  return [...doc.querySelectorAll('th,td')].filter(cell => !cell.closest('[id$="_tdEditorControl"]')
    && !cell.querySelector('table') && key(text(cell)) === label)
    .map(cell => text(cell.nextElementSibling)).filter(Boolean);
}

// 수신·결재선·본문에 적힌 이름은 제외한다. 참조에 연구지원팀이 두 명이면 문서번호만 사용한다.
function referenceOf(doc) {
  const cells = header(doc, '참조');
  if (!cells.length) cells.push(text(doc.querySelector('[id$="_lblReference"]')));
  const refs = cells.flatMap(cell => [...cell.matchAll(/(?:^|[,;·\s\]])([가-힣]{2,5})\s*\[\s*연구지원팀\s*\]/g)]);
  return refs.length === 1 ? { name: refs[0][1], dept: '연구지원팀' } : null;
}

function projectMatches(doc, body, project) {
  const job = jobKey(text(doc.querySelector('[id$="_lblJobID"]')) || header(doc, 'jobid')[0]
    || body.match(/JobId\.?:([A-Z0-9-]+)/i)?.[1]);
  const wanted = jobKey(project.job || (isJobCode(project.code) ? project.code : ''));
  if (job && wanted && job !== wanted) return false;
  const name = key(body.match(/과제명:(.+?)(?=\n|(?:\(\d+\))?(?:과제번호|연구기간|과제책임자):|$)/)?.[1]);
  if (name && name === key(project.name)) return true;
  return !!job && job === wanted && (!name || name === key(project.alias));
}

function matches(raw, body, topics, names, sent) {
  if (/자문결과|자문료를?지급할수있도록/.test(body)) return false;
  const subject = body.match(/자문주제:([\s\S]+?)(?:\(\d+\)|\d+\))?자문일자:/)?.[1];
  const roster = raw.match(/자\s*문\s*위\s*원(?:\s*명단)?\s*:([\s\S]+?)(?=(?:추가참여|자\s*문\s*[료비]|예산계정|자문사유)\s*:|자문\s*내용|$)/)?.[1];
  if (!subject || !roster || !sameTopics(subject, topics)) return false;
  const members = new Set(roster.replace(/\([^()]*\)|\[[^\]]*\]/g, ' ').split(/[^\p{L}\p{N}]+/u).map(key));
  if (names.some(n => !members.has(n))) return false;
  // 자문일자가 기재된 경우 이미 끝난 일정이나 다른 시기의 같은 안건을 거른다.
  const period = body.match(/자문일자:([^\n]*)/)?.[1] || '';
  const dates = [...period.matchAll(/(?:(\d{4})[.년/-])?(\d{1,2})[.월/-](\d{1,2})/g)];
  if (!dates[0]?.[1]) return true;
  const days = dates.map(([, y, m, d]) => Date.UTC(+(y || dates[0][1]), +m - 1, +d));
  return day(days.at(-1)) >= sent && days[0] <= Date.parse(sent) + 31 * DAY;
}

/** 목록 누락·근거 부족·복수 일치에는 null. 조회 오류는 호출자가 구분한다. 본문·참조 명단은 저장하지 않는다. */
export async function findConsultPrior({ project, assignments = [], sentAt, docs, names = [] } = {}, deps = {}) {
  const time = Date.parse(sentAt);
  if (!project?.name || !Number.isFinite(time) || !assignments.length) return null;
  const topics = [...new Set(assignments.flatMap(a => a.topics || []).map(topic).filter(Boolean))];
  const people = [...new Set(names.filter(n => n && !n.includes('@')).map(n => key(n.split(/[(（\[]/)[0])).filter(Boolean))];
  const known = number(docs?.before?.docNo);
  if (!topics.length || topics.some(t => /^자문\d+$/.test(t)) || (!people.length && !known)) return null;
  const from = day(time - 31 * DAY), to = day(time);
  const fetch = deps.fetch || siteFetch;
  const { rows, count } = await (deps.listBox || listBox)({
    box: 'finished', from, to, keyword: '자문', formId: RESEARCH_FORM, maxPages: 2, fetch,
  });
  if (count > rows.length) return null;
  const byId = known && rows.some(r => known === number(r.id));
  const candidates = rows.filter(r => r.id && (!byId || known === number(r.id))
    && r.form === RESEARCH_FORM && (!r.box || r.box === 'finished')
    && stateOf(r) === 'done' && (!r.flow || r.flow === '7') && priorTitle(r.title)
    && r.date >= from && r.date <= to && (!r.done || (r.done >= r.date && r.done <= to)));
  if (candidates.length > 6) return null;
  let result = null;
  for (const row of candidates) {
    const { html } = await fetch(bodyUrl(row));
    if (looksLogin(html)) throw new AuthError(LOGIN);
    if (!html) throw new Error('품의서 원문을 읽지 못했습니다.');
    const doc = new DOMParser().parseFromString(html, 'text/html');
    // lblDocumentNo 는 이름표('EA Id./Doc No.')이고 번호는 lblDocumentCaption 이다(2026-12-24 실측).
    const docNo = text(doc.getElementById('ctl00_ApplineInfoInReportKRTA1_lblDocumentCaption'));
    if (known && known !== number(row.id) && known !== number(docNo)) continue;
    const raw = bodyLines(html).join('\n').normalize('NFKC');
    const body = raw.replace(/[^\S\n]+/g, '');
    if (!projectMatches(doc, body, project) || !matches(raw, body, topics, people, to)) continue;
    if (result || !/^[A-Z0-9]+(?:-[A-Z0-9]+)+$/i.test(docNo) || number(docNo) === number(row.id)) return null;
    result = { id: row.id, docNo, title: row.title, at: row.done || row.date, reference: referenceOf(doc) };
  }
  return result;
}
