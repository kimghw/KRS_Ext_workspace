// 메일 보안(block@krs.co.kr) 인증 요청 알림 풀기(mailtrack/block.js) — 알림 가리기·제목 꼬리 떼기·본문 표(HTML)와 글 본문 읽기·원 메일로 풀기·
// 본문을 받아 볼 알림 고르기, 그리고 푼 메일이 match.js 에서 점수 2 로 이어지되 세지 않는지(2026-12-16 — 알림으로만), 원 메일이 오면 알림이 풀리는지(heldOpen).
// 본문 꼴은 2026-10-16 실제 알림의 표 모양을 따르되 주소는 가짜다.
import assert from 'node:assert/strict';

import { BLOCK_FROM, isBlockFrom, isNotice, noticeSubject, mayMatch, mayHold, parseNotice, unwrapNotice, heldOpen, acceptLink, autoNotice } from '../block.js';
import { newItem, normalizeItem, normalizeReply } from '../model.js';
import { applyReplies, heldKeyOf, linkReply, matchAll, scoreOf, setReview } from '../match.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };

const ME = 'me@krs.co.kr';
const A = (address, name = '') => ({ name, address });
const TAIL = ' [인증 요청] 본 메일은 인증 요청 메일 입니다. [Certification request] This is an authentication request mail.';
const row = (k, v) => `<tr><td style="padding:4px">${k} </td><td style="padding:4px">${v} </td></tr>`;
/** 실제 알림과 같은 꼴의 본문 — Mail Information 표, Sender Information 표, 안내 문단. */
const noticeHtml = ({ subject, from, to = ME, date = '2026-10-16 11:23', envelope = from, header = '' }) => '<html><head><style>td{color:#333}</style></head><body>'
  + '<div>Secure Mail</div><div>인증이 필요한 메일입니다.</div><div>인증 만료 시간 : 2026-11-05 11:23</div>'
  + '<a href="http://block.example/mail/set_opt.php?id=X">[인증 차단]</a> <a href="http://block.example/mail/set_opt.php?id=X">[수신]</a>'
  + '<div><font>┃</font>Mail Information </div><table border="0"><colgroup><col width="120"><col width="*"></colgroup><tbody>'
  + row('Subject', subject) + row('From', from) + row('To', to) + row('Date', date)
  + '</tbody></table><div><font>┃</font>Sender Information </div><table border="0"><tbody>'
  + row('Envelope From', envelope) + row('Header From', header) + row('Sender IP', '192.0.2.1') + row('Sender Country', 'KR, South Korea')
  + '</tbody></table><div><font>·</font>인증 차단 : 인증 차단 필터에 발신자（' + from + '）가 등록되며 …</div></body></html>';

const SENT = {
  id: 's1', subject: '"Gangway Design" AIP 견적·계약서 송부', from: A(ME, '나'), to: [A('kim@foo.com', '김'), A('lee@krs.co.kr', '이')], cc: [],
  sentAt: '2026-10-15T01:00:00Z', conversationId: 'conv-s1', internetMessageId: '<s1@krs.co.kr>',
};
const ITEM = newItem(SENT, null, { me: ME, now: Date.parse('2026-10-15T02:00:00Z') });
const notice = (id, subject, extra = {}) => ({
  id, subject: subject + TAIL, from: A(BLOCK_FROM, BLOCK_FROM), sender: A(BLOCK_FROM, BLOCK_FROM), to: [A(ME)], cc: [], receivedAt: '2026-10-16T02:23:48Z',
  conversationId: 'conv-notice-' + id, internetMessageId: `<${id}@x>`, hasAttachments: false, isDraft: false, preview: 'Secure Mail 인증이 필요한 메일입니다.', webLink: 'https://outlook/' + id, ...extra,
});

