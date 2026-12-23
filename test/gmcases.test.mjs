// 자문 건 표(2026-12-14 사용자 지정: "자문위원 정보를 넣으면 메일이랑 자문내역 공문작성이 추가 되어야지. 그리고 공문작성에서는 자문 내용을 테이블로 넣어줘" ·
// "자문 금액은 건별 얼마,, 전체 예산 얼마.. 이렇게 계산하도록 해줘, 테이블에는 자문 내역, 어떤 보고서 인지 넣어야지?") —
// 틀의 {이름~}·| 표 줄(src/gongmun.js fillTemplate·bodyHtml), 자문 건에서 세는 칸(consultAuto·consultTotal), 읽은 기록 → 초안(fromRecord), 기록에 넣을 초안(draftForRecord),
// 메일 탭의 받는 사람 기본값(gmmailbox.js caseRecipients), 생성기 검사(rate·목록 or).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
  fillTemplate, bodyHtml, compose, consultAuto, consultTotal, refreshConsultOverview, varsFor, casesOf, caseFee, fromRecord, draftForRecord, tableHtml, cellsOf, isTableLine, mergeDraft, writePlan,
  templateKey, templateOf,
} from '../src/gongmun.js';
import { caseRecipients } from '../gmmailbox.js';
import { readRecipe, checkRecipe } from '../tools/gen-gongmun.mjs';

const CASES = [
  { name: '백준식', org: 'HD한국조선해양', title: '팀장', email: 'bjs@hd.com', topic: '절연 설계 검토', report: '절연 설계 보고서', fee: null },
  { name: '전현진', org: '현대글로비스', title: '책임', email: '', topic: '운송 안전 검토', report: '운송 안전성 보고서', fee: null },
  { name: '백준식', org: 'HD한국조선해양', title: '팀장', email: 'bjs@hd.com', topic: '절연 설계 검토', report: '시험 계획서', fee: null },
];
const CTX = { me: '김기안', preset: { dept: '수소전기추진연구팀' }, project: { name: '과제', alias: '과제' }, today: '2026-12-14' };

test('{이름~} 은 비면 그 자리만 비우고 줄은 둔다 — {이름?} 은 줄을 지운다', () => {
  const r = fillTemplate('a {x~} b\nc {x?} d\ne {x}', { x: '' });
  assert.equal(r.text, 'a  b\ne [x]');
  assert.deepEqual(r.missing, ['x']);
  assert.equal(fillTemplate('| {x~} | {y~} |', { x: '1', y: '' }).text, '| 1 |  |');
});

test('| 로 시작하는 줄은 표 — bodyHtml 이 이어진 줄을 표 하나로, 첫 줄은 머리', () => {
  const html = bodyHtml('가. 자문 내용\n| 연번 | 성명 | 자문료 |\n| 1 | 홍길동 | 500,000원 |\n| 합계 |  | 500,000원 |\n※ 첨 부');
  assert.equal((html.match(/<table/g) || []).length, 1);
  assert.match(html, /^<div>가\. 자문 내용<\/div><table/);
  assert.match(html, /<th [^>]*>연번<\/th>/);
  assert.match(html, /<td [^>]*text-align:right;[^>]*>500,000원<\/td>/);
  assert.match(html, /<td [^>]*>&nbsp;<\/td>/);
  assert.match(html, /<\/table><div>※ 첨 부<\/div>$/);
  assert.deepEqual(cellsOf('  | a |b|  c |'), ['a', 'b', 'c']);
  assert.ok(isTableLine('  | a |') && !isTableLine('a | b'));
  // 칸 수가 모자란 행은 빈 칸으로 채운다
  assert.equal((tableHtml([['a', 'b', 'c'], ['1']]).match(/<td /g) || []).length, 3);
});

