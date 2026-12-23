import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';
import { createCloudStore } from '../src/personalcloud.js';
import { createPersonalFiles, withoutMailFiles } from '../src/personalfiles.js';
import { mergeMail } from '../src/personalmerge.js';
import { normalizeItem } from '../mailtrack/model.js';
import { wirePersonalSync } from '../src/personalpanel.js';
import { CLOUD_CHECKPOINT, DELETED_CARDS, syncPersonal } from '../src/personalsync.js';
import { projectSources } from '../src/consultshare.js';
import SPX from '../rerp/spstore.js';
import { wirePersonalPublish } from '../src/personalpublish.js';
import { createConsultBox } from '../gmconsultbox.js';
import { composeMail, consultMailText } from '../src/gmmail.js';

const HOUR = 3600000;
const err = (kind, message = kind) => Object.assign(new Error(message), { kind });

// rerp/spstore.js의 손잡이만 흉내 낸 OneDrive. 주소 만들기는 실물을 쓴다.
function drive() {
  const site = { files: new Map(), folders: new Set(), shared: new Set(), now: Date.parse('2026-12-23T00:00:00Z'), open: 0, writes: 0 };
  const path = (cfg, name) => cfg.folderPath + '/' + name;
  const sp = {
    WORKER_PAGE: SPX.WORKER_PAGE,
    childCfg: SPX.childCfg,
    resolveMyFolder: async ({ name }) => SPX.parseFolder('https://krclass-my.sharepoint.com/personal/me/Documents/' + name),
    async listFiles(cfg) {
      if (site.auth) throw err('auth', '로그인하세요');
      if (!site.folders.has(cfg.folderPath)) throw err('nofolder');
      return [...site.files].filter(([p]) => p.slice(0, p.lastIndexOf('/')) === cfg.folderPath)
        .map(([p, f]) => ({ name: p.split('/').pop(), length: f.text.length, modified: new Date(f.at).toISOString() }));
    },
    async readFile(cfg, name) {
      const f = site.files.get(path(cfg, name));
      return f ? { text: f.text, meta: {} } : null;
    },
    permissions: async cfg => ({ unique: site.shared.has(cfg.name), people: [], links: [] }),
    async openWriter(root) {
      site.open++;
      const at = cfg => ({
        tabId: 7,
        at,
        ensurePath: async c => { site.folders.add(c.folderPath); },
        async modify(name, transform) {
          await site.beforeWrite?.(name);
          const old = site.files.get(path(cfg, name));
          const r = await transform(old ? old.text : null);
          if (r.changed) { site.files.set(path(cfg, name), { text: r.text, at: site.now }); site.writes++; await site.afterWrite?.(name); }
          return { changed: r.changed, created: r.changed && !old, meta: { modified: new Date(site.now).toISOString() } };
        },
        remove: async name => ({ removed: site.files.delete(path(cfg, name)) }),
        close: async () => { site.open--; },
      });
      return at(root);
    },
  };
  return { site, sp };
}

const item = id => ({ id, subject: '메일 ' + id, replies: [{ id: 'reply' }] });
function pc({ site, sp }, ids = []) {
  const state = { myName: '사용자', mailtrackBook: { v: 2, items: ids.map(item), settings: {} }, gongmunDraft: {} };
  const files = createPersonalFiles({ idb: new IDBFactory() });
  const storage = { get: async () => structuredClone(state), set: async p => Object.assign(state, structuredClone(p)) };
  const cloud = createCloudStore({ sp, api: {}, now: () => site.now, wait: async () => {} });
  const run = async options => {
    try { return await syncPersonal({ files, storage, send: cloud.send, full: true, stateKey: CLOUD_CHECKPOINT, ...options }); }
    finally { await cloud.close(); }
  };
  return { state, files, storage, cloud, run };
}
const names = (site, dir) => [...site.files.keys()].filter(p => p.includes('/' + dir + '/')).map(p => p.split('/').pop());

