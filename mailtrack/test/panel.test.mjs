// 메일 탭 화면(mailtrack/panel.js) — 머리 칩(확인 중·연결됨·꺼짐·로그인 필요·도구 없음)과 저절로 새로고침, 목록 배지(N/M·완료),
// 등록 대화(등록됨 잠금·거르기·고른 id 넘기기·aria-busy), 상세(받을 곳 단추 → sync.expect · 회신 수락/거부(→ sync.review, 확인 필요 수·병합 잠김)·연결 · 본문은 글자로만 ·
// 첨부 내려받기/서버에 저장), 양식 병합(양식이 있을 때만 · 고른 첨부 → sync.mergeFiles → 내려받기), 모두 zip, 두 번 눌러 지우기,
// 설정(MCP 주소는 이 PC 만), 다시 읽기(reload → refresh force)와 오류. sync 는 흉내이고 어디에도 보내지 않는다 — 시각은 2026-10-15 로 못 박는다.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

import { readZip } from '../../src/zip.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what = '') => {
  for (let i = 0; i < 100 && !ok(); i++) await wait(10);
  assert.ok(ok(), `기다렸지만 되지 않았습니다${what ? `: ${what}` : ''}`);
};
const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { p, open }; };

const MIME_X = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MIME_D = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ME = 'me@krs.co.kr';
const at = (d) => `${d}T12:00:00Z`;
const escapeHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------------------------------------------------- 장부 흉내(계획 3.2 의 꼴) */

const att = (id, name, extra = {}) => ({ id, name, contentType: 'application/octet-stream', size: 2048, isInline: false, odataType: '#microsoft.graph.fileAttachment', ...extra });
const reply = (id, from, extra = {}) => ({
  id, from, key: null, receivedAt: at('2026-10-14'), subject: 'RE: 견적 양식 회신 부탁', conversationId: 'c1', hasAttachments: false,
  kind: 'reply', score: 3, counted: false, manual: false, attachments: [], bodyStored: true, webLink: '', review: 'pending', reviewedAt: '', ...extra,
});
const exp = (key, state, addresses, extra = {}) => ({
  key, kind: key.startsWith('addr:') ? 'address' : 'domain', label: key.replace(/^addr:/, ''), addresses, state, manual: false, doneAt: '', by: '', ...extra,
});
function restat(it) {
  const live = it.expect.filter((e) => e.state !== 'excluded');
  const responded = live.filter((e) => e.state === 'done').length;
  it.status = { expected: live.length, responded, excluded: it.expect.length - live.length, done: live.length > 0 && responded === live.length };
  return it;
}
const baseItem = (id, subject, sentAt, extra = {}) => ({
  id, conversationId: `c-${id}`, internetMessageId: `<${id}@krs>`, subject, subjectKey: subject, sentAt, registeredAt: sentAt, webLink: '',
  from: { name: '나', address: ME }, to: [], cc: [], expect: [], replies: [], attachments: [], templates: [], synced: false, closed: false, note: '', ...extra,
});

function makeBook() {
  const A = baseItem('A', '견적 양식 회신 부탁', at('2026-10-13'), {
    webLink: 'https://outlook.office365.com/owa/?ItemID=A', synced: true,
    to: [{ name: '김철수', address: 'a@foo.com' }, { name: '', address: 'c@bar.com' }],
    cc: [{ name: '박영희', address: 'kim@krs.co.kr' }],
    expect: [
      exp('foo.com', 'done', ['a@foo.com'], { by: 'a@foo.com', doneAt: at('2026-10-14') }),
      exp('bar.com', 'open', ['c@bar.com']),
      exp('baz.com', 'done', ['b@baz.com'], { by: 'b@baz.com', doneAt: at('2026-10-14') }),
      exp('addr:kim@krs.co.kr', 'done', ['kim@krs.co.kr'], { manual: true }),
      exp('qux.com', 'open', ['x@qux.com']),
      exp('zed.com', 'excluded', ['z@zed.com'], { manual: true }),
    ],
    replies: [
      // r1 은 수락한 회신, r4 는 저절로 센 뒤 아직 확인하지 않은 회신(확인 필요 + 집계됨), 나머지는 확인 필요.
      reply('r1', { name: '김철수', address: 'a@foo.com' }, { key: 'foo.com', counted: true, hasAttachments: true, review: 'accepted', reviewedAt: at('2026-10-14'), attachments: [{ ...att('a1', '견적_foo.xlsx'), stored: true, missing: false }] }),
      reply('r2', { name: '', address: 'c@bar.com' }, { key: 'bar.com', kind: 'candidate', score: 1, subject: '견적 관련', attachments: [{ ...att('a2', '견적_bar.xlsx'), stored: true, missing: false }] }),
      reply('r3', { name: 'Mail Delivery', address: 'postmaster@qux.com' }, { kind: 'ndr', score: 2, subject: 'Undeliverable: 견적 양식 회신 부탁' }),
      reply('r4', { name: '', address: 'b@baz.com' }, {
        key: 'baz.com', counted: true,
        attachments: [{ ...att('a4', 'big.xlsx', { size: 30_000_000 }), stored: false, missing: true }, { ...att('a5', '회신서_baz.docx'), stored: true, missing: false }],
      }),
      reply('r5', { name: '', address: 'x@qux.com' }, { key: 'qux.com', kind: 'auto', subject: '자동 회신: 견적 양식 회신 부탁' }),
      // 옛 형식(.xls) 첨부 — 병합 칸에 잠근 줄로만 보인다(합칠 수 없는 까닭과 함께).
      reply('r6', { name: '', address: 'someone@other.com' }, { attachments: [{ ...att('a6', '견적_old.xls'), stored: true, missing: false }] }),
      // r7·r8 은 메일 보안(block@krs.co.kr)이 붙잡아 둔 회신의 알림을 푼 것(via block) — 회신 카드가 아니라 "보안 인증 필요" 알림(2026-12-16).
      // r7 은 원 메일이 아직 오지 않았고(알림이 선다), r8 은 같은 사람·같은 제목의 r1 이 이어져 풀렸다(알림도 없다).
      reply('r7', { name: '박', address: 'c@bar.com' }, { key: 'bar.com', score: 2, conversationId: 'n7', via: 'block', bodyStored: false, webLink: 'https://outlook.office365.com/owa/?ItemID=n7' }),
      reply('r8', { name: '김철수', address: 'a@foo.com' }, { key: 'foo.com', score: 2, conversationId: 'n8', via: 'block', bodyStored: false }),
    ],
    // 보낸 첨부 — 양식 둘(받아 둠), 서버가 바이트를 주지 않은 큰 것(missing), 파일이 아닌 첨부(stored:false · missing:false), 본문 그림(inline).
    attachments: [
      { ...att('t1', '견적양식.xlsx', { size: 20480 }), stored: true, missing: false }, { ...att('t2', '회신서.docx', { size: 1000 }), stored: true, missing: false },
      { ...att('s3', '안내.pdf', { size: 30_000_000 }), stored: false, missing: true }, { ...att('s4', '전달한 메일', { odataType: '#microsoft.graph.itemAttachment' }), stored: false, missing: false },
      att('i1', 'logo.png', { isInline: true }),
    ],
    templates: [{ attachmentId: 't1', name: '견적양식.xlsx', kind: 'xlsx', stored: true }, { attachmentId: 't2', name: '회신서.docx', kind: 'docx', stored: true }],
  });
  // 제목에 꼬리표가 든 메일 — 화면 요소가 되면 안 된다.
  const B = baseItem('B', '완료된 건 <img src=x onerror="globalThis.__pwned=1">', at('2026-10-10'), {
    to: [{ name: '', address: 'a@foo.com' }, { name: '', address: 'c@bar.com' }],
    expect: [exp('foo.com', 'done', ['a@foo.com'], { by: 'a@foo.com' }), exp('bar.com', 'done', ['c@bar.com'], { by: 'c@bar.com' })],
  });
  return {
    v: 1, me: ME,
    settings: { mcpUrl: 'http://localhost:5001/mcp', userEmail: '', sentDays: 30, windowDays: 90, ownByAddress: true, useHeaders: false, autoRefreshMin: 10, requireAccept: false },
    items: [restat(A), restat(B)], syncedUntil: '', lastSync: { at: 0, ok: true, error: '', fetched: 0, linked: 0 },
  };
}

const BODIES = [
  { itemId: 'A', messageId: 'A', subject: '견적 양식 회신 부탁', from: { name: '나', address: ME }, receivedAt: at('2026-10-13'), contentType: 'html',
    content: '<html><head><style>p { color: red }</style><title>t</title></head><body><p>안녕하세요,&nbsp;양식을   보냅니다.</p>\n<p>둘째 줄</p></body></html>', savedAt: 1 },
  { itemId: 'A', messageId: 'r1', subject: 'RE: 견적 양식 회신 부탁', from: { name: '김철수', address: 'a@foo.com' }, receivedAt: at('2026-10-14'), contentType: 'html',
    content: '<div>회신입니다 &lt;b&gt;굵게&lt;/b&gt;</div><script>globalThis.__pwned = 1</script><img src=x onerror="globalThis.__pwned=2"><p>끝</p>', savedAt: 1 },
  { itemId: 'A', messageId: 'r4', subject: 'RE: 견적 양식 회신 부탁', from: { name: '', address: 'b@baz.com' }, receivedAt: at('2026-10-14'), contentType: 'text',
    content: '<script>plain</script> 그대로 글자', savedAt: 1 },
];
const FILES = [
  { itemId: 'A', messageId: 'A', attachmentId: 't1', name: '견적양식.xlsx', contentType: MIME_X, size: 4, bytes: new Uint8Array([1, 2, 3, 4]) },
  { itemId: 'A', messageId: 'r1', attachmentId: 'a1', name: '견적_foo.xlsx', contentType: MIME_X, size: 3, bytes: new Uint8Array([5, 6, 7]) },
  { itemId: 'A', messageId: 'r4', attachmentId: 'a5', name: '회신서_baz.docx', contentType: MIME_D, size: 2, bytes: new Uint8Array([8, 9]) },
];
const SERVER_PATH = 'C:\\KR_MS365_mcp\\downloads\\mailtrack\\big.xlsx';
const OK_PROBE = {
  ok: true, server: 'outlook', missing: [],
  tools: ['mail_query_url', 'mail_query_if_emaidID', 'mail_attachment_meta', 'mail_attachment_download', 'test_handler', 'mail_fetch_filter'],
  has: { sent: true, details: true, meta: true, download: true, inbox: true, inboxFallback: true },
};

let clock = Date.parse('2026-10-15T06:00:00Z');

/** sync 흉내(계획 3.3 U2 sync API) — 부른 것을 차례로 적고, 장부(book)를 제자리에서 고친다. *Gate 는 그 호출을 붙잡아 두는 약속. */
function fakeSync(book) {
  const itemOf = (id) => book.items.find((x) => x.id === id);
  const replyOf = (id, rid) => itemOf(id).replies.find((r) => r.id === rid);
  const s = {
    calls: [], probeOut: OK_PROBE, probeErr: null, probeGate: null, listGate: null, regGate: null, regOut: null, regWarn: null, refreshGate: null, refreshErr: null, refreshOut: null, mergeErr: null,
    sent: [
      { id: 'A', subject: '견적 양식 회신 부탁', from: { name: '나', address: ME }, receivedAt: at('2026-10-13'), preview: '첨부한 양식으로 회신 부탁드립니다' },
      { id: 'n1', subject: '새 견적 요청', from: { name: '나', address: ME }, receivedAt: at('2026-10-14'), preview: '견적서를 보내 주세요' },
      { id: 'n2', subject: '회의록 공유', from: { name: '나', address: ME }, receivedAt: at('2026-10-12'), preview: '지난 회의 회의록입니다' },
      { id: 'n3', subject: '견적 재요청', from: { name: '나', address: ME }, receivedAt: at('2026-10-11'), preview: '' },
    ],
    book: () => book,
    async load() { s.calls.push(['load']); return book; },
    async probe() {
      s.calls.push(['probe']);
      if (s.probeGate) await s.probeGate;
      if (s.probeErr) throw s.probeErr;
      return s.probeOut;
    },
    async listSent(o) {
      s.calls.push(['listSent', o]);
      if (s.listGate) await s.listGate;
      return s.sent.map((m) => ({ ...m, registered: book.items.some((x) => x.id === m.id) }));
    },
    async register(ids) {
      s.calls.push(['register', ids]);
      if (s.regGate) await s.regGate;
      if (s.regOut) return s.regOut;
      const added = ids.map((id) => {
        const m = s.sent.find((x) => x.id === id);
        // 자문이 아닌 메일은 Claude 가 받을 것을 저절로 만들 표시(sync.js register 와 같다 — 2026-12-18).
        const it = restat(baseItem(id, m.subject, m.receivedAt, { to: [{ name: '', address: 'n@new.com' }], expect: [exp('new.com', 'open', ['n@new.com'])], askAuto: { read: [] } }));
        book.items.push(it);
        return it;
      });
      return { added, skipped: [], errors: [], warnings: s.regWarn ? [...s.regWarn] : [] };
    },
    async refresh(o) {
      s.calls.push(['refresh', o]);
      if (s.refreshGate) await s.refreshGate;
      if (s.refreshErr) throw s.refreshErr;
      if (s.refreshOut) return s.refreshOut;
      book.lastSync = { at: clock, ok: true, error: '', fetched: 4, linked: 1 };
      return { ok: true, fetched: 4, linked: 1, at: clock };
    },
    async remove(id) {
      s.calls.push(['remove', id]);
      book.items = book.items.filter((x) => x.id !== id);
      return book;
    },
    async expect(id, key, state) {
      s.calls.push(['expect', id, key, state]);
      const it = itemOf(id);
      const e = it.expect.find((x) => x.key === key);
      if (state === 'auto') {
        // 손 표시를 풀고 회신대로(match.js setExpect 'auto' 의 흉내) — 센 회신이 있으면 완료, 없으면 기다림.
        e.manual = false;
        e.state = it.replies.some((r) => r.counted && r.key === key) ? 'done' : 'open';
      } else {
        e.state = state;
        e.manual = true;
      }
      return restat(it);
    },
    async addExpect(id, address) {
      s.calls.push(['addExpect', id, address]);
      const it = itemOf(id);
      it.to.push({ name: '', address });
      it.expect.push({ ...exp(`addr:${address}`, 'open', [address]), addedAt: '2026-10-15T06:00:00Z' });
      return restat(it);
    },
    async complete(id, { downloads = [] } = {}) {
      s.calls.push(['complete', id, downloads]);
      const it = book.items.find((x) => x.id === id);
      const gone = (l) => (l || []).map((a) => ({ ...a, gone: true }));
      Object.assign(it, { closed: true, cleanedAt: '2026-12-16T00:00:00Z', downloads, attachments: gone(it.attachments), replies: (it.replies || []).map((r) => ({ ...r, attachments: gone(r.attachments) })) });
      return { item: it, bodies: 1, files: 2 };
    },
    async addDownload(id, rec) {
      const it = book.items.find((x) => x.id === id);
      it.downloads = [...(it.downloads || []), rec];
      return it;
    },
    async close(id, on = true) {
      s.calls.push(['close', id, on]);
      itemOf(id).closed = !!on;
      return itemOf(id);
    },
    async link(id, rid, key) {
      s.calls.push(['link', id, rid, key]);
      Object.assign(replyOf(id, rid), { key, kind: 'reply', counted: true, manual: true, review: 'accepted' });
      return restat(itemOf(id));
    },
    async unlink(id, rid) { s.calls.push(['unlink', id, rid]); return itemOf(id); },
    async counted(id, rid, on) {
      s.calls.push(['counted', id, rid, on]);
      Object.assign(replyOf(id, rid), { counted: on, manual: true });
      return restat(itemOf(id));
    },
    async review(id, rid, state) {
      s.calls.push(['review', id, rid, state]);
      const it = itemOf(id);
      const r = replyOf(id, rid);
      const on = state === 'accepted';
      Object.assign(r, { review: state, reviewedAt: '2026-10-15T06:00:00Z', counted: on, manual: true, kind: on && r.kind === 'candidate' ? 'reply' : r.kind });
      // match.js settle 의 흉내 — 수동 아닌 받을 곳은 센 회신대로(거부하면 다시 기다림).
      for (const e of it.expect) {
        if (e.manual || e.state === 'excluded') continue;
        const c = it.replies.find((x) => x.counted && x.key === e.key);
        Object.assign(e, c ? { state: 'done', by: c.from.address, doneAt: c.receivedAt } : { state: 'open', by: '', doneAt: '' });
      }
      return restat(it);
    },
    async bodies(id) { s.calls.push(['bodies', id]); return BODIES.filter((b) => b.itemId === id); },
    async files(id) { s.calls.push(['files', id]); return FILES.filter((f) => f.itemId === id); },
    async fetchServerCopy(id, rid, aid) {
      s.calls.push(['fetchServerCopy', id, rid, aid]);
      // replyId 가 비었거나 itemId 와 같으면 보낸 메일 자신의 첨부(sync.js 와 같은 규칙).
      const atts = !rid || rid === id ? itemOf(id).attachments : replyOf(id, rid).attachments;
      const path = `${SERVER_PATH.replace(/[^\\]+$/, '')}${atts.find((a) => a.id === aid).name}`;
      atts.find((a) => a.id === aid).serverPath = path;
      return path;
    },
    async mergeFiles(id, opts) {
      s.calls.push(['mergeFiles', id, opts]);
      if (s.mergeErr) throw s.mergeErr;
      const kind = opts.templateAttachmentId === 't2' ? 'docx' : 'xlsx';
      return {
        name: `견적 양식 회신 부탁_병합_20261015.${kind}`, bytes: new Uint8Array([80, 75, 3, 4, 1, 2]), mime: kind === 'xlsx' ? MIME_X : MIME_D,
        report: {
          merged: opts.picks.length, ...(kind === 'xlsx' ? { rows: 7 } : {}),
          skipped: [{ source: { org: 'bar.com', name: '', address: 'c@bar.com', date: '2026-10-14' }, reason: '시트가 없습니다' }],
          warnings: ['표 서식(tableParts)을 지웠습니다'],
        },
      };
    },
    async settings(patch) {
      s.calls.push(['settings', patch]);
      book.settings = { ...book.settings, ...patch };
      return book;
    },
  };
  return s;
}
const callsOf = (s, name) => s.calls.filter((c) => c[0] === name);

/* ---------------------------------------------------------- 불러오기 */

console.log('불러오기 — chrome·indexedDB 없이');
await ta('import·만들기·wire() 는 chrome·indexedDB 를 건드리지 않고 sync 도 부르지 않는다(장부는 show 에서)', async () => {
  assert.equal(typeof globalThis.chrome, 'undefined');
  assert.equal(typeof globalThis.indexedDB, 'undefined');
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const s = fakeSync(makeBook());
  const p = createMailPanel({ root: window.document.getElementById('mail'), $: (id) => window.document.getElementById(id), escapeHtml, logEvent: () => {}, sync: s });
  p.wire();
  p.wire();
  assert.deepEqual(s.calls, []);
  const root = window.document.getElementById('mail');
  assert.ok(root.classList.contains('hidden'), '보이기 전에는 숨은 채');
  assert.ok(root.querySelector('#mtList') && root.querySelector('#mtSettings'));
  assert.ok(!root.querySelector('#mtEmpty').classList.contains('hidden'), '장부를 읽기 전에는 빈 목록 안내');
  assert.equal(root.querySelector('#mtState').textContent, '확인 전');
  assert.throws(() => createMailPanel({ root, $: () => null }), /sync/);
});

const { createMailPanel, htmlToText, checkMcpUrl, safeName } = await import('../panel.js');

console.log('순수 도우미');
t('htmlToText — 스크립트·스타일·머리는 통째로, 태그는 떼고, 문단·줄바꿈은 줄로, 문자 참조는 푼다', () => {
  assert.equal(htmlToText('<p>가&nbsp;나</p><p>다<br>라</p>'), '가 나\n다\n라');
  assert.equal(htmlToText('<style>x{}</style><script>alert(1)</script><div>&lt;b&gt; &amp; &#44032;&#xAC01;</div>'), '<b> & 가각');
  assert.equal(htmlToText('<table><tr><td>1</td><td>2</td></tr></table>'), '1\t2');
  assert.equal(htmlToText('<ul><li>하나</li><li>둘</li></ul>'), '• 하나\n• 둘');
  assert.equal(htmlToText('<img src=x onerror=alert(1)>남음'), '남음');
  assert.equal(htmlToText(null), '');
});
t('checkMcpUrl — http(s)://localhost · 127.0.0.1 만(옛 rerp/plussync.js 와 같은 규칙)', () => {
  assert.equal(checkMcpUrl('http://localhost:5001/mcp').ok, true);
  assert.equal(checkMcpUrl('https://127.0.0.1:5001/mcp').ok, true);
  assert.match(checkMcpUrl('http://evil.example.com:5001/mcp').error, /localhost · 127\.0\.0\.1.*evil\.example\.com/);
  assert.match(checkMcpUrl('file:///C:/x').error, /올바르지 않습니다/);
  assert.equal(checkMcpUrl('아무거나').ok, false);
});
t('safeName — 윈도·chrome.downloads 가 거절하는 글자는 _ 로, 길면 확장자를 살려 자른다', () => {
  assert.equal(safeName('a/b:c*?.xlsx'), 'a_b_c__.xlsx');
  assert.equal(safeName('견적 양식 회신 부탁_병합_20261015.xlsx'), '견적 양식 회신 부탁_병합_20261015.xlsx');
  assert.equal(safeName('  ..  '), '파일');
  const long = safeName(`${'가'.repeat(200)}.docx`);
  assert.equal(long.length, 150);
  assert.ok(long.endsWith('.docx'));
});

/* ---------------------------------------------------------- 진짜 패널 */

const { window } = new JSDOM('<!doctype html><body><nav class="tabs"><button id="tabMail" class="tab">메일</button></nav><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
const doc = window.document;
const $ = (id) => doc.getElementById(id);
const hidden = (id) => $(id).classList.contains('hidden');
const fire = (node, type) => node.dispatchEvent(new window.Event(type, { bubbles: true }));
const setVal = (node, v, type = 'change') => { node.value = v; fire(node, type); };
const check = (node, on) => { node.checked = on; fire(node, 'change'); };

const book = makeBook();
const s = fakeSync(book);
const logs = [];
const downloads = [];
const opened = [];
const copied = [];
const panel = createMailPanel({
  root: $('mail'), $, escapeHtml, sync: s,
  logEvent: (kind, ok, text, data) => logs.push({ kind, ok, text, data }),
  flash: () => {},
  download: async (f) => { downloads.push(f); },
  openTab: (url) => { opened.push(url); },
  copyText: async (text) => { copied.push(text); return true; },
  now: () => clock,
  confirmMs: 80,
});
panel.wire();

const card = (id) => $('mtList').querySelector(`.mt-item[data-id="${id}"]`);
const regInput = (id) => $('mtRegList').querySelector(`input[value="${id}"]`);
const regRows = () => [...$('mtRegList').querySelectorAll('.mt-reg-row')];
const expRow = (key) => [...$('mtExpect').querySelectorAll('tr[data-key]')].find((tr) => tr.dataset.key === key);
const expBtn = (key, text) => [...expRow(key).querySelectorAll('button')].find((b) => b.textContent === text);
const replyCard = (rid) => $('mtReplies').querySelector(`[data-reply="${rid}"]`);
// 받은 회신은 처음엔 모두 접혀 있다(2026-12-19) — 펼쳐야 보이는 본문 보기를 누를 때는 그 카드를 먼저 편다(접기 단추).
const unfold = (rid) => { const c = replyCard(rid); if (c?.classList.contains('folded')) c.querySelector('button.mt-reply-fold').click(); };
const replyBtn = (rid, act) => { if (act === 'body') unfold(rid); return replyCard(rid).querySelector(`[data-act="${act}"]`); };
const attBtn = (rid, aid, act) => replyCard(rid).querySelector(`.mt-att[data-att="${aid}"] [data-act="${act}"]`);
const bodyOf = (rid) => replyCard(rid).querySelector('.mt-body');
const mergeRows = () => [...$('mtMergeFiles').querySelectorAll('label')].map((l) => {
  const i = l.querySelector('input');
  return [l.querySelector('.mt-att-name').textContent, i.checked, i.disabled, l.querySelector('.mt-src').textContent];
});
const pick = (r, a) => $('mtMergeFiles').querySelector(`input[data-r="${r}"][data-a="${a}"]`);
const noMarkup = () => {
  assert.equal($('mail').querySelectorAll('script, img, iframe, object').length, 0, '메일에서 온 글이 화면 요소가 됐습니다');
  assert.equal(globalThis.__pwned, undefined);
  assert.equal(window.__pwned, undefined);
};

console.log('화면 뼈대 · 보이기');
t('#mail 안에 머리·등록 대화·목록·상세·설정이 서고(id 는 mt 접두), 보이기 전에는 숨어 있다', () => {
  for (const id of ['mtState', 'mtAuth', 'mtRefresh', 'mtRegister', 'mtStamp', 'mtSummary', 'mtReg', 'mtRegDays', 'mtRegQ', 'mtRegList', 'mtRegGo', 'mtRegCancel',
    'mtList', 'mtEmpty', 'mtDetail', 'mtBack', 'mtStatus', 'mtExpect', 'mtSent', 'mtReplies', 'mtMerge', 'mtMergeTpl', 'mtMergeFiles', 'mtMergeHdr', 'mtMergeMode',
    'mtMergeGo', 'mtMergeReport', 'mtAllZip', 'mtRemove', 'mtSettings', 'mtUrl', 'mtUserEmail', 'mtOwnByAddress', 'mtUseHeaders', 'mtRequireAccept', 'mtAutoAcceptSent', 'mtProbe']) {
    assert.ok($(id) && $('mail').contains($(id)), `${id} 가 #mail 안에 없습니다`);
  }
  assert.equal($('mtSettings').tagName, 'DETAILS');
  assert.ok(hidden('mail'));
  assert.ok(hidden('mtReg') && hidden('mtDetail') && hidden('mtAuth'));
});
await ta('show() — 장부를 읽어 그리고, 서버를 확인하는 동안 칩은 "확인 중…"', async () => {
  const g = gate();
  s.probeGate = g.p;
  await panel.show();
  assert.ok(!hidden('mail'));
  assert.equal(callsOf(s, 'load').length, 1);
  assert.equal($('mtState').dataset.state, 'checking');
  assert.equal($('mtState').textContent, '확인 중…');
  // 확인 필요 n 은 받을 곳 줄과 같은 셈(2026-12-18) — 판정(askMailReply)을 꽂지 않은 패널은 센 회신(r4)을 확인 필요로 세우지 않고, 받을 곳에 없는 사람의 회신(r6)은 연결 필요.
  assert.equal($('mtSummary').textContent, '진행 중 1 · 완료 1 · 연결 필요 1 · 보안 인증 필요 1', '정하지 않은 회신 가운데 받을 곳이 없는 것(r6 — 자동 회신 r5·배달 실패 r3 은 규칙으로 거부할 것이라 빼고) · 풀리지 않은 메일 보안 알림(r7 — r8 은 r1 로 풀림)');
  assert.equal($('mtStamp').textContent, '아직 갱신하지 않았습니다');
  assert.ok(panel.state().tick, '보이는 동안 "n분 전" 을 고치는 타이머');
  s.probeGate = null;
  g.open();
  await panel.state().bg;
});
t('서버가 살아 있고 갱신한 적이 없으면 저절로 새로고침(force 없이) — 칩은 연결됨', () => {
  assert.deepEqual(callsOf(s, 'refresh'), [['refresh', { force: false }]]);
  assert.equal($('mtState').dataset.state, 'ok');
  assert.equal($('mtState').textContent, 'Outlook 연결됨');
  assert.equal($('mtStamp').textContent, '마지막 갱신 방금');
  assert.equal($('mtMsg').textContent, '받은 메일 4건 · 새로 이어진 회신 1건(열 때)');
  assert.ok(logs.some((l) => l.kind === 'mail' && l.ok && /^메일 회신 갱신/.test(l.text)));
});
await ta('다시 열 때 마지막 갱신이 autoRefreshMin(10분) 안이면 찾지 않고, 지났으면 찾는다 · hide() 는 타이머를 치운다', async () => {
  panel.hide();
  assert.ok(hidden('mail'));
  assert.equal(panel.state().tick, null);
  clock += 5 * 60_000;
  await panel.show();
  await panel.state().bg;
  assert.equal(callsOf(s, 'refresh').length, 1);
  assert.match($('mtStamp').textContent, /^마지막 갱신 5분 전$/);
  panel.hide();
  clock += 6 * 60_000;
  await panel.show();
  await panel.state().bg;
  assert.equal(callsOf(s, 'refresh').length, 2);
  assert.match($('mtStamp').textContent, /^마지막 갱신 방금/);
});

console.log('연결 칩');
/** sync.probe 의 실패 꼴 — 던지지 않고 { ok:false, error:{kind,message,authUrl?}, kind } 로 돌려준다(sync.js). */
const probeFail = (kind, message, authUrl) => ({
  ok: false, server: null, tools: [], has: {}, missing: [], error: { kind, message, ...(authUrl ? { authUrl } : {}) }, kind, ...(authUrl ? { authUrl } : {}),
});
await ta('서버가 꺼져 있으면 "MCP 서버가 꺼져 있습니다(:5001)" — 설정의 연결 확인에도, 기록은 까닭이 바뀔 때만', async () => {
  s.probeOut = probeFail('offline', 'fetch failed');
  const before = logs.filter((l) => /^메일 서버 확인 실패/.test(l.text)).length;
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'offline' && !$('mtProbe').disabled, '꺼짐');
  assert.equal($('mtState').textContent, 'MCP 서버가 꺼져 있습니다(:5001)');
  assert.ok(hidden('mtAuth'));
  assert.match($('mtSetMsg').textContent, /꺼져 있습니다/);
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'offline' && !$('mtProbe').disabled);
  const fails = logs.filter((l) => /^메일 서버 확인 실패/.test(l.text));
  assert.equal(fails.length, before + 1, '꺼진 채 다시 확인해도 기록은 한 줄');
  assert.deepEqual(fails.at(-1), { kind: 'mail', ok: false, text: '메일 서버 확인 실패: Outlook MCP 서버가 꺼져 있습니다(http://localhost:5001/mcp)', data: { kind: 'offline' } });
});
await ta('로그인이 풀렸으면 "Microsoft 로그인 필요" 와 열기 — 누르면 로그인 주소를 새 탭으로(기록에는 남기지 않는다)', async () => {
  const url = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize?state=abc';
  s.probeOut = probeFail('auth', 'auth_required', url);
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'auth', '로그인 필요');
  assert.equal($('mtState').textContent, 'Microsoft 로그인 필요');
  assert.ok(!hidden('mtAuth'));
  $('mtAuth').click();
  assert.deepEqual(opened, [url]);
  assert.ok(!JSON.stringify(logs).includes('login.microsoftonline'));
});
await ta('필요한 도구가 없으면 "도구 없음: …" — 결과로 오든(ok:false · missing) 던지든(kind notool)', async () => {
  s.probeOut = { ok: false, server: 'outlook', tools: ['mail_query_url'], missing: ['test_handler', 'mail_attachment_download'], has: {} };
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'notool' && !$('mtProbe').disabled, '도구 없음');
  assert.equal($('mtState').textContent, '도구 없음: test_handler, mail_attachment_download');
  assert.ok(hidden('mtAuth'));
  s.probeErr = Object.assign(new Error('missing'), { kind: 'notool', missing: ['mail_attachment_meta'] });
  $('mtProbe').click();
  await until(() => $('mtState').textContent === '도구 없음: mail_attachment_meta' && !$('mtProbe').disabled);
});
await ta('다시 살아나면 연결됨', async () => {
  s.probeErr = null;
  s.probeOut = OK_PROBE;
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'ok' && !$('mtProbe').disabled);
  assert.equal($('mtSetMsg').textContent, '연결됨 — 연결됨 · 도구 6개');
});
await ta('지난 갱신이 로그인 때문에 실패했으면(lastSync.kind) 다시 열 때 칩이 "로그인 필요" 로 선다 — 도구 목록은 로그인 없이도 오므로', async () => {
  const keep = book.lastSync;
  book.lastSync = { at: clock, ok: false, error: '로그인이 필요합니다', fetched: 0, linked: 0, kind: 'auth' };
  panel.hide();
  await panel.show();
  await panel.state().bg;
  assert.equal($('mtState').dataset.state, 'auth');
  assert.ok(hidden('mtAuth'), '로그인 주소가 없으면 열기는 없다');
  assert.match($('mtStamp').textContent, /^갱신 실패 방금$/);
  book.lastSync = keep;
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'ok' && !$('mtProbe').disabled);
});

