function scriptText(value,superScript) {
  const glyphs = superScript ? "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻" : "₀₁₂₃₄₅₆₇₈₉₊₋";
  return /^[0-9+-]+$/.test(value) ? value.replace(/./g,x=>glyphs["0123456789+-".indexOf(x)])
    : (superScript ? "^(" : "_(") + value + ")";
}

function mathText(node) {
  const part = key => directChildren(node,key).map(mathText).join("");
  switch(node.localName) {
    case "t": return node.textContent;
    case "f": return "(" + part("num") + ")/(" + part("den") + ")";
    case "rad": return part("deg") + "√(" + part("e") + ")";
    case "sSup": return part("e") + scriptText(part("sup"),true);
    case "sSub": return part("e") + scriptText(part("sub"),false);
    case "sSubSup": return part("e") + scriptText(part("sub"),false) + scriptText(part("sup"),true);
    case "d": return "(" + part("e") + ")";
    default: return Array.from(node.children).map(mathText).join("");
  }
}

function wordEmphasis(props,ns) {
  if (!props) return {};
  const bold = directChildren(props,"b")[0];
  return {
    bold: bold && !/^(false|off|0)$/i.test(bold.getAttributeNS(ns,"val") || ""),
    color: directChildren(props,"color")[0]?.getAttributeNS(ns,"val")?.toUpperCase()
  };
}

// Only collapse tables made entirely of question numbers and keys.
function wordAnswerTables(xml,ns) {
  const replacements = new Map();
  for (const table of xml.getElementsByTagNameNS(ns,"tbl")) {
    const rows = directChildren(table,"tr").map(row=>directChildren(row,"tc").map(cell=>
      normalizeHeader(Array.from(cell.getElementsByTagNameNS(ns,"t"),t=>t.textContent).join("").trim())
        .replace(/[.:]$/,"")));
    const keys = [];
    const num = v=>/^(?:cau\s*)?\d+$/.test(v);
    const letter = v=>/^[abcd]$/.test(v);
    const pair = (n,a)=>keys.push(n.replace(/\D/g,"")+"."+a.toUpperCase());
    const header = rows[0] || [];
    if (/^(cau|stt)$/.test(header[0]) && /^(dap an|da)$/.test(header[1])) rows.shift();
    for (let i=0;i<rows.length;i++) {
      const r=rows[i], next=rows[i+1];
      const a = /^(cau|stt|)$/.test(r[0]) ? r.slice(1) : r;
      if (a.length && a.every(num) && next) {
        const b=/^(dap an|da|)$/.test(next[0]) ? next.slice(1) : next;
        if (b.length!==a.length || !b.every(letter)) { keys.length=0;break; }
        a.forEach((n,k)=>pair(n,b[k]));
        i++;
      } else if (r.length && r.length%2===0 && r.every((v,j)=>j%2?letter(v):num(v))) {
        for(let k=0;k<r.length;k+=2)pair(r[k],r[k+1]);
      } else { keys.length=0; break; }
    }
    const paragraphs=Array.from(table.getElementsByTagNameNS(ns,"p"));
    if (!keys.length || paragraphs.length<2) continue;
    for (const p of paragraphs) replacements.set(p,"");
    replacements.set(paragraphs[0],"Bảng đáp án");
    replacements.set(paragraphs[1],keys.join(" "));
  }
  return replacements;
}

