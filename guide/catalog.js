// 질문에 답할 재료 — 흐름(flows)에 적어 둔 화면 이름·할 수 있는 일·차례·문답을 찾아 쓴다. 화면도 저장소도 보지 않는 순수 함수만 있다.
//
// 답하는 길은 둘이다.
//   1) Claude(로컬 CLI → API 키) — 아래 askInput 이 지은 글을 보낸다. 보내는 것은 **질문과 안내 자료, 지금 보고 있는 화면의 이름**뿐이다.
//      패널에 적은 값(제목·이름·주소·파일)은 여기까지 오지 않는다.
//   2) 닿을 길이 없거나 실패하면 localAnswer — 같은 자료에서 글자 겹침으로 가장 가까운 화면을 찾아 그 차례를 보인다.

import { TAB_LABELS } from '../src/tabpick.js';

/** 화면이 있는 곳 — "공문 탭" · "설정" · 어느 탭에나 있는 것은 "모든 화면". */
export const placeOf = (mode) => ({ settings: '설정', any: '모든 화면' }[mode] || `${TAB_LABELS[mode] || mode} 탭`);

/* ------------------------------------------------------------ 찾기 */

/** 무엇을 묻는지와 상관없는 말 — "…어떻게 하나요", "…하고 싶어요". */
const FILLER = /어떻게|얼마(?:나|를|가)?|어디(?:에서|서|에|로)?|무엇(?:을|이)?|뭐(?:를|가|야)?|뭘로|언제|왜|방법|알려\s*줘(?:요)?|가르쳐\s*줘(?:요)?|찾아\s*줘(?:요)?|해\s*줘(?:요)?|하고\s*싶(?:어요?|은데|습니다)?|고\s*싶(?:어요?|은데|습니다)?|해야\s*(?:하|되|돼|해)[가-힣]*|하나요|되나요|있나요|인가요|할까요|나요|주세요|(?:하|쓰|보)려면|수\s*있(?:어|나요?|습니까)|하는\s*법/g;
/**
 * 사람이 쓰는 말 → 패널에 적힌 말. 왼쪽이 질문에 있으면 오른쪽 낱말도 함께 찾는다(흐름의 글에는 화면의 말만 있다).
 * 답을 못 찾는 질문이 보이면 여기에 한 줄 더한다.
 */
