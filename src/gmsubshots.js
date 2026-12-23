// 구독 품의(구매 갈래)의 요금제 화면 — 요금의 증빙으로 공문에 첨부하는, 서비스마다 한 벌의 캡처
// (2026-12-23 사용자 지정: "기본적으로 플랜에 대한 캡쳐를 가지고 있어야지" · "사용자가 주던가" · "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지").
//
//   기본     레시피 purchase/purpose.yaml 의 subscription.captures — 확장 폴더에 든 그림(사용자가 준 PDF 에서 꺼낸 요금제 화면). 부를 때 읽는다.
//   받은 것  사용자가 준 캡처·파일(경로)·URL 을 찍은 것, 에이전트가 조사해 찍어 온 것 — 이 브라우저의 보관함(IndexedDB SHOT_DB)에 서비스 이름으로 남고 기본을 덮는다.
//
// 구독 줄에 그 서비스가 있으면 패널이 이 파일들을 첨부 목록의 '요금제 화면'(attach_rules.yaml parts 의 plan)으로 넣는다(gongmunpanel.js syncSubShots).
// 여기는 보관과 꺼내기만 한다 — 화면은 gmsubbox.js, 가져오기(조사·캡처·파일 읽기)는 패널이 건넨 길로 gmsubbox.js 가 한다. 어디에도 보내지 않는다.

import { idbBackend } from './evidence.js';
import { DEFAULT_SHOTS, serviceKey } from './gmsubscribe.js';

