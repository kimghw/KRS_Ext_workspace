import { test } from 'node:test';
import assert from 'node:assert/strict';
import { focusedDocs, repairDocs } from '../src/opinionexcerpt.js';
import { opinionInput } from '../src/opiniondraft.js';

const rows = (...locations) => locations.map((location, i) => ({ n: i + 1, location, question: '근거는 충분한가?' }));
const fill = '\n' + '긴 문장의 일부입니다.\n'.repeat(200);
const doc = (text, number = 1) => ({ number, tag: '자문4-' + number, text, name: '자료' + number + '.txt' });

test('원본을 보존하고 한도 안에서는 본문, 순서, 기존 cut 및 그림 상태를 그대로 복사한다', () => {
  const docs = Object.freeze([Object.freeze({ ...doc('두 문장'), cut: true }), Object.freeze({ ...doc('', 2), image: true })]);
  const copy = focusedDocs(docs, rows('자료1 표3'), 4);
  assert.deepEqual(copy, docs);
  assert.notEqual(copy, docs);
  assert.notEqual(copy[0], docs[0]);
  copy[0].text = '대체';
  assert.equal(docs[0].text, '두 문장');
  assert.deepEqual(focusedDocs([], []), []);
});

test('전반과 참고 위치를 함께 적으면 문서별 표와 앞뒤 내용도 함께 읽는다', () => {
  const source = '머리말\n' + fill + '표 1 첫 번째 비교\n' + fill.repeat(2) + '표 2 두 번째 비교\n' + fill + '맺음말';
  const [a, b] = focusedDocs([doc(source), doc(source, 2)], rows('보고서 전체\n참고 자문4-1 표1·자문4-2 표2'), 1200);
  assert.match(a.text, /머리말.*첫 번째 비교.*맺음말/s);
  assert.doesNotMatch(a.text, /두 번째 비교/);
  assert.match(b.text, /머리말.*두 번째 비교.*맺음말/s);
  assert.doesNotMatch(b.text, /첫 번째 비교/);
});

test('기본 발췌에서 빠진 실제 표를 다시 찾고, 다른 번호·목차·단순 인용을 피한다', () => {
  const text = '표 30 다른 자료\n표 3-1 세부 자료\n표 3 ... 70\n표 3을 참고한다.\n' + fill.repeat(13)
    + '분석 대상\n[Table 3] 실측 결과\n후속 계산 근거\n' + fill.repeat(38);
  const original = Object.freeze(doc(text));
  assert.doesNotMatch(opinionInput({}, [{ ...original }], 70_000), /후속 계산 근거/);
  const retry = focusedDocs([original], rows('자문4-1 표 3'));
  assert.ok(retry[0].cut);
  assert.ok(retry[0].text.length <= 60_000);
  assert.match(opinionInput({}, retry, 70_000), /분석 대상\n\[Table 3\] 실측 결과\n후속 계산 근거/);
  assert.match(repairDocs([original], rows('자문4-1 표 3'))[0].text, /분석 대상\n\[Table 3\] 실측 결과\n후속 계산 근거/);
  assert.equal(original.text, text);
  assert.equal(original.cut, undefined);
});

test('자료별 위치와 공통 위치를 각각 찾아 원문 순서대로 싣고, 겹치는 구간은 한 번만 담는다', () => {
  const docs = [1, 2].map(n => doc(fill + '6.40 다른 절\n16.4 다른 절\n6.4 기준' + n + fill + 'Ⅳ. 비교' + n
    + fill + '결론\n한계 및 제언' + n + fill, n));
  const result = focusedDocs(docs, rows('자문4-1·4-2 결론', '자문4-1 6.4·자문4-2 Ⅳ', '자료1·2 한계 및 제언', '자료1 6.4'), 500);
  assert.match(result[0].text, /6.4 기준1[\s\S]+결론\n한계 및 제언1/);
  assert.doesNotMatch(result[0].text, /Ⅳ\. 비교1/);
  assert.match(result[1].text, /Ⅳ\. 비교2[\s\S]+결론\n한계 및 제언2/);
  assert.doesNotMatch(result[1].text, /6\.4 기준2/);
  assert.ok(result.every(d => d.cut && d.text.split('결론').length === 2));
  assert.ok(result.reduce((n, d) => n + d.text.length, 0) <= 500);
});

