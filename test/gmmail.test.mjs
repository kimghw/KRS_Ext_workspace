// 자문 요청 메일(2026-12-14 사용자 지정: "여기서 자문 요청 메일을 보낼 수 있도록 해줘, 준비되면 템플릿이랑, 고정 파일을 제공하도록 할게" · 같은 날 틀·붙여넣기·여러 주제·
// "자문 내역 으로 두고, 메일 그리고 공문작성 탭을 각각") — src/gmmail.js(주소 뽑기·틀 채우기·보내기 전 검사·고정 첨부 경로·Outlook MCP mail_send·메일 탭 설정·로컬 다리의 root) ·
// 틀 자리의 꼴(join·first·numbered·or 칸) · 생성기의 mail.yaml 검사(tools/gen-gongmun.mjs) · 메일 탭 패널(gmmailbox.js — jsdom, 진짜 디스패처와 gongmun.mail 실행기를 지나 보낸다).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import {
  addrsOf, emailsIn, consultMailAssignments, composeMail, mailBody, mailTemplateProblem, mailProblems, leftMarks, attachPaths, sendOutlookMail, outlookSettings, bridgeRoot, MAIL_KINDS, mailOf, ccText, SEND_TOOL,
  attachProblems, stashFiles, dropStash, sendTimeout, MAIL_FILE_MAX, MAIL_TOTAL_MAX, MAIL_FILES_MAX, saveOutlookDraft, DRAFT_TOOL, consultMailPeople, consultMailText, ONE_TABLE_HEADING,
} from '../src/gmmail.js';
import { compose } from '../src/gongmun.js';
import { buildZip, readZip } from '../src/zip.js';
import { readRecipe, checkRecipe } from '../tools/gen-gongmun.mjs';
import { RECIPE } from '../src/gmrecipe.js';
import { ACTIONS } from '../actions/spec.js';
import { createDispatcher } from '../actions/dispatch.js';
import { registerGongmun } from '../actions/runners/gongmun.js';

let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };

const DRAFT = { subject: 'MVDC 반도체 차단기 절연 설계 검토', expert: '홍길동', affiliation: '부산대학교 전기공학과 교수', from: '2026-11-12', to: '2026-11-12',
  method: '대면', place: '부산 KR 본사 회의실', fee: 500000, purpose: '차단기 절연 설계의 타당성 검증', reason: '', account: '' };
const CTX = { me: '김거화', preset: { dept: '연구본부 수소전기추진연구팀' }, project: { name: 'MVDC 차단기 개발', alias: '차단기 과제' }, today: '2026-12-14' };

console.log('틀과 주소');
t('메일 틀이 있는 갈래는 자문뿐 — 레시피 consult/mail.yaml(사용자가 정한 틀이라 임시 틀 아님, 고정 첨부는 사용자가 준 양식 하나 — 2026-12-14 "메일 보낼때는 항상 이 파일도 같이 첨부")', () => {
  assert.deepEqual(MAIL_KINDS, ['consult']);
  assert.equal(mailOf('purchase'), null);
  const m = mailOf('consult');
  assert.equal(m.draft, false);
  assert.equal(m.bodyType, 'text');
  assert.deepEqual([m.cc, m.files.map((f) => f.name)], [[], ['자문비_지급서류_및_전문가_이력서.docx']]);
  assert.equal(ccText('consult'), '');
});
t('addrsOf — 붙여 넣은 메일 목록(Outlook 주소 줄·엑셀 열·이름이 섞인 글·mailto:)에서 주소만, 같은 주소는 한 번, 이름은 버리고 @ 가 있는데 주소가 아닌 조각만 bad', () => {
  assert.deepEqual(addrsOf('홍길동 <hong@pusan.ac.kr>; "Kim, J" <kim@x.org>; 이영희(KAIST) yh.lee@kaist.ac.kr\n박\tpark@snu.ac.kr\tsnu\nHONG@pusan.ac.kr, mailto:a@b.co, 틀린@주소, a@b'),
    { list: ['hong@pusan.ac.kr', 'kim@x.org', 'yh.lee@kaist.ac.kr', 'park@snu.ac.kr', 'a@b.co'], bad: ['틀린@주소', 'a@b'] });
  assert.deepEqual(addrsOf(''), { list: [], bad: [] });
  assert.deepEqual(addrsOf('그냥이름 참조사람'), { list: [], bad: [] });
  assert.deepEqual(emailsIn('a@b.co.kr.'), ['a@b.co.kr']);
});
t('composeMail — 수신자 제위·유선 요청 말·자문 주제·일자·방식(장소)·제출 자료 네 가지, 공문 틀과 같은 자리로 채운다. 빈 칸은 [이름] 으로 남고 missing 에 선다', () => {
  const c = composeMail('consult', DRAFT, CTX);
  assert.equal(c.subject, '[자문 요청] MVDC 반도체 차단기 절연 설계 검토');
  assert.match(c.body, /^수신자 제위\n/);
  assert.ok(!c.body.includes('홍길동'), '받는 사람 이름은 넣지 않는다');
  assert.match(c.body, /한국선급 수소전기추진연구팀 김거화입니다\.\n유선으로 말씀드린 바와 같이 자문을 요청드립니다\./);
  assert.match(c.body, /1\. 자문 주제\n {3}\[자문1\] MVDC 반도체 차단기 절연 설계 검토\n2\. 자문 일자: 2026\. 11\. 12\. \(1일\)\n3\. 자문 방식 및 비용: 면담 \(부산 KR 본사 회의실\)\n/);
  assert.match(c.body, /\[작성 및 회신 방법\]\n- 담당하신 문건별 자문의견서와 자문비 지급에 필요한 서류\(전문가 이력서, 신분증 사본, 통장 사본, 개인정보 동의서\)를 함께 제출/);
  assert.doesNotMatch(c.body, /통합본 사용|서면자문료|1건당/);
  assert.match(c.body, /김거화 드림$/);
  assert.deepEqual(c.missing, []);
  const empty = composeMail('consult', {}, { me: '김거화', preset: {}, project: null, today: '2026-12-14' });
  assert.ok(empty.missing.includes('자문주제요약') && empty.missing.includes('자문방식장소'), empty.missing.join(','));
  assert.match(mailProblems({ ...empty, to: 'a@b.co' }).join(), /읽은 내용 탭에서 자문 주제를 입력하거나 자문 파일 탭에 보고서를 추가/);
  assert.equal(composeMail('purchase', DRAFT, CTX), null);
});
t('이전 메일에서 복사한 ZIP·양식 목록은 실제 첨부로 바꾸고, 직접 쓴 번호와 인사는 보존한다', () => {
  const body = '인사\n[첨부파일 목록]\n1) 예전 파일.zip\n   검토 대상 문서 2개 · 자문의견서 양식 1개\n2) 자문의견서 양식 — A.hwp\n1) 별도 안내\n김기안 드림';
  const c = composeMail('consult', DRAFT, { ...CTX, extras: [{ name: '신규.pdf' }], edits: { body } });
  assert.match(c.body, /인사\n\[첨부파일 목록\]\n1\) 자문대상1 — 신규\.pdf\n2\) 자문료 지급 서류 — .*\.docx\n1\) 별도 안내\n김기안 드림/);
  assert.equal(mailBody(c.body, '', 'text', c.attachmentList).body, c.body);
  assert.equal(mailBody(c.body, '').body, c.body);
  assert.equal(mailBody('', '', 'text', c.attachmentList).body, '');
});
t('저장한 자문 메일은 예전 제출 안내만 갱신하고 직접 고친 번호·일자·자문료·안내는 유지한다', () => {
  const before = '2. 자문 일자: 12월 14일~18일\n3. 자문 방식 및 비용: 별도 안내한 교통비 20만원은 제외합니다.\n\n';
  const after = '\n① 전문가 이력서\n② 개인정보동의서\n\n추가 질문은 회신 부탁드립니다.';
  const saved = before + '아울러 아래 자료를 함께 제출하여 주시기 바랍니다.' + after;
  const expected = before + '아울러 자문의견서와 함께 아래 자료를 제출하여 주시기 바랍니다.' + after;
  const render = (body) => composeMail('consult', DRAFT, { ...CTX, edits: { body } }).body;
  assert.equal(render(saved), expected);
  assert.equal(render(expected), expected);
  const custom = before + '별도 양식에 작성하여 회신해 주세요.' + after;
  assert.equal(render(custom), custom);
});
t('자문 주제 여러 건 — 메일 본문은 줄마다 번호, 제목은 첫 주제 외 n건, 공문은 제목마다 - 로 나열한다(빈 줄은 뺀다)', () => {
  const many = { ...DRAFT, subject: '절연 설계 검토\n냉각 구조 검토\n\n 시험 절차 검토 ' };
  const c = composeMail('consult', many, CTX);
  assert.equal(c.subject, '[자문 요청] 절연 설계 검토 외 2건');
  assert.match(c.body, /1\. 자문 주제\n {3}\[자문1\] 절연 설계 검토\n {3}\[자문2\] 냉각 구조 검토\n {3}\[자문3\] 시험 절차 검토\n2\. 자문 일자/);
  assert.match(compose('consult', many, CTX).body, /자문주제 :\n {8}- 절연 설계 검토\n {8}- 냉각 구조 검토\n {8}- 시험 절차 검토\n {4}\(2\) 자문일자/);
});
t('주제를 따로 적지 않은 서면 자문은 건별 내역과 보고서로 제목을 짓고 본문에서는 배정표로 주제 목록을 대체한다', () => {
  const cases = [
    { name: '김가', report: '[자문1] 본문 - 화재 위험성 평가.pdf' },
    { name: '김나', report: '[자문1] 본문 - 화재 위험성 평가.pdf' },
    { name: '김가', topic: '소화 설비 검토', report: '보고서 B' },
  ];
  const draft = { ...DRAFT, subject: '  ', from: '2026-12-14', to: '2026-12-18', method: '서면', cases };
  const c = composeMail('consult', draft, CTX);
  assert.equal(c.subject, '[서면 자문 요청] 화재 위험성 평가 외 1건');
  assert.match(c.body, /유선으로 말씀드린 바와 같이 서면 자문을 요청드립니다\./);
  assert.match(c.body, /1\. 자문 주제\n\{검토요청문건표\}\n2\. 자문 일자: 2026\. 12\. 14\. ~ 2026\. 12\. 18\. \(5일\)\n3\. 자문 방식 및 비용: 서면\(1건당 20만원\)\n/);
  assert.doesNotMatch(c.body, /화재 위험성 평가|소화 설비 검토|보고서 B|회의실|\[자문주제/);
  assert.deepEqual(c.missing, []);
  assert.equal(draft.subject, '  ');
  assert.equal(composeMail('consult', { ...draft, subject: '직접 입력' }, CTX).subject, '[서면 자문 요청] 직접 입력');
});
t('예전 자문 건의 문서 번호와 직접 적은 주제 번호를 유지한다', () => {
  const cases = [{ name: '가위원', report: '[자문4] 본문 - 시험보고서.pdf' }, { name: '가위원', report: '일반보고서.pdf' }];
  const mail = composeMail('consult', { ...DRAFT, cases, subject: '' }, CTX);
  assert.match(mail.body, /1\. 자문 주제\n\{검토요청문건표\}\n2\. 자문 일자/);
  assert.match(mail.table, /\[자문4\] 시험보고서<br>\[자문1\] 일반보고서/);
  const manual = composeMail('consult', { ...DRAFT, subject: '[자문3] 주제 A\n주제 B' }, CTX);
  assert.match(manual.body, /자문 주제\n   \[자문3\] 주제 A\n   \[자문1\] 주제 B/);
});
t('자문 방식 줄 — 대면은 면담, 서면·온라인은 그대로 표시한다. 둘 다 비면 빈 자리', () => {
  assert.match(composeMail('consult', { ...DRAFT, place: '' }, CTX).body, /3\. 자문 방식 및 비용: 면담\n/);
  assert.match(composeMail('consult', { ...DRAFT, method: '서면', place: '서면' }, CTX).body, /3\. 자문 방식 및 비용: 서면\(1건당 20만원\)\n/);
  assert.match(composeMail('consult', { ...DRAFT, method: '서면', place: '' }, CTX).body, /3\. 자문 방식 및 비용: 서면\(1건당 20만원\)\n/);
  assert.match(composeMail('consult', { ...DRAFT, method: '', place: '서면' }, CTX).subject, /^\[서면 자문 요청\]/);
  const online = composeMail('consult', { ...DRAFT, method: '온라인', place: '서면' }, CTX);
  assert.doesNotMatch(online.subject + online.body, /서면/);
  assert.match(online.body, /3\. 자문 방식 및 비용: 온라인\n/);
  assert.match(composeMail('consult', { ...DRAFT, method: '온라인', place: '' }, CTX).body, /3\. 자문 방식 및 비용: 온라인\n/);
  const none = composeMail('consult', { ...DRAFT, method: '', place: '' }, CTX);
  assert.deepEqual(none.missing, ['자문방식장소']);
});
t('mailProblems — 받는 사람·주소 꼴·제목·본문·남은 빈 자리를 막는다. 제목의 [자문 요청] 같은 글은 빈 자리가 아니다. 사람이 고쳐 채운 자리는 빠진다', () => {
  const c = composeMail('consult', DRAFT, CTX);
  assert.deepEqual(mailProblems({ to: 'h@u.ac.kr', subject: c.subject, body: c.body, missing: c.missing }), []);
  assert.deepEqual(mailProblems({ to: '홍길동', cc: 'x@y', subject: ' ', body: '', missing: [] }),
    ['받는 사람 메일 주소', '참조의 "x@y" 는 메일 주소가 아닙니다', '제목', '본문']);
  const e = composeMail('consult', { ...DRAFT, method: '', place: '' }, CTX);
  assert.deepEqual(leftMarks(e.missing, e.subject, e.body), ['자문방식장소']);
  assert.match(mailProblems({ to: 'h@u.ac.kr', subject: e.subject, body: e.body, missing: e.missing }).join(), /빈 자리 \[자문방식장소\]/);
  assert.deepEqual(mailProblems({ to: 'h@u.ac.kr', subject: e.subject, body: e.body.replace('[자문방식장소]', '서면'), missing: e.missing }), []);
  assert.match(mailProblems({ to: 'h@u.ac.kr', ...c, body: '[자문주제목록]' }).join(), /빈 자리 \[자문주제목록\]/);
});
t('한 통에 여러 위원 — 자문 일자가 비었는데 몇 명만 회신 기한이 있으면 기한이 빈 위원을 이름으로 막는다. 자문 일자가 있거나 그 위원을 빼면 보낸다. 본문에 적은 날짜는 덮지 않는다', () => {
  const experts = [
    { name: '홍길동', email: 'a@example.com', replyBy: '2027-01-20', works: ['w1'] },
    { name: '이몽룡', email: 'b@example.com', works: ['w1'] },
    { name: '성춘향', email: 'c@example.com', works: ['w1'] },
  ];
  const ctx = { ...CTX, consult: { edited: true, experts, works: [{ id: 'w1', report: '절차.pdf' }], files: [] } };
  const blank = { ...DRAFT, from: '', to: '' };
  const hint = '자문위원 탭에서 회신 기한을 고르거나 읽은 내용 탭에서 자문 일자를 입력해 주세요';
  const check = (c, people = c.people, more = {}) => {
    const body = consultMailText(c, null, people);
    return { body, left: mailProblems({ to: people.flatMap((p) => p.to).join(', '), subject: c.subject, body, missing: c.missing, ...more }) };
  };
  const c = composeMail('consult', blank, ctx);
  const all = check(c);
  assert.match(all.body, /\n2\. 회신 기한: 홍길동 2027\. 1\. 20\. · 이몽룡 \[회신기한\] · 성춘향 \[회신기한\]\n/);
  assert.deepEqual(all.left, ['이몽룡·성춘향 — 빈 자리 [회신기한] — ' + hint]);
  assert.deepEqual(c.missing, ['회신기한'], '템플릿 미리보기도 아직 입력하지 않은 항목으로 센다');
  assert.deepEqual(check(c, c.people, { draft: true }).left, [], '임시저장은 자리를 비워도 된다');
  // 받는 사람 칸에 남은 위원만 본다 — 기한이 있는 한 명이면 지금처럼, 없는 한 명이면 자문 일자가 빈 자리다.
  const one = check(c, [c.people[0]]);
  assert.match(one.body, /\n2\. 회신 기한: 2027\. 1\. 20\.\n/);
  assert.deepEqual(one.left, []);
  assert.deepEqual(check(c, [c.people[1]]).left, ['빈 자리 [자문기간] — 자문 칸을 채우거나 글을 고쳐 주세요']);
  // 다른 빈 자리는 지금 말로 따로 선다.
  assert.deepEqual(check(composeMail('consult', blank, { ...ctx, preset: {} }), c.people.slice(0, 2)).left,
    ['빈 자리 [부서] — 자문 칸을 채우거나 글을 고쳐 주세요', '이몽룡 — 빈 자리 [회신기한] — ' + hint]);
  // 직접 고친 본문·예전 양식에서도 같다.
  const edited = composeMail('consult', blank, { ...ctx, edits: { body: '안내\n2. 자문 일자: [자문기간]\n3. 자문 방식: 서면' } });
  assert.match(edited.body, /\n2\. 회신 기한: 홍길동 2027\. 1\. 20\. · 이몽룡 \[회신기한\] · 성춘향 \[회신기한\]\n/);
  assert.deepEqual(edited.missing, ['회신기한']);
  // 자문 일자가 있으면 기한을 정한 위원만 적고 그대로 보낸다. 모두 기한이 있으면 일자가 비어도 보낸다.
  const dated = check(composeMail('consult', DRAFT, ctx));
  assert.match(dated.body, /\n2\. 자문 일자: 2026\. 11\. 12\. \(1일\)\n[^]*\n회신 기한: 홍길동 2027\. 1\. 20\.\n/);
  assert.deepEqual(dated.left, []);
  // 본문에 날짜를 직접 적었으면 기한이 없는 위원에게는 그 날짜가 남고, 기한을 정한 위원의 것은 아래 줄에 선다.
  const written = (line, pick = (p) => p) => {
    const w = composeMail('consult', blank, { ...ctx, edits: { body: `안내\n${line}\n3. 자문 방식: 서면` } });
    const { body, left } = check(w, pick(w.people));
    assert.deepEqual(left, []);
    return body.slice(0, body.indexOf('\n3. 자문 방식'));
  };
  const reply = '2. 자문 일자: 12월 22일 오전 회신(일정 확인 부탁드립니다)';
  for (const line of [reply, '2. 회신 기한: 12월 28일 오전']) {
    assert.equal(written(line), `안내\n${line}\n회신 기한: 홍길동 2027. 1. 20.`);
    assert.equal(written(line, (p) => p.slice(1)), '안내\n' + line, '기한을 정한 위원이 없으면 적은 그대로');
  }
  assert.equal(written(reply, (p) => p.slice(0, 1)), '안내\n2. 자문 일자: 2027. 1. 20. 오전 회신(일정 확인 부탁드립니다)');
  for (const e of experts) e.replyBy ||= '2027-01-25';
  assert.equal(written(reply), '안내\n2. 자문 일자: 홍길동 2027. 1. 20. · 이몽룡 2027. 1. 25. · 성춘향 2027. 1. 25. 오전 회신(일정 확인 부탁드립니다)', '모두 정했으면 날짜만 바꾼다');
  const full = composeMail('consult', blank, ctx);
  assert.deepEqual([full.missing, check(full).left], [[], []]);
});
t('attachPaths — 저장소 위치 + 레시피의 저장소 안 경로, Windows 위치면 \\ 로 잇는다 · 위치를 모르는데 첨부가 있으면 던진다', () => {
  const files = [{ name: 'a.hwp', path: 'recipes/gongmun/x/files/a.hwp', size: 1 }];
  assert.deepEqual(attachPaths('E:\\dev\\kr_ext_workspace\\', files), [{ name: 'a.hwp', path: 'E:\\dev\\kr_ext_workspace\\recipes\\gongmun\\x\\files\\a.hwp' }]);
  assert.deepEqual(attachPaths('/home/me/ws', files), [{ name: 'a.hwp', path: '/home/me/ws/recipes/gongmun/x/files/a.hwp' }]);
  assert.deepEqual(attachPaths('', []), []);
  assert.throws(() => attachPaths('', files), (e) => e.kind === 'bridge');
});

console.log('Outlook MCP · 메일 탭 설정 · 로컬 다리');
/** MCP Streamable HTTP 를 흉내 내는 fetch — tools/call 의 답은 reply(args) 가 정한다. */
function fakeMcp({ tools = [SEND_TOOL], reply = () => ({ status: 'success', attachments: [] }), isError = false } = {}) {
  const calls = [];
  const fetchFn = async (url, init) => {
    const msg = JSON.parse(init.body);
    calls.push({ url, msg });
    const ok = (result) => new Response(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }), { status: 200, headers: { 'mcp-session-id': 's1', 'content-type': 'application/json' } });
    if (msg.method === 'initialize') return ok({ protocolVersion: '2025-03-26', capabilities: {} });
    if (msg.method === 'notifications/initialized') return new Response('', { status: 202 });
    if (msg.method === 'tools/list') return ok({ tools: tools.map((name) => ({ name })) });
    if (msg.method === 'tools/call') return ok({ isError, content: [{ type: 'text', text: JSON.stringify(reply(msg.params.arguments)) }] });
    throw new Error(`모르는 ${msg.method}`);
  };
  return { fetchFn, calls };
}
const MSG = { to: ['h@u.ac.kr'], cc: ['admin@krs.co.kr'], subject: '[자문 요청] 절연', body: '본문', bodyType: 'text', attachments: [{ name: 'a.hwp', path: 'E:\\ws\\a.hwp' }] };
await ta('임시저장은 mail_draft만 사용하고 도구 누락·로그인·저장 실패·초안 ID 누락에도 발송하지 않는다', async () => {
  assert.equal(DRAFT_TOOL, 'mail_draft');
  const absent = fakeMcp({ tools: [SEND_TOOL] });
  await assert.rejects(saveOutlookDraft(MSG, absent), (e) => e.kind === 'tool' && /mail_draft/.test(e.message));
  assert.ok(!absent.calls.some((c) => c.msg.method === 'tools/call'));
  for (const reply of [{ status: 'auth_required' }, { status: 'success' }, { status: 'error', error: '저장 실패' }]) {
    const mcp = fakeMcp({ tools: [SEND_TOOL, DRAFT_TOOL], reply: () => reply });
    await assert.rejects(saveOutlookDraft(MSG, mcp), (e) => e.kind === (reply.status === 'auth_required' ? 'auth' : 'draft'));
    assert.deepEqual(mcp.calls.filter((c) => c.msg.method === 'tools/call').map((c) => c.msg.params.name), ['mail_draft']);
  }
  const mcp = fakeMcp({ tools: [DRAFT_TOOL], reply: () => ({ status: 'success', draft_id: 'id-1' }) });
  const ok = await saveOutlookDraft(MSG, mcp);
  assert.equal(ok.draftId, 'id-1');
  assert.deepEqual(mcp.calls.at(-1).msg.params.arguments.to_recipients, MSG.to);
  assert.deepEqual(mcp.calls.at(-1).msg.params.arguments.cc_recipients, MSG.cc);
});
await ta('보내기 — mail_send 를 한 번 부르고(받는 사람·참조·제목·본문·본문 형식·첨부 경로·내 메일 주소), success 일 때만 됐다', async () => {
  const { fetchFn, calls } = fakeMcp({ reply: (a) => ({ status: 'success', to: a.to_recipients, attachments: ['a.hwp'] }) });
  const r = await sendOutlookMail(MSG, { url: 'http://localhost:5001/mcp', userEmail: 'me@krs.co.kr', fetchFn });
  assert.deepEqual(r, { ok: true, to: ['h@u.ac.kr'], cc: ['admin@krs.co.kr'], subject: '[자문 요청] 절연', attachments: ['a.hwp'] });
  const call = calls.find((c) => c.msg.method === 'tools/call').msg.params;
  assert.equal(call.name, 'mail_send');
  assert.deepEqual(call.arguments, { to_recipients: ['h@u.ac.kr'], subject: '[자문 요청] 절연', body: '본문', body_type: 'text', cc_recipients: ['admin@krs.co.kr'], attachments: ['E:\\ws\\a.hwp'], user_email: 'me@krs.co.kr' });
  assert.equal(calls.filter((c) => c.msg.method === 'tools/call').length, 1);
  // 참조·첨부·내 주소가 없으면 그 인자를 넣지 않는다.
  const two = fakeMcp();
  await sendOutlookMail({ ...MSG, cc: [], attachments: [] }, { fetchFn: two.fetchFn });
  assert.deepEqual(Object.keys(two.calls.find((c) => c.msg.method === 'tools/call').msg.params.arguments), ['to_recipients', 'subject', 'body', 'body_type']);
});
await ta('못 보내면 까닭의 갈래(kind)로 던진다 — 닿지 않음 down · 도구 없음 tool · 로그인 auth(로그인 주소) · 거절 send · isError', async () => {
  const kind = async (p) => { try { await p; } catch (e) { return [e.kind, e.message, e.authUrl]; } return assert.fail('던져야 한다'); };
  assert.equal((await kind(sendOutlookMail(MSG, { fetchFn: async () => { throw new TypeError('fetch failed'); } })))[0], 'down');
  assert.equal((await kind(sendOutlookMail(MSG, { fetchFn: fakeMcp({ tools: ['mail_query_url'] }).fetchFn })))[0], 'tool');
  assert.deepEqual(await kind(sendOutlookMail(MSG, { fetchFn: fakeMcp({ reply: () => ({ status: 'auth_required', auth_url: 'https://login/x' }) }).fetchFn })),
    ['auth', 'Outlook 로그인이 필요합니다 — 설정 › 연결의 Outlook MCP 연결 확인으로 로그인한 뒤 다시 보내세요', 'https://login/x']);
  const bad = await kind(sendOutlookMail(MSG, { fetchFn: fakeMcp({ reply: () => ({ status: 'error', error: '첨부파일이 3MB 초과 (직접 첨부 한도): a.hwp' }) }).fetchFn }));
  assert.deepEqual(bad.slice(0, 2), ['send', '메일을 보내지 못했습니다 — 첨부파일이 3MB 초과 (직접 첨부 한도): a.hwp']);
  assert.equal((await kind(sendOutlookMail(MSG, { fetchFn: fakeMcp({ isError: true }).fetchFn })))[0], 'send', 'isError 면 success 라도 됐다고 보지 않는다');
  assert.equal((await kind(sendOutlookMail({ ...MSG, to: [] }, { fetchFn: fakeMcp().fetchFn })))[0], 'send');
});
await ta('outlookSettings — 메일 탭 장부(mailtrackBook)의 mcpUrl·userEmail, 없으면 기본 주소와 빈 주소 · bridgeRoot — 다리의 root 작업, 옛 다리면 까닭과 함께 bridge', async () => {
  const store = (v) => ({ get: async () => v });
  assert.deepEqual(await outlookSettings(store({ mailtrackBook: { settings: { mcpUrl: ' http://localhost:5011/mcp ', userEmail: 'me@krs.co.kr' } } })), { url: 'http://localhost:5011/mcp', userEmail: 'me@krs.co.kr' });
  assert.deepEqual(await outlookSettings(store({})), { url: 'http://localhost:5001/mcp', userEmail: '' });
  const asked = [];
  const api = (r) => ({ runtime: { sendNativeMessage: async (host, m) => { asked.push([host, m]); return r; } } });
  assert.equal(await bridgeRoot(api({ ok: true, root: 'E:\\dev\\kr_ext_workspace' })), 'E:\\dev\\kr_ext_workspace');
  assert.deepEqual(asked, [['com.krs.meetingroom', { task: 'root' }]]);
  await assert.rejects(bridgeRoot(api({ ok: false, error: '알 수 없는 작업: root' })), (e) => e.kind === 'bridge' && /알 수 없는 작업: root/.test(e.message));
  await assert.rejects(bridgeRoot({}), (e) => e.kind === 'bridge');
  await assert.rejects(bridgeRoot({ runtime: { sendNativeMessage: async () => { throw new Error('Specified native messaging host not found.'); } } }), (e) => e.kind === 'bridge' && /not found/.test(e.message));
});

