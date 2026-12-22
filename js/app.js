"use strict";

const SUPABASE_URL = "https://tdekbojbfnttitllfltl.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_GnRVaCZsV43UDnJHNon9ng_GSvUe6YT";
const WEBSITE_URL = "https://miinquaan.github.io/10diemcungquiz/";
const BIOLOGY_IMAGE_BUCKET = "biology-question-images";

const BLOCKS = ["10", "11", "12"];
const CLASSES_PER_BLOCK = 12;
const SUBJECTS = [
  { id: "english", name: "Tiếng Anh", icon: "Aa", ready: true },
  { id: "biology", name: "Sinh", icon: "🧬", ready: true },
  { id: "informatics", name: "Tin", icon: "⌨", ready: true },
  { id: "history", name: "Sử", icon: "⌛", ready: true },
  { id: "geography", name: "Địa lí", icon: "🌍", ready: true },
  { id: "physics", name: "Lý", icon: "⚛", ready: true },
  { id: "chemistry", name: "Hóa", icon: "⚗", ready: true },
  { id: "economics-law", name: "KT-PL", icon: "⚖", ready: true }
];

const SUBJECT_DESIGN = {
  physics: ["#173B75", "#347FC4", "#EEF4FC", "#F2B544", "◉"],
  chemistry: ["#1769AA", "#36A9C9", "#EDF7FC", "#F2B544", "⬡"],
  biology: ["#287A3D", "#65A84A", "#F0F7EC", "#E6A23C", "✿"],
  informatics: ["#E4AC20", "#305D86", "#FFF8E5", "#207C91", "⌘"],
  geography: ["#087DB5", "#31A3C5", "#EDF8FC", "#5C9C55", "◎"],
  history: ["#AE3038", "#C78746", "#FCF2EB", "#8A623E", "◷"],
  "economics-law": ["#714595", "#9A78B5", "#F5EFFA", "#D5AB46", "⚖"],
  english: ["#254F91", "#5686C1", "#EEF4FC", "#F2B544", "Aa"]
};


function applySubjectDesign(element, id) {
  const colors = SUBJECT_DESIGN[id] || SUBJECT_DESIGN.english;
  ["--subject-main", "--subject-secondary", "--subject-light", "--subject-accent"]
    .forEach((name, index) => element.style.setProperty(name, colors[index]));
  element.classList.toggle("subject-yellow", id === "informatics");
}

let db = null;
let studySchema = true;

// During a staged rollout, older projects still use the original quiz columns.
function studyFields(values) {
  return studySchema ? values : {};
}

function studyColumns(base, extra) {
  return studySchema ? base + "," + extra : base;
}
let currentUser = null;
let currentProfile = null;
let isTeacher = false;
let isQuizAdmin = false;
let activeAssignment = null;
let teacherResults = [];
let creatingQuiz = false;
let selectedBlock = "";
let selectedGrade = "";
let selectedSubject = "";
let catalogClasses = [];
let catalogSubjects = [];
let scannedVocabulary = [];
let scannedDocumentTitle = "";
let scannedBiologyLessons = [];
let selectedBiologyLesson = null;
let activeQuiz = null;
let activeQuestions = [];
let questionResponses = [];
let latestReview = [];
let questionIndex = 0;
let startedAt = 0;
let timerInterval = null;
let previewMode = false;
let metafileRendererPromise = null;

function showPage(pageId) {
  if (pageId === "home" || creatingQuiz) testingLibrary = false;
  if (pageId !== "play") resetExamLayout();
  if (pageId !== "play" && pageId !== "profile" && linkedQuizId()) {
    const url = new URL(location.href);
    url.searchParams.delete("quiz");
    history.replaceState(history.state, "", url);
  }
  if (pageId === "home" && currentUser && selectedGrade) pageId = "subjects";
  if (currentUser && !selectedGrade && !["profile", "home"].includes(pageId)) pageId = "profile";
  const target = document.getElementById(pageId);
  if (!target) return;
  if (pageId !== "play") {
    stopTimer();
    currentDraftKey = "";
  }

  document.querySelectorAll(".page").forEach(page => {
    page.hidden = page.id !== pageId;
  });
  document.querySelectorAll(".admin-nav-item").forEach(button => {
    const active = button.dataset.adminPage === pageId ||
      (button.dataset.adminPage === "teacher" && pageId === "teacherResults");
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.body.classList.remove("admin-menu-open");
  const menuToggle = document.getElementById("adminMenuToggle");
  if (menuToggle) menuToggle.setAttribute("aria-expanded", "false");

  if (pageId === "home") showDrafts("guestDrafts");
  dashboardPage(pageId);
  if (pageId === "profile") return renderProfile();
  if (pageId === "classes") renderClasses();
  if (pageId === "subjects") return renderSubjects();
  if (pageId === "library") loadQuizzes();
  if (pageId === "create") renderCreateForm();
  if (pageId === "myQuizzes") loadMyQuizzes();
  if (pageId === "history") loadHistory();
  if (pageId === "aiAdmin") loadAiAdminStats();
  if (pageId === "teacher") renderTeacher();
  if (pageId === "homework") { showDrafts("examDrafts", true); renderHomework(); }
}

async function loadCatalog() {
  if (!db) return;

  try {
    const [classesResult, subjectsResult] = await Promise.all([
      db.from("classes").select("code,block,name").eq("is_active", true)
        .order("block").order("class_number"),
      db.from("subjects").select("code,name").eq("is_active", true)
        .order("name")
    ]);

    if (classesResult.error) throw classesResult.error;
    if (subjectsResult.error) throw subjectsResult.error;

    catalogClasses = classesResult.data || [];
    catalogSubjects = subjectsResult.data || [];
  } catch (error) {
    console.warn("Không tải được catalog lớp và môn:", error.message);
  }
}

async function renderBlocks() {
  await loadCatalog();
  const area = document.getElementById("blockList");
  area.replaceChildren();

  const blocks = catalogClasses.length
    ? [...new Set(catalogClasses.map(item => String(item.block)))]
    : BLOCKS;

  blocks.forEach(block => {
    const button = makeButton(`Khối ${block}`, () => {
      selectedBlock = block;
      selectedGrade = "";
      selectedSubject = "";
      showPage("classes");
    });
    button.className = "selection-card";
    area.appendChild(button);
  });
}

async function renderClasses() {
  if (!selectedBlock) {
    showPage("home");
    return;
  }

  await loadCatalog();

  document.getElementById("classHeading").textContent =
    `Chọn lớp khối ${selectedBlock}`;

  const area = document.getElementById("classList");
  area.replaceChildren();

  const classes = catalogClasses.length
    ? catalogClasses.filter(item => String(item.block) === selectedBlock)
    : Array.from({ length: CLASSES_PER_BLOCK }, (_value, index) => ({
      code: `${selectedBlock}A${index + 1}`
    }));

  classes.forEach(classItem => {
    const className = classItem.code;
    const button = makeButton(className, () => {
      selectedGrade = className;
      selectedSubject = "";
      showPage("subjects");
    });
    button.className = "selection-card";
    area.appendChild(button);
  });
}

async function renderSubjects() {
  byId("practiceTab").setAttribute("aria-current", testingLibrary ? "false" : "page");
  byId("examTab").setAttribute("aria-current", testingLibrary ? "page" : "false");
  showDrafts("resumeList", testingLibrary);
  if (!selectedGrade) {
    showPage(currentUser ? "profile" : "home");
    return;
  }

  await loadCatalog();

  document.getElementById("subjectHeading").textContent =
    `Lớp ${selectedGrade}: chọn môn học`;
  document.getElementById("subjectIntro").textContent =
    creatingQuiz ? "Chọn môn để tạo quiz." : testingLibrary ? "Chọn môn để tự kiểm tra." : "Chọn môn để ôn tập.";

  const area = document.getElementById("subjectList");
  area.replaceChildren();

  const subjects = catalogSubjects.length
    ? catalogSubjects.map(subject => ({
      id: subject.code,
      name: subject.name,
      icon: SUBJECTS.find(item => item.id === subject.code)?.icon || "•",
      ready: true
    }))
    : SUBJECTS;

  const first = ["english", "biology", "history"];
  const priority = subject => first.includes(subject.id) ? first.indexOf(subject.id) : first.length;
  [...subjects].sort((a, b) => priority(a) - priority(b)).forEach(subject => {
    const button = makeButton("", () => {
      selectedSubject = subject.id;
      currentFolder = null;
      const create = creatingQuiz;
      creatingQuiz = false;
      showPage(create ? "create" : "library");
    });

    button.className = "selection-card subject-card";
    applySubjectDesign(button, subject.id);
    const symbol = document.createElement("span");
    symbol.className = "subject-card-icon";
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = (SUBJECT_DESIGN[subject.id] || SUBJECT_DESIGN.english)[4];
    const name = document.createElement("span");
    name.textContent = subject.name;
    button.append(symbol, name);
    area.appendChild(button);
  });
  homePanel();
}

function openCreate() {
  creatingQuiz = true;
  selectedSubject = "";
  showPage(currentUser ? (selectedGrade ? "subjects" : "profile") : "home");
}

function connectSupabase() {
  if (!window.supabase) return false;

  db = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    }
  );

  return true;
}

async function checkUser() {
  if (!db) return;
  const { data } = await db.auth.getUser();
  currentUser = data?.user || null;
  if (currentUser) {
    const schema = await db.from("quizzes").select("difficulty").limit(0);
    if (schema.error && !["42703", "PGRST204"].includes(schema.error.code)) throw schema.error;
    studySchema = !schema.error;
    byId("createQuizForm").classList.toggle("legacy-schema", !studySchema);
    byId("showRanking").parentElement.hidden = !studySchema;
    await loadUserProfile();
    const [teacher, admin] = await Promise.all([
      db.from("quiz_teachers").select("user_id").eq("user_id", currentUser.id).maybeSingle(),
      db.from("quiz_admins").select("user_id").eq("user_id", currentUser.id).maybeSingle()
    ]);
    isTeacher = Boolean(teacher.data);
    isQuizAdmin = Boolean(admin.data);
    document.getElementById("teacherNav").hidden = !isTeacher || isQuizAdmin;
    document.getElementById("teacherAdminNav").hidden = !isQuizAdmin;
    document.getElementById("aiAdminNav").hidden = !isQuizAdmin;
    document.getElementById("adminSidebar").hidden = !isQuizAdmin;
    document.getElementById("adminMenuToggle").hidden = !isQuizAdmin;
    document.getElementById("adminTeacherGroup").hidden = !isQuizAdmin || !isTeacher;
    document.body.classList.toggle("has-admin-sidebar", isQuizAdmin);
    document.getElementById("homeworkNav").hidden = false;
  }
  updateLoginButton();
}

async function loadUserProfile() {
  await loadCatalog();
  const { data, error } = await db.from("profiles")
    .select("display_name,class_name,setup_complete").eq("id", currentUser.id).maybeSingle();
  if (error) throw error;
  currentProfile = data;
  selectedGrade = data?.setup_complete && data.display_name?.trim() && catalogClasses.some(item => item.code === data?.class_name)
    ? data.class_name : "";
}

function showProfile() { showPage(currentUser ? "profile" : "home"); }

async function renderProfile() {
  await loadCatalog();
  document.getElementById("profileUserId").textContent = currentUser?.id || "";
  const select = document.getElementById("profileClass");
  select.replaceChildren(new Option("Chọn lớp", ""));
  catalogClasses.forEach(item => select.add(new Option(item.name || item.code, item.code)));
  select.value = selectedGrade;
  document.getElementById("displayName").value = currentProfile?.setup_complete
    ? (currentProfile.display_name || "") : "";
}

async function saveProfile(event) {
  event.preventDefault();
  const message = document.getElementById("profileMessage");
  const displayName = document.getElementById("displayName").value.trim();
  const className = document.getElementById("profileClass").value;
  if (!currentUser || !displayName || !catalogClasses.some(item => item.code === className)) {
    message.textContent = "Hãy nhập tên và chọn lớp hợp lệ.";
    return;
  }
  const { error } = await db.from("profiles").upsert({ id: currentUser.id, display_name: displayName, class_name: className, setup_complete: true });
  if (error) { message.textContent = `Không lưu được thông tin: ${error.message}`; return; }
  currentProfile = { display_name: displayName, class_name: className, setup_complete: true };
  selectedGrade = className;
  message.textContent = "";
  if (linkedQuizId()) return openLinkedQuiz();
  showPage("subjects");
}

function updateLoginButton() {
  const button = document.getElementById("loginBtn");
  button.textContent = currentUser ? "Đăng xuất" : "Đăng nhập Google";
  button.title = currentUser?.email || "";
}

async function loginGoogle() {
  if (!db) {
    alert("Không thể kết nối dịch vụ đăng nhập.");
    return;
  }

  if (currentUser) {
    await db.auth.signOut();
    currentUser = null;
    currentProfile = null;
    byId("syncNotice").hidden = true;
    isTeacher = false;
    isQuizAdmin = false;
    ["teacherNav", "teacherAdminNav", "aiAdminNav", "homeworkNav", "adminSidebar", "adminMenuToggle", "adminTeacherGroup"].forEach(id => document.getElementById(id).hidden = true);
    document.body.classList.remove("has-admin-sidebar", "admin-menu-open");
    selectedGrade = "";
    creatingQuiz = false;
    updateLoginButton();
    showPage("home");
    return;
  }

  if (linkedQuizId()) {
    try { sessionStorage.setItem("pendingQuiz", linkedQuizId()); } catch {}
  }
  const { error } = await db.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: WEBSITE_URL }
  });

  if (error) alert(`Không thể đăng nhập: ${error.message}`);
}

function makeButton(text, action) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = text;
  button.addEventListener("click", action);
  return button;
}

function shuffle(items) {
  const result = [...items];

  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }

  return result;
}

function formatDuration(seconds) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = null;
}

function searchText(value) {
  return value.toLocaleLowerCase("vi").normalize("NFD").replace(/\p{M}/gu, "")
    .replace(/đ/g, "d").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function setupQuizSearch(area, placeholder, filter) {
  const id = area.id + "Search";
  byId(id)?.parentElement.remove();
  const bar = element("div", "");
  bar.className = "quiz-search";
  const input = document.createElement("input");
  input.type = "search";
  input.id = id;
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  input.setAttribute("aria-controls", area.id);
  const status = element("small", "");
  status.setAttribute("role", "status");
  input.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) event.preventDefault();
  };
  input.oninput = () => {
    const query = searchText(input.value);
    const terms = query.split(" ");
    const count = filter(text => terms.every(term => text.includes(term)), Boolean(query));
    status.textContent = !query ? "" : count ? count + " kết quả" : "Không tìm thấy kết quả phù hợp.";
  };
  bar.append(input, status);
  area.before(bar);
}

function searchQuizCards(area, placeholder) {
  const rows = Array.from(area.children, card => ({
    card,
    text: searchText(Array.from(card.querySelectorAll("h3, p"), node => node.textContent).join(" "))
  }));
  setupQuizSearch(area, placeholder, matches => {
    let count = 0;
    for (const { card, text } of rows) {
      card.hidden = !matches(text);
      if (!card.hidden) count++;
    }
    return count;
  });
}

