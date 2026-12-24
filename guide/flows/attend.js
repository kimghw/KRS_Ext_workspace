// 근태 탭의 안내 — 종류 고르기와 종류별 신청서, 기념일 지원 · 고치기 · 차량 잡기 · 말로 채우기 · 올린 결과. 신청 내역·정산·출퇴근 기록은 attendlist.js 에
// 있고 여기서 앞에 끼운다. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// - 날짜·시각·며칠간은 처음부터 채워져 있어(오늘 · 09:00 · 1D) 값만 보고는 사람이 본 것인지 모른다. 바꿨거나 그 뒤의 칸을 이미 적었으면 지난 것으로 친다.
//   휴가만은 뒤에 꼭 적을 칸이 없는데 결재요청이 처음부터 켜져 있다 — 그래서 날짜는 바꾸거나 사람이 넘길 때까지 붙든다.
// - ‘올릴 내용’은 빈 필수 칸도 붉은 칸도 없을 때만 나오고 결재요청도 그때만 켜진다. 남은 칸(rest)을 그 앞에 두면 빠뜨린 것이 있을 때 거기서 멈춘다.
// - 칸(#atFields)과 종류 줄(#atKinds)은 누를 때마다 통째로 다시 그려진다. d.last 에는 그 안에서 끝나는 짧은 이름([data-key="…"])만 쓴다.
// - 신청서의 결재요청·임시저장과 빈 차량은 한 번 누르면 나간다. 신청 내역의 단추들처럼 두 번 묻지 않는다.
// - 반차가 막힌 날(halfShut)에는 칸이 다 맞아도 결재요청이 잠긴다. 연차를 다루는 장면에는 모두 alarm 을 둔다.
// - 신청 내역은 처음에 앞날 것과 정산할 출장만 보이고, 읽는 데 몇 초 걸린다. 줄을 찾아 가는 길에는 hunt 를 끼운다.

import list from './attendlist.js';

/* ------------------------------------------------------------ 화면 읽기 */

/** 신청서의 칸 — 칸마다 data-key 가 있다. */
const BOX = {
  date: '#atFields [data-key="dateFrom"] input',
  start: '#atFields [data-key="start"] select',
  days: '#atFields [data-key="days"] .at-chips',
  span: '#atFields [data-key="span"] .at-chips',
  place: '#atFields [data-key="place"] input',
  venue: '#atFields [data-key="venue"] input',
  purpose: '#atFields [data-key="purpose"] input',
  sub: '#atFields [data-key="sub"] .at-chips',
  mode: '#atFields [data-key="flexMode"] .at-chips',
  half: '#atFields [data-key="half"] .at-chips',
  workplace: '#atFields [data-key="workplace"] input',
  carPlace: '#atFields [data-key="carPlace"] input',
  allDay: '#atFields [data-key="allDay"]',
  wfa: '#atFields [data-key="wfa"]',
  reason: '#atFields [data-key="wfaReason"] select',
};

const today = () => {
  const t = new Date();
  const two = (n) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}`;
};
/** 그 칸이 맞지 않아 붉은가 — 붉은 동안은 채웠어도 끝난 것이 아니다(칸 아래에 까닭이 적힌다). */
const wrong = (d, key) => d.shown(`#atFields .at-field.bad[data-key="${key}"]`);
/** 날짜를 오늘에서 바꿨는가. */
const moved = (d) => d.filled(BOX.date) && d.value(BOX.date) !== today();
/** 시작 시각을 처음 것에서 바꿨는가. */
const timed = (d) => d.shown(BOX.start) && d.value(BOX.start) !== '09:00';
/** 몇 시간인지 골랐는가. */
const spanned = (d) => d.on('#atFields [data-key="span"] .at-chip') && !wrong(d, 'span');
/** 목적·사유까지 적었는가 — 앞의 날짜는 지난 것이다. */
const told = (d) => d.filled(BOX.purpose);

/** 그 종류의 신청서가 펴져 있는가. */
const form = (d, kind) => d.shown('#atFormBody') && d.on(`#atKinds [data-kind="${kind}"]`);
/** 유연근무의 기간(day · week · all). */
const flex = (d, mode) => form(d, 'flex') && d.on(`#atFields [data-key="flexMode"] [data-choice="${mode}"]`);
/** 올려 둔 것을 불러와 고치는 중인가(기념일 지원만 붙이는 중도) — 그만두는 단추가 그때만 선다. 신청서를 접어 두어도 안다. */
const editing = (d) => d.nodes('#atEditCancel').some((n) => !n.classList.contains('hidden'));
/** 승인 전의 것을 회수해 같은 내용을 새 신청서로 불러왔는가. */
const refilled = (d) => d.says('#atStatus', /같은 내용을 폼에 불러왔습니다/) && (told(d) || moved(d));

/** 같은 칸이 여럿일 때 지금 적고 있는 칸, 아니면 빈 첫 칸, 다 찼으면 첫 칸 — 적는 동안 마우스가 다른 칸으로 달아나지 않게. */
const slot = (d, at) => {
  const all = d.nodes(at).filter(d.visible);
  return all.find((n) => n === d.doc.activeElement) || all.find((n) => !n.value.trim()) || all[0] || null;
};

/** HR 에 올리는 중인가 — 단추가 모두 잠긴다. */
const sending = (d) => d.shown('#attend[aria-busy="true"]');
const said = (d, re) => !sending(d) && d.says('#atStatus', re);
const alarmed = (d) => !sending(d) && d.shown('#atStatus.error');
/** HR 이 받았다고 한 것 — 여비계산서 등이 덜 됐으면 붉은 글이어도 시작은 같다. */
const sent = (d) => said(d, /^(결재요청|임시저장)했습니다/);
/** 담아 두기만 한 것 — 결재는 아직 올라가지 않았다. */
const saved = (d) => said(d, /^임시저장했습니다/);
/** 받았다는데 신청 내역에서 확인되지 않은 것. */
const lost = (d) => said(d, /목록에서 확인하지 못했습니다/);
const failed = (d) => alarmed(d) && !sent(d) && !lost(d);
/** 기념일 신청 화면을 채워 열었는가. */
const opened = (d) => said(d, /^기념일 지원 신청 화면에/);
/** 기념일 신청 화면만 열려다 못 열었는가 — 연차는 이미 올렸다고 누른 것이니 결재요청을 가리키지 않는다. */
const unopened = (d) => said(d, /^기념일 지원 신청 화면을 열지 못했습니다/);
/** 아직 적는 중인가 — 여는 동안과 연 뒤에는 고를 것이 없다. */
const asking = (d) => !opened(d) && !sending(d);
/** 계산서 아이콘이 켜져 있는가 — ‘결재요청’ 한 번에 여비계산서까지 만들어진다. */
const settling = (d) => d.on('#atFields [data-opt="settle"]');
/** 출근이 정시가 아닌 날에 고른 반차 — 그대로는 올라가지 않는다. */
const halfShut = (d) => d.shown('#at_half_msg.alarm');

/** 말로 채우기의 마지막 답. */
const reply = (d, re) => d.says('#atChatLog li.at-say.ai:last-child', re);
const reading = (d) => reply(d, /^읽는 중/);
/** 방금 말로 채운 답이 와 있고, 이어서 적고 있지는 않은가. */
const heard = (d) => d.last('#attend .at-chat') && reply(d, /./) && !reading(d) && !d.filled('#atChatInput');

/** 차량 상자의 알림 가운데 그 말이 든 것. */
const carNote = (d, re) => d.nodes('#atCars .at-cars-note').find((n) => re.test(n.textContent)) || null;

/** 방금 누른 차량이 잡혔는가. */
const gotCar = (d) => d.shown('#atCars .at-cars-note.ok');
/** 이 시간에 내 이름으로 잡힌 차량이 있는가 — 또 누르면 한 대가 더 잡힌다. */
const myCar = (d) => d.shown('#atCars .at-car.mine');
/** 신청이 나가지 않았다는 알림 — 다시 골라도 된다. */
const refusedCar = (d) => carNote(d, /^신청하지 못했습니다/);
/** 신청은 보냈는데 잡혔는지 모른다는 알림 — 그대로 또 누르면 두 번 잡힐 수 있다. */
const unsureCar = (d) => (myCar(d) ? null : carNote(d, /^신청을 보냈지만/));

const sumOf = (n) => n.querySelector('.at-sum')?.textContent.trim() || '';
/** 신청 내역에서 불러와 고칠 수 있는 첫 줄 — 임시저장 · 결재 중 · 승인된 것. 승인된 유연근무와 취소가 걸린 것은 여기서 못 고친다. */
const fixRow = (d) => d.nodes('#atList > li').find((n) => d.visible(n) && (n.matches('.open') ? !!n.querySelector('[data-act="edit"], [data-act="change"]')
  : n.matches('[class~="st-1"], [class~="st-2"], [class~="st-3"], [class~="st-5"]') && !n.matches('.cancelling, .cancelled')
    && !(n.matches('[class~="st-5"]') && /^유연/.test(sumOf(n)))))?.querySelector('.at-head') || null;
/** 기념일 지원을 붙일 수 있는 첫 연차 — 결재 중이거나 승인된 것. */
const leaveRow = (d) => d.nodes('#atList > li').find((n) => d.visible(n) && /^연차/.test(sumOf(n))
  && n.matches('[class~="st-2"], [class~="st-3"], [class~="st-5"]') && !n.matches('.cancelling, .cancelled'))?.querySelector('.at-head') || null;