console.log('생성기의 mail.yaml 검사');
t('없는 자리·없는 파일·3MB 넘는 파일·경로가 든 이름·메일 주소가 아닌 참조·모르는 body_type·모르는 키·draft 의 형을 막는다', () => {
  const raw = readRecipe();
  assert.deepEqual(checkRecipe(raw), []);
  const consult = (r) => r.forms.flatMap((f) => f.purposes).find((p) => p.id === 'consult');
  const broken = structuredClone(raw);
  const p = consult(broken);
  p.mail = { ...p.mail, subject: '{자문위원님}', files: ['없는.hwp', '큰.pdf', '../x.pdf', '빈.txt'], cc: ['nope'], body_type: 'rtf', draft: 'yes', extra: 1 };
  p.mailFiles = { '큰.pdf': 4 * 1024 * 1024, '빈.txt': 0 };
  const errs = checkRecipe(broken).join('\n');
  for (const re of [/mail\.yaml subject: \{자문위원님\} 가 vars·공통 자리/, /없는\.hwp 가 files\/ 폴더에 없습니다/, /큰\.pdf 가 4\.0MB 입니다/, /\.\.\/x\.pdf — files\/ 안의 파일 이름만/,
    /빈\.txt 가 빈 파일입니다/, /mail\.yaml cc: nope 는 메일 주소가 아닙니다/, /body_type 은 text·html/, /draft 는 true·false/, /모르는 키 extra/]) assert.match(errs, re);
  const many = structuredClone(raw);
  const q = consult(many);
  q.mail = { ...q.mail, files: Array.from({ length: 21 }, (_, i) => `f${i}.pdf`) };
  q.mailFiles = Object.fromEntries(q.mail.files.map((n) => [n, 10]));
  assert.match(checkRecipe(many).join('\n'), /고정 첨부는 20개까지입니다/);
  const ok = structuredClone(raw);
  const r = consult(ok);
  r.mail = { ...r.mail, files: ['자문의뢰서.hwp'], cc: ['admin@krs.co.kr'] };
  r.mailFiles = { '자문의뢰서.hwp': 120000, '적지않은.pdf': 5 * 1024 * 1024 };
  assert.deepEqual(checkRecipe(ok), [], '폴더에 있어도 files 에 적지 않은 파일은 보지 않는다');
});
t('틀 자리의 or 는 me(내 이름)나 그 갈래의 칸이어야 하고, show 는 아는 꼴이어야 한다(join·first·numbered 를 더함)', () => {
  const raw = readRecipe();
  const p = raw.forms.flatMap((f) => f.purposes).find((x) => x.id === 'consult');
  p.body.vars.자문방식장소 = { ...p.body.vars.자문방식장소, or: 'nope' };
  p.body.vars.자문주제목록 = { ...p.body.vars.자문주제목록, show: 'bullets' };
  const errs = checkRecipe(raw).join('\n');
  assert.match(errs, /vars\.자문방식장소: or\(nope\)는 me\(내 이름\)나 칸\(key\)이어야 합니다/);
  assert.match(errs, /vars\.자문주제목록: 모르는 show bullets/);
});
t('생성물의 고정 첨부는 저장소 안의 경로·크기를 든다(레시피 폴더 위치에서) — 사용자가 준 양식 하나(전문가 이력서·자문료 지급 및 개인정보 동의서), Outlook 바로 첨부 한도 3MB 안', () => {
  const files = RECIPE.purposes.consult.mail.files;
  assert.deepEqual(files.map((f) => [f.name, f.path]), [['자문비_지급서류_및_전문가_이력서.docx', 'recipes/gongmun/research-form/forms/research_task/purposes/consult/files/자문비_지급서류_및_전문가_이력서.docx']]);
  const real = new URL('../' + files[0].path, import.meta.url);
  assert.ok(fs.existsSync(real), '고정 첨부 파일이 저장소에 있다');
  assert.equal(files[0].size, fs.statSync(real).size, '생성물의 크기가 파일과 같다 — 파일을 바꿨으면 생성기를 다시 돌린다');
  assert.ok(files[0].size > 0 && files[0].size <= 3 * 1024 * 1024);
});

console.log('메일 탭 패널(gmmailbox.js)');
const html = fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8');
const tabBtn = html.match(/<button type="button" id="gmViewMail"[^>]*>[^<]*<\/button>/)[0];
const panel = new JSDOM(html).window.document.getElementById('gmMail').outerHTML;
const block = `${tabBtn}${panel}`;
const { window } = new JSDOM(`<!doctype html><body><section id="gongmun" class="gongmun">${block}</section></body>`, { url: 'https://example.org/' });
globalThis.document = window.document;
globalThis.window = window;
const { createMailBox, MAIL_KEY, MAIL_TEMPLATES_KEY } = await import('../gmmailbox.js');
const doc = window.document;
const $ = (id) => doc.getElementById(id);
const settle = () => new Promise((r) => setTimeout(r, 0));
const type = (node, value) => { node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); };
/** 붙여넣기 — jsdom 에는 DataTransfer 가 없어 clipboardData 를 얹는다. 기본 붙여넣기를 막았는지 돌려준다. */
const paste = (node, text) => {
  const e = new window.Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'clipboardData', { value: { getData: (k) => (k === 'text/plain' ? text : '') } });
  node.dispatchEvent(e);
  return e.defaultPrevented;
};

await ta('자문 갈래의 틀을 자문 내역으로 채운다 — 고정 첨부 한 줄(이름·크기) · 남은 것(받는 사람) · 탭 툴팁. 자문 내역이 바뀌면 고치지 않은 글은 따라가고, 고친 글은 그대로(틀로 다시 채우기)', async () => {
  const saved = {};
  const storage = { get: async () => ({}), set: async (v) => Object.assign(saved, v) };
  let now = { kind: 'consult', draft: DRAFT, ctx: CTX };
  const box = createMailBox({ doc, storage, actions: null, current: () => now });
  await settle();
  assert.equal($('gmMailNote').hidden, true, '사용자가 정한 틀이라 임시 틀 알림이 없다');
  assert.equal($('gmMailSubject').value, '[자문 요청] MVDC 반도체 차단기 절연 설계 검토');
  assert.match($('gmMailBody').value, /^수신자 제위\n/);
  assert.equal($('gmMailFiles').textContent, '자문비_지급서류_및_전문가_이력서.docx13KB');
  assert.equal($('gmMailNeed').textContent, '남은 것: 받는 사람 메일 주소');
  assert.equal($('gmViewMail').title, '자문위원에게 보내는 메일 · 고정 첨부 1');
  assert.ok($('gmMailSend').disabled, '디스패처가 없으면 누를 수 없다');
  now = { ...now, draft: { ...DRAFT, subject: '절연 설계 검토\n냉각 구조 검토' } };
  box.update();
  assert.equal($('gmMailSubject').value, '[자문 요청] 절연 설계 검토 외 1건');
  type($('gmMailSubject'), '[자문 요청] 직접 고친 제목');
  now = { ...now, draft: { ...DRAFT, subject: '또 바뀐 주제' } };
  box.update();
  assert.equal($('gmMailSubject').value, '[자문 요청] 직접 고친 제목');
  assert.ok(!$('gmMailEdited').classList.contains('hidden'));
  $('gmMailRegen').click();
  assert.equal($('gmMailSubject').value, '[자문 요청] 또 바뀐 주제');
  assert.ok($('gmMailEdited').classList.contains('hidden'));
  // 틀이 없는 갈래로 가도 칸 글은 그대로 남는다(탭을 숨기는 것은 gongmunpanel.js).
  now = { kind: 'purchase', draft: {}, ctx: CTX };
  box.update();
  assert.equal($('gmMailSubject').value, '[자문 요청] 또 바뀐 주제');
  await new Promise((r) => setTimeout(r, 450));
  assert.ok(saved[MAIL_KEY]?.consult, '칸 글을 갈래마다 남긴다');
});

t('템플릿은 제목·본문만 사용한다. 잘못된 이름, 괄호, 제목의 여러 줄, 첨부파일 목록 중복을 검사한다', () => {
  const base = mailOf('consult');
  assert.equal(mailTemplateProblem('consult', base), null);
  for (const body of ['', ' ', '{이름오타}', '{{#자문건}}{메일}{{/자문건}}', '{기안자', '{첨부파일목록}\n{첨부파일목록}', '{첨부파일목록?}', '{제출안내}\n{제출안내}', '{제출안내?}',
    '{검토요청문건표}\n{검토요청문건표}', '문건 {검토요청문건표}', '{검토요청문건표?}']) {
    assert.equal(mailTemplateProblem('consult', { ...base, body })?.field, 'body', body);
  }
  for (const subject of [' ', '{자문주제목록}', '{검토요청문건표}', '여러\n줄', '{첨부파일목록}', '{제출안내}', 'a'.repeat(301)]) {
    assert.equal(mailTemplateProblem('consult', { ...base, subject })?.field, 'subject', subject);
  }
  assert.equal(mailTemplateProblem('consult', { subject: '{과제명}', body: '{자문종류:을} 요청합니다.\n{자문장소?}\n{건당자문료~}' }), null);
  assert.equal(composeMail('consult', DRAFT, { ...CTX, template: { subject: '잘못된 틀', body: '{오타}' } }).subject, composeMail('consult', DRAFT, CTX).subject);
});

