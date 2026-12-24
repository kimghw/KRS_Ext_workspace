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
    care: '받아 둔 본문·첨부와 내려받은 파일이 지워지고 추적이 끝납니다. 자문이면 이어진 자문 카드의 파일도 지워집니다.',
  },
  {
    id: 'sureRemove', at: '#mtRemove.armed, #mtList .mt-item-remove.armed', title: '지우려면 한 번 더 누르세요', do: 'click', done: never,
    say: '그만두려면 그대로 두세요. 목록의 자문 카드에서 누르면 위원 모두의 등록이 지워집니다.',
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
    // 탭을 다시 열면 지난 실패만 기억해 ‘로그인 필요’ 라고 하고 로그인 주소는 아직 모른다 — 새로고침이 받아 와야 ‘열기’ 가 선다.
    id: 'ask', at: '#mtRefresh', title: '먼저 ‘새로고침’을 누르세요', do: 'click', done: never,
    say: 'Outlook 로그인이 풀려 있습니다. 누르면 로그인할 ‘열기’ 단추가 나옵니다. 안 나오면 메일 서버에서 로그인한 뒤 다시 누르세요.',
    when: (d) => d.shown('#mtState[data-state="auth"]') && !d.shown('#mtAuth'),
  },
  {
    id: 'again', at: '#mtRefresh', title: '로그인했으면 ‘새로고침’을 누르세요', do: 'click', done: never,
    say: '‘Outlook 연결됨’으로 바뀌면 회신을 이어서 찾습니다.',
    when: (d) => d.shown('#mtAuth'),
  },
  {
    id: 'server', at: '#mtRefresh', title: '메일 서버를 켜고 ‘새로고침’을 누르세요', do: 'click', done: never,
    say: '이 PC의 메일 서버에 닿지 않습니다. 켜져 있는데도 안 되면 설정의 ‘연결’에서 확인하세요.',
    when: (d) => d.shown('#mtState:is([data-state="offline"], [data-state="notool"], [data-state="error"])'),
  },
];

/** 온 회신이 없고 아직 기다리는 받을 곳이 있다 — 손으로 완료했거나 제외한 곳뿐이면 더 찾을 것이 없다. */
const awaiting = (d) => d.shown('#mtReplies .mt-none') && d.shown('#mtConsultList .mt-exp.open');

/** 방금 한 일이 연결 때문에 안 됐다 — 제목 아래의 붉은 글로 안다. */
const cutOff = (d) => d.says('#mtMsg.error', /로그인이 풀렸습니다|꺼져 있습니다|도구가 없습니다/);

/** 상세에서는 회신을 기다리거나 방금 끊겨서 못 한 일이 있을 때만 — 받아 둔 회신·서류를 보고 정하는 일은 끊겨 있어도 된다. */
const REACH = CONNECT.map((step) => ({ ...step, when: (d) => (awaiting(d) || cutOff(d)) && (!step.when || step.when(d)) }));

/** 방금 한 일이 안 됐다 — 까닭은 제목 아래의 붉은 글에만 있다. 끊긴 연결 · 알림 메일로 가야 하는 회신 · 합치기는 따로 말하는 단계가 있다. */
const TROUBLE = {
  id: 'trouble', at: '#mtMsg', title: '안 된 까닭을 보세요', do: 'look',
  say: '방금 한 일이 되지 않았습니다. 붉은 글에 적힌 대로 한 뒤 하던 단추를 다시 누르세요.',
  when: (d) => d.shown('#mtMsg.error') && !cutOff(d) && !d.says('#mtMsg', /알림 메일을|양식 병합/),
};

/** 붙잡힌 회신에 인증 요청이 나간 뒤 — 누른 것이든, ‘보낸메일 자동 인증’이 새로고침 때 저절로 보낸 것이든. */
const ARRIVING = {
  id: 'arriving', at: '#mtMsg', title: '20초쯤 기다리세요', do: 'look',
  say: '메일 보안에 인증 요청이 나갔습니다. 회신이 받은 편지함에 들어오면 저절로 새로 찾아 이어 줍니다.',
  when: (d) => d.says('#mtMsg', /인증 허용\+수신을 보냈습니다|자동 인증 요청/),
};

/** 붙잡힌 회신이 여럿일 때 방금 누른 줄의 다음 줄 — 누른 줄도 회신이 들어올 때까지는 그대로 남아 있어, 줄만 보아서는 어느 것을 눌렀는지 모른다. */
const nextHeld = (d) => {
  const all = d.nodes('#mtReplies .mt-held [data-act="accept"]');
  const i = all.findIndex((n) => d.last(`[data-act="accept"][data-reply="${n.dataset.reply}"]`));
  return i < 0 ? null : all[i + 1] || null;
};

