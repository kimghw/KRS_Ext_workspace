// 샘플 통합본의 채점·저장 화면. 확장 탭에서 직접 호출하고, 내려받는 HTML에도 같은 함수를 싣는다.
// 함수 밖 식별자나 동적 실행 없이, 문항과 Word 양식, PDF 글꼴은 각각 데이터로만 받는다.
export function startReview(opinionWord, input, base, assets) {
  'use strict';
  const {pdfFont}=assets;
  const $=id=>document.getElementById(id);
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const two=n=>String(n).padStart(2,'0'), letters='가나다라마바사아자차카타파하';
  const rangeLabel=(first,last)=>first===last?two(first):two(first)+'~'+two(last);
  // 화면·인쇄·PDF의 문항 번호와 페이지 경계를 맞춘다. 단위는 PDF의 pt.
  const rowHeight=35,headerHeight=22,noteHeight=60,gridGap=15,summaryRow=18.8;
  function layout(title,scope,areas,imo){
    let total=0;
    const ranges=areas.map(([,questions])=>{
      const start=total;
      total+=questions.length;
      return {start,end:total,max:questions.length*4,label:rangeLabel(start+1,total)};
    });
    const pages=[];
    function newPage(){
      const top=pages.length?130:162+(imo?23:0);
      const page={blocks:[],top,summary:false};
      pages.push(page);
      return page;
    }
    let page=newPage(),y=page.top;
    const bottom=770,gridHeader=2*headerHeight;
    for(const [k,[,questions]] of areas.entries()){
      const count=questions.length;
      let from=0;
      while(from<count){
        const height=gridHeader+(count-from)*rowHeight+noteHeight;
        // 일반 영역은 함께 배치하고, 한 쪽을 넘는 영역만 나눈다. 의견란은 끝에 한 번 둔다.
        if(page.blocks.length&&(page.blocks.length>=3||y+gridGap+height>bottom)){
          page=newPage();y=page.top;
        }
        if(page.blocks.length)y+=gridGap;
        const to=y+height<=bottom?count:Math.min(count-1,from+13);
        page.blocks.push({k,from,to});
        y+=gridHeader+(to-from)*rowHeight+(to===count?noteHeight:0);
        from=to;
      }
    }
    // 표 위 여백·제목, 머리·합계·영역 행, 종합 의견 제목, 제출 판단, 의견란과 서명.
    const summaryHeight=17+18+20+23+areas.length*summaryRow+32+(imo?23:0)+72+51;
    if(y+summaryHeight>bottom)page=newPage();
    page.summary=true;
    for(const [i,p] of pages.entries()){
      if(!i){
        p.head=title;p.right='검토 범위　'+scope;
        p.method=p.summary?'문항별 점수(0~4점)와 영역별 의견을 작성하고 '+(imo?'제출 판단을 하나 선택한':'총점을 확인한')+' 뒤 서명해 주십시오.':
          '문항마다 0~4점 중 한 칸을 선택하고 영역별로 개인 평가 의견을 적어 주십시오.';
      }else if(p.summary){
        p.head=imo?'종합 평가와 제출 의견':'종합 평가와 수정 제안';
        p.right='총 '+total+'문항　100점 만점';
        p.method=imo?'총점과 별도로 제출 의견을 한 가지 선택하고 판단 근거를 적은 뒤 서명해 주십시오.':
          '총점을 확인하고 먼저 고칠 부분과 그 이유를 적은 뒤 서명해 주십시오.';
      }else{
        const first=p.blocks[0],last=p.blocks.at(-1);
        p.head='평가 문항 '+rangeLabel(ranges[first.k].start+first.from+1,ranges[last.k].start+last.to);
        p.right=scope;
        p.method='검토 위치에서 근거를 확인하고 구체적인 수정안을 제안해 주십시오.';
      }
    }
    const firstStatus=pages.length>1&&(ranges.length!==5||ranges.some(r=>r.max!==20));
    return {ranges,total,pages,firstStatus};
  }
  const forms=input.map(({title,scope,areas,imo,customized},i)=>({
    title,scope,areas,imo,customized,...layout(title,scope,areas,imo),
    filename:'[자문'+(i+1)+'] 자문의견서 - '+Array.from(title.replace(/[\\/:*?"<>|\x00-\x1F\u202a-\u202e\u2066-\u2069]/g,'_')).slice(0,72).join('').replace(/[ .]+$/,''),
    mast:imo?'IMO 정보문서 검토':'전문가 서면 자문',
    ...(imo?{
      focus:'제출 대상과 목적, 이번 회기에 정보를 공유할 이유가 분명합니까?',
      closing:'IMO 정보문서 제출 의견',
      prompt:'판단 근거와 제출 전에 우선 보완할 문구를 적어 주십시오.',
      decisions:['원안 제출','수정 후 제출','재검토 필요'],
    }:{}),
  }));
  const numbers=forms.map((_,i)=>i+1);
  document.querySelector('.tabs').innerHTML=forms.map(({title,total},i)=>{
    const n=i+1;
    return '<button type="button" id="tab'+n+'" role="tab" aria-controls="pages" title="'+esc(title)+'">'+
      '<span class="tabtitle"><span class="tabcode">[자문'+n+']</span><span class="tabname">'+esc(title)+'</span></span>'+
      '<span class="tabmeta"><span id="stat'+n+'">0/'+total+' · —점</span><span class="changed" id="changed'+n+'" hidden>저장 필요</span></span></button>';
  }).join('');
  document.querySelector('.reportGrid').innerHTML=forms.map(({title},i)=>{
    const n=i+1;
    return '<label class="bundleItem"><input type="checkbox" id="inc'+n+'"><span><b>[자문'+n+']</b> '+esc(title)+'<small id="incInfo'+n+'"></small></span></label>';
  }).join('');
  const wordBlob=(info,n)=>opinionWord(base,forms[n-1],n,info);

  let part=0,form,scoreInputs=[],attachmentsChanged=false,editingChanged=false;
  async function readWord(file) {
    // Read only the two fixed ZIP entries needed here. Never load links or execute DOCX content.
    const fail = message => { throw new Error(message); };
    const bad = () => fail("유효한 설문지 DOCX 파일이 아닙니다. 원본 양식으로 저장한 파일을 선택해 주세요.");
    if (!file || file.size < 22) bad();
    if (file.size > 20 * 1024 * 1024) fail("20MB 이하의 설문지 DOCX 파일을 선택해 주세요.");
    let bytes;
    try { bytes = new Uint8Array(await file.arrayBuffer()); }
    catch (_) { fail("파일을 읽을 수 없습니다. 기기에 저장한 DOCX 파일을 다시 선택해 주세요."); }
    const dv = new DataView(bytes.buffer), n = bytes.length;
    const at = (i, len) => { if (i < 0 || i + len > n) bad(); };
    const u16 = i => { at(i, 2); return dv.getUint16(i, true); };
    const u32 = i => { at(i, 4); return dv.getUint32(i, true); };
    const utf8 = new TextDecoder();
    let eocd = n - 22;
    while (eocd >= Math.max(0, n - 65557) &&
           (u32(eocd) !== 0x06054b50 || eocd + 22 + u16(eocd + 20) !== n)) eocd--;
    if (eocd < Math.max(0, n - 65557) || u16(eocd + 4) || u16(eocd + 6)) bad();
    const count = u16(eocd + 10);
    let pos = u32(eocd + 16);
    if (!count || count > 4096 || u16(eocd + 8) !== count || pos + u32(eocd + 12) > eocd) bad();
    const entries = new Map();
    for (let i = 0; i < count; ++i) {
      if (u32(pos) !== 0x02014b50) bad();
      const nameEnd = pos + 46 + u16(pos + 28);
      const end = nameEnd + u16(pos + 30) + u16(pos + 32);
      if (end > eocd) bad();
      const path = utf8.decode(bytes.subarray(pos + 46, nameEnd));
      if (path === "word/document.xml" || path === "word/media/image1.png" || path === "word/comments.xml") {
        if (entries.has(path)) bad();
        entries.set(path, pos);
      }
      pos = end;
    }
    async function extract(path, limit) {
      const c = entries.get(path);
      if (c == null || (u16(c + 8) & 1)) bad();
      const method = u16(c + 10), packed = u32(c + 20), size = u32(c + 24), local = u32(c + 42);
      if (!size || size > limit || u32(local) !== 0x04034b50 || method !== u16(local + 8)) bad();
      const off = local + 30 + u16(local + 26) + u16(local + 28);
      if (off + packed > u32(eocd + 16) ||
          utf8.decode(bytes.subarray(local + 30, local + 30 + u16(local + 26))) !== path) bad();
      let data = bytes.subarray(off, off + packed);
      if (method === 8) {
        let stream;
        try { stream = new DecompressionStream("deflate-raw"); }
        catch (_) { fail("이 브라우저는 DOCX 압축 해제를 지원하지 않습니다. 최신 Chrome 또는 Edge에서 열어 주세요."); }
        const reader = new Blob([data]).stream().pipeThrough(stream).getReader();
        data = new Uint8Array(size);
        let offset = 0;
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (offset + value.length > size) { await reader.cancel(); bad(); }
            data.set(value, offset);
            offset += value.length;
          }
        } catch (_) { bad(); }
        if (offset !== size) bad();
      } else if (method !== 0 || packed !== size) bad();
      let crc = -1;
      for (const byte of data) {
        crc ^= byte;
        for (let k = 0; k < 8; ++k) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
      }
      if ((~crc >>> 0) !== u32(c + 16)) bad();
      return data;
    }
    const data = await extract("word/document.xml", 5 * 1024 * 1024);
    const encoding = data[0] === 255 && data[1] === 254 ? "utf-16le" :
                     data[0] === 254 && data[1] === 255 ? "utf-16be" : "utf-8";
    let source;
    try { source = new TextDecoder(encoding, {fatal: true}).decode(data); }
    catch (_) { bad(); }
    if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) bad();
    const xml = new DOMParser().parseFromString(source, "application/xml");
    const doc = xml.documentElement, w = doc.namespaceURI;
    if (doc.localName !== "document" || !["http://schemas.openxmlformats.org/wordprocessingml/2006/main",
        "http://purl.oclc.org/ooxml/wordprocessingml/main"].includes(w)) bad();
    const children = (node, tag) => node ? Array.from(node.children).filter(x => x.namespaceURI === w && x.localName === tag) : [];
    const all = (node, tag) => node ? Array.from(node.getElementsByTagNameNS(w, tag)) : [];
    const val = node => node?.getAttributeNS(w, "val") ?? "";
    const textOf = node => {
      if (!node) return "";
      const pieces = [];
      for (const x of node.getElementsByTagNameNS(w, "*")) {
        if (x.localName === "t") pieces.push(x.textContent);
        else if (x.localName === "br" || x.localName === "cr") pieces.push("\n");
        else if (x.localName === "tab") pieces.push("\t");
      }
      return pieces.join("").replace(/[\u200B\uFEFF]/g, "");
    };
    const textCell = (cell, skip = 0) => all(cell, "p").slice(skip).map(textOf).join("\n").trim();
    const body = children(doc, "body")[0];
    const tables = children(body, "tbl").map(t => children(t, "tr").map(r => children(r, "tc")));
    if (tables[0]?.[0]?.length !== 6) bad();
    // 검토 위치는 평가 표의 열(예전 양식) 또는 문항에 단 메모(word/comments.xml)로 온다.
    const narrow = row => row?.length === 7 || row?.length === 3;
    const memos = new Map();
    if (entries.has("word/comments.xml")) {
      const notes = new TextDecoder().decode(await extract("word/comments.xml", 1024 * 1024));
      if (/<!DOCTYPE|<!ENTITY/i.test(notes)) bad();
      const root = new DOMParser().parseFromString(notes, "application/xml").documentElement;
      for (const c of all(root, "comment")) memos.set(c.getAttributeNS(w, "id"), all(c, "p").map(textOf).join("\n").trim());
    }
    const tag=val(all(tables[1]?.[1]?.[narrow(tables[1]?.[1])?2:3],'tag')[0]);
    const actual=Number(/^Part(\d+)_Q01_0$/.exec(tag)?.[1]);
    if(!forms[actual-1])fail('이 통합본에 해당하는 자문 번호를 찾지 못했습니다.');
    const compact=s=>s.normalize('NFC').replace(/\s/g,'');
    const {areas}=forms[actual-1], lastIndex=areas.length+3;
    if (tables[lastIndex]?.[0]?.length !== 4) bad();
    const profile = tables[0][0], last = tables[lastIndex][0];
    const date = textCell(profile[5]);
    const result = {reportIndex:actual, scores: [], affiliation: textCell(profile[1]), name: textCell(profile[3]) || textCell(last[1]),
                    date: date.replace(/\s/g, "") === "년월일" ? "" : date, notes: [],
                    overall: textCell(tables[lastIndex-1][0]?.[0]), signature: textCell(last[3])};
    const w14 = "http://schemas.microsoft.com/office/word/2010/wordml";
    function marked(cell, question, score) {
      const tag = val(all(cell, "tag")[0]);
      if (tag && tag !== "Part"+actual+"_Q"+String(question).padStart(2,"0")+"_"+score) bad();
      const state = cell.getElementsByTagNameNS(w14, "checked")[0];
      const flag = state?.getAttributeNS(w14,"val");
      if (state && (flag == null || /^(1|true|on)$/i.test(flag))) return true;
      const glyph = textCell(cell).replace(/[\s\uFE0E\uFE0F]/g, "");
      if (/^[☑☒✓✔✗✘■●◉×XxVv]$/.test(glyph)) return true;
      if (!glyph || /^[☐□○]$/.test(glyph) || (state && /^(0|false|off)$/i.test(flag))) return false;
      fail(question+"번 문항의 선택 표시를 읽을 수 없습니다. 원본 체크박스를 사용해 주세요.");
    }
    function dropdown(cell, question) {
      const list = all(cell,"ddList")[0];
      const shown = textCell(cell).trim();
      const entries = all(list,"listEntry").map(val);
      const idx = val(all(list,"result")[0]);
      if (idx !== "" && (!/^\d+$/.test(idx) || Number(idx) >= entries.length)) bad();
      const selected = entries[Number(idx)] || "";
      const number = s => /^[0-4](?:\s*점)?$/.test(s) ? Number(s[0]) : null;
      const score = number(selected) ?? number(shown);
      if (score !== null) return score;
      if ((shown === "선택" || shown === "") && (!selected || selected === "선택")) return null;
      fail(question+"번 문항의 점수를 읽을 수 없습니다. 0~4점 중 하나를 선택해 주세요.");
    }
    for (let k = 1; k <= areas.length; ++k) {
      const rows = tables[k], questions = areas[k-1][1];
      if (rows.length !== questions.length+2 || rows.at(-1).length !== 2 || !textCell(rows.at(-1)[0]).replace(/\s/g, "").includes("개인평가의견")) bad();
      for (let j = 1; j <= questions.length; ++j) {
        const row = rows[j], question = result.scores.length + 1;
        if (Number(textCell(row[0])) !== question) bad();
        const [location,prompt]=questions[j-1];
        // 열이 없는 양식에서 메모를 지웠으면 질문만 맞춰 본다.
        const off = narrow(row) ? 1 : 2, ask = row[off];
        const anchor = all(ask, "commentRangeStart")[0] || all(ask, "commentReference")[0];
        const where = off === 2 ? textCell(row[1]) : anchor ? memos.get(anchor.getAttributeNS(w, "id")) : undefined;
        if((where!=null&&compact(where)!==compact(location))||compact(textCell(ask))!==compact(prompt))
          fail('[자문'+actual+'] '+question+'번 문항이 이 양식과 다릅니다. 검토 위치와 질문이 일치하는 파일을 선택해 주세요.');
        if (row.length === 7 || row.length === 8) {
          const selected = [0, 1, 2, 3, 4].filter(s => marked(row[s + off + 1], question, s));
          if (selected.length > 1) fail(question+"번 문항에 점수가 두 개 이상 선택되어 있습니다. 한 칸만 선택해 다시 저장해 주세요.");
          result.scores.push(selected[0] ?? null);
        } else if (row.length === 3 || row.length === 4) result.scores.push(dropdown(row[off + 1], question));
        else bad();
      }
      result.notes.push(textCell(rows.at(-1)[1]));
    }
    if(forms[actual-1].imo){
      const selected=[];
      for(const cc of all(body,"sdt")){
        const match=val(all(cc,'tag')[0]).match(/^INFDecision_([012])$/);
        if(!match) continue;
        const state=cc.getElementsByTagNameNS(w14,"checked")[0],flag=state?.getAttributeNS(w14,"val");
        if((state&&(flag==null||/^(1|true|on)$/i.test(flag)))||/[☑☒✓✔]/.test(textOf(cc)))selected.push(forms[actual-1].decisions[Number(match[1])]);
      }
      if(selected.length>1)fail("제출 의견을 두 개 이상 선택했습니다. 하나만 선택한 뒤 다시 불러와 주세요.");
      result.decision=selected[0]||'';
    }
    // Only inline PNG ink from the matching form, never a path or URI supplied by the document.
    const pic = "word/media/image1.png", slot = entries.get(pic);
    if (all(last[3], "drawing").length && slot != null && u32(slot + 24) <= 2097152) {
      const png = await extract(pic, 2097152);
      const pngView = new DataView(png.buffer, png.byteOffset, png.byteLength);
      if (png.length >= 45 && pngView.getUint32(0) === 0x89504e47 &&
          pngView.getUint32(4) === 0x0d0a1a0a && pngView.getUint32(8) === 13 &&
          pngView.getUint32(12) === 0x49484452 && pngView.getUint32(png.length-8) === 0x49454e44 &&
          pngView.getUint32(16) > 4 && pngView.getUint32(20) > 1 &&
          pngView.getUint32(16) <= 4096 && pngView.getUint32(20) <= 2048) {
        try {
          const bitmap = await decodeSignature(new Blob([png], {type:"image/png"}));
          bitmap.close?.();
          let raw = "";
          for (let i = 0; i < png.length; i += 8192) raw += String.fromCharCode(...png.subarray(i, i + 8192));
          result.ink = "data:image/png;base64," + btoa(raw);
        } catch (_) { /* Broken or unsupported image. Keep the text signature if present. */ }
      }
    }
    return result;
  }
  const unpack64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const scoreNames=['매우 미흡','미흡','보통','우수','매우 우수'];
  const fields=(id,label,hint='')=>'<input type="text" id="'+id+'" aria-label="'+label+'" placeholder="'+hint+'" autocomplete="off"><span class="print" id="print'+id+'"></span>';

  const nums=[0,1,2,3,4];
  function matrix({k,from,to}){
    const [name,questions]=form.areas[k],heading=esc(name);
    const range=form.ranges[k];
    let s=(from?'<section>':'<section id="group'+k+'">')+'<div class="areahead"><h2><em>'+letters[k]+'.</em> '+heading+(from?' (계속)':'')+'</h2>';
    if(!from)s+='<div class="sub">소계 <span class="score" id="subtotal'+k+'"></span> / '+range.max+'점</div>';
    s+='</div>';
    s+='<table class="eval" aria-label="'+heading+'"><colgroup><col class="numcol"><col class="refcol"><col>'+nums.map(()=>'<col class="markcol">').join('')+'</colgroup><thead><tr><th scope="col">번호</th><th scope="col" class="refhead">검토 위치</th><th scope="col">'+(form.focus?'IMO 제출 전 검토 사항':'평가 문항')+'</th>'+nums.map(s=>'<th scope="col">'+s+'점</th>').join('')+'</tr></thead><tbody>';
    questions.slice(from,to).forEach(([ref,text],j)=>{
      const n=range.start+from+j+1;
      s+='<tr id="row'+n+'"><td class="num">'+two(n)+'</td><td class="ref">'+esc(ref)+'</td><td class="text" id="question'+n+'">'+esc(text)+'</td>';
      for(const v of nums)s+='<td class="choice"><label title="'+v+'점 · '+scoreNames[v]+'"><input type="radio" id="q'+n+'v'+v+'" name="score'+n+'" value="'+v+'" data-n="'+n+'" aria-label="'+n+'번 '+v+'점 '+scoreNames[v]+'" aria-describedby="question'+n+'"><span>'+v+'</span></label></td>';
      s+='</tr>';
    });
    s+='</tbody></table>';
    if(to===questions.length)s+='<div class="comments"><b>개인 평가 의견</b><div><textarea id="note'+k+'" placeholder="검토 위치, 판단 근거, 수정 제안을 적어 주십시오." rows="3" aria-label="'+heading+' 개인 평가 의견"></textarea><div id="printnote'+k+'" class="print"></div></div></div>';
    return s+'</section>';
  }
  let infVerdict='';
  function showVerdict(){
    if(!form.decisions)return;
    form.decisions.forEach((v,j)=>{$('infPick'+j).checked=infVerdict===v;});
  }
  function chooseVerdict(j){
    infVerdict=infVerdict===form.decisions[j]?'':form.decisions[j];showVerdict();changed();
  }
  function infSelection(){
    if(!form.decisions)return '';
    return '<div class="infDecision" role="group" aria-label="IMO 정보문서 제출 판단"><b>제출 판단</b>'+form.decisions.map((v,j)=>'<label><input type="radio" id="infPick'+j+'" value="'+j+'" name="infChoice"><span>'+v+'</span></label>').join('')+'</div>';
  }
  function review(){
    return '<div class="areahead" id="summary"><h2>영역별 점수와 총점</h2><span class="hint" id="notice"></span></div><table class="result"><colgroup><col style="width:49%"><col style="width:17%"><col style="width:14%"><col style="width:20%"></colgroup><thead><tr><th>평가 영역</th><th>문항 번호</th><th>배점</th><th>평가 점수</th></tr></thead><tbody>'+
    form.areas.map(([name],k)=>'<tr><td><em>'+letters[k]+'.</em> '+esc(name)+'</td><td>'+form.ranges[k].label+'</td><td>'+form.ranges[k].max+'점</td><td id="s'+k+'"></td></tr>').join('')+
    '</tbody><tfoot><tr><td>'+totalLabel(form)+'</td><td>'+rangeLabel(1,form.total)+'</td><td>100점</td><td id="grand"></td></tr></tfoot></table>'+
    '<div class="areahead"><h2>'+(form.closing||'종합 의견과 우선 수정 제안')+'</h2></div>'+
    infSelection()+
    '<textarea id="overall" placeholder="'+(form.prompt||'가장 먼저 보완할 부분의 위치와 수정안을 적어 주십시오.')+'" aria-label="'+(form.closing||'종합 의견과 우선 수정 제안')+'" rows="3"></textarea><div class="print" id="printoverall"></div>'+
    '<div id="sigZone"><div class="sign"><label for="lastName">자문위원 성명</label>'+fields('lastName','자문위원 성명')+'<span class="lab" id="sigLab">서명</span>'+
    '<div class="sigbox" id="sigBox" role="group" tabindex="0" aria-labelledby="sigLab" aria-describedby="sigHint">'+fields('signature','서명','직접 입력 또는 이미지 붙여넣기')+'<img id="ink" alt="자문위원 서명" hidden></div></div>'+
    '<div class="sigMemory screen" role="group" aria-label="서명 재사용"><button id="mainReuse" class="reuseOne" type="button" hidden>이전 서명 사용</button><button id="mainRemember" type="button" hidden>이 서명 기억</button><span id="mainSignInfo"></span><button id="mainForget" class="forgetOne" type="button" title="이미 서명한 칸은 유지하고 재사용할 서명만 지웁니다" hidden>서명 기억 지우기</button></div><div id="sigTools" class="screen sig-actions"><span class="types">PNG · JPG · WebP</span>'+
    '<button id="draw"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 16 16 4l4 4L8 20l-5 1 1-5ZM13 7l4 4M13 20h8"/></svg><span id="drawLabel">서명 그리기</span></button>'+
    '<button id="pasteSig"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5H5v16h14V5h-3M9 3h6v4H9zM9 12h6m-6 4h4"/></svg>이미지 붙여넣기</button>'+
    '<button id="loadSig"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18V5h7l2 3h9v3M3 19h16l3-8H6l-3 8z"/></svg>서명 파일 불러오기</button>'+
    '<button id="sigDelete" hidden>서명 삭제</button></div>'+
    '<p id="sigHint" class="screen">서명 칸을 클릭하고 Ctrl+V 또는 ⌘V로 붙여넣거나 이미지 파일을 끌어다 놓으세요.</p></div>';
  }

  function sheet(page,p){
    return '<article class="sheet"><div class="mast"><span>'+form.mast+'</span>'+
     (p===0&&form.firstStatus?'<span class="print" id="firstProgress"></span>':'')+'<span>[자문'+part+']　자문의견서</span></div>'+
     '<div class="title"><h1>'+esc(page.head)+'</h1><span>'+esc(page.right)+'</span></div>'+
     (p===0?'<div class="screen sharedBanner"><b>공통 정보</b><span>소속·직위, 성명, 작성일은 모든 탭에 함께 반영됩니다.</span></div><div class="meta"><label for="affiliation">소속·직위</label>'+fields('affiliation','소속·직위')+'<label for="name">성명</label>'+fields('name','성명')+'<label for="date">작성일</label>'+fields('date','작성일','년 / 월 / 일')+'</div>':'')+
     (p===0&&form.focus?'<div class="infFocus"><b>핵심 질문</b><span>'+form.focus+'</span></div>':'')+
     '<div class="how"><b>평가 방법</b>'+page.method+'</div><div class="key"><b>평가 기준</b>'+scoreNames.map((n,k)=>'<span><strong>'+k+'점</strong> '+n+'</span>').join('')+'</div>'+
     page.blocks.map(matrix).join('')+(page.summary?review():'')+'<div class="sheetfoot"><span><b>[자문'+part+']</b>　'+esc(form.title)+'</span><span class="authorLine" id="authorLine'+p+'"></span><span>'+(p+1)+'　/　'+form.pages.length+'</span></div></article>';
  }
  let scores=[],ink='',timer;
  const write=(id,s)=>{$(id).textContent=s;};
  function notify(s,time=4500){
    clearTimeout(timer);write('status',s);$('status').hidden=false;
    timer=setTimeout(()=>$('status').hidden=true,time);
  }
  function blockStats(scores,normalize){
    const values=scores.filter(s=>s!==null);
    const raw=values.reduce((a,b)=>a+b,0);
    const sum=normalize?Math.round(1000*raw/(4*scores.length))/10:raw;
    const n=values.length;
    return {sum,n,value:n?String(sum)+(n===scores.length?'':'*'):''};
  }
  const totalStats=scores=>blockStats(scores,true);
  const areaStats=(scores,{start,end})=>blockStats(scores.slice(start,end),false);
  const totalLabel=f=>f.total*4===100?'총점':'총점 (100점 환산)';
  // 긴 의견서도 회신의 첫 쪽에서 응답 수를 확인할 수 있게 한다.
  function progressLabel({total},n){
    return n===total?total+'문항 평가 완료':'총 '+total+'문항 중 미응답 '+(total-n)+'문항';
  }
  function scoreNotice(f,n){
    if(!n)return f.total*4===100?'문항당 4점　총점 100점 만점':f.total+'문항 × 4점　100점 환산';
    return n===f.total?progressLabel(f,n):'* '+progressLabel(f,n)+'을 제외한 점수입니다.';
  }
  function update(){
    reflectTab(part);
    for(const [k,range] of form.ranges.entries()){
      const b=areaStats(scores,range);
      write('subtotal'+k,b.n?b.value:'(　　　 )');
      write('s'+k,b.n?b.value+'점':'　　　점');
      write('quick'+k,(b.n?b.sum:'–')+' / '+range.max);
    }
    const {total}=form,t=totalStats(scores),complete=t.n===total;
    write('grand',t.n?t.value+'점':'　　　점');
    write('notice',scoreNotice(form,t.n));
    if(form.firstStatus)write('firstProgress',progressLabel(form,t.n));
    write('progressText',t.n+' / '+total+'문항 응답'+(complete?' 완료':'　·　'+(total-t.n)+'문항 남음'));
    write('mobileStat',t.n+' / '+total+'문항　·　'+(complete?'총점 ':'현재 점수 ')+(t.n?t.sum:'–')+' / 100점');
    write('tLabel',complete?'최종 점수':total*4===100?'현재 합계':'현재 환산 점수');write('tot',t.n?t.sum:'–');
    write('next',complete?'종합 평가 및 서명':'미응답 문항 찾기');
    write('mobileNext',complete?'종합 평가':'미응답 찾기');
    $('line').style.width=(100*t.n/total)+'%';
    for(let i=1;i<=total;i++)$('row'+i).classList.toggle('answered',scores[i-1]!==null);
    for(const input of scoreInputs)input.checked=scores[Number(input.dataset.n)-1]===Number(input.value);
  }
  function sync(){
    const line=profileLine(readProfile());
    for(const j of form.pages.keys())write('authorLine'+j,line);
    for(const elm of document.querySelectorAll('#pages input[type=text],#pages textarea')){
      const text=elm.value;
      write('print'+elm.id,elm.id==='date'&&!text?'　　 년　 월　 일':text);
    }
  }
  function fieldsNow(){
    return {...(form.decisions?{decision:infVerdict}:{}),scores:scores.slice(),affiliation:$('affiliation').value,name:$('name').value,date:$('date').value,notes:form.areas.map((_,i)=>$('note'+i).value),overall:$('overall').value,signature:$('signature').value,ink};
  }
  // This one signature lives in the open page only. It never fills a field during navigation.
  let priorSign=null;
  function currentSign(extra){
    const image=extra?editorInk:ink;
    const value=image?'':$(extra?'wfSignText':'signature').value.trim();
    return image||value?{image,value}:null;
  }
  function memorizeSign(extra){
    const value=currentSign(extra);
    const origin=extra?'extra'+editIndex:'report'+part;
    if(value){
      priorSign={...value,origin,label:extra?['이력서','동의서'][editIndex]:'자문'+part};
    }else if(priorSign?.origin===origin&&!priorSign.image)priorSign=null;
    repaintSigns();
  }
  function repaintSigns(){
    showMemory(false);
    if($('writeBox').open)showMemory(true);
  }
  function showMemory(extra){
    const pre=extra?'wf':'main';
    const sign=currentSign(extra),same=sign&&priorSign&&sign.value===priorSign.value&&sign.image===priorSign.image;
    const use=$(pre+'Reuse'),save=$(pre+'Remember'),clear=$(pre+'Forget'),note=$(pre+'SignInfo');
    use.hidden=!!sign||!priorSign;
    save.hidden=!sign||!!same;
    clear.hidden=!priorSign;
    note.textContent=same?'이 창에서만 서명을 기억합니다. 다른 서류에서는 직접 선택해 주세요.':
      sign?'이 서명을 다른 서류에서도 사용하려면 기억해 두세요.':
      priorSign?priorSign.label+'에서 기억한 서명을 이 칸에만 넣습니다.':
      '한 번 서명하면 다른 서류에서 ‘이전 서명 사용’을 선택할 수 있습니다.';
    save.onclick=()=>{if(extra&&writingDoc)return;memorizeSign(extra);};
    use.onclick=()=>{
      if(!priorSign||currentSign(extra)||dlg.open||extra!==!!$('writeBox').open||(extra&&(editIndex<0||writingDoc)))return;
      ++sigVersion;
      if(extra){
        editorInk=priorSign.image;$('wfSignText').value=priorSign.value;
        syncEditorInk();editingChanged=true;hintWriting();
      }else{
        ink=priorSign.image;$('signature').value=priorSign.value;redraw();changed();
        notify('이 자문의견서에만 서명을 넣었습니다.',2400);
      }
    };
    clear.onclick=()=>{
      if(extra&&writingDoc)return;
      priorSign=null;repaintSigns();
      if(extra)editorMessage('기억한 서명을 지웠습니다. 이미 입력한 서명은 유지됩니다.');
      else notify('기억한 서명을 지웠습니다. 이미 입력한 서명은 유지됩니다.');
    };
  }

  function redraw(){
    showMemory(false);
    $('ink').hidden=!ink;
    if(ink)$('ink').src=ink;else $('ink').removeAttribute('src');
    $('signature').hidden=!!ink;
    write('drawLabel',ink?'다시 그리기':'서명 그리기');$('printsignature').hidden=!!ink;
    $('sigDelete').hidden=!ink&&!$('signature').value.trim();
    sync();
  }
  function fill(a){
    infVerdict=form.decisions?.includes(a.decision)?a.decision:'';
    if(form.decisions){
      form.decisions.forEach((v,j)=>{$('infPick'+j).onclick=()=>chooseVerdict(j);});
      showVerdict();
    }
    scores=a.scores.slice();
    for(const k of ['affiliation','name','date','overall','signature'])$(k).value=a[k]||'';
    $('lastName').value=$('name').value;
    for(const k of form.areas.keys())$('note'+k).value=a.notes?.[k]||'';
    sigVersion++;ink=a.ink||'';if(ink)$('signature').value='';redraw();update();
  }
  function gotoNext(){
    const next=scores.indexOf(null);
    if(next===-1){$('summary').scrollIntoView({block:'center'});return;}
    $('row'+(next+1)).scrollIntoView({block:'center'});
    $('q'+(next+1)+'v0').focus({preventScroll:true});
  }
  $('next').onclick=$('mobileNext').onclick=gotoNext;
  const pad=$('sigPad'),ctx=pad.getContext('2d'),dlg=$('sigDialog');
  const imageMessage='서명 이미지를 확인한 뒤 ‘적용’을 눌러 주세요. 취소하면 이전 서명이 유지됩니다.';
  const pasteMessage='서명 이미지를 복사한 뒤 이 창에서 Ctrl+V 또는 ⌘V를 누르세요. 파일로 불러와도 됩니다.';
  const drawMessage='마우스나 손가락으로 서명하고 ‘적용’을 눌러 주세요.';
  let sigVersion=0,penDown=false,hasInk=false,draftImage=null;
  ctx.lineWidth=4.5;ctx.lineJoin='round';ctx.lineCap='round';ctx.strokeStyle='#112d42';
  function sigMessage(txt,warn=false){
    write('sigMsg',txt);$('sigMsg').classList.toggle('warn',warn);
  }
  function clearPad(){
    ctx.clearRect(0,0,pad.width,pad.height);penDown=false;hasInk=false;
    draftImage=null;$('trimLine').hidden=true;$('apply').disabled=true;
  }
  function startPad(){
    if(!dlg.open){clearPad();dlg.showModal();}
    pad.focus({preventScroll:true});
  }
  function problem(txt,needsPaste=false){
    if(needsPaste)startPad();
    if(dlg.open)sigMessage(txt,true);
    else if($('writeBox').open)editorMessage(txt,true);
    else notify(txt,5500);
  }
  async function decodeSignature(file){
    if(typeof createImageBitmap==='function'){
      try{return await createImageBitmap(file);}catch(e){}
    }
    const url=URL.createObjectURL(file);
    try{
      return await new Promise((ok,fail)=>{
        const image=new Image();
        image.onload=()=>ok(image);
        image.onerror=()=>fail(new Error('이미지를 읽을 수 없습니다.'));
        image.src=url;
      });
    }finally{URL.revokeObjectURL(url);}
  }
  function visibleBounds(c){
    const w=c.width,h=c.height;
    const pixels=c.getContext('2d').getImageData(0,0,w,h).data;
    let left=w,top=h,right=-1,bottom=-1;
    for(let y=0,px=0;y<h;y++)for(let x=0;x<w;x++,px+=4){
      const a=pixels[px+3];
      if(a*(255-Math.min(pixels[px],pixels[px+1],pixels[px+2]))<=255*15)continue;
      if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
    }
    if(right<left||bottom<top)return null;
    const p=Math.ceil(Math.max(right-left+1,bottom-top+1)*.012);
    left=Math.max(0,left-p);top=Math.max(0,top-p);
    return [left,top,Math.min(w,right+p+1)-left,Math.min(h,bottom+p+1)-top];
  }
  function layoutImage(){
    if(!draftImage)return;
    const {source,bounds}=draftImage;
    const [sx,sy,sw,sh]=$('trim').checked?bounds:[0,0,source.width,source.height];
    const scale=Math.min((pad.width-28)/sw,(pad.height-16)/sh);
    const w=sw*scale,h=sh*scale;
    ctx.clearRect(0,0,pad.width,pad.height);
    ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
    ctx.drawImage(source,sx,sy,sw,sh,(pad.width-w)/2,(pad.height-h)/2,w,h);
    hasInk=true;$('apply').disabled=false;
  }
  $('trim').onchange=layoutImage;
  async function previewSignature(file,version=++sigVersion){
    if(version!==sigVersion||!file)return;
    if(file.size>15*1024*1024){problem('15MB 이하의 서명 이미지를 선택해 주세요.');return;}
    if(!file.size){problem('이미지가 비어 있습니다. 다른 파일을 선택해 주세요.');return;}
    let bitmap;
    try{
      const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer());
      const starts=(seq,at=0)=>seq.every((n,j)=>bytes[j+at]===n);
      const kind=starts([137,80,78,71,13,10,26,10])?'image/png':starts([255,216,255])?'image/jpeg':
        starts([82,73,70,70])&&starts([87,69,66,80],8)?'image/webp':'';
      if(version!==sigVersion)return;
      if(!kind){problem('PNG, JPG 또는 WebP 형식의 이미지 파일을 사용해 주세요.');return;}
      bitmap=await decodeSignature(file.type===kind?file:new Blob([file],{type:kind}));
      if(version!==sigVersion)return;
      const w=bitmap.width,h=bitmap.height;
      if(!w||!h||w*h>50000000){problem('이미지 크기를 줄이거나 서명 부분만 잘라서 다시 넣어 주세요.');return;}
      const factor=Math.min(1,2200/Math.max(w,h));
      const tmp=document.createElement('canvas');
      tmp.width=Math.max(1,Math.round(w*factor));tmp.height=Math.max(1,Math.round(h*factor));
      const g=tmp.getContext('2d');g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
      g.drawImage(bitmap,0,0,tmp.width,tmp.height);
      const bounds=visibleBounds(tmp);
      if(!bounds){problem('서명이 보이지 않는 이미지입니다. 서명이 선명한 파일을 선택해 주세요.');return;}
      startPad();draftImage={source:tmp,bounds};$('trim').checked=true;
      $('trimLine').hidden=false;layoutImage();sigMessage(imageMessage);
    }catch(e){if(version===sigVersion)problem('서명 이미지를 불러오지 못했습니다. 다른 이미지로 다시 시도해 주세요.');}
    finally{bitmap?.close?.();}
  }
  function pickImage(transfer){
    const files=Array.from(transfer?.files||[]);
    const file=files.find(f=>f.type.startsWith('image/')||/\.(png|jpe?g|webp)$/i.test(f.name));
    if(file)return file;
    for(const item of Array.from(transfer?.items||[])){
      if(item.kind==='file'&&item.type.startsWith('image/')){
        const pic=item.getAsFile();if(pic)return pic;
      }
    }
    return null;
  }
  function pasteFromEvent(e){
    const file=pickImage(e.clipboardData);
    if(file){e.preventDefault();return previewSignature(file);}
    if(e.target===$('signature')||e.target===$('wfSignText'))return; // Keep ordinary text paste intact.
    problem('붙여넣을 이미지가 없습니다. '+pasteMessage,true);
  }
  async function pasteFromButton(){
    const version=++sigVersion;
    if(!navigator.clipboard?.read){problem(pasteMessage,true);return;}
    try{
      const data=await navigator.clipboard.read();
      if(version!==sigVersion)return;
      for(const item of data){
        const type=['image/png','image/jpeg','image/webp'].find(t=>item.types.includes(t));
        if(type){const file=await item.getType(type);return previewSignature(file,version);}
      }
      problem('복사된 서명 이미지가 없습니다. '+pasteMessage,true);
    }catch(e){if(version===sigVersion)problem(pasteMessage,true);}
  }
  function pos(e){const r=pad.getBoundingClientRect();return [(e.clientX-r.left)*pad.width/r.width,(e.clientY-r.top)*pad.height/r.height];}
  pad.onpointerdown=e=>{
    if(e.button!==undefined&&e.button!==0)return;
    ++sigVersion;draftImage=null;$('trimLine').hidden=true;pad.setPointerCapture(e.pointerId);
    penDown=true;ctx.beginPath();ctx.moveTo(...pos(e));sigMessage(drawMessage);
  };
  pad.onpointermove=e=>{if(penDown){ctx.lineTo(...pos(e));ctx.stroke();hasInk=true;$('apply').disabled=false;}};
  pad.onpointerup=pad.onpointercancel=pad.onlostpointercapture=()=>penDown=false;
  function leavePad(){++sigVersion;clearPad();}
  $('cancel').onclick=()=>{leavePad();dlg.close();};dlg.oncancel=leavePad;
  $('erase').onclick=()=>{++sigVersion;clearPad();sigMessage(drawMessage);};
  $('apply').onclick=()=>{
    if(!hasInk)return;
    const png=pad.toDataURL('image/png');
    if(!png.startsWith('data:image/png;base64,')){problem('서명을 저장할 수 없습니다. 다시 시도해 주세요.');return;}
    if($('writeBox').open){attachInk(png);memorizeSign(true);leavePad();dlg.close();return;}
    ink=png;$('signature').value='';memorizeSign(false);
    redraw();leavePad();dlg.close();changed();notify('서명을 적용했습니다.',2200);
  };

  function mount(){
  $('pages').innerHTML=form.pages.map(sheet).join('');
  $('sections').innerHTML=form.areas.map(([v],i)=>'<button data-link="'+i+'"><span>'+letters[i]+'. '+esc(v)+'</span><b id="quick'+i+'"></b></button>').join('');
  scoreInputs=Array.from(document.querySelectorAll('.choice input'));
  for(const input of scoreInputs)input.addEventListener('click',()=>{
    const idx=Number(input.dataset.n)-1,score=Number(input.value);
    scores[idx]=scores[idx]===score?null:score;changed();update();
  });
  for(const elm of document.querySelectorAll('#pages input[type=text],#pages textarea'))elm.addEventListener('input',()=>{
    if(elm.id==='signature'){$('sigDelete').hidden=!elm.value.trim();memorizeSign(false);}
    if(profileKeys.includes(elm.id)||elm.id==='lastName'){profileEdited(elm);return;}
    changed();sync();
  });
  for(const id of [...profileKeys,'lastName']){
    const el=$(id);
    el.addEventListener('change',()=>profileEdited(el));
  }
  for(const btn of document.querySelectorAll('[data-link]'))btn.onclick=()=>$('group'+btn.dataset.link).scrollIntoView();
  $('pasteSig').onclick=$('inPaste').onclick=pasteFromButton;
  $('sigBox').onpaste=$('sigTools').onpaste=dlg.onpaste=pasteFromEvent;
  $('sigBox').onclick=e=>{
    if(e.target!==$('signature'))(ink?$('sigBox'):$('signature')).focus({preventScroll:true});
  };
  for(const zone of [$('sigBox'),pad]){
    zone.ondragover=e=>{e.preventDefault();zone.classList.add('over');};
    zone.ondragleave=()=>zone.classList.remove('over');
    zone.ondrop=e=>{
      e.preventDefault();zone.classList.remove('over');
      const file=pickImage(e.dataTransfer);
      if(file)return previewSignature(file);
      problem('서명 칸에는 PNG, JPG, WebP 이미지를 놓을 수 있습니다.');
    };
  }
  $('loadSig').onclick=$('inFile').onclick=()=>{
    const chooser=$('sigFile');
    (dlg.open?dlg:$('writeBox').open?$('writeBox'):$('fileHome')).append(chooser);
    chooser.click();
  };
  $('sigFile').onchange=()=>{
    const file=$('sigFile').files[0];$('sigFile').value='';
    if(file)return previewSignature(file);
  };
  $('draw').onclick=()=>{++sigVersion;startPad();clearPad();sigMessage(drawMessage);};
  $('sigDelete').onclick=()=>{
    if(!confirm('입력한 서명을 삭제할까요?'))return;
    ++sigVersion;ink='';$('signature').value='';redraw();changed();
  };

  }
  const profileKeys=['affiliation','name','date'];
  const profile={affiliation:'',name:'',date:''};
  function profileLine(src){
    return profileKeys.map(key=>String(src[key]||'').trim()).filter(Boolean).join('  ·  ');
  }
  function hasReview(d){
    return !!(d.decision||d.scores?.some(s=>s!==null)||d.notes?.some(v=>v?.trim())||d.overall?.trim()||d.ink||d.signature?.trim());
  }
  function readProfile(){
    return {affiliation:$('affiliation').value,name:$('name').value,date:$('date').value};
  }
  function setProfile(src,skipEmpty=false){
    const updates={};
    for(const key of profileKeys){
      if(typeof src[key]!=='string'||(skipEmpty&&!src[key].trim()))continue;
      if(src[key]!==profile[key])updates[key]=src[key];
    }
    if(!Object.keys(updates).length)return false;
    Object.assign(profile,updates);
    records.forEach((rec,index)=>{
      rec.value={...rec.value,...profile};
      if(index+1===part)return;
      rec.revision++;
      if(hasReview(rec.value)||rec.dirty)rec.dirty=true;
      reflectTab(index+1);
    });
    return true;
  }
  function profileEdited(elm){
    if(elm.id==='lastName')$('name').value=elm.value;
    if(elm.id==='name')$('lastName').value=elm.value;
    if(setProfile(readProfile()))changed();
    sync();
  }

  function emptyRecord(f=form){return {scores:Array(f.total).fill(null),notes:Array(f.areas.length).fill('')};}
  const records=forms.map(f=>({value:emptyRecord(f),dirty:false,revision:0,y:0}));
  const current=()=>records[part-1];
  function reflectTab(n){
    const rec=records[n-1],t=totalStats(n===part?scores:rec.value.scores);
    const tab=$('tab'+n);
    tab.setAttribute('aria-selected',String(part===n));
    tab.tabIndex=n===part?0:-1;
    const label=t.n+'/'+forms[n-1].total+' · '+(t.n?t.sum+'점':'—점');
    write('stat'+n,label);
    $('changed'+n).hidden=!rec.dirty;
    tab.setAttribute('aria-label','자문'+n+' '+forms[n-1].title+' '+label+(rec.dirty?' 저장 필요':''));
  }
  function changed(){
    current().dirty=true;
    current().revision++;
    reflectTab(part);
  }
  function anyUnsaved(){return editingChanged || attachmentsChanged || records.some(x=>x.dirty);}
  function activate(next,force=false){
    if(!Number.isInteger(next)||next<1||next>forms.length||dlg.open||$('package').open)return;
    if(part===next&&!force)return;
    if(part){
      if(setProfile(readProfile()))changed();
      current().value=fieldsNow();current().y=window.scrollY||0;
      clearTimeout(timer);$('status').hidden=true;
    }
    part=next;form=forms[part-1];
    $('pages').setAttribute('aria-labelledby','tab'+part);
    mount();
    fill({...current().value,...profile});
    for(const n of numbers)reflectTab(n);
    $('tab'+next).scrollIntoView?.({block:'nearest',inline:'nearest'});
    window.scrollTo(0,current().y);
  }
  for(const n of numbers){
    const button=$('tab'+n);
    button.onclick=()=>activate(n);
    button.onkeydown=e=>{
      const next={ArrowLeft:n===1?forms.length:n-1,ArrowRight:n===forms.length?1:n+1,Home:1,End:forms.length}[e.key];
      if(!next)return;
      e.preventDefault();activate(next);
      $('tab'+next).focus({preventScroll:true});
    };
  }
  function replaceCurrent(data){
    const rec=current();
    setProfile(data,true);
    rec.value={...data,...profile};
    rec.dirty=!!data.reportIndex&&profileKeys.some(k=>profile[k]!==data[k])&&hasReview(data);
    rec.revision++;rec.y=0;
    fill(rec.value);window.scrollTo(0,0);
  }
  $('reset').onclick=()=>{
    if(confirm('[자문'+part+']의 평가 내용과 서명을 지울까요? 공통 인적사항과 다른 탭의 내용은 유지됩니다.'))replaceCurrent(emptyRecord());
  };
  $('print').onclick=()=>{sync();window.print();};
  // 인쇄할 때만 선택한 건의 제목을 PDF 기본 파일명으로 쓴다.
  const reviewTitle=document.title;
  window.addEventListener('beforeprint',()=>{sync();document.title=form.filename;});
  window.addEventListener('afterprint',()=>{document.title=reviewTitle;});
  window.addEventListener('beforeunload',e=>{if(anyUnsaved()){e.preventDefault();e.returnValue='';}});
  $('open').onclick=()=>$('file').click();
  $('file').onchange=async()=>{
    const f=$('file').files[0];$('file').value='';
    if(!f)return;
    $('open').disabled=true;
    try{
      const data=await readWord(f),dest=data.reportIndex;
      if(records[dest-1].dirty&&!confirm('[자문'+dest+']에 저장하지 않은 내용이 있습니다. 이 탭을 불러온 문서로 바꿀까요?'))return;
      if(dlg.open||$('package').open){notify('열린 창을 닫고 다시 불러와 주세요.');return;}
      const conflicts=profileKeys.filter(k=>profile[k].trim()&&data[k]?.trim()&&profile[k].trim()!==data[k].trim());
      if(conflicts.length){
        const labels={name:'성명',affiliation:'소속·직위',date:'작성일'};
        const diff=conflicts.map(k=>labels[k]+'  '+profile[k]+' → '+data[k]).join('\n');
        if(!confirm('불러올 문서의 공통 정보가 다릅니다. 모든 탭에 아래 변경을 적용하고 문서를 불러올까요?\n\n'+diff+'\n\n다른 탭에 입력한 평가와 서명은 유지됩니다. 취소하면 문서를 불러오지 않습니다.'))return;
      }
      activate(dest);replaceCurrent(data);
      const b=totalStats(scores);
      notify('[자문'+dest+'] '+(b.n?b.n+'문항을 불러왔습니다. 현재 점수는 '+b.sum+'점입니다.':'빈 양식을 불러왔습니다.'));
    }catch(e){notify(e.message,8500);}
    finally{$('open').disabled=false;}
  };
  $('save').onclick=async()=>{
    const dest=part,rec=current(),revision=rec.revision,data=fieldsNow();
    const filename=form.filename+(data.scores.includes(null)?'_작성중':'_평가결과')+'.docx';
    $('save').disabled=true;
    try{
      const b=await wordBlob(data,dest);
      const u=URL.createObjectURL(b),a=document.createElement('a');a.href=u;a.download=filename;
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),40000);
      if(rec.revision===revision)rec.dirty=false;
      reflectTab(dest);
      notify('[자문'+dest+'] Word 문서를 내려받습니다.'+(anyUnsaved()?' 저장하지 않은 내용이 있습니다.':''));
    }catch(e){notify('Word 저장을 완료하지 못했습니다. 최신 Chrome 또는 Edge에서 열어 주세요. '+e.message,8000);}
    finally{$('save').disabled=false;}
  };
  activate(1);
  async function makeBundle(entries){
    const utf8=new TextEncoder();
    if(!Array.isArray(entries)||!entries.length||entries.length>=65535)throw new Error('저장할 파일을 확인해 주세요.');
    const commonNames=new Set(), max32=0xffffffff, chunks=[], directory=[];
    const u16=v=>[v&255,(v>>>8)&255],u32=v=>[...u16(v),...u16(v>>>16)];
    const version=20, flags=0x800, method=0;
    const extra=new Uint8Array(0);
    let offset=0,dirSize=0;
    const crcTable=new Uint32Array(256);
    for(let i=0;i<256;i++){
      let c=i;
      for(let j=0;j<8;j++)c=(c>>>1)^((c&1)?0xedb88320:0);
      crcTable[i]=c;
    }
    function crc32(data){
      let crc=0xffffffff;
      for(let i=0;i<data.length;i++)crc=(crc>>>8)^crcTable[(crc^data[i])&255];
      return (~crc)>>>0;
    }
    for(const {name,blob} of entries){
      const fileName=utf8.encode(name),size=blob.size,packed=size;
      if(!name||fileName.length>65535||name.includes('\\')||name.includes(':')||name.includes('\0')||
         name.split('/').some(x=>!x||x==='..'||x==='.')||commonNames.has(name.toLowerCase()))
        throw new Error('파일 이름을 확인해 주세요.');
      commonNames.add(name.toLowerCase());
      if(!Number.isSafeInteger(size)||size<0||offset+packed+30+fileName.length+extra.length>=max32)
        throw new Error('ZIP으로 저장할 파일의 용량을 줄여 주세요.');
      const bytes=new Uint8Array(await blob.arrayBuffer());
      const checksum=crc32(bytes);
      const payload=new Blob([bytes]);
      if(payload.size!==packed)throw new Error('파일 크기가 변경되었습니다. 다시 첨부해 주세요.');
      const common=[...u16(version),...u16(flags),...u16(method),0,0,33,0,...u32(checksum),...u32(packed),...u32(size),...u16(fileName.length),...u16(extra.length)];
      const local=Uint8Array.of(80,75,3,4,...common);
      const central=Uint8Array.of(80,75,1,2,...u16(version),...common,0,0,0,0,0,0,0,0,0,0,...u32(offset));
      chunks.push(local,fileName,extra,payload);offset+=local.length+fileName.length+extra.length+packed;
      directory.push(central,fileName,extra);dirSize+=central.length+fileName.length+extra.length;
    }
    if(offset+dirSize+22>=max32)throw new Error('ZIP으로 저장할 파일의 용량을 줄여 주세요.');
    const footer=Uint8Array.of(80,75,5,6,0,0,0,0,...u16(entries.length),...u16(entries.length),...u32(dirSize),...u32(offset),0,0);
    return new Blob([...chunks,...directory,footer],{type:'application/zip'});
  }

  const packageBox=$('package'), groupTitles=['이력서','개인정보동의서','주민등록증 사본','통장 사본'];
  const slots=groupTitles.map(()=>[]);
  const allFiles=()=>slots.flat(),includeIds=()=>numbers.filter(i=>$('inc'+i).checked);
  const getRecord=i=>part===i?fieldsNow():{...records[i-1].value,...profile};
  let makingZip=false;
  const fileSize=n=>n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(n/1024))+' KB';
  function zipFeedback(msg,warn=false){
    if(warn&&!packageBox.open)notify(msg,5300);
    $('zipMessage').classList.toggle('warn',warn);
    write('zipMessage',msg);
  }
  function packageSummary(){
    const count=allFiles().length,selected=includeIds().length;
    write('toggleAll',selected===forms.length?'전체 해제':'전체 선택');
    $('downloadZip').disabled=makingZip||count+selected===0;
    zipFeedback((count+selected)?'의견서 '+selected+'건 · 첨부파일 '+count+'개':'저장할 의견서나 서류를 선택하세요.');
  }
  function renderFiles(){
    syncRail();
    const flat=allFiles();
    const length=slots.filter(a=>a.length).length;
    write('fileCount',length+'/4');
    write('numFiles',flat.length+'개 파일'+(flat.length?' · '+fileSize(flat.reduce((n,f)=>n+f.size,0)):''));
    slots.forEach((files,k)=>{
      $('slot'+k).classList.toggle('hasFile',!!files.length);
      if(k<2){
      const action=writtenFiles[k]?'수정하기':'작성하기';
      write('write'+k,action);
      $('write'+k).setAttribute('aria-label',groupTitles[k]+' 관련 서류 '+action);
      }
      const target=$('list'+k);target.replaceChildren();
      for(const f of files){
        const row=document.createElement('div');row.className='fileRow';
        const name=document.createElement('span');name.textContent=f.name;name.title=f.name;
        const size=document.createElement('small');size.textContent=fileSize(f.size);
        const del=document.createElement('button');del.type='button';del.textContent='삭제';del.setAttribute('aria-label',f.name+' 삭제');
        del.onclick=()=>{
          if(makingZip)return;
          const index=files.indexOf(f);if(index<0)return;
          if(writtenFiles[k]?.file===f){
            if(!confirm('직접 작성한 서류와 입력 내용을 지울까요?'))return;
            writtenFiles[k]=null;
          }
          files.splice(index,1);attachmentsChanged=!!allFiles().length;
          renderFiles();
        };
        row.append(name,size);
        if(writtenFiles[k]?.file===f){
          const save=document.createElement('button');save.type='button';save.className='wfGet';save.textContent='Word 저장';
          save.onclick=()=>saveWriting(f);row.append(save);
          const pdf=document.createElement('button');pdf.type='button';pdf.className='wfGet';pdf.textContent='PDF 저장';
          pdf.onclick=async()=>{
            if(makingZip||pdf.disabled)return;
            pdf.disabled=true;
            try{await saveWrittenPDF(k);}
            catch(e){zipFeedback('PDF를 저장하지 못했습니다. '+e.message,true);}
            finally{pdf.disabled=false;}
          };
          row.append(pdf);
        }
        row.append(del);target.append(row);
      }
    });
    packageSummary();
  }
  function addFiles(k,chosen){
    if(makingZip)return;
    const allowed=$('chosen'+k).accept.toLowerCase().split(',');
    let invalid=0,dup=0,added=0;
    for(const f of Array.from(chosen||[])){
      const ext=/\.[a-z0-9]+$/i.exec(f.name);
      if(!ext||!allowed.includes(ext[0].toLowerCase())||!f.size){invalid++;continue;}
      if(slots[k].some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified)){dup++;continue;}
      slots[k].push(f);added++;
    }
    if(added)attachmentsChanged=true;
    renderFiles();
    if(invalid||dup)zipFeedback([invalid?('형식 또는 크기를 확인할 파일 '+invalid+'개'):'',dup?('중복된 파일 '+dup+'개'):''].filter(Boolean).join(', ')+'를 제외했습니다.',true);
  }
  for(let k=0;k<4;k++){
    const pick=$('chosen'+k),slot=$('slot'+k);
    $('pick'+k).onclick=()=>{if(!makingZip)pick.click();};
    pick.onchange=()=>{addFiles(k,pick.files);pick.value='';};
    slot.ondragover=e=>{e.preventDefault();slot.classList.add('over');};
    slot.ondragleave=()=>slot.classList.remove('over');
    slot.ondrop=e=>{e.preventDefault();slot.classList.remove('over');addFiles(k,e.dataTransfer.files);};
  }
  for(const id of numbers)$('inc'+id).onchange=packageSummary;
  function hasData(a){
    return !!a.decision||a.scores.some(x=>x!==null)||a.notes?.some(s=>s?.trim())||
    ['name','affiliation','date','overall','signature','ink'].some(k=>a[k]?.trim());
  }
  function choosePackage(){
    if(makingZip||packageBox.open||dlg.open)return;
    let n=0;
    for(const i of numbers){
      const value=getRecord(i),b=totalStats(value.scores),has=hasReview(value);
      $('inc'+i).checked=!!has;
      if(has)n++;
      write('incInfo'+i,b.n+'/'+forms[i-1].total+'문항'+(b.n?' · '+b.sum+'점':'')+(value.ink||value.signature?.trim()?' · 서명 있음':' · 서명 없음'));
    }
    if(!n)$('inc'+part).checked=true;
    renderFiles();
    packageBox.showModal();packageBox.scrollTop=0;
  }
  $('openZip').onclick=$('sideZip').onclick=choosePackage;
  $('toggleAll').onclick=()=>{
    const check=includeIds().length!==forms.length;
    for(const id of numbers)$('inc'+id).checked=check;
    packageSummary();
  };
  $('backZip').onclick=$('closeZip').onclick=()=>{if(!makingZip){packageBox.close();}};
  packageBox.oncancel=e=>{if(makingZip)e.preventDefault();};
  packageBox.ondragover=e=>{e.preventDefault();};
  packageBox.ondrop=e=>{e.preventDefault();};
  function supportsForZIP(){
    const entries=[];
    slots.forEach((files,k)=>files.forEach((f,index)=>{
      if(writtenFiles[k]?.file===f){entries.push({name:'첨부서류/'+f.name,blob:f});return;}
      const ext=/\.[a-z0-9]+$/i.exec(f.name)[0].toLowerCase();
      const ordinal=files.length>1?'_'+two(index+1):'';
      entries.push({name:'첨부서류/'+groupTitles[k]+ordinal+ext,blob:f});
    }));
    return entries;
  }
  function lockPackage(lock){
    makingZip=lock;
    for(const el of packageBox.querySelectorAll('button,input,select'))el.disabled=lock;
    packageBox.setAttribute('aria-busy',String(lock));
  }
  $('downloadZip').onclick=async()=>{
    if(makingZip)return;
    const chosen=includeIds(),support=supportsForZIP();
    if(!chosen.length&&!support.length){zipFeedback('저장할 의견서나 서류를 선택하세요.',true);return;}
    const format=$('zipFormat').value||'docx';
    const wantWord=format!=='pdf', wantPDF=format==='pdf'||format==='both';
    const selected=chosen.map(i=>({i,data:getRecord(i),rev:records[i-1].revision}));
    lockPackage(true);zipFeedback('선택한 문서와 첨부파일을 준비하고 있습니다.');
    try{
      const entries=[];
      for(const {i,data} of selected){
        const suffix=hasData(data)?(data.scores.includes(null)?'_작성중':'_평가결과'):'';
        const stem=forms[i-1].filename+suffix;
        if(wantWord)entries.push({name:stem+'.docx',blob:await wordBlob(data,i)});
        if(wantPDF)entries.push({name:stem+'.pdf',blob:await reportPdf(i,data)});
      }
      for(const item of support){
        const k=writtenFiles.findIndex(w=>w?.file===item.blob);
        if(k<0||wantWord)entries.push(item);
        if(k>=0&&wantPDF)entries.push({name:item.name.slice(0,-5)+'.pdf',blob:await writtenPdf(k)});
      }
      zipFeedback('ZIP 파일을 만들고 있습니다.');
      const packed=await makeBundle(entries);
      const a=document.createElement('a'),url=URL.createObjectURL(packed);
      a.href=url;a.download=(chosen.length?'자문의견서_'+chosen.length+'건':'자문')+(support.length?'_첨부서류':'')+'.zip';
      document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      for(const {i,rev} of selected){
        if(records[i-1].revision===rev)records[i-1].dirty=false;
        reflectTab(i);
      }
      attachmentsChanged=false;
      packageBox.close();
      notify('파일 '+entries.length+'개를 ZIP으로 내려받습니다.'+(anyUnsaved()?' 저장하지 않은 탭이 남아 있습니다.':''),6500);
    }catch(e){zipFeedback('ZIP 저장에 실패했습니다. '+e.message,true);}
    finally{lockPackage(false);}
  };

  // 공통 첨부서류의 입력칸과 저장 형식
  const docSpecs=[{"title":"전문가 이력서","subtitle":"","guide":"주민등록번호는 제출처가 요청한 경우에만 입력하세요. 작성한 내용은 이 기기에서만 처리됩니다.","required":["affiliation"],"sections":[{"heading":"인적사항","fields":[{"key":"name","label":"성명","placeholder":"","lines":0,"wide":false},{"key":"rrn","label":"주민등록번호","placeholder":"","lines":0,"wide":false},{"key":"affiliation","label":"소속","placeholder":"","lines":0,"wide":false},{"key":"rank","label":"직위","placeholder":"","lines":0,"wide":false},{"key":"phone","label":"연락처","placeholder":"","lines":0,"wide":false},{"key":"email","label":"이메일","placeholder":"","lines":0,"wide":false},{"key":"address","label":"주소","placeholder":"","lines":0,"wide":false},{"key":"edu00","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu01","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu02","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu03","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu10","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu11","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu12","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu13","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu20","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu21","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu22","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu23","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu30","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu31","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu32","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu33","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu40","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu41","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu42","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"edu43","label":"학력","placeholder":"","lines":0,"wide":false},{"key":"job00","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job01","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job02","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job03","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job10","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job11","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job12","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job13","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job20","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job21","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job22","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job23","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job30","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job31","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job32","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"job33","label":"경력","placeholder":"","lines":0,"wide":false},{"key":"thesis","label":"최종 학위논문 제목","placeholder":"","lines":0,"wide":false}]}]},{"title":"전문가 자문료 지급 및 개인정보 동의서","subtitle":"","guide":"아래 안내를 읽고 직접 동의 여부를 선택해 주세요. 주민등록번호와 계좌번호를 입력하면 저장한 문서에 그대로 표시됩니다.","required":["affiliation","choice"],"sections":[{"heading":"전문가 인적정보","fields":[{"key":"name","label":"성명","placeholder":"","lines":0,"wide":false},{"key":"rrn","label":"주민등록번호","placeholder":"","lines":0,"wide":false},{"key":"affiliation","label":"소속","placeholder":"","lines":0,"wide":false},{"key":"rank","label":"직위","placeholder":"","lines":0,"wide":false},{"key":"phone","label":"연락처","placeholder":"","lines":0,"wide":false},{"key":"email","label":"이메일","placeholder":"","lines":0,"wide":false},{"key":"address","label":"주소","placeholder":"","lines":0,"wide":false},{"key":"officePhone","label":"직장 전화","placeholder":"","lines":0,"wide":false},{"key":"dept","label":"부서","placeholder":"","lines":0,"wide":false},{"key":"bank","label":"은행명","placeholder":"","lines":0,"wide":false},{"key":"account","label":"계좌번호(본인)","placeholder":"","lines":0,"wide":false},{"key":"choice","label":"동의 여부","placeholder":"","lines":0,"wide":false}]}]}];
  const writeBox=$('writeBox'),writtenFiles=docSpecs.map(()=>null);
  let editIndex=-1,editorInk='',writingDoc=false;
  function editorMessage(s,warn=false){
    write('wfMsg',s);
    $('wfMsg').classList.toggle('warn',warn);
  }
  function editorNames(k){
    return docSpecs[k].sections.flatMap(section=>section.fields.map(f=>f.key)).filter(key=>key!=='choice');
  }
  function collectWritten(k){
    const data={name:$('wfName').value.trim(),date:$('wfDate').value.trim(),
                ink:editorInk,signature:editorInk?'':$('wfSignText').value.trim()};
    for(const key of editorNames(k))data[key]=$('wf'+k+key).value.trim();
    if(k===1)data.choice=$('wfYes').checked?'동의함':$('wfNo').checked?'동의하지 않음':'';
    return data;
  }
  function isDraft(k,data){
    return !data.name||!data.date||(!data.ink&&!data.signature)||docSpecs[k].required.some(key=>!data[key]);
  }
  function hintWriting(){
    if(editIndex<0||writingDoc)return;
    const k=editIndex,data=collectWritten(k);
    const draft=isDraft(k,data);
    const missing=[];
    if(!data.name)missing.push('성명');
    if(!data.date)missing.push('작성일');
    for(const f of docSpecs[k].sections.flatMap(s=>s.fields))if(docSpecs[k].required.includes(f.key)&&!data[f.key])missing.push(f.key==='choice'?'동의 여부':f.label);
    if(!(data.signature||data.ink))missing.push('서명');
    editorMessage(draft?missing.join(', ')+' 미입력 시 작성 중으로 표시됩니다.':'첨부한 뒤에도 이 창에서 다시 수정할 수 있습니다.');
    write('wfAttach',draft?'초안 첨부':'첨부하기');
  }
  function syncEditorInk(){
    if(editIndex>=0)showMemory(true);
    $('wfSignText').hidden=!!editorInk;
    $('wfImage').hidden=!editorInk;
    if(editorInk)$('wfImage').src=editorInk;
    else $('wfImage').removeAttribute('src');
    $('wfClear').hidden=!(editorInk||$('wfSignText').value);
  }
  function attachInk(png){
    editorInk=png;$('wfSignText').value='';syncEditorInk();editingChanged=true;hintWriting();
  }
  function openWriting(k){
    if(!docSpecs[k]||writingDoc||makingZip||writeBox.open||dlg.open)return;
    sigVersion++;editIndex=k;
    const spec=docSpecs[k],data=writtenFiles[k]?.data||{};
    write('wfTitle',k<2?'서류 작성':spec.title);
    write('wfGuide',spec.guide);
    write('wfCopy','[자문'+part+'] 성명·소속 가져오기');
    for(let n=0;n<docSpecs.length;n++)$('wfPage'+n).hidden=n!==k;
    for(const key of editorNames(k))$('wf'+k+key).value=data[key]||'';
    const today=new Date();
    $('wfName').value=data.name||'';
    $('wfDate').value=data.date??[today.getFullYear(),two(today.getMonth()+1),two(today.getDate())].join('-');
    $('wfYes').checked=data.choice==='동의함';$('wfNo').checked=data.choice==='동의하지 않음';
    if(k===1)syncChoice();
    $('wfSignText').value=data.signature||'';editorInk=data.ink||'';
    syncEditorInk();editingChanged=false;hintWriting();
    writeBox.showModal();writeBox.scrollTop=0;
    $(k<2?'wf'+k+'name':'wf'+k+'affiliation').focus({preventScroll:true});
  }
  function closeWriting(){
    ++sigVersion;
    editingChanged=false;editorInk='';
    if(editIndex>=0)for(const key of editorNames(editIndex))$('wf'+editIndex+key).value='';
    $('wfName').value='';$('wfDate').value='';$('wfSignText').value='';
    $('wfYes').checked=false;$('wfNo').checked=false;
    editIndex=-1;syncEditorInk();writeBox.close();
  }
  function dismissWriting(){
    if(writingDoc)return;
    if(editingChanged&&!confirm('이번에 입력한 변경 내용을 버리고 돌아갈까요? 이전에 첨부한 파일은 유지됩니다.'))return;
    closeWriting();
  }
  writeBox.oncancel=e=>{e.preventDefault();dismissWriting();};
  $('wfClose').onclick=$('wfCancel').onclick=dismissWriting;
  writeBox.oninput=e=>{
    if(e?.target===$('wfSignText'))memorizeSign(true);
    if(editIndex<2&&editIndex>=0){
      const front=$('wf'+editIndex+'name');
      if(e?.target===front)$('wfName').value=front.value;
      else if(e?.target===$('wfName'))front.value=$('wfName').value;
      if(e?.target===$('wfNo')||e?.target===$('wfYes'))syncChoice();
    }
    editingChanged=true;syncEditorInk();hintWriting();
  };
  function syncChoice(){
    const line=$('wfDecisionText');
    if(!line)return;
    if(!line.dataset.yes)line.dataset.yes=line.textContent;
    line.textContent=$('wfNo').checked?'개인정보의 수집·이용 및 제3자 제공에 동의하지 않습니다.':line.dataset.yes;
  }
  $('wfCopy').onclick=()=>{
    const d=fieldsNow(),k=editIndex;
    const mapped=[['wfName',d.name],['wf'+k+'affiliation',d.affiliation]];
    if(k<2)mapped.push(['wf'+k+'name',d.name]);
    let used=0;
    for(const [id,value] of mapped){
      if(value?.trim()&&!$(id).value.trim()){$(id).value=value;used++;}
    }
    if(used){editingChanged=true;hintWriting();}
    else editorMessage('현재 자문에서 가져올 값이 없거나 해당 칸이 이미 채워져 있습니다.',true);
  };
  $('wfDraw').onclick=()=>{++sigVersion;startPad();clearPad();sigMessage(drawMessage);};
  $('wfPaste').onclick=pasteFromButton;
  $('wfUpload').onclick=()=>{writeBox.append($('sigFile'));$('sigFile').click();};
  $('wfSign').onpaste=pasteFromEvent;
  $('wfClear').onclick=()=>{++sigVersion;attachInk('');$('wfSignText').focus();};
  $('wfAttach').onclick=async()=>{
    if(writingDoc||editIndex<0)return;
    const k=editIndex,data=collectWritten(k),draft=isDraft(k,data);
    if(!Object.keys(data).some(key=>key!=='date'&&data[key])){editorMessage('서류에 넣을 내용을 먼저 작성하세요.',true);return;}
    const spec=docSpecs[k];
    const name=spec.title+(draft?'_작성중':'')+'.docx';
    writingDoc=true;
    const controls=Array.from(writeBox.querySelectorAll('input,textarea,button'));
    controls.forEach(node=>node.disabled=true);editorMessage('Word 문서를 작성하고 있습니다.');
    try{
      const b=await officialWord(k,{...data,draft});
      const file=new File([b],name,{type:b.type});
      const prev=slots[k].indexOf(writtenFiles[k]?.file);
      if(prev>=0)slots[k].splice(prev,1,file);else slots[k].unshift(file);
      writtenFiles[k]={data,file,draft};attachmentsChanged=true;
      closeWriting();renderFiles();
      if(!packageBox.open)notify('작성한 서류를 첨부했습니다. 첨부 확인 및 ZIP 저장에서 확인하세요.');
      zipFeedback(name+' 파일을 공통 서류에 첨부했습니다. ZIP으로 저장해 주세요.');
    }catch(e){editorMessage('문서를 첨부하지 못했습니다. '+e.message,true);}
    finally{writingDoc=false;controls.forEach(node=>node.disabled=false);}
  };
  function saveWriting(f){
    const u=URL.createObjectURL(f),a=document.createElement('a');
    a.href=u;a.download=f.name;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
  }
  for(let k=0;k<4;k++){
    if(k<docSpecs.length)$('write'+k).onclick=()=>openWriting(k);
    $('slot'+k).onpaste=e=>{
      const f=pickImage(e.clipboardData);
      if(f){e.preventDefault();addFiles(k,[f]);}
    };
  }

  async function saveEditor(format){
    if(writingDoc||editIndex<0)return;
    const k=editIndex,d=collectWritten(k);d.draft=isDraft(k,d);
    writingDoc=true;
    const btns=['wfWord','wfPdf','wfAttach'];
    for(const b of btns)$(b).disabled=true;
    editorMessage('파일을 준비하고 있습니다.');
    try{
      const blob=format==='pdf'?await officialPdf(k,d):await officialWord(k,d);
      saveWriting(new File([blob],docSpecs[k].title+(d.draft?'_작성중':'')+'.'+format,{type:blob.type}));
      editorMessage('파일을 내려받습니다. ZIP에 포함하려면 첨부 버튼을 누르세요.');
    }catch(e){editorMessage('저장 실패 · '+e.message,true);}
    finally{writingDoc=false;for(const b of btns)$(b).disabled=false;}
  }
  $('wfPdf').onclick=()=>saveEditor('pdf');
  $('wfWord').onclick=()=>saveEditor('docx');

  // Small, local A4 PDF renderer. Text is Unicode mapped and selectable.
  const paperColors={navy:'103B5D',teal:'006C70',muted:'476175',ink:'172F42',line:'B3C6D1',pale:'F5F9FB',mint:'E6F4F3',white:'FFFFFF',light:'EBF3F7'};
  function a4Document(){
    const W=595.28,H=841.89,objects=[null,null,null],pages=[],glyphs=new Map(),units=[],extraImages=new Map();
    const J=n=>Number(n.toFixed(3)).toString();
    const rgb=val=>(paperColors[val]||val).match(/../g).map(s=>J(parseInt(s,16)/255)).join(' ');
    const ascii=s=>new TextEncoder().encode(s),u16=n=>n.toString(16).padStart(4,'0');
    const obj=b=>{objects.push(b);return objects.length-1;};
    function stream(raw,extra=''){
      if(typeof raw==='string')raw=ascii(raw);
      return obj(new Blob(['<< /Length '+raw.length+' '+extra+' >>\nstream\n',raw,'\nendstream']));
    }
    let current;
    const cmd=s=>current.push(s);
    function page(){current=[];pages.push(current);return current;}
    const norm=s=>String(s??'').normalize('NFC').replace(/\t/g,'   ').replace(/\r/g,'').replace(/[\x00-\x09\x0b-\x1f\u200b-\u200f\ufeff]/g,'');
    const advance=(char,sz)=>(pdfFont.width[char.codePointAt(0)]??1000)*sz/1000;
    const width=(text,sz)=>Array.from(norm(text)).reduce((w,c)=>w+advance(c,sz),0);
    function lines(value,max,sz){
      const result=[];
      for(const paragraph of norm(value).split('\n')){
        let line='',w=0;
        for(const char of paragraph){
          const dx=advance(char,sz);
          if(line&&w+dx>max+.01){
            const space=line.lastIndexOf(' ');
            if(space>0&&width(line.slice(space+1),sz)<=max*.34&&!/^\s/.test(char)){
              result.push(line.slice(0,space).trimEnd());line=line.slice(space+1);
            }else{result.push(line.trimEnd());line='';}
            w=width(line,sz);
            if(!line&&char===' ')continue;
          }
          line+=char;w+=dx;
        }
        result.push(line.trimEnd());
      }
      return result;
    }
    function jpeg(c){
      const bytes=unpack64(c.toDataURL('image/jpeg',.96).split(',')[1]);
      return stream(bytes,'/Type /XObject /Subtype /Image /Filter /DCTDecode /Width '+c.width+' /Height '+c.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8');
    }
    function placeImage(id,x,y,w,h){
      cmd('q '+J(w)+' 0 0 '+J(h)+' '+J(x)+' '+J(H-y-h)+' cm /A'+id+' Do Q');
    }
    function uncommon(char,x,y,size,color){
      const key=char+color;
      if(!extraImages.has(key)){
        const c=document.createElement('canvas');c.width=c.height=96;
        const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,96,96);
        g.font='80px "Malgun Gothic", "Noto Sans CJK KR", sans-serif';
        g.fillStyle='#'+(paperColors[color]||color);g.textAlign='center';g.fillText(char,48,77,94);
        extraImages.set(key,jpeg(c));
      }
      placeImage(extraImages.get(key),x,y-size*.84,size,size);
    }
    function text(str,x,y,size=10,color='ink',strong=false,align='left'){
      str=norm(str).replace(/\n/g,' ');
      if(align!=='left')x-=width(str,size)*(align==='center'?.5:1);
      let buf='',origin=x;
      const flush=()=>{
        if(!buf)return;
        cmd('q '+rgb(color)+' rg '+(strong?rgb(color)+' RG '+J(size*.033)+' w 1 J 1 j ':'')+
          'BT /KR '+J(size)+' Tf '+(strong?'2 Tr ':'0 Tr ')+'1 0 0 1 '+J(origin)+' '+J(H-y)+' Tm <'+buf+'> Tj ET Q');
        buf='';
      };
      for(const char of str){
        const cp=char.codePointAt(0);
        if(!pdfFont.gid[cp]){flush();uncommon(char,x,y,size,color);x+=size;origin=x;continue;}
        if(!glyphs.has(cp)){units.push(cp);glyphs.set(cp,units.length);}
        buf+=u16(glyphs.get(cp));x+=advance(char,size);
      }
      flush();
    }
    function rect(x,y,w,h,fill=null,stroke='line',lw=.55){
      cmd('q '+(fill?rgb(fill)+' rg ':'')+(stroke?rgb(stroke)+' RG '+J(lw)+' w ':'')+[x,H-y-h,w,h].map(J).join(' ')+' re '+(fill?stroke?'B':'f':'S')+' Q');
    }
    function line(x,y,a,b,color='line',weight=.6){
      cmd('q '+rgb(color)+' RG '+J(weight)+' w 1 J '+J(x)+' '+J(H-y)+' m '+J(a)+' '+J(H-b)+' l S Q');
    }
    function fit(str,x,y,w,h,size=10,c='ink',bold=false,align='left',pad=5){
      if(!str)return;
      str=norm(str);
      let list;
      do{
        list=lines(str,w-2*pad,size);
        if((list.length-1)*size*1.32+size<=h-2||size<=6)break;
        size-=.25;
      }while(size>5.7);
      const base=y+h/2-(list.length-1)*size*.66+size*.34;
      list.forEach((s,j)=>text(s,align==='center'?x+w/2:align==='right'?x+w-pad:x+pad,base+j*size*1.32,size,c,bold,align));
    }
    async function ink(data,x,y,w,h){
      if(!data)return;
      const bmp=await decodeSignature(new Blob([unpack64(data.split(',')[1])],{type:'image/png'}));
      const can=document.createElement('canvas');can.width=bmp.width;can.height=bmp.height;
      const ctx=can.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,can.width,can.height);ctx.drawImage(bmp,0,0);
      bmp.close?.();const scale=Math.min(w/can.width,h/can.height);
      const id=jpeg(can);extraImages.set('sig'+id,id);
      placeImage(id,x+(w-can.width*scale)/2,y+(h-can.height*scale)/2,can.width*scale,can.height*scale);
    }
    function finish(footer){
      pages.forEach((ops,i)=>{current=ops;footer(i+1,pages.length);});
      const ff=stream(unpack64(pdfFont.font),'/Filter /FlateDecode /Length1 '+pdfFont.length);
      const fd=obj('<< /Type /FontDescriptor /FontName /'+pdfFont.name+' /Flags 4 /FontBBox ['+pdfFont.bbox.join(' ')+'] /ItalicAngle 0 /Ascent '+pdfFont.ascent+' /Descent '+pdfFont.descent+' /CapHeight 735 /StemV 80 /FontFile2 '+ff+' 0 R >>');
      const map=new Uint8Array(2*units.length+2),v=new DataView(map.buffer);
      units.forEach((cp,i)=>v.setUint16(i*2+2,pdfFont.gid[cp]));
      const mt=stream(map);
      const cf=obj('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /'+pdfFont.name+' /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor '+fd+' 0 R /DW 1000 /W [1 ['+units.map(cp=>pdfFont.width[cp]??1000).join(' ')+']] /CIDToGIDMap '+mt+' 0 R >>');
      let cmap='/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /KR-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n';
      for(let i=0;i<units.length;i+=96){
        const block=units.slice(i,i+96);
        cmap+=block.length+' beginbfchar\n'+block.map((cp,j)=>'<'+u16(i+j+1)+'> <'+u16(cp)+'>').join('\n')+'\nendbfchar\n';
      }
      const u=stream(cmap+'endcmap\nCMapName currentdict /CMap defineresource pop\nend\nend');
      const font=obj('<< /Type /Font /Subtype /Type0 /BaseFont /'+pdfFont.name+' /Encoding /Identity-H /DescendantFonts ['+cf+' 0 R] /ToUnicode '+u+' 0 R >>');
      const images=Array.from(extraImages.values()).map(n=>'/A'+n+' '+n+' 0 R').join(' ');
      const res=obj('<< /Font << /KR '+font+' 0 R >> /XObject << '+images+' >> >>');
      const ids=pages.map(ops=>{
        const id=stream(ops.join('\n')+'\n');
        return obj('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+W+' '+H+'] /Resources '+res+' 0 R /Contents '+id+' 0 R >>');
      });
      objects[1]='<< /Type /Catalog /Pages 2 0 R /Lang (ko-KR) >>';
      objects[2]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(n=>n+' 0 R').join(' ')+'] >>';
      const chunks=[],offsets=[];
      let length=0;
      function add(value){const part=typeof value==='string'?ascii(value):value;chunks.push(part);length+=part.size??part.length;}
      add('%PDF-1.7\n%');add(Uint8Array.of(238,239,242,243,10));
      for(let i=1;i<objects.length;i++){offsets.push(length);add(i+' 0 obj\n');add(objects[i]);add('\nendobj\n');}
      const at=length;
      add('xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+at+'\n%%EOF\n');
      return new Blob(chunks,{type:'application/pdf'});
    }
    return {page,text,width,lines,fit,rect,line,ink,finish};
  }

  async function officialWord(k,d){
    if(k!==0&&k!==1)throw new Error('문서 종류를 확인해 주세요.');
    const parts={...assets.parts},pages=assets.pages;
    const date=String(d.date||'').match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    const declaration=d.choice==='동의함'?'상기 내용에 대하여 설명을 들었으며, 본인의 의지에 의하여\n개인정보를 제공하고, 이용 및 제3자 제공에 동의합니다.':d.choice==='동의하지 않음'?'상기 개인정보의 수집·이용 및 제3자 제공에 동의하지 않습니다.':'동의 여부 미선택';
    const entries={...d,year:date?.[1]||'',month:date?date[2].padStart(2,'0'):'',day:date?date[3].padStart(2,'0'):'',declaration};
    const xml=v=>String(v??'').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu,'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
    const plain=s=>'<w:r><w:rPr><w:rFonts w:ascii="맑은 고딕" w:hAnsi="맑은 고딕" w:eastAsia="맑은 고딕" w:cs="맑은 고딕"/></w:rPr>'+xml(s).split(/\r\n|\n|\r/).map(line=>line.split('\t').map(txt=>'<w:t xml:space="preserve">'+txt+'</w:t>').join('<w:tab/>')).join('<w:br/>')+'</w:r>';
    const files=[];
    let page=pages[k],sig='';
    if(d.ink){
      if(!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(d.ink))throw new Error('서명을 다시 확인해 주세요.');
      const bytes=Uint8Array.from(atob(d.ink.slice(22)),c=>c.charCodeAt(0));
      if(bytes.length<24||new DataView(bytes.buffer).getUint32(0)!==0x89504e47)throw new Error('서명 이미지 형식을 확인해 주세요.');
      files.push({name:'word/media/signature.png',blob:new Blob([bytes],{type:'image/png'})});
      parts['[Content_Types].xml']=parts['[Content_Types].xml'].replace('</Types>','<Default Extension="png" ContentType="image/png"/></Types>');
      parts['word/_rels/document.xml.rels']=parts['word/_rels/document.xml.rels'].replace('</Relationships>','<Relationship Id="rIdSignature" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/signature.png"/></Relationships>');
      page=page.replace(/<w:rPr><w:rFonts[^>]*\/><\/w:rPr><\/w:pPr>%%signature%%/,'<w:spacing w:line="480" w:lineRule="atLeast"/>$&');
      sig='<w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1188000" cy="297000"/><wp:docPr id="1" name="서명"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="signature.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdSignature"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1188000" cy="297000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
    }
    parts['word/document.xml']=page.replace(/%%([a-zA-Z0-9]+)%%/g,(_,key)=>key==='draft'?(d.draft?' (작성 중)':''):key==='signature'&&sig?sig:entries[key]==null||entries[key]===''?'':plain(entries[key]));
    for(const [name,body] of Object.entries(parts))files.push({name,blob:new Blob([body])});
    return new Blob([await makeBundle(files)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  }

  // A4 printed expert forms. The table boundaries match the submitted Word pages.
  async function officialPdf(k,d){
    const copy=["전문가 이력서", "※ 다른 양식으로 작성한 전문가 이력서도 제출하실 수 있습니다.", "■  인적사항", "■  학력", "■  경력", "", "전문가 자문료 지급 및 개인정보 동의서", "■  전문가 인적정보", "■  개인정보 동의서", "(사)한국선급에서 ‘전문가 자문료’ 수당을 지급하기 위하여 다음과 같이 개인정보를 수집하여야 합니다.\n우리 (사)한국선급이 개인정보를 수집하기 위해서는 「개인정보 보호법」 제15조 내지 제22조에 따라\n동의를 얻어야 합니다. 이에 다음과 같은 정보 제공에 대하여 동의를 요청합니다.", "1. 개인정보의 수집·이용의 목적", "·  ‘전문가 자문료’ 수당 지급", "·  원천징수 영수증 작성 및 제출(관할 세무서)", "2. 수집하려는 개인정보의 항목", "·  전문가 인적정보 표 항목", "3. 개인정보의 보유기간 및 이용기간", "·  관할 세무서에 제출 후 폐기", "4. 제3자 제공", "·  원천징수 이행 의무자로서 관할 세무서에 원천징수 영수증을 신고", "·  제공정보 : 성명, 주민등록번호, 주소, 자문수당", "5. 개인정보 동의 거부 시", "·  관련 세무법에 따라 과태료가 발생할 수 있습니다.", "상기 내용에 대하여 설명을 들었으며, 본인의 의지에 의하여\n개인정보를 제공하고, 이용 및 제3자 제공에 동의합니다."];
    const p=a4Document(),center=595.28/2,title='172735',navy='253D50',ink='141B20',edge='A1AEB8',fill='EEF2F5';
    p.page();
    const section=(n,y)=>{
      p.rect(52,y-8.1,7.8,7.8,navy,null);
      p.text(copy[n].replace(/^■\s*/u,''),68.5,y,13,navy,true);
    };
    const grid=(x,y)=>{
      function box(i,j,text,c=1,r=1,head=false){
        const w=x[i+c]-x[i],h=y[j+r]-y[j],sz=10.5;
        p.rect(x[i],y[j],w,h,head?fill:null,edge,.5);
        if(text){
          // Do not silently overlap adjacent rows for very long responses.
          const pad=head?2:4;
          const low=5.7;
          const rows=p.lines(text,w-2*pad,low);
          if((rows.length-1)*low*1.32+low>h-2)throw new Error('칸에 맞게 내용을 줄여 주세요. ('+copy[k?6:0]+' '+(j+1)+'행 '+(i+1)+'열)');
          p.fit(text,x[i],y[j],w,h,sz,head?navy:ink,head,'center',pad);
        }
      }
      return {
        h:(i,j,text,c=1,r=1)=>box(i,j,text,c,r,true),
        v:(i,j,key,c=1)=>box(i,j,d[key]||'',c),
        end:()=>{p.line(x[0],y[0],x[x.length-1],y[0],navy,1.1);p.line(x[0],y[y.length-1],x[x.length-1],y[y.length-1],'8F9DA8',.75);}
      };
    };
    const textLine=(line,x,y,sz=10.5,b=false,color=ink)=>{
      const n=Math.min(sz,sz*(544.3-x)/Math.max(.01,p.width(line,sz)));
      p.text(line,x,y,n,color,b);
    };
    p.text(copy[k?6:0]+(d.draft?' (작성 중)':''),center,69.35,18,title,true,'center');
    if(k===0){
      p.text(copy[1],center,90.55,10.5,'455966',false,'center');
      section(2,121.65);
      let t=grid([51,121.9,272.1,360,544.3],[130.95,160.05,188.85,217.65,250.8]);
      [['성명','name','주민등록번호','rrn'],['소속','affiliation','직위','rank'],['연락처','phone','이메일','email']].forEach(([a,b,c,e],j)=>{
        t.h(0,j,a);t.v(1,j,b);t.h(2,j,c);t.v(3,j,e);
      });
      t.h(0,3,'주소');t.v(1,3,'address',3);t.end();
      section(3,277.95);
      t=grid([51,189.9,314.6,459.2,544.3],[287.25,314.35,340.35,366.35,392.35,418.35,444.35,481.8]);
      ['재학 기간','학교명','전공','학위'].forEach((s,i)=>{
        t.h(i,0,s);
        for(let j=0;j<5;j++)t.v(i,j+1,'edu'+j+i);
      });
      t.h(0,6,'최종 학위논문 제목');t.v(1,6,'thesis',3);t.end();
      section(4,508.95);
      t=grid([51,189.9,292,374.1,544.3],[518.25,545.35,583.35,621.35,659.35,697.5]);
      ['근무 기간','기관명','직위','주요 업무'].forEach((s,i)=>{
        t.h(i,0,s);
        for(let j=0;j<4;j++)t.v(i,j+1,'job'+j+i);
      });
      t.end();
    }else{
      section(7,104.15);
      const t=grid([51,90.7,153.1,289.1,382.7,544.3],[114.95,147.15,179.15,211.05,243.05,274.95,307.1]);
      t.h(0,0,'성명',2);t.v(2,0,'name');t.h(3,0,'주민등록번호');t.v(4,0,'rrn');
      t.h(0,1,'직장',1,4);
      [['기관명','affiliation','직장 전화','officePhone'],['부서','dept','휴대전화','phone'],['직위/직급','rank','이메일','email']].forEach(([a,b,c,e],j)=>{
        t.h(1,j+1,a);t.v(2,j+1,b);t.h(3,j+1,c);t.v(4,j+1,e);
      });
      t.h(1,4,'주소');t.v(2,4,'address',3);
      t.h(0,5,'은행');t.h(1,5,'은행명');t.v(2,5,'bank');t.h(3,5,'계좌번호(본인)');t.v(4,5,'account');t.end();
      section(8,338.2);
      copy[9].split('\n').forEach((s,j)=>textLine(s,51.1,361.6+j*16.5));
      [417,433.2,449.2,471.5,487.7,510,526.2,548.5,564.7,580.7,603,619.2].forEach((y,i)=>{
        const b=[0,3,5,7,10].includes(i);
        textLine(copy[10+i],b?51.1:58.5,y,b?11:10.5,b,b?title:ink);
      });
      const phrase=d.choice==='동의함'?copy[22]:d.choice==='동의하지 않음'?'개인정보 수집·이용 및 제3자 제공에 동의하지 않습니다.':'개인정보 수집·이용 및 제3자 제공 동의 여부 미선택';
      phrase.split('\n').forEach((s,j)=>textLine(s,51.1,646+j*17));
    }
    const base=k?726.8:749.3;
    const match=String(d.date||'').match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/),parts=match?match.slice(1):['','',''];
    for(const [x,label] of [[56.5,'작성일'],[145.5,'년'],[190.85,'월'],[236.2,'일'],[262.55,'성명'],[401.45,'서명']]){
      p.text(label,x,base,10.5,ink,label.length>1);
    }
    const ranges=[[90.7,141.7],[158.7,187.1],[204.1,232.4],[294.8,388.3],[433.7,544.3]];
    const values=[...parts,d.name,d.ink?'':d.signature];
    ranges.forEach(([x,x2],i)=>{
      p.line(x,base+3.7,x2,base+3.7,'52616B',.6);
      if(values[i]){
        const value=String(values[i]);
        if(p.width(value,10.5)<=x2-x-4)p.text(value,(x+x2)/2,base,10.5,ink,false,'center');
        else p.fit(value,x,base-19,x2-x,22,10.5,ink,false,'center',2);
      }
    });
    if(d.ink)await p.ink(d.ink,435.7,base-23,106.6,26);
    return p.finish(()=>{});
  }

  async function reportPdf(i,a){
    const f=forms[i-1],p=a4Document();
    const {text,fit,rect,line}=p,L=44,R=551,W=507;
    const long=[],summary=totalStats(a.scores),tag='[자문'+i+']';
    const label=(s,x,y,w,h,c='light',bold=true)=>{rect(x,y,w,h,c);fit(s,x,y,w,h,9.6,'navy',bold,'center',3);};
    function head(title,right,status){
      p.page();text(f.mast,L,33,10.1,'navy',true);
      if(status)text(status,(L+R)/2,33,9,'muted',false,'center');
      text(tag+'   자문의견서',R,33,10.2,'teal',true,'right');
      line(L,42,R,42,'teal',1.1);
      fit(title,L,44,313,40,17,'navy',true,'left',0);
      fit(right,R-184,44,184,40,10,'teal',true,'right',0);
    }
    function normal(str,heading,x,y,w,h,sz,align='left',limit=3){
      if(!str)return;
      const all=p.lines(str,w-12,sz);
      if(all.length>limit){
        long.push([heading,str]);
        const cut=all.slice(0,limit-1).join('\n');
        fit((cut?cut+'\n':'')+'[전체 내용은 별지 '+long.length+'항 참조]',x,y,w,h,sz,'ink',false,align,6);
      }else fit(str,x,y,w,h,sz,'ink',false,align,6);
    }
    function meta(){
      let x=L;
      for(const [key,v,k,w] of [['소속·직위',a.affiliation,57,159],['성명',a.name,39,83],['작성일',a.date||'년      월      일',45,124]]){
        label(key,x,86,k,29);x+=k;
        rect(x,86,w,29);normal(v,key,x,86,w,29,9.6,'center',2);x+=w;
      }
    }
    function scale(page,y){
      text('평가 방법',L,y,9.5,'navy',true);
      fit(page.method,L+53,y-10,W-53,15,9.2,'ink',false,'left',0);
      text('평가 기준',L,y+19,9.5,'navy',true);
      scoreNames.forEach((s,j)=>{text(j+'점',L+53+j*81,y+19,9.6,'teal',true);text(s,L+73+j*81,y+19,9.4);});
    }
    function grid({k,from,to},y){
      const [heading,qs]=f.areas[k],range=f.ranges[k],stat=areaStats(a.scores,range);
      text(letters[k]+'.',L,y+14,13,'teal',true);
      fit(heading+(from?' (계속)':''),L+21,y-2,360,21,13,'navy',true,'left',0);
      if(!from){
        text('소계',R-120,y+13,10,'teal',true);
        text((stat.n?stat.value+'점':'(          )')+'   /   '+range.max+'점',R,y+13,10,'navy',true,'right');
      }
      y+=headerHeight;
      // 검토 위치 열은 화면에만 둔다. PDF는 그 폭을 평가 문항에 준다(2026-12-15 사용자 지정).
      const widths=[29,333,29,29,29,29,29];let x=L;
      for(const [j,name] of ['번호',f.focus?'IMO 제출 전 검토 사항':'평가 문항','0점','1점','2점','3점','4점'].entries()){
        rect(x,y,widths[j],headerHeight,'navy');fit(name,x,y,widths[j],headerHeight,9.3,'white',true,'center',1);x+=widths[j];
      }
      y+=headerHeight;
      for(let j=from;j<to;j++){
        const n=range.start+j;const h=rowHeight;let x=L;
        for(let t=0;t<widths.length;t++){
          const w=widths[t],chosen=t>=2&&a.scores[n]===t-2;
          rect(x,y,w,h,chosen?'mint':(j%2?'pale':'white'));
          if(t===0)fit(two(n+1),x,y,w,h,9.6,'navy',true,'center',1);
          else if(t===1)fit(qs[j][1],x,y,w,h,9.9,'ink',false,'left',6.3);
          else{
            const mx=x+w/2,my=y+h/2;
            rect(mx-5.25,my-5.25,10.5,10.5,'white',chosen?'teal':'navy',chosen?1.15:.77);
            if(chosen){line(mx-3.2,my,mx-.7,my+3,'teal',1.8);line(mx-.7,my+3,mx+4.2,my-4.4,'teal',1.8);}
          }
          x+=w;
        }
        y+=h;
      }
      if(to<qs.length)return y;
      label('개인 평가 의견',L,y,90,noteHeight,'mint');
      rect(L+90,y,W-90,noteHeight);
      normal(a.notes?.[k],heading+' · 개인 평가 의견',L+90,y,W-90,noteHeight,9.4,'left',4);
      return y+noteHeight;
    }
    function scoresTable(y){
      text('영역별 점수와 총점',L,y+10,12.7,'navy',true);
      text(scoreNotice(f,summary.n),R,y+10,9,'muted',false,'right');
      y+=18;
      const widths=[242,96,74,95];
      for(let r=-1;r<=f.areas.length;r++){
        const title=r===-1,final=r===f.areas.length,range=f.ranges[r];
        const stat=title?null:final?summary:areaStats(a.scores,range);
        const values=title?['평가 영역','문항 번호','배점','평가 점수']:[final?totalLabel(f):letters[r]+'.  '+f.areas[r][0],final?rangeLabel(1,f.total):range.label,final?'100점':range.max+'점',stat.n?stat.value+'점':'　　　점'];
        const h=title?20:final?23:summaryRow;
        let x=L;
        values.forEach((s,j)=>{
          rect(x,y,widths[j],h,title?'navy':final?'mint':'white');
          fit(s,x,y,widths[j],h,final?10.5:9.5,title?'white':final?'navy':j===3?'teal':'ink',title||final||j===3,title?'center':j===0?'left':j===3?'right':'center',6);
          x+=widths[j];
        });
        y+=h;
      }
      return y;
    }
    for(const [index,page] of f.pages.entries()){
      head(page.head,page.right,index===0&&f.firstStatus?progressLabel(f,summary.n):'');
      if(index===0)meta();
      const extra=index===0&&f.focus?23:0;
      if(extra){
        rect(L,120,W,20,'mint','mint');rect(L,120,2,20,'teal','teal');
        text('핵심 질문',L+8,133.5,9.3,'teal',true);
        fit(f.focus,L+59,120,W-64,20,9.2,'navy',true,'left',1);
      }
      scale(page,index===0?133+extra:99);
      let y=page.top;
      for(const [idx,block] of page.blocks.entries())y=grid(block,y+(idx?gridGap:0));
      if(page.summary){
        y=scoresTable(y+17);
        text(f.closing||'종합 의견과 우선 수정 제안',L,y+24,12.7,'navy',true);
        y+=32;
        if(f.decisions){
          rect(L,y,W,23,'mint');text('제출 판단',L+9,y+15,9.5,'teal',true);
          f.decisions.forEach((v,j)=>{
            const x=L+94+132*j;
            rect(x,y+6.5,10,10,'white','navy',.8);
            if(a.decision===v){
              line(x+1.5,y+11.6,x+4.1,y+14.2,'teal',1.55);
              line(x+4.1,y+14.2,x+8.7,y+8.5,'teal',1.55);
            }
            text(v,x+16,y+15,9.6,'navy',true);
          });
          y+=23;
        }
        rect(L,y,W,62);normal(a.overall,f.closing||'종합 의견과 우선 수정 제안',L,y,W,62,10,'left',4);
        y+=72;label('자문위원 성명',L,y,90,51);rect(L+90,y,151,51);normal(a.name,'자문위원 성명',L+90,y,151,51,11,'center',3);
        label('서명',L+241,y,65,51);rect(L+306,y,201,51);
        if(a.ink)await p.ink(a.ink,L+312,y+4,189,43);else normal(a.signature,'서명',L+306,y,201,51,12,'center',3);
      }
    }
    if(long.length){
      let y=0;
      const next=()=>{head('추가 기재 내용',f.title);y=96;};
      next();
      for(const [j,[label,str]] of long.entries()){
        if(y>732)next();
        text((j+1)+'.  '+label,L,y+11,11.4,'teal',true);y+=26;
        for(const row of p.lines(str,W,10.5)){
          if(y>762){next();text((j+1)+'.  '+label+' (계속)',L,y+11,11.4,'teal',true);y+=26;}
          text(row,L,y+11,10.5);y+=16;
        }
        y+=20;
      }
    }
    return p.finish((num,total)=>{
      line(L,792,R,792);text(tag,L,811,9,'teal',true);
      const writer=profileLine(a);
      if(writer)fit(f.title+'     |     '+writer,L+45,799,W-95,18,8.7,'muted',false,'left',0);
      else fit(f.title,L+45,799,W-95,18,9,'muted',false,'left',0);
      text(num+'   /   '+total,R,811,9.5,'navy',true,'right');
    });
  }

  async function writtenPdf(k){
    const record=writtenFiles[k];if(!record)throw new Error('저장할 서류를 먼저 작성해 주세요.');
    return officialPdf(k,{...record.data,draft:record.draft});
  }
  async function saveWrittenPDF(k){
    try{
      const file=writtenFiles[k].file,blob=await writtenPdf(k);
      saveWriting(new File([blob],file.name.replace(/\.docx$/i,'.pdf'),{type:'application/pdf'}));
      zipFeedback('작성한 서류를 PDF로 내려받습니다.');
    }catch(e){zipFeedback('PDF 저장에 실패했습니다. '+e.message,true);}
  }
  $('savePDF').onclick=async()=>{
    const id=part,rec=current(),revision=rec.revision,data=fieldsNow(),name=form.filename+(hasData(data)?(data.scores.includes(null)?'_작성중':'_평가결과'):'')+'.pdf';
    $('savePDF').disabled=true;
    try{
      const blob=await reportPdf(id,data);
      saveWriting(new File([blob],name,{type:'application/pdf'}));
      if(rec.revision===revision)rec.dirty=false;
      reflectTab(id);
      notify('[자문'+id+'] PDF를 내려받습니다. 입력 내용을 다시 불러오려면 Word로도 저장하세요.');
    }catch(e){notify('PDF를 저장하지 못했습니다. '+e.message,6500);}
    finally{$('savePDF').disabled=false;}
  };

  // The sidebar and the ZIP dialog use the same file lists, writers and pickers.
  function syncRail(){
    write('railTotal',slots.filter(group=>group.length>0).length+' / 4');
    slots.forEach((group,k)=>{
      const doc=writtenFiles[k],groupTitle=$('railGroup'+k),action=doc?'수정하기':'작성하기';
      groupTitle.classList.toggle('hasFile',group.length>0);
      write('railInfo'+k,group.length?((doc?.draft?'작성 중 · ':'')+group.length+'개'):'');
      if(k>1){
        const preview=$('railNames'+k);
        preview.hidden=!group.length;
        preview.textContent=group.length?group[0].name+(group.length>1?' 외 '+(group.length-1)+'개':''):'';
        preview.onclick=choosePackage;
        return;
      }
      write('railWrite'+k,action);
      const caption=docSpecs[k].title+' '+action;
      $('railWrite'+k).setAttribute('aria-label',caption);
      $('railWrite'+k).title=caption;
    });
  }
  for(let k=0;k<4;k++){
    const group=$('railGroup'+k),input=$('chosen'+k);
    if(k<2)$('railWrite'+k).onclick=()=>openWriting(k);
    // Move the shared picker into the active surface before invoking it, since
    // siblings of an open modal are inert. No file is duplicated when switching.
    function showPicker(container){
      if(makingZip)return;
      container.append(input);input.click();
    }
    $('railPick'+k).onclick=()=>showPicker(group);
    $('pick'+k).onclick=()=>showPicker($('slot'+k));
    group.ondragover=e=>{e.preventDefault();group.classList.add('over');};
    group.ondragleave=()=>group.classList.remove('over');
    group.ondrop=e=>{
      e.preventDefault();group.classList.remove('over');addFiles(k,e.dataTransfer.files);
    };
    group.onpaste=e=>{
      const file=pickImage(e.clipboardData);
      if(file){e.preventDefault();addFiles(k,[file]);}
    };
  }
  syncRail();
  if(typeof ResizeObserver!=='undefined'){
    // Tall cards follow the page scroll until the bottom action is visible.
    const railNode=$('rightRail');
    new ResizeObserver(()=>{
      railNode.style.setProperty('--rail-height',Math.ceil(railNode.offsetHeight)+'px');
    }).observe(railNode);
  }
}
