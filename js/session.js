let testingLibrary = false;
let submitted = false;
let attemptId = "";
let draftReady = false;

function openExams() {
  creatingQuiz = false;
  testingLibrary = true;
  showPage("homework");
}

function browseTests() {
  testingLibrary = true;
  showPage("subjects");
}

function setExamLayout(on) {
  document.body.classList.toggle("taking-exam", on);
  byId("examBar").hidden = !on;
  byId("practiceMap").hidden = on;
}

function resetExamLayout() {
  setExamLayout(false);
  if (byId("restartPractice")) byId("restartPractice").hidden = true;
  byId("examSheet").close();
}

function showSheet(title) {
  byId("sheetTitle").textContent = title;
  for (const id of ["sheetSummary", "sheetFilters", "sheetGrid", "sheetControls"]) byId(id).replaceChildren();
  const sheet = byId("examSheet");
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}

function examIntro(id, title, assignment, count) {
  showSheet(title);
  const info = ["Kiểm tra", "Đáp án hiện sau khi nộp"];
  if (count) info.push(count + " câu");
  if (assignment?.due_at) info.push("Hạn nộp " + new Date(assignment.due_at).toLocaleString("vi-VN"));
  if (assignment?.require_student_number) info.push("Cần số thứ tự");
  byId("sheetSummary").textContent = info.join(" · ");
  const draft = readDraft(draftKey(id, assignment, true));
  byId("sheetControls").append(makeButton(draft ? "Tiếp tục làm bài" : "Bắt đầu kiểm tra", () => {
    byId("examSheet").close();
    startQuiz(id, assignment, true);
  }));
}

function openQuestionSheet(filter = "all", submit = false, offset = 0) {
  showSheet(submit ? "Kiểm tra trước khi nộp" : "Danh sách câu");
  const all = activeQuestions.map((_, i) => i);
  const missing = all.filter(i => outcome(activeQuestions[i], questionResponses[i]) === "Bỏ trống");
  const stars = all.filter(i => flagged[i]);
  const list = filter === "empty" ? missing : filter === "flag" ? stars : all;
  byId("sheetSummary").textContent = (all.length - missing.length) + "/" + all.length +
    " đã làm · " + missing.length + " chưa xong · " + stars.length + " đánh dấu";
  for (const [key, label] of [["all","Tất cả"], ["empty","Chưa xong"], ["flag","★ Đánh dấu"]]) {
    const b = makeButton(label, () => openQuestionSheet(key, submit));
    b.setAttribute("aria-pressed", String(filter === key));
    byId("sheetFilters").append(b);
  }
  const empty = new Set(missing);
  const size = 40;
  for (const i of list.slice(offset, offset + size)) {
    const q = activeQuestions[i];
    const parts = q.type === "true_false" && empty.has(i)
      ? q.options.filter(o => questionResponses[i]?.[o.key] == null).map(o => o.key).join("") : "";
    const b = makeButton((i + 1) + (flagged[i] ? " ★" : "") + (empty.has(i) ? " " + parts : " ✓"), () => {
      byId("examSheet").close();
      goToQuestion(i);
    });
    b.classList.toggle("done", !empty.has(i));
    b.setAttribute("aria-current", String(i === questionIndex));
    b.setAttribute("aria-label", "Câu " + (i + 1) + (empty.has(i) ? " chưa xong " + parts : " đã làm") + (flagged[i] ? " đánh dấu" : ""));
    byId("sheetGrid").append(b);
  }
  const controls = byId("sheetControls");
  if (!list.length) controls.append(element("p", "Không có câu nào trong nhóm này."));
  if (offset) controls.append(makeButton("← Trang trước", () => openQuestionSheet(filter, submit, offset - size)));
  if (offset + size < list.length) controls.append(makeButton("Trang sau →", () => openQuestionSheet(filter, submit, offset + size)));
  if (submit) controls.append(makeButton("Xác nhận nộp bài", () => {
    byId("examSheet").close();
    finishQuiz();
  }));
}

function reviewSubmission() {
  openQuestionSheet("empty", true);
}

// Save the question set once. Only the small answer state changes on each tap.
function readDraft(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (!saved || saved.userId && saved.userId !== currentUser?.id) return null;
    if (!saved.activeQuestions) saved.activeQuestions = JSON.parse(localStorage.getItem("questions:" + saved.attemptId));
    return saved.activeQuestions?.length ? saved : null;
  } catch { return null; }
}