await ta('메일 템플릿의 원문을 저장·재사용하고, 자동 입력과 배정표·첨부파일을 반영한다. 기본값 복원은 저장할 때만 적용한다', async () => {
  const saved = {};
  const storage = { get: async () => structuredClone(saved), set: async (v) => Object.assign(saved, structuredClone(v)) };
  const draft = { ...DRAFT, method: '서면', cases: [{ name: '김위원', report: '문서 A', email: 'test@example.com' }] };
  const extras = [{ name: '보고서 & 자료.pdf', dataUrl: 'data:application/pdf;base64,AA==' }];
  const boot = async () => {
    doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
    const box = createMailBox({ doc, storage, current: () => ({ kind: 'consult', draft, ctx: CTX, extras }),
      actions: { build: () => assert.fail('템플릿 편집 중 Outlook 작업을 실행하지 않는다') } });
    await settle();
    return box;
  };
  let box = await boot();
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  $('gmMailTplOpen').click();
  assert.equal(box.state.armed, 0);
  assert.ok($('gmMailCompose').hidden && !$('gmMailTpl').hidden);
  assert.ok($('gmMailSend').disabled && $('gmMailDraft').disabled);
  const title = $('gmMailTplSubject');
  const text = $('gmMailTplBody');
  assert.equal(text.value, mailOf('consult').body);
  assert.doesNotMatch($('gmMailTplVars').textContent, /계정|\{메일\}|\{금액\}/);
  type(title, '검토 요청 | 제목');
  title.focus();
  title.setSelectionRange(8, 10);
  const token = [...$('gmMailTplVars').children].find((b) => b.textContent === '{자문주제요약}');
  token.click();
  assert.equal(title.value, '검토 요청 | {자문주제요약}');
  const raw = '자료를 보내드립니다.\n{첨부파일목록}\n\n자문 방식: {자문방식장소}\n{기안자} 드림';
  type(text, raw);
  box.update();
  assert.equal(text.value, raw);
  $('gmMailTplPreview').click();
  assert.equal($('gmMailTplResultSubject').textContent, '검토 요청 | ' + draft.subject);
  assert.match($('gmMailTplResultBody').textContent, /자문대상1 — 보고서 & 자료\.pdf.*자문 방식: 서면.*김위원.*문서 A.*김거화 드림/);
  assert.equal($('gmMailTplResultBody').querySelectorAll('table').length, 1);
  assert.equal(saved[MAIL_TEMPLATES_KEY], undefined);
  $('gmMailTplSave').click();
  await settle();
  assert.deepEqual(saved[MAIL_TEMPLATES_KEY].consult, { subject: title.value, body: raw });
  assert.ok(!$('gmMailCompose').hidden && $('gmMailTpl').hidden);
  assert.match($('gmMailBody').value, /자료를 보내드립니다\.\n\[첨부파일 목록\]/);
  assert.equal($('gmMailTo').value, 'test@example.com');
  draft.subject = '새 자문';
  box = await boot();
  assert.equal($('gmMailSubject').value, '검토 요청 | 새 자문');
  type($('gmMailBody'), '직접 쓴 글\n' + $('gmMailBody').value);
  assert.doesNotMatch(box.state.all.consult.body, /보고서 & 자료/);
  extras.length = 0;
  box.update();
  assert.match($('gmMailBody').value, /^직접 쓴 글\n[\s\S]+자문료 지급 서류/);
  assert.doesNotMatch($('gmMailBody').value, /보고서 & 자료/);
  $('gmMailTplOpen').click();
  $('gmMailTplReset').click();
  assert.equal($('gmMailTplBody').value, mailOf('consult').body);
  $('gmMailTplCancel').click();
  assert.equal($('gmMailSubject').value, '검토 요청 | 새 자문');
  $('gmMailTplOpen').click();
  $('gmMailTplReset').click();
  $('gmMailTplSave').click();
  await settle();
  assert.equal(saved[MAIL_TEMPLATES_KEY].consult, undefined);
  assert.equal($('gmMailSubject').value, '[서면 자문 요청] 새 자문');
  assert.match($('gmMailBody').value, /^수신자 제위/);
  $('gmMailTplOpen').click();
  assert.ok(!$('gmMailTplPrevious').hidden);
  assert.match($('gmMailTplPreviousText').value, /직접 쓴 글/);
  $('gmMailTplCancel').click();
});

await ta('저장된 잘못된 틀은 무시하고 입력 오류·저장소 오류에는 편집 내용을 유지한다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const writes = [];
  createMailBox({ doc, storage: {
    get: async () => ({ [MAIL_TEMPLATES_KEY]: { consult: { subject: '잘못된 틀', body: '{없는항목}' } } }),
    set: async (v) => { writes.push(v); throw new Error('공간 부족'); },
  }, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }) });
  await settle();
  const original = $('gmMailSubject').value;
  assert.match(original, /^\[자문 요청\]/);
  $('gmMailTplOpen').click();
  type($('gmMailTplSubject'), '{오타}');
  $('gmMailTplSave').click();
  assert.match($('gmMailTplStatus').textContent, /오타/);
  assert.equal(writes.length, 0);
  type($('gmMailTplSubject'), '수정본');
  type($('gmMailTplBody'), '<img src=x> {기안자}입니다.');
  $('gmMailTplPreview').click();
  assert.equal($('gmMailTplResultBody').querySelector('img'), null);
  $('gmMailTplSave').click();
  await settle();
  assert.match($('gmMailTplStatus').textContent, /공간 부족/);
  assert.equal(writes.length, 1);
  assert.equal($('gmMailTplSubject').value, '수정본');
  assert.ok(!$('gmMailTpl').hidden && !$('gmMailTplSave').disabled);
  $('gmMailTplCancel').click();
  assert.equal($('gmMailSubject').value, original);
});

await ta('편집해 저장한 메일은 남은 자리에만 새 제목과 방식을 넣고, 직접 쓴 문구와 괄호는 보존한다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const saved = { to: 'a@b.co', subject: '[검토 의뢰] [자문주제요약]', body: '[안내]\n[자문주제목록]\n방식 [자문방식장소]\n회신 부탁드립니다.' };
  const draft = { ...DRAFT, method: '서면', subject: '' };
  const works = [{ report: '보고서 A' }];
  const box = createMailBox({ doc, storage: { get: async () => ({ [MAIL_KEY]: { consult: saved } }) },
    current: () => ({ kind: 'consult', draft, ctx: { ...CTX, works } }) });
  await settle();
  assert.equal($('gmMailSubject').value, '[검토 의뢰] 보고서 A');
  assert.equal($('gmMailBody').value, '[안내]\n   [자문1] 보고서 A\n방식 서면\n회신 부탁드립니다.');
  assert.equal($('gmMailNeed').textContent, '');
  works[0].topic = '절연 검토';
  box.update();
  assert.match($('gmMailBody').value, /   \[자문1\] 절연 검토\n방식 서면/);
  $('gmMailRegen').click();
  assert.equal($('gmMailSubject').value, '[서면 자문 요청] 절연 검토');
  assert.match($('gmMailBody').value, /^수신자 제위\n/);
});

await ta('직접 고친 메일의 자유 문구를 유지하고 주제에 최신 배정표를 한 번만 넣어 미리보기 그대로 HTML로 보낸다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const edited = '수신자 제위\n\n1. 자문 주제\n   선적 전 점검 & 예방\n2. 자문 일자: 12월\n3. 자문 방식: 서면(1건당 20만원, 4건인 경우 80만원)\n\n별도 안내 <본문>\n김기안 드림';
  const saved = { to: 'test@example.org', subject: '[서면 자문 요청] 점검', body: edited };
  const updated = edited.replace('자문 방식:', '자문 방식 및 비용:').replace(', 4건인 경우 80만원', '');
  const draft = { ...DRAFT, method: '서면', cases: [{ name: '김<위원>', report: '검토 A & B', fee: 200000, email: 'kim@example.org' }] };
  const { calls, fetchFn } = fakeMcp();
  const actions = createDispatcher({ spec: ACTIONS, log: () => {}, now: () => 1 });
  registerGongmun(actions, { bridgeRoot: async () => 'E:\\ws', outlookSettings: async () => ({ fetchFn }) });
  const box = createMailBox({ doc, actions, storage: { get: async () => ({ [MAIL_KEY]: { consult: saved } }), set: async () => {} },
    preset: async () => ({ me: null, setup: null, today: '2026-12-14' }), current: () => ({ kind: 'consult', draft, ctx: CTX }) });
  await settle();
  const panel = $('gmMailRendered');
  const withTable = $('gmMailBody').value;
  assert.equal(withTable.replace(/\{검토요청문건표\}\n/, ''), updated);
  assert.match(panel.textContent, /김<위원>\[자문1\] 검토 A & B/);
  $('gmMailSend').click();
  draft.cases[0].report = '새 문건 <img src=x> | 결과';
  box.update();
  assert.equal(box.state.armed, 0);
  $('gmMailPreview').click();
  assert.ok($('gmMailBody').hidden);
  assert.equal(panel.querySelectorAll('table').length, 1);
  assert.equal(panel.querySelector('img'), null);
  assert.match(panel.textContent, /선적 전 점검 & 예방/);
  assert.match(panel.textContent, /1\. 자문 주제.*검토요청 문건.*\[자문1\] 새 문건 <img src=x> \| 결과.*2\. 자문 일자.*서면\(1건당 20만원\).*별도 안내 <본문>/);
  assert.doesNotMatch(panel.textContent, /검토 A|200000|kim@example/);
  const preview = panel.innerHTML;
  $('gmMailPreview').click();
  assert.equal($('gmMailBody').value, withTable);
  assert.equal(box.state.all.consult.body, edited);
  $('gmMailSend').click();
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 20));
  const msg = calls.find((c) => c.msg.method === 'tools/call')?.msg.params.arguments;
  assert.equal(msg?.body_type, 'html', $('gmMailStatus').textContent);
  const htmlBody = doc.createElement('div');
  htmlBody.innerHTML = msg.body;
  assert.equal(htmlBody.innerHTML, preview);
  draft.cases = [];
  box.update();
  assert.ok($('gmMailAssignments').hidden && !$('gmMailPreview').hidden);
  assert.equal(panel.innerHTML, '');
  assert.equal($('gmMailBody').value, updated);
  $('gmMailPreview').click();
  assert.match(panel.textContent, /\[첨부파일 목록\][\s\S]*자문료 지급 서류/);
  assert.equal(panel.children.length, 0, '일반 글 미리보기는 HTML로 해석하지 않는다');
});

await ta('받는 사람에 메일 목록을 붙여 넣으면 주소만 뽑아 지금 주소 뒤에 잇는다 — 같은 주소는 한 번, 주소가 없는 글은 그대로 붙는다, 참조도 같다', async () => {
  doc.body.innerHTML = `<section id="gongmun" class="gongmun">${block}</section>`;
  const saved = {};
  createMailBox({ doc, storage: { get: async () => ({}), set: async (v) => Object.assign(saved, v) }, actions: null, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }) });
  await settle();
  type($('gmMailTo'), 'a@b.co');
  assert.equal(paste($('gmMailTo'), '홍길동 <hong@pusan.ac.kr>; 이영희(KAIST) yh.lee@kaist.ac.kr\nA@B.co\t박\tpark@snu.ac.kr'), true);
  assert.equal($('gmMailTo').value, 'a@b.co, hong@pusan.ac.kr, yh.lee@kaist.ac.kr, park@snu.ac.kr');
  assert.equal($('gmMailStatus').textContent, '붙여 넣은 글에서 메일 주소 4개를 찾았습니다 — 3명 더함, 받는 사람 4명');
  assert.equal($('gmMailNeed').textContent, '');
  assert.equal(paste($('gmMailTo'), '홍길동'), false, '주소가 없으면 막지 않는다(그대로 붙는다)');
  assert.equal(paste($('gmMailCc'), '"관리" <admin@krs.co.kr>'), true);
  assert.equal($('gmMailCc').value, 'admin@krs.co.kr');
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(saved[MAIL_KEY].consult.to, 'a@b.co, hong@pusan.ac.kr, yh.lee@kaist.ac.kr, park@snu.ac.kr');
});

t('회신 추적은 실제 받는 주소마다 배정된 건만 센다. 미배정 위원은 공통 서류만, 배정을 모르는 주소는 기본 네 건', () => {
  const model = {
    experts: [
      { name: '김위원', email: '김위원 <A@example.org>', works: ['1', '2', '3', '4'] },
      { name: '박위원', email: 'b@example.org', works: ['2'] },
      { name: '최위원', email: 'c@example.org', works: [] },
      { name: '제외', email: 'skip@example.org', works: ['1'] },
    ],
    works: [
      { id: '1', report: '[자문1] 본문 - 문건 가.pdf' }, { id: '2', topic: '주제 나' },
      { id: '3', report: '병합 보고서' }, { id: '4', report: '문건 라' },
    ],
  };
  const to = ['a@example.org', 'b@example.org', 'c@example.org', 'new@example.org'];
  assert.deepEqual(consultMailAssignments(to, undefined, model), [
    { address: to[0], topics: ['문건 가', '주제 나', '병합 보고서', '문건 라'] },
    { address: to[1], topics: ['주제 나'] }, { address: to[2], topics: [] },
    { address: to[3], topics: ['자문 1', '자문 2', '자문 3', '자문 4'] },
  ]);
});

await ta('보내기는 두 번 — 한 번은 "한 번 더 눌러 보내기 · n명", 두 번째에 진짜 디스패처·gongmun.mail 실행기를 지나 Outlook 으로 한 번 · 보낸 기록이 선다 · 막히면 까닭', async () => {
  doc.body.innerHTML = `<section id="gongmun" class="gongmun">${block}</section>`;
  const log = [];
  const sent = [];
  const d = createDispatcher({ spec: ACTIONS, log: (e) => log.push(e), now: () => 1765700000000 });
  registerGongmun(d, {
    sendMail: async (m, o) => { sent.push([m, o]); return { ok: true, to: m.to, cc: m.cc, subject: m.subject, attachments: m.attachments.map((f) => f.name) }; },
    // 고정 첨부가 있으니 저장소의 위치를 다리에 묻는다 — 그 위치 + 레시피의 path 가 서버가 읽을 이 PC 의 경로다.
    bridgeRoot: async () => 'E:\\dev\\kr_ext_workspace', outlookSettings: async () => ({ url: 'http://localhost:5001/mcp', userEmail: '' }),
  });
  const storage = { get: async () => ({ [MAIL_KEY]: { consult: { to: '', cc: null, subject: null, body: null, sent: [] }, purchase: { to: 'x' } } }), set: async () => {} };
  const tracked = [];
  const box = createMailBox({ doc, storage, actions: d, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }),
    registerConsultMail: async (mail) => { tracked.push(mail); return { ok: true }; },
    preset: async () => ({ me: '김거화', setup: null, today: '2026-12-14' }), now: () => 1765700000000 });
  await settle();
  assert.equal(box.state.all.purchase, undefined, '틀이 없는 갈래의 남은 글은 읽지 않는다');
  $('gmMailSend').click();
  await settle();
  assert.match($('gmMailStatus').textContent, /보내지 못합니다 — 받는 사람 메일 주소/);
  assert.equal(sent.length, 0);
  type($('gmMailTo'), '홍길동 <h@u.ac.kr>, k@u.ac.kr');
  type($('gmMailCc'), 'admin@krs.co.kr');
  $('gmMailSend').click();
  await settle();
  assert.equal($('gmMailSend').textContent, '한 번 더 눌러 보내기 · 3명');
  assert.ok($('gmMailSend').classList.contains('armed'));
  assert.equal(sent.length, 0, '한 번 눌러서는 보내지 않는다');
  assert.deepEqual(tracked, []);
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent.length, 1, $('gmMailStatus').textContent);
  const [m] = sent[0];
  assert.deepEqual([m.to, m.cc, m.subject, m.bodyType], [['h@u.ac.kr', 'k@u.ac.kr'], ['admin@krs.co.kr'], '[자문 요청] MVDC 반도체 차단기 절연 설계 검토', 'text']);
  assert.deepEqual(m.attachments, [{ name: '자문비_지급서류_및_전문가_이력서.docx', path: 'E:\\dev\\kr_ext_workspace\\recipes\\gongmun\\research-form\\forms\\research_task\\purposes\\consult\\files\\자문비_지급서류_및_전문가_이력서.docx' }], '고정 첨부는 늘 같이 붙는다');
  assert.match($('gmMailStatus').textContent, / · 첨부 1 /);
  assert.match(m.body, /^수신자 제위\n/);
  assert.match($('gmMailStatus').textContent, /^보냈습니다 — h@u\.ac\.kr, k@u\.ac\.kr · 참조 1/);
  assert.match($('gmMailStatus').textContent, /메일 탭에 회신 추적을 등록했습니다/);
  assert.deepEqual(tracked, [{ to: m.to, subject: m.subject, sentAt: 1765700000000,
    assignments: m.to.map((address) => ({ address, topics: ['자문 1', '자문 2', '자문 3', '자문 4'] })) }]);
  assert.match($('gmMailSent').textContent, /h@u\.ac\.kr, k@u\.ac\.kr · 참조 1/);
  assert.match($('gmViewMail').title, /마지막으로 보냄 \d\d-\d\d \d\d:\d\d/);
  assert.equal($('gmMailSend').textContent, '메일 보내기');
  assert.deepEqual([log.at(-1).ok, log.at(-1).data.record.action, log.at(-1).data.record.input.purpose], [true, 'gongmun.mail', 'consult']);
});

await ta('추적 등록이 지연되거나 실패해도 재발송하지 않는다. 발송 실패와 임시저장은 추적에서 제외한다', async () => {
  doc.body.innerHTML = block;
  const sent = [], tracked = [];
  const actions = {
    build: (action, { input }) => ({ record: { action, input } }),
    run: async ({ action }) => {
      if (action === 'gongmun.maildraft') return { ok: true, draftId: 'draft' };
      sent.push(action);
      return { ok: sent.length > 1 };
    },
  };
  const box = createMailBox({ doc, actions, storage: { get: async () => ({}) }, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }),
    registerConsultMail: async (mail) => {
      tracked.push(mail);
      if (tracked.length === 1) return { ok: false, pending: true };
      if (tracked.length === 2) return { ok: false, pending: true, error: { kind: 'ambiguous' } };
      throw new Error('추적 저장 오류');
    },
  });
  await settle();
  type($('gmMailTo'), 'test@example.org');
  const send = async () => { $('gmMailSend').click(); $('gmMailSend').click(); await settle(); };
  $('gmMailDraft').click();
  await settle();
  assert.deepEqual(tracked, []);
  await send();
  assert.match($('gmMailStatus').textContent, /발송 여부를 확인/);
  assert.deepEqual(tracked, []);
  await send();
  assert.match($('gmMailStatus').textContent, /^보냈습니다.*회신 추적 등록 대기/);
  await send();
  assert.match($('gmMailStatus').textContent, /^보냈습니다.*같은 제목과 수신자.*메일 등록/);
  await send();
  assert.match($('gmMailStatus').textContent, /^보냈습니다.*회신 추적을 등록하지 못했습니다/);
  assert.equal(sent.length, 4);
  assert.equal(tracked.length, 3);
  assert.equal(box.state.all.consult.sent.length, 3);
  await box.flush();
});

