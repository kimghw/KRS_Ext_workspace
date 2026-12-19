// 자문 공문 본문의 위원별 표와 세부내역 첨부(2026-12-19 사용자 지정: "공문 내용에 자문 세부내역을 넣지 말고 저건 PDF 첨부파일로 넣도록 하고 각 위원별 자문 건수 및
// 비용/소속/직위 정도만 테이블로 넣도록 해줘") — src/gongmun.js(묶은 목록·consultDetail·withDetail·tableHtml) · src/consultdetail.js(쪽 나누기·PDF) · 생성기 검사.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compose, consultDetail, withDetail, tableHtml, cellsOf, templateOf, templateKey, CONSULT_DETAIL } from '../src/gongmun.js';
import { layoutDetail, wrapText, detailPdf, detailName, PAGE } from '../src/consultdetail.js';
import { readRecipe, checkRecipe } from '../tools/gen-gongmun.mjs';

const row = (name, org, title, email, report, fee = null) => ({ name, org, title, email, report, topic: report, fee });
const DRAFT = {
  subject: '선적 전 점검과 화재 예방', from: '2026-12-14', to: '2026-12-22', method: '서면', unit: 200000,
  cases: [
    row('백준식', 'HD한국조선해양', '팀장', 'baik@x.kr', '[자문1] 본문 - 선적 전 점검과 화재 예방'),
    row('전현진', '현대글로비스', '책임', 'jeon@x.kr', '[자문1] 본문 - 선적 전 점검과 화재 예방', 300000),
    row('백준식', 'HD한국조선해양', '팀장', 'BAIK@x.kr', '[자문2] 본문 - 화재 탐지와 비상 대응'),
    row('', '', '', '', '이름 없는 줄은 빠진다'),
  ],
};
const CTX = { project: { name: '[SOC] 전기차 해상운송 중 화재예방을 위한 SOC 기준 설정' } };
const tableOf = (body) => body.split('\n').filter((l) => l.startsWith('|')).map(cellsOf);

test('본문의 자문 내용 표는 위원마다 한 줄 — 건수·자문료 합(비면 건당 자문료), 처음 나온 차례, 메일은 대소문자를 가리지 않는다', () => {
  const { body } = compose('consult', DRAFT, CTX);
  assert.deepEqual(tableOf(body), [
    ['연번', '자문위원', '소속', '직위', '자문 건수', '자문료'],
    ['1', '백준식', 'HD한국조선해양', '팀장', '2건', '400,000원'],
    ['2', '전현진', '현대글로비스', '책임', '1건', '300,000원'],
    ['합계', '', '', '', '3건', '700,000원'],
  ]);
  assert.match(body, /자문 내용 \(3건, 세부내역 첨부\)/);
  assert.doesNotMatch(body, /\[자문2\] 본문/, '대상 보고서는 본문에 없다');
  assert.match(body, /※ 첨 부\n {4}1\. 자문 세부내역 1부\. {2}끝\.$/);
  const unknown = compose('consult', { ...DRAFT, unit: null }, CTX).body;
  assert.deepEqual(tableOf(unknown)[1], ['1', '백준식', 'HD한국조선해양', '팀장', '2건', ''], '건당 자문료도 모르면 그 위원의 합은 비운다');
  assert.deepEqual(tableOf(unknown)[2], ['2', '전현진', '현대글로비스', '책임', '1건', '300,000원']);
});

test('자문 후 공문도 같은 표, ※ 첨부 맨 앞에 세부내역 — 이미 있으면 한 번만, 자문이 아니면 그대로', () => {
  const after = templateOf(templateKey('consult', 'after'), null);
  const { body } = compose('consult', { ...DRAFT, attach: [{ label: '전문가 자문의견서(통합본)', files: [] }] }, CTX, after);
  assert.deepEqual(tableOf(body)[0], ['연번', '자문위원', '소속', '직위', '자문 건수', '자문료']);
  assert.match(body, /※ 첨 부\n {4}1\. 자문 세부내역 1부\.\n {4}2\. 전문가 자문의견서\(통합본\) 1부\. {2}끝\.$/);
  const once = withDetail('consult', [{ label: CONSULT_DETAIL, files: ['자문세부내역.pdf'] }], DRAFT);
  assert.equal(once.length, 1);
  assert.deepEqual(withDetail('edu', [{ label: '교육 내용', files: [] }], DRAFT).map((a) => a.label), ['교육 내용']);
  assert.deepEqual(withDetail('consult', [], { cases: [row('', '', '', '', 'x')] }), [], '성명이 있는 건이 없으면 더하지 않는다');
});

