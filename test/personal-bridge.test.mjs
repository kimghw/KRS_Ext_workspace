import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { syncPersonal } from '../src/personalsync.js';
import { frame } from '../native/entry.mjs';
import { createPersonalFiles } from '../src/personalfiles.js';
import { IDBFactory } from 'fake-indexeddb';

// 두 브라우저가 서로 다른 프로세스를 띄워도 최신 사본을 읽는지 실제 네이티브 프레임으로 검사한다.
async function transfer(dir, state, files) {
  const proc = spawn(process.execPath,[fileURLToPath(new URL('../native/entry.mjs',import.meta.url))],{
    env:{...process.env, LOCALAPPDATA:dir}, windowsHide:true, stdio:['pipe','pipe','ignore'],
  });
  const exited = once(proc,'exit');
  const stream = proc.stdout[Symbol.asyncIterator]();
  async function send(msg) {
    proc.stdin.write(frame({task:'personalSync', ...msg}));
    let buffer=Buffer.alloc(0);
    while(buffer.length < 4 || buffer.length < buffer.readUInt32LE(0)+4){
      const part=await stream.next();
      if(part.done) throw Error('네이티브 연결 중단');
      buffer=Buffer.concat([buffer,part.value]);
      assert.ok(buffer.length<1024*1024);
    }
    const r=JSON.parse(buffer.subarray(4).toString());
    assert.equal(r.ok,true,r.error);
    return r;
  }
  try{
    return await syncPersonal({files,send,full:true,storage:{
      get:async()=>structuredClone(state),
      set:async patch=>Object.assign(state,structuredClone(patch)),
    }});
  } finally{
    proc.stdin.end();
    await exited;
  }
}

test('실제 브리지 두 프로세스와 임시 SQLite에서 분할 첨부·한글 본문·역방향 변경을 확인한다',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'krs-sync-'));
  try {
    const a=createPersonalFiles({idb:new IDBFactory()}), b=createPersonalFiles({idb:new IDBFactory()});
    const first={myName:'테스트',mailtrackBook:{v:2,items:[{id:'test',subject:'테스트'}]}};
    const next={myName:'테스트'};
    const bytes=new Uint8Array(randomBytes(1100000));
    const content='한글한글📩'.repeat(130000);
    await a.replace('mail','test',{bodies:[{itemId:'test',messageId:'test',content}],
      files:[{itemId:'test',messageId:'test',attachmentId:'file',bytes}]});
    assert.equal((await transfer(dir,first,a)).pushed,1);
    assert.equal((await transfer(dir,next,b)).pulled,1);
    const bundle=await b.read('mail','test');
    assert.equal(bundle.bodies[0].content,content);
    assert.deepEqual(bundle.files[0].bytes,bytes);
    next.mailtrackBook.items[0].note='받는 쪽 변경';
    assert.equal((await transfer(dir,next,b)).pushed,1);
    assert.equal((await transfer(dir,first,a)).pulled,1);
    assert.equal(first.mailtrackBook.items[0].note,'받는 쪽 변경');
  } finally {
    await rm(dir,{recursive:true,force:true});
  }
});