const ALSO = [
  [/비행기|비행편|항공편?|김포|제주/, '항공권 항공편'],
  [/기차|열차/, 'KTX 열차'],
  [/답장|답신|회답/, '회신'],
  [/독촉|다시\s*보낸|또\s*보(?:낸|냈)/, '뒤에 보낸 메일 더하기'],
  [/팀즈/, 'Teams'],
  [/아웃룩/, 'Outlook 메일'],
  [/클로드/, 'Claude'],
  [/원드라이브/, 'OneDrive 공유 폴더'],
  [/이클래스/, 'e-Class'],
  [/(?:^|\s)차(?:를|가|는|도)?(?=\s|$)|자동차|법인차/, '차량'],
  [/빌리|빌려|대여|잡아|잡으/, '예약'],
  [/(?:시간|예약|회의|날짜).*(?:옮기|바꾸|바꿔|변경|미루|당기)/, '예약 시간 옮기기'],
  [/바꾸|바꿔|변경|틀렸|틀린/, '고치기'],
  [/늘리|연장|더\s*쓰/, '늘리기'],
  [/숨기|감추|안\s*보이게|안\s*쓰는/, '보이는 탭 숨기기'],
  [/고장|버그|오류|에러|깨[져지]|신고|먹통/, '이상 안 되는 점 Help Chat'],
  [/사려|살까|사고\s*싶|구입|물건|노트북|비품|구독/, '구매'],
  [/품의|기안/, '공문'],
  [/형식|서식/, '양식 틀'],
  [/쉬[고는려]|휴무|연차|반차/, '휴가 연차'],
  [/병원|잠깐\s*나|나갔다/, '외출'],
  [/출퇴근|출근|퇴근|재택|시차/, '유연근무 출근시간'],
  [/출장비|여비|교통비|정산/, '여비계산서'],
  [/영수증/, '증빙 여비계산서'],
  [/생일|결혼기념일|가족/, '기념일 지원'],
  [/예산.*남|남은\s*(?:돈|예산|금액)|얼마나?\s*썼/, '잔액 집행'],
  [/끝나고|끝난|마치고|마친/, '마친 뒤'],
  [/새로|추가|만들/, '더하기 새'],
  [/회의록|산출물/, '진행 기록'],
  [/연구원/, '참여인력 연구자'],
  [/일정|스케줄/, '현황 날짜순'],
  [/권한/, '공유 권한'],
];
/** 낱말 끝의 조사·맺는말 — 떼고 두 글자 이상 남을 때만 뗀다. */
const TAIL = /(?:에서|으로|에게|한테|까지|부터|하는|해요|합니다|은|는|이|가|을|를|에|의|로|도|만|와|과|요|기|고)$/;
/** 움직임말의 맺는 꼴 — 떼고 한 글자만 남으면 찾는 데 쓸 말이 아니다("쓰려면"). */
const ENDING = /(?:려면|려고|려는데|려는|었는지|았는지|는지|은지|었어|았어|냈어|습니다|어요|아요|네요|는데|은데)$/;
const words = (text) => String(text || '').toLowerCase().split(/[^0-9a-z가-힣&]+/).filter(Boolean).map((w) => {
  const e = w.replace(ENDING, '');
  if (e !== w) return e.length >= 2 ? e : '';
  const t = w.replace(TAIL, '');
  return t.length >= 2 ? t : w;
}).filter(Boolean);
/** 두 글자씩의 조각 — 낱말 안에서만. 띄어쓰기가 달라도 걸리게 붙여 쓴 것도 낱말 하나로 본다. */
function grams(text) {
  const out = new Set();
  for (const w of words(text)) for (let i = 0; i < w.length - 1; i++) out.add(w.slice(i, i + 2));
  return [...out];
}
const askGrams = (q) => { const g = grams(String(q || '').replace(FILLER, ' ')); return g.length ? g : grams(q); };
/** 질문에는 없지만 패널에서는 그렇게 부르는 말의 조각. */
const alsoGrams = (q) => grams(ALSO.filter(([say]) => say.test(q)).map(([, there]) => there).join(' '));

const indexes = new WeakMap();
/** 두 글자 조각 → 그 조각이 나오는 장면과 무게(이름·물음은 무겁게, 설명은 가볍게). names 는 장면마다의 이름들 — 이름을 얼마나 다 말했는지 본다. */
function indexOf(flows) {
  let index = indexes.get(flows);
  if (index) return index;
  const map = new Map();
  const names = flows.map((s) => [grams(s.title)]);
  const put = (i, text, weight) => {
    for (const g of grams(text)) {
      const row = map.get(g) || map.set(g, new Map()).get(g);
      row.set(i, Math.max(row.get(i) || 0, weight));
    }
  };
  flows.forEach((s, i) => {
    put(i, s.title, 4);
    put(i, placeOf(s.mode), 2);
    put(i, s.about, 2);
    for (const c of s.can || []) {
      // 다른 화면으로 가는 단추의 이름은 그 화면을 사람의 말로 부른 것이다("예전 공문 찾기" → 공문 찾기).
      const j = c.go ? flows.findIndex((x) => x.id === c.go) : -1;
      if (j >= 0 && j !== i) { put(j, c.label, 4); names[j].push(grams(c.label)); }
      put(i, c.label, j >= 0 ? 1.5 : 3);
    }
    for (const x of s.qa || []) { put(i, x.q, 3); put(i, x.a, 1); }
    for (const x of s.steps) { put(i, x.title, 2); put(i, x.say, 1); }
  });
  index = { map, names, size: flows.length };
  indexes.set(flows, index);
  return index;
}

/** 저절로 서는 상태일 뿐 찾아갈 수 있는 화면이 아니다 — 로그인이 풀림·읽는 중처럼. 어느 탭에나 있는 것(any)은 늘 그 자리에 있으므로 아니다. */
const passing = (s) => !!s.when && !s.enter && s.mode !== 'any';

/**
 * 질문과 가까운 장면 — 점수(0~1) 높은 차례. 지금 보고 있는 갈래의 것을 조금 앞세운다.
 * @returns {{ scene: object, score: number }[]}
 */
