import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { createPersonalFiles } from '../src/personalfiles.js';
import { syncPersonal } from '../src/personalsync.js';
import { normalizeBook } from '../mailtrack/model.js';
import { projectSources } from '../src/consultshare.js';
import { newCard, restoreCardRounds, savedConsults } from '../gmconsultcards.js';

function host() {
  let rev = 0, root = null;
  const chunks = new Map();
  return async m => {
    if (m.op === 'head') return { rev, root };
    if (m.op === 'put') {
      const bytes = Buffer.from(m.data, 'base64');
      assert.ok(bytes.length <= 524288);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), m.hash);
      chunks.set(m.hash, m.data);
    } else if (m.op === 'get') {
      assert.ok(chunks.has(m.hash));
      return { data: chunks.get(m.hash) };
    } else {
      assert.equal(m.op, 'commit');
      if (m.rev !== rev) throw Object.assign(new Error('stale'), { code: 'STALE' });
      assert.ok(m.hashes.includes(m.root) && m.hashes.every(x => chunks.has(x)));
      for (const k of chunks.keys()) if (!m.hashes.includes(k)) chunks.delete(k);
      root = m.root;
      return { rev: ++rev, root };
    }
  };
}

const item = id => ({ id, subject: '메일 ' + id, replies: [{id: 'reply'}], downloads: [{id: 98, at: 1}] });
const card = { card: { id:'consult', no:1 }, draft:{ subject:'자문' }, hasFiles:true };
function profile(send, ids = []) {
  const state = { myName: '사용자', mailtrackBook: { v:2, items:ids.map(item), settings:{ autoRefreshMin:7 } },
    gongmunDraft: { buy:{ draft:{ subject:'구매' } } } };
  const files = createPersonalFiles({idb:new IDBFactory()});
  const storage = { get: async () => structuredClone(state), set: async patch => Object.assign(state, structuredClone(patch)) };
  const run = options => syncPersonal({ files, storage, send, full:true, ...options });
  return { state, files, run, storage };
}

test('개인 프로필 사이 자문·보낸 내역·메일·회신·실제 파일 왕복. 로컬 설정과 다운로드 ID는 독립', async () => {
  const send = host(), a = profile(send, ['one']), b = profile(send);
  assert.equal((await b.run()).rev, 0);
  a.state.gongmunDraft.consult = card;
  a.state.gongmunMail = {consult:{subject:'위원에게'},buy:{secret:true}};
  a.state.mailtrackBook.settings = {autoRefreshMin:60, userEmail:'test@example.org'};
  const file = {kind:'consult',files:[{ dataUrl:'data:;base64,'+'x'.repeat(1200000) }]};
  const bytes = new Uint8Array(655000).fill(42);
  await a.files.replace('card','consult',file);
  await a.files.replace('mail','one',{bodies:[{itemId:'one',messageId:'reply',content:'회신'}],
    files:[{itemId:'one', messageId:'reply', attachmentId:'f', bytes}]});
  await a.run();
  assert.equal((await b.run()).pulled, 2);
  assert.equal(b.state.gongmunDraft.consult.draft.subject,'자문');
  assert.equal(b.state.gongmunDraft.buy.draft.subject,'구매');
  assert.deepEqual(b.state.gongmunMail,{consult:{subject:'위원에게'}});
  assert.equal(b.state.mailtrackBook.items[0].downloads,undefined);
  assert.deepEqual(b.state.mailtrackBook.settings,{autoRefreshMin:7});
  assert.equal((await b.files.read('card','consult')).files[0].dataUrl,file.files[0].dataUrl);
  const mail = await b.files.read('mail','one');
  assert.deepEqual(mail.files[0].bytes,bytes);
  assert.equal(mail.bodies[0].content,'회신');
  b.state.mailtrackBook.items[0].note='수정';
  await b.run();
  await a.run();
  assert.equal(a.state.mailtrackBook.items[0].note,'수정');
  assert.equal(a.state.mailtrackBook.items[0].downloads[0].id,98);
  assert.equal((await a.run()).pushed,0);
  assert.equal((await b.run()).pulled,0);
  assert.deepEqual(projectSources(b.state).works,[]);
  assert.deepEqual(projectSources(b.state).items,[]);
  assert.equal(projectSources(a.state).works.length,1);
  assert.equal(projectSources(a.state).items.length,1);
});

test('같은 자문에 두 프로필이 각각 위원을 추가해도 양쪽에서 같은 카드에 같은 차수를 붙인다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunDraft.consult = { ...card, hasFiles: false };
  await a.run();
  await b.run();
  for (const p of [a, b]) {
    const draft = p.state.gongmunDraft;
    const extra = newCard([draft.consult], draft.consult.card);
    draft.consultOthers = [{ card: extra, draft: { subject: '자문' } }];
  }
  await a.run();
  await b.run();
  await a.run();
  const rounds = p => {
    const works = savedConsults(p.state.gongmunDraft);
    restoreCardRounds(works);
    return new Map(works.filter(w => w.card.rootId === 'consult').map(w => [w.card.id, w.card.round]));
  };
  assert.deepEqual([...rounds(a).values()].sort(), [2, 3]);
  assert.deepEqual(rounds(a), rounds(b));
});

