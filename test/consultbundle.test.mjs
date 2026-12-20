// 자문 서류 합본의 바깥 조각 — 워드 → PDF(이 PC 의 Word, 다리 작업 native/topdf.mjs 와 확장 쪽 src/wordpdf.js)와 합본 이름의 성명·소속(src/consultreceipt.js consultExpert).
// (2026-12-16 사용자 지정: "…전문가자문의견서_김거똥_한양대, 그리고 전문가개인정보_김거화_한양대" · "최종은 PDF로 출력해서 주도록 해줘,")
// Word 를 실제로 띄우는 길(native/topdf.ps1)은 여기서 돌리지 않는다 — run 을 갈아 끼운다.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { consultExpert } from '../src/consultreceipt.js';
import { wordToPdf, officeToPdf, officeReady, toBase64, fromBase64 } from '../src/wordpdf.js';
import { topdf, stashRead, READ_CHUNK, findOffice, officeCheck, runOffice } from '../native/topdf.mjs';
import { stash, unstash } from '../native/mailstash.mjs';

// 다리는 import 만으로 stdin 을 읽기 시작한다 — 검사에서는 막는다(test/host.test.mjs 와 같다).
process.env.KRS_HOST_NO_MAIN = '1';
const { handle } = await import('../native/host.mjs');

const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krs-topdf-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
/** LibreOffice 실행 환경이 없는 PC — 예전처럼 Word 로 워드 문서만(이 검사를 돌리는 PC 에 LibreOffice 가 있어도). */
const noOffice = () => ({ ready: false, soffice: '', java: '', profile: '' });
/** Word 대신 — 작업 목록의 out 에 'PDF:' + 원본 글을 쓴다. fail 에 든 이름은 실패로. */
const fakeWord = (fail = []) => async (jobsPath, resultPath) => {
  const jobs = JSON.parse(fs.readFileSync(jobsPath, 'utf8'));
  const out = jobs.map((j) => {
    if (fail.includes(j.name)) return { name: j.name, ok: false, error: '열 수 없는 문서' };
    fs.writeFileSync(j.out, 'PDF:' + fs.readFileSync(j.in, 'utf8'));
    return { name: j.name, ok: true };
  });
  fs.writeFileSync(resultPath, JSON.stringify(out));
  return out;
};

test('topdf — 묶음 폴더의 워드 문서를 한 번에 PDF 로, 폴더 밖·워드 아닌 파일은 받지 않고, 실패한 파일은 까닭과 함께', async (t) => {
  const dir = tmp(t);
  const a = stash({ name: '1_[자문2] 자문의견서.docx', base64: Buffer.from('의견서').toString('base64') }, { dir });
  stash({ name: '2_전문가 이력서.doc', base64: Buffer.from('이력서').toString('base64'), group: a.group }, { dir });
  stash({ name: '3_통장.pdf', base64: Buffer.from('%PDF').toString('base64'), group: a.group }, { dir });
  let runs = 0;
  const run = async (...args) => { runs++; return fakeWord()(...args); };
  const r = await topdf({ group: a.group, names: ['1_[자문2] 자문의견서.docx', '2_전문가 이력서.doc'] }, { dir, find: noOffice, run });
  assert.equal(runs, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(r.files.map((f) => [f.name, f.pdf]), [['1_[자문2] 자문의견서.docx', '1_[자문2] 자문의견서.pdf'], ['2_전문가 이력서.doc', '2_전문가 이력서.pdf']]);
  assert.equal(fs.readFileSync(path.join(dir, a.group, '1_[자문2] 자문의견서.pdf'), 'utf8'), 'PDF:의견서');
  assert.match((await topdf({ group: a.group, names: ['3_통장.pdf'] }, { dir, find: noOffice, run })).error, /바꿀 수 없는/);
  assert.match((await topdf({ group: a.group, names: ['../밖.docx'] }, { dir, find: noOffice, run })).error, /바꿀 수 없는/);
  assert.match((await topdf({ group: 'NOPE', names: ['x.docx'] }, { dir, find: noOffice, run })).error, /묶음/);
  const bad = await topdf({ group: a.group, names: ['1_[자문2] 자문의견서.docx', '2_전문가 이력서.doc'] }, { dir, find: noOffice, run: fakeWord(['2_전문가 이력서.doc']) });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors, [{ name: '2_전문가 이력서.doc', error: '열 수 없는 문서' }]);
  // Word 를 띄우지 못하면(이름 없는 한 줄) 모든 파일에 그 까닭.
  fs.rmSync(path.join(dir, a.group, '1_[자문2] 자문의견서.pdf'));
  const down = await topdf({ group: a.group, names: ['1_[자문2] 자문의견서.docx'] }, { dir, find: noOffice, run: async () => [{ ok: false, error: '0x80080005' }] });
  assert.deepEqual(down.errors, [{ name: '1_[자문2] 자문의견서.docx', error: '0x80080005' }]);
  unstash({ group: a.group }, { dir });
});

