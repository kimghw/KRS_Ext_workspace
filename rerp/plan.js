// kr_ext_rerp `lib/plan.js` 를 그대로 옮긴 것. 바꾼 곳은 둘뿐이다(rerp/README.md "옮기며 바꾼 것") —
//   ① IIFE 머리·꼬리를 import/export 로 (`g.KRX_FMT` 는 아래 shim `g` 로 그대로 읽음)
//   ② 백그라운드에 보내던 chrome.runtime.sendMessage(planSyncQueue/planSync · shareFolderCopy · planSync manual) 세 곳을 `api.send(msg)` 로 — 기본은 그대로 sendMessage 이고,
//      WORKSPACE 사이드패널은 rerp/sharesync.js 의 send() 를 끼워 같은 창 안에서 돌린다
/* 과제집행비율 보기의 "예상 비용" (비목별 세목·수량·단가 계획) 저장소 + 입력 처리. eClass 콘텐츠스크립트 / 팝업 공용
 * storage.local.plannedExpenses = { [과제번호]: { [비목 키]: [ { id, name(세목), qty(수량), unit(단가), amt(금액), ts, sub?: { date: 'YYYY-MM-DD' } } ] } }
 *   sub 가 있으면 월간 구독: date(첫 결제일)의 "일"에 매월 결제로 보고, 수량 = 오늘(포함) 이후 올해 12월까지 남은 결제 횟수를 그릴 때마다 다시 센다 (날짜가 지나면 줄어듦).
 *   금액 = 남은 횟수 × 단가(월 결제액). 저장된 qty/amt 는 저장 시점 값이고 실제 표시·합계는 qtyOf()/amtOf() 로 계산한다
 * 표에서는 기본으로 감춰져(＋·항목 줄·예상 반영 행이 빠지고 과제 행의 예상 잔액만 남음) 머리글의 눈 아이콘을 누른 동안만 보인다. 보이기 상태는 저장하지 않는다(state.planShown)
 * 비목 키 = "재원코드|비목명" (재원이 여럿인 과제는 재원별로 같은 비목이 따로 나오므로 재원을 앞에 붙임)
 * R&D ERP 에는 저장하지 않고 이 브라우저(확장 저장소 storage.local)에만 남으며, 입력·수정·삭제 때마다 자동 저장되어 브라우저를 다시 시작해도 남는다.
 * 저장 아이콘은 지금 한 번 더 저장하고 "저장됨"을 잠깐 보여 준다. storage.local.plannedSavedAt = 마지막 저장 시각 (아이콘 툴팁)
 * 공유 (Plus, 설정 plus.enabled)가 켜져 있으면 백그라운드가 같은 값을 SharePoint(OneDrive) 공유 폴더의 **과제 폴더 안 예상비용.json**(plan 칸 — 연차에 걸치는 항목이 두 연차 파일에 걸치지 않게 과제마다 한 파일)과 맞춘다(background.js shareSync — 0.8.7, 2026-10-18 부터 원노트 페이지 대신;
 *   같은 날 저녁 사용자 "예상지출도 다 들어 가겠지? 이건 별도 파일에서 해도 되긴하는데 알아서 해줘"). 그때 필요한 것들:
 *   storage.local.plannedDeleted = { [id]: { ts(삭제 시각), prj(과제번호) } } 묘비 — 삭제를 다른 사람에게 전파 (90일 지나면 버림, 이전 형식 숫자도 읽음) · 항목의 ts(마지막 수정 시각, 수량 −/＋ 도 갱신)로 병합(lib/plan-sync.js merge) · by(작성자 = R&D ERP 로그인 이름)
 *   storage.local.planSyncState = 마지막 공유 결과(shareState 와 같은 내용 — 백그라운드가 씀, pages[과제번호] = { folder(과제 폴더 이름), folderUrl(폴더 보기 주소), planUrl(예상비용.json — 항목이 있을 때), webUrl(현재 연차 파일), at, pulled, pushed, error … } 아이콘 툴팁·링크) · 저장 뒤 requestSync('edit') → 백그라운드가 4초 모아서, bind() 때 requestSync('load')
 *   저장 아이콘 옆의 공유 아이콘(render.js): plan-export(⬆ = 과제 폴더 주소 복사 — 백그라운드 shareFolderCopy(prjNo) 가 과제 폴더를 여는 주소를 클립보드에, 폴더를 아직 모르면 밑폴더 주소; 동료가 설정 › 공유 (Plus) 의 공유 폴더 칸에 붙여 넣으면 같은 파일을 쓴다 — 보통은 자동 공유되어 붙일 일이 없다) · 열기(↗ = 예상비용.json planUrl, 없으면 과제 폴더 folderUrl).
 *   옛 원노트 가져오기(plan-import · planBind)는 없앴다 — 폴더가 같으면 과제번호로 같은 파일이라 잇기가 필요 없다. Plus 가 꺼져 있으면 켜라는 안내. 저장 아이콘은 늘 로컬 저장 + "저장됨". 실제 병합은 양방향(id 별 더 최근 수정)이고 이후 동기화는 자동
 * 렌더러(render.js)는 state.plans / state.planShown / state.planSavedAt / state.planSaved{prjNo,text,error,busy} / state.planSync / state.planEdit / state.planDraft / state.planError 를 읽는다 */