test('빈 목록은 다른 프로필을 지우지 않고 이곳에서 지운 건은 명시적으로 다시 받는다',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send,['two']);
  await a.run(); await b.run(); await a.run();
  a.state.mailtrackBook.items=[];
  assert.equal((await a.run()).skipped,2);
  assert.equal((await b.run()).pulled,0);
  assert.equal(b.state.mailtrackBook.items.length,2);
  assert.equal((await a.run({restore:true})).pulled,2);
});

test('같은 메일을 다르게 고치면 양쪽을 보존하고 선택한 버전만 적용',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  await a.run(); await b.run();
  a.state.mailtrackBook.items[0].note='A';
  b.state.mailtrackBook.items[0].note='B';
  await a.run();
  const [c]=(await b.run()).conflicts;
  assert.equal(c.key,'mail:one');
  assert.equal(b.state.mailtrackBook.items[0].note,'B');
  a.state.mailtrackBook.items[0].note='A2'; await a.run();
  const next=await b.run({resolve:{...c,choice:'local'}});
  assert.equal(next.conflicts.length,1);
  await b.run({resolve:{...next.conflicts[0],choice:'remote'}});
  assert.equal(b.state.mailtrackBook.items[0].note,'A2');
});

test('다른 사용자·메일 계정 차단, 손상된 조각·파일 읽기 실패는 덮어쓰지 않는다',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  a.state.mailtrackBook.me='a@example.org';
  await a.run();
  b.state.myName='다른 사람';
  await assert.rejects(b.run(),/사용자/);
  b.state.myName='사용자'; b.state.mailtrackBook.me='b@example.org';
  await assert.rejects(b.run(),/계정/);
  delete b.state.mailtrackBook.me;
  await assert.rejects(b.run({send:m=>m.op==='get'?{data:'QUJD'}:send(m)}),/손상/);
  assert.equal(b.state.mailtrackBook.items.length,0);
  await assert.rejects(a.run({files:{read(){throw Error('IDB')}}}),/IDB/);
});

test('저장 실패 시 IDB 복구, 동기화 도중 새 편집이 있으면 반영 중단',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  await a.files.replace('mail','one',{bodies:[{itemId:'one',messageId:'one',content:'원문'}],files:[]});
  await a.run();
  await assert.rejects(b.run({storage:{...b.storage, set:async()=>{throw Error('QUOTA')}}}),/QUOTA/);
  assert.deepEqual(await b.files.read('mail','one'),{files:[],bodies:[]});
  let n=0;
  await assert.rejects(b.run({storage:{...b.storage,get:async()=>{if(++n===2)b.state.mailtrackBook.items.push(item('new'));return b.storage.get();}}}),/변경/);
  assert.deepEqual(b.state.mailtrackBook.items.map(i=>i.id),['new']);
});

test('메일 목록은 남고 본문·첨부만 사라진 프로필은 온전한 파일을 다시 받는다',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  await a.files.replace('mail','one',{bodies:[{itemId:'one',messageId:'one',content:'원문'}],files:[]});
  await a.run(); await b.run();
  await b.files.replace('mail','one',{bodies:[],files:[]});
  assert.equal((await b.run()).pulled,1);
  await a.run();
  for (const p of [a,b]) assert.equal((await p.files.read('mail','one')).bodies[0].content,'원문');
});

test('프로필을 바꿔도 같은 메일이 다시 올라가지 않으며 단독 수정은 자동 동기화',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  await a.run(); await b.run();
  b.state.mailtrackBook.items[0].note='새 메모';
  await b.run({full:false});
  assert.equal((await a.run({full:false})).pulled,1);
  assert.equal(a.state.mailtrackBook.items[0].note,'새 메모');
});

test('장부가 없는 프로필에도 v2 수동 수신처를 유지한다',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  delete b.state.mailtrackBook;
  Object.assign(a.state.mailtrackBook.items[0], {to:[{address:'first@example.org'}],
    expect:[{key:'addr:added@example.org',addresses:['added@example.org'],state:'open'}]});
  await a.run(); await b.run();
  assert.equal(normalizeBook(b.state.mailtrackBook).items[0].expect[0].addresses[0],'added@example.org');
});

test('전송 중 편집된 자료를 발행하지 않고, 복원 도중 다른 창이 쓴 파일을 되돌리지 않는다',async()=>{
  const send=host(), a=profile(send,['one']), b=profile(send);
  await assert.rejects(a.run({send:async m=>{
    if(m.op==='put') a.state.mailtrackBook.items[0].subject='변경';
    return send(m);
  }}),/변경/);
  assert.equal((await send({op:'head'})).rev,0);
  await a.run();
  const newest={bodies:[{itemId:'one',messageId:'one',content:'변경된 파일'}],files:[]};
  let first=true;
  await assert.rejects(b.run({files:{...b.files,replace:async (...args)=>{
    await b.files.replace(...args);
    if(first){
      first=false;
      b.state.mailtrackBook.items.push(item('one'));
      await b.files.replace('mail','one',newest);
    }
  }}}),/변경/);
  assert.deepEqual(await b.files.read('mail','one'),newest);
});
