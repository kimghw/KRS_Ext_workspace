// 회의실 탭과 차량 탭(차량 · KTX · 항공권)의 안내. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 두 탭은 같은 표(#grid)와 같은 예약 칸(#booking)을 쓴다 — 로그인 · 조회 실패 · 취소 · 옮기기 · 말로 찾기는 함수 하나로 두 벌을 짓고, 다른 것만 따로 적는다.
// 빈 칸은 마우스를 누르는 순간 골라지고 표 아래에 예약 칸이 선다. 그래서 표를 가리키는 단계는 "예약 칸이 섰는가"(picked)로 끝난다.

/* ------------------------------------------------------------ 표의 칸 */

const FREE = '#grid td.slot.free:not(.picked)';
const MINE = '#grid td.slot.busy.mine:not(.picked)';
/** 고른 칸의 바로 옆 빈 칸 — 누르면 이어진다. */
const BESIDE = ['#grid td.slot.picked + td.slot.free:not(.picked)', '#grid td.slot.free:not(.picked):has(+ td.slot.picked)'];
/** 내 예약의 바로 옆 빈 칸 — 고르면 이어붙일 수 있다(회의실만). */
const BESIDE_MINE = ['#grid td.slot.busy.mine + td.slot.free:not(.picked)', '#grid td.slot.free:not(.picked):has(+ td.slot.busy.mine)'];

/** 고를 만한 빈 칸 — 오늘이면 지나간 시각은 빼고, 되도록 옆 칸도 빈 것(끌어서 고르는 시늉을 하게). 없으면 null. */
function freeCell(d) {
  const from = Number(d.value('#hourStart')) || 0;
  const now = d.on('#today') ? new Date().getHours() : 0;
  const cells = d.nodes(FREE).filter((n) => d.visible(n) && from + Number(n.dataset.s) >= now);
  return cells.find((n) => n.nextElementSibling?.matches('.free:not(.picked)')) || cells[0] || null;
}
/** 끌어 보일 끝 — 이어서 빈 칸을 둘까지. */
function runEnd(d, node) {
  let end = node;
  for (let i = 0; i < 2 && end.nextElementSibling?.matches('.free:not(.picked)'); i++) end = end.nextElementSibling;
  return end;
}

/**
 * 예약 칸의 단추. 칸이 통째로 보이면 칸 전체를 두른다 — 말풍선은 가리키는 것의 위에 서므로, 단추만 가리키면 맞는지 볼 시간과 적은 글이 그 밑에 깔린다.
 * 다 보이지 않으면 단추를 가리켜 그리로 데려간다.
 */
const inCard = (btn) => (d) => {
  const card = d.first('#booking');
  const r = card?.getBoundingClientRect();
  return r && r.top > 220 && r.bottom < d.doc.defaultView.innerHeight - 40 ? card : d.first(btn);
};

/* ------------------------------------------------------------ 지금 어느 때인가 */

/** 끝난 것으로 치지 않는다 — 누르면 다른 장면으로 넘어가거나, 안 되면 다시 눌러야 하는 것. */
const never = () => false;
const picked = (d) => d.shown('#booking');

/** 표를 읽는 중이라 칸이 눌리지 않는가. 1분마다 저절로 다시 읽는 잠깐은 세지 않는다 — 방금 읽은 표가 그대로 서 있어 안내만 깜빡인다. */
const reading = (d) => !d.enabled('#refresh') && !(d.shown('#grid table.grid') && d.says('#status', /\((?:방금|\d+초 전|1분 전)\)/));
/** 읽기를 마쳤는데 믿을 표가 없는가 — 조회 실패(전에 읽어 둔 표만 남음) · 예약 여부를 못 읽음 · 시간을 거꾸로 고름. */
const unread = (d) => d.enabled('#refresh') && d.shown('#status.error')
  && (!d.shown('#grid table.grid') || d.shown('#grid[aria-busy="true"]') || d.shown('#grid td.slot.unknown'));
const hoursOk = (d) => Number(d.value('#hourEnd')) > Number(d.value('#hourStart'));
/** 현황에서 ‘수정’을 눌러 옮기는 중인가. 그 알림 줄은 예약 칸 안에 있어 새 칸을 고르기 전에는 보이지 않는다. */
const editing = (d) => d.nodes('#editNote:not(.hidden)').length > 0;

/** 말로 찾기 칸을 쓰는 중인가. */
const atAsk = (d) => d.enabled('#askInput') && (d.last('.ask') || !!d.doc.activeElement?.closest('.ask'));
/** 회의실·차량의 말로 찾기 — 가이드를 켰더니 찾은 줄이 이미 서 있을 때도. 칸을 골라 두었으면 찾는 칸을 다시 만졌을 때만이다(찾은 줄을 누르면 그 시간이 골라진다). */
const inAsk = (d) => (picked(d) ? d.enabled('#askInput') && d.last('#askInput, #askGo')
  : atAsk(d) || (!d.last('.app') && d.enabled('#askInput') && d.shown('#askList li[data-i]')));
/** 찾았는데 고를 것이 없는가 — 말을 못 알아들었거나 맞는 것이 0건. */
const missed = (d) => !d.shown('#askList li[data-i]') && (d.shown('#askNote.error') || d.says('#askNote', /빈 시간 0건|열차 0편/));

/* ------------------------------------------------------------ 표에서 하는 일 */

/** 예약·취소·옮기기가 끝난 뒤 표 아래에 적히는 글. */
const RESULTS = [
  {
    id: 'site', at: '#status', title: '까닭을 읽고 e-Class에서 확인하세요', do: 'choose', among: '#openSite',
    say: '되지 않았거나 끝까지 확인하지 못했습니다. 글 끝의 밑줄을 누르면 e-Class가 열려 실제로 들어갔는지 볼 수 있습니다.',
    when: (d) => d.shown('#openSite'),
  },
  {
    id: 'why', at: '#status.error', title: '되지 않은 까닭을 읽어 보세요', do: 'look',
    say: '표 아래의 붉은 글입니다. 고칠 것이 있으면 고친 뒤 다시 해 보세요.',
    when: (d) => !d.shown('#openSite') && !d.says('#status', /이미 사용 중|이미 내 예약/),
  },
  {
    id: 'said', at: ['#grid td.slot.fresh', '#grid'], title: '표에서 내 예약을 확인하세요', do: 'look',
    say: '노란 밑줄이 그어진 칸이 내 예약입니다. 그 칸을 누르면 취소할 수 있습니다.',
    when: (d) => d.says('#status', /예약 확인됨|수정 확인됨|이어붙였습니다/),
  },
  {
    id: 'gone', at: '#status', title: '취소됐습니다', do: 'look',
    say: '사이트를 다시 읽어 지워진 것을 확인했습니다. 그 시간은 바로 다시 예약할 수 있습니다.',
    when: (d) => d.says('#status', /취소 확인됨/),
  },
  {
    id: 'mine', at: '#tabMine', title: '‘현황’에서 내 예약을 모아 보세요', do: 'click', optional: true,
    say: '회의실·차량 예약이 날짜순으로 나오고, 거기서 시간을 옮기거나 취소할 수 있습니다.',
    when: (d) => d.says('#status', /확인됨|이어붙였습니다/),
  },
];