/** 메일 보안이 붙잡은 회신과 반송 — 상세의 받은 회신 맨 위에 선다. 누른 뒤의 알림(받는 중 · 저절로 못 받음)은 같은 단추가 남아 있어도 그 단추보다 먼저다. */
const HELD = [
  {
    id: 'bounce', at: '#mtReplies .mt-held:has(.ndr), #mtReplies .mt-reply.ndr', title: '반송된 주소를 확인하세요', do: 'look',
    say: '보낸 메일이 전달되지 않았을 수 있습니다. 제목 옆의 연필이나 목록 카드의 ‘고치기’에서 주소를 바로잡고, 메일은 Outlook에서 다시 보내세요.',
  },
  {
    id: 'expired', at: '#mtMsg', title: '알림 메일에서 [수신]을 누르세요', do: 'look',
    say: '이 단추로는 받지 못하는 회신입니다. Outlook의 알림 메일에서 [수신]을 누르고 돌아와 ‘새로고침’을 누르세요.',
    when: (d) => d.says('#mtMsg', /Outlook에서 .*알림 메일을/),
  },
  {
    id: 'others', at: (d) => nextHeld(d), title: '다음 회신도 마저 받으세요', do: 'click', optional: true, done: never,
    say: '붙잡힌 회신은 한 통씩 받습니다. 누른 줄은 회신이 들어올 때까지 그대로 보입니다.',
    care: '한 번만 눌러도 요청이 나가고, 보낸 사람이 허용 목록에 올라갑니다.',
    when: (d) => d.says('#mtMsg', /인증 허용\+수신을 보냈습니다|Outlook에서 .*알림 메일을/),
  },
  ARRIVING,
  {
    id: 'accept', at: '#mtReplies .mt-held [data-act="accept"]', title: '‘인증 허용+수신’을 누르세요', do: 'click',
    say: '메일 보안이 붙잡아 둔 회신을 받습니다. 결과는 새 탭에 나옵니다.',
    care: '한 번만 눌러도 요청이 나가고, 보낸 사람이 허용 목록에 올라갑니다.',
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
    say: '이 회신을 고른 받을 곳에 잇고 수락까지 합니다. 상관없는 메일이면 그 줄의 ‘거부’를 누르세요.',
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

/** 메일 속 링크로 온 파일을 저절로 받지 못한 줄 — 자문과 받을 것을 정한 메일은 받을 곳의 줄에, 아니면 펼친 회신 안에 선다. */
const LINKED = {
  id: 'linked', at: ['#mtConsultList .mt-link-acts', '#mtReplies .mt-reply.accepted:not(.folded) .mt-link-acts'], title: '링크로 온 파일을 받아 넣으세요', do: 'choose', among: '[data-link-act], .mt-link-put', optional: true, done: never,
  say: '저절로 받지 못한 파일입니다. ‘링크 열기’로 내려받은 뒤 ‘파일 넣기’로 넣으면 첨부로 온 것처럼 셉니다.',
};

/** 끝낼 때 지운 파일을 다시 받기 — 끝낸 메일과, 끝냈다가 ‘다시 추적’한 메일에만 있는 단추다(다시 추적해도 파일은 돌아오지 않는다). */
const RESTORE = [
  {
    id: 'restore', at: '#mtRestore', title: '파일이 필요하면 다시 불러오세요', do: 'click', optional: true, done: never,
    say: 'Outlook 원본에서 본문과 첨부를 다시 받습니다. 링크로 받은 파일은 돌아오지 않습니다.',
    when: (d) => !d.says('#mtRestore', /불러오는 중/) && !d.last('#mtClean'),
  },
  {
    id: 'restoring', at: '#mtRestore', title: '다 불러올 때까지 기다리세요', do: 'look',
    say: '원본에서 본문과 첨부를 받고 있습니다. 끝나면 위쪽 줄에 결과가 나옵니다.',
    when: (d) => d.says('#mtRestore', /불러오는 중/),
  },
];

/** 보낸 메일 고르기 — 등록과 메일 더하기가 같은 칸을 쓴다. */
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
    id: 'failed', at: ['#mtRegList .mt-reg-row.failed', '#mtRegList .mt-reg-row:not(.registered):has(.mt-chip.reg[title])'], title: '안 된 메일의 까닭을 보세요', do: 'look',
    say: '줄에 까닭이 적혀 있습니다. 글이 잘렸으면 옆으로 미세요. 실패한 메일은 다시 골라 한 번 더 하고, ‘건너뜀’이면 적힌 대로 하세요.',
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
/** 그 줄의 받을 곳 — 자문은 위원마다(접혀 있어도 문서에는 있다), 일반 메일은 상태마다의 수. */
const placesOf = (row) => [...row.querySelectorAll(row.querySelector('.mt-people') ? '.mt-person' : '.mt-count')];
/** 내가 정하거나 볼 것이 있는 받을 곳. 자문은 서류가 다 온 ‘완료’도 넣는다 — 보고 ‘확인’을 눌러야 보낼 수 있다. 서류 없이 손으로 완료해 둔 위원은 볼 것이 없다. */
const asking = (n) => n.matches('.review, .held, .failed, .ready')
  || (n.matches('.mt-person.done') && /^완료/.test(n.querySelector('.mt-person-state').textContent.trim()) && !/^서류 0\//.test(n.querySelector('.mt-person-docs').textContent.trim()));
/** 회신은 왔는데 받을 것이 빠진 받을 곳. */
const lacking = (n) => n.matches('.missing');
/** 그런 받을 곳이 있는 줄에서 지금 누를 것 — 위원별 카드는 접혀 있으면 펴는 줄, 펴 있으면 그 위원의 이름. 한 통짜리는 메일 제목. */
const foldAt = (d, fits) => rowsOf(d).find((row) => row.querySelector('.mt-batch .mt-fold[aria-expanded="false"]') && placesOf(row).some(fits))?.querySelector('.mt-fold') || null;
const personAt = (d, fits) => rowsOf(d).flatMap((row) => [...row.querySelectorAll('.mt-batch .mt-people:not([hidden]) .mt-person')]).find(fits)?.querySelector('.mt-person-open') || null;
const mailAt = (d, fits) => rowsOf(d).find((row) => !row.querySelector('.mt-batch') && placesOf(row).some(fits))?.querySelector('.mt-item-open') || null;

/** 자문 카드의 ‘확인 n · 발송됨 n’ 글로 고른 카드의 단추 — 확인하고 아직 안 보낸 위원이 있는 카드, 자동 송부가 멈춘 카드, 모두 보낸 카드. */
const cardAt = (d, fits, button) => rowsOf(d).find((row) => row.querySelector(button) && fits(row.querySelector('.mt-consult-count')?.textContent || '', row))?.querySelector(button) || null;
const counted = (text, re) => Number(re.exec(text)?.[1] || 0);
const toSend = (text) => !/자동 송부/.test(text) && counted(text, /· 확인 (\d+)/) > counted(text, /· 발송됨 (\d+)/);
/** 아직 확인하지 않은 위원이 남은 카드 — 지금 보내면 남은 위원의 서류는 나중에 따로 한 번 더 보내야 한다. */
const partial = (row) => placesOf(row).some((n) => !/^(확인함|발송됨|제외)/.test((n.querySelector('.mt-person-state') || n).textContent.trim()));
const allSent = (text, row) => counted(text, /· 발송됨 (\d+)/) > 0 && [...row.querySelectorAll('.mt-count')].every((n) => /^(발송됨|제외)/.test(n.textContent.trim()));
/** 받을 곳에 없는 사람이 보낸 회신이 있는 줄 — 카드의 글에만 있고 어느 위원의 메일에 있는지는 보이지 않는다. 그래서 펴 놓은 카드는 위원 줄 전체다. */
const strayAt = (d) => rowsOf(d).find((row) => /연결 필요/.test(row.querySelector('.mt-item-meta')?.textContent || ''))
  ?.querySelector('.mt-item-open, .mt-batch .mt-fold[aria-expanded="false"], .mt-batch .mt-people:not([hidden])') || null;

/** 자동 송부가 멈췄는데 이미 나갔을 수 있다 — 까닭이 ‘보낸 내역을 먼저 확인’·‘다시 보내지 마세요’ 다. 풀고 다시 보내면 같은 서류가 두 번 간다. */
const stopped = (d) => d.says('#mail .mt-auto-info', /자동 송부 중지/);
const maybeSent = (d) => stopped(d) && d.says('#mail .mt-auto-info', /보낸 내역|다시 보내지/);
/** 보내다가 실패했다는 글이 떠 있다. */
const failedSend = (d) => d.says('#mail .mt-pop .status.error', /발송 실패/);
/** 보내기는 됐는데 보냈다는 기록만 남지 않았다 — 닫고 나면 목록·상세에는 ‘확인함’ 그대로라 보낸 것인지 알 길이 없다. */
const unlogged = (d) => d.says('#mail .mt-pop .status.error', /발송 기록을 저장하지 못했습니다/);
/** 받는 사람을 찾다가 못 찾은 이름이 칸에 그대로 있다 — 알림은 다른 이름으로 고쳐 적어도 남아 있어, 알림만 보면 ‘찾기’로 넘어가지 못한다. */
const missed = (d) => d.text('#mail .mt-pop .status.error').includes(`'${d.value('#mail .mt-pop-q')}'`);
/** 받을 것마다 왔는지 사람이 정할 수 있는 때 — 회신이 있고 Claude가 보고 있지 않다. */
const canMark = (d) => !d.shown('#mtConsultList [data-docs="checking"]') && !d.shown('#mtReplies .mt-none');

/** 아직 확인하지 않은 위원의 ‘서류 보기’. 한 메일에 위원이 여럿이면 앞 위원을 확인한 뒤에는 다음 위원의 것이다. */
const UNSEEN = '#mtConsultList .mt-doc-acts:has([data-confirm][aria-pressed="false"]) [data-preview-all]';
/** 그 위원의 서류를 방금 열어 보았는가. */
const opened = (d) => {
  const who = d.first(UNSEEN)?.closest('.mt-exp')?.dataset.key;
  return !!who && d.last(`.mt-exp[data-key="${who}"] :is([data-preview-all], [data-preview], [data-row-confirm])`);
};

/** 위원이 한 사람뿐인 자문인가 — 여럿이면 상세의 ‘송부’는 그 위원 한 사람만 보낸다. 시키는 대로 따라가다 위원마다 따로 보내지 않게, 목록 카드의 ‘송부’로 보낸다. */
const alone = (d) => !d.shown('#mtDetail.mt-member') && d.count('#mtConsultList .mt-exp') < 2;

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
      { label: '자동 송부 끄기', at: '#mail [data-pop="cancel-auto"]', say: '맡겨 둔 것을 그만둡니다. 그 뒤에는 직접 ‘송부’로 보냅니다.', when: (d) => !stopped(d) },
    ],
    steps: [
      {
        id: 'twice', at: '#mail .mt-auto-info', title: '이미 나갔는지 먼저 확인하세요', do: 'look',
        say: '보내고도 기록이 남지 않았을 수 있습니다. 적힌 길(Teams·쪽지)의 보낸 내역에 이 서류가 있는지 직접 보세요.',
        when: maybeSent,
      },
      {
        id: 'leave', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '이미 나갔으면 ‘닫기’를 누르세요', do: 'click', optional: true,
        say: '다시 보내지 말고 목록 카드의 ‘완료’로 정리하세요. 보낸 내역에 없으면 ‘다음’을 누르세요.',
        when: maybeSent,
      },
      {
        id: 'resend', at: '#mail [data-pop="cancel-auto"]', title: '안 나갔을 때만 해제하세요', do: 'click', optional: true, done: never,
        say: '맡겨 둔 것이 풀리고 창이 닫힙니다. 그 뒤 카드의 ‘송부’에서 다시 보냅니다.',
        care: '이미 나간 것을 다시 보내면 신분증·통장 사본이 두 번 갑니다.',
        when: maybeSent,
      },
      {
        id: 'why', at: '#mail .mt-auto-info', title: '멈춘 까닭을 보세요', do: 'look',
        say: '위원이나 과제, 받는 사람이 바뀌면 잘못 보내지 않게 멈춥니다. 바뀐 것이 맞는지 먼저 확인하세요.',
        when: (d) => stopped(d) && !maybeSent(d),
      },
      {
        id: 'off', at: '#mail [data-pop="cancel-auto"]', title: '‘자동 송부 해제’를 누르세요', do: 'click', done: never,
        say: '맡겨 둔 것이 풀리고 창이 닫힙니다. 카드의 ‘송부’를 다시 눌러 직접 보내거나 새로 켜세요.',
        when: (d) => stopped(d) && !maybeSent(d),
      },
      {
        id: 'away', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '‘닫기’를 누르고 목록으로 가세요', do: 'click',
        say: '위원 한 사람의 화면에서는 풀 수 없습니다. 목록 카드의 ‘송부’를 누르면 ‘자동 송부 해제’가 나옵니다.',
        when: (d) => stopped(d) && !d.shown('#mail [data-pop="cancel-auto"]'),
      },
      {
        id: 'info', at: '#mail .mt-auto-info', title: '누구에게 보낼지 확인하세요', do: 'look',
        say: '받는 사람과 보내는 길입니다. 아래에는 대상 위원과 나갈 글이 있습니다.',
        when: (d) => d.shown('#mail [data-pop="approve"]'),
      },
      {
        id: 'failed', at: '#mail .mt-pop .status.error', title: '안 된 까닭을 보세요', do: 'look',
        say: '켜지지도 보내지지도 않았습니다. 창을 닫았다가 카드의 ‘송부’를 다시 누르면 지금 내용으로 보입니다.',
        when: (d) => d.shown('#mail [data-pop="approve"]'),
      },
      {
        id: 'approve', at: '#mail [data-pop="approve"]', title: '‘자동 송부 켜기’를 누르세요', do: 'click', done: never,
        say: '필수 서류가 모두 모이면 한 번 보냅니다. 패널이 열려 있는 동안에만 확인합니다.',
        care: '이미 모두 받았으면 켜는 즉시 실제로 발송되고 되돌릴 수 없습니다.',
      },
      {
        id: 'close', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '‘닫기’를 누르세요', do: 'click',
        say: '켜 둔 채 창만 닫힙니다. 위에 적힌 것이 모이면 저절로 보냅니다.',
        when: (d) => d.says('#mail .mt-auto-info', /자동 송부 대기/),
      },
    ],
    qa: [
      { q: '패널을 닫아도 저절로 보내나요?', a: '아니요. 패널이 열려 있는 동안에만 새 메일과 서류를 확인합니다. 닫았다가 다시 열면 이어서 확인합니다.' },
      { q: '자동 송부를 켰는데 멈췄어요', a: '카드의 ‘송부’를 누르면 까닭이 나옵니다. 보낸 결과를 모른다고 나오면 Teams나 쪽지의 보낸 내역부터 보고, 나갔으면 다시 보내지 마세요. 다른 까닭이면 바로잡고 ‘자동 송부 해제’ 뒤에 다시 켭니다.' },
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
      { label: '보내는 길 바꾸기', at: '#mail .mt-pop-ways', do: 'choose', say: 'Teams와 쪽지 가운데 고릅니다. Teams는 약 2.9MB를 넘으면 보낼 수 없습니다.', when: (d) => d.shown('#mail [data-pop="send"]') },
      { label: '전원 모이면 저절로 보내기', at: '#mail [data-pop="auto"]', say: '위원 전원의 필수 서류가 모이면 한 번에 보내게 맡깁니다. 눌리지 않으면 옆에 까닭이 나옵니다.' },
      { label: '보내지 않고 닫기', at: '#mail .mt-pop .mt-actions [data-pop="close"]', say: '창만 닫힙니다. 고친 글과 고른 사람은 남지 않습니다.', when: (d) => d.shown('#mail [data-pop="send"]') },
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
        id: 'none', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '창을 닫고 서류부터 확인하세요', do: 'click',
        say: '‘확인’을 누른 위원만 보낼 수 있습니다. 위원 이름을 눌러 서류를 보고 ‘확인’을 누른 뒤 다시 여세요.',
        when: (d) => d.shown('#mail [data-pop="send"]') && !d.shown('#mail .mt-pop-member:not(.off)'),
      },
      {
        id: 'members', at: '#mail .mt-pop-members', title: '보낼 위원을 고르세요', do: 'choose', among: '.mt-pop-member:not(.off) label',
        say: '확인했고 아직 보내지 않은 위원은 저절로 골라져 있습니다. 뺄 위원은 체크를 푸세요.',
        when: (d) => d.shown('#mail .mt-pop-member:not(.off)') && d.shown('#mail [data-pop="send"]'),
        done: (d) => d.on('#mail .mt-pop-member input'),
      },
      {
        id: 'who', at: '#mail .mt-pop-q', title: '받는 사람의 이름을 적으세요', do: 'type', eg: '홍길동',
        say: '행정 담당을 저절로 찾지 못했을 때 나옵니다. 사내 ID로도 찾습니다. 없다고 나오면 다르게 적어 보세요.',
        done: (d) => d.shown('#mail .mt-pop-hits') || (d.filled('#mail .mt-pop-q') && !missed(d)),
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
        id: 'reopen', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '창을 닫고 ‘송부’를 다시 누르세요', do: 'click',
        say: '창을 연 뒤에 서류나 송부 기록이 바뀌어 보내지 않았습니다. 다시 열면 지금 것으로 보입니다.',
        when: (d) => d.says('#mail .mt-pop .status.error', /송부 창을 다시 열어/),
      },
      {
        id: 'again', at: '#mail .mt-pop .status.error', title: '보내지 못한 까닭을 보세요', do: 'look',
        say: 'Teams가 안 되면 보내는 길을 ‘쪽지’로 바꿔 보세요. 쪽지가 안 되면 e-Class에 로그인돼 있는지 확인하세요.',
        when: (d) => d.shown('#mail [data-pop="send"]') && !d.shown('#mail .mt-pop-q'),
      },
      {
        // 답을 못 받은 것(60초를 넘김 · 읽지 못한 답)도 ‘발송 실패’로 나온다 — 그때는 이미 들어갔을 수 있다.
        id: 'resend', at: '#mail [data-pop="send"]', title: '안 나갔을 때만 다시 보내세요', do: 'click', done: never,
        say: '답만 못 받았을 수도 있습니다. Teams 채팅이나 보낸 쪽지에 이 파일이 없는지 먼저 보고 누르세요.',
        care: '한 번만 눌러도 실제로 발송됩니다. 이미 나갔으면 신분증·통장 사본이 두 번 갑니다.',
        when: (d) => d.enabled('#mail [data-pop="send"]') && failedSend(d),
      },
      {
        id: 'send', at: '#mail [data-pop="send"]', title: '맞으면 ‘보내기’를 누르세요', do: 'click', done: never,
        say: '고른 위원의 PDF를 ZIP 하나로 묶어 보냅니다. 받는 사람과 위원을 한 번 더 보세요.',
        care: '한 번만 눌러도 실제로 발송되고 되돌릴 수 없습니다. 신분증·통장 사본이 들어 있습니다.',
        when: (d) => d.enabled('#mail [data-pop="send"]') && !failedSend(d),
      },
      {
        id: 'sent', at: '#mail .mt-pop .status', title: '보낸 결과를 확인하세요', do: 'look',
        say: '몇 명의 서류를 어떤 파일로 보냈는지 나옵니다. 붉은 글이면 적힌 대로 하고 다시 보내지는 마세요.',
        when: (d) => d.shown('#mail .mt-pop-meta') && !d.shown('#mail [data-pop="send"]'),
      },
      {
        id: 'unlogged', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '‘닫기’만 누르고 다시 보내지 마세요', do: 'click',
        say: '이미 보냈지만 기록이 남지 않아, 닫으면 아직 안 보낸 것처럼 보입니다. 모두 보냈으면 ‘송부’ 대신 ‘완료’를 누르세요.',
        care: '다시 보내면 신분증·통장 사본이 두 번 갑니다.',
        when: unlogged,
      },
      {
        id: 'close', at: '#mail .mt-pop .mt-actions [data-pop="close"]', title: '‘닫기’를 누르세요', do: 'click',
        say: '목록에서 그 위원은 ‘발송됨’으로 보입니다. 모두 보냈으면 카드의 ‘완료’로 정리하세요.',
        when: (d) => d.shown('#mail .mt-pop-meta') && !d.shown('#mail [data-pop="send"]') && !unlogged(d),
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
      {
        id: 'confirm', at: '#mail .mt-preview [data-pv="act"][aria-pressed="false"]', title: '서류가 맞으면 여기서 확인하세요', do: 'click', optional: true,
        say: '자문 서류를 볼 때만 있는 단추입니다. 누르면 본 것으로 표시되고, 다시 누르면 풀립니다.',
      },
      { id: 'close', at: '#mail .mt-preview [data-pv="close"]', title: '다 봤으면 ×를 누르세요', do: 'click', say: '미리보기가 닫히고 보던 메일로 돌아갑니다.' },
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
      { label: '더하지 않고 닫기', at: '#mtRegCancel', say: '칸만 닫힙니다. 고른 것은 남지 않습니다.' },
    ],
    steps: [
      ...PICK,
      findStep('더할 메일의 제목이나 받는 사람을 적으면 목록이 바로 줄어듭니다.', '정정 안내'),
      {
        id: 'pick', at: '#mtRegList', title: '이어 붙일 메일을 고르세요', do: 'choose', among: '.mt-reg-row:not(.registered) label',
        say: '받는 사람이나 제목이 닿는 메일은 ‘관련’이 붙어 위에 있습니다. ‘따로 등록됨’을 고르면 그 등록은 없어지고 이 항목으로 옮겨집니다.',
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
      { q: '더한 메일을 다시 뺄 수 있나요?', a: '네. 상세의 더한 메일 줄에서 ‘떼기’를 두 번 누르면 빠집니다. 이미 이어진 회신은 남고, 전에 따로 등록해 둔 것은 되살아나지 않습니다.' },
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
      { label: '등록하지 않고 닫기', at: '#mtRegCancel', say: '칸만 닫힙니다. 고른 것은 남지 않습니다.' },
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
      { label: '받을 것 고치기', at: '#mtEdit [data-act="edit-asks"]', say: '회신으로 받을 파일과 내용을 적는 칸으로 갑니다. 여기서 고친 이름·주소는 저장되지 않으니 먼저 저장하세요.' },
      { label: '고치지 않고 닫기', at: '#mtEdit [data-act="edit-close"]', say: '칸만 닫힙니다. 적은 것은 저장되지 않습니다.' },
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
      { label: '제목을 바꾼 답장도 찾기', at: '.mt-check:has(#mtUseHeaders)', say: '켜면 제목이 달라도 메일 안의 답장 표시를 보고 잇습니다. 대신 새로고침이 조금 느려집니다.' },
      { label: '우리 회사 세는 법 바꾸기', at: '.mt-check:has(#mtOwnByAddress)', say: '켜면 우리 회사 사람은 주소마다 따로 세고, 끄면 회사 하나로 묶어 셉니다. 새로 등록하는 메일부터 바뀝니다.' },
      { label: 'Outlook 연결 확인하기', go: 'settings.conn' },
    ],
    steps: [
      {
        id: 'auto', at: '#mtAutoMin', title: '저절로 찾을 간격을 정하세요', do: 'type', eg: '10', optional: true,
        say: '몇 분마다 새 회신을 찾을지입니다. 0으로 하면 ‘새로고침’을 누를 때만 찾습니다.',
        // 처음부터 값이 든 칸이라 채웠는지로는 끝난 것을 알 수 없다 — 고치고 나오면 저장했다는 글이 뜬다.
        done: (d) => d.says('#mtSetMsg', /저장했습니다/),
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
      TROUBLE,
      ...REACH,
      {
        id: 'kept', at: '#mtConsultList', title: '남은 기록을 살펴보세요', do: 'look',
        say: '받을 곳마다 언제 무엇이 왔는지 남아 있습니다. 끝낼 때 지운 첨부는 열리지 않습니다.',
      },
      ...RESTORE,
      {
        id: 'see', at: ['#mtConsultList [data-preview-all]', '#mtReplies .mt-reply.accepted.folded .mt-reply-fold'], title: '다시 받은 파일을 보세요', do: 'click', optional: true,
        say: '자문은 ‘서류 보기’로 한 번에 봅니다. 다른 메일은 회신을 펼치면 첨부가 나옵니다.',
        when: (d) => d.shown('#mtClean'),
      },
      {
        id: 'clean', at: '#mtClean', title: '다 봤으면 ‘파일 정리’를 누르세요', do: 'click', optional: true, done: never,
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
      { label: '서류 모두 내려받기', at: ['#mtConsultList [data-save-all]', '#mtAllZip'], say: '회신의 본문과 첨부를 ZIP 하나로 받습니다. ‘완료’하면 이 파일도 지워지니 남기려면 복사해 두세요.' },
      { label: '빠진 서류 요청하기', at: '#mtConsultList .mt-mail-open', say: '이름 옆의 편지 아이콘을 누르면 최근 메일이 Outlook에 열립니다. 거기서 답장으로 요청하세요.' },
      { label: '위원 빼기', at: '#mtConsultList [data-act="expect"][data-state="excluded"]', say: '‘제외’를 누르면 이 위원을 세지 않습니다. ‘포함’으로 되돌립니다.' },
      { label: '이 위원만 먼저 보내기', at: '#mtConsultList [data-handoff]:enabled', say: '이 위원의 서류만 보내는 창이 열립니다. 모두 모아 보내려면 목록 카드의 ‘송부’를 누르세요.', when: (d) => !alone(d) },
    ],
    steps: [
      ...SURE,
      TROUBLE,
      ...HELD,
      ...REPLIES,
      ...REACH,
      ...RESTORE,
      {
        id: 'waiting', at: '#mtConsultList', title: '받을 서류를 훑어보세요', do: 'look',
        say: '아직 회신이 없습니다. 회신이 오면 Claude가 서류마다 왔는지 저절로 가립니다.',
        when: awaiting,
      },
      {
        id: 'find', at: '#mtRefresh', title: '회신이 왔는지 찾아보세요', do: 'click', optional: true,
        say: '‘새로고침’을 누르면 받은 메일에서 바로 찾습니다. 탭을 열어 두면 저절로도 찾습니다.',
        when: awaiting,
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
      LINKED,
      {
        id: 'view', at: UNSEEN, title: '‘서류 보기’로 서류를 보세요', do: 'click',
        say: '받은 서류가 새 탭에 차례로 열립니다. 보면서 그 탭 위쪽의 ‘확인’을 눌러도 됩니다.',
        when: (d) => !d.last('#mail .mt-preview') && !d.shown('#mtConsultList [data-confirm][aria-pressed="true"]'),
      },
      {
        id: 'viewNext', at: UNSEEN, title: '다음 위원의 서류를 보세요', do: 'click', optional: true, done: never,
        say: '한 메일에 위원이 여럿입니다. 이 위원의 ‘서류 보기’로 본 뒤에 ‘확인’을 누르세요.',
        when: (d) => !d.last('#mail .mt-preview') && d.shown('#mtConsultList [data-confirm][aria-pressed="true"]') && !opened(d),
      },
      {
        id: 'row', at: '#mtConsultList .mt-ask-state:has(.mt-chip:is(.review, .unreadable)) [data-row-confirm][aria-pressed="false"]', title: '애매한 서류는 줄마다 정하세요', do: 'click', optional: true, done: never,
        say: 'Claude가 못 가린 서류입니다. 받은 파일에 들어 있으면 이 ‘확인’을 누르고, 없으면 이름 옆의 편지 아이콘으로 요청하세요.',
        when: (d) => d.shown('#mtConsultList [data-confirm][aria-pressed="false"]'),
      },
      {
        id: 'request', at: '#mtConsultList .mt-exp:has(.mt-docs .mt-chip.missing):has([data-confirm][aria-pressed="false"]) .mt-mail-open', title: '빠진 서류를 답장으로 요청하세요', do: 'click', optional: true,
        say: '이름 옆의 편지 아이콘을 누르면 위원의 최근 메일이 Outlook에 열립니다. ‘미수신’ 서류가 없어도 되면 ‘확인’을 누르세요.',
      },
      {
        // 회신은 왔는데 받아 둔 서류가 하나도 없다(글만 온 회신 · 받지 못한 링크) — ‘서류 보기’·‘확인’ 단추 자체가 없는 줄이다. 손으로 완료해 둔 위원(‘되돌리기’가 있다)은 뺀다.
        id: 'nodocs', at: '#mtConsultList .mt-exp.done:has(.mt-docs .mt-chip.missing):not(:has([data-confirm])):not(:has([data-act="expect"][data-state="auto"])) .mt-mail-open',
        title: '서류를 답장으로 요청하세요', do: 'click', optional: true,
        say: '받아 둔 서류가 없는 회신입니다. 이름 옆의 편지 아이콘을 누르면 위원의 최근 메일이 Outlook에 열립니다.',
        when: (d) => !d.shown('#mtRestore'),
      },
      {
        id: 'confirm', at: '#mtConsultList .mt-exp:not(:has(.mt-docs .mt-chip.missing)) [data-confirm][aria-pressed="false"]', title: '다 봤으면 ‘확인’을 누르세요', do: 'click', done: never,
        say: '내가 이 위원의 서류를 봤다는 표시입니다. 확인해야 보낼 수 있고, 다시 누르면 풀립니다.',
      },
      {
        id: 'send', at: '#mtConsultList .mt-doc-acts:not(:has(.mt-handoff-note:not(.stale))) [data-handoff]:enabled', title: '‘송부’를 누르세요', do: 'click', optional: true,
        say: '행정 담당에게 보낼 내용을 보여 주는 창이 열립니다. 누른다고 바로 보내지지는 않습니다.',
        when: alone,
      },
      {
        id: 'finish', at: '#mtClose', title: '다 보냈으면 ‘완료’를 누르세요', do: 'click', optional: true, done: never,
        say: '추적을 끝내고 받아 둔 파일을 치웁니다. 두 번 눌러야 하고 기록은 남습니다.',
        care: '두 번째에 받아 둔 본문·첨부와 내려받은 파일, 이어진 자문 카드의 파일이 지워집니다. 남길 파일은 먼저 복사해 두세요.',
        when: (d) => !d.shown('#mtDetail.mt-member') && d.shown('#mtStatus.done') && d.shown('#mtConsultList .mt-handoff-note:not(.stale)'),
      },
      {
        id: 'back', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click',
        say: '다른 위원도 확인하세요. 다 확인한 뒤 카드의 ‘송부’를 누르면 모두 한 번에 보냅니다.',
        when: (d) => !alone(d),
      },
      { id: 'home', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click', say: '다른 메일을 이어서 보거나 새 메일을 등록합니다.', when: alone },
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
      { label: '본문·첨부 모두 받기', at: '#mtAllZip', say: '보낸 메일과 회신을 메일마다 폴더로 묶어 ZIP 하나로 받습니다. ‘완료’하면 이 파일도 지워지니 남기려면 복사해 두세요.' },
      { label: '등록 지우기', at: '#mtRemove', say: '잘못 등록했으면 목록에서 뺍니다. 두 번 눌러야 지워집니다.', care: '등록과 받아 둔 본문·첨부가 지워집니다. 메일함의 메일은 그대로입니다.' },
    ],
    steps: [
      ...SURE,
      TROUBLE,
      ...HELD,
      ...REPLIES,
      ...REACH,
      ...RESTORE,
      {
        id: 'making', at: '#mtAsksBody .mt-asks-auto.busy', title: '받을 것이 적히는 동안 기다리세요', do: 'look',
        say: 'Claude가 보낸 메일을 읽고 회신으로 받을 파일과 내용을 적고 있습니다. 다른 일을 하셔도 됩니다.',
      },
      {
        id: 'asks', at: '#mtAsksTools [data-act="ask-edit"]', title: '받을 파일이 있으면 정해 두세요', do: 'click', optional: true,
        say: '파일 이름을 적어 두면 받을 곳마다 무엇이 왔는지 셉니다. 정하지 않으면 회신만 셉니다.',
        when: (d) => d.shown('#mtReplies .mt-none') && !d.shown('#mtAsksBody .mt-asks-list') && !d.shown('#mtAsksBody .mt-asks-auto.busy') && !d.shown('#mtStatus.done'),
      },
      {
        id: 'find', at: '#mtRefresh', title: '회신이 왔는지 찾아보세요', do: 'click', optional: true,
        say: '‘새로고침’을 누르면 받은 메일에서 바로 찾습니다. 탭을 열어 두면 저절로도 찾습니다.',
        when: awaiting,
      },
      {
        id: 'receipt', at: '#mtAsksTools [data-act="ask-check"]:enabled', title: '회신을 Claude로 확인하세요', do: 'click', optional: true,
        say: '‘Claude로 회신 확인’을 누르면 회신과 첨부를 읽고 받을 것이 왔는지 가립니다.',
        when: (d) => d.shown('#mtConsultList :is([data-docs="failed"], [data-docs="ready"])'),
      },
      {
        id: 'view', at: '#mtReplies .mt-reply.accepted.folded .mt-reply-fold', title: '받은 회신을 펼쳐 보세요', do: 'click', optional: true,
        say: '‘본문 보기’와 받은 첨부가 나옵니다. 보지 않아도 되면 넘어가세요.',
        when: (d) => !d.shown('#mtReplies .mt-reply:not(.folded)'),
      },
      LINKED,
      {
        id: 'files', at: '#mtReplies .mt-reply.accepted:not(.folded) .mt-atts:has(.mt-att-view, [data-act="dl"])', title: '첨부를 보거나 내려받으세요', do: 'choose', among: '.mt-att-view, [data-act="dl"]', optional: true,
        say: '돋보기 아이콘을 누르면 저장하지 않고 이 패널에서 봅니다. 파일로 받으려면 ‘내려받기’를 누르세요.',
        when: (d) => !d.last('#mail .mt-preview'),
      },
      {
        id: 'marks', at: '#mtConsultList .mt-ask-fold:not([open]):has(.mt-chip:is(.ready, .review, .unreadable)) > summary', title: '‘받을 것’ 줄을 펼치세요', do: 'click', optional: true, done: never,
        say: '왔는지 정하지 못한 것이 있습니다. 펼치면 줄마다 직접 표시할 수 있습니다.',
        when: canMark,
      },
      {
        id: 'mark', at: '#mtConsultList .mt-ask-docs:has(.mt-chip:is(.ready, .review, .unreadable))', title: '받았는지 직접 표시하세요', do: 'choose', among: '[data-ask-mark="received"], [data-ask-mark="missing"]', optional: true, done: never,
        say: '회신을 보고 줄마다 ‘받음’이나 ‘안 옴’을 누릅니다. 다 받으면 그 받을 곳이 완료로 바뀝니다.',
        when: canMark,
      },
      {
        id: 'request', at: '#mtConsultList .mt-exp.done:has(.mt-ask-docs .mt-chip.missing) .mt-mail-open', title: '빠진 것을 답장으로 요청하세요', do: 'click', optional: true,
        say: '이름 옆의 편지 아이콘을 누르면 최근 메일이 Outlook에 열립니다. 다른 길로 받았으면 ‘받을 것’을 펼쳐 ‘받음’을 누르세요.',
        when: canMark,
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
        id: 'merging', at: '#mtMergeReport', title: '다 합칠 때까지 기다리세요', do: 'look',
        say: '고른 회신을 양식에 이어 붙이고 있습니다. 끝나면 파일을 어디에 저장할지 묻습니다.',
        when: (d) => d.shown('#mtMerge[aria-busy="true"]'),
      },
      {
        id: 'merged', at: '#mtMergeReport', title: '합친 결과를 확인하세요', do: 'look',
        say: '몇 건을 합쳤는지 나옵니다. 실패했거나 ‘건너뜀’이 있으면 적힌 까닭을 보고 다시 합치세요.',
        care: '합친 파일도 ‘완료’를 누르면 지워집니다. 쓸 파일은 먼저 다른 곳에 복사해 두세요.',
        when: (d) => d.text('#mtMergeReport') !== '' && !d.shown('#mtMerge[aria-busy="true"]'),
      },
      {
        id: 'finish', at: '#mtClose', title: '다 받았으면 ‘완료’를 누르세요', do: 'click', optional: true, done: never,
        say: '추적을 끝내고 받아 둔 파일을 치웁니다. 두 번 눌러야 하고 기록은 남습니다.',
        care: '두 번째에 받아 둔 본문·첨부와 메일 탭에서 내려받은 파일이 지워집니다. 남길 파일은 먼저 복사해 두세요.',
        when: (d) => d.shown('#mtStatus.done'),
      },
      { id: 'back', at: '#mtBack', title: '‘메일 목록’으로 돌아가세요', do: 'click', say: '다른 메일을 이어서 보거나 새 메일을 등록합니다.' },
    ],
    qa: [
      { q: '‘확인 필요’·‘연결 필요’는 무슨 뜻인가요?', a: '‘확인 필요’는 Claude가 정하지 못해 직접 볼 회신이고, ‘연결 필요’는 받을 곳에 없는 사람이 보낸 회신입니다. 수락·거부하거나 받을 곳에 이어 주세요.' },
      { q: '참조나 같은 회사 사람이 표에 없어요', a: '참조는 세지 않고, 다른 회사는 여러 명이어도 한 줄로 묶어 누구든 답하면 완료로 셉니다. 더 기다릴 사람은 표 아래의 ‘받을 곳 추가’로 더하세요.' },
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
      TROUBLE,
      ARRIVING,
      {
        id: 'pending', at: '#mtRefresh:enabled', title: '‘새로고침’으로 자문 메일을 찾으세요', do: 'click',
        say: '보낸 자문 메일이 등록을 기다립니다. 보낸 편지함에서 찾아 등록하며, 다시 보내지는 않습니다.',
        when: (d) => d.shown('#mtListBox .mt-pending-box'),
      },
      {
        id: 'finding', at: '#mtRefresh', title: '찾는 동안 잠시 기다리세요', do: 'look',
        say: '보낸 편지함에서 자문 메일을 찾고 있습니다. 찾으면 저절로 등록됩니다.',
        when: (d) => d.shown('#mtListBox .mt-pending-box') && !d.enabled('#mtRefresh'),
      },
      {
        id: 'byhand', at: '#mtRegister', title: '그래도 남으면 직접 고르세요', do: 'click', optional: true,
        say: '같은 메일이 여러 통이면 저절로 고르지 못합니다. ‘메일 등록’에서 보낸 메일을 고르세요.',
        when: (d) => d.shown('#mtListBox .mt-pending-box') && d.enabled('#mtRefresh'),
      },
      {
        id: 'register', at: '#mtRegister', title: '‘메일 등록’을 누르세요', do: 'click', done: never,
        say: '보낸 편지함에서 회신을 기다릴 메일을 고릅니다. 메일을 다시 보내지는 않습니다.',
        when: (d) => d.shown('#mtEmpty'),
      },
      {
        id: 'stopped', at: (d) => cardAt(d, (text) => /자동 송부 중지/.test(text), '.mt-item-handoff'), title: '멈춘 자동 송부를 확인하세요', do: 'click', done: never,
        say: '‘송부’를 누르면 멈춘 까닭과 할 일이 나옵니다. 바로 보내지지는 않습니다. 이미 나간 것을 확인했으면 ‘완료’로 정리하세요.',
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
        id: 'stray', at: strayAt, title: '‘연결 필요’ 회신을 찾아 이으세요', do: 'choose', among: '.mt-person-open', done: never,
        say: '받을 곳에 없는 사람이 보낸 회신입니다. 위원이 여럿이면 차례로 열어 아래 받은 회신에서 찾으세요.',
      },
      {
        id: 'send', at: (d) => cardAt(d, (text, row) => toSend(text) && !partial(row), '.mt-item-handoff'), title: '확인한 서류를 ‘송부’하세요', do: 'click', done: never,
        say: '행정 담당에게 보낼 내용을 보여 주는 창이 열립니다. 누른다고 바로 보내지지는 않습니다.',
      },
      {
        id: 'sendSome', at: (d) => cardAt(d, (text, row) => toSend(text) && partial(row), '.mt-item-handoff'), title: '확인한 위원부터 보내려면 ‘송부’하세요', do: 'click', optional: true, done: never,
        say: '아직 확인하지 않은 위원이 남아 있습니다. 모두 모아 한 번에 보내려면 ‘다음’을 누르고 기다리세요.',
      },
      {
        id: 'doc', at: '#mtList [data-doc-link]', title: '이 자문의 공문이면 이어 주세요', do: 'click', optional: true,
        say: '기안함에서 찾은 후보입니다. 이름을 눌러 내용을 본 뒤 ‘연결’을 누르세요.',
        care: '누르면 자문 카드에 이 공문이 적힙니다. 메일 탭에서는 되돌릴 수 없습니다.',
      },
      {
        id: 'short', at: (d) => foldAt(d, lacking) || personAt(d, lacking) || mailAt(d, lacking), title: '빠진 것이 있는 곳을 보세요', do: 'click', optional: true,
        say: '회신은 왔지만 받을 것이 모자란 곳입니다. 열면 무엇이 빠졌는지와 요청하는 길이 나옵니다.',
      },
      {
        id: 'finish', at: (d) => cardAt(d, allSent, '.mt-item-done'), title: '다 보낸 자문은 ‘완료’하세요', do: 'click', optional: true, done: never,
        say: '추적을 끝내고 받아 둔 파일을 치웁니다. 두 번 눌러야 하고 기록은 남습니다.',
        care: '두 번째에 받아 둔 본문·첨부와 내려받은 파일, 이어진 자문 카드의 파일이 지워집니다. 남길 파일은 먼저 복사해 두세요.',
      },
      {
        id: 'ready', at: (d) => rowsOf(d).find((row) => row.querySelector('.mt-badge.done') && !row.querySelector('.mt-count.checking'))?.querySelector('.mt-item-open') || null,
        title: '회신이 다 온 메일을 여세요', do: 'click', optional: true,
        say: '회신과 첨부를 보고, 더 기다릴 것이 없으면 ‘완료’로 정리합니다.',
      },
      {
        id: 'open', at: ['#mtList .mt-item-open', '#mtList .mt-person-open', '#mtList .mt-fold'], title: '궁금한 메일을 눌러 보세요', do: 'click', done: never,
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
