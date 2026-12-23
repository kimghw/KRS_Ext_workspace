// 질문 창 — 머리의 물음 단추(#guideAsk)나 말풍선의 물음 단추로 뜨는 작은 창. 패널 위에 떠 있고, 떠 있는 동안에도 아래 패널을 쓸 수 있다(가두지 않는다).
//
// 물으면 적어 둔 안내에서 가까운 화면을 바로 단추로 보이고, 이어서 Claude 의 답이 온다(catalog.js createAnswerer). 답이 어느 화면의 일이면
// '화면에서 보여주기' 로 가이드가 그 화면까지 데려간다.
// 주고받은 글은 패널을 닫으면 사라진다(활동 로그에는 질문 한 줄만 남는다). 글은 모두 textContent 로 넣는다.

import { placeOf, search, suggest } from './catalog.js';

const CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const SEND = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-5-5 5 5-5 5"/></svg>';
const VIA = { cli: '', api: '', local: '안내에서 찾음', none: '' };
const NEAR = 0.3;   // 답을 기다리는 동안 '관련 화면' 으로 보일 만한 점수
const MAYBE = 0.1;  // 답을 못 찾았거나 Claude 없이 답했을 때 "혹시 이 화면" 으로 보일 만한 점수

/**
 * @param {{
 *   doc: Document, flows: object[], anchor: HTMLElement|null,
 *   answer: (q: string, ctx: object) => Promise<{ text: string, scene: object|null, via: string, costUsd?: number, fails: string[] }>,
 *   context: () => { mode: string, sceneId: string, title: string, step: string },
 *   onShow: (sceneId: string) => void,   화면에서 보여주기
 *   onToggle?: (open: boolean) => void,
 *   log?: (ok: boolean, text: string, data?: object) => void,
 * }} deps
 */