const DATE = {
  id: 'date', at: '.date-bar', title: '쓸 날짜를 고르세요', do: 'choose', among: '.date-display, #today, #prevDay, #nextDay', best: '#nextDay', optional: true,
  say: '날짜를 누르면 달력이 열리고, 화살표는 하루씩 옮깁니다. 오늘 쓸 것이면 그대로 두세요.',
  done: (d) => !d.on('#today') || d.last('#today, #grid, #booking'),
};
const WAIT = {
  id: 'wait', at: '#grid', title: '현황을 다 읽을 때까지 기다리세요', do: 'look',
  say: '사이트에서 지금 것을 읽고 있습니다. 표가 흐린 동안에는 칸이 눌리지 않습니다.',
  when: reading,
};
const FULL = {
  id: 'full', at: '#nextDay', title: '빈 시간이 없으니 다른 날을 보세요', do: 'click',
  say: '보이는 시간대에 남은 칸이 없습니다. 다음 날로 넘기거나 위의 시간 칸을 넓혀 보세요.',
  when: (d) => d.shown('#grid table.grid') && !reading(d) && !freeCell(d),
  done: never,
};
const PICK = {
  id: 'pick', at: freeCell, to: runEnd, title: '쓸 시간의 빈 칸을 누르세요', do: 'drag',
  say: '초록 칸이 빈 시간이고 한 칸이 한 시간입니다. 누른 채 옆으로 끌면 여러 시간이 한 번에 골라집니다.',
  when: (d) => !reading(d),
  done: picked,
};
const HOURS = {
  id: 'hours', at: '.hours-control', title: '보이는 시간대를 맞추세요', do: 'choose', among: 'select', optional: true,
  say: '왼쪽이 시작, 오른쪽이 끝입니다. 이른 아침이나 저녁까지 보려면 넓히세요.',
  done: (d) => d.last('.hours-control'),
};

/** 보내는 동안 — 고른 단추(at)가 잠겨 있다. */
const busy = (title, say, when) => ({ id: 'wait', at: '#status', title, do: 'look', say, when });
const BOOKING = busy('예약하는 동안 기다리세요', '하나씩 넣고 정말 들어갔는지 다시 읽어 확인합니다. 그동안 패널을 닫지 마세요.', (d) => !d.enabled('#submit'));

/** 말로 찾은 빈 시간은 통째로 골라진다. */
const TRIM = {
  id: 'trim', at: inCard('#pickList'), title: '시간이 길면 쓸 만큼만 다시 고르세요', do: 'choose', among: '.pk-del', optional: true,
  say: '찾은 빈 시간을 통째로 골라 두었습니다. 줄 끝의 × 를 누르고 표에서 필요한 만큼 끌면 됩니다.',
  when: (d) => d.count('#grid td.slot.picked') > 2 && d.shown('#askList li[data-i]'),
};

/* ------------------------------------------------------------ 가는 길 — 다른 화면에서 이 일을 하러 올 때 */

const CAR_VIEW = { id: 'view', at: '#carViewControl [data-view="car"]', title: '자동차 그림을 누르세요', say: '시간 칸 옆의 그림 셋 가운데 첫 번째입니다.', do: 'click', done: (d) => d.on('#carViewControl [data-view="car"]') };
const KTX_VIEW = { id: 'view', at: '#carViewControl [data-view="ktx"]', title: '기차 그림을 누르세요', say: '시간 칸 옆의 그림 셋 가운데 두 번째입니다.', do: 'click', done: (d) => d.on('#carViewControl [data-view="ktx"]') };
const FLIGHT_VIEW = { id: 'view', at: '#carViewControl [data-view="flight"]', title: '비행기 그림을 누르세요', say: '시간 칸 옆의 그림 셋 가운데 마지막입니다.', do: 'click', done: (d) => d.on('#carViewControl [data-view="flight"]') };
/** 빈 칸을 고르기까지. */
const TO_PICK = [{ ...WAIT, done: never }, FULL, PICK];
/** 예약하려고 고른 칸이 있으면 내 예약을 함께 고를 수 없고, 이 날에 내 예약이 없으면 날짜부터 옮긴다. */
const TO_MINE = [
  {
    id: 'clear', at: '#clearPick', title: '‘선택 지우기’를 먼저 누르세요', do: 'click',
    say: '예약하려고 고른 칸이 있으면 내 예약을 함께 고를 수 없습니다.',
    when: picked, done: (d) => !picked(d),
  },
  {
    id: 'day', at: '.date-bar', title: '예약한 날로 옮기세요', do: 'choose', among: '.date-display, #prevDay, #nextDay',
    say: '이 날에는 내 예약이 없습니다. 예약한 날로 옮기면 노란 밑줄이 그어진 칸이 내 예약입니다.',
    when: (d) => !reading(d) && !d.shown(MINE), done: (d) => d.shown(MINE),
  },
];
/** 말로 찾기 칸은 Claude가 연결돼 있어야 열린다. */
const LOCKED = {
  id: 'locked', at: '#askInput', title: 'Claude를 먼저 연결하세요', do: 'look',
  say: '머리의 톱니 설정에서 ‘LLM’을 열어 연결하면 이 칸에 적을 수 있습니다.',
  when: (d) => !d.enabled('#askInput'), done: (d) => d.enabled('#askInput'),
};

/* ------------------------------------------------------------ 두 탭이 같이 쓰는 장면 */

