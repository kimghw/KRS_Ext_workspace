// 겹(overlay)·질문 창(ask)·배선(index)을 jsdom 의 작은 패널에 붙여 본다 — 켜고 끄기, 사람이 누른 것을 따라가기, 패널을 건드리지 않는 것.

import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createGuide } from '../index.js';
import { placeBubble, spotOf } from '../overlay.js';
import { askInput, createAnswerer, localAnswer, search, suggest } from '../catalog.js';

const PAGE = `<!doctype html><body><main class="app">
  <header><button id="guideToggle" aria-pressed="false">가이드</button><button id="guideAsk" aria-expanded="false">질문</button><button id="settingsShortcut">설정</button></header>
  <nav><button id="tabRoom">회의실</button><button id="tabCar">차량</button></nav>
  <section id="room"><button id="pick" aria-pressed="false">빈 칸</button><input id="name"><button id="go">예약하기</button></section>
  <section id="car" hidden><input id="where"></section>
</main><div id="helpbar"><input id="help"></div></body>`;

const FLOWS = [
  { id: 'any.help', mode: 'any', title: '아래 줄', about: '', when: (d) => d.last('#helpbar'), steps: [{ id: 'write', at: '#help', title: '고칠 점을 적으세요', say: '', do: 'type', done: (d) => d.filled('#help') }] },
  {
    id: 'room.main', mode: 'room', title: '회의실 예약', about: '빈 시간을 골라 예약합니다.', can: [{ label: '차량 빌리기', go: 'car.main' }],
    steps: [
      { id: 'pick', at: '#pick', title: '빈 칸을 누르세요', say: '파란 칸이 빈 시간입니다.', do: 'click', done: (d) => d.on('#pick') },
      { id: 'name', at: '#name', title: '회의 주제를 적으세요', say: '예약 목록에 보입니다.', eg: '주간 회의', do: 'type', done: (d) => d.filled('#name') },
      { id: 'go', at: '#go', title: '‘예약하기’ 를 누르세요', say: '맞으면 예약됩니다.', do: 'click', care: '누르면 실제로 예약됩니다.' },
    ],
    qa: [{ q: '여러 시간을 한꺼번에 예약할 수 있나요?', a: '빈 칸을 이어서 끌면 됩니다.' }],
  },
  { id: 'car.main', mode: 'car', title: '차량 빌리기', about: '행선지를 적고 차를 고릅니다.', steps: [{ id: 'where', at: '#where', title: '행선지를 적으세요', say: '도시 이름이면 됩니다.', eg: '부산', do: 'type', done: (d) => d.filled('#where') }], qa: [{ q: '운전자를 바꿀 수 있나요?', a: '이름을 눌러 고릅니다.' }] },
];

function boot({ ai = { cli: false, apiKey: '' }, ask = async () => ({ fails: [] }), saved = false } = {}) {
  const { window } = new JSDOM(PAGE, { pretendToBeVisual: true });
  const doc = window.document;
  const at = { mode: 'room', settings: false };
  const seen = { saved: [], log: [], asked: [], clicks: 0, inputs: 0 };
  const $ = (id) => doc.getElementById(id);
  // 가이드가 스스로 누르거나 적으면 여기 잡힌다 — 검사가 사람인 척 보낸 것은 human 으로 표시한다.
  let human = false;
  for (const type of ['click', 'input', 'change', 'submit']) doc.querySelector('.app').addEventListener(type, () => { if (!human) seen.clicks++; }, true);
  const guide = createGuide({
    doc, flows: FLOWS, where: () => ({ ...at }), ai: () => ai, strict: true,
    ask: (task, input, opts) => { seen.asked.push({ task, input, opts }); return ask(task, input, opts); },
    save: (on) => seen.saved.push(on), log: (...a) => seen.log.push(a),
    overlay: { wait: () => new Promise((r) => window.setTimeout(r, 1)), still: () => false },
  });
  guide.wire(saved);
  const as = (fn) => { human = true; try { fn(); } finally { human = false; } };
  const press = (node) => as(() => node.click());
  const type = (node, value) => as(() => { node.focus(); node.value = value; node.dispatchEvent(new window.Event('input', { bubbles: true })); });
  const settle = (ms = 180) => new Promise((r) => setTimeout(r, ms));
  const title = () => $('guideLayer')?.querySelector('.gd-title')?.textContent || '';
  const button = (text) => [...doc.querySelectorAll('#guideLayer button, #guideAskBox button')].find((b) => b.textContent === text || b.title === text);
  return { window, doc, at, seen, guide, $, press, type, settle, title, button };
}