/** 방금 올린 것의 줄 — 결과에 적힌 요약이 든 줄, 없으면 날짜가 같은 줄. 여럿 가운데 모르겠으면 아무 줄도 짚지 않는다. */
const sentRow = (d) => {
  const all = d.nodes('#atList > li > .at-head').filter(d.visible);
  const days = (s) => /\d+\/\d+(~\d+\/\d+)?/.exec(s)?.[0] || '';
  const result = d.text('#atStatus');
  return all.find((n) => sumOf(n) && result.includes(sumOf(n))) || all.find((n) => days(sumOf(n)) && days(sumOf(n)) === days(result)) || (all.length === 1 ? all[0] : null);
};

/* ------------------------------------------------------------ 어느 신청서에나 있는 단계 */

/** 건너뛴 필수 칸과 맞지 않는 칸 — 붉은 것부터. 채우면 없어지므로 끝났다고 하지 않는다. */
const rest = {
  id: 'rest', at: ['#atFields .at-field.bad', '#atFields .at-field.need'], title: '남은 칸을 마저 채우세요', do: 'click', done: () => false,
  say: '파란 테두리는 비어 있는 칸, 붉은색은 맞지 않는 칸입니다. 모두 맞아야 ‘결재요청’이 켜집니다.',
};
const check = (say = '날짜와 시간, 목적이 맞는지 보세요. 여기 적힌 그대로 올라갑니다.') => ({ id: 'check', at: '#atNeed', title: '‘올릴 내용’을 읽어 보세요', do: 'look', say });
const send = (care = '누르면 확인 창 없이 바로 결재가 올라갑니다.') => ({
  id: 'send', at: '#atSubmit:enabled', title: '맞으면 ‘결재요청’을 누르세요', do: 'click', care, done: () => false,
  say: '결과와 문서번호가 바로 아래에 적힙니다. 나중에 올리려면 ‘임시저장’을 누르세요.',
});

/** 출장일 수도 있는 신청서의 결재요청 — 계산서 아이콘이 켜져 있으면 주의에 그것까지 적는다. */
const sends = (when = () => true, more = {}) => [
  { ...send(), ...more, when: (d) => when(d) && !settling(d) },
  { ...send('누르면 확인 창 없이 바로 결재가 올라가고, e-Class에 여비계산서도 실제로 만들어집니다.'), ...more, id: 'sendTrip', when: (d) => when(d) && settling(d) },
];
/** 반차가 막힌 날 — 결재요청도 임시저장도 잠겨 있다. 고리는 알람 전체에(단추만 두르면 말풍선이 까닭을 가린다). */
const alarm = {
  id: 'alarm', at: '#at_half_msg', among: '[data-act="halfFlex"]', title: '반차가 안 되는 날이면 출근시간부터 바꾸세요', do: 'choose', when: halfShut, done: () => false,
  say: '출근이 정시가 아닌 날입니다. 날짜를 바꾸거나 이 단추를 누르세요. 단추를 누르면 ‘결재요청’ 한 번에 출근시간 변경과 반차, 두 건이 올라갑니다.',
};

/** 자동차를 켜 두고 다른 칸을 적는 중 — 빈 차량은 눌러야 잡힌다. 누르면 attend.cars 가 이어받는다. */
const spare = {
  id: 'spare', at: '#atCars .at-car.free:enabled', title: '차량도 잡으려면 빈 차량을 누르세요', do: 'click', optional: true,
  when: (d) => !gotCar(d) && !myCar(d) && !unsureCar(d), care: '한 번 누르면 다시 묻지 않고 실제로 신청됩니다.',
  say: '신청서의 날짜와 시간에 비어 있는 차량입니다. 누르지 않으면 차량은 잡히지 않습니다.',
};

/* ------------------------------------------------------------ 할 수 있는 일 */

const talk = { label: '말로 한 번에 채우기', go: 'attend.chat' };
const save = {
  label: '임시저장해 두기', at: '#atSave', when: (d) => d.enabled('#atSave'),
  say: 'HR에 담아 두기만 하고 결재는 올리지 않습니다. 신청 내역에서 이어 고칠 수 있습니다.',
};
const gcal = {
  label: '캘린더에도 남기기', at: '#atFields [data-opt="gcal"]',
  say: 'G 아이콘을 켜 두면 결재요청 뒤 구글 캘린더 일정 창이 채워져 열립니다. 저장은 그 창에서 누르세요.',
};
const wipe = { label: '비우고 다시 쓰기', at: '#atReset', say: '‘비우기’를 누르면 적던 것이 바로 지워집니다.' };

/* ------------------------------------------------------------ 오는 길 */

const stop = {
  id: 'stop', at: '#atEditCancel', title: '하던 것부터 그만두세요', do: 'click', fold: true, when: editing, done: () => false,
  say: '올려 둔 신청을 불러와 둔 상태입니다. ‘… 그만두기’를 눌러도 그 신청은 그대로입니다.',
};
const unfold = {
  id: 'open', at: '#atFormToggle', title: '접힌 신청서를 펴세요', do: 'click', done: (d) => d.shown('#atFormBody'),
  say: '제목 줄을 누르면 적던 내용이 그대로 나옵니다.',
};
/** 그 종류의 신청서까지 — 고치던 것 그만두기 · 종류 단추 · 접힌 신청서 펴기. */
const way = (kind, title, say) => {
  const at = `#atKinds [data-kind="${kind}"]`;
  return [stop, { id: 'kind', at, title, say, do: 'click', done: (d) => d.on(at) }, unfold];
};
const FLEX = way('flex', '‘유연’을 누르세요', '출근시간을 바꾸는 신청서가 나옵니다.');
const LEAVE = way('leave', '‘휴가’를 누르세요', '연차·반차와 체력단련을 올리는 신청서가 나옵니다.');
/** 칸 안의 선택지 하나를 고르는 길. */
const pick = (id, at, title, say) => ({ id, at, title, say, do: 'click', done: (d) => d.on(at) });
/** 신청 내역에서 줄(find)을 찾아 가는 길 — 로그인이 풀렸거나, 못 읽었거나, 읽는 중이거나, 지금 보이는 것에 없어도 끊기지 않게. lack 은 없을 때의 말. */
const hunt = (find, lack) => {
  const listing = (d) => d.shown('#atListWrap[aria-busy="true"]');
  const none = (d) => !find(d) && !listing(d);
  return [
    {
      id: 'login', at: '#atOpenLogin', title: '‘eclass 열기’를 눌러 로그인하세요', do: 'click', done: () => false,
      say: '로그인이 풀려 신청을 읽지 못했습니다. 로그인하고 패널로 돌아오면 저절로 다시 읽습니다.',
    },
    {
      id: 'reload', at: '#refresh', title: '새로고침을 누르세요', do: 'click', when: (d) => d.says('#atStatus', /신청 내역을 읽지 못했습니다/), done: () => false,
      say: '신청 내역을 읽지 못했습니다. 머리의 둥근 화살표를 누르면 다시 읽습니다.',
    },
    {
      id: 'listing', at: ['#atStatus', '#atListWrap'], title: '목록을 읽을 때까지 기다리세요', do: 'look', when: (d) => !find(d) && listing(d), done: () => false,
      say: 'HR에서 신청을 가져오고 있습니다. 기간이 길면 조금 더 걸립니다.',
    },
    {
      id: 'back', at: '#atBack8', title: '‘8W’를 누르세요', do: 'click', when: (d) => none(d) && !d.on('#atBack8, #atRangeBtn') && !d.shown('#atRangeBox'), done: () => false,
      say: `지금 보이는 것 가운데 ${lack}. 지난 8주의 것까지 다시 읽습니다.`,
    },
    {
      id: 'older', at: '#atRangeBtn', title: '달력 아이콘으로 기간을 정하세요', do: 'click', when: (d) => none(d) && !d.shown('#atRangeBox'), done: () => false,
      say: `이 기간에는 ${lack}. 신청 내역 제목 줄의 달력을 눌러 더 이른 날부터 조회해 보세요.`,
    },
    {
      id: 'range', at: '#atRangeBox', title: '시작일을 앞당겨 조회하세요', do: 'select', when: none, done: () => false,
      say: '찾는 날이 들어가게 시작일을 고른 뒤 ‘조회’를 누르세요.',
    },
  ];
};

/* ------------------------------------------------------------ 기념일 지원 — 연차와 함께 올릴 때와, 올린 연차에 붙일 때가 같이 쓴다 */

