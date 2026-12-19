// 한글 옛 형식(.hwp — HWP 5.x)을 이 PC 에서 읽는다: 본문 글자, 표의 '작성일'·'서명' 칸 오른쪽 칸에 든 것, 삽입된 그림(BinData).
// 자문 서류 확인(evidence.js)과 일반 메일의 받을 것 확인(asks.js)이 쓴다(2026-12-19 사용자 지정: "PDF 도 hwp도 docx 도 판별할 수 있게 해줘").
// 껍데기는 OLE 복합 문서(CFB)이고, 본문(BodyText/SectionN)·그림(BinData/BIN000N.*)은 대개 deflate(raw)로 눌러 둔다 — zipread.js 와 같은 웹 표준 DecompressionStream 으로 푼다.
// 회신 첨부는 남이 보낸 파일이다: 섹터 사슬의 고리·범위를 막고, 푼 크기의 합(maxBytes)으로 압축 폭탄을 막는다.
// 암호·DRM·배포용 문서는 본문이 암호화돼 있어 미리보기 글(PrvText — 앞부분만)만 읽는다(locked). 한글 3.0 이전 파일은 읽지 않는다.
// import 할 때는 아무것도 하지 않는다.

import { asBytes, isOle } from './zipread.js';

const MiB = 1024 * 1024;
const FREE = 0xffffffff;
const END = 0xfffffffe;
const NOT_HWP = '한글(hwp 5.x) 파일이 아닙니다.';
const BROKEN = '한글(hwp) 파일의 껍데기가 깨졌습니다.';
const compact = (s) => String(s || '').replace(/\s+/g, '');

/* ------------------------------------------------------------ OLE 복합 문서(CFB) */