test('stashRead — 1MB 아래 조각으로 끝까지, 묶음 밖 이름은 거절', (t) => {
  const dir = tmp(t);
  const big = Buffer.alloc(READ_CHUNK * 2 + 10, 7);
  const a = stash({ name: 'big.pdf', base64: big.toString('base64') }, { dir });
  const parts = [];
  let offset = 0;
  do {
    const r = stashRead({ group: a.group, name: 'big.pdf', offset }, { dir });
    assert.equal(r.ok, true);
    assert.ok(r.base64.length < 1024 * 1024);
    parts.push(Buffer.from(r.base64, 'base64'));
    offset = r.next;
  } while (offset !== null);
  assert.equal(parts.length, 3);
  assert.ok(Buffer.concat(parts).equals(big));
  assert.equal(stashRead({ group: a.group, name: '../x' }, { dir }).ok, false);
});

test('다리 — topdf·stashRead 작업을 받고, 기록에는 파일 수와 시간만', async () => {
  const logs = [];
  const r = await handle({ task: 'topdf', group: 'abcdefgh12', names: ['김거화_이력서.docx'] }, { log: (e) => logs.push(e), topdf: async () => ({ ok: true, files: [{ name: 'a', pdf: 'a.pdf', size: 1 }], errors: [] }) });
  assert.equal(r.ok, true);
  assert.equal(logs[0].task, 'topdf');
  assert.equal(logs[0].files, 1);
  assert.doesNotMatch(JSON.stringify(logs), /김거화/);
  assert.deepEqual(await handle({ task: 'stashRead', group: 'g', name: 'n' }, { readStash: (m) => ({ ok: true, got: m.name }) }), { ok: true, got: 'n' });
});