console.log('알림 가리기');
t('isNotice — block@krs.co.kr 이 보낸 것 중 스팸 리포트가 아닌 것(제목 꼬리는 잘릴 수 있어 보지 않는다), 다른 주소는 아니다', () => {
  assert.equal(isNotice(notice('n1', 'RE: 견적')), true);
  assert.equal(isNotice({ ...notice('n2', '아주 긴 제목'), subject: '아주 긴 제목 [인증 요' }), true, '꼬리가 잘려도');
  assert.equal(isNotice({ ...notice('n3', ''), subject: '[AntiSpam] 스팸 리포트 (10/16자 01시)', from: A(BLOCK_FROM, 'Administrator') }), false);
  assert.equal(isBlockFrom({ from: A('BLOCK@KRS.CO.KR') }), true, '주소는 대소문자 무시');
  assert.equal(isNotice({ ...notice('n4', 'RE: 견적'), from: A('kim@foo.com') }), false);
});
t('noticeSubject — 꼬리 [인증 요청] … 를 떼고, 꼬리가 없으면 그대로', () => {
  assert.equal(noticeSubject(' Re: "Gangway" 송부' + TAIL), 'Re: "Gangway" 송부');
  assert.equal(noticeSubject('Re: 송부 [인증 요청] 본 메일은 인증 요청 메일 입니다. [Certification request] This is an authentication reques'), 'Re: 송부');
  assert.equal(noticeSubject('그냥 제목'), '그냥 제목');
});
t('mayMatch — 원 제목이 항목 제목과 같거나 품거나 잘린 앞머리일 때만 본문을 받는다', () => {
  assert.equal(mayMatch(notice('n1', 'Re: "Gangway Design" AIP 견적·계약서 송부'), [ITEM]), true);
  assert.equal(mayMatch(notice('n2', '[외부] FW: "Gangway Design" AIP 견적·계약서 송부 건 보완'), [ITEM]), true, '품음(점수 1 후보)');
  assert.equal(mayMatch({ ...notice('n3', ''), subject: 'RE: "Gangway Design" AIP 견' }, [ITEM]), true, '꼬리째 잘린 제목');
  assert.equal(mayMatch(notice('n4', 'Product Release Notes: Oct 13'), [ITEM]), false);
  assert.equal(mayMatch({ ...notice('n5', ''), subject: TAIL }, [ITEM]), false, '원 제목이 비면 받지 않는다');
  assert.equal(mayMatch(notice('n6', 'Re: 견적'), []), false);
});

console.log('본문 읽기');
t('parseNotice — HTML 표의 Subject·From·To·Date·Envelope From·Header From(글자 참조를 풀고 공백을 접음)', () => {
  const p = parseNotice({ contentType: 'html', content: noticeHtml({ subject: 'Re: &quot;Gangway Design&quot; AIP 견적·계약서 송부', from: 'kim@foo.com', header: '&quot;김철수 kim, chulsoo&quot;' }) });
  assert.deepEqual(p, { subject: 'Re: "Gangway Design" AIP 견적·계약서 송부', from: 'kim@foo.com', to: ME, date: '2026-10-16 11:23', envelopeFrom: 'kim@foo.com', headerFrom: '"김철수 kim, chulsoo"' });
});
t('parseNotice — 글 본문(이름 다음 줄의 값, 같은 줄의 값), From 이 없으면 Envelope From 으로, 둘 다 없으면 null', () => {
  const text = 'Secure Mail\r\n인증이 필요한 메일입니다.\r\n┃ Mail Information\r\nSubject\r\nRE: 견적 송부\r\nFrom\r\n\r\npark@bar.org\r\nTo: me@krs.co.kr\r\nDate 2026-10-16 10:27\r\n┃ Sender Information\r\nEnvelope From\r\npark@bar.org\r\nHeader From\r\n박 차장\r\n';
  assert.deepEqual(parseNotice({ contentType: 'text', content: text }), { subject: 'RE: 견적 송부', from: 'park@bar.org', to: ME, date: '2026-10-16 10:27', envelopeFrom: 'park@bar.org', headerFrom: '박 차장' });
  const envOnly = parseNotice(noticeHtml({ subject: 'RE: 견적', from: '', envelope: 'park@bar.org' }));
  assert.equal(envOnly.envelopeFrom, 'park@bar.org', 'contentType 이 없어도 표를 보면 HTML');
  assert.equal(parseNotice({ contentType: 'html', content: '<p>[AntiSpam] 스팸 리포트</p><table><tr><td>번호</td><td>1</td></tr></table>' }), null);
  assert.equal(parseNotice({ contentType: 'text', content: '' }), null);
  assert.equal(parseNotice(null), null);
});

