// 메일 상세의 자문 서류 확인. 회신 첨부가 들어오면 바로 검사하고(2026-12-16 사용자 지정: "검사는 수신하면 바로 진행하도록 해줘"),
// 단추(Claude로 서류 확인 · 이 위원만 확인)는 다시 검사할 때 쓴다. 검사를 시작한 시점의 첨부만 위원별로 읽는다.
import { checkConsult, consultPeople, consultStates } from './consult.js';
import { buildBundles, fileOfRow, newestFirst, previewGroups } from './consultbundle.js';
import { linkFailLine, linkFailsOf, linkNameTest } from './links.js';

const labels = { received: '수신', review: '확인 필요', unreadable: '판독 불가', missing: '미수신', ready: '검사 전', waiting: '회신 대기' };
const who = (id, p) => id + '\u0001' + p.address;
const keyOf = (id, p) => who(id, p) + '\u0001' + p.stamp;
/** 읽을 첨부가 있는 위원인가 — 완료할 때 지운 첨부(gone)는 읽을 수 없다. */
const readable = p => p.attachments.some(a => !a.gone);

/**
 * bundle 은 자문 서류 합본(consultbundle.js)에 꽂을 것 — { buildPdf, toPdf(워드 → PDF), expert(주소 → { name, org }) }. download 는 패널의 내려받기({ name, bytes, mime }),
 * openTab 은 새 탭 열기(url). bundle·download 가 없으면 합본 단추를 그리지 않는다.
 * preview 는 미리보기 덮개(preview.js createPreview) — 있으면 서류 줄의 파일 이름이 그 파일의 미리보기, 요약 줄의 눈 아이콘이 받은 서류 전체의 미리보기다.
 * nameOf(item, 받을 곳) 은 덮개 제목에 쓸 위원의 보이는 이름(panel.js nameOf — 성명(소속)).
 */
export function createConsultView({ root, list, esc, fmtTime, sync, items, current, changed, log, readText, ask, now, download = null, openTab = null, bundle = null, icon = () => '', lock = { active: '' }, preview = null, nameOf = null }) {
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
    const opened = new Set(lastId === item.id ? [...list.querySelectorAll('details[open]')].map(d => d.dataset.who) : []);
    lastId = item.id;
    if (!item.consult) return new Map();
    const people = consultPeople(item);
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
      // 파일 이름(눈 아이콘과 함께)이 그 파일의 미리보기 단추다(2026-12-18 사용자 지정: "미리보기 기능을 넣어줘, 전체 합본 미리보기 각각 파일 미리 보기.") — 한 파일이 여러 서류에 걸치면 같은 파일을 연다.
      const viewable = !!preview && readable(p);
      const fileOf = (row, k) => viewable
        ? `<button type="button" class="mt-doc-file" data-preview="${i}:${k}" aria-label="${esc(row.name)} 미리보기" title="미리보기 — 저장하지 않고 이 패널에서 봅니다">${icon('eye')}<span>${esc(row.name)}</span></button>`
        : esc(row.name);
      const tail = row => [row.link ? '링크' : '', row.at ? fmtTime(row.at) + ' 회신' : '', row.note].filter(Boolean).join(' · ');
      const sub = (row, k) => row.name || tail(row) ? `<small>${row.name ? fileOf(row, k) : ''}${row.name && tail(row) ? ' · ' : ''}${esc(tail(row))}</small>` : '';
      const rows = p.rows.map((row, k) => `<li><span>${esc(row.label)}${sub(row, k)}</span>`
        + `<span class="mt-chip ${row.state}">${labels[row.state]}</span></li>`).join('');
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
      // 받은 서류 전체 미리보기 — 합본 차례로 패널 위 덮개에서 훑어본다. 합본 PDF 를 만들지 않고 Word 도 부르지 않는다(합본 보기와 따로). 접힌 칸 밖 요약 줄, 아이콘만.
      const viewAll = viewable
        ? `<button type="button" class="small ghost mt-preview-all" data-preview-all="${i}" aria-label="받은 서류 전체 미리보기" title="받은 서류 전체 미리보기 — 합본 차례(자문의견서 → 이력서·동의서·신분증·통장)로 이 패널에서 훑어봅니다. 파일을 만들거나 저장하지 않습니다">${icon('eye')}</button>` : '';
      // 만든 합본 — 접힌 칸 밖, 위원 줄에 파일마다 보기·받기.
      const done = made.get(who(item.id, p));
      const filesList = done?.stamp === p.stamp && done.files.length ? '<ul class="mt-bundle-files">' + done.files.map((f, j) => `<li><span class="mt-bundle-name">${esc(f.name)}<small>서류 ${f.parts.length}개</small></span>`
        + `<span class="mt-bundle-acts"><button type="button" class="small ghost" data-view="${i}:${j}">보기</button><button type="button" class="small ghost" data-save="${i}:${j}">받기</button></span></li>`).join('') + '</ul>' : '';
      const details = `<details data-who="${esc(p.address)}"${opened.has(p.address) ? ' open' : ''}><summary><span class="mt-doc-label">자문 서류</span>`
        + `<span class="mt-badge${p.received === p.rows.length ? ' done' : ''}">${p.received}/${p.rows.length}</span>`
        + (p.stale ? '<span class="mt-stale">재확인 필요</span>' : '') + viewAll + merge + '</summary>'
        + (caption ? `<div class="mt-check-meta">${esc(caption)}${button}</div>` : '')
        + `<ul class="mt-docs">${rows}</ul>`
        + (warnings ? `<ul class="mt-check-warnings">${warnings}</ul>` : '') + '</details>' + (linkFails.get(p.address) || '') + filesList;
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
   * 여러 회신에서 같은 이름으로 받은 다른 파일이면 모두를 늦게 받은 것부터(newestFirst).
   */
  function previewRow(id, address, k, button) {
    const item = items().find(it => it.id === id);
    const people = item?.consult ? consultPeople(item) : [];
    const i = people.findIndex(p => p.address === address);
    const person = people[i];
    const row = person?.rows[k];
    if (!preview || !row?.name || !readable(person)) return;
    preview.open({
      owner: id, title: row.name, sub: personName(item, person) + ' · ' + row.label, trigger: refind(button, `[data-preview="${i}:${k}"]`),
      load: async () => {
        const found = await fileOfRow(person, await sync.files(id), row.name);
        if (!found) return { notes: ['받아 둔 회신 첨부에서 이 파일을 찾지 못했습니다 — 새로고침한 뒤 다시 누르세요.'] };
        const shown = found.versions.map(({ file, twin }) => (twin ? { ...twin, note: '같은 이름의 PDF 를 보입니다 — Word 원본은 글·표·그림만 볼 수 있습니다.' } : file));
        return { groups: [{ files: newestFirst(shown, receivedOf(item)) }] };
      },
    });
  }

  /** 위원의 받은 서류 전체를 합본 차례로 미리 본다(consultbundle.js previewGroups) — 파일을 만들거나 저장하지 않는다. */
  function previewAll(id, address, button) {
    const item = items().find(it => it.id === id);
    const people = item?.consult ? consultPeople(item) : [];
    const i = people.findIndex(p => p.address === address);
    const person = people[i];
    if (!preview || !person || !readable(person)) return;
    preview.open({
      owner: id, title: personName(item, person) + ' — 받은 서류 전체', sub: '합본 차례 · 저장하지 않고 이 패널에서만 봅니다',
      trigger: refind(button, `[data-preview-all="${i}"]`),
      load: async () => previewGroups(person, await sync.files(id), { received: receivedOf(item) }),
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
  return { paint, states, auto: schedule, busy, forget };
}