test('wordToPdf — stash → topdf(한 번) → stashRead(조각) → unstash, 같은 이름도 덮어쓰지 않는다. 실패해도 묶음은 지운다', async (t) => {
  const dir = tmp(t);
  const calls = [];
  const api = { runtime: { sendNativeMessage: async (host, msg) => {
    assert.equal(host, 'com.krs.meetingroom');
    calls.push(msg.task);
    if (msg.task === 'stash') return stash(msg, { dir });
    if (msg.task === 'topdf') return topdf(msg, { dir, find: noOffice, run: fakeWord() });
    if (msg.task === 'stashRead') {
      // 다리가 조각으로 보낸다 — 작은 조각으로 흉내.
      const r = stashRead(msg, { dir });
      const all = Buffer.from(r.base64, 'base64');
      const end = Math.min(all.length, 4);
      return { ...r, base64: all.subarray(0, end).toString('base64'), next: msg.offset + end < r.size ? msg.offset + end : null };
    }
    if (msg.task === 'unstash') return unstash(msg, { dir });
    throw new Error('모르는 작업');
  } } };
  const out = await wordToPdf([{ name: '자문의견서.docx', bytes: new TextEncoder().encode('첫째') }, { name: '자문의견서.docx', bytes: new TextEncoder().encode('둘째') }], api);
  assert.deepEqual(out.map((b) => new TextDecoder().decode(b)), ['PDF:첫째', 'PDF:둘째']);
  assert.equal(calls.filter((c) => c === 'topdf').length, 1);
  assert.ok(calls.filter((c) => c === 'stashRead').length > 2);
  assert.equal(calls.at(-1), 'unstash');
  assert.deepEqual(fs.readdirSync(dir), []);
  // Word 실패 — 원래 파일 이름과 까닭을 알리고, 묶음은 지운다.
  calls.length = 0;
  const failing = { runtime: { sendNativeMessage: async (host, msg) => {
    calls.push(msg.task);
    if (msg.task === 'topdf') return topdf(msg, { dir, find: noOffice, run: fakeWord(['1_이력서.docx']) });
    return api.runtime.sendNativeMessage(host, msg);
  } } };
  await assert.rejects(wordToPdf([{ name: '이력서.docx', bytes: new Uint8Array([1]) }], failing), /이력서\.docx: 열 수 없는 문서/);
  assert.equal(calls.at(-1), 'unstash');
  assert.deepEqual(fs.readdirSync(dir), []);
  // Word 를 쓸 수 없으면 까닭은 한 번만(파일 수와 함께).
  const down = { runtime: { sendNativeMessage: async (host, msg) => (msg.task === 'topdf'
    ? topdf(msg, { dir, find: noOffice, run: async () => [{ ok: false, error: '이 PC 의 Word 를 쓸 수 없습니다' }] }) : api.runtime.sendNativeMessage(host, msg)) } };
  await assert.rejects(wordToPdf([{ name: 'a.docx', bytes: new Uint8Array([1]) }, { name: 'b.docx', bytes: new Uint8Array([2]) }], down),
    (e) => e.message === 'Word 로 PDF 를 만들지 못했습니다 — 이 PC 의 Word 를 쓸 수 없습니다 (파일 2개)');
  assert.deepEqual(fs.readdirSync(dir), []);
  // 다리가 없거나 옛 다리(topdf 를 모름).
  await assert.rejects(wordToPdf([{ name: 'a.docx', bytes: new Uint8Array([1]) }], {}), /로컬 다리/);
  const old = { runtime: { sendNativeMessage: async (host, msg) => (msg.task === 'topdf' ? { ok: false, error: '알 수 없는 작업: topdf' } : api.runtime.sendNativeMessage(host, msg)) } };
  await assert.rejects(wordToPdf([{ name: 'a.docx', bytes: new Uint8Array([1]) }], old), /알 수 없는 작업: topdf/);
  assert.deepEqual(fromBase64(toBase64(Uint8Array.of(0, 255, 7))), Uint8Array.of(0, 255, 7));
});

test('consultExpert — 자문 카드(gongmunDraft 의 consult · consultOthers)의 위원을 받는 주소로 찾는다. 소속이 있는 쪽이 먼저', async () => {
  const store = { gongmunDraft: {
    consult: { draft: { cases: [{ name: '김거화', org: '', email: '김거화 <Kim@Example.org>' }] } },
    consultOthers: [
      { consult: { experts: [{ name: '김거화', org: '한양대학교 기계공학부', title: '교수', email: 'kim@example.org' }] } },
      { consult: { experts: [{ name: '이가상', org: '가상대', email: 'lee@example.org; lee2@example.org' }] } },
    ],
  } };
  const storage = { get: async (key) => ({ [key]: structuredClone(store[key]) }) };
  assert.deepEqual(await consultExpert('KIM@example.org', storage), { name: '김거화', org: '한양대학교 기계공학부' });
  assert.deepEqual(await consultExpert('lee2@example.org', storage), { name: '이가상', org: '가상대' });
  assert.equal(await consultExpert('nobody@example.org', storage), null);
  assert.equal(await consultExpert('kim@example.org', null), null);
  delete store.gongmunDraft.consultOthers;
  assert.deepEqual(await consultExpert('kim@example.org', storage), { name: '김거화', org: '' });
});