console.log('목록');
t('메일마다 N/M 배지 — 다 받으면 초록 "완료", 진행 중인 것이 위', () => {
  assert.deepEqual([...$('mtList').querySelectorAll('.mt-item')].map((b) => b.dataset.id), ['A', 'B']);
  assert.equal(card('A').querySelector('.mt-badge').textContent, '3/5');
  assert.ok(!card('A').querySelector('.mt-badge').classList.contains('done'));
  assert.equal(card('B').querySelector('.mt-badge').textContent, '완료');
  assert.ok(card('B').querySelector('.mt-badge').classList.contains('done'));
  assert.ok(card('B').classList.contains('done'));
  assert.ok(hidden('mtEmpty'));
});
t('받을 곳 칩은 이름 · 상태 글자(색만으로 가르지 않는다 — 인증이면 그 밑의 상태도, 2026-12-17) · 첨부 수(본문 그림은 빼고) · 회신 n통', () => {
  const chips = [...card('A').querySelectorAll('.mt-key')].map((k) => [k.textContent, [...k.classList].filter((c) => c !== 'mt-key').join()]);
  assert.deepEqual(chips, [['foo.com · 완료', 'done'], ['bar.com · 인증 · 기다림', 'held'], ['baz.com · 완료', 'done'], ['kim@krs.co.kr · 완료', 'done'], ['qux.com · 기다림', 'open'], ['zed.com · 제외', 'excluded']]);
  assert.equal(card('A').querySelector('.mt-key.held .mt-key-name').textContent, 'bar.com', '이름만 줄이고 상태는 따로');
  assert.equal(card('A').querySelector('.mt-people'), null, '일반 메일은 칩 — 위원 줄은 자문만');
  assert.match(card('A').querySelector('.mt-item-meta').textContent, /^2026-10-1\d 보냄 · 첨부 4 · 회신 6통 · 연결 필요 1 · 보안 인증 필요 1$/, '메일 보안 알림은 회신 수에 넣지 않는다');
  assert.doesNotMatch(card('B').querySelector('.mt-item-meta').textContent, /확인 필요/, '확인할 회신이 없으면 적지 않는다');
});
t('목록 칩의 인증 글자를 누르면 Outlook 에서 알림 메일 — 카드는 열리지 않고, 카드의 다른 곳·제목 단추는 지금처럼 상세(2026-12-18)', () => {
  // 2026-12-18 사용자 지정: "인증이 필요한 경우 outlook 열기 기능을 넣어줘 뱃지에"
  const chip = card('A').querySelector('.mt-key.held');
  const b = chip.querySelector('button.mt-state-open');
  assert.ok(b && b.type === 'button' && !b.disabled && b.tabIndex === 0, '인증 글자는 단추(키보드로도)');
  assert.deepEqual([b.textContent, b.dataset.act, b.dataset.url], ['인증', 'web', 'https://outlook.office365.com/owa/?ItemID=n7'], '인증만 단추 — 뒤의 · 기다림 은 글자, 상세 배지와 같은 메일');
  assert.equal(chip.textContent, 'bar.com · 인증 · 기다림', '글자는 그대로');
  assert.equal(b.getAttribute('aria-label'), '인증 — Outlook에서 메일 보안 알림 열기');
  assert.match(b.title, /^누르면 Outlook에서 메일 보안 알림을 엽니다 — 거기서 \[수신\]을 누르세요\n\d{4}-\d\d-\d\d \d\d:\d\d · .* — 메일 보안\(block@krs\.co\.kr\)/, '상세 칸과 같은 안내');
  assert.equal(card('A').querySelectorAll('button.mt-state-open').length, 1, '인증이 아닌 칩(완료·기다림·제외)은 눌리지 않는다');
  const [before, calls] = [opened.length, s.calls.length];
  b.click();
  assert.deepEqual(opened.slice(before), ['https://outlook.office365.com/owa/?ItemID=n7'], '그 알림 메일을 새 탭으로');
  assert.ok(hidden('mtDetail') && !hidden('mtListBox') && s.calls.length === calls, '카드는 열지 않고 상태도 바꾸지 않는다');
  // 카드는 단추가 아니다(단추 안에 단추를 둘 수 없다) — 제목이 상세를 여는 단추, 카드의 다른 곳(칩 이름·메타 줄)을 눌러도 상세.
  assert.equal(card('A').tagName, 'DIV');
  const title = card('A').querySelector('button.mt-item-open');
  assert.deepEqual([title.type, title.dataset.open, title.textContent, title.tabIndex], ['button', 'A', '견적 양식 회신 부탁', 0], '제목이 상세를 여는 단추(Tab·Enter)');
  for (const where of ['.mt-key.held .mt-key-name', '.mt-item-meta']) {
    card('A').querySelector(where).click();
    assert.ok(!hidden('mtDetail') && hidden('mtListBox'), `카드의 ${where} 를 눌러도 상세`);
    assert.equal($('mtHeader').querySelector('.mt-title').textContent, '견적 양식 회신 부탁');
    $('mtBack').click();
    assert.equal(doc.activeElement, card('A').querySelector('button.mt-item-open'), '돌아오면 그 카드의 제목 단추에 초점');
  }
  card('A').querySelector('button.mt-item-open').click();
  assert.ok(!hidden('mtDetail'), '제목 단추를 눌러도 상세');
  $('mtBack').click();
  assert.equal(opened.length, before + 1, '카드를 열 때 Outlook 을 열지 않는다');
});
t('메일에서 온 제목은 글자로만 — <img onerror> 가 요소가 되지 않는다', () => {
  assert.equal(card('B').querySelector('.mt-subj').textContent, '완료된 건 <img src=x onerror="globalThis.__pwned=1">');
  noMarkup();
});

console.log('등록 대화');
await ta('등록 + — 설정의 기간(30일)으로 보낸 메일을 불러오고, 그동안 aria-busy', async () => {
  const g = gate();
  s.listGate = g.p;
  $('mtRegister').click();
  assert.ok(!hidden('mtReg'));
  assert.equal($('mtRegister').getAttribute('aria-expanded'), 'true');
  assert.equal($('mtReg').getAttribute('aria-busy'), 'true');
  assert.equal($('mtRegDays').value, '30');
  assert.deepEqual([...$('mtRegDays').options].map((o) => o.value), ['7', '14', '30', '60']);
  assert.deepEqual(callsOf(s, 'listSent'), [['listSent', { days: 30 }]]);
  s.listGate = null;
  g.open();
  await until(() => $('mtReg').getAttribute('aria-busy') === 'false');
  assert.equal(regRows().length, 4);
});
t('이미 등록된 메일은 잠기고 "등록됨" — 나머지는 고를 수 있다', () => {
  assert.ok(regInput('A').disabled);
  assert.match(regInput('A').closest('li').textContent, /등록됨/);
  for (const id of ['n1', 'n2', 'n3']) {
    assert.ok(!regInput(id).disabled);
    assert.doesNotMatch(regInput(id).closest('li').textContent, /등록됨/);
  }
  assert.ok($('mtRegGo').disabled, '고른 것이 없으면 잠김');
  assert.match(regInput('n1').closest('li').querySelector('.mt-reg-prev').textContent, /견적서를 보내 주세요/);
});
await ta('기간을 바꾸면 그 기간으로 다시 불러온다', async () => {
  setVal($('mtRegDays'), '14');
  await until(() => callsOf(s, 'listSent').length === 2 && $('mtReg').getAttribute('aria-busy') === 'false');
  assert.deepEqual(callsOf(s, 'listSent')[1], ['listSent', { days: 14 }]);
});
t('제목으로 거르기 — 맞는 것이 없으면 한 줄 알림', () => {
  setVal($('mtRegQ'), '견적', 'input');
  assert.deepEqual(regRows().map((li) => li.querySelector('input').value), ['A', 'n1', 'n3']);
  setVal($('mtRegQ'), 'zzz', 'input');
  assert.equal(regRows().length, 0);
  assert.match($('mtRegList').textContent, /거른 결과가 없습니다/);
  setVal($('mtRegQ'), '', 'input');
  assert.equal(regRows().length, 4);
});
await ta('등록이 통째로 실패하면(sync.register 는 던지지 않고 error 를 싣는다) 결과 줄에 오류, 로그인 문제면 칩도', async () => {
  const url = 'https://login.microsoftonline.com/x?state=reg';
  s.regOut = { added: [], skipped: [], errors: ['Microsoft 로그인이 필요합니다'], error: { kind: 'auth', message: 'Microsoft 로그인이 필요합니다', authUrl: url } };
  const refreshes = callsOf(s, 'refresh').length;
  check(regInput('n2'), true);
  $('mtRegGo').click();
  await until(() => /오류 1/.test($('mtRegMsg').textContent) && $('mtReg').getAttribute('aria-busy') === 'false');
  assert.equal($('mtRegMsg').textContent, '등록 0 · 건너뜀 0 · 오류 1: Microsoft 로그인이 필요합니다');
  assert.match($('mtRegMsg').className, /error/);
  assert.equal($('mtState').dataset.state, 'auth');
  assert.ok(!hidden('mtAuth'));
  assert.equal(callsOf(s, 'refresh').length, refreshes, '하나도 등록하지 못했으면 찾지 않는다');
  assert.ok(logs.some((l) => !l.ok && l.text === '메일 등록: 등록 0 · 건너뜀 0 · 오류 1: Microsoft 로그인이 필요합니다'));
  assert.ok(!regInput('n2').checked, '고른 것은 비운다');
  assert.ok(!hidden('mtReg'), '실패하면 등록 칸은 열어 둔다');
  // 메일마다 까닭 — 그 줄에 '등록 실패' 와 까닭 한 줄, 다시 고를 수 있다(2026-12-17).
  const row = regInput('n2').closest('li');
  assert.equal(row.querySelector('.mt-chip.reg-fail').textContent, '등록 실패');
  assert.equal(row.querySelector('.mt-reg-why').textContent, 'Microsoft 로그인이 필요합니다');
  assert.ok(!regInput('n2').disabled);
  s.regOut = null;
});
await ta('고른 것만 sync.register 로 — 거르기를 해도 고른 것은 남고, 등록 중에는 aria-busy, 여러 건이 다 되면 등록 칸을 닫고 목록에서 "새로 등록" 으로 강조, 곧바로 한 번 새로고침(2026-12-17)', async () => {
  const refreshes = callsOf(s, 'refresh').length;
  check(regInput('n1'), true);
  check(regInput('n3'), true);
  assert.equal($('mtRegGo').textContent, '선택 등록 (2)');
  assert.ok(!$('mtRegGo').disabled);
  setVal($('mtRegQ'), '회의', 'input');
  setVal($('mtRegQ'), '', 'input');
  assert.ok(regInput('n1').checked && regInput('n3').checked && !regInput('n2').checked);
  const g = gate();
  s.regGate = g.p;
  $('mtRegGo').click();
  assert.equal($('mtReg').getAttribute('aria-busy'), 'true');
  assert.ok($('mtRegGo').disabled);
  s.regGate = null;
  g.open();
  await until(() => hidden('mtReg'), '등록 뒤 등록 칸이 닫힌다');
  assert.deepEqual(callsOf(s, 'register').at(-1), ['register', ['n1', 'n3']]);
  assert.equal($('mtRegister').getAttribute('aria-expanded'), 'false');
  assert.ok(!hidden('mtListBox') && hidden('mtDetail'), '여러 건이면 목록에서 보인다');
  assert.equal($('mtList').querySelectorAll('.mt-item').length, 4);
  assert.deepEqual([...$('mtList').querySelectorAll('.mt-row.mt-new .mt-item')].map((b) => b.dataset.id).sort(), ['n1', 'n3'], '새로 등록한 카드만 강조');
  assert.equal(card('n1').querySelector('.mt-chip.new').textContent, '새로 등록');
  assert.ok(!card('A').querySelector('.mt-chip.new'));
  assert.equal($('mtSummary').textContent, '진행 중 3 · 완료 1 · 연결 필요 1 · 보안 인증 필요 1');
  assert.ok(logs.some((l) => l.ok && l.text === '메일 등록: 등록 2 · 건너뜀 0'));
  // 등록 전에 이미 와 있던 회신이 바로 이어지게 — 알림 줄은 "등록했습니다" 를 남긴 채 갱신 결과를 잇고, 칩도 연결됨으로 돌아온다.
  await until(() => callsOf(s, 'refresh').length === refreshes + 1 && !$('mtRefresh').disabled, '등록 뒤 새로고침');
  assert.deepEqual(callsOf(s, 'refresh').at(-1), ['refresh', { force: false }]);
  assert.equal($('mtMsg').textContent, '등록했습니다: 새 견적 요청 외 1건 · 받은 메일 4건 · 새로 이어진 회신 1건');
  assert.equal($('mtState').dataset.state, 'ok');
  assert.ok(card('n3').closest('.mt-row').classList.contains('mt-new'), '갱신으로 다시 그려도 강조는 잠깐 남는다');
});
await ta('한 건이 되면 등록 칸을 닫고 그 메일 상세를 연다 — 고치는 칸은 펴지 않고 받을 것 칸에 Claude 가 만드는 일이 보인다(Claude 가 없으면 그 까닭과 직접 적으라는 말). 주의(warnings — 서버가 주지 않은 큰 첨부)는 오류가 아니다: 알림 줄에 함께, 기록은 성공 한 줄', async () => {
  const warn = '큰 첨부 1개는 서버가 바이트를 주지 않았습니다 — "서버에 저장" 으로 받으세요: 안내.pdf';
  s.regWarn = [warn];
  $('mtRegister').click();
  await until(() => !hidden('mtReg') && $('mtReg').getAttribute('aria-busy') === 'false' && regInput('n2'), '등록 칸');
  assert.ok(regInput('n1').disabled && regInput('n3').disabled, '이미 등록한 것은 "등록됨"');
  const before = logs.filter((l) => /^메일 등록/.test(l.text)).length;
  const refreshes = callsOf(s, 'refresh').length;
  check(regInput('n2'), true);
  $('mtRegGo').click();
  await until(() => !hidden('mtDetail') && hidden('mtReg'), '상세가 열린다');
  assert.equal($('mtHeader').querySelector('.mt-title').textContent, '회의록 공유');
  assert.ok(!$('mtAsks').classList.contains('editing'), '고치는 칸은 펴지 않는다 — 받을 것은 Claude 가 저절로 만든다(2026-12-18)');
  assert.match($('mtAsksBody').textContent, /Claude 를 쓸 수 없어 받을 것 목록을 만들지 못했습니다 — 회신만 셉니다. 받을 것 정하기로 직접 적을 수 있습니다./);
  assert.equal($('mtAsks').querySelector('[data-act="ask-edit"]').textContent, '받을 것 정하기');
  assert.ok(!$('mtAsks').querySelector('[data-act="ask-auto"]'), 'Claude 가 없으면 다시 받기도 없다');
  const regLogs = logs.filter((l) => /^메일 등록/.test(l.text));
  assert.equal(regLogs.length, before + 1, '한 번 등록에 기록 한 줄');
  assert.deepEqual([regLogs.at(-1).ok, regLogs.at(-1).text, regLogs.at(-1).data.warnings], [true, '메일 등록: 등록 1 · 건너뜀 0', [warn]]);
  await until(() => callsOf(s, 'refresh').length === refreshes + 1 && !$('mtRefresh').disabled, '등록 뒤 새로고침');
  assert.equal($('mtMsg').textContent, `등록했습니다: 회의록 공유 — 주의: ${warn} · 받은 메일 4건 · 새로 이어진 회신 1건`);
  assert.doesNotMatch($('mtMsg').className, /error/);
  assert.match($('mtAsksBody').textContent, /Claude 를 쓸 수 없어/, '갱신으로 다시 그려도 그대로');
  s.regWarn = null;
  $('mtBack').click();
});
await ta('일부만 되면 등록 칸을 열어 둔 채 메일마다 까닭(방금 등록됨 · 등록 실패와 까닭) — 된 것은 목록에서 강조, 실패한 줄은 다시 고를 수 있다', async () => {
  s.sent.push({ id: 'n4', subject: '견적서 요청', from: { name: '나', address: ME }, receivedAt: at('2026-10-14'), preview: '' },
    { id: 'n5', subject: '지운 메일', from: { name: '나', address: ME }, receivedAt: at('2026-10-14'), preview: '' });
  $('mtRegister').click();
  await until(() => !hidden('mtReg') && $('mtReg').getAttribute('aria-busy') === 'false' && regInput('n5'), '등록 칸');
  const it4 = restat(baseItem('n4', '견적서 요청', at('2026-10-14'), { to: [{ name: '', address: 'n@new.com' }], expect: [exp('new.com', 'open', ['n@new.com'])] }));
  book.items.push(it4);
  const why = '보낸 편지함에서 이 메일을 찾지 못했습니다(지웠거나 임시 보관 메일)';
  s.regOut = { added: [it4], skipped: [], errors: ['보낸 메일을 찾지 못했습니다: n5'], warnings: [], failed: [{ id: 'n5', message: why }] };
  check(regInput('n4'), true);
  check(regInput('n5'), true);
  $('mtRegGo').click();
  await until(() => $('mtReg').getAttribute('aria-busy') === 'false' && /^등록 1/.test($('mtRegMsg').textContent), '등록 결과');
  assert.ok(!hidden('mtReg'), '실패가 있으면 등록 칸은 열어 둔다');
  assert.equal($('mtRegMsg').textContent, '등록 1 · 건너뜀 0 · 오류 1: 보낸 메일을 찾지 못했습니다: n5');
  assert.match($('mtRegMsg').className, /error/);
  assert.equal(regInput('n4').closest('li').querySelector('.mt-chip.reg').textContent, '방금 등록됨');
  assert.ok(regInput('n4').disabled);
  assert.equal(regInput('n5').closest('li').querySelector('.mt-chip.reg-fail').textContent, '등록 실패');
  assert.equal(regInput('n5').closest('li').querySelector('.mt-reg-why').textContent, why);
  assert.ok(!regInput('n5').disabled && !regInput('n5').checked, '실패한 줄은 다시 고를 수 있다');
  assert.ok(card('n4').closest('.mt-row').classList.contains('mt-new'), '된 것은 목록에서 강조');
  await until(() => !$('mtRefresh').disabled && /^등록했습니다: 견적서 요청 · 받은 메일/.test($('mtMsg').textContent), '등록 뒤 새로고침');
  s.regOut = null;
  s.sent = s.sent.filter((m) => !['n4', 'n5'].includes(m.id));
  book.items = book.items.filter((x) => x.id !== 'n4');
  panel.state().fresh.clear();
});
t('닫기', () => {
  $('mtRegCancel').click();
  assert.ok(hidden('mtReg'));
  assert.equal($('mtRegister').getAttribute('aria-expanded'), 'false');
});

