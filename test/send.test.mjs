// 여비계산서 증빙 송부의 규칙(src/send.js)과 Teams MCP 확인(src/teams.js) — 언제 보내는지, 어느 길로, 무슨 글로, 최근 과제·계정.
import assert from 'node:assert/strict';
import { sendGate, sendable, heldNote, channelOf, teamsWhy, wantOf, wantOfLabel, WAYS, pushRecent, pdfName, sendTitle, sendLines, sendNames, evidenceCount, RECENT_MAX, projectChoices, adminOf, choiceOf, adminHit, accountText } from '../src/send.js';
import { teamsState, teamsSendFile, rpcReply, FILE_TOOL, TEAMS_MCP_URL } from '../src/teams.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };

const TRIP = { seq: '145580', from: '2026-09-09', to: '2026-09-10', location: '경기도 고양시 킨텍스' };
const DAY = { seq: '145600', from: '2026-09-23', to: '2026-09-23', location: '서울 본사' };
const pre = (done) => ({ phase: 'pre', done, label: `사전정산 ${done ? '완료' : '작성'}` });
const post = (done) => ({ phase: 'post', done, label: `사후정산 ${done ? '완료' : '작성'}` });
const KEPT = [{ label: '항공기 증명', name: '오는편.pdf' }, { label: '숙박 증빙', name: '호텔.jpg' }, { label: '숙박 증빙', name: '예약.pdf' }];
const gate = (o) => { const g = sendGate(o); return [g.ready, g.staged, g.kind, g.why]; };