function normalizeOutline(paragraphs,strong) {
  const result=[];
  const read = p=>typeof p==="string" ? p : p.marked;
  let inKeys=false;
  for (let i=0;i<paragraphs.length;i++) {
    const p=paragraphs[i];
    let marked=read(p);
    if (strong) marked=marked.replace(/[ⒶⒷⒸⒹ]/g, (v,j,s) =>
      "*" + "ABCD"["ⒶⒷⒸⒹ".indexOf(v)] + (/^\s*[.):]/.test(s.slice(j+1)) ? "" : "."));
    const plain=normalizeHeader(withoutMarks(marked));
    if (/^(?:bang\s+)?dap an(?:\s+trac nghiem)?\s*[:.]?$/.test(plain)) inKeys=true;
    const inline=plain.match(/^(?:bang\s+)?dap an\s*:\s*((?:cau\s*)?\d+\s*[.):–-]?\s*[a-d]\b.*)$/);
    if (inline) {
      inKeys=true;
      result.push("Đáp án",inline[1]);
      continue;
    }
    const nums=plain.replace(/^(?:cau|stt)\s*[:.]?\s*/,"").split(/\s+/);
    if (i+1<paragraphs.length && nums.length>=2 && nums.every(n=>/^\d+$/.test(n))) {
      const letters=normalizeHeader(withoutMarks(read(paragraphs[i+1]))).replace(/^(?:dap an|da)\s*[:.]?\s*/,"").split(/\s+/);
      if (letters.length===nums.length && letters.every(v=>/^[abcd]$/.test(v))) {
        if (!inKeys) result.push("Đáp án");
        inKeys=true;
        result.push(nums.map((n,j)=>n+"."+letters[j]).join(" "));
        i++;
        continue;
      }
    }
    if(inKeys && /^cau\s*\d+\s*[:.]?\s*a[.)]/.test(plain)) {
      const parts=[...plain.matchAll(/([a-d])[.)]\s*(dung|sai|d|s)\b/g)];
      if (parts.length===4) {
        result.push("Câu "+plain.match(/\d+/)[0],...parts.map(m=>m[1]+") "+(m[2].startsWith("d")?"Đúng":"Sai")));
        continue;
      }
    }
    result.push(typeof p==="string" ? marked : {...p,marked});
  }
  return result;
}

function detectOutline(filename,paragraphs) {
  const head=normalizeHeader(filename+" "+paragraphs.slice(0,6).map(p=>withoutMarks(p.marked??p)).join(" "));
  const subjects={biology:"sinh(?: hoc)?",history:"lich su",geography:"dia li|dia ly",physics:"vat li|vat ly",
    chemistry:"hoa hoc|hoa",informatics:"tin hoc","economics-law":"ktpl|kinh te va phap luat"};
  const matches=SUBJECTS.filter(s=>subjects[s.id] && new RegExp("\\b("+subjects[s.id]+")\\s*(?:lop\\s*)?1[012]\\b").test(head));
  return matches.length===1 ? matches[0] : null;
}

let ocrLibrary;
let scanWorker;
async function recognizeScan(page) {
  if (!ocrLibrary) ocrLibrary=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src="https://cdn.jsdelivr.net/npm/tesseract.js@6.0.1/dist/tesseract.min.js";
    script.onload=resolve;
    script.onerror=()=>{ocrLibrary=null;reject(new Error("Không tải được bộ OCR. Kiểm tra mạng."));};
    document.head.append(script);
  });
  await ocrLibrary;
  scanWorker ??= await window.Tesseract.createWorker("vie");
  const base=page.getViewport({scale:1});
  const viewport=page.getViewport({scale:Math.min(2.5,2100/Math.max(base.width,base.height))});
  const canvas=document.createElement("canvas");
  canvas.width=viewport.width;
  canvas.height=viewport.height;
  await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
  const {data}=await scanWorker.recognize(canvas);
  canvas.width=canvas.height=0;
  return data.text.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
}

function setupOutlinePreferences() {
  const box=byId("templateChoice");
  const color=document.createElement("select");
  color.id="templateColor";
  color.add(new Option("Mặc định · chữ đỏ",""));
  box.append(color);
  if(!currentUser || !db) return;
  const subject=selectedSubject;
  db.rpc("quiz_marker_templates",{p_subject:subject}).then(({data})=>{
    if (Array.isArray(data)) for(const code of data) color.add(new Option("Mẫu đã duyệt · #"+code,code));
  }).catch(()=>{});
  if(isQuizAdmin) {
    const input=editField(box,"Màu chữ đáp án bổ sung","#008000");
    input.type="color";
    const status=element("p","");
    box.append(makeButton("Duyệt và lưu mẫu màu cho môn này",async()=>{
      const code=input.value.slice(1).toUpperCase();
      const {error}=await db.rpc("quiz_marker_templates",{p_subject:subject,p_color:code});
      if(error){status.textContent=adminError(error);return;}
      if(![...color.options].some(o=>o.value===code)) color.add(new Option("Mẫu đã duyệt · #"+code,code));
      color.value=code;
      status.textContent="Đã lưu mẫu. Chọn lại tệp để quét.";
    }),status);
  }
}

