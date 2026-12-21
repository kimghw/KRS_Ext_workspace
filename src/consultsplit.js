// 자문 파일 하나를 Part 1 · Part 2 … 로 나누고 Part 마다 표지를 붙인다(2026-12-22 사용자 지정: "자문 제공받은 파일은 2가지 이상으로 자문 내역을 분리해서
// part1, part2 로 분리할 수 있도록 해줘 cladue cli 이용해서 opus 이용해서 표지까지 만들어 주도록 해줘").
//
//   1) 재료(splitSource) — PDF 는 그대로, 워드·한글·파워포인트는 로컬 다리의 LibreOffice 로 PDF 로(src/wordpdf.js officeToPdf). 쪽마다의 글자 층(doctext/browser.js pdfAllText).
//   2) 나눌 자리 — Claude(consultSplit — 로컬 CLI 면 Opus)에게 쪽마다의 머리 줄과 앞 몇 쪽의 글(splitInput)을 주고, 답을 planSplit 이 Part 마다의 쪽 범위와 표지 글로 맞춘다.
//   3) 짓기(buildParts) — Part 마다 표지 한 쪽(drawCover — 캔버스로 그린 그림) + 원문의 그 쪽들을 새 PDF 로(pdf-lib). 원문에 인쇄된 쪽 번호는 그대로 남는다.
//      원문 맨 앞의 표지(plan.cover 쪽)는 Part 마다의 새 표지가 대신하고, 요약·목차 같은 앞부분은 Part 1 에 든다.
// 줄·건을 고치는 것은 src/consult.js splitWork, 화면은 gmconsultbox.js(건 줄의 `Part 로 나누기`).
// 가져오기만으로는 chrome·DOM 을 만지지 않는다 — 엔진(PDF 바꾸기·글자 층·pdf-lib·캔버스)은 부를 때 가져오거나 주입한다.

import { tuneOf } from './tasktune.js';
import { baseName, bodyPart, reportName } from './consult.js';

const INPUT_MAX = tuneOf('consultSplit').inputMax;
/** 표지·목차를 읽으라고 통째로 주는 앞 쪽 수와 한 쪽의 글자. */
const FRONT_PAGES = 4;
const FRONT_EACH = 2500;
/** 나눌 수 있는 Part 수 — 고르는 칸(2~6)과 Claude 가 정하게 하는 것(0). */
export const SPLIT_COUNTS = [2, 3, 4, 5, 6];
/** 다리의 LibreOffice 로 PDF 로 바꿔 나눌 수 있는 형식(native/topdf.mjs OFFICE 가운데 문서). */
const OFFICE = /\.(docx|docm|doc|rtf|odt|hwp|hwpx|pptx|ppt|odp)$/i;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length <= n ? s : `${s.slice(0, Math.max(0, n - 1))}…`);

/** 나눌 수 있는 파일인가 — PDF, 또는 다리가 PDF 로 바꾸는 문서. */
export const splittable = (name) => /\.pdf$/i.test(String(name || '')) || OFFICE.test(String(name || ''));

/** Part 파일 이름 — "보고서 제목 (Part 1).pdf". 원문이 "[자문4] 본문 - 제목.docx" 꼴이면 제목만 쓴다(자문 번호는 건의 차례로 다시 붙는다). */
export function partPdfName(name, no) {
  return `${bodyPart(name)?.label || reportName(name) || '자문 파일'} (Part ${no}).pdf`;
}

/** 쪽 하나의 머리 줄 — 글자 수 · 첫 세 줄 · 끝 줄(인쇄된 쪽 번호로 보이면). */
function pageHead(text, max) {
  const rows = String(text || '').split('\n').map(clean).filter(Boolean);
  if (!rows.length) return '(글자 없음)';
  const size = rows.join('').length;
  const tail = rows.length > 3 && rows.at(-1).length <= 12 ? ` · 끝줄 ${rows.at(-1)}` : '';
  return clip(`${size}자 · ${rows.slice(0, 3).map((r) => clip(r, 70)).join(' / ')}${tail}`, max);
}

/**
 * Claude 에게 줄 글 — 첫 줄 JSON({ file, pages, parts: 수 | "auto" }), 앞 몇 쪽의 글(표지·목차), 쪽마다의 머리 줄. 작업의 입력 한도 안으로 쪽마다의 몫을 줄인다.
 * @param {{ name?: string, pages: string[], total?: number, want?: number }} src want 0 이면 Claude 가 수를 정한다
 */
