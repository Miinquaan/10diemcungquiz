const byId = id => document.getElementById(id);
let examMode = false;
let flagged = [];
let graded = [];
let currentDraftKey = "";
let reviewQuizId = null;

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function sampleQuiz(exam = false) {
  previewMode = true;
  activeQuiz = { title: "Ôn nhanh • 5 câu THPT" };
  activeQuestions = [
    ["Toán", "Đạo hàm của x² + 3x là gì?", "2x + 3", "x + 3", "2x", "2x + 3x", "Đạo hàm của x² là 2x, còn đạo hàm của 3x là 3."],
    ["Tiếng Anh", "She ___ here since 2022.", "has lived", "live", "is living", "have lived", "Since 2022 chỉ mốc bắt đầu của việc kéo dài đến hiện tại. Chủ ngữ she đi với has lived."],
    ["Vật lí", "Một xe đi đều 120 km trong 2 giờ. Tốc độ bằng bao nhiêu?", "60 km/h", "240 km/h", "30 km/h", "120 km/h", "Lấy quãng đường chia cho thời gian, ta được 120 ÷ 2 = 60 km/h."],
    ["Hóa học", "Ở 25 °C, dung dịch có pH = 3 thuộc môi trường nào?", "Axit", "Trung tính", "Bazơ", "Chưa xác định", "Ở 25 °C, pH trung tính bằng 7. Giá trị 3 nhỏ hơn 7 nên dung dịch có tính axit."],
    ["Sinh học", "Bào quan nào thực hiện quang hợp ở tế bào lá cây xanh?", "Lục lạp", "Ti thể", "Ribosome", "Bộ máy Golgi", "Lục lạp chứa diệp lục hấp thụ ánh sáng để thực hiện quang hợp."]
  ].map(([topic, prompt, answer, b, c, d, explanation]) => ({
    type: "multiple_choice", topic, prompt, answer, options: shuffle([answer, b, c, d]), explanation
  }));
  beginQuiz(exam);
}

function optionLabel(option) {
  return typeof option === "string" ? option : option.key + ". " + option.text;
}

function correctLabel(q) {
  if (!Array.isArray(q.answer)) return q.answer;
  return q.options.filter(o => q.answer.includes(o.key)).map(optionLabel).join(", ");
}

function matchedParts(q, response) {
  return q.options.filter((option, i) => response?.[option.key] === q.answer[i]).length;
}

function outcome(q, response) {
  if (response == null) return "Bỏ trống";
  if (q.type === "true_false") {
    if (q.options.some(o => response[o.key] == null)) return "Bỏ trống";
    return matchedParts(q, response) === q.options.length ? "Đúng" : "Sai";
  }
  return response === correctLabel(q) ? "Đúng" : "Sai";
}

function draftPrefix() {
  return "quiz-v2:" + (currentUser?.id || "guest") + ":" + selectedGrade + ":";
}

function resumeDraft(key) {
  if (!key.startsWith(draftPrefix())) return;
  const draft = readDraft(key);
  if (!draft) return;
  activeQuiz = draft.activeQuiz;
  activeQuestions = draft.activeQuestions;
  activeAssignment = draft.activeAssignment;
  previewMode = false;
  beginQuiz(draft.examMode, draft);
}

function draftKey(id, assignment, exam) {
  return draftPrefix() + id + ":" + (assignment?.id || "solo") + ":" + exam;
}

function shuffleQuizQuestions(questions) {
  const first = [];
  const last = [];
  for (const question of questions) {
    if (question.type !== "true_false") {
      const shuffled = shuffle(question.options);
      // Vocabulary and sample quizzes store the answer as the option text.
      if (typeof shuffled[0] === "string") {
        first.push({ ...question, options: shuffled });
        continue;
      }
      // Map original keys before relabelling, including when two texts match.
      const answer = [];
      const options = shuffled.map((option, index) => {
        const key = String.fromCharCode(65 + index);
        if (question.answer.includes(option.key)) answer.push(key);
        return { ...option, key };
      });
      const copy = { ...question, options, answer };
      if (question.correct_answers) copy.correct_answers = answer;
      first.push(copy);
      continue;
    }
    // Grade by position, but keep the displayed keys in a, b, c, d order.
    const order = shuffle(question.options.map((_, i) => i));
    const options = order.map((from, i) => ({
      ...question.options[from], key: String.fromCharCode(97 + i)
    }));
    const answer = order.map(from => question.answer[from]);
    const copy = { ...question, options, answer };
    if (question.correct_answers) copy.correct_answers = answer;
    last.push(copy);
  }
  return [...shuffle(first), ...shuffle(last)];
}

