// 받은 메일 → 회신 잇기(mailtrack/match.js) — 분류(내 메일·배달 실패·자동 회신·사람의 답)·기대 키 찾기·점수 3/2/1/0·한 메일 한 항목 연결과 동점 규칙·
// 갈래별 세기·회신 더하기(중복·수동 표시)·수동 조작(키 상태·연결·떼기·세기). 순수 함수만 — 네트워크 없음.
import assert from 'node:assert/strict';

import { AUTO_SUBJECT, NDR_SUBJECT, SYSTEM_FROM, classify, keyOf, scoreOf, matchAll, applyReplies, rescore, setExpect, addExpect, linkReply, unlinkReply, setCounted, setReview, attachMail, detachMail, editExpect, relatedOf, sentKeysOf, sentScoreOf, matchSent, applySent } from '../match.js';
import { newItem, normalizeItem } from '../model.js';
import { liveAssignments, consultPeople, consultStates } from '../consult.js';
import { heldOpen, mayMatch } from '../block.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };

const ME = 'me@krs.co.kr';
const A = (address, name = '') => ({ name, address });
const MIN = 60 * 1000;
const at = (base, deltaMin = 0) => new Date(Date.parse(base) + deltaMin * MIN).toISOString().replace(/\.\d{3}Z$/, 'Z');

const SENT1 = '2026-10-10T01:00:00Z';
/** 보낸 메일 하나 → 장부 항목(To: foo.com 둘·lee@krs.co.kr·bar.org, CC: cc.example — 참조는 받을 곳이 아니다). */
const mkItem = (id = 'sent-1', extra = {}) => newItem({
  id, subject: '실적 자료 요청', from: A(ME, '나'), to: [A('kim@foo.com', '김'), A('choi@foo.com'), A('lee@krs.co.kr', '이'), A('park@bar.org')], cc: [A('cho@cc.example')],
  sentAt: SENT1, conversationId: 'conv-' + id, internetMessageId: `<${id}@krs.co.kr>`, ...extra,
}, null, { me: ME, now: 0 });
/** 받은 메일(MailHead 꼴). */
const mail = (id, from, extra = {}) => ({
  id, subject: 'RE: 실적 자료 요청', from: typeof from === 'string' ? A(from) : from, to: [A(ME)], cc: [], receivedAt: at(SENT1, 60), conversationId: 'conv-x',
  internetMessageId: `<${id}@x>`, hasAttachments: false, isDraft: false, webLink: 'https://outlook/x/' + id, ...extra,
});

console.log('분류');
t('정규식 목록 — 계획 4절 2 의 꼴을 담는다', () => {
  for (const list of [AUTO_SUBJECT, NDR_SUBJECT, SYSTEM_FROM]) assert.ok(Array.isArray(list) && list.length && list.every((re) => re instanceof RegExp));
});
t('classify — 내 메일(대소문자 무시)은 self', () => {
  assert.equal(classify(mail('a', 'ME@KRS.co.kr'), { me: ME }), 'self');
  assert.equal(classify(mail('a', { emailAddress: { address: 'me@krs.co.kr' } }), { me: ME }), 'self');
  assert.equal(classify(mail('a', 'me@krs.co.kr'), { me: '' }), 'reply', '나를 모르면 self 로 가르지 않는다');
});
t('classify — 시스템 주소·배달 실패 제목은 ndr', () => {
  for (const f of ['postmaster@foo.com', 'MAILER-DAEMON@foo.com', 'no-reply@foo.com', 'noreply@foo.com', 'do-not-reply@foo.com', 'donotreply@foo.com', 'bounce+abc@sendgrid.net', 'MicrosoftExchange329e71ec88ae4615bbc36ab6ce41109e@krs.co.kr']) {
    assert.equal(classify(mail('a', f), { me: ME }), 'ndr', f);
  }
  for (const s of ['Undeliverable: 실적 자료 요청', '배달 못 함: 실적 자료 요청', '배달 실패: x', '배달되지 않음: x', 'Delivery Status Notification (Failure)', 'Delivery has failed to these recipients', 'Mail delivery failed: returning message', 'Returned mail: see transcript', '전달 실패 알림']) {
    assert.equal(classify(mail('a', 'kim@foo.com', { subject: s }), { me: ME }), 'ndr', s);
  }
});
t('classify — 자동 회신 제목·Auto-Submitted: auto-* 헤더는 auto', () => {
  for (const s of ['자동 회신: 실적 자료 요청', '자동회신: x', '자동 응답: x', '부재 중: x', 'Automatic reply: x', 'Auto-Reply: x', 'AutoReply: x', 'Out of Office: x', '자리 비움: x', '[외부] 자동 회신: x', 'RE: Automatic reply: x']) {
    assert.equal(classify(mail('a', 'kim@foo.com', { subject: s }), { me: ME }), 'auto', s);
  }
  assert.equal(classify(mail('a', 'kim@foo.com', { headers: { inReplyTo: '', references: '', autoSubmitted: 'auto-replied' } }), { me: ME }), 'auto');
  assert.equal(classify(mail('a', 'kim@foo.com', { headers: { autoSubmitted: 'Auto-Generated' } }), { me: ME }), 'auto');
  assert.equal(classify(mail('a', 'kim@foo.com', { headers: { autoSubmitted: 'no' } }), { me: ME }), 'reply');
});
t('classify — 나머지는 reply(제목 중간의 "자동 회신" 은 머리표가 아니다)', () => {
  assert.equal(classify(mail('a', 'kim@foo.com'), { me: ME }), 'reply');
  assert.equal(classify(mail('a', 'kim@foo.com', { subject: 'RE: 자동 회신 설정 방법 문의' }), { me: ME }), 'auto', '회신 머리표를 뗀 제목이 자동 회신으로 시작하면 auto 쪽으로 본다');
  assert.equal(classify(mail('a', 'kim@foo.com', { subject: 'RE: 메일 자동 회신 설정 문의' }), { me: ME }), 'reply');
  assert.equal(classify({}, { me: ME }), 'reply');
});

