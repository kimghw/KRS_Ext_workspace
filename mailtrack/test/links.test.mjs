// 회신 본문의 하이퍼링크(mailtrack/links.js + sync.js scanLinks · fetchLinks · putLinkFile + 화면) — 2026-12-18 사용자 지정:
// "하이퍼링크가 있으면 이름에 그런 내용이라면 다운로드 받아서 수신으로 처리 하도록 해줘".
// 본문 링크 뽑기(가짜 HTML — 인용한 원문·서명·SNS·수신 거부·내부 주소 빼기), 이름이 닿는 링크만 고르기, 내려받기(가짜 서버 — 이 PC 의 빈 포트에 띄운 http 서버를
// 가짜 주소 https://files.example.com 에 잇는다), 내려받은 파일이 자문 서류 수신이 되고 합본에 들어가는 것, 받지 못하면 수신이 아니고 까닭·링크 열기가 보이는 것.
// 주소는 모두 가짜(example.*)다.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { JSDOM } from 'jsdom';
import { buildZip } from '../../src/zip.js';
import {
  bodyLinks, pickLinks, linkWants, linkUrl, urlFileName, dispositionName, fetchLink, linkId, linkNameTest, linkFailLine, linkFailsOf, zipNames, LINK_RULES,
} from '../links.js';
import { createSync } from '../sync.js';
import { createBook } from '../store/book.js';
import { createVault, memoryBackend } from '../store/vault.js';
import { normalizeBook } from '../model.js';
import { consultPeople, checkConsult } from '../consult.js';
import { sortFiles } from '../consultbundle.js';
import { askPeople } from '../asks.js';
import { createMailPanel } from '../panel.js';
import { siteAccess } from '../index.js';
import { opinionDocx } from './fixtures/opinion.mjs';

