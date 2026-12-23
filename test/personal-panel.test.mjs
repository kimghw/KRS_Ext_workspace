import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import { wirePersonalSync } from '../src/personalpanel.js';
import { CLOUD_CHECKPOINT, DELETED_CARDS } from '../src/personalsync.js';

const empty = {rev:1,pulled:0,pushed:0,skipped:0,conflicts:[],missingCards:[],receivedCards:[]};
const firstCard = {key:'card:consult:first',title:'<a>첫 자문</a>',tag:'first-version'};
const secondCard = {key:'card:consult:second',title:'두 번째 보고서',tag:'second-version'};
const conflict = {key:'card:consult:third',title:'작업 중인 자문',here:'mine',there:'other'};

const settle = () => new Promise(resolve=>setImmediate(resolve));
async function consultPanel(t, runCloud, saved={}, opts={}) {
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html',import.meta.url),'utf8'),{pretendToBeVisual:true});
  const $ = id => window.document.getElementById(id);
  const cloud = [];
  let changed;
  const api = {storage:{local:{
    async get(keys) {
      return Object.fromEntries([keys].flat().filter(k=>k in saved).map(k=>[k,saved[k]]));
    },
    async set(patch) {
      const changes = Object.fromEntries(Object.entries(patch).map(([k,newValue])=>[k,{oldValue:saved[k],newValue}]));
      Object.assign(saved,patch);
      changed(changes,'local');
    },
  },onChanged:{addListener(fn){changed=fn;}}}};
  const ui = await wirePersonalSync({$,api,...opts,
    runCloud:async opts=>{ cloud.push(opts); return runCloud(opts); },
  });
  t.after(()=>{ ui.stop(); window.close(); });
  return {$,window,cloud,store:api.storage.local};
}

test('OneDrive 스위치 하나로 한 번만 시작하고 충돌을 선택한 뒤 끌 수 있다', async t=>{
  const saved = {};
  const {$,window,cloud} = await consultPanel(t, opts=>({
    ...empty,conflicts:opts.resolve ? [] : [{...conflict,title:'<a>제목</a>'}],
  }),saved);
  assert.equal($('personalCloudOn'),null);
  assert.equal($('personalCloudStatus'),null);
  assert.equal(cloud.length,0);
  $('personalOn').click();
  await settle();
  assert.deepEqual(saved,{personalOneDriveOn:true});
  assert.equal(cloud.length,1,'스위치 변경과 저장 알림이 겹쳐도 한 번만 맞춘다');
  assert.equal($('personalConflicts').querySelector('a'),null);
  assert.ok($('personalConflicts').textContent.includes('<a>제목</a>'));
  window.confirm = ()=>true;
  $('personalConflicts').querySelector('[data-store=cloud][data-choice=local]').click();
  await settle();
  assert.equal(cloud[1].resolve.choice,'local');
  assert.equal($('personalConflicts').textContent,'');
  $('personalOn').click();
  await settle();
  assert.deepEqual(saved,{personalOneDriveOn:false});
  assert.equal($('personalRun').disabled,true);
  assert.equal(cloud.length,2);
});

test('기존 두 설정을 모두 켰던 경우만 OneDrive를 이어 쓰고 명시적으로 끈 선택을 우선한다', async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const legacy = {personalSyncOn:true,personalCloudOn:true};
  const both = await consultPanel(t, ()=>empty,legacy);
  const off = [];
  for (const state of [{personalSyncOn:true},{personalCloudOn:true},{...legacy,personalOneDriveOn:false}]) {
    off.push(await consultPanel(t, ()=>empty,state));
  }
  t.mock.timers.tick(1200);
  await settle();
  assert.equal(both.$('personalOn').checked,true);
  assert.equal(both.cloud.length,1);
  for (const panel of off) {
    assert.equal(panel.$('personalOn').checked,false);
    assert.equal(panel.$('personalRun').disabled,true);
    assert.equal(panel.cloud.length,0);
  }
});

