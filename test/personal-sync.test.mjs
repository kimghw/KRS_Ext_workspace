import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { createPersonalFiles, withoutMailFiles } from '../src/personalfiles.js';
import { createChunks } from '../src/personalchunks.js';
import { CHECKPOINT, CLOUD_CHECKPOINT, DELETED_CARDS, SYNC_ON, syncPersonal } from '../src/personalsync.js';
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

const cloudRun = (p, options) => p.run({ stateKey:CLOUD_CHECKPOINT, ...options });
const storeOf = async send => createChunks(send).load((await send({op:'head'})).root);
const extraCard = id => ({ card:{id, no:2}, draft:{subject:id} });
const bundle = (kind, name='원본') => ({ kind, files:[{name}] });

test('OneDrive 자동 동기화는 자문 원본과 생성한 의견서를 같은 판으로 복구하고 Outlook 본문·첨부를 제외한다', async () => {
  const send = host(), a = profile(send,['one']), b = profile(send);
  a.state[SYNC_ON] = true;
  const run = (p,opts) => cloudRun(p,{full:false,files:withoutMailFiles(p.files),...opts});
  const publish = () => run(a,{publishOnly:true});
  const form = fileRevision => ({kind:'consult', fileRevision, files:
    ['검토자료.pdf','자문의견서.docx','통합 자문의견서.html'].map(name=>({
      name,consult:'works',dataUrl:'data:;base64,'+Buffer.from(name+fileRevision).toString('base64'),
    }))});
  const first = form('v2:A'), second = form('v2:B');
  a.state.gongmunDraft.consult = {...card,fileRevision:first.fileRevision};
  await a.files.replace('card','consult',first);
  const row = {itemId:'one',messageId:'reply'};
  const manual = {...row,attachmentId:'link:manual',bytes:new Uint8Array([2])};
  await a.files.replace('mail','one',{bodies:[{...row,content:'Graph 메일 본문'}],
    files:[{...row,attachmentId:'graph',bytes:new Uint8Array([1])},manual]});
  await publish();
  const remote = await storeOf(send);
  assert.deepEqual(await createChunks(send).unpack(remote.rows['mail:one']),{bodies:[],files:[manual]});
  await run(b);
  assert.deepEqual(await b.files.read('card','consult'),first);

  // 같은 이름·크기의 새 파일을 쓰기 전에 초안이 먼저 저장된 경우 예전 바이트를 새 판으로 올리지 않는다.
  a.state.gongmunDraft.consult.fileRevision = second.fileRevision;
  assert.equal((await publish()).retry,true);
  assert.equal((await run(b)).pulled,0);
  assert.equal(b.state.gongmunDraft.consult.fileRevision,first.fileRevision);
  await a.files.replace('card','consult',second);
  assert.equal((await publish()).pushed,1);
  const readOnly = {send:m=>{ assert.ok(['head','get'].includes(m.op)); return send(m); }};
  assert.equal((await run(b,readOnly)).pulled,1);
  assert.deepEqual(await b.files.read('card','consult'),second);

  // 초안과 기준점에는 변화가 없어도 IndexedDB에만 남은 옛 판이나 사라진 원본을 다시 받는다.
  for (const lost of [first,null]) {
    await b.files.replace('card','consult',lost);
    assert.equal((await run(b,readOnly)).pulled,1);
    assert.deepEqual(await b.files.read('card','consult'),second);
    assert.equal((await run(b,readOnly)).pulled,0);
  }
});

