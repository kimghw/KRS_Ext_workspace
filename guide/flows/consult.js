// 공문 탭의 자문 안내 — 카드 · 참고 문서 · 자문 파일 · 자문위원 · 읽은 내용 · 자문 내역 · 메일 · 공문작성. 쓰는 법은 guide/CLAUDE.md "흐름 쓰는 법".
//
// mode 는 gongmun 이고 gongmun.js 앞에 놓인다 — 그래서 모든 장면에 when 이 있고, 자문 카드 줄이 보일 때만 선다.
// 하는 차례는 자문 파일 → 자문위원 → 읽은 내용 → 자문 내역 → 메일 → 공문작성이다. 탭마다 마지막 단계가 아직 남은 첫 탭을 가리킨다(goOn).
// 무엇이 남았는지는 보지 않는 탭의 글·칸까지 읽어 안다 — 패널은 숨긴 탭도 늘 그려 둔다. 그래서 여기서는 d.nodes 로 숨은 것도 본다.

/* ------------------------------------------------------------ 화면 읽기 */

/** 아래에 접혀 있는 칸 — 펴고 그 안을 만지는 동안은 그 칸의 안내(gongmun.js)에 자리를 내준다. 양식은 펴면 화면을 덮는다. */
const BOXES = ['#gmHistBox', '#gmStdBox', '#gmPresetBox'];
/** 자문을 보고 있는가 — 카드 줄은 자문에서만 선다. */
const on = (d) => d.shown('#gmConsultCards') && !d.open('#gmTplBox') && !BOXES.some((box) => d.open(box) && d.last(box));
/** 숨은 탭에 있어도 읽는 글. */
const said = (d, at) => d.nodes(at)[0]?.textContent || '';
/** 숨은 탭에 있어도 보는 누름 단추. */
const pressed = (d, at) => d.nodes(at)[0]?.getAttribute('aria-pressed') === 'true';
/** 고른 자문 카드. 없으면 빈 글이고, 장면의 key 로도 쓴다. */
const card = (d) => d.nodes('#gmCardList .gm-card-pick[aria-pressed="true"]')[0]?.dataset.card || '';
/** 도는 일과 그 일이 있는 탭 — 그동안은 패널이 다른 카드를 열지도, 새 카드를 만들지도 않는다. 보지 않는 탭의 것도 센다. */
const RUNNING = [
  ['#gmViewWorks', '#gmWorks .gmo-box .gmo-progress, #gmWorks .gmc-split[aria-busy="true"], #gmWorks .gmc-intake[aria-busy="true"]'],
  ['#gmViewExperts', '#gmExperts .gmc-intake[aria-busy="true"]'],
  ['#gmViewMail', '#gmMailStatus.busy'],
  ['#gmViewDoc', '#gmWriteState.busy'],
];
const running = (d) => RUNNING.find(([, at]) => d.nodes(at).length)?.[0] || (/쓰는 중/.test(said(d, '#gmFields [data-act="reason"]')) ? '#gmViewDraft' : '');
const working = (d) => !!running(d) || d.nodes('#gmIntake[aria-busy="true"]').length > 0;
/** 그래서 누른 것이 되돌아왔는가 — 까닭은 참고 문서 칸의 상태 줄에만 적힌다. */
const refused = (d) => d.last('#gmConsultCards') && d.says('#gmStatus', /끝난 뒤 자문 카드/) && working(d);
/** 카드를 고르는 중인가 — 펼친 채 아래 칸을 만지고 있으면 그 탭의 일이다. 카드가 한 장이라 펼칠 것이 없으면 머리글을 짚었을 때(이 장면으로 가자고 했을 때)다. */
const picking = (d) => (d.open('#gmCardMore') && !d.last('#gmWorkspace')) || d.last('#gmCardHeading');
/** 그 탭을 보고 있는가. */
const tab = (d, panel) => on(d) && !picking(d) && d.shown(panel);
/** 마지막으로 만진 곳이 그 칸(root) 안이면서 제 몫(own)은 아닌가 — 펴 둔 채 다른 곳을 만지는 중. */
const away = (d, root, own) => d.last(root) && !d.last(own);
/** ‘자문 내역’ 탭의 남은 것 줄에 그 이름이 있는가. */
const lacks = (d, re) => re.test(said(d, '#gmNeed'));

