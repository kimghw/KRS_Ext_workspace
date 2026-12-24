// R&D 탭의 안내 — 과제 더하기 · 과제 정보 · 예산(rERP·회계) · 참여인력 · 연구개발 계획 · 진행 기록 · 변경 및 이력 · R&D 설정. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 과제 하나의 화면은 접히는 칸이 위에서 아래로 늘어선 것이라 여럿을 펴 둔 채 오간다 — 마지막에 만진 칸(d.last)의 안내가 서고, 과제·차년도를 만지면 바탕이다.
// 과제 더하기 카드와 과제 정보 폼은 그 칸들을 모두 가리므로 보이기만 하면 그 안내다. 설정(Plus)의 공유는 settings.js 에 있다.

/** 보고 있는 과제와 차년도 — 바꾸면 처음부터 안내한다. */
const which = (d) => [d.first('#rdProjects [data-proj].active')?.dataset.proj, d.first('#rdYears .rd-year.active')?.dataset.year].join(':');

/** 적고 있는 칸이면 그 칸, 아니면 아직 빈 첫 칸 — 적는 동안 마우스가 다음 빈 칸으로 달아나지 않게. */
const blankIn = (d, at) => {
  const here = d.doc.activeElement;
  if (here?.matches?.(at) && !here.readOnly) return here;
  return d.nodes(at).find((n) => !n.disabled && !n.readOnly && !n.value.trim()) || null;
};
/** 예산 표의 칸에 들어가 있는가 — 그동안은 표 밖의 일을 가리키지 않는다. */
const inBudget = (d) => !!d.doc.activeElement?.matches?.('#rdBudget input');
/** 그 칸들 가운데 하나라도 적었는가 — 쓰지 않는 비목은 비워 두므로 다 채우기를 기다리지 않는다. */
const written = (d, at) => d.nodes(at).some((n) => n.value.trim());

const STOP = '그만두려면 3초만 기다리세요. 단추가 원래대로 돌아갑니다.';

/** 더하기 카드·과제 정보 폼·빈 차년도에 가려 있으면 과제 화면부터 — 칸으로 가는 길의 앞머리. */
const BACK = [
  {
    id: 'shut', at: '#rdgAddClose', title: '과제 더하기를 닫으세요', do: 'click', say: '오른쪽 위의 ×를 누르면 보던 과제로 돌아갑니다.',
    when: (d) => d.shown('#rdProjects [data-proj]'), done: (d) => !d.shown('#rdgAdd'),
  },
  {
    id: 'cancel', at: '#rdFCancel', title: '과제 정보 칸을 닫으세요', do: 'click', say: '‘취소’를 누르면 적던 것은 저장하지 않고 보던 과제로 돌아갑니다.',
    when: (d) => d.shown('#rdProjects [data-proj]'), done: (d) => !d.shown('#rdForm'),
  },
  { id: 'first', at: '#rdEmptyAdd', title: '과제부터 하나 더하세요', do: 'click', say: '과제가 있어야 예산과 기록 칸이 나옵니다.', done: (d) => !d.shown('#rdEmpty') },
];
/** 빈 차년도(점선)에서 칸이 있는 차년도로 — ‘올해’ 는 오늘이 든 차년도에만 붙어, 끝난 과제나 시작 전 과제에는 없는 글자다. */
const YEAR = { id: 'year', at: '#rdYears .rd-year.now', title: '점선이 아닌 차년도를 누르세요', do: 'click', say: '지금 보는 차년도는 비어 있어 예산과 기록 칸이 없습니다.', done: (d) => !d.shown('#rdYearEmpty') };

/** 뽑힌 것이 있는가 — 꼴이 아닌 답이 와도 원문 칸이 열려 ‘넣기’ 는 켜진다. 뽑힌 과제명이 보여야 뽑힌 것이다. */
const drawn = (d) => d.says('#rdgAdd .rdg-meta', /과제명/);

/** 더하기 카드에서 있던 과제를 골라 두었는가 — 달력 아이콘이나 빈 차년도에서 열면 그 과제가 골라져 있다. */
const intoOld = (d) => d.on('#rdgProjects .rdg-proj:not(.rdg-proj-new)');

/** 적은 별칭을 이미 쓰는 과제가 있는가 — 과제 단추의 글이 그 과제의 별칭이다. 패널처럼 띄어쓰기와 대소문자는 가리지 않는다. */
const bare = (s) => String(s || '').replace(/\s/g, '').toLowerCase();
const taken = (d, at) => {
  const mine = bare(d.value(at));
  return !!mine && d.nodes('#rdProjects [data-proj]:not(.active)').some((n) => bare(n.textContent) === mine);
};
/** 겹친 별칭이면 저장·넣기를 거듭 눌러도 되돌아올 뿐이다 — 별칭 칸의 단계 앞에 두어 그 칸부터 고치게 한다(적는 동안은 뒤의 단계가 붙든다). */
const OTHER_ALIAS = (at) => ({
  id: 'taken', at, title: '다른 별칭으로 바꾸세요', do: 'type', eg: '케이블 진단 2차',
  say: '같은 별칭의 과제가 이미 있어 이대로는 저장되지 않습니다. 띄어쓰기만 다른 것도 같은 별칭으로 봅니다.',
  when: (d) => taken(d, at), done: () => false,
});

/** 계획서 YAML 이 방금 들어갔는가 — 상태 줄의 글이 넣은 파일의 종류로 시작한다. 못 읽었으면(.error) 아니다. */
const loaded = (d) => d.says('#rdStatus:not(.error)', /^(연구개발계획서 스냅샷|개정 레지스트리|예산 이력|참여연구원 이력)/);

/** YAML 칸에 넣은 것이 안 들어갔는가 — 끌어다 놓은 것은 누름이 없으므로 상태 줄의 글만 본다. */
const refused = (d) => d.says('#rdStatus.error', /YAML/);

/** 공유를 켜 두었는가 — ‘R&D 설정’ 줄의 형편("rERP 켬 · 공유 꺼짐")으로 안다. */
const shared = (d) => !d.says('#rdSetState', /공유 꺼짐/);

/** 더하기 카드를 여는 길. */
const ADD = [
  {
    id: 'full', at: '#rdProjects [data-add]:disabled', title: '안 쓰는 과제부터 하나 지우세요', do: 'look', done: (d) => d.shown('#rdgAdd'),
    say: '과제는 열 개까지라 ＋가 잠겨 있습니다. 지울 과제를 고르고 이름 옆의 연필 → ‘과제 지우기’를 누르세요.',
  },
  { id: 'plus', at: '#rdProjects [data-add]', title: '과제 줄 끝의 ＋를 누르세요', do: 'click', say: '과제 단추가 늘어선 줄의 맨 끝에 있습니다.', done: (d) => d.shown('#rdgAdd') },
  { id: 'cancel', at: '#rdFCancel', title: '과제 정보 칸을 닫으세요', do: 'click', say: '‘취소’를 누르면 문서를 넣는 길로 갈 수 있습니다.', done: (d) => !d.shown('#rdForm') },
  { id: 'first', at: '#rdEmptyAdd', title: '‘과제 더하기’를 누르세요', do: 'click', say: '문서를 넣거나 손으로 적는 카드가 열립니다.', done: (d) => d.shown('#rdgAdd') },
];

/** 변경 및 이력에서 방금 하나를 마쳤는가 — 이력을 손으로 적었거나 고친 것을 반영했으면, 빈 칸을 또 채우라고 하지 않는다. */
const recorded = (d) => d.last('#rdChAdd') || d.says('#rdgReviseMsg', /반영했습니다/);

/** 고친 결과에 바뀐 값이 하나도 없는가 — 글이 또렷하지 않으면 Claude 가 아무것도 바꾸지 않은 채 돌려준다. */
const unchanged = (d) => d.says('#rdgDiff', /바뀐 값이 없습니다/);

/** 이력의 ‘지우기’를 한 번 눌렀을 때 — 적는 칸이나 고친 결과가 펴져 있어도 이것부터다. */
const SURE_CHANGE = {
  id: 'sure', at: '#rdChanges .armed', title: '정말 지우려면 한 번 더 누르세요', do: 'click', done: () => false,
  say: STOP, care: '이 이력이 지워지고 되돌릴 수 없습니다.',
};

const CHANGE_BOX = { id: 'open', at: '#rdChangeBox > summary', title: '‘변경 및 이력 관리’를 펼치세요', do: 'click', say: '바뀐 내용을 반영하고 이력을 남기는 칸입니다.', done: (d) => d.open('#rdChangeBox') };
const NEXT_LOG = {
  id: 'next', at: '#rdLogBox > summary', title: '이어서 ‘진행 기록’을 펼치세요', do: 'click',
  say: '시험·회의·산출물처럼 한 일을 날짜와 함께 남기는 칸입니다.',
  done: (d) => d.open('#rdLogBox'),
};
const NEXT_STAFF = {
  id: 'next', at: '#rdRosterBox > summary', title: '이어서 ‘참여인력’을 펼치세요', do: 'click',
  say: '참여연구자를 보고, 공문에 참조로 넣을 행정 담당을 적는 칸입니다.',
  done: (d) => d.open('#rdRosterBox'),
};

/** 그 칸을 폈거나 방금 보고 접었는가 — 바탕이 가리킨 칸을 열어 보고 그냥 접었을 때 또 열라고 하지 않는다. after 는 그 뒤의 칸들로, 거기까지 간 사람에게도 지난 것이다. */
const seen = (d, box, after) => d.open(box) || d.last(after ? `${box}, ${after}` : box);

/** 예산 칸의 단계 — 바탕에서도 같은 차례로 가리키고, 표를 만지면 ‘예산 적기’ 가 이어받는다. */
const PLAN_MONEY = {
  id: 'plan', at: (d) => blankIn(d, '#rdBudget input[data-k="plan"]') || d.first('#rdBudget input[data-k="plan"]'), title: '비목마다 계획 금액을 적으세요', do: 'type', eg: '30,000',
  say: '천원 단위입니다. 1.5억이나 150만처럼 적어도 바꿔 줍니다. 쓰지 않는 비목은 비워 두세요.',
  done: (d) => written(d, '#rdBudget input[data-k="plan"]'),
};
const LINK_ERP = {
  id: 'erp', at: '#rdErp > summary', title: '‘rERP 집행내역’을 펼쳐 이으세요', do: 'click', optional: true,
  say: 'rERP 과제를 이어 두면 집행 금액이 승인액으로 저절로 채워집니다. 손으로 적은 집행은 그 금액으로 바뀝니다.',
  when: (d) => d.says('#rdErpState', /잇지 않음/), done: (d) => seen(d, '#rdErp', '#rdRosterBox, #rdPlanBox, #rdLogBox, #rdChangeBox'),
};
const USED_MONEY = {
  id: 'used', at: (d) => blankIn(d, '#rdBudget input[data-k="used"]') || d.nodes('#rdBudget input[data-k="used"]').find((n) => !n.readOnly) || null, title: '지금까지 쓴 금액을 적으세요', do: 'type', eg: '4,500', optional: true,
  say: '계획 옆의 집행 칸입니다. 잔액과 집행률은 저절로 셉니다.',
  done: (d) => written(d, '#rdBudget input[data-k="used"]'),
};
const WHY_CHANGED = {
  id: 'change', at: '#rdChangeBox > summary', title: '바뀐 까닭을 적어 두세요', do: 'click',
  say: '저절로 남은 이력에 사유가 비어 있습니다. ‘변경 및 이력 관리’를 펼치면 줄마다 적는 칸이 있습니다.',
  when: (d) => d.says('#rdChangeState', /사유 없음/), done: (d) => seen(d, '#rdChangeBox'),
};

