// 근태 탭의 아래쪽 안내 — 신청 내역의 줄 · 출장 정산과 송부 · 취소 · 출퇴근 기록. attend.js 가 제 장면 앞에 끼워 넣는다. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// - 위의 신청서와 아래의 펴 둔 줄은 함께 보인다. 사람이 신청서 쪽에 있으면(onForm) 여기 장면은 서지 않고 attend.js 의 것이 선다.
// - 줄은 누를 때마다 통째로 다시 그려진다. d.last 에는 이어진 자리(#atList .x)를 쓰지 않고 그 단추만(.x · [data-act="…"]) 쓴다 — 떨어져 나간 뒤에도 맞게.
// - 되돌리기 어려운 단추는 첫 누름에 .armed 가 붙고 4초 뒤에 풀린다. 그동안은 어느 줄이든 attend.again 하나가 선다.
// - 눌러도 바로 끝나지 않는 단추는 done: never — 일이 되면 단추가 없어지거나 다른 장면이 서고, 안 되면 그 자리에 남아 있어야 한다.
// - HR 에 올리다 안 된 까닭은 신청 내역 위의 붉은 글(#atStatus)에만 적히고 줄에는 표시가 없다. 줄을 다루는 장면은 (기다리는 것 말고는) 모두 refused 로 시작한다.

/* ------------------------------------------------------------ 화면 읽기 */

const never = () => false;
/** 펴 둔 줄 안의 자리. 함수 안에서는 통째로 적는다(검사가 읽을 수 있게). */
const row = (sel) => `#atList > li.open ${sel}`;

/** 출퇴근 기록 변경신청을 올리다 안 됐는가. */
const commuteFail = (d) => d.last('#atCommute') && d.says('#atStatus.error', /변경신청 실패/);
/** 방금 이 줄을 신청서로 불러왔는가(수정 · 근태 변경 · 기념일 지원) — 이어서 할 일은 신청서에 있다. */
const loaded = (d) => d.last('[data-act="edit"], [data-act="change"], [data-act="wfa"]')
  && (d.shown('#atList > li.editing') || d.says('#atStatus', /같은 내용을 폼에 불러왔습니다/));
/** 사람이 위쪽 신청서에 있는가. */
const onForm = (d) => d.shown('#atForm') && (d.last('#atKinds, #atForm, #attend .at-chat') || loaded(d));
/** 펴 둔 줄을 보고 있는가. */
const onRow = (d) => d.shown('#atList > li.open') && !onForm(d);
/** 다른 줄을 펴면 처음부터 안내한다. */
const rowKey = (d) => d.text('#atList > li.open .at-sum');
/** 펴 둔 줄의 상태 — 임시저장 · 결재 중 · 승인 · 끝난 것(반려 · 회수 · 취소가 걸린 것). */
const isTemp = (d) => d.shown('#atList > li.open[class~="st-1"]');
const isWaiting = (d) => d.shown('#atList > li.open[class~="st-2"], #atList > li.open[class~="st-3"]');
const isApproved = (d) => d.shown('#atList > li.open[class~="st-5"]:not(.cancelling):not(.cancelled)');
const isClosed = (d) => d.shown('#atList > li.open[class~="st-4"], #atList > li.open[class~="st-6"], #atList > li.open.cancelling, #atList > li.open.cancelled');
/** 펴 둔 줄이 출장인가 — 올려 둔 출장에서는 신청의 상태가 아니라 여비 정산을 안내한다. */
const tripOpen = (d) => d.shown('#atList > li.open .at-tripline');

/** 여비계산서를 읽거나 올리는 중 · 증빙을 보내는 중. */
const working = (d) => d.shown('#atList > li.open .at-trip-again:disabled') || d.shown('#atList > li.open .at-send > .at-send-note:not(.error)');
/** 지금 하는 일이 적힌 줄. */
const workNote = (d) => d.nodes('#atList > li.open .at-send-note, #atList > li.open .at-after-note').find((n) => d.visible(n) && /중(\.\.\.|…)/.test(n.textContent))
  || d.first('#atList > li.open .at-tripline');
/** 보내다 실패했는가 — 같은 자리에 적히는 "먼저 정해 주세요"·"지금은 쪽지로 갑니다" 는 실패가 아니다. */
const sendFail = (d) => d.nodes('#atList > li.open .at-send > .at-send-note.error:not(.at-send-held)').some((n) => !/먼저 (정해|올려) 주세요|쪽지로 갑니다/.test(n.textContent));
/** Teams로 보내려 했는데 닿지 못해 쪽지로 바뀌었다는 글. */
const teamsNote = (d) => d.nodes('#atList > li.open .at-send > .at-send-note.error').find((n) => /쪽지로 갑니다/.test(n.textContent)) || null;
/** 보낼 곳이 정해졌는가 — 전에 보낸 줄을 골랐거나, 과제·계정과 받는 사람을 다 적었다. */
const placed = (d) => d.on('#atList > li.open .at-send-set') || (d.filled('#atList > li.open [data-send="account"]') && d.shown('#atList > li.open .at-send-picked'));
/** 못 읽은 값의 칸 — 적고 있는 칸, 아니면 빈 첫 칸(적는 동안 마우스가 다음 칸으로 달아나지 않게). */
const fixAt = (d) => {
  const here = d.doc.activeElement;
  if (here?.matches?.('.at-fix-input')) return here;
  return d.nodes('#atList > li.open .at-fix-input').find((n) => !n.disabled && !n.value.trim()) || null;
};
/** 숫자로 읽지 못하는 칸 — 단추를 눌러도 올라가지 않는데, 까닭은 신청 내역 위에만 적힌다(쉼표·원·박은 패널이 걸러 읽는다). */
const notNumber = (d, sel) => d.nodes(sel).find((n) => n.value.trim() && !(Number(n.value.replace(/[,\s원박]/g, '')) > 0)) || null;
/** 고치는 편의 날짜·시각 칸 — 오는 편을 고치는데 마우스가 가는 편으로 가지 않게. */
const editAt = (d) => {
  const boxes = d.nodes('#atList > li.open .at-pre-redo .at-leg-edit');
  return boxes.find((n) => n.contains(d.doc.activeElement)) || boxes[0] || null;
};
/** 막 편 출장의 여비계산서를 찾거나 그 안을 읽는 중. */
const reading = (d) => d.says('#atList > li.open .at-tripline', /확인 중/) || d.says('#atList > li.open .at-after', /확인하는 중/);
/** 숙박 영수증·항공권이 필요 없는 당일 출장. */
const dayTrip = (d) => d.says('#atList > li.open .at-after-drop .at-file', /사후정산 대상이 아닙니다/);
const kept = (d) => d.shown('#atList > li.open .at-kept li[data-kept], #atList > li.open .at-lodge');
/** 아직 지난 출장이 아니고 넣어 둔 증빙도 없는가 — 사전정산을 마쳤어도 다녀올 때까지는 할 일이 없다. 돌아온 날에도 참이라 "아직 안 끝났다"고 말하지 않는다. */
const early = (d) => !d.shown('#atList > li.open.past') && !kept(d);
/** 사전정산에 없는 두 편이 비행기와 KTX 로 올라가 있는가 — 항공권을 한 편만 넣으면 고르지 않은 편은 KTX 요금으로 저절로 들어간다. */
const autoTrain = (d) => !d.shown('#atList > li.open [data-act="legs-go"]') && d.shown('#atList > li.open .at-legs [data-t="plane"][aria-pressed="true"]') && d.shown('#atList > li.open .at-legs [data-t="train"][aria-pressed="true"]');
/** ‘안 탐’으로 둔 편이 있어 저장·올리기·보내기가 통째로 막혔는가 — 까닭이 안쪽 값의 이름으로만 적혀 사람은 알 수 없다. 패널이 그 값을 받게 되면 이 글이 나오지 않는다. */
const offBlocked = (d) => d.nodes('#atList > li.open .at-after-note.error, #atList > li.open .at-send-note.error').some((n) => d.visible(n) && /값\(none\)/.test(n.textContent));
/** 영수증을 읽을 Claude가 이어져 있지 않은가. */
const unread = (d) => d.says('#atList > li.open .at-after > .at-after-note.error', /Claude 연결/);
/** ‘안 탐’으로 둔 편의 줄. */
const offLegRow = (d) => d.nodes('#atList > li.open .at-legs .at-leg').find((n) => d.visible(n) && /안 탐/.test(n.textContent)) || null;
/** 여비계산서가 없는 출장인가 — 줄의 ‘상신’은 결재만 올리고 계산서를 만들지 않는다. */
const noSheet = (d) => d.says('#atList > li.open .at-tripline', /여비계산서 없음|찾지 못했습니다/);
/** 사전정산을 아직 확정하지 않았는가 · 사후정산을 쓰는 중인가(증빙 넣는 곳은 사전정산 때도 있다) · 정산을 마치고 보냈는가. */
const isPre = (d) => d.shown('#atList > li.open [data-act="pre-done"]');
const dropAt = (d) => d.shown('#atList > li.open .at-after-drop');
const isSent = (d) => d.shown('#atList > li.open .at-send-done') && d.shown('#atList > li.open .at-send-add');
/** 한 번 보낸 출장인가 — 단추 이름이 ‘다시 보내기’다. */
const resending = (d) => d.says('#atList > li.open .at-send-go', /다시/);
/** 기본금액을 넘은 첫 숙박 — 부서장이 승인할 수 있는 상한액까지 넘었으면(beyond) 고를 것이 셋이다. */
const overAt = (d) => d.first('#atList > li.open .at-after-ask li:has([data-act="ask-cap"])');
const beyond = (d) => !!overAt(d)?.querySelector('[data-act="ask-max"]');
/** 같은 기간에 올려 둔 출장의 줄 — 임시저장·회수·반려한 줄을 폈는데 정산은 그 줄에 있을 때. */
const twinAt = (d) => {
  if (!d.says('#atList > li.open .at-tripline', /그 줄에서 봅니다/)) return null;
  const days = (n) => n?.querySelector('.at-sum')?.textContent.match(/\d+\/\d+(~\d+\/\d+)?/)?.[0];
  const here = days(d.first('#atList > li.open'));
  return d.nodes('#atList > li:not(.open) > .at-head').find((n) => n.querySelector('.at-trip') && days(n) === here) || null;
};

/* ------------------------------------------------------------ 오는 길 */

// 그 화면으로 데려가 달라고 하면 엔진은 enter 를 차례로 보이고, 다 지났는데도 장면이 서지 않으면 그 장면의 단계를 **지금 펴 둔 줄에다** 말한다.
// - 길은 그 상태의 줄을 찾아 가리키고, 그 줄을 폈을 때만 끝난다. 아무 줄이나 펴면 끝나게 두면 승인된 신청을 두고 "아직 올라가지 않았다"고 하며 맴돈다.
// - 어느 줄에나 있는 자리(.at-reason · .at-st · 접는 머리 …)를 짚는 단계에는 그 상태일 때만 서게 when 을 둔다.

/** 출장 줄 오른쪽 끝의 정산 딱지. 없으면 빈 글. */
const chipOf = (head) => head?.querySelector('.at-trip')?.textContent.trim() || '';
const openChip = (d) => chipOf(d.first('#atList > li.open > .at-head'));
const sumOf = (head) => head.querySelector('.at-sum')?.textContent || '';
/** 올려 둔(신청·승인) 출장의 줄 — 임시저장·반려·회수·취소한 것은 정산하지 않는다. */
const liveTrips = (d) => d.nodes('#atList > li:not(.cancelling):not(.cancelled) > .at-head').filter((n) => d.visible(n) && /\bst-[235]\b/.test(n.parentElement.className) && /출장/.test(sumOf(n)));
/**
 * 그 가운데 하나 — 다녀온 것부터, 없으면 오늘에 가장 가까운 것: 목록은 늦은 날짜가 먼저이고, 오늘 돌아온 출장은 내일이 되어야
 * 지난 것(.past)이 되므로 앞날의 출장들 아래에 있다.
 */
