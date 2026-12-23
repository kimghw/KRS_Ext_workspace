// 자문 전·후 공문의 공통 양식. 금액은 계산하지 않고 compose가 만든 본문에서만 가져온다.
const budget = /^(\s*(?:\(?\d+[.)]\s*)?자\s*문\s*료\s*[:：]\s*)(\d[\d,]*원(?: \(건당 \d[\d,]*원 × \d+건\))?)(\s*)$/;
const heading = /^(\s*[가-하]\.\s*자문 내용 \()(\d+건)(, 세부내역 첨부\)\s*)$/;
const header = /^\s*\|\s*연번\s*\|\s*자문위원\s*\|\s*소속\s*\|\s*직위\s*\|\s*자문 건수\s*\|\s*자문료\s*\|\s*$/;
const matching = (lines, pattern) => lines.flatMap((line, i) => pattern.test(line) ? [i] : []);

// 행 번호는 직접 바꾸거나 순서를 옮길 수 있다. 같은 이름·소속·직위가 두 번 나오면 어느 쪽인지 추정하지 않는다.
function feeRows(lines, start) {
  const rows = new Map();
  for (let i = start + 1; i < lines.length; i++) {
    const cells = lines[i].split('|');
    if (cells.length !== 8 || cells[0].trim() || cells[7].trim()) return;
    const [, no, name, org, title, count, fee] = cells.map(cell => cell.trim());
    if (!/^\d+건$/.test(count) || !/^\d[\d,]*원$/.test(fee)) return;
    const total = no === '합계' && !name && !org && !title;
    if (!total && (!/^\d+$/.test(no) || !name)) return;
    const key = [name, org, title].join('|');
    if (rows.has(key)) return;
    rows.set(key, { i, cells, count, fee });
    if (total) return rows.size > 1 && !lines[i + 1]?.trim().startsWith('|') ? rows : undefined;
  }
}

/** 직접 편집한 공문에서 표준 금액·건수 자리만 바꾼다. 표가 있으면 명단 전체와 합계를 함께 확인한다. */
export function refreshConsultFees(saved, generated) {
  if (!saved || !generated || saved === generated) return saved;
  const lines = saved.split('\n');
  const current = generated.split('\n');
  const tables = matching(lines, header);
  if (tables.length) {
    const sources = matching(current, header);
    if (tables.length !== 1 || sources.length !== 1) return saved;
    const old = feeRows(lines, tables[0]);
    const fresh = feeRows(current, sources[0]);
    if (!old || !fresh || old.size !== fresh.size) return saved;
    for (const [key, { i, cells }] of old) {
      const row = fresh.get(key);
      if (!row) return saved;
      cells[5] = cells[5].replace(/\d+건/, row.count);
      cells[6] = cells[6].replace(/[\d,]+원/, row.fee);
      lines[i] = cells.join('|');
    }
  }
  for (const pattern of [budget, heading]) {
    const targets = matching(lines, pattern);
    const sources = matching(current, pattern);
    if (targets.length !== 1 || sources.length !== 1) continue;
    const [i] = targets;
    const value = current[sources[0]].match(pattern)[2];
    lines[i] = lines[i].replace(pattern, (_, before, old, after) => before + value + after);
  }
  return lines.join('\n');
}