console.log('풀기');
t('unwrapNotice — 보낸 사람(이름은 Header From)·제목·받는 사람은 본문에서, id·받은 때·대화 id·webLink 는 알림 것, via:block', () => {
  const n = notice('n1', 'Re: "Gangway Design" AIP 견적·계약서 송부');
  const m = unwrapNotice(n, { contentType: 'html', content: noticeHtml({ subject: 'Re: &quot;Gangway Design&quot; AIP 견적·계약서 송부', from: 'Kim@Foo.com', header: '&quot;김철수&quot;' }) });
  assert.deepEqual(m, { ...n, from: { name: '김철수', address: 'kim@foo.com' }, sender: null, subject: 'Re: "Gangway Design" AIP 견적·계약서 송부', to: [{ name: '', address: ME }], via: 'block' });
  const bare = unwrapNotice(n, noticeHtml({ subject: '', from: 'kim@foo.com', header: 'kim@foo.com', to: '' }));
  assert.deepEqual([bare.from, bare.subject, bare.to], [{ name: '', address: 'kim@foo.com' }, 'Re: "Gangway Design" AIP 견적·계약서 송부', [A(ME)]], '본문에 제목이 없으면 알림 제목에서 꼬리를 떼어, 이름이 주소뿐이면 빈 이름');
  assert.equal(unwrapNotice(n, { contentType: 'html', content: '<p>알림 꼴이 아님</p>' }), null);
});
t('푼 알림은 점수 2(머리표 뗀 제목 같음 + 받을 곳의 사람)로 이어지되 세지 않는다(받을 곳은 기다림), via 가 회신에 남는다 — 풀지 않은 알림은 0', () => {
  const n = notice('n1', 'Re: "Gangway Design" AIP 견적·계약서 송부');
  assert.equal(scoreOf(n, ITEM, { me: ME }), 0, 'block@krs.co.kr 은 받을 곳이 아니고 대화 id 도 다르다');
  const m = unwrapNotice(n, noticeHtml({ subject: 'Re: &quot;Gangway Design&quot; AIP 견적·계약서 송부', from: 'kim@foo.com', header: '김' }));
  assert.equal(scoreOf(m, ITEM, { me: ME }), 2);
  const { linked, unmatched } = matchAll([m], [ITEM], { me: ME });
  assert.equal(unmatched, 0);
  assert.deepEqual(linked.map((l) => [l.itemId, l.reply.id, l.reply.key, l.reply.kind, l.reply.counted, l.reply.via, l.reply.from.address]), [['s1', 'n1', 'foo.com', 'reply', false, 'block', 'kim@foo.com']]);
  const after = applyReplies(ITEM, linked.map((l) => l.reply));
  assert.equal(after.expect.find((e) => e.key === 'foo.com').state, 'open', '알림만 온 받을 곳은 아직 기다림');
  const early = unwrapNotice({ ...n, receivedAt: '2026-10-14T00:00:00Z' }, noticeHtml({ subject: 'Re: 견적', from: 'kim@foo.com' }));
  assert.equal(scoreOf(early, ITEM, { me: ME }), 0, '보낸 때보다 먼저 받은 알림은 답이 아니다(알림의 Exchange 시각으로 가른다)');
});
t('normalizeReply — via 는 block 일 때만 칸이 선다(옛 회신 꼴은 그대로)', () => {
  assert.equal(normalizeReply({ id: 'r', via: 'block' }).via, 'block');
  assert.equal('via' in normalizeReply({ id: 'r' }), false);
  assert.equal('via' in normalizeReply({ id: 'r', via: 'other' }), false);
  assert.equal(normalizeReply({ id: 'r', via: 'block', counted: true }).counted, false, '메일 보안 알림은 세지 않는다(2026-12-16)');
  assert.equal(normalizeReply({ id: 'r', counted: true }).counted, true);
});

