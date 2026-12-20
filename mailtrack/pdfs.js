// 받은 첨부를 이 PC 에서 PDF 로 바꿔 금고에 둔다(2026-12-20 사용자 지정: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘" —
// 변환 도구는 "LibreOffice 설치", ZIP 에 담을 것은 "PDF만").
//
//   - 회신 첨부가 들어오면(ZIP 안의 파일까지) 문서는 로컬 다리의 LibreOffice 로(워드·한글·엑셀·파워포인트 — native/topdf.mjs), 그림은 브라우저에서 PDF 로 바꿔
//     금고의 pdfs 칸에 원본 바이트의 지문(SHA-256)으로 담는다(store/vault.js putPdf). PDF 는 그대로라 담지 않는다. 바꾸지 못한 것은 까닭만 담는다(다시 하지 않음 — PDF_RULES 를 올리면 다시).
//   - 미리보기(preview.js)는 파일 바이트의 지문으로 찾아 PDF 가 있으면 그것을 그린다(pdfOf). 없으면 예전처럼 글·표·그림으로.
//   - ZIP 저장(panel.js — 메일 전체·위원별)은 첨부를 PDF 로 바꿔 담는다(zipFiles — 아직 바꾸지 않은 것은 그때 바꾼다, 바꾸지 못한 것은 원본으로 넣고 목록에 적는다).
//   - 다리·LibreOffice 실행 환경이 없으면(native/setup-office.ps1 — 브릿지 설치가 같이 한다) 아무것도 바꾸지 않고 예전처럼 원본으로(2026-12-20 사용자 지정:
//     "이건 설치되지 않으면 기존대로 하도록 해줘").
//
// chrome·IndexedDB·다리를 모른다 — 금고(store)와 변환기(office·image·ready)는 받는다. import·생성만으로는 아무것도 부르지 않는다(crypto.subtle 도 쓸 때 본다).
import { unpackFiles } from './consultbundle.js';

/** 바꾸는 규칙의 판 — 올리면 앞서 바꾸지 못한 것도 다시 바꾼다(바꾼 PDF 도 새로). */
export const PDF_RULES = 1;
/** 다리의 LibreOffice 가 받는 형식(native/topdf.mjs OFFICE 와 같다). */
const OFFICE = /\.(docx|docm|doc|dot|dotx|rtf|odt|txt|xlsx|xlsm|xls|ods|csv|pptx|ppt|odp|hwp|hwpx)$/i;
const IMAGE = /\.(png|jpe?g|gif|bmp|webp)$/i;
/** 다리에 한 번에 넘기는 문서 수(다리는 40개까지). */
const BATCH = 20;
/** 실행 환경이 없다고 들은 뒤 다시 묻기까지 — 설치를 마치면 패널을 다시 열지 않아도 곧 쓴다. */
const RECHECK_MS = 5 * 60_000;

const leaf = (p) => String(p || '').split(/[\\/]/).pop();
const stemOf = (n) => String(n || '').replace(/\.[^./\\]+$/, '');

/** 이 파일을 어떻게 PDF 로 — 'pdf'(그대로) · 'image'(브라우저) · 'office'(다리의 LibreOffice) · 'zip'(안의 파일마다) · ''(바꾸지 않음). */
export function pdfKind(name) {
  const n = String(name || '');
  if (/\.pdf$/i.test(n)) return 'pdf';
  if (IMAGE.test(n)) return 'image';
  if (OFFICE.test(n)) return 'office';
  if (/\.zip$/i.test(n)) return 'zip';
  return '';
}

/** 바이트의 SHA-256(16진) — 같은 파일이면 어디에 왔든(ZIP 안과 밖, 다른 회신) 같은 값. */
export async function digestOf(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', u8));
  let out = '';
  for (const b of hash) out += b.toString(16).padStart(2, '0');
  return out;
}

/** 그 파일 탓이 아닌 실패(다른 바꾸기가 프로필을 쥠·시간 초과)를 몇 번까지 이번 패널에서 다시 하는가 — 넘으면 다음 패널에서. */
const RETRY_MAX = 2;

