// 확장 탭과 내려받아 여는 통합 HTML이 같은 자문의견서 화면을 사용한다.
import { opinionWord } from './opinionword.js';
import { startReview } from '../recipes/gongmun/research-form/forms/research_task/purposes/consult/opinion/review.js';

const root = new URL('../recipes/gongmun/research-form/forms/research_task/purposes/consult/opinion/', import.meta.url);

async function asset(file) {
  const response = await fetch(new URL(file, root));
  if (!response.ok) throw new Error('통합 자문의견서 양식을 읽지 못했습니다. ' + file);
  return response;
}

// 샘플에서 배포용 공통 데이터만 분리했다. gzip을 풀면 PDF 한글 글꼴(pdfFont, OFL 포함)과
// 이력서·동의서의 빈 Word 양식(parts, pages)이 든 JSON이다. 원래 자문 문항이나 답변은 없다.
async function loadReview() {
  const [markup, packed] = await Promise.all([asset('review.html'), asset('review-data.json.gz')]);
  const blob = await packed.blob();
  const [first] = new Uint8Array(await blob.slice(0, 1).arrayBuffer());
  const stream = first === 0x1f ? blob.stream().pipeThrough(new DecompressionStream('gzip')) : blob.stream();
  return { html: await markup.text(), assets: await new Response(stream).json() };
}

/** 확장 전용 새 탭. 레시피의 고정 마크업만 넣고 문항은 데이터로 건넨다. */
export async function mountOpinion(forms, base) {
  const { html, assets } = await loadReview();
  document.body.innerHTML = html;
  startReview(opinionWord, forms, base, assets);
}

// 문항에 </script>가 있어도 JSON 데이터 바깥으로 나갈 수 없게 한다.
const json = data => JSON.stringify(data).replace(/</g, '\\u003c');

/** 작성자용 독립 파일. 인터넷 연결과 확장 설치가 없어도 채점·서명·저장을 할 수 있다. */
export async function opinionHtml(forms, base) {
  const { html, assets } = await loadReview();
  const input = forms.map(({ title, scope, areas, imo, customized }) => ({
    title, scope, imo: imo === true, ...(customized === true ? { customized: true } : {}),
    areas: areas.map(([name, questions]) => [name, questions.map(([where, question]) => [where, question])]),
  }));
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  return `<!doctype html>
<html lang="ko">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; img-src data: blob:; base-uri 'none'; form-action 'none'">
<title>자문의견서 및 비용지급서류 작성</title>
<body>
${html}
<script type="application/json" id="opinionForms">${json(input)}</script>
<script type="application/json" id="opinionWord">${json(base)}</script>
<script type="application/json" id="opinionAssets">${json(assets)}</script>
<script nonce="${nonce}">
'use strict';
const data = id => JSON.parse(document.getElementById(id).textContent);
(${startReview})(${opinionWord}, data('opinionForms'), data('opinionWord'), data('opinionAssets'));
</script>
</body>
</html>`;
}
