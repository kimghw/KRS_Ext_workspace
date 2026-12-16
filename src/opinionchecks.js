// 검토 위치와 문항을 독립적으로 대조한다. 원문과 Claude 입력은 검증하는 동안만 사용한다.
import { docTag, opinionInput, opinionSources, sourcesOf, spreadNote, locationLimit } from './opiniondraft.js';
import { checkAnchor, printedLocation, printedPages, reportFocus } from './opinionanchors.js';
import { generalQuestion, isReportPair, wholeReportQuestion } from './opinioncriteria.js';
import { judgeLocations } from './opinionjudge.js';
import { focusedDocs, repairDocs } from './opinionexcerpt.js';
import { questionCount, standardLayout } from './opinionstructure.js';

const pairs = form => form.areas.flatMap(([, rows]) => rows);
const pending = n => ({ n, state: 'pending', reason: '', suggestion: '', checked: false });
const complete = question => /[?？]$/.test(question.trim());
const unfinished = form => !standardLayout(form) &&
  pairs(form).some(([location, question]) => !location.trim() || !complete(question));
// '보고서 전체'가 유효한 범위가 되기 전에 보류된 공통 문항도 한 번만 재검증한다.
const CHECK_VERSION = 6;
// 예전 결과는 원문과 질문을 모두 대조해야만 일치가 가능했다.
const checkedRow = r => r.checked ?? r.state === 'matched';
// 같은 카드에서도 앞 건 삭제, 파일 순서·이름 변경으로 문서 이름표가 달라질 수 있다.
function stamp(job) {
  const key = [job.no, job.key, job.files.map(f => [f.name, f.size])];
  const { form } = job.opinion;
  // 기본 양식의 저장 키는 유지하고, 문항 수가 같아도 그룹 사이를 이동했다면 다시 대조한다.
  if (!standardLayout(form)) key.push(form.areas.map(([, rows]) => rows.length));
  return JSON.stringify(key);
}

function baseCheck(job) {
  const old = job.opinion.check;
  const key = stamp(job);
  const length = questionCount(job.opinion.form);
  if (old?.key === key && old.rows?.length === length) return old;
  return { key, rows: Array.from({ length }, (_, i) => pending(i + 1)), note: '' };
}

// 원문에서 확인한 위치만 최종 검증 후보로 삼는다. 공통 문항을 한 문서로 좁히지 않는다.
const whole = value => /보고서\s*전체/.test(value);
// 두 시험보고서에서 공통 질문도 문서별로 해당 근거를 찾는다. 전체 평가는 구성 등 총평에만 허용한다.
const contextOf = (job, docs) => ({ docs, no: job.no, reportPair: isReportPair(job.files) || isReportPair(docs) });
const allowWhole = (ctx, question) => ctx.reportPair ? wholeReportQuestion(question) : generalQuestion(question);
const needsLocation = '구체적인 판단 대상이 있는 문항은 해당 절·표·그림 등 원문 위치가 필요합니다.';
function validCandidate(candidate, location, ctx, question) {
  if (!candidate || candidate === location || candidate.length > locationLimit(ctx.docs.length) ||
      /[\r\n]|PDF/i.test(candidate) || checkAnchor(candidate, ctx).state !== 'matched') return false;
  // 구성·완성도 공통 문항의 전체 범위를 자동으로 좁히지 않는다. 직접 바꾼 질문과 위치는 그대로 대조한다.
  if (whole(location) && !whole(candidate) && wholeReportQuestion(question)) return false;
  if (reportFocus(location) && wholeReportQuestion(question) && !reportFocus(candidate)) return false;
  const original = sourcesOf(location).filter(n => ctx.docs.some(d => d.number === n));
  const next = sourcesOf(candidate);
  if (whole(candidate)) {
    if (!allowWhole(ctx, question)) return false;
    if (ctx.docs.length > 1 && (original.length !== next.length || !original.every(n => next.includes(n)))) return false;
  }
  return original.length < 2 || original.every(n => next.includes(n));
}

function reportScope(location, question, ctx) {
  if (!allowWhole(ctx, question) || whole(location) || checkAnchor(location, ctx).state === 'error') return '';
  const tags = ctx.docs.length > 1 ? sourcesOf(location).map(n => ctx.no ? ctx.no + '-' + n : n) : [];
  const prefix = tags.length ? (ctx.no ? '자문' : '자료') + tags.join('·') + ' ' : '';
  const candidate = prefix + '보고서 전체';
  return validCandidate(candidate, location, ctx, question) ? candidate : '';
}

