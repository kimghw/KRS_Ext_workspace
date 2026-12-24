// 가이드 엔진 — 지금 화면이 어느 **장면**(scene)이고 거기서 다음에 할 **단계**(step)가 무엇인지 고른다.
//
// 화면은 look.js 로 읽기만 하고, 그리는 것은 overlay.js, 언제 다시 볼지는 index.js 가 정한다. 여기에는 DOM 을 고치는 줄이 없다.
//
//   장면 고르기   그 갈래(mode)의 장면을 적힌 차례로 보아 when 이 맞는 첫 것. when 이 없는 것이 그 갈래의 바탕 장면이다(맨 끝에 하나).
//   장면의 key    같은 화면에서 카드·과제만 바꾸는 곳은 그 값이 바뀌면 처음부터 안내한다.
//   단계 고르기   when 이 맞고 자리(at)가 보이는 것만 센다 → 그 가운데 끝나지 않았고(done) 건너뛰지 않은 첫 것이 지금 할 것이다.
//                done 이 없는 단계는 사람이 그 자리를 누르면 끝난 것으로 친다.
//   사람이 먼저    사람이 어떤 칸에 들어가면 그 칸의 단계로 옮겨 붙들고(pin), 흐름에 없는 칸이면 그 칸이 스스로 말하는 이름·설명을 보인다(aside).
//   가는 길        다른 장면으로 가자고 하면(go) 설정·탭 단추 → 그 장면의 enter 단계를 차례로 가리킨다.
//   어느 탭에나    갈래가 'any' 인 장면은 머리·Help Chat 줄처럼 늘 있는 것이다. when 이 있으면 탭의 장면보다 먼저 보고, 없으면 **둘러보기**다 —
//                저절로 서지 않고 가자고 했을 때만 서서, 다 보거나 사람이 다른 곳을 만지면 하던 화면으로 돌아간다.

import { TAB_LABELS } from '../src/tabpick.js';
import { describe, isField } from './look.js';

/** 갈래의 탭 단추 — 다른 갈래의 장면으로 갈 때 먼저 가리킨다. */
export const TAB_AT = {
  attend: '#tabAttend', gongmun: '#tabGongmun', rnd: '#tabRnd', mail: '#tabMail', room: '#tabRoom', car: '#tabCar', mine: '#tabMine',
};
const GEAR = '#settingsShortcut';
/** 어느 탭에나 있는 것의 갈래. */
const ANY = 'any';

/** 장면을 떠났다가 이만큼 지나 돌아오면 처음부터 안내한다. 다시 그리느라 잠깐 다른 장면으로 보인 것은 그대로 잇는다. */
const AWAY_MS = 1500;

const blank = () => ({ skip: new Set(), hit: new Set(), pin: '', fresh: true, left: 0, best: 0, key: '' });

/**
 * @param {{
 *   flows: import('./flows/index.js').Scene[],
 *   look: ReturnType<import('./look.js').createLook>,
 *   where: () => { mode: string, settings: boolean },   지금 갈래와 설정 화면이 열려 있는가
 *   now?: () => number,
 *   strict?: boolean,   조건이 던지면 그대로 던진다(검사용). 기본은 한 번 알리고 "아니다" 로 친다 — 가이드가 패널을 멈추지 않게.
 * }} opts
 */