export function search(flows, q, { mode = '' } = {}) {
  const { map, names, size } = indexOf(flows);
  const got = new Map();
  const own = askGrams(q);
  const also = alsoGrams(q).filter((g) => !own.includes(g));
  // 드문 말일수록 그 화면을 잘 가린다.
  const rare = (g) => Math.log(1 + size / (map.get(g)?.size || 1));
  let full = 0;
  for (const [list, share] of [[own, 1], [also, 0.8]]) {
    for (const g of list) {
      const row = map.get(g);
      // 자료에 없는 말도 분모에 반쯤 든다 — 모르는 말뿐인 질문이 한 조각으로 걸리지 않게.
      full += 4 * rare(g) * share * (row ? 1 : 0.5);
      for (const [i, weight] of row || []) got.set(i, (got.get(i) || 0) + weight * rare(g) * share);
    }
  }
  const asked = new Set([...own, ...also]);
  /** 화면 이름을 얼마나 다 말했는가 — "회의실 예약" 을 물으면 "회의실 예약 취소" 보다 "회의실 예약" 이 먼저다. */
  const named = (i) => Math.max(...names[i].map((list) => (list.length ? list.filter((g) => asked.has(g)).length / list.length : 0)));
  return [...got].map(([i, n]) => ({ scene: flows[i], score: Math.min(1, (n / full) * (0.75 + 0.25 * named(i)) * (passing(flows[i]) ? 0.8 : 1) * (flows[i].mode === mode ? 1.15 : 1)) }))
    .sort((a, b) => b.score - a.score);
}

/** 두 글이 얼마나 같은가(0~1) — 적어 둔 물음과 거의 같은 질문인지 본다. 조각 하나만 같은 것은 치지 않는다. */
function alike(a, b) {
  const x = askGrams(a);
  const y = new Set(askGrams(b));
  const both = x.filter((g) => y.has(g)).length;
  return both < 2 ? 0 : (2 * both) / (x.length + y.size);
}

const NEAR = 0.2;
const SAME = 0.6;

/** Claude 없이 답한다 — 적어 둔 물음이면 그 답, 아니면 가장 가까운 화면의 차례. 가까운 것이 없으면 null. */
export function localAnswer(flows, q, { mode = '' } = {}) {
  const near = search(flows, q, { mode }).filter((r) => r.score >= NEAR);
  if (!near.length) return null;
  let best = null;
  for (const { scene: s } of near.slice(0, 5)) {
    for (const x of s.qa || []) {
      const n = alike(q, x.q);
      if (n >= SAME && (!best || n > best.n)) best = { n, text: x.a, scene: s };
    }
  }
  if (best) return { text: best.text, scene: best.scene };
  const { scene } = near[0];
  const steps = scene.steps.filter((s) => !s.optional).slice(0, 6).map((s, i) => `${i + 1}. ${s.title}`);
  return { text: [`${placeOf(scene.mode)} › ${scene.title} — ${scene.about}`, ...steps].join('\n'), scene };
}

/** 그 화면에서 물을 만한 것 — 장면의 문답, 모자라면 같은 갈래의 것, 끝에 어느 탭에나 있는 것 하나. 앞에서 물은 것(asked)은 뺀다. */
export function suggest(flows, { sceneId = '', mode = '', asked = [] } = {}, max = 4) {
  const own = flows.find((s) => s.id === sceneId);
  const asks = (list) => list.flatMap((s) => (s.qa || []).map((x) => x.q)).filter((q) => !asked.includes(q));
  const here = own && own.mode !== 'any' ? own.mode : mode;
  const near = asks([own, ...flows.filter((s) => s !== own && s.mode === here)].filter(Boolean));
  const common = asks(flows.filter((s) => s !== own && s.mode === 'any')).slice(0, near.length ? 1 : max);
  return [...new Set([...near.slice(0, max - common.length), ...common])];
}

/* ------------------------------------------------------------ Claude 에 줄 글 */

const INPUT_MAX = 18_000;   // 다리의 입력 한도(src/tasktune.js 의 2만 자) 안
const FULL = 6;             // 자세히 보낼 가까운 화면의 수 — 찾기는 앞 여섯 안에 거의 늘 든다. 다 보내면 한 번 묻는 값이 다른 작업의 열 배가 넘는다(2026-12-24)

