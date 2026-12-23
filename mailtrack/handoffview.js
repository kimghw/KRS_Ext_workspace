// 자문 서류 송부 팝업 — 사람이 확인한 위원의 서류를 위원마다 ZIP 하나로 행정지원에게 보낸다(2026-12-19 사용자 지정: "다운받아 송부하기로 하고 행정 담당자에게 보낸 공문과 함께
// 보낼 수 있도록 해줘, 여기에서도 각 위원별 확인된 자문위원의 내용을 각 zip 파일로 담당 행정지원에게 보내도록 해줘"). 계획은 fable·astra 와 정함(spec/mail.md 2026-12-19).
//
// 묶음 카드의 `송부`(그 묶음의 위원 모두)와 위원 블록의 `송부`(그 위원 하나)가 연다. 팝업은 패널 전체를 덮고(미리보기 덮개와 같은 자리) 다음을 보인다:
//   받는 사람(자문 카드의 과제 → R&D 행정지원의 행정 담당 — 꼭 하나로 정해졌을 때만 저절로, 아니면 까닭과 이름·ID 로 찾기) · 과제 · 공문 기록 · 보내는 길(Teams·쪽지) ·
//   위원마다(고르기 · 이름 · ZIP 이름·크기·파일 수 · 확인/송부 근거) · 나갈 글 · 개인정보 경고 · 취소/보내기.
// 보내기를 누르면 고른 위원마다 차례로 한 통씩(주입받은 handoff.send — 행위 mail.handoff) 보내고, 된 위원은 장부에 송부 기록(sync.saveConsultHandoff)을 남긴다.
// 실패한 위원은 그 줄에 까닭을 남기고 다음 위원으로 간다(저절로 다시 보내지 않는다). 확인하지 않은 위원·담을 파일이 없는 위원은 고를 수 없다. 이미 보낸 위원은 처음엔 고르지 않는다.
//
// 이 파일은 src/·actions/ 를 import 하지 않는다 — 받는 사람 찾기·보내기는 sidepanel.js 가 주입한 handoff(../src/consultsend.js createConsultSend)가 한다(mailtrack/CLAUDE.md 의 경계).
// ZIP 은 ../src/zip.js buildZip(바깥에서 import 해도 되는 둘 중 하나). 메일에서 온 글(파일 이름·위원 이름)은 escape 해서 넣는다.
import { buildZip } from '../src/zip.js';
import { consultPeople, liveAssignments } from './consult.js';
import { handoffEntries, handoffName, handoffMessage } from './handoff.js';
import { TEAMS_ZIP_MAX, AUTO_STATE } from './handoffagent.js';

/** Teams MCP 로 보낼 수 있는 ZIP 의 크기 — actions/runners/mail.js TEAMS_FILE_MAX 와 같은 값(요청 한 번 4MiB, base64 로 부푼다). 넘으면 쪽지로. */
export { TEAMS_ZIP_MAX };
const WAYS = [{ channel: 'teams', label: 'Teams' }, { channel: 'memo', label: '쪽지' }];
const lower = (s) => String(s || '').trim().toLowerCase();
const readable = (p) => p.attachments.some((a) => !a.gone);
const sizeText = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * @param {{ host: HTMLElement, esc: Function, icon: Function, sync: object, items: () => object[], handoff: object, expert?: Function, nameOf: Function,
 *   changed: () => void, now: () => number, fmtTime: Function }} deps
 *   handoff 는 ../src/consultsend.js createConsultSend 의 것({ plan, way, send, find, title, lines }), expert 는 위원의 성명·소속(consultBundle.expert — ZIP 이름).
 */
