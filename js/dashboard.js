let dashboardVersion = 0;
let adminVersion = 0;

function dashboardPage(page) {
  dashboardVersion++;
  adminVersion++;
  if (page !== "quizAdmin") byId("adminList").replaceChildren();
  if (!currentUser) {
    byId("mobileAccount").close();
    byId("mobileAccount").querySelector("div").replaceChildren();
    byId("adminSearch").reset();
    byId("quickMatches").replaceChildren();
    byId("dueSoon").replaceChildren();
    byId("greeting").textContent = "";
  }
  const tabs = byId("mobileTabs");
  tabs.hidden = !currentUser || !selectedGrade || page === "play";
  document.body.classList.toggle("with-tabs", !tabs.hidden);
  const active = page === "subjects" && creatingQuiz ? "create" :
    ["subjects","library"].includes(page) && testingLibrary ? "homework" :
    ["profile","teacher","myQuizzes","quizAdmin","aiAdmin","teacherAdmin"].includes(page) ? "profile" :
    page === "library" ? "subjects" : page;
  for (const button of tabs.children) button.setAttribute("aria-current", button.dataset.to === active ? "page" : "false");
  if (page === "quizAdmin") adminList(0, pendingAdminQuiz);
  pendingAdminQuiz = null;
}

let pendingAdminQuiz = null;
function appendAdminEdit(area, quiz) {
  if (!isQuizAdmin || !currentUser) return;
  area.append(makeButton("Chỉnh sửa quiz", () => {
    if (!isQuizAdmin || !currentUser) return;
    pendingAdminQuiz = quiz.id;
    byId("adminSearch").reset();
    showPage("quizAdmin");
    byId("quizAdmin").scrollIntoView();
  }));
}

function mobileAccount() {
  const dialog = byId("mobileAccount");
  const box = dialog.querySelector("div");
  box.replaceChildren(element("h2", currentProfile?.display_name || "Cá nhân"), element("p", selectedGrade));
  const add = (title, callback) => box.append(makeButton(title, () => { dialog.close(); callback(); }));
  add("Quiz của tôi", () => showPage("myQuizzes"));
  add("Đổi tên hoặc lớp", showProfile);
  if (isTeacher) add("Giáo viên", () => showPage("teacher"));
  if (isQuizAdmin) {
    add("Quản lý quiz", () => showPage("quizAdmin"));
    add("Cấp quyền giáo viên", () => showPage("teacherAdmin"));
    add("Thống kê AI", () => showPage("aiAdmin"));
  }
  add("Đăng xuất", loginGoogle);
  dialog.showModal();
}

