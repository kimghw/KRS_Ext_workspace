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