console.log('언제 보낼 수 있는가');
t('숙박도 비행기도 없으면(당일) 사전정산을 마친 뒤 당일증빙이 있을 때 보낸다', () => {
  assert.deepEqual(gate({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [KEPT[0]] }), [true, true, 'day', '']);
  assert.deepEqual(gate({ trip: DAY, stage: pre(false), need: { needed: false }, kept: [KEPT[0]] }), [false, false, 'day', '사전정산이 완료된 뒤에 보냅니다']);
  assert.deepEqual(gate({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [] }), [false, true, 'day', '당일증빙(출장지에서 결제한 영수증이나 기차·버스표)을 넣어 주세요']);
});
// 2026-10-05 사용자 지정: "출장 기간동안의 내용이 아니면 … 문서보관에 알림표지 하고 확정 해주기 전까지는 보내기 해도 같이 보내지 말고"
t('출장 기간과 안 맞아 알림 표시(warn)가 붙은 증빙은 확정하기 전에는 보내는 것에 들지 않는다 — 무엇이 빠지는지 한 줄로 말하고, 당일증빙으로도 치지 않는다', () => {
  const held = { label: '당일출장 증명', name: '늦은점심.png', warn: '결제일(9/15)이 출장 기간(9/9) 밖입니다' };
  assert.deepEqual(sendable([KEPT[0], held, KEPT[1]]), [KEPT[1], KEPT[0]], '알림 표시가 붙은 것은 빠지고, 남은 것은 뱃지 차례(숙박비 → 항공권 → 현지)로 모인다(2026-11-20 사용자 지정)');
  assert.deepEqual([sendable(null), heldNote(KEPT), heldNote(null)], [[], '', '']);
  assert.equal(heldNote([KEPT[0], held, { ...held, name: '제주.png' }]), '출장 기간과 안 맞아 확정하지 않은 증빙 2장은 보내지 않습니다 — 늦은점심.png · 제주.png');
  assert.deepEqual(gate({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [held] }), [false, true, 'day', '당일증빙(출장지에서 결제한 영수증이나 기차·버스표)을 넣어 주세요']);
  assert.deepEqual(gate({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [held, KEPT[0]] }), [true, true, 'day', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: post(true), need: null, kept: [held] }), [true, true, 'after', ''], '숙박·비행기 출장은 여비계산서만이라도 나간다');
});
t('숙박했거나 비행기를 탔으면 사후정산이 완료된 뒤에 보낸다 — 아직이면 송부 칸은 열리고, 보내기가 사후정산을 저장·확정부터 한다(settle)', () => {
  const settle = (o) => sendGate(o).settle;
  assert.deepEqual(gate({ trip: TRIP, stage: pre(false), need: { needed: true }, kept: KEPT }), [false, false, 'after', '사전정산을 완료한 뒤에 사후정산을 저장하고 보냅니다']);
  assert.deepEqual(gate({ trip: TRIP, stage: pre(true), need: { needed: true }, kept: KEPT }), [true, true, 'after', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: post(false), need: { needed: true }, kept: KEPT }), [true, true, 'after', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: post(true), need: { needed: true }, kept: KEPT }), [true, true, 'after', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: post(true), need: null, kept: KEPT }), [true, true, 'after', ''],
    '사후정산이 완료됐으면 사전정산의 교통편을 못 읽었어도 단계는 됐다');
  assert.deepEqual([pre(false), pre(true), post(false), post(true)].map((stage) => settle({ trip: TRIP, stage, need: { needed: true }, kept: KEPT })), [false, true, true, false],
    '사전정산을 완료한 뒤부터 사후정산을 완료하기 전까지만 저장·확정이 남아 있다');
  assert.equal(settle({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [KEPT[0]] }), false, '당일 출장에는 사후정산이 없다');
});
t('숙박·비행기 출장은 보관한 증빙이 없어도 보낸다 — 여비계산서만 나간다(2026-10-04 사용자 지정: "작성할게 없으면 그걸 보내면 됨"). 당일 출장은 당일증빙이 있어야 한다', () => {
  assert.deepEqual(gate({ trip: TRIP, stage: pre(true), need: { needed: true }, kept: [] }), [true, true, 'after', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: post(false), need: { needed: true }, kept: [] }), [true, true, 'after', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: post(true), need: null, kept: [] }), [true, true, 'after', '']);
  assert.deepEqual(gate({ trip: TRIP, stage: pre(false), need: { needed: true }, kept: [] }), [false, false, 'after', '사전정산을 완료한 뒤에 사후정산을 저장하고 보냅니다'],
    '사전정산을 완료하기 전에는 그래도 못 보낸다');
  assert.deepEqual(gate({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [] }), [false, true, 'day', '당일증빙(출장지에서 결제한 영수증이나 기차·버스표)을 넣어 주세요']);
});
t('완료한 사후정산을 다시 작성하는 중이면(reopen) 완료하기 전처럼 저장·확정이 남아 있다(2026-10-04 사용자 지정) — 당일 출장에는 해당 없다', () => {
  const settle = (o) => sendGate(o).settle;
  assert.deepEqual([false, true].map((reopen) => settle({ trip: TRIP, stage: post(true), need: { needed: true }, kept: KEPT, reopen })), [false, true]);
  assert.deepEqual(gate({ trip: TRIP, stage: post(true), need: { needed: true }, kept: [], reopen: true }), [true, true, 'after', '']);
  assert.equal(settle({ trip: DAY, stage: pre(true), need: { needed: false }, kept: [KEPT[0]], reopen: true }), false);
});
t('여비계산서가 없거나 사전정산의 교통편을 아직 못 읽었으면 까닭을 말한다', () => {
  assert.deepEqual(gate({ trip: null, stage: null, need: null, kept: KEPT }), [false, false, '', '여비계산서가 있어야 보낼 수 있습니다']);
  assert.deepEqual(gate({ trip: DAY, stage: pre(true), need: null, kept: KEPT }), [false, false, '', '사전정산의 교통편을 확인하는 중입니다']);
});

