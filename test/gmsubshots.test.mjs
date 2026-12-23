// 구독 품의의 요금제 화면(src/gmsubshots.js)과 주소 찍기(src/urlcap.js) — 2026-12-23 사용자 지정: "기본적으로 플랜에 대한 캡쳐를 가지고 있어야지" · "사용자가 주던가" ·
// "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지". 기본 요금제 화면(레시피 captures — 확장 폴더의 그림)이 정말 있는지, 받은 것이 기본을 덮는지, 버리면 돌아오는지,
// 사용자가 준 글을 주소·파일 경로·서비스 이름으로 가리는지, 주소를 뒤 탭에 열어 찍고 닫는지를 본다. 보관함·브라우저는 흉내 — 어디에도 보내지 않는다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_SHOTS, DEFAULT_PLANS, servicesOf, servicesIn, serviceKey } from '../src/gmsubscribe.js';
import { createShotStore, shotFiles, shotFileName, shotType, SHOT_PART, SHOT_MAX_FILES } from '../src/gmsubshots.js';
import { urlOf, isLocalPath, sourceKind, captureUrl, allowSites } from '../src/urlcap.js';
import { RECIPE } from '../src/gmrecipe.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0;
const t = (name, fn) => { fn(); pass++; console.log('  ok  ' + name); };
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };
const png = (n) => ({ name: `shot${n}.png`, type: 'image/png', size: 10 + n, dataUrl: `data:image/png;base64,AAA${n}` });
const memory = () => { const m = new Map(); return { get: async (k) => m.get(k), set: async (k, v) => { m.set(k, JSON.parse(JSON.stringify(v))); }, delete: async (k) => { m.delete(k); }, m }; };