export const SHOT_DB = 'krsGongmunSubShots';
/** 첨부 목록에서의 종류(attach_rules.yaml parts 의 키) — 이름은 '요금제 화면'. */
export const SHOT_PART = 'plan';
/** 한 서비스에 두는 장 수 — 긴 요금제 화면을 A4 로 나눈 장까지. */
export const SHOT_MAX_FILES = 8;
/** 한 장의 크기 한도 — 공문 탭이 읽는 파일의 한도와 같다. */
export const SHOT_FILE_LIMIT = 10 * 1024 * 1024;

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };
const TYPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf' };
const safe = (s) => String(s ?? '').replace(/[\\/:*?"<>|\s]+/g, '').slice(0, 40) || '서비스';
const extOf = (f) => EXT[f?.type] || (String(f?.name || '').match(/\.([a-z0-9]{1,5})$/i)?.[1] || 'png').toLowerCase();

/** 요금제 화면으로 둘 수 있는 파일인가 — 그림·PDF. */
export const shotType = (f) => (EXT[f?.type] ? f.type : TYPE[extOf(f)] || '');

/** 첨부에 쓰는 파일 이름 — "요금제_Claude_2026-12-23.png", 여러 장이면 "_1"·"_2". */
export const shotFileName = (service, date, n, total, ext = 'png') => `요금제_${safe(service)}${date ? `_${date}` : ''}${total > 1 ? `_${n}` : ''}.${ext}`;

/** 파일들을 요금제 화면의 꼴로 — 그림·PDF 만, 한도 안의 것만, 이름은 서비스·날짜로 다시 붙인다. */
export function shotFiles(service, files, date = '') {
  const list = (Array.isArray(files) ? files : []).filter((f) => f && typeof f.dataUrl === 'string' && shotType(f) && !(f.size > SHOT_FILE_LIMIT)).slice(0, SHOT_MAX_FILES);
  return list.map((f, i) => ({ name: shotFileName(service, date, i + 1, list.length, extOf({ ...f, type: shotType(f) })), type: shotType(f), size: f.size ?? 0, dataUrl: f.dataUrl }));
}

/** 확장 폴더의 파일을 읽는다 — data URL 로(첨부·PDF 묶기가 이 꼴을 쓴다). */
async function bundled(path) {
  const res = await fetch(globalThis.chrome?.runtime?.getURL ? chrome.runtime.getURL(path) : path);
  if (!res.ok) throw new Error(`요금제 화면을 읽지 못했습니다(${res.status}) — ${path}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const type = TYPE[(path.match(/\.([a-z0-9]+)$/i)?.[1] || 'png').toLowerCase()] || 'image/png';
  return { type, size: bytes.length, dataUrl: `data:${type};base64,${btoa(bin)}` };
}

/**
 * 요금제 화면 보관함.
 * @param {{backend?: {get: Function, set: Function, delete: Function}|null, load?: (path: string) => Promise<{type: string, size: number, dataUrl: string}>,
 *   defaults?: {service: string, url: string, taken: string, files: string[]}[]}} [deps]
 *   backend 는 받은 것의 보관함(없으면 IndexedDB), load 는 기본 그림을 읽는 길 — 검사가 갈아 끼운다.
 */
export function createShotStore({ backend = null, load = bundled, defaults = DEFAULT_SHOTS } = {}) {
  const db = () => backend || (backend = idbBackend({ name: SHOT_DB, store: 'shots' }));
  /** 읽어 둔 기본 그림 — 서비스마다 한 번만 읽는다. */
  const cache = new Map();
  const specOf = (service) => defaults.find((d) => serviceKey(d.service) === serviceKey(service)) || null;

  async function defaultOf(service) {
    const spec = specOf(service);
    if (!spec?.files?.length) return null;
    const key = serviceKey(service);
    if (!cache.has(key)) {
      cache.set(key, (async () => {
        const got = [];
        for (const path of spec.files) got.push({ name: path.split('/').pop(), ...(await load(path)) });
        return shotFiles(spec.service, got, spec.taken);
      })().catch((e) => { cache.delete(key); throw e; }));
    }
    const files = await cache.get(key);
    return files.length ? { service: spec.service, url: spec.url || '', at: spec.taken || '', source: '기본', origin: 'default', files } : null;
  }

  return {
    /** 기본 요금제 화면의 명세(주소·찍은 날) — 그림은 읽지 않는다. 없으면 null. */
    spec: specOf,
    /**
     * 그 서비스의 요금제 화면 — 받은 것이 있으면 그것, 없으면 기본, 둘 다 없으면 null. 못 읽으면(보관함·그림) null 이다 — 첨부만 빠진다.
     * @returns {Promise<{service: string, url: string, at: string, source: string, origin: 'saved'|'default', files: object[]}|null>}
     */
    async get(service) {
      const key = serviceKey(service);
      if (!key) return null;
      const saved = await Promise.resolve().then(() => db().get(key)).catch(() => null);
      if (saved?.files?.length) return { service: saved.service || service, url: saved.url || '', at: saved.at || '', source: saved.source || '받은 것', origin: 'saved', files: saved.files };
      return defaultOf(service).catch(() => null);
    },
    /**
     * 그 서비스의 요금제 화면이 있는가 — 받은 것이면 'saved', 기본이면 'default', 없으면 ''. 기본 그림은 읽지 않는다(명세만 본다).
     * 등록된 요금제가 화면을 모두 가졌는지 구독 칸이 볼 때 쓴다(2026-12-23 사용자 지정: "지금 등록된 요금제는 플랜 캡쳐본을 모두 가지고 있어야 함").
     */
    async has(service) {
      const key = serviceKey(service);
      if (!key) return '';
      const saved = await Promise.resolve().then(() => db().get(key)).catch(() => null);
      return saved?.files?.length ? 'saved' : specOf(service)?.files?.length ? 'default' : '';
    },
    /** 받은 것을 둔다(기본을 덮는다) — 파일은 요금제 화면의 꼴로 다듬는다. 둘 것이 없으면 false. */
    async put(service, { files = [], url = '', source = '', at = '' } = {}) {
      const key = serviceKey(service);
      const kept = shotFiles(service, files, at);
      if (!key || !kept.length) return false;
      await db().set(key, { service: String(service).trim(), url: String(url || '').slice(0, 500), source: String(source || '').slice(0, 80), at: String(at || '').slice(0, 30), files: kept });
      return true;
    },
    /** 받은 것을 버린다 — 기본이 있으면 기본으로 돌아간다. */
    async remove(service) {
      const key = serviceKey(service);
      if (key) await Promise.resolve().then(() => db().delete(key)).catch(() => {});
    },
  };
}