const login = (mode, noun) => ({
  id: `${mode}.login`, mode, title: 'e-Class 로그인 확인',
  about: `e-Class에 이어지지 않아 ${noun} 현황을 읽지 못했습니다. 이어지면 저절로 다시 읽습니다.`,
  when: (d) => d.shown('#openLogin'),
  steps: [
    {
      id: 'login', at: '#status', title: 'e-Class에 로그인하세요', do: 'choose', among: '#openLogin',
      say: '로그인 탭이 저절로 열립니다. 안 보이면 ‘eclass 다시 로그인’을 누르세요. 마치면 이 화면이 저절로 다시 읽습니다.',
      when: (d) => d.says('#openLogin', /다시 로그인/),
    },
    {
      id: 'open', at: '#status', title: '‘eclass 열기’를 누르세요', do: 'choose', among: '#openLogin',
      say: `새 탭에서 로그인돼 있는지 보고, ${noun} 메뉴를 한 번 연 뒤 돌아오세요.`,
      when: (d) => !d.says('#openLogin', /다시 로그인/),
    },
    {
      id: 'again', at: '#refresh', title: '돌아와서 새로고침을 누르세요', do: 'click', optional: true,
      say: '로그인했는데도 이 글이 그대로면 누르세요. 표를 다시 읽습니다.',
    },
  ],
});

const failed = (mode, noun) => ({
  id: `${mode}.failed`, mode, title: '현황을 읽지 못했어요',
  about: `${noun} 현황을 끝까지 읽지 못해 지금은 칸을 고를 수 없습니다.`,
  when: unread,
  steps: [
    {
      id: 'hours', at: '#hourEnd', title: '끝나는 시간을 더 늦게 고르세요', do: 'select', eg: '18:00',
      say: '시작 시간보다 늦어야 표가 나옵니다. 고치면 바로 다시 읽습니다.',
      when: (d) => !hoursOk(d),
      done: hoursOk,
    },
    {
      id: 'refresh', at: '#refresh', title: '새로고침을 누르세요', do: 'click',
      say: '표 아래의 붉은 글이 까닭입니다. 잠시 뒤 다시 눌러도 그대로면 사이트에서 직접 보세요.',
      done: never,
    },
    {
      id: 'site', at: '#openPageInline', title: '급하면 사이트에서 직접 보세요', do: 'click', optional: true,
      say: '현황 제목 옆의 화살표 아이콘입니다. 같은 화면이 새 탭에 열립니다.',
    },
  ],
});

const cancel = (mode, noun, care, way = []) => ({
  id: `${mode}.cancel`, mode, title: `${noun} 예약 취소`,
  about: '표에서 노란 밑줄이 그어진 내 예약을 눌러 취소합니다. 여러 건을 한꺼번에 고를 수도 있습니다.',
  when: (d) => d.shown('#cancelBooking'),
  enter: [
    ...way, ...TO_MINE,
    { id: 'mine', at: MINE, title: '취소할 내 예약을 누르세요', say: '노란 밑줄이 그어진 칸이 내 예약입니다. 누르면 아래에 ‘취소하기’가 나옵니다.', do: 'click', done: (d) => d.shown('#cancelBooking') },
  ],
  can: [
    { label: '취소하지 않기', at: '#clearPick', say: '고른 것만 풀리고 예약은 그대로 남습니다.' },
    { label: '다른 예약도 함께 취소하기', at: MINE, say: '노란 밑줄이 그어진 내 예약을 더 누르면 한꺼번에 취소합니다.' },
    { label: '시간만 옮기기', go: 'mine.home' },
  ],
  steps: [
    busy('취소하는 동안 기다리세요', '사이트에 보낸 뒤 정말 지워졌는지 다시 읽어 확인합니다.', (d) => !d.enabled('#cancelBooking')),
    {
      id: 'go', at: inCard('#cancelBooking'), title: '‘취소하기’를 누르세요', do: 'choose', among: '#cancelBooking',
      say: '취소할 예약이 맞는지 먼저 보세요. 아닌 것은 줄 끝의 × 로 빼고, 그만두려면 ‘선택 지우기’를 누르세요.',
      care, done: never,
    },
  ],
});

const moving = (mode, noun) => ({
  id: `${mode}.moving`, mode, title: '예약 시간 옮기기',
  about: '현황에서 ‘수정’을 누른 예약을 옮기는 중입니다. 새 시간을 고를 때까지 원래 예약은 그대로입니다.',
  when: editing,
  can: [
    { label: '다른 날로 옮기기', at: '.date-bar', do: 'choose', say: '날짜를 먼저 바꾸고 그 날의 빈 칸을 고르세요.' },
    { label: '옮기지 않기', at: '#tabMine', say: '‘현황’으로 돌아가면 그만둡니다. 원래 예약은 그대로 남습니다.' },
  ],
  steps: [
    WAIT,
    {
      id: 'one', at: '#pickList', title: '옮길 시간 하나만 남기세요', do: 'choose', among: '.pk-del',
      say: '두 곳을 고르면 옮기지 않고 새로 예약합니다. 필요 없는 줄 끝의 × 를 누르세요.',
      when: (d) => d.count('#pickList li') > 1,
      done: never,
    },
    {
      ...PICK, title: '새 시간의 빈 칸을 누르세요',
      say: `같은 표의 다른 ${noun}도 됩니다. 누른 채 옆으로 끌면 여러 시간이 골라집니다.`,
    },
  ],
  qa: [
    { q: '다른 날로도 옮길 수 있나요?', a: `네. 날짜를 바꾼 뒤 빈 칸을 고르면 됩니다. 다른 ${noun}으로 바꾸는 것도 됩니다.` },
    { q: '옮기다 실패하면 예약이 없어지나요?', a: '새 시간에 넣지 못하면 원래 예약을 되살립니다. 보냈는데 들어갔는지 확인하지 못했을 때는 되살리지 않으니, 표 아래의 ‘사이트에서 확인’을 눌러 실제로 어떻게 됐는지 보세요.' },
  ],
});