function subjectName() {
  return catalogSubjects.find(subject => subject.code === selectedSubject)?.name ||
    SUBJECTS.find(subject => subject.id === selectedSubject)?.name ||
    "Môn học";
}

function renderCreateForm() {
  if (selectedSubject !== "english") {
    renderBiologyCreateForm();
    return;
  }

  const area = document.getElementById("createQuizForm");

  document.getElementById("createContext").textContent =
    `Lớp ${selectedGrade} • ${subjectName()}${currentFolder ? " • " + currentFolder.name : ""} • Tải danh sách từ vựng Word hoặc TXT.`;

  area.innerHTML = `
    <form id="newQuizForm" class="quiz-form">
      <label for="difficulty">Mức độ</label>
      <select id="difficulty"><option>Cơ bản</option><option selected>Tổng hợp</option><option>Vận dụng</option></select>
      <label for="newQuizTitle">Tên quiz</label>
      <input id="newQuizTitle" maxlength="150" required
        placeholder="Ví dụ: Từ vựng Unit 4 - Test 1">

      <label for="outlineFile">Tệp từ vựng (.docx, .txt)</label>
      <input id="outlineFile" type="file"
        accept=".txt,text/plain,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        required>
      <p class="form-help">Với TXT, mỗi dòng ghi: từ tiếng Anh | nghĩa tiếng Việt | câu ví dụ. Với Word, dùng bảng từ vựng hoặc danh sách từng dòng theo mẫu: từ tiếng Anh: /phiên âm/ — nghĩa tiếng Việt. Dạng vận dụng cần câu ví dụ.</p>
      <div id="vocabularyTestChoice" hidden>
        <label for="vocabularyTest">Chọn Test</label>
        <select id="vocabularyTest"></select>
      </div>
      <div id="scanSummary" class="scan-summary" hidden></div>

      <fieldset>
        <legend>Loại quiz</legend>
        <label><input type="checkbox" name="questionType" value="en_vi" checked> Anh - Việt</label>
        <label><input type="checkbox" name="questionType" value="vi_en"> Việt - Anh</label>
        <label><input type="checkbox" name="questionType" value="cloze"> Vận dụng: điền từ vào ví dụ</label>
      </fieldset>

      <label for="rangeStart">Từ vị trí</label>
      <input id="rangeStart" type="number" min="0" value="1" disabled required>
      <label for="rangeEnd">Đến vị trí (bao gồm)</label>
      <input id="rangeEnd" type="number" min="1" disabled required>
      <p id="countHint" class="form-help">Vị trí tính từ 1 theo danh sách từ hợp lệ. Nhập 0 để bắt đầu từ từ đầu tiên.</p>

      <label for="newQuizVisibility">Chia sẻ</label>
      <select id="newQuizVisibility">
        <option value="private">Riêng tư</option>
        <option value="class">Quiz của lớp</option>
        <option value="shared">Quiz chung</option>
      </select>

      <div class="form-actions">
        <button type="button" id="previewQuizBtn" disabled>Làm thử từ tệp</button>
        <button type="submit" id="saveQuizBtn" disabled>Lưu quiz</button>
      </div>
      <p id="quizSaveMessage" aria-live="polite"></p>
    </form>
  `;

  scannedVocabulary = [];
  scannedDocumentTitle = "";

  document.getElementById("outlineFile")
    .addEventListener("change", readOutlineFile);
  document.getElementById("newQuizForm")
    .addEventListener("submit", saveNewQuiz);
  document.getElementById("previewQuizBtn")
    .addEventListener("click", startPreviewQuiz);
}

let generatedTheoryQuestions = [];

function renderTheoryCreateForm() {
  const area = document.getElementById("createQuizForm");
  document.getElementById("createContext").textContent = `Lớp ${selectedGrade} • ${subjectName()}${currentFolder ? " • " + currentFolder.name : ""}`;
  area.innerHTML = `
    <form id="theoryForm" class="quiz-form">
      <label for="difficulty">Mức độ</label>
      <select id="difficulty"><option>Cơ bản</option><option selected>Tổng hợp</option><option>Vận dụng</option></select>
      <label for="theoryTitle">Tên quiz</label><input id="theoryTitle" maxlength="150" required>
      <label for="theoryFile">Đề cương lý thuyết (.docx hoặc PDF có chữ)</label>
      <input id="theoryFile" type="file" accept=".docx,.pdf" required>
      <p class="form-help">Nội dung chữ sẽ được gửi tới Gemini để tạo câu hỏi. Không tải tài liệu chứa thông tin cá nhân; ảnh và PDF scan chưa được đọc.</p>
      <label for="theoryCount">Số câu hỏi</label><input id="theoryCount" type="number" min="1" max="20" value="10" required>
      <label><input id="theoryConsent" type="checkbox" required> Tôi đồng ý gửi nội dung đề cương tới Gemini.</label>
      <button type="button" id="theoryGenerate">Tạo câu hỏi</button>
      <p id="theoryMessage" aria-live="polite"></p>
      <div id="theoryQuestions"></div>
      <label><input type="checkbox" id="reviewAI"> Tôi đã kiểm tra từng câu, đáp án và lời giải trước khi chia sẻ.</label>
      <label for="theoryVisibility">Chia sẻ</label><select id="theoryVisibility"><option value="private">Riêng tư</option><option value="class">Quiz của lớp</option><option value="shared">Quiz chung</option></select>
      <button id="theorySave" type="submit" disabled>Lưu quiz</button>
    </form>`;
  generatedTheoryQuestions = [];
  document.getElementById("theoryGenerate").addEventListener("click", generateTheoryQuiz);
  document.getElementById("theoryForm").addEventListener("submit", saveTheoryQuiz);
  document.getElementById("theoryFile").addEventListener("change", () => {
    generatedTheoryQuestions = [];
    document.getElementById("theoryQuestions").replaceChildren();
    document.getElementById("theorySave").disabled = true;
    document.getElementById("theoryMessage").textContent = "";
  });
}

const THEORY_MIN_CHARS = 100;
const THEORY_MAX_CHARS = 40000;
const THEORY_MAX_BYTES = 10 * 1024 * 1024;

// Đọc văn bản có giữ xuống dòng và trả về cảnh báo chất lượng.
async function readTheoryText(file) {
  if (!file) throw new Error("Hãy chọn tệp đề cương.");
  if (file.size > THEORY_MAX_BYTES) throw new Error("Tệp quá lớn. Hãy chọn tệp không quá 10 MB.");
  let raw = "";
  if (/\.docx$/i.test(file.name)) raw = await readDocxParagraphs(file);
  else if (/\.pdf$/i.test(file.name)) raw = await readPdfLines(file);
  else if (/\.(txt|md)$/i.test(file.name)) raw = await file.text();
  else if (/\.doc$/i.test(file.name)) throw new Error("Tệp .doc cũ chưa được hỗ trợ. Hãy lưu lại thành .docx.");
  else throw new Error("Chỉ nhận .docx, .pdf, .txt hoặc .md.");
  return cleanTheoryText(raw);
}

async function readDocxParagraphs(file) {
  if (!window.JSZip) throw new Error("Không tải được bộ đọc Word. Kiểm tra kết nối mạng rồi tải lại trang.");
  let zip;
  try { zip = await window.JSZip.loadAsync(await file.arrayBuffer()); }
  catch { throw new Error("Tệp Word bị hỏng hoặc không phải .docx hợp lệ."); }
  const source = zip.file("word/document.xml");
  if (!source) throw new Error("Tệp Word không có nội dung.");
  const xml = new DOMParser().parseFromString(await source.async("text"), "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("Không đọc được tệp Word.");
  const ns = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  return Array.from(xml.getElementsByTagNameNS(ns, "p")).map(cellText).filter(Boolean).join("\n");
}

async function readPdfLines(file) {
  if (!window.pdfjsLib) throw new Error("Không tải được bộ đọc PDF. Kiểm tra kết nối mạng rồi tải lại trang.");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  let pdf;
  try { pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; }
  catch { throw new Error("Không mở được PDF. Tệp có thể bị hỏng hoặc có mật khẩu."); }
  const lines = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    // Gom theo dòng (cùng toạ độ y), sắp theo x để giữ thứ tự đọc.
    const rows = new Map();
    content.items.filter(item => item.str && item.str.trim()).forEach(item => {
      const y = Math.round(item.transform[5] / 2) * 2;
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y).push(item);
    });
    [...rows.entries()].sort((a, b) => b[0] - a[0]).forEach(([, items]) => {
      lines.push(items.sort((a, b) => a.transform[4] - b.transform[4]).map(i => i.str).join(" "));
    });
    lines.push("");
  }
  return lines.join("\n");
}

