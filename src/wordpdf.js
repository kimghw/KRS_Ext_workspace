// 워드 문서를 이 PC 의 Word 로 PDF 로 — 로컬 다리(native/topdf.mjs)에 맡긴다. 메일 탭의 자문 서류 합본이 워드로 온 서류를 PDF 로 합칠 때 쓴다
// (2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,"). 브라우저 안에서는 워드를 PDF 로 그릴 길이 없다.
//
//   stash(파일마다) → topdf(한 번 — Word 를 한 번 띄워 차례로) → stashRead(PDF 마다 조각조각 — 다리가 보내는 메시지는 1MB 까지) → unstash(언제나)
// 쓸 때까지 아무것도 부르지 않는다.

import { BRIDGE_HOST } from './gmmail.js';

/** 바이트 → base64(큰 파일도 스택을 넘기지 않게 조각으로). */
export function toBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** base64 → 바이트. */
export function fromBase64(b64) {
  const bin = atob(String(b64 || ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const BRIDGE_HINT = '설정 › LLM 의 다리 배지를 확인하세요';

/**
 * 워드 문서들을 PDF 로 — 차례대로 PDF 바이트를 돌려준다. 하나라도 못 바꾸면 던진다(무엇이 왜인지 글에).
 * @param {{ name: string, bytes: Uint8Array }[]} files
 * @returns {Promise<Uint8Array[]>}
 */
export async function wordToPdf(files, api = globalThis.chrome) {
  const list = [...(files || [])];
  if (!list.length) return [];
  if (typeof api?.runtime?.sendNativeMessage !== 'function') throw new Error(`로컬 다리에 닿을 수 없어 Word 파일을 PDF 로 바꾸지 못했습니다 — ${BRIDGE_HINT}`);
  const send = async (msg) => {
    try {
      return await api.runtime.sendNativeMessage(BRIDGE_HOST, msg);
    } catch (e) {
      throw new Error(`로컬 다리에 닿지 않습니다 — ${e?.message || e} (${BRIDGE_HINT})`);
    }
  };
  let group = '';
  try {
    // 같은 이름이 둘 오면(서로 다른 ZIP 의 '자문의견서.docx') 덮어쓰지 않게 차례 번호를 붙인다. 다리가 이름을 다듬으면 그 이름을 쓴다.
    const names = [];
    for (const [i, f] of list.entries()) {
      const r = await send({ task: 'stash', name: `${i + 1}_${f.name}`, base64: toBase64(f.bytes), ...(group ? { group } : {}) });
      if (!r?.ok || !r.path) throw new Error(r?.error ? `${f.name}: 이 PC 에 쓰지 못했습니다 — ${r.error}` : `로컬 다리가 파일 쓰기(stash)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요`);
      group = r.group || group;
      names.push(String(r.path).split(/[\\/]/).pop());
    }
    const r = await send({ task: 'topdf', group, names });
    if (!r || (!r.ok && !Array.isArray(r.errors))) {
      throw new Error(r?.error ? `Word 로 PDF 를 만들지 못했습니다 — ${r.error}` : '로컬 다리가 PDF 바꾸기(topdf)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요');
    }
    if (!r.ok) {
      // 까닭이 모두 같으면(Word 를 쓸 수 없음 따위) 한 번만.
      const reasons = [...new Set(r.errors.map((e) => e.error))];
      const why = reasons.length === 1 && r.errors.length > 1 ? `${reasons[0]} (파일 ${r.errors.length}개)`
        : r.errors.map((e) => `${list[names.indexOf(e.name)]?.name || e.name}: ${e.error}`).join(' / ');
      throw new Error(`Word 로 PDF 를 만들지 못했습니다 — ${why}`);
    }
    const out = [];
    for (const name of names) {
      const made = r.files.find((x) => x.name === name);
      if (!made) throw new Error(`${name}: PDF 가 없습니다`);
      const chunks = [];
      let offset = 0, total = 0;
      do {
        const c = await send({ task: 'stashRead', group, name: made.pdf, offset });
        if (!c?.ok) throw new Error(c?.error ? `PDF 를 읽어 오지 못했습니다 — ${c.error}` : '로컬 다리가 파일 읽기(stashRead)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요');
        const part = fromBase64(c.base64);
        chunks.push(part);
        total += part.length;
        offset = c.next ?? null;
      } while (offset !== null && chunks.length < 200);
      const pdf = new Uint8Array(total);
      let at = 0;
      for (const part of chunks) { pdf.set(part, at); at += part.length; }
      out.push(pdf);
    }
    return out;
  } finally {
    if (group) await send({ task: 'unstash', group }).catch(() => {});
  }
}
