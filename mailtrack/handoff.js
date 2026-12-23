// 자문 위원 한 사람이 보내온 서류를 행정지원에게 보낼 ZIP 하나로(2026-12-19 사용자 지정: "각 위원별 확인된 자문위원의 내용을 각 zip 파일로 담당 행정지원에게 보내도록 해줘").
// 순수하다 — 금고에서 읽은 첨부(files)와 위원(consult.js consultPeople 의 사람)을 받아 ZIP 항목({ name, data })을 짓는다. ZIP 바이트는 ../src/zip.js buildZip 이 만든다(panel·handoffview).
//
// 담는 것(fable·astra 협의 — 2026-12-19):
//   - 받은 첨부 원본 그대로(위원이 보낸 ZIP 도 풀지 않고 그대로) — 그 위원의 거부하지 않은 회신의 것만(consultPeople 이 이미 거부·자동 회신·배달 실패·보안 알림을 뺀다),
//     본문 링크에서 받은 파일도(그 회신의 첨부로 금고에 있다). 같은 이름을 두 번 받았으면 늦게 받은 것이 이름을 갖고 앞의 것은 ' (2)'. 바이트가 같으면 하나만.
//   - 서류목록.txt — 서류 줄마다 상태·근거 파일, 사람이 확인한 때, 담은 파일.
//   - 담지 않는 것: 위원이 내게 쓴 본문, 메일 ID·첨부 ID·MCP 주소(메일ID.json) — 행정 담당에게 쓸모가 없고 덜 내보내는 쪽이 맞다. 내려받는 ZIP(본문·첨부 모두 받기)은 그것들을 담는다.
import { shortOrg } from './consultbundle.js';

/** 미리보기·수동 송부·자동 송부 승인에 같은 문구를 넣는다. */
export function handoffMessage({ message }) {
  return message ? { messageTitle: message.messageTitle.trim(), messageBody: message.messageBody.trim() } : {};
}

/** 위원 ZIP 안 서류 줄의 상태 글자(consultview.js 와 같은 말). */
const LABELS = { received: '수신', review: '확인 필요', unreadable: '판독 불가', missing: '미수신', ready: '검사 전', waiting: '회신 대기' };
const safe = (s) => String(s || '').normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
const timeOf = (x) => { const t = Date.parse(String(x || '')); return Number.isFinite(t) ? t : 0; };
const asBytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b || []));
const pad = (n) => String(n).padStart(2, '0');
const stamp = (x) => { const d = new Date(timeOf(x)); return timeOf(x) ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}` : ''; };
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 위원 ZIP 의 이름 — '자문서류_최정환_한국해양대.zip'(합본 이름과 같은 셈 — 소속은 기관 이름만). 성명을 모르면 '자문서류_주소앞.zip'. */
export function handoffName({ name = '', org = '' } = {}, address = '') {
  return ['자문서류', safe(name) || safe(String(address).split('@')[0]) || '위원', safe(shortOrg(org))].filter(Boolean).join('_') + '.zip';
}

/**
 * 그 위원이 보내온 파일 — 늦게 받은 회신부터, 바이트가 같은 것은 하나만, 같은 이름이면 늦게 받은 것이 이름을 갖는다. 지운 첨부(완료)·받지 못한 큰 첨부는 바이트가 없어 빠지고 missing 에 이름이 남는다.
 * @param {{ attachments: { messageId: string, id: string, name: string, size?: number, receivedAt?: string, gone?: boolean }[] }} person consult.js consultPeople 의 사람
 * @param {{ messageId: string, attachmentId: string, name?: string, bytes: Uint8Array|ArrayBuffer }[]} files 금고의 첨부(sync.files)
 * @returns {{ files: { name: string, original: string, bytes: Uint8Array, size: number, receivedAt: string }[], missing: string[] }}
 */
export function handoffFiles(person, files) {
  const out = [], missing = [], used = new Set();
  const atts = [...(person?.attachments || [])].sort((a, b) => timeOf(b.receivedAt) - timeOf(a.receivedAt));
  for (const a of atts) {
    const raw = (files || []).find((f) => f.messageId === a.messageId && f.attachmentId === a.id)?.bytes;
    if (!raw || a.gone) { missing.push(a.name || '(이름 없음)'); continue; }
    const bytes = asBytes(raw);
    if (out.some((f) => same(f.bytes, bytes))) continue;
    const original = safe(a.name) || '첨부';
    let name = original;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = original.replace(/(\.[^.]*)?$/, (ext) => ` (${n})${ext || ''}`);
    used.add(name.toLowerCase());
    out.push({ name, original: a.name || '', bytes, size: bytes.length, receivedAt: a.receivedAt || '' });
  }
  return { files: out, missing };
}

/**
 * 서류목록.txt — 누가 보낸 어느 자문의 서류인지, 서류 줄마다 상태와 근거 파일, 사람이 확인한 때, 담은 파일과 담지 못한 파일.
 * @param {{ who: string, subject?: string, person: object, picked: object[], missing: string[] }} o
 */
export function handoffListText({ who, subject = '', person, picked, missing }) {
  const rows = (person?.rows || []).map((r) => `- ${r.label} — ${LABELS[r.state] || r.state}${r.name ? ` — ${r.name}` : ''}${r.note ? ` (${r.note})` : ''}`);
  const done = (person?.rows || []).filter((r) => r.state === 'received').length;
  return [
    `자문 서류 — ${who}`,
    ...(subject ? [`자문 메일: ${subject}`] : []),
    `서류 검사: ${done}/${(person?.rows || []).length}${person?.confirm ? ` · ${stamp(person.confirm.at)} 사람이 확인함` : ''}`,
    '',
    '서류:',
    ...rows,
    '',
    `담은 파일 ${picked.length}개:`,
    ...picked.map((f) => `- ${f.name} (${sizeText(f.size)}${f.receivedAt ? ` · ${stamp(f.receivedAt)} 회신` : ''})`),
    ...(missing.length ? ['', `담지 못한 파일 ${missing.length}개(받아 두지 못했거나 완료할 때 지움 — Outlook 의 회신에서 받으세요):`, ...missing.map((n) => `- ${n}`)] : []),
    '',
  ].join('\n');
}

/**
 * 위원 한 사람의 송부 ZIP 항목 — [서류목록.txt, ...받은 파일]. 파일이 하나도 없으면 files 가 빈 목록(보내지 않는다).
 * @returns {{ entries: { name: string, data: string|Uint8Array }[], files: object[], missing: string[], size: number }} size 는 담은 파일 바이트의 합(ZIP 은 저장만 하니 거의 그대로)
 */
export function handoffEntries(person, files, { who = '', subject = '' } = {}) {
  const { files: picked, missing } = handoffFiles(person, files);
  const list = { name: '서류목록.txt', data: handoffListText({ who, subject, person, picked, missing }) };
  return {
    entries: [list, ...picked.map((f) => ({ name: f.name === list.name ? `첨부_${f.name}` : f.name, data: f.bytes }))],
    files: picked, missing, size: picked.reduce((n, f) => n + f.size, 0),
  };
}
