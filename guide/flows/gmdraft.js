// 공문 탭에서 초안이 선 뒤의 안내 — 갈래(구매·교육·출장·수당·의뢰·외부)마다 채울 것. gongmun.js 가 바탕 장면 앞에 끼워 넣는다. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 차례: 한 번 더 묻는 삭제 → 접어 둔 초안 → 쓰지 못한 뒤 → 에이전트 칸 → 구독 줄 → 갈래마다 ‘읽은 내용’·‘작성 내용’ 탭 → ‘공문’ 탭(갈래가 같이 쓴다).
// 꼭 채울 칸은 두 탭에 나뉘어 있다. 보지 않는 탭의 값도 읽어(val) 빈 것이 있으면 그 탭 단추부터 가리킨다.

/* ------------------------------------------------------------ 화면 읽기 */

/** 갈래마다 꼭 채울 칸 — read 는 ‘읽은 내용’, draft 는 ‘작성 내용’ 탭에 있다. 비우면 본문에 [ ] 로 남는다. name 은 가는 길의 말(조사까지). */
const KINDS = {
  purchase: { name: '‘구매’를', read: ['gist', 'vendor', 'total'], draft: ['use', 'reason'] },
  edu: { name: '‘교육’을', read: ['course', 'provider', 'fee', 'from', 'place'], draft: ['purpose', 'reason'] },
  trip: { name: '‘출장’을', read: ['place', 'from', 'cost'], draft: ['purpose', 'reason'] },
  allowance: { name: '‘수당’을', read: ['who', 'from', 'total'], draft: ['purpose', 'reason'] },
  order: { name: '‘의뢰’를', read: ['gist', 'vendor', 'total'], draft: ['business', 'demandDate', 'place', 'feature'] },
  outside: {
    name: '‘외부’를', draft: ['rank', 'monthCount', 'yearTotal'],
    read: ['org', 'representative', 'contact', 'contactTel', 'subject', 'place', 'from', 'start', 'end', 'fee'],
  },
};
const kindAt = (kind) => `#gmKinds .gm-kind[data-kind="${kind}"]`;
const fieldAt = (key) => `#gmWorkspace [data-key="${key}"]`;

const isKind = (d, kind) => d.on(kindAt(kind));
/** 고른 갈래 — 자문과 검색이면 빈 글이다(그쪽 안내는 다른 파일에 있다). */
const kindNow = (d) => Object.keys(KINDS).find((kind) => isKind(d, kind)) || '';
const keysOf = (d, tab) => KINDS[kindNow(d)]?.[tab] || [];
/** 지금 고른 초안 카드의 이름표. */
const card = (d) => d.nodes('#gmDraftCards [data-dc="pick"][aria-pressed="true"]')[0]?.dataset.key || '';
/** 칸의 값 — 보지 않는 탭에 있어도 읽는다. */
const val = (d, key) => String(d.nodes(fieldAt(key))[0]?.value ?? '').trim();
const lacks = (d, keys) => keys.some((key) => !val(d, key));
/** 여럿 가운데 지금 적을 칸 — 적고 있는 칸, 아니면 빈 첫 칸. */
const blankOf = (d, keys) => {
  const cells = keys.map((key) => d.nodes(fieldAt(key))[0]).filter(Boolean);
  return cells.find((n) => n === d.doc.activeElement) || cells.find((n) => !n.value.trim()) || cells[0] || null;
};
/** ‘남은 것’ 줄에 그런 것이 있는가 — ‘작성 내용’ 탭에 있어 숨어 있을 때가 많다. */
const still = (d, re) => re.test(d.nodes('#gmNeed')[0]?.textContent || '');

/** 구매 합계의 한도 — 합계를 모르면 'unknown', 1,000만원을 넘으면 'over', 괜찮으면 빈 글. 걸려 있으면 ‘공문’ 탭이 잠긴다. */
const limit = (d) => {
  const box = d.nodes('#gmLimit')[0]?.classList;
  if (!box || box.contains('hidden')) return '';
  return box.contains('warn') ? 'unknown' : 'over';
};
/** 비교견적서가 아직 없는가 — 한 품목이 500만원 이상인 구매만 묻는다. */
const noQuote = (d) => {
  const box = d.nodes('#gmCompareQuote')[0]?.classList;
  return !!box && !box.contains('hidden') && !box.contains('warn');
};
/** 구독 줄로 셈하는 초안인가 — 품목·구매처·합계가 그 줄에서 저절로 선다. */
const subs = (d) => d.nodes('#gmSubs .gm-sub').length > 0;
/** 문서를 읽어 세운 초안인가 — 직접 쓴 것이면 출처 줄이 ‘직접 입력’이다. */
const fromDoc = (d) => { const said = d.nodes('#gmSource')[0]?.textContent.trim() || ''; return !!said && !said.includes('직접 입력'); };
/** Claude가 이어져 있는가. */
const canAsk = (d) => !d.nodes('#gmAgent.off').length;

/** 그 탭에 꼭 채울 것이 남았는가. */
const readLeft = (d) => !subs(d) && (lacks(d, keysOf(d, 'read')) || !!limit(d));
const draftLeft = (d) => lacks(d, keysOf(d, 'draft')) || d.nodes('#gmLine .gm-step.miss').length > 0 || (subs(d) && !!limit(d));
/** 제목이나 본문에 채우지 않은 자리([과제개요] 처럼)가 남았는가. */
const holes = (d) => d.nodes('#gmTitle, #gmBody').some((n) => /\[[^\]\n]{1,24}\]/.test(n.value));

/* ------------------------------------------------------------ 구독 줄 */

const SUB_BOX = '#gmSubs details.gm-subs-fold';
const inLine = (line, at) => line?.querySelector(at) || null;
const picked = (line, at) => inLine(line, at)?.value || '';
/** 셈하지 못한 줄인가 — 서비스나 요금이 비었다. 환율이 없는 것은 줄의 탓이 아니다. */
const undone = (line) => /고르세요|없음/.test(inLine(line, '[data-amount] .gm-miss')?.textContent || '') && !/환율/.test(inLine(line, '[data-amount] .gm-miss').textContent);
/** 지금 적을 구독 줄 — 적고 있는 줄, 아니면 셈하지 못한 첫 줄, 다 되었으면 마지막으로 편 줄. */
const subLine = (d) => {
  const lines = d.nodes('#gmSubs .gm-sub');
  return lines.find((n) => n.contains(d.doc.activeElement)) || lines.find(undone) || lines.findLast((n) => inLine(n, 'details[open]')) || lines.at(-1) || null;
};
const subCell = (d, at) => inLine(subLine(d), at);
/** 요금표에 없는 서비스라 이름을 직접 적는 칸들 — 빈 첫 칸. */
const customCell = (d) => {
  const cells = ['provider', 'service', 'plan'].map((k) => subCell(d, `input[data-k="${k}"]`)).filter(Boolean);
  return cells.find((n) => n === d.doc.activeElement) || cells.find((n) => !n.value.trim()) || cells[0] || null;
};

/* ------------------------------------------------------------ 가는 길 */

const LEAVE_FORM = {
  id: 'form', at: '#gmTplExit', title: '양식에서 먼저 나가세요', do: 'click',
  say: '맨 위 줄 오른쪽 끝의 ✕ 아이콘입니다. 고친 것은 이미 저장되어 있습니다.', done: (d) => !d.open('#gmTplBox'),
};
const START = {
  id: 'start', at: '#gmIntake', title: '문서를 넣거나 문서 없이 시작하세요', do: 'choose', among: 'label.gm-drop, #gmManual', fold: true,
  say: '문서를 넣으면 값을 읽어 채워 줍니다. 없으면 ‘문서 없이 쓰기’를 누르세요.', done: (d) => d.shown('#gmWorkspace'),
};
const UNFOLD = {
  id: 'unfold', at: '#gmWorkspaceToggle', title: '‘펼치기’를 누르세요', say: '접어 둔 초안이 다시 보입니다.', do: 'click', done: (d) => d.open('#gmWorkspaceToggle'),
};
const KIND = (kind) => ({
  id: 'kind', at: kindAt(kind), title: `${KINDS[kind].name} 누르세요`, say: '공문 종류 줄에 있습니다. 쓰던 초안이 있으면 이어서 열립니다.', do: 'click',
  done: (d) => isKind(d, kind) && !d.shown('#gmSearch'),
});
const ANY_KIND = {
  id: 'kind', at: '#gmKinds .gm-kind-row', title: '공문 종류를 하나 누르세요', do: 'choose', among: '.gm-kind:not([data-kind="agent"]):not([data-kind="consult"])',
  say: '쓰던 초안이 있는 종류에는 단추에 점이 붙어 있습니다.', done: (d) => !!kindNow(d) && !d.shown('#gmSearch'),
};
const READ_TAB = { id: 'tab', at: '#gmViewRead', title: '‘읽은 내용’ 탭을 누르세요', say: '문서에서 읽은 값과 직접 적을 칸이 있습니다.', do: 'click', done: (d) => d.shown('#gmReadView') };
const DRAFT_TAB = { id: 'tab', at: '#gmViewDraft', title: '‘작성 내용’ 탭을 누르세요', say: '사유처럼 사람이 적는 칸과 결재선이 있습니다.', do: 'click', done: (d) => d.shown('#gmDraft') };