const pick = (trips) => trips.find((n) => n.parentElement.matches('.past')) || trips.at(-1) || null;
const tripBy = (d, re) => pick(liveTrips(d).filter((n) => re.test(chipOf(n))));
/** 정산할 출장의 줄 — 덜 끝난 것부터. 딱지는 목록보다 몇 초 늦게 붙으므로, 그동안은 날짜로 고른다. */
const DUE = /^(?!정산완료)./;
const tripRow = (d) => tripBy(d, DUE) || pick(liveTrips(d));
/** 정산 딱지로 가려 찾는 길 — 여비계산서를 못 읽어 딱지가 하나도 없으면 아무 출장이나 펴도 된다(그 줄에 까닭이 적힌다). */
const tagged = (re) => ({
  tags: true,
  found: (d) => tripBy(d, re),
  opened: (d) => (d.shown('#atList .at-trip') ? re.test(openChip(d)) : tripOpen(d)),
});
const listing = (d) => d.shown('#atListWrap[aria-busy="true"]');
const retryList = {
  id: 'retry', at: '#refresh', title: '새로고침을 누르세요', do: 'click', when: (d) => d.says('#atStatus', /신청 내역을 읽지 못했습니다/), done: never,
  say: '신청 내역을 읽지 못했습니다. 머리의 둥근 화살표를 누르면 다시 읽습니다.',
};
/** 목록이 서기까지 — 읽는 몇 초 동안에도, 로그인이 풀렸거나 못 읽었을 때도 가던 길이 끊기지 않게. */
const listFirst = (opened) => [
  {
    id: 'login', at: '#atOpenLogin', title: '‘eclass 열기’를 눌러 로그인하세요', do: 'click', done: never,
    say: '로그인이 풀려 신청을 읽지 못했습니다. 로그인하고 패널로 돌아오면 저절로 다시 읽습니다.',
  },
  retryList,
  {
    id: 'listing', at: ['#atStatus', '#atListWrap'], title: '목록을 읽을 때까지 기다리세요', do: 'look', when: (d) => listing(d) && !opened(d), done: never,
    say: 'HR에서 신청을 가져오고 있습니다. 기간이 길면 조금 더 걸립니다.',
  },
];
/**
 * 출장 줄까지 — 여비 정산은 출장 줄을 펴야 나온다. found 는 가리킬 줄, opened 는 그 줄을 폈는가, lack 은 그런 줄이 없을 때의 말,
 * older 는 8주보다 이른 것까지 찾아보게 할 것인가(없는 것이 정상인 상태를 찾아 자꾸 거슬러 가지 않게), tags 는 정산 딱지로 가려 찾는가.
 */
const toTrip = ({
  title = '정산할 출장을 누르세요', say = '줄이 펴지면서 여비계산서와 증빙 넣는 곳이 나옵니다.', lack = '출장이', older = true, tags = false, found = tripRow, opened = tripOpen,
} = {}) => {
  // 다 읽었는데 찾는 줄이 없다 — 지난 것을 더 읽어야 한다.
  const lost = (d) => !opened(d) && !listing(d) && !found(d);
  return [
    {
      id: 'kind', at: '#atKinds [data-kind="trip"]', title: '‘출장’을 누르세요', do: 'click',
      say: '아래 신청 내역에 출장만 남습니다.', done: (d) => d.on('#atKinds [data-kind="trip"], #atKinds [data-view="all"]') || tripOpen(d),
    },
    ...listFirst(opened),
    ...(tags ? [{
      id: 'tags', at: '#atListWrap', title: '정산 상태가 붙을 때까지 기다리세요', do: 'look', when: (d) => !d.shown('#atList .at-trip') && liveTrips(d).length > 0 && !tripOpen(d), done: never,
      say: '출장 줄 오른쪽 끝에 ‘정산전’ 같은 딱지가 붙습니다. 몇 초가 지나도 안 붙으면 출장을 하나 눌러 까닭을 보세요.',
    }] : []),
    {
      id: 'more', at: '#atBack8', title: '‘8W’를 누르세요', do: 'click', when: (d) => lost(d) && !d.on('#atBack8, #atRangeBtn') && !d.shown('#atRangeBox'), done: never,
      say: `지금 보이는 것 가운데 ${lack} 없습니다. 지난 8주에 다녀온 것까지 다시 읽습니다.`,
    },
    ...(older ? [
      {
        id: 'older', at: '#atRangeBtn', title: '달력 아이콘으로 기간을 정하세요', do: 'click', when: (d) => lost(d) && d.on('#atBack8') && !d.shown('#atRangeBox'), done: never,
        say: `이 기간에는 ${lack} 없습니다. 더 이른 날부터 조회해 보세요.`,
      },
      {
        id: 'range', at: '#atRangeBox', title: '시작일을 앞당겨 조회하세요', do: 'select', when: lost, done: never,
        say: '다녀온 날이 들어가게 시작일을 고른 뒤 ‘조회’를 누르세요.',
      },
    ] : []),
    { id: 'row', at: found, title, do: 'click', say, done: opened },
    {
      id: 'reading', at: row('.at-tripline'), title: '읽을 때까지 기다리세요', do: 'look', when: (d) => reading(d), done: never,
      say: 'e-Class에서 이 출장의 여비계산서를 찾고 있습니다.',
    },
  ];
};
/** 사후정산과 송부는 사전정산을 확정해야 할 수 있다. */
const needPre = {
  id: 'pre', at: row('[data-act="pre-done"]'), title: '먼저 ‘사전정산 완료’를 누르세요', do: 'click', done: never,
  say: '교통편과 식비가 맞으면 4초 안에 두 번 누르세요. 확정해야 사후정산을 올리고 보낼 수 있습니다.', care: '두 번째 누름에 e-Class에서 사전정산이 확정됩니다.',
};
/** 신청 줄까지 — name 은 찾는 신청을 부르는 말, found 는 가리킬 줄, opened 는 그 줄을 폈는가. */
const toRow = (name, found, opened) => [
  {
    id: 'all', at: '#atKinds [data-view="all"]', title: '‘내역’을 누르세요', do: 'click',
    say: '종류를 가리지 않고 올린 신청이 모두 나옵니다.', done: (d) => d.on('#atKinds [data-view="all"]') || !!found(d) || opened(d),
  },
  ...listFirst(opened),
  {
    id: 'more', at: '#atBack8', title: '‘8W’를 누르세요', do: 'click', when: (d) => !opened(d) && !listing(d) && !found(d) && !d.on('#atBack8, #atRangeBtn') && !d.shown('#atRangeBox'), done: never,
    say: `지금 보이는 것 가운데 ${name} 신청이 없습니다. 지난 8주의 것까지 다시 읽습니다.`,
  },
  {
    id: 'row', at: found, title: `${name} 신청의 줄을 누르세요`, do: 'click',
    say: '줄이 펴지면서 그 신청에 할 수 있는 단추가 나옵니다.', done: opened,
  },
];
/** 출장이 아닌 줄부터 — 출장 줄을 펴면 상태보다 여비 정산을 먼저 안내한다. */
const plainRow = (d, sel) => d.nodes(sel).find((n) => d.visible(n) && !/출장/.test(sumOf(n))) || d.first(sel);
/** 취소신청을 올릴 수 있는 줄 — 승인된 것 가운데 유연근무는 여기서 취소하지 못한다. */
const cancelRow = (d) => d.nodes('#atList > li[class~="st-5"]:not(.cancelling):not(.cancelled) > .at-head').find((n) => d.visible(n) && !/유연근무/.test(sumOf(n))) || null;
/** 출퇴근 기록까지 — ‘유연’에서만 보인다. */
const toCommute = {
  id: 'flex', at: '#atKinds [data-kind="flex"]', title: '‘유연’을 누르세요', do: 'click',
  say: '신청서 아래에 출퇴근 위반 목록이 나옵니다.', done: (d) => d.shown('#atCommute'),
};
/** 출퇴근 기록을 읽는 중 · 못 읽었다 — 목록을 볼 때도, 고치러 가는 길에도. */
const cmReading = {
  id: 'reading', at: '#atCommuteWrap', title: '기록을 읽을 때까지 기다리세요', do: 'look', done: never,
  say: 'HR에서 출퇴근 기록을 가져오고 있습니다. 기간이 길면 조금 더 걸립니다.', when: (d) => d.shown('#atCommuteWrap[aria-busy="true"]') || d.says('#atCommuteEmpty', /읽는 중/),
};
const cmRetry = {
  id: 'retry', at: '#refresh', title: '새로고침을 누르세요', do: 'click', done: never,
  say: '출퇴근 기록을 읽지 못했습니다. 머리의 둥근 화살표를 누르면 다시 읽습니다.', when: (d) => d.shown('#atCommuteEmpty.at-cm-err'),
};
/** 고칠 날이 없을 때 — 기간 단추가 있는 제목 줄을 짚는다. 그 아래의 글을 짚으면 말풍선이 바로 그 단추를 덮는다. */
const cmOlder = { at: '#atCommute .at-commute-head', among: '[data-commute="3m"], [data-commute="6m"], [data-commute="12m"]', title: '찾는 날이 없으면 기간을 늘리세요', do: 'choose' };

/* ------------------------------------------------------------ 여러 장면에 같이 있는 것 */