console.log('기본 요금제 화면(레시피)');
t('기본 요금표의 서비스마다 요금제 화면이 있고 그림 파일이 확장 폴더에 있다', () => {
  assert.deepEqual(DEFAULT_SHOTS.map((s) => s.service), servicesOf(DEFAULT_PLANS).map((s) => s.service));
  for (const s of DEFAULT_SHOTS) {
    assert.match(s.url, /^https:\/\//, `${s.service} 의 요금제 주소`);
    assert.match(s.taken, /^\d{4}-\d{2}-\d{2}$/);
    for (const f of s.files) {
      const bytes = fs.readFileSync(path.join(ROOT, f));
      assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG', `${f} 는 PNG`);
      assert.ok(bytes.length > 10_000 && bytes.length < 2_000_000, `${f} 의 크기`);
    }
  }
});
t("첨부 목록의 종류 '구독 요금제(플랜)'이 구매 갈래에 있다(2026-12-23 사용자 지정: \"첨부파일 이름도 이렇게 바꿔줘\" — 전에는 '요금제 화면')", () => {
  assert.equal(RECIPE.purposes.purchase.attach.parts[SHOT_PART], '구독 요금제(플랜)');
});
t('구독 줄의 서비스 — 이름이 있는 것만, 겹친 것은 한 번', () => {
  assert.deepEqual(servicesIn([{ service: 'Claude', plan: 'Pro' }, { service: ' claude ', plan: 'Max' }, { plan: 'x' }, { service: 'ChatGPT' }]), ['Claude', 'ChatGPT']);
  assert.equal(serviceKey('  Google   AI '), 'google ai');
});

console.log('요금제 화면 보관함');
t('파일 이름은 서비스·날짜로 다시 붙고 그림·PDF 만 한도 안에서 둔다', () => {
  assert.equal(shotFileName('Google AI', '2026-12-23', 1, 1), '요금제_GoogleAI_2026-12-23.png');
  assert.equal(shotFileName('ChatGPT', '2026-12-23', 2, 2, 'pdf'), '요금제_ChatGPT_2026-12-23_2.pdf');
  const got = shotFiles('Spark', [png(1), { name: 'a.docx', type: 'application/msword', dataUrl: 'data:x' }, { name: 'b.pdf', type: '', size: 3, dataUrl: 'data:application/pdf;base64,BB' }, { ...png(2), size: 99_000_000 }], '2026-12-23');
  assert.deepEqual(got.map((f) => `${f.name}|${f.type}`), ['요금제_Spark_2026-12-23_1.png|image/png', '요금제_Spark_2026-12-23_2.pdf|application/pdf']);
  assert.equal(shotFiles('Spark', Array.from({ length: 20 }, (_, i) => png(i))).length, SHOT_MAX_FILES);
  assert.equal(shotType({ name: 'x.JPG' }), 'image/jpeg');
  assert.equal(shotType({ name: 'x.txt' }), '');
});
await ta('기본 화면은 확장 폴더의 그림을 읽어 주고(서비스마다 한 번), 없는 서비스는 null 이다', async () => {
  const loaded = [];
  const store = createShotStore({ backend: memory(), load: async (p) => { loaded.push(p); return { type: 'image/png', size: 5, dataUrl: `data:image/png;base64,${p.split('/').pop()}` }; } });
  const gpt = await store.get('chatgpt');
  assert.equal(gpt.origin, 'default');
  assert.equal(gpt.at, '2026-12-23');
  assert.deepEqual(gpt.files.map((f) => f.name), ['요금제_ChatGPT_2026-12-23_1.png', '요금제_ChatGPT_2026-12-23_2.png']);
  await store.get('ChatGPT');
  assert.equal(loaded.length, 2, '두 번째는 읽어 둔 것을 쓴다');
  assert.equal(await store.get('Spark'), null);
  assert.equal(store.spec('Claude').url, 'https://claude.com/pricing');
});
await ta('받은 것이 기본을 덮고, 버리면 기본으로 돌아온다 — 그림을 못 읽어도 던지지 않는다', async () => {
  const backend = memory();
  const store = createShotStore({ backend, load: async () => ({ type: 'image/png', size: 5, dataUrl: 'data:image/png;base64,DEF' }) });
  assert.equal(await store.put('Claude', { files: [], at: '2027-01-02' }), false, '둘 것이 없으면 두지 않는다');
  assert.equal(await store.put('Claude', { files: [png(1)], url: 'https://claude.com/pricing', source: '웹페이지', at: '2027-01-02' }), true);
  const got = await store.get('claude');
  assert.deepEqual([got.origin, got.source, got.at, got.files[0].name, got.files[0].dataUrl], ['saved', '웹페이지', '2027-01-02', '요금제_Claude_2027-01-02.png', png(1).dataUrl]);
  await store.remove('CLAUDE');
  assert.equal((await store.get('Claude')).origin, 'default');
  await store.put('Spark', { files: [png(2)], source: '조사', at: '2027-01-02' });
  assert.equal((await store.get('spark')).files.length, 1);
  const broken = createShotStore({ backend: { get: async () => { throw new Error('no idb'); } }, load: async () => { throw new Error('offline'); } });
  assert.equal(await broken.get('Claude'), null);
});

console.log('주소·파일 경로 가리기');
t('웹 주소 — https 를 붙여 주고, 문장이나 파일 이름은 주소가 아니다', () => {
  assert.equal(urlOf('https://claude.com/pricing'), 'https://claude.com/pricing');
  assert.equal(urlOf(' claude.com/pricing '), 'https://claude.com/pricing');
  assert.equal(urlOf('www.perplexity.ai'), 'https://www.perplexity.ai');
  for (const no of ['spark', 'Claude Max', 'plan.pdf', 'capture.png', '', 'https://']) assert.equal(urlOf(no), '', no);
});
t('내 PC 의 파일 경로 — 드라이브·공유 폴더·file:///·~·%USERPROFILE%, 따옴표가 붙어도', () => {
  for (const yes of ['C:\\Users\\me\\plan.pdf', '"C:\\Users\\me\\LLM 서비스 구독 플랜.pdf"', 'e:/dev/x.png', '\\\\server\\share\\a.png', 'file:///C:/a/b.pdf', '~/Downloads/a.png', '%USERPROFILE%\\Documents\\a.pdf']) assert.ok(isLocalPath(yes), yes);
  for (const no of ['spark', 'https://a.com/b', 'claude.com/pricing', 'C: 드라이브']) assert.ok(!isLocalPath(no), no);
  assert.deepEqual(['', 'spark', 'Perplexity Pro', 'chatgpt.com/pricing', 'C:\\a\\b.pdf'].map(sourceKind), ['', 'name', 'name', 'url', 'path']);
});

console.log('주소를 찍는다');
await ta('뒤 탭에 열어 다 읽히면 찍고, 끝나면(실패해도) 탭을 닫는다', async () => {
  globalThis.FileReader = class { readAsDataURL(file) { this.result = `data:${file.type};base64,${file.name}`; queueMicrotask(() => this.onload()); } };
  const calls = [];
  let reads = 0;
  const api = {
    windows: { getCurrent: async () => ({ id: 7 }) },
    tabs: {
      create: async (opts) => { calls.push(['create', opts]); return { id: 42 }; },
      get: async (id) => ({ id, windowId: 7, status: ++reads < 3 ? 'loading' : 'complete', url: 'https://spark.example/pricing', title: 'Spark 요금제' }),
      remove: async (id) => { calls.push(['remove', id]); },
    },
  };
  const capture = async (tabs, opts) => {
    calls.push(['capture', tabs[0], opts.today]);
    return { pages: [{ files: [{ name: '화면캡처_spark.example_2026-12-23_1.png', type: 'image/png', size: 9 }], text: 'Pro $20', title: 'Spark 요금제', url: tabs[0].url }], failed: [] };
  };
  const got = await captureUrl('https://spark.example/pricing', { api, capture, today: '2026-12-23', wait: async () => {}, settleMs: 0 });
  assert.deepEqual(calls[0], ['create', { url: 'https://spark.example/pricing', active: false, windowId: 7 }]);
  assert.deepEqual(calls[1], ['capture', { id: 42, url: 'https://spark.example/pricing', title: 'Spark 요금제', windowId: 7 }, '2026-12-23']);
  assert.deepEqual(calls[2], ['remove', 42]);
  assert.deepEqual(got.files, [{ name: '화면캡처_spark.example_2026-12-23_1.png', type: 'image/png', size: 9, dataUrl: 'data:image/png;base64,화면캡처_spark.example_2026-12-23_1.png' }]);
  assert.equal(got.text, 'Pro $20');
  calls.length = 0;
  await assert.rejects(captureUrl('https://spark.example/pricing', { api, capture: async () => { throw new Error('이 화면에는 스크립트를 넣을 수 없습니다'); }, wait: async () => {}, settleMs: 0 }), /스크립트/);
  assert.deepEqual(calls.at(-1), ['remove', 42], '못 찍어도 탭은 닫는다');
  await assert.rejects(captureUrl('chrome://extensions', { api, capture }), /웹 주소/);
  await assert.rejects(captureUrl('https://a.com/plan.pdf', { api, capture }), /PDF 주소/);
});
await ta('사이트 접근 권한 — 있으면 묻지 않고, 없으면 묻는다(거절이면 거짓)', async () => {
  const asked = [];
  const perms = (has, grant) => ({ permissions: { contains: async () => has, request: async (p) => { asked.push(p); return grant; } } });
  assert.equal(await allowSites(perms(true, false)), true);
  assert.equal(asked.length, 0);
  assert.equal(await allowSites(perms(false, true)), true);
  assert.equal(await allowSites(perms(false, false)), false);
  assert.deepEqual(asked[0], { origins: ['<all_urls>'] });
  assert.equal(await allowSites({}), true, '권한 API 가 없으면(검사) 그대로 둔다');
});

console.log(`\n${pass}건 통과`);
