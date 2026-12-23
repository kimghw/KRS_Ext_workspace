// 대화는 이 검토 탭의 메모리에만 둔다. 검증 진행에 따른 화면 갱신은 작성 중인 질문과 포커스를 보존한다.
import { MESSAGE_LIMIT, reviewCitation } from './opinionanswer.js';

export function createReviewAgent({ root, current, editable, send }) {
  const doc = root.ownerDocument;
  const bar = doc.createElement('aside');
  bar.className = 'rv-agent';
  bar.hidden = true;
  bar.setAttribute('aria-label', '검토 에이전트');
  bar.innerHTML = `<div class="rv-agent-inner">
    <div class="rv-agent-head">
      <button type="button" data-agent="toggle" aria-expanded="false" aria-controls="rv-chat">
        <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
          <path d="M3 2.5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9L4 18v-3.5H3a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z"/><path d="M6 7h8M6 10h5"/>
        </svg>검토 에이전트
        <span data-agent="summary"></span><strong data-agent="action">질문하기</strong>
      </button>
    </div>
    <div id="rv-chat" hidden>
      <div class="rv-quote" hidden>
        <div><small data-agent="meta"></small><div data-agent="quote"></div></div>
        <button type="button" data-agent="clear" title="인용 해제" aria-label="인용 해제">×</button>
      </div>
      <div data-agent="log" role="log" aria-label="검토 대화" tabindex="0"></div>
      <div data-agent="status" role="status"></div>
      <div class="rv-compose">
        <textarea data-agent="input" rows="1" maxlength="${MESSAGE_LIMIT}" aria-label="에이전트에게 질문" title="Enter로 보내기 · Shift+Enter로 줄바꿈"></textarea>
        <button type="button" data-agent="send">보내기</button>
      </div>
    </div>
  </div>`;
  root.append(bar);
  const get = name => bar.querySelector(`[data-agent="${name}"]`);
  const chat = bar.querySelector('#rv-chat'), quote = bar.querySelector('.rv-quote');
  const input = get('input'), submit = get('send'), log = get('log');
  const cases = new Map();
  let active, selected;

  function transcript() {
    log.replaceChildren();
    const line = (who, text) => {
      const p = doc.createElement('p');
      p.className = who;
      p.textContent = text;
      log.append(p);
      return p;
    };
    let last;
    for (const turn of active.history) {
      if (turn.message) line('rv-user', turn.message);
      last = line('rv-reply', turn.answer);
      if (turn.materialNote) line('rv-source-note', turn.materialNote);
    }
    log.hidden = !log.childElementCount;
    // 긴 답변은 첫 문장부터 보이고 짧은 답변은 이전 질문과 함께 보인다.
    if (last) log.scrollTop = last.offsetTop;
  }

  function controls() {
    const { citation: c, pending, error, history } = active;
    const ready = editable();
    const message = input.value.trim();
    const label = c.n ? `${c.n}번 · ${c.question || '빈 문항'}` : '평가 문항을 누르면 인용됩니다.';
    get('summary').textContent = chat.hidden ? (pending ? '답변 작성 중…' : error || label)
      : c.n ? '' : `자문${c.no} · ${c.title}`;
    get('toggle').setAttribute('aria-expanded', String(!chat.hidden));
    get('action').textContent = chat.hidden ? (history.length ? '대화 보기' : '질문하기') : '접기';
    input.disabled = !ready || !!pending;
    input.placeholder = c.n ? (history.length ? '답변에 대해 더 물어보세요' : '추가 질문 없이 바로 답변을 받을 수 있습니다')
      : '이 자문 건에 대해 질문하거나 위에서 문항을 선택하세요';
    submit.textContent = pending ? '답변 작성 중…' : c.n && !message ? '답변 받기' : '보내기';
    submit.disabled = input.disabled || (c.n ? !c.question.trim() : !message);
    const status = get('status');
    status.textContent = !ready ? '사이드 패널에서 같은 자문 카드를 열고 준비가 끝나면 질문할 수 있습니다.'
      : pending ? '검토 자료를 확인하고 있습니다.' : error || (c.n && !c.question.trim() ? '평가 문항을 먼저 입력해 주세요.'
        : !current().files.length ? '원문 자료가 없어 작성된 내용만 참고합니다.' : '');
    status.classList.toggle('bad', !!error && ready);
  }

  function sync(n) {
    const x = current();
    bar.hidden = !x?.form;
    if (bar.hidden) { active = null; return; }
    let work = cases.get(x.id);
    if (!work || work.version !== x.version) {
      work = { version: x.version, n: 0, threads: new Map() };
      cases.set(x.id, work);
    }
    if (n != null) work.n = n;
    const c = reviewCitation(x, work.n);
    if (!c) return sync(0);
    let thread = work.threads.get(work.n);
    if (!thread || JSON.stringify(c) !== JSON.stringify(thread.citation)) {
      // 같은 번호라도 내용이 달라졌으면 예전 답변이나 늦게 도착한 답을 붙이지 않는다.
      thread = { citation: c, history: [], draft: thread?.draft || '' };
      work.threads.set(work.n, thread);
    }
    if (active !== thread) {
      active = thread;
      input.value = active.draft;
      quote.hidden = !c.n;
      get('meta').textContent = c.n ? [`자문${c.no} · ${c.n}번`, c.area, c.criterion !== c.area && c.criterion, c.location].filter(Boolean).join(' · ') : '';
      get('quote').textContent = c.question || '';
      transcript();
    }
    const row = c.n ? root.querySelector(`[data-quote="${c.n}"]`) : null;
    if (selected !== row) {
      selected?.querySelector('.rv-criterion').setAttribute('aria-pressed', 'false');
      row?.querySelector('.rv-criterion').setAttribute('aria-pressed', 'true');
      selected = row;
    }
    controls();
  }

  function cite(n, focus = false) {
    const reopening = chat.hidden && active;
    chat.hidden = false;
    sync(n);
    if (reopening === active) transcript();
    if (focus) input.focus({ preventScroll: true });
    // 펼친 뒤에도 화면 아래쪽에서 편집하던 문항이 보이게 한다.
    if (selected && selected.getBoundingClientRect().bottom > bar.getBoundingClientRect().top) {
      selected.scrollIntoView({ block: 'nearest' });
    }
  }

  function ask() {
    if (!active || submit.disabled || active.pending || !editable()) return;
    const { id, version } = current();
    active.draft = input.value;
    active.pending = crypto.randomUUID();
    active.error = '';
    controls();
    send({ op: 'askQuestion', requestId: active.pending, id, version, citation: active.citation,
      message: input.value.trim(), history: active.history.slice(-3).map(({ message, answer }) => ({ message, answer })) });
  }

  function receive({ id, requestId, answer, materialNote, error }) {
    if (!requestId) return;
    const work = cases.get(id);
    const thread = work && [...work.threads.values()].find(t => t.pending === requestId);
    if (!thread) return;
    thread.pending = null;
    thread.error = error || '';
    if (answer) {
      thread.history.push({ message: thread.draft.trim(), answer, materialNote });
      thread.draft = '';
    }
    if (active !== thread) return;
    input.value = thread.draft;
    transcript();
    controls();
  }

  get('toggle').onclick = () => {
    if (chat.hidden) cite(undefined, true);
    else { chat.hidden = true; controls(); }
  };
  get('clear').onclick = () => cite(0, true);
  submit.onclick = ask;
  input.oninput = () => { active.draft = input.value; controls(); };
  input.onkeydown = e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.keyCode === 229) return;
    e.preventDefault();
    if (!e.repeat) ask();
  };
  return { sync, cite, receive };
}
