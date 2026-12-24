// 자문 서류 송부 — 위원마다 PDF 한 부씩을 한 ZIP에 담아 행정 담당자에게 한 번 보낸다.
// 메일은 패널이 주입한 handoff를 통해서만 보내고, 성공한 뒤에 같은 발송 기록을 위원별로 남긴다.
import { handoffPdf, handoffZip, handoffZipSize, pdfName } from './handoffpdf.js';
import { consultPeople, liveAssignments } from './consult.js';
import { handoffGroup, handoffMessage } from './handoff.js';
import { TEAMS_ZIP_MAX, AUTO_STATE } from './handoffagent.js';

/** Teams MCP 로 보낼 수 있는 ZIP 의 크기 — actions/runners/mail.js TEAMS_FILE_MAX 와 같은 값(요청 한 번 4MiB, base64 로 부푼다). 넘으면 쪽지로. */
export { TEAMS_ZIP_MAX };
const WAYS = [{ channel: 'teams', label: 'Teams' }, { channel: 'memo', label: '쪽지' }];
const lower = (s) => String(s || '').trim().toLowerCase();
const readable = (p) => p.attachments.some((a) => !a.gone);
/** 지금 서류로 보낸 기록이 장부에 있는가. */
const recorded = (p) => !!p.handoff && !p.handoffStale;
/** 보냈지만 기록이 없을 때의 말 — 보낸 직후에도, 창을 다시 열었을 때도 같다. */
const UNSAVED = '발송됨 · 발송 기록을 저장하지 못했습니다. 다시 보내지 마세요.';
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * @param {{ host: HTMLElement, esc: Function, icon: Function, sync: object, items: () => object[], handoff: object, bundle?: object, expert?: Function, nameOf: Function,
 *   changed: () => void, now: () => number, fmtTime: Function }} deps
 *   handoff 는 ../src/consultsend.js createConsultSend 의 것({ plan, way, send, find, title, lines }), expert 는 위원의 성명·소속(consultBundle.expert — PDF 이름).
 */