console.log('어느 길로 보내는가');
t('Teams MCP 가 닿고 파일을 보낼 수 있으면 Teams, 아니면 쪽지 — 닿는데 파일 도구가 없으면 까닭을 적는다', () => {
  assert.deepEqual(channelOf({ up: true, canSendFile: true }), { channel: 'teams', label: 'Teams', note: '' });
  assert.deepEqual(channelOf({ up: false, canSendFile: false }), { channel: 'memo', label: '쪽지', note: '' });
  assert.deepEqual(channelOf(null), { channel: 'memo', label: '쪽지', note: '' });
  assert.match(channelOf({ up: true, canSendFile: false }).note, /Teams MCP 는 연결돼 있지만 파일을 보내는 도구가 없어 쪽지로 보냅니다/);
});
t('보내는 길은 고를 수 있다(2026-10-04 사용자 지정) — 쪽지를 고르면 Teams MCP 가 닿아도 쪽지, Teams 를 고르면 닿을 때만 Teams 다', () => {
  const UP = { up: true, canSendFile: true };
  const DOWN = { up: false, canSendFile: false };
  assert.deepEqual(WAYS, [{ channel: 'teams', label: 'Teams' }, { channel: 'memo', label: '쪽지' }]);
  assert.deepEqual(channelOf(UP, 'memo'), { channel: 'memo', label: '쪽지', note: '' }, '고른 쪽지에는 까닭을 적지 않는다');
  assert.deepEqual([channelOf(UP, 'teams').channel, channelOf(UP, '').channel], ['teams', 'teams']);
  assert.deepEqual([channelOf(DOWN, 'teams').channel, channelOf(null, 'teams').channel, channelOf(DOWN, 'memo').channel], ['memo', 'memo', 'memo'], 'Teams 를 골랐어도 닿지 않으면 쪽지다');
  assert.match(channelOf({ up: true, canSendFile: false }, 'teams').note, /파일을 보내는 도구가 없어 쪽지로 보냅니다/);
  assert.deepEqual(['teams', 'memo', '', 'mail', undefined, null].map(wantOf), ['teams', 'memo', '', '', '', ''], '모르는 값은 고르지 않은 것이다');
});
t('Teams 로 못 가는 까닭 — 아직 못 봤다 · 연결돼 있지 않다 · 파일을 보내는 도구가 없다. 갈 수 있으면 빈 글이다', () => {
  assert.equal(teamsWhy(null), 'Teams MCP 가 닿는지 확인하는 중입니다');
  assert.equal(teamsWhy({ up: false, canSendFile: false }), 'Teams MCP 가 연결돼 있지 않습니다');
  assert.equal(teamsWhy({ up: true, canSendFile: false }), 'Teams MCP 는 연결돼 있지만 파일을 보내는 도구가 없습니다');
  assert.equal(teamsWhy({ up: true, canSendFile: true }), '');
});

console.log('최근에 쓴 과제·계정');
t('쓴 것이 맨 앞으로 오고, 같은 것은 하나만, 세 개까지 남는다(2026-10-04 사용자 지정 — 이전에 보낸 곳은 세 줄쯤)', () => {
  let list = [];
  for (const a of ['A', 'B', 'C', 'D', 'E', 'F', 'B']) list = pushRecent(list, a);
  assert.deepEqual(list, ['B', 'F', 'E']);
  assert.equal(RECENT_MAX, 3);
  assert.deepEqual(['Teams', '쪽지', '메일', undefined].map(wantOfLabel), ['teams', 'memo', '', ''], '보낸 기록에 적힌 길의 이름을 길로 읽는다');
  assert.deepEqual(pushRecent(['A'], ''), ['A'], '빈 값은 넣지 않는다');
  assert.deepEqual(pushRecent([{ id: 'kim', name: '옛 이름' }, { id: 'lee' }], { id: 'kim', name: '김' }, (p) => p.id), [{ id: 'kim', name: '김' }, { id: 'lee' }]);
});