test('기존 자문 파일은 판 번호 없이도 받지만 다른 판의 파일을 새 초안과 섞어서 보내거나 받지 않는다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state[SYNC_ON] = true;
  const legacy = bundle('consult','기존.docx');
  a.state.gongmunDraft.consult = {...card,fileRevision:'old-uuid'};
  await a.files.replace('card','consult',legacy);
  await cloudRun(a);
  await cloudRun(b);
  assert.deepEqual(await b.files.read('card','consult'),legacy);
  a.state.gongmunDraft.consult.fileRevision = 'v2:new';
  assert.equal((await cloudRun(a,{publishOnly:true})).retry,true);

  const chunks = createChunks(send), {rev,root} = await send({op:'head'});
  const remote = await chunks.load(root), key = 'card:consult';
  const value = await chunks.metadata(remote.rows[key]);
  value.work.fileRevision = 'v2:new';
  remote.rows[key] = await chunks.pack(value,{...legacy,fileRevision:'v2:old'});
  await chunks.commit(rev,remote,async()=>{});
  await assert.rejects(cloudRun(b,{full:false}),/손상/);
  assert.equal(b.state.gongmunDraft.consult.fileRevision,'old-uuid');
  assert.deepEqual(await b.files.read('card','consult'),legacy);
});

test('카드 삭제는 워커가 먼저 올리고 다른 PC에서 수정한 옛 사본도 복원하지 않는다. 다른 자문과 일반 메일은 보존한다', async () => {
  const send = host(), a = profile(send,['one']), b = profile(send), fresh = profile(send);
  a.state[SYNC_ON] = b.state[SYNC_ON] = true;
  a.state.gongmunDraft.consult = card;
  a.state.gongmunDraft.consultOthers = [extraCard('consult:keep')];
  a.state.gongmunMail = {consult:{subject:'삭제 예정'}, 'consult:keep':{subject:'남김'}};
  await a.files.replace('card','consult',bundle('consult'));
  await cloudRun(a);
  await cloudRun(b);
  assert.ok(b.state[CLOUD_CHECKPOINT].received.includes('card:consult'));
  delete a.state.gongmunDraft.consult;
  delete a.state.gongmunMail.consult;
  a.state[DELETED_CARDS] = ['consult'];
  const sent = await cloudRun(a,{publishOnly:true});
  assert.deepEqual(sent.deletedCards,['consult']);
  const remote = await storeOf(send);
  assert.deepEqual(remote.deletedCards,['consult']);
  assert.deepEqual(Object.keys(remote.rows),['card:consult:keep','mail:one']);
  assert.equal(a.state[CLOUD_CHECKPOINT].base['card:consult'],undefined);
  // 워커가 올릴 때 원본만 남아 있었어도 다음 패널 동기화로 지운다.
  await cloudRun(a);
  assert.equal(await a.files.read('card','consult'),null);

  b.state.gongmunDraft.consult.draft.subject = '오프라인 수정';
  assert.equal((await cloudRun(b,{publishOnly:true})).pushed,0);
  assert.equal(b.state.gongmunDraft.consult.draft.subject,'오프라인 수정');
  assert.deepEqual(await b.files.read('card','consult'),bundle('consult'));
  assert.equal(b.state[CLOUD_CHECKPOINT].received.includes('card:consult'),false);
  assert.equal(b.state[CLOUD_CHECKPOINT].base['card:consult'],undefined);
  assert.deepEqual(b.state[CLOUD_CHECKPOINT].deletedCards,['consult']);
  const result = await cloudRun(b,{restore:true});
  assert.deepEqual(result.deletedCards,['consult']);
  assert.deepEqual(result.conflicts,[]);
  assert.deepEqual(result.missingCards,[]);
  assert.deepEqual(b.state[DELETED_CARDS],['consult']);
  assert.deepEqual(b.state.gongmunMail,{'consult:keep':{subject:'남김'}});
  assert.equal(await b.files.read('card','consult'),null);
  assert.equal(b.state.gongmunDraft.consult.card.id,'consult:keep');
  assert.equal(b.state.gongmunDraft.buy.draft.subject,'구매');
  assert.equal(b.state.mailtrackBook.items[0].id,'one');
  await cloudRun(fresh,{restore:true});
  assert.deepEqual(savedConsults(fresh.state.gongmunDraft).map(w=>w.card.id),['consult:keep']);
  const settled = await cloudRun(b);
  assert.deepEqual([settled.pushed,settled.pulled],[0,0]);
});