test('지금 동기화에서 고른 자문 한 건과 보존된 나머지 건을 구별한다', async t=>{
  const {$,cloud} = await consultPanel(t, opts=>{
    if (opts.restore) return empty;
    if (opts.restoreCard) return {...empty,pulled:1,receivedCards:[secondCard],skipped:2,missingCards:[firstCard]};
    return {...empty,skipped:3,missingCards:[firstCard,secondCard],conflicts:[conflict]};
  });
  const toggle = async ()=>{ $('personalOn').click(); await settle(); };
  const box = $('gmCardCloud'), missing = $('gmCardCloudMissing'), list = $('gmCardCloudList');
  assert.equal(box.closest('#gmConsultCards')?.id,'gmConsultCards');
  assert.equal(box.hidden,true);
  await toggle();
  assert.equal(box.hidden,false);
  assert.equal($('gmCardCloudRun').textContent.trim(),'지금 동기화');
  assert.equal(missing.open,false);
  assert.match($('gmCardCloudSummary').textContent,/자문 2건/);
  assert.equal(list.querySelector('a'),null);
  assert.ok(list.textContent.includes(firstCard.title));
  assert.match($('personalRestore').textContent,/3건/);
  assert.match($('gmCardCloudStatus').textContent,/설정.*Plus/);
  await $('gmCardCloudRun').onclick();
  assert.equal(cloud.at(-1).full,true);
  assert.match($('gmCardCloudStatus').textContent,/보냄 0건 · 받음 0건/);
  assert.equal(cloud.at(-1).restore,undefined);
  assert.equal(missing.open,true);
  const pick = list.querySelectorAll('li')[1].querySelector('button');
  assert.equal(pick.textContent,'이 자문 다시 받기');
  let switched = false;
  $('gmCardMore').onclick = ()=>{ switched = true; };
  const started = pick.onclick();
  assert.equal($('gmCardCloudRun').disabled,true);
  await started;
  assert.deepEqual(cloud.at(-1).restoreCard,{key:secondCard.key,tag:secondCard.tag});
  assert.equal(cloud.at(-1).restore,undefined);
  assert.equal(cloud.length,3);
  assert.equal(switched,false);
  assert.equal(list.querySelectorAll('li').length,1);
  assert.ok(list.textContent.includes(firstCard.title));
  assert.match($('gmCardCloudStatus').textContent,/자문 1건 받음.*진행중/);
  assert.equal($('gmCardCloudStatus').title,secondCard.title);
  assert.ok($('personalConflicts').textContent.includes(conflict.title));
  assert.match($('personalRestore').textContent,/2건/);
  await $('personalRestore').onclick();
  assert.equal(cloud.at(-1).restore,true);
  assert.equal(cloud.length,4);
  assert.equal(missing.hidden,true);
  assert.equal($('personalRestore').hidden,true);
  await toggle();
  assert.equal(box.hidden,true);
});

test('OneDrive에만 남은 카드는 삭제 확인을 받은 뒤에만 지정한 판을 지운다', async t=>{
  const {$,window,cloud} = await consultPanel(t, opts=>opts.deleteCard
    ? {...empty,cardCount:0,deletedCards:['consult:first']}
    : {...empty,cardCount:1,missingCards:[firstCard],skipped:1}, {personalOneDriveOn:true});
  await $('gmCardCloudRun').onclick();
  const remove = $('gmCardCloudList').querySelector('.gm-cloud-remove');
  window.confirm = text=>{ assert.ok(text.includes(firstCard.title)); return false; };
  await remove.onclick();
  assert.equal(cloud.length,1);
  window.confirm = ()=>true;
  await remove.onclick();
  assert.deepEqual(cloud[1].deleteCard,{key:firstCard.key,tag:firstCard.tag});
  assert.equal(cloud[1].restoreCard,undefined);
  assert.ok($('gmCardCloudMissing').hidden);
  assert.match($('gmCardCloudStatus').textContent,/OneDrive 자문 0건.*1건 삭제 반영/);
});

test('삭제한 자문만 복원·충돌 목록에서 빼고 워커가 먼저 처리해도 남은 수와 삭제 결과를 표시한다', async t=>{
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const results = [
    {...empty,cardCount:3,missingCards:[firstCard,secondCard],skipped:3,conflicts:[conflict]},
    {...empty,cardCount:1,missingCards:[secondCard],skipped:2},
  ];
  const {$,store,cloud} = await consultPanel(t, ()=>results.shift(), {personalOneDriveOn:true}, {now:()=>0});
  await $('gmCardCloudRun').onclick();
  const list = $('gmCardCloudList');
  const removed = ['consult:first','consult:third'];
  await store.set({[DELETED_CARDS]:removed,gongmunDraft:{}});
  assert.equal(list.querySelectorAll('li').length,1);
  assert.equal(list.querySelector('span').textContent,secondCard.title);
  assert.match($('personalRestore').textContent,/2건/,'다른 자문과 메일의 복원은 유지');
  assert.equal($('personalConflicts').textContent,'');
  await store.set({[CLOUD_CHECKPOINT]:{deletedCards:removed}});
  t.mock.timers.tick(2500);
  await settle();
  assert.equal(cloud.length,2,'직전 동기화 1분 이내여도 삭제를 확인한다');
  for (const id of ['personalStatus','gmCardCloudStatus']) {
    assert.match($(id).textContent,/OneDrive 자문 1건.*자문 2건 삭제 반영/);
    assert.doesNotMatch($(id).textContent,/변경 없음/);
  }
  $('personalOn').click();
  await settle();
  await store.set({[DELETED_CARDS]:[...removed,'consult:second']});
  t.mock.timers.tick(60000);
  await settle();
  assert.equal(cloud.length,2,'동기화를 끄면 자동 확인하지 않는다');
});

