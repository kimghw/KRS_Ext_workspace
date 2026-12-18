import { BRIDGE_HOST } from './gmmail.js';
import { createPersonalFiles } from './personalfiles.js';
import { CHECKPOINT, syncPersonal } from './personalsync.js';

const ON = 'personalSyncOn';
const bridgeError = () => new Error('개인 동기화 브리지에 연결할 수 없습니다. 설정 › LLM의 로컬 연결을 확인하세요.');

// 한 번의 맞춤에 포트 하나. 큰 파일의 조각마다 node 프로세스를 새로 띄우지 않는다.
export function openPersonalPort(runtime) {
  const port = runtime.connectNative(BRIDGE_HOST);
  let pending, closed = false;
  function close() {
    if (closed) return;
    closed = true;
    pending?.reject(bridgeError());
    port.disconnect();
  }
  port.onDisconnect.addListener(() => { void runtime.lastError; close(); });
  port.onMessage.addListener(r => {
    if (!pending) return;
    const job = pending;
    pending = null;
    if (r?.ok) job.resolve(r);
    else job.reject(Object.assign(new Error(r?.error || '개인 저장소 오류'), {code:r?.code}));
  });
  return {
    close,
    send(msg) {
      return new Promise((resolve,reject) => {
        if (closed || pending) throw bridgeError();
        const timer = setTimeout(close, 30000);
        pending = {
          resolve(r) { clearTimeout(timer); resolve(r); },
          reject(e) { clearTimeout(timer); reject(e); },
        };
        try { port.postMessage({task:'personalSync',...msg}); } catch { close(); }
      });
    },
  };
}

async function runNative({api,...opts}) {
  const pipe = openPersonalPort(api.runtime);
  try {
    return await syncPersonal({...opts, storage:api.storage.local, files:createPersonalFiles(), send:pipe.send});
  } finally { pipe.close(); }
}

export async function wirePersonalSync({$, api = chrome, ready = ()=>true, refresh = ()=>{}, run = runNative}) {
  const on = $('personalOn'), button = $('personalRun'), restore = $('personalRestore');
  const state = $('personalStatus'), choices = $('personalConflicts');
  const doc = on.ownerDocument;
  let enabled = false, busy = false, stopped = false, timer, interval, queued = false;
  const status = (message, error=false) => {
    state.textContent = message;
    state.classList.toggle('error',error);
  };
  function controls() {
    on.checked = enabled;
    on.disabled = busy;
    button.disabled = !enabled || busy;
    restore.disabled = busy;
    for (const btn of choices.querySelectorAll('button')) btn.disabled = busy;
  }
  function showResults({skipped,conflicts,pushed,pulled}) {
    const clock = new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
    restore.hidden = !skipped;
    restore.textContent = '빠진 '+skipped+'건 다시 받기';
    const info = [clock, pushed || pulled ? '보냄 '+pushed+'건 · 받음 '+pulled+'건' : '변경 없음'];
    if (skipped) info.push('이 프로필에서 빠진 '+skipped+'건 보존');
    if (conflicts.length) info.push('양쪽에서 수정한 '+conflicts.length+'건 선택 필요');
    status(info.join(' · '), !!conflicts.length);
    choices.replaceChildren();
    for (const conflict of conflicts) {
      const row = doc.createElement('div'), actions = doc.createElement('div');
      row.textContent = conflict.title || '제목 없음';
      actions.className = 'set-actions';
      for (const [choice,label] of [['local','이 프로필 값 사용'],['remote','개인 저장소 값 사용']]) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.className = 'ghost small';
        btn.dataset.choice = choice;
        btn.onclick = () => {
          const target = choice === 'local' ? '개인 저장소' : '이 프로필';
          if (doc.defaultView.confirm(target+'의 해당 항목과 파일을 선택한 사본으로 교체할까요?')) {
            start({resolve:{...conflict,choice},full:true});
          }
        };
        actions.append(btn);
      }
      row.append(actions);
      choices.append(row);
    }
  }
  function schedule(delay=2500) {
    clearTimeout(timer);
    if (enabled && !stopped) timer = setTimeout(()=>start(),delay);
  }
  async function start(options={}) {
    if (!enabled || stopped) return;
    if (busy) { queued = true; return; }
    clearTimeout(timer);
    busy = true;
    controls();
    let bytes = 0;
    status('자문·메일을 확인하고 있습니다…');
    try {
      const task = () => run({api, ...options, ready:()=>enabled && !stopped && ready(), progress:n=>{
        const mb = Math.floor(bytes / 1048576);
        bytes += n;
        if (bytes >= (mb+1)*1048576) status('개인 동기화 중 · '+(mb+1)+' MB 처리');
      }});
      const locks = globalThis.navigator?.locks;
      const result = await (locks ? locks.request(CHECKPOINT,task) : task());
      if (enabled) showResults(result);
    } catch (e) {
      if (e.code === 'STALE' || e.code === 'BUSY') {
        status('편집 또는 다른 작업이 끝나면 다시 맞춥니다.');
        schedule(5000);
      } else status('개인 동기화 중단 · '+e.message,true);
    } finally {
      busy = false;
      controls();
      if (queued) { queued = false; schedule(); }
    }
  }
  function activate(value, initial=false) {
    enabled = value === true;
    clearTimeout(timer);
    clearInterval(interval);
    choices.replaceChildren();
    restore.hidden = true;
    controls();
    if (!enabled) {
      status('꺼짐 · 이 프로필과 개인 저장소의 기존 데이터는 유지됩니다.');
      return;
    }
    interval = setInterval(()=>{ if (!doc.hidden) start(); },60000);
    if (initial) schedule(1200);
    else start({full:true});
  }
  function onStorage(changes, area) {
    if (area !== 'local' || stopped) return;
    if (changes[ON] && enabled !== changes[ON].newValue) activate(changes[ON].newValue);
    if (changes[CHECKPOINT] && (changes.mailtrackBook || changes.gongmunDraft)) {
      Promise.resolve(refresh()).catch(()=>status('동기화 완료 · 패널을 다시 열어 확인하세요.',true));
    } else if (changes.mailtrackBook || changes.gongmunDraft || changes.gongmunMail || changes.myName) schedule();
  }
  on.onchange = async () => {
    const value = on.checked;
    try {
      await api.storage.local.set({[ON]:value});
      if (enabled !== value) activate(value);
    } catch { controls(); status('설정을 저장할 수 없습니다.',true); }
  };
  button.onclick = ()=>start({full:true});
  restore.onclick = ()=>start({full:true,restore:true});
  activate((await api.storage.local.get([ON]))[ON],true);
  api.storage.onChanged?.addListener(onStorage);
  return {stop() {
    stopped = true;
    clearInterval(interval);
    clearTimeout(timer);
    api.storage.onChanged?.removeListener?.(onStorage);
  }};
}
