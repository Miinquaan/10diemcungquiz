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

async function moveQuizzes(ids, destination) {
  const items = db.from("quiz_folder_items");
  const { folder_id, ...scope } = destination;
  const result = folder_id
    ? await items.upsert(ids.map(quiz_id => ({ ...destination, quiz_id })),
        { onConflict: "owner_id,class_code,subject,quiz_id" })
    : await items.delete().match(scope).in("quiz_id", ids);
  if (result.error) throw result.error;
}

async function confirmQuizSaved(quizId, message, destination) {
  message.textContent = "Đã lưu quiz.";
  if (destination.folder_id) {
    try {
      await moveQuizzes([quizId], destination);
      message.textContent = "Đã lưu quiz vào thư mục.";
    } catch {
      message.textContent = "Đã lưu quiz ở trang môn học. Hãy chọn lại thư mục cho quiz.";
    }
  }
  message.append(" ", makeButton("Mở kho quiz", () => showPage("library")));
}

function toggleFolderForm(open) {
  if (open) togglePicker(false);
  byId("folderForm").hidden = !open;
  byId("addFolder").setAttribute("aria-expanded", String(open && !currentFolder));
  byId("renameFolder").setAttribute("aria-expanded", String(open && !!currentFolder));
  byId("folderForm").reset();
  byId("folderForm").querySelector('[type="submit"]').textContent = currentFolder ? "Lưu tên" : "Tạo";
  byId("folderName").value = currentFolder?.name || "";
  byId("libraryNote").textContent = "";
  if (open) byId("folderName").select();
}

byId("addFolder").onclick = () => toggleFolderForm(byId("folderForm").hidden);
byId("renameFolder").onclick = byId("addFolder").onclick;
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
  const { owner_id, class_code, subject, folder_id } = folderDestination();
  const scope = { owner_id, class_code, subject };
  const folders = db.from("quiz_folders");
  const { error } = folder_id
    ? await folders.update({ name }).match({ ...scope, id: folder_id }).select("id").single()
    : await folders.insert({ ...scope, name });
  submit.disabled = false;
  if (version !== libraryRequest) return;
  if (error) {
    note.textContent = error.code === "23505" ? "Tên này đã có trong môn học." : "Chưa lưu được tên thư mục. Hãy thử lại.";
    return;
  }
  await loadQuizzes();
};

byId("deleteFolder").onclick = async event => {
  if (!currentFolder || !confirm("Xóa thư mục “" + currentFolder.name +
    "”? Tất cả quiz bên trong sẽ trở về trang môn " + subjectName() + ".")) return;
  const button = event.currentTarget;
  button.disabled = true;
  const version = libraryRequest;
  const { owner_id, class_code, subject, folder_id } = folderDestination();
  // The foreign key removes only the placements. The quizzes stay in the subject.
  const { error } = await db.from("quiz_folders").delete()
    .match({ id: folder_id, owner_id, class_code, subject }).select("id").single();
  button.disabled = false;
  if (version !== libraryRequest) return;
  if (error) {
    byId("libraryNote").textContent = "Chưa xóa được thư mục. Hãy tải lại và thử lại.";
    return;
  }
  currentFolder = null;
  await loadQuizzes();
};

function togglePicker(open) {
  byId("quizPicker").hidden = !open;
  byId("pickQuizzes").setAttribute("aria-expanded", String(open));
  byId("quizPicker").reset();
  byId("pickerOptionsSearch")?.dispatchEvent(new Event("input"));
  byId("selectAllQuizzes").indeterminate = false;
  byId("submitQuizzes").disabled = true;
  byId("submitQuizzes").textContent = "Thêm quiz";
  byId("libraryNote").textContent = "";
}

