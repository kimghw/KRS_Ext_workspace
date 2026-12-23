// 사용자가 묶음별로 미리 확인한 mail.handoff 기록만 한 번 실행한다.
// 승인은 이 프로필에만 보관한다. 동기화하는 메일 장부에는 성공한 송부 이력만 남긴다.
import { consultPeople, liveAssignments } from './consult.js';
import { handoffGroup } from './handoff.js';
import { handoffPdf, handoffZip, handoffZipSize } from './handoffpdf.js';
import { handoffScope } from './handoffready.js';

const KEY = 'mailtrackHandoffJobs';
export const TEAMS_ZIP_MAX = 2_900_000;
export const AUTO_STATE = '전원 필수 서류 수신 · 자동 송부';
const overlap = (job, ids) => job.ids.some(id => ids.includes(id));
const sent = p => p.handoff && !p.handoffStale;
const target = (entry, item, person) => entry.itemId === item.id && entry.address === person.address;
const changed = '위원이나 과제 정보가 바뀌었습니다. 송부 대상을 다시 확인해 주세요.';
const uncertain = '발송 결과를 확인하지 못했습니다. 중복 발송을 피하려면 보낸 내역을 먼저 확인해 주세요.';
const reapprove = '위원별로 따로 보내던 자동 송부가 중지됐습니다. 해제 후 위원별 PDF를 ZIP 하나로 보내는 내용을 다시 승인해 주세요.';
const evidence = person => JSON.stringify(person.rows.map(r => [r.name, r.origin]));
const stopped = ({ ids, to, channel }, why) => ({ ids, state: 'stopped', why, to, channel });
// 승인을 받은 한 통의 기록에는 없는 ZIP 내부의 순서·위원별 파일명·관련 공문도 고정한다.
const fingerprint = (scope, entries) => JSON.stringify([scope.fingerprint,
  entries.map(e => [e.itemId, e.address, e.name, e.subject, e.docs])]);

// 한 통에 넣겠다고 승인한 명단 그대로만 보낸다. 기다리는 사이 일부만 따로 보내도 다시 확인한다.
function checkMembers(scope, entries) {
  const pending = scope.members.filter(({ person }) => !sent(person));
  if (!entries.length || pending.length !== entries.length || scope.members.some(({ person }) => person.handoffStale) ||
      pending.some(({ item, person }) => !entries.some(e => target(e, item, person)))) throw new Error(changed);
}