const party = [
  {
    id: 'reason', at: BOX.reason, title: '어떤 기념일인지 고르세요', do: 'select', eg: '결혼기념일',
    say: '‘신청사항’ 칸입니다. 생일·결혼기념일·어린이날처럼 지원되는 날만 나옵니다.', done: (d) => d.filled(BOX.reason),
  },
  {
    id: 'day', at: '#atFields [data-key="wfaDate"] input', title: '기념일 날짜를 고르세요', do: 'select', eg: '12월 30일',
    say: '쉬는 날이 아니라 기념일 당일입니다.', done: (d) => d.filled('#atFields [data-key="wfaDate"] input') && !wrong(d, 'wfaDate'),
  },
  {
    id: 'who', at: '#atFields [data-key="wfaName"] input', title: '대상자를 적으세요', do: 'type', eg: '홍길동',
    say: '기념일을 맞은 본인이나 가족의 이름입니다.', done: (d) => d.filled('#atFields [data-key="wfaName"] input'),
  },
  {
    id: 'relation', at: '#atFields [data-key="wfaRelation"] .at-chips', title: '가족의 기념일이면 관계를 고르세요', do: 'choose', best: '[data-choice="배우자"]', optional: true, when: asking,
    say: '‘본인’이 골라져 있습니다. 본인의 기념일이면 그대로 두세요.',
  },
  {
    id: 'stay', at: '#atFields .at-group:has([data-key="wfaStayFrom"])', title: '시설을 이용했으면 날짜를 넣으세요', do: 'select', optional: true, when: asking,
    say: '시작일과 종료일을 같이 적습니다. 신청은 이용한 날로부터 20일 안에 해야 합니다.',
    done: (d) => d.filled('#atFields [data-key="wfaStayTo"] input'),
  },
  {
    id: 'money', at: '#atFields .at-group:has([data-key="wfaAsk"])', title: '금액을 알면 적으세요', do: 'type', optional: true, when: asking,
    say: '신청금액은 이용일당 150,000원까지이고 결제금액보다 클 수 없습니다. 비워 두면 신청 화면에서 적습니다.',
    done: (d) => d.filled('#atFields [data-key="wfaAsk"] input'),
  },
];
const partyWait = {
  id: 'opening', at: '#atStatus', title: '신청 화면이 열릴 때까지 기다리세요', do: 'look', when: sending, done: () => false,
  say: '새 탭에 열리고 칸이 채워집니다. 다 채워질 때까지 그 탭을 닫지 마세요.',
};
const partyEnd = {
  id: 'finish', at: '#atStatus', title: '새로 열린 탭에서 상신하세요', do: 'look', when: opened,
  say: '증빙 파일을 붙이고 ‘저장 및 상신’을 눌러야 신청이 끝납니다. 채우지 못한 칸이 있으면 여기에 적혀 있으니 그 탭에서 적으세요.',
};
const partyFail = {
  id: 'fail', at: '#atStatus', title: '안 열린 까닭을 읽어 보세요', do: 'look', when: unopened,
  say: '적은 칸은 그대로 있습니다. e-Class에 로그인했는지 보고 다시 누르세요.',
};
const partySeen = { label: '지난 신청 보기', at: '#atWfa .at-wfa-head a', say: '‘신청 현황’이 새 탭에 열립니다. 올해 몇 번 썼는지는 ‘기념일 지원’ 옆에 보입니다.' };
const partyLimit = { q: '기념일 지원은 한 해에 몇 번 받을 수 있나요?', a: '다섯 번까지이고, 이용일 하루에 150,000원까지 실제 쓴 만큼 나옵니다. 올해 쓴 횟수는 ‘기념일 지원’ 옆에 보입니다.' };