test('이전 버전에서 지운 자문의 OneDrive 사본만 지운다. 바뀌거나 복원된 판에는 삭제를 적용하지 않는다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunDraft = {consult:extraCard('consult:a'),consultOthers:[extraCard('consult:b')]};
  await cloudRun(a);
  await cloudRun(b);
  b.state.gongmunDraft = {};
  const [target,keep] = (await cloudRun(b)).missingCards;
  await assert.rejects(cloudRun(b,{deleteCard:{...target,tag:'stale'}}),{code:'BUSY'});
  await assert.rejects(cloudRun(a,{deleteCard:target}),{code:'BUSY'});
  const result = await cloudRun(b,{deleteCard:target,preferNewCards:true});
  assert.deepEqual(result.receivedCards,[]);
  assert.deepEqual(result.missingCards,[keep]);
  assert.deepEqual(result.deletedCards,['consult:a']);
  assert.deepEqual(Object.keys((await storeOf(send)).rows),[keep.key]);
  await cloudRun(a);
  assert.equal(a.state.gongmunDraft.consult.card.id,'consult:b');
});

test('새 카드 우선 수신과 한 건 복원에서도 서로 다른 PC의 삭제 표시가 합쳐진다. 표시 없이 빠진 카드는 보존한다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunDraft = {consult:extraCard('consult:a'),consultOthers:[extraCard('consult:b')]};
  await cloudRun(a);
  await cloudRun(b);
  b.state.gongmunDraft = {};
  const first = await cloudRun(b);
  assert.equal(first.skipped,2);
  const target = first.missingCards.find(x=>x.key==='card:consult:a');
  a.state[DELETED_CARDS] = ['consult:a'];
  a.state.gongmunDraft.consult = extraCard('consult:new');
  await cloudRun(a);
  b.state[DELETED_CARDS] = ['consult:b'];
  const result = await cloudRun(b,{preferNewCards:true});
  assert.equal(result.newCardsFirst,true);
  assert.deepEqual(result.receivedCards.map(x=>x.key),['card:consult:new']);
  assert.deepEqual(result.deletedCards,['consult:a','consult:b']);
  assert.deepEqual((await storeOf(send)).deletedCards,['consult:a','consult:b']);
  assert.deepEqual(Object.keys((await storeOf(send)).rows),['card:consult:new']);
  assert.deepEqual((await cloudRun(b,{restoreCard:target})).receivedCards,[]);
  await cloudRun(a);
  assert.deepEqual(savedConsults(a.state.gongmunDraft).map(w=>w.card.id),['consult:new']);
});

test('삭제 수신 중 저장 실패는 원본을 복구하고 다음 동기화에서 초안 없이 남은 파일과 메일 칸도 정리한다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state[DELETED_CARDS] = ['consult:x'];
  await cloudRun(a);
  b.state.gongmunMail = {'consult:x':{subject:'남은 메일'},buy:{subject:'구매'}};
  await b.files.replace('card','consult:x',bundle('consult:x'));
  await assert.rejects(cloudRun(b,{storage:{...b.storage,set:async()=>{ throw Error('QUOTA'); }}}),/QUOTA/);
  assert.deepEqual(await b.files.read('card','consult:x'),bundle('consult:x'));
  assert.equal(b.state[DELETED_CARDS],undefined);
  assert.equal(b.state.gongmunMail['consult:x'].subject,'남은 메일');
  await cloudRun(b);
  assert.equal(await b.files.read('card','consult:x'),null);
  assert.deepEqual(b.state.gongmunMail,{buy:{subject:'구매'}});
  assert.equal(b.state.gongmunDraft.consult,undefined);
});

