// 문항 작성과 별개로 원문을 대조한다. 검토 위치를 바꾸는 일은 이 판정의 몫이 아니다.
import { OPINION_LIMITS } from './opiniondraft.js';
import { tuneOf } from './tasktune.js';

/** ask는 askClaude('consultLocation', 글, { files: views, ... })의 결과를 돌려준다. */
export async function judgeLocations({ input, views = [], rows, ask }) {
  if (!Array.isArray(rows)) throw new Error('검사할 문항 목록이 없습니다.');
  if (!rows.length) return [];
  if (typeof input !== 'string' || (!input.trim() && !views.length)) throw new Error('검토할 자료가 없습니다.');
  if (typeof ask !== 'function') throw new Error('Claude 연결이 없습니다.');

  // 검토 도중 편집하더라도 요청한 원래 번호와 순서대로 응답을 돌려준다.
  const expected = new Set();
  const questions = rows.map(row => {
    const { n, location, question } = row || {};
    if (!Number.isInteger(n) || n < 1 || n > 25 || expected.has(n)
      || typeof location !== 'string' || typeof question !== 'string' || !question.trim()) {
      throw new Error('검사할 문항 번호와 내용을 확인해 주세요.');
    }
    expected.add(n);
    return { n, location, question };
  });
  const fullInput = JSON.stringify({ rows: questions }) + '\n\n[검토 자료]\n' + input;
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
    const location = (suggestion || '').trim();
    if (location.length > OPINION_LIMITS.location || /[\r\n]/.test(location) || (state === 'matched' && location)) {
      throw new Error(n + '번 문항의 대체 위치가 올바르지 않습니다.');
    }
    byNumber.set(n, { n, state, reason: reason.trim(), suggestion: location });
  }
  return questions.map(({ n }) => byNumber.get(n));
}
