// 사용자가 묶음별로 미리 확인한 mail.handoff 기록만 한 번 실행한다.
// 승인은 이 프로필에만 보관한다. 동기화하는 메일 장부에는 성공한 송부 이력만 남긴다.
import { buildZip } from '../src/zip.js';
import { liveAssignments } from './consult.js';
import { handoffEntries, handoffMessage } from './handoff.js';
import { handoffScope } from './handoffready.js';

const KEY = 'mailtrackHandoffJobs';
export const TEAMS_ZIP_MAX = 2_900_000;
export const AUTO_STATE = '전원 필수 서류 수신 · 자동 송부';
const overlap = (job, ids) => job.ids.some(id => ids.includes(id));
const sent = p => p.handoff && !p.handoffStale;
const target = (entry, item, person) => entry.itemId === item.id && entry.address === person.address;
const changed = '위원이나 과제 정보가 바뀌었습니다. 송부 대상을 다시 확인해 주세요.';
const uncertain = '송부 결과를 확인하지 못했습니다. 보낸 내역을 확인한 뒤 남은 위원만 직접 보내세요.';
const evidence = person => JSON.stringify(person.rows.map(r => r.origin));

/** 자동 송부에서는 필수 서류의 근거가 된 첨부만 골라 담는다. 한 파일에 여러 서류가 들어갈 수 있다. */
function packet(person, files, input, now) {
  const attachments = person.attachments.filter(a => person.rows.some(r =>
    r.origin?.messageId === a.messageId && r.origin?.attachmentId === a.id));
  const made = handoffEntries({ ...person, attachments }, files, input);
  if (!attachments.length || made.missing.length || !made.files.length || made.files.some(f => !f.size)) return null;
  const bytes = buildZip(made.entries, { date: new Date(now()) });
  if (input.channel === 'teams' && bytes.length > TEAMS_ZIP_MAX) {
    throw new Error('Teams 용량을 넘는 ZIP이 있습니다. 쪽지로 변경해 주세요.');
  }
  return { name: input.file, bytes };
}