test('OneDrive 삭제 표시는 카드 ID만 받으며 이전 로컬 전용 동기화에는 영향을 주지 않는다', async () => {
  const send = host(), a = profile(send);
  a.state[DELETED_CARDS] = ['mail:one'];
  await assert.rejects(cloudRun(a),/손상/);
  a.state[DELETED_CARDS] = ['consult:x'];
  a.state.gongmunDraft.consult = extraCard('consult:x');
  await a.run();
  assert.deepEqual(Object.keys((await storeOf(send)).rows),['card:consult:x']);
  assert.equal((await storeOf(send)).deletedCards,undefined);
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

const template = text => ({ subject: text + ' · {자문주제요약}', body: text + '\n{자문위원명} {자문위원직급}님\n{검토요청문건표}' });

for (const stateKey of [CHECKPOINT, CLOUD_CHECKPOINT]) {
  test(`${stateKey} — 자문 카드가 없어도 공통 메일 틀을 받고, 단독 수정과 기본값 복원이 전파된다`, async () => {
    const send = host(), a = profile(send), b = profile(send), empty = profile(send);
    const run = (p, options = {}) => p.run({ stateKey, full: false, ...options });
    const localOld = template('이 PC에만 보관한 이전 문구');
    a.state.gongmunMailTemplates = { consult: template('첫 요청'), 'consult:to:old@example.org': template('원본 PC의 이전 문구') };
    b.state.gongmunMailTemplates = { 'consult:group': localOld };
    assert.equal((await run(a)).pushed, 1);
    assert.equal((await run(b)).pulled, 1);
    assert.deepEqual(b.state.gongmunMailTemplates, { consult: template('첫 요청'), 'consult:group': localOld });
    assert.equal(b.state.gongmunDraft.consult, undefined);
    assert.equal(b.state.gongmunMail, undefined);

    // 처음 쓰는 프로필의 빈 설정은 원격 템플릿을 기본값으로 덮지 않는다.
    empty.state.gongmunMailTemplates = {};
    const first = await run(empty);
    assert.deepEqual([first.pushed, first.pulled, first.conflicts.length], [0, 1, 0]);
    assert.deepEqual(empty.state.gongmunMailTemplates, { consult: template('첫 요청') });
    b.state.gongmunMailTemplates.consult = template('수정된 요청');
    assert.equal((await run(b)).pushed, 1);
    assert.equal((await run(a)).pulled, 1);
    assert.deepEqual(a.state.gongmunMailTemplates.consult, template('수정된 요청'));

    delete a.state.gongmunMailTemplates.consult;
    assert.equal((await run(a)).pushed, 1);
    assert.equal((await run(b)).pulled, 1);
    assert.deepEqual(b.state.gongmunMailTemplates, { 'consult:group': localOld });
    const fresh = profile(send);
    await run(fresh);
    assert.equal(fresh.state.gongmunMailTemplates?.consult, undefined);
    for (const p of [a, b, fresh]) {
      const settled = await run(p);
      assert.deepEqual([settled.pushed, settled.pulled, settled.conflicts.length], [0, 0, 0]);
    }
    const otherKey = stateKey === CHECKPOINT ? CLOUD_CHECKPOINT : CHECKPOINT;
    assert.equal(a.state[otherKey], undefined, '다른 저장소의 기준점은 만들지 않는다');
  });
}

test('공통 메일 틀 변경과 다른 PC의 자문·수신처 수정은 독립적으로 합쳐진다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunDraft.consult = { ...card, hasFiles: false };
  a.state.gongmunMail = { consult: { split: true, cc: 'first@example.org' } };
  a.state.gongmunMailTemplates = { consult: template('처음') };
  await a.run(); await b.run();
  a.state.gongmunMailTemplates.consult = template('새 본문');
  b.state.gongmunDraft.consult.draft.subject = '다른 PC에서 바꾼 자문';
  b.state.gongmunMail.consult.cc = 'second@example.org';
  await a.run();
  const result = await b.run();
  assert.deepEqual([result.pushed, result.pulled, result.conflicts.length], [1, 1, 0]);
  await a.run();
  for (const p of [a, b]) {
    assert.deepEqual(p.state.gongmunMailTemplates.consult, template('새 본문'));
    assert.equal(p.state.gongmunDraft.consult.draft.subject, '다른 PC에서 바꾼 자문');
    assert.deepEqual(p.state.gongmunMail.consult, { split: true, cc: 'second@example.org' });
  }
});

test('공통 메일 틀을 양쪽에서 고치면 선택을 기다리고, 선택 후 다시 바뀐 원격 사본은 덮지 않는다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunMailTemplates = { consult: template('처음') };
  await a.run(); await b.run();
  a.state.gongmunMailTemplates.consult = template('A');
  b.state.gongmunMailTemplates.consult = template('B');
  await a.run();
  const [conflict] = (await b.run()).conflicts;
  assert.equal(conflict.key, 'template:consult');
  assert.match(conflict.title, /자문.*메일.*템플릿/);
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('B'));
  a.state.gongmunMailTemplates.consult = template('A2');
  await a.run();
  const stale = await b.run({ resolve: { ...conflict, choice: 'local' } });
  assert.equal(stale.conflicts.length, 1);
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('B'));
  await b.run({ resolve: { ...stale.conflicts[0], choice: 'remote' } });
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('A2'));
  assert.equal((await a.run()).pushed, 0);
});