/* 같은 회신 한 통 — 12-15 16:00 에 붙잡혀 알림이 오고, 다음 날 [수신] 으로 원 메일이 받은 편지함에 온 것(2026-12-16 실제 메일함의 꼴, 주소는 가짜). */
const heldReply = (id, extra = {}) => normalizeReply({
  id, from: A('han@uni.ac.kr', 'han'), key: 'uni.ac.kr', receivedAt: '2026-12-15T07:00:59Z', subject: 'Re: 서면 자문 요청_ 화재 예방 외 3건', kind: 'reply', score: 2,
  review: 'pending', via: 'block', webLink: 'https://outlook/held', ...extra,
});
const realReply = (id, extra = {}) => normalizeReply({
  id, from: A('han@uni.ac.kr', 'Han'), key: 'uni.ac.kr', receivedAt: '2026-12-15T22:21:12Z', subject: 'Re: 서면 자문 요청_ 화재 예방 외 3건', kind: 'reply', score: 3,
  counted: true, hasAttachments: true, review: 'pending', ...extra,
});
const heldItem = (replies) => normalizeItem({
  id: 'c1', subject: '서면 자문 요청_ 화재 예방 외 3건', sentAt: '2026-12-14T08:45:56Z', from: A(ME), to: [A('han@uni.ac.kr')],
  expect: [{ key: 'uni.ac.kr', label: 'uni.ac.kr', addresses: ['han@uni.ac.kr'], state: 'open' }], replies,
});
t('heldOpen — 원 메일(같은 사람 · 머리표 뗀 제목 같음 · 알림보다 늦게 받음)이 이어지면 알림은 풀린다, 원 메일 하나는 알림 하나만 푼다', () => {
  assert.deepEqual(heldOpen(heldItem([heldReply('n1')])).map((r) => r.id), ['n1'], '원 메일이 오기 전에는 알림이 남는다');
  assert.deepEqual(heldOpen(heldItem([heldReply('n1'), realReply('m1')])), [], '[수신] 으로 원 메일이 오면 풀린다');
  assert.deepEqual(heldOpen(heldItem([heldReply('n1'), realReply('m1', { subject: '[외부] RE: 서면 자문 요청_ 화재 예방 외 3건' })])), [], '머리표는 떼고 견준다');
  assert.deepEqual(heldOpen(heldItem([heldReply('n1'), realReply('m1', { receivedAt: '2026-12-15T06:00:00Z' })])).map((r) => r.id), ['n1'], '알림보다 먼저 온 메일은 그 원 메일이 아니다');
  assert.deepEqual(heldOpen(heldItem([heldReply('n1'), realReply('m1', { from: A('lee@uni.ac.kr') })])).map((r) => r.id), ['n1'], '같은 곳의 다른 사람이 보낸 메일은 풀지 않는다');
  assert.deepEqual(heldOpen(heldItem([heldReply('n1'), realReply('m1', { subject: 'Re: 다른 건' })])).map((r) => r.id), ['n1'], '제목이 다르면 풀지 않는다');
  const two = heldItem([heldReply('n1'), heldReply('n2', { receivedAt: '2026-12-15T09:00:00Z' }), realReply('m1')]);
  assert.deepEqual(heldOpen(two).map((r) => r.id), ['n2'], '이른 알림부터 푼다 — 원 메일 하나로 둘을 풀지 않는다');
  assert.deepEqual(heldOpen(null), []);
});
t('옛 장부에서 알림으로 센 받을 곳은 읽을 때 회신대로 다시 맞춘다 — 원 메일이 센 곳은 완료, 알림뿐인 곳은 기다림, 손으로 정한 곳은 그대로', () => {
  const old = (replies, extra = {}) => normalizeItem({
    id: 'c1', subject: 'x', sentAt: '2026-12-14T08:45:56Z', from: A(ME), to: [A('han@uni.ac.kr')],
    expect: [{ key: 'uni.ac.kr', label: 'uni.ac.kr', addresses: ['han@uni.ac.kr'], state: 'done', by: 'han@uni.ac.kr', doneAt: '2026-12-15T07:00:59Z', ...extra }], replies,
  });
  const onlyHeld = old([{ ...heldReply('n1'), counted: true }]);
  assert.deepEqual([onlyHeld.expect[0].state, onlyHeld.status.responded, onlyHeld.replies[0].counted], ['open', 0, false]);
  const both = old([{ ...heldReply('n1'), counted: true }, realReply('m1')]);
  assert.deepEqual([both.expect[0].state, both.expect[0].doneAt, both.status.done], ['done', '2026-12-15T22:21:12Z', true], '완료 시각은 원 메일의 것');
  assert.equal(old([{ ...heldReply('n1'), counted: true }], { manual: true }).expect[0].state, 'done', '손으로 완료로 표시한 곳은 그대로');
  assert.equal(normalizeItem(onlyHeld).expect[0].state, 'open', '두 번 읽어도 같다');
});
t('수락·거부·연결은 메일 보안 알림에 하지 않는다 — 원 메일이 와야 정한다', () => {
  const it = heldItem([heldReply('n1')]);
  for (const next of [setReview(it, 'n1', 'accepted'), setReview(it, 'n1', 'rejected'), linkReply(it, 'n1', 'uni.ac.kr')]) {
    assert.deepEqual([next.replies[0].counted, next.replies[0].review, next.expect[0].state], [false, 'pending', 'open']);
  }
});

