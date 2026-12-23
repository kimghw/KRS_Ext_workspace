import { BRIDGE_HOST } from './gmmail.js';
import { createPersonalFiles, withoutMailFiles } from './personalfiles.js';
import { mergeMail } from './personalmerge.js';
import { createCloudStore } from './personalcloud.js';
import { CHECKPOINT, CLOUD_CHECKPOINT, syncPersonal } from './personalsync.js';

const ON = 'personalSyncOn', CLOUD_ON = 'personalCloudOn';
// 쓸 때마다 작업 창이 열리므로 고친 것은 모아서, 다른 PC의 변경은 5분마다 본다.
const CLOUD_GAP = 60000, CLOUD_EVERY = 300000;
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
    return await syncPersonal({...opts, storage:api.storage.local, files:createPersonalFiles(), send:pipe.send, merge:mergeMail});
  } finally { pipe.close(); }
}

let cloud;
async function runCloudStore({api,...opts}) {
  cloud ||= createCloudStore({api});
  try {
    return await syncPersonal({...opts, storage:api.storage.local, files:withoutMailFiles(createPersonalFiles()), send:cloud.send,
      stateKey:CLOUD_CHECKPOINT, merge:mergeMail});
  } finally { await cloud.close(); }
}

export async function wirePersonalSync({$, api = chrome, ready = ()=>true, refresh = ()=>{}, run = runNative, runCloud = runCloudStore, now = Date.now}) {
  const on = $('personalOn'), button = $('personalRun'), restore = $('personalRestore'), choices = $('personalConflicts');
  const cloudOn = $('personalCloudOn'), login = $('personalCloudOpen');
  const doc = on.ownerDocument;
  const stores = {
    local: {run, state:$('personalStatus'), name:'개인 저장소', last:null},
    cloud: {run:runCloud, state:$('personalCloudStatus'), name:'OneDrive', last:null},
  };
  let enabled = false, clouded = false, busy = false, stopped = false, timer, interval, queued = false;
  let dirty = false, cloudAt = -Infinity;
  const status = (message, error=false, store=stores.local) => {
    store.state.textContent = message;
    store.state.classList.toggle('error',error);
  };
  function controls() {
    on.checked = enabled;
    on.disabled = busy;
    cloudOn.checked = clouded;
    cloudOn.disabled = !enabled || busy;
    button.disabled = !enabled || busy;
    restore.disabled = busy;
    for (const btn of choices.querySelectorAll('button')) btn.disabled = busy;
  }
  function showResult(store) {
    const {skipped,conflicts,pushed,pulled} = store.last;
    const clock = new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
    const info = [clock, pushed || pulled ? '보냄 '+pushed+'건 · 받음 '+pulled+'건' : '변경 없음'];
    if (store === stores.cloud) info.unshift('OneDrive');
    if (skipped) info.push('이 프로필에서 빠진 '+skipped+'건 보존');
    if (conflicts.length) info.push('양쪽에서 수정한 '+conflicts.length+'건 선택 필요');
    status(info.join(' · '), !!conflicts.length, store);
    paintChoices();
  }
  function paintChoices() {
    const skipped = Math.max(stores.local.last?.skipped || 0, stores.cloud.last?.skipped || 0);
    restore.hidden = !skipped;
    restore.textContent = '빠진 '+skipped+'건 다시 받기';
    choices.replaceChildren();
    for (const [id,store] of Object.entries(stores)) for (const conflict of store.last?.conflicts || []) {
      const row = doc.createElement('div'), actions = doc.createElement('div');
      row.textContent = conflict.title || '제목 없음';
      actions.className = 'set-actions';
      for (const [choice,label] of [['local','이 프로필 값 사용'],['remote',store.name+' 값 사용']]) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.className = 'ghost small';
        btn.dataset.choice = choice;
        btn.dataset.store = id;
        btn.onclick = () => {
          const target = choice === 'local' ? store.name : '이 프로필';
          if (doc.defaultView.confirm(target+'의 해당 항목과 파일을 선택한 사본으로 교체할까요?')) {
            start({resolve:{...conflict,choice},full:true},id);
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
  const cloudDue = () => now() - cloudAt >= (dirty ? CLOUD_GAP : CLOUD_EVERY);
  async function attempt(store, options) {
    const active = () => enabled && !stopped && (store === stores.local || clouded);
    const label = store === stores.cloud ? 'OneDrive 동기화' : '개인 동기화';
    let bytes = 0;
    status(store === stores.cloud ? 'OneDrive를 확인하고 있습니다…' : '자문·메일을 확인하고 있습니다…',false,store);
    try {
      const task = () => store.run({api, ...options, ready:()=>active() && ready(), progress:n=>{
        const mb = Math.floor(bytes / 1048576);
        bytes += n;
        if (bytes >= (mb+1)*1048576) status(label+' 중 · '+(mb+1)+' MB 처리',false,store);
      }});
      // 두 저장소가 같은 장부를 고치므로 자물쇠도 하나다.
      const locks = globalThis.navigator?.locks;
      const result = await (locks ? locks.request(CHECKPOINT,task) : task());
      if (active()) { store.last = result; showResult(store); }
    } catch (e) {
      if (!active()) return;
      if (e.code === 'STALE' || e.code === 'BUSY') {
        status('편집 또는 다른 작업이 끝나면 다시 맞춥니다.',false,store);
        if (store === stores.cloud) cloudAt = -Infinity;
        schedule(5000);
      } else {
        status(label+' 중단 · '+e.message,true,store);
        if (store === stores.cloud) login.hidden = e.kind !== 'auth';
      }
    }
  }
  /** only: 한 저장소의 충돌만 푼다. 그 밖에 options가 있으면(직접 누름) 두 곳을 모두 맞춘다. */
  async function start(options={}, only) {
    if (!enabled || stopped) return;
    if (busy) { queued = true; return; }
    clearTimeout(timer);
    busy = true;
    controls();
    try {
      if (only !== 'cloud') await attempt(stores.local,options);
      if (enabled && clouded && only !== 'local' && (Object.keys(options).length || cloudDue())) {
        dirty = false;
        cloudAt = now();
        login.hidden = true;
        await attempt(stores.cloud,options);
      }
    } finally {
      busy = false;
      controls();
      if (queued) { queued = false; schedule(); }
    }
  }
  function reset(store, message) {
    store.last = null;
    status(message,false,store);
    paintChoices();
  }
  function activateCloud(value, initial=false) {
    clouded = value === true;
    cloudAt = -Infinity;
    login.hidden = true;
    controls();
    reset(stores.cloud, clouded ? '' : 'PC 사이 맞춤 꺼짐 · OneDrive에 올린 자료는 유지됩니다.');
    if (clouded && !initial) start({full:true,fresh:true});
  }
  function activate(value, initial=false) {
    enabled = value === true;
    clearTimeout(timer);
    clearInterval(interval);
    controls();
    reset(stores.local, enabled ? '' : '꺼짐 · 이 프로필과 개인 저장소의 기존 데이터는 유지됩니다.');
    if (!enabled) return;
    interval = setInterval(()=>{ if (!doc.hidden) start(); },60000);
    if (initial) schedule(1200);
    else start({full:true});
  }
  function onStorage(changes, area) {
    if (area !== 'local' || stopped) return;
    if (changes[ON] && enabled !== changes[ON].newValue) activate(changes[ON].newValue);
    if (changes[CLOUD_ON] && clouded !== changes[CLOUD_ON].newValue) activateCloud(changes[CLOUD_ON].newValue);
    const edited = changes.mailtrackBook || changes.gongmunDraft;
    if (edited && (changes[CHECKPOINT] || changes[CLOUD_CHECKPOINT])) {
      Promise.resolve(refresh()).catch(()=>status('동기화 완료 · 패널을 다시 열어 확인하세요.',true));
      // 한 저장소에서 받은 것을 다른 저장소에도 넘긴다.
      if (changes[CLOUD_CHECKPOINT]) schedule();
      else dirty = true;
    } else if (edited || changes.gongmunMail || changes.myName) { dirty = true; schedule(); }
  }
  const toggle = (box,key,current,apply) => async () => {
    const value = box.checked;
    try {
      await api.storage.local.set({[key]:value});
      if (current() !== value) apply(value);
    } catch { controls(); status('설정을 저장할 수 없습니다.',true); }
  };
  on.onchange = toggle(on,ON,()=>enabled,activate);
  cloudOn.onchange = toggle(cloudOn,CLOUD_ON,()=>clouded,activateCloud);
  button.onclick = ()=>start({full:true});
  restore.onclick = ()=>start({full:true,restore:true});
  login.onclick = ()=>api.tabs.create({url:'https://krclass-my.sharepoint.com/'});
  const saved = await api.storage.local.get([ON,CLOUD_ON]);
  activateCloud(saved[CLOUD_ON],true);
  activate(saved[ON],true);
  api.storage.onChanged?.addListener(onStorage);
  return {stop() {
    stopped = true;
    clearInterval(interval);
    clearTimeout(timer);
    api.storage.onChanged?.removeListener?.(onStorage);
  }};
}