await ta('메일 보내기 완료는 제목과 받는 사람만 확인하고 발송 확인을 해제한다. 조회 중 연타와 카드 전환에도 한 건만 처리한다', async () => {
  doc.body.innerHTML = block;
  const seen = [];
  let finish;
  let cardId = 'consult';
  const actions = { build: () => assert.fail('완료에서 발송 기록을 만들면 안 된다') };
  const box = createMailBox({ doc, actions, storage: { get: async () => ({}) },
    current: () => ({ kind: 'consult', cardId, draft: DRAFT, ctx: CTX }),
    registerConsultMail: (mail) => { seen.push(mail); return new Promise(resolve => { finish = resolve; }); },
  });
  await settle();
  const complete = $('gmMailComplete');
  assert.equal(complete.textContent, '메일 보내기 완료');
  complete.click();
  assert.equal(doc.activeElement, $('gmMailTo'));
  type($('gmMailTo'), 'a@example.org, b@');
  complete.click();
  assert.match($('gmMailStatus').textContent, /주소/);
  type($('gmMailTo'), 'a@example.org');
  type($('gmMailSubject'), ' ');
  complete.click();
  assert.equal(doc.activeElement, $('gmMailSubject'));
  assert.equal(seen.length, 0);
  type($('gmMailSubject'), '보낸 제목');
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  complete.click();
  assert.equal(box.state.armed, 0);
  assert.ok(complete.disabled && $('gmMailDraft').disabled && $('gmMailSend').disabled);
  complete.click();
  assert.equal(seen.length, 1);
  assert.ok(seen[0].fromSent);
  assert.deepEqual(seen[0].to, ['a@example.org']);
  assert.equal(seen[0].subject, '보낸 제목');
  cardId = 'consult:2';
  box.update();
  finish({ ok: true });
  await settle();
  assert.equal($('gmMailStatus').textContent, '');
  assert.ok(!complete.disabled);
  type($('gmMailTo'), 'b@example.org');
  type($('gmMailBody'), '');
  type($('gmMailCc'), '미완성@');
  complete.click();
  assert.equal(seen.length, 2);
  finish({ ok: false, error: { kind: 'notfound' } });
  await settle();
  assert.match($('gmMailStatus').textContent, /보낸 편지함.*제목과 받는 사람/);
  assert.ok(!complete.disabled && $('gmMailStatus').classList.contains('bad'));
  await box.flush();
});

await ta('서버가 로그인을 바라면 까닭과 Outlook 로그인 단추 — 누르면 로그인 주소를 연다', async () => {
  doc.body.innerHTML = `<section id="gongmun" class="gongmun">${block}</section>`;
  const opened = [];
  const d = createDispatcher({ spec: ACTIONS, log: () => {}, now: () => 1 });
  registerGongmun(d, {
    sendMail: async () => { throw Object.assign(new Error('Outlook 로그인이 필요합니다'), { kind: 'auth', authUrl: 'https://login/x' }); },
    bridgeRoot: async () => 'E:\\ws', outlookSettings: async () => ({ url: 'u', userEmail: '' }),
  });
  createMailBox({ doc, storage: { get: async () => ({}), set: async () => {} }, actions: d, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }),
    preset: async () => ({ me: null, setup: null, today: '2026-12-14' }), openTab: (u) => opened.push(u) });
  await settle();
  type($('gmMailTo'), 'h@u.ac.kr');
  $('gmMailSend').click();
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.match($('gmMailStatus').textContent, /Outlook 로그인이 필요합니다/);
  assert.ok($('gmMailStatus').classList.contains('bad'));
  $('gmMailStatus').querySelector('[data-auth]').click();
  assert.deepEqual(opened, ['https://login/x']);
});

console.log('올린 파일을 메일에 붙이기(2026-12-14 사용자 지정: "보고서에 메일 붙여야지.")');
const MB = 1048576;
await ta('임시저장 한 번으로 수신자 없이도 표와 큰 ZIP을 Outlook에 저장하고, 보낸 기록과 발송 확인은 남기지 않는다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const link = 'https://outlook.office.com/mail/drafts/id/test';
  const logs = [], opened = [], removed = [];
  const actions = createDispatcher({ spec: ACTIONS, log: (x) => logs.push(x), now: () => 1 });
  const { calls, fetchFn } = fakeMcp({ tools: [SEND_TOOL, DRAFT_TOOL], reply: () => ({ status: 'success', draft_id: 'abc', web_link: link }) });
  const extras = [{ name: '자문자료.zip', size: 15.5 * MB, dataUrl: 'data:application/zip;base64,UEsDBA==' }];
  registerGongmun(actions, {
    bridgeRoot: async () => 'E:\\ws', outlookSettings: async () => ({ fetchFn }),
    stashFiles: async (files) => ({ group: 'draft', files: files.map((f) => ({ name: f.name, path: 'E:\\stash\\' + f.name })) }),
    dropStash: async (key) => removed.push(key),
  });
  const draft = { ...DRAFT, method: '서면', from: '', to: '', cases: [{ name: '김위원', report: '안전성 검토' }] };
  const box = createMailBox({ doc, actions, storage: { get: async () => ({}), set: async () => {} },
    preset: async () => ({ me: null, setup: null, today: '2026-12-14' }), openTab: (u) => opened.push(u),
    current: () => ({ kind: 'consult', draft, ctx: CTX, extras }) });
  await settle();
  $('gmMailSend').click();
  assert.match($('gmMailStatus').textContent, /보내지 못합니다/);
  $('gmMailDraft').click();
  assert.ok($('gmMailSend').disabled && $('gmMailDraft').disabled);
  $('gmMailDraft').click();
  await settle();
  const sent = calls.filter((c) => c.msg.method === 'tools/call').map((c) => c.msg.params);
  assert.deepEqual(sent.map((c) => c.name), ['mail_draft'], $('gmMailStatus').textContent);
  const args = sent[0].arguments;
  assert.ok(!('to_recipients' in args));
  assert.equal(args.body_type, 'html');
  assert.match(args.body, /<table .*김위원.*안전성 검토.*<\/table>.*문건별 자문의견서와.*전문가 이력서/);
  assert.match(args.body, /\[첨부파일 목록\].*자문자료\.zip/);
  assert.equal(args.body.split('[첨부파일 목록]').length, 2);
  assert.equal(args.attachments.length, 2);
  assert.equal(args.attachments[1], 'E:\\stash\\자문자료.zip');
  assert.deepEqual(removed, ['draft']);
  assert.equal(logs.at(-1).data.record.action, 'gongmun.maildraft');
  assert.equal(box.state.all.consult.sent.length, 0);
  assert.equal($('gmMailSent').textContent, '');
  assert.match($('gmMailStatus').textContent, /Outlook 임시보관함에 저장했습니다/);
  $('gmMailStatus').querySelector('button').click();
  assert.deepEqual(opened, [link]);
  assert.ok(!$('gmMailDraft').disabled && !$('gmMailSend').disabled);
  type($('gmMailTo'), 'x@y.co');
  type($('gmMailBody'), '기안 내용');
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  $('gmMailDraft').click();
  await settle();
  assert.equal(box.state.armed, 0);
  assert.deepEqual(calls.filter((c) => c.msg.method === 'tools/call').map((c) => c.msg.params.name), ['mail_draft', 'mail_draft']);
});
t('attachProblems — 첨부 하나 25MB · 모두 25MB · 20개까지, 넘으면 사람이 읽을 글(보내지 않는다)', () => {
  assert.deepEqual([MAIL_FILE_MAX, MAIL_TOTAL_MAX, MAIL_FILES_MAX], [25 * MB, 25 * MB, 20]);
  assert.deepEqual(attachProblems([{ name: 'a.pdf', size: 3 * MB }, { name: 'b.zip', size: 20 * MB }]), []);
  assert.deepEqual(attachProblems([]), []);
  assert.match(attachProblems([{ name: '큰.zip', size: 26 * MB }]).join('\n'), /^큰\.zip 이\(가\) 26\.0MB 입니다 — 첨부 하나 25\.0MB 까지\n첨부의 합이 26\.0MB 입니다 — 모두 25\.0MB 까지/);
  assert.match(attachProblems(Array.from({ length: 21 }, (_, i) => ({ name: `f${i}.pdf`, size: 10 })))[0], /^첨부는 20개까지입니다\(지금 21개\)/);
  assert.match(mailProblems({ to: 'a@b.co', subject: 's', body: 'b', files: [{ name: 'a.zip', size: 15 * MB }, { name: 'b.zip', size: 15 * MB }] })[0], /^첨부의 합이 30\.0MB 입니다/);
});
await ta('큰 첨부는 오래 기다린다(90초 + 1MB 마다 20초, 10분까지) — 기다리다 끊기면 보냈는지 알 수 없다고 말한다(다시 보내기 전에 보낸 편지함 확인)', async () => {
  assert.deepEqual([sendTimeout(), sendTimeout(13000), sendTimeout(5.5 * MB), sendTimeout(25 * MB), sendTimeout(400 * MB)], [90000, 110000, 210000, 590000, 600000]);
  // 진짜 MCP 흉내에서 도구 부르기만 시간 초과로 끊는다.
  const attempts = [];
  const base = fakeMcp({ tools: [SEND_TOOL, DRAFT_TOOL] }).fetchFn;
  const fetchFn = async (url, init) => {
    const msg = JSON.parse(init.body);
    if (msg.method !== 'tools/call') return base(url, init);
    attempts.push(msg.params.name);
    throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
  };
  await assert.rejects(sendOutlookMail({ to: ['h@u.ac.kr'], subject: 's', body: 'b', attachments: [{ name: 'a.zip', path: 'E:\\x\\a.zip' }], bytes: 5.5 * MB }, { fetchFn }),
    (e) => e.kind === 'send' && /210초 안에 답하지 않았습니다 — 서버가 아직 보내는 중일 수 있습니다\. Outlook 보낸 편지함을 확인하고, 가지 않았을 때만 다시 보내세요/.test(e.message));
  assert.deepEqual(attempts, [SEND_TOOL], '끊긴 뒤 다시 부르지 않는다');
  await assert.rejects(saveOutlookDraft({ ...MSG, bytes: 15.5 * MB }, { fetchFn }),
    (e) => e.kind === 'draft' && /410초.*다시 저장하기 전에 Outlook 임시보관함/.test(e.message));
  assert.deepEqual(attempts, [SEND_TOOL, DRAFT_TOOL], '임시저장 시간이 초과되어도 다시 저장하거나 발송하지 않는다');
});
await ta('stashFiles — 파일마다 다리의 stash 를 한 번씩(같은 묶음으로) 불러 이 PC 의 경로를 받는다, 못 쓰면 그때까지의 묶음을 지우고 bridge 로 던진다 · dropStash 는 unstash', async () => {
  const sent = [];
  const api = (reply) => ({ runtime: { sendNativeMessage: async (host, msg) => { sent.push([host, msg]); return reply(msg); } } });
  const files = [{ name: '보고서.zip', dataUrl: 'data:application/zip;base64,UEsDBA==' }, { name: '소화 설비.pdf', dataUrl: 'data:application/pdf;base64,JVBERg==' }];
  const ok = api((m) => (m.task === 'stash' ? { ok: true, group: 'abcd1234', path: `E:\\ws\\native\\mailstash\\abcd1234\\${m.name}`, size: 4 } : { ok: true }));
  const r = await stashFiles(files, ok);
  assert.deepEqual(r, { group: 'abcd1234', files: [{ name: '보고서.zip', path: 'E:\\ws\\native\\mailstash\\abcd1234\\보고서.zip' }, { name: '소화 설비.pdf', path: 'E:\\ws\\native\\mailstash\\abcd1234\\소화 설비.pdf' }] });
  assert.deepEqual(sent.map(([h, m]) => [h, m.task, m.name, m.base64, m.group]), [
    ['com.krs.meetingroom', 'stash', '보고서.zip', 'UEsDBA==', undefined], ['com.krs.meetingroom', 'stash', '소화 설비.pdf', 'JVBERg==', 'abcd1234']]);
  assert.deepEqual(await stashFiles([], { runtime: { sendNativeMessage: async () => assert.fail('파일이 없으면 다리를 부르지 않는다') } }), { group: '', files: [] });
  // 둘째 파일에서 다리가 거절 — 첫 파일의 묶음을 지운다
  sent.length = 0;
  let n = 0;
  const half = api((m) => (m.task === 'unstash' ? { ok: true } : ++n === 1 ? { ok: true, group: 'abcd1234', path: 'p' } : { ok: false, error: '소화 설비.pdf: 파일이 너무 큽니다(30MB 까지).' }));
  await assert.rejects(stashFiles(files, half), (e) => e.kind === 'bridge' && /첨부를 이 PC 에 쓰지 못했습니다 — 소화 설비\.pdf: 파일이 너무 큽니다/.test(e.message));
  assert.deepEqual(sent.map(([, m]) => [m.task, m.group]), [['stash', undefined], ['stash', 'abcd1234'], ['unstash', 'abcd1234']]);
  // 옛 다리(작업을 모른다) · 다리 없음 · 바이트가 남아 있지 않은 파일
  await assert.rejects(stashFiles(files, api(() => ({ ok: false, error: '알 수 없는 작업: stash' }))), (e) => e.kind === 'bridge' && /알 수 없는 작업: stash/.test(e.message));
  await assert.rejects(stashFiles(files, {}), (e) => e.kind === 'bridge');
  await assert.rejects(stashFiles([{ name: '사라진.pdf', dataUrl: '' }], ok), (e) => e.kind === 'bridge' && /사라진\.pdf 의 내용이 남아 있지 않습니다/.test(e.message));
  sent.length = 0;
  await dropStash('abcd1234', ok);
  await dropStash('', ok);
  assert.deepEqual(sent.map(([, m]) => [m.task, m.group]), [['unstash', 'abcd1234']]);
  await dropStash('abcd1234', { runtime: { sendNativeMessage: async () => { throw new Error('host gone'); } } });   // 못 지워도 던지지 않는다
});

await ta('메일 탭 — 올린 파일이 첨부 목록에 고정 첨부 뒤로 서고(이름·꼬리표·크기·합), 보내면 기록에는 이름만·바이트는 ctx 로 실행기에 간다. 한도를 넘으면 남은 것에 서서 보내지 않는다', async () => {
  doc.body.innerHTML = `<section id="gongmun" class="gongmun">${block}</section>`;
  const sent = [];
  const stashed = [];
  const log = [];
  const d = createDispatcher({ spec: ACTIONS, log: (e) => log.push(e), now: () => 1765700000000 });
  registerGongmun(d, {
    sendMail: async (m) => { sent.push(m); return { ok: true, to: m.to, cc: m.cc, subject: m.subject, attachments: m.attachments.map((f) => f.name) }; },
    bridgeRoot: async () => 'E:\\ws', outlookSettings: async () => ({ url: 'u', userEmail: '' }),
    stashFiles: async (files) => { stashed.push(files); return { group: 'abcd1234', files: files.map((f) => ({ name: f.name, path: `E:\\stash\\${f.name}` })) }; },
    dropStash: async () => {},
  });
  let extras = [{ name: '전기차화재 자문보고서 및 작성양식(4건).zip', type: 'application/zip', size: 5.5 * MB, dataUrl: 'data:application/zip;base64,UEsDBA==' }];
  let attachmentIssue = '';
  const draft = { ...DRAFT, method: '서면', subject: '', cases: [{ name: '홍길동', report: '화재 위험성 평가' }] };
  const box = createMailBox({ doc, storage: { get: async () => ({}), set: async () => {} }, actions: d, preset: async () => ({ me: '김거화', setup: null, today: '2026-12-14' }), now: () => 1765700000000,
    current: () => ({ kind: 'consult', draft, ctx: CTX, extras, attachmentIssue }) });
  await settle();
  const rows = () => [...$('gmMailFiles').children].map((li) => li.textContent);
  assert.deepEqual(rows(), ['자문비_지급서류_및_전문가_이력서.docx13KB', '전기차화재 자문보고서 및 작성양식(4건).zip자문 파일5.5MB', '모두 2개 · 5.5MB']);
  assert.equal($('gmViewMail').title, '자문위원에게 보내는 메일 · 고정 첨부 1 · 자문 파일 1');
  type($('gmMailTo'), 'h@u.ac.kr');
  $('gmMailSend').click();
  assert.ok($('gmMailSend').classList.contains('armed'));
  attachmentIssue = '자문의견서 첨부를 갱신하고 있습니다.';
  box.update();
  assert.ok($('gmMailSend').disabled && $('gmMailDraft').disabled);
  assert.ok(!$('gmMailSend').classList.contains('armed'));
  assert.match($('gmMailNeed').textContent, /자문의견서 첨부를 갱신/);
  attachmentIssue = '';
  box.update();
  assert.ok(!$('gmMailSend').disabled && !$('gmMailDraft').disabled);
  $('gmMailSend').click();
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent.length, 1, $('gmMailStatus').textContent);
  assert.deepEqual(sent[0].attachments.map((f) => f.name), ['자문비_지급서류_및_전문가_이력서.docx', '전기차화재 자문보고서 및 작성양식(4건).zip']);
  assert.equal(sent[0].subject, '[서면 자문 요청] 화재 위험성 평가');
  assert.equal(sent[0].bodyType, 'html');
  assert.match(sent[0].body, /1\. 자문 주제.*<table .*홍길동.*\[자문1\] 화재 위험성 평가.*<\/table>.*2\. 자문 일자.*3\. 자문 방식 및 비용: 서면.*작성 및 회신 방법/);
  assert.equal(sent[0].body.match(/화재 위험성 평가/g).length, 1);
  assert.doesNotMatch(sent[0].body, /<strong>[^<]*검토요청 문건|\{검토요청문건표\}/);
  assert.match(sent[0].body, /\[첨부파일 목록\].*전기차화재 자문보고서 및 작성양식.*\.zip.*바쁘신 중에/);
  assert.doesNotMatch($('gmMailBody').value, /<table/);
  assert.deepEqual(stashed[0].map((f) => [f.name, f.dataUrl]), [[extras[0].name, extras[0].dataUrl]]);
  const rec = log.at(-1).data.record;
  assert.deepEqual(rec.input.extras, [extras[0].name]);
  assert.ok(!JSON.stringify(rec).includes('UEsDBA'), '기록에는 바이트가 없다');
  assert.match($('gmMailStatus').textContent, /^보냈습니다 — h@u\.ac\.kr · 첨부 2 /);
  // 합이 한도를 넘는다 — 목록의 합이 붉고, 남은 것에 서고, 눌러도 보내지 않는다
  extras = [...extras, { name: '큰 보고서.pdf', type: 'application/pdf', size: 21 * MB, dataUrl: 'data:application/pdf;base64,JVBERg==' }];
  box.update();
  assert.ok($('gmMailFiles').querySelector('.gm-mail-total').classList.contains('over'));
  assert.match($('gmMailNeed').textContent, /첨부의 합이 26\.5MB 입니다 — 모두 25\.0MB 까지/);
  $('gmMailSend').click();
  await settle();
  assert.match($('gmMailStatus').textContent, /^보내지 못합니다 — 첨부의 합이 26\.5MB/);
  assert.equal(sent.length, 1);
  // 올린 파일이 없으면 전처럼 고정 첨부만 — 기록에 extras 를 넣지 않는다
  extras = [];
  box.update();
  assert.deepEqual(rows(), ['자문비_지급서류_및_전문가_이력서.docx13KB']);
  $('gmMailSend').click();
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(sent.length, 2);
  assert.doesNotMatch(sent[1].body, /전기차화재 자문보고서|\.zip/);
  assert.equal(log.at(-1).data.record.input.extras ?? null, null);
});

