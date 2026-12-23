import { createPersonalFiles, withoutMailFiles } from './personalfiles.js';
import { mergeMail } from './personalmerge.js';
import { createCloudStore } from './personalcloud.js';
import { CHECKPOINT, CLOUD_CHECKPOINT, DELETED_CARDS, SYNC_FLAGS, SYNC_ON, oneDriveEnabled, syncPersonal } from './personalsync.js';

// 패널에서 작업을 저장하면 1분 안에 확인하고, 변경이 없어도 5분마다 새 내역을 받는다.
const CLOUD_GAP = 60000, CLOUD_EVERY = 300000;
function addedDeletions(next,previous) {
  const known = new Set(Array.isArray(previous) ? previous : []);
  return Array.isArray(next) ? next.filter(id=>!known.has(id)) : [];
}
// 워커에서 삭제를 먼저 반영했을 때도 예전 복원·충돌 단추가 남지 않게 한다.
function withoutDeleted(result,ids) {
  if (!ids.length) return result;
  const removed = new Set(ids.map(id=>'card:'+id));
  const keep = item=>!removed.has(item.key);
  const missingCards = (result.missingCards || []).filter(keep);
  const dropped = (result.missingCards?.length || 0)-missingCards.length;
  return {...result,missingCards,skipped:Math.max(0,result.skipped-dropped),conflicts:result.conflicts.filter(keep)};
}
let cloud;
async function runCloudStore({api,...opts}) {
  cloud ||= createCloudStore({api});
  try {
    return await syncPersonal({...opts, storage:api.storage.local, files:withoutMailFiles(createPersonalFiles()),
      send:cloud.send, stateKey:CLOUD_CHECKPOINT, merge:mergeMail});
  } finally { await cloud.close(); }
}