console.log('보내는 글');
t('PDF 이름과 증빙 수', () => {
  assert.equal(pdfName({ trip: TRIP, me: '김거화' }), '여비증빙_145580_김거화.pdf');
  assert.equal(pdfName({ trip: TRIP, me: '' }), '여비증빙_145580.pdf');
  assert.equal(evidenceCount(KEPT), '항공기 증명 1장 · 숙박 증빙 2장');
});
t('제목과 본문 — 과제·계정, 출장자, 기간·출장지, 목적, 계산서 번호와 단계, 첨부', () => {
  assert.equal(sendTitle({ account: 'RND-2026-01', me: '김거화', trip: TRIP }), '[여비 증빙] RND-2026-01 · 김거화 9/9~9/10 경기도 고양시 킨텍스');
  assert.equal(sendTitle({ account: '일반관리비', me: '김거화', trip: DAY }), '[여비 증빙] 일반관리비 · 김거화 9/23 서울 본사');
  assert.deepEqual(sendLines({ account: 'RND-2026-01', me: '김거화', trip: TRIP, stage: post(true), reason: 'K-Battery Show 참석', kept: KEPT, file: '여비증빙_145580_김거화.pdf' }), [
    '여비계산서와 증빙을 보냅니다.', '과제·계정: RND-2026-01', '출장자: 김거화', '출장: 2026-09-09 ~ 2026-09-10 · 경기도 고양시 킨텍스', '목적: K-Battery Show 참석',
    '여비계산서: 145580 (사후정산 완료)', '첨부: 여비증빙_145580_김거화.pdf — 여비계산서 1부 · 항공기 증명 1장 · 숙박 증빙 2장',
    // 묶은 PDF 에 든 증빙을 준 차례대로, 보낼 때의 이름(sendNames)으로 한 줄씩 — 읽은 기록이 없으면 넣은 이름 그대로다(2026-11-20).
    '  · 오는편.pdf', '  · 호텔.jpg', '  · 예약.pdf',
  ]);
  assert.equal(sendLines({ account: 'A', me: '', trip: DAY, stage: pre(true), kept: [KEPT[0]], file: 'f.pdf' })[3], '출장: 2026-09-23 · 서울 본사');
  const bare = sendLines({ account: 'A', me: '김거화', trip: TRIP, stage: post(true), kept: [], file: 'f.pdf' });
  assert.deepEqual([bare[0], bare.at(-1)], ['여비계산서를 보냅니다.', '첨부: f.pdf — 여비계산서 1부'], '보관한 증빙이 없으면 여비계산서만 나간다고 적는다');
});
// 2026-11-20 사용자 지정: "올릴때 파일 이름은 그대로 두고 쪽지나 팀즈로 보낼때.. 이름을 변경해줘"
t('보낼 때의 증빙 이름(sendNames) — 읽은 기록이 있으면 종류_이용일(뱃지대로), 겹치면 (2), 기록이 없으면 넣은 이름 그대로', () => {
  const hotel = { name: 'image.png', label: '숙박 증빙', record: { docType: 'lodging_receipt', checkIn: '2026-09-09' } };
  const hotel2 = { name: 'image (2).png', label: '숙박 증빙', record: { docType: 'lodging_receipt', checkIn: '2026-09-09' } };
  const card = { name: '카드.png', label: '출장지 영수증', kind: 'lodging', record: { docType: 'other_receipt', payDate: '2026-09-10' } };
  const ticket = { name: 'eticket.PDF', label: '항공기 증명', record: { docType: 'flight_ticket', flightDate: '2026-09-10' } };
  assert.deepEqual(sendNames([hotel, hotel2, card, ticket, KEPT[1]]),
    ['숙박비_2026-09-09.png', '숙박비_2026-09-09 (2).png', '숙박비_2026-09-10.png', '항공권_2026-09-10.pdf', '호텔.jpg'], '뱃지(kind)를 바꾼 것은 그 종류의 이름이다');
  assert.deepEqual([sendNames(null), sendNames([KEPT[0], KEPT[0]])], [[], ['오는편.pdf', '오는편 (2).pdf']]);
  // 보관함의 이름은 바뀌지 않는다 — 이름만 따로 돌려준다.
  assert.equal(hotel.name, 'image.png');
});

