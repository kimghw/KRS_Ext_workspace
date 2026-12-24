// 엔진과 눈 — 지금 장면·다음 단계 고르기, 사람이 누른 칸을 따라가기, 다른 화면으로 가는 길. 화면은 jsdom 의 작은 본보기다.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createLook, describe, isField } from '../look.js';
import { createEngine } from '../engine.js';

const PAGE = `<!doctype html><body><main class="app">
  <button id="settingsShortcut">설정</button>
  <nav><button id="tabRoom" class="tab">회의실</button><button id="tabCar" class="tab">차량</button><button id="tabGongmun" class="tab" hidden>공문</button></nav>
  <section id="room">
    <div id="kinds"><button data-k="a" aria-pressed="false">가</button><button data-k="b" aria-pressed="false">나</button></div>
    <label>제목 <input id="name" placeholder="예) 회의" title="목록에 이 이름으로 보입니다"></label>
    <select id="hours"><option value="">고르기</option><option value="2">2시간</option></select>
    <textarea id="memo" placeholder="적을 말"></textarea>
    <details id="more"><summary>더 보기</summary><input id="extra"></details>
    <button id="openBox" aria-controls="boxed" aria-expanded="false">상자 열기</button><div id="boxed" class="hidden"><input id="inside"></div>
    <button id="go">예약하기</button>
    <input id="lonely" aria-label="좌석 수" title="필요한 좌석 수를 적습니다">
  </section>
  <section id="popup" hidden><button id="ok">확인</button></section>
</main></body>`;

const ROOM = [
  { id: 'room.popup', mode: 'room', title: '확인', about: '한 번 더 봅니다.', when: (d) => d.shown('#popup'), steps: [{ id: 'ok', at: '#ok', title: '확인을 누르세요', say: '', do: 'click' }] },
  {
    id: 'room.main', mode: 'room', title: '회의실', about: '빈 시간을 골라 예약합니다.',
    can: [{ label: '예약하기', at: '#go' }, { label: '차량 고르기', go: 'car.main' }, { label: '없는 자리', at: '#nowhere' }, { label: '없는 화면', go: 'nope' }],
    steps: [
      { id: 'kind', at: '#kinds', title: '종류를 고르세요', say: '', do: 'choose', done: (d) => d.on('#kinds button') },
      { id: 'name', at: '#name', title: '제목을 적으세요', say: '', eg: '주간 회의', do: 'type', done: (d) => d.filled('#name') },
      { id: 'hours', at: '#hours', title: '시간을 고르세요', say: '', do: 'select', optional: true, done: (d) => d.filled('#hours') },
      { id: 'extra', at: '#extra', title: '더 적으세요', say: '', do: 'type', optional: true, fold: true, done: (d) => d.filled('#extra') },
      { id: 'hidden', at: '#inside', title: '안의 칸', say: '', do: 'type', done: (d) => d.filled('#inside') },
      { id: 'go', at: '#go', title: '예약하기를 누르세요', say: '', do: 'click', care: '실제로 예약됩니다.' },
    ],
  },
  { id: 'car.box', mode: 'car', title: '상자', about: '상자 안입니다.', when: (d) => d.shown('#inside'), enter: [{ id: 'open', at: '#openBox', title: '상자를 여세요', say: '', do: 'click', done: (d) => d.open('#openBox') }], steps: [{ id: 'in', at: '#inside', title: '적으세요', say: '', do: 'type' }] },
  { id: 'car.main', mode: 'car', title: '차량', about: '차를 고릅니다.', steps: [] },
  { id: 'gongmun.main', mode: 'gongmun', title: '공문', about: '공문을 씁니다.', steps: [] },
  { id: 'settings.llm', mode: 'settings', title: 'Claude 연결', about: '키를 넣습니다.', steps: [] },
];

function boot(flows = ROOM) {
  const { window } = new JSDOM(PAGE);
  const doc = window.document;
  const at = { mode: 'room', settings: false };
  let clock = 1000;
  const look = createLook(doc);
  const engine = createEngine({ flows, look, where: () => ({ ...at }), now: () => clock, strict: true });
  const $ = (id) => doc.getElementById(id);
  const pick = (k) => { for (const b of $('kinds').children) b.setAttribute('aria-pressed', String(b.dataset.k === k)); };
  return { window, doc, at, look, engine, $, pick, later: (ms) => { clock += ms; }, id: () => { const v = engine.view(); return v.step ? v.step.id : v.phase; } };
}