import FMT from './fmt.js';
const g = { KRX_FMT: FMT };
const F = g.KRX_FMT;
const KEY = 'plannedExpenses';
const HKEY = 'plannedHidden';   // 이전 버전의 감춤 목록. 지금은 쓰지 않아 load() 가 지운다
const TKEY = 'plannedSavedAt';
const DKEY = 'plannedDeleted';  // 묘비 { [id]: { ts, prj } } (확장 Plus 동기화의 삭제 전파용. 이전 형식: 숫자)
const SKEY = 'planSyncState';   // 마지막 공유 결과 (background.js shareSync 가 씀 — shareState 와 같은 내용)
const TOMB_TTL = 90 * 24 * 3600 * 1000;
const EMPTY = () => ({ name: '', qty: '1', unit: '', amt: '', sub: false, date: '' });
let savedAtCache = 0;   // load() 가 읽어 둔 마지막 저장 시각. bind() 가 state.planSavedAt 의 초기값으로 씀
let deletedCache = {}, syncCache = null, whoCache = '';   // load() 가 읽어 둔 묘비 · 공유 결과 · 작성자 이름(rndUser.userNm)
const api = {};
api._now = () => new Date();   // 테스트에서 바꿔 끼움
/* [workspace] 백그라운드로 보내는 길. rerp 는 chrome.runtime.sendMessage(서비스워커의 planSync · planSyncQueue · shareFolderCopy), WORKSPACE 는 rerp/sharesync.js 의 send 를 끼운다 */
api.send = (msg) => chrome.runtime.sendMessage(msg);

const itemKey = (x) => `${(x && (x.resCd || x.res)) || ''}|${(x && (x.exp || x.item)) || ''}`;
const keyName = (k) => { const s = String(k || ''); const i = s.indexOf('|'); return (i >= 0 ? s.slice(i + 1) : s) || '-'; };
const listOf = (plans, prjNo, key) => (((plans || {})[prjNo] || {})[key]) || [];

/* 월간 구독: 첫 결제일(YYYY-MM-DD)의 "일"로 매월 결제. 오늘(0시, 당일 포함) 이후부터 올해 12월까지 남은 결제일 목록.
 * 31일처럼 짧은 달에 없는 날은 그 달 말일. 첫 결제일이 내년이면 0회, 지난해면 올해 1월부터 */
function subRemaining(dateStr) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(dateStr || '').trim());
  if (!m) return { qty: 0, dates: [], day: 0 };
  const sy = +m[1], sm = +m[2], sd = +m[3];
  const t = api._now(), ty = t.getFullYear();
  const t0 = new Date(ty, t.getMonth(), t.getDate()).getTime();
  const dates = [];
  if (sy <= ty) for (let mo = (sy === ty ? sm : 1); mo <= 12; mo++) {
    const d = new Date(ty, mo - 1, Math.min(sd, new Date(ty, mo, 0).getDate()));
    if (d.getTime() >= t0) dates.push(d);
  }
  return { qty: dates.length, dates, day: sd };
}
const isSub = (e) => !!(e && e.sub && e.sub.date);
/* 표시·합계에 쓰는 실제 수량/금액 (구독은 남은 횟수 × 단가) */
const qtyOf = (e) => isSub(e) ? subRemaining(e.sub.date).qty : (F.num(e && e.qty) || 1);
const amtOf = (e) => isSub(e) ? Math.round(qtyOf(e) * F.num(e.unit)) : F.num(e && e.amt);
const sumOf = (list) => (list || []).reduce((s, e) => s + (amtOf(e) || 0), 0);
/* 과제 전체 합계 { sum, count } (표에 없는 비목의 항목 포함) */
function projectTotal(plans, prjNo) {
  const byKey = (plans || {})[prjNo] || {};
  let sum = 0, count = 0;
  for (const list of Object.values(byKey)) { sum += sumOf(list); count += list.length; }
  return { sum, count };
}
/* 인건비·간접비 "잔액 모두 사용" (설정 planAutoFull, 기본 켜짐 — 2026-12-02 사용자 "인건비랑, 간접비는 예상 비용에 항상 예산잔액이 0을 되게끔 하고 옵션으로 하고 기본설정은 모두 사용"):
 * 이름에 AUTO_KEYS 가 들어간 비목은 적어 둔 예상 비용을 빼고 남은 예산잔액을 자동 예상 비용(auto)으로 보아 예상 잔액이 0 이 된다. 적어 둔 항목이 잔액보다 크면 auto 0 (예상 잔액은 음수 그대로).
 * 저장하지 않고 그릴 때마다 계산한다(공유 파일에도 안 감). s = 패널 설정(d.settings) — planAutoFull 이 없던 옛 캐시는 켜진 것으로 */
