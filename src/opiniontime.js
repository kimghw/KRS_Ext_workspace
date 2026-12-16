// 초안의 작성 이력만 표시한다. 자문위원에게 배포하는 양식에는 넣지 않는다.
const exact = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short',
});

function elapsed(at, now) {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return '방금';
  if (minutes < 60) return minutes + '분 전';
  if (minutes < 1440) return Math.floor(minutes / 60) + '시간 전';
  return Math.floor(minutes / 1440) + '일 전';
}

/** 패널·검토 탭마다 시계 하나로 시간 문구만 갱신한다. 입력과 포커스는 그대로 둔다. */
export function opinionClock(root) {
  let timer;
  const stop = () => { clearInterval(timer); timer = undefined; };
  function refresh() {
    const times = root.querySelectorAll('[data-opinion-time][datetime]');
    if (!root.isConnected || !times.length) return stop();
    for (const el of times) {
      const label = elapsed(Date.parse(el.dateTime), Date.now()) + ' ' + el.dataset.action;
      if (el.textContent !== label) el.textContent = label;
    }
  }
  function show(el, opinion) {
    if (!el) return;
    el.hidden = !opinion;
    const at = opinion?.createdAt || opinion?.importedAt;
    if (!Number.isFinite(at) || at <= 0 || !Number.isFinite(new Date(at).getTime())) {
      el.removeAttribute('datetime');
      el.removeAttribute('title');
      el.textContent = opinion ? '생성 시각 미기록' : '';
      return;
    }
    const action = opinion.createdAt ? '생성' : '불러옴';
    el.dateTime = new Date(at).toISOString();
    el.dataset.action = action;
    el.title = exact.format(at) + ' ' + action + ' (한국 시간)';
    el.textContent = elapsed(at, Date.now()) + ' ' + action;
    if (timer == null) {
      timer = setInterval(refresh, 60_000);
      timer.unref?.();
    }
  }
  return { show, stop };
}
