// 공문 탭의 안내(자문은 consult.js) — 갈래 고르기 · 과제 · 문서 넣기 · 쓰는 중과 쓴 뒤 · 검색 · 양식 · 이력 · 국제표준 · 설정. 초안을 채우는 것은 gmdraft.js 에 있고 여기서 끼운다.
// 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// 차례: 화면을 덮거나 바꾸는 것(양식 · 검색) → 아래에 펴 둔 칸(공문 이력 · 국제표준 · 공문 설정) → 쓰는 중 · 쓴 뒤 · 찍을 곳 고르기 · 읽는 중 → 초안(gmdraft.js) → 새 공문 쓰기(바탕).
// 아래의 칸은 펴 둔 채 초안을 쓸 수 있다 — 마지막으로 만진 곳이 그 안일 때만 그 칸의 안내다(working).

import draft from './gmdraft.js';

/* ------------------------------------------------------------ 화면 읽기 */

/** 초안이 서 있는가 — 작업 카드는 초안이 없으면 숨는다. */
const hasDraft = (d) => d.shown('#gmWorkspace');
/** 서 있는 초안에 그것이 있는가 — 보지 않는 탭이나 접은 카드 안이어도 센다. */
const inDraft = (d, at) => hasDraft(d) && d.nodes(at).length > 0;
/** 지금 고른 초안 카드의 이름표. */
const card = (d) => d.nodes('#gmDraftCards [data-dc="pick"][aria-pressed="true"]')[0]?.dataset.key || '';
/** 그 칸을 펴 두고 그 안을 만지고 있는가. */
const working = (d, box) => d.open(box) && d.last(box);
/** 고른 갈래인가. */
const isKind = (d, kind) => d.on(`#gmKinds .gm-kind[data-kind="${kind}"]`);
/** 이력에서 ‘구매의뢰’를 눌러 의뢰 초안이 섰는가 — 이력 칸은 펴진 채이지만 할 일은 초안에 있다. */
const ordered = (d) => d.last('[data-act="order"]') && isKind(d, 'order') && hasDraft(d);
/** Claude가 이어져 있어 문서를 읽을 수 있는가. */
const canRead = (d) => !d.nodes('#gmIntake.off').length;
/** 이 화면에서 일을 시작했는가 — 갈래는 마지막에 쓰던 것이 늘 눌려 있어 고른 상태로는 알 수 없다. */
const started = (d) => ['#gmKinds', '#gmProjBar', '#gmDraftCards', '#gmEvidence'].some((box) => d.last(box));
/** 설정의 내 이름 — 설정 화면이 닫혀 있어도 읽는다. */
const named = (d) => !!d.nodes('#myName')[0]?.value.trim();
/** 문서함을 읽는 중인가 — 그동안 단추가 잠긴다. */
const reading = (d, button) => d.shown(button) && !d.enabled(button);

/** 검색이 문서함을 읽는 동안 — 말을 적기 전과 적은 뒤에 하나씩 둔다. 읽는 동안 말을 적으면 앞의 것은 지나친 것이 되기 때문이다. */
const searching = (id, typed) => ({
  id, at: '#gmSearchState', title: '문서함을 읽는 동안 기다리세요', do: 'look', done: () => false,
  say: '함을 하나씩 차례로 읽습니다. 다 읽으면 아래에 줄이 나옵니다.',
  when: (d) => reading(d, '#gmSearchGo') && d.filled('#gmSearchText') === typed,
});
/** 이 기간에 찾은 것이 없는가 — 다시 읽는 동안에는 앞의 결과가 그대로 서 있어 치지 않는다. */
const nothing = (d) => !reading(d, '#gmSearchGo') && d.says('#gmSearchList .gm-hist-empty', /없습니다/);

/** 상태 줄에 그 글자로 서지 않는 말 — 군더더기와, 다른 말로 바뀌어 서는 방향·기간(저번달 → 지난달). */
const LOOSE = /^(공문|문서|찾.*|검색.*|보여.*|알려.*|주세요|해줘|중에.*|가운데|관련.*|관한|대한|목록|리스트|내역|이력|있.*|어떤|어느|전부|전체|모두|모든|나온|그리고|내[가게]|나한테|수신|접수|참조.*|미결.*|들어온|결재.*|발송|기안.*|상신.*|올린|작성.*|금년|지난해?|이번|저번.*|전월|[당금]월|요즘|\d년.*)$/;
/**
 * 찾기를 누르거나 Enter를 쳐서 적은 말로 이미 찾았는가 — 상태 줄에 받은·보낸, 기간, 따옴표로 묶은 낱말이 선다. 적은 말이 다 거기 있고 거기 있는 낱말이 다 적은 말에
 * 있어야 한다. 하나라도 어긋나면 앞서 찾은 뒤에 말을 고쳐 적기만 한 것이다. 낱말은 조사와 끝에 붙은 ‘공문’을 떼고 견준다(출장공문을 → 출장).
 */
