// 메일 탭의 안내 — 보낸 메일 등록 · 회신 추적 · 자문 서류 확인 · 행정 담당에게 송부. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 장면의 차례는 위에 뜨는 것부터다: 송부 창 · 미리보기 → 열어 둔 칸(더하기 · 등록 · 고치기 · 받을 것) → 메일 설정 → 한 건의 상세(끝낸 것 · 자문 · 일반) → 목록(바탕).
// 목록과 상세가 같이 겪는 일(두 번 누르는 단추 · 끊긴 연결 · 붙잡힌 회신 · 정해 줄 회신)은 장면으로 떼지 않고 단계 묶음으로 두어 장면마다 앞에 편다.
// 떼어 두면 3초 만에 앞 화면으로 돌아올 때 그 화면의 안내가 처음부터 다시 시작한다.

/** 보이는 동안은 늘 할 일이다 — 하고 나면 그 자리가 화면에서 사라진다. 같은 일이 여럿이면 다음 것을 이어서 가리킨다. */
const never = () => false;

/** 두 번 눌러야 하는 단추가 한 번 눌린 3초 동안. */
const SURE = [
  {
    id: 'sureDone', at: '#mtClose.armed, #mtList .mt-item-done.armed', title: '끝내려면 한 번 더 누르세요', do: 'click', done: never,
    say: '그만두려면 그대로 두세요. 3초 뒤에 처음으로 돌아갑니다.',
    care: '받아 둔 본문·첨부와 메일 탭에서 내려받은 파일이 지워지고 추적이 끝납니다.',
  },
  {
    id: 'sureRemove', at: '#mtRemove.armed, #mtList .mt-item-remove.armed', title: '지우려면 한 번 더 누르세요', do: 'click', done: never,
    say: '그만두려면 그대로 두세요. 위원별로 보낸 자문 카드면 위원 모두의 등록이 지워집니다.',
    care: '등록과 받아 둔 본문·첨부가 지워집니다. 메일함의 메일은 그대로입니다.',
  },
  {
    id: 'sureClean', at: '#mtClean.armed, #mtList .mt-item-clean.armed', title: '파일을 지우려면 한 번 더 누르세요', do: 'click', done: never,
    say: '그만두려면 그대로 두세요. 3초 뒤에 처음으로 돌아갑니다.',
    care: '다시 받은 본문·첨부와 내려받은 파일이 지워집니다. 회신 기록은 남습니다.',
  },
  {
    id: 'sureCancel', at: '#mtPending .armed', title: '취소하려면 한 번 더 누르세요', do: 'click', done: never,
    say: '그만두려면 그대로 두세요. 3초 뒤에 처음으로 돌아갑니다.',
    care: '이 메일은 저절로 등록되지 않습니다. 보낸 메일은 그대로입니다.',
  },
  {
    id: 'sureDetach', at: '#mtFollowups .armed', title: '떼려면 한 번 더 누르세요', do: 'click', done: never,
    say: '더한 메일만 이 항목에서 빠집니다. 이미 이어진 회신은 그대로 남습니다.',
  },
];

/** Outlook 에 닿지 않는 동안 — 회신을 찾지 못하니 이것부터다. */
const CONNECT = [
  {
    id: 'login', at: '#mtAuth', title: '‘열기’를 눌러 로그인하세요', do: 'click',
    say: 'Outlook 로그인이 풀려 메일을 읽지 못합니다. 로그인 창이 새 탭으로 열립니다. 이미 로그인했으면 ‘새로고침’을 누르세요.',
  },
  {
    id: 'again', at: '#mtRefresh', title: '로그인했으면 ‘새로고침’을 누르세요', do: 'click', done: never,
    say: '‘Outlook 연결됨’으로 바뀌면 회신을 이어서 찾습니다.',
    when: (d) => d.shown('#mtState[data-state="auth"]'),
  },
  {
    id: 'server', at: '#mtRefresh', title: '메일 서버를 켜고 ‘새로고침’을 누르세요', do: 'click', done: never,
    say: '이 PC의 메일 서버에 닿지 않습니다. 켜져 있는데도 안 되면 설정의 ‘연결’에서 확인하세요.',
    when: (d) => d.shown('#mtState:is([data-state="offline"], [data-state="notool"], [data-state="error"])'),
  },
];

/** 상세에서는 기다리는 회신이 아직 없을 때만 — 받아 둔 회신·서류를 보고 정하는 일은 끊겨 있어도 된다. */
const REACH = CONNECT.map((step) => ({ ...step, when: (d) => d.shown('#mtReplies .mt-none') && (!step.when || step.when(d)) }));

/** 메일 보안이 붙잡은 회신과 반송 — 상세의 받은 회신 맨 위에 선다. */
const HELD = [
  {
    id: 'bounce', at: '#mtReplies .mt-held:has(.ndr), #mtReplies .mt-reply.ndr', title: '반송된 주소를 확인하세요', do: 'look',
    say: '보낸 메일이 전달되지 않았을 수 있습니다. 고치기에서 주소를 바로잡고, 메일은 Outlook에서 다시 보내세요.',
  },
  {
    id: 'accept', at: '#mtReplies .mt-held [data-act="accept"]', title: '‘인증 허용+수신’을 누르세요', do: 'click',
    say: '메일 보안이 붙잡아 둔 회신을 받습니다. 결과는 새 탭에 나옵니다.',
    care: '한 번만 눌러도 요청이 나가고, 보낸 사람이 허용 목록에 올라갑니다.',
  },
  {
    id: 'arriving', at: '#mtMsg', title: '20초쯤 기다리세요', do: 'look',
    say: '회신이 받은 편지함에 들어오면 저절로 새로 찾아 아래 받은 회신에 이어 줍니다.',
    when: (d) => d.says('#mtMsg', /인증 허용\+수신을 보냈습니다/),
  },
  {
    id: 'notice', at: '#mtReplies .mt-held:not(:has(.ndr)):not(:has([data-act="accept"])) [data-act="web"]', title: 'Outlook에서 알림을 여세요', do: 'click',
    say: '메일 보안이 붙잡은 회신입니다. 새 탭에 열리는 알림 메일에서 [수신]을 누르면 들어옵니다.',
  },
];

/** Claude가 아직 보고 있거나 정하지 못해 사람이 정할 회신. */
const REPLIES = [
  {
    id: 'checking', at: '#mtConsultList [data-docs="checking"]', title: '확인이 끝날 때까지 기다리세요', do: 'look',
    say: 'Claude가 회신과 첨부를 읽고 있습니다. 스스로 정하지 못한 것만 여기서 물어봅니다.',
  },
  {
    id: 'whose', at: '#mtReplies .mt-reply.pending .mt-link-key', title: '누구의 회신인지 고르세요', do: 'select',
    say: '받을 곳에 없는 주소에서 왔거나 제목만 비슷한 회신입니다. 상관없는 메일이면 그 줄의 ‘거부’를 누르세요.',
    when: (d) => (d.first('#mtReplies .mt-reply.pending .mt-link-key')?.options.length || 0) > 1,
    done: (d) => d.last('.mt-link-key'),
  },
  {
    id: 'link', at: '#mtReplies .mt-reply.pending [data-act="link"]', title: '‘연결’을 누르세요', do: 'click', done: never,
    say: '고른 받을 곳의 회신으로 잇고 수락까지 합니다.',
  },
  {
    id: 'read', at: '#mtReplies .mt-reply.pending.folded .mt-reply-fold', title: '‘확인 필요’ 회신을 펼치세요', do: 'click', optional: true, done: never,
    say: '제목·첨부와 ‘본문 보기’가 나옵니다. 보지 않아도 되면 넘어가세요.',
    when: (d) => !d.shown('#mtReplies .mt-reply.pending:not(.folded)'),
  },
  {
    id: 'decide', at: ['#mtReplies .mt-reply.pending:not(.folded) .mt-reply-acts', '#mtReplies .mt-reply.pending .mt-reply-acts'],
    title: '‘수락’이나 ‘거부’를 누르세요', do: 'choose', among: '[data-act="review"]:enabled', done: never,
    say: '맞는 회신이면 수락합니다. 거부하면 그 받을 곳은 계속 기다립니다. 나중에 바꿀 수 있습니다.',
  },
];