const webName = '[통합본] 자문의견서 1건.html';
t('서면 메일에 공통 단가와 위원별 실제 배정 건수 및 비용을 각각 안내한다', () => {
  const topics = ['선적 전 점검과 화재 예방', '화재 탐지와 비상 대응', 'IMO 정보문서 - SSE 13 배터리 충전상태별 화재시험 영문안', '2차 폭발 실증시험 결과보고서'];
  const works = topics.map((topic) => ({ topic }));
  const cases = Array.from({ length: 31 }, (_, i) => ({ name: '위원' + Math.floor(i / 4), topic: topics[i % 4] }));
  const draft = { ...DRAFT, subject: '', from: '2026-12-14', to: '2026-12-18', method: '서면', unit: 200000, fee: 6200000, cases };
  const file = '[통합본] 자문의견서 4건.html';
  const ctx = { ...CTX, preset: { dept: '한국선급 연구본부 수소전기추진연구팀' }, works, extras: [{ name: file }] };
  const c = composeMail('consult', draft, ctx);
  assert.deepEqual(c.missing, []);
  assert.ok(c.body.startsWith([
    '수신자 제위', '', '안녕하십니까. 한국선급 수소전기추진연구팀 김거화입니다.',
    '유선으로 말씀드린 바와 같이 서면 자문을 요청드립니다.', '',
    '1. 자문 주제', '{검토요청문건표}',
    '2. 자문 일자: 2026. 12. 14. ~ 2026. 12. 18. (5일)', '3. 자문 방식 및 비용: 서면(1건당 20만원)',
    '', '[작성 및 회신 방법]',
  ].join('\n')), c.body);
  assert.doesNotMatch(c.body, /31건|620만원|6,200,000|ZIP 저장|\{서면자문료\}/);
  assert.ok(c.body.includes('‘' + file + '’을 내려받아'));
  assert.match(c.body, /통합본 사용은 선택 사항입니다\./);
  assert.ok(c.body.endsWith('바쁘신 중에 협조해 주셔서 감사합니다.\n\n김거화 드림'));
  const again = composeMail('consult', draft, { ...CTX, edits: { body: c.body }, extras: [{ name: webName }] });
  assert.ok(again.body.includes('‘' + webName + '’을 내려받아'));
  assert.ok(!again.body.includes(file));
  assert.doesNotMatch(composeMail('consult', draft, CTX).body, /건인 경우|80만원|60만원/);
  assert.equal(c.people[0].rate, '(1건당 20만원, 4건 : 80만원)');
  assert.equal(c.people[7].rate, '(1건당 20만원, 3건 : 60만원)');
  assert.match(composeMail('consult', { ...draft, unit: 250000 }, { ...ctx, works: works.slice(0, 2) }).body, /1건당 20만원\)/);
  assert.match(composeMail('consult', draft, { ...ctx, works: [{ fee: 100000 }, { fee: 200000 }] }).body, /1건당 20만원\)/);
});

t('통합본을 첨부하면 기존 메일과 새 메일 모두 간단한 서류 제출 및 선택 안내를 표시하고, 빼면 일반 안내로 돌아온다', () => {
  const original = composeMail('consult', DRAFT, CTX).body;
  const extras = [{ name: webName }];
  for (const ctx of [{}, { edits: { body: original } }, { template: { subject: '제목', body: '검토 부탁드립니다.\n{첨부파일목록}' } }]) {
    const c = composeMail('consult', DRAFT, { ...CTX, ...ctx, extras });
    assert.match(c.body, /담당하신 문건별 자문의견서와 자문비 지급에 필요한 서류.*전문가 이력서, 신분증 사본, 통장 사본, 개인정보 동의서/);
    assert.match(c.body, /첨부된 ‘\[통합본\] 자문의견서 1건\.html’을 내려받아 브라우저에서 열거나 파일 경로를 주소창에 붙여 넣으시면/);
    assert.match(c.body, /자문의견서와 지급 서류를 한 번에 작성·첨부.*통합본 사용은 선택 사항입니다/);
    assert.doesNotMatch(c.body, /ZIP 저장|저장한 ZIP 파일|DOCX 양식/);
    assert.equal(c.body.split('통합본 사용은').length, 2);
    assert.doesNotMatch(c.body, /아울러 자문의견서와 함께|\{제출안내\}/);
    assert.equal(c.body.split('[작성 및 회신 방법]').length, 2);
    const back = composeMail('consult', DRAFT, { ...CTX, edits: { body: c.body }, extras: [{ name: '참고자료.html' }] });
    assert.doesNotMatch(back.body, /통합 HTML|웹파일명|통합본 사용은|첨부 확인 및 ZIP 저장|\{제출안내\}|\[통합본\]/);
    assert.match(back.body, /담당하신 문건별 자문의견서/);
  }
});
const mailEntries = [
  { name: '보고서/검토.pdf', data: '보고서 원문' },
  { name: '양식/자문의견서.docx', data: '의견서 원문' },
  { name: '양식/' + webName, data: '<html>자문 통합본</html>' },
];
const mailZip = buildZip(mailEntries);
const sourceZip = { name: '자문자료.zip', type: 'application/zip', size: mailZip.length, dataUrl: 'data:application/zip;base64,' + Buffer.from(mailZip).toString('base64') };
const mailCtx = { ...CTX, consult: { files: mailEntries.map(({ name }) => ({ src: sourceZip.name, path: name, name: name.split('/').pop() })) } };

await ta('경량 PDF는 메일에만 적용하며 잔여 용량과 원본 복원이 새 첨부에 맞게 갱신된다', async () => {
  doc.body.innerHTML = block;
  const pdf = name => new TextEncoder().encode('%PDF-1.7\n' + name + '\n%%EOF');
  const name = '보고서.pdf';
  const original = pdf('원본 보고서');
  const smaller = pdf('사본');
  const file = { name, type: 'application/pdf', size: MAIL_TOTAL_MAX + 1, dataUrl: 'data:application/pdf;base64,' + Buffer.from(original).toString('base64') };
  let extras = [file];
  const box = createMailBox({ doc, actions: {}, storage: { get: async () => ({}) },
    current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX, extras }),
    saveMailPdfs: changes => { extras = [{ ...file, mailPdfs: changes.get(name) }]; } });
  await settle();
  assert.equal($('gmMailPdfs').hidden, false);
  assert.ok($('gmMailFiles').querySelector('.over'));
  const input = $('gmMailPdfInput');
  Object.defineProperty(input, 'files', { value: [{ name, size: smaller.length, arrayBuffer: async () => smaller.buffer }] });
  input.dispatchEvent(new window.Event('change'));
  assert.ok($('gmMailSend').disabled && $('gmMailDraft').disabled);
  await settle();
  assert.equal($('gmMailFiles').querySelector('.over'), null);
  assert.match($('gmMailPdfNote').textContent, /경량 PDF 1개/);
  assert.equal(box.state.extras[0].size, smaller.length);
  assert.equal($('gmMailPdfReset').hidden, false);
  $('gmMailPdfReset').click();
  await settle();
  assert.ok($('gmMailFiles').querySelector('.over'));
  assert.equal(box.state.extras[0].dataUrl, file.dataUrl);
  assert.equal($('gmMailPdfReset').hidden, true);
});

await ta('자문 카드별로 수신자·직접 쓴 글·보낸 기록을 복원하고, 전환하면 두 번째 발송 확인과 미리보기를 해제한다', async () => {
  const saved = {
    [MAIL_KEY]: { consult: { to: 'old@example.org', subject: '기존 제목', sent: [{ at: 12345, to: ['old@example.org'], subject: '기존 발송' }] } },
    [MAIL_TEMPLATES_KEY]: { consult: { subject: '공통 {자문주제요약}', body: '공통 본문' } },
  };
  const storage = { get: async () => structuredClone(saved), set: async (v) => Object.assign(saved, structuredClone(v)) };
  const first = { kind: 'consult', cardId: 'consult', draft: DRAFT, ctx: CTX, extras: [{ name: webName, dataUrl: 'data:text/html;base64,QQ==' }] };
  const second = { kind: 'consult', cardId: 'consult:2', draft: { ...DRAFT, subject: '두 번째', cases: [{ name: '이위원', email: 'other@example.org' }] }, ctx: CTX };
  let cur = first;
  const boot = async () => {
    doc.body.innerHTML = block;
    const box = createMailBox({ doc, storage, actions: {}, current: () => cur });
    await settle();
    return box;
  };
  let box = await boot();
  assert.equal($('gmMailTo').value, 'old@example.org');
  assert.equal($('gmMailSubject').value, '기존 제목');
  type($('gmMailTo'), 'new@example.org');
  type($('gmMailCc'), 'cc@example.org');
  type($('gmMailBody'), '기존 카드에서 수정한 본문');
  type($('gmMailWebUrl'), 'https://example.org/old');
  $('gmMailPreview').click();
  $('gmMailSend').click();
  assert.ok(box.state.preview && box.state.armed);
  $('gmMailTo').focus();
  cur = second;
  box.update();
  assert.equal($('gmMailTo').value, 'other@example.org');
  assert.equal($('gmMailCc').value, '');
  assert.equal($('gmMailSubject').value, '공통 두 번째');
  assert.match($('gmMailBody').value, /^공통 본문/);
  assert.doesNotMatch($('gmMailBody').value, /기존 카드|통합본/);
  assert.equal($('gmMailSent').textContent, '');
  assert.equal($('gmMailWebUrl').value, '');
  assert.equal(box.state.extras.length, 0);
  assert.equal(box.state.armed, 0);
  assert.ok(!box.state.preview && !$('gmMailBody').hidden);
  type($('gmMailSubject'), '별도 제목');
  $('gmMailTplOpen').click();
  cur = first;
  box.update();
  assert.ok($('gmMailTpl').hidden && !$('gmMailCompose').hidden);
  assert.equal($('gmMailTo').value, 'new@example.org');
  assert.equal($('gmMailCc').value, 'cc@example.org');
  assert.match($('gmMailBody').value, /^기존 카드에서 수정한 본문/);
  assert.match($('gmMailSent').textContent, /기존 발송/);
  await box.flush();
  cur = second;
  box = await boot();
  assert.equal($('gmMailSubject').value, '별도 제목');
  await box.removeCard('consult');
  assert.deepEqual(Object.keys(saved[MAIL_KEY]), ['consult:2']);
  cur = { kind: 'consult', cardId: '' };
  box.update();
  await box.removeCard('consult:2');
  assert.deepEqual(saved[MAIL_KEY], {});
  assert.equal(saved[MAIL_TEMPLATES_KEY].consult.body, '공통 본문');
  assert.equal($('gmMailSubject').value, '');
  assert.ok($('gmMailSend').disabled);
});

await ta('카드 전환 뒤 끝난 첨부 분리와 발송은 새 카드의 첨부·표시·이력에 영향을 주지 않는다', async () => {
  doc.body.innerHTML = block;
  const cases = [{ name: '김위원', email: 'first@example.org', report: '첫 보고서' }];
  let cur = { kind: 'consult', cardId: 'consult', draft: { ...DRAFT, cases }, ctx: CTX };
  const second = { ...cur, cardId: 'consult:2', ctx: mailCtx, extras: [sourceZip] };
  const third = { ...cur, cardId: 'consult:3' };
  let finish;
  const actions = { build: (id, { input }) => ({ record: { input } }), run: () => new Promise(resolve => { finish = resolve; }) };
  const tracked = [];
  const box = createMailBox({ doc, actions, storage: { get: async () => ({}) }, current: () => cur,
    registerConsultMail: async (mail) => { tracked.push(mail); return { ok: true }; } });
  await settle();
  type($('gmMailTo'), 'first@example.org');
  type($('gmMailSubject'), '발송 시점의 제목');
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  assert.ok(box.state.sending);
  cases[0].report = '수정한 보고서';
  cur = second;
  box.update();
  cur = third;
  box.update();
  finish({ ok: true });
  await settle();
  assert.equal($('gmMailStatus').textContent, '');
  assert.equal($('gmMailSent').textContent, '');
  assert.equal(box.state.extras.length, 0);
  assert.deepEqual(box.state.all.consult.sent[0].to, ['first@example.org']);
  assert.deepEqual(tracked[0].assignments, [{ address: 'first@example.org', topics: ['첫 보고서'] }]);
  assert.equal(tracked[0].subject, '발송 시점의 제목');
  assert.ok(!$('gmMailSend').disabled);
  await box.flush();
});

await ta('통합 HTML은 별첨으로 한 번만 표시하고 미리보기, 임시저장과 발송에 같은 링크와 실제 파일을 쓴다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const actions = createDispatcher({ spec: ACTIONS, log: () => {}, now: () => 1 });
  const { calls, fetchFn } = fakeMcp({ tools: [SEND_TOOL, DRAFT_TOOL], reply: () => ({ status: 'success', draft_id: 'abc' }) });
  const stashed = [];
  registerGongmun(actions, {
    bridgeRoot: async () => 'E:\\ws', outlookSettings: async () => ({ fetchFn }),
    stashFiles: async (files) => {
      stashed.push(files);
      return { group: 'fake', files: files.map((f) => ({ name: f.name, path: 'E:\\stash\\' + f.name })) };
    },
    dropStash: async () => {},
  });
  let extras = [sourceZip];
  const draft = { ...DRAFT, cases: [{ name: '김위원', report: '안전성 검토', email: 'kim@example.org' }] };
  const box = createMailBox({ doc, actions, storage: { get: async () => ({}), set: async () => {} },
    preset: async () => ({ me: null, setup: null, today: '2026-12-14' }),
    current: () => ({ kind: 'consult', draft, ctx: mailCtx, extras: extras.map((f) => ({ ...f })) }) });
  await settle();
  const htmlName = '자문의견서 및 비용지급서류 작성.html';
  const names = [mailOf('consult').files[0].name, sourceZip.name, htmlName];
  const rows = () => [...$('gmMailFiles').querySelectorAll('.gm-mail-file')].map((n) => n.textContent);
  assert.deepEqual(rows(), names);
  assert.equal($('gmMailFiles').querySelector('button[data-opinion]').textContent, htmlName);
  assert.match($('gmMailFiles').textContent, /모두 3개/);
  assert.match($('gmMailBody').value, /자문대상 1개 · 자문의견서 양식 1개\n2\) 웹 자문의견서 — 자문의견서 및 비용지급서류 작성\.html/);
  assert.equal($('gmMailWeb').hidden, false);
  $('gmMailPreview').click();
  const rendered = $('gmMailRendered');
  assert.match(rendered.textContent, /웹 자문의견서|통합본 사용은 선택 사항/);
  assert.equal(rendered.querySelector('a'), null);
  type($('gmMailWebUrl'), 'javascript:alert(1)');
  assert.match($('gmMailNeed').textContent, /https:/);
  assert.equal(rendered.querySelector('a'), null);
  $('gmMailDraft').click();
  assert.equal(stashed.length, 0);
  const url = 'https://review.example.org/fire?case=1&lang=ko';
  type($('gmMailWebUrl'), url);
  box.update();
  assert.equal(rendered.querySelector('a').href, url);
  assert.equal(rendered.querySelector('a').textContent, '웹 자문의견서 열기');
  assert.match(rendered.textContent, /자문의견서와 지급 서류를 한 번에 작성·첨부/);
  $('gmMailDraft').click();
  await settle();
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  type($('gmMailWebUrl'), url);
  assert.equal(box.state.armed, 0);
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  const sent = calls.filter((c) => c.msg.method === 'tools/call').map((c) => c.msg.params);
  assert.deepEqual(sent.map((c) => c.name), [DRAFT_TOOL, SEND_TOOL], $('gmMailStatus').textContent);
  assert.equal(stashed.length, 2);
  for (const [i, { arguments: msg }] of sent.entries()) {
    assert.equal(msg.body_type, 'html');
    assert.deepEqual(msg.attachments.map((a) => a.split('\\').pop()), names);
    assert.match(msg.body, /1\. 자문 주제.*<th scope="col">검토요청 문건<\/th>.*href="https:\/\/review\.example\.org\/fire\?case=1&amp;lang=ko".*웹 자문의견서 열기/);
    assert.equal(msg.body.split(htmlName).length, 3, '작성 안내와 실제 첨부 목록에 각 한 번');
    assert.ok(!msg.body.includes(webName));
    assert.equal(msg.body.split('[작성 및 회신 방법]').length, 2);
    assert.match(msg.body, /자문의견서.*신분증 사본, 통장 사본.*통합본 사용은 선택 사항/);
    const [zip, web] = stashed[i];
    const bytes = f => Buffer.from(f.dataUrl.split(',')[1], 'base64');
    assert.equal(web.type, 'text/html');
    assert.equal(bytes(web).toString(), mailEntries[2].data);
    assert.deepEqual(readZip(bytes(zip)).map(({ name, data }) => ({ name, data: Buffer.from(data).toString() })), mailEntries.slice(0, 2));
    assert.equal(zip.size, bytes(zip).length);
  }
  assert.equal(sent[0].arguments.body, sent[1].arguments.body);
  extras = [];
  box.update();
  assert.deepEqual(rows(), names.slice(0, 1));
  assert.equal($('gmMailWebUrl').value, '');
  assert.ok($('gmMailWeb').hidden);
  assert.doesNotMatch(rendered.innerHTML, /통합본|review\.example|웹 자문의견서/);
});

