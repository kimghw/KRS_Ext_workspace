// 메일 상세의 자문 서류 확인. 회신 첨부가 들어오면 바로 검사하고(2026-12-16 사용자 지정: "검사는 수신하면 바로 진행하도록 해줘"),
// 단추(Claude로 서류 확인 · 이 위원만 확인)는 다시 검사할 때 쓴다. 검사를 시작한 시점의 첨부만 위원별로 읽는다.
import { checkConsult, consultPeople, consultStates, rowConfirmable, rowLabels } from './consult.js';
import { buildBundles, fileOfRow, newestFirst, previewGroups } from './consultbundle.js';
import { linkFailLine, linkFailsOf, linkNameTest } from './links.js';

const labels = rowLabels;
const who = (id, p) => id + '\u0001' + p.address;
const keyOf = (id, p) => who(id, p) + '\u0001' + p.stamp;
/** 읽을 첨부가 있는 위원인가 — 완료할 때 지운 첨부(gone)는 읽을 수 없다. */
const readable = p => p.attachments.some(a => !a.gone);

/**
 * bundle 은 자문 서류 합본(consultbundle.js)에 꽂을 것 — { buildPdf, toPdf(워드 → PDF), expert(주소 → { name, org }) }. download 는 패널의 내려받기({ name, bytes, mime }),
 * openTab 은 새 탭 열기(url). bundle·download 가 없으면 합본 단추를 그리지 않는다.
 * preview 는 미리보기 덮개(preview.js createPreview) — 있으면 서류 줄의 파일 이름이 그 파일의 미리보기다.
 * docs 는 서류 탭(docstab.js createDocsTabs) — 받은 서류 전체(서류 보기 · 목록 위원 줄의 서류 아이콘)를 브라우저 탭에서 연다(2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯").
 *   서류 줄의 파일 하나도 탭에서 연다(2026-12-20 사용자 지정: "탭에서 미리 보기 해주고") — 탭 머리에 그 서류 줄의 확인.
 *   docs 가 없거나 확장 밖(검사)이면 둘 다 미리보기 덮개로 연다.
 * 서류 줄마다 확인(2026-12-20 사용자 지정: "여기서 확인할 수 있는 기능도 버튼도 추가해줘") — 사람이 그 서류를 보고 수신으로 정한다(sync.confirmConsultRow, consult.js rowConfirmable).
 * nameOf(item, 받을 곳) 은 덮개 제목에 쓸 위원의 보이는 이름(panel.js nameOf — 성명(소속)).
 * 위원 블록의 동작 줄(2026-12-19 사용자 지정: "다운로드는 수신처별 회신/자문 서류에서 다운 받으면 될거 같고, 여기에 서 본문/첨부 모두 받기를 넣으면 될거 같아" ·
 * "각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘") — 서류 보기(받은 서류 전체 — 새 탭) · 확인(sync.confirmConsult) · 본문·첨부 모두 받기(saveAll(id, 주소, 단추) — panel.js 의
 * 위원 ZIP) · 송부(handoff(id, 주소, 단추) — 송부 팝업, 주입이 없으면 단추가 없다).
 */