test('눈 — 숨긴 탭의 것은 건너뛰고 보이는 첫 것을 짚는다. 닫힌 칸 안은 보이지 않는 것이고, 여는 단추를 찾는다', () => {
  const { look, $, doc } = boot();
  assert.equal(look.first('.tab'), $('tabRoom'));
  assert.equal(look.count('.tab'), 2);
  assert.equal(look.first(['#tabGongmun', '#tabCar']), $('tabCar'));
  assert.equal(look.shown('#extra'), false);
  assert.equal(look.shown('#more summary'), true, '요약 줄은 닫혀 있어도 보인다');
  assert.equal(look.opener('#extra'), doc.querySelector('#more summary'));
  assert.equal(look.opener('#inside'), $('openBox'));
  assert.equal(look.opener('#ok'), null, '여는 단추가 없는 숨은 칸');
  $('more').open = true;
  assert.equal(look.shown('#extra'), true);
  assert.equal(look.filled('#name'), false);
  $('name').value = '  회의 ';
  assert.equal(look.value('#name'), '회의');
  assert.equal(look.on('#kinds button'), false);
  assert.equal(look.has('#ok'), false);
  assert.ok(isField($('name')) && isField($('memo')) && isField($('hours')) && !isField($('go')));
});

test('흐름에 없는 칸은 스스로 말하는 이름과 설명 — 적힌 값은 읽지 않는다', () => {
  const { $ } = boot();
  assert.deepEqual(describe($('name')), { title: '제목', say: '목록에 이 이름으로 보입니다' });
  assert.deepEqual(describe($('lonely')), { title: '좌석 수', say: '필요한 좌석 수를 적습니다' });
  $('memo').value = '비밀';
  assert.deepEqual(describe($('memo')), { title: '적을 말', say: '' });
  assert.equal(describe($('inside')), null);
});

test('앞에서부터 끝나지 않은 첫 단계를 가리키고, 채우면 다음으로 간다. 보이지 않는 칸의 단계는 세지 않는다', () => {
  const { engine, $, pick, id } = boot();
  let v = engine.view();
  assert.equal(v.scene.id, 'room.main');
  assert.equal(v.step.id, 'kind');
  assert.deepEqual([v.index, v.total, v.fresh], [1, 5, true], '숨은 칸(#inside)의 단계는 빠진다');
  assert.deepEqual(v.can.map((c) => c.label), ['예약하기', '차량 고르기'], '갈 수 없는 것은 보이지 않는다');
  pick('b');
  assert.equal(id(), 'name');
  $('name').value = '주간 회의';
  v = engine.view();
  assert.equal(v.step.id, 'hours');
  assert.equal(v.node, $('hours'));
});

test('건너뛰기·이전·다음 — 되짚어 보면 끝낸 단계도 보이고, 다음을 누르면 할 차례로 돌아온다', () => {
  const { engine, $, pick, id } = boot();
  pick('a');
  $('name').value = '회의';
  assert.equal(id(), 'hours');
  engine.next();
  assert.equal(id(), 'extra+', '접힌 칸의 단계는 여는 것부터');
  assert.match(engine.view().step.title, /‘더 보기’/);
  engine.prev();
  assert.equal(id(), 'hours');
  engine.prev();
  engine.prev();
  const v = engine.view();
  assert.deepEqual([v.step.id, v.done], ['kind', true]);
  engine.next();
  assert.equal(id(), 'name');
  engine.next();
  assert.equal(id(), 'hours', '건너뛴 것도 되짚을 때는 차례대로 보인다');
  engine.next();
  assert.equal(id(), 'extra+');
  engine.next();
  assert.equal(id(), 'go');
  engine.next();
  assert.equal(engine.view().phase, 'end');
  engine.prev();
  assert.equal(id(), 'go');
  engine.again();
  assert.equal(id(), 'hours', '처음부터 — 끝낸 것은 끝난 그대로다');
});

test('사람이 어떤 칸에 들어가면 그 칸으로 — 적는 동안 붙들고, 다 적고 나오면 다음을 가리킨다', () => {
  const { engine, $, pick, id } = boot();
  pick('a');
  assert.equal(engine.touched($('hours')), true);
  assert.equal(id(), 'hours');
  $('hours').value = '2';
  assert.equal(id(), 'hours', '나올 때까지 붙든다');
  assert.equal(engine.settled(), true);
  engine.release();
  assert.equal(id(), 'name', '앞의 꼭 채울 칸으로 돌아온다');
  // 뒤의 것을 먼저 누르면 그 앞의 선택 단계는 지나친 것이다.
  $('name').value = '회의';
  $('hours').value = '';
  assert.equal(engine.touched($('go')), false);
  assert.equal(engine.view().phase, 'end', '누른 단추는 끝난 것이고 앞의 선택 단계는 건너뛰었다');
});

