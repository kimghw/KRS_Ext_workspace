// 네이티브 다리(native/host.mjs)의 호출 기록.
//
// 앞부분은 handle() 에 가짜 claude 를 끼워 기록 내용을 본다. 뒷부분은 크롬이 하듯 다리를
// 실제 프로세스로 띄워, 파일에 한 줄이 남고 logs 작업으로 그 줄을 돌려받는지 본다.
// 실제 claude 는 부르지 않는다 — CLAUDE_BIN 을 node 로 바꿔 끼우면 낯선 플래그에 곧바로 죽는다.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.KRS_HOST_NO_MAIN = '1';
const { handle, writeLog, tailLogs, pruneLogs, cliCall, canAttach, envelopeOf, guardStdout, TEXT_FIRST } = await import('../native/host.mjs');

const HOST = fileURLToPath(new URL('../native/host.mjs', import.meta.url));

let pass = 0;
const ta = async (name, fn) => { await fn(); pass++; console.log('  ok  ' + name); };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'krs-bridge-log-'));
const pad = (n) => String(n).padStart(2, '0');
const dayName = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.jsonl`;

console.log('첨부 파일(출장 증빙)은 run 에 넘기고 기록에는 이름·크기만 남긴다');
{
  const logged = [];
  const seen = [];
  const files = [{ name: 'r.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }, { bad: true }, { name: 'x.txt', type: 'text/plain', dataUrl: 'not-a-data-url' }];
  const res = await handle({ task: 'receipt', input: '출장 정보', files }, {
    log: (e) => logged.push(e), run: async (_t, _i, f) => { seen.push(f); return { data: { docType: 'unknown', summary: 's' }, costUsd: 0 }; },
  });
  await ta('모양이 맞는 파일(data URL)만 넘어간다', async () => {
    assert.equal(res.ok, true);
    assert.deepEqual(seen[0], [{ name: 'r.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }]);
  });
  await ta('기록에는 파일 이름과 크기만 — 그림 자체는 남기지 않는다', async () => {
    assert.deepEqual(logged.at(-1).files, ['r.png (image/png, 0KB)']);
    assert.ok(!JSON.stringify(logged.at(-1)).includes('AAAA'));
  });
  const plain = await handle({ task: 'search.room', input: '내일' }, { log: (e) => logged.push(e), run: async (_t, _i, f) => { seen.push(f); return { data: {} }; } });
  await ta('첨부가 없으면 빈 목록이 가고 기록에 files 가 없다', async () => {
    assert.equal(plain.ok, true);
    assert.deepEqual(seen.at(-1), []);
    assert.equal('files' in logged.at(-1), false);
  });
}

console.log('첨부를 읽히는 두 길 — 메시지에 바로 싣기(빠른 길)와 Read 도구로 읽히기');
{
  const task = { system: '지시문' };
  const png = { name: '영수증.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' };
  const pdf = { name: '항공권.pdf', type: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg==' };
  await ta('바로 싣는 길: 그림은 image, PDF 는 document 블록으로 표준 입력 한 줄에 실리고, 파일 경로도 도구도 없다', async () => {
    const call = cliCall(task, '출장 정보', [png, pdf], { direct: true });
    assert.deepEqual(JSON.parse(call.stdin), { type: 'user', message: { role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
      { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' } },
      { type: 'text', text: '출장 정보' },
    ] } });
    assert.ok(call.stdin.endsWith('\n'));
    const flag = (name) => call.args[call.args.indexOf(name) + 1];
    assert.deepEqual([flag('--input-format'), flag('--output-format'), flag('--system-prompt'), flag('--tools')], ['stream-json', 'stream-json', '지시문', '']);
    assert.ok(['--safe-mode', '--strict-mcp-config', '--no-session-persistence'].every((f) => call.args.includes(f)), '사용자 설정을 싣지 않고 세션 기록도 남기지 않는다');
    assert.ok(!call.args.some((a) => /Read 도구|AAAA/.test(a)), '그림은 인자가 아니라 표준 입력으로 간다');
    // 2026-10-05 사용자 지정: "모두 opus 5.5로 변경해줘" — Opus 5.5 는 생각 토큰의 상한(MAX_THINKING_TOKENS)을 받지 않는다. 깊이는 effort 로 정한다.
    assert.deepEqual([flag('--model'), flag('--effort'), call.env.MAX_THINKING_TOKENS], ['claude-opus-5-5', 'low', process.env.MAX_THINKING_TOKENS], '모델과 생각의 깊이 — 생각 토큰의 상한은 주지 않는다');
    call.cleanup();
  });
  await ta('Read 로 읽히는 길: 파일을 임시 폴더에 내려 그 경로를 프롬프트에 적고 Read 만 열어 준다 — 끝나면 지운다', async () => {
    const call = cliCall(task, '출장 정보', [png]);
    const prompt = call.args[call.args.indexOf('-p') + 1];
    const file = prompt.match(/^- (.+receipt-1\.png)$/m)?.[1];
    assert.match(prompt, /^출장 정보\n\n첨부 파일\(Read 도구로 열어서 보세요\):/);
    assert.ok(file && fs.existsSync(file));
    assert.deepEqual([call.args[call.args.indexOf('--allowedTools') + 1], call.stdin, call.limitMs, call.env.MAX_THINKING_TOKENS], ['Read', '', 120_000, process.env.MAX_THINKING_TOKENS]);
    assert.deepEqual([call.args[call.args.indexOf('--model') + 1], call.args[call.args.indexOf('--effort') + 1]], ['claude-opus-5-5', 'low'], '이 길도 같은 모델·같은 깊이다');
    call.cleanup();
    assert.equal(fs.existsSync(file), false);
  });
  await ta('첨부가 없으면 전과 같은 인자다 — 프롬프트는 인자로 가고 Read 도 막는다', async () => {
    const call = cliCall(task, '내일 오후 회의실');
    assert.deepEqual(call.args.slice(0, 4), ['-p', '내일 오후 회의실', '--output-format', 'json']);
    assert.ok(call.args.includes('Read') && !call.args.includes('--allowedTools'));
    assert.deepEqual([call.stdin, call.limitMs], ['', 60_000]);
  });
  await ta('바로 실을 수 있는 것은 PDF 와 API 가 받는 그림 형식뿐이다 — 낯선 형식과 너무 큰 그림은 Read 로 읽힌다', async () => {
    const big = { name: '큰사진.jpg', type: 'image/jpeg', dataUrl: `data:image/jpeg;base64,${'A'.repeat(5 * 1024 * 1024)}` };
    assert.deepEqual([png, pdf, { ...png, type: 'image/bmp' }, { ...png, type: '' }, big].map(canAttach), [true, true, false, false, false]);
  });
  await ta('출력에서 결과를 꺼낸다 — json 은 객체 하나, stream-json 은 마지막 result 줄', async () => {
    assert.deepEqual(envelopeOf('{"type":"result","result":"{}","is_error":false}'), { type: 'result', result: '{}', is_error: false });
    const stream = ['{"type":"system","subtype":"init"}', '{"type":"assistant","message":{}}', '{"type":"result","result":"{\\"a\\":1}","total_cost_usd":0.01}', ''].join('\n');
    assert.deepEqual(envelopeOf(stream), { type: 'result', result: '{"a":1}', total_cost_usd: 0.01 });
    assert.equal(envelopeOf('bad option: --x'), null);
  });
  const logged = [];
  await handle({ task: 'receipt', input: '출장 정보', files: [png] }, { log: (e) => logged.push(e), run: async () => ({ data: { docType: 'unknown' }, costUsd: 0, attach: 'direct' }) });
  await ta('어느 길로 읽었는지 기록에 남는다', async () => assert.equal(logged.at(-1).attach, 'direct'));
}

console.log('증빙은 글자를 먼저 뽑는다 — PDF 는 글자만, 그림은 OCR 글자와 그림을 같이 (native/doctext.mjs)');
{
  const pdf = { name: 'Receipt.pdf', type: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg==' };
  const png = { name: 'image.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' };
  const logged = [];
  const log = (e) => logged.push(e);
  const data = { docType: 'lodging_receipt', summary: 's' };
  await ta('글자만 뽑힌 PDF 는 첨부 없이 글자만 가고, 빠른 길(lean)로 부른다', async () => {
    let seen;
    const res = await handle({ task: 'receipt', input: '출장 정보', files: [pdf] }, {
      log, text: async (input, files) => ({ input: `${input}\n\n<문서 글자>\n총계 USD 131.57\n</문서 글자>`, files: [], read: [`${files[0].name}: 글자 층 12자(1쪽) — 글자만 보냄`], lean: true }),
      run: async (_t, input, files, opts) => { seen = { input, files, opts }; return { data, costUsd: 0.01, attach: 'text' }; },
    });
    assert.equal(res.ok, true);
    assert.deepEqual([seen.files, seen.opts], [[], { lean: true }]);
    assert.ok(seen.input.includes('총계 USD 131.57'));
  });
  await ta('기록에는 어떻게 읽었는지(read)만 남는다 — 뽑은 글자는 남기지 않는다', async () => {
    const e = logged.at(-1);
    assert.deepEqual([e.attach, e.read, e.input, e.files], ['text', ['Receipt.pdf: 글자 층 12자(1쪽) — 글자만 보냄'], '출장 정보', ['Receipt.pdf (application/pdf, 0KB)']]);
    assert.ok(!JSON.stringify(e).includes('131.57'));
  });
  await ta('그림은 OCR 글자를 적은 글과 그림이 같이 간다 — 실패해도 read 가 남는다', async () => {
    let seen;
    const res = await handle({ task: 'receipt', input: '출장 정보', files: [png] }, {
      log, text: async (input, files) => ({ input: `${input}\n\nOCR 글자`, files, read: ['image.png: OCR 271자(믿음 84) — OCR 글자와 그림을 같이 보냄'], lean: false }),
      run: async (_t, input, files, opts) => { seen = { input, files, opts }; throw new Error('모델이 JSON 을 돌려주지 않았습니다.'); },
    });
    assert.deepEqual([res.ok, seen.files, seen.opts, seen.input], [false, [png], { lean: false }, '출장 정보\n\nOCR 글자']);
    assert.deepEqual(logged.at(-1).read, ['image.png: OCR 271자(믿음 84) — OCR 글자와 그림을 같이 보냄']);
  });
  await ta('증빙이 아닌 작업과 첨부 없는 증빙은 글자를 뽑지 않는다', async () => {
    const text = async () => assert.fail('부르면 안 됨');
    for (const msg of [{ task: 'search.room', input: '내일', files: [png] }, { task: 'receipt', input: '출장 정보' }, { task: 'gongmun.edu', input: '품의 종류: 교육' }]) {
      let opts;
      await handle(msg, { log, text, run: async (_t, _i, _f, o) => { opts = o; return { data: {} }; } });
      assert.deepEqual(opts, { lean: false });
      assert.equal('read' in logged.at(-1), false);
    }
  });
  await ta('공문 문서(견적서·웹페이지 캡처)도 증빙처럼 글자를 먼저 뽑는다(2026-10-08)', async () => {
    let seen;
    const tile = { name: '화면캡처_inflearn.com_2026-10-08_1.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' };
    // 공문 문서 읽기는 갈래마다 작업이 따로다(공문 레시피가 만든 gongmun.<갈래>) — 넷 다 글자를 먼저 뽑는다.
    assert.deepEqual(['purchase', 'edu', 'trip', 'outside'].filter((k) => TEXT_FIRST.has(`gongmun.${k}`)), ['purchase', 'edu', 'trip', 'outside']);
    // 공문 에이전트(채팅 칸 — gongmunAgent.<갈래>, 2026-12-23)도 넣은 원래 문서를 같이 받는다 — 같은 길로 글자를 먼저 뽑는다. 사유 쓰기는 글만 받는다.
    assert.deepEqual(['purchase', 'outside'].filter((k) => TEXT_FIRST.has(`gongmunAgent.${k}`)), ['purchase', 'outside']);
    assert.ok(!TEXT_FIRST.has('gongmunReason.purchase'));
    const res = await handle({ task: 'gongmun.edu', input: '품의 종류: 교육', files: [tile] }, {
      log,
      text: async (input, files) => ({ input: `${input}\n\nOCR 글자`, files, read: [`${files[0].name}: OCR 300자(믿음 80) — OCR 글자와 그림을 같이 보냄`], lean: false }),
      run: async (_t, input, files, opts) => { seen = { input, files, opts }; return { data: { docType: 'course', gist: 'x', summary: 's' } }; },
    });
    assert.equal(res.ok, true);
    assert.deepEqual(seen, { input: '품의 종류: 교육\n\nOCR 글자', files: [tile], opts: { lean: false } });
    assert.deepEqual(logged.at(-1).read, ['화면캡처_inflearn.com_2026-10-08_1.png: OCR 300자(믿음 80) — OCR 글자와 그림을 같이 보냄']);
    assert.equal(typeof logged.at(-1).textMs, 'number');
  });
  await ta('글자만 보내는 빠른 길: 표준 입력 한 줄에 글만 실리고 도구는 없다', async () => {
    const call = cliCall({ system: '지시문' }, '출장 정보\n\n<문서 글자>\n총계\n</문서 글자>', [], { direct: true });
    assert.deepEqual(JSON.parse(call.stdin).message.content, [{ type: 'text', text: '출장 정보\n\n<문서 글자>\n총계\n</문서 글자>' }]);
    assert.equal(call.args[call.args.indexOf('--tools') + 1], '');
    assert.ok(!call.args.includes('-p') || call.args[call.args.indexOf('-p') + 1].startsWith('--'), '글은 인자가 아니라 표준 입력으로 간다');
    assert.deepEqual([call.args[call.args.indexOf('--effort') + 1], call.env.MAX_THINKING_TOKENS], ['low', process.env.MAX_THINKING_TOKENS]);
    // 2026-10-05 에 잰 것으로 정한 것: CLI 의 꼭 필요하지 않은 통신(사용 통계·업데이트 확인)은 끈다 — 한 번에 1초 넘게 줄고, 그 통신이
    // 늦을 때 호출이 같이 기다리지 않는다. 첨부 없는 호출은 60초까지만 기다린다.
    assert.deepEqual([call.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, call.limitMs], ['1', 60_000]);
    assert.equal(cliCall({ system: '지시문' }, '글', []).env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, '1', '다시 부르는 길도 같다');
  });
  await ta('표준 출력에는 프레임만 나간다 — 꾸러미가 찍는 것은 표준 오류로 돌린다', async () => {
    const seen = { out: [], err: [] };
    const out = { write: (c) => seen.out.push(c) };
    const raw = guardStdout(out, { write: (c) => seen.err.push(c) });
    out.write('Warning: 꾸러미의 경고\n');
    raw('프레임');
    assert.deepEqual(seen, { out: ['프레임'], err: ['Warning: 꾸러미의 경고\n'] });
  });
  await ta('글자 뽑기를 갈아 끼우지 않아도 던지지 않는다 — 풀 수 없는 첨부는 전처럼 파일째 가고 까닭이 남는다', async () => {
    let seen;
    await handle({ task: 'receipt', input: '출장 정보', files: [png] }, { log, run: async (_t, input, files, opts) => { seen = { input, files, opts }; return { data }; } });
    assert.deepEqual(seen, { input: '출장 정보', files: [png], opts: { lean: false } });
    assert.match(logged.at(-1).read[0], /^image\.png: 글자를 뽑지 못함\(.+\) — 파일째 보냄$/);
  });
}

console.log('무엇을 남기나 (가짜 claude)');
{
  const logged = [];
  const log = (e) => logged.push(e);

  // 글 작업의 보기는 행위 명세가 만든 search.room(actions/spec/room/search.yaml) — 다리는 src/input.js 의 TASKS 에 있는 작업만 받는다.
  const okRes = await handle({ task: 'search.room', input: '내일 오후 회의실' }, {
    log, run: async () => ({ data: { summary: '내일 14시' }, costUsd: 0.012 }),
  });
  await ta('성공 응답은 전과 같다', async () =>
    assert.deepEqual(okRes, { ok: true, data: { summary: '내일 14시' }, costUsd: 0.012 }));
  await ta('성공도 남긴다 — 작업·입력·결과·비용·걸린 시간', async () => {
    const e = logged.at(-1);
    assert.equal(e.task, 'search.room');
    assert.equal(e.ok, true);
    assert.equal(e.input, '내일 오후 회의실');
    assert.deepEqual(e.data, { summary: '내일 14시' });
    assert.equal(e.costUsd, 0.012);
    assert.equal(typeof e.ms, 'number');
    assert.ok(e.model);
  });

  const boom = Object.assign(new Error('claude 종료 코드 1'), { detail: { exitCode: 1, stderr: 'not logged in' } });
  const failRes = await handle({ task: 'diagnose', input: '{}' }, { log, run: async () => { throw boom; } });
  await ta('실패 응답에는 message 만 간다', async () =>
    assert.deepEqual(failRes, { ok: false, error: 'claude 종료 코드 1' }));
  await ta('실패 기록에는 종료 코드와 stderr 까지', async () => {
    const e = logged.at(-1);
    assert.equal(e.ok, false);
    assert.equal(e.exitCode, 1);
    assert.equal(e.stderr, 'not logged in');
  });

  await handle({ task: 'search.room', input: 'x'.repeat(5000) }, { log, run: async () => ({ data: {} }) });
  await ta('긴 입력은 잘라서 남긴다', async () => {
    const e = logged.at(-1);
    assert.ok(e.input.length < 1600);
    assert.match(e.input, /…\(5000자\)$/);
  });

  const before = logged.length;
  await ta('ping 은 남기지 않는다', async () => {
    assert.deepEqual(await handle({ task: 'ping' }, { log }), { ok: true, pong: true, help: true });
    assert.equal(logged.length, before);
  });
  await ta('root 는 남기지 않고 이 저장소의 위치를 돌려준다', async () => {
    const r = await handle({ task: 'root' }, { log });
    assert.equal(r.ok, true);
    assert.ok(fs.existsSync(path.join(r.root, 'native', 'host.mjs')), r.root);
    assert.equal(logged.length, before);
  });
  await ta('stash 는 메일에 붙일 파일을 임시 폴더의 묶음에 쓰고 경로를 돌려준다 — 기록에는 이름·크기만, unstash 가 묶음을 지운다(2026-12-14 "보고서에 메일 붙여야지.")', async () => {
    const { stash, unstash, safeName, pruneStash } = await import('../native/mailstash.mjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krs-stash-'));
    // 이 검사의 기록은 따로 모은다 — 아래 검사들이 세는 기록 수(before)를 건드리지 않게.
    const mine = [];
    const deps = { log: (e) => mine.push(e), stash: (m) => stash(m, { dir }), unstash: (m) => unstash(m, { dir }) };
    const a = await handle({ task: 'stash', name: '화재 위험성 평가 보고서.pdf', base64: Buffer.from('%PDF-1.4 a').toString('base64') }, deps);
    assert.equal(a.ok, true);
    assert.deepEqual([path.basename(a.path), path.basename(path.dirname(a.path)), a.size, fs.readFileSync(a.path, 'utf8')], ['화재 위험성 평가 보고서.pdf', a.group, 10, '%PDF-1.4 a']);
    assert.deepEqual([mine.length, mine.at(-1).task, mine.at(-1).size, 'base64' in mine.at(-1)], [1, 'stash', 10, false], '파일 내용은 기록에 남기지 않는다');
    // 같은 묶음에 하나 더 — 폴더 밖으로 나가는 이름은 마지막 조각만 쓴다
    const b = await handle({ task: 'stash', name: '..\\..\\evil.txt', base64: 'aGk=', group: a.group }, deps);
    assert.deepEqual([b.ok, b.group, path.dirname(b.path)], [true, a.group, path.dirname(a.path)]);
    assert.equal(path.basename(b.path), 'evil.txt');
    for (const bad of [{ name: '', base64: 'aGk=' }, { name: 'x.pdf', base64: '' }, { name: '..', base64: 'aGk=' }]) assert.equal((await handle({ task: 'stash', ...bad }, deps)).ok, false);
    assert.deepEqual([safeName('a<b>:c?.pdf '), safeName('CON.txt'), safeName('폴더/보고서 v1.2.pdf')], ['a_b__c_.pdf', '_CON.txt', '보고서 v1.2.pdf']);
    // 하루 지난 묶음은 다음 stash 가 치운다
    pruneStash({ dir, now: Date.now() + 25 * 3600 * 1000 });
    assert.deepEqual(fs.readdirSync(dir), []);
    const c = await handle({ task: 'stash', name: 'c.pdf', base64: 'aGk=' }, deps);
    const logs = mine.length;
    assert.deepEqual(await handle({ task: 'unstash', group: c.group }, deps), { ok: true });
    assert.equal(mine.length, logs, 'unstash 는 남기지 않는다');
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.equal((await handle({ task: 'unstash', group: '../x' }, deps)).ok, false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await ta('logs 도 남기지 않고 tail 결과를 돌려준다', async () => {
    const r = await handle({ task: 'logs', limit: 7 }, { log, tail: (n) => [{ n }] });
    assert.deepEqual(r, { ok: true, entries: [{ n: 7 }] });
    assert.equal(logged.length, before);
  });
  await ta('모르는 작업은 남긴다', async () => {
    const r = await handle({ task: 'rm -rf' }, { log });
    assert.equal(r.ok, false);
    assert.equal(logged.at(-1).task, 'rm -rf');
  });
  await ta('객체의 내장 속성 이름은 작업이 아니다', async () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      const r = await handle({ task: name, input: 'x' }, { log, run: async () => assert.fail('부르면 안 됨') });
      assert.equal(r.ok, false, name);
    }
  });
  await ta('근태 채우기(attend)는 정해 둔 작업이다 — 고정된 지시문으로 claude 를 부른다', async () => {
    let seen = null;
    const r = await handle({ task: 'attend', input: '오늘은 2026-10-02 (금요일) 입니다.\n새 요청: 내일 외근' }, {
      log, run: async (task, input) => { seen = { task, input }; return { data: { kind: 'out', reply: '외근' }, costUsd: 0.001 }; },
    });
    assert.deepEqual(r, { ok: true, data: { kind: 'out', reply: '외근' }, costUsd: 0.001 });
    assert.match(seen.task.system, /장소와 목적을 지어내지 않습니다/);
    assert.match(seen.task.system, /부서소통회/);
    assert.equal(logged.at(-1).task, 'attend');
  });
  await ta('지시문은 입력 명세(input.yaml)에서 만든 것이다 — API 길과 같은 글에 "JSON 만" 이 붙는다', async () => {
    const { systemPrompt, TASKS } = await import('../src/input.js');
    for (const name of Object.keys(TASKS)) {
      let seen = null;
      await handle({ task: name, input: 'x' }, { log, run: async (task) => { seen = task; return { data: {} }; } });
      assert.equal(seen.system, systemPrompt(name, { jsonOnly: true }), name);
      assert.ok(seen.system.startsWith(systemPrompt(name)), `${name}: API 지시문에 덧붙인 것이어야 한다`);
      assert.match(seen.system, /JSON 객체 하나만 출력합니다/);
    }
  });
  await ta('자문 서류는 도구·세션·디버그 기록을 끄고 한 번만 묻는다. 결과와 오류 원문은 로그에서 뺀다', async () => {
    const { runClaude } = await import('../native/host.mjs');
    const msg = { task: 'consultReceipt', input: '문서 단서 테스트' };
    const checks = [{ slot: 1, state: 'received', source: 1 }];
    const entries = [];
    let calls = 0;
    const run = (task, input, files) => runClaude(task, input, files, {
      call: async ({ args, stdin, noDebug }) => {
        calls++;
        assert.equal(noDebug, true);
        assert.ok(args.includes('--safe-mode') && args.includes('--no-session-persistence') && args.includes('--strict-mcp-config'));
        assert.equal(args[args.indexOf('--tools') + 1], '');
        assert.ok(stdin.includes(msg.input) && !args.join(' ').includes(msg.input));
        if (calls > 1) throw Object.assign(new Error('민감한 값'), { detail: { stderr: msg.input } });
        return { data: { checks, raw: '민감한 값' } };
      },
    });
    const deps = { log: e => entries.push(e), run };
    assert.deepEqual((await handle(msg, deps)).data, { checks });
    const failure = await handle(msg, deps);
    assert.equal(failure.ok, false);
    assert.equal((await handle({ ...msg, files: [{}] }, deps)).ok, false);
    assert.equal((await handle({ ...msg, input: '가'.repeat(40_001) }, deps)).ok, false);
    assert.equal(calls, 2);
    assert.doesNotMatch(JSON.stringify([entries, failure]), /민감한 값|문서 단서 테스트|received/);
    assert.deepEqual(entries.map(e => e.ok), [true, false]);
  });
  await ta('메일 탭의 받을 것 제안·회신 확인·회신 판정(mailAsk·mailReceipt·mailReply)도 자문 서류처럼 — 도구·세션·디버그 기록을 끄고 한 번만 묻고, 입력·결과·오류 원문은 기록에 남기지 않는다', async () => {
    const { runClaude } = await import('../native/host.mjs');
    const answers = {
      mailAsk: { asks: [{ kind: 'file', label: '사업자등록증 사본', check: null }] }, mailReceipt: { checks: [{ slot: 1, state: 'received', source: 2 }] },
      mailReply: { decision: 'accept', reason: 'partial', covers: [{ slot: 2 }] },
    };
    for (const name of ['mailAsk', 'mailReceipt', 'mailReply']) {
      const msg = { task: name, input: '회신 본문 원문 테스트' };
      const entries = [];
      let calls = 0;
      const run = (task, input, files) => runClaude(task, input, files, {
        call: async ({ args, stdin, noDebug }) => {
          calls++;
          assert.equal(noDebug, true, name);
          assert.ok(args.includes('--safe-mode') && args.includes('--no-session-persistence') && args.includes('--strict-mcp-config'), name);
          assert.equal(args[args.indexOf('--tools') + 1], '', name);
          assert.ok(stdin.includes(msg.input) && !args.join(' ').includes(msg.input), name);
          if (calls > 1) throw Object.assign(new Error('민감한 값'), { detail: { stderr: msg.input } });
          return { data: { ...answers[name], raw: '민감한 값' } };
        },
      });
      const deps = { log: (e) => entries.push(e), run };
      assert.deepEqual((await handle(msg, deps)).data, answers[name], name);
      const failure = await handle(msg, deps);
      assert.equal(failure.ok, false, name);
      assert.match(failure.error, /^Claude CLI로 .*못했습니다/, name);
      assert.equal((await handle({ ...msg, files: [{}] }, deps)).ok, false, `${name}: 첨부 파일은 받지 않는다`);
      assert.equal((await handle({ ...msg, input: '가'.repeat(20_001) }, deps)).ok, false, `${name}: 입력 한도`);
      assert.equal(calls, 2, `${name}: 실패해도 다른 길로 다시 부르지 않는다`);
      assert.doesNotMatch(JSON.stringify([entries, failure]), /민감한 값|회신 본문 원문|사업자등록증|received/, name);
      assert.deepEqual(entries.map((e) => e.ok), [true, false], name);
    }
  });
  await ta('검토 위치 대조와 문항 답변의 본문·첨부·결과·오류 상세는 호출 기록에 남기지 않는다', async () => {
    const files = [{ name: '비공개.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }];
    for (const [name, data] of Object.entries({
      consultLocation: { checks: [{ reason: '대조 근거' }] },
      consultAnswer: { answer: '검토 답변' },
    })) {
      const msg = { task: name, input: '테스트 자료 원문', files };
      const logs = [];
      let seen;
      const opts = { log: entry => logs.push(entry), run: async (task, input, views) => {
        seen = { task, input, views };
        return { data };
      } };
      assert.deepEqual((await handle(msg, opts)).data, data, name);
      assert.deepEqual(seen.views, files);
      for (const direct of [true, false]) {
        const call = cliCall(seen.task, seen.input, [], { direct });
        assert.equal(call.noDebug, true);
        assert.ok(call.args.includes('--no-session-persistence'));
        assert.ok(call.stdin.includes(msg.input) && !call.args.join(' ').includes(msg.input));
      }
      opts.run = async () => { throw new Error('오류 원문'); };
      assert.equal((await handle(msg, opts)).ok, false);
      assert.deepEqual(logs.map(entry => entry.ok), [true, false]);
      assert.doesNotMatch(JSON.stringify(logs), /원문|대조 근거|검토 답변|비공개|AAAA/);
    }
  });
  await ta('빈 입력도 남긴다', async () => {
    const r = await handle({ task: 'search.room', input: '  ' }, { log, run: async () => assert.fail('부르면 안 됨') });
    assert.equal(r.ok, false);
    assert.equal(logged.at(-1).error, '입력이 비어 있습니다.');
  });
}

console.log('작업마다의 한도(src/tasktune.js) — R&D 스냅샷 뽑기·YAML 고치기, 자문의견서 작성');
{
  const { tuneOf, DEFAULT_TUNE, TASK_TUNE } = await import('../src/tasktune.js');
  const pdf = { name: '사업계획서_발췌.pdf', type: 'application/pdf', dataUrl: 'data:application/pdf;base64,JVBERg==' };
  const flag = (call, name) => call.args[call.args.indexOf(name) + 1];
  await ta('표에 없는 작업은 기본값 그대로 — low·16000·2만 자·60초/120초(이름이 객체의 내장 속성이어도)', async () => {
    assert.deepEqual(DEFAULT_TUNE, { effort: 'low', maxTokens: 16000, inputMax: 20_000, timeoutMs: 60_000, timeoutFilesMs: 120_000 });
    for (const name of ['search.room', 'attend', 'receipt', 'gongmun.edu', 'constructor', '__proto__']) assert.deepEqual(tuneOf(name), DEFAULT_TUNE, name);
    assert.deepEqual(Object.keys(TASK_TUNE), ['rnd.extract', 'rnd.revise', 'consultOpinion', 'consultReceipt', 'consultLocation', 'consultAnswer', 'consultSplit', 'mailAsk', 'mailReceipt', 'mailReply', 'subPlans']);
    assert.equal(tuneOf('consultOpinion').inputMax, 80_000);
    assert.deepEqual(tuneOf('consultAnswer'), tuneOf('consultLocation'));
    // stream 은 API 길(src/ai.js)만 본다 — 다리는 쓰지 않는다. 기본값에는 키가 없다(다른 작업의 본문에 stream 이 들지 않게).
    assert.deepEqual(tuneOf('rnd.revise'), { effort: 'medium', maxTokens: 32000, inputMax: 150_000, timeoutMs: 600_000, timeoutFilesMs: 600_000, stream: true });
    assert.equal('stream' in DEFAULT_TUNE, false);
  });
  await ta('tune 을 든 작업은 --effort medium · 10분 — 바로 싣는 길(첨부 있음·없음)과 Read 로 읽히는 길 모두', async () => {
    const task = { system: '지시문', tune: tuneOf('rnd.extract') };
    const direct = cliCall(task, '글', [pdf], { direct: true });
    assert.deepEqual([flag(direct, '--effort'), direct.limitMs], ['medium', 600_000]);
    assert.equal(cliCall(task, '글', [], { direct: true }).limitMs, 600_000);
    const tool = cliCall(task, '글', [pdf]);
    assert.deepEqual([flag(tool, '--effort'), tool.limitMs, flag(tool, '-p').startsWith('글\n\n첨부 파일')], ['medium', 600_000, true]);
    tool.cleanup();
    // tune 이 없는 task 객체(지금까지의 호출)는 전과 같다.
    assert.deepEqual([flag(cliCall({ system: 'x' }, '글', [], { direct: true }), '--effort'), cliCall({ system: 'x' }, '글').limitMs], ['low', 60_000]);
  });
  await ta('인자로 넘기는 길에서 2만 4천 자가 넘는 프롬프트는 표준 입력으로 간다(Windows 명령줄 한도) — 기본 작업의 프롬프트(2만 자 + 첨부 경로)는 전처럼 인자', async () => {
    const long = '가'.repeat(40_000);
    const call = cliCall({ system: '지시문', tune: tuneOf('rnd.revise') }, long);
    assert.deepEqual(call.args.slice(0, 3), ['-p', '--output-format', 'json']);
    assert.equal(call.stdin, long);
    assert.ok(!call.args.includes(long));
    const short = cliCall({ system: '지시문', tune: tuneOf('rnd.revise') }, '짧은 글');
    assert.deepEqual([short.args.slice(0, 2), short.stdin], [['-p', '짧은 글'], '']);
    // 기본 작업은 다리가 자른 가장 긴 입력(2만 자)에 첨부 여섯 장의 경로가 붙어도 전처럼 인자다.
    const png = { name: 'r.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' };
    const most = cliCall({ system: '지시문' }, 'ㄱ'.repeat(20_000), Array(6).fill(png));
    assert.deepEqual([most.args[0], most.args[1].startsWith('ㄱ'.repeat(20_000)), most.stdin], ['-p', true, '']);
    most.cleanup();
  });
  await ta('handle 은 작업의 한도에서 입력을 자른다 — rnd 작업 15만 자, search.room 2만 자 — run 이 받는 task 에 tune 이 든다', async () => {
    const seen = {};
    const run = async (task, input) => { seen.task = task; seen.input = input; return { data: {} }; };
    const log = () => {};
    await handle({ task: 'rnd.extract', input: 'ㄱ'.repeat(160_000) }, { log, run });
    assert.deepEqual([seen.input.length, seen.task.tune.effort, seen.task.tune.timeoutMs], [150_000, 'medium', 600_000]);
    await handle({ task: 'rnd.revise', input: 'ㄱ'.repeat(140_000) }, { log, run });
    assert.equal(seen.input.length, 140_000);
    await handle({ task: 'search.room', input: 'ㄴ'.repeat(25_000) }, { log, run });
    assert.deepEqual([seen.input.length, seen.task.tune], [20_000, DEFAULT_TUNE]);
  });
  await ta('rnd 작업의 첨부(작은 PDF)는 글자를 먼저 뽑지 않고 그대로 간다(TEXT_FIRST 아님)', async () => {
    assert.deepEqual(['rnd.extract', 'rnd.revise'].filter((n) => TEXT_FIRST.has(n)), []);
    let seen;
    await handle({ task: 'rnd.extract', input: '사업계획서', files: [pdf] }, {
      log: () => {}, text: async () => assert.fail('부르면 안 됨'), run: async (_t, input, files, opts) => { seen = { input, files, opts }; return { data: {} }; },
    });
    assert.deepEqual(seen, { input: '사업계획서', files: [pdf], opts: { lean: false } });
  });
}

// 2026-12-23 사용자 지정: "사용자가 예로 spark 하면,, 없는 경우 에이전트가 조사해서 리스트 갖어오고 플랜도 캡쳐해서 갖어와서 첨부로 넣어줘야지"
console.log('구독 요금 조사(subPlans)만 웹 도구(WebSearch·WebFetch)를 받는다 — 다른 작업의 인자는 그대로이고, 웹 없이 답하는 길로 내려가지 않는다');
{
  const { runClaude, WEB_TASKS, jsonOf } = await import('../native/host.mjs');
  const { TASKS: SPEC } = await import('../src/input.js');
  const png = { name: '요금표.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' };
  const flag = (call, name) => call.args[call.args.indexOf(name) + 1];
  /** handle 이 run 에 넘기는 작업 객체(다리의 TASKS 항목). */
  const taskOf = async (name) => {
    let seen;
    await handle({ task: name, input: 'x' }, { log: () => {}, run: async (task) => { seen = task; return { data: {} }; } });
    return seen;
  };
  const web = await taskOf('subPlans');
  const INPUT = '오늘은 2026-12-23 입니다.\n서비스 이름: spark';

  await ta('웹 작업은 subPlans 하나뿐이다 — 다리의 작업 항목에 web 이 붙는 것도 그것뿐', async () => {
    assert.deepEqual([...WEB_TASKS], ['subPlans']);
    assert.equal(web.web, true);
    for (const name of Object.keys(SPEC).filter((n) => n !== 'subPlans')) assert.equal('web' in await taskOf(name), false, name);
  });
  await ta('인자: 내장 도구는 WebSearch·WebFetch 둘만(--tools), 그 둘은 묻지 않고 쓰고(--allowedTools) 그 밖에 묻는 것은 거절한다 — 사용자 설정·MCP·세션 기록은 싣지 않는다', async () => {
    const call = cliCall(web, INPUT);
    assert.deepEqual(call.args, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--model', 'claude-opus-5-5', '--effort', 'medium', '--system-prompt', web.system, '--exclude-dynamic-system-prompt-sections',
      '--safe-mode', '--strict-mcp-config', '--no-session-persistence',
      '--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch', '--permission-prompts', 'none']);
    assert.ok(!call.args.some((a) => /^(Read|Bash|Write|Edit|Glob|Grep|Task)$/.test(a)) && !call.args.includes('--disallowedTools'), '다른 도구는 이름조차 없다');
    assert.deepEqual(JSON.parse(call.stdin).message.content, [{ type: 'text', text: INPUT }]);
    // 조사는 몇 분 걸린다(src/tasktune.js). 조사 뒤의 마지막 답에서 JSON 을 꺼낸다(loose).
    assert.deepEqual([call.limitMs, call.loose, call.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC], [240_000, true, '1']);
    assert.match(web.system, /공식 요금 페이지/);
  });
  await ta('웹 작업은 어떻게 불러도 같은 인자다 — 웹 도구가 없는 인자(다시 부르는 길·Read 로 읽히는 길)는 만들어지지 않고 첨부도 싣지 않는다', async () => {
    const want = cliCall(web, INPUT).args;
    for (const [files, opts] of [[[], { direct: true }], [[], { direct: false }], [[png], {}], [[png], { direct: true }]]) {
      const call = cliCall(web, INPUT, files, opts);
      assert.deepEqual(call.args, want);
      assert.ok(!call.stdin.includes('AAAA') && !call.args.join(' ').includes('Read 도구'));
    }
  });
  await ta('다른 작업의 인자는 한 글자도 바뀌지 않았다 — 바로 싣는 길은 --tools "" , 다시 부르는 길은 웹 도구를 막는다', async () => {
    const plain = { system: '지시문' };
    assert.deepEqual(cliCall(plain, '글', [], { direct: true }).args, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--model', 'claude-opus-5-5', '--effort', 'low', '--system-prompt', '지시문', '--exclude-dynamic-system-prompt-sections',
      '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--tools', '']);
    assert.deepEqual(cliCall(plain, '글').args, ['-p', '글', '--output-format', 'json',
      '--model', 'claude-opus-5-5', '--effort', 'low', '--system-prompt', '지시문', '--exclude-dynamic-system-prompt-sections',
      '--disallowedTools', 'Bash', 'Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebFetch', 'WebSearch', 'Task']);
    assert.equal('loose' in cliCall(plain, '글', [], { direct: true }), false);
    // 명세의 다른 작업도 같다 — 웹 도구 이름은 막는 목록에만 나온다.
    for (const name of ['search.room', 'receipt', 'diagnose', 'gongmun.purchase', 'gongmunAgent.purchase', 'mailAsk']) {
      const t = await taskOf(name);
      assert.equal(flag(cliCall(t, '글', [], { direct: true }), '--tools'), '', name);
      const tool = cliCall(t, '글');
      assert.ok(!tool.args.includes('--tools') && !tool.args.includes('--permission-prompts') && tool.args.indexOf('WebSearch') > tool.args.indexOf('--disallowedTools'), name);
    }
  });
  await ta('한 번만 부른다 — 실패해도(다시 해 볼 만한 실패여도) 웹 없는 길로 다시 부르지 않고 그대로 실패다', async () => {
    const calls = [];
    const logged = [];
    const run = (task, input, files, opts) => runClaude(task, input, files, { ...opts, call: async (c) => {
      calls.push(c);
      throw Object.assign(new Error('모델이 JSON 을 돌려주지 않았습니다.'), { detail: { costUsd: 0.2 }, timing: { ms: 5 } });
    } });
    const r = await handle({ task: 'subPlans', input: INPUT, files: [png] }, { log: (e) => logged.push(e), run });
    assert.deepEqual(r, { ok: false, error: '모델이 JSON 을 돌려주지 않았습니다.' });
    assert.equal(calls.length, 1);
    assert.equal(flag(calls[0], '--tools'), 'WebSearch,WebFetch');
    assert.deepEqual(logged.at(-1).cli, [{ path: 'web', error: '모델이 JSON 을 돌려주지 않았습니다.', ms: 5, costUsd: 0.2 }]);
    assert.equal('files' in logged.at(-1), false, '첨부는 받지 않는다');
  });
  await ta('잘되면 답과 비용을 돌려주고 기록에 웹 길(web)의 시간이 남는다', async () => {
    const data = { service: 'Spark Mail', provider: 'Readdle', url: 'https://sparkmailapp.com/pricing', plans: [{ plan: 'Plus', price: 10, currency: 'USD', cycle: 'month', vat: null }], note: null };
    const logged = [];
    const calls = [];
    const run = (task, input, files, opts) => runClaude(task, input, files, { ...opts, call: async (c) => { calls.push(c); return { data, costUsd: 0.14, timing: { ms: 32000, turns: 3 } }; } });
    const r = await handle({ task: 'subPlans', input: INPUT }, { log: (e) => logged.push(e), run });
    assert.deepEqual(r, { ok: true, data, costUsd: 0.14 });
    assert.deepEqual([calls.length, logged.at(-1).cli, logged.at(-1).input], [1, [{ path: 'web', ms: 32000, turns: 3 }], INPUT]);
    // 입력은 서비스 이름과 주소 힌트뿐이다 — 1,000자에서 자른다.
    await handle({ task: 'subPlans', input: 'ㄱ'.repeat(3000) }, { log: () => {}, run });
    assert.equal(JSON.parse(calls.at(-1).stdin).message.content[0].text.length, 1000);
  });
  await ta('조사 뒤의 마지막 답에서 JSON 을 꺼낸다(loose) — 앞뒤에 붙은 말과 코드 펜스를 벗긴다. 다른 작업은 전처럼 통째로 JSON 이어야 한다', async () => {
    const said = '플랜 2줄을 공식 페이지에서 확인했습니다.\n\n{"service":"Perplexity","plans":[{"plan":"Max","price":200}]}';
    const want = { service: 'Perplexity', plans: [{ plan: 'Max', price: 200 }] };
    assert.deepEqual(jsonOf(said, true), want);
    assert.deepEqual(jsonOf('정리했습니다.\n```json\n{"service":"Perplexity","plans":[{"plan":"Max","price":200}]}\n```\n출처는 위와 같습니다.', true), want);
    assert.deepEqual(jsonOf('```json\n{"a":1}\n```', true), { a: 1 });
    assert.throws(() => jsonOf(said), SyntaxError);
    assert.throws(() => jsonOf('요금을 찾지 못했습니다.', true), SyntaxError);
    assert.deepEqual(jsonOf('```json\n{"a":1}\n```'), { a: 1 });
  });
}

// 2026-12-23 사용자 지정: "url 이나 로컬 경로를 줘도 받아서 처리할 수 있어야지"
console.log('이 PC 의 파일을 경로로 읽어 보낸다(fileRead — native/localfile.mjs) — PDF 와 그림만, 10MB 까지, 조각으로');
{
  const { fileRead, localPath, sniffType, FILE_CHUNK, FILE_MAX, FILE_TYPES } = await import('../native/localfile.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'krs-fileread-'));
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('그림 내용')]);
  const PDF = Buffer.from('%PDF-1.7\n요금표 내용\n%%EOF');
  const put = (name, bytes) => { const p = path.join(dir, name); fs.writeFileSync(p, bytes); return p; };
  const pdf = put('LLM 서비스 구독 플랜.pdf', PDF);
  const png = put('plan.PNG', PNG);

  await ta('PDF·그림을 읽어 이름·형식·크기와 내용(base64)을 돌려준다 — 확장자는 대소문자를 가리지 않는다', async () => {
    assert.deepEqual(fileRead({ path: pdf }), { ok: true, file: { name: 'LLM 서비스 구독 플랜.pdf', type: 'application/pdf', size: PDF.length }, base64: PDF.toString('base64'), next: null });
    assert.deepEqual(fileRead({ path: png }), { ok: true, file: { name: 'plan.PNG', type: 'image/png', size: PNG.length }, base64: PNG.toString('base64'), next: null });
    assert.deepEqual([FILE_CHUNK, FILE_MAX, Object.keys(FILE_TYPES)], [600 * 1024, 10 * 1024 * 1024, ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif']]);
    assert.equal(FILE_CHUNK % 3, 0, '조각의 base64 를 그대로 이어 붙일 수 있다');
  });
  await ta('경로의 여러 꼴 — 따옴표로 싼 것("경로로 복사")·file:/// 주소·맨 앞의 %환경변수%·~ 를 받는다', async () => {
    const at = { home: dir, env: { USERPROFILE: dir, KRS_EMPTY: '' } };
    const name = path.basename(pdf);
    const fileUrl = new URL(`file:///${pdf.replace(/\\/g, '/').replace(/^\//, '')}`).href;
    for (const p of [`"${pdf}"`, `'${pdf}'`, `  ${pdf}  `, fileUrl, `%USERPROFILE%\\${name}`, `%userprofile%/${name}`, `~\\${name}`, `~/${name}`]) {
      const r = fileRead({ path: p }, at);
      assert.deepEqual([r.ok, r.file?.name, r.base64], [true, name, PDF.toString('base64')], p);
    }
    assert.equal(localPath(`"${pdf}"`), path.normalize(pdf));
    // 절대 경로가 아니면 받지 않는다 — 다리가 어느 폴더에서 떴는지에 기대지 않는다.
    for (const p of ['plan.pdf', '.\\plan.pdf', '..\\..\\plan.pdf', '%NOPE%\\plan.pdf', '~plan.pdf', 'file:///', 'https://example.com/plan.pdf', `"${pdf}`.slice(0, 1), 'C:plan.pdf']) {
      assert.equal(localPath(p, at), '', p);
    }
    if (process.platform === 'win32') {
      for (const p of ['\\Users\\x\\plan.pdf', '\\\\.\\pipe\\x.pdf', '\\\\?\\C:\\x\\plan.pdf']) assert.equal(localPath(p, at), '', p);
      assert.equal(localPath('\\\\nas\\share\\plan.pdf', at), '\\\\nas\\share\\plan.pdf', '공유 폴더는 받는다');
    }
  });
  await ta('큰 파일은 조각으로 — next 를 따라 끝까지 읽으면 원본과 같다', async () => {
    const big = Buffer.concat([PDF, Buffer.alloc(5000, 7)]);
    const p = put('big.pdf', big);
    const parts = [];
    for (let offset = 0, n = 0; offset != null && n < 50; n++) {
      const r = fileRead({ path: p, offset }, { chunk: 1500 });
      assert.deepEqual([r.ok, r.file], [true, { name: 'big.pdf', type: 'application/pdf', size: big.length }]);
      parts.push(Buffer.from(r.base64, 'base64'));
      offset = r.next;
    }
    assert.equal(parts.length, Math.ceil(big.length / 1500));
    assert.ok(Buffer.concat(parts).equals(big));
    assert.equal(Buffer.from(parts.map((b) => b.toString('base64')).join(''), 'base64').length, big.length, '조각의 base64 를 이어 붙여도 같다');
    assert.deepEqual(fileRead({ path: p, offset: big.length }), { ok: false, error: '파일의 끝을 넘었습니다.' });
  });
  await ta('받지 않는 것은 까닭을 적어 거절한다 — 다른 형식·폴더·없는 파일·빈 파일·너무 큰 파일·내용이 PDF 나 그림이 아닌 파일', async () => {
    const refused = (msg, opts) => { const r = fileRead(msg, opts); assert.equal(r.ok, false, JSON.stringify(msg)); assert.deepEqual(Object.keys(r), ['ok', 'error']); return r.error; };
    assert.equal(refused({}), '파일 경로가 비어 있습니다.');
    assert.equal(refused({ path: '   ' }), '파일 경로가 비어 있습니다.');
    assert.equal(refused({ path: 'plan.pdf' }), '전체 경로를 적어 주세요(예: C:\\Users\\…\\요금표.pdf).');
    assert.equal(refused({ path: put('secret.txt', '비밀') }), '받을 수 없는 형식입니다(.txt) — PDF 와 그림(png·jpg·webp·gif)만 받습니다.');
    assert.equal(refused({ path: put('id_rsa', '비밀') }), '받을 수 없는 형식입니다(확장자 없음) — PDF 와 그림(png·jpg·webp·gif)만 받습니다.');
    assert.equal(refused({ path: put('견적서.docx', 'PK') }), '받을 수 없는 형식입니다(.docx) — PDF 와 그림(png·jpg·webp·gif)만 받습니다.');
    assert.equal(refused({ path: path.join(dir, '없는 파일.pdf') }), '파일을 찾지 못했습니다 — 경로를 확인하세요.');
    fs.mkdirSync(path.join(dir, '폴더.pdf'));
    assert.equal(refused({ path: path.join(dir, '폴더.pdf') }), '폴더입니다 — 파일의 경로를 적어 주세요.');
    assert.equal(refused({ path: put('empty.pdf', '') }), '빈 파일입니다.');
    assert.equal(refused({ path: pdf }, { max: 10 }), '파일이 너무 큽니다(0.0MB) — 0.0MB 까지 받습니다.');
    assert.equal(refused({ path: put('huge.png', Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)])) }, { max: 1024 * 1024 }), '파일이 너무 큽니다(2.0MB) — 1MB 까지 받습니다.');
    // 이름만 .pdf 인 글 파일(설정·키)은 읽지 않는다.
    assert.equal(refused({ path: put('비밀.pdf', 'API_KEY=sk-ant-…') }), '파일 내용이 PDF 나 그림이 아닙니다(.pdf).');
  });
  await ta('형식은 확장자로 정하되 내용이 다른 형식이면 내용을 따른다(이름은 .jpg 인데 png) — 머리로 다섯 형식을 가린다', async () => {
    assert.equal(fileRead({ path: put('screenshot.jpg', PNG) }).file.type, 'image/png');
    assert.deepEqual([PNG, PDF, Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('GIF89a..'), Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8 '), Buffer.from('\n\n%PDF-1.4'), Buffer.from('MZ\x90'), Buffer.alloc(0)].map(sniffType),
      ['image/png', 'application/pdf', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', '', '']);
  });
  await ta('다리의 작업 fileRead — 기록에는 경로·크기·형식만 남고 내용은 남지 않는다. 다음 조각은 적지 않고 거절은 적는다', async () => {
    const logged = [];
    const log = (e) => logged.push(e);
    const r = await handle({ task: 'fileRead', path: `"${pdf}"` }, { log });
    assert.deepEqual(r, { ok: true, file: { name: path.basename(pdf), type: 'application/pdf', size: PDF.length }, base64: PDF.toString('base64'), next: null });
    assert.deepEqual(logged, [{ task: 'fileRead', ok: true, path: `"${pdf}"`, size: PDF.length, type: 'application/pdf' }]);
    assert.ok(!JSON.stringify(logged).includes(PDF.toString('base64')));
    // 조각마다 적으면 기록이 그것으로 찬다 — 첫 조각만 적는다.
    await handle({ task: 'fileRead', path: pdf, offset: 3 }, { log });
    assert.equal(logged.length, 1);
    const bad = await handle({ task: 'fileRead', path: path.join(dir, 'secret.txt') }, { log });
    assert.deepEqual([bad.ok, logged.length, logged.at(-1).ok, logged.at(-1).error], [false, 2, false, bad.error]);
    assert.deepEqual(await handle({ task: 'fileRead' }, { log }), { ok: false, error: '파일 경로가 비어 있습니다.' });
    // 갈아 끼운 읽기에 메시지가 그대로 간다
    assert.deepEqual(await handle({ task: 'fileRead', path: 'x', offset: 600 }, { log: () => {}, file: (m) => ({ ok: true, file: { name: 'x', type: 'image/png', size: 1 }, got: [m.path, m.offset] }) }),
      { ok: true, file: { name: 'x', type: 'image/png', size: 1 }, got: ['x', 600] });
  });
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log('파일');
{
  const dir = path.join(tmp, 'unit');
  writeLog({ task: 'parse', ok: true, n: 1 }, dir);
  writeLog({ task: 'parse', ok: false, n: 2 }, dir);
  const file = path.join(dir, dayName(new Date()));

  await ta('오늘 날짜 파일에 한 줄씩 붙인다', async () => {
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    assert.equal(lines.length, 2);
    assert.equal(JSON.parse(lines[1]).n, 2);
    assert.ok(JSON.parse(lines[0]).at);
  });

  fs.writeFileSync(path.join(dir, '2026-01-01.jsonl'), `${JSON.stringify({ n: 0 })}\n`);
  fs.appendFileSync(file, '{"n": 3, "반쯤');
  await ta('최근 것부터 모아 오래된 순으로 돌려준다 (날짜 파일을 넘나든다)', async () =>
    assert.deepEqual(tailLogs(3, dir).map((e) => e.n), [0, 1, 2]));
  await ta('반쯤 쓰인 줄은 건너뛴다', async () => assert.equal(tailLogs(50, dir).length, 3));
  await ta('한 번에 50건까지만', async () => {
    const many = path.join(tmp, 'many');
    for (let i = 0; i < 80; i++) writeLog({ n: i }, many);
    const got = tailLogs(999, many);
    assert.equal(got.length, 50);
    assert.equal(got.at(-1).n, 79);
  });
  await ta('1MB 한도 안으로 줄인다', async () => {
    const fat = path.join(tmp, 'fat');
    for (let i = 0; i < 50; i++) writeLog({ n: i, pad: '가'.repeat(20000) }, fat);
    const got = tailLogs(50, fat);
    assert.ok(Buffer.byteLength(JSON.stringify(got)) <= 512 * 1024);
    assert.equal(got.at(-1).n, 49);
  });
  await ta('폴더가 없으면 빈 목록', async () => assert.deepEqual(tailLogs(5, path.join(tmp, 'none')), []));
  await ta('기록을 못 써도 예외를 내지 않는다', async () => {
    const blocker = path.join(tmp, 'blocker');
    fs.writeFileSync(blocker, '');      // 파일 아래에 폴더를 만들 수 없다
    writeLog({ n: 1 }, path.join(blocker, 'logs'));
  });

  await ta('보관 기간(14일)이 지난 파일만 지운다', async () => {
    const now = new Date(2026, 8, 16, 12);
    const keep = path.join(tmp, 'prune');
    fs.mkdirSync(keep);
    // slow-날짜-시각.txt 는 느린 호출의 까닭을 짚으려고 남긴 claude CLI 의 디버그 기록이다 — 날짜별 기록과 같은 기한으로 지운다.
    for (const f of ['2026-08-01.jsonl', '2026-09-01.jsonl', '2026-09-02.jsonl', '2026-09-16.jsonl', 'notes.txt', 'slow-2026-09-01-214346.txt', 'slow-2026-09-16-090000.txt']) {
      fs.writeFileSync(path.join(keep, f), '');
    }
    pruneLogs(keep, now);
    assert.deepEqual(fs.readdirSync(keep).sort(), ['2026-09-02.jsonl', '2026-09-16.jsonl', 'notes.txt', 'slow-2026-09-16-090000.txt']);
  });
}

console.log('실제 프로세스로 (크롬이 띄우는 것처럼)');
{
  const dir = path.join(tmp, 'e2e');

  /** 다리를 띄워 메시지 하나를 보내고 응답 하나를 받는다. */
  function roundTrip(msg) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env, KRS_BRIDGE_LOG_DIR: dir, CLAUDE_BIN: process.execPath };
      delete env.KRS_HOST_NO_MAIN;
      const child = spawn(process.execPath, [HOST], { env, windowsHide: true });
      const timer = setTimeout(() => { child.kill(); reject(new Error('다리가 20초 안에 답하지 않았습니다')); }, 20_000);
      let acc = Buffer.alloc(0);
      child.stdout.on('data', (d) => {
        acc = Buffer.concat([acc, d]);
        if (acc.length < 4 || acc.length < 4 + acc.readUInt32LE(0)) return;
        clearTimeout(timer);
        const size = acc.readUInt32LE(0);
        assert.equal(acc.length, 4 + size, 'stdout 에 응답 말고 다른 것이 섞였다');
        child.kill();
        resolve(JSON.parse(acc.subarray(4, 4 + size).toString('utf8')));
      });
      child.on('error', reject);
      const body = Buffer.from(JSON.stringify(msg), 'utf8');
      const len = Buffer.alloc(4);
      len.writeUInt32LE(body.length, 0);
      child.stdin.write(Buffer.concat([len, body]));
    });
  }

  const res = await roundTrip({ task: 'search.room', input: '내일 회의실' });
  await ta('claude 가 실패하면 실패로 답한다', async () => {
    assert.equal(res.ok, false);
    assert.ok(res.error);
  });
  await ta('그 실패가 파일에 남는다 (종료 코드·stderr 포함)', async () => {
    const line = JSON.parse(fs.readFileSync(path.join(dir, dayName(new Date())), 'utf8').trim().split('\n').at(-1));
    assert.equal(line.task, 'search.room');
    assert.equal(line.ok, false);
    assert.notEqual(line.exitCode, 0);
    assert.match(line.stderr, /bad option/);
    assert.equal(line.input, '내일 회의실');
  });
  // 2026-10-05 사용자 지정: "호출이 왜 느린지 테스트 해줘" — 80초가 걸린 호출이 한 번 있었는데 전체 시간만 남아 까닭을 못 짚었다.
  await ta('claude 를 부른 차례마다 어느 길로 얼마나 걸렸는지 기록에 남는다 — 느린 호출이 어디서 걸렸는지 본다', async () => {
    const line = JSON.parse(fs.readFileSync(path.join(dir, dayName(new Date())), 'utf8').trim().split('\n').at(-1));
    // 글 작업도 빠른 길(direct)을 먼저 부르고, 안 되면 전의 길(tool)로 다시 부른다 — 둘 다 남는다.
    assert.deepEqual(line.cli.map((c) => [c.path, typeof c.ms, typeof c.error]), [['direct', 'number', 'string'], ['tool', 'number', 'string']]);
    assert.ok(line.cli[0].ms + line.cli[1].ms <= line.ms, '차례의 시간은 전체 시간 안이다');
    assert.match(line.direct, /bad option/, '빠른 길이 왜 안 됐는지도 남는다');
    assert.equal(fs.readdirSync(os.tmpdir()).filter((f) => /^krs-cli-\d+-\d+\.txt$/.test(f) && Date.now() - fs.statSync(path.join(os.tmpdir(), f)).mtimeMs < 60_000).length, 0, 'CLI 의 디버그 임시 파일을 남기지 않는다');
  });
  await ta('성공한 호출에는 글자 뽑기에 든 시간(textMs)과 claude 호출의 단계별 시간(cli)이 남는다', async () => {
    const logged = [];
    const cli = [{ path: 'direct', ms: 5600, startMs: 900, answerMs: 4700, resultMs: 4750, apiMs: 3700, selfMs: 3800, turns: 1, events: { 'system/init': 1, assistant: 1, result: 1 } }];
    const r = await handle({ task: 'receipt', input: '출장 정보', files: [{ name: 'a.png', type: 'image/png', dataUrl: 'data:image/png;base64,AAAA' }] }, {
      log: (e) => logged.push(e), text: async (input, files) => ({ input, files, read: ['a.png: OCR 10자'], lean: false }),
      run: async () => ({ data: { total: 1 }, costUsd: 0.01, attach: 'direct', cli }),
    });
    assert.equal(r.ok, true);
    assert.deepEqual([typeof logged[0].textMs, logged[0].cli, logged[0].attach, logged[0].read], ['number', cli, 'direct', ['a.png: OCR 10자']]);
    // 글 작업에는 글자 뽑기가 없다
    await handle({ task: 'search.room', input: '내일 회의실' }, { log: (e) => logged.push(e), run: async () => ({ data: {}, costUsd: 0 }) });
    assert.deepEqual(['textMs' in logged[1], 'cli' in logged[1]], [false, false]);
  });

  const logs = await roundTrip({ task: 'logs', limit: 10 });
  await ta('logs 작업이 방금 그 기록을 돌려준다', async () => {
    assert.equal(logs.ok, true);
    assert.equal(logs.entries.at(-1).input, '내일 회의실');
  });

  const ping = await roundTrip({ task: 'ping' });
  await ta('ping 은 그대로 되고 기록은 늘지 않는다', async () => {
    assert.deepEqual(ping, { ok: true, pong: true, help: true });
    assert.equal(fs.readFileSync(path.join(dir, dayName(new Date())), 'utf8').trim().split('\n').length, 1);
  });
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n통과 ${pass}건`);
