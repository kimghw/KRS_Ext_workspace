// 송부할 자문의 과제와 행정 담당 후보를 가짜 R&D 장부에서만 찾는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBook } from '../src/rnd.js';
import { consultAdmins, consultProject } from '../src/consultadmin.js';

const project = (fields) => normalizeBook({ projects: [{ name: '가상 과제', ...fields }] }).projects[0];
const link = (people, extra = {}) => ({ erp: { prjNo: 'P-1', staff: { people }, ...extra } });
const admin = { name: '가상일', role: '행정 담당' };
const other = { name: '가상이', role: '행정지원' };

test('자문 카드의 ID는 과제 ID와 구별하고 과제명·별칭은 공백과 대소문자를 빼고 하나만 일치해야 한다', () => {
  const p = project({ id: 'p1', name: '화재 예방', alias: 'AB' });
  const q = project({ id: 'p2', name: '다른 과제' });
  assert.equal(consultProject([p, q], { id: q.id, project: '화재예 방' }), p);
  assert.equal(consultProject([p, q], { project: 'a B' }), p);
  assert.equal(consultProject([p, q], { project: '' }), null);
  assert.equal(consultProject([p, q], { project: '화재' }), null);
  assert.equal(consultProject([p, { ...q, alias: '화재예방' }], { project: p.name }), null);
});

test('과제 식별자가 있으면 이름을 바꾼 뒤에도 찾고, 식별자가 충돌하거나 못 찾으면 같은 이름의 과제로 바꾸지 않는다', () => {
  const p = project({ id: 'p1', code: 'C-1', job: 'RND01', years: { 2: link([]) } });
  const q = project({ id: 'p2', code: 'C-2', job: 'RND02' });
  for (const fields of [{ projectId: 'p1' }, { jobId: 'rnd 01' }, { projectNo: 'C-1' }, { projectNo: 'P-1' }]) {
    assert.equal(consultProject([p, q], { project: '이전 이름', ...fields }), p);
  }
  assert.equal(consultProject([p, q], { projectId: 'p1', jobId: q.job }), null);
  assert.equal(consultProject([p], { project: p.name, projectNo: '없는 번호' }), null);
});

test('과제에 직접 적은 행정 담당을 우선하고, 여러 명이면 첫 사람으로 정하지 않는다', () => {
  const helper = { name: '가상삼', role: '연구지원', ref: true };
  const p = project({ support: [helper, { ...admin, ref: false }], start: '2026-01-01', years: { 1: link([other]) } });
  assert.deepEqual(consultAdmins(p, '2026-04-01'), [admin]);
  assert.deepEqual(consultAdmins(project({ support: [helper, admin, other] })), [admin, other]);
  assert.deepEqual(consultAdmins(project({ support: [helper] })), []);
  const legacy = [{ name: '가상일', role: '' }, { name: '가상이', role: '' }];
  assert.deepEqual(consultAdmins(project({ support: legacy.slice(0, 1) })), [legacy[0]]);
  assert.deepEqual(consultAdmins(project({ support: legacy })), legacy);
  assert.deepEqual(consultAdmins(project({ support: [helper, legacy[0]] })), []);
});

test('행정지원 명단이 비어 있으면 국내 발송일에 해당하는 차년도의 rERP 행정 역할만 찾는다', () => {
  const p = project({ start: '2025-04-01', end: '2027-03-31', years: {
    1: link([admin]), 2: link([
      { name: '가상삼', role: '과제책임자' }, { name: '가상사', role: '참여연구원', erp: { monthly: 1 } },
      { name: '가상오', role: '지급한도' }, { name: '가상육', role: '' }, other,
    ]),
  } });
  assert.deepEqual(consultAdmins(p, '2026-03-31T14:59:59Z'), [admin]);
  assert.deepEqual(consultAdmins(p, Date.parse('2026-03-31T15:00:00Z')), [other]);
  assert.deepEqual(consultAdmins(p, '2027-04-01'), []);
  assert.deepEqual(consultAdmins(p, '2025-03-31'), []);
  assert.deepEqual(consultAdmins(p, '2026-02-30'), []);
  assert.deepEqual(consultAdmins(p), []);
  assert.deepEqual(consultAdmins({ ...p, calendar: true }, '2026-01-01'), [other]);
});

test('rERP 연차 기간과 참여 구간을 벗어난 사람 또는 기간이 모호한 명단은 쓰지 않는다', () => {
  const people = [{ ...admin, plan: [{ ym: '2026-06', from: '2026-06-03', to: '2026-06-20', amt: 0 }] }];
  const y = link(people, { stDt: '20260401', endDt: '20260615' });
  const p = project({ years: { 1: y } });
  assert.deepEqual(consultAdmins(p, '2026-06-02'), []);
  assert.deepEqual(consultAdmins(p, '2026-06-03'), [admin]);
  assert.deepEqual(consultAdmins(p, '2026-06-16'), []);
  assert.deepEqual(consultAdmins(project({ years: { 1: y, 2: y } }), '2026-06-03'), []);
  assert.deepEqual(consultAdmins(project({ years: { 1: link([admin]) } }), '2026-06-03'), []);
  const manual = link([], { staff: { people: [admin], src: 'manual' } });
  assert.deepEqual(consultAdmins(project({ start: '2026-01-01', years: { 1: manual } }), '2026-06-03'), []);
});
