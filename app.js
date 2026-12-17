/* Placement Mock Test Portal – Kamaraj College of Engineering & Technology
 * © Dr. R. Arthy, Associate Professor, Department of Information Technology */
(() => {
  "use strict";

  const CFG = window.CONFIG || {};
  const CONFIGURED = CFG.API_URL && !/PASTE_YOUR/i.test(CFG.API_URL);
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const IST = "Asia/Kolkata";

  /* ================================================================ */
  /*  API                                                              */
  /* ================================================================ */
  async function api(payload) {
    if (!CONFIGURED) throw new Error("The site is not connected to the Google Sheet yet (see config.js).");
    let res;
    try {
      // text/plain avoids a CORS pre-flight request, which Apps Script cannot answer.
      res = await fetch(CFG.API_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) });
    } catch (e) {
      throw new Error("Could not reach the server. Check your internet connection and try again.");
    }
    let data;
    try { data = await res.json(); } catch (e) { throw new Error("Unexpected reply from the server. Please try again."); }
    if (!data.ok) throw new Error(data.error || "Something went wrong.");
    return data;
  }

  /* ================================================================ */
  /*  STATE & HELPERS                                                  */
  /* ================================================================ */
  let session = load("mt_session", sessionStorage); // { token, user: {role, id, name, batch} }
  let loginRole = "student";
  let currentTest = null; // student: test summary chosen on dashboard
  let T = null;           // student: running test
  let timerId = null;
  let submitting = false;
  let fTestsCache = [];   // faculty: tests list
  let fMeta = null;       // faculty: question bank metadata
  let R = null;           // faculty: results data for the open test

  function load(key, store = localStorage) { try { return JSON.parse(store.getItem(key)); } catch { return null; } }
  function save(key, val, store = localStorage) { try { store.setItem(key, JSON.stringify(val)); } catch {} }

  function show(view) {
    document.querySelectorAll(".view").forEach((v) => (v.hidden = v.id !== "view-" + view));
    document.body.classList.toggle("testing", view === "test");
    $("toast").hidden = true;
    $("userBox").hidden = !session;
    if (session) {
      $("userName").textContent = session.user.role === "student" ? `${session.user.name} (${session.user.id})` : session.user.name;
      $("userRole").textContent = session.user.role;
    }
    window.scrollTo(0, 0);
  }
  function loading(on, text = "Please wait…") { $("loader").hidden = !on; $("loaderText").textContent = text; }
  let toastTimer;
  function toast(msg, ms = 3800) {
    const t = $("toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
  }
  function confirmBox(title, html, okText = "OK", showCancel = true, danger = true) {
    return new Promise((resolve) => {
      $("modalTitle").textContent = title;
      $("modalBody").innerHTML = html;
      $("modalOk").textContent = okText;
      $("modalOk").className = "btn " + (danger ? "danger" : "primary");
      $("modalCancel").hidden = !showCancel;
      $("modal").hidden = false;
      const done = (v) => { $("modal").hidden = true; $("modalOk").onclick = $("modalCancel").onclick = null; resolve(v); };
      $("modalOk").onclick = () => done(true);
      $("modalCancel").onclick = () => done(false);
    });
  }
  function fmtTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    const p = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${p(m)}:${p(s)}` : `${p(m)}:${p(s)}`;
  }
  function fmtDate(ms) {
    if (!ms) return "—";
    return new Date(ms).toLocaleString("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true });
  }
  function toLocalInput(ms) { return new Date(ms + 330 * 60000).toISOString().slice(0, 16); } // IST for <input type=datetime-local>
  function fact(value, label) { return `<div class="fact"><b>${esc(value)}</b><span>${esc(label)}</span></div>`; }
  const STATUS_LABEL = { open: "Open", upcoming: "Upcoming", closed: "Closed", inactive: "Unpublished", submitted: "Submitted", inprogress: "In progress" };
  function badge(status, label) { return `<span class="badge b-${esc(status)}">${esc(label || STATUS_LABEL[status] || status)}</span>`; }
  function pctClass(p) { return p < 40 ? "low" : p < 70 ? "mid" : "high"; }
  function handleAuthError(err) {
    if (/session has expired|not allowed/i.test(err.message)) { logout(true); return true; }
    return false;
  }

  /* ================================================================ */
  /*  LOGIN                                                            */
  /* ================================================================ */
  document.querySelectorAll(".tab").forEach((tab) => tab.addEventListener("click", () => setLoginRole(tab.dataset.role)));
  function setLoginRole(role) {
    loginRole = role;
    document.querySelectorAll(".tab").forEach((t) => { const on = t.dataset.role === role; t.classList.toggle("active", on); t.setAttribute("aria-selected", on); });
    const fac = role === "faculty";
    $("loginHeading").textContent = fac ? "Faculty login" : "Student login";
    $("loginHint").textContent = fac ? "Schedule tests and view results and analysis." : "Use the roll number and password given by your faculty.";
    $("idLabel").textContent = fac ? "Faculty ID" : "Roll number";
    $("loginId").placeholder = fac ? "e.g. FAC001" : "e.g. 22IT001";
    $("loginError").textContent = "";
  }
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("loginError").textContent = "";
    $("loginBtn").disabled = true;
    loading(true, "Logging in…");
    try {
      const d = await api({ action: "login", role: loginRole, id: $("loginId").value, password: $("password").value });
      session = { token: d.token, user: d.user };
      save("mt_session", session, sessionStorage);
      $("password").value = "";
      if (d.user.role === "faculty") await fDashboard(); else await sDashboard();
    } catch (err) {
      $("loginError").textContent = err.message;
    } finally { loading(false); $("loginBtn").disabled = false; }
  });
  $("logoutBtn").addEventListener("click", () => logout());
  function logout(expired) {
    session = null; T = null; clearInterval(timerId);
    sessionStorage.removeItem("mt_session");
    sessionStorage.removeItem("mt_active");
    show("login");
    if (expired) $("loginError").textContent = "Your session has expired. Please log in again.";
  }

  /* ================================================================ */
  /*  STUDENT – DASHBOARD                                              */
  /* ================================================================ */
  async function sDashboard() {
    loading(true, "Loading your tests…");
    try {
      const d = await api({ action: "listTests", token: session.token });
      renderStudentTests(d.tests);
    } catch (err) {
      if (!handleAuthError(err)) { toast(err.message); renderStudentTests([]); }
    } finally { loading(false); }
  }
  $("sRefresh").addEventListener("click", sDashboard);

  function renderStudentTests(tests) {
    const u = session.user;
    $("welcomeText").textContent = `Welcome, ${u.name}${u.batch ? " · " + u.batch : ""}`;
    $("testList").innerHTML = tests.length ? tests.map((t, i) => {
      let action = "";
      if (t.status === "open") action = `<button class="btn primary" data-i="${i}">Take test</button>`;
      else if (t.status === "inprogress") action = `<button class="btn primary" data-i="${i}">Resume test</button>`;
      else if (t.status === "upcoming") action = `<button class="btn ghost" disabled>Opens ${esc(fmtDate(t.startMs))}</button>`;
      else if (t.status === "submitted") action = t.score ? `<p style="margin:.4rem 0 0"><b>Your score:</b> ${esc(t.score)}</p>` : `<p class="muted" style="margin:.4rem 0 0">Your answers have been submitted.</p>`;
      else action = `<button class="btn ghost" disabled>Closed</button>`;
      return `<div class="card test-card">
          <div>${badge(t.status)}</div>
          <h3>${esc(t.title)}</h3>
          ${t.description ? `<p class="muted" style="margin:0">${esc(t.description)}</p>` : ""}
          <div class="meta"><span>⏱ ${esc(t.durationMin)} min</span><span>📝 ${esc(t.questionCount)} questions</span>
            ${t.negativeMark ? `<span>➖ ${esc(t.negativeMark)} per wrong answer</span>` : ""}</div>
          <div class="when muted">${esc(fmtDate(t.startMs))} – ${esc(fmtDate(t.endMs))}</div>
          ${action}
        </div>`;
    }).join("") : `<div class="card empty">No tests are scheduled for you right now.</div>`;
    $("testList").querySelectorAll("button[data-i]").forEach((b) => b.addEventListener("click", () => {
      const t = tests[+b.dataset.i];
      if (t.status === "inprogress") { currentTest = t; beginTest(true); } else openInstructions(t);
    }));
    show("s-dashboard");
  }

  /* ================================================================ */
  /*  STUDENT – INSTRUCTIONS                                           */
  /* ================================================================ */
  function openInstructions(t) {
    currentTest = t;
    $("instTitle").textContent = t.title;
    $("instDesc").textContent = t.description || "";
    $("instFacts").innerHTML = fact(t.questionCount, "Questions") + fact(t.durationMin + " min", "Duration") +
      fact(t.negativeMark ? "−" + t.negativeMark : "None", "Negative marking") + fact(fmtDate(t.endMs), "Closes at");
    $("violationRule").hidden = !t.maxViolations;
    $("violationRule").innerHTML = `Your test will be <b>submitted automatically after ${esc(t.maxViolations)} violations</b>.`;
    $("agree").checked = false; $("startBtn").disabled = true; $("instError").textContent = "";
    show("s-instructions");
  }
  $("agree").addEventListener("change", (e) => ($("startBtn").disabled = !e.target.checked));
  $("instBack").addEventListener("click", sDashboard);
  $("startBtn").addEventListener("click", () => beginTest(false));

  /* ================================================================ */
  /*  STUDENT – FULL SCREEN                                            */
  /* ================================================================ */
  const root = document.documentElement;
  const fsSupported = !!(root.requestFullscreen || root.webkitRequestFullscreen);
  const isFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  function enterFs() {
    try {
      const fn = root.requestFullscreen || root.webkitRequestFullscreen;
      const p = fn && fn.call(root, { navigationUI: "hide" });
      if (p && p.catch) p.catch(() => {});
    } catch {}
  }
  function exitFs() {
    try { if (isFs()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); } catch {}
  }
  function showGuard(isViolation) {
    if (!fsSupported) return;
    $("fsTitle").textContent = isViolation ? "You left full-screen mode" : "Continue in full screen";
    $("fsText").innerHTML = isViolation
      ? `This has been recorded as a violation (${T.violations}${T.test.maxViolations ? " of " + T.test.maxViolations : ""}). Return to full screen to continue your test. The timer is still running.`
      : "Your test is still in progress and the timer is running. Click below to continue in full screen.";
    $("fsGuard").hidden = false;
  }
  $("fsBtn").addEventListener("click", () => { enterFs(); setTimeout(() => { if (isFs() || !fsSupported) $("fsGuard").hidden = true; }, 300); });
  ["fullscreenchange", "webkitfullscreenchange"].forEach((ev) => document.addEventListener(ev, () => {
    if (!T || submitting) return;
    if (isFs()) { $("fsGuard").hidden = true; return; }
    recordViolation("fs");
    if (T && !submitting) showGuard(true);
  }));
  document.addEventListener("visibilitychange", () => { if (document.hidden && T && !submitting) recordViolation("tab"); });

  function recordViolation(kind) {
    if (kind === "fs") T.fsExits++; else T.tabSwitches++;
    const now = Date.now();
    if (now - (T.lastViolationAt || 0) > 2000) { T.violations++; } // leaving full screen by switching tabs counts once
    T.lastViolationAt = now;
    saveProgress();
    renderViolationInfo();
    const max = T.test.maxViolations;
    if (max && T.violations >= max) { submitTest("violations"); return; }
    if (kind === "tab") toast(`Warning: switching tabs or windows is recorded (${T.violations}${max ? " of " + max : ""}).`, 5000);
  }
  function renderViolationInfo() {
    $("violationInfo").textContent = T.violations ? `Violations recorded: ${T.violations}${T.test.maxViolations ? " of " + T.test.maxViolations : ""}` : "";
  }
  // Block copying, pasting, right-click and common shortcuts during the test.
  ["copy", "cut", "paste", "contextmenu", "dragstart"].forEach((ev) => document.addEventListener(ev, (e) => { if (T) e.preventDefault(); }));
  document.addEventListener("keydown", (e) => {
    if (!T) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && ["c", "v", "x", "a", "p", "s", "u"].includes(k)) e.preventDefault();
    if (k === "f12" || ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(k))) e.preventDefault();
  });
  window.addEventListener("beforeunload", (e) => { if (T && !submitting) { e.preventDefault(); e.returnValue = ""; } });

  /* ================================================================ */
  /*  STUDENT – TEST                                                   */
  /* ================================================================ */
  function progressKey() { return `mt_progress_${session.user.id}_${T.test.testId}`; }
  function saveProgress() {
    if (!T) return;
    save(progressKey(), { answers: T.answers, marked: T.marked, visited: T.visited, idx: T.idx,
      tabSwitches: T.tabSwitches, fsExits: T.fsExits, violations: T.violations });
  }

  async function beginTest(resume) {
    enterFs(); // must happen directly inside a click; harmlessly ignored on page reload
    loading(true, "Loading questions…");
    try {
      const d = await api({ action: "getTest", token: session.token, testId: currentTest.testId });
      T = { test: d.test, questions: d.questions, endAt: Date.now() + d.test.remainingSeconds * 1000,
            idx: 0, answers: {}, marked: {}, visited: {}, tabSwitches: 0, fsExits: 0, violations: 0, lastViolationAt: 0 };
      const saved = load(progressKey());
      if (saved) Object.assign(T, saved);
      if (T.idx >= T.questions.length) T.idx = 0;
      T.sections = [];
      T.questions.forEach((q, i) => {
        let s = T.sections.find((x) => x.topic === q.topic);
        if (!s) { s = { topic: q.topic, from: i, idxs: [] }; T.sections.push(s); }
        s.idxs.push(i);
      });
      save("mt_active", { testId: d.test.testId }, sessionStorage);
      $("testTitle").textContent = d.test.title;
      $("testMeta").textContent = `${session.user.name} (${session.user.id}) · ${d.questions.length} questions`;
      show("test");
      renderQuestion();
      renderViolationInfo();
      startTimer();
      if (fsSupported && !isFs()) showGuard(false);
    } catch (err) {
      exitFs();
      if (handleAuthError(err)) return;
      $("instError").textContent = err.message;
      toast(err.message);
      if (/already submitted|closed|not available/i.test(err.message)) { sessionStorage.removeItem("mt_active"); sDashboard(); }
    } finally { loading(false); }
  }

  function renderQuestionText(text) {
    const i = text.indexOf("\n\n");
    if (i === -1) return `<p>${esc(text)}</p>`;
    return `<p>${esc(text.slice(0, i))}</p><pre class="code">${esc(text.slice(i + 2))}</pre>`;
  }

  function renderQuestion() {
    const q = T.questions[T.idx];
    T.visited[q.qid] = true;
    $("qNum").textContent = `Question ${T.idx + 1} of ${T.questions.length}`;
    $("qTopic").textContent = q.topic || "";
    $("qMarks").textContent = `${q.marks} mark${q.marks == 1 ? "" : "s"}`;
    $("qText").innerHTML = renderQuestionText(q.question);
    const chosen = T.answers[q.qid];
    $("qOptions").innerHTML = q.options.map((o) => `
      <label class="option ${chosen === o.key ? "selected" : ""}">
        <input type="radio" name="opt" value="${esc(o.key)}" ${chosen === o.key ? "checked" : ""}>
        <span class="key">${esc(o.key)}.</span><span class="txt">${esc(o.text)}</span>
      </label>`).join("");
    $("qOptions").querySelectorAll("input").forEach((inp) =>
      inp.addEventListener("change", () => { T.answers[q.qid] = inp.value; saveProgress(); renderQuestion(); }));
    $("prevBtn").disabled = T.idx === 0;
    $("nextBtn").textContent = T.idx === T.questions.length - 1 ? "Save" : "Save & next →";
    $("markBtn").textContent = T.marked[q.qid] ? "Unmark review" : "Mark for review";
    renderSections();
    renderPalette();
    saveProgress();
  }

  function renderSections() {
    $("sections").innerHTML = T.sections.map((s, i) => {
      const done = s.idxs.filter((j) => T.answers[T.questions[j].qid]).length;
      const active = s.idxs.includes(T.idx);
      return `<button class="sec ${active ? "active" : ""}" data-s="${i}">${esc(s.topic)}<small>${done}/${s.idxs.length}</small></button>`;
    }).join("");
    $("sections").querySelectorAll(".sec").forEach((b) => b.addEventListener("click", () => { T.idx = T.sections[+b.dataset.s].from; renderQuestion(); }));
    const act = $("sections").querySelector(".sec.active");
    if (act) act.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function renderPalette() {
    $("palette").innerHTML = T.sections.map((s) => `
      <div class="pal-group">${esc(s.topic)}</div>
      <div class="pal-grid">${s.idxs.map((i) => {
        const q = T.questions[i];
        let cls = "pal";
        if (T.marked[q.qid]) cls += " marked";
        else if (T.answers[q.qid]) cls += " answered";
        else if (T.visited[q.qid]) cls += " visited";
        if (i === T.idx) cls += " current";
        return `<button class="${cls}" data-i="${i}" aria-label="Question ${i + 1}">${i + 1}</button>`;
      }).join("")}</div>`).join("");
    $("palette").querySelectorAll(".pal").forEach((b) => b.addEventListener("click", () => { T.idx = +b.dataset.i; renderQuestion(); }));
    const cur = $("palette").querySelector(".pal.current");
    if (cur) { const box = $("palette"); const top = cur.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - 40) box.scrollTop = top - 60; }
    const c = counts();
    $("counts").innerHTML = `Answered: <b>${c.answered}</b> · Not answered: <b>${c.unanswered}</b> · Marked: <b>${c.marked}</b>`;
  }
  function counts() {
    const answered = T.questions.filter((q) => T.answers[q.qid]).length;
    return { answered, unanswered: T.questions.length - answered, marked: T.questions.filter((q) => T.marked[q.qid]).length };
  }

  $("prevBtn").addEventListener("click", () => { if (T.idx > 0) { T.idx--; renderQuestion(); } });
  $("nextBtn").addEventListener("click", () => {
    if (T.idx < T.questions.length - 1) { T.idx++; renderQuestion(); } else toast("Answer saved. Click “Submit test” when you are done.");
  });
  $("clearBtn").addEventListener("click", () => { delete T.answers[T.questions[T.idx].qid]; renderQuestion(); });
  $("markBtn").addEventListener("click", () => {
    const id = T.questions[T.idx].qid;
    if (T.marked[id]) delete T.marked[id]; else T.marked[id] = true;
    if (T.marked[id] && T.idx < T.questions.length - 1) T.idx++;
    renderQuestion();
  });

  function startTimer() {
    clearInterval(timerId);
    const warnAt = [600, 300, 60].filter((s) => (T.endAt - Date.now()) / 1000 > s);
    const tick = () => {
      if (!T) return clearInterval(timerId);
      const left = (T.endAt - Date.now()) / 1000;
      $("timer").textContent = fmtTime(left);
      $("timer").classList.toggle("low", left <= 300);
      if (warnAt.length && left <= warnAt[0]) { const s = warnAt.shift(); toast(s >= 120 ? `${s / 60} minutes left!` : "1 minute left!"); }
      if (left <= 0) { clearInterval(timerId); submitTest("time"); }
    };
    tick();
    timerId = setInterval(tick, 1000);
  }

  $("submitBtn").addEventListener("click", async () => {
    const c = counts();
    const ok = await confirmBox("Submit test?",
      `<p>Answered: <b>${c.answered}</b><br>Not answered: <b>${c.unanswered}</b><br>Marked for review: <b>${c.marked}</b></p>
       <p class="muted">You cannot change your answers after submitting.</p>`, "Submit");
    if (ok) submitTest("manual");
  });

  async function submitTest(reason) {
    if (submitting || !T) return;
    submitting = true;
    clearInterval(timerId);
    $("fsGuard").hidden = true; $("modal").hidden = true;
    const msg = { time: "Time is up. Submitting your answers…", violations: "Violation limit reached. Submitting your answers…" }[reason] || "Submitting…";
    loading(true, msg);
    const title = T.test.title;
    try {
      const d = await api({ action: "submit", token: session.token, testId: T.test.testId, answers: T.answers, reason,
        tabSwitches: T.tabSwitches, fullscreenExits: T.fsExits, violations: T.violations });
      finishTest();
      renderDone(title, reason, d.result);
    } catch (err) {
      if (/already submitted/i.test(err.message)) {
        finishTest();
        renderDone(title, reason, null);
      } else if (!handleAuthError(err)) {
        loading(false);
        await confirmBox("Could not submit", `<p>${esc(err.message)}</p><p>Your answers are saved on this device. Click Retry.</p>`, "Retry", false, false);
        submitting = false;
        return submitTest(reason);
      }
    } finally { submitting = false; loading(false); }
  }
  function finishTest() {
    try { localStorage.removeItem(progressKey()); } catch {}
    sessionStorage.removeItem("mt_active");
    T = null;
    exitFs();
  }

  function renderDone(title, reason, r) {
    const why = { time: " The time limit was reached, so it was submitted automatically.", violations: " It was submitted automatically because the violation limit was reached." }[reason] || "";
    $("doneText").textContent = `Your answers for “${title}” have been recorded.${why}`;
    $("doneScore").hidden = !r;
    if (r) {
      $("doneFacts").innerHTML = fact(`${r.score} / ${r.maxScore}`, "Score") + fact(r.percentage + "%", "Percentage") +
        fact(r.correct, "Correct") + fact(r.wrong, "Wrong") + fact(r.unanswered, "Not answered");
      $("doneTopics").innerHTML = `<tr><th>Section</th><th class="num">Questions</th><th class="num">Correct</th><th class="num">Wrong</th><th class="num">Not answered</th></tr>` +
        r.topics.map((t) => `<tr><td>${esc(t.topic)}</td><td class="num">${t.total}</td><td class="num">${t.correct}</td><td class="num">${t.wrong}</td><td class="num">${t.skipped}</td></tr>`).join("");
    }
    show("s-done");
  }
  $("doneBack").addEventListener("click", sDashboard);

  /* ================================================================ */
  /*  FACULTY – DASHBOARD                                              */
  /* ================================================================ */
  async function fDashboard() {
    loading(true, "Loading tests…");
    try {
      const d = await api({ action: "fTests", token: session.token });
      fTestsCache = d.tests;
      renderFTests();
    } catch (err) { if (!handleAuthError(err)) { toast(err.message); renderFTests(); } }
    finally { loading(false); }
  }
  $("fRefresh").addEventListener("click", fDashboard);

  function renderFTests() {
    const tests = fTestsCache;
    $("fTestTable").innerHTML = tests.length ? `<tr><th>Test</th><th>Schedule</th><th class="num">Duration</th><th class="num">Questions</th>
        <th>Batch</th><th>Status</th><th class="num">Submitted</th><th></th></tr>` +
      tests.map((t, i) => `<tr>
        <td><b>${esc(t.title)}</b><br><span class="muted small-text">${esc(t.testId)}${t.createdBy ? " · " + esc(t.createdBy) : ""}</span></td>
        <td class="small-text">${esc(fmtDate(t.startMs))}<br>to ${esc(fmtDate(t.endMs))}</td>
        <td class="num">${esc(t.durationMin)} min</td>
        <td class="num">${esc(t.questionCount)}</td>
        <td>${esc(t.batch || "All")}</td>
        <td>${badge(t.status)}</td>
        <td class="num"><b>${t.submitted}</b> / ${t.eligible}${t.inProgress ? `<br><span class="muted small-text">${t.inProgress} in progress</span>` : ""}</td>
        <td class="acts"><button class="btn primary small" data-a="res" data-i="${i}">Results</button><button class="btn ghost small" data-a="edit" data-i="${i}">Edit</button><button class="btn ghost small" data-a="copy" data-i="${i}">Duplicate</button></td>
      </tr>`).join("")
      : `<tr><td class="empty">No tests yet. Click “Schedule new test” to create one.</td></tr>`;
    $("fTestTable").querySelectorAll("button[data-a]").forEach((b) => b.addEventListener("click", () => {
      const t = tests[+b.dataset.i];
      if (b.dataset.a === "res") openResults(t.testId);
      else openForm(t, b.dataset.a === "copy");
    }));
    show("f-dashboard");
  }
  $("fNewTest").addEventListener("click", () => openForm(null));

  /* ================================================================ */
  /*  FACULTY – SCHEDULE FORM                                          */
  /* ================================================================ */
  const LEVELS = ["Easy", "Medium", "Difficult"];
  let editingId = null;

  function parsePattern(str) {
    return String(str || "").split(/[;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
      const i = s.lastIndexOf(":");
      const [topic, diff] = (i === -1 ? s : s.slice(0, i)).split("|").map((x) => (x || "").trim());
      return { topic, difficulty: diff || "", count: parseInt(s.slice(i + 1), 10) || 0 };
    }).filter((p) => p.topic && p.count > 0);
  }

  async function openForm(t, duplicate) {
    if (!fMeta) {
      loading(true, "Loading question bank…");
      try { fMeta = await api({ action: "fMeta", token: session.token }); }
      catch (err) { loading(false); if (!handleAuthError(err)) toast(err.message); return; }
      loading(false);
    }
    editingId = t && !duplicate ? t.testId : null;
    $("formTitle").textContent = editingId ? "Edit test" : duplicate ? "Duplicate test" : "Schedule a test";
    $("formError").textContent = "";
    const banks = Object.keys(fMeta.banks);
    const defBank = banks.find((b) => b !== "All") || "All";
    $("tfBank").innerHTML = banks.map((b) => `<option value="${esc(b)}">${b === "All" ? "All banks" : esc(b)}</option>`).join("");
    const startDefault = Math.ceil(Date.now() / 3600000) * 3600000;
    $("tfTitle").value = t ? (duplicate ? t.title + " (copy)" : t.title) : "";
    $("tfDesc").value = t ? t.description || "" : "";
    $("tfStart").value = toLocalInput(t && !duplicate ? t.startMs : startDefault);
    $("tfEnd").value = toLocalInput(t && !duplicate ? t.endMs : startDefault + 3 * 3600000);
    $("tfDuration").value = t ? t.durationMin : 90;
    $("tfBank").value = t && banks.includes(t.bank) ? t.bank : defBank;
    $("tfNeg").value = t ? t.negativeMark : 0;
    $("tfPass").value = t ? t.passPercent : 50;
    $("tfViol").value = t ? t.maxViolations : 0;
    $("tfShuffle").checked = t ? t.shuffle : true;
    $("tfShowScore").checked = t ? t.showScore : false;
    $("tfActive").checked = t ? t.active : true;
    const chosen = t && t.batch ? t.batch.split(",").map((b) => b.trim().toUpperCase()) : [];
    $("tfBatches").innerHTML = fMeta.batches.length
      ? fMeta.batches.map((b) => `<label class="chip"><input type="checkbox" value="${esc(b)}" ${chosen.includes(b.toUpperCase()) ? "checked" : ""}> ${esc(b)}</label>`).join("")
      : `<span class="muted small-text">No batches found in the Students sheet.</span>`;
    renderPatternTable(t ? parsePattern(t.pattern) : null);
    show("f-form");
  }
  $("tfBank").addEventListener("change", () => renderPatternTable(readPattern()));

  /** pattern: array of {topic, difficulty, count}, or null = take every question in the bank */
  function renderPatternTable(pattern) {
    const bank = fMeta.banks[$("tfBank").value] || {};
    const topics = Object.keys(bank);
    if (pattern) pattern.forEach((p) => { if (!topics.some((t) => t.toLowerCase() === p.topic.toLowerCase())) topics.push(p.topic); });
    const val = (topic, level) => {
      if (!pattern) return level === "Any" ? 0 : (bank[topic] ? bank[topic][level] : 0);
      const p = pattern.find((x) => x.topic.toLowerCase() === topic.toLowerCase() && (x.difficulty || "Any") === level);
      return p ? p.count : 0;
    };
    $("tfPattern").innerHTML = `<thead><tr><th>Section</th>${LEVELS.map((l) => `<th class="num">${l}</th>`).join("")}<th class="num">Any level</th><th class="num">Total</th></tr></thead>
      <tbody>${topics.map((topic) => {
        const a = bank[topic] || { total: 0, Easy: 0, Medium: 0, Difficult: 0 };
        return `<tr data-topic="${esc(topic)}"><td><b>${esc(topic)}</b><span class="avail">${a.total} in bank</span></td>
          ${LEVELS.map((l) => `<td class="num"><input type="number" min="0" max="${a[l]}" data-level="${l}" value="${val(topic, l)}"><span class="avail">of ${a[l]}</span></td>`).join("")}
          <td class="num"><input type="number" min="0" max="${a.total}" data-level="Any" value="${val(topic, "Any")}"><span class="avail">of ${a.total}</span></td>
          <td class="num rowtotal"></td></tr>`;
      }).join("") || `<tr><td colspan="6" class="empty">This question bank is empty. Add questions in the Questions sheet.</td></tr>`}</tbody>
      <tfoot><tr><td>Total questions</td><td colspan="4"></td><td class="num" id="patTotal"></td></tr></tfoot>`;
    $("tfPattern").querySelectorAll("input").forEach((i) => i.addEventListener("input", updatePatternTotals));
    updatePatternTotals();
  }
  function updatePatternTotals() {
    let total = 0;
    $("tfPattern").querySelectorAll("tbody tr[data-topic]").forEach((tr) => {
      const s = [...tr.querySelectorAll("input")].reduce((a, i) => a + (parseInt(i.value, 10) || 0), 0);
      tr.querySelector(".rowtotal").textContent = s; total += s;
    });
    $("patTotal").textContent = total;
  }
  function readPattern() {
    const out = [];
    $("tfPattern").querySelectorAll("tbody tr[data-topic]").forEach((tr) => {
      tr.querySelectorAll("input").forEach((i) => {
        const n = parseInt(i.value, 10) || 0;
        if (n > 0) out.push({ topic: tr.dataset.topic, difficulty: i.dataset.level === "Any" ? "" : i.dataset.level, count: n });
      });
    });
    return out;
  }
  function validatePattern(pattern) {
    const bank = fMeta.banks[$("tfBank").value] || {};
    for (const p of pattern) {
      const a = bank[p.topic];
      if (!a) return `“${p.topic}” has no questions in this bank.`;
      if (p.difficulty && p.count > a[p.difficulty]) return `${p.topic}: only ${a[p.difficulty]} ${p.difficulty} questions are available.`;
    }
    const byTopic = {};
    pattern.forEach((p) => (byTopic[p.topic] = (byTopic[p.topic] || 0) + p.count));
    for (const topic in byTopic) if (byTopic[topic] > bank[topic].total) return `${topic}: you asked for ${byTopic[topic]} questions but the bank has only ${bank[topic].total}.`;
    if (!pattern.length) return "Enter how many questions to include from at least one section.";
    return "";
  }

  $("formCancel").addEventListener("click", fDashboard);
  $("testForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    $("formError").textContent = "";
    const pattern = readPattern();
    const problem = validatePattern(pattern);
    if (problem) { $("formError").textContent = problem; return; }
    if ($("tfEnd").value <= $("tfStart").value) { $("formError").textContent = "End time must be after the start time."; return; }
    const test = {
      testId: editingId, title: $("tfTitle").value, description: $("tfDesc").value,
      startTime: $("tfStart").value, endTime: $("tfEnd").value, durationMin: $("tfDuration").value, bank: $("tfBank").value,
      batch: [...$("tfBatches").querySelectorAll("input:checked")].map((i) => i.value).join(", "),
      pattern: pattern.map((p) => p.topic + (p.difficulty ? "|" + p.difficulty : "") + ":" + p.count).join("; "),
      negativeMark: $("tfNeg").value, passPercent: $("tfPass").value, maxViolations: $("tfViol").value,
      shuffle: $("tfShuffle").checked, showScore: $("tfShowScore").checked, active: $("tfActive").checked,
    };
    $("formSave").disabled = true;
    loading(true, "Saving…");
    try {
      await api({ action: "fSaveTest", token: session.token, test });
      toast(editingId ? "Test updated." : "Test scheduled.");
      await fDashboard();
    } catch (err) { if (!handleAuthError(err)) $("formError").textContent = err.message; }
    finally { loading(false); $("formSave").disabled = false; }
  });

  /* ================================================================ */
  /*  FACULTY – RESULTS & ANALYSIS                                     */
  /* ================================================================ */
  async function openResults(testId) {
    loading(true, "Loading results…");
    try {
      const d = await api({ action: "fResults", token: session.token, testId });
      R = buildAnalysis(d);
      renderResults();
    } catch (err) { if (!handleAuthError(err)) toast(err.message); }
    finally { loading(false); }
  }
  $("rBack").addEventListener("click", fDashboard);
  $("rRefresh").addEventListener("click", () => R && openResults(R.test.testId));
  $("rPrint").addEventListener("click", () => window.print());

  function buildAnalysis(d) {
    const t = d.test;
    const pass = t.passPercent;
    const students = {};
    const key = (r) => String(r).toUpperCase();
    d.eligible.forEach((s) => (students[key(s.rollNo)] = { rollNo: s.rollNo, name: s.name, batch: s.batch, status: "Absent" }));
    d.inProgress.forEach((a) => (students[key(a.rollNo)] = Object.assign(students[key(a.rollNo)] || {}, { rollNo: a.rollNo, name: a.name, batch: a.batch, status: "In progress", startedAt: a.startedAt })));
    d.results.forEach((r) => (students[key(r.rollNo)] = Object.assign(students[key(r.rollNo)] || {}, r, { status: "Submitted", submitStatus: r.status, passed: r.percentage >= pass })));
    const list = Object.values(students);
    const submitted = list.filter((s) => s.status === "Submitted")
      .sort((a, b) => b.score - a.score || (parseFloat(a.timeTakenMin) || 0) - (parseFloat(b.timeTakenMin) || 0));
    submitted.forEach((s, i) => (s.rank = i > 0 && s.score === submitted[i - 1].score ? submitted[i - 1].rank : i + 1));
    const topics = t.topics.length ? t.topics.slice() : [];
    d.questions.forEach((q) => { if (!topics.includes(q.topic)) topics.push(q.topic); });
    return { test: t, list, submitted, topics, questions: d.questions, difficulty: d.difficulty, studentTopic: d.studentTopic, pass };
  }

  function renderResults() {
    const { test: t, list, submitted, topics, questions } = R;
    $("rTitle").textContent = t.title;
    $("rMeta").textContent = `${t.testId} · ${fmtDate(t.startMs)} to ${fmtDate(t.endMs)} · ${t.durationMin} min · ${t.questionCount} questions · Batch: ${t.batch || "All"} · Pass mark ${t.passPercent}%`;

    const pcts = submitted.map((s) => s.percentage);
    const avg = pcts.length ? pcts.reduce((a, b) => a + b, 0) / pcts.length : 0;
    const times = submitted.map((s) => parseFloat(s.timeTakenMin)).filter((x) => !isNaN(x));
    const count = (st) => list.filter((s) => s.status === st).length;
    const passed = submitted.filter((s) => s.passed).length;
    $("rSummary").innerHTML = fact(list.length, "Students eligible") + fact(submitted.length, "Submitted") + fact(count("In progress"), "In progress") +
      fact(count("Absent"), "Absent") + fact(pcts.length ? avg.toFixed(1) + "%" : "—", "Average score") +
      fact(pcts.length ? Math.max(...pcts) + "%" : "—", "Highest") + fact(pcts.length ? Math.min(...pcts) + "%" : "—", "Lowest") +
      fact(submitted.length ? Math.round(passed / submitted.length * 100) + "%" : "—", `Pass rate (≥ ${t.passPercent}%)`) +
      fact(times.length ? (times.reduce((a, b) => a + b, 0) / times.length).toFixed(1) + " min" : "—", "Average time");

    // histogram
    const bins = Array(10).fill(0);
    pcts.forEach((p) => bins[Math.min(9, Math.max(0, Math.floor(p / 10)))]++);
    const maxBin = Math.max(1, ...bins);
    $("rHist").innerHTML = pcts.length ? bins.map((n, i) => `<div class="col"><div class="bar" style="height:${(n / maxBin) * 100}%"><span>${n || ""}</span></div><div class="lbl">${i * 10}–${i === 9 ? 100 : i * 10 + 9}</div></div>`).join("")
      : `<p class="muted">No submissions yet.</p>`;

    // topic & difficulty accuracy
    const hbar = (label, c, n) => {
      const p = n ? (c / n) * 100 : 0;
      return `<div class="hbar"><span>${esc(label)}</span><div class="track"><div class="fill ${pctClass(p)}" style="width:${p}%"></div></div><b>${n ? Math.round(p) + "%" : "—"}</b></div>`;
    };
    $("rTopics").innerHTML = questions.length ? topics.map((tp) => {
      const qs = questions.filter((q) => q.topic === tp);
      return hbar(tp, qs.reduce((a, q) => a + q.correct, 0), qs.reduce((a, q) => a + q.seen, 0));
    }).join("") : `<p class="muted">No submissions yet.</p>`;
    $("rDiff").innerHTML = R.difficulty.length ? R.difficulty.map((d) => hbar(d.difficulty, d.correct, d.seen)).join("") : `<p class="muted">No submissions yet.</p>`;

    // top performers
    $("rTop").innerHTML = submitted.length ? `<tr><th class="num">Rank</th><th>Student</th><th class="num">Score</th><th class="num">Time</th></tr>` +
      submitted.slice(0, 5).map((s) => `<tr><td class="num">${s.rank}</td><td>${esc(s.name)}<br><span class="muted small-text">${esc(s.rollNo)} · ${esc(s.batch)}</span></td>
        <td class="num">${s.score} / ${s.maxScore}<br><span class="muted small-text">${s.percentage}%</span></td><td class="num">${esc(s.timeTakenMin)} min</td></tr>`).join("")
      : `<tr><td class="muted">No submissions yet.</td></tr>`;

    const batches = [...new Set(list.map((s) => s.batch).filter(Boolean))].sort();
    $("sBatch").innerHTML = `<option value="">All batches</option>` + batches.map((b) => `<option>${esc(b)}</option>`).join("");
    renderQuestionTable();
    renderStudentTable();
    show("f-results");
  }

  function renderQuestionTable() {
    const qs = R.questions.map((q) => Object.assign({ acc: q.seen ? (q.correct / q.seen) * 100 : 0 }, q));
    const mode = $("qFilter").value;
    if (mode === "hard") qs.sort((a, b) => a.acc - b.acc);
    else if (mode === "easy") qs.sort((a, b) => b.acc - a.acc);
    else qs.sort((a, b) => a.qid.localeCompare(b.qid, undefined, { numeric: true }));
    const showAll = $("qAll").checked;
    const shown = showAll ? qs : qs.slice(0, 15);
    $("qMore").textContent = qs.length > 15 && !showAll ? `Showing 15 of ${qs.length} questions.` : "";
    $("rQuestions").innerHTML = qs.length ? `<tr><th>QID</th><th>Section</th><th>Level</th><th>Question</th><th>Key</th><th class="num">Attempted by</th><th class="num">Correct</th><th>Options chosen</th></tr>` +
      shown.map((q) => `<tr><td>${esc(q.qid)}</td><td>${esc(q.topic)}</td><td>${badge(q.difficulty, q.difficulty)}</td>
        <td class="qtext" title="${esc(q.question)}">${esc(shortQ(q.question))}</td><td><b>${esc(q.answer)}</b></td>
        <td class="num">${q.seen}</td><td class="num"><span class="acc ${pctClass(q.acc)}">${Math.round(q.acc)}%</span></td>
        <td class="choice-dist">${["A", "B", "C", "D"].map((k) => `<span class="${k === q.answer ? "ok" : ""}">${k}: ${q.choices[k] || 0}</span>`).join(" · ")} · Skipped: ${q.skipped}</td></tr>`).join("")
      : `<tr><td class="muted">No submissions yet.</td></tr>`;
  }
  function shortQ(t) { const one = t.replace(/\s+/g, " ").trim(); return one.length > 110 ? one.slice(0, 110) + "…" : one; }
  $("qFilter").addEventListener("change", renderQuestionTable);
  $("qAll").addEventListener("change", renderQuestionTable);

  function filteredStudents() {
    const q = $("sSearch").value.trim().toLowerCase(), b = $("sBatch").value, st = $("sStatus").value;
    return R.list.filter((s) => (!q || (s.name || "").toLowerCase().includes(q) || (s.rollNo || "").toLowerCase().includes(q))
      && (!b || s.batch === b)
      && (!st || (st === "Pass" ? s.passed === true : st === "Fail" ? s.status === "Submitted" && !s.passed : s.status === st)))
      .sort((a, b) => (a.rank || 1e9) - (b.rank || 1e9) || String(a.rollNo).localeCompare(String(b.rollNo)));
  }
  function topicCell(s, tp) {
    const x = (R.studentTopic[String(s.rollNo).toUpperCase()] || {})[tp];
    return x ? `${x.correct}/${x.total}` : "";
  }
  function renderStudentTable() {
    const rows = filteredStudents();
    $("rStudents").innerHTML = `<tr><th class="num">Rank</th><th>Roll no</th><th>Name</th><th>Batch</th><th>Status</th><th class="num">Score</th><th class="num">%</th>
      ${R.topics.map((tp) => `<th class="num">${esc(tp)}</th>`).join("")}<th class="num">Time</th><th class="num">Violations</th><th>Result</th></tr>` +
      (rows.length ? rows.map((s) => {
        const sub = s.status === "Submitted";
        return `<tr><td class="num">${s.rank || ""}</td><td>${esc(s.rollNo)}</td><td>${esc(s.name)}</td><td>${esc(s.batch)}</td>
          <td>${badge(sub ? "submitted" : s.status === "In progress" ? "inprogress" : "absent", sub && s.submitStatus !== "Submitted" ? s.submitStatus : s.status)}</td>
          <td class="num">${sub ? `${s.score} / ${s.maxScore}` : ""}</td><td class="num">${sub ? s.percentage : ""}</td>
          ${R.topics.map((tp) => `<td class="num">${topicCell(s, tp)}</td>`).join("")}
          <td class="num">${sub ? esc(s.timeTakenMin) + " min" : ""}</td>
          <td class="num" title="Tab switches: ${s.tabSwitches || 0}, full-screen exits: ${s.fullscreenExits || 0}">${sub ? s.violations : ""}</td>
          <td>${sub ? badge(s.passed ? "pass" : "fail", s.passed ? "Pass" : "Fail") : ""}</td></tr>`;
      }).join("") : `<tr><td colspan="${11 + R.topics.length}" class="muted">No students match these filters.</td></tr>`);
  }
  ["sSearch", "sBatch", "sStatus"].forEach((id) => $(id).addEventListener("input", renderStudentTable));

  $("rExport").addEventListener("click", () => {
    if (!R) return;
    const head = ["Rank", "Roll No", "Name", "Batch", "Status", "Score", "Max Score", "Percentage", "Result", "Correct", "Wrong", "Unanswered",
      ...R.topics.map((t) => t + " (correct/total)"), "Time Taken (min)", "Tab Switches", "Full-screen Exits", "Violations", "Submitted At"];
    const lines = [head];
    filteredStudents().forEach((s) => {
      const sub = s.status === "Submitted";
      lines.push([s.rank || "", s.rollNo, s.name, s.batch, sub ? s.submitStatus : s.status, sub ? s.score : "", sub ? s.maxScore : "",
        sub ? s.percentage : "", sub ? (s.passed ? "Pass" : "Fail") : "", sub ? s.correct : "", sub ? s.wrong : "", sub ? s.unanswered : "",
        ...R.topics.map((t) => { const c = topicCell(s, t); return c ? "\u200B" + c : ""; }),
        sub ? s.timeTakenMin : "", sub ? s.tabSwitches : "", sub ? s.fullscreenExits : "", sub ? s.violations : "", sub ? s.submittedAt : ""]);
    });
    const csv = "\uFEFF" + lines.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${R.test.title.replace(/[^\w\- ]+/g, "").trim() || "results"} - results.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  });

  /* ================================================================ */
  /*  BOOT                                                             */
  /* ================================================================ */
  if (CFG.SITE_TITLE) $("siteTitle").textContent = CFG.SITE_TITLE;
  $("year").textContent = new Date().getFullYear();
  $("configBanner").hidden = CONFIGURED;
  if (!session) show("login");
  else if (session.user.role === "faculty") fDashboard();
  else {
    const active = load("mt_active", sessionStorage);
    if (active) { currentTest = { testId: active.testId }; beginTest(true); } // resume after a refresh
    else sDashboard();
  }
})();