test('말풍선 자리 — 위에 놓고, 모자라면 아래, 둘 다 안 되면 화면 아래 끝에. 좁은 화면 밖으로 나가지 않는다', () => {
  const v = { w: 380, h: 700 };
  const b = { w: 300, h: 150 };
  assert.deepEqual(placeBubble({ left: 20, top: 400, width: 100, height: 30 }, b, v), { side: 'above', left: 10, top: 236, tail: 60 });
  assert.equal(placeBubble({ left: 300, top: 60, width: 60, height: 30 }, b, v).side, 'below');
  const right = placeBubble({ left: 340, top: 60, width: 34, height: 30 }, b, v);
  assert.deepEqual([right.left, right.tail], [70, 282], '오른쪽 끝을 넘지 않고 꼬리는 말풍선 안에 남는다');
  assert.equal(placeBubble({ left: 0, top: 80, width: 380, height: 560 }, b, v).side, 'dock');
  assert.equal(placeBubble({ left: 0, top: 900, width: 80, height: 30 }, b, v).side, 'dock', '화면 밖');
  assert.equal(placeBubble(null, b, v).top, 540);
  assert.deepEqual(spotOf({ left: 100, top: 100, width: 200, height: 40 }, 'type'), { x: 126, y: 120 });
  assert.equal(spotOf({ left: 0, top: 100, width: 200, height: 400 }, 'click').y, 146);
});