console.log('상세');
t('양식이 없는 메일은 병합 칸이 없다 · 뒤로', () => {
  card('B').click();
  assert.ok(hidden('mtListBox') && !hidden('mtDetail'));
  assert.equal($('mtStatus').textContent, '2/2 · 완료');
  assert.ok(hidden('mtMerge'));
  noMarkup();
  $('mtBack').click();
  assert.ok(!hidden('mtListBox') && hidden('mtDetail'));
});
t('목록을 누르면 상세 — 머리(제목·받는 사람·참조) · 상태 줄 · 받을 곳 표와 단추', () => {
  card('A').click();
  assert.ok(hidden('mtListBox') && !hidden('mtDetail'));
  const cards = [...$('mtDetail').children].filter((n) => n.classList.contains('card'));
  assert.deepEqual([...cards[0].querySelectorAll('#mtHeader, #mtSentAtts, #mtProgress')].map((n) => n.id), ['mtHeader', 'mtSentAtts', 'mtProgress'],
    '첫 카드는 보낸 메일 머리 → 첨부 → 회신 현황(첨부는 회신 현황 위, 2026-10-17 사용자 지정)');
  assert.ok(cards[0].contains($('mtSent')) && cards[2].contains($('mtExpect')), '보낸 메일 → 수신처별 회신 차례(2026-10-16 사용자 지정)');
  assert.equal(cards[1], $('mtAsks'), '그 사이에 받을 것 — 내가 무엇을 받으려 했는지(2026-12-17)');
  assert.ok($('mtSent').querySelector('.mt-sent-top .mt-header-label .mt-dir-icon svg') && $('mtSent').querySelector('.mt-sent-top #mtSentBody'), '보낸 메일 머리 줄에 보낸 아이콘과 본문 보기');
  assert.ok($('mtReplies').closest('.card').querySelector('.mt-h .mt-dir-icon.in svg'), '받은 회신 제목에 받은 아이콘');
  assert.equal($('mtHeader').querySelector('.mt-title').textContent, '견적 양식 회신 부탁');
  assert.match($('mtHeader').textContent, /김철수 <a@foo\.com>, c@bar\.com/);
  assert.match($('mtHeader').textContent, /참조박영희 <kim@krs\.co\.kr>/);
  const fold = $('mtHeader').querySelector('details.mt-meta-fold');
  assert.ok(fold && !fold.open && fold.contains($('mtHeader').querySelector('.mt-meta')) && fold.contains($('mtHeader').querySelector('[data-act="web"]')),
    '보낸 날·받는 사람·참조·Outlook 링크는 접혀 선다(2026-10-16 사용자 지정)');
  assert.match(fold.querySelector('summary').textContent, / · 받는 사람 2명 · 참조 1명$/);
  assert.equal($('mtStatus').textContent, '3/5 · 진행 중 · 제외 1');
  const btns = (key) => [...expRow(key).querySelectorAll('.mt-btns button')].map((b) => b.textContent);
  assert.deepEqual(btns('bar.com'), ['완료로 표시', '제외'], '알림은 인증 배지 자체가 연다 — 줄의 알림 열기 단추는 겹쳐서 뺐다(2026-12-17)');
  assert.equal(expRow('bar.com').querySelector('.mt-state-cell button')?.textContent, '인증 · 기다림');
  assert.deepEqual(btns('foo.com'), ['제외'], '회신으로 완료된 곳은 회신의 "거부" 로 되돌린다');
  assert.deepEqual(btns('addr:kim@krs.co.kr'), ['되돌리기', '제외'], '손으로 정한 것만 되돌리기');
  assert.deepEqual(btns('zed.com'), ['포함']);
  assert.match(expRow('foo.com').querySelector('.mt-who').textContent, /^a@foo\.com · 2026-10-1\d$/);
  assert.ok(expRow('addr:kim@krs.co.kr').querySelector('.mt-manual'), '손으로 정한 것은 표시');
});
await ta('Outlook 에서 열기 — webLink 를 새 탭으로', async () => {
  $('mtHeader').querySelector('[data-act="web"]').click();
  assert.equal(opened.at(-1), 'https://outlook.office365.com/owa/?ItemID=A');
});
await ta('접힌 받는 사람 칸을 펼친다(다음 검사가 다시 그려도 펼친 채인지 본다)', async () => {
  const fold = $('mtHeader').querySelector('.mt-meta-fold');
  const toggled = new Promise((r) => fold.addEventListener('toggle', r, { once: true }));
  fold.open = true;
  await toggled;
});
await ta('받을 곳 단추 → sync.expect(itemId, key, state) — 되돌리기·포함은 \'auto\'(손 표시를 풀고 회신대로), 다시 그려 N/M 이 바뀐다', async () => {
  expBtn('bar.com', '완료로 표시').click();
  await until(() => $('mtStatus').textContent.startsWith('4/5'));
  assert.ok(expRow('bar.com').querySelector('.mt-manual'));
  assert.ok($('mtHeader').querySelector('.mt-meta-fold').open, '펼친 받는 사람 칸은 다시 그려도 펼친 채');
  expBtn('zed.com', '포함').click();
  await until(() => $('mtStatus').textContent.startsWith('4/6'));
  expBtn('bar.com', '되돌리기').click();
  await until(() => $('mtStatus').textContent.startsWith('3/6'));
  assert.ok(!expRow('bar.com').querySelector('.mt-manual'));
  expBtn('zed.com', '제외').click();
  await until(() => $('mtStatus').textContent === '3/5 · 진행 중 · 제외 1');
  assert.deepEqual(callsOf(s, 'expect'), [
    ['expect', 'A', 'bar.com', 'done'], ['expect', 'A', 'zed.com', 'auto'], ['expect', 'A', 'bar.com', 'auto'], ['expect', 'A', 'zed.com', 'excluded'],
  ]);
  assert.ok(logs.some((l) => l.ok && l.text === '받을 곳 bar.com: 회신대로 셉니다'));
});
await ta('받을 곳 추가 — 표 아래 칸에 주소를 넣으면 sync.addExpect, 보낸 메일의 받는 사람에는 서지 않는다(2026-12-16 "추가도 넣으면 좋을듯 한데")', async () => {
  const submit = () => $('mtExpectAdd').querySelector('button').click();
  const before = s.book().items.find((x) => x.id === 'A');
  const kept = [before.to.length, before.expect.length];
  submit();
  assert.equal($('mtMsg').textContent, '추가할 메일 주소를 넣어 주세요.');
  $('mtExpectAddr').value = 'C@bar.com';
  submit();
  assert.equal($('mtMsg').textContent, '이미 받을 곳에 있는 주소입니다.');
  assert.deepEqual(callsOf(s, 'addExpect'), []);
  $('mtExpectAddr').value = '박새롬 <New@Right.org>';
  submit();
  await until(() => expRow('addr:new@right.org'));
  await until(() => $('mtExpectAddr').value === '');
  assert.deepEqual(callsOf(s, 'addExpect'), [['addExpect', 'A', 'new@right.org']]);
  assert.equal(expRow('addr:new@right.org').querySelector('.mt-manual').textContent, '추가');
  assert.match($('mtHeader').querySelector('summary').textContent, / · 받는 사람 2명 · /);
  assert.doesNotMatch($('mtHeader').textContent, /new@right\.org/);
  assert.ok(logs.every((l) => !/new@right\.org/.test(l.text)), '활동 로그에 주소를 남기지 않는다');
  // 뒤 검사는 더하기 전의 장부로
  const it = s.book().items.find((x) => x.id === 'A');
  [it.to.length, it.expect.length] = kept;
  await s.expect('A', 'zed.com', 'excluded');
  s.calls.pop();
  $('mtBack').click();
  card('A').click();
});
await ta('예전에 추적만 끝낸 메일(파일은 남음)은 "닫음" — 다시 추적 → sync.close(itemId, false)', async () => {
  assert.equal($('mtClose').textContent, '완료');
  await s.close('A', true);
  $('mtBack').click();
  card('A').click();
  assert.ok($('mtStatus').textContent.endsWith(' · 닫음'));
  assert.equal($('mtClose').textContent, '다시 추적');
  $('mtClose').click();
  await until(() => !$('mtStatus').textContent.endsWith(' · 닫음') && !$('mtClose').disabled);
  assert.deepEqual(callsOf(s, 'close'), [['close', 'A', true], ['close', 'A', false]]);
});
const chipsOf = (rid) => [...replyCard(rid).querySelectorAll('.mt-reply-top .mt-chip')].map((c) => c.textContent);
const reviewBtn = (rid, state) => replyCard(rid).querySelector(`[data-act="review"][data-state="${state}"]`);
t('회신 카드 — 종류 칩 · 확인 칩(확인 필요/수락/거부) · 집계됨, 수락/거부는 지금 상태가 아닌 쪽만, 받을 곳이 없으면 수락 잠김, 후보·대상 아님에는 연결', () => {
  assert.equal($('mtReplyCount').textContent, '6');
  assert.deepEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map(chipsOf), [
    ['회신', '수락'], ['후보', '확인 필요'], ['배달 실패', '확인 필요'], ['회신', '확인 필요', '집계됨'], ['자동 회신', '확인 필요'], ['대상 아님', '확인 필요'],
  ]);
  const acts = (rid) => [...replyCard(rid).querySelectorAll('[data-act="review"]')].map((b) => `${b.textContent}${b.disabled ? '(잠김)' : ''}`);
  assert.deepEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6'].map(acts), [['거부'], ['수락', '거부'], ['수락(잠김)', '거부'], ['수락', '거부'], ['수락', '거부'], ['수락(잠김)', '거부']]);
  assert.ok(replyCard('r1').classList.contains('accepted') && replyCard('r4').classList.contains('pending'));
  assert.ok(!replyCard('r1').querySelector('.mt-link-key'));
  assert.equal(replyCard('r2').querySelector('.mt-link-key').value, 'bar.com', '후보는 짐작한 받을 곳이 골라져 있다');
  assert.ok(replyCard('r3').querySelector('.mt-link-key') && replyCard('r6').querySelector('.mt-link-key'));
});
t('메일 보안이 붙잡은 회신 — 카드가 아니라 받은 회신 맨 위의 "보안 인증 필요" 알림 한 줄, 원 메일이 이어진 것은 보이지 않는다, 받을 곳 줄에 칩(2026-12-16)', () => {
  const notes = [...$('mtReplies').querySelectorAll('.mt-held')];
  assert.deepEqual(notes.map((n) => n.dataset.reply), ['r7'], 'r8 은 r1(같은 사람·같은 제목)로 풀렸다');
  assert.equal($('mtReplies').firstElementChild, notes[0], '받은 회신 맨 위');
  assert.equal($('mtReplies').querySelectorAll('.mt-reply').length, 6, '알림은 회신 카드가 아니다');
  const n = notes[0];
  assert.equal(n.querySelector('strong').textContent, '보안 인증 필요');
  assert.match(n.querySelector('.mt-held-who').textContent, /^박 · c@bar\.com · /);
  assert.match(n.querySelector('.mt-held-hint').textContent, /\[수신\]/);
  assert.deepEqual([...n.querySelectorAll('button')].map((b) => [b.dataset.act, b.dataset.url]), [['web', 'https://outlook.office365.com/owa/?ItemID=n7']], '수락·거부·본문 없이 Outlook에서 열기만');
  assert.match(n.title, /block@krs\.co\.kr.*\[수신\]/);
  // 2026-12-16 사용자 지정: "인증이 필요한건 인증이라고 표기해줘" — 기다림 대신 인증, 줄에서 바로 알림을 연다.
  // 2026-12-17 — 인증 밑의 회신 상태도 함께(목록 칩과 같은 글자): 인증 알림이 그 곳의 다른 회신 상태를 가리지 않게.
  const cell = expRow('bar.com').querySelector('.mt-state-cell');
  assert.deepEqual([cell.textContent, cell.querySelector('.mt-expect-state').textContent, cell.dataset.docs], ['인증 · 기다림', '인증', 'held']);
  assert.match(cell.title, /block@krs\.co\.kr.*\[수신\]/);
  assert.ok(expRow('bar.com').classList.contains('open'), '세지는 않는다 — 회신 상태는 기다림');
  assert.deepEqual([...expRow('bar.com').querySelectorAll('button:not(.mt-mail-open)')].map((b) => b.textContent), ['인증 · 기다림', '완료로 표시', '제외'], '줄에서 바로 여는 것은 배지 — 따로 있던 알림 열기 단추는 뺐다');
  assert.equal(expRow('bar.com').querySelector('.mt-state-cell [data-act="web"]').dataset.url, 'https://outlook.office365.com/owa/?ItemID=n7');
  assert.equal(expRow('foo.com').querySelector('.mt-expect-state').textContent, '완료', '풀린 곳(foo.com — r8)에는 없다');
  // 2026-12-17 사용자 지정: "여기 인증 뱃지 자체가 outlook 에서 열기로 바로 가기 했으면 좋겠는데" — 배지 자체가 알림 메일을 여는 단추(키보드로도 눌린다).
  const badge = cell.querySelector('button.mt-state-open');
  assert.ok(badge && badge.type === 'button' && !badge.disabled && badge.tabIndex === 0, '인증 배지는 단추');
  assert.deepEqual([badge.dataset.act, badge.dataset.url, badge.textContent], ['web', 'https://outlook.office365.com/owa/?ItemID=n7', '인증 · 기다림'], '받은 회신의 알림과 같은 메일, 글자는 그대로');
  assert.match(cell.title, /^누르면 Outlook에서 메일 보안 알림을 엽니다 — 거기서 \[수신\]을 누르세요\n\d{4}-\d\d-\d\d \d\d:\d\d · /, '누르면 무엇을 여는지 앞세우고 받은 시각 · 제목 — 안내는 남긴다');
  assert.equal(badge.getAttribute('aria-label'), '인증 · 기다림 — Outlook에서 메일 보안 알림 열기');
  const [before, calls] = [opened.length, s.calls.length];
  badge.click();
  assert.deepEqual(opened.slice(before), ['https://outlook.office365.com/owa/?ItemID=n7'], '누르면 그 알림 메일을 새 탭으로(받은 회신의 Outlook에서 열기와 같은 길)');
  assert.ok(expRow('bar.com').classList.contains('open') && s.calls.length === calls, '상태는 바꾸지 않는다(sync 를 부르지 않는다)');
  for (const key of ['foo.com', 'addr:kim@krs.co.kr', 'zed.com']) assert.equal(expRow(key).querySelector('.mt-state-cell button'), null, `인증이 아닌 상태 배지는 눌리지 않는다(${key})`);
});
await ta('수락/거부 → sync.review(itemId, replyId, state) — 거부하면 받을 곳이 다시 기다림(N/M 내려감)·병합 칸에서 잠김, 수락하면 되돌아온다', async () => {
  reviewBtn('r1', 'rejected').click();
  await until(() => replyCard('r1').classList.contains('rejected') && $('mtStatus').textContent.startsWith('2/5'), '거부');
  assert.deepEqual(chipsOf('r1'), ['회신', '거부']);
  assert.ok(!reviewBtn('r1', 'rejected') && reviewBtn('r1', 'accepted'), '거부한 뒤에는 수락만');
  assert.deepEqual([...expRow('foo.com').querySelectorAll('button:not(.mt-mail-open)')].map((b) => b.textContent), ['완료로 표시', '제외'], '받을 곳이 다시 기다림');
  const row = mergeRows().find((r) => r[0] === '견적_foo.xlsx');
  assert.deepEqual(row.slice(1, 3), [false, true]);
  assert.match(row[3], /^foo\.com · 김철수 <a@foo\.com> · 2026-10-1\d · 거부한 회신 — 수락하면 합칠 수 있습니다$/);
  assert.ok($('mtMergeFiles').querySelector('.mt-rejected'));
  assert.ok(!$('mtMergeGo').disabled, '다른 회신 첨부가 남아 있다');
  reviewBtn('r1', 'accepted').click();
  await until(() => replyCard('r1').classList.contains('accepted') && $('mtStatus').textContent.startsWith('3/5'), '수락');
  assert.deepEqual(mergeRows().find((r) => r[0] === '견적_foo.xlsx').slice(1, 3), [true, false], '수락하면 다시 고를 수 있다');
  reviewBtn('r5', 'accepted').click();
  await until(() => $('mtStatus').textContent.startsWith('4/5'), '자동 회신 수락');
  assert.deepEqual(chipsOf('r5'), ['자동 회신', '수락'], '자동 회신도 수락하면 센다');
  reviewBtn('r5', 'rejected').click();
  await until(() => $('mtStatus').textContent.startsWith('3/5'), '자동 회신 거부');
  assert.deepEqual(callsOf(s, 'review'), [['review', 'A', 'r1', 'rejected'], ['review', 'A', 'r1', 'accepted'], ['review', 'A', 'r5', 'accepted'], ['review', 'A', 'r5', 'rejected']]);
  assert.ok(logs.some((l) => l.ok && l.text === '회신을 거부했습니다 — 받을 곳은 다시 기다립니다'));
  assert.ok(logs.some((l) => l.ok && l.text === '회신을 수락했습니다 — 받을 곳을 완료로 셉니다'));
  assert.match($('mtSummary').textContent, / · 연결 필요 1 · 보안 인증 필요 1$/, '사람이 정한 회신(r1 수락 · r5 거부)은 세지 않고, 받을 곳이 없는 r6 만 남는다');
  assert.equal(callsOf(s, 'counted').length, 0, '옛 세기/빼기는 부르지 않는다');
});
await ta('후보·대상 아님은 받을 곳을 골라 연결 → sync.link(itemId, replyId, key)', async () => {
  replyBtn('r2', 'link').click();
  await until(() => callsOf(s, 'link').length === 1 && !replyCard('r2').querySelector('.mt-link-key'));
  setVal(replyCard('r3').querySelector('.mt-link-key'), 'qux.com');
  replyBtn('r3', 'link').click();
  await until(() => callsOf(s, 'link').length === 2);
  assert.deepEqual(callsOf(s, 'link'), [['link', 'A', 'r2', 'bar.com'], ['link', 'A', 'r3', 'qux.com']]);
  await until(() => replyCard('r3').querySelector('.mt-reply-meta').textContent === 'postmaster@qux.com → qux.com');
});
await ta('회신 본문은 글자로만 — <script> · <img onerror> 가 요소가 되지 않고 실행되지 않는다', async () => {
  replyBtn('r1', 'body').click();
  await until(() => !bodyOf('r1').classList.contains('hidden') && bodyOf('r1').textContent !== '읽는 중…', '본문');
  assert.equal(bodyOf('r1').textContent, '회신입니다 <b>굵게</b>\n끝');
  assert.equal(bodyOf('r1').children.length, 0);
  assert.equal(replyBtn('r1', 'body').textContent, '본문 접기');
  // text/plain 본문은 꺾쇠까지 그대로 글자로.
  replyBtn('r4', 'body').click();
  await until(() => bodyOf('r4').textContent === '<script>plain</script> 그대로 글자');
  noMarkup();
  assert.equal(callsOf(s, 'bodies').filter((c) => c[1] === 'A').length, 1, '본문은 한 번 읽어 둔다(n2 는 받을 것 정하기가 읽은 것)');
  replyBtn('r4', 'body').click();
  assert.ok(bodyOf('r4').classList.contains('hidden'));
});
await ta('보낸 메일 본문 보기 — 머리·스타일은 빼고 글자로', async () => {
  $('mtSentBody').click();
  await until(() => !hidden('mtSentText') && $('mtSentText').textContent !== '읽는 중…');
  assert.equal($('mtSentText').textContent, '안녕하세요, 양식을 보냅니다.\n둘째 줄');
  assert.equal($('mtSentBody').getAttribute('aria-expanded'), 'true');
  $('mtSentBody').click();
  assert.ok(hidden('mtSentText'));
});
await ta('회신 첨부 내려받기 — 금고(sync.files)의 바이트로 {name, bytes, mime}', async () => {
  attBtn('r1', 'a1', 'dl').click();
  await until(() => downloads.length === 1);
  assert.equal(downloads[0].name, '견적_foo.xlsx');
  assert.deepEqual([...downloads[0].bytes], [5, 6, 7]);
  assert.equal(downloads[0].mime, MIME_X);
  assert.deepEqual(callsOf(s, 'files'), [['files', 'A']]);
});
await ta('보낸 메일의 첨부 — 양식 칩, 본문 그림은 빼고, 받아 둔 것은 내려받기(볼 수 있는 형식은 미리보기도) · 서버가 주지 않은 것은 서버에 저장 · 파일이 아닌 것은 "받지 않음"', async () => {
  const rows = [...$('mtSentAtts').querySelectorAll('.mt-att')];
  assert.deepEqual(rows.map((li) => li.querySelector('.mt-att-name').textContent), ['견적양식.xlsx', '회신서.docx', '안내.pdf', '전달한 메일']);
  assert.deepEqual(rows.map((li) => !!li.querySelector('.mt-chip.tpl')), [true, true, false, false]);
  assert.deepEqual(rows.map((li) => li.querySelector('[data-act]:not([data-act="preview"])')?.dataset.act || li.querySelector('.mt-att-off')?.textContent), ['dl', 'dl', 'server', '받지 않음']);
  // 받아 둔 것 중 볼 수 있는 형식(Word)만 내려받기 앞에 미리보기 — 엑셀·서버가 주지 않은 것·파일이 아닌 것은 없다(2026-12-18, preview.test.mjs).
  assert.deepEqual(rows.map((li) => !!li.querySelector('.mt-att-acts > [data-act="preview"] + [data-act="dl"]')), [false, true, false, false]);
  rows[0].querySelector('[data-act="dl"]').click();
  await until(() => downloads.length === 2);
  assert.equal(downloads[1].name, '견적양식.xlsx');
  assert.deepEqual([...downloads[1].bytes], [1, 2, 3, 4]);
  assert.equal(callsOf(s, 'files').length, 1, '첨부 목록도 한 번 읽어 둔다');
});
await ta('서버가 보내 주지 않은 큰 첨부 — 서버에 저장 → sync.fetchServerCopy → 경로가 서고 복사할 수 있다', async () => {
  attBtn('r4', 'a4', 'server').click();
  await until(() => replyCard('r4').querySelector('.mt-path'), '서버 경로');
  assert.deepEqual(callsOf(s, 'fetchServerCopy'), [['fetchServerCopy', 'A', 'r4', 'a4']]);
  assert.equal(replyCard('r4').querySelector('.mt-path').textContent, SERVER_PATH);
  assert.equal($('mtMsg').textContent, `서버 PC 에 저장했습니다: ${SERVER_PATH}`);
  attBtn('r4', 'a4', 'copy-path').click();
  await until(() => copied.length === 1);
  assert.equal(copied[0], SERVER_PATH);
});
await ta('보낸 메일 자신의 큰 첨부도 서버에 저장 — replyId 자리에 항목 id', async () => {
  $('mtSentAtts').querySelector('.mt-att[data-att="s3"] [data-act="server"]').click();
  await until(() => $('mtSentAtts').querySelector('.mt-att[data-att="s3"] .mt-path'), '보낸 첨부 서버 경로');
  assert.deepEqual(callsOf(s, 'fetchServerCopy')[1], ['fetchServerCopy', 'A', 'A', 's3']);
  assert.equal($('mtSentAtts').querySelector('.mt-att[data-att="s3"] .mt-path').textContent, 'C:\\KR_MS365_mcp\\downloads\\mailtrack\\안내.pdf');
});

console.log('양식 병합');
t('양식(엑셀)이 있으면 병합 칸 — 같은 종류의 회신 첨부만, 기본 전부 체크, 출처 표시, 확장에 없는 것은 잠김', () => {
  assert.ok(!hidden('mtMerge'));
  assert.deepEqual([...$('mtMergeTpl').options].map((o) => [o.value, o.textContent]), [['t1', '견적양식.xlsx'], ['t2', '회신서.docx']]);
  assert.equal($('mtMergeTpl').value, 't1');
  assert.ok(!hidden('mtMergeHdrRow') && hidden('mtMergeModeRow'));
  const rows = mergeRows();
  assert.deepEqual(rows.map((r) => r.slice(0, 3)), [['견적_foo.xlsx', true, false], ['견적_bar.xlsx', true, false], ['big.xlsx', false, true], ['견적_old.xls', false, true]]);
  assert.match(rows[0][3], /^foo\.com · 김철수 <a@foo\.com> · 2026-10-1\d$/);
  assert.match(rows[1][3], /^bar\.com · c@bar\.com · 2026-10-1\d$/);
  assert.match(rows[2][3], /확장에 저장되지 않아 합칠 수 없습니다$/);
  // 옛 .xls 는 고를 수 없는 줄로 — 회신이 왔는데 병합 칸에 없는 까닭을 보인다.
  assert.match(rows[3][3], /^other\.com · someone@other\.com · 2026-10-1\d · 지원하지 않는 형식\(\.xls\) — xlsx 로 저장해 다시 받아 주세요$/);
  assert.ok($('mtMergeFiles').querySelector('.mt-unsupported'));
  assert.ok(!$('mtMergeGo').disabled);
});
await ta('고른 첨부만 sync.mergeFiles 로 — 결과를 download({name, bytes, mime}) 하고 보고를 적는다', async () => {
  check(pick('r2', 'a2'), false);
  const n = downloads.length;
  $('mtMergeGo').click();
  await until(() => downloads.length === n + 1 && !$('mtMerge').hasAttribute('aria-busy'), '병합');
  assert.deepEqual(callsOf(s, 'mergeFiles'), [['mergeFiles', 'A', { templateAttachmentId: 't1', picks: [{ messageId: 'r1', attachmentId: 'a1' }], options: { headerRows: 'auto' } }]]);
  const d = downloads.at(-1);
  assert.equal(d.name, '견적 양식 회신 부탁_병합_20261015.xlsx');
  assert.ok(d.bytes instanceof Uint8Array && d.bytes.length === 6);
  assert.equal(d.mime, MIME_X);
  assert.deepEqual([...$('mtMergeReport').querySelectorAll('p')].map((p) => p.textContent), [
    '견적 양식 회신 부탁_병합_20261015.xlsx — 회신 1건을 합쳤습니다 · 7행',
    '건너뜀: bar.com · c@bar.com · 2026-10-14 — 시트가 없습니다',
    '주의: 표 서식(tableParts)을 지웠습니다',
  ]);
  assert.ok(logs.some((l) => l.ok && /^양식 병합: 견적 양식 회신 부탁_병합_20261015\.xlsx — 회신 1건$/.test(l.text)));
  assert.equal(pick('r2', 'a2').checked, false, '끈 것은 다시 그려도 꺼진 채');
});
t('하나도 고르지 않으면 병합 단추가 잠긴다(빈 picks 는 sync 가 던진다)', () => {
  check(pick('r1', 'a1'), false);
  assert.ok($('mtMergeGo').disabled);
  assert.equal($('mtMergeGo').title, '합칠 회신 첨부를 고르세요');
  check(pick('r1', 'a1'), true);
  assert.ok(!$('mtMergeGo').disabled);
});
await ta('머리 행을 숫자로 고르면 headerRows 로', async () => {
  setVal($('mtMergeHdr'), '2');
  $('mtMergeGo').click();
  await until(() => callsOf(s, 'mergeFiles').length === 2 && !$('mtMerge').hasAttribute('aria-busy'));
  assert.deepEqual(callsOf(s, 'mergeFiles')[1][2].options, { headerRows: 2 });
});
await ta('워드 양식으로 바꾸면 합치는 방식(쌓기/표 행) — rows 로', async () => {
  setVal($('mtMergeTpl'), 't2');
  assert.ok(hidden('mtMergeHdrRow') && !hidden('mtMergeModeRow'));
  assert.deepEqual(mergeRows().map((r) => r.slice(0, 3)), [['회신서_baz.docx', true, false]]);
  setVal($('mtMergeMode'), 'rows');
  const n = downloads.length;
  $('mtMergeGo').click();
  await until(() => downloads.length === n + 1 && !$('mtMerge').hasAttribute('aria-busy'));
  assert.deepEqual(callsOf(s, 'mergeFiles')[2], ['mergeFiles', 'A', { templateAttachmentId: 't2', picks: [{ messageId: 'r4', attachmentId: 'a5' }], options: { mode: 'rows' } }]);
  assert.equal(downloads.at(-1).name, '견적 양식 회신 부탁_병합_20261015.docx');
  assert.equal(downloads.at(-1).mime, MIME_D);
  assert.match($('mtMergeReport').textContent, /회신 1건을 합쳤습니다/);
  assert.doesNotMatch($('mtMergeReport').textContent, /행/, 'docx 보고에는 행 수가 없다');
});
await ta('병합이 실패하면 보고 줄 · 알림 줄 · 기록에', async () => {
  s.mergeErr = new Error('양식 파일을 읽지 못했습니다');
  const n = downloads.length;
  $('mtMergeGo').click();
  await until(() => /병합 실패/.test($('mtMergeReport').textContent) && !$('mtMerge').hasAttribute('aria-busy'));
  assert.equal($('mtMergeReport').textContent, '병합 실패: 양식 파일을 읽지 못했습니다');
  assert.equal($('mtMsg').className, 'status mt-msg error');
  assert.equal(downloads.length, n);
  assert.ok(logs.some((l) => !l.ok && l.text === '양식 병합 실패: 양식 파일을 읽지 못했습니다'));
  s.mergeErr = null;
});