const AUTO_KEYS = ['인건비', '간접비'];
const normNm = (v) => String(v || '').replace(/\s+/g, '');
const autoOn = (s) => !(s && s.planAutoFull === false);
const isAutoItem = (x) => { const n = normNm(x && (x.exp || x.item)); return !!n && AUTO_KEYS.some((k) => n.includes(k)); };
/* 비목 한 행의 예상: { key, list(적어 둔 항목), user(그 합), auto(자동 잔액 소진), sum(user + auto), isAuto } */
function itemPlan(plans, prjNo, x, s) {
  const key = itemKey(x), list = listOf(plans, prjNo, key), user = sumOf(list);
  const isAuto = autoOn(s) && isAutoItem(x);
  const auto = isAuto ? Math.max(0, (F.num(x.bal) || 0) - user) : 0;
  return { key, list, user, auto, sum: user + auto, isAuto };
}
/* 과제 합계 + 합계에 들어가는 비목(설정에서 제외하지 않은)의 자동분 { sum, count(적어 둔 항목 수), auto } */
function projectView(plans, p, s) {
  const t = projectTotal(plans, p && p.prjNo);
  let auto = 0;
  for (const x of (p && p.budget && p.budget.items) || []) if (!x.excluded) auto += itemPlan(plans, p.prjNo, x, s).auto;
  return { sum: t.sum + auto, count: t.count, auto };
}

/* 비목 머리글 복사 단추(plan-yaml): 비목별 현재 사용 · 사용 예상 · 추가 집행 내역을 YAML 글로 (2026-12-02 사용자 "비목에 복사버튼 … 비목별로 현재 사용금액, 사용예상금액을 yaml 로 … 어떤 항목을 더 집행할지에 대한 내역도").
 * 설정에서 제외한 비목도 모두 넣고 합계제외: true 를 단다. 합계는 패널 표의 합계(제외 비목 뺌)와 같은 값. 금액 단위 원 */
