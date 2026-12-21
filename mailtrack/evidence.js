// 자문 회신 첨부를 이 PC에서 읽어 서류 종류와 기재 흔적만 건넨다. 서명·사진·번호·이력 본문은 돌려주지 않는다.
// PDF·사진은 연결한 로컬 글자 추출기만 사용한다. 메일이 보낸 HTML·실행 파일·외부 링크는 열지 않는다.
import { asBytes, unzip } from './ooxml/zipread.js';
import { attrAny, findAll, findFirst, getXml, readRels, unesc, xmlText } from './ooxml/xml.js';
import { readHwp } from './ooxml/hwp.js';

const MiB = 1024 * 1024;
const MAX_DOCS = 24;
const IMAGE = /\.(png|jpe?g|webp|bmp|tiff?)$/i;
const OFFICE_PARTS = /^(?:word\/document\.xml|word\/_rels\/document\.xml\.rels|docProps\/core\.xml|Contents\/section\d+\.xml|(?:word\/media|BinData)\/[^/]+\.(?:png|jpe?g|webp|bmp|tiff?))$/i;
const compact = s => s.replace(/\s+/g, '');
const label = s => String(s || '').slice(0, 500).normalize('NFKC')
  .replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e\u2066-\u2069<>]/g, ' ')
  .replace(/\S+@\S+|(?:\d[\s./_()-]*){6,}/g, '***').trim().slice(0, 120);
const leaf = name => String(name || '').split(/[\\/]/).pop();
/** 검사 결과(checks[].name)에 남는 파일 이름 꼴 — 합본(consultbundle.js)이 검사가 짚은 파일을 다시 찾을 때 같은 셈을 쓴다. */
export const docLabel = name => label(leaf(name));

// 통합본은 제목과 자문 번호를 Word 문서 속성에, 응답을 문항마다 5개 선택 칸에 저장한다.
// Word에서 직접 체크하면 '응답 현황'은 그대로다. IMO 제출 판단과 중복 체크는 문항 수에 넣지 않는다.
function countAnswers(xml) {
  if (!xml || !/Part\d+_Q\d+_/.test(xml)) return null;
  const answered = new Set();
  let total = 0;
  for (const control of findAll(xml, 'sdt', 0, xml.length, 503)) {
    const tag = attrAny(findFirst(control.inner, 'tag')?.attrs, 'val');
    const id = /^Part\d+_Q(0[1-9]|[1-9]\d|100)_[0-4]$/.exec(tag)?.[1];
    if (!id) continue;
    total = Math.max(total, Number(id));
    const checked = attrAny(findFirst(control.inner, 'checked')?.attrs, 'val');
    if (checked ? /^(1|true|on)$/i.test(checked) : /[☑☒]/.test(control.inner)) answered.add(id);
  }
  return { answered: answered.size, total };
}

// 통합본의 '작성일'·'서명' 칸은 이름표 바로 오른쪽 칸이다(첫 표 · 마지막 표). 값은 돌려주지 않고 기재 여부만 본다.
// 서명은 글자나 그림(그린 서명). 칸을 찾지 못하면 null — 글(PDF)에서 작성일만 다시 찾는다.
function formFields(xml) {
  const out = { date: null, sign: null };
  if (!xml) return out;
  const textIn = cell => findAll(cell.inner, 't', 0, cell.inner.length, 2000).map(t => unesc(t.inner)).join('');
  for (const row of findAll(xml, 'tr', 0, xml.length, 2000)) {
    const cells = findAll(row.inner, 'tc', 0, row.inner.length, 20);
    for (let i = 0; i < cells.length - 1; i++) {
      const name = compact(textIn(cells[i]));
      if (name === '작성일' && out.date === null) out.date = /\d/.test(textIn(cells[i + 1]));
      if (name === '서명' && out.sign === null) {
        const typed = compact(textIn(cells[i + 1])).replace(/\(?(?:인|서명|印)\)?/g, '');
        out.sign = /\p{L}/u.test(typed) || /<(?:\w+:)?(?:drawing|pict|object)\b/.test(cells[i + 1].inner);
      }
    }
  }
  return out;
}