// Chuẩn hoá và kiểm tra chất lượng văn bản trước khi gửi đi.
function cleanTheoryText(raw) {
  const text = raw.normalize("NFC")
    .replace(/\r/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  const letters = (text.match(/\p{L}/gu) || []).length;
  if (text.length < THEORY_MIN_CHARS || letters < THEORY_MIN_CHARS * 0.5) {
    throw new Error("Không đủ chữ để tạo quiz. Nếu là PDF scan hoặc ảnh, hãy dùng bản có chữ (có thể copy được).");
  }
  if (text.length > THEORY_MAX_CHARS) {
    throw new Error(`Đề cương quá dài (${text.length.toLocaleString("vi")} ký tự). Hãy tách thành phần nhỏ hơn, tối đa ${THEORY_MAX_CHARS.toLocaleString("vi")} ký tự.`);
  }
  return text;
}

const THEORY_ERROR_TEXT = {
  unauthorized: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.",
  not_configured: "Dịch vụ AI chưa được cấu hình. Hãy liên hệ quản trị viên.",
  quota_exceeded: "Đã hết lượt tạo quiz hôm nay. Hãy thử lại sau 00:00 UTC.",
  quota_unavailable: "Dịch vụ hạn mức chưa sẵn sàng. Hãy thử lại sau.",
  model_rate_limited: "AI đang bận hoặc đã hết hạn mức. Hãy thử lại sau ít phút.",
  model_error: "AI không xử lý được tài liệu. Hãy thử lại.",
  model_invalid_output: "AI trả kết quả chưa đúng định dạng. Hãy thử lại.",
  no_valid_questions: "Không tạo được câu hỏi hợp lệ từ tài liệu này. Hãy thử tài liệu có nhiều nội dung hơn.",
  bad_input: "Nội dung hoặc số câu không hợp lệ.",
};

async function explainFunctionError(error) {
  // supabase-js không luôn đọc được body khi lỗi HTTP; thử cả hai cách.
  let body = null;
  try { body = await error.context?.json(); } catch { /* không đọc được body */ }
  if (!body && error.context?.text) { try { body = JSON.parse(await error.context.text()); } catch { /* bỏ qua */ } }
  if (body?.error_code && THEORY_ERROR_TEXT[body.error_code]) return THEORY_ERROR_TEXT[body.error_code];
  if (body?.error) return body.error;
  if (!navigator.onLine) return "Mất kết nối mạng. Hãy kiểm tra internet rồi thử lại.";
  return "Không thể kết nối dịch vụ AI. Hãy thử lại sau.";
}

async function generateTheoryQuiz() {
  const message = document.getElementById("theoryMessage");
  const button = document.getElementById("theoryGenerate");
  const save = document.getElementById("theorySave");
  const file = document.getElementById("theoryFile").files?.[0];
  const count = Number(document.getElementById("theoryCount").value);
  if (!currentUser || !db) { message.textContent = "Hãy đăng nhập trước khi tạo câu hỏi."; return; }
  if (!document.getElementById("theoryConsent").checked) { message.textContent = "Hãy xác nhận đồng ý gửi nội dung tới Gemini."; return; }
  if (!Number.isInteger(count) || count < 1 || count > 20) { message.textContent = "Chọn từ 1 đến 20 câu."; return; }
  button.disabled = true; save.disabled = true; generatedTheoryQuestions = [];
  document.getElementById("theoryQuestions").replaceChildren();
  try {
    message.textContent = "Bước 1/2: đang đọc đề cương...";
    const text = await readTheoryText(file);
    message.textContent = "Bước 2/2: đang tạo câu hỏi, có thể mất vài chục giây...";
    const { data, error } = await db.functions.invoke("generate-theory-quiz", {
      body: { text, count, subject: subjectName(), section: subjectName() },
    });
    if (error) throw new Error(await explainFunctionError(error));
    const questions = Array.isArray(data?.questions) ? data.questions : [];
    generatedTheoryQuestions = questions.filter(isUsableTheoryQuestion);
    if (!generatedTheoryQuestions.length) throw new Error("AI chưa tạo được câu hỏi hợp lệ. Hãy thử lại.");
    renderTheoryQuestions();
    save.disabled = false;
    const dropped = questions.length - generatedTheoryQuestions.length;
    message.textContent = `Đã tạo ${generatedTheoryQuestions.length} câu`
      + (dropped > 0 ? ` (bỏ ${dropped} câu lỗi)` : "")
      + ". Hãy kiểm tra và chỉnh sửa trước khi lưu.";
  } catch (error) {
    message.textContent = error.message || "Có lỗi không xác định. Hãy thử lại.";
  } finally { button.disabled = false; }
}

function isUsableTheoryQuestion(q) {
  return q && typeof q.prompt === "string" && q.prompt.trim()
    && Array.isArray(q.options) && q.options.length === 4
    && q.options.every(o => typeof o === "string" && o.trim())
    && new Set(q.options.map(o => o.trim().toLocaleLowerCase("vi"))).size === 4
    && ["A", "B", "C", "D"].includes(q.answer);
}

function renderTheoryQuestions() {
  byId("reviewAI").checked = false;
  const area = document.getElementById("theoryQuestions");
  area.oninput = () => { byId("reviewAI").checked = false; };
  area.replaceChildren();
  generatedTheoryQuestions.forEach((question, index) => {
    const card = document.createElement("fieldset");
    const legend = document.createElement("legend"); legend.textContent = `Câu ${index + 1}`; card.appendChild(legend);
    const prompt = document.createElement("textarea"); prompt.value = question.prompt; prompt.required = true;
    prompt.setAttribute("aria-label", `Nội dung câu ${index + 1}`);
    prompt.addEventListener("input", () => { question.prompt = prompt.value; }); card.appendChild(prompt);
    question.options.forEach((option, i) => {
      const label = document.createElement("label"); label.textContent = `${"ABCD"[i]}. `;
      const input = document.createElement("input"); input.value = option; input.required = true;
      input.addEventListener("input", () => { question.options[i] = input.value; }); label.appendChild(input); card.appendChild(label);
    });
    const label = document.createElement("label"); label.textContent = "Đáp án đúng";
    const select = document.createElement("select");
    ["A", "B", "C", "D"].forEach(value => select.add(new Option(value, value)));
    select.value = question.answer;
    select.addEventListener("change", () => { question.answer = select.value; });
    label.appendChild(select); card.appendChild(label); area.appendChild(card);
    addLearningFields(card, question, subjectName());
  });
}

async function saveTheoryQuiz(event) {
  event.preventDefault();
  const message = document.getElementById("theoryMessage");
  const button = document.getElementById("theorySave");
  if (!currentUser || !generatedTheoryQuestions.length) { message.textContent = "Hãy đăng nhập và tạo câu hỏi trước."; return; }
  const invalid = generatedTheoryQuestions.findIndex(q => !isUsableTheoryQuestion(q));
  if (invalid !== -1) {
    message.textContent = `Câu ${invalid + 1} chưa đủ nội dung, bốn đáp án khác nhau và đáp án đúng.`;
    return;
  }
  const title = document.getElementById("theoryTitle").value.trim();
  if (!title) { message.textContent = "Hãy nhập tên quiz."; return; }
  const scope = document.getElementById("theoryVisibility").value;
  if (scope !== "private" && (!byId("reviewAI").checked ||
      (studySchema && generatedTheoryQuestions.some(q => !q.topic || !q.explanation)))) {
    message.textContent = studySchema ? "Hãy điền đủ chủ đề, lời giải và xác nhận đã kiểm tra trước khi chia sẻ."
      : "Hãy xác nhận đã kiểm tra trước khi chia sẻ.";
    message.scrollIntoView({ block: "center" });
    return;
  }
  const visibility = scope === "private" ? "private" : "public";
  button.disabled = true;
  message.textContent = "Đang lưu quiz...";
  let quizId = null;
  try {
    const destination = folderDestination();
    const { data: quiz, error } = await db.from("quizzes").insert({
      owner_id: currentUser.id, title, description: subjectName(),
      ...studyFields({ difficulty: byId("difficulty").value }),
      subject: selectedSubject, class_code: selectedGrade, section_id: null,
      visibility, share_scope: scope === "shared" ? "shared" : "class",
      status: visibility === "private" ? "private" : "published",
      question_count: generatedTheoryQuestions.length, question_types: ["multiple_choice"],
    }).select("id").single();
    if (error) throw error;
    quizId = quiz.id;
    const rows = generatedTheoryQuestions.map((q, i) => ({
      quiz_id: quizId, question_type: "multiple_choice", prompt: q.prompt.trim(),
      options: q.options.map((o, n) => ({ key: "ABCD"[n], text: o.trim() })),
      correct_answers: [q.answer], sort_order: i + 1,
      ...studyFields({ topic: q.topic, explanation: q.explanation }),
    }));
    const { error: questionError } = await db.from("quiz_questions").insert(rows);
    if (questionError) throw questionError;
    await confirmQuizSaved(quizId, message, destination);
    if (scope !== "private") appendQuizLink(message, quizId, scope);
    generatedTheoryQuestions = [];
  } catch (error) {
    // Không để lại quiz rỗng: nếu câu hỏi lỗi sau khi tạo quiz, xoá quiz vừa tạo.
    if (quizId) {
      await db.from("quizzes").delete().eq("id", quizId);
      message.textContent = `Không lưu được câu hỏi nên đã huỷ quiz: ${error.message || "lỗi không rõ"}. Hãy thử lưu lại.`;
    } else {
      message.textContent = `Không thể lưu quiz: ${error.message || "lỗi không rõ"}. Hãy thử lại.`;
    }
  }
  finally { button.disabled = !generatedTheoryQuestions.length; }
}

function normalizeHeader(value) {
  return value.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function renderBiologyCreateForm() {
  const area = document.getElementById("createQuizForm");
  document.getElementById("createContext").textContent =
    `Lớp ${selectedGrade} • ${subjectName()}${currentFolder ? " • " + currentFolder.name : ""} • Mỗi quiz dùng toàn bộ câu hỏi của một bài.`;

  area.innerHTML = `
    <form id="biologyQuizForm" class="quiz-form">
      <label for="difficulty">Mức độ</label>
      <select id="difficulty"><option>Cơ bản</option><option selected>Tổng hợp</option><option>Vận dụng</option></select>
      <button type="button" id="openTheoryGenerator">Tạo câu hỏi từ lý thuyết bằng AI</button>
      <label for="biologyQuizTitle">Tên quiz</label>
      <input id="biologyQuizTitle" maxlength="150" required
        placeholder="Nhập tên quiz">

      <details><summary>Tùy chọn nhận diện đáp án</summary>
        <label><input id="useStrong" type="checkbox" checked> Nhận diện lựa chọn in đậm, chữ đỏ hoặc chữ khoanh tròn Ⓐ–Ⓓ</label>
        <label><input id="useOCR" type="checkbox"> Đọc trang PDF scan bằng OCR trên thiết bị (tải thêm bộ nhận diện, cần kiểm tra lại)</label>
        <div id="templateChoice"></div>
      </details>
      <label for="biologyOutlineFile">Tệp đề cương trắc nghiệm và đúng/sai</label>
      <input id="biologyOutlineFile" type="file" accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" required>
      <p class="form-help">Trong Word (.docx), có thể tô sáng (Highlight) chữ cái hoặc nội dung đáp án đúng. Chỉ tô một lựa chọn cho câu trắc nghiệm. Với câu đúng/sai, tô các ý đúng. Bảng đáp án, gạch chân và dấu * được ưu tiên hơn màu tô trong cùng câu. Với PDF có chữ, dùng công cụ chú thích gạch chân hoặc dấu *. Với Word, ảnh đi kèm từng câu được giữ lại trong quiz; ảnh EMF/WMF được chuyển sang PNG chỉ để trình duyệt hiển thị, đồng thời vẫn lưu bản gốc. Tệp .doc cũ cần được lưu lại thành .docx trước khi tải.</p>

      <div id="biologyScanSummary" class="scan-summary" hidden></div>
      <fieldset id="lessonPicker" hidden></fieldset>
      <p id="biologyLessonHint" class="form-help">Chọn một hoặc nhiều bài. Chỉ các câu có đủ nội dung và đáp án được đưa vào quiz.</p>
      <div id="lessonExplanations"></div>

      <label for="biologyQuizVisibility">Chia sẻ</label>
      <select id="biologyQuizVisibility">
        <option value="private">Riêng tư</option>
        <option value="class">Quiz của lớp</option>
        <option value="shared">Quiz chung</option>
      </select>

      <div class="form-actions">
        <button type="button" id="previewBiologyBtn" disabled>Làm thử toàn bộ bài</button>
        <button type="submit" id="saveBiologyBtn" disabled>Lưu quiz</button>
      </div>
      <p id="biologySaveMessage" aria-live="polite"></p>
    </form>
  `;

  scannedBiologyLessons = [];
  selectedBiologyLesson = null;
  document.getElementById("biologyOutlineFile")
    .addEventListener("change", readBiologyOutlineFile);
  document.getElementById("openTheoryGenerator").addEventListener("click", renderTheoryCreateForm);
  byId("lessonPicker").onchange = selectBiologyLesson;
  setupOutlinePreferences();
  document.getElementById("biologyQuizForm")
    .addEventListener("submit", saveNewQuiz);
  document.getElementById("previewBiologyBtn")
    .addEventListener("click", startBiologyPreview);
}

function wordUnderline(properties, ns) {
  const line = properties && directChildren(properties, "u")[0];
  if (!line) return undefined;
  return !/^(none|false|0|off)$/i.test(line.getAttributeNS(ns, "val") || "single");
}

function wordHighlight(properties, ns) {
  const mark = properties && directChildren(properties, "highlight")[0];
  if (!mark) return undefined;
  return /^(?:black|blue|cyan|green|magenta|red|yellow|white|dark(?:blue|cyan|green|magenta|red|yellow|gray)|lightGray)$/i.test(mark.getAttributeNS(ns, "val"));
}

function markedParagraph(paragraph, styles = new Map()) {
  const namespace =
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const runs = Array.from(paragraph.getElementsByTagName("*"))
    .filter(n => (n.namespaceURI===namespace && n.localName==="r") || n.localName==="oMath")
    .filter(run => {
      let parent = run.parentNode;
      while (parent && parent !== paragraph) {
        if (["p", "del", "moveFrom"].includes(parent.localName)) return false;
        parent = parent.parentNode;
      }
      return true;
    });
  return runs.map((run, index) => {
    if (run.localName==="oMath") return mathText(run);
    let text = Array.from(run.childNodes).map(node => {
      if (node.localName === "t") return node.textContent;
      return ["tab", "br", "cr"].includes(node.localName) ? " " : "";
    }).join("");
    if (!text) {
      const embeddedEquation = Array.from(run.getElementsByTagName("*"))
        .some(node => node.localName === "OLEObject" && /^Equation\./i.test(node.getAttribute("ProgID") || ""));
      const before = runs[index - 1]?.textContent || "";
      const after = runs[index + 1]?.textContent || "";
      // In the supplied outline Word stores the arrow between 5′ and 3′ as
      // an embedded equation. Preserve its meaning inline, not as a figure.
      if (embeddedEquation && /[35][′’']\s*$/.test(before) && /^\s*[35][′’']/.test(after)) return "→";
      return "";
    }
    const properties = directChildren(run, "rPr")[0];
    const style = properties && directChildren(properties, "rStyle")[0]?.getAttributeNS(namespace, "val");
    const format = styles.get(style);
    const align = directChildren(properties || run,"vertAlign")[0]?.getAttributeNS(namespace,"val");
    if (align === "superscript" || align === "subscript") text = scriptText(text,align === "superscript");
    const underlined = wordUnderline(properties, namespace) ?? format?.underline;
    if (underlined && text.trim()) return "[[U]]" + text + "[[/U]]";
    const highlighted = wordHighlight(properties, namespace) ?? format?.highlight;
    if (highlighted && text.trim()) return "[[H]]" + text + "[[/H]]";
    if (styles.strong && text.trim()) {
      const styleMark = wordEmphasis(properties,namespace);
      const color = styleMark.color ?? format?.color;
      if (color && (/^(?:FF0000|C00000|CC0000|ED1C24)$/i.test(color) || color === styles.extraColor))
        return "[[R]]" + text + "[[/R]]";
      if (styleMark.bold ?? format?.bold) return "[[B]]" + text + "[[/B]]";
    }
    return text;
  }).join("").replace(/\s+/g, " ").trim();
}

function paragraphImageIds(paragraph) {
  const relationshipNamespace =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const drawingNamespace =
    "http://schemas.openxmlformats.org/drawingml/2006/main";
  const vmlNamespace = "urn:schemas-microsoft-com:vml";
  const imageNodes = [
    ...Array.from(paragraph.getElementsByTagNameNS(drawingNamespace, "blip")),
    ...Array.from(paragraph.getElementsByTagNameNS(vmlNamespace, "imagedata")),
    ...Array.from(paragraph.getElementsByTagName("imagedata"))
  ];
  const runs = directChildren(paragraph, "r");
  return imageNodes
    .filter(node => {
      let run = node.parentNode;
      while (run && run.parentNode !== paragraph) run = run.parentNode;
      const index = runs.indexOf(run);
      if (index < 0) return true;
      const equation = Array.from(run.getElementsByTagName("*"))
        .some(child => child.localName === "OLEObject" && /^Equation\./i.test(child.getAttribute("ProgID") || ""));
      const before = runs[index - 1]?.textContent || "";
      const after = runs[index + 1]?.textContent || "";
      return !(equation && /[35][′’']\s*$/.test(before) && /^\s*[35][′’']/.test(after));
    })
    .map(node => node.getAttributeNS(relationshipNamespace, "embed") ||
      node.getAttributeNS(relationshipNamespace, "id") ||
      node.getAttribute("r:embed") || node.getAttribute("r:id"))
    .filter(Boolean);
}

function withoutMarks(text) {
  return text.replace(/\[\[\/?[UHBR]\]\]/g, "").replace(/\s+/g, " ").trim();
}

function lessonTitle(text) {
  const match = withoutMarks(text).match(/^BÀI\s*(\d+)\b/i);
  return match ? `Bài ${match[1]}` : "";
}

function questionTypeFromHeading(text) {
  const clean = normalizeHeader(withoutMarks(text));
  if (!/^(?:phan\b|muc\b|(?:ii?|[12])\s*[.):-]|trac nghiem|cau hoi|dung\s*[/–-]?\s*sai)/.test(clean)) return "";
  if (/dung\s*[/–-]?\s*sai/.test(clean)) return "true_false";
  if (/trac nghiem|nhieu lua chon|4 dap an/.test(clean)) return "multiple_choice";
  return "";
}

function splitInlineQuestions(paragraph) {
  const marked = typeof paragraph === "string" ? paragraph : paragraph.marked;
  const imageIds = typeof paragraph === "string" ? [] : paragraph.imageIds;
  // Word may format "Câu", the number and the period in separate runs.
  const starts = [...marked.matchAll(/\bCâu(?:\s|\[\[\/?[UHBR]\]\])*\d+(?:\s|\[\[\/?[UHBR]\]\])*[.):]/gi)]
    .map(match => match.index).filter(index => withoutMarks(marked.slice(0,index)).length > 0);
  if (!starts.length) return [paragraph];
  const boundaries = [0, ...starts, marked.length];
  return boundaries.slice(0, -1).map((start, index) => ({
    marked: marked.slice(start, boundaries[index + 1]).trim(),
    // A Word paragraph has one drawing anchor; when it contains several
    // questions, that drawing belongs to the first question in the paragraph.
    imageIds: index === 0 ? imageIds : []
  }));
}