/* 자문 메일 — 위원이 새 제목으로 보낸 것·위원 쪽 서버의 배달 실패 통지가 붙잡힌 것(2026-12-16 실제 메일함의 꼴, 주소는 가짜). */
const consultOf = (id, addresses, sentAt, extra = {}) => normalizeItem({
  id, subject: '[서면 자문 요청] 화재 예방 외 3건', sentAt, conversationId: 'conv-' + id, from: A(ME), to: addresses.map((a) => A(a)),
  expect: addresses.map((a) => ({ key: 'addr:' + a, label: a, kind: 'address', addresses: [a], state: 'open' })), replies: [], consult: { requestedAt: 1, assignments: [] }, ...extra,
});
const heldMail = (id, from, subject, receivedAt) => unwrapNotice({ ...notice(id, subject), receivedAt }, noticeHtml({ subject, from }));
t('mayHold — 자문 메일을 보낸 뒤에 온 알림은 제목과 상관없이 본문을 받는다. 자문이 아닌 메일만 있거나 보내기 전 알림·모두 제외한 자문은 아니다', () => {
  const c = consultOf('c1', ['han@uni.ac.kr'], '2026-12-15T07:57:00Z');
  const n = { ...notice('n1', 'Delivery failure'), receivedAt: '2026-12-15T07:58:00Z' };
  assert.equal(mayMatch(n, [c]), false);
  assert.equal(mayHold(n, [c]), true);
  assert.equal(mayHold({ ...n, receivedAt: '2026-12-15T07:00:00Z' }, [c]), false);
  assert.equal(mayHold(n, [ITEM]), false);
  assert.equal(mayHold(n, [consultOf('c2', [], '2026-12-15T07:57:00Z')]), false);
});
t('자문 — 다른 제목으로 온 위원의 붙잡힌 메일은 후보로 잇고(세지 않음), [수신] 으로 온 원 메일도 같은 받을 곳에 이어져 알림이 풀린다(한 번에 와도)', () => {
  const c = consultOf('c1', ['han@uni.ac.kr', 'lee@corp.com'], '2026-12-15T07:57:00Z');
  const held = heldMail('n1', 'han@uni.ac.kr', '자문의견서 송부드립니다', '2026-12-15T09:00:00Z');
  const real = { id: 'm1', from: A('han@uni.ac.kr', '한'), to: [A(ME)], subject: '자문의견서 송부드립니다', receivedAt: '2026-12-16T01:00:00Z', conversationId: 'x' };
  assert.equal(matchAll([real], [c], { me: ME }).linked.length, 0, '붙잡힌 적 없는 다른 제목의 메일은 그대로 잇지 않는다');
  const first = matchAll([held], [c], { me: ME }).linked;
  assert.deepEqual(first.map((l) => [l.reply.key, l.reply.kind, l.reply.counted, l.reply.via]), [['addr:han@uni.ac.kr', 'candidate', false, 'block']]);
  const after = applyReplies(c, first.map((l) => l.reply));
  assert.deepEqual([after.expect[0].state, heldOpen(after).map((r) => r.id)], ['open', ['n1']]);
  const second = matchAll([real], [after], { me: ME }).linked;
  assert.deepEqual(second.map((l) => [l.reply.key, l.reply.kind]), [['addr:han@uni.ac.kr', 'candidate']], '세는 것은 사람이 연결할 때');
  assert.deepEqual(heldOpen(applyReplies(after, second.map((l) => l.reply))), []);
  const both = applyReplies(c, matchAll([held, real], [c], { me: ME }).linked.map((l) => l.reply));
  assert.deepEqual([both.replies.length, heldOpen(both)], [2, []]);
  assert.equal(matchAll([heldMail('n2', 'kim@corp.com', '견적 문의', '2026-12-15T09:00:00Z')], [c], { me: ME }).linked.length, 0, '같은 회사의 다른 사람 메일은 위원 것이 아니다');
});
t('자문 — 위원 쪽 서버(하위 도메인)의 배달 실패 통지는 그 위원의, 나중에 보낸 메일에 잇는다. 같은 도메인 위원이 둘이면 잇지 않는다', () => {
  const old = consultOf('c1', ['han@uni.ac.kr', 'lee@corp.com'], '2026-12-14T08:45:00Z');
  const late = consultOf('c2', ['han@uni.ac.kr'], '2026-12-15T07:57:00Z');
  const ndr = heldMail('n1', 'postmaster@sniper.uni.ac.kr', 'Delivery failure', '2026-12-15T07:58:00Z');
  const { linked } = matchAll([ndr], [old, late], { me: ME });
  assert.deepEqual(linked.map((l) => [l.itemId, l.reply.key, l.reply.kind, l.reply.counted]), [['c2', 'addr:han@uni.ac.kr', 'ndr', false]]);
  assert.equal(heldKeyOf(ndr, consultOf('c3', ['han@uni.ac.kr', 'kim@uni.ac.kr'], '2026-12-14T08:45:00Z')), null);
  assert.equal(heldKeyOf(heldMail('n2', 'postmaster@notuni.ac.kr', 'Delivery failure', '2026-12-15T07:58:00Z'), late), null, '글자만 이어지는 도메인은 다르다');
});