// 위원이 Word 통합본을 PDF 로 저장해 보내면 문항마다 0~4점 다섯 칸이 ☐·☑ 글자로 남고 '응답 현황'·'n문항 평가 완료' 글은 없다
// (2026-12-21 — 백준식 위원의 의견서 PDF 넷이 '평가 점수 확인 불가' 로 남아 위원이 끝나지 않던 것). 문항 번호(01~99 · 100)로 시작하는 줄부터
// 그 뒤 처음 나오는 다섯 칸까지를 한 문항으로 본다(문항 글이 두 줄로 꺾여도 — 다음 문항 번호를 넘지는 않는다). 칸 하나라도 ☑·☒·■ 이면 응답.
// 문항 수(총 n문항, 없으면 가장 큰 번호)만큼 문항 줄을 다 찾지 못하면 null — 지금처럼 '평가 점수 확인 불가'(빠진 줄을 미응답으로 세지 않는다).
const BOX = '☐□☑☒■';
const QNO = '(?:0[1-9]|[1-9]\\d|100)';
const BOX_ROW = new RegExp(`(?:^|\\n)[ \\t]*(${QNO})[ \\t](?:(?!\\n[ \\t]*${QNO}[ \\t])[^${BOX}])*?((?:[${BOX}][ \\t]*){5})(?![${BOX}])`, 'g');
function countBoxes(raw, declared) {
  const seen = new Map();
  for (const m of String(raw).matchAll(BOX_ROW)) seen.set(Number(m[1]), /[☑☒■]/.test(m[2]));
  if (!seen.size) return null;
  const total = declared || Math.max(...seen.keys());
  for (let q = 1; q <= total; q++) if (!seen.has(q)) return null;
  return { answered: [...seen].filter(([q, on]) => q <= total && on).length, total };
}

