// 메일 수신(회신 추적)의 오케스트레이션 — 등록(보낸 메일 → 항목)·갱신(받은 메일 → 회신 잇기)·수동 조작·병합 호출을 한 줄로 부른다.
//
// 2026-10-15 사용자 지정: "mcp 를 이용해야하고.. 내가 보낸 메일에서 받는사람 참조자 또는 메일주소가 도메인이 같은 경우 이를 식별해서 등록 해줍니다
// … 메일 내용과 첨부파일을 한 곳에 관리해 줍니다. docx 파일이나 excel 양식으로 작성을 요청한 경우 받아서 병합까지".
// 그래서 등록은 보낸 메일의 상세(To·CC·대화 id)·본문·첨부를 받아 장부(book)에 항목을, 금고(vault)에 본문·첨부 바이트를 넣고(내 첨부의 xlsx·docx 가
// 병합 양식), 갱신은 열린 항목들의 조회 창(model.js sinceOf)으로 받은 메일을 한 번에 받아 match.js 로 잇고, **새로 이어진 회신만** 본문·첨부를 받는다.
//
// 바깥은 모두 주입한다 — outlook(mcp/outlook.js 의 createOutlook 결과), book(store/book.js), vault(store/vault.js), merge(ooxml/merge.js; 없으면 병합할 때
// 처음 import). 그래서 이 파일은 chrome·IndexedDB·fetch 를 모르고, 만들기만 해서는 아무것도 부르지 않는다(test/wiring.test.mjs 가 jsdom 에서 통째로 import).
// 등록·갱신 하나는 outlook.run(api => …) 안에서 MCP 세션 하나로 여러 도구를 부른다(세션을 열고 닫는 왕복을 줄이고 서버에 세션이 쌓이지 않게).
// refresh 는 던지지 않는다 — 오류는 장부의 lastSync 와 돌려주는 { ok:false, error:{ kind, message, authUrl? } } 로 말한다(패널이 kind 'auth' 면 "Microsoft 로그인 필요").

import { normalizeBook, normalizeSettings, normalizeConsultRequest, normalizeAsks, hasAsks, armAskAuto, mergeAsks, mailIdsOf, newItem, sinceOf, sourceOf, isoTime, timeOf, toAddr, attachmentsOf, downloadable, DAY_MS } from './model.js';
import { matchAll, matchSent, applyReplies, applySent, rescore, setExpect, addExpect, attachMail, detachMail, editExpect, keyOf, linkReply, unlinkReply, setCounted, setReview, judgeReply } from './match.js';
import { isNotice, mayMatch, mayHold, unwrapNotice } from './block.js';
import { canAccept, planAutoAccept } from './autoaccept.js';
import { bindConsults, dropRequest, findCompletedConsult, findConsultMail, hasRequest, matchesConsult, missedConsults, rememberDropped, requestKey } from './consultreg.js';
import { joinConsults } from './consultjoin.js';
import { consultPeople } from './consult.js';
import { LINK_RULES, LINK_PER_REPLY, LINK_PER_RUN, LINK_MAX_BYTES, bodyLinks, hasWants, linkWants, pickLinks, linkId, linkUrl, safeFileName, zipNames } from './links.js';

const str =(x) => (typeof x === 'string' ? x : x == null ? '' : String(x));
const uniq = (list) => [...new Set((Array.isArray(list) ? list : [list]).map(str).filter(Boolean))];

const arr = (x) => (Array.isArray(x) ? x : []);

/**
 * 오류 → { kind, message, authUrl?, tool? }. 풀이는 어댑터의 describe(outlook.describe — auth_required·토큰 획득 실패·no_authenticated_user 를 'auth' 로,
 * unknown_tool 을 'notool' 로 모은다)를 먼저 쓰고, 없을 때만 여기서 rerp/mcp.js 의 kind 와 auth_required/auth_url 만 본다.
 * authUrl 은 빈 글이면 싣지 않는다(패널이 있을 때만 로그인 창을 연다). 글로 찍으면 message 가 나온다(`${r.error}`).
 */
export function describeError(e, describe = null) {
  let d = null;
  if (typeof describe === 'function') { try { d = describe(e); } catch { d = null; } }
  if (!d || typeof d !== 'object') {
    const o = e && typeof e === 'object' ? e : {};
    const payload = o.payload && typeof o.payload === 'object' ? o.payload : {};
    const authUrl = str(o.authUrl || payload.auth_url || payload.authUrl);
    const kind0 = str(o.kind);
    d = {
      kind: (!kind0 || kind0 === 'tool') && (payload.status === 'auth_required' || authUrl) ? 'auth' : kind0 || 'error',
      message: str(o.message) || str(payload.message) || (typeof e === 'string' ? e : ''),
      authUrl,
    };
  }
  const message = str(d.message) || '알 수 없는 오류';
  const out = { kind: str(d.kind) || 'error', message };
  if (str(d.authUrl)) out.authUrl = str(d.authUrl);
  if (str(d.tool)) out.tool = str(d.tool);
  Object.defineProperty(out, 'toString', { value: () => message, enumerable: false });
  return out;
}
const fail = (kind, message, extra) => Object.assign(new Error(message), { kind }, extra || {});
/** 받을 것이 없을 때의 내려받기 결과. */
const NO_DOWNLOAD = Object.freeze({ files: [], missing: [], failed: new Set() });

/**
 * 받아 온 파일(FileContent — 메일 하나의 것)을 첨부 목록에 짝짓는다. 어댑터가 붙여 준 attachmentId 로, 없으면(옛 어댑터) 이름으로(같은 이름은 차례대로).
 * 서버의 인라인 다운로드 응답 자체에는 첨부 id 가 없다(original_name 만) — 계획 0절.
 */
function pairFiles(atts, files) {
  const out = new Map();
  const left = atts.filter(downloadable);
  for (const f of files) {
    const name = str(f?.name);
    const free = (a) => !out.has(a.id);
    const a = (f?.attachmentId && left.find((x) => free(x) && x.id === f.attachmentId))
      || left.find((x) => free(x) && x.name === name)
      || left.find((x) => free(x) && x.name.toLowerCase() === name.toLowerCase());
    if (a) out.set(a.id, f);
  }
  return out;
}

/**
 * @param {object} deps
 * @param {object} deps.outlook createOutlook(...) 결과 — probe·run·listSent·fetchDetails·fetchInbox·attachmentMeta·downloadAll·saveOnServer
 * @param {object} deps.book createBook(...) 결과 — load·update(fn)(줄 세움)
 * @param {object} deps.vault createVault(...) 결과 — putBody·putFile·getFile·bodies·files·removeItem
 * @param {object|null} [deps.merge] ooxml/merge.js 모듈({ mergeOffice, mergedName, mergeKind }). null 이면 병합할 때 import
 * @param {() => number} [deps.now]
 * @param {(ok: boolean, text: string, data?: object) => void} [deps.log] 기록 한 줄(index.js 가 logEvent('mail', …) 로 잇는다). 등록·갱신·서버에 저장·병합은
 *   패널이 결과를 받아 제 말로 기록하므로 여기서는 남기지 않는다(한 일이 두 줄이 되지 않게) — 패널이 모르는 것(지우기 뒤 금고 정리 실패)만 이 줄로.
 * @param {(url: string, hint: { text: string }) => Promise<object>} [deps.linkFetch] 회신 본문의 링크 하나를 내려받는다(links.js fetchLink 꼴의 결과 — index.js 가
 *   fetch 와 사이트 접근 권한 확인을 꽂는다). 없으면 링크를 받지 않는다.
 * @param {(url: string) => Promise<unknown>} [deps.requestAccept] 확인을 마친 인증 허용+수신 링크를 배경 탭에서 연다.
 * @param {Function} [deps.acceptLock] 여러 창이 같은 알림을 함께 처리하지 않도록 확인 시각의 갱신을 직렬화한다.
 */
