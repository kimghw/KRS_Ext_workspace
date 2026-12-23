// 검토 탭과 패널이 같은 문항을 가리키는지 확인한다. 0번은 인용 없이 현재 자문 건에 묻는 경우다.
import { COMMON_ITEMS, REPORT_TYPES } from './opinioncriteria.js';
import { opinionInput, opinionSources, questionLabel } from './opiniondraft.js';
import { repairDocs } from './opinionexcerpt.js';
import { questionIndex, standardLayout } from './opinionstructure.js';
import { tuneOf } from './tasktune.js';

export const MESSAGE_LIMIT = 800;

export function reviewCitation({ no, form, files, reportType }, n) {
  if (!form) return null;
  const head = { no, title: form.title, scope: form.scope, n };
  if (n === 0) return head;
  const at = questionIndex(form, n);
  if (!at) return null;
  const { a, i } = at;
  const [area, rows] = form.areas[a];
  const [location, question] = rows[i];
  const { kind, part } = questionLabel(files.length, n, location, form);
  const type = reportType !== 'auto' && Object.hasOwn(REPORT_TYPES, reportType) && REPORT_TYPES[reportType];
  const criterion = files.length === 2 ? (part ? '자문' + no + '-' + part : kind === '공통' ? '두 문서' : area)
    : !type || !standardLayout(form) ? area : kind === '공통' ? COMMON_ITEMS[a * 4 + i] : type;
  return { ...head, area, kind, criterion, location, question };
}

// 원문은 패널에서만 읽고 탭에는 답변과 발췌 여부만 보낸다. 자문위원·다른 건·의견서 첨부는 입력에서 제외한다.
export async function answerOpinion({ job, sources, citation, check, message, history, ask, validate }) {
  if (typeof ask !== 'function') throw new Error('설정에서 Claude 연결을 확인해 주세요.');
  if (typeof message !== 'string' || message.length > MESSAGE_LIMIT || !Array.isArray(history)) {
    throw new Error('질문 내용을 확인해 주세요.');
  }
  message = message.trim();
  if (citation.n ? !citation.question.trim() : !message) throw new Error('평가 문항이나 질문을 입력해 주세요.');
  const previous = history.slice(-3).map(turn => ({
    message: String(turn.message || '').slice(0, MESSAGE_LIMIT), answer: String(turn.answer || '').slice(0, 2000),
  }));
  const { docs, views } = await opinionSources({ ...job, sources });
  validate();
  const rows = [{ location: citation.location || '보고서 전체', question: citation.question || '' }];
  if (message) rows.push({ location: '', question: message.slice(0, 160) });
  const selected = repairDocs(docs.filter(d => !d.unavailable), rows, 60_000);
  const input = opinionInput(job.work, selected, 64_000);
  const materialNote = [
    !selected.length && '읽을 수 있는 원문이 없습니다.',
    selected.length && docs.length !== selected.length && '일부 자료를 읽지 못했습니다.',
    selected.some(d => d.cut) && '긴 문서는 관련 대목을 발췌했습니다.',
  ].filter(Boolean).join(' ');
  const header = { ...citation, message, history: previous, materialNote };
  if (check?.checked) header.check = { state: check.state, reason: check.reason };
  const full = JSON.stringify(header) + '\n\n[검토 자료]\n' + input;
  if (full.length > tuneOf('consultAnswer').inputMax) throw new Error('질문이 너무 깁니다. 질문을 줄여 주세요.');
  const result = await ask(full, views);
  validate();
  const answer = result?.data?.answer;
  if (typeof answer !== 'string' || !answer.trim()) {
    throw new Error('답변을 받지 못했습니다. 설정에서 Claude 연결을 확인한 뒤 다시 시도해 주세요.');
  }
  return { answer: answer.trim(), materialNote };
}