function opinionSignals(raw, title, checked, form = {}) {
  const s = compact(raw);
  const complete = s.match(/(?:^|\D)(100|[1-9]\d?)문항평가완료/);
  const missed = s.match(/미응답(100|[1-9]\d?)문항/);
  const declared = s.match(/총(100|[1-9]\d?)문항/);
  if (checked === null && !complete && !missed) checked = countBoxes(raw, Number(declared?.[1]) || 0);
  const standard = checked !== null || complete || (declared && missed) || /영역별점수와총점|문항당4점영역당20점/.test(s);
  if (!standard && !/자문의견서|검토의견서/.test(s)) return '';
  const tag = raw.match(/\[자문\s*\d+\]\s*자문의견서/)?.[0];
  const pdfTitle = tag && raw.match(/자문의견서\s*\n([^\n]{1,90}?)\s+검토\s*범위/)?.[1];
  const heading = /^\[자문\d+\]\s*자문의견서/.test(title) ? title : pdfTitle ? tag + ' - ' + pdfTitle : tag;
  const fields = [label(heading) || '자문의견서'];
  if (standard) {
    // 종전 PDF는 미응답 문구에 전체 문항 수가 없을 때도 25문항이다.
    const total = checked?.total ?? Number(declared?.[1] || complete?.[1] || 25);
    const n = checked?.answered ?? (missed ? total - Number(missed[1]) : complete ? Number(complete[1]) : null);
    if (n !== null && total > 0 && n >= 0 && n <= total) fields.push('응답 ' + n + '/' + total);
    if (!n || n < 0 || n > total) fields.push('빈 양식 또는 응답 확인 필요');
    else if (n < total) fields.push('작성 중');
    // 자문의견서는 서명·작성일·평가 점수만 본다(2026-12-16 사용자 지정). PDF는 그린 서명이 글자로 나오지 않아, 읽는 쪽이 서명란을 재어 준 값(form.sign)이 없으면 알 수 없다.
    const date = form.date ?? (/작성일'?\d/.test(s) ? true : /작성일년월일/.test(s) ? false : null);
    fields.push(date ? '작성일 기재' : date === false ? '작성일 없음' : '작성일 확인 불가');
    fields.push(form.sign ? '서명 있음' : form.sign === false ? '서명 없음' : '서명 확인 불가');
  } else {
    // 자체 양식은 대상 문건만 남긴다. 평가 내용과 인적사항은 보내지 않는다.
    const subject = raw.match(/(?:대상\s*(?:문건|보고서)|자문\s*(?:주제|제목))\s*[:：]?\s*([^\n]{1,90})/);
    if (subject) fields.push(label(subject[1]));
    fields.push(/(?:검토의견|자문의견|종합의견)(?!서):?[가-힣a-z]{6,}/i.test(s) ? '의견 기재 흔적' : '작성 여부 확인 필요');
  }
  return fields.join(' · ');
}

// 고정 지급 서류 DOCX에는 빈 이력서·동의서와 '신분증 사본'·'통장 사본'이라는 자리 이름이 이미 있다.
// 문서 제목·동의 안내문·은행명·날짜만으로는 작성이나 사본 첨부의 근거가 되지 않는다.
function personalSignals(raw, copiesOn = null) {
  const s = compact(raw);
  const lines = [];
  const consentAt = s.search(/전문가자문료지급및개인정보|개인정보[수집및·ㆍ이용제공(),.]{0,18}동의서/);
  const cv = consentAt < 0 ? s : s.slice(0, consentAt);
  const hasCv = /이력서|curriculumvitae|resume/i.test(cv) || cv.includes('학력') && cv.includes('경력');
  // 다른 기관의 양식은 '성명' 대신 '이름' 칸을 쓴다(2026-12-19 — 한글로 온 이력 사항 양식). 칸이 비면 두 이름표가 붙어 있어 맞지 않는다.
  const hasName = /(?:성명|이름).{2,35}주민등록번호|(?:성명|이름):[가-힣a-z]{2,}/i;
  if (hasCv) {
    const fields = [];
    if (hasName.test(cv)) fields.push('성명 기재');
    if (/소속(?!직위).{2,45}직위|소속:[가-힣a-z]{2,}/i.test(cv)) fields.push('소속 기재');
    if (/전공학위.{3,500}최종학위논문|주요업무.{3,500}작성일/.test(cv)) fields.push('학력 또는 경력 기재');
    lines.push(['전문가 이력서', ...(fields.length ? fields : [cv.includes('인적사항성명주민등록번호소속직위') ? '빈 양식' : '작성 여부 확인 필요'])].join(' · '));
  }
  if (consentAt >= 0) {
    const consent = s.slice(consentAt);
    const fields = [];
    if (hasName.test(consent)) fields.push('성명 기재');
    if (/기관명.{2,45}직장전화/.test(consent)) fields.push('소속 기재');
    if (/동의하지않|동의여부미선택/.test(consent)) fields.push('동의하지 않음 또는 미선택');
    else if (!fields.length && consent.includes('인적정보성명주민등록번호직장기관명직장전화')) fields.push('빈 양식');
    else if (/동의합니다|동의함/.test(consent)) fields.push('동의 문구 있음');
    lines.push(['개인정보 동의서', ...fields].join(' · '));
  }
  // 이력서·지급서의 기재 번호와 사본의 OCR 결과를 섞지 않는다.
  const forms = hasCv || consentAt >= 0;
  const copies = forms ? s.split('증빙서류').slice(1).join('') : s;
  const id = copies.match(/주민등록증|운전면허증|외국인등록증|여권|passport/i);
  const number = /\d{6}[-.]?[\d*]{7}|(?:\d{2}-){2}\d{6}-\d{2}/.test(copies);
  if (id || number && (/구청장|군수/.test(copies) || !forms && copies.includes('신분증'))) {
    lines.push(['신분증', id?.[0], number ? '식별번호 기재' : '사본 여부 확인 필요'].filter(Boolean).join(' · '));
  }
  if (/예금주|계좌개설확인서|통장표지|계좌개설일/.test(copies) || /계좌번호/.test(copies) && /은행|뱅크|BANK/i.test(copies)) {
    const account = /\d(?:[-.]?\d){8,}/.test(copies);
    lines.push(['통장 사본', copies.includes('예금주') && '예금주', account ? '계좌번호 기재' : '계좌번호 확인 필요'].filter(Boolean).join(' · '));
  }
  // PDF 증빙서류 쪽의 '신분증 사본'·'통장 사본' 이름표 아래에 붙은 그림(읽는 쪽이 재어 준 값 — 본문 글로는 속일 수 없다). 글자(OCR)로 번호를 읽지 못해도
  // 사본이 붙어 있으면 그렇게 적는다 — consult.js 가 이것으로 수신을 정한다(2026-12-21 사용자 지정: "수신한 파일들중 수신된게 있는지 확인하면 되는데").
  for (const [key, head] of [['id', '신분증'], ['bank', '통장 사본']]) {
    if (copiesOn?.[key] !== true) continue;
    const at = lines.findIndex(line => line === head || line.startsWith(head + ' · '));
    if (at < 0) lines.push(head + ' · ' + COPY_SEEN);
    else lines[at] += ' · ' + COPY_SEEN;
  }
  return s.includes('(작성중)') ? lines.map(line => line + ' · 작성 중') : lines;
}

/** 증빙서류 쪽 이름표 아래에 사본 그림이 붙어 있다는 표시 — consult.js 가 같은 글로 찾는다. */
export const COPY_SEEN = '사본 그림 있음';

function summarize(raw, title = '', checked = null, form = {}) {
  const text = String(raw || '').slice(0, 64000).normalize('NFKC').trim();
  if (!text || /<(?:script|html|iframe)\b/i.test(text)) return '';
  return [opinionSignals(text, title, checked, form), ...personalSignals(text, form.copies)].filter(Boolean).join('\n');
}

/** 한 수신자의 실제 회신들에서 모은 첨부. text가 비면 파일명만 알며 수신 판단의 근거로 쓰지 않는다.
 * unread는 바이트는 받았는데 글자를 읽지 못한 첨부(판독 불가)다 — 바이트를 받지 못한 첨부에는 없다.
 * blank는 글자는 읽었는데 자문 서류의 기재 흔적을 찾지 못한 첨부다(다른 기관의 양식·상관없는 파일) — 판독 불가가 아니라 확인 필요로 선다.
 * @param {{name:string, bytes:Uint8Array|null}[]} files
 * @param {(file:{name:string, bytes:Uint8Array}) => Promise<string>} readText 로컬 PDF 글자·OCR
 * @returns {Promise<{documents:{name:string, text:string, unread?:true, blank?:true, from:number}[], warnings:string[]}>}
 */
export async function collectEvidence(files, readText) {
  const documents = [], warnings = new Set();
  let remaining = 48 * MiB, scans = 24, archives = 8;
  // 문서(docx·hwpx·hwp·txt)에서 글자를 뽑은 횟수 — 읽었는데 자문 서류의 기재 흔적이 없는 문서(blank)를 판독 불가와 가른다(2026-12-19).
  // PDF·그림의 OCR 글은 세지 않는다 — 흐릿한 사진에서 나온 글자는 읽은 것이 아니라 전처럼 판독 불가다.
  let extracted = 0;
  const sum = (raw, ...rest) => {
    if (String(raw || '').trim()) extracted++;
    return summarize(raw, ...rest);
  };

  async function unpack(bytes, office) {
    const parts = await unzip(bytes, { maxEntries: office ? 1000 : 100, maxBytes: remaining,
      want: office ? OFFICE_PARTS : name => !/(^|\/)(?:__MACOSX|\.DS_Store|\._|~\$)/.test(name) });
    for (const data of parts.values()) remaining -= data.byteLength;
    return parts;
  }
  async function scan(name, bytes) {
    if (!readText || scans-- <= 0 || bytes.length > 16 * MiB) return '';
    // PDF 엔진이 넘겨받은 ArrayBuffer를 가져가도 같은 ZIP의 다음 첨부는 남아야 한다.
    // PDF 는 자문의견서 서명란에 서명이 있는지도 달라고 한다(sign — 2026-12-18 fable·astra 와 정함: 이 PC 에서 재고 그림은 보내지 않는다).
    // 읽는 쪽이 { text, sign } 으로 답하면 sign(true·false)을 글과 따로 받는다 — 본문에 같은 글을 넣어 속일 수 없게. 글만 돌려주면(옛 읽기·그림) 지금처럼 모른다.
    const pdf = /\.pdf$/i.test(name);
    const got = await readText({ name, bytes: new Uint8Array(bytes), ...(pdf ? { sign: true } : {}) });
    const text = got && typeof got === 'object' ? String(got.text || '') : got;
    const sign = pdf && got && typeof got === 'object' && typeof got.sign === 'boolean' ? got.sign : null;
    // 증빙서류 쪽 이름표 아래의 사본 그림(copies — 2026-12-21)도 같은 길로 값만 따로 받는다.
    const marks = pdf && got && typeof got === 'object' && got.copies && typeof got.copies === 'object' ? got.copies : null;
    const copies = marks && (marks.id === true || marks.bank === true) ? { id: marks.id === true, bank: marks.bank === true } : null;
    return summarize(text, '', null, { ...(sign === null ? {} : { sign }), ...(copies ? { copies } : {}) });
  }
  async function officeText(bytes, name) {
    const parts = await unpack(bytes, true);
    let xmlBytes = 0;
    for (const [path, data] of parts) if (/\.(xml|rels)$/i.test(path)) xmlBytes += data.byteLength;
    if (xmlBytes > 4 * MiB) return '';
    const doc = getXml(parts, 'word/document.xml');
    const sections = doc ? [doc] : [...parts].filter(([n]) => /^Contents\/section\d+\.xml$/i.test(n)).map(([, data]) => xmlText(data));
    const body = sections.map(xml => findAll(xml, 't', 0, xml.length, 10000).map(t => unesc(t.inner)).join('\n')).join('\n');
    const title = unesc(findFirst(getXml(parts, 'docProps/core.xml') || '', 'title')?.inner || '');
    const checked = countAnswers(doc);
    const lines = [sum(body, title, checked, formFields(doc || sections.join('')))];
    // 대상 문서에 실제로 삽입된 그림만 본다. 서명은 사본이 아니므로 통합본 서명 그림은 제외한다.
    const media = new Set();
    if (doc) {
      const refs = new Set(findAll(doc, 'blip').map(b => attrAny(b.attrs, 'embed')));
      for (const rel of readRels(parts, 'word/document.xml')) {
        if (refs.has(rel.id) && !rel.external && IMAGE.test(rel.target) && !/\/signature\.png$/i.test(rel.target) && checked === null) media.add(rel.target);
      }
    } else {
      for (const path of parts.keys()) if (/^BinData\//i.test(path)) media.add(path);
    }
    for (const path of media) {
      const result = parts.has(path) && await scan(leaf(path), parts.get(path)).catch(() => '');
      if (result) lines.push(result);
      else warnings.add(name + ' — 삽입된 그림의 내용을 확인해 주세요.');
    }
    return lines.filter(Boolean).join('\n');
  }
  // 한글 옛 형식(.hwp — 2026-12-19 사용자 지정: "PDF 도 hwp도 docx 도 판별할 수 있게 해줘"). 본문 글자와 표의 작성일·서명 칸은 hwp.js 가 DOCX 의 formFields 와
  // 같은 셈으로 읽고, 삽입된 그림(신분증·통장 사본)은 DOCX 처럼 이 PC 에서 OCR 한다. 의견서(작성일·서명을 본 문서)의 그림은 서명이라 보지 않는다.
  async function hwpText(bytes, name) {
    const doc = await readHwp(bytes, { maxBytes: remaining });
    remaining -= doc.used;
    if (doc.locked) warnings.add(name + ' — 암호·배포용 한글 문서라 앞부분만 읽었습니다.');
    const head = sum(doc.text, '', null, doc.form);
    const lines = [head];
    if (/ · 작성일 (?:기재|없음|확인 불가)(?= · |$)/.test(head.split('\n')[0])) return head;
    for (const image of doc.images) {
      const result = await scan(image.name, image.bytes).catch(() => '');
      if (result) lines.push(result);
      else warnings.add(name + ' — 삽입된 그림의 내용을 확인해 주세요.');
    }
    return lines.filter(Boolean).join('\n');
  }
  // from 은 그 문서가 나온 첨부(files 의 차례) — ZIP 안의 것은 그 ZIP 의 차례. 서류 확인이 어느 회신의 첨부인지 적는 데만 쓴다(Claude 에는 보내지 않는다).
  async function visit(file, depth, from) {
    if (documents.length >= MAX_DOCS) {
      warnings.add('첨부는 수신자별로 24개까지 확인합니다.');
      return;
    }
    const filename = leaf(file?.name);
    const name = label(filename) || '첨부';
    let text = '', size = 0;
    const before = extracted;
    try {
      const bytes = asBytes(file.bytes);
      size = bytes.length;
      if (bytes.length && bytes.length <= 25 * MiB) {
        if (/\.zip$/i.test(filename) && depth < 2 && archives-- > 0) {
          const parts = await unpack(bytes, false);
          for (const [path, data] of parts) await visit({ name: path, bytes: data }, depth + 1, from);
          if (parts.size) return;
        } else if (/\.(docx|hwpx)$/i.test(filename)) text = await officeText(bytes, name);
        else if (/\.hwp$/i.test(filename)) text = await hwpText(bytes, name);
        else if (/\.pdf$/i.test(filename) || IMAGE.test(filename)) text = await scan(filename, bytes);
        else if (/\.txt$/i.test(filename)) text = sum(xmlText(bytes.subarray(0, 256000)));
      }
    } catch { /* 암호·손상·글자 추출 오류. 원문이나 예외 메시지를 밖으로 내보내지 않는다. */ }
    // 글자는 뽑았는데 이력서·동의서·사본·의견서의 흔적이 없으면 판독 불가가 아니다 — 다른 양식이거나 상관없는 파일이라 사람이 본다(blank).
    const blank = !text && extracted > before;
    if (!text) warnings.add(name + (blank ? ' — 읽었지만 자문 서류의 기재 흔적을 찾지 못했습니다.' : ' — 내용을 확인하지 못했습니다.'));
    documents.push({ name, text: text.slice(0, 500), ...(blank ? { blank: true } : !text && size ? { unread: true } : {}), from });
  }
  for (const [i, file] of (files || []).entries()) await visit(file, 0, i);
  return { documents, warnings: [...warnings] };
}