test('PDF 쪽과 인쇄 번호, 각종 위치를 구분하고 읽지 못한 앞 자료 때문에 번호를 당기지 않는다', () => {
  const d = doc(fill + '[PDF 70쪽]\n다른 쪽' + fill + '[PDF 7쪽]\n지정한 실제 면' + fill + '- 7 -\n인쇄 번호' + fill
    + '제 2 장 검토 기준' + fill + 'Fig. 12 측정값' + fill + '자료의 신뢰성' + fill, 2);
  const [pdf] = focusedDocs([d], rows('자문4-2 PDF 7쪽'), 80);
  assert.match(pdf.text, /\[PDF 7쪽\]\n지정한 실제 면/);
  assert.doesNotMatch(pdf.text, /인쇄 번호/);
  const [print] = focusedDocs([d], rows('7쪽', '2장', '그림 12', '자료의신뢰성'), 300);
  assert.match(print.text, /인쇄 번호[\s\S]*검토 기준[\s\S]*측정값[\s\S]*자료의 신뢰성/);
});

test('쪽과 표가 함께 지정되면 같은 번호라도 지정한 면의 표를 발췌한다', () => {
  const text = '[PDF 1쪽]\n표 3 다른 내용' + fill + '[PDF 7쪽]' + fill
    + '표 3 해당 내용' + fill + '[PDF 8쪽]\n표 3 다른 내용' + fill;
  const [copy] = focusedDocs([doc(text)], rows('PDF 7쪽 표 3'), 180);
  assert.match(copy.text, /\[PDF 7쪽\][\s\S]+표 3 해당 내용/);
  assert.doesNotMatch(copy.text, /다른 내용/);
});

test('보고서의 인쇄 쪽수와 같은 면의 표 및 본문을 함께 발췌한다', () => {
  const text = '[PDF 1쪽]\n표 6-7 다른 면' + fill + '- 17 -\n[PDF 2쪽]\n보고 체계' + fill
    + '표 6-7 적용 대상' + fill + '-18-\n[PDF 3쪽]\n인계 방법' + fill + '- 19 -\n';
  const [combined] = focusedDocs([doc(text)], rows('18쪽 표 6-7'), 220);
  assert.match(combined.text, /표 6-7 적용 대상[\s\S]*-18-/);
  assert.doesNotMatch(combined.text, /다른 면/);
  const [pages] = focusedDocs([doc(text)], rows('18·19쪽'), 380);
  assert.match(pages.text, /보고 체계[\s\S]*-18-[\s\S]*인계 방법[\s\S]*- 19 -/);
});

test('축약한 그림과 PDF 쪽 번호는 문서 이름표를 분리한 다음 양쪽 모두 찾는다', () => {
  const text = fill + '34 다른 절' + fill + 'Fig. 21 첫 그림' + fill + 'Figure 34 둘째 그림' + fill
    + '[PDF 68쪽]\n첫 페이지' + fill + '- 84 -\n인쇄 번호' + fill + '[PDF 84쪽]\n둘째 페이지' + fill;
  const [other, target] = focusedDocs([doc(text), doc(text, 2)], rows('자문4-2 Fig. 21·34', '자문4-2 PDF 68·84쪽'), 600);
  assert.match(target.text, /첫 그림[\s\S]*둘째 그림[\s\S]*첫 페이지[\s\S]*둘째 페이지/);
  assert.doesNotMatch(target.text, /다른 절|인쇄 번호/);
  assert.doesNotMatch(other.text, /첫 그림|둘째 그림|첫 페이지|둘째 페이지/);
  const [plain] = focusedDocs([doc(text)], rows('Fig. 21·34', 'PDF 68·84쪽'), 300);
  assert.equal(plain.text, target.text);
});