async function homePanel() {
  const version = ++dashboardVersion;
  const user = currentUser?.id;
  const grade = selectedGrade;
  const field = byId("homeQuery");
  const results = byId("quickMatches");
  const upcoming = byId("dueSoon");
  byId("homeIntro").hidden = creatingQuiz;
  upcoming.hidden = true;
  field.value = "";
  results.replaceChildren();
  if (!user || creatingQuiz) return;
  byId("greeting").textContent = "Xin chào, " + (currentProfile?.display_name || "bạn") + " · " + grade;
  const valid = () => version === dashboardVersion && user === currentUser?.id && grade === selectedGrade;
  let timer;
  field.oninput = () => {
    clearTimeout(timer);
    const term = field.value.trim();
    const normalized = normalizeHeader(term);
    for (const b of byId("subjectList").children) b.hidden = !normalizeHeader(b.textContent).includes(normalized);
    results.replaceChildren();
    if (!term) return;
    timer = setTimeout(async () => {
      if (!valid()) return;
      const { data, error } = await db.from("quizzes").select("id,title,subject,question_count,share_scope,class_code")
        .eq("visibility","public").eq("status","published").like("class_code",grade.slice(0,2)+"%")
        .or("class_code.eq." + grade + ",share_scope.eq.shared")
        .ilike("title","%" + term + "%").order("created_at",{ascending:false}).limit(12);
      if (!valid() || field.value.trim() !== term) return;
      results.replaceChildren();
      if (error) { results.textContent = "Chưa tải được quiz. Hãy thử lại khi có mạng."; return; }
      for (const q of data) {
        const card = element("article","");
        card.className = "quiz-card";
        card.append(element("h3",q.title),element("p",(SUBJECTS.find(s=>s.id===q.subject)?.name || q.subject) + " · " + q.question_count + " câu"),
          testingLibrary ? makeButton("Kiểm tra",()=>examIntro(q.id,q.title,null,q.question_count)) : makeButton("Ôn tập",()=>startQuiz(q.id)));
        appendAdminEdit(card,q);
        appendQuizLink(card,q.id,q.share_scope);
        results.append(card);
      }
      if (!data.length && !byId("subjectList").querySelector("button:not([hidden])")) results.textContent = "Không tìm thấy quiz hoặc môn phù hợp.";
    }, 280);
  };
  if (testingLibrary || !navigator.onLine) return;
  const {data: tasks} = await db.from("quiz_assignments").select("id,title,quiz_id,due_at,require_student_number")
    .eq("class_code",grade).gt("due_at",new Date().toISOString()).order("due_at").limit(20);
  if (!tasks?.length || !valid()) return;
  const {data: submitted} = await db.from("quiz_attempts").select("assignment_id").eq("user_id",user)
    .in("assignment_id",tasks.map(t=>t.id));
  if (!submitted || !valid()) return;
  const pending = new Set(pendingAttempts().map(r=>r.payload.assignment_id));
  const due = tasks.filter(t => !pending.has(t.id) && !submitted.some(s=>s.assignment_id===t.id)).slice(0,2);
  if (!due.length) return;
  upcoming.hidden = false;
  upcoming.replaceChildren(element("h3","Bài tập sắp đến hạn"));
  for (const task of due) {
    const b = makeButton(task.title,()=>examIntro(task.quiz_id,task.title,task));
    b.append(element("small",new Date(task.due_at).toLocaleString("vi-VN",{dateStyle:"short",timeStyle:"short"})));
    upcoming.append(b);
  }
}

// Shared editor for imports and admin corrections. Keep answer keys attached to the original options.
function editField(parent, label, value, multi=false) {
  const wrapper = element("label",label);
  const input = document.createElement(multi ? "textarea" : "input");
  input.value = value || "";
  wrapper.append(input);
  parent.append(wrapper);
  return input;
}

function questionEditor(parent, q) {
  const prompt = editField(parent,"Câu hỏi",q.prompt,true);
  const tf = (q.type || q.question_type) === "true_false";
  const inputs = q.options.map(option => editField(parent,option.key,option.text,true));
  const answers = (tf ? q.options : [null]).map((o,i)=>{
    const label = element("label",tf ? "Ý " + o.key : "Đáp án đúng");
    const field = document.createElement("select");
    field.add(new Option("Chọn đáp án",""));
    for (const key of tf ? ["true","false"] : q.options.map(x=>x.key))
      field.add(new Option(tf ? (key==="true"?"Đúng":"Sai") : key,key));
    field.value = q.correct_answers?.[i] ?? "";
    label.append(field);
    parent.append(label);
    return field;
  });
  return () => {
    const correct_answers = answers.map(a=>a.value);
    const options = inputs.map((input,i)=>({
      ...q.options[i], text:input.value.trim(),
      correct:tf ? correct_answers[i]==="true" : q.options[i].key===correct_answers[0]
    }));
    if (!prompt.value.trim() || options.length!==4 || options.some(o=>!o.text) || correct_answers.some(a=>!a))
      throw new Error("Điền câu hỏi, bốn lựa chọn và đáp án trước khi lưu.");
    return {prompt:prompt.value.trim(),options,correct_answers};
  };
}

function adminError(error) {
  if (error.code === "PGRST202" || error.code === "42883") return "Chưa cài chức năng quản lý quiz trên Supabase. Cần chạy migration admin_quizzes.";
  return error.message || "Chưa lưu được thay đổi.";
}

function pages(box, offset, count, load) {
  if (offset) box.append(makeButton("← Trang trước",()=>load(offset-20)));
  if (count > 20) box.append(makeButton("Trang sau →",()=>load(offset+20)));
}

