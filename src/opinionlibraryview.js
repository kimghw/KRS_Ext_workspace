// 문항 검토 탭 안에서 저장 문항을 관리한다. 다른 자문 카드에서도 같은 목록을 쓴다.
import { libraryQuestionKey, normalizeLibrary, upsertQuestion, removeQuestion } from './opinionlibrary.js';
import { OPINION_LIMITS } from './opiniondraft.js';
import { REPORT_TYPES } from './opinioncriteria.js';
import { questionCount, questionRow } from './opinionstructure.js';

export const QUESTION_DRAG_TYPE = 'application/x-krs-opinion-question';

const KEY = 'gongmunOpinionLibrary';
const button = (act, title, style = 'ghost') =>
  `<button type="button" class="small ${style}" data-lib="${act}">${title}</button>`;
const tags = item => [item.n && item.n + '번', item.kind, REPORT_TYPES[item.reportType], item.area].filter(Boolean).join(' · ');

export function createQuestionLibrary({ review, requestSave, targets, apply }) {
  const doc = review.ownerDocument;
  const storage = globalThis.chrome?.storage;
  const root = doc.createElement('details');
  root.className = 'gmo-library';
  root.innerHTML = `<summary><strong>저장 문항 <span data-lib="count">0</span></strong>
    <span>번호를 누르면 저장되고 다시 누르면 해제됩니다. 여기로 끌어 놓아도 저장됩니다.</span></summary>
    <div class="gml-body">
      <div class="gmo-line"><input type="search" data-lib="search" placeholder="질문·영역·유형 검색" aria-label="저장 문항 검색">${button('add', '＋ 직접 추가')}</div>
      <div data-lib="editor" hidden></div>
      <div data-lib="list"></div>
      <p>저장한 질문을 원하는 문항에 끌어 놓거나 ‘적용’을 누르세요. 교체 전 두 질문을 비교할 수 있습니다.</p>
    </div>`;
  const get = name => root.querySelector(`[data-lib="${name}"]`);
  const search = get('search'), list = get('list'), editor = get('editor');
  const notice = doc.createElement('div');
  notice.className = 'gml-notice';
  notice.setAttribute('aria-live', 'polite');
  let entries = [], active, target, previous, started = false, revision = 0;
  const byQuestion = new Map();
  let serial = Promise.resolve(), timeout;

  function tell(message, ok = true) {
    clearTimeout(timeout);
    notice.classList.toggle('bad', !ok);
    notice.textContent = message;
    doc.body.append(notice);
    timeout = setTimeout(() => notice.remove(), ok ? 2400 : 4500);
    timeout.unref?.();
    return { ok, message };
  }

  function render() {
    get('count').textContent = entries.length;
    const query = search.value.trim().toLowerCase();
    list.replaceChildren();
    for (const item of entries) {
      const hint = tags(item);
      if (query && !(hint + ' ' + item.question).toLowerCase().includes(query)) continue;
      const row = doc.createElement('div');
      row.dataset.entry = item.id;
      row.draggable = true;
      row.title = '원하는 문항으로 끌어 놓아 질문 비교';
      row.innerHTML = `<small></small><div></div><div class="gmo-line">${button('apply', '적용', '')}
        ${button('edit', '수정')}${button('delete', '삭제')}</div>`;
      row.firstChild.textContent = hint;
      row.children[1].textContent = item.question;
      list.append(row);
    }
    if (!list.childElementCount) {
      list.textContent = entries.length ? '검색 결과가 없습니다.' : '문항 번호를 눌러도 저장됩니다. 검토 위치와 답변은 저장하지 않습니다.';
    }
  }

  async function read() {
    if (!storage?.local) throw new Error('문항 저장소를 사용할 수 없습니다.');
    const data = (await storage.local.get(KEY))[KEY];
    if (data !== undefined && !Array.isArray(data)) throw new Error('저장 문항 목록을 읽지 못했습니다.');
    return normalizeLibrary(data);
  }

  // 번호는 자문 건과 그룹 순서에 따라 바뀐다. 현재 칸의 질문으로 저장 여부를 표시한다.
  function savedItem(handle) {
    const field = handle.closest('tr')?.querySelector('[data-f="question"]');
    return byQuestion.get(libraryQuestionKey(field?.value));
  }

  function sync(scope = review) {
    for (const handle of scope.querySelectorAll('[data-act="saveQuestion"]')) {
      const saved = !!savedItem(handle);
      if (handle.getAttribute('aria-pressed') === String(saved)) continue;
      handle.setAttribute('aria-pressed', String(saved));
      handle.setAttribute('aria-label', handle.dataset.n + '번 문항 ' + (saved ? '저장 해제' : '저장'));
      handle.title = saved ? '누르면 저장 목록에서만 해제됩니다.' : '누르거나 저장 문항으로 끌어 놓으면 저장됩니다.';
    }
  }

  function update(next) {
    revision++;
    entries = next;
    byQuestion.clear();
    for (const item of entries) byQuestion.set(libraryQuestionKey(item.question), item);
    sync();
    render();
  }

  // 여러 창에서 연달아 넣어도 앞선 변경을 덮어쓰지 않도록 잠금 안에서 최신 목록을 읽는다.
  function change(input, old, deleting = false) {
    async function write() {
      const items = await read();
      if (old && !items.some(x => x.id === old.id && x.updatedAt === old.updatedAt && x.question === old.question)) {
        update(items);
        throw new Error('저장 문항이 바뀌었습니다. 목록에서 다시 선택해 주세요.');
      }
      const result = deleting ? { entries: removeQuestion(items, old.id) } : upsertQuestion(items, input, { id: old?.id });
      if (!result.duplicate) await storage.local.set({ [KEY]: result.entries });
      update(result.entries);
      return result;
    }
    const locks = doc.defaultView.navigator.locks;
    const task = serial.then(() => locks ? locks.request(KEY, write) : write());
    serial = task.catch(() => {});
    return task;
  }

  function mount() {
    const slot = review.querySelector('[data-op-library]');
    if (!slot) return;
    resetDrag();
    if (root.parentElement !== slot) slot.append(root);
    sync();
    if (started || !storage?.local) return;
    started = true;
    const before = revision;
    storage.onChanged?.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) update(normalizeLibrary(changes[KEY].newValue));
    });
    read().then(items => { if (before === revision) update(items); })
      .catch(err => tell(err.message, false));
  }

  async function save(input) {
    try {
      const { item, duplicate } = await change(input);
      if (editor.hidden && root.open) {
        search.value = '';
        render();
        const row = [...list.children].find(node => node.dataset.entry === item.id);
        list.scrollTop = row?.offsetTop || 0;
      }
      return tell(input.n + (duplicate ? '번은 이미 저장한 문항입니다.' : '번 문항을 저장했습니다.'));
    } catch (err) {
      return tell(err.message, false);
    }
  }

  async function unsave(handle) {
    const item = savedItem(handle);
    if (!item) return tell('저장 문항이 바뀌었습니다. 목록에서 다시 선택해 주세요.', false);
    try {
      await change(null, item, true);
      return tell(handle.dataset.n + '번 문항의 저장을 해제했습니다.');
    } catch (err) {
      return tell(err.message, false);
    }
  }

  // 이 탭에서 시작한 한 번의 끌기만 받는다. 질문·검토 위치·연결 토큰은 탭 밖으로 내보내지 않는다.
  let drag, hover;
  function clearHover() {
    hover?.classList.remove('dragging', 'rv-drop-target');
    hover = null;
  }
  function resetDrag() {
    clearHover();
    drag = null;
  }
  const selected = () => targets().find(t => t.selected);
  review.addEventListener('dragstart', e => {
    resetDrag();
    const handle = e.target.closest?.('[data-act="saveQuestion"]');
    const entry = e.target.closest?.('[data-entry]');
    if (!handle && !entry) return;
    const item = entry && entries.find(row => row.id === entry.dataset.entry);
    const current = selected();
    if (!current || !e.dataTransfer || (entry && !item)) return e.preventDefault();
    const id = current.id, n = handle ? Number(handle.dataset.n) : undefined;
    const payload = JSON.stringify({ token: crypto.randomUUID(), id, n });
    drag = { payload, id, n, item };
    e.dataTransfer.setData(QUESTION_DRAG_TYPE, payload);
    e.dataTransfer.effectAllowed = 'copy';
  });
  function destination(e) {
    if (!drag || !e.dataTransfer?.types?.includes(QUESTION_DRAG_TYPE) || drag.id !== selected()?.id) return;
    if (!drag.item) return root.contains(e.target) ? root : null;
    const row = e.target.closest?.('[data-body] tr');
    return row?.querySelector('[data-act="saveQuestion"]') ? row : null;
  }
  review.addEventListener('dragover', e => {
    const dest = destination(e);
    if (dest !== hover) clearHover();
    if (!dest) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    hover = dest;
    dest.classList.add(dest === root ? 'dragging' : 'rv-drop-target');
  });
  review.addEventListener('dragleave', e => {
    if (hover && !hover.contains(e.relatedTarget)) clearHover();
  });
  review.addEventListener('dragend', resetDrag);
  review.addEventListener('drop', e => {
    const dest = destination(e), source = drag;
    resetDrag();
    if (!dest) return;
    e.preventDefault();
    if (e.dataTransfer.getData(QUESTION_DRAG_TYPE) !== source.payload) return;
    if (!source.item) return requestSave(source.id, source.n);
    if (!entries.some(row => row.id === source.item.id && row.question === source.item.question)) {
      return tell('저장 문항이 바뀌었습니다. 다시 선택해 주세요.', false);
    }
    choose(source.item, Number(dest.querySelector('[data-act="saveQuestion"]').dataset.n));
  });

  function closeEditor() {
    active = target = previous = null;
    editor.replaceChildren();
    editor.hidden = true;
    list.hidden = search.disabled = get('add').disabled = false;
  }

  function edit(item) {
    active = item;
    list.hidden = search.disabled = get('add').disabled = true;
    editor.hidden = false;
    editor.innerHTML = `<strong>${item ? '저장 문항 수정' : '문항 직접 추가'}</strong>
      <input type="text" data-lib="area" maxlength="${OPINION_LIMITS.area}" placeholder="평가 영역 (선택)" aria-label="저장 문항 평가 영역">
      <textarea data-lib="question" rows="3" maxlength="${OPINION_LIMITS.question}" placeholder="물음표로 끝나는 질문 · ${OPINION_LIMITS.question}자 이내" aria-label="저장할 질문"></textarea>
      <div class="gmo-line">${button('save', '저장', 'primary')}${button('cancel', '취소')}</div>`;
    get('area').value = item?.area || '';
    get('question').value = item?.question || '';
    get('question').focus();
  }

  function preview(number = Number(get('number').value)) {
    target = targets().find(t => t.id === get('case').value);
    const select = get('number');
    const count = questionCount(target?.form);
    if (select.options.length !== count) {
      select.replaceChildren();
      for (let i = 1; i <= count; i++) select.add(new doc.defaultView.Option(i + '번', i, false, i === number));
    }
    const row = questionRow(target?.form, Number(select.value));
    previous = row?.[1];
    get('before').textContent = row ? `현재 문항 · ${previous}` : '대상 문항을 다시 선택해 주세요.';
    get('replace').disabled = !row;
  }

  function choose(item, number = item.n) {
    const jobs = targets();
    if (!jobs.length) return tell('먼저 적용할 의견서를 만들어 주세요.', false);
    root.open = true;
    active = item;
    list.hidden = search.disabled = get('add').disabled = true;
    editor.hidden = false;
    editor.innerHTML = `<strong>저장 문항 적용</strong><div data-lib="after"></div>
      <div class="gmo-line"><select data-lib="case" aria-label="적용할 자문 건"></select>
      <select data-lib="number" aria-label="교체할 문항 번호"></select></div>
      <p data-lib="before"></p><p>선택한 번호의 검토 위치는 유지하고 질문만 바꿉니다.</p>
      <div class="gmo-line">${button('replace', '질문 교체', 'primary')}${button('cancel', '취소')}</div>`;
    get('after').textContent = item.question;
    const option = (value, label, selected) => new doc.defaultView.Option(label, value, false, selected);
    for (const job of jobs) get('case').add(option(job.id, `[자문${job.no}] ${job.form.title}`, job.selected));
    preview(number);
    get('case').focus({ preventScroll: true });
  }

  search.addEventListener('input', render);
  editor.addEventListener('change', e => {
    if (['case', 'number'].includes(e.target.dataset.lib)) preview();
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button[data-lib]');
    if (!b) return;
    const id = b.closest('[data-entry]')?.dataset.entry;
    const item = entries.find(row => row.id === id);
    try {
      switch (b.dataset.lib) {
        case 'cancel': return closeEditor();
        case 'add': return edit();
        case 'edit': return edit(item);
        case 'apply': return choose(item);
        case 'replace': {
          if (!target || !entries.some(x => x.id === active.id && x.question === active.question)) {
            throw new Error('문항이 바뀌었습니다. 목록에서 다시 선택해 주세요.');
          }
          const n = Number(get('number').value);
          const latest = targets().find(t => t.id === target.id);
          if (!latest || latest.version !== target.version ||
              questionRow(latest.form, n)?.[1] !== previous) {
            throw new Error('대상 문항이 바뀌었습니다. 다시 선택해 주세요.');
          }
          for (const field of editor.querySelectorAll('button,select')) field.disabled = true;
          tell(await apply({ id: target.id, version: target.version, n, previous, question: active.question }));
          closeEditor();
          return;
        }
        case 'delete':
          if (doc.defaultView.confirm('저장 목록에서 이 문항을 삭제할까요?\n\n' + item.question)) {
            await change(null, item, true);
            tell('저장 목록에서 삭제했습니다.');
          }
          return;
        case 'save': {
          const input = { question: get('question').value, area: get('area').value };
          for (const field of editor.querySelectorAll('button,input,textarea')) field.disabled = true;
          const result = await change(input, active);
          if (result.duplicate) throw new Error('같은 질문이 이미 저장되어 있습니다.');
          search.value = '';
          closeEditor();
          render();
          tell('문항을 저장했습니다.');
        }
      }
    } catch (err) {
      for (const field of editor.querySelectorAll('button,input,textarea,select')) field.disabled = false;
      tell(err.message, false);
    }
  });

  return { mount, save, unsave, sync, resetDrag };
}