function parseBiologyBlocks(paragraphs, strong=true) {
  paragraphs = normalizeOutline(paragraphs,strong);
  const skipped = [];
  let position = 0;
  const plain = paragraph => withoutMarks(typeof paragraph === "string" ? paragraph : paragraph.marked);
  const keyIndex = paragraphs.findIndex(p => /^(?:bang\s+)?dap an(?:\s+(?:va giai thich|tham khao|trac nghiem))?\s*[:.]?$/i.test(normalizeHeader(plain(p))));
  const choices = new Map();
  const assertions = new Map();
  if (keyIndex >= 0) {
    // A new lesson after a key has its own numbering and answer table.
    const nextLesson = paragraphs.findIndex((p,i)=>i>keyIndex && lessonTitle(plain(p)));
    if (nextLesson > 0 && paragraphs.slice(nextLesson).some(p=>/^Câu\s*\d+[.):]\s*.{6,}/i.test(plain(p)))) {
      const first = parseBiologyBlocks(paragraphs.slice(0,nextLesson),strong);
      const rest = parseBiologyBlocks(paragraphs.slice(nextLesson),strong);
      const offset = first.reduce((sum,l)=>sum+l.questions.length,first.skipped.length);
      for (const q of [...rest.skipped,...rest.flatMap(l=>l.questions)]) q.sourceOrder+=offset;
      first.push(...rest);
      first.skipped.push(...rest.skipped);
      return first;
    }
    let secondPart = false;
    let number = "";
    for (const paragraph of paragraphs.slice(keyIndex + 1)) {
      const line = normalizeHeader(plain(paragraph));
      if (/^(?:phan\s+)?(?:ii|2)\b.*(?:dung|sai)|^phan\s+(?:ii|2)\s*[:.]?$/.test(line)) secondPart = true;
      if (secondPart) {
        const question = line.match(/^cau\s*(\d+)\s*[:.]?$/);
        if (question) number = question[1];
        const answer = line.match(/^([a-d])[.)]\s*(dung|sai)\b/);
        if (number && answer) {
          const key = number + answer[1], value = answer[2] === "dung";
          assertions.set(key,assertions.has(key) && assertions.get(key)!==value ? null : value);
        }
      } else if (/^(?:cau\s*)?\d+\s*[.):–-]?\s*[a-d]\b/.test(line)) {
        for (const match of line.matchAll(/(?:cau\s*)?(\d+)\s*[.):–-]?\s*([a-d])\b/g)) {
          const key = match[2].toUpperCase();
          choices.set(match[1], choices.has(match[1]) && choices.get(match[1]) !== key ? null : key);
        }
      }
    }
    paragraphs = paragraphs.slice(0, keyIndex);
  }
  const lessons = new Map();
  let lesson = "Toàn bộ đề cương";
  let type = "multiple_choice";
  let block = null;

  const finish = () => {
    if (!block || !lesson || !type) return;
    const sourceOrder = position++;
    const warn = () => skipped.push({lesson, sourceOrder, raw:withoutMarks(block.marked),
      type:isTF ? "true_false" : "multiple_choice", marked:block.marked, imageIds:block.imageIds});
    const labels = block.lines.slice(1).map(line =>
      withoutMarks(line).match(/^\*?([a-d])[.):]/)?.[1]).filter(Boolean).join("");
    const isTF = labels === "abcd" || type === "true_false";
    if (isTF ? [..."abcd"].some(k=>assertions.get(block.number+k)===null) : choices.get(block.number)===null) return warn();
    const question = isTF ? parseBiologyTrueFalse(block.lines)
      : parseBiologyChoice(block.marked, choices.get(block.number));
    if (!question) return warn();
    if (question) {
      if (question.type === "true_false" && !assertions.size && !question.options.some(o=>o.correct)) return warn();
      if (question.type === "true_false" && assertions.size) {
        if (!question.options.every(option => assertions.has(block.number + option.key))) return warn();
        question.options.forEach(option => { option.correct = assertions.get(block.number + option.key); });
        question.correct_answers = question.options.map(option => String(option.correct));
      }
      question.lesson = lesson;
      question.sourceOrder = sourceOrder;
      question.imageIds = [...new Set(block.imageIds || [])];
      if (!lessons.has(lesson)) lessons.set(lesson, []);
      lessons.get(lesson).push(question);
    }
  };

  const numberedWithPrefix = paragraphs.some(p => /^Câu\s*\d+/i.test(plain(p)));
  paragraphs.flatMap(splitInlineQuestions).forEach(paragraph => {
    const marked = typeof paragraph === "string" ? paragraph : paragraph.marked;
    const imageIds = typeof paragraph === "string" ? [] : paragraph.imageIds;
    const clean = withoutMarks(marked);
    const headingType = questionTypeFromHeading(marked);
    if (headingType) {
      finish();
      block = null;
      type = headingType;
      return;
    }

    const newLesson = lessonTitle(marked);
    if (newLesson) {
      finish();
      block = null;
      lesson = newLesson;
      type = "multiple_choice";
      return;
    }

    if (/^III\s*[.):]?\s*TRẢ LỜI/i.test(clean)) {
      finish();
      block = null;
      type = "";
      return;
    }
    if (/^Câu\s*\d+\b/i.test(clean) || (!numberedWithPrefix && /^\d+\s*[.)]\s+/.test(clean))) {
      finish();
      block = { number: clean.match(/\d+/)[0], marked, lines: [marked], imageIds: [...imageIds] };
      return;
    }

    if (block) {
      block.marked += "\n" + marked;
      block.lines.push(marked);
      block.imageIds.push(...imageIds);
    }
  });

  finish();

  const result = [...lessons.entries()].map(([title, questions]) => ({
    title,
    questions
  })).filter(lessonItem => lessonItem.questions.length);
  result.skipped = skipped;
  return result;
}

function markedTextState(marked) {
  let plain = "";
  const marks = {U:[], H:[], B:[], R:[]};
  let active = "";
  for (const token of marked.split(/(\[\[\/?[UHBR]\]\])/)) {
    if (/^\[\[\/?[UHBR]\]\]$/.test(token)) {
      active = token.startsWith("[[/") ? "" : token[2];
      continue;
    }
    for (let i=0; active && i<token.length; i++) if (/\S/.test(token[i])) marks[active][plain.length+i]=true;
    plain += token;
  }
  return {plain,underlined:marks.U,highlighted:marks.H,bold:marks.B,red:marks.R};
}

// A highlight can also be a study note. Prefer existing marks for the whole question.
function applyWordHighlights(options, highlights) {
  if (options.some(option => option.correct)) return;
  for (const option of options) option.correct = highlights.has(option.key);
}

function parseBiologyChoice(marked, answerKey, repair=false) {
  const state = markedTextState(marked);
  const clean = state.plain.replace(/С(?=\s*[.):])/g, "C");
  const candidates = [...clean.matchAll(/()(\*?)([A-D])[ \t]*[.):]/g)];
  const matches = [];
  const order = candidates.map(m => m[3]).join("") === "ACBD" ? "ACBD" : "ABCD";
  for (const key of order) {
    const previous = matches[matches.length - 1];
    const possible = candidates.filter(match => match[3] === key &&
      (!previous || match.index > previous.index) &&
      !/^\s*(?:[A-D][.):]|$)/.test(clean.slice(match.index + match[0].length)));
    const label = possible.find(match => state.underlined[match.index] ||
      !/[\p{L}\d]/u.test(clean[match.index - 1] || "")) || possible[0];
    if (!label) return null;
    matches.push(label);
  }
  if (matches.map(match => match[3]).join("") !== order) return null;
  const labelOffset = match => match.index + match[1].length;
  const first = labelOffset(matches[0]);
  const prompt = clean.slice(0, first)
    .replace(/^(?:Câu\s*)?\d+\s*[.):]?\s*/i, "").trim();
  const highlights = new Set(), bold = new Set(), red = new Set();
  const options = matches.slice(0, 4).map((match, index) => {
    const start = labelOffset(match);
    const end = index < 3
      ? labelOffset(matches[index + 1])
      : clean.length;
    const key = match[3];
    const text = clean.slice(start, end)
      .replace(/^\*?[A-D]\s*[.):]\s*/i, "").trim();
    if (state.highlighted.slice(start, end).some(Boolean)) highlights.add(key);
    if (state.red.slice(start, end).some(Boolean)) red.add(key);
    if (state.bold.slice(start, end).some(Boolean)) bold.add(key);
    const hasUnderline = state.underlined.slice(start, end).some(Boolean);
    if (answerKey) return { key, text, correct: key === answerKey };
    return { key, text: text.replace(/^\*\s*|\s*\*$/g, ""), correct: hasUnderline || Boolean(match[2]) || /^\*|\*$/.test(text) };
  });
  applyWordHighlights(options, highlights);
  if (!highlights.size) applyWordHighlights(options, red.size ? red : bold);
  options.sort((a, b) => a.key.localeCompare(b.key));
  const correct = options.filter(option => option.correct).map(option => option.key);
  if (repair && correct.length !== 1) return {type:"multiple_choice",prompt,options,correct_answers:[]};
  return prompt && options.every(option => option.text) && correct.length === 1
    ? { type: "multiple_choice", prompt, options, correct_answers: correct }
    : null;
}

function parseBiologyTrueFalse(lines) {
  const first = withoutMarks(lines[0] || "")
    .replace(/^(?:Câu\s*)?\d+\s*[.):]?\s*/i, "").trim();
  const context = [first];
  const highlights = new Set();
  const assertions = [];

  lines.slice(1).forEach(line => {
    const clean = withoutMarks(line);
    const match = clean.match(/^(\*?)([a-d])\s*[.):]\s*(.+)/i);
    if (!match) {
      if (!assertions.length && clean) context.push(clean);
      return;
    }
    if (line.includes("[[H]]")) highlights.add(match[2].toLowerCase());
    assertions.push({
      key: match[2].toLowerCase(),
      text: match[3].replace(/^\*\s*|\s*\*$/g, "").trim(),
      correct: Boolean(match[1]) || match[3].startsWith("*") || line.includes("[[U]]") || /\*\s*$/.test(clean)
    });
  });

  applyWordHighlights(assertions, highlights);
  if (!highlights.size) {
    const red = new Set(), bold = new Set();
    for (const line of lines.slice(1)) {
      const key = withoutMarks(line).match(/^([a-d])[.):]/i)?.[1]?.toLowerCase();
      if (key && line.includes("[[R]]")) red.add(key);
      if (key && line.includes("[[B]]")) bold.add(key);
    }
    const choices = red.size ? red : bold;
    if (choices.size < 4) applyWordHighlights(assertions, choices);
  }
  return first && assertions.map(item => item.key).join("") === "abcd"
    ? {
      type: "true_false",
      prompt: context.join("\n"),
      options: assertions,
      correct_answers: assertions.map(item => item.correct ? "true" : "false")
    }
    : null;
}

async function parseBiologyDocx(file) {
  if (!window.JSZip) throw new Error("Không tải được bộ đọc Word.");
  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const documentFile = zip.file("word/document.xml");
  if (!documentFile) throw new Error("Tệp Word không hợp lệ.");
  const xml = new DOMParser().parseFromString(
    await documentFile.async("text"), "application/xml"
  );
  const namespace =
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  const styles = new Map();
  styles.strong = byId("useStrong")?.checked ?? true;
  styles.extraColor = byId("templateColor")?.value;
  const styleFile = zip.file("word/styles.xml");
  if (styleFile) {
    const doc = new DOMParser().parseFromString(await styleFile.async("text"), "application/xml");
    for (const style of doc.getElementsByTagNameNS(namespace, "style")) {
      const properties = directChildren(style, "rPr")[0];
      styles.set(style.getAttributeNS(namespace, "styleId"), {
        underline: wordUnderline(properties, namespace),
        highlight: wordHighlight(properties, namespace), ...wordEmphasis(properties,namespace)
      });
    }
  }
  // Resolve Word list labels without numbering unrelated lists or blank section breaks.
  const lists = new Map();
  const numbering = zip.file("word/numbering.xml");
  const attr = (node, key = "val") => node?.getAttributeNS(namespace, key);
  const child = (node, key) => node && directChildren(node, key)[0];
  if (numbering) {
    const doc = new DOMParser().parseFromString(await numbering.async("text"), "application/xml");
    const definitions = new Map(Array.from(doc.getElementsByTagNameNS(namespace, "abstractNum"),
      node => [attr(node, "abstractNumId"), node]));
    for (const num of doc.getElementsByTagNameNS(namespace, "num")) {
      const definition = definitions.get(attr(child(num, "abstractNumId")));
      if (!definition) continue;
      for (const level of directChildren(definition, "lvl")) {
        const label = attr(child(level, "lvlText")) || "";
        if (!/^Câu\s*%\d/i.test(label)) continue;
        const depth = attr(level, "ilvl");
        const override = directChildren(num, "lvlOverride").find(n => attr(n, "ilvl") === depth);
        const start = attr(child(override, "startOverride")) ?? attr(child(level, "start"));
        lists.set(attr(num, "numId") + ":" + depth, Number(start ?? 1));
      }
    }
  }
  const tableKeys = wordAnswerTables(xml,namespace);
  const paragraphs = Array.from(xml.getElementsByTagNameNS(namespace, "p"))
    .map(paragraph => {
      if (tableKeys.has(paragraph)) return {marked:tableKeys.get(paragraph),imageIds:[]};
      let marked = markedParagraph(paragraph, styles);
      const list = child(child(paragraph, "pPr"), "numPr");
      const key = attr(child(list, "numId")) + ":" + (attr(child(list, "ilvl")) || "0");
      if (marked && lists.has(key)) {
        const number = lists.get(key);
        lists.set(key, number + 1);
        if (!/^Câu\s*\d+/i.test(withoutMarks(marked))) marked = "Câu " + number + ". " + marked;
      }
      return { marked, imageIds: paragraphImageIds(paragraph) };
    })
    .filter(paragraph => paragraph.marked || paragraph.imageIds.length);
  const lessons = parseBiologyBlocks(paragraphs, styles.strong);
  lessons.detected = detectOutline(file.name,paragraphs);
  await attachDocxImages(zip, lessons);
  return lessons;
}

function imageMimeType(filename) {
  const ext = filename.split(".").pop().toLowerCase();
  return {
    png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif",
    webp: "image/webp", emf: "image/x-emf", wmf: "image/x-wmf",
    bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff"
  }[ext] || "application/octet-stream";
}

function sanitizeStorageName(name) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_");
}

async function loadMetafileRenderer() {
  if (!metafileRendererPromise) {
    metafileRendererPromise = import(
      "https://cdn.jsdelivr.net/npm/emf-renderer@0.1.0/+esm"
    );
  }
  return metafileRendererPromise;
}

async function makeBiologyImage(sourceBlob, name) {
  const extension = name.split(".").pop().toLowerCase();
  const isMetafile = extension === "emf" || extension === "wmf";
  let displayBlob = sourceBlob;
  if (isMetafile) {
    const renderer = await loadMetafileRenderer();
    const binary = await sourceBlob.arrayBuffer();
    displayBlob = extension === "emf"
      ? await renderer.renderEmfToBlob(binary, { trimTransparentBounds: true })
      : await renderer.renderWmfToBlob(binary, { trimTransparentBounds: true });
    if (!displayBlob) throw new Error(`Không thể chuyển ảnh ${name} để hiển thị.`);
  }
  return {
    name,
    originalBlob: sourceBlob,
    displayBlob,
    converted: isMetafile,
    previewUrl: URL.createObjectURL(displayBlob)
  };
}

async function attachDocxImages(zip, lessons) {
  const relsFile = zip.file("word/_rels/document.xml.rels");
  if (!relsFile) return;
  const rels = new DOMParser().parseFromString(
    await relsFile.async("text"), "application/xml"
  );
  const targets = new Map(Array.from(rels.getElementsByTagName("Relationship"))
    .filter(item => /\/image$/.test(item.getAttribute("Type") || ""))
    .map(item => [item.getAttribute("Id"), item.getAttribute("Target")]));
  const all = lessons.flatMap(item => item.questions).concat(lessons.skipped || []);
  const ids = [...new Set(all.flatMap(question => question.imageIds || []))];
  const imagesById = new Map();
  await Promise.all(ids.map(async id => {
    const target = targets.get(id);
    if (!target) return;
    const path = target.startsWith("/")
      ? target.slice(1) : `word/${target.replace(/^\.\//, "")}`;
    const source = zip.file(path);
    if (!source) return;
    const name = path.split("/").pop();
    const blob = await source.async("blob");
    const typedBlob = new Blob([blob], { type: imageMimeType(name) });
    imagesById.set(id, await makeBiologyImage(typedBlob, name));
  }));
  all.forEach(question => {
    question.images = (question.imageIds || [])
      .map(id => imagesById.get(id)).filter(Boolean);
    delete question.imageIds;
  });
}