const yq = (v) => JSON.stringify(String(v == null ? '' : v));   // YAML 큰따옴표 문자열 = JSON 문자열
const r1 = (v) => (v == null || !isFinite(v)) ? null : Math.round(v * 10) / 10;
const pctOf = (a, b) => (b > 0 ? r1(a / b * 100) : null);
function entryYaml(e, ind) {
  const o = [`${ind}- 세목: ${yq(e.name)}`];
  if (isSub(e)) { const r = subRemaining(e.sub.date); o.push(`${ind}  월간구독: { 첫결제일: ${yq(e.sub.date)}, 매월: ${r.day}, 남은결제: ${r.qty} }`); }
  o.push(`${ind}  수량: ${qtyOf(e)}`, `${ind}  단가: ${F.num(e.unit) || 0}`, `${ind}  금액: ${amtOf(e) || 0}`);
  if (e.by) o.push(`${ind}  작성: ${yq(e.by)}`);
  return o.join('\n');
}
/* 예산 줄: 이월·이자가 없으면 "예산: A" 하나, 있으면 올해 예산(A − 이월 − 이자) · 이월 · 이자 · 예산액(A) (2026-12-04 사용자 "내용 복사할때도 이월금은 알 수 있게") */
function bgtLines(bgt, cary, inter, ind) {
  const a = F.num(bgt) || 0, c = F.num(cary) || 0, i = F.num(inter) || 0;
  if (!c && !i) return [`${ind}예산: ${a}`];
  return [`${ind}예산: ${a - c - i}   # 올해 예산`, ...(c ? [`${ind}이월: ${c}   # 전년도에서 넘어온 금액`] : []), ...(i ? [`${ind}이자: ${i}`] : []), `${ind}예산액: ${a}   # 예산 + 이월${i ? ' + 이자' : ''} — 잔액·집행비율의 기준`];
}
function yamlOf(p, plans, s, opts) {
  const b = (p && p.budget) || null, o = opts || {};
  const t = api._now(), today = `${t.getFullYear()}-${F.pad2(t.getMonth() + 1)}-${F.pad2(t.getDate())}`;
  const L = [`# 과제집행비율 — 비목별 현재 사용 · 사용 예상 · 추가 집행 내역 (${today} 기준, 금액 단위 원)`,
    '# 예산 = 올해 예산(전년도 이월·이자 뺌), 예산액 = 예산 + 이월 + 이자(이월이 있을 때만 적음) — 예산잔액·예상잔액·집행비율은 예산액(이월 포함) 기준 (R&D ERP 와 같음)',
    '# 현재사용 = 승인액 + 승인전(신청), 추가집행예상 = 예상 비용 합, 사용예상 = 현재사용 + 추가집행예상, 예상잔액 = 예산잔액 − 추가집행예상',
    '과제:', `  과제번호: ${yq(p.prjNo)}`, `  과제명: ${yq(p.prjNm || '')}`];
  if (p.rspr) L.push(`  책임자: ${yq(p.rspr)}`);
  if (p.stDt || p.endDt) L.push(`  기간: ${yq(`${F.fmtDate(p.stDt)} ~ ${F.fmtDate(p.endDt)}`)}`);
  L.push(`기준일: ${yq(today)}`, `인건비간접비잔액모두사용: ${autoOn(s)}`);
  if (!b) { L.push('비목: []   # 자금현황을 아직 불러오지 못함'); return L.join('\n') + '\n'; }
  const multi = (b.resCount || 0) > 1, seen = new Set();
  L.push('비목:');
  for (const x of b.items || []) {
    const ip = itemPlan(plans, p.prjNo, x, s); seen.add(ip.key);
    const used = (F.num(x.appr) || 0) + (F.num(x.req) || 0);
    L.push(`  - 비목: ${yq(x.exp || x.item || '-')}`);
    if (multi && x.res) L.push(`    재원: ${yq(x.res)}`);
    if (x.excluded) L.push('    합계제외: true');
    L.push(...bgtLines(x.bgt, x.cary, x.inter, '    '), `    현재사용: ${used}`);
    if (x.req) L.push(`    승인액: ${x.appr || 0}`, `    승인전: ${x.req}`);
    L.push(`    예산잔액: ${x.bal || 0}`, `    집행비율: ${pctOf(used, x.bgt)}`,
      `    추가집행예상: ${ip.sum}`, `    사용예상: ${used + ip.sum}`, `    예상잔액: ${(x.bal || 0) - ip.sum}`, `    예상집행비율: ${pctOf(used + ip.sum, x.bgt)}`);
    if (!ip.list.length && !ip.auto) { L.push('    추가집행: []'); continue; }
    L.push('    추가집행:');
    for (const e of ip.list) L.push(entryYaml(e, '      '));
    if (ip.auto) L.push(`      - 세목: ${yq('남은 예산잔액 모두 사용 (자동)')}`, `        금액: ${ip.auto}`);
  }
  const orphans = Object.keys((plans || {})[p.prjNo] || {}).filter((k) => !seen.has(k));
  if (orphans.length) {
    L.push('표에없는비목:   # 자금현황에 없는 비목에 적어 둔 예상 비용 (합계의 추가집행예상에는 포함)');
    for (const k of orphans) {
      const list = listOf(plans, p.prjNo, k);
      L.push(`  - 비목: ${yq(keyName(k))}`, `    추가집행예상: ${sumOf(list)}`, '    추가집행:');
      for (const e of list) L.push(entryYaml(e, '      '));
    }
  }
  const pv = projectView(plans, p, s), unb = b.unbilled || 0, req = b.reqAmt || 0;
  const tot = (k) => (b.items || []).filter((x) => !x.excluded).reduce((t, x) => t + (F.num(x[k]) || 0), 0);   // 합계의 이월·이자 (제외 비목 뺌 — bgtAmt 와 같은 기준)
  const exec = b.execAmt != null ? b.execAmt : (b.apprAmt || 0) + unb + req, balAfter = b.balAfter != null ? b.balAfter : (b.balAmt || 0) - unb;
  L.push('합계:   # 설정에서 제외한 비목(합계제외)은 뺀 값 — 패널 표의 합계 행과 같음',
    ...bgtLines(b.bgtAmt, tot('cary'), tot('inter'), '  '), `  현재사용: ${exec}   # 승인액 ${b.apprAmt || 0} + 미청구 ${unb} + 승인전 ${req}`,
    `  미청구: ${unb}`, `  예산잔액: ${balAfter}`, `  집행비율: ${pctOf(exec, b.bgtAmt)}`,
    `  추가집행예상: ${pv.sum}`, `  사용예상: ${exec + pv.sum}`, `  예상잔액: ${balAfter - pv.sum}`, `  예상집행비율: ${pctOf(exec + pv.sum, b.bgtAmt)}`);
  if (o.note) L.push(`# ${o.note}`);
  return L.join('\n') + '\n';
}
/* 클립보드 — navigator.clipboard 가 막히면 숨긴 textarea + execCommand('copy') */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) {}
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return !!ok;
  } catch (e) { return false; }
}

