// 문항 작성과 별개로 원문을 대조한다. 검토 위치를 바꾸는 일은 이 판정의 몫이 아니다.
import { locationLimit } from './opiniondraft.js';
import { MAX_QUESTIONS } from './opinionstructure.js';
import { tuneOf } from './tasktune.js';

const BATCH_SIZE = 25; // consultLocation 한 번의 결과 한도

/** ask는 askClaude('consultLocation', 글, { files: views, ... })의 결과를 돌려준다. */
export async function judgeLocations({ input, views = [], rows, ask, phase, documentCount = 1 }) {
  if (!Array.isArray(rows)) throw new Error('검사할 문항 목록이 없습니다.');
  if (!rows.length) return [];
  if (typeof input !== 'string' || (!input.trim() && !views.length)) throw new Error('검토할 자료가 없습니다.');
  if (typeof ask !== 'function') throw new Error('Claude 연결이 없습니다.');
  const limit = locationLimit(documentCount);

  // 검토 도중 편집하더라도 요청한 원래 번호와 순서대로 응답을 돌려준다.
  const seen = new Set();
  const questions = rows.map(row => {
    const { n, location, question } = row || {};
    if (!Number.isInteger(n) || n < 1 || n > MAX_QUESTIONS || seen.has(n)
      || typeof location !== 'string' || typeof question !== 'string' || !question.trim()) {
      throw new Error('검사할 문항 번호와 내용을 확인해 주세요.');
    }
    seen.add(n);
    const issue = phase === 'repair' && typeof row.issue === 'string' ? row.issue.slice(0, 140) : '';
    return { n, location, question, ...(issue ? { issue } : {}) };
  });
  // 문항 수가 늘어도 응답 한도를 넘기지 않고, 재검증할 때도 전체 양식의 문항 번호를 유지한다.
  const answers = [];
  for (let start = 0; start < questions.length; start += BATCH_SIZE) {
    const batch = questions.slice(start, start + BATCH_SIZE);
    answers.push(...await judgeBatch({ input, views, questions: batch, ask, phase, limit }));
  }
  return answers;
}

async function judgeBatch({ input, views, questions, ask, phase, limit }) {
  const expected = new Set(questions.map(row => row.n));
  const fullInput = JSON.stringify({ rows: questions, phase }) + '\n\n[검토 자료]\n' + input;
  if (fullInput.length > tuneOf('consultLocation').inputMax) throw new Error('검토 자료와 문항이 입력 한도를 넘었습니다.');
  const result = await ask(fullInput, views);
  if (!result?.data) throw new Error(result?.fails?.[0] || '검토 위치 확인 결과를 받지 못했습니다.');
  const checks = result.data.checks;
  if (!Array.isArray(checks) || checks.length !== expected.size || result.notes?.length) {
    throw new Error('검토 위치 확인 결과와 요청한 문항 수가 맞지 않습니다.');
  }
  const byNumber = new Map();
  for (const check of checks) {
    const { n, state, reason, suggestion } = check || {};
    if (!expected.has(n) || byNumber.has(n) || !['matched', 'review', 'error'].includes(state)
      || typeof reason !== 'string' || !reason.trim() || reason.trim().length > 120
      || (suggestion != null && typeof suggestion !== 'string')) {
      throw new Error('검토 위치 확인 결과에 잘못된 항목이 있습니다.');
    }
    let location = (suggestion || '').trim();
    // 재탐색 중 형식을 벗어난 선택 사항 하나 때문에 다른 문항의 정상 판정까지 잃지 않는다.
    // 길이를 잘라서 다른 위치로 만들지 않고, 사용할 수 없는 대체 위치는 전부 버린다.
    if (phase === 'repair' && state !== 'matched' &&
        (location.length > limit || /[\r\n]/.test(location))) location = '';
    if (location.length > limit || /[\r\n]/.test(location) || (state === 'matched' && location)) {
      throw new Error(n + '번 문항의 대체 위치가 올바르지 않습니다.');
    }
    byNumber.set(n, { n, state, reason: reason.trim(), suggestion: location });
  }
  return questions.map(({ n }) => byNumber.get(n));
}