export function createHandoffView({ host, esc, icon = () => '', sync, items, handoff, agent = null, book, expert = null, nameOf, changed = () => {}, now = () => Date.now(), fmtTime = (x) => String(x) }) {
  let box = null, cur = null, seq = 0;
  const doc = () => host.ownerDocument;

  function ensure() {
    if (box) return;
    box = doc().createElement('div');
    box.className = 'mt-pop hidden';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'mtPopTitle');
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
   * 연다 — ids 의 메일(묶음이면 여럿)에서 위원을 모은다. only 면 그 주소의 위원 하나. trigger 는 닫을 때 초점을 돌릴 단추(또는 그것을 찾는 함수).
   */
  async function open({ ids, only = '', trigger = null } = {}) {
    if (!handoff) return;
    if (cur?.sending) return;
    ensure();
    const my = ++seq;
    cur = { my, ids, only: lower(only), trigger, members: [], plans: new Map(), to: null, picked: false, hits: [], channel: 'memo', teams: false, teamsWhy: '', sending: false, done: false, note: '' };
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

  /** 위원·ZIP·받는 사람·보내는 길을 모은다. */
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
      const people = consultPeople(it).filter((p) => (!c.only || p.address === c.only) && (readable(p) || (c.scope && !c.scope.why)));
      if (!people.length) continue;
      const plan = await Promise.resolve(handoff.plan({ assignments: liveAssignments(it), sentAt: it.sentAt, lookups })).catch((e) => ({ why: String(e?.message || e), to: null }));
      c.plans.set(it.id, plan);
      const files = people.some(readable) ? await sync.files(it.id) : [];
      for (const p of people) {
        const e = (it.expect || []).find((x) => lower(x.addresses?.[0]) === p.address);
        const x = await Promise.resolve(expert?.(p.address)).catch(() => null);
        const who = x?.name ? (x.org ? `${x.name}(${x.org})` : x.name) : (e ? nameOf(it, e) : p.address.split('@')[0]);
        const subject = plan?.card?.name || it.subject || '';
        const made = handoffEntries(p, files, { who, subject });
        const name = handoffName(x || { name: String(who).split('(')[0] }, p.address);
        const bytes = made.files.length ? buildZip(made.entries, { date: new Date(now()) }) : null;
        const sent = p.handoff && !p.handoffStale;
        c.members.push({
          itemId: it.id, address: p.address, person: p, who, subject, plan, name, bytes, size: bytes?.length || 0, count: made.files.length, missing: made.missing,
          message: handoff.draft({ who, plan }), pick: !!p.confirm && !sent && made.files.length > 0, state: '', why: '',
        });
      }
    }
    // 받는 사람 — 위원들의 자문 카드가 같은 사람을 가리키면 그 사람. 다르면 정하지 않는다(사람이 고른다).
    const plans = [...c.plans.values()];
    const ids = new Set(plans.map((p) => p?.to?.id || ''));
    c.to = ids.size === 1 && plans[0]?.to ? { id: plans[0].to.id, name: plans[0].to.name || '', title: plans[0].to.title || '', dept: plans[0].to.dept || '' } : null;
    c.admin = plans.find((p) => p?.admin)?.admin || null;
    c.why = c.to ? '' : ids.size > 1 ? '위원들의 자문 카드가 가리키는 행정 담당이 서로 다릅니다 — 받는 사람을 골라 주세요' : plans.find((p) => p?.why)?.why || '받는 사람을 찾지 못했습니다';
    c.editorIndex = Math.max(0, c.members.findIndex(m => m.pick && !blocked(m, c.channel)));
    const candidates = plans.map(p => p.candidate || p.admin);
    const same = candidates[0] && candidates.every(a => a?.name === candidates[0].name && a.dept === candidates[0].dept);
    c.q = same ? candidates[0].name : '';
    c.hits = ids.size === 1 && (same || !candidates.some(Boolean)) ? plans.find(p => p.hits?.length)?.hits || [] : [];
    if (!c.to && same && plans[0].candidate) c.why = [candidates[0].name, candidates[0].dept].filter(Boolean).join(' · ') + ' — ' + c.why;
  }

  const blocked = (m, channel = cur.channel) => (!m.person.confirm ? '확인 전 — 서류를 보고 확인을 누르면 보낼 수 있습니다'
    : !m.count ? '담을 파일이 없습니다(받아 두지 못했거나 완료할 때 지움)'
      : channel === 'teams' && m.size > TEAMS_ZIP_MAX ? `${sizeText(m.size)} — Teams 로는 약 2.9MB 까지라 쪽지로 보내세요` : '');
  const chosen = () => cur.members.filter((m) => m.pick && !blocked(m) && m.state !== 'sent');

  /** 기록의 칸(actions/spec/mail/handoff.yaml) — 위원 하나. */
  function inputOf(m) {
    const p = m.person;
    const off = p.rows.filter((r) => r.state !== 'received').map((r) => r.label);
    const state = `서류 ${p.received}/${p.rows.length}${p.confirm ? ` · ${fmtTime(p.confirm.at)} 확인함` : ''}${off.length ? `(${off.join(', ')} — 수신 아님)` : ''}`;
    return {
      ...handoffMessage(m),
      who: m.who, subject: m.subject || '(제목 없음)', project: m.plan?.project || '', docs: m.plan?.docs || '', state: state.slice(0, 200),
      to: { id: cur.to.id, name: cur.to.name || '' }, channel: cur.channel, file: m.name, ...(m.count ? { count: m.count } : {}),
    };
  }

  const addressLine = to => [to.name, to.title].filter(Boolean).join(' ') + (to.dept ? ' · ' + to.dept : '') + ' (' + to.id + ')';
  const pending = c => c.members.filter(m => !m.person.handoff);
  const autoWhy = c => c.scope.why || (c.members.some(m => m.person.handoffStale) ? '이전에 송부한 서류가 변경되었습니다.' :
    !pending(c).length ? '모든 위원의 서류를 보냈습니다.' :
    c.members.some(m => !m.plan?.project) || new Set(c.members.map(m => m.plan.project)).size !== 1 ? '같은 과제의 자문 메일인지 확인해 주세요.' :
    !c.to?.id || !c.to.name || c.searching ? '받는 사람을 먼저 지정해 주세요.' : messageError(pending(c)));

  function paintAuto(c) {
    const job = c.job;
    const to = job?.to || c.to;
    const way = (job?.channel || c.channel) === 'teams' ? 'Teams' : '쪽지';
    const disabled = c.sending ? ' disabled' : '';
    const why = job?.why || c.scope?.wait;
    const targets = pending(c);
    const preview = targets.map(m => {
      const i = { ...handoffMessage(m), who: m.who, subject: m.subject, project: m.plan.project, docs: m.plan.docs, state: AUTO_STATE, file: m.name };
      return `<details class="mt-pop-text"><summary>${esc(m.who)} · 보낼 내용</summary><pre>${esc([handoff.title(i), ...handoff.lines(i)].join('\n'))}</pre></details>`;
    }).join('');
    const note = job ? why || '전원의 필수 서류와 파일을 확인하고 있습니다.' :
      '제외한 위원 외 전원의 필수 서류가 모두 수신되면 위원별 확인 없이 한 번씩 보냅니다. 이미 보낸 위원은 건너뜁니다.';
    body().innerHTML = '<div class="mt-auto-info">'
      + `<strong>${job ? (job.state === 'waiting' ? '자동 송부 대기 중' : '자동 송부 중지') : '전원 수신 시 자동 송부'}</strong>`
      + `<p>${esc(addressLine(to))} · ${way}</p><p>${esc(note)}</p></div>`
      + (job ? '' : `<p>${esc(c.members[0].plan.project)} · 송부 대상 ${targets.length}명</p>${preview}`
        + '<p>이 브라우저의 사이드 패널이 열려 있는 동안 메일 갱신과 서류 검사 결과를 확인합니다. 패널을 닫으면 다시 열 때 이어집니다.</p>'
        + (!book().settings?.autoRefreshMin ? '<p class="mt-pop-why">자동 갱신이 꺼져 있어 새 메일은 직접 새로고침해야 합니다.</p>' : '')
        + '<p class="mt-pop-warn">신분증·통장 사본 등 필수 서류의 원본 첨부가 ZIP으로 나갑니다. 이미 모두 수신했다면 켜는 즉시 발송됩니다.</p>')
      + (c.note ? `<p class="status error" role="status">${esc(c.note)}</p>` : '')
      + '<div class="mt-actions">'
      + (job ? `<button type="button" class="ghost small" data-pop="close"${disabled}>닫기</button>` +
        (c.only ? '<span>묶음 카드의 송부에서 해제할 수 있습니다.</span>' : `<button type="button" class="small" data-pop="cancel-auto"${disabled}>자동 송부 해제</button>`)
        : `<button type="button" class="ghost small" data-pop="back"${disabled}>돌아가기</button><button type="button" class="primary small" data-pop="approve"${disabled}>자동 송부 켜기</button>`)
      + '</div>';
  }

  async function setAuto(c, enable) {
    if (!agent || c.sending || c.only || (enable && (!c.auto || autoWhy(c)))) return;
    c.sending = true;
    try {
      if (enable) await agent.enable(c);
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

  function messageError(members) {
    for (const m of members) {
      const { messageTitle, messageBody } = handoffMessage(m);
      if (!messageTitle || !messageBody) return `${m.who} 위원의 제목과 본문을 입력해 주세요.`;
      if (messageTitle.length > 160 || /[\r\n\u2028\u2029]/.test(messageTitle)) return `${m.who} 위원의 제목은 한 줄로 160자까지 쓸 수 있습니다.`;
      if (messageBody.length > 2000) return `${m.who} 위원의 본문은 2,000자까지 쓸 수 있습니다.`;
    }
    return '';
  }

  function editor(c) {
    const current = c.members[c.editorIndex];
    if (!current || c.done) return '';
    const disabled = c.sending || current.state === 'sent' ? ' disabled' : '';
    const options = c.members.map((m, i) => {
      const label = m.state === 'sent' ? '보냄' : m.pick && !blocked(m) ? '선택됨' : '미선택';
      return `<option value="${i}"${i === c.editorIndex ? ' selected' : ''}>${esc(m.who)} · ${label}</option>`;
    }).join('');
    return '<section class="mt-pop-editor" aria-label="위원별 나갈 글">'
      + '<div><strong>나갈 글</strong>'
      + `<select class="mt-pop-editor-person" aria-label="글을 수정할 위원"${c.sending ? ' disabled' : ''}>${options}</select>`
      + `<button type="button" class="small ghost" data-pop="reset"${disabled}>기본 문구</button></div>`
      + `<label>제목<input type="text" data-field="messageTitle" maxlength="160" required value="${esc(current.message.messageTitle)}"${disabled}></label>`
      + `<label>본문<textarea data-field="messageBody" rows="3" maxlength="2000" required${disabled}>\n${esc(current.message.messageBody)}</textarea></label>`
      + '<small class="mt-pop-why error" data-message-error></small></section>';
  }

  // 한글을 입력하는 동안에는 칸을 다시 그리지 않고 전송 가능 여부만 바꾼다.
  function refreshValidity(c) {
    const go = chosen();
    const why = messageError(go);
    const send = body().querySelector('[data-pop="send"]');
    if (send) send.disabled = !!(c.sending || !c.to?.id || c.searching || !go.length || why);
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
    const first = c.members[0];
    const project = first?.plan?.project || '';
    const docs = [...new Set(c.members.map((m) => m.plan?.docs || ''))].filter(Boolean).join(' / ');
    const toText = c.to ? addressLine(c.to) : '';
    const off = c.to && c.admin && c.picked && lower(c.to.name) !== lower(c.admin.name) ? `<p class="mt-pop-warn">행정지원 명단의 행정 담당(${esc(c.admin.name)})이 아닌 사람입니다.</p>` : '';
    const search = !c.to || c.searching
      ? `<div class="mt-pop-find"><input type="search" class="mt-pop-q" placeholder="이름 또는 ID" aria-label="받는 사람 찾기" value="${esc(c.q || '')}"${c.sending ? ' disabled' : ''} />`
        + `<button type="button" class="small" data-pop="find"${c.sending ? ' disabled' : ''}>찾기</button></div>`
        + (c.hits.length ? '<ul class="mt-pop-hits">' + c.hits.map((h, i) => `<li><button type="button" class="small ghost" data-pop="pick" data-i="${i}">${esc([h.name, h.title].filter(Boolean).join(' '))}<small>${esc([h.dept, h.id].filter(Boolean).join(' · '))}</small></button></li>`).join('') + '</ul>' : '')
      : '';
    const rows = c.members.map((m, i) => {
      const why = blocked(m);
      const sent = m.person.handoff && !m.person.handoffStale;
      const tag = m.state === 'sent' ? '<span class="mt-chip received">보냄</span>' : m.state === 'sending' ? '<span class="mt-chip ready">보내는 중…</span>'
        : m.state === 'failed' ? '<span class="mt-chip missing">실패</span>' : '';
      const basis = m.person.confirm ? `${fmtTime(m.person.confirm.at)} 확인함` : '';
      const before = sent ? `이미 보냄 ${fmtTime(m.person.handoff.at)} · ${m.person.handoff.to?.name || m.person.handoff.to?.id || ''}` : m.person.handoffStale ? '보낸 뒤 서류가 바뀜' : '';
      return `<li class="mt-pop-member${why ? ' off' : ''}"><label><input type="checkbox" data-i="${i}"${m.pick && !why ? ' checked' : ''}${why || c.sending || m.state === 'sent' ? ' disabled' : ''} />`
        + `<span class="mt-pop-who">${esc(m.who)}</span></label>${tag}`
        + `<small>${esc([m.count ? `${m.name} · ${sizeText(m.size)} · 파일 ${m.count}개` : '', basis, before].filter(Boolean).join(' · '))}</small>`
        + (why ? `<small class="mt-pop-why">${esc(why)}</small>` : '')
        + (m.missing.length ? `<small class="mt-pop-why">담지 못한 파일 ${m.missing.length}개 — ${esc(m.missing.slice(0, 3).join(', '))}${m.missing.length > 3 ? ' …' : ''}</small>` : '')
        + (m.why ? `<small class="mt-pop-why error">${esc(m.why)}</small>` : '') + '</li>';
    }).join('');
    const go = chosen();
    const auto = c.scope && !c.sending && !c.done && !c.members.some(m => m.state);
    const noDocs = c.members.some(m => m.plan?.lookupFailed) ? '기안함을 조회하지 못했습니다.' : '연결된 공문을 찾지 못했습니다.';
    const ways = WAYS.map((w) => `<button type="button" class="small${c.channel === w.channel ? ' on' : ''}" data-pop="way" data-way="${w.channel}" aria-pressed="${c.channel === w.channel}"`
      + `${w.channel === 'teams' && !c.teams ? ` disabled title="${esc(c.teamsWhy || 'Teams MCP 가 연결돼 있지 않습니다')}"` : ''}${c.sending ? ' disabled' : ''}>${w.label}</button>`).join('');
    body().innerHTML = '<dl class="mt-pop-meta">'
      + `<dt>받는 사람</dt><dd>${c.to ? `<span>${esc(toText)}</span>${c.sending || c.done ? '' : ' <button type="button" class="small ghost" data-pop="change">바꾸기</button>'}` : `<span class="mt-pop-why">${esc(c.why)}</span>`}${off}${search}</dd>`
      + (project ? `<dt>과제</dt><dd>${esc(project)}</dd>` : '')
      + `<dt>공문</dt><dd>${docs ? esc(docs) : '<span class="mt-pop-why">' + noDocs + ' 아래 본문에 직접 입력할 수 있습니다.</span>'}</dd>`
      + `<dt>보내는 길</dt><dd class="mt-pop-ways">${ways}</dd>`
      + (auto ? '<dt>에이전트</dt><dd><button type="button" class="small" data-pop="auto" disabled>전원 수신 시 자동 송부</button> <small data-auto-error></small></dd>' : '')
      + '</dl>'
      + `<ul class="mt-pop-members" aria-label="보낼 위원">${rows || '<li class="hint">보낼 서류가 있는 위원이 없습니다.</li>'}</ul>`
      + editor(c)
      + '<p class="mt-pop-warn">신분증·통장 사본 등 개인정보가 들어 있습니다 — 받는 사람을 확인하고 보내세요. 보내면 되돌릴 수 없습니다.</p>'
      + (c.note ? `<p class="status${c.noteBad ? ' error' : ''}" role="status">${esc(c.note)}</p>` : '')
      + '<div class="mt-actions">'
      + `<button type="button" class="ghost small" data-pop="close"${c.sending ? ' disabled' : ''}>${c.done ? '닫기' : '취소'}</button>`
      + (c.done ? '' : `<button type="button" class="primary small" data-pop="send" disabled>${c.sending ? '보내는 중…' : `보내기 (${go.length}명)`}</button>`)
      + '</div>';
    refreshValidity(c);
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
      cur.note = cur.hits.length ? '' : `'${q}' 로 찾은 사람이 없습니다`;
      cur.noteBad = !cur.hits.length;
    } catch (e) {
      if (cur !== c || c.search !== search) return;
      cur.hits = [];
      cur.note = `받는 사람을 찾지 못했습니다 — ${String(e?.message || e).slice(0, 160)}`;
      cur.noteBad = true;
    }
    paint();
  }

  /** 고른 위원마다 차례로 보낸다 — 된 위원은 송부 기록을 남기고, 실패는 그 줄에 까닭을 남긴 채 다음 위원으로. */
  async function send() {
    const c = cur;
    const go = chosen();
    if (!c || c.sending || c.searching || !c.to?.id || !go.length || messageError(go)) return;
    c.sending = true;
    c.note = '';
    paint();
    let ok = 0, bad = 0;
    for (const m of go) {
      m.state = 'sending';
      m.why = '';
      paint();
      try {
        const input = inputOf(m);
        const manual = async () => {
          const r = await handoff.send({ input, file: { name: m.name, bytes: m.bytes }, onStage: (text) => { c.note = text; c.noteBad = false; paint(); } });
          await sync.saveConsultHandoff(m.itemId, { address: m.address, stamp: m.person.sign, to: { id: c.to.id, name: c.to.name || '' }, channel: r?.channel || c.channel, file: m.name });
        };
        if (agent) await agent.manual(m, manual);
        else await manual();
        m.state = 'sent';
        ok++;
      } catch (e) {
        m.state = 'failed';
        m.why = String(e?.message || e).slice(0, 240);
        bad++;
      }
      paint();
    }
    c.sending = false;
    c.done = !chosen().length;
    c.note = `보냈습니다 ${ok}명${bad ? ` · 실패 ${bad}명 — 그 줄의 까닭을 보고 다시 보내기를 누르세요(저절로 다시 보내지 않습니다)` : ''}`;
    c.noteBad = bad > 0;
    changed();
    paint();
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
    else if (act === 'find') find();
    else if (act === 'reset') {
      const m = cur.members[cur.editorIndex];
      m.message = handoff.draft(m);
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
      return;
    }
    const field = t.dataset.field;
    if (field !== 'messageTitle' && field !== 'messageBody') return;
    cur.members[cur.editorIndex].message[field] = t.value;
    refreshValidity(cur);
  }

  function onChange(e) {
    const t = e.target;
    if (!cur || cur.sending) return;
    if (t.classList.contains('mt-pop-editor-person')) {
      cur.editorIndex = Number(t.value);
      paint();
      box.querySelector('.mt-pop-editor-person')?.focus();
      return;
    }
    if (t?.type !== 'checkbox' || t.dataset.i == null) return;
    const m = cur.members[Number(t.dataset.i)];
    if (m) m.pick = t.checked;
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
    if (e.shiftKey && (at === first || !box.contains(at))) { e.preventDefault(); last.focus(); }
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

  function updateJob() {
    if (!cur?.job || cur.sending) return;
    cur.job = agent.status(cur.ids);
    if (!cur.job) return close();
    if (!cur.only) cur.scope = agent.scope(book(), cur.ids);
    paint();
  }

  return { open, close, busy, updateJob, isOpen: () => !!cur };
}