console.log('모두 zip · 지우기');
await ta('본문·첨부 모두 zip — 요약 · 메일ID.json · 메일마다 폴더(보낸 메일 00, 회신은 받은 차례) · 본문은 글자(머리에 메일 ID·첨부 ID)', async () => {
  $('mtAllZip').click();
  await until(() => downloads.at(-1)?.name?.endsWith('.zip'));
  const d = downloads.at(-1);
  assert.equal(d.name, '견적 양식 회신 부탁_메일_20261015.zip');
  assert.equal(d.mime, 'application/zip');
  const entries = readZip(d.bytes);
  const names = entries.map((e) => e.name);
  const noDay = (x) => x.replace(/_2026101\d/, '_D');
  assert.deepEqual(names.map(noDay), [
    '요약.txt', '메일ID.json', '00_보낸 메일/본문.txt', '01_foo.com_D/본문.txt', '04_baz.com_D/본문.txt',
    '00_보낸 메일/견적양식.xlsx', '01_foo.com_D/견적_foo.xlsx', '04_baz.com_D/회신서_baz.docx',
  ]);
  const text = (i) => new TextDecoder().decode(entries[i].data);
  assert.match(text(0), /^제목: 견적 양식 회신 부탁\n메일 ID: A\n/, '요약 머리에 보낸 메일의 ID');
  assert.match(text(0), /상태: 3\/5 · 진행 중/);
  assert.match(text(0), /· a@foo\.com · reply · 수락 · 셈 · RE: 견적 양식 회신 부탁 · 메일 ID: r1$/m, '요약에 회신의 확인 상태와 메일 ID');
  assert.match(text(0), /· x@qux\.com · auto · 거부 · 자동 회신: 견적 양식 회신 부탁 · 메일 ID: r5$/m);
  assert.match(text(0), /· c@bar\.com · reply · 확인 필요 · 메일 보안 알림\(block@krs\.co\.kr — 세지 않음\) · RE: 견적 양식 회신 부탁 · 메일 ID: r7$/m);
  assert.match(text(0), /메일ID\.json 과 각 본문\.txt 머리에/);
  // 메일ID.json — 2026-10-15 사용자 지정 "내용이나 첨부 파일 다운받을 수 있는 id도 같이 다운받게": 메일 ID·첨부 ID 와 zip 안 경로, 다시 받을 도구.
  const ids = JSON.parse(text(1));
  assert.equal(ids.v, 1);
  assert.equal(ids.mcpUrl, 'http://localhost:5001/mcp');
  assert.match(ids.howTo.body, /^mail_query_if_emaidID /);
  assert.match(ids.howTo.attachment, /^mail_attachment_download /);
  assert.equal(ids.sent.messageId, 'A');
  assert.equal(ids.sent.conversationId, 'c-A');
  assert.equal(ids.sent.internetMessageId, '<A@krs>');
  assert.equal(ids.sent.webLink, 'https://outlook.office365.com/owa/?ItemID=A');
  assert.equal(ids.sent.folder, '00_보낸 메일');
  assert.equal(ids.sent.body, '00_보낸 메일/본문.txt');
  // 보낸 첨부 — 받아 둔 양식은 zip 안 경로, 금고에 없는 것·큰 것(missing)·파일 아닌 첨부는 null(ID 로 다시 받는다), 본문 속 그림(i1)은 없다.
  assert.deepEqual(ids.sent.attachments.map((a) => [a.attachmentId, a.name, a.file, a.missing === true]), [
    ['t1', '견적양식.xlsx', '00_보낸 메일/견적양식.xlsx', false], ['t2', '회신서.docx', null, false], ['s3', '안내.pdf', null, true], ['s4', '전달한 메일', null, false],
  ]);
  assert.deepEqual(ids.replies.map((r) => r.messageId), ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r7', 'r8'], '회신은 받은 차례(메일 보안 알림도 기록으로 남는다)');
  const r4 = ids.replies.find((r) => r.messageId === 'r4');
  assert.equal(r4.from, 'b@baz.com');
  assert.equal(r4.key, 'baz.com');
  assert.equal(r4.review, 'pending');
  assert.equal(r4.counted, true);
  assert.equal('via' in r4, false);
  assert.equal(ids.replies.find((r) => r.messageId === 'r7').via, 'block', '붙잡힌 회신은 via');
  assert.equal(noDay(r4.folder), '04_baz.com_D');
  assert.equal(noDay(r4.body), '04_baz.com_D/본문.txt');
  assert.deepEqual(r4.attachments.map((a) => [a.attachmentId, a.name, a.file && noDay(a.file), a.missing === true]), [['a4', 'big.xlsx', null, true], ['a5', '회신서_baz.docx', '04_baz.com_D/회신서_baz.docx', false]]);
  const r3 = ids.replies.find((r) => r.messageId === 'r3');
  assert.equal(r3.body, null, '본문을 받지 않은 회신은 body 가 null');
  assert.deepEqual(r3.attachments, []);
  assert.doesNotMatch(text(1), /__pwned|<script|onerror/);
  // 본문.txt 머리 — 메일 ID 와 첨부 ID 줄.
  assert.match(text(2), /^메일 ID: A$/m);
  assert.match(text(2), /^첨부:\n- 견적양식\.xlsx · 첨부 ID: t1\n- 회신서\.docx · 첨부 ID: t2\n- 안내\.pdf · 첨부 ID: s3\n- 전달한 메일 · 첨부 ID: s4\n\n/m, '보낸 메일의 첨부 ID(본문 속 그림은 빼고)');
  assert.match(text(3), /^메일 ID: r1$/m);
  assert.match(text(3), /^- 견적_foo\.xlsx · 첨부 ID: a1$/m);
  assert.match(text(3), /회신입니다 <b>굵게<\/b>\n끝/);
  assert.doesNotMatch(text(3), /__pwned|<script|onerror/);
  assert.deepEqual([...entries[6].data], [5, 6, 7]);
});
await ta('등록 지우기는 두 번 — 한 번 누르고 기다리면 되돌아가고, 잇달아 두 번이면 sync.remove 하고 목록으로', async () => {
  $('mtRemove').click();
  assert.equal($('mtRemove').textContent, '한 번 더 누르면 지웁니다');
  assert.ok($('mtRemove').classList.contains('armed'));
  assert.equal(callsOf(s, 'remove').length, 0);
  await wait(150);
  assert.equal($('mtRemove').textContent, '등록 지우기');
  assert.ok(!$('mtRemove').classList.contains('armed'));
  $('mtRemove').click();
  $('mtRemove').click();
  await until(() => callsOf(s, 'remove').length === 1 && !hidden('mtListBox'));
  assert.deepEqual(callsOf(s, 'remove'), [['remove', 'A']]);
  assert.equal($('mtRemove').textContent, '등록 지우기');
  assert.ok(hidden('mtDetail'));
  assert.equal(card('A'), null);
  assert.equal($('mtMsg').textContent, '등록을 지웠습니다: 견적 양식 회신 부탁');
});
await ta('목록 줄의 지우기(상세에 들어가지 않고) — 같은 두 번 확인, 줄만 빠지고 목록에 머문다', async () => {
  const rm = $('mtList').querySelector('.mt-item-remove[data-id]');
  assert.ok(rm, '줄마다 지우기 단추');
  const id = rm.dataset.id;
  const subject = card(id).querySelector('.mt-subj').textContent;
  assert.equal(rm.textContent, '지우기');
  assert.equal(rm.closest('.mt-item'), null, '줄 단추 안에 단추를 두지 않는다');
  rm.click();
  assert.equal(rm.textContent, '한 번 더 누르면 지웁니다');
  assert.ok(rm.classList.contains('armed'));
  assert.ok(hidden('mtDetail'), '지우기를 눌러도 상세가 열리지 않는다');
  assert.equal(callsOf(s, 'remove').length, 1);
  await wait(150);
  assert.equal(rm.textContent, '지우기');
  rm.click();
  rm.click();
  await until(() => callsOf(s, 'remove').length === 2 && card(id) === null);
  assert.deepEqual(callsOf(s, 'remove').at(-1), ['remove', id]);
  assert.ok(!hidden('mtListBox') && hidden('mtDetail'));
  assert.equal($('mtMsg').textContent, `등록을 지웠습니다: ${subject}`);
});

console.log('메일 설정');
t('설정 칸은 장부의 설정으로 선다', () => {
  assert.equal($('mtUrl').value, 'http://localhost:5001/mcp');
  assert.equal($('mtUserEmail').value, '');
  assert.equal($('mtSentDays').value, '30');
  assert.equal($('mtWindowDays').value, '90');
  assert.equal($('mtAutoMin').value, '10');
  assert.ok($('mtOwnByAddress').checked);
  assert.ok(!$('mtUseHeaders').checked);
  assert.ok($('mtAutoAcceptSent').checked, '이 설정이 없는 옛 장부도 기본 켜짐');
  assert.match($('mtAutoAcceptSent').closest('label').textContent, /보낸메일 자동 인증.*새로 온 인증 요청.*받는 주소.*제목.*인증 허용\+수신.*허용 목록/);
  assert.equal($('mtSetState').textContent, 'localhost:5001');
});
await ta('보낸메일 자동 인증 — 끄고 다시 켜면 각각 저장하고 장부의 값으로 그린다', async () => {
  const input = $('mtAutoAcceptSent');
  for (const on of [false, true]) {
    const n = callsOf(s, 'settings').length;
    check(input, on);
    await until(() => callsOf(s, 'settings').length === n + 1);
    assert.deepEqual(callsOf(s, 'settings').at(-1), ['settings', { autoAcceptSent: on }]);
    assert.equal(book.settings.autoAcceptSent, on);
    assert.equal(input.checked, on);
  }
});
await ta('보낸메일 자동 인증 — 끄기를 저장하지 못하면 원래 설정을 보이고 오류를 알린다', async () => {
  const save = s.settings;
  s.settings = async () => { throw new Error('storage broken'); };
  try {
    check($('mtAutoAcceptSent'), false);
    await until(() => $('mtSetMsg').textContent.includes('저장하지 못했습니다'));
    assert.ok($('mtAutoAcceptSent').checked);
  } finally {
    s.settings = save;
  }
});
await ta('MCP 주소는 이 PC 만 — 다른 호스트·다른 꼴은 저장하지 않고, 바르면 저장하고 다시 확인한다', async () => {
  const n = callsOf(s, 'settings').length;
  setVal($('mtUrl'), 'http://evil.example.com:5001/mcp');
  assert.equal(callsOf(s, 'settings').length, n);
  assert.equal($('mtUrl').getAttribute('aria-invalid'), 'true');
  assert.equal($('mtSetMsg').textContent, 'MCP 주소는 이 PC(localhost · 127.0.0.1)만 됩니다: evil.example.com');
  setVal($('mtUrl'), 'file:///C:/x');
  assert.match($('mtSetMsg').textContent, /올바르지 않습니다/);
  assert.equal(callsOf(s, 'settings').length, n);
  const probes = callsOf(s, 'probe').length;
  setVal($('mtUrl'), 'http://127.0.0.1:5001/mcp');
  await until(() => callsOf(s, 'settings').length === n + 1 && callsOf(s, 'probe').length === probes + 1);
  assert.deepEqual(callsOf(s, 'settings').at(-1), ['settings', { mcpUrl: 'http://127.0.0.1:5001/mcp' }]);
  assert.equal($('mtUrl').getAttribute('aria-invalid'), null);
  assert.equal($('mtSetState').textContent, '127.0.0.1:5001');
});
await ta('체크·숫자·메일 주소 — 바뀐 칸만 sync.settings(patch), 메일 주소는 꼴을 보고 기록에 남기지 않는다', async () => {
  const n = callsOf(s, 'settings').length;
  check($('mtOwnByAddress'), false);
  check($('mtUseHeaders'), true);
  check($('mtRequireAccept'), true);
  setVal($('mtWindowDays'), '5000');   // model.js 와 같은 범위(1~3650일)로 자른다
  setVal($('mtSentDays'), '14');
  setVal($('mtUserEmail'), 'not-an-email');
  assert.equal($('mtUserEmail').getAttribute('aria-invalid'), 'true');
  setVal($('mtUserEmail'), 'Me@krs.co.kr');
  await until(() => callsOf(s, 'settings').length === n + 6);
  assert.deepEqual(callsOf(s, 'settings').slice(n).map((c) => c[1]), [
    { ownByAddress: false }, { useHeaders: true }, { requireAccept: true }, { windowDays: 3650 }, { sentDays: 14 }, { userEmail: 'Me@krs.co.kr' },
  ]);
  assert.ok($('mtRequireAccept').checked, '장부대로 다시 그려도 켜진 채');
  assert.equal($('mtWindowDays').value, '3650');
  assert.ok(!JSON.stringify(logs).includes('Me@krs.co.kr'));
  assert.equal(book.settings.sentDays, 14);
});

console.log('다시 읽기 · 오류');
await ta('reload() → sync.refresh({force:true}) — 겹쳐 불러도 한 번, 도는 동안 단추 잠김·aria-busy', async () => {
  const n = callsOf(s, 'refresh').length;
  clock += 60_000;
  const g = gate();
  s.refreshGate = g.p;
  const p1 = panel.reload();
  const p2 = panel.reload();
  assert.ok($('mtRefresh').disabled);
  assert.equal($('mail').getAttribute('aria-busy'), 'true');
  s.refreshGate = null;
  g.open();
  await Promise.all([p1, p2]);
  assert.equal(callsOf(s, 'refresh').length, n + 1);
  assert.deepEqual(callsOf(s, 'refresh').at(-1), ['refresh', { force: true }]);
  assert.ok(!$('mtRefresh').disabled);
  assert.equal($('mail').getAttribute('aria-busy'), null);
  assert.equal($('mtStamp').textContent, '마지막 갱신 방금');
});
await ta('새로고침 단추 → sync.refresh({force:false})', async () => {
  $('mtRefresh').click();
  await until(() => !$('mtRefresh').disabled);
  assert.deepEqual(callsOf(s, 'refresh').at(-1), ['refresh', { force: false }]);
});
await ta('새로고침이 로그인 오류로 실패하면(sync.refresh 는 던지지 않고 ok:false · error 를 돌려준다) 칩이 "로그인 필요" 와 열기', async () => {
  const url = 'https://login.microsoftonline.com/x?state=refresh';
  s.refreshOut = { ok: false, fetched: 0, linked: 0, at: clock, error: { kind: 'auth', message: 'auth_required', authUrl: url }, kind: 'auth', authUrl: url };
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'auth' && !$('mtRefresh').disabled);
  assert.ok(!hidden('mtAuth'));
  assert.equal($('mtMsg').className, 'status mt-msg error');
  assert.equal($('mtMsg').textContent, '새로고침 실패: Microsoft 로그인이 풀렸습니다 — 머리의 열기를 눌러 다시 로그인하세요');
  assert.deepEqual(logs.at(-1), { kind: 'mail', ok: false, text: $('mtMsg').textContent, data: { kind: 'auth' } });
  $('mtAuth').click();
  assert.equal(opened.at(-1), url);
  s.refreshOut = null;
});
await ta('로그인 주소를 받지 못해 열기가 없으면 머리의 열기를 누르라고 하지 않고, 누를 수 있는 새로고침을 말한다', async () => {
  s.refreshOut = { ok: false, fetched: 0, linked: 0, at: clock, error: { kind: 'auth', message: 'Microsoft 로그인이 필요합니다' }, kind: 'auth' };
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'auth' && !$('mtRefresh').disabled);
  assert.ok(hidden('mtAuth'), '열기가 없다');
  const text = '새로고침 실패: Microsoft 로그인이 풀렸습니다 — 머리의 새로고침을 누르세요. 열기가 나오지 않으면 MCP 서버에서 로그인한 뒤 다시 누르세요';
  assert.equal($('mtMsg').textContent, text);
  assert.deepEqual(logs.at(-1), { kind: 'mail', ok: false, text, data: { kind: 'auth' } });
  // 새 탭으로 열 수 없는 주소도 열기가 서지 않는다 — 말도 같다.
  s.refreshOut = { ...s.refreshOut, error: { ...s.refreshOut.error, authUrl: 'javascript:alert(1)' } };
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'auth' && !$('mtRefresh').disabled);
  assert.ok(hidden('mtAuth'));
  assert.equal($('mtMsg').textContent, text);
  s.refreshOut = null;
});
await ta('로그인 오류 뒤 서버 확인이 열기를 없애면(설정의 연결 확인 · 탭을 다시 열기) 앞서 적은 알림도 없어진 열기 대신 새로고침을 말한다 — 등록 칸의 글도', async () => {
  const keep = book.lastSync;
  const url = 'https://login.microsoftonline.com/x?state=gone';
  const press = 'Microsoft 로그인이 풀렸습니다 — 머리의 열기를 눌러 다시 로그인하세요';
  const instead = 'Microsoft 로그인이 풀렸습니다 — 머리의 새로고침을 누르세요. 열기가 나오지 않으면 MCP 서버에서 로그인한 뒤 다시 누르세요';
  const probe = async () => { $('mtProbe').click(); await until(() => $('mtState').dataset.state === 'ok' && !$('mtProbe').disabled); };
  const lose = async () => {
    s.refreshOut = { ok: false, fetched: 0, linked: 0, at: clock, error: { kind: 'auth', message: 'auth_required', authUrl: url }, kind: 'auth', authUrl: url };
    $('mtRefresh').click();
    await until(() => !hidden('mtAuth') && !$('mtRefresh').disabled, '열기');
    assert.equal($('mtMsg').textContent, `새로고침 실패: ${press}`);
  };
  await lose();
  // 열기가 그대로 있으면 말도 그대로다 — 공문 탭이 부른 자문 등록도 로그인 때문에 안 됐다.
  s.registerConsult = async () => ({ ok: false, error: { kind: 'auth', message: 'auth_required', authUrl: url } });
  await panel.registerConsult({});
  delete s.registerConsult;
  assert.deepEqual([hidden('mtAuth'), $('mtMsg').textContent], [false, `새로고침 실패: ${press}`]);
  await probe();   // 설정 화면은 닫아도 show() 가 불리지 않는다 — 메일 탭이 그대로 다시 보인다
  assert.ok(hidden('mtAuth'));
  assert.deepEqual([$('mtMsg').textContent, $('mtMsg').className], [`새로고침 실패: ${instead}`, 'status mt-msg error']);

  await lose();
  book.lastSync = { at: clock, ok: false, error: '로그인이 필요합니다', fetched: 0, linked: 0, kind: 'auth' };   // sync.refresh 는 실패도 장부에 적는다
  panel.hide();
  await panel.show();
  await panel.state().bg;
  assert.deepEqual([$('mtState').dataset.state, hidden('mtAuth')], ['auth', true]);
  assert.equal($('mtMsg').textContent, `새로고침 실패: ${instead}`);
  book.lastSync = keep;
  s.refreshOut = null;

  const { listSent } = s;
  s.listSent = async () => { throw Object.assign(new Error('auth_required'), { kind: 'auth', authUrl: url }); };
  $('mtRegister').click();
  await until(() => !hidden('mtAuth') && $('mtReg').getAttribute('aria-busy') === 'false', '보낸 메일 불러오기 실패');
  assert.deepEqual([$('mtRegMsg').textContent, $('mtMsg').textContent], [`불러오지 못했습니다: ${press}`, `보낸 메일 불러오기 실패: ${press}`], '열기가 있으면 열기를 말한다');
  await probe();
  assert.deepEqual([$('mtRegMsg').textContent, $('mtMsg').textContent], [`불러오지 못했습니다: ${instead}`, `보낸 메일 불러오기 실패: ${instead}`]);
  s.listSent = listSent;
  $('mtRegCancel').click();
  assert.ok(hidden('mtReg'));
});
await ta('던진 오류도 같이 다룬다 — rerp/mcp.js 의 tool 오류에 실린 payload.auth_url 도 로그인으로 알아본다', async () => {
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'ok' && !$('mtProbe').disabled);
  s.refreshErr = Object.assign(new Error('auth_required'), { kind: 'tool', payload: { status: 'auth_required', auth_url: 'https://login.microsoftonline.com/y' } });
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'auth' && !$('mtRefresh').disabled);
  assert.ok(!hidden('mtAuth'));
  s.refreshErr = null;
});
await ta('갱신의 주의(warnings)는 알림 줄 끝에, 기다리는 메일이 없으면(idle) 찾지 않았다고', async () => {
  s.refreshOut = { ok: true, fetched: 2, linked: 0, unmatched: 2, at: clock, warnings: ['큰 첨부 1개는 서버가 바이트를 주지 않았습니다'] };
  $('mtRefresh').click();
  await until(() => !$('mtRefresh').disabled && /주의/.test($('mtMsg').textContent));
  assert.equal($('mtMsg').textContent, '받은 메일 2건 · 새로 이어진 회신 0건 — 주의: 큰 첨부 1개는 서버가 바이트를 주지 않았습니다');
  s.refreshOut = { ok: true, fetched: 0, linked: 0, at: clock, idle: true };
  $('mtRefresh').click();
  await until(() => !$('mtRefresh').disabled && $('mtMsg').textContent === '기다리는 메일이 없어 찾지 않았습니다.');
  s.refreshOut = null;
});
await ta('기다리는 메일이 없어도 칩이 꺼짐으로 남아 있으면 새로고침이 서버를 다시 확인한다(연결 확인 단추가 설정 화면으로 간 뒤 — 2026-10-16)', async () => {
  s.probeOut = probeFail('offline', 'fetch failed');
  $('mtProbe').click();
  await until(() => $('mtState').dataset.state === 'offline' && !$('mtProbe').disabled);
  s.probeOut = OK_PROBE;
  s.refreshOut = { ok: true, fetched: 0, linked: 0, at: clock, idle: true };
  const probes = callsOf(s, 'probe').length;
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'ok' && !$('mtRefresh').disabled, '다시 확인');
  assert.equal(callsOf(s, 'probe').length, probes + 1);
  assert.equal($('mtMsg').textContent, '기다리는 메일이 없어 찾지 않았습니다.');
  s.refreshOut = null;
});
await ta('sync.refresh 가 ok:false 를 돌려줘도(서버 꺼짐 — sync.js 의 꼴 그대로) 칩과 알림 줄에', async () => {
  const error = { kind: 'offline', message: 'connect ECONNREFUSED 127.0.0.1:5001' };
  s.refreshOut = { ok: false, fetched: 0, linked: 0, at: clock, error, kind: 'offline' };
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'offline' && !$('mtRefresh').disabled);
  assert.match($('mtMsg').textContent, /^새로고침 실패: Outlook MCP 서버가 꺼져 있습니다/);
  s.refreshOut = null;
  $('mtRefresh').click();
  await until(() => $('mtState').dataset.state === 'ok' && !$('mtRefresh').disabled, '갱신이 되면 칩이 돌아온다');
});
t('hide() — 숨기고 타이머를 치운다', () => {
  panel.hide();
  assert.ok(hidden('mail'));
  assert.equal(panel.state().tick, null);
});

console.log('connRoot — 패널 설정의 연결 갈래(2026-10-16)에 MCP 주소·내 메일 주소·연결 확인을 그린다');
await ta('connRoot 가 있으면 그 칸에(상태 칩·열기·알림 줄 따로), 메일 설정 칸에는 안내 한 줄 — 메일 탭을 열지 않아도 loadSettings 로 저장된 주소가 선다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section><div id="conn"></div></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const book = makeBook();
  book.settings = { ...book.settings, mcpUrl: 'http://127.0.0.1:5001/mcp', userEmail: 'me@krs.co.kr' };
  const s = fakeSync(book);
  const d = window.document;
  const conn = d.getElementById('conn');
  const g = (id) => d.getElementById(id);
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, logEvent: () => {}, sync: s, connRoot: conn });
  p.wire();
  for (const id of ['mtConn', 'mtUrl', 'mtUserEmail', 'mtProbe', 'mtConnState', 'mtConnAuth', 'mtConnMsg']) assert.ok(conn.querySelector(`#${id}`), id);
  assert.equal(d.querySelector('#mail #mtUrl'), null, '메일 설정 칸에 MCP 주소가 남아 있다');
  assert.ok(d.querySelector('#mail #mtSettings #mtSentDays') && d.querySelector('#mail #mtSettings #mtSetMsg'), '다른 메일 설정은 메일 탭에');
  assert.match(d.querySelector('#mail #mtSettings .mt-conn-note').textContent, /설정.*연결/);
  assert.equal(g('mtConnState').textContent, '확인 전');
  assert.ok(g('mtConnAuth').classList.contains('hidden'));
  assert.equal(g('mtUrl').value, 'http://localhost:5001/mcp', '장부를 읽기 전에는 기본값');
  assert.deepEqual(s.calls, []);
  await p.loadSettings();
  assert.deepEqual(s.calls.map((c) => c[0]), ['load']);
  assert.equal(g('mtUrl').value, 'http://127.0.0.1:5001/mcp');
  assert.equal(g('mtUserEmail').value, 'me@krs.co.kr');
  await p.loadSettings();
  assert.deepEqual(s.calls.map((c) => c[0]), ['load'], '한 번 읽었으면 다시 읽지 않는다');
  // 주소 검사 오류·저장 알림은 연결 갈래의 알림 줄로, 메일 설정의 줄은 비어 있다.
  g('mtUrl').value = 'http://evil.example.com/mcp';
  g('mtUrl').dispatchEvent(new window.Event('change'));
  assert.equal(g('mtConnMsg').textContent, 'MCP 주소는 이 PC(localhost · 127.0.0.1)만 됩니다: evil.example.com');
  assert.equal(g('mtSetMsg').textContent, '');
  g('mtUrl').value = 'http://localhost:5002/mcp';
  g('mtUrl').dispatchEvent(new window.Event('change'));
  await until(() => g('mtConnMsg').textContent === '저장했습니다.', '저장');
  assert.deepEqual(s.calls.filter((c) => c[0] === 'settings').at(-1), ['settings', { mcpUrl: 'http://localhost:5002/mcp' }]);
  assert.equal(g('mtSetMsg').textContent, '');
  // 탭이 보이지 않아도 주소를 바꾸면 다시 확인해 칩을 맞춘다(연결 갈래에 칩이 있으니) — 머리 칩도 같이.
  await until(() => g('mtConnState').dataset.state === 'ok', '다시 확인');
  assert.equal(g('mtConnState').textContent, 'Outlook 연결됨');
  assert.equal(g('mtState').textContent, 'Outlook 연결됨');
  // 연결 확인 단추 → 알림도 연결 갈래의 줄로.
  g('mtProbe').click();
  await until(() => !g('mtProbe').disabled && /^연결됨 — /.test(g('mtConnMsg').textContent), '연결 확인');
  assert.equal(g('mtSetMsg').textContent, '');
  // 로그인이 풀렸으면 연결 갈래의 열기가 보인다.
  s.probeOut = probeFail('auth', 'auth_required', 'https://login.microsoftonline.com/z');
  g('mtProbe').click();
  await until(() => g('mtConnState').dataset.state === 'auth' && !g('mtProbe').disabled, '로그인 필요');
  assert.ok(!g('mtConnAuth').classList.contains('hidden'));
  assert.equal(g('mtConnState').textContent, 'Microsoft 로그인 필요');
  // 갈래로 되돌아오면(loadSettings) 지난 알림은 지운다 — 칸은 저장된 값으로 다시 서니.
  await p.loadSettings();
  assert.equal(g('mtConnMsg').textContent, '');
});
await ta('장부를 읽지 못하면 연결 갈래의 줄에도 적는다 — 메일 탭의 알림 줄은 설정 화면 뒤에 숨어 있으니', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section><div id="conn"></div></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const s = fakeSync(makeBook());
  s.load = async () => { s.calls.push(['load']); throw new Error('storage broken'); };
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, logEvent: () => {}, sync: s, connRoot: g('conn') });
  p.wire();
  await p.loadSettings();
  assert.match(g('mtConnMsg').textContent, /^저장된 설정을 읽지 못했습니다: storage broken/);
  assert.equal(g('mtConnMsg').className, 'status mt-set-msg error');
  assert.equal(g('mtUrl').value, 'http://localhost:5001/mcp', '기본값 그대로');
});

await ta('자문 한 통과 묶음에서 원제목 앞에 확인한 차수만 붙이고 일반 메일·차수 불명·다른 차수가 섞인 묶음은 그대로 둔다', async () => {
  const { window } = new JSDOM('<section id="mail"></section>');
  const { createMailPanel } = await import('../panel.js');
  const root = window.document.getElementById('mail');
  const b = makeBook();
  const member = (id, batch) => restat(baseItem(id, '원제목 ' + id, at('2026-12-23'), { consult: { batch, assignments: [] } }));
  const extra = member('extra', 'first');
  extra.consult.sourceBatch = 'separate';
  b.items.push(extra, member('a', 'first'), member('b', 'second'), member('c'), member('x', 'mixed'), member('y', 'mixed'));
  const panel = createMailPanel({ root, sync: fakeSync(b), consultRound: it => ({ extra: 1, a: 1, b: 2, c: 0, x: 2, y: 3 })[it.id] ?? 4 });
  panel.state().shown = true;
  await panel.applyPersonalSync();
  const badges = [...root.querySelectorAll('.mt-round')].map(node => [node.textContent, node.parentElement.querySelector('.mt-subj').textContent]);
  assert.deepEqual(badges, [['1R', '원제목 a'], ['2R', '원제목 b']]);
  panel.hide();
  window.close();
});

await ta('같은 자문의 라운드 카드는 붙여 세운다 — 자리는 가장 위에 선 카드, 그 안에서는 늦은 라운드가 위. 어느 자문인지 모르는 카드와 일반 메일은 제자리', async () => {
  const { window } = new JSDOM('<section id="mail"></section>');
  const { createMailPanel } = await import('../panel.js');
  const root = window.document.getElementById('mail');
  const b = makeBook();
  const member = (id, day, batch) => restat(baseItem(id, '순서 ' + id, at(day), { consult: { batch, assignments: [] } }));
  b.items.push(
    member('s2a', '2026-12-23', 'two'), member('s2b', '2026-12-23', 'two'),
    restat(baseItem('plain', '순서 plain', at('2026-12-22'))),
    member('lone', '2026-12-21'),
    member('other1', '2026-12-20', 'o1'),
    member('s1', '2026-12-16', 'one'),
    member('s3', '2026-12-10', 'three'),
  );
  const series = { s2a: 'S', s2b: 'S', s1: 'S', s3: 'S', other1: 'O' };
  const rounds = { s2a: 2, s2b: 2, s1: 1, s3: 3, other1: 1 };
  const panel = createMailPanel({ root, sync: fakeSync(b), consultRound: it => rounds[it.id] ?? 0, consultSeries: it => series[it.id] ?? '' });
  panel.state().shown = true;
  await panel.applyPersonalSync();
  const order = [...root.querySelectorAll('.mt-subj')].map(node => node.textContent).filter(t => t.startsWith('순서 ')).map(t => t.slice(3));
  assert.deepEqual(order, ['s3', 's2a', 's1', 'plain', 'lone', 'other1']);
  panel.hide();
  window.close();
});

await ta('위원별로 따로 보낸 자문 메일(같은 consult.batch)은 카드 한 장 — 회신·자문 서류·확인 필요는 합, 위원 칩을 누르면 그 위원의 메일, 지우기는 묶음 모두. 등록 대기도 묶음마다 한 줄·취소는 모두', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const isHidden = (id) => g(id).classList.contains('hidden');
  const consultItem = (id, address, topics, extra = {}) => restat(baseItem(id, '[서면 자문 요청] 화재 예방 외 3건', at('2026-12-15'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], attachments: [att('f1', '양식.docx')],
    consult: { requestedAt: 1, assignments: [{ address, topics }], batch: 'b1' }, ...extra,
  }));
  const b = makeBook();
  b.items = [
    consultItem('P1', 'kim@a.org', ['문서 A', '문서 B']),
    consultItem('P2', 'lee@b.org', ['문서 B'], { replies: [reply('q1', { name: '', address: 'lee@b.org' }, { key: 'addr:lee@b.org' })] }),
    ...b.items,
  ];
  const req = (subject, to, sentAt, batch) => ({ subject, to: [to], sentAt, until: sentAt + 1, messageId: '', userEmail: '', assignments: [], ...(batch ? { batch } : {}) });
  b.pendingConsults = [req('다른 자문', 'x@c.org', 5, 'b2'), req('다른 자문', 'y@c.org', 7, 'b2'), req('한 통', 'z@c.org', 9)];
  const fs = fakeSync(b);
  fs.cancelPendingConsult = async (r) => { fs.calls.push(['cancel', r.to[0]]); b.pendingConsults = b.pendingConsults.filter((x) => x !== r); return b; };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, confirmMs: 80 });
  p.wire();
  await p.show();
  const group = g('mtList').querySelector('.mt-batch');
  assert.ok(group, '묶음 카드');
  assert.equal(g('mtList').querySelectorAll('.mt-row').length, 3, '묶음 하나 + A + B');
  assert.equal(g('mtList').querySelector('.mt-item[data-id="P1"]'), null, '묶음의 메일은 따로 서지 않는다');
  assert.equal(group.querySelector('.mt-badge').textContent, '위원 0/2 회신', '회신한 위원 수라고 붙인다(2026-12-17)');
  assert.match(group.textContent, /위원별 2통 · .* 보냄 · 첨부 1 · 회신 1통 · 확인 필요 1/);
  assert.match(group.querySelector('.mt-consult-count').textContent, /^자문 서류 0\/11$/);
  // 위원마다 한 줄 — 이름 | 상태 | 서류 n/m(합이 머리의 자문 서류 0/11), 줄을 누르면 그 위원의 메일(이름이 단추 — 2026-12-18 부터 줄은 단추가 아니다)
  const cells = (x) => ['name', 'state', 'docs'].map((c) => x.querySelector(`.mt-person-${c}`).textContent);
  assert.deepEqual([...group.querySelectorAll('.mt-person[data-open]')].map((x) => [...cells(x), x.dataset.open, x.querySelector('button.mt-person-open').dataset.open]),
    [['kim@a.org', '기다림', '서류 0/6', 'P1', 'P1'], ['lee@b.org', '확인 필요', '서류 0/5', 'P2', 'P2']]);
  // 둘째 줄의 확인 필요 1 은 위원 줄의 확인 필요(lee — 세지 않은 채 정하지 않은 회신 q1)와 같은 셈이다(2026-12-18 — keyViews 하나로).
  assert.equal(group.querySelectorAll('.mt-person.review').length, 1);
  assert.match(group.querySelector('.mt-person.review').title, /정하지 않은 회신 1통 — 수락하거나 거부해 주세요/);
  assert.equal(group.querySelector('.mt-key'), null, '자문 묶음은 칩 대신 위원 줄');
  assert.match(g('mtSummary').textContent, /진행 중 2 · 완료 1/, '묶음은 하나로 센다');
  // 위원 칩 → 그 위원의 메일 상세, 돌아오면 그 칩에 초점
  group.querySelector('[data-open="P2"]').click();
  assert.ok(!isHidden('mtDetail') && isHidden('mtListBox'));
  g('mtBack').click();
  assert.equal(d.activeElement?.dataset.open, 'P2');
  // 등록 대기 — 묶음은 한 줄, 취소는 묶음 모두
  const pend = [...g('mtPending').querySelectorAll('.mt-check-meta')];
  assert.deepEqual(pend.map((x) => x.querySelector('button').dataset.cancel), ['0,1', '2']);
  assert.match(pend[0].textContent, /다른 자문.*위원별 2통 · x@c\.org, y@c\.org/);
  const cancel = pend[0].querySelector('button');
  cancel.click();
  cancel.click();
  await until(() => fs.calls.filter((c) => c[0] === 'cancel').length === 2, '묶음 대기 취소');
  assert.deepEqual(fs.calls.filter((c) => c[0] === 'cancel'), [['cancel', 'x@c.org'], ['cancel', 'y@c.org']]);
  await until(() => g('mtPending').querySelectorAll('.mt-check-meta').length === 1);
  // 묶음 지우기 — 두 번 눌러 묶음의 등록 모두
  const rm = g('mtList').querySelector('.mt-item-remove[data-batch="b1"]');
  assert.match(rm.getAttribute('aria-label'), /위원별 2통/);
  rm.click();
  assert.equal(fs.calls.filter((c) => c[0] === 'remove').length, 0);
  rm.click();
  await until(() => !g('mtList').querySelector('.mt-batch'), '묶음 지움');
  assert.deepEqual(fs.calls.filter((c) => c[0] === 'remove'), [['remove', 'P1'], ['remove', 'P2']]);
  assert.match(g('mtMsg').textContent, /등록을 지웠습니다: \[서면 자문 요청\] 화재 예방 외 3건 — 위원별 2통/);
  p.hide();   // 보이는 동안 도는 시계를 멈춘다
});

