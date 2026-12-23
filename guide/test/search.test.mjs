// 질문 창의 찾기 — 사람이 제 말로 물어도 맞는 화면이 앞에 오는가. 진짜 흐름(flows)으로 잰다.
//
// 흐름의 글을 고치거나 화면을 더하면 순위가 조금씩 움직인다 — 하나하나를 못 박지 않고 몇 개나 맞는지로 본다.
// 여기서 빨갛게 되면 `node guide/test/search.test.mjs` 의 출력에서 어긋난 질문을 보고, 화면의 말과 다르게 부르는 말이면 catalog.js 의 ALSO 에 더한다.

import test from 'node:test';
import assert from 'node:assert/strict';
import { FLOWS } from '../flows/index.js';
import { askInput, localAnswer, search } from '../catalog.js';

/** 질문 → 그 일을 하는 화면(여럿이면 어느 것이든, 끝의 * 는 앞이 같은 것 모두). */
const ASKED = [
  ['회의실 예약 어떻게 해?', 'room.home|room.book'],
  ['회의실 두 시간 예약하려면?', 'room.home|room.book'],
  ['회의실 잡아줘', 'room.home|room.book|room.ask'],
  ['예약한 회의실 취소하고 싶어', 'room.cancel'],
  ['회의 시간을 바꾸려면?', 'room.modify|room.moving'],
  ['방금 잡은 회의실을 다른 시간으로 옮기려면', 'room.moving|room.modify'],
  ['회의를 한 시간 더 늘리고 싶어', 'room.extend'],
  ['내일 오후에 빈 회의실 찾아줘', 'room.ask|room.home'],
  ['차 빌리려면 어떻게 해?', 'car.home|car.book'],
  ['출장 갈 때 회사 차 쓰려면', 'car.home|car.book|attend.cars|attend.trip'],
  ['KTX 표는 어디서 봐?', 'car.ktx|car.ktxlist'],
  ['서울 가는 기차 시간 보고 싶어', 'car.ktx|car.ktxask|car.ktxlist'],
  ['부산 가는 비행기 찾기', 'car.flight|car.flightlist'],
  ['김포행 항공권', 'car.flight|car.flightlist'],
  ['연차 쓰려면?', 'attend.leave|attend.leaveWfa'],
  ['반차 신청은 어디서 해?', 'attend.leave'],
  ['내일 하루 쉬고 싶어', 'attend.leave'],
  ['남은 연차가 며칠인지 보고 싶어', 'attend.leave'],
  ['가족 생일 지원', 'attend.leaveWfa|attend.wfaOnly'],
  ['출장 신청하는 법', 'attend.trip'],
  ['출장비는 어떻게 받아?', 'attend.trip*'],
  ['여비계산서는 어디서 만들어?', 'attend.trip*'],
  ['영수증 어디에 올려?', 'attend.send|attend.trip*'],
  ['올린 휴가 취소하고 싶어', 'attend.cancel|attend.itemApproved|attend.itemWaiting|attend.list'],
  ['병원 때문에 두 시간 나갔다 와야 해', 'attend.leaveout'],
  ['출근시간 바꾸기', 'attend.flexDay|attend.flexAll|attend.flexWeek'],
  ['부서소통회 올리기', 'attend.out'],
  ['외부 교육 가는 날 근태', 'attend.out'],
  ['건강검진 가는 날은 뭘로 올려?', 'attend.health'],
  ['노트북 사려고 하는데 품의는 어디서 써?', 'gongmun.home|gongmun.purchase*'],
  ['구독 결제 품의 쓰기', 'gongmun.home|gongmun.subscribe'],
  ['구매요청서 쓰기', 'gongmun.home|gongmun.order*'],
  ['올린 공문 결재가 어디까지 갔는지', 'gongmun.history'],
  ['예전 공문 찾기', 'gongmun.search|gongmun.history'],
  ['부서장 이름이 바뀌었어', 'gongmun.preset'],
  ['공문 제목 형식 바꾸고 싶어', 'gongmun.template'],
  ['국제표준 게시판에 올리기', 'gongmun.standard'],
  ['자문 새로 시작하려면', 'consult.home'],
  ['자문위원 추가하기', 'consult.experts'],
  ['위원 등급 고르기', 'consult.experts'],
  ['자문료는 어디서 정하나요?', 'consult.works|consult.experts|consult.draft'],
  ['자문 메일 보내기', 'consult.mail'],
  ['자문의견서 양식 만들기', 'consult.opinion'],
  ['자문 끝나고 쓰는 공문', 'consult.docAfter'],
  ['보고서가 너무 두꺼운데 나눌 수 있어?', 'consult.split'],
  ['위원이 서류를 보냈는지 확인하려면', 'mail.consult|mail.home|mail.detail'],
  ['행정 담당에게 서류 보내기', 'mail.handoff|mail.handoffAuto|mail.consult'],
  ['아직 답장 안 한 사람 보기', 'mail.home|mail.detail'],
  ['회신 온 거 보기', 'mail.home|mail.detail|mail.consult'],
  ['독촉 메일을 또 보냈어', 'mail.attach'],
  ['메일 확인 주기를 바꾸려면', 'mail.settings'],
  ['받는 사람 주소가 틀렸어', 'mail.edit|consult.mail|consult.experts'],
  ['과제 새로 만들기', 'rnd.add|rnd.form|rnd.none'],
  ['사업계획서 넣기', 'rnd.add|rnd.set|rnd.yearEmpty'],
  ['계획서가 바뀌었어', 'rnd.change|rnd.reviseCheck|rnd.add'],
  ['예산이 얼마 남았는지', 'rnd.erp|rnd.acct'],
  ['참여연구원 보기', 'rnd.staff'],
  ['연구 기간 적는 곳', 'rnd.form|rnd.info'],
  ['과제번호 확인', 'rnd.info'],
  ['회의록 남기기', 'rnd.log'],
  ['공유폴더 권한 주기', 'rnd.perm'],
  ['일일 업무 제출하기', 'mine.plan'],
  ['목표 비율 정하기', 'mine.watch|mine.plan'],
  ['내 예약 다 보기', 'mine.home'],
  ['이번 주 내 일정 보기', 'mine.home'],
  ['API 키 넣는 곳', 'settings.llm'],
  ['클로드 연결하기', 'settings.llm'],
  ['팀즈 연결이 안 돼', 'settings.conn'],
  ['원드라이브로 과제 공유', 'settings.plus|rnd.set|rnd.perm'],
  ['안 쓰는 탭 숨기기', 'settings.general'],
  ['새로고침 단추는 뭐야?', 'any.head'],
  ['고장난 거 알리고 싶어', 'any.help'],
];
const hit = (id, want) => want.split('|').some((w) => (w.endsWith('*') ? id.startsWith(w.slice(0, -1)) : id === w));
const share = (n) => n / ASKED.length;
const list = (miss) => miss.map(([q, got]) => `\n  ${q} → ${got}`).join('');