console.log('인증 허용+수신 링크(2026-12-19)');
t('acceptLink — 알림 본문의 [인증 허용+수신] 링크(글자 참조를 풀어)와 인증 만료 시각(한국 시각), 다른 단추·다른 서버 링크는 아니다', () => {
  // 2026-12-19 사용자 지정: "이거 수신대기 인 경우 인증누르면 인증+수신이 되도록 해줘". 꼴은 같은 날 실제 알림 본문(링크 값은 가짜).
  const link = (ea, text) => `<a href="http://block.krs.co.kr:80/mail/set_opt.php?ea=${ea}&amp;id=ABC123" target="_blank" style="color:#0000ff">${text}</a>`;
  const html = '<html><body><div>인증이 필요한 메일입니다.</div><div>인증 만료 시간 : 2027-01-06 22:58</div>'
    + `<div>${link('B1', '[인증 차단]')} ${link('R1', '[수신]')} ${link('A1', '[인증 허용+수신]')} `
    + '<a href="http://block.krs.co.kr:80/mail/set_opt.php?auth=ctoken&amp;id=ABC123&amp;email=me@krs.co.kr&amp;opt=index">[사이트 바로가기]</a></div>'
    + '<div>Authentication expiration time ：2027-01-06 22:58</div>'
    + `<div>${link('B2', '[Block Authentication]')} ${link('R2', '[Reception]')} ${link('A2', '[Accept Authentication + Reception]')}</div></body></html>`;
  assert.deepEqual(acceptLink({ contentType: 'html', content: html }), { url: 'http://block.krs.co.kr/mail/set_opt.php?ea=A1&id=ABC123', expires: '2027-01-06T22:58:00+09:00' }, '한글 단추가 먼저, &amp; 는 풀린다');
  const en = html.replace(/<div>인증이[\s\S]*?\[사이트 바로가기\]<\/a><\/div>/, '');
  assert.deepEqual(acceptLink({ contentType: 'html', content: en }), { url: 'http://block.krs.co.kr/mail/set_opt.php?ea=A2&id=ABC123', expires: '2027-01-06T22:58:00+09:00' }, '영문 단추·전각 쌍점');
  assert.equal(acceptLink({ contentType: 'html', content: html.replace(/\[인증 허용\+수신\]|\[Accept Authentication \+ Reception\]/g, '[x]') }), null, '[수신]·[인증 차단] 은 아니다');
  const fake = html.replace(/block\.krs\.co\.kr:80\/mail\/set_opt\.php\?ea=A/g, 'evil.example/?ea=A');
  assert.equal(acceptLink({ contentType: 'html', content: fake }), null, '메일 보안 서버가 아닌 곳을 가리키면 받지 않는다');
  assert.equal(acceptLink({ contentType: 'html', content: html.replace('http://block.krs.co.kr:80/mail/set_opt.php?ea=A1', 'javascript:alert(1)//?ea=A1') })?.url, 'http://block.krs.co.kr/mail/set_opt.php?ea=A2&id=ABC123', 'http(s) 가 아닌 것은 건너뛰고 다음 단추');
  assert.deepEqual(acceptLink(noticeHtml({ subject: 'RE: 견적', from: 'kim@foo.com' })), null, '단추가 없는 본문(테스트 꼴의 옛 알림)');
  // Outlook 이 글로 바꾼 본문 — '[인증 허용+수신]<주소>' 꼴. 만료 시각이 없으면 ''.
  assert.deepEqual(acceptLink('인증이 필요한 메일입니다.\r\n[인증 차단]<http://block.krs.co.kr/mail/set_opt.php?ea=B1&id=Z> [인증 허용+수신]<http://block.krs.co.kr/mail/set_opt.php?ea=A1&id=Z>'),
    { url: 'http://block.krs.co.kr/mail/set_opt.php?ea=A1&id=Z', expires: '' });
  assert.equal(acceptLink(''), null);
  assert.equal(acceptLink(null), null);
});