test('consultAuto — 자문위원(같은 사람 한 번)·소속직위·빈 자문 주제·건당 자문료·전체 예산(건별 합)', () => {
  const { draft, changed } = consultAuto({ cases: CASES, unit: 500000, subject: '', fee: null, expert: '', affiliation: '' });
  assert.equal(draft.expert, '백준식 · 전현진');
  assert.equal(draft.affiliation, 'HD한국조선해양 팀장 · 현대글로비스 책임');
  assert.equal(draft.subject, '절연 설계 검토\n운송 안전 검토');
  assert.equal(draft.fee, 1500000);
  assert.deepEqual(changed.sort(), ['affiliation', 'expert', 'fee', 'subject']);
  // 건마다 금액이 다르면 그 금액, 빈 건은 건당
  assert.equal(consultTotal({ cases: [{ ...CASES[0], fee: 300000 }, CASES[1]], unit: 500000 }), 800000);
  // 금액을 모르는 건이 있으면 셈하지 않는다 — 문서의 총액(fee)을 둔다
  assert.equal(consultTotal({ cases: CASES, unit: null }), null);
  assert.equal(consultAuto({ cases: CASES, unit: null, fee: 999 }).draft.fee, 999);
  // 건 금액이 모두 같고 건당이 비면 건당을 채운다
  assert.equal(consultAuto({ cases: CASES.map((c) => ({ ...c, fee: 400000 })), unit: null }).draft.unit, 400000);
  assert.equal(caseFee({ fee: null }, 500000), 500000);
});

test('consultAuto — 사용자가 고친 칸(touched)은 두고, 자문 주제가 있으면 바꾸지 않는다', () => {
  const { draft } = consultAuto({ cases: CASES, unit: 500000, subject: '주제', fee: 100, expert: '직접' }, { touched: ['fee', 'expert'] });
  assert.equal(draft.fee, 100);
  assert.equal(draft.expert, '직접');
  assert.equal(draft.subject, '주제');
});

test('서면이 장소에만 적힌 기록도 서면으로 읽고 자동 주제는 건을 고치거나 뺄 때 갱신한다', () => {
  const rec = { place: '서면', cases: [{ name: '홍길동', report: '절연 설계 보고서' }] };
  const { draft } = fromRecord('consult', rec);
  assert.equal(draft.method, '서면');
  assert.equal(fromRecord('consult', { ...rec, method: '온라인' }).draft.method, '온라인');
  assert.equal(draft.subject, '절연 설계 보고서');
  const opts = { autoSubject: true, works: [{ topic: '절연 설계 검토' }, { report: '시험 절차서' }] };
  assert.equal(consultAuto(draft, opts).draft.subject, '절연 설계 검토\n시험 절차서');
  assert.equal(consultAuto(draft, { ...opts, works: [] }).draft.subject, '');
  assert.equal(consultAuto({ ...draft, subject: '직접 입력' }, { ...opts, touched: ['subject'] }).draft.subject, '직접 입력');
});

test('consultAuto — 표가 생기기 전의 초안(cases 키 없음)은 자문위원 · 글로 표를 한 번 짓고, 빈 표가 있으면 짓지 않는다', () => {
  const old = { expert: '백준식 · 전현진 · 김종훈', affiliation: 'HD한국조선해양 팀장 · 현대글로비스 책임 · -', unit: null };
  const { draft, changed } = consultAuto(old);
  assert.ok(changed.includes('cases'));
  assert.deepEqual(draft.cases.map((c) => [c.name, c.org, c.title]), [['백준식', 'HD한국조선해양', '팀장'], ['전현진', '현대글로비스', '책임'], ['김종훈', '', '']]);
  assert.equal(draft.expert, '백준식 · 전현진 · 김종훈');
  const kept = consultAuto({ ...old, cases: [] });
  assert.deepEqual(kept.draft.cases, []);
  assert.equal(kept.draft.expert, old.expert);
});

test('읽은 기록 → 초안 — 자문 건을 옮기고 전체 예산을 세며, 문서 총액과 다르면 알린다', () => {
  const { draft, notes } = fromRecord('consult', { cases: CASES, unit: 500000, fee: 2000000 }, { me: '김기안' });
  assert.equal(draft.cases.length, 3);
  assert.equal(draft.fee, 1500000);
  assert.equal(draft.expert, '백준식 · 전현진');
  assert.ok(notes.some((n) => n.includes('2,000,000원') && n.includes('1,500,000원')));
  const none = fromRecord('consult', {}, { me: '김기안' });
  assert.deepEqual(none.draft.cases, []);
  assert.ok(none.notes.some((n) => n.includes('자문 건')));
  // 문서를 더 넣어 다시 읽어도 사용자가 고친 표(touched 'cases')는 둔다
  assert.deepEqual(mergeDraft({ cases: [CASES[1]] }, { cases: CASES }, ['cases']).cases, [CASES[1]]);
});