test('기본값 복원과 다른 PC의 템플릿 수정이 겹쳐도 지우지 않고 로컬 선택을 적용한다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunMailTemplates = { consult: template('처음') };
  await a.run(); await b.run();
  delete a.state.gongmunMailTemplates.consult;
  b.state.gongmunMailTemplates.consult = template('계속 쓸 본문');
  await a.run();
  const [conflict] = (await b.run()).conflicts;
  assert.equal(conflict.key, 'template:consult');
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('계속 쓸 본문'));
  const result = await b.run({ resolve: { ...conflict, choice: 'local' } });
  assert.equal(result.conflicts.length, 0);
  await a.run();
  assert.deepEqual(a.state.gongmunMailTemplates.consult, template('계속 쓸 본문'));
});

test('최초 연결 때 양쪽에 다른 템플릿이 있으면 자동으로 덮지 않는다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunMailTemplates = { consult: template('원격 기존 문구') };
  b.state.gongmunMailTemplates = { consult: template('로컬 기존 문구') };
  await a.run();
  const result = await b.run();
  assert.equal(result.conflicts[0].key, 'template:consult');
  assert.equal(result.pushed, 0);
  assert.equal(result.pulled, 0);
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('로컬 기존 문구'));
});

test('템플릿 전송·수신 중 편집은 발행과 반영을 중단하고, 저장 실패 시 기존 글을 보존한다', async () => {
  const send = host(), a = profile(send), b = profile(send);
  a.state.gongmunMailTemplates = { consult: template('처음') };
  await assert.rejects(a.run({ send: async message => {
    if (message.op === 'put') a.state.gongmunMailTemplates.consult = template('전송 중 수정');
    return send(message);
  } }), { code: 'BUSY' });
  assert.equal((await send({ op: 'head' })).rev, 0);
  await a.run();
  await assert.rejects(b.run({ send: async message => {
    if (message.op === 'get') b.state.gongmunMailTemplates = { consult: template('수신 중 수정') };
    return send(message);
  } }), { code: 'BUSY' });
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('수신 중 수정'));
  assert.equal(b.state[CHECKPOINT], undefined);

  delete b.state.gongmunMailTemplates;
  await assert.rejects(b.run({ storage: { ...b.storage, set: async () => { throw new Error('QUOTA'); } } }), /QUOTA/);
  assert.equal(b.state.gongmunMailTemplates, undefined);
  assert.equal(b.state[CHECKPOINT], undefined);
  await b.run();
  assert.deepEqual(b.state.gongmunMailTemplates.consult, template('전송 중 수정'));
});
