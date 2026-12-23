// 메일 탭 자문 서류 송부의 바깥 쪽(src/consultsend.js) — 자문 카드 → 과제 → 행정 담당 → 사내 ID 를 하나로 정할 때만 저절로, 아니면 까닭(2026-12-19).
// 저장소·받는 사람 찾기·Teams 는 가짜. 실제로 보내지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { PDFDocument } from '../vendor/pdf-lib.esm.min.js';
import { createMailPanel } from '../mailtrack/index.js';
import { consultPeople } from '../mailtrack/consult.js';
import { normalizeBook } from '../mailtrack/model.js';
import { createVault, memoryBackend } from '../mailtrack/store/vault.js';
import { createMcpFake } from '../mailtrack/test/fixtures/mcpfake.mjs';
import { buildPdf } from '../src/pdf.js';
import { readZip } from '../src/zip.js';
import { createDispatcher } from '../actions/dispatch.js';
import { registerMail } from '../actions/runners/mail.js';
import { createConsultSend, consultSendLines, docsLine, projectLabel } from '../src/consultsend.js';

const BOOK = { rndBook: { projects: [
  { id: 'p1', name: '전기차 해상운송 화재예방', alias: 'SOC', support: [{ name: '박보조', role: '연구 보조' }, { name: '홍길동', role: '행정 담당' }] },
  { id: 'p2', name: '빈 과제', alias: '', support: [] },
  { id: 'p3', name: '지원 과제', alias: '지원', support: [{ name: '박보조', role: '연구지원' }] },
] } };
const CARD = { count: 1, name: '선적 전 점검 외 3건', project: '전기차 해상운송 화재예방', docs: { before: { at: '2026-12-10', docNo: 'D-1', by: 'user' }, after: { at: '2026-12-19', docNo: '', by: 'panel' } } };
const make = ({ card = CARD, hits = [{ id: 'hgd', name: '홍길동', title: '선임', dept: '총무팀' }], suggestFail = null } = {}) => createConsultSend({
  actions: null, cardOf: async () => card, storage: async () => structuredClone(BOOK),
  suggest: async () => { if (suggestFail) throw new Error(suggestFail); return hits; }, teams: async () => ({ up: false, canSendFile: false }),
});

test('docsLine·projectLabel·consultSendLines — 공문 기록 한 줄(자문 전·후), 과제는 [별칭] 이름, 빈 칸의 줄은 뺀다', () => {
  assert.equal(docsLine(CARD.docs), '자문 전 공문 D-1(2026-12-10) · 자문 후 공문(2026-12-19)');
  assert.equal(docsLine(null), '');
  assert.equal(docsLine({ after: { at: '', docNo: 'KRS-7' } }), '자문 후 공문 KRS-7');
  assert.equal(projectLabel({ name: '과제', alias: 'SOC' }), '[SOC] 과제');
  assert.equal(projectLabel({ name: 'SOC', alias: 'soc' }), 'SOC');
  assert.deepEqual(consultSendLines({ who: '이(가)', subject: '자문', file: 'a.zip' }), ['자문: 자문', '위원: 이(가)', '첨부: a.zip', '신분증·통장 사본 등 개인정보가 들어 있습니다 — 업무에만 쓰고 보관에 유의해 주세요.']);
});

test('plan — 카드가 하나이고 과제의 행정 담당(맡은 일에 행정)이 사내에서 꼭 한 사람이면 그 사람, 공문 기록 줄과 과제 이름', async () => {
  const p = await make().plan({ assignments: [{ address: 'a@x.kr', topics: ['t'] }] });
  assert.deepEqual([p.card, p.project, p.docs, p.admin, p.to?.id, p.why], [
    { name: '선적 전 점검 외 3건', project: '전기차 해상운송 화재예방' }, '[SOC] 전기차 해상운송 화재예방', '자문 전 공문 D-1(2026-12-10) · 자문 후 공문(2026-12-19)',
    { name: '홍길동', role: '행정 담당' }, 'hgd', '']);
});