/** 보낸 메일 고르기 — 등록과 메일 더하기가 같은 칸을 쓴다. */
const REG_ROWS = '#mtRegList .mt-reg-row:not(.registered) label';
const picked = (d) => d.enabled('#mtRegGo') || d.on('#mtRegList .mt-reg-row:not(.registered) input');
const PICK = [
  {
    id: 'login', at: '#mtAuth', title: '‘열기’를 눌러 로그인하세요', do: 'click',
    say: 'Outlook 로그인이 풀려 보낸 메일을 읽지 못했습니다. Microsoft 로그인 창이 새 탭으로 열립니다.',
  },
  {
    id: 'retry', at: '#mtRegCancel', title: '‘닫기’를 누르고 다시 시작하세요', do: 'click',
    say: '보낸 메일을 불러오지 못했습니다. 로그인이나 서버를 확인하고 ‘새로고침’을 누른 뒤 다시 여세요.',
    when: (d) => d.shown('#mtRegMsg.error') && !d.shown('#mtRegList .mt-reg-row'),
  },
  {
    id: 'wait', at: '#mtRegMsg', title: '잠시 기다리세요', do: 'look',
    say: '보낸 편지함에서 메일을 읽고 있습니다. 등록하는 중이면 본문과 첨부도 함께 받아 둡니다.',
    when: (d) => d.shown('#mtReg[aria-busy="true"]'),
  },
  {
    id: 'failed', at: '#mtRegList .mt-reg-row.failed', title: '안 된 메일의 까닭을 보세요', do: 'look',
    say: '줄에 까닭이 적혀 있습니다. 그 메일을 다시 골라 한 번 더 할 수 있습니다.',
  },
  {
    id: 'days', at: '#mtRegDays', title: '보이는 기간을 늘리세요', do: 'select', eg: '60일', done: never,
    say: '이 기간에는 고를 메일이 없습니다. 검색어를 적었으면 지우고, 더 오래된 메일이면 기간을 늘리세요.',
    when: (d) => d.shown('#mtReg[aria-busy="false"]') && !d.shown('#mtRegMsg.error') && !d.shown('#mtRegList .mt-reg-row:not(.registered)'),
  },
];
/** 목록이 길거나 이미 찾고 있을 때만 — 몇 통뿐이면 바로 고르는 것이 빠르다. */
const findStep = (say, eg) => ({
  id: 'find', at: '#mtRegQ', title: '목록이 길면 찾아 줄이세요', do: 'type', eg, optional: true, say,
  when: (d) => d.count('#mtRegList .mt-reg-row') > 6 || d.filled('#mtRegQ'),
  done: (d) => d.filled('#mtRegQ') || d.enabled('#mtRegGo'),
});

/** 상세에 떠 있는 메일 — 보낸 메일 머리(제목·보낸 때)가 바뀌면 다른 메일이다. */
const mailKey = (d) => d.text('#mtHeader');
const inDetail = (d) => d.shown('#mtDetail');

/** 추적하고 있는 목록 줄(완료·닫음은 뺀다) — 위원별로 보낸 자문의 ‘완료’ 단추는 끝나지 않은 카드에만 있다. */
const rowsOf = (d) => d.nodes('#mtList .mt-row').filter((row) => !row.querySelector('.mt-item.closed') && (row.querySelector('.mt-item-done') || !row.querySelector('.mt-batch')));
/** 내가 정하거나 볼 것이 있는 받을 곳. 자문은 서류가 다 온 ‘완료’도 넣는다 — 보고 ‘확인’을 눌러야 보낼 수 있다. */
const asking = (n) => n.matches('.review, .held, .failed, .ready')
  || (n.matches('.done') && !!n.closest('.mt-item').querySelector('.mt-people') && /^완료/.test((n.querySelector('.mt-person-state') || n).textContent.trim()));
/** 회신은 왔는데 받을 것이 빠진 받을 곳. */
const lacking = (n) => n.matches('.missing');
/** 그런 받을 곳이 있는 줄에서 지금 누를 것 — 위원별 카드는 접혀 있으면 펴는 줄, 펴 있으면 그 위원의 이름. 한 통짜리는 메일 제목. */
const foldAt = (d, fits) => rowsOf(d).map((row) => row.querySelector('.mt-batch .mt-fold[aria-expanded="false"]')).find((f) => f && [...f.querySelectorAll('.mt-count')].some(fits)) || null;
const personAt = (d, fits) => rowsOf(d).flatMap((row) => [...row.querySelectorAll('.mt-batch .mt-people:not([hidden]) .mt-person')]).find(fits)?.querySelector('.mt-person-open') || null;
const mailAt = (d, fits) => rowsOf(d).find((row) => !row.querySelector('.mt-batch') && [...row.querySelectorAll('.mt-count')].some(fits))?.querySelector('.mt-item-open') || null;

/** 자문 카드의 ‘확인 n · 발송됨 n’ 글로 고른 카드의 단추 — 확인하고 아직 안 보낸 위원이 있는 카드, 자동 송부가 멈춘 카드, 모두 보낸 카드. */
const cardAt = (d, fits, button) => rowsOf(d).find((row) => row.querySelector(button) && fits(row.querySelector('.mt-consult-count')?.textContent || '', row))?.querySelector(button) || null;
const counted = (text, re) => Number(re.exec(text)?.[1] || 0);
const toSend = (text) => !/자동 송부/.test(text) && counted(text, /· 확인 (\d+)/) > counted(text, /· 발송됨 (\d+)/);
const allSent = (text, row) => counted(text, /· 발송됨 (\d+)/) > 0 && [...row.querySelectorAll('.mt-count')].every((n) => /^(발송됨|제외)/.test(n.textContent.trim()));
/** 받을 곳에 없는 사람이 보낸 회신이 있는 줄 — 위원 줄에는 표시가 없고 카드의 글에만 있다. */
const strayAt = (d) => rowsOf(d).find((row) => /연결 필요/.test(row.querySelector('.mt-item-meta')?.textContent || ''))
  ?.querySelector('.mt-item-open, .mt-fold[aria-expanded="false"], .mt-people:not([hidden]) .mt-person-open') || null;

