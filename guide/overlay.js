// 가이드의 그림 겹 — 화면 위에 떠서 **가리키는 마우스**·고리·말풍선을 그린다. 무엇을 보일지는 engine.js 의 view 가, 언제 다시 그릴지는 index.js 가 정한다.
//
// - 겹(.gd-layer)은 body 끝의 고정 칸이고 누름을 받지 않는다(pointer-events: none). 누를 수 있는 것은 말풍선(.gd-bubble)뿐이라 패널은 그대로 쓸 수 있다.
// - 마우스는 시늉만 한다: 누르고·적고·끌어 놓는 모양을 이 겹 위에 그릴 뿐, 패널의 칸에는 값을 넣지도 누르지도 않는다.
// - 사람이 그 칸에 들어가 적는 동안은 마우스를 치운다(.typing).
// - "움직임 줄이기" 를 켠 PC 에서는 움직이지 않고 그 자리에 서 있다.

const CURSOR = '<path class="gd-arrow" d="M4 2.5 19.5 13l-7 1.2 4 7.3-3.3 1.8-4-7.4-5.2 4.8z"/>';
const ICON = {
  again: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5"/></svg>',
  ask: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a7.5 7.5 0 0 1-10.9 6.7L4 20l1.6-4.6A7.5 7.5 0 1 1 20 11.5Z"/><path d="M10.3 9.6a2.3 2.3 0 1 1 3.2 2.1c-.6.3-1 .7-1 1.4M12.5 15.4v.1"/></svg>',
  mini: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 12h12"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg>',
};

const EDGE = 10;   // 화면 끝에서 띄우는 폭
const GAP = 14;    // 자리와 말풍선 사이
const LOOPS = 3;   // 같은 시늉을 되풀이하는 수 — 그 뒤에는 그 자리에 서서 은은하게 흔들린다
const GHOST_MAX = 28;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

/**
 * 말풍선을 놓을 자리. 다음에 적을 칸은 대개 아래에 있으므로 **위**를 먼저 보고, 모자라면 아래, 둘 다 모자라면 화면 아래 끝에 붙인다.
 * @param {{left:number, top:number, width:number, height:number}|null} r 가리키는 자리. 없으면 아래 끝에
 * @param {{w:number, h:number}} b 말풍선 크기
 * @param {{w:number, h:number}} v 화면 크기(높이는 Help Chat 줄을 뺀 것)
 * @returns {{ side: 'above'|'below'|'dock', left: number, top: number, tail: number }} tail 은 꼬리의 가로 자리(말풍선 왼쪽 끝에서)
 */
export function placeBubble(r, b, v) {
  const dock = { side: 'dock', left: clamp((v.w - b.w) / 2, EDGE, v.w - b.w - EDGE), top: Math.max(EDGE, v.h - EDGE - b.h), tail: b.w / 2 };
  if (!r || r.top + r.height < 0 || r.top > v.h) return dock;
  const mid = r.left + r.width / 2;
  const left = clamp(mid - b.w / 2, EDGE, v.w - b.w - EDGE);
  const tail = clamp(mid - left, 18, b.w - 18);
  const above = r.top - GAP - b.h;
  if (above >= EDGE) return { side: 'above', left, top: above, tail };
  const below = r.top + r.height + GAP;
  if (below + b.h <= v.h - EDGE) return { side: 'below', left, top: below, tail };
  return dock;
}

/** 마우스가 짚을 점 — 글칸은 앞머리, 큰 칸은 위쪽, 나머지는 가운데. */
export function spotOf(r, kind) {
  const x = kind === 'type' ? r.left + Math.min(26, r.width / 2) : r.left + r.width / 2;
  const y = r.height > 140 ? r.top + 46 : r.top + r.height / 2;
  return { x, y };
}

/**
 * @param {{
 *   doc: Document,
 *   on: { next: Function, prev: Function, close: Function, ask: Function, again: Function, stay: Function, pick: (item: object) => void },
 *   look: ReturnType<import('./look.js').createLook>,
 *   wait?: (ms: number) => Promise<void>,
 *   still?: () => boolean,   움직임을 줄여야 하는가
 * }} opts
 */