function setupPicker(folders, groups, root) {
  const options = byId("pickerOptions");
  options.replaceChildren();
  function addChoices(quizzes, source) {
    for (const quiz of quizzes) {
      const label = document.createElement("label");
      label.dataset.search = searchText([quiz.title, quiz.description, source].join(" "));
      const box = document.createElement("input");
      box.type = "checkbox";
      box.name = "quiz";
      box.value = quiz.id;
      const info = element("span", quiz.title);
      info.append(element("small", source + " · " + quiz.question_count + " câu"));
      label.append(box, info);
      options.append(label);
    }
  }
  addChoices(root, "Trang môn học");
  const target = byId("destinationFolder");
  target.replaceChildren(new Option("Chọn thư mục", ""));
  target.disabled = Boolean(currentFolder);
  byId("destinationRow").hidden = Boolean(currentFolder);
  if (currentFolder) {
    for (const folder of folders) {
      if (folder.id !== currentFolder.id) addChoices(groups.get(folder.id), "Chuyển từ " + folder.name);
    }
    byId("pickerHint").textContent = options.childElementCount
      ? "Quiz đang ở thư mục khác sẽ được chuyển vào đây."
      : "Môn này chưa có quiz nào khác để thêm.";
  } else {
    for (const folder of folders) target.add(new Option(folder.name, folder.id));
    byId("pickerHint").textContent = "Chọn các quiz trên trang môn học và thư mục đích.";
  }
  byId("selectAllRow").hidden = !options.childElementCount;
  if (options.childElementCount) {
    setupQuizSearch(options, "Tìm quiz để thêm", matches => {
      let count = 0;
      for (const label of options.children) {
        label.hidden = !matches(label.dataset.search);
        if (!label.hidden) count++;
      }
      byId("selectAllRow").hidden = !count;
      updateSelection();
      return count;
    });
    options.before(byId("selectAllRow"));
  }
  byId("pickQuizzes").hidden = false;
  byId("folderTools").hidden = !currentFolder;
}