console.log('보낸메일 자동 인증용 알림');
const now = Date.parse('2026-10-16T03:00:00Z');
const subject = 'Re: 자료 & 견적';
const outer = notice('n-auto', subject);
const ea = 'A1'.repeat(16), token = 'b2'.repeat(64);
const target = `http://block.krs.co.kr:80/mail/set_opt.php?ea=${ea}&amp;id=${token}`;
const button = (url = target, label = '[인증 허용+수신]') => `<a href="${url}" target="_blank"><b>${label}</b></a>`;
const autoHtml = (extra = {}, links = button()) => noticeHtml({ subject: 'Re: 자료 &amp; 견적', from: 'Kim@Foo.com', ...extra }).replace('</body>', links + '</body>');
const parsed = {
  id: outer.id, subject, from: 'kim@foo.com', to: ME, receivedAt: outer.receivedAt, expires: '2026-11-05T11:23:00+09:00',
  url: target.replace(':80/', '/').replace('&amp;', '&'),
};
t('autoNotice — 본문과 알림 머리를 맞춰 원 발신자·수신자·제목, 알림 id·시각, 그 알림의 허용 링크와 만료 시각만 돌려준다', () => {
  const content = autoHtml({ envelope: 'kim@foo.com', to: ME.toUpperCase() },
    button(target.replace(ea, 'C'.repeat(32)), '[수신]') + button() + button(parsed.url, '[Accept Authentication + Reception]'));
  assert.deepEqual(autoNotice(outer, { contentType: 'html', content }, now), parsed);
  const https = target.replace('http:', 'https:').replace(':80/', ':443/');
  assert.deepEqual(autoNotice(outer, autoHtml({}, button(https)), now), { ...parsed, url: parsed.url.replace('http:', 'https:') });
  const nested = content.replace('<body>', '<body><table><tr><td>본문<table><tr><td>').replace('</body>', '</td></tr></table></td></tr></table></body>');
  assert.deepEqual(autoNotice(outer, nested, now), parsed, '바깥 표의 td 안에 알림 표가 있어도 첫 줄 Subject 를 읽는다');
});
t('autoNotice — 보안 알림인지, 나에게 온 한 통인지, 시각·제목·알림 id 가 확실한지 확인한다', () => {
  for (const patch of [
    { from: A('not-block@example.org') }, { sender: A('not-block@example.org') }, { isDraft: true }, { subject }, { subject: subject + ' [인증 요청] 아무 글' },
    { subject: subject + ' [인증 요청] 다른 제목' + TAIL },
    { subject: '[AntiSpam] ' + subject + TAIL }, { subject: '자료 & 견적' + TAIL }, { id: ' ' }, { receivedAt: 'invalid' },
    { receivedAt: '2026-10-17T01:00:00Z' }, { receivedAt: '2026-09-31T02:23:48Z' }, { to: [] }, { to: [A('other@krs.co.kr')] }, { to: [A(ME), A('other@krs.co.kr')] },
  ]) assert.equal(autoNotice({ ...outer, ...patch }, autoHtml(), now), null, JSON.stringify(patch));
  assert.equal(autoNotice(null, autoHtml(), now), null);
  assert.equal(autoNotice(outer, null, now), null);
  assert.equal(autoNotice(outer, autoHtml(), NaN), null);
  const spam = '[AntiSpam] 스팸 리포트';
  assert.equal(autoNotice(notice('spam', spam), autoHtml({ subject: spam }), now), null);
});
t('autoNotice — 알림 본문에 원 메일의 제목과 주소 하나씩, 일치하는 Envelope From 이 있어야 한다', () => {
  for (const extra of [
    { subject: '' }, { subject: '자료 &amp; 견적' }, { from: '', envelope: parsed.from }, { envelope: '' }, { envelope: 'other@foo.com' },
    { from: 'x@@foo.com' }, { from: 'x@foo..com' }, { from: 'kim@foo.com; other@foo.com' }, { to: ME + ', other@krs.co.kr' }, { to: '' },
    { header: '다른 사람 &lt;other@foo.com&gt;' },
  ]) assert.equal(autoNotice(outer, autoHtml(extra), now), null, JSON.stringify(extra));
  assert.equal(autoNotice(outer, autoHtml().replace('</tbody>', row('From', 'other@foo.com') + '</tbody>'), now), null, '발신자 행이 여럿');
  assert.equal(autoNotice(outer, autoHtml().replace('</tbody>', row('Subject', '다른 건') + '</tbody>'), now), null, '제목 행이 여럿');
});
t('autoNotice — 한국 시각 만료 전만, 불명확한 시각은 수동으로 남긴다', () => {
  for (const invalid of ['', '2027-02-29 11:23', '2026-11-05 24:00', '2026-11-05 11:60', '2026-11-05 11:239', '2026-11-05 11:23 Authentication expiration time : 2026-11-06 11:23']) {
    assert.equal(autoNotice(outer, autoHtml().replace('2026-11-05 11:23', invalid), now), null, invalid);
  }
  assert.equal(autoNotice(outer, autoHtml(), Date.parse(parsed.expires)), null);
  assert.deepEqual(autoNotice(outer, autoHtml(), Date.parse(parsed.expires) - 1), parsed);
});
t('autoNotice — 주소·경로·포트·두 인자를 엄격히 확인하고 단추 사이에 모순이 있으면 열지 않는다', () => {
  for (const url of [
    target.replace('http:', 'ftp:'), target.replace('block.', 'x@block.'), target.replace('block.', 'other.'), target.replace(':80/', ':8080/'),
    target.replace('/mail/', '/else/'), target.replace('/mail/', '/else/../mail/'), target.replace('set_opt.php', 'other.php'), target + '#', target + '#here',
    target.replace(ea, 'A'.repeat(31)), target.replace(ea, 'G'.repeat(32)), target.replace(token, '1'.repeat(127)), target.replace(token, 'Z'.repeat(128)),
    target + '&amp;opt=index', target + '&amp;ea=' + ea, target + '&amp;id=' + token, target.replace('?ea=', '?other='), target.split('&amp;')[0],
  ]) assert.equal(autoNotice(outer, autoHtml({}, button(url)), now), null, url);
  for (const buttons of [
    '', button(target, '[수신]'), button().replace('href=', 'data-href='), button().replace('href=', 'href="x" href='),
    `<!--${button()}-->`, `<script>${button()}</script>`, `<style>${button()}</style>`,
    button() + button(target.replace(ea, 'D'.repeat(32)), '[Accept Authentication + Reception]'),
    button() + button(target.replace(token, 'D'.repeat(128))), button() + button(target, '[인증 차단]'), button(target, '[Reception]') + button(),
    button() + button(target.replace(token, 'D'.repeat(128)).replace(ea, 'C'.repeat(32)), '[수신]'),
  ]) assert.equal(autoNotice(outer, autoHtml({}, buttons), now), null, buttons);
});

console.log(`\n${pass} passed`);