async function parseBiologyPdf(file) {
  if (!window.pdfjsLib) throw new Error("Không tải được bộ đọc PDF.");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const paragraphs = [];
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number);
    const content = await page.getTextContent();
    if (!content.items.some(item=>item.str?.trim()) && byId("useOCR")?.checked) {
      byId("biologySaveMessage").textContent = "Đang nhận diện trang " + number + "/" + pdf.numPages;
      paragraphs.push(...await recognizeScan(page));
      continue;
    }
    const regions = [];
    for (const annotation of await page.getAnnotations()) {
      if (!["Underline","Highlight"].includes(annotation.subtype)) continue;
      const kind = annotation.subtype === "Highlight" ? "H" : "U";
      const points = annotation.quadPoints;
      if (!points?.length) {
        if (annotation.rect) regions.push([...annotation.rect,kind]);
        continue;
      }
      const coords = typeof points[0] === "number" ? Array.from(points)
        : points.flat().flatMap(point => [point.x, point.y]);
      for (let i = 0; i + 7 < coords.length; i += 8) {
        const [a,b,c,d,e,f,g,h] = coords.slice(i, i + 8);
        regions.push([Math.min(a,c,e,g), Math.min(b,d,f,h), Math.max(a,c,e,g), Math.max(b,d,f,h),kind]);
      }
    }
    regions.sort((a,b)=>b[4].localeCompare(a[4]));
    const lines = new Map();
    content.items.filter(item => item.str).forEach(item => {
      const y = Math.round(item.transform[5]);
      if (!lines.has(y)) lines.set(y, []);
      lines.get(y).push(item);
    });
    [...lines.entries()]
      .sort((first, second) => second[0] - first[0])
      .forEach(([, items]) => {
        paragraphs.push(items
          .sort((first, second) => first.transform[4] - second.transform[4])
          .map(item => {
            const y = item.transform[5] + item.height * 0.35;
            return item.str.split("").map((char, i) => {
              const x = item.transform[4] + item.width * (i + 0.5) / item.str.length;
              const mark = regions.find(([left, bottom, right, top]) =>
                x >= left && x <= right && y >= bottom && y <= top)?.[4];
              return mark && char.trim() ? `[[${mark}]]${char}[[/${mark}]]` : char;
            }).join("").replaceAll("[[/U]][[U]]", "").replaceAll("[[/H]][[H]]", "");
          }).join(" ").replace(/\s+/g, " ").trim());
      });
  }
  const lessons = parseBiologyBlocks(paragraphs,byId("useStrong")?.checked ?? true);
  lessons.detected = detectOutline(file.name,paragraphs);
  return lessons;
}

// File scanning and lesson selection live in outline.js.

async function uploadBiologyQuestionImages(quizId, question, questionIndex) {
  const images = question.images || [];
  return Promise.all(images.map(async (image, imageIndex) => {
    const prefix = `${currentUser.id}/${quizId}/${questionIndex + 1}-${imageIndex + 1}`;
    const originalPath = `${prefix}-${sanitizeStorageName(image.name)}`;
    const { error: originalError } = await db.storage
      .from(BIOLOGY_IMAGE_BUCKET)
      .upload(originalPath, image.originalBlob, {
        contentType: image.originalBlob.type,
        upsert: false
      });
    if (originalError) throw originalError;
    const originalUrl = db.storage.from(BIOLOGY_IMAGE_BUCKET)
      .getPublicUrl(originalPath).data.publicUrl;
    let url = originalUrl;
    if (image.converted) {
      const displayPath = `${prefix}-${sanitizeStorageName(image.name.replace(/\.(emf|wmf)$/i, ".png"))}`;
      const { error: displayError } = await db.storage
        .from(BIOLOGY_IMAGE_BUCKET)
        .upload(displayPath, image.displayBlob, { contentType: "image/png", upsert: false });
      if (displayError) throw displayError;
      url = db.storage.from(BIOLOGY_IMAGE_BUCKET).getPublicUrl(displayPath).data.publicUrl;
    }
    return { name: image.name, url, original_url: originalUrl, converted: image.converted };
  }));
}

async function biologyQuestionRows(quizId) {
  return Promise.all(selectedBiologyLesson.questions.map(async (question, index) => ({
    quiz_id: quizId,
    question_type: question.type,
    prompt: question.prompt,
    ...studyFields({ topic: question.topic, explanation: question.explanation }),
    options: question.options,
    correct_answers: question.correct_answers,
    image_data: await uploadBiologyQuestionImages(quizId, question, index),
    sort_order: index + 1
  })));
}

function startBiologyPreview() {
  const title = document.getElementById("biologyQuizTitle").value.trim();
  if (!title || !selectedBiologyLesson) {
    document.getElementById("biologySaveMessage").textContent = "Hãy nhập tên quiz và chọn bài.";
    return;
  }
  previewMode = true;
  activeQuiz = { id: null, title: `${title} (bản thử)` };
  activeQuestions = selectedBiologyLesson.questions.map(question => ({
    ...question,
    answer: question.correct_answers
  }));
  beginQuiz();
}

async function saveBiologyQuiz(event) {
  event.preventDefault();
  const message = document.getElementById("biologySaveMessage");
  const button = document.getElementById("saveBiologyBtn");
  const title = document.getElementById("biologyQuizTitle").value.trim();
  if (!title || !selectedBiologyLesson) {
    message.textContent = "Hãy nhập tên quiz và chọn bài.";
    return;
  }
  if (!db || !currentUser) {
    message.textContent = "Hãy đăng nhập Google trước khi lưu quiz.";
    return;
  }
  try {
    button.disabled = true;
    message.textContent = "Đang lưu quiz...";
    const scope = document.getElementById("biologyQuizVisibility").value;
    const visibility = scope === "private" ? "private" : "public";
    const destination = folderDestination();
    const { data: quiz, error } = await db.from("quizzes").insert({
      owner_id: currentUser.id,
      title,
      description: selectedBiologyLesson.title,
      ...studyFields({ difficulty: byId("difficulty").value }),
      subject: selectedSubject,
      class_code: selectedGrade,
      section_id: null,
      visibility,
      share_scope: scope === "shared" ? "shared" : "class",
      status: visibility === "private" ? "private" : "published",
      question_count: selectedBiologyLesson.questions.length,
      question_types: [...new Set(selectedBiologyLesson.questions.map(q => q.type))]
    }).select("id").single();
    if (error) throw error;
    message.textContent = "Đang lưu câu hỏi và hình ảnh...";
    const { error: questionsError } = await db.from("quiz_questions")
      .insert(await biologyQuestionRows(quiz.id));
    if (questionsError) throw questionsError;
    await confirmQuizSaved(quiz.id, message, destination);
    if (scope !== "private") appendQuizLink(message, quiz.id, scope);
  } catch (error) {
    message.textContent = `Không thể lưu quiz: ${error.message}`;
  } finally {
    button.disabled = !selectedBiologyLesson;
  }
}

function cellText(cell) {
  return Array.from(
    cell.getElementsByTagNameNS(
      "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
      "t"
    )
  ).map(node => node.textContent)
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

function directChildren(element, name) {
  return Array.from(element.childNodes).filter(node =>
    node.nodeType === 1 && node.localName === name
  );
}

async function parseVocabularyDocx(file) {
  if (!window.JSZip) {
    throw new Error(
      "Không tải được bộ đọc tệp Word. Hãy kiểm tra kết nối mạng rồi thử lại."
    );
  }

  const zip = await window.JSZip.loadAsync(await file.arrayBuffer());
  const documentFile = zip.file("word/document.xml");

  if (!documentFile) {
    throw new Error("Tệp Word không có nội dung hợp lệ.");
  }

  const xml = new DOMParser().parseFromString(
    await documentFile.async("text"),
    "application/xml"
  );

  if (xml.querySelector("parsererror")) {
    throw new Error("Không thể đọc nội dung tệp Word.");
  }

  const namespace =
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main";

  const title = Array.from(xml.getElementsByTagNameNS(namespace, "p"))
    .map(paragraph => cellText(paragraph))
    .find(text => text) || file.name.replace(/\.docx$/i, "");

  const body = xml.getElementsByTagNameNS(namespace, "body")[0];
  const groups = [];
  let currentTest = "";
  let currentUnit = "";
  let columns = null;
  let tableNumber = 0;
  let recognized = false;

  function heading(text) {
    if (text.length > 150) return false;
    const test = text.match(/\btest\s*[:.\-]?\s*(\d+)\b/i);
    const unit = text.match(/\bunit\s*(\d+)\b/i);
    if (unit) currentUnit = `Unit ${unit[1]}`;
    if (test) {
      currentTest = `Test ${test[1]}`;
      columns = null;
    } else if (unit) {
      currentTest = "";
      columns = null;
    }
    return Boolean(test || unit);
  }

  function group() {
    const label = [currentUnit, currentTest].filter(Boolean).join(" — ") || "Tất cả từ vựng";
    let result = groups.find(item => item.label === label);
    if (!result) {
      result = { label, words: [], errors: [], missingExamples: 0 };
      groups.push(result);
    }
    return result;
  }

  let paragraphNumber = 0;
  for (const element of Array.from(body?.childNodes || [])) {
    if (element.nodeType !== 1) continue;
    if (element.localName === "p") {
      paragraphNumber++;
      let text = cellText(element).trim();
      if (!text) continue;
      // Some Word files join the next test heading to the preceding entry.
      const trailingHeading = text.includes(":") && text.match(/\s*(?:K\s*12\s*)?(unit\s*\d+\s*test\s*\d+)\s*$/i);
      if (trailingHeading) text = text.slice(0, trailingHeading.index).trim();
      if (!text.replace(/:$/, "").includes(":") && heading(text)) continue;
      const entryText = text.replace(/^\s*\d+\s*[.)]\s*/, "");
      const entry = entryText.match(/^(.+?)\s*:\s*(.*)$/) ||
        entryText.match(/^(.+?)\s+(\/[^/]+\/\s*[—–-].*)$/) ||
        entryText.match(/^(.+?)\s+([—–-]\s+.+)$/);
      if (entry) {
        recognized = true;
        const target = group();
        const meaning = entry[2].match(/^\s*(?:\/([^/]+)\/\s*)?[—–-]\s*(.+)$/);
        if (!entry[1].trim() || !meaning || !meaning[2].trim()) {
          target.errors.push(`Đoạn ${paragraphNumber} («${text}»): chưa nhận được từ và nghĩa theo mẫu từ: /phiên âm/ — nghĩa.`);
        } else {
          target.words.push({ english: entry[1].trim(), vietnamese: meaning[2].trim(), ipa: (meaning[1] || "").trim(), example: "" });
          target.missingExamples++;
        }
      }
      if (!entry && (/^\d+[.)]\s*/.test(text) || element.getElementsByTagNameNS(namespace, "numPr").length)) {
        group().errors.push(`Đoạn ${paragraphNumber}: «${text}» sai mẫu, đã bỏ qua.`);
      }
      if (trailingHeading) heading(trailingHeading[1]);
      continue;
    }
    if (element.localName !== "tbl") continue;
    tableNumber++;
    const rows = directChildren(element, "tr");
    rows.forEach((row, index) => {
      const cells = directChildren(row, "tc").map(cellText);
      const nonempty = cells.filter(cell => cell.trim());
      if (!nonempty.length) return;
      if (nonempty.length === 1 && heading(nonempty[0])) return;
      const headers = cells.map(normalizeHeader);
      const keyword = headers.findIndex(value =>
        value.includes("keyword") || value.includes("collocation") ||
        value === "tu vung" || value.startsWith("tu vung ") ||
        value.includes("tu tieng anh") || ["word", "vocabulary", "english", "tieng anh"].includes(value)
      );
      const definition = headers.findIndex(value =>
        value.includes("dinh nghia") || value.includes("nghia tieng viet") || ["nghia", "tieng viet", "meaning", "vietnamese"].includes(value)
      );
      if (keyword >= 0 && definition >= 0) {
        columns = {
          keyword, definition,
          ipa: headers.findIndex(value => value === "ipa" || value.includes("phien am") || value.includes("phat am") || /\bipa\b/.test(value)),
          example: headers.findIndex(value => value.includes("vi du"))
        };
        recognized = true;
        return;
      }
      // A continuation table can start directly with word / IPA / meaning.
      if (!columns && cells.length === 3 && /^\s*\/[^/]+\/\s*$/.test(cells[1]) && cells[0].trim() && cells[2].trim()) {
        columns = { keyword: 0, ipa: 1, definition: 2, example: -1 };
        recognized = true;
      }
      if (!columns) return;
      const word = {
        english: (cells[columns.keyword] || "").trim(),
        vietnamese: (cells[columns.definition] || "").trim(),
        ipa: columns.ipa >= 0 ? (cells[columns.ipa] || "").trim() : "",
        example: columns.example >= 0 ? (cells[columns.example] || "").trim() : ""
      };
      const target = group();
      if (!word.english || !word.vietnamese) {
        target.errors.push(`Bảng ${tableNumber}, dòng ${index + 1}: «${word.english || word.vietnamese || cells.join(" ")}» thiếu từ tiếng Anh hoặc nghĩa tiếng Việt.`);
      } else {
        target.words.push(word);
        if (!word.example) target.missingExamples++;
      }
    });
  }

  if (!recognized || !groups.length) {
    throw new Error("Không tìm thấy từ vựng đúng mẫu. Hãy dùng bảng từ vựng hoặc mỗi dòng theo mẫu: từ tiếng Anh: /phiên âm/ — nghĩa tiếng Việt.");
  }
  return { title, groups };
}

function parseVocabularyTxt(text, filename) {
  const title = filename.replace(/\.txt$/i, "");
  const group = { label: title, words: [], errors: [], missingExamples: 0 };
  text.split(/\r\n?|\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const [english, vietnamese, example = "", ...extra] = line.split("|").map(cell => cell.trim());
    if (!english || !vietnamese || extra.length) {
      group.errors.push(`Dòng ${index + 1}: «${line.trim()}» sai mẫu, đã bỏ qua.`);
      return;
    }
    group.words.push({ english, vietnamese, example, ipa: "" });
    if (!example) group.missingExamples++;
  });
  return { title, groups: [group] };
}