export function createEngine({ flows, look, where, now = () => Date.now(), strict = false }) {
  const memos = new Map();
  const warned = new Set();
  let standing = '';   // 지금 서 있는 장면 id
  let goal = '';       // 가려는 장면 id
  let tour = '';       // 둘러보는 장면 id(갈래 any, when 없음)
  let aside = null;    // 흐름 밖의 자리 하나 — { id, at, title, say, do }
  let note = null;     // 자리 없이 보일 장면(가는 길을 모를 때)

  function test(fn, id, fallback) {
    if (!fn) return fallback;
    try {
      return !!fn(look);
    } catch (err) {
      if (strict) throw new Error(`${id}: ${err.message}`, { cause: err });
      if (!warned.has(id)) { warned.add(id); console.warn(`[가이드] ${id} 의 조건을 보지 못했습니다`, err); }
      return false;
    }
  }
  function find(fn, at, id) {
    try {
      return fn(at);
    } catch (err) {
      if (strict) throw new Error(`${id}: ${err.message}`, { cause: err });
      if (!warned.has(id)) { warned.add(id); console.warn(`[가이드] ${id} 의 자리를 찾지 못했습니다`, err); }
      return null;
    }
  }

  /** 그 장면에서 지나온 것. 장면의 key(고른 카드·과제)가 바뀌었으면 처음부터다 — 앞 카드에서 끝낸 것이 이 카드의 것은 아니다. */
  function memoOf(scene) {
    const key = scene.key ? String(find(scene.key, look, `${scene.id}/key`) ?? '') : '';
    let m = memos.get(scene.id);
    if (!m || m.key !== key) memos.set(scene.id, m = { ...blank(), key });
    return m;
  }
  const modeOf = (w) => (w.settings ? 'settings' : w.mode);
  const sceneNow = (w = where()) => (tour && flows.find((s) => s.id === tour))
    || flows.find((s) => (s.mode === ANY ? test(s.when, s.id, false) : s.mode === modeOf(w) && test(s.when, s.id, true))) || null;

  /** 단계 목록을 지금 화면에 맞춘다 — 안 맞거나 자리가 없는 것은 뺀다. via 는 접힌 칸을 여는 것(fold 단계만). */
  function rowsOf(scene, steps, m) {
    const rows = [];
    for (const step of steps) {
      const id = `${scene.id}/${step.id}`;
      if (!test(step.when, id, true)) continue;
      const node = find(look.first, step.at, id);
      const via = !node && step.fold ? find(look.opener, step.at, id) : null;
      if (!node && !via) continue;
      rows.push({ step, node, via, done: step.done ? test(step.done, id, false) : m.hit.has(step.id) });
    }
    return rows;
  }

  /** 사람이 화면을 비우고 다시 시작했다 — 끝낸 것이 확 줄었으면 건너뛴 표시를 지운다. */
  function restarted(m, rows) {
    const n = rows.filter((r) => r.step.done && r.done).length;
    if (m.best && n * 3 <= m.best) {
      m.skip.clear();
      m.hit.clear();
      m.best = n;
      m.fresh = true;
    } else m.best = Math.max(m.best, n);
  }

  function enter(scene) {
    if (scene.id === standing || scene.id === tour) return;   // 둘러보는 동안에도 하던 화면의 자리는 그대로 둔다
    const old = memos.get(standing);
    if (old) old.left = now();
    const m = memos.get(scene.id);
    if (m?.left && now() - m.left > AWAY_MS) memos.set(scene.id, blank());
    standing = scene.id;
    aside = null;
  }

  /** 여는 것의 이름 — 요약 줄은 이름 뒤에 건수·상태가 붙어 있으므로 글이 있는 첫 조각만 읽는다. */
  const nameOf = (node) => {
    const first = [...node.childNodes].map((n) => n.textContent.trim()).find(Boolean);
    return String(node.getAttribute('aria-label') || first || '').replace(/\s+/g, ' ').trim().slice(0, 24);
  };

  /** 단계 하나를 보일 꼴로. 접힌 칸 안이면 여는 것을 먼저 가리킨다. */
  function shown(row, extra) {
    const { step, node, via, done } = row;
    if (node) return { step, node, done, ...extra };
    const name = nameOf(via);
    return { step: { id: `${step.id}+`, title: name ? `‘${name}’ 칸을 펼치세요` : '여기를 펼치세요', say: `${step.title} — 이 안에 있습니다.`, do: 'click' }, node: via, done: false, ...extra };
  }

  const canOf = (scene) => (scene.can || []).filter((c) => test(c.when, `${scene.id}/can:${c.label}`, true)
    && (c.go ? flows.some((s) => s.id === c.go) : !!(find(look.first, c.at, `${scene.id}/can:${c.label}`) || find(look.opener, c.at, `${scene.id}/can:${c.label}`))));

  /** 가려는 장면까지의 다음 한 걸음. 다 왔으면 목표를 지우고 null. */
  function toward(w) {
    const g = flows.find((s) => s.id === goal);
    if (!g || sceneNow(w)?.id === g.id) {
      goal = '';
      if (g) memos.set(g.id, blank());
      return null;
    }
    const step = (id, at, title, say) => {
      const node = look.first(at);
      return node && { phase: 'goal', scene: g, step: { id, title, say, do: 'click' }, node, key: `goal:${g.id}:${id}` };
    };
    const inSettings = g.mode === 'settings';
    if (g.mode !== ANY && inSettings !== w.settings) {
      return inSettings ? step('gear', GEAR, '설정을 여세요', '머리의 톱니를 누르면 설정 화면이 열립니다.')
        : step('gear', GEAR, '설정을 닫으세요', '톱니를 한 번 더 누르면 보던 탭으로 돌아갑니다.');
    }
    if (g.mode !== ANY && !inSettings && w.mode !== g.mode) {
      const name = TAB_LABELS[g.mode];
      return step('tab', TAB_AT[g.mode], `‘${name}’ 탭을 누르세요`, g.about)
        || step('tab-off', GEAR, `‘${name}’ 탭이 꺼져 있습니다`, '설정 → 일반 → 보이는 탭에서 켜면 탭 줄에 나타납니다.');
    }
    let row = rowsOf(g, g.enter || [], blank()).find((r) => !r.done);
    if (!row) {
      // 길을 다 왔는데 아직 그 장면이 아니다 — 한 화면에 일할 곳이 둘이라 만진 쪽(look.last)을 안내하는 칸이다. 그리로 가자고 했으니 그 자리를 만진 것으로 친다.
      row = rowsOf(g, g.steps, blank()).find((r) => !r.done);
      if (row?.node) {
        look.mark(row.node);
        if (sceneNow(w)?.id === g.id) return toward(w);
      }
      if (!g.when) row = null;   // 바탕 장면은 그 탭 자체다 — 탭에 왔는데 다른 장면(열어 둔 신청서·조회 실패)이 서 있으면 그것부터 안내한다
    }
    if (row) {
      const v = shown(row);
      return { phase: 'goal', scene: g, ...v, key: `goal:${g.id}:${v.step.id}` };
    }
    // 여기서는 그 장면으로 가는 단추도 그 장면의 자리도 보이지 않는다(과제가 하나도 없는데 참여인력을 보자고 했다) — 어떤 곳인지 알리고 지금 할 일로 잇는다.
    // 저절로 서는 장면(칸을 고르면·다 읽으면)이면 지금 화면의 첫 할 일이 곧 그리로 가는 길이므로 바로 그것을 보인다.
    goal = '';
    if (g.when && g.enter) note = g;
    return null;
  }

  /**
   * 지금 보일 것.
   * @returns {{ phase: 'step'|'goal'|'aside'|'note'|'end'|'none', key: string, scene?: object, step?: object, node?: Element|null, done?: boolean,
   *   index?: number, total?: number, fresh?: boolean, can?: object[] }}
   */
  function view() {
    const w = where();
    if (goal) {
      const g = toward(w);
      if (g) return g;
    }
    const scene = sceneNow(w);
    if (!scene) return { phase: 'none', key: 'none' };
    enter(scene);
    if (note) return { phase: 'note', scene: note, step: { id: 'note', title: note.title, say: `${note.about} 지금은 아직 열 것이 없습니다. ‘안내 이어 보기’를 누르면 먼저 할 일부터 보여 드립니다.` }, node: null, can: [], key: `note:${note.id}` };
    const m = memoOf(scene);
    if (aside) {
      const node = find(look.first, aside.at, scene.id);
      const via = node ? null : find(look.opener, aside.at, scene.id);
      if (node || via) {
        const v = shown({ step: aside, node, via, done: false });
        return { phase: 'aside', scene, ...v, key: `aside:${scene.id}:${v.step.id}` };
      }
      aside = null;
    }
    const rows = rowsOf(scene, scene.steps, m);
    restarted(m, rows);
    const can = canOf(scene);
    const at = rows.findIndex((r) => r.step.id === m.pin);
    const i = at >= 0 ? at : rows.findIndex((r) => !r.done && !m.skip.has(r.step.id));
    if (i < 0 && tour) { tour = ''; return view(); }   // 다 둘러봤다 — 하던 화면으로
    if (i < 0) return { phase: 'end', scene, step: null, node: null, can, total: rows.length, fresh: m.fresh, key: `end:${scene.id}` };
    const v = shown(rows[i], { index: i + 1, total: rows.length, fresh: m.fresh, can });
    return { phase: 'step', scene, ...v, key: `step:${scene.id}:${v.step.id}` };
  }

  const current = () => {
    const scene = sceneNow();
    if (!scene) return null;
    enter(scene);
    const m = memoOf(scene);
    return { scene, m, rows: rowsOf(scene, scene.steps, m) };
  };
  /** 가려는 장면을 정한다. 모르는 장면이면 false. */
  function go(id) {
    const s = flows.find((x) => x.id === id);
    if (!s) return false;
    const round = s.mode === ANY && !s.when;
    if (round) memos.set(id, blank());
    tour = round ? id : '';
    goal = round ? '' : id;
    aside = null;
    note = null;
    return true;
  }
  const autoOf = ({ rows, m }) => { const i = rows.findIndex((r) => !r.done && !m.skip.has(r.step.id)); return i < 0 ? rows.length : i; };

  return {
    view,
    scene: () => sceneNow(),

    /** 다음 — 되짚어 보던 중이면 한 칸 앞으로, 지금 할 단계면 건너뛴다. */
    next() {
      if (aside || note) { aside = null; note = null; return; }
      if (goal) return;
      const c = current();
      if (!c) return;
      const auto = autoOf(c);
      const pinned = c.rows.findIndex((r) => r.step.id === c.m.pin);
      const i = pinned >= 0 ? pinned : auto;
      c.m.fresh = false;
      c.m.pin = '';
      if (i >= c.rows.length) return;
      if (i >= auto) c.m.skip.add(c.rows[i].step.id);
      else if (i + 1 < auto) c.m.pin = c.rows[i + 1].step.id;
    },

    /** 이전 — 앞 단계를 다시 보인다(끝낸 것도). 더 앞이 없으면 그대로다. */
    prev() {
      if (aside || note) { aside = null; note = null; return; }
      if (goal) return;
      const c = current();
      if (!c?.rows.length) return;
      const pinned = c.rows.findIndex((r) => r.step.id === c.m.pin);
      const i = pinned >= 0 ? pinned : autoOf(c);
      if (i > 0) c.m.pin = c.rows[i - 1].step.id;
      c.m.fresh = false;
    },

    /** 이 장면을 처음부터 — 건너뛴 것·붙든 것을 지운다. */
    again() {
      const scene = sceneNow();
      goal = '';
      aside = null;
      note = null;
      if (scene) memos.set(scene.id, blank());
    },

    /** 그 장면으로 가는 길을 보인다. */
    go,
    /** 가던 길·둘러보기를 그만둔다. */
    stay() { goal = ''; tour = ''; note = null; },
    going: () => goal,

    /** '할 수 있는 일' 하나를 골랐다 — 다른 장면이면 가는 길을, 이 화면의 자리면 그 자리를 가리킨다. */
    pick(item) {
      if (item.go) return go(item.go);
      goal = '';
      note = null;
      aside = { id: `can:${item.label}`, at: item.at, title: item.label, say: item.say || '', do: item.do || 'click', eg: item.eg, care: item.care };
      return true;
    },

    /**
     * 사람이 패널의 한 자리를 눌렀거나 그 칸에 들어갔다. 흐름의 자리면 그 단계로 옮기고, 그 앞의 "안 해도 되는" 단계는 지나친 것으로 친다.
     * 적는 칸이면 나올 때(release)까지 붙든다. 흐름에 없는 적는 칸은 그 칸의 이름·설명을 보인다.
     * @returns {boolean} 붙든 것이 생겼는가
     */
    touched(node) {
      look.mark(node);
      note = null;
      if (tour && !current().rows.some((r) => r.node?.contains(node))) tour = '';   // 둘러보다가 다른 곳을 만졌다 — 그 일이 먼저다
      const c = goal ? null : current();
      if (!c) return false;
      const { m, rows } = c;
      aside = null;
      m.fresh = false;
      m.pin = '';
      // 겹친 자리(상자와 그 안의 칸)면 가장 안쪽 것.
      const hit = rows.filter((r) => r.node && (r.node === node || r.node.contains(node)))
        .reduce((a, b) => (!a || a.node.contains(b.node) ? b : a), null);
      const field = isField(node);
      if (!hit) {
        const said = field ? describe(node) : null;
        if (said) aside = { id: `field:${said.title}`, at: () => node, ...said, do: node.tagName === 'SELECT' ? 'select' : 'type' };
        return !!said;
      }
      for (const r of rows) {
        if (r === hit) break;
        if (!r.done && (r.step.optional || r.step.do === 'look')) m.skip.add(r.step.id);
      }
      m.skip.delete(hit.step.id);
      if (field) m.pin = hit.step.id;
      else m.hit.add(hit.step.id);
      return field;
    },

    /** 적던 칸에서 나왔거나 다 적고 한참 멈췄다 — 붙든 것을 놓는다. */
    release() {
      const m = memos.get(standing);
      if (m) m.pin = '';
      aside = null;
    },

    /** 붙들고 있는 단계가 끝났는가 — 다 적었으면 멈춘 뒤 다음으로 넘긴다. 붙든 것이 없으면 false. */
    settled() {
      const c = goal || aside ? null : current();
      const row = c?.rows.find((r) => r.step.id === c.m.pin);
      return !!row?.done;
    },
  };
}
