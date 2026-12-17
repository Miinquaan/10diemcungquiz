"use strict";

let currentFolder = null;
let libraryRequest = 0;

function folderDestination() {
  return {
    owner_id: currentUser.id,
    class_code: selectedGrade,
    subject: selectedSubject,
    folder_id: currentFolder?.id || null
  };
}

async function moveQuiz(quizId, destination) {
  const items = db.from("quiz_folder_items");
  const { folder_id, ...scope } = destination;
  const key = { ...scope, quiz_id: quizId };
  const result = folder_id
    ? await items.upsert({ ...key, folder_id }, { onConflict: "owner_id,class_code,subject,quiz_id" })
    : await items.delete().match(key);
  if (result.error) throw result.error;
}

async function confirmQuizSaved(quizId, message, destination) {
  message.textContent = "Đã lưu quiz.";
  if (destination.folder_id) {
    try {
      await moveQuiz(quizId, destination);
      message.textContent = "Đã lưu quiz vào thư mục.";
    } catch {
      message.textContent = "Đã lưu quiz ở trang môn học. Hãy chọn lại thư mục cho quiz.";
    }
  }
  message.append(" ", makeButton("Mở kho quiz", () => showPage("library")));
}

function toggleFolderForm(open) {
  byId("folderForm").hidden = !open;
  byId("addFolder").setAttribute("aria-expanded", String(open));
  byId("folderForm").reset();
  byId("libraryNote").textContent = "";
  if (open) byId("folderName").focus();
}

byId("addFolder").onclick = () => toggleFolderForm(byId("folderForm").hidden);
byId("cancelFolder").onclick = () => toggleFolderForm(false);
byId("addQuiz").onclick = () => showPage("create");
byId("libraryBack").onclick = () => {
  if (!currentFolder) return showPage("subjects");
  currentFolder = null;
  loadQuizzes();
};

