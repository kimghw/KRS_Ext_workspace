// 전자결재 목록과 본문 모두 가상 자료다. 실제 조회·첨부 읽기·문서 변경은 하지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { findConsultPrior } from '../src/consultprior.js';
import { RESEARCH_FORM } from '../src/gmlist.js';

globalThis.DOMParser = new JSDOM('').window.DOMParser;
const request = {
  project: { name: '가상 수조 모형 검증', alias: '수조', job: 'RND-81-2031' },
  assignments: [
    { address: 'one@example.org', topics: ['모형 재질 선정', '구조 검증', '수조 시험 결과보고서 외 1건'] },
    { address: 'two@example.org', topics: ['구조 검증', '측정 장비 영문안'] },
  ],
  names: ['가상일(가상학교)', '가상이'], sentAt: '2031-02-07T16:00:00Z',
};
const prior = {
  id: 'DOC-2031-000021', form: RESEARCH_FORM, box: 'finished', status: '발송', flow: '7',
  title: '수조 과제 수행을 위한 전문가 자문 품의(모형 검증)', date: '2031-02-05', done: '2031-02-08',
};
const docNo = 'TEST100-42-2031';
const page = [
  '<span id="ctl00_ApplineInfoInReportKRTA1_lblDocumentNo">EA Id./Doc No.</span><span id="ctl00_ApplineInfoInReportKRTA1_lblDocumentCaption">' + docNo + '</span>',
  '<table><tr><th>Job Id.</th><td><span id="ctl00_ContentPlaceHolder_Content_lblJobID">RND00812031</span></td></tr>',
  '<tr><th>수신</th><td>가상삼 [연구지원팀]</td></tr>',
  '<tr><th>참 조</th><td>가상사 [연구지원팀]</td><th>참조</th><td></td></tr>',
  '<tr><td id="ctl00_ContentPlaceHolder_Content_tdEditorControl">',
  '<p>가. 과제 개요</p><p>(1) 과 제 명 : 가상 수조 모형 검증</p>',
  '<p>나. 자문 개요</p><p>(1) 자문주제 : 모형 재질 선정 가이드라인 검토</p>',
  '<p>- 구조 검증 보고서 검토<br>[자문3] 측정 장비 영문안 검토</p><p>수조 시험 결과보고서 검토</p>',
  '<p>(2) 자문일자 : 2031.02.07. ~ 2031.02.13.</p><p>(3) 자문방식 : 서면</p>',
  '<p>(4) 자문위원 : 가상일(가상학교 교수) · 가상이</p><p>(5) 자 문 료 : 건별 지급</p>',
  '<table><tr><td>참조</td><td>가상오 [연구지원팀]</td></tr></table>',
  '</td></tr></table>',
].join('');

function fake({ rows = [prior], count = rows.length, html = page } = {}) {
  const calls = { lists: [], bodies: [] };
  const deps = {
    listBox: async options => { calls.lists.push(options); return { rows, count }; },
    fetch: async (url, init) => {
      calls.bodies.push({ url: new URL(url), method: init?.method || 'GET' });
      return { html: typeof html === 'function' ? html(new URL(url).searchParams.get('DOCID')) : html };
    },
  };
  return { calls, deps };
}

test('과제·안건·자문위원을 대조하고 목록 ID와 정식 공문번호를 구분한다', async () => {
  const { deps, calls } = fake();
  assert.deepEqual(await findConsultPrior(request, deps), {
    id: prior.id, docNo, title: prior.title, at: prior.done, reference: { name: '가상사', dept: '연구지원팀' },
  });
  const [{ box, from, to, formId, keyword, maxPages }] = calls.lists;
  assert.deepEqual([box, from, to, formId, keyword, maxPages], ['finished', '2031-01-08', '2031-02-08', RESEARCH_FORM, '자문', 2]);
  assert.equal(calls.bodies.length, 1);
  assert.equal(calls.bodies[0].method, 'GET');
  assert.equal(calls.bodies[0].url.searchParams.get('DOCID'), prior.id);
});

