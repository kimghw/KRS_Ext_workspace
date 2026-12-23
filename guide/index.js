// 가이드 — 패널 머리의 두 단추(가이드 켜고 끄기 #guideToggle · 질문하기 #guideAsk)와, 켜져 있는 동안 화면을 따라가는 일을 잇는다.
//
//   사람이 누름·적음 ─▶ engine.touched ─┐
//   패널이 다시 그려짐(MutationObserver) ─┴▶ tick: engine.view() ─▶ overlay.show(마우스·고리·말풍선)
//   물음 단추 ─▶ ask(질문 창) ─▶ '화면에서 보여주기' ─▶ engine.go(그 화면까지 가는 길)
//
// - **가리키기만 한다.** 패널의 단추를 누르거나 칸에 값을 넣는 줄은 없다(넣지도 않는다) — 결재·예약·메일 송부는 늘 사람이 누른 것이어야 한다.
// - 꺼져 있으면 머리의 두 단추 말고는 아무것도 듣지 않는다.
// - 어떤 까닭으로든 여기서 나는 오류는 패널을 멈추지 않는다 — 알리고 스스로 꺼진다.
// - import·생성·wire 시점에 chrome·fetch·저장소를 만지지 않는다(test/wiring.test.mjs 가 jsdom 에서 sidepanel.js 를 통째로 가져온다).

import { createLook, isField } from './look.js';
import { createEngine } from './engine.js';
import { createOverlay } from './overlay.js';
import { createAsk } from './ask.js';
import { createAnswerer } from './catalog.js';
import { FLOWS } from './flows/index.js';
import { askClaude } from '../src/llm.js';

/** storage 키 — 가이드를 켜 두었는가. 켜 둔 채 패널을 닫았으면 다음에 열 때도 켜져 있다. */
export const GUIDE_KEY = 'guideOn';

const IDLE_MS = 2000;     // 다 적은 칸에서 이만큼 멈추면 다음을 가리킨다
const FOLLOW_MS = 2500;   // 사람이 한 일 뒤 이만큼은 가리키는 자리를 화면 안으로 데려온다. 저절로 다시 그려진 것으로는 화면을 움직이지 않는다
const PAUSE = '.pcap';    // 패널 캡처의 막이 씌워진 동안은 비킨다
const LOOK_MS = 900;      // 사람이 마우스를 움직이는 동안 이만큼마다 다시 본다
/** 바뀌면 다시 볼 속성 — 흐름의 조건이 보는 것들. */
const SEEN = ['hidden', 'class', 'open', 'disabled', 'aria-expanded', 'aria-selected', 'aria-pressed', 'aria-checked', 'aria-busy', 'data-state', 'data-mode'];

/**
 * @param {{
 *   where: () => { mode: string, settings: boolean },
 *   ai: () => { apiKey?: string, cli?: boolean },
 *   log?: (kind: string, ok: boolean, text: string, data?: object) => void,
 *   save?: (on: boolean) => void,
 *   doc?: Document, root?: string, flows?: object[], ask?: Function, overlay?: object, strict?: boolean,
 * }} deps
 */