test('새 자문 카드의 위원별 회신 기한과 원본을 패널을 닫은 뒤에도 다른 PC에서 먼저 받아 쓴다', async () => {
  const d = drive(), a = pc(d, ['source']), b = pc(d, ['local']);
  Object.assign(a.state, { personalSyncOn: true, personalCloudOn: true });
  const id = 'consult:new';
  const work = { card:{id,no:2}, draft:{ subject:'설계 검토', method:'서면', from:'2026-12-24', to:'2026-12-25',
    cases:['가','나','다'].map((name,i)=>({name,email:'p'+i+'@example.org',report:'설계 검토'})) }, hasFiles:true };
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
  const doc = window.document;
  const box = createConsultBox({doc, current:()=>({kind:'consult',work}), tab:()=>'experts'});
  box.update();
  const inputs = doc.querySelectorAll('#gmExperts [data-f="replyBy"]');
  assert.equal(inputs.length,3);
  for (const [i,day] of ['2026-12-28','2027-01-04'].entries()) {
    inputs[i].value = day;
    inputs[i].dispatchEvent(new window.Event('input',{bubbles:true}));
  }
  const bundle = {kind:id, files:[{name:'설계.pdf',dataUrl:'data:application/pdf;base64,QUJD'}]};
  await a.files.replace('card',id,bundle);
  let save, fire;
  wirePersonalPublish({
    api:{runtime:{}, storage:{local:a.storage,onChanged:{addListener(fn){save=fn;}}}},
    locks:{request:(_,f)=>f()}, timers:{setTimeout(fn){fire=fn;}, clearTimeout(){}, setInterval(){}, clearInterval(){}},
    store:()=>a.cloud, sync:opts=>syncPersonal({...opts,files:a.files}),
  });
  a.state.gongmunDraft = {consult:structuredClone(work)};
  save({gongmunDraft:{newValue:a.state.gongmunDraft}},'local');
  window.close();
  await fire();
  assert.deepEqual(Object.keys(a.state[CLOUD_CHECKPOINT].base),['card:'+id,'mail:source'], '저장한 메일 기록도 보낸다');
  const local = {card:{id:'consult:here',no:2,name:'',done:false},draft:{subject:'다른 초안'},hasFiles:true};
  b.state.gongmunDraft = {consult:local};
  const writes = d.site.writes;
  const result = await b.run({preferNewCards:true});
  assert.equal(result.newCardsFirst,true);
  assert.equal(result.cardCount,1);
  assert.equal(d.site.writes,writes,'이 PC의 원본이 빠져 있어도 업로드 없이 새 카드부터 받는다');
  assert.deepEqual(b.state.gongmunDraft.consult,local);
  assert.deepEqual(b.state.mailtrackBook.items.map(x=>x.id),['local']);
  assert.deepEqual(await b.files.read('card',id),bundle);
  const [got] = b.state.gongmunDraft.consultOthers;
  assert.equal(got.card.id,id);
  const c = composeMail('consult',got.draft,{consult:got.consult,me:'작성자',preset:{dept:'검토팀'}});
  const bodies = c.people.map(p=>consultMailText(c,p));
  assert.match(bodies[0],/회신 기한.*2026\. 12\. 28\./);
  assert.doesNotMatch(bodies[0],/2027|\{회신기한\}/);
  assert.match(bodies[1],/회신 기한.*2027\. 1\. 4\./);
  assert.doesNotMatch(bodies[1],/2026\. 12\. 28\./);
  assert.doesNotMatch(bodies[2],/회신 기한|\{회신기한\}/);
  assert.match(c.body,/가 2026\. 12\. 28\..*나 2027\. 1\. 4\./);
});

test('첫 연결은 동의·본인·원본을 확인하고 같은 카드와 템플릿이 있으면 OneDrive에서 받는다', async () => {
  const d = drive(), a = pc(d), b = pc(d);
  const id = 'consult:new', other = 'consult:ready';
  a.state.gongmunDraft = {consult:{card:{id},draft:{subject:'원본 준비 중'},hasFiles:true},
    consultOthers:[{card:{id:other},draft:{subject:'준비됨'}}]};
  const send = () => a.run({publishOnly:true});
  a.state.personalSyncOn = true;
  await assert.rejects(send(),{code:'BUSY'});
  assert.equal(d.site.writes,0);
  a.state.personalCloudOn = true;
  const partial = await send();
  assert.equal(partial.pushed,1);
  assert.equal(partial.retry,true);
  await a.files.replace('card',id,{kind:id,files:[{name:'원본'}]});
  const template = subject=>({subject,body:'{자문위원명} {자문위원직급}님\n{검토요청문건표}'});
  a.state.gongmunMailTemplates = {consult:template('OneDrive 본문')};
  assert.equal((await send()).pushed,2);
  Object.assign(b.state,{personalSyncOn:true,personalCloudOn:true,myName:'다른 사용자',
    gongmunDraft:{consult:{card:{id},draft:{subject:'이전 초안'},hasFiles:true}},
    gongmunMailTemplates:{consult:template('이전 본문')}});
  await assert.rejects(b.run({publishOnly:true}),/사용자 이름/);
  b.state.myName = a.state.myName;
  const writes = d.site.writes;
  assert.equal((await b.run({publishOnly:true})).pushed,0);
  assert.equal(d.site.writes,writes);
  assert.equal(b.state[CLOUD_CHECKPOINT],undefined);
  const first = await b.run();
  assert.deepEqual([first.pushed,first.pulled,first.conflicts],[0,3,[]]);
  assert.equal(b.state.gongmunDraft.consult.draft.subject,'원본 준비 중');
  assert.deepEqual(await b.files.read('card',id),await a.files.read('card',id));
  assert.deepEqual(b.state.gongmunMailTemplates,a.state.gongmunMailTemplates);
  assert.equal(d.site.writes,writes,'이전 초안의 조각도 올리지 않는다');
});