export function createHandoffView({ host, esc, icon = () => '', sync, items, handoff, agent = null, book, bundle, expert = null, nameOf, changed = () => {}, now = () => Date.now(), fmtTime = (x) => String(x) }) {
  let box = null, cur = null, seq = 0;
  // 보냈지만 장부에 적지 못한 것 — 창을 닫아도 남겨, 목록·상세와 다음에 여는 창이 보냈다는 것을 안다(같은 서류를 두 번 보내지 않게). 패널을 닫으면 사라진다.
  const left = new Map();
  const keyOf = (itemId, address) => `${itemId}\u0001${address}`;
  const doc = () => host.ownerDocument;

  function ensure() {
    if (box) return;
    box = doc().createElement('div');
    box.className = 'mt-pop hidden';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'mtPopTitle');
    box.tabIndex = -1;   // 누른 칸이 없어지면 초점을 여기 둔다(redraw)
    box.innerHTML = '<div class="mt-pop-card"><div class="mt-pop-head"><strong id="mtPopTitle">자문 서류 송부</strong>'
      + `<button type="button" class="mt-pv-close" data-pop="close" aria-label="송부 닫기" title="닫기 (Esc)">${icon('close')}</button></div>`
      + '<div class="mt-pop-body" aria-live="polite"></div></div>';
    box.addEventListener('click', onClick);
    box.addEventListener('input', onInput);
    box.addEventListener('change', onChange);
    box.addEventListener('keydown', onKey);
    host.append(box);
  }
  const body = () => box.querySelector('.mt-pop-body');

  /**
   * 창 안을 다시 그린다 — 초점이 안에 있었으면 같은 칸(적던 자리까지)에, 그 칸이 없어졌거나 잠겼으면 창 자체에 둔다.
   * 초점이 창 밖으로 빠지면 Esc 로 닫기와 Tab 가두기가 듣지 않는다. ready 는 초점을 돌리기 전에 할 일(단추 풀기).
   */
  function redraw(html, ready = () => {}) {
    const at = doc().activeElement;
    const inside = body().contains(at);
    const { selectionStart: from, selectionEnd: to, selectionDirection: way, scrollTop } = at || {};
    body().innerHTML = html;
    ready();
    if (!inside) return;
    const same = [...body().querySelectorAll(at.localName)].find((n) => !n.disabled && n.getAttribute('href') === at.getAttribute('href')
      && ['pop', 'way', 'field', 'i'].every((k) => n.dataset[k] === at.dataset[k]));
    (same || box).focus({ preventScroll: true });
    if (same && from != null) {
      same.setSelectionRange(from, to, way);
      same.scrollTop = scrollTop;
    }
  }

  /** 장부에 없는 송부 — same 은 보낸 서류가 지금 그대로인가. 그 뒤에 바뀌었으면 장부의 '발송 후 서류가 바뀜' 과 같이 본다. */
  function lostOf(itemId, p) {
    const r = recorded(p) ? null : left.get(keyOf(itemId, p.address));
    return r ? { ...r, same: r.stamp === p.sign } : null;
  }

  /**
   * 연다 — ids 의 메일(묶음이면 여럿)에서 위원을 모은다. only 면 그 주소의 위원 하나. trigger 는 닫을 때 초점을 돌릴 단추(또는 그것을 찾는 함수).
   */
  async function open({ ids, only = '', trigger = null } = {}) {
    if (!handoff) return;
    if (cur?.sending) return;
    ensure();
    const my = ++seq;
    cur = { my, ids, only: lower(only), trigger, members: [], edits: {}, plans: new Map(), to: null, picked: false, hits: [], channel: 'memo', teams: false, teamsWhy: '', sending: false, done: false, note: '' };
    body().innerHTML = '<p class="hint">보낼 서류를 모으고 받는 사람을 찾는 중…</p>';
    box.classList.remove('hidden');
    box.querySelector('[data-pop="close"]').focus();
    try {
      await gather(cur);
    } catch (e) {
      if (cur?.my === my) body().innerHTML = `<p class="status error">보낼 것을 모으지 못했습니다 — ${esc(String(e?.message || e).slice(0, 200))}</p>`;
      return;
    }
    if (cur?.my === my) paint();
  }

  /** 위원·PDF·받는 사람·보내는 길을 모은다. */
  async function gather(c) {
    const list = c.ids.map((id) => items().find((it) => it.id === id)).filter((it) => it?.consult);
    if (agent) {
      await agent.read();
      c.job = agent.status(c.ids);
      if (!c.only) c.scope = agent.scope(book(), c.ids);
      if (c.job) return;
    }
    const way = await Promise.resolve(handoff.way?.()).catch(() => null);
    c.channel = way?.channel === 'teams' ? 'teams' : 'memo';
    c.teams = !!way?.teams;
    c.teamsWhy = way?.why || '';
    const lookups = new Map();
    for (const it of list) {
      if (cur !== c) return;
      const people = consultPeople(it).filter((p) => (!c.only || p.address === c.only) && (readable(p) || (c.scope && !c.scope.why)));
      if (!people.length) continue;
      const plan = await Promise.resolve(handoff.plan({ assignments: liveAssignments(it), sentAt: it.sentAt, lookups })).catch((e) => ({ why: String(e?.message || e), to: null }));
      c.plans.set(it.id, plan);
      const files = people.some(p => p.confirm && readable(p)) ? await sync.files(it.id) : [];
      for (const p of people) {
        const e = (it.expect || []).find((x) => lower(x.addresses?.[0]) === p.address);
        const x = await Promise.resolve(expert?.(p.address)).catch(() => null);
        const label = x?.name ? (x.org ? `${x.name}(${x.org})` : x.name) : (e ? nameOf(it, e) : '');
        // 주소밖에 없을 때는 파일명과 활동 로그에 전체 주소를 남기지 않는다.
        const who = !label || label.includes('@') ? p.address.split('@')[0] : label;
        const subject = plan?.card?.name || it.subject || '';
        const name = pdfName(x?.name && !label.includes('@') ? x : { name: who.split('(')[0] }, p.address);
        const lost = lostOf(it.id, p);
        const m = {
          itemId: it.id, address: p.address, person: p, who, subject, plan, name, lost,
          pick: !!p.confirm && !recorded(p) && !lost?.same, state: '', error: '', bytes: null,
        };
        c.members.push(m);
        if (cur !== c) return;
        if (!p.confirm) continue;
        body().textContent = `${who} 위원의 서류를 PDF로 합치는 중…`;
        try {
          m.bytes = await handoffPdf(p, files, bundle, { pdfByDigest: sync.pdfByDigest });
        } catch (e) {
          // 기본 선택을 몰래 빼지 않는다. 오류를 보고 직접 해제해야 나머지를 보낼 수 있다.
          m.error = String(e?.message || e).slice(0, 200);
        }
      }
    }
    // 받는 사람 — 위원들의 자문 카드가 같은 사람을 가리키면 그 사람. 다르면 정하지 않는다(사람이 고른다).
    const plans = [...c.plans.values()];
    const ids = new Set(plans.map((p) => p?.to?.id || ''));
    c.to = ids.size === 1 && plans[0]?.to ? { id: plans[0].to.id, name: plans[0].to.name || '', title: plans[0].to.title || '', dept: plans[0].to.dept || '' } : null;
    c.admin = plans.find((p) => p?.admin)?.admin || null;
    c.why = c.to ? '' : ids.size > 1 ? '위원들의 자문 카드가 가리키는 행정 담당이 서로 다릅니다 — 받는 사람을 골라 주세요' : plans.find((p) => p?.why)?.why || '받는 사람을 찾지 못했습니다';
    const candidates = plans.map(p => p.candidate || p.admin);
    const same = candidates[0] && candidates.every(a => a?.name === candidates[0].name && a.dept === candidates[0].dept);
    c.q = same ? candidates[0].name : '';
    c.hits = ids.size === 1 && (same || !candidates.some(Boolean)) ? plans.find(p => p.hits?.length)?.hits || [] : [];
    if (!c.to && same && plans[0].candidate) c.why = [candidates[0].name, candidates[0].dept].filter(Boolean).join(' · ') + ' — ' + c.why;
    const lost = c.members.filter(m => m.lost?.same);
    if (lost.length) {
      // 열자마자 이미 보냈다고 말한다. 보낼 위원이 남지 않았으면 보낸 뒤의 화면이다 — 기록만 다시 저장한다.
      c.note = `${handoffGroup(lost).who} ${UNSAVED}`;
      c.noteBad = true;
      c.done = !c.members.some(m => m.pick);
    }
  }

  const chosen = c => c.members.filter(m => m.pick && m.person.confirm && m.state !== 'sent');
  const pending = c => c.members.filter(m => !m.person.handoff && !m.lost);
  const targets = c => c.members.some(m => m.pick) ? chosen(c) : pending(c);

  // 사용자 편집은 제목과 본문을 따로 보존하고, 아직 손대지 않은 칸만 선택에 따라 다시 만든다.
  function draft(c, members) {
    const list = members.length ? members : c.members;
    const [first] = list;
    if (!first) return { messageTitle: '', messageBody: '' };
    const plan = { ...first.plan };
    for (const key of ['documentNumber', 'docTitle', 'alias', 'project']) {
      if (list.some(m => m.plan?.[key] !== plan[key])) plan[key] = '';
    }
    return { ...handoff.draft({ who: first.who, plan, count: list.length }), ...c.edits };
  }

  /** 보낼 위원 모두의 공문이 같을 때만 본문에 그 링크를 붙인다. */
  function docOf(members) {
    const url = members[0]?.plan?.docUrl;
    return url && members.every(m => m.plan?.docUrl === url) ? { docUrl: url, docTitle: String(members[0].plan.docTitle || '').slice(0, 200) } : null;
  }

  function inputOf(c, members, auto = false) {
    const p = members[0].person;
    const off = p.rows.filter(r => r.state !== 'received').map(r => r.label);
    const state = members.length > 1 ? `위원 ${members.length}명 서류 확인함`
      : `서류 ${p.received}/${p.rows.length}${p.confirm ? ` · ${fmtTime(p.confirm.at)} 확인함` : ''}${off.length ? `(${off.join(', ')} — 수신 아님)` : ''}`;
    return {
      ...handoffGroup(members), ...handoffMessage({ message: draft(c, members) }), ...docOf(members),
      to: { id: c.to.id, name: c.to.name || '' }, channel: c.channel,
      ...(auto ? { state: AUTO_STATE } : { state: state.slice(0, 200), count: members.length }),
    };
  }

  function bundleError(c, members) {
    if (members.some(m => !m.bytes)) return 'PDF를 만들지 못한 위원이 있습니다. 서류를 확인하거나 해당 위원의 선택을 해제해 주세요.';
    if (new Set(members.map(m => m.plan?.project || '')).size > 1) return '같은 과제의 위원만 함께 보낼 수 있습니다.';
    if (c.channel === 'teams' && handoffZipSize(members) > TEAMS_ZIP_MAX) return 'ZIP 전체가 Teams 한도(약 2.9MB)를 넘습니다. 쪽지를 선택해 주세요.';
    return '';
  }

  const addressLine = to => [to.name, to.title].filter(Boolean).join(' ') + (to.dept ? ' · ' + to.dept : '') + ' (' + to.id + ')';
  // 자동 송부는 장부만 보고 보낸다 — 기록을 못 남긴 위원이 있으면 한 번 더 가므로 먼저 저장하게 한다.
  const autoWhy = c => c.scope.why || (c.members.some(m => m.lost?.same) ? '보낸 위원의 발송 기록을 먼저 저장해 주세요.' :
    c.members.some(m => m.person.handoffStale || m.lost) ? '이전에 송부한 서류가 변경되었습니다.' :
    !pending(c).length ? '모든 위원의 서류를 보냈습니다.' :
    c.members.some(m => !m.plan?.project) || new Set(c.members.map(m => m.plan.project)).size !== 1 ? '같은 과제의 자문 메일인지 확인해 주세요.' :
    !c.to?.id || !c.to.name || c.searching ? '받는 사람을 먼저 지정해 주세요.' : messageError(draft(c, pending(c))));

  function paintAuto(c) {
    const job = c.job;
    const to = job?.to || c.to;
    const way = (job?.channel || c.channel) === 'teams' ? 'Teams' : '쪽지';
    const disabled = c.sending ? ' disabled' : '';
    const why = job?.why || c.scope?.wait;
    const targets = pending(c);
    const i = job ? null : inputOf(c, targets, true);
    const preview = job ? '' : `<p>${esc(targets.map(m => m.who).join(', '))}</p>`
      + `<div class="mt-pop-archive">${esc(i.file)} · 위원별 PDF ${targets.length}개 · 한 번에 발송</div>`
      + `<div class="mt-pop-text"><strong>${esc(handoff.title(i))}</strong><pre>${esc(handoff.lines(i).map(x => x?.text ?? x).join('\n'))}</pre></div>`;
    const note = job ? why || '전원의 필수 서류와 파일을 확인하고 있습니다.' :
      '전원의 필수 서류가 도착하면 아래 위원들의 서류를 한 번에 보냅니다. 수동 선택과 관계없이 제외·발송된 위원은 뺍니다.';
    redraw('<div class="mt-auto-info">'
      + `<strong>${job ? (job.state === 'waiting' ? '자동 송부 대기 중' : '자동 송부 중지') : '전원 수신 시 자동 송부'}</strong>`
      + `<p>${esc(addressLine(to))} · ${way}</p><p>${esc(note)}</p></div>`
      + (job ? '' : `<p>${esc(c.members[0].plan.project)} · 송부 대상 ${targets.length}명</p>${preview}`
        + '<p>이 브라우저의 사이드 패널이 열려 있는 동안 메일 갱신과 서류 검사 결과를 확인합니다. 패널을 닫으면 다시 열 때 이어집니다.</p>'
        + (!book().settings?.autoRefreshMin ? '<p class="mt-pop-why">자동 갱신이 꺼져 있어 새 메일은 직접 새로고침해야 합니다.</p>' : '')
        + '<p class="mt-pop-warn">신분증·통장 사본 등 필수 서류가 위원별 PDF로 전송됩니다. 이미 모두 수신했다면 켜는 즉시 발송됩니다.</p>')
      + (c.note ? `<p class="status error" role="status">${esc(c.note)}</p>` : '')
      + '<div class="mt-actions">'
      + (job ? `<button type="button" class="ghost small" data-pop="close"${disabled}>닫기</button>` +
        (c.only ? '<span>묶음 카드의 송부에서 해제할 수 있습니다.</span>' : `<button type="button" class="small" data-pop="cancel-auto"${disabled}>자동 송부 해제</button>`)
        : `<button type="button" class="ghost small" data-pop="back"${disabled}>돌아가기</button><button type="button" class="primary small" data-pop="approve"${disabled}>자동 송부 켜기</button>`)
      + '</div>');
  }

  async function setAuto(c, enable) {
    if (!agent || c.sending || c.only || (enable && (!c.auto || autoWhy(c)))) return;
    c.sending = true;
    try {
      if (enable) await agent.enable({ ...c, input: inputOf(c, pending(c), true) });
      else await agent.cancel(c.ids);
      c.sending = false;
      close();
      changed();
    } catch (e) {
      c.sending = false;
      c.note = String(e?.message || e).slice(0, 180);
      paint();
    }
  }

  function messageError(message) {
    const { messageTitle, messageBody } = handoffMessage({ message });
    if (!messageTitle || !messageBody) return '제목과 본문을 입력해 주세요.';
    if (messageTitle.length > 160 || /[\r\n\u2028\u2029]/.test(messageTitle)) return '제목은 한 줄로 160자까지 쓸 수 있습니다.';
    if (messageBody.length > 2000) return '본문은 2,000자까지 쓸 수 있습니다.';
    return '';
  }

  const docLink = (doc, text) => `<a href="${esc(doc.docUrl)}" target="_blank" rel="noopener">${esc(text)}</a>`;

  function editor(c) {
    if (!c.members.length || c.done) return '';
    const message = draft(c, targets(c));
    const doc = docOf(targets(c));
    const disabled = c.sending ? ' disabled' : '';
    return '<section class="mt-pop-editor" aria-label="나갈 글">'
      + '<div><strong>나갈 글</strong>'
      + `<button type="button" class="small ghost" data-pop="reset"${disabled}>기본 문구</button></div>`
      + `<label>제목<input type="text" data-field="messageTitle" maxlength="160" required value="${esc(message.messageTitle)}"${disabled}></label>`
      + `<label>본문<textarea data-field="messageBody" rows="3" maxlength="2000" required${disabled}>\n${esc(message.messageBody)}</textarea></label>`
      + (doc ? `<p class="mt-pop-doc">본문 끝에 링크로 붙습니다: ${docLink(doc, `공문 보기: ${doc.docTitle || '관련 공문'}`)}</p>` : '')
      + '<small class="mt-pop-why error" data-message-error></small></section>';
  }

  // 한글을 입력하는 동안에는 칸을 다시 그리지 않고 전송 가능 여부만 바꾼다.
  function refreshValidity(c) {
    const go = chosen(c);
    const why = go.length ? bundleError(c, go) || messageError(draft(c, go)) : '';
    const send = body().querySelector('[data-pop="send"]');
    if (send) send.disabled = !!(c.sending || c.saving || !c.to?.id || c.searching || !go.length || why);
    const hint = body().querySelector('[data-message-error]');
    if (hint) hint.textContent = why;
    const auto = body().querySelector('[data-pop="auto"]');
    if (auto) {
      const reason = autoWhy(c);
      auto.disabled = !!reason;
      body().querySelector('[data-auto-error]').textContent = reason;
    }
  }

  function paint() {
    const c = cur;
    if (!c) return;
    if (c.job || c.auto) return paintAuto(c);
    const project = [...new Set(c.members.map(m => m.plan?.project).filter(Boolean))].join(' / ');
    const docs = [...new Set(c.members.map((m) => m.plan?.docs || ''))].filter(Boolean).join(' / ');
    const linked = [...new Map(c.members.filter(m => m.plan?.docUrl).map(m => [m.plan.docUrl, m.plan])).values()];
    const toText = c.to ? addressLine(c.to) : '';
    const off = c.to && c.admin && c.picked && lower(c.to.name) !== lower(c.admin.name) ? `<p class="mt-pop-warn">행정지원 명단의 행정 담당(${esc(c.admin.name)})이 아닌 사람입니다.</p>` : '';
    const search = !c.to || c.searching
      ? `<div class="mt-pop-find"><input type="search" class="mt-pop-q" placeholder="이름 또는 ID" aria-label="받는 사람 찾기" value="${esc(c.q || '')}"${c.sending ? ' disabled' : ''} />`
        + `<button type="button" class="small" data-pop="find"${c.sending ? ' disabled' : ''}>찾기</button></div>`
        + (c.hits.length ? '<ul class="mt-pop-hits">' + c.hits.map((h, i) => `<li><button type="button" class="small ghost" data-pop="pick" data-i="${i}">${esc([h.name, h.title].filter(Boolean).join(' '))}<small>${esc([h.dept, h.id].filter(Boolean).join(' · '))}</small></button></li>`).join('') + '</ul>' : '')
      : '';
    const rows = c.members.map((m, i) => {
      const sent = recorded(m.person) ? m.person.handoff : m.lost?.same ? m.lost : null;
      const why = !m.person.confirm ? (sent ? '' : '확인 전 — 서류를 보고 확인을 누르면 보낼 수 있습니다') : m.error;
      const tag = m.state === 'sending' ? '<span class="mt-chip ready">보내는 중…</span>'
        : m.state === 'sent' || sent ? '<span class="mt-chip received">발송됨</span>' : '';
      const basis = m.person.confirm ? `${fmtTime(m.person.confirm.at)} 확인함` : '';
      const before = sent ? `${fmtTime(sent.at)} · ${sent.to?.name || sent.to?.id || ''}${sent === m.lost ? ' · 발송 기록 저장 안 됨' : ''}` : (m.person.handoffStale || m.lost) && m.state !== 'sent' ? '발송 후 서류가 바뀜' : '';
      const info = [m.bytes ? `${m.name} · ${sizeText(m.bytes.length)}` : '', basis, before].filter(Boolean).join(' · ');
      return `<li class="mt-pop-member${!m.person.confirm ? ' off' : ''}"><label><input type="checkbox" data-i="${i}"${m.pick ? ' checked' : ''}${!m.person.confirm || c.sending || c.done ? ' disabled' : ''} />`
        + `<span class="mt-pop-who">${esc(m.who)}</span></label>${tag}`
        + (info ? `<small>${esc(info)}</small>` : '')
        + (why ? `<small class="mt-pop-why${m.error ? ' error' : ''}">${esc(why)}</small>` : '') + '</li>';
    }).join('');
    const go = chosen(c);
    const archive = go.length && go.every(m => m.bytes)
      ? `<div class="mt-pop-archive"><strong>${esc(handoffGroup(go).file)}</strong> · ${sizeText(handoffZipSize(go))}<br>위원별 PDF ${go.length}개를 ZIP 하나로 발송합니다.</div>` : '';
    const auto = c.scope && !c.sending && !c.done && !c.members.some(m => m.state);
    const noDocs = c.members.some(m => m.plan?.lookupFailed) ? '기안함을 조회하지 못했습니다.' : '연결된 공문을 찾지 못했습니다.';
    const ways = WAYS.map((w) => `<button type="button" class="small${c.channel === w.channel ? ' on' : ''}" data-pop="way" data-way="${w.channel}" aria-pressed="${c.channel === w.channel}"`
      + `${w.channel === 'teams' && !c.teams ? ` disabled title="${esc(c.teamsWhy || 'Teams MCP 가 연결돼 있지 않습니다')}"` : ''}${c.sending || c.done ? ' disabled' : ''}>${w.label}</button>`).join('');
    redraw('<dl class="mt-pop-meta">'
      + `<dt>받는 사람</dt><dd>${c.to ? `<span>${esc(toText)}</span>${c.sending || c.done ? '' : ' <button type="button" class="small ghost" data-pop="change">바꾸기</button>'}` : `<span class="mt-pop-why">${esc(c.why)}</span>`}${off}${search}</dd>`
      + (project ? `<dt>과제</dt><dd>${esc(project)}</dd>` : '')
      + `<dt>공문</dt><dd>${docs ? esc(docs) + linked.map(d => `<br>${docLink(d, d.docTitle || '공문 열기')}`).join('') : '<span class="mt-pop-why">' + noDocs + ' 아래 본문에 직접 입력할 수 있습니다.</span>'}</dd>`
      + `<dt>보내는 길</dt><dd class="mt-pop-ways">${ways}</dd>`
      + (auto ? '<dt>에이전트</dt><dd><button type="button" class="small" data-pop="auto" disabled>전원 수신 시 자동 송부</button> <small data-auto-error></small></dd>' : '')
      + '</dl>'
      + `<ul class="mt-pop-members" aria-label="보낼 위원">${rows || '<li class="hint">보낼 서류가 있는 위원이 없습니다.</li>'}</ul>`
      + archive + editor(c)
      + (c.done ? '' : '<p class="mt-pop-warn">신분증·통장 사본 등 개인정보가 들어 있습니다. 받는 사람을 확인해 주세요. 발송 후에는 되돌릴 수 없습니다.</p>')
      + (c.note ? `<p class="status${c.noteBad ? ' error' : ''}" role="status">${esc(c.note)}</p>` : '')
      + '<div class="mt-actions">'
      + `<button type="button" class="ghost small" data-pop="close"${c.sending ? ' disabled' : ''}>${c.done ? '닫기' : '취소'}</button>`
      + (c.members.some(m => m.lost?.same) ? `<button type="button" class="small" data-pop="record"${c.sending || c.saving ? ' disabled' : ''}>발송 기록 저장</button>` : '')
      + (c.done ? '' : `<button type="button" class="primary small" data-pop="send" disabled>${c.sending ? '보내는 중…' : `보내기 (${go.length}명)`}</button>`)
      + '</div>', () => refreshValidity(c));
  }

  async function find() {
    const q = box.querySelector('.mt-pop-q')?.value.trim() || '';
    const c = cur;
    c.q = q;
    const search = c.search = {};
    if (!q) return;
    try {
      const hits = await handoff.find(q);
      if (cur !== c || c.search !== search) return;
      cur.hits = hits || [];
      cur.note = cur.miss = cur.hits.length ? '' : `'${q}' 로 찾은 사람이 없습니다`;
      cur.noteBad = !cur.hits.length;
    } catch (e) {
      if (cur !== c || c.search !== search) return;
      cur.hits = [];
      cur.note = cur.miss = `받는 사람을 찾지 못했습니다 — ${String(e?.message || e).slice(0, 160)}`;
      cur.noteBad = true;
    }
    paint();
  }

  /** 한 번의 사용자 확인에 ZIP 한 개, 전송 한 번. 전송 후 기록만 실패한 경우에도 재전송하지 않는다. */
  async function send() {
    const c = cur;
    if (!c || c.done || c.sending || c.saving || c.searching || !c.to?.id) return;
    const go = chosen(c);
    if (!go.length || bundleError(c, go) || messageError(draft(c, go))) return;
    const input = inputOf(c, go);
    c.sending = true;
    c.note = '';
    c.noteBad = false;
    for (const m of go) m.state = 'sending';
    paint();
    try {
      const file = { name: input.file, bytes: handoffZip(go, now()) };
      const manual = async () => {
        const r = await handoff.send({ input, file, onStage: text => { c.note = text; paint(); } });
        if (!r?.ok) throw Object.assign(new Error('발송 결과를 확인하지 못했습니다. 보낸 내역을 먼저 확인해 주세요.'), { unsure: true });
        c.done = true;
        for (const m of go) m.state = 'sent';
        const list = go.map(m => ({
          itemId: m.itemId, address: m.address, stamp: m.person.sign,
          to: input.to, channel: r.channel || input.channel, file: file.name, at: new Date(now()).toISOString(),
        }));
        // 장부에 적기 전에 먼저 기억한다 — 적지 못해도 보냈다는 것은 남는다.
        for (const x of list) left.set(keyOf(x.itemId, x.address), x);
        await save(list);
      };
      if (agent) await agent.manual(go, manual);
      else await manual();
      c.note = `발송됨 · ${go.length}명 · ${input.file}`;
    } catch (e) {
      if (!c.done) for (const m of go) m.state = '';
      const reason = String(e?.message || e).slice(0, 240);
      // 답을 받지 못한 것(unsure)은 이미 갔을 수 있어 실패라고 하지 않는다.
      c.note = c.done ? `${UNSAVED} ${reason}` : e?.unsure ? reason : `발송 실패 · ${reason}`;
      c.noteBad = true;
    }
    c.sending = false;
    changed();
    recheck(c);
    paint();
  }

  /** 보낸 것을 장부에 적는다. 적었으면 따로 기억하지 않는다. */
  async function save(list) {
    if (!await sync.saveConsultHandoffs(list)) throw new Error('기록을 확인할 수 없습니다.');
    for (const x of list) left.delete(keyOf(x.itemId, x.address));
  }

  /** 발송 기록 저장 — 기록만 다시 적는다. 서류는 다시 보내지 않는다. */
  async function record() {
    const c = cur;
    const members = c.members.filter(m => m.lost?.same);
    if (!members.length || c.sending || c.saving) return;
    c.saving = true;
    c.note = '발송 기록을 저장하는 중…';
    c.noteBad = false;
    paint();
    try {
      await save(members.map(m => m.lost));
      c.note = `발송 기록을 저장했습니다 · ${members.length}명`;
    } catch (e) {
      c.note = `${UNSAVED} ${String(e?.message || e).slice(0, 240)}`;
      c.noteBad = true;
    }
    c.saving = false;
    changed();
    recheck(c, members);
    if (c.scope) c.scope = agent.scope(book(), c.ids);   // 자동 송부를 켤 때 방금 적은 기록과 대조한다
    if (cur === c) paint();
  }

  /** 지금 장부로 기록을 못 남긴 위원을 다시 가린다. renew 의 위원은 송부 기록도 장부의 것으로 바꾼다. */
  function recheck(c, renew = []) {
    for (const m of c.members) {
      const p = consultPeople(items().find(it => it.id === m.itemId)).find(x => x.address === m.address);
      if (p && renew.includes(m)) m.person = { ...m.person, handoff: p.handoff, handoffStale: p.handoffStale };
      m.lost = p ? lostOf(m.itemId, p) : null;
    }
  }

  function onClick(e) {
    const b = e.target?.closest?.('[data-pop]');
    if (!b || !box.contains(b) || b.disabled || !cur) return;
    const act = b.dataset.pop;
    if (act === 'close') close();
    else if (act === 'auto') { cur.auto = true; cur.note = ''; paint(); }
    else if (act === 'back') { cur.auto = false; cur.note = ''; paint(); }
    else if (act === 'approve') setAuto(cur, true);
    else if (act === 'cancel-auto') setAuto(cur, false);
    else if (act === 'send') send();
    else if (act === 'record') record();
    else if (act === 'find') find();
    else if (act === 'reset') {
      cur.edits = {};
      paint();
    }
    else if (act === 'change') {
      Object.assign(cur, { searching: true, q: '', hits: [], search: null, note: '' });
      paint();
      box.querySelector('.mt-pop-q')?.focus();
    }
    else if (act === 'pick') {
      const h = cur.hits[Number(b.dataset.i)];
      if (h?.id) Object.assign(cur, { to: { id: h.id, name: h.name || '', title: h.title || '', dept: h.dept || '' }, picked: true, searching: false, search: null, note: '' });
      paint();
    } else if (act === 'way') { cur.channel = b.dataset.way === 'teams' ? 'teams' : 'memo'; paint(); }
  }

  function onInput(e) {
    if (!cur || cur.sending) return;
    const t = e.target;
    if (t.classList.contains('mt-pop-q')) {
      Object.assign(cur, { q: t.value, hits: [], search: null });
      body().querySelector('.mt-pop-hits')?.remove();
      // 이름을 고쳐 적으면 앞의 이름을 못 찾았다는 말도 지운다. 보내기가 남긴 말은 둔다.
      if (cur.note && cur.note === cur.miss) {
        cur.note = '';
        body().querySelector('[role="status"]')?.remove();
      }
      return;
    }
    const field = t.dataset.field;
    if (field !== 'messageTitle' && field !== 'messageBody') return;
    cur.edits[field] = t.value;
    refreshValidity(cur);
  }

  function onChange(e) {
    const t = e.target;
    if (!cur || cur.sending) return;
    if (t?.type !== 'checkbox' || t.dataset.i == null) return;
    const m = cur.members[Number(t.dataset.i)];
    if (m?.person.confirm && !cur.done) m.pick = t.checked;
    paint();
  }

  function onKey(e) {
    if (e.key === 'Escape' && !cur?.sending) { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (e.key === 'Enter' && e.target?.classList?.contains('mt-pop-q')) { e.preventDefault(); find(); return; }
    if (e.key !== 'Tab') return;
    const list = [...box.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary')];
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    const at = doc().activeElement;
    if (e.shiftKey && (at === first || at === box || !box.contains(at))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !box.contains(at))) { e.preventDefault(); first.focus(); }
  }

  function close() {
    if (!box || cur?.sending) return;
    const back = typeof cur?.trigger === 'function' ? cur.trigger() : cur?.trigger;
    cur = null;
    seq++;
    box.classList.add('hidden');
    body().replaceChildren();
    if (back?.isConnected) back.focus();
  }

  /** 이 메일의 송부를 보내는 중인가 — 그동안은 완료(파일 지우기)·등록 지우기를 받지 않는다. */
  const busy = (id) => !!cur?.sending && cur.ids.includes(id);

  /** 이 위원의 지금 서류를 보냈는데 장부에는 기록이 없는가 — 목록·상세가 '발송됨' 으로 보인다. */
  const unsaved = (id, p) => !!lostOf(id, p)?.same;

  function updateJob() {
    if (!cur?.job || cur.sending) return;
    cur.job = agent.status(cur.ids);
    if (!cur.job) return close();
    if (!cur.only) cur.scope = agent.scope(book(), cur.ids);
    paint();
  }

  return { open, close, busy, unsaved, updateJob, isOpen: () => !!cur };
}
