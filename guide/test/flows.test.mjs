// 흐름(guide/flows)이 정말 있는 화면을 가리키는가 — 꼴, selector 에 나오는 이름이 패널의 소스에 있는가, 조건이 던지지 않는가, 가이드가 패널을 건드리지 않는가.
// 패널의 칸을 옮기거나 이름을 바꾸면 여기가 빨갛게 된다 — 그 갈래의 흐름을 같이 고친다(guide/CLAUDE.md).

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { FLOWS } from '../flows/index.js';
import { createLook } from '../look.js';
import { createEngine } from '../engine.js';
import { TAB_MODES } from '../../src/tabpick.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const js = (dir) => fs.readdirSync(path.join(ROOT, dir)).filter((f) => f.endsWith('.js')).map((f) => path.posix.join(dir, f));
const HTML = read('sidepanel.html');
/** 패널의 화면을 그리는 소스 — 가이드 자신은 뺀다(없어진 이름이 흐름 안에만 남아 있으면 잡아야 한다). */
const SOURCE = [HTML, ...['.', 'src', 'mailtrack', 'rndgen', 'rerp'].flatMap(js).map(read)].join('\n');

const DO = new Set(['click', 'choose', 'type', 'select', 'drop', 'drag', 'look']);
const MODES = [...TAB_MODES, 'settings'];
const everyStep = FLOWS.flatMap((s) => [...s.steps.map((x) => [s, x, 'steps']), ...(s.enter || []).map((x) => [s, x, 'enter'])]);
const nameOf = (s, x) => `${s.id}/${x.id || x.label}`;

test('장면의 꼴 — 이름은 하나뿐이고, 갈래마다 바탕 장면(when 없음)이 맨 끝에 하나 있다. 어느 탭에나 있는 것(any)은 맨 앞이다', () => {
  const ids = FLOWS.map((s) => s.id);
  assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), []);
  for (const s of FLOWS) {
    assert.ok(MODES.includes(s.mode) || s.mode === 'any', `${s.id}: 모르는 갈래 ${s.mode}`);
    assert.match(s.id, /^[a-z]+(\.[a-zA-Z0-9]+)+$/, s.id);
    for (const k of ['title', 'about']) assert.ok(typeof s[k] === 'string' && s[k].trim(), `${s.id}: ${k}`);
    assert.ok(Array.isArray(s.steps), `${s.id}: steps`);
    assert.ok((s.can || []).length <= 6, `${s.id}: 할 수 있는 일은 여섯까지`);
  }
  const wrong = MODES.map((mode) => {
    const own = FLOWS.filter((s) => s.mode === mode);
    const base = own.filter((s) => !s.when).map((s) => s.id);
    return base.length === 1 && base[0] === own.at(-1).id ? '' : `${mode}: 바탕 장면(when 없음)은 맨 끝에 하나 — 지금 ${base.join(', ') || '없음'}`;
  }).filter(Boolean);
  assert.deepEqual(wrong, []);
  const any = FLOWS.filter((s) => s.mode === 'any').map((s) => s.id);
  assert.deepEqual(FLOWS.slice(0, any.length).map((s) => s.id), any, '탭의 장면보다 먼저 봐야 만졌을 때 선다');
});

