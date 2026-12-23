// 재사용할 문장과 분류만 보관한다. 원래 건의 위치·자료·검증 결과·답변은 가져오지 않는다.
import { REPORT_TYPES } from './opinioncriteria.js';
import { OPINION_LIMITS } from './opiniondraft.js';
import { MAX_QUESTIONS } from './opinionstructure.js';

const clean = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const time = value => Number.isFinite(value) && value >= 0 && value <= 8.64e15 ? value : 0;
const keyOf = question => question.slice(0, -1).trimEnd();
const valid = question => question.length <= OPINION_LIMITS.question && /[?？]$/.test(question) && /[^?？\s]/.test(question);

/** 편집 중인 문항도 저장 목록의 중복 판정과 같은 기준으로 찾는다. */
export function libraryQuestionKey(value) {
  const question = clean(value);
  return valid(question) ? keyOf(question) : '';
}

function fields(input, question) {
  const area = clean(input.area);
  const { kind, reportType, n } = input;
  return {
    question,
    area: area.length <= OPINION_LIMITS.area ? area : '',
    kind: kind === '공통' || kind === '맞춤' ? kind : '',
    reportType: typeof reportType === 'string' && Object.hasOwn(REPORT_TYPES, reportType) ? reportType : '',
    ...(Number.isInteger(n) && n >= 1 && n <= MAX_QUESTIONS ? { n } : {}),
  };
}

/** 저장 순서를 유지한다. 같은 문항에 공백 수나 끝 물음표 모양만 다르면 첫 항목을 남긴다. */
export function normalizeLibrary(raw) {
  if (!Array.isArray(raw)) return [];
  const items = [], ids = new Set(), questions = new Set();
  for (const row of raw) {
    const id = clean(row?.id), question = clean(row?.question);
    if (!id || ids.has(id) || !valid(question) || questions.has(keyOf(question))) continue;
    const createdAt = time(row.createdAt);
    items.push({ id, ...fields(row, question), createdAt, updatedAt: time(row.updatedAt) || createdAt });
    ids.add(id);
    questions.add(keyOf(question));
  }
  return items;
}

/** 새로 저장할 때는 맨 앞에 두고, 편집할 때는 이름표와 생성 시각, 목록 순서를 지킨다. */
export function upsertQuestion(entries, input, { id, now = Date.now(), newId } = {}) {
  const items = normalizeLibrary(entries);
  const current = items.find(row => row.id === id);
  if (id != null && id !== '' && !current) throw new Error('수정할 문항이 목록에 없습니다.');
  const data = typeof input === 'string' ? { question: input } : input;
  const question = clean(data?.question);
  if (question.length > OPINION_LIMITS.question) {
    throw new Error('평가 문항을 ' + OPINION_LIMITS.question + '자 이내로 적어 주세요.');
  }
  if (!valid(question)) throw new Error('평가 문항을 물음표로 끝나는 질문으로 적어 주세요.');
  const duplicate = items.find(row => row !== current && keyOf(row.question) === keyOf(question));
  if (duplicate) return { entries: items, item: duplicate, duplicate: true };

  const values = fields({ ...current, ...data }, question);
  let item;
  if (current) {
    item = { id: current.id, ...values, createdAt: current.createdAt, updatedAt: time(now) };
    items[items.indexOf(current)] = item;
  } else {
    const fresh = clean(newId ?? crypto.randomUUID());
    if (!fresh || items.some(row => row.id === fresh)) throw new Error('새 문항의 식별자를 확인해 주세요.');
    item = { id: fresh, ...values, createdAt: time(now), updatedAt: time(now) };
    items.unshift(item);
  }
  return { entries: items, item, duplicate: false };
}

export function removeQuestion(entries, id) {
  return normalizeLibrary(entries).filter(row => row.id !== id);
}