test('자문주제 두 건부터 전후 공문과 전자결재 HTML에서 제목마다 한 줄씩 들여쓴다', () => {
  const draft = consultAuto({ cases: CASES }).draft;
  const expected = '    (1) 자문주제 :\n        - 절연 설계 검토\n        - 운송 안전 검토\n    (2) 자문일자';
  for (const stage of ['before', 'after']) {
    const tpl = templateOf(templateKey('consult', stage), null);
    const { body } = compose('consult', draft, CTX, tpl);
    assert.ok(body.includes(expected), body);
    const html = writePlan('consult', { body, draft }, CTX).values.html;
    assert.ok(html.includes('자문주제 :</div><div>' + '&nbsp;'.repeat(8) + '- 절연 설계 검토</div><div>' + '&nbsp;'.repeat(8) + '- 운송 안전 검토</div>'));
  }
  const single = compose('consult', { ...draft, subject: '운송 · 보관 기준' }, CTX);
  assert.match(single.body, /자문주제 : 운송 · 보관 기준\n {4}\(2\) 자문일자/);
  const subject = '운송 · 보관 기준\r\n\r\n화재 예방';
  const vars = varsFor('consult', { ...draft, subject }, CTX);
  const saved = '직접 쓴 문구\r\n    (1) 자문주제 : 운송 · 보관 기준 · 화재 예방\r\n다음 항목';
  const refresh = body => refreshConsultOverview(body, vars, subject);
  const updated = refresh(saved);
  assert.equal(updated, '직접 쓴 문구\r\n    (1) 자문주제 :\r\n        - 운송 · 보관 기준\r\n        - 화재 예방\r\n다음 항목');
  assert.equal(refresh(updated), updated);
  const custom = saved.replace('화재 예방', '화재 예방(별도 검토)');
  assert.equal(refresh(custom), custom);
});

test('공문 본문 — 자문 내용 표는 위원마다 한 줄(자문 건수·자문료 합 — 2026-12-19), 자 문 료 줄에는 합계와 건당 × 건수를 넣는다', () => {
  const draft = consultAuto({ ...fromRecord('consult', { cases: CASES, unit: 500000 }, { me: '김기안' }).draft, purpose: '검증', reason: '필요함', from: '2026-12-20', to: '2026-12-20' }).draft;
  const c = compose('consult', draft, CTX);
  const lines = c.body.split('\n');
  const table = lines.filter(isTableLine).map(cellsOf);
  assert.deepEqual(table, [
    ['연번', '자문위원', '소속', '직위', '자문 건수', '자문료'],
    ['1', '백준식', 'HD한국조선해양', '팀장', '2건', '1,000,000원'],
    ['2', '전현진', '현대글로비스', '책임', '1건', '500,000원'],
    ['합계', '', '', '', '3건', '1,500,000원'],
  ], '흩어진 건도 처음 나온 위원 차례로 묶는다 — 보고서는 세부내역 첨부로');
  assert.ok(lines.some((l) => l.includes('자문 내용 (3건, 세부내역 첨부)')));
  assert.ok(lines.some((l) => /자 문 료 : 1,500,000원 \(건당 500,000원 × 3건\)$/.test(l)), c.body);
  // 건마다 금액이 다르면 합계만
  const mixed = consultAuto({ ...draft, cases: [{ ...CASES[0], fee: 300000 }, CASES[1]] }).draft;
  const body = compose('consult', mixed, CTX).body;
  assert.ok(body.split('\n').some((l) => /자 문 료 : 800,000원$/.test(l)), body);
  assert.ok(body.includes('| 300,000원 |') && body.includes('| 500,000원 |'));
  assert.equal((bodyHtml(body).match(/<table/g) || []).length, 1);
});

test('공문의 위원 명단, 건수, 산식, 합계와 전자결재 기록은 유효한 건만 센다', () => {
  const draft = { cases: [...CASES, { name: ' ', fee: 400000 }], unit: 200000, fee: 999,
    attach: [{ label: '자문 대상 보고서', files: ['자문.zip'], count: 4 }, { label: '자문의견서', files: ['자문.zip'], count: 4 }] };
  const { body } = compose('consult', draft, CTX);
  assert.match(body, /자문위원 : 백준식\(HD한국조선해양 팀장\) · 전현진\(현대글로비스 책임\)\n/);
  assert.match(body, /자 문 료 : 600,000원 \(건당 200,000원 × 3건\)/);
  assert.match(body, /자문 내용 \(3건, 세부내역 첨부\)/);
  const rows = body.split('\n').filter(isTableLine).map(cellsOf);
  assert.equal(rows.length, 4, '머리 · 위원 둘 · 합계');
  assert.equal(rows.at(-1).at(-1), '600,000원');
  assert.match(body, /1\. 자문 세부내역 1부\.\n {4}2\. 자문 대상 보고서 4부\.\n {4}3\. 자문의견서 4부\.  끝\.$/);
  const record = draftForRecord('consult', draft);
  assert.equal(record.fee, 600000);
  assert.deepEqual(record.attach[0], { label: '자문 대상 보고서', files: ['자문.zip'] });
  assert.equal(draft.fee, 999);
});