test('머리의 단추로 켜고 끈다 — 켜면 첫 단계와 할 수 있는 일이 뜨고, 끄면 겹이 사라지고 듣지 않는다', async () => {
  const e = boot();
  assert.equal(e.$('guideLayer'), null, '꺼져 있으면 아무것도 없다');
  e.$('guideToggle').click();
  assert.equal(e.$('guideToggle').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(e.seen.saved, [true]);
  assert.equal(e.title(), '빈 칸을 누르세요');
  const text = e.$('guideLayer').textContent;
  assert.match(text, /회의실 예약/);
  assert.match(text, /1\/3/);
  assert.match(text, /빈 시간을 골라 예약합니다/);
  assert.ok(e.button('차량 빌리기'));
  e.$('guideToggle').click();
  assert.equal(e.$('guideLayer'), null);
  assert.deepEqual(e.seen.saved, [true, false]);
  e.$('pick').setAttribute('aria-pressed', 'true');
  await e.settle();
  assert.equal(e.$('guideLayer'), null);
});

test('켜 둔 채 닫았으면 열 때 켜져 있고, 다시 저장하지 않는다', () => {
  const e = boot({ saved: true });
  assert.equal(e.title(), '빈 칸을 누르세요');
  assert.deepEqual(e.seen.saved, []);
});

test('사람이 누르고 적는 대로 다음을 가리킨다 — 가이드는 패널을 누르지도 적지도 않는다', async () => {
  const e = boot({ saved: true });
  e.$('pick').addEventListener('click', () => e.$('pick').setAttribute('aria-pressed', 'true'));
  e.press(e.$('pick'));
  await e.settle();
  assert.equal(e.title(), '회의 주제를 적으세요');
  assert.match(e.$('guideLayer').textContent, /예 주간 회의/);
  assert.equal(e.button('차량 빌리기'), undefined, '단계를 밟는 동안은 할 수 있는 일을 접어 둔다');
  await e.settle(400);   // 마우스가 예시를 치는 동안에도
  assert.equal(e.$('name').value, '', '예시는 칸에 들어가지 않는다');
  e.type(e.$('name'), '팀 회의');
  await e.settle(260);
  assert.equal(e.title(), '회의 주제를 적으세요', '적는 동안은 붙들고');
  assert.ok(e.$('guideLayer').classList.contains('typing'));
  e.$('name').blur();
  await e.settle(260);
  assert.equal(e.title(), '‘예약하기’ 를 누르세요');
  assert.match(e.$('guideLayer').textContent, /누르면 실제로 예약됩니다/);
  assert.equal(e.seen.clicks, 0, '가이드가 낸 누름·입력이 없다');
});

test('탭을 옮기면 그 화면의 안내로 — 패널이 저절로 바뀌어도 따라간다', async () => {
  const e = boot({ saved: true });
  e.at.mode = 'car';
  e.$('room').hidden = true;
  e.$('car').hidden = false;
  await e.settle();
  assert.equal(e.title(), '행선지를 적으세요');
});

test('말풍선의 단추 — 건너뛰기·이전·할 수 있는 일·작게·끄기', async () => {
  const e = boot({ saved: true });
  assert.equal(e.button('이전').disabled, true);
  e.button('건너뛰기').click();
  assert.equal(e.title(), '회의 주제를 적으세요');
  e.button('이전').click();
  assert.equal(e.title(), '빈 칸을 누르세요');
  e.button('처음부터 다시 보기').click();
  e.button('차량 빌리기').click();
  assert.equal(e.title(), '‘차량’ 탭을 누르세요');
  assert.match(e.$('guideLayer').textContent, /가는 길 · 차량 빌리기/);
  e.button('그만').click();
  assert.equal(e.title(), '빈 칸을 누르세요');
  e.button('작게 보기').click();
  assert.ok(e.doc.querySelector('.gd-bubble').classList.contains('mini'));
  e.button('가이드 끄기').click();
  assert.equal(e.$('guideLayer'), null);
  assert.equal(e.$('guideToggle').getAttribute('aria-pressed'), 'false');
});

test('말풍선의 단추를 누르러 칸에서 나온 것은 붙든 단계를 놓지 않는다 — 다음은 그 단계의 다음이다', async () => {
  const e = boot({ saved: true });
  e.$('pick').setAttribute('aria-pressed', 'true');
  e.type(e.$('name'), '팀 회의');
  await e.settle(260);
  const next = e.button('다음');
  e.$('name').dispatchEvent(new e.window.FocusEvent('focusout', { bubbles: true, relatedTarget: next }));
  await e.settle();
  assert.equal(e.title(), '회의 주제를 적으세요');
  next.click();
  assert.equal(e.title(), '‘예약하기’ 를 누르세요');
});

test('말풍선이 볼 것을 가리면 머리를 끌어 옮기고, 다음 단계로 가면 제자리로 돌아온다', () => {
  const e = boot({ saved: true });
  const bubble = e.doc.querySelector('.gd-bubble');
  const head = e.doc.querySelector('.gd-head');
  const home = bubble.style.transform;
  const send = (type, x, y) => head.dispatchEvent(new e.window.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }));
  send('pointerdown', 100, 100);
  send('pointermove', 160, 220);
  send('pointerup', 160, 220);
  const moved = bubble.style.transform;
  assert.notEqual(moved, home);
  assert.equal(bubble.dataset.side, 'dock', '옮긴 동안은 꼬리를 뗀다');
  send('pointermove', 300, 300);
  assert.equal(bubble.style.transform, moved, '놓은 뒤에는 따라가지 않는다');
  e.button('건너뛰기').click();
  assert.equal(bubble.style.transform, home);
});