export function createHandoffAgent({ handoff, sync, bundle, loadBook, storage, lock, now = Date.now }) {
  let jobs = [];
  let running = null;
  const local = () => storage || globalThis.chrome.storage.local;
  const status = ids => jobs.find(j => overlap(j, ids));
  const read = async () => {
    const list = (await local().get(KEY))?.[KEY] || [];
    if (!Array.isArray(list)) throw new Error('자동 송부 설정을 읽지 못했습니다.');
    // 예전 승인은 위원별 여러 통·원본 첨부에 대한 것이다. 새 합본에 쓸 수 없다.
    if (list.some(j => j.state === 'waiting' && !j.approval)) {
      await save(list.map(j => j.state === 'waiting' && !j.approval ? stopped(j, reapprove) : j));
    } else jobs = list;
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
  async function enable({ ids, scope, members, to, channel, picked, input }) {
    if (scope.why || !to?.id || !to.name || !['memo', 'teams'].includes(channel)) throw new Error(scope.why || '담당자와 보내는 길을 확인해 주세요.');
    if (members.length !== scope.members.length || input?.state !== AUTO_STATE || input.count != null ||
        input.to?.id !== to.id || input.to.name !== to.name || input.channel !== channel || !input.project ||
        !input.messageTitle?.trim() || !input.messageBody?.trim() || !/\.zip$/i.test(input.file)) throw new Error(changed);
    for (const { item, person } of scope.members) {
      const m = members.find(x => target(x, item, person));
      if (m?.plan?.project !== input.project || m.person.sign !== person.sign || m.person.handoffStale ||
          m.person.handoff?.at !== person.handoff?.at || !/\.pdf$/i.test(m.name)) throw new Error(changed);
    }
    const pending = members.filter(m => !sent(m.person));
    if (!pending.length || Object.entries(handoffGroup(pending)).some(([k, v]) => input[k] !== v)) throw new Error(changed);
    const entries = pending.map(m => ({
      itemId: m.itemId, address: m.address, name: m.name, subject: m.subject, docs: m.plan.docs || '',
    }));
    checkMembers(scope, entries);
    await lock(async () => {
      await read();
      if (status(ids)) throw new Error('등록된 자동 송부가 있습니다. 설정을 다시 열어 주세요.');
      const latest = handoffScope(await loadBook(), ids);
      if (latest.why || latest.fingerprint !== scope.fingerprint) throw new Error(changed);
      checkMembers(latest, entries);
      const job = { ids, fingerprint: fingerprint(scope, entries), entries, approval: handoff.approve(input), to, channel, picked, state: 'waiting', at: now() };
      await save([...jobs, job]);
    });
  }

  const cancel = ids => lock(async () => {
    await read();
    await save(jobs.filter(j => !overlap(j, ids)));
  });

  // 다른 창에서 열린 수동 팝업도 같은 잠금을 쓰고, 송부 직전 다른 창의 성공 기록을 대조한다.
  const manual = (members, fn) => lock(async () => {
    await read();
    if (!members.length) throw new Error(changed);
    if (status(members.map(m => m.itemId))) throw new Error('목록의 송부 창에서 자동 송부를 먼저 해제해 주세요.');
    const book = await loadBook();
    for (const m of members) {
      const item = book.items.find(it => it.id === m.itemId);
      const p = consultPeople(item).find(person => person.address === m.address);
      if (!p?.confirm || p.sign !== m.person.sign || p.handoff?.at !== m.person.handoff?.at) {
        throw new Error('서류나 송부 이력이 바뀌었습니다. 송부 창을 다시 열어 주세요.');
      }
    }
    return fn();
  });

  function current(book, job) {
    const s = handoffScope(book, job.ids);
    if (s.why || fingerprint(s, job.entries) !== job.fingerprint) throw new Error(s.why || changed);
    checkMembers(s, job.entries);
    // 성공한 갱신의 error에는 다른 묶음의 경고도 들어온다. 실패한 조회만 전역으로 보류한다.
    if (book.lastSync?.at && !book.lastSync.ok) s.wait = '메일 갱신이 끝나면 다시 확인합니다.';
    return s;
  }

  async function prepare(job, scope) {
    const i = job.approval.record?.input;
    if (i?.state !== AUTO_STATE || i.count != null || i.to?.id !== job.to.id || i.to.name !== job.to.name ||
        i.channel !== job.channel || !i.messageTitle?.trim() || !i.messageBody?.trim() ||
        !job.approval.confirmed || job.approval.confirmed !== job.approval.record.hash) throw new Error(changed);
    const pdfs = [], checks = [];
    const plans = new Map(), files = new Map(), lookups = new Map();
    for (const entry of job.entries) {
      const { item, person } = scope.members.find(m => target(entry, m.item, m.person));
      if (!plans.has(item.id)) plans.set(item.id, await handoff.plan({
        assignments: liveAssignments(item), sentAt: item.sentAt, lookups,
      }));
      const plan = plans.get(item.id);
      if (plan.project !== i.project || (plan.card?.name || item.subject) !== entry.subject || (plan.docs || '') !== entry.docs) throw new Error(changed);
      if (!job.picked && plan.to?.id !== i.to.id) throw new Error('과제 행정담당자가 바뀌었거나 확인되지 않습니다.');
      if (!files.has(item.id)) files.set(item.id, await sync.files(item.id));
      checks.push({ entry, stamp: person.sign, origins: evidence(person) });
      const bytes = await handoffPdf(person, files.get(item.id), bundle, { auto: true, pdfByDigest: sync.pdfByDigest });
      pdfs.push({ name: entry.name, bytes });
    }
    if (i.channel === 'teams' && handoffZipSize(pdfs) > TEAMS_ZIP_MAX) {
      throw new Error('합본 ZIP이 Teams 용량을 넘습니다. 쪽지로 변경해 주세요.');
    }
    const matches = (await handoff.find(job.to.name)).filter(h => h.id === job.to.id && h.name === job.to.name);
    if (matches.length !== 1 || (job.to.dept && matches[0].dept !== job.to.dept)) throw new Error('받는 사람의 사내 ID와 부서를 다시 확인해 주세요.');
    return { file: { name: i.file, bytes: handoffZip(pdfs, now()) }, checks };
  }

  async function deliver(job) {
    let active = job;
    let attempted = false;
    try {
      const scope = current(await loadBook(), job);
      if (scope.wait) { job.why = scope.wait; return; }
      const { file, checks } = await prepare(job, scope);
      // 원격 전송 전에 승인부터 소비한다. 창이 닫히거나 성공 기록 저장이 실패해도 재시작 때 재전송하지 않는다.
      await replace(job, stopped(job, uncertain));
      active = status(job.ids);
      const fresh = current(await loadBook(), job);
      const { to, channel } = job.approval.record.input;
      const entries = checks.map(({ entry, stamp, origins }) => {
        const member = fresh.members.find(({ item, person }) => target(entry, item, person));
        if (fresh.wait || member?.person.sign !== stamp || evidence(member.person) !== origins) throw new Error(changed);
        return { itemId: entry.itemId, address: entry.address, stamp, to, channel, file: file.name, auto: true };
      });
      attempted = true;
      const result = await handoff.sendApproved({ approval: job.approval, file });
      if (!result?.ok) throw new Error(uncertain);
      try {
        if (!await sync.saveConsultHandoffs(entries)) throw new Error(uncertain);
      } catch {
        await replace(active, stopped(job, '발송됨 · 발송 기록을 저장하지 못했습니다. 다시 보내지 마세요.'));
        return;
      }
      await replace(active, null);
    } catch (err) {
      // 전송을 시도했다면 결과 불명 상태를 유지한다.
      if (attempted) return;
      if (active === job && err?.code === 'MISSING_FILE') {
        job.why = '이 PC에 저장되지 않은 필수 서류가 있습니다. 파일을 다시 불러오세요.';
        return;
      }
      await replace(active, stopped(job, String(err?.message || '자동 송부 준비 실패').slice(0, 170)));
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