console.log('Teams MCP 가 닿는가');
/** 가짜 MCP 서버. tools 를 주면 그 도구들을 내놓고, 안 주면 닿지 않는다. */
function fakeMcp(tools, calls = []) {
  return async (url, init) => {
    if (!tools) throw new TypeError('Failed to fetch');
    const msg = JSON.parse(init.body);
    calls.push({ url, method: msg.method, params: msg.params, session: init.headers['Mcp-Session-Id'] || '' });
    const reply = (result) => new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })}\n\n`,
      { status: 200, headers: { 'content-type': 'text/event-stream', 'mcp-session-id': 's-1' } });
    if (msg.method === 'initialize') return reply({ protocolVersion: '2025-03-26', capabilities: {} });
    if (msg.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (msg.method === 'tools/list') return reply({ tools: tools.map((name) => ({ name })) });
    if (msg.method === 'tools/call') return reply({ content: [{ type: 'text', text: JSON.stringify({ success: true, message_id: 'm-9' }) }] });
    return new Response('', { status: 404 });
  };
}
t('답은 JSON 한 덩이로도, SSE 의 data 줄로도 온다', () => {
  assert.deepEqual(rpcReply('{"jsonrpc":"2.0","id":2,"result":{"a":1}}', 2).result, { a: 1 });
  assert.deepEqual(rpcReply('event: message\ndata: {"jsonrpc":"2.0","id":3,"result":{"b":2}}\n\n', 3).result, { b: 2 });
  assert.equal(rpcReply('event: message\ndata: {"id":1}\n', 9), null);
});
await ta('서버가 없으면 닿지 않는다고 답한다(던지지 않는다)', async () => {
  const s = await teamsState({ fetchFn: fakeMcp(null) });
  assert.deepEqual([s.up, s.canSendFile, s.tools], [false, false, []]);
  assert.match(s.error, /Failed to fetch/);
});
await ta('지금의 Teams MCP(글만 보내는 도구)는 닿아도 파일을 못 보낸다 — 쪽지로 간다', async () => {
  const calls = [];
  const s = await teamsState({ fetchFn: fakeMcp(['handler_teams_send_chat_message', 'handler_teams_list_chats'], calls) });
  assert.deepEqual([s.up, s.canSendFile, s.tools.length], [true, false, 2]);
  assert.deepEqual(calls.map((c) => [c.url, c.method, c.session]), [[TEAMS_MCP_URL, 'initialize', ''], [TEAMS_MCP_URL, 'notifications/initialized', 's-1'], [TEAMS_MCP_URL, 'tools/list', 's-1']]);
  assert.equal(channelOf(s).channel, 'memo');
  await assert.rejects(teamsSendFile({ email: 'a@krs.co.kr', html: '<p>x</p>', file: { name: 'a.pdf', bytes: new Uint8Array([1]) } },
    { fetchFn: fakeMcp(['handler_teams_send_chat_message']) }), /파일을 보내는 도구가 없습니다/);
});
await ta('파일을 보내는 도구가 있으면 Teams 로 — 받는 사람 메일, 글(HTML), 파일 이름과 내용(base64)을 넘긴다', async () => {
  const calls = [];
  const fetchFn = fakeMcp(['handler_teams_send_chat_message', FILE_TOOL], calls);
  assert.equal(channelOf(await teamsState({ fetchFn })).channel, 'teams');
  const r = await teamsSendFile({ email: 'hong@krs.co.kr', html: '<p>글</p>', file: { name: '여비증빙_1.pdf', bytes: new Uint8Array([37, 80, 68, 70]) } }, { fetchFn });
  assert.equal(r.messageId, 'm-9');
  assert.deepEqual(calls.at(-1).params, { name: FILE_TOOL,
    arguments: { recipient_email: 'hong@krs.co.kr', content: '<p>글</p>', content_type: 'html', file_name: '여비증빙_1.pdf', file_base64: 'JVBERg==' } });
});
await ta('보내라고 한 뒤 답을 받지 못하면(60초를 넘김 · 도중에 끊김 · 읽지 못한 답) 이미 갔을 수 있다고 말한다 — 보내기 전에 끊긴 것과 서버가 거절한 것은 그대로 말한다', async () => {
  const msg = { email: 'hong@example.com', html: '<p>x</p>', file: { name: 'a.pdf', bytes: new Uint8Array([1]) } };
  /** method 를 부를 때만 answer 로 답하는 서버. */
  const server = (method, answer) => {
    const rest = fakeMcp([FILE_TOOL]);
    return (url, init) => { const m = JSON.parse(init.body); return m.method === method ? answer(m) : rest(url, init); };
  };
  const timeout = async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  const cut = async () => { throw new TypeError('Failed to fetch'); };
  const half = async () => new Response('event: message\ndata: {"jsonrpc":"2.0","id"', { status: 200, headers: { 'mcp-session-id': 's-1' } });
  const failed = async (fetchFn) => { try { await teamsSendFile(msg, { fetchFn }); } catch (e) { return e; } return assert.fail('던져야 한다'); };
  for (const answer of [timeout, cut, half]) {
    const e = await failed(server('tools/call', answer));
    assert.equal(e.unsure, true);
    assert.equal(e.message, 'Teams MCP 의 답을 받지 못했습니다 — 이미 보냈을 수 있습니다. Teams 채팅을 확인하고, 가지 않았을 때만 다시 보내 주세요.');
  }
  // 서버도 Teams 를 30초만 기다린다 — 글을 보내고 답을 못 받으면 올린 파일과 함께 이렇게 답한다(KR_MS365_mcp 의 send_chat_file).
  const says = (out) => server('tools/call', async (m) => Response.json({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: JSON.stringify({ success: false, ...out }) }] } }));
  const file = { name: 'a.pdf' };
  const lost = await failed(says({ error: 'API 요청 오류: TimeoutError', file }));
  assert.deepEqual([lost.unsure, lost.message], [true, 'Teams 의 답을 받지 못했습니다 — 이미 보냈을 수 있습니다. Teams 채팅을 확인하고, 가지 않았을 때만 다시 보내 주세요.']);
  for (const out of [{ error: 'API 요청 실패: 403', file }, { error: '받는 사람에게 파일 권한을 주지 못했습니다(메시지는 보내지 않았습니다).', file }, { error: 'API 요청 오류: TimeoutError' }]) {
    const e = await failed(says(out));
    assert.deepEqual([e.unsure, e.message], [undefined, out.error], '거절했거나 글을 보내기 전에 끊긴 것은 그대로 실패다');
  }
  assert.ok(!(await failed(server('tools/list', timeout))).unsure, '보내라고 하기 전에 끊긴 것은 가지 않았다');
  const refused = await failed(server('tools/call', async (m) => Response.json({ jsonrpc: '2.0', id: m.id, result: { isError: true, content: [{ type: 'text', text: '받는 사람을 찾지 못했습니다' }] } })));
  assert.deepEqual([refused.unsure, refused.message], [undefined, '받는 사람을 찾지 못했습니다']);
  const down = await failed(server('tools/call', async () => new Response('', { status: 400 })));
  assert.deepEqual([down.unsure, down.message], [undefined, 'Teams MCP 가 HTTP 400 로 답했습니다']);
});

console.log('과제·계정을 R&D 과제에서 고르기(2026-11-03 사용자 지정)');
t('고를 것은 과제의 약자(없으면 과제명)이고, 설명은 과제명과 행정 담당이다 — 이름 없는 과제·같은 약자는 한 번만', () => {
  const projects = [
    { alias: 'SSCB', name: '선박용 직류 차단기', support: [{ name: '김연구', role: '연구지원' }, { name: '홍길동', role: '행정 담당' }] },
    { alias: '', name: 'MVDC 실증', support: [{ name: '이지원', role: '' }] },
    { alias: 'sscb', name: '다른 과제', support: [] },
    { alias: '', name: '', support: [] },
  ];
  assert.deepEqual(projectChoices(projects), [
    { value: 'SSCB', name: '선박용 직류 차단기', label: '선박용 직류 차단기 · 행정 홍길동', admin: { name: '홍길동', role: '행정 담당' } },
    { value: 'MVDC 실증', name: 'MVDC 실증', label: '행정 이지원', admin: { name: '이지원', role: '' } },
  ]);
  // 보내는 글의 과제·계정 — 약자를 골랐으면 전체 이름을 같이 적는다(2026-11-20 사용자 지정: "과제 계정을 넣으면 full 이름을 넣어주도록").
  const all = projectChoices(projects);
  assert.deepEqual([accountText(all, 'SSCB'), accountText(all, ' sscb '), accountText(all, 'MVDC 실증'), accountText(all, '일반관리비'), accountText(all, '')],
    ['SSCB (선박용 직류 차단기)', 'sscb (선박용 직류 차단기)', 'MVDC 실증', '일반관리비', '']);
  assert.deepEqual([adminOf({ support: [] }), adminOf(null)], [null, null]);
  const choices = projectChoices(projects);
  assert.deepEqual([choiceOf(choices, ' sscb ')?.value, choiceOf(choices, 'MVDC실증')?.value, choiceOf(choices, '일반관리비'), choiceOf(choices, '')], ['SSCB', 'MVDC 실증', null, null]);
  const hong = { id: 'hong', name: '홍길동' };
  assert.deepEqual(adminHit([hong, { id: 'hongs', name: '홍사랑' }], { name: '홍길동' }), hong, '이름이 꼭 같은 사람이 하나면 그 사람');
  assert.equal(adminHit([hong, { id: 'hong2', name: '홍길동' }], { name: '홍길동' }), null, '동명이인이면 사람이 고른다');
  assert.equal(adminHit([], { name: '홍길동' }), null);
});

console.log(`\n통과 ${pass}건`);