test('사람이 제 말로 물어도 맞는 화면이 앞에 온다', () => {
  const ranks = ASKED.map(([q, want]) => { const got = search(FLOWS, q).map((r) => r.scene.id); return [q, got.findIndex((id) => hit(id, want)), got.slice(0, 3).join(' ')]; });
  const outside = (n) => ranks.filter(([, at]) => at < 0 || at >= n).map(([q, , got]) => [q, got]);
  assert.ok(share(outside(1).length) <= 0.3, `첫째가 아닌 것이 너무 많다${list(outside(1))}`);
  assert.ok(share(outside(3).length) <= 0.08, `앞 셋에 없다${list(outside(3))}`);
  assert.ok(share(outside(6).length) <= 0.03, `앞 여섯에 없다${list(outside(6))}`);
});

test('Claude 에 닿지 않아도 넷에 셋은 맞는 화면으로 답한다', () => {
  const miss = ASKED.filter(([q, want]) => { const r = localAnswer(FLOWS, q); return !r || !hit(r.scene.id, want); }).map(([q]) => [q, localAnswer(FLOWS, q)?.scene.id || '없음']);
  assert.ok(share(miss.length) <= 0.25, `틀린 화면으로 답했다${list(miss)}`);
});

test('패널과 상관없는 질문에는 아는 체하지 않는다', () => {
  for (const q of ['점심 뭐 먹지?', '오늘 날씨 어때?', '주식 시세 알려줘', '영어로 번역해줘', '서울 맛집 추천']) assert.equal(localAnswer(FLOWS, q), null, q);
});

test('묻는 글에는 맞는 화면의 자세한 안내가 들어 있고, 모든 화면의 이름이 있으면서도 짧다', () => {
  let size = 0;
  const miss = [];
  for (const [q, want] of ASKED) {
    const text = askInput(FLOWS, q);
    size += text.length;
    if (![...text.matchAll(/^## (\S+)/gm)].some((m) => hit(m[1], want))) miss.push([q, '']);
    for (const s of FLOWS) assert.ok(text.includes(`- ${s.id} |`), `${q}: ${s.id} 가 목록에 없다`);
  }
  assert.ok(share(miss.length) <= 0.03, `자세한 안내가 빠졌다${list(miss)}`);
  assert.ok(size / ASKED.length <= 13_000, `한 번 묻는 글이 길다 — 평균 ${Math.round(size / ASKED.length)}자`);
});

test('이어 묻는 말이면 바로 앞 물음의 화면도 함께 보낸다', () => {
  const text = askInput(FLOWS, '그건 어디에 있어?', { mode: 'mine', history: [{ q: 'KTX 조회하기', a: '차량 탭에서 합니다.' }] });
  assert.match(text, /^## car\.ktx \|/m);
});