function find(plans, prjNo, key, id) { return listOf(plans, prjNo, key).find((e) => e.id === id) || null; }
function upsert(plans, prjNo, key, entry) {
  if (!plans[prjNo]) plans[prjNo] = {};
  if (!plans[prjNo][key]) plans[prjNo][key] = [];
  const list = plans[prjNo][key];
  const i = list.findIndex((e) => e.id === entry.id);
  if (i >= 0) list[i] = entry; else list.push(entry);
}
function remove(plans, prjNo, key, id) {
  const byKey = plans[prjNo]; if (!byKey || !byKey[key]) return;
  byKey[key] = byKey[key].filter((e) => e.id !== id);
  if (!byKey[key].length) delete byKey[key];
  if (!Object.keys(byKey).length) delete plans[prjNo];
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const isoToday = () => { const t = api._now(); return `${t.getFullYear()}-${F.pad2(t.getMonth() + 1)}-${F.pad2(t.getDate())}`; };

async function load() {
  try {
    const r = await chrome.storage.local.get([KEY, HKEY, TKEY, DKEY, SKEY, 'rndUser']);
    if (r[HKEY] !== undefined) { try { chrome.storage.local.remove(HKEY); } catch (e) {} }   // 이전 버전의 감춤 목록 정리
    savedAtCache = F.num(r[TKEY]) || 0;
    deletedCache = r[DKEY] || {};
    syncCache = r[SKEY] || null;
    whoCache = String((r.rndUser && r.rndUser.userNm) || '');
    return r[KEY] || {};
  } catch (e) { return {}; }
}
/* 90일 지난 묘비는 버림 (lib/plan-sync.js 도 같은 규칙). 값은 { ts, prj } 또는 이전 형식 숫자 */
function gcTomb(d) {
  const out = {}; const t0 = Date.now() - TOMB_TTL;
  for (const [id, v] of Object.entries(d || {})) { const ts = (v && typeof v === 'object') ? F.num(v.ts) : F.num(v); if (ts > t0) out[id] = (v && typeof v === 'object') ? { ts, prj: String(v.prj || '') } : ts; }
  return out;
}
/* 저장. prjNo 를 주면 저장소를 다시 읽어 그 과제 몫만 바꾼다 — eClass 탭·팝업·백그라운드 동기화가 같은 키를 쓰므로 어느 한쪽의 오래된 메모리로 다른 과제를 덮어쓰지 않게 (2026-09-27 시험 중 다른 과제 항목이 사라진 일이 있어 방어) */
async function save(plans, deleted, prjNo) {
  const patch = { [TKEY]: Date.now() };
  if (deleted) patch[DKEY] = gcTomb(deleted);
  if (prjNo) {
    const cur = Object.assign({}, ((await chrome.storage.local.get(KEY))[KEY]) || {});
    if (plans && plans[prjNo] && Object.keys(plans[prjNo]).length) cur[prjNo] = plans[prjNo]; else delete cur[prjNo];
    patch[KEY] = cur;
  } else patch[KEY] = plans;
  await chrome.storage.local.set(patch);
}
/* 백그라운드에 공유 요청 (공유 (Plus) 가 꺼져 있으면 백그라운드가 무시). edit 는 4초 모아서(planSyncQueue), 나머지는 바로(planSync). prjNo 를 주면 그 과제만 (view: 눈 아이콘으로 펼칠 때) */
api.requestSync = (reason, prjNo) => {
  try { const r = api.send(Object.assign({ type: reason === 'edit' ? 'planSyncQueue' : 'planSync', reason }, prjNo ? { prjNo } : {})); if (r && r.catch) r.catch(() => {}); } catch (e) {}
};
/* 이 과제의 예상 비용 공유 파일 { webUrl(브라우저로 열 주소 — 예상비용.json planUrl, 아직 없으면 과제 폴더 folderUrl), title, folder, isFile } — 마지막 공유 결과(planSyncState.pages[과제번호])에서 · 링크만 (render.js 의 열기(↗) 링크) */
api.pageOf = (state, prjNo) => {
  const p = state.planSync && state.planSync.pages && state.planSync.pages[prjNo];
  const url = p ? (p.planUrl || p.folderUrl || '') : '';
  return url ? { webUrl: url, title: p.title || '', folder: p.folder || '', isFile: !!p.planUrl } : null;
};
api.linkOf = (state, prjNo) => { const p = api.pageOf(state, prjNo); return p ? p.webUrl : ''; };

/* 패널(host)에 위임 리스너를 붙인다. draw() 는 렌더러 호출. state.plans 는 미리 load() 로 채워 둔다.
 * data-act: plan-open(＋ 버튼, data-prj/data-key) · plan-edit/plan-del(data-id) · plan-save · plan-cancel
 *           plan-qty(항목 줄의 수량 −/＋, data-id/data-d) · plan-step(폼의 수량 −/＋, data-d) · plan-sub(폼의 월간 구독 켜기/끄기)
 *           plan-hide(표 머리글 눈 아이콘: 과제 단위 보이기/감추기, data-prj. 기본은 감춤이고 보이기는 이 화면에서만) · plan-persist(저장 아이콘: 지금 저장, 저장됨 표시)
 * 입력칸 data-plan: name(세목) / qty(수량) / unit(단가) / amt(금액) / date(구독 첫 결제일). 수량·단가를 적으면 금액을, 금액을 적으면 단가를 맞춰 준다.
 * 구독이면 수량은 결제일에서 자동 계산되고 [data-plan-out="subqty"] 에 남은 횟수를 표시 */
function bind(host, state, draw) {
  if (!state.plans) state.plans = {};
  if (!state.planShown) state.planShown = new Set();   // 눈 아이콘으로 펼쳐 둔 과제 (이 화면에서만)
  if (!state.planSavedAt) state.planSavedAt = savedAtCache;
  if (!state.planDeleted) state.planDeleted = deletedCache;
  if (state.planSync === undefined) state.planSync = syncCache;
  if (!state.planWho) state.planWho = whoCache;
  let savedTimer = 0;
  const input = (f) => host.querySelector(`[data-plan="${f}"]`);
  const focus = (f) => { const el = input(f); if (el) { el.focus(); try { el.select(); } catch (e) {} } };
  const swallow = (r) => { if (r && r.catch) r.catch(() => {}); };
  const persist = (prjNo) => { try { const r = save(state.plans, state.planDeleted, prjNo); if (r && r.then) r.then(() => { state.planSavedAt = Date.now(); api.requestSync('edit'); }); swallow(r); } catch (e) {} };
  /* 아이콘 옆 상태 글("저장됨" · "공유 파일과 맞추는 중…" · "공유 폴더 주소 복사됨" · 실패 이유). busy 면 지우지 않고, 아니면 ms 뒤에 지움 */
  const show = (prjNo, text, error, busy, ms) => {
    state.planSaved = { prjNo, text, error: !!error, busy: !!busy }; if (!error) state.planSavedAt = Date.now(); draw();
    clearTimeout(savedTimer); if (!busy) savedTimer = setTimeout(() => { state.planSaved = null; draw(); }, ms || 3000);
  };
  const plusOn = (prjNo) => { const s = state.data && state.data.settings; return !!(s && s.planSync && (!Array.isArray(s.sharePick) || s.sharePick.includes(String(prjNo || '')))); };   // 과제별 공유에서 고르지 않은 과제는 꺼진 것으로
  const OFF_MSG = '공유 (Plus)가 꺼져 있습니다 · 툴바 팝업 아래 줄에서 켜세요';
  const OFF_PRJ_MSG = '이 과제는 공유하지 않습니다 · 설정 › 공유 (Plus) › 과제별 공유 › 공유할 과제에서 고르세요';
  /* 과제 폴더 주소 복사(⬆): 백그라운드 shareFolderCopy(prjNo) 가 이 과제 폴더(아직 모르면 밑폴더 — r.what 'base')를 여는 주소를 클립보드에 복사한다(오프스크린 문서 — 폴더를 푸는 데 몇 초 걸려도 됨). 동료는 설정 › 공유 (Plus) 의 공유 폴더 칸에 붙여 넣는다 */
  async function copyFolder(prjNo) {
    show(prjNo, '과제 폴더 주소를 복사하는 중…', false, true);
    let r = null;
    try { r = await api.send({ type: 'shareFolderCopy', prjNo }); } catch (e) { r = { ok: false, error: String((e && e.message) || e) }; }
    if (!r || r.skipped) show(prjNo, `공유 꺼짐: ${((r && r.missing) || []).join(' · ') || '설정을 확인하세요'}`, true, false, 6000);
    else if (r.ok && r.copied) show(prjNo, r.what === 'project' ? '과제 폴더 주소 복사됨 · 동료가 설정 › 공유 (Plus) 의 공유 폴더 칸에 붙여 넣으면 같은 파일을 씁니다' : '과제 폴더를 아직 몰라 공유 폴더(밑폴더) 주소를 복사했습니다 · 동기화 뒤 다시', r.what !== 'project', false, 7000);
    else if (r.ok) show(prjNo, `주소 복사 실패 (클립보드) · ${r.url || ''}`, true, false, 8000);
    else show(prjNo, `실패: ${r.error || r.message || '응답 없음'}`, true, false, 8000);
  }
  const stamp = (e) => { e.ts = Date.now(); if (state.planWho) e.by = state.planWho; return e; };   // 마지막 수정 시각·작성자 (동기화 병합 기준)
  const close = () => { state.planEdit = null; state.planDraft = null; state.planError = ''; };
  const setVal = (f, v) => { const el = input(f); if (el) el.value = v; };

  /* 폼 값 연동: 수량/단가가 바뀌면 금액, 금액이 바뀌면 단가. 구독이면 수량은 결제일에서 계산 */
  function recalc(d, f) {
    if (d.sub) {
      d.qty = String(subRemaining(d.date).qty);
      const out = host.querySelector('[data-plan-out="subqty"]'); if (out) out.textContent = d.qty;
      if (f === 'date') f = 'qty';
    }
    const qty = F.num(d.qty);
    if (f === 'qty' || f === 'unit') {
      const u = F.num(d.unit);
      if (u) { d.amt = F.money(Math.round(qty * u)); setVal('amt', d.amt); }
    } else if (f === 'amt') {
      const a = F.num(d.amt);
      if (a && qty > 0) { d.unit = F.money(Math.round(a / qty)); setVal('unit', d.unit); }
    }
  }
  function submit() {
    const pe = state.planEdit; if (!pe) return;
    const d = state.planDraft || EMPTY();
    const name = String(d.name || '').trim();
    if (!name) { state.planError = '세목을 입력하세요'; draw(); focus('name'); return; }
    const entry = stamp({ id: pe.id || newId(), name });
    if (d.sub) {   // 월간 구독: 결제일 + 단가(월 결제액). 남은 횟수가 0이어도 저장은 된다 (금액 0)
      const r = subRemaining(d.date);
      if (!r.day) { state.planError = '결제일을 고르세요'; draw(); focus('date'); return; }
      let unit = F.num(d.unit), amt = F.num(d.amt);
      if (!unit && amt && r.qty > 0) unit = Math.round(amt / r.qty);
      if (!(unit > 0)) { state.planError = '월 결제액(단가)을 입력하세요'; draw(); focus('unit'); return; }
      Object.assign(entry, { qty: r.qty, unit, amt: Math.round(r.qty * unit), sub: { date: String(d.date).trim() } });
    } else {
      let qty = F.num(d.qty); if (!(qty > 0)) qty = 1;
      let unit = F.num(d.unit), amt = F.num(d.amt);
      if (!amt && unit) amt = Math.round(qty * unit);
      if (!unit && amt) unit = Math.round(amt / qty);
      if (!(amt > 0)) { state.planError = '단가 또는 금액을 입력하세요'; draw(); focus(unit ? 'amt' : 'unit'); return; }
      Object.assign(entry, { qty, unit, amt });
    }
    upsert(state.plans, pe.prjNo, pe.key, entry);
    close(); persist(pe.prjNo); draw();
  }

  host.addEventListener('click', (ev) => {
    const btn = ev.target.closest('[data-act^="plan-"]'); if (!btn) return;
    ev.preventDefault();
    const act = btn.dataset.act, prjNo = btn.dataset.prj, key = btn.dataset.key, id = btn.dataset.id;
    if (act === 'plan-open') {
      state.planEdit = { prjNo, key, id: null }; state.planDraft = EMPTY(); state.planError = '';
      state.expanded.add(prjNo);
      state.planShown.add(prjNo);   // 새 항목이 바로 보이도록 펼침 (기본은 감춤)
      draw(); focus('name');
    } else if (act === 'plan-edit') {
      const e = find(state.plans, prjNo, key, id); if (!e) return;
      state.planEdit = { prjNo, key, id };
      state.planDraft = { name: e.name || '', qty: String(qtyOf(e)), unit: e.unit ? F.money(e.unit) : '', amt: amtOf(e) ? F.money(amtOf(e)) : '', sub: isSub(e), date: isSub(e) ? e.sub.date : '' };
      state.planError = ''; draw(); focus('name');
    } else if (act === 'plan-cancel') { close(); draw(); }
    else if (act === 'plan-save') { submit(); }
    else if (act === 'plan-del') {
      remove(state.plans, prjNo, key, id);
      state.planDeleted[id] = { ts: Date.now(), prj: prjNo };   // 묘비: 동기화 때 다른 사람 쪽에서도 지워지게 (과제별 페이지에 실림)
      if (state.planEdit && state.planEdit.id === id) close();
      persist(prjNo); draw();
    } else if (act === 'plan-qty') {   // 항목 줄의 수량 −/＋: 수량 1 이상, 금액 = 수량 × 단가 (구독은 자동 계산이라 버튼이 없음)
      const e = find(state.plans, prjNo, key, id); if (!e || isSub(e)) return;
      const qty = Math.max(1, (F.num(e.qty) || 1) + (F.num(btn.dataset.d) || 0));
      if (qty === e.qty) return;
      const unit = F.num(e.unit) || (F.num(e.amt) && e.qty ? Math.round(F.num(e.amt) / e.qty) : 0);
      e.qty = qty; if (unit) { e.unit = unit; e.amt = Math.round(qty * unit); }
      stamp(e);
      persist(prjNo); draw();
    } else if (act === 'plan-step') {   // 폼의 수량 −/＋
      const d = state.planDraft || (state.planDraft = EMPTY());
      if (d.sub) return;
      d.qty = String(Math.max(1, (F.num(d.qty) || 0) + (F.num(btn.dataset.d) || 0)));
      setVal('qty', d.qty); recalc(d, 'qty');
    } else if (act === 'plan-sub') {   // 폼의 월간 구독 켜기/끄기. 켜면 결제일 기본값은 오늘
      const d = state.planDraft || (state.planDraft = EMPTY());
      d.sub = !d.sub;
      if (d.sub) { if (!d.date) d.date = isoToday(); recalc(d, 'date'); }
      else if (!(F.num(d.qty) > 0)) d.qty = '1';
      state.planError = ''; draw(); focus(d.sub ? 'date' : 'unit');
    } else if (act === 'plan-hide') {   // 과제 단위 보이기/감추기 (저장하지 않음). 감출 때 열린 폼은 닫는다. 펼칠 때 Plus 가 켜져 있으면 그 과제를 공유 파일과 바로 맞춘다(view)
      if (state.planShown.has(prjNo)) { state.planShown.delete(prjNo); if (state.planEdit && state.planEdit.prjNo === prjNo) close(); }
      else { state.planShown.add(prjNo); if (plusOn(prjNo)) api.requestSync('view', prjNo); }
      draw();
    } else if (act === 'plan-persist') {   // 저장 아이콘: 지금 저장하고 "저장됨". Plus 가 켜져 있으면 저장 직후 그 과제를 공유 파일과 바로 맞추고 결과를 덧붙인다
      (async () => {
        try { await save(state.plans, state.planDeleted, prjNo); } catch (e) { show(prjNo, '저장 실패', true); return; }
        if (!plusOn(prjNo)) { show(prjNo, '저장됨'); return; }
        show(prjNo, '저장됨 · 공유 파일과 맞추는 중…', false, true);
        let r = null;
        try { r = await api.send({ type: 'planSync', reason: 'manual', prjNo }); } catch (e) { r = null; }
        const pg = r && r.pages ? r.pages[prjNo] : null;
        if (!r || r.skipped) show(prjNo, '저장됨');
        else if (pg && pg.error) show(prjNo, `저장됨 · 공유 실패: ${pg.error}`, true, false, 8000);
        else if (r.ok) show(prjNo, pg && pg.pulled ? '저장됨 · 공유 파일의 항목 반영' : pg && pg.pushed ? '저장됨 · 공유 파일에 씀' : '저장됨 · 공유 파일과 같음', false, false, 4000);
        else show(prjNo, `저장됨 · 공유 실패: ${r.error || '응답 없음'}`, true, false, 8000);
      })();
    } else if (act === 'plan-yaml') {   // 비목 머리글 복사: 비목별 현재 사용 · 사용 예상 · 추가 집행 내역 YAML
      const d = state.data || {}, p = (d.projects || []).find((x) => String(x.prjNo) === String(prjNo));
      if (!p) { show(prjNo, '과제를 찾지 못했습니다', true, false, 5000); return; }
      const n = ((p.budget && p.budget.items) || []).length;
      copyText(yamlOf(p, state.plans, d.settings || {})).then((ok) => show(prjNo, ok ? `비목 ${n}개 YAML 복사됨 (현재 사용 · 사용 예상 · 추가 집행)` : '복사 실패 (클립보드)', !ok, false, ok ? 4000 : 6000));
    } else if (act === 'plan-export') {   // 공유 폴더 주소 복사: 동료가 설정의 공유 폴더 칸에 붙여 넣으면 같은 폴더의 같은 과제 파일을 쓴다
      if (!plusOn(prjNo)) { show(prjNo, state.data && state.data.settings && state.data.settings.planSync ? OFF_PRJ_MSG : OFF_MSG, true, false, 6000); return; }
      copyFolder(prjNo);
    }
  });
  host.addEventListener('input', (ev) => {
    const el = ev.target;
    const f = el && el.dataset ? el.dataset.plan : null; if (!f) return;
    const d = state.planDraft || (state.planDraft = EMPTY());
    d[f] = el.value; recalc(d, f);
  });
  host.addEventListener('keydown', (ev) => {
    const el = ev.target;
    if (!el || !el.dataset || !el.dataset.plan) return;
    if (ev.key === 'Enter') { ev.preventDefault(); submit(); }
    else if (ev.key === 'Escape') { ev.preventDefault(); close(); draw(); }
    else if (el.dataset.plan === 'qty' && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {   // 수량 칸에서 ↑/↓ 로 증감
      ev.preventDefault();
      const d = state.planDraft || (state.planDraft = EMPTY());
      d.qty = String(Math.max(1, (F.num(d.qty) || 0) + (ev.key === 'ArrowUp' ? 1 : -1)));
      el.value = d.qty; recalc(d, 'qty');
    }
  });
  // 단가·금액 칸은 포커스를 벗어나면 천 단위 구분 기호로 정리
  host.addEventListener('focusout', (ev) => {
    const el = ev.target; const f = el && el.dataset ? el.dataset.plan : null;
    if (f !== 'unit' && f !== 'amt') return;
    const v = F.num(el.value); el.value = v ? F.money(v) : '';
    if (state.planDraft) state.planDraft[f] = el.value;
  });
  // 다른 창(팝업 ↔ eClass)이나 백그라운드 공유가 바꾼 값 반영
  try {
    chrome.storage.onChanged.addListener((ch, area) => {
      try {
        if (area !== 'local') return;
        if (ch[TKEY]) state.planSavedAt = F.num(ch[TKEY].newValue) || state.planSavedAt;
        if (ch[DKEY]) state.planDeleted = ch[DKEY].newValue || {};
        if (ch[SKEY]) { state.planSync = ch[SKEY].newValue || null; if (!ch[KEY]) draw(); }
        if (ch[KEY]) { state.plans = ch[KEY].newValue || {}; draw(); }
      } catch (e) {}
    });
  } catch (e) {}
  api.requestSync('load');   // 공유 (Plus): 패널을 열 때 공유 파일과 한 번 맞춤 (꺼져 있으면 백그라운드가 무시)
}

Object.assign(api, { KEY, DKEY, SKEY, AUTO_KEYS, itemKey, keyName, listOf, sumOf, projectTotal, itemPlan, projectView, isAutoItem, yamlOf, find, load, save, gcTomb, bind, subRemaining, isSub, qtyOf, amtOf });

export default api;
