// 자문 전 공문에 쓸 배정은 원 카드에서 찾는다. 다른 라운드의 건·파일 식별자는 서로 겹칠 수 있다.
import { isWebFile } from './consult.js';
import { consultAttachmentEntries, groupConsultAttachments } from './consultattach.js';
import { uniqueName } from './mailgrab.js';

const numberOf = f => Number(/^\[자문\s*(\d+)(?:\s*-\s*\d+)?\s*\]/.exec(f.name)?.[1]) || 0;

function assignedFiles({ work, experts, rows }) {
  const { works = [], files = [] } = work.consult || {};
  const ids = new Set(experts.flatMap(e => e.works || []));
  // 배정표가 없는 옛 초안은 표의 대상·내역으로 건을 찾는다. 동명 문건은 임의로 고르지 않는다.
  if (!experts.some(e => Array.isArray(e.works))) for (const row of rows) {
    const matches = works.filter(w => row.report ? w.report === row.report && (!row.topic || row.topic === w.topic)
      : row.topic && w.topic === row.topic);
    if (matches.length === 1) ids.add(matches[0].id);
  }
  if (!ids.size) return [];
  const all = works.length && works.every(w => ids.has(w.id));
  const documents = files.filter(f => f.tab === 'works' && f.work);
  return files.filter(f => {
    if (f.tab !== 'works') return false;
    if (f.opinionFor === 'all') return all;
    if (f.opinionFor || f.work) return ids.has(f.opinionFor || f.work);
    if (all) return true;
    // 부분 선택 때는 연결 정보가 없는 통합본을 빼고, 옛 개별 양식은 원래 본문 번호로 대조한다.
    const no = numberOf(f);
    if (!no || isWebFile(f.name)) return false;
    const siblings = documents.filter(d => f.path ? d.src === f.src : !d.path);
    const paired = siblings.filter(d => numberOf(d) === no);
    if (paired.length) return paired.every(d => ids.has(d.work));
    return !documents.some(numberOf) && ids.has(works[no - 1]?.id);
  });
}

/** 원본이 없는 미리보기에서는 저장된 첨부 선택을 따른다. 누락된 바이트는 실제 포장 시 오류로 남긴다. */
export function mergeAttachments(parts) {
  const grouped = { report: [], opinion: [] };
  const sources = [], taken = new Set(), copies = new Map();
  for (const part of parts) {
    const { work } = part;
    const files = assignedFiles(part);
    if (!files.length) continue;
    const byName = new Map((work.files || []).map(f => [f.name, f]));
    for (const group of work.draft?.attach || []) for (const name of group.files || []) {
      if (!byName.has(name)) byName.set(name, { name, consult: 'works' });
    }
    const entries = consultAttachmentEntries({ files }, [...byName.values()]);
    const local = new Map();
    for (const kind of Object.keys(grouped)) for (const entry of entries[kind]) {
      // 위원 추가 카드에서 복사한 원본은 한 번만 쓰되, 같은 ZIP의 서로 다른 배정 경로는 합친다.
      // 바이트를 모를 때는 동명·같은 크기만으로 중복이라 단정하지 않는다.
      if (!local.has(entry.src)) {
        const source = byName.get(entry.src);
        const data = source.dataUrl;
        const key = data ? data.slice(data.indexOf(',') + 1) : source;
        if (!copies.has(key)) {
          const name = uniqueName(source.name, taken);
          copies.set(key, { name, report: new Set(), opinion: new Set() });
          sources.push({ ...source, name });
        }
        local.set(entry.src, copies.get(key));
      }
      const copy = local.get(entry.src);
      if (copy[kind].has(entry.path)) continue;
      copy[kind].add(entry.path);
      grouped[kind].push({ ...entry, src: copy.name });
    }
  }
  return { groups: groupConsultAttachments(grouped), sources };
}