export default [
  {
    id: 'rnd.set', mode: 'rnd', title: 'R&D 설정',
    about: '예산 칸에 무엇을 보일지 고르고, 계획서 파일을 넣거나 과제 자료를 함께 쓰도록 정합니다.',
    // 계획서를 방금 넣어 과제가 섰으면 설정을 볼 때가 아니다 — 들어간 과제(바탕)로 넘긴다.
    when: (d) => d.open('#rdSetBox') && d.last('#rdSetBox, #rdHeadSet') && !(d.last('#rdIntake') && d.shown('#rdBody') && loaded(d)),
    enter: [
      { id: 'open', at: '#rdSetBox > summary', title: '‘R&D 설정’을 펼치세요', do: 'click', say: '탭의 맨 아래에 있습니다.', done: (d) => d.open('#rdSetBox') },
    ],
    can: [
      { label: '안 쓰는 비목 숨기기', at: '#rdItems', do: 'choose', say: '끈 비목은 예산 칸의 줄에서만 숨고 합계와 복사에는 그대로 듭니다.' },
      { label: 'rERP 조회 켜고 끄기', at: '#rdErpOn', say: '끄면 rERP를 부르지 않고 집행 금액을 손으로 적습니다.' },
      { label: '과제 자료 공유하기', go: 'settings.plus' },
      { label: '스킬 묶음 받기', at: '#rdSkillBox > summary', say: 'Claude Code로 계획서에서 YAML과 이력을 뽑을 때 쓰는 묶음입니다. 펼치면 저장 단추가 있습니다.' },
    ],
    steps: [
      {
        id: 'why', at: '#rdStatus.error', title: '못 넣은 까닭을 보세요', do: 'look',
        say: '여기에는 계획서 YAML만 들어갑니다. 사업계획서는 과제 줄 끝의 ＋(과제가 없으면 ‘과제 더하기’)를 눌러 나오는 카드에 넣으세요.',
        when: refused,
      },
      {
        id: 'retry', at: '#rdIntake .rd-drop', title: '맞는 YAML 파일을 다시 넣으세요', do: 'drop', done: () => false,
        say: '끌어다 놓거나 눌러서 고릅니다. 넣지 않으려면 ‘R&D 설정’을 눌러 접으세요.',
        when: refused,
      },
      {
        id: 'yaml', at: '#rdIntake .rd-drop', title: '계획서 YAML 파일을 넣으세요', do: 'drop', done: () => false,
        say: '끌어다 놓거나 눌러서 고릅니다. 넣으면 그 과제와 차년도가 바로 서고 예산·참여인력이 채워집니다.',
        when: (d) => d.shown('#rdEmpty') || d.shown('#rdYearEmpty'),
      },
      {
        id: 'erp', at: '#rdErpOn', title: 'rERP 집행내역을 볼지 정하세요', do: 'click', optional: true,
        say: '켜 두면 예산 칸에 잔액과 집행비율이 나옵니다. 끄면 집행 금액을 손으로 적습니다.',
      },
      {
        id: 'items', at: '#rdItems', title: '예산에 보일 비목을 고르세요', do: 'choose', among: 'label', optional: true,
        say: '끈 비목은 줄만 숨고 합계에는 그대로 듭니다. 모든 과제에 같이 적용됩니다.',
      },
      {
        id: 'share', at: '#rdShareGo', title: '함께 보려면 ‘공유 (Plus)’를 누르세요', do: 'click', optional: true,
        say: '공유 폴더와 공유할 과제를 고르는 설정 화면으로 넘어갑니다.',
      },
      {
        id: 'again', at: '#rdIntake .rd-drop', title: '바뀐 계획서가 있으면 넣으세요', do: 'drop', optional: true,
        say: '계획서 YAML을 받습니다. 같은 차년도를 다시 넣으면 달라진 것이 변경이력으로 남습니다.',
        when: (d) => !d.shown('#rdEmpty') && !d.shown('#rdYearEmpty'),
      },
      {
        id: 'close', at: '#rdSetBox > summary', title: '다 정했으면 설정을 접으세요', do: 'click', done: () => false,
        say: '바꾼 것은 그 자리에서 저장됐습니다. ‘R&D 설정’을 누르면 접힙니다.',
      },
    ],
    qa: [
      { q: '숨긴 비목은 합계에서도 빠지나요?', a: '아니요. 예산 칸의 줄만 숨고 합계·표 복사·요약에는 그대로 들어갑니다. 숨긴 비목은 합계 위에 한 줄로 알려 줍니다.' },
      { q: 'R&D 설정은 과제마다 따로인가요?', a: '아니요. 여기서 고른 것은 모든 과제와 차년도에 같이 적용됩니다.' },
    ],
  },

  {
    id: 'rnd.addWait', mode: 'rnd', title: '문서 읽는 중',
    about: '넣은 문서에서 과제명·예산·참여인력·계획을 뽑고 있습니다.',
    when: (d) => d.shown('#rdgAdd[aria-busy="true"]'),
    can: [
      { label: '그만두기', at: '#rdgAddClose', say: '오른쪽 위의 ×입니다. 뽑던 것은 버려지고 과제에는 아무것도 들어가지 않습니다.' },
    ],
    steps: [
      {
        id: 'wait', at: '#rdgAddMsg', title: '끝날 때까지 기다리세요', do: 'look', done: () => false,
        say: '긴 문서는 몇 분 걸립니다. 끝나면 뽑은 내용이 아래에 나옵니다. 그 전에 위의 과제 단추를 누르면 뽑던 것이 버려집니다.',
      },
    ],
    qa: [
      { q: '기다리는 동안 패널을 닫아도 되나요?', a: '닫으면 뽑던 것이 사라져 처음부터 다시 넣어야 합니다. 패널을 열어 둔 채 다른 탭을 보는 것은 괜찮습니다.' },
    ],
  },

  {
    id: 'rnd.addCheck', mode: 'rnd', title: '뽑은 내용 확인',
    about: '문서에서 뽑은 과제와 예산입니다. 맞는지 보고 넣어야 과제에 들어갑니다.',
    when: (d) => d.shown('#rdgPreview'),
    enter: [
      ...ADD,
      { id: 'drop', at: '#rdgAdd .rdg-drop', title: '사업계획서를 넣고 기다리세요', do: 'drop', say: '다 읽으면 확인할 내용이 아래에 나옵니다.', done: (d) => d.shown('#rdgPreview') },
    ],
    can: [
      { label: 'YAML 원문 고치기', at: '#rdgAdd .rdg-yaml > summary', say: '펼치면 뽑은 글이 그대로 나옵니다. 틀린 값만 고친 뒤 넣으세요.' },
      { label: '파일로 저장해 두기', at: '#rdgSave', say: '뽑은 내용을 YAML 파일로 받습니다. 여러 차년도면 하나로 묶어 받습니다.' },
      { label: '차년도 바꿔 다시 뽑기', at: '#rdgStage', do: 'choose', say: '숫자는 여러 개가 함께 켜지니 안 뽑을 것은 한 번 더 눌러 끄고, 아래의 ‘다시 뽑기’를 누르세요. 문서는 다시 넣지 않아도 됩니다.' },
      { label: '넣지 않고 닫기', at: '#rdgCancel', say: '뽑은 것을 버리고 카드를 닫습니다. 과제에는 아무것도 들어가지 않습니다.' },
    ],
    steps: [
      {
        id: 'why', at: '#rdgAddMsg.error', title: '안 된 까닭부터 보세요', do: 'look',
        say: '별칭이 비었거나 겹쳤다고 하면 별칭만 고치면 됩니다. 뽑지 못했으면 다시 뽑거나 다른 문서를 넣으세요.',
      },
      {
        id: 'retry', at: '#rdgRetry', title: '‘다시 뽑기’를 누르세요', do: 'click', done: () => false,
        say: '넣어 둔 문서로 다시 합니다. 차년도를 바꾸려면 위에서 먼저 고르세요.',
        when: (d) => d.enabled('#rdgRetry') && !drawn(d),
      },
      {
        id: 'year', at: '#rdgAdd .rdg-year.fail [data-rdg-year-redo]', title: '못 뽑은 차년도만 다시 뽑으세요', do: 'click', optional: true, done: () => false,
        say: '줄 끝의 ‘다시 뽑기’는 그 차년도만 다시 합니다. 그냥 넣으면 뽑힌 차년도만 들어갑니다.',
        when: drawn,
      },
      {
        id: 'look', at: '#rdgAdd .rdg-meta', title: '뽑은 내용이 맞는지 보세요', do: 'look',
        say: '과제명·차년도·비목별 예산을 문서와 견주고 ‘넣을 곳’이 맞는지 보세요. ‘경고’ 줄이 있으면 그것부터 읽으세요.',
        when: drawn,
      },
      OTHER_ALIAS('#rdgAlias:read-write'),
      {
        id: 'alias', at: '#rdgAlias:read-write', title: '과제의 별칭을 적으세요', do: 'type', eg: '케이블 진단',
        say: '과제 단추에 긴 과제명 대신 보일 짧은 이름입니다. 다른 과제와 겹치면 들어가지 않습니다.',
        done: (d) => d.filled('#rdgAlias'),
      },
      {
        id: 'apply', at: '#rdgApply', title: '맞으면 ‘넣기’를 누르세요', do: 'click', done: () => false,
        say: '예산·참여인력·계획이 그 차년도로 들어가고 과제 화면으로 넘어갑니다.',
        when: (d) => d.enabled('#rdgApply'),
      },
    ],
    qa: [
      { q: '뽑은 금액이 문서와 달라요', a: '‘YAML 원문 보기/고치기’를 펼쳐 그 값만 고친 뒤 넣으세요. 넣고 나서 예산 칸에서 고쳐도 됩니다.' },
      { q: '있던 과제에 다시 넣으면 적어 둔 것이 지워지나요?', a: '예산·참여인력·계획은 새 내용으로 바뀌고 달라진 것이 변경이력에 남습니다. 손으로 적은 진행 기록은 그대로입니다.' },
    ],
  },

  {
    id: 'rnd.add', mode: 'rnd', title: '과제 더하기',
    about: '사업계획서에서 예산과 인력을 뽑거나, 계획서 YAML을 넣거나, 손으로 적어 과제를 더합니다.',
    when: (d) => d.shown('#rdgAdd'),
    enter: [
      ...ADD,
      { id: 'clear', at: '#rdgCancel', title: '뽑아 둔 것부터 넣거나 닫으세요', do: 'click', say: '‘넣기’로 과제에 넣거나 ‘취소’로 닫으면 새 문서를 넣을 수 있습니다.', done: (d) => !d.shown('#rdgPreview') },
    ],
    can: [
      { label: '사업계획서에서 뽑기', at: '#rdgAdd .rdg-drop', do: 'drop', say: '차년도를 고른 뒤 문서를 넣으면 과제명·비목별 예산·참여인력·계획을 뽑아 보여 줍니다.' },
      { label: 'YAML 파일 넣기', at: '#rdgAdd .rdg-drop', do: 'drop', say: '같은 자리에 넣습니다. 기다리지 않고 바로 과제에 들어갑니다.' },
      { label: '손으로 적기', go: 'rnd.form', when: (d) => !intoOld(d) },
      { label: 'Claude 연결하기', go: 'settings.llm' },
    ],
    steps: [
      {
        id: 'why', at: '#rdgAddMsg.error', title: '안 된 까닭을 보세요', do: 'look',
        say: 'Claude 연결이 필요하다고 하면 설정 → LLM에서 먼저 이으세요. 못 읽는 파일이면 PDF로 바꿔 넣으세요.',
      },
      {
        id: 'project', at: '#rdgProjects', title: '어느 과제에 넣을지 고르세요', do: 'choose', among: '.rdg-proj', best: '.rdg-proj-new', optional: true,
        say: '처음 더하는 과제면 ‘새 과제’ 그대로 두세요. 하던 과제의 다음 차년도면 그 과제를 누릅니다.',
        when: (d) => d.on('#rdgProjects .rdg-proj-new'),   // 골라 둔 ‘새 과제’를 그대로 눌러도 넘어가게 done 은 두지 않는다
      },
      {
        id: 'stage', at: '#rdgStage', title: '뽑을 차년도를 고르세요', do: 'choose', among: '.rdg-stage-btn', best: '.rdg-stage-btn:first-child', optional: true,
        say: '‘자동’은 오늘이 든 차년도입니다. 숫자는 여러 개, ‘모두’는 처음부터 끝까지 차례로 뽑습니다.',
        when: (d) => d.on('#rdgStage .rdg-stage-btn:first-child'),
      },
      {
        id: 'years', at: '#rdgStage', title: '채울 차년도만 켜져 있는지 보세요', do: 'look', done: () => false,
        say: '처음에는 예산이 없는 첫 차년도가 켜져 있습니다. 다른 해면 그 숫자를 켜고, 안 뽑을 숫자는 한 번 더 눌러 끄세요.',
        when: (d) => intoOld(d) && d.says('#rdgAddMsg', /차년도를 고르고/),   // 빈 차년도에서 연 것은 그 차년도가 켜져 있어 고를 것이 없다(이 글도 없다)
      },
      {
        id: 'drop', at: '#rdgAdd .rdg-drop', title: '사업계획서나 YAML을 넣으세요', do: 'drop', done: () => false,
        say: 'PDF·HWPX·DOCX·XLSX·TXT 가운데 하나를 끌어다 놓거나 눌러서 고릅니다. 옛 한글(.hwp)은 PDF로 저장해 넣으세요.',
        care: '사업계획서는 넣는 즉시 Claude로 보내 읽기 시작합니다. YAML은 보내지 않습니다.',
      },
      {
        id: 'manual', at: '#rdgManual', title: '문서가 없으면 ‘직접 적기’를 누르세요', do: 'click', optional: true,
        say: '과제명과 별칭만 적어도 시작할 수 있습니다. 예산은 저장한 뒤 표에 적습니다.',
        when: (d) => !intoOld(d),
      },
      {
        id: 'back', at: '#rdgAddClose', title: '문서가 없으면 ×를 눌러 돌아가세요', do: 'click', optional: true,
        say: '하던 과제의 차년도는 문서나 YAML로 채웁니다. ‘직접 적기’는 새 과제를 하나 더 만드는 단추입니다.',
        when: intoOld,
      },
    ],
    qa: [
      { q: '어떤 파일을 넣을 수 있나요?', a: 'PDF·HWPX·DOCX·XLSX·PPTX·TXT 문서와 계획서 YAML입니다. 문서는 한 번에 하나만 읽습니다. 옛 한글(.hwp)은 읽지 못하니 한글에서 PDF로 저장해 넣으세요.' },
      { q: '2차년도는 어떻게 더하나요?', a: '과제 이름 옆의 달력 아이콘을 누르면 아직 없는 차년도가 골라진 채 이 카드가 열립니다. 그 차년도가 든 문서를 넣으세요.' },
      { q: 'Claude 없이도 과제를 더할 수 있나요?', a: '네. YAML 파일을 넣거나 ‘직접 적기’로 적는 것은 연결 없이 됩니다. 사업계획서에서 뽑는 것만 Claude가 합니다.' },
    ],
  },

  {
    id: 'rnd.form', mode: 'rnd', title: '과제 정보 적기',
    about: '과제명과 별칭, 책임자와 연구기간을 적습니다. 연구기간으로 차년도가 나뉩니다.',
    key: (d) => d.text('#rdFormTitle'),
    when: (d) => d.shown('#rdForm'),
    enter: [
      { id: 'first', at: '#rdEmptyAdd', title: '‘과제 더하기’를 누르세요', do: 'click', say: '열리는 카드에 손으로 적는 단추가 있습니다.', done: (d) => d.shown('#rdgAdd') },
      { id: 'manual', at: '#rdgManual', title: '‘직접 적기’를 누르세요', do: 'click', say: '카드의 오른쪽 아래에 있습니다.', done: (d) => d.shown('#rdForm') },
      { id: 'edit', at: '#rdEdit', title: '과제 이름 옆의 연필을 누르세요', do: 'click', say: '적어 둔 과제 정보가 채워진 채 열립니다.', done: (d) => d.shown('#rdForm') },
    ],
    can: [
      { label: 'Job Id·회계 I/O 적기', at: '#rdFJob', do: 'type', eg: 'RND00992099', say: '비워 두면 저장한 뒤 과제명으로 찾아 후보를 보여 줍니다.' },
      { label: '문서에서 뽑기', go: 'rnd.add' },
      { label: '그만두기', at: '#rdFCancel', say: '적던 것은 저장되지 않습니다. Esc를 눌러도 됩니다.' },
      { label: '과제 지우기', at: '#rdFDel', say: '두 번 눌러야 지워집니다.', care: '과제와 모든 차년도의 기록이 지워지고 되돌릴 수 없습니다.' },
    ],
    steps: [
      {
        id: 'sure', at: '#rdFDel.armed', title: '정말 지우려면 한 번 더 누르세요', do: 'click', done: () => false,
        say: STOP, care: '과제와 모든 차년도의 기록이 지워집니다. 공유하는 과제면 다른 기기에서도 지워집니다.',
      },
      {
        id: 'name', at: '#rdFName', title: '과제명을 적으세요', do: 'type', eg: '해상풍력 케이블 진단 기술 개발',
        say: '협약서에 적힌 그대로 적으세요. 회계와 rERP에서 같은 과제를 찾을 때도 이 이름을 봅니다.',
        done: (d) => d.filled('#rdFName'),
      },
      OTHER_ALIAS('#rdFAlias'),
      {
        id: 'alias', at: '#rdFAlias', title: '짧은 별칭을 지으세요', do: 'type', eg: '케이블 진단',
        say: '과제 단추와 제목에 긴 이름 대신 보입니다. 다른 과제와 겹치면 저장되지 않습니다.',
        done: (d) => d.filled('#rdFAlias'),
      },
      {
        id: 'code', at: '#rdFCode', title: '과제번호를 적으세요', do: 'type', eg: 'RS-2099-00000042', optional: true,
        say: '적어 두면 rERP에서 이 번호로 과제를 찾아 잇습니다. 모르면 나중에 적어도 됩니다.',
        when: (d) => d.says('#rdFormTitle', /새 과제/), done: (d) => d.filled('#rdFCode'),
      },
      {
        id: 'lead', at: '#rdFLead', title: '과제책임자를 적으세요', do: 'type', eg: '홍길동', optional: true,
        say: '이름만 적습니다. Job Id를 찾을 때 책임자가 같은 과제부터 봅니다.',
        when: (d) => d.says('#rdFormTitle', /새 과제/), done: (d) => d.filled('#rdFLead'),
      },
      {
        id: 'start', at: '#rdFStart', title: '연구 시작일을 고르세요', do: 'type',
        say: '올해가 아니라 전체 연구가 시작한 날입니다. 이 날부터 차년도를 나눕니다.',
        done: (d) => d.filled('#rdFStart'),
      },
      {
        id: 'end', at: '#rdFEnd', title: '연구 종료일을 고르세요', do: 'type',
        say: '마지막 차년도가 끝나는 날입니다. 시작일보다 앞선 날이면 저장되지 않습니다.',
        done: (d) => d.filled('#rdFEnd') && d.value('#rdFEnd') >= d.value('#rdFStart'),
      },
      {
        id: 'cut', at: '#rdForm .rd-check', title: '1월 1일에 끊는 과제인지 정하세요', do: 'click', optional: true,
        say: '켜면 첫해는 12월 31일까지, 그 뒤는 해마다 한 차년도입니다. 끄면 시작일부터 1년씩 나눕니다.',
        when: (d) => d.says('#rdFormTitle', /새 과제/),
      },
      {
        id: 'save', at: '#rdFSave', title: '‘저장’을 누르세요', do: 'click', done: () => false,
        say: '이 브라우저에 남고, 바로 예산을 적는 화면으로 넘어갑니다.',
        when: (d) => d.says('#rdFormTitle', /새 과제/),
      },
      {
        id: 'saveEdit', at: '#rdFSave', title: '고쳤으면 ‘저장’을 누르세요', do: 'click', done: () => false,
        say: '고칠 칸을 눌러 바꾸면 됩니다. 책임자나 연구기간을 바꾸면 변경이력에 한 줄이 저절로 남습니다.',
        when: (d) => !d.says('#rdFormTitle', /새 과제/),
      },
    ],
    qa: [
      { q: '과제책임자가 바뀌었으면 어디서 고치나요?', a: '과제 이름 옆의 연필을 눌러 과제책임자를 고치고 ‘저장’을 누르세요. 변경이력에 한 줄이 저절로 남으니 거기에 사유만 적으면 됩니다.' },
      { q: 'Job Id와 회계 I/O는 꼭 적어야 하나요?', a: '비워 두어도 됩니다. 저장하면 과제명으로 찾아 후보를 보여 주니 ‘과제 정보’에서 맞는 것을 저장하세요.' },
      { q: '연구기간을 바꾸면 적어 둔 예산이 사라지나요?', a: '사라지지 않습니다. 차년도의 날짜만 다시 나뉘고 내용은 같은 차년도에 그대로 있습니다. 기간을 줄여 보이지 않게 된 차년도도 다시 늘리면 나옵니다.' },
    ],
  },

  {
    id: 'rnd.none', mode: 'rnd', title: '과제 없음',
    about: '연구과제를 더하면 차년도마다 예산·참여인력·계획·진행 기록·변경이력을 한자리에서 봅니다.',
    when: (d) => d.shown('#rdEmpty'),
    can: [
      { label: '사업계획서로 시작하기', go: 'rnd.add' },
      { label: '손으로 적어 시작하기', go: 'rnd.form' },
      { label: '공문 탭 과제 가져오기', at: '#rdEmptyImport', say: '공문 설정에 적어 둔 과제의 이름·책임자·연구기간을 그대로 들여옵니다.' },
      { label: '공유 폴더에서 받기', go: 'settings.plus' },
    ],
    steps: [
      {
        id: 'add', at: '#rdEmptyAdd', title: '과제를 하나 더하세요', do: 'click',
        say: '사업계획서나 계획서 YAML을 넣어도 되고, 과제명과 별칭만 적어도 시작할 수 있습니다.',
      },
      {
        id: 'import', at: '#rdEmptyImport', title: '공문 탭의 과제를 가져와도 됩니다', do: 'click', optional: true,
        say: '공문 설정에 과제를 적어 두었다면 다시 적지 않고 그대로 들여옵니다.',
      },
    ],
    qa: [
      { q: '다른 PC에서 쓰던 과제는 어떻게 가져오나요?', a: '그 PC에서 공유를 켜 두었으면 설정 → Plus에서 같은 공유 폴더를 이으면 됩니다. ‘JSON 저장’으로 받아 둔 파일이 있으면 아무 과제나 하나 더한 뒤 맨 아래 ‘JSON 불러오기’에 넣으세요.' },
    ],
  },

  {
    id: 'rnd.yearEmpty', mode: 'rnd', title: '빈 차년도',
    about: '아직 예산 정보가 없는 차년도입니다. 계획서를 넣으면 이 차년도의 칸들이 열립니다.',
    key: which,
    when: (d) => d.shown('#rdYearEmpty'),
    enter: [
      ...BACK,
      { id: 'off', at: '#rdYears .rd-year.off', title: '점선으로 된 차년도를 누르세요', do: 'click', say: '점선은 아직 내용이 없는 차년도입니다.', done: (d) => d.shown('#rdYearEmpty') },
    ],
    can: [
      { label: '문서에서 뽑기', at: '#rdYearEmpty [data-rdg-extract]', say: '이 과제와 차년도가 골라진 채로 문서를 넣는 카드가 열립니다.' },
      { label: 'YAML 파일 넣기', at: '#rdIntake .rd-drop', do: 'drop', say: '아래 ‘R&D 설정’에 펴져 있습니다. 넣으면 바로 들어갑니다.' },
      { label: '예산 칸 있는 차년도로', at: '#rdYears .rd-year.now', say: '점선이 아닌 차년도를 누르면 예산과 기록 칸이 나옵니다.' },
      { label: '연구기간 고치기', go: 'rnd.form' },
    ],
    steps: [
      {
        id: 'why', at: '#rdStatus.error', title: '못 넣은 까닭을 보세요', do: 'look',
        say: '아래의 칸에는 계획서 YAML만 들어갑니다. 사업계획서는 ‘사업계획서에서 이 차년도 뽑기’를 눌러 나오는 카드에 넣으세요.',
        when: refused,
      },
      {
        id: 'extract', at: '#rdYearEmpty [data-rdg-extract]', title: '사업계획서로 이 차년도를 채우세요', do: 'click',
        say: '‘사업계획서에서 이 차년도 뽑기’를 누르면 이 차년도가 골라진 채로 문서를 넣는 카드가 열립니다.',
      },
      {
        id: 'yaml', at: '#rdIntake .rd-drop', title: 'YAML이 있으면 여기에 넣으세요', do: 'drop', optional: true,
        say: '이 차년도의 계획서 YAML이면 기다리지 않고 바로 들어갑니다.',
        when: (d) => d.shown('#rdYearEmpty'),
      },
      {
        id: 'back', at: '#rdYears .rd-year.now', title: '아니면 다른 차년도로 돌아가세요', do: 'click', optional: true,
        say: '점선이 아닌 차년도를 누르면 예산과 기록 칸이 나옵니다.',
        when: (d) => d.shown('#rdYearEmpty'),
      },
    ],
    qa: [
      { q: '이 차년도에 예산을 손으로 적을 수는 없나요?', a: '점선으로 된 차년도는 계획서나 YAML을 넣어야 예산 칸이 열립니다. 올해 차년도는 비어 있어도 손으로 적을 수 있습니다. 끝난 과제는 마지막, 시작 전 과제는 첫 차년도가 그렇습니다.' },
    ],
  },

  {
    id: 'rnd.perm', mode: 'rnd', title: '공유 권한',
    about: '이 과제의 공유 폴더를 참여연구자와 행정 담당이 볼지, 함께 고칠지 정합니다. 설정 → Plus에서 공유를 켠 뒤에 씁니다.',
    key: which,
    when: (d) => d.shown('#rdStaffPerm') && d.last('#rdStaffPerm, #rdStaffShare'),
    enter: [
      ...BACK, YEAR,
      { id: 'open', at: '#rdRosterBox > summary', title: '‘참여인력’을 펼치세요', do: 'click', say: '권한을 주는 아이콘이 이 칸 안에 있습니다.', done: (d) => d.open('#rdRosterBox') },
      { id: 'icon', at: '#rdStaffShare', title: '공유 아이콘을 누르세요', do: 'click', say: '점 세 개를 이은 그림입니다. 사람마다 권한을 체크하는 표가 펴집니다.', when: shared, done: (d) => d.shown('#rdStaffPerm') },
    ],
    can: [
      { label: '권한 다시 읽기', at: '#rdStaffPermRefresh', say: '참여인력을 바꿨거나 사람을 못 찾았으면 눌러 다시 찾습니다.' },
      { label: '공유 켜고 폴더 만들기', go: 'settings.plus' },
    ],
    steps: [
      {
        id: 'why', at: '#rdStaffPermMsg.error', title: '권한을 못 읽은 까닭을 보세요', do: 'look',
        say: '공유가 꺼져 있거나 과제 폴더가 아직 없으면 설정 → Plus에서 켜고 ‘지금 동기화’를 먼저 누르세요.',
      },
      {
        id: 'again', at: '#rdStaffPermRefresh:enabled', title: '둥근 화살표를 눌러 다시 읽으세요', do: 'click', done: () => false,
        say: '‘지금 동기화’로 폴더를 만들었거나 로그인했으면 여기서 권한을 다시 읽습니다.',
        when: (d) => d.shown('#rdStaffPermMsg.error'),
      },
      {
        id: 'wait', at: '#rdStaffPermFolder', title: '권한을 읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '몇 초 걸립니다. 다 읽으면 사람마다 체크할 표가 나옵니다.',
        when: (d) => d.says('#rdStaffPermFolder', /읽는 중/),
      },
      {
        id: 'busy', at: (d) => d.nodes('#rdStaffPermBody .rd-td-state').find((n) => /반영 중/.test(n.textContent)) || null, title: '권한이 바뀔 때까지 기다리세요', do: 'look', done: () => false,
        say: '몇 초 걸립니다. 최소화된 창이 잠깐 생겼다 저절로 닫힙니다. 끝나면 다음 사람을 체크할 수 있습니다.',
      },
      {
        id: 'failed', at: '#rdStaffPermBody .rd-td-state.error', title: '권한이 안 바뀐 까닭을 보세요', do: 'look',
        say: 'OneDrive에 로그인하라고 하면 설정 → Plus에서 폴더를 열어 로그인한 뒤 다시 체크하세요.',
      },
      {
        id: 'owner', at: '#rdStaffPermFolder', title: '권한은 책임자에게 부탁하세요', do: 'look',
        say: '책임자의 OneDrive에 있는 폴더라 여기서는 누가 볼 수 있는지 보기만 합니다.',
        when: (d) => d.says('#rdStaffPermFolder', /권한은 책임자가/),
      },
      {
        id: 'role', at: '#rdStaffPermBody .rd-perm-table', title: '사람마다 권한을 체크하세요', do: 'choose', among: 'input[data-role]:enabled',
        say: '‘읽기’는 보기만, ‘편집’은 함께 고칩니다. 체크를 빼면 권한을 거둡니다.',
        care: '체크하는 대로 바로 그 사람에게 공유 폴더 권한이 나가거나 거둬집니다.',
        when: (d) => d.shown('#rdStaffPermBody input[data-role]:enabled'),
      },
      {
        id: 'locked', at: '#rdStaffPermBody .rd-perm-table', title: '체크할 수 없는 까닭을 보세요', do: 'look',
        say: '줄 끝에 까닭이 적혀 있습니다. 찾지 못한 사람은 OneDrive에서 그 폴더를 열어 직접 공유하세요.',
        when: (d) => !d.shown('#rdStaffPermBody input[data-role]:enabled') && !d.says('#rdStaffPermFolder', /권한은 책임자가|읽는 중/) && !d.says('#rdStaffPermBody', /반영 중/),
      },
      {
        id: 'nobody', at: '#rdSupportAdd', title: '권한을 줄 사람을 더하세요', do: 'click', optional: true,
        say: '참여인력에 나 말고 다른 사람이 없습니다. 함께 볼 행정 담당이 있으면 이 사람 아이콘을 눌러 이름을 적으세요.',
        when: (d) => d.says('#rdStaffPermBody', /권한을 줄 사람이 없습니다/),
      },
      {
        id: 'close', at: '#rdStaffShare', title: '끝났으면 공유 아이콘을 다시 누르세요', do: 'click', optional: true,
        say: '권한 표가 접히고 참여인력 표만 남습니다.',
        when: (d) => d.shown('#rdStaffPerm'),
      },
    ],
    qa: [
      { q: '사람을 찾지 못했다고 나와요', a: '이름이 겹치거나 회사 계정에서 찾지 못한 사람입니다. OneDrive에서 그 폴더를 열어 직접 공유하세요.' },
    ],
  },

  {
    id: 'rnd.staff', mode: 'rnd', title: '참여인력',
    about: '이 차년도의 참여연구자를 보고, 공문마다 참조로 넣을 행정 담당을 적어 둡니다.',
    key: which,
    when: (d) => d.open('#rdRosterBox') && d.last('#rdRosterBox'),
    enter: [
      ...BACK, YEAR,
      { id: 'open', at: '#rdRosterBox > summary', title: '‘참여인력’을 펼치세요', do: 'click', say: '예산 칸 바로 아래에 있습니다.', done: (d) => d.open('#rdRosterBox') },
    ],
    can: [
      { label: '행정 담당 더하기', at: '#rdSupportAdd', say: '누르면 이름을 적을 줄이 생깁니다. 과제마다 따로 적습니다.' },
      { label: '달마다의 지급 보기', at: '#rdStaffMonths', say: 'M을 누르면 사람 아래에 달마다의 지급액이 펴지고, 한 번 더 누르면 접힙니다.' },
      { label: '표 복사하기', at: '#rdRosterCopy', say: '엑셀이나 한글 표에 그대로 붙습니다.' },
      { label: '지금 다시 받기', at: '#rdStaffRefresh:enabled', say: 'rERP에서 참여인력과 달마다의 지급을 다시 받습니다. 저절로는 과제를 처음 열 때 한 번 받습니다.' },
      { label: '공유 권한 주기', go: 'rnd.perm', when: shared },
      { label: '공유 켜고 권한 주기', go: 'settings.plus', when: (d) => !shared(d) },
    ],
    steps: [
      {
        id: 'why', at: '#rdStaffMsg.error', title: '못 받은 까닭을 보세요', do: 'look',
        say: '로그인이 필요하다고 하면 e-Class에 로그인하고 돌아오세요. 서버가 응답하지 않으면 잠시 기다립니다.',
      },
      {
        id: 'again', at: '#rdStaffRefresh:enabled', title: '둥근 화살표를 눌러 다시 받으세요', do: 'click', done: () => false,
        say: '못 받는 동안은 전에 받은 표나 계획서의 참여연구자가 그대로 보입니다.',
        when: (d) => d.shown('#rdStaffMsg.error'),
      },
      {
        id: 'wait', at: '#rdStaffMsg', title: '참여인력을 받는 동안 기다리세요', do: 'look', done: () => false,
        say: 'rERP에서 몇 초 걸립니다. 다 받으면 사람마다의 참여율과 지급액이 표로 나옵니다.',
        when: (d) => d.says('#rdStaffMsg', /받는 중/) && !d.shown('#rdRoster .rd-table'),
      },
      {
        id: 'none', at: '#rdHeadYear', title: '계획서를 넣어 인력을 채우세요', do: 'click', optional: true,
        say: '참여연구자는 계획서에서 옵니다. 과제 이름 옆의 달력 아이콘을 누르고, 이 차년도를 골라 사업계획서를 넣으세요.',
        when: (d) => !d.shown('#rdRoster .rd-table') && !d.says('#rdStaffMsg', /받는 중/),
      },
      {
        id: 'over', at: '#rdRoster .rd-staff-warn', title: '100%를 넘은 사람을 확인하세요', do: 'look',
        say: '다른 과제까지 더한 그 달의 참여율입니다. 여기서는 알려 주기만 합니다.',
      },
      {
        id: 'people', at: '#rdRoster .rd-table', title: '참여연구자를 훑어보세요', do: 'look',
        say: '여기서는 보기만 합니다. 참여율과 지급액은 R&D ERP 현황 확장의 ‘사업비 변경’에서 바꿉니다.',
      },
      {
        id: 'add', at: '#rdSupportAdd', title: '행정 담당을 더하세요', do: 'click', optional: true,
        say: '‘행정지원’ 줄 끝의 사람 아이콘을 누르면 이름을 적을 줄이 생깁니다.',
        done: (d) => d.shown('#rdSupport .rd-support-row'),
      },
      {
        id: 'name', at: (d) => blankIn(d, '#rdSupport input[data-k="name"]'), title: '이름을 적으세요', do: 'type', eg: '홍길동',
        say: '전자결재에서 찾을 이름 그대로 적습니다. 적는 대로 저장됩니다.',
        done: (d) => d.nodes('#rdSupport input[data-k="name"]').every((n) => n.value.trim()),
      },
      {
        id: 'role', at: (d) => blankIn(d, '#rdSupport input[data-k="role"]'), title: '맡은 일을 적으세요', do: 'type', eg: '행정 담당', optional: true,
        say: '누구인지 알아보려고 적는 것이라 비워 두어도 됩니다.',
        done: (d) => d.nodes('#rdSupport input[data-k="role"]').every((n) => n.value.trim()),
      },
      {
        id: 'ref', at: '#rdSupport .rd-support-ref', title: '‘공문 참조’를 켜 두세요', do: 'click', optional: true,
        say: '켜 두면 이 과제로 쓰는 공문마다 이 사람이 참조자로 들어갑니다.',
        done: (d) => d.on('#rdSupport input[data-k="ref"]'),
      },
      NEXT_LOG,
    ],
    qa: [
      { q: '참여율이나 월급여는 어디서 고치나요?', a: '여기서는 보기만 합니다. R&D ERP 현황 확장의 ‘사업비 변경’ 메뉴에서 고치면 다음에 받을 때 바뀝니다.' },
      { q: '행정 담당을 적으면 어디에 쓰이나요?', a: '‘공문 참조’를 켠 사람은 이 과제로 쓰는 공문의 결재선에 참조자로 저절로 들어갑니다.' },
      { q: '참여연구자가 비어 있어요', a: '이 차년도에 계획서를 아직 넣지 않았습니다. 과제 이름 옆의 달력 아이콘을 누르고 이 차년도를 골라 사업계획서나 YAML을 넣으면 채워집니다.' },
    ],
  },

  {
    id: 'rnd.plan', mode: 'rnd', title: '연구개발 계획',
    about: '계획서에서 온 이 차년도의 개발목표와 내용, 수행일정을 봅니다.',
    key: which,
    when: (d) => d.open('#rdPlanBox') && d.last('#rdPlanBox'),
    enter: [
      ...BACK, YEAR,
      { id: 'open', at: '#rdPlanBox > summary', title: '‘연구개발 계획’을 펼치세요', do: 'click', say: '참여인력 바로 아래에 있습니다.', done: (d) => d.open('#rdPlanBox') },
    ],
    can: [
      { label: '계획을 글로 복사하기', at: '#rdPlanCopy', say: '제목과 번호까지 그대로 복사됩니다.' },
      { label: '바뀐 계획 반영하기', go: 'rnd.change' },
    ],
    steps: [
      {
        id: 'none', at: '#rdHeadYear', title: '계획서를 넣어 계획을 채우세요', do: 'click', optional: true,
        say: '계획은 계획서에서 옵니다. 과제 이름 옆의 달력 아이콘을 누르고, 이 차년도를 골라 사업계획서를 넣으세요.',
        when: (d) => !d.shown('#rdPlanTools'),
      },
      {
        id: 'read', at: '#rdPlan', title: '이 차년도에 할 일을 확인하세요', do: 'look',
        say: '계획서의 글이라 여기서 바로 고치지는 못합니다. 바뀌었으면 ‘변경 및 이력 관리’에서 반영합니다.',
        when: (d) => d.shown('#rdPlanTools'),
      },
      {
        id: 'copy', at: '#rdPlanCopy', title: '필요하면 글로 복사하세요', do: 'click', optional: true,
        say: '오른쪽의 복사 아이콘을 누르면 제목과 번호까지 그대로 복사됩니다.',
      },
      NEXT_LOG,
    ],
    qa: [
      { q: '계획의 글을 고치고 싶어요', a: '‘변경 및 이력 관리’에 바뀐 내용을 적고 ‘YAML 고치기’를 누르세요. 확인한 뒤 ‘반영’하면 여기 글이 바뀌고 이력이 남습니다.' },
    ],
  },

  {
    id: 'rnd.log', mode: 'rnd', title: '진행 기록',
    about: '시험·회의·산출물처럼 이 차년도에 한 일을 날짜와 함께 남깁니다.',
    key: which,
    when: (d) => d.open('#rdLogBox') && d.last('#rdLogBox'),
    enter: [
      ...BACK, YEAR,
      { id: 'open', at: '#rdLogBox > summary', title: '‘진행 기록’을 펼치세요', do: 'click', say: '연구개발 계획 바로 아래에 있습니다.', done: (d) => d.open('#rdLogBox') },
    ],
    can: [
      { label: '지난 날짜로 적기', at: '#rdLogDate', do: 'type', say: '오늘 날짜가 들어 있습니다. 지난 일이면 바꾸고 적으세요.' },
      { label: '적은 것 고치기', at: '#rdLogs [data-edit]', say: '줄의 ‘고치기’를 누르면 위의 칸으로 올라옵니다.' },
      { label: '적은 것 지우기', at: '#rdLogs [data-del]', say: '줄의 ‘지우기’를 두 번 눌러야 지워집니다.', care: '지운 기록은 되돌릴 수 없습니다.' },
      { label: '전부 복사하기', at: '#rdLogsCopy', say: '이른 것부터 글로 복사됩니다. 한 줄만은 그 줄의 복사 아이콘을 누르세요.', when: (d) => d.shown('#rdLogs li') },
    ],
    steps: [
      {
        id: 'sure', at: '#rdLogs .armed', title: '정말 지우려면 한 번 더 누르세요', do: 'click', done: () => false,
        say: STOP, care: '이 기록이 지워지고 되돌릴 수 없습니다.',
      },
      {
        id: 'title', at: '#rdLogTitle', title: '한 일을 한 줄로 적으세요', do: 'type', eg: '시제품 1차 시험 완료',
        say: '날짜는 오늘로 들어 있습니다. 지난 일이면 왼쪽 날짜부터 바꾸세요.',
        done: (d) => d.filled('#rdLogTitle') || d.last('#rdLogAdd'),   // 기록하면 칸이 비므로, 방금 기록했으면 다음으로
      },
      {
        id: 'text', at: '#rdLogText', title: '결과나 산출물을 덧붙이세요', do: 'type', eg: '측정값이 모두 기준 안에 듦', optional: true,
        say: '시험값·회의 결론·보고서 이름처럼 나중에 찾을 것을 적습니다. 비워도 됩니다.',
        done: (d) => d.filled('#rdLogText') || d.last('#rdLogAdd'),
      },
      {
        id: 'add', at: '#rdLogAdd', title: '‘기록’을 누르세요', do: 'click',
        say: '아래 목록에 날짜 차례로 남습니다. 이 브라우저에만 있고 공유 폴더로 나가지 않습니다.',
        when: (d) => d.says('#rdLogAdd', /기록/), done: (d) => !d.filled('#rdLogTitle') && !d.filled('#rdLogText'),
      },
      {
        id: 'save', at: '#rdLogAdd', title: '고쳤으면 ‘저장’을 누르세요', do: 'click', done: () => false,
        say: '고치던 줄이 바뀝니다. 그대로 두려면 옆의 ‘고치기 그만두기’를 누르세요.',
        when: (d) => d.says('#rdLogAdd', /저장/),
      },
      {
        id: 'next', at: '#rdChangeBox > summary', title: '이어서 ‘변경 및 이력 관리’를 펼치세요', do: 'click',
        say: '예산이나 인력, 기간이 바뀌었으면 거기에 남깁니다.',
        done: (d) => d.open('#rdChangeBox'),
      },
    ],
    qa: [
      { q: '진행 기록은 다른 사람도 보나요?', a: '아니요. 공유를 켜도 진행 기록은 이 브라우저에만 남습니다. 보여 주려면 복사해서 보내세요.' },
      { q: '보고서에 쓸 때 한꺼번에 꺼낼 수 있나요?', a: '목록 위의 복사 아이콘을 누르면 이른 것부터 글로 복사됩니다. 맨 아래 ‘요약 복사’에는 예산과 인력까지 함께 담깁니다.' },
    ],
  },

  {
    id: 'rnd.changeForm', mode: 'rnd', title: '변경이력 적기',
    about: '무엇이 어떻게 바뀌었는지 한 줄로 손수 남깁니다.',
    key: which,
    when: (d) => d.shown('#rdChForm') && d.last('.rd-change-log'),
    enter: [
      ...BACK, YEAR, CHANGE_BOX,
      { id: 'new', at: '#rdChNew', title: '‘직접 적기’를 누르세요', do: 'click', say: '‘변경이력’이라고 적힌 줄의 오른쪽에 있습니다.', done: (d) => d.shown('#rdChForm') },
    ],
    can: [
      { label: '지난 날짜로 적기', at: '#rdChDate', do: 'type', say: '오늘 날짜가 들어 있습니다. 실제로 바뀐 날로 바꾸세요.' },
      { label: '예산 금액까지 바꾸기', go: 'rnd.budget' },
      { label: '그만두기', at: '#rdChCancel', say: '적던 것은 남지 않고 칸이 닫힙니다.' },
    ],
    steps: [
      SURE_CHANGE,
      {
        id: 'kind', at: '#rdChKind', title: '무엇이 바뀌었는지 고르세요', do: 'select', eg: '연구진', optional: true,
        say: '예산·연구내용·연구기간·연구진·기타 가운데 고릅니다. 예산이면 그대로 두세요.',
        done: (d) => d.first('#rdChKind')?.selectedIndex > 0,
      },
      {
        id: 'item', at: '#rdChItem', title: '바뀐 항목을 적으세요', do: 'type', eg: '연구재료비',
        say: '비목 이름이나 사람 이름처럼 무엇이 바뀌었는지 적습니다. 예산이 아니면 왼쪽의 구분부터 바꾸세요.',
        done: (d) => d.filled('#rdChItem'),
      },
      {
        id: 'before', at: '#rdChBefore', title: '바뀌기 전 값을 적으세요', do: 'type', eg: '2,500만 원', optional: true,
        say: '새로 생긴 것이면 비워 두세요.',
        done: (d) => d.filled('#rdChBefore'),
      },
      {
        id: 'after', at: '#rdChAfter', title: '바뀐 뒤의 값을 적으세요', do: 'type', eg: '3,000만 원',
        say: '없어진 것이면 비워 두고 다음으로 넘어가세요.',
        done: (d) => d.filled('#rdChAfter'),
      },
      {
        id: 'reason', at: '#rdChReason', title: '바뀐 까닭을 적으세요', do: 'type', eg: '시험 횟수가 늘어 재료를 더 삼', optional: true,
        say: '나중에 정산하거나 보고할 때 다시 찾게 되는 것이라 적어 두면 좋습니다.',
        done: (d) => d.filled('#rdChReason'),
      },
      {
        id: 'add', at: '#rdChAdd', title: '‘기록’을 누르세요', do: 'click', done: () => false,
        say: '변경이력 목록에 한 줄로 남습니다. 예산 표의 금액은 바뀌지 않습니다.',
        when: (d) => d.says('#rdChAdd', /기록/),
      },
      {
        id: 'save', at: '#rdChAdd', title: '고쳤으면 ‘저장’을 누르세요', do: 'click', done: () => false,
        say: '고치던 줄이 바뀝니다. 그대로 두려면 옆의 ‘취소’를 누르세요.',
        when: (d) => d.says('#rdChAdd', /저장/),
      },
    ],
    qa: [
      { q: '이력을 적으면 예산도 바뀌나요?', a: '아니요. 이력만 남습니다. 금액까지 바꾸려면 예산 칸에서 계획 금액을 고치세요. 그러면 이력도 저절로 남습니다.' },
    ],
  },

  {
    id: 'rnd.reviseWait', mode: 'rnd', title: '바뀐 내용 읽는 중',
    about: '적은 글과 붙인 문서를 읽어 예산·인력·계획의 어디가 바뀌는지 찾고 있습니다.',
    key: which,
    when: (d) => d.shown('#rdgRevise[aria-busy="true"]') && d.last('#rdChangeBox'),
    steps: [
      SURE_CHANGE,
      {
        id: 'wait', at: '#rdgReviseMsg', title: '끝날 때까지 기다리세요', do: 'look', done: () => false,
        say: '몇 분 걸릴 수 있습니다. 다른 칸은 봐도 되지만, 과제나 차년도를 바꾸면 하던 것이 버려집니다.',
      },
    ],
  },

  {
    id: 'rnd.reviseCheck', mode: 'rnd', title: '바뀔 곳 확인',
    about: '적은 내용으로 고친 결과입니다. 반영해야 과제가 바뀝니다.',
    key: which,
    when: (d) => d.shown('#rdgRevPreview') && d.last('#rdChangeBox'),
    enter: [
      ...BACK, YEAR, CHANGE_BOX,
      { id: 'ask', at: '#rdgReviseGo', title: '바뀐 내용을 적고 ‘YAML 고치기’를 누르세요', do: 'click', say: '다 읽으면 바뀔 곳이 아래에 나옵니다.', done: (d) => d.shown('#rdgRevPreview') },
    ],
    can: [
      { label: '원문을 직접 고치기', at: '#rdgRevise .rdg-yaml > summary', say: '펼치면 고친 글이 그대로 나옵니다. 틀린 값만 바꾼 뒤 반영하세요.' },
      { label: '파일로 저장해 두기', at: '#rdgRevSave', say: '고친 내용을 YAML 파일로 받습니다.' },
      { label: '반영하지 않기', at: '#rdgRevCancel', say: '미리보기만 지워집니다. 적은 글과 붙인 문서는 그대로 남습니다.' },
    ],
    steps: [
      SURE_CHANGE,
      {
        id: 'why', at: '#rdgReviseMsg.error', title: '반영하지 못한 까닭을 보세요', do: 'look',
        say: '더 새로운 판이 이미 들어 있거나 고친 글의 꼴이 깨진 것입니다.',
      },
      {
        id: 'same', at: '#rdgRevCancel', title: '바뀐 곳이 없으니 ‘취소’를 누르세요', do: 'click', done: () => false,
        say: '적은 글은 그대로 남습니다. 무엇이 얼마에서 얼마로 바뀌는지 덧붙인 뒤 ‘YAML 고치기’를 다시 누르세요.',
        when: unchanged,
      },
      {
        id: 'diff', at: '#rdgDiff', title: '바뀔 곳을 한 줄씩 보세요', do: 'look',
        say: '적은 대로 바뀌는지, 엉뚱한 곳이 함께 바뀌지 않는지 확인하세요.',
        when: (d) => !unchanged(d),
      },
      {
        id: 'log', at: '#rdgChangelog', title: '남을 변경이력을 보세요', do: 'look',
        say: '반영하면 이 줄들이 변경이력에 저절로 남습니다.',
        when: (d) => !unchanged(d),
      },
      {
        id: 'warn', at: '#rdgRevise .rdg-warn', title: '함께 나온 알림을 읽으세요', do: 'look',
        say: '계획서 원문이 없어 빠진 것이나 못 읽은 것, 반영해도 들어가지 않는 까닭이 여기에 적힙니다.',
      },
      {
        id: 'apply', at: '#rdgRevApply', title: '맞으면 ‘반영’을 누르세요', do: 'click', done: () => false,
        say: '이 차년도의 예산·참여인력·계획이 고친 대로 바뀝니다.',
        when: (d) => !unchanged(d),
      },
    ],
    qa: [
      { q: '엉뚱한 곳이 바뀌었어요', a: '‘취소’를 누르고 무엇을 얼마에서 얼마로 바꾸는지 더 또렷이 적은 뒤 ‘YAML 고치기’를 다시 누르세요. 취소해도 적은 글은 남아 있습니다.' },
    ],
  },

  {
    id: 'rnd.change', mode: 'rnd', title: '변경 및 이력',
    about: '바뀐 내용을 글이나 문서로 넣어 과제에 반영하고, 무엇이 왜 바뀌었는지 이력으로 남깁니다.',
    key: which,
    when: (d) => d.open('#rdChangeBox') && d.last('#rdChangeBox'),
    enter: [...BACK, YEAR, CHANGE_BOX],
    can: [
      { label: '메일·공문으로 반영하기', at: '#rdgChange', do: 'type', say: '바뀐 내용이 적힌 글을 그대로 붙여 넣으면 바뀔 곳을 찾아 미리 보여 줍니다.' },
      { label: '이력만 손으로 적기', go: 'rnd.changeForm' },
      { label: '이력 고치기', at: '#rdChanges [data-edit]', say: '줄의 ‘고치기’를 누르면 적는 칸이 채워진 채 열립니다.' },
      { label: '이력 지우기', at: '#rdChanges [data-del]', say: '줄의 ‘지우기’를 두 번 눌러야 지워집니다.', care: '지운 이력은 되돌릴 수 없습니다.' },
      { label: '이력 복사하기', at: '#rdChangesCopy', say: '이른 것부터 글로 복사됩니다.', when: (d) => d.shown('#rdChanges li') },
    ],
    steps: [
      SURE_CHANGE,
      {
        id: 'why', at: '#rdgReviseMsg.error', title: '안 된 까닭을 보세요', do: 'look',
        say: 'Claude 연결이 필요하다고 하면 설정 → LLM에서 먼저 이으세요. 답을 읽지 못했다고 하면 한 번 더 하면 됩니다. 적은 글은 그대로 남아 있습니다.',
      },
      {
        id: 'reason', at: (d) => blankIn(d, '#rdChanges li.auto .rd-reason-in'), title: '바뀐 까닭을 적으세요', do: 'type', eg: '시험 횟수가 늘어 재료를 더 삼', optional: true,
        say: '저절로 남은 이력이라 사유가 비어 있습니다. 적고 다른 곳을 누르면 저장됩니다.',
        done: (d) => d.nodes('#rdChanges li.auto .rd-reason-in').every((n) => n.value.trim()),
      },
      {
        id: 'text', at: '#rdgChange', title: '바뀐 내용이 있으면 붙여 넣으세요', do: 'type', eg: '연구재료비를 2,500만 원에서 3,000만 원으로 올림', optional: true,
        say: '메일·공문·메모·표를 그대로 넣어도 됩니다. 바뀌는 곳을 찾아 먼저 보여 줍니다.',
        done: (d) => d.filled('#rdgChange') || d.shown('#rdgChangeFiles .rdg-file') || recorded(d),
      },
      {
        id: 'attach', at: '#rdgRevise .rdg-attach', title: '문서가 있으면 ‘문서 붙이기’를 누르세요', do: 'click', optional: true,
        say: 'PDF·HWPX·DOCX·XLSX·TXT를 여섯 개까지 붙입니다. 글 없이 문서만 붙여도 됩니다.',
        done: (d) => d.shown('#rdgChangeFiles .rdg-file') || recorded(d),
      },
      {
        id: 'go', at: '#rdgReviseGo', title: '‘YAML 고치기’를 누르세요', do: 'click',
        say: '바뀔 곳을 먼저 보여 줍니다. ‘반영’을 눌러야 과제가 바뀝니다.',
        care: '적은 글과 붙인 문서에 더해, 이 차년도의 예산·참여연구자가 든 계획서 내용도 Claude로 보냅니다.',
        done: (d) => !d.filled('#rdgChange') && !d.shown('#rdgChangeFiles .rdg-file'),
      },
      {
        id: 'new', at: '#rdChNew', title: '이력만 남기려면 ‘직접 적기’를 누르세요', do: 'click', optional: true,
        say: '예산은 그대로 두고 무엇이 바뀌었는지 한 줄로 적습니다.',
        done: recorded,
      },
      {
        id: 'copy', at: '#rdCopy', title: '다 했으면 ‘요약 복사’를 누르세요', do: 'click', optional: true,
        say: '이 차년도의 예산·인력·계획·기록·변경이력이 글로 복사됩니다.',
      },
    ],
    qa: [
      { q: '변경이력은 언제 저절로 남나요?', a: '계획 금액·책임자·연구기간을 고칠 때, 계획서 YAML을 다시 넣거나 바뀐 내용을 반영할 때 남습니다. 처음 적은 값과 집행 금액을 고친 것은 남지 않습니다.' },
      { q: '왜 원문 YAML을 넣어 두라고 하나요?', a: '넣어 둔 계획서 YAML이 없으면 화면에 보이는 내용으로 만든 YAML을 고치게 되어 성과지표 같은 것이 빠집니다. 한 번 넣어 두면 그것을 기준으로 정확하게 고칩니다.' },
    ],
  },

  {
    id: 'rnd.erp', mode: 'rnd', title: 'rERP 집행내역',
    about: '이 차년도를 rERP 과제에 이어 비목별 잔액과 집행비율을 봅니다.',
    key: which,
    when: (d) => d.open('#rdErp') && d.last('#rdErp, #rdIncRow'),
    enter: [
      ...BACK, YEAR,
      {
        id: 'on', at: '#rdErpOn', title: '‘rERP 집행내역’을 켜세요', do: 'click', fold: true,
        say: '꺼 두면 예산 칸에 rERP 줄이 나오지 않습니다.', done: (d) => !d.says('#rdSetState', /rERP 끔/),
      },
      { id: 'open', at: '#rdErp > summary', title: '‘rERP 집행내역’을 펼치세요', do: 'click', fold: true, say: '예산 표의 합계 아래에 있습니다.', done: (d) => d.open('#rdErp') },
    ],
    can: [
      { label: '지금 다시 받기', at: '#rdErpRefresh:enabled', say: '과제를 열 때 10분이 지났으면 저절로 받습니다. 방금 결재된 것을 보려면 누르세요.' },
      { label: '다른 과제로 바꾸기', at: '#rdErpLink', say: '잘못 이어졌으면 눌러서 목록에서 다시 고르세요.', when: (d) => d.shown('#rdErpUnlink') },
      { label: '잇기 끊기', at: '#rdErpUnlink', say: '두 번 눌러야 끊깁니다. 끊으면 집행 금액을 다시 손으로 적습니다.' },
      { label: '안 쓰는 비목 숨기기', go: 'rnd.set' },
    ],
    steps: [
      {
        id: 'sure', at: '#rdErpUnlink.armed', title: '정말 끊으려면 한 번 더 누르세요', do: 'click', done: () => false,
        say: '끊으면 집행 금액을 다시 손으로 적습니다. 그만두려면 3초만 기다리세요.',
      },
      {
        id: 'hand', at: '#rdBudget input[data-k="used"]', title: '이제 집행 금액을 손으로 고치세요', do: 'look',
        say: '마지막에 받은 승인액이 그대로 적혀 있습니다. 다른 과제에 이으려면 아래의 ‘rERP 과제 잇기’를 누르세요.',
        when: (d) => d.last('#rdErpUnlink') && !d.shown('#rdErpUnlink'),   // 방금 일부러 끊은 사람에게 곧바로 다시 이으라고 하지 않는다
      },
      {
        id: 'wait', at: '#rdErpInfo', title: 'rERP에서 받는 동안 기다리세요', do: 'look', done: () => false,
        say: '몇 초 걸립니다. 다 받으면 비목별 잔액이 아래에 나오고, 과제를 못 찾으면 고를 목록이 나옵니다.',
        when: (d) => d.shown('#rdErp.busy'),
      },
      {
        id: 'why', at: '#rdErpMsg.error', title: '못 받은 까닭을 보세요', do: 'look',
        say: '로그인이 필요하다고 하면 e-Class에 로그인하고 돌아와 다시 받으세요.',
      },
      {
        id: 'again', at: '#rdErpRefresh:enabled', title: '둥근 화살표를 눌러 다시 받으세요', do: 'click', done: () => false,
        say: '로그인했거나 잠시 지났으면 다시 해 보세요. 못 받아도 마지막에 받은 금액은 그대로 보입니다.',
        when: (d) => d.shown('#rdErpMsg.error'),
      },
      {
        id: 'link', at: '#rdErpLink:enabled', title: '‘rERP 과제 잇기’를 누르세요', do: 'click', done: () => false,
        say: '과제번호나 과제명으로 찾아 잇습니다. 이으면 손으로 적은 집행은 승인액으로 바뀌고, 끊어도 되돌아오지 않습니다.',
        when: (d) => !d.shown('#rdErpUnlink') && !d.shown('#rdErpPick'),
      },
      {
        id: 'pick', at: '#rdErpSelect', title: '이을 과제를 고르세요', do: 'select', eg: '★ 해상풍력 케이블 진단 기술 개발',
        say: '★는 이름이 비슷한 과제입니다. 과제번호와 책임자를 보고 고르세요.',
        done: (d) => d.filled('#rdErpSelect'),
      },
      {
        id: 'ok', at: '#rdErpPickOk', title: '‘잇기’를 누르세요', do: 'click', done: () => false,
        say: '이으면 바로 잔액을 받아 표로 보여 줍니다.',
      },
      {
        id: 'table', at: '#rdErpTable table', title: '비목별 잔액을 확인하세요', do: 'look',
        say: '카드로 쓰고 청구하지 않은 돈은 합계 바로 위 줄에 따로 셉니다. 금액은 원 단위입니다.',
      },
      {
        id: 'sum', at: '#rdIncRow', title: '집행에 무엇을 더할지 고르세요', do: 'choose', among: 'label', optional: true,
        say: '‘미청구’는 카드로 썼지만 청구 전인 돈, ‘사용계획(예상 비용)’은 앞으로 쓸 돈입니다.',
      },
      { ...NEXT_STAFF, when: (d) => d.shown('#rdErp') },
    ],
    qa: [
      { q: '미청구 금액은 무엇인가요?', a: '이 과제의 카드로 썼지만 아직 청구하지 않은 돈입니다. 예산 칸 맨 위의 ‘미청구’를 켜면 연구활동비의 집행에 더해서 잔액을 보여 줍니다.' },
      { q: 'rERP에서 과제를 못 찾는다고 나와요', a: '과제번호가 다르거나 진행 중이 아닌 과제입니다. 목록에서 ★가 붙은 비슷한 이름을 고르거나, 연필을 눌러 과제번호를 고친 뒤 다시 이으세요.' },
      { q: '예상 비용은 어디서 적나요?', a: '여기서는 보기만 합니다. R&D ERP 현황 확장의 과제 표에서 적으면, 공유를 켠 과제는 여기에도 나옵니다.' },
    ],
  },

  {
    id: 'rnd.acct', mode: 'rnd', title: '회계 예산',
    about: '회계의 계정과목마다 올해 예산과 쓴 금액, 더 쓸 수 있는 금액을 봅니다.',
    key: which,
    when: (d) => d.open('#rdAcctBox') && d.last('#rdAcctBox'),
    enter: [
      ...BACK, YEAR,
      {
        id: 'info', at: '#rdInfo > summary .summary-detail', title: '‘과제 정보’부터 펼치세요', do: 'click',
        say: '회계 I/O를 저장한 과제에만 회계 예산이 나옵니다. 찾아 둔 코드를 여기서 저장합니다.', done: (d) => d.open('#rdInfo') || d.has('#rdAcctBox'),
      },
      { id: 'io', at: '#rdIoSave', title: '맞으면 ‘이 코드로 저장’을 누르세요', do: 'click', say: '저장하면 예산 칸의 맨 아래에 ‘회계 예산’ 줄이 나옵니다.', done: (d) => d.has('#rdAcctBox') },
      { id: 'open', at: '#rdAcctBox > summary', title: '‘회계 예산’을 펼치세요', do: 'click', fold: true, say: '예산 칸의 맨 아래 줄입니다. 회계 I/O를 저장한 과제에만 나옵니다.', done: (d) => d.open('#rdAcctBox') },
    ],
    can: [
      { label: '지금 다시 받기', at: '#rdAcctRefresh', say: '과제를 열 때 10분이 지났으면 저절로 받습니다. 방금 바뀐 것을 보려면 누르세요.' },
      { label: '회계 I/O 바꾸기', go: 'rnd.form' },
    ],
    steps: [
      {
        id: 'wait', at: '#rdAcctMsg', title: '회계에서 받는 동안 기다리세요', do: 'look', done: () => false,
        say: '몇 초 걸립니다. 다 받으면 계정과목마다의 금액이 여기에 나옵니다.',
        when: (d) => d.says('#rdAcctMsg', /받는 중/),
      },
      {
        id: 'login', at: '#rdAcctLogin', title: '‘eclass 로그인’을 누르세요', do: 'click',
        say: '회계는 e-Class를 거쳐 들어갑니다. 새 탭에서 로그인하고 여기로 돌아오세요.',
      },
      {
        id: 'again', at: '#rdAcctRefresh', title: '둥근 화살표를 눌러 다시 받으세요', do: 'click', done: () => false,
        say: '아래 글이 못 받은 까닭입니다. 로그인했거나 잠시 지났으면 다시 해 보세요.',
        when: (d) => d.shown('#rdAcctMsg.bad') || d.shown('#rdAcctLogin') || d.says('#rdAcctMsg', /아직 받지 못했습니다/),
      },
      {
        id: 'table', at: '#rdAcctTable', title: '계정과목별 잔액을 확인하세요', do: 'look',
        say: '오른쪽 끝의 ‘가용’이 더 쓸 수 있는 금액입니다. 올해 회계연도의 원 단위 금액이라 어느 차년도를 보든 같습니다.',
      },
      { ...NEXT_STAFF, when: (d) => d.shown('#rdAcctBox') },
    ],
    qa: [
      { q: '예산 칸과 회계 예산은 무엇이 다른가요?', a: '예산 칸은 계획서의 비목이고 차년도마다 다릅니다. 회계 예산은 회계의 계정과목이고 올해 회계연도 기준입니다.' },
      { q: '이 표는 어디에 쓰이나요?', a: '공문 탭의 구매의뢰에서 이 과제를 고르면 계정과목과 예산금액이 이 표에서 채워집니다.' },
    ],
  },

  {
    id: 'rnd.budget', mode: 'rnd', title: '예산 적기',
    about: '비목마다 계획과 집행 금액을 적고, 저절로 세는 잔액과 집행률을 봅니다.',
    key: which,
    when: (d) => d.open('#rdBudgetBox') && d.last('#rdBudgetBox') && !d.last('#rdErp, #rdAcctBox'),
    enter: [
      ...BACK, YEAR,
      { id: 'open', at: '#rdBudgetBox > summary', title: '‘예산’을 펼치세요', do: 'click', say: '차년도 단추 아래의 첫 칸입니다.', done: (d) => d.open('#rdBudgetBox') },
    ],
    can: [
      { label: '비목 줄 빼기', at: '#rdBudget [data-del]', say: '줄 끝의 ×입니다. 금액이 적힌 줄은 두 번 눌러야 빠집니다.', care: '적힌 금액도 함께 지워지고, 줄을 다시 더하는 단추는 없습니다.' },
      { label: '안 쓰는 비목 숨기기', go: 'rnd.set' },
      { label: 'rERP 집행내역 보기', go: 'rnd.erp', when: (d) => d.shown('#rdErp') },
      { label: '바뀐 까닭 적기', go: 'rnd.change', when: (d) => d.says('#rdChangeState', /사유 없음/) },
      { label: '예산 표 복사하기', at: '#rdBudgetCopy', say: '비목별 계획·집행·잔액·집행률이 엑셀이나 한글 표에 그대로 붙습니다.' },
    ],
    steps: [
      {
        id: 'sure', at: '#rdBudget .armed', title: '정말 빼려면 한 번 더 누르세요', do: 'click', done: () => false,
        say: STOP, care: '이 비목 줄이 적힌 금액과 함께 지워지고, 줄을 다시 더하는 단추는 없습니다.',
      },
      PLAN_MONEY,
      {
        id: 'locked', at: (d) => d.nodes('#rdBudget input[data-k="used"]').find((n) => n.readOnly && n === d.doc.activeElement) || null, title: '집행 대신 계획만 고치세요', do: 'look',
        say: 'rERP에 이어진 비목의 집행은 승인액으로 채워져 잠겨 있습니다. 손으로 적으려면 ‘rERP 집행내역’에서 ‘끊기’를 누르세요.',
      },
      // 방금 계획을 고쳤으면(상태 줄이 알린다) 까닭부터 — 전에 남은 것까지 여기서 재촉하지는 않는다.
      { ...WHY_CHANGED, when: (d) => d.says('#rdStatus', /계획이 바뀌어/) && d.says('#rdChangeState', /사유 없음/) && !inBudget(d) },
      {
        id: 'fix', at: '#rdBudget', title: '더 적거나 고칠 칸을 누르세요', do: 'look', done: () => false,
        say: '숫자를 적고 다른 곳을 누르면 저장됩니다. 적어 둔 계획을 바꾸면 변경이력에 한 줄이 저절로 남습니다.',
        when: (d) => written(d, '#rdBudget input[data-k="plan"]'),
      },
      LINK_ERP,
      USED_MONEY,
      { ...NEXT_STAFF, when: (d) => d.shown('#rdBudget .rd-brow') },
    ],
    qa: [
      { q: '예산 금액은 어떤 단위인가요?', a: '예산 칸은 천원 단위입니다. 1.5억이나 150만처럼 적어도 바꿔 줍니다. 아래의 rERP와 회계 표는 원 단위 그대로입니다.' },
      { q: '집행 금액이 잠겨서 못 고쳐요', a: 'rERP 과제에 이어진 비목은 승인액으로 채워져 손으로 고치지 못합니다. ‘rERP 집행내역’에서 ‘끊기’를 두 번 누르거나 ‘R&D 설정’에서 rERP 집행내역을 끄면 다시 적을 수 있습니다.' },
      { q: '비목을 새로 더하고 싶어요', a: '줄을 더하는 단추는 없습니다. 비목은 계획서에서 오니, 쓰지 않는 줄의 비목 이름을 눌러 고쳐 쓰거나 계획서 YAML을 고쳐 다시 넣으세요.' },
    ],
  },

  {
    id: 'rnd.info', mode: 'rnd', title: '과제 정보',
    about: '과제명·과제번호·책임자·연구기간을 보고, 전자결재와 회계에서 쓸 번호를 확인해 저장합니다.',
    key: which,
    when: (d) => d.open('#rdInfo') && d.last('#rdInfo'),
    enter: [
      ...BACK,
      { id: 'open', at: '#rdInfo > summary .summary-detail', title: '‘과제 정보’를 펼치세요', do: 'click', say: '과제 이름 줄의 오른쪽 끝에 있습니다.', done: (d) => d.open('#rdInfo') },
    ],
    can: [
      { label: '과제 정보 고치기', go: 'rnd.form' },
      { label: '다음 차년도 넣기', at: '#rdHeadYear', say: '달력 아이콘을 누르면 아직 없는 차년도가 골라진 채 문서를 넣는 카드가 열립니다.' },
      { label: '과제 폴더 링크 복사', at: '#rdHeadLink', say: '사슬 아이콘입니다. 과제 폴더가 아직 없으면 공유 폴더 전체의 링크가 복사됩니다. 공유를 켜지 않았으면 설정 → Plus가 열립니다.', care: '이 링크를 받은 회사 사람은 누구나 그 폴더의 파일을 고칠 수 있습니다.' },
      { label: 'R&D 설정 열기', go: 'rnd.set' },
    ],
    steps: [
      {
        id: 'job', at: '#rdJobList .rd-job-cand', title: '찾은 Job Id가 맞는지 보세요', do: 'look',
        say: '과제명이 가장 비슷한 것을 골라 두었습니다. 책임자도 보고, 다르면 다른 줄을 누르세요. 맞는 것이 없으면 저장하지 말고 넘어가세요.',
      },
      {
        id: 'jobSave', at: '#rdJobSave', title: '맞으면 ‘이 번호로 저장’을 누르세요', do: 'click', done: () => false,
        say: '전자결재에서 공문을 쓸 때 이 번호로 과제를 찾습니다.',
      },
      {
        id: 'jobRetry', at: '#rdJobRetry', title: '로그인했으면 ‘다시 찾기’를 누르세요', do: 'click', optional: true,
        say: '전자결재의 과제 목록에서 Job Id를 다시 찾습니다. 번호를 알면 연필을 눌러 직접 적어도 됩니다.',
        when: (d) => !d.says('#rdJobMsg', /비슷한 과제.*없습니다/),
      },
      {
        id: 'io', at: '#rdIoList .rd-job-cand', title: '찾은 회계 I/O가 맞는지 보세요', do: 'look',
        say: '과제명이 가장 비슷한 것을 골라 두었습니다. 다르면 다른 줄을 누르고, 맞는 것이 없으면 저장하지 말고 넘어가세요.',
      },
      {
        id: 'ioSave', at: '#rdIoSave', title: '맞으면 ‘이 코드로 저장’을 누르세요', do: 'click', done: () => false,
        say: '저장하면 예산 칸에 회계 예산이 나오고, 구매의뢰의 예산 내역도 이 코드로 채워집니다.',
      },
      {
        id: 'ioLogin', at: '#rdIoLogin', title: '‘eclass 로그인’을 누르세요', do: 'click', optional: true,
        say: '회계는 e-Class를 거쳐 들어갑니다. 로그인하고 돌아와 ‘다시 찾기’를 누르세요.',
      },
      {
        id: 'ioRetry', at: '#rdIoRetry', title: '회계 I/O를 ‘다시 찾기’로 찾으세요', do: 'click', optional: true,
        say: '회계의 과제 목록에서 다시 찾습니다. 코드를 알면 연필을 눌러 직접 적어도 됩니다.',
        when: (d) => !d.says('#rdIoMsg', /비슷한 회계 과제.*없습니다/),
      },
      {
        id: 'wait', at: (d) => d.nodes('#rdJobMsg, #rdIoMsg').find((n) => d.visible(n) && /찾는 중/.test(n.textContent)) || null, title: '번호를 찾는 동안 기다리세요', do: 'look', done: () => false,
        say: '전자결재와 회계에서 이 과제를 찾고 있습니다. 나오면 맞는지 보고 저장하면 됩니다.',
      },
      {
        id: 'byHand', at: '#rdEdit', title: '번호를 알면 연필을 눌러 적으세요', do: 'click', optional: true,
        say: '이름이 비슷한 과제가 없어 번호를 찾지 못했습니다. 모르면 비워 두어도 됩니다.',
        when: (d) => d.says('#rdJobMsg', /비슷한 과제.*없습니다/) || d.says('#rdIoMsg', /비슷한 회계 과제.*없습니다/),
      },
      {
        id: 'meta', at: '#rdMeta', title: '적힌 내용이 맞는지 보세요', do: 'look',
        say: '틀린 것이 있으면 과제 이름 옆의 연필을 눌러 고칩니다.',
      },
      {
        id: 'close', at: '#rdInfo > summary .summary-detail', title: '다 봤으면 ‘과제 정보’를 접으세요', do: 'click', done: () => false,
        say: '한 번 더 누르면 접히고 아래 예산으로 이어집니다.',
      },
    ],
    qa: [
      { q: 'Job Id는 무엇인가요?', a: '전자결재에서 과제를 찾을 때 쓰는 번호입니다. 저장해 두면 공문을 쓸 때 과제를 저절로 고릅니다.' },
      { q: '회계 I/O는 무엇인가요?', a: '회계에서 과제마다 붙인 코드입니다. 저장해 두면 계정과목별 예산을 받아 보고 구매의뢰의 예산 내역도 채웁니다.' },
    ],
  },

  {
    id: 'rnd.home', mode: 'rnd', title: 'R&D 과제',
    about: '과제마다 차년도별로 예산·참여인력·계획·진행 기록·변경이력을 한자리에서 봅니다.',
    key: which,
    enter: [...BACK, YEAR],
    can: [
      { label: '차년도 바꿔 보기', at: '#rdYears', do: 'choose', say: '누르면 그 차년도의 예산과 기록으로 바뀝니다. 점선은 아직 내용이 없는 차년도입니다.' },
      { label: '새 과제 만들기', go: 'rnd.add' },
      { label: '예산 금액 고치기', go: 'rnd.budget' },
      { label: '시험·회의 기록 남기기', go: 'rnd.log' },
      { label: '바뀐 내용 반영하기', go: 'rnd.change' },
      { label: '과제 정보 고치기', go: 'rnd.form' },
    ],
    steps: [
      OTHER_ALIAS('#rdAliasIn'),
      {
        id: 'alias', at: '#rdAliasIn', title: '짧은 별칭을 지으세요', do: 'type', eg: '케이블 진단',
        say: '과제 단추와 제목에 긴 과제명 대신 보입니다. 다른 과제와 겹치지 않게 지으세요.',
        done: (d) => d.filled('#rdAliasIn'),
      },
      {
        id: 'aliasSet', at: '#rdAliasSet', title: '‘정하기’를 누르세요', do: 'click', done: () => false,
        say: '나중에 과제 이름 옆의 연필에서 바꿀 수 있습니다.',
      },
      {
        id: 'period', at: '#rdEdit', title: '연필을 눌러 연구기간을 적으세요', do: 'click', done: () => false,
        say: '시작일과 종료일이 있어야 차년도가 나뉘고 어느 것이 올해인지 정해집니다.',
        when: (d) => d.says('#rdYearNote', /연구기간 미정/),
      },
      {
        id: 'revised', at: '#rdgDiff', title: '고친 내용이 나왔으니 확인하세요', do: 'look',
        say: '‘변경 및 이력 관리’에서 바뀔 곳을 보고 ‘반영’을 눌러야 과제가 바뀝니다.',
      },
      {
        id: 'info', at: '#rdInfo > summary .summary-detail', title: '‘과제 정보’에서 번호를 확인하세요', do: 'click', optional: true,
        say: '전자결재와 회계에서 이 과제로 보이는 번호를 찾아 두었습니다. 맞으면 저장만 누르면 됩니다.',
        when: (d) => d.nodes('#rdJobSave, #rdIoSave').some((n) => !n.closest('.hidden')),
        done: (d) => seen(d, '#rdInfo', '#rdBody'),
      },
      PLAN_MONEY,
      LINK_ERP,
      USED_MONEY,
      {
        id: 'staff', at: '#rdRosterBox > summary', title: '‘참여인력’을 펼치세요', do: 'click', optional: true,
        say: '행정 담당을 적어 두면 이 과제의 공문마다 참조자로 저절로 들어갑니다.',
        done: (d) => seen(d, '#rdRosterBox', '#rdPlanBox, #rdLogBox, #rdChangeBox') || d.nodes('#rdSupport .rd-support-row').length > 0,
      },
      WHY_CHANGED,
      {
        id: 'log', at: '#rdLogBox > summary', title: '‘진행 기록’에 한 일을 남기세요', do: 'click',
        say: '눌러서 펼치면 날짜와 함께 한 줄로 적는 칸이 있습니다.',
        done: (d) => seen(d, '#rdLogBox'),
      },
      {
        id: 'copy', at: '#rdCopy', title: '보고할 때 ‘요약 복사’를 누르세요', do: 'click', optional: true,
        say: '이 차년도의 예산·인력·계획·기록·변경이력이 글로 복사됩니다. 메일이나 문서에 붙여 넣으세요.',
      },
    ],
    qa: [
      { q: '여기 적은 것은 누가 볼 수 있나요?', a: '이 브라우저에만 남습니다. 설정 → Plus에서 공유를 켠 과제만 공유 폴더로 나가고, 진행 기록은 그래도 나가지 않습니다.' },
      { q: '다른 PC로 옮기려면 어떻게 하나요?', a: '맨 아래 ‘JSON 저장’으로 받은 파일을 다른 PC의 ‘JSON 불러오기’에 넣으세요. 그 PC에 과제가 하나도 없으면 단추가 보이지 않으니 아무 과제나 먼저 더하세요.' },
    ],
  },
];