export function createOverlay({ doc, look, on, wait, still }) {
  const win = doc.defaultView;
  const { visible } = look;
  const pause = wait || ((ms) => new Promise((r) => { win.setTimeout(r, ms); }));
  const calm = still || (() => !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  const make = (tag, cls, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (cls, label, icon, act) => {
    const b = make('button', cls);
    b.type = 'button';
    if (icon) {
      b.innerHTML = ICON[icon];
      b.title = label;
      b.setAttribute('aria-label', label);
    } else b.textContent = label;
    b.addEventListener('click', act);
    return b;
  };

  /* ------------------------------------------------------------ 뼈대 */

  const layer = make('div', 'gd-layer');
  layer.id = 'guideLayer';
  layer.hidden = true;
  const ring = make('div', 'gd-ring');
  const mini = make('div', 'gd-pick');     // 고르기 시늉에서 지금 짚은 선택지
  const trail = make('div', 'gd-trail');   // 끌기 시늉의 자국
  const ghost = make('div', 'gd-ghost');   // 적기·고르기 시늉의 글
  const file = make('div', 'gd-file');
  file.innerHTML = ICON.file;
  const wave = make('div', 'gd-wave');
  const cursor = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  cursor.setAttribute('viewBox', '0 0 24 26');
  cursor.setAttribute('class', 'gd-cursor');
  cursor.setAttribute('aria-hidden', 'true');
  cursor.innerHTML = CURSOR;
  for (const n of [ring, mini, trail, ghost, file, wave]) n.setAttribute('aria-hidden', 'true');

  const bubble = make('section', 'gd-bubble');
  bubble.setAttribute('role', 'region');
  bubble.setAttribute('aria-label', '가이드');
  const tail = make('i', 'gd-tail');
  tail.setAttribute('aria-hidden', 'true');
  const head = make('div', 'gd-head');
  const whereEl = make('span', 'gd-where');
  const countEl = make('span', 'gd-count');
  const tools = make('span', 'gd-tools');
  const foldBtn = button('gd-tool', '작게 보기', 'mini', () => fold(!bubble.classList.contains('mini')));
  tools.append(button('gd-tool', '처음부터 다시 보기', 'again', () => on.again()), button('gd-tool', '질문하기', 'ask', () => on.ask()), foldBtn, button('gd-tool', '가이드 끄기', 'close', () => on.close()));
  head.append(whereEl, countEl, tools);
  const body = make('div', 'gd-body');
  body.setAttribute('aria-live', 'polite');
  const canBox = make('div', 'gd-can');
  const nav = make('div', 'gd-nav');
  const farBtn = button('gd-far', '가리키는 곳으로', '', () => { bring(); });
  bubble.append(tail, head, body, canBox, farBtn, nav);
  layer.append(ring, trail, mini, ghost, wave, file, cursor, bubble);

  /* ------------------------------------------------------------ 상태 */

  let at = null;          // 지금 보이는 것 { view, node }
  let run = 0;            // 시늉의 차례표 — 바뀌면 앞의 시늉은 그 자리에서 그친다
  let tip = null;         // 마우스 끝의 자리 { x, y }
  let hold = null;        // 마우스가 붙어 있는 요소와 그 안의 자리 { node, dx, dy } — 스크롤하면 따라간다
  let moving = 0;         // 옮기는 중인 시늉의 수 — 멈춰 있을 때 스크롤하면 늦지 않게 곧바로 붙는다
  let shift = { x: 0, y: 0 };   // 사람이 말풍선을 끌어 옮긴 만큼 — 다음 단계로 가면 제자리로
  let written = '';       // 말풍선에 적어 둔 것 — 같으면 다시 그리지 않는다(누르는 중의 단추가 갈리지 않게 · 읽어 주는 글이 되풀이되지 않게)

  const helpbar = () => parseFloat(win.getComputedStyle(doc.documentElement).getPropertyValue('--helpbar-h')) || 0;
  /** 맨 아래에 붙은 Help Chat 줄 안의 것인가 — 그 줄은 스크롤하지 않고 늘 보인다. */
  const below = (node) => !!node?.closest('#helpbar');
  /** 쓸 수 있는 화면 — 맨 아래 줄에 가리는 만큼 뺀다. 가리키는 것이 그 줄 안이면 다 쓴다. */
  const screen = (node = null) => ({ w: doc.documentElement.clientWidth || win.innerWidth, h: win.innerHeight - (below(node) ? 0 : helpbar()) });
  const boxOf = (node) => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; };

  /** 고리를 두를 칸 — 이름표가 바로 위·옆에 붙은 입력칸이면 이름표까지 함께(말풍선이 이름표를 가리지 않게). */
  function frameOf(node) {
    const r = boxOf(node);
    const label = [...(node.labels || [])].find(visible);
    if (!label) return r;
    const l = boxOf(label);
    const left = Math.min(r.left, l.left);
    const top = Math.min(r.top, l.top);
    const width = Math.max(r.left + r.width, l.left + l.width) - left;
    const height = Math.max(r.top + r.height, l.top + l.height) - top;
    return height <= r.height + 48 ? { left, top, width, height } : r;
  }

  const put = (n, x, y) => { n.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`; };
  function fit(n, r, pad = 0) {
    put(n, r.left - pad, r.top - pad);
    n.style.width = `${Math.round(r.width + pad * 2)}px`;
    n.style.height = `${Math.round(r.height + pad * 2)}px`;
  }

  /* ------------------------------------------------------------ 마우스 */

  function aim(x, y) {
    tip = { x, y };
    put(cursor, x, y);
  }
  /** 마우스를 옮긴다 — 먼 곳일수록 조금 오래. 옮긴 뒤에는 그 요소에 붙어 스크롤을 따라간다. */
  async function glide(x, y, node = null) {
    const far = tip ? Math.hypot(x - tip.x, y - tip.y) : 0;
    const ms = calm() ? 0 : Math.round(clamp(far * 1.7, 240, 900));
    cursor.style.transitionDuration = `${ms}ms`;
    file.style.transitionDuration = `${ms}ms`;
    const r = node && boxOf(node);
    hold = node ? { node, dx: x - r.left, dy: y - r.top } : null;
    aim(x, y);
    moving++;
    await pause(ms + 60);
    moving--;
  }
  async function press() {
    put(wave, tip.x, tip.y);
    wave.classList.remove('go');
    void wave.offsetWidth;   // 같은 물결을 다시 처음부터
    wave.classList.add('go');
    cursor.classList.add('down');
    await pause(180);
    cursor.classList.remove('down');
  }
  function sweep() {
    for (const n of [ghost, mini, trail, file]) n.classList.remove('on');
    wave.classList.remove('go');
    ghost.textContent = '';
  }

  const center = (node) => { const r = boxOf(node); return [r.left + r.width / 2, r.top + r.height / 2, node]; };

  /** 짚고 누르는 시늉. */
  async function tap(step, node, live) {
    const s = spotOf(boxOf(node), 'click');
    await glide(s.x, s.y, node);
    if (live()) await press();
  }

  /** 시늉 하나 — live 가 거짓이 되면(다른 단계로 넘어감) 바로 그친다. */
  const ACT = {
    click: tap,
    async choose(step, node, live) {
      const all = [...node.querySelectorAll(step.among || 'button, label, [role="tab"], [role="radio"], summary')].filter((n) => visible(n) && !n.disabled);
      if (!all.length) return tap(step, node, live);
      const best = step.best ? all.find((n) => n.matches(step.best)) : null;
      const tour = all.filter((n) => n !== best).slice(0, best ? 2 : 3);
      if (best) tour.push(best);
      for (const n of tour) {
        await glide(...center(n));
        if (!live()) return undefined;
        fit(mini, boxOf(n), 2);
        mini.classList.add('on');
        await pause(420);
        if (!live()) return undefined;
      }
      return press();
    },
    async type(step, node, live) {
      const r = boxOf(node);
      const s = spotOf(r, 'type');
      await glide(s.x, s.y, node);
      if (!live()) return;
      await press();
      // 이미 적힌 칸 위에는 예시를 겹쳐 쓰지 않는다 — 사람이 적은 글이 가려진다.
      if (!live() || !step.eg || String(node.value ?? '').trim()) return;
      const now = boxOf(node);
      fit(ghost, { ...now, height: Math.min(now.height, 44) }, -2);
      ghost.classList.remove('drop');
      ghost.classList.add('on');
      for (const ch of [...step.eg].slice(0, GHOST_MAX)) {
        ghost.textContent += ch;
        await pause(55);
        if (!live()) return;
      }
      if ([...step.eg].length > GHOST_MAX) ghost.textContent += '…';
      await pause(1100);
    },
    async select(step, node, live) {
      const s = spotOf(boxOf(node), 'click');
      await glide(s.x, s.y, node);
      if (!live()) return;
      await press();
      if (!live() || !step.eg) return;
      const r = boxOf(node);
      put(ghost, r.left, r.top + r.height + 3);
      ghost.style.width = `${Math.round(Math.max(r.width, 90))}px`;
      ghost.style.height = '';
      ghost.textContent = step.eg;
      ghost.classList.add('on', 'drop');
      await glide(r.left + Math.min(40, r.width / 2), r.top + r.height + 18);
      if (live()) await pause(900);
    },
    async drop(step, node, live) {
      const r = boxOf(node);
      const s = { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 60) };
      // 바깥(아래 왼쪽)에서 파일을 물고 온다.
      const v = screen();
      cursor.style.transitionDuration = '0ms';
      file.style.transitionDuration = '0ms';
      hold = null;
      aim(clamp(r.left - 30, 16, v.w - 40), clamp(r.top + r.height + 90, 40, v.h - 20));
      put(file, tip.x + 6, tip.y + 8);
      file.classList.add('on');
      await pause(260);
      if (!live()) return;
      put(file, s.x + 6, s.y + 8);
      const moving = glide(s.x, s.y, node);
      put(file, s.x + 6, s.y + 8);
      await moving;
      if (!live()) return;
      file.classList.remove('on');
      await press();
    },
    async drag(step, node, live) {
      const end = look.first(typeof step.to === 'function' ? step.to(look, node) : step.to);
      await glide(...center(node));
      if (!live()) return;
      cursor.classList.add('down');
      const a = boxOf(node);
      fit(trail, a);
      trail.classList.add('on');
      await pause(220);
      if (live() && end) {
        const b = boxOf(end);
        fit(trail, { left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), width: Math.max(a.left + a.width, b.left + b.width) - Math.min(a.left, b.left), height: Math.max(a.top + a.height, b.top + b.height) - Math.min(a.top, b.top) });
        await glide(...center(end));
      }
      cursor.classList.remove('down');
      if (live()) await press();
    },
    async look(step, node, live) {
      const r = boxOf(node);
      const s = spotOf(r, 'look');
      const wide = Math.min(r.width / 4, 60);
      for (const [dx, dy] of [[-wide, 0], [wide, 0], [0, 0]]) {
        await glide(s.x + dx, s.y + dy, node);
        if (!live()) return;
        await pause(200);
      }
    },
  };

  async function play() {
    const my = ++run;
    const { view, node } = at;
    const live = () => my === run && node.isConnected;
    sweep();
    cursor.classList.remove('down', 'idle');
    if (!tip) aim(screen().w - 60, 30);
    if (calm()) {
      const s = spotOf(boxOf(node), view.step.do);
      hold = null;
      await glide(s.x, s.y, node);
      return;
    }
    const act = ACT[view.step.do] || tap;
    for (let i = 0; i < LOOPS; i++) {
      await act(view.step, node, live);
      if (!live()) return;
      await pause(i ? 2600 : 1500);
      if (!live()) return;
      sweep();
    }
    cursor.classList.add('idle');
  }

  /* ------------------------------------------------------------ 말풍선 */

  function fold(on) {
    bubble.classList.toggle('mini', on);
    foldBtn.title = on ? '펴서 보기' : '작게 보기';
    foldBtn.setAttribute('aria-label', foldBtn.title);
    foldBtn.setAttribute('aria-expanded', String(!on));
    place();
  }

  function write(view) {
    const { phase, scene, step, can = [], fresh } = view;
    const sig = JSON.stringify([view.key, !!view.done, !!fresh, view.index, view.total, can.map((c) => c.label)]);
    if (sig === written) return;
    written = sig;
    whereEl.textContent = phase === 'goal' ? `가는 길 · ${scene.title}` : scene.title;
    countEl.textContent = phase === 'step' ? `${view.index}/${view.total}` : '';
    body.replaceChildren();
    if (phase === 'end') {
      body.append(make('strong', 'gd-title', view.total ? '이 화면에서 할 일을 다 봤습니다' : scene.title));
      if (!view.total && scene.about) body.append(make('p', 'gd-text', scene.about));
    } else {
      if (fresh && scene.about) body.append(make('p', 'gd-about', scene.about));
      const title = make('strong', 'gd-title', step.title);
      if (view.done) title.classList.add('done');
      if (step.optional) title.append(make('span', 'gd-opt', '선택'));
      body.append(title);
      if (step.say) body.append(make('p', 'gd-text', step.say));
      if (step.eg) {
        const eg = make('p', 'gd-eg');
        eg.append(make('b', '', '예'), doc.createTextNode(` ${step.eg}`));
        body.append(eg);
      }
      if (step.care) body.append(make('p', 'gd-care', step.care));
    }
    // 할 수 있는 일 — 그 화면에 막 왔을 때와 다 봤을 때만. 단계를 밟는 동안은 말풍선을 작게 둔다.
    canBox.replaceChildren();
    if (can.length && (fresh || phase === 'end')) {
      canBox.append(make('b', '', '할 수 있는 일'));
      for (const item of can) canBox.append(button('gd-chip', item.label, '', () => on.pick(item)));
    }
    nav.replaceChildren();
    if (phase === 'goal') nav.append(button('gd-back', '그만', '', () => on.stay()));
    else if (phase === 'aside' || phase === 'note') nav.append(button('gd-next', '안내 이어 보기', '', () => on.next()));
    else if (phase === 'end') { if (view.total) nav.append(button('gd-back', '이전', '', () => on.prev()), button('gd-next', '처음부터', '', () => on.again())); }
    else {
      const back = button('gd-back', '이전', '', () => on.prev());
      back.disabled = view.index <= 1;
      nav.append(back, button('gd-next', view.done || step.optional || step.do === 'look' ? '다음' : '건너뛰기', '', () => on.next()));
    }
  }

  // 말풍선이 볼 것을 가리면 머리를 잡고 끌어 옮긴다.
  head.addEventListener('pointerdown', (e) => {
    if (e.button || e.target.closest('button')) return;
    const from = { x: e.clientX - shift.x, y: e.clientY - shift.y };
    const move = (m) => { shift = { x: m.clientX - from.x, y: m.clientY - from.y }; place(); };
    const end = () => {
      bubble.classList.remove('held');
      head.removeEventListener('pointermove', move);
      head.removeEventListener('pointerup', end);
      head.removeEventListener('pointercancel', end);
    };
    bubble.classList.add('held');
    head.setPointerCapture?.(e.pointerId);
    head.addEventListener('pointermove', move);
    head.addEventListener('pointerup', end);
    head.addEventListener('pointercancel', end);
  });

  /** 고리·말풍선·마우스를 지금 자리에 맞춘다 — 스크롤·크기 바뀜·다시 그림 뒤에 부른다. */
  function place() {
    if (!at || layer.hidden) return;
    const { node } = at;
    const v = screen(node);
    const r = node ? frameOf(node) : null;
    const off = !!r && !below(node) && (r.top + r.height < 24 || r.top > v.h - 24);
    ring.hidden = !r || off;
    cursor.classList.toggle('gone', !r || off);
    farBtn.hidden = !off;
    if (off) farBtn.dataset.way = r.top < 0 ? 'up' : 'down';
    if (r && !off) fit(ring, r, 4);
    if (hold?.node.isConnected) {
      const h = boxOf(hold.node);
      if (!moving) cursor.style.transitionDuration = '0ms';
      aim(h.left + hold.dx, h.top + hold.dy);
    }
    const p = placeBubble(off ? null : r, { w: bubble.offsetWidth, h: bubble.offsetHeight }, v);
    const held = shift.x || shift.y;
    bubble.dataset.side = held ? 'dock' : p.side;
    if (held) put(bubble, clamp(p.left + shift.x, 0, v.w - bubble.offsetWidth), clamp(p.top + shift.y, 0, v.h - bubble.offsetHeight));
    else put(bubble, p.left, p.top);
    tail.style.left = `${Math.round(p.tail)}px`;
    // 사람이 그 칸에서 적고 있으면 마우스를 치운다.
    layer.classList.toggle('typing', !!node && node.contains(doc.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(doc.activeElement?.tagName || ''));
  }

  /** 가리키는 자리가 화면 밖이면 데려온다. */
  function bring() {
    const node = at?.node;
    if (!node || below(node)) return;
    const r = boxOf(node);
    const v = screen();
    if (r.top >= 60 && r.top + Math.min(r.height, 120) <= v.h - 20) return;
    node.scrollIntoView?.({ block: r.height > v.h * 0.6 ? 'start' : 'center', inline: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  }

  return {
    el: layer,
    /**
     * @param {object} view engine.js 의 view
     * @param {{ scroll?: boolean, fresh?: boolean }} [opts] scroll — 자리가 화면 밖이면 데려온다(사람이 한 일 뒤에만)
     */
    show(view, { scroll = false } = {}) {
      if (!layer.isConnected) doc.body.append(layer);
      layer.hidden = false;
      const same = at && at.view.key === view.key && at.node === view.node;
      if (at && at.view.key !== view.key) shift = { x: 0, y: 0 };
      at = { view, node: view.node || null };
      write(view);
      if (scroll) bring();
      place();
      if (same) return;
      if (at.node) play();
      else { run++; sweep(); hold = null; }
    },
    place,
    /** 마우스가 이 자리에서 떠난다 — 사람이 방금 누른 곳. */
    from(x, y) {
      run++;
      sweep();
      cursor.style.transitionDuration = '0ms';
      hold = null;
      aim(x, y);
      at = at && { ...at, view: { ...at.view, key: '' } };   // 다음 show 가 새 시늉을 시작하게
    },
    /** 잠깐 치운다(질문 창·캡처 막이 떠 있는 동안). */
    hide() {
      run++;
      sweep();
      layer.hidden = true;
      at = null;
    },
    fold,
    destroy() {
      run++;
      layer.remove();
      at = null;
      tip = null;
      written = '';
    },
  };
}