// 조치 흐름의 한 단계만 새로 찾은 경우 기존 근거도 보존한다. 칸을 넘으면 실제 소제목과
// 인쇄 쪽수가 모두 분명할 때만 쪽 번호로 줄인다. 실패하면 마지막 단계만으로 교체하지 않는다.
function linkedSections(location, addition, question, ctx) {
  if (ctx.docs.length !== 1 || !/(?:절차|흐름|순서|인계|단계)/.test(question) ||
      !/^\d+(?:\.\d+)+(?:·\d+(?:\.\d+)+)*$/.test(location) ||
      !/^\d+(?:\.\d+)+(?:·\d+(?:\.\d+)+)*$/.test(addition)) return null;
  const refs = [...new Set([...location.split('·'), ...addition.split('·')])];
  if (refs.length <= location.split('·').length) return '';
  const merged = refs.join('·');
  if (validCandidate(merged, location, ctx, question)) return merged;
  const pages = new Set();
  const chunks = ctx.docs[0].text.split(/^\[PDF (\d+)쪽\]$/m);
  for (const ref of refs) {
    const heading = new RegExp('^[ \\t]*' + ref.replace(/\./g, '\\.') + '[ \\t]+\\p{L}', 'mu');
    const found = [];
    for (let i = 1; i < chunks.length; i += 2) {
      if (heading.test(chunks[i + 1])) found.push(chunks[i]);
    }
    if (found.length !== 1) return '';
    pages.add(found[0]);
  }
  const candidate = printedLocation('PDF ' + [...pages].join('·') + '쪽', ctx);
  return validCandidate(candidate, location, ctx, question) ? candidate : '';
}

// 표·절 등의 문서 번호만 빠졌거나 잘못된 경우, 해당 위치를 찾은 문서가 유일할 때만 후보를 만든다.
function uniqueLocation(location, ctx) {
  if (ctx.docs.length < 2 || sourcesOf(location).length > 1) return '';
  const place = location.replace(/^\s*\[?(?:자문\s*\d+(?:\s*-\s*\d+)?|자료\s*\d+)\]?\s*/, '').trim();
  if (!place || /자문\s*\d+|자료\s*\d+/.test(place)) return '';
  const found = ctx.docs.map(d => d.tag + ' ' + place)
    .filter(value => validCandidate(value, location, ctx));
  return found.length === 1 ? found[0] : '';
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
  if (verdict && state !== 'matched' && verdict.reason !== reason) {
    reason += ' 문항 대조 결과 ' + verdict.reason;
  }
  if (whole(location) && !allowWhole(ctx, question) && state === 'matched') {
    state = 'review';
    reason = needsLocation;
  }
  const raw = verdict?.suggestion?.trim();
  const candidate = /PDF/i.test(raw) ? printedLocation(raw, ctx) : raw;
  const suggestion = state !== 'matched' && validCandidate(candidate, location, ctx, question) ? candidate : '';
  return { n, state, reason, suggestion, checked: !!verdict };
}