/**
 * @param {{
 *   store: { putPdf: Function, pdfByDigest: Function, pdfDigests: Function, removePdfs?: Function },
 *   ready?: () => Promise<boolean>,
 *   office?: (files: { name: string, bytes: Uint8Array }[]) => Promise<({ ok: true, pdf: Uint8Array } | { ok: false, error: string, retry?: boolean })[]>,
 *   image?: (file: { name: string, bytes: Uint8Array }) => Promise<Uint8Array>,
 *   now?: () => number,
 *   onReady?: () => void,
 *   alive?: (itemId: string) => boolean,
 * }} deps  onReady — 실행 환경이 있다고 처음 들었을 때 한 번(패널이 첨부 줄의 미리보기 단추를 다시 그린다).
 *   alive — 그 항목에 아직 PDF 를 담아도 되는가(지웠거나 완료해 파일을 지웠으면 false — 그 뒤에 끝난 바꾸기는 담지 않고 치운다, 2026-12-20 검토)
 */
export function createPdfs({ store, ready = null, office = null, image = null, now = () => Date.now(), onReady = null, alive = () => true } = {}) {
  let known = null; // { ok, at } — 다리·실행 환경이 있는가
  const seen = new Set(); // 이번 패널에서 본 첨부(항목·메일·첨부) — 같은 것을 다시 풀지 않는다
  const retries = new Map(); // 첨부 → 그 파일 탓이 아닌 실패로 다시 한 횟수
  let running = null;

  /** 다리에 LibreOffice 실행 환경이 있는가. 없으면 RECHECK_MS 뒤에 다시 묻는다. 변환기를 받지 못했으면 언제나 없음. */
  async function isReady() {
    if (typeof ready !== 'function' || typeof office !== 'function') return false;
    if (known && (known.ok || now() - known.at < RECHECK_MS)) return known.ok;
    let ok = false;
    try { ok = !!(await ready()); } catch { ok = false; }
    const was = !!known?.ok;
    known = { ok, at: now() };
    if (ok && !was && typeof onReady === 'function') {
      try { onReady(); } catch { /* 다시 그리기 실패는 바꾸기를 막지 않는다 */ }
    }
    return ok;
  }

  /** 첨부 하나를 바꿀 낱 파일들로 — ZIP 은 두 겹까지 푼다(합본·미리보기와 같은 셈, consultbundle.js unpackFiles). */
  const leavesOf = (file) => unpackFiles([{ name: file.name || '첨부', bytes: file.bytes }]);

  /** 지문으로 찾은 기록이 지금 판의 것인가. */
  const fresh = (rec) => rec && rec.rules === PDF_RULES;
  const live = (itemId) => { try { return alive(itemId) !== false; } catch { return false; } };

  /**
   * 낱 파일들 가운데 아직 바꾸지 않은 것을 바꿔 담는다. → Map(지문 → 기록) — retried 는 그 파일 탓이 아닌 실패로 담지 않은 수.
   * PDF·바꾸지 않는 형식은 넣지 않는다. 다리가 없거나 작업을 모르면 던진다(담지 않는다 — 다음에 다시). 파일 하나가 실패하면 그 까닭을 담는다
   * (그 파일 탓이 아닌 실패는 담지 않고, 바꾼 PDF 를 실패로 덮지 않는다). 항목을 지웠거나 완료했으면(alive 아님) 담지 않는다.
   */
  async function ensure(itemId, leaves) {
    const out = new Map();
    out.retried = 0;
    const todo = { image: [], office: [] };
    for (const f of leaves) {
      const kind = pdfKind(f.name);
      if (kind !== 'image' && kind !== 'office') continue;
      const digest = await digestOf(f.bytes);
      if (out.has(digest) || todo[kind].some((x) => x.digest === digest)) continue;
      const rec = await store.pdfByDigest(digest);
      if (fresh(rec)) {
        // 다른 항목에서 이미 바꾼 같은 파일 — 이 항목에도 담아 둔다(그 항목을 지워도 남게).
        if (rec.itemId !== itemId && live(itemId)) await store.putPdf({ ...rec, itemId, savedAt: now() });
        out.set(digest, rec);
        continue;
      }
      todo[kind].push({ digest, name: leaf(f.name), bytes: f.bytes });
    }
    const keep = async (rec, retry = false) => {
      if (retry) { out.retried++; return; }
      if (!live(itemId)) return;
      if (rec.state !== 'converted') {
        const cur = await store.pdfByDigest(rec.digest);
        if (fresh(cur) && cur.state === 'converted') { out.set(rec.digest, cur); return; }
      }
      out.set(rec.digest, await store.putPdf(rec));
    };
    for (const f of todo.image) {
      let rec;
      try {
        rec = { itemId, digest: f.digest, name: f.name, state: 'converted', pdf: await image({ name: f.name, bytes: f.bytes }), rules: PDF_RULES };
      } catch (e) {
        rec = { itemId, digest: f.digest, name: f.name, state: 'failed', error: String(e?.message || e || '그림을 PDF 로 바꾸지 못했습니다'), rules: PDF_RULES };
      }
      await keep(rec);
    }
    for (let i = 0; i < todo.office.length; i += BATCH) {
      const part = todo.office.slice(i, i + BATCH);
      const made = await office(part.map((f) => ({ name: f.name, bytes: f.bytes })));
      if (!Array.isArray(made) || made.length !== part.length) throw new Error('PDF 로 바꾼 결과의 수가 맞지 않습니다');
      for (const [j, f] of part.entries()) {
        const r = made[j];
        const rec = r?.ok && r.pdf?.length
          ? { itemId, digest: f.digest, name: f.name, state: 'converted', pdf: r.pdf, rules: PDF_RULES }
          : { itemId, digest: f.digest, name: f.name, state: 'failed', error: String(r?.error || 'PDF 를 만들지 못했습니다'), rules: PDF_RULES };
        await keep(rec, !r?.ok && !!r?.retry);
      }
    }
    return out;
  }

  /** 항목이 지워졌거나 완료됐으면 그 사이 담긴 PDF 를 치운다. */
  async function sweep(itemId) {
    if (live(itemId) || typeof store.removePdfs !== 'function') return;
    try { await store.removePdfs(itemId); } catch { /* 다음 완료·지우기에 */ }
  }

  /**
   * 받은 첨부를 저절로 바꾼다 — 패널이 그릴 때마다 부른다(겹쳐 불러도 한 차례). 닫지 않은 항목의, 거부하지 않은 회신의, 금고에 받아 둔 첨부만.
   * 이번 패널에서 본 첨부는 다시 보지 않는다. 다리·실행 환경이 없으면 아무것도 하지 않는다. 다리가 끊기면 5분 뒤에 다시 묻는다.
   * @param {object[]} items 장부의 항목들
   * @param {(itemId: string) => Promise<{ messageId: string, attachmentId: string, name: string, bytes: Uint8Array }[]>} filesOf 금고의 첨부(sync.files — 화면의 캐시를 쓰지 않는 것)
   * @param {{ done?: (count: number) => void }} [opts] done — 이번 차례에 새로 바꾼 파일 수(0 이면 부르지 않는다)
   */
  function auto(items, filesOf, { done } = {}) {
    if (running) return running;
    // 차례는 지역 변수에 쥐고 그 끝(finally)에서 푼다 — 본문이 await 없이 끝나도 running 이 끝난 약속으로 남지 않게(2026-12-20 검토).
    const run = (async () => {
      let made = 0;
      try {
        const want = [];
        for (const it of items || []) {
          if (!it || it.closed || !live(it.id)) continue;
          const atts = (it.replies || []).filter((r) => r && r.review !== 'rejected' && r.kind !== 'ndr' && r.kind !== 'auto' && r.via !== 'block')
            .flatMap((r) => (r.attachments || []).filter((a) => a && a.stored && !a.gone && !a.isInline && pdfKind(a.name)).map((a) => ({ messageId: r.id, a })));
          const fresh = atts.filter(({ messageId, a }) => !seen.has(`${it.id}\u0001${messageId}\u0001${a.id}`));
          if (fresh.length) want.push({ it, fresh });
        }
        if (!want.length || !(await isReady())) return;
        for (const { it, fresh } of want) {
          const files = await filesOf(it.id);
          const leaves = [];
          for (const { messageId, a } of fresh) {
            const f = files.find((x) => x.messageId === messageId && x.attachmentId === a.id);
            if (f?.bytes?.length) leaves.push(...await leavesOf(f));
          }
          const before = new Set(await store.pdfDigests(it.id));
          const got = await ensure(it.id, leaves);
          for (const [digest, rec] of got) if (!before.has(digest) && rec.state === 'converted') made++;
          for (const { messageId, a } of fresh) {
            const key = `${it.id}\u0001${messageId}\u0001${a.id}`;
            // 그 파일 탓이 아닌 실패가 있었으면 이번 패널에서 두 번까지 다시 한다.
            const n = got.retried ? (retries.get(key) || 0) + 1 : 0;
            if (n && n <= RETRY_MAX) retries.set(key, n);
            else seen.add(key);
          }
          await sweep(it.id);
        }
      } catch {
        // 다리가 끊겼거나 옛 다리 — 본 것으로 적지 않고 5분 뒤에 다시 묻는다(그리기마다 되풀이하지 않게).
        known = { ok: false, at: now() };
      } finally {
        if (made && typeof done === 'function') done(made);
      }
    })();
    running = run;
    run.finally(() => { if (running === run) running = null; });
    return run;
  }

  /**
   * 파일 바이트로 저장한 PDF 를 찾는다 — 미리보기가 쓴다. 없고 owner(항목 id)와 이름을 주면, 실행 환경이 있을 때 그 자리에서 바꿔 담고 돌려준다
   * (2026-12-20 사용자 지정: "미리보기는 PDf 본을 보면 될거 같은데"). 바꾼 PDF 가 없으면 null(예전처럼 그린다).
   * @param {Uint8Array} bytes
   * @param {{ name?: string, owner?: string }} [opts]
   */
  async function pdfOf(bytes, { name = '', owner = '' } = {}) {
    if (!bytes?.length) return null;
    try {
      const rec = await store.pdfByDigest(await digestOf(bytes));
      if (rec?.state === 'converted' && rec.pdf?.length) return rec.pdf;
      const kind = pdfKind(name);
      if (!owner || (kind !== 'office' && kind !== 'image') || fresh(rec) || !live(owner) || !(await isReady())) return null;
      const got = await ensure(owner, [{ name, bytes }]);
      const made = [...got.values()][0];
      return made?.state === 'converted' && made.pdf?.length ? made.pdf : null;
    } catch {
      return null;
    }
  }

  /**
   * ZIP 에 담을 첨부들 — 다리·실행 환경이 있으면 PDF 로(ZIP 첨부는 안의 파일마다 '<ZIP 이름>_<안의 경로>.pdf'), 아직 바꾸지 않은 것은 지금 바꾼다.
   * 바꾸지 못한 파일은 원본으로 넣고 left 에 적는다. 실행 환경이 없으면 files 그대로(pdf:false — 예전처럼 원본).
   * @param {string} itemId
   * @param {{ messageId: string, attachmentId: string, name: string, bytes: Uint8Array }[]} files
   * @returns {Promise<{ files: object[], pdf: boolean, left: { name: string, why: string }[] }>}
   */
  async function zipFiles(itemId, files) {
    if (!(await isReady())) return { files, pdf: false, left: [] };
    const units = [];
    for (const f of files || []) {
      const zip = pdfKind(f.name) === 'zip';
      units.push({ f, leaves: zip ? await leavesOf(f) : [{ path: f.name, name: f.name, bytes: f.bytes }], zip });
    }
    const got = await ensure(itemId, units.flatMap((u) => u.leaves));
    const out = [], left = [];
    for (const { f, leaves, zip } of units) {
      for (const l of leaves) {
        // ZIP 안의 파일은 '<ZIP 이름>_<안의 경로>' — 풀지 못한 ZIP(파일 하나로 남은 것)은 제 이름 그대로.
        const inner = String(l.path).split('/').slice(1).join('_');
        const shown = zip && inner ? `${stemOf(f.name)}_${inner}` : f.name;
        const kind = pdfKind(l.name);
        if (kind === 'pdf') {
          out.push({ ...f, name: shown, bytes: l.bytes });
          continue;
        }
        const rec = kind === 'image' || kind === 'office' ? got.get(await digestOf(l.bytes)) : null;
        if (rec?.state === 'converted' && rec.pdf?.length) {
          out.push({ ...f, name: `${stemOf(shown)}.pdf`, bytes: rec.pdf });
        } else {
          out.push({ ...f, name: shown, bytes: l.bytes });
          left.push({ name: shown, why: rec?.error || (kind ? 'PDF 로 바꾸지 못했습니다' : 'PDF 로 바꾸지 않는 형식입니다') });
        }
      }
    }
    return { files: out, pdf: true, left };
  }

  /** 지금까지 들은 준비 상태(묻지 않는다) — 첨부 줄의 미리보기 단추를 그릴 때. */
  const readyNow = () => !!known?.ok;

  return { isReady, readyNow, ensure, auto, pdfOf, zipFiles, forget: () => { seen.clear(); known = null; } };
}