export function splitInput({ name = '', pages = [], total = pages.length, want = 2 } = {}) {
  const head = JSON.stringify({ file: baseName(name), pages: total, parts: want > 0 ? want : 'auto' });
  const front = pages.slice(0, FRONT_PAGES).map((p, i) => `[PDF ${i + 1}쪽]\n${clip(String(p || '').trim(), FRONT_EACH)}`).join('\n\n');
  const lead = `## 쪽마다 머리 줄(전체 ${total}쪽${pages.length < total ? ` — 글자를 읽은 것은 ${pages.length}쪽까지` : ''})`;
  const room = INPUT_MAX - head.length - front.length - lead.length - 64;
  const each = Math.max(48, Math.floor(room / Math.max(1, pages.length)) - 14);
  const body = pages.map((p, i) => `[PDF ${i + 1}쪽] ${pageHead(p, each)}`).join('\n');
  return [head, '', '## 앞 쪽 글(표지·목차)', front, '', lead, body.slice(0, Math.max(0, room))].join('\n');
}

/**
 * Claude 의 답(consultSplit 구조)을 나눌 자리로 맞춘다 — Part 1 은 원문 표지 다음 쪽부터, Part 마다 다음 Part 앞 쪽까지(마지막은 끝 쪽까지).
 * 쪽이 차례대로가 아니거나 끝 쪽을 넘으면 던진다(나눈 것을 쓰지 않는다).
 * @param {object} data structure 를 지난 답
 * @param {{ total: number, want?: number }} opts total 은 원문 PDF 의 쪽 수, want 는 청한 Part 수(0 은 Claude 가 정함)
 * @returns {{ title: string, subtitle: string, issuer: string, issued: string, cover: number, total: number,
 *   parts: { no: number, from: number, to: number, scope: string, contents: string[], summary: string, topic: string }[], notes: string[] }}
 */
export function planSplit(data, { total = 0, want = 0 } = {}) {
  const d = data && typeof data === 'object' ? data : {};
  const rows = (Array.isArray(d.parts) ? d.parts : []).filter((p) => p && Number.isInteger(p.from));
  const title = clean(d.title);
  if (!title) throw new Error('Claude 가 보고서 제목을 주지 않았습니다');
  if (rows.length < 2) throw new Error('Claude 가 두 Part 이상으로 나누지 않았습니다 — 다시 나눠 보세요');
  if (!Number.isInteger(total) || total < 2) throw new Error('나눌 쪽이 모자랍니다');
  const cover = Number.isInteger(d.cover) ? Math.min(Math.max(d.cover, 0), 3) : 0;
  // 앞부분(요약·목차)은 Part 1 에 — Part 1 은 늘 원문 표지 바로 다음 쪽부터다.
  const starts = rows.map((p, i) => (i === 0 ? cover + 1 : p.from));
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] > total || (i && starts[i] <= starts[i - 1])) {
      throw new Error(`Claude 가 나눈 쪽이 맞지 않습니다(${rows.map((p) => p.from).join('·')}쪽, 전체 ${total}쪽) — 다시 나눠 보세요`);
    }
  }
  const lines = (s) => String(s ?? '').split(/\r?\n/).map((x) => clean(x).replace(/^[-·•*]\s*/, '')).filter(Boolean).slice(0, 12);
  const parts = rows.map((p, i) => ({
    no: i + 1, from: starts[i], to: i + 1 < starts.length ? starts[i + 1] - 1 : total,
    scope: clean(p.scope), contents: lines(p.contents), summary: clean(p.summary), topic: clean(p.topic),
  }));
  const notes = [];
  if (want > 0 && parts.length !== want) notes.push(`${want}개를 청했지만 Claude 가 ${parts.length}개로 나눴습니다`);
  return { title, subtitle: clean(d.subtitle), issuer: clean(d.issuer), issued: clean(d.issued), cover, total, parts, notes };
}

/**
 * 나눌 재료 — 원문(PDF, 아니면 다리로 바꾼 PDF)과 쪽마다의 글. 글자 층이 없는 PDF(스캔본)는 나눌 자리를 읽지 못하니 던진다.
 * @param {{ name: string, bytes: Uint8Array }} file
 * @param {{ toPdf?: (files: {name: string, bytes: Uint8Array}[]) => Promise<({ok: boolean, pdf?: Uint8Array, error?: string})[]>,
 *   pdfText?: (bytes: Uint8Array) => Promise<{pages: string[], total: number}>, progress?: (text: string) => void }} [deps]
 */