/** 기존 결과 중 바뀐 문항만 다시 읽는다. 형식 검증이나 첨부 생성과 독립적으로 동작한다. */
export async function verifyLocations(job, material, previous, ask, phase) {
  const { docs, views } = material;
  const ctx = contextOf(job, docs);
  const rows = pairs(job.opinion.form).map(([location, question], i) => ({ n: i + 1, location, question }))
    .filter(r => previous.rows[r.n - 1].state === 'pending');
  // 편집 도중 비어 있는 질문 때문에 다른 문항의 검증까지 실패하지 않도록 한다.
  const ready = rows.filter(r => complete(r.question));
  if (phase === 'repair') {
    for (const row of ready) row.issue = previous.rows[row.n - 1].reason;
  }
  const available = docs.filter(d => !d.unavailable);
  // 본문이 입력 한도 안에 있으면 보정·최종 단계에서도 발췌로 근거를 누락시키지 않는다.
  const readable = phase === 'repair' ? repairDocs(available, ready, 68_000)
    : phase === 'final' ? focusedDocs(available, ready, 68_000) : available.map(d => ({ ...d }));
  let note = '', answers = [];
  if (!readable.length) {
    note = docs.length ? '본문을 읽을 수 없습니다. 원본을 확인해 주세요.' : '대조할 본문이 없습니다.';
  } else if (!ready.length) {
    note = '질문을 완성하면 다시 대조합니다.';
  } else if (!ask) {
    note = 'PC에서 위치만 대조했습니다. 검증 시작을 누르면 Claude가 질문의 근거도 확인합니다.';
  } else {
    // 파일 순서와 인쇄 쪽수가 다를 때 검토자가 같은 숫자의 다른 면을 읽지 않도록 한다.
    // 원문과 발췌용 표지는 유지하고, 새 위치를 대조하는 입력에서만 인쇄 번호를 앞에 쓴다.
    const showPrinted = ctx.reportPair && !ready.some(r => /PDF/i.test(r.location));
    const displayed = !showPrinted ? readable : readable.map(d => {
      const full = available.find(doc => doc.number === d.number);
      if (!full || full.cut) return d;
      const pages = printedPages(full.text);
      const text = d.text.replace(/^\[PDF (\d+)쪽\]$/gm, (_, n) => {
        const printed = pages.get(Number(n));
        return printed ? '[보고서 ' + printed + '쪽]' : '[인쇄 번호 미확인]';
      });
      return { ...d, text };
    });
    const input = opinionInput(job.work, displayed, 70_000);
    try {
      answers = await judgeLocations({ input, views, rows: ready, ask, phase, documentCount: docs.length });
      if (displayed.some(d => d.cut)) note = '긴 문서의 질문 관련성은 발췌한 범위에서 확인했습니다.';
    } catch (err) {
      const reason = err?.message || '';
      // 원문이나 외부 오류 전문은 초안에 남기지 않는다.
      note = 'Claude 검증을 마치지 못했습니다. ' +
        (/^(?:검토 위치 확인 결과|검토 자료와 문항이 입력 한도|\d+번 문항의 대체 위치)/.test(reason)
          ? reason : 'PC에서 위치만 대조했습니다. 연결을 확인한 뒤 다시 시도하세요.');
    }
  }
  if (readable.length && readable.length !== docs.length) note = '일부 본문을 읽지 못했습니다. ' + note;
  const result = previous.rows.slice();
  for (const row of rows) {
    result[row.n - 1] = checkRow(row, ctx, answers.find(a => a.n === row.n));
  }
  return { key: previous.key, rows: result, note: note.trim(), verified: answers.length > 0 };
}