export function createAsk({ doc, flows, anchor, answer, context, onShow, onToggle = () => {}, log = () => {} }) {
  const win = doc.defaultView;
  const make = (tag, cls, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const press = (cls, text, act) => {
    const b = make('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', act);
    return b;
  };

  let box = null;
  let where;
  let list;
  let tips;
  let input;
  let send;
  let busy = false;
  let back = null;           // 닫을 때 초점을 돌려줄 곳
  const history = [];        // { q, a } — 이어 묻는 말을 알아듣게 앞의 둘을 함께 보낸다

  const isOpen = () => !!box && !box.hidden;

  function build() {
    box = make('section', 'gd-ask');
    box.id = 'guideAskBox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', '질문하기');
    box.hidden = true;
    const head = make('div', 'gd-ask-head');
    where = make('span', 'gd-ask-where');
    const close = press('gd-tool', '', () => hide());
    close.innerHTML = CLOSE;
    close.title = '닫기';
    close.setAttribute('aria-label', '질문 창 닫기');
    head.append(make('strong', '', '무엇이 궁금하세요?'), where, close);
    list = make('div', 'gd-ask-list');
    list.setAttribute('aria-live', 'polite');
    tips = make('div', 'gd-ask-tips');
    const form = make('form', 'gd-ask-form');
    input = make('input');
    input.type = 'text';
    input.autocomplete = 'off';
    input.maxLength = 300;
    input.placeholder = '예) 자문료는 어디서 정하나요?';
    input.title = '질문과 바로 앞의 문답, 지금 보는 화면의 이름을 Claude에 보냅니다. 패널의 칸에 적은 내용은 보내지 않습니다.';
    input.setAttribute('aria-label', '질문');
    send = make('button', 'primary');
    send.type = 'submit';
    send.innerHTML = SEND;
    send.title = '묻기';
    send.setAttribute('aria-label', '묻기');
    form.append(input, send);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      put(input.value);
    });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.stopPropagation();
      hide();
    });
    // 패널은 붙여넣기를 문서 전체에서 받아 읽을 문서로 넣는다(공문·근태·R&D) — 이 창에 붙인 것까지 가져가지 않게 여기서 멈춘다.
    box.addEventListener('paste', (e) => e.stopPropagation());
    box.append(head, list, tips, form);
    doc.body.append(box);
  }

  /** 머리의 단추 바로 아래. 스크롤해서 머리가 밖으로 나갔으면 화면 위 끝. */
  function place() {
    const r = anchor?.getBoundingClientRect();
    const top = r && r.bottom > 0 && r.bottom < win.innerHeight * 0.5 ? r.bottom + 8 : 10;
    box.style.top = `${Math.round(top)}px`;
    box.style.maxHeight = `calc(100vh - ${Math.round(top)}px - var(--helpbar-h, 0px) - 10px)`;
  }

  function paintTips() {
    const c = context();
    where.textContent = c.title || '';
    tips.replaceChildren(...suggest(flows, { ...c, asked: history.map((x) => x.q) }).map((q) => press('gd-chip', q, () => put(q))));
  }

  const showButton = (scene, text, cls) => press(cls, text, () => { hide({ focus: false }); onShow(scene.id); });

  async function put(text) {
    const q = String(text || '').trim();
    if (!q || busy) return;
    busy = true;
    input.value = '';
    send.disabled = true;
    const c = context();
    const row = make('div', 'gd-qa');
    row.append(make('p', 'gd-q', q));
    const reply = make('div', 'gd-a');
    const wait = make('p', 'gd-wait', '찾는 중');
    reply.append(wait);
    const found = search(flows, q, { mode: c.mode });
    /** 가까운 화면 셋을 단추로 — 없으면 아무것도 붙이지 않는다. */
    const links = (floor, except = null) => {
      const near = found.filter((r) => r.score >= floor && r.scene !== except).slice(0, 3);
      if (!near.length) return;
      const chips = make('div', 'gd-near');
      chips.append(...near.map((r) => showButton(r.scene, `${placeOf(r.scene.mode)} › ${r.scene.title}`, 'gd-chip')));
      reply.append(chips);
    };
    links(NEAR);
    row.append(reply);
    list.append(row);
    tips.replaceChildren();
    list.scrollTop = list.scrollHeight;
    let r;
    try {
      r = await answer(q, { ...c, history });
    } catch (err) {
      r = { text: '', scene: null, via: 'none', fails: [String(err?.message || err)] };
    }
    busy = false;
    send.disabled = false;
    reply.replaceChildren();
    const said = r.text || '맞는 안내를 찾지 못했습니다. 화면 이름이나 하려는 일을 넣어 다시 물어 주세요.';
    for (const line of said.split(/\n+/).map((s) => s.trim()).filter(Boolean)) reply.append(make('p', '', line));
    const foot = make('div', 'gd-a-foot');
    if (r.scene) foot.append(showButton(r.scene, '화면에서 보여주기', 'primary'));
    if (VIA[r.via]) foot.append(make('small', '', VIA[r.via]));
    if (foot.childNodes.length) reply.append(foot);
    if (r.via === 'local' || r.via === 'none') links(MAYBE, r.scene);
    if (r.text) history.push({ q, a: r.text });
    log(!!r.text, `가이드 질문: ${q}`, { via: r.via, scene: r.scene?.id || null, ...(r.costUsd ? { costUsd: r.costUsd } : {}), ...(r.fails?.length ? { fails: r.fails } : {}) });
    paintTips();
    row.scrollIntoView?.({ block: 'nearest' });
  }

  function open() {
    if (!box) build();
    if (!isOpen()) back = doc.activeElement;
    box.hidden = false;
    place();
    paintTips();
    anchor?.setAttribute('aria-expanded', 'true');
    onToggle(true);
    input.focus({ preventScroll: true });
  }
  function hide({ focus = true } = {}) {
    if (!isOpen()) return;
    box.hidden = true;
    anchor?.setAttribute('aria-expanded', 'false');
    onToggle(false);
    if (focus) (back?.isConnected ? back : anchor)?.focus?.({ preventScroll: true });
    back = null;
  }

  return { open, hide, isOpen, toggle: () => (isOpen() ? hide() : open()), put, get el() { return box; } };
}
