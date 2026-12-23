import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import { wirePersonalSync, openPersonalPort } from '../src/personalpanel.js';

test('꺼져 있으면 조용히 대기하고 직접 켠 프로필에서만 실행·해제·충돌 선택', async () => {
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html',import.meta.url),'utf8'));
  const $ = id => window.document.getElementById(id);
  const local={}, calls=[];
  const api = {storage:{local:{get:async()=>local,set:async patch=>Object.assign(local,patch)},onChanged:{addListener(){}}}};
  const ui = await wirePersonalSync({$,api, run:async opts=>{
    calls.push(opts);
    return {rev:1,pulled:1,pushed:0,skipped:0,conflicts:opts.resolve ? [] : [{key:'mail:A',title:'<a>제목</a>',here:'1',there:'2'}]};
  }});
  try {
    assert.equal(calls.length,0);
    $('personalOn').click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(local.personalSyncOn,true);
    assert.equal(calls.length,1);
    assert.equal($('personalConflicts').querySelector('a'),null);
    assert.ok($('personalConflicts').textContent.includes('<a>제목</a>'));
    window.confirm = ()=>true;
    $('personalConflicts').querySelector('[data-choice=remote]').click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(calls[1].resolve.choice,'remote');
    assert.equal($('personalConflicts').textContent,'');
    $('personalOn').click();
    await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(local.personalSyncOn,false);
    assert.equal($('personalRun').disabled,true);
  } finally { ui.stop(); window.close(); }
});

const empty = {rev:1,pulled:0,pushed:0,skipped:0,conflicts:[],missingCards:[],receivedCards:[]};
const firstCard = {key:'card:consult:first',title:'<a>첫 자문</a>',tag:'first-version'};
const secondCard = {key:'card:consult:second',title:'두 번째 보고서',tag:'second-version'};
const conflict = {key:'card:consult:third',title:'작업 중인 자문',here:'mine',there:'other'};

async function consultPanel(t, runCloud, saved={}) {
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html',import.meta.url),'utf8'));
  const $ = id => window.document.getElementById(id);
  const local = [], cloud = [];
  const api = {storage:{local:{get:async()=>saved,set:async patch=>Object.assign(saved,patch)}}};
  const ui = await wirePersonalSync({$,api,
    run:async opts=>{ local.push(opts); return empty; },
    runCloud:async opts=>{ cloud.push(opts); return runCloud(opts); },
  });
  t.after(()=>{ ui.stop(); window.close(); });
  return {$,local,cloud};
}

test('다른 PC 확인은 두 설정을 켰을 때만 보이며, 고른 자문 한 건과 보존된 나머지 건을 구별한다', async t=>{
  const {$,local,cloud} = await consultPanel(t, opts=>{
    if (opts.restore) return empty;
    if (opts.restoreCard) return {...empty,pulled:1,receivedCards:[secondCard],skipped:2,missingCards:[firstCard]};
    return {...empty,skipped:3,missingCards:[firstCard,secondCard],conflicts:[conflict]};
  });
  const toggle = async id=>{ $(id).click(); await new Promise(resolve=>setImmediate(resolve)); };
  const box = $('gmCardCloud'), missing = $('gmCardCloudMissing'), list = $('gmCardCloudList');
  assert.equal(box.closest('#gmConsultCards')?.id,'gmConsultCards');
  assert.equal(box.hidden,true);
  await toggle('personalOn');
  assert.equal(box.hidden,true);
  await toggle('personalCloudOn');
  assert.equal(box.hidden,false);
  assert.equal(missing.open,false);
  assert.match($('gmCardCloudSummary').textContent,/자문 2건/);
  assert.equal(list.querySelector('a'),null);
  assert.ok(list.textContent.includes(firstCard.title));
  assert.match($('personalRestore').textContent,/3건/);
  assert.match($('gmCardCloudStatus').textContent,/설정.*Plus/);
  const localCount = local.length;
  await $('gmCardCloudRun').onclick();
  assert.equal(cloud.at(-1).full,true);
  assert.match($('gmCardCloudStatus').textContent,/보냄 0건 · 받음 0건/);
  assert.equal(cloud.at(-1).restore,undefined);
  assert.equal(missing.open,true);
  const pick = list.querySelectorAll('button')[1];
  assert.equal(pick.textContent,'이 자문 다시 받기');
  let switched = false;
  $('gmCardMore').onclick = ()=>{ switched = true; };
  const started = pick.onclick();
  assert.equal($('gmCardCloudRun').disabled,true);
  await started;
  assert.deepEqual(cloud.at(-1).restoreCard,{key:secondCard.key,tag:secondCard.tag});
  assert.equal(cloud.at(-1).restore,undefined);
  assert.equal(local.length,localCount);
  assert.equal(switched,false);
  assert.equal(list.querySelectorAll('button').length,1);
  assert.ok(list.textContent.includes(firstCard.title));
  assert.match($('gmCardCloudStatus').textContent,/자문 1건 받음.*진행중/);
  assert.equal($('gmCardCloudStatus').title,secondCard.title);
  assert.ok($('personalConflicts').textContent.includes(conflict.title));
  assert.match($('personalRestore').textContent,/2건/);
  await $('personalRestore').onclick();
  assert.equal(cloud.at(-1).restore,true);
  assert.equal(local.at(-1).restore,true);
  assert.equal(missing.hidden,true);
  assert.equal($('personalRestore').hidden,true);
  await toggle('personalOn');
  assert.equal(box.hidden,true);
});

