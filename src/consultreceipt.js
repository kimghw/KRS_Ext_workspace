// 회신 원본은 이 PC에서만 연다. mailtrack이 서류별로 추린 단서만 CLI에 맡긴다.
import { OCR_MIN_CONF, usable } from '../doctext/core.js';
import { askClaude } from './llm.js';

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
