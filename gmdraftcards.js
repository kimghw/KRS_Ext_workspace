// 공문 탭의 초안 카드(자문 밖의 갈래 — sidepanel.html 의 gmDraftCards). 2026-12-24 사용자 지정: "내가 구매를 작성하다가 … 교육으로 갔으면 구매는 그대로 두고 …
// 작성하던 내용도 '정리' 삭제/취소? 이런 기능도 있었으면 좋겠어, 그리고 구매구독이라면 이것도 카드를 두고 2개 이상 동시에 만들수도 있으면 좋겠어".
//
// 갈래마다 쓰고 있는 초안을 카드로 보인다 — 카드를 눌러 오가고, `＋ 새 초안` 으로 하나 더 쓰고, 카드의 `삭제`(두 번 눌러)로 정리한다. 자문은 제 카드(gmconsultcards.js)가 있다.
// 여기는 그리고 누른 것을 알리기만 한다 — 초안을 옮기고 지우는 것은 패널(gongmunpanel.js chooseDraft·newDraft·removeDraft)이다.

/** 한 갈래에 두는 초안 수. */
export const DRAFT_MAX = 6;
/** 삭제를 한 번 누른 뒤 다시 누르기를 기다리는 시간. */
const ARM_MS = 3000;

const ICON_PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

/**
 * @param {{box: HTMLElement, escapeHtml: (s: string) => string, select: (key: string) => void, add: () => void, remove: (key: string) => void}} deps
 *   select 는 다른 카드를 눌렀을 때, add 는 `＋ 새 초안`, remove 는 `삭제` 를 두 번 눌렀을 때.
 */
export function createDraftCards({ box, escapeHtml, select, add, remove }) {
  /** 삭제를 한 번 누른 카드의 열쇠 — 다시 그려도 남는다(칸을 고칠 때마다 카드 글이 따라 바뀐다). */
  let armed = '';
  let timer = 0;
  let shown = '';

  function disarm() {
    clearTimeout(timer);
    armed = '';
  }

  /**
   * @param {{label: string, cards: {key: string, title: string, meta: string, active: boolean}[], busy?: boolean, adding?: boolean}|null} view
   *   label 은 갈래 이름(구매), cards 는 만든 차례대로, adding 은 고른 카드 없이 새 초안을 시작하려는 참(넣는 곳이 서 있다). null 이거나 카드가 없으면 숨는다.
   */
  function paint(view) {
    const cards = view?.cards || [];
    box.hidden = !cards.length;
    if (!cards.length) {
      disarm();
      shown = '';
      box.innerHTML = '';
      return;
    }
    if (armed && !cards.some((c) => c.key === armed)) disarm();
    const full = cards.length >= DRAFT_MAX;
    const html = `<div class="gm-dc-head"><h2>${escapeHtml(view.label)} 초안 <span class="count">${cards.length}</span></h2>`
      + `<button type="button" class="primary small" data-dc="add"${view.busy || full || view.adding ? ' disabled' : ''} title="${full ? `초안은 ${DRAFT_MAX}개까지 둡니다 — 다 쓴 것을 삭제하세요` : view.adding ? '아래에서 새 초안을 시작하세요 — 쓰던 초안은 카드를 누르면 돌아옵니다' : '쓰던 초안은 카드로 두고 새 초안을 씁니다'}">${ICON_PLUS}새 초안</button></div>`
      + `<ul class="gm-dc-list">${cards.map((c) => {
        const on = armed === c.key;
        return `<li class="gm-dc-item${c.active ? ' active' : ''}">`
          + `<button type="button" class="gm-dc-pick" data-dc="pick" data-key="${escapeHtml(c.key)}" aria-pressed="${c.active}"${view.busy && !c.active ? ' disabled' : ''}`
          + ` title="${c.active ? '지금 쓰고 있는 초안입니다' : '이 초안으로 갑니다 — 쓰던 것은 카드로 남습니다'}"><strong>${escapeHtml(c.title)}</strong>${c.meta ? `<small>${escapeHtml(c.meta)}</small>` : ''}</button>`
          + `<button type="button" class="ghost small gm-dc-del${on ? ' danger' : ''}" data-dc="del" data-key="${escapeHtml(c.key)}"${view.busy ? ' disabled' : ''}`
          + ` title="이 초안과 읽은 파일을 지웁니다 — 두 번 눌러야 지웁니다(되돌릴 수 없음)" aria-label="${escapeHtml(c.title)} 초안 삭제">${on ? '한 번 더' : '삭제'}</button></li>`;
      }).join('')}</ul>`;
    // 같은 그림이면 다시 쓰지 않는다 — 칸을 칠 때마다 불려도 누르려던 단추가 바뀌지 않게.
    if (html === shown) return;
    const had = box.contains(document.activeElement) ? document.activeElement : null;
    const at = had ? { dc: had.dataset.dc, key: had.dataset.key } : null;
    shown = html;
    box.innerHTML = html;
    if (at) [...box.querySelectorAll(`[data-dc="${at.dc}"]`)].find((b) => (b.dataset.key || '') === (at.key || ''))?.focus();
  }

  let last = null;
  const repaint = () => paint(last);

  box.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest('[data-dc]') : null;
    if (!btn || btn.disabled) return;
    const { dc, key = '' } = btn.dataset;
    if (dc === 'add') { disarm(); add(); return; }
    if (dc === 'pick') {
      disarm();
      if (btn.getAttribute('aria-pressed') !== 'true') select(key);
      else repaint();
      return;
    }
    if (dc !== 'del') return;
    if (armed === key) {
      disarm();
      remove(key);
      return;
    }
    disarm();
    armed = key;
    timer = setTimeout(() => { armed = ''; repaint(); }, ARM_MS);
    repaint();
  });

  return {
    paint(view) {
      last = view;
      paint(view);
    },
  };
}
