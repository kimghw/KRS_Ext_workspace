// 한글 옛 형식(.hwp — HWP 5.x)의 꼴만 갖춘 가짜. OLE 복합 문서(512 바이트 섹터, 4096 바이트 아래 흐름은 64 바이트 미니 섹터)에
// FileHeader · BodyText/Section0(deflate raw) · BinData/BIN000N.* · PrvText 를 넣는다. 기록(문단 글자·표·칸·그리기 개체·그림)은 한글이 쓰는 자리 그대로다.
// 실제 한글 파일을 읽는 것은 이 PC 의 견본으로 따로 쟀다(2026-12-19 — 전문가 활용비 지급 요청서·이력 사항 양식·보고서 다섯 개).
import { deflateRawSync } from 'node:zlib';

const FREE = 0xffffffff;
const END = 0xfffffffe;
const FATSECT = 0xfffffffd;

const u16 = (n) => [n & 255, (n >>> 8) & 255];
const u32 = (n) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const utf16 = (s) => [...s].flatMap((c) => u16(c.charCodeAt(0)));

/** 기록 하나 — 머리(태그 10비트 · 깊이 10비트 · 크기 12비트, 크면 4바이트 더). */
export function record(tag, level, data = []) {
  const d = [...data];
  const head = d.length >= 0xfff ? [...u32(tag | (level << 10) | (0xfff << 20)), ...u32(d.length)] : u32(tag | (level << 10) | (d.length << 20));
  return [...head, ...d];
}

/** 문단 하나(깊이 level) — 글자 기록(PARA_TEXT)은 한 칸 깊다. 문단 끝 부호(13)를 붙인다. extended 는 글 안에 둘 그리기 개체·표 자리 수(여덟 글자짜리 11). */
export function para(level, text, { extended = 0 } = {}) {
  const ctrl = Array.from({ length: extended }, () => [...u16(11), ...u32(0x67736f20), ...Array(8).fill(0), ...u16(11)]).flat();
  return [...record(66, level, Array(22).fill(0)), ...record(67, level + 1, [...ctrl, ...utf16(text), ...u16(13)])];
}

/** 그리기 개체(gso) — 깊이 level 의 컨트롤 머리(속성 bit0 = 글자처럼 취급, 너비·높이 HWPUNIT)와 그 아래 그림 기록. */
export function picture(level, { w = 3000, h = 1200, inline = true, kind = 'picture' } = {}) {
  const head = [...u32(0x67736f20), ...u32(inline ? 1 : 0), ...u32(0), ...u32(0), ...u32(w), ...u32(h), ...Array(20).fill(0)];
  const comp = kind === 'picture' ? record(85, level + 2, Array(40).fill(0)) : kind === 'curve' ? record(83, level + 2, Array(8).fill(0)) : record(79, level + 2, Array(8).fill(0));
  return [...record(71, level, head), ...record(76, level + 1, Array(40).fill(0)), ...comp];
}

/**
 * 표 — 깊이 level 의 문단 안 컨트롤. rows 는 행마다 칸의 목록: 칸은 글자나 { text, objects:[picture 인자], span }.
 * 칸 머리(LIST_HEADER)는 한글 5.1 처럼 47 바이트(문단 수 2 · 속성 4 · ? 2 · 열 2 · 행 2 · 합친 열 2 · 합친 행 2 …).
 */
export function table(level, rows) {
  const nCols = Math.max(...rows.map((r) => r.reduce((n, c) => n + (c?.span || 1), 0)));
  const out = [...para(level, '', { extended: 1 })];
  const ctrl = level + 1;
  out.push(...record(71, ctrl, [...u32(0x74626c20), ...Array(40).fill(0)]));
  out.push(...record(77, ctrl + 1, [...u32(0), ...u16(rows.length), ...u16(nCols), ...Array(16).fill(0)]));
  rows.forEach((row, r) => {
    let col = 0;
    for (const raw of row) {
      const c = typeof raw === 'string' ? { text: raw } : raw;
      const span = c.span || 1;
      const head = [...u16(1), ...u32(0), ...u16(0), ...u16(col), ...u16(r), ...u16(span), ...u16(1), ...Array(31).fill(0)];
      out.push(...record(72, ctrl + 1, head));
      const objects = c.objects || [];
      out.push(...para(ctrl + 1, c.text || '', { extended: objects.length }));
      for (const o of objects) out.push(...picture(ctrl + 2, o));
      col += span;
    }
  });
  return out;
}

