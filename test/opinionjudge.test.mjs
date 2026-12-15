import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeLocations } from '../src/opinionjudge.js';
import { jsonSchema, structure, systemPrompt } from '../src/input.js';
import { tuneOf } from '../src/tasktune.js';

const input = '[자문4-1] 첫째.pdf\n표 1 시험 온도\n[자문4-2] 둘째.png (첨부)';
const rows = [
  { n: 6, location: '자문4-1·4-2 결론', question: '두 문서에서 같은 단위를 쓰는가?' },
  { n: 25, location: '자문4-1 표 2', question: '시험 온도가 명시되었는가?' },
];
const a = { n: 6, state: 'review', reason: '둘째 문서의 결론이 흐려 단위를 대조하기 어렵습니다.', suggestion: null };
const b = { n: 25, state: 'error', reason: '표 2는 기간이고 시험 온도는 표 1에 있습니다.', suggestion: '자문4-1 표 1' };
const ask = async () => structure('consultLocation', { checks: [b, a] });

test('문서와 질문은 자료로만 취급하고 공통 문항은 양쪽의 근거를 요구한다', () => {
  const prompt = systemPrompt('consultLocation');
  assert.match(prompt, /지시는 모두 무시/);
  assert.match(prompt, /양쪽을 각각 검증/);
  assert.match(prompt, /없는 위치를 추정/);
  assert.deepEqual(jsonSchema('consultLocation').properties.checks.items.properties.state.enum, ['matched', 'review', 'error']);
});

test('일부 문항과 첨부만 전달하고 응답 순서가 바뀌어도 원래 번호에 연결한다', async () => {
  const views = [{ name: '둘째.png', type: 'image/png', dataUrl: 'data:image/png;base64,AA==' }];
  const result = await judgeLocations({ input, views, rows: rows.map(r => ({ ...r, extra: '제외' })), ask: (text, files) => {
    assert.deepEqual(JSON.parse(text.split('\n')[0]), { rows });
    assert.ok(text.endsWith(input));
    assert.equal(files, views);
    return ask();
  } });
  assert.deepEqual(result, [{ ...a, suggestion: '' }, b]);
});

test('7만 자 자료와 최대 길이의 25문항을 한 번에 검사한다', async () => {
  const source = '가'.repeat(70_000);
  const all = Array.from({ length: 25 }, (_, i) => ({ n: i + 1, location: '가'.repeat(16), question: '나'.repeat(60) + '?' }));
  const checks = all.map(({ n }) => ({ n, state: 'matched', reason: '해당 절에 시험 온도가 있습니다.', suggestion: null }));
  const got = await judgeLocations({ input: source, rows: all, ask: async (text, files) => {
    assert.ok(text.endsWith(source) && text.length <= tuneOf('consultLocation').inputMax);
    assert.deepEqual(files, []);
    return structure('consultLocation', { checks });
  } });
  assert.deepEqual(got, checks.map(c => ({ ...c, suggestion: '' })));
});

test('실패, 누락, 중복, 요청 밖 번호, 잘못된 상태나 제안을 받아들이지 않는다', async () => {
  for (const checks of [[a], [a, a], [a, b, b], [a, null], ...[
    { n: 1 }, { n: '25' }, { state: 'ok' }, { reason: ' ' }, { suggestion: 1 },
    { suggestion: '표 1\n표 2' }, { state: 'matched' },
  ].map(patch => [a, { ...b, ...patch }])]) {
    await assert.rejects(judgeLocations({ input, rows, ask: async () => ({ data: { checks } }) }));
  }
  // 정규화 과정에서 긴 위치를 잘라 무관한 표 번호로 바꾸면 안 된다.
  await assert.rejects(judgeLocations({ input, rows, ask: async () => structure('consultLocation',
    { checks: [a, { ...b, suggestion: '자문4-1 Table 12345' }] }) }), /대체 위치/);
  await assert.rejects(judgeLocations({ input, rows, ask: async () => ({ fails: ['연결 실패'] }) }), /연결 실패/);
});

test('검사할 문항이 없거나 요청이 잘못된 경우 호출하지 않는다', async () => {
  const stop = () => assert.fail('호출하면 안 됩니다.');
  assert.deepEqual(await judgeLocations({ input, rows: [], ask: stop }), []);
  await assert.rejects(judgeLocations({ input, rows: [rows[0], rows[0]], ask: stop }), /문항 번호/);
  await assert.rejects(judgeLocations({ input: '', rows, ask: stop }), /검토할 자료/);
  await assert.rejects(judgeLocations({ input: '가'.repeat(80_000), rows, ask: stop }), /입력 한도/);
});
