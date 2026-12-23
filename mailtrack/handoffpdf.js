// 행정지원 송부용 — 수동은 확인한 위원의 회신 첨부, 자동은 필수 서류 검사로 특정한 것만.
// 파일은 이 PC에서만 합친다. 한 사람이라도 빠진 채로 보내거나 실패한 문서를 원본으로 대신하지 않는다.
import { buildZip } from '../src/zip.js';
import { placeOf, unpackFiles } from './consultbundle.js';
import { docLabel } from './evidence.js';
import { handoffName } from './handoff.js';
import { asBytes } from './ooxml/zipread.js';
import { digestOf, pdfKind } from './pdfs.js';

export function pdfName(expert, address) {
  return handoffName(expert || {}, address).replace(/\.zip$/, '.pdf');
}

const missing = () => Object.assign(new Error('저장되지 않은 첨부가 있습니다. 회신 파일을 다시 불러오세요.'), { code: 'MISSING_FILE' });
const sameOrigin = (a, o) => a.messageId === o?.messageId && a.id === o?.attachmentId;
const at = a => Date.parse(a.receivedAt || '') || 0;
const stem = path => path.normalize('NFC').toLowerCase().replace(/\.[^./]+$/, '');

// 위원별로 허용된 첨부만 먼저 고른다. ZIP 안에서도 서로 다른 위원·회신의 동명 파일을 섞지 않는다.
async function documents(person, files, auto) {
  if (person.unavailable) throw missing();
  const attachments = person.attachments || [];
  const rows = person.rows || [];
  const wanted = new Set();
  if (auto) {
    for (const row of rows) {
      const match = attachments.filter(a => sameOrigin(a, row.origin));
      if (row.state !== 'received' || !row.origin || match.length !== 1) throw new Error('필수 서류의 근거 첨부를 다시 확인해 주세요.');
      wanted.add(match[0]);
    }
  }
  const sources = [...(auto ? wanted : attachments)].sort((a, b) => at(b) - at(a));
  if (!sources.length) throw new Error('합칠 자문 서류가 없습니다.');
  const list = sources.map((a, i) => {
    const bytes = files.find(f => sameOrigin(a, f))?.bytes;
    if (a.gone || a.missing || a.stored === false || !bytes?.byteLength) throw missing();
    return { name: a.name, bytes, src: String(i) };
  });
  const all = await unpackFiles(list, { keepEmpty: true });
  const leaves = auto ? rows.map(row => {
    const found = all.filter(f => {
      const a = sources[f.src];
      return sameOrigin(a, row.origin) && (pdfKind(a.name) !== 'zip' || docLabel(f.path) === row.name);
    });
    if (found.length !== 1) throw new Error('ZIP 안의 근거 파일을 특정할 수 없습니다. 서류를 다시 확인해 주세요.');
    return found[0];
  }) : all;

  // 같은 회신·같은 폴더에 있는 원본과 PDF 짝만 한 부로 친다. 자동 송부는 확인된 파일 사이에서만 고른다.
  const key = f => JSON.stringify([sources[f.src].messageId, pdfKind(sources[f.src].name) === 'zip' ? f.src : '', stem(f.path)]);
  const twins = new Set(leaves.filter(f => f.ext === 'pdf').map(key));
  const seen = new Set(), chosen = [];
  for (const f of new Set(leaves)) {
    const kind = pdfKind(f.name);
    if (kind === 'zip') throw new Error('첨부 ZIP을 풀지 못했습니다. 압축 형식과 손상 여부를 확인해 주세요.');
    if (!kind) throw new Error(`${docLabel(f.name)} 파일은 PDF로 변환할 수 없는 형식입니다.`);
    if (!f.bytes.length) throw new Error(`${docLabel(f.name)} 파일이 비어 있습니다.`);
    if (kind !== 'pdf' && twins.has(key(f))) continue;
    const digest = await digestOf(f.bytes);
    if (seen.has(digest)) continue;
    seen.add(digest);
    chosen.push({ ...f, digest });
  }
  // 의견서(배정 순서), 개인 서류(이력서·동의서·신분증·통장), 그 밖의 첨부 순.
  const topics = person.topics || [];
  const order = f => {
    const label = docLabel(f.name);
    const slot = rows.findIndex(row => row.name === label && (!row.origin || sameOrigin(sources[f.src], row.origin)));
    if (slot >= 0 && slot < topics.length) return slot;
    const place = placeOf(f.name, topics);
    if (place?.bundle === 'opinion') return place.topic >= 0 ? place.topic : topics.length;
    const group = [2, 3, 1, 0][slot - topics.length] ?? place?.group;
    return topics.length + 1 + (group ?? 4);
  };
  for (const f of chosen) f.order = order(f);
  return chosen.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko', { numeric: true }));
}