await ta('자문 서류 발송됨은 목록·상세에 함께 표시하고 서류가 바뀌거나 제외된 위원은 집계에서 뺀다', async () => {
  const { window } = new JSDOM('<section id="mail" class="mail hidden"></section>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const { consultPeople } = await import('../consult.js');
  const g = id => window.document.getElementById(id);
  const b = makeBook();
  b.settings.autoRefreshMin = 0;
  b.items = ['sent', 'auto', 'stale', 'excluded'].map(id => {
    const address = id + '@example.org', key = 'addr:' + address;
    const it = baseItem(id, '자문', at('2026-10-12'), {
      to: [{ name: '', address }], expect: [exp(key, 'done', [address])],
      consult: { requestedAt: 1, assignments: [{ address, topics: ['보고서'] }], batch: 'b1' },
      replies: [reply('r-' + id, { address }, { key, counted: true, review: 'accepted', attachments: [att('a', '서류.pdf', { stored: true })] })],
    });
    const [p] = consultPeople(it);
    const record = { address, stamp: p.sign, at: at('2026-10-14') };
    if (id !== 'auto') it.consult.confirms = [record];
    it.consult.review = { people: [{ address, stamp: p.stamp, checks: p.rows.map(() => ({ state: 'received' })) }] };
    it.consult.handoffs = [{ ...record, auto: id === 'auto', to: { id: 'admin', name: '담당자' }, channel: 'memo', file: '서류.zip' }];
    if (id === 'stale') it.replies[0].attachments.push(att('more', '추가.pdf'));
    if (id === 'excluded') it.expect[0].state = 'excluded';
    return restat(it);
  });
  const panel = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fakeSync(b), now: () => clock });
  panel.wire();
  await panel.show();
  const row = id => g('mtList').querySelector(`.mt-person[data-open="${id}"]`);
  assert.match(g('mtList').querySelector('.mt-consult-count').textContent, / · 확인 1 · 발송됨 2$/);
  for (const id of ['sent', 'auto']) assert.equal(row(id).querySelector('.mt-person-state').textContent, '발송됨');
  for (const id of ['stale', 'excluded']) assert.doesNotMatch(row(id).textContent, /발송됨/);
  row('sent').click();
  assert.equal(g('mtConsultList').querySelector('.mt-state-cell').textContent, '발송됨');
  assert.match(g('mtConsultList').querySelector('.mt-handoff-note').textContent, /^발송됨 .*담당자 · 쪽지/);
  g('mtBack').click();
  row('stale').click();
  assert.match(g('mtConsultList').querySelector('.mt-handoff-note.stale').textContent, /발송 후 서류가 바뀜/);
  panel.hide();
  window.close();
});

await ta('자문 — 붙잡힌 메일이 같은 위원의 다른 자문 메일에 이어졌어도 인증으로 보이고, 배달 실패 통지면 그렇다고 알린다(2026-12-16)', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const consultItem = (id, sentAt, addresses, replies = []) => restat(baseItem(id, '자문 ' + id, sentAt, {
    to: addresses.map((address) => ({ name: '', address })), expect: addresses.map((a) => exp(`addr:${a}`, 'open', [a])),
    consult: { requestedAt: 1, assignments: addresses.map((address) => ({ address, topics: ['문서 A'] })) }, replies,
  }));
  // 본문을 받아 두지 않은 알림 — 인증 글자는 전처럼 Outlook 에서 알림 메일(본문이 있으면 인증 허용+수신 — 2026-12-19 검사).
  const held = (id, address, key, extra) => reply(id, { name: '', address }, { key: `addr:${key}`, via: 'block', receivedAt: at('2026-12-15'), webLink: `https://outlook.office365.com/owa/?ItemID=${id}`, bodyStored: false, ...extra });
  const b = makeBook();
  b.items = [
    consultItem('OLD', at('2026-12-14'), ['kim@a.org', 'lee@b.org', 'han@c.org']),
    consultItem('NEW', at('2026-12-14'), ['kim@a.org'], [held('h1', 'kim@a.org', 'kim@a.org', { kind: 'candidate', subject: '의견서 송부' })]),
    consultItem('NDR', at('2026-12-14'), ['lee@b.org'], [held('h2', 'postmaster@mx.b.org', 'lee@b.org', { kind: 'ndr', subject: 'Delivery failure' })]),
    consultItem('LATE', at('2026-12-16'), ['lee@b.org']),
    consultItem('BARE', at('2026-12-14'), ['yoo@e.org'], [held('h3', 'yoo@e.org', 'yoo@e.org', { kind: 'candidate', subject: '의견서', webLink: '' })]),
  ];
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fakeSync(b), logEvent: () => {}, flash: () => {}, now: () => clock, openTab: (url) => { opened.push(url); } });
  p.wire();
  await p.show();
  const show = (id) => {
    g('mtList').querySelector(`.mt-item[data-id="${id}"]`).click();
    const rows = [...g('mtConsultList').querySelectorAll('tr.mt-exp')].map((r) => [r.dataset.key, r.querySelector('.mt-state-cell').textContent, r.querySelector('.mt-state-cell').dataset.notice === 'ndr', r.querySelector('[data-act="web"]')?.dataset.url.slice(-2) || '']);
    // 인증·배달 실패 배지 자체가 알림 메일을 여는 단추(2026-12-17) — 배지의 URL 과 누르면 열리는 URL, 칸의 title 첫 줄.
    const badges = [...g('mtConsultList').querySelectorAll('tr.mt-exp')].map((r) => {
      const b = r.querySelector('.mt-state-cell button.mt-state-open');
      const before = opened.length;
      b?.click();
      return [b?.dataset.url.slice(-2) || '', opened.slice(before).map((u) => u.slice(-2)).join(), (r.querySelector('.mt-state-cell').title || '').split('\n')[0]];
    });
    const notes = [...g('mtReplies').querySelectorAll('.mt-held')].map((n) => n.textContent);
    g('mtBack').click();
    return { rows, badges, notes };
  };
  // 배달 실패 통지로 선 곳은 인증 대신 배달 실패(과제 공유 파일과 같은 말 — 2026-12-17, 따로 있던 배달 실패 칩은 겹쳐서 뺐다), 그 밑의 회신·서류 상태도 함께.
  const old = show('OLD');
  assert.deepEqual(old.rows, [['addr:kim@a.org', '인증 · 기다림', false, 'h1'], ['addr:lee@b.org', '배달 실패 · 기다림', true, 'h2'], ['addr:han@c.org', '기다림', false, '']]);
  assert.equal(g('mtConsultList').querySelector('.mt-chip.ndr'), null);
  // 자문 서류 표에서도 배지를 누르면 그 알림 메일 — 배달 실패로 선 곳은 그 통지 메일, 기다림은 눌리지 않는다.
  assert.deepEqual(old.badges, [
    ['h1', 'h1', '누르면 Outlook에서 메일 보안 알림을 엽니다 — 거기서 [수신]을 누르세요'],
    ['h2', 'h2', '누르면 Outlook에서 배달 실패 통지를 엽니다 — 거기서 [수신]을 누르면 까닭을 볼 수 있습니다'],
    ['', '', ''],
  ]);
  const bare = show('BARE');
  assert.deepEqual([bare.rows, bare.badges], [[['addr:yoo@e.org', '인증 · 기다림', false, '']], [['', '', bare.badges[0][2]]]], '알림 메일 링크가 없는 인증은 누를 수 없는 글자');
  assert.match(bare.badges[0][2], /^\d{4}-\d\d-\d\d \d\d:\d\d · 의견서 — /, '누르라는 말 없이 받은 시각 · 제목 — 안내만');
  // 목록 카드의 위원 줄도 같은 글자(카드 자체가 단추라 줄은 글자)
  const listRows = [...g('mtList').querySelector('.mt-item[data-id="OLD"]').querySelectorAll('.mt-person')]
    .map((x) => [x.querySelector('.mt-person-name').textContent, x.querySelector('.mt-person-state').textContent, x.querySelector('.mt-person-docs').textContent, x.tagName, x.classList.contains('bounced')]);
  assert.deepEqual(listRows, [['kim@a.org', '인증 · 기다림', '서류 0/5', 'SPAN', false], ['lee@b.org', '배달 실패 · 기다림', '서류 0/5', 'SPAN', true], ['han@c.org', '기다림', '서류 0/5', 'SPAN', false]]);
  // 한 통짜리 자문 카드의 위원 줄도 인증·배달 실패 글자를 누르면 그 알림 메일(2026-12-18) — 카드는 열리지 않는다. 링크 없는 인증·다른 상태는 글자.
  const listBadges = (id) => [...g('mtList').querySelector(`.mt-item[data-id="${id}"]`).querySelectorAll('.mt-person')].map((x) => {
    const b = x.querySelector('.mt-person-state button.mt-state-open');
    const before = opened.length;
    b?.click();
    return [b?.textContent || '', opened.slice(before).map((u) => u.slice(-2)).join(), b?.getAttribute('aria-label') || '', (b?.title || '').split('\n')[0]];
  });
  assert.deepEqual(listBadges('OLD'), [
    ['인증', 'h1', '인증 — Outlook에서 메일 보안 알림 열기', '누르면 Outlook에서 메일 보안 알림을 엽니다 — 거기서 [수신]을 누르세요'],
    ['배달 실패', 'h2', '배달 실패 — Outlook에서 배달 실패 통지 열기', '누르면 Outlook에서 배달 실패 통지를 엽니다 — 거기서 [수신]을 누르면 까닭을 볼 수 있습니다'],
    ['', '', '', ''],
  ]);
  assert.ok(!g('mtListBox').classList.contains('hidden') && g('mtDetail').classList.contains('hidden'), '배지를 눌러도 카드는 열리지 않는다');
  assert.deepEqual(listBadges('BARE'), [['', '', '', '']], '알림 메일 링크가 없는 인증은 누를 수 없는 글자');
  g('mtList').querySelector('.mt-item[data-id="OLD"] .mt-person-docs').click();
  assert.ok(!g('mtDetail').classList.contains('hidden'), '위원 줄의 다른 곳을 누르면 지금처럼 카드(그 메일)의 상세');
  g('mtBack').click();
  assert.deepEqual(show('LATE').rows, [['addr:lee@b.org', '기다림', false, '']], '이 메일을 보내기 전의 알림은 이 메일의 것이 아니다');
  assert.match(show('NEW').notes[0], /의견서 송부/, '제목이 다르면 제목을 보인다');
  assert.match(show('NDR').notes[0], /배달 실패.*Delivery failure — .*전달되지 않았을 수/);
  p.hide();
});

await ta('자문 묶음 카드 — 열지 않고 위원마다 이름(소속) | 상태 | 서류 n/m, 인증인 위원도 그 밑의 회신·서류 상태가 보이고 상세와 같은 글자·같은 수(2026-12-17)', async () => {
  // 2026-12-17 사용자 지정: "전체 수신현황을 볼 수 있으면 좋겠는대 현제는 자문 서로 6/63 이라고만 있고, 회신 4/8 이라고 되어 있고, 최정환은 인증 필요 인데 다른거 왔는지는 알 수가 없네"
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const consultItem = (id, address, state, replies = []) => restat(baseItem(id, '[서면 자문 요청] 선적 전 점검과 화재 예방 외 3건', at('2026-12-16'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, state, [address], state === 'done' ? { by: address, doneAt: at('2026-12-17') } : {})],
    consult: { requestedAt: 1, assignments: [{ address, topics: ['선적 전 점검', '화재 탐지'] }], batch: 'cap' }, replies,
  }));
  // 본문을 받아 두지 않은 알림 — 인증 글자는 Outlook 에서 알림 메일(본문이 있으면 인증 허용+수신 — 2026-12-19 검사).
  const held = (id, address) => reply(id, { name: '', address }, { key: `addr:${address}`, via: 'block', receivedAt: at('2026-12-17'), subject: '자문의견서 송부', webLink: `https://outlook.office365.com/owa/?ItemID=${id}`, bodyStored: false });
  const answered = (id, address) => reply(id, { name: '', address }, { key: `addr:${address}`, counted: true, review: 'accepted', receivedAt: at('2026-12-17') });
  const b = makeBook();
  b.items = [
    consultItem('C1', 'choi@a.org', 'open', [held('h1', 'choi@a.org')]),                              // 인증 — 다른 것은 아무것도 오지 않음
    consultItem('C2', 'park@b.org', 'done', [answered('r2', 'park@b.org'), held('h2', 'park@b.org')]), // 인증 — 첨부 없는 회신은 왔음
    consultItem('C3', 'han@c.org', 'done', [answered('r3', 'han@c.org')]),
    consultItem('C4', 'oh@d.org', 'excluded'),
  ];
  const asked = [];
  const consultBundle = { expert: async (address) => { asked.push(address); return address === 'choi@a.org' ? { name: '최정환', org: '해양대' } : null; } };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fakeSync(b), logEvent: () => {}, flash: () => {}, now: () => clock, consultBundle, openTab: (url) => { opened.push(url); } });
  p.wire();
  await p.show();
  const group = () => g('mtList').querySelector('.mt-batch');
  await until(() => group().querySelector('.mt-person-name').textContent === '최정환(해양대)', '자문 카드의 성명·소속');
  assert.deepEqual(asked.sort(), ['choi@a.org', 'han@c.org', 'oh@d.org', 'park@b.org'], '주소마다 한 번');
  assert.equal(group().querySelector('.mt-badge').textContent, '위원 2/3 회신', '회신한 위원 수 — 제외한 위원은 세지 않는다');
  assert.match(group().querySelector('.mt-item-meta').textContent, / · 회신 2통 · /, '받은 회신 메일 수(알림은 빼고)');
  assert.equal(group().querySelector('.mt-consult-count').textContent, '자문 서류 0/18');
  // 접힌 카드 — 상태별 수만, 누르면 위원 줄이 모두(2026-12-23 사용자 지정: "상태별로 숫자만 놔두면 될듯, 아래로 내리기 하면 지금 처럼 보이게").
  const fold = () => group().querySelector('button.mt-fold');
  const folded = () => [fold().getAttribute('aria-expanded'), group().querySelector('.mt-people').hidden];
  assert.deepEqual(folded(), ['false', true], '처음에는 접혀 있다');
  assert.deepEqual([...fold().querySelectorAll('.mt-count')].map((x) => x.textContent), ['인증 2', '서류 부족 1', '제외 1'], '사람이 볼 것부터');
  assert.ok(group().closest('.mt-row').querySelector('.mt-item-tools button'), '동작 단추는 접힘 밖');
  fold().click();
  assert.deepEqual(folded(), ['true', false]);
  assert.ok(g('mtDetail').classList.contains('hidden'), '펼치기는 상세를 열지 않는다');
  group().querySelector('.mt-person[data-open]').click();
  g('mtBack').click();
  assert.deepEqual(folded(), ['true', false], '상세에 다녀와 다시 그려도 펼친 채');
  fold().click();
  assert.deepEqual(folded(), ['false', true]);
  const row = (x) => [x.querySelector('.mt-person-name').textContent, x.querySelector('.mt-person-state').textContent, x.querySelector('.mt-person-docs').textContent];
  const rows = [...group().querySelectorAll('.mt-person[data-open]')];
  assert.deepEqual(rows.map(row), [
    ['최정환(해양대)', '인증 · 기다림', '서류 0/6'],
    ['park@b.org', '인증 · 서류 부족', '서류 0/6'],
    ['han@c.org', '서류 부족', '서류 0/6'],
    ['oh@d.org', '제외', ''],
  ]);
  assert.deepEqual(rows.map((x) => [...x.classList].filter((c) => c !== 'mt-person').join()), ['held', 'held', 'missing', 'excluded']);
  assert.match(rows[0].title, /choi@a\.org/, '주소는 title 에');
  // 위원 줄의 인증 글자를 누르면 Outlook 에서 그 알림 메일 — 줄(그 위원의 메일 상세)은 열리지 않는다(2026-12-18 사용자 지정: "인증이 필요한 경우 outlook 열기 기능을 넣어줘 뱃지에").
  // 줄은 단추가 아니고(단추 안에 단추를 둘 수 없다) 이름이 그 위원의 메일을 여는 단추 — Tab 으로 이름 → 인증 글자 차례로 닿는다.
  assert.deepEqual(rows.map((x) => [x.tagName, [...x.querySelectorAll('button')].map((b) => b.className)]),
    [['SPAN', ['mt-person-open', 'mt-state-open']], ['SPAN', ['mt-person-open', 'mt-state-open']], ['SPAN', ['mt-person-open']], ['SPAN', ['mt-person-open']]], '인증이 아닌 위원의 상태는 눌리지 않는다');
  const nameBtn = rows[0].querySelector('button.mt-person-open');
  assert.deepEqual([nameBtn.type, nameBtn.dataset.open, nameBtn.textContent, nameBtn.tabIndex], ['button', 'C1', '최정환(해양대)', 0]);
  assert.equal(nameBtn.getAttribute('aria-label'), '최정환(해양대) · 인증 · 기다림 · 서류 0/6 — 이 위원의 메일 열기');
  const badge = rows[0].querySelector('.mt-person-state button.mt-state-open');
  assert.deepEqual([badge.textContent, badge.dataset.url, badge.getAttribute('aria-label')], ['인증', 'https://outlook.office365.com/owa/?ItemID=h1', '인증 — Outlook에서 메일 보안 알림 열기']);
  const before = opened.length;
  badge.click();
  rows[1].querySelector('button.mt-state-open').click();
  assert.deepEqual(opened.slice(before), ['https://outlook.office365.com/owa/?ItemID=h1', 'https://outlook.office365.com/owa/?ItemID=h2'], '그 위원의 알림 메일을 새 탭으로');
  assert.ok(!g('mtListBox').classList.contains('hidden') && g('mtDetail').classList.contains('hidden'), '줄은 열지 않는다');
  // 줄을 누르면 그 위원의 메일 — 상세도 같은 이름·글자·수
  rows[0].click();
  assert.equal(g('mtStatus').textContent, '위원 0/1 회신 · 진행 중');
  const tr = g('mtConsultList').querySelector('tr.mt-exp');
  assert.equal(tr.querySelector('.mt-key').textContent, '최정환(해양대)');
  assert.equal(tr.querySelector('.mt-addrs').textContent, 'choi@a.org', '성명을 찾았으면 주소는 이름 옆에');
  assert.equal(tr.querySelector('.mt-state-cell').textContent, '인증 · 기다림');
  assert.equal(tr.querySelector('summary .mt-badge').textContent, '0/6');
  g('mtBack').click();
  assert.ok(d.activeElement?.matches('button.mt-person-open[data-open="C1"]'), '돌아오면 그 위원의 이름 단추에 초점');
  // 줄의 다른 곳(서류 n/m)을 눌러도 그 위원의 메일, 이름 단추를 눌러도(Enter) 그 위원의 메일.
  group().querySelectorAll('.mt-person[data-open]')[1].querySelector('.mt-person-docs').click();
  assert.equal(g('mtConsultList').querySelector('tr.mt-exp .mt-state-cell').textContent, '인증 · 서류 부족');
  g('mtBack').click();
  group().querySelectorAll('.mt-person[data-open]')[2].querySelector('button.mt-person-open').click();
  assert.equal(g('mtConsultList').querySelector('tr.mt-exp .mt-state-cell').textContent, '서류 부족');
  g('mtBack').click();
  assert.equal(opened.length, before + 2, '줄을 열 때 Outlook 을 열지 않는다');
  p.hide();
});

await ta('자문 묶음 카드의 연결 필요는 어느 위원의 메일인지 짧은 이름을 붙인다 — 여럿이면 외 n명, 긴 이름은 줄이고 모두의 이름은 title 에. 한 통짜리 카드는 그대로', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  // 받을 곳에 없는 사람의 회신(key 없음) n 통이 이어진 위원의 메일.
  const member = (id, address, n = 0) => restat(baseItem(id, '[서면 자문 요청] 점검', at('2026-12-16'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], consult: { requestedAt: 1, assignments: [{ address, topics: ['가'] }], batch: 'b1' },
    replies: Array.from({ length: n }, (_, i) => reply(`${id}-${i}`, { name: '', address: 'office@z.org' })),
  }));
  const names = { 'lee@a.org': { name: '이가상', org: '가상대학교' }, 'long@c.org': { name: 'Alexandria Montgomery', org: '<b>"가상"연구원</b>' } };
  const b = makeBook();
  const fs = fakeSync(b);
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, consultBundle: { expert: async (address) => names[address] || null } });
  p.wire();
  const show = async (items) => {
    b.items = items;
    p.hide();
    await p.show();
    await p.state().bg;
    await wait(0);
    return [...g('mtList').querySelectorAll('.mt-item-meta .mt-pending')].map((x) => [x.textContent, x.title]);
  };
  const TIP = '받을 곳에 없는 사람의 회신 — 상세에서 받을 곳에 연결하거나 거부하세요';
  assert.deepEqual(await show([member('P1', 'lee@a.org', 1), member('P2', 'kim@b.org')]), [['연결 필요 1(이가상)', `${TIP}\n이가상(가상대학교)`]]);
  assert.deepEqual(await show([member('P1', 'lee@a.org'), member('P2', 'kim@b.org', 2)]), [['연결 필요 2(kim)', `${TIP}\nkim@b.org`]], '이름을 모르면 주소의 앞');
  assert.deepEqual(await show([member('P3', 'long@c.org', 1), member('P1', 'lee@a.org', 2), member('P2', 'kim@b.org')]),
    [['연결 필요 3(Alexandri… 외 1명)', `${TIP}\nAlexandria Montgomery(<b>"가상"연구원</b>), 이가상(가상대학교)`]]);
  assert.equal(g('mtList').querySelector('.mt-item-meta b'), null, '이름은 글자로만');
  assert.deepEqual(await show([member('P1', 'lee@a.org', 1)]), [['연결 필요 1', TIP]], '카드가 곧 그 메일이면 이름을 붙이지 않는다');
  p.hide();
});

await ta('받을 곳 머리의 메일 아이콘 — 그 곳의 가장 최근 회신(알림·자동 회신·배달 실패·후보는 빼고), 없으면 그 곳에 보낸 메일을 Outlook 에서 연다(2026-12-18)', async () => {
  // 2026-12-18 사용자 지정: "메일 바로 가기 가ㅣ능도 추가해주고" · "메일 확인하기를 메일 아이콘으로 상단에 있으면 좋겠다는 거야"
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const link = (id) => `https://outlook.office365.com/owa/?ItemID=${id}`;
  const G = restat(baseItem('G', '자료 요청', at('2026-10-10'), {
    webLink: link('G'),
    to: ['kim@a.org', 'lee@b.org', 'park@c.org'].map((address) => ({ name: '', address })),
    expect: [
      exp('addr:kim@a.org', 'done', ['kim@a.org'], { by: 'kim@a.org', doneAt: at('2026-10-11') }), exp('addr:lee@b.org', 'open', ['lee@b.org']), exp('addr:park@c.org', 'open', ['park@c.org']),
      exp('addr:new@d.org', 'open', ['new@d.org'], { addedAt: at('2026-10-12') }), exp('addr:oh@e.org', 'open', ['oh@e.org'], { addedAt: at('2026-10-12') }),
      exp('addr:han@f.org', 'done', ['han@f.org'], { by: 'han@f.org' }), exp('addr:yoo@g.org', 'done', ['yoo@g.org'], { by: 'yoo@g.org' }),
    ],
    followups: [{ id: 'F1', subject: '자료 요청(추가 안내)', sentAt: at('2026-10-13'), webLink: link('F1'), to: [{ name: '', address: 'new@d.org' }], cc: [], attachments: [] }],
    replies: [
      reply('k1', { name: '', address: 'kim@a.org' }, { key: 'addr:kim@a.org', receivedAt: at('2026-10-11'), webLink: link('k1'), counted: true, review: 'accepted' }),
      reply('k2', { name: '', address: 'kim@a.org' }, { key: 'addr:kim@a.org', receivedAt: at('2026-10-14'), webLink: link('k2'), subject: 'RE: 자료 요청 — 덧붙임' }),
      reply('k3', { name: '', address: 'kim@a.org' }, { key: 'addr:kim@a.org', receivedAt: at('2026-10-15'), webLink: link('k3'), kind: 'auto' }),
      reply('l1', { name: '', address: 'lee@b.org' }, { key: 'addr:lee@b.org', receivedAt: at('2026-10-14'), webLink: link('l1'), via: 'block', conversationId: 'nl1', subject: '자료 송부' }),
      reply('l2', { name: '', address: 'lee@b.org' }, { key: 'addr:lee@b.org', receivedAt: at('2026-10-14'), webLink: link('l2'), kind: 'candidate', score: 1 }),
      // han 은 회신 두 통 모두 링크가 있고, yoo 는 가장 최근 회신에 링크가 없으며, park 은 회신이 왔는데 링크가 없다(astra 지적 — "아직 받은 회신이 없습니다" 가 아니다).
      reply('h1', { name: '', address: 'han@f.org' }, { key: 'addr:han@f.org', receivedAt: at('2026-10-11'), webLink: link('h1') }),
      reply('h2', { name: '', address: 'han@f.org' }, { key: 'addr:han@f.org', receivedAt: at('2026-10-12'), webLink: link('h2'), subject: 'RE: 자료 요청 — 둘째' }),
      reply('y1', { name: '', address: 'yoo@g.org' }, { key: 'addr:yoo@g.org', receivedAt: at('2026-10-11'), webLink: link('y1'), subject: 'RE: 자료 요청 — 첫째' }),
      reply('y2', { name: '', address: 'yoo@g.org' }, { key: 'addr:yoo@g.org', receivedAt: at('2026-10-12'), webLink: '' }),
      reply('p1', { name: '', address: 'park@c.org' }, { key: 'addr:park@c.org', receivedAt: at('2026-10-12'), webLink: '' }),
    ],
  }));
  const b = makeBook();
  b.items = [G];
  const fs = fakeSync(b);
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, openTab: (url) => { opened.push(url); } });
  p.wire();
  await p.show();
  g('mtList').querySelector('.mt-item[data-id="G"]').click();
  const row = (key) => [...g('mtConsultList').querySelectorAll('tr[data-key]')].find((r) => r.dataset.key === key);
  const icon = (key) => row(key).querySelector('th.mt-expect-org button.mt-mail-open');
  assert.deepEqual(G.expect.map((e) => (icon(e.key) ? [icon(e.key).dataset.act, icon(e.key).dataset.url.split('=').pop(), icon(e.key).getAttribute('aria-label')] : null)), [
    ['web', 'k2', 'Outlook에서 kim@a.org의 회신 열기'],            // 가장 최근 회신(뒤에 온 자동 회신은 회신이 아니다)
    ['web', 'G', 'Outlook에서 lee@b.org에게 보낸 메일 열기'],        // 메일 보안 알림·후보는 회신이 아니다 → 보낸 메일
    ['web', 'G', 'Outlook에서 park@c.org에게 보낸 메일 열기'],       // 회신에 Outlook 링크가 없으면 보낸 메일
    ['web', 'F1', 'Outlook에서 new@d.org에게 보낸 메일 열기'],       // 보낸 뒤에 더한 받을 곳 — 그 주소에 보낸 더한 메일
    null,                                                          // 그 곳에 간 메일도 회신도 없으면 아이콘을 두지 않는다
    ['web', 'h2', 'Outlook에서 han@f.org의 회신 열기'],
    ['web', 'y1', 'Outlook에서 yoo@g.org의 회신 열기'],             // 가장 최근 회신에 링크가 없으면 링크가 있는 가장 최근 것
  ]);
  assert.ok(icon('addr:kim@a.org').querySelector('svg'), '글자 단추가 아니라 아이콘');
  assert.equal(icon('addr:kim@a.org').textContent, '');
  assert.match(icon('addr:kim@a.org').title, /^Outlook에서 kim@a\.org의 회신 열기 — 2026-10-1\d \d\d:\d\d · RE: 자료 요청 — 덧붙임\n회신 2통 중 가장 최근 것 — 다른 회신은 아래 받은 회신에서 엽니다$/);
  assert.match(icon('addr:park@c.org').title, /^Outlook에서 park@c\.org에게 보낸 메일 열기 — 받은 회신 1통에 Outlook 링크가 없어 보낸 메일을 엽니다\n2026-10-1\d \d\d:\d\d · 자료 요청$/, '회신이 왔으면 없다고 하지 않는다');
  assert.match(icon('addr:lee@b.org').title, / — 아직 받은 회신이 없습니다\n/, '메일 보안 알림·후보는 회신이 아니다');
  assert.match(icon('addr:han@f.org').title, /· RE: 자료 요청 — 둘째\n회신 2통 중 가장 최근 것 — /);
  assert.match(icon('addr:yoo@g.org').title, /· RE: 자료 요청 — 첫째\n회신 2통 중 Outlook 링크가 있는 가장 최근 것 — /);
  const ic = icon('addr:kim@a.org');
  assert.ok(ic.type === 'button' && !ic.disabled && ic.tabIndex === 0, '키보드로도(Tab·Enter)');
  assert.equal(row('addr:lee@b.org').querySelector('.mt-state-cell button.mt-state-open').dataset.url, link('l1'), '인증 배지는 그대로 알림 메일');
  const [before, calls] = [opened.length, fs.calls.length];
  ic.click();
  icon('addr:new@d.org').click();
  assert.deepEqual(opened.slice(before), [link('k2'), link('F1')], '누르면 그 메일을 새 탭으로');
  assert.equal(fs.calls.length, calls, '상태는 바꾸지 않는다');
  p.hide();
});