export async function splitSource({ name, bytes }, { toPdf, pdfText, progress = () => {} } = {}) {
  let pdf = bytes;
  if (!/\.pdf$/i.test(name)) {
    if (!OFFICE.test(name)) throw new Error('PDF·워드·한글·파워포인트 파일만 나눌 수 있습니다');
    progress('PDF 로 바꾸는 중(로컬 다리 · LibreOffice)');
    const convert = toPdf || (await import('./wordpdf.js')).officeToPdf;
    const [made] = await convert([{ name, bytes }]);
    if (!made?.ok || !made.pdf?.length) throw new Error(`PDF 로 바꾸지 못했습니다 — ${made?.error || '다리가 답하지 않았습니다'}`);
    pdf = made.pdf;
  }
  progress('쪽마다 글자 읽는 중');
  const read = pdfText || (async (b) => (await import('../doctext/browser.js')).pdfAllText(b, { maxPages: 1000 }));
  // pdf.js 가 바이트를 넘겨받아 비울 수 있으니 사본을 준다.
  const { pages, total } = await read(pdf.slice());
  if (!pages.some((p) => clean(p).length > 20)) throw new Error('글자를 읽을 수 없는 PDF(스캔본)라 나눌 자리를 찾지 못했습니다');
  return { pdf, pages, total: total || pages.length };
}

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

/**
 * Part 마다의 PDF — 표지 한 쪽(drawCover 가 그린 PNG, 크기는 그 Part 첫 쪽의 세로 꼴) + 원문의 from~to 쪽.
 * @param {Uint8Array} pdf 원문 PDF
 * @param {ReturnType<typeof planSplit>} plan
 * @param {{ name?: string, drawCover?: (o: object) => Promise<Uint8Array>, pdfLib?: object }} [deps] drawCover 가 없으면 캔버스(canvasCover)
 * @returns {Promise<{ no: number, name: string, bytes: Uint8Array, pages: number, from: number, to: number }[]>}
 */
export async function buildParts(pdf, plan, { name = '', drawCover = canvasCover, pdfLib } = {}) {
  const { PDFDocument } = pdfLib || (await import('../vendor/pdf-lib.esm.min.js'));
  let src;
  try {
    src = await PDFDocument.load(pdf, { ignoreEncryption: false });
  } catch (e) {
    throw new Error(/encrypt/i.test(String(e?.message || e)) ? '암호가 걸린 PDF 는 나누지 못합니다' : `PDF 를 열지 못했습니다 — ${e?.message || e}`);
  }
  const count = src.getPageCount();
  const out = [];
  for (const part of plan.parts) {
    const from = Math.min(part.from, count);
    const to = Math.min(part.to, count);
    if (to < from) continue;
    const doc = await PDFDocument.create();
    let { width, height } = src.getPage(from - 1).getSize();
    if (width > height) [width, height] = [height, width];
    const png = await drawCover({ plan, part, width, height, name });
    const img = await doc.embedPng(png);
    doc.addPage([width, height]).drawImage(img, { x: 0, y: 0, width, height });
    for (const page of await doc.copyPages(src, range(from - 1, to - 1))) doc.addPage(page);
    doc.setTitle(`${plan.title} (Part ${part.no})`);
    doc.setSubject(part.scope || '');
    doc.setCreator('KRS WORKSPACE — 자문 파일 Part 나누기');
    const bytes = await doc.save();
    out.push({ no: part.no, name: partPdfName(name, part.no), bytes, pages: to - from + 2, from, to });
  }
  return out;
}

/* ------------------------------------------------------------ 표지 그리기(브라우저 캔버스) */

const FONT = '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const INK = '#111827';
const MUTED = '#4b5563';
const FAINT = '#9ca3af';
const ACCENT = '#1f4e9a';

/** 글을 너비 안의 줄들로 — 띄어쓰기에서 먼저 끊고, 한 낱말이 넘치면 글자에서. max 줄을 넘으면 마지막 줄 끝을 … 로. */
function wrap(g, text, width, max) {
  const out = [];
  let line = '';
  let cut = false;
  for (const ch of String(text || '')) {
    const next = line + ch;
    if (g.measureText(next).width <= width || !line) { line = next; continue; }
    const at = line.lastIndexOf(' ');
    if (at > line.length * 0.5) {
      out.push(line.slice(0, at));
      line = line.slice(at + 1) + ch;
    } else {
      out.push(line);
      line = ch.trim() ? ch : '';
    }
    if (out.length >= max) { cut = true; break; }
  }
  if (!cut && line.trim()) out.push(line);
  if (out.length > max) { out.length = max; cut = true; }
  if (cut && out.length) {
    let last = out[out.length - 1];
    while (last && g.measureText(`${last}…`).width > width) last = last.slice(0, -1);
    out[out.length - 1] = `${last.trimEnd()}…`;
  }
  return out.map((s) => s.trim());
}

