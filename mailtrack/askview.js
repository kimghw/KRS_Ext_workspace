// 메일 상세의 "받을 것" 칸 — 일반 메일은 보낸 메일을 읽고 회신으로 받을 파일·확인할 내용을 정하고(Claude 제안 → 고치기 → 저장), 회신이 오면 받을 곳마다 확인해
// 수신처별 회신 표에 받을 것 n/m 과 줄마다의 수신·미수신·확인 필요를 보인다(2026-12-17 사용자 지정: "메일을 선택하고 메일을 읽고 받아야 하는 파일과 내용과 어떤 내용을
// 수신시 … 수신내용을 확인해야 하는 UI가 없는거 같아"). 자문 서류 확인(consultview.js)과 같은 꼴 — 회신이 오면 저절로 확인하고, 단추는 다시 확인할 때 쓴다.
// 자문 메일은 이 화면을 거치지 않는다 — 같은 자리에 자문에서 정해 온 서류를 보기로만 보인다(같은 날 "자문인 경우 자문에서 그 내용을 지정해서 여기 메일 회신 추적으로
// 보내는 거라 보면될거 같아" — 고치는 곳은 공문 탭의 자문 카드).
// Claude CLI 는 자문 서류 확인과 차례(lock)를 같이 쓴다 — 두 호출이 겹치지 않게. 메일에서 온 글은 escape 하거나 textContent 로만 넣는다.
import { askPeople, askStates, checkAsks, nextAskId, suggestAsks } from './asks.js';
import { consultPeople } from './consult.js';
import { ASK_MAX, hasAsks } from './model.js';
import { linkFailLine, linkFailsOf, linkNameTest } from './links.js';

const LABELS = { received: '수신', review: '확인 필요', unreadable: '판독 불가', missing: '미수신', ready: '검사 전', waiting: '회신 대기' };
const KIND_TEXT = { file: '파일', content: '내용' };
const PLACEHOLDER = { file: '받을 파일 — 예: 사업자등록증 사본', content: '확인할 내용 — 예: 참석 여부' };
const who = (id, p) => `${id}\u0001${p.key}`;
const keyOf = (id, p) => `${who(id, p)}\u0001${p.stamp}`;
const lower = (s) => String(s || '').trim().toLowerCase();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{ root: HTMLElement, list: HTMLElement, esc: Function, fmtTime: Function, sync: object, items: () => object[], current: () => object|null,
 *   changed: () => void, log: Function, readText?: Function, ask?: Function, suggest?: Function, now?: () => number, htmlToText: (html:string) => string,
 *   nameOf?: (item:object, e:object) => string, lock?: { active: string } }} deps
 *   root 은 #mtAsks(받을 것 칸), list 는 수신처별 회신 표의 tbody(받을 곳 줄의 받을 것 접힘과 그 단추). ask 는 회신 확인(input.yaml mailReceipt), suggest 는 받을 것 제안(mailAsk) —
 *   둘 다 Claude CLI 만(sidepanel.js 가 src/mailasks.js 를 꽂는다). 없으면 손으로 적고 손으로 표시한다.
 */
