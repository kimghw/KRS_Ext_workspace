// 자문 세부내역 PDF — 자문 공문 본문의 표에서 뺀 자문위원 × 대상 보고서를 A4 PDF 한 파일로 만든다(2026-12-19 사용자 지정: "공문 내용에 자문 세부내역을
// 넣지 말고 저건 PDF 첨부파일로 넣도록 하고 각 위원별 자문 건수 및 비용/소속/직위 정도만 테이블로 넣도록 해줘").
//
// 표의 값은 src/gongmun.js consultDetail 이 준다(위원마다 연번·성명·소속·직위와 맡은 보고서·자문료). pdf-lib 의 기본 글꼴에는 한글이 없어(src/pdf.js
// 머리말) 쪽마다 캔버스에 그려 PNG 로 만들고 buildPdf 로 묶는다 — 글자는 그림이라 PDF 에서 검색되지 않는다.
//
//   layoutDetail  — 그릴 것(칸·글)을 쪽마다 정한다. 글 너비를 재는 measure 만 받으므로 캔버스 없이 검사한다.
//   detailPdf     — layoutDetail 대로 캔버스(OffscreenCanvas)에 그려 PDF 바이트로.
//
// 꼴: 첫 쪽 맨 위에 제목(자문 세부내역)과 과제명·자문주제·자문일자, 그 밑에 표. 표 머리는 쪽마다 다시 서고, 한 위원의 줄은 앞 네 칸(연번·자문위원·소속·직위)을
// 합쳐 그린다(공문 본문 미리보기의 묶은 표와 같은 꼴). 위원의 줄이 다음 쪽으로 넘어가면 그 쪽에서 앞 네 칸을 다시 쓴다. 맨 끝에 합계 줄(건수·자문료).

import { buildPdf } from './pdf.js';

/** A4 를 150dpi 로 — 1240 × 1754 px. */
export const PAGE = { width: 1240, height: 1754, margin: 72 };
const FONT = '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const SIZE = { title: 32, info: 19, cell: 18, foot: 15 };
const LINE = 26;
const PAD = { x: 10, y: 9 };
/** 표 칸의 너비 몫 — 연번 · 자문위원 · 소속 · 직위 · 대상 보고서 · 자문료. */
const COLS = [0.06, 0.11, 0.18, 0.09, 0.41, 0.15];
const ALIGN = ['center', 'center', 'center', 'center', 'left', 'right'];
const HEAD_FILL = '#f2f2f2';