/** 복합 문서의 흐름(stream)들 — 경로('BodyText/Section0') → { size, start }, read(path) 는 그 바이트. */
function openCfb(bytes) {
  const b = asBytes(bytes);
  if (b.length < 1024 || !isOle(b)) throw new Error(NOT_HWP);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const shift = dv.getUint16(0x1e, true);
  if (shift !== 9 && shift !== 12) throw new Error(BROKEN);
  const size = 1 << shift;
  if (dv.getUint16(0x20, true) !== 6) throw new Error(BROKEN);
  const MINI = 64;
  const sectors = Math.floor((b.length - size) / size) + ((b.length - size) % size ? 1 : 0);
  const sectorAt = (id) => {
    if (id >= sectors) throw new Error(BROKEN);
    const at = (id + 1) * size;
    return b.subarray(at, Math.min(at + size, b.length));
  };
  const u32 = (s, i) => (i * 4 + 4 <= s.length ? s[i * 4] | (s[i * 4 + 1] << 8) | (s[i * 4 + 2] << 16) | (s[i * 4 + 3] << 24) : FREE) >>> 0;

  // FAT 섹터 번호 — 머리의 109 칸, 넘치면 DIFAT 사슬.
  const nFat = dv.getUint32(0x2c, true);
  if (nFat > sectors) throw new Error(BROKEN);
  const fatIds = [];
  for (let i = 0; i < 109 && fatIds.length < nFat; i++) fatIds.push(dv.getUint32(0x4c + i * 4, true));
  let difat = dv.getUint32(0x44, true);
  for (let n = 0; fatIds.length < nFat && difat !== END && difat !== FREE; n++) {
    if (n > sectors) throw new Error(BROKEN);
    const s = sectorAt(difat);
    for (let i = 0; i < size / 4 - 1 && fatIds.length < nFat; i++) fatIds.push(u32(s, i));
    difat = u32(s, size / 4 - 1);
  }
  const per = size / 4;
  const fat = new Uint32Array(fatIds.length * per);
  fatIds.forEach((id, k) => {
    const s = sectorAt(id);
    for (let i = 0; i < per; i++) fat[k * per + i] = u32(s, i);
  });
  /** 사슬을 따라 섹터를 이어 붙인다 — 고리·범위 밖은 깨진 파일. len 이 있으면 그만큼만. */
  const follow = (start, len, table, unit, at) => {
    const out = [];
    let id = start;
    let total = 0;
    while (id !== END && (len == null || total < len)) {
      if (id >= table.length || out.length > table.length) throw new Error(BROKEN);
      out.push(at(id));
      total += unit;
      id = table[id];
    }
    const want = len == null ? total : len;
    if (total < want) throw new Error(BROKEN);
    const buf = new Uint8Array(want);
    let o = 0;
    for (const s of out) {
      if (o >= want) break;
      const piece = s.subarray(0, Math.min(s.length, want - o));
      buf.set(piece, o);
      o += piece.length;
    }
    return buf;
  };
  const big = (start, len) => follow(start, len, fat, size, sectorAt);

  // 디렉터리 — 128 바이트 칸. 이름은 UTF-16LE.
  const dir = big(dv.getUint32(0x30, true), null);
  const entries = [];
  const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
  for (let at = 0; at + 128 <= dir.length && entries.length < 4096; at += 128) {
    const nlen = Math.min(64, ddv.getUint16(at + 64, true));
    let name = '';
    for (let i = 0; i < nlen - 2 && i < 62; i += 2) {
      const c = ddv.getUint16(at + i, true);
      if (!c) break;
      name += String.fromCharCode(c);
    }
    entries.push({
      name, type: dir[at + 66], left: ddv.getUint32(at + 68, true), right: ddv.getUint32(at + 72, true), child: ddv.getUint32(at + 76, true),
      start: ddv.getUint32(at + 116, true), size: ddv.getUint32(at + 120, true),
    });
  }
  const root = entries[0];
  if (!root || root.type !== 5) throw new Error(BROKEN);
  const cutoff = dv.getUint32(0x38, true) || 4096;
  let miniStream = null;
  let miniFat = null;
  const mini = (start, len) => {
    if (!miniStream) {
      miniStream = root.size ? big(root.start, root.size) : new Uint8Array(0);
      const raw = dv.getUint32(0x40, true) ? big(dv.getUint32(0x3c, true), null) : new Uint8Array(0);
      miniFat = new Uint32Array(raw.length / 4);
      for (let i = 0; i < miniFat.length; i++) miniFat[i] = u32(raw, i);
    }
    return follow(start, len, miniFat, MINI, (id) => {
      if ((id + 1) * MINI > miniStream.length) throw new Error(BROKEN);
      return miniStream.subarray(id * MINI, id * MINI + MINI);
    });
  };

  // 경로 — 형제는 이진 나무(left·right), 자식은 child.
  const paths = new Map();
  const seen = new Set();
  const walk = (id, prefix) => {
    const stack = [id];
    while (stack.length) {
      const i = stack.pop();
      if (i === FREE || i >= entries.length || seen.has(i)) continue;
      seen.add(i);
      const e = entries[i];
      stack.push(e.left, e.right);
      const path = prefix + e.name;
      if (e.type === 2) paths.set(path, e);
      else if (e.type === 1) walk(e.child, path + '/');
    }
  };
  walk(root.child, '');
  return {
    paths: [...paths.keys()],
    size: (path) => paths.get(path)?.size ?? -1,
    read(path) {
      const e = paths.get(path);
      if (!e) return null;
      if (!e.size) return new Uint8Array(0);
      return e.size < cutoff ? mini(e.start, e.size) : big(e.start, e.size);
    },
  };
}

/* ------------------------------------------------------------ deflate(raw) 풀기 — 크기를 모르니 한도까지 */

async function inflate(raw, cap) {
  if (typeof DecompressionStream !== 'function') throw new Error('이 환경에서는 압축을 풀지 못합니다(DecompressionStream 없음).');
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  writer.write(raw).catch(() => {});
  writer.close().catch(() => {});
  const reader = ds.readable.getReader();
  const chunks = [];
  let total = 0;
  let over = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > cap) {
        over = true;
        break;
      }
      chunks.push(value);
    }
  } catch {
    // 한글이 쓴 흐름은 끝에 덧붙은 바이트가 있을 수 있다 — 풀린 것이 있으면 그것까지만 쓴다(기록은 잘린 데서 멈춘다).
    if (!total) throw new Error('한글(hwp) 본문의 압축을 풀지 못했습니다.');
  }
  if (over) {
    reader.cancel().catch(() => {});
    throw new Error('한글(hwp) 본문을 푼 크기가 너무 큽니다 — 압축 폭탄일 수 있어 멈췄습니다.');
  }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/* ------------------------------------------------------------ 본문 기록 */

