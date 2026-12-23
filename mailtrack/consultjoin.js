import { batchOf } from './model.js';

// 공문 카드의 발송 기록으로 확인된 묶음만 반영한다. 회신과 원본 메일은 여전히 각각의 메일 ID로 찾는다.
export function joinConsults(book, groupOf) {
  let changed = false;
  const items = book.items.map(it => {
    if (!it.consult || it.closed || it.cleanedAt) return it;
    const batch = batchOf(groupOf(it));
    if (!batch || batch === it.consult.batch) return it;
    changed = true;
    const sourceBatch = it.consult.sourceBatch ?? it.consult.batch ?? '';
    return { ...it, consult: { ...it.consult, sourceBatch, batch } };
  });
  return changed ? { ...book, items } : book;
}