let scanPage=0;
let lastAutoTitle="";
// Reuse the text of four mislabelled options for review, never infer their key.
function recoverOptions(raw) {
  const labels=[...raw.matchAll(/(?:^|\s)\*?[A-D][.):]\s+/g)];
  if(labels.length!==4)return null;
  const prompt=raw.slice(0,labels[0].index).replace(/^Câu\s*\d+[.):]?\s*/i,"").trim();
  const options=labels.map((m,i)=>({
    key:"ABCD"[i],text:raw.slice(m.index+m[0].length,labels[i+1]?.index).trim()
  }));
  return {prompt,options};
}

async function readBiologyOutlineFile(event) {
  const message=byId("biologySaveMessage"), summary=byId("biologyScanSummary"), picker=byId("lessonPicker");
  const input=event.target, file=input.files?.[0];
  scannedBiologyLessons=[];
  selectedBiologyLesson=null;
  byId("lessonExplanations").replaceChildren();
  byId("biologyLessonHint").textContent="Chọn một hoặc nhiều bài.";
  picker.hidden=summary.hidden=true;
  byId("previewBiologyBtn").disabled=byId("saveBiologyBtn").disabled=true;
  if (!file) return;
  if (!/\.(docx|pdf)$/i.test(file.name)) {message.textContent="Chọn .docx hoặc PDF. Tệp .doc cũ cần lưu lại dưới dạng .docx.";return;}
  input.disabled=true;
  message.textContent="Đang quét đề cương…";
  try {
    const result=/\.pdf$/i.test(file.name) ? await parseBiologyPdf(file) : await parseBiologyDocx(file);
    if (!input.isConnected) return;
    scannedBiologyLessons=result;
    const issues=result.skipped || [];
    for(const q of issues){
      let lesson=result.find(l=>l.title===q.lesson);
      if(!lesson){lesson={title:q.lesson,questions:[]};result.push(lesson);}
      const recovered=q.type==="multiple_choice" && (parseBiologyChoice(q.marked,null,true) || recoverOptions(q.raw));
      const opts=[...(q.type==="true_false"?"abcd":"ABCD")].map(key=>({key,text:""}));
      const parts=q.type==="true_false" ? parseBiologyTrueFalse(q.marked.split("\n")) : null;
      Object.assign(q,{prompt:q.raw,options:opts},recovered||parts||{},{correct_answers:[],needsFix:true});
      lesson.questions.push(q);
    }
    if(!result.length) throw new Error("Chưa tìm được câu hỏi. Với PDF ảnh, bật OCR rồi chọn lại tệp. Kiểm tra nhãn Câu 1 và các ý A–D.");
    summary.replaceChildren(element("strong",""));
    if (result.detected) summary.append(element("p","Môn nhận diện: "+result.detected.name+(result.detected.id!==selectedSubject?" · Khác môn bạn đã chọn. Kiểm tra trước khi lưu.":"")));
    if (scanWorker) summary.append(element("p","OCR có thể nhận sai ký tự và bỏ dấu gạch chân. Hãy kiểm tra đáp án."));
    summary.hidden=false;
    picker.replaceChildren(element("legend","Chọn bài để ghép thành quiz"));
    for(const l of result) l.questions.sort((a,b)=>a.sourceOrder-b.sourceOrder);
    result.sort((a,b)=>(a.questions[0]?.sourceOrder??0)-(b.questions[0]?.sourceOrder??0));
    result.forEach((l,i)=>{
      const label=element("label","");
      const tick=document.createElement("input");
      tick.type="checkbox";tick.value=i;tick.checked=result.length===1;
      label.append(tick,element("span",""));
      picker.append(label);
    });
    picker.hidden=false;
    message.textContent="";
    selectBiologyLesson();
  } catch(e) {message.textContent="Không đọc được tệp. "+e.message;}
  finally {
    input.disabled=false;
    if(scanWorker){scanWorker.terminate();scanWorker=null;}
  }
}

