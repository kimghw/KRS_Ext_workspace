// PC마다 같은 메일을 따로 받고 확인하므로 추적 기록이 양쪽에서 함께 바뀐다. 마지막으로 맞춘 기록(base)과 견줘
// 회신·위원·서류 줄 단위로 합친다. 양쪽이 같은 것을 다르게 정했을 때만 사람의 결정, 그다음 늦은 쪽을 쓴다.
import { normalizeItem, recount } from '../mailtrack/model.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plain = v => !!v && typeof v === 'object' && !Array.isArray(v);
const TIMES = ['reviewedAt', 'checkedAt', 'doneAt', 'at', 'savedAt', 'cleanedAt'];
const time = v => Math.max(0, ...TIMES.map(k => (typeof v?.[k] === 'number' ? v[k] : Date.parse(v?.[k]) || 0)));
// 회신을 Claude나 규칙이 정했으면 reviewedAt과 judge.at이 같다(match.js judgeReply). 그 뒤 사람이 고치면 달라진다.
const human = r => ['accepted', 'rejected'].includes(r?.review) && !(r.judge?.applied && r.judge.at === r.reviewedAt);

// 수락·거부에 딸린 칸. 따로 합치면 거부한 회신을 세는 일이 생긴다.
const DECISION = ['review', 'reviewedAt', 'counted', 'kind', 'key', 'manual', 'judge'];

/** 배열 안에서 같은 것을 가리키는 이름. 없으면 배열을 통째로 다룬다. */
function keyOf(v) {
  if (!plain(v)) return Array.isArray(v) ? undefined : JSON.stringify(v);
  if (v.address !== undefined) return JSON.stringify([v.address, v.label ?? '']);
  return v.id ?? v.key ?? v.attachmentId ?? v.url;
}
function keyed(list) {
  const map = new Map();
  for (const v of list || []) {
    const key = keyOf(v);
    if (key === undefined || map.has(key)) return null;
    map.set(key, v);
  }
  return map;
}

function newer(a, b) {
  if (human(a) !== human(b)) return human(a) ? a : b;
  return time(a) > time(b) ? a : b; // 같으면 이미 저장소에 있는 쪽
}

function merge(base, a, b, owner = b) {
  if (same(a, b) || same(b, base)) return a;
  if (same(a, base)) return b;
  if (Array.isArray(a) && Array.isArray(b)) {
    const [was, x, y] = [keyed(Array.isArray(base) ? base : []), keyed(a), keyed(b)];
    if (was && x && y) {
      return [...new Set([...x.keys(), ...y.keys()])]
        .map(k => merge(was.get(k), x.get(k), y.get(k))).filter(v => v !== undefined);
    }
  } else if (plain(a) && plain(b)) {
    // 검사 결과는 그때 본 파일의 지문(stamp)과, 판정은 그 까닭과 한 덩어리다.
    if ('stamp' in a || 'stamp' in b || 'decision' in a) return newer(a, b);
    const win = newer(a, b), old = plain(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const v = merge(old[k], a[k], b[k], win === a ? a[k] : b[k]);
      if (v !== undefined) out[k] = v;
    }
    if (win.reviewedAt) for (const k of DECISION) {
      if (k in win) out[k] = win[k];
      else delete out[k];
    }
    return out;
  }
  // 한쪽에서 지우고 다른 쪽에서 고쳤으면 고친 것을 남긴다.
  if (a === undefined || b === undefined) return a ?? b;
  return owner;
}

/** @returns 합친 메일 항목. base는 없을 수 있다(두 PC가 같은 메일을 각자 등록한 첫 맞춤). */
export function mergeMail(base, local, remote) {
  const item = normalizeItem(merge(base, local, remote));
  return normalizeItem({ ...item, expect: recount(item.expect, item.replies) });
}