test('두 PC가 내 OneDrive의 공유하지 않은 폴더로 카드·메일·첨부를 주고받고, 바뀐 것이 없으면 창을 열지 않는다', async () => {
  const d = drive(), a = pc(d, ['one']), b = pc(d);
  const bytes = new Uint8Array(1300000).map((_, i) => i * 7);
  await a.files.replace('mail', 'one', { bodies: [{ itemId: 'one', messageId: 'reply', content: '회신' }],
    files: [{ itemId: 'one', messageId: 'reply', attachmentId: 'f', bytes }] });
  assert.equal((await b.run()).rev, 0);
  assert.equal(d.site.writes, 0, '빈 PC는 아무것도 올리지 않는다');
  assert.equal((await a.run()).pushed, 1);
  assert.equal((await b.run()).pulled, 1);
  assert.deepEqual((await b.files.read('mail', 'one')).files[0].bytes, bytes);
  b.state.mailtrackBook.items[0].note = '수정';
  await b.run();
  await a.run();
  assert.equal(a.state.mailtrackBook.items[0].note, '수정');
  assert.ok([...d.site.files.keys()].every(p => p.startsWith('/personal/me/Documents/KRS-Workspace/PersonalSync/v1/')));
  assert.equal(d.site.open, 0, '작업 창을 닫는다');
  const writes = d.site.writes;
  d.site.beforeWrite = () => assert.fail('쓰지 않는다');
  assert.equal((await a.run()).pushed, 0);
  assert.equal(d.site.writes, writes);
  assert.deepEqual(projectSources(b.state).items, [], '받은 사본은 과제 공유로 다시 올리지 않는다');
});

test('다른 PC에서 작업을 이어간 자문만 문항과 파일을 함께 받고 보존한 카드는 제목별로 복원한다', async () => {
  const d = drive(), a = pc(d), b = pc(d);
  const work = (id, no) => ({ card: {id, no}, draft: {subject:'보고서 '+no}, hasFiles: true,
    consult: {works:[{id:'w', opinion:{form:{title:'초안'}}}]} });
  const file = (kind, text) => ({kind, files:[{name:'의견서.docx',dataUrl:text}]});
  const edited = work('consult:edited', 1), kept = work('consult:kept', 2), done = work('consult:done', 3);
  a.state.gongmunDraft = {consult:edited, consultOthers:[kept,done]};
  for (const w of [edited, kept, done]) await a.files.replace('card', w.card.id, file(w.card.id,'A'));
  await a.run();
  await b.run();
  const local = {card:{id:'consult:local',no:4},draft:{subject:'이 PC에서 작성 중'}};
  b.state.gongmunDraft = {consult:local};
  for (const w of [edited, kept, done]) await b.files.replace('card', w.card.id, null);
  const first = await b.run({full:false});
  assert.equal(first.skipped, 3);
  assert.equal(first.missingCards.find(x=>x.key==='card:consult:kept').title, '보고서 2');
  const stale = first.missingCards.find(x=>x.key==='card:consult:edited');

  edited.consult.works[0].opinion.form.title = '새 문항';
  await a.files.replace('card', edited.card.id, file(edited.card.id, 'B'));
  done.card.done = true;
  await a.run({full:false});
  await assert.rejects(b.run({restoreCard:stale}), {code:'BUSY'});
  assert.equal(b.state.gongmunDraft.consultOthers, undefined, '확인 뒤 바뀐 판에는 이전 선택을 적용하지 않는다');
  const got = await b.run({full:false});
  assert.deepEqual(got.receivedCards,[{key:stale.key, title:'보고서 1'}]);
  assert.equal(got.skipped, 2, '바뀌지 않은 카드와 완료한 카드는 다시 만들지 않는다');
  assert.equal(b.state.gongmunDraft.consult.card.id, local.card.id, '보던 카드를 바꾸지 않는다');
  const other = () => b.state.gongmunDraft.consultOthers.find(w=>w.card.id===edited.card.id);
  assert.equal(other().consult.works[0].opinion.form.title, '새 문항');
  assert.deepEqual(await b.files.read('card',edited.card.id), file(edited.card.id,'B'));

  // 이 PC의 다른 작성 내용은 개별 복원으로 올리지 않는다.
  b.state.gongmunDraft.consult.draft.subject = '보내기 전';
  const writes = d.site.writes;
  const chosen = got.missingCards.find(x=>x.key==='card:consult:kept');
  const restored = await b.run({restoreCard:chosen});
  assert.equal(d.site.writes, writes);
  assert.equal(restored.pulled, 1);
  assert.equal(restored.missingCards[0].key, 'card:consult:done');
  assert.equal(b.state.gongmunDraft.consultOthers.length, 2);
  assert.deepEqual(await b.files.read('card',kept.card.id), file(kept.card.id,'A'));
  await assert.rejects(b.run({restoreCard:chosen}), {code:'BUSY'});

  // 초안은 남고 이쪽 원본만 비었을 때도 상대의 갱신된 문항과 파일을 함께 복구한다.
  await b.files.replace('card',edited.card.id,null);
  a.state.gongmunDraft.consult.consult.works[0].opinion.form.title = '최종 문항';
  await a.files.replace('card',edited.card.id,file(edited.card.id,'C'));
  await a.run({full:false});
  await b.run({full:false});
  assert.equal(other().consult.works[0].opinion.form.title, '최종 문항');
  assert.deepEqual(await b.files.read('card',edited.card.id), file(edited.card.id,'C'));

  a.state.gongmunDraft.consult.draft.subject = '다른 PC에서 변경';
  await a.run({full:false});
  other().draft.subject = '여기서 변경';
  await b.files.replace('card',edited.card.id,file(edited.card.id,'D'));
  const saved = await b.run({full:false});
  assert.deepEqual(saved.conflicts,[]);
  assert.equal(other().draft.subject,'여기서 변경');
  await a.run({full:false});
  assert.equal(a.state.gongmunDraft.consult.draft.subject,'여기서 변경');
  assert.deepEqual(await a.files.read('card',edited.card.id),file(edited.card.id,'D'));
});