async function readOutlineFile(event) {
  const message = document.getElementById("quizSaveMessage");
  const summary = document.getElementById("scanSummary");
  const start = document.getElementById("rangeStart");
  const end = document.getElementById("rangeEnd");
  const preview = document.getElementById("previewQuizBtn");
  const save = document.getElementById("saveQuizBtn");
  const choice = document.getElementById("vocabularyTestChoice");
  const select = document.getElementById("vocabularyTest");
  const file = event.target.files?.[0];
  scannedVocabulary = [];
  preview.disabled = save.disabled = start.disabled = end.disabled = true;
  summary.hidden = choice.hidden = true;
  select.replaceChildren();
  message.textContent = "";
  if (!file) return;
  if (!/\.(docx|txt)$/i.test(file.name)) {
    message.textContent = "Hãy chọn tệp .docx hoặc .txt.";
    return;
  }
  message.textContent = "Đang quét đề cương...";
  try {
    const parsed = /\.txt$/i.test(file.name)
      ? parseVocabularyTxt(await file.text(), file.name)
      : await parseVocabularyDocx(file);
    // Ignore the result if the user selected another file while parsing.
    if (event.target.files?.[0] !== file) return;
    scannedDocumentTitle = parsed.title;
    const titleInput = document.getElementById("newQuizTitle");
    if (!titleInput.value.trim()) titleInput.value = parsed.title;

    function showGroup(index) {
      scannedVocabulary = [];
      preview.disabled = save.disabled = start.disabled = end.disabled = true;
      summary.hidden = true;
      message.textContent = "";
      const selected = parsed.groups[index];
      if (!selected) return;
      summary.replaceChildren();
      const scanCount = document.createElement("strong");
      scanCount.textContent = `${selected.label}: đã đọc ${selected.words.length} từ vựng.`;
      summary.appendChild(scanCount);
      if (selected.words.length) {
        const sample = document.createElement("p");
        sample.textContent = `Ví dụ: ${selected.words[0].english} — ${selected.words[0].vietnamese}`;
        summary.appendChild(sample);
      }
      if (selected.missingExamples) {
        const note = document.createElement("p");
        note.textContent = `${selected.missingExamples} từ chưa có ví dụ; không dùng được dạng vận dụng.`;
        summary.appendChild(note);
      }
      if (selected.errors.length) {
        const details = document.createElement("details");
        details.open = true;
        const heading = document.createElement("summary");
        heading.textContent = `${selected.errors.length} dòng sai mẫu được bỏ qua`;
        const list = document.createElement("ul");
        selected.errors.forEach(issue => {
          const item = document.createElement("li");
          item.textContent = issue;
          list.appendChild(item);
        });
        details.append(heading, list);
        summary.appendChild(details);
      }
      if (selected.words.length < 4) {
        message.textContent = "Cần ít nhất 4 từ vựng để tạo câu hỏi trắc nghiệm.";
      } else {
        scannedVocabulary = selected.words;
        start.disabled = end.disabled = false;
        start.max = end.max = end.value = String(selected.words.length);
        start.value = "1";
        document.getElementById("countHint").textContent = `Có ${selected.words.length} từ hợp lệ. Chọn ít nhất 4 từ liên tiếp. Vị trí 0 bắt đầu từ từ đầu tiên.`;
        preview.disabled = save.disabled = false;
      }
      summary.hidden = false;
    }
    if (parsed.groups.length > 1) {
      choice.hidden = false;
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Chọn Test";
      select.appendChild(placeholder);
      parsed.groups.forEach((item, index) => {
        const option = document.createElement("option");
        option.value = String(index);
        option.textContent = `${item.label} — ${item.words.length} từ${item.errors.length ? ` (${item.errors.length} dòng bỏ qua)` : ""}`;
        select.appendChild(option);
      });
      select.onchange = () => showGroup(select.value === "" ? -1 : Number(select.value));
      message.textContent = "Hãy chọn Test để tạo quiz.";
    } else {
      select.onchange = null;
      showGroup(0);
    }
  } catch (error) {
    if (event.target.files?.[0] === file) message.textContent = error.message;
  }
}

function escapeHtml(value) {
  return value.replace(/[&<>'"]/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "'": "&#39;",
    '"': "&quot;"
  })[char]);
}

function selectedQuestionTypes() {
  return Array.from(
    document.querySelectorAll('input[name="questionType"]:checked')
  ).map(input => input.value);
}

function validateCreation() {
  const title = document.getElementById("newQuizTitle").value.trim();
  const start = document.getElementById("rangeStart").valueAsNumber;
  const end = document.getElementById("rangeEnd").valueAsNumber;
  const types = selectedQuestionTypes();

  if (!title) throw new Error("Hãy nhập tên quiz.");
  if (!scannedVocabulary.length) throw new Error("Hãy tải tệp đề cương trước.");
  if (!types.length) throw new Error("Hãy chọn ít nhất một loại quiz.");

  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 ||
      end > scannedVocabulary.length || end - Math.max(1, start) + 1 < 4) {
    throw new Error(`Hãy chọn ít nhất 4 từ liên tiếp trong danh sách ${scannedVocabulary.length} từ.`);
  }
  const words = scannedVocabulary.slice(Math.max(1, start) - 1, end);

  if (types.includes("cloze") &&
      words.some(word => !word.example)) {
    throw new Error(
      "Dạng vận dụng cần câu ví dụ cho mọi từ được quét."
    );
  }

  const english = new Set(
    words.map(word => word.english.toLowerCase())
  ).size;
  const vietnamese = new Set(
    words.map(word => word.vietnamese.toLowerCase())
  ).size;

  if ((types.includes("vi_en") || types.includes("cloze")) &&
      english < 4) {
    throw new Error("Cần ít nhất 4 từ tiếng Anh khác nhau.");
  }

  if (types.includes("en_vi") && vietnamese < 4) {
    throw new Error("Cần ít nhất 4 nghĩa tiếng Việt khác nhau.");
  }

  return { title, count: words.length, types, words };
}

function startPreviewQuiz() {
  try {
    const { title, count, types, words } = validateCreation();
    previewMode = true;
    activeQuiz = {
      id: null,
      title: `${title} (bản thử)`,
      question_count: count,
      question_types: types
    };
    activeQuestions = makeQuestions(words, activeQuiz);
    beginQuiz();
  } catch (error) {
    document.getElementById("quizSaveMessage").textContent = error.message;
  }
}

async function saveNewQuiz(event) {
  event.preventDefault();

  if (selectedSubject !== "english") {
    await saveBiologyQuiz(event);
    return;
  }
  const message = document.getElementById("quizSaveMessage");
  const button = document.getElementById("saveQuizBtn");

  try {
    const { title, count, types, words } = validateCreation();

    if (!db || !currentUser) {
      throw new Error("Hãy đăng nhập Google trước khi lưu quiz.");
    }

    button.disabled = true;
    message.textContent = "Đang lưu quiz...";

    const scope = document.getElementById("newQuizVisibility").value;
    const visibility = scope === "private" ? "private" : "public";
    const destination = folderDestination();
    const { data: quiz, error: quizError } = await db
      .from("quizzes")
      .insert({
        owner_id: currentUser.id,
        title,
        description: scannedDocumentTitle,
        ...studyFields({ difficulty: byId("difficulty").value }),
        subject: selectedSubject,
        class_code: selectedGrade,
        section_id: null,
        visibility,
        share_scope: scope === "shared" ? "shared" : "class",
        status: visibility === "private" ? "private" : "published",
        question_count: count,
        question_types: types
      })
      .select("id")
      .single();

    if (quizError) throw quizError;

    const rows = words.map(word => ({
      quiz_id: quiz.id,
      english: word.english,
      vietnamese: word.vietnamese,
      example: word.example
    }));

    const { error: wordsError } = await db
      .from("vocabulary")
      .insert(rows);

    if (wordsError) throw wordsError;

    await confirmQuizSaved(quiz.id, message, destination);
    if (scope !== "private") appendQuizLink(message, quiz.id, scope);
  } catch (error) {
    message.textContent = `Không thể lưu quiz: ${error.message}`;
  } finally {
    button.disabled = !scannedVocabulary.length;
  }
}

function makeQuestions(words, quiz) {
  const available = words.filter(word =>
    word.english?.trim() && word.vietnamese?.trim()
  );

  if (available.length < 4) {
    throw new Error("Quiz cần ít nhất 4 mục hợp lệ.");
  }

  const types = (quiz.question_types || ["en_vi"])
    .filter(type => ["en_vi", "vi_en", "cloze"].includes(type));

  const chosen = shuffle(available)
    .slice(0, Math.min(quiz.question_count, available.length));

  const pools = {};
  for (const field of ["english","vietnamese"]) {
    const values = [...new Set(available.map(word=>word[field]))];
    pools[field] = new Map(values.map((v,i)=>[v,i]));
    pools[field].valuesList = values;
  }
  return chosen.map((word, index) => {
    let type = types[index % types.length];
    let prompt;
    let answer;
    let pool;

    if (type === "cloze") {
      const position = word.example.toLowerCase()
        .indexOf(word.english.toLowerCase());

      if (position >= 0) {
        prompt =
          word.example.slice(0, position) +
          "_____" +
          word.example.slice(position + word.english.length);
        answer = word.english;
        pool = pools.english;
      } else {
        type = "en_vi";
      }
    }

    if (type === "en_vi") {
      prompt = word.english;
      answer = word.vietnamese;
      pool = pools.vietnamese;
    } else if (type === "vi_en") {
      prompt = word.vietnamese;
      answer = word.english;
      pool = pools.english;
    }

    const distractors = [];
    const values = pool.valuesList;
    if (values.length >= 4) {
      // Partial shuffle with the answer excluded. Only three swaps per word.
      const end = values.length - 1;
      const indexOfAnswer = pool.get(answer);
      const swaps = [[indexOfAnswer,end]];
      [values[end],values[indexOfAnswer]] = [values[indexOfAnswer],values[end]];
      for (let i=0;i<3;i++) {
        const j = i + Math.floor(Math.random() * (end - i));
        swaps.push([i,j]);
        [values[i],values[j]] = [values[j],values[i]];
        distractors.push(values[i]);
      }
      for (const [i,j] of swaps.reverse()) [values[i],values[j]] = [values[j],values[i]];
    }

    if (distractors.length < 3) {
      throw new Error("Không đủ đáp án khác nhau để tạo câu hỏi.");
    }

    return {
      type,
      prompt,
      answer,
      sourceId: word.id, topic: quiz.description || "Từ vựng",
      explanation: [word.english + " – " + word.vietnamese, word.example].filter(Boolean).join(". "),
      options: shuffle([answer, ...distractors])
    };
  });
}

function linkedQuizId() {
  return new URL(location.href).searchParams.get("quiz");
}

function openLinkedQuiz() {
  return startQuiz(linkedQuizId(), null, false, true);
}

function appendQuizLink(container, id, scope) {
  const url = new URL(location.pathname, location.origin);
  url.searchParams.set("quiz", id);
  const field = document.createElement("input");
  field.type = "text";
  field.readOnly = true;
  field.value = url.href;
  field.hidden = true;
  field.setAttribute("aria-label", "Liên kết làm quiz");
  field.addEventListener("click", () => field.select());
  const note = document.createElement("span");
  note.setAttribute("role", "status");
  const audience = scope === "shared" ? "Khách có thể làm bài." : "Cần đăng nhập đúng lớp.";
  note.textContent = " " + audience;
  const copy = makeButton("Sao chép link", async () => {
    field.hidden = false;
    try {
      await navigator.clipboard.writeText(field.value);
      note.textContent = " Đã sao chép. " + audience;
    } catch {
      field.focus();
      field.select();
      note.textContent = " Hãy sao chép đường dẫn đã chọn. " + audience;
    }
  });
  container.append(copy, note, field);
}

// Supabase can cap each response. Page by a stable key and never start a partial quiz.
async function loadQuizRows(quiz) {
  const english = quiz.subject === "english";
  const rows = [];
  let total;
  do {
    const columns = english ? "id,english,vietnamese,example"
      : studyColumns("id,question_type,prompt,options,correct_answers,image_data,sort_order", "topic,explanation");
    let query = db.from(english ? "vocabulary" : "quiz_questions")
      .select(columns, rows.length ? {} : { count: "exact" })
      .eq("quiz_id", quiz.id);
    if (!english) query = query.order("sort_order");
    const { data, error, count } = await query.order("id").range(rows.length, rows.length + 199);
    if (!english && studySchema && !rows.length && ["42703", "PGRST204"].includes(error?.code)) {
      studySchema = false;
      return loadQuizRows(quiz);
    }
    if (error) throw error;
    if (!rows.length) total = count ?? quiz.question_count;
    if (!data?.length) break;
    rows.push(...data);
  } while (rows.length < total);
  if (rows.length < total || rows.length < quiz.question_count) {
    throw new Error("Chưa tải đủ câu hỏi. Hãy thử lại hoặc liên hệ người tạo quiz.");
  }
  return rows;
}

async function startQuiz(quizId, assignment = null, exam = Boolean(assignment), fromLink = false) {
  resetExamLayout();
  const key = draftKey(quizId, assignment, exam);
  try {
    if (!fromLink && readDraft(key)) return resumeDraft(key);
  } catch {
    // Vẫn cho làm bài nếu trình duyệt chặn bộ nhớ cục bộ.
  }
  activeAssignment = null;
  if (assignment) {
    if (!currentUser) { alert("Hãy đăng nhập để làm bài tập."); return; }
    let studentNumber = null;
    if (assignment.require_student_number) {
      studentNumber = await requestStudentNumber();
      if (studentNumber === null) return;
    }
    activeAssignment = { id: assignment.id, studentNumber };
  }
  showPage("play");
  byId("nextBtn").hidden = true;
  byId("questionMap").replaceChildren();
  byId("answerFeedback").replaceChildren();
  byId("previous").disabled = true;
  byId("flag").disabled = true;
  document.getElementById("quizTitle").textContent = "Làm bài quiz";
  document.getElementById("playPosition").textContent = "";
  document.getElementById("playProgress").value = 0;
  document.getElementById("timer").textContent = "00:00";
  document.getElementById("questionArea").textContent = "Đang tải câu hỏi...";

  try {
    if (!db) throw new Error("Không thể kết nối dịch vụ quiz.");
    if (fromLink && !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(quizId)) {
      throw new Error("Liên kết quiz không hợp lệ.");
    }
    const { data: quiz, error: quizError } = await db
      .from("quizzes")
      .select(
        "id,title,description,subject,question_count,question_types,visibility,status,owner_id,share_scope,class_code"
      )
      .eq("id", quizId)
      .single();

    if (quizError?.code === "PGRST116") throw new Error("Quiz đã bị xóa hoặc bạn chưa có quyền xem.");
    if (quizError) throw quizError;

    const isPublic =
      quiz.visibility === "public" && quiz.status === "published";

    if (fromLink && !isPublic) throw new Error("Quiz này không còn được chia sẻ.");
    if (fromLink && quiz.share_scope !== "shared" && currentUser?.id !== quiz.owner_id &&
        (!currentUser || !currentProfile?.class_name || currentProfile.class_name !== quiz.class_code)) {
      throw new Error("Quiz của lớp yêu cầu đăng nhập bằng tài khoản thuộc đúng lớp.");
    }
    if (!isPublic && currentUser?.id !== quiz.owner_id) {
      throw new Error("Bạn không có quyền truy cập quiz này.");
    }

    const rows = await loadQuizRows(quiz);
    if (fromLink && linkedQuizId() !== quizId) return;
    previewMode = false;
    activeQuiz = quiz;
    if (quiz.subject !== "english") {
      activeQuestions = rows.map(row => ({
        type: row.question_type,
        prompt: row.prompt,
        sourceId: row.id, topic: row.topic || quiz.description || quiz.title, explanation: row.explanation,
        options: row.options,
        answer: row.correct_answers,
        images: row.image_data || []
      }));
    } else {
      activeQuestions = makeQuestions(rows, quiz);
    }

    if (!activeQuestions.length) throw new Error("Quiz chưa có câu hỏi.");
    if (activeQuestions.length < quiz.question_count) {
      throw new Error("Quiz không đủ câu hỏi hợp lệ. Hãy liên hệ người tạo quiz.");
    }
    if (fromLink) {
      document.getElementById("quizTitle").textContent = quiz.title;
      document.getElementById("playPosition").textContent = activeQuestions.length + " câu";
      const info = document.createElement("p");
      info.textContent = currentUser ? "Sẵn sàng làm bài." : "Bạn đang làm bài với tư cách khách. Đăng nhập trước khi bắt đầu nếu muốn lưu kết quả.";
      document.getElementById("questionArea").replaceChildren(info, makeButton("Bắt đầu làm bài", () => {
        try {
          if (readDraft(key)) return resumeDraft(key);
        } catch {}
        beginQuiz(exam);
      }), " ", makeButton("Tự kiểm tra", () => examIntro(quiz.id, quiz.title, null, quiz.question_count)));
      return;
    }
    beginQuiz(exam);
  } catch (error) {
    if (fromLink && linkedQuizId() !== quizId) return;
    document.getElementById("questionArea").textContent =
      `Không mở được quiz: ${error.message}`;
    if (fromLink) {
      const actions = document.createElement("p");
      if (!currentUser) actions.append(makeButton("Đăng nhập Google", loginGoogle), " ");
      actions.append(makeButton("Về trang chủ", () => showPage("home")));
      document.getElementById("questionArea").append(actions);
    }
  }
}