// 받은 첨부를 PDF 로(2026-12-20 사용자 지정: "일단 파일 접수오면 전부 pdf로 저장해서 미리보기도 하고, zip 저장도 하게 해줘" — 변환 도구는 LibreOffice,
// "이건 설치되지 않으면 기존대로 하도록 해줘"). LibreOffice 를 실제로 띄우는 길은 여기서 돌리지 않는다 — exec·runLo 를 갈아 끼운다.
test('findOffice·officeCheck — soffice·다리 전용 Java·H2Orestart 프로필이 다 있어야 준비됨, 확장에는 경로 없이 있고 없음만', () => {
  const runtime = 'R';
  const has = (...paths) => (p) => paths.some((x) => path.normalize(p) === path.normalize(x));
  const soffice = path.join('C:/PF', 'LibreOffice', 'program', 'soffice.com');
  const all = has(soffice, path.join(runtime, 'jre', 'bin', 'java.exe'), path.join(runtime, 'profile', 'user', 'uno_packages'));
  const env = { ProgramFiles: 'C:/PF' };
  assert.deepEqual(findOffice({ env, exists: all, runtime }), { ready: true, soffice, java: path.join(runtime, 'jre'), profile: path.join(runtime, 'profile') });
  assert.equal(findOffice({ env, exists: has(soffice), runtime }).ready, false, 'Java·프로필이 없으면 예전처럼 Word');
  assert.equal(findOffice({ env: {}, exists: all, runtime }).ready, false, 'LibreOffice 가 없으면');
  assert.deepEqual(officeCheck({}, { find: () => findOffice({ env, exists: all, runtime }) }), { ok: true, ready: true, soffice: true, java: true, profile: true });
});

test('topdf — LibreOffice 실행 환경이 있으면 한글·엑셀도 받아 LibreOffice 로(Word 는 띄우지 않음), PDF 는 여전히 받지 않는다', async (t) => {
  const dir = tmp(t);
  const a = stash({ name: '1_지급서류.hwp', base64: Buffer.from('한글').toString('base64') }, { dir });
  stash({ name: '2_표.xlsx', base64: Buffer.from('엑셀').toString('base64'), group: a.group }, { dir });
  stash({ name: '3_통장.pdf', base64: Buffer.from('%PDF').toString('base64'), group: a.group }, { dir });
  const ready = () => ({ ready: true, soffice: 'soffice.com', java: 'jre', profile: 'profile' });
  const word = async () => { throw new Error('Word 를 띄우면 안 된다'); };
  const runLo = async (jobs) => jobs.map((j) => {
    if (j.name.endsWith('.xlsx')) return { name: j.name, ok: false, error: '암호가 걸린 문서' };
    fs.writeFileSync(j.out, 'PDF:' + fs.readFileSync(j.in, 'utf8'));
    return { name: j.name, ok: true };
  });
  const r = await topdf({ group: a.group, names: ['1_지급서류.hwp', '2_표.xlsx'] }, { dir, find: ready, run: word, runLo });
  assert.deepEqual([r.ok, r.files.map((f) => f.pdf), r.errors], [false, ['1_지급서류.pdf'], [{ name: '2_표.xlsx', error: '암호가 걸린 문서' }]]);
  assert.equal(fs.readFileSync(path.join(dir, a.group, '1_지급서류.pdf'), 'utf8'), 'PDF:한글');
  assert.match((await topdf({ group: a.group, names: ['3_통장.pdf'] }, { dir, find: ready, run: word, runLo })).error, /바꿀 수 없는/);
  assert.match((await topdf({ group: a.group, names: ['1_지급서류.hwp'] }, { dir, find: noOffice, run: word })).error, /바꿀 수 없는/, '실행 환경이 없으면 한글은 예전처럼 받지 않는다');
  unstash({ group: a.group }, { dir });
});

