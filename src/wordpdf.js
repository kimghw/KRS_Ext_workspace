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

/** 다리에 메시지 하나 — 다리가 없으면 한국어로 던진다. */
function sender(api, what) {
  if (typeof api?.runtime?.sendNativeMessage !== 'function') throw new Error(`로컬 다리에 닿을 수 없어 ${what} PDF 로 바꾸지 못했습니다 — ${BRIDGE_HINT}`);
  return async (msg) => {
    try {
      return await api.runtime.sendNativeMessage(BRIDGE_HOST, msg);
    } catch (e) {
      throw new Error(`로컬 다리에 닿지 않습니다 — ${e?.message || e} (${BRIDGE_HINT})`);
    }
  };
}

/**
 * 파일들을 다리로 PDF 로 — 파일마다 { ok: true, pdf } 또는 { ok: false, error, retry? }. 다리가 없거나 작업을 모르거나 받지 않는 형식이면 던진다.
 * 다리는 LibreOffice 실행 환경(native/setup-office.ps1)이 있으면 그것으로(워드·한글·엑셀·파워포인트), 없으면 Word 로 워드 문서만 바꾼다(native/topdf.mjs).
 * 이 PC 에 쓰지 못한 파일(다리의 크기 한도 따위)은 그 파일만 실패로 두고 나머지를 바꾼다(2026-12-20 검토). retry 는 그 파일 탓이 아닌 실패(다른 바꾸기가 쥐고 있음·시간 초과).
 * prefer 'word' 면 다리가 Word 로 먼저 해 보고 못 바꾼 것만 LibreOffice 로(합본 — 자문의견서의 모양을 지킨다).
 */
async function convert(files, api, what, { prefer = '' } = {}) {
  const list = [...(files || [])];
  if (!list.length) return [];
  const send = sender(api, what);
  let group = '';
  try {
    // 같은 이름이 둘 오면(서로 다른 ZIP 의 '자문의견서.docx') 덮어쓰지 않게 차례 번호를 붙인다. 다리가 이름을 다듬으면 그 이름을 쓴다.
    const names = [], why = [];
    for (const [i, f] of list.entries()) {
      const r = await send({ task: 'stash', name: `${i + 1}_${f.name}`, base64: toBase64(f.bytes), ...(group ? { group } : {}) });
      if (!r?.ok || !r.path) {
        // 옛 다리(stash 를 모름)는 던지고, 그 파일만 못 쓴 것(크기 한도 따위)은 그 파일만 실패로.
        if (!r?.error || /알 수 없는 작업/.test(String(r.error))) throw new Error(r?.error ? `${f.name}: 이 PC 에 쓰지 못했습니다 — ${r.error}` : `로컬 다리가 파일 쓰기(stash)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요`);
        names.push(null);
        why[i] = String(r.error);
        continue;
      }
      group = r.group || group;
      names.push(String(r.path).split(/[\\/]/).pop());
    }
    const stashed = names.filter(Boolean);
    const unwritten = (i) => ({ ok: false, error: `이 PC 에 쓰지 못했습니다 — ${why[i] || list[i]?.name || ''}` });
    if (!stashed.length) return names.map((_, i) => unwritten(i));
    const r = await send({ task: 'topdf', group, names: stashed, ...(prefer ? { prefer } : {}) });
    if (!r || (!r.ok && !Array.isArray(r.errors))) {
      throw new Error(r?.error ? `${what === 'Word 파일을' ? 'Word 로 ' : ''}PDF 를 만들지 못했습니다 — ${r.error}` : '로컬 다리가 PDF 바꾸기(topdf)를 모릅니다 — 다리를 이 폴더로 다시 등록하세요');
    }
    const out = [];
    for (const [i, name] of names.entries()) {
      if (!name) {
        out.push(unwritten(i));
        continue;
      }
      const made = (r.files || []).find((x) => x.name === name);
      if (!made) {
        const why = (r.errors || []).find((e) => e.name === name);
        out.push({ ok: false, error: String(why?.error || 'PDF 가 없습니다'), ...(why?.retry ? { retry: true } : {}) });
        continue;
      }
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
      out.push({ ok: true, pdf });
    }
    return out;
  } finally {
    if (group) await send({ task: 'unstash', group }).catch(() => {});
  }
}

/**
 * 워드 문서들을 PDF 로 — 차례대로 PDF 바이트를 돌려준다. 하나라도 못 바꾸면 던진다(무엇이 왜인지 글에). 자문 서류 합본이 쓴다.
 * @param {{ name: string, bytes: Uint8Array }[]} files
 * @returns {Promise<Uint8Array[]>}
 */
export async function wordToPdf(files, api = globalThis.chrome) {
  const list = [...(files || [])];
  const results = await convert(list, api, 'Word 파일을', { prefer: 'word' });
  const bad = results.map((r, i) => ({ ...r, name: list[i]?.name })).filter((r) => !r.ok);
  if (bad.length) {
    // 까닭이 모두 같으면(Word 를 쓸 수 없음 따위) 한 번만.
    const reasons = [...new Set(bad.map((e) => e.error))];
    const why = reasons.length === 1 && bad.length > 1 ? `${reasons[0]} (파일 ${bad.length}개)` : bad.map((e) => `${e.name}: ${e.error}`).join(' / ');
    throw new Error(`Word 로 PDF 를 만들지 못했습니다 — ${why}`);
  }
  return results.map((r) => r.pdf);
}

/**
 * 문서들을 PDF 로 — 파일마다 { ok, pdf | error }(하나가 실패해도 나머지는 돌려준다). 메일 탭이 받은 첨부를 PDF 로 저장할 때 쓴다(2026-12-20 사용자 지정:
 * "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘"). 다리가 없거나 받지 않는 형식이면 던진다.
 * @param {{ name: string, bytes: Uint8Array }[]} files
 * @returns {Promise<({ ok: true, pdf: Uint8Array } | { ok: false, error: string })[]>}
 */
export async function officeToPdf(files, api = globalThis.chrome) {
  return convert(files, api, '문서를');
}

/**
 * 다리에 LibreOffice 실행 환경이 있는가(native/setup-office.ps1). 다리가 없거나 옛 다리(officeCheck 를 모름)이면 false — 메일 탭은 예전처럼 원본으로
 * 미리 보고 ZIP 에 원본을 담는다(2026-12-20 사용자 지정: "이건 설치되지 않으면 기존대로 하도록 해줘").
 */
export async function officeReady(api = globalThis.chrome) {
  if (typeof api?.runtime?.sendNativeMessage !== 'function') return false;
  try {
    const r = await api.runtime.sendNativeMessage(BRIDGE_HOST, { task: 'officeCheck' });
    return !!(r?.ok && r.ready);
  } catch {
    return false;
  }
}