byId("pickQuizzes").onclick = () => {
  toggleFolderForm(false);
  togglePicker(byId("quizPicker").hidden);
};
byId("cancelPicker").onclick = () => togglePicker(false);
function updateSelection(event) {
  const all = byId("selectAllQuizzes");
  const choices = byId("pickerOptions").querySelectorAll("label:not([hidden]) input");
  if (event?.target === all) {
    for (const box of choices) box.checked = all.checked;
  }
  const count = byId("pickerOptions").querySelectorAll("input:checked").length;
  const selected = Array.from(choices).filter(box => box.checked).length;
  all.checked = selected > 0 && selected === choices.length;
  all.indeterminate = selected > 0 && selected < choices.length;
  byId("submitQuizzes").disabled = !count || (!currentFolder && !byId("destinationFolder").value);
  byId("submitQuizzes").textContent = count ? "Thêm " + count + " quiz" : "Thêm quiz";
}
byId("quizPicker").onchange = updateSelection;
byId("quizPicker").onsubmit = async event => {
  event.preventDefault();
  const ids = new FormData(event.currentTarget).getAll("quiz");
  const destination = folderDestination();
  if (!currentFolder) destination.folder_id = byId("destinationFolder").value;
  if (!destination.folder_id || !ids.length || byId("submitQuizzes").disabled) return;
  const version = libraryRequest;
  const form = event.currentTarget;
  byId("submitQuizzes").disabled = true;
  form.inert = true;
  try {
    await moveQuizzes(ids, destination);
    if (version !== libraryRequest) return;
    await loadQuizzes();
    if (libraryRequest === version + 1 && !byId("libraryNote").textContent) {
      byId("libraryNote").textContent = "Đã thêm " + ids.length + " quiz vào thư mục.";
    }
  } catch {
    if (version !== libraryRequest) return;
    byId("libraryNote").textContent = "Chưa thêm được quiz. Hãy thử lại.";
    byId("submitQuizzes").disabled = false;
  } finally {
    form.inert = false;
  }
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

function placementPicker(quiz, folders, folderId) {
  const label = element("label", "Thư mục cá nhân");
  label.className = "placement-picker";
  const picker = document.createElement("select");
  picker.add(new Option("Trang môn học", ""));
  for (const folder of folders) picker.add(new Option(folder.name, folder.id));
  picker.value = folderId;
  picker.onchange = async () => {
    const version = libraryRequest;
    const destination = { ...folderDestination(), folder_id: picker.value || null };
    picker.disabled = true;
    try {
      await moveQuizzes([quiz.id], destination);
      if (version !== libraryRequest) return;
      await loadQuizzes();
    } catch {
      if (version !== libraryRequest) return;
      picker.value = folderId;
      picker.disabled = false;
      byId("libraryNote").textContent = "Chưa chuyển được quiz. Hãy thử lại.";
    }
  };
  label.append(picker);
  return label;
}

function createQuizCard(quiz, folders, folder) {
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
  actions.append(testingLibrary
    ? makeButton("Kiểm tra", () => examIntro(quiz.id, quiz.title, null, quiz.question_count))
    : makeButton("Ôn tập", () => startQuiz(quiz.id)));
  if (quiz.visibility === "public" && quiz.status === "published") {
    appendAdminEdit(actions, quiz);
    appendQuizLink(actions, quiz.id, quiz.share_scope);
  }
  if (folders.length) actions.append(placementPicker(quiz, folders, folder?.id || ""));
  card.append(actions);
  return card;
}

async function loadQuizzes() {
  const version = ++libraryRequest;
  const area = byId("quizList");
  const folderList = byId("folderList");
  const note = byId("libraryNote");
  byId("folderListSearch")?.parentElement.remove();
  byId("pickerOptionsSearch")?.parentElement.remove();
  area.replaceChildren();
  folderList.replaceChildren();
  toggleFolderForm(false);
  togglePicker(false);
  byId("folderTools").hidden = true;
  byId("pickQuizzes").hidden = true;
  byId("pickerOptions").replaceChildren();
  if (!currentUser || !db || !selectedSubject || !selectedGrade) return showPage("home");
  const { owner_id, class_code, subject } = folderDestination();
  const scope = { owner_id, class_code, subject };
  applySubjectDesign(byId("library"), subject);
  byId("libraryBack").textContent = currentFolder ? "← " + subjectName() : "← Đổi môn";
  byId("libraryPath").textContent = (testingLibrary ? "Kiểm tra · Lớp " : "Ôn tập · Lớp ") + class_code + (currentFolder ? " · " + subjectName() : "");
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
    if (currentFolder) {
      if (folderError) throw folderError;
      currentFolder = list.find(folder => folder.id === currentFolder.id) || null;
      if (!currentFolder) return loadQuizzes();
      byId("libraryHeading").textContent = currentFolder.name;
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
    if (currentFolder || (list.length && root.length)) setupPicker(list, groups, root);
    const contents = currentFolder ? groups.get(currentFolder.id) : visible;
    const folderById = new Map(list.map(folder => [folder.id, folder]));
    const entries = contents.map(quiz => {
      const folder = folderById.get(locations.get(quiz.id));
      const text = searchText([quiz.title, quiz.description, quiz.difficulty, folder?.name].join(" "));
      return { quiz, folder, text };
    });
    function showMatches(matches, searching) {
      folderList.hidden = searching;
      area.replaceChildren();
      for (const entry of entries) {
        if (!searching && !currentFolder && entry.folder) continue;
        if (!matches(entry.text)) continue;
        area.append(createQuizCard(entry.quiz, list, entry.folder));
      }
      return area.childElementCount;
    }
    if (entries.length) {
      setupQuizSearch(folderList, currentFolder ? "Tìm quiz trong thư mục" : "Tìm quiz trong môn và các thư mục", showMatches);
      byId("folderListSearch").setAttribute("aria-controls", "quizList");
    }
    showMatches(() => true, false);
  } catch {
    if (version !== libraryRequest) return;
    note.replaceChildren("Chưa tải được kho quiz. ", makeButton("Thử lại", loadQuizzes));
  }
}