test('단계의 꼴 — 자리·할 일·시늉이 있고, 가는 길(enter)에는 끝났는지(done)가 있다. 글은 말풍선에 들 만큼 짧다', () => {
  const bad = [];
  for (const [s, x, kind] of everyStep) {
    const at = nameOf(s, x);
    if (!x.id || !x.at || !x.title || typeof x.say !== 'string') bad.push(`${at}: id·at·title·say`);
    if (!DO.has(x.do)) bad.push(`${at}: 모르는 시늉 ${x.do}`);
    if (kind === 'enter' && !x.done) bad.push(`${at}: enter 에는 done`);
    if (x.to && x.do !== 'drag') bad.push(`${at}: to 는 drag 에만`);
    if ((x.among || x.best) && x.do !== 'choose') bad.push(`${at}: among·best 는 choose 에만`);
    if ([...(x.title || '')].length > 34) bad.push(`${at}: 제목이 깁니다(${x.title.length})`);
    if ([...(x.say || '')].length > 130) bad.push(`${at}: 설명이 깁니다(${x.say.length})`);
    if (/undefined|\bselector\b|querySelector|\.js\b/.test(`${x.title} ${x.say} ${x.care || ''}`)) bad.push(`${at}: 사람에게 하는 말이 아닙니다`);
  }
  for (const s of FLOWS) {
    const ids = s.steps.map((x) => x.id);
    if (new Set(ids).size !== ids.length) bad.push(`${s.id}: 단계 이름이 겹칩니다`);
    for (const c of s.can || []) {
      if (!c.label || !(c.go || c.at)) bad.push(`${nameOf(s, c)}: label 과 go·at 하나`);
      if (c.go && !FLOWS.some((o) => o.id === c.go)) bad.push(`${nameOf(s, c)}: 없는 장면 ${c.go}`);
      if ([...(c.label || '')].length > 18) bad.push(`${nameOf(s, c)}: 이름이 깁니다`);
    }
    for (const x of s.qa || []) if (!x.q || !x.a || x.a.length > 260) bad.push(`${s.id}: 문답 '${x.q}'`);
  }
  assert.deepEqual(bad, []);
});