test('흐름에 없는 칸에 들어가면 그 칸의 이름·설명을 보이고, 나오면 하던 자리로', () => {
  const { engine, $, id } = boot();
  engine.touched($('lonely'));
  const v = engine.view();
  assert.deepEqual([v.phase, v.step.title, v.step.say, v.node], ['aside', '좌석 수', '필요한 좌석 수를 적습니다', $('lonely')]);
  engine.release();
  assert.equal(id(), 'kind');
});

test('떠 있는 창이 서면 그 장면으로 — 잠깐 다녀오면 건너뛴 것이 남고, 오래 떠났다 오면 처음부터', () => {
  const { engine, $, pick, id, later } = boot();
  pick('a');
  $('name').value = '회의';
  engine.next();
  assert.equal(id(), 'extra+');
  $('popup').hidden = false;
  assert.equal(engine.view().scene.id, 'room.popup');
  later(300);
  $('popup').hidden = true;
  assert.equal(id(), 'extra+');
  $('popup').hidden = false;
  engine.view();
  later(5000);
  $('popup').hidden = true;
  assert.equal(id(), 'hours');
});

test('화면을 비우고 다시 시작하면 건너뛴 표시를 지운다', () => {
  const { engine, $, pick, id } = boot();
  pick('a');
  $('name').value = '회의';
  engine.next();
  assert.equal(id(), 'extra+');
  pick('');
  $('name').value = '';
  assert.equal(id(), 'kind');
  pick('a');
  $('name').value = '다음 회의';
  assert.equal(id(), 'hours');
});

test('다른 화면으로 가는 길 — 탭 단추, 설정 톱니, 그 장면까지의 단추를 차례로 가리키고 다 오면 그 장면을 처음부터', () => {
  const { engine, at, $ } = boot();
  assert.equal(engine.go('nope'), false);
  engine.go('car.box');
  let v = engine.view();
  assert.deepEqual([v.phase, v.node, v.step.title], ['goal', $('tabCar'), '‘차량’ 탭을 누르세요']);
  at.mode = 'car';
  v = engine.view();
  assert.deepEqual([v.phase, v.node], ['goal', $('openBox')]);
  $('openBox').setAttribute('aria-expanded', 'true');
  $('boxed').classList.remove('hidden');
  v = engine.view();
  assert.deepEqual([v.phase, v.scene.id, v.fresh], ['step', 'car.box', true]);
  assert.equal(engine.going(), '');
  engine.go('settings.llm');
  assert.equal(engine.view().node, $('settingsShortcut'));
  at.settings = true;
  assert.equal(engine.view().scene.id, 'settings.llm');
  engine.go('room.main');
  assert.match(engine.view().step.title, /설정을 닫으세요/);
  engine.stay();
  assert.equal(engine.view().scene.id, 'settings.llm');
});

test('설정에서 꺼 둔 탭이면 어디서 켜는지 알리고, 가는 단추가 보이지 않으면 어떤 곳인지만 알린다', () => {
  const { engine, at, $ } = boot();
  engine.go('gongmun.main');
  assert.match(engine.view().step.title, /‘공문’ 탭이 꺼져 있습니다/);
  at.mode = 'car';
  $('openBox').hidden = true;
  engine.go('car.box');
  const v = engine.view();
  assert.deepEqual([v.phase, v.scene.id, v.node], ['note', 'car.box', null]);
  assert.match(v.step.say, /^상자 안입니다\. .*‘안내 이어 보기’/);
  engine.next();
  assert.equal(engine.view().scene.id, 'car.main');
});

test('저절로 서는 장면으로 가자고 하면 그 탭까지 가서 첫 할 일을 보인다 — 그것이 그리로 가는 길이다', () => {
  const { engine, at, $ } = boot();
  at.mode = 'car';
  engine.go('room.popup');
  assert.match(engine.view().step.title, /‘회의실’ 탭을 누르세요/);
  at.mode = 'room';
  assert.deepEqual([engine.view().phase, engine.view().scene.id, engine.view().step.id], ['step', 'room.main', 'kind']);
  $('popup').hidden = false;
  assert.equal(engine.view().scene.id, 'room.popup', '그 일이 생기면 그 장면이 선다');
});