test('명단과 주제의 구분 기호가 달라도 같은 안건만 허용하고, 추가된 다른 안건은 거절한다', async () => {
  const html = page.replace(' · 가상이', ' 가상이').replace('<br>[자문3]', ' / ');
  assert.equal((await findConsultPrior(request, fake({ html }).deps)).docNo, docNo);
  const extra = html.replace('(2) 자문일자', '추가 검토 안건<br>(2) 자문일자');
  assert.equal(await findConsultPrior(request, fake({ html: extra }).deps), null);
});

test('과제·Job Id·안건 한 건·위원 한 명·시점 중 하나라도 어긋나면 연결하지 않는다', async () => {
  for (const [from, to] of [
    ['가상 수조 모형 검증', '가상 수조 모형 개량'], ['RND00812031', 'RND00822031'],
    ['모형 재질 선정', '모형 가공'], ['가상이', '가상이름'], ['2031.02.13.', '2031.02.07.'],
    [docNo, ''], [docNo, prior.id], ['자문 개요', '자문 결과'],
  ]) {
    assert.equal(await findConsultPrior(request, fake({ html: page.replace(from, to) }).deps), null, from);
  }
  for (const fields of [{ sentAt: '' }, { names: [] }, { assignments: [] }, { project: null }]) {
    const { deps, calls } = fake();
    assert.equal(await findConsultPrior({ ...request, ...fields }, deps), null);
    assert.equal(calls.lists.length, 0);
  }
});

test('후속 지급 품의·진행중·다른 양식·기간 밖은 목록에서 제외하고 원문 조회를 제한한다', async () => {
  const rows = [
    { title: '전문가 자문 완료 및 자문료 지급 품의' }, { title: '수조 시험 구매 품의' }, { flow: '3', status: '결재중' },
    { form: 'Other' }, { box: 'rejected' }, { date: '2030-01-01' }, { done: '2031-02-09' },
  ].map((patch, i) => ({ ...prior, ...patch, id: 'TEST-' + i }));
  for (const opts of [{ rows }, { count: 25 }, { rows: rows.map(({ id }) => ({ ...prior, id })) }]) {
    const { deps, calls } = fake(opts);
    assert.equal(await findConsultPrior(request, deps), null);
    assert.equal(calls.bodies.length, 0);
  }
});

test('일치한 공문이 여럿이면 중단하고, 카드에서 지정한 번호는 DOCID·정식 번호 모두 정확히 대조한다', async () => {
  const other = { ...prior, id: 'DOC-2031-000022' };
  const deps = fake({ rows: [prior, other], html: id => id === prior.id ? page : page.replace(docNo, 'TEST100-43-2031') }).deps;
  assert.equal(await findConsultPrior(request, deps), null);
  const specified = value => findConsultPrior({ ...request, docs: { before: { docNo: value } } }, deps);
  for (const value of [prior.id, docNo]) assert.equal((await specified(value)).docNo, docNo);
  assert.equal(await specified('TEST100-4'), null);
  assert.equal(await findConsultPrior({ ...request, docs: { after: { docNo } } }, deps), null);
});

test('연구지원팀 참조가 없거나 두 명이면 공문만 반환하고 수신·본문에 있는 다른 사람을 쓰지 않는다', async () => {
  for (const value of ['', '가상육 [다른팀]', '가상칠 [연구지원팀], 가상팔 [연구지원팀]']) {
    const result = await findConsultPrior(request, fake({ html: page.replace('가상사 [연구지원팀]', value) }).deps);
    assert.equal(result.docNo, docNo);
    assert.equal(result.reference, null);
  }
});

test('조회 실패와 로그인 만료에는 한 건이 먼저 일치해도 고르지 않는다', async () => {
  for (const failure of [() => { throw new Error('가상 연결 오류'); }, () => '<input id="tbUserId">']) {
    const { deps } = fake({ rows: [prior, { ...prior, id: 'TEST-2' }], html: id => id === prior.id ? page : failure() });
    await assert.rejects(findConsultPrior(request, deps), /가상 연결 오류|로그인/);
  }
});