const TAG = { PARA_TEXT: 67, CTRL_HEADER: 71, LIST_HEADER: 72, TABLE: 77, POLYGON: 82, CURVE: 83, PICTURE: 85 };
const CTRL_TABLE = 0x74626c20; // 'tbl '
const CTRL_GSO = 0x67736f20; // 'gso '
// 한 글자짜리 조판 부호 — 나머지(1~31)는 여덟 글자(16 바이트)를 차지한다.
const ONE_CHAR = new Set([0, 10, 13, 24, 25, 26, 27, 28, 29, 30, 31]);
/** 그린 서명으로 치는 그림의 긴 변 아래 한도 — 16pt(1pt = 100 HWPUNIT). src/consultreceipt.js 의 PDF 서명란(INK_MIN)과 같은 셈. */
const INK_MIN = 1600;

/** 문단 글자(UTF-16LE) — 조판 부호는 떼고 탭·줄바꿈·빈칸만 남긴다. */
function paraText(d) {
  let s = '';
  for (let i = 0; i + 1 < d.length;) {
    const c = d[i] | (d[i + 1] << 8);
    if (c < 32) {
      if (c === 9) s += '\t';
      else if (c === 10) s += '\n';
      else if (c === 30 || c === 31) s += ' ';
      i += ONE_CHAR.has(c) ? 2 : 16;
      continue;
    }
    s += String.fromCharCode(c);
    i += 2;
  }
  return s;
}

function eachRecord(data, fn) {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 0;
  while (at + 4 <= data.length) {
    const h = dv.getUint32(at, true);
    at += 4;
    let size = h >>> 20;
    if (size === 0xfff) {
      if (at + 4 > data.length) break;
      size = dv.getUint32(at, true);
      at += 4;
    }
    if (at + size > data.length) break;
    fn(h & 0x3ff, (h >>> 10) & 0x3ff, data.subarray(at, at + size));
    at += size;
  }
}

