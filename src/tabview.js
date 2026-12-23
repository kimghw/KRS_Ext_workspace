// 탭에서 보기 — 사이드 패널과 같은 페이지를 크롬 탭(sidepanel.html?view=tab)으로 연다(2026-12-24 사용자 지정).
// 보고 있던 갈래는 주소의 # 뒤로 건넨다. # 만 바뀌면 페이지가 다시 읽히지 않으므로, 이미 열린 탭에서 적던 것을 잃지 않는다.
import { TAB_MODES } from './tabpick.js';

const PAGE = 'sidepanel.html';

/** 이 페이지가 탭에서 보기로 열린 것인가. */
export const isTabView = (loc = globalThis.window?.location) => new URLSearchParams(loc?.search || '').get('view') === 'tab';

/** 주소의 # 뒤에 적힌 갈래. 없거나 모르는 것이면 ''. */
export function hashMode(loc = globalThis.window?.location) {
  const mode = String(loc?.hash || '').slice(1);
  return TAB_MODES.includes(mode) ? mode : '';
}

/** 패널을 탭으로 연다 — 이미 열려 있으면 그 탭을 앞에 두고 갈래만 맞춘다. @returns {Promise<boolean>} 있던 탭이면 true */
export async function openTabView(mode, { api = globalThis.chrome } = {}) {
  const page = `${api.runtime.getURL(PAGE)}?view=tab`;
  const url = `${page}#${mode}`;
  const tabs = (await Promise.resolve(api.tabs.query({})).catch(() => [])) || [];
  const open = tabs.find((t) => String(t.url || '').split('#')[0] === page);
  if (open) {
    await api.tabs.update(open.id, { active: true, url });
    if (open.windowId != null) await Promise.resolve(api.windows?.update?.(open.windowId, { focused: true })).catch(() => {});
    return true;
  }
  const [cur] = (await Promise.resolve(api.tabs.query({ active: true, currentWindow: true })).catch(() => [])) || [];
  await api.tabs.create({ url, ...(cur ? { index: cur.index + 1 } : {}) });
  return false;
}