await ta('웹 첨부를 분리할 때 선택을 해제하면 이전 결과를 버린다. 손상된 통합본은 임시저장과 발송을 모두 막는다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  let extras = [];
  const box = createMailBox({ doc, actions: {}, storage: { get: async () => ({}) },
    current: () => ({ kind: 'consult', draft: DRAFT, ctx: mailCtx, extras }) });
  await settle();
  extras = [sourceZip];
  box.update();
  assert.ok($('gmMailSend').disabled && $('gmMailDraft').disabled);
  extras = [];
  box.update();
  await settle();
  assert.equal(box.state.extras.length, 0);
  assert.ok(!$('gmMailSend').disabled && !$('gmMailDraft').disabled);
  extras = [{ ...sourceZip, dataUrl: 'data:application/zip;base64,UEsDBA==' }];
  box.update();
  await settle();
  assert.ok($('gmMailSend').disabled && $('gmMailDraft').disabled);
  assert.match($('gmMailNeed').textContent, /웹 파일을 분리하지 못했습니다/);
  assert.equal(box.state.extras.length, 0);
});

t('검토요청 문건 표가 없어도 외부 HTTPS 링크만 버튼으로 넣으며 본문 HTML은 글자로 보인다', () => {
  const message = (url) => mailBody('안녕하십니까.\n<script>예시</script>\n아울러 제출 바랍니다.', '', 'text', '', { url });
  const valid = message('https://review.example.org/');
  assert.equal(valid.bodyType, 'html');
  assert.match(valid.body, /&lt;script&gt;.*웹 자문의견서 열기.*아울러/);
  assert.doesNotMatch(valid.body, /<table|자문위원별 검토요청 문건/);
  for (const bad of ['', 'file:///c:/test.html', 'data:text/html,123', 'https://localhost/1', 'https://user:pw@example.com/']) {
    assert.equal(message(bad).bodyType, 'text');
    assert.match(message(bad).body, /통합 HTML 파일을 내려받아 브라우저에서/);
  }
});

console.log('위원별로 따로 보내기(2026-12-15 사용자 지정: "이거 자문위원별로 따로따로 메일 보낼 수 있게 해줘, 본문 표도 따로따로.")');
t('4번 자문에 추가한 문서는 한 통·위원별 메일에서 4-1·4-2로 안내하고 회신은 한 건으로 센다', () => {
  const works = ['선적 전 점검과 화재 예방', '화재 탐지와 비상 대응', 'IMO 정보문서', '2차 폭발 실증시험 결과보고서']
    .map((title, i) => ({ id: 'w' + i, report: '[자문' + (i + 1) + '] 본문 - ' + title }));
  const files = works.map(w => ({ work: w.id, tab: 'works', name: w.report + '.pdf' }));
  const experts = [
    { name: '가위원', email: 'a@test.org', works: works.map(w => w.id) },
    { name: '나위원', email: 'b@test.org', works: ['w3'] },
  ];
  const consult = { edited: true, works, files, experts };
  const compose = () => composeMail('consult', { ...DRAFT, method: '서면' }, { ...CTX, consult, works });
  assert.deepEqual(compose().people[1].documents, ['[자문4] 2차 폭발 실증시험 결과보고서']);
  files[3].name = '[자문4-1] 본문 - 2차 폭발 실증시험 결과보고서.pdf';
  files.push({ work: 'w3', tab: 'works', name: '[자문4-2] 본문 - SOC별 안전성 시험분석 보고서(추가).pdf' });
  const c = compose();
  const pair = ['[자문4-1] 2차 폭발 실증시험 결과보고서', '[자문4-2] SOC별 안전성 시험분석 보고서(추가)'];
  assert.deepEqual(c.people[0].documents, ['[자문1] 선적 전 점검과 화재 예방', '[자문2] 화재 탐지와 비상 대응', '[자문3] IMO 정보문서', ...pair]);
  assert.deepEqual(c.people[1].documents, pair);
  assert.deepEqual(c.people.map(p => [p.count, p.rate]), [[4, '(1건당 20만원, 4건 : 80만원)'], [1, '(1건 : 20만원)']]);
  assert.equal(c.table.split(pair.join('<br>')).length - 1, 2);
  assert.ok(c.people[1].table.includes(pair.join('<br>')));
  assert.doesNotMatch(c.table, /담당 문건|자문5|본문 -|\[자문4-1\] \[자문/);
  assert.deepEqual(consultMailAssignments(['b@test.org'], undefined, consult)[0].topics, ['2차 폭발 실증시험 결과보고서']);
});

await ta('이전 자문 주제 목록을 위원별 표로 바꾼다. 변경사항은 유지하고 자문4의 두 문서는 한 건으로 계산한다', async () => {
  doc.body.innerHTML = block;
  const works = ['화재 예방', '비상 대응', '다른 위원 문건', '시험 결과'].map((report, i) => ({ id: 'w' + (i + 1), report }));
  const files = ['시험 결과', '추가 분석'].map((title, i) => ({ work: 'w4', tab: 'works', name: '[자문4-' + (i + 1) + '] 본문 - ' + title + '.pdf' }));
  const experts = [
    { name: '최정환', title: '교수', email: 'choi@test.org', works: ['w1', 'w2', 'w4'] },
    { name: '다른위원', email: 'other@test.org', works: ['w3'] },
  ];
  const ctx = { ...CTX, consult: { edited: true, works, files, experts } };
  const draft = { ...DRAFT, method: '서면', unit: 200000, subject: '' };
  const notice = '어제 자문 요청 메일을 보내 드렸는데, 보고서 1건 누락으로 다시 보내 드립니다.\n변경사항\n- 자문4-1, 자문4-2 로 추가 배정했습니다.';
  const body = '수신자 제위\n\n' + notice + '\n\n1. 자문 주제\n{자문주제목록}\n2. 자문 일자: {자문기간}\n3. 자문 방식 및 비용: {자문방식장소}{서면자문료}';
  const saved = { [MAIL_KEY]: { consult: { split: true, off: ['other@test.org'] } },
    [MAIL_TEMPLATES_KEY]: { consult: { subject: '추가 검토 요청 · {자문주제요약}', body } } };
  const drafts = [];
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft, ctx }),
    storage: { get: async () => saved, set: async () => {} },
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async ({ input }) => { drafts.push(input); return { ok: true, draftId: 'd' }; } } });
  await settle();
  const position = '1. 자문 주제\n{검토요청문건표}\n2. 자문 일자';
  assert.equal($('gmMailSubject').value, '추가 검토 요청 · 화재 예방 외 2건');
  assert.ok($('gmMailBody').value.includes(position));
  assert.ok($('gmMailBody').value.includes(notice));
  $('gmMailTplOpen').click();
  assert.ok($('gmMailTplBody').value.includes(position));
  $('gmMailTplPreview').click();
  const preview = $('gmMailTplResultBody').innerHTML;
  assert.equal($('gmMailTplResultSubject').textContent, '추가 검토 요청 · 화재 예방 외 2건');
  $('gmMailTplCancel').click();
  $('gmMailPreview').click();
  assert.equal($('gmMailRendered').innerHTML, preview);
  assert.equal($('gmMailRendered').querySelectorAll('table').length, 1);
  assert.match(preview, /최정환 교수님.*보고서 1건 누락.*변경사항.*자문4-1, 자문4-2 로 추가.*1\. 자문 주제.*<table .*<\/table>.*2\. 자문 일자.*3\. 자문 방식 및 비용: 서면\(1건당 20만원, 3건 : 60만원\)/);
  assert.doesNotMatch(preview, /자문3|다른 위원 문건|다른위원|<strong>검토요청 문건|\{검토요청문건표\}|\{자문주제목록\}/);
  assert.deepEqual(preview.match(/\[자문[\d-]+\]/g), ['[자문1]', '[자문2]', '[자문4-1]', '[자문4-2]']);
  assert.equal($('gmMailRendered').querySelector('tbody td:last-child').innerHTML,
    '[자문1] 화재 예방<br>[자문2] 비상 대응<br>[자문4-1] 시험 결과<br>[자문4-2] 추가 분석');
  $('gmMailDraft').click();
  await settle();
  assert.deepEqual(drafts.map((m) => [m.to, m.body]), [[['choi@test.org'], preview]]);
  assert.equal(drafts[0].subject, '추가 검토 요청 · 화재 예방 외 2건');
  const title = $('gmMailSubject');
  title.focus();
  assert.equal(title.value, '추가 검토 요청 · {자문주제요약}');
  type(title, title.value + ' (수정)');
  title.blur();
  $('gmMailPeople').querySelector('[data-pick="other@test.org"]').click();
  assert.equal(title.value, '추가 검토 요청 · 다른 위원 문건 (수정)');
  $('gmMailModeOne').click();
  assert.equal(title.value, '추가 검토 요청 · 화재 예방 외 3건 (수정)');
  const items = works.map((w, i) => '   [자문' + (i + 1) + '] ' + w.report).join('\n');
  const edited = composeMail('consult', draft, { ...ctx, edits: { body: body.replace('{자문주제목록}', items) } });
  assert.ok(edited.body.includes(position));
  assert.ok(edited.body.includes(notice));
  await box.flush();
});

await ta('위원별 서면 자문은 기존 초안의 번호 목록을 배정표로 바꾸고, 공통 수정 후에도 각 위원의 최신 합계를 쓴다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const works = ['첫째', '둘째', '셋째', '넷째'].map((topic, i) => ({ id: 'w' + i, topic }));
  const experts = [
    { name: '김가', email: 'a@test.org', works: ['w0', 'w2', 'w3'], grade: 'AAA' },
    { name: '김나', email: 'b@test.org', works: ['w1', 'w3'] },
    { name: '김다', email: 'c@test.org', works: [] },
  ];
  const consult = { edited: true, works, files: [], experts, hours: 4 };
  const draft = { ...DRAFT, method: '서면', unit: 200000, subject: '' };
  const body = '수신자 제위\n\n1. 자문 주제\n   1) 첫째\n   2) 둘째\n   3) 셋째\n   4) 넷째\n2. 자문 일자: 직접 입력\n'
    + '3. 자문 방식: 서면(1건당 20만원, 4건인 경우 80만원)\n\n1) 별도 안내';
  const runs = [];
  const box = createMailBox({ doc, storage: { get: async () => ({ [MAIL_KEY]: { consult: { split: true, body } } }) },
    current: () => ({ kind: 'consult', draft, ctx: { ...CTX, consult } }),
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async ({ input }) => { runs.push(input); return { ok: true, draftId: 'draft' }; } } });
  await settle();
  const editor = $('gmMailBody');
  const pick = i => $('gmMailPeople').querySelectorAll('[data-pick]')[i].click();
  assert.match(editor.value, /1\. 자문 주제\n\{검토요청문건표\}\n2\. 자문 일자: 직접 입력/);
  assert.match(editor.value, /3\. 자문 방식 및 비용: 서면\(1건당 20만원, 3건 : 60만원\)/);
  type(editor, editor.value.replace('별도 안내', '수정 공지'));
  assert.match(box.state.all.consult.body, /서면\{서면자문료\}/);
  assert.doesNotMatch(box.state.all.consult.body, /60만원|80만원/);
  pick(1);
  assert.match(editor.value, /2건 : 40만원/);
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  works[1].fee = 155000;
  works[1].method = '대면';
  box.update();
  assert.equal(box.state.armed, 0);
  assert.match(editor.value, /면담.*155,000원.*서면.*20만원.*355,000원/);
  works[1].method = '서면';
  box.update();
  assert.match(editor.value, /서면\(1건당 20만원, 2건 : 40만원\)/);
  $('gmMailPreview').click();
  const preview = $('gmMailRendered').innerHTML;
  assert.match(preview, /1\. 자문 주제.*<table .*\[자문2\] 둘째<br>\[자문4\] 넷째.*<\/table>.*2\. 자문 일자.*2건 : 40만원/);
  assert.doesNotMatch(preview, /첫째|셋째|355,000원|건인 경우|60만원/);
  $('gmMailDraft').click();
  await settle();
  assert.match(runs[0].body, /김가 위원님.*3건 : 60만원/);
  assert.equal(runs[1].body, preview);
  assert.doesNotMatch(runs[2].body, /건당|만원|355,000원|\{서면자문료\}/);
  assert.doesNotMatch(runs[2].body, /첫째|둘째|셋째|넷째|\{검토요청문건표\}/);
  assert.deepEqual(runs.map(m => m.subject), ['[서면 자문 요청] 첫째 외 2건', '[서면 자문 요청] 둘째 외 1건', '[서면 자문 요청] 공통 안내']);
  assert.ok(runs.every(m => m.body.includes('1) 수정 공지') && m.body.includes('일자: 직접 입력')));
  await box.flush();
});

const EACH_CASES = [
  { name: '김위원', title: '교수', email: 'kim@a.org', report: '문서 A.pdf' }, { name: '김위원', title: '교수', email: 'kim@a.org', report: '문서 B.pdf' },
  { name: '이위원', title: '책임연구원님', email: 'lee@b.org', report: '문서 B.pdf' }, { name: '박위원', email: '', report: '문서 A.pdf' },
];
t('consultMailPeople — 위원마다 한 통(같은 사람의 여러 줄은 하나), 받는 주소는 그 위원 것뿐, 표에는 그 위원의 행만. 주소 없는 위원도 선다(보낼 수 없다)', () => {
  const people = consultMailPeople(EACH_CASES, EACH_CASES, null);
  assert.deepEqual(people.map((p) => p.greeting), ['김위원 교수님', '이위원 책임연구원님', '박위원 위원님']);
  assert.deepEqual(people.map((p) => [p.key, p.name, p.to, p.documents]), [
    ['kim@a.org', '김위원', ['kim@a.org'], ['[자문1] 문서 A', '[자문2] 문서 B']], ['lee@b.org', '이위원', ['lee@b.org'], ['[자문2] 문서 B']], ['name:박위원', '박위원', [], ['[자문1] 문서 A']],
  ]);
  assert.match(people[0].table, /<tbody><tr><td align="center">김위원<\/td><td>\[자문1\] 문서 A<br>\[자문2\] 문서 B<\/td><\/tr><\/tbody>/);
  assert.match(people[1].table, /<td>\[자문2\] 문서 B<\/td>/);
  assert.doesNotMatch(people[0].table, /이위원|박위원/);
  assert.doesNotMatch(people[1].table, /김위원/);
  // 자문위원 탭을 고친 뒤 — 명단은 experts, 미배정 위원은 표 없이 선다. composeMail 이 같은 것을 people 로 낸다.
  const model = { edited: true, hours: null, files: [], works: [{ id: 'w1', report: '문서 A.pdf', topic: '' }, { id: 'w2', report: '문서 B.pdf', topic: '' }],
    experts: [{ id: 'e1', name: '김위원', org: '가대학', email: 'KIM@a.org', works: ['w1', 'w2'] }, { id: 'e2', name: '이위원', email: 'lee@b.org', works: [] }] };
  const c = composeMail('consult', { ...DRAFT, cases: [] }, { ...CTX, consult: model, works: model.works });
  assert.deepEqual(c.people.map((p) => [p.key, p.to, p.documents, !!p.table]), [['kim@a.org', ['KIM@a.org'], ['[자문1] 문서 A', '[자문2] 문서 B'], true], ['lee@b.org', ['lee@b.org'], [], false]]);
  assert.equal(consultMailPeople(model.experts, EACH_CASES, model)[0].greeting, '김위원 교수님', '예전 위원 명단에 빠진 직위는 같은 이름과 주소의 자문 건에서 보완한다');
  assert.match(c.table, /김위원/, '한 통으로 보낼 때의 표는 그대로');
  // 1. 자문 주제가 없는 자유 형식에서는 자문 방식 뒤에 표를 넣는다.
  const one = mailBody('본문\n3. 자문 방식: 서면\n끝', people[1].table, 'text', '', null, ONE_TABLE_HEADING);
  assert.match(one.body, /3\. 자문 방식: 서면.*<table .*<\/table>.*끝/);
  assert.match(one.body, /<th scope="col">검토요청 문건<\/th>/);
  assert.doesNotMatch(one.body, /자문위원별|김위원/);
});