const u16 = (d, o) => (o + 2 <= d.length ? d[o] | (d[o + 1] << 8) : -1);
const u32of = (d, o) => (o + 4 <= d.length ? (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0 : -1);

/**
 * 표의 칸 자리 — 칸 머리(LIST_HEADER)의 열·행·합친 수. 판마다 머리 길이가 달라(6·8 바이트) 표의 행·열 수에 맞는 쪽을 고른다. 못 고르면 null(차례로만 본다).
 */
function placeCells(table) {
  for (const off of [8, 6]) {
    const cells = table.cells.map((c) => ({ col: u16(c.head, off), row: u16(c.head, off + 2), cs: u16(c.head, off + 4), rs: u16(c.head, off + 6) }));
    const fits = cells.every((p) => p.cs >= 1 && p.rs >= 1 && p.col + p.cs <= table.cols && p.row + p.rs <= table.rows);
    if (fits && cells.length) {
      cells.forEach((p, i) => Object.assign(table.cells[i], p));
      return true;
    }
  }
  return false;
}

/** 이름표 칸의 오른쪽 칸 — 자리를 알면 같은 행의 다음 열, 모르면 다음 칸. */
function rightOf(table, i, placed) {
  const c = table.cells[i];
  if (!placed) return table.cells[i + 1] || null;
  return table.cells.find((d) => d.row <= c.row && c.row < d.row + d.rs && d.col === c.col + c.cs) || null;
}

/**
 * 표에서 '작성일'·'서명' 이름표 오른쪽 칸 — DOCX 의 evidence.js formFields 와 같은 셈(값은 돌려주지 않고 기재 여부만).
 * 서명은 (인)·(서명)이 아닌 글자나 칸 안의 그림(긴 변 16pt 넘음). 칸이 비었는데 문서 어디에 글 위로 뜬 그림이 있으면 그 그림이 서명란 위에 놓였을 수 있어 null(모름) —
 * '서명 없음' 으로 잘못 단정하지 않는다.
 */
function formOf(tables, floats) {
  const out = { date: null, sign: null };
  for (const t of tables) {
    const placed = placeCells(t);
    t.cells.forEach((c, i) => {
      const name = compact(c.text);
      if (name !== '작성일' && name !== '서명') return;
      const next = rightOf(t, i, placed);
      if (!next) return;
      if (name === '작성일' && out.date === null) out.date = /\d/.test(next.text);
      if (name === '서명' && out.sign === null) {
        const typed = /\p{L}/u.test(compact(next.text).replace(/\(?(?:인|서명|印)\)?/g, ''));
        const ink = next.objects.some((o) => o.ink && Math.max(o.w, o.h) >= INK_MIN);
        const floating = floats.some((o) => o.ink && !next.objects.includes(o));
        out.sign = typed || ink ? true : floating ? null : false;
      }
    });
  }
  return out;
}

/** 한 섹션의 기록 → 글자 줄과 표들(칸마다 글자·그림), 글 위로 뜬 그리기 개체(floats). */
function readSection(data, lines, tables, floats) {
  const open = []; // 열린 표 — { level, rows, cols, cells, cur }
  const gsos = []; // 열린 그리기 개체 — { level, obj }
  eachRecord(data, (tag, level, d) => {
    while (open.length && level <= open.at(-1).level) tables.push(open.pop());
    while (gsos.length && level <= gsos.at(-1).level) gsos.pop();
    const table = open.at(-1);
    if (tag === TAG.PARA_TEXT) {
      const text = paraText(d);
      if (text.trim()) lines.push(text);
      if (table?.cur) table.cur.text += text + '\n';
    } else if (tag === TAG.CTRL_HEADER) {
      const id = u32of(d, 0);
      if (id === CTRL_TABLE) open.push({ level, rows: 0, cols: 0, cells: [], cur: null });
      else if (id === CTRL_GSO) {
        const obj = { inline: !!(u32of(d, 4) & 1), w: u32of(d, 16), h: u32of(d, 20), ink: false };
        gsos.push({ level, obj });
        if (gsos.length === 1 && !obj.inline) floats.push(obj);
        if (table?.cur && gsos.length === 1) table.cur.objects.push(obj);
      }
    } else if (tag === TAG.TABLE && table && level === table.level + 1) {
      table.rows = u16(d, 4);
      table.cols = u16(d, 6);
    } else if (tag === TAG.LIST_HEADER && table && level === table.level + 1) {
      table.cur = { head: d, text: '', objects: [] };
      table.cells.push(table.cur);
    } else if ((tag === TAG.PICTURE || tag === TAG.CURVE || tag === TAG.POLYGON) && gsos.length) {
      gsos[0].obj.ink = true;
    }
  });
  while (open.length) tables.push(open.pop());
}

/* ------------------------------------------------------------ 바깥에 내놓는 것 */

const IMAGE_MAGIC = [
  ['png', [0x89, 0x50, 0x4e, 0x47]],
  ['jpg', [0xff, 0xd8, 0xff]],
  ['bmp', [0x42, 0x4d]],
  ['tif', [0x49, 0x49, 0x2a, 0x00]],
  ['tif', [0x4d, 0x4d, 0x00, 0x2a]],
];
const imageKind = (b) => IMAGE_MAGIC.find(([, sig]) => b.length > sig.length && sig.every((x, i) => b[i] === x))?.[0] || '';

/* ------------------------------------------------------------ 미리보기 — 문서 차례의 글·표·그림 */

const PARA_HEADER = 66;
const BIN_DATA = 18; // DocInfo 의 그림 목록
const CTRL_SKIP = new Set([0x68656164, 0x666f6f74, 0x74636d74]); // 'head' 머리말 · 'foot' 꼬리말 · 'tcmt' 숨은 설명
/** 그림 개체(SHAPE_COMPONENT_PICTURE)에서 BinData 를 가리키는 번호(UINT16)의 자리 — 테두리(12) · 테두리 사각형(32) · 자르기(16) · 안쪽 여백(8) · 밝기·명암·효과(3) 뒤. */
const PIC_BIN_AT = 71;
/** 브라우저가 그릴 수 있는 그림(tif 는 못 그린다). */
const shownKind = (b) => {
  const k = imageKind(b);
  if (k && k !== 'tif') return k;
  return b.length > 4 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 ? 'gif' : '';
};

/** 기록들을 깊이로 나무에 건다 — 마디 { tag, level, data, kids }. */
function recordTree(data) {
  const root = { tag: -1, level: -1, data: null, kids: [] };
  const stack = [root];
  eachRecord(data, (tag, level, d) => {
    while (stack.length > 1 && stack.at(-1).level >= level) stack.pop();
    const node = { tag, level, data: d, kids: [] };
    stack.at(-1).kids.push(node);
    stack.push(node);
  });
  return root.kids;
}

/**
 * 한글 5.x 파일을 미리보기 덩이로 — preview.js 의 docBlocks(Word·hwpx)와 같은 꼴: 문단 글자, 표(칸마다 덩이 · 합친 칸 cs·rs), 그림(자리 그대로).
 * 머리말·꼬리말·숨은 설명은 뺀다. 자리를 찾지 못한 그림은 끝에 잇는다. 잠긴 문서(암호·배포용·DRM)는 미리보기 글(앞부분)만 — locked.
 * 덮개가 textContent 로만 그린다. 한글 파일이 아니거나 깨졌으면 던진다.
 * @returns {Promise<{ blocks: object[], images: Map<string, Uint8Array>, cut: boolean, locked: boolean }>}
 */
export async function hwpBlocks(bytes, { maxBytes = 48 * MiB, maxBlocks = 4000, maxText = 300_000, maxImages = 40 } = {}) {
  const cfb = openCfb(bytes);
  const head = cfb.read('FileHeader');
  if (!head || new TextDecoder('latin1').decode(head.subarray(0, 17)) !== 'HWP Document File') throw new Error(NOT_HWP);
  const props = u32of(head, 36);
  const compressed = !!(props & 1);
  const budget = { blocks: maxBlocks, text: maxText, images: maxImages, cut: false };
  const paraOf = (raw) => {
    budget.blocks--;
    let text = raw.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\n+$/, '');
    if (text.length > budget.text) { text = text.slice(0, Math.max(0, budget.text)); budget.cut = true; }
    budget.text -= text.length;
    return { t: 'p', text };
  };
  const room = () => {
    if (budget.blocks > 0 && budget.text > 0) return true;
    budget.cut = true;
    return false;
  };
  if (props & (2 | 4 | 16)) {
    const raw = cfb.read('PrvText');
    const text = raw ? new TextDecoder('utf-16le').decode(raw).replace(/\0/g, '').replace(/<([^<>\n]*)>/g, '$1 ') : '';
    const blocks = [];
    for (const line of text.split(/\r?\n/)) {
      if (!room()) break;
      blocks.push(paraOf(line));
    }
    return { blocks, images: new Map(), cut: budget.cut, locked: true };
  }
  let left = maxBytes;
  const unpack = async (raw, squeezed) => {
    const data = squeezed ? await inflate(raw, left) : raw;
    left -= data.length;
    if (left < 0) throw new Error('한글(hwp) 본문을 푼 크기가 너무 큽니다 — 압축 폭탄일 수 있어 멈췄습니다.');
    return data;
  };

  // 그림 번호(1부터 — DocInfo 의 BIN_DATA 차례) → 저장소 번호(BinData/BIN%04X.*). DocInfo 를 읽지 못하면 같은 번호로 본다.
  const store = [];
  try {
    const info = cfb.read('DocInfo');
    if (info) eachRecord(await unpack(info, compressed), (tag, level, d) => {
      if (tag !== BIN_DATA) return;
      const type = u16(d, 0) & 0xf;
      store.push(type === 1 || type === 2 ? u16(d, 2) : -1);
    });
  } catch { /* 번호를 그대로 쓴다 */ }
  const binPaths = cfb.paths.filter((p) => /^BinData\/[^/]+$/.test(p)).sort();
  const pathOf = (item) => {
    const id = store.length ? store[item - 1] : item;
    if (!(id > 0)) return '';
    const want = 'BIN' + id.toString(16).toUpperCase().padStart(4, '0');
    return binPaths.find((p) => p.split('/').pop().replace(/\.[^.]*$/, '').toUpperCase() === want) || '';
  };
  const images = new Map();
  const loaded = new Map(); // BinData 경로 → 그림 이름(못 그리면 '')
  const imageOf = async (path) => {
    if (!path) return '';
    if (loaded.has(path)) return loaded.get(path);
    let name = '';
    if (budget.images <= 0) budget.cut = true;
    else {
      const raw = cfb.read(path);
      let data = raw && shownKind(raw) ? raw : null;
      if (raw?.length && !data) {
        try {
          const out = await unpack(raw, true);
          if (shownKind(out)) data = out;
        } catch { /* 그림이 아니거나(EMF·WMF·OLE) 깨졌다 */ }
      }
      if (data) {
        budget.images--;
        name = path.split('/').pop().replace(/\.[^.]*$/, '') + '.' + shownKind(data);
        images.set(name, data);
      }
    }
    loaded.set(path, name);
    return name;
  };

  /** 문단·컨트롤 마디들 → 덩이. */
  const walk = async (nodes) => {
    const out = [];
    for (const node of nodes) {
      if (!room()) break;
      if (node.tag === PARA_HEADER) {
        const textNode = node.kids.find((k) => k.tag === TAG.PARA_TEXT);
        const own = [];
        for (const k of node.kids) if (k.tag === TAG.CTRL_HEADER) own.push(...(await control(k)));
        const text = paraOf(textNode ? paraText(textNode.data) : '');
        if (text.text.trim() || !own.length) out.push(text);
        out.push(...own);
      } else if (node.tag === TAG.PICTURE) {
        const name = await imageOf(pathOf(u16(node.data, PIC_BIN_AT)));
        if (name) out.push({ t: 'img', path: name });
      } else if (node.kids.length) {
        out.push(...(await walk(node.kids)));
      }
    }
    return out;
  };

  /** 컨트롤 하나 — 표는 칸을 자리대로, 그리기 개체·글상자·각주는 안의 문단과 그림을 차례로. 머리말·꼬리말은 뺀다. */
  const control = async (node) => {
    const id = u32of(node.data, 0);
    if (CTRL_SKIP.has(id)) return [];
    if (id !== CTRL_TABLE) return walk(node.kids);
    const shape = node.kids.find((k) => k.tag === TAG.TABLE);
    const table = { rows: shape ? u16(shape.data, 4) : 0, cols: shape ? u16(shape.data, 6) : 0, cells: [] };
    for (const k of node.kids) {
      if (k.tag === TAG.LIST_HEADER) table.cells.push({ head: k.data, paras: [] });
      else if (k.tag === PARA_HEADER && table.cells.length) table.cells.at(-1).paras.push(k);
    }
    budget.blocks--;
    const placed = table.rows > 0 && table.cols > 0 && placeCells(table);
    const rows = [];
    for (const [i, c] of table.cells.entries()) {
      if (!room()) break;
      const cell = { blocks: await walk(c.paras), cs: placed ? c.cs : 1, rs: placed ? c.rs : 1 };
      const r = placed ? c.row : Math.floor(i / Math.max(1, table.cols || 1));
      (rows[r] ||= []).push({ ...cell, col: placed ? c.col : i });
    }
    // 위 행의 합친 칸이 다 덮은 행도 빈 행으로 남긴다(rs 가 맞게).
    return [{ t: 'table', rows: Array.from({ length: rows.length }, (_, r) => (rows[r] || []).sort((a, b) => a.col - b.col).map(({ col: _col, ...cell }) => cell)) }];
  };

  const sections = cfb.paths
    .map((p) => [p, /^BodyText\/Section(\d+)$/.exec(p)?.[1]])
    .filter(([, n]) => n != null)
    .sort((a, b) => a[1] - b[1]);
  const blocks = [];
  for (const [path] of sections) {
    if (!room()) break;
    blocks.push(...(await walk(recordTree(await unpack(cfb.read(path), compressed)))));
  }
  // 자리를 찾지 못한 그림(그림 번호를 읽지 못했거나 머리말·배경의 것) — 끝에 잇는다.
  const placedNames = new Set(images.keys());
  for (const path of binPaths) {
    if (loaded.has(path) || budget.images <= 0) continue;
    const name = await imageOf(path);
    if (name && !placedNames.has(name)) blocks.push({ t: 'img', path: name });
  }
  return { blocks, images, cut: budget.cut, locked: false };
}