test('맨 아래 Help Chat 줄도 패널의 것이다 — 거기를 만지면 그 칸을 안내한다', async () => {
  const { guide, $, settle, title } = boot({ saved: true });
  await settle();
  assert.equal(title(), '빈 칸을 누르세요');
  $('help').focus();
  await settle();
  assert.equal(title(), '고칠 점을 적으세요');
  $('name').focus();
  await settle();
  assert.equal(title(), '회의 주제를 적으세요');
  guide.stop();
});

test('칸의 값만 저절로 채워진 것은 마우스가 움직일 때 알아본다', async () => {
  const { window, doc, guide, $, press, settle, title } = boot({ saved: true });
  press($('pick'));
  $('pick').setAttribute('aria-pressed', 'true');
  await settle(800);
  assert.equal(title(), '회의 주제를 적으세요');
  $('name').value = '받아 온 제목';
  await settle();
  assert.equal(title(), '회의 주제를 적으세요', '속성도 글도 바뀌지 않았다');
  doc.dispatchEvent(new window.Event('pointermove', { bubbles: true }));
  await settle();
  assert.equal(title(), '‘예약하기’ 를 누르세요');
  guide.stop();
});

test('캡처 막이나 질문 창이 떠 있는 동안은 비킨다', async () => {
  const e = boot({ saved: true });
  const veil = e.doc.createElement('div');
  veil.className = 'pcap';
  e.doc.body.append(veil);
  await e.settle();
  assert.equal(e.$('guideLayer').hidden, true);
  veil.remove();
  await e.settle();
  assert.equal(e.$('guideLayer').hidden, false);
  e.$('guideAsk').click();
  await e.settle();
  assert.equal(e.$('guideLayer').hidden, true);
  assert.equal(e.$('guideAsk').getAttribute('aria-expanded'), 'true');
  e.$('guideAsk').click();
  await e.settle();
  assert.equal(e.$('guideLayer').hidden, false);
});

test('질문 창 — 연결된 Claude 에 묻고 답과 그 화면으로 가는 단추를 보인다. 패널에 적은 글은 보내지 않는다', async () => {
  const e = boot({ ai: { cli: true, apiKey: '' }, ask: async () => ({ data: { answer: '1. ‘차량’ 탭을 누릅니다.\n2. 행선지를 적습니다.', scene: 'car.main' }, via: 'cli', costUsd: 0.01, fails: [] }) });
  e.$('name').value = '비밀 회의 이름';
  e.$('guideAsk').click();
  assert.ok(e.button('여러 시간을 한꺼번에 예약할 수 있나요?'), '이 화면에서 물을 만한 것');
  const input = e.doc.querySelector('#guideAskBox input');
  assert.equal(e.doc.activeElement, input);
  let pasted = 0;
  e.doc.addEventListener('paste', () => { pasted++; });
  input.dispatchEvent(new e.window.Event('paste', { bubbles: true, cancelable: true }));
  assert.equal(pasted, 0, '여기 붙인 것을 패널이 읽을 문서로 가져가지 않는다');
  input.value = '<b>차</b> 는 어떻게 빌려요?';
  e.doc.querySelector('#guideAskBox form').dispatchEvent(new e.window.Event('submit', { bubbles: true, cancelable: true }));
  await e.settle();
  const [{ task, input: sent, opts }] = e.seen.asked;
  assert.equal(task, 'guideAsk');
  assert.deepEqual(opts, { apiKey: '', useNative: true });
  assert.match(sent, /질문: <b>차<\/b> 는 어떻게 빌려요\?/);
  assert.match(sent, /지금 화면: 회의실 탭 › 회의실 예약 \(room\.main\)/);
  assert.doesNotMatch(sent, /비밀 회의 이름/);
  const box = e.$('guideAskBox');
  assert.match(box.querySelector('.gd-a').textContent, /1\. ‘차량’ 탭을 누릅니다\./);
  assert.equal(box.querySelector('.gd-q b'), null, '물은 글은 글자로만');
  assert.deepEqual(e.seen.log[0].slice(0, 2), ['guide', true]);
  e.button('화면에서 보여주기').click();
  assert.equal(box.hidden, true);
  assert.equal(e.guide.isOn(), true);
  assert.equal(e.title(), '‘차량’ 탭을 누르세요');
  assert.deepEqual(e.seen.saved, [], '보여주려고 켠 것은 저장하지 않는다');
});

