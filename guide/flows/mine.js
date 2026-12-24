// 현황 탭의 안내 — 내 예약·근태 목록과 일일 업무 카드(모니터링 · 계획 · 업무할당). 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 한 화면에 일할 곳이 둘이다. 일일 업무 카드는 마지막에 보던 탭과 접힘을 기억하므로 그 탭이 펴져 있다고 그 일을 하러 온 것은 아니다 —
// 카드를 만졌으면(또는 그리로 가자고 했으면) 카드의 안내, 아니면 목록의 안내(바탕 장면)다.

const onCard = (d, pane) => d.shown(pane) && d.last('#dwrBox');

/** 적고 있는 칸이면 그 칸, 아니면 아직 빈 첫 칸 — 적는 동안 마우스가 다음 빈 칸으로 달아나지 않게. */
const blankText = (d) => {
  const at = '#dwrPlan .dwr-day-text';
  const here = d.doc.activeElement;
  if (here?.matches?.(at)) return here;
  return d.nodes(at).find((n) => !n.disabled && !n.value.trim()) || null;
};

/** 쓴 뒤의 끝 글(dwrbox.js writeAll — "제출함 3일 · …"). */
const sent = (d) => d.says('#dwrPlan .dwr-plan-note', /제출함/);
const nothing = /다 적었습니다|적지 않은 근무일 없음/;

const BOX = { id: 'box', at: '#dwrBox > summary', title: '‘일일 업무’를 펼치세요', say: '접혀 있으면 눌러서 엽니다.', do: 'click', done: (d) => d.open('#dwrBox') };
const LOGIN = { title: '‘eclass 열기’를 눌러 로그인하세요', do: 'click', say: '로그인이 풀려 읽지 못했습니다. 로그인한 뒤에도 그대로면 머리의 새로고침을 누르세요.' };
const never = () => false;
/** 로그인 말고 다른 까닭으로 읽지 못했다. */
const failed = (d) => d.shown('#dwrMsg.error') && !d.shown('#dwrMsg [data-login]');
/** 카드가 아직 비어 있을 때 — 처음 읽는 중이거나 읽지 못했다. 그때는 표도 단추도 그려지지 않는다. */
const EMPTY = [
  {
    id: 'wait', at: '#dwrState', title: '일일 업무를 읽는 동안 기다리세요', do: 'look', done: never,
    say: 'e-Class에서 지금까지 적은 일일 업무를 가져오고 있습니다.',
    when: (d) => d.says('#dwrState', /읽는 중/),
  },
  {
    id: 'again', at: '#refresh:enabled', title: '새로고침을 누르세요', do: 'click', done: never,
    say: '일일 업무를 읽지 못했습니다. 까닭은 카드 맨 아래에 붉게 적혀 있습니다. 머리의 둥근 화살표를 누르면 다시 읽습니다.',
    when: failed,
  },
  {
    // 예약을 찾는 동안에는 새로고침이 잠긴다.
    id: 'why', at: '#dwrMsg.error', title: '읽지 못한 까닭을 보세요', do: 'look', done: never,
    say: '예약을 다 찾으면 머리의 새로고침이 풀립니다. 그때 누르면 일일 업무도 다시 읽습니다.',
    when: (d) => failed(d) && !d.enabled('#refresh'),
  },
];

