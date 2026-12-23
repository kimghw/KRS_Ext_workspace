// 화면 읽기 — 가이드 흐름(flows/*.js)의 조건(when·done)과 가리킬 자리(at)가 쓰는 눈.
//
// **읽기만 한다** — 값을 바꾸거나 누르거나 초점을 옮기지 않는다. 가이드는 가리키기만 하고 누르는 것은 사람이다.
//
// 자리(at)는 셋 가운데 하나다: selector 글 · 그 배열(앞의 것부터) · 함수(look → 요소). 여럿이 맞으면 **보이는** 첫 것을 쓴다 —
// 패널은 탭을 지우지 않고 숨겨 두고(hidden · .hidden) 같은 꼴의 단추를 카드마다 두므로, 문서에서 먼저 나온 것이 보이는 것이 아니다.

const HIDDEN = '[hidden], .hidden';

/** 닫힌 <details> 안에 있으면 그 details(가장 안쪽). 요약 줄은 닫혀 있어도 보이므로 안에 있는 것으로 치지 않는다. */
function shutIn(node) {
  for (let box = node.parentElement?.closest('details:not([open])'); box; box = box.parentElement?.closest('details:not([open])')) {
    if (!box.querySelector(':scope > summary')?.contains(node)) return box;
  }
  return null;
}

/**
 * @param {Document} doc
 * @param {{ boxed?: (node: Element) => boolean }} [opts] boxed — 그 요소에 자리(상자)가 있는가. 기본은 브라우저의 checkVisibility 이고,
 *   그것이 없는 곳(jsdom)에서는 hidden·.hidden·닫힌 details 만 본다.
 */
export function createLook(doc, { boxed } = {}) {
  const hasBox = boxed || ((n) => (typeof n.checkVisibility === 'function' ? n.checkVisibility() : true));

  /** 화면에 보이는가. 스크롤로 밖에 나간 것은 보이는 것이다(가리킬 때 데려온다). */
  const visible = (n) => !!n?.isConnected && !n.closest(HIDDEN) && !shutIn(n) && hasBox(n);

  /** 자리에 맞는 요소 전부(숨은 것까지) — 문서 차례. */
  function nodes(at) {
    if (!at) return [];
    if (typeof at === 'string') return [...doc.querySelectorAll(at)];
    if (Array.isArray(at)) return at.flatMap(nodes);
    if (typeof at === 'function') return nodes(at(look));
    return at.nodeType === 1 ? [at] : [];
  }
  /** 보이는 첫 요소. 없으면 null. */
  const first = (at) => nodes(at).find(visible) || null;

  /**
   * 자리가 접힌 칸 안에 있을 때 **지금 누르면 열리는 것** — 닫힌 details 의 요약 줄, 또는 숨은 칸을 여는 단추·탭(aria-controls).
   * 겹겹이 접혀 있으면 바깥 것부터다. 열 길이 없으면 null.
   */
  function opener(at) {
    for (const node of nodes(at)) {
      const chain = [];
      for (let p = node; p; p = p.parentElement) chain.unshift(p);
      for (const p of chain) {
        if (p !== node && p.matches('details:not([open])')) {
          const head = p.querySelector(':scope > summary');
          if (head && !head.contains(node)) {
            if (visible(head)) return head;
            break;
          }
        }
        if (p.id && p.matches(HIDDEN)) {
          const btn = [...doc.querySelectorAll('[aria-controls]')]
            .find((b) => b.getAttribute('aria-controls').split(/\s+/).includes(p.id) && visible(b));
          if (btn) return btn;
          break;
        }
      }
    }
    return null;
  }

  /** 사람이 마지막으로 만진 자리와 그때의 조상들 — 목록이 다시 그려져 그 줄이 떨어져 나가도 어느 칸 안이었는지는 남는다. */
  let trail = [];

  const attrOn = (n) => ['aria-pressed', 'aria-selected', 'aria-checked', 'aria-current'].some((a) => { const v = n.getAttribute(a); return v && v !== 'false'; })
    || n.classList.contains('on') || n.classList.contains('active') || n.checked === true;

  const look = {
    doc,
    visible,
    nodes,
    /** 보이는 첫 요소 */
    first,
    /** 여는 단추·요약 줄 */
    opener,
    /** 보이는가 */
    shown: (at) => !!first(at),
    /** 보이는 것의 수 */
    count: (at) => nodes(at).filter(visible).length,
    /** 문서에 있고 숨긴 칸 안이 아닌가 — 겉모양을 따로 그린 체크박스·파일 칸처럼 상자가 없는 것도 센다 */
    has: (at) => nodes(at).some((n) => n.isConnected && !n.closest(HIDDEN)),
    /** 보이는 첫 칸의 값(앞뒤 공백 뗌) */
    value: (at) => String(first(at)?.value ?? '').trim(),
    /** 보이는 첫 칸에 값이 있는가 */
    filled: (at) => String(first(at)?.value ?? '').trim() !== '',
    /** 보이는 첫 요소의 글 */
    text: (at) => String(first(at)?.textContent ?? '').trim(),
    /** 보이는 첫 요소의 글이 맞는가 */
    says: (at, re) => { const n = first(at); return !!n && re.test(n.textContent); },
    /** 고른 상태인가 — 누름 단추(aria-pressed)·탭(aria-selected)·체크(checked)·.on·.active. 여럿이면 하나라도 */
    on: (at) => nodes(at).some((n) => !n.closest(HIDDEN) && attrOn(n)),
    /** 보이고 누를 수 있는가 */
    enabled: (at) => { const n = first(at); return !!n && !n.disabled && n.getAttribute('aria-disabled') !== 'true'; },
    /** 사람이 마지막으로 누르거나 들어간 곳이 그 안인가(selector 글만) — 한 화면에 일할 곳이 둘일 때(신청서와 아래 목록) 보고 있는 쪽을 가른다. 아직 만진 것이 없으면 false */
    last: (sel) => trail.some((n) => n.matches(sel)),
    /** 사람이 만진 자리를 적어 둔다 — 엔진(touched)이 부른다. 흐름에서는 쓰지 않는다 */
    mark(node) { trail = []; for (let p = node; p; p = p.parentElement) trail.push(p); },
    /** 펴져 있는가 — details 의 open · aria-expanded */
    open: (at) => { const n = first(at); return !!n && (n.open === true || n.getAttribute('aria-expanded') === 'true'); },
  };
  return look;
}