test('두 PC가 같은 판을 동시에 올리면 하나만 되고, 진 쪽은 다시 읽어 둘 다 남는다', async () => {
  const d = drive(), a = pc(d, ['one']), b = pc(d, ['two']);
  d.site.beforeWrite = async name => {
    if (!name.startsWith('head-')) return;
    d.site.beforeWrite = null;
    await b.run();
  };
  await assert.rejects(a.run(), { code: 'STALE' });
  assert.equal(a.state[CLOUD_CHECKPOINT], undefined);
  await a.run();
  await b.run();
  for (const x of [a, b]) assert.deepEqual(x.state.mailtrackBook.items.map(i => i.id).sort(), ['one', 'two']);
});

test('SharePoint의 일시적인 오류는 다시 시도하고, 저장된 뒤에 난 오류도 한 판으로 끝난다', async () => {
  const d = drive(), a = pc(d, ['one']);
  const seen = new Set();
  d.site.beforeWrite = name => { if (!seen.has(name)) { seen.add(name); throw Object.assign(err('http'), { status: 500 }); } };
  let lost = true;
  d.site.afterWrite = name => { if (lost && name.startsWith('head-')) { lost = false; throw Object.assign(err('http'), { status: 503 }); } };
  assert.equal((await a.run()).rev, 1);
  assert.equal(lost, false);
  assert.deepEqual(names(d.site, 'heads'), ['head-0000000001.json']);
  d.site.beforeWrite = () => { throw Object.assign(err('http'), { status: 500 }); };
  a.state.mailtrackBook.items[0].note = '1';
  await assert.rejects(a.run(), { status: 500 }, '계속 안 되면 멈추고 알린다');
});

test('올리다 끊기면 올린 조각부터 이어 가고, 조각이 빠진 판은 내지 않는다', async () => {
  const d = drive(), a = pc(d, ['one', 'two']);
  let left = 3;
  d.site.beforeWrite = () => { if (!left--) throw err('offline'); };
  await assert.rejects(a.run(), { kind: 'offline' });
  assert.equal(d.site.open, 0);
  assert.equal(names(d.site, 'heads').length, 0);
  const done = names(d.site, 'chunks');
  assert.equal(done.length, 3);
  d.site.beforeWrite = name => assert.ok(!done.includes(name), '이미 올린 조각은 다시 보내지 않는다');
  assert.equal((await a.run()).pushed, 2);

  const hash = '0'.repeat(64);
  await assert.rejects(a.cloud.send({ op: 'commit', rev: 1, root: hash, hashes: [hash] }), { code: 'MISSING' });
  await a.cloud.close();
  assert.equal(names(d.site, 'heads').length, 1);
});

test('명시적 카드 삭제 후 편집이 없어도 유예가 끝나면 원본 조각을 정리하고 다른 카드의 파일은 보존한다', async () => {
  const d = drive(), a = pc(d), b = pc(d);
  const work = no => ({card:{id:'consult:'+no,no},draft:{subject:'검토 '+no},hasFiles:true});
  a.state.gongmunDraft = {consult:work(1),consultOthers:[work(2)]};
  for (const id of ['consult:1','consult:2']) {
    await a.files.replace('card',id,{kind:id,files:[{name:'공통',dataUrl:'x'.repeat(70000)},{name:'파일'+id}]});
  }
  const stored = () => [...d.site.files].filter(([p])=>p.includes('/chunks/')).map(([,v])=>Buffer.from(v.text,'base64').toString()).join('');
  await a.run();
  a.state.gongmunDraft = {consult:work(2)};
  a.state[DELETED_CARDS] = ['consult:1'];
  assert.equal((await a.run()).cardCount,1);
  assert.match(stored(),/파일consult:1/);
  d.site.now += 26 * HOUR;
  const result = await b.run();
  assert.equal(result.cardCount,1);
  assert.doesNotMatch(stored(),/파일consult:1/);
  assert.equal((await b.files.read('card','consult:2')).files[0].dataUrl.length,70000);
  assert.equal((await b.run()).rev,result.rev,'유예 정리는 한 번만 한다');
});

test('직전 판까지 남기고 하루 지난 옛 조각만 지운다', async () => {
  const d = drive(), a = pc(d, ['one']);
  const edit = async (note, hours) => { d.site.now += hours * HOUR; a.state.mailtrackBook.items[0].note = note; await a.run(); };
  await a.run();
  const first = names(d.site, 'chunks');
  await edit('1', 1);
  await edit('2', 1);
  assert.ok(first.every(n => names(d.site, 'chunks').includes(n)), '하루 안에는 다른 PC가 읽는 중일 수 있다');
  assert.deepEqual(names(d.site, 'heads').sort(), ['head-0000000002.json', 'head-0000000003.json']);
  await edit('3', 30);
  assert.ok(!first.every(n => names(d.site, 'chunks').includes(n)));
  const b = pc(d);
  await b.run();
  assert.equal(b.state.mailtrackBook.items[0].note, '3', '정리한 뒤에도 새 PC가 받는다');
});

