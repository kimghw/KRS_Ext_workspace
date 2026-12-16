// 자문의견서 통합본 DOCX 의 꼴만 갖춘 가짜 — 문항마다 점수 선택 칸(Part{n}_Q{nn}_{0~4}), 첫 표의 '작성일' 칸, 마지막 표의 '서명' 칸, 문서 속성의 제목.
// 실제 양식(src/opinionword.js)과 같은 자리에 같은 이름표를 둔다. 실제 양식으로 만든 것은 test/consultopinion.test.mjs 가 본다.
import { buildZip } from '../../../src/zip.js';

const run = text => '<w:r><w:t xml:space="preserve">' + text + '</w:t></w:r>';
const cell = (inner = '') => '<w:tc><w:p>' + inner + '</w:p></w:tc>';
const table = (...cells) => '<w:tbl><w:tr>' + cells.join('') + '</w:tr></w:tbl>';
const check = (id, on) => '<w:sdt><w:sdtPr><w:tag w:val="' + id + '"/><w14:checkbox><w14:checked w14:val="' + Number(on) + '"/></w14:checkbox></w:sdtPr>'
  + '<w:sdtContent>' + run(on ? '☑' : '☐') + '</w:sdtContent></w:sdt>';

/**
 * @param {number} n 자문 번호
 * @param {{title?:string, answers?:number, total?:number, date?:string, sign?:string}} [o]
 *   date 가 ''이면 빈 날짜 칸(년 월 일), sign 이 'ink'면 그린 서명(그림), ''이면 빈 서명 칸
 */
export function opinionDocx(n, { title = '대상 ' + n, answers, total = 25, date = '2026. 12. 15.', sign = '가상인' } = {}) {
  const done = answers ?? total;
  const controls = Array.from({ length: total }, (_, k) => [0, 1, 2, 3, 4]
    .map(s => check('Part' + n + '_Q' + String(k + 1).padStart(2, '0') + '_' + s, k < done && s === k % 5)).join(''));
  const profile = table(cell(run('소속·직위')), cell(), cell(run('성명')), cell(), cell(run('작성일')), cell(run(date || '         년       월       일')));
  const signed = sign === 'ink' ? '<w:r><w:drawing><a:blip r:embed="rId9"/></w:drawing></w:r>' : sign ? run(sign) : '';
  const signature = table(cell(run('자문위원 성명')), cell(), cell(run('서명')), cell(signed));
  return buildZip([
    { name: 'word/document.xml', data: '<w:document><w:body>' + profile + run('영역별 점수와 총점') + controls.join('') + signature + '</w:body></w:document>' },
    { name: 'docProps/core.xml', data: '<dc:title>[자문' + n + '] 자문의견서 - ' + title + '</dc:title>' },
  ]);
}