/**
 * Part 표지 한 쪽을 PNG 로 — 보고서 제목·부제, PART n / 전체, 수록 범위, 수록 내용(장 제목), 요약, 기관·연월, 원문의 쪽 범위.
 * 캔버스가 있는 곳(사이드 패널)에서만 된다 — 검사는 drawCover 를 주입한다.
 */
export async function canvasCover({ plan, part, width, height, name = '' }, doc = globalThis.document) {
  if (!doc?.createElement) throw new Error('표지를 그릴 캔버스가 없습니다');
  const scale = 2.5;
  const W = Math.round(width * scale);
  const H = Math.round(height * scale);
  const canvas = doc.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('표지를 그릴 캔버스가 없습니다');
  const u = W / 100;
  const left = 12 * u;
  const inner = W - 24 * u;
  const text = (s, x, y, font, color, align = 'left') => { g.font = font; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, W, H);
  g.fillStyle = ACCENT;
  g.fillRect(0, 0, W, 1.6 * u);
  g.textBaseline = 'alphabetic';
  let y = 14 * u;
  text('자문 대상 보고서', left, y, `600 ${2.2 * u}px ${FONT}`, FAINT);
  // 제목·부제
  y += 9 * u;
  g.font = `700 ${4.6 * u}px ${FONT}`;
  for (const row of wrap(g, plan.title, inner, 4)) { text(row, left, y, g.font, INK); y += 6.4 * u; }
  if (plan.subtitle) {
    g.font = `400 ${2.8 * u}px ${FONT}`;
    for (const row of wrap(g, plan.subtitle, inner, 2)) { text(row, left, y, g.font, MUTED); y += 4 * u; }
  }
  // PART n / 전체
  y = Math.max(y + 8 * u, H * 0.4);
  g.strokeStyle = '#e5e7eb';
  g.lineWidth = Math.max(1, 0.25 * u);
  g.beginPath(); g.moveTo(left, y - 9 * u); g.lineTo(W - left, y - 9 * u); g.stroke();
  g.font = `800 ${9 * u}px ${FONT}`;
  const badge = `PART ${part.no}`;
  text(badge, left, y, g.font, ACCENT);
  const after = left + g.measureText(badge).width + 2 * u;
  text(`/ ${plan.parts.length}`, after, y, `500 ${4 * u}px ${FONT}`, FAINT);
  // 수록 범위
  y += 7 * u;
  g.font = `700 ${3.6 * u}px ${FONT}`;
  for (const row of wrap(g, part.scope || `${part.from}~${part.to}쪽`, inner, 2)) { text(row, left, y, g.font, INK); y += 5 * u; }
  // 수록 내용 · 요약 — 아래 기관 줄 위까지만.
  const floor = H - 22 * u;
  if (part.contents.length && y + 6 * u < floor) {
    y += 3 * u;
    text('수록 내용', left, y, `600 ${2 * u}px ${FONT}`, FAINT);
    y += 4 * u;
    g.font = `400 ${2.4 * u}px ${FONT}`;
    const top = y - 3 * u;
    for (const c of part.contents) {
      if (y > floor - 12 * u) break;
      const [row] = wrap(g, c, inner - 3 * u, 1);
      text(row, left + 3 * u, y, g.font, INK);
      y += 3.6 * u;
    }
    g.fillStyle = ACCENT;
    g.fillRect(left, top, 0.6 * u, y - top - 2.2 * u);
  }
  if (part.summary && y + 6 * u < floor) {
    y += 3 * u;
    g.font = `400 ${2.2 * u}px ${FONT}`;
    const room = Math.max(1, Math.min(5, Math.floor((floor - y) / (3.4 * u))));
    for (const row of wrap(g, part.summary, inner, room)) { text(row, left, y, g.font, MUTED); y += 3.4 * u; }
  }
  // 기관 · 연월 · 원문 쪽 범위
  const mid = W / 2;
  if (plan.issuer) text(plan.issuer, mid, H - 14 * u, `600 ${2.8 * u}px ${FONT}`, INK, 'center');
  if (plan.issued) text(plan.issued, mid, H - 10 * u, `400 ${2.3 * u}px ${FONT}`, MUTED, 'center');
  g.font = `400 ${1.7 * u}px ${FONT}`;
  const [foot] = wrap(g, `원문 PDF ${part.from}~${part.to}쪽${name ? ` · ${baseName(name)}` : ''}`, W - 16 * u, 1);
  text(foot, mid, H - 5 * u, g.font, FAINT, 'center');
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('표지를 그리지 못했습니다'))), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