test('공유 권한이 있는 폴더에는 올리지 않는다', async () => {
  for (const name of ['KRS-Workspace', 'PersonalSync', 'v1', 'heads', 'chunks']) {
    const d = drive(), a = pc(d, ['one']);
    d.site.shared.add(name);
    await assert.rejects(a.run(), { code: 'SHARED' });
    assert.equal(d.site.files.size, 0);
    assert.equal(d.site.open, 0);
  }
});

test('구버전 로컬 기준점을 섞지 않고, 사용자가 폴더를 지웠으면 다시 켤 때 새로 올린다', async () => {
  const d = drive(), a = pc(d, ['one']);
  a.state.personalSyncState = { rev: 29, root: 'f'.repeat(64), base: { 'mail:gone': { tag: 'x', meta: 'y' } }, received: [] };
  const local = structuredClone(a.state.personalSyncState);
  assert.equal((await a.run()).pushed, 1);
  assert.deepEqual(a.state.personalSyncState, local);
  a.state.mailtrackBook.items[0].note = '1';
  await a.run();
  d.site.files.clear();
  await assert.rejects(createRun(a, d)(), /오래되었습니다/);
  assert.equal((await createRun(a, d)({ fresh: true })).pushed, 1);
});
// 패널을 다시 연 것처럼 읽어 둔 것 없이 같은 장부로 맞춘다.
function createRun(a, { site, sp }) {
  const cloud = createCloudStore({ sp, api: {}, now: () => site.now });
  return options => syncPersonal({ files: a.files, storage: a.storage, send: cloud.send, full: true, stateKey: CLOUD_CHECKPOINT, ...options });
}

test('OneDrive 동기화는 한 번만 켜고, 자동 전송 간격을 지키며 로그인이 풀리면 단추를 보인다', async t => {
  const { window } = new JSDOM(fs.readFileSync(new URL('../sidepanel.html', import.meta.url), 'utf8'));
  const $ = id => window.document.getElementById(id);
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const wait = () => new Promise(r => setImmediate(r));
  const saved = {}, calls = [];
  let changed, failure, time = 0;
  const ok = { rev: 1, pulled: 0, pushed: 0, skipped: 0, conflicts: [] };
  const api = { storage: { local: { get: async () => ({...saved}), async set(patch) {
    const changes = Object.fromEntries(Object.entries(patch).map(([k,newValue]) => [k,{oldValue:saved[k],newValue}]));
    Object.assign(saved, patch);
    changed(changes, 'local');
  } }, onChanged: { addListener(fn) { changed = fn; } } } };
  const ui = await wirePersonalSync({ $, api, now: () => time,
    runCloud: async o => { calls.push(o); if (failure) throw failure; return ok; } });
  try {
    assert.equal($('personalRun').disabled, true);
    $('personalOn').click(); await wait();
    assert.equal(calls.length, 1);
    assert.equal(saved.personalOneDriveOn, true);
    assert.equal(calls[0].fresh, true);
    assert.equal($('personalConflicts'), null);
    assert.match($('personalStatus').textContent,/변경 없음/);

    failure = err('auth', '로그인하세요');
    $('personalRun').click(); await wait();
    assert.equal($('personalCloudOpen').hidden, false);
    assert.match($('personalStatus').textContent, /로그인하세요/);

    // 고친 직후라도 1분이 지나야 다시 올린다
    failure = null;
    const before = calls.length;
    time += 30000;
    await api.storage.local.set({ mailtrackBook: {items:[]} });
    t.mock.timers.tick(2600); await wait();
    assert.equal(calls.length, before);
    time += 40000;
    await api.storage.local.set({ mailtrackBook: {items:[item('one')]} });
    t.mock.timers.tick(2600); await wait();
    assert.equal(calls.length, before + 1);
    assert.equal($('personalCloudOpen').hidden, true);
  } finally { ui.stop(); window.close(); }
});

/* ---- 메일은 기록만 — 앱과 같은 배선(withoutMailFiles · mergeMail) ---- */
const at = n => new Date(Date.parse('2026-12-23T00:00:00Z') + n * 60000).toISOString();
const reply = (id, key, extra = {}) => ({ id, key, from: { name: '', address: key + '@x.org' }, receivedAt: at(1), kind: 'reply', bodyStored: true,
  attachments: [{ id: 'f' + id, name: '의견서.pdf', size: 3, stored: true }], ...extra });
const mail = (replies = [], extra = {}) => normalizeItem({ id: 'm', subject: '자문', sentAt: at(0), to: [{ address: 'a@x.org' }, { address: 'b@x.org' }],
  expect: ['a', 'b'].map(k => ({ key: k, label: k, addresses: [k + '@x.org'], state: 'open' })), replies,
  consult: { requestedAt: 1, assignments: ['a', 'b'].map(k => ({ address: k + '@x.org', topics: ['1'] })), ...extra } });