test('공문 개요에 소속과 직책을 위원별로 한 번씩 적고 부분 입력·미배정·동명이인을 구분한다', () => {
  const experts = [
    { name: '김위원', org: '가대학교', title: '교수' }, { name: '박위원' }, { name: '이위원', org: '나연구원' },
    { name: '정위원', title: '팀장' }, { name: '김위원', org: '다공사', title: '실장' },
  ];
  const { draft } = consultAuto({ cases: [experts[0], experts[0]], method: '서면' }, { experts });
  const { body } = compose('consult', draft, CTX);
  const line = '자문위원 : 김위원(가대학교 교수) · 박위원 · 이위원(나연구원) · 정위원(팀장) · 김위원(다공사 실장)';
  assert.ok(body.includes(line + '\n'));
  assert.ok(writePlan('consult', { body, draft }, CTX).values.html.includes(line));
  assert.match(body, /자문 내용 \(2건, 세부내역 첨부\)/);
  assert.equal(compose('consult', draft, CTX, { title: '{자문위원}', body: '{자문위원명단}' }).title, draft.expert);
  assert.equal(compose('consult', { expert: '갑 · 을', affiliation: '한 기관 교수' }, CTX, { title: '', body: '{자문위원명단}' }).body, '갑 · 을');
});

test('8명 31건의 개요는 위원별 소속·직급을 원본에서 꺼낸다. 빈 요약·구분점·예전 양식도 같고 금액은 그대로다', () => {
  const experts = Array.from({ length: 8 }, (_, i) => ({
    name: '위원' + (i + 1), org: i === 2 ? '기관 · 연구센터' : '기관' + (i + 1), title: '직급' + (i + 1),
  }));
  const cases = experts.flatMap((e, i) => Array.from({ length: i === 7 ? 3 : 4 }, (_, j) => ({ ...e, report: '보고서' + j })));
  const { draft } = consultAuto({ cases, method: '서면', unit: 200000 }, { experts });
  const overview = '(4) 자문위원 : ' + experts.map(e => `${e.name}(${e.org} ${e.title})`).join(' · ');
  const old = { title: '{자문위원}', body: '의견 요청\n    (4) 자문위원 : {자문위원}\n제출 요청' };
  for (const affiliation of [draft.affiliation, '', '기관1 직급1']) {
    const source = { ...draft, affiliation };
    const { body } = compose('consult', source, CTX);
    assert.ok(body.includes(overview + '\n'));
    assert.match(body, /6,200,000원 \(건당 200,000원 × 31건\)/);
    assert.ok(writePlan('consult', { body, draft: source }, CTX).values.html.includes(overview));
    const legacy = compose('consult', source, CTX, old);
    assert.equal(legacy.title, draft.expert);
    assert.equal(legacy.body, '의견 요청\n    ' + overview + '\n제출 요청');
    assert.equal(source.affiliation, affiliation);
  }
});

test('직접 편집한 본문의 기존 이름만 있는 줄을 갱신하고, 미배정 위원도 원본에 따라 남긴다', () => {
  const experts = [CASES[0], { ...CASES[1], org: '운송 · 안전 협회' }];
  const ctx = { ...CTX, consult: { edited: true, experts } };
  const draft = { cases: [{ ...CASES[0], title: '', org: '' }], expert: '백준식 · 전현진', affiliation: '', unit: 200000 };
  const vars = varsFor('consult', draft, ctx);
  const saved = '직접 쓴 사유\r\n    (4) 자문위원 : 백준식 · 전현진  \r\n    (5) 수정한 문구\r\n| 1 | 백준식 |';
  const expected = '백준식(HD한국조선해양 팀장) · 전현진(운송 · 안전 협회 책임)';
  assert.ok(compose('consult', draft, ctx).body.includes(expected));
  const result = refreshConsultOverview(saved, vars);
  assert.equal(result, saved.replace(draft.expert, expected));
  assert.equal(refreshConsultOverview(result, vars), result);
  for (const value of ['다른 위원', '백준식 · 전현진 외 1명', '백준식(직접 쓴 소속) · 전현진']) {
    const custom = saved.replace(draft.expert, value);
    assert.equal(refreshConsultOverview(custom, vars), custom);
  }
  assert.equal(consultTotal(draft), 200000);
});