/** 말로 찾기 칸의 단계 — 회의실 · 차량 · KTX 가 같은 칸을 쓴다. */
const askSteps = (eg, say, wait) => [
  {
    id: 'wait', at: '#askNote', title: '찾는 동안 기다리세요', do: 'look', say: wait,
    when: (d) => !d.enabled('#askGo'),
  },
  {
    id: 'again', at: '#askInput', title: '조건을 고쳐 다시 찾으세요', do: 'type', eg,
    say: '맞는 것이 없거나 말을 알아듣지 못했습니다. 아래의 글을 보고 고친 뒤 ‘찾기’를 누르세요.',
    when: missed,
    done: never,
  },
  {
    id: 'type', at: '#askInput', title: '찾는 조건을 말로 적으세요', do: 'type', eg, say,
    when: (d) => !missed(d),
    done: (d) => d.filled('#askInput'),
  },
  {
    id: 'go', at: '#askGo', title: '‘찾기’를 누르세요', do: 'click',
    say: '칸에서 Enter를 눌러도 됩니다.',
    when: (d) => !missed(d),
    done: (d) => d.shown('#askList li[data-i]'),
  },
];

const ask = (mode, { title, eg, say, qa, way = [] }) => ({
  id: `${mode}.ask`, mode, title,
  about: '날짜·시간을 말로 적으면 그 조건의 빈 시간만 모아 보여줍니다.',
  when: inAsk,
  enter: [...way, LOCKED],
  steps: [
    {
      id: 'opening', at: '#grid', title: '고른 날을 여는 동안 기다리세요', do: 'look',
      say: '그 날의 표를 읽고 찾은 시간을 골라 둡니다.',
      when: (d) => d.last('#askList') && !d.enabled('#refresh'),
    },
    ...askSteps(eg, say, '날마다 사이트를 읽어 빈 시간을 모읍니다. 며칠치면 조금 걸립니다.'),
    {
      id: 'pick', at: '#askList', title: '쓸 시간의 줄을 누르세요', do: 'choose', among: 'li[data-i]',
      say: '그 날의 표가 열리고 그 시간이 골라집니다. 아직 예약되지는 않습니다.',
      done: never,
    },
  ],
  qa,
});
const ASK_QA = [
  { q: '말로 찾으면 바로 예약되나요?', a: '아니요. 줄을 누르면 그 시간이 골라질 뿐이고, 적을 것을 적고 ‘예약하기’를 눌러야 예약됩니다.' },
  { q: '며칠 뒤까지 찾을 수 있나요?', a: '한 번에 14일치까지 봅니다. 더 뒤는 날짜를 넣어 다시 찾으세요.' },
];

/* ------------------------------------------------------------ 장면 */

