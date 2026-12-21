// 회신 원본은 이 PC에서만 연다. mailtrack이 서류별로 추린 단서만 CLI에 맡긴다.
import { OCR_MIN_CONF, usable } from '../doctext/core.js';
import { askClaude } from './llm.js';
import { DRAFT_KEY } from './gongmun.js';

/**
 * 자문 회신 첨부 하나의 글자(PDF 글자 층 · 사본 쪽 OCR). sign 을 달라고 하면(mailtrack/evidence.js — PDF 만) { text, sign } 으로 — sign 은 자문의견서 서명란에
 * 서명이 있는가(true·false, 서명란을 찾지 못하면 null — signatureMark). 서명 값·그림은 돌려주지 않고 글에도 섞지 않는다(PDF 본문에 같은 글을 넣어 속일 수 없게 값으로 따로).
 */
export async function readConsultText({ name, bytes, sign = false }, engines) {
  const eng = engines || await import('../doctext/browser.js');
  const text = await readText(name, bytes, eng);
  if (!sign) return text;
  if (!/\.pdf$/i.test(name) || typeof eng.pdfLayout !== 'function') return { text, sign: null };
  const pages = await Promise.resolve().then(() => eng.pdfLayout(bytes)).catch(() => null);
  if (!pages) return { text, sign: null };
  let mark = null, copies = null;
  try { mark = signatureMark(pages); } catch { mark = null; }
  try { copies = copyMarks(pages); } catch { copies = null; }
  // 증빙서류 쪽의 사본 그림(copyMarks)은 이름표가 있는 PDF 에서만 붙인다 — 의견서 PDF 의 답은 지금처럼 { text, sign }.
  return copies && (copies.id !== null || copies.bank !== null) ? { text, sign: mark, copies } : { text, sign: mark };
}

/** 사본으로 치는 그림의 짧은 변의 아래 한도(pt) — 서명 그림(칸 안 43pt 안팎)·도장·글자 그림은 빼고, 신분증(한 변 150pt 안팎)·통장 사본은 넘는다. */
const COPY_MIN = 60;
/** 이름표 앞의 글머리표 — '■ 신분증 사본' 처럼. */
const BULLET = /^[■□●○▪▫◆◇•·※*-]+/u;

/**
 * 지급 서류 PDF 의 증빙서류 쪽에 신분증·통장 사본 그림이 붙어 있는가(2026-12-21 — 백준식 위원의 지급 서류 PDF 3쪽 '■ 신분증 사본'·'■ 통장 사본' 이름표 아래에
 * 그림이 한 장씩 있는데 글자(OCR)로 번호를 읽지 못해 둘 다 미수신이던 것. 사용자 지정: "수신한 파일들중 수신된게 있는지 확인하면 되는데").
 * 같은 줄의 조각을 이은 글이 '신분증 사본'·'통장 사본' 으로 시작하는 짧은 줄을 이름표로 보고, 그 아래(다음 이름표 또는 쪽 끝까지)에 짧은 변이 COPY_MIN 을 넘는 그림이
 * 있으면 true, 없으면 false, 이름표가 없으면 null. 그림의 내용은 보지 않고 보내지도 않는다 — 무엇이 붙었는지는 사람이 미리보기로 본다.
 * @param {{texts:{str:string,x:number,y:number,w:number,h:number}[], images:{x:number,y:number,w:number,h:number}[]}[]} pages doctext/browser.js pdfLayout(y 는 위로 큰 PDF 좌표)
 * @returns {{id:boolean|null, bank:boolean|null}}
 */