/** 줄의 단추(상신·회수·삭제·취소신청 …)를 눌렀는데 안 됐다. */
const refused = {
  id: 'refused', at: '#atStatus', title: '안 된 까닭을 읽어 보세요', do: 'look', when: (d) => d.last('.at-acts, .at-cancel') && d.says('#atStatus.error', /실패|못했습니다|그대로입니다/),
  say: '붉은 글에 적혀 있습니다. 다시 눌러도 안 되면, 단추 줄 끝의 창 모양 아이콘으로 HR 화면을 열어 직접 하세요.',
};
const failed = {
  id: 'failed', at: row('.at-after > .at-after-note.error:not(.at-after-warn)'), title: '안 된 까닭을 읽어 보세요', do: 'look', optional: true, when: (d) => !offBlocked(d) && !unread(d),
  say: '붉은 글에 무엇이 모자란지 적혀 있습니다. 고친 뒤 다시 하세요. 다 읽었으면 × 로 지울 수 있습니다.',
};
/** 영수증을 읽지 못한다 — 사후정산이 끝나기 전에는 Claude 없이 담아 두지도 못한다. */
const noAi = {
  ...failed, id: 'noAi', title: 'Claude부터 이으세요', optional: false,
  // e-Class를 열고 왔으면 거기서 적은 것이다 — 이 글이 카드에 남아 있어도 다시 말하지 않는다.
  when: (d) => unread(d) && d.shown('#atList > li.open .at-after-drop') && !d.last('[data-act="after"], .at-trip-again'),
  say: '영수증은 Claude가 읽습니다. 머리의 톱니에서 ‘LLM’을 열어 이은 뒤 다시 넣거나, ‘사후정산’ 줄 끝의 창 모양 아이콘으로 e-Class를 열어 직접 적으세요.',
};
/** 넣은 파일을 받지 않았거나 웹 화면을 찍지 못했다 — 카드에는 아무 표시가 없다. */
const unfit = {
  id: 'unfit', at: '#atStatus', title: '넣지 못한 까닭을 읽어 보세요', do: 'look', when: (d) => d.says('#atStatus.error', /아니라 뺐습니다|이하로 넣어 주세요|캡처하지 못했습니다/),
  say: '붉은 글에 적혀 있습니다. 파일은 이미지나 PDF만, 한 장에 10MB까지 받습니다.',
};
const retype = {
  title: '숫자로 다시 적으세요', do: 'type', done: never,
  say: '숫자로 읽지 못해 아직 올리지 않았습니다. 숫자와 쉼표만 남기고 지우세요.',
};
/** ‘안 탐’으로 둔 편 때문에 막혔다(사후정산) — 되돌려야 풀리고, 그 줄은 e-Class에서만 지울 수 있다. */
const offLeg = {
  id: 'offLeg', at: (d) => offLegRow(d)?.querySelector('[data-t="train"]') || null, title: '‘안 탐’으로 둔 편을 기차로 되돌리세요', do: 'click', when: offBlocked,
  say: '‘안 탐’이 있으면 여기서는 올리거나 보낼 수 없습니다. 되돌려 증빙을 다 올린 다음, 보내기 전에 e-Class에서 그 줄을 지우고 사후정산까지 확정하세요.',
};
/** e-Class의 정산 화면을 열고 온 뒤 — 거기서 고친 것은 다시 읽어야 보인다. */
const comeBack = {
  id: 'comeBack', at: row('.at-trip-again'), title: 'e-Class에서 고쳤으면 다시 읽으세요', do: 'click', when: (d) => d.last('[data-act="after"], [data-act="pre-open"]'), done: never,
  say: '둥근 화살표 아이콘입니다. e-Class에서 고치거나 확정한 것을 여기로 가져옵니다.',
};
const warn = {
  id: 'warn', at: row('.at-kept li.warn'), title: '⚠ 가 붙은 증빙을 확인하세요', do: 'look', optional: true, done: never,
  say: '옆에 까닭이 적혀 있습니다. 이 출장의 것이 맞으면 ‘확정’을, 아니면 × 를 누르세요. 종류를 잘못 읽었으면 왼쪽 딱지를 눌러 바꾸세요.',
};
const keptGo = {
  id: 'keptGo', at: row('[data-act="kept-go"]:not(.armed)'), title: '아직 안 올린 증빙을 올리세요', do: 'click', done: never,
  say: '보관만 하고 사후정산에 올리지 않은 증빙이 있습니다. 4초 안에 두 번 눌러야 올라갑니다.',
};
/** 증빙은 넣는 것만으로 e-Class에 올라간다 — 넣으라고 하는 자리마다 붙인다. */
const upCare = '숙박 영수증과 항공권은 넣으면 읽는 대로 e-Class의 사후정산에 올라갑니다.';
/** 정산을 마친 출장의 증빙 넣기 — Claude가 연결돼 있을 때만 읽어서 올린다. */
const addCare = 'Claude가 연결돼 있으면 숙박 영수증과 항공권은 e-Class의 사후정산에도 바로 올라갑니다.';
/** 정산금액을 고르는 단추 — 문서가 여럿이면 다 정한 때에 올라간다. */
const askCare = '더 정할 것이 없으면 누르는 대로 e-Class의 사후정산에 올라갑니다.';
/** 요금을 몰라 사후정산에 올리지 못하는 편이 있는가 — 까닭은 그 편에 붉게 적힌다. 그대로 보내면 그 편의 요금만 빠진 채 확정된다. */
const noFare = (d, re) => d.nodes('#atList > li.open .at-legs .at-leg-what.error').some((n) => d.visible(n) && re.test(n.textContent));
const fares = [
  {
    id: 'fare', at: row('.at-after-drop'), title: '비행기를 탄 편은 항공권을 넣으세요', do: 'drop', optional: true, when: (d) => noFare(d, /항공권을 넣어/), done: never,
    say: '비행기 요금은 항공권에서 읽습니다. 넣지 않으면 그 편의 요금은 사후정산에 올라가지 않습니다.', care: upCare,
  },
  {
    id: 'fareOpen', at: row('.at-after-head [data-act="after"]'), title: '모르는 요금은 e-Class에서 적으세요', do: 'click', optional: true, when: (d) => noFare(d, /^(?!.*항공권을 넣어)/),
    say: '버스 요금과, KTX가 없는 구간의 요금은 여기서 채우지 못합니다. 이 창 모양 아이콘으로 사후정산 화면을 열어 그 편을 적고 저장하세요.',
  },
];
/** 보낼 곳이 비어 ‘보내기’가 꺼져 있다. */
const where = {
  id: 'where', at: [row('.at-send-sets'), row('.at-send-pair')], title: '증빙을 보낼 곳을 정하세요', do: 'click', done: never,
  when: (d) => d.shown('#atList > li.open .at-send-go') && !d.enabled('#atList > li.open .at-send-go') && !placed(d),
  say: '과제·계정과 받는 사람이 정해지면 ‘보내기’가 켜집니다.',
};
/** 보내기 — 한 번 보낸 출장에서는 단추 이름이 바뀐다. */
const pressSend = (id, lead, say, when = () => true, done = never) => [
  { id, at: row('.at-send-go:enabled'), title: `${lead}‘보내기’를 누르세요`, say, do: 'click', when: (d) => when(d) && !resending(d), done },
  { id: `${id}Again`, at: row('.at-send-go:enabled'), title: `${lead}‘다시 보내기’를 누르세요`, say, do: 'click', when: (d) => when(d) && resending(d), done },
];
const change = {
  label: '날짜나 시각 바꾸기', at: row('[data-act="change"]'),
  say: '‘근태 변경’을 누르면 이 내용이 위 신청서에 들어옵니다. 승인 전이면 한 번 더 눌러야 회수됩니다.',
};
const cancel = {
  label: '취소하기', at: [row('[data-act="cancel"]'), row('[data-act="recall"]')],
  say: '승인된 것은 ‘취소신청’을 눌러 사유를 적고, 승인 전이면 ‘회수’로 거둡니다.',
};
const web = { label: 'HR 화면에서 보기', at: row('[data-act="web"]'), say: '창 모양 아이콘을 누르면 이 신청의 HR 화면이 새 탭에 열립니다.' };
const sheet = { label: '여비계산서 열어 보기', at: row('[data-act="trip"]'), say: '숫자가 적힌 계산서 아이콘입니다. e-Class의 여비계산서가 새 탭에 열립니다.' };
const reread = { label: '계산서 다시 읽기', at: row('.at-trip-again'), say: '둥근 화살표 아이콘입니다. e-Class에서 직접 고친 내용을 다시 가져옵니다.' };
const redoPre = {
  label: '사전정산 고치기', at: [row('.at-send-redo [data-act="pre-redo"]'), row('.at-part-edit')],
  say: '교통편과 식수를 고쳐 다시 저장하는 칸이 열립니다. 저장하기 전에는 아무것도 바뀌지 않습니다.',
};
const redoPost = {
  label: '사후정산 고치기', at: row('[data-act="after-reopen"]'), when: (d) => d.says('#atList > li.open [data-act="after-reopen"]', /다시하기/),
  say: '‘사후정산 다시하기’를 누르면 증빙 넣는 칸이 다시 나옵니다. 증빙을 넣거나 보내기 전에는 그대로입니다.',
};

/** 색이 바뀐 단추 하나 — 지금 누르면 정말로 된다. */
const again = (act, title, say, care) => ({ id: act, at: row(`button.armed[data-act="${act}"]`), title, say, do: 'click', care, done: never });