export function createConsultView({ root, list, esc, fmtTime, sync, items, current, changed, log, readText, ask, now, download = null, openTab = null, bundle = null, icon = () => '', lock = { active: '' }, preview = null, docs = null, nameOf = null, saveAll = null, handoff = null }) {
  const go = root.querySelector('#mtConsultGo');
  const hint = root.querySelector('#mtConsultHint');
  const message = root.querySelector('#mtConsultMsg');
  // Claude CLI 는 한 번에 한 메일만 부른다(active). running 은 이번 차례에 검사할 위원, tried 는 이미 검사를 시작한 회신(같은 회신으로 저절로 되풀이하지 않는다 —
  // 실패해도. 새 회신·거부로 stamp 가 바뀌면 다시), failed 는 그 회신으로 검사가 실패한 위원, notices 는 메일마다의 알림 줄.
  // lock.active 는 지금 Claude CLI 를 부르는 메일 id — 일반 메일의 받을 것 확인(askview.js)과 같은 것을 써서 두 호출이 겹치지 않게 한다.
  let lastId = null, queued = false;
  const running = new Set(), tried = new Set(), failed = new Set(), notices = new Map();
  // 합본을 만드는 중인 위원(메일 id + 주소), 만든 합본(위원 → { stamp, files: [{ name, bytes, url, parts }] } — 같은 회신이면 다시 만들지 않고 연다).
  const bundling = new Set(), made = new Map();
  const pdfUrl = bytes => URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));

  function paintStatus(item, people = consultPeople(item)) {
    const canCheck = people.some(readable);
    hint.classList.toggle('hidden', !canCheck);
    go.disabled = !!lock.active || !canCheck;
    go.textContent = lock.active === item.id ? '확인 중…' : 'Claude로 서류 확인';
    for (const b of list.querySelectorAll('[data-check]')) b.disabled = !!lock.active;
    root.setAttribute('aria-busy', String(lock.active === item.id));
    const notice = notices.get(item.id);
    const changedCount = people.filter(p => p.stale).length;
    const showNotice = notice && canCheck && (lock.active === item.id || notice.failed || !changedCount);
    message.textContent = showNotice ? notice.text : changedCount ? '회신이 변경된 위원 ' + changedCount + '명의 서류를 다시 확인하세요.'
      : canCheck ? '' : item.cleanedAt ? '완료할 때 받은 파일을 지웠습니다. 서류 확인 기록만 남아 있습니다.' : people.length ? '새로고침으로 회신 첨부를 받은 뒤 확인할 수 있습니다.' : '확인할 수신자가 없습니다.';
    message.classList.toggle('error', !!(showNotice && notice.failed));
  }

  // 제외한 수신처도 회신 표에는 남으므로 표의 순번 대신 주소로 서류를 연결한다.
  function paint(item) {
    root.classList.toggle('hidden', !item?.consult);
    const again = lastId === item.id;
    const opened = new Set(again ? [...list.querySelectorAll('details[open]')].map(d => d.dataset.who) : []);
    lastId = item.id;
    if (!item.consult) return new Map();
    const people = consultPeople(item);
    // 위원이 한 사람뿐인 상세(묶음의 한 통)는 처음 그릴 때 서류 목록을 펴 둔다 — 그 뒤로는 사람이 접은 대로(2026-12-19, fable 안).
    if (!again && people.length === 1) opened.add(people[0].address);
    paintStatus(item, people);
    // 회신 본문의 링크(links.js — 2026-12-18): 링크에서 받은 파일이 근거인 서류는 파일 이름 뒤에 '링크', 받지 못한 링크는 위원 줄에(접힌 칸 밖) 까닭 · 링크 열기 · 다시 받기 · 파일 넣기.
    const linkFails = new Map();
    for (const p of people) {
      const fromLink = linkNameTest(p.attachments);
      // 파일 이름은 미리보기가 그 파일을 찾는 이름이라 그대로 두고 '링크' 는 뒤에 붙인다(tail).
      for (const row of p.rows) if (row.name && fromLink(row.name)) row.link = true;
      const e = (item.expect || []).find(x => String(x.addresses?.[0] || '').trim().toLowerCase() === p.address);
      const fails = e && !item.cleanedAt ? linkFailsOf(item, e.key) : [];
      if (fails.length) linkFails.set(p.address, '<ul class="mt-docs mt-link-fails" aria-label="받지 못한 링크">' + fails.map(f => linkFailLine(esc, f)).join('') + '</ul>');
    }
    return new Map(people.map((p, i) => {
      // 파일 이름 뒤에 그 서류가 온 회신의 받은 때(여러 통으로 나눠 받았을 때 — 2026-12-18)와 확인 필요의 까닭(의견서의 서명 없음·작성일 없음·미응답 n문항 …). 받아 둔 첨부가 있으면
      // 파일 이름(문서+돋보기 아이콘과 함께 — 2026-12-20 astra)이 그 파일의 미리보기 단추다(2026-12-18 사용자 지정: "미리보기 기능을 넣어줘, 전체 합본 미리보기 각각 파일 미리 보기.") — 한 파일이 여러 서류에 걸치면 같은 파일을 연다.
      const viewable = !!preview && readable(p);
      const fileOf = (row, k) => viewable
        ? `<button type="button" class="mt-doc-file" data-preview="${i}:${k}" aria-label="${esc(row.name)} 미리보기" title="${esc(rowTip())}">${icon('preview')}<span>${esc(row.name)}</span></button>`
        : esc(row.name);
      const tail = row => [row.link ? '링크' : '', row.at ? fmtTime(row.at) + ' 회신' : '', row.manual ? ('직접 확인 ' + md(row.manual.at)).trim() : row.note].filter(Boolean).join(' · ');
      // 파일 하나 받기(2026-12-19 — 한글(hwp)처럼 미리보기가 안 되는 파일도 여기서 받는다, 받은 회신은 접혀 있다).
      const saveOf = (row, k) => viewable && typeof download === 'function'
        ? `<button type="button" class="mt-doc-save" data-save-row="${i}:${k}" aria-label="${esc(row.name)} 내려받기" title="이 파일을 내려받습니다">${icon('download')}</button>` : '';
      const sub = (row, k) => row.name || tail(row) ? `<small>${row.name ? fileOf(row, k) + saveOf(row, k) : ''}${row.name && tail(row) ? ' · ' : ''}${esc(tail(row))}</small>` : '';
      const rows = p.rows.map((row, k) => `<li><span>${esc(row.label)}${sub(row, k)}</span>`
        + `<span class="mt-ask-state">${rowButton(item, p, row, i, k)}<span class="mt-chip ${row.state}">${labels[row.state]}</span></span></li>`).join('');
      const warnings = (p.result?.warnings || []).map(w => `<li>${esc(w)}</li>`).join('');
      const button = people.length > 1 && readable(p)
        ? `<button class="small ghost" type="button" data-check="${i}"${lock.active ? ' disabled' : ''}>이 위원만 확인</button>` : '';
      const caption = running.has(who(item.id, p)) ? '검사 중…' : p.result ? fmtTime(p.result.checkedAt) + ' 확인'
        : p.unavailable ? '첨부 목록 확인 필요' : failed.has(keyOf(item.id, p)) ? '검사 실패' : button ? labels.ready : '';
      // 합본 보기 — 자문의견서·개인 서류를 각각 PDF 한 파일로 합쳐 바로 연다(2026-12-16 사용자 지정: "총 2개 파일로 양식읜 전문가자문의견서_김거똥_한양대, 그리고 전문가개인정보_김거화_한양대"
      // · "최종은 PDF로 출력해서 주도록 해줘," · "여기서 바로 보기 했으면 좋겠음"). 접힌 칸 안에 두지 않고 요약 줄에 둔다(누르면 펼치지 않는다 — 아래 click).
      const merging = bundling.has(who(item.id, p));
      const merge = bundle && typeof download === 'function' && readable(p)
        ? `<button type="button" class="small ghost mt-bundle" data-bundle="${i}"${merging ? ' disabled' : ''} title="자문의견서와 개인 서류(이력서·동의서·신분증·통장)를 각각 PDF 한 파일로 합쳐 새 탭에 엽니다">`
          + `${icon('file')}<span>${merging ? '합치는 중…' : '합본 보기'}</span></button>` : '';
      // 위원 블록의 동작 줄(접힌 칸 밖 — 2026-12-19): 서류 보기 · 확인 · 본문·첨부 모두 받기 · 송부, 그리고 송부한 기록 한 줄.
      const acts = actRow(item, p, i, viewable);
      // 만든 합본 — 접힌 칸 밖, 위원 줄에 파일마다 보기·받기.
      const done = made.get(who(item.id, p));
      const filesList = done?.stamp === p.stamp && done.files.length ? '<ul class="mt-bundle-files">' + done.files.map((f, j) => `<li><span class="mt-bundle-name">${esc(f.name)}<small>서류 ${f.parts.length}개</small></span>`
        + `<span class="mt-bundle-acts"><button type="button" class="small ghost" data-view="${i}:${j}">보기</button><button type="button" class="small ghost" data-save="${i}:${j}">받기</button></span></li>`).join('') + '</ul>' : '';
      const details = `<details data-who="${esc(p.address)}"${opened.has(p.address) ? ' open' : ''}><summary><span class="mt-doc-label">자문 서류</span>`
        + `<span class="mt-badge${p.received === p.rows.length ? ' done' : ''}">${p.received}/${p.rows.length}</span>`
        + (p.stale ? '<span class="mt-stale">재확인 필요</span>' : '') + merge + '</summary>'
        + (caption ? `<div class="mt-check-meta">${esc(caption)}${button}</div>` : '')
        + `<ul class="mt-docs">${rows}</ul>`
        + (warnings ? `<ul class="mt-check-warnings">${warnings}</ul>` : '') + '</details>' + acts + (linkFails.get(p.address) || '') + filesList;
      return [p.address, details];
    }));
  }

  const md = at => { const d = new Date(at); return Number.isFinite(d.getTime()) ? (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') : ''; };

  /**
   * 서류 줄의 확인 단추(2026-12-20 사용자 지정: "여기서 확인할 수 있는 기능도 버튼도 추가해줘") — 확인 필요·판독 불가·미수신 줄에서 사람이 그 서류를 보고 수신으로 정한다.
   * 정한 줄은 '확인함 ✓'(누르면 풀고 검사 결과대로), 정한 파일이 회신에서 빠졌으면 '다시 확인'. 위원의 확인(동작 줄)과는 따로다.
   */
  const rowAct = row => (row.manual
    ? { label: '확인함 ✓', pressed: true, title: (md(row.manual.at) + ' 직접 확인함 — 누르면 풀고 검사 결과(' + (labels[row.auto] || '') + ')대로 봅니다').trim() }
    : { label: row.manualStale ? '다시 확인' : '확인', head: '이 서류 확인', pressed: false,
      title: '이 서류를 보고 수신으로 정합니다 — 다시 검사해도 그대로이고, 새 회신이 와도 이 파일이 남아 있으면 그대로입니다' + (row.manualStale ? '\n앞서 확인한 파일이 회신에서 빠졌습니다' : '') });
  const headAct = row => { const a = rowAct(row); return { label: a.head || a.label, pressed: a.pressed, title: a.title }; };
  function rowButton(item, p, row, i, k) {
    if (!rowConfirmable(item, p, row)) return '';
    const a = rowAct(row);
    return `<button type="button" class="small mt-confirm mt-row-confirm${a.pressed ? ' on' : ''}" data-row-confirm="${i}:${k}" aria-pressed="${a.pressed}"`
      + ` aria-label="${esc(row.label + ' ' + (a.pressed ? '확인 풀기' : '확인'))}" title="${esc(a.title)}">${a.label}</button>`;
  }
  const WAY = { teams: 'Teams', memo: '쪽지' };

  /**
   * 위원 블록의 동작 줄 — 받아 둔 첨부가 있는 위원만(회신 대기·완료로 지운 것은 없음).
   *  - 서류 보기: 받은 서류 전체를 합본 차례로 새 탭에서(docstab.js — 파일을 만들거나 저장하지 않는다). 탭 머리에도 확인 단추가 선다.
   *  - 확인 / 확인함 ✓: 사람이 보내온 서류를 보고 확인했다는 표시(sync.confirmConsult — 그때 서류의 지문으로). 확인하면 위원은 완료('확인함')로 보이고, 새 회신으로 서류가 바뀌면 '다시 확인'.
   *  - 본문·첨부 모두 받기: 그 위원 회신의 본문·첨부 ZIP(panel.js).
   *  - 송부: 확인한 위원만 — 행정지원에게 ZIP 을 보내는 팝업(handoffview.js). 송부한 기록은 그 옆 한 줄.
   */
  function actRow(item, p, i, viewable) {
    if (!readable(p) || item.cleanedAt) return '';
    const view = viewable
      ? `<button type="button" class="small ghost mt-preview-all" data-preview-all="${i}" title="${esc(allTip())}">${icon('openDocs')}<span>서류 보기</span></button>` : '';
    const confirm = `<button type="button" class="small mt-confirm${p.confirm ? ' on' : ''}" data-confirm="${i}" aria-pressed="${!!p.confirm}" title="${esc(confirmTip(p))}">${p.confirm ? '확인함 ✓' : p.confirmStale ? '다시 확인' : '확인'}</button>`;
    const save = typeof saveAll === 'function'
      ? `<button type="button" class="small ghost" data-save-all="${i}" title="이 위원 회신의 본문(글자)과 첨부를 ZIP 하나로 내려받습니다">${icon('download')}<span>본문·첨부 모두 받기</span></button>` : '';
    const sent = p.handoff && !p.handoffStale;
    const send = typeof handoff === 'function'
      ? `<button type="button" class="small ghost mt-handoff-one" data-handoff="${i}"${p.confirm ? '' : ' disabled'} title="${esc(p.confirm ? (sent ? '이 위원의 서류를 행정지원에게 다시 보냅니다(보낼 내용을 먼저 보입니다)' : '이 위원의 서류를 PDF 한 개로 합쳐 ZIP으로 행정지원에게 보냅니다. 보내기 전에 내용을 확인할 수 있습니다.') : '확인한 위원만 보낼 수 있습니다 — 서류를 보고 확인을 누르세요')}">${sent ? '다시 송부' : '송부'}</button>` : '';
    const log = p.handoff
      ? `<small class="mt-handoff-note${p.handoffStale ? ' stale' : ''}">${esc((p.handoffStale ? '발송 후 서류가 바뀜 · ' : p.handoff.auto ? '자동 발송됨 ' : '발송됨 ') + md(p.handoff.at) + ' · ' + (p.handoff.to?.name || p.handoff.to?.id || '') + ' · ' + (WAY[p.handoff.channel] || ''))}</small>` : '';
    return `<div class="mt-doc-acts">${view}${confirm}${save}${send}${log}</div>`;
  }

  /** 서류 줄의 파일 이름(미리보기)의 설명 — 탭으로 여는가(확장 안)에 따라. */
  const rowTip = () => (docs?.can?.() ? '미리보기 — 새 탭에서 보고 이 서류를 확인할 수 있습니다. 저장하지 않습니다' : '미리보기 — 저장하지 않고 이 패널에서 봅니다');

  /** 서류 보기의 설명 — 탭으로 여는가(확장 안)에 따라. */
  const allTip = () => (docs?.can?.()
    ? '받은 서류 전체를 새 탭에서 봅니다 — 합본 차례(자문의견서 → 이력서·동의서·신분증·통장), 보면서 확인을 누를 수 있습니다. 파일을 만들거나 저장하지 않습니다'
    : '받은 서류 전체 미리보기 — 합본 차례(자문의견서 → 이력서·동의서·신분증·통장)로 이 패널에서 훑어봅니다. 파일을 만들거나 저장하지 않습니다');

  const confirmTip = p => (p.confirm ? md(p.confirm.at) + ' 확인함 — 누르면 확인을 풉니다'
    : '보내온 서류를 보고 확인했다고 표시합니다 — 확인한 위원은 완료로 보이고 행정지원에게 송부할 수 있습니다. 새 회신으로 서류가 바뀌면 다시 확인해야 합니다'
      + (p.confirmStale ? '\n앞서 확인한 뒤 서류가 바뀌었습니다' : ''));

  /** 사람의 확인을 세우거나 푼다 — 지금 받은 서류의 지문으로(consult.js confirmStamp). 돌려주는 것은 확인했는가. */
  async function setConfirm(id, address, on) {
    const item = items().find(it => it.id === id);
    const person = item?.consult && consultPeople(item).find(p => p.address === address);
    if (!person) return false;
    await sync.confirmConsult(id, address, on ? person.sign : null);
    log('mail', true, on ? '자문 서류 확인' : '자문 서류 확인 풂', { people: 1 });
    changed();
    return on;
  }

  /**
   * 서류 줄 하나를 사람이 보고 수신으로 정하거나 푼다(2026-12-20) — 그 줄의 파일(첨부)과 지금 받은 서류의 지문으로(consult.js consultPeople 이 살아 있는지 정한다).
   * 돌려주는 것은 정했는가. 서류 탭 머리의 확인도 포트로 여기에 온다(docstab.js).
   */
  async function setRowConfirm(id, address, label, on) {
    const item = items().find(it => it.id === id);
    const person = item?.consult && consultPeople(item).find(p => p.address === address);
    const row = person?.rows.find(r => r.label === label);
    if (!row) return false;
    await sync.confirmConsultRow(id, address, label, on ? { name: row.name, file: row.origin || null, stamp: person.sign } : null);
    log('mail', true, on ? '자문 서류 줄 확인' : '자문 서류 줄 확인 풂', { people: 1 });
    changed();
    return on;
  }

  /** 서류 줄의 파일 하나를 내려받는다 — 미리보기와 같은 파일(늦게 받은 판). 찾지 못하면 알림 줄에. */
  async function saveRow(id, address, k) {
    const item = items().find(it => it.id === id);
    const person = item?.consult && consultPeople(item).find(p => p.address === address);
    const row = person?.rows[k];
    if (!row?.name || typeof download !== 'function') return;
    const found = await fileOfRow(person, await sync.files(id), row.name).catch(() => null);
    if (!found) {
      notices.set(id, { text: row.name + ' — 받아 둔 회신 첨부에서 이 파일을 찾지 못했습니다. 새로고침한 뒤 다시 누르세요.', failed: true });
      if (current()?.id === id) paintStatus(current());
      return;
    }
    await download({ name: found.file.name, bytes: found.file.bytes, mime: 'application/octet-stream' }, id);
  }

  /** 받을 곳 키 → 표시 상태(consult.js consultStates) — 받을 곳 표의 상태 칸과 목록의 위원 칩이 쓴다. */
  const states = item => consultStates(item, {
    checking: p => running.has(who(item.id, p)),
    failed: p => failed.has(keyOf(item.id, p)),
  });

  /** 메일 id 의 위원(주소들, 없으면 첨부가 있는 모두)을 검사한다. auto 는 회신이 들어와 저절로 도는 차례. */
  async function run(id, pick = null, auto = false) {
    const item = items().find(it => it.id === id);
    if (!item?.consult || lock.active) return;
    const people = consultPeople(item).filter(p => readable(p) && (!pick || pick.includes(p.address)));
    if (!people.length) return;
    lock.active = id;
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
            // 앞선 결과 — 그때 수신이던 서류는 이번에 찾지 못해도 그 파일이 남아 있으면 수신 그대로(consult.js carried, 나눠 받기).
            const prior = (latest().consult.review?.people || []).find(p => p?.address === person.address) || null;
            const result = await checkConsult(person, files, { readText, ask, now, prior });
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
      lock.active = '';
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
      if (lock.active) return;
      for (const it of items()) {
        if (!it?.consult || it.closed) continue;
        const due = consultPeople(it).filter(p => readable(p) && !p.result && !tried.has(keyOf(it.id, p)));
        if (due.length) {
          run(it.id, due.map(p => p.address), true);
          return;
        }
      }
    }, 0);
  }

  /**
   * 위원 한 사람의 회신 서류를 두 PDF(전문가자문의견서_성명_소속 · 전문가개인정보_성명_소속)로 합쳐 새 탭에 연다. 이 PC 에서만 읽고 만든다.
   * 성명·소속은 자문 카드의 위원(bundle.expert) — 없으면 받는 사람 이름(주소면 @ 앞)만.
   */
  async function makeBundle(id, address) {
    const item = items().find(it => it.id === id);
    const person = item?.consult && consultPeople(item).find(p => p.address === address);
    if (!person || !readable(person) || bundling.has(who(id, person))) return;
    const key = who(id, person);
    const open = files => { for (const f of files) openFile(f, id); };
    // 같은 회신으로 이미 만든 합본은 다시 만들지 않고 연다.
    const kept = made.get(key);
    if (kept?.stamp === person.stamp && kept.files.length) {
      open(kept.files);
      return;
    }
    bundling.add(key);
    changed();
    const show = (text, bad = false) => {
      notices.set(id, { text, failed: bad });
      if (current()?.id === id) paintStatus(current());
    };
    const label = String(person.label || '').includes('@') ? '' : String(person.label || '').trim();
    let count = 0;
    try {
      const files = await sync.files(id);
      const expert = await Promise.resolve(bundle.expert?.(address)).catch(() => null);
      const name = expert?.name || label || address.split('@')[0];
      show(name + ' — 서류를 PDF 로 합치고 있습니다…');
      const { outputs, skipped } = await buildBundles(person, files, { ...bundle, who: { name, org: expert?.org || '' }, progress: text => show(name + ' — ' + text) });
      if (!outputs.length) {
        show(name + ' — 합칠 자문의견서·개인 서류를 찾지 못했습니다. 첨부 이름을 확인하세요.', true);
        return;
      }
      for (const f of kept?.files || []) URL.revokeObjectURL(f.url);
      const pdfs = outputs.map(o => ({ name: o.name, bytes: o.bytes, url: pdfUrl(o.bytes), parts: o.parts }));
      made.set(key, { stamp: person.stamp, files: pdfs });
      count = pdfs.length;
      open(pdfs);
      show(outputs.map(o => o.name + '(' + o.parts.length + '개)').join(' · ') + ' 열기'
        + (outputs.some(o => o.converted) ? ' · Word 파일 ' + outputs.reduce((n, o) => n + o.converted, 0) + '개는 이 PC 의 Word 로 PDF 로 바꿨습니다' : '')
        + (skipped.length ? ' · 합치지 못한 파일: ' + skipped.join(', ') : '')
        + (expert?.org ? '' : ' · 자문 카드에서 소속을 찾지 못해 성명까지만 붙였습니다'));
    } catch (err) {
      show((label || address.split('@')[0]) + ' — 합본을 만들지 못했습니다. ' + String(err?.message || err).slice(0, 200), true);
    } finally {
      bundling.delete(key);
      log('mail', count > 0, '자문 서류 합본', { files: count });
      changed();
    }
  }

  /** 합본 하나를 새 탭(브라우저의 PDF 보기)에 연다. 탭을 열 수 없으면 내려받는다. */
  function openFile(f, id) {
    const save = () => download({ name: f.name, bytes: f.bytes, mime: 'application/pdf' }, id);
    if (typeof openTab === 'function') Promise.resolve(openTab(f.url)).catch(save);
    else save();
  }

  /** 위원의 보이는 이름 — 패널의 nameOf(성명(소속)), 없으면 받는 사람 이름(주소면 @ 앞). */
  function personName(item, person) {
    const e = (item.expect || []).find(x => String(x.addresses?.[0] || '').trim().toLowerCase() === person.address);
    const shown = e && typeof nameOf === 'function' ? nameOf(item, e) : person.label;
    return String(shown || '').includes('@') || !shown ? person.address.split('@')[0] : shown;
  }

  /** 회신 id → 받은 때({ at, text }) — 같은 이름의 판을 늦게 받은 것부터 세우고 받은 때를 적는다. */
  const receivedOf = item => src => {
    const r = (item.replies || []).find(x => x.id === src);
    return r ? { at: Date.parse(r.receivedAt) || 0, text: r.receivedAt ? fmtTime(r.receivedAt) : '' } : null;
  };

  /** 다시 그려졌으면 같은 자리의 단추를 찾아 초점을 돌린다. */
  const refind = (button, selector) => () => (button?.isConnected ? button : list.querySelector(selector));

  /**
   * 서류 줄의 파일 하나를 미리 본다 — 검사가 짚은 이름(row.name)의 파일을 회신 첨부(ZIP 안까지)에서 찾아 그 파일만. Word 에 같은 이름의 PDF 짝이 있으면 PDF 로 보인다.
   * 여러 회신에서 같은 이름으로 받은 다른 파일이면 모두를 늦게 받은 것부터(newestFirst). 확장 안이면 브라우저 탭(docstab.js — 2026-12-20 사용자 지정: "탭에서 미리 보기 해주고"),
   * 탭을 열 수 없으면 미리보기 덮개. 둘 다 머리에 그 서류 줄의 확인.
   */
  function previewRow(id, address, k, button) {
    const item = items().find(it => it.id === id);
    const people = item?.consult ? consultPeople(item) : [];
    const person = people.find(p => p.address === address);
    const row = person?.rows[k];
    if (!row?.name || !readable(person)) return;
    if (docs?.can?.()) {
      docs.open({ id, address, title: personName(item, person), label: row.label })
        .then(ok => { if (!ok) overlayRow(id, address, k, button); })
        .catch(e => {
          notices.set(id, { text: '서류 탭을 열지 못해 이 패널에서 보입니다 — ' + String(e?.message || e).slice(0, 120), failed: true });
          if (current()?.id === id) paintStatus(current());
          overlayRow(id, address, k, button);
        });
      return;
    }
    overlayRow(id, address, k, button);
  }

  /** 서류 줄의 파일 하나를 패널 덮개에서(탭을 열 수 없을 때) — 머리에 그 서류 줄의 확인(rowAct). */
  function overlayRow(id, address, k, button) {
    const item = items().find(it => it.id === id);
    const people = item?.consult ? consultPeople(item) : [];
    const i = people.findIndex(p => p.address === address);
    const person = people[i];
    const row = person?.rows[k];
    if (!preview || !row?.name || !readable(person)) return;
    const label = row.label;
    const nowRow = () => {
      const it = items().find(x => x.id === id);
      const p = it?.consult && consultPeople(it).find(x => x.address === address);
      return { it, p, row: p?.rows.find(r => r.label === label) || null };
    };
    preview.open({
      owner: id, title: row.name, sub: personName(item, person) + ' · ' + row.label, trigger: refind(button, `[data-preview="${i}:${k}"]`),
      // 덮개 머리에서는 '이 서류 확인'(줄의 단추는 '확인') — 서류 탭(docstab.js)과 같은 글자.
      action: rowConfirmable(item, person, row) ? {
        ...headAct(row),
        run: async () => {
          await setRowConfirm(id, address, label, !nowRow().row?.manual);
          const now = nowRow();
          return now.row && rowConfirmable(now.it, now.p, now.row) ? headAct(now.row) : null;
        },
      } : null,
      load: async () => {
        const found = await fileOfRow(person, await sync.files(id), row.name);
        if (!found) return { notes: ['받아 둔 회신 첨부에서 이 파일을 찾지 못했습니다 — 새로고침한 뒤 다시 누르세요.'] };
        const shown = found.versions.map(({ file, twin }) => (twin ? { ...twin, note: '같은 이름의 PDF 를 보입니다 — Word 원본은 글·표·그림만 볼 수 있습니다.' } : file));
        return { groups: [{ files: newestFirst(shown, receivedOf(item)) }] };
      },
    });
  }

  /**
   * 위원의 받은 서류 전체를 합본 차례로 본다(consultbundle.js previewGroups) — 파일을 만들거나 저장하지 않는다. 확장 안이면 브라우저 탭(docstab.js — 2026-12-20 사용자 지정:
   * "보내온 전체 서류는 열린 탭에서 보면 될듯"), 탭을 열 수 없으면 미리보기 덮개.
   */
  function previewAll(id, address, button) {
    const item = items().find(it => it.id === id);
    const people = item?.consult ? consultPeople(item) : [];
    const i = people.findIndex(p => p.address === address);
    const person = people[i];
    if (!person || !readable(person)) return;
    if (docs?.can?.()) {
      docs.open({ id, address, title: personName(item, person) })
        .then(ok => { if (!ok) overlayAll(id, address, button); })
        .catch(e => {
          notices.set(id, { text: '서류 탭을 열지 못해 이 패널에서 보입니다 — ' + String(e?.message || e).slice(0, 120), failed: true });
          if (current()?.id === id) paintStatus(current());
          overlayAll(id, address, button);
        });
      return;
    }
    overlayAll(id, address, button);
  }

  /** 받은 서류 전체를 패널 덮개에서(탭을 열 수 없을 때) — 머리에 확인 단추. */
  function overlayAll(id, address, button) {
    const item = items().find(it => it.id === id);
    const people = item?.consult ? consultPeople(item) : [];
    const i = people.findIndex(p => p.address === address);
    const person = people[i];
    if (!preview || !person || !readable(person)) return;
    // 머리의 확인 단추(2026-12-19 — 보면서 확인한다). 누를 때마다 지금 장부로 다시 정한다.
    const act = on => ({ label: on ? '확인함 ✓' : '확인', pressed: on, title: on ? '확인함 — 누르면 확인을 풉니다' : '보내온 서류를 보고 확인했다고 표시합니다 — 확인한 위원만 행정지원에게 송부할 수 있습니다' });
    preview.open({
      owner: id, title: personName(item, person) + ' — 받은 서류 전체', sub: '합본 차례 · 저장하지 않고 이 패널에서만 봅니다',
      trigger: typeof button === 'function' ? button : refind(button, `[data-preview-all="${i}"]`),
      load: async () => previewGroups(person, await sync.files(id), { received: receivedOf(item) }),
      action: { ...act(!!person.confirm), run: async () => act(await setConfirm(id, address, !(consultPeople(items().find(it => it.id === id)).find(p => p.address === address)?.confirm))) },
    });
  }

  /** 이 메일의 서류를 검사하거나 합본을 만드는 중인가 — 그동안은 완료(파일 지우기)를 받지 않는다. */
  const busy = id => lock.active === id || [...bundling].some(k => k.startsWith(id + '\u0001'));

  /** 이 메일에서 만든 합본을 버린다(완료). 버린 파일 수를 돌려준다. */
  function forget(id) {
    let n = 0;
    for (const [k, v] of [...made]) {
      if (!k.startsWith(id + '\u0001')) continue;
      for (const f of v.files) URL.revokeObjectURL(f.url);
      n += v.files.length;
      made.delete(k);
    }
    notices.delete(id);
    return n;
  }

  go.addEventListener('click', () => {
    const it = current();
    if (it) run(it.id);
  });
  list.addEventListener('click', event => {
    const rowConfirm = event.target.closest('[data-row-confirm]');
    if (rowConfirm) {
      event.preventDefault();
      const it = current();
      if (!it || rowConfirm.disabled) return;
      const [i, k] = rowConfirm.dataset.rowConfirm.split(':').map(Number);
      const person = consultPeople(it)[i];
      const row = person?.rows[k];
      if (!row) return;
      rowConfirm.disabled = true;
      setRowConfirm(it.id, person.address, row.label, !row.manual).finally(() => { rowConfirm.disabled = false; });
      return;
    }
    const acted = event.target.closest('[data-confirm], [data-save-all], [data-handoff], [data-save-row]');
    if (acted) {
      event.preventDefault();
      const it = current();
      if (!it || acted.disabled) return;
      const at = acted.dataset.saveRow ? acted.dataset.saveRow.split(':').map(Number) : null;
      const person = consultPeople(it)[at ? at[0] : Number(acted.dataset.confirm ?? acted.dataset.saveAll ?? acted.dataset.handoff)];
      if (!person) return;
      if (at) saveRow(it.id, person.address, at[1]);
      else if (acted.dataset.confirm != null) {
        acted.disabled = true;
        setConfirm(it.id, person.address, !person.confirm).finally(() => { acted.disabled = false; });
      } else if (acted.dataset.saveAll != null) saveAll(it.id, person.address, acted);
      else handoff(it.id, person.address, acted);
      return;
    }
    const look = event.target.closest('[data-preview], [data-preview-all]');
    if (look) {
      // 요약 줄의 아이콘은 서류 목록을 펼치거나 접지 않는다.
      event.preventDefault();
      const it = current();
      if (!it) return;
      if (look.dataset.previewAll != null) {
        const person = consultPeople(it)[Number(look.dataset.previewAll)];
        if (person) previewAll(it.id, person.address, look);
      } else {
        const [i, k] = look.dataset.preview.split(':').map(Number);
        const person = consultPeople(it)[i];
        if (person) previewRow(it.id, person.address, k, look);
      }
      return;
    }
    const pick = event.target.closest('[data-view], [data-save]');
    if (pick) {
      const it = current();
      const [i, j] = (pick.dataset.view || pick.dataset.save).split(':').map(Number);
      const person = it && consultPeople(it)[i];
      const f = person && made.get(who(it.id, person))?.files[j];
      if (f && pick.dataset.view != null) openFile(f, it.id);
      else if (f) download({ name: f.name, bytes: f.bytes, mime: 'application/pdf' }, it.id);
      return;
    }
    const m = event.target.closest('[data-bundle]');
    if (m) {
      event.preventDefault();
      const it = current();
      const person = it && consultPeople(it)[Number(m.dataset.bundle)];
      if (person && !m.disabled) makeBundle(it.id, person.address);
      return;
    }
    const b = event.target.closest('[data-check]');
    const it = b && current();
    const person = it && consultPeople(it)[Number(b.dataset.check)];
    if (person) run(it.id, [person.address]);
  });
  /** 목록(묶음 카드의 위원 줄)에서 그 위원의 받은 서류 전체를 연다 — 탭(또는 덮개) 머리의 확인 단추까지(2026-12-19 · 12-20). trigger 는 덮개를 닫을 때 초점을 돌릴 단추(또는 그것을 찾는 함수). */
  const previewPerson = (id, address, trigger) => previewAll(id, address, trigger);

  return { paint, states, auto: schedule, busy, forget, previewPerson, setConfirm, setRowConfirm };
}