const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'number', 'password', 'date', 'time', 'month', 'week', 'datetime-local']);

/** 적거나 고르는 칸인가 — 초점이 들어가 있는 동안 안내를 붙들어 둘 칸. 단추·체크·파일 칸은 아니다(누르면 끝난다). */
export function isField(node) {
  const tag = node?.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return TEXT_TYPES.has((node.getAttribute('type') || 'text').toLowerCase());
  return !!node?.isContentEditable;
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

/**
 * 흐름에 없는 칸을 눌렀을 때 그 칸이 스스로 말하는 것 — 이름(aria-label·label·placeholder)과 설명(title). 말할 것이 없으면 null.
 * 칸에 적힌 **값은 읽지 않는다**.
 * @returns {{ title: string, say: string }|null}
 */
export function describe(node, doc = node?.ownerDocument) {
  if (!node) return null;
  const byId = (ids) => clean(String(ids || '').split(/\s+/).map((id) => (id ? doc.getElementById(id)?.textContent : '')).join(' '));
  const wrap = node.closest('label');
  // 감싼 label 에서는 칸 자신과 그 안의 단추·선택지 글을 빼고 이름만 고른다.
  let own = '';
  if (wrap) {
    const copy = wrap.cloneNode(true);
    for (const n of copy.querySelectorAll('input, select, textarea, button, svg, output')) n.remove();
    own = clean(copy.textContent);
  }
  const forLabel = node.id ? clean([...doc.querySelectorAll('label[for]')].find((l) => l.getAttribute('for') === node.id)?.textContent) : '';
  const hint = clean(node.getAttribute('placeholder'));
  const title = clean(node.getAttribute('aria-label')) || byId(node.getAttribute('aria-labelledby')) || own || forLabel || hint;
  if (!title) return null;
  const more = clean(node.getAttribute('title')) || clean(wrap?.getAttribute('title')) || (hint && hint !== title ? hint : '');
  return { title: title.slice(0, 60), say: (more === title ? '' : more).slice(0, 200) };
}