/** 복합 문서 하나 — streams 는 [경로, 바이트] 목록(경로의 폴더는 저장소). */
export function cfb(streams) {
  const SECTOR = 512;
  const MINI = 64;
  const CUTOFF = 4096;
  // 디렉터리: 뿌리 · 저장소 · 흐름. 형제는 right 로만 잇는다(읽는 쪽은 나무를 다 돈다).
  const entries = [{ name: 'Root Entry', type: 5, child: FREE, right: FREE, start: END, size: 0 }];
  const storage = new Map([['', 0]]);
  const add = (parent, entry) => {
    const id = entries.push({ child: FREE, right: FREE, ...entry }) - 1;
    const p = entries[parent];
    if (p.child === FREE) p.child = id;
    else {
      let k = p.child;
      while (entries[k].right !== FREE) k = entries[k].right;
      entries[k].right = id;
    }
    return id;
  };
  for (const [path, bytes] of streams) {
    const parts = path.split('/');
    let parent = 0;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts.slice(0, i + 1).join('/');
      if (!storage.has(key)) storage.set(key, add(parent, { name: parts[i], type: 1, start: 0, size: 0 }));
      parent = storage.get(key);
    }
    add(parent, { name: parts.at(-1), type: 2, data: Uint8Array.from(bytes), start: END, size: bytes.length });
  }
  // 작은 흐름은 미니 흐름에, 큰 흐름은 섹터에.
  const mini = [];
  const miniFat = [];
  const big = [];
  for (const e of entries) {
    if (e.type !== 2 || !e.size) continue;
    if (e.size < CUTOFF) {
      e.start = mini.length / MINI;
      const n = Math.ceil(e.size / MINI);
      for (let i = 0; i < n; i++) miniFat.push(i === n - 1 ? END : e.start + i + 1);
      mini.push(...e.data, ...Array(n * MINI - e.size).fill(0));
    } else big.push(e);
  }
  const pad = (a) => [...a, ...Array((SECTOR - (a.length % SECTOR)) % SECTOR).fill(0)];
  const dirBytes = () => pad(entries.flatMap((e) => {
    const name = utf16(e.name);
    return [...name, ...Array(64 - name.length).fill(0), ...u16(name.length + 2), e.type, 1, ...u32(FREE), ...u32(e.right), ...u32(e.child),
      ...Array(36).fill(0), ...u32(e.start), ...u32(e.size), ...u32(0)];
  }));
  const blobs = []; // [이름, 섹터 수]
  const nDir = dirBytes().length / SECTOR;
  const miniFatBytes = pad(miniFat.flatMap(u32));
  const miniBytes = pad(mini);
  const counts = [nDir, miniFatBytes.length / SECTOR, miniBytes.length / SECTOR, ...big.map((e) => Math.ceil(e.size / SECTOR))];
  const data = counts.reduce((a, b) => a + b, 0);
  let nFat = 1;
  while (nFat * (SECTOR / 4) < data + nFat) nFat++;
  const fat = Array(nFat * (SECTOR / 4)).fill(FREE);
  for (let i = 0; i < nFat; i++) fat[i] = FATSECT;
  let next = nFat;
  const starts = counts.map((n) => {
    const s = n ? next : END;
    for (let i = 0; i < n; i++) fat[next + i] = i === n - 1 ? END : next + i + 1;
    next += n;
    return s;
  });
  entries[0].start = miniBytes.length ? starts[2] : END;
  entries[0].size = mini.length;
  big.forEach((e, i) => { e.start = starts[3 + i]; });
  const header = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...Array(16).fill(0), ...u16(0x3e), ...u16(3), ...u16(0xfffe), ...u16(9), ...u16(6),
    ...Array(6).fill(0), ...u32(0), ...u32(nFat), ...u32(starts[0]), ...u32(0), ...u32(CUTOFF), ...u32(miniFat.length ? starts[1] : END), ...u32(miniFatBytes.length / SECTOR),
    ...u32(END), ...u32(0), ...Array.from({ length: 109 }, (_, i) => u32(i < nFat ? i : FREE)).flat()];
  const body = [...fat.flatMap(u32), ...dirBytes(), ...miniFatBytes, ...miniBytes, ...big.flatMap((e) => pad([...e.data]))];
  return Uint8Array.from([...header, ...body]);
}

/**
 * 한글 파일 하나. body 는 Section0 의 기록 바이트(para·table 을 이어 붙인 것), bin 은 { 'BIN0001.png': 바이트 }.
 * flags 는 FileHeader 속성(1 압축 · 2 암호 · 4 배포용 · 16 DRM), prv 는 미리보기 글, info 는 DocInfo 의 기록 바이트(그림 목록 binData — 없으면 흐름도 없다).
 */
export function hwpFile({ body = [], bin = {}, flags = 1, prv = '', info = null } = {}) {
  const sig = [...new TextEncoder().encode('HWP Document File')];
  const head = [...sig, ...Array(32 - sig.length).fill(0), ...u32(0x05010100), ...u32(flags), ...Array(256 - 40).fill(0)];
  const squeeze = (b) => (flags & 1 ? [...deflateRawSync(Uint8Array.from(b))] : [...b]);
  return cfb([
    ['FileHeader', head],
    ['BodyText/Section0', squeeze(body)],
    ...(info ? [['DocInfo', squeeze(info)]] : []),
    ...Object.entries(bin).map(([name, b]) => ['BinData/' + name, squeeze(b)]),
    ...(prv ? [['PrvText', utf16(prv)]] : []),
  ]);
}

/**
 * 그림 개체 하나(gso) — 그림 기록(SHAPE_COMPONENT_PICTURE)의 71 바이트 자리에 그림 번호(DocInfo 그림 목록의 차례, 1부터)를 둔다(미리보기가 자리에 그림을 넣는다).
 * picture() 는 번호 없는 꼴(서명 판정만 본다).
 */
export function pictureOf(level, item, { w = 3000, h = 1200 } = {}) {
  const head = [...u32(0x67736f20), ...u32(1), ...u32(0), ...u32(0), ...u32(w), ...u32(h), ...Array(20).fill(0)];
  return [...record(71, level, head), ...record(76, level + 1, Array(40).fill(0)), ...record(85, level + 2, [...Array(71).fill(0), ...u16(item), ...Array(10).fill(0)])];
}

/** DocInfo 의 그림 목록 기록(BIN_DATA) — 넣어 둔 그림(attr 1)의 저장소 번호(BinData/BIN%04X). */
export const binData = (id) => record(18, 0, [...u16(1), ...u16(id), ...u16(3), ...utf16('png')]);

/** 그림 바이트 — PNG 머리 뒤에 글(가짜 OCR 이 읽는다), 한도(10 KiB)를 넘게 빈칸으로 채운다. */
export const png = (text, size = 12 * 1024) => {
  const t = [...new TextEncoder().encode(' ' + text + ' ')];
  return [0x89, 0x50, 0x4e, 0x47, ...t, ...Array(Math.max(0, size - t.length - 4)).fill(0x20)];
};