const accepted = (n, judge) => ({ review: 'accepted', counted: true, reviewedAt: at(n), ...(judge ? { judge: { decision: 'accepted', by: 'claude', at: at(n), applied: true } } : {}) });

test('OneDrive 단일 설정으로 작업 전체를 이어 받고 메일 원문과 첨부는 제외한다', {timeout:10000}, async t => {
  const d = drive(), a = pc(d), b = pc(d);
  const id = 'consult:new', key = 'card:'+id;
  a.state.personalOneDriveOn = true;
  a.state.gongmunDraft.consult = {card:{id,no:1},draft:{subject:'처음'},hasFiles:true};
  a.state.gongmunMail = {[id]:{sent:['s1']}};
  a.state.gongmunMailTemplates = {consult:{subject:'검토 요청',body:'{자문위원명} {자문위원직급}님\n{검토요청문건표}'}};
  a.state.mailtrackBook.items = [mail([reply('r1','a',accepted(2,true))])];
  const bundle = {kind:id,files:[{name:'의견서.pdf',dataUrl:'data:;base64,QQ=='}]};
  await a.files.replace('card',id,bundle);
  const file = attachmentId=>({itemId:'m',messageId:'r1',attachmentId,bytes:new Uint8Array([1,2])});
  await a.files.replace('mail','m',{bodies:[{itemId:'m',messageId:'r1',content:'OUTLOOK-BODY'}],
    files:[file('outlook-only'),file('link:mine')]});
  let save, fire;
  wirePersonalPublish({
    api:{runtime:{},storage:{local:a.storage,onChanged:{addListener(fn){save=fn;}}}},
    locks:{request:(_,fn)=>fn()}, timers:{setTimeout(fn){fire=fn;},clearTimeout(){},setInterval(){},clearInterval(){}},
    store:()=>a.cloud,sync:opts=>syncPersonal({...opts,files:withoutMailFiles(a.files)}),
  });
  save({gongmunDraft:{newValue:a.state.gongmunDraft}},'local');
  await fire();
  assert.equal(a.state[CLOUD_CHECKPOINT].base['mail:m'].value.replies[0].judge.decision,'accepted');
  const chunks = [...d.site.files].filter(([p])=>p.includes('/chunks/')).map(([,f])=>Buffer.from(f.text,'base64').toString()).join('');
  assert.doesNotMatch(chunks,/OUTLOOK-BODY|outlook-only/);

  // 로컬 전용이었던 프로필도 한 번 켜면 카드·원본부터 메일·템플릿까지 받는다. 브리지 없음.
  const {window} = new JSDOM(fs.readFileSync(new URL('../sidepanel.html',import.meta.url),'utf8'));
  const $ = name=>window.document.getElementById(name);
  b.state.personalSyncOn = true;
  const settled = Promise.withResolvers();
  const ui = await wirePersonalSync({$,api:{storage:{local:b.storage}},runCloud:async opts=>{
    try {
      const result = await b.run({...opts,files:withoutMailFiles(b.files),merge:mergeMail});
      if (!result.newCardsFirst) settled.resolve();
      return result;
    } catch(e) { settled.reject(e); throw e; }
  }});
  t.after(()=>{ui.stop();window.close();});
  assert.equal($('personalOn').checked,false);
  assert.equal($('personalCloudOn'),null);
  $('personalOn').click();
  await settled.promise;
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(b.state.personalOneDriveOn,true);
  assert.equal(b.state.personalSyncState,undefined);
  assert.match($('personalStatus').textContent,/OneDrive 자문 1건.*받음 3건/);
  assert.deepEqual(await b.files.read('card',id),bundle);
  assert.deepEqual(b.state.gongmunMail,a.state.gongmunMail);
  assert.deepEqual(b.state.gongmunMailTemplates,a.state.gongmunMailTemplates);
  assert.equal(b.state.mailtrackBook.items[0].replies[0].judge.decision,'accepted');
  assert.deepEqual(await b.files.read('mail','m'),{bodies:[],files:[file('link:mine')]});

  // 저장된 카드의 후속 수정·발송·템플릿 변경도 패널 없이 전송한다.
  a.state.gongmunDraft.consult.draft.subject = '수정';
  a.state.gongmunMail[id].sent.push('s2');
  a.state.gongmunMailTemplates.consult.subject = '재검토';
  save({gongmunMail:{newValue:a.state.gongmunMail}},'local');
  await fire();
  await $('gmCardCloudRun').onclick();
  assert.equal(b.state.gongmunDraft.consult.draft.subject,'수정');
  assert.deepEqual(b.state.gongmunMail[id].sent,['s1','s2']);
  assert.equal(b.state.gongmunMailTemplates.consult.subject,'재검토');

  // 메일만 저장하는 동안 다른 PC에서 바꾼 자문과 템플릿은 워커가 덮거나 받은 것으로 표시하지 않는다.
  b.state.gongmunDraft.consult.draft.subject = 'OneDrive 수정';
  b.state.gongmunMailTemplates.consult.subject = 'OneDrive 제목';
  await $('personalRun').onclick();
  const before = structuredClone(a.state[CLOUD_CHECKPOINT]);
  a.state.mailtrackBook.items[0].note = '수신 확인';
  save({mailtrackBook:{newValue:a.state.mailtrackBook}},'local');
  await fire();
  assert.deepEqual(a.state[CLOUD_CHECKPOINT].base[key],before.base[key]);
  assert.deepEqual(a.state[CLOUD_CHECKPOINT].templates,before.templates);
  assert.equal(a.state[CLOUD_CHECKPOINT].base['mail:m'].value.note,'수신 확인');
  assert.equal(a.state.gongmunDraft.consult.draft.subject,'수정');
  assert.equal(a.state.gongmunMailTemplates.consult.subject,'재검토');

  // 같은 카드와 템플릿을 여기서 이어 쓰면 패널이 닫혀 있어도 새 입력을 저장한다.
  a.state.gongmunDraft.consult.draft.subject = '마지막 수정';
  a.state.gongmunMailTemplates.consult.subject = '마지막 제목';
  save({gongmunDraft:{newValue:a.state.gongmunDraft}},'local');
  await fire();
  assert.notDeepEqual(a.state[CLOUD_CHECKPOINT].base[key],before.base[key]);
  assert.notDeepEqual(a.state[CLOUD_CHECKPOINT].templates,before.templates);
  await $('gmCardCloudRun').onclick();
  assert.equal(b.state.gongmunDraft.consult.draft.subject,'마지막 수정');
  assert.equal(b.state.gongmunMailTemplates.consult.subject,'마지막 제목');
  assert.doesNotMatch($('gmCardCloudStatus').textContent,/수정본|선택|Plus/);

  // 패널에서 양쪽 변경을 처음 발견해도 질문 없이 저장하고 기본값으로 되돌린 템플릿까지 전파한다.
  a.state.gongmunDraft.consult.draft.subject = '이전 제목';
  a.state.gongmunMailTemplates.consult.subject = '이전 틀';
  await a.run({files:withoutMailFiles(a.files),merge:mergeMail});
  b.state.gongmunDraft.consult.draft.subject = '최종 제목';
  delete b.state.gongmunMailTemplates.consult;
  await $('personalRun').onclick();
  assert.match($('personalStatus').textContent,/보냄 2건 · 받음 0건/);
  const result = await a.run({files:withoutMailFiles(a.files),merge:mergeMail});
  assert.deepEqual([result.pushed,result.pulled,result.conflicts],[0,2,[]]);
  assert.equal(a.state.gongmunDraft.consult.draft.subject,'최종 제목');
  assert.deepEqual(a.state.gongmunMailTemplates,{});
  await $('gmCardCloudRun').onclick();
  assert.match($('gmCardCloudStatus').textContent,/변경 없음/);
});