test('새 자문을 먼저 받는 동안 다른 PC에서 지운 카드도 한 번만 집계한다', async t=>{
  const results = [
    {...empty,newCardsFirst:true,cardCount:1,pulled:2,receivedCards:[secondCard],deletedCards:['consult:first']},
    {...empty,cardCount:1},
    {...empty,cardCount:1},
  ];
  const {$} = await consultPanel(t, ()=>results.shift(), {personalOneDriveOn:true});
  await $('gmCardCloudRun').onclick();
  assert.match($('gmCardCloudStatus').textContent,/OneDrive 자문 1건.*받음 2건.*자문 1건 삭제 반영.*자문 1건 받음/);
  await $('gmCardCloudRun').onclick();
  assert.match($('gmCardCloudStatus').textContent,/변경 없음/);
  assert.doesNotMatch($('gmCardCloudStatus').textContent,/삭제/);
});

test('선택한 자문을 받을 수 없을 때 재시도와 로그인 방법을 안내하고 임의로 다시 받지 않는다', async t=>{
  let failure;
  const {$,cloud} = await consultPanel(t, ()=>{
    if (failure) throw failure;
    return {...empty,skipped:1,missingCards:[firstCard]};
  }, {personalOneDriveOn:true});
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
});

test('지금 동기화 한 번으로 새 자문과 나머지를 이어서 받아 합산하고, 다음 확인 때는 변경 없음으로 표시한다', async t=>{
  const results = [
    {...empty,cardCount:4,pulled:1,receivedCards:[firstCard],newCardsFirst:true},
    {...empty,cardCount:4,pulled:1},
    {...empty,cardCount:4},
  ];
  const {$,cloud} = await consultPanel(t, ()=>results.shift(), {personalOneDriveOn:true});
  const run = ()=>$('gmCardCloudRun').onclick();
  const state = ()=>$('gmCardCloudStatus').textContent;
  await run();
  assert.equal(cloud.length,2);
  assert.match(state(),/OneDrive 자문 4건.*받음 2건.*자문 1건 받음/);
  assert.match($('personalStatus').textContent,/받음 2건/);
  assert.doesNotMatch(state(),/변경 없음/);
  await run();
  assert.equal(cloud.length,3);
  assert.match(state(),/OneDrive 자문 4건.*변경 없음/);
  assert.doesNotMatch(state(),/PC/);
});

test('공통 메일 템플릿을 저장하면 OneDrive에 올리고 내려받은 변경은 다시 올리지 않는다', async t=>{
  let time = 0, refreshed = 0;
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const {store,cloud} = await consultPanel(t, ()=>empty, {personalOneDriveOn:true}, {now:()=>time,refresh:()=>{refreshed++;}});
  const tick = async ms=>{time+=ms;t.mock.timers.tick(ms);await settle();};
  await tick(1200);
  assert.equal(cloud.length,1,'동기화를 켜 둔 패널은 수동 확인 없이 시작한다');
  await tick(60000);
  await store.set({gongmunMailTemplates:{consult:{subject:'새 틀',body:'새 본문'}}});
  await tick(2500);
  assert.equal(cloud.length,2,'메일 카드 변경 없이도 1분 간격 업로드 대상이다');
  await store.set({gongmunMailTemplates:{},personalCloudState:{rev:2}});
  await tick(2500);
  assert.equal(refreshed,1);
  for (let minute=1;minute<=5;minute++) {
    await tick(60000);
    assert.equal(cloud.length,minute===5 ? 3 : 2,'받은 템플릿을 다시 올리지 않고 5분마다 확인한다');
  }
});