export function copyMarks(pages) {
  const out = { id: null, bank: null };
  for (const page of Array.isArray(pages) ? pages : []) {
    const texts = (Array.isArray(page?.texts) ? page.texts : []).filter(t => Number.isFinite(t?.y));
    const images = Array.isArray(page?.images) ? page.images : [];
    const rows = [];
    for (const t of [...texts].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const row = rows.find(r => Math.abs(r.y - t.y) <= Math.max(4, (t.h || 10) * 0.6));
      if (row) row.parts.push(t);
      else rows.push({ y: t.y, parts: [t] });
    }
    const labels = rows.flatMap(r => {
      const line = compact(r.parts.sort((a, b) => a.x - b.x).map(p => p.str).join('')).replace(BULLET, '');
      if (line.length > 40) return [];
      return /^신분증사본/.test(line) ? [{ key: 'id', y: r.y }] : /^통장사본/.test(line) ? [{ key: 'bank', y: r.y }] : [];
    });
    for (const label of labels) {
      const floor = Math.max(0, ...labels.filter(o => o.y < label.y).map(o => o.y));
      const has = images.some(i => Math.min(i.w, i.h) >= COPY_MIN && i.y + i.h / 2 < label.y && i.y + i.h / 2 > floor);
      out[label.key] = out[label.key] === true || has;
    }
  }
  return out;
}

const compact = s => String(s || '').replace(/\s+/g, '');
/** 서명 칸에 든 것으로 치지 않는 글자 — 서명란의 안내(인)·(서명)만 있으면 빈 칸이다(DOCX 의 evidence.js formFields 와 같은 셈). */
const signText = s => /\p{L}/u.test(compact(s).replace(/\(?(?:인|서명|印)\)?/g, ''));
/** 그린 서명으로 치는 그림의 긴 변의 아래 한도(pt) — 글꼴에 없는 글자를 그림으로 그린 것(글자 크기 정사각형, 서명 칸에서는 12pt 안팎)은 빼고, 서명 그림(칸 201×51 안 189×43 에 맞춘 것)은 넘는다. */
const INK_MIN = 16;

/**
 * 자문의견서 PDF(공문 탭의 자문의견서 양식이 만든 것 — recipes/gongmun/…/consult/opinion/review.js reportPdf)의 서명란에 서명이 있는가.
 * 점수 요약 쪽의 '자문위원 성명 | 이름 | 서명 | 칸' 줄에서 '서명' 이름표 오른쪽 칸(가로 240pt · 위아래 30pt 안)에 그림(한 변 INK_MIN 넘음)이나 (인)이 아닌 글자가 있으면 true,
 * 없으면 false. 그 줄을 찾지 못한 PDF(스캔본·다른 양식)는 null — 지금처럼 '서명 확인 불가' 로 남는다(2026-12-18 fable·astra 와 정함 — 이 PC 에서 재고 그림은 보내지 않는다).
 * @param {{texts:{str:string,x:number,y:number,w:number,h:number}[], images:{x:number,y:number,w:number,h:number}[]}[]} pages doctext/browser.js pdfLayout
 * @returns {boolean|null}
 */
export function signatureMark(pages) {
  for (const page of Array.isArray(pages) ? pages : []) {
    const texts = Array.isArray(page?.texts) ? page.texts : [];
    const images = Array.isArray(page?.images) ? page.images : [];
    for (const label of texts.filter(t => compact(t.str) === '서명')) {
      const row = t => Math.abs(t.y - label.y) <= Math.max(4, (label.h || 10) * 0.6);
      // 같은 줄의 왼쪽 조각을 이어 '자문위원 성명' 이 있어야 우리 양식이다 — pdf.js 는 빈칸에서 조각을 나눈다('자문위원' · '성명', node 의 pdf.js 로 잼).
      const before = texts.filter(t => t !== label && row(t) && t.x < label.x).sort((a, b) => a.x - b.x).map(t => compact(t.str)).join('');
      if (!before.includes('자문위원성명')) continue;
      const left = label.x + (label.w || 0);
      const inside = (x, y, w, h) => x + w / 2 > left && x + w / 2 < left + 240 && Math.abs(y + h / 2 - label.y) <= 30;
      const ink = images.some(i => Math.max(i.w, i.h) >= INK_MIN && inside(i.x, i.y, i.w, i.h));
      const typed = texts.some(t => t !== label && inside(t.x, t.y, t.w || 0, 0) && signText(t.str));
      return ink || typed;
    }
  }
  return null;
}

