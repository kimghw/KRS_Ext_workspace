// 위원별 발송 이력은 최근 순이다. 예전 버전은 제목을 바꿀 때마다 같은 카드에도 다른 묶음을 만들었다.
const valid = id => typeof id === 'string' && /^[\w:.-]{1,64}$/.test(id);
const sentOf = slot => Array.isArray(slot?.sent) ? slot.sent.filter(r => r && Number.isFinite(r.at)) : [];
export function firstConsultBatch(slot) {
  const first = sentOf(slot).filter(r => valid(r.batch)).reduce((a, b) => !a || b.at < a.at ? b : a, null);
  if (first && first.batch !== slot.batch?.id) return { id: first.batch, subject: first.subject };
  return valid(slot?.batch?.id) ? slot.batch : null;
}

/** 카드에 남은 발송 기록. 메일 탭이 장부와 대조해 등록이 빠진 것을 찾는다. assignmentsOf(work, to)는 그 카드의 담당 문건이다. */
export function consultSends(works, slots, assignmentsOf) {
  return works.flatMap(work => sentOf(slots?.[work.card.id])
    .filter(r => r.subject && Array.isArray(r.to) && r.to.length)
    .map(r => ({ at: r.at, to: r.to, subject: r.subject, assignments: assignmentsOf(work, r.to), ...(valid(r.batch) ? { batch: r.batch } : {}) })));
}

// 실제 카드의 발송 이력으로만 묶는다. 같은 과제·제목·첨부를 쓰는 다른 라운드와 섞이지 않게 한다.
export function consultMailGroups(works, slots) {
  const roots = new Set(works.map(w => w.card.rootId).filter(Boolean));
  const byBatch = new Map(), singles = [];
  for (const work of works) {
    const { card } = work;
    const slot = slots?.[card.id];
    if (!slot) continue;
    const sent = sentOf(slot);
    // series 는 라운드가 이어진 카드들의 공통 열쇠(1R 카드의 id) — 메일 탭이 같은 자문의 라운드를 붙여 세운다.
    const owner = { batch: firstConsultBatch(slot)?.id || '', round: card.round || (roots.has(card.id) ? 1 : 0), series: String(card.rootId || card.id || ''), work };
    for (const id of new Set([slot.batch?.id, ...sent.map(r => r.batch)].filter(valid))) {
      byBatch.set(id, byBatch.has(id) ? null : owner);
    }
    for (const r of sent) {
      if (!r.batch && Array.isArray(r.to) && r.to.length === 1 && typeof r.to[0] === 'string' && r.subject) singles.push({ r, owner });
    }
  }
  function ownerOf(it) {
    if (!it?.consult) return null;
    if (it.consult.batch) return byBatch.get(it.consult.batch);
    // 예전 한 통으로 보내기에는 묶음 번호가 없다. 같은 수신자·제목·시각의 실제 발송 기록이 하나일 때만 잇는다.
    const address = it.to?.length === 1 && it.to[0].address;
    if (!address) return null;
    const time = Date.parse(it.sentAt);
    const matches = singles.filter(({ r }) => r.subject === it.subject && r.to[0].toLowerCase() === address.toLowerCase()
      && Math.abs(r.at - time) <= 5 * 60 * 1000);
    return matches.length === 1 ? matches[0].owner : null;
  }
  return {
    groupOf(it) {
      const owner = ownerOf(it);
      return owner?.batch && byBatch.get(owner.batch) === owner ? owner.batch : '';
    },
    roundOf: it => ownerOf(it)?.round || 0,
    seriesOf: it => ownerOf(it)?.series || '',
    /** 그 메일을 보낸 자문 카드. 확인할 수 없으면 null. */
    workOf: it => ownerOf(it)?.work || null,
  };
}
