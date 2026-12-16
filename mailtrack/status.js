// 받을 곳의 보이는 상태 — 회신 상태에 자문 서류 검사 단계와 메일 보안의 인증 필요를 얹는다. 화면(panel.js)과 자문·메일 내역 공유(../src/consultshare.js)가
// 같은 판정을 쓰도록 한 곳에 둔다. 순수 — 저장소·네트워크·시계를 모른다.
import { heldOpen } from './block.js';
import { consultPeople, consultStates } from './consult.js';

const STATES = ['open', 'done', 'excluded'];
const lower = (s) => String(s || '').trim().toLowerCase();

/**
 * 받을 곳 키 → 아직 풀리지 않은 메일 보안 알림(늦은 것, 배달 실패 통지보다 위원이 보낸 것이 먼저). 같은 위원에게 자문 메일을 또 보냈으면 알림은 나중 메일에 이어지므로
 * 이 메일을 보낸 뒤에 온 것은 다른 자문 메일에 이어졌어도 여기에도 보인다.
 */
export function heldNotices(it, items) {
  const others = it.consult && !it.closed ? items.filter((o) => o.consult && !o.closed && o.id !== it.id)
    .flatMap((o) => heldOpen(o).filter((r) => !(Date.parse(r.receivedAt) < Date.parse(it.sentAt)))) : [];
  const out = new Map();
  for (const r of [...heldOpen(it), ...others].sort((a, b) => String(a.receivedAt || '').localeCompare(String(b.receivedAt || '')))) {
    if (r.key && (r.kind !== 'ndr' || !out.has(r.key) || out.get(r.key).kind === 'ndr')) out.set(r.key, r);
  }
  return out;
}

/** 받을 곳 키 → 보이는 상태. docs 는 자문의 서류 검사 단계(consult.js consultStates), held 는 heldNotices 의 것(인증 — 회신이나 서류가 덜 온 곳만). */
export function shownStates(it, held, docs = null) {
  return new Map((it.expect || []).map((e) => {
    const state = docs?.get(e.key) || (STATES.includes(e?.state) ? e.state : 'open');
    return [e.key, held.has(e.key) && (state === 'open' || state === 'missing') ? 'held' : state];
  }));
}

/**
 * 자문 메일 한 통의 위원별 형편 — 공유 파일에 싣는 것. 붙잡힌 것이 배달 실패 통지면 'bounced'. received·total 은 받은 서류 수·받을 서류 수.
 * @returns {{ address: string, state: string, received: number, total: number }[]}
 */
export function consultProgress(it, items) {
  const held = heldNotices(it, items);
  const shown = shownStates(it, held, consultStates(it));
  const people = new Map(consultPeople(it).map((p) => [p.address, p]));
  return (it.expect || []).map((e) => {
    const address = lower(e.addresses?.[0]);
    const p = people.get(address);
    const state = shown.get(e.key);
    return { address, state: state === 'held' && held.get(e.key).kind === 'ndr' ? 'bounced' : state, received: p?.received || 0, total: p?.rows.length || 0 };
  });
}
