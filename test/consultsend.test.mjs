// 메일 탭 자문 서류 송부의 바깥 쪽(src/consultsend.js) — 자문 카드 → 과제 → 행정 담당 → 사내 ID 를 하나로 정할 때만 저절로, 아니면 까닭(2026-12-19).
// 저장소·받는 사람 찾기·Teams 는 가짜. 실제로 보내지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConsultSend, consultSendLines, docsLine, projectLabel } from '../src/consultsend.js';

const BOOK = { rndBook: { projects: [
  { id: 'p1', name: '전기차 해상운송 화재예방', alias: 'SOC', support: [{ name: '박보조', role: '연구 보조' }, { name: '홍길동', role: '행정 담당' }] },
  { id: 'p2', name: '빈 과제', alias: '', support: [] },
] } };
const CARD = { count: 1, name: '선적 전 점검 외 3건', project: '전기차 해상운송 화재예방', docs: { before: { at: '2026-12-10', docNo: 'D-1', by: 'user' }, after: { at: '2026-12-19', docNo: '', by: 'panel' } } };
const make = ({ card = CARD, hits = [{ id: 'hgd', name: '홍길동', title: '선임', dept: '총무팀' }], suggestFail = null } = {}) => createConsultSend({
  actions: null, cardOf: async () => card, storage: async () => structuredClone(BOOK),
  suggest: async () => { if (suggestFail) throw new Error(suggestFail); return hits; }, teams: async () => ({ up: false, canSendFile: false }),
});

test('docsLine·projectLabel·consultSendLines — 공문 기록 한 줄(자문 전·후), 과제는 [별칭] 이름, 빈 칸의 줄은 뺀다', () => {
  assert.equal(docsLine(CARD.docs), '자문 전 공문 D-1(2026-12-10) · 자문 후 공문(2026-12-19)');
  assert.equal(docsLine(null), '');
  assert.equal(docsLine({ after: { at: '', docNo: 'KRS-7' } }), '자문 후 공문 KRS-7');
  assert.equal(projectLabel({ name: '과제', alias: 'SOC' }), '[SOC] 과제');
  assert.equal(projectLabel({ name: 'SOC', alias: 'soc' }), 'SOC');
  assert.deepEqual(consultSendLines({ who: '이(가)', subject: '자문', file: 'a.zip' }), ['자문: 자문', '위원: 이(가)', '첨부: a.zip', '신분증·통장 사본 등 개인정보가 들어 있습니다 — 업무에만 쓰고 보관에 유의해 주세요.']);
});

test('plan — 카드가 하나이고 과제의 행정 담당(맡은 일에 행정)이 사내에서 꼭 한 사람이면 그 사람, 공문 기록 줄과 과제 이름', async () => {
  const p = await make().plan({ assignments: [{ address: 'a@x.kr', topics: ['t'] }] });
  assert.deepEqual([p.card, p.project, p.docs, p.admin, p.to?.id, p.why], [
    { name: '선적 전 점검 외 3건', project: '전기차 해상운송 화재예방' }, '[SOC] 전기차 해상운송 화재예방', '자문 전 공문 D-1(2026-12-10) · 자문 후 공문(2026-12-19)',
    { name: '홍길동', role: '행정 담당' }, 'hgd', '']);
});

test('plan — 하나로 정하지 못하면 받는 사람 없이 까닭: 카드 없음·여럿, 과제 없음, 행정지원 없음, 동명이인, 찾기 실패', async () => {
  const why = async (o) => { const p = await make(o).plan({ assignments: [] }); assert.equal(p.to, null); return p.why; };
  assert.match(await why({ card: { count: 0 } }), /자문 카드를 찾지 못했습니다/);
  assert.match(await why({ card: { count: 2 } }), /자문 카드가 2장/);
  assert.match(await why({ card: { ...CARD, project: '없는 과제' } }), /R&D 탭에서 과제 '없는 과제' 를 찾지 못했습니다/);
  assert.match(await why({ card: { ...CARD, project: '' } }), /자문 카드에 과제가 없습니다/);
  assert.match(await why({ card: { ...CARD, project: '빈 과제' } }), /행정지원이 없습니다/);
  assert.match(await why({ hits: [{ id: 'a', name: '홍길동' }, { id: 'b', name: '홍길동' }] }), /같은 사람이 2명/);
  assert.match(await why({ hits: [] }), /사내에서 찾지 못했습니다/);
  assert.match(await why({ suggestFail: '로그인이 필요합니다' }), /사내 ID 를 찾지 못했습니다 — 로그인이 필요합니다/);
});

test('way — Teams MCP 가 닿지 않으면 쪽지와 그 까닭', async () => {
  assert.deepEqual(await make().way(), { channel: 'memo', teams: false, why: 'Teams MCP 가 연결돼 있지 않습니다' });
});