/** @type {import('./index.js').Scene[]} */
export default [
  /* ---------------------------------------------------------- 먼저 처리할 것 */
  {
    id: 'attend.sendPopup', mode: 'attend', title: '보낼 내용 확인',
    about: '여비 증빙을 누구에게 어떤 글과 함께 보내는지 마지막으로 확인하는 창입니다.',
    when: (d) => d.shown('#attend > .at-pop'),
    enter: [
      ...toTrip(),
      needPre,
      where,
      ...pressSend('send', '', '바로 나가지 않고 보낼 내용을 먼저 보여 줍니다. 넣을 증빙이 있으면 먼저 넣으세요.', () => true, (d) => d.shown('#attend > .at-pop')),
    ],
    can: [
      { label: '보내지 않고 닫기', at: '#attend > .at-pop [data-pop="cancel"]', say: '아직 아무것도 나가지 않았습니다. 고친 뒤 ‘보내기’를 다시 누르면 됩니다.' },
    ],
    steps: [
      {
        id: 'to', at: '#attend > .at-pop .at-pop-to', title: '받는 사람과 과제를 확인하세요', do: 'look',
        say: '어느 길로 증빙이 몇 장 가는지도 적혀 있습니다. 틀렸으면 ‘취소’로 닫고 고치세요.',
      },
      {
        id: 'held', at: '#attend > .at-pop .at-pop-held', title: '빠지는 증빙이 있는지 보세요', do: 'look', optional: true,
        say: '⚠ 가 붙은 증빙은 함께 가지 않습니다. 보내야 하면 창을 닫고 그 증빙의 ‘확정’을 누르세요.',
      },
      {
        id: 'settle', at: '#attend > .at-pop [data-pop="go"]', title: '‘저장·확정 후 보내기’를 누르세요', do: 'click', when: (d) => d.says('#attend > .at-pop [data-pop="go"]', /확정/), done: never,
        say: '사후정산을 마치고 증빙을 PDF 하나로 묶어 보냅니다. 끝날 때까지 패널을 닫지 마세요.',
        care: '누르면 사후정산이 확정되고 받는 사람에게 실제로 나갑니다.',
      },
      {
        id: 'go', at: '#attend > .at-pop [data-pop="go"]', title: '맞으면 ‘보내기’를 누르세요', do: 'click', when: (d) => !d.says('#attend > .at-pop [data-pop="go"]', /확정/), done: never,
        say: '증빙을 PDF 하나로 묶어 보냅니다. 끝날 때까지 패널을 닫지 마세요.',
        care: '누르면 받는 사람에게 실제로 나갑니다.',
      },
    ],
    qa: [
      { q: '여비 증빙을 보내면 무엇이 가나요?', a: '여비계산서 출력과 보관한 증빙이 PDF 하나로 묶여 갑니다. ⚠ 가 붙은 증빙은 ‘확정’을 눌러야 함께 갑니다.' },
    ],
  },

  {
    id: 'attend.login', mode: 'attend', title: '로그인이 필요해요',
    about: '로그인이 풀려 근태를 읽지 못했습니다. 로그인하면 저절로 다시 읽습니다.',
    when: (d) => d.shown('#atOpenLogin'),
    steps: [
      { id: 'login', at: '#atOpenLogin', title: '‘eclass 열기’를 눌러 로그인하세요', say: '누르면 로그인 탭이 열립니다. 로그인을 마치고 패널로 돌아오면 저절로 다시 읽습니다.', do: 'click' },
      { id: 'refresh', at: '#refresh', title: '그대로면 새로고침을 누르세요', say: '머리의 둥근 화살표입니다. 로그인했는데도 이 글이 남아 있을 때 누릅니다.', do: 'click', done: never },
    ],
    qa: [
      { q: '로그인했는데 근태가 안 읽혀요', a: 'e-Class에 로그인한 뒤 머리의 새로고침을 누르세요. HR은 e-Class 로그인을 그대로 쓰므로 따로 로그인하지 않습니다.' },
    ],
  },

  {
    id: 'attend.listBusy', mode: 'attend', title: 'HR에서 처리하는 중',
    about: '누른 것을 HR에 올리고 있습니다. 끝나면 신청 내역이 저절로 바뀝니다.',
    when: (d) => d.shown('#attend[aria-busy="true"]') && !onForm(d),
    steps: [
      { id: 'wait', at: ['#atStatus', '#atList > li.open .at-head'], title: '끝날 때까지 기다리세요', say: '지금 하는 일이 여기에 적힙니다. 길면 1분쯤 걸리니 패널을 닫지 마세요.', do: 'look', done: never },
    ],
  },

  {
    id: 'attend.again', mode: 'attend', title: '한 번 더 누르기',
    about: '되돌리기 어려운 일은 같은 단추를 두 번 눌러야 됩니다. 그만두려면 4초만 기다리세요.',
    when: (d) => d.shown('#atList > li.open button.armed'),
    key: (d) => d.nodes('#atList > li.open button.armed')[0]?.dataset.act || '',
    steps: [
      again('cancel-go', '한 번 더 누르면 취소신청이 올라갑니다', '결재가 나면 이 근태가 취소됩니다.', '지금 누르면 결재로 올라가고, 출장이면 여비계산서도 지워집니다.'),
      again('change', '한 번 더 누르면 회수합니다', '회수가 끝나면 같은 내용이 위 신청서에 들어옵니다. 고쳐서 다시 올리세요.', '지금 누르면 올려 둔 결재요청이 거둬집니다.'),
      again('recall', '한 번 더 누르면 회수합니다', '회수한 신청은 줄에 남아 있고, 다시 올리려면 새로 적어야 합니다.', '지금 누르면 올려 둔 결재요청이 거둬집니다.'),
      again('delete', '한 번 더 누르면 지워집니다', '이 신청이 목록에서 없어집니다.', '지금 누르면 HR에서 지워지고 되살릴 수 없습니다.'),
      again('trip-drop', '한 번 더 누르면 지워집니다', '취소신청을 올린 출장의 여비계산서를 치웁니다.', '지금 누르면 e-Class의 여비계산서가 지워집니다.'),
      again('pre-done', '한 번 더 누르면 확정됩니다', '확정하면 사후정산을 올리고 증빙을 보낼 수 있습니다.', '지금 누르면 e-Class에서 사전정산이 확정됩니다.'),
      again('pre-save', '한 번 더 누르면 저장됩니다', '고친 교통편과 식수로 사전정산을 다시 저장합니다.', '지금 누르면 e-Class의 사전정산이 이 내용으로 바뀝니다.'),
      again('kept-go', '한 번 더 누르면 올라갑니다', '보관한 증빙을 읽은 내용대로 올립니다.', '지금 누르면 e-Class의 사후정산에 올라갑니다. 사전정산이 아직이면 그것부터 확정됩니다.'),
      again('legs-go', '한 번 더 누르면 올라갑니다', '고른 교통편을 올립니다.', '지금 누르면 e-Class의 사후정산에 올라갑니다.'),
      again('lodge-del', '한 번 더 누르면 지워집니다', '이 숙박 줄이 정산에서 빠집니다. 보관한 증빙은 그대로입니다.', '지금 누르면 e-Class의 사후정산에서 지워집니다.'),
    ],
    qa: [
      { q: '왜 같은 단추를 두 번 눌러야 하나요?', a: '회수·삭제·확정처럼 되돌리기 어려운 일은 첫 누름에 단추의 글만 바뀝니다. 4초 안에 한 번 더 눌러야 되고, 그냥 두면 원래대로 돌아옵니다.' },
    ],
  },

  /* ---------------------------------------------------------- 출퇴근 기록 */
  {
    id: 'attend.commuteFix', mode: 'attend', title: '출퇴근 기록 고치기',
    about: '지각이나 조퇴로 잘못 찍힌 날의 출근·퇴근 시간을 고쳐 달라고 결재를 올립니다.',
    when: (d) => d.shown('#atCommuteList li.editing .at-cm-form') && (d.last('#atCommute') || !d.last('#attend')),
    // 올리다 안 되면 같은 칸이 적은 그대로 다시 선다 — 까닭부터 처음처럼 안내한다.
    key: (d) => (d.nodes('#atCommuteList li.editing')[0]?.dataset.date || '') + (commuteFail(d) ? '!' : ''),
    enter: [
      toCommute,
      cmReading,
      cmRetry,
      {
        id: 'fix', at: '#atCommuteList [data-cmfix]', title: '고칠 날의 ‘변경’을 누르세요', do: 'click',
        say: '그 줄 아래에 시각과 사유를 적는 칸이 나옵니다.', done: (d) => d.shown('#atCommuteList li.editing .at-cm-form'),
      },
      {
        ...cmOlder, id: 'sent', when: (d) => d.shown('#atCommuteList .at-cm-sent') && !d.shown('#atCommuteList [data-cmfix]'), done: never,
        say: '아래 ‘변경 신청함’은 이미 올린 날이라 결재만 기다리면 됩니다. ‘3M’은 석 달, ‘6M’은 여섯 달 전부터 보여 줍니다.',
      },
      {
        ...cmOlder, id: 'none', when: (d) => d.shown('#atCommuteEmpty'), done: never,
        say: '이 기간에는 고칠 날이 없습니다. 기록은 이삼일 늦게 올라옵니다. ‘3M’은 석 달, ‘6M’은 여섯 달 전부터 보여 줍니다.',
      },
    ],
    can: [
      { label: '다음 날 퇴근으로 적기', at: '#atCommuteList li.editing .at-cm-next', say: '자정을 넘겨 퇴근했으면 ‘익일’을 켜세요.' },
      { label: '고치지 않고 닫기', at: '#atCommuteList li.editing [data-cmclose]', say: '× 를 누르면 칸이 닫히고 기록은 그대로입니다.' },
    ],
    steps: [
      {
        id: 'wait', at: '#atCommuteList li.editing [data-cmsend]', title: '올라갈 때까지 기다리세요', do: 'look', done: never,
        say: 'HR에 올리고 있습니다. 끝나면 그 날의 줄이 ‘변경 신청함’으로 바뀝니다.', when: (d) => d.shown('#atCommuteList li.editing [data-cmsend]:disabled'),
      },
      {
        id: 'confirm', at: '#atCommuteList li.editing .at-cm-send.armed:enabled', title: '한 번 더 누르면 올라갑니다', do: 'click', done: never,
        say: '아직 올라가지 않았습니다. 시각이나 사유를 고치면 처음으로 돌아갑니다.', care: '지금 누르면 출퇴근 기록 변경신청이 결재로 올라갑니다.',
      },
      { ...refused, when: commuteFail, say: '붉은 글에 적혀 있습니다. 적은 시각과 사유는 그대로 있으니, 고친 뒤 다시 올리세요.' },
      // 칸이 열리면 패널이 사유 칸에 커서를 넣는다 — 시각을 앞에 두면 지나친 것으로 되어 보이지 않는다.
      {
        id: 'reason', at: '#atCommuteList li.editing [data-cm="reason"]', title: '변경 사유를 적으세요', do: 'type', eg: '출근 태그를 찍지 못함',
        say: '결재하는 분이 보는 글입니다. 비워 두면 올라가지 않습니다.', done: (d) => d.filled('#atCommuteList li.editing [data-cm="reason"]'),
      },
      {
        id: 'time', at: '#atCommuteList li.editing [data-cm="start"]', title: '출근·퇴근 시각을 확인하세요', do: 'type', optional: true,
        say: '어긴 쪽만 계획한 시각으로 채워 두었습니다. 실제와 다르면 08:30처럼 고쳐 적으세요.', done: (d) => d.last('[data-cm="start"], [data-cm="end"]'),
      },
      {
        id: 'send', at: '#atCommuteList li.editing [data-cmsend]:not(.armed):enabled', title: '‘결재요청’을 누르세요', do: 'click', done: never,
        say: '처음에는 글만 바뀝니다. 같은 단추를 한 번 더 눌러야 올라갑니다.',
      },
    ],
    qa: [
      { q: '출근이나 퇴근 기록이 잘못됐어요', a: '근태 탭에서 ‘유연’을 누르면 신청서 아래에 출퇴근 위반 목록이 나옵니다. 그 날의 ‘변경’을 눌러 시각과 사유를 적고 결재를 올리세요.' },
      { q: '출퇴근 기록을 고치면 바로 바뀌나요?', a: '아니요, 결재가 나야 HR 기록이 바뀝니다. 그동안 그 날은 ‘변경 신청함’으로 보이고, 바뀌면 위반 목록에서 빠집니다.' },
    ],
  },

  {
    id: 'attend.commute', mode: 'attend', title: '출퇴근 위반',
    about: '출근 시간에 늦었거나 일찍 퇴근한 날만 모아 보여 줍니다. 기록이 잘못된 날은 여기서 고쳐 올립니다.',
    when: (d) => d.shown('#atCommute') && d.last('#atCommute'),
    enter: [toCommute],
    can: [
      { label: '더 오래된 기록 보기', at: '#atCommute [data-commute="3m"]', say: '오른쪽 숫자가 기간입니다. ‘3M’은 석 달, ‘12M’은 한 해 전부터입니다.' },
    ],
    steps: [
      cmReading,
      cmRetry,
      {
        id: 'fix', at: '#atCommuteList [data-cmfix]', title: '고칠 날의 ‘변경’을 누르세요', do: 'click', done: never,
        say: '붉은 시각이 계획과 어긋난 쪽입니다. 누르면 시각과 사유를 적는 칸이 나옵니다.',
      },
      {
        id: 'sent', at: '#atCommuteList .at-cm-sent', title: '올린 변경신청의 결재를 기다리세요', do: 'look',
        say: '‘변경 신청함’은 이미 올린 날입니다. 결재가 나서 기록이 바뀌면 목록에서 빠집니다.', when: (d) => !d.shown('#atCommuteList [data-cmfix]'),
      },
      {
        // 기간 단추를 눌러 들어오는 장면이다 — done: never 가 없으면 바로 그 누름에 지나친 것으로 되어 보이지 않는다.
        id: 'none', at: cmOlder.at, title: '이 기간에는 고칠 날이 없습니다', do: 'look', when: (d) => d.says('#atCommuteEmpty', /위반한 날이 없습니다/), done: never,
        say: '더 오래된 기록은 ‘3M’이나 ‘6M’을 누르면 나옵니다.',
      },
    ],
    qa: [
      { q: '외근이나 출장 간 날도 위반으로 나오나요?', a: '아니요, 근태를 올려 비운 시간과 점심시간은 빼고 봅니다. 기록이 없는 출근·퇴근도 위반으로 치지 않습니다.' },
      { q: '어제 지각했는데 목록에 없어요', a: '출퇴근 기록은 이삼일 늦게 올라옵니다. 며칠 뒤 다시 보거나, HR에서 직접 확인하세요.' },
    ],
  },

  /* ---------------------------------------------------------- 조회 기간 */
  {
    id: 'attend.range', mode: 'attend', title: '조회 기간 정하기',
    about: '시작일과 종료일을 정해 그 사이의 신청을 봅니다.',
    when: (d) => d.shown('#atRangeBox') && d.last('#atRangeBox, #atRangeBtn')
      && !(d.on('#atRangeBtn') && d.last('#atRangeGo') && !d.says('#atStatus', /시작일이 종료일보다 늦습니다/)),
    enter: [
      { id: 'open', at: '#atRangeBtn', title: '달력 아이콘을 누르세요', say: '신청 내역 제목 줄에 있습니다. 날짜 칸 두 개가 나옵니다.', do: 'click', done: (d) => d.shown('#atRangeBox') },
    ],
    can: [
      { label: '지난 4주만 보기', at: '#atBack4', say: '‘4W’는 날짜를 적지 않고 한 번에 조회합니다.' },
      { label: '지난 8주만 보기', at: '#atBack8', say: '‘8W’는 날짜를 적지 않고 한 번에 조회합니다.' },
      { label: '날짜 칸 닫기', at: '#atRangeBtn', say: '달력 아이콘을 다시 누르면 칸이 닫힙니다.' },
    ],
    steps: [
      {
        id: 'bad', at: '#atRangeFrom', title: '시작일을 앞당기세요', do: 'select', done: never,
        say: '시작일이 종료일보다 늦어 조회할 수 없습니다.', when: (d) => d.filled('#atRangeFrom') && d.filled('#atRangeTo') && d.value('#atRangeFrom') > d.value('#atRangeTo'),
      },
      { id: 'from', at: '#atRangeFrom', title: '시작일을 고르세요', say: '보고 싶은 가장 이른 날입니다.', do: 'select', eg: '11월 1일', optional: true, done: (d) => d.last('#atRangeFrom, #atRangeTo') },
      { id: 'to', at: '#atRangeTo', title: '종료일을 고르세요', say: '앞으로 올려 둔 것까지 보려면 뒤의 날짜로 두세요.', do: 'select', eg: '12월 31일', optional: true, done: (d) => d.last('#atRangeTo') },
      { id: 'go', at: '#atRangeGo', title: '‘조회’를 누르세요', say: '그 기간의 신청이 상태와 관계없이 나옵니다. 종류를 골라 두었으면 그 종류만 보이니, 모두 보려면 ‘내역’을 누르세요.', do: 'click', done: never },
    ],
  },

  /* ---------------------------------------------------------- 펴 둔 줄 — 묻고 있는 것 */
  {
    id: 'attend.cancel', mode: 'attend', title: '취소신청 사유',
    about: '승인된 근태를 없애 달라고 결재를 올립니다. 승인 전의 것은 취소신청이 아니라 ‘회수’로 거둡니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-cancel'),
    key: rowKey,
    enter: [
      ...toRow('취소할', cancelRow, (d) => d.shown('#atList > li.open [data-act="cancel"]') || (!!cancelRow(d) && d.first('#atList > li.open > .at-head') === cancelRow(d))),
      {
        id: 'cancel', at: row('[data-act="cancel"]'), title: '‘취소신청’을 누르세요', do: 'click',
        say: '바로 올라가지 않고 사유를 적는 칸이 나옵니다.', done: (d) => d.shown('#atList > li.open .at-cancel'),
      },
    ],
    can: [
      { ...change, label: '취소 말고 날짜 바꾸기' },
      { label: '취소 그만두기', at: row('[data-act="cancel"]'), say: '‘취소신청’을 다시 누르면 사유 칸이 닫힙니다. 아직 아무것도 올라가지 않았습니다.' },
    ],
    steps: [
      { ...refused, say: '붉은 글에 적혀 있습니다. 사유 칸이 비워졌으니, 다시 올리려면 사유부터 적으세요.' },
      {
        id: 'reason', at: '#atCancelReason', title: '취소 사유를 적으세요', do: 'type', eg: '일정이 바뀜',
        say: '결재하는 분이 보는 글입니다. 비워 두면 올라가지 않습니다.', done: (d) => d.filled('#atCancelReason'),
      },
      {
        id: 'go', at: row('[data-act="cancel-go"]:not(.armed)'), title: '‘취소신청 올리기’를 누르세요', do: 'click', done: never,
        say: '처음에는 글만 바뀝니다. 4초 안에 한 번 더 눌러야 올라갑니다.',
      },
    ],
    qa: [
      { q: '승인된 출장이나 휴가를 취소하고 싶어요', a: '신청 내역에서 그 줄을 펴고 ‘취소신청’을 눌러 사유를 적어 올리세요. 결재가 나야 취소됩니다. 승인 전이면 ‘회수’로 바로 거둘 수 있습니다.' },
      { q: '출장을 취소하면 여비계산서는 어떻게 되나요?', a: '취소신청을 올릴 때 함께 지웁니다. 지우지 못해 남으면 그 줄에 ‘여비계산서 지우기’가 나옵니다.' },
    ],
  },

  {
    id: 'attend.tripBusy', mode: 'attend', title: '여비계산서를 다루는 중',
    about: '여비계산서를 읽거나 정산을 올리고 있습니다.',
    when: (d) => onRow(d) && working(d),
    key: rowKey,
    steps: [
      { id: 'wait', at: workNote, title: '끝날 때까지 기다리세요', say: '지금 하는 일이 여기에 적힙니다. 끝나면 다음 할 일을 이어서 알려 드립니다.', do: 'look', done: never },
    ],
  },

  {
    id: 'attend.tripAsk', mode: 'attend', title: '정산금액 정하기',
    about: '넣은 숙박 영수증의 금액을 얼마로 정산할지 묻고 있습니다. 정해야 사후정산에 올라갑니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-after-ask:not(.at-after-fix)'),
    key: rowKey,
    enter: toTrip(),
    can: [
      { label: '넘은 사유 고쳐 쓰기', at: row('.at-ask-reason'), do: 'type', say: '기본금액을 넘겨 정산하면 비고에 들어가는 글입니다. 금액을 고르기 전에 고치세요.' },
      { label: '올리지 않고 닫기', at: row('[data-act="ask-drop"]'), say: '‘올리지 않기’를 누르면 물음만 없어집니다. 읽은 증빙은 보관해 둡니다.' },
    ],
    steps: [
      refused,
      failed,
      {
        id: 'amount', at: row('.at-after-ask li:has([data-act="ask-amount"])'), among: '[data-act="ask-amount"]', title: '실제로 낸 금액을 고르세요', do: 'choose', done: never,
        say: '문서마다 금액이 다릅니다. 할인을 받았으면 결제한 쪽을 누르세요. 어느 문서의 금액인지 아래에 적혀 있습니다.', care: askCare,
      },
      { ...retype, id: 'krwBad', at: (d) => notNumber(d, '#atList > li.open .at-ask-krw'), eg: '185,000', when: (d) => d.last('[data-act="ask-krw"]') },
      {
        id: 'krw', at: row('.at-ask-krw'), title: '원화로 결제된 금액을 적으세요', do: 'type', eg: '185,000',
        say: '외화로 적힌 영수증입니다. 카드 청구서에 나온 원화 금액을 적으세요.', done: (d) => d.filled('#atList > li.open .at-ask-krw'),
      },
      {
        id: 'krwGo', at: row('[data-act="ask-krw"]'), title: '‘이 금액으로’를 누르세요', do: 'click', done: never,
        say: '적은 금액이 실제로 낸 금액이 됩니다. 기본금액을 넘으면 얼마로 정산할지 한 번 더 묻습니다.', care: askCare,
      },
      {
        id: 'pick', at: overAt, among: '[data-act]', title: '정산할 금액을 고르세요', do: 'choose', when: (d) => !beyond(d), done: never,
        say: '기본금액으로 하면 넘은 돈은 정산하지 않습니다. 실제 금액으로 하면 아래 사유가 함께 올라가고 부서장 승인이 필요합니다.', care: askCare,
      },
      {
        id: 'pickOver', at: overAt, among: '[data-act]', title: '정산할 금액을 고르세요', do: 'choose', when: beyond, done: never,
        say: '실제 금액은 부서장이 승인할 수 있는 상한액도 넘었습니다. 상한액으로 하면 아래 사유가 함께 올라가고, 기본금액으로 하면 넘은 돈은 정산하지 않습니다.', care: askCare,
      },
    ],
    qa: [
      { q: '숙박비가 기본금액을 넘으면 어떻게 하나요?', a: '영수증을 넣으면 기본금액과 실제 금액 가운데 고르라고 묻습니다. 기본금액의 1.5배까지는 사유를 적고 부서장 승인을 받아 실제 금액으로 정산합니다.' },
      { q: '외화로 결제한 숙박비는 얼마로 적나요?', a: '카드 청구서에 나온 원화 금액을 적으세요. 정산은 원화로만 합니다.' },
    ],
  },

  {
    id: 'attend.tripFix', mode: 'attend', title: '못 읽은 값 적기',
    about: '넣은 영수증이나 증빙에서 읽지 못한 값이 있습니다. 적어 주면 그 값으로 사후정산에 올립니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-after-fix'),
    key: rowKey,
    enter: toTrip(),
    can: [
      { label: '적지 않고 닫기', at: row('.at-after-fix .at-note-drop'), say: '× 를 누르면 이 칸만 닫힙니다. 넣은 증빙은 보관해 둡니다.' },
    ],
    steps: [
      refused,
      { ...failed, when: (d) => !d.says('#atList > li.open .at-after > .at-after-note.error:not(.at-after-warn)', /아래에 그 값을 적어/) },
      { ...retype, id: 'bad', at: (d) => notNumber(d, '#atList > li.open .at-fix-input[inputmode="numeric"]'), when: (d) => d.last('[data-act="fix-go"]') },
      {
        id: 'value', at: fixAt, title: '증빙을 보고 빈 칸을 적으세요', do: 'type',
        say: '칸마다 무엇을 적을지 이름이 붙어 있습니다. 금액은 숫자만 적으면 됩니다.',
        done: (d) => d.nodes('#atList > li.open .at-fix-input').every((n) => n.value.trim()),
      },
      {
        id: 'go', at: row('[data-act="fix-go"]'), title: '‘이 값으로 올리기’를 누르세요', do: 'click', done: never,
        say: '증빙을 다시 읽지 않고 적은 값으로 올립니다.', care: '누르면 사후정산에 바로 올라갑니다.',
      },
    ],
    qa: [
      { q: '영수증을 잘못 읽었어요', a: '못 읽은 값은 적는 칸이 나옵니다. 잘못 올라간 숙박 줄은 끝의 × 를 두 번 눌러 지우고, 증빙을 다시 넣거나 e-Class에서 고치세요.' },
    ],
  },

  {
    id: 'attend.tripRedo', mode: 'attend', title: '사전정산 고치기',
    about: '여비계산서에 저장된 사전정산의 교통편과 식수를 고쳐 다시 저장합니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-pre-redo'),
    key: rowKey,
    enter: [
      ...toTrip({ title: '고칠 출장을 누르세요', ...tagged(/^(?!정산전)./) }),
      {
        id: 'redo', at: row('.at-send-redo [data-act="pre-redo"]'), title: '‘사전정산 다시하기’를 누르세요', do: 'click',
        say: '교통편과 식수를 고치는 칸이 나옵니다. 저장하기 전에는 그대로입니다.', done: (d) => d.shown('#atList > li.open .at-pre-redo'),
      },
    ],
    can: [
      { label: '고치지 않고 그만두기', at: row('.at-pre-redo .at-reopen'), say: '‘그만두기’를 누르면 고르던 것만 버립니다. 저장된 사전정산은 그대로입니다.' },
      { label: '달라진 값 보기', at: row('.at-pre-redo [data-act="leg-diff"]'), say: '저장된 값과 다르다는 표시입니다. 누르면 무엇이 다른지 나오고, 그 값으로 바꿀 수 있습니다.' },
      { label: '안 타는 편 빼기', at: row('.at-pre-redo .at-legs'), do: 'choose', say: '그 편에서 버스를 고르면 사전정산에서 그 줄이 빠집니다.' },
      { label: 'e-Class에서 직접 고치기', at: row('[data-act="pre-open"]'), say: '창 모양 아이콘을 누르면 사전정산 화면이 새 탭에 열립니다.' },
    ],
    steps: [
      refused,
      failed,
      // 비행기·버스를 고른 편은 사전정산에 줄을 넣지 않는다 — ‘안 탐’과 저장되는 것이 같다.
      {
        ...offLeg, at: (d) => offLegRow(d)?.querySelector('[data-t="bus"]') || null, title: '‘안 탐’으로 둔 편은 버스를 고르세요',
        say: '‘안 탐’으로 두면 저장되지 않습니다. 버스를 고르면 그 편이 사전정산에서 빠져 결과는 같습니다.',
      },
      comeBack,
      {
        id: 'leg', at: row('.at-pre-redo .at-legs'), among: '[data-act="pre-leg"]', title: '타고 갈 교통편을 고르세요', do: 'choose', optional: true,
        say: '편마다 따로 고릅니다. 기차는 다시 누르면 특실입니다. 비행기나 버스를 고르면 그 편은 여기서 빠지고, 다녀온 뒤에 정산합니다.',
      },
      {
        id: 'lost', at: row('.at-pre-redo .at-leg:has(.at-leg-what.error)'), among: '[data-act="pre-leg"]', title: '이 편은 버스나 비행기를 고르세요', do: 'choose', done: never,
        say: '탈 역이나 운임을 찾지 못해 이대로는 저장할 수 없습니다. 기차로 적으려면 건너뛰세요. e-Class에서 고치는 곳을 알려 드립니다.',
      },
      {
        id: 'lostOpen', at: row('.at-pre-redo [data-act="pre-open"]'), title: '기차로 적으려면 e-Class에서 고치세요', do: 'click', optional: true, when: (d) => d.shown('#atList > li.open .at-pre-redo .at-leg-what.error'),
        say: '이 창 모양 아이콘을 누르면 사전정산 화면이 새 탭에 열립니다. 그 편을 적고 저장한 뒤 돌아오세요.',
      },
      {
        id: 'when', at: editAt, title: '날짜와 시각을 맞추세요', do: 'look', optional: true, done: (d) => d.last('.at-leg-edit'),
        say: '실제 일정과 다르면 여기서 고칩니다. 식수는 따라 바뀌지 않으니 따로 맞추세요.',
      },
      {
        id: 'meal', at: row('.at-pre-redo .at-stay:has([data-act="pre-meal"])'), title: '식수가 맞는지 보세요', do: 'look', optional: true,
        say: '회의에서 밥을 준 날은 − 를 눌러 줄이세요. 금액은 저절로 다시 셉니다.',
      },
      {
        id: 'save', at: row('[data-act="pre-save"]:enabled:not(.armed)'), title: '‘사전정산 다시 저장’을 누르세요', do: 'click', done: never,
        say: '처음에는 글만 바뀝니다. 4초 안에 한 번 더 눌러야 저장됩니다.',
      },
    ],
    qa: [
      { q: '사전정산을 완료한 뒤에도 고칠 수 있나요?', a: '네, ‘사전정산 다시하기’나 ‘수정하기’를 누르면 다시 고치는 칸이 나옵니다. 저장하면 e-Class의 사전정산이 바뀝니다.' },
    ],
  },

  /* ---------------------------------------------------------- 펴 둔 줄 — 상태가 앞서는 것 */
  {
    id: 'attend.itemTemp', mode: 'attend', title: '임시저장한 신청',
    about: '담아 두기만 한 신청입니다. 상신해야 결재로 올라갑니다.',
    when: (d) => onRow(d) && isTemp(d),
    key: rowKey,
    enter: toRow('임시저장한', (d) => d.first('#atList > li[class~="st-1"] > .at-head'), isTemp),
    can: [
      { label: '내용 고치기', at: row('[data-act="edit"]'), say: '‘수정’을 누르면 위 신청서에 그대로 들어옵니다. 고친 뒤 결재요청하세요.' },
      { label: '지우기', at: row('[data-act="delete"]'), say: '‘삭제’를 4초 안에 두 번 누르면 HR에서 없어집니다.' },
      web,
    ],
    steps: [
      refused,
      {
        id: 'twin', at: twinAt, title: '이미 올린 출장인지 보세요', do: 'look', when: isTemp,
        say: '같은 기간에 올려 둔 출장이 따로 있습니다. 겹치면 이 임시저장은 상신하지 말고 ‘삭제’하세요.',
      },
      {
        id: 'check', at: row('.at-reason'), title: '적어 둔 내용이 맞는지 보세요', do: 'look', when: isTemp,
        say: '아직 결재로 올라가지 않은 신청입니다. 고칠 것이 있으면 아래 ‘수정’을 누르세요.',
      },
      {
        id: 'sheet', at: row('[data-act="edit"]'), title: '출장은 ‘수정’으로 불러와 올리세요', do: 'click', optional: true, when: noSheet,
        say: '바로 상신하면 여비계산서가 만들어지지 않습니다. 위 신청서에서 계산서 아이콘을 켜고 ‘결재요청’을 누르면 함께 만들어집니다.',
      },
      {
        id: 'request', at: row('[data-act="request"]'), title: '맞으면 ‘상신’을 누르세요', do: 'click', done: never,
        say: '적어 둔 그대로 결재를 올립니다.', care: '한 번 누르면 다시 묻지 않고 바로 결재로 올라갑니다.',
      },
    ],
    qa: [
      { q: '임시저장한 신청은 어떻게 올리나요?', a: '신청 내역에서 그 줄을 펴고 ‘상신’을 누르세요. 고칠 것이 있거나 출장이면 ‘수정’을 눌러 신청서로 불러온 뒤 결재요청합니다. 출장을 바로 상신하면 여비계산서가 만들어지지 않습니다.' },
    ],
  },

  {
    id: 'attend.itemClosed', mode: 'attend', title: '끝난 신청',
    about: '반려되거나 회수한 신청, 취소했거나 취소 결재를 기다리는 신청입니다.',
    when: (d) => onRow(d) && isClosed(d),
    key: rowKey,
    enter: toRow('반려되거나 회수한', (d) => d.first('#atList > li[class~="st-4"] > .at-head, #atList > li[class~="st-6"] > .at-head, #atList > li.cancelling > .at-head, #atList > li.cancelled > .at-head'), isClosed),
    can: [web],
    steps: [
      refused,
      {
        ...refused, id: 'undropped', when: (d) => d.last('[data-act="trip-drop"]') && d.says('#atStatus.error', /지우지 못했습니다/),
        say: '붉은 글에 적혀 있습니다. 다시 눌러도 안 되면 e-Class의 여비계산서 화면에서 직접 지우세요.',
      },
      {
        id: 'reject', at: row('.at-reject'), title: '반려 의견을 읽어 보세요', do: 'look',
        say: '결재하는 분이 돌려보낸 까닭입니다. 고쳐서 새로 신청하세요.',
      },
      {
        id: 'pending', at: [row('.at-cancelnote'), row('.at-st')], title: '취소 결재를 기다리세요', do: 'look', when: (d) => d.shown('#atList > li.open.cancelling'),
        say: '취소신청은 올라가 있습니다. 결재가 나면 이 줄이 ‘취소’로 바뀝니다.',
      },
      {
        id: 'drop', at: row('[data-act="trip-drop"]:not(.armed)'), title: '남은 여비계산서를 지우세요', do: 'click', done: never,
        say: '취소신청을 올린 출장인데 계산서가 남아 있습니다. ‘여비계산서 지우기’를 4초 안에 두 번 누르세요.',
      },
      {
        id: 'twin', at: twinAt, title: '정산은 같은 기간의 이 줄에서 하세요', do: 'click', optional: true, when: isClosed,
        say: '같은 날짜로 올려 둔 출장이 따로 있습니다. 여비계산서와 증빙은 그 줄을 펴야 나옵니다.',
      },
      {
        id: 'delete', at: row('[data-act="delete"]:not(.armed)'), title: '필요 없으면 ‘삭제’를 누르세요', do: 'click', optional: true, when: isClosed,
        say: '회수한 신청은 다시 올릴 수 없습니다. 4초 안에 두 번 누르면 목록에서 없어집니다.',
      },
      {
        id: 'new', at: '#atKinds .at-kind-row', title: '다시 신청하려면 종류를 고르세요', do: 'choose', optional: true, when: (d) => isClosed(d) && !d.shown('#atList > li.open.cancelling'),
        say: '반려·회수·취소한 것은 되살릴 수 없습니다. 위에서 종류를 골라 새로 적으세요.',
      },
    ],
    qa: [
      { q: '반려된 신청은 어떻게 다시 올리나요?', a: '줄을 펴서 반려 의견을 읽고, 맨 위에서 같은 종류를 골라 새로 신청하세요. 반려된 문서는 고쳐서 다시 올릴 수 없습니다.' },
    ],
  },

  /* ---------------------------------------------------------- 펴 둔 줄 — 출장 정산과 송부 */
  {
    id: 'attend.send', mode: 'attend', title: '여비 증빙 보내기',
    about: '여비계산서와 증빙을 PDF 하나로 묶어 행정 담당에게 보냅니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-send-go')
      && (d.last('.at-send-sets, .at-send-pair, .at-send-projs, .at-send-way, .at-send-btns')
        || (sendFail(d) && !d.last('.at-after, .at-send-redo'))
        // 보낸 뒤에는 서지 않는다 — 확인 창에서 막 보냈으면(마지막으로 만진 곳이 창이다) 보낸 기록을 보인다(attend.tripDone).
        || (!d.shown('#atList > li.open .at-send-done') && (d.last('.at-pop') || (d.last('.at-send') && !d.last('.at-send-redo, .at-send-add')) || !d.shown('#atList > li.open .at-after-drop')))),
    key: rowKey,
    enter: [
      ...toTrip(),
      needPre,
    ],
    can: [
      { label: '다른 곳으로 보내기', at: row('.at-send-fold'), say: '목록 아이콘을 누르면 과제·계정과 받는 사람을 직접 고르는 칸이 나옵니다.' },
      { label: '보내는 길 바꾸기', at: row('.at-send-way'), do: 'choose', say: 'Teams 채팅과 e-Class 쪽지 가운데 켜진 쪽으로 나갑니다.' },
      { label: '증빙 더 넣기', at: row('.at-send-add'), do: 'drop', say: '파일을 끌어다 놓거나 눌러서 고릅니다. 보낼 때 함께 묶입니다.', care: addCare },
      redoPost,
      redoPre,
      { label: '전에 보낸 곳 지우기', at: row('.at-send-set-del'), say: '줄 끝의 × 를 누르면 이 목록에서만 빠집니다.' },
    ],
    steps: [
      refused,
      {
        id: 'unsent', at: row('.at-send > .at-send-note.error:not(.at-send-held)'), title: '보내지 못한 까닭을 읽어 보세요', do: 'look', when: (d) => sendFail(d) && !offBlocked(d),
        say: '까닭에 맞게 고친 뒤 다시 보내세요. 증빙은 그대로 있습니다.',
      },
      failed,
      noAi,
      unfit,
      offLeg,
      {
        id: 'teams', at: teamsNote, title: '쪽지로 나가는 것을 확인하세요', do: 'look', optional: true,
        say: '지금 Teams에 닿지 못해 e-Class 쪽지로 보냅니다. Teams 연결을 켠 뒤 다시 고르면 Teams로 갑니다.',
      },
      {
        id: 'set', at: row('.at-send-sets'), among: '.at-send-set', title: '보낼 곳을 고르세요', do: 'choose', optional: true, done: (d) => d.on('#atList > li.open .at-send-set') || d.filled('#atList > li.open [data-send="account"]'),
        say: '전에 보낸 과제·계정과 받는 사람입니다. 누르면 보내는 길까지 한 번에 정해집니다.',
      },
      {
        id: 'proj', at: row('.at-send-projs'), among: '[data-act="send-proj"]', title: '등록된 과제면 여기서 고르세요', do: 'choose', optional: true, done: (d) => d.filled('#atList > li.open [data-send="account"]'),
        say: '누르면 그 과제의 행정 담당이 받는 사람으로 들어갑니다. 없는 과제면 위 칸에 직접 적으세요.',
      },
      {
        id: 'account', at: row('[data-send="account"]'), title: '과제나 계정을 적으세요', do: 'type', eg: '가나과제',
        say: '어느 돈으로 쓸 여비인지 알리는 이름입니다. 보내는 글의 제목에 들어갑니다.', done: (d) => d.filled('#atList > li.open [data-send="account"]'),
      },
      {
        id: 'person', at: row('[data-send="person"]'), title: '받는 사람을 찾으세요', do: 'type', eg: '홍길동',
        say: '여비를 처리하는 행정 담당의 이름을 적으면 아래에 찾은 사람이 나옵니다.', done: (d) => d.shown('#atList > li.open .at-send-hits [data-act="send-person"], #atList > li.open .at-send-picked'),
      },
      {
        id: 'hit', at: row('.at-send-hits'), among: '[data-act="send-person"]', title: '맞는 사람을 누르세요', do: 'choose', when: (d) => d.shown('#atList > li.open .at-send-hits [data-act="send-person"]'), done: (d) => d.shown('#atList > li.open .at-send-picked'),
        say: '같은 이름이 있을 수 있으니 부서까지 보세요.',
      },
      {
        id: 'day', at: [row('.at-send-add'), row('.at-after-drop')], title: '출장지에서 쓴 영수증을 넣으세요', do: 'drop', when: (d) => d.says('#atList > li.open .at-send-how', /당일증빙/), done: never,
        say: '당일 출장은 결제한 영수증이나 기차·버스표가 있어야 보낼 수 있습니다.',
      },
      // 여기부터는 보내기 직전에 볼 것 — 보낼 곳보다 앞에 두면, 보낼 곳을 고른 사람에게는 지나친 것으로 되어 보이지 않는다.
      {
        ...warn, at: [row('.at-send-files li.warn'), row('.at-kept li.warn')],
        say: '이대로 보내면 이 증빙은 함께 가지 않습니다. 이 출장의 것이 맞으면 ‘확정’을, 아니면 × 를 누르세요.',
      },
      keptGo,
      ...fares,
      {
        // 사후정산을 이미 마쳤으면(넣는 곳이 없다) 보내기는 아무것도 확정하지 않는다 — 돌아온 날에도 그럴 수 있다.
        id: 'early', at: row('.at-send-btns'), title: '다녀온 뒤에 보내세요', do: 'look', when: (d) => dropAt(d) && early(d) && !dayTrip(d),
        say: '지금 보내면 증빙 없이 사후정산까지 확정됩니다. 숙박 영수증과 항공권을 먼저 넣으세요.',
      },
      {
        id: 'bring', at: row('.at-after-drop'), title: '넣을 증빙이 있으면 먼저 넣으세요', do: 'drop', optional: true, when: (d) => !early(d) && !dayTrip(d), done: kept,
        say: '숙박 영수증이나 항공권을 넣지 않고 보내면 여비계산서만 가고, 사후정산은 그대로 확정됩니다.', care: upCare,
      },
      {
        // 사후정산을 마친 뒤에는(e-Class에서 직접 했을 때도) 넣는 곳이 이 칸으로 옮겨 온다.
        id: 'bringDone', at: row('.at-send-add'), title: '함께 보낼 증빙을 넣으세요', do: 'drop', optional: true, when: (d) => !dayTrip(d) && !d.shown('#atList > li.open .at-after-drop'),
        say: '영수증이나 항공권을 넣지 않으면 여비계산서만 갑니다. 끌어다 놓거나 눌러서 고르세요.', care: addCare, done: (d) => d.shown('#atList > li.open .at-send-files li'),
      },
      ...pressSend('go', '', '바로 나가지 않고 보낼 내용을 먼저 보여 줍니다.'),
    ],
    qa: [
      { q: 'Teams로 보내지지 않아요', a: '이 PC에서 Teams에 닿지 못하면 e-Class 쪽지로 보냅니다. ‘보내는 길’에서 Teams를 누르면 다시 확인합니다.' },
      { q: '보낸 출장이 목록에서 없어졌어요', a: '사후정산을 완료했거나 증빙을 보낸 출장은 처음 화면에서 빠집니다. 신청 내역 제목 옆의 ‘4W’나 ‘8W’를 누르면 다시 보입니다.' },
    ],
  },

  {
    id: 'attend.tripDone', mode: 'attend', title: '정산이 끝난 출장',
    about: '정산을 마치고 증빙까지 보낸 출장입니다. 더 할 일은 없고, 고치거나 다시 보낼 수 있습니다.',
    when: (d) => onRow(d) && isSent(d),
    key: rowKey,
    enter: toTrip({ title: '정산을 마친 출장을 누르세요', say: '줄이 펴지면서 정산 내역이 나옵니다. 보낸 기록은 그 아래에 있습니다.', lack: '정산을 마친 출장이', ...tagged(/정산완료/) }),
    can: [
      { label: '다시 보내기', at: row('.at-send-go'), say: '‘다시 보내기’를 누르면 보낼 내용을 먼저 보여 줍니다. 거기서 한 번 더 눌러야 나갑니다.' },
      { label: '빠뜨린 증빙 더 넣기', at: row('.at-send-add'), do: 'drop', say: '파일을 넣은 뒤 다시 보내세요.', care: addCare },
      redoPost,
      redoPre,
      { label: '보낸 기록 지우기', at: row('[data-act="send-done-del"]'), say: '× 를 누르면 이 패널의 기록만 지워집니다. 보낸 것은 그대로입니다.' },
      sheet,
    ],
    steps: [
      refused,
      failed,
      unfit,
      {
        ...warn, at: row('.at-send-files li.warn'), when: isSent,
        say: '이 증빙은 함께 가지 않았습니다. 보내야 하면 ‘확정’을 누르고 다시 보내세요. 이 출장의 것이 아니면 × 로 빼세요.',
      },
      {
        // 증빙을 더 넣었다는 알림은 다시 보낸 뒤에도 남는다 — 그래서 막 보낸 때(확인 창)를 빼고, 말도 "있으면" 으로 한다.
        id: 'resend', at: row('.at-send-go:enabled'), title: '더 넣은 증빙이 있으면 다시 보내세요', do: 'click', optional: true, done: never,
        when: (d) => isSent(d) && ((d.says('#atList > li.open .at-after', /장을 보관했습니다/) && !d.last('.at-pop')) || d.last('[data-act="kept-ok"]')),
        say: '보낸 뒤에 넣거나 확정한 증빙은 ‘다시 보내기’를 눌러야 갑니다. 누르면 보낼 내용을 먼저 보여 줍니다.',
      },
      {
        id: 'sent', at: row('.at-send-done'), title: '보낸 기록을 확인하세요', do: 'look',
        say: '언제 누구에게 어느 과제로 보냈는지 적혀 있습니다.',
      },
      {
        id: 'close', at: '#atList > li.open.past > .at-head', title: '다 봤으면 줄을 접으세요', do: 'click', optional: true, when: isSent,
        say: '접으면 다음에 열 때는 목록에서 빠져 있습니다. ‘4W’나 ‘8W’를 누르면 다시 나옵니다.',
      },
    ],
  },

  {
    id: 'attend.tripPre', mode: 'attend', title: '사전정산',
    about: '출장 여비를 확정하는 단계입니다. 확정해야 다녀온 뒤 사후정산을 올리고 증빙을 보낼 수 있습니다.',
    when: (d) => onRow(d) && isPre(d),
    key: rowKey,
    enter: toTrip({ title: '사전정산을 확정할 출장을 누르세요', lack: '사전정산을 확정할 출장이', older: false, ...tagged(/사전정산 중/) }),
    can: [redoPre, change, cancel, sheet, reread],
    steps: [
      refused,
      failed,
      { ...noAi, when: (d) => isPre(d) && noAi.when(d), say: '영수증은 Claude가 읽습니다. 머리의 톱니에서 ‘LLM’을 열어 이은 뒤 다시 넣으세요. 이을 수 없으면 ‘사전정산 완료’부터 누르세요.' },
      unfit,
      {
        id: 'check', at: [row('.at-after .at-legs'), row('.at-after .at-stay')], title: '교통편과 식비를 확인하세요', do: 'look', when: isPre,
        say: '여비계산서에 저장된 내용입니다. 틀리면 아래 ‘사전정산 다시하기’로 고치세요.',
      },
      { ...warn, when: isPre },
      { ...keptGo, when: isPre, title: '보관한 증빙을 올리세요', say: '사전정산을 확정하고 이어서 사후정산에 올립니다. 4초 안에 두 번 눌러야 됩니다.' },
      {
        id: 'drop', at: row('.at-after-drop'), title: '다녀왔으면 증빙부터 넣으세요', do: 'drop', when: (d) => isPre(d) && d.shown('#atList > li.open.past') && !kept(d), done: never,
        say: '숙박 영수증과 항공권, 당일이면 출장지에서 쓴 영수증입니다. 사전정산 확정과 사후정산이 한 번에 됩니다.',
        care: '넣으면 e-Class에서 사전정산이 바로 확정됩니다.',
      },
      {
        id: 'done', at: row('[data-act="pre-done"]:not(.armed)'), title: '맞으면 ‘사전정산 완료’를 누르세요', do: 'click', done: never,
        say: '처음에는 글만 바뀝니다. 4초 안에 한 번 더 눌러야 확정됩니다.',
      },
    ],
    qa: [
      { q: '사전정산은 언제 완료하나요?', a: '교통편과 식비가 맞으면 언제든 눌러도 됩니다. 누르지 않았어도 다녀온 뒤 증빙을 넣으면 먼저 확정하고 이어서 올립니다.' },
    ],
  },

  {
    id: 'attend.tripPost', mode: 'attend', title: '출장 사후정산',
    about: '다녀온 출장의 영수증과 항공권을 넣어 여비계산서의 사후정산을 채우고, 행정 담당에게 보냅니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-after[data-seq] .at-after-drop'),
    key: rowKey,
    // 정산을 마친 줄이 펴져 있어도, 덜 끝난 출장이 따로 있으면 그 줄로 간다.
    enter: [...toTrip({ opened: (d) => tripOpen(d) && !(/정산완료/.test(openChip(d)) && tripBy(d, DUE)) }), needPre],
    can: [
      { label: '증빙 더 넣기', at: row('.at-after-drop'), do: 'drop', say: '파일을 끌어다 놓거나, 눌러서 고르거나, 화면을 캡처해 Ctrl+V로 붙여 넣습니다.', care: upCare },
      { label: '웹 화면 찍어 넣기', at: row('.at-cap [data-pick="tab"]'), say: '크롬에 띄워 둔 영수증이나 예약 화면을 찍어 증빙으로 넣습니다.', care: upCare },
      { label: '다시 쓰기 그만두기', at: row('.at-reopen[data-act="after-reopen"]'), say: '‘그만두기’를 누르면 정산 내역으로 돌아갑니다. 이미 올린 것은 그대로입니다.' },
      redoPre,
      change,
      cancel,
    ],
    steps: [
      refused,
      failed,
      noAi,
      unfit,
      offLeg,
      {
        id: 'lodges', at: row('.at-lodges:has(.at-lodge-note.error) [data-act="lodge-refresh"]'), title: '숙박비 내역을 다시 읽으세요', do: 'click', done: never,
        say: '안 된 까닭이 아래에 붉게 적혀 있습니다. 이 둥근 화살표를 누르면 사후정산에 올라간 숙박 줄을 다시 읽습니다.',
      },
      comeBack,
      {
        id: 'early', at: row('.at-after-drop'), title: '다녀온 뒤 여기에 증빙을 넣으세요', do: 'look', when: early,
        say: '사전정산은 끝났고 지금은 더 할 일이 없습니다. 이미 다녀왔거나 받아 둔 증빙이 있으면 지금 넣어도 됩니다.', care: upCare,
      },
      {
        id: 'drop', at: row('.at-after-drop'), title: '숙박 영수증과 항공권을 넣으세요', do: 'drop', when: (d) => !early(d) && !dayTrip(d), done: kept,
        say: '끌어다 놓거나 눌러서 고릅니다. 업체와 금액을 읽어 사후정산을 채웁니다.', care: upCare,
      },
      {
        id: 'day', at: row('.at-after-drop'), title: '출장지에서 쓴 영수증을 넣으세요', do: 'drop', when: (d) => !early(d) && dayTrip(d), done: kept,
        say: '당일 출장이라 사후정산은 없고, 다녀온 것을 보일 영수증이나 기차·버스표만 있으면 됩니다. 비행기를 탔으면 항공권을 넣으세요.',
        care: '항공권은 넣으면 읽는 대로 e-Class의 사후정산에 올라갑니다.',
      },
      warn,
      keptGo,
      {
        id: 'leg', at: row('.at-legs:has([data-act="leg"]:enabled)'), among: '[data-act="leg"]:enabled', title: '빠진 교통편이 있으면 고르세요', do: 'choose', optional: true, when: (d) => !early(d),
        say: '사전정산에 없는 편만 여기 나옵니다. 비행기는 고르지 말고 항공권을 넣으세요. 한 편만 넣으면 나머지 편은 KTX로 들어갑니다.',
        done: (d) => d.nodes('#atList > li.open .at-legs .at-leg').every((n) => n.querySelector('[aria-pressed="true"]') || /안 탐/.test(n.textContent)),
      },
      ...fares,
      {
        id: 'auto', at: row('.at-legs:has([data-t="plane"])'), title: 'KTX로 들어간 편이 맞는지 보세요', do: 'look', optional: true, when: autoTrain,
        say: '항공권을 한 편만 넣으면 나머지 편은 KTX 요금으로 들어갑니다. 그 편도 비행기를 탔으면 항공권을 더 넣으세요.',
      },
      {
        // 지우기만 하면 ‘보내기’의 저장이 넣어 둔 항공권으로 KTX 줄을 다시 짓는다 — 확정까지 해 두면 저장을 거치지 않는다.
        id: 'autoOff', at: row('[data-act="after"]'), title: 'KTX도 안 탔으면 e-Class에서 지우세요', do: 'click', optional: true, when: autoTrain,
        say: '이 아이콘으로 e-Class를 열어 그 줄을 지우고 저장한 다음, 사후정산까지 확정하세요. 지우기만 하면 보낼 때 다시 들어갑니다.',
      },
      {
        id: 'legsGo', at: row('[data-act="legs-go"]:not(.armed)'), title: '바꾼 교통편을 올리세요', do: 'click', optional: true, done: never,
        say: '‘바꾼 교통편을 사후정산에 올리기’를 4초 안에 두 번 누르세요. 그대로 두어도 ‘보내기’ 때 함께 올라갑니다.',
      },
      { ...where, when: (d) => dropAt(d) && !early(d) && where.when(d) },
      ...pressSend('send', '다 넣었으면 ', '바로 나가지 않고 보낼 내용을 먼저 보여 줍니다. 빠뜨린 증빙이 있으면 먼저 넣으세요.', (d) => dropAt(d) && !early(d)),
    ],
    qa: [
      { q: '출장을 다녀왔는데 영수증은 어디에 넣나요?', a: '신청 내역에서 그 출장을 펴고 증빙 넣는 곳에 숙박 영수증과 항공권을 넣으세요. 읽어서 사후정산을 채우고, 끝으로 ‘보내기’를 누르면 행정 담당에게 갑니다.' },
      { q: '당일 출장은 무엇을 넣어야 하나요?', a: '출장지에서 결제한 영수증이나 기차·버스표 하나면 됩니다. 비행기를 탔으면 항공권을 넣으세요.' },
      { q: '기차표도 증빙으로 넣어야 하나요?', a: '묵고 온 출장은 숙박 영수증과 항공권이면 됩니다. 기차를 탄 당일 출장은 그 표가 다녀온 증명이 됩니다.' },
    ],
  },

  {
    id: 'attend.tripNone', mode: 'attend', title: '여비계산서가 없는 출장',
    about: '이 출장의 여비계산서를 찾지 못해 정산할 수 없습니다. e-Class에서 만들거나 다시 읽습니다.',
    when: (d) => onRow(d) && d.shown('#atList > li.open .at-tripline:not(.at-cancelnote)') && !d.shown('#atList > li.open .at-after[data-seq]'),
    key: rowKey,
    enter: toTrip({ title: '‘정산전’이라고 적힌 출장을 누르세요', say: '줄 오른쪽 끝의 딱지입니다. 여비계산서를 찾지 못한 출장에 붙습니다.', lack: '‘정산전’ 출장이', older: false, ...tagged(/^정산전$/) }),
    can: [change, cancel, web],
    steps: [
      refused,
      {
        id: 'reading', at: [row('.at-after'), row('.at-tripline')], title: '읽을 때까지 기다리세요', do: 'look', done: never,
        say: 'e-Class에서 이 출장의 여비계산서를 찾고 있습니다.', when: (d) => reading(d),
      },
      {
        id: 'retry', at: row('.at-trip-again'), title: '둥근 화살표를 눌러 다시 읽으세요', do: 'click', done: never,
        say: '여비계산서를 읽지 못했습니다. 까닭은 옆이나 아래에 적혀 있습니다. 로그인이 풀렸으면 e-Class 로그인부터 하세요.', when: (d) => d.says('#atList > li.open .at-tripline', /읽지 못했습니다/) || d.shown('#atList > li.open .at-after-note.error'),
      },
      {
        id: 'open', at: row('[data-act="trip"]'), title: '계산서 아이콘을 누르세요', do: 'click', when: noSheet,
        say: 'e-Class의 여비계산서 화면이 새 탭에 열립니다. 이 출장의 것이 없으면 거기서 만드세요.',
      },
      {
        id: 'again', at: row('.at-trip-again'), title: '만들었으면 다시 읽으세요', do: 'click', when: noSheet, done: never,
        say: '둥근 화살표 아이콘입니다. 계산서를 찾으면 이 자리에 정산 칸이 나옵니다.',
      },
    ],
    qa: [
      { q: '출장에 여비계산서가 없다고 나와요', a: '신청할 때 계산서 아이콘을 켜지 않았거나, 임시저장한 것을 ‘상신’으로 올렸거나, 작성하지 못한 출장입니다. 줄의 계산서 아이콘으로 e-Class를 열어 만든 뒤, 둥근 화살표로 다시 읽으세요.' },
    ],
  },

  /* ---------------------------------------------------------- 펴 둔 줄 — 그 밖의 신청 */
  {
    id: 'attend.itemWaiting', mode: 'attend', title: '결재 중인 신청',
    about: '결재로 올라가 있는 신청입니다. 승인 전이라 바로 거두거나 고칠 수 있습니다.',
    when: (d) => onRow(d) && isWaiting(d),
    key: rowKey,
    enter: toRow('결재 중인', (d) => plainRow(d, '#atList > li[class~="st-2"] > .at-head, #atList > li[class~="st-3"] > .at-head'), isWaiting),
    can: [
      { ...change, say: '‘근태 변경’을 두 번 누르면 회수하고 같은 내용이 위 신청서에 들어옵니다.' },
      { label: '올린 것 거두기', at: row('[data-act="recall"]'), say: '‘회수’를 4초 안에 두 번 누르면 결재요청이 거둬집니다.' },
      { label: '기념일 지원 붙이기', at: row('[data-act="wfa"]'), say: '‘기념일 지원’을 누르면 이 연차의 날짜로 신청 칸이 열립니다. 연차는 그대로입니다.' },
      web,
    ],
    steps: [
      refused,
      {
        id: 'wait', at: row('.at-st'), title: '결재가 날 때까지 기다리세요', do: 'look', when: (d) => isWaiting(d) && !tripOpen(d),
        say: '더 할 일은 없습니다. 승인되면 이 딱지가 ‘승인’으로 바뀝니다.',
      },
      {
        id: 'change', at: row('[data-act="change"]:not(.armed)'), title: '고치려면 ‘근태 변경’을 누르세요', do: 'click', optional: true, when: (d) => isWaiting(d) && !tripOpen(d), done: never,
        say: '회수한 뒤 같은 내용이 위 신청서에 들어옵니다. 4초 안에 두 번 눌러야 됩니다.',
      },
      {
        id: 'recall', at: row('[data-act="recall"]:not(.armed)'), title: '거두려면 ‘회수’를 누르세요', do: 'click', optional: true, when: (d) => isWaiting(d) && !tripOpen(d), done: never,
        say: '결재요청을 없던 일로 합니다. 4초 안에 두 번 눌러야 됩니다.',
      },
    ],
    qa: [
      { q: '결재가 났는지는 어디서 보나요?', a: '신청 내역의 왼쪽 딱지가 ‘신청’이면 결재 중, ‘승인’이면 끝난 것입니다. 방금 바뀌었으면 머리의 새로고침을 누르세요.' },
    ],
  },

  {
    id: 'attend.itemApproved', mode: 'attend', title: '승인된 신청',
    about: '결재가 끝난 신청입니다. 날짜를 바꾸거나 취소하려면 결재를 한 번 더 받습니다.',
    when: (d) => onRow(d) && isApproved(d),
    key: rowKey,
    enter: toRow('승인된', (d) => plainRow(d, '#atList > li[class~="st-5"]:not(.cancelling):not(.cancelled) > .at-head'), isApproved),
    can: [
      { ...change, say: '‘근태 변경’을 누르면 위 신청서에 들어옵니다. 고쳐서 올리면 근태수정신청으로 결재를 다시 받습니다.' },
      { label: '취소하기', at: row('[data-act="cancel"]'), say: '‘취소신청’을 누르면 사유를 적는 칸이 나옵니다.' },
      { label: '기념일 지원 붙이기', at: row('[data-act="wfa"]'), say: '‘기념일 지원’을 누르면 이 연차의 날짜로 신청 칸이 열립니다. 연차는 그대로입니다.' },
      web,
    ],
    steps: [
      refused,
      {
        id: 'check', at: row('.at-reason'), title: '승인된 내용을 확인하세요', do: 'look', when: (d) => isApproved(d) && !tripOpen(d),
        say: '그대로 쓰면 더 할 일이 없습니다.',
      },
      {
        id: 'locked', at: row('[data-act="web"]'), title: '바꾸려면 HR 화면을 여세요', do: 'click', optional: true,
        say: '이 신청은 여기서 고치거나 취소할 수 없습니다. 창 모양 아이콘을 누르면 HR 화면이 새 탭에 열립니다.',
        when: (d) => isApproved(d) && !tripOpen(d) && !d.shown('#atList > li.open [data-act="change"], #atList > li.open [data-act="cancel"]'),
      },
      {
        id: 'change', at: row('[data-act="change"]'), title: '바꾸려면 ‘근태 변경’을 누르세요', do: 'click', optional: true, when: (d) => isApproved(d) && !tripOpen(d),
        say: '이 내용이 위 신청서에 들어옵니다. 승인될 때까지는 지금 근태가 그대로입니다.',
      },
      {
        id: 'cancel', at: row('[data-act="cancel"]'), title: '없애려면 ‘취소신청’을 누르세요', do: 'click', optional: true, when: (d) => isApproved(d) && !tripOpen(d),
        say: '사유를 적는 칸이 나옵니다. 결재가 나야 취소됩니다.',
      },
    ],
    qa: [
      { q: '승인된 유연근무는 왜 취소 단추가 없나요?', a: '승인된 유연근무는 여기서 고치거나 취소하지 않습니다. 줄 끝의 창 모양 아이콘으로 HR 화면을 열어 하세요.' },
    ],
  },

  /* ---------------------------------------------------------- 신청 내역 */
  {
    id: 'attend.list', mode: 'attend', title: '신청 내역',
    about: '올린 근태를 결재 상태와 함께 봅니다. 줄을 누르면 고치기·취소·여비 정산을 할 수 있습니다.',
    // ‘내역’을 켜 두었거나 목록 쪽을 만졌을 때 — 맨 위 종류 줄의 다른 곳을 만졌으면 새로 신청하려는 것이다.
    when: (d) => !onForm(d) && (d.last('#atListWrap, #atBack4, #atBack8, #atRangeBtn, #atRangeBox') || d.on('#atBack4, #atBack8, #atRangeBtn')
      || (d.on('#atKinds [data-view="all"]') && (d.last('.at-view') || !d.last('#atKinds')))),
    enter: [
      { id: 'all', at: '#atKinds [data-view="all"]', title: '‘내역’을 누르세요', say: '종류 줄의 끝에 있습니다. 올린 신청이 모두 나옵니다.', do: 'click', done: (d) => d.on('#atKinds [data-view="all"]') },
    ],
    can: [
      { label: '지난 신청까지 보기', at: '#atBack8', say: '‘4W’는 지난 4주, ‘8W’는 지난 8주까지 보여 줍니다. 켜진 것을 다시 누르면 처음 보기로 돌아옵니다.' },
      { label: '기간을 정해 보기', go: 'attend.range' },
      { label: '출장비 정산하기', go: 'attend.tripPost' },
      { label: '새로 신청하기', at: '#atKinds .at-kind-row', do: 'choose', say: '근태 종류를 누르면 신청서가 나옵니다.' },
      { label: '출퇴근 기록 고치기', go: 'attend.commuteFix' },
      { label: 'HR 화면 열기', at: '#atOpenHr', say: '달력 옆의 아이콘입니다. HR이 새 탭에 열립니다.' },
    ],
    steps: [
      {
        id: 'reading', at: ['#atStatus', '#atListWrap'], title: '목록을 읽을 때까지 기다리세요', do: 'look', when: listing, done: never,
        say: 'HR에서 신청을 가져오고 있습니다. 기간이 길면 조금 더 걸립니다.',
      },
      retryList,
      {
        id: 'row', at: '#atList .at-head', title: '볼 신청의 줄을 누르세요', do: 'click', done: (d) => d.shown('#atList > li.open'),
        say: '왼쪽 딱지가 결재 상태입니다. 누르면 펴지고, 그 신청에 할 수 있는 단추가 나옵니다.',
      },
      {
        id: 'all', at: '#atKinds [data-view="all"]', title: '‘내역’을 누르세요', do: 'click', when: (d) => d.says('#atEmpty', /다른 종류는/), done: never,
        say: '이 종류로 올린 것이 없습니다. 누르면 다른 종류의 신청까지 모두 나옵니다.',
      },
      {
        id: 'more', at: '#atBack8', title: '‘8W’를 눌러 지난 것도 보세요', do: 'click', when: (d) => d.shown('#atEmpty') && !d.says('#atEmpty', /다른 종류는/) && !d.on('#atBack8, #atRangeBtn'), done: never,
        say: '처음에는 오늘 이후의 신청과 정산이 덜 끝난 출장만 보입니다.',
      },
      {
        id: 'range', at: '#atRangeBtn', title: '달력 아이콘으로 기간을 정하세요', do: 'click', when: (d) => d.shown('#atEmpty') && d.on('#atBack8, #atRangeBtn'), done: never,
        say: '이 기간에는 신청이 없습니다. 더 이른 날부터 조회해 보세요.',
      },
    ],
    qa: [
      { q: '지난달에 올린 신청이 안 보여요', a: '처음에는 오늘 이후의 신청과 정산이 덜 끝난 출장만 보입니다. 제목 옆의 ‘4W’나 ‘8W’를 누르거나 달력 아이콘으로 기간을 정하세요.' },
      { q: '줄의 왼쪽 딱지는 무슨 뜻인가요?', a: '‘신청’은 결재 중, ‘승인’은 결재가 끝난 것입니다. 출장 줄의 오른쪽에는 여비 정산이 어디까지 됐는지 따로 보입니다.' },
      { q: '올린 신청을 거두고 싶어요', a: '줄을 펴서 승인 전이면 ‘회수’를, 승인된 뒤면 ‘취소신청’을 누르세요. 취소신청은 사유를 적어 결재를 받아야 합니다.' },
    ],
  },
];