/** @type {import("./index.js").Scene[]} */
export default [
  {
    id: 'mail.handoffAuto', mode: 'mail', title: '자동 송부',
    about: '위원 전원의 필수 서류가 모이면 행정 담당에게 한 번에 보내도록 맡겨 둡니다.',
    when: (d) => d.shown('#mail .mt-pop .mt-auto-info'),
    enter: [
      { id: 'list', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', say: '자동 송부는 목록의 자문 카드에서 켭니다.', do: 'click', done: (d) => d.shown('#mtListBox') },
      { id: 'open', at: '#mtList .mt-item-handoff', title: '자문 카드의 ‘송부’를 누르세요', say: '보낼 내용을 보여 주는 창이 열립니다.', do: 'click', done: (d) => d.shown('#mail .mt-pop') },
      { id: 'auto', at: '#mail [data-pop="auto"]', title: '‘전원 수신 시 자동 송부’를 누르세요', say: '눌리지 않으면 옆에 까닭이 나옵니다.', do: 'click', done: (d) => d.shown('#mail .mt-auto-info') },
    ],
    can: [
      { label: '보낼 내용 고치기', at: '#mail [data-pop="back"]', say: '‘돌아가기’를 누르면 받는 사람·보내는 길·나갈 글을 고치는 화면으로 갑니다.' },
      { label: '자동 송부 끄기', at: '#mail [data-pop="cancel-auto"]', say: '맡겨 둔 것을 그만둡니다. 그 뒤에는 직접 ‘송부’로 보냅니다.' },
    ],
    steps: [
      {
        id: 'why', at: '#mail .mt-auto-info', title: '멈춘 까닭을 보세요', do: 'look',
        say: '위원·서류·받는 사람이 바뀌면 저절로 멈춥니다. 해제한 뒤 다시 켜거나 직접 보내세요.',
        when: (d) => d.says('#mail .mt-auto-info', /자동 송부 중지/),
      },
      {
        id: 'off', at: '#mail [data-pop="cancel-auto"]', title: '‘자동 송부 해제’를 누르세요', do: 'click',
        say: '멈춘 것을 풀면 ‘송부’에서 다시 고를 수 있습니다.',
        when: (d) => d.says('#mail .mt-auto-info', /자동 송부 중지/),
      },
      {
        id: 'info', at: '#mail .mt-auto-info', title: '누구에게 보낼지 확인하세요', do: 'look',
        say: '받는 사람과 보내는 길입니다. 아래에는 대상 위원과 나갈 글이 있습니다.',
        when: (d) => d.shown('#mail [data-pop="approve"]'),
      },
      {
        id: 'approve', at: '#mail [data-pop="approve"]', title: '‘자동 송부 켜기’를 누르세요', do: 'click',
        say: '필수 서류가 모두 모이면 한 번 보냅니다. 패널이 열려 있는 동안에만 확인합니다.',
        care: '이미 모두 받았으면 켜는 즉시 실제로 발송되고 되돌릴 수 없습니다.',
      },
      {
        id: 'close', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '‘닫기’를 누르세요', do: 'click',
        say: '켜 둔 채 창만 닫힙니다. 목록의 카드에 ‘자동 송부 대기’가 붙습니다.',
        when: (d) => d.says('#mail .mt-auto-info', /자동 송부 대기/),
      },
    ],
    qa: [
      { q: '패널을 닫아도 저절로 보내나요?', a: '아니요. 패널이 열려 있는 동안에만 새 메일과 서류를 확인합니다. 닫았다가 다시 열면 이어서 확인합니다.' },
      { q: '자동 송부를 켰는데 멈췄어요', a: '위원·과제·서류나 받는 사람이 바뀌면 잘못 보내지 않게 멈춥니다. 카드의 ‘송부’를 누르면 까닭이 보이고, ‘자동 송부 해제’ 뒤에 다시 켤 수 있습니다.' },
    ],
  },

  {
    id: 'mail.handoff', mode: 'mail', title: '자문 서류 송부',
    about: '확인한 위원의 서류를 PDF로 합쳐 행정 담당에게 보내는 창입니다.',
    when: (d) => d.shown('#mail .mt-pop'),
    enter: [
      { id: 'list', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', say: '위원 모두를 한 번에 보내려면 목록의 자문 카드에서 엽니다.', do: 'click', done: (d) => d.shown('#mtListBox') },
      { id: 'open', at: '#mtList .mt-item-handoff', title: '자문 카드의 ‘송부’를 누르세요', say: '보낼 내용을 보여 주는 창이 열립니다. 아직 보내지는 않습니다.', do: 'click', done: (d) => d.shown('#mail .mt-pop') },
    ],
    can: [
      { label: '받는 사람 바꾸기', at: '#mail [data-pop="change"]', say: '이름이나 사내 ID로 다른 사람을 찾아 고릅니다.' },
      { label: '보내는 길 바꾸기', at: '#mail .mt-pop-ways', do: 'choose', say: 'Teams와 쪽지 가운데 고릅니다. Teams는 약 2.9MB를 넘으면 보낼 수 없습니다.' },
      { label: '전원 모이면 저절로 보내기', at: '#mail [data-pop="auto"]', say: '위원 전원의 필수 서류가 모이면 한 번에 보내게 맡깁니다. 눌리지 않으면 옆에 까닭이 나옵니다.' },
      { label: '보내지 않고 닫기', at: '#mail .mt-pop .mt-actions [data-pop="close"]', say: '창만 닫힙니다. 고친 글은 남지 않습니다. Esc를 눌러도 됩니다.' },
    ],
    steps: [
      {
        id: 'broken', at: '#mail .mt-pop-head [data-pop="close"]', title: '창을 닫고 서류를 먼저 확인하세요', do: 'click',
        say: '보낼 것을 모으지 못했습니다. 적힌 까닭을 본 뒤 오른쪽 위의 ×를 누르세요.',
        when: (d) => d.shown('#mail .mt-pop-body .status.error') && !d.shown('#mail .mt-pop-meta'),
      },
      {
        id: 'wait', at: '#mail .mt-pop-body', title: '서류가 모일 때까지 기다리세요', do: 'look',
        say: '위원마다 서류를 PDF 하나로 합치고 받는 사람을 찾고 있습니다.',
        when: (d) => !d.shown('#mail .mt-pop-meta') && !d.shown('#mail .mt-pop-body .status.error'),
      },
      {
        id: 'sending', at: '#mail [data-pop="send"]', title: '보내는 동안 그대로 두세요', do: 'look',
        say: '파일을 올리고 있습니다. 끝나면 결과가 바로 위에 나옵니다.',
        when: (d) => d.says('#mail [data-pop="send"]', /보내는 중/),
      },
      {
        id: 'who', at: '#mail .mt-pop-q', title: '받는 사람의 이름을 적으세요', do: 'type', eg: '홍길동',
        say: '행정 담당을 저절로 찾지 못했을 때 나옵니다. 사내 ID로도 찾습니다. 없다고 나오면 다르게 적어 보세요.',
        done: (d) => d.shown('#mail .mt-pop-hits') || (d.filled('#mail .mt-pop-q') && !d.shown('#mail .mt-pop .status.error')),
      },
      {
        id: 'search', at: '#mail [data-pop="find"]', title: '‘찾기’를 누르세요', do: 'click',
        say: '맞는 사람이 바로 아래에 나옵니다. Enter를 눌러도 됩니다.',
        done: (d) => d.shown('#mail .mt-pop-hits'),
      },
      {
        id: 'pick', at: '#mail .mt-pop-hits', title: '맞는 사람을 고르세요', do: 'choose', among: '[data-pop="pick"]',
        say: '부서와 사내 ID를 보고 누릅니다. 같은 이름이 있을 수 있습니다.',
      },
      {
        id: 'to', at: '#mail .mt-pop-meta dd:has([data-pop="change"])', title: '받는 사람이 맞는지 보세요', do: 'look',
        say: '과제의 행정 담당이 저절로 들어갑니다. 다르면 ‘바꾸기’를 눌러 다시 찾으세요.',
      },
      {
        id: 'none', at: '#mail .mt-pop-members', title: '위원의 서류부터 확인하세요', do: 'look',
        say: '‘확인’을 누른 위원만 보낼 수 있습니다. 창을 닫고 위원 이름을 눌러 서류를 확인하세요.',
        when: (d) => !d.shown('#mail .mt-pop-member:not(.off)'),
      },
      {
        id: 'members', at: '#mail .mt-pop-members', title: '보낼 위원을 고르세요', do: 'choose', among: '.mt-pop-member:not(.off) label',
        say: '확인했고 아직 보내지 않은 위원은 저절로 골라져 있습니다. 뺄 위원은 체크를 푸세요.',
        when: (d) => d.shown('#mail .mt-pop-member:not(.off)') && d.shown('#mail [data-pop="send"]'),
        done: (d) => d.on('#mail .mt-pop-member input'),
      },
      {
        id: 'blocked', at: '#mail [data-message-error]', title: '보내지 못하는 까닭을 보세요', do: 'look',
        say: '이 글이 사라져야 보낼 수 있습니다. 위원을 빼거나, 보내는 길이나 나갈 글을 바꾸세요.',
        when: (d) => d.text('#mail [data-message-error]') !== '',
      },
      {
        id: 'text', at: '#mail .mt-pop-editor', title: '나갈 글을 읽어 보세요', do: 'look',
        say: '저절로 적힌 제목과 본문을 그 자리에서 고칠 수 있습니다. ‘기본 문구’를 누르면 되돌아갑니다.',
        when: (d) => d.enabled('#mail [data-pop="send"]'),
      },
      {
        id: 'again', at: '#mail .mt-pop .status.error', title: '보내지 못한 까닭을 보세요', do: 'look',
        say: '까닭을 고친 뒤 다시 보내세요. Teams가 안 되면 보내는 길을 쪽지로 바꿔 보세요.',
        when: (d) => d.shown('#mail [data-pop="send"]') && !d.shown('#mail .mt-pop-q'),
      },
      {
        id: 'send', at: '#mail [data-pop="send"]', title: '맞으면 ‘보내기’를 누르세요', do: 'click', done: never,
        say: '고른 위원의 PDF를 ZIP 하나로 묶어 보냅니다. 받는 사람과 위원을 한 번 더 보세요.',
        care: '한 번만 눌러도 실제로 발송되고 되돌릴 수 없습니다. 신분증·통장 사본이 들어 있습니다.',
        when: (d) => d.enabled('#mail [data-pop="send"]'),
      },
      {
        id: 'close', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '‘닫기’를 누르세요', do: 'click',
        say: '보낸 결과가 바로 위에 있습니다. 목록에서 그 위원은 ‘발송됨’으로 보입니다.',
        when: (d) => d.shown('#mail .mt-pop-meta') && !d.shown('#mail [data-pop="send"]'),
      },
    ],
    qa: [
      { q: '‘보내기’가 눌리지 않아요', a: '받는 사람이 있고, 확인한 위원을 한 명 이상 골랐고, 제목과 본문이 있어야 눌립니다. 까닭은 나갈 글 바로 아래에 붉은 글로 나옵니다.' },
      { q: '무엇이 보내지나요?', a: '위원마다 자문의견서와 이력서·동의서·신분증·통장 사본을 PDF 하나로 합치고, 고른 위원의 것을 ZIP 하나에 담아 보냅니다.' },
      { q: '이미 보낸 위원을 다시 보낼 수 있나요?', a: '네. 그 위원을 체크하고 보내면 됩니다. 저절로 골라지지는 않습니다.' },
    ],
  },

  {
    id: 'mail.preview', mode: 'mail', title: '첨부 미리보기',
    about: '메일의 첨부를 내려받지 않고 패널에서 바로 봅니다.',
    when: (d) => d.shown('#mail .mt-preview'),
    enter: [
      {
        id: 'mail', at: ['#mtList .mt-item-open', '#mtList .mt-person-open', '#mtList .mt-fold'], title: '첨부를 볼 메일을 여세요', do: 'click', done: (d) => d.shown('#mtDetail'),
        say: '메일 제목을 누릅니다. 위원별 자문은 카드를 펼친 뒤 위원 이름을 누릅니다.',
      },
      {
        id: 'unfold', at: '#mtReplies .mt-reply.folded .mt-reply-fold', title: '첨부가 온 회신을 펼치세요', do: 'click', done: (d) => d.shown('#mtReplies .mt-att-view'),
        say: '첨부한 파일이 줄마다 나옵니다.',
      },
      {
        id: 'view', at: ['#mtReplies .mt-att-view', '#mtSentAtts .mt-att-view'], title: '파일 옆의 돋보기를 누르세요', do: 'click', done: (d) => d.shown('#mail .mt-preview'),
        say: '저장하지 않고 이 패널에서 봅니다. 볼 수 없는 형식이면 돋보기가 없습니다.',
      },
    ],
    can: [
      { label: '새 탭에서 크게 보기', at: '#mail .mt-preview [data-pv="tab"]', say: '파일 이름 옆의 아이콘입니다. PDF와 그림에만 있습니다.' },
    ],
    steps: [
      { id: 'files', at: '#mail .mt-pv-toc', title: '볼 파일을 고르세요', do: 'choose', among: '[data-pv="goto"]', optional: true, say: '파일이 여러 개면 누른 파일로 바로 내려갑니다.' },
      { id: 'body', at: '#mail .mt-pv-body', title: '내용을 훑어보세요', do: 'look', say: '아래로 내리면 이어서 보입니다. 여기서 본 것은 저장되지 않습니다.' },
      { id: 'close', at: '#mail .mt-preview [data-pv="close"]', title: '다 봤으면 ×를 누르세요', do: 'click', say: '보던 메일로 돌아갑니다. Esc를 눌러도 됩니다.' },
    ],
  },

  {
    id: 'mail.attach', mode: 'mail', title: '메일 더하기',
    about: '같은 일로 뒤에 보낸 정정·독촉 메일을 이 항목에 이어, 그 메일에 온 회신도 함께 셉니다.',
    when: (d) => d.shown('#mtRegHint'),
    enter: [
      {
        id: 'open', at: ['#mtHeader [data-act="add-mail"]', '#mtList .mt-item-add'], title: '메일 더하기를 누르세요', do: 'click', done: (d) => d.shown('#mtRegHint'),
        say: '상세에서는 제목 옆의 편지 아이콘, 목록에서는 카드 아래에 있습니다.',
      },
    ],
    can: [
      { label: '더 오래된 메일 찾기', at: '#mtRegDays', do: 'select', say: '기간을 늘리면 보낸 메일을 다시 읽습니다. 원래 메일보다 뒤에 보낸 것만 보입니다.' },
      { label: '더하지 않고 닫기', at: '#mtRegCancel', say: 'Esc를 눌러도 됩니다.' },
    ],
    steps: [
      ...PICK,
      findStep('더할 메일의 제목이나 받는 사람을 적으면 목록이 바로 줄어듭니다.', '정정 안내'),
      {
        id: 'pick', at: '#mtRegList', title: '이어 붙일 메일을 고르세요', do: 'choose', among: '.mt-reg-row:not(.registered) label',
        say: '받는 사람이나 제목이 닿는 메일은 ‘관련’이 붙어 위에 있습니다. 여러 통을 골라도 됩니다.',
        when: (d) => d.shown('#mtRegList .mt-reg-row:not(.registered)'),
        done: picked,
      },
      {
        id: 'go', at: '#mtRegGo', title: '‘선택 더하기’를 누르세요', do: 'click', done: never,
        say: '이 항목으로 묶고, 그 메일에 이미 온 회신을 바로 찾습니다. 메일이 다시 나가지는 않습니다.',
        when: (d) => d.enabled('#mtRegGo'),
      },
    ],
    qa: [
      { q: '더한 메일을 다시 뺄 수 있나요?', a: '네. 상세의 더한 메일 줄에서 ‘떼기’를 두 번 누르면 빠집니다. 이미 이어진 회신은 남습니다.' },
    ],
  },

  {
    id: 'mail.register', mode: 'mail', title: '보낸 메일 등록',
    about: '이미 보낸 메일을 골라 두면 누가 회신했는지, 무엇을 보내왔는지 저절로 모읍니다.',
    when: (d) => d.shown('#mtReg'),
    enter: [
      {
        id: 'open', at: '#mtRegister', title: '‘메일 등록’을 누르세요', do: 'click', done: (d) => d.shown('#mtReg') && !d.shown('#mtRegHint'),
        say: '보낸 편지함의 최근 메일이 나옵니다. 메일을 다시 보내지는 않습니다.',
      },
    ],
    can: [
      { label: '더 오래된 메일 찾기', at: '#mtRegDays', do: 'select', say: '기간을 늘리면 보낸 메일을 다시 읽습니다. 처음 기간은 메일 설정에서 바꿉니다.' },
      { label: '등록하지 않고 닫기', at: '#mtRegCancel', say: 'Esc를 눌러도 됩니다.' },
    ],
    steps: [
      ...PICK,
      findStep('받는 사람 주소나 메일 제목의 일부를 적으면 목록이 바로 줄어듭니다.', '견적 요청'),
      {
        id: 'pick', at: '#mtRegList', title: '회신을 기다릴 메일을 고르세요', do: 'choose', among: '.mt-reg-row:not(.registered) label',
        say: '여러 통을 한꺼번에 골라도 됩니다. ‘등록됨’은 이미 추적하고 있는 메일입니다.',
        when: (d) => d.shown('#mtRegList .mt-reg-row:not(.registered)'),
        done: picked,
      },
      {
        id: 'go', at: '#mtRegGo', title: '‘선택 등록’을 누르세요', do: 'click', done: never,
        say: '추적을 시작하고 이미 온 회신도 바로 찾습니다. 한 통이면 그 메일이 바로 열립니다.',
        when: (d) => d.enabled('#mtRegGo'),
      },
    ],
    qa: [
      { q: '등록하면 메일이 다시 나가나요?', a: '아니요. 보낸 편지함에서 찾아 회신만 추적합니다. 받는 사람은 아무것도 받지 않습니다.' },
      { q: '보낸 메일이 목록에 없어요', a: '기간을 60일로 늘리거나 받는 사람 주소로 찾아보세요. 방금 보낸 메일은 보낸 편지함에 들어온 뒤에 보입니다.' },
      { q: '참조로 보낸 사람도 기다리나요?', a: '아니요. 받는 사람만 셉니다. 더 기다릴 사람은 등록한 뒤 상세의 ‘받을 곳 추가’로 더하세요.' },
    ],
  },

  {
    id: 'mail.edit', mode: 'mail', title: '받을 곳 고치기',
    about: '회신을 기다리는 사람의 이름과 메일 주소를 고치고 더합니다.',
    when: (d) => d.shown('#mtEdit'),
    enter: [
      {
        id: 'open', at: ['#mtHeader [data-act="edit"]', '#mtList .mt-item-edit'], title: '고치기를 누르세요', do: 'click', done: (d) => d.shown('#mtEdit'),
        say: '상세에서는 제목 옆의 연필 아이콘, 목록에서는 카드 아래에 있습니다.',
      },
    ],
    can: [
      { label: '받을 것 고치기', at: '#mtEdit [data-act="edit-asks"]', say: '회신으로 받을 파일과 확인할 내용을 적는 칸으로 갑니다.' },
      { label: '고치지 않고 닫기', at: '#mtEdit [data-act="edit-close"]', say: '적은 것은 저장되지 않습니다. Esc를 눌러도 됩니다.' },
    ],
    steps: [
      {
        id: 'bad', at: '#mtEdit [aria-invalid="true"]', title: '메일 주소를 바르게 적으세요', do: 'type', eg: 'hong@example.com',
        say: '꼴이 맞지 않거나 이미 있는 주소입니다. 까닭은 아래에 나옵니다.',
        done: (d) => /^\S+@\S+\.\S+$/.test(d.value('#mtEdit [aria-invalid="true"]')) && d.doc.activeElement !== d.first('#mtEdit [aria-invalid="true"]'),
      },
      {
        id: 'rows', at: '#mtEdit .mt-edit-rows', title: '이름이나 주소를 바로 고치세요', do: 'choose', among: 'input',
        say: '주소를 고치면 그 줄에서 새 주소의 회신을 기다립니다. 옛 주소는 ‘고침 전’으로 남습니다.',
        done: (d) => d.filled('#mtEdit [data-f="new"]')
          || d.nodes('#mtEdit .mt-edit-name').some((n) => n.value.trim() !== (n.dataset.init || '').trim())
          || d.nodes('#mtEdit .mt-edit-addr').some((n) => n.value.trim() !== n.dataset.from),
      },
      {
        id: 'new', at: '#mtEdit [data-f="new"]', title: '더 기다릴 사람이 있으면 적으세요', do: 'type', eg: 'hong@example.com', optional: true,
        say: '전달받아 대신 답할 사람처럼, 처음 메일에 없던 주소를 더합니다.',
        done: (d) => d.filled('#mtEdit [data-f="new"]'),
      },
      {
        id: 'save', at: '#mtEdit [data-act="edit-save"]', title: '‘저장’을 누르세요', do: 'click', done: never,
        say: '바꾼 주소의 회신을 바로 한 번 찾습니다. 메일이 다시 나가지는 않습니다.',
      },
    ],
    qa: [
      { q: '주소가 틀려 반송됐어요', a: '여기서 주소를 바꾸면 새 주소의 회신을 기다립니다. 메일은 Outlook에서 따로 다시 보내고, 그 메일은 ‘메일 더하기’로 이으세요.' },
      { q: '자문에서 받을 서류도 여기서 고치나요?', a: '아니요. 자문의 받을 서류는 공문 탭의 자문 카드에서 정하고, 메일 탭에서는 보기만 합니다.' },
    ],
  },

  {
    id: 'mail.asksEdit', mode: 'mail', title: '받을 것 정하기',
    about: '회신으로 받을 파일과 확인할 내용을 적어 두면 받을 곳마다 몇 개가 왔는지 셉니다.',
    when: (d) => d.shown('#mtAsks .mt-asks-edit'),
    enter: [
      {
        id: 'mail', at: '#mtList .mt-item:has(.mt-keys) .mt-item-open', title: '메일 제목을 누르세요', do: 'click', done: (d) => d.shown('#mtDetail'),
        say: '받을 것은 메일마다 정합니다.',
      },
      { id: 'open', at: '#mtAsksTools [data-act="ask-edit"]', title: '받을 것 칸의 단추를 누르세요', do: 'click', done: (d) => d.shown('#mtAsks .mt-asks-edit'), say: '목록이 없으면 ‘받을 것 정하기’, 있으면 ‘고치기’입니다.' },
    ],
    can: [
      { label: 'Claude 제안 받기', at: '#mtAsksBody [data-act="ask-suggest"]:enabled', say: '보낸 메일의 제목·본문·첨부 이름을 Claude에 보내 받을 것을 채웁니다. 고친 뒤 저장하세요.' },
      { label: '고치지 않고 닫기', at: '#mtAsksBody [data-act="ask-cancel"]', say: '적은 것은 저장되지 않고 전에 정한 목록이 그대로 남습니다.' },
    ],
    steps: [
      {
        id: 'suggesting', at: '#mtAsksMsg', title: 'Claude의 제안을 기다리세요', do: 'look',
        say: '보낸 메일을 읽고 받을 것을 고르고 있습니다. 끝나면 줄이 채워집니다.',
        when: (d) => d.says('#mtAsksBody [data-act="ask-suggest"]', /받는 중/),
      },
      {
        id: 'add', at: '#mtAsksBody .mt-asks-add', title: '받을 것을 한 줄 더하세요', do: 'choose', among: '[data-act="ask-add"]',
        say: '파일로 받을 것이면 ‘＋ 파일’, 글로 답받을 것이면 ‘＋ 내용’을 누릅니다.',
        done: (d) => d.shown('#mtAsksBody .mt-ask-row'),
      },
      {
        id: 'name',
        at: (d) => {
          const here = d.doc.activeElement;
          // 방금 더한 줄(처음 값이 빈 칸)이면 적는 동안 그 칸에 머문다. 이미 있던 줄에 들어간 것은 아래의 고치기다.
          if (here?.matches?.('#mtAsksBody [data-f="label"]') && !here.defaultValue) return here;
          return d.nodes('#mtAsksBody [data-f="label"]').find((n) => !n.value.trim()) || null;
        },
        title: '받을 것의 이름을 적으세요', do: 'type', eg: '사업자등록증 사본',
        say: '한 줄에 하나씩 적습니다. 비워 둔 줄은 저장되지 않습니다.',
        done: (d) => d.nodes('#mtAsksBody [data-f="label"]').every((n) => n.value.trim()),
      },
      {
        id: 'fix', at: '#mtAsksBody .mt-asks-rows', title: '고칠 줄을 바꾸거나 지우세요', do: 'choose', among: '[data-f], [data-act="ask-del"]', optional: true,
        say: '이름 옆 칸에는 받았을 때 살펴볼 점을 적습니다. 비워 두어도 됩니다.',
        when: (d) => d.shown('#mtAsksBody .mt-ask-row'),
      },
      {
        id: 'save', at: '#mtAsksBody [data-act="ask-save"]', title: '‘저장’을 누르세요', do: 'click', done: never,
        say: '받을 곳마다 이 목록으로 셉니다. 저장한 뒤에는 Claude가 이 목록을 바꾸지 않습니다.',
      },
    ],
    qa: [
      { q: '받을 것을 꼭 정해야 하나요?', a: '아니요. 정하지 않으면 회신이 왔는지만 셉니다. 등록하면 Claude가 보낸 메일을 읽고 먼저 적어 두니 맞는지만 보셔도 됩니다.' },
      { q: '받을 곳마다 다르게 정할 수 있나요?', a: '아니요. 한 메일의 받을 곳은 모두 같은 목록으로 셉니다. 필요 없는 곳은 그 줄에서 ‘받음’으로 표시하면 됩니다.' },
    ],
  },

  {
    id: 'mail.settings', mode: 'mail', title: '메일 설정',
    about: '회신을 찾는 간격과 세는 방법을 정합니다. 바꾸면 바로 저장됩니다.',
    // 목록·상세 밑에 늘 있는 칸이라, 펴 두었더라도 여기를 만지고 있을 때만 이 화면으로 친다.
    when: (d) => d.open('#mtSettings') && d.last('#mtSettings'),
    enter: [
      { id: 'open', at: '#mtSettings > summary', title: '맨 아래 ‘메일 설정’을 펼치세요', say: '저절로 찾는 간격과 세는 방법이 들어 있습니다.', do: 'click', done: (d) => d.open('#mtSettings') },
    ],
    can: [
      { label: '처음 보일 기간 바꾸기', at: '#mtSentDays', do: 'select', say: '메일을 등록할 때 며칠 전까지 보낸 메일을 먼저 보일지 고릅니다.' },
      { label: '찾는 날수 바꾸기', at: '#mtWindowDays', do: 'type', say: '이보다 오래된 받은 메일에서는 회신을 찾지 않습니다. 늘리면 새로고침이 느려집니다.' },
      { label: 'Outlook 연결 확인하기', go: 'settings.conn' },
    ],
    steps: [
      {
        id: 'auto', at: '#mtAutoMin', title: '저절로 찾을 간격을 정하세요', do: 'type', eg: '10', optional: true,
        say: '몇 분마다 새 회신을 찾을지입니다. 0으로 하면 ‘새로고침’을 누를 때만 찾습니다.',
      },
      {
        id: 'accept', at: '.mt-check:has(#mtRequireAccept)', title: '수락해야 셀지 정하세요', do: 'click', optional: true,
        say: '켜면 회신이 와도 내가 수락해야 받은 것으로 셉니다. 꺼 두면 Claude가 먼저 가립니다.',
      },
      {
        id: 'safe', at: '.mt-check:has(#mtAutoAcceptSent)', title: '자동 인증을 켤지 정하세요', do: 'click', optional: true,
        say: '내가 보낸 메일의 회신이 메일 보안에 붙잡히면 저절로 풀어 받습니다.',
        care: '켜 두면 맞는 회신에 인증 요청이 저절로 나가고, 보낸 사람이 허용 목록에 올라갑니다.',
      },
      {
        id: 'fold', at: '#mtSettings > summary', title: '다 바꿨으면 접으세요', do: 'click', optional: true,
        say: '저장 단추는 없습니다. 바꾼 것은 이미 저장되어 있습니다.',
      },
    ],
    qa: [
      { q: '서버 주소나 내 메일 주소는 어디서 바꾸나요?', a: '머리의 톱니를 눌러 설정을 열고 ‘연결’에서 바꿉니다. 비워 두면 서버에 로그인한 계정을 씁니다.' },
    ],
  },

  {
    id: 'mail.closed', mode: 'mail', title: '끝낸 메일',
    about: '추적을 끝낸 메일입니다. 회신 기록은 그대로 볼 수 있습니다.',
    when: (d) => d.shown('#mtDetail') && d.says('#mtClose', /다시 추적/),
    key: mailKey,
    enter: [
      { id: 'list', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click', done: (d) => d.shown('#mtListBox') || d.says('#mtClose', /다시 추적/), say: '끝낸 메일은 목록의 아래쪽에 있습니다.' },
      {
        id: 'open', title: '끝낸 메일을 누르세요', do: 'click', done: (d) => d.shown('#mtDetail'),
        at: ['#mtList .mt-item.closed .mt-item-open', '#mtList .mt-row:not(:has(.mt-item-done)) .mt-person-open', '#mtList .mt-row:not(:has(.mt-item-done)) .mt-batch .mt-fold'],
        say: '목록의 아래쪽에 흐리게 있습니다. 위원별 자문은 카드를 펼친 뒤 위원 이름을 누릅니다.',
      },
    ],
    can: [
      { label: '다시 추적하기', at: '#mtClose', say: '이 메일의 회신을 다시 찾기 시작합니다. 한 번만 누르면 되고, 지운 파일은 돌아오지 않습니다.' },
      { label: '등록 지우기', at: '#mtRemove', say: '더 볼 일이 없으면 목록에서 뺍니다. 두 번 눌러야 지워집니다.', care: '등록과 회신 기록이 모두 지워집니다. 메일함의 메일은 그대로입니다.' },
    ],
    steps: [
      ...SURE,
      {
        id: 'kept', at: '#mtConsultList', title: '남은 기록을 살펴보세요', do: 'look',
        say: '받을 곳마다 언제 무엇이 왔는지 남아 있습니다. 끝낼 때 지운 첨부는 열리지 않습니다.',
      },
      {
        id: 'restore', at: '#mtRestore', title: '파일이 필요하면 다시 불러오세요', do: 'click', optional: true,
        say: 'Outlook 원본에서 본문과 첨부를 다시 받습니다. 링크로 받은 파일은 돌아오지 않습니다.',
      },
      {
        id: 'clean', at: '#mtClean', title: '다 봤으면 ‘파일 정리’를 누르세요', do: 'click', optional: true,
        say: '다시 받은 파일을 치웁니다. 두 번 눌러야 지워지고 기록은 남습니다.',
        care: '두 번째에 다시 받은 본문·첨부와 내려받은 파일이 지워집니다.',
      },
      { id: 'back', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click', say: '진행 중인 메일은 목록의 위쪽에 있습니다.' },
    ],
    qa: [
      { q: '다시 추적하면 지운 파일도 돌아오나요?', a: '아니요. 추적과 파일은 따로입니다. 파일은 ‘다시 불러오기’로, 회신 찾기는 ‘다시 추적’으로 되살립니다.' },
    ],
  },

  {
    id: 'mail.consult', mode: 'mail', title: '자문 서류 확인',
    about: '위원이 보내온 회신과 서류를 보고 확인한 뒤 행정 담당에게 보냅니다.',
    when: (d) => d.shown('#mtDetail') && d.shown('#mtConsult'),
    key: mailKey,
    enter: [
      {
        id: 'card', at: '#mtList .mt-batch .mt-fold[aria-expanded="false"]', title: '자문 카드를 펼치세요', do: 'click', say: '위원마다 상태와 받은 서류 수가 나옵니다.',
        done: (d) => d.shown('#mtDetail') || d.shown('#mtList .mt-person-open') || !d.shown('#mtList .mt-batch'),
      },
      {
        id: 'person', at: ['#mtList .mt-person-open', '#mtList .mt-item:has(.mt-people) .mt-item-open'], title: '서류를 볼 위원을 누르세요', do: 'click',
        say: '그 위원의 회신과 서류 목록이 열립니다.', done: (d) => d.shown('#mtDetail'),
      },
    ],
    can: [
      { label: '서류를 다시 검사하기', at: '#mtConsultGo:enabled', say: '받은 첨부를 Claude가 다시 읽고 서류마다 왔는지 가립니다.' },
      { label: '한 파일로 합쳐 보기', at: '#mtConsultList [data-bundle]', say: '의견서와 개인 서류를 각각 PDF 한 파일로 합쳐 새 탭에 엽니다.' },
      { label: '서류 모두 내려받기', at: ['#mtConsultList [data-save-all]', '#mtAllZip'], say: '회신의 본문과 첨부를 ZIP 하나로 받습니다.' },
      { label: '빠진 서류 요청하기', at: '#mtConsultList .mt-mail-open', say: '이름 옆의 편지 아이콘을 누르면 최근 메일이 Outlook에 열립니다. 거기서 답장으로 요청하세요.' },
      { label: '위원 빼기', at: '#mtConsultList [data-act="expect"][data-state="excluded"]', say: '‘제외’를 누르면 이 위원을 세지 않습니다. ‘포함’으로 되돌립니다.' },
    ],
    steps: [
      ...SURE,
      ...HELD,
      ...REPLIES,
      ...REACH,
      {
        id: 'waiting', at: '#mtConsultList', title: '받을 서류를 훑어보세요', do: 'look',
        say: '아직 회신이 없습니다. 회신이 오면 Claude가 서류마다 왔는지 저절로 가립니다.',
        when: (d) => d.shown('#mtReplies .mt-none'),
      },
      {
        id: 'find', at: '#mtRefresh', title: '회신이 왔는지 찾아보세요', do: 'click', optional: true,
        say: '‘새로고침’을 누르면 받은 메일에서 바로 찾습니다. 탭을 열어 두면 저절로도 찾습니다.',
        when: (d) => d.shown('#mtReplies .mt-none'),
      },
      {
        id: 'check', at: '#mtConsultGo', title: '서류 검사를 다시 하세요', do: 'click',
        say: '아직 검사하지 못한 첨부가 있습니다. ‘Claude로 서류 확인’을 누르거나, 직접 보고 ‘확인’을 눌러도 됩니다.',
        when: (d) => d.enabled('#mtConsultGo') && d.shown('#mtConsultList :is([data-docs="failed"], [data-docs="ready"])'),
      },
      {
        id: 'open', at: '#mtConsultList details[data-who]:not([open]) > summary', title: '받은 서류 목록을 펼치세요', do: 'click', optional: true,
        say: '서류마다 ‘수신’·‘확인 필요’·‘미수신’과 받은 파일 이름이 보입니다.',
        when: (d) => d.shown('#mtConsultList [data-confirm]') && !d.shown('#mtConsultList details[data-who][open]'),
      },
      {
        id: 'view', at: '#mtConsultList .mt-doc-acts:has([data-confirm][aria-pressed="false"]) [data-preview-all]', title: '‘서류 보기’로 서류를 보세요', do: 'click',
        say: '받은 서류가 새 탭에 차례로 열립니다. 보면서 그 탭 위쪽의 ‘확인’을 눌러도 됩니다.',
      },
      {
        id: 'row', at: '#mtConsultList [data-row-confirm][aria-pressed="false"]', title: '애매한 서류는 줄마다 정하세요', do: 'click', optional: true,
        say: 'Claude가 못 가린 서류입니다. 파일 이름을 눌러 보고 맞으면 이 ‘확인’을 누르세요. 그 줄만 ‘수신’이 됩니다.',
        when: (d) => d.shown('#mtConsultList [data-confirm][aria-pressed="false"]'),
      },
      {
        id: 'request', at: '#mtConsultList .mt-exp:has([data-docs="missing"]) .mt-mail-open', title: '빠진 서류를 답장으로 요청하세요', do: 'click', optional: true,
        say: '이름 옆의 편지 아이콘을 누르면 위원의 최근 메일이 Outlook에 열립니다. ‘미수신’ 서류가 없어도 되면 ‘확인’을 누르세요.',
      },
      {
        id: 'confirm', at: '#mtConsultList .mt-exp:not(:has([data-docs="missing"])) [data-confirm][aria-pressed="false"]', title: '다 봤으면 ‘확인’을 누르세요', do: 'click', done: never,
        say: '내가 이 위원의 서류를 봤다는 표시입니다. 확인해야 보낼 수 있고, 다시 누르면 풀립니다.',
      },
      {
        id: 'send', at: '#mtConsultList .mt-doc-acts:not(:has(.mt-handoff-note:not(.stale))) [data-handoff]:enabled', title: '‘송부’를 누르세요', do: 'click', optional: true,
        say: '행정 담당에게 보낼 내용을 보여 주는 창이 열립니다. 누른다고 바로 보내지지는 않습니다.',
      },
      {
        id: 'finish', at: '#mtClose', title: '다 보냈으면 ‘완료’를 누르세요', do: 'click', optional: true, done: never,
        say: '추적을 끝내고 받아 둔 파일을 치웁니다. 두 번 눌러야 하고 기록은 남습니다.',
        care: '두 번째에 받아 둔 본문·첨부와 메일 탭에서 내려받은 파일이 지워집니다.',
        when: (d) => !d.shown('#mtDetail.mt-member') && d.shown('#mtStatus.done') && d.shown('#mtConsultList .mt-handoff-note:not(.stale)'),
      },
      {
        id: 'back', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click',
        say: '다른 위원도 확인하세요. 카드 아래의 ‘송부’에서 여러 위원을 한 번에 보낼 수 있습니다.',
      },
    ],
    qa: [
      { q: '회신이 왔는데 왜 완료가 아닌가요?', a: '회신만으로는 완료가 아닙니다. 받을 서류가 모두 ‘수신’이거나, 서류를 보고 위원의 ‘확인’을 직접 눌러야 완료로 셉니다.' },
      { q: '받을 서류는 어디서 고치나요?', a: '공문 탭의 자문 카드에서 고칩니다. 여기에는 자문 주제마다의 의견서와 신분증·통장·동의서·이력서가 저절로 섭니다.' },
      { q: '‘송부’가 눌리지 않아요', a: '확인한 위원만 보낼 수 있습니다. 같은 줄의 ‘확인’을 먼저 누르세요. 새 회신으로 서류가 바뀌면 확인이 풀려 다시 눌러야 합니다.' },
    ],
  },

  {
    id: 'mail.detail', mode: 'mail', title: '한 메일의 회신',
    about: '보낸 메일 한 통의 회신과 첨부를 받을 곳마다 모아 봅니다.',
    when: inDetail,
    key: mailKey,
    enter: [
      {
        id: 'open', at: '#mtList .mt-item:has(.mt-keys) .mt-item-open', title: '메일 제목을 누르세요', do: 'click',
        say: '받을 곳마다의 상태와 받은 회신이 열립니다.', done: (d) => d.shown('#mtDetail'),
      },
    ],
    can: [
      { label: '받을 것 정하기', at: '#mtAsksTools [data-act="ask-edit"]', say: '회신으로 받을 파일과 내용을 적어 두면 받을 곳마다 몇 개가 왔는지 셉니다.' },
      { label: '받을 것 다시 제안받기', at: '#mtAsksTools [data-act="ask-auto"]', say: 'Claude가 보낸 메일을 다시 읽고 받을 것 목록을 만듭니다.' },
      { label: '뒤에 보낸 메일 더하기', at: '#mtHeader [data-act="add-mail"]', say: '제목 옆의 편지 아이콘입니다. 정정·독촉 메일에 온 회신도 여기서 함께 셉니다.' },
      { label: '받을 곳 고치기', at: '#mtHeader [data-act="edit"]', say: '제목 옆의 연필 아이콘입니다. 기다리는 사람의 이름과 주소를 고치거나 더합니다.' },
      { label: '본문·첨부 모두 받기', at: '#mtAllZip', say: '보낸 메일과 회신을 메일마다 폴더로 묶어 ZIP 하나로 내려받습니다.' },
      { label: '등록 지우기', at: '#mtRemove', say: '잘못 등록했으면 목록에서 뺍니다. 두 번 눌러야 지워집니다.', care: '등록과 받아 둔 본문·첨부가 지워집니다. 메일함의 메일은 그대로입니다.' },
    ],
    steps: [
      ...SURE,
      ...HELD,
      ...REPLIES,
      ...REACH,
      {
        id: 'making', at: '#mtAsksBody .mt-asks-auto.busy', title: '받을 것이 적히는 동안 기다리세요', do: 'look',
        say: 'Claude가 보낸 메일을 읽고 회신으로 받을 파일과 내용을 적고 있습니다. 다른 일을 하셔도 됩니다.',
      },
      {
        id: 'asks', at: '#mtAsksTools [data-act="ask-edit"]', title: '받을 파일이 있으면 정해 두세요', do: 'click', optional: true,
        say: '파일 이름을 적어 두면 받을 곳마다 무엇이 왔는지 셉니다. 정하지 않으면 회신만 셉니다.',
        when: (d) => !d.shown('#mtAsksBody .mt-asks-list') && !d.shown('#mtAsksBody .mt-asks-auto.busy') && !d.shown('#mtStatus.done'),
      },
      {
        id: 'find', at: '#mtRefresh', title: '회신이 왔는지 찾아보세요', do: 'click', optional: true,
        say: '‘새로고침’을 누르면 받은 메일에서 바로 찾습니다. 탭을 열어 두면 저절로도 찾습니다.',
        when: (d) => d.shown('#mtReplies .mt-none'),
      },
      {
        id: 'receipt', at: '#mtAsksTools [data-act="ask-check"]:enabled', title: '회신을 Claude로 확인하세요', do: 'click', optional: true,
        say: '‘Claude로 회신 확인’을 누르면 회신과 첨부를 읽고 받을 것이 왔는지 가립니다.',
        when: (d) => d.shown('#mtConsultList :is([data-docs="failed"], [data-docs="ready"])'),
      },
      {
        id: 'view', at: '#mtReplies .mt-reply.accepted.folded .mt-reply-fold', title: '받은 회신을 펼쳐 보세요', do: 'click', optional: true,
        say: '본문과 첨부가 나옵니다. 첨부 줄의 아이콘으로 미리 보거나 내려받습니다.',
        when: (d) => !d.shown('#mtReplies .mt-reply:not(.folded)'),
      },
      {
        id: 'mark', at: '#mtConsultList .mt-ask-fold', title: '받은 것을 직접 표시해도 됩니다', do: 'choose', among: '[data-ask-mark]', optional: true,
        say: '회신을 보고 줄마다 ‘받음’이나 ‘안 옴’을 누릅니다. 다 받으면 그 받을 곳이 완료로 바뀝니다.',
        when: (d) => d.shown('#mtConsultList [data-docs]') && !d.shown('#mtConsultList [data-docs="checking"]') && !d.shown('#mtReplies .mt-none'),
      },
      {
        id: 'state', at: '#mtExpect', title: '받을 곳마다 상태를 보세요', do: 'look',
        say: '전화로 답을 받았으면 ‘완료로 표시’를, 더 기다리지 않을 곳이면 ‘제외’를 누르세요.',
        when: (d) => !d.shown('#mtStatus.done'),
      },
      {
        id: 'merge', at: '#mtMergeGo:enabled', title: '회신을 한 파일로 합치세요', do: 'click', optional: true,
        say: '보낸 양식에 맞춰 받은 엑셀·워드를 이어 붙입니다. 뺄 회신은 위에서 체크를 푸세요.',
      },
      {
        id: 'finish', at: '#mtClose', title: '다 받았으면 ‘완료’를 누르세요', do: 'click', optional: true, done: never,
        say: '추적을 끝내고 받아 둔 파일을 치웁니다. 두 번 눌러야 하고 기록은 남습니다.',
        care: '두 번째에 받아 둔 본문·첨부와 메일 탭에서 내려받은 파일이 지워집니다.',
        when: (d) => d.shown('#mtStatus.done'),
      },
      { id: 'back', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click', say: '다른 메일을 이어서 보거나 새 메일을 등록합니다.' },
    ],
    qa: [
      { q: '‘확인 필요’·‘연결 필요’는 무슨 뜻인가요?', a: '‘확인 필요’는 Claude가 정하지 못해 직접 볼 회신이고, ‘연결 필요’는 받을 곳에 없는 사람이 보낸 회신입니다. 수락·거부하거나 받을 곳에 이어 주세요.' },
      { q: '참조로 보낸 사람은 왜 없나요?', a: '받는 사람의 회신만 기다립니다. 더 기다릴 사람은 표 아래의 ‘받을 곳 추가’로 더하세요.' },
      { q: '완료와 등록 지우기는 뭐가 다른가요?', a: '완료는 받아 둔 파일만 지우고 기록을 남겨 나중에 다시 열 수 있습니다. 등록 지우기는 기록까지 없앱니다. 둘 다 Outlook 메일은 그대로입니다.' },
    ],
  },

  {
    id: 'mail.home', mode: 'mail', title: '회신 추적',
    about: '보낸 메일을 등록해 두면 누가 회신했는지, 무엇을 보내왔는지 모아 보여 줍니다.',
    enter: [
      { id: 'list', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', say: '등록한 메일이 모두 있는 화면입니다.', do: 'click', done: (d) => d.shown('#mtListBox') },
    ],
    can: [
      { label: '새 메일 추적하기', go: 'mail.register' },
      { label: '회신 지금 찾기', at: '#mtRefresh:enabled', say: '받은 메일에서 새 회신을 찾아 잇습니다. 탭을 열어 두면 저절로도 찾습니다.', when: (d) => d.shown('#mtList .mt-row') },
      { label: '뒤에 보낸 메일 더하기', at: '#mtList .mt-item-add', say: '정정·독촉으로 다시 보낸 메일을 카드에 이으면 거기에 온 회신도 함께 셉니다.' },
      { label: '받을 곳 고치기', at: '#mtList .mt-item-edit', say: '기다리는 사람의 이름과 메일 주소를 고치거나 더합니다.' },
      { label: '자문 메일 보내기', go: 'consult.home' },
      { label: '메일 설정 바꾸기', go: 'mail.settings' },
    ],
    steps: [
      ...SURE,
      ...CONNECT,
      {
        id: 'pending', at: '#mtRefresh:enabled', title: '‘새로고침’으로 자문 메일을 찾으세요', do: 'click',
        say: '보낸 자문 메일이 등록을 기다립니다. 보낸 편지함에서 찾아 등록하며, 다시 보내지는 않습니다.',
        when: (d) => d.shown('#mtListBox .mt-pending-box'),
      },
      {
        id: 'byhand', at: '#mtRegister', title: '그래도 남으면 직접 고르세요', do: 'click', optional: true,
        say: '같은 메일이 여러 통이면 저절로 고르지 못합니다. ‘메일 등록’에서 보낸 메일을 고르세요.',
        when: (d) => d.shown('#mtListBox .mt-pending-box'),
      },
      {
        id: 'register', at: '#mtRegister', title: '‘메일 등록’을 누르세요', do: 'click', done: never,
        say: '보낸 편지함에서 회신을 기다릴 메일을 고릅니다. 메일을 다시 보내지는 않습니다.',
        when: (d) => d.shown('#mtEmpty'),
      },
      {
        id: 'stopped', at: (d) => cardAt(d, (text) => /자동 송부 중지/.test(text), '.mt-item-handoff'), title: '멈춘 자동 송부를 확인하세요', do: 'click', done: never,
        say: '‘송부’를 누르면 멈춘 까닭이 나옵니다. 거기서 해제하거나 다시 켭니다.',
      },
      {
        id: 'unfold', at: (d) => foldAt(d, asking), title: '볼 것이 있는 카드를 펼치세요', do: 'click', done: never,
        say: '서류가 다 왔거나 직접 정해 줄 것이 있는 위원이 있습니다. 위원마다 상태와 받은 서류 수가 나옵니다.',
      },
      {
        id: 'person', at: (d) => personAt(d, asking), title: '위원 이름을 눌러 서류를 보세요', do: 'click', done: never,
        say: '회신을 정하고 서류를 확인하는 화면이 열립니다. 서류를 보고 ‘확인’까지 눌러야 보낼 수 있습니다.',
      },
      {
        id: 'mail', at: (d) => mailAt(d, asking), title: '볼 것이 있는 메일을 여세요', do: 'click', done: never,
        say: '직접 정해 줄 회신이나 메일 보안에 붙잡힌 회신, 확인할 서류가 있습니다.',
      },
      {
        id: 'stray', at: strayAt, title: '‘연결 필요’ 회신을 찾아 이으세요', do: 'click', done: never,
        say: '받을 곳에 없는 사람이 보낸 회신입니다. 열어서 누구의 회신인지 골라 주세요.',
      },
      {
        id: 'send', at: (d) => cardAt(d, toSend, '.mt-item-handoff'), title: '확인한 서류를 ‘송부’하세요', do: 'click', done: never,
        say: '행정 담당에게 보낼 내용을 보여 주는 창이 열립니다. 누른다고 바로 보내지지는 않습니다.',
      },
      {
        id: 'doc', at: '#mtList [data-doc-link]', title: '이 자문의 공문이면 이어 주세요', do: 'click', optional: true,
        say: '기안함에서 찾은 후보입니다. 이름을 눌러 내용을 본 뒤 ‘연결’을 누르세요.',
        care: '누르면 자문 카드에 이 공문이 적힙니다. 메일 탭에서는 되돌릴 수 없습니다.',
      },
      {
        id: 'short', at: (d) => foldAt(d, lacking) || personAt(d, lacking) || mailAt(d, lacking), title: '빠진 것이 있는 곳을 보세요', do: 'click', optional: true,
        say: '회신은 왔지만 받을 것이 모자란 곳입니다. 열어서 빠진 것을 보고 Outlook에서 답장으로 요청하세요.',
      },
      {
        id: 'finish', at: (d) => cardAt(d, allSent, '.mt-item-done'), title: '다 보낸 자문은 ‘완료’하세요', do: 'click', optional: true, done: never,
        say: '추적을 끝내고 받아 둔 파일을 치웁니다. 두 번 눌러야 하고 기록은 남습니다.',
        care: '두 번째에 받아 둔 본문·첨부와 메일 탭에서 내려받은 파일이 지워집니다.',
      },
      {
        id: 'ready', at: (d) => rowsOf(d).find((row) => row.querySelector('.mt-badge.done') && !row.querySelector('.mt-count.checking'))?.querySelector('.mt-item-open') || null,
        title: '회신이 다 온 메일을 여세요', do: 'click', optional: true,
        say: '회신과 첨부를 보고, 더 기다릴 것이 없으면 ‘완료’로 정리합니다.',
      },
      {
        id: 'open', at: ['#mtList .mt-item-open', '#mtList .mt-person-open', '#mtList .mt-fold'], title: '궁금한 메일을 눌러 보세요', do: 'click',
        say: '누가 답했고 무엇을 보내왔는지 봅니다. 위원별 자문은 카드를 펼친 뒤 위원 이름을 누릅니다.',
      },
    ],
    qa: [
      { q: '회신이 왔는데 안 보여요', a: '‘새로고침’을 누르세요. 메일 보안에 붙잡혔으면 ‘인증’으로 보이고, 받을 곳에 없는 주소로 왔으면 ‘연결 필요’로 보입니다.' },
      { q: '자문 메일은 어떻게 등록하나요?', a: '공문 탭에서 자문 메일을 보내면 저절로 등록됩니다. 등록을 기다리는 것으로 남으면 ‘새로고침’을 누르거나 ‘메일 등록’에서 직접 고르세요.' },
      { q: '‘Outlook 연결됨’인데 찾지 못해요', a: 'Microsoft 로그인이 풀린 것일 수 있습니다. ‘새로고침’을 누르면 로그인할 ‘열기’ 단추가 나옵니다.' },
    ],
  },
];