test('옛 위원 탭의 이름을 건별 정보로 보완하되 같은 이름이나 상충하는 메일은 추측하지 않는다', () => {
  const experts = [{ name: '가위원' }, { name: '나위원' }, { name: '다위원', email: 'a@example.org' }, { name: '라위원', org: '라기관' }];
  const cases = [
    { name: '가위원', org: '연구 · 사업부', title: '책임' }, { name: '가위원', org: '연구 · 사업부', title: '책임' },
    { name: '나위원', org: '갑 기관', title: '실장' }, { name: '나위원', org: '을 기관', title: '교수' },
    { name: '다위원', org: '다른 기관', title: '교수', email: 'b@example.org' },
    { name: '라위원', org: '라기관', title: '선임' },
  ];
  const { draft } = consultAuto({ cases }, { experts });
  const ctx = { ...CTX, consult: { experts } };
  assert.equal(varsFor('consult', { ...draft, affiliation: '' }, ctx).자문위원명단,
    '가위원(연구 · 사업부 책임) · 나위원 · 다위원 · 라위원(라기관 선임)');
  assert.deepEqual(experts[0], { name: '가위원' });
  assert.ok(!('people' in draftForRecord('consult', draft)));
});

test('기관명에 구분점이 있는 동명이인은 위원별 원본의 소속과 직급을 함께 표시한다', () => {
  const experts = [{ name: '김위원', org: '기술 · 안전원', title: '책임' }, { name: '김위원', org: '해양 · 연구소', title: '실장' }];
  const { draft } = consultAuto({ cases: [experts[0]] }, { experts });
  assert.equal(varsFor('consult', draft, { ...CTX, consult: { experts } }).자문위원명단,
    '김위원(기술 · 안전원 책임) · 김위원(해양 · 연구소 실장)');
});

// 보고서마다 한 줄인 예전 표({{#자문건}} — 내 양식·예전 본문)는 미리보기·전자결재 표에서 위원별로 앞 네 칸을 합친다(2026-12-19 기본 틀은 위원마다 한 줄).
const OLD_TABLE = { title: '', body: '| 연번 | 자문위원 | 소속 | 직위 | 대상 보고서 | 자문료 |\n{{#자문건}}\n| {번호} | {성명} | {소속~} | {직위~} | {보고서~} | {금액~} |\n{{/자문건}}\n| 합계 |  |  |  |  | {자문료~} |' };

test('공문 표 — 예전 꼴(보고서마다 한 줄)은 흩어진 건도 자문위원 순서로 묶고 보고서·자문료는 건별로 남긴다', () => {
  const cases = [CASES[0], CASES[1], { ...CASES[2], fee: 300000, report: '시험 계획서 <검토>' }];
  const { draft } = consultAuto({ cases, unit: 200000 });
  const { body } = compose('consult', draft, CTX, OLD_TABLE);
  const rows = body.split('\n').filter(isTableLine).map(cellsOf);
  const preview = tableHtml(rows, cases);
  const { values } = writePlan('consult', { body, draft }, CTX);
  assert.ok(values.html.includes(preview));
  assert.equal(values.body, body);
  assert.deepEqual(rows.slice(1, -1).map((r) => r[1]), ['백준식', '전현진', '백준식']);
  const [head, first, next, other, total] = JSDOM.fragment(preview).querySelectorAll('tr');
  const texts = (tr) => [...tr.cells].map((c) => c.textContent.trim());
  assert.deepEqual(texts(head), rows[0]);
  assert.deepEqual([...first.cells].map((c) => c.rowSpan), [2, 2, 2, 2, 1, 1]);
  assert.deepEqual(texts(first), rows[1]);
  assert.deepEqual(texts(next), ['시험 계획서 <검토>', '300,000원']);
  assert.equal(next.cells[0].style.wordBreak, 'keep-all');
  assert.equal(next.cells[1].style.whiteSpace, 'nowrap');
  assert.deepEqual(texts(other), rows[2]);
  assert.deepEqual(texts(total), ['합계', '', '', '', '', '700,000원']);
  assert.doesNotMatch(preview, /@|<검토>|자문 내역|절연 설계 검토/);
});