await ta('완료 — 두 번 눌러야 받은 파일·다운로드·자문 카드의 파일을 지우고 추적을 끝낸다. 카드가 작업 중이면 아무것도 지우지 않고, 묶음은 목록에서 한 번에(2026-12-16)', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const consultItem = (id, address, batch) => restat(baseItem(id, '자문 ' + id, at('2026-12-15'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], attachments: [{ ...att('f1', '양식.docx'), stored: true }],
    consult: { requestedAt: 1, assignments: [{ address, topics: ['문서 A'] }], ...(batch ? { batch } : {}) },
  }));
  const b = makeBook();
  b.items = [consultItem('S', 'kim@a.org'), consultItem('P1', 'kim@a.org', 'b1'), consultItem('P2', 'lee@b.org', 'b1')];
  b.items[0].downloads = [{ id: 7, at: 1 }, { id: 8, at: 1 }];
  b.settings.autoRefreshMin = 0;
  const fs = fakeSync(b);
  const cleared = [], removed = [];
  let busy = true;
  const p = createMailPanel({
    root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, confirmMs: 1000, download: async () => 42,
    removeDownloads: async (l) => { removed.push(l); return { removed: 1, left: [l[1]], lost: 0 }; },
    clearConsultFiles: async (done, open) => {
      if (busy) throw new Error('자문 카드에서 진행 중인 작업이 끝난 뒤 다시 눌러 주세요.');
      cleared.push([done.length, open.length]);
      return { files: open.length ? 0 : 3, waiting: open.length, unmatched: 0 };
    },
  });
  p.wire();
  await p.show();
  const count = () => fs.calls.filter((c) => c[0] === 'complete').length;
  g('mtList').querySelector('.mt-item[data-id="S"]').click();
  const btn = g('mtClose');
  assert.equal(btn.textContent, '완료');
  btn.click();
  assert.equal(btn.textContent, '미완료 1곳 · 한 번 더 누르면 파일을 지웁니다');
  assert.equal(count() + removed.length, 0, '한 번으로는 지우지 않는다');
  btn.click();
  await until(() => /진행 중인 작업/.test(g('mtMsg').textContent) && !btn.disabled, '카드 작업 중');
  assert.equal(count() + removed.length, 0, '카드가 작업 중이면 다른 것도 지우지 않는다');
  busy = false;
  btn.click();
  btn.click();
  await until(() => count() === 1 && !btn.disabled, '완료');
  assert.deepEqual([removed[0].map((r) => r.id), fs.calls.find((c) => c[0] === 'complete')[2]], [[7, 8], [{ id: 8, at: 1 }]], '못 지운 기록은 남긴다');
  assert.deepEqual(cleared, [[1, 2]]);
  assert.match(g('mtMsg').textContent, /받은 첨부 2개 · 다운로드 파일 1개를 지웠습니다.*메일 2통이 진행 중이라.*1개는 지우지 못했습니다/);
  assert.equal(btn.textContent, '다시 추적');
  assert.match(g('mtStatus').textContent, / · 완료$/);
  assert.ok(g('mtAllZip').classList.contains('hidden'));
  assert.equal(g('mtSentAtts').querySelector('.mt-att-off').textContent, '지움');
  assert.equal(g('mtSentAtts').querySelector('[data-act="dl"]'), null);
  g('mtBack').click();
  const done = g('mtList').querySelector('.mt-item-done[data-batch="b1"]');
  done.click();
  done.click();
  await until(() => count() === 3, '묶음 완료');
  assert.deepEqual(cleared.at(-1), [2, 0], '마지막 메일까지 끝나면 카드의 파일도');
  assert.match(g('mtMsg').textContent, /자문 카드 파일 3개를 지웠습니다/);
  assert.equal(g('mtList').querySelector('.mt-item-done'), null);
  assert.ok(g('mtList').querySelector('.mt-batch').classList.contains('done'));
  p.hide();
});
await ta('다시 불러오기 — 완료 기록을 유지하고 열린 본문·첨부를 다시 표시한다. 파일 정리와 다시 추적은 따로 한다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const b = makeBook();
  const it = restat(baseItem('S', '자문', at('2026-12-15'), {
    expect: [exp('addr:kim@a.org', 'open', ['kim@a.org'])], attachments: [att('f1', '양식.docx', { stored: true, gone: true })],
    consult: { requestedAt: 1, assignments: [{ address: 'kim@a.org', topics: ['문서 A'] }] },
    closed: true, cleanedAt: at('2026-12-16'),
  }));
  b.items = [it];
  b.settings.autoRefreshMin = 0;
  const fs = fakeSync(b);
  const pending = gate();
  fs.bodies = async () => it.cleanedAt ? [] : [{ messageId: it.id, contentType: 'text', content: '다시 받은 본문' }];
  fs.restore = async (id) => {
    fs.calls.push(['restore', id]);
    await pending.p;
    delete it.cleanedAt;
    it.restoredAt = at('2026-12-23');
    delete it.attachments[0].gone;
    return { item: it, bodies: 1, files: 1 };
  };
  let cardCalls = 0;
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, now: () => clock, consultHandoff: {},
    clearConsultFiles: async () => { cardCalls++; return {}; } });
  p.wire();
  await p.show();
  const listed = () => g('mtList').querySelector('.mt-item-restore[data-id="S"]');
  assert.equal(listed().textContent, '다시 불러오기');
  g('mtList').querySelector('.mt-item[data-id="S"]').click();
  const restore = g('mtRestore');
  assert.ok(!restore.classList.contains('hidden') && g('mtClean').classList.contains('hidden'));
  assert.match(restore.title, /Outlook.*외부 링크/);
  g('mtSentBody').click();
  await until(() => g('mtSentText').textContent.includes('다시 불러오기'), '지웠던 본문');
  restore.click();
  restore.click();
  assert.ok(restore.disabled && g('mtClose').disabled && g('mtRemove').disabled);
  assert.match(restore.textContent, /불러오는 중/);
  pending.open();
  await until(() => !restore.disabled && restore.classList.contains('hidden'), '복구');
  assert.deepEqual(callsOf(fs, 'restore'), [['restore', 'S']]);
  assert.equal(callsOf(fs, 'close').length, 0);
  assert.ok(it.closed && g('mtStatus').textContent.endsWith(' · 완료'));
  assert.equal(g('mtClose').textContent, '다시 추적');
  assert.equal(g('mtSentText').textContent, '다시 받은 본문');
  assert.ok(g('mtSentAtts').querySelector('[data-act="dl"]') && !g('mtAllZip').classList.contains('hidden'));
  assert.ok(!g('mtClean').classList.contains('hidden'));
  g('mtBack').click();
  assert.ok(!listed() && g('mtList').querySelector('.mt-item-clean[data-id="S"]'));
  assert.equal(g('mtList').querySelector('.mt-item-handoff'), null, '회신 파일이 없으면 송부하지 않는다');
  assert.equal(g('mtList').querySelector('.mt-badge').textContent, '완료');
  g('mtList').querySelector('.mt-item[data-id="S"]').click();
  g('mtClean').click();
  assert.equal(callsOf(fs, 'complete').length, 0);
  g('mtClean').click();
  await until(() => !restore.disabled && !restore.classList.contains('hidden'), '다시 정리');
  assert.equal(callsOf(fs, 'complete').length, 1);
  assert.equal(cardCalls, 0, '공문 카드의 파일은 다시 지우지 않는다');
  g('mtClose').click();
  await until(() => !it.closed && !g('mtClose').disabled, '다시 추적');
  assert.ok(!restore.classList.contains('hidden'), '다시 추적한 뒤에도 복구할 수 있다');
  assert.equal(callsOf(fs, 'restore').length, 1, '다시 추적만으로 파일을 받지 않는다');
  p.hide();
});

await ta('다시 불러오기 — 혼합 묶음에서 정리한 것만 받는다. 실패와 누락을 알리고 재시도 시 받은 것은 건너뛴다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const b = makeBook();
  b.items = ['A', 'B', 'C', 'D'].map((id) => {
    const address = id.toLowerCase() + '@a.org';
    return restat(baseItem(id, '자문', at('2026-12-15'), {
      expect: [exp('addr:' + address, 'open', [address])],
      consult: { requestedAt: 1, assignments: [{ address, topics: ['문서 A'] }], batch: 'b1' },
      ...(id !== 'D' ? { closed: true, cleanedAt: at('2026-12-16') } : {}),
    }));
  });
  b.settings.autoRefreshMin = 0;
  const fs = fakeSync(b);
  const pending = gate();
  let retry = false;
  fs.restore = async (id) => {
    fs.calls.push(['restore', id]);
    await pending.p;
    if (!retry && id === 'A') throw new Error('원본을 찾을 수 없습니다');
    const item = b.items.find((it) => it.id === id);
    delete item.cleanedAt;
    item.restoredAt = at('2026-12-23');
    item.restorePending = !retry && id === 'B';
    return { item, bodies: 1, files: 1, missingFiles: item.restorePending ? 1 : 0, links: id === 'C' ? 1 : 0 };
  };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, now: () => clock });
  p.wire();
  await p.show();
  const button = () => g('mtList').querySelector('.mt-item-restore[data-batch="b1"]');
  button().click();
  assert.ok(button().disabled && g('mtList').querySelector('.mt-item-done').disabled && g('mtList').querySelector('.mt-item-remove').disabled);
  g('mtList').querySelector('.mt-person-open[data-open="A"]').click();
  assert.ok(g('mtRestore').disabled && g('mtClose').disabled && g('mtRemove').disabled);
  g('mtBack').click();
  assert.ok(button().disabled, '화면을 다시 그려도 진행 중인 받기를 중복 실행할 수 없다');
  pending.open();
  await until(() => button() && !button().disabled, '묶음 일부 복구');
  assert.match(g('mtMsg').textContent, /첨부 2개를 다시 불러왔습니다.*첨부 1개를 받지 못했습니다.*1통 불러오기 실패.*외부 링크.*1개/);
  assert.ok(g('mtMsg').classList.contains('error'));
  retry = true;
  button().click();
  await until(() => !button(), '재시도');
  assert.deepEqual(callsOf(fs, 'restore').map((c) => c[1]), ['A', 'B', 'C', 'A', 'B']);
  assert.ok(!g('mtMsg').classList.contains('error'));
  const done = g('mtList').querySelector('.mt-item-done');
  done.click();
  done.click();
  await until(() => g('mtList').querySelector('.mt-item-clean'), '남은 메일 완료');
  assert.deepEqual(callsOf(fs, 'complete').map((c) => c[1]), ['D'], '이미 복구한 완료 메일은 건드리지 않는다');
  p.hide();
});

await ta('내려받은 기록은 항목에 남기고, 완료할 때 이 확장이 그때 받은 것만 다운로드 폴더에서 지운다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const b = makeBook();
  const start = (ms) => new Date(clock + ms).toISOString();
  const rows = {
    1: { byExtensionId: 'me', state: 'complete', exists: true, startTime: start(-5000) },
    2: { byExtensionId: 'other', state: 'complete', exists: true, startTime: start(-5000) },
    3: { byExtensionId: 'me', state: 'complete', exists: true, startTime: start(-86_400_000) },
    4: { byExtensionId: 'me', state: 'interrupted', exists: false, startTime: start(-5000) },
    5: { byExtensionId: 'me', state: 'complete', exists: true, startTime: start(-5000), locked: true },
  };
  const files = [];
  const before = globalThis.chrome;
  globalThis.chrome = { ...before, runtime: { ...before?.runtime, id: 'me' }, downloads: {
    search: async ({ id }) => (rows[id] ? [rows[id]] : []), erase: async () => [],
    removeFile: async (id) => { if (rows[id].locked) throw new Error('locked'); files.push(id); },
  } };
  try {
    const fs = fakeSync(b);
    const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, confirmMs: 1000, download: async () => 1 });
    p.wire();
    await p.show();
    g('mtList').querySelector('.mt-item[data-id="A"]').click();
    g('mtReplies').querySelector('[data-reply="r1"] [data-act="dl"]').click();
    await until(() => b.items[0].downloads?.length === 1, '기록');
    assert.deepEqual(b.items[0].downloads, [{ id: 1, at: clock }]);
    b.items[0].downloads.push(...[2, 3, 4, 5, 6].map((id) => ({ id, at: clock })));
    g('mtClose').click();
    g('mtClose').click();
    await until(() => fs.calls.some((c) => c[0] === 'complete'), '완료');
    assert.deepEqual(files, [1], '다른 확장·다른 때의 것, 취소한 것은 건드리지 않는다');
    assert.deepEqual(fs.calls.find((c) => c[0] === 'complete')[2].map((r) => r.id), [5]);
    p.hide();
  } finally { globalThis.chrome = before; }
});

await ta('받을 것(일반 메일) — 보낸 본문·첨부를 보며 Claude 제안 → 고치기 → 저장, 받을 곳마다 받을 것 n/m 과 줄마다 상태·받음/안 옴, 회신이 오면 저절로 확인. 자문 메일은 자문에서 정한 서류를 보기로만(2026-12-17)', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const { normalizeAsks } = await import('../model.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const fire = (node, type) => node.dispatchEvent(new window.Event(type, { bubbles: true }));
  const G = restat(baseItem('G', '자료 요청', at('2026-12-16'), {
    to: [{ name: '', address: 'a@foo.com' }, { name: '', address: 'c@bar.com' }],
    expect: [exp('foo.com', 'done', ['a@foo.com'], { by: 'a@foo.com', doneAt: at('2026-12-17') }), exp('bar.com', 'open', ['c@bar.com'])],
    replies: [reply('g1', { name: '김', address: 'a@foo.com' }, { key: 'foo.com', counted: true, hasAttachments: true, receivedAt: at('2026-12-17'),
      attachments: [{ ...att('ga', '사업자등록증.pdf'), stored: true, missing: false }] })],
    attachments: [{ ...att('gt', '요청서.docx'), stored: true, missing: false }],
  }));
  const C = restat(baseItem('C', '[서면 자문 요청] 선적 전 점검 외 1건', at('2026-12-16'), {
    to: [{ name: '', address: 'kim@uni.ac.kr' }], expect: [exp('addr:kim@uni.ac.kr', 'open', ['kim@uni.ac.kr'])],
    consult: { requestedAt: 1, assignments: [{ address: 'kim@uni.ac.kr', topics: ['선적 전 점검', '화재 예방'] }] },
  }));
  const b = makeBook();
  b.items = [G, C];
  const fs = fakeSync(b);
  const itemOf = (id) => b.items.find((x) => x.id === id);
  Object.assign(fs, {
    async bodies(id) {
      fs.calls.push(['bodies', id]);
      return id === 'G' ? [{ itemId: 'G', messageId: 'G', contentType: 'html', content: '<p>사업자등록증 사본과 참석 여부를 알려 주세요.</p>' },
        { itemId: 'G', messageId: 'g1', contentType: 'text', content: '보내 드립니다. 참석합니다.\n-----Original Message-----\n참석 여부를 알려 주세요' }] : [];
    },
    async files(id) { fs.calls.push(['files', id]); return id === 'G' ? [{ itemId: 'G', messageId: 'g1', attachmentId: 'ga', name: '사업자등록증.pdf', bytes: new Uint8Array([37, 80, 68, 70]) }] : []; },
    async saveAsks(id, list, { source, edited } = {}) {
      fs.calls.push(['saveAsks', id, list, source]);
      const it = itemOf(id);
      it.asks = normalizeAsks({ ...(it.asks || {}), list, source, edited, savedAt: '2026-12-18T00:00:00Z' });
      return it;
    },
    async saveAskReview(id, review) { fs.calls.push(['saveAskReview', id]); itemOf(id).asks.review = review; return itemOf(id); },
    async markAsk(id, key, askId, state) {
      fs.calls.push(['markAsk', id, key, askId, state]);
      const it = itemOf(id);
      const marks = { ...(it.asks.marks || {}) };
      if (state) marks[`${key}\u0001${askId}`] = state; else delete marks[`${key}\u0001${askId}`];
      it.asks = { ...it.asks, marks };
      return it;
    },
  });
  const suggested = [];
  const judged = [];
  const logs = [];
  const p = createMailPanel({
    root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: (kind, ok, text) => logs.push({ ok, text }), flash: () => {}, now: () => clock,
    readConsultText: async ({ name }) => (name === '사업자등록증.pdf' ? '사업자등록증 2026-12-01 발급' : ''),
    askMailAsks: async (input) => { suggested.push(JSON.parse(input)); return { asks: [{ kind: 'file', label: '사업자등록증 사본', check: '최근 발급' }, { kind: 'content', label: '참석 여부' }] }; },
    askMailReceipt: async (input) => { judged.push(JSON.parse(input)); return { checks: [{ slot: 1, state: 'received', source: 2 }, { slot: 2, state: 'received', source: 1 }] }; },
  });
  p.wire();
  await p.show();
  // 받을 것을 정하지 않은 일반 메일 — 상세에 '받을 것 정하기' 와 안내, 받을 곳 표에는 받을 것 접힘이 없다.
  g('mtList').querySelector('.mt-item[data-id="G"]').click();
  assert.equal(g('mtAsksTitle').textContent, '받을 것');
  const tool = (act) => g('mtAsks').querySelector(`[data-act="${act}"]`);
  assert.equal(tool('ask-edit').textContent, '받을 것 정하기');
  assert.match(g('mtAsksBody').textContent, /회신으로 받을 파일과 확인할 내용을 정하면 받을 곳마다 받을 것 n\/m 으로 셉니다/);
  assert.ok(!g('mtConsultList').querySelector('details[data-ask-who]'));
  // 정하기 — 보낸 메일 본문(글자로만)과 첨부 이름을 보며 적는다. 단추로 열면 Claude 제안은 사람이 누를 때만.
  tool('ask-edit').click();
  assert.ok(g('mtAsks').classList.contains('editing'));
  await until(() => g('mtAsks').querySelector('.mt-asks-text').textContent === '사업자등록증 사본과 참석 여부를 알려 주세요.', '보낸 메일 본문');
  assert.equal(g('mtAsks').querySelector('.mt-asks-text').children.length, 0, '본문은 글자로만');
  assert.deepEqual([...g('mtAsks').querySelectorAll('.mt-asks-atts li')].map((li) => li.textContent), ['요청서.docx']);
  assert.equal(suggested.length, 0);
  tool('ask-suggest').click();
  await until(() => g('mtAsks').querySelectorAll('.mt-ask-row').length === 2, 'Claude 제안');
  assert.deepEqual(suggested[0], { subject: '자료 요청', body: '사업자등록증 사본과 참석 여부를 알려 주세요.', attachments: ['요청서.docx'] });
  assert.match(g('mtAsksMsg').textContent, /Claude 가 2개를 제안했습니다/);
  const rows = () => [...g('mtAsks').querySelectorAll('.mt-ask-row')];
  assert.deepEqual(rows().map((r) => [r.dataset.id, r.querySelector('select').value, r.querySelector('[data-f="label"]').value, r.querySelector('[data-f="check"]').value]),
    [['k1', 'file', '사업자등록증 사본', '최근 발급'], ['k2', 'content', '참석 여부', '']]);
  // 고치기 — 이름을 바꾸고, 줄을 더했다 지운다(적는 동안 다시 그리지 않는다).
  const label2 = rows()[1].querySelector('[data-f="label"]');
  label2.value = '참석 여부와 인원';
  fire(label2, 'input');
  assert.equal(rows()[1].querySelector('[data-f="label"]'), label2, '적는 칸은 그대로(자리를 잃지 않는다)');
  tool('ask-add').click();
  assert.equal(rows().length, 3);
  assert.equal(rows()[2].dataset.id, 'k3');
  rows()[2].querySelector('[data-act="ask-del"]').click();
  assert.equal(rows().length, 2);
  tool('ask-save').click();
  await until(() => !g('mtAsks').classList.contains('editing'), '저장');
  assert.deepEqual(fs.calls.filter((c) => c[0] === 'saveAsks'), [['saveAsks', 'G', [
    { id: 'k1', kind: 'file', label: '사업자등록증 사본', check: '최근 발급' }, { id: 'k2', kind: 'content', label: '참석 여부와 인원', check: '' }], 'claude']]);
  assert.deepEqual([...g('mtAsks').querySelectorAll('.mt-asks-list li')].map((li) => li.textContent), ['파일사업자등록증 사본확인: 최근 발급', '내용참석 여부와 인원']);
  assert.match(g('mtAsks').querySelector('.mt-asks-foot').textContent, /받을 곳마다 같게 · Claude 가 만든 것을 고침/);
  // 회신이 온 foo.com 은 저절로 확인한다 — 본문(인용 뗌)과 첨부 글을 보내고, 둘 다 받았으면 완료. bar.com 은 회신 대기.
  await until(() => fs.calls.some((c) => c[0] === 'saveAskReview') && !g('mtAsks').getAttribute('aria-busy')?.includes('true') && !/확인하는 중/.test(g('mtAsksMsg').textContent), '저절로 확인');
  assert.equal(judged.length, 1);
  assert.deepEqual(judged[0].documents.map((x) => [x.id, x.name, x.text]), [[1, '회신 본문', '보내 드립니다. 참석합니다.'], [2, '사업자등록증.pdf', '사업자등록증 2026-12-01 발급']]);
  const expRow = (key) => [...g('mtConsultList').querySelectorAll('tr.mt-exp')].find((r) => r.dataset.key === key);
  await until(() => expRow('foo.com').querySelector('.mt-state-cell').textContent === '완료', '받을 것을 다 받은 곳은 완료');
  const fold = (key) => expRow(key).querySelector('details[data-ask-who]');
  assert.equal(fold('foo.com').querySelector('.mt-badge').textContent, '2/2');
  assert.deepEqual([...fold('foo.com').querySelectorAll('.mt-ask-docs li')].map((li) => li.querySelector('.mt-ask-state .mt-chip').textContent), ['수신', '수신']);
  assert.match(fold('foo.com').querySelector('.mt-ask-docs li').textContent, /사업자등록증\.pdf/);
  assert.equal(expRow('bar.com').querySelector('.mt-state-cell').textContent, '기다림');
  assert.equal(fold('bar.com').querySelector('.mt-badge').textContent, '0/2');
  assert.match(g('mtAsksMsg').textContent, /받을 것 확인 1곳/);
  assert.ok(logs.some((l) => l.ok && l.text === '받을 것 자동 확인'));
  // 사람 표시 — 회신이 없어도 받음으로 칠 수 있고, 되돌리기로 푼다.
  fold('bar.com').querySelector('[data-ask-mark="received"][data-ask="k1"]').click();
  await until(() => fs.calls.some((c) => c[0] === 'markAsk') && fold('bar.com').querySelector('.mt-badge').textContent === '1/2', '받음 표시');
  assert.deepEqual(fs.calls.find((c) => c[0] === 'markAsk'), ['markAsk', 'G', 'bar.com', 'k1', 'received']);
  const k1 = fold('bar.com').querySelector('li[data-ask="k1"]');
  assert.ok(k1.querySelector('.mt-manual') && k1.querySelector('[data-ask-mark=""]'), '손으로 정한 것 — 되돌리기');
  // 목록 — 받을 곳 칩에 받은 수, 카드에 받을 것 n/m.
  g('mtBack').click();
  const card = g('mtList').querySelector('.mt-item[data-id="G"]');
  assert.deepEqual([...card.querySelectorAll('.mt-key')].map((k) => k.textContent), ['foo.com · 완료 · 2/2', 'bar.com · 기다림 · 1/2']);
  assert.equal(card.querySelector('.mt-consult-count').textContent, '받을 것 3/4');
  // 자문 메일 — 받을 것 칸을 그리지 않는다(2026-12-19 사용자 지정: "받을 것/자문에서 정함.. 이건 왜 필요하냐  수선처별 회신/자문 서류에 나와 있어서 중복이야").
  // 같은 서류는 수신처별 회신 · 자문 서류의 위원 블록에 회신 전부터 '회신 대기' 로 선다.
  g('mtList').querySelector('.mt-item[data-id="C"]').click();
  assert.ok(g('mtAsks').classList.contains('hidden'), '자문 메일은 받을 것 칸을 숨긴다');
  assert.equal(g('mtAsksTools').children.length, 0, '자문 메일에는 정하기·고치기가 없다');
  assert.equal(g('mtAsksBody').textContent, '');
  assert.deepEqual([...g('mtConsultList').querySelectorAll('.mt-docs li')].map((li) => li.textContent),
    ['자문의견서 1 · 선적 전 점검회신 대기', '자문의견서 2 · 화재 예방회신 대기', '신분증 사본회신 대기', '통장 사본회신 대기', '개인정보 이용 동의서회신 대기', '이력서회신 대기'], '같은 서류가 위원 블록에');
  p.hide();
});

// 받을 것을 Claude 가 저절로 만든다(2026-12-18 사용자 지정: "자동으로 클로드가 메일이 들어 오면 opus 모델라 어떤걸 받아야 하는지 리스트를 만들어 주고 사용자가 나중에 보고
// 삭제하거나 추가할수 있도록 해줘") — 흉내 sync 의 autoAsks 는 sync.js 와 같은 규칙(사람이 정했으면 쓰지 않음 · 있던 목록에 더하기만 · 실패는 까닭만).
const { mergeAsks, normalizeAsks: askNorm } = await import('../model.js');
function autoSync(b) {
  const fs = fakeSync(b);
  const itemOf = (id) => b.items.find((x) => x.id === id);
  Object.assign(fs, {
    async bodies(id) {
      fs.calls.push(['bodies', id]);
      const it = itemOf(id);
      if (!it) return [];
      return [
        { itemId: id, messageId: id, contentType: 'html', content: `<p>${id} 견적서를 보내 주세요.</p>` },
        ...(it.followups || []).map((f) => ({ itemId: id, messageId: f.id, contentType: 'text', content: `${f.id} 사업자등록증도 보내 주세요.\n-----Original Message-----\n견적서를 보내 주세요` })),
        ...(it.replies || []).map((r) => ({ itemId: id, messageId: r.id, contentType: 'text', content: '참석합니다.' })),
      ];
    },
    async files(id) { fs.calls.push(['files', id]); return []; },
    async saveAsks(id, list, { source, edited } = {}) {
      fs.calls.push(['saveAsks', id, list.map((r) => r.label), source, edited]);
      const it = itemOf(id);
      it.askAuto = { ...(it.askAuto || { read: [] }), human: true };
      const asks = askNorm({ ...(it.asks || {}), list, source, edited, savedAt: '2026-12-18T00:00:00Z' });
      if (asks) it.asks = asks; else delete it.asks;
      return it;
    },
    async autoAsks(id, { list = [], read = [], error = '' } = {}) {
      fs.calls.push(['autoAsks', id, list.map((r) => r.label), read, error]);
      const it = itemOf(id);
      const a = it?.askAuto;
      if (!it || !a || a.human) return it || null;
      const stamp = '2026-12-18T00:00:00Z';
      if (error) { it.askAuto = { ...a, state: 'failed', at: stamp, error }; return it; }
      const merged = mergeAsks(it.asks?.list || [], list);
      it.askAuto = { read: [...new Set([...a.read, ...read])], state: merged.list.length ? 'made' : 'none', at: stamp };
      if (merged.added) it.asks = askNorm({ ...(it.asks || {}), list: merged.list, source: it.asks?.source || 'claude', savedAt: stamp });
      return it;
    },
    async saveAskReview(id, review) { fs.calls.push(['saveAskReview', id]); itemOf(id).asks.review = review; return itemOf(id); },
  });
  return fs;
}
function autoPanel(fs, deps) {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const g = (id) => window.document.getElementById(id);
  const logs = [];
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: (kind, ok, text) => logs.push({ ok, text }), flash: () => {}, now: () => clock, ...deps });
  p.wire();
  const pick = async (ids) => {
    g('mtRegister').click();
    await until(() => g('mtReg').getAttribute('aria-busy') === 'false' && g('mtRegList').querySelector(`input[value="${ids[0]}"]`), '등록 칸');
    for (const id of ids) {
      const box = g('mtRegList').querySelector(`input[value="${id}"]`);
      box.checked = true;
      box.dispatchEvent(new window.Event('change', { bubbles: true }));
    }
    g('mtRegGo').click();
  };
  const card = (id) => g('mtList').querySelector(`.mt-item[data-id="${id}"]`);
  const count = (id) => card(id)?.querySelector('.mt-consult-count')?.textContent;
  return { window, g, p, logs, pick, card, count };
}

