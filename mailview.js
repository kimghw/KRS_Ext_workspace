// 메일 탭 — 위원이 보내온 서류 전체를 보는 브라우저 탭(2026-12-20 사용자 지정: "보내온 전체 서류는 열린 탭에서 보면 될듯"). 사이드 패널 메일 탭의 '서류 보기'·
// 목록 위원 줄의 서류 아이콘이 연다(#토큰). 화면·읽기는 mailtrack/docstab.js(조립은 mailtrack/index.js mountMailDocs), 확인은 포트로 패널이 남긴다.
// PDF 쪽 그림은 사이드 패널과 같은 doctext/browser.js pdfPreviewPages(pdf.js) — PDF 를 그릴 때 불러온다.
import { mountMailDocs } from './mailtrack/index.js';

mountMailDocs({
  doc: document,
  token: location.hash.slice(1),
  renderPdf: (bytes, opts) => import('./doctext/browser.js').then((m) => m.pdfPreviewPages(bytes, opts)),
  // 미리보기는 PDF 본으로(2026-12-20 사용자 지정: "미리보기는 PDf 본을 보면 될거 같은데") — 패널이 아직 바꾸지 않은 문서는 이 탭에서 다리의 LibreOffice·브라우저로 바꾼다.
  // 다리·실행 환경이 없으면(설치하지 않은 PC) 예전처럼 글·표·그림으로.
  pdf: {
    ready: () => import('./src/wordpdf.js').then((m) => m.officeReady()),
    office: (files) => import('./src/wordpdf.js').then((m) => m.officeToPdf(files)),
    image: (file) => import('./src/pdf.js').then((m) => m.buildPdf([file], { title: String(file?.name || '') })).then((r) => r.bytes),
  },
});