await ta('위원별로 — 받는 사람 칸 대신 위원 줄, 표·미리보기는 고른 위원 것. 두 번 눌러 체크한 위원마다 한 통(진짜 디스패처·gongmun.mail), 회신 추적은 같은 묶음으로 한 통씩. 보낸 위원은 체크가 풀리고, 실패하면 거기서 멈춘다', async () => {
  doc.body.innerHTML = `<section id="gongmun" class="gongmun">${block}</section>`;
  const sent = [];
  let failFor = '';
  const d = createDispatcher({ spec: ACTIONS, log: () => {}, now: () => 1765700000000 });
  registerGongmun(d, {
    sendMail: async (m) => {
      if (m.to.includes(failFor)) throw Object.assign(new Error('메일을 보내지 못했습니다 — 서버 오류'), { kind: 'send' });
      sent.push(m);
      return { ok: true, to: m.to, cc: m.cc, subject: m.subject, attachments: m.attachments.map((f) => f.name) };
    },
    bridgeRoot: async () => 'E:\\ws', outlookSettings: async () => ({ url: 'u', userEmail: '' }),
  });
  const saved = {};
  const tracked = [];
  let clock = 1765700000000;
  const draft = { ...DRAFT, method: '서면', cases: EACH_CASES };
  const box = createMailBox({ doc, storage: { get: async () => ({}), set: async (v) => Object.assign(saved, structuredClone(v)) }, actions: d,
    waitForNext: async () => {},
    current: () => ({ kind: 'consult', draft, ctx: CTX }), now: () => (clock += 1000),
    registerConsultMail: async (mail) => { tracked.push(mail); return { ok: true }; },
    preset: async () => ({ me: '김거화', setup: null, today: '2026-12-14' }) });
  await settle();
  assert.ok(!$('gmMailMode').hidden && $('gmMailModeOne').getAttribute('aria-pressed') === 'true');
  assert.ok($('gmMailPeople').hidden && !$('gmMailTo').hidden);
  type($('gmMailCc'), 'admin@krs.co.kr');
  $('gmMailModeEach').click();
  assert.equal($('gmMailModeEach').getAttribute('aria-pressed'), 'true');
  assert.equal($('gmMailGreeting').hidden, false);
  assert.equal($('gmMailGreeting').textContent, '김위원 교수님');
  assert.match($('gmMailBody').value, /^안녕하십니까/);
  assert.ok($('gmMailTo').hidden && !$('gmMailPeople').hidden);
  const rows = () => [...$('gmMailPeople').querySelectorAll('.gm-mail-person')];
  assert.deepEqual(rows().map((li) => [li.querySelector('.gm-mail-name').textContent, li.querySelector('input').checked, li.querySelector('input').disabled]),
    [['김위원', true, false], ['이위원', true, false], ['박위원', false, true]]);
  assert.match($('gmMailPeople').textContent, /모두2\/3명/);
  assert.match($('gmMailNeed').textContent, /메일 주소가 없는 자문위원 1명: 박위원/);
  assert.equal($('gmMailSend').textContent, '위원별로 보내기');
  // 표는 고른 위원(처음엔 첫 위원) 것 — 이름을 누르면 바뀐다. 미리보기에는 그 위원에게 가는 메일 전체.
  assert.match($('gmMailAssignLabel').textContent, /^김위원 위원 검토요청 문건/);
  assert.match($('gmMailRendered').innerHTML, /김위원/);
  assert.doesNotMatch($('gmMailRendered').innerHTML, /이위원/);
  rows()[1].querySelector('[data-pick]').click();
  assert.equal($('gmMailGreeting').textContent, '이위원 책임연구원님');
  assert.match($('gmMailAssignLabel').textContent, /^이위원 위원 검토요청 문건/);
  assert.match($('gmMailRendered').innerHTML, /이위원.*문서 B/);
  assert.doesNotMatch($('gmMailRendered').innerHTML, /김위원|문서 A/);
  assert.ok(rows()[1].classList.contains('picked'));
  $('gmMailPreview').click();
  assert.match($('gmMailAssignLabel').textContent, /^이위원 위원에게 가는 메일 lee@b\.org/);
  assert.ok($('gmMailGreeting').hidden);
  assert.match($('gmMailRendered').innerHTML, /이위원 책임연구원님<br><br>안녕하십니까.*1\. 자문 주제.*<table.*이위원.*\[자문2\] 문서 B.*<\/table>.*2\. 자문 일자/);
  const preview = $('gmMailRendered').innerHTML;
  $('gmMailPreview').click();
  $('gmMailTplOpen').click();
  $('gmMailTplPreview').click();
  assert.equal($('gmMailTplResultBody').innerHTML, preview);
  $('gmMailTplCancel').click();
  // 두 번 눌러 보낸다 — 위원마다 한 통, 받는 사람은 그 위원뿐, 참조·제목·첨부는 같고 표는 그 위원의 행만.
  $('gmMailSend').click();
  assert.equal($('gmMailSend').textContent, '한 번 더 눌러 보내기 · 위원별 2통');
  assert.equal(sent.length, 0);
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(sent.map((m) => [m.to, m.cc, m.subject, m.bodyType]), [
    [['kim@a.org'], ['admin@krs.co.kr'], '[서면 자문 요청] MVDC 반도체 차단기 절연 설계 검토', 'html'], [['lee@b.org'], ['admin@krs.co.kr'], '[서면 자문 요청] MVDC 반도체 차단기 절연 설계 검토', 'html'],
  ]);
  assert.match(sent[0].body, /1\. 자문 주제.*<table.*김위원.*\[자문1\] 문서 A<br>\[자문2\] 문서 B.*<\/table>.*2\. 자문 일자/);
  assert.doesNotMatch(sent[0].body, /<strong>검토요청 문건<\/strong>|\{검토요청문건표\}/);
  assert.match(sent[0].body, /김위원 교수님<br><br>안녕하십니까/);
  assert.match(sent[0].body, /3\. 자문 방식 및 비용: 서면\(1건당 20만원, 2건 : 40만원\)/);
  assert.match(sent[1].body, /3\. 자문 방식 및 비용: 서면\(1건 : 20만원\)/);
  assert.doesNotMatch(sent[1].body, /40만원|건인 경우|\{서면자문료\}/);
  assert.doesNotMatch(sent[0].body, /수신자 제위|이위원|박위원|자문위원별/);
  assert.equal(sent[1].body, preview);
  assert.match(sent[1].body, /이위원.*\[자문2\] 문서 B/);
  assert.doesNotMatch(sent[1].body, /김위원/);
  assert.deepEqual(sent.map((m) => m.attachments.length), [1, 1]);
  // 회신 추적 — 한 통씩, 같은 묶음 표시, 그 위원의 담당 건
  assert.equal(tracked.length, 2);
  assert.ok(tracked[0].batch && tracked[0].batch === tracked[1].batch);
  assert.deepEqual(tracked.map((x) => [x.to, x.assignments]), [
    [['kim@a.org'], [{ address: 'kim@a.org', topics: ['문서 A', '문서 B'] }]], [['lee@b.org'], [{ address: 'lee@b.org', topics: ['문서 B'] }]],
  ]);
  assert.match($('gmMailStatus').textContent, /^보냈습니다 — 위원별 2통\(김위원 · 이위원\) · 참조 1 · 첨부 1 · 메일 탭에 회신 추적 2건을 등록했습니다\./);
  assert.deepEqual(rows().map((li) => li.querySelector('input').checked), [false, false, false], '보낸 위원은 체크가 풀린다');
  assert.ok(rows().slice(0, 2).every((li) => /보냄 \d\d-\d\d \d\d:\d\d/.test(li.textContent)));
  assert.match($('gmMailSent').textContent, /위원별 2통 — 김위원 · 이위원 · 참조 1 · 첨부 1/);
  assert.equal($('gmMailSent').children.length, 1);
  // 다시 누르면 보낼 위원이 없다
  $('gmMailSend').click();
  assert.match($('gmMailStatus').textContent, /^보내지 못합니다 — 보낼 자문위원/);
  // 모두 체크 → 두 번째 위원에서 실패하면 거기서 멈추고, 보낸 위원만 풀린다. 같은 제목이라 같은 묶음.
  const all = $('gmMailPeople').querySelector('[data-all]');
  all.checked = true;
  all.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.deepEqual(rows().map((li) => li.querySelector('input').checked), [true, true, false]);
  failFor = 'lee@b.org';
  $('gmMailSend').click();
  $('gmMailSend').click();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(sent.length, 3);
  assert.ok($('gmMailStatus').classList.contains('bad'));
  assert.match($('gmMailStatus').textContent, /^보냈습니다 — 위원별 1통\(김위원\).*— 이위원 위원 — 메일을 보내지 못했습니다 — 서버 오류/);
  assert.deepEqual(rows().map((li) => li.querySelector('input').checked), [false, true, false]);
  assert.equal(tracked.length, 3);
  assert.equal(tracked[2].batch, tracked[0].batch);
  await box.flush();
  assert.equal(saved[MAIL_KEY].consult.split, true);
  assert.deepEqual(saved[MAIL_KEY].consult.off, ['kim@a.org']);
  // 한 통으로 돌아가면 받는 사람 칸과 모든 위원의 표
  $('gmMailModeOne').click();
  assert.ok($('gmMailGreeting').hidden);
  assert.match($('gmMailBody').value, /^수신자 제위\n\n안녕하십니까/);
  assert.ok(!$('gmMailTo').hidden && $('gmMailPeople').hidden);
  assert.match($('gmMailAssignLabel').textContent, /^자문위원별 검토요청 문건/);
  assert.match($('gmMailRendered').innerHTML, /김위원.*이위원.*박위원/);
  assert.equal($('gmMailSend').textContent, '메일 보내기');
});

await ta('위원별 발송은 첫 통부터 바로 보내고 다음 통마다 5분 대기한다. 중지 후 남은 한 명만 다시 보내며 임시저장·한 통 발송은 기다리지 않는다', async () => {
  doc.body.innerHTML = block;
  const cases = ['가', '나', '다'].map((name, i) => ({ name, email: 'person' + i + '@example.org' }));
  const addresses = cases.map((p) => p.email);
  const sent = [], drafts = [], tracked = [], waits = [];
  const saved = {};
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft: { ...DRAFT, cases }, ctx: CTX }),
    storage: { get: async () => ({}), set: async (v) => Object.assign(saved, structuredClone(v)) },
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async ({ action, input }) => {
        (action === 'gongmun.maildraft' ? drafts : sent).push(input.to);
        return { ok: true, draftId: 'd' };
      } },
    registerConsultMail: async (m) => { tracked.push(m.to); return { ok: true }; },
    waitForNext: (ms, signal) => new Promise((resolve) => {
      waits.push({ ms, signal, finish: resolve });
      signal.addEventListener('abort', () => resolve(), { once: true });
    }) });
  await settle();
  const send = async () => { $('gmMailSend').click(); $('gmMailSend').click(); await settle(); };
  const checked = () => [...$('gmMailPeople').querySelectorAll('[data-key]:checked')].map((el) => el.dataset.key);
  $('gmMailModeEach').click();
  assert.match($('gmMailCadence').textContent, /5분 간격/);
  $('gmMailDraft').click();
  await settle();
  assert.deepEqual(drafts, addresses.map((a) => [a]));
  assert.equal(waits.length, 0);
  assert.deepEqual(checked(), addresses);
  await send();
  for (const count of [1, 2]) {
    const done = addresses.slice(0, count);
    assert.deepEqual(sent, done.map((a) => [a]));
    assert.deepEqual(tracked, sent);
    assert.deepEqual(checked(), addresses.slice(count));
    assert.deepEqual(saved[MAIL_KEY].consult.off, done);
    assert.deepEqual(saved[MAIL_KEY].consult.sent.map((m) => m.to).reverse(), sent);
    assert.equal(waits.length, count);
    assert.equal(waits[count - 1].ms, 300000);
    assert.equal(waits[count - 1].signal.aborted, false);
    assert.match($('gmMailStatus').textContent, /다음 발송 예정 \d{2}:\d{2}:\d{2}/);
    assert.ok(!$('gmMailStop').hidden && !$('gmMailStop').disabled);
    if (count === 1) waits[0].finish();
    else $('gmMailStop').click();
    await settle();
  }
  assert.ok(waits[1].signal.aborted);
  assert.ok($('gmMailStop').hidden && !$('gmMailSend').disabled);
  assert.deepEqual(checked(), [addresses[2]]);
  assert.match($('gmMailCadence').textContent, /1명 · 다 위원/);
  assert.equal(sent.length, 2);
  await send();
  assert.deepEqual(sent, addresses.map((a) => [a]));
  assert.deepEqual(tracked, sent);
  assert.deepEqual(checked(), []);
  assert.equal(waits.length, 2);
  $('gmMailModeOne').click();
  await send();
  assert.deepEqual(sent[3], addresses);
  assert.equal(waits.length, 2);
  await box.flush();
});

await ta('패널을 닫거나 카드를 바꾸면 실제 대기 타이머를 취소하고 다음 위원에게 보내지 않는다', async () => {
  for (const close of [true, false]) {
    doc.body.innerHTML = block;
    const cases = [{ name: '가', email: 'a@example.org' }, { name: '나', email: 'b@example.org' }];
    const sent = [];
    let cardId = 'consult:1';
    const box = createMailBox({ doc, current: () => ({ kind: 'consult', cardId, draft: { ...DRAFT, cases }, ctx: CTX }),
      storage: { get: async () => ({}), set: async () => {} },
      actions: { build: (action, { input }) => ({ record: { input, hash: 'h' } }),
        run: async ({ input }) => { sent.push(input.to); return { ok: true }; } } });
    await settle();
    $('gmMailModeEach').click();
    $('gmMailSend').click();
    $('gmMailSend').click();
    await settle();
    assert.equal(box.state.sending, true);
    if (close) window.dispatchEvent(new window.Event('pagehide'));
    else { cardId = 'consult:2'; box.update(); }
    await settle();
    assert.equal(box.state.sending, false);
    assert.deepEqual(sent, [[cases[0].email]]);
    assert.deepEqual(box.state.all['consult:1'].off, [cases[0].email]);
    assert.ok($('gmMailStop').hidden);
  }
});

await ta('중간 위원 발송이 실패하면 다음 대기와 발송을 중단하고 실패한 위원부터 체크를 남긴다', async () => {
  doc.body.innerHTML = block;
  const cases = ['가', '나', '다'].map((name, i) => ({ name, email: 'person' + i + '@example.org' }));
  const events = [];
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft: { ...DRAFT, cases }, ctx: CTX }),
    storage: { get: async () => ({}), set: async () => {} },
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async ({ input }) => {
        events.push(input.to[0]);
        if (input.to[0] === cases[1].email) throw new Error('모의 발송 실패');
        return { ok: true };
      } },
    waitForNext: async (ms) => { events.push(ms); } });
  await settle();
  $('gmMailModeEach').click();
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  assert.deepEqual(events, [cases[0].email, 300000, cases[1].email]);
  assert.match($('gmMailStatus').textContent, /모의 발송 실패/);
  assert.deepEqual([...$('gmMailPeople').querySelectorAll('[data-key]:checked')].map((el) => el.dataset.key), [cases[1].email, cases[2].email]);
  assert.ok($('gmMailStop').hidden && !$('gmMailSend').disabled);
  await box.flush();
});

await ta('저장해 둔 단체 인사만 위원별로 바꾸고 공통 편집 내용과 개인별 호칭을 분리한다', async () => {
  doc.body.innerHTML = '<section id="gongmun" class="gongmun">' + block + '</section>';
  const saved = { [MAIL_KEY]: { consult: { split: true, subject: '자문 요청(수정)', body: '수신자 제위\n\n직접 쓴 문장' } } };
  const experts = [
    { name: '한지우', email: 'one@test.org', title: ' 팀장 ', works: [] },
    { name: '한지우', email: 'two@test.org', title: '', works: [] },
  ];
  const draft = { ...DRAFT, cases: [{ name: '한지우', email: 'one@test.org', title: '과장' }] };
  const consult = { edited: true, files: [], works: [], experts };
  const runs = [];
  const actions = {
    build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
    run: async ({ input }) => { runs.push(input); return { ok: true, draftId: 'draft' }; },
  };
  const box = createMailBox({ doc, actions, storage: { get: async () => saved, set: async (v) => Object.assign(saved, structuredClone(v)) },
    current: () => ({ kind: 'consult', draft, ctx: { ...CTX, consult } }) });
  await settle();
  const greeting = $('gmMailGreeting');
  const body = $('gmMailBody');
  assert.equal(greeting.textContent, '한지우 팀장님');
  assert.equal(body.value, '직접 쓴 문장');
  type(body, '수신자 제위\n\n직접 쓴 문장');
  assert.equal(body.value, '직접 쓴 문장', '메일을 통째로 붙여 넣어도 단체 인사는 중복되지 않는다');
  type(body, body.value + '\n추가 안내');
  const toggleFirst = () => $('gmMailPeople').querySelector('[data-key="one@test.org"]').click();
  toggleFirst();
  assert.equal(greeting.textContent, '한지우 위원님', '동명이인의 직위는 쓰지 않는다');
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  experts[1].title = '교수님';
  box.update();
  assert.equal(box.state.armed, 0, '표가 없어도 직위가 바뀌면 보내기 확인을 해제한다');
  assert.equal(greeting.textContent, '한지우 교수님');
  toggleFirst();
  $('gmMailDraft').click();
  await settle();
  assert.deepEqual(runs.map((m) => [m.to[0], m.bodyType, m.body.split('\n')[0]]),
    [['one@test.org', 'text', '한지우 팀장님'], ['two@test.org', 'text', '한지우 교수님']]);
  for (const m of runs) {
    assert.match(m.body, /님\n\n직접 쓴 문장\n추가 안내/);
    assert.doesNotMatch(m.body, /수신자 제위|님님/);
  }
  await box.flush();
  assert.equal(saved[MAIL_KEY].consult.body, '수신자 제위\n\n직접 쓴 문장\n추가 안내');
  $('gmMailModeOne').click();
  assert.equal(body.value, saved[MAIL_KEY].consult.body);
  type(body, '직접 쓴 인사\n본문에서 언급한 수신자 제위');
  $('gmMailModeEach').click();
  assert.ok(greeting.hidden);
  $('gmMailPreview').click();
  assert.match($('gmMailRendered').textContent, /^직접 쓴 인사\n본문에서 언급한 수신자 제위/);
  await box.flush();
});

await ta('위원별 임시저장은 체크한 위원마다 초안 한 통(보낸 기록·체크는 그대로), 메일 보내기 완료는 위원마다 보낸 편지함을 찾아 같은 묶음으로 등록한다', async () => {
  doc.body.innerHTML = `<section id="gongmun" class="gongmun">${block}</section>`;
  const runs = [];
  const actions = {
    build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
    run: async (record) => { runs.push(record); return { ok: true, draftId: 'd' + runs.length, webLink: '' }; },
  };
  const tracked = [];
  const box = createMailBox({ doc, actions, storage: { get: async () => ({ [MAIL_KEY]: { consult: { split: true, off: ['lee@b.org'] } } }), set: async () => {} },
    current: () => ({ kind: 'consult', draft: { ...DRAFT, cases: EACH_CASES }, ctx: CTX }),
    registerConsultMail: async (mail) => { tracked.push(mail); return mail.to[0] === 'kim@a.org' ? { ok: true } : { ok: false, error: { kind: 'notfound' } }; } });
  await settle();
  assert.ok(!$('gmMailPeople').hidden, '저장한 보내는 방식을 되살린다');
  assert.deepEqual([...$('gmMailPeople').querySelectorAll('.gm-mail-person input')].map((x) => x.checked), [true, false, false]);
  const all = $('gmMailPeople').querySelector('[data-all]');
  assert.ok(all.indeterminate);
  all.checked = true;
  all.dispatchEvent(new window.Event('change', { bubbles: true }));
  $('gmMailDraft').click();
  await settle();
  assert.deepEqual(runs.map((r) => [r.action, r.input.to]), [['gongmun.maildraft', ['kim@a.org']], ['gongmun.maildraft', ['lee@b.org']]]);
  assert.match(runs[0].input.body, /김위원 교수님<br><br>안녕하십니까/);
  assert.match(runs[1].input.body, /이위원 책임연구원님<br><br>안녕하십니까/);
  assert.match(runs[0].input.body, /1\. 자문 주제.*<th scope="col">검토요청 문건<\/th>.*\[자문1\] 문서 A<br>\[자문2\] 문서 B.*<\/table>.*2\. 자문 일자/);
  assert.match(runs[1].input.body, /<td>\[자문2\] 문서 B<\/td>/);
  assert.match($('gmMailStatus').textContent, /^Outlook 임시보관함에 위원별 2통 저장했습니다$/);
  assert.equal(box.state.all.consult.sent.length, 0);
  assert.deepEqual([...$('gmMailPeople').querySelectorAll('.gm-mail-person input')].map((x) => x.checked), [true, true, false]);
  $('gmMailComplete').click();
  await settle();
  assert.deepEqual(tracked.map((x) => [x.fromSent, x.to]), [[true, ['kim@a.org']], [true, ['lee@b.org']]]);
  assert.ok(tracked[0].batch && tracked[0].batch === tracked[1].batch);
  assert.match($('gmMailStatus').textContent, /^회신 추적 1\/2건 등록 — 이위원: Outlook 보낸 편지함에 일치하는 메일이 없습니다/);
  await box.flush();
});

const pickMailPerson = (address) => $('gmMailPeople').querySelector('[data-pick="' + address + '"]').click();
const saveMailTemplate = async () => {
  $('gmMailTplSave').click();
  await settle();
  assert.ok($('gmMailTpl').hidden, $('gmMailTplStatus').textContent);
};