/** 한 칸에 들어갈 줄들 — 빈칸에서 끊고, 한 낱말이 칸보다 길면 글자에서 끊는다. */
export function wrapText(text, width, measure) {
  const out = [];
  for (const para of String(text ?? '').split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/).filter((w) => w !== '')) {
      const next = line + word;
      if (measure(next) <= width) { line = next; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = /^\s+$/.test(word) ? '' : word;
      // 한 낱말이 칸보다 길면 글자 단위로 자른다.
      while (measure(line) > width && line.length > 1) {
        let cut = line.length - 1;
        while (cut > 1 && measure(line.slice(0, cut)) > width) cut--;
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    out.push(line.trimEnd());
  }
  return out.length ? out : [''];
}

/**
 * 쪽마다 그릴 것. ops 는 { t: 'box', x, y, w, h, fill? } · { t: 'text', x, y, w, h, lines, align, size, bold? } 이다(글은 칸 안에서 세로 가운데).
 * @param {ReturnType<import('./gongmun.js').consultDetail>} detail
 * @param {(text: string, size: number, bold: boolean) => number} measure 글의 너비(px)
 * @returns {{width: number, height: number, ops: object[]}[]}
 */
export function layoutDetail(detail, measure) {
  const { width: W, height: H, margin: M } = PAGE;
  const inner = W - M * 2;
  const bottom = H - M - 30;   // 쪽 번호 자리
  const widths = COLS.map((r) => Math.floor(inner * r));
  widths[widths.length - 1] = inner - widths.slice(0, -1).reduce((a, b) => a + b, 0);
  const xs = widths.reduce((acc, w, i) => [...acc, acc[i] + w], [M]);
  const fit = (text, col, bold = false) => wrapText(text, widths[col] - PAD.x * 2, (s) => measure(s, SIZE.cell, bold));
  const tall = (lines) => lines * LINE + PAD.y * 2;

  const pages = [];
  let ops = null;
  let y = 0;
  const cell = (col, top, h, text, { span = 1, bold = false, fill = '', align = ALIGN[col] } = {}) => {
    const w = xs[col + span] - xs[col];
    const lines = wrapText(text, w - PAD.x * 2, (s) => measure(s, SIZE.cell, bold));
    ops.push({ t: 'box', x: xs[col], y: top, w, h, ...(fill ? { fill } : {}) });
    ops.push({ t: 'text', x: xs[col] + PAD.x, y: top, w: w - PAD.x * 2, h, lines, align, size: SIZE.cell, bold });
  };
  const headRow = () => {
    const h = tall(Math.max(...detail.head.map((t, i) => fit(t, i, true).length)));
    detail.head.forEach((t, i) => cell(i, y, h, t, { bold: true, fill: HEAD_FILL, align: 'center' }));
    y += h;
  };
  const newPage = () => {
    ops = [];
    pages.push({ width: W, height: H, ops });
    y = M;
    if (pages.length === 1) {
      const title = String(detail.title || '자문 세부내역');
      ops.push({ t: 'text', x: M, y, w: inner, h: SIZE.title + 14, lines: [title], align: 'center', size: SIZE.title, bold: true });
      y += SIZE.title + 34;
      for (const [k, v] of detail.info || []) {
        const lines = wrapText(`${k} : ${v}`, inner, (s) => measure(s, SIZE.info, false));
        ops.push({ t: 'text', x: M, y, w: inner, h: lines.length * LINE, lines, align: 'left', size: SIZE.info });
        y += lines.length * LINE + 4;
      }
      y += 18;
    }
    headRow();
  };
  newPage();

  for (const g of detail.groups || []) {
    const who = [String(g.no), g.name, g.org, g.title];
    const whoTall = tall(Math.max(...who.map((t, i) => fit(t, i).length)));
    const rows = g.items.map((it) => ({ it, h: tall(Math.max(fit(it.report, 4).length, fit(it.fee, 5).length)) }));
    // 한 위원의 줄을 다 합쳐도 앞 네 칸보다 낮으면 마지막 줄을 늘린다.
    const short = whoTall - rows.reduce((n, r) => n + r.h, 0);
    if (short > 0) rows.at(-1).h += short;
    let start = y;
    const flush = () => { if (y > start) who.forEach((t, i) => cell(i, start, y - start, t)); };
    for (const r of rows) {
      if (y + r.h > bottom && y > start) { flush(); newPage(); start = y; }
      else if (y + r.h > bottom) { newPage(); start = y; }
      cell(4, y, r.h, r.it.report);
      cell(5, y, r.h, r.it.fee);
      y += r.h;
    }
    flush();
  }

  const totalH = tall(1);
  if (y + totalH > bottom) newPage();
  cell(0, y, totalH, '합계', { span: 4, bold: true, align: 'center' });
  cell(4, y, totalH, `${detail.count || 0}건`, { bold: true, align: 'center' });
  cell(5, y, totalH, detail.total || '', { bold: true });
  y += totalH;

  if (pages.length > 1) {
    pages.forEach((p, i) => p.ops.push({ t: 'text', x: M, y: H - M - 10, w: inner, h: SIZE.foot + 6, lines: [`${i + 1} / ${pages.length}`], align: 'center', size: SIZE.foot }));
  }
  return pages;
}

const fontOf = (size, bold) => `${bold ? 'bold ' : ''}${size}px ${FONT}`;

/** 쪽 하나를 캔버스에 그려 PNG 바이트로. */
async function drawPage(page, createCanvas) {
  const canvas = createCanvas(page.width, page.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, page.width, page.height);
  ctx.textBaseline = 'top';
  for (const op of page.ops) {
    if (op.t === 'box') {
      if (op.fill) { ctx.fillStyle = op.fill; ctx.fillRect(op.x, op.y, op.w, op.h); }
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(op.x, op.y, op.w, op.h);
      continue;
    }
    ctx.fillStyle = '#000000';
    ctx.font = fontOf(op.size, op.bold);
    // 표 칸은 layoutDetail 이 줄 높이 LINE 으로 잰 그대로, 제목·머리 글은 글자 크기에 맞춘다.
    const lead = op.size === SIZE.cell ? LINE : Math.round(op.size * 1.4);
    const top = op.y + Math.max((op.h - op.lines.length * lead) / 2, 0) + (lead - op.size) / 2;
    op.lines.forEach((line, i) => {
      const w = ctx.measureText(line).width;
      const x = op.align === 'center' ? op.x + (op.w - w) / 2 : op.align === 'right' ? op.x + op.w - w : op.x;
      ctx.fillText(line, x, top + i * lead);
    });
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  return new Uint8Array(await blob.arrayBuffer());
}

/** 파일 이름 — 자문세부내역.pdf(첨부 줄 이름에서 빈칸을 뺀 것). */
export const detailName = (label = '자문 세부내역') => `${String(label).replace(/\s+/g, '') || '자문세부내역'}.pdf`;

/**
 * 세부내역 PDF 를 만든다.
 * @param {ReturnType<import('./gongmun.js').consultDetail>} detail
 * @param {{createCanvas?: (w: number, h: number) => any, build?: typeof buildPdf}} [opts] 검사가 갈아 끼운다
 * @returns {Promise<{name: string, bytes: Uint8Array, pages: number}>}
 */
export async function detailPdf(detail, { createCanvas = (w, h) => new OffscreenCanvas(w, h), build = buildPdf } = {}) {
  if (!detail?.groups?.length) throw new Error('세부내역에 넣을 자문 건이 없습니다 — 자문위원과 대상 보고서를 먼저 정하세요.');
  const probe = createCanvas(10, 10).getContext('2d');
  const measure = (text, size, bold) => { probe.font = fontOf(size, bold); return probe.measureText(text).width; };
  const pages = layoutDetail(detail, measure);
  const files = [];
  for (const [i, page] of pages.entries()) files.push({ name: `page-${i + 1}.png`, type: 'image/png', bytes: await drawPage(page, createCanvas) });
  const { bytes } = await build(files, { title: detail.title });
  return { name: detailName(detail.title), bytes, pages: pages.length };
}
