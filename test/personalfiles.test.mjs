import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { idbBackend as cardBackend } from '../src/evidence.js';
import { createVault, idbBackend as mailBackend } from '../mailtrack/store/vault.js';
import { createPersonalFiles } from '../src/personalfiles.js';

const card = (kind) => ({
  kind, cut: null,
  files: [{ name: '자료.pdf', dataUrl: 'data:application/pdf;base64,AQIB', mailPdfs: [{ path: '', dataUrl: 'data:application/pdf;base64,AQ==' }] }],
});
const empty = { bodies: [], files: [] };
const body = { itemId: 'M', messageId: 'a', content: '새 본문', savedAt: 4 };
const file = { itemId: 'M', messageId: 'a', attachmentId: 'b', bytes: Uint8Array.of(0, 128, 255), savedAt: 5 };

function setup() {
  const idb = new IDBFactory();
  const cards = cardBackend({ idb, name: 'krsGongmunFiles', store: 'files' });
  const backend = mailBackend({ idb });
  const vault = createVault(backend);
  return { idb, cards, backend, vault, personal: createPersonalFiles({ idb }) };
}

test('자문 원본과 경량본은 카드별로 읽고 복원한다. null은 그 카드 파일만 지운다', async () => {
  const { cards, personal } = setup();
  await cards.set('consult', card('consult'));
  await cards.set('edu', card('edu'));
  assert.deepEqual(await personal.read('card', 'consult'), card('consult'));
  assert.equal(await personal.read('card', 'consult:c-2'), null);
  await personal.replace('card', 'consult:c-2', card('consult:c-2'));
  await personal.replace('card', 'consult', null);
  assert.equal(await cards.get('consult'), undefined);
  assert.deepEqual(await cards.get('consult:c-2'), card('consult:c-2'));
  assert.deepEqual(await cards.get('edu'), card('edu'));
});

test('메일 보관함은 해당 항목만 키순으로 읽고, 본문과 첨부를 교체하거나 함께 비운다', async () => {
  const { vault, personal, cards } = setup();
  await cards.set('consult', card('consult'));
  const z = await vault.putBody({ ...body, messageId: 'z', savedAt: 1 });
  const a = await vault.putBody(body);
  const b = await vault.putFile(file);
  const c = await vault.putFile({ ...file, attachmentId: 'c', savedAt: 1 });
  const other = await vault.putFile({ ...file, itemId: 'M2' });
  assert.deepEqual(await personal.read('mail', 'M'), { bodies: [a, z], files: [b, c] });
  const next = { bodies: [{ ...a, content: '수정' }], files: [{ ...b, bytes: Uint8Array.of(42) }] };
  await personal.replace('mail', 'M', next);
  assert.deepEqual(await vault.bodies('M'), next.bodies);
  assert.deepEqual(await vault.files('M'), next.files);
  await personal.replace('mail', 'M', empty);
  assert.deepEqual(await personal.read('mail', 'M'), empty);
  assert.deepEqual(await vault.files('M2'), [other]);
  assert.deepEqual(await cards.get('consult'), card('consult'));
});

test('잘못된 카드·메일 ID, 다른 항목의 레코드, 빠지거나 겹치는 키는 복원을 거부하고 기존 내용을 지킨다', async () => {
  const { personal, vault, cards } = setup();
  await cards.set('consult', card('consult'));
  const before = await vault.putBody({ ...body, content: '기존' });
  for (const [kind, id] of [['card', 'edu'], ['card', 'consult:'], ['mail', ''], ['mail', 'M\x01a'], ['other', 'M']]) {
    await assert.rejects(personal.read(kind, id));
    await assert.rejects(personal.replace(kind, id, kind === 'card' ? null : empty));
  }
  for (const bad of [card('consult:other'), {}, { kind: 'consult', files: [null] }, undefined]) {
    await assert.rejects(personal.replace('card', 'consult', bad));
  }
  for (const bad of [
    null, { bodies: [] }, { bodies: [body, body], files: [] },
    { bodies: [{ ...body, itemId: 'M2' }], files: [] },
    { bodies: [body], files: [{ ...file, itemId: 'M2' }] },
    { bodies: [body], files: [{ ...file, messageId: 'a\x01b' }] },
    { bodies: [body], files: [{ ...file, attachmentId: '' }] },
    { bodies: [body], files: [{ ...file, bytes: {} }] },
  ]) await assert.rejects(personal.replace('mail', 'M', bad));
  assert.deepEqual(await vault.bodies('M'), [before]);
  assert.deepEqual(await vault.bodies('M2'), []);
  assert.deepEqual(await vault.files('M2'), []);
  assert.deepEqual(await cards.get('consult'), card('consult'));
});

test('첨부 저장 도중 오류가 나면 같은 항목의 본문과 기존 첨부도 롤백한다', async () => {
  const { personal, vault } = setup();
  const prev = await vault.putBody({ ...body, content: '기존' });
  const old = await vault.putFile({ ...file, attachmentId: 'old' });
  await assert.rejects(personal.replace('mail', 'M', { bodies: [body], files: [{ ...file, invalid: () => {} }] }));
  assert.deepEqual(await vault.bodies('M'), [prev]);
  assert.deepEqual(await vault.files('M'), [old]);
});

test('DB 열기 실패는 빈 카드나 빈 메일로 보지 않는다', async () => {
  const { idb, personal } = setup();
  for (const name of ['krsGongmunFiles', 'krsMailtrack']) {
    await new Promise((resolve, reject) => {
      // 코드가 아는 것보다 새 판(다른 프로필이 먼저 올린 DB) — 메일 금고가 2판이 된 뒤(c1e0d0b)에도 더 새 판이어야 한다.
      const req = idb.open(name, 99);
      req.onsuccess = () => { req.result.close(); resolve(); };
      req.onerror = () => reject(req.error);
    });
  }
  await assert.rejects(personal.read('mail', 'M'), { name: 'VersionError' });
  await assert.rejects(personal.read('card', 'consult'), { name: 'VersionError' });
});

test('첨부 인덱스가 깨졌어도 실패한 복원에서 본문만 바뀌지 않는다', async () => {
  const { idb, vault, personal } = setup();
  await new Promise((resolve, reject) => {
    const req = idb.open('krsMailtrack', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('bodies').createIndex('itemId', 'itemId');
      req.result.createObjectStore('files');
    };
    req.onsuccess = () => { req.result.close(); resolve(); };
    req.onerror = () => reject(req.error);
  });
  const prev = await vault.putBody({ ...body, content: '기존' });
  await assert.rejects(personal.read('mail', 'M'));
  await assert.rejects(personal.replace('mail', 'M', empty));
  assert.deepEqual(await vault.getBody('M', 'a'), prev);
});