export function createHandoffAgent({ handoff, sync, loadBook, storage, lock, now = Date.now }) {
  let jobs = [];
  let running = null;
  const local = () => storage || globalThis.chrome.storage.local;
  const status = ids => jobs.find(j => overlap(j, ids));
  const read = async () => {
    const list = (await local().get(KEY))?.[KEY] || [];
    if (!Array.isArray(list)) throw new Error('자동 송부 설정을 읽지 못했습니다.');
    jobs = list;
  };
  const save = async list => {
    await local().set({ [KEY]: list });
    jobs = list;
  };
  function replace(job, next) {
    if (!jobs.includes(job)) throw new Error(changed);
    return save(jobs.flatMap(j => j === job ? (next ? [next] : []) : [j]));
  }

  /** 자동 송부를 켜는 클릭에서만 승인 기록을 만든다. 이후에는 저장된 받는 사람과 경로를 바꾸지 않는다. */
  async function enable({ ids, scope, members, to, channel, picked }) {
    if (scope.why || !to?.id || !to.name || !['memo', 'teams'].includes(channel)) throw new Error(scope.why || '담당자와 보내는 길을 확인해 주세요.');
    const entries = scope.members.filter(({ person }) => !sent(person)).map(({ item, person }) => {
      const m = members.find(x => target(x, item, person));
      if (!m || !m.plan?.project || m.person.handoffStale) throw new Error('과제와 이전 송부 이력을 확인해 주세요.');
      const input = { who: m.who, subject: m.subject, project: m.plan.project, docs: m.plan.docs || '',
        to: { id: to.id, name: to.name }, channel, file: m.name, state: AUTO_STATE, ...handoffMessage(m) };
      return { itemId: item.id, address: person.address, approval: handoff.approve(input) };
    });
    if (!entries.length || scope.members.some(({ person }) => person.handoffStale)) throw new Error('이전 송부 내역을 확인해 주세요.');
    const job = { ids, fingerprint: scope.fingerprint, entries, to, channel, picked, state: 'waiting', at: now() };
    await lock(async () => {
      await read();
      if (status(ids)) throw new Error('등록된 자동 송부가 있습니다. 설정을 다시 열어 주세요.');
      const latest = handoffScope(await loadBook(), ids);
      if (latest.why || latest.fingerprint !== scope.fingerprint) throw new Error(changed);
      await save([...jobs, job]);
    });
  }

  const cancel = ids => lock(async () => {
    await read();
    await save(jobs.filter(j => !overlap(j, ids)));
  });

  // 다른 창에서 열린 수동 팝업도 같은 잠금을 쓰고, 송부 직전 다른 창의 성공 기록을 대조한다.
  const manual = (m, fn) => lock(async () => {
    await read();
    if (status([m.itemId])) throw new Error('목록의 송부 창에서 자동 송부를 먼저 해제해 주세요.');
    const item = (await loadBook()).items.find(it => it.id === m.itemId);
    const last = item?.consult?.handoffs?.find(h => h.address === m.address);
    if (!item || last?.at !== m.person.handoff?.at) throw new Error('송부 이력이 바뀌었습니다. 송부 창을 다시 열어 주세요.');
    return fn();
  });

  function current(book, job) {
    const s = handoffScope(book, job.ids);
    if (s.why || s.fingerprint !== job.fingerprint || s.members.some(({ person }) => person.handoffStale)) throw new Error(s.why || changed);
    // 성공한 갱신의 error에는 다른 묶음의 경고도 들어온다. 실패한 조회만 전역으로 보류한다.
    if (book.lastSync?.at && !book.lastSync.ok) s.wait = '메일 갱신이 끝나면 다시 확인합니다.';
    return s;
  }

  async function prepare(job, scope) {
    const out = [];
    const plans = new Map(), files = new Map(), lookups = new Map();
    for (const { item, person } of scope.members) {
      if (sent(person)) continue;
      const entry = job.entries.find(x => target(x, item, person));
      const i = entry?.approval?.record?.input;
      if (!i || i.to?.id !== job.to.id || i.to.name !== job.to.name || i.channel !== job.channel) throw new Error(changed);
      // 예전 승인에는 기안함에서 보완한 공문이나 편집 문구가 없다. 원래 비교 범위를 유지한다.
      if (!plans.has(item.id)) plans.set(item.id, await handoff.plan({
        assignments: liveAssignments(item), sentAt: i.messageTitle ? item.sentAt : undefined, lookups,
      }));
      const plan = plans.get(item.id);
      if (plan.project !== i.project || (plan.card?.name || item.subject) !== i.subject || (plan.docs || '') !== (i.docs || '')) throw new Error(changed);
      if (!job.picked && plan.to?.id !== i.to.id) throw new Error('과제 행정담당자가 바뀌었거나 확인되지 않습니다.');
      if (!files.has(item.id)) files.set(item.id, await sync.files(item.id));
      const file = packet(person, files.get(item.id), i, now);
      if (!file) return null;
      out.push({ entry, file, stamp: person.sign, origins: evidence(person) });
    }
    if (out.length) {
      const matches = (await handoff.find(job.to.name)).filter(h => h.id === job.to.id && h.name === job.to.name);
      if (matches.length !== 1 || (job.to.dept && matches[0].dept !== job.to.dept)) throw new Error('받는 사람의 사내 ID와 부서를 다시 확인해 주세요.');
    }
    return out;
  }

  async function deliver(job) {
    let active = job;
    const stop = why => replace(active, { ids: job.ids, state: 'stopped', why, to: job.to, channel: job.channel });
    try {
      const scope = current(await loadBook(), job);
      if (scope.wait) { job.why = scope.wait; return; }
      // 한 위원이라도 파일을 만들 수 없으면 첫 통도 보내지 않는다.
      const packets = await prepare(job, scope);
      if (!packets) { job.why = '이 PC에 저장되지 않은 필수 서류가 있습니다. 파일을 다시 불러오세요.'; return; }
      if (packets.length) {
        // 원격 전송 전에 승인부터 소비한다. 창이 닫히거나 성공 기록 저장이 실패해도 재시작 때 재전송하지 않는다.
        await stop(uncertain);
        active = status(job.ids);
      }
      for (const { entry, file, stamp, origins } of packets) {
        const fresh = current(await loadBook(), job);
        const member = fresh.members.find(({ item, person }) => target(entry, item, person));
        if (fresh.wait || member?.person.sign !== stamp || evidence(member.person) !== origins) throw new Error(changed);
        if (sent(member.person)) continue;
        const result = await handoff.sendApproved({ approval: entry.approval, file });
        if (!result?.ok) throw new Error(uncertain);
        const { to, channel } = entry.approval.record.input;
        const saved = await sync.saveConsultHandoff(entry.itemId, { address: entry.address, stamp, to, channel, file: file.name, auto: true });
        if (!saved?.consult?.handoffs?.some(h => h.address === entry.address && h.stamp === stamp)) throw new Error(uncertain);
      }
      await replace(active, null);
    } catch (err) {
      if (active === job) await stop(String(err?.message || '자동 송부 준비 실패').slice(0, 170));
      // 전송을 시도했다면 결과 불명 상태를 유지한다.
    }
  }

  async function check() {
    return lock(async () => {
      await read();
      for (const job of jobs) {
        if (job.state !== 'waiting') continue;
        running = job;
        try { await deliver(job); } finally { running = null; }
      }
    });
  }
  return { enable, cancel, manual, check, status, read: () => lock(read), scope: handoffScope,
    busy: id => !!running?.ids.includes(id), active: () => jobs.some(j => j.state === 'waiting') };
}
