// 자문 내역과 자문 파일 탭은 같은 건의 지급 기준을 편집한다. 금액은 자문 건 표와 같은 배정·계산을 쓴다.
import { assignedWorks } from './src/consult.js';
import { workTerms, workFee, WRITTEN, WRITTEN_FEE } from './src/consultfee.js';
import { won } from './src/gongmun.js';

const methods = [WRITTEN, '대면', '온라인'];
export const feeShortcuts = () => `<div class="gmc-bulk"><span>전체 적용</span>${methods.map(method =>
  `<button type="button" class="ghost small" data-all-method="${method}" aria-pressed="false">${method}</button>`).join('')}</div>`;

export function feeFields(index) {
  const name = '자문 ' + (index + 1) + '번';
  return `<div class="gmc-terms" data-work-terms>
    <div class="gmc-term-row">
      <select data-f="method" aria-label="${name} 방식"><option value="">기본</option>${methods.map(method => `<option>${method}</option>`).join('')}</select>
      <span data-written>1인 ${won(WRITTEN_FEE)} 고정</span>
      <select data-f="feeMode" aria-label="${name} 지급 기준"><option value="grade">등급별</option><option value="flat">동일 금액</option></select>
      <label data-time><input type="number" min="0.01" max="99" step="any" inputmode="decimal" data-f="hours" aria-label="${name} 시간" />시간</label>
      <label data-flat>1인<input type="text" data-f="fee" inputmode="numeric" autocomplete="off" aria-label="${name} 동일 금액(원)" />원</label>
    </div>
    <div class="gmc-term-sum"><span data-basis></span><strong data-subtotal></strong></div>
  </div>`;
}

export function feeList(model, esc) {
  if (!model.works.length) return '';
  return `<div class="gmc-fee-head"><strong>건별 자문료</strong><span class="gmc-sum" data-sum="fees"></span>${feeShortcuts()}</div>`
    + model.works.map((work, i) => `<div class="gmc-fee-item" data-work="${esc(work.id)}">
      <div class="gmc-term-name"><span class="gmc-no">${i + 1}</span><b data-work-title></b></div>${feeFields(i)}</div>`).join('');
}

function breakdown(work, people, model, draft) {
  const basis = new Map();
  const amounts = [];
  const terms = workTerms(work, model, draft);
  let total = 0;
  for (const expert of people) {
    const fee = workFee(work, expert, model, draft);
    total += fee;
    amounts.push(expert.name + ' · ' + won(fee));
    const label = terms.feeMode === 'flat' ? '' : (expert.grade || '기본') + ' ';
    const key = label + won(fee);
    basis.set(key, (basis.get(key) || 0) + 1);
  }
  return {
    ...terms,
    total: people.length ? won(total) : '미배정',
    text: [...basis].map(([key, n]) => key + ' × ' + n + '명').join(' · '),
    detail: amounts.join('\n'),
  };
}

export function paintFees(el, model, w) {
  const members = new Map(model.works.map(x => [x.id, []]));
  for (const e of model.experts) if (e.name.trim()) {
    for (const x of assignedWorks(model, e, w.files)) members.get(x.id)?.push(e);
  }
  const costs = new Map(model.works.map(x => [x.id, breakdown(x, members.get(x.id), model, w.draft)]));
  const methods = new Set([...costs.values()].map(t => t.method));
  for (const root of [el.fees, el.works]) {
    if (!root) continue;
    for (const button of root.querySelectorAll('[data-all-method]')) {
      button.setAttribute('aria-pressed', String(methods.size === 1 && methods.has(button.dataset.allMethod)));
    }
    for (const box of root.querySelectorAll('[data-work-terms]')) {
      const li = box.closest('[data-work]'), id = li.dataset.work;
      const x = model.works.find(w => w.id === id), terms = costs.get(id);
      if (!terms) continue;
      const title = li.querySelector('[data-work-title]');
      if (title) {
        const name = x.report || x.topic || '제목 없음';
        if (title.textContent !== name) title.textContent = title.title = name;
      }
      const field = name => box.querySelector(`[data-f="${name}"]`);
      const written = terms.method === WRITTEN;
      const flat = terms.feeMode === 'flat';
      box.querySelector('[data-written]').hidden = !written;
      field('feeMode').hidden = written;
      box.querySelector('[data-time]').hidden = written;
      box.querySelector('[data-flat]').hidden = written || !flat;
      field('method').options[0].textContent = w.draft.method ? '기본 · ' + w.draft.method : '방식 선택';
      field('method').value = x.method || '';
      field('feeMode').value = terms.feeMode;
      field('hours').placeholder = String(terms.hours);
      field('hours').title = flat ? '동일 금액은 시간과 관계없이 한 건의 금액을 지급합니다.' : '위원별 시간당 단가에 곱합니다. 30분은 0.5시간입니다.';
      field('fee').placeholder = terms.fee.toLocaleString('ko-KR');
      if (box.ownerDocument.activeElement !== field('hours')) field('hours').value = x.hours ?? '';
      if (box.ownerDocument.activeElement !== field('fee')) field('fee').value = x.fee?.toLocaleString('ko-KR') ?? '';
      const basis = box.querySelector('[data-basis]');
      basis.textContent = terms.text;
      basis.title = terms.detail;
      box.querySelector('[data-subtotal]').textContent = terms.total;
    }
  }
}