/** 흐름이 쓰는 selector 글 모두 — 글로 적은 자리와, 함수 안의 따옴표 글. */
function selectorsOf(s) {
  const out = [];
  const add = (where, v) => {
    if (!v) return;
    if (Array.isArray(v)) v.forEach((x) => add(where, x));
    else if (typeof v === 'string') out.push([where, v]);
    else if (typeof v === 'function') for (const m of String(v).matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) if (/[#.[]/.test(m[2])) out.push([where, m[2]]);
  };
  add(`${s.id}/when`, s.when);
  add(`${s.id}/key`, s.key);
  for (const x of [...s.steps, ...(s.enter || [])]) for (const k of ['at', 'among', 'best', 'to', 'when', 'done']) add(`${nameOf(s, x)}.${k}`, x[k]);
  for (const c of s.can || []) for (const k of ['at', 'when']) add(`${nameOf(s, c)}.${k}`, c[k]);
  return out;
}
const camel = (name) => name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
// 소스는 몇 MB 이고 흐름의 이름은 수천 번 나온다 — 소스를 이름마다 다시 훑지 않고 한 번만 훑어 담아 둔다.
const every = (re) => new Set([...SOURCE.matchAll(re)].map((m) => m[1]));
const IDS = every(/["'`#]([A-Za-z][\w-]*)(?=["'`\s,.:>\]])/g);
const WORDS = every(/(?<![\w-])([A-Za-z][\w-]*)/g);
const KEYS = every(/dataset\.(\w+)/g);
const VALUES = new Map();
const inSource = (text) => { if (!VALUES.has(text)) VALUES.set(text, SOURCE.includes(text)); return VALUES.get(text); };
/** selector 하나에서 패널의 소스에 없는 이름 — id·클래스·data 속성과 그 값. */
function missing(sel) {
  const lost = [];
  const plain = sel.replace(/\[[^\]]*\]/g, ' ');
  for (const [, id] of plain.matchAll(/#([A-Za-z][\w-]*)/g)) if (!IDS.has(id)) lost.push(`#${id}`);
  for (const [, cls] of plain.matchAll(/\.([A-Za-z][\w-]*)/g)) if (!WORDS.has(cls)) lost.push(`.${cls}`);
  for (const [, attr, , value] of sel.matchAll(/\[(data-[\w-]+)(?:[~|^$*]?=(["']?)([^"'\]]*)\2)?\]/g)) {
    if (!inSource(attr) && !KEYS.has(camel(attr.slice(5)))) lost.push(`[${attr}]`);
    else if (value && !inSource(value)) lost.push(`[${attr}=${value}]`);
  }
  return lost;
}

test('흐름의 selector 는 읽히는 것이고, 거기 나오는 id·클래스·data 속성은 패널의 소스에 있다', () => {
  const { document: page } = new JSDOM('<p class="a"></p>').window;   // 읽히는지만 본다 — 작은 문서면 된다
  const read = new Map();
  const readable = (sel) => {
    if (!read.has(sel)) { try { page.querySelectorAll(sel); read.set(sel, true); } catch { read.set(sel, false); } }
    return read.get(sel);
  };
  const bad = [];
  for (const s of FLOWS) {
    for (const [where, sel] of selectorsOf(s)) {
      if (!readable(sel)) bad.push(`${where}: 읽히지 않는 selector ${sel}`);
      else for (const name of missing(sel)) bad.push(`${where}: 패널에 없는 ${name} — ${sel}`);
    }
  }
  assert.deepEqual(bad, []);
});

/** 패널의 글 — 태그와 줄바꿈을 걷고 엔티티를 푼 것. 이름이 태그로 끊겨 있어도(‘공유 <b>폴더</b>’) 이어 읽는다. */
const SAID = [SOURCE, SOURCE.replace(/<[^>]*>/g, '')].map((t) => t.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ')).join('\n');

test('글에서 ‘ ’ 로 묶은 이름은 화면에 있는 글자다 — 없는 단추를 누르라고 하지 않는다(바뀌는 자리는 … 로 적는다)', () => {
  const bad = [];
  const see = (where, ...texts) => {
    for (const [, name] of texts.join('\n').matchAll(/‘([^’]+)’/g)) {
      if (!name.split('…').map((p) => p.replace(/\s+/g, ' ').trim()).filter(Boolean).every((p) => SAID.includes(p))) bad.push(`${where}: ‘${name}’`);
    }
  };
  for (const s of FLOWS) {
    see(s.id, s.title, s.about);
    for (const x of [...s.steps, ...(s.enter || [])]) see(nameOf(s, x), x.title, x.say, x.care || '');
    for (const c of s.can || []) see(nameOf(s, c), c.say || '', c.care || '');
    for (const x of s.qa || []) see(`${s.id}/물음`, x.q, x.a);
  }
  assert.deepEqual(bad, []);
});

test('빈 패널(스크립트 없이 읽은 sidepanel.html)에서 모든 장면의 조건·자리가 던지지 않고, 갈래마다 장면이 선다', () => {
  const { window } = new JSDOM(HTML);
  const doc = window.document;
  // 이 검사 동안 문서는 바뀌지 않는다 — 같은 selector 를 다시 찾지 않는다(jsdom 은 :has 가 든 것을 찾는 데 몇 ms 가 든다).
  const find = doc.querySelectorAll.bind(doc);
  const found = new Map();
  doc.querySelectorAll = (sel) => { if (!found.has(sel)) found.set(sel, find(sel)); return found.get(sel); };
  const look = createLook(doc);
  for (const mode of MODES) {
    const at = { mode: mode === 'settings' ? 'room' : mode, settings: mode === 'settings' };
    const engine = createEngine({ flows: FLOWS, look, where: () => at, strict: true });
    assert.notEqual(engine.view().phase, 'none', mode);
  }
  for (const s of FLOWS) {
    s.when?.(look);
    s.key?.(look);
    for (const c of s.can || []) { c.when?.(look); look.first(c.at); look.opener(c.at); }
    for (const x of [...s.steps, ...(s.enter || [])]) {
      x.when?.(look);
      x.done?.(look);
      look.first(x.at);
      look.opener(x.at);
    }
  }
});

test('가이드는 가리키기만 한다 — 패널의 칸에 값을 넣거나 단추를 누르거나 이벤트를 보내는 줄이 없다', () => {
  const files = [...js('guide'), ...js('guide/flows')];
  const bad = [];
  for (const f of files) {
    const text = read(f).split(/\r?\n/);
    text.forEach((line, i) => {
      const code = line.replace(/\/\/.*$/, '').replace(/^\s*\*.*$/, '');
      if (/\.(?:click|submit|requestSubmit|dispatchEvent|setRangeText)\(|\.checked\s*=[^=]|\.open\s*=[^=]/.test(code)) bad.push(`${f}:${i + 1} ${line.trim()}`);
      // 값을 넣는 것은 질문 창 자신의 입력칸(ask.js)뿐이다.
      if (/\.value\s*=[^=]/.test(code) && !(f === 'guide/ask.js' && /\binput\.value = ''/.test(code))) bad.push(`${f}:${i + 1} ${line.trim()}`);
      if (/\bchrome\.|\bfetch\(|XMLHttpRequest|localStorage/.test(code)) bad.push(`${f}:${i + 1} ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});