test('runOffice — 프로필·Java 를 넘겨 한 번에 바꾸고, 줄기 이름이 같으면 나눠 띄우며, 만든 PDF 를 제 이름으로 옮긴다', async (t) => {
  const dir = tmp(t);
  const runtime = path.join(dir, 'runtime');
  fs.mkdirSync(runtime);
  const folder = path.join(dir, 'g');
  fs.mkdirSync(folder);
  const job = (name, pdf) => { fs.writeFileSync(path.join(folder, name), name); return { name, in: path.join(folder, name), out: path.join(folder, pdf) }; };
  const jobs = [job('1_a.docx', '1_a.pdf'), job('1_a.hwp', 'pdf_1_a.pdf'), job('2_b.xlsx', '2_b.pdf')];
  const calls = [];
  const exec = (cmd, args, opts, done) => {
    calls.push({ cmd, inputs: args.slice(args.indexOf('--outdir') + 2).map((p) => path.basename(p)), profile: args.find((x) => x.startsWith('-env:UserInstallation=')), java: opts.env.JAVA_HOME });
    const outDir = args[args.indexOf('--outdir') + 1];
    for (const input of args.slice(args.indexOf('--outdir') + 2)) if (!input.endsWith('.xlsx')) fs.writeFileSync(path.join(outDir, path.basename(input).replace(/\.[^.]+$/, '.pdf')), 'PDF');
    done(null, '', '');
  };
  const out = await runOffice(jobs, { ready: true, soffice: 'soffice.com', java: 'J', profile: path.join(dir, 'profile') }, { exec, runtime });
  assert.deepEqual(calls.map((c) => c.inputs), [['1_a.docx', '2_b.xlsx'], ['1_a.hwp']]);
  assert.ok(calls.every((c) => c.cmd === 'soffice.com' && c.java === 'J' && /^-env:UserInstallation=file:\/\//.test(c.profile)));
  assert.deepEqual(out.map((r) => [r.name, r.ok]), [['1_a.docx', true], ['2_b.xlsx', false], ['1_a.hwp', true]]);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['1_a.docx', '1_a.hwp', '1_a.pdf', '2_b.xlsx', 'pdf_1_a.pdf']);
  assert.deepEqual(fs.readdirSync(runtime), [], '잠금은 풀린다');
});

test('officeToPdf·officeReady — 파일마다 결과(하나가 실패해도 나머지는 PDF), 다리·실행 환경이 없으면 준비 안 됨', async (t) => {
  const dir = tmp(t);
  const ready = () => ({ ready: true, soffice: 's', java: 'j', profile: 'p' });
  const runLo = async (jobs) => jobs.map((j) => {
    if (j.name.includes('깨짐')) return { name: j.name, ok: false, error: 'LibreOffice 가 PDF 를 만들지 못했습니다' };
    fs.writeFileSync(j.out, 'PDF:' + fs.readFileSync(j.in, 'utf8'));
    return { name: j.name, ok: true };
  });
  const api = { runtime: { sendNativeMessage: async (host, msg) => {
    if (msg.task === 'stash') return stash(msg, { dir });
    if (msg.task === 'topdf') return topdf(msg, { dir, find: ready, runLo });
    if (msg.task === 'stashRead') return stashRead(msg, { dir });
    if (msg.task === 'unstash') return unstash(msg, { dir });
    if (msg.task === 'officeCheck') return officeCheck(msg, { find: ready });
    throw new Error('모르는 작업');
  } } };
  const out = await officeToPdf([{ name: '지급서류.hwp', bytes: new TextEncoder().encode('한글') }, { name: '깨짐.docx', bytes: new Uint8Array([1]) }], api);
  assert.deepEqual(out.map((r) => (r.ok ? new TextDecoder().decode(r.pdf) : r.error)), ['PDF:한글', 'LibreOffice 가 PDF 를 만들지 못했습니다']);
  assert.deepEqual(fs.readdirSync(dir), []);
  assert.equal(await officeReady(api), true);
  assert.equal(await officeReady({}), false, '다리가 없으면');
  assert.equal(await officeReady({ runtime: { sendNativeMessage: async () => ({ ok: false, error: '알 수 없는 작업: officeCheck' }) } }), false, '옛 다리');
  assert.equal(await officeReady({ runtime: { sendNativeMessage: async () => ({ ok: true, ready: false }) } }), false, '실행 환경 없음');
  await assert.rejects(officeToPdf([{ name: 'a.hwp', bytes: new Uint8Array([1]) }], {}), /로컬 다리/);
  assert.deepEqual(await handle({ task: 'officeCheck' }, { office: () => ({ ok: true, ready: false }) }), { ok: true, ready: false });
});