/** 검토 탭과 패널이 같은 결과를 사용한다. 타이머·검증 중 상태는 저장하지 않는다. */
export function createLocationChecks({ currentJob, sources, ask, changed, progress = () => {} }) {
  const tasks = new Map();
  const running = new WeakMap();
  // 같은 화면에서 연결 실패로 계속 호출하지 않는다. 새로 열면 실패 건은 다시 시도한다.
  const stopped = new WeakSet();
  const useAI = opinion => ask && (opinion.origin === '본문 검토' || opinion.origin === '기존 문항 유지' ||
    opinion.check?.requested || opinion.check?.verified);
  const active = (job, token) => {
    const now = currentJob(job.work.id);
    return tasks.get(job.opinion) === token && now?.opinion === job.opinion && stamp(now) === token.key &&
      pairs(now.opinion.form).every((row, i) => row === token.questions[i]);
  };
  function cancel(opinion) {
    clearTimeout(tasks.get(opinion)?.timer);
    tasks.delete(opinion);
  }
  function state(job) {
    if (!job.opinion) return null;
    const result = baseCheck(job);
    const docs = job.files.map((_, i) => ({ number: i + 1, tag: docTag(job.no, i + 1, job.files.length) }));
    const questions = pairs(job.opinion.form);
    const spread = standardLayout(job.opinion.form) ? spreadNote(questions, docs) : '';
    const paired = isReportPair(job.files);
    const task = tasks.get(job.opinion);
    const busy = task?.key === result.key;
    const retry = busy && task.retry;
    const rows = (retry || result.rows).map(r => {
      // 이전 버전에서 전체 범위를 일괄 승인하거나 추천한 결과도 그대로 노출하지 않는다.
      const [location, question] = questions[r.n - 1] || [];
      const specific = paired && !wholeReportQuestion(question);
      const hide = /PDF/i.test(r.suggestion) || (specific && whole(r.suggestion));
      const row = { ...r, checked: checkedRow(r), suggestion: hide ? '' : r.suggestion };
      if (specific && whole(location) && row.state === 'matched') {
        row.state = 'review';
        row.reason = needsLocation;
      }
      return row;
    });
    const checked = rows.filter(r => r.checked).length;
    const status = busy ? 'running' : result.failed ? 'failed' : checked === rows.length ? 'complete'
      : rows.some(r => r.state === 'pending') || checked ? 'pending' : 'local';
    return { rows, checked, status, note: result.note, busy, rechecking: !!retry, phase: busy ? task.phase : '', spread };
  }
  // 원문에서 찾은 대체 위치는 임시 양식에만 넣는다. 최종 검증에는 기존 판정·제안을 전달하지 않는다.
  async function recheck(job, data, first, token, only) {
    const questions = pairs(job.opinion.form);
    const rows = first.rows.map(r => r.state !== 'matched' && (!only || only.has(r.n)) &&
      complete(questions[r.n - 1][1]) ? pending(r.n) : r);
    const count = rows.filter(r => r.state === 'pending').length;
    if (!count) return first;
    token.retry = rows;
    token.phase = 'repair';
    progress(job, count, token.phase);
    if (!active(job, token)) return first;
    const search = rows.map(r => r.state === 'pending' ? { ...r, reason: first.rows[r.n - 1].reason } : r);
    const next = await verifyLocations(job, data, { ...first, rows: search }, token.ask, 'repair');
    if (!active(job, token)) return first;
    if (!next.verified) {
      return { ...first, failed: true, note: '자동 재검증을 마치지 못해 이전 판정을 유지합니다. ' + next.note };
    }
    next.note = [count + '문항을 자동 재검증했습니다.', next.note].filter(Boolean).join(' ');
    const ctx = contextOf(job, data.docs);
    const temp = structuredClone(job.opinion.form);
    const proposed = pairs(temp), candidates = new Map();
    for (const { n, state } of rows) {
      const row = next.rows[n - 1];
      if (state !== 'pending' || row.state === 'matched') continue;
      const [location, question] = questions[n - 1];
      const prior = first.rows[n - 1].suggestion;
      // 자료가 질문과 무관하다는 오류에 대해 다른 근거조차 없으면 범위를 넓혀 덮지 않는다.
      const scope = job.opinion.reportType && (row.state === 'review' || row.suggestion)
        ? reportScope(location, question, ctx) : '';
      const linked = row.state === 'review' ? linkedSections(location, row.suggestion || prior, question, ctx) : null;
      if (linked === '') { row.suggestion = ''; continue; }
      const candidate = scope || linked || row.suggestion || (validCandidate(prior, location, ctx, question) ? prior : '') ||
        (checkAnchor(location, ctx).state === 'error' ? uniqueLocation(location, ctx) : '');
      if (!candidate) continue;
      proposed[n - 1][0] = candidate;
      candidates.set(n, { location, question, candidate });
    }
    if (!candidates.size) return next;
    token.phase = 'final';
    token.retry = next.rows.map(r => candidates.has(r.n) ? pending(r.n) : r);
    progress(job, candidates.size, token.phase);
    if (!active(job, token)) return first;
    const draft = { ...job, opinion: { ...job.opinion, form: temp } };
    const final = await verifyLocations(draft, data, { ...next, rows: token.retry }, token.ask, 'final');
    if (!active(job, token)) return first;
    if (!final.verified) {
      next.failed = true;
      next.note += ' 최종 검증에 실패해 기존 위치를 유지했습니다.';
      return next;
    }
    const corrected = [];
    for (const [n, { location, question, candidate }] of candidates) {
      const result = final.rows[n - 1];
      const current = questions[n - 1];
      if (current[0] !== location || current[1] !== question) continue;
      if (result.state === 'matched') {
        current[0] = candidate;
        next.rows[n - 1] = { ...result, previousLocation: location };
        corrected.push(n);
      } else {
        const original = next.rows[n - 1];
        original.suggestion = '';
        original.reason += ' 대체 위치 ‘' + candidate + '’ 최종 검증 보류. ' + result.reason;
      }
    }
    if (corrected.length) {
      token.corrected = corrected;
      next.note += ' ' + corrected.join('·') + '번은 최종 검증을 통과해 위치를 자동 보정했습니다.';
    } else next.note += ' 최종 검증 결과 기존 위치를 유지했습니다.';
    return next;
  }
  // 가져온 양식과 기본 문항은 사용자가 요청하기 전까지 PC에서만 확인한다.
  function start(job, { material, manual = false, edited = 0, restructured = false, resume = false } = {}) {
    const opinion = job.opinion;
    if (!opinion) return;
    cancel(opinion);
    const prior = baseCheck(job);
    // 사용자가 대조를 시작한 양식만 저장·복원 뒤에도 이어서 검증한다.
    const ai = (manual || useAI(opinion)) && ask;
    const requested = !!ai;
    const modified = edited || restructured;
    const rows = resume ? prior.rows : prior.rows.map(r => restructured || !edited || r.n === edited ? pending(r.n) : r);
    const check = opinion.check = { key: prior.key, rows, note: '', requested };
    // 그룹·질문 추가 직후 빈 문항이 남아 있는 동안에는 나머지 문항도 한꺼번에 대조할 수 있게 기다린다.
    if (unfinished(opinion.form)) {
      check.note = '검토 위치를 채우고 질문을 물음표로 끝내면 대조합니다.';
      return;
    }
    const token = { key: check.key, questions: pairs(opinion.form) };
    // 검증 도중 순서가 바뀌면 남은 묶음은 요청하지 않는다.
    token.ask = ai && ((...args) => active(job, token) && ai(...args));
    tasks.set(opinion, token);
    const fail = note => {
      // 편집한 문항에는 수정 전 판정을 되살리지 않는다.
      opinion.check = { ...(modified ? check : prior), requested, failed: true, autoDone: undefined, retryFull: manual, note };
      stopped.add(opinion.check);
    };
    const run = async () => {
      try {
        if (!active(job, token)) return;
        const data = material || await opinionSources({ ...job, sources: sources() });
        if (!active(job, token)) return;
        // 읽지 못한 문서에도 같은 위치가 있을 수 있으므로 후보를 찾기 전에 중단한다.
        if (ai && (!data.docs.length || data.docs.length < job.files.length || data.docs.some(d => d.unavailable))) {
          return fail('원문을 모두 읽지 못해 검증을 마치지 못했습니다. 원본을 확인한 뒤 다시 시도하세요.');
        }
        const pendingNos = new Set(rows.filter(r => r.state === 'pending').map(r => r.n));
        let result = pendingNos.size ? await verifyLocations(job, data, check, token.ask) : check;
        if (!active(job, token)) return;
        if (manual && !result.verified) {
          result.failed = true;
        } else if (ai) {
          opinion.check = { ...result, requested };
          // 구버전에서 한 문항만 편집한 경우 나머지 미완료 문항도 이어서 검증한다.
          const only = edited && prior.autoDone === CHECK_VERSION ? pendingNos : null;
          result = await recheck(job, data, result, token, only);
        }
        if (active(job, token)) {
          if (result.failed && !modified && prior.rows.some(checkedRow)) {
            return fail('검증을 마치지 못해 이전 판정을 유지합니다. ' + result.note);
          }
          const done = ai && !result.failed && result.rows.every(checkedRow);
          opinion.check = { ...result, requested, autoDone: done ? CHECK_VERSION : undefined };
          if (!done) stopped.add(opinion.check);
        }
      } catch {
        if (active(job, token)) fail('위치를 대조하지 못했습니다. 다시 시도를 눌러 주세요.');
      } finally {
        const publish = active(job, token);
        if (tasks.get(opinion) === token) tasks.delete(opinion);
        if (publish) changed(job, token.corrected || []);
      }
    };
    // 느린 검증 도중 타이핑해도 같은 건의 요청을 동시에 여러 번 보내지 않는다.
    const enqueue = () => {
      const previous = running.get(opinion);
      const task = previous ? previous.then(run) : run();
      running.set(opinion, task);
      return task;
    };
    if (modified) token.timer = setTimeout(enqueue, 1200);
    else return enqueue();
  }
  function suggestion(job, n, value) {
    if (!Number.isInteger(n) || !value || !job.opinion) return false;
    const check = state(job);
    if (check.busy || check.rows[n - 1]?.suggestion !== value) return false;
    pairs(job.opinion.form)[n - 1][0] = value;
    return true;
  }
  // 저장된 카드의 미완료 건을 하나씩 이어 간다. 다시 그리거나 카드를 다시 열어도 같은 결과는 반복하지 않는다.
  function resume(jobs) {
    if (!ask || tasks.size) return;
    const needsCheck = j => {
      if (!j.opinion || !j.files.length || !useAI(j.opinion) || unfinished(j.opinion.form)) return false;
      const prior = baseCheck(j);
      // 범위 변경과 무관한 예전 개별 양식은 이번 변경만으로 다시 호출하지 않는다.
      if ([4, 5].includes(prior.autoDone) && !prior.failed && !j.opinion.reportType) return false;
      return !stopped.has(prior) && prior.autoDone !== CHECK_VERSION &&
        (prior.failed || prior.rows.some(r => r.state !== 'matched')) &&
        j.files.some(f => sources().some(s => s.name === f.src && s.dataUrl));
    };
    // 오류가 남은 건부터 처리한다. 앞 건의 단순 확인 필요 항목 때문에 보정이 늦어지지 않게 한다.
    const job = jobs.find(j => j.opinion?.check?.rows?.some(r => r.state === 'error') && needsCheck(j)) ||
      jobs.find(needsCheck);
    if (job) return start(job, baseCheck(job).retryFull ? { manual: true } : { resume: true });
  }
  return { start, resume, state, suggestion, cancel,
    correcting: () => [...tasks.keys()].some(useAI),
    reset() { for (const opinion of tasks.keys()) cancel(opinion); } };
}