function adminSave(box,quiz,row,read,updated) {
  const status = element("p","");
  status.setAttribute("role","status");
  const button = makeButton("Lưu chỉnh sửa",async()=>{
    if (!currentUser || !isQuizAdmin || button.disabled) return;
    button.disabled = true;
    try {
      const change = read();
      status.textContent = "Đang lưu…";
      const {data,error} = await db.rpc("admin_quiz_editor",{
        p_quiz:quiz.id, p_item:row===quiz ? null : String(row.id), p_change:change, p_version:row.version
      });
      if (error) throw error;
      Object.assign(row,change,{version:data.version});
      updated();
      status.textContent = "Đã lưu vào quiz gốc.";
    } catch(e) { status.textContent = adminError(e); }
    finally { button.disabled = false; }
  });
  box.append(button,status);
}

async function adminItems(quiz,area,offset=0) {
  const version = adminVersion;
  area.textContent = "Đang tải…";
  const {data,error} = await db.rpc("admin_quiz_editor",{p_quiz:quiz.id,p_offset:offset});
  if (version!==adminVersion || !isQuizAdmin || !area.isConnected) return;
  area.replaceChildren();
  if (error) { area.textContent=adminError(error); return; }
  data.slice(0,20).forEach((q,i)=>{
    const panel = document.createElement("details");
    const heading = element("summary","");
    const refresh = ()=>heading.textContent = (offset+i+1) + ". " + (q.english || q.prompt);
    refresh();
    panel.append(heading);
    panel.ontoggle = ()=>{
      if (!panel.open || panel.childElementCount>1) return;
      let read;
      if (quiz.subject==="english") {
        const en=editField(panel,"Tiếng Anh",q.english);
        const vi=editField(panel,"Nghĩa tiếng Việt",q.vietnamese);
        const ex=editField(panel,"Ví dụ",q.example,true);
        read=()=>({english:en.value.trim(),vietnamese:vi.value.trim(),example:ex.value.trim()});
      } else {
        renderQuestionImages(q.image_data,panel);
        read=questionEditor(panel,q);
      }
      adminSave(panel,quiz,q,read,refresh);
    };
    area.append(panel);
  });
  pages(area,offset,data.length,n=>adminItems(quiz,area,n));
}

async function adminList(offset=0, quizId=null) {
  const version = ++adminVersion;
  const area=byId("adminList");
  if (!currentUser || !isQuizAdmin) {area.textContent="Chỉ quản trị viên có quyền truy cập.";return;}
  area.textContent="Đang tải…";
  const search=quizId ? "id:"+quizId : byId("adminSearch").querySelector("input").value.trim();
  const {data,error}=await db.rpc("admin_quiz_catalog",{p_search:search,p_offset:offset});
  if (version!==adminVersion || !isQuizAdmin) return;
  area.replaceChildren();
  if (error) {area.textContent=adminError(error);return;}
  if (!data.length) area.textContent="Không tìm thấy quiz đã xuất bản.";
  if (quizId) area.append(makeButton("Xem tất cả quiz",()=>adminList()));
  for(const quiz of data.slice(0,20)){
    const card=element("article","");
    card.className="quiz-card";
    const title=element("h3",quiz.title);
    const identity=element("details","");
    identity.append(element("summary",["Người đăng",quiz.display_name || "Chưa có tên",quiz.class_name].filter(Boolean).join(" · ")),
      element("p","Mã tài khoản " + quiz.owner_id));
    const editor=element("div","");
    editor.hidden=true;
    const open=makeButton("Chỉnh sửa",()=>{
      editor.hidden=!editor.hidden;
      open.textContent=editor.hidden?"Chỉnh sửa":"Thu gọn";
      if (editor.hidden || editor.childElementCount) return;
      const name=editField(editor,"Tên quiz",quiz.title);
      const description=editField(editor,"Mô tả",quiz.description,true);
      adminSave(editor,quiz,quiz,()=>({title:name.value.trim(),description:description.value.trim()}),()=>title.textContent=quiz.title);
      const items=element("div","");
      editor.append(items);
      adminItems(quiz,items);
    });
    card.append(title,identity,element("p",[quiz.class_code,SUBJECTS.find(s=>s.id===quiz.subject)?.name,quiz.question_count+" câu",
      new Date(quiz.created_at).toLocaleDateString("vi-VN")].join(" · ")),open,editor);
    area.append(card);
    if (quiz.id===quizId) open.click();
  }
  pages(area,offset,data.length,adminList);
}
byId("adminSearch").onsubmit=e=>{e.preventDefault(); adminList();};
