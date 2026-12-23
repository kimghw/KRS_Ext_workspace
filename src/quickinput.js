// 명시적인 "항목: 값" 입력은 모델을 기다리지 않고 같은 입력 명세로 검증한다.
// 한 줄이라도 모호하거나 지원하지 않는 요청이면 전체 요청을 기존 해석기로 보낸다.
import { fieldsFor } from './attend.js';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function explicitAttendFields(text, form) {
  const labels = new Map(fieldsFor(form).filter((f) => f.type === 'text' && ['place', 'venue', 'purpose'].includes(f.key)).map((f) => [f.label, f.key]));
  if ([...labels.values()].includes('place') && form.kind === 'trip') labels.set('행선지', 'place');
  if (!labels.size) return null;
  const names = [...labels.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|');
  const start = new RegExp(`^(${names})(?:[은는을를])?\\s*(?:([:：=])\\s*|\\s+)(.+)$`);
  // 한 줄에 이어 적은 것도 항목마다 나눈다 — "출장지: 광주, 목적: 착수회의" · "출장지는 대전, 장소는 연구원".
  const cut = new RegExp(`[\\n;][\\s;]*|[\\s,/.]+(?=(?:${names})[은는을를]?\\s*[:：=])|[,/]\\s*(?=(?:${names})[은는]\\s)`);
  // 나눈 값에 다른 항목("날짜: 내일")이나 날짜·시각("대전, 내일 9시")이 남아 있으면 한 칸에 통째로 넣지 않는다.
  const more = /[\s,/.][가-힣]{1,8}\s*[:：=]|[\s,/]\d{1,2}:\d{2}|[,/]\s*(?:오늘|내일|모레|글피|(?:이번|다음)\s*주|오전|오후|\d{1,2}\s*(?:월|일|시))/;
  const label = new RegExp(`(?:^|\\s)(?:${names})[은는을를]?\\s`);
  const patch = {};
  for (const line of String(text || '').trim().split(cut)) {
    const match = line.trim().match(start);
    if (!match) return null;
    const key = labels.get(match[1]);
    if (key in patch) return null;
    let value = match[3].trim();
    const quoted = /^(?:"[^"]*"|'[^']*')$/.test(value);
    if (quoted) value = value.slice(1, -1).trim();
    else if (/바꿔|변경해|채워|넣어|해\s*줘|해\s*주세요|아니라|말고|그리고|"/.test(value) || more.test(value) || (!match[2] && label.test(value))) return null;
    if (!value || value.length > 200) return null;
    patch[key] = value;
  }
  return Object.keys(patch).length ? patch : null;
}