test('세부내역은 위원마다 맡은 보고서와 건별 자문료 — 연번은 본문 표와 같다', () => {
  const d = consultDetail(DRAFT, CTX);
  assert.equal(d.title, '자문 세부내역');
  assert.deepEqual(d.head, ['연번', '자문위원', '소속', '직위', '대상 보고서', '자문료']);
  assert.deepEqual(d.groups.map((g) => [g.no, g.name, g.org, g.title, g.items.map((i) => `${i.report}:${i.fee}`)]), [
    [1, '백준식', 'HD한국조선해양', '팀장', ['[자문1] 본문 - 선적 전 점검과 화재 예방:200,000원', '[자문2] 본문 - 화재 탐지와 비상 대응:200,000원']],
    [2, '전현진', '현대글로비스', '책임', ['[자문1] 본문 - 선적 전 점검과 화재 예방:300,000원']],
  ]);
  assert.equal(d.count, 3);
  assert.equal(d.total, '700,000원');
  assert.deepEqual(d.info.map(([k]) => k), ['과제명', '자문주제', '자문일자']);
});

test('본문 표 HTML — 위원별 표는 인적 사항·건수는 가운데, 자문료는 오른쪽', () => {
  const html = tableHtml(tableOf(compose('consult', DRAFT, CTX).body));
  const cell = (text) => html.match(new RegExp(`<td[^>]*>${text}</td>`))?.[0] || '';
  assert.match(cell('백준식'), /text-align:center/);
  assert.match(cell('2건'), /text-align:center/);
  assert.match(cell('400,000원'), /text-align:right/);
  assert.doesNotMatch(html, /rowspan/, '위원마다 한 줄이라 합칠 칸이 없다');
});

// 글자마다 크기의 0.6 배 — 캔버스 없이 쪽 나누기를 본다.
const measure = (text, size) => String(text).length * size * 0.6;

test('줄 바꿈 — 빈칸에서 끊고, 칸보다 긴 낱말은 글자에서 끊는다', () => {
  assert.deepEqual(wrapText('가나다 라마바 사아', 50, (s) => s.length * 10), ['가나다', '라마바', '사아']);
  assert.deepEqual(wrapText('가나다 라마바 사아', 60, (s) => s.length * 10), ['가나다', '라마바 사아'], '빈칸까지 칸에 들면 한 줄');
  assert.deepEqual(wrapText('가나다라마바사', 30, (s) => s.length * 10), ['가나다', '라마바', '사']);
  assert.deepEqual(wrapText('', 30, (s) => s.length * 10), ['']);
});

