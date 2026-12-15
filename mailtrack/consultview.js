// 메일 상세의 자문 서류 확인. 회신 첨부가 들어오면 바로 검사하고(2026-12-16 사용자 지정: "검사는 수신하면 바로 진행하도록 해줘"),
// 단추(Claude로 서류 확인 · 이 위원만 확인)는 다시 검사할 때 쓴다. 검사를 시작한 시점의 첨부만 위원별로 읽는다.
import { checkConsult, consultPeople, consultStates } from './consult.js';

const labels = { received: '수신', review: '확인 필요', missing: '미수신', ready: '검사 전', waiting: '회신 대기' };
const who = (id, p) => id + '\u0001' + p.address;
const keyOf = (id, p) => who(id, p) + '\u0001' + p.stamp;

export function createConsultView({ root, list, esc, fmtTime, sync, items, current, changed, log, readText, ask, now }) {
  const go = root.querySelector('#mtConsultGo');
  const hint = root.querySelector('#mtConsultHint');
  const message = root.querySelector('#mtConsultMsg');
  // Claude CLI 는 한 번에 한 메일만 부른다(active). running 은 이번 차례에 검사할 위원, tried 는 이미 검사를 시작한 회신(같은 회신으로 저절로 되풀이하지 않는다 —
  // 실패해도. 새 회신·거부로 stamp 가 바뀌면 다시), failed 는 그 회신으로 검사가 실패한 위원, notices 는 메일마다의 알림 줄.
  let active = '', lastId = null, queued = false;
  const running = new Set(), tried = new Set(), failed = new Set(), notices = new Map();

  function paintStatus(item, people = consultPeople(item)) {
    const canCheck = people.some(p => p.attachments.length);
    hint.classList.toggle('hidden', !canCheck);
    go.disabled = !!active || !canCheck;
    go.textContent = active === item.id ? '확인 중…' : 'Claude로 서류 확인';
    for (const b of list.querySelectorAll('[data-check]')) b.disabled = !!active;
    root.setAttribute('aria-busy', String(active === item.id));
    const notice = notices.get(item.id);
    const changedCount = people.filter(p => p.stale).length;
    const showNotice = notice && canCheck && (active === item.id || notice.failed || !changedCount);
    message.textContent = showNotice ? notice.text : changedCount ? '회신이 변경된 위원 ' + changedCount + '명의 서류를 다시 확인하세요.'
      : canCheck ? '' : people.length ? '새로고침으로 회신 첨부를 받은 뒤 확인할 수 있습니다.' : '확인할 수신자가 없습니다.';
    message.classList.toggle('error', !!(showNotice && notice.failed));
  }

  // 제외한 수신처도 회신 표에는 남으므로 표의 순번 대신 주소로 서류를 연결한다.
  function paint(item) {
    root.classList.toggle('hidden', !item?.consult);
    const opened = new Set(lastId === item.id ? [...list.querySelectorAll('details[open]')].map(d => d.dataset.who) : []);
    lastId = item.id;
    if (!item.consult) return new Map();
    const people = consultPeople(item);
    paintStatus(item, people);
    return new Map(people.map((p, i) => {
      const rows = p.rows.map(row => `<li><span>${esc(row.label)}${row.name ? `<small>${esc(row.name)}</small>` : ''}</span>`
        + `<span class="mt-chip ${row.state}">${labels[row.state]}</span></li>`).join('');
      const warnings = (p.result?.warnings || []).map(w => `<li>${esc(w)}</li>`).join('');
      const button = people.length > 1 && p.attachments.length
        ? `<button class="small ghost" type="button" data-check="${i}"${active ? ' disabled' : ''}>이 위원만 확인</button>` : '';
      const caption = running.has(who(item.id, p)) ? '검사 중…' : p.result ? fmtTime(p.result.checkedAt) + ' 확인'
        : p.unavailable ? '첨부 목록 확인 필요' : failed.has(keyOf(item.id, p)) ? '검사 실패' : button ? labels.ready : '';
      const details = `<details data-who="${esc(p.address)}"${opened.has(p.address) ? ' open' : ''}><summary><span class="mt-doc-label">자문 서류</span>`
        + `<span class="mt-badge${p.received === p.rows.length ? ' done' : ''}">${p.received}/${p.rows.length}</span>`
        + (p.stale ? '<span class="mt-stale">재확인 필요</span>' : '') + '</summary>'
        + (caption ? `<div class="mt-check-meta">${esc(caption)}${button}</div>` : '')
        + `<ul class="mt-docs">${rows}</ul>`
        + (warnings ? `<ul class="mt-check-warnings">${warnings}</ul>` : '') + '</details>';
      return [p.address, details];
    }));
  }

  /** 받을 곳 키 → 표시 상태(consult.js consultStates) — 받을 곳 표의 상태 칸과 목록의 위원 칩이 쓴다. */
  const states = item => consultStates(item, {
    checking: p => running.has(who(item.id, p)),
    failed: p => failed.has(keyOf(item.id, p)),
  });

  /** 메일 id 의 위원(주소들, 없으면 첨부가 있는 모두)을 검사한다. auto 는 회신이 들어와 저절로 도는 차례. */
  async function run(id, pick = null, auto = false) {
    const item = items().find(it => it.id === id);
    if (!item?.consult || active) return;
    const people = consultPeople(item).filter(p => p.attachments.length && (!pick || pick.includes(p.address)));
    if (!people.length) return;
    active = id;
    for (const p of people) running.add(who(id, p));
    const progress = text => {
      notices.set(id, { text });
      if (current()?.id === id) paintStatus(current());
    };
    progress(auto ? '받은 회신의 첨부를 읽고 있습니다…' : '회신 첨부를 읽고 있습니다…');
    changed();
    let fails = 0, checked = 0;
    try {
      const files = await sync.files(id);
      for (const [i, person] of people.entries()) {
        const latest = () => sync.book().items.find(it => it.id === id);
        // 회신 거부·제외·등록 삭제가 먼저 끝났으면 소급해서 해당 서류를 검사하지 않는다.
        const unchanged = () => consultPeople(latest()).some(p => p.address === person.address && p.stamp === person.stamp);
        try {
          if (!unchanged()) continue;
          tried.add(keyOf(id, person));
          progress(`위원 ${i + 1}/${people.length} · 서류를 확인하고 있습니다…`);
          try {
            const result = await checkConsult(person, files, { readText, ask, now });
            if (!unchanged()) continue;
            const previous = latest().consult.review?.people || [];
            const saved = await sync.saveConsultReview(id, { people: [...previous.filter(p => p.address !== person.address), result] });
            if (saved) {
              checked++;
              failed.delete(keyOf(id, person));
            }
          } catch {
            fails++;
            failed.add(keyOf(id, person));
          }
        } finally {
          running.delete(who(id, person));
          changed();
        }
      }
      const text = `서류 확인 ${checked}명` + (fails ? ` · 실패 ${fails}명. Claude CLI 연결과 로그인 상태를 확인하고 Claude로 서류 확인을 다시 누르세요.` : '')
        + (checked + fails < people.length ? ' · 변경된 회신은 다시 확인하세요.' : '');
      notices.set(id, { text, failed: fails > 0 });
    } catch {
      for (const p of people) {
        tried.add(keyOf(id, p));
        failed.add(keyOf(id, p));
      }
      notices.set(id, { text: '저장한 회신 첨부를 읽지 못했습니다. 새로고침 후 다시 시도하세요.', failed: true });
    } finally {
      active = '';
      for (const p of people) running.delete(who(id, p));
      const notice = notices.get(id);
      log('mail', !notice?.failed, auto ? '자문 서류 자동 확인' : '자문 서류 확인', { checked, failed: people.length - checked });
      changed();
      schedule();
    }
  }

  /**
   * 회신 첨부가 들어왔는데 검사하지 않은 위원을 찾아 검사한다 — 패널이 그릴 때마다 부른다. 한 번 부르면 다음 차례에 한 번만 보고(겹쳐 불러도 하나),
   * 검사 중이면 그 차례가 끝날 때 다시 본다. 닫은 메일·이미 결과가 있는 위원·같은 회신으로 한 번 검사한 위원은 건너뛴다.
   */
  function schedule() {
    if (typeof ask !== 'function' || queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (active) return;
      for (const it of items()) {
        if (!it?.consult || it.closed) continue;
        const due = consultPeople(it).filter(p => p.attachments.length && !p.result && !tried.has(keyOf(it.id, p)));
        if (due.length) {
          run(it.id, due.map(p => p.address), true);
          return;
        }
      }
    }, 0);
  }

  go.addEventListener('click', () => {
    const it = current();
    if (it) run(it.id);
  });
  list.addEventListener('click', event => {
    const b = event.target.closest('[data-check]');
    const it = b && current();
    const person = it && consultPeople(it)[Number(b.dataset.check)];
    if (person) run(it.id, [person.address]);
  });
  return { paint, states, auto: schedule };
}
