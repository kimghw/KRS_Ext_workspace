// 오늘 환율 — 외화 1단위가 몇 원인지 공개 고시 환율에서 읽는다(2026-12-24 사용자 지정: "달러 환율은 에이전트가 찾아서 입력하고").
//
// 구독 칸(gmsubbox.js)이 외화 요금을 원화로 셈할 때 쓴다. LLM 에게 묻지 않고 고시 값을 그대로 읽는다 — 1초 안에 오고 지어낸 숫자가 들 일이 없다.
// 앞의 곳이 답하지 않으면 다음 곳에 묻는다. 둘 다 로그인·키가 없고 어느 확장에서나 읽히므로(CORS 열림) 매니페스트에 주소를 더하지 않는다.
// 보내는 것은 화폐 코드(USD …)뿐이다 — 쿠키·이름·과제는 싣지 않는다.

const ymdOf = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '')) ? String(v) : '');

/** 묻는 곳 — 차례대로. read 는 답에서 { rate, date(고시한 날) } 를 꺼낸다. */
export const FX_SOURCES = Object.freeze([
  {
    name: '유럽중앙은행',
    url: (currency) => `https://api.frankfurter.dev/v1/latest?base=${currency}&symbols=KRW`,
    read: (x) => ({ rate: x?.rates?.KRW, date: ymdOf(x?.date) }),
  },
  {
    name: 'ExchangeRate-API',
    url: (currency) => `https://open.er-api.com/v6/latest/${currency}`,
    read: (x) => ({ rate: x?.rates?.KRW, date: x?.time_last_update_unix > 0 ? new Date(x.time_last_update_unix * 1000).toISOString().slice(0, 10) : '' }),
  },
]);

/** 공문에 적을 환율 — 100원이 넘으면 원 단위로(1,339), 그 밑이면(엔) 소수 둘째 자리까지(8.94). */
export const roundRate = (n) => (n >= 100 ? Math.round(n) : Math.round(n * 100) / 100);

/**
 * 외화 1단위의 원화 금액.
 * @param {string} currency 화폐 코드(USD·EUR …)
 * @param {{fetchImpl?: Function, wait?: number}} [opts] wait 는 한 곳을 기다리는 시간(ms)
 * @returns {Promise<{rate: number, date: string, source: string}>} 모든 곳이 답하지 않으면 까닭을 던진다
 */
export async function fetchRate(currency, { fetchImpl = (...a) => globalThis.fetch(...a), wait = 8000 } = {}) {
  const cur = String(currency ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(cur) || cur === 'KRW') throw new Error('환율을 찾을 화폐가 아닙니다');
  const fails = [];
  for (const s of FX_SOURCES) {
    try {
      const res = await fetchImpl(s.url(cur), { credentials: 'omit', signal: AbortSignal.timeout(wait) });
      if (!res?.ok) throw new Error(`HTTP ${res?.status ?? '?'}`);
      const got = s.read(await res.json());
      if (!(Number.isFinite(got.rate) && got.rate > 0)) throw new Error('환율 없음');
      return { rate: roundRate(got.rate), date: got.date, source: s.name };
    } catch (e) {
      fails.push(`${s.name}: ${e?.message || e}`);
    }
  }
  throw new Error(`환율을 찾지 못했습니다(${fails.join(' · ')})`);
}