function requestStudentNumber() {
  const dialog = document.getElementById("studentNumberDialog");
  const form = document.getElementById("studentNumberForm");
  const input = document.getElementById("studentNumberInput");
  const error = document.getElementById("studentNumberError");
  const cancel = document.getElementById("studentNumberCancel");
  input.value = "";
  error.textContent = "";
  return new Promise(resolve => {
    let result = null;
    const submit = event => {
      event.preventDefault();
      const value = input.value.trim();
      if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 999) {
        error.textContent = "Vui lòng nhập số nguyên từ 1 đến 999.";
        input.focus();
        return;
      }
      result = Number(value);
      dialog.close();
    };
    const close = () => {
      form.removeEventListener("submit", submit);
      cancel.removeEventListener("click", cancelClick);
      dialog.removeEventListener("close", close);
      resolve(result);
    };
    const cancelClick = () => dialog.close();
    form.addEventListener("submit", submit);
    cancel.addEventListener("click", cancelClick);
    dialog.addEventListener("close", close);
    dialog.showModal();
    input.focus();
  });
}

function renderQuestionImages(images, area) {
  (images || []).forEach((image, index) => {
    const src = image.previewUrl || image.url;
    if (!src) return;
    const figure = document.createElement("figure");
    figure.className = "question-image";
    const element = document.createElement("img");
    element.src = src;
    element.alt = `Hình minh họa ${index + 1} của câu hỏi`;
    element.loading = "lazy";
    figure.appendChild(element);
    area.appendChild(figure);
  });
}

async function finishQuiz() {
  if (submitted) return;
  if (currentDraftKey && !currentDraftKey.startsWith(draftPrefix())) {
    byId("draftNote").textContent = "Tài khoản đã thay đổi. Đăng nhập lại đúng tài khoản để tiếp tục bài đã lưu.";
    return;
  }
  submitted = true;
  stopTimer();
  const key = currentDraftKey;
  const results = activeQuestions.map((q,i) => outcome(q,questionResponses[i]));
  const correctAnswers = results.filter(value => value === "Đúng").length;
  const skippedQuestions = results.filter(value => value === "Bỏ trống").length;
  reviewQuizId = activeQuiz.id || activeQuiz.sourceId;

  const seconds = Math.max(
    1,
    Math.floor((Date.now() - startedAt) / 1000)
  );

  showPage("results");

  const score = document.createElement("strong");
  score.textContent = `${correctAnswers}/${activeQuestions.length} câu đúng`;
  const duration = document.createElement("span");
  duration.textContent = `Thời gian ${formatDuration(seconds)} · Bỏ qua ${skippedQuestions} câu`;
  document.getElementById("resultContent").replaceChildren(activeQuiz.title, score, duration);
  latestReview = activeQuestions.map((question, index) => ({
    sourceId: question.sourceId, type: question.type, prompt: question.prompt, options: question.options,
    topic: question.topic, explanation: question.explanation,
    answer: question.answer, response: questionResponses[index],
    images: (question.images || []).filter(image => image.url || image.previewUrl)
      .map(image => ({ url: image.url || image.previewUrl }))
  }));
  document.getElementById("reviewCurrentBtn").hidden = false;
  reviewTools(byId("resultContent"), latestReview, reviewQuizId);

  if (key && !currentUser) clearDraft(key, attemptId);
  showWrongHelp();
  const leaderboard = document.getElementById("leaderboard");
  const wrap = document.getElementById("leaderboardWrap");

  if (previewMode) {
    wrap.hidden = true;
    return;
  }

  wrap.hidden = false;

  if (!currentUser) {
    leaderboard.textContent = "Đăng nhập để lưu kết quả.";
    return;
  }

  const status = element("div", "Đang lưu…");
  leaderboard.replaceChildren(status);
  const assignmentId = activeAssignment?.id;
  const payload = { id: attemptId,
      quiz_id: activeQuiz.id,
      user_id: currentUser.id,
      assignment_id: activeAssignment?.id || null,
      student_number: activeAssignment?.studentNumber || null,
      review_data: latestReview,
      score: correctAnswers,
      correct_count: correctAnswers,
      wrong_count: activeQuestions.length - correctAnswers - (studySchema ? skippedQuestions : 0),
      ...studyFields({ skipped_count: skippedQuestions }),
      total_questions: activeQuestions.length,
      duration_seconds: seconds
  };
  const saved = await enqueueAttempt(payload, key, status);
  if (saved && assignmentId && studySchema && status.isConnected) {
    try { await displayRanking(assignmentId, status); } catch { status.append(" Chưa tải được thứ hạng."); }
  }
}

async function loadAiAdminStats() {
  const summary = document.getElementById("aiAdminSummary");
  const area = document.getElementById("aiAdminList");
  const historyArea = document.getElementById("aiAdminHistory");
  area.replaceChildren();
  historyArea.replaceChildren();
  document.getElementById("aiAdminTotal").textContent = "—";
  drawAiUsageChart([]);
  if (!currentUser || !isQuizAdmin || !db) {
    summary.textContent = "Chỉ quản trị viên được xem thống kê này.";
    return;
  }
  summary.textContent = "Đang tải thống kê...";
  const { data, error } = await db.rpc("admin_ai_quiz_usage");
  if (error) {
    summary.textContent = `Không tải được thống kê: ${error.message}`;
    return;
  }
  const rows = data || [];
  const total = rows.reduce((sum, row) => sum + Number(row.requests || 0), 0);
  document.getElementById("aiAdminTotal").textContent = String(total);
  summary.textContent = `${rows.length} tài khoản đã dùng • Không có trần chung do web đặt.`;
  drawAiUsageChart(rows);
  if (!rows.length) area.textContent = "Chưa có lượt tạo quiz AI hôm nay.";
  rows.forEach((row, index) => {
    const card = document.createElement("article"); card.className = "quiz-card";
    const heading = document.createElement("h3"); heading.textContent = row.display_name || "Chưa có tên";
    const marker = document.createElement("span"); marker.className = "ai-stats-marker";
    marker.style.backgroundColor = aiChartColor(index);
    marker.setAttribute("aria-hidden", "true"); heading.prepend(marker);
    const info = document.createElement("p");
    info.textContent = `Lớp: ${row.class_name || "—"} • Đã dùng: ${row.requests}/5 • Còn: ${Math.max(0, 5 - Number(row.requests || 0))} lượt`;
    card.append(heading, info); area.appendChild(card);
  });
  historyArea.textContent = "Đang tải lịch sử...";
  const history = await db.rpc("admin_ai_quiz_history");
  if (history.error) {
    historyArea.textContent = "Chưa tải được lịch sử. Hãy kiểm tra migration thống kê AI đã được cài trên Supabase.";
    return;
  }
  historyArea.replaceChildren();
  if (!history.data?.length) { historyArea.textContent = "Chưa có lượt nào được ghi trong lịch sử."; return; }
  history.data.forEach(row => {
    const card = document.createElement("article"); card.className = "quiz-card";
    const heading = document.createElement("h3"); heading.textContent = row.display_name || "Chưa có tên";
    const info = document.createElement("p");
    info.textContent = `Lớp: ${row.class_name || "—"} • ${new Date(row.requested_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}`;
    card.append(heading, info); historyArea.appendChild(card);
  });
}

function aiChartColor(index) {
  return ["#1d4ed8", "#0e7490", "#7c3aed", "#b45309", "#047857", "#be185d", "#475569", "#b91c1c"][index % 8];
}

function drawAiUsageChart(rows) {
  const chart = document.getElementById("aiAdminChart");
  const namespace = "http://www.w3.org/2000/svg";
  chart.replaceChildren();
  const track = document.createElementNS(namespace, "circle");
  [ ["cx", "60"], ["cy", "60"], ["r", "46"], ["fill", "none"], ["stroke", "#e2e8f0"], ["stroke-width", "14"] ].forEach(([key, value]) => track.setAttribute(key, value));
  chart.appendChild(track);
  const total = rows.reduce((sum, row) => sum + Number(row.requests || 0), 0);
  if (!total) { chart.setAttribute("aria-label", "Chưa có lượt tạo quiz AI hôm nay"); return; }
  const circumference = 2 * Math.PI * 46;
  let offset = 0;
  rows.forEach((row, index) => {
    const length = circumference * Number(row.requests || 0) / total;
    const circle = document.createElementNS(namespace, "circle");
    [["cx", "60"], ["cy", "60"], ["r", "46"], ["fill", "none"], ["stroke", aiChartColor(index)], ["stroke-width", "14"], ["stroke-dasharray", `${length} ${circumference - length}`], ["stroke-dashoffset", String(-offset)], ["transform", "rotate(-90 60 60)"]].forEach(([key, value]) => circle.setAttribute(key, value));
    chart.appendChild(circle);
    offset += length;
  });
  chart.setAttribute("aria-label", `Biểu đồ phân bố ${total} lượt yêu cầu giữa ${rows.length} tài khoản; danh sách chi tiết ở bên dưới.`);
}

async function loadHistory() {
  const area = document.getElementById("historyList");
  byId("historyListSearch")?.parentElement.remove();
  if (!currentUser || !db) { area.textContent = "Hãy đăng nhập để xem lịch sử."; return; }
  area.textContent = "Đang tải lịch sử...";
  const { data, error } = await db.from("quiz_attempts")
    .select("id,quiz_id,correct_count,total_questions,duration_seconds,created_at,quizzes(title)")
    .eq("user_id", currentUser.id).order("created_at", { ascending: false }).limit(100);
  if (error) { area.textContent = `Không tải được lịch sử: ${error.message}`; return; }
  area.replaceChildren();
  if (!data?.length) { area.textContent = "Bạn chưa có lượt làm nào được lưu."; return; }
  data.forEach(attempt => {
    const card = document.createElement("article"); card.className = "quiz-card";
    const heading = document.createElement("h3");
    heading.textContent = attempt.quizzes?.title || "Quiz không còn khả dụng";
    const info = document.createElement("p");
    info.textContent = `${attempt.correct_count}/${attempt.total_questions} câu đúng • ${formatDuration(attempt.duration_seconds)} • ${new Date(attempt.created_at).toLocaleString("vi-VN")}`;
    card.append(heading, info, makeButton("Xem lại", () => openHistoryReview(attempt.id)));
    area.appendChild(card);
  });
  searchQuizCards(area, "Tìm quiz trong 100 lượt gần nhất");
}

async function openHistoryReview(attemptId) {
  if (!currentUser) { showPage("home"); return; }
  showPage("historyReview");
  const area = document.getElementById("historyReviewList");
  area.textContent = "Đang tải bài làm...";
  const { data, error } = await db.from("quiz_attempts")
    .select("quiz_id,review_data,correct_count,total_questions,created_at")
    .eq("id", attemptId).eq("user_id", currentUser.id).single();
  if (error) { area.textContent = `Không tải được bài làm: ${error.message}`; return; }
  document.getElementById("historyReviewSummary").textContent =
    `${data.correct_count}/${data.total_questions} câu đúng • ${new Date(data.created_at).toLocaleString("vi-VN")}`;
  renderReview(data.review_data, data.quiz_id);
}

function renderReview(review, quizId, filter = "Tất cả") {
  const area = document.getElementById("historyReviewList");
  area.replaceChildren();
  if (!Array.isArray(review) || !review.length) {
    area.textContent = "Lượt làm này được lưu trước khi có chức năng xem lại nên không có đáp án chi tiết.";
    return;
  }
  area.dataset.filter = filter;
  reviewTools(area, review, quizId, name => renderReview(review, quizId, name));
  review.forEach((item, index) => {
    if (filter !== "Tất cả" && outcome(item, item.response) !== filter) return;
    const card = document.createElement("article"); card.className = "quiz-card";
    const heading = document.createElement("h3"); heading.textContent = `Câu ${index + 1}: ${item.prompt}`;
    card.appendChild(heading);
    renderQuestionImages(item.images, card);
    if (item.type === "true_false") {
      (item.options || []).forEach((assertion, i) => {
        const text = document.createElement("p");
        const selected = item.response?.[assertion.key];
        const correct = item.answer?.[i];
        text.textContent = `${assertion.key}. ${assertion.text} — ${selected == null ? "Bỏ trống" : selected === correct ? "Chính xác" : "Chưa đúng"}; bạn chọn: ${selected == null ? "—" : selected === "true" ? "Đúng" : "Sai"}; đáp án: ${correct === "true" ? "Đúng" : "Sai"}`;
        card.appendChild(text);
      });
    } else {
      const selected = document.createElement("p");
      const chosenKey = Array.isArray(item.answer)
        ? (item.options || []).find(option => `${option.key}. ${option.text}` === item.response)?.key : null;
      const isCorrect = item.response != null && (Array.isArray(item.answer)
        ? chosenKey === item.answer[0] : item.response === item.answer);
      selected.textContent = `${item.response == null ? "Bỏ trống" : isCorrect ? "Chính xác" : "Chưa đúng"} • Bạn chọn: ${item.response ?? "—"}`;
      const answer = document.createElement("p");
      const correct = Array.isArray(item.answer)
        ? item.options.filter(option => item.answer.includes(option.key)).map(option => `${option.key}. ${option.text}`).join(", ")
        : item.answer;
      answer.textContent = `Đáp án đúng: ${correct || "Không có dữ liệu"}`;
      card.append(selected, answer);
    }
    if (item.type === "true_false") card.append(element("p", partSummary(item, item.response)));
    if (item.topic) card.append(element("small", item.topic));
    if (item.explanation) card.append(element("p", item.explanation));
    if (outcome(item, item.response) === "Sai") explainWrong(item, card, false);
    if (studySchema && currentUser && quizId) addReport(card, item, quizId);
    area.appendChild(card);
  });
}