function clearDraft(key, id) {
  try {
    if (JSON.parse(localStorage.getItem(key))?.attemptId === id) localStorage.removeItem(key);
    localStorage.removeItem("questions:" + id);
  } catch {}
}

function saveDraft() {
  if (!currentDraftKey || submitted || !currentDraftKey.startsWith(draftPrefix())) return;
  try {
    if (currentUser) localStorage.setItem("last-grade:" + currentUser.id, selectedGrade);
    if (!draftReady) localStorage.setItem("questions:" + attemptId, JSON.stringify(activeQuestions));
    localStorage.setItem(currentDraftKey, JSON.stringify({
      activeQuiz, activeAssignment, questionResponses, questionIndex, attemptId,
      userId: currentUser?.id, graded, flagged, startedAt, examMode, updated: Date.now()
    }));
    draftReady = true;
    byId("draftNote").textContent = (navigator.onLine ? "✓ " : "Đang ngoại tuyến · ") +
      "Đã lưu trên máy lúc " + new Date().toLocaleTimeString("vi-VN");
  } catch {
    byId("draftNote").textContent = "Không lưu được bài dở. Hãy giữ tab này mở.";
  }
}

function showDrafts(id, exam) {
  const area = byId(id);
  area.replaceChildren();
  try {
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(draftPrefix()))) {
      const draft = readDraft(key);
      if (!draft || (exam !== undefined && draft.examMode !== exam)) continue;
      const resume = makeButton("Tiếp tục · " + draft.activeQuiz.title + " · Câu " + (draft.questionIndex + 1) + "/" + draft.activeQuestions.length,
        () => resumeDraft(key));
      const progress = document.createElement("progress");
      progress.max = draft.activeQuestions.length;
      progress.value = draft.activeQuestions.filter((q,i) => outcome(q,draft.questionResponses[i]) !== "Bỏ trống").length;
      progress.setAttribute("aria-label", "Số câu đã làm");
      resume.append(progress);
      area.append(resume);
    }
  } catch { area.textContent = "Không đọc được bài dở."; }
}

// Never generate a new ID on retry. The primary key handles concurrent tabs and lost acknowledgements.
const sending = new Map();
const unsaved = new Map();
const pendingPrefix = userId => "pending-quiz:" + userId + ":";

function pendingAttempts() {
  const records = new Map(unsaved);
  if (!currentUser) return [];
  try {
    for (const key of Object.keys(localStorage).filter(k => k.startsWith(pendingPrefix(currentUser.id)))) {
      try { records.set(key, JSON.parse(localStorage.getItem(key))); } catch {}
    }
  } catch {}
  return [...records.values()].filter(r => r?.payload?.user_id === currentUser.id);
}

function syncNotice() {
  const notice = byId("syncNotice");
  const count = pendingAttempts().length;
  notice.hidden = !count;
  notice.replaceChildren();
  if (count) notice.append(count + " bài chờ gửi. ", makeButton("Thử gửi lại", flushAttempts));
}

async function sendAttempt(record) {
  const { payload, key } = record;
  if (payload.user_id !== currentUser?.id || !navigator.onLine || !db) return false;
  if (sending.has(payload.id)) return sending.get(payload.id);
  const job = (async () => {
    try {
      const { error } = await db.from("quiz_attempts").insert(payload);
      if (error) {
        if (error.code !== "23505") throw error;
        const check = await db.from("quiz_attempts").select("id").eq("id", payload.id)
          .eq("user_id", payload.user_id).eq("quiz_id", payload.quiz_id).maybeSingle();
        if (check.error || check.data?.id !== payload.id) throw error;
      }
      const storageKey = pendingPrefix(payload.user_id) + payload.id;
      unsaved.delete(storageKey);
      try { localStorage.removeItem(storageKey); } catch {}
      clearDraft(key, payload.id);
      return true;
    } catch { return false; }
  })();
  sending.set(payload.id, job);
  const success = await job;
  sending.delete(payload.id);
  const status = byId("attempt-" + payload.id);
  if (status) status.textContent = success ? "Đã lưu kết quả của bạn." :
    "Chưa có xác nhận từ máy chủ. Hãy thử gửi lại.";
  syncNotice();
  return success;
}

