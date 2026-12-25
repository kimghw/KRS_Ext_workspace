// 설정 화면의 안내 — 머리의 톱니로 여는 네 갈래(일반 · LLM · 연결 · Plus). 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 켜고 끄는 것은 스위치 하나가 아니라 그 줄 전체(.check-row)를 가리킨다 — 무엇을 켜는지가 줄의 글에 있다.

/** Claude Code 가 이어졌는가 — '연결됨' 배지. 확인 중에는 아직 아니다. */
const cliOn = (d) => d.shown('#cliState.on');
/** API 키만 쓰는 PC — 배지는 '없음' 으로 남아도 말로 찾기·문서 읽기는 된다. */
const keyOn = (d) => d.says('#apiKeyState', /저장됨/);

/** 공유 폴더와 한 번은 맞췄는가 — 그 뒤로는 연결 확인을 권하지 않는다. */
const synced = (d) => d.says('#rdShareState', /^맞춤/);
/** 연결 확인이 잘 끝났는가. 확인하는 중의 글도, 주소 복사의 글도 같은 줄에 적힌다. */
const probed = (d) => synced(d) || (d.enabled('#plusProbe') && d.says('#plusProbeState:not(.error)', /^(?:연결됨|밑폴더가 아직 없습니다)/));

export default [
  {
    id: 'settings.llm', mode: 'settings', title: 'Claude 연결',
    about: '말로 찾기·말로 채우기·문서 읽기에 쓸 Claude를 이 PC의 Claude Code나 API 키로 잇습니다.',
    when: (d) => d.shown('#setLlm'),
    enter: [
      { id: 'pane', at: '#setTabLlm', title: '‘LLM’을 누르세요', say: 'Claude를 잇는 설정이 여기 모여 있습니다.', do: 'click', done: (d) => d.shown('#setLlm') },
    ],
    can: [
      { label: '연결 다시 확인하기', at: '#cliCheck', say: '누르면 이 PC의 Claude Code에 닿는지 다시 봅니다. 옆의 표시가 ‘연결됨’이면 됩니다.' },
      { label: '연결로 되는 일 보기', at: '#cliHelp > summary', say: '말로 찾기·문서 읽기·GitHub 받기 같은 일이 지금 어느 길로 되는지 나옵니다.' },
      { label: 'Help Chat 줄 숨기기', at: '.check-row:has(#helpChatShow)', say: '끄면 패널 맨 아래의 줄만 사라집니다. 돌고 있던 일은 그대로 계속됩니다.' },
      { label: '메일·Teams 서버 잇기', go: 'settings.conn' },
    ],
    steps: [
      {
        id: 'guide', at: '#cliGuide', title: '‘연결 지침 복사’를 누르세요', do: 'click',
        say: '복사한 글을 이 PC의 Claude Code나 Codex에 붙여 넣으면 연결까지 해 줍니다.',
        when: (d) => !keyOn(d),
      },
      {
        id: 'check', at: '#cliCheck', title: '‘다시 확인’을 누르세요', do: 'click',
        say: '연결을 마친 뒤에 누릅니다. 그대로 ‘없음’이면 브라우저를 완전히 껐다 켠 뒤 다시 확인하세요.',
        when: (d) => !keyOn(d),
        done: cliOn,
      },
      {
        id: 'key', at: '#apiKey', title: 'API 키를 넣어도 됩니다', do: 'type', eg: 'sk-ant-…', optional: true,
        say: 'Claude Code를 쓰지 못하는 PC에서만 넣고 Enter를 누르세요. 이것만으로는 Help Chat과 GitHub 받기가 되지 않습니다.',
        when: (d) => !cliOn(d),
        done: keyOn,
      },
    ],
    qa: [
      { q: '말로 찾기 칸이 잠겨 있어요', a: 'Claude가 이어지지 않은 것입니다. 설정의 ‘LLM’에서 ‘연결 지침 복사’를 눌러 Claude Code에 붙여 넣거나, API 키를 넣으면 풀립니다.' },
      { q: 'Claude가 없어도 쓸 수 있나요?', a: '네. 직접 고르고 적는 일은 모두 됩니다. 말로 찾기·말로 채우기와 문서를 읽어 채우는 것만 쉬거나 규칙으로 간단히 읽습니다.' },
    ],
  },

  {
    id: 'settings.conn', mode: 'settings', title: '서비스 연결',
    about: '메일·Teams에 쓰는 이 PC의 서버에 닿는지 확인합니다.',
    when: (d) => d.shown('#setConn'),
    enter: [
      { id: 'pane', at: '#setTabConn', title: '‘연결’을 누르세요', say: '메일·Teams·OneNote 서버를 확인하는 곳입니다.', do: 'click', done: (d) => d.shown('#setConn') },
    ],
    can: [
      { label: '내 메일 주소 바꾸기', at: '#mtUserEmail', do: 'type', eg: 'hong@example.com', say: '비우면 서버가 로그인한 계정을 씁니다. 다른 사서함으로 볼 때만 적으세요.' },
      { label: 'Claude 연결하기', go: 'settings.llm' },
    ],
    steps: [
      {
        id: 'auth', at: '#mtConnAuth', title: '‘열기’를 눌러 로그인하세요', do: 'click',
        say: 'Microsoft 로그인이 새 탭에 열립니다. 로그인한 뒤 ‘연결 확인’을 다시 누르세요.',
      },
      {
        id: 'server', at: '#mtConnState[data-state="offline"]', title: '메일 서버부터 켜세요', do: 'look',
        say: '이 PC의 KR_MS365_mcp 서버가 꺼져 있습니다. 맨 위 ‘MCP 서버’의 ‘서버 시작’을 누른 뒤 ‘연결 확인’을 다시 누르세요.',
      },
      {
        id: 'outlook', at: '#mtProbe', title: 'Outlook의 ‘연결 확인’을 누르세요', do: 'click',
        say: '메일 탭이 쓰는 서버입니다. 옆에 ‘연결됨’이 나오면 보낸 메일의 회신을 추적할 수 있습니다.',
        done: (d) => d.shown('#mtConnState[data-state="ok"]'),
      },
      {
        id: 'teams', at: '#connTeamsCheck', title: 'Teams도 확인해 보세요', do: 'click', optional: true,
        say: '여비증빙을 Teams로 보낼 때 씁니다. ‘연결됨 · 파일 보내기 가능’이 아니면 증빙은 쪽지로 보냅니다.',
        done: (d) => d.says('#connTeamsState', /파일 보내기 가능/),
      },
    ],
    qa: [
      { q: '연결 확인에서 ‘닿지 않음’이 나와요', a: '이 PC의 서버(KR_MS365_mcp)가 꺼져 있는 것입니다. 맨 위 ‘MCP 서버’에서 ‘서버 시작’(처음이면 ‘설치’)을 누른 뒤 ‘연결 확인’을 다시 누르세요.' },
      { q: '서버 주소를 바꿔도 되나요?', a: 'Outlook 주소만 바꿀 수 있고, 이 PC(localhost · 127.0.0.1)의 주소만 됩니다. Teams·OneNote는 정해진 주소를 씁니다.' },
    ],
  },

  {
    id: 'settings.plus', mode: 'settings', title: '과제 자료 공유',
    about: 'R&D 과제의 자료를 OneDrive 공유 폴더로 참여연구원·rERP 확장과 함께 맞춥니다.',
    when: (d) => d.shown('#setPlus'),
    enter: [
      { id: 'pane', at: '#setTabPlus', title: '‘Plus’를 누르세요', say: '과제 자료 공유와 OneDrive 동기화가 있는 곳입니다.', do: 'click', done: (d) => d.shown('#setPlus') },
    ],
    can: [
      { label: '내 PC끼리 맞추기', at: '.check-row:has(#personalOn)', say: '자문·메일의 카드와 파일을 내 OneDrive로 맞춥니다. OneDrive의 KRS-Workspace 폴더는 다른 사람과 공유하지 마세요.' },
      { label: '편집 링크 만들기', at: '#rdShareLink', say: '동료가 자기 설정의 공유 폴더 칸에 붙여 넣으면 같은 폴더를 쓰게 되는 주소를 복사합니다.' },
      { label: '공유 폴더 열어 보기', at: '#rdShareOpen', say: '새 탭에 엽니다.' },
      { label: 'rERP 설정 따르기', at: '#plusFollowReset', say: '여기서 바꾼 칸을 비우고 rERP 확장의 공유 설정을 다시 따릅니다.' },
      { label: '자동으로 공유하기', at: '.check-row:has(#rdShareWith)', say: '켜 두면 새 과제 폴더를 만들 때 참여연구원에게 편집 권한을 줍니다.' },
    ],
    steps: [
      {
        id: 'login', at: '#rdShareOpen:enabled', title: '‘OneDrive 열기’를 눌러 로그인하세요', do: 'click',
        say: 'Microsoft 로그인이 풀렸습니다. 새 탭에서 로그인한 뒤 ‘연결 확인’을 다시 누르세요.',
        when: (d) => d.says('#rdShareState', /로그인하세요/) || d.says('#plusProbeState.error', /로그인하세요/),
      },
      {
        id: 'folder', at: '#rdShareFolder', title: '받은 공유 폴더 주소가 있으면 넣으세요', do: 'type', optional: true,
        eg: 'https://example-my.sharepoint.com/…/shared',
        say: '없으면 비워 둡니다. 그러면 rERP 확장의 설정이나 내 OneDrive의 폴더를 씁니다.',
        done: (d) => d.filled('#rdShareFolder') || synced(d),
      },
      {
        id: 'probe', at: '#plusProbe', title: '‘연결 확인’을 누르세요', do: 'click',
        say: '켜기 전에 폴더에 닿는지 봅니다. 결과는 바로 아래에 나옵니다.',
        done: probed,
      },
      {
        id: 'on', at: '.check-row:has(#rdShareOn)', title: '‘공유 사용’을 켜세요', do: 'click',
        say: '과제 정보·예산 계획·변경이력·연구내용을 폴더와 맞춥니다. 꺼 두면 어디에도 올리지 않습니다.',
        care: '켜는 순간 바로 맞춥니다. 폴더가 없으면 만들고, 참여연구원도 올라간 자료를 봅니다.',
        done: (d) => d.on('#rdShareOn'),
      },
      {
        id: 'scope', at: '.plus-scope', title: '공유할 과제를 고르세요', do: 'choose', among: 'label', optional: true,
        say: '참여하는 과제 전부를 맞추거나, ‘고른 과제만’을 눌러 몇 개만 고릅니다.',
      },
      {
        id: 'items', at: '.plus-items', title: '함께 볼 항목을 켜세요', do: 'choose', among: '.check-row', optional: true,
        say: '예상 비용·연구내용·사업비·변경이력·자문 내역 가운데 켠 것만 맞춥니다.',
      },
      {
        id: 'sync', at: '#rdShareSync:enabled', title: '‘지금 동기화’로 바로 맞추세요', do: 'click', optional: true,
        say: '과제를 고치거나 R&D 탭을 열 때 저절로 맞춥니다. 기다리지 않고 맞추고 싶을 때만 누르세요.',
      },
    ],
    qa: [
      { q: '공유하면 무엇이 올라가나요?', a: '과제 정보·예산 계획·변경이력·연구내용 가운데 켠 것만 올라갑니다. 참여연구원 지급계획과 집행·진행 기록은 이 기기에만 있습니다.' },
      { q: '동료와 같은 폴더를 쓰려면?', a: '‘조직 내 편집 링크’로 주소를 복사해 보내고, 동료는 자기 설정의 공유 폴더 칸에 붙여 넣으면 됩니다.' },
    ],
  },

  {
    id: 'settings.general', mode: 'settings', title: '일반 설정',
    about: '보이는 탭과 내 이름, e-Class 편의 기능을 정하는 곳입니다.',
    enter: [
      { id: 'pane', at: '#setTabGeneral', title: '‘일반’을 누르세요', say: '보이는 탭과 내 이름을 정하는 곳입니다.', do: 'click', done: (d) => d.shown('#setGeneral') },
    ],
    can: [
      { label: 'Claude 연결하기', go: 'settings.llm' },
      { label: '메일 서버 잇기', go: 'settings.conn' },
      { label: '과제 자료 공유하기', go: 'settings.plus' },
      { label: '머리의 단추 알아보기', go: 'any.head' },
      { label: '문제를 개발자에게 알리기', at: '#logCopy', say: '최근 활동 기록이 복사됩니다. 메일이나 채팅에 붙여 넣어 보내세요. 회의 주제와 이름이 들어 있습니다.' },
      { label: '보던 탭으로 돌아가기', at: '#settingsClose', say: 'Esc를 눌러도 됩니다. 바꾼 것은 그때그때 저장되어 있습니다.' },
    ],
    steps: [
      {
        id: 'name', at: '#myName', title: '내 이름을 적으세요', do: 'type', eg: '홍길동', optional: true,
        say: '현황에서 내 예약을 이 이름으로 찾습니다. 비워 두면 e-Class 홈을 열 때 저절로 채워집니다.',
        done: (d) => d.filled('#myName'),
      },
      {
        id: 'tabs', at: '#tabPicks', title: '쓰는 탭만 켜 두세요', do: 'choose', among: '.tab-pick', optional: true,
        say: '끈 탭은 위의 탭 줄에서 사라지고 남은 탭이 넓어집니다. 적어 둔 것은 지워지지 않습니다.',
      },
      {
        id: 'helpers', at: '.set-options:has(#teamsButton)', title: '편의 기능을 켜고 끄세요', do: 'choose', among: '.check-row', optional: true,
        say: '줄 위에 마우스를 올리면 무엇을 하는 기능인지 나옵니다.',
        care: '‘미회람 문서’ 자동 열람을 켜면 문서가 실제로 읽음으로 바뀌고 되돌릴 수 없습니다.',
      },
    ],
    qa: [
      { q: '안 쓰는 탭을 숨길 수 있나요?', a: '네. ‘보이는 탭’에서 끄면 탭 줄에서만 사라집니다. 적어 둔 내용은 지워지지 않고, 다시 켜면 그대로 나옵니다.' },
      { q: '설정은 어떻게 저장하나요?', a: '저장 단추가 없습니다. 스위치는 바로, 글 칸은 Enter를 누르거나 칸을 떠날 때 저장됩니다. 머리의 톱니를 다시 누르면 보던 탭으로 돌아갑니다.' },
    ],
  },
];