test('자문 1의 장·절 범위는 중간 제목까지, 절과 표가 함께 있으면 두 근거를 보정과 최종 검증에 모두 싣는다', () => {
  const headings = [
    '제 1 장 대상', '1.1 개요', '1.2 시험 조건', '1.3 시험 방법', '1.4 시험 결과',
    '제 2 장 구성', '제 3 장 배치', '제 4 장 계산', '4.1 기준', '4.2 산출', '[표 4 - 2] 측정값', '4.3 결론',
  ];
  const text = '목차\n1.2 시험 조건 ····· 5\n4.2 산출 ... 21\n4.20 다른 절\n4.2 . 1 다른 절\n표 4-20 다른 표\n'
    + fill + headings.join(fill.repeat(3)) + fill.repeat(4);
  const source = { ...doc(text), tag: '자문1' };
  for (const [location, wanted] of [
    ['1.2~1.3', [2, 3]], ['4.1~4.2', [8, 9]], ['1.1~1.4', [1, 2, 3, 4]],
    ['4.2\n표 4-2', [9, 10]], ['4.2 표 4-2', [9, 10]], ['제1~4장', [0, 5, 6, 7]], ['4.2~4.3', [9, 11]],
  ]) {
    for (const excerpt of [repairDocs, focusedDocs]) {
      const [copy] = excerpt([source], rows(location), 500);
      const found = headings.filter(heading => copy.text.includes(heading));
      assert.deepEqual(found, wanted.map(i => headings[i]), `${excerpt.name} / ${location}`);
      assert.doesNotMatch(copy.text, /목차|···|다른 절|다른 표/);
      assert.ok(copy.cut && copy.text.length <= 500);
    }
  }
});

test('문서 번호 뒤의 범위만 펼치고 PDF 본문에서 띄어 쓴 절 번호도 찾는다', () => {
  const text = fill + '1.20 다른 절' + fill + '1 . 2 첫 제목' + fill + '1. 3 둘째 제목' + fill.repeat(4);
  const docs = [doc(text), doc(text, 2)];
  for (const excerpt of [repairDocs, focusedDocs]) {
    const [other, target] = excerpt(docs, rows('자문4-2 1.2~1.3'), 480);
    assert.match(target.text, /첫 제목[\s\S]*둘째 제목/);
    assert.doesNotMatch(target.text, /다른 절/);
    assert.doesNotMatch(other.text, /첫 제목|둘째 제목/);
  }
});

test('보고서 전체는 문구가 우연히 나온 단락 대신 앞·중간·끝과 실제 목차·요약·결론을 발췌한다', () => {
  const text = ['표지 제목', '목 차\n제 7장 결론 ... 52', '요 약 문\n시험 개요', '보고서 전체를 교정하였다.',
    '중간 본문', '유지비 산출 근거', '제 7 장 결론 및 제언\n실제 결과', '부록 내용', '원문 마지막'].join(fill.repeat(4));
  const source = Object.freeze(doc(text));
  const query = [{ location: '보고서 전체', question: '유지비 산출 근거가 타당한가?' }];
  for (const excerpt of [focusedDocs, repairDocs]) {
    const [copy] = excerpt([source], query, 1000);
    assert.match(copy.text, /^표지 제목[\s\S]*목 차[\s\S]*시험 개요[\s\S]*중간 본문[\s\S]*실제 결과[\s\S]*원문 마지막$/);
    if (excerpt === repairDocs) assert.match(copy.text, /유지비 산출 근거/);
    assert.ok(copy.cut && copy.text.length <= 1000);
    assert.ok(copy.text.split('\n…\n').every(s => text.includes(s)));
  }
});

test('전체와 특정 위치가 함께 지정돼도 해당 자료에서만 세 구간을 담고 이름표·짧은 원문·한도를 지킨다', () => {
  const text = ['앞부분', '2.1 지정 위치', '중간 부분', '표 8 실측값', '끝부분'].join(fill);
  const docs = [doc(text), doc(text, 2), doc('짧은 원문', 3)];
  const query = rows('자문4-1 보고서 전체', '자문4-1 2.1·자문4-2 표 8');
  for (const excerpt of [focusedDocs, repairDocs]) {
    const copy = excerpt(docs, query, 640);
    assert.deepEqual(copy.map(d => d.tag), ['자문4-1', '자문4-2', '자문4-3']);
    assert.match(copy[0].text, /^앞부분[\s\S]*지정 위치[\s\S]*중간 부분[\s\S]*끝부분$/);
    assert.doesNotMatch(copy[0].text, /실측값/);
    assert.match(copy[1].text, /실측값/);
    assert.doesNotMatch(copy[1].text, /앞부분|중간 부분|끝부분|지정 위치/);
    assert.deepEqual(copy[2], docs[2]);
    assert.ok(copy.reduce((n, d) => n + d.text.length, 0) <= 640);
  }
});