/* ------------------------------------------------------------ 어느 갈래나 같은 단계 */

const PROJECT = [
  {
    id: 'noproject', at: '#gmPick [data-act="rnd"]', title: 'R&D 탭에서 과제를 더하세요', do: 'click',
    say: '본문의 과제 개요와 합의자가 과제에서 나옵니다. 더하고 돌아오면 이 자리에서 고를 수 있습니다.',
  },
  {
    id: 'project', at: '#gmPick', title: '어느 과제의 공문인지 고르세요', do: 'choose', among: '.gm-pick',
    say: '본문의 과제 개요와 결재선이 이 과제로 만들어집니다.',
    when: (d) => d.shown('#gmPick .gm-pick'), done: (d) => d.on('#gmPick .gm-pick'),
  },
];

/** 칸 하나를 적는 단계. 날짜와 시각은 { do: 'click' } 으로 눌러 고르게 한다. */
const write = (key, title, say, more = {}) => ({ id: key, at: fieldAt(key), title, say, do: 'type', done: (d) => !!val(d, key), ...more });

/** 비교견적서 — 넣은 것이 둘 이상이면 어느 것인지 고르고, 아니면 하나 더 넣는다. */
const QUOTE = [
  {
    id: 'quotePick', at: '#gmCompareQuote', title: '어느 것이 비교견적서인지 누르세요', do: 'choose', among: '[data-cq]',
    say: '다른 업체에서 받은 견적서의 파일 이름을 누르면 됩니다. 아직 없으면 위에 넣으세요.',
    when: (d) => noQuote(d) && d.count('#gmCompareQuote [data-cq]') > 1,
  },
  {
    id: 'quote', at: 'label.gm-drop[for="gmFile"]', title: '비교견적서를 넣으세요', do: 'drop', fold: true,
    say: '한 품목이 500만원 이상이면 다른 업체의 견적서도 있어야 합니다. 없으면 공문이 써지지 않습니다.',
    when: (d) => noQuote(d) && d.nodes('#gmCompareQuote [data-cq]').length < 2,
  },
];

/** ‘읽은 내용’ 탭의 끝 — 읽은 것을 확인하고 다음 탭으로. what 은 다음 탭에서 할 일이다. */
const readEnd = (what) => [
  {
    id: 'cut', at: '#gmCut', title: '잘라 낸 견적서를 확인하세요', do: 'look',
    say: '가격이 보이는 부분만 잘라 첨부합니다. 이름이나 금액이 잘렸으면 ‘더 넓게’를 누르세요.',
  },
  {
    id: 'check', at: '#gmMoreFields', title: '읽은 값이 맞는지 보세요', do: 'look', when: (d) => fromDoc(d) && !readLeft(d),
    say: '문서를 보고 채운 값입니다. 금액과 날짜를 문서와 맞춰 보고, 틀리면 바로 고치세요.',
  },
  { id: 'draft', at: '#gmViewDraft', title: '‘작성 내용’ 탭을 누르세요', say: what, do: 'click', when: draftLeft },
  {
    id: 'doc', at: '#gmViewDoc', title: '‘공문’ 탭을 누르세요', do: 'click', when: (d) => !draftLeft(d) && d.enabled('#gmViewDoc'),
    say: '적은 것으로 제목과 본문이 만들어져 있습니다. 거기서 확인하고 씁니다.',
  },
];

/** ‘읽은 내용’ 탭에 빈 칸이 있다 — 탭부터 가리킨다. 비교작성에서는 두 탭이 나란히 보이므로 그 칸을 바로 가리킨다. */
const TO_READ = [
  {
    id: 'over', at: '#gmViewRead', title: '합계가 맞는지 다시 보세요', do: 'click', when: (d) => limit(d) === 'over' && !subs(d) && !d.shown('#gmReadView'),
    say: '구매 공문은 1,000만원까지만 여기서 쓸 수 있습니다. 합계는 ‘읽은 내용’ 탭에 있습니다.',
  },
  {
    id: 'read', at: '#gmViewRead', title: '‘읽은 내용’ 탭부터 채우세요', do: 'click', when: (d) => readLeft(d) && limit(d) !== 'over' && !d.shown('#gmReadView'),
    say: '꼭 있어야 할 칸이 그 탭에 비어 있습니다. 채우고 돌아오면 이어서 안내합니다.',
  },
  {
    id: 'beside', at: (d) => blankOf(d, keysOf(d, 'read')), title: '‘읽은 내용’의 빈 칸을 채우세요', do: 'type', when: (d) => readLeft(d) && d.shown('#gmReadView'),
    say: '비워 두면 본문에 빈자리로 남습니다.', done: (d) => !readLeft(d),
  },
];

/** 사유 — Claude에게 맡기거나 직접 적는다. */
const reason = (key, title, say, eg) => [
  {
    id: 'ask', at: '#gmFields [data-act="reason"]', title: '사유는 Claude에게 맡겨 보세요', do: 'click', optional: true,
    say: '이 단추를 누르면 고른 과제의 내용을 보고 써 줍니다. 아래 칸에 직접 적어도 됩니다.',
    when: (d) => canAsk(d) && !val(d, key) && d.enabled('#gmFields [data-act="reason"]'),
  },
  write(key, title, say, { eg }),
];
const REASON_WAIT = {
  id: 'wait', at: '#gmFields [data-act="reason"]', title: '사유를 쓰는 동안 기다리세요', do: 'look', done: () => false,
  say: 'Claude가 고른 과제의 내용을 보고 쓰고 있습니다. 다 쓰면 아래 칸에 들어갑니다.',
  when: (d) => d.says('#gmFields [data-act="reason"]', /쓰는 중/),
};

