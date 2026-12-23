// 자문 후 공문이 첨부할 자문의견서가 어느 메일에 왔는지 찾는다(2026-12-17 사용자 지정: "공문을 자문 후로 작성하면 메일에서 받은 자문내역을 하나의 파일로 받아서 첨부하도록 해줘").
// 장부만 본다 — 첨부 바이트는 합칠 때 읽는다(consultbundle.js mergeOpinions). 순수 — 저장소·네트워크·시계를 모른다.
import { consultPeople } from './consult.js';

// 첨부가 있다 · 있었지만 완료할 때 지웠다 · 회신은 왔는데 첨부가 없다 · 회신이 없다. 같은 위원의 메일이 여러 통이면 앞의 것이 이긴다.
const RANK = ['ready', 'gone', 'empty', 'waiting'];
const stateOf = (p) => (p.attachments.some((a) => !a.gone) ? 'ready' : p.attachments.length ? 'gone' : p.rows.every((r) => r.state === 'waiting') ? 'waiting' : 'empty');
/** 개인 서류(신분증·통장·동의서·이력서 — consult.js 의 공통 서류 줄) 가운데 서류 검사가 받았다고 본 수. checked 는 지금 첨부로 검사한 결과가 있는가. */
const personalOf = (p) => {
  const rows = p.rows.slice(p.topics.length);
  return { received: rows.filter((r) => r.state === 'received').length, total: rows.length, checked: !!p.result };
};

/**
 * @param {object[]} items 장부의 메일들
 * @param {(address: string, topics: string[], batch?: string) => number} order 공문에 포함할 배정의 차례(0부터), 아니면 -1
 * @returns {{ address: string, order: number, state: 'ready'|'gone'|'empty'|'waiting', sources: { id: string, person: object }[], personal: { received: number, total: number, checked: boolean } }[]}
 *   위원 차례대로. sources 는 첨부를 읽을 수 있는 메일(늦게 보낸 것부터). personal 은 개인 서류를 가장 많이 받았다고 본 메일의 것(자문 전 공문이 없는 카드의 자문 후 공문 — 2026-12-19)
 */
export function opinionPeople(items, order) {
  const found = new Map();
  const sent = (it) => Date.parse(it.sentAt) || 0;
  for (const it of (items || []).filter((x) => x?.consult).sort((a, b) => sent(b) - sent(a))) {
    for (const person of consultPeople(it)) {
      const at = order(person.address, person.topics, it.consult.sourceBatch ?? it.consult.batch);
      if (!(at >= 0)) continue;
      const state = stateOf(person);
      const own = personalOf(person);
      // 같은 주소라도 라운드별로 배정이 다르면 각각의 의견서가 필요하다. 같은 배정의 재발송만 후보로 묶는다.
      const key = JSON.stringify([at, person.address]);
      const hit = found.get(key) || { address: person.address, order: at, state, sources: [], personal: own };
      if (RANK.indexOf(state) < RANK.indexOf(hit.state)) hit.state = state;
      if (own.received > hit.personal.received || (own.received === hit.personal.received && own.checked && !hit.personal.checked)) hit.personal = own;
      if (state === 'ready') hit.sources.push({ id: it.id, person });
      found.set(key, hit);
    }
  }
  return [...found.values()].sort((a, b) => a.order - b.order);
}