async function readText(name, bytes, { pdfText, pdfPageImages, ocrImages }) {
  let images = [bytes];
  let text = '';
  if (/\.pdf$/i.test(name)) {
    const { pages } = await pdfText(bytes);
    text = pages.join('\n').trim();
    const needsOcr = page => !usable(page) || /(?:신분증|통장)\s*사본/.test(page);
    if (!pages.some(needsOcr)) return text;
    // 글자 층이 없는 사본이 지급 서류의 다른 쪽에 붙어 있을 수도 있다.
    try {
      images = (await pdfPageImages(bytes)).filter((_, i) => needsOcr(pages[i]));
    } catch {
      return text;
    }
  }
  if (!images.length) return text;
  const scans = await ocrImages(images).catch(() => []);
  return [text, ...scans.filter(s => s.confidence >= OCR_MIN_CONF).map(s => s.text)].join('\n').trim();
}

export async function askConsultReceipt(input) {
  const result = await askClaude('consultReceipt', input, { useNative: true });
  if (!result.data || result.via !== 'cli' || result.notes.length) throw new Error('Claude CLI의 서류 확인 결과를 읽지 못했습니다.');
  return result.data;
}

/**
 * 자문 카드에 적힌 위원 — 메일 탭의 자문 서류 합본 이름(전문가자문의견서_성명_소속)에 쓴다. 받는 주소로 찾고, 없으면 null.
 * 공문 탭이 저장한 자문 카드들(gongmunDraft 의 consult · consultOthers)의 위원 목록(consult.experts)과 자문 건 표(draft.cases)를 본다.
 */
export async function consultExpert(address, storage = globalThis.chrome?.storage?.local) {
  const key = String(address || '').trim().toLowerCase();
  if (!key || !storage?.get) return null;
  const kept = (await storage.get(DRAFT_KEY))?.[DRAFT_KEY] || {};
  const works = [kept.consult, ...(Array.isArray(kept.consultOthers) ? kept.consultOthers : [])];
  const mails = (s) => String(s || '').toLowerCase().match(/[^\s<>,;"'()]+@[^\s<>,;"'()]+/g) || [];
  let found = null;
  for (const w of works) {
    const people = [...(Array.isArray(w?.consult?.experts) ? w.consult.experts : []), ...(Array.isArray(w?.draft?.cases) ? w.draft.cases : [])];
    for (const p of people) {
      if (!p || !mails(p.email).includes(key) || !String(p.name || '').trim()) continue;
      const hit = { name: String(p.name).trim(), org: String(p.org || '').trim() };
      if (hit.org) return hit;
      found ||= hit;
    }
  }
  return found;
}

/**
 * 메일 탭의 자문 서류 합본(mailtrack/consultbundle.js)에 꽂는 것 — PDF 묶기(src/pdf.js), 워드 → PDF(src/wordpdf.js — 이 PC 의 Word, 로컬 다리), 위원의 성명·소속.
 * 합본은 언제나 PDF 다(2026-12-16 사용자 지정: "최종은 PDF로 출력해서 주도록 해줘,"). 쓸 때 불러온다.
 */
export const consultBundleDeps = {
  buildPdf: async (files, opts) => (await import('./pdf.js')).buildPdf(files, opts),
  toPdf: async (files) => (await import('./wordpdf.js')).wordToPdf(files),
  // 받은 첨부를 PDF 로 저장(2026-12-20 — mailtrack/pdfs.js): 다리의 LibreOffice 실행 환경이 있는가 · 문서 → PDF(파일마다) · 그림 → PDF(브라우저).
  officeReady: async () => (await import('./wordpdf.js')).officeReady(),
  officePdf: async (files) => (await import('./wordpdf.js')).officeToPdf(files),
  imagePdf: async (file) => (await (await import('./pdf.js')).buildPdf([file], { title: String(file?.name || '') })).bytes,
  expert: (address) => consultExpert(address),
};
