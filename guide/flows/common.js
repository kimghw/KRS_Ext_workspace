// 어느 탭에나 있는 것의 안내 — 맨 아래의 Help Chat 줄과 머리의 단추들. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 갈래(mode)가 'any' 다. when 이 있는 것은 그 자리를 만졌을 때 탭의 장면보다 먼저 서고, when 이 없는 것은 둘러보기라 고르거나 물었을 때만 선다(engine.js).

export default [
  {
    id: 'any.help', mode: 'any', title: 'Help Chat',
    about: '패널이 기대와 다르게 움직이거나 고치고 싶은 점을 적으면, 이 PC의 Claude Code가 확장을 직접 고칩니다.',
    when: (d) => d.shown('#helpbar') && d.last('#helpbar'),
    can: [
      { label: '화면의 한 곳 짚어 주기', at: '#panelCap', say: '누른 뒤 패널에서 문제가 있는 곳을 누르면 그 부분이 요청에 붙습니다. 다 골랐으면 Esc를 누르세요.' },
      { label: '새 이야기로 시작하기', at: '#helpNew', say: '앞의 결과를 지우고, 다음 요청을 이전 대화와 잇지 않습니다.' },
      { label: '이 줄 숨기기', go: 'settings.llm' },
    ],
    steps: [
      {
        id: 'setup', at: '#helpSetup', title: '‘설정 프롬프트 복사’를 누르세요', do: 'click',
        say: '이 PC의 Claude와 아직 이어지지 않았습니다. 복사한 글을 Claude Code에 붙여 넣으면 연결해 줍니다.',
      },
      {
        id: 'wait', at: '#helpRow', title: '고치는 동안 하던 일을 하세요', do: 'look',
        say: '패널을 닫아도 계속됩니다. 줄을 누르면 지금 무엇을 하는지 펼쳐 볼 수 있습니다.',
        when: (d) => d.shown('#helpStop'),
      },
      {
        id: 'apply', at: '#helpApply', title: '‘적용’을 눌러 바뀐 것을 쓰세요', do: 'click',
        say: '확장을 다시 불러오느라 패널이 닫힙니다. 다시 열면 고친 대로 움직입니다. 적던 것이 있으면 먼저 마치세요.',
      },
      {
        id: 'write', at: '#helpText:enabled', title: '안 되는 점을 한 줄로 적으세요', do: 'type', eg: '현황에서 취소를 눌러도 줄이 남아 있어요',
        say: '어느 화면에서 무엇을 눌렀고 어떻게 됐는지 적으면 빨리 찾습니다.',
        done: (d) => d.filled('#helpText'),
      },
      {
        id: 'send', at: '#helpSend:enabled', title: '‘보내기’를 누르세요', do: 'click',
        say: 'Enter를 눌러도 됩니다. 몇 분쯤 걸리고, 끝나면 이 줄에 결과가 나옵니다.',
        care: '보내면 이 PC의 확장 코드를 실제로 고칩니다.',
        when: (d) => d.filled('#helpText'),
      },
    ],
    qa: [
      { q: '패널이 이상하게 움직이면 어떻게 하나요?', a: '맨 아래 Help Chat 줄에 안 되는 점을 적어 보내세요. 이 PC의 Claude Code가 확장을 직접 고치고, ‘적용’을 누르면 바뀝니다.' },
      { q: 'Help Chat과 질문하기는 무엇이 다른가요?', a: '질문하기는 쓰는 법을 알려 주기만 합니다. Help Chat은 확장의 코드를 고칩니다.' },
    ],
  },

  {
    id: 'any.head', mode: 'any', title: '머리의 단추',
    about: '어느 탭에서나 위에 있는 단추들입니다. 하나씩 무엇을 하는지 보여 드립니다.',
    steps: [
      { id: 'teams', at: '#teamsNotes', title: 'Teams의 나와의 채팅을 엽니다', say: '지금 탭 바로 옆에 열립니다. 설정 → 일반에서 이 단추를 숨길 수 있습니다.', do: 'look' },
      { id: 'guide', at: '#guideToggle', title: '이 안내를 켜고 끕니다', say: '켜 둔 채 패널을 닫으면 다음에 열 때도 켜져 있습니다.', do: 'look' },
      { id: 'ask', at: '#guideAsk', title: '모르는 것을 묻는 단추입니다', say: '하려는 일을 적으면 답하고, 그 화면까지 데려다줍니다.', do: 'look' },
      { id: 'home', at: '#homeCard', title: 'e-Class 홈에 카드를 붙입니다', say: '홈 맨 위에 내 예약과 근태가 보입니다. 누를 때마다 켜고 끄며, 파란색이면 켜진 것입니다.', do: 'look' },
      { id: 'bridge', at: '#cliGuideHead', title: 'Claude를 이을 글을 복사합니다', say: '아직 이어지지 않아서 보이는 단추입니다. 복사한 글을 이 PC의 Claude Code에 붙여 넣으세요.', do: 'look' },
      { id: 'git', at: '#gitSync', title: '확장의 새 버전을 받습니다', say: '받을 것이 있을 때만 보입니다. 누르면 받고, 확장을 다시 불러와야 하면 알려 줍니다.', do: 'look' },
      { id: 'wide', at: '#openInTab', title: '패널을 탭에서 넓게 봅니다', say: '보던 화면 그대로 크롬 탭에 열립니다.', do: 'look' },
      { id: 'refresh', at: '#refresh', title: '지금 화면을 다시 읽습니다', say: '예약이나 신청이 방금 바뀌었는데 보이지 않으면 누르세요.', do: 'look' },
      { id: 'gear', at: '#settingsShortcut', title: '설정을 여닫습니다', say: '보이는 탭·내 이름, Claude와 서버 연결, 과제 자료 공유를 정합니다.', do: 'look' },
    ],
    qa: [
      { q: '머리의 단추들은 무엇을 하나요?', a: '나와의 채팅·가이드·질문하기·홈 카드·탭에서 보기·새로고침·설정입니다. ‘화면에서 보여주기’를 누르면 하나씩 짚어 드립니다.' },
    ],
  },
];