function beginQuiz(exam = false, draft = null) {
  // A draft's responses and flags refer to its saved question and option order.
  if (!draft) activeQuestions = shuffleQuizQuestions(activeQuestions);
  if (previewMode) activeAssignment = null;
  examMode = exam;
  currentDraftKey = previewMode ? "" : draftKey(activeQuiz.id, activeAssignment, exam);
  attemptId = draft?.attemptId || crypto.randomUUID();
  submitted = false;
  draftReady = false;
  byId("questionMap").replaceChildren();
  setExamLayout(exam);
  if (byId("restartPractice")) byId("restartPractice").hidden = exam || Boolean(activeAssignment);
  questionIndex = draft?.questionIndex ?? 0;
  questionResponses = draft?.questionResponses ?? activeQuestions.map(() => null);
  flagged = draft?.flagged ?? [];
  graded = draft?.graded ?? [];
  startedAt = draft?.startedAt ?? Date.now();
  showPage("play");
  byId("flag").disabled = false;
  byId("draftNote").textContent = currentDraftKey ? "Bài dở được lưu trên thiết bị này." : "";
  byId("quizTitle").textContent = (exam ? "Kiểm tra · " : "Ôn tập · ") + activeQuiz.title;
  stopTimer();
  const tick = () => byId("timer").textContent = formatDuration(Math.floor((Date.now() - startedAt) / 1000));
  tick();
  timerInterval = setInterval(tick, 1000);
  renderQuestion();
}

function confirmPracticeRestart() {
  if (examMode || activeAssignment || submitted || byId("play").hidden) return;
  const previousId = attemptId;
  const key = currentDraftKey;
  showSheet("Làm lại quiz từ đầu?");
  byId("sheetSummary").textContent = "Bạn sẽ làm lại cùng bộ câu hỏi theo thứ tự mới. Web sẽ xóa câu trả lời và các đánh dấu của lượt này, đặt lại đồng hồ và không ghi điểm lượt này.";
  const close = () => byId("examSheet").close();
  byId("sheetControls").append(makeButton("Tiếp tục làm bài", close), makeButton("Làm lại từ đầu", () => {
    close();
    if (examMode || activeAssignment || submitted || previousId !== attemptId || key !== currentDraftKey) return;
    if (key && !key.startsWith(draftPrefix())) return;
    if (key) clearDraft(key, previousId);
    beginQuiz(false);
    byId("quizTitle").scrollIntoView({block:"nearest"});
  }));
}

function goToQuestion(index) {
  questionIndex = index;
  renderQuestion();
  if (examMode) window.scrollTo(0, 0);
  else byId("quizTitle").scrollIntoView({ block: "nearest" });
}

function renderNavigation() {
  const nav = byId("questionMap");
  const rebuild = !examMode && nav.childElementCount !== activeQuestions.length;
  if (examMode || rebuild) nav.replaceChildren();
  const update = i => {
    const filled = outcome(activeQuestions[i], questionResponses[i]) !== "Bỏ trống";
    const button = nav.children[i] || makeButton("", () => goToQuestion(i));
    button.textContent = String(i + 1) + (flagged[i] ? " ★" : "");
    button.classList.toggle("filled", filled);
    button.setAttribute("aria-current", String(i === questionIndex));
    button.setAttribute("aria-label", "Câu " + (i + 1) + (filled ? ", đã làm" : ", chưa xong") + (flagged[i] ? ", đã đánh dấu" : ""));
    if (!button.parentNode) nav.append(button);
  };
  if (rebuild) activeQuestions.forEach((_, i) => update(i));
  else if (!examMode) {
    const previous = Number(nav.dataset.index);
    if (previous !== questionIndex && activeQuestions[previous]) update(previous);
    update(questionIndex);
  }
  nav.dataset.index = String(questionIndex);
  byId("previous").disabled = questionIndex === 0;
  byId("flag").textContent = flagged[questionIndex] ? "★ Bỏ đánh dấu" : "☆ Đánh dấu";
  const next = byId("nextBtn");
  next.hidden = false;
  next.textContent = questionIndex === activeQuestions.length - 1 ? "Nộp bài" :
    outcome(activeQuestions[questionIndex], questionResponses[questionIndex]) === "Bỏ trống" ? "Bỏ qua câu này" : "Câu tiếp theo";
  if (!examMode && activeQuestions[questionIndex].type === "true_false" && !graded[questionIndex] &&
      outcome(activeQuestions[questionIndex], questionResponses[questionIndex]) !== "Bỏ trống") next.textContent = "Kiểm tra đáp án";
  saveDraft();
}