const room = [
  login('room', '회의실'),
  failed('room', '회의실'),
  ask('room', {
    title: '말로 빈 시간 찾기', eg: '내일 오후 2시, 8명이 쓸 회의실',
    say: '날짜·시간·인원·지역을 아는 만큼 적으세요. 며칠을 한꺼번에 적어도 됩니다.',
    qa: ASK_QA,
  }),

  cancel('room', '회의실', '다시 묻지 않고 바로 취소됩니다.'),

  {
    id: 'room.modify', mode: 'room', title: '예약 시간 옮기기',
    about: '현황에서 고른 예약을 방금 고른 시간으로 옮기기 직전입니다.',
    when: (d) => d.shown('#modify'),
    can: [
      { label: '새 시간 다시 고르기', at: '#pickList .pk-del', say: '줄 끝의 × 를 누르고 표에서 다른 칸을 고르세요.' },
      { label: '옮기지 않기', at: '#clearPick', say: '누르면 그만둡니다. 원래 예약은 그대로 남습니다.' },
    ],
    steps: [
      busy('옮기는 동안 기다리세요', '원래 예약을 취소하고 새 시간으로 넣은 뒤 다시 읽어 확인합니다.', (d) => !d.enabled('#modify')),
      {
        id: 'go', at: inCard('#modify'), title: '‘…로 수정’을 누르세요', do: 'choose', among: '#modify',
        say: '새 시간이 맞는지 먼저 보세요. 회의 주제도 위의 칸에서 고칠 수 있습니다.',
        care: '원래 예약을 먼저 취소하고 새 시간으로 다시 넣습니다. 다시 묻지 않습니다.',
        done: never,
      },
    ],
  },

  moving('room', '회의실'),

  {
    id: 'room.extend', mode: 'room', title: '내 예약 늘리기',
    about: '내 예약의 바로 옆 빈 칸을 고르면 그 예약에 이어붙여 시간을 늘릴 수 있습니다.',
    when: (d) => d.shown('#extend'),
    enter: [
      ...TO_MINE,
      { id: 'beside', at: BESIDE_MINE, title: '내 예약의 바로 옆 칸을 누르세요', say: '누르면 표 아래에 ‘…로 이어붙이기’가 나옵니다.', do: 'click', done: (d) => d.shown('#extend') },
    ],
    can: [
      { label: '더 길게 고르기', at: BESIDE, say: '고른 칸의 옆 칸도 누르면 그만큼 더 늘어납니다.' },
      { label: '모두 지우고 다시 고르기', at: '#clearPick', say: '고른 것만 풀리고 예약은 그대로입니다.' },
    ],
    steps: [
      busy('다 될 때까지 기다리세요', '사이트에 넣고 정말 들어갔는지 다시 읽어 확인합니다. 그동안 패널을 닫지 마세요.', (d) => !d.enabled('#submit')),
      {
        id: 'go', at: '#extend', title: '‘…로 이어붙이기’를 누르세요', do: 'click', optional: true,
        say: '옆의 내 예약이 이 시간까지 늘어납니다. 제목은 그 예약의 것을 그대로 씁니다.',
        care: '원래 예약을 먼저 취소하고 합친 시간으로 다시 넣습니다. 다시 묻지 않습니다.',
        done: never,
      },
      {
        id: 'title', at: '#fTitle', title: '따로 예약하려면 주제를 적으세요', do: 'type', eg: '주간 업무회의',
        say: '이어붙이지 않고 이 시간만 새로 예약할 때 적습니다.',
        done: (d) => d.filled('#fTitle'),
      },
      {
        id: 'submit', at: '#submit', title: '‘예약하기’를 누르세요', do: 'click',
        say: '옆의 예약과 따로 하나가 더 생깁니다.',
        care: '누르면 바로 예약됩니다. 다시 묻지 않습니다.',
        done: never,
      },
    ],
    qa: [
      { q: '이어붙이면 원래 예약은 어떻게 되나요?', a: '원래 예약을 취소하고 합친 시간으로 한 건을 다시 넣습니다. 넣지 못하면 원래 예약을 되살리고, 들어갔는지 확인하지 못하면 표 아래에 ‘사이트에서 확인’이 나옵니다.' },
    ],
  },

  {
    id: 'room.book', mode: 'room', title: '회의실 예약 내용',
    about: '고른 시간에 회의 주제를 적어 예약합니다.',
    when: picked,
    enter: TO_PICK,
    can: [
      { label: '시간 늘리기', at: BESIDE, say: '고른 칸의 옆 칸을 누르면 이어집니다. 누른 채 끌어도 됩니다.' },
      { label: '다른 시간도 함께 고르기', at: freeCell, say: '빈 칸을 더 누르면 따로 쌓이고, ‘…건 예약하기’ 한 번으로 모두 넣습니다.' },
      { label: '고른 시간 빼기', at: '#pickList .pk-del', say: '줄 끝의 × 를 누르면 그 시간만 빠집니다.' },
      { label: '모두 지우고 다시 고르기', at: '#clearPick', say: '적어 둔 회의 주제는 그대로 남습니다.' },
    ],
    steps: [
      BOOKING,
      {
        id: 'title', at: '#fTitle', title: '회의 주제를 적으세요', do: 'type', eg: '주간 업무회의',
        say: '예약 목록에 이 이름으로 보입니다. 시간이 더 필요하면 표에서 바로 옆 칸도 누르세요.',
        done: (d) => d.filled('#fTitle'),
      },
      TRIM,
      {
        id: 'submit', at: inCard('#submit'), title: '‘예약하기’를 누르세요', do: 'choose', among: '#submit',
        say: '고른 시간과 회의 주제가 맞는지 먼저 보세요.',
        care: '누르면 바로 예약됩니다. 다시 묻지 않습니다.',
        done: never,
      },
    ],
    qa: [
      { q: '여러 시간을 한꺼번에 예약할 수 있나요?', a: '네. 빈 칸을 더 누르면 따로 쌓이고 ‘…건 예약하기’ 한 번으로 모두 넣습니다. 회의 주제는 모두 같은 것으로 들어갑니다.' },
      { q: '예약이 됐는지 어떻게 아나요?', a: '넣은 뒤 사이트를 다시 읽어 확인합니다. 표 아래에 ‘…건 예약 확인됨’이 나오면 된 것입니다.' },
    ],
  },

  {
    id: 'room.home', mode: 'room', title: '회의실 예약',
    about: '날짜와 지역의 회의실 표에서 빈 시간을 골라 바로 예약하는 곳입니다.',
    can: [
      { label: '말로 빈 시간 찾기', go: 'room.ask', when: (d) => d.enabled('#askInput') },
      { label: '말로 찾기 켜기', go: 'settings.llm', when: (d) => !d.enabled('#askInput') },
      { label: '내 예약 시간 늘리기', at: BESIDE_MINE, say: '노란 밑줄이 그어진 내 예약의 바로 옆 칸을 누르면 ‘…로 이어붙이기’가 나옵니다.' },
      { label: '내 예약 취소하기', at: MINE, say: '노란 밑줄이 그어진 칸이 내 예약입니다. 누르면 아래에 ‘취소하기’가 나옵니다.' },
      { label: '예약 시간 옮기기', go: 'mine.home' },
      { label: '다른 지역 보기', at: '#region', say: '누를 때마다 다음 지역의 회의실로 바뀝니다.' },
    ],
    steps: [
      ...RESULTS,
      DATE, WAIT, FULL, PICK,
      {
        id: 'fold', at: '#foldToggle', title: '‘타부서 회의실’도 보려면 펼치세요', do: 'click', optional: true,
        say: '잘 쓰지 않는 방은 표 아래에 접혀 있습니다.',
        done: (d) => d.open('#foldToggle'),
      },
      HOURS,
    ],
    qa: [
      { q: '칸이 눌리지 않아요', a: '표가 흐리면 아직 읽는 중이니 잠시 기다리세요. 회색 칸은 이미 예약된 시간이고, 누르면 누가 쓰는지 표 아래에 나옵니다.' },
      { q: '찾는 회의실이 안 보여요', a: '표 아래의 ‘타부서 회의실’을 펼치거나 지역 단추를 눌러 다른 지역을 보세요. 회의실 이름을 끌면 줄의 차례도 바뀝니다.' },
      { q: '내 예약인데 노란 밑줄이 없어요', a: '설정 → 일반의 ‘내 이름’이 예약자 이름과 같은지 보세요. 같으면 내 예약으로 표시됩니다.' },
    ],
  },
];

/* ------------------------------------------------------------ 차량 탭 — KTX · 항공권 · 차량 */

/** 떠날 시각 — KTX·항공권은 시작 시간만 본다. */
const depart = (say) => ({
  id: 'hour', at: '#hourStart', title: '떠날 시각을 고르세요', do: 'select', eg: '09:00', optional: true, say,
  done: (d) => d.last('#hourStart'),
});
const LEAVE = { ...DATE, title: '떠날 날짜를 고르세요', say: '날짜를 누르면 달력이 열리고, 화살표는 하루씩 옮깁니다. 오늘 떠나면 그대로 두세요.', done: (d) => !d.on('#today') || d.last('#today') };