await ta('여러 건을 한 번에 등록해도 메일마다 Claude 가 받을 것 목록을 저절로 만들어 바로 둔다 — 저장을 누르지 않고, 한 번에 한 메일씩 차례로, 목록 카드에 만드는 중 → 받을 것 0/n(2026-12-18)', async () => {
  const fs = autoSync(makeBook());
  const asked = [];
  let live = 0;
  let peak = 0;
  const hold = gate();
  const { g, p, logs, pick, card, count } = autoPanel(fs, {
    askMailAsks: async (input) => {
      live++;
      peak = Math.max(peak, live);
      asked.push(JSON.parse(input));
      if (asked.length === 1) await hold.p;
      await wait(5);
      live--;
      return { asks: [{ kind: 'file', label: '견적서', check: '부가세 포함' }] };
    },
  });
  await p.show();
  await pick(['n1', 'n3']);
  await until(() => g('mtReg').classList.contains('hidden') && asked.length === 1 && count('n1'), '등록 뒤 첫 메일을 묻는다');
  assert.equal(count('n1'), '받을 것 만드는 중…');
  assert.equal(count('n3'), '받을 것 만드는 중…', '차례를 기다리는 메일도');
  assert.equal(count('A'), undefined, '표시(askAuto)가 없는 옛 항목은 저절로 만들지 않는다');
  hold.open();
  await until(() => callsOf(fs, 'autoAsks').length === 2 && count('n3') === '받을 것 0/1', '두 메일 모두');
  assert.equal(peak, 1, '한 번에 한 메일 — 다른 Claude 확인과 같은 차례');
  assert.deepEqual(callsOf(fs, 'autoAsks').map((c) => c.slice(1)), [['n1', ['견적서'], ['n1'], ''], ['n3', ['견적서'], ['n3'], '']]);
  assert.deepEqual(asked.map((x) => x.subject), ['새 견적 요청', '견적 재요청']);
  assert.equal(asked[0].body, 'n1 견적서를 보내 주세요.', '보낸 메일 본문(글자로)');
  assert.equal(callsOf(fs, 'saveAsks').length, 0, '사람이 저장을 누르지 않는다');
  assert.equal(count('n1'), '받을 것 0/1');
  const n1 = fs.book().items.find((x) => x.id === 'n1');
  assert.deepEqual(n1.asks.list, [{ id: 'k1', kind: 'file', label: '견적서', check: '부가세 포함' }]);
  assert.equal(n1.asks.source, 'claude');
  assert.ok(logs.filter((l) => l.ok && l.text === '받을 것 자동 작성: 1개').length === 2, '메일마다 기록 한 줄');
  await until(() => !g('mtRefresh').disabled, '등록 뒤 새로고침');
  // 상세를 열고 다시 그려도 다시 묻지 않는다.
  card('n1').click();
  assert.match(g('mtAsks').querySelector('.mt-asks-foot').textContent, /받을 곳마다 같게 · Claude 가 만듦/);
  g('mtBack').click();
  await wait(20);
  assert.equal(asked.length, 2);
  p.hide();
});

await ta('한 건 등록이면 상세를 열고 고치는 칸 없이 받을 것 칸에서 만드는 중 → 만든 목록(Claude 가 만듦). 사람이 지우고 더해 저장하면 그 뒤로는 메일을 더해도 Claude 가 묻지도 덮지도 않는다', async () => {
  const fs = autoSync(makeBook());
  const asked = [];
  const hold = gate();
  const { window, g, p, pick } = autoPanel(fs, {
    askMailAsks: async (input) => { asked.push(JSON.parse(input)); await hold.p; return { asks: [{ kind: 'file', label: '회의록', check: '서명' }] }; },
  });
  await p.show();
  await pick(['n2']);
  await until(() => !g('mtDetail').classList.contains('hidden') && asked.length === 1 && /만드는 중/.test(g('mtAsksBody').textContent), '상세 + 묻는 중');
  assert.equal(g('mtHeader').querySelector('.mt-title').textContent, '회의록 공유');
  assert.ok(!g('mtAsks').classList.contains('editing'), '고치는 칸은 펴지 않는다');
  assert.equal(g('mtAsksBody').textContent, 'Claude 가 보낸 메일을 읽고 받을 것 목록을 만드는 중…');
  assert.equal(g('mtAsks').getAttribute('aria-busy'), 'true');
  hold.open();
  await until(() => g('mtAsks').querySelector('.mt-asks-list'), '만든 목록');
  assert.deepEqual([...g('mtAsks').querySelectorAll('.mt-asks-list li')].map((li) => li.textContent), ['파일회의록확인: 서명']);
  assert.match(g('mtAsks').querySelector('.mt-asks-foot').textContent, /받을 곳마다 같게 · Claude 가 만듦/);
  assert.equal(g('mtAsks').querySelector('[data-act="ask-edit"]').textContent, '고치기');
  // 사람이 고친다 — Claude 의 줄을 지우고 줄을 더해 저장.
  g('mtAsks').querySelector('[data-act="ask-edit"]').click();
  const rows = () => [...g('mtAsks').querySelectorAll('.mt-ask-row')];
  assert.deepEqual(rows().map((r) => r.querySelector('[data-f="label"]').value), ['회의록'], '고치는 칸은 Claude 가 만든 목록에서 시작');
  rows()[0].querySelector('[data-act="ask-del"]').click();
  g('mtAsks').querySelector('[data-act="ask-add"][data-kind="content"]').click();
  const label = rows()[0].querySelector('[data-f="label"]');
  label.value = '참석 여부';
  label.dispatchEvent(new window.Event('input', { bubbles: true }));
  g('mtAsks').querySelector('[data-act="ask-save"]').click();
  await until(() => !g('mtAsks').classList.contains('editing'), '저장');
  assert.deepEqual(callsOf(fs, 'saveAsks').map((c) => c.slice(1)), [['n2', ['참석 여부'], 'claude', true]]);
  assert.match(g('mtAsks').querySelector('.mt-asks-foot').textContent, /받을 곳마다 같게 · Claude 가 만든 것을 고침/);
  const it = fs.book().items.find((x) => x.id === 'n2');
  assert.equal(it.askAuto.human, true, '사람이 정한 목록');
  // 같은 일로 메일을 더해도(사람이 정한 목록이면 sync.addMail 이 표시를 다시 세우지 않는다 — model.js armAskAuto) Claude 는 묻지 않는다.
  it.followups = [{ id: 'f9', subject: '회의록 추가 안내', attachments: [] }];
  g('mtBack').click();
  await wait(30);
  assert.equal(asked.length, 1);
  assert.deepEqual(it.asks.list.map((a) => a.label), ['참석 여부']);
  p.hide();
});

await ta('회신이 이미 온 메일은 목록이 생기면 그 회신으로 받을 것을 이어서 확인 · 더한 메일은 그 메일만 읽어 없는 것만 더함 · 실패하면 목록을 비운 채 까닭과 다시 받기(저절로 다시 묻지 않음) · 받을 것 없음은 보이고 다시 묻지 않음(2026-12-18)', async () => {
  const b = makeBook();
  const H = restat(baseItem('H', '회의 참석 요청', at('2026-12-16'), {
    to: [{ name: '', address: 'a@foo.com' }], expect: [exp('foo.com', 'done', ['a@foo.com'], { by: 'a@foo.com', doneAt: at('2026-12-17') })],
    replies: [reply('h1', { name: '김', address: 'a@foo.com' }, { key: 'foo.com', counted: true, receivedAt: at('2026-12-17') })], askAuto: { read: [] },
  }));
  const F = restat(baseItem('F', '실패 메일', at('2026-12-16'), { to: [{ name: '', address: 'c@bar.com' }], expect: [exp('bar.com', 'open', ['c@bar.com'])], askAuto: { read: [] } }));
  const N = restat(baseItem('N', '알림 메일', at('2026-12-16'), { to: [{ name: '', address: 'c@bar.com' }], expect: [exp('bar.com', 'open', ['c@bar.com'])], askAuto: { read: [] } }));
  b.items = [H, F, N, b.items[1]];
  const fs = autoSync(b);
  const asked = [];
  const judged = [];
  let broken = true;
  const { g, p, logs, card, count } = autoPanel(fs, {
    askMailAsks: async (input) => {
      const x = JSON.parse(input);
      asked.push(x);
      if (x.subject === '실패 메일') {
        if (broken) throw new Error('Claude CLI의 받을 것 제안을 읽지 못했습니다.');
        return { asks: [{ kind: 'file', label: '발표 자료' }] };
      }
      if (x.subject === '알림 메일') return { asks: [] };
      if (x.subject === '추가 안내') return { asks: [{ kind: 'content', label: '참석 여부' }, { kind: 'file', label: '사업자등록증 사본' }] };
      return { asks: [{ kind: 'content', label: '참석 여부' }] };
    },
    askMailReceipt: async (input) => {
      const x = JSON.parse(input);
      judged.push(x);
      return { checks: x.requests.map((r) => ({ slot: r.slot, state: 'received', source: 1 })) };
    },
  });
  await p.show();
  await until(() => judged.length === 1 && N.askAuto.state === 'none' && count('H') === '받을 것 1/1', '만들기 셋 → 회신 확인');
  assert.deepEqual(asked.map((x) => x.subject), ['회의 참석 요청', '실패 메일', '알림 메일'], '장부 차례로 하나씩, 회신 확인은 그 뒤');
  // 이미 와 있던 회신 — 목록이 생기자 그 회신으로 확인(mailReceipt)했다.
  assert.deepEqual(H.asks.list, [{ id: 'k1', kind: 'content', label: '참석 여부', check: '' }]);
  assert.deepEqual(judged[0].requests.map((r) => r.label), ['참석 여부']);
  assert.equal(judged[0].documents[0].text, '참석합니다.');
  // 실패 — 목록은 비우고(회신만 센다) 까닭을 남긴다.
  assert.equal(F.asks, undefined);
  assert.equal(F.askAuto.state, 'failed');
  assert.equal(F.askAuto.error, 'Claude CLI의 받을 것 제안을 읽지 못했습니다.');
  assert.equal(count('F'), '받을 것 못 만듦 — 회신만 셉니다');
  assert.ok(logs.some((l) => !l.ok && l.text === '받을 것 자동 작성 실패'));
  // 받을 것 없음 — 빈 목록 그대로, 그렇다고 보인다.
  assert.equal(N.asks, undefined);
  assert.equal(count('N'), '받을 것 없음');
  assert.equal(count('B'), undefined, '표시 없는 옛 항목');
  card('N').click();
  assert.match(g('mtAsksBody').textContent, /^Claude 가 보낸 메일에서 따로 받을 것을 찾지 못했습니다 — 회신만 셉니다\./);
  assert.ok(!g('mtAsks').querySelector('[data-act="ask-auto"]'), '받을 것 없음은 다시 받기가 없다');
  g('mtBack').click();
  card('F').click();
  assert.equal(g('mtAsksBody').textContent, 'Claude 가 받을 것 목록을 만들지 못했습니다(Claude CLI의 받을 것 제안을 읽지 못했습니다.) — 회신만 셉니다.');
  const retry = g('mtAsks').querySelector('[data-act="ask-auto"]');
  assert.equal(retry.textContent, 'Claude 제안 다시 받기');
  await wait(30);
  assert.equal(asked.filter((x) => x.subject === '실패 메일').length, 1, '저절로 다시 묻지 않는다');
  assert.equal(asked.filter((x) => x.subject === '알림 메일').length, 1, '받을 것 없음도 다시 묻지 않는다');
  broken = false;
  retry.click();
  await until(() => g('mtAsks').querySelector('.mt-asks-list'), '다시 받은 목록');
  assert.deepEqual(F.asks.list.map((a) => a.label), ['발표 자료']);
  assert.equal(F.askAuto.state, 'made');
  assert.equal(F.askAuto.error, undefined);
  assert.ok(!g('mtAsks').querySelector('[data-act="ask-auto"]'));
  g('mtBack').click();
  // 메일 더하기(sync.addMail 이 표시를 다시 세운다 — 읽은 메일에 없는 더한 메일) — 그 메일만 읽어 Claude 목록에 없는 이름만 더한다(있던 줄·id 는 그대로).
  H.followups = [{ id: 'hf', subject: '추가 안내', attachments: [{ id: 'x', name: '양식.docx', isInline: false }] }];
  H.askAuto = { ...H.askAuto };
  card('H').click();
  await until(() => H.asks.list.length === 2 && H.askAuto.read.includes('hf'), '더한 메일');
  assert.deepEqual(asked.at(-1), { subject: '추가 안내', body: 'hf 사업자등록증도 보내 주세요.', attachments: ['양식.docx'] }, '더한 메일만 — 인용한 원문은 뗀다');
  assert.deepEqual(H.asks.list.map((a) => [a.id, a.label]), [['k1', '참석 여부'], ['k3', '사업자등록증 사본']]);
  assert.deepEqual(H.askAuto.read, ['H', 'hf']);
  await until(() => !g('mtAsks').getAttribute('aria-busy')?.includes('true') && judged.length === 2, '바뀐 목록으로 회신 다시 확인');
  p.hide();
});

console.log('메일 더하기 · 고치기(2026-12-17)');
await ta('목록 카드(한 통짜리·자문 묶음)와 상세 머리에 메일 더하기·고치기가 보인다 — 상세 머리는 아이콘, 받을 곳 추가 단추는 "받을 곳 추가"', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const ci = (id, address) => restat(baseItem(id, '[서면 자문 요청] 선적 전 점검', at('2026-12-16'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], consult: { requestedAt: 1, assignments: [{ address, topics: ['가'] }], batch: 'b1' } }));
  const b = makeBook();
  b.items = [ci('P1', 'kim@a.ac.kr'), ci('P2', 'lee@b.ac.kr'), ...b.items];
  const fs = fakeSync(b);
  fs.addMail = async () => ({ attached: [] });
  fs.editExpect = async () => null;
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock });
  p.wire();
  await p.show();
  await p.state().bg;
  const refreshed = callsOf(fs, 'refresh').length;
  const batch = g('mtList').querySelector('.mt-batch').closest('.mt-row');
  assert.deepEqual([...batch.querySelectorAll('.mt-item-tools button')].map((x) => x.textContent), ['메일 더하기', '고치기', '완료', '지우기'], '묶음 카드: 완료·지우기 옆');
  const one = g('mtList').querySelector('.mt-item[data-id="A"]').closest('.mt-row');
  assert.deepEqual([...one.querySelectorAll('.mt-item-tools button')].map((x) => x.textContent), ['메일 더하기', '고치기', '지우기'], '한 통짜리 카드');
  one.querySelector('.mt-item[data-id="A"]').click();
  assert.deepEqual([...g('mtHeader').querySelectorAll('.mt-title-tools button')].map((x) => [x.dataset.act, x.getAttribute('aria-label'), !!x.querySelector('svg'), x.textContent.trim()]), [['add-mail', '메일 더하기', true, ''], ['edit', '고치기', true, '']]);
  assert.equal(g('mtExpectAdd').querySelector('button').textContent, '받을 곳 추가');
  p.hide();
  // 기능이 없는 sync(옛 것)면 단추를 두지 않는다.
  const { window: w2 } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const g2 = (id) => w2.document.getElementById(id);
  const p2 = createMailPanel({ root: g2('mail'), $: g2, escapeHtml, sync: fakeSync(makeBook()), logEvent: () => {}, flash: () => {}, now: () => clock });
  p2.wire();
  await p2.show();
  assert.equal(g2('mtList').querySelector('.mt-item-add, .mt-item-edit'), null);
  p2.hide();
});

await ta('메일 등록·메일 더하기를 누르면 초점이 곧바로 그 칸의 검색에 간다 — 목록을 읽는 동안에도 Esc 로 닫힌다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const fs = fakeSync(makeBook());
  fs.addMail = async () => assert.fail('더하지 않는다');
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock });
  p.wire();
  await p.show();
  await p.state().bg;
  const closed = () => g('mtReg').classList.contains('hidden');
  for (const open of [() => g('mtRegister'), () => g('mtList').querySelector('.mt-item-add[data-id="A"]')]) {
    const reading = gate();
    fs.listGate = reading.p;
    open().focus();
    open().click();
    assert.ok(!closed() && g('mtReg').getAttribute('aria-busy') === 'true', '읽는 중');
    assert.equal(d.activeElement, g('mtRegQ'));
    d.activeElement.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.ok(closed(), 'Esc 로 닫힌다');
    fs.listGate = null;
    reading.open();
    await wait(0);
    assert.ok(closed(), '늦게 온 목록이 칸을 다시 열지 않는다');
  }
  p.hide();
});

await ta('메일 더하기 — 등록 칸을 같은 자리에서 "메일 더하기 — 제목" 으로: 뒤에 보낸 메일만, 관련(받는 사람·[머리표])이 위로, 따로 등록된 메일은 옮긴다고, 고른 것을 sync.addMail 로 → 칸을 닫고 더한 메일이 상세에 · 새로고침', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const address = 'whdgns@cnu.ac.kr';
  const P1 = restat(baseItem('P1', '[서면 자문 요청] 선적 전 점검과 화재 예방 외 3건', '2026-12-16T11:52:00Z', {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], consult: { requestedAt: 1, assignments: [{ address, topics: ['가'] }], batch: 'b1' } }));
  // 캡처처럼 정정 안내를 따로 등록해 둔 것(일반 메일 항목).
  const FIX = restat(baseItem('fix', '[서면 자문 요청] 자문 일자 정정 안내', '2026-12-16T12:13:00Z', { to: [{ name: '', address }], expect: [exp('cnu.ac.kr', 'open', [address])] }));
  const b = makeBook();
  b.items = [P1, FIX];
  const fs = fakeSync(b);
  fs.sent = [
    { id: 'late', subject: '회의록 공유', to: [{ name: '', address: 'x@y.com' }], receivedAt: '2026-12-17T01:00:00Z' },
    { id: 'fix', subject: '[서면 자문 요청] 자문 일자 정정 안내', to: [{ name: '', address }], receivedAt: '2026-12-16T12:13:00Z' },
    { id: 'P1', subject: P1.subject, to: [{ name: '', address }], receivedAt: P1.sentAt },
    { id: 'old', subject: '[서면 자문 요청] 예전 것', to: [{ name: '', address }], receivedAt: '2026-12-01T00:00:00Z' },
  ];
  fs.addMail = async (itemIds, ids) => {
    fs.calls.push(['addMail', itemIds, ids]);
    const it = b.items.find((x) => x.id === itemIds[0]);
    it.followups = [{ id: 'fix', subject: FIX.subject, sentAt: FIX.sentAt, to: FIX.to, attachments: [], webLink: 'https://outlook.office365.com/owa/?ItemID=fix', addedAt: '2026-12-18T00:00:00Z' }];
    b.items = b.items.filter((x) => x.id !== 'fix');
    return { attached: [{ id: 'fix', subject: FIX.subject, itemIds }], moved: ['fix'], skipped: [], failed: [], notCounted: 0, errors: [], warnings: [] };
  };
  fs.detachMail = async (id, fid) => { fs.calls.push(['detachMail', id, fid]); const it = b.items.find((x) => x.id === id); delete it.followups; return it; };
  const logs = [];
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: (...a) => logs.push(a), flash: () => {}, now: () => clock, confirmMs: 80 });
  p.wire();
  await p.show();
  await p.state().bg;
  const refreshed = callsOf(fs, 'refresh').length;
  g('mtList').querySelector('.mt-item[data-id="P1"]').click();
  g('mtHeader').querySelector('[data-act="add-mail"]').click();
  await until(() => !g('mtReg').classList.contains('hidden') && g('mtReg').getAttribute('aria-busy') === 'false' && g('mtRegList').querySelector('input'), '더하기 칸');
  assert.ok(!g('mtDetail').classList.contains('hidden'), '상세에 머문 채');
  assert.match(g('mtRegTitle').textContent, /^메일 더하기 — \[서면 자문 요청\] 선적 전 점검/);
  assert.ok(!g('mtRegHint').classList.contains('hidden'));
  const rows = [...g('mtRegList').querySelectorAll('.mt-reg-row')];
  assert.deepEqual(rows.map((r) => r.querySelector('input').value), ['fix', 'late'], '원 메일 자신·그보다 앞선 메일은 빼고, 관련이 위로');
  assert.match(rows[0].textContent, /관련.*따로 등록됨 · 옮깁니다/);
  assert.equal(rows[0].querySelector('input').disabled, false);
  assert.equal(g('mtRegGo').textContent, '선택 더하기');
  const box = rows[0].querySelector('input');
  box.checked = true;
  box.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(g('mtRegGo').textContent, '선택 더하기 (1)');
  g('mtRegGo').click();
  await until(() => callsOf(fs, 'refresh').length === refreshed + 1 && !g('mtRefresh').disabled, '더한 뒤 새로고침');
  assert.deepEqual(callsOf(fs, 'addMail')[0].slice(1), [['P1'], ['fix']]);
  assert.ok(g('mtReg').classList.contains('hidden'), '모두 되면 칸을 닫는다');
  assert.match(g('mtMsg').textContent, /메일을 더했습니다: \[서면 자문 요청\] 자문 일자 정정 안내 · 따로 등록돼 있던 1건을 이 항목으로 옮겼습니다/);
  assert.ok(logs.some((l) => /메일 더하기: 더함 1 · 건너뜀 0 · 옮김 1/.test(l[2])));
  assert.ok(!logs.some((l) => JSON.stringify(l).includes(address)), '기록에 주소를 남기지 않는다');
  const fu = g('mtFollowups');
  assert.ok(!fu.classList.contains('hidden'));
  assert.match(fu.textContent, /더한 메일1.*자문 일자 정정 안내/);
  // 떼기 — 두 번 눌러 확인
  const detach = fu.querySelector('[data-act="detach"]');
  detach.click();
  assert.equal(callsOf(fs, 'detachMail').length, 0);
  assert.match(detach.textContent, /한 번 더/);
  detach.click();
  await until(() => callsOf(fs, 'detachMail').length === 1 && g('mtFollowups').classList.contains('hidden'), '뗌');
  assert.match(g('mtMsg').textContent, /이어진 회신은 이 항목에 남습니다/);
  p.hide();
});

await ta('메일 더하기 — 자문 묶음 카드에서 누르면 묶음의 위원별 메일 모두를 대상으로(받는 사람에 든 위원에게만 더한다), 건너뛴 것은 줄마다 까닭', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const ci = (id, address) => restat(baseItem(id, '[서면 자문 요청] 점검', at('2026-12-16'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], consult: { requestedAt: 1, assignments: [{ address, topics: ['가'] }], batch: 'b1' } }));
  const b = makeBook();
  b.items = [ci('P1', 'kim@a.ac.kr'), ci('P2', 'lee@b.ac.kr')];
  const fs = fakeSync(b);
  fs.sent = [{ id: 'f1', subject: '[서면 자문 요청] 독촉', to: [{ name: '', address: 'kim@a.ac.kr' }], receivedAt: at('2026-12-17') }, { id: 'f2', subject: '다른 일', to: [{ name: '', address: 'z@z.com' }], receivedAt: at('2026-12-17') }];
  fs.addMail = async (itemIds, ids) => { fs.calls.push(['addMail', itemIds, ids]); return { attached: [{ id: 'f1', subject: '[서면 자문 요청] 독촉', itemIds: ['P1'] }], skipped: [{ id: 'f2', why: '받는 사람에 이 자문의 위원이 없습니다 — 위원의 메일을 열어 더하세요' }], moved: [], failed: [], errors: [], warnings: [] }; };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock });
  p.wire();
  await p.show();
  await p.state().bg;
  const refreshed = callsOf(fs, 'refresh').length;
  g('mtList').querySelector('.mt-item-add[data-batch="b1"]').click();
  await until(() => g('mtReg').getAttribute('aria-busy') === 'false' && g('mtRegList').querySelectorAll('input').length === 2, '더하기 칸');
  assert.match(g('mtRegHint').textContent, /받는 사람에 든 위원의 메일에 더합니다/);
  for (const box of g('mtRegList').querySelectorAll('input')) { box.checked = true; box.dispatchEvent(new window.Event('change', { bubbles: true })); }
  g('mtRegGo').click();
  await until(() => !g('mtRefresh').disabled && callsOf(fs, 'refresh').length === refreshed + 1, '새로고침');
  assert.deepEqual(callsOf(fs, 'addMail')[0].slice(1), [['P1', 'P2'], ['f1', 'f2']]);
  assert.ok(!g('mtReg').classList.contains('hidden'), '건너뛴 것이 있으면 칸을 열어 둔다');
  assert.match(g('mtRegList').textContent, /방금 더함/);
  assert.match(g('mtRegList').textContent, /건너뜀 · 받는 사람에 이 자문의 위원이 없습니다/);
  // 까닭 뒤에 할 일까지 적힌 긴 글이다 — 칩은 본래 한 줄(nowrap)이지만 좁은 폭에서 잘리지 않게 여기서는 줄이 바뀐다.
  const style = window.document.createElement('style');
  style.textContent = readFileSync(new URL('../panel.css', import.meta.url), 'utf8');
  window.document.head.append(style);
  const why = [...g('mtRegList').querySelectorAll('.mt-chip')].find((x) => x.textContent.startsWith('건너뜀'));
  const look = window.getComputedStyle(why);
  assert.deepEqual([why.textContent, look.whiteSpace, look.overflowWrap], ['건너뜀 · 받는 사람에 이 자문의 위원이 없습니다 — 위원의 메일을 열어 더하세요', 'normal', 'anywhere']);
  assert.match(g('mtMsg').textContent, /위원 1명의 메일에/);
  p.hide();
});

await ta('고치기 — 목록 카드에서 누르면 상세와 고치기 칸: 받을 곳 주소를 한 번에(sync.editExpect — 바꾼 칸만), 이름만 바꾸면 이름만, 틀린 주소·겹친 주소는 막고, 저장 뒤 새로고침; 받을 것 고치기는 받을 것 칸을 다시 연다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const b = makeBook();
  const fs = fakeSync(b);
  fs.editExpect = async (id, key, patch) => {
    fs.calls.push(['editExpect', id, key, patch]);
    const it = b.items.find((x) => x.id === id);
    const e = it.expect.find((x) => x.key === key);
    for (const c of patch.changes || []) { e.addresses = e.addresses.map((a) => (a === c.from ? c.address : a)); e.fixedFrom = c.from; }
    if (patch.label !== undefined) e.label = patch.label;
    return restat(it);
  };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock });
  p.wire();
  await p.show();
  await p.state().bg;
  const refreshed = callsOf(fs, 'refresh').length;
  g('mtList').querySelector('.mt-item-edit[data-id="A"]').click();
  assert.ok(!g('mtDetail').classList.contains('hidden'), '상세가 열린다');
  assert.ok(!g('mtEdit').classList.contains('hidden'), '고치기 칸');
  const row = (key) => g('mtEdit').querySelector(`.mt-edit-row[data-key="${key}"]`);
  assert.equal(g('mtEdit').querySelectorAll('.mt-edit-row').length, 6);
  assert.equal(row('bar.com').querySelector('[data-f="addr"]').value, 'c@bar.com');
  assert.ok(g('mtEdit').querySelector('[data-act="edit-asks"]'), '일반 메일은 받을 것 고치기');
  // 겹친 주소는 막는다
  const addr = row('bar.com').querySelector('[data-f="addr"]');
  addr.value = 'a@foo.com';
  g('mtEdit').querySelector('[data-act="edit-save"]').click();
  assert.equal(addr.getAttribute('aria-invalid'), 'true');
  assert.match(g('mtEdit').querySelector('.mt-edit-msg').textContent, /이미 받을 곳에 있는 주소/);
  addr.value = '틀린 주소';
  g('mtEdit').querySelector('[data-act="edit-save"]').click();
  assert.match(g('mtEdit').querySelector('.mt-edit-msg').textContent, /메일 주소 꼴이 아닙니다/);
  assert.equal(callsOf(fs, 'editExpect').length, 0);
  // 맞는 주소 + 다른 줄의 이름
  addr.value = 'C@Bar2.com';
  row('qux.com').querySelector('[data-f="label"]').value = '큐엑스';
  g('mtEdit').querySelector('[data-act="edit-save"]').click();
  await until(() => callsOf(fs, 'refresh').length === refreshed + 1 && !g('mtRefresh').disabled, '고친 뒤 새로고침');
  assert.deepEqual(callsOf(fs, 'editExpect').map((c) => c.slice(1)), [['A', 'bar.com', { changes: [{ from: 'c@bar.com', address: 'c@bar2.com' }] }], ['A', 'qux.com', { label: '큐엑스', changes: [] }]]);
  assert.ok(g('mtEdit').classList.contains('hidden'), '저장하면 닫는다');
  assert.match(g('mtMsg').textContent, /받을 곳 2곳을 고쳤습니다/);
  const tr = g('mtConsultList').querySelector('tr[data-key="bar.com"]');
  assert.match(tr.textContent, /고침/);
  assert.match(tr.textContent, /고침 전 c@bar\.com/);
  // 받을 것 고치기 → 받을 것 칸을 다시 연다
  g('mtHeader').querySelector('[data-act="edit"]').click();
  g('mtEdit').querySelector('[data-act="edit-asks"]').click();
  assert.ok(g('mtEdit').classList.contains('hidden'));
  assert.ok(g('mtAsks').querySelector('[data-act="ask-save"], .mt-ask-row, [data-f="label"]'), '받을 것 고치는 칸');
  p.hide();
});

