// 메일 상세의 자문 서류 확인. 확인 버튼을 누른 시점의 첨부만 위원별로 읽는다.
import { checkConsult, consultPeople } from './consult.js';

const labels = { received: '수신', review: '확인 필요', missing: '미수신', ready: '검사 전', waiting: '회신 대기' };

export function createConsultView({ root, list, esc, fmtTime, sync, current, changed, log, readText, ask, now }) {
  const go = root.querySelector('#mtConsultGo');
  const hint = root.querySelector('#mtConsultHint');
  const message = root.querySelector('#mtConsultMsg');
  let active = '', notice = null, lastId = null;

  function paintStatus(item, people = consultPeople(item)) {
    const canCheck = people.some(p => p.attachments.length);
    hint.classList.toggle('hidden', !canCheck);
    go.disabled = !!active || !canCheck;
    go.textContent = active === item.id ? '확인 중…' : 'Claude로 서류 확인';
    for (const b of list.querySelectorAll('[data-check]')) b.disabled = !!active;
    root.setAttribute('aria-busy', String(active === item.id));
    const changedCount = people.filter(p => p.stale).length;
    const showNotice = notice?.id === item.id && canCheck && (active === item.id || notice.failed || !changedCount);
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
      const caption = p.result ? fmtTime(p.result.checkedAt) + ' 확인'
        : p.unavailable ? '첨부 목록 확인 필요' : button ? labels.ready : '';
      const details = `<details data-who="${esc(p.address)}"${opened.has(p.address) ? ' open' : ''}><summary><span class="mt-doc-label">자문 서류</span>`
        + `<span class="mt-badge${p.received === p.rows.length ? ' done' : ''}">${p.received}/${p.rows.length}</span>`
        + (p.stale ? '<span class="mt-stale">재확인 필요</span>' : '') + '</summary>'
        + (caption ? `<div class="mt-check-meta">${esc(caption)}${button}</div>` : '')
        + `<ul class="mt-docs">${rows}</ul>`
        + (warnings ? `<ul class="mt-check-warnings">${warnings}</ul>` : '') + '</details>';
      return [p.address, details];
    }));
  }

  async function run(index) {
    const item = current();
    if (!item?.consult || active) return;
    const people = consultPeople(item).filter((p, i) => p.attachments.length && (index == null || i === index));
    if (!people.length) return;
    const id = item.id;
    active = id;
    const progress = text => {
      notice = { id, text };
      if (current()?.id === id) paintStatus(current());
    };
    progress('회신 첨부를 읽고 있습니다…');
    let failed = 0, checked = 0;
    try {
      const files = await sync.files(id);
      for (const [i, person] of people.entries()) {
        const latest = () => sync.book().items.find(it => it.id === id);
        // 회신 거부·제외·등록 삭제가 먼저 끝났으면 소급해서 해당 서류를 검사하지 않는다.
        const unchanged = () => consultPeople(latest()).some(p => p.address === person.address && p.stamp === person.stamp);
        if (!unchanged()) continue;
        progress(`위원 ${i + 1}/${people.length} · 서류를 확인하고 있습니다…`);
        try {
          const result = await checkConsult(person, files, { readText, ask, now });
          if (!unchanged()) continue;
          const previous = latest().consult.review?.people || [];
          const saved = await sync.saveConsultReview(id, { people: [...previous.filter(p => p.address !== person.address), result] });
          if (saved) checked++;
          changed();
        } catch { failed++; }
      }
      const text = `서류 확인 ${checked}명` + (failed ? ` · 실패 ${failed}명. Claude CLI 연결과 로그인 상태를 확인하고 다시 시도하세요.` : '')
        + (checked + failed < people.length ? ' · 변경된 회신은 다시 확인하세요.' : '');
      notice = { id, text, failed };
    } catch {
      notice = { id, text: '저장한 회신 첨부를 읽지 못했습니다. 새로고침 후 다시 시도하세요.', failed: true };
    } finally {
      active = '';
      if (current()?.consult) paintStatus(current());
      log('mail', !notice.failed, '자문 서류 확인', { checked, failed: people.length - checked });
    }
  }

  go.addEventListener('click', () => run());
  list.addEventListener('click', event => {
    const b = event.target.closest('[data-check]');
    if (b) run(Number(b.dataset.check));
  });
  return { paint };
}