function renderQuestion() {
  const q = activeQuestions[questionIndex];
  const area = byId("questionArea");
  const response = questionResponses[questionIndex];
  const locked = graded[questionIndex];
  const feedback = byId("answerFeedback");
  feedback.replaceChildren();
  byId("playPosition").textContent = "Câu " + (questionIndex + 1) + " / " + activeQuestions.length;
  byId("playProgress").max = activeQuestions.length;
  byId("playProgress").value = questionIndex + 1;
  const guides = { true_false: "Chọn Đúng hoặc Sai cho từng ý. Đúng hết các ý được 1 điểm, thiếu ý tính là bỏ trống.",
    en_vi: "Chọn nghĩa tiếng Việt", vi_en: "Chọn từ tiếng Anh", cloze: "Chọn từ hoàn thành câu" };
  area.replaceChildren(element("p", guides[q.type] || "Chọn một đáp án đúng"), element("h3", q.prompt));
  renderQuestionImages(q.images, area);
  if (q.type === "true_false") {
    q.options.forEach((option, i) => {
      const row = element("div", "");
      row.className = "true-false-row";
      const controls = element("div", "");
      controls.className = "true-false-controls";
      for (const value of ["true", "false"]) {
        const button = makeButton(value === "true" ? "Đúng" : "Sai", () => {
          questionResponses[questionIndex] = { ...response, [option.key]: value };
          renderQuestion();
        });
        button.disabled = Boolean(locked);
        button.setAttribute("aria-pressed", String(response?.[option.key] === value));
        controls.append(button);
      }
      row.append(element("p", optionLabel(option)), controls);
      if (locked) {
        const matched = response[option.key] === q.answer[i];
        row.classList.add(matched ? "correct" : "incorrect");
        row.append(element("small", (matched ? "Chính xác" : "Chưa đúng") +
          " · Đáp án " + (q.answer[i] === "true" ? "Đúng" : "Sai")));
      }
      area.append(row);
    });
  } else {
    q.options.forEach(option => {
      const label = optionLabel(option);
      const button = makeButton(label, () => {
        questionResponses[questionIndex] = label;
        graded[questionIndex] = !examMode;
        renderQuestion();
      });
      button.className = "answer-option";
      button.disabled = Boolean(locked);
      button.setAttribute("aria-pressed", String(label === response));
      if (locked && label === correctLabel(q)) button.classList.add("correct");
      if (locked && label === response && label !== correctLabel(q)) button.classList.add("incorrect");
      area.append(button);
    });
  }
  if (locked) {
    const result = outcome(q, response);
    const verdict = result === "Đúng" ? "Chính xác!" : "Chưa đúng.";
    const detail = q.type === "true_false" ? partSummary(q, response) :
      result === "Sai" ? "Đáp án " + correctLabel(q) : "";
    feedback.append(element("strong", verdict + " " + detail));
    if (q.explanation) feedback.append(element("p", q.explanation));
    if (result === "Sai" && !examMode) explainWrong({ ...q, response }, feedback, true);
  }
  renderNavigation();
}

function partSummary(q, response) {
  return "Đúng " + matchedParts(q, response) + "/" + q.options.length + " ý · Đúng hết được 1 điểm.";
}

function nextQuestion() {
  const q = activeQuestions[questionIndex];
  if (!examMode && q.type === "true_false" && !graded[questionIndex] &&
      outcome(q, questionResponses[questionIndex]) !== "Bỏ trống") {
    graded[questionIndex] = true;
    renderQuestion();
    return;
  }
  if (questionIndex < activeQuestions.length - 1) return goToQuestion(questionIndex + 1);
  if (examMode) return reviewSubmission();
  const empty = activeQuestions.filter((q, i) => outcome(q, questionResponses[i]) === "Bỏ trống").length;
  if (confirm("Nộp bài? Còn " + empty + " câu chưa hoàn thành và " + flagged.filter(Boolean).length + " câu đánh dấu.")) finishQuiz();
}

function reviewTools(area, review, quizId, filterAction) {
  const groups = { "Tất cả": review, "Sai": [], "Bỏ trống": [], "Đúng": [] };
  const topics = new Map();
  for (const item of review) {
    const result = outcome(item, item.response);
    groups[result].push(item);
    if (result !== "Đúng" && item.topic) topics.set(item.topic, (topics.get(item.topic) || 0) + 1);
  }
  const bar = element("div", "");
  bar.className = "study-actions";
  for (const [name, items] of Object.entries(groups)) {
    if (!filterAction && name === "Tất cả") continue;
    const button = makeButton(name + " (" + items.length + ")", () => {
      if (filterAction) filterAction(name);
      else openLatest(name);
    });
    button.disabled = items.length === 0;
    button.setAttribute("aria-pressed", String(name === area.dataset.filter));
    bar.append(button);
  }
  area.append(bar);
  if (topics.size) area.append(element("p", "Nên ôn thêm · " + [...topics].sort((a,b) => b[1]-a[1])
    .map(([name,count]) => name + " (" + count + ")").join(" · ")));
  for (const name of ["Sai", "Bỏ trống"]) {
    if (!groups[name].length) continue;
    area.append(makeButton("Làm lại câu " + name.toLowerCase(), () => {
      previewMode = true;
      activeQuiz = { title: "Luyện lại câu " + name.toLowerCase(), sourceId: quizId };
      activeQuestions = groups[name];
      beginQuiz();
    }));
  }
}

