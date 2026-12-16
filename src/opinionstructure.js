// 문항 번호는 각 그룹의 현재 순서로 정한다. 검토 위치와 질문은 항상 한 쌍으로 옮긴다.
export const AREA = '가나다라마바사아자차카타파하';
export const MAX_QUESTIONS = 100;

export const questionCount = form => form?.areas.reduce((sum, [, rows]) => sum + rows.length, 0) ?? 0;
export const standardLayout = form => !form.customized && form.areas.length === 5 && form.areas.every(([, rows]) => rows.length === 5);

export function questionNumber(form, a, i) {
  let n = i + 1;
  for (let k = 0; k < a; k++) n += form.areas[k][1].length;
  return n;
}

export function questionIndex(form, n) {
  if (!form || !Number.isInteger(n) || n < 1) return null;
  for (const [a, [, rows]] of form.areas.entries()) {
    if (n <= rows.length) return { a, i: n - 1 };
    n -= rows.length;
  }
  return null;
}

export function questionRow(form, n) {
  const at = questionIndex(form, n);
  return at && form.areas[at.a][1][at.i];
}

export function structureProblem(form) {
  if (!Array.isArray(form?.areas) || !form.areas.length || form.areas.length > AREA.length)
    return '평가 그룹은 1~' + AREA.length + '개까지 구성할 수 있습니다.';
  for (const area of form.areas) {
    if (!Array.isArray(area) || !Array.isArray(area[1]) || !area[1].length)
      return '각 그룹에 문항이 하나 이상 필요합니다.';
  }
  if (questionCount(form) > MAX_QUESTIONS) return '평가 문항은 총 ' + MAX_QUESTIONS + '개까지 추가할 수 있습니다.';
  return '';
}

export function structureSummary(form) {
  const n = questionCount(form);
  return form.areas.length + '개 그룹 · ' + n + '문항 · ' + (n === 25 ? '총 100점' : n * 4 + '점 만점 → 100점 환산');
}

// 빈 새 문항도 편집 중인 초안으로 저장한다. 완성 여부는 출력 전에 formProblem에서 검사한다.
export function changeStructure(form, { action, a, i, to }) {
  const areas = form.areas.map(([name, rows]) => [name, rows.slice()]);
  const rows = Number.isInteger(a) && areas[a]?.[1];
  const invalid = () => { throw new Error('변경할 그룹이나 문항을 다시 선택해 주세요.'); };
  if (action !== 'addArea' && !rows) invalid();
  const move = (list, from, dest) => {
    if (dest < 0 || dest >= list.length) invalid();
    list.splice(dest, 0, ...list.splice(from, 1));
  };
  const blank = () => ['보고서 전체', ''];
  switch (action) {
    case 'addArea': areas.push(['새 평가 그룹', [blank()]]); break;
    case 'removeArea': areas.splice(a, 1); break;
    case 'areaUp': move(areas, a, a - 1); break;
    case 'areaDown': move(areas, a, a + 1); break;
    case 'addQuestion': rows.push(blank()); break;
    default:
      if (!Number.isInteger(i) || !rows[i]) invalid();
      switch (action) {
        case 'removeQuestion': rows.splice(i, 1); break;
        case 'questionUp': move(rows, i, i - 1); break;
        case 'questionDown': move(rows, i, i + 1); break;
        case 'moveQuestion':
          if (!Number.isInteger(to) || !areas[to] || to === a) invalid();
          areas[to][1].push(...rows.splice(i, 1));
          break;
        default: invalid();
      }
  }
  const next = { ...form, areas, customized: true };
  const why = structureProblem(next);
  if (why) throw new Error(why);
  return next;
}