const car = [
  {
    id: 'car.ktxask', mode: 'car', title: '말로 열차 찾기',
    about: '날짜·시각·역·인원을 말로 적으면 아래 칸을 채우고 바로 조회합니다.',
    when: (d) => d.shown('#ktxBox') && atAsk(d) && (!d.enabled('#askGo') || !d.shown('#ktxList li.ktx-row')),
    enter: [KTX_VIEW],
    steps: askSteps('내일 아침 9시 부산에서 서울 2명', '빠진 것은 지금 골라 둔 날짜와 역을 그대로 씁니다.', '조건을 읽어 날짜와 역을 채우고 시간표를 찾습니다.'),
  },

  {
    id: 'car.ktxlist', mode: 'car', title: '찾은 열차',
    about: '시간표와 남은 좌석입니다. 열차를 누르면 코레일 예매 화면으로 갑니다.',
    when: (d) => d.shown('#ktxList li.ktx-row'),
    enter: [
      KTX_VIEW,
      { id: 'find', at: '#ktxGo', title: '먼저 ‘조회’를 누르세요', say: '역과 날짜가 맞는지 보고 누르면 아래에 열차가 나옵니다.', do: 'click', done: (d) => d.shown('#ktxList li.ktx-row') },
    ],
    can: [
      { label: '빈자리 기다리기', at: '#ktxList .ktx-watch:not(.ktx-book)', say: '매진된 열차의 ‘빈자리 대기’를 누르면 5초마다 다시 읽어 자리가 날 때 알립니다.', care: '‘빈자리가 나면 예약까지’를 켜 두었으면 자리가 날 때 실제로 예약됩니다.' },
      { label: '다른 조건으로 찾기', at: '.ktx-bar', do: 'choose', say: '역이나 날짜를 바꾸면 지금 목록은 지워집니다. ‘조회’를 다시 누르세요.' },
      { label: '항공편 찾기', go: 'car.flight' },
      { label: '회사 차량 보기', go: 'car.home' },
    ],
    steps: [
      {
        id: 'wait', at: '#ktxNote', title: '코레일을 여는 동안 기다리세요', do: 'look',
        say: '조건을 채운 예매 화면으로 옆 탭을 옮기고 있습니다.',
        when: (d) => !d.enabled('#ktxGo'),
      },
      {
        id: 'found', at: '#ktxList .ktx-row.found .ktx-go', title: '자리가 난 열차를 누르세요', do: 'click',
        say: '어디까지 됐는지 위의 글을 먼저 읽으세요. 누르면 코레일 화면으로 갑니다.',
      },
      {
        id: 'watching', at: '#ktxList .ktx-watch[aria-pressed="true"]', title: '패널을 열어 둔 채 기다리세요', do: 'look',
        say: '자리가 나면 소리와 알림으로 알립니다. ‘대기 중’을 다시 누르면 멈춥니다.',
      },
      {
        id: 'bad', at: '#ktxSeatNote.bad', title: '붉은 글의 까닭을 읽어 보세요', do: 'look',
        say: '좌석을 읽거나 잡지 못했습니다. 열차를 누르면 코레일 화면에서 직접 볼 수 있습니다.',
      },
      {
        id: 'seats', at: '#ktxSeatNote', title: '좌석을 읽는 동안 기다리세요', do: 'look',
        say: '옆 탭의 코레일에서 읽느라 수십 초 걸리기도 합니다. 시간표는 지금 봐도 됩니다.',
        when: (d) => d.shown('#ktxList .ktx-seat-status.wait'),
      },
      {
        id: 'open', at: '#ktxList', title: '탈 열차의 줄을 누르세요', do: 'choose', among: '.ktx-go',
        say: '조건이 채워진 코레일 예매 화면이 열립니다. 좌석 선택과 결제는 거기서 직접 합니다.',
      },
      {
        id: 'watch', at: '#ktxList .ktx-watch:not(.ktx-book)[aria-pressed="false"]', title: '매진이면 ‘빈자리 대기’를 누르세요', do: 'click', optional: true,
        say: '5초마다 다시 읽어 자리가 나면 알립니다. 패널을 닫으면 멈춥니다.',
        care: '‘빈자리가 나면 예약까지’를 켜 두었으면 자리가 날 때 실제로 예약됩니다.',
      },
      {
        id: 'book', at: '#ktxList .ktx-book', title: '‘예약’으로 좌석을 잡아 둘 수 있습니다', do: 'click', optional: true,
        say: '코레일에서 결제 직전 화면까지 갑니다. 결제는 그 화면에서 직접 하세요.',
        care: '누르면 코레일에서 좌석을 실제로 예약합니다.',
      },
    ],
    qa: [
      { q: '빈자리 대기는 언제까지 하나요?', a: '열차마다 24시간, 한 번에 열 편까지입니다. 이 패널을 닫거나 조건을 바꾸면 멈춥니다.' },
      { q: '좌석이 안 나오는 열차가 있어요', a: '코레일 첫 화면에 나온 열차까지만 좌석을 읽습니다. 그 줄을 누르면 코레일 화면에서 볼 수 있습니다.' },
    ],
  },

  {
    id: 'car.ktx', mode: 'car', title: 'KTX 조회',
    about: '역과 날짜를 고르면 시간표와 남은 좌석을 보여주고 코레일 예매 화면까지 데려갑니다.',
    when: (d) => d.shown('#ktxBox'),
    enter: [KTX_VIEW],
    can: [
      { label: '말로 열차 찾기', go: 'car.ktxask' },
      { label: '출발·도착 바꾸기', at: '#ktxSwap', say: '가운데 화살표를 누르면 두 역이 서로 바뀝니다.' },
      { label: '빈자리 나면 예약까지', at: '.ktx-reserve', say: '켜 두고 찾은 열차의 ‘빈자리 대기’를 누르면 자리가 날 때 좌석을 잡습니다.', care: '자리가 나면 묻지 않고 실제로 예약됩니다. 결제는 코레일에서 직접 합니다.' },
      { label: '항공편 찾기', go: 'car.flight' },
      { label: '회사 차량 보기', go: 'car.home' },
    ],
    steps: [
      {
        id: 'wait', at: '#ktxNote', title: '시간표를 찾는 동안 기다리세요', do: 'look', say: '곧 아래에 열차가 나옵니다.',
        when: (d) => !d.enabled('#ktxGo'),
      },
      {
        id: 'none', at: '.controls', title: '날짜나 시각을 바꿔 보세요', do: 'choose', among: '#hourStart, #prevDay, #nextDay',
        say: '그 조건에 맞는 열차가 없습니다. 시작 시간을 앞당기거나 다른 날을 고르고 다시 조회하세요.',
        when: (d) => d.says('#ktxNote', /열차가 없습니다/),
        done: never,
      },
      {
        id: 'same', at: '#ktxTo', title: '도착역을 다르게 고르세요', do: 'select', eg: '서울',
        say: '출발역과 도착역이 같으면 찾을 수 없습니다.',
        when: (d) => d.value('#ktxFrom') === d.value('#ktxTo'),
      },
      {
        id: 'bad', at: '#ktxNote.bad', title: '조회하지 못한 까닭을 읽어 보세요', do: 'look',
        say: '조건을 고친 뒤 ‘조회’를 다시 누르세요.',
        when: (d) => d.value('#ktxFrom') !== d.value('#ktxTo'),
      },
      LEAVE,
      depart('왼쪽 시작 시간부터 하루 안에 떠나는 열차를 이른 것부터 열 편 보여줍니다.'),
      {
        id: 'route', at: '.ktx-bar', title: '역과 인원을 고르세요', do: 'choose', among: 'select', optional: true,
        say: '왼쪽이 출발역, 오른쪽이 도착역입니다. 지난번에 고른 것이 그대로 남아 있습니다.',
        done: (d) => d.last('.ktx-bar'),
      },
      {
        id: 'go', at: '#ktxGo', title: '‘조회’를 누르세요', do: 'click',
        say: '시간표가 먼저 나오고, 남은 좌석은 옆 탭의 코레일에서 이어서 읽습니다.',
        done: never,
      },
    ],
    qa: [
      { q: '여기서 표를 살 수 있나요?', a: '결제는 늘 코레일에서 직접 합니다. 여기서는 시간표와 남은 좌석을 보고, 고른 열차의 예매 화면까지 갑니다.' },
      { q: '코레일에 로그인해 두어야 하나요?', a: '시간표와 좌석을 보는 데에는 필요 없습니다. 예매하거나 빈자리를 잡을 때는 코레일에 로그인돼 있어야 합니다.' },
    ],
  },

  {
    id: 'car.flightlist', mode: 'car', title: '찾은 항공편',
    about: '대한항공과 에어부산에서 읽은 항공편입니다. 고르면 그 항공사의 예약 화면으로 갑니다.',
    when: (d) => d.shown('#flightTabs'),
    enter: [
      FLIGHT_VIEW,
      { id: 'find', at: '#flightGo', title: '먼저 ‘조회’를 누르세요', say: '공항과 날짜가 맞는지 보고 누르면 아래에 항공편이 나옵니다.', do: 'click', done: (d) => d.shown('#flightTabs') },
    ],
    can: [
      { label: '다른 조건으로 찾기', at: '.flight-route', do: 'choose', say: '공항이나 날짜를 바꾸면 지금 목록은 지워집니다. ‘조회’를 다시 누르세요.' },
      { label: '공식 시간표 보기', at: '#flightList .flight-schedule', say: '그 항공사의 시간표가 새 탭에 열립니다.' },
      { label: 'KTX 찾기', go: 'car.ktx' },
      { label: '회사 차량 보기', go: 'car.home' },
    ],
    steps: [
      {
        id: 'wait', at: '#flightNote', title: '항공사 화면을 읽는 동안 기다리세요', do: 'look',
        say: '두 곳을 함께 읽습니다. 한 곳에 30초 넘게 걸리기도 하고, 다 읽어야 줄을 누를 수 있습니다.',
        when: (d) => d.shown('#flightBox[aria-busy="true"]'),
      },
      {
        id: 'open', at: '#flightList .flight-rows', title: '탈 항공편의 단추를 누르세요', do: 'choose', among: '.flight-open',
        say: '‘예약 페이지’를 누르면 그 항공사의 예약 화면이 열립니다. 좌석 선택과 결제는 거기서 직접 합니다.',
      },
      {
        id: 'direct', at: '#flightList .flight-fallback', title: '항공사 화면에서 직접 확인하세요', do: 'click',
        say: '맞는 항공편이 없거나 읽지 못했습니다. 누르면 그 항공사의 예약 화면이 열립니다.',
        when: (d) => !d.shown('#flightList .flight-row'),
      },
      {
        id: 'tabs', at: '#flightTabs', title: '한 항공사만 보려면 고르세요', do: 'choose', among: '.dwr-tab', optional: true,
        say: '‘전체’는 두 항공사를 떠나는 시각 순으로 섞어 보여줍니다.',
      },
    ],
    qa: [
      { q: '항공편을 읽지 못했다고 나와요', a: '항공사 화면이 늦게 열리거나 막힌 것입니다. 잠시 뒤 ‘조회’를 다시 누르거나 ‘예약 페이지에서 확인’으로 직접 보세요.' },
    ],
  },

  {
    id: 'car.flight', mode: 'car', title: '항공권 조회',
    about: '대한항공과 에어부산의 편도 항공편을 함께 찾아 예약 화면까지 데려갑니다.',
    when: (d) => d.shown('#flightBox'),
    enter: [FLIGHT_VIEW],
    can: [
      { label: '출발·도착 바꾸기', at: '#flightSwap', say: '가운데 화살표를 누르면 두 공항이 서로 바뀝니다.' },
      { label: 'KTX 찾기', go: 'car.ktx' },
      { label: '회사 차량 보기', go: 'car.home' },
    ],
    steps: [
      {
        id: 'same', at: '#flightTo', title: '도착 공항을 다르게 고르세요', do: 'select', eg: '김포 (GMP)',
        say: '출발 공항과 도착 공항이 같으면 찾을 수 없습니다.',
        when: (d) => d.value('#flightFrom') === d.value('#flightTo'),
      },
      {
        id: 'bad', at: '#flightNote.bad', title: '조회하지 못한 까닭을 읽어 보세요', do: 'look',
        say: '조건을 고친 뒤 ‘조회’를 다시 누르세요.',
        when: (d) => d.value('#flightFrom') !== d.value('#flightTo'),
      },
      LEAVE,
      depart('고른 날짜에 이 시각부터 떠나는 항공편만 보여줍니다.'),
      {
        id: 'route', at: '.flight-route', title: '공항을 고르세요', do: 'choose', among: 'select', optional: true,
        say: '왼쪽이 출발, 오른쪽이 도착 공항입니다. 지난번에 고른 것이 그대로 남아 있습니다.',
        done: (d) => d.last('.flight-route'),
      },
      {
        id: 'go', at: '#flightGo', title: '‘조회’를 누르세요', do: 'click',
        say: '항공사 화면을 옆 탭에 열어 읽습니다. 편도·일반석·직항·성인 한 명 기준입니다.',
        done: never,
      },
    ],
    qa: [
      { q: '왕복이나 여러 명도 되나요?', a: '여기서는 편도·일반석·직항·성인 한 명으로만 찾습니다. 왕복이나 인원은 열린 항공사 예약 화면에서 바꾸세요.' },
    ],
  },

  login('car', '차량'),
  failed('car', '차량'),
  ask('car', {
    title: '말로 빈 차 찾기', eg: '내일 오후 2시부터 3시간 쓸 차량',
    say: '날짜와 시간을 아는 만큼 적으세요. 며칠을 한꺼번에 적어도 됩니다.',
    qa: ASK_QA, way: [CAR_VIEW],
  }),

  cancel('car', '차량', '다시 묻지 않고 바로 취소됩니다. 여러 날에 걸친 예약은 모든 날이 취소됩니다.', [CAR_VIEW]),

  {
    id: 'car.modify', mode: 'car', title: '예약 시간 옮기기',
    about: '현황에서 고른 차량 예약을 방금 고른 시간으로 옮기기 직전입니다.',
    when: (d) => d.shown('#modify'),
    can: [
      { label: '새 시간 다시 고르기', at: '#pickList .pk-del', say: '줄 끝의 × 를 누르고 표에서 다른 칸을 고르세요.' },
      { label: '옮기지 않기', at: '#clearPick', say: '누르면 그만둡니다. 원래 예약은 그대로 남습니다.' },
    ],
    steps: [
      busy('옮기는 동안 기다리세요', '원래 예약을 취소하고 새 시간으로 넣은 뒤 다시 읽어 확인합니다.', (d) => !d.enabled('#modify')),
      {
        id: 'place', at: '#fPlace', title: '행선지를 다시 적으세요', do: 'type', eg: '서울 사무소',
        say: '차량 목록에는 행선지가 남지 않아 다시 적어야 합니다. 되돌릴 때도 이 값을 씁니다.',
        done: (d) => d.filled('#fPlace'),
      },
      {
        id: 'go', at: inCard('#modify'), title: '‘…로 수정’을 누르세요', do: 'choose', among: '#modify',
        say: '새 시간이 맞는지 먼저 보세요. 사용목적과 동승자도 위의 칸에서 고칠 수 있습니다.',
        care: '원래 예약을 먼저 취소하고 새 시간으로 다시 넣습니다. 다시 묻지 않습니다.',
        done: never,
      },
    ],
  },

  moving('car', '차량'),

  {
    id: 'car.book', mode: 'car', title: '차량 예약 내용',
    about: '고른 시간에 행선지를 적어 차량을 예약합니다.',
    when: picked,
    enter: [CAR_VIEW, ...TO_PICK],
    can: [
      { label: '시간 늘리기', at: BESIDE, say: '고른 칸의 옆 칸을 누르면 이어집니다. 누른 채 끌어도 됩니다.' },
      { label: '고른 시간 빼기', at: '#pickList .pk-del', say: '줄 끝의 × 를 누르면 그 시간만 빠집니다.' },
      { label: '모두 지우고 다시 고르기', at: '#clearPick', say: '적어 둔 행선지는 그대로 남습니다.' },
      { label: '여러 날 빌리기', at: '#tabAttend', say: '근태 탭에서 출장을 신청하며 ‘차량 조회’를 켜면 여러 날을 한 번에 빌립니다.' },
    ],
    steps: [
      BOOKING,
      {
        id: 'purpose', at: '#fTitle', title: '사용목적을 적으세요', do: 'type', eg: '거래처 방문', optional: true,
        say: '비워도 됩니다. 시간이 더 필요하면 표에서 바로 옆 칸도 누르세요.',
        done: (d) => d.filled('#fTitle'),
      },
      {
        id: 'place', at: '#fPlace', title: '행선지를 적으세요', do: 'type', eg: '서울 사무소',
        say: '꼭 적어야 하는 칸입니다. 비워 두면 예약되지 않습니다.',
        done: (d) => d.filled('#fPlace'),
      },
      {
        id: 'passenger', at: '#fPassenger', title: '같이 타는 사람을 적으세요', do: 'type', eg: '홍길동', optional: true,
        say: '혼자 타면 비워 둡니다. 여럿이면 쉼표로 이어 적으세요.',
        done: (d) => d.filled('#fPassenger'),
      },
      TRIM,
      {
        id: 'submit', at: inCard('#submit'), title: '‘예약하기’를 누르세요', do: 'choose', among: '#submit',
        say: '고른 차량·시간과 행선지가 맞는지 먼저 보세요.',
        care: '누르면 바로 예약됩니다. 다시 묻지 않습니다.',
        done: never,
      },
    ],
    qa: [
      { q: '무엇을 꼭 적어야 하나요?', a: '행선지입니다. 사용목적과 동승자는 비워도 예약됩니다.' },
      { q: '예약이 됐는지 어떻게 아나요?', a: '넣은 뒤 사이트를 다시 읽어 확인합니다. 표 아래에 ‘…건 예약 확인됨’이 나오면 된 것입니다.' },
    ],
  },

  {
    id: 'car.home', mode: 'car', title: '차량 예약',
    about: '회사 차량의 빈 시간을 골라 예약하는 곳입니다. KTX와 항공편도 여기서 찾습니다.',
    enter: [CAR_VIEW],
    can: [
      { label: '말로 빈 차 찾기', go: 'car.ask', when: (d) => d.enabled('#askInput') },
      { label: 'KTX 찾기', go: 'car.ktx' },
      { label: '항공편 찾기', go: 'car.flight' },
      { label: '내 예약 취소하기', at: MINE, say: '노란 밑줄이 그어진 칸이 내 예약입니다. 누르면 아래에 ‘취소하기’가 나옵니다.' },
      { label: '예약 시간 옮기기', go: 'mine.home' },
      { label: '여러 날 빌리기', at: '#tabAttend', say: '근태 탭에서 출장을 신청하며 ‘차량 조회’를 켜면 여러 날을 한 번에 빌립니다.' },
    ],
    steps: [...RESULTS, DATE, WAIT, FULL, PICK, HOURS],
    qa: [
      { q: '여러 날 빌릴 수 있나요?', a: '이 표에서는 하루 안의 시간만 고릅니다. 여러 날이면 근태 탭에서 출장을 신청하며 ‘차량 조회’를 켜세요.' },
      { q: 'KTX나 항공편은 어디서 찾나요?', a: '시간 칸 옆의 기차 그림이 KTX, 비행기 그림이 항공편입니다. 자동차 그림을 누르면 차량 표로 돌아옵니다.' },
      { q: '칸이 눌리지 않아요', a: '표가 흐리면 아직 읽는 중이니 잠시 기다리세요. 회색 칸은 이미 예약된 시간이고, 누르면 누가 쓰는지 표 아래에 나옵니다.' },
    ],
  },
];

export default [...room, ...car];
