import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { opinionClock } from '../src/opiniontime.js';

test('건마다 만들거나 불러온 시각을 구별하고 패널을 열어 둬도 자동 갱신한다', t => {
  const { window } = new JSDOM('<time data-opinion-time></time><time data-opinion-time></time>');
  const at = Date.parse('2026-12-15T04:05:00+09:00');
  let now = at;
  t.mock.method(Date, 'now', () => now);
  let tick;
  t.mock.method(globalThis, 'setInterval', (cb, interval) => {
    assert.equal(interval, 60_000);
    tick = cb;
    return 1;
  });
  const clock = opinionClock(window.document.body);
  t.after(() => { clock.stop(); window.close(); });
  const [a, b] = window.document.querySelectorAll('time');
  clock.show(a, { createdAt: at });
  clock.show(b, { importedAt: at - 3_600_000 });
  assert.equal(a.textContent, '방금 생성');
  assert.match(a.title, /2026.*12.*15.*4:05.*한국/);
  assert.equal(b.textContent, '1시간 전 불러옴');
  for (const [minutes, label] of [[8, '8분 전'], [125, '2시간 전'], [1441, '1일 전']]) {
    now = at + minutes * 60_000;
    tick();
    assert.equal(a.textContent, label + ' 생성');
  }
  clock.show(a, {});
  clock.show(b, null);
  tick();
  assert.equal(a.textContent, '생성 시각 미기록');
  assert.equal(a.title, '');
  assert.ok(b.hidden);
});