byId("folderForm").onsubmit = async event => {
  event.preventDefault();
  const input = byId("folderName");
  const name = input.value.trim().normalize("NFC");
  const note = byId("libraryNote");
  if (!name) {
    note.textContent = "Hãy nhập tên thư mục.";
    input.focus();
    return;
  }
  const submit = event.target.querySelector('[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  const version = libraryRequest;
  const { error } = await db.from("quiz_folders").insert({
    owner_id: currentUser.id, class_code: selectedGrade, subject: selectedSubject, name
  });
  submit.disabled = false;
  if (version !== libraryRequest) return;
  if (error) {
    note.textContent = error.code === "23505" ? "Tên này đã có trong môn học." : "Chưa tạo được thư mục. Hãy thử lại.";
    return;
  }
  await loadQuizzes();
};

function createFolderButton(folder, count) {
  const button = makeButton("", () => {
    currentFolder = folder;
    loadQuizzes();
  });
  button.className = "folder-tile";
  const icon = element("span", "");
  icon.setAttribute("aria-hidden", "true");
  button.append(icon, element("strong", folder.name), element("small", count + " quiz"));
  return button;
}

function placementPicker(quiz, folders) {
  const label = element("label", "Thư mục cá nhân");
  label.className = "placement-picker";
  const picker = document.createElement("select");
  picker.add(new Option("Trang môn học", ""));
  for (const folder of folders) picker.add(new Option(folder.name, folder.id));
  picker.value = currentFolder?.id || "";
  picker.onchange = async () => {
    const version = libraryRequest;
    const destination = { ...folderDestination(), folder_id: picker.value || null };
    picker.disabled = true;
    try {
      await moveQuiz(quiz.id, destination);
      if (version !== libraryRequest) return;
      await loadQuizzes();
    } catch {
      if (version !== libraryRequest) return;
      picker.value = currentFolder?.id || "";
      picker.disabled = false;
      byId("libraryNote").textContent = "Chưa chuyển được quiz. Hãy thử lại.";
    }
  };
  label.append(picker);
  return label;
}

function createQuizCard(quiz, folders) {
  const card = document.createElement("article");
  card.className = "quiz-card";
  const scope = quiz.visibility === "private" ? "Riêng tư" :
    quiz.share_scope === "shared" ? "Chung khối " + selectedGrade.slice(0, 2) : "Lớp " + selectedGrade;
  const formats = { multiple_choice: "Trắc nghiệm", true_false: "Đúng/Sai", en_vi: "Anh → Việt", vi_en: "Việt → Anh", cloze: "Điền từ" };
  const types = (quiz.question_types || []).map(type => formats[type] || type);
  const minutes = Math.ceil(quiz.question_count * (types.includes("Đúng/Sai") ? 1.5 : 1));
  const info = [scope, quiz.difficulty, types.join(", "), quiz.question_count + " câu", "Khoảng " + minutes + " phút"];
  card.append(element("h3", quiz.title));
  if (quiz.description && quiz.description !== subjectName()) card.append(element("p", quiz.description));
  card.append(element("small", info.filter(Boolean).join(" · ")));
  const actions = element("div", "");
  actions.className = "study-actions";
  actions.append(makeButton("Ôn tập", () => startQuiz(quiz.id)),
    makeButton("Kiểm tra", () => startQuiz(quiz.id, null, true)));
  if (folders.length) actions.append(placementPicker(quiz, folders));
  card.append(actions);
  return card;
}

async function loadQuizzes() {
  const version = ++libraryRequest;
  const area = byId("quizList");
  const folderList = byId("folderList");
  const note = byId("libraryNote");
  area.replaceChildren();
  folderList.replaceChildren();
  toggleFolderForm(false);
  if (!currentUser || !db || !selectedSubject || !selectedGrade) return showPage("home");
  const { owner_id, class_code, subject } = folderDestination();
  const scope = { owner_id, class_code, subject };
  applySubjectDesign(byId("library"), subject);
  byId("libraryBack").textContent = currentFolder ? "← " + subjectName() : "← Đổi môn";
  byId("libraryPath").textContent = "Lớp " + class_code + (currentFolder ? " · " + subjectName() : "");
  byId("libraryHeading").textContent = currentFolder?.name || subjectName();
  byId("addFolder").hidden = Boolean(currentFolder);
  note.textContent = "Đang tải…";
  try {
    const [folders, placements, quizzes] = await Promise.all([
      db.from("quiz_folders").select("id,name").match(scope).order("name"),
      db.from("quiz_folder_items").select("quiz_id,folder_id").match(scope),
      db.from("quizzes")
        .select(studyColumns("id,title,description,question_count,question_types,class_code,share_scope,owner_id,visibility,status", "difficulty"))
        .eq("subject", subject).like("class_code", class_code.slice(0, 2) + "%")
        .order("created_at", { ascending: false })
    ]);
    if (version !== libraryRequest || currentUser?.id !== owner_id) return;
    if (quizzes.error) throw quizzes.error;
    const folderError = folders.error || placements.error;
    const list = folderError ? [] : folders.data;
    if (currentFolder && !list.some(folder => folder.id === currentFolder.id)) {
      if (folderError) throw folderError;
      currentFolder = null;
      return loadQuizzes();
    }
    note.textContent = folderError ? "Chưa tải được thư mục. Đang hiển thị tất cả quiz." : "";
    const visible = quizzes.data.filter(quiz => {
      const sameClass = quiz.class_code === class_code;
      if (quiz.visibility === "private") return sameClass && quiz.owner_id === owner_id && quiz.status === "private";
      return quiz.visibility === "public" && quiz.status === "published" && (sameClass || quiz.share_scope === "shared");
    });
    const locations = new Map((placements.data || []).map(row => [row.quiz_id, row.folder_id]));
    const groups = new Map(list.map(folder => [folder.id, []]));
    const root = [];
    for (const quiz of visible) {
      const group = groups.get(locations.get(quiz.id)) || root;
      group.push(quiz);
    }
    if (!currentFolder) {
      for (const folder of list) folderList.append(createFolderButton(folder, groups.get(folder.id).length));
    }
    const contents = currentFolder ? groups.get(currentFolder.id) : root;
    for (const quiz of contents) area.append(createQuizCard(quiz, list));
  } catch {
    if (version !== libraryRequest) return;
    note.replaceChildren("Chưa tải được kho quiz. ", makeButton("Thử lại", loadQuizzes));
  }
}