// 원본 지문이 같은 저장본만 쓴다. PDF로 이름을 바꾸기 전에 변환 대상을 한 번만 나눈다.
async function convert(list, bundle, pdfByDigest) {
  const parts = [], words = [], office = [];
  for (const { name, bytes, digest } of list) {
    const part = { name, bytes };
    parts.push(part);
    const kind = pdfKind(name);
    if (kind === 'pdf') continue;
    let saved;
    try { saved = await pdfByDigest?.(digest); } catch { /* 저장본을 읽지 못하면 원본으로 진행 */ }
    if (saved?.state === 'converted' && saved.pdf?.byteLength) {
      part.name = name.replace(/\.[^.]+$/, '.pdf');
      part.bytes = asBytes(saved.pdf);
    } else if (kind === 'office') {
      if (bundle.toPdf && /\.(?:docx?|docm|rtf|odt)$/i.test(name)) words.push(part);
      else office.push(part);
    }
    // 저장본이 없는 그림은 buildPdf가 직접 읽는다.
  }
  for (const useWord of [true, false]) {
    const batch = useWord ? words : office;
    const toPdf = useWord ? bundle.toPdf : bundle.officePdf;
    if (batch.length && !toPdf) throw new Error('문서 변환을 위해 로컬 다리와 LibreOffice 설치를 확인해 주세요.');
    for (let i = 0; i < batch.length; i += 20) {
      const chunk = batch.slice(i, i + 20);
      const made = await toPdf(chunk.map(f => ({ ...f })));
      if (!Array.isArray(made) || made.length !== chunk.length) throw new Error('PDF 변환 결과의 파일 수가 맞지 않습니다.');
      chunk.forEach((f, j) => {
        const pdf = useWord ? made[j] : made[j]?.ok && made[j].pdf;
        if (!pdf?.byteLength) throw new Error(`${docLabel(f.name)} 파일을 PDF로 변환하지 못했습니다.`);
        f.name = f.name.replace(/\.[^.]+$/, '.pdf');
        f.bytes = asBytes(pdf);
      });
    }
  }
  return parts;
}

/** 위원의 서류 전체를 한 PDF로 병합한다. person은 consultPeople, files는 해당 메일의 sync.files 결과다. */
export async function handoffPdf(person, files, bundle, { auto = false, pdfByDigest } = {}) {
  if (!bundle?.buildPdf) throw new Error('자문 서류를 PDF로 합칠 수 없습니다. 패널 연결을 확인해 주세요.');
  const list = await documents(person, files || [], auto);
  if (!list.length) throw new Error('합칠 자문 서류가 없습니다.');
  const parts = await convert(list, bundle, pdfByDigest);
  const made = await bundle.buildPdf(parts, { title: '자문 서류' });
  if (!made?.bytes?.byteLength || made.pages === 0 ||
      (made.parts && (made.parts.length !== parts.length || made.parts.some(p => !p.pages)))) {
    throw new Error('PDF에 포함되지 않은 서류가 있습니다. 원본을 확인해 주세요.');
  }
  return asBytes(made.bytes);
}

// 동명이인도 덮어쓰지 않도록 PDF 이름만 구별한다. ZIP에 주소·메일 본문·목록은 담지 않는다.
function zipFiles(entries) {
  if (!entries?.length) throw new Error('송부할 PDF가 없습니다.');
  const used = new Set();
  return entries.map(entry => {
    const original = String(entry.name || '').normalize('NFC');
    if (!/\.pdf$/i.test(original) || /[\x00-\x1f<>:"/\\|?*]/.test(original) || !entry.bytes?.byteLength) {
      throw new Error('송부할 위원의 PDF 이름과 내용을 확인해 주세요.');
    }
    let name = original;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = original.slice(0, -4) + ` (${n}).pdf`;
    used.add(name.toLowerCase());
    return { name, data: asBytes(entry.bytes) };
  });
}

/** buildZip은 무압축이다. 파일 머리 30바이트와 중앙 목록 46바이트에 각각 UTF-8 이름이 붙고 끝 기록은 22바이트다. */
export function handoffZipSize(entries) {
  if (!entries.length) return 0;
  const enc = new TextEncoder();
  return zipFiles(entries).reduce((n, f) => n + 76 + 2 * enc.encode(f.name).length + f.data.length, 22);
}

export function handoffZip(entries, now) {
  return buildZip(zipFiles(entries), { date: new Date(now) });
}