export function createGuide({ where, ai, log = () => {}, save = () => {}, doc = document, root = '.app, #helpbar', flows = FLOWS, ask = askClaude, overlay: overlayOpts = {}, strict = false }) {
  const win = doc.defaultView;
  const toggleBtn = doc.getElementById('guideToggle');
  const askBtn = doc.getElementById('guideAsk');
  const look = createLook(doc);
  const engine = createEngine({ flows, look, where, strict });

  let overlay = null;
  let off = [];          // 켜져 있는 동안 걸어 둔 것을 떼는 일들
  let on = false;
  let acted = 0;         // 사람이 마지막으로 무엇을 한 때
  let idle = 0;
  let due = 0;

  const mine = (n) => !!n?.closest?.('#guideLayer, #guideAskBox, #guideToggle, #guideAsk');
  const inPanel = (n) => !!n?.closest?.(root);

  function context() {
    const w = where();
    const v = on ? engine.view() : null;
    const scene = v?.scene || engine.scene();
    return { mode: w.settings ? 'settings' : w.mode, sceneId: scene?.id || '', title: scene?.title || '', step: v?.phase === 'step' ? v.step.title : '' };
  }

  const asking = createAsk({
    doc,
    flows,
    anchor: askBtn,
    answer: createAnswerer({ flows, ai, ask }),
    context,
    onShow: (id) => {
      engine.go(id);
      act();
      if (on) tick(true);
      else start({ remember: false });
    },
    onToggle: () => soon(0),
    log: (ok, text, data) => log('guide', ok, text, data),
  });

  /* ------------------------------------------------------------ 그리기 */

  const act = () => { acted = Date.now(); };

  /** 사람이 다른 칸에 적고 있는가 — 그동안은 화면을 움직이지 않는다. */
  const busyElsewhere = (node) => {
    const a = doc.activeElement;
    return !!a && isField(a) && inPanel(a) && !node?.contains(a);
  };

  function tick(force = false) {
    if (!on) return;
    win.clearTimeout(due);
    due = 0;
    try {
      if (asking.isOpen() || doc.hidden || doc.querySelector(PAUSE)) { overlay.hide(); return; }
      const v = engine.view();
      if (v.phase === 'none') { overlay.hide(); return; }
      overlay.show(v, { scroll: force || (Date.now() - acted < FOLLOW_MS && !busyElsewhere(v.node)) });
    } catch (err) {
      if (strict) throw err;
      console.warn('[가이드] 화면을 따라가지 못해 껐습니다', err);
      log('guide', false, `가이드가 멈춤: ${err?.message || err}`);
      stop({ remember: false });
    }
  }
  /** 조금 뒤에 한 번 — 몰려오는 변화를 한 번으로 모은다. 이미 잡아 둔 것이 있으면 그것으로. */
  function soon(ms = 90) {
    if (!on || due) return;
    due = win.setTimeout(() => { due = 0; tick(); }, ms);
  }

  /* ------------------------------------------------------------ 사람이 한 일 */

  function rest() {
    win.clearTimeout(idle);
    idle = win.setTimeout(() => {
      if (!on || !engine.settled()) return;
      engine.release();
      tick();
    }, IDLE_MS);
  }

  function onClick(e) {
    if (mine(e.target) || !inPanel(e.target)) return;
    act();
    // 마우스가 방금 누른 곳에서 떠나 다음 자리로 간다(키보드로 누른 것은 자리가 0,0 이다).
    if (e.clientX || e.clientY) overlay.from(e.clientX, e.clientY);
    engine.touched(e.target);
    // 누른 뒤의 화면은 곧(다시 그림)·조금 뒤(조회)에 바뀐다. 그 뒤의 것은 MutationObserver 가 알린다.
    win.setTimeout(() => tick(), 130);
    win.setTimeout(() => tick(), 600);
  }
  function onFocusIn(e) {
    if (mine(e.target) || !inPanel(e.target) || !isField(e.target)) return;
    act();
    engine.touched(e.target);
    soon(60);
    rest();
  }
  function onFocusOut(e) {
    // 말풍선의 단추를 누르러 나간 것이면 붙든 단계를 놓지 않는다 — '다음' 이 그 단계의 다음이어야 한다.
    if (!inPanel(e.target) || !isField(e.target) || mine(e.relatedTarget)) return;
    act();
    win.clearTimeout(idle);
    engine.release();
    soon(160);
  }
  function onInput(e) {
    if (mine(e.target) || !inPanel(e.target)) return;
    act();
    soon(200);
    rest();
  }
  /** 칸의 값만 저절로 채워지면(받아 온 이름·읽은 문서) 화면의 변화로는 알 수 없다 — 마우스가 움직일 때 가끔 다시 본다. */
  let seenAt = 0;
  function onMove() {
    const t = Date.now();
    if (t - seenAt < LOOK_MS) return;
    seenAt = t;
    soon();
  }
  function onChange(e) {
    if (mine(e.target) || !inPanel(e.target)) return;
    act();
    if (e.target.tagName === 'SELECT') engine.release();   // 골랐으면 끝난 것이다
    soon(160);
  }

  /* ------------------------------------------------------------ 켜고 끄기 */

  const listen = (target, type, fn, opts) => {
    target.addEventListener(type, fn, opts);
    off.push(() => target.removeEventListener(type, fn, opts));
  };

  function paint() {
    toggleBtn?.setAttribute('aria-pressed', String(on));
  }

  function start({ remember = true } = {}) {
    if (on) return;
    on = true;
    paint();
    if (remember) save(true);
    const step = (fn) => () => { fn(); act(); tick(true); };
    overlay = createOverlay({
      doc,
      look,
      on: {
        next: step(engine.next), prev: step(engine.prev), again: step(engine.again), stay: step(engine.stay),
        pick: (item) => step(() => engine.pick(item))(),
        ask: () => asking.open(),
        close: () => stop(),
      },
      ...overlayOpts,
    });
    // 처음에는 가이드 단추에서 나온다.
    const r = toggleBtn?.getBoundingClientRect();
    if (r) overlay.from(r.left + r.width / 2, r.top + r.height / 2);
    listen(doc, 'click', onClick, true);
    listen(doc, 'focusin', onFocusIn, true);
    listen(doc, 'focusout', onFocusOut, true);
    listen(doc, 'input', onInput, true);
    listen(doc, 'change', onChange, true);
    listen(doc, 'toggle', () => soon(60), true);
    listen(doc, 'pointermove', onMove, { capture: true, passive: true });
    listen(doc, 'visibilitychange', () => soon(0));
    let frame = 0;
    const follow = () => { if (!frame) frame = win.requestAnimationFrame(() => { frame = 0; overlay?.place(); }); };
    listen(doc, 'scroll', follow, { capture: true, passive: true });
    listen(win, 'resize', follow);
    const watch = new win.MutationObserver(() => soon());
    for (const part of doc.querySelectorAll(root)) watch.observe(part, { childList: true, subtree: true, attributes: true, attributeFilter: SEEN });
    // 캡처 막은 패널 밖(body 끝)에 붙는다.
    const veil = new win.MutationObserver(() => soon(0));
    veil.observe(doc.body, { childList: true });
    off.push(() => watch.disconnect(), () => veil.disconnect(), () => { if (frame) win.cancelAnimationFrame(frame); });
    act();
    tick(true);
  }

  function stop({ remember = true } = {}) {
    if (!on) return;
    on = false;
    paint();
    if (remember) save(false);
    win.clearTimeout(due);
    win.clearTimeout(idle);
    due = 0;
    for (const fn of off) fn();
    off = [];
    engine.stay();
    engine.again();
    look.mark(null);
    overlay?.destroy();
    overlay = null;
  }

  return {
    /** 머리의 두 단추를 잇는다. saved 는 저장소의 guideOn — 켜 둔 채 닫았으면 바로 켠다. */
    wire(saved = false) {
      toggleBtn?.addEventListener('click', () => (on ? stop() : start()));
      askBtn?.addEventListener('click', () => asking.toggle());
      paint();
      if (saved === true) start({ remember: false });
    },
    start,
    stop,
    isOn: () => on,
    ask: asking,
    engine,
    tick,
  };
}
