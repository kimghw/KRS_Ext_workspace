// 위원이 작성 페이지에서 받아 회신하는 실제 의견서 DOCX(src/opinionword.js · word.json)를 자문 서류 검사(mailtrack/evidence.js)가
// 서명·작성일·평가 점수로 읽는지 본다(2026-12-16 사용자 지정: "서명유무, 날짜, 평가 점수만 확인해줘"). 양식이 바뀌어 칸 자리가 달라지면 여기서 걸린다.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { opinionWord } from '../src/opinionword.js';
import { collectEvidence } from '../mailtrack/evidence.js';

const base = JSON.parse(await readFile(new URL('../recipes/gongmun/research-form/forms/research_task/purposes/consult/opinion/word.json', import.meta.url), 'utf8'));
const ink = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const form = (sizes, imo = false) => ({
  title: '선적 전 점검과 화재 예방', scope: '본문', imo, ...(imo ? { decisions: ['제출', '수정 후 제출', '제출 보류'] } : {}),
  areas: sizes.map((n, k) => ['영역 ' + k, Array.from({ length: n }, (_, i) => ['제' + k + '장 ' + i, '질문 ' + k + '-' + i + '?'])]),
});

async function read(sizes, info, imo) {
  const size = sizes.reduce((a, b) => a + b, 0);
  const scores = Array.from({ length: size }, (_, i) => (i < (info.answered ?? size) ? i % 5 : null));
  const blob = await opinionWord(base, form(sizes, imo), 1, { affiliation: '가상 소속', name: '가상인', notes: sizes.map(() => '의견'), overall: '종합', ...info, scores });
  const { documents } = await collectEvidence([{ name: '[자문1] 선적 전 점검과 화재 예방_평가결과.docx', bytes: new Uint8Array(await blob.arrayBuffer()) }], async () => '');
  return documents[0].text;
}

test('실제 의견서 DOCX — 서명(글자·그린 그림)·작성일·모든 문항 응답을 읽고, 빠진 것을 구별한다. 이름·서명·날짜 값은 내보내지 않는다', async () => {
  const head = '[자문1] 자문의견서 - 선적 전 점검과 화재 예방 · ';
  const standard = [5, 5, 5, 5, 5];
  assert.equal(await read(standard, { date: '2026. 12. 15.', signature: '가상인' }), head + '응답 25/25 · 작성일 기재 · 서명 있음');
  assert.equal(await read(standard, { date: '2026-12-15', ink }), head + '응답 25/25 · 작성일 기재 · 서명 있음');
  assert.equal(await read(standard, { date: '2026-12-15', ink }, true), head + '응답 25/25 · 작성일 기재 · 서명 있음', 'IMO 양식');
  assert.equal(await read([4, 5, 3, 6], { date: '2026. 12. 15.', signature: '가상인' }), head + '응답 18/18 · 작성일 기재 · 서명 있음', '문항 수를 바꾼 양식');
  assert.equal(await read(standard, {}), head + '응답 25/25 · 작성일 없음 · 서명 없음');
  assert.equal(await read(standard, { date: '2026. 12. 15.', signature: '가상인', answered: 23 }), head + '응답 23/25 · 작성 중 · 작성일 기재 · 서명 있음');
});