test('plan — 하나로 정하지 못하면 받는 사람 없이 까닭: 카드 없음·여럿, 과제 없음, 행정지원 없음, 동명이인, 찾기 실패', async () => {
  const why = async (o) => { const p = await make(o).plan({ assignments: [] }); assert.equal(p.to, null); return p.why; };
  assert.match(await why({ card: { count: 0 } }), /자문 카드를 찾지 못했습니다/);
  assert.match(await why({ card: { count: 2 } }), /자문 카드가 2장/);
  assert.match(await why({ card: { ...CARD, project: '없는 과제' } }), /R&D 탭에서 과제 '없는 과제' 를 찾지 못했습니다/);
  assert.match(await why({ card: { ...CARD, project: '' } }), /자문 카드에 과제가 없습니다/);
  assert.match(await why({ card: { ...CARD, project: '빈 과제' } }), /R&D › 빈 과제 › 참여인력에 등록된 행정지원이 없습니다/);
  assert.match(await why({ card: { ...CARD, project: '지원 과제' } }), /R&D › 지원 › 참여인력의 행정지원 1명.*맡은 일/);
  assert.match(await why({ hits: [{ id: 'a', name: '홍길동' }, { id: 'b', name: '홍길동' }] }), /같은 사람이 2명/);
  assert.match(await why({ hits: [] }), /사내에서 찾지 못했습니다/);
  assert.match(await why({ suggestFail: '로그인이 필요합니다' }), /사내 ID 를 찾지 못했습니다 — 로그인이 필요합니다/);
});

test('지출 요청 초안에는 과제와 해당 위원, 원문 공문번호만 쓴다. 조회 ID는 넣지 않는다', async () => {
  const sender = make();
  const plan = await sender.plan({ assignments: [] });
  assert.deepEqual(sender.draft({ who: '이가상(가상대)', plan }), {
    messageTitle: '[SOC] 자문비 지출 요청',
    messageBody: '공문 D-1에 따라 이가상 위원의 자문비 지출을 요청드립니다.\n증빙 서류를 첨부합니다.',
  });
  const other = await make({ card: { ...CARD, project: '빈 과제', docs: { before: { docNo: 'TEST-2031-000001' } } } }).plan({ assignments: [] });
  assert.deepEqual(sender.draft({ who: '김가상', plan: other }), {
    messageTitle: '[빈 과제] 자문비 지출 요청',
    messageBody: '김가상 위원의 자문비 지출을 요청드립니다.\n증빙 서류를 첨부합니다.',
  });
});

test('같은 묶음의 카드를 한 번 대조하고 공문 참조자와 부서까지 맞는 사내 ID를 후보로만 둔다', async () => {
  const names = ['이가상', '김가상'];
  const assignments = names.map((name, i) => ({ address: i + '@example.org', topics: [name + ' 안건'] }));
  const reference = { name: '가상인', dept: '연구지원팀' };
  const lookups = new Map();
  let checks = 0, searches = 0;
  const sender = createConsultSend({
    cardOf: async () => ({ ...CARD, project: '빈 과제', docs: null, names, assignments }),
    storage: async () => structuredClone(BOOK),
    prior: async (request) => {
      checks++;
      assert.deepEqual(request.assignments, assignments);
      assert.deepEqual(request.names, names);
      return { docNo: 'TEST100-4-2031', at: '2031-01-01', reference };
    },
    suggest: async name => {
      searches++;
      return [{ id: 'one', name, dept: '다른팀' }, { id: 'two', name, dept: '연구지원팀' }];
    },
  });
  for (const a of assignments) {
    const plan = await sender.plan({ assignments: [a], sentAt: '2031-01-03T01:00:00Z', lookups });
    assert.equal(plan.to, null);
    assert.deepEqual(plan.candidate, reference);
    assert.deepEqual(plan.hits.map(h => h.id), ['two']);
    assert.match(plan.why, /참조자/);
    assert.equal(plan.docs, '자문 전 공문 TEST100-4-2031(2031-01-01)');
    assert.match(sender.draft({ who: names[0], plan }).messageBody, /^공문 TEST100-4-2031에 따라/);
  }
  assert.deepEqual([checks, searches], [1, 1]);
});

test('way — Teams MCP 가 닿지 않으면 쪽지와 그 까닭', async () => {
  assert.deepEqual(await make().way(), { channel: 'memo', teams: false, why: 'Teams MCP 가 연결돼 있지 않습니다' });
});

function sending() {
  const calls = [];
  const actions = registerMail(createDispatcher(), {
    memoSend: async (m) => calls.push(m),
    teamsSendFile: async (m) => calls.push(m),
  });
  const input = {
    who: '이가상(가상대학교)', subject: CARD.name, project: CARD.project, docs: docsLine(CARD.docs),
    to: { id: 'hgd', name: '홍길동' }, channel: 'memo', file: '자문서류_이가상_가상대.zip', state: '전원 필수 서류 수신 · 자동 송부',
  };
  const file = { name: input.file, bytes: new Uint8Array([80, 75, 3, 4]) };
  return { actions, calls, input, file, sender: createConsultSend({ actions, today: () => '2026-12-23' }) };
}