await ta('예전 위원별 발송 공통 틀을 모든 위원에게 적용하고 다시 저장한 원문을 재시작 후에도 사용한다', async () => {
  const notice = '어제 자문 요청 메일을 보내 드렸는데, 보고서 1건 누락으로 다시 보내 드립니다.\n변경사항\n- 자문4-1, 자문4-2 로 추가 배정했습니다.';
  const saved = {
    [MAIL_TEMPLATES_KEY]: {
      consult: { subject: '이전 전체 요청', body: '수신자 제위\n\n이전 전체 안내' },
      'consult:each': { subject: '보고서 추가 안내', body: '수신자 제위\n\n' + notice },
      'consult:to:kim@a.org': { subject: '이전 개인 제목', body: '이전 개인 안내' },
    },
    [MAIL_KEY]: { consult: { split: true, subject: '직접 고친 제목', body: '직접 고친 본문',
      scoped: { 'consult:to:kim@a.org': { body: '개인 초안' } } } },
  };
  const drafts = [];
  const boot = async () => {
    doc.body.innerHTML = block;
    const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft: { ...DRAFT, cases: EACH_CASES }, ctx: CTX }),
      storage: { get: async () => structuredClone(saved), set: async (v) => Object.assign(saved, structuredClone(v)) },
      actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
        run: async ({ input }) => { drafts.push(input); return { ok: true, draftId: 'd' }; } } });
    await settle();
    return box;
  };
  let box = await boot();
  assert.equal($('gmMailSubject').value, '보고서 추가 안내');
  assert.ok($('gmMailBody').value.includes(notice));
  $('gmMailTplOpen').click();
  assert.equal($('gmMailTplSubject').value, '보고서 추가 안내');
  assert.equal($('gmMailTplBody').value, '{자문위원명} {자문위원직급}님\n\n' + notice);
  $('gmMailTplCancel').click();
  $('gmMailDraft').click();
  await settle();
  assert.deepEqual(drafts.map((m) => m.to), [['kim@a.org'], ['lee@b.org']]);
  for (const [i, m] of drafts.entries()) {
    assert.equal(m.subject, '보고서 추가 안내');
    assert.ok(m.body.includes(i ? '이위원 책임연구원님' : '김위원 교수님'));
    assert.match(m.body, /보고서 1건 누락.*변경사항.*자문4-1, 자문4-2 로 추가/);
    assert.doesNotMatch(m.body, /이전 전체|이전 개인|직접 고친|개인 초안/);
  }
  $('gmMailTplOpen').click();
  type($('gmMailTplBody'), $('gmMailTplBody').value + '\n최종 안내');
  await saveMailTemplate();
  await box.flush();
  box = await boot();
  for (const address of ['kim@a.org', 'lee@b.org']) {
    pickMailPerson(address);
    assert.ok($('gmMailBody').value.includes(notice + '\n최종 안내'));
  }
  await box.flush();
});

await ta('공통 틀을 저장하면 현재 카드에 바로 적용하고 직접 고쳤던 글과 다른 카드의 초안을 보존한다', async () => {
  const saved = { [MAIL_KEY]: {
    consult: { split: true, subject: '현재 카드 제목', body: '현재 카드 본문' },
    'consult:2': { split: true, subject: '다른 카드 제목', body: '다른 카드 본문' },
  } };
  const cur = { kind: 'consult', cardId: 'consult', draft: { ...DRAFT, cases: EACH_CASES }, ctx: CTX };
  const boot = async () => {
    doc.body.innerHTML = block;
    const box = createMailBox({ doc, current: () => cur,
      storage: { get: async () => structuredClone(saved), set: async (v) => Object.assign(saved, structuredClone(v)) } });
    await settle();
    return box;
  };
  let box = await boot();
  assert.equal($('gmMailSubject').value, '현재 카드 제목');
  assert.equal($('gmMailBody').value, '현재 카드 본문');
  $('gmMailTplOpen').click();
  type($('gmMailTplSubject'), '새 공통 제목');
  type($('gmMailTplBody'), '{자문위원명} {자문위원직급}님\n\n새 공통 안내');
  await saveMailTemplate();
  assert.equal($('gmMailSubject').value, '새 공통 제목');
  assert.match($('gmMailBody').value, /^새 공통 안내/);
  await box.flush();
  box = await boot();
  pickMailPerson('lee@b.org');
  assert.equal($('gmMailSubject').value, '새 공통 제목');
  assert.match($('gmMailBody').value, /^새 공통 안내/);
  $('gmMailTplOpen').click();
  assert.ok(!$('gmMailTplPrevious').hidden);
  assert.match($('gmMailTplPreviousText').value, /현재 카드 제목[\s\S]*현재 카드 본문/);
  $('gmMailTplCancel').click();
  cur.cardId = 'consult:2';
  box.update();
  assert.equal($('gmMailSubject').value, '다른 카드 제목');
  assert.equal($('gmMailBody').value, '다른 카드 본문');
  await box.flush();
});

await ta('위원별로는 한 템플릿의 첫 인사와 반복한 이름·직급만 각자 채운다. 예전 개인 틀은 적용하지 않고 한 통 발송에는 단체 인사를 쓴다', async () => {
  const cases = [
    { name: '한지우', email: 'a@test.org', title: '교수님' },
    { name: '김가람', email: 'b@test.org', title: '' },
  ];
  const rest = '\n\n수신자 제위께 드린 안내입니다.\n{기안자} 드림';
  const saved = { [MAIL_TEMPLATES_KEY]: {
    consult: { subject: '전체 요청', body: '수신자 제위' + rest },
    'consult:to:a@test.org': { subject: '예전 개인 제목', body: '예전 개인 본문' },
  } };
  const runs = [];
  const boot = async () => {
    doc.body.innerHTML = block;
    const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft: { ...DRAFT, cases }, ctx: CTX }),
      storage: { get: async () => structuredClone(saved), set: async (v) => Object.assign(saved, structuredClone(v)) },
      actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
        run: async ({ input }) => { runs.push(input); return { ok: true, draftId: 'd' }; } } });
    await settle();
    return box;
  };
  let box = await boot();
  $('gmMailModeEach').click();
  assert.doesNotMatch($('gmMailSubject').value + $('gmMailBody').value, /예전 개인/);
  $('gmMailTplOpen').click();
  const greeting = '{자문위원명} {자문위원직급}님';
  assert.equal($('gmMailTplBody').value, greeting + rest);
  assert.equal($('gmMailTplHeading').textContent, '공통 메일 템플릿');
  assert.ok(!$('gmMailTplPrevious').hidden && $('gmMailTplPreviousText').readOnly);
  assert.match($('gmMailTplPreviousText').value, /예전 개인 본문/);
  const subject = $('gmMailTplSubject');
  type(subject, '요청 ');
  subject.focus();
  for (const token of ['{자문위원명}', '{자문위원직급}']) {
    [...$('gmMailTplVars').children].find((b) => b.textContent === token).click();
  }
  assert.equal(subject.value, '요청 {자문위원명}{자문위원직급}');
  const title = '요청 ' + greeting + ' / ' + greeting;
  const body = greeting + '\n\n' + greeting + '께 요청드립니다.' + rest;
  type(subject, title);
  type($('gmMailTplBody'), body);
  await saveMailTemplate();
  await box.flush();
  assert.equal(saved[MAIL_TEMPLATES_KEY].consult.body, body);
  assert.equal(saved[MAIL_TEMPLATES_KEY]['consult:to:a@test.org'].body, '예전 개인 본문');
  box = await boot();
  pickMailPerson('b@test.org');
  $('gmMailTplOpen').click();
  assert.ok($('gmMailTplPrevious').hidden);
  assert.equal($('gmMailTplSubject').value, title);
  assert.equal($('gmMailTplBody').value, body);
  $('gmMailTplCancel').click();
  $('gmMailDraft').click();
  await settle();
  assert.equal(runs.length, 2);
  for (const [i, who] of ['한지우 교수님', '김가람 위원님'].entries()) {
    assert.deepEqual(runs[i].to, [cases[i].email]);
    assert.equal(runs[i].subject, '요청 ' + who + ' / ' + who);
    assert.ok(runs[i].body.startsWith(who + '\n\n' + who + '께 요청드립니다.'));
  }
  $('gmMailModeOne').click();
  $('gmMailDraft').click();
  await settle();
  assert.equal(runs.length, 3);
  assert.match(runs[2].body, /^수신자 제위\n/);
  assert.doesNotMatch(runs[2].subject + runs[2].body, /한지우|김가람|자문위원명|자문위원직급/);
  $('gmMailTplOpen').click();
  assert.equal($('gmMailTplBody').value, body, '한 통으로 보낼 때도 같은 원문을 편집한다');
  $('gmMailTplCancel').click();
  $('gmMailModeEach').click();
  // 선택한 위원의 표시 이름·직급이 공통 초안에 고정되지 않도록 한다.
  for (const field of [$('gmMailSubject'), $('gmMailBody')]) {
    field.focus();
    assert.ok(field.value.includes(greeting));
    type(field, field.value + ' 추가');
    field.blur();
  }
  cases[0].title = '팀장';
  box.update();
  pickMailPerson('a@test.org');
  assert.equal($('gmMailSubject').value, '요청 한지우 팀장님 / 한지우 팀장님 추가');
  $('gmMailPreview').click();
  assert.match($('gmMailRendered').textContent, /^한지우 팀장님\n\n한지우 팀장님께 요청드립니다\./);
  assert.doesNotMatch($('gmMailRendered').textContent, /김가람|교수님/);
  await box.flush();
});

await ta('위원별로 같은 원문에서 호칭·자문료·문건 표를 채워 미리보기와 같은 메일을 임시저장·발송하고 각 제목으로 회신을 추적한다', async () => {
  doc.body.innerHTML = block;
  const runs = [], tracked = [];
  const draft = { ...DRAFT, method: '서면', cases: EACH_CASES.slice(0, 3) };
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft, ctx: CTX }),
    waitForNext: async () => {},
    storage: { get: async () => ({}), set: async () => {} },
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async (record) => { runs.push(record); return { ok: true, draftId: 'd' }; } },
    registerConsultMail: async (mail) => { tracked.push(mail); return { ok: true }; } });
  await settle();
  $('gmMailModeEach').click();
  pickMailPerson('lee@b.org');
  $('gmMailTplOpen').click();
  type($('gmMailTplSubject'), '검토 요청 · {자문위원명} {자문위원직급}님');
  type($('gmMailTplBody'), '{자문위원명} {자문위원직급}님\n\n비용 안내 {서면자문료}');
  $('gmMailTplPreview').click();
  assert.equal($('gmMailTplResultSubject').textContent, '검토 요청 · 이위원 책임연구원님');
  const lee = $('gmMailTplResultBody').innerHTML;
  assert.match(lee, /이위원 책임연구원님.*비용 안내 \(1건 : 20만원\).*문서 B/);
  assert.doesNotMatch(lee, /김위원|문서 A/);
  await saveMailTemplate();
  $('gmMailPreview').click();
  assert.equal($('gmMailRendered').innerHTML, lee);
  pickMailPerson('kim@a.org');
  assert.equal($('gmMailSubject').value, '검토 요청 · 김위원 교수님');
  const kim = $('gmMailRendered').innerHTML;
  assert.match(kim, /김위원 교수님.*비용 안내 \(1건당 20만원, 2건 : 40만원\).*문서 A.*문서 B/);
  assert.doesNotMatch(kim, /이위원/);
  $('gmMailDraft').click();
  await settle();
  $('gmMailComplete').click();
  await settle();
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  const subjects = [['kim@a.org', '검토 요청 · 김위원 교수님'], ['lee@b.org', '검토 요청 · 이위원 책임연구원님']];
  const addressTitle = (m) => [m.to[0], m.subject];
  assert.deepEqual(runs.map((r) => r.action), ['gongmun.maildraft', 'gongmun.maildraft', 'gongmun.mail', 'gongmun.mail']);
  assert.deepEqual(runs.map((r) => addressTitle(r.input)), [...subjects, ...subjects]);
  assert.deepEqual(runs.map((r) => r.input.body), [kim, lee, kim, lee]);
  assert.deepEqual(tracked.map(addressTitle), [...subjects, ...subjects]);
  assert.deepEqual(box.state.all.consult.sent.map(addressTitle).reverse(), subjects);
  await box.flush();
});

await ta('개인 동기화는 열린 메일의 공통 틀과 기본값 복원을 즉시 반영하고 카드별 수신자·발송 기록은 유지한다', async () => {
  doc.body.innerHTML = block;
  const saved = { [MAIL_KEY]: { consult: { to: 'saved@example.org', cc: 'cc@example.org',
    sent: [{ at: 10, to: ['sent@example.org'], subject: '보낸 메일' }] } } };
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }),
    storage: { get: async () => structuredClone(saved), set: async v => Object.assign(saved, structuredClone(v)) } });
  await settle();
  const before = structuredClone(box.state.all);
  const template = { subject: '다른 PC의 {자문주제요약}', body: '{기안자}입니다.\n새 공통 안내' };
  box.applySynced(undefined, { consult: template });
  assert.equal($('gmMailSubject').value, '다른 PC의 ' + DRAFT.subject);
  assert.match($('gmMailBody').value, /김거화입니다\.\n새 공통 안내/);
  assert.equal($('gmMailTo').value, 'saved@example.org');
  assert.equal($('gmMailCc').value, 'cc@example.org');
  assert.deepEqual(box.state.all, before);
  $('gmMailTplOpen').click();
  assert.equal($('gmMailTplBody').value, template.body);
  $('gmMailTplCancel').click();
  box.applySynced(undefined, {});
  assert.equal($('gmMailSubject').value, composeMail('consult', DRAFT, CTX).subject);
  assert.deepEqual(box.state.templates, {});
  assert.deepEqual(box.state.all, before);
});

await ta('다른 PC의 틀이 와도 저장 대기 중인 메일과 템플릿 편집 원문을 보존하고 취소 뒤 최신 틀을 연다', async () => {
  doc.body.innerHTML = block;
  const saved = {};
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft: DRAFT, ctx: CTX }),
    storage: { get: async () => ({}), set: async v => Object.assign(saved, structuredClone(v)) } });
  await settle();
  type($('gmMailSubject'), '아직 저장 전인 제목');
  const template = { subject: '다른 PC의 제목', body: '다른 PC의 공통 안내' };
  box.applySynced({ consult: { subject: null, body: null } }, { consult: template });
  assert.equal($('gmMailSubject').value, '아직 저장 전인 제목');
  await box.flush();
  assert.equal(saved[MAIL_KEY].consult.subject, '아직 저장 전인 제목');
  $('gmMailTplOpen').click();
  type($('gmMailTplSubject'), '편집 중인 틀 제목');
  type($('gmMailTplBody'), '편집 중인 틀 본문');
  const next = { subject: '새로 받은 제목', body: '새로 받은 본문' };
  box.applySynced(undefined, { consult: next });
  assert.equal($('gmMailTplSubject').value, '편집 중인 틀 제목');
  assert.equal($('gmMailTplBody').value, '편집 중인 틀 본문');
  $('gmMailTplCancel').click();
  $('gmMailTplOpen').click();
  assert.equal($('gmMailTplSubject').value, next.subject);
  assert.equal($('gmMailTplBody').value, next.body);
  $('gmMailTplCancel').click();
  assert.equal($('gmMailSubject').value, '아직 저장 전인 제목');
});

await ta('Outlook 작업 중 받은 공통 틀은 작업이 끝난 뒤 적용한다', async () => {
  doc.body.innerHTML = block;
  let finish;
  const runs = [];
  const box = createMailBox({ doc,
    current: () => ({ kind: 'consult', draft: { ...DRAFT, cases: [{ name: '김위원', email: 'kim@example.org' }] }, ctx: CTX }),
    storage: { get: async () => ({}), set: async () => {} },
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }),
      run: async record => { runs.push(record); return new Promise(resolve => { finish = resolve; }); } } });
  await settle();
  const before = box.state.composed.subject;
  $('gmMailDraft').click();
  await settle();
  assert.equal(box.state.sending, true);
  box.applySynced(undefined, { consult: { subject: '새 공통 제목', body: '새 공통 본문' } });
  assert.equal(box.state.composed.subject, before);
  assert.equal(runs[0].input.subject, before);
  finish({ ok: true, draftId: 'test-draft' });
  await settle();
  assert.equal(box.state.sending, false);
  assert.equal($('gmMailSubject').value, '새 공통 제목');
});

await ta('한 통으로 보낼 때 회신 기한도 자문 일자도 없는 위원이 받는 사람에 있으면 남은 것 줄이 이름을 말하고 메일이 나가지 않는다. 그 위원을 빼거나 자문 일자를 넣으면 보낼 수 있다', async () => {
  doc.body.innerHTML = block;
  const draft = { ...DRAFT, from: '', to: '' };
  const experts = [
    { name: '홍길동', email: 'a@example.com', replyBy: '2027-01-20', works: ['w1'] },
    { name: '이몽룡', email: 'b@example.com', works: ['w1'] },
  ];
  const ctx = { ...CTX, consult: { edited: true, experts, works: [{ id: 'w1', report: '절차.pdf' }], files: [] } };
  const runs = [];
  const box = createMailBox({ doc, current: () => ({ kind: 'consult', draft, ctx }),
    storage: { get: async () => ({}), set: async () => {} },
    actions: { build: (action, { input }) => ({ record: { action, input, hash: 'h' } }), run: async record => { runs.push(record); return { ok: true }; } } });
  await settle();
  assert.equal($('gmMailTo').value, 'a@example.com, b@example.com');
  assert.match($('gmMailBody').value, /2\. 회신 기한: 홍길동 2027\. 1\. 20\. · 이몽룡 \[회신기한\]\n/);
  assert.match($('gmMailNeed').textContent, /^남은 것: 이몽룡 — 빈 자리 \[회신기한\] — /);
  $('gmMailSend').click();
  $('gmMailSend').click();
  await settle();
  assert.deepEqual([box.state.armed, runs.length], [0, 0]);
  assert.match($('gmMailStatus').textContent, /^보내지 못합니다 — 이몽룡 — /);
  type($('gmMailTo'), 'a@example.com');
  assert.match($('gmMailBody').value, /2\. 회신 기한: 2027\. 1\. 20\.\n/);
  assert.equal($('gmMailNeed').textContent, '');
  type($('gmMailTo'), 'a@example.com, b@example.com');
  assert.match($('gmMailNeed').textContent, /이몽룡 — /);
  draft.from = draft.to = '2027-01-15';
  box.update();
  assert.match($('gmMailBody').value, /2\. 자문 일자: 2027\. 1\. 15\. \(1일\)\n/);
  assert.equal($('gmMailNeed').textContent, '');
  $('gmMailSend').click();
  assert.ok(box.state.armed);
  $('gmMailSend').click();
  await settle();
  assert.match(runs[0].input.body, /회신 기한: 홍길동 2027\. 1\. 20\./);
  assert.doesNotMatch(runs[0].input.body, /회신기한/);
});

console.log(`\n통과 ${pass}건`);
