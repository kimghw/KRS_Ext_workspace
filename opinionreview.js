// 자문의견서 문항 검토 탭 — 자문 파일 탭의 `탭에서 검토` 가 연다(#토큰). 화면은 src/opinionreview.js, 문항의 주인은 사이드 패널(gmopinionbox.js).
import { mountReview } from './src/opinionreview.js';

const token = location.hash.slice(1);
if (!/^[0-9a-f-]{36}$/i.test(token)) {
  document.getElementById('app').textContent = '자문 파일 탭의 ‘탭에서 검토’를 눌러 열어 주세요.';
} else {
  mountReview({ doc: document, connect: () => chrome.runtime.connect({ name: 'opinion-review:' + token }) });
}