function sheet(s) {
  const lines = [`## ${s.id} | ${placeOf(s.mode)} | ${s.title}`, s.about];
  if (s.can?.length) lines.push(`할 수 있는 일: ${s.can.map((c) => c.label).join(' · ')}`);
  s.steps.forEach((x, i) => lines.push(`${i + 1}. ${x.title}${x.optional ? '(선택)' : ''} — ${x.say || ''}${x.eg ? ` 예: ${x.eg}` : ''}${x.care ? ` 주의: ${x.care}` : ''}`));
  for (const x of s.qa || []) lines.push(`물음: ${x.q} → ${x.a}`);
  return lines.join('\n');
}
const line = (s) => `- ${s.id} | ${placeOf(s.mode)} | ${s.title}`;

/**
 * 질문 하나에 보낼 글 — 질문 · 지금 화면 · 앞선 문답 · 가까운 화면(과 지금 화면)의 자세한 안내 · 모든 화면의 이름.
 * @param {{ mode?: string, sceneId?: string, step?: string, history?: {q: string, a: string}[] }} ctx
 */
export function askInput(flows, q, { mode = '', sceneId = '', step = '', history = [] } = {}, max = INPUT_MAX) {
  const here = flows.find((s) => s.id === sceneId);
  const head = [`질문: ${String(q).slice(0, 500)}`, `지금 화면: ${here ? `${placeOf(here.mode)} › ${here.title} (${here.id})` : placeOf(mode)}${step ? ` · 안내 중인 단계: ${step}` : ''}`];
  for (const x of history.slice(-2)) head.push(`앞선 문답 — 물음: ${x.q.slice(0, 200)} / 답: ${x.a.slice(0, 400)}`);
  const near = (text, n) => search(flows, text, { mode }).slice(0, n).map((r) => r.scene);
  // 이어 묻는 말("그럼 취소는?")에는 화면 이름이 없으므로 바로 앞 물음의 화면도 넣는다. 모르는 말뿐이면 지금 탭의 화면들로.
  const found = [...near(q, FULL), here, ...near(history.at(-1)?.q || '', 2)].filter(Boolean);
  const order = [...new Set(found.length > 2 ? found : [...found, ...flows.filter((s) => s.mode === mode && !passing(s))])].slice(0, FULL + 3);
  const list = ['[화면 목록]', ...flows.map(line)].join('\n');
  let left = max - head.join('\n').length - list.length - 40;
  const full = [];
  for (const s of order) {
    const text = sheet(s);
    if (text.length + 2 > left) continue;
    full.push(text);
    left -= text.length + 2;
  }
  return [...head, '', '[자세한 안내]', full.join('\n\n'), '', list].join('\n').slice(0, max);
}

/* ------------------------------------------------------------ 답하기 */

const LATE_MS = 100_000;   // 이만큼 답이 없으면 안내 자료에서 찾는다 — API 키 길에는 시간 제한이 없다(src/ai.js)

/**
 * @param {{ flows: object[], ai: () => { apiKey?: string, cli?: boolean }, ask: Function, late?: number }} deps ask 는 src/llm.js 의 askClaude
 * @returns {(q: string, ctx: object) => Promise<{ text: string, scene: object|null, via: 'cli'|'api'|'local'|'none', costUsd?: number, fails: string[] }>}
 */
export function createAnswerer({ flows, ai, ask, late = LATE_MS }) {
  return async function answer(q, ctx = {}) {
    const { apiKey = '', cli = false } = ai() || {};
    let fails = [];
    if (cli || apiKey) {
      let timer;
      const r = await Promise.race([
        ask('guideAsk', askInput(flows, q, ctx), { apiKey, useNative: cli }),
        new Promise((done) => { timer = setTimeout(done, late, { fails: ['답이 늦어 기다리기를 그만둠'] }); }),
      ]).finally(() => clearTimeout(timer));
      if (r.data?.answer) return { text: r.data.answer, scene: flows.find((s) => s.id === r.data.scene) || null, via: r.via, costUsd: r.costUsd, fails: r.fails || [] };
      fails = r.fails || [];
    }
    const local = localAnswer(flows, q, ctx);
    return local ? { ...local, via: 'local', fails } : { text: '', scene: null, via: 'none', fails };
  };
}