test('메일은 확인·수신·분석 결과와 넣은 파일만 나누고 본문·첨부는 올리지도 지우지도 않는다. 카드 파일은 나눈다', async () => {
  const d = drive(), a = pc(d), b = pc(d);
  const run = (x, o) => { const c = createCloudStore({ sp: d.sp, api: {}, now: () => d.site.now });
    return syncPersonal({ files: withoutMailFiles(x.files), storage: x.storage, send: c.send, full: true, stateKey: CLOUD_CHECKPOINT, merge: mergeMail, ...o }); };
  const secret = 'SECRET-BODY-'.repeat(5);
  const row = (id, bytes) => ({ itemId: 'm', messageId: 'r1', attachmentId: id, bytes: new Uint8Array(bytes) });
  a.state.mailtrackBook.items = [mail([reply('r1', 'a', accepted(2, true))], { review: { people: [{ address: 'a@x.org', stamp: 's', checkedAt: at(3), checks: [{ state: 'received' }] }] } })];
  await a.files.replace('mail', 'm', { bodies: [{ itemId: 'm', messageId: 'r1', content: secret }], files: [row('fr1', [1, 2, 3]), row('link:x', [9])] });
  a.state.gongmunDraft.consult = { card: { id: 'consult', no: 1 }, draft: { subject: '자문' }, hasFiles: true };
  await a.files.replace('card', 'consult', { kind: 'consult', files: [{ name: '의견서.docx', dataUrl: 'data:;base64,AAAA' }] });
  await run(a);
  const up = [...d.site.files].filter(([p]) => p.includes('/chunks/')).map(([, f]) => Buffer.from(f.text, 'base64').toString('utf8')).join('\n');
  assert.ok(!up.includes(secret.slice(0, 20)), '본문은 올라가지 않는다');

  await run(b);
  const got = b.state.mailtrackBook.items[0];
  assert.equal(got.replies[0].review, 'accepted');
  assert.equal(got.replies[0].judge.decision, 'accepted');
  assert.equal(got.consult.review.people[0].checks[0].state, 'received');
  assert.equal((await b.files.read('card', 'consult')).files[0].name, '의견서.docx');
  const vault = await b.files.read('mail', 'm');
  assert.deepEqual([vault.bodies.length, vault.files.map(f => f.attachmentId)], [0, ['link:x']]);

  // 이 PC가 따로 받아 둔 것은 다음 맞춤에도 남고, 완료하면 양쪽에서 지운다
  await b.files.replace('mail', 'm', { bodies: [{ itemId: 'm', messageId: 'r1', content: secret }], files: [row('fr1', [1, 2, 3]), row('link:x', [9])] });
  a.state.mailtrackBook.items[0].note = '메모';
  await run(a);
  await run(b);
  assert.equal(b.state.mailtrackBook.items[0].note, '메모');
  assert.equal((await b.files.read('mail', 'm')).files.length, 2);
  a.state.mailtrackBook.items[0] = normalizeItem({ ...a.state.mailtrackBook.items[0], closed: true, cleanedAt: at(9) });
  await a.files.replace('mail', 'm', { bodies: [], files: [] });
  await run(a);
  await run(b);
  assert.deepEqual(await b.files.read('mail', 'm'), { bodies: [], files: [] });
});