export default [
  {
    id: 'mine.login', mode: 'mine', title: '로그인이 필요해요',
    about: 'e-Class 로그인이 풀려 예약과 근태를 읽지 못했습니다. 로그인하면 저절로 다시 읽습니다.',
    when: (d) => d.shown('#openLogin'),
    steps: [
      { id: 'login', at: '#openLogin', title: 'e-Class에 로그인하세요', say: '누르면 로그인 탭이 열립니다. 로그인을 마치면 이 화면이 저절로 다시 읽습니다.', do: 'click' },
    ],
  },

  {
    id: 'mine.plan', mode: 'mine', title: '일일 업무 계획',
    about: '아직 적지 않은 근무일의 일일 업무를 목표 비율에 맞춰 짜고, e-Class에 저장하거나 제출합니다.',
    when: (d) => onCard(d, '#dwrPlan'),
    enter: [
      BOX,
      { id: 'tab', at: '#dwrTabPlan', title: '‘계획’을 누르세요', say: '적지 않은 근무일마다 업무를 짜 둔 표가 나옵니다.', do: 'click', done: (d) => d.shown('#dwrPlan') },
    ],
    can: [
      { label: '하루를 빼고 쓰기', at: '#dwrPlan [data-day-key]:enabled', do: 'select', eg: '두기', say: '그 날의 업무를 ‘두기’로 고르면 그 날은 쓰지 않습니다.' },
      { label: '매일 저절로 저장하기', at: '#dwrPlan [data-auto="daily"]', say: '패널이 열려 있으면 오후 5시 이후 그날 하루를 작성중으로 저장합니다. 제출은 하지 않습니다.' },
      { label: '근태 다시 읽기', at: '#dwrPlan [data-plan="reload"]', say: '출장·휴가를 새로 올렸으면 눌러 다시 짭니다. 여기서 고친 것은 처음으로 돌아갑니다.' },
      { label: '목표 비율 정하기', go: 'mine.watch' },
      { label: 'e-Class 업무 맞추기', go: 'mine.assign' },
      { label: '내 예약·근태 보기', at: '#mineList li[data-i]', do: 'look', say: '줄을 누르면 그 날의 예약 화면이나 근태 카드로 갑니다.' },
    ],
    steps: [
      { id: 'login', at: ['#dwrPlan [data-login]', '#dwrMsg [data-login]'], ...LOGIN },
      ...EMPTY,
      {
        id: 'days', at: '#dwrPlan .dwr-plan-span', title: '근태를 읽는 동안 기다리세요', do: 'look', done: never,
        say: '출장·휴가를 보고 어느 날에 무엇을 적을지 짭니다.',
        when: (d) => d.says('#dwrPlan .dwr-plan-span', /읽는 중/),
      },
      {
        id: 'reread', at: '#dwrPlan [data-plan="reload"]:enabled', title: '근태를 다시 읽으세요', do: 'click', optional: true,
        say: '근태를 읽지 못했습니다. 까닭은 아래에 붉게 적혀 있습니다. 둥근 화살표를 누르면 다시 읽습니다.',
        when: (d) => d.shown('#dwrPlan .dwr-msg.error') && !d.shown('#dwrPlan [data-login]'),
      },
      {
        id: 'goal', at: '#dwrTabWatch', title: '먼저 ‘모니터링’에서 목표를 정하세요', do: 'click',
        say: '목표 % 가 없어 업무를 짜지 못했습니다. 업무마다 % 를 넣고 돌아오면 그 비율로 짭니다.',
        when: (d) => d.shown('#dwrPlan .dwr-plan-none'),
      },
      {
        id: 'none', at: '#dwrPlan .dwr-plan-span', title: '지금은 적을 날이 없습니다', do: 'look',
        say: '오늘까지 빠진 근무일이 없습니다. 내일 다시 열면 새 날이 짜여 있습니다.',
        when: (d) => d.says('#dwrPlan .dwr-plan-span', nothing),
      },
      {
        id: 'check', at: '#dwrPlan .dwr-days', title: '날마다 짜인 업무를 훑어보세요', do: 'look',
        say: '업무·시간·내용을 바꾸면 그 날은 그대로 두고 나머지만 다시 짭니다. ‘두기’로 고른 날은 쓰지 않습니다.',
      },
      {
        id: 'off', at: '#dwrPlan li.dwr-day-off select[data-day-key]:enabled', title: '빠진 날은 업무를 고르세요', do: 'select', optional: true,
        say: '맞는 과제를 찾지 못해 ‘두기’로 남은 날입니다. 고르지 않으면 그 날은 쓰지 않습니다.',
      },
      {
        id: 'text', at: blankText, title: '업무내용을 적으세요', do: 'type', eg: '설계 검토 회의, 시험 자료 정리',
        say: '비어 있는 날입니다. 그날 한 일을 한 줄로 적고 Enter를 누르세요. 빈 날은 저장도 제출도 되지 않습니다.',
      },
      {
        id: 'save', at: '#dwrPlan [data-plan="save"]', title: '저장 아이콘을 누르세요', do: 'click', optional: true,
        say: 'e-Class에 작성중으로 담아 둡니다. 나중에 여기서 그대로 제출할 수 있습니다.',
      },
      {
        id: 'submit', at: '#dwrPlan [data-plan="submit"]:not(.armed)', title: '종이비행기 아이콘을 누르세요', do: 'click',
        say: '한 번 누르면 색만 바뀝니다. 4초 안에 한 번 더 눌러야 제출됩니다.',
        done: sent,
      },
      {
        id: 'confirm', at: '#dwrPlan .dwr-send.armed', title: '한 번 더 누르면 제출됩니다', do: 'click',
        say: '짜 둔 날이 모두 나갑니다. 그만두려면 4초만 기다리세요.',
        care: '지금 누르면 e-Class로 실제 제출됩니다.',
        done: sent,
      },
    ],
    qa: [
      { q: '출장 간 날은 어떻게 짜이나요?', a: '근태에서 읽어 그 출장의 과제로 맞춥니다. 맞는 과제를 찾지 못한 날은 ‘두기’로 남으니 직접 고르세요.' },
      { q: '일일 업무가 하나도 안 짜여요', a: '모니터링의 목표 칸에 % 가 있어야 짭니다. 업무할당 탭에 붉은 줄이 있으면 e-Class 업무도 골라 주세요.' },
    ],
  },

  {
    id: 'mine.assign', mode: 'mine', title: '업무할당',
    about: '여기 업무 줄마다 e-Class의 어느 업무로 적을지 맞추고, 과제가 아닌 업무를 더하거나 뺍니다.',
    when: (d) => onCard(d, '#dwrAssign'),
    enter: [
      BOX,
      { id: 'tab', at: '#dwrTabAssign', title: '‘업무할당’을 누르세요', say: '옆의 숫자는 아직 맞는 업무가 없는 줄의 수입니다.', do: 'click', done: (d) => d.shown('#dwrAssign') },
    ],
    can: [
      { label: '더한 업무 빼기', at: '#dwrAssign [data-del]', say: '줄 끝의 × 를 누르면 그 업무가 목록과 계획에서 빠집니다.' },
      { label: '업무 목록 다시 읽기', at: '#dwrAssign [data-assign="reload"]', say: 'e-Class에 새 업무가 생겼으면 누르세요.' },
      { label: '일일 업무 짜기', go: 'mine.plan' },
      { label: '목표 비율 정하기', go: 'mine.watch' },
    ],
    steps: [
      { id: 'login', at: ['#dwrAssign [data-login]', '#dwrMsg [data-login]'], ...LOGIN },
      ...EMPTY,
      {
        id: 'works', at: '#dwrAssign .dwr-plan-span', title: '업무 목록을 읽는 동안 기다리세요', do: 'look', done: never,
        say: 'e-Class에 있는 내 업무를 가져오고 있습니다.',
        when: (d) => d.says('#dwrAssign .dwr-plan-span', /읽는 중/),
      },
      {
        id: 'reread', at: '#dwrAssign [data-assign="reload"]:enabled', title: '업무 목록을 다시 읽으세요', do: 'click', optional: true,
        say: 'e-Class 업무 목록을 읽지 못했습니다. 둥근 화살표를 누르면 다시 읽습니다.',
        when: (d) => d.shown('#dwrAssign .dwr-msg.error') && !d.shown('#dwrAssign [data-login]'),
      },
      {
        id: 'link', at: '#dwrAssign .dwr-link-none select:enabled', title: '맞는 e-Class 업무를 고르세요', do: 'select',
        say: '붉은 줄은 짝이 없어 계획에서 빠집니다. 고르면 그 업무 이름으로 적습니다.',
        when: (d) => !d.filled('#dwrNewName'),   // 더할 업무를 적고 있으면 그것부터 마친다
      },
      {
        id: 'name', at: '#dwrNewName', title: '더할 업무가 있으면 이름을 적으세요', do: 'type', eg: '표준화 지원', optional: true,
        say: '과제가 아닌 업무입니다. e-Class 업무명에 들어 있는 말로 적으면 저절로 이어집니다.',
        done: (d) => d.filled('#dwrNewName'),
      },
      {
        id: 'rate', at: '#dwrNewRate', title: '목표 % 를 적으세요', do: 'type', eg: '20',
        say: '전체 업무 시간 가운데 이 업무에 쓸 비율입니다.',
        when: (d) => d.filled('#dwrNewName'),
        done: (d) => d.filled('#dwrNewRate'),
      },
      {
        id: 'add', at: '#dwrAssign .dwr-adding [data-save]', title: '✓ 를 눌러 더하세요', do: 'click',
        say: 'Enter를 눌러도 됩니다. 모니터링과 계획에 줄이 하나 생깁니다.',
        when: (d) => d.filled('#dwrNewName'),
      },
      {
        id: 'plan', at: '#dwrTabPlan', title: '‘계획’에서 일일 업무를 짜세요', do: 'click', optional: true,
        say: '여기서 맞춘 업무로 아직 적지 않은 날을 짜 두었습니다. 확인하고 저장하거나 제출하면 됩니다.',
        when: (d) => !d.filled('#dwrNewName') && !d.shown('#dwrAssign .dwr-link-none select:enabled'),
      },
    ],
    qa: [
      { q: '업무할당 옆의 숫자는 뭔가요?', a: '맞는 e-Class 업무를 아직 찾지 못한 줄의 수입니다. 그 줄은 골라 줄 때까지 계획에 들어가지 않습니다.' },
    ],
  },

  {
    id: 'mine.watch', mode: 'mine', title: '업무 비율',
    about: '업무마다 실제로 쓴 시간의 비율을 참여율·목표와 견주고, 계획을 짤 목표 % 를 정합니다.',
    when: (d) => onCard(d, '#dwrWatch'),
    enter: [
      BOX,
      { id: 'tab', at: '#dwrTabWatch', title: '‘모니터링’을 누르세요', say: '업무마다 실제 비율과 목표를 견주는 표가 나옵니다.', do: 'click', done: (d) => d.shown('#dwrWatch') },
    ],
    can: [
      { label: '기간 바꿔 보기', at: '#dwrRanges', do: 'choose', say: '올해·한 달·7일 가운데 고른 동안의 비율로 다시 셉니다.' },
      { label: '업무 줄 더하기', go: 'mine.assign' },
      { label: 'e-Class에서 직접 적기', at: '#dwrWrite', say: '연필 아이콘입니다. e-Class의 일일 업무 작성 화면이 열립니다.' },
    ],
    steps: [
      { id: 'login', at: '#dwrMsg [data-login]', ...LOGIN },
      ...EMPTY,
      {
        // 그 기간에 적은 것이 없으면 과제 줄이 서지 않아 목표를 넣을 칸이 없다.
        id: 'range', at: '#dwrRanges [data-range="year"]', title: '기간을 ‘올해’로 바꿔 보세요', do: 'click',
        say: '이 기간에는 적은 업무가 없어 목표를 넣을 줄이 없습니다.',
        when: (d) => d.shown('#dwrTop .dwr-none') && !d.shown('#dwrTop .dwr-rate') && !d.on('#dwrRanges [data-range="year"]'),
      },
      {
        id: 'none', at: '#dwrTabAssign', title: '‘업무할당’에서 업무를 더하세요', do: 'click', done: never,
        say: '올해 적은 일일 업무가 없어 목표를 넣을 줄이 없습니다. 업무를 % 와 함께 더하면 줄이 생깁니다.',
        when: (d) => d.shown('#dwrTop .dwr-none') && !d.shown('#dwrTop .dwr-rate') && d.on('#dwrRanges [data-range="year"]'),
      },
      {
        id: 'goal', at: '#dwrTop .dwr-rate', title: '업무마다 목표 % 를 적으세요', do: 'type', eg: '30', optional: true,
        say: '막대가 실제 비율이고 회색 금은 참여율, 노란 금은 여기 적는 목표입니다. 계획을 짤 때 이 비율을 씁니다.',
        done: (d) => d.nodes('#dwrTop .dwr-rate').some((n) => Number(n.value) > 0 && n.id !== 'dwrNewRate'),
      },
      {
        id: 'plan', at: '#dwrTabPlan', title: '‘계획’에서 일일 업무를 짜세요', do: 'click', optional: true,
        say: '아직 적지 않은 날을 목표에 맞춰 짜 두었습니다. 확인하고 저장하거나 제출하면 됩니다.',
      },
    ],
    qa: [
      { q: '업무 비율의 막대와 금은 무슨 뜻인가요?', a: '막대는 그 기간에 실제로 쓴 비율입니다. 회색 금은 과제 참여율, 노란 금은 직접 적은 목표입니다.' },
    ],
  },

  {
    id: 'mine.home', mode: 'mine', title: '현황',
    about: '내 회의실·차량 예약과 근태를 날짜순으로 보고, 일일 업무를 짜서 제출하는 곳입니다.',
    can: [
      { label: '예약 시간 바꾸기', at: '#mineList .mi-edit', say: '그 날의 표가 열립니다. 새 시간을 고른 뒤 ‘…로 수정’을 누르면 바뀝니다.' },
      { label: '예약 취소하기', at: '#mineList .mi-cancel:enabled', say: '그 줄의 예약 하나를 무릅니다.', care: '다시 묻지 않고 바로 취소됩니다.' },
      { label: '일일 업무 적고 제출하기', go: 'mine.plan' },
      { label: '보는 기간 바꾸기', at: '#spanDays', do: 'select', eg: '14일', say: '위에서 고른 날부터 7일·14일·21일·한 달 가운데 고릅니다.' },
      { label: '새로 예약하기', go: 'room.home' },
      { label: '근태 신청하기', go: 'attend.home' },
    ],
    steps: [
      {
        id: 'wait', at: '#status', title: '예약과 근태를 찾는 동안 기다리세요', do: 'look', done: never,
        say: '날마다 회의실·차량 예약을 훑고 HR의 근태를 읽습니다. 찾는 대로 목록에 담깁니다.',
        when: (d) => d.shown('#mineWrap[aria-busy="true"]') && !d.shown('#mineList li[data-i]'),
      },
      {
        id: 'unread', at: '#refresh:enabled', title: '새로고침을 누르세요', do: 'click', optional: true,
        say: '읽지 못한 것이 있습니다. 무엇인지는 목록 아래에 붉게 적혀 있습니다. 머리의 둥근 화살표를 누르면 다시 읽습니다.',
        when: (d) => d.says('#status.error', /읽지 못했습니다/),
      },
      {
        id: 'empty', at: '#mineEmpty', title: '확인된 예약·근태가 없습니다', do: 'look',
        say: '있어야 할 예약이 빠졌으면 설정 → 일반의 ‘내 이름’이 예약자 이름과 같은지 보고, 머리의 새로고침을 누르세요.',
        when: (d) => d.shown('#mineWrap[aria-busy="false"]'),   // 읽는 동안에도 첫 줄이 담기기 전에는 이 글이 보인다
      },
      {
        id: 'rows', at: '#mineList li[data-i]', title: '내 예약과 근태를 확인하세요', do: 'look',
        say: '줄을 누르면 그 날의 예약 화면이나 근태 카드로 갑니다. 예약 줄의 끝에는 ‘수정’과 ‘취소’가 있습니다.',
      },
      {
        id: 'plan', at: ['#dwrTabPlan', '#dwrBox > summary'], title: '밀린 일일 업무도 여기서 적으세요', do: 'click', optional: true,
        say: '‘일일 업무’의 ‘계획’에 아직 적지 않은 날이 짜여 있습니다. 확인하고 저장하거나 제출하면 됩니다.',
      },
    ],
    qa: [
      { q: '내 예약인데 목록에 없어요', a: '설정 → 일반의 ‘내 이름’이 예약자 이름과 같은지 보세요. 기간을 늘리거나 머리의 새로고침을 누르면 다시 읽습니다.' },
      { q: '예약의 취소 단추가 눌리지 않아요', a: '사이트에서 삭제 정보를 찾지 못한 예약입니다. e-Class에서 직접 취소해 주세요.' },
      { q: '출장·휴가도 현황에서 취소하나요?', a: '아니요. 그 줄을 누르면 근태 탭의 카드가 열리고, 고치기와 취소는 거기서 합니다.' },
    ],
  },
];