console.log('기대 키·점수');
t('keyOf — 도메인 키(하위 도메인 포함), 주소 키, 대리 발송(sender), 없으면 null', () => {
  const it = mkItem();
  assert.equal(keyOf(mail('a', 'kim@foo.com'), it), 'foo.com');
  assert.equal(keyOf(mail('a', 'nobody@FOO.com'), it), 'foo.com', '같은 회사 다른 사람도 그 회사 키');
  assert.equal(keyOf(mail('a', 'x@mail.foo.com'), it), 'foo.com', '하위 도메인');
  assert.equal(keyOf(mail('a', 'x@notfoo.com'), it), null, '끝만 같은 다른 도메인은 아니다');
  assert.equal(keyOf(mail('a', 'Lee@KRS.co.kr'), it), 'addr:lee@krs.co.kr');
  assert.equal(keyOf(mail('a', 'jung@krs.co.kr'), it), null, '받는 사람에 없던 같은 회사 사람은 대상 아님');
  assert.equal(keyOf(mail('a', 'cho@cc.example'), it), null, '참조(CC)로만 받은 사람도 대상 아님 — 받을 곳은 To 에서만(2026-10-15 "참조는 추적을 하지 않아")');
  assert.equal(keyOf(mail('a', 'assistant@other.com', { sender: A('assistant@other.com'), from: A('park@bar.org') }), it), 'bar.org');
  assert.equal(keyOf(mail('a', 'x@other.com', { sender: A('park@bar.org') }), it), 'bar.org', 'from 으로 못 찾으면 sender');
  assert.equal(keyOf(mail('a', 'kim@foo.com'), { expect: [] }), null);
});
t('scoreOf 3 — 대화 id 같음, 또는 In-Reply-To/References 에 보낸 메일의 Message-ID', () => {
  const it = mkItem();
  assert.equal(scoreOf(mail('a', 'stranger@x.com', { conversationId: 'conv-sent-1', subject: '딴 제목' }), it), 3, '대화 id 면 보낸 사람·제목을 보지 않는다');
  assert.equal(scoreOf(mail('a', 'x@y.com', { subject: '딴', headers: { inReplyTo: '<sent-1@krs.co.kr>', references: '' } }), it), 3);
  assert.equal(scoreOf(mail('a', 'x@y.com', { subject: '딴', headers: { inReplyTo: '', references: '<a@b> <sent-1@krs.co.kr>' } }), it), 3);
  assert.equal(scoreOf(mail('a', 'x@y.com', { subject: '딴', headers: { inReplyTo: '<other@x>' } }), it), 0);
  // 보내기 전에 받은 메일은 같은 대화라도 답이 아니다 — 내가 "Re:" 로 답한 메일을 등록하면 상대의 원래 메일이 같은 대화 id 다(2026-10-15 실측).
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { conversationId: 'conv-sent-1', receivedAt: at(SENT1, -2) }), it), 0, '보내기 2분 전에 온 같은 대화의 메일(실측 — 받고 2분 뒤 답한 경우)');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { conversationId: 'conv-sent-1', receivedAt: SENT1 }), it), 3, '같은 초는 된다');
  assert.equal(scoreOf(mail('a', 'x@y.com', { subject: '딴', receivedAt: at(SENT1, -1), headers: { inReplyTo: '<sent-1@krs.co.kr>' } }), it), 0, '헤더가 가리켜도 보내기 전이면');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { conversationId: 'conv-sent-1', receivedAt: '' }), it), 3, '받은 때를 모르면 가리지 않는다');
});
t('scoreOf 2 — 머리표 뗀 제목이 같고 기대 키의 사람이 보냈고 보낸 뒤', () => {
  const it = mkItem();
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: '[외부] RE: FW: 실적  자료 요청' }), it), 2);
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { receivedAt: SENT1 }), it), 2, '보낸 것과 같은 초면 된다(두 시각 다 Exchange 가 찍은 것 — 여유 없음)');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { receivedAt: at(SENT1, -1) }), it), 0, '1분이라도 먼저 온 것은 회신이 아니다');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { receivedAt: at(SENT1, -6) }), it), 0, '보내기 전에 온 것은 회신이 아니다');
  assert.equal(scoreOf(mail('a', 'jung@krs.co.kr'), it), 0, '키가 없는 사람은 제목만으로 잇지 않는다');
});
t('scoreOf 1 — 기대 키의 사람이 나에게(To·CC) 보낸 메일 제목에 보낸 제목이 들어 있음, 보낸 뒤', () => {
  const it = mkItem();
  const sub = '실적 자료 요청 관련 추가 문의';
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: sub }), it), 1);
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: sub, to: [A('x@krs.co.kr')], cc: [A('ME@krs.co.kr')] }), it), 1, 'CC 로 받아도');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: sub, to: [A('x@krs.co.kr')] }), it), 0, '나에게 온 것이 아니면');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: sub, to: [A('alias@krs.co.kr')] }), it, { me: ['alias@krs.co.kr'] }), 1, 'opts.me(별칭)');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: sub, receivedAt: at(SENT1, -1) }), it), 0, '보내기 전');
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: '전혀 다른 메일' }), it), 0);
});
t('scoreOf — 보낸 제목이 비었으면 제목으로는 잇지 않는다(대화 id 는 된다)', () => {
  const it = mkItem('s0', { subject: 'RE:' });
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: '' }), it), 0);
  assert.equal(scoreOf(mail('a', 'kim@foo.com', { subject: '', conversationId: 'conv-s0' }), it), 3);
});

console.log('연결');
t('matchAll — 갈래: 사람의 답(점수 ≥ 2)은 세고, 키 없는 답은 "대상 아님"(세지 않음), 점수 1 은 후보, 자동 회신·배달 실패는 저장만, 내 메일·점수 0 은 버림', () => {
  const it = mkItem();
  const mails = [
    mail('r-kim', A('kim@foo.com', '김'), { conversationId: 'conv-sent-1', hasAttachments: true }),
    mail('r-out', 'jung@krs.co.kr', { conversationId: 'conv-sent-1' }),
    mail('r-cc', 'cho@cc.example', { conversationId: 'conv-sent-1' }),
    mail('r-cand', 'park@bar.org', { subject: '실적 자료 요청 건 질문' }),
    mail('r-auto', 'lee@krs.co.kr', { subject: '자동 회신: 실적 자료 요청', conversationId: 'conv-sent-1' }),
    mail('r-ndr', 'postmaster@foo.com', { subject: 'Undeliverable: 실적 자료 요청', conversationId: 'conv-sent-1' }),
    mail('r-me', ME, { conversationId: 'conv-sent-1' }),
    mail('r-none', 'kim@foo.com', { subject: '점심 약속' }),
  ];
  const { linked, unmatched } = matchAll(mails, [it], { me: ME });
  const by = Object.fromEntries(linked.map((l) => [l.reply.id, l]));
  assert.deepEqual(Object.keys(by), ['r-kim', 'r-out', 'r-cc', 'r-cand', 'r-auto', 'r-ndr']);
  assert.equal(unmatched, 1, '점수 0 하나(내 메일은 세지 않는다)');
  assert.ok(linked.every((l) => l.itemId === 'sent-1'));
  assert.deepEqual(by['r-kim'].reply, {
    id: 'r-kim', from: { name: '김', address: 'kim@foo.com' }, key: 'foo.com', receivedAt: at(SENT1, 60), subject: 'RE: 실적 자료 요청', conversationId: 'conv-sent-1', hasAttachments: true,
    kind: 'reply', score: 3, counted: true, manual: false, attachments: [], bodyStored: false, webLink: 'https://outlook/x/r-kim', review: 'pending', reviewedAt: '',
  });
  const k = (id) => [by[id].reply.kind, by[id].reply.key, by[id].reply.counted, by[id].reply.score];
  assert.deepEqual(k('r-out'), ['reply', null, false, 3], '대상 아님');
  assert.deepEqual(k('r-cc'), ['reply', null, false, 3], '참조자의 답은 같은 대화라도 대상 아님 — 저장은 하되 세지 않는다');
  assert.deepEqual(k('r-cand'), ['candidate', 'bar.org', false, 1]);
  assert.deepEqual(k('r-auto'), ['auto', 'addr:lee@krs.co.kr', false, 3]);
  assert.deepEqual(k('r-ndr'), ['ndr', 'foo.com', false, 3], '그 회사의 postmaster 면 키는 찾지만 세지 않는다');
});
t('matchAll — 메일 하나는 항목 하나: 점수 높은 쪽, 동점이면 sentAt ≤ receivedAt 인 가장 늦게 보낸 항목', () => {
  const old = mkItem('old', { sentAt: '2026-10-01T00:00:00Z' });
  const mid = mkItem('mid', { sentAt: '2026-10-05T00:00:00Z' });
  const future = mkItem('future', { sentAt: '2026-10-20T00:00:00Z' });
  const m = mail('r1', 'kim@foo.com', { receivedAt: '2026-10-06T00:00:00Z' });
  const r = matchAll([m], [old, future, mid], { me: ME });
  assert.deepEqual(r.linked.map((l) => l.itemId), ['mid'], '회신보다 뒤에 보낸 항목(future)은 동점이어도 지고, 앞의 것 중 늦은 것');
  const r2 = matchAll([{ ...m, conversationId: 'conv-old' }], [old, mid], { me: ME });
  assert.deepEqual(r2.linked.map((l) => l.itemId), ['old'], '점수 3 이 2 를 이긴다');
});
t('matchAll — 이미 어떤 항목에 이어진 id(와 known)는 건너뛰고, 같은 목록 안의 겹친 id 도 한 번만', () => {
  const it = mkItem();
  const linkedOnce = applyReplies(it, matchAll([mail('r1', 'kim@foo.com')], [it], { me: ME }).linked.map((l) => l.reply));
  const other = mkItem('sent-2', { subject: '다른 요청' });
  const r = matchAll([mail('r1', 'kim@foo.com'), mail('r2', 'kim@foo.com'), mail('r2', 'kim@foo.com'), mail('r3', 'kim@foo.com')], [linkedOnce, other], { me: ME, known: new Set(['r3']) });
  assert.deepEqual(r.linked.map((l) => l.reply.id), ['r2']);
  assert.equal(r.unmatched, 0);
  assert.deepEqual(matchAll(null, null), { linked: [], unmatched: 0 });
});