async function loadMyQuizzes() {
  const area = document.getElementById("myQuizList");
  byId("myQuizListSearch")?.parentElement.remove();

  if (!currentUser) {
    area.textContent = "Hãy đăng nhập Google để xem các quiz đã tạo.";
    return;
  }

  area.textContent = "Đang tải quiz...";

  try {
    const { data, error } = await db
      .from("quizzes")
      .select(studyColumns("id,title,description,visibility,status,share_scope,question_count", "difficulty"))
      .eq("owner_id", currentUser.id)
      .order("created_at", { ascending: false });

    if (error) throw error;

    area.replaceChildren();

    if (!data?.length) {
      area.textContent = "Bạn chưa tạo quiz nào.";
      return;
    }

    data.forEach(quiz => {
      const card = document.createElement("article");
      card.className = "quiz-card";
      card.innerHTML =
        `<h3>${escapeHtml(quiz.title)}</h3>` +
        `<p>${escapeHtml(quiz.description || "")}</p>` +
        `<p>${quiz.question_count} câu • ${quiz.visibility === "public"
          ? "Công khai"
          : "Riêng tư"}</p>`;
      if (studySchema) card.append(makeButton("Phản hồi", event => {
        event.currentTarget.disabled = true;
        showReports(card, quiz.id);
      }));
      card.appendChild(makeButton("Làm thử", () => startQuiz(quiz.id)));
      card.appendChild(makeButton("Chỉnh sửa", () => editMyQuiz(card, quiz)));
      card.appendChild(makeButton("Xóa", () => deleteMyQuiz(quiz, card)));
      if (quiz.visibility === "public" && quiz.status === "published") {
        appendQuizLink(card, quiz.id, quiz.share_scope);
      }
      area.appendChild(card);
    });
    searchQuizCards(area, "Tìm quiz theo tên hoặc mô tả");
  } catch (error) {
    area.textContent = `Không tải được quiz: ${error.message}`;
  }
}

function editMyQuiz(card, quiz) {
  if (card.querySelector(".quiz-edit-form")) return;
  const form = document.createElement("form");
  form.className = "quiz-form quiz-edit-form";
  const titleLabel = document.createElement("label");
  titleLabel.textContent = "Tên quiz";
  const title = document.createElement("input");
  title.value = quiz.title;
  title.maxLength = 150;
  title.required = true;
  titleLabel.appendChild(title);
  const descriptionLabel = document.createElement("label");
  descriptionLabel.textContent = "Mô tả";
  const description = document.createElement("input");
  description.value = quiz.description || "";
  descriptionLabel.appendChild(description);
  const visibilityLabel = document.createElement("label");
  visibilityLabel.textContent = "Chia sẻ";
  const visibility = document.createElement("select");
  [["private", "Riêng tư"], ["class", "Quiz của lớp"], ["shared", "Quiz chung"]].forEach(([value, label]) => {
    visibility.add(new Option(label, value));
  });
  visibility.value = quiz.visibility === "private" ? "private" : (quiz.share_scope === "shared" ? "shared" : "class");
  visibilityLabel.appendChild(visibility);
  const levelLabel = element("label", "Mức độ");
  const level = document.createElement("select");
  level.add(new Option("Chưa phân mức", ""));
  for (const value of ["Cơ bản", "Tổng hợp", "Vận dụng"]) level.add(new Option(value, value));
  level.value = quiz.difficulty || "";
  levelLabel.append(level);
  levelLabel.hidden = !studySchema;
  const message = document.createElement("p");
  message.setAttribute("aria-live", "polite");
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Lưu thay đổi";
  const cancel = makeButton("Hủy", () => form.remove());
  cancel.type = "button";
  form.append(titleLabel, descriptionLabel, levelLabel, visibilityLabel, save, cancel, message);
  card.appendChild(form);
  title.focus();
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const name = title.value.trim();
    if (!name) { message.textContent = "Hãy nhập tên quiz."; return; }
    save.disabled = true;
    message.textContent = "Đang lưu...";
    try {
      const scope = visibility.value;
      const { data, error } = await db.from("quizzes").update({
        title: name,
        description: description.value.trim(),
        ...studyFields({ difficulty: level.value || null }),
        visibility: scope === "private" ? "private" : "public",
        share_scope: scope === "shared" ? "shared" : "class",
        status: scope === "private" ? "private" : "published"
      }).eq("id", quiz.id).eq("owner_id", currentUser.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Không có quyền sửa quiz này hoặc quiz không còn tồn tại.");
      await loadMyQuizzes();
    } catch (error) {
      message.textContent = `Không thể lưu thay đổi: ${error.message}`;
      save.disabled = false;
    }
  });
}

async function deleteMyQuiz(quiz, card) {
  if (!confirm(`Xóa quiz “${quiz.title}”? Thao tác này không thể hoàn tác và có thể ảnh hưởng đến bài tập, lịch sử liên quan.`)) return;
  const message = document.createElement("p");
  message.setAttribute("aria-live", "polite");
  message.textContent = "Đang xóa quiz...";
  card.appendChild(message);
  try {
    const { data, error } = await db.from("quizzes").delete()
      .eq("id", quiz.id).eq("owner_id", currentUser.id).select("id");
    if (error) throw error;
    if (!data?.length) throw new Error("Không có quyền xóa quiz này hoặc quiz không còn tồn tại.");
    await loadMyQuizzes();
  } catch (error) {
    message.textContent = `Không thể xóa quiz: ${error.message}`;
  }
}

async function renderTeacher() {
  if (!isTeacher) { showPage("home"); return; }
  await loadCatalog();
  const classes = document.getElementById("assignmentClass");
  classes.replaceChildren(new Option("Chọn lớp", ""));
  catalogClasses.forEach(item => classes.add(new Option(item.name || item.code, item.code)));
  const picker = document.getElementById("teacherClassPicker");
  picker.replaceChildren(new Option("Chọn lớp", ""));
  catalogClasses.forEach(item => picker.add(new Option(item.name || item.code, item.code)));
  const quizzes = document.getElementById("assignmentQuiz");
  byId("assignmentQuizSearch")?.parentElement.remove();
  quizzes.replaceChildren(new Option("Đang tải quiz...", ""));
  const { data, error } = await db.from("quizzes").select("id,title,subject,class_code")
    .eq("visibility", "public").eq("status", "published").order("title");
  quizzes.replaceChildren(new Option("Chọn quiz", ""));
  if (error) document.getElementById("assignmentMessage").textContent = error.message;
  else (data || []).forEach(q => {
    const option = new Option(q.title + " • " + (q.class_code || "Chung"), q.id);
    option.dataset.subject = q.subject;
    quizzes.add(option);
  });
  byId("teacherReview").replaceChildren();
  if (quizzes.options.length > 1) {
    const options = Array.from(quizzes.options).slice(1);
    setupQuizSearch(quizzes, "Tìm quiz công khai theo tên hoặc lớp", matches => {
      const selected = quizzes.value;
      const found = options.filter(option => matches(searchText(option.text)));
      quizzes.replaceChildren(new Option("Chọn quiz", ""), ...found);
      quizzes.value = found.some(option => option.value === selected) ? selected : "";
      if (!quizzes.value) byId("teacherReview").replaceChildren();
      return found.length;
    });
  }
  const result = await loadAssignments("teacher_id", currentUser.id);
  renderAssignmentCards(document.getElementById("teacherAssignments"), result, false);
}

async function loadAssignments(field, value) {
  const columns = "id,title,class_code,due_at,quiz_id,require_student_number";
  const fetchList = fields => db.from("quiz_assignments").select(fields)
    .eq(field, value).order("created_at", { ascending: false });
  const result = await fetchList(columns + ",quizzes(title)");
  if (result.error?.code === "PGRST200") return fetchList(columns);
  return result;
}

function renderAssignmentCards(area, result, playable) {
  byId(area.id + "Search")?.parentElement.remove();
  area.replaceChildren();
  if (result.error) { area.textContent = `Không tải được bài tập: ${result.error.message}`; return; }
  if (!result.data?.length) { area.textContent = "Chưa có bài tập."; return; }
  result.data.forEach(item => {
    const card = document.createElement("article"); card.className = "quiz-card";
    const title = document.createElement("h3"); title.textContent = item.title;
    const info = document.createElement("p");
    info.textContent = `Lớp ${item.class_code} • ${item.due_at ? `Hạn: ${new Date(item.due_at).toLocaleString("vi-VN")}` : "Không có hạn"}`;
    card.append(title, info);
    if (item.quizzes?.title && item.quizzes.title !== item.title) {
      card.append(element("p", "Quiz · " + item.quizzes.title));
    }
    if (playable) card.appendChild(makeButton("Làm bài", () => examIntro(item.quiz_id, item.title, item)));
    else card.appendChild(makeButton("Xem bảng xếp hạng", () => showTeacherResults(item)));
    area.appendChild(card);
  });
  searchQuizCards(area, "Tìm theo tên bài tập hoặc quiz");
}

async function renderHomework() {
  const area = document.getElementById("homeworkList");
  byId("homeworkListSearch")?.parentElement.remove();
  if (!currentUser || !selectedGrade) { area.textContent = "Hãy đăng nhập và chọn lớp."; return; }
  area.textContent = "Đang tải bài tập...";
  const result = await loadAssignments("class_code", selectedGrade);
  renderAssignmentCards(area, result, true);
}

async function showTeacherResults(assignment) {
  showPage("teacherResults");
  document.getElementById("teacherResultsTitle").textContent = `Bảng xếp hạng: ${assignment.title} • ${assignment.class_code}`;
  document.getElementById("teacherResultsList").textContent = "Đang tải kết quả...";
  const { data, error } = await db.rpc("teacher_assignment_results", { p_assignment_id: assignment.id });
  if (error) { document.getElementById("teacherResultsList").textContent = `Không tải được kết quả: ${error.message}`; return; }
  teacherResults = data || [];
  document.getElementById("teacherResultsSearch").value = "";
  document.getElementById("teacherResultsSort").value = "score";
  drawTeacherResults();
}

function drawTeacherResults() {
  const search = document.getElementById("teacherResultsSearch").value.trim().toLocaleLowerCase("vi");
  const sort = document.getElementById("teacherResultsSort").value;
  const area = document.getElementById("teacherResultsList");
  document.getElementById("teacherResultsCount").textContent = `${teacherResults.length} học sinh đã làm • mỗi học sinh tính một lần, lấy kết quả cao nhất.`;
  const filtered = teacherResults.filter(row => (row.display_name || "").toLocaleLowerCase("vi").includes(search));
  filtered.sort((a, b) => sort === "name" ? (a.display_name || "").localeCompare(b.display_name || "", "vi") :
    sort === "number" ? (a.student_number ?? Infinity) - (b.student_number ?? Infinity) || (a.display_name || "").localeCompare(b.display_name || "", "vi") :
    b.score - a.score || a.duration_seconds - b.duration_seconds);
  area.replaceChildren();
  if (!filtered.length) { area.textContent = "Không có học sinh đã làm phù hợp."; return; }
  filtered.forEach((row, index) => {
    const card = document.createElement("article"); card.className = "quiz-card";
    const title = document.createElement("h3"); title.textContent = `${sort === "score" ? `${index + 1}. ` : ""}${row.display_name || "Chưa có tên"}`;
    const info = document.createElement("p"); info.textContent = `STT: ${row.student_number ?? "—"} • ${row.correct_count}/${row.total_questions} câu đúng • ${formatDuration(row.duration_seconds)}`;
    card.append(title, info); area.appendChild(card);
  });
}

async function submitAssignment(event) {
  event.preventDefault();
  const message = document.getElementById("assignmentMessage");
  if (byId("teacherReview").querySelector("input:disabled")) {
    message.textContent = "Cần tải và duyệt đề trước khi giao.";
    return;
  }
  const due = document.getElementById("assignmentDue").value;
  const { error } = await db.from("quiz_assignments").insert({
    teacher_id: currentUser.id, title: document.getElementById("assignmentTitle").value.trim(),
    quiz_id: document.getElementById("assignmentQuiz").value,
    class_code: document.getElementById("assignmentClass").value,
    ...studyFields({ show_ranking: byId("showRanking").checked }),
    due_at: due ? new Date(due).toISOString() : null,
    require_student_number: document.getElementById("assignmentRequireNumber").checked
  });
  if (error) { message.textContent = `Không giao được bài: ${error.message}`; return; }
  event.target.reset();
  await renderTeacher();
  message.textContent = "Đã giao bài tập.";
}

async function grantTeacher(event) {
  event.preventDefault();
  const message = document.getElementById("teacherGrantMessage");
  const { error } = await db.from("quiz_teachers").insert({
    user_id: document.getElementById("teacherUserId").value.trim(), granted_by: currentUser.id
  });
  message.textContent = error ? `Không cấp được quyền: ${error.message}` : "Đã cấp quyền giáo viên.";
}

async function initializeApp() {
  document.getElementById("adminMenuToggle").addEventListener("click", event => {
    const open = document.body.classList.toggle("admin-menu-open");
    event.currentTarget.setAttribute("aria-expanded", String(open));
  });
  if (connectSupabase()) {
    db.auth.onAuthStateChange((_event, session) => {
      currentUser = session?.user || null;
      updateLoginButton();
    });
    try {
      if (navigator.onLine) await checkUser();
      else {
        const { data } = await db.auth.getSession();
        currentUser = data.session?.user || null;
        if (currentUser) selectedGrade = localStorage.getItem("last-grade:" + currentUser.id) || "";
        updateLoginButton();
      }
    } catch (error) { console.error(error); }
  }

  document.getElementById("nextBtn").addEventListener("click", nextQuestion);
  byId("reviewCurrentBtn").addEventListener("click", () => openLatest());
  byId("assignmentQuiz").addEventListener("change", previewAssignment);
  document.getElementById("profileForm").addEventListener("submit", saveProfile);
  document.getElementById("assignmentForm").addEventListener("submit", submitAssignment);
  document.getElementById("teacherGrantForm").addEventListener("submit", grantTeacher);
  document.getElementById("teacherResultsSearch").addEventListener("input", drawTeacherResults);
  document.getElementById("teacherResultsSort").addEventListener("change", drawTeacherResults);
  document.getElementById("teacherClassCreate").addEventListener("click", () => {
    const classCode = document.getElementById("teacherClassPicker").value;
    if (!isTeacher || !classCode) { alert("Hãy chọn lớp."); return; }
    selectedGrade = classCode;
    openCreate();
  });
  try {
    const pending = sessionStorage.getItem("pendingQuiz");
    sessionStorage.removeItem("pendingQuiz");
    if (currentUser && pending && !linkedQuizId()) {
      const url = new URL(location.href);
      url.searchParams.set("quiz", pending);
      history.replaceState(history.state, "", url);
    }
  } catch {}
  flushAttempts();
  const id = linkedQuizId();
  if (!navigator.onLine && id) {
    const key = draftKey(id, null, false);
    if (readDraft(key)) return resumeDraft(key);
  }
  if (id && (!currentUser || selectedGrade)) return openLinkedQuiz();
  return showPage(currentUser ? (selectedGrade ? "subjects" : "profile") : "home");
}

document.addEventListener("DOMContentLoaded", async () => {
  const startup = document.getElementById("startup");
  try {
    await initializeApp();
    startup?.remove();
  } catch (error) {
    console.error(error);
    if (!startup) return;
    startup.classList.add("failed");
    startup.querySelector("p").textContent = "Không tải được trang. Vui lòng thử lại.";
    startup.querySelector("button").hidden = false;
  }
});