async function enqueueAttempt(payload, key, status) {
  const storageKey = pendingPrefix(payload.user_id) + payload.id;
  const record = { payload, key };
  status.id = "attempt-" + payload.id;
  try {
    localStorage.setItem(storageKey, JSON.stringify(record));
    clearDraft(key, payload.id);
  } catch {
    unsaved.set(storageKey, record);
  }
  syncNotice();
  const success = await sendAttempt(record);
  if (!success) status.textContent = unsaved.has(storageKey)
    ? "Chưa gửi được và bộ nhớ máy đã đầy. Giữ tab mở và thử gửi lại."
    : "Đã lưu trên máy, chờ máy chủ xác nhận. Web sẽ thử lại khi có mạng.";
  return success;
}

async function flushAttempts() {
  syncNotice();
  for (const record of pendingAttempts()) await sendAttempt(record);
}

window.addEventListener("online", async () => {
  saveDraft();
  if (currentUser && !currentProfile && db) {
    try { await checkUser(); } catch {}
  }
  flushAttempts();
});
window.addEventListener("offline", saveDraft);
window.addEventListener("pagehide", saveDraft);

const aiJobs = new Map();
let explanationServiceMissing = false;

function explainWrong(item, parent, auto) {
  if (item.explanation && !["en_vi","vi_en","cloze"].includes(item.type)) return;
  if (!item.sourceId || item.images?.length || !currentUser || !db) return;
  const area = element("div", "");
  area.className = "ai-help";
  area.setAttribute("aria-live", "polite");
  parent.append(area);
  const run = async () => {
    const owner = currentUser?.id;
    if (!owner) return;
    const key = JSON.stringify([owner, item.sourceId, item.type, item.prompt, item.options, item.answer]);
    if (explanationServiceMissing) {
      area.textContent = "Lời giải AI chưa được kích hoạt.";
      return;
    }
    area.textContent = "Đang tìm lời giải…";
    try {
      if (!navigator.onLine) throw new Error();
      if (!aiJobs.has(key)) aiJobs.set(key, db.functions.invoke("explain-quiz", {
        body: { id: item.sourceId, type: item.type }
      }));
      const { data, error } = await aiJobs.get(key);
      if (error || !data?.explanation) {
        aiJobs.delete(key);
        const status = error?.context?.status;
        const detail = await error?.context?.json?.().catch(() => null);
        if (detail?.error === "unconfigured" || (status === 404 && detail?.code === "NOT_FOUND")) {
          explanationServiceMissing = true;
          area.textContent = "Lời giải AI chưa được kích hoạt.";
          return;
        }
        if (status === 429 || status === 422) {
          area.textContent = status === 429 ? "Đã hết lượt tạo lời giải mới hôm nay." : "Câu này quá dài để AI giải thích.";
          return;
        }
        throw new Error();
      }
      if (currentUser?.id !== owner) return;
      area.replaceChildren(element("strong", "AI giải thích · Tham khảo"), element("p", data.explanation));
    } catch {
      aiJobs.delete(key);
      area.replaceChildren(navigator.onLine ? "Chưa tải được lời giải AI. " : "Đang ngoại tuyến. ", makeButton("Thử lại", run));
    }
  };
  if (auto) run();
  else {
    const button = makeButton("Giải thích bằng AI", run);
    area.append(button);
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        if (button.isConnected) run();
      });
      observer.observe(button);
    }
  }
}

function showWrongHelp() {
  const box = byId("wrongHelp");
  box.replaceChildren();
  const wrong = latestReview.findIndex(q => outcome(q, q.response) === "Sai");
  if (wrong < 0) return;
  const q = latestReview[wrong];
  box.append(element("h3", "Xem lại câu " + (wrong + 1)), element("p", q.prompt));
  if (q.explanation) box.append(element("p", q.explanation));
  if (q.type === "true_false") box.append(element("p", partSummary(q, q.response)));
  else box.append(element("p", "Bạn chọn " + q.response + " · Đáp án " + correctLabel(q)));
  explainWrong(q, box, true);
  box.append(makeButton("Xem tất cả câu sai", () => openLatest("Sai")));
}

if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").catch(() => {
    console.warn("Không lưu được giao diện ngoại tuyến.");
  });
}