/** @type {import('./index.js').Scene[]} */
export default [
  ...list,

  /* ---------------------------------------------------------- 올린 뒤 */
  {
    id: 'attend.sent', mode: 'attend', title: '올린 결과',
    about: '방금 누른 신청이 HR에 올라가는 과정과 결과를 보여 줍니다.',
    when: (d) => d.last('#atSubmit, #atSave') && !halfShut(d) && (sending(d) || sent(d) || alarmed(d)),
    can: [
      { label: '하나 더 신청하기', at: '#atKinds .at-kind-row', do: 'choose', say: '종류를 누르면 새 신청서가 나옵니다.', when: (d) => !sending(d) },
      { label: '올린 신청 모두 보기', go: 'attend.list', when: (d) => !sending(d) },
      { label: '예약과 함께 보기', go: 'mine.home', when: (d) => !sending(d) },
      { label: '기념일 신청 다시 열기', go: 'attend.wfaOnly', when: (d) => said(d, /했습니다.*기념일 지원 신청 화면을 열지 못했습니다/) },
    ],
    steps: [
      {
        id: 'wait', at: '#atStatus', title: '끝날 때까지 기다리세요', do: 'look', when: sending, done: () => false,
        say: '지금 하는 일이 여기에 적힙니다. 결과가 나오기 전에 패널을 닫지 마세요.',
      },
      {
        id: 'lost', at: '#atOpenHr', title: 'HR을 열어 직접 확인하세요', do: 'click', when: lost,
        say: 'HR은 받았다는데 신청 내역에서 확인되지 않았습니다. 두 번 올라갈 수 있으니 확인하기 전에 다시 누르지 마세요.',
      },
      {
        id: 'fail', at: '#atStatus', title: '안 된 까닭을 읽어 보세요', do: 'look', when: failed,
        say: '적은 내용은 그대로 남아 있습니다. 까닭에 맞게 고치고, 신청 내역에 올라간 것이 없는지도 보세요.',
      },
      {
        id: 'again', at: '#atSubmit:enabled', title: '고친 뒤 다시 누르세요', do: 'click', when: (d) => failed(d) && d.last('#atSubmit'), done: () => false,
        say: '고치지 않고 누르면 같은 까닭으로 또 안 될 수 있습니다.', care: '누르면 확인 창 없이 바로 결재가 올라갑니다.',
      },
      {
        id: 'resave', at: '#atSave:enabled', title: '고친 뒤 다시 임시저장하세요', do: 'click', when: (d) => failed(d) && d.last('#atSave'), done: () => false,
        say: '결재는 올라가지 않고 HR에 담아 두기만 합니다.',
      },
      {
        id: 'part', at: '#atStatus', title: '덜 된 것이 있는지 읽어 보세요', do: 'look', when: (d) => sent(d) && alarmed(d),
        say: '신청은 올라갔습니다. 여비계산서나 새로 여는 화면이 안 됐으면 뒤쪽에 까닭이 적혀 있습니다.',
      },
      {
        id: 'result', at: '#atStatus', title: '문서번호가 나왔는지 보세요', do: 'look', when: (d) => sent(d) && !saved(d) && !alarmed(d),
        say: '나왔으면 된 것입니다. 신청서는 다음 것을 적을 수 있게 비워졌습니다.',
      },
      {
        id: 'saved', at: '#atStatus', title: '담아 둔 문서번호를 확인하세요', do: 'look', when: (d) => saved(d) && !alarmed(d),
        say: 'HR에 담아 두기만 했고 결재는 아직 올라가지 않았습니다. 올릴 때는 신청 내역에서 그 줄을 펴고 ‘상신’을 누르세요.',
      },
      {
        id: 'tab', at: '#atStatus', title: '새로 열린 탭에서 마저 하세요', do: 'look', when: (d) => said(d, /신청 화면에 채웠습니다|일정 창을 열었습니다/),
        say: '기념일 지원은 증빙을 붙여 ‘저장 및 상신’을, 캘린더는 ‘저장’을 직접 눌러야 끝납니다.',
      },
      {
        id: 'party', at: sentRow, title: '이 연차에서 ‘기념일 지원’을 다시 여세요', do: 'click', when: (d) => sent(d) && d.says('#atStatus', /기념일 지원 신청 화면을 열지 못했습니다/),
        say: '연차는 올라갔으니 또 올리지 마세요. 이 줄을 펴고 ‘기념일 지원’을 누르면 신청 화면만 다시 열 수 있습니다.',
      },
      {
        // 지금 보는 기간 밖의 날짜면 목록에 없다 — 결과 글이 그렇게 말하므로 다른 줄을 짚지 않는다.
        id: 'list', at: sentRow, title: '신청 내역에서 확인하세요', do: 'click', optional: true,
        when: (d) => sent(d) && !d.says('#atStatus', /목록에는 보이지 않습니다|기념일 지원 신청 화면을 열지 못했습니다/),
        say: '줄을 누르면 펴지고, 그 신청에 할 수 있는 단추가 나옵니다.',
      },
    ],
    qa: [
      { q: '결재요청이 실패했다고 나와요', a: '적은 내용은 그대로 남아 있습니다. 신청서 아래에 적힌 까닭대로 고쳐 다시 누르세요. 그 전에 신청 내역에 이미 올라간 것이 없는지 보세요.' },
      { q: '올렸는데 목록에 안 보여요', a: '지금 보는 기간 밖의 날짜면 목록에 없습니다. 신청 내역 제목 줄의 달력 아이콘으로 기간을 정해 조회하거나, ‘내역’을 눌러 다른 종류까지 보세요.' },
      { q: '잘못 올렸어요. 되돌릴 수 있나요?', a: '신청 내역에서 그 줄을 펴세요. 승인 전이면 ‘회수’, 승인된 뒤면 ‘취소신청’이고, 날짜나 시간만 틀렸으면 ‘근태 변경’으로 고칩니다.' },
    ],
  },

  /* ---------------------------------------------------------- 말로 채우기 */
  {
    id: 'attend.chat', mode: 'attend', title: '말로 채우기',
    about: '한 문장으로 적으면 종류를 고르고 신청서 칸을 채워 줍니다. 올리지는 않습니다.',
    when: (d) => d.last('#attend .at-chat'),
    enter: [
      {
        // ‘내역’을 켜 둔 채 채우면 신청서는 숨은 채로 남는다.
        id: 'view', at: '#atKinds .at-kind-row', title: '먼저 종류를 하나 누르세요', do: 'choose', when: (d) => d.on('#atKinds [data-view="all"]'), done: () => false,
        say: '‘내역’을 보는 동안에는 채운 신청서가 보이지 않습니다. 다른 종류를 적으면 그 종류로 바뀝니다.',
      },
      { id: 'chat', at: '#atChatInput', title: '말로 적는 칸을 누르세요', say: '종류 단추 바로 아래에 있습니다.', do: 'click', done: (d) => d.shown('#atChatInput') },
    ],
    can: [
      { label: '연결 방법 복사하기', at: '#attend .at-chat .cli-guide-copy', say: '‘연결 지침 복사’를 눌러 이 PC의 Claude Code에 붙여 넣으면 연결까지 해 줍니다.' },
      { label: 'Claude 연결 살펴보기', go: 'settings.llm' },
      { label: '직접 골라 적기', at: '#atKinds .at-kind-row', do: 'choose', say: '종류를 누르면 신청서가 나옵니다. 칸을 하나씩 채우세요.' },
    ],
    steps: [
      {
        // 답이 온 뒤에는 칸과 답이 함께 든 상자를 짚는다 — 채운 뒤 이 칸으로 초점이 돌아와도 답을 읽는 단계(read)에 머물게.
        id: 'type', at: (d) => (heard(d) ? '#attend .at-chat' : '#atChatInput'), title: '한 문장으로 적으세요', do: 'type',
        eg: '내일 오후 2~4시 시청 외근, 목적은 과제 협의',
        say: '종류·날짜·시간·장소·목적을 함께 적습니다. 칸에 ‘claude 미연결’이 보이면 종류·날짜·시각만 읽습니다.',
        done: (d) => d.filled('#atChatInput') || reading(d) || heard(d),
      },
      {
        id: 'go', at: '#atChatGo', title: '‘채우기’를 누르세요', do: 'click', when: (d) => d.filled('#atChatInput'), done: () => false,
        say: '신청서 칸을 채우기만 하고 올리지 않습니다. Enter를 눌러도 됩니다.',
      },
      {
        id: 'wait', at: '#atChatLog li.at-say.ai:last-child', title: '읽는 동안 기다리세요', do: 'look', when: reading, done: () => false,
        say: '문장을 읽고 있습니다. 곧 아래 칸이 채워집니다.',
      },
      {
        id: 'read', at: '#attend .at-chat', title: '무엇을 채웠는지 읽어 보세요', do: 'look', when: heard,
        say: '읽지 못한 칸은 비어 있거나 처음 값 그대로입니다. 아래에서 고치거나, 여기에 이어서 적어도 됩니다.',
      },
      {
        id: 'kind', at: '#atKinds .at-kind-row', title: '종류를 못 읽었으면 직접 고르세요', do: 'choose', when: (d) => heard(d) && !d.shown('#atForm'), done: () => false,
        say: '읽은 내용은 남아 있습니다. 종류를 누르면 채워진 신청서가 나옵니다.',
      },
      { ...alarm, when: (d) => heard(d) && halfShut(d) },
      { ...rest, when: heard },
      { ...check('무엇이 올라가는지 한 줄로 적혀 있습니다. 날짜와 시각이 말한 대로인지 꼭 보세요.'), when: heard },
      ...sends(heard),
    ],
    qa: [
      { q: '말로 적을 때 어떻게 적어야 잘 알아듣나요?', a: '종류·날짜·시간·장소·목적을 한 문장에 적으세요. Claude가 연결되지 않았으면 종류·날짜·시각만 읽습니다. 나머지는 종류를 고른 뒤 ‘목적: …’처럼 하나씩 따로 적거나 칸에 직접 적으세요.' },
      { q: '말로 채우면 바로 올라가나요?', a: '아니요, 신청서 칸만 채워집니다. ‘올릴 내용’을 읽어 보고 ‘결재요청’을 눌러야 올라갑니다.' },
    ],
  },

  /* ---------------------------------------------------------- 올린 연차에 기념일 지원만 */
  {
    id: 'attend.wfaOnly', mode: 'attend', title: '올린 연차에 기념일 지원',
    about: '이미 올린 연차에 가족 기념일 지원만 붙입니다. 연차는 다시 올라가지 않습니다.',
    when: (d) => d.shown('#atWfaOpen') && !d.shown('#atSubmit'),
    enter: [
      stop,
      {
        id: 'kind', at: '#atKinds [data-kind="leave"]', title: '‘휴가’를 누르세요', do: 'click',
        say: '아래 신청 내역에 올린 연차가 나옵니다.', done: (d) => d.on('#atKinds [data-kind="leave"], #atKinds [data-view="all"]'),
      },
      ...hunt(leaveRow, '올린 연차가 없습니다'),
      {
        id: 'row', at: leaveRow, title: '기념일에 쓴 연차를 누르세요', do: 'click',
        say: '아래 신청 내역에 있습니다. 결재 중이거나 승인된 연차에만 붙일 수 있습니다.', done: (d) => d.shown('#atList > li.open [data-act="wfa"]'),
      },
      {
        id: 'wfa', at: '#atList > li.open [data-act="wfa"]', title: '‘기념일 지원’을 누르세요', do: 'click',
        say: '그 연차의 날짜로 신청서가 열립니다.', done: (d) => d.shown('#atWfaOpen') && !d.shown('#atSubmit'),
      },
    ],
    can: [
      { label: '그만두기', at: '#atEditCancel', say: '‘기념일 지원 그만두기’를 누르면 빈 신청서로 돌아갑니다. 올린 연차는 그대로입니다.' },
      partySeen,
    ],
    steps: [
      ...party,
      { ...rest, say: '파란 테두리는 비어 있는 칸, 붉은색은 맞지 않는 칸입니다. 모두 맞아야 ‘신청 화면 열기’가 켜집니다.' },
      partyFail,
      {
        id: 'show', at: '#atWfaOpen:enabled', title: '‘신청 화면 열기’를 누르세요', do: 'click', when: (d) => !opened(d), done: () => false,
        say: '기념일 신청 화면이 새 탭에 열리고 칸이 채워집니다. 상신은 그 화면에서 직접 합니다.',
      },
      partyWait,
      partyEnd,
    ],
    qa: [partyLimit],
  },

  /* ---------------------------------------------------------- 신청서에서 차량 잡기 — 고치는 중에도 되므로 고치기보다 앞에 둔다 */
  {
    id: 'attend.cars', mode: 'attend', title: '신청서에서 차량 잡기',
    about: '신청서의 날짜와 시간에 빈 회사 차량을 보고 바로 신청합니다.',
    when: (d) => d.shown('#atCars') && d.last('[data-key="car"], [data-key="workplace"], [data-key="carPlace"], #atCars'),
    enter: [
      { ...stop, when: (d) => editing(d) && !d.nodes('#atFields [data-opt="car"]').length },
      {
        id: 'kind', at: '#atKinds .at-kind-row', among: '[data-kind="trip"], [data-kind="out"]', title: '‘출장’이나 ‘외근’을 누르세요', do: 'choose',
        say: '차량은 이 두 신청서에서 함께 잡을 수 있습니다.', done: (d) => d.on('#atKinds [data-kind="trip"], #atKinds [data-kind="out"]'),
      },
      unfold,
      { id: 'car', at: '#atFields [data-opt="car"]', title: '자동차 아이콘을 켜세요', do: 'click', say: '신청서의 날짜와 시간에 빈 차량이 아래에 나옵니다.', done: (d) => d.shown('#atCars') },
    ],
    can: [
      { label: '차량 다시 조회하기', at: '#atCars [data-car-act="again"]', say: '그 사이 바뀐 현황을 다시 읽습니다.' },
      { label: '차량 조회 끄기', at: '#atFields [data-opt="car"]', say: '자동차 아이콘을 다시 누르면 차량 목록이 없어집니다. 신청서는 그대로입니다.' },
      { label: '차량 탭에서 찾기', go: 'car.home' },
    ],
    steps: [
      {
        id: 'workplace', at: BOX.workplace, title: '근무지를 적으세요', do: 'type', eg: '부산',
        say: '서울 또는 부산입니다. 그 근무지의 차량만 고를 수 있고, 다음부터는 저절로 채워집니다.',
        done: (d) => d.filled(BOX.workplace) && !carNote(d, /^근무지\(/),
      },
      {
        id: 'place', at: [BOX.carPlace, BOX.place], title: '가는 곳을 적으세요', do: 'type', eg: '시청 본관',
        say: '차량을 신청할 때 꼭 필요합니다. 출장이면 출장지가 그대로 행선지가 됩니다.', done: (d) => d.filled([BOX.carPlace, BOX.place]),
      },
      {
        id: 'hours', at: [BOX.span, BOX.date], title: '몇 시간인지부터 고르세요', do: 'choose', best: '[data-span="2"]', when: (d) => !!carNote(d, /^날짜와 시간을 넣으면/), done: () => false,
        say: '날짜와 시간이 있어야 빈 차량을 찾습니다. 채우면 저절로 조회합니다.',
      },
      {
        id: 'mine', at: '#atCars .at-car.mine', title: '이미 잡아 둔 차량을 확인하세요', do: 'look', when: (d) => !gotCar(d),
        say: '이 시간에 ‘내 신청’으로 잡힌 차량입니다. 또 누르면 한 대가 더 잡히니, 이제 근태 신청을 마저 하세요.',
      },
      {
        id: 'pick', at: '#atCars .at-car.free:enabled', title: '빈 차량을 누르세요', do: 'click', when: (d) => gotCar(d) || !(myCar(d) || refusedCar(d) || unsureCar(d)),
        say: '신청서의 날짜와 시간으로 잡힙니다. 한 시간 단위라 조금 넓게 잡힐 수 있습니다.',
        care: '한 번 누르면 다시 묻지 않고 실제로 신청됩니다.', done: gotCar,
      },
      {
        id: 'booking', at: (d) => d.nodes('#atCars .at-car.free').find((n) => /신청하는 중/.test(n.textContent)) || null, title: '차량이 신청될 때까지 기다리세요', do: 'look', done: () => false,
        say: '잡혔는지까지 확인해서 이 상자에 적어 줍니다. 그동안 다시 누르지 마세요.',
      },
      {
        id: 'refused', at: refusedCar, title: '안 된 까닭을 읽어 보세요', do: 'look',
        say: '차량 신청은 나가지 않았습니다. 까닭을 보고 다시 고르면 됩니다.',
      },
      {
        id: 'another', at: '#atCars .at-car.free:enabled', title: '빈 차량을 다시 누르세요', do: 'click', when: (d) => !!refusedCar(d) && !myCar(d), done: () => false,
        say: '아직 비어 있는 차량입니다. 차량 없이 근태만 먼저 올려도 됩니다.', care: '한 번 누르면 다시 묻지 않고 실제로 신청됩니다.',
      },
      {
        id: 'unsure', at: unsureCar, title: '차량이 잡혔는지부터 확인하세요', do: 'look',
        say: '신청은 보냈는데 잡혔는지 모르는 상태이고, 뒤에 까닭이 적혀 있습니다. 바로 또 누르면 두 번 잡힐 수 있습니다.',
      },
      {
        id: 'recheck', at: '#atCars [data-car-act="again"]:enabled', title: '둥근 화살표로 다시 조회하세요', do: 'click', when: (d) => !!unsureCar(d), done: () => false,
        say: '차량 옆에 ‘내 신청’이 보이면 잡힌 것입니다. 없으면 빈 차량을 다시 고르세요.',
      },
      {
        id: 'got', at: '#atCars .at-cars-note.ok', title: '잡힌 차량을 확인하세요', do: 'look',
        say: '차량은 이미 신청됐습니다. 취소는 ‘차량’이나 ‘현황’ 탭에서 하고, 이제 근태 신청을 마저 하세요.',
      },
      {
        id: 'wait', at: (d) => carNote(d, /읽는 중/), title: '현황을 읽는 동안 기다리세요', do: 'look', when: (d) => !gotCar(d), done: () => false,
        say: '이 시간에 비어 있는 차량을 찾고 있습니다.',
      },
      {
        id: 'retry', at: '#atCars [data-car-act="again"]', title: '못 읽었으면 다시 조회하세요', do: 'click', when: (d) => !gotCar(d) && !myCar(d) && !!carNote(d, /읽지 못했습니다|확신할 수 없어/), done: () => false,
        say: '둥근 화살표를 누르세요. 그래도 안 되면 e-Class에 로그인했는지 확인하세요.',
      },
      {
        id: 'none', at: (d) => carNote(d, /빈 차량이 없습니다/), title: '빈 차량이 없으면 시간을 바꾸세요', do: 'look', when: (d) => !gotCar(d) && !myCar(d),
        say: '날짜나 시간을 바꾸면 저절로 다시 찾습니다. 차량 없이 올려도 됩니다.',
      },
      {
        id: 'long', at: (d) => carNote(d, /일까지만 봅니다/), title: '14일이 넘으면 ‘차량’ 탭에서 찾으세요', do: 'look',
        say: '여기서는 14일까지만 조회합니다. 근태부터 올리고 차량은 따로 신청해도 됩니다.',
      },
      rest,
      check(),
      ...sends(),
    ],
    qa: [
      { q: '출장을 신청하면서 차량도 잡을 수 있나요?', a: '자동차 아이콘을 켜면 그 날짜와 시간에 빈 회사 차량이 아래에 나옵니다. 근무지와 출장지(외근은 행선지)를 적고 차량을 누르면 바로 신청됩니다.' },
      { q: '출장이 14일을 넘으면 차량은 어떻게 잡나요?', a: '여기서는 14일까지만 찾습니다. 더 긴 기간은 ‘차량’ 탭에서 날짜를 정해 신청하세요.' },
      { q: '차량만 잡고 근태는 나중에 올려도 되나요?', a: '됩니다. 차량은 누르는 순간 따로 신청되므로, 근태를 올리지 않아도 예약은 남습니다. 쓰지 않게 되면 직접 취소하세요.' },
    ],
  },

  /* ---------------------------------------------------------- 불러온 것 고치기 */
  {
    id: 'attend.edit', mode: 'attend', title: '올린 신청 고치기',
    about: '임시저장했거나 이미 올린 신청을 불러와 고칩니다.',
    when: (d) => d.shown('#atSubmit') && (editing(d) || refilled(d)),
    key: (d) => (/· (\S+)/.exec(d.text('#atFormTitle')) || [])[1] || '',   // 문서번호
    enter: [
      {
        id: 'busy', at: '#atStatus', title: '불러올 때까지 기다리세요', do: 'look', when: sending, done: () => false,
        say: '지금 하는 일이 여기에 적힙니다. 끝나면 그 내용이 위 신청서에 들어옵니다.',
      },
      {
        id: 'all', at: '#atKinds [data-view="all"]', title: '‘내역’을 누르세요', do: 'click',
        say: '임시저장하거나 올린 신청이 종류를 가리지 않고 나옵니다.', done: (d) => d.on('#atKinds [data-view="all"]') || !!fixRow(d),
      },
      ...hunt(fixRow, '고칠 수 있는 신청이 없습니다'),
      {
        id: 'row', at: fixRow, title: '고칠 신청의 줄을 누르세요', do: 'click',
        say: '임시저장·결재 중·승인된 것만 고칠 수 있습니다. 다른 종류면 맨 위의 ‘내역’을 누르세요. 반려되거나 회수한 것은 새로 신청합니다.',
        done: (d) => d.shown('#atList > li.open [data-act="edit"], #atList > li.open [data-act="change"]'),
      },
      {
        id: 'again', at: '#atList > li.open button.armed[data-act="change"]', title: '한 번 더 누르면 회수합니다', do: 'click', done: () => false,
        say: '회수가 끝나면 같은 내용이 위 신청서에 들어옵니다. 고쳐서 다시 올리세요.', care: '지금 누르면 올려 둔 결재요청이 거둬집니다.',
      },
      {
        id: 'press', at: '#atList > li.open [data-act="edit"], #atList > li.open [data-act="change"]', title: '‘수정’이나 ‘근태 변경’을 누르세요', do: 'click',
        say: '임시저장한 것은 ‘수정’, 올린 것은 ‘근태 변경’입니다. 승인 전이면 4초 안에 한 번 더 눌러야 회수하고 불러옵니다. 신청서에 적던 것은 그 내용으로 바뀝니다.',
        done: (d) => d.shown('#atSubmit') && (editing(d) || refilled(d)),
      },
    ],
    can: [
      { label: '고치기 그만두기', at: '#atEditCancel', say: '고치던 것만 버립니다. 올려 둔 신청은 그대로입니다.' },
      { label: '다시 임시저장하기', at: '#atSave', say: '결재는 올리지 않고 고친 대로 담아 둡니다. 승인된 근태를 고칠 때는 이 단추가 없습니다.' },
      { label: '말로 고치기', go: 'attend.chat' },
    ],
    steps: [
      {
        id: 'fields', at: '#atFields', title: '바꿀 칸만 고치세요', do: 'look', done: (d) => d.last('#atFields'),
        say: '적었던 내용이 그대로 들어 있습니다. 날짜와 시간은 눌러서 고르고, 글은 고쳐 적으세요.',
      },
      spare,
      alarm,
      rest,
      check('고친 대로 적혀 있는지 보세요. 여기 적힌 그대로 올라갑니다.'),
      {
        id: 'note', at: '#atEditNote', title: '지금 근태가 어떻게 되는지 보세요', do: 'look', when: (d) => d.says('#atEditNote', /근태수정신청/),
        say: '승인된 근태를 고치는 것이라 새 결재가 올라갑니다. 승인될 때까지는 지금 근태가 그대로입니다.',
      },
      ...sends(undefined, { say: '결과와 문서번호가 바로 아래에 적힙니다.' }),
    ],
    qa: [
      { q: '올린 신청을 고치려면 어떻게 하나요?', a: '신청 내역에서 그 줄을 펴고, 임시저장한 것이면 ‘수정’, 올린 것이면 ‘근태 변경’을 누르세요. 적었던 내용이 신청서에 들어오니 바꿀 칸만 고쳐 다시 올립니다.' },
      { q: '종류를 잘못 골라 올렸어요', a: '올린 신청의 종류는 바꿀 수 없습니다. 신청 내역에서 그 신청을 지우거나 취소한 뒤 맞는 종류로 새로 올리세요.' },
      { q: '‘근태 변경’과 ‘취소신청’은 무엇이 다른가요?', a: '‘근태 변경’은 날짜나 시간을 고쳐 다시 결재를 받는 것이고, ‘취소신청’은 그 근태를 없애는 결재를 올리는 것입니다.' },
    ],
  },

  /* ---------------------------------------------------------- 종류별 신청서 */
  {
    id: 'attend.leaveWfa', mode: 'attend', title: '연차와 기념일 지원',
    about: '연차를 올리면서 가족 기념일 지원 신청 화면까지 채워 엽니다.',
    when: (d) => form(d, 'leave') && d.on('#atFields [data-key="wfa"] input'),
    enter: [
      ...LEAVE,
      pick('sub', '#atFields [data-key="sub"] [data-choice="LY"]', '‘연차’를 누르세요', '기념일 지원은 연차에만 붙일 수 있습니다.'),
      { id: 'wfa', at: BOX.wfa, title: '‘기념일 지원’을 켜세요', do: 'click', say: '기념일 내용을 적는 칸이 아래에 나옵니다.', done: (d) => d.on('#atFields [data-key="wfa"] input') },
    ],
    can: [
      { label: '신청 화면만 열기', at: '#atWfaOpen', say: '연차를 이미 올렸을 때 씁니다. 기념일 칸을 다 채워야 눌리고, 연차는 올라가지 않은 채 기념일 신청 화면만 열립니다.' },
      { label: '올린 연차에 붙이기', go: 'attend.wfaOnly' },
      partySeen,
      { label: '기념일 지원 빼기', at: BOX.wfa, say: '체크를 끄면 보통의 연차 신청으로 돌아갑니다.' },
    ],
    steps: [
      {
        id: 'from', at: BOX.date, title: '연차 쓰는 날을 고르세요', do: 'select', eg: '12월 30일',
        say: '오늘로 채워져 있습니다. 쉬는 날로 꼭 바꾸세요. 이틀 이상이거나 반차면 바로 아래에서 고릅니다.', done: (d) => moved(d) || d.filled(BOX.reason),
      },
      ...party,
      partyFail,
      {
        id: 'reopen', at: '#atWfaOpen:enabled', title: '‘신청 화면만 열기’를 다시 누르세요', do: 'click', when: unopened, done: () => false,
        say: '연차를 이미 올렸으면 ‘결재요청’은 누르지 마세요. 같은 연차가 한 번 더 올라갑니다.',
      },
      { ...alarm, when: (d) => asking(d) && !unopened(d) && halfShut(d) },
      rest,
      { ...check('쉬는 날과 기념일이 맞는지 보세요. 연차가 올라간 뒤 기념일 신청 화면이 열립니다.'), when: (d) => asking(d) && !unopened(d) },
      { ...send('연차는 바로 결재가 올라갑니다. 기념일 지원은 새로 열리는 화면에서 ‘저장 및 상신’을 직접 눌러야 신청됩니다.'), when: (d) => asking(d) && !unopened(d) },
      partyWait,
      { ...partyEnd, say: '증빙을 붙이고 ‘저장 및 상신’을 눌러야 끝납니다. 채우지 못한 칸은 여기에 적혀 있습니다. 연차는 이미 올렸으니 ‘결재요청’은 누르지 마세요.' },
    ],
    qa: [
      { q: '기념일 지원은 어디서 신청하나요?', a: '‘휴가’의 ‘연차’에서 ‘기념일 지원’을 켜면 결재요청 뒤에 신청 화면이 채워져 열립니다. 연차를 이미 올렸으면 신청 내역에서 그 줄을 펴고 ‘기념일 지원’을 누르세요.' },
      partyLimit,
      { q: '기념일 지원에는 어떤 서류가 필요한가요?', a: '결제증빙과 가족관계증명서(또는 주민등록등본)입니다. 결재요청 뒤에 열리는 신청 화면에서 붙이고, 이용한 날로부터 20일 안에 신청해야 합니다.' },
    ],
  },

  {
    id: 'attend.trip', mode: 'attend', title: '출장 신청',
    about: '출장을 올립니다. 여비계산서와 차량, KTX 조회까지 이 신청서에서 이어집니다.',
    when: (d) => form(d, 'trip'),
    enter: way('trip', '‘출장’을 누르세요', '국내 출장 신청서가 나옵니다.'),
    can: [
      talk,
      { label: '회사 차량도 잡기', go: 'attend.cars' },
      { label: 'KTX 시간 보기', at: '#atFields [data-opt="ktx"]', say: '기차 아이콘을 누르면 차량 탭에서 이 날짜의 열차를 조회합니다. 적던 신청서는 남아 있습니다.' },
      { label: '항공권 보기', at: '#atFields [data-opt="flight"]', say: '비행기 아이콘을 누르면 차량 탭에서 이 날짜의 항공권을 조회합니다. 적던 신청서는 남아 있습니다.' },
      save,
    ],
    steps: [
      {
        id: 'from', at: '#atFields .at-group:has([data-key="dateFrom"])', title: '떠나는 날과 시각을 고르세요', do: 'select', eg: '12월 28일',
        say: '오늘 07:00으로 채워져 있습니다. 시각은 정시로만 고릅니다.',
        done: (d) => (moved(d) || d.value(BOX.start) !== '07:00' || d.filled(BOX.place) || told(d) || !d.on('#atFields [data-days="1"]')) && !wrong(d, 'dateFrom') && !wrong(d, 'start'),
      },
      {
        id: 'days', at: BOX.days, title: '며칠간인지 고르세요', do: 'choose', best: '[data-days="2"]', optional: true, when: (d) => !told(d),
        say: '1D는 당일, 2D는 1박 2일입니다. 더 길면 도착일에서 고르고, 도착 시각이 20:00이 아니면 그것도 바꾸세요.',
        done: (d) => !d.on('#atFields [data-days="1"]') || d.last('[data-key="days"], [data-key="dateTo"], [data-key="end"]'),
      },
      {
        id: 'place', at: BOX.place, title: '출장지를 적으세요', do: 'type', eg: '대전',
        say: '도시나 지역 이름입니다. 여비계산서의 기차 운임도 이 이름으로 찾습니다.', done: (d) => d.filled(BOX.place),
      },
      {
        id: 'venue', at: BOX.venue, title: '찾아갈 곳이 있으면 적으세요', do: 'type', eg: '시험센터 본관', optional: true,
        say: '‘장소’에는 방문할 기관이나 건물을 적습니다. 비워 두어도 됩니다.', done: (d) => d.filled(BOX.venue) || told(d),
      },
      {
        id: 'purpose', at: BOX.purpose, title: '출장 목적을 적으세요', do: 'type', eg: '착수회의 참석',
        say: '결재 문서에 그대로 올라가는 글입니다.', done: told,
      },
      {
        id: 'settle', at: '#atFields [data-opt="settle"]', title: '여비가 들면 계산서 아이콘을 켜세요', do: 'click', optional: true,
        say: '근무지와 교통편을 이어서 묻고, 결재요청 뒤 여비계산서까지 만들어 줍니다.', done: (d) => d.on('#atFields [data-opt="settle"]'),
      },
      {
        id: 'workplace', at: BOX.workplace, title: '근무지를 적으세요', do: 'type', eg: '부산',
        say: '떠나는 곳입니다. 여비계산서와 차량에 쓰이고, 한 번 적으면 다음부터 저절로 채워집니다.', done: (d) => d.filled(BOX.workplace),
      },
      {
        id: 'legs', at: '#atFields [data-key="go"] .at-chips', title: '가는 교통편을 고르세요', do: 'choose', best: '[data-choice="train"]', optional: true,
        say: '오는 편도 따라 바뀌고, 다르면 ‘오는 편’에서 따로 고릅니다. 기차를 한 번 더 누르면 특실입니다.',
      },
      {
        id: 'fare', at: (d) => slot(d, '#atFields input.at-fare'), title: '버스로 가면 요금을 적으세요', do: 'type', eg: '23,000',
        say: '요금표에 있는 구간이면 저절로 채워집니다. 실제와 다르면 고쳐 적으세요.', done: (d) => !d.shown('#atFields .at-icons.need'),
      },
      {
        id: 'extra', at: '#atFields .at-group:has([data-opt="ktx"])', title: '필요하면 차량·차표도 찾아보세요', do: 'choose', optional: true,
        among: '[data-opt="car"], [data-opt="ktx"], [data-opt="flight"], [data-opt="gcal"]',
        say: '이 날짜로 조회합니다. 기차·비행기는 ‘차량’ 탭으로 넘어가고, 적던 신청서는 ‘근태’ 탭에 남아 있습니다. 끝의 G는 올린 뒤 구글 캘린더 창을 엽니다.', done: (d) => d.on('#atFields [data-opt="car"], #atFields [data-opt="gcal"]'),
      },
      spare,
      rest,
      check('날짜와 출장지, 함께 만들 여비계산서까지 적혀 있습니다. 여기 적힌 그대로 올라갑니다.'),
      send('누르면 확인 창 없이 바로 결재가 올라갑니다. 계산서 아이콘을 켰으면 여비계산서도 실제로 만들어집니다.'),
    ],
    qa: [
      { q: '여비계산서는 언제 만들어지나요?', a: '계산서 아이콘을 켜고 ‘결재요청’을 누르면 함께 만들어집니다. ‘임시저장’할 때는 만들지 않습니다. 켜지 않고 올렸으면 신청 내역에서 그 줄을 펴고 계산서 아이콘으로 e-Class를 열어 직접 만드세요.' },
      { q: '영수증은 신청할 때 넣나요?', a: '아니요, 다녀온 뒤에 넣습니다. 신청 내역에서 그 출장을 펴면 증빙 넣는 곳이 있고, 넣으면 읽어서 정산까지 이어집니다.' },
      { q: '‘결재요청’이 눌리지 않아요', a: '비어 있는 필수 칸은 파란 테두리, 맞지 않는 칸은 붉은색입니다. 모두 채우면 ‘올릴 내용’이 나오면서 단추가 켜집니다.' },
    ],
  },

  {
    id: 'attend.out', mode: 'attend', title: '외근·교육·소통 신청',
    about: '하루 안에 끝나는 외근과 교육, 부서소통회를 올립니다.',
    when: (d) => form(d, 'out'),
    enter: way('out', '‘외근’을 누르세요', '외근·교육·부서소통회를 올리는 신청서가 나옵니다.'),
    can: [talk, { label: '회사 차량도 잡기', go: 'attend.cars' }, gcal, save, wipe],
    steps: [
      {
        id: 'sub', at: BOX.sub, title: '외근·교육·소통 가운데 고르세요', do: 'choose', best: '[data-choice="OD"]', optional: true, when: (d) => !told(d),
        say: '‘소통’은 부서소통회입니다. 13:00부터 1시간과 목적이 저절로 채워집니다.',
      },
      {
        // 소통은 시각과 목적이 저절로 채워지므로 날짜만은 바꿨는지로 본다.
        id: 'date', at: BOX.date, title: '날짜를 고르세요', do: 'select', eg: '12월 28일',
        say: '오늘로 채워져 있습니다. 다른 날이면 눌러서 바꾸세요.',
        done: (d) => moved(d) || (!d.on('#atFields [data-key="sub"] [data-choice="MEET"]') && (timed(d) || spanned(d) || told(d))),
      },
      {
        id: 'start', at: BOX.start, title: '시작 시각을 고르세요', do: 'select', eg: '14:00',
        say: '09:00으로 채워져 있습니다. 30분 간격이고, 교육은 정시만 됩니다.', done: (d) => (timed(d) || spanned(d)) && !wrong(d, 'start'),
      },
      {
        id: 'span', at: BOX.span, title: '몇 시간인지 고르세요', do: 'choose', best: '[data-span="2"]',
        say: '2H는 두 시간입니다. 반 시간이 더 있으면 ‘+30분’도 켜세요(교육은 한 시간 단위). 끝나는 시각은 아래에 적힙니다.', done: spanned,
      },
      {
        id: 'purpose', at: BOX.purpose, title: '목적을 적으세요', do: 'type', eg: '과제 협의 (시청 본관)',
        say: '장소 칸이 따로 없으니 괄호 안에 장소도 함께 적으세요.', done: told,
      },
      {
        id: 'extra', at: '#atFields .at-group:has([data-opt="car"])', title: '차량이 필요하면 자동차를 켜세요', do: 'choose', best: '[data-opt="car"]', optional: true,
        say: '이 시간에 빈 차량이 아래에 나옵니다. 옆의 G 아이콘은 올린 뒤 구글 캘린더 일정 창을 열어 줍니다.', done: (d) => d.on('#atFields [data-opt="car"], #atFields [data-opt="gcal"]'),
      },
      spare,
      rest,
      check(),
      send(),
    ],
    qa: [
      { q: '부서소통회는 어디서 올리나요?', a: '‘외근’을 누르고 종류에서 ‘소통’을 고르세요. 13:00부터 1시간과 목적이 채워지니 날짜만 맞추면 됩니다.' },
      { q: '이틀 넘게 나가 있으면 무엇으로 올리나요?', a: '외근은 하루 안에서만 됩니다. 며칠에 걸치면 ‘출장’으로 올리세요.' },
      { q: '종류를 잘못 골랐는데 다시 적어야 하나요?', a: '아니요, 맨 위에서 다른 종류를 누르면 고른 날짜와 적어 둔 목적이 따라갑니다. 나머지 칸만 새로 채우세요.' },
    ],
  },

  {
    id: 'attend.flexWeek', mode: 'attend', title: '유연근무 · 요일마다',
    about: '월~금 요일마다 출근시간을 정합니다. 결재되면 다음 주 월요일부터 바뀝니다.',
    when: (d) => flex(d, 'week'),
    enter: [...FLEX, pick('mode', '#atFields [data-key="flexMode"] [data-choice="week"]', '‘주간’을 누르세요', '월~금 요일마다 출근시간을 정하는 칸이 나옵니다.')],
    can: [
      { label: '하루만 바꾸기', go: 'attend.flexDay' },
      { label: '월~금 똑같이 바꾸기', go: 'attend.flexAll' },
      save,
    ],
    steps: [
      {
        id: 'days', at: (d) => slot(d, '#atFields [data-key="flexMon"] select, #atFields [data-key="flexTue"] select, #atFields [data-key="flexWed"] select, #atFields [data-key="flexThu"] select, #atFields [data-key="flexFri"] select'),
        title: '바꿀 요일의 시간을 고르세요', do: 'select', eg: '08:00 ~ 17:00', optional: true,
        done: (d) => d.last('[data-key="flexMon"], [data-key="flexTue"], [data-key="flexWed"], [data-key="flexThu"], [data-key="flexFri"]'),
        say: '지금 근무시간이 저절로 채워지니 바꿀 요일만 고치세요. 화·수·목은 07:00과 11:00을 고를 수 없습니다.',
      },
      rest,
      check('요일마다의 출근시간이 맞는지 보세요. 더 바꿀 요일이 있으면 마저 고치면 됩니다.'),
      send(),
    ],
    qa: [
      { q: '매주 월요일만 일찍 출근하고 싶어요', a: '‘유연’에서 ‘주간’을 고르고 월요일 칸만 바꾸세요. 나머지 요일은 지금 시간이 채워져 있습니다. 결재되면 다음 주 월요일부터 바뀝니다.' },
      { q: '유연근무는 언제부터 바뀌나요?', a: '요일마다·월~금 모두 바꾸는 것은 결재된 다음 주 월요일부터입니다. 어느 하루만 바꾸려면 ‘당일’을 고르고 날짜를 정하세요.' },
    ],
  },

  {
    id: 'attend.flexAll', mode: 'attend', title: '유연근무 · 월~금 똑같이',
    about: '월~금 모두 같은 출근시간으로 바꿉니다. 결재되면 다음 주 월요일부터 바뀝니다.',
    when: (d) => flex(d, 'all'),
    enter: [...FLEX, pick('mode', '#atFields [data-key="flexMode"] [data-choice="all"]', '‘전체’를 누르세요', '출근시간 하나를 월~금에 똑같이 넣습니다.')],
    can: [
      { label: '하루만 바꾸기', go: 'attend.flexDay' },
      { label: '요일마다 다르게 하기', go: 'attend.flexWeek' },
      save,
    ],
    steps: [
      {
        id: 'time', at: '#atFields .at-flexq', title: '출근시간을 고르세요', do: 'select', eg: '09:00 ~ 18:00',
        say: '옆의 ‘통상근무’를 눌러도 됩니다. 07:00과 11:00은 월·금에만 있어 ‘주간’에서 고릅니다.', done: (d) => d.filled('#at_flexStart') && !wrong(d, 'flexStart'),
      },
      rest,
      check('월~금에 들어갈 시간이 맞는지 보세요. 여기 적힌 그대로 올라갑니다.'),
      send(),
    ],
  },

  {
    id: 'attend.flexDay', mode: 'attend', title: '유연근무 · 하루만',
    about: '그날 하루의 출근시간을 바꿉니다. 퇴근시간은 저절로 맞춰집니다.',
    when: (d) => form(d, 'flex'),
    enter: [...FLEX, pick('mode', '#atFields [data-key="flexMode"] [data-choice="day"]', '‘당일’을 누르세요', '날짜와 출근시간, 사유를 적는 칸이 나옵니다.')],
    can: [
      { label: '요일마다 다르게 하기', go: 'attend.flexWeek' },
      { label: '월~금 똑같이 바꾸기', go: 'attend.flexAll' },
      { label: '지각·조퇴 기록 고치기', go: 'attend.commuteFix' },
      talk,
      save,
    ],
    steps: [
      {
        id: 'mode', at: BOX.mode, title: '기간을 고르세요', do: 'choose', best: '[data-choice="day"]', optional: true, when: (d) => !told(d),
        say: '하루만이면 ‘당일’, 요일마다 다르면 ‘주간’, 월~금이 모두 같으면 ‘전체’입니다.',
      },
      {
        id: 'date', at: BOX.date, title: '날짜를 고르세요', do: 'select', eg: '12월 28일',
        say: '오늘로 채워져 있습니다. 다른 날이면 바꾸세요. 주말은 신청할 수 없습니다.', done: (d) => (moved(d) || d.filled('#at_flexStart') || told(d)) && !wrong(d, 'dateFrom'),
      },
      {
        id: 'time', at: '#atFields .at-flexq', title: '출근시간을 고르세요', do: 'select', eg: '08:00 ~ 17:00',
        say: '옆의 ‘통상근무’나 자주 쓰는 시간을 눌러도 됩니다. 07:00과 11:00은 월·금에만 됩니다.', done: (d) => d.filled('#at_flexStart') && !wrong(d, 'flexStart'),
      },
      {
        id: 'purpose', at: BOX.purpose, title: '사유를 적으세요', do: 'type', eg: '병원 방문',
        say: '왜 출근시간을 바꾸는지 짧게 적습니다.', done: told,
      },
      rest,
      check('날짜와 바뀐 시간이 맞는지 보세요. 여기 적힌 그대로 올라갑니다.'),
      send(),
    ],
    qa: [
      { q: '유연근무는 어떻게 신청하나요?', a: '맨 위에서 ‘유연’을 누르고 기간부터 고르세요. 하루만이면 ‘당일’, 요일마다 다르면 ‘주간’, 월~금이 모두 같으면 ‘전체’입니다. 출근시간을 고르면 퇴근시간은 저절로 맞춰집니다.' },
      { q: '지각으로 찍힌 날은 어떻게 고치나요?', a: '‘유연’을 누르면 신청서 아래에 출퇴근 위반 목록이 나옵니다. 그날의 ‘변경’을 누르고 시각과 사유를 적은 뒤 ‘결재요청’을 두 번 누르세요.' },
      { q: '07:00 출근은 왜 고를 수 없나요?', a: '07:00과 11:00 출근은 월요일과 금요일에만 됩니다. 화·수·목에는 08:00~10:00 가운데 고르세요.' },
    ],
  },

  {
    id: 'attend.leaveout', mode: 'attend', title: '외출 신청',
    about: '근무 중에 몇 시간 나갔다 올 때 올립니다.',
    when: (d) => form(d, 'leaveout'),
    enter: way('leaveout', '‘외출’을 누르세요', '근무 중에 잠시 나갔다 오는 신청서가 나옵니다.'),
    can: [talk, gcal, save, wipe],
    steps: [
      {
        id: 'date', at: BOX.date, title: '날짜를 고르세요', do: 'select', eg: '12월 28일',
        say: '오늘로 채워져 있습니다. 다른 날이면 눌러서 바꾸세요.', done: (d) => moved(d) || timed(d) || spanned(d) || told(d),
      },
      {
        id: 'start', at: BOX.start, title: '나가는 시각을 고르세요', do: 'select', eg: '15:00',
        say: '09:00으로 채워져 있습니다. 30분 간격으로 고릅니다.', done: (d) => timed(d) || spanned(d),
      },
      {
        id: 'span', at: BOX.span, title: '몇 시간인지 고르세요', do: 'choose', best: '[data-span="1"]',
        say: '1H는 한 시간입니다. 반 시간이 더 있으면 ‘+30분’도 켜세요. 돌아오는 시각은 아래에 적힙니다.', done: spanned,
      },
      {
        id: 'purpose', at: BOX.purpose, title: '사유를 적으세요', do: 'type', eg: '병원 방문',
        say: '무슨 일로 나가는지 짧게 적습니다.', done: told,
      },
      rest,
      check(),
      send(),
    ],
    qa: [
      { q: '외출과 외근은 무슨 차이인가요?', a: '‘외출’은 병원처럼 근무 중에 잠시 나갔다 올 때, ‘외근’은 회의나 교육처럼 밖에서 일할 때 올립니다.' },
      { q: '외출을 10분 단위로 적을 수 있나요?', a: '아니요, 30분 단위로만 됩니다. 한 시간 반이면 1H와 ‘+30분’을 함께 켜세요.' },
    ],
  },

  {
    id: 'attend.leave', mode: 'attend', title: '휴가·반차 신청',
    about: '연차와 반차, 체력단련 휴가를 올립니다. 남은 날도 여기서 봅니다.',
    when: (d) => form(d, 'leave'),
    enter: LEAVE,
    can: [
      { label: '기념일 지원 함께 신청', go: 'attend.leaveWfa' },
      { label: '남은 휴가 보기', at: '#atLeaves', do: 'look', say: '앞이 남은 날, 뒤가 부여된 날입니다. 처음 열면 읽는 데 잠깐 걸립니다.' },
      talk,
      gcal,
      save,
    ],
    steps: [
      {
        id: 'sub', at: BOX.sub, title: '연차인지 체력단련인지 고르세요', do: 'choose', best: '[data-choice="LY"]', optional: true,
        say: '반차도 ‘연차’에서 합니다. 바로 아래에 남은 날이 나옵니다.',
      },
      {
        id: 'from', at: BOX.date, title: '쉬는 날을 고르세요', do: 'select', eg: '12월 30일',
        say: '오늘로 채워져 있습니다. 오늘 쉬는 것이 아니면 꼭 바꾸세요.', done: moved,
      },
      {
        id: 'days', at: BOX.days, title: '며칠 쉬는지 고르세요', do: 'choose', best: '[data-days="2"]', optional: true,
        say: '하루면 1D 그대로 두세요. 종료일은 저절로 맞춰지고, 닷새가 넘으면 종료일에서 고릅니다.',
        done: (d) => !d.on('#atFields [data-days="1"]') || d.last('[data-key="days"]'),
      },
      {
        id: 'half', at: BOX.half, title: '반차면 오전·오후를 고르세요', do: 'choose', best: '[data-choice="pm"]', optional: true, when: (d) => d.enabled('#atFields [data-key="half"] .at-chip'),
        say: '하루짜리 연차에서만 눌립니다. 고르지 않으면 하루 전체이고, 다시 누르면 꺼집니다.',
      },
      alarm,
      rest,
      check('날짜와 전일·오전·오후가 맞는지 보세요. 여기 적힌 그대로 올라갑니다.'),
      send('처음부터 켜져 있는 단추입니다. 누르면 확인 창 없이 바로 결재가 올라갑니다.'),
    ],
    qa: [
      { q: '반차는 어떻게 신청하나요?', a: '‘휴가’에서 ‘연차’와 날짜를 고르고, 며칠간을 1D로 둔 채 ‘오전’이나 ‘오후’를 누르세요.' },
      { q: '반차를 쓸 수 없는 날이라고 나와요', a: '출근이 08:30이나 09:30인 날에는 반차가 되지 않습니다. 칸 아래의 단추를 누르면 유연근무를 먼저 올리고 반차를 쓸 수 있습니다.' },
      { q: '남은 연차는 어디서 보나요?', a: '‘휴가’를 누르면 종류 아래 줄에 나옵니다. 앞이 남은 날, 뒤가 올해 부여된 날입니다.' },
    ],
  },

  {
    id: 'attend.health', mode: 'attend', title: '건강검진 신청',
    about: '정기 건강검진으로 비우는 날이나 시간을 올립니다. 검진 확인서가 있어야 합니다.',
    when: (d) => form(d, 'health'),
    enter: way('health', '‘건강’을 누르세요', '건강검진으로 비우는 시간을 올리는 신청서가 나옵니다.'),
    can: [talk, gcal, save, wipe],
    steps: [
      {
        id: 'date', at: BOX.date, title: '검진받는 날을 고르세요', do: 'select', eg: '12월 29일',
        say: '오늘로 채워져 있습니다. 다른 날이면 눌러서 바꾸세요.', done: (d) => moved(d) || timed(d) || spanned(d) || told(d) || d.shown('#atFields .at-drop.picked'),
      },
      {
        id: 'allDay', at: BOX.allDay, title: '하루가 다 걸리지 않으면 끄세요', do: 'click', optional: true, when: (d) => d.on('#atFields [data-key="allDay"] input') && !told(d),
        say: '‘하루 전체’를 끄면 시작 시각과 몇 시간인지 고르는 칸이 나옵니다.',
      },
      {
        id: 'start', at: BOX.start, title: '시작 시각을 고르세요', do: 'select', eg: '10:00',
        say: '09:00으로 채워져 있습니다. 30분 간격으로 고릅니다.', done: (d) => timed(d) || spanned(d),
      },
      {
        id: 'span', at: BOX.span, title: '몇 시간인지 고르세요', do: 'choose', best: '[data-span="3"]',
        say: '3H는 세 시간입니다. 반 시간이 더 있으면 ‘+30분’도 켜세요.', done: spanned,
      },
      {
        id: 'purpose', at: BOX.purpose, title: '사유를 적으세요', do: 'type', eg: '정기 건강검진',
        say: '비워 둘 수 없는 칸입니다. 어떤 검진인지 짧게 적습니다.', done: told,
      },
      {
        id: 'file', at: '#atFields .at-drop', title: '검진 확인서를 넣으세요', do: 'drop',
        say: '끌어다 놓거나 눌러서 고릅니다. 10MB까지 한 개만 붙습니다.', done: (d) => d.shown('#atFields .at-drop.picked'),
      },
      rest,
      check('날짜와 시간이 맞는지 보세요. 여기 적힌 그대로 올라갑니다.'),
      send(),
    ],
    qa: [
      { q: '검진 확인서는 어디에 넣나요?', a: '신청서의 점선 칸에 끌어다 놓거나 그 칸을 눌러 고르세요. 파일이 있어야 ‘결재요청’도 ‘임시저장’도 켜지니, 아직 없으면 받은 뒤에 올리세요.' },
      { q: '화면을 캡처한 그림도 되나요?', a: '됩니다. 캡처한 뒤 신청서를 펴 둔 채 Ctrl+V를 누르면 붙습니다. 점선 칸에 파일 이름이 나왔는지 보세요.' },
    ],
  },

  /* ---------------------------------------------------------- 바탕 */
  {
    id: 'attend.home', mode: 'attend', title: '근태 종류 고르기',
    about: '맨 위에서 종류를 고르면 신청서가 나오고, 아래에는 올려 둔 신청이 나옵니다.',
    can: [
      { label: '출장 신청하기', go: 'attend.trip' },
      { label: '휴가·반차 신청하기', go: 'attend.leave' },
      { label: '출근시간 바꾸기', go: 'attend.flexDay' },
      { label: '말로 한 번에 채우기', go: 'attend.chat' },
      { label: '올린 신청 고치기', go: 'attend.edit' },
      { label: '올린 신청 취소하기', go: 'attend.cancel' },
    ],
    steps: [
      {
        id: 'kind', at: '#atKinds .at-kind-row', title: '근태 종류를 고르세요', do: 'choose', best: '[data-kind="leave"]',
        say: '반차는 ‘휴가’, 교육과 부서소통회는 ‘외근’ 안에 있습니다. 출근시간을 바꾸는 것은 ‘유연’입니다.', done: (d) => d.on('#atKinds [data-kind]'),
      },
      { ...unfold, when: (d) => !d.shown('#atFormBody') },
      {
        id: 'chat', at: '#atChatInput', title: '말로 한 번에 적어 보세요', do: 'type', eg: '내일 오후 2~4시 시청 외근, 목적은 과제 협의', optional: true,
        say: '문장을 적고 ‘채우기’를 누르면 종류를 고르고 칸을 채워 줍니다. 올리지는 않습니다.', when: (d) => !d.on('#atKinds [data-kind]'),
      },
    ],
    qa: [
      { q: '신청서가 안 보여요', a: '맨 위의 종류를 누르면 나옵니다. ‘내역’을 보고 있을 때는 숨어 있고, 제목만 보이면 접힌 것이니 그 줄을 누르세요.' },
      { q: '임시저장과 결재요청은 무엇이 다른가요?', a: '‘임시저장’은 HR에 담아 두기만 하고, ‘결재요청’은 누르는 즉시 결재가 올라갑니다. 임시저장한 것은 신청 내역에서 ‘수정’하거나 ‘상신’하세요.' },
      { q: '이미 올린 근태의 날짜를 바꾸고 싶어요', a: '신청 내역에서 그 줄을 펴고 ‘근태 변경’을 누르세요. 승인 전이면 회수한 내용이 신청서에 다시 들어오고, 승인된 뒤면 근태수정신청으로 올라갑니다.' },
    ],
  },
];