const ME = 'me@krs.co.kr';
const HONG = 'hong@uni.example.ac.kr';
const FILES = 'https://files.example.com';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const until = async (ok, what = '') => {
  for (let i = 0; i < 300 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(ok(), what);
};

// ── 가짜 서버 ───────────────────────────────────────────────────────────
const OPINION = opinionDocx(1, { title: '소화 설비' });
const ID_PDF = new TextEncoder().encode('%PDF-1.4 주민등록증 사본');
const BIG_ZIP = buildZip([{ name: '서류/통장 사본.jpg', data: '통장' }, { name: '__MACOSX/._x', data: 'x' }]);
const served = { hits: [], resume: false, outside: [] };
const server = http.createServer((req, res) => {
  served.hits.push(req.url);
  const send = (status, headers, body) => { res.writeHead(status, headers); res.end(body); };
  if (served.cookies === undefined) served.cookies = req.headers.cookie || '';
  switch (req.url.split('?')[0]) {
    case '/f/opinion': return send(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent('자문의견서_홍길동.docx')}` }, OPINION);
    case '/f/id': return send(200, { 'content-type': 'application/pdf' }, ID_PDF);
    case '/f/raw-name': return send(200, { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${Buffer.from('통장 사본.pdf').toString('latin1')}"` }, ID_PDF);
    case '/f/noext': return send(200, { 'content-type': 'application/octet-stream' }, ID_PDF);
    case '/share/resume': return served.resume
      ? send(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="resume.pdf"' }, ID_PDF)
      : send(200, { 'content-type': 'text/html; charset=utf-8' }, '<!doctype html><html><body>로그인하세요</body></html>');
    case '/sniff': return send(200, { 'content-type': 'application/octet-stream' }, '<html><head></head><body>x</body></html>');
    // 다른 주소로 넘겨 주는 링크 — 따라가지 않는다(/f/target 에는 요청이 가지 않아야 한다).
    case '/redir': return send(302, { location: `${base}/f/target` }, '');
    case '/f/target': return send(200, { 'content-type': 'application/pdf' }, ID_PDF);
    // 이름 없는 대용량 첨부 — 저절로 받지 않고, 사람이 '받기'를 누르면 ZIP 을 준다.
    case '/bigfile/download': return send(200, { 'content-type': 'application/zip', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent('대용량 첨부.zip')}` }, BIG_ZIP);
    case '/forbid': return send(403, {}, 'no');
    case '/gone': return send(404, {}, 'no');
    case '/big': return send(200, { 'content-type': 'application/pdf', 'content-length': '5000' }, Buffer.alloc(5000));
    case '/stream': {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      res.write(Buffer.alloc(800));
      res.end(Buffer.alloc(800));
      return undefined;
    }
    default: return send(404, {}, 'no');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
after(() => server.close());
const base = `http://127.0.0.1:${server.address().port}`;
const inits = [];
/**
 * 가짜 주소(https://files.example.com …) → 가짜 서버. 진짜 fetch 의 응답을 다시 싸서(url 없이) 돌려준다 — 받는 쪽은 바깥 주소만 본다.
 * 가짜 주소 밖으로 가려는 요청은 내보내지 않고 적어 둔다(served.outside — 받지 않을 링크에 요청이 나가지 않는지).
 */
const fakeFetch = async (url, init = {}) => {
  inits.push(init);
  if (!String(url).startsWith(FILES)) { served.outside.push(String(url)); throw new TypeError('Failed to fetch'); }
  const r = await fetch(String(url).replace(FILES, base), { ...init, credentials: undefined, referrerPolicy: undefined, cache: undefined });
  return new Response(r.body, { status: r.status, headers: r.headers });
};

// ── 뽑기 · 고르기 ────────────────────────────────────────────────────────
const REPLY_HTML = `<html><head><style>a{}</style></head><body>
<p>안녕하세요. 서류는 대용량이라 링크로 보냅니다.</p>
<p><a href="${FILES}/f/opinion?x=1&amp;y=2">자문의견서_홍길동.docx</a><br>
<a href="https://nam12.safelinks.protection.outlook.com/?url=${encodeURIComponent(`${FILES}/f/id`)}&amp;data=abc">신분증 사본_홍길동.pdf</a><br>
<a href="${FILES}/share/resume">이력서_홍길동.pdf</a><br>
<a href="${FILES}/redir">통장 사본.pdf</a><br>
<a href="${FILES}/bigfile/download?fid=abc">대용량 첨부 파일 1개</a></p>
<p>--<br>홍길동 · <a href="https://lab.uni.example.ac.kr/people/hong">설비안전 연구실 · 자문위원 프로필</a> · <a href="https://www.uni.example.ac.kr/">학교 홈페이지</a> · <a href="https://facebook.com/hong">페이스북</a>
 · <a href="mailto:${HONG}">메일</a> · <a href="http://192.168.0.10/x/동의서.pdf">사내 동의서.pdf</a> · <a href="https://news.example.com/unsubscribe?u=1">수신 거부</a>
 · <a href="https://www.uni.example.ac.kr/brochure.pdf">학교 소개서.pdf</a></p>
<div id="divRplyFwdMsg"><b>From:</b> 나 &lt;${ME}&gt;<br>
<p>양식은 <a href="${FILES}/f/template">자문의견서 양식.docx</a> 에서 받으세요. 개인정보 동의서도 보내 주세요.</p></div>
</body></html>`;

test('bodyLinks — 그 사람이 쓴 부분의 링크만(인용한 원문 빼고), &amp; 를 풀고 안전 링크는 원래 주소로, http(s) 바깥 주소만', () => {
  const got = bodyLinks(REPLY_HTML, 'html');
  const urls = got.map((l) => l.url);
  assert.deepEqual(got.slice(0, 3), [
    { url: `${FILES}/f/opinion?x=1&y=2`, text: '자문의견서_홍길동.docx' },
    { url: `${FILES}/f/id`, text: '신분증 사본_홍길동.pdf' },
    { url: `${FILES}/share/resume`, text: '이력서_홍길동.pdf' },
  ]);
  assert.ok(!urls.includes(`${FILES}/f/template`), '인용한 원문(내가 보낸 메일)의 링크는 아니다');
  assert.ok(!urls.some((u) => u.startsWith('mailto:') || u.includes('192.168.')), 'mailto·내부 주소는 아니다');
  // 글 본문 — 맨 주소, 인용 머리(-----Original Message-----) 아래는 뗀다.
  const text = `자료 링크: ${FILES}/f/id.\n감사합니다.\n-----Original Message-----\n${FILES}/f/template`;
  assert.deepEqual(bodyLinks(text, 'text'), [{ url: `${FILES}/f/id`, text: '' }]);
  assert.deepEqual(bodyLinks('', 'html'), []);
  assert.equal(linkUrl('javascript:alert(1)'), '');
  assert.equal(linkUrl('http://localhost:5001/mcp'), '');
  assert.equal(linkUrl('https://user:pw@files.example.com/a'), '');
  assert.equal(linkUrl('https://[::1]/a'), '');
  assert.equal(linkUrl(`${FILES}/a#frag`), `${FILES}/a`);
});

const consultItem = (extra = {}) => normalizeBook({ me: ME, items: [{
  id: 'sent', subject: '[자문] 소화 설비 검토 요청', subjectKey: '', sentAt: '2026-12-15T00:00:00Z', conversationId: 'conv-1', from: { address: ME }, to: [{ address: HONG, name: '홍길동' }],
  consult: { requestedAt: 1, assignments: [{ address: HONG, topics: ['소화 설비'] }] },
  expect: [{ key: `addr:${HONG}`, kind: 'address', label: '홍길동', addresses: [HONG], state: 'open' }], ...extra,
}] }).items[0];

test('linkWants · pickLinks — 강한 말(서류 이름·건 제목 통째)은 글자만 닿아도, 약한 말(자문·서류·건 제목 조각)은 파일 이름이 있을 때만 고르고, 이름 없는 대용량 링크는 share(저절로 받지 않음)', () => {
  const wants = linkWants(consultItem(), `addr:${HONG}`);
  assert.ok(wants.strong.includes('소화설비') && wants.strong.includes('의견서') && wants.strong.includes('신분증'));
  assert.ok(wants.weak.includes('소화') && wants.weak.includes('설비') && wants.weak.includes('자문') && wants.weak.includes('서류'));
  assert.ok(!wants.strong.includes('자문') && !wants.weak.includes('소화설비'));
  const links = [
    ...bodyLinks(REPLY_HTML, 'html'),
    { url: 'https://bigfile.mail.naver.com/download?fid=abc', text: '대용량 첨부 파일 3개' },
    { url: 'https://cdn.example.com/x/9f2a', text: '여기' },
  ];
  const picks = pickLinks(links, wants, { max: 9 });
  assert.deepEqual(picks.map((p) => [p.url, p.why, p.name]), [
    [`${FILES}/f/opinion?x=1&y=2`, 'name', '자문의견서_홍길동.docx'],
    [`${FILES}/f/id`, 'name', '신분증 사본_홍길동.pdf'],
    [`${FILES}/share/resume`, 'name', '이력서_홍길동.pdf'],
    [`${FILES}/redir`, 'name', '통장 사본.pdf'],
    [`${FILES}/bigfile/download?fid=abc`, 'share', ''],
    ['https://bigfile.mail.naver.com/download?fid=abc', 'share', ''],
  ], '서명의 소속 링크(설비안전 연구실 · 자문위원 프로필)·홈페이지·SNS·수신 거부·학교 소개서는 고르지 않는다');
  assert.deepEqual(pickLinks(links, wants, { skip: new Set([`${FILES}/f/id`]), max: 2 }).map((p) => p.url), [`${FILES}/f/opinion?x=1&y=2`, `${FILES}/share/resume`]);
  // fable 이 짚은 경우 — 약한 말·건 제목 조각만 닿은 서명 링크는 고르지 않고, 같은 글자에 확장자가 붙으면 고른다. 강한 말은 확장자 없어도.
  const one = (text, url = 'https://lab.uni.example.ac.kr/people/hong') => pickLinks([{ url, text }], wants).map((p) => p.why);
  assert.deepEqual(one('설비안전 연구실 · 자문위원 프로필'), []);
  assert.deepEqual(one('자문 서류'), [], '약한 말뿐이고 파일 이름이 없다');
  assert.deepEqual(one('설비안전 연구실 · 자문위원 프로필.pdf'), ['name']);
  assert.deepEqual(one('자문 서류_백준식.pdf'), ['name'], '캡처의 첨부 이름 꼴');
  assert.deepEqual(one('자문의견서'), ['name'], '강한 말은 확장자 없이도');
  assert.deepEqual(one('소화 설비 검토 결과'), ['name'], '건 제목 통째는 강한 말');
  assert.deepEqual(one('설비 점검 일정', 'https://lab.uni.example.ac.kr/x/1'), [], '건 제목을 쪼갠 조각만');
  assert.deepEqual(one('대용량 첨부 파일 3개', 'https://bigfile.mail.naver.com/download?fid=abc'), ['share']);
  // 일반 메일 — 받을 것(파일)의 이름과 보낸 양식 이름. 받을 것이 없으면 아무것도 받지 않는다.
  const general = { asks: { list: [{ id: 'k1', kind: 'file', label: '사업자등록증 사본' }, { id: 'k2', kind: 'content', label: '참석 여부' }] }, templates: [{ name: '실적양식.xlsx' }] };
  const gw = linkWants(general, 'foo.com');
  assert.ok(gw.strong.includes('사업자등록증사본') && gw.strong.includes('실적양식') && gw.weak.includes('사업자등록증'));
  assert.ok(![...gw.strong, ...gw.weak].some((w) => w === '사본' || w === '참석여부'));
  assert.deepEqual(pickLinks([{ url: 'https://drive.example.com/d/1', text: '사업자등록증.pdf' }, { url: 'https://drive.example.com/d/2', text: '회사 소개.pdf' }, { url: 'https://drive.example.com/d/3', text: '사업자등록증' }], gw).map((p) => p.url),
    ['https://drive.example.com/d/1'], '받을 것 이름의 조각은 파일 이름이 있을 때만');
  assert.deepEqual(pickLinks(links, linkWants({}, 'x')), []);
  assert.equal(urlFileName('https://a.example.com/dl?fileName=%EC%9E%90%EB%A3%8C.zip&id=1'), '자료.zip');
  assert.equal(urlFileName('https://a.example.com/view/123'), '');
});

// ── 내려받기 ─────────────────────────────────────────────────────────────
test('fetchLink — 쿠키 없이 받고, 파일 이름은 Content-Disposition(UTF-8·날 바이트)에서, 웹 페이지·로그인·만료·너무 큼·권한 없음·내부 주소는 까닭으로', async () => {
  const yes = async () => true;
  const ok = await fetchLink(`${FILES}/f/opinion`, { fetch: fakeFetch, allowed: yes });
  assert.deepEqual([ok.ok, ok.name, ok.size], [true, '자문의견서_홍길동.docx', OPINION.byteLength]);
  assert.deepEqual([inits.at(-1).credentials, inits.at(-1).referrerPolicy, inits.at(-1).method, inits.at(-1).redirect], ['omit', 'no-referrer', 'GET', 'manual']);
  assert.equal((await fetchLink(`${FILES}/f/raw-name`, { fetch: fakeFetch })).name, '통장 사본.pdf');
  assert.equal((await fetchLink(`${FILES}/f/noext`, { fetch: fakeFetch, text: '여기' })).name, '링크 파일.pdf', '이름이 없으면 바이트 머리로 확장자');
  const why = async (path, o = {}) => (await fetchLink(`${FILES}${path}`, { fetch: fakeFetch, ...o })).why;
  assert.equal(await why('/share/resume'), 'page');
  assert.equal(await why('/sniff'), 'page', 'octet-stream 이라도 HTML 이면 파일이 아니다');
  assert.equal(await why('/forbid'), 'login');
  assert.equal(await why('/gone'), 'expired');
  assert.equal(await why('/big', { maxBytes: 1000 }), 'large');
  assert.equal(await why('/stream', { maxBytes: 1000 }), 'large', '길이를 말하지 않아도 받는 중에 끊는다');
  assert.equal(await why('/f/id', { allowed: async () => false }), 'permission');
  // 넘겨 주는 링크는 따라가지 않는다 — 넘겨 준 곳(/f/target)에는 요청이 가지 않는다.
  served.hits.length = 0;
  assert.equal(await why('/redir'), 'redirect');
  assert.deepEqual(served.hits, ['/redir']);
  assert.equal((await fetchLink('http://127.0.0.1:1/x.pdf', { fetch: fakeFetch })).why, 'blocked');
  assert.equal((await fetchLink(`${FILES}/x`, { fetch: async () => { throw new TypeError('Failed to fetch'); } })).why, 'network');
  assert.equal(served.cookies, '', '쿠키를 보내지 않는다');
  assert.equal(dispositionName(`attachment; filename="${encodeURIComponent('이력서.pdf')}"`), '이력서.pdf');
  assert.match(linkId(`${FILES}/f/id`), /^link:[0-9a-f]{8}$/);
  assert.deepEqual(await zipNames(buildZip([{ name: 'a/신분증 사본.pdf', data: 'x' }, { name: '__MACOSX/._a', data: 'x' }]), '서류.zip'), ['신분증 사본.pdf']);
});

test('linkFailLine — 메일에서 온 글·주소는 escape, 까닭·링크 열기·다시 받기·파일 넣기', () => {
  const html = linkFailLine(esc, { replyId: 'r1', url: `${FILES}/a?<b>`, text: '<img src=x onerror=1>', name: '', why: 'login' });
  const { window } = new JSDOM(`<ul>${html}</ul>`);
  const li = window.document.querySelector('li');
  assert.equal(window.document.querySelector('img'), null);
  assert.match(li.textContent, /링크 — 받지 못함\(로그인·권한이 필요한 페이지\)/);
  assert.deepEqual([...li.querySelectorAll('[data-link-act]')].map((b) => b.dataset.linkAct), ['open', 'get']);
  assert.ok(li.querySelector('input[type="file"][data-link-put]'));
  assert.equal(li.querySelector('[data-link-act="open"]').dataset.url, `${FILES}/a?<b>`);
  window.close();
});

// ── 갱신 → 수신 → 합본 · 받지 못한 링크 ─────────────────────────────────
function rig({ item = consultItem(), body = REPLY_HTML, allowed = async () => true, inbox } = {}) {
  const store = { mailtrackBook: normalizeBook({ me: ME, settings: { autoRefreshMin: 0 }, items: [item] }) };
  const storage = { get: async (k) => ({ [k]: structuredClone(store[k]) }), set: async (o) => { Object.assign(store, structuredClone(o)); } };
  const book = createBook({ normalize: normalizeBook, storage, onChanged: () => () => {} });
  const vault = createVault(memoryBackend());
  const reply = { id: 'r1', subject: `RE: ${item.subject}`, from: { name: '홍길동', address: HONG }, to: [{ address: ME }], cc: [], receivedAt: '2026-12-16T01:00:00Z', sentAt: '2026-12-16T01:00:00Z',
    conversationId: 'conv-1', internetMessageId: '<r1@x>', hasAttachments: false, isDraft: false, webLink: 'https://outlook.example.com/r1' };
  const api = {
    fetchInbox: async () => inbox || [reply],
    attachmentMeta: async (ids) => ids.map((id) => ({ id, body: { contentType: 'html', content: body }, attachments: [] })),
    downloadAll: async () => ({ files: [], missing: [], errors: [] }),
  };
  const outlook = { run: (fn) => fn(api), ...api };
  const sync = createSync({ outlook, book, vault, now: () => Date.parse('2026-12-17T00:00:00Z'), linkFetch: (url, hint) => fetchLink(url, { fetch: fakeFetch, allowed: (u) => allowed(u), text: hint.text }) });
  return { sync, store, vault };
}
const readText = async (f) => new TextDecoder().decode(f.bytes);

test('갱신 — 수락하기 전에는 링크에 닿지 않고, 수락한 회신의 의견서·신분증 사본 링크는 받아 첨부로(첨부가 없어도) 서류 수신·합본에, 이력서(웹 페이지)·넘겨 주는 링크는 받지 못함, 이름 없는 대용량은 받지 않음', async () => {
  const { sync, store, vault } = rig();
  await vault.putBody({ itemId: 'sent', messageId: 'sent', contentType: 'html', content: `<a href="${FILES}/f/template">자문의견서 양식.docx</a>` });
  served.hits.length = 0;
  served.outside.length = 0;
  // 수락 전 — 확인 필요로 남은 회신의 링크로는 바깥에 닿지 않는다(요청 0건).
  const r0 = await sync.refresh();
  assert.equal(r0.ok, true);
  assert.equal(r0.links, undefined);
  assert.deepEqual(served.hits, [], '수락 전에는 요청이 없다');
  assert.equal(store.mailtrackBook.items[0].replies[0].linkScan, undefined);
  // 수락 → 다음 갱신(화면은 수락 직후 fetchLinks — 아래 화면 검사).
  await sync.review('sent', 'r1', 'accepted');
  const r = await sync.refresh();
  assert.deepEqual(r.links, { saved: 2, failed: 2, held: 1 });
  assert.ok(r.warnings.some((w) => /링크 2개를 받지 못했습니다/.test(w)));
  assert.ok(r.warnings.some((w) => /대용량 첨부 링크 1개는 받지 않았습니다/.test(w)));
  assert.ok(!served.hits.some((h) => h.startsWith('/f/template')), '내가 보낸 양식 링크는 받지 않는다');
  assert.ok(!served.hits.some((h) => h.startsWith('/f/target')), '넘겨 준 곳에는 요청이 가지 않는다');
  assert.ok(!served.hits.some((h) => h.startsWith('/bigfile')), '이름 없는 대용량 첨부는 저절로 받지 않는다');
  assert.deepEqual(served.outside, [], '고르지 않은 링크(서명의 소속 링크·홈페이지 …)에는 요청이 없다');
  const it = store.mailtrackBook.items[0];
  const rep = it.replies[0];
  assert.deepEqual(rep.attachments.map((a) => [a.name, a.stored, a.link.url]), [
    ['자문의견서_홍길동.docx', true, `${FILES}/f/opinion?x=1&y=2`], ['신분증 사본_홍길동.pdf', true, `${FILES}/f/id`],
  ]);
  const whyOf = (x) => Object.fromEntries((x.linkFails || []).map((f) => [f.url.replace(FILES, ''), f.why]));
  assert.deepEqual(whyOf(rep), { '/share/resume': 'page', '/redir': 'redirect', '/bigfile/download?fid=abc': 'unnamed' });
  assert.equal(rep.linkScan, LINK_RULES);
  assert.equal((await vault.files('sent')).length, 2);
  // 다시 갱신해도 같은 회신의 링크를 또 받지 않는다.
  served.hits.length = 0;
  await sync.refresh({ force: true });
  assert.deepEqual(served.hits, []);
  // 서류 검사 — 의견서(제목이 이 건)와 신분증 사본(이름)이 수신, 이력서는 수신이 아니다.
  const [p] = consultPeople(it);
  assert.equal(p.attachments.length, 2);
  assert.equal(p.rows[0].state, 'ready');
  const files = await vault.files('sent');
  const result = await checkConsult(p, files, { readText, now: () => 1, ask: async (input) => {
    assert.doesNotMatch(input, /files\.example\.com|uni\.example/);
    return { checks: p.rows.map((_, i) => ({ slot: i + 1, state: i < 2 ? 'received' : 'missing', source: i < 2 ? i + 1 : 0 })) };
  } });
  assert.deepEqual(result.checks.slice(0, 2), [{ state: 'received', name: '자문의견서_홍길동.docx' }, { state: 'received', name: '신분증 사본_홍길동.pdf' }]);
  assert.notEqual(result.checks[4].state, 'received', '받지 못한 이력서는 수신이 아니다');
  const mark = linkNameTest(p.attachments);
  assert.ok(mark('자문의견서_홍길동.docx') && !mark('다른.pdf'));
  // 합본 — 링크에서 받은 의견서는 의견서 묶음, 신분증 사본은 개인 서류 묶음.
  const sorted = await sortFiles({ ...p, result }, files);
  assert.deepEqual(sorted.opinion.map((d) => d.name), ['자문의견서_홍길동.docx']);
  assert.ok(sorted.personal.some((d) => d.name === '신분증 사본_홍길동.pdf'));
  // 받지 못한 링크 — 받을 곳의 줄에.
  assert.deepEqual(linkFailsOf(it, `addr:${HONG}`).map((f) => f.why).sort(), ['page', 'redirect', 'unnamed']);

  // 다시 받기 — 이제 받을 수 있으면 받아 첨부로, 받지 못함 표시는 지운다.
  served.resume = true;
  const again = await sync.fetchLinks('sent', 'r1', [`${FILES}/share/resume`]);
  served.resume = false;
  assert.deepEqual([again.saved, again.failed], [1, 0]);
  // 받기 — 이름 없는 대용량 첨부는 사람이 누르면 받는다(ZIP 이면 안의 이름도 적어 둔다).
  const big = await sync.fetchLinks('sent', 'r1', [`${FILES}/bigfile/download?fid=abc`]);
  assert.deepEqual([big.saved, big.failed], [1, 0]);
  const rep2 = store.mailtrackBook.items[0].replies[0];
  assert.deepEqual(whyOf(rep2), { '/redir': 'redirect' });
  assert.deepEqual(rep2.attachments.map((a) => a.name), ['자문의견서_홍길동.docx', '신분증 사본_홍길동.pdf', 'resume.pdf', '대용량 첨부.zip']);
  assert.deepEqual(rep2.attachments.at(-1).link.files, ['통장 사본.jpg']);
  assert.ok(linkNameTest(consultPeople(store.mailtrackBook.items[0])[0].attachments)('통장 사본.jpg'), 'ZIP 속 파일도 링크에서 온 것');
  // 완료(파일 지우기) — 링크에서 받은 파일도 금고에서 지운다.
  const done = await sync.complete('sent');
  assert.equal(done.files, 4);
  assert.deepEqual(await vault.files('sent'), []);
  assert.ok(store.mailtrackBook.items[0].replies[0].attachments.every((a) => a.gone));
});

test('사이트 접근 권한이 없으면 묻지 않고 "권한 없음" 으로 남기고, 다음 갱신에 권한이 생겼으면 조용히 다시 받는다 · 파일 넣기', async () => {
  let granted = false;
  const { sync, store, vault } = rig({ allowed: async () => granted });
  await sync.refresh();
  await sync.review('sent', 'r1', 'accepted');
  const r = await sync.refresh();
  assert.deepEqual(r.links, { saved: 0, failed: 4, held: 1 });
  const whys = () => store.mailtrackBook.items[0].replies[0].linkFails.map((f) => f.why).sort();
  assert.deepEqual(whys(), ['permission', 'permission', 'permission', 'permission', 'unnamed']);
  const quiet = await sync.refresh({ force: true });
  assert.equal(quiet.links, undefined, '권한이 아직 없으면 또 알리지 않는다');
  granted = true;
  const r2 = await sync.refresh({ force: true });
  // 권한이 생기면 받고, 권한과 다른 까닭(웹 페이지·넘겨 주기)으로 못 받은 것은 새로 알린다. 이름 없는 대용량은 그대로 둔다.
  assert.deepEqual(r2.links, { saved: 2, failed: 2, held: 0 });
  assert.deepEqual(whys(), ['page', 'redirect', 'unnamed']);
  // 파일 넣기 — 사람이 링크를 열어 받은 파일. 그 링크의 받지 못함 표시는 지운다.
  const x = await sync.putLinkFile('sent', 'r1', { url: `${FILES}/share/resume`, name: '이력서_홍길동.pdf', bytes: ID_PDF, contentType: 'application/pdf' });
  const att = x.replies[0].attachments.at(-1);
  assert.deepEqual([att.name, att.link.manual, att.link.url], ['이력서_홍길동.pdf', true, `${FILES}/share/resume`]);
  assert.deepEqual(x.replies[0].linkFails.map((f) => f.why).sort(), ['redirect', 'unnamed']);
  assert.equal((await vault.files('sent')).length, 3);
  await assert.rejects(sync.putLinkFile('sent', 'none', { name: 'a.pdf', bytes: ID_PDF }), /회신을 찾지 못했습니다/);
  await assert.rejects(sync.putLinkFile('sent', 'r1', { name: 'a.pdf', bytes: new Uint8Array() }), /빈 파일/);
});

test('siteAccess — 권한은 그 링크의 사이트만 묻는다(모든 사이트를 묻지 않는다), 이미 있으면 묻지 않는다', async () => {
  const asked = [];
  let have = false;
  const api = { contains: async (o) => { asked.push(['contains', o.origins]); return have; }, request: async (o) => { asked.push(['request', o.origins]); return true; } };
  const access = siteAccess(() => api);
  assert.equal(await access.has(`${FILES}/f/id?x=1`), false);
  assert.equal(await access.ask(`${FILES}/f/id?x=1`), true);
  assert.deepEqual(asked.at(-1), ['request', [`${FILES}/*`]]);
  assert.ok(!asked.some(([, o]) => o.includes('<all_urls>')));
  have = true;
  asked.length = 0;
  assert.equal(await access.ask(`${FILES}/f/id`), true);
  assert.ok(!asked.some(([k]) => k === 'request'), '이미 있으면 묻지 않는다');
  assert.equal(await siteAccess(() => undefined).has(`${FILES}/x`), true, '권한 API 가 없는 곳은 fetch 가 정한다');
});

test('일반 메일 — 받을 것(파일)과 이름이 닿는 링크를 수락한 회신에서 받아 받을 것 판정의 첨부로, 받을 것이 없으면 받지 않는다(정하면 다음 갱신에)', async () => {
  const general = normalizeBook({ me: ME, items: [{
    id: 'sent', subject: '서류 요청', sentAt: '2026-12-15T00:00:00Z', conversationId: 'conv-1', from: { address: ME }, to: [{ address: HONG }],
    expect: [{ key: 'uni.example.ac.kr', kind: 'domain', label: 'uni.example.ac.kr', addresses: [HONG], state: 'open' }],
  }] }).items[0];
  const body = `<p><a href="${FILES}/f/raw-name">통장 사본.pdf</a> · <a href="${FILES}/f/id">신분증.pdf</a></p>`;
  const { sync, store } = rig({ item: general, body });
  served.hits.length = 0;
  await sync.refresh();
  await sync.review('sent', 'r1', 'accepted');
  await sync.refresh({ force: true });
  assert.deepEqual(served.hits, [], '받을 것을 정하기 전에는 받지 않는다');
  assert.equal(store.mailtrackBook.items[0].replies[0].linkScan, undefined, '훑었다고 적지 않는다 — 정하면 다음 갱신에');
  await sync.saveAsks('sent', [{ id: 'k1', kind: 'file', label: '통장 사본' }]);
  const r = await sync.refresh({ force: true });
  assert.deepEqual(r.links, { saved: 1, failed: 0, held: 0 });
  const it = store.mailtrackBook.items[0];
  assert.deepEqual(it.replies[0].attachments.map((a) => a.name), ['통장 사본.pdf']);
  const [p] = askPeople(it);
  assert.deepEqual([p.attachments.length, p.rows[0].state], [1, 'ready'], '받은 파일은 받을 것 판정에 들어간다');
});

test('화면 — 수락하면 곧바로 링크를 받아 서류 줄 밑에 "· 링크", 받지 못한 링크는 위원 줄(접힌 칸 밖)·받은 회신 카드에 까닭·링크 열기, 대용량은 "받지 않음"·받기, 넘겨 주는 링크는 다시 받기 없음. 활동 로그에 주소 없음', async (t) => {
  const { sync, store, vault } = rig();
  await sync.refresh();
  const { window } = new JSDOM('<section id="mail"></section>');
  const $ = (id) => window.document.getElementById(id);
  const opened = [], logs = [], asked = [];
  const mail = createMailPanel({
    root: $('mail'), sync, now: () => Date.parse('2026-12-17T00:00:00Z'), openTab: (url) => { opened.push(url); },
    logEvent: (...a) => logs.push(a), readConsultText: readText, grantLink: async (url) => { asked.push(url); return true; },
    askConsultReceipt: async (input) => ({ checks: JSON.parse(input).requests.map((q) => ({ slot: q.slot, state: q.slot <= 2 ? 'received' : 'missing', source: q.slot <= 2 ? q.slot : 0 })) }),
  });
  mail.wire();
  t.after(() => { mail.hide(); window.close(); });
  await mail.show();
  await mail.state().bg;
  $('mtList').querySelector('.mt-item-open, button').click();
  const row = () => $('mtExpect').querySelector(`tr[data-key="addr:${HONG}"]`);
  assert.equal(row().querySelector('.mt-link-fail'), null, '수락 전에는 링크 줄이 없다');
  // 받은 회신 카드에서 수락 → 곧바로 그 회신의 링크를 받는다(새로고침을 기다리지 않는다).
  $('mtReplies').querySelector('[data-reply="r1"] [data-act="review"][data-state="accepted"]').click();
  await until(() => store.mailtrackBook.items[0].consult.review?.people?.length === 1 && row()?.querySelectorAll('.mt-docs .received').length === 2, '수락 → 링크 받기 → 서류 검사');
  const docs = [...row().querySelectorAll('details .mt-docs li')];
  assert.equal(docs[0].querySelector('small').textContent, '자문의견서_홍길동.docx · 링크');
  assert.equal(docs[1].querySelector('small').textContent, '신분증 사본_홍길동.pdf · 링크');
  assert.notEqual(docs[4].querySelector('.mt-chip').textContent, '수신');
  const fails = () => [...row().querySelectorAll('.mt-link-fails .mt-link-fail')];
  assert.equal(fails().length, 3);
  assert.ok(fails().every((li) => !li.closest('details')), '받지 못한 링크는 접힌 칸 밖');
  const lineOf = (re) => fails().find((li) => re.test(li.textContent));
  const page = lineOf(/받지 못함\(파일이 아닌 웹 페이지/);
  const redirect = lineOf(/받지 못함\(다른 주소로 넘겨 주는 링크/);
  const unnamed = lineOf(/받지 않음\(이름 없는 대용량 첨부/);
  assert.ok(page && redirect && unnamed);
  assert.equal(redirect.querySelector('[data-link-act="get"]'), null, '넘겨 주는 링크는 다시 받아도 같다');
  assert.equal(unnamed.querySelector('[data-link-act="get"]').textContent, '받기');
  page.querySelector('[data-link-act="open"]').click();
  assert.deepEqual(opened, [`${FILES}/share/resume`]);
  // 받은 회신 카드 — 링크 칩과 받지 못한 링크 줄.
  const card = $('mtReplies').querySelector('[data-reply="r1"]');
  assert.equal(card.querySelectorAll('.mt-chip.link').length, 2);
  assert.equal(card.querySelectorAll('.mt-link-fail').length, 3);
  // 다시 받기 — 그 사이트의 권한을 묻고 받는다(가짜 서버가 이제 파일을 준다).
  served.resume = true;
  card.querySelector(`.mt-link-fail[data-url="${FILES}/share/resume"] [data-link-act="get"]`).click();
  await until(() => !(store.mailtrackBook.items[0].replies[0].linkFails || []).some((f) => f.why === 'page'), '다시 받기');
  served.resume = false;
  assert.deepEqual(asked, [`${FILES}/share/resume`]);
  await until(() => fails().length === 2 && $('mtReplies').querySelectorAll('.mt-link-fail').length === 2, '받은 줄이 사라진다');
  assert.equal((await vault.files('sent')).length, 3);
  assert.doesNotMatch(JSON.stringify(logs), /files\.example\.com|uni\.example|hong@/);
});