/** 바이트가 한글 5.x 파일(OLE 껍데기 + FileHeader 서명)인가 — 확장자만 hwp 인 다른 파일을 가린다. */
export function isHwp(bytes) {
  try {
    const head = openCfb(bytes).read('FileHeader');
    return !!head && new TextDecoder('latin1').decode(head.subarray(0, 17)) === 'HWP Document File';
  } catch {
    return false;
  }
}

/**
 * 한글 5.x 파일을 읽는다.
 * - text: 본문 글자(표의 칸 글자 포함, 문서 차례 — 문단마다 한 줄). 잠긴 문서는 미리보기 글(앞부분)만.
 * - form: 표의 '작성일'·'서명' 이름표 오른쪽 칸에 든 것이 있는가({ date, sign } — true·false, 이름표가 없거나 모르면 null).
 * - images: 삽입된 그림(png·jpg·bmp·tif — 사본 OCR 용, 작은 것은 imageMin 바이트 아래면 뺀다).
 * - locked: 암호·DRM·배포용 문서라 본문을 읽지 못하고 미리보기 글만 읽었다.
 * - used: 푼 바이트의 합(부르는 쪽의 한도에서 깎는다).
 * 한글 파일이 아니거나 깨졌으면 던진다(까닭은 한국어).
 * @param {Uint8Array|ArrayBuffer} bytes
 * @param {{ maxBytes?: number, images?: boolean, imageMin?: number }} [opts]
 * @returns {Promise<{ text: string, form: { date: boolean|null, sign: boolean|null }, images: { name: string, bytes: Uint8Array }[], locked: boolean, used: number }>}
 */