const searched = (d) => {
  const bare = (text) => text.replace(/\s+/g, '').toLowerCase();
  const state = bare(d.text('#gmSearchState'));
  const said = d.value('#gmSearchText');
  const stem = (word) => word.replace(/(공문|문서|관련)?(에서|으로|을|를|은|는|이|가|과|와|도|만|로)?$/, '');
  return said.split(/[\s,.;:/·'"()[\]!?~]+/).filter((word) => word.length > 1 && !LOOSE.test(word)).every((word) => [word, stem(word)].some((w) => state.includes(bare(w))))
    && (state.match(/'[^']+'/g) || []).every((word) => bare(said).includes(word.slice(1, -1)));
};

/** 표준명을 적어 주어야 하는 줄 — 적고 있는 줄, 아니면 첫 줄. */
const lost = (d) => {
  const rows = d.nodes('#gmStdList .gm-std-item').filter((row) => row.querySelector('[data-fix]'));
  return rows.find((row) => row.contains(d.doc.activeElement)) || rows[0] || null;
};
const lostCell = (d, at) => lost(d)?.querySelector(at) || null;
/** 넣은 것 가운데 올릴 것이 있는가 — PDF도 ZIP도 아닌 것은 ‘건너뜀’으로 남기만 한다. */
const tookStd = (d) => d.nodes('#gmStdList .gm-std-item').some((row) => !/건너뜀/.test(row.querySelector('.gm-hist-st')?.textContent || ''));
/** 게시판에 올라갔거나(올림 · 이미 있음) 올라갔는지 모르는(확인 못 함) 줄이 있는가 — 다시 할 줄에는 단추가 있다. */
const settledStd = (d) => d.nodes('#gmStdList .st-done, #gmStdList .st-back').some((row) => !row.querySelector('[data-go]'));

/** 공문 설정에 적는 과제 줄(R&D 탭이 비었을 때) — 적고 있는 줄, 아니면 과제명이나 책임자가 빈 첫 줄. */
const projRow = (d) => {
  const rows = d.nodes('#gmProjList .gm-proj-row[data-i]');
  const empty = (row) => ['[data-k="name"]', '[data-k="lead"]'].some((at) => !row.querySelector(at)?.value.trim());
  return rows.find((row) => row.contains(d.doc.activeElement)) || rows.find(empty) || rows[0] || null;
};
const projCell = (d, at) => projRow(d)?.querySelector(at) || null;
const projFull = (d, at) => !!projCell(d, at)?.value.trim();

/* ------------------------------------------------------------ 오가는 길 */

/** 양식은 펴면 화면을 덮는다 — 다른 곳으로 가려면 먼저 나간다. */
const LEAVE_FORM = {
  id: 'form', at: '#gmTplExit', title: '양식에서 먼저 나가세요', do: 'click',
  say: '맨 위 줄 오른쪽 끝의 ✕ 아이콘입니다. 고친 것은 이미 저장되어 있습니다.', done: (d) => !d.open('#gmTplBox'),
};
/** 검색을 보는 동안에는 쓰는 쪽의 칸이 모두 숨는다. */
const LEAVE_SEARCH = {
  id: 'back', at: '#gmKinds .gm-kind-row', title: '공문 종류를 하나 누르세요', do: 'choose', among: '.gm-kind:not([data-kind="agent"])',
  say: '검색에서 나오면 아래에 접힌 칸들이 다시 보입니다.', done: (d) => !d.shown('#gmSearch'),
};
/** 아래에 접힌 칸까지 — 양식·검색에서 나와 그 칸을 편다. */
const toBox = (box, title, say) => [LEAVE_FORM, LEAVE_SEARCH, { id: 'open', at: `${box} > summary`, title, say, do: 'click', done: (d) => d.open(box) }];

/** 쓴 뒤의 형편은 ‘공문’ 탭에 있다 — 다른 탭으로 가거나 접을 때마다 다시 가리킨다. */
const DOC_TAB = {
  id: 'tab', at: '#gmViewDoc', title: '‘공문’ 탭을 누르세요', do: 'click', when: (d) => !d.shown('#gmDoc'), done: () => false,
  say: '공문을 어디까지 썼는지와 다음에 누를 단추가 그 탭에 있습니다.',
};
/** 쓰기가 붉은 글로 끝났을 때 그 글 — 보지 않는 탭에 있어도 읽는다. */
const wrote = (d) => d.nodes('#gmWriteState.bad')[0]?.textContent || '';
/** 새 공문 창이 열리지 않아 아무것도 넣지 못하고 끝났는가. */
const noWindow = (d) => wrote(d).includes('새 공문 창');

/** 의뢰 초안을 새로 만들면 지금 고른 의뢰 초안의 자리에 덮어쓴다. */
const OVERWRITES = '쓰던 의뢰 초안이 있으면 그 내용은 지워지고 되돌릴 수 없습니다.';
/** ‘완료’는 되묻지 않고 비운다. */
const EMPTIES = '비운 초안과 파일은 되돌릴 수 없습니다.';

/* ------------------------------------------------------------ 문서 넣기 */

const HOW = '끌어다 놓거나 눌러서 고릅니다. 복사한 글이나 그림은 붙여 넣어도 됩니다.';
/** 갈래마다 넣을 문서가 다르다 — 고른 갈래의 단계 하나만 선다. */
const docs = (id, kinds, title, say) => ({
  id, at: 'label.gm-drop[for="gmFile"]', title, say, do: 'drop', fold: true, when: (d) => kinds.some((kind) => isKind(d, kind)) && canRead(d), done: hasDraft,
});

export default [
  /* ---------------------------------------------------------- 양식 — 펴면 화면을 덮는다 */
  {
    id: 'gongmun.template', mode: 'gongmun', title: '공문 양식',
    about: '이 종류의 공문에 들어갈 제목과 본문의 틀을 고치는 곳입니다. 고친 틀은 다음 공문에도 그대로 쓰입니다.',
    when: (d) => d.open('#gmTplBox'),
    enter: [
      LEAVE_SEARCH,
      { id: 'open', at: '#gmTplBox > summary', title: '‘양식’을 누르세요', say: '아래에 접혀 있습니다. 누르면 화면 전체에 열립니다.', do: 'click', done: (d) => d.open('#gmTplBox') },
    ],
    can: [
      { label: '새 양식 만들기', at: '#gmTplAdd', say: '맨 위 고르는 칸 옆의 ＋ 아이콘입니다. 지금 보이는 틀을 복사해 내 양식이 하나 생깁니다.' },
      { label: '처음 틀로 돌아가기', at: '#gmTplPick', do: 'select', when: (d) => d.filled('#gmTplPick'), say: '‘기본’을 고르면 처음 틀로 씁니다. 내 양식은 목록에 그대로 남습니다.' },
      { label: '전자결재 양식 바꾸기', at: '#gmTplForm', do: 'select', say: '이 공문이 들어갈 전자결재 양식입니다. 맞게 골라져 있으니 보통은 그대로 둡니다.' },
      { label: '내 양식 지우기', at: '#gmTplDel', say: '휴지통 아이콘을 누르면 붉어지고, 3초 안에 한 번 더 누르면 지워집니다.', care: '지운 양식은 되돌릴 수 없습니다.' },
    ],
    steps: [
      {
        id: 'sure', at: '#gmTplDel.armed', title: '한 번 더 누르면 지워집니다', do: 'click', done: () => false,
        say: '그만두려면 3초만 기다리세요. 붉은 휴지통이 원래대로 돌아옵니다.',
        care: '지운 양식은 되돌릴 수 없습니다.',
      },
      {
        id: 'pick', at: '#gmTplPick', title: '쓸 양식을 고르세요', do: 'select', optional: true,
        say: '내 양식을 만들어 두었습니다. ‘기본’과 내 양식 가운데 고른 것으로 공문을 씁니다.',
        when: (d) => d.nodes('#gmTplPick option').length > 1,
        done: (d) => d.filled('#gmTplPick') || d.last('#gmTplPick'),
      },
      {
        id: 'form', at: ['#gmTplFormId', '#gmTplForm'], title: '전자결재 양식을 정하세요', do: 'select',
        say: '목록에서 고르거나, 목록에 없으면 양식 ID를 적습니다.',
        done: (d) => d.filled('#gmTplForm') || d.filled('#gmTplFormId'),
      },
      {
        id: 'name', at: '#gmTplName', title: '양식 이름을 적으세요', do: 'type', eg: '시험 장비 구매',
        say: '내 양식을 고르는 목록에 이 이름으로 보입니다.',
        done: (d) => d.filled('#gmTplName'),
      },
      {
        id: 'title', at: '#gmTplTitle', title: '제목 틀을 고치세요', do: 'type', optional: true,
        say: '{ } 로 묶인 이름은 공문을 쓸 때 초안의 값으로 바뀝니다. 그 밖의 글자를 고치면 됩니다.',
        done: (d) => d.last('#gmTplTitle'),
      },
      {
        id: 'body', at: '#gmTplBody', title: '본문 틀을 고치세요', do: 'type', optional: true,
        say: '‘기본’을 고치면 기본은 그대로 두고 내 양식이 새로 생깁니다. 고치는 대로 저장됩니다.',
        done: (d) => d.last('#gmTplBody'),
      },
      {
        id: 'names', at: '#gmVars', title: '틀에 넣을 이름을 누르세요', do: 'choose', among: '.gm-var[data-ins]', optional: true,
        say: '커서가 있던 자리에 들어갑니다. 무엇으로 바뀌는지는 이름 위에 마우스를 올리면 나옵니다.',
      },
      {
        id: 'view', at: '#gmTplView', title: '‘미리보기’로 확인하세요', do: 'click',
        say: '쓰던 초안의 값으로 채워 보여 줍니다. 붉은 [ ] 는 비어 있는 칸이고, 쓰던 초안이 없으면 모두 비어 보입니다.',
        when: (d) => !d.on('#gmTplView'),
      },
      {
        id: 'more', at: '#gmTplEdit', title: '더 고치려면 ‘본문 틀’을 누르세요', do: 'click', optional: true,
        say: '틀을 고치는 화면으로 돌아갑니다.',
        when: (d) => d.on('#gmTplView'),
      },
      {
        id: 'exit', at: '#gmTplExit', title: '다 고쳤으면 나가세요', do: 'click',
        say: '맨 위 줄 오른쪽 끝의 ✕ 아이콘입니다. Esc를 눌러도 나갑니다. 따로 저장할 것은 없습니다.',
      },
    ],
    qa: [
      { q: '고친 양식이 저장되었나요?', a: '저장 단추는 없습니다. 고치는 대로 저장되고, 이 종류의 공문을 쓸 때 바로 그 틀로 씁니다.' },
      { q: '‘기본’을 고치면 어떻게 되나요?', a: '기본은 그대로 남고, 고친 글로 내 양식이 하나 생겨 그것을 씁니다. 다시 ‘기본’을 고르면 처음 틀로 돌아갑니다.' },
      { q: '이미 쓰던 초안의 글도 바뀌나요?', a: '제목이나 본문을 직접 고친 초안은 고친 글이 그대로 남습니다. 손대지 않은 초안은 새 틀로 다시 만들어집니다.' },
    ],
  },

  /* ---------------------------------------------------------- 검색 — 갈래 줄 맨 끝 */
  {
    id: 'gongmun.search', mode: 'gongmun', title: '공문 찾기',
    about: '받은 공문과 보낸 공문을 말로 적어 제목으로 찾습니다. 찾은 것은 e-Class에서 바로 열 수 있습니다.',
    when: (d) => d.shown('#gmSearch'),
    enter: [
      LEAVE_FORM,
      { id: 'agent', at: '#gmKinds [data-kind="agent"]', title: '‘검색’을 누르세요', say: '공문 종류 줄의 맨 끝에 있습니다. 누르면 문서함부터 읽습니다.', do: 'click', done: (d) => d.shown('#gmSearch') },
    ],
    can: [
      { label: '받은 공문 보기', at: '#gmSearchDir [data-dir="in"]', say: '내게 결재나 참조로 온 공문입니다. 누르면 바로 읽습니다.' },
      { label: '보낸 공문 보기', at: '#gmSearchDir [data-dir="out"]', say: '내가 올린 공문입니다. 임시저장한 것도 나옵니다.' },
      { label: '기간 바꾸기', at: '#gmSearchSpan', do: 'choose', say: '올린 날을 기준으로 봅니다. 넓히면 그만큼 다시 읽습니다.' },
      { label: '새 공문 쓰기', go: 'gongmun.home' },
    ],
    steps: [
      searching('wait', false),
      {
        id: 'error', at: '#gmSearchNote.bad', title: '읽지 못한 까닭을 보세요', do: 'look',
        say: '대개 e-Class 로그인이 풀린 것입니다. e-Class를 열어 로그인하고 오세요.',
      },
      {
        id: 'retry', at: '#gmSearchGo', title: '로그인한 뒤 ‘찾기’를 누르세요', do: 'click', done: () => false,
        say: '아직 문서함을 읽지 못했습니다. 누르면 처음부터 다시 읽습니다.',
        when: (d) => d.shown('#gmSearchNote.bad') && !reading(d, '#gmSearchGo'),
      },
      {
        id: 'text', at: '#gmSearchText', title: '찾을 공문을 말로 적으세요', do: 'type', eg: '지난달 받은 출장 공문', optional: true,
        say: '받은 것인지 보낸 것인지, 언제쯤인지, 제목에 있을 낱말을 섞어 적으면 됩니다.',
        done: (d) => d.filled('#gmSearchText'),
      },
      {
        id: 'go', at: '#gmSearchGo', title: '‘찾기’를 누르세요', do: 'click',
        say: '적은 말을 기간과 제목의 낱말로 풀어 문서함을 다시 읽습니다.',
        when: (d) => d.filled('#gmSearchText') && !reading(d, '#gmSearchGo'),
        done: (d) => !d.last('#gmSearchText') || searched(d),
      },
      searching('again', true),
      {
        id: 'wider', at: '#gmSearchSpan', title: '없으면 기간을 넓혀 보세요', do: 'choose', among: '[data-span]:not(.active)',
        say: '이 기간에는 그런 공문이 없습니다. 기간을 넓히거나 적은 말을 줄여 다시 찾으세요.',
        when: nothing,
        done: (d) => d.on('#gmSearchSpan [data-span="y2"]'),
      },
      {
        id: 'other', at: '#gmSearchDir', title: '받은 공문과 보낸 공문을 바꿔 보세요', do: 'choose', among: '[data-dir]:not(.active)', optional: true,
        say: '한쪽에 없으면 다른 쪽 문서함에 있을 수 있습니다.',
        when: nothing,
      },
      {
        id: 'row', at: '#gmSearchList .gm-hist-item .gm-hist-head', title: '볼 공문을 누르세요', do: 'click',
        say: '문서번호와 기안자, 기안일이 펼쳐집니다. 줄 앞에는 결재 상태가 적혀 있습니다.',
        done: (d) => d.shown('#gmSearchList .gm-hist-item.open'),
      },
      {
        id: 'open', at: '#gmSearchList .gm-hist-item.open [data-act="open"]', title: '‘eclass 에서 열기’를 누르세요', do: 'click', optional: true,
        say: '그 공문이 새 탭에 열립니다. e-Class에 로그인되어 있어야 합니다.',
      },
    ],
    qa: [
      { q: '본문에 있는 말로도 찾나요?', a: '아니요, 제목만 봅니다. 제목에 있을 만한 짧은 낱말로 적어 보세요.' },
      { q: '기간은 어떻게 적나요?', a: '‘지난달’, ‘올해’, 2025년 9월처럼 말로 적으면 됩니다. 적지 않으면 아래에서 고른 기간으로 찾습니다.' },
    ],
  },

  /* ---------------------------------------------------------- 공문 이력 */
  {
    id: 'gongmun.history', mode: 'gongmun', title: '공문 이력',
    about: '내가 올린 공문을 e-Class에서 읽어 결재가 어디까지 갔는지 보여 줍니다. 고른 종류의 것만 먼저 보입니다.',
    when: (d) => working(d, '#gmHistBox') && !ordered(d),
    enter: toBox('#gmHistBox', '‘공문 이력’을 펼치세요', '아래에 접혀 있습니다. 펴면 e-Class에서 저절로 읽어 옵니다.'),
    can: [
      { label: '모든 종류 보기', at: '#gmHistAll', say: '고른 종류만이 아니라 내가 올린 공문이 모두 나옵니다.' },
      { label: '예전 것까지 보기', at: '#gmHistSpan', do: 'choose', say: '처음에는 최근 3개월만 봅니다. 넓히면 그만큼 다시 읽습니다.' },
      { label: '결재 상태 새로 읽기', at: '#gmHistRefresh', say: '방금 올렸거나 결재된 것이 안 보이면 누르세요.' },
      { label: '받은 공문 찾기', go: 'gongmun.search' },
      { label: '새 공문 쓰기', go: 'gongmun.home' },
    ],
    steps: [
      {
        id: 'sure', at: '#gmHistList [data-act="del"].armed', title: '한 번 더 누르면 지워집니다', do: 'click', done: () => false,
        say: '그만두려면 3초만 기다리세요. 붉은 ‘삭제’가 원래대로 돌아옵니다.',
        care: 'e-Class 임시보관함에서 실제로 지워집니다.',
      },
      {
        id: 'deleting', at: '#gmHistList [data-act="del"]:disabled', title: '지우는 동안 기다리세요', do: 'look', done: () => false,
        say: 'e-Class 임시보관함에서 지운 뒤 다시 읽어 확인합니다. 끝나면 이 줄이 사라집니다.',
      },
      {
        id: 'prior', at: '#gmStatus', title: '품의를 읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '품목과 금액, 견적서를 e-Class에서 가져옵니다. 다 읽으면 위에 의뢰 초안이 열립니다.',
        when: (d) => d.last('[data-act="order"]') && d.says('#gmStatus', /선행 품의.*읽는 중/),
      },
      {
        id: 'wait', at: '#gmHistState', title: '읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '완료·상신·반려·임시보관함을 차례로 읽습니다. 그동안 위에서 공문을 써도 됩니다.',
        when: (d) => reading(d, '#gmHistRefresh'),
      },
      {
        id: 'login', at: '#gmHistNote a[data-act="login"]', title: 'e-Class에 로그인하세요', do: 'click', done: () => false,
        say: '로그인이 풀려 읽지 못했습니다. 누르면 로그인 탭이 열리고, 로그인을 마치면 저절로 다시 읽습니다.',
        when: (d) => d.shown('#gmHistNote a[data-act="login"]'),
      },
      {
        id: 'error', at: '#gmHistRefresh', title: '까닭을 보고 ‘새로고침’을 누르세요', do: 'click', done: () => false,
        say: '읽지 못한 까닭이 바로 아래에 붉게 적혀 있습니다. 잠시 뒤 다시 누르면 대개 읽힙니다.',
        when: (d) => d.shown('#gmHistNote.bad'),
      },
      {
        id: 'part', at: '#gmHistRefresh', title: '다 읽지 못했으면 ‘새로고침’을 누르세요', do: 'click', optional: true, done: () => false,
        say: '못 읽은 것이 바로 아래에 적혀 있습니다. e-Class에서 전자결재를 한 번 연 뒤 누르면 대개 다시 읽힙니다.',
        when: (d) => d.shown('#gmHistNote:not(.bad)') && !reading(d, '#gmHistRefresh'),
      },
      {
        id: 'all', at: '#gmHistAll', title: '‘전체’를 누르세요', do: 'click',
        say: '이 기간에는 고른 종류의 공문이 없습니다. 누르면 다른 종류까지 모두 보입니다.',
        when: (d) => d.says('#gmHistList .gm-hist-empty', /없습니다/),
        done: (d) => d.on('#gmHistAll'),
      },
      {
        id: 'wider', at: '#gmHistSpan', title: '더 예전 것까지 넓혀 보세요', do: 'choose', among: '[data-span]:not(.active)',
        say: '이 기간에는 보일 공문이 없습니다. ‘올해’, ‘1y’, ‘2y’로 갈수록 더 예전 것까지 봅니다.',
        when: (d) => d.says('#gmHistList .gm-hist-empty', /없습니다/),
        done: (d) => d.on('#gmHistSpan [data-span="y2"]'),
      },
      {
        id: 'row', at: '#gmHistList .gm-hist-item .gm-hist-head', title: '볼 공문을 누르세요', do: 'click',
        say: '줄 앞의 글자가 결재 상태입니다. 누르면 문서번호와 그 공문으로 할 수 있는 일이 나옵니다.',
        done: (d) => d.shown('#gmHistList .gm-hist-item.open'),
      },
      {
        id: 'open', at: '#gmHistList .gm-hist-item.open [data-act="open"]', title: '‘eclass 에서 열기’를 누르세요', do: 'click', optional: true,
        say: '그 공문이 새 탭에 열립니다. 임시보관한 것이면 거기서 마저 고쳐 상신할 수 있습니다.',
      },
      {
        id: 'order', at: '#gmHistList .gm-hist-item.open:is(.st-done, .st-going) [data-act="order"]', title: '‘구매의뢰’로 이어 쓰세요', do: 'click', optional: true,
        say: '이 품의의 품목·금액·구매처와 견적서로 총무팀에 보낼 구매요청서 초안을 만듭니다.', care: OVERWRITES,
      },
      {
        id: 'del', at: '#gmHistList .gm-hist-item.open [data-act="del"]:enabled:not(.armed)', title: '안 쓸 것이면 ‘삭제’를 두 번 누르세요', do: 'click', optional: true,
        say: '한 번 누르면 붉어지고, 3초 안에 한 번 더 누르면 지워집니다. 상신하지 않은 공문에만 있습니다.',
        care: 'e-Class 임시보관함에서 실제로 지워집니다.',
      },
    ],
    qa: [
      { q: '방금 쓴 공문이 안 보여요', a: '‘새로고침’을 누르면 다시 읽고, 그래도 없으면 ‘전체’를 눌러 보세요. 줄 앞이 ‘문서작성중’이면 공문 창에서 아직 임시저장하지 않은 것입니다.' },
      { q: '올린 공문을 여기서 취소할 수 있나요?', a: '여기서는 보기와, 상신하지 않은 공문을 지우는 것만 됩니다. 이미 올린 공문은 ‘eclass 에서 열기’로 열어 전자결재에서 처리하세요.' },
      { q: '받은 공문은 어디서 보나요?', a: '공문 종류 줄의 맨 끝에 있는 ‘검색’에서 봅니다. 여기에는 내가 올린 공문만 나옵니다.' },
    ],
  },

  /* ---------------------------------------------------------- 국제표준 업로드 */
  {
    id: 'gongmun.standard', mode: 'gongmun', title: '국제표준 업로드',
    about: '국제표준 PDF를 넣으면 표지를 읽어 e-Class의 Standard Documents 게시판에 하나씩 글로 올립니다.',
    when: (d) => working(d, '#gmStdBox'),
    enter: toBox('#gmStdBox', '‘국제표준 업로드’를 펼치세요', '공문 이력 아래에 접혀 있습니다.'),
    can: [
      { label: '작성자 이름 바꾸기', at: '#gmStdWriter', do: 'choose', say: '글의 작성자를 부서 이름으로 보일지 내 이름으로 보일지 고릅니다. 고른 대로 기억합니다.' },
      { label: '게시판 열기', at: '#gmStdOpen', say: '작성자 줄 오른쪽 끝의 화살표 아이콘입니다. 게시판이 새 탭에 열립니다.' },
      { label: '끝난 줄 지우기', at: '#gmStdClear', say: '이 목록에서만 사라지고 게시판의 글은 그대로 있습니다. 아직 올리지 못한 줄도 함께 사라집니다.' },
      { label: '새 공문 쓰기', go: 'gongmun.home' },
    ],
    steps: [
      {
        id: 'writer', at: '#gmStdWriter', title: '작성자로 보일 이름을 고르세요', do: 'choose', among: '[data-writer]', optional: true,
        say: '파일을 넣으면 바로 올라가니 먼저 정하세요. 보통은 ‘부서’로 둡니다.',
        when: (d) => !d.shown('#gmStdList .gm-std-item'),
      },
      {
        id: 'drop', at: 'label.gm-drop[for="gmStdFile"]', title: '표준 PDF나 ZIP을 넣으세요', do: 'drop',
        say: '여러 개를 한꺼번에 넣어도 됩니다. 표지에서 표준번호와 이름을 읽고, ZIP은 풀어서 하나씩 올립니다.',
        care: '넣는 즉시 게시판에 글이 실제로 올라갑니다.',
        done: tookStd,
      },
      {
        id: 'number', at: (d) => lostCell(d, '[data-fix="designation"]'), title: '표준번호를 적으세요', do: 'type', eg: 'IEC 00000:2024',
        say: '표지에서 읽지 못했습니다. 표지에 적힌 대로 발행 연도까지 적습니다.',
        done: (d) => !!lostCell(d, '[data-fix="designation"]')?.value.trim(),
      },
      {
        id: 'name', at: (d) => lostCell(d, '[data-fix="title"]'), title: '표준명을 영문으로 적으세요', do: 'type', eg: 'Test methods for sample equipment',
        say: '게시판 글의 제목에 표준번호와 함께 들어갑니다.',
        done: (d) => !!lostCell(d, '[data-fix="title"]')?.value.trim(),
      },
      {
        id: 'post', at: (d) => lostCell(d, '[data-go]'), title: '‘올리기’를 누르세요', do: 'click', done: () => false,
        say: '적은 번호와 이름이 그대로 글의 제목이 됩니다. 틀린 글자가 없는지 보고 누르세요.',
        care: '게시판에 글이 실제로 올라갑니다.',
      },
      {
        id: 'again', at: '#gmStdList .st-back .ghost[data-go]', title: '까닭을 보고 ‘다시’를 누르세요', do: 'click', done: () => false,
        say: '올리지 못한 까닭이 그 줄에 적혀 있습니다. 로그인이 풀렸으면 e-Class에 로그인한 뒤 누르세요.',
        care: '게시판에 글이 실제로 올라갑니다.',
      },
      {
        id: 'wait', at: '#gmStdList', title: '다 올라갈 때까지 기다리세요', do: 'look', done: () => false,
        say: '줄마다 어디까지 했는지 나옵니다. 이 패널을 닫으면 남은 파일은 올라가지 않습니다.',
        when: (d) => d.shown('#gmStdIntake[aria-busy="true"]'),
      },
      {
        id: 'check', at: '#gmStdOpen', title: '게시판에서 글을 확인하세요', do: 'click', optional: true,
        say: '작성자 줄 오른쪽 끝의 화살표 아이콘입니다. 줄에 있는 #번호를 누르면 그 글이 바로 열립니다.',
        when: settledStd,
      },
    ],
    qa: [
      { q: '이미 있는 표준을 또 넣으면요?', a: '올리지 않고 ‘이미 있음’으로 표시한 뒤 있는 글의 번호를 보여 줍니다. 번호를 누르면 그 글이 열립니다.' },
      { q: '어떤 파일을 넣을 수 있나요?', a: 'PDF와 ZIP만 올립니다. ZIP 안의 PDF는 하나씩 따로 올라가고, 그 밖의 파일은 ‘건너뜀’으로 나옵니다.' },
      { q: '표준번호를 잘못 적었는데 칸이 없어요', a: '올리기 전이면 ‘지우기’로 목록을 비우고 그 파일을 다시 넣어 적으세요. 이미 올라간 글은 이 패널에서 고칠 수 없으니, 줄의 #번호를 눌러 게시판에서 처리하세요.' },
    ],
  },

  /* ---------------------------------------------------------- 공문 설정 */
  {
    id: 'gongmun.preset', mode: 'gongmun', title: '공문 설정',
    about: '모든 공문에 똑같이 들어가는 부서와 결재자를 한 번 적어 두는 곳입니다. 적는 대로 저장됩니다.',
    when: (d) => working(d, '#gmPresetBox'),
    enter: toBox('#gmPresetBox', '‘공문 설정’을 펼치세요', '맨 아래에 접혀 있습니다. 접힌 줄에 지금 부서장 이름이 보입니다.'),
    can: [
      { label: '부서장 바꾸기', at: '#gmHead', do: 'type', say: '이름만 고치면 쓰던 초안과 다음 공문의 결재선에 새 이름이 섭니다.' },
      { label: '과제 더하기', at: '#gmProjAdd', say: 'R&D 탭에 과제가 있으면 그 탭으로 가고, 하나도 없으면 여기에 적는 칸이 생깁니다.' },
      { label: '과제 개요 적기', at: '.gm-proj-linked [data-x="about"]', do: 'type', say: '본문 첫 줄에 들어갈 한 문장입니다. 비우면 과제명으로 저절로 씁니다.' },
      { label: '내 이름 적기', go: 'settings.general' },
      { label: '제목·본문 틀 고치기', go: 'gongmun.template' },
      { label: '새 공문 쓰기', go: 'gongmun.home', when: (d) => !hasDraft(d) },
    ],
    steps: [
      {
        id: 'dept', at: '#gmDept', title: '내 부서를 적으세요', do: 'type', eg: '전력기술팀',
        say: '본문 첫 줄에 그대로 들어가고, 문서번호 코드도 이 이름으로 찾습니다.',
        done: (d) => d.filled('#gmDept'),
      },
      {
        id: 'code', at: '#gmDocNoHint select', title: '목록에서 내 부서를 고르세요', do: 'select', done: () => false,
        say: '부서 이름으로 문서번호 코드를 하나로 정하지 못했습니다. 고르면 위 칸에 코드가 들어갑니다.',
      },
      {
        id: 'wrong', at: '#gmDocNo', title: '문서번호 코드를 다시 보세요', do: 'type', done: () => false,
        say: '적은 코드가 문서설정 창의 목록에 없습니다. 비우면 부서 이름으로 다시 찾습니다.',
        when: (d) => d.shown('#gmDocNoHint.bad'),
      },
      {
        id: 'head', at: '#gmHead', title: '부서장 이름을 적으세요', do: 'type', eg: '홍길동',
        say: '공문의 결재선에 섭니다. 직책 없이 이름만 적습니다.',
        done: (d) => d.filled('#gmHead'),
      },
      {
        id: 'director', at: '#gmDirector', title: '소장 이름을 적으세요', do: 'type', eg: '홍길동', optional: true,
        say: '소장까지 결재받는 공문에만 씁니다. 그런 공문이 없으면 비워 두세요.',
        done: (d) => d.filled('#gmDirector'),
      },
      {
        id: 'chief', at: '#gmChief', title: '본부장 이름을 적으세요', do: 'type', eg: '홍길동', optional: true,
        say: '본부장까지 결재받는 공문에만 씁니다. 그런 공문이 없으면 비워 두세요.',
        done: (d) => d.filled('#gmChief'),
      },
      {
        id: 'project', at: '#gmProjAdd', title: '‘과제 더하기’를 누르세요', do: 'click', optional: true,
        say: '공문에 이을 과제가 아직 없습니다. 여기에 적어도 되고, R&D 탭에 더하면 여기에도 나옵니다.',
        when: (d) => !d.shown('#gmProjList .gm-proj-row'),
      },
      {
        id: 'projName', at: (d) => projCell(d, '[data-k="name"]'), title: '과제명을 적으세요', do: 'type', eg: '차단기 절연 설계 연구',
        say: '전자결재에서 과제를 찾을 때 이 이름을 그대로 씁니다. 띄어쓰기까지 맞춰 주세요.',
        done: (d) => projFull(d, '[data-k="name"]'),
      },
      {
        id: 'projAlias', at: (d) => projCell(d, '[data-k="alias"]'), title: '짧은 별명도 적어 두세요', do: 'type', eg: '차단기 과제', optional: true,
        say: '위의 과제 줄과 교육·출장 공문의 제목에 이 이름이 보입니다.',
        done: (d) => projFull(d, '[data-k="alias"]'),
      },
      {
        id: 'projLead', at: (d) => projCell(d, '[data-k="lead"]'), title: '과제책임자 이름을 적으세요', do: 'type', eg: '홍길동',
        say: '내가 책임자가 아니면 이분이 결재선에 합의자로 섭니다.',
        done: (d) => projFull(d, '[data-k="lead"]'),
      },
      {
        id: 'me', at: '#settingsShortcut', title: '설정에서 내 이름도 적으세요', do: 'click',
        say: '머리의 톱니를 누르고 ‘일반’에서 ‘내 이름’을 적은 뒤 ‘닫기’로 돌아오세요. 비어 있으면 공문을 쓸 수 없습니다.',
        when: (d) => !named(d),
      },
      {
        id: 'back', at: '#gmViewTabs', title: '쓰던 공문으로 돌아가세요', do: 'choose', among: '.gm-view-tab',
        say: '적은 것이 초안에 바로 들어갔습니다. 보던 탭을 누르면 이어서 안내합니다.',
        when: hasDraft,
      },
      {
        id: 'next', at: '#gmKinds .gm-kind-row', title: '이제 쓸 공문을 고르세요', do: 'choose', among: '.gm-kind:not([data-kind="agent"])',
        say: '적은 것은 다음 공문에도 그대로 쓰입니다. 바뀔 때만 고치면 됩니다.',
        when: (d) => !hasDraft(d),
      },
    ],
    qa: [
      { q: '소장과 본부장도 꼭 적어야 하나요?', a: '아니요. 금액이나 공문 종류에 따라 그분들까지 결재받을 때만 씁니다. 필요한 공문이면 결재선 자리에 이름을 넣으라고 붉게 나옵니다.' },
      { q: '참조자는 어디에 적나요?', a: '과제마다 다릅니다. R&D 탭의 ‘참여인력’에서 행정지원 사람을 적고 ‘공문 참조’를 켜면 그 과제의 공문에 들어갑니다.' },
      { q: '문서번호 코드를 모르겠어요', a: '비워 두면 부서 이름으로 찾습니다. 하나로 정하지 못하면 바로 아래에 고르는 목록이 나오니 거기서 내 부서를 고르세요.' },
    ],
  },

  /* ---------------------------------------------------------- 쓰는 중 · 쓴 뒤 — 초안보다 앞 */
  {
    id: 'gongmun.writing', mode: 'gongmun', title: '공문 쓰는 중',
    about: '뒤 탭에 새 공문 창을 열어 제목·본문·결재선·첨부를 넣고 있습니다.',
    // 쓰는 동안에도 다른 초안을 채울 수 있다 — 지금 쓰고 있는 것이 보이는 ‘공문’ 탭에서만 선다.
    when: (d) => d.shown('#gmWriteState.busy'),
    can: [
      { label: '그만 쓰기', at: '#gmDone.danger', say: '남은 일을 멈추고 쓰던 공문 창을 닫습니다. 적어 둔 초안은 그대로 남습니다.', care: 'e-Class에 생긴 ‘문서작성중’ 공문도 지웁니다. 남아 있으면 ‘공문 이력’에서 지우세요.' },
    ],
    steps: [
      {
        id: 'wait', at: '#gmWriteState.busy', title: '다 쓸 때까지 기다리세요', do: 'look', done: () => false,
        say: '지금 무엇을 넣고 있는지 이 줄에 나옵니다. 뒤에 열린 공문 창은 닫지 마세요.',
      },
      {
        id: 'stop', at: '#gmDone.danger', title: '그만두려면 ‘작성 취소’를 누르세요', do: 'click', optional: true,
        say: '쓰던 공문 창을 닫습니다. 적어 둔 초안은 그대로 남아 고쳐서 다시 쓸 수 있습니다.',
        care: 'e-Class에 생긴 ‘문서작성중’ 공문도 지웁니다. 남아 있으면 ‘공문 이력’에서 지우세요.',
      },
    ],
    qa: [
      { q: '쓰는 동안 다른 일을 해도 되나요?', a: '네, 뒤에서 쓰므로 다른 탭을 보셔도 됩니다. 이 패널과 뒤에 열린 공문 창만 닫지 마세요.' },
      { q: '이대로 두면 상신까지 되나요?', a: '아니요. 창에 채워 넣기만 합니다. 다 쓰면 ‘공문 보기’로 창을 열어 확인하고 상신은 직접 하셔야 합니다.' },
    ],
  },
  {
    id: 'gongmun.unopened', mode: 'gongmun', title: '공문 창이 열리지 않았을 때',
    about: '새 공문 창이 끝까지 뜨지 않아 아무것도 넣지 못했습니다. 적어 둔 초안은 그대로 있습니다.',
    when: (d) => inDraft(d, '#gmShowDoc.primary') && noWindow(d),
    key: card,
    steps: [
      DOC_TAB,
      {
        id: 'show', at: '#gmShowDoc.primary', title: '‘공문 보기’로 창부터 확인하세요', do: 'click',
        say: '열다 만 창이 앞으로 나옵니다. 로그인이나 성명을 물으면 마치고 이 패널로 돌아오세요.',
      },
      {
        id: 'again', at: '#gmWrite', title: '‘공문 작성’을 다시 누르세요', do: 'click',
        say: '새 공문 창을 열어 처음부터 넣습니다. 왜 멈췄는지는 단추 아래에 붉게 적혀 있습니다.',
        care: '전자결재에 ‘문서작성중’인 공문이 실제로 만들어집니다.',
      },
    ],
    qa: [
      { q: '왜 창이 열리지 않나요?', a: '대개 전자결재에 로그인되어 있지 않거나 화면이 늦게 뜬 것입니다. e-Class에 로그인한 뒤 ‘공문 작성’을 다시 누르세요.' },
    ],
  },
  {
    id: 'gongmun.closed', mode: 'gongmun', title: '공문 창이 닫혔을 때',
    about: '쓴 공문 창이 닫혀 여기서는 다시 열 수 없습니다. 저장하거나 상신한 공문은 전자결재에 그대로 있습니다.',
    when: (d) => hasDraft(d) && wrote(d).startsWith('공문 창이 닫혔습니다'),
    key: card,
    can: [
      { label: '저장한 공문 열기', go: 'gongmun.history' },
    ],
    steps: [
      DOC_TAB,
      {
        id: 'finish', at: '#gmDone', title: '저장했거나 올렸으면 ‘완료’를 누르세요', do: 'click',
        say: '이 초안과 넣은 파일만 비웁니다. 그 공문은 아래의 ‘공문 이력’에서 열 수 있습니다.', care: EMPTIES,
      },
      {
        id: 'again', at: '#gmWrite', title: '저장하지 않았으면 다시 쓰세요', do: 'click',
        say: '‘공문 작성’을 누르면 새 공문 창을 열어 처음부터 넣습니다.',
        care: '전자결재에 ‘문서작성중’인 공문이 실제로 만들어집니다.',
      },
    ],
    qa: [
      { q: '저장했는지 모르겠어요', a: '‘공문 이력’을 펴고 ‘새로고침’을 누르세요. 그 공문이 임시저장이나 진행 중으로 보이면 저장된 것이고, ‘문서작성중’이면 저장되지 않은 것입니다.' },
    ],
  },
  {
    id: 'gongmun.written', mode: 'gongmun', title: '공문을 쓴 뒤',
    about: '뒤에 연 공문 창에 초안을 옮겨 적었습니다. 그 창을 열어 확인하고 임시저장한 뒤 직접 상신합니다.',
    when: (d) => inDraft(d, '#gmShowDoc.primary'),
    key: card,
    can: [
      { label: '고쳐서 다시 쓰기', at: '#gmWrite', say: '초안을 고친 뒤 누르면 새 공문 창에 처음부터 다시 씁니다. 먼저 쓴 공문은 따로 남으니 안 쓰면 지우세요.', care: '전자결재에 ‘문서작성중’인 공문이 하나 더 생깁니다.' },
      { label: '결재 상태 보기', go: 'gongmun.history' },
      { label: '구매의뢰 이어 쓰기', at: '#gmOrder', say: '이 품의의 품목과 금액으로 총무팀에 보낼 구매요청서 초안을 만듭니다.', care: OVERWRITES },
      { label: '다른 공문 더 쓰기', at: '#gmDraftCards [data-dc="add"]:enabled', say: '이 초안은 카드로 남겨 두고 같은 종류의 새 초안을 시작합니다.' },
    ],
    steps: [
      DOC_TAB,
      {
        id: 'bad', at: '#gmWriteState.bad', title: '빠진 것부터 읽어 보세요', do: 'look',
        say: '붉은 글에 적힌 것은 들어가지 않았습니다. 공문 창에서 직접 채우면 됩니다.',
      },
      {
        id: 'show', at: '#gmShowDoc.primary', title: '‘공문 보기’를 눌러 상신하세요', do: 'click',
        say: '쓴 공문 창이 앞으로 나옵니다. 내용과 첨부를 확인하고 임시저장한 뒤 그 창에서 상신합니다.',
        care: '그 창에서 상신하면 결재가 실제로 올라갑니다.',
      },
      {
        id: 'order', at: '#gmOrder', title: '총무팀에 보낼 의뢰도 쓰세요', do: 'click', optional: true,
        say: '‘구매의뢰 작성’을 누르면 이 품의의 품목과 금액으로 구매요청서 초안을 만듭니다.', care: OVERWRITES,
      },
      {
        id: 'finish', at: '#gmDone', title: '다 올렸으면 ‘완료’를 누르세요', do: 'click',
        say: '이 초안과 넣은 파일을 비웁니다. 열려 있는 공문 창과 e-Class의 공문은 그대로입니다.', care: EMPTIES,
      },
    ],
    qa: [
      { q: '공문 창을 닫아 버렸어요', a: '임시저장했으면 ‘공문 이력’에서 그 공문을 열어 마저 상신하세요. 저장하지 않았으면 ‘공문 작성’을 다시 누르면 됩니다.' },
      { q: '왜 패널에서 바로 상신하지 않나요?', a: '올리기 전에 본문과 결재선을 사람이 꼭 보게 하려는 것입니다. 패널은 창을 채우는 데까지만 합니다.' },
    ],
  },

  /* ---------------------------------------------------------- 찍을 곳 고르기 · 읽는 중 */
  {
    id: 'gongmun.picking', mode: 'gongmun', title: '찍을 부분 고르기',
    about: '왼쪽에 보이는 페이지에서 찍어 넣을 부분을 고르는 중입니다.',
    when: (d) => d.on('#gmCapture [data-pick="part"]'),
    steps: [
      {
        id: 'page', at: '#gmCapture [data-pick="part"]', title: '페이지에서 찍을 곳을 누르세요', do: 'look', done: () => false,
        say: '마우스를 따라 테두리가 서는 칸을 하나 이상 누르고, 페이지 위쪽의 ‘…개 캡처’를 누르세요. 그만두려면 ‘고르기 취소’를 누릅니다.',
      },
    ],
    qa: [
      { q: '테두리가 너무 작거나 커요', a: '키보드의 ↑ 를 누르면 더 큰 칸, ↓ 를 누르면 작은 칸이 됩니다. 이미 고른 칸은 다시 누르면 빠집니다.' },
    ],
  },
  {
    id: 'gongmun.reading', mode: 'gongmun', title: '문서 읽는 중',
    about: '넣은 문서나 찍은 페이지를 Claude가 읽어 공문에 쓸 값을 뽑습니다.',
    // 읽는 동안에도 다른 초안은 쓸 수 있다 — 초안이나 카드·종류를 만졌으면 그 초안의 안내다.
    when: (d) => d.nodes('#gmIntake[aria-busy="true"]').length > 0 && !(hasDraft(d) && ['#gmWorkspace', '#gmDraftCards', '#gmKinds'].some((box) => d.last(box))),
    steps: [
      {
        id: 'crop', at: '#gmStatus', title: '새 창에서 넣을 부분을 고르세요', do: 'look', done: () => false,
        say: '보던 PDF가 새 창에 떠 있습니다. 마우스로 끌어 네모를 그리고 Enter를 치세요. Esc를 누르면 그만둡니다.',
        when: (d) => d.says('#gmStatus', /새 창에서 캡처할 부분/),
      },
      {
        id: 'shoot', at: '#gmStatus', title: '찍는 동안 그 페이지를 그대로 두세요', do: 'look', done: () => false,
        say: '화면을 넘기며 차례로 찍습니다. 다른 브라우저 탭으로 옮기면 엉뚱한 화면이 찍힙니다.',
        when: (d) => d.says('#gmStatus', /캡처하는 중/),
      },
      {
        id: 'wait', at: ['#gmIntake', '#gmEvidence'], title: '문서를 읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '다 읽으면 문서를 넣은 종류에 초안이 열립니다. 쪽수가 많으면 더 걸립니다.',
      },
    ],
    qa: [
      { q: '읽는 동안 다른 공문을 봐도 되나요?', a: '네. 다른 종류로 옮겨도 계속 읽고, 다 읽은 초안은 넣었던 종류에 만들어집니다. 웹페이지를 찍는 동안에만 그대로 두세요.' },
    ],
  },

  /* ---------------------------------------------------------- 초안(gmdraft.js) */
  ...draft,

  /* ---------------------------------------------------------- 바탕 — 종류를 고르고 문서를 넣는다 */
  {
    id: 'gongmun.home', mode: 'gongmun', title: '새 공문 쓰기',
    about: '공문 종류를 고르고 문서를 넣으면 제목·본문·결재선까지 갖춘 초안을 만들어 줍니다.',
    enter: [
      LEAVE_FORM,
      {
        id: 'kind', at: '#gmKinds .gm-kind-row', title: '쓸 공문의 종류를 누르세요', do: 'choose', among: '.gm-kind:not([data-kind="agent"]):not([data-kind="consult"])',
        say: '누르면 그 공문을 쓰는 화면이 나옵니다.', done: (d) => !d.shown('#gmSearch') && !d.shown('#gmConsultCards'),
      },
      {
        id: 'busy', at: ['#gmWriteState.busy', '#gmIntake[aria-busy="true"]', '#gmDraftCards'], title: '하던 일이 끝날 때까지 기다리세요', do: 'look',
        say: '공문을 쓰거나 문서를 읽는 동안에는 새 초안을 열 수 없습니다. 끝나면 이어서 안내합니다.',
        when: hasDraft, done: (d) => !d.nodes('#gmWriteState.busy, #gmIntake[aria-busy="true"]').length,
      },
      {
        id: 'full', at: '#gmDraftCards', title: '다 쓴 초안부터 지우세요', do: 'choose', among: '[data-dc="del"]',
        say: '초안은 여섯 개까지 둡니다. 카드의 ‘삭제’를 두 번 누르면 자리가 나 새로 쓸 수 있습니다.', care: '지운 초안과 넣은 파일은 되돌릴 수 없습니다.',
        when: (d) => d.count('#gmDraftCards [data-dc="pick"]') >= 6, done: (d) => !hasDraft(d),
      },
      {
        id: 'new', at: '#gmDraftCards [data-dc="add"]:enabled', title: '새로 쓰려면 ‘새 초안’을 누르세요', do: 'click',
        say: '쓰던 초안은 카드로 남습니다. 그 초안을 이어 쓰려면 이 안내를 그만두면 됩니다.', done: (d) => !hasDraft(d),
      },
    ],
    can: [
      { label: '예전 공문 찾기', go: 'gongmun.search' },
      { label: '올린 공문 보기', go: 'gongmun.history' },
      { label: '부서·결재자 적어 두기', go: 'gongmun.preset' },
      { label: '제목·본문 틀 고치기', go: 'gongmun.template' },
      { label: '국제표준 올리기', go: 'gongmun.standard' },
      { label: 'Claude 연결하기', go: 'settings.llm', when: (d) => !canRead(d) },
    ],
    steps: [
      {
        id: 'error', at: '#gmStatus.error', title: '안 된 까닭을 읽어 보세요', do: 'look',
        say: '붉은 글이 까닭입니다. 파일을 바꿔 다시 넣거나, 문서 없이 써도 됩니다.',
      },
      {
        id: 'kind', at: '#gmKinds .gm-kind-row', title: '쓸 공문의 종류를 고르세요', do: 'choose', among: '.gm-kind',
        say: '물건과 구독은 ‘구매’, 총무팀에 보낼 구매요청서는 ‘의뢰’, 밖에서 하는 강의는 ‘외부’입니다.',
        done: started,
      },
      {
        id: 'card', at: '#gmDraftCards', title: '쓰던 초안을 이으려면 카드를 누르세요', do: 'choose', among: '[data-dc="pick"]', optional: true,
        say: '같은 종류로 쓰던 초안입니다. 새로 쓰려면 그냥 아래에 문서를 넣으세요.',
        when: (d) => !hasDraft(d) && !d.last('#gmDraftCards'),
      },
      {
        id: 'noproject', at: '#gmPick [data-act="rnd"]', title: '과제가 있으면 먼저 더하세요', do: 'click', optional: true,
        say: 'R&D 탭으로 갑니다. 거기서 과제를 더하고 돌아오면 이 자리에서 고를 수 있습니다.',
      },
      {
        id: 'project', at: '#gmPick', title: '어느 과제의 공문인지 고르세요', do: 'choose', among: '.gm-pick',
        say: '본문의 과제 개요와 결재선이 이 과제로 만들어집니다.',
        when: (d) => d.shown('#gmPick .gm-pick'),
        done: (d) => d.on('#gmPick .gm-pick'),
      },
      docs('quote', ['purchase', 'order'], '견적서를 넣으세요', `${HOW} 품목·금액·구매처를 읽어 초안을 만듭니다.`),
      docs('course', ['edu'], '교육 견적서와 내용을 넣으세요', `${HOW} 교육명·날짜·수강료를 읽어 초안을 만듭니다.`),
      docs('invite', ['trip'], '행사 안내문이나 초청장을 넣으세요', `${HOW} 장소·날짜·목적을 읽어 초안을 만듭니다.`),
      docs('sheet', ['allowance'], '연구수당 지급 내역표를 넣으세요', `${HOW} 받는 사람과 금액을 읽어 초안을 만듭니다.`),
      docs('request', ['outside'], '요청 공문이나 메일을 넣으세요', `${HOW} 기관·날짜·사례금을 읽어 초안을 만듭니다.`),
      {
        id: 'alone', at: '#gmManual', title: '‘문서 없이 쓰기’를 누르세요', do: 'click', fold: true, when: (d) => !canRead(d),
        say: 'Claude가 이어져 있지 않아 문서를 읽지 못합니다. 칸을 직접 채우면 공문은 똑같이 만들어집니다.',
      },
      {
        id: 'capture', at: '#gmCapture', title: '웹페이지는 찍어서 넣으세요', do: 'choose', among: '[data-pick]', optional: true, fold: true, when: canRead,
        say: '왼쪽에 보이는 페이지를 읽습니다. ‘전체’는 통째로, ‘부분’은 고른 칸만 찍습니다. 처음 한 번은 크롬이 사이트 접근을 묻는데, 허용해야 찍힙니다.',
      },
      {
        id: 'subscribe', at: '#gmSubStart', title: '구독이면 ‘구독 품의 쓰기’를 누르세요', do: 'click', optional: true, fold: true, when: (d) => isKind(d, 'purchase'),
        say: '서비스와 플랜, 기간, 쓸 사람만 고르면 금액을 셈해 구매 품의를 만듭니다. 견적서가 없어도 됩니다.',
      },
      {
        id: 'manual', at: '#gmManual', title: '문서가 없으면 ‘문서 없이 쓰기’를 누르세요', do: 'click', optional: true, fold: true, when: canRead,
        say: '빈 초안이 열리고 칸을 직접 채우면 됩니다. 첨부할 파일은 나중에 넣어도 됩니다.',
      },
    ],
    qa: [
      { q: '‘구매’와 ‘의뢰’는 무엇이 다른가요?', a: '‘구매’는 연구비로 사도 되는지 결재받는 품의이고, ‘의뢰’는 결재된 뒤 총무팀에 실제로 사 달라고 보내는 구매요청서입니다.' },
      { q: '파일은 몇 개까지 넣나요?', a: '그림과 PDF는 초안 하나에 다섯 장, 한 장에 10MB까지 읽습니다. 워드·한글 같은 문서 파일은 끌어다 놓으면 되고 25MB까지 그대로 첨부됩니다.' },
      { q: '문서를 넣으면 바로 결재가 올라가나요?', a: '아니요, 초안만 만들어집니다. 칸을 채우고 ‘공문 작성’을 누르면 전자결재 창에 옮겨 적고, 상신은 그 창에서 직접 하십니다.' },
    ],
  },
];
