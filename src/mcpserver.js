// 설정 → 연결의 「MCP 서버」 카드 — 메일·Teams·OneNote 가 쓰는 KR_MS365_mcp 서버를 이 PC 에 설치하고 켠다
// (2026-12-25 사용자 지정: "mcp 서버 깃 정보를 이 프로젝트 브릿지에 두고, 연결해 두고 설치할 수 있게 해줘").
// 일은 다리(native/mcpserver.mjs)가 한다 — 여기는 다리에 묻는 것(askMcpServer)과 형편을 카드의 글로 바꾸는 것(mcpServerView)뿐이다.
// 깃 정보(저장소 주소)는 native/mcp-server.json 이 정본이고, 확장은 무엇을 할지(형편 보기·설치·업데이트·서버 시작)만 고른다.

const BRIDGE_HOST = 'com.krs.meetingroom';
const KIND = { install: '설치', update: '업데이트', start: '서버 시작' };
/** 끝난 작업의 마지막 말을 카드에 남겨 두는 시간. */
const DONE_NOTE_MS = 10 * 60_000;
const ERROR_NOTE_MS = 60 * 60_000;

/**
 * 다리에 묻는다. 던지지 않는다 — 다리가 없으면 { bridge: false }, 이 기능을 모르는 다리(다른 폴더의 옛 사본)면 { old: true }.
 * @param {'mcpStatus'|'mcpInstall'|'mcpStart'} task
 */
export async function askMcpServer(task, extra = {}, { api = globalThis.chrome, host = BRIDGE_HOST } = {}) {
  if (typeof api?.runtime?.sendNativeMessage !== 'function') return { ok: false, bridge: false, error: '로컬 브릿지를 쓸 수 없습니다' };
  try {
    const r = await api.runtime.sendNativeMessage(host, { ...extra, task });
    if (r?.ok === false && /^알 수 없는 작업/.test(String(r.error || ''))) return { ok: false, old: true, error: r.error };
    return r && typeof r === 'object' ? r : { ok: false, error: '브릿지가 답하지 않았습니다' };
  } catch (err) {
    return { ok: false, bridge: false, error: String(err?.message || err) };
  }
}

/** 확장 꾸러미 안의 깃 정보(native/mcp-server.json) — 다리가 없어도 어디서 받는지는 보인다. 못 읽으면 null. */
export async function mcpServerSpec({ api = globalThis.chrome, fetchFn = globalThis.fetch } = {}) {
  try {
    const res = await fetchFn(api.runtime.getURL('native/mcp-server.json'));
    const j = await res.json();
    return j && typeof j.repo === 'string' ? j : null;
  } catch {
    return null;
  }
}

/**
 * 다리가 준 형편을 카드의 글로 — 배지(badge·tone: on/off/checking)·아래 한 줄(note, bad 면 붉게)·단추(install 은 글자, 비면 숨김).
 * @param {object|null} s native/mcpserver.mjs 의 status 답(또는 askMcpServer 의 실패 답). null 이면 아직 묻지 않음.
 */
export function mcpServerView(s, { now = Date.now() } = {}) {
  const v = { badge: '확인 전', tone: '', title: '', note: '', bad: false, repo: s?.repo || '', dir: s?.dir || '', busy: false, install: '', update: false, start: false };
  if (!s) return v;
  if (s.bridge === false) return { ...v, badge: '브릿지 없음', tone: 'off', title: s.error || '', note: '로컬 브릿지가 있어야 설치할 수 있습니다 — LLM 탭에서 먼저 연결하세요.' };
  if (s.old) return { ...v, badge: '브릿지가 옛 판', tone: 'off', note: '등록된 브릿지가 이 기능을 모릅니다 — 이 폴더의 브릿지를 다시 등록하세요.' };
  if (!s.ok) return { ...v, badge: '확인 실패', tone: 'off', note: s.error || '', bad: true };

  const job = s.job;
  const last = job?.lines?.at(-1) || '';
  if (s.next === 'wait') return { ...v, badge: `${KIND[job.kind] || '작업'} 중 — ${job.step || '준비 중'}`, tone: 'checking', note: last, busy: true };

  const down = (s.servers || []).filter((x) => !x.up).map((x) => x.label);
  const hash = s.head?.hash ? ` · ${s.head.hash}` : '';
  v.title = s.head?.subject || '';
  if (s.next === 'other') Object.assign(v, { badge: '다른 저장소가 있음', tone: 'off', note: `${s.dir} 에 다른 저장소가 있습니다 — 폴더를 옮긴 뒤 ‘확인’을 누르세요.` });
  else if (s.next === 'install') Object.assign(v, { badge: s.cloned ? '받아 둠 · 실행 환경 없음' : '설치 안 됨', tone: 'off', install: '설치' });
  else if (s.next === 'env') {
    Object.assign(v, { badge: '설치됨 · .env 값 필요', tone: 'off', start: true, update: true,
      note: `${s.env.file} 에 ${s.env.missing.join(' · ')} 값을 적은 뒤 ‘서버 시작’을 누르세요.` });
  } else if (s.next === 'link') Object.assign(v, { badge: '설치됨 · 확장 주소 미등록', tone: 'off', install: '확장 연결', update: true, note: '서버의 허용 목록에 이 확장의 주소가 없습니다 — ‘확장 연결’이 더하고 서버를 다시 켭니다.' });
  else if (s.next === 'start') Object.assign(v, { badge: `${down.length === s.servers.length ? '꺼짐' : '일부 꺼짐'} — ${down.join(' · ')}`, tone: 'off', start: true, update: true });
  else Object.assign(v, { badge: `실행 중${hash}`, tone: 'on', update: true });

  // 방금 끝난 작업의 결과 — 실패는 까닭을, 성공은 마지막 말을 잠깐 남긴다(.env 안내가 있으면 그것이 먼저).
  const age = now - (job?.endedAt || 0);
  if (job?.state === 'error' && age < ERROR_NOTE_MS) Object.assign(v, { note: `${KIND[job.kind] || '작업'} 실패 — ${job.error}`, bad: true });
  else if (job?.state === 'done' && age < DONE_NOTE_MS && !v.note && last) v.note = last;
  return v;
}