export function createSync({ outlook, book, vault, merge = null, now = () => Date.now(), log = () => {}, linkFetch = null,
  requestAccept = null, acceptLock = (fn) => fn(), readConsultGroups = null, readConsultSends = null } = {}) {
  let last = normalizeBook(null);   // 마지막으로 읽거나 쓴 장부 — 패널이 동기로 그린다
  let probed = null;                // 마지막 probe 결과(도구 목록) — 갱신이 test_handler/mail_fetch_filter 를 고른다
  let running = null;               // 도는 갱신(겹쳐 부르면 같은 것을 돌려준다)
  let linking = Promise.resolve();  // 사람이 누른 링크 받기의 줄 — 완료(파일 지우기)가 기다린다
  const registering = new Map();    // 발송 직후의 조회와 메일 탭 갱신이 겹치면 같은 등록을 기다린다.

  const say = (ok, text, data) => { try { log(ok, text, data); } catch { /* 기록 실패는 일을 막지 않는다 */ } };
  async function load({ startAutoAccept = false } = {}) {
    last = normalizeBook(await book.load());
    if (readConsultGroups && last.items.some(it => it.consult)) {
      try {
        const groupOf = await readConsultGroups();
        if (typeof groupOf === 'function' && joinConsults(last, groupOf) !== last) {
          // 대기하는 동안 다른 창에서 지우거나 완료한 메일, 이미 합친 묶음은 다시 쓰지 않는다.
          await commit(cur => {
            const next = joinConsults(cur, groupOf);
            if (next === cur) return false;
            return next;
          });
        }
      } catch { /* 카드 기록을 읽거나 반영할 수 없으면 기존 장부로 계속 추적한다. */ }
    }
    // 처음 메일 탭을 열거나 갱신한 뒤에 도착한 것만 허용한다. 이전 장부·새 설치 모두 같은 기준이다.
    if (startAutoAccept && requestAccept && last.settings.autoAcceptSent && !last.autoAcceptAfter) {
      await commit((cur) => !cur.settings.autoAcceptSent || cur.autoAcceptAfter ? cur : { ...cur, autoAcceptAfter: now() });
    }
    return last;
  }
  /** 장부 고치기 — book.update 의 줄에 서서 fn(꼴 맞춘 지금 장부) → 새 장부. */
  const commit = async (fn) => (last = normalizeBook(await book.update((cur) => fn(normalizeBook(cur)))));
  /** 항목 하나 고치기. 없으면 null. */
  const updateItem = async (itemId, fn) => {
    let hit = false;
    await commit((b) => ({ ...b, items: b.items.map((it) => (it.id === itemId ? ((hit = true), fn(it)) : it)) }));
    return hit ? last.items.find((it) => it.id === itemId) || null : null;
  };
  const mergeModule = async () => merge || import('./ooxml/merge.js');
  const explain = (e) => describeError(e, typeof outlook?.describe === 'function' ? outlook.describe : null);
  const forget = (err) => { if (['offline', 'auth', 'notool', 'session', 'http'].includes(err.kind)) probed = null; };
  /**
   * 받은 메일을 대체 도구(mail_fetch_filter, 50건 한도)로 볼까 — 마지막 probe 가 test_handler 는 없고 mail_fetch_filter 는 있다고 했을 때만.
   * probe 를 안 했으면 따로 묻지 않는다(왕복 하나 아끼기) — 어댑터의 fetchInbox 가 test_handler 가 없으면 저절로 대체 도구로 간다.
   */
  const inboxFallback = () => !!(probed?.has && !probed.has.inbox && probed.has.inboxFallback);

  /** 메일 하나의 본문을 금고에. 넣었으면 true. */
  async function putBody(itemId, messageId, { subject, from, receivedAt, body }, errors) {
    if (!body || typeof body !== 'object' || body.content == null) return false;
    try {
      await vault.putBody({ itemId, messageId, subject, from, receivedAt, contentType: body.contentType === 'html' ? 'html' : 'text', content: str(body.content) });
      return true;
    } catch (e) {
      errors.push(`본문 저장 실패(${subject || messageId}): ${explain(e).message}`);
      return false;
    }
  }
  /**
   * 메일 하나의 첨부 바이트를 금고에 — 받은 것은 stored. missing("서버에 저장" 대상)은 짐작하지 않고 어댑터가 알린 것(dl.missing — 서버가 건너뛴 큰 파일)과
   * 내려받기 자체가 실패한 메일(dl.failed)의 첨부, 그리고 바이트는 왔는데 금고에 못 넣은 것(다른 길로라도 받게)만.
   */
  async function putFiles(itemId, messageId, atts, dl, errors) {
    const pairs = pairFiles(atts, arr(dl.files).filter((f) => f && f.messageId === messageId));
    const miss = new Set(arr(dl.missing).filter((m) => m && m.messageId === messageId).map((m) => str(m.attachmentId)));
    const failed = dl.failed?.has?.(messageId) === true;
    const out = [];
    for (const a of atts) {
      if (!downloadable(a)) { out.push(a); continue; }
      const f = pairs.get(a.id);
      if (!f) { out.push({ ...a, stored: false, missing: failed || miss.has(a.id) }); continue; }
      try {
        await vault.putFile({ itemId, messageId, attachmentId: a.id, name: a.name || str(f.name), contentType: str(f.contentType) || a.contentType, size: f.bytes?.byteLength ?? f.size, bytes: f.bytes });
        out.push({ ...a, stored: true, missing: false });
      } catch (e) {
        errors.push(`첨부 저장 실패(${a.name}): ${explain(e).message}`);
        out.push({ ...a, stored: false, missing: true });
      }
    }
    return out;
  }

  /**
   * 받을 첨부가 있는 메일만 한 번에 내려받는다 — 이미 받은 첨부 목록(metas)을 넘겨 어댑터가 다시 묻지 않게. → { files, missing, failed:Set<messageId> }.
   * 큰 파일은 어댑터가 missing 과 errors 둘 다로 알리므로 errors 쪽 그 줄은 버리고 한 줄로 모아 말한다(같은 말이 두 번 보이지 않게).
   * 그 한 줄은 warnings 로 간다 — 받을 길("서버에 저장")이 있는 알림이지 실패가 아니다(패널이 "오류" 로 붉게 보이지 않게, 2026-10-15 통합 때 고침).
   * 받기 자체가 실패하면(던짐) 빈 것 + failed — 등록·연결은 그대로 하고 그 첨부들은 missing 이 된다.
   */
  async function downloadFor(api, metas, errors, warnings = errors) {
    const ask = metas.filter((m) => attachmentsOf(m?.attachments).some(downloadable));
    if (!ask.length) return NO_DOWNLOAD;
    const want = ask.map((m) => m.id);
    try {
      const dl = (await api.downloadAll(want, { meta: ask })) || {};
      const missing = arr(dl.missing).filter(Boolean);
      const big = missing.map((m) => `${str(m.name)}:`);
      for (const e of arr(dl.errors)) { const s = str(e); if (s && !big.some((p) => s.startsWith(p))) errors.push(s); }
      if (missing.length) warnings.push(`큰 첨부 ${missing.length}개는 서버가 바이트를 주지 않았습니다 — "서버에 저장" 으로 받으세요: ${missing.map((m) => str(m.name)).join(', ')}`);
      return { files: arr(dl.files), missing, failed: new Set() };
    } catch (e) {
      errors.push(`첨부 받기 실패: ${explain(e).message}`);
      return { files: [], missing: [], failed: new Set(want) };
    }
  }

  /**
   * 장부에는 받았다고 적혔는데 이 PC 의 금고에 없는 본문·첨부를 Outlook 에서 받아 채운다 — 다른 PC 에서 확인한 기록만 받은 항목이다(개인 동기화의 PC 사이 맞춤,
   * 2026-12-23 사용자 지정: "메일은 각자 따로 다운받고 … 확인했는지, 수신했는지 클로드가 분석한 결과는 공유"). 장부는 고치지 않는다 — stored 가 바뀌면 검사 결과의 지문이 어긋난다.
   * 링크에서 받은 파일·넣은 파일(link:)은 동기화가 나르므로 여기서 찾지 않는다. Outlook 에 없는 것은 한 번만 묻는다. 연결이 안 되면
   * 찾는 것(what — bodies·files)이 비어 있을 때만 던진다 — 빈 파일로 검사해 '미수신' 으로 적지 않게. 원 메일의 본문은 받았다는 표시가 장부에 없어 빼고 본다.
   */
  const filling = new Map();        // itemId → 도는 채우기
  const restoring = new Map();      // 완료 후 사람이 누른 다시 불러오기
  const absent = new Set();         // Outlook 에서도 받지 못한 본문·첨부
  async function fillVault(itemId, what) {
    if (restoring.has(itemId)) return restoring.get(itemId);
    try { await (filling.get(itemId) || startFill(itemId)); } catch (e) { if (e.gaps?.[what]) throw e.cause; }
  }
  const fileKey = (id, attId) => `${id}\u0001${attId}`;
  // 자동 채우기는 완료한 메일·지운 첨부·이미 못 찾은 것을 건너뛴다. 명시적 복구는 그 제한을 풀되
  // 처음부터 받지 못한 큰 첨부, 링크와 직접 넣은 파일은 Outlook에서 찾지 않는다.
  async function vaultPlan(it, restore = false) {
    const bodies = new Set(arr(await vault.bodies(it.id)).map((b) => b.messageId));
    const files = new Set(arr(await vault.files(it.id)).map((f) => fileKey(f.messageId, f.attachmentId)));
    const gaps = new Map();
    let links = 0;
    for (const m of [it, ...it.replies, ...arr(it.followups), ...arr(it.sentReplies)]) {
      const body = (restore || m === it || m.bodyStored) && !bodies.has(m.id) && (restore || !absent.has(m.id));
      const atts = arr(m.attachments).filter((a) => {
        const key = fileKey(m.id, a.id);
        if (!a.stored || files.has(key) || !downloadable(a)) return false;
        if (a.link || a.id.startsWith('link:')) {
          if (a.gone) links++;
          return false;
        }
        return restore || (!a.gone && !absent.has(key));
      });
      if (body || atts.length) gaps.set(m.id, { m, body, atts });
    }
    return { bodies, files, gaps, links, restore };
  }

  /** 같은 메일 안에서도 파일명이 겹칠 수 있어 복구할 때는 메일·첨부 ID가 모두 맞는 바이트만 쓴다. */
  async function receiveGaps(itemId, { gaps, bodies, files, restore }) {
    const errors = [];
    if (!gaps.size) return errors;
    await outlook.run(async (api) => {
      const metas = ((await api.attachmentMeta([...gaps.keys()])) || []).filter(Boolean);
      const ask = metas.filter((m) => gaps.get(m.id)?.atts.length);
      const dl = ask.length ? (await api.downloadAll(ask.map((m) => m.id), { meta: ask })) || {} : {};
      for (const [id, { m, body, atts }] of gaps) {
        const meta = metas.find((x) => x.id === id);
        if (body) {
          const saved = await putBody(itemId, id, { subject: m.subject, from: toAddr(m.from || meta?.from), receivedAt: m.receivedAt || m.sentAt, body: meta?.body }, errors);
          if (saved) { bodies.add(id); absent.delete(id); }
          else absent.add(id);
        }
        const matched = restore ? { ...dl, files: arr(dl.files).filter((f) => f?.messageId === id && atts.some((a) => a.id === f.attachmentId)) } : dl;
        for (const a of await putFiles(itemId, id, atts, matched, errors)) {
          const key = fileKey(id, a.id);
          if (a.stored) { files.add(key); absent.delete(key); }
          else absent.add(key);
        }
      }
    });
    return errors;
  }

  function startFill(itemId) {
    const run = (async () => {
      const it = last.items.find((x) => x.id === itemId);
      if (!it || it.cleanedAt) return;
      const plan = await vaultPlan(it);
      const { gaps } = plan;
      if (!gaps.size) return;
      const lacks = { bodies: [...gaps.values()].some((g) => g.body && g.m.id !== itemId), files: [...gaps.values()].some((g) => g.atts.length) };
      const errors = await receiveGaps(itemId, plan).catch((cause) => { throw Object.assign(new Error('메일을 채우지 못했습니다'), { cause, gaps: lacks }); });
      // 받는 사이 지우거나 완료한 항목의 것은 남기지 않는다.
      const now2 = last.items.find((x) => x.id === itemId);
      if (!now2 || now2.cleanedAt) await vault.removeItem(itemId);
      say(!errors.length, `다른 PC 에서 맞춘 메일의 본문·첨부 받기: ${gaps.size}통`, errors.length ? { errors } : undefined);
    })().finally(() => filling.delete(itemId));
    filling.set(itemId, run);
    return run;
  }

  /** 완료한 항목의 원래 메일만 다시 받는다. 추적·수신·확인·송부 기록과 검사 지문(stored, missing)은 바꾸지 않는다. */
  async function restoreItem(itemId) {
    await running;
    await linking;
    await filling.get(itemId)?.catch(() => {});
    const it = (await load()).items.find((x) => x.id === itemId);
    if (!it) throw fail('notfound', '등록한 메일을 찾지 못했습니다');
    if (!it.cleanedAt && !it.restorePending) throw fail('args', '완료할 때 지운 파일이 없습니다');
    const plan = await vaultPlan(it, true);
    const { bodies, files, gaps, links } = plan;
    const before = { bodies: bodies.size, files: files.size };
    const errors = await receiveGaps(itemId, plan);
    const result = { bodies: bodies.size - before.bodies, files: files.size - before.files, missingBodies: 0, missingFiles: 0, links };
    for (const [id, g] of gaps) {
      if (g.body && !bodies.has(id)) result.missingBodies++;
      result.missingFiles += g.atts.filter((a) => !files.has(fileKey(id, a.id))).length;
    }
    const pending = !!(result.missingBodies || result.missingFiles);
    if (pending && !result.bodies && !result.files) {
      if (errors.length) throw fail('storage', errors[0]);
      return { ...result, item: it };
    }
    // 완료할 때는 받지 못했던 첨부에도 gone을 붙였다. 그런 줄은 다시 '서버에 저장' 등 원래 동작을 보인다.
    const mark = (m) => {
      if (!gaps.has(m.id) && !bodies.has(m.id)) return m; // 받는 사이 새로 이어진 회신
      return {
        ...m, bodyStored: bodies.has(m.id),
        attachments: arr(m.attachments).map((a) => a.gone && (!a.stored || files.has(fileKey(m.id, a.id))) ? { ...a, gone: false } : a),
      };
    };
    const item = await updateItem(itemId, (cur) => {
      if (cur.cleanedAt !== it.cleanedAt || cur.restoredAt !== it.restoredAt) return cur;
      return {
        ...mark(cur), cleanedAt: undefined, restoredAt: isoTime(now()), restorePending: pending,
        templates: cur.templates.map((t) => ({ ...t, stored: files.has(fileKey(itemId, t.attachmentId)) })),
        replies: cur.replies.map(mark), followups: arr(cur.followups).map(mark), sentReplies: arr(cur.sentReplies).map(mark),
      };
    }).catch(async (e) => {
      // 장부를 쓰지 못하면 '완료'로 보이는 빈 금고에 복구한 개인 서류만 남지 않게 한다.
      // 재시도 전부터 남아 있던 자료나 다시 추적해 새로 받은 회신은 지우지 않는다.
      if (it.closed && it.cleanedAt && !before.bodies && !before.files) {
        const current = (await load()).items.find((x) => x.id === itemId);
        if (!current || (current.closed && current.cleanedAt === it.cleanedAt)) await vault.removeItem(itemId);
      }
      throw e;
    });
    if (!item || item.cleanedAt) {
      await vault.removeItem(itemId);
      throw fail('changed', '다시 불러오는 중에 메일이 지워지거나 정리되었습니다');
    }
    return { ...result, item };
  }

  /**
   * 링크를 볼 회신인가 — 받을 곳에 이은 사람의 회신 가운데 **수락한 것**만(작업 지시 '받을 곳에 이어진 회신(수락한 것)' — fable·astra 와 정함 2026-12-18:
   * 확인 필요로 남은 회신의 링크로는 바깥에 닿지 않는다). 거부·메일 보안 알림·자동 회신·배달 실패·후보는 아니다. 수락하면 화면이 곧바로 그 회신을 훑게 한다(panel.js — fetchLinks).
   */
  const linkSource = (r) => r && r.kind === 'reply' && !!r.key && r.review === 'accepted' && r.via !== 'block';

  /**
   * 회신 본문의 링크를 받는다(links.js — 2026-12-18 사용자 지정: "하이퍼링크가 있으면 이름에 그런 내용이라면 다운로드 받아서 수신으로 처리 하도록 해줘").
   * 아직 훑지 않은 회신(linkScan 이 지금 판이 아닌 것 — 갱신이 새로 이은 회신과 이 기능 전에 받아 둔 회신)의 받아 둔 본문에서 그 사람이 쓴 부분의 링크를 뽑아, 그 곳에 받을 것
   * (자문 서류·받을 것·양식)과 이름이 닿는 것만 받는다(links.js pickLinks — 약한 말은 파일 이름이 있을 때만). 이름이 닿지 않는 대용량 첨부·공유 링크는 받지 않고 linkFails 에
   * 'unnamed' 로 적어 사람이 '받기' 로 받게 한다(held). 내가 보낸 메일에 있던 주소·이미 받은 주소는 받지 않는다.
   * 받은 파일은 그 회신의 첨부(id 'link:…', link:{ url, text })로 금고에 — 그래서 서류 검사·받을 것 판정·합본·ZIP 이 메일 첨부처럼 쓴다. 못 받은 것은 linkFails 에 까닭 코드와.
   * 사이트 접근 권한이 없어 못 받은 것은 다음 갱신에 다시 본다(권한을 그새 얻었으면 받고, 아니면 조용히 그대로).
   * pick 이 있으면 그 회신(replyId)의 그 주소들만 다시 받는다(사람이 누른 '다시 받기'). 닫은 항목·완료한 항목은 보지 않는다. 던지지 않는다(금고 읽기 실패는 errors).
   * → { saved, failed, held, errors }
   */
  async function scanLinks({ itemId = null, replyId = null, urls = null } = {}) {
    const out = { saved: 0, failed: 0, held: 0, errors: [] };
    if (typeof linkFetch !== 'function') return out;
    const forced = !!replyId;
    let left = forced ? LINK_PER_REPLY : LINK_PER_RUN;
    const updates = new Map();   // itemId → Map(replyId → { add, fails, tried })
    for (const it of last.items) {
      if (it.closed || it.cleanedAt || (itemId && it.id !== itemId)) continue;
      const retry = (r) => arr(r.linkFails).filter((f) => f.why === 'permission');
      const reps = it.replies.filter((r) => linkSource(r) && (forced ? r.id === replyId : r.linkScan !== LINK_RULES || retry(r).length > 0));
      if (!reps.length) continue;
      let bodies = null;
      const per = new Map();
      for (const r of reps) {
        let picks;
        let quiet = false;   // 다시 본 권한 없음이 또 권한 없음이면 세지 않는다
        if (forced && arr(urls).length) picks = arr(r.linkFails).filter((f) => urls.includes(f.url));
        else if (!forced && r.linkScan === LINK_RULES) { picks = retry(r); quiet = true; }
        else {
          // 받을 것이 아직 없거나(일반 메일은 받을 것을 나중에 정하기도 한다) 본문을 받아 두지 못했으면 훑었다고 적지 않고 다음 갱신에 다시 본다(장부만 보는 일이라 싸다).
          const wants = linkWants(it, r.key);
          if (!hasWants(wants) || !r.bodyStored) continue;
          if (!bodies) {
            try { bodies = arr(await vault.bodies(it.id)); } catch (e) { out.errors.push(`받아 둔 본문을 읽지 못했습니다: ${explain(e).message}`); break; }
          }
          const body = bodies.find((x) => x.messageId === r.id);
          if (!body) continue;   // 본문이 금고에 없으면 다음 갱신에
          const mine = new Set(mailIdsOf(it));
          const sent = bodies.filter((x) => mine.has(x.messageId)).flatMap((x) => bodyLinks(x.content, x.contentType).map((l) => l.url));
          const have = r.attachments.filter((a) => a.link).map((a) => a.link.url);
          picks = pickLinks(bodyLinks(body.content, body.contentType), wants, { skip: new Set([...sent, ...have]) });
        }
        // 이름이 닿지 않는 대용량 첨부(why 'share')는 받지 않고 '받지 않음' 줄로(사람이 누른 '받기' 는 urls 로 와서 받는다).
        const held = picks.filter((p) => p.why === 'share');
        const take = picks.filter((p) => p.why !== 'share');
        // 한 번에 받을 수를 넘으면 이 회신은 다음 갱신에(훑었다고 적지 않는다).
        if (take.length > left) continue;
        left -= take.length;
        const rec = { add: [], fails: [], tried: new Set() };
        for (const p of held) {
          rec.tried.add(p.url);
          rec.fails.push({ url: p.url, text: p.text || '', name: p.name || '', why: 'unnamed', at: isoTime(now()) });
          out.held++;
        }
        for (const p of take) {
          rec.tried.add(p.url);
          let got;
          try { got = await linkFetch(p.url, { text: p.text || '' }); } catch { got = { ok: false, why: 'network' }; }
          if (got?.ok && got.bytes?.byteLength) {
            const bytes = got.bytes instanceof Uint8Array ? got.bytes : new Uint8Array(got.bytes);
            const id = linkId(p.url);
            const name = safeFileName(got.name || p.name);
            try {
              await vault.putFile({ itemId: it.id, messageId: r.id, attachmentId: id, name, contentType: str(got.contentType), size: bytes.byteLength, bytes });
              const files = await zipNames(bytes, name);
              rec.add.push({ id, name, contentType: str(got.contentType), size: bytes.byteLength, isInline: false, stored: true, missing: false, link: { url: p.url, text: p.text || '', ...(files.length ? { files } : {}) } });
              out.saved++;
              continue;
            } catch {
              got = { ok: false, why: 'save' };
            }
          }
          const why = str(got?.why) || 'network';
          rec.fails.push({ url: p.url, text: p.text || '', name: p.name || '', why, at: isoTime(now()) });
          if (!(quiet && why === 'permission')) out.failed++;
        }
        per.set(r.id, rec);
      }
      if (per.size) updates.set(it.id, per);
    }
    if (!updates.size) return out;
    await commit((cur) => ({
      ...cur,
      items: cur.items.map((it) => {
        const per = updates.get(it.id);
        if (!per || it.cleanedAt) return it;
        return {
          ...it,
          replies: it.replies.map((r) => {
            const u = per.get(r.id);
            if (!u) return r;
            const ids = new Set(u.add.map((a) => a.id));
            const fails = [...arr(r.linkFails).filter((f) => !u.tried.has(f.url)), ...u.fails];
            const { linkFails: _old, ...rest } = r;
            return { ...rest, attachments: [...r.attachments.filter((a) => !ids.has(a.id)), ...u.add], ...(fails.length ? { linkFails: fails } : {}), linkScan: LINK_RULES };
          }),
        };
      }),
    }));
    // 받는 사이에 지웠거나 완료(파일 지우기)한 항목에 넣은 것은 치운다.
    for (const id of updates.keys()) {
      const it = last.items.find((x) => x.id === id);
      if (it && !it.cleanedAt) continue;
      try { await vault.removeItem(id); } catch { /* 남은 조각은 다음 지우기에 */ }
    }
    return out;
  }

  // 직접 발송과 '메일 보내기 완료'가 같은 메일을 가리키면 기존 항목 또는 발송 당시의 배정을 쓴다.
  async function queueConsult(book, req, lookup = null) {
    const found = lookup?.mail;
    const already = (b) => b.items.find((it) => it.consult &&
      (found ? it.id === found.id : it.consult.requestedAt === req.sentAt && matchesConsult(it, req)));
    let item = already(book);
    if (!item) {
      await commit((cur) => {
        if (cur.settings.userEmail !== req.userEmail) throw fail('account', '자문을 보낸 Outlook 계정에서 다시 확인하세요.');
        item = already(cur);
        if (item) return cur;
        if (found) {
          const waiting = arr(cur.pendingConsults).filter((r) => r.userEmail === req.userEmail && matchesConsult(found, r));
          if (waiting.length > 1) throw fail('ambiguous', '이 메일에 해당하는 자문 등록 요청이 여러 건입니다.');
          if (waiting.length) req = waiting[0];
        }
        if (hasRequest(cur, req)) return cur;
        return { ...cur, pendingConsults: [...arr(cur.pendingConsults), req] };
      });
    }
    if (item) return { ok: true, already: true, item, warnings: [] };
    const request = last.pendingConsults.find((r) => requestKey(r) === requestKey(req));
    return resumeConsult(request, true, lookup);
  }

  function resumeConsult(request, retry = false, lookup = null) {
    const key = requestKey(request);
    if (registering.has(key)) return registering.get(key);
    const run = (async () => {
      try {
        let result = await sync.register([], request, lookup);
        if (retry && result.error?.kind === 'pending') {
          await new Promise((resolve) => setTimeout(resolve, 1_000));
          result = await sync.register([], request);
        }
        const item = last.items.find((it) => it.consult?.requestedAt === request.sentAt && matchesConsult(it, request));
        if (item) return { ok: true, item, warnings: [...result.warnings, ...result.errors] };
        if (!hasRequest(last, request)) return { ok: false, pending: false, error: explain(fail('cancelled', '자문 메일 자동 등록이 취소되었습니다.')) };
        return { ok: false, pending: true, error: result.error || explain(fail('pending', '자문 메일 자동 등록을 기다리고 있습니다.')) };
      } catch (e) {
        return { ok: false, pending: true, error: explain(e) };
      }
    })().finally(() => registering.delete(key));
    registering.set(key, run);
    return run;
  }

  /**
   * 내가 뒤에 보낸 메일 찾기(2026-12-18 사용자 지정: "내가 추가로 회신한 내용이 있는지 확인할 수 있게 해줘") — 갱신과 같은 세션에서 보낸 편지함을 훑어(api.fetchSent)
   * 받을 곳의 사람에게 원 메일 뒤에 보낸 것만 항목에 잇는다(match.js matchSent — 세지 않는다). 조회 창은 받은 메일과 같되, 이 찾기 전에 훑은 항목(sentScan 없음)은
   * 보낸 때부터 한 번 더. 이미 아는 메일(원 메일·더한 메일·찾아 둔 것)은 상세를 다시 묻지 않는다. 실패는 던지지 않고 주의(errors)로 — 회신 갱신은 그대로 되고,
   * sentScan 을 세우지 않으니 다음 갱신이 같은 때부터 다시 훑는다. 어댑터에 fetchSent 가 없으면(옛 어댑터·검사의 가짜) null.
   */
  async function scanSent(api, b, items, t0, force, errors) {
    if (typeof api.fetchSent !== 'function') return null;
    const since = sinceOf({ ...b, items: b.items.map((it) => (it.sentScan ? it : { ...it, synced: false })) }, t0, { all: !!force });
    if (!since) return null;
    const known = b.items.flatMap((it) => [...mailIdsOf(it), ...(it.sentReplies || []).map((s) => s.id)]);
    try {
      const got = await api.fetchSent({ since, skip: known });
      // 어댑터는 { mails, capped, limit } — 옛 꼴(배열)도 받는다.
      const mails = (Array.isArray(got) ? got : arr(got?.mails)).filter((m) => m && m.id);
      // 보낸 편지함이 한도만큼 왔으면 빠진 메일이 있을 수 있다(서버가 정렬을 정하지 않는다 — fable 지적). 찾은 것은 쓰고 주의로 알린다.
      // sentScan 은 그대로 세운다 — 세우지 않으면 새로고침마다 같은 긴 기간을 다시 읽고 같은 주의를 되풀이한다.
      if (!Array.isArray(got) && got?.capped) errors.push(`보낸 편지함에 메일이 많아 ${Number(got.limit) > 0 ? `${Number(got.limit)}통` : '한도'}까지만 보고 내가 뒤에 보낸 회신을 찾았습니다 — 일부는 보이지 않을 수 있습니다`);
      return { found: matchSent(mails, items, { known }), byId: new Map(mails.map((m) => [m.id, m])) };
    } catch (e) {
      errors.push(`보낸 편지함을 읽지 못해 내가 뒤에 보낸 메일은 다음 새로고침에 찾습니다: ${explain(e).message}`);
      return null;
    }
  }

  /** 보낸 직후의 등록을 놓쳤거나 다른 PC에서 보낸 자문을 카드의 발송 기록으로 등록 대기에 넣는다. */
  async function queueMissed() {
    if (!readConsultSends) return;
    try {
      const sends = await readConsultSends();
      if (!missedConsults(last, sends, now()).length) return;
      await commit((cur) => {
        const missed = missedConsults(cur, sends, now());
        return missed.length ? { ...cur, pendingConsults: [...arr(cur.pendingConsults), ...missed] } : false;
      });
    } catch { /* 카드 기록을 읽지 못해도 이미 추적하는 메일은 갱신한다. */ }
  }

  async function doRefresh({ force = false } = {}) {
    const t0 = now();
    try {
      await load({ startAutoAccept: true });
      await queueMissed();
      const { pendingConsults = [] } = last;
      const errors = [];
      let registrationError;
      for (const request of pendingConsults) {
        const result = await resumeConsult(request);
        if (result.ok) errors.push(...result.warnings);
        else if (result.pending) {
          if (['pending', 'ambiguous', 'account'].includes(result.error.kind)) errors.push(result.error.message);
          else {
            registrationError ||= result.error;
            errors.push('자문 메일 등록을 완료하지 못했습니다. 메일 탭에서 다시 새로고침하세요.');
          }
        }
      }
      const b = last;
      const tracking = sinceOf(b, t0, { all: !!force });
      const auto = requestAccept && b.settings.autoAcceptSent && b.autoAcceptAfter > 0 && b.autoAcceptAfter < t0;
      const after = auto && Math.max(b.autoAcceptAfter, t0 - b.settings.windowDays * DAY_MS);
      const since = auto && (!tracking || after < timeOf(tracking)) ? isoTime(after) : tracking;
      if (!since) {
        if (registrationError) throw registrationError;
        // 기다리는 항목이 없으면 조회하지 않는다(계획 4절 6) — 시각만 남겨 탭을 열 때마다 다시 오지 않게.
        await commit((cur) => ({ ...cur, lastSync: { at: t0, ok: true, error: errors.join(' · '), fetched: 0, linked: 0, kind: '' } }));
        return { ok: true, fetched: 0, linked: 0, at: t0, ...(errors.length ? { warnings: errors } : { idle: true }) };
      }
      const me = b.me;
      // 닫지 않은 항목 모두에 대 본다(완료 뒤 온 회신도 붙게). 이미 이은 id 는 닫힌 항목 것까지 건너뛴다.
      const items = tracking ? b.items.filter((it) => !it.closed) : [];
      // 받을 것을 정한 메일도 자문처럼 끝내기 전까지 훑는다(파일을 나중에 따로 보낸다 — model.js sinceOf 와 같은 조건).
      const scanned = new Set(items.filter((it) => force || it.consult || hasAsks(it) || !it.status.done).map((it) => it.id));
      const known = new Set(b.items.flatMap((it) => it.replies.map((r) => r.id)));
      const fallback = inboxFallback();
      const got = await outlook.run(async (api) => {
        // 어댑터가 임시보관·나(excludeFrom)를 이미 거르지만 옛 서버·대체 도구에도 같게 한 번 더(내 메일은 classify 가 self 로도 버린다).
        const inbox = await api.fetchInbox({ since, top: 500, excludeFrom: !auto && me ? [me] : [], useHeaders: b.settings.useHeaders, fallback,
          ...(auto ? { withStatus: true } : {}) });
        const all = Array.isArray(inbox) ? inbox : arr(inbox?.mails);
        const raw = auto && me ? all.filter((m) => toAddr(m?.from).address !== me) : all;
        // 메일 보안(block@krs.co.kr)이 붙잡아 둔 외부 메일은 받은 편지함에 없고 인증 요청 알림만 온다 — 원 제목이 기다리는 항목과 닿는 알림만 본문을 받아
        // 원 메일(보낸 사람·제목)로 풀어 같이 잇는다(block.js, 2026-10-16 사용자 지정). 자문은 제목이 달라도 받아 위원이 보낸 것인지 본다(2026-12-16 사용자 지정). 본문이 안 오면 아래 첨부 목록처럼 이번 갱신을 접는다.
        const notices = raw.filter((m) => m && !known.has(m.id) && isNotice(m) && (mayMatch(m, items) || mayHold(m, items)));
        const noticeMetas = notices.length ? ((await api.attachmentMeta(notices.map((m) => m.id))) || []).filter(Boolean) : [];
        const noticeBy = new Map(noticeMetas.map((m) => [m.id, m]));
        const mails = noticeBy.size ? raw.map((m) => (m && noticeBy.has(m.id) ? unwrapNotice(m, noticeBy.get(m.id).body) || m : m)) : raw;
        // 설정 requireAccept 면 새 회신을 세지 않고(확인 필요로만) 사람의 수락을 기다린다.
        const { linked, unmatched } = matchAll(mails.filter((m) => m && m.isDraft !== true), items, { me, known, autoCount: !b.settings.requireAccept });
        // 내가 뒤에 보낸 메일 — 같은 세션에서(실패는 주의로만). 이번에 새로 이은 회신도 대 본다 — 새 대화로 온 회신에 제목을 바꿔 답한 것을
        // 같은 새로고침에서 놓치지 않게(astra 지적). 장부는 고치지 않고 견주기에만 잠깐 합친다.
        const freshBy = new Map();
        for (const l of linked) freshBy.set(l.itemId, [...(freshBy.get(l.itemId) || []), l.reply]);
        const withFresh = freshBy.size ? items.map((it) => (freshBy.has(it.id) ? { ...it, replies: [...it.replies, ...freshBy.get(it.id)] } : it)) : items;
        const mine = tracking ? await scanSent(api, b, withFresh, t0, force, errors) : null;
        // 조회가 잘리면 원 메일을 놓칠 수 있으므로 인증하지 않는다. 자동 인증 문제는 일반 회신 조회를 막지 않는다.
        let plan = [];
        if (auto) {
          try {
            // 강제 새로고침이 오래된 회신까지 찾느라 한도에 닿았으면 새 알림을 볼 기간만 좁혀 다시 확인한다.
            let check = inbox;
            if (check?.incomplete && since < isoTime(after)) check = await api.fetchInbox({ since: isoTime(after), fallback, withStatus: true });
            if (check?.incomplete || (Array.isArray(check) && check.length >= (fallback ? 50 : 500))) {
              errors.push('메일을 일부만 읽어 자동 인증을 건너뛰었습니다. 보안 알림을 확인하세요.');
            } else plan = await planAutoAccept(api, b, Array.isArray(check) ? check : check.mails, noticeBy, t0);
          } catch {
            errors.push('자동 인증에 필요한 메일을 대조하지 못했습니다. 보안 알림을 확인하세요.');
          }
        }
        if (!linked.length) return { fetched: mails.length, linked, unmatched, metas: [], dl: NO_DOWNLOAD, mine, plan };
        // 본문·첨부 목록이 안 오면 이번 갱신을 접는다 — syncedUntil 이 그대로라 다음 갱신이 같은 메일을 다시 잇는다. 알림은 위에서 받은 것을 쓴다.
        const ask = linked.map((l) => l.reply.id).filter((id) => !noticeBy.has(id));
        const metas = [
          ...linked.map((l) => noticeBy.get(l.reply.id)).filter(Boolean),
          ...(ask.length ? ((await api.attachmentMeta(ask)) || []).filter(Boolean) : []),
        ];
        const dl = await downloadFor(api, metas, errors);
        return { fetched: mails.length, linked, unmatched, metas, dl, mine, plan };
      });
      const metaBy = new Map(got.metas.map((m) => [m.id, m]));
      const byItem = new Map();
      for (const { itemId, reply } of got.linked) {
        const m = metaBy.get(reply.id);
        let next = reply;
        if (m) {
          const atts = attachmentsOf(m.attachments).map((a) => ({ ...a, stored: false, missing: false }));
          const bodyStored = await putBody(itemId, reply.id, { subject: reply.subject, from: reply.from, receivedAt: reply.receivedAt, body: m.body }, errors);
          next = { ...reply, attachments: await putFiles(itemId, reply.id, atts, got.dl, errors), bodyStored, hasAttachments: reply.hasAttachments || atts.length > 0 };
        }
        if (!byItem.has(itemId)) byItem.set(itemId, []);
        byItem.get(itemId).push(next);
      }
      // 내가 뒤에 보낸 메일 — 본문은 상세에 와 있어 금고에 넣고(본문 보기), 첨부는 받지 않는다(내가 보낸 파일이다).
      const sentBy = new Map();
      for (const { itemId, sent } of got.mine?.found || []) {
        const m = got.mine.byId.get(sent.id);
        const bodyStored = m ? await putBody(itemId, sent.id, { subject: m.subject, from: m.from, receivedAt: m.sentAt || m.receivedAt, body: m.body }, errors) : false;
        if (!sentBy.has(itemId)) sentBy.set(itemId, []);
        sentBy.get(itemId).push({ ...sent, bodyStored });
      }
      // 확인 시각을 먼저 저장한다. 여러 창에서 같은 알림을 읽어도 먼저 저장한 창만 한 번 요청한다.
      let claimed = false;
      const saveRefresh = () => commit((cur) => {
        claimed = auto && cur.settings.autoAcceptSent && cur.autoAcceptAfter === b.autoAcceptAfter &&
          cur.settings.mcpUrl === b.settings.mcpUrl && cur.settings.userEmail === b.settings.userEmail;
        const updated = cur.items.map((it) => {
          if (!tracking) return it;
          let x = byItem.has(it.id) ? applyReplies(it, byItem.get(it.id)) : it;
          // 이은 메일은 다시 잇지 않으므로 장부에 남은 후보를 지금 규칙으로 다시 견준다(제목 머리표 규칙이 바뀐 뒤의 "[RE][원 제목]" 후보 — match.js rescore).
          if (!x.closed) x = rescore(x, { me, autoCount: !cur.settings.requireAccept });
          if (scanned.has(it.id) && !x.synced) x = { ...x, synced: true, ...(x.consult ? { heldScan: true, fileScan: true } : {}) };
          if (sentBy.has(it.id)) x = applySent(x, sentBy.get(it.id));
          if (got.mine && scanned.has(it.id) && !x.sentScan) x = { ...x, sentScan: true };
          return x;
        });
        return {
          ...cur, items: updated,
          ...(tracking ? { syncedUntil: isoTime(t0) } : {}),
          ...(claimed ? { autoAcceptAfter: t0 } : {}),
          lastSync: { at: t0, ok: true, error: errors.join(' · '), fetched: got.fetched, linked: got.linked.length, kind: '' },
        };
      });
      if (auto) await acceptLock(saveRefresh);
      else await saveRefresh();
      let requested = 0;
      if (claimed) for (const n of got.plan) {
        try {
          const current = await load();
          if (current.autoAcceptAfter !== t0 || !canAccept(current, n) || timeOf(n.expires) <= now()) continue;
          await requestAccept(n.url);
          requested++;
        } catch {
          errors.push('자동 인증 결과 탭을 열지 못했습니다. 보안 알림에서 직접 인증하세요.');
        }
      }
      // 갱신 중에 지운 항목에 들어간 본문·첨부는 치운다.
      for (const itemId of new Set([...byItem.keys(), ...sentBy.keys()])) {
        if (last.items.some((it) => it.id === itemId)) continue;
        try { await vault.removeItem(itemId); } catch { /* 남은 조각은 다음 지우기에 */ }
      }
      // 회신 본문의 링크 — 받을 서류와 이름이 닿는 파일을 받아 그 회신의 첨부로(links.js). 실패는 갱신을 막지 않고 주의로만.
      let links = null;
      if (tracking) try {
        // 사람이 누른 링크 받기와 겹치지 않게 같은 줄에 선다.
        const run = linking.then(() => scanLinks());
        linking = run.catch(() => {});
        links = await run;
        errors.push(...links.errors);
        if (links.failed) errors.push(`회신 본문의 링크 ${links.failed}개를 받지 못했습니다 — 서류 줄의 '링크 열기'로 받아 '파일 넣기'로 넣으세요`);
        if (links.held) errors.push(`이름 없는 대용량 첨부 링크 ${links.held}개는 받지 않았습니다 — 서류 줄의 '받기'로 받으세요`);
      } catch (e) {
        errors.push(`링크 받기 실패: ${explain(e).message}`);
      }
      // 기록(활동 로그)은 패널이 남긴다 — 여기서도 남기면 한 갱신이 두 줄이 된다.
      const r = { ok: true, fetched: got.fetched, linked: got.linked.length, unmatched: got.unmatched, at: t0 };
      if (requested) r.autoRequested = requested;
      // 새로 찾은 '내가 뒤에 보낸 메일' 수(있을 때만 — 패널의 알림 줄).
      const sent = [...sentBy.values()].reduce((n, l) => n + l.length, 0);
      if (sent) r.sent = sent;
      if (links && (links.saved || links.failed || links.held)) r.links = { saved: links.saved, failed: links.failed, held: links.held };
      if (errors.length) r.warnings = errors;
      return r;
    } catch (e) {
      const err = explain(e);
      forget(err);
      try { await commit((cur) => ({ ...cur, lastSync: { at: t0, ok: false, error: err.message, fetched: 0, linked: 0, kind: err.kind } })); } catch { /* 장부도 못 쓰면 돌려주는 값으로만 말한다 */ }
      const r = { ok: false, fetched: 0, linked: 0, at: t0, error: err, kind: err.kind };
      if (err.authUrl) r.authUrl = err.authUrl;
      return r;
    }
  }

  const sync = {
    /** 서버 확인(도구 목록). 던지지 않는다 — 실패는 { ok:false, error:{kind,message,authUrl?}, kind }. */
    async probe() {
      try { await load(); } catch { /* 장부를 못 읽어도 기본 주소로 확인은 해 본다 */ }
      try {
        const p = await outlook.probe();
        probed = p && p.has ? p : null;
        return p;
      } catch (e) {
        const err = explain(e);
        probed = null;
        const r = { ok: false, server: null, tools: [], has: {}, missing: [], error: err, kind: err.kind };
        if (err.authUrl) r.authUrl = err.authUrl;
        return r;
      }
    },

    /** 등록 대화의 보낸 메일 목록 — 최근 days 일(기본 설정 sentDays), 최근 것부터, 이미 등록한 것은 registered:true(다른 항목에 더한 메일은 attachedTo 에 그 항목 id). 실패는 던진다(오류에 kind). */
    async listSent({ days } = {}) {
      const b = await load();
      const d = Number.isFinite(+days) && +days > 0 ? +days : b.settings.sentDays;
      const t = now();
      const list = (await outlook.listSent({ from: isoTime(t - d * DAY_MS), to: isoTime(t) })) || [];
      const have = new Set(b.items.map((it) => it.id));
      const attached = new Map(b.items.flatMap((it) => (it.followups || []).map((f) => [f.id, it.id])));
      return list.filter((h) => h && h.id)
        .map((h) => ({ ...h, registered: have.has(h.id) || attached.has(h.id), ...(attached.has(h.id) ? { attachedTo: attached.get(h.id) } : {}) }))
        .sort((x, y) => (timeOf(y.receivedAt) || 0) - (timeOf(x.receivedAt) || 0));
    },

    /** 발송이 확인된 자문 메일의 실제 수신자와 담당 건을 먼저 보관한다. 다시 시도하는 것은 조회·등록뿐이다. */
    async registerConsult(input) {
      try {
        const b = await load();
        const t = now();
        const range = input?.fromSent
          ? { sentAt: t - b.settings.sentDays * DAY_MS, until: t + 5_000, messageId: '' }
          : { until: t + 60_000 };
        const req = normalizeConsultRequest({ ...input, ...range, userEmail: b.settings.userEmail });
        if (!req) throw fail('args', '보낸 시각과 제목, 받는 사람을 확인할 수 없습니다.');
        if (!input.fromSent) return await queueConsult(b, req);
        // '메일 보내기 완료' 시각은 발송 시각이 아니다. 보낸 편지함에서 한 건을 확인한 뒤 그 ID만 등록한다.
        return await outlook.run(async (api) => {
          const mail = await findCompletedConsult(api, req);
          const sentAt = timeOf(mail.sentAt || mail.receivedAt);
          return queueConsult(b, { ...req, messageId: mail.id, sentAt }, { api, mail });
        });
      } catch (e) {
        return { ok: false, pending: false, error: explain(e) };
      }
    },

    /** 등록 대기만 취소한다. 보낸 편지함과 등록을 마친 항목은 그대로 둔다. */
    cancelPendingConsult: (request) => commit((cur) => rememberDropped(dropRequest(cur, request), request)),

    /** 서류 확인 결과만 남긴다. 회신의 수락·거부나 수동 조작은 건드리지 않는다. */
    saveConsultReview: (itemId, review) => updateItem(itemId, (it) => it.consult ? { ...it, consult: { ...it.consult, review } } : it),

    /**
     * 사람이 위원의 서류를 보고 확인했다고 표시한다(stamp — consult.js confirmStamp, 그때 받은 서류의 지문) · null 이면 표시를 푼다. 위원마다 하나. → 고친 항목 | null
     * (2026-12-19 사용자 지정: "각 위원별로 보내온 내용을 확인하는 버튼도 넣어줘")
     */
    confirmConsult: (itemId, address, stamp) => updateItem(itemId, (it) => {
      if (!it.consult) return it;
      const key = String(address || '').trim().toLowerCase();
      const rest = (it.consult.confirms || []).filter((c) => c.address !== key);
      const confirms = stamp ? [...rest, { address: key, stamp: String(stamp), at: isoTime(now()) }] : rest;
      const { confirms: _old, ...consult } = it.consult;
      return { ...it, consult: { ...consult, ...(confirms.length ? { confirms } : {}) } };
    }),

    /**
     * 사람이 서류 줄 하나를 보고 수신으로 정했다고 표시한다(2026-12-20 사용자 지정: "여기서 확인할 수 있는 기능도 버튼도 추가해줘") — 위원·서류 줄(label)마다 하나.
     * rec 는 { name, file: { messageId, attachmentId } | null, stamp }(consult.js 의 그 줄과 위원 — consultview.js setRowConfirm), null 이면 표시를 푼다. → 고친 항목 | null
     */
    confirmConsultRow: (itemId, address, label, rec) => updateItem(itemId, (it) => {
      if (!it.consult || !label) return it;
      const key = String(address || '').trim().toLowerCase();
      const rest = (it.consult.rowConfirms || []).filter((c) => !(c.address === key && c.label === label));
      const rowConfirms = rec ? [...rest, { address: key, label: String(label), name: String(rec.name || ''), file: rec.file || null, stamp: String(rec.stamp || ''), at: isoTime(now()) }] : rest;
      const { rowConfirms: _old, ...consult } = it.consult;
      return { ...it, consult: { ...consult, ...(rowConfirms.length ? { rowConfirms } : {}) } };
    }),

    /** 행정지원에게 송부한 기록을 남긴다 — 위원마다 마지막 한 번({ address, stamp, to: { id, name }, channel, file }, at 은 지금). → 고친 항목 | null */
    saveConsultHandoff: (itemId, rec) => updateItem(itemId, (it) => {
      if (!it.consult || !rec?.address) return it;
      const key = String(rec.address).trim().toLowerCase();
      const handoffs = [...(it.consult.handoffs || []).filter((h) => h.address !== key), { ...rec, address: key, at: isoTime(now()) }];
      return { ...it, consult: { ...it.consult, handoffs } };
    }),

    /** ZIP 한 통의 발송 기록을 같은 시각에 한 번에 쓴다. 도중에 위원이 제외되거나 서류가 바뀌면 일부만 기록하지 않는다. */
    async saveConsultHandoffs(entries) {
      if (!arr(entries).length) throw new Error('발송한 위원 목록이 비어 있습니다.');
      const byItem = new Map();
      const at = isoTime(now());
      if (!at) throw new Error('발송 시각을 기록할 수 없습니다.');
      for (const entry of entries) {
        const { itemId, stamp, to, channel, file, auto } = entry || {};
        const address = str(entry?.address).trim().toLowerCase();
        if (!itemId || !address || !stamp || !str(to?.id).trim() || !['teams', 'memo'].includes(channel) || !str(file).trim()) {
          throw new Error('발송 기록에 필요한 정보가 없습니다.');
        }
        if (!byItem.has(itemId)) byItem.set(itemId, new Map());
        const rows = byItem.get(itemId);
        if (rows.has(address)) throw new Error('발송한 위원 목록에 중복이 있습니다.');
        rows.set(address, { address, stamp, at, to: { id: to.id, name: to.name || '' }, channel, file, ...(auto === true && { auto }) });
      }
      await commit((cur) => {
        const items = new Map(cur.items.map(it => [it.id, it]));
        for (const [itemId, rows] of byItem) {
          const it = items.get(itemId);
          const signs = new Map(consultPeople(it).map(p => [p.address, p.sign]));
          for (const { address, stamp } of rows.values()) {
            if (signs.get(address) !== stamp) throw new Error('발송한 위원이나 서류가 변경되어 발송 기록을 저장하지 못했습니다.');
          }
          const other = (it.consult.handoffs || []).filter(h => !rows.has(h.address));
          items.set(itemId, { ...it, consult: { ...it.consult, handoffs: [...other, ...rows.values()] } });
        }
        return { ...cur, items: [...items.values()] };
      });
      return true;
    },

    /**
     * 받을 것(일반 메일 — 회신으로 받을 파일·확인할 내용)을 정한다. 빈 목록이면 받을 것을 지운다. 자문 메일은 받지 않는다(받을 서류는 자문 카드가 정본 — 그대로 돌려준다).
     * 목록에서 빠진 항목의 사람 표시(marks)는 지운다(같은 id 가 다시 쓰여 옛 표시가 붙지 않게). 판정(review)은 남기되 목록이 바뀌면 stamp 가 달라 보이지 않는다. → 고친 항목 | null
     */
    saveAsks: (itemId, list, { source = 'manual', edited = false } = {}) => updateItem(itemId, (it) => {
      if (it.consult) return it;
      // 사람이 저장한 목록 — 이 뒤로는 Claude 가 저절로 손대지 않는다(askAuto.human, 2026-12-18 "사용자가 나중에 보고 삭제하거나 추가할수 있도록").
      const human = { ...it, askAuto: { ...(it.askAuto || { read: [] }), human: true } };
      const asks = normalizeAsks({ ...(it.asks || {}), list, source, edited: edited === true, savedAt: isoTime(now()) });
      if (!asks) { const { asks: _gone, ...rest } = human; return rest; }
      const ids = new Set(asks.list.map((a) => a.id));
      const marks = Object.fromEntries(Object.entries(asks.marks || {}).filter(([k]) => ids.has(k.split('\u0001')[1])));
      const { marks: _old, ...kept } = asks;
      return { ...human, asks: { ...kept, ...(Object.keys(marks).length ? { marks } : {}) } };
    }),
    /**
     * Claude 가 저절로 만든 받을 것을 둔다(askview.js — 등록·메일 더하기 뒤, 2026-12-18). read 는 이번에 읽은 메일 id. list 는 있던 목록에 더하기만 하고(같은 이름은 건너뜀 —
     * model.js mergeAsks), 처음 만드는 목록이면 source 'claude'. error 면 목록은 그대로 두고 실패와 까닭만 남긴다(읽은 메일로 치지 않는다 — 다시 받기가 다시 읽는다).
     * 사람이 정한 목록·자문 메일·표시가 없는 항목에는 쓰지 않는다(그대로 돌려준다). → 고친 항목 | null
     */
    autoAsks: (itemId, { list = [], read = [], error = '' } = {}) => updateItem(itemId, (it) => {
      const a = it.askAuto;
      if (it.consult || !a || a.human) return it;
      const at = isoTime(now());
      if (error) return { ...it, askAuto: { ...a, state: 'failed', at, error: str(error) } };
      const { error: _e, ...prev } = a;
      const merged = mergeAsks(hasAsks(it) ? it.asks.list : [], list);
      const askAuto = { ...prev, read: uniq([...prev.read, ...arr(read)]), state: merged.list.length ? 'made' : 'none', at };
      if (!merged.added) return { ...it, askAuto };
      const asks = normalizeAsks({ ...(it.asks || {}), list: merged.list, source: it.asks?.source || 'claude', savedAt: at });
      return { ...it, askAuto, asks };
    }),
    /** 받을 것의 판정만 남긴다(asks.js checkAsks — 받을 곳마다). 받을 것이 없으면 그대로. → 고친 항목 | null */
    saveAskReview: (itemId, review) => updateItem(itemId, (it) => (hasAsks(it) ? { ...it, asks: { ...it.asks, review } } : it)),
    /** 받을 곳 하나의 받을 것 한 줄을 사람이 덮어쓴다 — state 'received'·'missing', null 이면 풀어 판정대로. → 고친 항목 | null */
    markAsk: (itemId, key, askId, state) => updateItem(itemId, (it) => {
      if (!hasAsks(it) || !it.asks.list.some((a) => a.id === askId) || !(it.expect || []).some((e) => e.key === key)) return it;
      const marks = { ...(it.asks.marks || {}) };
      if (state === 'received' || state === 'missing') marks[`${key}\u0001${askId}`] = state;
      else delete marks[`${key}\u0001${askId}`];
      const { marks: _old, ...rest } = it.asks;
      return { ...it, asks: { ...rest, ...(Object.keys(marks).length ? { marks } : {}) } };
    }),

    /**
     * 보낸 메일들을 등록한다 — 상세(To·CC·대화 id·본문) → 첨부 목록 → 첨부 바이트(한 세션), 본문·첨부는 금고에, 항목은 장부에. 이미 등록한 id 는 skipped.
     * 처음 등록이면 보낸 메일의 보낸 주소가 곧 나(book.me — 확장은 내 주소를 모른다). 던지지 않는다 — 통째 실패면 errors 와 error:{kind,message,authUrl?}.
     * warnings 는 등록은 됐지만 알릴 것(서버가 바이트를 주지 않은 큰 첨부 — "서버에 저장" 으로 받는다). 기록은 패널이 남긴다.
     */
    async register(ids, request = null, lookup = null) {
      // failed 는 메일마다의 실패 — { id, message }(등록 대화가 줄마다 까닭을 보인다). 통째 실패면 고른 메일 모두.
      const out = { added: [], skipped: [], errors: [], warnings: [], failed: [] };
      const todo = [];
      try {
        const b = await load();
        // 다른 항목에 더한 메일(followups)도 이미 추적 중인 메일이다 — 따로 등록하지 않는다.
        const have = new Set(b.items.flatMap(mailIdsOf));
        for (const id of uniq(ids)) (have.has(id) ? out.skipped : todo).push(id);
        if (!request && !todo.length) return out;
        if (request && !hasRequest(b, request)) return out;
        if (request && request.userEmail !== b.settings.userEmail) throw fail('account', '자문을 보낸 Outlook 계정에서 새로고침하세요.');
        const collect = async (api) => {
          let details;
          if (request) {
            const mail = lookup?.mail || await findConsultMail(api, request, b.items);
            if (!matchesConsult(mail, request)) throw fail('ambiguous', '등록 대기 중인 자문 메일과 일치하지 않습니다.');
            todo.push(mail.id);
            details = [mail];
          } else {
            details = ((await api.fetchDetails(todo)) || []).filter((m) => m && m.id && !m.isDraft);
          }
          const found = todo.filter((id) => details.some((m) => m.id === id));
          if (!found.length || (request && have.has(found[0]))) return { details, metas: [], dl: NO_DOWNLOAD };
          const metas = ((await api.attachmentMeta(found)) || []).filter(Boolean);
          const dl = await downloadFor(api, metas, out.errors, out.warnings);
          return { details, metas, dl };
        };
        const got = lookup ? await collect(lookup.api) : await outlook.run(collect);
        if (request && !hasRequest(last, request)) return out;
        const detBy = new Map(got.details.map((m) => [m.id, m]));
        const metaBy = new Map(got.metas.map((m) => [m.id, m]));
        const me = b.me || toAddr(got.details.find((m) => todo.includes(m.id))?.from).address;
        const items = [];
        const t = now();
        for (const id of todo) {
          if (have.has(id)) continue;
          const full = detBy.get(id);
          if (!full) {
            out.errors.push(`보낸 메일을 찾지 못했습니다: ${id}`);
            out.failed.push({ id, message: '보낸 편지함에서 이 메일을 찾지 못했습니다(지웠거나 임시 보관 메일)' });
            continue;
          }
          const meta = metaBy.get(id) || null;
          const item = newItem(full, meta, { me, now: t, ownByAddress: b.settings.ownByAddress });
          const body = full.body && full.body.content != null ? full.body : meta?.body;
          await putBody(id, id, { subject: item.subject, from: item.from, receivedAt: item.sentAt, body }, out.errors);
          const attachments = await putFiles(id, id, item.attachments, got.dl, out.errors);
          const stored = new Set(attachments.filter((a) => a.stored).map((a) => a.id));
          // 자문이 아닌 메일은 Claude 가 받을 것을 저절로 만들게 표시한다(askAuto — 패널이 차례로 묻는다, 2026-12-18). 자문으로 묶이면 normalizeItem 이 뗀다.
          items.push({ ...item, attachments, templates: item.templates.map((tp) => ({ ...tp, stored: stored.has(tp.attachmentId) })), ...(request ? {} : { askAuto: { read: [] } }) });
        }
        if (request || items.length || (!b.me && me)) {
          await commit((cur) => {
            if (request && (!hasRequest(cur, request) || request.userEmail !== cur.settings.userEmail)) return cur;
            const ids0 = new Set(cur.items.map((it) => it.id));
            const fresh = items.filter((it) => !ids0.has(it.id));
            const next = bindConsults({ ...cur, me: cur.me || me, items: [...cur.items, ...fresh] }, todo, request);
            return request && hasRequest(next, request) ? cur : next;
          });
          if (request && items.length && !last.items.some((it) => it.id === todo[0])) {
            // 조회·저장이 진행되는 사이에 대기가 취소됐다면 금고에 남긴 조각도 지운다.
            try { await vault.removeItem(todo[0]); } catch { /* 장부는 이미 정리되었다. */ }
          }
        }
        const added = new Set(items.map((it) => it.id));
        out.added = last.items.filter((it) => added.has(it.id));
      } catch (e) {
        const err = explain(e);
        forget(err);
        out.errors.push(err.message);
        out.error = err;
        if (!request) out.failed = todo.map((id) => ({ id, message: err.message }));
      }
      return out;
    },

    /** 받은 메일로 회신을 잇는다(4절 6~8). 던지지 않는다. force: 닫지 않은 모든 항목을 보낸 때부터 다시 훑는다(조회 창 windowDays 안에서). */
    refresh(opts = {}) {
      if (!running) running = doRefresh(opts).finally(() => { running = null; });
      return running;
    },

    /** 항목을 지운다 — 장부에서, 금고의 본문·첨부도. 금고 지우기가 실패해도 장부에서는 지운다(기록만 남긴다). → 장부 */
    async remove(itemId) {
      await restoring.get(itemId)?.catch(() => {});
      await commit((b) => {
        const gone = b.items.find((it) => it.id === itemId);
        const next = { ...b, items: b.items.filter((it) => it.id !== itemId) };
        return gone?.consult ? rememberDropped(next, { ...gone, sentAt: timeOf(gone.sentAt) }) : next;
      });
      try { await vault.removeItem(itemId); } catch (e) { say(false, `메일 금고 지우기 실패 — ${explain(e).message}`, { itemId }); }
      return last;
    },
    /** 기대 키 상태를 사람이 정한다(open·done·excluded — 수동, 갱신이 되돌리지 않음; 'auto' 는 수동 표시를 풀고 회신대로). → 고친 항목 | null */
    expect: (itemId, key, state) => updateItem(itemId, (it) => setExpect(it, key, state, { now: now() })),
    /** 받을 곳(주소 하나)을 더한다 — 다음 갱신이 보낸 때부터 그 사람의 회신을 찾는다. 주소가 아니거나 이미 있으면 그대로. → 항목 | null */
    addExpect: (itemId, address) => updateItem(itemId, (it) => addExpect(it, address, { autoCount: !last.settings.requireAccept, now: now() })),
    /**
     * 받을 곳 하나의 이름·주소를 한 번에 고친다(match.js editExpect — 2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고").
     * patch = { label?, changes?: [{ from, address }] }. 주소가 아니거나 다른 받을 곳에 이미 있는 주소·도메인이라 고치지 못하면 던진다(kind 'args'). → 고친 항목 | null
     */
    async editExpect(itemId, key, patch = {}) {
      let refused = false;
      const changes = arr(patch.changes).map((c) => ({ from: str(c?.from).trim().toLowerCase(), address: str(c?.address).trim().toLowerCase() }));
      const wanted = changes.some((c) => c.address && c.address !== c.from);
      const item = await updateItem(itemId, (it) => {
        const x = editExpect(it, key, { label: patch.label, changes, now: now(), autoCount: !last.settings.requireAccept });
        if (x === it && wanted) refused = true;
        return x;
      });
      if (refused) throw fail('args', '고치지 못했습니다 — 메일 주소가 아니거나 이미 다른 받을 곳에 있는 주소·도메인입니다');
      return item;
    },
    /** 더한 메일을 뗀다 — 더한 메일 목록에서만 빼고 이어진 회신은 그대로(옮겨 온 따로 등록은 되살리지 않는다). → 고친 항목 | null */
    detachMail: (itemId, mailId) => updateItem(itemId, (it) => detachMail(it, mailId)),

    /**
     * 같은 일로 뒤에 보낸 메일(정정·독촉·추가 안내)을 추적 중인 항목에 더한다(2026-12-17 사용자 지정: "메일 추가 및 수정할 수 있는 기능도 안보이고" — 같은 자문의 정정 안내를
     * 따로 등록했던 캡처). itemIds 는 대상 항목들 — 하나면 그 항목에, 여럿이면(위원별로 보낸 자문 묶음) 고른 메일의 받는 사람이 받을 곳(제외하지 않은 주소)에 든 항목에만
     * (fable·astra 와 정함 — 자문 회신은 위원 주소로만 잇는다). 받을 곳에 없는 받는 사람은 세우지 않고 notCounted 로 센다(같이 정함).
     * 보낸 메일의 상세·본문·첨부는 등록처럼 받아 금고에 둔다. 따로 등록돼 있던 일반 메일이면 그 등록을 옮긴다 — 회신·본문·첨부를 이 항목으로 옮기고 그 항목은 지운다
     * (따로 등록된 항목은 남지 않는다). 자문으로 등록된 메일·다른 항목에 이미 더한 메일은 건너뛴다. 던지지 않는다 — 통째 실패는 error, 메일마다는 skipped·failed.
     * → { attached:[{ id, subject, itemIds }], moved:[id], skipped:[{ id, why }], failed:[{ id, message }], notCounted, errors, warnings, error? }
     */
    async addMail(itemIds, ids) {
      const out = { attached: [], moved: [], skipped: [], failed: [], notCounted: 0, errors: [], warnings: [] };
      try {
        await running;
        const b = await load();
        const targets = uniq(itemIds).map((id) => b.items.find((it) => it.id === id)).filter(Boolean);
        if (!targets.length) throw fail('notfound', '메일을 더할 항목을 찾지 못했습니다');
        const todo = [];
        for (const id of uniq(ids)) {
          const owner = b.items.find((it) => mailIdsOf(it).includes(id) && it.id !== id);
          const reg = b.items.find((it) => it.id === id) || null;
          if (targets.some((it) => mailIdsOf(it).includes(id))) out.skipped.push({ id, why: '이 항목의 메일입니다' });
          else if (owner) out.skipped.push({ id, why: '다른 항목에 더한 메일입니다' });
          else if (reg?.consult) out.skipped.push({ id, why: '자문 메일로 등록된 메일은 옮기지 않습니다' });
          else todo.push({ id, reg });
        }
        if (!todo.length) return out;
        const ask = todo.filter((x) => !x.reg).map((x) => x.id);
        const got = !ask.length ? { details: [], metas: [], dl: NO_DOWNLOAD } : await outlook.run(async (api) => {
          const details = ((await api.fetchDetails(ask)) || []).filter((m) => m && m.id && !m.isDraft);
          const found = ask.filter((id) => details.some((m) => m.id === id));
          if (!found.length) return { details, metas: [], dl: NO_DOWNLOAD };
          const metas = ((await api.attachmentMeta(found)) || []).filter(Boolean);
          return { details, metas, dl: await downloadFor(api, metas, out.errors, out.warnings) };
        });
        const detBy = new Map(got.details.map((m) => [m.id, m]));
        const metaBy = new Map(got.metas.map((m) => [m.id, m]));
        const live = (it) => new Set(it.expect.filter((e) => e.state !== 'excluded').flatMap((e) => e.addresses));
        const plan = [];   // { head, itemIds, replies: Map<itemId, Reply[]>, reg, follow: 옮겨 오는 항목이 더해 두었던 메일 }
        for (const { id, reg } of todo) {
          const full = reg ? null : detBy.get(id);
          if (!reg && !full) { out.failed.push({ id, message: '보낸 편지함에서 이 메일을 찾지 못했습니다(지웠거나 임시 보관 메일)' }); continue; }
          const src = reg || full;
          const head = { id, conversationId: src.conversationId, internetMessageId: src.internetMessageId, subject: src.subject, sentAt: str(src.sentAt) || str(src.receivedAt), webLink: src.webLink, to: src.to, attachments: reg ? reg.attachments : attachmentsOf(metaBy.get(id)?.attachments) };
          const to = arr(head.to).map((a) => toAddr(a).address);
          const hit = targets.length === 1 ? targets : targets.filter((it) => to.some((a) => live(it).has(a)));
          if (!hit.length) { out.skipped.push({ id, why: '받는 사람에 이 자문의 위원이 없습니다 — 위원의 메일을 열어 더하세요' }); continue; }
          const mine = new Set([b.me, ...hit.map((it) => it.from.address)].filter(Boolean));
          const covered = new Set(hit.flatMap((it) => it.expect.flatMap((e) => e.addresses)));
          out.notCounted += to.filter((a) => !mine.has(a) && !covered.has(a) && !hit.some((it) => keyOf({ from: { address: a } }, it))).length;
          // 옮겨 오는 회신은 그 사람이 받을 곳인 항목으로(자문은 위원 주소), 없으면 첫 항목에(대상 아님).
          const replies = new Map(hit.map((it) => [it.id, []]));
          for (const r of reg?.replies || []) replies.get((hit.find((it) => keyOf(r, it)) || hit[0]).id).push(r);
          plan.push({ head, itemIds: hit.map((it) => it.id), replies, reg, follow: reg?.followups || [] });
        }
        // 금고 — 새로 받은 메일은 본문·첨부를 대상마다, 옮기는 등록은 그 금고의 것을 대상마다 옮겨 담는다.
        for (const p of plan) {
          const { head, reg } = p;
          const old = reg ? { bodies: arr(await vault.bodies(reg.id)), files: arr(await vault.files(reg.id)) } : null;
          for (const itemId of p.itemIds) {
            if (!reg) {
              const full = detBy.get(head.id);
              const meta = metaBy.get(head.id) || null;
              const body = full.body && full.body.content != null ? full.body : meta?.body;
              head.bodyStored = await putBody(itemId, head.id, { subject: head.subject, from: toAddr(full.from), receivedAt: head.sentAt, body }, out.errors);
              head.attachments = await putFiles(itemId, head.id, attachmentsOf(meta?.attachments).map((a) => ({ ...a, stored: false, missing: false })), got.dl, out.errors);
              continue;
            }
            const want = new Set([head.id, ...p.follow.map((f) => f.id), ...p.replies.get(itemId).map((r) => r.id)]);
            try {
              for (const x of old.bodies.filter((x) => want.has(x.messageId))) await vault.putBody({ ...x, itemId });
              for (const x of old.files.filter((x) => want.has(x.messageId))) await vault.putFile({ ...x, itemId });
            } catch (e) {
              out.errors.push(`받아 둔 본문·첨부 옮기기 실패(${head.subject || head.id}): ${explain(e).message}`);
            }
            head.bodyStored = old.bodies.some((x) => x.messageId === head.id);
          }
        }
        const t = now();
        const autoCount = !b.settings.requireAccept;
        const moving = new Set(plan.filter((p) => p.reg).map((p) => p.reg.id));
        await commit((cur) => ({
          ...cur,
          items: cur.items.filter((it) => !moving.has(it.id)).map((it) => {
            let x = it;
            for (const p of plan) {
              if (!p.itemIds.includes(it.id)) continue;
              // 옮기는 사이에 갱신이 이은 회신까지(지금 장부의 것) — 받을 곳은 그 항목의 사람으로.
              const now0 = p.reg ? cur.items.find((y) => y.id === p.reg.id) : null;
              const extra = now0 ? now0.replies.filter((r) => !p.reg.replies.some((y) => y.id === r.id) && (p.itemIds.length === 1 || keyOf(r, it))) : [];
              x = attachMail(x, p.head, { replies: [...p.replies.get(it.id), ...extra], now: t, autoCount });
              for (const f of p.follow) x = attachMail(x, f, { now: t, autoCount });
            }
            // 더한 메일도 Claude 가 읽고 받을 것을 더하게(사람이 정한 목록이면 그대로 — model.js armAskAuto).
            return x === it ? x : armAskAuto(x);
          }),
        }));
        for (const p of plan) {
          out.attached.push({ id: p.head.id, subject: p.head.subject, itemIds: p.itemIds });
          if (!p.reg) continue;
          out.moved.push(p.reg.id);
          try { await vault.removeItem(p.reg.id); } catch (e) { say(false, `메일 금고 지우기 실패 — ${explain(e).message}`, { itemId: p.reg.id }); }
        }
      } catch (e) {
        const err = explain(e);
        forget(err);
        out.errors.push(err.message);
        out.error = err;
      }
      return out;
    },
    /** 회신을 키에 잇는다(후보 "연결") — 사람이 이은 것이니 수락으로. → 고친 항목 | null */
    link: (itemId, replyId, key) => updateItem(itemId, (it) => linkReply(it, replyId, key, { now: now() })),
    /** 회신을 키에서 뗀다(회신은 남는다). → 고친 항목 | null */
    unlink: (itemId, replyId) => updateItem(itemId, (it) => unlinkReply(it, replyId)),
    /** 수락/거부(state: accepted·rejected) — 수락은 센다(받을 곳 완료), 거부는 세지 않고 그 받을 곳은 다시 기다림. 모르는 상태는 그대로. → 고친 항목 | null */
    review: (itemId, replyId, state) => updateItem(itemId, (it) => setReview(it, replyId, state, { now: now() })),
    /**
     * 저절로 한 수락·거부(judge.js — Claude CLI 나 이 PC 의 규칙)를 적는다. 설정 requireAccept 가 켜져 있으면 제안으로만 적고 확인 필요로 둔다(사람이 수락해야 센다).
     * 사람이 정한 회신·이미 정한 회신은 그대로(match.js judgeReply). → 고친 항목 | null
     */
    judge: (itemId, replyId, verdict) => updateItem(itemId, (it) => judgeReply(it, replyId, verdict, { now: now(), apply: !last.settings.requireAccept })),
    /** 세기/빼기 = 수락/거부(옛 이름). → 고친 항목 | null */
    counted: (itemId, replyId, on) => updateItem(itemId, (it) => setCounted(it, replyId, on, { now: now() })),
    /** (계약 밖 덧붙임) 추적 끝내기/다시 열기 — 닫은 항목은 갱신 조회와 잇기에서 빠진다. → 고친 항목 | null */
    close: (itemId, on = true) => updateItem(itemId, (it) => ({ ...it, closed: !!on })),

    /**
     * 회신 하나의 링크를 받는다 — urls 가 있으면 받지 못한·받지 않은 그 링크들만(사람이 누른 '다시 받기'·'받기' — 그 사이트의 접근 권한은 패널이 먼저 묻는다),
     * 없으면 그 회신의 본문을 훑는다(수락·연결한 직후 — panel.js linksAfterAccept, 묻지 않는다). 수락한 회신만. 던지지 않는다. → { saved, failed, held, errors, item, why? }(why — 또 받지 못했으면 그 까닭 코드)
     */
    async fetchLinks(itemId, replyId, urls = null) {
      await running;
      const run = linking.then(() => scanLinks({ itemId, replyId, urls: urls ? arr(urls).map(str) : null }));
      linking = run.catch(() => {});
      let r;
      try { r = await run; } catch (e) { r = { saved: 0, failed: 0, errors: [explain(e).message] }; }
      const item = last.items.find((it) => it.id === itemId) || null;
      const left = arr(item?.replies.find((x) => x.id === replyId)?.linkFails).filter((f) => !urls || urls.includes(f.url));
      return { ...r, item, ...(r.failed && left.length ? { why: left[0].why } : {}) };
    },

    /**
     * 사람이 링크를 열어 받은 파일을 그 회신의 첨부로 넣는다('파일 넣기' — 링크에서 받지 못했을 때). 이름·바이트만 금고에 두고 열지 않는다. 그 링크의 받지 못함 표시는 지운다.
     * → 고친 항목. 회신이 없거나 빈·너무 큰 파일이면 던진다(kind 'notfound'·'args').
     */
    async putLinkFile(itemId, replyId, { url = '', name = '', bytes, contentType = '' } = {}) {
      await running;
      await linking;
      const b = await load();
      const it = b.items.find((x) => x.id === itemId);
      if (!it || it.cleanedAt || !it.replies.some((r) => r.id === replyId)) throw fail('notfound', '회신을 찾지 못했습니다');
      const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
      if (!data.byteLength) throw fail('args', '빈 파일입니다');
      if (data.byteLength > LINK_MAX_BYTES) throw fail('args', `파일이 너무 큽니다(${LINK_MAX_BYTES / (1024 * 1024)}MB 넘음)`);
      const link = linkUrl(url);
      const fname = safeFileName(name);
      const id = linkId(`${link}\u0001${fname}`);
      await vault.putFile({ itemId, messageId: replyId, attachmentId: id, name: fname, contentType: str(contentType), size: data.byteLength, bytes: data });
      const files = await zipNames(data, fname);
      const att = { id, name: fname, contentType: str(contentType), size: data.byteLength, isInline: false, stored: true, missing: false,
        ...(link ? { link: { url: link, text: '', manual: true, ...(files.length ? { files } : {}) } } : {}) };
      return updateItem(itemId, (x) => ({
        ...x,
        replies: x.replies.map((r) => {
          if (r.id !== replyId) return r;
          const fails = arr(r.linkFails).filter((f) => f.url !== link);
          const { linkFails: _old, ...rest } = r;
          return { ...rest, attachments: [...r.attachments.filter((a) => a.id !== id), att], ...(fails.length ? { linkFails: fails } : {}) };
        }),
      }));
    },

    /** 다운로드 폴더에 저장한 것을 적어 둔다 — 완료할 때 지운다. → 고친 항목 | null */
    addDownload: (itemId, rec) => updateItem(itemId, (it) => ({ ...it, downloads: [...(it.downloads || []), rec] })),

    /** 한 항목에서 겹쳐 누르면 같은 요청을 기다린다. 추적을 다시 켜는 close(itemId, false)와는 별개다. */
    restore(itemId) {
      if (!restoring.has(itemId)) restoring.set(itemId, restoreItem(itemId).finally(() => restoring.delete(itemId)));
      return restoring.get(itemId);
    },

    /**
     * 완료 — 금고의 본문·첨부를 지우고 추적을 끝낸다(2026-12-16 사용자 지정: "'완료' 하면 다운받고 생성한 모든 파일을 삭제"). 회신·서류 확인 기록은 남고 첨부는 gone 이 된다.
     * downloads 는 다운로드 폴더에서 지우지 못해 남은 기록. 먼저 닫아 갱신이 새로 받지 않게 하고, 금고를 못 지우면 되돌리고 던진다. → { item, bodies, files }
     */
    async complete(itemId, { downloads = [] } = {}) {
      await running;
      await linking;   // 사람이 누른 링크 받기가 끝난 뒤에 지운다(링크에서 받은 파일도 금고에 있다 — 함께 지운다)
      await restoring.get(itemId)?.catch(() => {});
      const was = last.items.find((it) => it.id === itemId)?.closed === true;
      if (!await updateItem(itemId, (it) => ({ ...it, closed: true }))) throw fail('notfound', '등록한 메일을 찾지 못했습니다');
      let n;
      try {
        n = await vault.removeItem(itemId);
      } catch (e) {
        await updateItem(itemId, (it) => ({ ...it, closed: was }));
        throw e;
      }
      const gone = (atts) => atts.map((a) => ({ ...a, gone: true }));
      const item = await updateItem(itemId, (it) => ({
        ...it, closed: true, cleanedAt: isoTime(now()), downloads, attachments: gone(it.attachments), templates: it.templates.map((t) => ({ ...t, stored: false })),
        replies: it.replies.map((r) => ({ ...r, bodyStored: false, attachments: gone(r.attachments) })),
        ...(it.sentReplies ? { sentReplies: it.sentReplies.map((s) => ({ ...s, bodyStored: false })) } : {}),
        ...(it.followups ? { followups: it.followups.map((f) => { const { bodyStored: _b, ...rest } = f; return { ...rest, attachments: gone(f.attachments) }; }) } : {}),
      }));
      return { item, bodies: Number(n?.bodies) || 0, files: Number(n?.files) || 0 };
    },

    /** 금고의 본문들(보낸 메일 + 회신, 받은 차례). */
    bodies: async (itemId) => { await fillVault(itemId, 'bodies'); return vault.bodies(itemId); },
    /** 금고의 첨부들(바이트 포함). */
    files: async (itemId) => { await fillVault(itemId, 'files'); return vault.files(itemId); },
    /** 받은 첨부를 PDF 로 바꾼 것(2026-12-20 — pdfs.js). 옛 금고·검사의 가짜에 없으면 없는 것처럼. */
    putPdf: (rec) => (typeof vault.putPdf === 'function' ? vault.putPdf(rec) : Promise.resolve(rec)),
    pdfByDigest: (digest) => (typeof vault.pdfByDigest === 'function' ? vault.pdfByDigest(digest) : Promise.resolve(null)),
    pdfDigests: (itemId) => (typeof vault.pdfDigests === 'function' ? vault.pdfDigests(itemId) : Promise.resolve([])),
    removePdfs: (itemId) => (typeof vault.removePdfs === 'function' ? vault.removePdfs(itemId) : Promise.resolve(0)),

    /**
     * 인라인으로 안 온 큰 첨부를 MCP 서버 PC 에 저장시키고 그 경로를 장부에 적는다(첨부 id 쌍 경로는 늘 서버 디스크에 저장 — 계획 0절).
     * replyId 가 비었거나 itemId 와 같으면 보낸 메일(내 첨부). → serverPath. 실패는 던진다.
     */
    async fetchServerCopy(itemId, replyId, attachmentId) {
      const b = await load();
      const item = b.items.find((it) => it.id === itemId);
      if (!item) throw fail('notfound', '등록한 메일을 찾지 못했습니다');
      const own = !replyId || replyId === itemId;
      const messageId = own ? itemId : replyId;
      if (!own && !item.replies.some((r) => r.id === replyId)) throw fail('notfound', '회신을 찾지 못했습니다');
      const res = await outlook.saveOnServer([{ message_id: messageId, attachment_id: attachmentId }]);
      const results = Array.isArray(res?.results) ? res.results : [];
      const pathOf = (x) => str(x?.file_path || x?.filePath || x?.path);
      const idOf = (x) => str(x?.attachment_id || x?.attachmentId);
      const hit = results.find((x) => x && x.success !== false && pathOf(x) && (!idOf(x) || idOf(x) === attachmentId));
      if (!hit) throw fail('tool', str(results.find((x) => x?.error)?.error) || '서버에 저장하지 못했습니다');
      const serverPath = pathOf(hit);
      const mark = (atts) => atts.map((a) => (a.id === attachmentId ? { ...a, serverPath } : a));
      await updateItem(itemId, (it) => (own ? { ...it, attachments: mark(it.attachments) } : { ...it, replies: it.replies.map((r) => (r.id === messageId ? { ...r, attachments: mark(r.attachments) } : r)) }));
      return serverPath;
    },

    /**
     * 양식(내가 보낸 xlsx·docx) + 고른 회신 첨부들 → 하나의 파일. picks 를 주지 않으면 같은 갈래로 금고에 있는 회신 첨부 전부(배달 실패 빼고).
     * 출처는 회신마다 sourceOf(org · name <address> · date). 금고에 없는 첨부는 report.skipped 에. → { name, bytes, mime, report }. 실패는 던진다.
     */
    async mergeFiles(itemId, { templateAttachmentId, picks, options } = {}) {
      const b = await load();
      const item = b.items.find((it) => it.id === itemId);
      if (!item) throw fail('notfound', '등록한 메일을 찾지 못했습니다');
      const tpl = templateAttachmentId ? item.templates.find((x) => x.attachmentId === templateAttachmentId) : item.templates[0];
      if (!tpl) throw fail('notemplate', '병합할 양식(xlsx·docx)이 없습니다');
      const mod = await mergeModule();
      const kind = tpl.kind || mod.mergeKind(tpl.name);
      const tf = await vault.getFile(itemId, itemId, tpl.attachmentId);
      if (!tf?.bytes) throw fail('nofile', `양식 파일(${tpl.name})이 금고에 없습니다 — 다시 등록하거나 서버에 저장해 받으세요`);
      const list = Array.isArray(picks) ? picks : item.replies.filter((r) => r.kind !== 'ndr').flatMap((r) => r.attachments.filter((a) => a.stored && mod.mergeKind(a.name) === kind).map((a) => ({ messageId: r.id, attachmentId: a.id })));
      if (!list.length) throw fail('nopick', '합칠 회신 첨부가 없습니다');
      const replies = [];
      const skipped = [];
      for (const p of list) {
        const r = item.replies.find((x) => x.id === p?.messageId);
        const source = sourceOf(r || {});
        const f = r ? await vault.getFile(itemId, r.id, p.attachmentId) : null;
        if (!f?.bytes) { skipped.push({ source, reason: r ? '첨부가 금고에 없습니다' : '회신을 찾지 못했습니다' }); continue; }
        replies.push({ bytes: f.bytes, source });
      }
      if (!replies.length) throw fail('nofile', '고른 회신 첨부가 금고에 없습니다');
      const res = await mod.mergeOffice({ kind, template: tf.bytes, replies, options });
      const rep = res?.report || {};
      const report = { ...rep, merged: rep.merged ?? replies.length, skipped: [...skipped, ...(Array.isArray(rep.skipped) ? rep.skipped : [])], warnings: Array.isArray(rep.warnings) ? rep.warnings : [] };
      const name = mod.mergedName(item.subject, kind, new Date(now()));
      return { name, bytes: res.bytes, mime: res.mime, report };
    },

    /** 설정 바꾸기(mcpUrl·userEmail·sentDays·windowDays·ownByAddress·useHeaders·autoRefreshMin·requireAccept·autoAcceptSent). 서버 주소·계정이 바뀌면 도구 목록을 다시 본다. → 장부 */
    async settings(patch = {}) {
      const prev = last.settings;
      await acceptLock(() => commit((b) => {
        const settings = normalizeSettings({ ...b.settings, ...(patch && typeof patch === 'object' ? patch : {}) });
        const reset = ['autoAcceptSent', 'mcpUrl', 'userEmail'].some((k) => b.settings[k] !== settings[k]);
        return { ...b, settings, ...(reset ? { autoAcceptAfter: settings.autoAcceptSent ? now() : 0 } : {}) };
      }));
      if (prev.mcpUrl !== last.settings.mcpUrl || prev.userEmail !== last.settings.userEmail) probed = null;
      return last;
    },
    /** 마지막으로 읽은 장부(동기). */
    book: () => last,
    load,
  };
  return sync;
}
