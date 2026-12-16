// IMO 정보문서의 국문 위치 표기와 영문 표지·요약표·본문·부속서를 대조한다.
const review = reason => ({ state: 'review', reason });
const numbered = line => /^(\d+)\t+\s*\S/.exec(line)?.[1];
const numbers = lines => lines.map(numbered).filter(Boolean).map(Number);
const annexTitle = /^ANNEX(?:\s+(?:\d+|[IVXLCDM]+|[A-Z]))?$/i;
const headings = { 배경: /^Background$/i, 결론: /^Conclusions?$/i, 요청: /^Action requested of the (?:Sub-)?Committee$/i };

// 본문에서 한 번만 나온 표제와 바로 뒤에 붙은 연속 번호 문단만 인정한다.
function underHeading(body, heading) {
  const i = body.findIndex(s => heading.test(s));
  if (i < 0 || body.findLastIndex(s => heading.test(s)) !== i) return [];
  let end = i + 1;
  while (end < body.length && numbered(body[end])) end++;
  return numbers(body.slice(i + 1, end));
}

// 2·8은 두 항, 2~8은 사이의 모든 항이다. 중복 번호도 확정하지 않는다.
function includesNumbers(list, spec, limit = list.length) {
  let wanted = spec.split(/[·~]/).map(Number);
  if (wanted.some(n => !Number.isSafeInteger(n) || n <= 0)) return false;
  if (spec.includes('~')) {
    const [first, last] = wanted;
    if (last <= first || last - first >= Math.min(limit, list.length)) return false;
    wanted = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  }
  let prev = -1;
  return wanted.every(n => {
    const index = list.indexOf(n);
    if (index <= prev || index !== list.lastIndexOf(n)) return false;
    prev = index;
    return true;
  });
}

// ‘부속서 2절·표 1’은 다음 절 전에서만 찾고, 번호가 다른 절에도 중복되면 보류한다.
function hasCaption(annex, section, kind, spec) {
  const title = kind === '표' ? /^Table\s+([1-9]\d*)[.:]\s+\S/i : /^Figure\s+([1-9]\d*)[.:]\s+\S/i;
  const all = [], local = [];
  let current;
  for (const line of annex) {
    current = numbered(line) || current;
    const id = title.exec(line)?.[1];
    if (!id) continue;
    all.push(Number(id));
    if (!section || current === section) local.push(Number(id));
  }
  if (!spec) return local.length > 0;
  return includesNumbers(all, spec, 100) && (!section || includesNumbers(local, spec, 100));
}

export function checkImoAnchor(location, text) {
  const parts = String(location ?? '').trim().replace(/[ㆍ、]/g, '·').replace(/[∼～]/g, '~')
    .replace(/관련\s*문서/g, '관련문서').replace(/\s*([·~])\s*/g, '$1').split(/(?:\s+|·)(?=[가-힣])/);
  const scoped = /^(?:요약문|요약표|관련문서|의제명|제목|표지|배경|본문|결론|요청|부속서)/.test(parts[0]);
  const paragraph = /^(?:본문\s*)?(?:제\s*)?(\d+)\s*항$/;
  if (!scoped && !paragraph.test(parts[0])) return null;
  const lines = String(text ?? '').split(/\r?\n/).map(s => s.replace(/^[\s|]+|[\s|]+$/g, '')).filter(Boolean);
  // 표지가 빠진 원문도 일반 대조에서 부속서의 '6\t...'을 본문 6항으로 읽지 않게 한다.
  const boundary = lines.findIndex(s => annexTitle.test(s));
  if (boundary >= 0) {
    for (const part of parts) {
      const n = paragraph.exec(part)?.[1];
      if (n && lines.slice(boundary + 1).some(s => numbered(s) === n) &&
          !includesNumbers(numbers(lines.slice(0, boundary)), n)) {
        return review('‘' + part + '’의 번호를 부속서와 구별해 본문에서 확인해 주세요.');
      }
    }
  }
  if (!scoped) return null;
  const committee = lines.findIndex(s => /^(?:SUB-COMMITTEE ON |MARITIME SAFETY COMMITTEE\b|MARINE ENVIRONMENT PROTECTION COMMITTEE\b)/i.test(s));
  const by = lines.findIndex(s => /^Submitted by\s+\S/i.test(s));
  const summary = lines.findIndex(s => /^SUMMARY$/i.test(s));
  if (committee < 0 || by <= committee || summary <= by) return null;
  const rest = lines.slice(summary + 1);
  const start = rest.findIndex(s => Object.values(headings).some(re => re.test(s)) || numbered(s));
  const table = rest.slice(0, start < 0 ? rest.length : start);
  const fields = [/^Executive summary/i, /^Strategic direction/i, /^Output/i, /^Action to be taken/i, /^Related documents/i];
  if (fields.filter(re => table.some(s => re.test(s))).length < 3) return null;

  const cover = lines.slice(committee + 1, by);
  const agenda = cover.length === 2 && /^[A-Z][^a-z]*$/.test(cover[0]);
  const annexes = rest.flatMap((s, i) => annexTitle.test(s) ? [i] : []);
  const body = start < 0 ? [] : rest.slice(start, annexes[0]);
  const annex = annexes.length === 1 ? rest.slice(annexes[0] + 1) : [];
  const paragraphs = numbers(body), sections = numbers(annex);
  const labels = {
    표지: agenda && !!cover[1], 의제명: agenda, 제목: agenda && /[a-z]/.test(cover[1]),
    요약표: fields.every(re => table.some(s => re.test(s))),
    요약문: table.some(s => /^Executive summary\s*:\s*\|?\s*[^|\s]/i.test(s)),
    관련문서: table.some(s => /^Related documents\s*:\s*\|?\s*[^|\s]/i.test(s)),
    본문: paragraphs.length > 0, 부속서: sections.length > 0,
  };
  let captionSection = null;
  for (const part of parts) {
    const caption = /^(표|그림)(?:\s*([1-9]\d*(?:~[1-9]\d*)?))?$/.exec(part);
    if (caption && captionSection !== null) {
      if (!hasCaption(annex, captionSection, caption[1], caption[2])) {
        return review('부속서에서 ‘' + part + '’의 제목과 번호를 확인해 주세요.');
      }
      continue;
    }
    captionSection = part === '부속서' ? '' : null;
    if (Object.hasOwn(headings, part)) {
      if (!underHeading(body, headings[part]).length) return review('본문에서 ‘' + part + '’ 표제와 해당 문단을 확인해 주세요.');
      continue;
    }
    if (Object.hasOwn(labels, part)) {
      if (!labels[part]) return review('영문 원문에서 ‘' + part + '’에 해당하는 표제를 확인해 주세요.');
      continue;
    }
    const ref = /^(배경|본문|결론|요청|부속서)\s*(\d+(?:[·~]\d+)?)(항|절)$/.exec(part);
    if (!ref) return review('‘' + part + '’의 항 또는 절 번호를 확인해 주세요.');
    const [, scope, spec, unit] = ref;
    const isAnnex = scope === '부속서';
    const missing = () => review('‘' + part + '’의 번호와 소속을 영문 원문에서 확인해 주세요.');
    if (isAnnex !== (unit === '절') || !includesNumbers(isAnnex ? sections : paragraphs, spec)) return missing();
    if (headings[scope] && !includesNumbers(underHeading(body, headings[scope]), spec)) return missing();
    if (isAnnex && /^\d+$/.test(spec)) captionSection = spec;
  }
  return { state: 'matched', reason: 'IMO 영문 원문의 해당 표제와 위치를 확인했습니다.' };
}