test('자동 송부를 켜면 확인한 기록만 남긴다. 나중에 다시 읽은 기록 그대로 보내고 승인이나 입력을 새로 만들지 않는다', async () => {
  const { actions, calls, input, file, sender } = sending();
  const approval = JSON.parse(JSON.stringify(sender.approve(input)));
  assert.equal(approval.confirmed, approval.record.hash);
  assert.equal(approval.record.preset.today, '2026-12-23');
  assert.equal(calls.length, 0);
  input.to.id = 'other';
  actions.build = () => assert.fail('자동 송부 때 기록을 새로 지으면 안 됩니다');
  const later = createConsultSend({ actions, today: () => assert.fail('승인한 날을 바꾸면 안 됩니다') });
  const stages = [];
  const result = await later.sendApproved({ approval, file, onStage: (s) => stages.push(s) });
  assert.deepEqual(result, { ok: true, channel: 'memo', to: 'hgd', file: file.name, size: 4 });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].to, ['hgd']);
  assert.deepEqual(calls[0].lines, consultSendLines({ ...input, to: { id: 'hgd', name: '홍길동' } }));
  assert.equal(stages.length, 1);
});

test('자동 송부는 다른 행위·수동 송부·확인 누락·승인 뒤 바뀐 기록이나 ZIP을 실행하지 않는다', async () => {
  const { actions, calls, input, file, sender } = sending();
  const manual = { ...input, state: '서류 5/5 · 확인함' };
  assert.throws(() => sender.approve(manual), /자동 송부/);
  assert.throws(() => sender.approve({ ...input, count: 2 }), /파일 수/);
  assert.throws(() => sender.approve({ ...input, to: {} }), /행위 mail\.handoff/);
  const approval = sender.approve(input);
  const { record, confirmed } = approval;
  const attempt = (saved) => sender.sendApproved({ approval: saved, file });
  await assert.rejects(attempt(null), /자동 송부/);
  await assert.rejects(attempt({ confirmed, record: { ...record, action: 'trip.send' } }), /자동 송부/);
  await assert.rejects(attempt({ confirmed, record: { ...record, by: 'llm' } }), /자동 송부/);
  const other = actions.build('mail.handoff', { input: manual, preset: record.preset }).record;
  await assert.rejects(attempt({ record: other, confirmed: other.hash }), /자동 송부/);
  await assert.rejects(attempt({ record }), /확인/);
  await assert.rejects(attempt({ confirmed, record: { ...record, input: { ...input, channel: 'teams' } } }), /바뀌었습니다/);
  const changed = sender.approve({ ...input, to: { id: 'other' } });
  await assert.rejects(attempt({ confirmed, record: changed.record }), /확인/);
  await assert.rejects(sender.sendApproved({ approval, file: { ...file, name: '다른.zip' } }), /이름이 다릅니다/);
  assert.equal(calls.length, 0);
});

test('수동 송부는 직접 확인한 서류 상태와 파일 수를 넣어 즉시 보낸다', async () => {
  const { calls, input, file, sender } = sending();
  const manual = { ...input, state: '서류 5/5 · 확인함', count: 3 };
  assert.equal((await sender.send({ input: manual, file })).ok, true);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].lines, consultSendLines(manual));
});