function selectBiologyLesson() {
  scanPage=0;
  const lessons=[...byId("lessonPicker").querySelectorAll("input:checked")].map(b=>scannedBiologyLessons[Number(b.value)]);
  const title=lessons.map(l=>l.title).join(", ");
  const all=lessons.flatMap(l=>l.questions);
  for(const q of all) if(q.topic==null)q.topic=q.lesson;
  const field=byId("biologyQuizTitle");
  if(!field.value.trim()||field.value===lastAutoTitle) {
    lastAutoTitle=title?(title+" - "+subjectName()+" "+selectedGrade).slice(0,150):"";
    field.value=lastAutoTitle;
  }
  const fields=byId("lessonExplanations");
  const refresh=()=>{
    const labels=byId("lessonPicker").querySelectorAll("label span");
    let count=0,issues=0,images=0;
    scannedBiologyLessons.forEach((l,i)=>{
      const valid=l.questions.filter(q=>!q.needsFix);
      const mc=valid.filter(q=>q.type==="multiple_choice").length;
      const missing=l.questions.length-valid.length;
      count+=valid.length;
      issues+=missing;
      images+=l.questions.reduce((n,q)=>n+(q.images?.length||0),0);
      labels[i].textContent=l.title+" · "+mc+" trắc nghiệm, "+(valid.length-mc)+" đúng/sai"+(missing?" · "+missing+" cần sửa":"");
    });
    byId("biologyScanSummary").querySelector("strong").textContent=count+" câu hợp lệ · "+issues+" cần sửa · "+images+" ảnh";
    const questions=all.filter(q=>!q.needsFix);
    selectedBiologyLesson=questions.length?{title,questions}:null;
    byId("previewBiologyBtn").disabled=byId("saveBiologyBtn").disabled=!selectedBiologyLesson;
    byId("biologyLessonHint").textContent=all.length?
      questions.length+" câu sẽ được lưu · "+(all.length-questions.length)+" câu cần sửa sẽ bị bỏ qua.":"Chọn một hoặc nhiều bài.";
  };
  refresh();
  const ordered=[...all].sort((a,b)=>Number(!!b.needsFix)-Number(!!a.needsFix));
  const render=()=>{
    fields.replaceChildren();
    if(!all.length)return;
    fields.append(element("strong","Xem và sửa câu hỏi"));
    ordered.slice(scanPage,scanPage+20).forEach(q=>{
      const panel=document.createElement("details");
      const heading=element("summary","");
      const name=()=>heading.textContent=(q.needsFix?"⚠ Cần sửa · ":"")+q.lesson+" · "+q.prompt.slice(0,100);
      name();panel.append(heading);
      panel.ontoggle=()=>{
        if(!panel.open||panel.childElementCount>1)return;
        if(q.raw)panel.append(element("p",q.raw));
        renderQuestionImages(q.images,panel);
        const read=questionEditor(panel,q);
        addLearningFields(panel,q,q.lesson);
        const status=element("p","");
        panel.append(makeButton("Áp dụng câu này",()=>{
          try{
            Object.assign(q,read(),{needsFix:false});
            name();refresh();status.textContent="Đã cập nhật cho lần tạo quiz này.";
          }catch(e){status.textContent=e.message;}
        }),status);
      };
      fields.append(panel);
    });
    pages(fields,scanPage,ordered.length-scanPage,n=>{scanPage=n;render();});
  };
  render();
}