test('이전 공문 표는 비어 있는 자문 내역 열만 숨기고 직접 작성한 내용은 보존한다', () => {
  const saved = [
    '| 연번 | 자문위원 | 소속 | 직위 | 자문 내역 | 대상 보고서 | 자문료 |',
    '| 1 | 홍길동 | 대학 | 교수 |  | 보고서 A | 200,000원 |',
    '| 2 | 홍길동 | 대학 | 교수 |  | 보고서 B | 200,000원 |',
    '| 합계 |  |  |  |  |  | 400,000원 |',
  ].join('\n');
  const rows = saved.split('\n').map(cellsOf);
  const preview = tableHtml(rows);
  const { values } = writePlan('consult', { body: saved }, CTX);
  assert.equal(values.html, preview);
  assert.equal(values.body, saved);
  assert.equal(rows[0][4], '자문 내역');
  assert.doesNotMatch(preview, /자문 내역/);
  const table = JSDOM.fragment(preview).querySelector('table');
  assert.equal(table.rows[0].cells.length, 6);
  assert.equal(table.rows[2].cells[0].textContent, '보고서 B');
  assert.equal(table.rows[3].cells[5].textContent, '400,000원');
  const edited = bodyHtml(saved.replace('|  | 보고서 B', '| 직접 쓴 내용 | 보고서 B'));
  assert.match(edited, /자문 내역.*rowspan="2".*직접 쓴 내용/);
});

test('공문 표 — 동명이인이나 다른 양식은 합치지 않는다', () => {
  const cases = [CASES[0], { ...CASES[2], email: 'other@example.org' }, { ...CASES[0], org: '다른 기관' }, { ...CASES[2], title: '이사' }];
  const { body } = compose('consult', { cases, unit: 200000 }, CTX, OLD_TABLE);
  const { values } = writePlan('consult', { body, draft: { cases } }, CTX);
  assert.doesNotMatch(values.html, /rowspan|@/);
  assert.doesNotMatch(bodyHtml(body.replace('| 자문위원 |', '| 담당자 |')), /rowspan/);
});

test('공문 표 — 본문에서 고친 보고서와 합계를 유지하고, 직접 매긴 연번은 덮어쓰지 않는다', () => {
  const cases = ['가', '나', '다', '라'].map((report) => ({ name: '홍길동', report }));
  const { body } = compose('consult', { cases, unit: 200000, fee: 800000 }, CTX, OLD_TABLE);
  const edited = body.replace('| 다 |', '| 수정 보고서 |').replace('| 800,000원 |', '| 750,000원 |');
  const table = JSDOM.fragment(bodyHtml(edited)).querySelector('table');
  assert.equal(table.querySelectorAll('td[rowspan="4"]').length, 4);
  assert.equal(table.rows[3].cells[0].textContent, '수정 보고서');
  assert.equal(table.rows[5].lastElementChild.textContent, '750,000원');
  const custom = bodyHtml(edited.replace('| 2 |', '| B |'));
  assert.doesNotMatch(custom, /rowspan/);
  assert.match(custom, />B<\/td>/);
});

test('기록에 넣을 초안 — 성명이 빈 자문 건 줄은 뺀다', () => {
  const d = draftForRecord('consult', { cases: [...CASES, { name: '', topic: '적는 중' }], expert: 'x' });
  assert.equal(d.cases.length, 3);
  assert.equal(d.expert, 'x');
  assert.deepEqual(draftForRecord('purchase', { items: [{ name: '' }, { name: '모니터' }] }).items, [{ name: '모니터' }]);
});

test('메일 받는 사람 기본값 — 자문 건의 메일 주소(같은 주소 한 번)와 주소 없는 자문위원', () => {
  const r = caseRecipients({ cases: [...CASES, { name: '조민철', email: '조민철 <cho@x.ac.kr>' }, { name: '', email: 'ghost@x.com' }] });
  assert.deepEqual(r.to, ['bjs@hd.com', 'cho@x.ac.kr']);
  assert.deepEqual(r.noMail, ['전현진']);
  assert.deepEqual(caseRecipients({}), { to: [], noMail: [] });
  assert.equal(casesOf([null, 1, { name: ' a ' }]).length, 1);
});

test('레시피 검사 — 자문 갈래(reads.cases · 자문건 목록 · rate · 목록 or 가 초안 칸)가 통과한다', () => {
  const r = readRecipe();
  const errors = [...(r.errors || []), ...checkRecipe(r)];
  assert.deepEqual(errors, []);
});