test('질문 창 — Claude 가 없으면 적어 둔 안내에서 답하고, 실패해도 창은 살아 있다. Esc 로 닫는다', async () => {
  const e = boot();
  e.$('guideAsk').click();
  await e.guide.ask.put('여러 시간을 한꺼번에 예약할 수 있나요?');
  const answers = () => [...e.doc.querySelectorAll('.gd-a')].map((n) => n.textContent);
  assert.match(answers()[0], /빈 칸을 이어서 끌면 됩니다/);
  assert.match(answers()[0], /안내에서 찾음/);
  assert.equal(e.seen.asked.length, 0);
  await e.guide.ask.put('행선지는 어디에 적어요');
  assert.match(answers()[1], /차량 탭 › 차량 빌리기/);
  await e.guide.ask.put('zzzz');
  assert.match(answers()[2], /맞는 안내를 찾지 못했습니다/);
  e.doc.querySelector('#guideAskBox input').dispatchEvent(new e.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(e.$('guideAskBox').hidden, true);
});

test('답이 끝없이 늦으면 기다리지 않고 안내 자료에서 찾는다', async () => {
  const answer = createAnswerer({ flows: FLOWS, ai: () => ({ apiKey: 'k' }), ask: () => new Promise(() => {}), late: 20 });
  const r = await answer('운전자를 바꿀 수 있나요?');
  assert.deepEqual([r.via, r.scene.id, r.text], ['local', 'car.main', '이름을 눌러 고릅니다.']);
  assert.match(r.fails[0], /늦어/);
});

test('안내 자료 찾기 — 가까운 화면부터, 물을 만한 것은 지금 화면의 것부터, 보낼 글은 한도 안', () => {
  assert.equal(search(FLOWS, '차를 고르는 방법 알려줘요 — 차량')[0].scene.id, 'car.main');
  assert.equal(search(FLOWS, '회의실예약은 어떻게 하나요')[0].scene.id, 'room.main', '붙여 써도 찾는다');
  assert.deepEqual(search(FLOWS, '어떻게 하나요'), []);
  assert.equal(localAnswer(FLOWS, 'zzzz'), null);
  assert.deepEqual(suggest(FLOWS, { sceneId: 'car.main' }), ['운전자를 바꿀 수 있나요?']);
  assert.deepEqual(suggest(FLOWS, { sceneId: 'car.main', asked: ['운전자를 바꿀 수 있나요?'] }), []);
  const lots = [{ id: 'any.head', mode: 'any', title: '', about: '', steps: [], qa: [{ q: '머리 단추?', a: '-' }, { q: '아래 줄?', a: '-' }] },
    { id: 'car.main', mode: 'car', title: '', about: '', steps: [], qa: ['가', '나', '다', '라', '마'].map((q) => ({ q, a: '-' })) }];
  assert.deepEqual(suggest(lots, { sceneId: 'car.main', mode: 'car' }), ['가', '나', '다', '머리 단추?'], '어느 탭에나 있는 것은 끝에 하나');
  assert.deepEqual(suggest(lots, { mode: 'mail' }), ['머리 단추?', '아래 줄?'], '그 갈래에 물을 것이 없으면 그것으로');
  assert.deepEqual(suggest(lots, { sceneId: 'any.head', mode: 'car' }).slice(0, 3), ['머리 단추?', '아래 줄?', '가']);
  const many = Array.from({ length: 200 }, (_, i) => ({ ...FLOWS[1], id: `room.s${i}`, about: '설명 '.repeat(30) }));
  const text = askInput(many, '회의실', { mode: 'room', history: [{ q: '앞 물음', a: '앞 답' }] }, 18000);
  assert.ok(text.length <= 18000);
  assert.match(text, /앞선 문답 — 물음: 앞 물음/);
});