test('탭 자체로 가자고 했는데 다른 장면이 서 있으면(떠 있는 창·조회 실패) 그것부터 안내한다 — 길에서 멈춰 있지 않는다', () => {
  const { engine, at, $, pick } = boot();
  $('popup').hidden = false;
  engine.go('room.main');
  assert.deepEqual([engine.view().phase, engine.view().scene.id], ['step', 'room.popup']);
  $('popup').hidden = true;
  assert.equal(engine.view().scene.id, 'room.main');
  at.mode = 'car';
  engine.go('room.main');
  assert.equal(engine.view().step.id, 'tab');
  pick('a');
  $('name').value = '주간 회의';
  at.mode = 'room';
  assert.deepEqual([engine.view().phase, engine.view().scene.id, engine.view().step.id], ['step', 'room.main', 'hours'], '앞의 것을 이미 했으면 그 다음부터');
});

test('펴 둔 채 다른 곳을 만지던 칸으로 가자고 하면 그 칸을 만진 것으로 치고 그 장면이 선다 — 다른 곳을 만지면 돌아간다', () => {
  const { engine, $ } = boot([
    {
      id: 'room.more', mode: 'room', title: '더 보기', about: '', when: (d) => d.open('#more') && d.last('#more'),
      enter: [{ id: 'open', at: '#more > summary', title: '펼치세요', say: '', do: 'click', done: (d) => d.open('#more') }],
      steps: [{ id: 'extra', at: '#extra', title: '적으세요', say: '', do: 'type', done: (d) => d.filled('#extra') }],
    },
    { id: 'room.main', mode: 'room', title: '회의실', about: '', steps: [] },
  ]);
  engine.go('room.more');
  assert.equal(engine.view().node, $('more').firstElementChild);
  $('more').open = true;
  const v = engine.view();
  assert.deepEqual([v.phase, v.scene.id, v.node, engine.going()], ['step', 'room.more', $('extra'), '']);
  engine.touched($('go'));
  assert.equal(engine.view().scene.id, 'room.main');
});

/** 어느 탭에나 있는 것 — 만졌을 때 서는 아래 줄(any.bar)과 골랐을 때만 서는 둘러보기(any.head). */
const ANY = [
  {
    id: 'any.bar', mode: 'any', title: '아래 줄', about: '', when: (d) => d.last('#more'),
    steps: [{ id: 'extra', at: '#more', title: '적으세요', say: '', do: 'type', done: () => false }],
  },
  {
    id: 'any.head', mode: 'any', title: '머리', about: '단추들입니다.',
    steps: [
      { id: 'gear', at: '#settingsShortcut', title: '설정을 여닫습니다', say: '', do: 'look' },
      { id: 'gone', at: '#nowhere', title: '없는 단추', say: '', do: 'look' },
      { id: 'room', at: '#tabRoom', title: '회의실 탭입니다', say: '', do: 'look' },
    ],
  },
  ...ROOM,
];

test('어느 탭에나 있는 줄을 만지면 그 안내가 먼저 서고, 탭의 것을 만지면 돌아간다. 탭을 옮기라고 하지 않는다', () => {
  const { engine, at, $ } = boot(ANY);
  assert.equal(engine.view().scene.id, 'room.main');
  engine.touched($('more'));
  assert.equal(engine.view().scene.id, 'any.bar');
  at.mode = 'car';
  assert.equal(engine.view().scene.id, 'any.bar', '어느 탭에서나');
  engine.touched($('go'));
  assert.equal(engine.view().scene.id, 'car.main');
  at.settings = true;
  engine.go('any.bar');
  assert.equal(engine.view().scene.id, 'any.bar', '설정이 열려 있어도 닫으라고 하지 않는다');
});

test('둘러보기 — 저절로 서지 않고 고르면 하나씩 보인다. 다 보거나 다른 곳을 만지면 하던 자리로 돌아간다', () => {
  const { engine, at, $, pick, id } = boot(ANY);
  pick('a');
  assert.equal(id(), 'name');
  engine.next();
  assert.equal(id(), 'hours');
  engine.go('any.head');
  let v = engine.view();
  assert.deepEqual([v.phase, v.scene.id, v.step.id, v.index, v.total], ['step', 'any.head', 'gear', 1, 2], '없는 단추는 세지 않는다');
  engine.next();
  assert.equal(id(), 'room');
  engine.prev();
  assert.equal(id(), 'gear');
  engine.touched($('settingsShortcut'));
  assert.equal(id(), 'room', '보여 준 단추를 누르면 이어서 다음');
  engine.next();
  v = engine.view();
  assert.deepEqual([v.scene.id, v.step.id], ['room.main', 'hours'], '다 봤다 — 하던 단계로');
  engine.go('any.head');
  assert.equal(engine.view().scene.id, 'any.head');
  engine.touched($('go'));
  assert.equal(engine.view().scene.id, 'room.main', '다른 곳을 만졌다');
  engine.go('any.head');
  engine.stay();
  assert.equal(engine.view().scene.id, 'room.main');
  engine.go('any.head');
  at.settings = true;
  assert.equal(engine.view().scene.id, 'any.head', '화면을 옮겨도 이어진다');
  engine.go('car.main');
  assert.equal(engine.view().phase, 'goal', '다른 화면으로 가자고 하면 둘러보기는 그만');
});