function openLatest(filter = "Tất cả") {
  showPage("historyReview");
  byId("historyReviewSummary").textContent = latestReview.filter(q => outcome(q,q.response) === "Đúng").length + "/" + latestReview.length + " câu đúng";
  renderReview(latestReview, reviewQuizId, filter);
}

function addReport(card, item, quizId) {
  const details = document.createElement("details");
  const reason = document.createElement("textarea");
  reason.maxLength = 500;
  reason.placeholder = "Mô tả lỗi đáp án, đề bài hoặc hình ảnh";
  reason.setAttribute("aria-label", "Nội dung báo lỗi");
  const message = element("p", "");
  const send = makeButton("Gửi cho người tạo quiz", async () => {
    if (!reason.value.trim()) {
      message.textContent = "Hãy mô tả vấn đề.";
      return;
    }
    send.disabled = true;
    const { error } = await db.from("question_reports").insert({
      quiz_id: quizId, prompt: item.prompt, reason: reason.value.trim()
    });
    message.textContent = error ? "Chưa gửi được. Hãy thử lại." : "Đã gửi phản hồi.";
    send.disabled = !error;
  });
  details.append(element("summary", "Báo câu hỏi có vấn đề"), reason, send, message);
  card.append(details);
}

async function showReports(card, id) {
  const list = document.createElement("div");
  list.textContent = "Đang tải phản hồi…";
  card.append(list);
  const { data, error } = await db.from("question_reports").select("prompt,reason").eq("quiz_id", id);
  list.textContent = error ? "Chưa tải được phản hồi." : data.length ? "" : "Chưa có phản hồi.";
  for (const report of data || []) list.append(element("p", report.prompt + " — " + report.reason));
}

function addLearningFields(card, q, fallback) {
  if (!studySchema) return;
  for (const [key, label, limit] of [["topic","Chủ đề",100],["explanation","Lời giải ngắn",800]]) {
    const field = element("label", label);
    const input = document.createElement(key === "topic" ? "input" : "textarea");
    input.maxLength = limit;
    input.value = q[key] || (key === "topic" ? fallback : "");
    q[key] = input.value;
    input.oninput = () => q[key] = input.value.trim();
    field.append(input);
    card.append(field);
  }
}

async function previewAssignment() {
  const id = byId("assignmentQuiz").value;
  const area = byId("teacherReview");
  area.replaceChildren();
  if (!id || byId("assignmentQuiz").selectedOptions[0].dataset.subject === "english") return;
  const approved = document.createElement("input");
  approved.type = "checkbox";
  approved.required = true;
  const label = element("label", " Đã kiểm tra câu hỏi, đáp án và lời giải");
  label.prepend(approved);
  approved.disabled = true;
  area.append(label);
  const { data, error } = await db.from("quiz_questions")
    .select(studyColumns("prompt,options,correct_answers,question_type,image_data", "explanation,topic")).eq("quiz_id",id).order("sort_order");
  if (!label.isConnected) return;
  if (error || !data?.length) {
    area.append("Chưa tải được câu hỏi. Hãy chọn lại quiz.");
    return;
  }
  const details = document.createElement("details");
  details.open = true;
  details.append(element("summary", "Duyệt " + data.length + " câu trước khi giao"));
  data.forEach((q,i) => {
    details.append(element("strong", (i+1) + ". " + q.prompt));
    renderQuestionImages(q.image_data, details);
    q.options.forEach(o => details.append(element("div", optionLabel(o))));
    const answers = q.correct_answers.map(v => v === "true" ? "Đúng" : v === "false" ? "Sai" : v);
    details.append(element("p", "Đáp án " + answers.join(", ") + " · " + (q.explanation || "Chưa có lời giải")));
  });
  area.prepend(details);
  approved.disabled = false;
}

async function displayRanking(assignmentId, container) {
  const { data, error } = await db.rpc("quiz_class_ranking", { assignment_key: String(assignmentId) });
  if (error || !data?.length) return;
  const list = element("ol", "");
  for (const row of data) list.append(element("li", (row.mine ? "Bạn" : "Bạn cùng lớp") + " · " + row.points + " điểm"));
  container.append(element("h3", "Xếp hạng ẩn danh của lớp"), list);
}