export async function wirePersonalSync({$, api = chrome, ready = ()=>true, refresh = ()=>{}, runCloud = runCloudStore, now = Date.now}) {
  const on = $('personalOn'), button = $('personalRun'), restore = $('personalRestore'), choices = $('personalConflicts');
  const state = $('personalStatus'), login = $('personalCloudOpen');
  const cardCloud = $('gmCardCloud'), cardRun = $('gmCardCloudRun'), cardState = $('gmCardCloudStatus');
  const missing = $('gmCardCloudMissing'), cardList = $('gmCardCloudList');
  const doc = on.ownerDocument;
  let enabled = false, busy = false, stopped = false, timer, interval, generation = 0;
  let dirty = false, cloudAt = -Infinity, last = null, pending = null;
  const confirmed = new Set();
  const status = (message, error=false) => {
    state.textContent = message;
    state.classList.toggle('error',error);
  };
  const cardStatus = (message, error=false, tip='') => {
    cardState.textContent = message;
    cardState.classList.toggle('error',error);
    cardState.title = tip;
  };
  function controls() {
    on.checked = enabled;
    on.disabled = busy;
    button.disabled = !enabled || busy;
    restore.disabled = busy;
    for (const btn of choices.querySelectorAll('button')) btn.disabled = busy;
    cardCloud.hidden = !enabled || doc.body.classList.contains('compare-tab');
    cardRun.disabled = cardCloud.hidden || busy;
    for (const btn of cardList.querySelectorAll('button')) btn.disabled = cardRun.disabled;
  }
  // OneDrive에만 있는 카드도 다시 내려받지 않고 지울 수 있다. 선택한 판이 바뀌면 다시 확인한다.
  function showMissing(cards) {
    missing.hidden = !cards.length;
    if (missing.hidden) missing.open = false;
    $('gmCardCloudSummary').textContent = 'OneDrive에 보관된 자문 '+cards.length+'건';
    cardList.replaceChildren();
    for (const {key,title,tag} of cards) {
      const row = doc.createElement('li'), name = doc.createElement('span'), btn = doc.createElement('button');
      name.textContent = title || '제목 없는 자문';
      btn.type = 'button';
      btn.className = 'ghost small';
      btn.textContent = '이 자문 다시 받기';
      btn.setAttribute('aria-label', '이 자문 다시 받기 · '+name.textContent);
      btn.disabled = busy;
      btn.onclick = () => start({restoreCard:{key,tag}});
      const remove = doc.createElement('button');
      remove.type = 'button';
      remove.className = 'ghost small gm-cloud-remove';
      remove.textContent = '삭제';
      remove.setAttribute('aria-label', 'OneDrive에서 삭제 · '+name.textContent);
      remove.disabled = busy;
      remove.onclick = () => {
        if (!doc.defaultView.confirm('「'+name.textContent+'」의 초안, 첨부 파일과 메일 작성 기록을 OneDrive에서 삭제할까요? 다른 PC에서도 동기화하면 삭제되며 다시 받을 수 없습니다.')) return;
        return start({deleteCard:{key,tag}});
      };
      row.append(name,btn,remove);
      cardList.append(row);
    }
  }
  function showResult(options) {
    const {missingCards=[],receivedCards=[],conflicts,cardCount,pushed,pulled,skipped,deletedCards=[]} = last;
    showMissing(missingCards);
    const clock = new Date().toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'});
    const count = cardCount == null ? 'OneDrive' : 'OneDrive 자문 '+cardCount+'건';
    const counts = options.deleteCard ? '' : pushed || pulled || skipped || conflicts.length
      ? '보냄 '+pushed+'건 · 받음 '+pulled+'건' : deletedCards.length ? '' : '변경 없음';
    const info = [count,clock,counts], cards = [count];
    if (options.full || pushed || pulled) cards.push(counts);
    else cards.push(clock+' 확인');
    if (deletedCards.length) {
      const notice = '자문 '+deletedCards.length+'건 삭제 반영';
      info.push(notice);
      cards.push(notice);
    }
    if (receivedCards.length) cards.push('자문 '+receivedCards.length+'건 받음 · 진행중에서 확인');
    if (skipped) info.push('보관 중 '+skipped+'건');
    if (conflicts.length) {
      info.push('여러 곳에서 수정한 '+conflicts.length+'건 선택 필요');
      cards.push('수정본을 설정 › Plus에서 선택하세요.');
    }
    status(info.filter(Boolean).join(' · '),!!conflicts.length);
    cardStatus(cards.filter(Boolean).join(' · '),!!conflicts.length,receivedCards.map(c=>c.title).join('\n'));
    paintChoices();
  }
  function paintChoices() {
    const skipped = last?.skipped || 0;
    restore.hidden = !skipped;
    restore.textContent = '빠진 '+skipped+'건 다시 받기';
    choices.replaceChildren();
    for (const conflict of last?.conflicts || []) {
      const row = doc.createElement('div'), actions = doc.createElement('div');
      row.textContent = conflict.title || '제목 없음';
      actions.className = 'set-actions';
      for (const [choice,label] of [['local','내 수정본 사용'],['remote','OneDrive 사본 사용']]) {
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.textContent = label;
        btn.className = 'ghost small';
        btn.dataset.choice = choice;
        btn.dataset.store = 'cloud';
        btn.onclick = () => {
          const target = choice === 'local' ? 'OneDrive 사본' : '내 수정본';
          if (doc.defaultView.confirm(target+'과 관련 파일을 선택한 내용으로 교체할까요?')) {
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
    if (!enabled || stopped || busy) return;
    const single = options.deleteCard || options.restoreCard;
    const automatic = !Object.keys(options).length;
    if (automatic && now()-cloudAt < (dirty ? CLOUD_GAP : CLOUD_EVERY)) return;
    if (automatic && pending?.full) options = {full:true};
    clearTimeout(timer);
    const ticket = generation;
    const active = () => enabled && !stopped && generation === ticket;
    if (!single) {
      dirty = false;
      cloudAt = now();
    }
    busy = true;
    controls();
    login.hidden = true;
    status('OneDrive와 동기화 중…');
    cardStatus(options.deleteCard ? 'OneDrive에서 자문을 삭제하고 있습니다…' : options.restoreCard ? '자문을 다시 받고 있습니다…' : 'OneDrive와 동기화 중…');
    let bytes = 0;
    const progress = n=>{
      const mb = Math.floor(bytes / 1048576);
      bytes += n;
      if (active() && bytes >= (mb+1)*1048576) status('OneDrive 동기화 중 · '+Math.floor(bytes/1048576)+' MB 처리');
    };
    try {
      // 새 카드와 파일부터 화면에 반영하고 같은 요청 안에서 나머지 자료를 마저 맞춘다.
      const task = async () => {
        const run = preferNewCards => runCloud({api,...options,preferNewCards,ready:()=>active() && ready(),progress});
        let result = await run(!pending);
        if (!active()) return;
        if (result.newCardsFirst) {
          pending = {full:!!options.full,received:result.receivedCards,pushed:result.pushed,pulled:result.pulled};
          for (const id of result.deletedCards || []) confirmed.add(id);
          cardStatus('새 자문 '+pending.received.length+'건 받음 · 나머지 내역 동기화 중…');
          result = await run(false);
        }
        if (!active()) return;
        if (pending && !single) {
          result = {...result,pushed:result.pushed+pending.pushed,pulled:result.pulled+pending.pulled,
            receivedCards:[...pending.received,...(result.receivedCards || [])]};
          pending = null;
        }
        // 한 건 처리 시 검사하지 않은 다른 항목의 선택은 유지한다.
        last = single && last
          ? {...result,conflicts:[...last.conflicts.filter(c=>c.key !== single.key),...result.conflicts]}
          : result;
        for (const id of result.deletedCards || []) confirmed.add(id);
        if (confirmed.size) {
          const deletedCards = [...confirmed];
          last = withoutDeleted({...last,deletedCards},deletedCards);
          confirmed.clear();
        }
        showResult(options);
      };
      const locks = globalThis.navigator?.locks;
      await (locks ? locks.request(CHECKPOINT,task) : task());
    } catch (e) {
      if (!active()) return;
      if (e.code === 'STALE' || e.code === 'BUSY') {
        const message = options.deleteCard ? '삭제를 확인하지 못했습니다. 동기화 후 목록을 다시 확인하세요.' : options.restoreCard
          ? '자문을 받지 못했습니다. 동기화 후 다시 선택하세요.'
          : '편집 또는 다른 작업이 끝나면 자동으로 다시 동기화합니다.';
        status(message);
        cardStatus(message,!!single);
        cloudAt = -Infinity;
        schedule(5000);
      } else {
        login.hidden = e.kind !== 'auth';
        const kept = pending ? '새 자문 '+pending.received.length+'건 받음 · ' : '';
        status(kept+'OneDrive 동기화 중단 · '+e.message,true);
        cardStatus(kept+(login.hidden ? 'OneDrive 동기화 실패 · 설정 › Plus에서 확인하세요.' : '설정 › Plus에서 OneDrive에 로그인하세요.'),true,e.message);
        pending = null;
      }
    } finally {
      busy = false;
      controls();
      if (enabled && !active()) schedule();
    }
  }
  function activate(value,initial=false) {
    if (!initial && value === enabled) return;
    generation++;
    enabled = value;
    clearTimeout(timer);
    clearInterval(interval);
    cloudAt = -Infinity;
    last = pending = null;
    confirmed.clear();
    login.hidden = true;
    showMissing([]);
    paintChoices();
    controls();
    cardStatus('OneDrive 확인 대기 중');
    status(enabled ? 'OneDrive 확인 대기 중' : '동기화 꺼짐 · 기존 자료는 유지됩니다.');
    if (!enabled) return;
    interval = setInterval(()=>{ if (!doc.hidden) start(); },60000);
    if (initial) schedule(1200);
    else start({full:true,fresh:true});
  }
  const saved = {...await api.storage.local.get(SYNC_FLAGS)};
  function onStorage(changes, area) {
    if (area !== 'local' || stopped) return;
    for (const key of SYNC_FLAGS) if (changes[key]) {
      if (changes[key].newValue === undefined) delete saved[key];
      else saved[key] = changes[key].newValue;
    }
    activate(oneDriveEnabled(saved));
    if (!enabled) return;
    const edited = changes.mailtrackBook || changes.gongmunDraft || changes.gongmunMail || changes.gongmunMailTemplates;
    const checkpoint = changes[CLOUD_CHECKPOINT], removed = changes[DELETED_CARDS];
    const deleted = checkpoint ? addedDeletions(checkpoint.newValue?.deletedCards,checkpoint.oldValue?.deletedCards)
      : removed ? addedDeletions(removed.newValue,removed.oldValue) : [];
    if (deleted.length) {
      if (last) {
        last = withoutDeleted(last,deleted);
        showMissing(last.missingCards);
        paintChoices();
        controls();
      }
      if (checkpoint) for (const id of deleted) confirmed.add(id);
      if (!checkpoint || !busy) {
        // 워커가 먼저 지워도 패널에서 남은 수와 다른 PC의 삭제를 바로 확인한다.
        cardStatus('자문 '+deleted.length+'건 삭제 '+(checkpoint ? '반영' : '동기화 대기 중'));
        cloudAt = -Infinity;
        schedule();
      }
    }
    if (changes[CLOUD_CHECKPOINT]) {
      if (edited) Promise.resolve(refresh()).catch(()=>status('동기화 완료 · 패널을 다시 열어 확인하세요.',true));
      else if (!busy && !deleted.length) {
        const {oldValue,newValue} = changes[CLOUD_CHECKPOINT];
        const added = Object.keys(newValue?.base || {}).filter(k=>k.startsWith('card:') && !oldValue?.base?.[k]);
        if (added.length) cardStatus('새 자문 '+added.length+'건을 OneDrive에 저장했습니다.');
      }
    } else if (edited || changes.myName) { dirty = true; schedule(); }
  }
  on.onchange = async () => {
    const value = on.checked;
    try {
      await api.storage.local.set({[SYNC_ON]:value});
      saved[SYNC_ON] = value;
      activate(value);
    } catch { controls(); status('설정을 저장할 수 없습니다.',true); }
  };
  button.onclick = ()=>start({full:true});
  restore.onclick = ()=>start({full:true,restore:true});
  cardRun.onclick = async () => {
    await start({full:true});
    if (!missing.hidden) missing.open = true;
  };
  login.onclick = ()=>api.tabs.create({url:'https://krclass-my.sharepoint.com/'});
  activate(oneDriveEnabled(saved),true);
  api.storage.onChanged?.addListener(onStorage);
  return {stop() {
    stopped = true;
    clearInterval(interval);
    clearTimeout(timer);
    api.storage.onChanged?.removeListener?.(onStorage);
  }};
}
