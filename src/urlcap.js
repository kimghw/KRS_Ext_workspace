// 주소(URL)를 받아 그 웹페이지를 새 탭에 열고 통째로 찍어 온다 — 구독 품의의 요금제 화면(2026-12-23 사용자 지정: "플랜도 캡쳐해서 갖어와서 첨부로 넣어줘야지" ·
// "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지"). 찍기는 src/pagecap.js 의 captureTabs(보고 있는 탭을 찍는 캡처 단추와 같은 길 — 앞에 둔 탭을 내려 가며 찍어
// A4 장으로 잇는다)이고, 여기는 탭을 열고 닫는 것과 사용자가 준 글이 주소인지·내 PC 의 파일 경로인지 가리는 것만 한다.
// 찍는 동안 새 탭이 잠깐 앞에 나왔다가 닫히고, 누르기 전에 보던 탭으로 돌아온다. 로그인 화면·쿠키 동의 창이 뜨는 사이트는 그 화면이 찍힌다 — 찍은 것은 사람이 본다.

import { captureTabs, capturable } from './pagecap.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 글이 웹 주소면 그 주소(https:// 를 붙인 것), 아니면 ''. 주소만 적힌 글이어야 한다 — 문장 속의 주소는 받지 않는다. */
export function urlOf(text) {
  const s = String(text ?? '').trim();
  if (!s || /\s/.test(s)) return '';
  const full = /^https?:\/\//i.test(s) ? s : /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(s) && !/\.(pdf|png|jpe?g|webp|gif)$/i.test(s) ? `https://${s}` : '';
  try {
    return full && new URL(full).hostname.includes('.') ? full : '';
  } catch {
    return '';
  }
}

/** 글이 내 PC 의 파일 경로인가 — 드라이브(C:\…)·공유 폴더(\\…)·file:///·~·%USERPROFILE% 로 시작하는 것(탐색기의 "경로로 복사" 는 따옴표를 붙인다). */
export const isLocalPath = (text) => /^"?(?:[a-zA-Z]:[\\/]|\\\\[^\\]|file:\/\/\/|~[\\/]|%[A-Za-z_]+%[\\/])/.test(String(text ?? '').trim());

/** 사용자가 준 글의 갈래 — 'url'(웹 주소) · 'path'(내 PC 의 파일) · 'name'(그 밖의 글 — 서비스 이름) · ''(빈 글). */
export function sourceKind(text) {
  const s = String(text ?? '').trim();
  if (!s) return '';
  if (isLocalPath(s)) return 'path';
  return urlOf(s) ? 'url' : 'name';
}

/** File(찍은 장)을 초안의 파일 꼴로 — { name, type, size, dataUrl }. */
const fileData = (file) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve({ name: file.name, type: file.type || 'image/png', size: file.size, dataUrl: String(fr.result) });
  fr.onerror = () => reject(new Error(`${file.name} 을(를) 읽지 못했습니다`));
  fr.readAsDataURL(file);
});

/**
 * 주소의 웹페이지를 통째로 찍는다. 사이트 접근 권한은 사용자 동작(단추 누름) 안에서 먼저 받아 둔다(allowSites) — 여기까지 오면 묻지 못할 수 있다.
 * @param {string} url
 * @param {{api?: object, capture?: Function, today?: string, loadMs?: number, settleMs?: number, wait?: Function, onProgress?: Function}} [deps] 테스트가 갈아 끼운다
 * @returns {Promise<{files: {name: string, type: string, size: number, dataUrl: string}[], text: string, title: string, url: string}>}
 */
export async function captureUrl(url, { api = globalThis.chrome, capture = captureTabs, today = '', loadMs = 25000, settleMs = 1500, wait = sleep, onProgress = () => {} } = {}) {
  const can = capturable(url);
  if (!can.ok || can.pdf) throw new Error(can.pdf ? 'PDF 주소는 찍지 못합니다 — 내려받아 파일 경로로 주세요.' : '웹 주소(https://…)가 아닙니다.');
  const win = await api.windows.getCurrent();
  // 뒤에 연다 — 찍을 때 captureTabs 가 앞에 두고, 끝나면 지금 보던 탭으로 되돌린다.
  const tab = await api.tabs.create({ url, active: false, windowId: win.id });
  try {
    for (let t = 0; t < loadMs; t += 250) {
      const now = await api.tabs.get(tab.id).catch(() => null);
      if (!now) throw new Error('탭이 닫혔습니다 — 다시 해 주세요.');
      if (now.status === 'complete') break;
      await wait(250);
    }
    await wait(settleMs);
    const now = await api.tabs.get(tab.id);
    const { pages } = await capture([{ id: now.id, url: now.url || url, title: now.title || '', windowId: now.windowId }], { today, onProgress });
    const page = pages?.[0];
    if (!page?.files?.length) throw new Error('웹페이지를 찍지 못했습니다.');
    return { files: await Promise.all(page.files.map(fileData)), text: page.text || '', title: page.title || '', url: page.url || now.url || url };
  } finally {
    await Promise.resolve().then(() => api.tabs.remove(tab.id)).catch(() => {});
  }
}

const ALL_SITES = { origins: ['<all_urls>'] };

/**
 * 사이트 접근 권한을 받아 둔다 — 단추를 누른 그 자리에서(오래 걸리는 조사 뒤에는 브라우저가 물어 주지 않는다). 이미 있으면 그대로 참.
 * @returns {Promise<boolean>}
 */
export async function allowSites(api = globalThis.chrome) {
  if (!api?.permissions?.contains) return true;
  if (await api.permissions.contains(ALL_SITES)) return true;
  return !!(await Promise.resolve().then(() => api.permissions.request(ALL_SITES)).catch(() => false));
}