test('자문 일괄 발송 통합 — 실제 PDF 네 부를 위원별로 합쳐 ZIP 한 통으로 전송하고 발송됨을 유지한다', async t => {
  const { window } = new JSDOM('<section id="mail"></section>', { pretendToBeVisual: true });
  const root = window.document.querySelector('#mail');
  const now = () => Date.parse('2026-12-23T01:00:00Z');
  const vaultBackend = memoryBackend(), vault = createVault(vaultBackend);
  const names = ['이가상', '김가상'], items = [];
  for (const [i, name] of names.entries()) {
    const id = 's' + i, address = i + '@example.org', key = 'addr:' + address;
    const attachments = [];
    for (const [j, label] of ['의견서.pdf', '이력서.pdf'].entries()) {
      const doc = await PDFDocument.create();
      // 각 쪽의 폭으로 위원별 페이지를 판별한다.
      doc.addPage([300 + 100 * i + j, 600]);
      const bytes = await doc.save();
      const attachmentId = 'file' + j;
      await vault.putFile({ itemId: id, messageId: 'r' + i, attachmentId, name: label, bytes });
      attachments.push({ id: attachmentId, name: label, stored: true, size: bytes.length });
    }
    items.push({
      id, subject: '서면 자문 요청', to: [address], sentAt: '2026-12-19T04:00:00Z',
      consult: { batch: 'batch1', requestedAt: now(), assignments: [{ address, topics: ['점검'] }] },
      expect: [{ key, addresses: [address], state: 'done', label: name }],
      replies: [{ id: 'r' + i, key, from: { name, address }, kind: 'reply', counted: true, review: 'accepted',
        receivedAt: '2026-12-21T04:00:00Z', hasAttachments: true, attachments }],
    });
  }
  const book = normalizeBook({ settings: { autoRefreshMin: 0 }, items });
  for (const it of book.items) {
    const [p] = consultPeople(it);
    it.consult.confirms = [{ address: p.address, stamp: p.sign, at: '2026-12-22T10:00:00Z' }];
  }
  const store = { mailtrackBook: book }, calls = [];
  const storage = { get: async () => structuredClone(store), set: async o => Object.assign(store, structuredClone(o)) };
  const actions = registerMail(createDispatcher({ log: () => {} }), {
    memoSend: async m => { calls.push(m); return { dId: 'fake' }; }, teamsSendFile: assert.fail,
  });
  const consultHandoff = createConsultSend({
    actions, cardOf: async () => CARD, storage: async () => BOOK, suggest: async () => [{ id: 'hgd', name: '홍길동' }],
    teams: async () => ({ up: false }), today: () => '2026-12-23',
  });
  const panel = createMailPanel({
    root, now, storage, vaultBackend, fetch: createMcpFake().fetch, handoffLock: fn => fn(), consultHandoff,
    consultBundle: { buildPdf, expert: async address => ({ name: names[Number(address[0])] }) },
  });
  panel.wire();
  t.after(() => { panel.hide(); window.close(); });
  await panel.show();
  await panel.state().bg;
  const popup = selector => root.querySelector('.mt-pop ' + selector);
  const until = async fn => {
    for (let i = 0; i < 200 && !fn(); i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(fn(), popup('.mt-pop-body')?.textContent);
  };
  const open = async () => {
    root.querySelector('.mt-item-handoff').click();
    await until(() => popup('[data-pop="send"]'));
  };
  await open();
  assert.match(popup('.mt-pop-archive')?.textContent || '', /자문서류_2명\.zip.*PDF 2개/);
  assert.match(popup('textarea').value, /자문위원 2명/);
  popup('.mt-pop-member input').click();
  assert.match(popup('textarea').value, /가상 위원의/);
  popup('.mt-pop-member input').click();
  const send = popup('[data-pop="send"]');
  assert.ok(!send.disabled, popup('.mt-pop-body').textContent);
  send.click();
  send.click();
  await until(() => popup('.status')?.textContent.includes('발송됨 · 2명'));
  assert.equal(calls.length, 1);
  const [{ to, file, title, lines }] = calls;
  assert.deepEqual(to, ['hgd']);
  assert.equal(title, '[SOC] 자문비 지출 요청');
  assert.match(lines.join(' '), /공문 D-1에 따라 자문위원 2명/);
  assert.equal(file.name, '자문서류_2명.zip');
  const pdfs = readZip(file.bytes);
  assert.equal(pdfs.length, 2);
  for (const [i, name] of names.entries()) {
    const pdf = await PDFDocument.load(pdfs.find(e => e.name === `자문서류_${name}.pdf`).data);
    assert.deepEqual(pdf.getPages().map(p => p.getWidth()).sort(), [300 + 100 * i, 301 + 100 * i]);
    assert.equal(store.mailtrackBook.items.find(it => it.id === 's' + i).consult.handoffs[0].file, file.name);
  }
  popup('[data-pop="close"]').click();
  assert.match(root.querySelector('.mt-consult-count').textContent, /발송됨 2/);
  await open();
  assert.equal(root.querySelectorAll('.mt-pop-member .mt-chip.received').length, 2);
  assert.ok(popup('[data-pop="send"]').disabled);
  assert.equal(calls.length, 1);
});
