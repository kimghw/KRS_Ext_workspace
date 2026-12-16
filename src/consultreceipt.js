// 회신 원본은 이 PC에서만 연다. mailtrack이 서류별로 추린 단서만 CLI에 맡긴다.
import { OCR_MIN_CONF, usable } from '../doctext/core.js';
import { askClaude } from './llm.js';
import { DRAFT_KEY } from './gongmun.js';

export async function readConsultText({ name, bytes }, engines) {
  const { pdfText, pdfPageImages, ocrImages } = engines || await import('../doctext/browser.js');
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
  expert: (address) => consultExpert(address),
};