export function createAskView({ root, list, esc, fmtTime, sync, items, current, changed, log = () => {}, readText, ask, suggest, now = () => Date.now(), htmlToText, nameOf = (it, e) => e.label || e.key, lock = { active: '' } }) {
  const title = root.querySelector('#mtAsksTitle');
  const tools = root.querySelector('#mtAsksTools');
  const body = root.querySelector('#mtAsksBody');
  const message = root.querySelector('#mtAsksMsg');
  // draft 는 고치는 중인 목록 — { itemId, rows:[{id,kind,label,check}], used(쓴 적 있는 id), dirty(사람이 손댐), suggested(Claude 제안에서 시작), busy('suggest'|'save'|''),
  // rev(줄이 바뀐 차례 — 바뀐 때만 다시 그려 적는 중인 칸의 자리를 잃지 않게), shown(그린 차례), text(보낸 메일 본문 글자), msg }.
  let draft = null;
  let lastId = null;
  let queued = false;
  const running = new Set();
  const tried = new Set();
  const failed = new Set();
  const notices = new Map();

  /* ---------------------------------------------------------- 그리기 */

  function setMessage(text, bad = false) {
    message.textContent = text || '';
    message.classList.toggle('error', !!bad);
  }

  /** 상세를 그릴 때마다 — 받을 것 칸을 그리고, 받을 것이 있는 일반 메일이면 받을 곳 키 → 그 줄에 넣을 받을 것 접힘(HTML)을 돌려준다. */
  function paint(item) {
    if (!item) return new Map();
    if (draft && draft.itemId !== item.id) draft = null;
    const same = lastId === item.id;
    lastId = item.id;
    root.classList.remove('hidden');
    root.classList.toggle('editing', !!draft);
    title.textContent = item.consult ? '받을 것 · 자문에서 정함' : '받을 것';
    if (item.consult) {
      root.removeAttribute('aria-busy');
      tools.innerHTML = '';
      body.innerHTML = consultBox(item);
      setMessage('');
      return new Map();
    }
    if (draft) {
      if (draft.shown !== draft.rev) renderEditor(item);
      paintEditor();
    } else {
      root.setAttribute('aria-busy', String(lock.active === item.id));
      body.innerHTML = viewBox(item);
      tools.innerHTML = viewTools(item);
      const notice = notices.get(item.id);
      setMessage(notice?.text || '', notice?.failed);
    }
    return hasAsks(item) ? detailsOf(item, same) : new Map();
  }

  /** 자문 메일 — 자문 카드에서 정해 보낸 서류(위원마다 맡은 의견서 + 공통 서류). 보기만. */
  function consultBox(item) {
    const people = consultPeople(item);
    const common = people[0] ? people[0].rows.slice(people[0].topics.length).map((r) => r.label) : [];
    const lines = people.map((p) => {
      const e = (item.expect || []).find((x) => lower(x.addresses?.[0]) === p.address);
      const mine = p.rows.slice(0, p.topics.length).map((r) => r.label);
      return `<li><span class="mt-asks-who">${esc(e ? nameOf(item, e) : p.address)}</span><span class="mt-asks-what">${mine.length ? esc(mine.join(' · ')) : '맡은 의견서 없음'}</span></li>`;
    }).join('');
    return '<p class="hint mt-asks-note">공문 탭의 자문 카드에서 정해 보낸 서류입니다 — 고치는 곳은 자문 카드이고, 여기서는 보기만 합니다.</p>'
      + (common.length ? `<p class="mt-asks-common"><span class="mt-chip file">파일</span><span>위원마다 ${esc(common.join(' · '))}</span></p>` : '')
      + (lines ? `<ul class="mt-asks-people" aria-label="위원마다 맡은 자문의견서">${lines}</ul>` : '<p class="hint mt-none">이 메일에 배정된 자문 서류가 없습니다.</p>');
  }

  /** 일반 메일 — 정한 받을 것(종류 · 이름 · 확인할 것) 또는 아직 정하지 않았다는 안내. */
  function viewBox(item) {
    if (!hasAsks(item)) {
      return '<p class="hint mt-asks-note">회신으로 받을 파일과 확인할 내용을 정하면 받을 곳마다 <strong>받을 것 n/m</strong> 으로 셉니다. 정하지 않으면 회신이 오는 것만 셉니다.</p>';
    }
    const rows = item.asks.list.map((a) => `<li class="mt-ask"><span class="mt-chip ${a.kind}">${KIND_TEXT[a.kind]}</span><span class="mt-ask-label">${esc(a.label)}</span>`
      + (a.check ? `<small class="mt-ask-check">확인: ${esc(a.check)}</small>` : '') + '</li>').join('');
    const how = item.asks.source === 'claude' ? 'Claude 제안에서 정함' : '직접 정함';
    return `<ul class="mt-asks-list" aria-label="받을 것">${rows}</ul>`
      + `<p class="hint mt-asks-foot">받을 곳마다 같게 · ${how}${item.asks.savedAt ? ` · ${esc(fmtTime(item.asks.savedAt))} 저장` : ''}</p>`;
  }

  function viewTools(item) {
    if (item.closed) return '';
    const people = hasAsks(item) ? askPeople(item) : [];
    const canCheck = typeof ask === 'function' && people.some((p) => p.replies.length);
    const check = canCheck ? `<button type="button" class="small ghost" data-act="ask-check"${lock.active ? ' disabled' : ''} title="받은 회신의 본문·첨부를 이 PC 에서 읽고 받을 것마다 왔는지 Claude CLI 로 확인합니다">${lock.active === item.id ? '확인 중…' : 'Claude로 회신 확인'}</button>` : '';
    const edit = `<button type="button" class="small ${hasAsks(item) ? 'ghost' : 'primary'}" data-act="ask-edit">${hasAsks(item) ? '고치기' : '받을 것 정하기'}</button>`;
    return check + edit;
  }

  /** 고치는 칸 — 보낸 메일 본문(글자로만)과 첨부 이름, 받을 것 줄(종류 · 이름 · 확인할 것 · 지우기), 더하기 · Claude 제안 · 저장 · 취소. */
  function renderEditor(item) {
    draft.shown = draft.rev;
    tools.innerHTML = '';
    const atts = (item.attachments || []).filter((a) => !a.isInline);
    const rows = draft.rows.map((r) => `<li class="mt-ask-row" data-id="${esc(r.id)}">`
      + `<select data-f="kind" aria-label="종류">${Object.entries(KIND_TEXT).map(([v, t]) => `<option value="${v}"${r.kind === v ? ' selected' : ''}>${t}</option>`).join('')}</select>`
      + `<input type="text" data-f="label" value="${esc(r.label)}" placeholder="${PLACEHOLDER[r.kind]}" aria-label="받을 것" maxlength="120" autocomplete="off" />`
      + `<input type="text" data-f="check" value="${esc(r.check)}" placeholder="받으면 확인할 것(없으면 비움)" aria-label="받으면 확인할 것" maxlength="200" autocomplete="off" />`
      + '<button type="button" class="small ghost" data-act="ask-del" aria-label="이 줄 지우기">지우기</button></li>').join('');
    body.innerHTML = '<div class="mt-asks-edit">'
      + '<p class="hint mt-asks-note">보낸 메일을 읽고 회신으로 받을 파일과 확인할 내용을 적습니다. 받을 곳마다 같은 목록으로 셉니다.</p>'
      + '<div class="mt-asks-mail"><span class="mt-asks-mail-head">보낸 메일</span><pre class="mt-body mt-asks-text"></pre>'
      + (atts.length ? `<ul class="mt-asks-atts" aria-label="보낸 메일 첨부">${atts.map((a) => `<li class="mt-chip">${esc(a.name || '(이름 없음)')}</li>`).join('')}</ul>` : '')
      + '</div>'
      + `<ol class="mt-asks-rows" aria-label="받을 것">${rows || '<li class="hint mt-none">아직 받을 것이 없습니다 — ＋ 파일 · ＋ 내용으로 더하세요.</li>'}</ol>`
      + '<div class="mt-actions mt-asks-add">'
      + '<button type="button" class="small" data-act="ask-add" data-kind="file">＋ 파일</button><button type="button" class="small" data-act="ask-add" data-kind="content">＋ 내용</button>'
      + (typeof suggest === 'function' ? '<button type="button" class="small ghost" data-act="ask-suggest" title="보낸 메일의 제목·본문·첨부 이름을 Claude CLI 에 보내 받을 것을 제안받습니다">Claude 제안</button>' : '')
      + '</div>'
      + '<div class="mt-actions"><button type="button" class="primary small" data-act="ask-save">저장</button><button type="button" class="ghost small" data-act="ask-cancel">취소</button></div>'
      + '</div>';
    const pre = body.querySelector('.mt-asks-text');
    pre.textContent = draft.text ?? '읽는 중…';
  }

  /** 고치는 칸의 단추·알림만(다시 그리지 않고). */
  function paintEditor() {
    const busy = !!draft.busy;
    for (const b of body.querySelectorAll('[data-act="ask-suggest"], [data-act="ask-save"]')) b.disabled = busy;
    const s = body.querySelector('[data-act="ask-suggest"]');
    if (s) s.textContent = draft.busy === 'suggest' ? '제안 받는 중…' : 'Claude 제안';
    for (const b of body.querySelectorAll('[data-act="ask-add"]')) b.disabled = draft.rows.length >= ASK_MAX;
    root.setAttribute('aria-busy', String(busy));
    setMessage(draft.msg || '', draft.bad);
  }

  /** 받을 곳 한 곳의 받을 것 접힘 — 받을 것 n/m, 확인한 때·검사 중·검사 실패, 줄마다 상태와 받음·안 옴(사람 표시)·되돌리기. 손볼 줄이 있으면 펼쳐 둔다. */
  function detailsOf(item, same) {
    const was = same ? new Map([...list.querySelectorAll('details[data-ask-who]')].map((d) => [d.dataset.askWho, d.open])) : new Map();
    const people = askPeople(item);
    const many = people.filter((p) => p.replies.length).length > 1;
    return new Map(people.map((p) => {
      // 회신 본문의 링크에서 받은 파일이 근거면 파일 이름 뒤에 '링크'(links.js — 2026-12-18).
      const fromLink = linkNameTest(p.attachments);
      const rows = p.rows.map((r) => {
        const sub = [r.check && `확인: ${r.check}`, r.name, r.name && fromLink(r.name) ? '링크' : '', r.note].filter(Boolean).join(' · ');
        const mark = (state, text, tip) => `<button type="button" class="small ghost" data-ask-mark="${state}" data-key="${esc(p.key)}" data-ask="${esc(r.id)}" title="${tip}">${text}</button>`;
        const acts = r.manual ? mark('', '되돌리기', '손으로 정한 것을 풀고 확인 결과대로 봅니다')
          : (r.state !== 'received' ? mark('received', '받음', '받은 것으로 칩니다 — 다시 확인해도 그대로') : '')
            + (r.state !== 'missing' && p.replies.length ? mark('missing', '안 옴', '오지 않은 것으로 칩니다 — 다시 확인해도 그대로') : '');
        return `<li data-ask="${esc(r.id)}"><span><span class="mt-chip ${r.kind}">${KIND_TEXT[r.kind]}</span> ${esc(r.label)}${sub ? `<small>${esc(sub)}</small>` : ''}</span>`
          + `<span class="mt-ask-state"><span class="mt-chip ${r.state}">${LABELS[r.state]}</span>${r.manual ? '<span class="mt-manual" title="손으로 정한 것 — 다시 확인해도 그대로">수동</span>' : ''}${acts}</span></li>`;
      }).join('');
      const warnings = (p.result?.warnings || []).map((w) => `<li>${esc(w)}</li>`).join('');
      const button = many && typeof ask === 'function' && p.replies.length
        ? `<button class="small ghost" type="button" data-ask-check="${esc(p.key)}"${lock.active ? ' disabled' : ''}>이 곳만 확인</button>` : '';
      const caption = running.has(who(item.id, p)) ? '검사 중…' : p.result ? `${fmtTime(p.result.checkedAt)} 확인`
        : failed.has(keyOf(item.id, p)) ? '검사 실패' : p.rows.some((r) => r.auto === 'ready') ? LABELS.ready : '';
      const attention = p.rows.some((r) => ['review', 'unreadable'].includes(r.state));
      // 받지 못한 링크 — 접힌 칸 밖, 받을 곳 줄에 까닭 · 링크 열기 · 다시 받기 · 파일 넣기(panel.js 가 단추를 받는다).
      const fails = item.cleanedAt ? [] : linkFailsOf(item, p.key);
      const failList = fails.length ? `<ul class="mt-docs mt-link-fails" aria-label="받지 못한 링크">${fails.map((f) => linkFailLine(esc, f)).join('')}</ul>` : '';
      const open = was.has(p.key) ? was.get(p.key) : attention;
      const html = `<details class="mt-ask-fold" data-ask-who="${esc(p.key)}"${open ? ' open' : ''}><summary><span class="mt-doc-label">받을 것</span>`
        + `<span class="mt-badge${p.received === p.rows.length ? ' done' : ''}">${p.received}/${p.rows.length}</span>`
        + (p.stale ? '<span class="mt-stale">재확인 필요</span>' : '') + '</summary>'
        + (caption || button ? `<div class="mt-check-meta">${esc(caption)}${button}</div>` : '')
        + `<ul class="mt-docs mt-ask-docs">${rows}</ul>`
        + (warnings ? `<ul class="mt-check-warnings">${warnings}</ul>` : '') + '</details>' + failList;
      return [p.key, html];
    }));
  }

  /** 받을 곳 키 → 표시 상태(asks.js askStates) — 받을 곳 표의 상태 칸과 목록의 칩이 쓴다. */
  const states = (item) => askStates(item, {
    checking: (p) => running.has(who(item.id, p)),
    failed: (p) => failed.has(keyOf(item.id, p)),
  });

  /* ---------------------------------------------------------- 고치기 · 제안 · 저장 */

  /** 고치는 칸을 연다. suggest 면 곧바로 Claude 제안을 받는다(등록 직후 한 번 — 다시 열 때마다 부르지 않는다). */
  function edit(itemId, { suggest: ask1 = false } = {}) {
    const item = items().find((it) => it.id === itemId);
    if (!item || item.consult) return;
    const rows = hasAsks(item) ? item.asks.list.map((a) => ({ ...a })) : [];
    draft = { itemId, rows, used: rows.map((r) => r.id), dirty: false, suggested: item.asks?.source === 'claude', busy: '', rev: 1, shown: 0, text: null, msg: '', bad: false };
    notices.delete(itemId);
    loadText(itemId);
    if (ask1 && typeof suggest === 'function') runSuggest(itemId);
    else if (ask1) draft.msg = 'Claude 를 쓸 수 없어 제안을 받지 못했습니다 — 직접 적어 주세요(없으면 취소 — 회신만 셉니다).';
    changed();
    body.querySelector('input[data-f="label"]')?.focus?.();
  }

  /** 보낸 메일의 본문 글자(금고) — HTML 은 태그를 뗀 글자로. */
  async function sentText(itemId) {
    const bodies = await sync.bodies(itemId);
    const b = (Array.isArray(bodies) ? bodies : []).find((x) => x.messageId === itemId);
    if (!b) return '';
    const content = String(b.content ?? '');
    return /html/i.test(String(b.contentType || '')) ? htmlToText(content) : content;
  }

  async function loadText(itemId) {
    let text = '';
    try { text = await sentText(itemId); } catch { text = ''; }
    if (draft?.itemId !== itemId) return;
    draft.text = text || '본문이 저장되지 않았습니다 — Outlook 에서 메일을 열어 보세요.';
    const pre = body.querySelector('.mt-asks-text');
    if (pre) pre.textContent = draft.text;
  }

  /** 다른 Claude 확인(자문 서류·회신 확인)이 끝날 때까지 기다렸다가 차례를 잡는다. 너무 오래면 false. */
  async function acquire(id) {
    for (let i = 0; lock.active && i < 1200; i++) await wait(250);
    if (lock.active) return false;
    lock.active = id;
    return true;
  }

  async function runSuggest(itemId) {
    if (!draft || draft.itemId !== itemId || draft.busy) return;
    const item = items().find((it) => it.id === itemId);
    if (!item) return;
    draft.busy = 'suggest';
    draft.bad = false;
    draft.msg = lock.active ? '다른 Claude 확인이 끝나면 제안을 받습니다…' : 'Claude 가 보낸 메일을 읽고 받을 것을 고르는 중…';
    changed();
    let got = false;
    try {
      if (!await acquire(itemId)) throw new Error('다른 Claude 확인이 끝나지 않았습니다');
      got = true;
      if (draft?.itemId === itemId) { draft.msg = 'Claude 가 보낸 메일을 읽고 받을 것을 고르는 중…'; changed(); }
      const text = await sentText(itemId).catch(() => '');
      const used = [...new Set([...(draft?.used || []), ...(draft?.rows || []).map((r) => r.id), ...Object.keys(item.asks?.marks || {}).map((k) => k.split('\u0001')[1])])];
      const list = await suggestAsks({ subject: item.subject, body: text, attachments: item.attachments }, { ask: suggest, used });
      if (draft?.itemId !== itemId) return;
      if (!draft.dirty) draft.rows = list;
      else {
        // 사람이 이미 적었으면 덮지 않고 없는 것만 더한다(astra — 저절로 제안이 손으로 적은 것을 덮지 않게).
        const have = new Set(draft.rows.map((r) => lower(r.label).replace(/\s+/g, '')));
        draft.rows = [...draft.rows, ...list.filter((r) => !have.has(lower(r.label).replace(/\s+/g, '')))].slice(0, ASK_MAX);
      }
      draft.used = [...new Set([...draft.used, ...list.map((r) => r.id)])];
      draft.suggested = true;
      draft.rev++;
      draft.msg = list.length ? `Claude 가 ${list.length}개를 제안했습니다 — 고친 뒤 저장하세요.`
        : 'Claude 가 이 메일에서 따로 받을 것을 찾지 못했습니다 — 필요하면 직접 적고, 없으면 취소하세요(회신만 셉니다).';
      log('mail', true, `받을 것 제안: ${list.length}개`);
    } catch (e) {
      if (draft?.itemId !== itemId) return;
      draft.msg = `Claude 제안을 받지 못했습니다(${String(e?.message || e).slice(0, 120)}) — 직접 적어 주세요.`;
      draft.bad = true;
      if (!draft.rows.length) { draft.rows = [blankRow('file')]; draft.rev++; }
      log('mail', false, '받을 것 제안 실패');
    } finally {
      if (got && lock.active === itemId) lock.active = '';
      if (draft?.itemId === itemId) draft.busy = '';
      changed();
    }
  }

  function blankRow(kind) {
    const id = nextAskId([...draft.used, ...draft.rows.map((r) => r.id)]);
    draft.used.push(id);
    return { id, kind: kind === 'content' ? 'content' : 'file', label: '', check: '' };
  }

  async function save() {
    if (!draft || draft.busy) return;
    const { itemId } = draft;
    const rows = draft.rows.map((r) => ({ ...r, label: r.label.trim(), check: r.check.trim() })).filter((r) => r.label);
    const item = items().find((it) => it.id === itemId);
    if (!rows.length && !hasAsks(item)) {
      draft = null;
      setMessage('');
      changed();
      return;
    }
    draft.busy = 'save';
    changed();
    try {
      if (!await sync.saveAsks(itemId, rows, { source: draft.suggested ? 'claude' : 'manual' })) throw new Error('등록한 메일을 찾지 못했습니다');
      const text = rows.length ? `받을 것 ${rows.length}개를 저장했습니다 — 받을 곳마다 셉니다.` : '받을 것을 비웠습니다 — 회신만 셉니다.';
      notices.set(itemId, { text });
      log('mail', true, rows.length ? `받을 것 저장: ${rows.length}개` : '받을 것 비움');
      draft = null;
    } catch (e) {
      draft.busy = '';
      draft.msg = `저장하지 못했습니다: ${String(e?.message || e).slice(0, 160)}`;
      draft.bad = true;
      log('mail', false, '받을 것 저장 실패');
    }
    changed();
  }

  /** 고치는 칸을 닫는다(다른 메일로 가거나 목록으로 돌아갈 때). */
  function reset() {
    draft = null;
    root.removeAttribute('aria-busy');
  }

  /* ---------------------------------------------------------- 회신 확인 */

  function bodyOf(bodies, id) {
    const b = bodies.find((x) => x.messageId === id);
    if (!b) return '';
    const content = String(b.content ?? '');
    return /html/i.test(String(b.contentType || '')) ? htmlToText(content) : content;
  }

  /** 메일 id 의 받을 곳(키들, 없으면 회신이 온 모두)을 확인한다. auto 는 회신이 들어와 저절로 도는 차례. */
  async function run(id, pick = null, auto = false) {
    const item = items().find((it) => it.id === id);
    if (!hasAsks(item) || lock.active || typeof ask !== 'function') return;
    const people = askPeople(item).filter((p) => p.replies.length && (!pick || pick.includes(p.key)));
    if (!people.length) return;
    lock.active = id;
    for (const p of people) running.add(who(id, p));
    notices.set(id, { text: auto ? '받은 회신을 읽고 받을 것을 확인하는 중…' : '회신을 읽고 받을 것을 확인하는 중…' });
    changed();
    let fails = 0;
    let checked = 0;
    try {
      const [files, bodies] = await Promise.all([sync.files(id), sync.bodies(id)]);
      for (const person of people) {
        const latest = () => sync.book().items.find((it) => it.id === id);
        // 회신 거부·제외·받을 것 고치기·등록 삭제가 먼저 끝났으면 옛 것으로 확인하지 않는다.
        const unchanged = () => askPeople(latest()).some((p) => p.key === person.key && p.stamp === person.stamp);
        try {
          if (!unchanged()) continue;
          tried.add(keyOf(id, person));
          const text = [...person.replies].sort((a, b) => String(a.receivedAt || '').localeCompare(String(b.receivedAt || '')))
            .map((r) => bodyOf(Array.isArray(bodies) ? bodies : [], r.id)).filter(Boolean).join('\n\n');
          try {
            const result = await checkAsks(person, { files: Array.isArray(files) ? files : [], body: text }, { readText, ask, now });
            if (!unchanged()) continue;
            const previous = latest().asks?.review?.people || [];
            const saved = await sync.saveAskReview(id, { people: [...previous.filter((p) => p.key !== person.key), result] });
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
      notices.set(id, {
        text: `받을 것 확인 ${checked}곳${fails ? ` · 실패 ${fails}곳 — Claude CLI 연결과 로그인 상태를 확인하고 'Claude로 회신 확인' 을 다시 누르세요.` : ''}${checked + fails < people.length ? ' · 바뀐 회신은 다시 확인하세요.' : ''}`,
        failed: fails > 0,
      });
    } catch {
      for (const p of people) {
        tried.add(keyOf(id, p));
        failed.add(keyOf(id, p));
      }
      notices.set(id, { text: '저장한 회신을 읽지 못했습니다 — 새로고침한 뒤 다시 확인하세요.', failed: true });
    } finally {
      if (lock.active === id) lock.active = '';
      for (const p of people) running.delete(who(id, p));
      log('mail', !notices.get(id)?.failed, auto ? '받을 것 자동 확인' : '받을 것 확인', { checked, failed: people.length - checked });
      changed();
      schedule();
    }
  }

  /**
   * 회신이 왔는데 확인하지 않은 받을 곳을 찾아 확인한다 — 패널이 그릴 때마다 부른다(겹쳐 불러도 다음 차례에 한 번). 닫은 메일·결과가 있는 곳·같은 회신으로
   * 한 번 확인한 곳·확인할 줄(검사 전)이 없는 곳은 건너뛴다. Claude 가 없으면(ask 없음) 저절로 하지 않는다 — 사람이 받음·안 옴으로 표시한다.
   */
  function schedule() {
    if (typeof ask !== 'function' || queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      if (lock.active) return;
      for (const it of items()) {
        if (!hasAsks(it) || it.closed) continue;
        const due = askPeople(it).filter((p) => p.replies.length && !p.result && !tried.has(keyOf(it.id, p)) && p.rows.some((r) => r.auto === 'ready'));
        if (due.length) {
          run(it.id, due.map((p) => p.key), true);
          return;
        }
      }
    }, 0);
  }

  /** 이 메일의 받을 것을 확인하거나 제안받는 중인가 — 그동안은 완료(파일 지우기)를 받지 않는다. */
  const busy = (id) => lock.active === id;

  /** 이 메일의 알림을 버린다(완료). */
  function forget(id) {
    notices.delete(id);
    if (draft?.itemId === id) draft = null;
  }

  /* ---------------------------------------------------------- 단추 */

  root.addEventListener('click', (event) => {
    const b = event.target.closest?.('[data-act]');
    const item = current();
    if (!b || !item || !root.contains(b)) return;
    switch (b.dataset.act) {
      case 'ask-edit': edit(item.id); break;
      case 'ask-check': run(item.id); break;
      case 'ask-suggest': runSuggest(item.id); break;
      case 'ask-save': save(); break;
      case 'ask-cancel': draft = null; changed(); break;
      case 'ask-add':
        if (draft && draft.rows.length < ASK_MAX) {
          draft.rows.push(blankRow(b.dataset.kind));
          draft.dirty = true;
          draft.rev++;
          changed();
          body.querySelector('.mt-ask-row:last-child input[data-f="label"]')?.focus?.();
        }
        break;
      case 'ask-del': {
        const id = b.closest('[data-id]')?.dataset.id;
        if (draft && id) {
          draft.rows = draft.rows.filter((r) => r.id !== id);
          draft.dirty = true;
          draft.rev++;
          changed();
        }
        break;
      }
      default: break;
    }
  });
  // 적는 중에는 다시 그리지 않는다 — 줄의 값만 고친다(자리·한글 조합을 잃지 않게).
  const onField = (event) => {
    const f = event.target?.dataset?.f;
    const id = event.target.closest?.('[data-id]')?.dataset.id;
    const row = draft?.rows.find((r) => r.id === id);
    if (!f || !row) return;
    row[f] = f === 'kind' ? (event.target.value === 'content' ? 'content' : 'file') : String(event.target.value || '');
    draft.dirty = true;
    if (f === 'kind') event.target.closest('[data-id]').querySelector('input[data-f="label"]')?.setAttribute('placeholder', PLACEHOLDER[row.kind]);
  };
  root.addEventListener('input', onField);
  root.addEventListener('change', onField);
  root.addEventListener('keydown', (event) => {
    // 한글 조합 중의 Enter 는 글자를 맺는 것이다 — 저장하지 않는다.
    if (event.key === 'Enter' && !event.isComposing && event.target?.dataset?.f && event.target.tagName === 'INPUT') { event.preventDefault(); save(); }
  });
  list.addEventListener('click', (event) => {
    const m = event.target.closest?.('[data-ask-mark]');
    const item = current();
    if (m && item) {
      m.disabled = true;
      Promise.resolve(sync.markAsk(item.id, m.dataset.key, m.dataset.ask, m.dataset.askMark || null))
        .then(() => log('mail', true, m.dataset.askMark ? `받을 것 표시: ${LABELS[m.dataset.askMark]}` : '받을 것 표시 풂'))
        .catch(() => { notices.set(item.id, { text: '표시를 저장하지 못했습니다.', failed: true }); })
        .finally(changed);
      return;
    }
    const c = event.target.closest?.('[data-ask-check]');
    if (c && item) run(item.id, [c.dataset.askCheck]);
  });

  return { paint, states, auto: schedule, busy, forget, edit, reset, editing: () => draft?.itemId || null };
}
