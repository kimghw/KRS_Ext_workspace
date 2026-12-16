// 지침에 딸린 인쇄본과 통합본의 Word 양식을 함께 사용한다. word.json은 표준형·IMO형의
// 문서별 내용을 {{칸}}으로 비운 OOXML이다. 공통 부품은 [CRC-32, 원래 길이, raw deflate의 base64].
export async function loadWordBase() {
  const response = await fetch(new URL('../recipes/gongmun/research-form/forms/research_task/purposes/consult/opinion/word.json', import.meta.url));
  if (!response.ok) throw new Error('자문의견서 Word 양식을 열 수 없습니다.');
  return response.json();
}

// 내려받은 HTML에서도 이 함수를 그대로 실행하므로 외부 모듈·확장 API·네트워크에 의존하지 않는다.
export async function opinionWord(base, form, number, info = {}) {
  if (!Number.isInteger(number) || number < 1) throw new Error('자문 번호를 확인해 주세요.');
  const encoder = new TextEncoder();
  const unpack = (str) => Uint8Array.from(atob(str), (c) => c.charCodeAt(0));
  async function transform(bytes, inflate) {
    const codec = inflate ? new DecompressionStream('deflate-raw') : new CompressionStream('deflate-raw');
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(codec)).arrayBuffer());
  }
  const xml = async (data) => new TextDecoder().decode(await transform(unpack(data), true));
  function clean(s) {
    return String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function answer(s) {
    return clean(s).replace(/\r\n?|\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
  }

  // 고정 폭 머리말과 제목이 긴 경우에도 정식 명칭과 검토 범위가 한 번은 온전히 보이게 한다.
  const width = (s) => Array.from(s).reduce((sum, c) => sum + (c === ' ' ? 0.3 : c.charCodeAt(0) < 128 ? 0.62 : 1), 0);
  const { title, scope, areas, imo } = form;
  const lengths = areas.map(([, questions]) => questions.length);
  const size = lengths.reduce((a, b) => a + b, 0);
  const standard = lengths.length === 5 && lengths.every(n => n === 5);
  const letters = '가나다라마바사아자차카타파하';
  if (!size || size > 100 || lengths.length > letters.length || lengths.includes(0)) throw new Error('평가 영역과 문항 수를 확인해 주세요.');
  const long = width(title) > 33;
  const short = imo && width(scope) < 26 ? 'IMO 정보문서 자문' : '자문의견서';
  const heading = width(title) * 19.5 + width(scope) * 10.5 < 400 ? title : short;
  const mast = long ? Array.from(title).slice(0, 28).join('') + '…' : heading === title ? '전문가 서면 자문' : title;
  const profile = [info.affiliation, info.name, info.date].filter(Boolean).join('  ·  ');
  const caption = [long ? mast : title, profile].filter(Boolean).join('    |    ');
  const scores = Array.from({ length: size }, (_, j) => {
    const s = info.scores?.[j];
    return Number.isInteger(s) && s >= 0 && s <= 4 ? s : null;
  });
  const count = scores.filter((s) => s !== null).length;
  function value(list, normalize = false) {
    const given = list.filter((s) => s !== null);
    if (!given.length) return '';
    const sum = given.reduce((a, b) => a + b, 0);
    const score = normalize ? Math.round(1000 * sum / (4 * size)) / 10 : sum;
    return score + (given.length < list.length ? '*' : '');
  }
  const slots = {
    number, title: clean(title), scope: clean(scope), heading: clean(heading),
    scopeLine: clean((width(scope) < 29 ? '검토 범위    ' : '') + scope),
    mast: clean(mast), caption: clean(width(caption) < 43 ? caption : long ? mast : title),
    methodLabel: long ? '검토 대상    ' : '평가 방법    ',
    method: long ? clean(title) : '문항마다 0~4점 중 한 칸만 표시하고, ' + (standard ? '5문항마다' : '영역마다') + ' 개인 평가 의견을 적어 주십시오.',
    statusLabel: count ? '응답 현황    ' : '점수 합산    ',
    status: count
      ? count + ' / ' + size + '문항    ' + (count < size ? '별표(*)는 응답한 문항만 합산한 점수입니다.' : '모두 응답했습니다.')
      : '통합 HTML에서 ‘Word 불러오기’로 이 문서를 열면 소계와 총점이 표시됩니다.',
    name: answer(info.name), affiliation: answer(info.affiliation), date: answer(info.date || '         년       월       일'),
    total: value(scores, true), overall: answer(info.overall),
    signature: info.ink ? '' : answer(info.signature), drawing: info.ink ? await xml(base.drawing) : '',
  };
  function check(key, on) {
    slots['checked_' + key] = on ? '1' : '0';
    slots['mark_' + key] = on ? '☑' : '☐';
  }
  // 검토 위치는 표에 열로 두지 않고 그 문항에 단 Word 메모로 남긴다(2026-12-15 사용자 지정:
  // "검토위치는 docx 에서 메모로 남겨 두도록 해줘"). 평가 문항 칸이 그 열의 폭까지 쓴다.
  const memos = [];
  function memo(i, where) {
    const text = String(where ?? '').trim();
    slots['memoFrom' + i] = text ? '<w:commentRangeStart w:id="' + i + '"/>' : '';
    slots['memoTo' + i] = text ? '<w:commentRangeEnd w:id="' + i + '"/><w:r><w:commentReference w:id="' + i + '"/></w:r>' : '';
    if (text) {
      memos.push('<w:comment w:id="' + i + '" w:author="검토 위치" w:initials="위치"><w:p><w:r><w:annotationRef/></w:r>'
        + '<w:r><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Malgun Gothic" w:cs="Arial" w:hint="eastAsia"/><w:sz w:val="18"/></w:rPr>'
        + '<w:t xml:space="preserve">' + answer(text) + '</w:t></w:r></w:p></w:comment>');
    }
  }
  // 원본과 같은 최소 높이(twip)에서 시작한다. 제목이나 문항이 한 줄 더 필요하면
  // 의견란의 여백만 조금 줄인다. Word의 atLeast 행이므로 긴 답변은 그대로 늘어난다.
  // 문항 칸은 검토 위치 열만큼 넓어 두 줄에 56자 남짓 든다(예전 46).
  const noteHeights = imo ? [1100, 1100, 1361, 1361, 1100] : [1191, 1191, 1361, 1361, 1176];
  let questionIndex = 0;
  for (const [k, [name, questions]] of areas.entries()) {
    const extra = questions.filter(([, q]) => width(q) > 56).length;
    slots['noteHeight' + k] = standard ? Math.max(760, noteHeights[k] - (long && k < 2 ? 170 : 0) - 235 * extra) : 1191;
    slots['area' + k] = clean(name);
    const sub = value(scores.slice(questionIndex, questionIndex + questions.length));
    slots['value' + k] = sub;
    slots['sub' + k] = sub ? '(   ' + sub + '   )' : '(             )';
    slots['note' + k] = answer(info.notes?.[k]);
    for (const [where, question] of questions) {
      const i = questionIndex++;
      memo(i, where);
      slots['q' + i] = answer(question);
      const key = 'Q' + String(i + 1).padStart(2, '0') + '_';
      for (let s = 0; s <= 4; s++) check(key + s, scores[i] === s);
    }
  }
  if (imo) ['원안 제출', '수정 후 제출', '재검토 필요'].forEach((s, j) => check('INFDecision_' + j, info.decision === s));

  // 기본 5×5 양식의 세 쪽 배치는 유지한다. 구성 변경 시에는 고정 쪽 나눔 대신
  // 원본의 첫 영역·문항·소계 행을 반복한다. Word가 표 머리를 쪽마다 다시 표시한다.
  // 사용자 텍스트를 넣기 전, 배포된 빈 양식에만 적용한다.
  function customLayout(source) {
    const blocks = source.match(/<w:(p|tbl)>[\s\S]*?<\/w:\1>/g);
    const find = slot => blocks.findIndex(block => block.includes('{{' + slot + '}}'));
    const first = find('area0'), summary = find('value0');
    const table = blocks[first + 1], totals = blocks[summary];
    const rows = t => t.match(/<w:tr>[\s\S]*?<\/w:tr>/g);
    const items = rows(table), sums = rows(totals);
    const prefix = t => t.slice(0, t.indexOf('<w:tr>'));
    const num = n => String(n).padStart(2, '0');
    const range = (start, end) => start === end ? num(start) : num(start) + '~' + num(end);
    const keep = row => row.replaceAll('<w:keepNext w:val="0"/>', '<w:keepNext/>');
    const groups = [], lines = [];
    let index = 0;
    for (const [k, length] of lengths.entries()) {
      const group = block => block.replace('가.  ', letters[k] + '.  ').replace('20점', (length * 4) + '점')
        .replace(/\{\{(area|sub|note|noteHeight|value)0\}\}/g, (_, slot) => '{{' + slot + k + '}}');
      groups.push(group(blocks[first]), prefix(table), items[0]);
      lines.push(group(sums[1]).replace('01~05', range(index + 1, index + length)));
      for (let j = 0; j < length; j++) {
        const n = index + 1;
        const row = items[1].replace('>01</w:t>', '>' + num(n) + '</w:t>')
          .replace(/\{\{(memoFrom|q|memoTo)0\}\}/g, (_, slot) => '{{' + slot + index + '}}')
          .replaceAll('Q01_', 'Q' + num(n) + '_').replaceAll('] 1번 ', '] ' + n + '번 ')
          .replace(/<w:id w:val="\d+(\d)"\/>/g, (_, score) => '<w:id w:val="' + (10000 + n * 10 + Number(score)) + '"/>');
        groups.push(j === length - 1 ? keep(row) : row);
        index++;
      }
      groups.push(group(items.at(-1)), '</w:tbl>');
    }
    const title = blocks[summary - 1].replace('문항당 4점    영역당 20점', size + '문항 × 4점    100점 환산');
    const total = sums.at(-1).replace('01~25', range(1, size)).replace('>총점<', '>환산 총점<');
    return source.slice(0, source.indexOf(blocks[first])) + groups.join('') + blocks[find('status')]
      + title + prefix(totals) + sums[0] + lines.map(keep).join('') + total + '</w:tbl>'
      + source.slice(source.indexOf(totals) + totals.length);
  }

  // 원본의 서식·글꼴 등은 압축한 그대로 복사하고 바뀌는 부품만 다시 압축한다.
  const files = { ...base.common };
  async function add(name, data) {
    let crc = 0xffffffff;
    for (const byte of data) {
      crc ^= byte;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    files[name] = [(crc ^ 0xffffffff) >>> 0, data.length, await transform(data, false)];
  }
  if (info.ink) {
    if (!info.ink.startsWith('data:image/png;base64,')) throw new Error('PNG 서명 이미지를 확인해 주세요.');
    files['word/_rels/document.xml.rels'] = base.signedRels;
    await add('word/media/image1.png', unpack(info.ink.split(',')[1]));
  }
  const templates = { ...base.slots, 'word/document.xml': imo ? base.imo : base.regular };
  for (const [path, source] of Object.entries(templates)) {
    let template = await xml(source);
    if (path === 'word/document.xml') {
      if (!standard) template = customLayout(template);
      // 문항을 재배열한 5×5 양식도 다시 열 때 순서를 유지할 수 있도록 숨은 책갈피를 단다.
      if (form.customized === true) template = template.replace('</w:pPr>',
        '</w:pPr><w:bookmarkStart w:id="0" w:name="_KROpinionCustom"/><w:bookmarkEnd w:id="0"/>');
    } else if (!standard && path === 'word/footer1.xml') {
      template = template.replaceAll('w:fldCharType="begin"', 'w:fldCharType="begin" w:dirty="true"');
    }
    const data = template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!Object.hasOwn(slots, key)) throw new Error('자문의견서 Word 양식의 칸을 확인해 주세요.');
      return slots[key];
    });
    await add(path, encoder.encode(data));
  }
  await add('word/comments.xml', encoder.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
    + '<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' + memos.join('') + '</w:comments>'));

  // DOCX ZIP의 파일 머리, 중앙 목록, 끝 기록(UTF-8, DEFLATE).
  const le = (n, length = 4) => Array.from({ length }, (_, i) => (n >>> (i * 8)) & 255);
  const parts = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [path, [crc, length, data]] of Object.entries(files)) {
    const name = encoder.encode(path);
    const bytes = typeof data === 'string' ? unpack(data) : data;
    const header = [20, 0, 0, 8, 8, 0, 0, 0, 33, 0, ...le(crc), ...le(bytes.length), ...le(length), ...le(name.length, 2), 0, 0];
    const head = Uint8Array.of(80, 75, 3, 4, ...header, ...name);
    const central = Uint8Array.of(80, 75, 1, 2, 20, 0, ...header, ...Array(10).fill(0), ...le(offset), ...name);
    parts.push(head, bytes);
    directory.push(central);
    offset += head.length + bytes.length;
    directorySize += central.length;
  }
  const total = le(directory.length, 2);
  const end = Uint8Array.of(80, 75, 5, 6, 0, 0, 0, 0, ...total, ...total, ...le(directorySize), ...le(offset), 0, 0);
  return new Blob([...parts, ...directory, end], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}