await ta('고치기에서 이름·주소를 바꾸다가 받을 것 고치기를 눌러도 적던 것이 남는다 — 두 칸을 오가도 서로의 적던 것을 지우지 않고, 저장하면 함께 들어간다', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const { normalizeAsks } = await import('../model.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const b = makeBook();
  const fs = fakeSync(b);
  fs.editExpect = async (id, key, patch) => { fs.calls.push(['editExpect', id, key, patch]); return b.items.find((x) => x.id === id); };
  fs.saveAsks = async (id, list) => { fs.calls.push(['saveAsks', id]); const it = b.items.find((x) => x.id === id); it.asks = normalizeAsks({ list, source: 'manual' }); return it; };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock });
  p.wire();
  await p.show();
  await p.state().bg;
  const open = () => !g('mtEdit').classList.contains('hidden');
  const name = () => g('mtEdit').querySelector('.mt-edit-row[data-key="bar.com"] [data-f="label"]');
  const more = () => g('mtEdit').querySelector('[data-f="new"]');
  const typed = () => [open(), name()?.value, more()?.value];
  const toAsks = () => g('mtEdit').querySelector('[data-act="edit-asks"]').click();
  const ask = () => g('mtAsks').querySelector('.mt-ask-row [data-f="label"]');
  g('mtList').querySelector('.mt-item-edit[data-id="A"]').click();
  name().value = '홍길동';
  more().value = 'new@example.com';
  toAsks();
  assert.ok(g('mtAsks').querySelector('[data-act="ask-save"]'), '받을 것 고치는 칸이 열린다');
  assert.deepEqual(typed(), [true, '홍길동', 'new@example.com'], '적던 이름·주소가 그대로');
  // 받을 것을 적다가 다시 눌러도 그쪽에 적던 것이 남는다.
  g('mtAsks').querySelector('[data-act="ask-add"]').click();
  ask().value = '사업자등록증';
  ask().dispatchEvent(new window.Event('input', { bubbles: true }));
  toAsks();
  assert.equal(ask()?.value, '사업자등록증');
  // 상세의 고치기로 돌아와도 칸을 새로 그리지 않는다.
  g('mtHeader').querySelector('[data-act="edit"]').click();
  assert.deepEqual(typed(), [true, '홍길동', 'new@example.com']);
  assert.ok(g('mtEdit').contains(d.activeElement), '초점은 고치기 칸으로');
  // 받을 것을 저장하면 고치기 칸의 받을 것 수도 맞는다.
  assert.match(g('mtEdit').querySelector('.mt-edit-asks').textContent, /^받을 것 없음/);
  g('mtAsks').querySelector('[data-act="ask-save"]').click();
  await until(() => callsOf(fs, 'saveAsks').length === 1 && !g('mtAsks').querySelector('[data-act="ask-save"]'), '받을 것 저장');
  assert.match(g('mtEdit').querySelector('.mt-edit-asks').textContent, /^받을 것 1개/);
  assert.deepEqual(typed(), [true, '홍길동', 'new@example.com']);
  const refreshed = callsOf(fs, 'refresh').length;
  g('mtEdit').querySelector('[data-act="edit-save"]').click();
  await until(() => callsOf(fs, 'refresh').length === refreshed + 1 && !g('mtRefresh').disabled, '고친 뒤 새로고침');
  assert.deepEqual(callsOf(fs, 'editExpect').map((c) => c.slice(1)), [['A', 'bar.com', { label: '홍길동', changes: [] }]]);
  assert.deepEqual(callsOf(fs, 'addExpect').map((c) => c.slice(1)), [['A', 'new@example.com']]);
  assert.ok(!open(), '저장하면 닫는다');
  // 적은 것이 없으면 다시 누를 때 지금 장부대로 새로 그린다.
  g('mtHeader').querySelector('[data-act="edit"]').click();
  assert.deepEqual([open(), more().value], [true, '']);
  b.items.find((x) => x.id === 'A').expect.find((e) => e.key === 'bar.com').label = '바뀐 이름';
  g('mtHeader').querySelector('[data-act="edit"]').click();
  assert.equal(name().value, '바뀐 이름');
  p.hide();
});

await ta('고치기 — 자문 묶음 카드에서는 위원마다 한 줄, 받을 서류는 자문에서 고친다고 안내(메일 탭에서 고치지 않는다)', async () => {
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const g = (id) => window.document.getElementById(id);
  const ci = (id, address) => restat(baseItem(id, '[서면 자문 요청] 점검', at('2026-12-16'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], consult: { requestedAt: 1, assignments: [{ address, topics: ['가'] }], batch: 'b1' } }));
  const b = makeBook();
  b.items = [ci('P1', 'kim@a.ac.kr'), ci('P2', 'lee@b.ac.kr')];
  const fs = fakeSync(b);
  fs.editExpect = async (id, key, patch) => { fs.calls.push(['editExpect', id, key, patch]); return b.items.find((x) => x.id === id); };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, consultBundle: { expert: async (a) => (a === 'kim@a.ac.kr' ? { name: '김위원', org: '가대' } : null) } });
  p.wire();
  await p.show();
  await p.state().bg;
  const refreshed = callsOf(fs, 'refresh').length;
  await wait(20);
  g('mtList').querySelector('.mt-item-edit[data-batch="b1"]').click();
  assert.ok(!g('mtListBox').classList.contains('hidden'), '목록에 머문다');
  const rows = [...g('mtEdit').querySelectorAll('.mt-edit-row')];
  assert.deepEqual(rows.map((r) => [r.dataset.item, r.querySelector('[data-f="label"]').value]), [['P1', '김위원(가대)'], ['P2', 'lee@b.ac.kr']]);
  assert.match(g('mtEdit').textContent, /받을 서류는 자문\(공문 탭의 자문 카드\)에서 고칩니다/);
  assert.equal(g('mtEdit').querySelector('[data-act="edit-asks"]'), null);
  rows[1].querySelector('[data-f="addr"]').value = 'lee@b2.ac.kr';
  g('mtEdit').querySelector('[data-act="edit-save"]').click();
  await until(() => callsOf(fs, 'editExpect').length === 1 && !g('mtRefresh').disabled, '저장');
  assert.deepEqual(callsOf(fs, 'editExpect')[0].slice(1), ['P2', 'addr:lee@b.ac.kr', { changes: [{ from: 'lee@b.ac.kr', address: 'lee@b2.ac.kr' }] }], '바꾸지 않은 이름(찾은 성명)은 보내지 않는다');
  p.hide();
});

console.log('받은 회신 접고 펴기 · 내가 뒤에 보낸 회신(2026-12-18)');
await ta('받은 회신 — 회신마다 접고 편다: 처음엔 확인 필요·방금 온 것만 펴고, 접힌 줄에도 수락·거부·Outlook에서 열기가 그 줄에서 눌린다; 사람이 정한 접힘은 메일을 오가도 기억', async () => {
  // 2026-12-18 사용자 지정: "받은 메일도 접었다 폈다 하면 좋을거 같아" · "추가로 내가 추가로 회신한 내용이 있는지 확인할 수 있게 해줘"
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const opened = [];
  const link = (id) => `https://outlook.office365.com/owa/?ItemID=${id}`;
  const BAIK = { name: '백준식(Baik, Joonshik)/책임매니저/디지털제어설계부/현대글로벌서비스', address: 'baik@hd.example' };
  const M = restat(baseItem('M', '[서면 자문 요청] 선적 전 점검', at('2026-10-10'), {
    webLink: link('M'), to: [{ name: '', address: BAIK.address }, { name: '', address: 'kim@a.org' }],
    expect: [exp(`addr:${BAIK.address}`, 'done', [BAIK.address], { by: BAIK.address, doneAt: at('2026-10-11') }), exp('addr:kim@a.org', 'open', ['kim@a.org'])],
    replies: [
      // b1 은 수락한 지난 회신(접힘), b2 는 방금 온 확인 필요(폄), k1 은 거부한 지난 회신(접힘).
      reply('b1', BAIK, { key: `addr:${BAIK.address}`, receivedAt: at('2026-10-11'), counted: true, review: 'accepted', webLink: link('b1'), subject: 'RE: [서면 자문 요청] 선적 전 점검', attachments: [{ ...att('ba', '자문 서류_백준식.pdf'), stored: true, missing: false }] }),
      reply('b2', BAIK, { key: `addr:${BAIK.address}`, receivedAt: at('2026-10-14'), webLink: link('b2'), subject: 'RE: [서면 자문 요청] 선적 전 점검 — 나머지 서류' }),
      reply('k1', { name: '김', address: 'kim@a.org' }, { key: 'addr:kim@a.org', receivedAt: at('2026-10-12'), review: 'rejected', webLink: link('k1') }),
      // o1 은 지난 회신이지만 아직 확인 필요 — 펼쳐 둔다(수락해도 누른 자리에서 접히지 않는다).
      reply('o1', { name: '김', address: 'kim@a.org' }, { key: 'addr:kim@a.org', receivedAt: '2026-10-12T00:00:00Z', webLink: link('o1') }),
    ],
    // 내가 뒤에 보낸 회신 — 백준식에게 둘(같은 대화의 답장·서류 독촉). 세지 않는다.
    sentReplies: [
      { id: 'm2', subject: 'RE: [서면 자문 요청] 선적 전 점검', sentAt: '2026-10-11T03:00:00Z', webLink: link('m2'), to: [BAIK], cc: [], conversationId: 'c-M', hasAttachments: false, bodyStored: true },
      { id: 'm1', subject: 'RE: [서면 자문 요청] 서류 더 부탁드립니다', sentAt: '2026-10-13T01:00:00Z', webLink: link('m1'), to: [BAIK], cc: [], conversationId: 'c-M', hasAttachments: true, bodyStored: true },
    ],
  }));
  const N = restat(baseItem('N', '다른 메일', at('2026-10-09'), { to: [{ name: '', address: 'x@x.org' }], expect: [exp('x.org', 'open', ['x@x.org'])] }));
  const b = makeBook();
  b.items = [M, N];
  b.settings.autoRefreshMin = 0;
  const fs = fakeSync(b);
  fs.bodies = async (id) => { fs.calls.push(['bodies', id]); return id === 'M' ? [{ itemId: 'M', messageId: 'm1', contentType: 'text', content: '나머지 서류도 보내 주세요', savedAt: 1 }] : []; };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: fs, logEvent: () => {}, flash: () => {}, now: () => clock, openTab: (url) => { opened.push(url); } });
  p.wire();
  await p.show();
  g('mtList').querySelector('.mt-item[data-id="M"] .mt-item-open').click();
  const card = (rid) => g('mtReplies').querySelector(`[data-reply="${rid}"]`);
  const shown = (node) => !!node && !node.hidden && !node.closest('[hidden]') && !node.classList.contains('hidden');
  const folded = (rid) => card(rid).classList.contains('folded');
  const foldBtn = (rid) => card(rid).querySelector('button.mt-reply-fold');

  // 받은 회신과 내가 보낸 회신을 한 목록에 시간 차례로(늦은 것이 위).
  assert.deepEqual([...g('mtReplies').querySelectorAll('[data-reply]')].map((c) => c.dataset.reply), ['b2', 'm1', 'k1', 'o1', 'b1', 'm2']);
  assert.deepEqual(['b2', 'm1', 'k1', 'o1', 'b1', 'm2'].map(folded), [true, true, true, true, true, true], '처음엔 모두 접는다 — 확인 필요·방금 온 것도(2026-12-19 사용자 지정: "받은 회신은 기본적으로 접어줘")');
  assert.deepEqual([g('mtReplyTitle').textContent, g('mtReplyCount').textContent, g('mtMineCount').textContent, g('mtMineCount').classList.contains('hidden')], ['회신', '4', '보낸 2', false], '보낸 회신이 끼면 칸 이름은 회신, 수는 따로');

  // 접힌 줄 — 짧은 이름 · 받은 때 · 칩 · 첨부 n, 수락·거부·Outlook에서 열기는 그 줄에 보인다. 받는 사람 줄·제목·본문 보기·첨부 목록은 숨는다.
  const b1 = card('b1');
  assert.equal(b1.querySelector('.mt-from-short').textContent, '백준식');
  assert.ok(b1.querySelector('.mt-from-short .mt-dir-icon.in svg'), '받은 아이콘');
  assert.deepEqual([...b1.querySelectorAll('.mt-reply-top .mt-chip')].map((c) => c.textContent), ['회신', '수락']);
  assert.equal(b1.querySelector('.mt-att-n').textContent, '첨부 1');
  assert.ok(shown(b1.querySelector('[data-act="review"][data-state="rejected"]')) && shown(b1.querySelector('[data-act="web"]')), '접혀도 거부·Outlook에서 열기는 보인다');
  assert.ok(shown(card('k1').querySelector('[data-act="review"][data-state="accepted"]')), '거부한 회신은 접혀도 수락이 보인다');
  assert.deepEqual(['.mt-reply-subj', '[data-act="body"]', '.mt-atts'].map((sel) => shown(b1.querySelector(sel))), [false, false, false]);
  assert.deepEqual([foldBtn('b1').getAttribute('aria-expanded'), foldBtn('b1').getAttribute('aria-label')], ['false', '백준식의 회신 펼치기']);
  b1.querySelector('[data-act="web"]').click();
  assert.deepEqual(opened, [link('b1')], '접힌 줄에서 Outlook 으로 연다(펼치지 않는다)');
  assert.ok(folded('b1'));

  // 접기 단추로 편다 — 지금의 모양(받는 사람 줄·제목·본문 보기·첨부).
  foldBtn('b1').click();
  assert.ok(!folded('b1'));
  assert.deepEqual(['.mt-reply-subj', '[data-act="body"]', '.mt-atts', '[data-act="web"]'].map((sel) => shown(card('b1').querySelector(sel))), [true, true, true, true]);
  assert.equal(card('b1').querySelector('.mt-from-short'), null);
  assert.deepEqual([foldBtn('b1').getAttribute('aria-expanded'), foldBtn('b1').getAttribute('aria-label')], ['true', '백준식의 회신 접기']);
  assert.equal(d.activeElement, foldBtn('b1'), '초점은 접기 단추에 남는다');
  foldBtn('b2').click();
  assert.ok(!folded('b2'));
  foldBtn('b2').click();
  assert.ok(folded('b2'), '펼친 것도 접는다');
  // 접힌 카드는 머리 줄 어디를 눌러도 펴진다.
  card('k1').querySelector('.mt-reply-top .mt-chip').click();
  assert.ok(!folded('k1'));

  // 내가 보낸 회신 — 보낸 아이콘·'보낸 회신' 칩, Outlook에서 열기는 접혀도 보이고, 수락·거부는 없다(세지 않는다). 펴면 본문 보기.
  const m1 = card('m1');
  assert.ok(m1.classList.contains('mine'));
  assert.ok(m1.querySelector('.mt-from-short .mt-dir-icon svg') && !m1.querySelector('.mt-from-short .mt-dir-icon.in'), '보낸 아이콘');
  assert.match(m1.querySelector('.mt-from-short').textContent, /→ 백준식$/);
  assert.deepEqual([...m1.querySelectorAll('.mt-chip')].map((c) => c.textContent), ['보낸 회신']);
  assert.equal(m1.querySelector('.mt-att-n').textContent, '첨부 있음');
  assert.equal(m1.querySelector('[data-act="review"]'), null);
  assert.ok(shown(m1.querySelector('[data-act="web"]')));
  m1.querySelector('[data-act="web"]').click();
  assert.equal(opened.at(-1), link('m1'));
  foldBtn('m1').click();
  assert.equal(card('m1').querySelector('.mt-reply-subj').textContent, 'RE: [서면 자문 요청] 서류 더 부탁드립니다');
  assert.equal(card('m1').querySelector('.mt-reply-meta').textContent, `→ ${BAIK.address}`);
  card('m1').querySelector('[data-act="body"]').click();
  await until(() => card('m1').querySelector('.mt-body').textContent === '나머지 서류도 보내 주세요', '보낸 회신 본문');

  // 받을 곳 줄 — 내 회신 n통 · 마지막 날. 상태 칸·진행률은 그대로(세지 않는다).
  const row = (key) => [...g('mtConsultList').querySelectorAll('tr[data-key]')].find((r) => r.dataset.key === key);
  assert.equal(row(`addr:${BAIK.address}`).querySelector('.mt-mine-n').textContent, '내 회신 2통 · 2026-10-13');
  assert.match(row(`addr:${BAIK.address}`).querySelector('.mt-mine-n').title, /세지 않고[\s\S]*마지막: 2026-10-13 \d\d:\d\d · RE: \[서면 자문 요청\] 서류 더 부탁드립니다$/);
  assert.equal(row('addr:kim@a.org').querySelector('.mt-mine-n'), null, '보낸 것이 없는 곳에는 없다');
  // 두 곳 다 정하지 않은 회신(b2 · o1 — 판정을 꽂지 않은 패널에서 세지 않은 것)이 있어 확인 필요로 선다(2026-12-18 회신 판정). 보낸 회신은 이 칸을 바꾸지 않는다.
  assert.deepEqual([row(`addr:${BAIK.address}`).querySelector('.mt-expect-state').textContent, row('addr:kim@a.org').querySelector('.mt-expect-state').textContent], ['확인 필요', '확인 필요']);
  assert.equal(g('mtStatus').textContent, '1/2 · 진행 중');

  // 다른 메일을 다녀와도 사람이 정한 접힘은 그대로(패널이 살아 있는 동안).
  g('mtBack').click();
  g('mtList').querySelector('.mt-item[data-id="N"] .mt-item-open').click();
  assert.deepEqual([g('mtReplyTitle').textContent, g('mtMineCount').classList.contains('hidden')], ['받은 회신', true], '보낸 회신이 없으면 받은 회신 그대로');
  g('mtBack').click();
  g('mtList').querySelector('.mt-item[data-id="M"] .mt-item-open').click();
  assert.deepEqual(['b2', 'm1', 'k1', 'o1', 'b1', 'm2'].map(folded), [true, false, false, true, false, true]);

  // 접힌 줄의 거부도 그 줄에서 바로 sync.review 로 간다.
  foldBtn('b1').click();
  card('b1').querySelector('[data-act="review"][data-state="rejected"]').click();
  await until(() => callsOf(fs, 'review').length === 1, '거부');
  assert.deepEqual(callsOf(fs, 'review')[0].slice(1), ['M', 'b1', 'rejected']);
  assert.ok(folded('b1'), '접힌 줄에서 거부해도 접힌 채');
  // 사람이 편 회신은 수락해도 누른 자리에서 접히지 않는다(처음 모양 규칙은 손대지 않은 카드에만).
  foldBtn('o1').click();
  card('o1').querySelector('[data-act="review"][data-state="accepted"]').click();
  await until(() => callsOf(fs, 'review').length === 2 && card('o1')?.classList.contains('accepted'), '수락');
  assert.ok(!folded('o1'), '수락한 카드는 펼친 채');
  p.hide();
});

console.log('인증 허용+수신(2026-12-19)');
await ta('인증 글자 — 알림 본문이 금고에 있으면 메일 보안의 [인증 허용+수신]을 새 탭으로 열고 잠시 뒤 새로고침, 링크가 없거나 만료면 까닭과 Outlook 알림, 배달 실패는 그대로', async () => {
  // 2026-12-19 사용자 지정: "이거 수신대기 인 경우 인증누르면 인증+수신이 되도록 해줘" · "사이드 패널에서는 가능하지?"
  const { window } = new JSDOM('<!doctype html><body><section id="mail" class="mail hidden"></section></body>', { url: 'https://example.org/' });
  const { createMailPanel } = await import('../panel.js');
  const d = window.document;
  const g = (id) => d.getElementById(id);
  const opened = [];
  const logs = [];
  const link = (id) => `https://outlook.office365.com/owa/?ItemID=${id}`;
  const ACCEPT = 'http://block.krs.co.kr/mail/set_opt.php?ea=A1&id=X1';
  // 알림 본문 — 같은 날 실제 알림의 꼴(링크 값은 가짜). accept 가 false 면 [인증 허용+수신] 단추가 없는 본문.
  const notice = (expires, accept = true) => '<html><body><div>인증이 필요한 메일입니다.</div>'
    + `<div>인증 만료 시간 : ${expires}</div><a href="http://block.krs.co.kr:80/mail/set_opt.php?ea=R1&amp;id=X1">[수신]</a> `
    + (accept ? '<a href="http://block.krs.co.kr:80/mail/set_opt.php?ea=A1&amp;id=X1">[인증 허용+수신]</a>' : '') + '</body></html>';
  const held = (id, address, key, extra = {}) => reply(id, { name: '', address }, { key, via: 'block', receivedAt: at('2026-10-14'), subject: '자문의견서 송부', webLink: link(id), bodyStored: true, ...extra });
  const consultItem = (id, address, replies) => restat(baseItem(id, '자문 ' + id, at('2026-10-13'), {
    to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], consult: { requestedAt: 1, assignments: [{ address, topics: ['문서 A'] }] }, replies,
  }));
  const plainItem = (id, address, replies) => restat(baseItem(id, '견적 ' + id, at('2026-10-13'), { to: [{ name: '', address }], expect: [exp(`addr:${address}`, 'open', [address])], replies }));
  const b = makeBook();
  b.settings.autoRefreshMin = 0;
  b.items = [
    consultItem('C1', 'choi@a.org', [held('h1', 'choi@a.org', 'addr:choi@a.org')]),
    plainItem('G1', 'park@b.org', [held('h2', 'park@b.org', 'addr:park@b.org')]),
    plainItem('G2', 'lee@c.org', [held('h3', 'lee@c.org', 'addr:lee@c.org')]),
    consultItem('N1', 'han@d.org', [held('h4', 'postmaster@mx.d.org', 'addr:han@d.org', { kind: 'ndr', subject: 'Delivery failure' })]),
  ];
  const vault = {
    C1: [{ itemId: 'C1', messageId: 'h1', contentType: 'html', content: notice('2027-01-06 22:58') }],
    G1: [{ itemId: 'G1', messageId: 'h2', contentType: 'html', content: notice('2027-01-06 22:58', false) }],
    G2: [{ itemId: 'G2', messageId: 'h3', contentType: 'html', content: notice('2026-10-01 10:00') }],
  };
  const s = fakeSync(b);
  s.bodies = async (id) => { s.calls.push(['bodies', id]); return vault[id] || []; };
  const p = createMailPanel({ root: g('mail'), $: g, escapeHtml, sync: s, logEvent: (k, ok, text) => logs.push(text), flash: () => {}, now: () => clock, heldRefreshMs: 20, openTab: (url) => { opened.push(url); } });
  p.wire();
  await p.show();
  const card = (id) => g('mtList').querySelector(`.mt-item[data-id="${id}"]`);
  const refreshes = () => s.calls.filter((c) => c[0] === 'refresh').length;
  const msg = () => g('mtMsg').textContent;

  // 목록 — 자문 위원 줄의 인증 글자가 인증 허용+수신 단추(글자는 그대로)
  const badge = card('C1').querySelector('.mt-person-state button.mt-state-open');
  assert.deepEqual([badge.textContent, badge.dataset.act, badge.dataset.reply, badge.dataset.url], ['인증', 'accept', 'h1', link('h1')]);
  assert.equal(badge.getAttribute('aria-label'), '인증 — 메일 보안 인증 허용+수신');
  assert.match(badge.title, /^누르면 메일 보안에 \[인증 허용\+수신\]을 보냅니다 — .*\n\d{4}-\d\d-\d\d \d\d:\d\d · 자문의견서 송부 — 메일 보안\(block@krs\.co\.kr\)/);
  badge.click();
  await until(() => opened.length === 1, '인증 허용+수신 링크');
  assert.deepEqual(opened, [ACCEPT], '알림 메일의 [인증 허용+수신]과 같은 링크 — [수신]이 아니다');
  assert.deepEqual(s.calls.filter((c) => c[0] === 'bodies'), [['bodies', 'C1']], '금고의 알림 본문에서 찾는다');
  assert.ok(g('mtDetail').classList.contains('hidden'), '카드는 열지 않는다');
  assert.match(msg(), /^메일 보안에 인증 허용\+수신을 보냈습니다 — /);
  assert.ok(!g('mtMsg').classList.contains('error'));
  assert.deepEqual(logs.filter((x) => /인증 허용/.test(x)), ['메일 보안 인증 허용+수신: 자문 C1'], '활동 로그에는 제목만(주소는 남기지 않는다)');
  assert.equal(refreshes(), 0, '바로 새로고침하지 않는다 — 메일 보안이 메일을 보낼 틈');
  await until(() => refreshes() === 1 && /\(인증 허용\+수신 뒤\)$/.test(msg()), '잠시 뒤 새로고침');
  assert.deepEqual(s.calls.find((c) => c[0] === 'refresh'), ['refresh', { force: false }]);

  // 상세 — 상태 칸의 인증 배지와 받은 회신의 알림 줄 단추도 같은 일
  card('C1').click();
  const cell = () => g('mtConsultList').querySelector('tr.mt-exp .mt-state-cell');
  const cb = cell().querySelector('button.mt-state-open');
  assert.deepEqual([cb.dataset.act, cb.dataset.reply, cb.textContent, cb.getAttribute('aria-label')], ['accept', 'h1', '인증 · 기다림', '인증 · 기다림 — 메일 보안 인증 허용+수신']);
  assert.match(cell().title, /^누르면 메일 보안에 \[인증 허용\+수신\]을 보냅니다/);
  const note = () => g('mtReplies').querySelector('.mt-held');
  assert.equal(note().querySelector('.mt-held-hint').textContent, '인증 허용+수신을 누르면 원 메일이 받은 회신으로 들어옵니다');
  assert.deepEqual([...note().querySelectorAll('button')].map((x) => [x.dataset.act, x.textContent.trim()]), [['accept', '인증 허용+수신'], ['web', 'Outlook에서 열기']]);
  cb.click();
  await until(() => opened.length === 2, '상세 배지');
  note().querySelector('[data-act="accept"]').click();
  await until(() => opened.length === 3, '알림 줄 단추');
  assert.deepEqual(opened.slice(1), [ACCEPT, ACCEPT], '상세 배지·알림 줄 단추도 같은 링크');
  await until(() => refreshes() === 2 && /\(인증 허용\+수신 뒤\)$/.test(msg()), '거듭 눌러도 새로고침은 마지막 누름 뒤 한 번');
  g('mtBack').click();

  // 본문에 [인증 허용+수신]이 없거나 인증 만료 시간이 지났으면 — 까닭을 알리고 전처럼 Outlook 에서 알림 메일
  card('G1').querySelector('.mt-key-state button.mt-state-open').click();
  await until(() => opened.length === 4, '링크 없음');
  assert.equal(opened.at(-1), link('h2'));
  assert.equal(msg(), '알림 본문에서 [인증 허용+수신] 링크를 찾지 못했습니다 — Outlook에서 알림 메일을 엽니다');
  assert.ok(g('mtMsg').classList.contains('error'));
  card('G2').querySelector('.mt-key-state button.mt-state-open').click();
  await until(() => opened.length === 5, '만료');
  assert.equal(opened.at(-1), link('h3'));
  assert.match(msg(), /^인증 만료 시간\([\d-]+ \d\d:\d\d\)이 지났습니다 — Outlook에서 알림 메일을 엽니다$/);
  await wait(40);
  assert.equal(refreshes(), 2, '열지 못했으면 새로고침을 걸지 않는다');

  // 배달 실패 통지는 받아도 회신이 아니다 — 본문이 있어도 Outlook 에서 통지 메일
  const ndr = card('N1').querySelector('.mt-person-state button.mt-state-open');
  assert.deepEqual([ndr.textContent, ndr.dataset.act, ndr.dataset.url], ['배달 실패', 'web', link('h4')]);
  p.hide();
});

console.log(`\n${pass} passed`);