test('선택한 자문을 받을 수 없을 때 재시도와 로그인 방법을 안내하고 임의로 다시 받지 않는다', async t=>{
  let failure;
  const {$,local,cloud} = await consultPanel(t, ()=>{
    if (failure) throw failure;
    return {...empty,skipped:1,missingCards:[firstCard]};
  }, {personalSyncOn:true,personalCloudOn:true});
  const state = $('gmCardCloudStatus');
  await $('gmCardCloudRun').onclick();
  assert.doesNotMatch(state.textContent,/변경 없음/);
  failure = Object.assign(new Error('작업 중'),{code:'BUSY'});
  await $('gmCardCloudList').querySelector('button').onclick();
  assert.match(state.textContent,/다시 선택/);
  assert.equal($('gmCardCloudRun').disabled,false);
  failure = {kind:'auth',message:'로그인하세요'};
  await $('gmCardCloudRun').onclick();
  assert.match(state.textContent,/Plus.*로그인/);
  assert.equal($('personalCloudOpen').hidden,false);
  assert.equal(cloud.filter(c=>c.restoreCard).length,1);
  assert.equal(local.length,0);
});

test('새 자문을 먼저 받은 결과는 다음 확인까지 합산하고, 더 받을 것이 없으면 원본 PC의 확인 방법을 안내한다', async t=>{
  const results = [
    {...empty,cardCount:4,pulled:1,receivedCards:[firstCard],newCardsFirst:true},
    {...empty,cardCount:4,pulled:1},
    {...empty,cardCount:4},
  ];
  const {$} = await consultPanel(t, ()=>results.shift(), {personalSyncOn:true,personalCloudOn:true});
  const run = ()=>$('gmCardCloudRun').onclick();
  const state = ()=>$('gmCardCloudStatus').textContent;
  await run();
  assert.match(state(),/OneDrive 자문 4건.*자문 1건 받음.*이어서/);
  await run();
  assert.match(state(),/받음 2건.*자문 1건 받음/);
  assert.doesNotMatch(state(),/새 자문이 없습니다/);
  await run();
  assert.match(state(),/OneDrive 자문 4건.*작성한 PC.*지금 개인 동기화/);
});

test('한 번 연 포트로 조각을 이어 보내고 브리지 연결이 끊기면 대기를 해제한다',async()=>{
  let message, end, sent;
  const runtime={connectNative:()=>({onMessage:{addListener(fn){message=fn}},onDisconnect:{addListener(fn){end=fn}},
    postMessage(data){sent=data},disconnect(){}})};
  const pipe=openPersonalPort(runtime);
  const first=pipe.send({op:'head'});
  assert.equal(sent.task,'personalSync');
  message({ok:true,rev:1});
  assert.equal((await first).rev,1);
  const second=pipe.send({op:'get',hash:'dummy'});
  end();
  await assert.rejects(second,/브리지/);
});

test('공통 메일 템플릿만 저장해도 자동으로 두 저장소를 맞추고 받은 변경을 다음 저장소에 넘긴다', async t=>{
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html',import.meta.url),'utf8'),{pretendToBeVisual:true});
  const $ = id => window.document.getElementById(id);
  let changed, time = 0, refreshed = 0;
  const calls = [];
  const api = {storage:{local:{get:async()=>({personalSyncOn:true,personalCloudOn:true})},
    onChanged:{addListener(fn){changed=fn;},removeListener(){}}}};
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const ui = await wirePersonalSync({$,api,now:()=>time,refresh:()=>{refreshed++;},
    run:async()=>{calls.push('local');return empty;},runCloud:async()=>{calls.push('cloud');return empty;}});
  t.after(()=>{ui.stop();window.close();});
  const tick = async ms=>{time+=ms;t.mock.timers.tick(ms);await new Promise(resolve=>setImmediate(resolve));};
  await tick(1200);
  assert.deepEqual(calls,['local','cloud'],'동기화를 켜 둔 패널은 수동 확인 없이 시작한다');
  calls.length=0;
  time+=60000;
  changed({gongmunMailTemplates:{newValue:{consult:{subject:'새 틀',body:'새 본문'}}}},'local');
  await tick(2500);
  assert.deepEqual(calls,['local','cloud'],'메일 카드 변경 없이도 1분 간격 업로드 대상이다');
  calls.length=0;
  changed({gongmunMailTemplates:{newValue:{}},personalCloudState:{newValue:{rev:2}}},'local');
  await tick(2500);
  assert.equal(refreshed,1);
  assert.deepEqual(calls,['local'],'OneDrive에서 받은 템플릿 복원도 로컬 저장소에 넘긴다');
  calls.length=0;
  changed({gongmunMailTemplates:{newValue:{}},personalSyncState:{newValue:{rev:3}}},'local');
  await tick(60000);
  assert.equal(refreshed,2);
  assert.deepEqual(calls,['local','cloud'],'로컬 저장소에서 받은 템플릿도 OneDrive에 넘긴다');
  calls.length=0;
  for (let minute=1;minute<=5;minute++) {
    await tick(60000);
    assert.equal(calls.filter(store=>store==='cloud').length,minute===5 ? 1 : 0,
      '로컬 편집이나 수동 확인 없이도 다른 PC의 변경을 5분마다 확인한다');
  }
});