console.log('회신 더하기·완료');
t('applyReplies — 센 회신이 채운 키는 done(by = 보낸 주소, doneAt = 받은 때), 세지 않은 것은 키를 바꾸지 않는다', () => {
  const it = mkItem();
  const { linked } = matchAll([
    mail('r-kim', 'kim@foo.com', { receivedAt: '2026-10-11T00:00:00Z' }),
    mail('r-auto', 'lee@krs.co.kr', { subject: '자동 회신: 실적 자료 요청', conversationId: 'conv-sent-1' }),
  ], [it], { me: ME });
  const x = applyReplies(it, linked.map((l) => l.reply));
  assert.deepEqual(x.expect.map((e) => [e.key, e.state, e.by, e.doneAt]), [
    ['foo.com', 'done', 'kim@foo.com', '2026-10-11T00:00:00Z'], ['addr:lee@krs.co.kr', 'open', '', ''], ['bar.org', 'open', '', ''],
  ]);
  assert.deepEqual(x.status, { expected: 3, responded: 1, excluded: 0, done: false });
  assert.equal(x.replies.length, 2);
  assert.deepEqual(normalizeItem(x), x, '결과는 장부 꼴');
});
t('applyReplies — 같은 회사 두 번째 답은 by 를 바꾸지 않는다(먼저 답한 사람), 다 차면 완료', () => {
  let it = mkItem();
  it = applyReplies(it, [{ id: 'r2', from: A('choi@foo.com'), key: 'foo.com', receivedAt: '2026-10-12T00:00:00Z', kind: 'reply', score: 3, counted: true }]);
  it = applyReplies(it, [{ id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true }]);
  assert.deepEqual([it.expect[0].by, it.expect[0].doneAt], ['kim@foo.com', '2026-10-11T00:00:00Z'], '가장 먼저 받은 센 회신');
  it = applyReplies(it, [
    { id: 'r3', from: A('lee@krs.co.kr'), key: 'addr:lee@krs.co.kr', receivedAt: '2026-10-12T00:00:00Z', kind: 'reply', score: 2, counted: true },
    { id: 'r4', from: A('park@bar.org'), key: 'bar.org', receivedAt: '2026-10-13T00:00:00Z', kind: 'reply', score: 2, counted: true },
  ]);
  assert.deepEqual(it.status, { expected: 3, responded: 3, excluded: 0, done: true });
});
t('applyReplies — 이미 있는 id 는 다시 넣지 않고 있는 것(수동 표시)을 지킨다', () => {
  let it = mkItem();
  it = applyReplies(it, [{ id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true }]);
  it = setCounted(it, 'r1', false);
  assert.equal(it.expect[0].state, 'open');
  const again = applyReplies(it, [{ id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true }, { id: 'r1', kind: 'auto' }]);
  assert.equal(again.replies.length, 1);
  assert.deepEqual([again.replies[0].counted, again.replies[0].manual, again.expect[0].state], [false, true, 'open'], '사람이 뺀 것이 이긴다');
});
t('applyReplies — 수동 키: excluded·done 은 그대로, 수동 open 은 새로 센 회신이 오면만 done 으로 올라간다', () => {
  let it = mkItem();
  it = setExpect(it, 'bar.org', 'excluded');
  it = setExpect(it, 'addr:lee@krs.co.kr', 'done', { now: Date.parse('2026-10-14T00:00:00Z') });
  it = setExpect(it, 'foo.com', 'open');
  assert.deepEqual(it.status, { expected: 2, responded: 1, excluded: 1, done: false });
  it = applyReplies(it, [
    { id: 'p', from: A('park@bar.org'), key: 'bar.org', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true },
    { id: 'k', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-12T00:00:00Z', kind: 'reply', score: 3, counted: true },
  ]);
  assert.deepEqual(it.expect.map((e) => [e.key, e.state, e.manual, e.by]), [['foo.com', 'done', true, 'kim@foo.com'], ['addr:lee@krs.co.kr', 'done', true, ''], ['bar.org', 'excluded', true, '']]);
  assert.equal(it.expect[1].doneAt, '2026-10-14T00:00:00Z', '회신 없이 완료로 표시하면 그때');
  assert.equal(it.status.done, true);
  it = setExpect(it, 'foo.com', 'open');
  it = applyReplies(it, [{ id: 'auto', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-13T00:00:00Z', kind: 'auto', score: 3, counted: false }]);
  assert.equal(it.expect[0].state, 'open', '이미 있던 센 회신으로는 수동 open 을 되돌리지 않는다');
});

console.log('수동 조작');
t('setExpect — done/open/excluded(manual), 상태 다시 셈; done 은 센 회신이 있으면 그 사람·때; 모르는 키·상태는 그대로', () => {
  let it = applyReplies(mkItem(), [{ id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true }]);
  it = setExpect(it, 'foo.com', 'open');
  assert.deepEqual([it.expect[0].state, it.expect[0].manual, it.expect[0].by, it.status.responded], ['open', true, '', 0]);
  it = setExpect(it, 'FOO.COM', 'done', { now: 0 });
  assert.deepEqual([it.expect[0].state, it.expect[0].by, it.expect[0].doneAt], ['done', 'kim@foo.com', '2026-10-11T00:00:00Z']);
  it = setExpect(it, 'bar.org', 'excluded');
  it = setExpect(it, 'addr:lee@krs.co.kr', 'excluded');
  assert.deepEqual(it.status, { expected: 1, responded: 1, excluded: 2, done: true });
  assert.deepEqual(setExpect(it, 'nope.com', 'done'), it);
  assert.deepEqual(setExpect(it, 'foo.com', 'weird'), it);
});
t("setExpect 'auto'(덧붙임) — 수동 표시를 풀고 회신대로 다시 맞춘다", () => {
  let it = applyReplies(mkItem(), [{ id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true }]);
  it = setExpect(it, 'foo.com', 'excluded');
  it = setExpect(it, 'foo.com', 'auto');
  assert.deepEqual([it.expect[0].state, it.expect[0].manual, it.expect[0].by], ['done', false, 'kim@foo.com']);
  it = setExpect(setExpect(it, 'bar.org', 'done'), 'bar.org', 'auto');
  assert.deepEqual([it.expect[2].state, it.expect[2].manual], ['open', false]);
});
t('addExpect — 주소 하나를 받을 곳으로 더한다: 장부를 거쳐도 남고, 와 있던 그 사람의 답을 이으며, 다음 갱신이 보낸 때부터 다시 훑는다', () => {
  let it = { ...mkItem(), synced: true };
  it = applyReplies(it, matchAll([mail('r1', 'new@baz.com', { conversationId: 'conv-sent-1' })], [it], { me: ME }).linked.map((l) => l.reply));
  assert.deepEqual([it.replies[0].key, it.status.expected], [null, 3], '받는 사람에 없던 사람의 답은 대상 아님');
  const x = normalizeItem(addExpect(it, 'New@Baz.com', { now: Date.parse(at(SENT1, 90)) }));
  assert.deepEqual(x.expect.at(-1), { key: 'addr:new@baz.com', kind: 'address', label: 'new@baz.com', addresses: ['new@baz.com'], state: 'done', manual: false, doneAt: at(SENT1, 60), by: 'new@baz.com', addedAt: at(SENT1, 90) });
  assert.deepEqual([x.replies[0].key, x.replies[0].counted, x.synced, x.status.expected, x.status.responded], ['addr:new@baz.com', true, false, 4, 1]);
  assert.equal(addExpect(it, 'new@baz.com', { autoCount: false }).expect.at(-1).state, 'open', '수락을 기다리는 설정이면 세지 않는다');
  for (const bad of ['', '주소 아님', 'a@b', 'kim@foo.com', 'lee@krs.co.kr']) assert.equal(addExpect(it, bad), it, `그대로: ${bad}`);
});
t('addExpect — 자문: 반송된 주소를 제외하고 맞는 주소를 더하면 그 위원의 문건을 잇고, 제외한 곳의 알림·배정은 보지 않는다', () => {
  const people = [['wrong@uni.ac.kr', ['가', '나']], ['lee@corp.com', ['가']]];
  let it = normalizeItem({
    ...mkItem('c1', { to: people.map(([a]) => A(a)) }), synced: true, heldScan: true,
    expect: people.map(([a]) => ({ key: `addr:${a}`, addresses: [a], state: 'open' })), consult: { requestedAt: 1, assignments: people.map(([address, topics]) => ({ address, topics })) },
    replies: [{ id: 'n1', kind: 'ndr', via: 'block', key: 'addr:wrong@uni.ac.kr', from: 'postmaster@mx.uni.ac.kr', subject: 'Delivery failure', receivedAt: at(SENT1, 1) }],
  });
  assert.equal(heldOpen(it).length, 1);
  it = normalizeItem(addExpect(setExpect(it, 'addr:wrong@uni.ac.kr', 'excluded'), 'right@uni.ac.kr', { now: Date.parse(at(SENT1, 30)) }));
  assert.deepEqual(it.consult.assignments.at(-1), { address: 'right@uni.ac.kr', topics: ['가', '나'] });
  assert.deepEqual(liveAssignments(it).map((a) => a.address), ['lee@corp.com', 'right@uni.ac.kr']);
  assert.deepEqual([heldOpen(it).length, it.synced, it.status.expected, it.status.excluded], [0, false, 2, 1]);
  // 더한 뒤의 반송은 새 주소에, 더하기 전에 온 것(다시 훑다가 찾은 것)은 제외한 옛 주소에 선다
  const bounce = { ...mail('n2', 'postmaster@mx.uni.ac.kr', { subject: 'Delivery failure', conversationId: '' }), via: 'block' };
  assert.deepEqual(matchAll([bounce], [it], { me: ME }).linked.map((l) => [l.reply.kind, l.reply.key]), [['ndr', 'addr:right@uni.ac.kr']]);
  assert.deepEqual(matchAll([{ ...bounce, receivedAt: at(SENT1, 20) }], [it], { me: ME }).linked.map((l) => l.reply.key), ['addr:wrong@uni.ac.kr']);
  assert.deepEqual(matchAll([mail('r1', 'right@uni.ac.kr')], [it], { me: ME }).linked.map((l) => [l.reply.key, l.reply.counted]), [['addr:right@uni.ac.kr', true]]);
  // 같은 도메인의 제외한 위원이 없으면 이 메일의 문건 모두
  assert.deepEqual(addExpect(it, 'park@other.org').consult.assignments.at(-1).topics, ['가', '나']);
});
t('linkReply — 후보를 키에 이으면 세고 reply 가 되며 키가 done; 모르는 키·없는 회신은 그대로', () => {
  let it = mkItem();
  it = applyReplies(it, matchAll([mail('c1', 'park@bar.org', { subject: '실적 자료 요청 건 질문' })], [it], { me: ME }).linked.map((l) => l.reply));
  assert.deepEqual([it.replies[0].kind, it.expect[2].state], ['candidate', 'open']);
  const x = linkReply(it, 'c1', 'bar.org');
  assert.deepEqual([x.replies[0].kind, x.replies[0].key, x.replies[0].counted, x.replies[0].manual], ['reply', 'bar.org', true, true]);
  assert.deepEqual([x.expect[2].state, x.expect[2].by, x.status.responded], ['done', 'park@bar.org', 1]);
  assert.deepEqual(linkReply(it, 'c1', 'nope.com'), it);
  assert.deepEqual(linkReply(it, 'zz', 'bar.org'), it);
  const y = linkReply(setExpect(it, 'bar.org', 'open'), 'c1', 'bar.org');
  assert.equal(y.expect[2].state, 'done', '사람이 이은 것은 수동 open 키도 채운다');
});
t('unlinkReply — 회신은 남고 키·세기만 지운다; 그 키의 유일한 센 회신이면 수동 아닌 키는 다시 open, 수동 done 은 그대로', () => {
  let it = applyReplies(mkItem(), [
    { id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true },
    { id: 'r2', from: A('park@bar.org'), key: 'bar.org', receivedAt: '2026-10-11T00:00:00Z', kind: 'reply', score: 3, counted: true },
    { id: 'r3', from: A('choi@bar.org'), key: 'bar.org', receivedAt: '2026-10-12T00:00:00Z', kind: 'reply', score: 3, counted: true },
  ]);
  it = unlinkReply(it, 'r1');
  assert.deepEqual([it.replies.length, it.replies[0].key, it.replies[0].counted, it.replies[0].manual], [3, null, false, true]);
  assert.deepEqual([it.expect[0].state, it.expect[0].by, it.expect[0].doneAt], ['open', '', '']);
  it = unlinkReply(it, 'r2');
  assert.deepEqual([it.expect[2].state, it.expect[2].by], ['done', 'choi@bar.org'], '남은 센 회신이 있으면 그대로(그 사람으로)');
  it = setExpect(it, 'bar.org', 'done');
  it = unlinkReply(it, 'r3');
  assert.equal(it.expect[2].state, 'done', '수동 done 은 내려가지 않는다');
  assert.deepEqual(unlinkReply(it, 'zz'), it);
});
t('setCounted — 자동 회신을 "세기" 하면 보낸 사람으로 키를 찾아 done, "빼기" 하면 다시 open; 후보를 세면 reply', () => {
  let it = mkItem();
  it = applyReplies(it, matchAll([
    mail('auto', 'lee@krs.co.kr', { subject: '자동 회신: 실적 자료 요청', conversationId: 'conv-sent-1' }),
    mail('cand', 'park@bar.org', { subject: '실적 자료 요청 건 질문' }),
    mail('ndr', 'MicrosoftExchange329e71ec88ae4615bbc36ab6ce41109e@krs.co.kr', { subject: '배달 못 함: 실적 자료 요청', conversationId: 'conv-sent-1' }),
  ], [it], { me: ME }).linked.map((l) => l.reply));
  it = setCounted(it, 'auto', true);
  assert.deepEqual([it.replies[0].kind, it.replies[0].counted, it.replies[0].manual, it.expect[1].state], ['auto', true, true, 'done']);
  it = setCounted(it, 'auto', false);
  assert.deepEqual([it.replies[0].counted, it.replies[0].key, it.expect[1].state], [false, 'addr:lee@krs.co.kr', 'open'], '키는 남기고 세기만 뺀다');
  it = setCounted(it, 'cand', true);
  assert.deepEqual([it.replies[1].kind, it.expect[2].state], ['reply', 'done']);
  it = setCounted(it, 'ndr', true);
  assert.deepEqual([it.replies[2].counted, it.replies[2].key], [true, null], '키를 못 찾으면 세도 채우는 키가 없다');
  assert.deepEqual(it.status, { expected: 3, responded: 1, excluded: 0, done: false });
  assert.deepEqual(it.replies.map((r) => r.review), ['rejected', 'accepted', 'accepted'], '세기/빼기는 수락/거부와 같다');
});

console.log('확인(수락·거부)');
t('matchAll — 새 회신은 review pending; autoCount:false(설정 requireAccept) 면 사람의 답도 세지 않는다', () => {
  const it = mkItem();
  const mails = [mail('r-kim', A('kim@foo.com', '김'), { conversationId: 'conv-sent-1' }), mail('r-auto', 'lee@krs.co.kr', { subject: '자동 회신: 실적 자료 요청', conversationId: 'conv-sent-1' })];
  const on = matchAll(mails, [it], { me: ME }).linked.map((l) => [l.reply.id, l.reply.counted, l.reply.review, l.reply.reviewedAt]);
  assert.deepEqual(on, [['r-kim', true, 'pending', ''], ['r-auto', false, 'pending', '']]);
  const off = matchAll(mails, [it], { me: ME, autoCount: false }).linked.map((l) => [l.reply.id, l.reply.kind, l.reply.counted, l.reply.review]);
  assert.deepEqual(off, [['r-kim', 'reply', false, 'pending'], ['r-auto', 'auto', false, 'pending']], '갈래는 그대로, 세지만 않는다');
  const x = applyReplies(it, matchAll(mails, [it], { me: ME, autoCount: false }).linked.map((l) => l.reply));
  assert.deepEqual([x.expect[0].state, x.status.responded], ['open', 0], '수락 전에는 받을 곳이 기다림');
});
t('setReview — 수락은 세고(키 없으면 보낸 사람으로, 후보는 reply 로) 받을 곳 완료, 거부는 세지 않고 키는 남기며 받을 곳은 다시 기다림; reviewedAt 은 now; 모르는 상태·pending·없는 회신은 그대로', () => {
  let it = applyReplies(mkItem(), matchAll([
    mail('r-kim', A('kim@foo.com', '김'), { conversationId: 'conv-sent-1' }),
    mail('cand', 'park@bar.org', { subject: '실적 자료 요청 건 질문' }),
    mail('auto', 'lee@krs.co.kr', { subject: '자동 회신: 실적 자료 요청', conversationId: 'conv-sent-1' }),
  ], [mkItem()], { me: ME }).linked.map((l) => l.reply));
  const NOW = Date.parse('2026-10-15T05:00:00Z');
  it = setReview(it, 'r-kim', 'rejected', { now: NOW });
  const kim = it.replies.find((r) => r.id === 'r-kim');
  assert.deepEqual([kim.review, kim.reviewedAt, kim.counted, kim.manual, kim.key, it.expect[0].state, it.expect[0].by], ['rejected', '2026-10-15T05:00:00Z', false, true, 'foo.com', 'open', '']);
  it = setReview(it, 'r-kim', 'accepted', { now: NOW + MIN });
  assert.deepEqual([it.replies[0].review, it.replies[0].reviewedAt, it.replies[0].counted, it.expect[0].state, it.expect[0].by], ['accepted', '2026-10-15T05:01:00Z', true, 'done', 'kim@foo.com']);
  it = setReview(it, 'cand', 'accepted');
  assert.deepEqual([it.replies[1].kind, it.replies[1].review, it.replies[1].reviewedAt, it.expect[2].state], ['reply', 'accepted', '', 'done'], '후보를 수락하면 reply, now 가 없으면 reviewedAt 은 빈 글');
  it = setReview(it, 'auto', 'accepted');
  assert.deepEqual([it.replies[2].kind, it.replies[2].counted, it.expect[1].state], ['auto', true, 'done'], '자동 회신도 수락하면 그 사람의 받을 곳이 완료');
  assert.deepEqual(it.status, { expected: 3, responded: 3, excluded: 0, done: true });
  assert.deepEqual(setReview(it, 'auto', 'pending'), it, 'pending 으로는 되돌리지 않는다(수락/거부로만 바꾼다)');
  assert.deepEqual(setReview(it, 'auto', 'nope'), it);
  assert.deepEqual(setReview(it, 'zz', 'accepted'), it);
  // 갱신이 같은 메일을 다시 내밀어도(이미 있는 id) 거부가 남는다.
  it = setReview(it, 'r-kim', 'rejected');
  const again = applyReplies(it, [{ ...it.replies[0], counted: true, manual: false, review: 'pending' }]);
  assert.deepEqual([again.replies[0].review, again.replies[0].counted, again.expect[0].state], ['rejected', false, 'open']);
});
t('linkReply — 사람이 이은 회신은 수락(reviewedAt 은 now)', () => {
  let it = applyReplies(mkItem(), [{ id: 'c', from: A('park@bar.org'), key: 'bar.org', receivedAt: '2026-10-11T00:00:00Z', kind: 'candidate', score: 1, counted: false }]);
  assert.equal(it.replies[0].review, 'pending');
  it = linkReply(it, 'c', 'bar.org', { now: Date.parse('2026-10-15T05:00:00Z') });
  assert.deepEqual([it.replies[0].review, it.replies[0].reviewedAt, it.replies[0].counted, it.expect[2].state], ['accepted', '2026-10-15T05:00:00Z', true, 'done']);
});

console.log('괄호 머리표 회신 — "[RE][원 제목]"(2026-12-17)');
/** 위원 한 명에게 따로 보낸 자문 메일(위원별 묶음의 한 통). */
const consultItem = () => normalizeItem({
  ...mkItem('cs1', { subject: '[서면 자문 요청] 주제 가 외 1건', to: [A('park@inst.re.kr')] }), synced: true,
  expect: [{ key: 'addr:park@inst.re.kr', addresses: ['park@inst.re.kr'], state: 'open' }],
  consult: { requestedAt: 1, assignments: [{ address: 'park@inst.re.kr', topics: ['가', '나'] }] },
});
/** 상대 웹메일이 대화를 새로 열고 제목 앞에 콜론 없는 [RE] 를 붙인 회신(ZIP 하나). */
const bracketReply = (id = 'kr1', extra = {}) => mail(id, 'park@inst.re.kr', { subject: '[RE][서면 자문 요청] 주제 가 외 1건', conversationId: 'conv-새-대화', hasAttachments: true, ...extra });
const ZIP = { id: 'z1', name: '위원.zip', contentType: 'application/zip', size: 10, isInline: false, stored: true };
t('matchAll — "[RE][원 제목]" 회신은 대화 id 가 달라도 같은 제목(점수 2)이라 세고, 그 위원은 서류 검사 대상(검사 전)', () => {
  const it = consultItem();
  const { linked } = matchAll([bracketReply()], [it], { me: ME });
  assert.deepEqual(linked.map((l) => [l.reply.kind, l.reply.score, l.reply.counted, l.reply.key]), [['reply', 2, true, 'addr:park@inst.re.kr']]);
  const x = applyReplies(it, linked.map((l) => ({ ...l.reply, attachments: [ZIP] })));
  assert.equal(x.expect[0].state, 'done');
  assert.deepEqual(consultPeople(x).map((p) => [p.address, p.received, p.rows.length, p.rows.every((r) => r.state === 'ready')]), [['park@inst.re.kr', 0, 6, true]]);
  assert.equal(consultStates(x).get('addr:park@inst.re.kr'), 'ready', '회신만으로 완료가 아니라 검사 전');
});
t('rescore — 옛 규칙으로 후보가 된 것(손대지 않은 것)만 회신으로 올려 센다; 수락을 기다리는 설정이면 세지 않는다', () => {
  const stored = { ...bracketReply(), kind: 'candidate', score: 1, counted: false, key: 'addr:park@inst.re.kr', manual: false, review: 'pending', attachments: [ZIP] };
  const it = applyReplies(consultItem(), [stored]);
  assert.deepEqual([it.replies[0].kind, it.expect[0].state, consultPeople(it)[0].rows[0].state], ['candidate', 'open', 'waiting'], '고치기 전 장부: 기다림·회신 대기');
  const x = rescore(it, { me: ME });
  assert.deepEqual([x.replies[0].kind, x.replies[0].score, x.replies[0].counted, x.replies[0].review, x.expect[0].state, x.expect[0].by], ['reply', 2, true, 'pending', 'done', 'park@inst.re.kr']);
  assert.equal(consultStates(x).get('addr:park@inst.re.kr'), 'ready');
  const wait = rescore(it, { me: ME, autoCount: false });
  assert.deepEqual([wait.replies[0].kind, wait.replies[0].counted, wait.expect[0].state], ['reply', false, 'open']);
  assert.equal(rescore(x, { me: ME }), x, '올릴 것이 없으면 같은 항목');
  for (const hand of [{ manual: true }, { review: 'rejected' }, { via: 'block' }]) {
    const y = applyReplies(consultItem(), [{ ...stored, ...hand }]);
    assert.equal(rescore(y, { me: ME }), y, `손댄 것·알림은 그대로: ${JSON.stringify(hand)}`);
  }
  const loose = applyReplies(consultItem(), [{ ...stored, subject: '[RE][서면 자문 요청] 주제 가 외 1건 — 질문' }]);
  assert.equal(rescore(loose, { me: ME }), loose, '제목이 같지 않은 후보는 그대로');
});
t('matchAll — 자문 위원이 첨부를 달아 보낸 메일은 제목·대화가 달라도 후보(세지 않음); 첨부가 없거나 위원이 아니거나 자동 응답·보내기 전이면 잇지 않는다(2026-12-20 한혁수)', () => {
  const it = consultItem();
  // 단체로 먼저 보낸 요청 메일에 답장으로 서류를 보냈다 — 메일 보안에 붙잡혔다 풀려 이 메일을 보낸 뒤에 들어왔다.
  const earlier = (id, extra = {}) => mail(id, 'park@inst.re.kr', { subject: 'Re: 한국선급 서면 자문 요청_ 가 외 1건', conversationId: 'conv-단체', hasAttachments: true, ...extra });
  const one = (m) => matchAll([m], [it], { me: ME }).linked.map((l) => [l.reply.kind, l.reply.score, l.reply.counted, l.reply.key, l.reply.review]);
  assert.deepEqual(one(earlier('e1')), [['candidate', 1, false, 'addr:park@inst.re.kr', 'pending']]);
  assert.deepEqual(one(earlier('e2', { hasAttachments: false })), [], '첨부가 없으면 잇지 않는다');
  assert.deepEqual(one(earlier('e3', { from: A('other@inst.re.kr') })), [], '위원이 아닌 사람');
  assert.deepEqual(one(earlier('e4', { subject: '자동 회신: 부재 중' })), [], '자동 응답');
  assert.deepEqual(one(earlier('e5', { receivedAt: at(SENT1, -10) })), [], '이 메일을 보내기 전에 받은 것');
  const plain = mkItem('p1', { subject: '실적 자료 요청' });
  assert.deepEqual(matchAll([mail('e6', 'park@bar.org', { subject: '다른 일', conversationId: 'conv-o', hasAttachments: true })], [plain], { me: ME }).linked, [], '자문이 아닌 메일은 전처럼');
  // 같은 위원이 열린 자문 둘에 있으면 제목·대화 없이 닿은 메일은 어느 자문의 것인지 몰라 잇지 않는다(2026-12-20 검토). 제목이 닿는 메일은 그대로 잇는다.
  const other = normalizeItem({ ...consultItem(), id: 'cs2', conversationId: 'conv-cs2', internetMessageId: '<cs2@krs.co.kr>', subject: '[서면 자문 요청] 주제 다', sentAt: at(SENT1, 5) });
  const both = matchAll([earlier('e7')], [it, other], { me: ME });
  assert.deepEqual([both.linked, both.unmatched], [[], 1]);
  assert.deepEqual(matchAll([bracketReply('kr9')], [it, other], { me: ME }).linked.map((l) => [l.itemId, l.reply.kind]), [[it.id, 'reply']], '제목이 닿으면 그 자문에');
  // 이 찾기 전에 훑은 자문은 보낸 때부터 한 번 더 훑는다(fileScan).
  assert.deepEqual([consultItem().synced, normalizeItem({ ...consultItem(), synced: true, heldScan: true }).synced,
    normalizeItem({ ...consultItem(), synced: true, heldScan: true, fileScan: true }).synced], [false, false, true]);
});

t('consultPeople — 닫은 자문은 판만 다른 앞선 결과를 그대로 보이고(다시 검사하지 않으므로), 열린 자문은 다시 검사할 차례(2026-12-20 검토)', () => {
  const base = applyReplies(consultItem(), matchAll([bracketReply()], [consultItem()], { me: ME }).linked.map((l) => ({ ...l.reply, attachments: [ZIP] })));
  const person = consultPeople(base)[0];
  const old = JSON.stringify([3, ...JSON.parse(person.stamp).slice(1)]);
  const checks = person.rows.map(() => ({ state: 'received', name: '위원.zip' }));
  const withReview = (it) => normalizeItem({ ...it, consult: { ...it.consult, review: { people: [{ address: person.address, stamp: old, checks, origins: [] }] } } });
  const open = consultPeople(withReview(base))[0];
  assert.deepEqual([open.result, open.received, open.stale], [null, 0, true]);
  const closed = consultPeople(withReview({ ...base, closed: true }))[0];
  assert.deepEqual([!!closed.result, closed.received, closed.stale], [true, person.rows.length, false]);
  const other = JSON.stringify([3, ['다른 건'], ...JSON.parse(person.stamp).slice(2)]);
  const moved = consultPeople(normalizeItem({ ...base, closed: true, consult: { ...base.consult, review: { people: [{ address: person.address, stamp: other, checks, origins: [] }] } } }))[0];
  assert.equal(moved.result, null, '판 말고도 다르면(배정 건이 바뀜) 닫았어도 보이지 않는다');
});

console.log('메일 더하기·받을 곳 고치기(2026-12-17)');
/** 같은 자문으로 뒤에 보낸 정정 안내 — 한 위원에게만 보냈다. */
const fixMail = (extra = {}) => ({
  id: 'fx1', subject: '[서면 자문 요청] 자문 일자 정정 안내', sentAt: at(SENT1, 120), conversationId: 'conv-fx1', internetMessageId: '<fx1@krs.co.kr>',
  to: [A('park@inst.re.kr', '박')], webLink: 'https://outlook/fx1', attachments: [], ...extra,
});
t('attachMail — 더한 메일에 온 회신(대화 id·같은 제목)도 이 항목의 받을 곳으로 세고, 더한 메일보다 먼저 받은 같은 대화의 글은 답이 아니다', () => {
  const it = normalizeItem(attachMail(consultItem(), fixMail(), { now: Date.parse(at(SENT1, 121)) }));
  assert.deepEqual(it.followups.map((f) => [f.id, f.subjectKey, f.to.map((a) => a.address)]), [['fx1', '[서면 자문 요청] 자문 일자 정정 안내', ['park@inst.re.kr']]]);
  assert.equal(it.synced, false, '다음 갱신이 보낸 때부터 다시 훑는다');
  const byConv = mail('k1', 'park@inst.re.kr', { subject: '확인했습니다', conversationId: 'conv-fx1', receivedAt: at(SENT1, 180) });
  const bySubject = mail('k2', 'park@inst.re.kr', { subject: '[RE][서면 자문 요청] 자문 일자 정정 안내', conversationId: 'conv-new', receivedAt: at(SENT1, 190) });
  const before = mail('k3', 'park@inst.re.kr', { subject: '먼저 쓴 글', conversationId: 'conv-fx1', receivedAt: at(SENT1, 100) });
  assert.equal(scoreOf(byConv, it, { me: ME }), 3);
  assert.equal(scoreOf(bySubject, it, { me: ME }), 2);
  assert.equal(scoreOf(before, it, { me: ME }), 0, '더한 메일을 보내기 전에 받은 글');
  assert.equal(scoreOf(mail('k4', 'other@inst.re.kr', { conversationId: 'conv-fx1', receivedAt: at(SENT1, 180) }), it, { me: ME }), 0, '자문은 위원 주소에서 온 것만');
  const { linked } = matchAll([byConv], [consultItem(), it].map((x, i) => ({ ...x, id: `i${i}` })), { me: ME });
  assert.equal(linked[0].itemId, 'i1');
  assert.equal(attachMail(it, fixMail()), it, '이미 더한 메일은 그대로');
  assert.equal(attachMail(it, { ...fixMail(), id: it.id }), it, '원 메일 자신은 그대로');
});
t('attachMail — 받을 곳에 없는 받는 사람은 세우지 않는다(fable·astra 와 정함 — addRecipients 를 켜면 일반 메일만 세운다)', () => {
  const it = mkItem();
  const extra = { id: 'fu1', subject: '실적 자료 요청 — 독촉', sentAt: at(SENT1, 60), conversationId: 'conv-fu1', to: [A('kim@foo.com'), A('new@baz.com')] };
  assert.equal(attachMail(it, extra).expect.length, it.expect.length);
  const on = attachMail(it, extra, { addRecipients: true, me: ME, now: Date.parse(at(SENT1, 61)) });
  assert.deepEqual(on.expect.slice(it.expect.length).map((e) => [e.key, e.addedAt]), [['baz.com', at(SENT1, 61)]]);
  assert.equal(attachMail(consultItem(), { ...extra, to: [A('new@baz.com')] }, { addRecipients: true }).expect.length, 1, '자문은 세우지 않는다');
});
t('attachMail — 따로 등록돼 있던 그 메일의 회신을 옮겨 오면 받을 곳으로 다시 잇는다(수락·거부는 그대로, 받을 곳에 없는 사람은 대상 아님)', () => {
  const r1 = { ...mail('m1', 'park@inst.re.kr', { conversationId: 'conv-fx1', receivedAt: at(SENT1, 200) }), key: 'park@inst.re.kr', kind: 'reply', counted: true, review: 'accepted', manual: true };
  const r2 = { ...mail('m2', 'stranger@x.com', { conversationId: 'conv-fx1', receivedAt: at(SENT1, 210) }), key: 'x.com', kind: 'reply', counted: true, review: 'pending' };
  const it = normalizeItem(attachMail(consultItem(), fixMail(), { replies: [r1, r2] }));
  assert.deepEqual(it.replies.map((r) => [r.id, r.key, r.counted, r.review]), [['m1', 'addr:park@inst.re.kr', true, 'accepted'], ['m2', null, false, 'pending']]);
  assert.equal(it.expect[0].state, 'done');
});
t('detachMail — 더한 메일 목록에서만 빼고 이어진 회신은 남는다', () => {
  const it = attachMail(consultItem(), fixMail(), { replies: [{ ...mail('m1', 'park@inst.re.kr', { receivedAt: at(SENT1, 200) }), key: 'addr:park@inst.re.kr', counted: true }] });
  const x = normalizeItem(detachMail(it, 'fx1'));
  assert.equal(x.followups, undefined);
  assert.deepEqual(x.replies.map((r) => r.id), ['m1']);
  assert.equal(detachMail(x, 'fx1'), x);
});
t('editExpect — 틀린 주소를 그 줄에서 한 번에 고친다: 키·주소·고침 전·더한 때, 옛 주소의 반송은 떼고, 문건은 새 주소가 잇고, 고친 주소의 답은 그 줄에', () => {
  const ndr = { ...mail('nd1', 'park@inst.re.kr', { subject: '배달 못 함', receivedAt: at(SENT1, 5) }), key: 'addr:park@inst.re.kr', via: 'block', kind: 'ndr' };
  const base = normalizeItem({ ...applyReplies(consultItem(), [ndr]), consult: { ...consultItem().consult, review: { people: [{ address: 'park@inst.re.kr', stamp: 's' }] } } });
  const x = normalizeItem(editExpect(base, 'addr:park@inst.re.kr', { changes: [{ address: 'Park2@Inst.re.kr' }], now: Date.parse(at(SENT1, 30)) }));
  assert.deepEqual(x.expect.map((e) => [e.key, e.addresses, e.fixedFrom, e.addedAt, e.state]), [['addr:park2@inst.re.kr', ['park2@inst.re.kr'], 'park@inst.re.kr', at(SENT1, 30), 'open']]);
  assert.equal(x.expect[0].label, 'park2@inst.re.kr', '이름이 주소였으면 새 주소');
  assert.equal(x.replies[0].key, null, '옛 주소의 메일 보안 알림은 그 줄에서 뗀다');
  assert.deepEqual(x.consult.assignments.find((a) => a.address === 'park2@inst.re.kr').topics, ['가', '나']);
  assert.deepEqual(liveAssignments(x).map((a) => a.address), ['park2@inst.re.kr'], '옛 주소는 제외한 것과 같다');
  assert.equal(x.consult.review.people[0].address, 'park2@inst.re.kr');
  assert.equal(x.synced, false);
  const answer = mail('ok1', 'park2@inst.re.kr', { subject: '[RE][서면 자문 요청] 주제 가 외 1건', conversationId: 'conv-new', receivedAt: at(SENT1, 60) });
  const { linked } = matchAll([answer], [x], { me: ME });
  assert.deepEqual(linked.map((l) => [l.reply.key, l.reply.counted]), [['addr:park2@inst.re.kr', true]], '고친 주소로 온 회신이 그 줄에');
  assert.equal(normalizeItem(applyReplies(x, linked.map((l) => l.reply))).expect[0].state, 'done');
  // 다른 줄에 있는 주소·주소 아닌 것은 그대로.
  assert.equal(editExpect(base, 'addr:park@inst.re.kr', { changes: [{ address: '주소 아님' }] }), base);
});
t('editExpect — 이름만 고치면 named(자문 카드의 성명보다 먼저), 비우면 받는 사람 이름으로 되돌린다', () => {
  const it = mkItem();
  const x = normalizeItem(editExpect(it, 'addr:lee@krs.co.kr', { label: '  이 과장 ' }));
  assert.deepEqual([x.expect.find((e) => e.key === 'addr:lee@krs.co.kr').label, x.expect.find((e) => e.key === 'addr:lee@krs.co.kr').named], ['이 과장', true]);
  const y = normalizeItem(editExpect(x, 'addr:lee@krs.co.kr', { label: '' }));
  assert.deepEqual([y.expect.find((e) => e.key === 'addr:lee@krs.co.kr').label, y.expect.find((e) => e.key === 'addr:lee@krs.co.kr').named], ['이', undefined]);
  assert.equal(editExpect(it, 'nope', { label: 'x' }), it);
});
t('editExpect — 도메인 줄: 같은 회사 주소는 키 그대로 주소만, 주소가 여럿인 줄의 다른 도메인 주소는 그 주소만 새 줄로', () => {
  const it = mkItem();
  const same = normalizeItem(editExpect(it, 'foo.com', { changes: [{ from: 'choi@foo.com', address: 'choi2@foo.com' }] }));
  assert.deepEqual(same.expect.find((e) => e.key === 'foo.com').addresses, ['kim@foo.com', 'choi2@foo.com']);
  const split = normalizeItem(editExpect(it, 'foo.com', { changes: [{ from: 'choi@foo.com', address: 'choi@zap.com' }], now: 0 }));
  assert.deepEqual(split.expect.filter((e) => ['foo.com', 'zap.com'].includes(e.key)).map((e) => [e.key, e.addresses, e.fixedFrom || '']), [['foo.com', ['kim@foo.com'], ''], ['zap.com', ['choi@zap.com'], 'choi@foo.com']]);
  const one = normalizeItem(editExpect(it, 'bar.org', { changes: [{ address: 'park@bar.com' }] }));
  assert.deepEqual(one.expect.filter((e) => e.fixedFrom).map((e) => [e.key, e.label, e.kind]), [['bar.com', 'bar.com', 'domain']]);
});
t('relatedOf — 받는 사람이 받을 곳과 겹치거나 제목이 닿으면(같은 [머리표] 포함) 후보 앞으로', () => {
  const it = consultItem();
  assert.deepEqual(relatedOf(fixMail(), it), { people: 1, subject: 1, score: 3 });
  assert.equal(relatedOf({ subject: 'RE: [서면 자문 요청] 주제 가 외 1건', to: [] }, it).subject, 2);
  assert.equal(relatedOf({ subject: '회의록', to: [A('x@y.com')] }, it).score, 0);
});
t('mayMatch — 메일 보안 알림의 원 제목이 더한 메일의 제목과 닿아도 본문을 받아 본다', () => {
  const it = attachMail(mkItem(), { id: 'fu2', subject: '실적 자료 추가 안내', sentAt: at(SENT1, 10), to: [A('kim@foo.com')] });
  assert.equal(mayMatch({ subject: '실적 자료 추가 안내 [인증 요청] 본 메일은' }, [it]), true);
  assert.equal(mayMatch({ subject: '실적 자료 추가 안내 [인증 요청] 본 메일은' }, [mkItem()]), false);
});

console.log('내가 뒤에 보낸 회신(2026-12-18 — 보이기만, 세지 않는다)');
/** 보낸 편지함의 메일(MailFull 꼴) — 나에게서, 받는 사람 to. */
const sentMail = (id, to, extra = {}) => ({
  id, subject: 'RE: 실적 자료 요청', from: A(ME, '나'), to: to.map((a) => (typeof a === 'string' ? A(a) : a)), cc: [], sentAt: at(SENT1, 120), receivedAt: at(SENT1, 120),
  conversationId: 'conv-sent-1', internetMessageId: `<${id}@krs.co.kr>`, hasAttachments: false, isDraft: false, webLink: 'https://outlook/s/' + id, ...extra,
});
t('sentKeysOf — 받는 사람(To)마다 받을 곳 키(도메인·주소 키, 고친 곳은 고침 전 주소로도), 참조·나·받을 곳에 없는 사람은 빠진다', () => {
  const it = mkItem();
  assert.deepEqual(sentKeysOf(sentMail('m', ['choi@foo.com', 'lee@krs.co.kr', 'x@other.com', ME], { cc: [A('park@bar.org')] }), it), ['foo.com', 'addr:lee@krs.co.kr']);
  assert.deepEqual(sentKeysOf(sentMail('m', ['new@foo.com']), it), ['foo.com'], '도메인 키는 같은 회사의 다른 주소도');
  const fixed = editExpect(it, 'addr:lee@krs.co.kr', { changes: [{ from: 'lee@krs.co.kr', address: 'lee2@krs.co.kr' }], now: Date.parse(at(SENT1, 30)) });
  assert.deepEqual(sentKeysOf(sentMail('m', ['lee@krs.co.kr']), fixed), ['addr:lee2@krs.co.kr'], '고침 전 주소로 보낸 것도 그 줄');
  const consult = { ...mkItem(), consult: { assignments: [] } };
  assert.deepEqual(sentKeysOf(sentMail('m', ['new@foo.com', 'kim@foo.com']), consult), [], '자문은 주소가 같은 위원만(도메인 키가 없다 — 위원은 주소 키)');
});
t('sentScoreOf — 같은 대화(원 메일·더한 메일·받을 곳의 회신) 3, 머리표 뗀 제목이 같거나 품으면 2, 원 메일보다 늦지 않으면 0', () => {
  let it = mkItem();
  it = applyReplies(it, [{ id: 'r1', from: A('kim@foo.com'), key: 'foo.com', receivedAt: at(SENT1, 60), subject: 'RE: 실적 자료 요청', conversationId: 'conv-kim', kind: 'reply', counted: true }]);
  assert.equal(sentScoreOf(sentMail('m', ['kim@foo.com']), it), 3, '원 메일의 대화');
  assert.equal(sentScoreOf(sentMail('m', ['kim@foo.com'], { conversationId: 'conv-kim', subject: '자료 더 부탁드립니다' }), it), 3, '받을 곳의 회신에 내가 답한 것(제목이 달라도)');
  assert.equal(sentScoreOf(sentMail('m', ['kim@foo.com'], { conversationId: 'new', subject: '[외부] 실적 자료 요청 — 추가 서류' }), it), 2, '제목이 원 제목을 품는다');
  assert.equal(sentScoreOf(sentMail('m', ['kim@foo.com'], { conversationId: 'new', subject: '다음 주 회의' }), it), 0, '관계없는 메일');
  assert.equal(sentScoreOf(sentMail('m', ['kim@foo.com'], { sentAt: SENT1 }), it), 0, '원 메일과 같은 때(그 메일 자신이거나 앞선 메일)');
  assert.equal(sentScoreOf(sentMail('m', ['kim@foo.com'], { sentAt: at(SENT1, -5) }), it), 0, '원 메일보다 앞선 메일');
});
t('matchSent — 받을 곳의 사람에게 원 메일 뒤에 보낸, 이 항목과 닿는 메일만 잇는다; 원 메일·더한 메일·이미 잇은 것·임시보관·관계없는 것은 빼고, 세지 않는다', () => {
  let it = mkItem();
  it = attachMail(it, { id: 'fu1', subject: '실적 자료 요청 — 일정 정정', sentAt: at(SENT1, 90), to: [A('kim@foo.com')], conversationId: 'conv-fu1' }, { now: Date.parse(at(SENT1, 90)) });
  const before = JSON.stringify([it.expect, it.status]);
  const mails = [
    sentMail('m1', ['kim@foo.com']),                                            // 같은 대화로 김에게 — 잇는다
    sentMail('m2', ['kim@foo.com'], { conversationId: 'z', subject: '점심 약속' }),  // 관계없는 제목 — 버림
    sentMail('m3', ['x@other.com']),                                            // 받을 곳이 없는 사람 — 버림
    sentMail('m4', ['kim@foo.com'], { sentAt: at(SENT1, -60) }),                  // 원 메일보다 앞 — 버림
    sentMail('sent-1', ['kim@foo.com']),                                        // 원 메일 자신
    sentMail('fu1', ['kim@foo.com']),                                           // 더한 메일 — 더한 메일 칸에 따로 있다
    sentMail('m5', ['lee@krs.co.kr'], { isDraft: true }),                       // 임시보관
    sentMail('m6', ['park@bar.org'], { conversationId: 'z', subject: 'RE: RE: 실적 자료 요청' }), // 제목으로 — 잇는다
    sentMail('m1', ['kim@foo.com']),                                            // 같은 id 두 번
  ];
  const found = matchSent(mails, [it], { known: ['m9'] });
  assert.deepEqual(found.map((f) => [f.itemId, f.sent.id]), [['sent-1', 'm1'], ['sent-1', 'm6']]);
  assert.deepEqual(Object.keys(found[0].sent).sort(), ['cc', 'conversationId', 'hasAttachments', 'id', 'sentAt', 'subject', 'to', 'webLink'].sort(), '장부 꼴(normalizeSentReply) — 본문은 장부에 두지 않는다');
  const next = applySent(it, found.map((f) => f.sent));
  assert.deepEqual(next.sentReplies.map((s) => s.id), ['m1', 'm6']);
  assert.equal(JSON.stringify([next.expect, next.status]), before, '받을 곳 상태·수는 그대로(세지 않는다)');
  assert.equal(applySent(next, [found[0].sent]), next, '이미 있는 것은 더하지 않는다(같은 item)');
  assert.deepEqual(matchSent(mails, [next]).map((f) => f.sent.id), [], '이미 잇은 것은 다시 잇지 않는다');
  // 나중에 메일 더하기로 그 메일을 더하면 더한 메일 쪽에만 남는다(같은 메일을 두 곳에 두지 않는다).
  const moved = attachMail(next, { id: 'm1', subject: 'RE: 실적 자료 요청', sentAt: at(SENT1, 120), to: [A('kim@foo.com')] }, { now: Date.parse(at(SENT1, 200)) });
  assert.deepEqual([moved.followups.map((f) => f.id), moved.sentReplies.map((s) => s.id)], [['fu1', 'm1'], ['m6']]);
  assert.deepEqual(normalizeItem({ ...next, followups: [...next.followups, { id: 'm6', sentAt: at(SENT1, 120) }] }).sentReplies.map((s) => s.id), ['m1'], '장부를 읽을 때도 더한 메일과 겹친 것은 뺀다');
});
t('matchSent — 같은 사람이 여러 항목의 받을 곳이면 그 사람 몫은 한 항목에만(점수 높은 것, 같으면 그 전에 가장 늦게 보낸 항목); 여러 사람에게 간 메일은 사람마다', () => {
  const old = mkItem('old');
  const fresh = mkItem('new', { sentAt: at(SENT1, 60) });
  const solo = newItem({ id: 'solo', subject: '실적 자료 요청', from: A(ME), to: [A('park@bar.org')], sentAt: at(SENT1, 30), conversationId: 'conv-solo' }, null, { me: ME });
  // 제목으로만 닿는 메일(대화 id 다름) — kim 은 old·new 둘 다의 받을 곳: 늦게 보낸 new 가 이긴다. park 은 셋 모두 — new 가 이긴다.
  const m = sentMail('m', ['kim@foo.com', 'park@bar.org'], { conversationId: 'z' });
  assert.deepEqual(matchSent([m], [old, fresh, solo]).map((f) => f.itemId), ['new']);
  // 대화 id 가 old 의 것이면 old 가 이긴다(점수 3).
  assert.deepEqual(matchSent([{ ...m, conversationId: 'conv-old' }], [old, fresh, solo]).map((f) => f.itemId), ['old']);
  // solo 의 대화로 park 에게, kim 에게도 — park 몫은 solo, kim 몫은 new.
  assert.deepEqual(matchSent([{ ...m, conversationId: 'conv-solo' }], [old, fresh, solo]).map((f) => f.itemId).sort(), ['new', 'solo']);
});

console.log(`\n${pass} passed`);