test('접힌 칸의 이름 — 뒤에 붙은 건수·상태는 읽지 않는다', () => {
  const { engine, doc, $ } = boot([{ id: 'room.main', mode: 'room', title: '', about: '', steps: [{ id: 'extra', at: '#extra', title: '적으세요', say: '', do: 'type', fold: true, done: () => false }] }]);
  const head = $('more').firstElementChild;
  head.innerHTML = '<svg></svg><span>활동 로그</span><span>기록 없음</span>';
  assert.equal(engine.view().step.title, '‘활동 로그’ 칸을 펼치세요');
  head.textContent = '더 보기';
  assert.equal(engine.view().step.title, '‘더 보기’ 칸을 펼치세요');
  doc.getElementById('more').open = true;
  assert.equal(engine.view().step.title, '적으세요');
});

test('같은 화면에서 고른 카드만 바꾸면(key) 처음부터 — 앞 카드에서 누르거나 건너뛴 것이 남지 않는다', () => {
  let card = 'a';
  const { engine, $, id } = boot([{
    id: 'room.card', mode: 'room', title: '카드', about: '', key: () => card,
    steps: [
      { id: 'memo', at: '#memo', title: '적으세요', say: '', do: 'type', done: (d) => d.filled('#memo') },
      { id: 'go', at: '#go', title: '누르세요', say: '', do: 'click' },
    ],
  }]);
  engine.next();
  engine.touched($('go'));
  assert.equal(engine.view().phase, 'end');
  card = 'b';
  const v = engine.view();
  assert.deepEqual([v.step.id, v.fresh], ['memo', true]);
  assert.equal(id(), 'memo', '값이 그대로면 다시 지우지 않는다');
  engine.next();
  assert.equal(id(), 'go');
});

test('한 화면에 일할 곳이 둘이면 사람이 마지막으로 만진 쪽(last) — 다시 그려져 만진 줄이 없어져도 안다', () => {
  const { look, engine, $, doc } = boot([
    { id: 'room.form', mode: 'room', title: '신청서', about: '', when: (d) => d.last('#kinds'), steps: [] },
    { id: 'room.list', mode: 'room', title: '목록', about: '', steps: [] },
  ]);
  assert.equal(look.last('#kinds'), false, '아직 만진 것이 없다');
  assert.equal(engine.view().scene.id, 'room.list');
  engine.touched($('kinds').firstElementChild);
  $('kinds').replaceChildren(doc.createElement('button'));
  assert.equal(engine.view().scene.id, 'room.form');
  engine.touched($('go'));
  assert.equal(engine.view().scene.id, 'room.list');
});

test("'할 수 있는 일' 을 고르면 그 자리나 그 화면을 가리킨다", () => {
  const { engine, $ } = boot();
  const [here, there] = engine.view().can;
  engine.pick(here);
  let v = engine.view();
  assert.deepEqual([v.phase, v.node], ['aside', $('go')]);
  engine.next();
  assert.equal(engine.view().phase, 'step');
  engine.pick(there);
  v = engine.view();
  assert.deepEqual([v.phase, v.node], ['goal', $('tabCar')]);
});

test('조건이 던져도 패널은 멈추지 않는다 — 한 번 알리고 아닌 것으로 친다', (t) => {
  const { look } = boot();
  const warn = t.mock.method(console, 'warn', () => {});
  const engine = createEngine({
    flows: [{ id: 'room.bad', mode: 'room', title: '', about: '', when: () => { throw new Error('x'); }, steps: [] }, { id: 'room.main', mode: 'room', title: '회의실', about: '', steps: [] }],
    look, where: () => ({ mode: 'room', settings: false }),
  });
  assert.equal(engine.view().scene.id, 'room.main');
  engine.view();
  assert.equal(warn.mock.callCount(), 1);
});