test('한 문항에 전체·세부 위치를 함께 적으면 영문 표제도 찾고 한도가 작아도 앞·중간·끝을 먼저 남긴다', () => {
  const source = doc(['도입', 'Contents', 'Executive summary', '본문', '2.1 기준', 'VI. Conclusions', '마침'].join(fill));
  const query = rows('자문4-1 보고서 전체·2.1');
  for (const excerpt of [focusedDocs, repairDocs]) {
    const [copy] = excerpt([source], query, 560);
    assert.match(copy.text, /Contents[\s\S]*Executive summary[\s\S]*2.1 기준[\s\S]*VI. Conclusions/);
    for (const max of [0, 1, 17, 48, 72]) {
      const [short] = excerpt([source], query, max);
      assert.ok(short.text.length <= max);
      if (max >= 48) assert.match(short.text, /^도입[\s\S]*본문[\s\S]*마침$/);
    }
  }
});

test('짧은 원문은 보존하고 단서가 없거나 한도가 매우 작아도 허용량을 넘기지 않는다', () => {
  const base = [doc(fill), doc('요약', 2), doc(fill, 3)];
  for (const max of [0, 1, 3, 19, 40, 85, 300]) {
    const copy = focusedDocs(base, rows('원문에 없음'), max);
    assert.ok(copy.reduce((n, d) => n + d.text.length, 0) <= max);
    if (max >= 19) assert.deepEqual(copy[1], base[1]);
  }
});

test('보정은 기존 표도 유지하고 질문의 실제 근거와 가까운 표제와 PDF 쪽 표시도 찾는다', () => {
  const text = '표 9 비용\n' + fill.repeat(20) + '[PDF 37쪽]\n' + fill
    + '표 8 측정값\n' + fill + '수소 누출량 및 긴급 차단 밸브 폐쇄 시간은 다음과 같다.' + fill.repeat(50);
  const original = Object.freeze(doc(text));
  const questions = [{ n: 1, location: '자문4-1 표 9', question: '수소 누출량과 긴급차단밸브의 폐쇄시간을 비교했는가?' }];
  assert.doesNotMatch(focusedDocs([original], questions, 720)[0].text, /폐쇄 시간/);
  const [copy] = repairDocs([original], questions, 720);
  assert.ok(copy.text.length <= 720 && copy.cut);
  assert.match(copy.text, /표 9 비용[\s\S]*\[PDF 37쪽\][\s\S]*표 8 측정값[\s\S]*긴급 차단 밸브 폐쇄 시간/);
  assert.equal(original.text, text);
  assert.ok(copy.text.split('\n…\n').every(s => text.includes(s)));
});

test('잘못된 문서 번호와 막연한 위치도 질문별로 다른 근거를 찾으며 반복 단어에 치우치지 않는다', () => {
  const text = '전압 '.repeat(1200) + fill + '6.4 배터리 시험\nBMS의 전압 편차와 허용오차를 기록한다.' + fill
    + '제 3 장 경보\n경보 발생 후 조치 절차 및 단계별 책임자' + fill;
  const questions = [
    { n: 1, location: '자문4-1 표 99', question: 'bms 전압 편차가 허용오차를 넘는가?' },
    { n: 8, location: '본문·부록', question: '경보 발생 시 조치 절차와 책임자가 분명한가?' },
  ];
  const [a, b] = repairDocs([doc(fill), doc(text, 2)], questions, 700);
  assert.match(b.text, /6\.4 배터리 시험[\s\S]*허용오차[\s\S]*제 3 장 경보[\s\S]*책임자/);
  assert.doesNotMatch(a.text + b.text, /표 99|본문·부록|전압 전압/);
  assert.ok(a.text.length + b.text.length <= 700);
});

test('한도 이내는 초안과 그림의 상태까지 보존하며 복사하고, 단서가 없어도 위치를 만들지 않는다', () => {
  const docs = [{ ...doc('짧은 원문'), cut: true }, { ...doc('', 2), image: true }];
  const copy = repairDocs(docs, rows('표 999'));
  assert.deepEqual(copy, docs);
  assert.notEqual(copy[0], docs[0]);
  for (const limit of [0, 1, 30, 240]) {
    const [short] = repairDocs([doc(fill)], rows('표 999'), limit);
    assert.ok(short.text.length <= limit);
    assert.doesNotMatch(short.text, /표 999|근거/);
  }
});