test('쪽 나누기 — 첫 쪽에 제목·정보, 쪽마다 표 머리, 위원의 앞 네 칸은 합치고 넘어가면 다음 쪽에 다시, 끝에 합계와 쪽 번호', () => {
  const one = layoutDetail(consultDetail(DRAFT, CTX), measure);
  assert.equal(one.length, 1);
  const texts = (p) => p.ops.filter((o) => o.t === 'text').map((o) => o.lines.join(' '));
  assert.equal(texts(one[0])[0], '자문 세부내역');
  assert.ok(texts(one[0]).some((t) => t.startsWith('과제명 : [SOC]')));
  // 백준식의 앞 네 칸은 두 줄 높이를 합친 칸 하나다.
  const boxOf = (p, text) => { const i = p.ops.findIndex((o) => o.t === 'text' && o.lines.join(' ') === text); return p.ops[i - 1]; };
  const name = boxOf(one[0], '백준식');
  const first = boxOf(one[0], '[자문1] 본문 - 선적 전 점검과 화재 예방');
  const second = boxOf(one[0], '[자문2] 본문 - 화재 탐지와 비상 대응');
  assert.equal(name.y, first.y);
  assert.equal(name.h, first.h + second.h);
  assert.ok(texts(one[0]).includes('3건') && texts(one[0]).includes('700,000원') && texts(one[0]).includes('합계'));
  assert.ok(!texts(one[0]).some((t) => /^\d+ \/ \d+$/.test(t)), '한 쪽이면 쪽 번호가 없다');

  // 위원 3명 × 30건 — 여러 쪽으로 넘어간다.
  const many = { ...DRAFT, cases: ['갑', '을', '병'].flatMap((n) => Array.from({ length: 30 }, (_, i) => row(n, '기관', '교수', `${n}@x.kr`, `[자문${i + 1}] 본문 - 긴 보고서 제목 ${i + 1}`))) };
  const pages = layoutDetail(consultDetail(many, CTX), measure);
  assert.ok(pages.length > 1);
  for (const [i, p] of pages.entries()) {
    assert.ok(texts(p).includes('대상 보고서'), `${i + 1}쪽에도 표 머리`);
    assert.ok(texts(p).includes(`${i + 1} / ${pages.length}`), '쪽 번호');
    assert.ok(p.ops.filter((o) => o.t === 'box').every((o) => o.y + o.h <= PAGE.height - PAGE.margin), '표는 아래 여백 안(쪽 번호만 여백에)');
  }
  assert.equal(texts(pages[0]).filter((t) => t === '자문 세부내역').length, 1);
  assert.ok(!texts(pages[1]).includes('자문 세부내역'), '제목은 첫 쪽에만');
  // 쪽이 넘어간 위원은 다음 쪽 첫 줄에서 앞 네 칸을 다시 쓴다.
  const carried = texts(pages[1]).find((t) => ['갑', '을', '병'].includes(t));
  assert.ok(carried);
  assert.ok(texts(pages.at(-1)).includes('90건'));
});

// 1×1 PNG — 가짜 캔버스가 쪽마다 돌려준다.
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0));
function fakeCanvas(log) {
  return (w, h) => {
    let font = '';
    const ctx = {
      set font(v) { font = v; }, get font() { return font; },
      measureText: (s) => ({ width: String(s).length * Number(font.match(/(\d+)px/)?.[1] || 10) * 0.6 }),
      fillRect() {}, strokeRect() {}, fillText: (s) => log.push(s),
    };
    return { width: w, height: h, getContext: () => ctx, convertToBlob: async () => new Blob([PNG], { type: 'image/png' }) };
  };
}

test('세부내역 PDF — 쪽마다 그린 그림을 묶은 PDF, 이름은 자문세부내역.pdf, 건이 없으면 만들지 않는다', async () => {
  const drawn = [];
  const pdf = await detailPdf(consultDetail(DRAFT, CTX), { createCanvas: fakeCanvas(drawn) });
  assert.equal(pdf.name, '자문세부내역.pdf');
  assert.equal(detailName(), '자문세부내역.pdf');
  assert.equal(pdf.pages, 1);
  assert.equal(new TextDecoder().decode(pdf.bytes.slice(0, 5)), '%PDF-');
  assert.ok(drawn.includes('백준식') && drawn.includes('[자문2] 본문 - 화재 탐지와 비상 대응'));
  await assert.rejects(detailPdf(consultDetail({ ...DRAFT, cases: [] }, CTX), { createCanvas: fakeCanvas([]) }), /자문 건이 없습니다/);
});

test('생성기 — group 은 줄의 키, rows·sum 은 묶은 목록에서만, detail 은 글', () => {
  const raw = readRecipe();
  assert.deepEqual(checkRecipe(raw), []);
  const consult = (r) => r.forms.flatMap((f) => f.purposes).find((p) => p.id === 'consult');
  const broken = structuredClone(raw);
  const b = consult(broken).body;
  b.lists.자문위원별.group = ['name', 'nope'];
  b.lists.자문건.vars.합 = { from: 'fee', show: 'sum' };
  b.vars.건수 = { from: 'cases', show: 'rows', desc: 'x' };
  b.detail = 3;
  const errs = checkRecipe(broken).join('\n');
  for (const re of [/lists\.자문위원별\.group: group 은 그 줄의 키/, /lists\.자문건\.vars\.합: show sum 는 group 이 있는 목록에서만/, /vars\.건수: show rows 는 group 이 있는 목록에서만/, /detail: 첨부 한 줄의 이름/]) {
    assert.match(errs, re);
  }
});