/** ‘작성 내용’ 탭의 끝 — 예산 · 결재선 · 남은 것 · 공문 탭. */
const DRAFT_END = [
  {
    id: 'budget', at: '#gmBudget.short', title: '남은 예산을 확인하세요', do: 'look',
    say: '이번 금액이 올해 남은 예산보다 큽니다. 그래도 공문은 쓸 수 있으니 과제책임자와 맞춰 보세요.',
  },
  {
    id: 'signer', at: '#gmLine .gm-step.miss button[data-preset]', title: '결재선의 빈 이름을 채우세요', do: 'click',
    say: '누르면 아래의 ‘공문 설정’에서 적을 칸이 열립니다. 한 번 적으면 다음 공문에도 쓰입니다.',
  },
  {
    id: 'lead', at: '#gmProjInfo [data-act]', title: '과제책임자를 적으세요', do: 'click', when: (d) => still(d, /합의자/),
    say: '이 과제에 책임자가 없어 합의자 자리가 비었습니다. 누르면 적는 곳으로 갑니다.',
  },
  {
    id: 'setup', at: ['#gmDept', '#gmPresetBox > summary'], title: '‘공문 설정’에서 부서를 정하세요', do: 'click',
    say: '본문 첫 줄과 문서번호에 들어갑니다. 한 번 적으면 다음 공문에도 쓰입니다.',
    when: (d) => still(d, /[:·] 부서\(공문 설정|문서번호 부서/),
  },
  {
    id: 'left', at: '#gmNeed', title: '아직 남은 것을 확인하세요', do: 'look', when: (d) => still(d, /남은 것/),
    say: '이 줄에 적힌 것이 비어 있습니다. 그대로 써도 되지만 공문에 빈자리로 남습니다.',
  },
  {
    id: 'check', at: '#gmViewRead', title: '읽은 값이 맞는지 한 번 보세요', do: 'click', optional: true, when: (d) => fromDoc(d) && !d.shown('#gmReadView'),
    say: '문서에서 읽은 금액과 날짜가 ‘읽은 내용’ 탭에 있습니다. 거기서 고쳐도 됩니다.',
  },
  {
    id: 'doc', at: '#gmViewDoc', title: '‘공문’ 탭을 누르세요', do: 'click', when: (d) => d.enabled('#gmViewDoc'),
    say: '적은 것으로 제목과 본문이 만들어져 있습니다. 거기서 확인하고 씁니다.',
  },
];

/* ------------------------------------------------------------ 어느 갈래나 할 수 있는 일 */

const ADD = {
  label: '초안 하나 더 쓰기', at: '#gmDraftCards [data-dc="add"]:enabled',
  say: '쓰던 초안은 카드로 남고 같은 종류의 새 초안을 시작합니다. 종류마다 여섯 개까지 둡니다.',
};
const SWITCH = {
  label: '다른 초안으로 가기', at: '#gmDraftCards [data-dc="pick"][aria-pressed="false"]', say: '카드를 누르면 그 초안이 열립니다. 쓰던 것은 그대로 남습니다.',
};
const DELETE = {
  label: '이 초안 지우기', at: '#gmDraftCards [data-dc="pick"][aria-pressed="true"] + [data-dc="del"]',
  say: '‘삭제’를 누르면 ‘한 번 더’로 바뀌고, 3초 안에 다시 누르면 지워집니다.', care: '적은 내용과 넣은 파일이 지워지고 되돌릴 수 없습니다.',
};
const WIDE = { label: '넓게 보며 쓰기', at: '#gmCompare', say: '크롬 탭에 크게 엽니다. 왼쪽에서 쓰면서 오른쪽에서 읽은 내용을 봅니다.' };
const AGENT = { label: '말로 시켜 고치기', go: 'gongmun.agent', when: canAsk };
const MORE = { label: '문서 더 넣기', at: 'label.gm-drop[for="gmFile"]', do: 'drop', say: '더 넣은 문서까지 함께 읽고 공문에 첨부합니다. 직접 고친 칸은 그대로 둡니다.' };

/** 갈래의 ‘읽은 내용’ 탭. */
const readScene = (kind, name, { about, can, steps, next, qa }) => ({
  id: `gongmun.${kind}Read`, mode: 'gongmun', title: `${name} · 읽은 내용`, about, key: card,
  when: (d) => isKind(d, kind) && d.shown('#gmReadView') && !d.shown('#gmDraft') && !d.shown('#gmDoc'),
  enter: [LEAVE_FORM, KIND(kind), START, UNFOLD, READ_TAB],
  can, steps: [...(kind === 'outside' ? [] : PROJECT), ...steps, ...readEnd(next)], qa,
});
/** 갈래의 ‘작성 내용’ 탭. */
const draftScene = (kind, name, { about, can, steps, qa }) => ({
  id: `gongmun.${kind}Draft`, mode: 'gongmun', title: `${name} · 작성 내용`, about, key: card,
  when: (d) => isKind(d, kind) && d.shown('#gmDraft'),
  enter: [LEAVE_FORM, KIND(kind), START, UNFOLD, DRAFT_TAB],
  can, steps: [...(kind === 'outside' ? [] : PROJECT), ...TO_READ, ...steps, ...DRAFT_END], qa,
});

/** @type {import('./index.js').Scene[]} */
export default [
  /* ---------------------------------------------------------- 한 번 더 묻는 삭제 — 3초 뒤에 풀린다 */
  {
    id: 'gongmun.draftDelete', mode: 'gongmun', title: '초안 지우기',
    about: '삭제를 한 번 눌렀습니다. 그대로 두면 3초 뒤에 풀립니다.',
    when: (d) => d.shown('#gmDraftCards [data-dc="del"].danger'),
    key: card,
    steps: [
      {
        id: 'again', at: '#gmDraftCards [data-dc="del"].danger', title: '지우려면 ‘한 번 더’를 누르세요', do: 'click',
        say: '이 초안만 지웁니다. 전자결재에 이미 만든 공문은 그대로 남습니다.', care: '적은 내용과 넣은 파일이 지워지고 되돌릴 수 없습니다.',
      },
    ],
  },

  /* ---------------------------------------------------------- 접어 둔 초안 */
  {
    id: 'gongmun.folded', mode: 'gongmun', title: '접어 둔 초안',
    about: '쓰던 초안을 접어 두었습니다. 적은 것은 그대로 있습니다.',
    when: (d) => !!kindNow(d) && d.shown('#gmWorkspaceToggle') && !d.open('#gmWorkspaceToggle'),
    key: card,
    can: [SWITCH, ADD, DELETE],
    steps: [
      {
        id: 'open', at: '#gmWorkspaceToggle', title: '이어 쓰려면 ‘펼치기’를 누르세요', do: 'click',
        say: '보던 탭이 다시 열리고, 거기서 다음에 채울 칸을 이어서 안내합니다.',
      },
    ],
    qa: [
      { q: '쓰던 내용이 없어졌나요?', a: '아니요, 접어 둔 것뿐입니다. ‘펼치기’를 누르면 적은 그대로 나옵니다.' },
    ],
  },

  /* ---------------------------------------------------------- 쓰지 못한 뒤 — 붉은 글은 다시 쓸 때까지 남는다 */
  {
    id: 'gongmun.blocked', mode: 'gongmun', title: '공문을 쓰지 못했을 때',
    about: '빠진 것이 있거나 쓰다가 멈췄습니다. 까닭이 단추 아래에 붉게 적혀 있습니다.',
    when: (d) => !!kindNow(d) && d.shown('#gmWriteState.bad'),
    key: card,
    enter: [LEAVE_FORM, ANY_KIND, START, UNFOLD, { id: 'tab', at: '#gmViewDoc', title: '‘공문’ 탭을 누르세요', say: '왜 쓰지 못했는지가 그 탭에 적혀 있습니다.', do: 'click', done: (d) => d.shown('#gmDoc') }],
    can: [
      { label: '내 이름 적기', go: 'settings.general' },
      { label: '부서·결재자 고치기', at: '#gmPresetBox > summary', say: '아래의 ‘공문 설정’에 부서와 부서장·소장·본부장의 이름을 적는 칸이 있습니다.' },
      { label: '문서 다시 넣기', at: 'label.gm-drop[for="gmFile"]', do: 'drop', say: '읽은 문서의 파일이 남아 있지 않다고 나오면 같은 파일을 다시 넣으세요.' },
    ],
    steps: [
      {
        id: 'jump', at: (d) => toFill(d)[0], title: '붉은 글 옆의 단추를 누르세요', do: 'click',
        say: '비어 있는 칸으로 데려다줍니다. 채운 뒤 ‘공문’ 탭으로 돌아오세요.',
      },
      {
        id: 'title', at: '#gmTitle', title: '제목을 적으세요', do: 'type', eg: '시험용 노트북 구매 품의',
        say: '제목이 비어 있어 쓰지 않았습니다. 처음 제목으로 되돌리려면 ‘양식으로 다시 만들기’를 누르세요.',
        when: (d) => d.says('#gmWriteState.bad', /^제목이 비어/), done: (d) => d.filled('#gmTitle'),
      },
      ...QUOTE,
      {
        id: 'why', at: '#gmWriteState.bad', title: '멈춘 까닭을 읽어 보세요', do: 'look',
        say: '로그인이 풀렸다고 나오면 e-Class에 먼저 로그인하세요. 적은 내용은 그대로 남아 있습니다.',
        when: (d) => !d.shown('#gmWriteState .jump') && !d.says('#gmWriteState.bad', /^(제목이 비어|비교견적서가)/),
      },
      {
        id: 'again', at: '#gmWrite', title: '‘공문 작성’을 다시 누르세요', do: 'click',
        say: '새 공문 창을 열어 처음부터 다시 채웁니다. 붉은 글은 그때 사라집니다.', care: '전자결재에 ‘문서작성중’인 공문이 실제로 만들어집니다.',
      },
    ],
    qa: [
      { q: '다시 누르면 공문이 두 개 생기나요?', a: '빈 칸 때문에 막혔으면 아직 만들어진 것이 없습니다. ‘작성 실패’라고 나왔으면 쓰던 것이 남았을 수 있으니 ‘공문 이력’에서 확인하세요.' },
      { q: '고쳤는데도 붉은 글이 그대로예요', a: '붉은 글은 저절로 사라지지 않습니다. 칸을 채웠으면 그대로 ‘공문 작성’을 다시 누르세요.' },
    ],
  },

  /* ---------------------------------------------------------- 에이전트 칸 — 세 탭 아래에 늘 있다. 만졌을 때만 */
  {
    id: 'gongmun.agent', mode: 'gongmun', title: '에이전트에게 시키기',
    about: '말로 적으면 에이전트가 이 초안의 칸과 공문의 제목·본문을 고쳐 줍니다.',
    when: (d) => !!kindNow(d) && d.shown('#gmAgent') && d.last('#gmAgent'),
    key: card,
    enter: [LEAVE_FORM, ANY_KIND, START, UNFOLD],
    can: [
      { label: '제목과 본문 보기', at: '#gmViewDoc:enabled', say: '고친 글이 ‘공문’ 탭에 바로 들어가 있습니다.' },
      { label: 'Claude 연결하기', go: 'settings.llm', when: (d) => !canAsk(d) },
      WIDE,
    ],
    steps: [
      {
        id: 'link', at: '#settingsShortcut', title: '설정에서 Claude부터 이으세요', do: 'click', when: (d) => !canAsk(d),
        say: '아직 이어져 있지 않아 에이전트가 답하지 못합니다. 칸은 직접 채워도 공문이 똑같이 만들어집니다.',
      },
      {
        id: 'wait', at: '#gmAgentLog', title: '답이 올 때까지 기다리세요', do: 'look', done: () => false,
        say: '초안을 읽고 고치는 중입니다. 다 되면 무엇을 바꿨는지 여기에 적힙니다.', when: (d) => lastSay(d, '.ai')?.textContent.trim().startsWith('작성하는 중') === true,
      },
      {
        id: 'error', at: (d) => lastSay(d, '.error'), title: '답하지 못한 까닭을 보세요', do: 'look',
        say: '같은 말을 다시 보내거나, 급하면 칸을 직접 고치세요.',
      },
      {
        id: 'answer', at: (d) => lastSay(d, '.ai:not(.error)'), title: '무엇을 바꿨는지 읽어 보세요', do: 'look',
        say: '바뀐 값은 칸에 이미 들어가 있습니다. 더 고칠 것이 있으면 이어서 적으면 됩니다.',
        when: (d) => !lastSay(d, '.ai')?.textContent.trim().startsWith('작성하는 중'),
      },
      {
        id: 'ask', at: '#gmAgentInput', title: '고칠 것을 말로 적으세요', do: 'type', eg: '사유를 시험 장비 검증 쪽으로 다시 써 줘', when: canAsk,
        say: '값을 채우거나 셈하거나 글을 다듬는 일을 시킬 수 있습니다. 앞서 한 말도 이어서 알아듣습니다.', done: (d) => d.filled('#gmAgentInput'),
      },
      {
        id: 'send', at: '#gmAgentGo', title: '‘보내기’를 누르세요', do: 'click', when: (d) => d.filled('#gmAgentInput') && d.enabled('#gmAgentGo'), done: () => false,
        say: 'Enter를 눌러도 보내집니다. 고치기만 하고 공문을 올리지는 않습니다.',
      },
      {
        id: 'back', at: '#gmViewTabs', title: '바뀐 곳을 탭에서 확인하세요', do: 'choose', among: '.gm-view-tab:enabled', when: (d) => !!lastSay(d, '.ai:not(.error)'),
        say: '금액과 이름은 꼭 눈으로 보세요. 탭을 누르면 남은 것을 이어서 안내합니다.',
      },
    ],
    qa: [
      { q: '무엇을 시킬 수 있나요?', a: '이 초안의 칸과 공문의 제목·본문을 고치는 일입니다. 구독 12개월로 합계를 셈해 달라거나 사유를 짧게 줄여 달라고 적으면 됩니다.' },
      { q: '공문을 올려 달라고 해도 되나요?', a: '아니요, 초안만 고칩니다. ‘공문 작성’과 상신은 직접 누르셔야 합니다.' },
    ],
  },

  /* ---------------------------------------------------------- 구독 줄 — 구매의 ‘작성 내용’ 탭 안. 셈이 끝나고 다른 칸을 만지면 그 탭의 안내로 간다 */
  {
    id: 'gongmun.subscribe', mode: 'gongmun', title: '구독 품의',
    about: '서비스와 요금제, 쓸 사람만 고르면 금액을 셈해 구매 품의에 넣어 줍니다. 견적서가 없어도 됩니다.',
    when: (d) => isKind(d, 'purchase') && d.shown('#gmDraft') && (subs(d) ? d.last('#gmSubs') || limit(d) === 'unknown' : d.last('#gmSubs') && d.open(SUB_BOX)),
    key: card,
    enter: [
      LEAVE_FORM, KIND('purchase'),
      {
        id: 'sub', at: '#gmKinds [data-gm-sub="subscribe"]', title: '‘구독’을 누르세요', do: 'click',
        say: '‘구매’ 바로 아래에 있습니다. 누르면 구독 한 줄이 내 이름으로 만들어집니다.', done: (d) => subs(d) || d.open(SUB_BOX),
      },
      UNFOLD, DRAFT_TAB,
    ],
    can: [
      { label: '쓸 사람 더하기', at: '#gmSubs [data-act="sub-user"]:enabled', say: '같은 요금제로 사람만 비운 줄이 바로 아래에 생깁니다. 사람 모양 아이콘이 있는 단추입니다.' },
      { label: '다른 서비스 더하기', at: '#gmSubs [data-act="sub-add"]:enabled', say: '줄마다 따로 셈해 한 공문에 함께 넣습니다.' },
      { label: '목록에 없는 서비스 찾기', at: '#gmSubs [data-sub="ask"]', do: 'type', eg: '문서 번역 서비스', say: '서비스 이름을 적고 ‘가져오기’를 누르면 요금제를 조사해 옵니다. 1~3분쯤 걸립니다.' },
      { label: '이 줄 지우기', at: '#gmSubs [data-act="sub-del"]', say: '누르면 바로 지워집니다. 마지막 줄까지 지우면 보통의 구매 품의로 쓸 수 있습니다.' },
      AGENT,
    ],
    steps: [
      { id: 'box', at: `${SUB_BOX} > summary`, title: '‘구독’ 칸을 펼치세요', say: '구독 줄이 이 안에 접혀 있습니다.', do: 'click', when: (d) => !d.open(SUB_BOX), done: () => false },
      { id: 'add', at: '#gmSubs [data-act="sub-add"]', title: '‘＋ 구독 줄’을 누르세요', say: '서비스 하나에 한 줄입니다. 줄이 있어야 금액을 셈합니다.', do: 'click', when: (d) => !subs(d), done: () => false },
      {
        id: 'fetching', at: '#gmSubs .gm-subs-fetch', title: '요금제를 찾는 동안 기다리세요', do: 'look', done: () => false,
        say: '1~3분쯤 걸립니다. 다 찾으면 목록에 더해지고 이 줄에 들어갑니다.', when: (d) => d.shown('#gmSubs [data-act="sub-fetch"]') && !d.enabled('#gmSubs [data-act="sub-fetch"]'),
      },
      {
        id: 'line', at: (d) => inLine(subLine(d), 'details:not([open]) > summary'), title: '덜 적은 줄을 펼치세요', do: 'click', done: () => false,
        say: '아직 금액을 셈하지 못한 줄입니다. 펼쳐서 빈 칸을 채우세요.', when: (d) => undone(subLine(d)),
      },
      {
        id: 'service', at: (d) => subCell(d, '[data-k="servicePick"]'), title: '어느 서비스인지 고르세요', do: 'select',
        say: '목록에 없으면 ‘직접 입력’을 고르고 이름과 요금을 적으면 됩니다.', done: (d) => !!picked(subLine(d), '[data-k="servicePick"]'),
      },
      {
        id: 'plan', at: (d) => subCell(d, '[data-k="planPick"]:enabled'), title: '플랜을 고르세요', do: 'select',
        say: '고르면 요금과 화폐가 저절로 들어갑니다. 월 결제와 연 결제가 따로 있으니 맞는 것을 고르세요.', done: (d) => !!picked(subLine(d), '[data-k="planPick"]'),
      },
      {
        id: 'names', at: customCell, title: '서비스와 플랜 이름을 적으세요', do: 'type', eg: '문서 번역 서비스',
        say: '공문의 품목 이름이 됩니다. 요금 안내에 적힌 이름 그대로 적으세요.', done: (d) => !!customCell(d)?.value.trim(),
      },
      {
        id: 'price', at: (d) => subCell(d, '[data-k="price"]'), title: '요금을 적으세요', do: 'type', eg: '20',
        say: '한 사람이 한 번 낼 때의 금액입니다. 옆의 화폐와 결제 주기, 부가세도 맞추세요.', done: (d) => !!picked(subLine(d), '[data-k="price"]'),
      },
      {
        id: 'months', at: (d) => subCell(d, '[data-k="months"]'), title: '몇 달 쓸지 적으세요', do: 'type', eg: '12',
        say: '이 달수만큼 셈합니다. 연 결제면 12개월 단위로 적으세요.', done: (d) => !!picked(subLine(d), '[data-k="months"]'),
      },
      {
        id: 'start', at: (d) => subCell(d, '[data-k="start"]'), title: '시작하는 달을 고르세요', do: 'click', optional: true,
        say: '고르면 공문에 언제부터 언제까지인지 적힙니다.', done: (d) => !!picked(subLine(d), '[data-k="start"]'),
      },
      {
        id: 'user', at: (d) => subCell(d, '[data-k="user"]'), title: '쓸 사람의 이름을 적으세요', do: 'type', eg: '홍길동',
        say: '이 줄의 구독을 쓰는 사람입니다. 내가 아니면 결재선의 참조에도 들어갑니다.', done: (d) => !!picked(subLine(d), '[data-k="user"]'),
      },
      {
        id: 'rank', at: (d) => subCell(d, '[data-k="rank"]'), title: '그 사람의 직급도 적으세요', do: 'type', eg: '책임', optional: true,
        say: '한 번 적은 사람은 다음에 이름만 넣어도 따라 들어갑니다.', done: (d) => !!picked(subLine(d), '[data-k="rank"]'),
      },
      {
        id: 'rate', at: '#gmSubs [data-sub="rate"]', title: '환율을 적으세요', do: 'type', eg: '1,450',
        say: '외화로 내는 요금이라 원화로 바꿔야 합계가 섭니다. 1달러가 몇 원인지처럼 적습니다.', done: (d) => d.filled('#gmSubs [data-sub="rate"]'),
      },
      {
        id: 'over', at: '#gmSubs [data-total]', title: '합계를 1,000만원 아래로 줄이세요', do: 'look', when: (d) => limit(d) === 'over',
        say: '구매 공문은 1,000만원까지만 여기서 쓸 수 있습니다. 기간이나 사람을 줄여 보세요.',
      },
      {
        id: 'total', at: '#gmSubs [data-total]', title: '셈한 합계를 확인하세요', do: 'look', when: (d) => !limit(d),
        say: '품목과 구매처까지 저절로 채워졌습니다. 사람이나 서비스를 더하려면 줄 아래 단추를 쓰세요.',
      },
      ...PROJECT,
      {
        id: 'words', at: (d) => blankOf(d, ['use', 'reason']), title: '아래의 용도와 사유를 적으세요', do: 'type', when: (d) => lacks(d, ['use', 'reason']),
        say: '구독 줄은 다 되었습니다. 무엇에 쓰고 왜 필요한지만 적으면 됩니다.', done: (d) => !lacks(d, ['use', 'reason']),
      },
      {
        id: 'doc', at: '#gmViewDoc', title: '‘공문’ 탭을 누르세요', do: 'click', when: (d) => !draftLeft(d) && d.enabled('#gmViewDoc'),
        say: '구독 내역이 표로 들어간 본문이 만들어져 있습니다. 거기서 확인하고 씁니다.',
      },
    ],
    qa: [
      { q: '여러 사람 것을 한 공문에 쓸 수 있나요?', a: '네. 그 줄의 ‘사용자’를 누르면 같은 요금제로 사람만 비운 줄이 생깁니다. 다른 서비스는 ‘＋ 구독 줄’로 더하세요.' },
      { q: '환율은 얼마로 적나요?', a: '오늘 환율을 적으면 됩니다. 외화로 낼 금액도 함께 적히므로 결제일에 조금 달라져도 알아볼 수 있습니다.' },
      { q: '견적서가 없어도 되나요?', a: '네, 요금제 화면을 대신 첨부합니다. ‘요금제 화면’ 줄에 없음으로 나온 서비스는 그 화면을 찍어 ‘참고 문서’에 넣으세요.' },
    ],
  },

  /* ---------------------------------------------------------- 구매 */
  readScene('purchase', '구매', {
    about: '무엇을 어디서 얼마에 사는지 적는 탭입니다. 견적서를 넣었으면 읽은 값이 들어 있습니다.',
    can: [
      { label: '구독 품의로 쓰기', go: 'gongmun.subscribe' },
      MORE,
      { label: '구매계정 바꾸기', at: fieldAt('account'), do: 'type', say: '비워 두면 과제에 정해 둔 계정으로 들어갑니다. 다른 비목으로 살 때만 적으세요.' },
      AGENT, ADD, DELETE,
    ],
    steps: [
      write('gist', '무엇을 사는지 짧게 적으세요', '공문 제목에 들어갈 이름입니다. 여러 개면 대표 물건 뒤에 외 몇 건이라고 붙입니다.', { eg: '시험용 노트북 외 2건', when: (d) => !subs(d) }),
      write('vendor', '어디서 사는지 적으세요', '견적을 낸 업체나 쇼핑몰의 이름을 그대로 적습니다.', { eg: '○○상사', when: (d) => !subs(d) }),
      write('total', '합계 금액을 적으세요', '부가세까지 넣은 원 단위 금액입니다. 이 칸이 비면 ‘공문’ 탭이 열리지 않습니다.', {
        eg: '1,320,000', when: (d) => !subs(d), done: (d) => !!val(d, 'total') && limit(d) !== 'unknown',
      }),
      {
        id: 'over', at: fieldAt('total'), title: '합계가 맞는지 다시 보세요', do: 'type', when: (d) => limit(d) === 'over' && !subs(d), done: () => false,
        say: '구매 공문은 1,000만원까지만 여기서 쓸 수 있습니다. 금액이 맞으면 전자결재에서 직접 쓰셔야 합니다.',
      },
      ...QUOTE,
      {
        id: 'summed', at: '#gmMoreFields', title: '구독 줄로 셈한 값을 보세요', do: 'look', when: subs,
        say: '저절로 채운 값입니다. 고치려면 ‘작성 내용’ 탭의 구독 줄에서 고치세요.',
      },
    ],
    next: '거기서 용도와 구매사유를 적습니다. 결재선에 누가 서는지도 볼 수 있습니다.',
    qa: [
      { q: '‘공문’ 탭이 눌리지 않아요', a: '합계가 비었거나 1,000만원을 넘으면 잠깁니다. 부가세를 넣은 금액을 합계 칸에 적으면 열립니다.' },
      { q: '비교견적서는 언제 필요한가요?', a: '한 품목이 500만원 이상이면 다른 업체의 견적서가 꼭 있어야 합니다. ‘참고 문서’에 함께 넣으면 첨부됩니다.' },
      { q: '견적서가 아직 없어도 쓸 수 있나요?', a: '네, 칸을 직접 채우면 됩니다. 견적서는 나중에 ‘참고 문서’에 넣어도 공문에 첨부됩니다.' },
    ],
  }),
  draftScene('purchase', '구매', {
    about: '무엇에 쓰고 왜 필요한지 적는 탭입니다. 결재선과 아직 남은 것도 아래에 보입니다.',
    can: [
      { label: '구독 품의로 쓰기', go: 'gongmun.subscribe' },
      { label: '내년 연구로 사유 쓰기', at: '#gmFields [data-act="reason-next"]', say: '과제의 다음 차년도 연구 내용을 보고 사유를 다시 씁니다.' },
      AGENT, SWITCH, ADD, DELETE,
    ],
    steps: [
      {
        id: 'subsOver', at: '#gmSubs', title: '구독 금액을 줄이세요', do: 'look', when: (d) => subs(d) && limit(d) === 'over',
        say: '합계가 1,000만원을 넘어 ‘공문’ 탭이 열리지 않습니다. 구독 줄에서 기간이나 사람을 줄이세요.',
      },
      REASON_WAIT,
      write('use', '무엇에 쓸지 적으세요', '공문의 용도 줄에 그대로 들어가니 짧은 구절로 적습니다.', { eg: '시험 데이터 저장·분석용' }),
      ...reason('reason', '왜 필요한지 적으세요', '고른 과제와 이어지게 한두 문장으로 적습니다. 결재하는 분이 가장 먼저 보는 글입니다.', '과제의 차단기 시험 데이터를 저장하고 분석하는 데 필요함'),
    ],
    qa: [
      { q: '사유는 어떻게 쓰면 되나요?', a: '어느 과제의 어떤 시험이나 작업에 필요한지 한두 문장이면 됩니다. Claude가 이어져 있으면 칸 위의 단추가 과제 내용을 보고 써 줍니다.' },
      { q: '다른 종류로 가면 쓰던 것이 없어지나요?', a: '아니요, 종류마다 초안이 따로 남습니다. 쓰던 초안이 있는 종류에는 단추에 점이 붙습니다.' },
      { q: '사 달라고 하는 공문은 따로 있나요?', a: '이 공문은 연구비로 사도 되는지 결재받는 것입니다. 총무팀에 맡길 것은 ‘공문’ 탭의 ‘구매의뢰 작성’으로 이어 쓰세요.' },
    ],
  }),

  /* ---------------------------------------------------------- 교육 */
  readScene('edu', '교육', {
    about: '어떤 교육을 언제 어디서 듣는지 적는 탭입니다. 안내문을 넣었으면 읽은 값이 들어 있습니다.',
    can: [
      { label: '참석자 더하기', at: fieldAt('attendees'), do: 'type', eg: '홍길동 · 성춘향', say: '내 이름이 들어 있습니다. 함께 듣는 사람을 이어 적으면 한 공문으로 올립니다.' },
      { label: '교육 시간과 내용 적기', at: fieldAt('hours'), do: 'type', eg: '2일 14시간', say: '총 시간을 적고, 아래 칸에 배우는 내용을 나열하세요. 비우면 공문에서 그 줄이 빠집니다.' },
      MORE, AGENT, ADD, DELETE,
    ],
    steps: [
      write('course', '교육 이름을 적으세요', '안내문이나 신청 확인서에 적힌 이름 그대로 적습니다.', { eg: '수소 안전 실무 교육' }),
      write('provider', '교육기관을 적으세요', '교육을 여는 곳입니다. 온라인 강의면 강의 사이트의 이름을 적습니다.', { eg: '○○교육원' }),
      write('fee', '교육비를 적으세요', '할인을 빼고 부가세를 넣어 실제로 낼 금액입니다.', { eg: '550,000' }),
      write('from', '시작하는 날을 고르세요', '신청 마감일이 아니라 교육이 열리는 첫날입니다.', { do: 'click' }),
      write('to', '끝나는 날도 고르세요', '하루 교육이면 비워 두어도 됩니다.', { do: 'click', optional: true }),
      write('place', '어디서 듣는지 적으세요', '온라인이라고 적으면 공문 제목도 온라인교육으로 바뀝니다.', { eg: '온라인' }),
      {
        id: 'docs', at: 'label.gm-drop[for="gmFile"]', title: '빠진 첨부를 넣으세요', do: 'drop', fold: true, optional: true, when: (d) => still(d, /\(첨부\)/),
        say: '수강료가 보이는 교육 견적서와 교육 내용이 모두 있어야 합니다. 둘 가운데 하나가 아직 없습니다.',
      },
    ],
    next: '거기서 교육목적과 교육사유를 적습니다. 결재선에 누가 서는지도 볼 수 있습니다.',
    qa: [
      { q: '온라인 교육은 어떻게 적나요?', a: '교육장소에 온라인이라고 적으세요. ‘교육 구분’이 온라인교육으로 바뀌고 공문 제목도 그렇게 됩니다.' },
      { q: '첨부는 무엇이 필요한가요?', a: '수강료가 보이는 교육 견적서와 교육 내용 두 가지입니다. ‘참고 문서’에 함께 넣으면 나누어 첨부합니다.' },
    ],
  }),
  draftScene('edu', '교육', {
    about: '왜 이 교육을 들어야 하는지 적는 탭입니다. 결재선과 아직 남은 것도 아래에 보입니다.',
    can: [
      { label: '내년 연구로 사유 쓰기', at: '#gmFields [data-act="reason-next"]', say: '과제의 다음 차년도 연구 내용을 보고 사유를 다시 씁니다.' },
      AGENT, SWITCH, ADD, DELETE,
    ],
    steps: [
      REASON_WAIT,
      write('purpose', '교육목적을 적으세요', '이 교육으로 무엇을 할 수 있게 되는지 짧은 구절로 적습니다.', { eg: '수소 설비 안전 관리 역량 강화' }),
      ...reason('reason', '왜 들어야 하는지 적으세요', '고른 과제의 일과 이어지게 한두 문장으로 적습니다.', '과제의 수소 시험을 안전하게 하는 데 필요함'),
    ],
    qa: [
      { q: '별명이 남았다고 나와요', a: '교육 공문의 제목에는 과제의 짧은 별명이 들어갑니다. R&D 탭의 과제 정보에 별명을 적으면 되고, 비워 두면 긴 과제명이 들어갑니다.' },
      { q: '여럿이 함께 듣는 교육은요?', a: '‘읽은 내용’ 탭의 ‘참석자’에 이름을 모두 적으면 공문 하나로 올릴 수 있습니다.' },
    ],
  }),

  /* ---------------------------------------------------------- 출장 */
  readScene('trip', '출장', {
    about: '어디로 언제 가고 얼마가 드는지 적는 탭입니다. 안내문을 넣었으면 읽은 값이 들어 있습니다.',
    can: [
      { label: '함께 갈 사람 더하기', at: fieldAt('who'), do: 'type', eg: '홍길동 · 성춘향', say: '내 이름이 들어 있습니다. 함께 가는 사람을 이어 적으세요.' },
      { label: '근태에 출장 올리기', go: 'attend.home' },
      MORE, AGENT, ADD, DELETE,
    ],
    steps: [
      write('place', '어디로 가는지 적으세요', '도시를 먼저 적고 찾아갈 기관을 괄호로 붙입니다.', { eg: '대전(시험 기관)' }),
      write('from', '떠나는 날을 고르세요', '참가 신청을 마감하는 날이 아니라 출장이 시작되는 날입니다.', { do: 'click' }),
      write('to', '돌아오는 날도 고르세요', '하루에 다녀오면 비워 두어도 됩니다.', { do: 'click', optional: true }),
      write('cost', '예상 경비를 적으세요', '교통비와 숙박비를 더한 원 단위 금액입니다.', { eg: '300,000' }),
      {
        id: 'division', at: fieldAt('division'), title: '해외 출장이면 바꾸세요', do: 'select', eg: '해외', optional: true,
        say: '‘해외’로 고르면 결재받을 분이 그에 맞게 달라집니다.', done: (d) => val(d, 'division') === '해외',
      },
    ],
    next: '거기서 출장목적과 출장사유를 적습니다. 결재선에 누가 서는지도 볼 수 있습니다.',
    qa: [
      { q: '근태의 출장 신청과 무엇이 다른가요?', a: '이 공문은 출장을 가도 되는지 결재받는 품의입니다. HR에 올리는 출장 신청은 근태 탭에서 따로 하세요.' },
      { q: '교통편 견적도 넣어야 하나요?', a: '있으면 ‘참고 문서’에 함께 넣으세요. 그 합계로 예상 경비를 채우고 공문에도 첨부합니다.' },
    ],
  }),
  draftScene('trip', '출장', {
    about: '무엇을 하러 왜 가는지 적는 탭입니다. 결재선과 아직 남은 것도 아래에 보입니다.',
    can: [
      { label: '내년 연구로 사유 쓰기', at: '#gmFields [data-act="reason-next"]', say: '과제의 다음 차년도 연구 내용을 보고 사유를 다시 씁니다.' },
      AGENT, SWITCH, ADD, DELETE,
    ],
    steps: [
      REASON_WAIT,
      write('purpose', '무엇을 하러 가는지 적으세요', '행사나 회의의 이름에 참석이나 발표를 붙이면 됩니다.', { eg: '국제 학회 참석 및 논문 발표' }),
      ...reason('reason', '왜 가야 하는지 적으세요', '고른 과제의 일과 이어지게 한두 문장으로 적습니다.', '과제의 시험 결과를 발표하고 의견을 듣기 위해 필요함'),
    ],
    qa: [
      { q: '해외 출장도 여기서 쓰나요?', a: '네. ‘읽은 내용’ 탭의 ‘출장 구분’을 해외로 바꾸면 결재받을 분이 그에 맞게 달라집니다.' },
      { q: '별명이 남았다고 나와요', a: '출장 공문의 제목에는 과제의 짧은 별명이 들어갑니다. R&D 탭의 과제 정보에 별명을 적으면 되고, 비워 두면 긴 과제명이 들어갑니다.' },
    ],
  }),

  /* ---------------------------------------------------------- 수당 */
  readScene('allowance', '수당', {
    about: '누구에게 얼마를 주는지 적는 탭입니다. 지급 내역표를 넣었으면 읽은 값이 들어 있습니다.',
    can: [
      { label: '지급 내역표 넣기', at: 'label.gm-drop[for="gmFile"]', do: 'drop', say: '사람마다의 금액이 적힌 표를 넣으면 값을 읽고 공문에 첨부합니다.' },
      { label: '예산계정 바꾸기', at: fieldAt('account'), do: 'type', say: '비워 두면 연구수당으로 들어갑니다.' },
      AGENT, ADD, DELETE,
    ],
    steps: [
      write('who', '받는 사람을 모두 적으세요', '참여연구원의 이름을 이어 적습니다. 직급은 빼도 됩니다.', { eg: '홍길동 · 성춘향' }),
      write('from', '대상 기간의 첫날을 고르세요', '수당을 주는 날이 아니라 연구를 한 기간입니다.', { do: 'click' }),
      write('to', '대상 기간의 마지막 날도 고르세요', '비우면 하루치로 적히니 함께 고르세요.', { do: 'click' }),
      write('basis', '어떻게 나누는지 적으세요', '참여율이나 기여도처럼 나누는 기준입니다. 비우면 공문에서 그 줄이 빠집니다.', { eg: '참여율과 연구 기여도 평가에 따른 차등 지급', optional: true }),
      write('total', '지급 총액을 적으세요', '이번에 주는 수당을 모두 더한 원 단위 금액입니다.', { eg: '3,000,000' }),
    ],
    next: '거기서 지급 목적과 지급 사유를 적습니다. 결재선에 누가 서는지도 볼 수 있습니다.',
    qa: [
      { q: '사람마다의 금액은 어디에 적나요?', a: '본문에는 총액만 들어갑니다. 사람마다의 금액은 지급 내역표에 적어 ‘참고 문서’에 넣으면 공문에 첨부됩니다.' },
      { q: '대상 기간은 무엇인가요?', a: '평가하는 연구 기간입니다. 상반기 몫이면 1월 1일부터 6월 30일까지로 적습니다.' },
    ],
  }),
  draftScene('allowance', '수당', {
    about: '무엇에 대한 수당인지 적는 탭입니다. 결재선과 아직 남은 것도 아래에 보입니다.',
    can: [
      { label: '내년 연구로 사유 쓰기', at: '#gmFields [data-act="reason-next"]', say: '과제의 다음 차년도 연구 내용을 보고 사유를 다시 씁니다.' },
      AGENT, SWITCH, ADD, DELETE,
    ],
    steps: [
      REASON_WAIT,
      write('purpose', '무엇에 대한 수당인지 적으세요', '몇 차년도의 어느 기간 몫인지 짧은 구절로 적습니다.', { eg: '1차년도 상반기 연구 수행에 따른 연구수당 지급' }),
      ...reason('reason', '왜 주는지 적으세요', '참여연구원이 무엇에 기여했는지 과제와 이어지게 적습니다.', '차단기 설계와 시험에 참여한 연구원의 기여에 따라 지급하고자 함'),
    ],
    qa: [
      { q: '받는 사람을 바꾸고 싶어요', a: '‘읽은 내용’ 탭의 ‘지급 대상’에서 고치세요. 본문과 첨부 이름은 저절로 따라갑니다.' },
      { q: '본부장까지 결재받아야 하나요?', a: '전결권자는 금액과 종류에 맞게 정해져 있습니다. 바꿔야 하면 ‘공문’ 탭의 ‘문서설정 · 위임전결’에서 고르세요.' },
    ],
  }),

  /* ---------------------------------------------------------- 의뢰(구매요청서) */
  readScene('order', '의뢰', {
    about: '총무팀에 무엇을 사 달라고 할지 적는 탭입니다. 구매 품의에서 이어 왔으면 값이 옮겨져 있습니다.',
    can: [
      { label: '첨부 안내문 고치기', at: fieldAt('attachNote'), do: 'type', say: '구매요청서의 첨부자료 칸에 들어가는 글입니다. 넣은 파일에 맞게 저절로 적힙니다.' },
      MORE, AGENT, ADD, DELETE,
    ],
    steps: [
      write('gist', '무엇을 사는지 짧게 적으세요', '구매요청서 제목에 들어갈 이름입니다. 여러 개면 대표 물건 뒤에 외 몇 건이라고 붙입니다.', { eg: '시험용 노트북 외 2건' }),
      write('vendor', '어디서 사는지 적으세요', '견적을 낸 업체나 쇼핑몰의 이름을 그대로 적습니다.', { eg: '○○상사' }),
      write('total', '합계 금액을 적으세요', '부가세까지 넣은 원 단위 금액입니다.', { eg: '1,320,000' }),
    ],
    next: '거기서 어디에 쓰는지와 받을 곳, 받을 날을 적습니다.',
    qa: [
      { q: '‘구매’ 공문에서 이어 쓸 수 있나요?', a: '네. 구매 공문의 ‘공문’ 탭에서 ‘구매의뢰 작성’을 누르거나, ‘공문 이력’의 구매 품의에서 ‘구매의뢰’를 누르면 값이 옮겨 옵니다.' },
      { q: '선행 품의는 무엇인가요?', a: '이 물건을 사도 된다고 먼저 결재받은 구매 공문입니다. 이어 쓰면 문서번호와 제목이 저절로 들어갑니다.' },
    ],
  }),
  draftScene('order', '의뢰', {
    about: '총무팀이 물건을 사는 데 필요한 것을 적는 탭입니다. 결재선과 아직 남은 것도 아래에 보입니다.',
    can: [
      { label: '일반사업 예산으로 바꾸기', at: fieldAt('budgetType'), do: 'select', eg: '일반사업', say: '연구과제가 아니라 부서 예산으로 살 때 바꾸세요.' },
      { label: '예산 계정 직접 적기', at: fieldAt('subjectCode'), do: 'type', say: '과제에 회계 정보가 없으면 총무팀이나 회계 담당에게 확인해 적습니다. 비워 두어도 됩니다.' },
      { label: '먼저 받은 결재 적기', at: fieldAt('sourceDoc'), do: 'type', eg: 'HER-0000-000000', say: '이 물건을 사도 된다고 결재받은 공문의 문서번호입니다. 구매 품의에서 이어 왔으면 들어 있습니다.' },
      AGENT, SWITCH, DELETE,
    ],
    steps: [
      {
        id: 'target', at: fieldAt('targetType'), title: '무엇을 사는지 갈래를 고르세요', do: 'select', eg: '소모품', optional: true,
        say: '처음에는 PC류로 되어 있습니다. 시험 장비는 자산, 제작이나 수리는 용역을 고르세요.', done: (d) => !!val(d, 'targetType') && val(d, 'targetType') !== 'PC류',
      },
      REASON_WAIT,
      ...reason('business', '어느 일에 쓰는지 적으세요', '과제가 무엇을 하는 것이고 이 물건을 어디에 쓰는지 총무팀이 알아볼 수 있게 적습니다.', '차단기 시험 데이터를 분석하는 과제에서 시험용 노트북으로 사용함'),
      write('demandDate', '받을 날을 고르세요', '이 날까지 물건을 받겠다는 뜻입니다.', { do: 'click' }),
      write('place', '받을 곳을 적으세요', '건물과 층, 부서까지 적으면 그 자리로 옵니다.', { eg: '본부 3층 연구팀 사무실' }),
      write('feature', '특기사항을 적으세요', '따로 알릴 것이 없으면 해당 없음이라고 적습니다.', { eg: '해당 없음' }),
      {
        id: 'account', at: '#gmAcctRow', title: '어느 예산으로 살지 누르세요', do: 'choose', among: '[data-acct]', optional: true, when: (d) => d.shown('#gmAcctRow [data-acct]'),
        say: '누르면 계정과목과 예산금액 칸이 한꺼번에 채워집니다.', done: (d) => d.on('#gmAcctRow [data-acct]'),
      },
    ],
    qa: [
      { q: '계정과목이나 I/O 코드를 모르겠어요', a: '과제에 회계 정보가 이어져 있으면 저절로 채워집니다. 아니면 비워 두고 총무팀이나 회계 담당에게 확인하세요.' },
      { q: '받을 날은 언제로 적나요?', a: '처음에는 오늘부터 2주 뒤가 들어 있습니다. 더 급하거나 늦어도 되면 바꾸세요.' },
    ],
  }),

  /* ---------------------------------------------------------- 외부(외부강의등 신고서) */
  readScene('outside', '외부', {
    about: '어느 기관에서 무슨 강의를 언제 하는지 적는 탭입니다. 요청 공문을 넣었으면 읽은 값이 들어 있습니다.',
    can: [
      { label: '교통비·숙박비 적기', at: fieldAt('expenses'), do: 'type', eg: '50,000', say: '사례금과 따로 받는 돈이 있을 때만 적습니다.' },
      { label: '여러 날짜로 적기', at: fieldAt('to'), say: '하루면 비워 두고, 여러 날이면 마지막 날을 고르세요.' },
      MORE, AGENT, ADD, DELETE,
    ],
    steps: [
      write('org', '요청한 기관을 적으세요', '공문이나 메일을 보낸 기관의 이름입니다. 부서는 아래 칸에 적습니다.', { eg: '○○대학교' }),
      write('representative', '그 기관의 대표자를 적으세요', '총장이나 원장처럼 기관장의 이름입니다. 공문 맨 아래의 보낸 사람에 있습니다.', { eg: '홍길동' }),
      write('contact', '담당부서와 담당자를 적으세요', '부서 이름 뒤에 담당자를 괄호로 붙입니다.', { eg: '교무처(성춘향)' }),
      write('contactTel', '담당자 연락처를 적으세요', '줄표 없이 숫자만 적습니다.', { eg: '0212345678' }),
      write('subject', '강의 주제를 적으세요', '요청받은 제목 그대로 적습니다. 자문이나 심사, 발표도 여기에 적습니다.', { eg: '전력기기 시험 기술 특강' }),
      write('place', '어디서 하는지 적으세요', '건물과 호실까지 적습니다. 온라인이면 화상회의나 온라인강의라고 적으세요.', { eg: '공학관 301호' }),
      write('from', '하는 날을 고르세요', '여러 날이면 첫날을 고르고 옆 칸에 마지막 날을 고릅니다.', { do: 'click' }),
      {
        id: 'time', at: (d) => blankOf(d, ['start', 'end']), title: '시작과 끝 시각을 고르세요', do: 'click', done: (d) => !lacks(d, ['start', 'end']),
        say: '둘 다 고르면 총 시간은 저절로 셈합니다.',
      },
      write('fee', '사례금을 적으세요', '교통비와 숙박비는 뺀 금액입니다. 받지 않으면 0이라고 적으세요.', { eg: '300,000' }),
    ],
    next: '직급과 올해 받은 사례금 합계가 있습니다. 지난 신고서에서 저절로 채우니 맞는지 보세요.',
    qa: [
      { q: '대표자 이름을 모르겠어요', a: '요청 공문 맨 아래에 있는 총장이나 원장의 이름을 보세요. 메일로만 받았으면 그 기관의 홈페이지에서 찾을 수 있습니다.' },
      { q: '사례금이 없으면 어떻게 하나요?', a: '0이라고 적으세요. 비워 두면 남은 것으로 계속 나옵니다.' },
      { q: '온라인으로 하면 장소는요?', a: '화상회의, 온라인강의, 서면제출 가운데 맞는 말을 적으면 됩니다.' },
    ],
  }),
  draftScene('outside', '외부', {
    about: '이번이 몇 번째이고 올해 얼마를 받았는지 적는 탭입니다. 지난 신고서에서 저절로 채웁니다.',
    can: [
      { label: '비고 적기', at: fieldAt('note'), do: 'type', eg: '실시일: 1월 12일, 1월 19일', say: '여러 번 하는 강의를 한 번에 신고할 때 날짜를 모두 적습니다.' },
      { label: '지난 신고서 보기', at: '#gmFeeSum [data-act="ledger"]', say: '아래의 ‘공문 이력’이 열리고 올해 올린 신고서가 나옵니다.' },
      AGENT, SWITCH, ADD, DELETE,
    ],
    steps: [
      {
        id: 'reading', at: '#gmFeeSum', title: '지난 신고서를 읽는 동안 기다리세요', do: 'look', done: () => false, when: (d) => d.says('#gmFeeSum', /읽는 중/),
        say: '직급과 올해 받은 사례금을 e-Class에서 찾아 저절로 채웁니다.',
      },
      {
        id: 'failed', at: '#gmFeeSum [data-act="ledger"]', title: '로그인한 뒤 ‘이력’을 누르세요', do: 'click', optional: true, when: (d) => d.says('#gmFeeSum', /읽지 못했습니다/),
        say: '지난 신고서를 읽지 못해 세 칸이 비었습니다. e-Class에 로그인하고 누르거나 직접 적어도 됩니다.',
      },
      write('rank', '내 직급을 적으세요', '지난 신고서가 있으면 저절로 들어갑니다.', { eg: '책임' }),
      write('monthCount', '이번 달 몇 번째인지 적으세요', '이번 것까지 넣어 셉니다. 처음이면 1입니다.', { eg: '1' }),
      write('yearTotal', '올해 받은 사례금을 더해 적으세요', '올해 이미 받은 것에 이번 사례금까지 더한 금액입니다.', { eg: '300,000' }),
      {
        id: 'many', at: '#gmFeeSum .gm-note', title: '사전 신고를 먼저 마치세요', do: 'look',
        say: '한 달에 3회를 넘었습니다. 공문 창에서 ‘3회 초과시 사전 신고 완료’도 직접 고르셔야 합니다.',
      },
    ],
    qa: [
      { q: '횟수와 합계는 어디서 나오나요?', a: 'e-Class에 올린 지난 외부강의 신고서를 읽어 셈합니다. 실제와 다르면 칸을 직접 고치세요.' },
      { q: '한 달에 3회를 넘으면 어떻게 하나요?', a: '사전 신고를 먼저 마치세요. 그다음 공문 창에서 ‘3회 초과시 사전 신고 완료’를 직접 골라야 합니다.' },
    ],
  }),

  /* ---------------------------------------------------------- 공문 탭 — 어느 갈래나 같다. 쓰는 중과 쓴 뒤는 gongmun.js 의 것이다 */
  {
    id: 'gongmun.doc', mode: 'gongmun', title: '공문 확인하고 쓰기',
    about: '적은 것으로 만든 제목과 본문입니다. 확인하고 누르면 전자결재의 새 공문 창에 옮겨 적습니다.',
    when: (d) => !!kindNow(d) && d.shown('#gmDoc'),
    key: card,
    enter: [
      LEAVE_FORM, ANY_KIND, START, UNFOLD,
      {
        id: 'locked', at: ['#gmLimit', '#gmViewRead'], title: '합계부터 맞추세요', do: 'look', when: (d) => !!limit(d), done: () => false,
        say: '합계가 비었거나 1,000만원을 넘어 ‘공문’ 탭이 잠겨 있습니다. ‘읽은 내용’ 탭의 합계를 고치면 열립니다.',
      },
      { id: 'tab', at: '#gmViewDoc', title: '‘공문’ 탭을 누르세요', say: '적은 것으로 만든 제목과 본문이 있습니다.', do: 'click', done: (d) => d.shown('#gmDoc') },
    ],
    can: [
      { label: '고친 글 되돌리기', at: '#gmRegen', say: '직접 고친 제목과 본문을 버리고 지금 칸의 값으로 다시 만듭니다.', care: '여기서 고친 글은 사라집니다.' },
      { label: '전결권자 바꾸기', at: '#gmRank', do: 'select', say: '어느 분까지 결재받을지 정합니다. 처음에는 금액과 종류에 맞게 정해져 있습니다.' },
      { label: '첨부 PDF 내려받기', at: '#gmSavePdf', say: '공문에 첨부될 파일을 내 PC에 저장해 미리 볼 수 있습니다.' },
      { label: '구매의뢰 이어 쓰기', at: '#gmOrder', say: '이 품의의 품목과 금액으로 총무팀에 보낼 구매요청서 초안을 만듭니다.', care: '쓰던 의뢰 초안이 있으면 새것으로 바뀝니다.' },
      AGENT, WIDE,
    ],
    steps: [
      ...PROJECT,
      ...TO_READ,
      {
        id: 'draft', at: '#gmViewDraft', title: '‘작성 내용’ 탭부터 채우세요', do: 'click', when: (d) => draftLeft(d) && !d.shown('#gmDraft'),
        say: '사유나 결재선처럼 꼭 있어야 할 것이 그 탭에 남아 있습니다. 채우고 돌아오면 이어서 안내합니다.',
      },
      ...QUOTE,
      {
        id: 'me', at: '#settingsShortcut', title: '설정에서 내 이름을 적으세요', do: 'click', when: (d) => !d.nodes('#myName')[0]?.value.trim(),
        say: '머리의 톱니를 누르면 맨 위에 ‘내 이름’이 있습니다. 비어 있으면 공문을 쓸 수 없습니다.',
      },
      {
        id: 'holes', at: '#gmBody', title: '빈자리를 채우세요', do: 'type', when: (d) => holes(d) && !d.nodes('#gmBody')[0]?.readOnly,
        say: '[ ] 로 묶인 곳은 아직 적지 않은 값입니다. 앞의 두 탭에서 채우거나 여기서 바로 고치세요.', done: (d) => !holes(d),
      },
      {
        id: 'title', at: '#gmTitle', title: '제목을 확인하세요', do: 'look',
        say: '적은 것으로 만든 제목입니다. 마음에 안 들면 여기서 바로 고치세요.',
      },
      {
        id: 'body', at: '#gmBody', title: '본문을 읽어 보세요', do: 'look', when: (d) => !d.nodes('#gmBody')[0]?.readOnly,
        say: '날짜와 금액, 사유를 눈으로 확인하세요. 여기서 고친 글은 앞 탭의 칸을 바꿔도 그대로 남습니다.',
      },
      {
        id: 'view', at: '#gmBody', title: '들어갈 내용을 확인하세요', do: 'look', when: (d) => !!d.nodes('#gmBody')[0]?.readOnly,
        say: '이 양식은 칸이 정해져 있어 여기서는 볼 수만 있습니다. 틀린 곳은 앞의 두 탭에서 고치세요.',
      },
      {
        id: 'files', at: 'label.gm-drop[for="gmFile"]', title: '첨부할 문서가 있으면 넣으세요', do: 'drop', fold: true, optional: true,
        say: '아직 넣은 파일이 없어 첨부 없이 써집니다. 나중에 공문 창에서 직접 붙여도 됩니다.', when: (d) => d.nodes('#gmSavePdf')[0]?.classList.contains('hidden') === true,
      },
      {
        id: 'setting', at: '#gmSetBox > summary', title: '전결권자와 문서번호를 확인하세요', do: 'look',
        say: '종류와 금액에 맞게 정해져 있어 보통은 그대로 둡니다. 바꿀 것이 있으면 눌러서 펼치세요.',
      },
      {
        id: 'write', at: '#gmWrite', title: '‘공문 작성’을 누르세요', do: 'click', when: (d) => d.enabled('#gmWrite'),
        say: '뒤 탭에 새 공문 창을 열어 제목·본문·결재선·첨부를 채웁니다. 확인과 상신은 그 창에서 직접 합니다.', care: '전자결재에 ‘문서작성중’인 공문이 실제로 만들어집니다.',
      },
    ],
    qa: [
      { q: '누르면 바로 상신되나요?', a: '아니요, 새 공문 창에 채워 넣기만 합니다. 창을 열어 확인한 뒤 임시저장이나 상신을 직접 누르세요.' },
      { q: '본문을 고쳤는데 칸을 또 바꿨어요', a: '직접 고친 글은 칸을 바꿔도 그대로 둡니다. ‘양식으로 다시 만들기’를 누르면 지금 칸의 값으로 새로 만듭니다.' },
      { q: '결재선의 사람은 어디서 바꾸나요?', a: '부서장·소장·본부장은 아래 ‘공문 설정’에서, 합의자는 과제의 책임자에서 옵니다. 거기서 고치면 다음 공문에도 쓰입니다.' },
    ],
  },
];

/* ------------------------------------------------------------ 두 장면만 쓰는 눈 */

/** 쓰지 못한 까닭 옆의 단추 가운데 아직 채우지 않은 것 — 붉은 글은 칸을 채워도 다시 쓸 때까지 남는다. */
function toFill(d) {
  const filled = {
    'preset:me': () => !!d.nodes('#myName')[0]?.value.trim(),
    'preset:setup': () => !!d.nodes('#gmDept')[0]?.value.trim() && !!d.nodes('#gmHead')[0]?.value.trim(),
    'preset:project': () => d.on('#gmPick .gm-pick'),
    'input:title': () => !!d.nodes('#gmTitle')[0]?.value.trim(),
    'input:body': () => !!d.nodes('#gmBody')[0]?.value.trim(),
    'input:attach': () => d.nodes('#gmSavePdf')[0]?.classList.contains('hidden') === false,
  };
  return d.nodes('#gmWriteState .jump').filter((n) => !filled[n.dataset.jump]?.());
}

/** 에이전트와 주고받은 마지막 말 — 그것이 맞을 때만. */
function lastSay(d, at) {
  const last = d.nodes('#gmAgentLog li.gm-say').at(-1);
  return last?.matches(at) ? last : null;
}
