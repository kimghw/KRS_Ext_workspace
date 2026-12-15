// 자문의견서 문항 검토 탭(opinionreview.html) — 사이드 패널 왼쪽 브라우저 탭에서 한 자문 카드의 문항을 펼쳐 고친다
// (2026-12-15 "이건 왼쪽 탭에서 수정검토할 수 있게 해줘,"). 문항의 주인은 패널(gmopinionbox.js)이다 — 이 화면은 포트로 받은 상태를 그리고
// 고친 칸 하나씩을 보낸다. 건마다 제목·검토 범위·IMO 와 다섯 영역 25문항을 한 화면에, 그 건의 문서(자문4-1·자문4-2 … — Claude 가 읽은 차례, 검토 위치의
// 이름표와 같다 — 2026-12-15 "첫번째 문서는 자문4-1, 두번째는 자문4-2")를 눌러 연다.

const AREA = '가나다라마';
const CHECK_LABEL = { matched: '위치 확인', review: '확인 필요', error: '위치 오류', pending: '미검증' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** 칸 하나가 틀렸으면 까닭(빈 칸·물음표) — 패널의 formProblem 과 같은 기준을 칸마다. */
export function fieldProblem(field, value) {
  const text = String(value ?? '').trim();
  if (field === 'imo') return '';
  if (!text) return '비어 있습니다.';
  if (field === 'question' && !/[?？]$/.test(text)) return '물음표로 끝나는 질문으로 적어 주세요.';
  return '';
}

/**
 * doc 에 검토 화면을 세운다. connect() 는 패널과 이을 포트(chrome.runtime.connect 꼴 — postMessage·onMessage·onDisconnect)를 돌려준다.
 * confirm 은 다시 만들기 전에 묻는 창(시험에서 바꾼다).
 */
export function mountReview({ doc = document, connect, confirm = (q) => doc.defaultView.confirm(q) }) {
  const root = doc.getElementById('app') || doc.body.appendChild(doc.createElement('div'));
  root.id = 'app';
  root.className = 'rv';
  let state = null, pick = '', shape = '', live = true, note = '';

  const port = connect();
  port.onMessage.addListener((next) => {
    if (next?.op !== 'state') return;
    state = next;
    // 패널에서 검토 탭을 열거나 다시 불러온 순간에만 패널이 고른 건으로 간다.
    if (next.focusId && next.works.some((w) => w.id === next.focusId && w.form)) pick = next.focusId;
    paint();
  });
  port.onDisconnect.addListener(() => {
    live = false;
    note = '사이드 패널과 연결이 끊겼습니다 — 패널을 닫았거나 다시 열었습니다. 자문 파일 탭의 `탭에서 검토` 를 다시 눌러 주세요.';
    paint();
  });
  const send = (msg) => {
    if (!live) return;
    try { port.postMessage(msg); } catch { live = false; paint(); }
  };

  const current = () => state?.works.find((x) => x.id === pick) || null;
  const editable = () => live && !!state?.editable;
  const label = (x) => `[자문${x.no}] ${x.form?.title || x.report || '자문 건'}`;
  const valueOf = (form, f, a, n) => f === 'title' || f === 'scope' ? form[f]
    : f === 'imo' ? form.imo : f === 'area' ? form.areas[a][0] : form.areas[a][1][n][f === 'location' ? 0 : 1];
  const max = (f) => state?.limits?.[f] ?? 200;
  const caseButton = (id) => [...root.querySelectorAll('[data-case]')].find((b) => b.dataset.case === id);

  function field(f, a, n, value, aria) {
    const at = (a != null ? ` data-a="${a}"` : '') + (n != null ? ` data-n="${n}"` : '');
    const why = fieldProblem(f, value);
    const bad = why ? ` class="bad" title="${esc(why)}"` : '';
    if (f === 'location' || f === 'question') {
      const hint = f === 'location' ? ` aria-describedby="rv-result-${a * 5 + n + 1}"` : '';
      return `<textarea data-f="${f}"${at} rows="2" maxlength="${max(f)}" aria-label="${esc(aria)}"${hint}${bad}>${esc(value)}</textarea>`;
    }
    return `<input type="text" data-f="${f}"${at} maxlength="${max(f)}" aria-label="${esc(aria)}" autocomplete="off" value="${esc(value)}"${bad}>`;
  }

  function body(x) {
    const form = x.form;
    // 문서가 하나면 이름표 없이(검토 위치에도 붙이지 않는다).
    const files = x.files.map((f, i) => `<button type="button" class="rv-src" data-open="${esc(f.key)}" title="${esc(f.name)} — 누르면 엽니다">`
      + (x.files.length > 1 ? `<b>자문${x.no}-${i + 1}</b>` : '') + `${esc(f.name)}</button>`).join('');
    const rows = form.areas.map(([name, questions], a) => `<tbody>
      <tr class="rv-area"><th colspan="3"><div><span>${AREA[a]}.</span>${field('area', a, null, name, AREA[a] + ' 영역 이름')}<em>20점</em></div></th></tr>
      ${questions.map(([where, question], n) => {
        const no = a * 5 + n + 1;
        return `<tr><td class="rv-no">${no}</td><td>${field('location', a, n, where, no + '번 검토 위치')}</td><td>${field('question', a, n, question, no + '번 평가 문항')}</td></tr>
          <tr hidden data-result="${no}"><td></td><td colspan="2"><div class="rv-result" id="rv-result-${no}"></div></td></tr>`;
      }).join('')}
    </tbody>`).join('');
    return `<div class="rv-meta">
        <label><span>제목</span>${field('title', null, null, form.title, '의견서 제목')}</label>
        <label><span>검토 범위</span>${field('scope', null, null, form.scope, '검토 범위')}</label>
        <label class="rv-check"><input type="checkbox" data-f="imo"${form.imo ? ' checked' : ''}>IMO 정보문서 제출 의견 추가</label>
      </div>
      ${files ? `<div class="rv-files"><span>자료</span>${files}</div>` : ''}
      <p class="rv-warn" data-warning${x.warning ? '' : ' hidden'}>${esc(x.warning)}</p>
      <div class="rv-verify" hidden>
        <button type="button" data-act="verify" title="현재 문항과 원문을 Claude로 대조합니다. 제안을 적용할 때만 위치가 바뀝니다.">검토 위치 재검증</button>
        <div aria-live="polite"><strong data-summary></strong><div data-note></div><div class="rv-warn" data-spread></div></div>
      </div>
      <table class="rv-q">
        <colgroup><col class="rv-c-no"><col class="rv-c-where"><col></colgroup>
        <thead><tr><th>No</th><th>검토 위치</th><th>평가 문항</th></tr></thead>
        ${rows}
      </table>
      <div class="rv-acts">
        <span>5개 영역 · 각 5문항 · 총 100점${x.origin ? ' · ' + esc(x.origin) : ''}</span>
        <button type="button" class="ghost" data-act="redo"${x.files.length ? '' : ' hidden'}>Claude로 이 건 다시 만들기</button>
        <button type="button" data-act="word">DOCX 저장</button>
      </div>`;
  }

  // 편집기 자체는 그대로 두고 각 문항 아래 검증 결과만 갱신한다.
  function syncCheck(x) {
    const check = x.check;
    const box = root.querySelector('.rv-verify');
    box.hidden = !check;
    const verify = box.querySelector('[data-act="verify"]');
    verify.disabled = !!check?.busy || !x.files.length;
    verify.textContent = check?.busy ? '검토 위치 검증 중…' : '검토 위치 재검증';
    const rows = new Map(check?.rows?.map((r) => [r.n, r]));
    const counts = { matched: 0, review: 0, error: 0, pending: 0 };
    for (const tr of root.querySelectorAll('[data-result]')) {
      const n = Number(tr.dataset.result);
      const { state: status = 'pending', reason, suggestion } = rows.get(n) || {};
      counts[status]++;
      const sig = JSON.stringify([!!check, status, reason, suggestion, !!check?.busy && !!suggestion]);
      if (tr.dataset.sig === sig) continue;
      tr.hidden = !check;
      tr.dataset.sig = sig;
      tr.dataset.state = status;
      const apply = suggestion && !check.busy ? `<button type="button" data-act="suggest" data-n="${n}"
        aria-label="${n}번 검토 위치에 ‘${esc(suggestion)}’ 적용">‘${esc(suggestion)}’ 적용</button>` : '';
      tr.querySelector('.rv-result').innerHTML = check
        ? `<strong>${CHECK_LABEL[status]}</strong><span>${esc(reason)}</span>${apply}` : '';
    }
    const summary = Object.keys(counts).filter((k) => counts[k]).map((k) => `${CHECK_LABEL[k]} ${counts[k]}개`).join(' · ');
    for (const [key, text] of Object.entries({ summary, note: check?.note, spread: check?.spread })) {
      const el = box.querySelector(`[data-${key}]`);
      if (el.textContent !== (text || '')) el.textContent = text || '';
    }
  }

  // 입력한 값이 패널에 반영되기 전에는 이전 제안과 집계를 쓰지 않는다.
  function invalidate(x, a, n) {
    const no = a * 5 + n + 1;
    x.check = { ...x.check, note: '', spread: '', rows: x.check.rows?.filter((r) => r.n !== no) };
  }

  function paint() {
    if (!state) {
      root.innerHTML = `<p class="rv-status${note ? ' bad' : ''}" role="status">${esc(note || '사이드 패널에서 문항을 불러오는 중입니다.')}</p>`;
      return;
    }
    doc.title = '문항 검토 — ' + state.card;
    if (!current()?.form) pick = state.works.find((x) => x.form)?.id || '';
    const x = current();
    const sig = JSON.stringify([pick, state.works.map((w) => [w.id, !!w.form, w.origin, w.files.map((f) => f.key)])]);
    const status = note || state.why || state.message;
    const bad = !!note || (!state.why && state.bad);
    if (sig !== shape || !root.querySelector('.rv-head')) {
      shape = sig;
      root.innerHTML = `<header class="rv-head">
          <div><small>자문의견서 문항 검토</small><h1>${esc(state.card)}</h1></div>
          <span class="rv-live" data-live></span>
        </header>
        <nav class="rv-cases" aria-label="자문 건">${state.works.map((w) =>
          `<button type="button" data-case="${esc(w.id)}" aria-pressed="${w.id === pick}"${w.form ? '' : ' disabled title="아직 문항을 만들지 않은 건 — 자문 파일 탭에서 만듭니다"'}>${esc(label(w))}</button>`).join('')}</nav>
        <fieldset class="rv-body" data-body>${x ? body(x) : '<p class="rv-empty">문항을 만든 건이 없습니다. 자문 파일 탭에서 의견서를 만들어 주세요.</p>'}</fieldset>
        <p class="rv-status" role="status" data-status></p>`;
    } else if (x) {
      sync(x);
    }
    if (x) syncCheck(x);
    root.querySelector('[data-body]').disabled = !editable();
    const line = root.querySelector('[data-status]');
    line.textContent = status || '';
    line.classList.toggle('bad', bad);
    const badge = root.querySelector('[data-live]');
    badge.textContent = !live ? '연결 끊김' : state.editable ? '패널과 연결됨' : '고칠 수 없음';
    badge.className = 'rv-live' + (!live ? ' off' : state.editable ? '' : ' wait');
  }

  /** 패널에서 온 값으로 칸을 맞춘다 — 지금 적고 있는 칸은 건드리지 않는다. */
  function sync(x) {
    for (const el of root.querySelectorAll('[data-body] [data-f]')) {
      const { f, a, n } = el.dataset;
      const v = valueOf(x.form, f, a == null ? null : Number(a), n == null ? null : Number(n));
      if (el === doc.activeElement) {
        if (x.check && n != null && el.value !== v) invalidate(x, Number(a), Number(n));
        continue;
      }
      if (f === 'imo') el.checked = !!v;
      else if (el.value !== v) {
        el.value = v;
        mark(el);
      }
    }
    for (const w of state.works) {
      const b = caseButton(w.id);
      if (b) b.textContent = label(w);
    }
    const warn = x.warning || '';
    const p = root.querySelector('[data-warning]');
    p.hidden = !warn;
    p.textContent = warn;
  }

  function mark(el) {
    const why = fieldProblem(el.dataset.f, el.value);
    el.classList.toggle('bad', !!why);
    if (why) el.title = why;
    else el.removeAttribute('title');
  }

  function onEdit(e) {
    const el = e.target.closest?.('[data-body] [data-f]');
    const x = current();
    if (!el || !x?.form || !editable()) return;
    const { f } = el.dataset;
    const a = el.dataset.a == null ? null : Number(el.dataset.a);
    const n = el.dataset.n == null ? null : Number(el.dataset.n);
    const value = f === 'imo' ? el.checked : el.value;
    // 다음 상태가 오기 전에도 화면이 맞도록 받은 상태에도 넣어 둔다.
    if (f === 'title' || f === 'scope') x.form[f] = value;
    else if (f === 'imo') x.form.imo = value;
    else if (f === 'area') x.form.areas[a][0] = value;
    else x.form.areas[a][1][n][f === 'location' ? 0 : 1] = value;
    if (f !== 'imo') mark(el);
    if (f === 'title') caseButton(x.id).textContent = label(x);
    if (x.check && n != null) {
      invalidate(x, a, n);
      syncCheck(x);
    }
    send({ op: 'set', id: x.id, field: f, area: a, num: n, value });
  }

  root.addEventListener('input', (e) => { if (e.target.dataset?.f !== 'imo') onEdit(e); });
  root.addEventListener('change', (e) => { if (e.target.dataset?.f === 'imo') onEdit(e); });
  root.addEventListener('click', (e) => {
    const b = e.target.closest?.('button');
    if (!b || b.disabled) return;
    const x = current();
    if (b.dataset.case) {
      pick = b.dataset.case;
      shape = '';
      paint();
      return;
    }
    if (!x || !editable()) return;
    if (b.dataset.act === 'verify' && x.check && !x.check.busy) return send({ op: 'verify', id: x.id });
    if (b.dataset.act === 'suggest') {
      const n = Number(b.dataset.n);
      const suggestion = x.check?.rows?.find((r) => r.n === n)?.suggestion;
      if (suggestion) send({ op: 'suggest', id: x.id, n, suggestion });
      return;
    }
    if (b.dataset.open) return send({ op: 'open', id: x.id, key: b.dataset.open });
    if (b.dataset.act === 'word') return send({ op: 'word', id: x.id });
    if (b.dataset.act === 'redo' && confirm(`[자문${x.no}]에 든 파일 ${x.files.length}개를 Claude로 다시 읽어 지금 문항을 교체할까요?`)) {
      send({ op: 'redo', id: x.id });
    }
  });

  paint();
  send({ op: 'hello' });
  return { state: () => state, port };
}