/** ‘공문 설정’의 부서나 결재자 이름이 비었는가 — 문서번호 코드(‘문서번호 부서’)만 빈 것은 따로 본다. */
const UNSET = /(?<!문서번호 )부서\(공문 설정|이름\(공문 설정/;

/** 비어 있는 칸인가 — 잠긴 칸은 셈에 넣지 않는다. */
const bare = (n) => !!n && !n.disabled && !n.value.trim();
/** 적고 있는 칸이면 그 칸, 아니면 남은 첫 칸(따로 주지 않으면 빈 첫 칸), 다 찼으면 첫 칸 — 적는 동안 마우스가 다음 칸으로 달아나지 않게. */
const slot = (d, at, left) => {
  const here = d.doc.activeElement;
  if (here?.matches?.(at)) return here;
  const all = d.nodes(at).filter(d.visible);
  return left || all.find(bare) || all[0] || null;
};
/** 보이는 그 칸이 모두 찼는가. */
const full = (d, at) => d.shown(at) && !d.nodes(at).some((n) => d.visible(n) && bare(n));

/** 자문 대상이 비었거나 넣은 파일의 이름 그대로인 첫 칸. */
const rawReport = (d) => {
  const files = new Set(d.nodes('#gmWorks .gmc-src-name, #gmWorks .gmc-file [data-act="open"]').map((n) => n.textContent.trim().replace(/\.[^.]+$/, '')));
  return d.nodes('#gmWorks [data-f="report"]').find((n) => bare(n) || files.has(n.value.trim())) || null;
};

/** ‘자문 파일’ 탭에서 의견서를 만드는 중인가 — 그동안은 메일도 ‘자문 전’ 공문도 막힌다. 보고서를 나누는 중에도 같은 줄이 서므로 의견서 칸 안만 본다. */
const brewing = (d) => d.nodes('#gmWorks .gmo-box .gmo-progress').length > 0;
/** 만들어 붙여 둔 의견서 파일이 있는가 — 저절로 만든 양식은 바꿀 수만 있고 뺄 수 없다. */
const formed = (d) => d.nodes('#gmWorks [data-work-files] .gmc-src').some((n) => n.querySelector('[data-act="pick-form"]') && !n.querySelector('[data-act="del-src"]'));
/** 의견서가 빠진 건이 있는가 — 만든 뒤 파일이나 이름·범위를 바꿨거나 몇 건만 만들었다. 이때는 메일도 ‘자문 전’ 공문도 막힌다. 한 건도 만든 적이 없으면 막지 않는다. */
const unmade = (d) => {
  const left = d.nodes('.gmo-box [data-op="case"] option').map((o) => /미작성$/.test(o.textContent.trim()));
  return d.nodes('.gmo-box [data-op="reuse"]').length > 0 || (left.includes(true) && (left.includes(false) || formed(d)));
};
/** 붙일 의견서 파일을 만들지 못한 채인가 — 이때도 메일과 ‘자문 전’ 공문이 막힌다. */
const unbuilt = (d) => d.nodes('.gmo-box [data-op="retry"]').some((n) => !n.hidden);
/** 까닭이 문항의 글인가 — 다시 눌러도 똑같이 막히니 글부터 고쳐야 한다. */
const miswritten = (d) => unbuilt(d) && /번 문항을|번 검토 위치를|영역 이름을|검토 범위를|제목을 확인/.test(d.text('.gmo-box .gmc-status.bad'));
/** 그 건을 채우라는 단계 — 메일 탭에서 되돌아왔으면 먼저, 파일을 넣고 있던 중이면 이름과 범위를 적은 다음에. */
const missing = (id, when) => [
  {
    id: `${id}-old`, at: '.gmo-box [data-op="reuse"]', title: '바뀐 건의 의견서를 다시 만드세요', do: 'click', done: () => false, when: (d) => !brewing(d) && when(d),
    say: '이대로는 메일도 ‘자문 전’ 공문도 막힙니다. ‘기존 문항 유지·재검증’은 쓰던 문항을 살리고, 새로 쓰려면 그 아래 파란 단추를 누릅니다.',
  },
  {
    id: `${id}-new`, at: ['.gmo-box [data-op="auto"]', '.gmo-box [data-op="manual"]'], title: '의견서가 빠진 건이 있습니다', do: 'click', done: () => false,
    say: '만든 뒤 내용을 고쳤거나 몇 건만 만들면 메일도 ‘자문 전’ 공문도 막힙니다. 파란 단추로 만드세요. 쓰던 문항이 있으면 바꿀지 한 번 묻습니다.',
    when: (d) => !brewing(d) && unmade(d) && !d.shown('.gmo-box [data-op="reuse"]') && when(d),
  },
];

/** 위원 줄 하나에서 꼭 있어야 할 것이 빠졌는가 — 이름 · 메일 · 등급(서면뿐이면 쓰지 않아 흐리다) · 맡을 건. */
const lacking = (row) => bare(row.querySelector('[data-f="name"]')) || bare(row.querySelector('[data-f="email"]')) || bare(row.querySelector('select[data-f="grade"]:not(.off)'))
  || (!!row.querySelector('[data-act="pick"]') && !row.querySelector('[data-act="pick"][aria-pressed="true"]'));
/** 마지막으로 만진 위원의 줄, 아니면 아직 빠진 것이 있는 첫 줄. 초점으로 가르면 말풍선의 ‘다음’을 누르는 사이에 다음 사람으로 바뀌어, 그 사람의 칸을 건너뛴다. */
const person = (d) => {
  const rows = d.nodes('#gmExperts [data-expert]');
  return rows.find((r) => d.last(`[data-expert="${r.dataset.expert}"]`)) || rows.find(lacking) || rows[0] || null;
};
/** 그 위원을 다 적었는데 덜 적은 위원이 또 있으면 그 줄. */
const another = (d) => { const p = person(d); return (p && !lacking(p) && d.nodes('#gmExperts [data-expert]').find(lacking)) || null; };
/** 그 줄에서 먼저 채울 칸. */
const hole = (row) => ['[data-f="name"]', 'select[data-f="grade"]:not(.off)', '[data-f="email"]'].map((at) => row?.querySelector(at)).find(bare) || row?.querySelector('.gmc-picks') || null;
/** 아무도 맡지 않은 건이 있는가 — 위원을 정한 뒤에 파일을 더하면 그렇게 된다. 메일의 표와 자문료에서 빠진다. */
const orphaned = (d) => /맡은 자문위원이 없는 건/.test(said(d, '#gmWorks [data-note="works"]'));
/** 그 건의 번호 단추 — 맡길 수 있는 첫 위원의 줄에 있는 것. */
const orphan = (d) => {
  const picks = d.nodes('#gmExperts [data-act="pick"]');
  const taken = new Set(picks.filter((n) => n.getAttribute('aria-pressed') === 'true').map((n) => n.dataset.work));
  return picks.find((n) => !taken.has(n.dataset.work)) || null;
};
const cell = (d, at) => person(d)?.querySelector(at) || null;
const cellFull = (d, at) => { const n = cell(d, at); return !!n && !bare(n); };

/** 메일 탭의 남은 것 줄 — 왜 아직 보낼 수 없는지. */
const short = (d) => said(d, '#gmMailNeed');
/** 공통 메일 틀을 저장소에 넣지 못했는가 — 글이 틀린 것은 아니다. */
const unsaved = (d) => d.says('#gmMailTplStatus.bad', /저장하지 못/);
/** 메일 서버에 닿지 않았는가. */
const downed = (d) => d.says('#gmMailStatus.bad', /닿지 않습니다/);
/** 상태 줄이 ‘메일 보내기 완료’를 누른 뒤의 것인가 — Outlook 에서 이미 보냈고 회신 추적만 남았다. 여기서 또 보내라고 하면 같은 메일이 두 번 간다. */
const claimed = (d) => {
  const t = said(d, '#gmMailStatus');
  return !/보냈습니다|보내지 못/.test(t) && /회신 추적|일치하는 메일이|같은 제목과|보낸 메일의|보낸 위원을/.test(t);
};
const untracked = (d) => claimed(d) && d.nodes('#gmMailStatus.bad').length > 0;
/** 이 카드의 메일이 한 번이라도 나갔는가 — 보낸 줄이 있거나, 직접 보낸 메일을 추적에 넣어 이어 보내는 줄이 섰다. */
const gone = (d) => d.nodes('#gmMailSent li').length > 0 || d.nodes('#gmMailContinueRow').some((n) => !n.hidden);
/** 위원별로 보낼 때 아직 체크된 위원이 있는가. */
const checked = (d) => pressed(d, '#gmMailModeEach') && d.nodes('#gmMailPeople [data-key]').some((n) => n.checked && !n.disabled);
/** 메일을 보냈고 더 보낼 위원이 없는가. 보내는 동안은 아직이다. */
const mailed = (d) => !d.nodes('#gmMailStatus.busy').length && ((claimed(d) && !untracked(d)) || (gone(d) && !checked(d)));
/** 이제 보낼 차례인가 — 보냈거나, 보냈다고 했는데 추적에 넣지 못한 것이 아니다. */
const sendable = (d) => !mailed(d) && !untracked(d);
/** ‘읽은 내용’ 탭에서 채우는 빈 자리 — 자문 주제와 일자. */
const IN_READ = /\[자문(기간|주제)/;
/** 공문을 쓰는 중인가. */
const writingNow = (d) => d.shown('#gmWriteState.busy');
/** 이 패널에서 공문 창을 열어 다 썼는가 — 그때 ‘공문 보기’가 눌린다. 쓰는 동안에도 눌리지만 그때는 아직이다. */
const wrote = (d) => d.enabled('#gmShowDoc') && !writingNow(d);
/** 아직 쓰지 않았는가 — 쓰는 중도 아니다. */
const unwritten = (d) => !d.enabled('#gmShowDoc') && !writingNow(d);
/** 쓴 공문의 창이 닫혔는가 — 상신하고 닫았을 수 있으니 다시 쓰라고 하기 전에 그것부터 묻는다. */
const shut = (d) => d.says('#gmWriteState.bad', /창이 닫혔습니다/);
/** 완료로 둔 카드인가. */
const over = (d) => d.nodes('#gmCardList .gm-card-pick[aria-pressed="true"] em').length > 0;
/** 설정의 내 이름이 적혀 있는가 — 비어 있으면 메일에 빈 자리가 남고 공문도 쓰지 못한다. 설정 화면이 닫혀 있어도 읽는다. */
const named = (d) => !!d.nodes('#myName')[0]?.value.trim();
/** 이 카드에 그쪽(before · after) 공문을 쓴 기록이 있는가. */
const docOf = (d, stage) => ['both', stage].includes(d.nodes('#gmCardList .gm-card-pick[aria-pressed="true"] .gm-card-doc')[0]?.dataset.doc);
/** 완료로 둔 카드가 정말 끝난 것 같은가 — 메일을 보냈거나 자문 후 공문을 썼다. 자문 전 공문만 쓰고 ‘완료’를 누르기도 한다. */
const settled = (d) => gone(d) || docOf(d, 'after');

/* ------------------------------------------------------------ 탭 옮기기 */

/** 이름을 적은 위원이 있는가. */
const someone = (d) => d.nodes('#gmExperts [data-f="name"]').some((n) => n.value.trim());
/** 보고서 없이 하는 자문인가 — 문서를 읽혀 만든 카드가 아닌데 자문 건은 두지 않고 위원부터 적었다. 그 뒤로는 ‘자문 파일’로 다시 보내지 않는다. */
const reportless = (d) => /직접 입력/.test(said(d, '#gmEvidenceCount')) && someone(d);
/** 탭마다 — 아직 할 일이 남았는가. 하는 차례대로 적는다. */
const LEFT = {
  works: (d) => !d.nodes('#gmWorks [data-f="report"]').length && !reportless(d),
  experts: (d) => !someone(d) || /맡을 건을 고르지 않은|메일 주소가 없는/.test(said(d, '#gmExperts [data-note="experts"]')) || orphaned(d),
  read: (d) => lacks(d, /자문 주제|자문 일자/),
  draft: (d) => lacks(d, /과제 등록|과제 선택|합의자|부서|이름|자문료|목적|사유/),
  mail: (d) => !mailed(d),
};
const nextTab = (d, here) => Object.keys(LEFT).find((k) => k !== here && LEFT[k](d)) || 'doc';

const TABS = {
  works: { at: '#gmViewWorks', title: '‘자문 파일’을 누르세요', say: '검토받을 보고서를 넣는 탭입니다. 파일마다 자문 건과 자문료가 생깁니다.' },
  experts: { at: '#gmViewExperts', title: '‘자문위원’을 누르세요', say: '위원의 이름과 메일 주소를 적고 누가 무엇을 볼지 정하는 탭입니다.' },
  read: { at: '#gmViewRead', title: '‘읽은 내용’을 누르세요', say: '자문 주제와 일자를 적는 탭입니다. 공문과 메일에 같이 들어갑니다.' },
  draft: { at: '#gmViewDraft', title: '‘자문 내역’을 누르세요', say: '자문 목적과 사유를 적는 탭입니다. 무엇이 남았는지도 맨 아래에 나옵니다.' },
  mail: { at: '#gmViewMail', title: '카드 안의 ‘메일’을 누르세요', say: '위원에게 보낼 글과 첨부가 만들어져 있습니다. 공문부터 올려야 하면 ‘공문작성’을 누르세요.' },
  doc: { at: '#gmViewDoc', title: '‘공문작성’을 누르세요', say: '지금까지 적은 내용으로 제목과 본문이 만들어져 있습니다.' },
};
/** 이 탭의 일이 끝난 뒤 — 아직 남은 첫 탭을 가리키는 단계들(때마다 하나만 선다). words 는 그 탭의 말을 이 화면에 맞게 바꾼 것. */
const goOn = (here, words = {}) => Object.entries(TABS).filter(([k]) => k !== here)
  .map(([k, t]) => ({ id: `go-${k}`, ...t, do: 'click', when: (d) => nextTab(d, here) === k, ...(words[k] && { say: words[k] }) }));

/** 고른 카드 하나만 펴 두고 카드 줄을 보고 있는가 — 아래의 탭으로 보낸다. */
const only = (d) => !!card(d) && d.open('#gmWorkspaceToggle') && !d.open('#gmCardMore');

/** 카드 안의 탭으로 오는 길 — 자문 고르기 · 카드 만들기 · 탭. */
const way = (key, panel) => [
  { id: 'kind', at: '#gmKinds [data-kind="consult"]', title: '‘자문’을 누르세요', say: '공문 종류 줄에 있습니다.', do: 'click', done: (d) => d.on('#gmKinds [data-kind="consult"]') },
  { id: 'card', at: '#gmStartOpinions', title: '‘자문 파일로 시작’을 누르세요', say: '자문 카드를 먼저 만들어야 이 탭이 나옵니다.', do: 'click', done: (d) => !!card(d) },
  { id: 'new', at: '#gmCardNew', title: '‘새 자문’을 누르세요', say: '지금 열린 카드는 완료로 둔 것입니다. 하던 자문이 있으면 ‘진행중 …’을 눌러 고르세요.', do: 'click', done: (d) => !over(d) },
  { id: 'tab', ...TABS[key], do: 'click', done: (d) => d.shown(panel) },
];

/* ------------------------------------------------------------ 공문 쓰기 — 자문 전·후가 같이 쓴다 */

const writing = [
  {
    id: 'busy', at: '#gmWriteState.busy', title: '공문을 다 쓸 때까지 기다리세요', do: 'look', done: () => false,
    say: '뒤 탭에서 쓰고 있어 다른 일을 해도 됩니다. 다른 자문 카드는 다 쓴 뒤에 열립니다. ‘작성 취소’를 누르면 쓰던 문서까지 지웁니다.',
  },
  {
    id: 'jump', at: '#gmWriteState .jump', title: '비어 있는 칸으로 가세요', do: 'click', done: () => false,
    say: '누르면 그 칸이 열립니다. 채운 뒤 다시 ‘공문 작성’을 누르세요.',
  },
  {
    id: 'closed', at: '#gmWriteState.bad', title: '상신했으면 다시 쓰지 마세요', do: 'look', optional: true, when: shut,
    say: '공문 창이 닫혀 있습니다. 상신하고 닫았으면 그대로 두면 되고, 상신하지 않고 닫았으면 ‘공문 작성’을 다시 누르세요.',
  },
  {
    id: 'fail', at: '#gmWriteState.bad', title: '안 된 까닭을 읽어 보세요', do: 'look', optional: true,
    say: '붉은 글이 까닭입니다. 고친 뒤 다시 쓰거나, 열린 창이 있으면 ‘공문 보기’에서 마저 채웁니다.',
    when: (d) => !d.shown('#gmWriteState .jump') && !shut(d),
  },
  {
    id: 'show', at: '#gmShowDoc', title: '‘공문 보기’를 눌러 상신하세요', do: 'click', when: wrote,
    say: '쓴 공문 창이 앞으로 나옵니다. 내용을 확인하고 임시저장한 뒤 그 창에서 직접 상신합니다.',
  },
  {
    id: 'fill-me', at: '#settingsShortcut', title: '설정에서 내 이름을 적으세요', do: 'click', when: (d) => unwritten(d) && !named(d),
    say: '비어 있으면 공문을 쓸 수 없습니다. 머리의 톱니를 누르고 ‘일반’에 적은 뒤, 톱니를 한 번 더 누르면 돌아옵니다.',
  },
  {
    id: 'fill-experts', ...TABS.experts, do: 'click', when: (d) => unwritten(d) && lacks(d, /자문위원/),
    say: '공문에 넣을 위원이 아직 없습니다. 이름과 맡을 건부터 적으세요.',
  },
  {
    id: 'fill-read', ...TABS.read, do: 'click', when: (d) => unwritten(d) && !lacks(d, /자문위원/) && LEFT.read(d),
    say: '공문에 넣을 자문 주제나 일자가 아직 비어 있습니다. 비운 채 쓰면 그 자리가 대괄호로 남습니다.',
  },
  {
    id: 'fill-draft', ...TABS.draft, do: 'click', when: (d) => unwritten(d) && !lacks(d, /자문위원/) && !LEFT.read(d) && LEFT.draft(d),
    say: '공문에 넣을 것이 아직 남았습니다. 그 탭 맨 아래의 남은 것 줄을 보고 채우세요. 비운 채 쓰면 대괄호로 남거나 결재선이 빠집니다.',
  },
];
/** 이 카드의 그쪽 공문을 아직 쓰지 않았는가 — 열어 둔 창도, 쓴 기록도 없다. 쓰던 창을 닫았거나 쓰지 못했으면(붉은 글) 기록이 있어도 다시 쓴다. */
const fresh = (d, stage) => unwritten(d) && (!docOf(d, stage) || d.shown('#gmWriteState.bad'));
/** 이미 썼는가 — 다른 때에 쓴 것이라 여기서는 창을 열 수 없다. */
const kept = (d, stage) => unwritten(d) && !fresh(d, stage);
/** 회신 줄이 ‘0/…’ 인가 — 의견서가 한 부도 없으면 자문 후 공문은 쓰지 못한다. */
const empty = (d) => /^0\//.test(d.text('#gmOpinionsText b'));
const text = {
  id: 'text', at: '#gmBody', title: '제목과 본문을 읽어 보세요', do: 'look',
  say: '앞 탭에 적은 내용으로 채워 두었습니다. 여기서 바로 고쳐도 되고, 고친 글은 그대로 남습니다.',
};
const write = {
  id: 'write', at: '#gmWrite', title: '‘공문 작성’을 누르세요', do: 'click', done: () => false,
  say: '새 공문 창을 뒤에 열어 제목·본문·결재선·첨부를 넣어 줍니다. 상신은 확인한 뒤 직접 합니다.',
  care: '전자결재에 ‘문서작성중’인 공문이 실제로 하나 생깁니다.',
};
const finish = {
  id: 'finish', at: '#gmDone', title: '상신했으면 ‘완료’를 누르세요', do: 'click',
  say: '이 자문을 끝난 카드로 둡니다. 적은 내용은 카드에 그대로 남습니다.',
};
const already = {
  id: 'already', at: '#gmHistBox > summary', title: '이미 쓴 공문이 있는지 보세요', do: 'click', optional: true,
  say: '이 카드에는 공문을 쓴 기록이 있습니다. 펼치면 어디까지 결재됐는지 나옵니다.',
};

export default [
  /* ---------------------------------------------------------- 카드 */
  {
    // 목록을 펴기만 해도 미리 알린다 — 누른 뒤에는 목록이 접힌 채 아무 일도 없던 것처럼 보인다. 카드 관리는 그대로 쓸 수 있고 ‘카드 삭제’만 되돌아온다.
    id: 'consult.locked', mode: 'gongmun', title: '다른 카드로 옮기기',
    about: '이 자문에서 하던 일이 아직 끝나지 않았습니다.',
    when: (d) => on(d) && working(d) && (d.shown('#gmCardEdit') ? refused(d) && d.shown('#gmCardConfirm') && d.last('#gmCardConfirm') : refused(d) || picking(d)),
    key: card,
    steps: [
      {
        id: 'busy', at: (d) => d.first(refused(d) ? '#gmStatus' : '#gmCardList'), title: '다 끝난 뒤에 카드를 바꾸세요', do: 'look', done: () => false,
        say: '의견서를 만들거나 메일을 보내거나 공문을 쓰는 동안에는 다른 자문을 열거나, 카드를 새로 만들거나 지울 수 없습니다.',
      },
      {
        id: 'where', at: (d) => d.first(running(d)), title: '어디까지 됐는지 이 탭에서 보세요', do: 'click', done: () => false,
        say: '끝나면 결과도 여기에 나옵니다. 위원별 발송이나 공문 쓰기였으면 여기서 멈출 수도 있습니다.',
      },
    ],
  },

  {
    id: 'consult.cardEdit', mode: 'gongmun', title: '자문 카드 관리',
    about: '고른 자문의 이름·과제·공문 상태를 고치고, 끝난 자문을 완료로 두거나 지우는 곳입니다.',
    when: (d) => on(d) && d.shown('#gmCardEdit') && !d.last('#gmWorkspace'),
    key: card,
    can: [
      { label: '끝난 자문으로 두기', at: '#gmCardDone', say: '완료한 카드는 목록에서 접힙니다. 적은 내용은 그대로 남고 다시 풀 수 있습니다.', when: (d) => !over(d) },
      { label: '과제 바꾸기', at: '#gmCardProject', do: 'select', say: '고른 뒤 ‘저장’을 눌러야 바뀝니다. 위의 연결 과제를 눌러도 이미 정해진 과제는 바뀌지 않습니다.' },
      { label: '이미 올린 공문 적기', at: '#gmCardDocStage', do: 'select', say: '전자결재에서 직접 올렸으면 ‘자문 전 공문’이나 ‘자문 후 공문’을 고르고 문서번호를 적습니다.' },
      { label: '카드 지우기', at: '#gmCardDelete', say: '정말 지울지 한 번 더 묻습니다. 끝난 자문은 지우지 말고 완료로 두세요.' },
      { label: '고치지 않고 닫기', at: '#gmCardCancel', say: 'Esc를 눌러도 됩니다.' },
    ],
    steps: [
      {
        id: 'sure', at: '#gmCardConfirm', title: '정말 지울지 정하세요', do: 'choose', among: 'button', best: '#gmCardKeep', done: () => false,
        say: '그만두려면 ‘취소’, 지우려면 ‘카드 삭제’입니다. 이미 보낸 메일과 전자결재 문서는 남습니다.',
        care: '초안·첨부 파일·메일 작성 기록이 지워지고 되돌릴 수 없습니다. 동기화하면 다른 PC에서도 지워집니다.',
      },
      {
        // 열면 패널이 이름 칸에 커서를 둔다 — 끝난 카드에서는 그 칸에서 바로 완료를 푸는 단추를 알려 준다.
        id: 'ended', at: '#gmCardName', title: '완료를 풀거나 이름을 고치세요', do: 'type', optional: true, when: over,
        say: '이어서 하려면 ‘완료 해제’를 누르세요. 이름만 고치려면 여기에 적고 ‘저장’을 누르면 됩니다.',
        done: (d) => d.last('#gmCardName'),
      },
      {
        id: 'reopen', at: '#gmCardDone', title: '이어서 하려면 ‘완료 해제’를 누르세요', do: 'click', optional: true, when: over,
        say: '다시 진행 중인 자문이 됩니다. 적은 내용은 그대로입니다.',
      },
      {
        id: 'name', at: '#gmCardName', title: '알아보기 쉬운 이름을 적으세요', do: 'type', eg: '차단기 절연 자문 1차', optional: true,
        say: '비워 두면 자문 주제가 이름이 됩니다. 끝난 자문이면 ‘완료 표시’를, 지우려면 ‘삭제’를 누르세요.',
        when: (d) => !over(d),
        done: (d) => d.filled('#gmCardName'),
      },
      {
        id: 'project', at: '#gmCardProject', title: '이 자문의 과제를 고르세요', do: 'select',
        say: '공문의 과제 개요와 결재선이 이 과제로 만들어집니다.',
        done: (d) => d.filled('#gmCardProject'),
      },
      {
        id: 'stage', at: '#gmCardDocStage', title: '이미 올린 공문이 있으면 고르세요', do: 'select', optional: true,
        say: '패널에서 쓴 공문은 저절로 적힙니다. 전자결재에서 직접 올린 것만 고르면 됩니다.',
        done: (d) => d.value('#gmCardDocStage') !== 'none',
      },
      {
        id: 'docno', at: '#gmCardDocNo', title: '그 공문의 문서번호를 적으세요', do: 'type', optional: true,
        say: '모르면 비워 둡니다. 적어 두면 ‘공문 이력’에서 찾아 결재 상태를 카드에 보여 줍니다.',
        when: (d) => d.enabled('#gmCardDocNo'),
        done: (d) => d.filled('#gmCardDocNo'),
      },
      { id: 'save', at: '#gmCardSave', title: '‘저장’을 누르세요', say: '눌러야 바뀝니다. 이름을 적고 Enter를 눌러도 됩니다.', do: 'click' },
    ],
    qa: [
      { q: '연결 과제를 눌러도 카드의 과제가 안 바뀌어요', a: '과제는 카드마다 고정됩니다. 카드의 점 세 개를 눌러 ‘과제’를 고르고 ‘저장’을 누르면 바뀝니다. 연결 과제 줄에서 누른 과제는 다음에 만드는 카드에 쓰입니다.' },
      { q: '카드를 지우면 무엇이 지워지나요?', a: '그 카드의 초안·첨부 파일·메일 작성 기록이 지워지고 되돌릴 수 없습니다. 보낸 메일과 전자결재 문서는 남습니다. 끝난 자문이면 삭제 대신 ‘완료 표시’를 쓰세요.' },
    ],
  },

  {
    id: 'consult.over', mode: 'gongmun', title: '끝난 자문',
    about: '끝난 카드도 적은 내용을 그대로 남겨 둡니다. 언제든 열어 보거나 이어서 할 수 있습니다.',
    when: (d) => on(d) && over(d) && !picking(d),
    key: card,
    can: [
      { label: '온 의견서 보기', go: 'mail.home' },
      { label: '결재 상태 보기', at: '#gmHistBox > summary', say: '펼치면 내가 올린 공문과 결재 상태를 읽어 옵니다.' },
      { label: '위원만 더 부르기', at: '#gmCardAdd', say: '과제·주제·파일은 그대로 두고 위원만 비운 카드를 만듭니다. 메일과 공문은 따로 씁니다.' },
      { label: '새 자문 시작하기', at: '#gmCardNew', say: '빈 카드가 생기고 자문 주제부터 적습니다.' },
    ],
    steps: [
      {
        id: 'early', at: '#gmCardList .gm-card-pick[aria-pressed="true"]', title: '완료로 둔 자문입니다', do: 'look', when: (d) => !settled(d),
        say: '그런데 위원에게 메일을 보낸 기록이 없습니다. 아직 할 일이 남았으면 완료를 풀고 이어서 하세요.',
      },
      {
        id: 'card', at: '#gmCardList .gm-card-pick[aria-pressed="true"]', title: '완료로 둔 자문입니다', do: 'look', when: settled,
        say: '더 할 일은 없습니다. 적은 내용을 보려면 아래 탭을 누르세요.',
      },
      {
        id: 'again', at: '#gmCardList .gm-card-tools', title: '이어서 하려면 점 세 개를 누르세요', do: 'click', optional: true,
        say: '거기서 ‘완료 해제’를 누르면 다시 진행 중인 자문이 됩니다.',
      },
      {
        id: 'other', at: '#gmCardMore', title: '다른 자문은 여기서 고르세요', do: 'click', optional: true,
        say: '진행 중인 자문 카드가 펼쳐집니다.',
      },
    ],
  },

  /* ---------------------------------------------------------- 참고 문서 */
  {
    id: 'consult.paper', mode: 'gongmun', title: '참고 문서',
    about: '의뢰서나 위원 이력서를 읽어 자문 칸을 채우는 곳입니다. 검토받을 보고서는 ‘자문 파일’ 탭에 넣습니다.',
    when: (d) => on(d) && !!card(d) && !picking(d)
      && (d.last('#gmEvidence') || (!d.last('#gmWorkspace') && (d.shown('#gmIntake[aria-busy="true"]') || d.says('#gmStatus.error', /문서를 읽지 못했습니다/)))),
    key: card,
    can: [
      { label: 'Claude 연결하기', go: 'settings.llm', when: (d) => d.shown('#gmIntake.off') },
      { label: '보던 화면 잘라 넣기', at: '#gmCapture [data-pick="part"]', say: '브라우저에 열어 둔 페이지에서 필요한 부분만 끌어 찍습니다. 옆의 ‘전체’는 페이지를 통째로 찍습니다.' },
      { label: '위원 명단 붙여 넣기', go: 'consult.experts' },
      { label: '검토받을 보고서 넣기', go: 'consult.works' },
    ],
    steps: [
      {
        id: 'wait', at: '#gmIntake[aria-busy="true"]', title: '문서를 읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '주제·위원·일자를 뽑아 아래 칸에 채웁니다. 다 읽으면 바로 위에 결과가 나옵니다.',
      },
      {
        id: 'fail', at: '#gmStatus.error', title: '읽지 못한 까닭을 보세요', do: 'look', optional: true,
        say: '붉은 글이 까닭입니다. 문서를 읽으려면 Claude 연결이 있어야 하고, 어려우면 칸에 직접 적어도 됩니다.',
      },
      {
        id: 'off', at: '#gmIntake.off', title: '지금은 문서를 읽을 수 없습니다', do: 'look', optional: true, done: () => false,
        say: 'Claude가 이어져 있지 않습니다. 머리의 톱니에서 ‘LLM’을 열어 잇거나, 아래 탭의 칸에 직접 적으세요.',
      },
      {
        id: 'drop', at: '#gmIntake .gm-drop', title: '참고할 문서가 있으면 넣으세요', do: 'drop', optional: true,
        say: '의뢰서나 위원 이력서를 읽어 칸을 채웁니다. 검토받을 보고서는 여기가 아니라 ‘자문 파일’ 탭에 넣습니다.',
        when: (d) => !d.shown('#gmIntake.off'),
      },
      ...goOn(''),
    ],
  },

  /* ---------------------------------------------------------- 자문 파일 */
  {
    id: 'consult.split', mode: 'gongmun', title: '보고서 나누기',
    about: '두꺼운 보고서를 장이 시작하는 쪽에서 여러 편으로 나눠 자문 건을 따로 만듭니다.',
    when: (d) => tab(d, '#gmWorks') && d.shown('#gmWorks .gmc-split') && !away(d, '#gmWorks', '.gmc-split, [data-act="split-open"]'),
    key: card,
    can: [
      { label: '나누지 않고 닫기', at: '#gmWorks [data-act="split-close"]:enabled', say: '줄 끝의 × 입니다. 지금 건은 그대로 남습니다.' },
      { label: 'Claude 연결하기', go: 'settings.llm' },
    ],
    steps: [
      {
        id: 'wait', at: '#gmWorks .gmc-split[aria-busy="true"]', title: '다 나눌 때까지 기다리세요', do: 'look', done: () => false,
        say: '보고서를 읽고 나눌 쪽을 정하는 중입니다. 패널을 닫지 마세요.',
      },
      {
        id: 'fail', at: '#gmWorks .gmc-split-msg.bad', title: '나누지 못한 까닭을 보세요', do: 'look', optional: true,
        say: '붉은 글이 까닭입니다. Claude 연결이 있어야 하고, 글자가 없는 스캔본이나 암호가 걸린 PDF는 나눌 수 없습니다.',
      },
      {
        id: 'file', at: '#gmWorks [data-split="file"]', title: '나눌 파일을 고르세요', do: 'select', optional: true,
        say: '이 건에 파일이 여럿이라 하나를 정해야 합니다.',
        when: (d) => !d.shown('#gmWorks [data-act="split-apply"]'),
        done: (d) => d.last('[data-split="file"], [data-split="count"], [data-act="split-run"]'),
      },
      {
        id: 'count', at: '#gmWorks [data-split="count"]', title: '몇 편으로 나눌지 고르세요', do: 'select', optional: true,
        say: '모르겠으면 ‘Claude가 정함’을 고릅니다.',
        when: (d) => !d.shown('#gmWorks [data-act="split-apply"]'),
        done: (d) => d.last('[data-split="count"], [data-act="split-run"]'),
      },
      {
        id: 'run', at: '#gmWorks [data-act="split-run"]', title: '‘Claude로 나누기’를 누르세요', do: 'click',
        say: '먼저 나눌 자리만 보여 줍니다. 아직 파일은 바뀌지 않습니다.',
        when: (d) => !d.shown('#gmWorks [data-act="split-apply"]'),
        // 눌렀는데 또 안 됐으면 끝난 것이 아니다.
        done: (d) => d.last('[data-act="split-run"]') && !d.shown('#gmWorks .gmc-split-msg.bad'),
      },
      {
        id: 'check', at: '#gmWorks .gmc-split-plan', title: '나눈 쪽과 내용을 확인하세요', do: 'look',
        say: '‘표지 보기’를 누르면 편마다 붙을 새 표지를 볼 수 있습니다. 마음에 안 들면 ‘다시 나누기’를 누르세요.',
      },
      {
        id: 'apply', at: '#gmWorks [data-act="split-apply"]', title: '‘이대로 나누기’를 누르세요', do: 'click',
        say: '편마다 표지를 붙인 PDF와 자문 건이 생깁니다. 위원은 ‘자문위원’ 탭에서 건마다 정합니다.',
      },
    ],
    qa: [
      { q: 'PDF가 아니어도 나눌 수 있나요?', a: '워드·한글·파워포인트도 됩니다. 이 PC의 변환 프로그램으로 PDF로 바꾼 뒤 나눕니다. 엑셀이나 그림 파일은 나눌 수 없습니다.' },
    ],
  },

  {
    id: 'consult.opinion', mode: 'gongmun', title: '자문의견서',
    about: '위원이 답할 문항을 만들어 메일과 공문에 붙일 의견서 양식을 준비합니다. 만들지 않아도 됩니다.',
    when: (d) => tab(d, '#gmWorks') && d.shown('#gmWorks .gmo-box')
      && (d.last('.gmo-box, [data-act="opinion"]') || (d.shown('.gmo-box .gmo-progress, .gmo-box [data-op="retry"]') && !d.last('#gmWorks'))),
    key: card,
    enter: way('works', '#gmWorks'),
    can: [
      { label: '위원이 볼 화면 미리보기', at: '.gmo-box [data-op="web"]', say: '위원이 받아서 답을 적는 화면을 새 탭에 엽니다.' },
      {
        label: '문항 고치기', at: '.gmo-box [data-op="edit"]', say: '아래에 문항 칸이 펼쳐집니다. 고치면 첨부 파일도 저절로 다시 만듭니다.',
        when: (d) => !d.shown('.gmo-box .gmo-editor'),
      },
      { label: '한꺼번에 내려받기', at: '.gmo-box [data-op="zip"]', say: '건마다의 워드 양식과 통합 화면을 ZIP 하나로 받습니다.' },
      { label: '문항 새로 쓰기', at: '.gmo-box [data-op="redo"]', say: '옆에서 보고서 유형을 고르고 누릅니다. 한 번 더 묻고 지금 문항을 새것으로 바꿉니다.' },
      { label: '전에 만든 문항 살리기', at: '.gmo-box [data-op="reuse"]', say: '파일을 바꾼 뒤에도 고친 문항을 그대로 두고 본문과 다시 맞춰 봅니다.' },
      { label: '보고서 넣기', go: 'consult.works' },
    ],
    steps: [
      {
        id: 'wait', at: '.gmo-box .gmo-progress', title: '의견서를 만드는 동안 기다리세요', do: 'look', done: () => false,
        say: '문항을 쓰고 붙일 파일을 만드는 중입니다. 다른 탭을 보고 있어도 되지만 패널은 닫지 마세요.',
      },
      {
        id: 'fix', at: '.gmo-box .gmc-status.bad', title: '붉은 글대로 문항을 고치세요', do: 'look', done: () => false, when: miswritten,
        say: '고치면 붙일 파일을 저절로 다시 만듭니다. 고치는 칸이 닫혀 있으면 ‘문항 수정’을 누르세요.',
      },
      {
        id: 'retry', at: '.gmo-box [data-op="retry"]', title: '‘첨부 다시 만들기’를 누르세요', do: 'click', done: () => false, when: (d) => !miswritten(d),
        say: '문항은 남아 있고 붙일 파일만 만들지 못했습니다. 눌러도 그대로면 바로 위의 붉은 글이 까닭입니다.',
      },
      {
        id: 'fail', at: '.gmo-box .gmc-status.bad', title: '만들지 못한 까닭을 보세요', do: 'look', optional: true,
        say: 'Claude가 이어지지 않았으면 ‘기본 문항으로 시작’으로 만들고 직접 고쳐도 됩니다.',
        when: (d) => d.shown('.gmo-box [data-op="manual"]'),
      },
      {
        id: 'kept', at: '.gmo-box .gmc-status.bad', title: '안 된 까닭을 읽어 보세요', do: 'look', optional: true,
        say: '만들어 둔 문항은 그대로 남아 있습니다. ‘문항 수정’으로 직접 고치거나 잠시 뒤 다시 해 보세요.',
        when: (d) => !d.shown('.gmo-box [data-op="manual"]') && !miswritten(d),
      },
      {
        id: 'reuse', at: '.gmo-box [data-op="reuse"]', title: '쓰던 문항을 살리려면 누르세요', do: 'click', optional: true,
        say: '파일이나 검토 범위가 바뀌어 다시 만들어야 합니다. 누르면 문항은 그대로 두고 본문과 맞춰 봅니다. 새로 쓰려면 넘어가세요.',
      },
      {
        id: 'note', at: '.gmo-box [data-op="workGuidance"]', title: '꼭 물을 것이 있으면 적으세요', do: 'type', fold: true, optional: true,
        eg: '정격전압 기준과 시험 조건이 맞는지 확인',
        say: '한 줄에 하나씩 적으면 Claude가 문항에 넣습니다. 아래 칸은 모든 건에 함께 쓰입니다.',
        when: (d) => d.shown('.gmo-box [data-op="auto"]'),
        done: (d) => d.filled('.gmo-box [data-op="workGuidance"]') || d.filled('.gmo-box [data-op="guidance"]'),
      },
      {
        id: 'type', at: '.gmo-box .gmo-types select', title: '보고서 유형을 고르세요', do: 'select', optional: true,
        say: '유형에 맞는 문항이 다섯 개 들어갑니다. ‘자동 판별’로 두면 본문을 보고 정합니다.',
        when: (d) => d.shown('.gmo-box [data-op="auto"]'),
        done: (d) => d.value('.gmo-box .gmo-types select') !== 'auto',
      },
      {
        id: 'make', at: '.gmo-box [data-op="auto"], .gmo-box [data-op="manual"]', title: '파란 단추로 의견서를 만드세요', do: 'click',
        say: '파일이 있으면 Claude가 읽고 25문항을 씁니다. ‘기본 문항으로 시작’은 읽지 않고 정해진 문항으로 만듭니다.',
        done: (d) => !d.shown('.gmo-box [data-op="auto"], .gmo-box [data-op="manual"]'),
      },
      {
        // 기본 문항으로 만들면 고치는 칸이 펼쳐진 채로 선다.
        id: 'edit', at: '.gmo-box .gmo-editor [data-op-field="question"]', title: '문항을 읽고 고칠 곳만 고치세요', do: 'type', optional: true,
        say: '문항은 물음표로 끝나야 합니다. 고치면 붙일 파일도 저절로 다시 만듭니다. 다 봤으면 위의 ‘편집 닫기’를 누르세요.',
        done: (d) => d.last('.gmo-box .gmo-editor'),
      },
      {
        id: 'check', at: '.gmo-box .gmo-pick', title: '만든 문항을 확인하세요', do: 'choose', among: 'button',
        say: '‘문항 수정’은 여기서, ‘탭에서 검토’는 넓은 화면에서 고칩니다. ‘DOCX 저장’은 워드 파일로 받습니다.',
        when: (d) => !d.shown('.gmo-box .gmo-editor'),
      },
      ...goOn('works'),
    ],
    qa: [
      { q: '의견서를 꼭 만들어야 하나요?', a: '아니요. 없어도 메일과 공문은 됩니다. 만들어 두면 위원이 답할 25문항 양식이 메일과 자문 전 공문에 저절로 붙습니다.' },
      { q: '만든 뒤에 파일을 바꿔도 되나요?', a: '됩니다. 다만 바뀐 건의 의견서를 다시 만들어야 메일을 보낼 수 있습니다. ‘기존 문항 유지·재검증’을 누르면 고친 문항을 살립니다.' },
      { q: '‘검증 시작’은 눌러야 하나요?', a: '안 눌러도 됩니다. 문항마다 적힌 검토 위치가 보고서와 맞는지 Claude가 다시 대조해, 확인된 위치만 고쳐 줍니다.' },
    ],
  },

  {
    id: 'consult.works', mode: 'gongmun', title: '자문 파일',
    about: '검토받을 보고서를 넣고, 건마다 무엇을 물을지와 방식·자문료를 정하는 탭입니다.',
    when: (d) => tab(d, '#gmWorks'),
    key: card,
    enter: way('works', '#gmWorks'),
    can: [
      { label: '보고서 없이 건 더하기', at: '#gmWorks [data-act="add-work"]', say: '파일이 없어도 자문 대상 이름만으로 건을 만들 수 있습니다.' },
      { label: '여러 파일을 한 건으로', at: '#gmWorks [data-act="merge"]:enabled', say: '한 위원이 함께 볼 자료면 묶으세요. ‘파일마다 한 건’으로 다시 풉니다.' },
      { label: '두꺼운 보고서 나누기', at: '#gmWorks [data-act="split-open"]:enabled', say: 'Claude가 장이 시작하는 쪽에서 나누고 편마다 표지를 붙입니다.' },
      { label: '같은 금액으로 주기', at: '#gmWorks [data-f="feeMode"]', do: 'select', say: '‘동일 금액’을 고르면 등급과 시간을 보지 않고 옆에 적은 1인 금액으로 셈합니다.' },
      { label: '의견서 양식 만들기', go: 'consult.opinion', when: (d) => d.shown('#gmWorks .gmo-box') },
      { label: '메일에서 파일 빼기', at: '#gmWorks [data-work-files] [data-act="mail"]', say: '아래 파일 목록에서 ‘메일 첨부’를 끄면 빠집니다. ‘공문 첨부’는 따로입니다.' },
    ],
    steps: [
      {
        id: 'wait', at: '#gmWorks .gmc-intake[aria-busy="true"]', title: '파일을 넣는 동안 기다리세요', do: 'look', done: () => false,
        say: 'ZIP은 풀어서 파일마다 자문 건을 만듭니다.',
      },
      {
        id: 'fail', at: '#gmWorks [data-status="works"].bad', title: '안 된 까닭을 보세요', do: 'look', optional: true,
        say: '붉은 글이 까닭입니다. 파일 하나는 25MB까지 넣을 수 있습니다.',
      },
      {
        id: 'files', at: '#gmWorks .gm-drop', title: '검토받을 파일을 넣으세요', do: 'drop',
        say: '보고서를 끌어다 놓거나 눌러서 고릅니다. 여러 개나 ZIP도 되고, 파일마다 자문 건이 하나씩 생깁니다.',
        done: (d) => d.shown('#gmWorks [data-f="report"]'),
      },
      ...missing('missing', (d) => d.last('#gmViewWorks')),
      {
        id: 'group', at: '#gmWorks .gmc-acts', title: '파일을 묶을지 정하세요', do: 'choose', among: 'button', optional: true,
        say: '함께 검토할 자료면 ‘모두 한 건으로 병합’을 누릅니다. 따로 맡길 것이면 그대로 두세요.',
        when: (d) => !d.last('.gmc-split'),
        done: (d) => !d.enabled('#gmWorks [data-act="merge"]'),
      },
      {
        id: 'report', at: (d) => slot(d, '#gmWorks [data-f="report"]', rawReport(d)), title: '자문 대상의 이름을 다듬으세요', do: 'type',
        eg: '고전압 차단기 절연 설계 보고서', optional: true,
        say: '파일 이름이 그대로 들어와 있습니다. 메일과 공문에 쓰이니 보고서 이름으로 고치세요.',
        when: (d) => !d.last('.gmc-split'),
        done: (d) => !rawReport(d),
      },
      {
        id: 'topic', at: (d) => slot(d, '#gmWorks [data-f="topic"]'), title: '무엇을 물을지 적으세요', do: 'type',
        eg: '절연 설계의 타당성 검토', optional: true,
        say: '이 건의 자문 내역입니다. 메일과 공문의 표에 들어가고, 의견서 문항도 이 범위로 만듭니다.',
        done: (d) => full(d, '#gmWorks [data-f="topic"]'),
      },
      {
        id: 'all', at: '#gmWorks .gmc-bulk', title: '자문 방식을 한꺼번에 고르세요', do: 'choose', among: 'button', optional: true,
        say: '서면은 한 사람 한 건에 20만원이고, 대면·온라인은 등급과 시간으로 셈합니다. 건마다 다르면 아래에서 고릅니다.',
      },
      {
        id: 'method', at: '#gmWorks [data-f="method"]', title: '자문 방식을 고르세요', do: 'select', optional: true,
        say: '서면은 한 사람 한 건에 20만원이고, 대면·온라인은 등급과 시간으로 셈합니다.',
        when: (d) => !d.shown('#gmWorks .gmc-bulk'),
        done: (d) => d.filled('#gmWorks [data-f="method"]'),
      },
      {
        // ‘동일 금액’을 고른 건에만 나오는 칸.
        id: 'flat', at: (d) => slot(d, '#gmWorks [data-f="fee"]'), title: '한 사람에게 줄 금액을 적으세요', do: 'type', eg: '300,000', optional: true,
        say: '등급과 시간을 보지 않고 맡은 위원마다 이 금액으로 셈합니다. 비워 두면 흐린 글씨의 금액입니다.',
        done: (d) => full(d, '#gmWorks [data-f="fee"]'),
      },
      {
        id: 'hours', at: (d) => slot(d, '#gmWorks [data-f="hours"]'), title: '자문 시간을 적으세요', do: 'type', eg: '2', optional: true,
        say: '등급별이면 시간당 금액에 곱하고, 위원별 메일에도 적힙니다. 비워 두면 1시간이고, 30분은 0.5로 적습니다.',
        done: (d) => full(d, '#gmWorks [data-f="hours"]'),
      },
      {
        id: 'opinion', at: '.gmo-box [data-op="auto"], .gmo-box [data-op="manual"]', title: '의견서 양식도 만들어 두세요', do: 'click', optional: true,
        say: '위원이 답할 25문항입니다. 만들어 두면 메일과 공문에 저절로 붙습니다. 없어도 됩니다.',
        when: (d) => !unmade(d) && !brewing(d),
        done: (d) => !d.shown('.gmo-box [data-op="auto"], .gmo-box [data-op="manual"]'),
      },
      ...missing('remake', (d) => !d.last('#gmViewWorks')),
      ...goOn('works'),
    ],
    qa: [
      { q: '자문료는 어떻게 계산되나요?', a: '서면은 위원 한 사람이 한 건을 맡을 때 20만원입니다. 대면·온라인은 등급의 시간당 금액(S 50만·AAA 40만·AA 30만·A 20만원)에 시간을 곱하고, 시간을 비우면 1시간입니다.' },
      { q: 'ZIP이나 파일 여러 개를 한꺼번에 넣어도 되나요?', a: '됩니다. ZIP은 풀어서 보여 주고 파일마다 자문 건을 하나씩 만듭니다. 양식이나 의뢰서로 보이는 파일은 자문 대상에서 저절로 빠지고, 파일 줄의 메뉴에서 바꿀 수 있습니다.' },
    ],
  },

  /* ---------------------------------------------------------- 자문위원 */
  {
    id: 'consult.experts', mode: 'gongmun', title: '자문위원',
    about: '위원의 이름·소속·메일을 넣고, 누가 어느 건을 볼지와 등급을 정하는 탭입니다.',
    when: (d) => tab(d, '#gmExperts'),
    key: card,
    enter: way('experts', '#gmExperts'),
    can: [
      { label: '위원 한 명 더 적기', at: '#gmExperts [data-act="add-expert"]', say: '빈 줄이 하나 생깁니다. 이름부터 적으세요.' },
      { label: '명단 붙여 넣기', at: '#gmExperts .gm-drop', do: 'drop', say: '표·메일·이력서 글을 복사해 이 탭에서 Ctrl+V 하면 뽑아 채웁니다. 적는 칸 밖에서 붙여 넣으세요.' },
      { label: '모두에게 같은 건 맡기기', at: '#gmExperts [data-legend] [data-act="all"]', say: '누르면 모든 위원에게 그 건을 맡기고, 한 번 더 누르면 뗍니다.' },
      { label: '등급 기준 보기', at: '#gmExperts .gmc-grades > summary', say: '등급마다의 시간당 금액과 어떤 분이 해당하는지 나옵니다.' },
      { label: '위원 빼기', at: '#gmExperts [data-act="del-expert"]', say: '줄 끝의 × 를 누르면 그 위원만 빠집니다.' },
    ],
    steps: [
      {
        id: 'wait', at: '#gmExperts .gmc-intake[aria-busy="true"]', title: '명단을 읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '이름·소속·직위·메일을 뽑아 줄마다 채웁니다.',
      },
      {
        id: 'fail', at: '#gmExperts .gmc-status.bad', title: '읽지 못한 까닭을 보세요', do: 'look', optional: true,
        say: '명단을 읽지 못해도 직접 적으면 됩니다.',
      },
      {
        id: 'add', at: '#gmExperts [data-act="add-expert"]', title: '‘위원 추가’를 눌러 직접 적으세요', do: 'click',
        say: '빈 줄이 하나 생깁니다. 이름과 메일 주소를 적으면 됩니다.',
        when: (d) => d.shown('#gmExperts .gmc-status.bad') && !d.shown('#gmExperts [data-expert]'),
      },
      {
        id: 'list', at: '#gmExperts .gm-drop', title: '위원 명단이나 이력서를 넣으세요', do: 'drop',
        say: '파일을 끌어다 놓거나 글을 붙여 넣으면(Ctrl+V) 뽑아 채웁니다. 직접 적으려면 ‘위원 추가’를 누르세요.',
        when: (d) => !d.shown('#gmExperts .gmc-status.bad'),
        done: (d) => d.shown('#gmExperts [data-expert]'),
      },
      {
        id: 'name', at: (d) => cell(d, '[data-f="name"]'), title: '위원의 이름을 적으세요', do: 'type', eg: '홍길동',
        say: '이름이 있어야 자문료와 공문의 표에 들어갑니다.',
        done: (d) => cellFull(d, '[data-f="name"]'),
      },
      {
        id: 'org', at: (d) => cell(d, '[data-f="org"]'), title: '소속을 적으세요', do: 'type', eg: '한국대학교 전기공학과', optional: true,
        say: '공문에 이름과 함께 들어갑니다.',
        done: (d) => cellFull(d, '[data-f="org"]'),
      },
      {
        id: 'title', at: (d) => cell(d, '[data-f="title"]'), title: '직위를 적으세요', do: 'type', eg: '교수', optional: true,
        say: '메일의 첫 줄에서 이 호칭으로 부릅니다.',
        done: (d) => cellFull(d, '[data-f="title"]'),
      },
      {
        id: 'grade', at: (d) => cell(d, 'select[data-f="grade"]:not(.off)'), title: '등급을 고르세요', do: 'select',
        say: '대면·온라인 자문료는 이 등급의 시간당 금액으로 셈합니다. 어느 등급인지는 위의 ‘등급 기준’에 있습니다.',
        done: (d) => cellFull(d, 'select[data-f="grade"]:not(.off)'),
      },
      {
        id: 'email', at: (d) => cell(d, '[data-f="email"]'), title: '메일 주소를 적으세요', do: 'type', eg: 'hong@example.com',
        say: '자료를 보낼 주소이고, 온 회신도 이 주소로 찾습니다.',
        done: (d) => cellFull(d, '[data-f="email"]'),
      },
      {
        id: 'reply', at: (d) => cell(d, '[data-f="replyBy"]'), title: '회신 기한을 고르세요', do: 'type', optional: true,
        say: '메일에 언제까지 달라고 적히고, 공문의 자문 일자에도 들어갑니다. 위원마다 달라도 됩니다.',
        done: (d) => cellFull(d, '[data-f="replyBy"]'),
      },
      {
        id: 'pick', at: (d) => cell(d, '.gmc-picks'), title: '맡을 건을 누르세요', do: 'choose', among: '[data-act="pick"]',
        say: '번호가 ‘자문 파일’ 탭의 건입니다. 켠 건만 이 위원의 메일 표와 자문료에 들어갑니다.',
        when: (d) => !!cell(d, '[data-act="pick"]'),
        done: (d) => !!cell(d, '[data-act="pick"][aria-pressed="true"]'),
      },
      {
        id: 'another', at: (d) => hole(another(d)), title: '다음 위원도 마저 적으세요', do: 'click', done: () => false,
        say: '이름이나 메일 주소가 빠진 위원이 더 있습니다. 부르지 않을 위원이면 줄 끝의 × 를 눌러 빼세요.',
      },
      {
        id: 'orphan', at: orphan, title: '맡은 위원이 없는 건을 맡기세요', do: 'click', done: () => false, when: orphaned,
        say: '이 번호의 건은 아직 아무도 맡지 않아 메일의 표와 자문료에서 빠집니다. 맡을 위원의 줄에서 번호를 누르세요.',
      },
      ...goOn('experts'),
    ],
    qa: [
      { q: '명단은 어떤 모양으로 붙여 넣나요?', a: '정해진 모양은 없습니다. 표·메일·이력서 글을 그대로 붙여 넣으면 Claude가 뽑습니다. Claude 연결이 없으면 한 줄에 한 사람씩 읽으니 줄을 나눠 붙이세요.' },
      { q: '등급을 고르지 않으면 어떻게 되나요?', a: '‘자문 내역’ 탭의 ‘기본 단가 (원)’으로 셈하고, 그것도 비어 있으면 한 건에 20만원으로 봅니다. 서면 자문은 등급과 상관없이 20만원입니다.' },
      { q: '메일을 보낸 뒤 위원만 더 부르려면?', a: '카드 위의 ‘위원 추가 카드’를 누르세요. 과제·주제·파일은 그대로이고 위원만 비운 카드가 생겨, 메일과 공문을 따로 씁니다.' },
    ],
  },

  /* ---------------------------------------------------------- 자문 내역 */
  {
    id: 'consult.draft', mode: 'gongmun', title: '자문 내역',
    about: '자문 목적과 사유를 적고, 자문료와 결재선이 맞는지 보는 탭입니다.',
    when: (d) => tab(d, '#gmDraft'),
    key: card,
    enter: way('draft', '#gmDraft'),
    can: [
      { label: '자문료 고치기', at: '#gmWorkFees', do: 'choose', say: '건마다 방식·지급 기준·시간을 바꾸면 다시 셈합니다. 공문에는 이 합이 들어가고, 전체 예산 칸을 직접 고쳐도 바뀌지 않습니다.' },
      { label: '말로 고치기', at: '#gmAgentInput', do: 'type', eg: '사유를 시험 장비 검증 쪽으로 다시 써 줘', say: '적은 말대로 이 탭의 칸과 공문의 제목·본문을 고칩니다. Claude가 이어져 있어야 합니다.' },
      { label: '부서장·부서 바꾸기', at: '#gmPresetBox > summary', say: '맨 아래 ‘공문 설정’에 있습니다. 한 번 적어 두면 모든 공문에 씁니다.' },
      { label: '넓은 화면에서 쓰기', at: '#gmCompare', say: '크롬 탭에 열려 읽은 내용을 옆에 두고 적을 수 있습니다.' },
      { label: '공문부터 쓰기', go: 'consult.doc' },
    ],
    steps: [
      {
        id: 'noproject', at: '#gmPick [data-act="rnd"]', title: '과제를 먼저 더하세요', do: 'click',
        say: 'R&D 탭으로 갑니다. 과제를 더하고 돌아오면 이 자리에 나와 고를 수 있습니다.',
        when: (d) => lacks(d, /과제 등록/),
      },
      {
        id: 'project', at: '#gmPick', title: '어느 과제의 자문인지 고르세요', do: 'choose', among: '.gm-pick',
        say: '과제 개요·결재선·자문 사유가 이 과제로 만들어집니다. 고르면 이 카드에 고정됩니다.',
        when: (d) => lacks(d, /과제 선택/),
        done: () => false,
      },
      {
        id: 'purpose', at: '#gmFields [data-key="purpose"]', title: '자문 목적을 적으세요', do: 'type', eg: '차단기 절연 설계의 타당성 검증',
        say: '무엇을 얻으려는 자문인지 짧은 구절로 적습니다. 공문에 그대로 들어갑니다.',
        done: (d) => d.filled('#gmFields [data-key="purpose"]'),
      },
      {
        // 사유를 맡겼거나 에이전트가 답하는 동안 — 둘 다 이 단추의 글이 바뀐다.
        id: 'wait', at: '#gmFields [data-act="reason"]', title: 'Claude가 쓰는 동안 기다리세요', do: 'look', done: () => false,
        say: '과제의 내용을 보고 쓰고 있습니다. 다 쓰면 칸에 저절로 들어갑니다.',
        when: (d) => d.says('#gmFields [data-act="reason"]', /쓰는 중/),
      },
      {
        id: 'ai', at: '#gmFields [data-act="reason"]', title: '사유는 단추로 쓸 수 있습니다', do: 'click', optional: true,
        say: 'Claude가 과제의 연구 내용을 보고 자문 사유를 써 줍니다. 쓴 글은 고칠 수 있습니다.',
        when: (d) => d.enabled('#gmFields [data-act="reason"]') && !d.shown('#gmAgent.off') && !d.filled('#gmFields [data-key="reason"]'),
      },
      {
        // 까닭은 맨 위 참고 문서 칸에 적혀, 단추만 보고 있으면 아무 일도 없는 것 같다.
        id: 'noai', at: '#gmStatus.error', title: '사유를 쓰지 못한 까닭을 보세요', do: 'look', optional: true,
        say: '붉은 글이 까닭입니다. 잠시 뒤 단추를 다시 누르거나, 사유 칸에 직접 적으면 됩니다.',
        when: (d) => d.last('#gmFields [data-act="reason"]') && !d.filled('#gmFields [data-key="reason"]'),
      },
      {
        id: 'reason', at: '#gmFields [data-key="reason"]', title: '자문 사유를 적으세요', do: 'type', eg: '시제품 제작에 앞서 절연 설계를 외부 전문가에게 검증받을 필요가 있음',
        say: '이 자문이 과제에 왜 필요한지 한두 문장으로 적습니다.',
        done: (d) => d.filled('#gmFields [data-key="reason"]'),
      },
      {
        id: 'fees', at: '#gmWorkFees', title: '건별 자문료가 맞는지 보세요', do: 'look', optional: true,
        say: '방식과 등급·시간으로 셈한 금액입니다. 다르면 여기서 바로 고칩니다.',
      },
      {
        id: 'unit', at: '#gmFields [data-key="unit"]', title: '기본 단가를 적으세요', do: 'type', eg: '300,000',
        say: '등급이 없는 위원의 한 건 금액입니다. 이것이 있어야 전체 예산이 나옵니다.',
        when: (d) => lacks(d, /자문료/) && !LEFT.experts(d),
        done: (d) => d.filled('#gmFields [data-key="unit"]'),
      },
      {
        id: 'lead', at: '#tabRnd', title: 'R&D 탭에서 과제책임자를 적으세요', do: 'click',
        say: '결재선의 합의자입니다. 그 과제의 과제 정보에 이름을 적고 돌아오면 됩니다.',
        when: (d) => lacks(d, /합의자/),
      },
      {
        id: 'boss', at: '#gmLine button[data-preset]', title: '빠진 결재자의 이름을 넣으세요', do: 'click', done: () => false,
        say: '누르면 맨 아래 ‘공문 설정’에서 그 칸이 열립니다. 한 번 적으면 다음 공문에도 씁니다.',
      },
      {
        id: 'preset', at: (d) => (d.open('#gmPresetBox') ? slot(d, '#gmDept, #gmHead') : d.first('#gmPresetBox > summary')), title: '‘공문 설정’에서 부서를 적으세요', do: 'click', done: () => false,
        say: '맨 아래에 접혀 있습니다. 부서와 부서장을 한 번 적어 두면 모든 공문에 씁니다.',
        when: (d) => lacks(d, UNSET) && !d.shown('#gmLine button[data-preset]'),
      },
      {
        id: 'docno', at: (d) => (d.open('#gmPresetBox') ? d.first('#gmDocNoHint select') || d.first('#gmDocNo') : d.first('#gmPresetBox > summary')), title: '문서번호 코드를 골라 두세요', do: 'click', done: () => false,
        say: '부서 이름으로는 코드를 하나로 정하지 못했습니다. 맨 아래 ‘공문 설정’을 펴고 목록에서 내 부서를 고르세요.',
        when: (d) => lacks(d, /문서번호 부서/) && !lacks(d, UNSET),
      },
      {
        id: 'alias', at: '#gmNeed', title: '과제 별명은 없어도 됩니다', do: 'look', optional: true,
        say: 'R&D 탭의 그 과제에 별칭을 적어 두면 공문 제목에 긴 과제명 대신 들어갑니다. 급하지 않으면 넘어가세요.',
        when: (d) => lacks(d, /과제 별명/),
      },
      ...goOn('draft'),
    ],
    qa: [
      { q: '남은 것 줄에 있는 것을 꼭 다 채워야 하나요?', a: '비운 채로도 공문은 써지지만 그 자리가 대괄호로 남거나 결재선이 빠지니 올리기 전에 채우세요. 메일은 받는 사람과 부서, 자문 일자(또는 회신 기한)만 있으면 먼저 보낼 수 있습니다.' },
      { q: '전체 예산이 이상해요', a: '건마다 방식·등급·시간을 확인하세요. 맡은 위원이 없는 건은 금액이 들어가지 않습니다. 전체 예산 칸을 직접 고쳐도 공문과 결재선에는 건별 금액의 합이 들어갑니다.' },
    ],
  },

  /* ---------------------------------------------------------- 공문작성 */
  {
    id: 'consult.docAfter', mode: 'gongmun', title: '자문 후 공문',
    about: '메일로 받은 자문의견서를 한 파일로 붙여, 자문을 마친 뒤의 공문을 씁니다.',
    when: (d) => tab(d, '#gmDoc') && d.on('#gmStageAfter'),
    key: card,
    can: [
      { label: '자문 전 공문으로 바꾸기', at: '#gmStageBefore', say: '자문을 받기 전에 올리는 품의입니다. 고친 제목과 본문은 전·후가 따로 남습니다.' },
      { label: '온 회신 확인하기', go: 'mail.home' },
      { label: '여러 카드 한 공문으로', at: '#gmMerge > summary', say: '같은 과제의 다른 카드에서 위원을 골라 한 공문으로 올립니다.' },
      { label: '공개범위·결재선 보기', at: '#gmSetBox > summary', say: '이 공문에만 쓸 전결권자·보존년한·공개범위를 바꿀 수 있습니다.' },
      { label: '고친 글 되돌리기', at: '#gmRegen', say: '직접 고친 제목과 본문을 버리고 앞 탭의 내용으로 다시 만듭니다.' },
    ],
    steps: [
      ...writing,
      { ...finish, id: 'sent', title: '상신하고 닫았으면 ‘완료’를 누르세요', optional: true, when: (d) => shut(d) && d.enabled('#gmDone') },
      { ...already, when: (d) => kept(d, 'after') || shut(d) },
      {
        id: 'mailbox', at: '#gmOpinionsText.error', title: '메일을 읽지 못했습니다', do: 'look', optional: true,
        say: '설정의 ‘연결’에서 Outlook이 이어져 있는지 확인하고 ‘회신 새로고침’을 누르세요.',
        when: (d) => fresh(d, 'after'),
      },
      {
        id: 'send', ...TABS.mail, do: 'click', when: (d) => fresh(d, 'after') && empty(d) && !mailed(d),
        say: '공문에 붙일 의견서가 아직 한 부도 없습니다. 위원에게 메일부터 보내세요.',
      },
      {
        id: 'waiting', at: '#gmOpinions', title: '의견서가 와야 공문을 쓸 수 있습니다', do: 'look', done: () => false,
        say: '아직 한 부도 오지 않았습니다. 방금 왔으면 ‘회신 새로고침’을 누르세요.',
        when: (d) => fresh(d, 'after') && empty(d) && mailed(d),
      },
      {
        id: 'opinions', at: '#gmOpinions', title: '의견서가 다 왔는지 확인하세요', do: 'look',
        say: '빠진 것이 있는 위원은 이름 옆에 무엇이 빠졌는지 적혀 있습니다. 방금 왔으면 ‘회신 새로고침’을 누르세요.',
        when: (d) => fresh(d, 'after') && !empty(d) && !d.shown('#gmOpinionsText.error'),
        done: (d) => d.shown('#gmOpinionsText b') && !d.shown('#gmOpinionsText small'),
      },
      {
        id: 'scope', at: '#gmScope', title: '공개범위를 확인하세요', do: 'select', fold: true, optional: true,
        say: '신분증·통장 사본 같은 위원의 개인 서류도 함께 붙습니다. 볼 수 있는 사람을 여기서 정합니다.',
        when: (d) => fresh(d, 'after') && !docOf(d, 'before'),
        done: (d) => d.last('#gmScope'),
      },
      { ...text, when: (d) => fresh(d, 'after') },
      { ...write, when: (d) => fresh(d, 'after') },
      { ...finish, when: (d) => d.enabled('#gmDone') && !d.shown('#gmDone.danger') && !shut(d) },
      {
        id: 'close', at: '#gmCardList .gm-card-tools', title: '다 끝났으면 카드의 점 세 개를 누르세요', do: 'click',
        say: '거기서 ‘완료 표시’를 누르면 끝난 카드로 접힙니다. 적은 내용은 그대로 남습니다.',
        when: (d) => kept(d, 'after'),
      },
    ],
    qa: [
      { q: '의견서가 덜 왔는데 써도 되나요?', a: '한 부라도 왔으면 쓸 수 있고, 빠진 위원은 작성이 끝난 뒤 알려 줍니다. 한 부도 없으면 공문을 쓰지 않습니다.' },
      { q: '개인 서류까지 붙는 까닭은요?', a: '자문 전 공문이 없는 카드는 이 공문 하나로 끝나므로 위원의 개인 서류도 함께 붙입니다. 자문 전 공문을 올렸으면 의견서만 붙습니다.' },
    ],
  },

  {
    id: 'consult.doc', mode: 'gongmun', title: '자문 전 공문',
    about: '자문을 받겠다는 품의를 씁니다. 보고서와 의견서 양식이 함께 붙습니다.',
    when: (d) => tab(d, '#gmDoc'),
    key: card,
    enter: way('doc', '#gmDoc'),
    can: [
      { label: '자문 후 공문으로 바꾸기', at: '#gmStageAfter', say: '의견서를 받은 뒤에 올리는 공문입니다. 메일로 온 의견서를 한 파일로 붙입니다.' },
      { label: '말로 고치기', at: '#gmAgentInput', do: 'type', eg: '제목을 더 짧게 줄여 줘', say: '적은 말대로 제목과 본문을 고칩니다. Claude가 이어져 있어야 합니다.' },
      { label: '전결·보존기간 바꾸기', at: '#gmSetBox > summary', say: '이 공문에만 쓸 전결권자·보존년한·공개범위를 바꿀 수 있습니다.' },
      { label: '고친 글 되돌리기', at: '#gmRegen', say: '직접 고친 제목과 본문을 버리고 앞 탭의 내용으로 다시 만듭니다.' },
      { label: '여러 카드 한 공문으로', at: '#gmMerge > summary', say: '같은 과제의 다른 카드에서 위원을 골라 한 공문으로 올립니다.' },
      { label: '올린 공문 상태 보기', at: '#gmHistBox > summary', say: '펼치면 내가 올린 공문과 결재 상태를 읽어 옵니다.' },
    ],
    steps: [
      ...writing,
      {
        id: 'stage', at: '#gmStage .gm-tpl-mode', title: '자문 전인지 후인지 고르세요', do: 'choose', among: 'button', optional: true,
        say: '받기 전에 품의하면 ‘자문 전’, 의견서를 받은 뒤 올리면 ‘자문 후’입니다. 둘 중 하나만 하면 됩니다.',
        when: (d) => fresh(d, 'before'),
      },
      { ...already, when: (d) => kept(d, 'before') || shut(d) },
      {
        id: 'fill-works', ...TABS.works, do: 'click', when: (d) => fresh(d, 'before') && !brewing(d) && (unmade(d) || unbuilt(d)),
        say: '의견서가 빠졌거나 붙일 파일을 만들지 못해 이대로는 공문이 써지지 않습니다. 그 탭에서 의견서부터 마무리하세요.',
      },
      { ...text, when: (d) => fresh(d, 'before') },
      {
        id: 'making', at: '#gmWrite', title: '의견서가 다 만들어질 때까지 기다리세요', do: 'look', done: () => false,
        say: '‘자문 파일’ 탭에서 의견서를 만드는 중이라 아직 공문이 써지지 않습니다. 다 만들면 저절로 다음을 알려 드립니다.',
        when: (d) => fresh(d, 'before') && brewing(d),
      },
      { ...write, when: (d) => fresh(d, 'before') && !brewing(d) },
      ...goOn('doc', { mail: '위원에게 보낼 글과 첨부가 만들어져 있습니다. ‘완료’는 자문을 끝내는 단추이니 의견서까지 받은 뒤에 누르세요.' }),
      {
        id: 'reply', at: '#tabMail', title: '회신은 위의 ‘메일’ 탭에서 보세요', do: 'click',
        say: '위원마다 온 의견서와 빠진 서류를 보여 줍니다. 다 끝나면 카드의 점 세 개에서 완료로 두세요.',
        when: (d) => nextTab(d, 'doc') === 'doc' && docOf(d, 'before'),
      },
    ],
    qa: [
      { q: '‘자문 전’과 ‘자문 후’ 중 무엇을 써야 하나요?', a: '둘 중 하나만 하면 됩니다. 자문을 받기 전에 품의를 올리면 ‘자문 전’, 의견서를 받은 뒤 자문료 지급까지 한 번에 올리면 ‘자문 후’입니다.' },
      { q: '카드에 ‘상신 미확인’이라고 나와요', a: '공문 창에 내용만 넣고 아직 상신을 확인하지 못했다는 뜻입니다. 창에서 상신하고 패널로 돌아오면 바뀝니다. 그대로면 ‘공문 이력’의 ‘새로고침’을 누르세요.' },
      { q: '‘공문 작성’을 누르면 바로 결재가 올라가나요?', a: '아니요. 새 공문 창에 내용과 첨부만 넣습니다. ‘공문 보기’로 창을 열어 확인하고 상신은 직접 누릅니다.' },
    ],
  },

  /* ---------------------------------------------------------- 메일 */
  {
    id: 'consult.mailTpl', mode: 'gongmun', title: '공통 메일 틀',
    about: '모든 자문 메일에 쓰는 제목과 본문의 기본 글을 고치는 곳입니다.',
    when: (d) => tab(d, '#gmMailTpl'),
    key: card,
    can: [
      { label: '처음 글로 되돌리기', at: '#gmMailTplReset', say: '처음에 들어 있던 글을 불러옵니다. 저장하기 전에는 바뀌지 않습니다.' },
      { label: '고치지 않고 나가기', at: '#gmMailTplCancel', say: '쓰던 메일로 돌아갑니다.' },
    ],
    steps: [
      {
        id: 'fail', at: '#gmMailTplStatus.bad', title: '저장하지 못한 까닭을 보세요', do: 'look', optional: true,
        say: '고친 글은 그대로 남아 있습니다. 잠시 뒤 ‘저장하고 적용’을 다시 누르세요.',
        when: unsaved,
      },
      {
        id: 'subject', at: '#gmMailTplSubject', title: '제목을 고치세요', do: 'type', optional: true,
        say: '중괄호로 묶인 자리는 보낼 때 카드의 내용으로 바뀝니다. 그대로 두어도 됩니다.',
        done: (d) => d.last('#gmMailTplSubject'),
      },
      {
        id: 'body', at: '#gmMailTplBody', title: '본문을 고치세요', do: 'type', optional: true,
        say: '중괄호 밖의 글은 마음대로 고치세요. 표와 첨부 목록이 들어갈 자리는 다른 줄로 옮겨도 됩니다.',
        done: (d) => d.last('#gmMailTplBody'),
      },
      {
        // 글이 맞지 않으면 패널이 그 칸으로 데려간다 — 까닭은 화면 밖(맨 아래)에 적혀 있다.
        id: 'fix', at: (d) => d.first(d.last('#gmMailTplSubject') ? '#gmMailTplSubject' : '#gmMailTplBody'), title: '아래 붉은 글대로 고치세요', do: 'type', done: () => false,
        say: '아직 저장되지 않았습니다. 까닭은 맨 아래 ‘저장하고 적용’ 위에 적혀 있습니다.',
        when: (d) => d.shown('#gmMailTplStatus.bad') && !unsaved(d),
      },
      {
        id: 'vars', at: '#gmMailTplVars', title: '저절로 채울 자리를 넣으세요', do: 'choose', among: 'button', optional: true,
        say: '본문에 커서를 두고 누르면 그 자리에 들어갑니다. 위원 이름이나 자문 일자가 알맞게 채워집니다.',
      },
      {
        id: 'preview', at: '#gmMailTplPreview', title: '채워진 모습을 확인하세요', do: 'click', optional: true,
        say: '위원 이름과 표가 들어간 글을 보여 줍니다. 아직 저장되지는 않습니다.',
        when: (d) => !d.on('#gmMailTplPreview'),
      },
      {
        id: 'seen', at: '#gmMailTplResult', title: '이대로 괜찮은지 읽어 보세요', do: 'look', optional: true,
        say: '고칠 것이 있으면 위의 ‘템플릿 편집’을 누르세요.',
      },
      {
        id: 'save', at: '#gmMailTplSave', title: '‘저장하고 적용’을 누르세요', do: 'click', done: () => false,
        say: '다른 자문 카드의 메일도 이 틀을 씁니다.',
        care: '이 카드의 메일에서 직접 고친 글은 새 틀로 바뀝니다.',
      },
    ],
  },

  {
    id: 'consult.mail', mode: 'gongmun', title: '자문 요청 메일',
    about: '위원에게 자문 자료와 의견서 양식을 보내는 탭입니다. 온 회신은 맨 위의 ‘메일’ 탭에 모입니다.',
    when: (d) => tab(d, '#gmMail'),
    key: card,
    enter: way('mail', '#gmMail'),
    can: [
      { label: '초안만 만들어 두기', at: '#gmMailDraft', say: '보내지 않고 Outlook 임시보관함에 새 초안으로 넣습니다. 열어 보고 거기서 보내도 됩니다.' },
      { label: '늘 쓰는 문구 고치기', at: '#gmMailTplOpen', say: '모든 자문 메일에 쓰는 제목과 본문의 틀을 엽니다.' },
      { label: '참조 넣기', at: '#gmMailCc', do: 'type', eg: 'kim@example.com', say: '여러 명이면 쉼표로 이어 적습니다.' },
      { label: '작은 PDF로 바꿔 붙이기', at: '#gmMailPdfPick', say: '보고서와 이름이 같은 작은 PDF를 고르면 메일에만 그것을 붙입니다. 공문의 원본은 그대로입니다.' },
      { label: '직접 보낸 메일 알리기', at: '#gmMailComplete', say: 'Outlook에서 보냈으면 누르세요. 보낸 편지함에서 찾아 회신 추적에 넣고, 다시 보내지는 않습니다.' },
      { label: '온 회신 보기', go: 'mail.home' },
    ],
    steps: [
      {
        id: 'again', at: '#gmMailSend.armed', title: '맞으면 한 번 더 누르세요', do: 'click', done: () => false,
        say: '5초가 지나면 처음으로 돌아갑니다. 고칠 것이 있으면 그냥 두세요.',
        care: '누르면 위원에게 메일이 실제로 나갑니다. 되돌릴 수 없습니다.',
      },
      {
        id: 'sending', at: '#gmMailStatus.busy', title: '다 보낼 때까지 패널을 열어 두세요', do: 'look', done: () => false,
        say: '위원별로 보내면 한 통씩 5분 간격으로 나가고, 그동안 다른 자문 카드는 열 수 없습니다. 멈추려면 ‘남은 발송 중지’를 누르세요.',
        when: (d) => /보내는 중|발송|등록 중/.test(d.text('#gmMailStatus.busy')),
      },
      {
        id: 'asking', at: '#gmMailStatus.busy', title: '답이 올 때까지 기다리세요', do: 'look', done: () => false,
        say: 'Outlook에 묻고 있습니다. 곧 이 자리에 결과가 나옵니다.',
        when: (d) => !/보내는 중|발송|등록 중/.test(d.text('#gmMailStatus.busy')),
      },
      {
        id: 'login', at: '#gmMailStatus [data-auth]', title: '‘Outlook 로그인’을 누르세요', do: 'click', done: () => false,
        say: '로그인이 풀려 있습니다. 로그인하고 돌아와 누르던 단추를 다시 누르세요.',
      },
      {
        id: 'untracked', at: '#gmMailStatus.bad', title: 'Outlook 보낸 편지함부터 확인하세요', do: 'look', optional: true,
        say: '보낸 메일을 회신 추적에 넣지 못했습니다. 보낸 편지함에 그 메일이 있으면 다시 보내지 말고 추적에만 넣으면 됩니다.',
        when: untracked,
      },
      {
        id: 'recheck', at: '#gmMailComplete:enabled', title: '고친 뒤 ‘메일 보내기 완료’를 누르세요', do: 'click', done: () => false,
        say: '제목과 받는 사람을 보낸 메일과 똑같이 맞춥니다. 메일을 다시 보내지는 않습니다. 그래도 안 되면 맨 위 ‘메일’ 탭에서 등록하세요.',
        when: untracked,
      },
      {
        id: 'down', at: '#gmMailStatus.bad', title: '메일 서버부터 켜세요', do: 'look', optional: true, when: downed,
        say: '이 PC의 메일 서버에 닿지 않아 보내지 못했습니다. 켠 뒤 누르던 단추를 다시 누르세요. 그래도 안 되면 설정의 ‘연결’에서 확인하세요.',
      },
      {
        id: 'fail', at: '#gmMailStatus.bad', title: '안 된 까닭을 읽어 보세요', do: 'look', optional: true,
        say: '빠진 것을 채우면 다시 보낼 수 있습니다. 보냈는지 모르겠으면 Outlook 보낸 편지함부터 확인하세요.',
        // ‘…하고 있습니다’ 는 못 한 것이 아니라 아직 만드는 중이라는 말이다 — 아래 ready 가 맡는다.
        when: (d) => !untracked(d) && !downed(d) && !/하고 있습니다/.test(d.text('#gmMailStatus.bad')),
      },
      {
        id: 'drafted', at: '#gmMailComplete:enabled', title: 'Outlook에서 보낸 뒤 여기를 누르세요', do: 'click',
        say: '초안을 임시보관함에 넣었습니다. 보낸 뒤 ‘메일 보내기 완료’를 누르면 회신을 추적합니다.',
        when: (d) => /임시보관함/.test(d.text('#gmMailStatus.ok')),
      },
      {
        id: 'reply', at: '#tabMail', title: '회신은 맨 위 ‘메일’ 탭에서 보세요', do: 'click', optional: true,
        say: '위원마다 온 의견서와 빠진 서류를 보여 줍니다. 다 모이면 여기로 돌아와 공문을 쓰세요.',
        when: mailed,
      },
      {
        id: 'mode', at: '#gmMailMode', title: '한 통으로 보낼지 정하세요', do: 'choose', among: 'button', optional: true,
        say: '‘위원별로’는 위원마다 이름으로 인사하고 그 위원이 맡은 문건만 적어 따로 보냅니다.',
        when: (d) => sendable(d) && !gone(d) && d.nodes('#gmExperts [data-expert]').length > 1,
      },
      {
        id: 'rest', at: '#gmMailPeople', title: '이미 보낸 위원은 체크를 푸세요', do: 'choose', among: '[data-key]', optional: true,
        say: '체크한 위원에게만 갑니다. Outlook에서 직접 보낸 위원은 체크가 남아 있을 수 있습니다.',
        when: (d) => sendable(d) && gone(d) && d.shown('#gmMailPeople [data-key]:enabled'),
      },
      {
        id: 'address', at: '#gmViewExperts', title: '‘자문위원’에서 메일 주소를 적으세요', do: 'click',
        say: '메일 주소가 없는 위원에게는 보내지 않습니다. 적고 돌아오면 여기에 바로 나옵니다.',
        when: (d) => sendable(d) && d.shown('#gmMailPeople .gm-mail-empty, #gmMailPeople .nomail'),
      },
      {
        id: 'to', at: '#gmMailTo', title: '받는 사람을 적으세요', do: 'type', eg: 'hong@example.com',
        say: '‘자문위원’ 탭에 메일 주소를 적으면 저절로 들어옵니다. 여기에 바로 적어도 됩니다.',
        when: sendable,
        done: (d) => d.filled('#gmMailTo') && !/받는 사람의/.test(short(d)),
      },
      {
        id: 'who', at: '#gmMailPeople', title: '보낼 위원을 체크하세요', do: 'choose', among: '[data-key]',
        say: '체크한 위원에게 한 통씩 갑니다. 이름을 누르면 그 위원에게 갈 글이 아래에 나옵니다.',
        when: (d) => sendable(d) && d.shown('#gmMailPeople [data-key]:enabled'),
        done: (d) => d.nodes('#gmMailPeople [data-key]').some((n) => n.checked && !n.disabled),
      },
      {
        id: 'date', ...TABS.read, do: 'click', when: (d) => sendable(d) && IN_READ.test(short(d)),
        say: '메일에 넣을 자문 주제나 일자가 비어 있습니다. 그 탭에서 채우면 본문에 바로 들어갑니다.',
      },
      {
        id: 'ready', at: '#gmMailNeed', title: '첨부가 준비될 때까지 기다리세요', do: 'look', done: () => false,
        say: '의견서나 자문 파일을 메일에 붙일 꼴로 만들고 있습니다. 끝나면 이 줄이 사라집니다.',
        when: (d) => sendable(d) && /하고 있습니다/.test(short(d)),
      },
      {
        id: 'forms', at: '#gmViewWorks', title: '‘자문 파일’에서 첨부를 확인하세요', do: 'click',
        say: '의견서나 자문 파일이 아직 준비되지 않아 보낼 수 없습니다. 무엇이 문제인지는 아래 남은 것 줄에 있습니다.',
        when: (d) => sendable(d) && /의견서를 (만들어|확인해)|자문 파일을 확인해|지 못했습니다/.test(short(d)),
      },
      {
        id: 'size', at: ['#gmMailFiles .over', '#gmMailFiles .gm-mail-total', '#gmMailFiles'], title: '첨부를 줄이세요', do: 'look', done: () => false,
        say: '20개, 모두 25MB까지 됩니다. ‘자문 파일’ 탭에서 ‘메일 첨부’를 끄거나 작은 PDF로 바꾸세요.',
        when: (d) => sendable(d) && /첨부는|첨부 하나|첨부의 합/.test(short(d)),
      },
      {
        id: 'differs', at: '#gmMailContinue', title: '지난번과 첨부가 다릅니다', do: 'click', done: () => false,
        say: '새 첨부로 보내려면 ‘이전 제목과 첨부로 이어 보내기’의 체크를 푸세요. 같은 첨부로 보내려면 파일을 되돌립니다.',
        when: (d) => sendable(d) && /이전 발송과 첨부가/.test(short(d)),
      },
      {
        id: 'dept', at: (d) => (d.open('#gmPresetBox') ? d.first('#gmDept') : d.first('#gmPresetBox > summary')), title: '‘공문 설정’에서 부서를 적으세요', do: 'click', done: () => false,
        say: '메일의 인사말에 들어갈 부서가 비어 있습니다. 맨 아래에서 한 번 적어 두면 모든 메일과 공문에 씁니다.',
        when: (d) => sendable(d) && /\[부서\]/.test(short(d)),
      },
      {
        id: 'me', at: '#settingsShortcut', title: '설정에서 내 이름을 적으세요', do: 'click', done: () => false,
        say: '메일의 인사말에 들어갈 이름이 비어 있습니다. 머리의 톱니를 누르고 ‘일반’에 적은 뒤, 톱니를 한 번 더 누르면 돌아옵니다.',
        when: (d) => sendable(d) && /\[기안자\]/.test(short(d)) && !named(d),
      },
      {
        id: 'blank', at: '#gmMailBody', title: '대괄호로 남은 자리를 고치세요', do: 'type', done: () => false,
        say: '아직 모르는 값의 자리입니다. 무엇이 비었는지 아래 남은 것 줄에 있습니다.',
        when: (d) => sendable(d) && /빈 자리/.test(short(d)) && !IN_READ.test(short(d)) && !/\[부서\]/.test(short(d)) && (named(d) || !/\[기안자\]/.test(short(d))),
      },
      {
        id: 'preview', at: '#gmMailPreview', title: '‘발송 미리보기’로 읽어 보세요', do: 'click', optional: true,
        say: '위원에게 보일 모습 그대로입니다. ‘본문 편집’을 누르면 다시 고칠 수 있습니다.',
        when: sendable,
      },
      {
        id: 'files', at: '#gmMailFiles', title: '붙는 파일을 확인하세요', do: 'look', optional: true,
        say: '지급서류 양식과 보고서가 함께 갑니다. 빼려면 ‘자문 파일’ 탭에서 ‘메일 첨부’를 끄세요.',
        when: sendable,
      },
      {
        id: 'send', at: '#gmMailSend', title: '보내기는 두 번 누르세요', do: 'click', done: () => false,
        say: '한 번 누르면 글자가 바뀌고, 5초 안에 한 번 더 눌러야 나갑니다.',
        care: '두 번째에 위원에게 메일이 실제로 나갑니다.',
        when: (d) => sendable(d) && !brewing(d),
      },
      ...goOn('mail').filter((x) => x.id === 'go-doc').map((x) => ({
        ...x, when: mailed, say: '자문 전 품의를 안 올렸으면, 의견서가 모인 뒤 ‘자문 후’ 공문을 씁니다.',
      })),
    ],
    qa: [
      { q: '위원마다 따로 보낼 수 있나요?', a: '‘위원별로’를 누르고 보낼 위원을 체크하세요. 첫 통은 바로, 다음부터는 5분 간격으로 나가니 끝날 때까지 이 카드와 패널을 열어 두세요.' },
      { q: '‘메일 보내기’를 눌렀는데 안 나가요', a: '5초 안에 두 번 눌러야 나갑니다. 단추 글자가 바뀌지 않으면 바로 위의 남은 것 줄을 먼저 채우세요. 단추가 흐리면 첨부를 아직 준비하는 중입니다.' },
      { q: 'Outlook에서 직접 보냈는데 회신이 추적되나요?', a: '‘메일 보내기 완료’를 누르면 보낸 편지함에서 같은 제목과 받는 사람의 메일을 찾아 추적에 넣습니다. 메일을 다시 보내지는 않습니다.' },
    ],
  },

  /* ---------------------------------------------------------- 읽은 내용 */
  {
    id: 'consult.read', mode: 'gongmun', title: '읽은 내용',
    about: '자문 주제와 일자·장소를 적는 탭입니다. 넣은 문서에서 읽은 값이 여기에 들어옵니다.',
    when: (d) => tab(d, '#gmReadView'),
    key: card,
    enter: way('read', '#gmReadView'),
    can: [
      { label: '의뢰서를 읽어 채우기', at: '#gmIntake .gm-drop', do: 'drop', say: '의뢰서나 안내문을 넣으면 Claude가 주제·일자·장소를 뽑아 채웁니다.', when: (d) => !d.shown('#gmIntake.off') },
      { label: '기본 자문 방식 바꾸기', at: '#gmMoreFields [data-key="method"]', do: 'select', say: '건마다 따로 고르지 않았을 때 쓰는 방식입니다.' },
      { label: '예산계정 바꾸기', at: '#gmMoreFields [data-key="account"]', do: 'type', say: '비워 두면 흐린 글씨의 계정을 씁니다.' },
      { label: '넓은 화면에서 쓰기', at: '#gmCompare', say: '크롬 탭에 열려 읽은 내용을 옆에 두고 적을 수 있습니다.' },
    ],
    steps: [
      {
        id: 'subject', at: '#gmMoreFields [data-key="subject"]', title: '자문 주제를 적으세요', do: 'type', eg: '차단기 절연 설계의 타당성 검토',
        say: '여러 건이면 한 줄에 하나씩 적습니다. 메일과 공문의 제목에 쓰입니다.',
        done: (d) => d.filled('#gmMoreFields [data-key="subject"]'),
      },
      {
        id: 'from', at: '#gmMoreFields [data-key="from"]', title: '자문 일자를 고르세요', do: 'type',
        say: '대면·온라인이면 만나는 날, 서면이면 의견서를 받을 날입니다. 위원마다 회신 기한을 골라 두었으면 비워도 됩니다.',
        done: (d) => d.filled('#gmMoreFields [data-key="from"]'),
      },
      {
        id: 'to', at: '#gmMoreFields [data-key="to"]', title: '여러 날이면 종료일도 고르세요', do: 'type', optional: true,
        say: '하루면 비워 둡니다.',
        done: (d) => d.filled('#gmMoreFields [data-key="to"]'),
      },
      {
        id: 'place', at: '#gmMoreFields [data-key="place"]', title: '자문 장소를 적으세요', do: 'type', eg: '부산 본사 회의실', optional: true,
        say: '메일의 자문 방식 옆과 공문에 들어갑니다.',
        when: (d) => d.value('#gmMoreFields [data-key="method"]') !== '서면',
        done: (d) => d.filled('#gmMoreFields [data-key="place"]'),
      },
      ...goOn('read'),
    ],
    qa: [
      { q: '자문위원 칸은 왜 여기서 안 적나요?', a: '‘자문위원’ 탭에 적은 이름과 소속이 저절로 들어옵니다. 거기서 고치면 여기와 공문·메일이 함께 바뀝니다.' },
      { q: '자문 일자를 아직 못 정했어요', a: '예정일을 넣어 두고 나중에 고치세요. 위원마다 회신 기한을 골라 두었으면 그 날짜가 대신 들어가니 비워도 됩니다. 둘 다 비면 메일을 보낼 수 없습니다.' },
    ],
  },

  /* ---------------------------------------------------------- 첫 화면 · 카드 고르기 */
  {
    id: 'consult.home', mode: 'gongmun', title: '자문 카드',
    about: '자문 하나가 카드 한 장입니다. 카드를 만들거나 골라 파일·위원·메일·공문을 차례로 채웁니다.',
    when: on,
    key: card,
    enter: [
      { id: 'kind', at: '#gmKinds [data-kind="consult"]', title: '‘자문’을 누르세요', say: '공문 종류 줄에 있습니다. 하던 자문이 있으면 그 카드가 열립니다.', do: 'click', done: (d) => d.on('#gmKinds [data-kind="consult"]') },
      { id: 'more', at: '#gmCardMore', title: '‘진행중 …’을 눌러 펼치세요', say: '하던 자문 카드가 모두 나옵니다.', do: 'click', done: (d) => !card(d) || d.open('#gmCardMore') },
    ],
    can: [
      { label: '보고서 없이 시작하기', at: '#gmManual', say: '빈 카드가 생기고 자문 주제부터 적습니다.' },
      { label: '위원만 더 부르기', at: '#gmCardAdd', say: '고른 자문의 과제·주제·파일은 그대로 두고 위원만 비운 카드를 만듭니다. 메일과 공문은 따로 씁니다.' },
      { label: '끝난 자문 보기', at: '#gmCardList [data-done-toggle]', say: '완료로 둔 카드까지 펼칩니다.', when: (d) => d.says('#gmCardList [data-done-toggle]', /보기/) },
      { label: '온 의견서 확인하기', go: 'mail.home' },
      { label: '올린 공문 보기', at: '#gmHistBox > summary', say: '펼치면 내가 올린 공문과 결재 상태를 읽어 옵니다.' },
      { label: '과제 더하기', go: 'rnd.home' },
    ],
    steps: [
      {
        id: 'wait', at: '#gmIntake[aria-busy="true"]', title: '문서를 읽는 동안 기다리세요', do: 'look', done: () => false,
        say: '주제·위원·일자를 뽑아 카드에 채웁니다.',
      },
      {
        id: 'pick', at: '#gmCardList', title: '이어서 할 자문을 고르세요', do: 'choose', among: '.gm-card-pick',
        say: '누르면 그 카드의 내용이 아래에 열립니다. 공문 상태와 위원 수가 카드에 적혀 있습니다.',
        when: (d) => d.count('#gmCardList .gm-card-pick') > 1,
        done: () => false,
      },
      {
        id: 'old', at: '#gmCardList [data-done-toggle]', title: '끝난 자문은 여기서 펼치세요', do: 'click', optional: true,
        say: '진행 중인 자문은 지금 고른 카드뿐입니다.',
        when: (d) => d.count('#gmCardList .gm-card-pick') === 1,
      },
      {
        id: 'unfold', at: '#gmWorkspaceToggle', title: '‘펼치기’를 눌러 내용을 여세요', do: 'click',
        say: '고른 자문의 파일·위원·메일·공문이 접혀 있습니다.',
        when: (d) => !d.open('#gmWorkspaceToggle'),
      },
      {
        id: 'other', at: '#gmCardMore', title: '다른 자문은 여기서 고르세요', do: 'click', optional: true,
        say: '누르면 하던 자문 카드가 모두 펼쳐집니다.',
        when: (d) => !d.open('#gmCardMore') && !d.open('#gmWorkspaceToggle'),
      },
      {
        id: 'here', at: '#gmCardHeading', title: '열린 자문은 이것 하나입니다', do: 'look',
        say: '아래 탭에서 이어 하면 됩니다. 새로 하려면 ‘새 자문’을, 위원만 더 부르려면 ‘위원 추가 카드’를 누르세요.',
        when: (d) => only(d) && !over(d),
      },
      {
        id: 'ended', at: '#gmCardHeading', title: '열린 카드는 끝난 자문입니다', do: 'look',
        say: '새로 하려면 ‘새 자문’을, 같은 자문에 위원만 더 부르려면 ‘위원 추가 카드’를 누르세요.',
        when: (d) => only(d) && over(d),
      },
      ...goOn('').map((x) => ({ ...x, when: (d) => only(d) && !over(d) && x.when(d) })),
      {
        id: 'project', at: '#gmPick', title: '어느 과제의 자문인지 고르세요', do: 'choose', among: '.gm-pick',
        say: '새 카드가 이 과제로 만들어집니다. 공문의 과제 개요와 결재선도 여기서 정해집니다.',
        when: (d) => !card(d) && d.shown('#gmPick .gm-pick'),
        done: (d) => d.on('#gmPick .gm-pick'),
      },
      {
        id: 'noproject', at: '#gmPick [data-act="rnd"]', title: '과제가 없으면 먼저 더하세요', do: 'click', optional: true,
        say: 'R&D 탭으로 갑니다. 자문부터 적고 나중에 더해도 되지만, 공문을 쓰려면 있어야 합니다.',
        when: (d) => !card(d),
      },
      {
        id: 'start', at: '#gmStartOpinions', title: '‘자문 파일로 시작’을 누르세요', do: 'click',
        say: '검토받을 보고서가 있을 때입니다. 카드가 생기고 파일을 넣는 칸이 열립니다.',
      },
      {
        id: 'new', at: '#gmCardNew', title: '새로 하려면 ‘새 자문’을 누르세요', do: 'click', optional: true,
        say: '빈 카드가 생기고 자문 주제부터 적습니다. 하던 카드는 그대로 남습니다.',
      },
    ],
    qa: [
      { q: '자문은 어떤 차례로 하나요?', a: '보고서를 넣고 위원을 적은 뒤 일자와 사유를 채웁니다. 그다음 메일로 자료를 보내고, 의견서가 모이면 ‘공문작성’에서 ‘자문 후’ 공문을 씁니다. 품의를 먼저 올려야 하면 메일 전에 ‘자문 전’ 공문을 쓰세요.' },
      { q: '하던 자문 카드가 안 보여요', a: '목록에는 고른 카드 한 장만 나옵니다. ‘진행중 …’을 누르면 나머지가 펼쳐지고, 완료로 둔 것은 그 아래 ‘완료 …건도 보기’로 엽니다.' },
      { q: '같은 자문에 위원만 더 부르려면요?', a: '메일을 아직 안 보냈으면 ‘자문위원’ 탭에서 더하면 됩니다. 메일과 공문을 따로 쓰려면 카드 위의 ‘위원 추가 카드’를 누르세요.' },
    ],
  },
];