test('두 PC가 같은 메일을 따로 받고 확인해도 묻지 않고 합치며 몇 번을 돌아도 가라앉는다', async () => {
  const d = drive(), a = pc(d), b = pc(d);
  const run = x => { const c = createCloudStore({ sp: d.sp, api: {}, now: () => d.site.now });
    return syncPersonal({ files: withoutMailFiles(x.files), storage: x.storage, send: c.send, full: true, stateKey: CLOUD_CHECKPOINT, merge: mergeMail }); };
  a.state.mailtrackBook.items = [mail()];
  await run(a);
  await run(b);
  a.state.mailtrackBook.items = [mail([reply('r1', 'a', accepted(2, true))])];
  b.state.mailtrackBook.items = [mail([reply('r1', 'a', accepted(3, true)), reply('r2', 'b', accepted(4))])];
  await run(a);
  const r = await run(b);
  assert.deepEqual(r.conflicts, []);
  await run(a);
  assert.deepEqual(a.state.mailtrackBook.items, b.state.mailtrackBook.items);
  assert.deepEqual(a.state.mailtrackBook.items[0].expect.map(e => e.state), ['done', 'done']);
  assert.deepEqual([(await run(a)).pushed, (await run(b)).pushed, (await run(a)).pulled], [0, 0, 0]);
  assert.equal(projectSources(b.state).items.length, 0);
});

test('같은 PC의 두 프로필이 같은 메일에서 다른 회신을 받아도 합치고 본문·첨부를 모두 지킨다', async () => {
  const d = drive(), a = pc(d), b = pc(d);
  const run = x => { const c = createCloudStore({ sp: d.sp, api: {}, now: () => d.site.now });
    return syncPersonal({ files: x.files, storage: x.storage, send: c.send, full: true, merge: mergeMail }); };
  a.state.mailtrackBook.items = [mail()];
  await run(a);
  await run(b);
  // 합치기 전에 만든 기준점에는 마지막 기록이 없다
  for (const x of [a, b]) for (const v of Object.values(x.state.personalSyncState.base)) delete v.value;
  for (const [x, id, key] of [[a, 'r1', 'a'], [b, 'r2', 'b']]) {
    x.state.mailtrackBook.items = [mail([reply(id, key, accepted(2, true))])];
    await x.files.replace('mail', 'm', { bodies: [{ itemId: 'm', messageId: id, content: id }], files: [{ itemId: 'm', messageId: id, attachmentId: 'f' + id, bytes: new Uint8Array([1]) }] });
  }
  await run(a);
  assert.deepEqual((await run(b)).conflicts, []);
  await run(a);
  for (const x of [a, b]) {
    assert.deepEqual(x.state.mailtrackBook.items[0].replies.map(r => r.id).sort(), ['r1', 'r2']);
    const v = await x.files.read('mail', 'm');
    assert.deepEqual([v.bodies.length, v.files.length], [2, 2]);
  }
  assert.equal((await run(b)).pushed, 0);
});

test('합치기 — 사람의 결정이 Claude보다 앞서고, 확인을 푼 것과 제외도 지킨다', () => {
  const base = mail([reply('r1', 'a')], { confirms: [{ address: 'a@x.org', stamp: 's', at: at(1) }] });
  const no = mail([reply('r1', 'a', { review: 'rejected', counted: false, reviewedAt: at(2) })], { confirms: [{ address: 'a@x.org', stamp: 's', at: at(1) }] });
  const yes = mail([reply('r1', 'a', accepted(5, true))]);
  for (const [x, y] of [[no, yes], [yes, no]]) {
    const m = mergeMail(base, x, y);
    assert.equal(m.replies[0].review, 'rejected');
    assert.equal(m.expect[0].state, 'open', '받을 곳도 그 결정을 따른다');
    assert.equal(m.consult.confirms, undefined, '한쪽에서 푼 확인은 풀린다');
  }
  const off = normalizeItem({ ...base, expect: base.expect.map(e => (e.key === 'b' ? { ...e, state: 'excluded' } : e)) });
  assert.equal(mergeMail(base, off, yes).expect[1].state, 'excluded');
  assert.equal(mergeMail(base, yes, off).expect[1].state, 'excluded');
});