export async function readHwp(bytes, { maxBytes = 48 * MiB, images = true, imageMin = 10 * 1024 } = {}) {
  const cfb = openCfb(bytes);
  const head = cfb.read('FileHeader');
  if (!head || new TextDecoder('latin1').decode(head.subarray(0, 17)) !== 'HWP Document File') throw new Error(NOT_HWP);
  const props = u32of(head, 36);
  const compressed = !!(props & 1);
  const locked = !!(props & (2 | 4 | 16)); // 암호 · 배포용 · DRM
  let left = maxBytes;
  const unpack = async (raw, squeezed) => {
    const data = squeezed ? await inflate(raw, left) : raw;
    left -= data.length;
    if (left < 0) throw new Error('한글(hwp) 본문을 푼 크기가 너무 큽니다 — 압축 폭탄일 수 있어 멈췄습니다.');
    return data;
  };
  const preview = () => {
    const raw = cfb.read('PrvText');
    return raw ? new TextDecoder('utf-16le').decode(raw).replace(/\0/g, '').replace(/<([^<>\n]*)>/g, '$1 ').trim() : '';
  };
  const form = { date: null, sign: null };
  if (locked) return { text: preview(), form, images: [], locked: true, used: 0 };

  const sections = cfb.paths
    .map((p) => [p, /^BodyText\/Section(\d+)$/.exec(p)?.[1]])
    .filter(([, n]) => n != null)
    .sort((a, b) => a[1] - b[1]);
  const lines = [];
  const tables = [];
  const floats = [];
  for (const [path] of sections) readSection(await unpack(cfb.read(path), compressed), lines, tables, floats);
  Object.assign(form, formOf(tables, floats));

  const pictures = [];
  if (images) {
    for (const path of cfb.paths.filter((p) => /^BinData\/[^/]+$/.test(p)).sort()) {
      const raw = cfb.read(path);
      if (!raw?.length) continue;
      // 그림은 문서 설정을 따라 눌러 두거나 그대로 둔다 — 머리 바이트로 가린다.
      let data = imageKind(raw) ? raw : null;
      if (!data) {
        try {
          const out = await unpack(raw, true);
          if (imageKind(out)) data = out;
        } catch { /* 그림이 아니거나 깨졌다 — 건너뛴다 */ }
      }
      if (!data || data.length < imageMin) continue;
      const base = path.split('/').pop().replace(/\.[^.]*$/, '');
      pictures.push({ name: base + '.' + imageKind(data), bytes: data });
    }
  }
  return { text: lines.join('\n').trim() || preview(), form, images: pictures, locked: false, used: maxBytes - left };
}
