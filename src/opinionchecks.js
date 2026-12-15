// 검토 위치와 문항을 독립적으로 대조한다. 원문과 Claude 입력은 검증하는 동안만 사용한다.
import { docTag, opinionInput, opinionSources, spreadNote, OPINION_LIMITS } from './opiniondraft.js';
import { checkAnchor } from './opinionanchors.js';
import { judgeLocations } from './opinionjudge.js';

const pairs = form => form.areas.flatMap(([, rows]) => rows);
const pending = n => ({ n, state: 'pending', reason: '', suggestion: '' });
const complete = question => /[?？]$/.test(question.trim());
// 같은 카드에서도 앞 건 삭제, 파일 순서·이름 변경으로 문서 이름표가 달라질 수 있다.
const stamp = job => JSON.stringify([job.no, job.key, job.files.map(f => [f.name, f.size])]);

function baseCheck(job) {
  const old = job.opinion.check;
  const key = stamp(job);
  if (old?.key === key && old.rows?.length === 25) return old;
  return { key, rows: Array.from({ length: 25 }, (_, i) => pending(i + 1)), note: '' };
}

function checkRow(row, ctx, verdict) {
  const { n, location, question } = row;
  const local = checkAnchor(location, ctx);
  let { state, reason } = local;
  // Claude의 답만으로 없는 번호를 승인하거나 찾지 못한 위치를 일치로 올리지 않는다.
  if (state !== 'error') {
    if (!complete(question)) {
      state = 'review';
      reason = '질문을 완성한 뒤 다시 확인해 주세요.';
    } else if (verdict?.state === 'error' || (state === 'matched' && verdict)) {
      ({ state, reason } = verdict);
    } else if (state === 'matched') {
      state = 'review';
      reason = '원문에서 위치를 찾았습니다. 질문과의 관련성은 확인 전입니다.';
    }
  }
  const candidate = verdict?.suggestion?.trim();
  const suggestion = state !== 'matched' && candidate && candidate !== location &&
    candidate.length <= OPINION_LIMITS.location && checkAnchor(candidate, ctx).state === 'matched' ? candidate : '';
  return { n, state, reason, suggestion };
}

/** 기존 결과 중 바뀐 문항만 다시 읽는다. 형식 검증이나 첨부 생성과 독립적으로 동작한다. */
export async function verifyLocations(job, material, previous, ask) {
  const { docs, views } = material;
  const ctx = { docs, no: job.no };
  const rows = pairs(job.opinion.form).map(([location, question], i) => ({ n: i + 1, location, question }))
    .filter(r => previous.rows[r.n - 1].state === 'pending');
  // 편집 도중 비어 있는 질문 때문에 다른 문항의 검증까지 실패하지 않도록 한다.
  const ready = rows.filter(r => complete(r.question));
  const readable = docs.filter(d => !d.unavailable).map(d => ({ ...d }));
  let note = '', answers = [];
  if (!readable.length) {
    note = docs.length ? '본문을 읽을 수 없습니다. 원본을 확인해 주세요.' : '대조할 본문이 없습니다.';
  } else if (!ready.length) {
    note = '질문을 완성하면 다시 대조합니다.';
  } else if (!ask) {
    note = 'PC에서 위치만 대조했습니다. 재검증을 누르면 Claude가 질문의 근거도 확인합니다.';
  } else {
    const input = opinionInput(job.work, readable, 70_000);
    try {
      answers = await judgeLocations({ input, views, rows: ready, ask });
      if (readable.some(d => d.cut)) note = '긴 문서의 질문 관련성은 발췌한 범위에서 확인했습니다.';
    } catch {
      note = 'Claude 검증을 마치지 못했습니다. PC에서 위치만 대조했습니다. 연결을 확인한 뒤 다시 시도하세요.';
    }
  }
  if (readable.length && readable.length !== docs.length) note = '일부 본문을 읽지 못했습니다. ' + note;
  const result = previous.rows.slice();
  for (const row of rows) {
    result[row.n - 1] = checkRow(row, ctx, answers.find(a => a.n === row.n));
  }
  return { key: previous.key, rows: result, note: note.trim() };
}

/** 검토 탭과 패널이 같은 결과를 사용한다. 타이머·검증 중 상태는 저장하지 않는다. */
export function createLocationChecks({ currentJob, sources, ask, changed }) {
  const tasks = new Map();
  const running = new WeakMap();
  const requested = new WeakSet();
  const active = (job, token) => {
    const now = currentJob(job.work.id);
    return tasks.get(job.opinion) === token && now?.opinion === job.opinion && stamp(now) === token.key;
  };
  function cancel(opinion) {
    clearTimeout(tasks.get(opinion)?.timer);
    tasks.delete(opinion);
  }
  function state(job) {
    if (!job.opinion) return null;
    const result = baseCheck(job);
    const docs = job.files.map((_, i) => ({ number: i + 1, tag: docTag(job.no, i + 1, job.files.length) }));
    const spread = spreadNote(pairs(job.opinion.form), docs);
    const busy = tasks.get(job.opinion)?.key === result.key;
    return { rows: result.rows, note: result.note, busy, spread };
  }
  // 생성 직후에는 같은 자료로 2차 검증한다. 가져온 양식과 기본 문항은 사용자가 요청하기 전까지 PC에서만 확인한다.
  function start(job, { material, manual = false, edited = 0 } = {}) {
    const opinion = job.opinion;
    if (!opinion) return;
    cancel(opinion);
    if (manual) requested.add(opinion);
    const ai = (opinion.origin === '본문 검토' || requested.has(opinion)) && ask;
    const prior = baseCheck(job);
    const rows = prior.rows.map(r => !edited || r.n === edited ? pending(r.n) : r);
    const check = opinion.check = { key: prior.key, rows, note: '' };
    const token = { key: check.key };
    tasks.set(opinion, token);
    const run = async () => {
      try {
        if (!active(job, token)) return;
        const data = material || await opinionSources({ ...job, sources: sources() });
        if (!active(job, token)) return;
        const result = await verifyLocations(job, data, check, ai);
        if (active(job, token)) opinion.check = result;
      } catch {
        if (active(job, token)) check.note = '위치를 대조하지 못했습니다. 검토 위치 재검증을 눌러 다시 시도하세요.';
      } finally {
        const publish = active(job, token);
        if (tasks.get(opinion) === token) tasks.delete(opinion);
        if (publish) changed();
      }
    };
    // 느린 검증 도중 타이핑해도 같은 건의 요청을 동시에 여러 번 보내지 않는다.
    const enqueue = () => {
      const previous = running.get(opinion);
      const task = previous ? previous.then(run) : run();
      running.set(opinion, task);
      return task;
    };
    if (edited) token.timer = setTimeout(enqueue, 1200);
    else return enqueue();
  }
  function suggestion(job, n, value) {
    if (!Number.isInteger(n) || !value || !job.opinion) return false;
    const check = state(job);
    if (check.busy || check.rows[n - 1]?.suggestion !== value) return false;
    pairs(job.opinion.form)[n - 1][0] = value;
    return true;
  }
  return { start, state, suggestion, cancel, reset() { for (const opinion of tasks.keys()) cancel(opinion); } };
}
