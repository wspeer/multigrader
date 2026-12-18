/* MultiGrader — user interface. */
(function () {
  "use strict";
  const L = MGLayout, S = MGScanner, St = MGStore;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const main = $("#main");
  const uiState = {}; // per-test view state that shouldn't be saved
  const ui = (t) => uiState[t.id] || (uiState[t.id] = {});
  const ttl = (t) => (t.title && t.title.trim()) || "Untitled test";
  // Question numbers as printed (a test may start at, say, 19, or follow its
  // file's numbers: 1–10, 15, 18).
  const qnum = (t, i) => L.questionNumber(t, i);
  // Printed numbers of questions a..b (from 0) as ranges: "1–10", "15, 18".
  const qlist = (t, a, b) => {
    const out = [];
    for (let i = a; i <= b; i++) {
      const n = qnum(t, i), last = out[out.length - 1];
      if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]);
    }
    return out.map(([x, y]) => (x === y ? `${x}` : `${x}–${y}`)).join(", ");
  };
  const qspan = (t, r) => qlist(t, r.start, r.end);
  // Typed question numbers (as printed) → positions from 1; unknown ones dropped.
  const qpos = (t, n) => L.questionPos(t, n, L.questionChoices(t).length);
  // Anonymous usage counts (GoatCounter, no cookies): a fixed event name
  // only, never names, titles, scores, codes or file contents. Not counted
  // on localhost, and nothing breaks if the counter is blocked.
  function track(name) {
    try { const gc = window.goatcounter; if (gc && gc.count) gc.count({ path: name, title: name, event: true }); } catch (e) { /* ignore */ }
  }
  // "Hide individual scores" on Results, for showing the page to a class. Kept on
  // this device (until switched off) so a reload doesn't reveal the scores.
  const HIDE_KEY = "multigrader.hideScores";
  const scoresHidden = () => { try { return localStorage.getItem(HIDE_KEY) === "1"; } catch { return false; } };
  const setScoresHidden = (on) => { try { on ? localStorage.setItem(HIDE_KEY, "1") : localStorage.removeItem(HIDE_KEY); } catch {} };

  /* ---------------- small helpers ---------------- */

  function fmtDate(d) {
    if (!d) return "";
    const [y, m, dd] = d.split("-").map(Number);
    if (!y || !m || !dd) return d;
    return new Date(y, m - 1, dd).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }
  const fmtTime = (iso) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const pct = (x) => (isFinite(x) ? Math.round(x) + "%" : "–");
  const fmtPts = (x) => (Math.round(x * 100) / 100).toString();

  /* A course's name with its school year, small and grey, after it. */
  function courseHTML(c) {
    if (!c) return "";
    return `${esc(c.name)}${c.year ? ` <span class="yr">${esc(St.shortYear(c.year))}</span>` : ""}`;
  }
  /* <option>s for a school-year dropdown: blank (no year), this year and
   * any in use, then "Add year…". */
  function yearOptionsHTML(sel) {
    const ys = St.yearOptions();
    if (sel && !ys.includes(sel)) ys.unshift(sel);
    return `<option value="" ${sel ? "" : "selected"}></option>` +
      ys.map((y) => `<option value="${y}" ${y === sel ? "selected" : ""}>${y}</option>`).join("") +
      `<option value="add">Add year…</option>`;
  }
  /* A school-year dropdown: "Add year…" asks for one ("2027-28") and adds it;
   * onPick(year) gets the year chosen. */
  function wireYearSelect(sel, onPick) {
    let prev = sel.value;
    sel.onchange = () => {
      if (sel.value !== "add") { prev = sel.value; if (onPick) onPick(prev); return; }
      const typed = prompt("School year to add (e.g. 2027-2028)");
      const n = (typed || "").trim();
      const y = n ? (/^\d{4}$/.test(n) ? `${n}–${+n + 1}` : St.splitYear(n).year) : "";
      if (!y) {
        if (n) alert(`“${n}” isn't a school year. Try something like 2027-2028.`);
        sel.value = prev;
        return;
      }
      if (![...sel.options].some((o) => o.value === y)) {
        const o = document.createElement("option");
        o.value = o.textContent = y;
        sel.insertBefore(o, sel.querySelector("option[value='add']"));
      }
      sel.value = prev = y;
      if (onPick) onPick(y);
    };
  }

  /* The sections taking a test, for its card: "Period 1, Period 3" when the
   * course has several and only some take it, "all 3 sections" when all do. */
  function sectionsNote(t) {
    const c = St.testCourse(t);
    if (!c) return "";
    const all = St.sectionsOf(c), secs = St.testSections(t);
    if (all.length < 2) return "";
    return secs.length === all.length ? `all ${all.length} sections` : secs.map(St.sectionName).join(", ") || "no sections";
  }
  function testRoster(t) {
    const out = [];
    for (const c of St.testSections(t)) for (const s of St.sortedStudents(c)) out.push({ student: s, cls: c });
    return out;
  }
  function presetName(s) {
    if (s.type === "custom") return "Custom (" + L.sectionChoices(s).join("") + ")";
    const p = L.PRESETS.find((x) => x.id === s.type);
    return p ? p.name : s.type;
  }
  function sectionRanges(t) {
    let start = 0;
    return t.sections.map((s) => {
      const n = Math.max(0, parseInt(s.count, 10) || 0);
      const r = { start, end: start + n - 1, n };
      start += n;
      return r;
    });
  }

  let toastTimer;
  function toast(msg, kind) {
    const el = $("#toast");
    el.className = "toast " + (kind || "");
    el.innerHTML = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), 3500);
  }

  let saveTimer;
  function saveSoon(t) {
    if (t) t.updatedAt = St.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => St.save(), 300);
  }
  window.addEventListener("beforeunload", () => { clearTimeout(saveTimer); St.save(); });

  /* A readable, plain-ASCII file name from a title ("11.2–11.8" → "11.2-11.8",
   * "José" → "Jose"); some browsers refuse download names with other characters. */
  function safeFileName(title) {
    const s = String(title || "")
      .replace(/[‐-―−]/g, "-")
      .normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/[^\x20-\x7e]/g, "")
      .replace(/[\/\\:*?"<>|#%]+/g, " ")
      .replace(/\s+/g, " ").trim();
    return s || "test";
  }

  function download(name, text, type) {
    const a = document.createElement("a");
    // A CSV starts with a byte-order mark so Excel reads accents (José) correctly.
    if (type === "text/csv" && !text.startsWith("\ufeff")) text = "\ufeff" + text;
    a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* Brighten a scanned sheet for printing: paper becomes white, pencil marks
   * stay dark. Returns JPEG bytes (or null if the image can't be read). */
  async function whitenScan(blob) {
    try {
      const bmp = await createImageBitmap(blob);
      const c = document.createElement("canvas");
      c.width = bmp.width; c.height = bmp.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(bmp, 0, 0);
      const d = ctx.getImageData(0, 0, c.width, c.height);
      const hist = new Uint32Array(256);
      for (let i = 0; i < d.data.length; i += 4) hist[d.data[i]]++;
      const total = d.data.length / 4;
      const at = (p) => { let n = 0; for (let v = 0; v < 256; v++) { n += hist[v]; if (n >= total * p) return v; } return 255; };
      // Most of the sheet is paper: its brightness sets "white".
      const white = Math.max(60, at(0.6) * 0.96), black = Math.min(at(0.005), white - 40);
      const lut = new Uint8ClampedArray(256);
      for (let v = 0; v < 256; v++) lut[v] = ((v - black) * 255) / (white - black);
      for (let i = 0; i < d.data.length; i += 4) { const g = lut[d.data[i]]; d.data[i] = d.data[i + 1] = d.data[i + 2] = g; }
      ctx.putImageData(d, 0, 0);
      const out = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
      return out ? new Uint8Array(await out.arrayBuffer()) : null;
    } catch (e) {
      return null;
    }
  }

  function grayToBlob(img) {
    const c = document.createElement("canvas");
    c.width = img.w; c.height = img.h;
    const ctx = c.getContext("2d");
    const id = ctx.createImageData(img.w, img.h);
    for (let i = 0, j = 0; i < img.g.length; i++, j += 4) { id.data[j] = id.data[j + 1] = id.data[j + 2] = img.g[i]; id.data[j + 3] = 255; }
    ctx.putImageData(id, 0, 0);
    return new Promise((res) => c.toBlob(res, "image/jpeg", 0.8));
  }

  /* ---------------- routing ---------------- */

  function route() {
    stopCamera();
    closePairing();
    closeModal();
    clearTimeout(previewTimer);
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
    const view = parts[0] || "tests";
    document.body.classList.toggle("phone-mode", view === "phone");
    if (view === "phone") { viewPhone(decodeURIComponent(parts.slice(1).join("/"))); return; }
    $$(".nav a").forEach((a) => a.classList.toggle("active", a.dataset.nav === (view === "test" ? "tests" : view === "classes" ? "courses" : view)));
    window.scrollTo(0, 0);
    if (view === "test") {
      const t = St.getTest(parts[1]);
      if (!t) { location.hash = "#/tests"; return; }
      const sub = parts[2] || "build";
      if (sub === "print") viewPrint(t);
      else if (sub === "scan") viewScan(t);
      else if (sub === "results") viewResults(t);
      else viewBuild(t);
    } else if (view === "classes" || view === "courses") viewClasses(parts[1]);
    else if (view === "scan") viewScan();
    else if (view === "data") viewData();
    else viewTests();
  }
  window.addEventListener("hashchange", route);
  // "Restore" on an archived test's own pages.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-unarchive]");
    if (!b) return;
    const t = St.getTest(b.dataset.unarchive);
    if (!t) return;
    t.archived = false; delete t.archivedWithYear; t.updatedAt = St.now(); St.save();
    track("test-restored");
    const n = b.closest(".archived-note");
    if (n) n.remove();
    toast(`Restored “${esc(ttl(t))}” to the Tests page.`);
  });

  /* ================================================================
   * TESTS LIST
   * ================================================================ */

  let showArchived = false;
  function viewTests() {
    const all = St.db.tests;
    const tests = all.filter((t) => !t.archived);
    const archived = all.filter((t) => t.archived);
    const noClasses = St.db.courses.length === 0;
    main.innerHTML = `
      <div class="page-head">
        <h1>Tests</h1>
        <button class="btn primary" id="new-test">+ New test</button>
      </div>
      ${all.length === 0 ? `
        <div class="card hero">
          <h2>Grade multiple-choice tests with your webcam</h2>
          <ol class="steps">
            <li><a href="#/courses">Add a course</a>${noClasses ? "" : " ✓"}</li>
            <li>Upload and build a test and answer key.</li>
            <li>Print personalized bubble sheets for each student, then scan with webcam.</li>
          </ol>
        </div>` : `
        ${noClasses ? `<div class="notice">Tip: <a href="#/courses">add a course</a> so you can print sheets with student names.</div>` : ""}
        ${tests.length ? testGroups(tests) : `<p class="muted">No tests in use. Archived tests are below.</p>`}
        ${archived.length ? `<details class="archived-tests" id="archived" ${showArchived ? "open" : ""}>
          <summary>Archived tests (${archived.length})</summary>
          <p class="muted small">Hidden from the list above, results still saved.</p>
          ${testGroups(archived)}
        </details>` : ""}`}
    `;
    const ad = $("#archived");
    if (ad) ad.ontoggle = () => { showArchived = ad.open; };
    $$("[data-arch]").forEach((b) => (b.onclick = () => {
      const t = St.getTest(b.dataset.arch);
      t.archived = !t.archived;
      delete t.archivedWithYear;
      t.updatedAt = St.now();
      St.save();
      track(t.archived ? "test-archived" : "test-restored");
      toast(t.archived ? `Archived “${esc(ttl(t))}”. It's under Archived tests at the bottom.` : `Restored “${esc(ttl(t))}”.`);
      viewTests();
    }));
    $("#new-test").onclick = () => { const t = St.addTest(); track("test-created"); location.hash = `#/test/${t.id}/build`; };
    $$("[data-dup]").forEach((b) => (b.onclick = async () => {
      const src = St.getTest(b.dataset.dup);
      const t = St.duplicateTest(src);
      track("test-duplicated");
      // the copy keeps the uploaded test file too
      for (const k of ["file:", "filepdf:"]) {
        const f = await St.getImage(k + src.id).catch(() => null);
        if (f) await St.putImage(k + t.id, f).catch(() => {});
      }
      toast("Duplicated — edit the copy's format or key.");
      location.hash = `#/test/${t.id}/build`;
    }));
    $$("[data-del]").forEach((b) => (b.onclick = () => {
      const t = St.getTest(b.dataset.del);
      const n = St.scansFor(t).length;
      if (confirm(`Delete "${ttl(t)}"${n ? ` and its ${n} scanned sheet${n > 1 ? "s" : ""}` : ""}? This can't be undone.`)) { St.deleteTest(t); viewTests(); }
    }));
  }

  /* Tests grouped by course, tests not assigned to a course first. */
  function testGroups(tests) {
    const groups = [];
    const none = tests.filter((t) => !St.testCourse(t));
    if (none.length) groups.push({ html: "Not assigned to a course", tests: none, none: true });
    // Courses A–Z (the same name in several years: newest first).
    const az = St.sortedCourses().slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    for (const c of az) {
      const ts = tests.filter((t) => St.testCourse(t) === c);
      if (ts.length) groups.push({ html: courseHTML(c), tests: ts });
    }
    // With no courses at all, no headings are needed.
    if (groups.length === 1 && groups[0].none) return `<div class="test-list">${tests.map(testCard).join("")}</div>`;
    return groups.map((g) => `
      <section class="test-group">
        <h2 class="test-group-h">${g.html} <span class="test-group-n">${g.tests.length} test${g.tests.length === 1 ? "" : "s"}</span></h2>
        <div class="test-list">${g.tests.map(testCard).join("")}</div>
      </section>`).join("");
  }

  function testCard(t) {
    const nq = L.questionChoices(t).length;
    const scans = St.scansFor(t);
    const roster = testRoster(t).length;
    const keyed = St.flatKey(t).filter(Boolean).length;
    let avg = "";
    if (scans.length) {
      const g = scans.map((s) => St.grade(t, s).pct);
      avg = ` · avg ${pct(g.reduce((a, b) => a + b, 0) / g.length)}`;
    }
    return `
      <div class="card test-card">
        <div class="tc-main">
          <a class="tc-title" href="#/test/${t.id}/build">${esc(ttl(t))}</a>
          <div class="muted small">${esc(fmtDate(t.date))}${sectionsNote(t) ? " · " + esc(sectionsNote(t)) : ""}</div>
          <div class="tc-meta">
            <span class="pill">${nq} question${nq === 1 ? "" : "s"}</span>
            ${keyed < nq ? `<span class="pill warn">key ${keyed}/${nq}</span>` : `<span class="pill good">key ✓</span>`}
            ${St.isPrinted(t) ? `<span class="pill">printed</span>` : ""}
            <span class="pill">${scans.length}${roster ? "/" + roster : ""} scanned${avg}</span>
          </div>
        </div>
        <div class="tc-actions">
          <a class="btn" href="#/test/${t.id}/build">Edit</a>
          <a class="btn" href="#/test/${t.id}/print">Print</a>
          <a class="btn" href="#/test/${t.id}/results">Results</a>
          <button class="btn ghost small" data-dup="${t.id}" title="Make a copy (e.g. for another version)">Duplicate</button>
          <button class="btn ghost small" data-arch="${t.id}" title="${t.archived ? "Back to the main list" : "Hide from the main list (results are kept, and sheets still scan)"}">${t.archived ? "Restore" : "Archive"}</button>
          <button class="btn ghost small danger" data-del="${t.id}">Delete</button>
        </div>
      </div>`;
  }

  function testHeader(t, sub) {
    return `
      <div class="test-head">
        <a class="back" href="#/tests">← Tests</a>
        <h1 id="th-title">${esc(ttl(t))}</h1>
        ${t.archived ? `<p class="archived-note small">Archived: hidden from the Tests page. <button type="button" class="btn small" data-unarchive="${t.id}">Restore</button></p>` : ""}
        <nav class="subnav">
          <a href="#/test/${t.id}/build" class="${sub === "build" ? "active" : ""}">1 · Build</a>
          <a href="#/test/${t.id}/print" class="${sub === "print" ? "active" : ""}">2 · Print</a>
          <a href="#/test/${t.id}/scan" class="${sub === "scan" ? "active" : ""}">3 · Scan</a>
          <a href="#/test/${t.id}/results" class="${sub === "results" ? "active" : ""}">4 · Results</a>
        </nav>
      </div>`;
  }

  /* ================================================================
   * BUILD (details, format, answer key, live sheet preview)
   * ================================================================ */

  /* Build → Details: the course taking the test and, for a course with
   * several sections, which of them (all by default). */
  function renderCourseField(t) {
    const el = $("#t-course-field");
    if (!el) return;
    const course = St.testCourse(t);
    const courses = St.sortedCourses().filter((c) => !c.archived || c === course);
    const secs = course ? St.sectionsOf(course) : [];
    const taking = new Set(St.testSections(t).map((s) => s.id));
    el.innerHTML = courses.length ? `
      <label>Course <select id="t-course"><option value="">— none —</option>${courses.map((c) => `<option value="${c.id}" ${course === c ? "selected" : ""}>${esc(St.courseTitle(c))}</option>`).join("")}</select></label>
      ${secs.length > 1 ? `<div class="label sections-label">Sections taking this test</div><div class="check-row">${secs.map((s) => `
        <label class="check"><input type="checkbox" data-sec="${s.id}" ${taking.has(s.id) ? "checked" : ""}/> ${esc(St.sectionName(s))} <span class="muted">(${s.students.length})</span></label>`).join("")}</div>` : ""}`
      : `<div class="label">Course</div><p class="muted">No courses yet. <a href="#/courses">Add a course</a> to print named sheets.</p>`;
    const sel = $("#t-course");
    if (sel) sel.onchange = () => { St.setTestCourse(t, sel.value); saveSoon(t); renderCourseField(t); updatePreview(t); };
    $$("[data-sec]", el).forEach((cb) => (cb.onchange = () => {
      // Store the course and the sections left out (so a section added later takes it too).
      const c = St.testCourse(t);
      t.courseId = c.id;
      delete t.classIds;
      t.skipSections = $$("[data-sec]", el).filter((x) => !x.checked).map((x) => x.dataset.sec);
      saveSoon(t); updatePreview(t);
    }));
  }

  function viewBuild(t) {
    const courses = St.db.courses;
    main.innerHTML = `
      ${testHeader(t, "build")}
      <div class="build-grid">
        <div class="build-main">
          <section class="card">
            <h2>Details</h2>
            <div class="form-row">
              <label class="grow">Title <input id="t-title" value="${esc(t.title)}" placeholder="Untitled test" /></label>
              <label>Date <input id="t-date" type="date" value="${esc(t.date)}" /></label>
            </div>
            <div class="field" id="t-course-field"></div>
          </section>

          <section class="card upload-card" id="upload-card"></section>

          <section class="card">
            <h2>Question format</h2>
            <div id="format"></div>
          </section>

          <section class="card">
            <div class="card-head"><h2>Answer key</h2><span id="key-status" class="muted small"></span></div>
            <p class="muted small">Type answers into a section's box (e.g. <code>TFFTF</code> or <code>CADBE</code>), or click bubbles.
              For more than one letter, shift-click or type: <code>(AC)</code> = <strong>either</strong> A or C earns credit;
              <code>[AC]</code> = <strong>all required</strong> (the student must bubble exactly A and C; no partial credit).
              Click the small tag on a row to switch between the two. If you change the key after scanning, scores will update automatically.</p>
            <div id="key-grid"></div>
          </section>

          <section class="card" id="versions-card"></section>
        </div>
        <aside class="build-preview">
          <div class="card sticky">
            <div class="card-head"><h2>Answer sheet</h2><a class="btn small primary" href="#/test/${t.id}/print">Print →</a></div>
            <div id="preview" class="sheet-preview"></div>
            <p id="preview-note" class="muted small"></p>
          </div>
        </aside>
      </div>`;

    $("#t-title").oninput = (e) => { t.title = e.target.value; $("#th-title").textContent = ttl(t); saveSoon(t); updatePreview(t); };
    $("#t-date").onchange = (e) => { t.date = e.target.value; saveSoon(t); updatePreview(t); };
    renderCourseField(t);
    renderUpload(t);
    renderFormat(t);
    renderKey(t);
    renderVersions(t);
    updatePreview(t);
    restoreFile(t);
  }

  function formatLocked(t) { return St.isPrinted(t); }

  function renderFormat(t) {
    const locked = formatLocked(t);
    const ranges = sectionRanges(t);
    const opts = (s) => L.PRESETS.map((p) => `<option value="${p.id}" ${s.type === p.id ? "selected" : ""}>${p.name}</option>`).join("") +
      `<option value="custom" ${s.type === "custom" ? "selected" : ""}>Custom letters…</option>`;
    $("#format").innerHTML = `
      ${locked ? `<div class="notice">Sheets have been printed for this test, so the bubble format is locked (points can still change).
        <button class="btn small" id="unlock">Change format anyway</button></div>` : ""}
      <div class="sections">
        ${t.sections.map((s, i) => `
          <div class="sec-row" data-i="${i}">
            <span class="sec-range">${ranges[i].n ? `Q${qspan(t, ranges[i])}` : "—"}</span>
            <label>Questions <input class="sec-count" type="number" min="1" max="${L.MAX_ROWS * 4}" value="${esc(s.count)}" ${locked ? "disabled" : ""}/></label>
            <label>Type <select class="sec-type" ${locked ? "disabled" : ""}>${opts(s)}</select></label>
            <label class="sec-custom-wrap ${s.type === "custom" ? "" : "hidden"}">Letters <input class="sec-custom" maxlength="8" placeholder="e.g. ABCD" value="${esc(s.custom || "")}" ${locked ? "disabled" : ""}/></label>
            <label>Points each <input class="sec-points" type="number" min="0" step="0.5" value="${esc(s.points == null ? 1 : s.points)}"/></label>
            ${locked ? "" : `<span class="sec-btns">
              <button class="icon-btn" data-up title="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
              <button class="icon-btn" data-down title="Move down" ${i === t.sections.length - 1 ? "disabled" : ""}>↓</button>
              <button class="icon-btn danger" data-rm title="Remove section">✕</button></span>`}
          </div>`).join("")}
      </div>
      ${locked ? "" : `<div class="add-row">
        <span class="muted small">Add section:</span>
        ${[["TF", "T/F"], ["ASN", "A/S/N"], ["AD", "A–D"], ["AE", "A–E"], ["custom", "Custom"]].map(([id, n]) => `<button class="btn small" data-add="${id}">+ ${n}</button>`).join("")}
      </div>`}
      <div class="form-row first-num">
        <label>Question numbers <input id="t-start" value="${esc(numbersText(t))}" spellcheck="false" autocomplete="off" ${locked ? "disabled" : ""}/></label>
        <span class="muted small">the first number if all questions are sequential, or a custom list (e.g. 3-10, 15, 18)</span>
      </div>
      <p id="format-summary" class="muted small"></p>
      ${!locked && !ui(t).tex && St.db.tests.some((x) => x !== t) ? `<div class="copy-format">
        <label>Copy the format of another test
          <select id="copy-fmt"><option value="">Choose a test…</option>${St.db.tests.filter((x) => x !== t).map((x) => `<option value="${x.id}">${esc(ttl(x))} · ${L.questionChoices(x).length} questions${L.versionLabels(x).length > 1 ? `, ${L.versionLabels(x).length} versions` : ""}</option>`).join("")}</select></label>
      </div>` : ""}`;

    const fmtChanged = () => { saveSoon(t); updateRanges(t); renderKey(t); renderVersions(t); renderUpload(t); updatePreview(t); };
    $$(".sec-row").forEach((row) => {
      const s = t.sections[+row.dataset.i];
      // Apply the count while typing (debounced), so leaving the field doesn't
      // redraw the key grid under the user's next click.
      let countTimer;
      const applyCount = (raw, fix) => {
        const v = parseInt(raw, 10);
        if (!fix && !(v >= 1)) return;
        const n = Math.max(1, Math.min(L.MAX_ROWS * 4, v || 1));
        if (fix) $(".sec-count", row).value = n;
        if (n === +s.count) return;
        s.count = n;
        fmtChanged();
      };
      $(".sec-count", row).oninput = (e) => { clearTimeout(countTimer); countTimer = setTimeout(() => applyCount(e.target.value, false), 350); };
      $(".sec-count", row).onchange = (e) => { clearTimeout(countTimer); applyCount(e.target.value, true); };
      $(".sec-type", row).onchange = (e) => { s.type = e.target.value; $(".sec-custom-wrap", row).classList.toggle("hidden", s.type !== "custom"); if (s.type === "custom" && !s.custom) s.custom = "ABCD"; $(".sec-custom", row).value = s.custom || ""; fmtChanged(); };
      $(".sec-custom", row).oninput = (e) => { s.custom = e.target.value.toUpperCase(); fmtChanged(); };
      $(".sec-points", row).oninput = (e) => { s.points = e.target.value === "" ? 1 : parseFloat(e.target.value); saveSoon(t); updateRanges(t); renderKeyStatus(t); };
      const mv = (d) => { const i = +row.dataset.i; const [x] = t.sections.splice(i, 1); t.sections.splice(i + d, 0, x); fmtChanged(); renderFormat(t); };
      const up = $("[data-up]", row), dn = $("[data-down]", row), rm = $("[data-rm]", row);
      if (up) up.onclick = () => mv(-1);
      if (dn) dn.onclick = () => mv(1);
      if (rm) rm.onclick = () => { t.sections.splice(+row.dataset.i, 1); fmtChanged(); renderFormat(t); };
    });
    $$("[data-add]").forEach((b) => (b.onclick = () => {
      t.sections.push({ id: St.uid(), count: 5, type: b.dataset.add, custom: b.dataset.add === "custom" ? "ABCD" : undefined, points: 1, key: [] });
      fmtChanged(); renderFormat(t);
    }));
    const cf = $("#copy-fmt");
    if (cf) cf.onchange = () => {
      const src = St.getTest(cf.value);
      if (!src) return;
      const hasKey = St.flatKey(t).some(Boolean);
      const hasOrders = t.versionOrders && Object.keys(t.versionOrders).length;
      if ((hasKey || hasOrders) && !confirm(`Use the question format of "${ttl(src)}"? This test's current sections${hasKey ? ", answer key" : ""}${hasOrders ? " and version orders" : ""} will be replaced.`)) { cf.value = ""; return; }
      // Sections, points and number of versions; the key stays empty.
      t.sections = src.sections.map((x) => ({ id: St.uid(), count: x.count, type: x.type, custom: x.custom, points: x.points, key: [] }));
      t.versionCount = src.versionCount || 1;
      t.startNum = L.firstNumber(src);
      if (src.qNums) t.qNums = src.qNums.slice(); else delete t.qNums;
      delete t.versionOrders; delete t.versionLocks; delete t.fixedQuestions; delete t.texBlocks;
      if (ui(t).undo) delete ui(t).undo;
      saveSoon(t);
      renderFormat(t); renderKey(t); renderVersions(t); renderUpload(t); updatePreview(t);
      toast(`Copied the format of "${ttl(src)}": ${L.questionChoices(t).length} questions${L.versionLabels(t).length > 1 ? `, ${L.versionLabels(t).length} versions` : ""}. Enter this test's answer key below.`);
    };
    const ts = $("#t-start");
    if (ts) ts.onchange = () => {
      const before = JSON.stringify([t.startNum, t.qNums]);
      setQuestionNumbers(t, parseNumRanges(ts.value).filter((n) => n >= 1 && n <= 999));
      ts.value = numbersText(t);
      if (JSON.stringify([t.startNum, t.qNums]) !== before) { fmtChanged(); renderFormat(t); }
    };
    const un = $("#unlock");
    if (un) un.onclick = () => {
      const n = St.scansFor(t).length;
      if (!confirm(`Sheets you've already printed for this test will no longer scan once the format changes — you'll need to reprint them.${n ? `\n\nThe ${n} sheet(s) already scanned are kept, but their answers may no longer line up with the new questions.` : ""}\n\nContinue?`)) return;
      St.resetFormat(t);
      renderFormat(t); renderVersions(t); renderUpload(t); updatePreview(t);
    };
    updateRanges(t);
  }

  function updateRanges(t) {
    const ranges = sectionRanges(t);
    $$(".sec-row").forEach((row, i) => {
      const r = ranges[i];
      if (r) $(".sec-range", row).textContent = r.n ? `Q${qspan(t, r)}` : "—";
    });
    const nq = L.questionChoices(t).length;
    const pts = St.questionPoints(t).reduce((a, b) => a + b, 0);
    const lay = L.computeLayout(t);
    const el = $("#format-summary");
    if (el) el.innerHTML = lay.error ? `<span class="bad-txt">${esc(lay.error)}</span>` : `${nq} questions · ${fmtPts(pts)} points · ${lay.columns.length} column${lay.columns.length === 1 ? "" : "s"}`;
  }

  /* --- answer key --- */

  function keyToQuick(key, n) {
    let out = "";
    for (let i = 0; i < n; i++) {
      const { letters, all } = St.keyInfo(key[i]);
      out += letters.length > 1 ? (all ? `[${letters}]` : `(${letters})`) : letters || "-";
      if (i % 5 === 4 && i < n - 1) out += " ";
    }
    return out.replace(/[\s-]+$/, "");
  }

  function quickToKey(text, choices, n) {
    const out = [];
    const src = text.toUpperCase();
    let i = 0;
    while (i < src.length && out.length < n) {
      const c = src[i];
      if (c === "(" || c === "[") {
        const close = c === "(" ? ")" : "]";
        const j = src.indexOf(close, i);
        const grp = src.slice(i + 1, j < 0 ? src.length : j).split("").filter((x) => choices.includes(x)).join("");
        out.push(St.makeKey(grp, c === "["));
        i = j < 0 ? src.length : j + 1;
      } else if (c === "-" || c === "?" || c === "_" || c === ".") { out.push(""); i++; }
      else if (choices.includes(c)) { out.push(c); i++; }
      else i++;
    }
    return out;
  }

  function renderKey(t) {
    const ranges = sectionRanges(t);
    $("#key-grid").innerHTML = t.sections.map((s, si) => {
      const ch = L.sectionChoices(s);
      const r = ranges[si];
      s.key = s.key || [];
      if (!r.n) return "";
      return `
        <div class="key-sec" data-si="${si}">
          <div class="key-sec-head">
            <strong>Q${qspan(t, r)}</strong>
            <span class="muted small">${esc(presetName(s))}</span>
            <input class="key-quick" spellcheck="false" autocomplete="off" placeholder="Type ${r.n} answers, e.g. ${ch.slice(0, 3).join("")}…" value="${esc(keyToQuick(s.key, r.n))}" />
          </div>
          <div class="key-rows">
            ${Array.from({ length: r.n }, (_, i) => keyRow(qnum(t, r.start + i), i, ch)).join("")}
          </div>
        </div>`;
    }).join("");
    $$(".key-sec").forEach((sec) => {
      const s = t.sections[+sec.dataset.si];
      $$(".key-row", sec).forEach((row, i) => paintKeyRow(row, s.key[i]));
      const ch = L.sectionChoices(s);
      const n = Math.max(0, parseInt(s.count, 10) || 0);
      $(".key-quick", sec).oninput = (e) => {
        const k = quickToKey(e.target.value, ch, n);
        s.key = Array.from({ length: n }, (_, i) => k[i] || "");
        $$(".key-row", sec).forEach((row, i) => paintKeyRow(row, s.key[i]));
        saveSoon(t); renderKeyStatus(t); renderVersions(t); renderUpload(t);
      };
      sec.onclick = (e) => {
        const mode = e.target.closest(".kmode");
        const b = e.target.closest(".kb");
        if (!b && !mode) return;
        const row = (b || mode).closest(".key-row");
        const i = +row.dataset.local;
        const { letters, all } = St.keyInfo(s.key[i]);
        let k;
        if (mode) k = St.makeKey(letters, !all);
        else {
          const c = b.dataset.c;
          if (e.shiftKey || e.metaKey || e.ctrlKey) k = St.makeKey(letters.includes(c) ? letters.replace(c, "") : letters + c, all);
          else k = letters === c ? "" : c;
        }
        s.key[i] = k;
        paintKeyRow(row, k);
        $(".key-quick", sec).value = keyToQuick(s.key, n);
        saveSoon(t); renderKeyStatus(t); renderVersions(t); renderUpload(t);
      };
    });
    renderKeyStatus(t);
  }

  function keyRow(num, local, ch) {
    return `<div class="key-row" data-local="${local}"><span class="qn">${num}</span>${ch.map((c) => `<button type="button" class="kb" data-c="${esc(c)}">${esc(c)}</button>`).join("")}<button type="button" class="kmode" title="Click to switch: either answer earns credit, or all of them are required"></button></div>`;
  }
  function paintKeyRow(row, k) {
    const { letters, all } = St.keyInfo(k);
    row.classList.toggle("unset", !letters);
    row.classList.toggle("multi", letters.length > 1);
    row.classList.toggle("all", all);
    $$(".kb", row).forEach((b) => b.classList.toggle("on", letters.includes(b.dataset.c)));
    $(".kmode", row).textContent = all ? "all required" : "either";
  }
  function renderKeyStatus(t) {
    const fk = St.flatKey(t);
    const done = fk.filter(Boolean).length;
    const el = $("#key-status");
    if (el) el.innerHTML = !fk.length ? "" : done === fk.length ? `<span class="good-txt">All ${fk.length} answers entered ✓</span>` : `${done} of ${fk.length} answers entered`;
  }

  /* --- versions --- */

  function versionKeyText(t, v) {
    const vk = St.versionKey(t, v);
    return sectionRanges(t).filter((r) => r.n).map((r) =>
      `<span class="vk"><span class="muted">${qspan(t, r)}</span> <code>${esc(keyToQuick(vk.slice(r.start, r.end + 1), r.n) || "—")}</code></span>`
    ).join(" ");
  }

  /* Random order of n questions; positions in `fixed` stay where they are. */
  function shuffled(n, fixed) {
    const a = Array.from({ length: n }, (_, i) => i);
    const free = a.filter((i) => !(fixed && fixed.has(i)));
    for (let tries = 0; tries < 5; tries++) {
      const vals = free.slice();
      for (let i = vals.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [vals[i], vals[j]] = [vals[j], vals[i]]; }
      free.forEach((pos, k) => (a[pos] = vals[k]));
      if (free.length < 2 || free.some((pos) => a[pos] !== pos)) break;
    }
    return a;
  }

  const verLocked = (t, v) => !!(t.versionLocks && t.versionLocks[v]);

  /* Save a version's order so the next change can be undone. */
  function rememberOrder(t, v, force) {
    const u = ui(t).undo || (ui(t).undo = {});
    if (!force && u[v] !== undefined) return;
    const cur = t.versionOrders && t.versionOrders[v];
    u[v] = cur ? JSON.parse(JSON.stringify(cur)) : null;
  }

  /* Version A question numbers that must not move (1-based). */
  function fixedSet(t) {
    const set = new Set((t.fixedQuestions || []).filter((x) => Number.isInteger(x)));
    for (const x of picPinned(t)) set.add(x);
    return set;
  }
  /* Word: questions whose number is part of a picture can't be renumbered. */
  function picPinned(t) {
    const tex = ui(t).tex;
    if (!tex || tex.kind !== "docx" || !tex.parsed.questions) return [];
    return tex.parsed.questions.map((q, i) => (q.picNum ? i + 1 : 0)).filter(Boolean);
  }

  /* Groups from the LaTeX or Word file (questions separated by headings), if known. */
  function texBlocks(t) {
    const n = L.questionChoices(t).length;
    return t.texBlocks && t.texBlocks.length === n ? t.texBlocks : null;
  }

  /* Shuffle each section, keeping questions inside their group in the LaTeX
   * file (so none crosses a heading) and leaving "keep in place" ones alone. */
  function shuffleVersion(t, v) {
    // Try a few times so Shuffle visibly changes the order whenever it can.
    const before = St.versionMap(t, v).join(",");
    for (let tries = 0; tries < 12; tries++) {
      shuffleOnce(t, v);
      if (St.versionMap(t, v).join(",") !== before) return;
    }
  }

  function shuffleOnce(t, v) {
    const fixed = fixedSet(t);
    const blocks = texBlocks(t);
    sectionRanges(t).forEach((r, si) => {
      const order = Array.from({ length: r.n }, (_, i) => i);
      const groups = new Map();
      for (let i = 0; i < r.n; i++) {
        const g = blocks ? blocks[r.start + i] : 0;
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(i);
      }
      for (const pos of groups.values()) {
        const local = new Set(pos.map((_, k) => k).filter((k) => fixed.has(r.start + pos[k] + 1)));
        const o = shuffled(pos.length, local);
        pos.forEach((p, k) => (order[p] = pos[o[k]]));
      }
      St.setSectionOrder(t, v, t.sections[si], order);
    });
  }

  /* --- LaTeX: find questions in the Version A file, write reordered versions --- */

  function texCheck(t) {
    const tex = ui(t).tex;
    if (!tex) return null;
    const qc = L.questionChoices(t);
    const fk = St.flatKey(t);
    const p = tex.parsed;
    const out = { ok: !p.error && p.questions.length === qc.length, warnings: [], keyFromTex: [], keyDiffs: [] };
    if (p.error) out.error = p.error;
    else if (p.questions.length !== qc.length) out.error = `You've chosen ${p.questions.length} question${p.questions.length === 1 ? "" : "s"} from the file for the answer sheet, but this test's format has ${qc.length}. Change the list of questions above, or use the format found in the file.`;
    if (!out.ok) return out;
    p.questions.forEach((q, i) => {
      // Only a problem when students couldn't bubble a choice (a spare bubble does no harm).
      if (q.choices && q.choices > qc[i].length) out.warnings.push(`Q${qnum(t, i)} has ${q.choices} answer choices in the file, but the test format gives it only ${qc[i].length} bubbles (${qc[i].join("")}).`);
      let letters = null, all = false;
      if (q.correctIdx.length) { letters = q.correctIdx.map((ix) => qc[i][ix]); all = q.correctIdx.length > 1; }
      else if (q.key) { letters = q.key; all = q.keyAll; }
      if (letters) {
        const bad = letters.filter((x) => !x || !qc[i].includes(x));
        if (bad.length) out.warnings.push(`Q${qnum(t, i)}: the file's answer ${letters.map((x) => x || "?").join(", ")} isn't among this question's bubbles (${qc[i].join("")}). Check the question format.`);
        const k = St.makeKey(letters.filter((x) => x && qc[i].includes(x)).join(""), all);
        if (k) {
          out.keyFromTex[i] = k;
          if (k !== fk[i]) out.keyDiffs.push(i);
        }
      }
    });
    return out;
  }

  function downloadVersionTex(t, v) {
    const tex = ui(t).tex;
    const perm = St.versionMap(t, v);
    const reordered = MGLatex.reorder(tex.text, tex.parsed, perm);
    const rl = MGLatex.relabel(reordered, v);
    const vk = St.versionKey(t, v);
    const orderTxt = sectionRanges(t).filter((r) => r.n).map((r) => perm.slice(r.start, r.end + 1).map((m) => m + 1).join(" ")).join(" | ");
    const keyTxt = vk.map((k, i) => `${qnum(t, i)}:${St.keyInfo(k).all ? "[" + St.keyInfo(k).letters + "]" : St.keyInfo(k).letters.length > 1 ? "(" + St.keyInfo(k).letters + ")" : k || "?"}`).join(" ");
    const head = `% Version ${v}, made by MultiGrader from ${tex.name} on ${new Date().toLocaleDateString()}.\n` +
      `% Question order (Version A numbers): ${orderTxt}\n` +
      `% Version ${v} answer key: ${keyTxt}\n`;
    const base = tex.name.replace(/\.tex$/i, "").replace(/[-_ ]?(version[-_ ]?)?A$/i, "");
    download(`${base}-version-${v}.tex`, head + rl.text, "application/x-tex");
    toast(rl.count ? `Downloaded Version ${v}. Changed “Version A” to “Version ${v}” in ${rl.count} place${rl.count > 1 ? "s" : ""}.`
      : `Downloaded Version ${v}. No “Version A” label was found in the file; add one to your header so students know which version to bubble.`);
    return true;
  }

  async function downloadVersionDocx(t, v) {
    const tex = ui(t).tex;
    const perm = St.versionMap(t, v);
    try {
      const res = await MGDocx.build(tex.doc, tex.parsed, perm, v);
      const base = tex.name.replace(/\.docx$/i, "").replace(/[-_ ]?(version[-_ ]?)?A$/i, "");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(res.blob);
      a.download = safeFileName(`${base}-version-${v}`) + ".docx";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      const notes = [res.count ? `Changed “Version A” to “Version ${v}” in ${res.count} place${res.count > 1 ? "s" : ""}.` : `No “Version A” label was found in the file; add one so students know which version to bubble.`];
      if (res.picMoved.length) notes.push(`Q${res.picMoved.join(", Q")} moved, but ${res.picMoved.length > 1 ? "their numbers are" : "its number is"} part of a picture and still say${res.picMoved.length > 1 ? "" : "s"} the old number.`);
      notes.push("Check the page breaks in Word before printing.");
      toast(`Downloaded Version ${v}. ` + notes.join(" "));
      return true;
    } catch (e) {
      alert("Couldn't make the Word file: " + e.message);
    }
  }

  /* "1, 2, 3, 5, 16, 17" → "1–3, 5, 16–17" */
  function numRanges(nums) {
    const out = [];
    for (const n of nums) {
      const last = out[out.length - 1];
      if (last && n === last[1] + 1) last[1] = n; else out.push([n, n]);
    }
    return out.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ");
  }
  function parseNumRanges(text) {
    const out = [];
    for (const m of text.matchAll(/(\d+)\s*(?:[-–—]|to)\s*(\d+)|(\d+)/g)) {
      if (m[3]) out.push(+m[3]);
      else for (let a = +m[1], b = +m[2], i = Math.min(a, b); i <= Math.max(a, b) && out.length < 500; i++) out.push(i);
    }
    return [...new Set(out)].sort((a, b) => a - b);
  }

  function groupRanges(p, t) {
    const out = [];
    p.questions.forEach((q, i) => {
      if (i === 0 || q.block !== p.questions[i - 1].block) out.push([i + 1, i + 1]);
      else out[out.length - 1][1] = i + 1;
    });
    return out.map(([a, b]) => `Q${qlist(t, a - 1, b - 1)}`);
  }

  /* --- Upload: the test as a Word or LaTeX file --- */

  // Every numbered question in the file, with whether it looks like an
  // answer-sheet question and its kind (TF / ASN / YN, or lettered choices).
  function srcItems(tex) {
    if (tex.kind === "docx" || tex.kind === "pdf") return tex.found.items;
    const p = tex.full;
    if (p.error) return [];
    const cls = MGLatex.classify(tex.text, p);
    const first = MGLatex.firstNumber(tex.text, p);
    return p.questions.map((q, i) => ({ ...q, num: first + i, mc: cls[i].mc, kind: cls[i].kind, letters: cls[i].letters, exact: cls[i].exact, custom: cls[i].custom, points: cls[i].points, badDirective: cls[i].badDirective }));
  }
  // The answer-sheet questions chosen (file numbers), as questions with groups.
  function srcParse(tex) {
    if (tex.kind === "docx" || tex.kind === "pdf") { tex.parsed = MGDocx.parse(tex.doc, tex.found, tex.sel); return; }
    const p = tex.full;
    if (p.error) { tex.parsed = { mode: p.mode, items: [], questions: [], error: p.error }; return; }
    const items = srcItems(tex);
    const chosen = new Set(tex.sel);
    const questions = [];
    let block = 0, prev = null;
    items.forEach((it, i) => {
      if (!chosen.has(it.num)) return;
      if (prev && (i !== prev.i + 1 || it.block !== prev.block)) block++;
      questions.push({ ...it, block });
      prev = { i, block: it.block };
    });
    tex.parsed = { mode: p.mode, items, questions, error: null };
  }
  // Which questions are on the answer sheet: the multiple-choice ones (or, to
  // match a format already set, that many of them).
  function guessSel(items, n) {
    const mc = items.filter((it) => it.mc);
    const pool = mc.length ? mc : items;
    if (n == null || pool.length === n) return pool.map((it) => it.num);
    if (pool.length > n) return pool.slice(0, n).map((it) => it.num);
    // Fewer multiple-choice questions than the format has: take them all (the
    // card then says the counts differ) rather than add written ones.
    return mc.length ? pool.map((it) => it.num) : items.slice(0, n).map((it) => it.num);
  }

  /* The question format the file suggests: one bubble type per question,
   * consecutive questions of the same type forming a section. */
  const LETTER_TYPES = [null, null, "AB", "AC", "AD", "AE", "AF"];
  function detectFormat(tex) {
    const qs = tex.parsed.questions;
    // Choices not written out (e.g. a LaTeX macro): enough letters for the
    // answers given with that macro, at least A–D.
    const macroMax = {};
    for (const q of qs) for (const k of q.key || []) if (/^[A-F]$/.test(k) && q.keyMacro) macroMax[q.keyMacro] = Math.max(macroMax[q.keyMacro] || 0, "ABCDEF".indexOf(k) + 1);
    let types = qs.map((q) => {
      // "% multigrader: …" comments say exactly.
      if (q.exact && q.custom) return "custom:" + q.custom;
      if (q.exact && q.letters >= 2) return LETTER_TYPES[q.letters];
      if (q.kind) return q.kind;
      if (q.choices >= 2) return LETTER_TYPES[Math.min(6, q.choices)];
      // Choices listed once in the part's instructions ("(A) … (B) … (C)").
      if (q.letters >= 2) {
        const ans = Math.max(0, ...(q.key || []).map((k) => "ABCDEF".indexOf(k) + 1));
        return LETTER_TYPES[Math.min(6, Math.max(q.letters, ans))];
      }
      if (q.keyMacro && macroMax[q.keyMacro]) return LETTER_TYPES[Math.max(4, macroMax[q.keyMacro])];
      return null;
    });
    // Others (a picture question…) take their neighbours' type.
    types = types.map((ty, i) => {
      if (ty) return ty;
      for (let d = 1; d < qs.length; d++) {
        if (types[i - d] && qs[i - d].block === qs[i].block) return types[i - d];
        if (types[i + d] && qs[i + d] && qs[i + d].block === qs[i].block) return types[i + d];
      }
      return types.find(Boolean) || "AE";
    });
    // Lettered questions in the same part of the test share one range (the
    // most letters any of them uses), so a part with a few four-choice
    // questions among five-choice ones is one A–E section.
    const LETTERS = ["AB", "AC", "AD", "AE", "AF"];
    const widest = {};
    qs.forEach((q, i) => { if (!q.exact && LETTERS.includes(types[i])) widest[q.block] = Math.max(widest[q.block] || 0, LETTERS.indexOf(types[i])); });
    types = types.map((ty, i) => (!qs[i].exact && LETTERS.includes(ty) ? LETTERS[widest[qs[i].block]] : ty));
    const out = [];
    types.forEach((ty, i) => {
      const last = out[out.length - 1];
      const points = qs[i].points != null ? qs[i].points : 1;
      const [type, custom] = ty.startsWith("custom:") ? ["custom", ty.slice(7)] : [ty, undefined];
      if (last && last.type === type && last.custom === custom && last.points === points) last.count++;
      else out.push({ type, custom, points, count: 1 });
    });
    return out;
  }
  const typeName = (ty) => (L.PRESETS.find((p) => p.id === ty) || {}).name || ty;
  const fmtText = (secs) => secs.map((x) => `${x.count} × ${x.type === "custom" ? x.custom : typeName(x.type)}${x.points != null && x.points !== 1 ? ` (${x.points} points each)` : ""}`).join(", ");
  const formatSig = (secs) => secs.map((x) => `${x.count}${x.type === "custom" ? "custom:" + x.custom : x.type}`).join(",");

  /* Set the test's question format to the one found in the file. When the
   * file marks answers (LaTeX), those fill the key. */
  /* The Question numbers box: the first number, or the list ("1–10, 15, 18"). */
  function numbersText(t) {
    if (!(t.qNums && t.qNums.length)) return String(L.firstNumber(t));
    const n = L.questionChoices(t).length;
    return numRanges(n ? Array.from({ length: n }, (_, i) => qnum(t, i)) : t.qNums);
  }

  /* Question numbers from a list of printed numbers: one number (or a run
   * counting up) sets the first number; a list with gaps is kept as is. */
  function setQuestionNumbers(t, nums) {
    nums = [...new Set(nums.filter((n) => n >= 1 && n <= 999))].sort((a, b) => a - b);
    const runs = nums.every((n, i) => !i || n === nums[i - 1] + 1);
    t.startNum = nums.length ? nums[0] : 1;
    if (nums.length > 1 && !runs) t.qNums = nums; else delete t.qNums;
    t.updatedAt = St.now();
  }

  function applyDetected(t) {
    const tex = ui(t).tex;
    const secs = detectFormat(tex);
    t.sections = secs.map((x) => ({ id: St.uid(), count: x.count, type: x.type, custom: x.custom, points: x.points != null ? x.points : 1, key: [] }));
    // The answer sheet is numbered as the chosen questions are in the file
    // (starting at 19, say, or 1–10, 15, 18).
    setQuestionNumbers(t, (tex.sel || []).slice().sort((a, b) => a - b));
    delete t.versionOrders; delete t.versionLocks; delete t.fixedQuestions; delete t.texBlocks;
    if (ui(t).undo) delete ui(t).undo;
    const chk = texCheck(t);
    let keyed = 0;
    if (chk && chk.ok) {
      const ranges = sectionRanges(t);
      chk.keyFromTex.forEach((k, i) => {
        if (!k) return;
        const si = ranges.findIndex((r) => i >= r.start && i <= r.end);
        t.sections[si].key[i - ranges[si].start] = k;
        keyed++;
      });
      t.texBlocks = tex.parsed.questions.map((q) => q.block);
    }
    tex.appliedSig = formatSig(t.sections);
    tex.appliedKey = JSON.stringify(St.flatKey(t));
    saveSoon(t);
    return { secs, keyed };
  }
  // Answers marked in a LaTeX file go into questions whose key is still blank.
  function fillKeyBlanks(t, chk) {
    const ranges = sectionRanges(t);
    let n = 0;
    chk.keyFromTex.forEach((k, i) => {
      const si = ranges.findIndex((r) => i >= r.start && i <= r.end);
      if (!k || si < 0) return;
      const sec = t.sections[si];
      sec.key = sec.key || [];
      if (!sec.key[i - ranges[si].start]) { sec.key[i - ranges[si].start] = k; n++; }
    });
    return n;
  }
  // The format (and key) are still exactly what the file set up.
  const stillFromFile = (t, tex) => tex.appliedSig === formatSig(t.sections) && tex.appliedKey === JSON.stringify(St.flatKey(t));
  const canSetFormat = (t) => !formatLocked(t) && !St.flatKey(t).some(Boolean) && !(t.versionOrders && Object.keys(t.versionOrders).length);

  /* The uploaded Word or LaTeX file is kept on this device (with the test's
   * scanned images), so versions can be downloaded after leaving the page.
   * For a PDF, the text read from it is kept (so it isn't read again, which
   * for a scanned PDF is slow): it sets up the format, and turns versions off. */
  const fileKey = (t) => "file:" + t.id;
  // The PDF itself too, to show its questions as pictures in the item analysis.
  const pdfKey = (t) => "filepdf:" + t.id;
  function rememberFile(t, tex, f) {
    if (tex.kind === "pdf") {
      const lines = tex.doc.kids.map((k) => ({ text: k.text, pic: k.pic, hl: k.hl, ocr: k.ocr, pg: k.pg, y: k.y, h: k.h, x: k.x, x2: k.x2, box: k.box }));
      St.putImage(fileKey(t), new Blob([JSON.stringify({ lines, pages: tex.pageBox || null })], { type: "application/json" })).catch(() => {});
      St.putImage(pdfKey(t), f).catch(() => {});
      t.srcFile = { name: tex.name, sel: tex.sel, kind: "pdf", ocr: !!tex.ocr, picOcr: !!tex.picOcr, hasText: !!tex.hasText };
      saveSoon(t);
      return;
    }
    St.putImage(fileKey(t), f).catch(() => {});
    St.deleteImage(pdfKey(t));
    t.srcFile = { name: tex.name, sel: tex.sel };
    saveSoon(t);
  }
  /* Hovering (or tapping, or tabbing to) a question number in the item
   * analysis shows that question from the test file, until the pointer leaves. */
  function wireQuestionPeek(t) {
    let pop = $("#q-pop");
    if (!pop) { pop = document.createElement("div"); pop.id = "q-pop"; pop.className = "q-pop hidden"; pop.setAttribute("role", "tooltip"); document.body.appendChild(pop); }
    let timer = null, cur = null;
    const hide = () => { clearTimeout(timer); cur = null; pop.classList.add("hidden"); };
    const place = (el) => {
      const r = el.getBoundingClientRect(), W = innerWidth, H = innerHeight;
      pop.style.maxWidth = Math.min(620, W - 24) + "px";
      const pw = pop.offsetWidth, ph = pop.offsetHeight;
      let x = r.right + 12, y = r.top - 8;
      if (x + pw > W - 12) x = Math.max(12, Math.min(r.left, W - pw - 12));
      if (x < r.right && x + pw > r.left) y = r.bottom + 8; // no room beside it: below
      if (y + ph > H - 12) y = Math.max(12, (x < r.right && x + pw > r.left ? r.top - ph - 8 : H - ph - 12));
      pop.style.left = x + "px"; pop.style.top = y + "px";
    };
    const show = async (el) => {
      const i = +el.dataset.qv;
      cur = el;
      pop.innerHTML = `<div class="q-pop-h">Question ${esc(String(qnum(t, i)))}</div><p class="muted small">Loading…</p>`;
      pop.classList.remove("hidden");
      place(el);
      const v = await questionView(t, i).catch(() => null);
      if (cur !== el) return;
      pop.innerHTML = `<div class="q-pop-h">Question ${esc(String(qnum(t, i)))}</div>` + (!v ? `<p class="muted small">This question can't be shown: its file's questions don't match the answer sheet.</p>`
        : v.img ? `<img src="${v.img}" alt="Question ${esc(String(qnum(t, i)))} from the test file">`
        : `<div class="q-pop-text ${v.tex ? "tex" : ""}">${v.lines.map((l) => (typeof l === "string" ? `<div>${esc(l)}</div>` : `<img src="${l.img}" alt="">`)).join("") || `<span class="muted">(no text: an equation or picture)</span>`}</div>`);
      $$("img", pop).forEach((im) => { if (!im.complete) im.onload = () => cur === el && place(el); });
      place(el);
    };
    $$("[data-qv]").forEach((el) => {
      el.onmouseenter = () => { clearTimeout(timer); timer = setTimeout(() => show(el), 150); };
      el.onmouseleave = hide;
      el.onfocus = () => show(el);
      el.onblur = hide;
      el.onclick = (e) => { e.stopPropagation(); if (cur === el && !pop.classList.contains("hidden")) hide(); else show(el); };
    });
    if (!document._qPopWired) {
      document._qPopWired = true;
      document.addEventListener("click", (e) => { const p = $("#q-pop"); if (p && !p.contains(e.target)) p.classList.add("hidden"); });
      document.addEventListener("keydown", (e) => { if (e.key === "Escape") { const p = $("#q-pop"); if (p) p.classList.add("hidden"); } });
      addEventListener("hashchange", () => { const p = $("#q-pop"); if (p) p.classList.add("hidden"); });
      addEventListener("scroll", () => { const p = $("#q-pop"); if (p) p.classList.add("hidden"); }, true);
    }
    hide();
  }

  /* A question of the uploaded test file, for the item analysis: question i
   * (from 0, Version A order). A PDF's question is a picture cut from its
   * pages; a Word or LaTeX question its text and choices. Null if there's
   * no file, or its questions don't match the answer sheet. */
  async function questionView(t, i) {
    if (!ui(t).tex && t.srcFile) await restoreFile(t);
    const tex = ui(t).tex;
    if (!tex || !texCheck(t).ok) return null;
    const q = tex.parsed.questions[i];
    if (!q) return null;
    const cache = tex._views || (tex._views = {});
    if (cache[i]) return cache[i];
    let view = null;
    if (tex.kind === "pdf" || tex.kind === "docx") {
      const ks = tex.doc.kids.slice(q.start, q.bodyEnd);
      if (tex.kind === "pdf" && ks.some((k) => k.pg != null)) {
        const blob = await St.getImage(pdfKey(t)).catch(() => null);
        if (blob) {
          // Each page the question is on: from its number down to the next
          // question (graphs drawn as lines have no text to go by), between
          // the page's header and footer; blank paper is trimmed off.
          const K = tex.doc.kids, items = tex.found.items;
          const at = K.slice(q.start).find((k) => k.pg != null);
          const n = items.findIndex((it) => it.start === q.start);
          const nx = n >= 0 && items[n + 1] ? K.slice(items[n + 1].start).find((k) => k.pg != null) : null;
          const lastK = ks.filter((k) => k.pg != null).pop();
          const box = (pg) => (tex.pageBox && tex.pageBox[pg]) || { top: 0, bot: 792, w: 612 };
          const parts = [];
          if (at && lastK) {
            for (let pg = at.pg; pg <= lastK.pg; pg++) {
              const b = box(pg);
              const top = pg === at.pg ? Math.min(at.y, at.box ? at.box.y : at.y) - 4 : b.top;
              const bot = nx && nx.pg === pg ? nx.y - 2 : b.bot;
              if (bot - top > 4) parts.push({ pg, top, bot, l: 4, r: b.w - 4 });
            }
          }
          try {
            const buf = tex._pdfBuf || (tex._pdfBuf = await blob.arrayBuffer());
            const img = parts.length ? await MGPdfRead.snapshot(buf, parts.map((p) => ({ pg: p.pg, x: p.l, y: p.top, w: p.r - p.l, h: p.bot - p.top }))) : null;
            if (img) view = { img };
          } catch (e) { /* the text below instead */ }
        }
      }
      if (!view) {
        // Word: a line per paragraph, with its pictures (a pasted screenshot).
        const lines = [];
        for (const k of ks) {
          if (k.ocr) continue;
          const text = (tex.kind === "docx" ? MGDocx.previewOf(k.xml).replace(/\s*\[picture\]\s*/g, " ") : k.text).replace(/\s+/g, " ").trim();
          if (text) lines.push(text);
          if (tex.kind === "docx" && k.xml) for (const src of await docxPictures(tex, k.xml)) lines.push({ img: src });
        }
        // The number typed at the start of the question isn't repeated.
        if (typeof lines[0] === "string" && !q.picNum) lines[0] = lines[0].replace(/^\s*(?:\(?\d{1,3}\s*[.):]+|(?:question|problem)\s*\d+[.:)]?)\s*/i, "");
        view = { lines: lines.filter(Boolean) };
      }
    } else {
      // LaTeX: the question's source, a line per choice, labelled A, B, C…
      let src = tex.text.slice(q.labelEnd, q.bodyEnd).replace(/(^|[^\\])%.*$/gm, "$1");
      src = src.replace(/\\(?:begin|end)\{(?:choices|oneparchoices|checkboxes|oneparcheckboxes|enumerate|itemize)\}(\[[^\]]*\])?/g, "\n");
      let n = 0;
      src = src.replace(/\\(?:choice|CorrectChoice|correctchoice|item)\b\s*/g, () => `\n(${"ABCDEFGH"[n++] || "?"}) `);
      view = { lines: src.split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean), tex: true };
    }
    cache[i] = view;
    return view;
  }

  // The pictures in a Word paragraph, as image URLs (formats a browser shows).
  async function docxPictures(tex, xml) {
    const ids = [...xml.matchAll(/r:(?:embed|id)="([^"]+)"/g)].map((m) => m[1]);
    if (!ids.length) return [];
    if (!tex._rels) {
      const e = tex.doc.entries.find((x) => x.name === "word/_rels/document.xml.rels");
      const rels = e ? new TextDecoder().decode(await MGDocx._internal.entryBytes(e)) : "";
      tex._rels = {};
      for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
        const id = (m[0].match(/\bId="([^"]+)"/) || [])[1], target = (m[0].match(/\bTarget="([^"]+)"/) || [])[1];
        if (id && target) tex._rels[id] = target.startsWith("/") ? target.slice(1) : "word/" + target.replace(/^\.\//, "");
      }
      tex._pics = {};
    }
    const out = [];
    for (const id of [...new Set(ids)]) {
      const path = tex._rels[id];
      if (!path || !/\.(png|jpe?g|gif|bmp|svg|webp)$/i.test(path)) continue;
      if (!(path in tex._pics)) {
        const e = tex.doc.entries.find((x) => x.name === path);
        const ext = path.split(".").pop().toLowerCase();
        tex._pics[path] = e ? URL.createObjectURL(new Blob([await MGDocx._internal.entryBytes(e)], { type: ext === "svg" ? "image/svg+xml" : "image/" + (ext === "jpg" ? "jpeg" : ext) })) : null;
      }
      if (tex._pics[path]) out.push(tex._pics[path]);
    }
    return out;
  }

  // The test file is a PDF (so no reordered copies, and no versions).
  const isPdfTest = (t) => (ui(t).tex ? ui(t).tex.kind === "pdf" : !!(t.srcFile && t.srcFile.kind === "pdf"));
  async function restoreFile(t) {
    if (ui(t).tex || !t.srcFile) return;
    const blob = await St.getImage(fileKey(t)).catch(() => null);
    if (!blob || ui(t).tex) return;
    let tex;
    try {
      if (t.srcFile.kind === "pdf") {
        const saved = JSON.parse(await blob.text());
        const doc = MGPdfRead.toDoc(Array.isArray(saved) ? saved : saved.lines);
        tex = { kind: "pdf", name: t.srcFile.name, doc, pageBox: Array.isArray(saved) ? null : saved.pages, found: MGDocx.findItems(doc), ocr: t.srcFile.ocr, picOcr: t.srcFile.picOcr, hasText: t.srcFile.hasText };
      } else if (/\.docx$/i.test(t.srcFile.name)) {
        const doc = await MGDocx.open(await blob.arrayBuffer());
        tex = { kind: "docx", name: t.srcFile.name, doc, found: MGDocx.findItems(doc) };
      } else {
        const text = await blob.text();
        tex = { kind: "tex", name: t.srcFile.name, text, full: MGLatex.parse(text) };
      }
    } catch (e) { return; }
    const nums = new Set(srcItems(tex).map((it) => it.num));
    tex.sel = (t.srcFile.sel || []).filter((n) => nums.has(n));
    if (!tex.sel.length) tex.sel = guessSel(srcItems(tex), L.questionChoices(t).length);
    srcParse(tex);
    tex.appliedSig = formatSig(t.sections);
    tex.appliedKey = JSON.stringify(St.flatKey(t));
    ui(t).tex = tex;
    if (location.hash === `#/test/${t.id}/build`) { renderUpload(t); renderFormat(t); renderVersions(t); }
  }

  function refreshAll(t) { renderUpload(t); renderFormat(t); renderKey(t); renderVersions(t); updatePreview(t); }

  function renderUpload(t) {
    const el = $("#upload-card");
    if (!el) return;
    const tex = ui(t).tex;
    const chk = texCheck(t);
    const fk = St.flatKey(t);
    let body = "";
    if (tex) {
      const p = tex.parsed;
      const items = p.items || [];
      const how = tex.kind === "pdf" ? (tex.ocr ? "read from the page images with text recognition; check the list"
        : tex.picOcr ? "question numbers in the PDF; questions pasted in as pictures were read with text recognition, so check the list" : "question numbers in the PDF")
        : { exam: "exam class \\question", enumerate: "numbered list \\item", auto: "Word's automatic numbering", typed: "typed question numbers" }[p.mode] || "";
      if (!items.length) body += `<div class="notice bad small"><strong>${esc(tex.name)}</strong>: ${esc(tex.kind === "pdf" ? (tex.hasText ? "No numbered questions found in the PDF. MultiGrader looks for questions numbered 1. 2. 3. at the start of a line." : "No text could be read from this PDF.") : p.error || "No questions found.")}</div>`;
      else {
        const sel = p.questions.map((q) => q.num);
        const free = items.length - sel.length;
        const bad = items.filter((it) => it.badDirective != null);
        if (bad.length) body += `<div class="notice small">${bad.slice(0, 4).map((it) => `Couldn't read “% multigrader: ${esc(it.badDirective)}” before question ${it.num}, so it was ignored.`).join("<br>")} Use A-B … A-F, T/F, ASN, Y/N, custom followed by up to ${L.MAX_CHOICES} characters, or free response.</div>`;
        body += `<p class="small"><strong>${esc(tex.name)}</strong>: found ${items.length} numbered question${items.length === 1 ? "" : "s"} (${how}).</p>
          <div class="form-row src-sel"><label class="grow">Multiple-choice questions for the answer sheet <span class="muted small">(numbers as in your file${free ? `; the ${free} free-response ${free === 1 ? "stays" : "stay"} where ${free === 1 ? "it is" : "they are"}` : ""})</span>
            <input id="src-sel" value="${esc(numRanges(sel))}" placeholder="e.g. 1-8, 16-22" spellcheck="false" autocomplete="off" /></label></div>`;
        if (sel.length) {
          const det = detectFormat(tex);
          const same = formatSig(det) === formatSig(t.sections.map((x) => ({ count: x.count, type: x.type, custom: x.custom })));
          if (same) body += `<p class="good-txt small">Question format: ${esc(fmtText(det))}, as found in the file (found all ${sel.length} questions for the answer sheet) ✓</p>`;
          else if (formatLocked(t)) body += `<div class="notice small">Found in the file: <strong>${esc(fmtText(det))}</strong>. Answer sheets were already printed for this test, so its question format is locked.
              <button class="btn small primary" id="use-detected-unlock">Use the file's format anyway</button></div>`;
          else body += `<div class="notice small">Found in the file: <strong>${esc(fmtText(det))}</strong>. The question format below is different.
              <button class="btn small primary" id="use-detected">Use the format from the file</button></div>`;
        }
        if (chk.ok && sel.some((n, i) => n !== qnum(t, i))) {
          // Runs where answer-sheet and file numbers go up together.
          const runs = [];
          sel.forEach((n, i) => { const r = runs[runs.length - 1]; if (r && n === r.f2 + 1) { r.f2 = n; r.q2 = qnum(t, i); } else runs.push({ f1: n, f2: n, q1: qnum(t, i), q2: qnum(t, i) }); });
          const rng = (a, b) => (a === b ? `${a}` : `${a}–${b}`);
          body += `<p class="muted small">Numbering on the answer sheet: ${runs.map((r) => `Q${rng(r.q1, r.q2)} = file ${rng(r.f1, r.f2)}`).join(", ")}.${formatLocked(t) || sel.length !== L.questionChoices(t).length ? "" : ` <button class="btn small" id="use-file-nums">Number the sheet as in the file</button>`}</p>`;
        }
        const asFound = sel.length && formatSig(detectFormat(tex)) === formatSig(t.sections);
        if (!chk.ok) body += `<div class="notice bad small">${esc(chk.error)}</div>`;
        else if (!asFound) body += `<p class="good-txt small">found all ${p.questions.length} questions for the answer sheet ✓</p>`;
      }
      const pins = picPinned(t);
      if (chk.ok && pins.length && L.versionLabels(t).length > 1) body += `<p class="muted small">Q${pins.map((x) => qnum(t, x - 1)).join(", Q")} ${pins.length > 1 ? "are pictures with their numbers" : "is a picture with its number"} inside, so ${pins.length > 1 ? "they stay" : "it stays"} in place when shuffling.</p>`;
      if (chk.ok && L.versionLabels(t).length > 1) {
        const nb = new Set(p.questions.map((q) => q.block)).size;
        if (nb > 1) body += `<p class="muted small">Your file has ${nb} groups of questions separated by headings or instructions (${groupRanges(p, t).join(", ")}). Shuffle keeps each question inside its group.</p>`;
      }
      if (chk.ok && chk.warnings.length) body += `<div class="notice small">${chk.warnings.slice(0, 4).map(esc).join("<br>")}${chk.warnings.length > 4 ? `<br>…and ${chk.warnings.length - 4} more` : ""}</div>`;
      if (tex.kind === "pdf" && L.versionLabels(t).length > 1 && items.length) body += `<p class="muted small">A PDF can't be rearranged, so MultiGrader can't make reordered copies of it. Upload the Word or LaTeX file to get one for each version.</p>`;
      if (p.questions.length) {
        body += `<details class="help"><summary>Answer-sheet questions found in the file (${p.questions.length})</summary><ol class="tex-list">${p.questions.map((q, i) => `<li>${i && q.block !== p.questions[i - 1].block ? `<span class="tex-break"></span>` : ""}${q.num !== qnum(t, i) ? `<span class="muted">(file ${q.num})</span> ` : ""}${esc(q.preview || "(empty)")}${q.key || q.correctIdx.length ? ` <span class="muted">· answer ${esc(q.key ? q.key.join(q.keyAll ? "+" : "") : q.correctIdx.map((x) => "ABCDEF"[x]).join("+"))}</span>` : ""}${q.kind ? ` <span class="muted">· ${esc(typeName(q.kind))}</span>` : q.choices ? ` <span class="muted">· ${q.choices} choices</span>` : ""}</li>`).join("")}</ol></details>`;
      }
    }
    el.innerHTML = `
      <h2>Upload your Word, LaTeX or PDF file here</h2>
      <p class="muted small">Optional. Upload your test (Version A) as a Word (<code>.docx</code>), LaTeX (<code>.tex</code>) or PDF file, and MultiGrader sets up the question format from its multiple-choice questions (leaving out free-response questions). You can still modify the format below. For Word or LaTeX files, scroll down past Answer Key to generate new versions with questions in a different order.</p>
      <div class="drop-zone" id="src-drop">
        <label class="btn" for="tex-in">${tex ? "Upload a different file…" : "Upload your test (.docx, .tex or .pdf)…"}</label>
        <span class="muted small">or drag and drop the file here</span>
        ${tex ? `<button type="button" class="btn ghost danger" id="src-remove" title="Remove ${esc(tex.name)} from this test${formatLocked(t) ? "" : " and clear the question format and answer key it set up"}">✕ Remove uploaded file</button>` : ""}
        <input type="file" id="tex-in" accept=".tex,.docx,.pdf,text/x-tex,application/x-tex,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="visually-hidden" />
      </div>
      ${body}`;

    const texIn = $("#tex-in");
    // A file chosen with the button, or dropped anywhere on this card.
    const useFile = async (f) => {
      if (!f) return;
      if (/\.doc$/i.test(f.name)) {
        alert("Older Word files (.doc) can't be read. In Word, choose File → Save As → Word Document (.docx), then upload that file. Equations and pictures are kept.");
        return;
      }
      let tex;
      const head = new Uint8Array(await f.slice(0, 4).arrayBuffer());
      if (/\.pdf$/i.test(f.name) || String.fromCharCode(...head) === "%PDF") {
        const status = document.createElement("p");
        status.className = "muted small pdf-status";
        status.textContent = "Reading the PDF…";
        $("#src-drop", el).after(status);
        try {
          const o = await MGPdfRead.open(await f.arrayBuffer(), (label, frac) => { status.textContent = `${label}${frac ? ` ${Math.round(frac * 100)}%` : ""}`; });
          tex = { kind: "pdf", name: f.name, doc: o.doc, found: MGDocx.findItems(o.doc), ocr: o.ocr, picOcr: o.picOcr, pageBox: o.pageBox, hasText: o.hasText };
        } catch (e) {
          status.remove();
          alert("Couldn't read that PDF: " + e.message);
          return;
        }
      } else if (/\.docx$/i.test(f.name) || (head[0] === 0x50 && head[1] === 0x4b)) {
        try {
          const doc = await MGDocx.open(await f.arrayBuffer());
          tex = { kind: "docx", name: f.name, doc, found: MGDocx.findItems(doc) };
        } catch (e) {
          alert("Couldn't read that Word file: " + e.message);
          return;
        }
      } else {
        const text = await f.text();
        tex = { kind: "tex", name: f.name, text, full: MGLatex.parse(text) };
      }
      ui(t).tex = tex;
      track("file-uploaded-" + tex.kind + (tex.ocr ? "-scan" : ""));
      // A new test takes its format from the file; one that already has a
      // key keeps its format, and the file's questions are matched to it.
      const auto = canSetFormat(t);
      tex.sel = guessSel(srcItems(tex), auto ? null : L.questionChoices(t).length);
      srcParse(tex);
      rememberFile(t, tex, f);
      // A PDF can't be rearranged, so a test made from one has no versions.
      let verOff = "";
      if (tex.kind === "pdf" && L.versionLabels(t).length > 1 && !formatLocked(t)) {
        t.versionCount = 1;
        saveSoon(t);
        updateRanges(t);
        verOff = " Versions are turned off: a PDF can't be rearranged.";
      }
      if (auto && tex.parsed.questions.length) {
        const r = applyDetected(t);
        toast(`Question format set from the file: ${fmtText(r.secs)}.${verOff}`);
      } else {
        if (verOff) toast(verOff.trim());
        const chk2 = texCheck(t);
        if (chk2 && chk2.ok) { t.texBlocks = tex.parsed.questions.map((q) => q.block); fillKeyBlanks(t, chk2); saveSoon(t); }
      }
      refreshAll(t);
    };
    texIn.onchange = () => { const f = texIn.files[0]; texIn.value = ""; useFile(f); };
    el.ondragover = (e) => { if ([...(e.dataTransfer.types || [])].includes("Files")) { e.preventDefault(); el.classList.add("drag"); } };
    el.ondragleave = (e) => { if (!el.contains(e.relatedTarget)) el.classList.remove("drag"); };
    el.ondrop = (e) => { e.preventDefault(); el.classList.remove("drag"); useFile(e.dataTransfer.files[0]); };
    const ss = $("#src-sel");
    if (ss) ss.onchange = () => {
      const tex = ui(t).tex;
      const nums = new Set(srcItems(tex).map((it) => it.num));
      const follow = !formatLocked(t) && (stillFromFile(t, tex) || canSetFormat(t));
      tex.sel = parseNumRanges(ss.value).filter((n) => nums.has(n));
      srcParse(tex);
      if (t.srcFile && t.srcFile.name === tex.name) { t.srcFile.sel = tex.sel; saveSoon(t); }
      if (follow && tex.parsed.questions.length) applyDetected(t);
      else {
        const chk2 = texCheck(t);
        if (chk2 && chk2.ok) { t.texBlocks = tex.parsed.questions.map((q) => q.block); fillKeyBlanks(t, chk2); saveSoon(t); }
      }
      refreshAll(t);
    };
    // Removing the file also clears the question format and key it set up,
    // unless sheets were printed (then the format must stay so they scan).
    const rmf = $("#src-remove");
    if (rmf) rmf.onclick = () => {
      const name = ui(t).tex.name;
      const locked = formatLocked(t);
      const hasFmt = t.sections.length > 0;
      if (!confirm(locked ? `Remove ${name} from this test?\n\nAnswer sheets were already printed, so the question format and answer key stay as they are (or those sheets wouldn't scan).`
        : `Remove ${name} from this test?${hasFmt ? "\n\nThe question format and answer key are cleared too, so you can start again or upload another file." : ""}`)) return;
      delete ui(t).tex;
      if (ui(t).undo) delete ui(t).undo;
      St.deleteImage(fileKey(t));
      St.deleteImage(pdfKey(t));
      delete t.srcFile;
      if (!locked) {
        t.sections = [];
        setQuestionNumbers(t, []);
        delete t.versionOrders; delete t.versionLocks; delete t.fixedQuestions; delete t.texBlocks;
      }
      saveSoon(t);
      track("file-removed");
      refreshAll(t);
      renderFormat(t);
      toast(locked ? `Removed ${name}. The question format and key are unchanged.` : `Removed ${name}${hasFmt ? " and cleared the question format" : ""}.`);
    };
    const ufn = $("#use-file-nums");
    if (ufn) ufn.onclick = () => { setQuestionNumbers(t, ui(t).tex.sel.slice()); saveSoon(t); refreshAll(t); renderFormat(t); };
    const udu = $("#use-detected-unlock");
    if (udu) udu.onclick = () => {
      const n = St.scansFor(t).length;
      const hasKey = St.flatKey(t).some(Boolean) && !stillFromFile(t, ui(t).tex);
      if (!confirm(`Use the question format found in the file?\n\nSheets you've already printed for this test will no longer scan, so you'll need to print them again.${n ? `\n\nThe ${n} sheet(s) already scanned are kept, but their answers may no longer line up with the new questions.` : ""}${hasKey ? "\n\nThe current answer key will be replaced." : ""}`)) return;
      St.resetFormat(t);
      const r = applyDetected(t);
      refreshAll(t);
      toast(`Question format set from the file: ${fmtText(r.secs)}. Print the answer sheets again.`);
    };
    const ud = $("#use-detected");
    if (ud) ud.onclick = () => {
      if (St.flatKey(t).some(Boolean) && !stillFromFile(t, ui(t).tex) && !confirm("Use the question format found in the file? The current format and answer key will be replaced.")) return;
      const r = applyDetected(t);
      refreshAll(t);
      toast(`Question format set from the file: ${fmtText(r.secs)}.`);
    };
  }

  function renderVersions(t) {
    const el = $("#versions-card");
    if (!el) return;
    const labels = L.versionLabels(t);
    const locked = formatLocked(t);
    const ranges = sectionRanges(t);
    const pdf = isPdfTest(t);
    el.classList.toggle("off", pdf);
    el.innerHTML = `
      <h2>Versions (new question order, same answer choices)</h2>
      ${pdf ? `<div class="notice ver-pdf"><strong>Versions aren't available for a test uploaded as a PDF.</strong> MultiGrader can't reliably rearrange the questions in a PDF, so it can't make a reordered copy for each version.
        To make versions, upload your test as a Word (<code>.docx</code>) or LaTeX (<code>.tex</code>) file above instead.${labels.length > 1 ? " The versions below were set up before the PDF and are kept, so the printed sheets still scan." : ""}</div>` : ""}
      <div class="ver-body" ${pdf ? "inert" : ""}>
      <div class="form-row">
        <label>Number of versions <span class="muted small">(locked once answer sheets are printed)</span>
          <select id="v-count" ${locked ? "disabled" : ""}>${L.VERSION_LABELS.map((l, i) => `<option value="${i + 1}" ${labels.length === i + 1 ? "selected" : ""}>${i === 0 ? "1 (no versions)" : `${i + 1} (A–${l})`}</option>`).join("")}</select>
        </label>
      </div>
      ${labels.length < 2 ? `<p class="muted small">Same questions, different order. Each sheet gets a VERSION row for students to bubble, each sheet is graded with its version's key, and results and item analysis use Version A's question numbers.</p>` : `
      ${pdf || ui(t).tex ? "" : `<p class="muted small">To get a reordered copy of your test file for each version, upload the Word or LaTeX file above.</p>`}
      <div class="form-row tex-fixed">
        <label class="grow">(Optional) Keep these questions in the same position when shuffling
          <input id="tex-fixed" value="${esc((t.fixedQuestions || []).map((x) => qnum(t, x - 1)).join(" "))}" placeholder="e.g. 12 13 14" inputmode="numeric" /></label>
      </div>
      ${labels.slice(1).map((v) => {
        const vLocked = verLocked(t, v);
        const canUndo = !vLocked && ui(t).undo && ui(t).undo[v] !== undefined;
        return `
        <div class="ver-block ${vLocked ? "locked" : ""}" data-v="${v}">
          <div class="ver-head"><strong>Version ${v}</strong>
            ${vLocked
              ? `<span class="pill lock-pill">Order locked</span>
                 <button class="btn small ghost" data-unlock>Unlock…</button>`
              : `<button class="btn small" data-shuffle>Shuffle</button>
                 ${canUndo ? `<button class="btn small ghost" data-undo title="Go back to the order before the last change">↶ Undo</button>` : ""}
                 <button class="btn small ghost" data-same>Same as A</button>
                 <button class="btn small" data-lock title="Keep this order: Shuffle and editing are turned off until you unlock">Lock order</button>`}
            ${ui(t).tex && ui(t).tex.kind !== "pdf" ? `<span class="spacer"></span><button class="btn small primary" data-texdl ${texCheck(t).ok ? "" : "disabled"}>⬇ Version ${v} ${ui(t).tex.kind === "docx" ? ".docx" : ".tex"}</button>` : ""}</div>
          ${t.sections.map((s, si) => {
            const r = ranges[si];
            if (!r.n) return "";
            const o = St.sectionOrder(t, v, s);
            return `<div class="ver-sec" data-si="${si}">
              <span class="ver-range">${v} ${qspan(t, r)}</span>
              <input class="ver-order" value="${o.map((x) => qnum(t, x + r.start)).join(" ")}" spellcheck="false" autocomplete="off" inputmode="numeric" ${vLocked ? 'readonly title="Unlock this version to change its order"' : ""} />
              <span class="ver-msg small"></span></div>`;
          }).join("")}
          <div class="ver-key small"><span class="muted">Version ${v} key:</span> <span class="vk-list">${versionKeyText(t, v)}</span></div>
        </div>`;
      }).join("")}`}
      </div>`;

    const fx = $("#tex-fixed");
    if (fx) fx.oninput = () => {
      const n = L.questionChoices(t).length;
      // Typed as printed; stored from 1.
      t.fixedQuestions = [...new Set((fx.value.match(/\d+/g) || []).map((x) => qpos(t, Number(x))).filter((x) => x >= 1 && x <= n))];
      saveSoon(t);
    };
    const vc = $("#v-count");
    vc.onchange = () => {
      t.versionCount = +vc.value;
      saveSoon(t); updateRanges(t); renderVersions(t); renderUpload(t); updatePreview(t);
    };
    $$(".ver-block", el).forEach((blk) => {
      const v = blk.dataset.v;
      $$(".ver-sec", blk).forEach((row) => {
        const sec = t.sections[+row.dataset.si];
        const r = ranges[+row.dataset.si];
        const inp = $(".ver-order", row), msg = $(".ver-msg", row);
        if (verLocked(t, v)) return;
        inp.onfocus = () => rememberOrder(t, v);
        inp.oninput = () => {
          // Typed as printed; worked with from 1 (a number not on the sheet: -1).
          const nums = (inp.value.match(/\d+/g) || []).map((x) => qpos(t, Number(x)) || -1);
          const want = Array.from({ length: r.n }, (_, i) => r.start + 1 + i);
          const missing = want.filter((x) => !nums.includes(x));
          const dup = [...new Set(nums.filter((x, i) => nums.indexOf(x) !== i))];
          const bad = nums.filter((x) => x < r.start + 1 || x > r.end + 1);
          if (!missing.length && !dup.length && !bad.length && nums.length === r.n) {
            St.setSectionOrder(t, v, sec, nums.map((x) => x - r.start - 1));
            const blocks = texBlocks(t);
            const crossing = blocks ? nums.filter((x, k) => blocks[x - 1] !== blocks[r.start + k]) : [];
            msg.innerHTML = crossing.length
              ? `<span class="warn-txt">✓ saved, but Q${crossing.map((x) => qnum(t, x - 1)).join(", Q")} would move across a heading in your file</span>`
              : `<span class="good-txt">✓</span>`;
            inp.classList.remove("invalid");
            $(".vk-list", blk).innerHTML = versionKeyText(t, v);
            saveSoon(t);
          } else {
            const parts = [];
            const shown = (x) => (x > 0 ? qnum(t, x - 1) : "?");
            if (bad.length) parts.push(`not in this section: ${bad.map(shown).join(", ")}`);
            if (dup.length) parts.push(`repeated: ${dup.map(shown).join(", ")}`);
            if (missing.length) parts.push(`missing: ${missing.slice(0, 8).map(shown).join(", ")}${missing.length > 8 ? "…" : ""}`);
            msg.innerHTML = `<span class="bad-txt">${esc(parts.join("; "))}</span>`;
            inp.classList.add("invalid");
          }
        };
      });
      const dl = $("[data-texdl]", blk);
      // Downloading a version's file locks its order, so the file and the
      // key MultiGrader grades with can't drift apart.
      if (dl) dl.onclick = async () => {
        const ok = await (ui(t).tex.kind === "docx" ? downloadVersionDocx(t, v) : downloadVersionTex(t, v));
        if (ok) track("version-file-" + ui(t).tex.kind);
        if (!ok || verLocked(t, v)) return;
        t.versionLocks = t.versionLocks || {};
        t.versionLocks[v] = true;
        if (ui(t).undo) delete ui(t).undo[v];
        saveSoon(t); renderVersions(t);
        toast($("#toast").textContent + ` Version ${v}'s order is now locked to match the file.`);
      };
      const on = (sel, fn) => { const b = $(sel, blk); if (b) b.onclick = fn; };
      on("[data-shuffle]", () => {
        rememberOrder(t, v, true);
        shuffleVersion(t, v);
        saveSoon(t); renderVersions(t);
      });
      on("[data-same]", () => {
        rememberOrder(t, v, true);
        if (t.versionOrders) delete t.versionOrders[v];
        saveSoon(t); renderVersions(t);
      });
      on("[data-undo]", () => {
        const prev = ui(t).undo[v];
        t.versionOrders = t.versionOrders || {};
        if (prev) t.versionOrders[v] = prev; else delete t.versionOrders[v];
        delete ui(t).undo[v];
        saveSoon(t); renderVersions(t);
      });
      on("[data-lock]", () => {
        t.versionLocks = t.versionLocks || {};
        t.versionLocks[v] = true;
        if (ui(t).undo) delete ui(t).undo[v];
        saveSoon(t); renderVersions(t);
        toast(`Version ${v}'s order is locked. You can still download its file.`);
      });
      on("[data-unlock]", () => {
        const used = St.scansFor(t).filter((sc) => St.grade(t, sc).version === v).length;
        const msg = `Unlock Version ${v} so its order can change?` +
          (used ? `\n\n${used} scanned sheet${used > 1 ? "s are" : " is"} graded as Version ${v}. If you change the order, ${used > 1 ? "they" : "it"} will be regraded with the new order, which won't match the printed copies.` : "\n\nIf you've already printed or shared Version " + v + ", changing its order will make those copies not match the key.");
        if (!confirm(msg)) return;
        delete t.versionLocks[v];
        saveSoon(t); renderVersions(t);
      });
    });
  }

  let previewTimer;
  function updatePreview(t) {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      const el = $("#preview"), note = $("#preview-note");
      if (!el || !note) return; // left the Build page before the timer fired
      const cls = St.testSections(t)[0];
      el.innerHTML = L.renderSheetSVG(t, { testCode: t.code, sheetCode: 1, studentName: "Student Name", className: cls ? St.sectionLabel(cls) : "", date: fmtDate(t.date) });
      const lay = L.computeLayout(t);
      $("#preview-note").innerHTML = lay.error ? `<span class="bad-txt">${esc(lay.error)}</span>` : `Preview · Letter size · each student's sheet has their name and a code strip the scanner reads.`;
    }, 120);
  }

  /* ================================================================
   * ANSWER SHEETS (PDF)
   * ================================================================ */

  function viewPrint(t) {
    const classes = St.testSections(t);
    const course = St.testCourse(t);
    const lay = L.computeLayout(t);
    const sel = ui(t).print || (ui(t).print = { classes: classes.map((c) => c.id), student: "", blanks: 0, key: false });
    main.innerHTML = `
      ${testHeader(t, "print")}
      <div class="build-grid">
        <div class="build-main">
          <section class="card">
            <h2>Answer sheets</h2>
            ${lay.error ? `<div class="notice bad">${esc(lay.error)} <a href="#/test/${t.id}/build">Fix the format</a></div>` : ""}
            ${classes.length ? `
              <div class="field">
                <div class="label">Named sheets for</div>
                <div class="check-row">${classes.map((c) => `<label class="check"><input type="checkbox" data-pc="${c.id}" ${sel.classes.includes(c.id) ? "checked" : ""}/> ${esc(St.sectionName(c))} <span class="muted">(${c.students.length})</span></label>`).join("")}</div>
              </div>
              <div class="field">
                <label>Only one student (e.g. a reprint or make-up)
                  <select id="p-student"><option value="">— everyone in the ${classes.length > 1 ? "sections" : "course"} above —</option>
                    ${classes.map((c) => `<optgroup label="${esc(St.sectionName(c))}">${St.sortedStudents(c).map((s) => `<option value="${s.id}" ${sel.student === s.id ? "selected" : ""}>${esc(St.studentName(s))}</option>`).join("")}</optgroup>`).join("")}
                  </select></label>
              </div>`
            : `<div class="notice">This test isn't assigned to a course yet. <a href="#/test/${t.id}/build">Choose a course</a> to make named sheets, or make blank sheets below.</div>`}
            <div class="form-row">
              <label>Extra blank sheets <span class="muted small">(student writes their name)</span>
                <input id="p-blanks" type="number" min="0" max="60" value="${sel.blanks}" /></label>
            </div>
            <label class="check"><input type="checkbox" id="p-key" ${sel.key ? "checked" : ""}/> Include ${L.versionLabels(t).length > 1 ? "an answer-key sheet for each version" : "an answer-key sheet"}</label>
            <div class="print-go">
              <button class="btn primary big" id="p-pdf" ${lay.error ? "disabled" : ""}>⬇ Download PDF</button>
            </div>
            <p class="muted small">One page per student, letter-size. Print at <strong>Actual Size</strong> (100%).</p>
            <details class="help">
              <summary>Printing tips</summary>
              <ul>
                <li>Letter paper, portrait, one-sided. "Fit to page" also works: the scanner finds the four corner squares, so a slightly smaller sheet scans the same.</li>
                <li>Each sheet's code strip identifies the test <em>and</em> the student, so sheets can be scanned in any order, upside down, or mixed with other tests.</li>
                <li>Downloading a student's sheet again gives the same code, so either copy can be scanned.</li>
              </ul>
            </details>
          </section>
          ${St.isPrinted(t) ? `<section class="card"><h2>Sheets made so far</h2><p class="muted">${t.sheets.filter((s) => s.studentId).length} named sheet(s), ${t.sheets.filter((s) => !s.studentId).length} blank sheet(s).</p></section>` : ""}
        </div>
        <aside class="build-preview"><div class="card sticky"><h2>Preview</h2><div id="preview" class="sheet-preview"></div></div></aside>
      </div>`;

    const jobs = () => {
      const list = [];
      if (sel.student) {
        const f = St.findStudent(sel.student);
        if (f) list.push({ student: f.student, cls: f.cls });
      } else {
        for (const c of classes) if (sel.classes.includes(c.id)) for (const s of St.sortedStudents(c)) list.push({ student: s, cls: c });
      }
      return list;
    };
    const vlabels = L.versionLabels(t);
    const update = () => {
      const n = jobs().length + sel.blanks + (sel.key ? vlabels.length : 0);
      $("#p-pdf").textContent = n ? `⬇ Download PDF (${n} sheet${n === 1 ? "" : "s"})` : "⬇ Download PDF";
      $("#p-pdf").disabled = !!lay.error || n === 0;
      const first = jobs()[0];
      $("#preview").innerHTML = L.renderSheetSVG(t, {
        testCode: t.code, sheetCode: first ? 1 : 2,
        studentName: first ? St.studentName(first.student) : "", className: first ? St.sectionLabel(first.cls) : course ? course.name : "", date: fmtDate(t.date),
      });
    };
    $$("[data-pc]").forEach((cb) => (cb.onchange = () => { sel.classes = $$("[data-pc]").filter((x) => x.checked).map((x) => x.dataset.pc); update(); }));
    const ps = $("#p-student");
    if (ps) ps.onchange = () => { sel.student = ps.value; update(); };
    $("#p-blanks").oninput = (e) => { sel.blanks = Math.max(0, Math.min(60, parseInt(e.target.value, 10) || 0)); update(); };
    $("#p-key").onchange = (e) => { sel.key = e.target.checked; update(); };
    /* The sheets to produce (assigning sheet codes, which are saved). */
    const sheetOpts = () => {
      const date = fmtDate(t.date);
      const list = [];
      for (const j of jobs()) {
        const sh = St.sheetFor(t, j.student.id, j.cls.id);
        list.push({ testCode: t.code, sheetCode: sh.code, studentName: St.studentName(j.student), className: St.sectionLabel(j.cls), date });
      }
      // Blank sheets: the section if there's just one, otherwise the course.
      const blankCls = classes.length === 1 ? classes[0] : null;
      for (let i = 0; i < sel.blanks; i++) {
        const sh = St.newBlankSheet(t, blankCls && blankCls.id);
        list.push({ testCode: t.code, sheetCode: sh.code, className: blankCls ? St.sectionLabel(blankCls) : course ? course.name : "", date });
      }
      if (sel.key) {
        for (const v of vlabels) list.push({ testCode: t.code, sheetCode: L.SHEET_KEY, key: St.versionKey(t, v), version: vlabels.length > 1 ? v : null, date });
      }
      t.updatedAt = St.now();
      St.save();
      return list;
    };
    $("#p-pdf").onclick = async () => {
      const btn = $("#p-pdf");
      btn.disabled = true;
      const label = btn.textContent;
      btn.textContent = "Making PDF…";
      try {
        const blob = await MGPdf.sheetsToPDF(sheetOpts().map((o) => L.sheetOps(t, o)), { title: `${ttl(t)} — answer sheets` });
        track("answer-sheets-pdf");
        const name = `${safeFileName(ttl(t))} - answer sheets.pdf`;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        toast("PDF downloaded. Print it at <strong>Actual size</strong> (100%) for full-size sheets.");
      } catch (e) {
        alert("Couldn't make the PDF: " + e.message);
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    };
    update();
  }

  /* ================================================================
   * RESULTS
   * ================================================================ */

  /* A clickable column header that cycles: off → lowest first → highest first. */
  /* A clickable column header that cycles: off → ascending → descending → off.
   * state is { col, dir } for the table (one sorted column at a time). */
  function sortButton(id, label, state, col, notes, title) {
    const m = state && state.col === col ? state.dir : 0;
    const note = ["", notes[0], notes[1]][m];
    return `<button type="button" class="th-sort ${m ? "on" : ""}" id="${id}" title="${esc(title)}" aria-label="${esc(label)}: ${note || "not sorted"}. ${esc(title)}">` +
      `${esc(label)} <span class="sort-arrow">${["⇅", "▲", "▼"][m]}</span>${note ? `<span class="sort-note">${note}</span>` : ""}</button>`;
  }

  /* "Last, First" (or just the first name if there's no last name). */
  const lastFirst = (s) => (s.last ? `${s.last}, ${s.first}` : s.first);

  function viewResults(t) {
    // With the test file uploaded, hovering a question number in the item
    // analysis shows the question.
    const hasFile = !!(ui(t).tex || t.srcFile);
    if (!ui(t).tex && t.srcFile) restoreFile(t);
    const classes = St.testSections(t);
    const course = St.testCourse(t);
    // A section of this test's course by its own name; any other in full.
    const secName = (c) => (course && c.courseId === course.id ? St.sectionName(c) : St.sectionLabel(c));
    const vlabels = L.versionLabels(t);
    const hasV = vlabels.length > 1;
    const filter = ui(t).filter || "";
    const vfilter = hasV ? ui(t).vfilter || "" : "";
    const scans = St.scansFor(t);
    const roster = testRoster(t);
    const rows = scans.map((scan) => {
      const f = scan.studentId ? St.findStudent(scan.studentId) : null;
      const g = St.grade(t, scan);
      return { scan, student: f && f.student, cls: f && f.cls, g, nflag: St.flagCount(scan, g) };
    });
    // Sections to filter by: the test's, plus any a scanned student is in.
    const fclasses = classes.slice();
    for (const r of rows) if (r.cls && !fclasses.some((c) => c.id === r.cls.id)) fclasses.push(r.cls);
    const inFilter = (r) => (!filter || (r.cls && r.cls.id === filter)) && (!vfilter || r.g.version === vfilter);
    const named = rows.filter((r) => r.student && inFilter(r)).sort((a, b) => (a.student.last + a.student.first).localeCompare(b.student.last + b.student.first));
    // Blank sheets not matched to a student belong to no section: left out while a section is chosen.
    const unassigned = rows.filter((r) => !r.student && !filter && (!vfilter || r.g.version === vfilter));
    const leftOut = filter ? rows.filter((r) => !r.student && (!vfilter || r.g.version === vfilter)).length : 0;
    const scannedIds = new Set(rows.filter((r) => r.student).map((r) => r.student.id));
    const missing = vfilter ? [] : roster.filter((x) => !scannedIds.has(x.student.id) && (!filter || x.cls.id === filter));
    const graded = named.concat(unassigned);
    // Summary in points (e.g. 24.4/30) with the percent underneath.
    const pts = graded.map((r) => r.g.score).sort((a, b) => a - b);
    const possible = graded.length ? Math.max(...graded.map((r) => r.g.possible)) : 0;
    const mean = pts.length ? pts.reduce((a, b) => a + b, 0) / pts.length : NaN;
    const median = pts.length ? (pts[Math.floor((pts.length - 1) / 2)] + pts[Math.ceil((pts.length - 1) / 2)]) / 2 : NaN;
    const statBox = (v, label) => `<div class="stat"><div class="stat-n">${isFinite(v) && possible ? `${fmtPts(v)}<span class="muted">/${fmtPts(possible)}</span>` : "–"}</div>` +
      `<div class="stat-p">${isFinite(v) && possible ? pct((100 * v) / possible) : ""}</div><div class="stat-l">${label}</div></div>`;
    const fk = St.flatKey(t);
    const qc = L.questionChoices(t);
    const vcol = (r) => hasV ? `<td>${r.g.version}${r.g.versionInferred ? `<span class="warn-txt" title="Version not bubbled clearly; graded as the best-matching version">?</span>` : ""}</td>` : "";
    const ncols = 6 + (classes.length > 1 ? 1 : 0) + (hasV ? 1 : 0);
    // Raw scores, one per line, A–Z by last name (a blank line for anyone not
    // scanned), to paste into a spreadsheet column next to the same roster.
    const scoreColumn = () => {
      const latest = new Map();
      for (const r of named) { const o = latest.get(r.student.id); if (!o || (r.scan.scannedAt || 0) > (o.scan.scannedAt || 0)) latest.set(r.student.id, r); }
      const people = [...latest.values()].map((r) => ({ s: r.student, v: fmtPts(r.g.score) })).concat(missing.map((x) => ({ s: x.student, v: "" })));
      const key = (x) => `${x.s.last} ${x.s.first}`.toLowerCase();
      people.sort((a, b) => key(a).localeCompare(key(b)));
      return people;
    };
    // Class view: only whole-class numbers (no names, individual scores, high or low).
    const hide = scoresHidden();
    // Item analysis: per question, how many chose each letter, left it blank
    // or bubbled more than one, and the percent correct (unkeyed: none).
    const itemData = qc.map((ch, i) => {
      const ki = St.keyInfo(fk[i]);
      const counts = {};
      let blank = 0, multi = 0, correct = 0;
      for (const r of graded) {
        const it = r.g.items[i];
        if (!it) continue;
        if (!it.resp) blank++;
        else if (it.resp.length > 1 && !ki.all) multi++;
        else for (const c of it.resp) counts[c] = (counts[c] || 0) + 1;
        if (it.correct) correct++;
      }
      return { i, ch, ki, counts, blank, multi, p: fk[i] ? (100 * correct) / graded.length : NaN };
    });

    main.innerHTML = `
      ${testHeader(t, "results")}
      ${fclasses.length > 1 || hasV ? `<div class="results-top">
        ${fclasses.length > 1 ? `<div class="class-pick" role="group" aria-label="Section"><span class="class-pick-l">Section</span>${[{ id: "", label: "All sections" }].concat(fclasses.map((c) => ({ id: c.id, label: secName(c) }))).map((c) => `<button type="button" class="btn small ${filter === c.id ? "primary" : ""}" data-rcls="${c.id}" aria-pressed="${filter === c.id}">${esc(c.label)}</button>`).join("")}</div>` : ""}
        ${hasV ? `<label>Version <select id="r-vfilter"><option value="">All versions</option>${vlabels.map((v) => `<option value="${v}" ${vfilter === v ? "selected" : ""}>Version ${v}</option>`).join("")}</select></label>` : ""}
      </div>` : ""}
      <div class="results-actions">
        <button class="btn primary" id="r-hide" aria-pressed="${hide}" title="${hide ? "Show the student list, individual scores, high and low again" : "Hide the student list, individual scores, high and low, so you can show this page to the class"}">${hide ? "Show individual scores" : "Hide individual scores"}</button>
        ${hide ? "" : `<button class="btn" id="r-graded" ${graded.length ? "" : "disabled"} title="One graded copy per student to hand back: their own scanned sheet with the correct answers circled, ✓/✗ and their score">⬇ Graded copies of all bubble sheets (PDF)</button>
        <button class="btn" id="r-csv" ${graded.length ? "" : "disabled"} title="Each student's score and answers, one row per sheet, for a spreadsheet"><span>Download individual results <span class="nw">(CSV/<span class="wb"></span>Excel)</span></span></button>`}
        <button class="btn" id="r-ia-csv" ${graded.length ? "" : "disabled"} title="Per question: the key, percent correct, and how many chose each answer (no names)"><span>Download item analysis <span class="nw">(CSV/<span class="wb"></span>Excel)</span></span></button>
        <button class="btn" id="r-ia-pdf" ${graded.length ? "" : "disabled"} title="The item analysis table as a printable PDF (no names)">Download item analysis (PDF)</button>
      </div>
      ${leftOut ? `<p class="muted small">${leftOut} blank sheet${leftOut === 1 ? " isn't" : "s aren't"} matched to a student, so ${leftOut === 1 ? "it's" : "they're"} not in any section and left out here. Choose <strong>All sections</strong> to match ${leftOut === 1 ? "it" : "them"}.</p>` : ""}
      ${fk.some((k) => !k) ? `<div class="notice">The answer key is incomplete (${fk.filter(Boolean).length}/${fk.length}). Unkeyed questions aren't scored. <a href="#/test/${t.id}/build">Finish the key</a></div>` : ""}
      <div class="stats ${hide ? "class-view" : ""}">
        ${roster.length && !vfilter
          // Students scanned out of the class; unmatched blank sheets listed separately.
          ? (() => {
              // Count each student once, out of the class size (current filter).
              const studentsIn = new Set(named.map((r) => r.student.id)).size;
              const classSize = studentsIn + missing.length;
              const extra = named.length - studentsIn;
              const notes = [];
              if (unassigned.length) notes.push(`+ ${unassigned.length} unmatched blank sheet${unassigned.length === 1 ? "" : "s"}`);
              if (extra) notes.push(`${extra} student${extra === 1 ? " has" : "s have"} 2+ sheets`);
              const byHand = named.filter((r) => r.scan.manual).length;
              return `<div class="stat"><div class="stat-n">${studentsIn}<span class="muted">/${classSize}</span></div>
              <div class="stat-p ${notes.length ? "warn-txt" : ""}">${notes.join("; ")}</div>${byHand ? `<div class="stat-p muted small">${byHand} entered by hand</div>` : ""}
              <div class="stat-l">students scanned</div></div>`;
            })()
          : `<div class="stat"><div class="stat-n">${graded.length}</div><div class="stat-p"></div><div class="stat-l">sheets scanned</div></div>`}
        ${statBox(mean, "mean")}
        ${statBox(median, "median")}
        ${hide ? "" : `${statBox(pts.length ? pts[pts.length - 1] : NaN, "high")}
        ${statBox(pts.length ? pts[0] : NaN, "low")}`}
      </div>

      ${hide ? "" : `<section class="card">
        <h2>Students</h2>
        ${graded.length === 0 && missing.length === 0 ? `<p class="muted">Nothing scanned yet. Go to <a href="#/test/${t.id}/scan">3 · Scan</a>.</p>` : `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>${sortButton("name-sort", "Student", ui(t).studentSort, "name", ["A–Z", "Z–A"], "Sort by last name: A–Z, Z–A, or back to the usual order")}</th>${classes.length > 1 ? "<th>Section</th>" : ""}${hasV ? "<th>Ver.</th>" : ""}<th class="num"><span class="th-score">${named.length ? `<button type="button" class="th-copy" id="r-copy" title="Copy scores: each student's raw score, one per line, A–Z by last name (a blank line for anyone not scanned), to paste into a spreadsheet column" aria-label="Copy scores">copy</button>` : ""}${sortButton("student-sort", "Score", ui(t).studentSort, "score", ["lowest first", "highest first"], "Sort by score: lowest first, highest first, or back to name order")}</span></th><th class="num">%</th><th>Check</th><th>Scanned</th><th></th></tr></thead>
          <tbody>
            ${(() => {
              const rowHTML = (r) => r.student ? `<tr>
              <td>${esc(lastFirst(r.student))}</td>${classes.length > 1 ? `<td>${esc(secName(r.cls))}</td>` : ""}${vcol(r)}
              <td class="num">${fmtPts(r.g.score)}/${fmtPts(r.g.possible)}</td><td class="num"><strong>${pct(r.g.pct)}</strong></td>
              <td>${r.nflag ? `<span class="pill warn">${r.nflag} to check</span>` : ""}${Object.keys(r.scan.overrides || {}).length || r.scan.versionOverride ? `<span class="pill">edited</span>` : ""}</td>
              <td class="muted small">${r.scan.manual ? `entered by hand · ${fmtTime(r.scan.updatedAt || r.scan.scannedAt)}` : fmtTime(r.scan.scannedAt)}</td>
              <td>${r.scan.manual ? `<button class="btn small" data-review="${r.scan.id}" title="Change the answers typed in for this student">Edit</button>` : `<button class="btn small" data-review="${r.scan.id}">Review</button>`}</td></tr>` : `<tr class="unassigned">
              <td><em>Blank sheet #${r.scan.sheetCode}</em> → <select data-assign="${r.scan.id}"><option value="">who is this?</option>${roster.map((x) => `<option value="${x.student.id}">${esc(lastFirst(x.student))}</option>`).join("")}</select></td>${classes.length > 1 ? "<td></td>" : ""}${vcol(r)}
              <td class="num">${fmtPts(r.g.score)}/${fmtPts(r.g.possible)}</td><td class="num"><strong>${pct(r.g.pct)}</strong></td>
              <td>${r.nflag ? `<span class="pill warn">${r.nflag} to check</span>` : ""}</td>
              <td class="muted small">${fmtTime(r.scan.scannedAt)}</td>
              <td><button class="btn small" data-review="${r.scan.id}">Review</button></td></tr>`;
              // Default: by last name, blank sheets after. Or sorted by name / score.
              const st = ui(t).studentSort;
              const list = named.concat(unassigned);
              const nameKey = (r) => (r.student ? `${r.student.last} ${r.student.first}`.toLowerCase() : "\uffff" + String(r.scan.sheetCode).padStart(5, "0"));
              if (st && st.col === "score") list.sort((a, b) => (st.dir === 1 ? a.g.pct - b.g.pct : b.g.pct - a.g.pct) || list.indexOf(a) - list.indexOf(b));
              if (st && st.col === "name") list.sort((a, b) => (st.dir === 1 ? 1 : -1) * nameKey(a).localeCompare(nameKey(b)));
              return list.map(rowHTML).join("");
            })()}
            ${missing.map((x) => `<tr class="missing"><td>${esc(lastFirst(x.student))}</td>${classes.length > 1 ? `<td>${esc(secName(x.cls))}</td>` : ""}<td colspan="${ncols - 2 - (classes.length > 1 ? 1 : 0)}" class="muted">not scanned</td><td><button type="button" class="linkish small manual-btn" data-manual="${x.student.id}" title="Sheet lost? Type in ${esc(x.student.first)}'s answers so they count in the scores and item analysis">manual entry</button></td></tr>`).join("")}
          </tbody>
        </table></div>`}
      </section>
      ${scans.length ? `<div class="results-del"><button class="btn ghost danger small" id="r-del-all" title="Delete every scanned sheet of this test (the test, key and printed sheets stay)">Delete all scans (${scans.length})</button></div>` : ""}`}

      ${graded.length ? `<section class="card">
        <h2>Item analysis</h2>
        ${hasV || !hide ? `<p class="muted small">${hasV ? "Questions are numbered as on Version A. " : ""}${hide ? "" : "Click an individual response to see which students bubbled that letter."}</p>` : ""}
        <div class="table-wrap"><table class="table items">
          <thead><tr><th>${sortButton("q-sort", "Q", ui(t).itemSort, "q", ["1 → last", "last → 1"], "Sort by question number: first to last, last to first, or back to question order")}</th><th>Key</th><th class="num">${sortButton("item-sort", "Correct", ui(t).itemSort, "pct", ["lowest first", "highest first"], "Sort by percent correct: lowest first, highest first, or back to question order")}</th><th>Responses</th></tr></thead>
          <tbody>${(() => {
            const items = itemData.slice();
            // Default: question order. Or by question number / % correct (unkeyed last).
            const st = ui(t).itemSort;
            if (st && st.col === "pct") items.sort((a, b) => (isNaN(a.p) - isNaN(b.p)) || (st.dir === 1 ? a.p - b.p : b.p - a.p) || a.i - b.i);
            if (st && st.col === "q" && st.dir === 2) items.reverse();
            // Each response is a button; clicking it lists who gave that answer.
            const open = hide ? null : ui(t).itemOpen;
            const isOpen = (i, c) => open && open.q === i && open.c === c;
            // In class view the counts are plain labels (no list of names).
            if (hide) {
              const bar = (i, c, n, isKey) => `<span class="resp ${isKey ? "key" : ""}"><b>${esc(c)}</b> ${n}<i style="width:${(100 * n) / graded.length}%"></i></span>`;
              const other = (i, c, label, n) => `<span class="resp other">${label} ${n}</span>`;
              return items.map(({ i, ch, ki, counts, blank, multi, p }) => `<tr class="${fk[i] && p < 50 ? "hard" : ""}"><td>${hasFile ? `<span class="qv" data-qv="${i}" tabindex="0">${qnum(t, i)}</span>` : qnum(t, i)}</td><td>${esc(St.keyText(fk[i]) || "—")}${ki.all ? ` <span class="pill">all</span>` : ""}</td><td class="num">${pct(p)}</td>
                <td class="resp-cell">${ch.map((c) => bar(i, c, counts[c] || 0, ki.letters.includes(c))).join("")}${blank ? other(i, "blank", "blank", blank) : ""}${multi ? other(i, "multiple", "multiple", multi) : ""}</td></tr>`).join("");
            }
            const bar = (i, c, n, isKey) => `<button type="button" class="resp ${isKey ? "key" : ""} ${isOpen(i, c) ? "open" : ""}" data-iq="${i}" data-ic="${esc(c)}" title="${n} chose ${esc(c)}: click to see who"><b>${esc(c)}</b> ${n}<i style="width:${(100 * n) / graded.length}%"></i></button>`;
            const other = (i, c, label, n) => `<button type="button" class="resp other ${isOpen(i, c) ? "open" : ""}" data-iq="${i}" data-ic="${c}" title="click to see who">${label} ${n}</button>`;
            const who = (i, c, ki) => {
              const match = (resp) => (c === "blank" ? !resp : c === "multiple" ? resp.length > 1 && !ki.all : ki.all ? resp.includes(c) : resp === c);
              const list = graded.filter((r) => r.g.items[i] && match(r.g.items[i].resp))
                .map((r) => ({ r, name: r.student ? lastFirst(r.student) : `Blank sheet #${r.scan.sheetCode}`, sort: r.student ? (r.student.last + " " + r.student.first).toLowerCase() : "~" + r.scan.sheetCode }))
                .sort((a, b) => a.sort.localeCompare(b.sort));
              const what = c === "blank" ? "left it blank" : c === "multiple" ? "bubbled more than one answer" : ki.all ? `bubbled ${esc(c)}` : `answered ${esc(c)}`;
              return `<tr class="who-row"><td colspan="4"><div class="who">
                <strong>Q${qnum(t, i)}: ${list.length} ${what}</strong>
                ${list.length ? `<div class="who-names">${list.map(({ r, name }) => `<button type="button" class="who-name" data-review="${r.scan.id}" title="Open ${esc(name)}'s sheet">${esc(name)}${(ki.all || c === "multiple") && r.g.items[i].resp.length > 1 ? ` <span class="muted">(${esc(r.g.items[i].resp.split("").join(", "))})</span>` : ""}${hasV ? ` <span class="muted">· ${r.g.version}</span>` : ""}</button>`).join("")}</div>` : ""}
              </div></td></tr>`;
            };
            return items.map(({ i, ch, ki, counts, blank, multi, p }) => `<tr class="${fk[i] && p < 50 ? "hard" : ""}"><td>${hasFile ? `<span class="qv" data-qv="${i}" tabindex="0">${qnum(t, i)}</span>` : qnum(t, i)}</td><td>${esc(St.keyText(fk[i]) || "—")}${ki.all ? ` <span class="pill">all</span>` : ""}</td><td class="num">${pct(p)}</td>
              <td class="resp-cell">${ch.map((c) => bar(i, c, counts[c] || 0, ki.letters.includes(c))).join("")}${blank ? other(i, "blank", "blank", blank) : ""}${multi ? other(i, "multiple", "multiple", multi) : ""}</td></tr>
              ${open && open.q === i ? who(i, open.c, ki) : ""}`).join("");
          })()}</tbody>
        </table></div>
      </section>` : ""}`;

    // Between Students and Item analysis: delete every scan of this test, e.g. after a practice run.
    if ($("#r-del-all")) {
      $("#r-del-all").onclick = () => {
        const n = scans.length;
        if (!confirm(`Delete all ${n} scanned sheet${n === 1 ? "" : "s"} of “${ttl(t)}”${fclasses.length > 1 ? ", in every section" : ""}? The test, its answer key and the printed sheets are kept, so you can scan again. This can't be undone.`)) return;
        St.deleteScansFor(t);
        toast(`Deleted ${n} scan${n === 1 ? "" : "s"}`);
        viewResults(t);
      };
    }
    $("#r-hide").onclick = () => { setScoresHidden(!hide); viewResults(t); };
    $$("[data-rcls]").forEach((b) => (b.onclick = () => { ui(t).filter = b.dataset.rcls; ui(t).itemOpen = null; viewResults(t); }));
    const rerender = () => { const y = window.scrollY; viewResults(t); window.scrollTo(0, y); }; // stay at the table
    // Sort headers: click the same column to go ascending → descending → off;
    // clicking another column starts sorting by that one.
    const cycle = (key, col) => {
      const s = ui(t)[key];
      ui(t)[key] = s && s.col === col ? (s.dir === 1 ? { col, dir: 2 } : null) : { col, dir: 1 };
      rerender();
    };
    for (const [id, key, col] of [["item-sort", "itemSort", "pct"], ["q-sort", "itemSort", "q"], ["student-sort", "studentSort", "score"], ["name-sort", "studentSort", "name"]]) {
      const b = $("#" + id);
      if (b) b.onclick = () => cycle(key, col);
    }
    $$("[data-iq]").forEach((b) => (b.onclick = () => {
      const q = +b.dataset.iq, c = b.dataset.ic, o = ui(t).itemOpen;
      ui(t).itemOpen = o && o.q === q && o.c === c ? null : { q, c };
      rerender();
    }));
    const vf = $("#r-vfilter");
    if (vf) vf.onchange = () => { ui(t).vfilter = vf.value; viewResults(t); };
    $$("[data-review]").forEach((b) => (b.onclick = () => openReview(b.dataset.review, () => viewResults(t))));
    wireQuestionPeek(t);
    $$("[data-manual]").forEach((b) => (b.onclick = () => {
      const scan = St.addManualScan(t, b.dataset.manual);
      track("manual-entry");
      openReview(scan.id, () => viewResults(t));
    }));
    $$("[data-assign]").forEach((s) => (s.onchange = () => {
      const scan = St.db.scans.find((x) => x.id === s.dataset.assign);
      if (!s.value) return;
      const other = St.db.scans.find((x) => x.testId === t.id && x.studentId === s.value && x.id !== scan.id);
      if (other && !confirm("That student already has a scanned sheet for this test. Keep both?")) { s.value = ""; return; }
      scan.studentId = s.value; scan.updatedAt = St.now();
      St.save(); viewResults(t);
    }));
    if (hide) return;
    $("#r-graded").onclick = async () => {
      const btn = $("#r-graded");
      const label = btn.textContent;
      btn.disabled = true;
      btn.textContent = "Making PDF…";
      try {
        const date = fmtDate(t.date);
        // Use each student's own scanned sheet when its image is on this
        // device; otherwise draw a clean copy.
        const pages = [];
        let drawn = 0;
        for (const r of graded) {
          const o = {
            title: ttl(t), date,
            studentName: r.student ? St.studentName(r.student) : `Blank sheet #${r.scan.sheetCode}`,
            className: r.cls ? St.sectionLabel(r.cls) : course ? course.name : "",
            version: hasV ? r.g.version : null,
            items: r.g.byPos.map((it) => ({ resp: it.resp, key: it.key, correct: it.correct, edited: !!(r.scan.overrides && r.scan.overrides[it.pos] != null) })),
            score: r.g.score, possible: r.g.possible, pct: r.g.pct,
          };
          const blob = await St.getImage(r.scan.id);
          const bytes = blob ? await whitenScan(blob) : null;
          if (bytes && MGPdf.jpegInfo(bytes)) pages.push(L.gradedScanOps(t, { ...o, image: bytes, offsets: r.scan.offsets }));
          else { pages.push(L.gradedSheetOps(t, o)); if (!r.scan.manual) drawn++; }
        }
        const blob = await MGPdf.sheetsToPDF(pages, { title: `${ttl(t)} — graded copies` });
        track("graded-copies-pdf");
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${safeFileName(ttl(t))} - graded copies.pdf`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        const unchecked = graded.filter((r) => r.nflag).length;
        toast(`Downloaded ${pages.length} graded cop${pages.length === 1 ? "y" : "ies"}.` +
          (drawn ? ` ${drawn} ${drawn === 1 ? "was" : "were"} drawn instead of using the scan, because ${drawn === 1 ? "its scan image isn't" : "their scan images aren't"} on this device.` : "") +
          (unchecked ? ` Note: ${unchecked} still ha${unchecked === 1 ? "s" : "ve"} answers marked “to check”.` : ""));
      } catch (e) {
        alert("Couldn't make the PDF: " + e.message);
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    };
    if ($("#r-copy")) $("#r-copy").onclick = async () => {
      const people = scoreColumn();
      const text = people.map((x) => x.v).join("\n");
      try { await navigator.clipboard.writeText(text); }
      catch (e) {
        // Older browsers: copy from a hidden text box.
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); } catch (e2) { /* shown below */ }
        ta.remove();
      }
      const cb = $("#r-copy");
      cb.classList.add("done");
      cb.textContent = "copied";
      setTimeout(() => { cb.classList.remove("done"); cb.textContent = "copy"; }, 1500);
      const blanks = people.filter((x) => !x.v).length;
      toast(`Copied ${people.length - blanks} score${people.length - blanks === 1 ? "" : "s"}${filter ? ` for ${esc(secName(fclasses.find((c) => c.id === filter)) || "this section")}` : ""}, one per line${blanks ? ` (${blanks} blank for not scanned)` : ""}. Paste into a spreadsheet column.`);
      track("results-copy-scores");
    };
    // Item analysis downloads (for the section and version shown).
    const iaWhat = [filter ? secName(fclasses.find((c) => c.id === filter)) : "", vfilter ? `Version ${vfilter}` : ""].filter(Boolean).join(", ");
    const iaName = (ext) => `${safeFileName(ttl(t))} item analysis${iaWhat ? " - " + safeFileName(iaWhat) : ""}.${ext}`;
    const iaKey = (k) => { const { letters, all } = St.keyInfo(k); return letters.length > 1 ? (all ? `${letters.split("").join("+")} (all)` : letters.split("").join(" or ")) : letters; };
    const iaCsv = $("#r-ia-csv");
    if (iaCsv) iaCsv.onclick = () => {
      // One column per answer letter in use (in order), then blank and multiple.
      const letters = [];
      for (const ch of qc) for (const c of ch) if (!letters.includes(c)) letters.push(c);
      const lines = [["Q", "Key", "Percent correct", ...letters, "Blank", "Multiple"]];
      for (const d of itemData) lines.push([String(qnum(t, d.i)), iaKey(fk[d.i]), isNaN(d.p) ? "" : String(Math.round(d.p * 10) / 10), ...letters.map((c) => (d.ch.includes(c) ? String(d.counts[c] || 0) : "")), String(d.blank), String(d.multi)]);
      const csv = lines.map((l) => l.map((v) => (/[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\n");
      download(iaName("csv"), csv, "text/csv");
      track("item-analysis-csv");
    };
    const iaPdf = $("#r-ia-pdf");
    if (iaPdf) iaPdf.onclick = async () => {
      const meanPct = graded.length ? graded.reduce((a, r) => a + r.g.pct, 0) / graded.length : NaN;
      const lines = [
        [course ? St.courseTitle(course) : "", fmtDate(t.date)].filter(Boolean).join(" · "),
        `${graded.length} sheet${graded.length === 1 ? "" : "s"}${iaWhat ? ` (${iaWhat})` : ""} · mean ${pct(meanPct)}${isFinite(mean) && possible ? ` (${fmtPts(mean)}/${fmtPts(possible)})` : ""}`,
      ].filter(Boolean);
      const rows = itemData.map((d) => ({
        num: qnum(t, d.i), key: iaKey(fk[d.i]) || "—", pct: pct(d.p), hard: !!fk[d.i] && d.p < 50,
        cells: d.ch.map((c) => ({ label: c, n: d.counts[c] || 0, key: d.ki.letters.includes(c) }))
          .concat(d.blank ? [{ label: "blank", n: d.blank }] : [], d.multi ? [{ label: "multi", n: d.multi }] : []),
      }));
      try {
        const blob = await MGPdf.sheetsToPDF(itemAnalysisPages({ title: ttl(t), lines, rows, total: graded.length }), { title: `${ttl(t)} — item analysis` });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = iaName("pdf");
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
        track("item-analysis-pdf");
      } catch (e) {
        alert("Couldn't make the PDF: " + e.message);
      }
    };
    if ($("#r-csv")) $("#r-csv").onclick = () => {
      const quick = (k) => { const { letters, all } = St.keyInfo(k); return letters.length > 1 ? (all ? `[${letters}]` : `(${letters})`) : letters; };
      const hasForm = graded.some((r) => r.student && r.student.form);
      const head = ["Last", "First", ...(hasForm ? ["Form"] : []), "Section", ...(hasV ? ["Version"] : []), "Score", "Possible", "Percent", ...qc.map((_, i) => "Q" + qnum(t, i))];
      const lines = [head];
      for (const r of graded) {
        lines.push([r.student ? r.student.last : "", r.student ? r.student.first : `Blank sheet #${r.scan.sheetCode}`, ...(hasForm ? [(r.student && r.student.form) || ""] : []), r.cls ? St.sectionLabel(r.cls) : "",
          ...(hasV ? [r.g.version + (r.g.versionInferred ? "?" : "")] : []),
          fmtPts(r.g.score), fmtPts(r.g.possible), (Math.round(r.g.pct * 10) / 10).toString(), ...r.g.items.map((it) => (it ? it.resp : ""))]);
      }
      lines.push(["", "KEY", ...(hasForm ? [""] : []), "", ...(hasV ? ["A"] : []), "", "", "", ...fk.map(quick)]);
      const csv = lines.map((l) => l.map((v) => /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v).join(",")).join("\n");
      download(`${safeFileName(ttl(t))} results.csv`, csv, "text/csv");
      track("results-csv");
    };
  }

  /* The item analysis as Letter pages (shape lists for MGPdf, in mm): the
   * question, key, percent correct and a cell per answer with its count and a
   * bar; the key's cells green, questions under 50% correct shaded. */
  function itemAnalysisPages({ title, lines, rows, total }) {
    const PW = L.PAGE.w, M = 14, ROW = 6.4, TOP = 46 + 5 * Math.max(0, lines.length - 2), BOTTOM = 262, RX = 74;
    const per = Math.floor((BOTTOM - TOP) / ROW);
    const most = Math.max(1, ...rows.map((r) => r.cells.length));
    const cw = Math.min(17, (PW - M - RX) / most);
    const nPages = Math.max(1, Math.ceil(rows.length / per));
    const pages = [];
    for (let p = 0; p < nPages; p++) {
      const ops = [];
      const txt = (x, y, size, text, o = {}) => ops.push({ t: "text", x, y, size, text: String(text), ...o });
      const top = p === 0 ? TOP : 32;
      if (p === 0) {
        txt(M, 20, 5.4, title, { bold: true });
        txt(M, 26.5, 3.4, "Item analysis", { fill: "#4a5668", bold: true });
        lines.forEach((l, k) => txt(M, 32 + k * 5, 3.1, l, { fill: "#4a5668" }));
      } else txt(M, 20, 3.6, `${title} — item analysis (continued)`, { bold: true });
      const hy = top - 3;
      txt(M + 1, hy, 2.7, "Q", { bold: true, fill: "#6b7686" });
      txt(M + 12, hy, 2.7, "KEY", { bold: true, fill: "#6b7686" });
      txt(RX - 5, hy, 2.7, "CORRECT", { bold: true, fill: "#6b7686", anchor: "end" });
      txt(RX, hy, 2.7, "RESPONSES", { bold: true, fill: "#6b7686" });
      ops.push({ t: "line", pts: [[M, top - 1.2], [PW - M, top - 1.2]], stroke: "#c9d1dc", sw: 0.3 });
      rows.slice(p * per, (p + 1) * per).forEach((r, k) => {
        const y0 = top + k * ROW, base = y0 + ROW * 0.66;
        if (r.hard) ops.push({ t: "rect", x: M, y: y0, w: PW - 2 * M, h: ROW, rx: 0, fill: "#fdecec" });
        txt(M + 1, base, 3.1, r.num, { bold: true });
        txt(M + 12, base, 3.1, r.key, { bold: true, fill: "#1a7f47" });
        txt(RX - 5, base, 3.1, r.pct, { bold: true, anchor: "end", fill: r.hard ? "#b3261e" : "#1d2433" });
        r.cells.forEach((c, j) => {
          const x = RX + j * cw, w = cw - 1.2;
          ops.push({ t: "rect", x, y: y0 + 0.8, w, h: ROW - 1.6, rx: 0.8, fill: c.key ? "#e1f3e8" : "#f1f3f6" });
          if (total && c.n) ops.push({ t: "rect", x, y: y0 + ROW - 1.6, w: (w * c.n) / total, h: 0.8, rx: 0, fill: c.key ? "#1a9b54" : "#9fb3d9" });
          txt(x + 1.2, base, c.label.length > 1 ? 2.5 : 2.9, `${c.label} ${c.n}`, { bold: !!c.key, fill: c.key ? "#14663a" : "#3a4556" });
        });
        ops.push({ t: "line", pts: [[M, y0 + ROW], [PW - M, y0 + ROW]], stroke: "#e6eaf0", sw: 0.2 });
      });
      if (p === nPages - 1) txt(M, Math.min(BOTTOM + 6, top + Math.min(rows.length - p * per, per) * ROW + 6), 2.6, "Correct: percent of sheets with the right answer. Green: the key. Shaded: under 50% correct.", { fill: "#6b7686" });
      txt(PW / 2, 272, 2.5, `MultiGrader · page ${p + 1} of ${nPages}`, { anchor: "middle", fill: "#8a96a8" });
      pages.push(ops);
    }
    return pages;
  }

  /* ---------------- review / override modal ---------------- */

  function closeModal() {
    const m = $("#modal");
    if (m._url) { URL.revokeObjectURL(m._url); m._url = null; }
    m.classList.add("hidden");
    m.innerHTML = "";
    document.body.classList.remove("modal-open");
  }

  /* An element's position under root, as child indexes (to find its redrawn twin). */
  function pathIn(root, el) {
    const p = [];
    for (let x = el; x && x !== root; x = x.parentElement) p.unshift([...x.parentElement.children].indexOf(x));
    return p;
  }
  function atPath(root, p) {
    let x = root;
    for (const i of p) { x = x && x.children[i]; }
    return x;
  }

  async function openReview(scanId, onDone) {
    const scan = St.db.scans.find((s) => s.id === scanId);
    if (!scan) return;
    const t = St.getTest(scan.testId);
    const m = $("#modal");
    m.classList.remove("hidden");
    document.body.classList.add("modal-open");
    const blob = await St.getImage(scan.id);
    if (m._url) URL.revokeObjectURL(m._url);
    m._url = blob ? URL.createObjectURL(blob) : null;
    const lay = L.computeLayout(t);
    const vlabels = L.versionLabels(t);
    const hasV = vlabels.length > 1;
    // Answers typed in by hand (a lost sheet): no picture, nothing to check.
    const manual = !!scan.manual;
    const done = () => {
      // A hand entry left with no answers isn't kept.
      if (manual && St.db.scans.includes(scan) && !scan.responses.some(Boolean)) St.deleteScan(scan);
      closeModal();
      if (onDone) onDone();
    };
    const FLAG_TEXT = { multiple: "two bubbles filled", erasure: "possible erasure", faint: "very light mark", unclear: "hard to read", blank: "left blank" };

    // The typed answers, one character per question (* for several letters).
    const quickText = () => scan.responses.map((r) => (r.length > 1 ? "*" : r || "-")).join("").replace(/-+$/, "");
    m._focused = false;
    const render = () => {
      const g = St.grade(t, scan);
      const f = scan.studentId ? St.findStudent(scan.studentId) : null;
      const ov = scan.overrides || (scan.overrides = {});
      let overlay = lay.questions.map((q) => {
        const it = g.byPos[q.index] || { resp: "", key: "" };
        const ki = St.keyInfo(it.key);
        const [dx, dy] = (scan.offsets && scan.offsets[q.index]) || [0, 0];
        const flag = St.shownFlag(scan, g, q.index);
        let s = flag ? `<rect x="${q.x + dx - 1}" y="${q.cy + dy - 3.3}" width="${q.bubbles[q.bubbles.length - 1].cx - q.x + 4.5}" height="6.6" rx="1.2" fill="#f5a623" opacity="0.28"/>` : "";
        for (const b of q.bubbles) {
          const picked = it.resp.includes(b.label), isKey = ki.letters.includes(b.label);
          if (picked) s += `<circle cx="${b.cx + dx}" cy="${b.cy + dy}" r="${L.BUBBLE_R + 0.7}" fill="none" stroke="${it.correct ? "#1a9b54" : it.key ? "#d93025" : "#2457c5"}" stroke-width="0.7"/>`;
          else if (isKey && !it.correct) s += `<circle cx="${b.cx + dx}" cy="${b.cy + dy}" r="${L.BUBBLE_R + 0.7}" fill="none" stroke="#1a9b54" stroke-width="0.5" stroke-dasharray="1 0.8"/>`;
        }
        return `<g data-q="${q.index}">${s}</g>`;
      }).join("");
      if (lay.versionRow) {
        const v = lay.versionRow;
        const [dx, dy] = scan.versionOffset || [0, 0];
        if (g.versionInferred) overlay += `<rect x="${v.x + dx - 2}" y="${v.cy + dy - 4}" width="${v.width + 3}" height="8" rx="1.5" fill="#f5a623" opacity="0.3"/>`;
        for (const b of v.bubbles) if (b.label === g.version) overlay += `<circle cx="${b.cx + dx}" cy="${b.cy + dy}" r="${L.BUBBLE_R + 0.7}" fill="none" stroke="#2457c5" stroke-width="0.7" ${g.versionInferred ? 'stroke-dasharray="1 0.8"' : ""}/>`;
      }
      const readV = scan.version || "";
      // Redrawn after each change (✓ Confirm, a letter fixed): keep every
      // scrolled area where it was, rather than jumping back to the top.
      const scrolled = [m, ...m.querySelectorAll("*")].filter((x) => x.scrollTop || x.scrollLeft)
        .map((x) => ({ path: x === m ? [] : pathIn(m, x), top: x.scrollTop, left: x.scrollLeft }));
      m.innerHTML = `
        <div class="modal-box review">
          <div class="modal-head">
            <div>
              <h2>${f ? esc(St.studentName(f.student)) : `Blank sheet #${scan.sheetCode}`}</h2>
              <div class="muted small">${esc(ttl(t))} · ${manual ? "answers entered by hand (no scanned sheet)" : `scanned ${fmtTime(scan.scannedAt)}`}</div>
            </div>
            <div class="score-big">${fmtPts(g.score)}/${fmtPts(g.possible)} <span>${pct(g.pct)}</span></div>
            <button class="icon-btn" id="m-close" title="Close">✕</button>
          </div>
          ${hasV ? `<div class="ver-bar ${g.versionInferred ? "flag" : ""}">
            <strong>Version</strong>
            <span class="ov-btns">${vlabels.map((v) => `<button class="ob ${g.version === v ? "on" : ""}" data-ver="${v}">${v}</button>`).join("")}</span>
            <span class="small">${manual ? (scan.versionOverride ? `<span class="muted">the version this student took</span>` : `<span class="warn-txt">Which version did this student take? Click it.</span>`)
              : scan.versionOverride ? `set by you (sheet read “${esc(readV || "blank")}”) <a href="#" id="ver-undo">undo</a>`
              : g.versionInferred ? `<span class="warn-txt">${readV ? `two versions bubbled (${esc(readV)})` : "not bubbled"}; graded as ${g.version}, the best match. Click a letter to change it, or</span> <button class="btn tiny" id="ver-ok">✓ Confirm ${g.version}</button>`
              : `<span class="muted">as bubbled</span>`}</span>
          </div>` : ""}
          <div class="review-body ${manual ? "manual" : ""}">
            ${manual ? "" : `<div class="review-img">
              ${m._url ? `<div class="img-wrap"><img src="${m._url}" alt="Scanned sheet"/><svg viewBox="0 0 ${L.PAGE.w} ${L.PAGE.h}" class="img-overlay">${overlay}</svg></div>`
                : `<p class="muted">No image saved for this scan (images stay on the device that scanned them).</p>`}
              <p class="legend small"><span class="lg good"></span>correct <span class="lg bad"></span>wrong <span class="lg key"></span>correct answer <span class="lg flag"></span>check this</p>
            </div>`}
            <div class="review-list">
              ${manual ? `<label class="m-quick">Type the answers in order <span class="muted small">(– for a blank; or click the letters below, shift-click for more than one)</span>
                <input id="m-quick" value="${esc(quickText())}" placeholder="e.g. ABDC-A" spellcheck="false" autocomplete="off" autocapitalize="characters" /></label>` : (() => {
                const n = St.flagCount(scan, g);
                return n ? `<div class="check-bar"><span><strong>${n} to check</strong>, highlighted below. Compare with the scan, then fix the letter or click <em>✓ Confirm</em>.</span>
                  <button class="btn small" id="ok-all">✓ Confirm all as read</button></div>`
                  : Object.keys(scan.confirmed || {}).length || Object.keys(ov).length ? `<div class="check-bar done">✓ Everything has been checked.</div>` : "";
              })()}
              <p class="muted small">${manual ? "" : "Click letters to correct what the scanner read (shift-click to mark more than one)."}${hasV && g.version !== "A" ? ` Numbers are as printed on Version ${g.version}; “= A12” shows the matching Version A question.` : ""}</p>
              ${lay.questions.map((q) => {
                const i = q.index, it = g.byPos[i] || {};
                const ki = St.keyInfo(it.key);
                const flag = St.shownFlag(scan, g, i);
                const edited = ov[i] != null;
                return `<div class="ov-row ${flag ? "flag" : ""}" data-i="${i}">
                  <span class="qn">${qnum(t, i)}</span>
                  <span class="ov-btns"><button class="ob ${!it.resp ? "on" : ""}" data-c="" title="blank">–</button>${q.bubbles.map((b) => `<button class="ob ${it.resp && it.resp.includes(b.label) ? "on" : ""} ${ki.letters.includes(b.label) ? "is-key" : ""}" data-c="${esc(b.label)}">${esc(b.label)}</button>`).join("")}</span>
                  <span class="ov-mark">${it.correct === true ? "✓" : it.correct === false ? "✗" : ""}</span>
                  ${hasV && g.version !== "A" ? `<span class="muted small">= A${qnum(t, it.q)}</span>` : ""}
                  ${ki.letters.length > 1 ? `<span class="muted small">key ${esc(St.keyText(it.key))}${ki.all ? " (all)" : ""}</span>` : ""}
                  <span class="ov-note small">${manual ? "" : edited ? `edited (read “${esc(scan.responses[i] || "blank")}”) <a href="#" data-undo="${i}">undo</a>`
                    : flag ? `${esc(FLAG_TEXT[flag] || flag)} <button class="btn tiny" data-ok="${i}" title="The scanner read this correctly">✓ Confirm</button>`
                    : scan.confirmed && scan.confirmed[i] ? `<span class="good-txt">checked ✓</span> <a href="#" data-unok="${i}">undo</a>` : ""}</span>
                </div>`;
              }).join("")}
            </div>
          </div>
          <div class="modal-foot">
            <button class="btn danger ghost" id="m-del">${manual ? "Delete this entry" : "Delete this scan"}</button>
            <div class="spacer"></div>
            <button class="btn primary" id="m-done">Done</button>
          </div>
        </div>`;
      const keepScroll = () => { for (const s of scrolled) { const x = atPath(m, s.path); if (x) { x.scrollTop = s.top; x.scrollLeft = s.left; } } };
      keepScroll();
      // Again once the scan's picture is back (until then the page is shorter).
      if (scrolled.length) $$("img", m).forEach((im) => { if (!im.complete) im.addEventListener("load", keepScroll, { once: true }); });
      const touch = () => { scan.updatedAt = St.now(); St.save(); render(); };
      $("#m-close").onclick = done;
      $("#m-done").onclick = done;
      $("#m-del").onclick = () => { if (confirm(manual ? "Delete the answers entered by hand for this student?" : "Delete this scanned sheet?")) { St.deleteScan(scan); done(); } };
      const mq = $("#m-quick");
      if (mq) {
        // Fill the answers as they're typed: one character per question.
        mq.oninput = () => {
          const chars = mq.value.toUpperCase().replace(/\s+/g, "").split("");
          lay.questions.forEach((q) => {
            const c = chars[q.index];
            if (c === "*") return; // several letters (set with shift-click): kept
            scan.responses[q.index] = c && q.bubbles.some((b) => b.label === c) ? c : "";
          });
          const pos = mq.selectionStart;
          scan.updatedAt = St.now(); St.save(); render();
          const again = $("#m-quick");
          if (again) { again.value = mq.value; again.focus(); again.setSelectionRange(pos, pos); }
        };
        if (manual && !scan.responses.some(Boolean) && !m._focused) { m._focused = true; mq.focus(); }
      }
      $$("[data-ver]", m).forEach((b) => (b.onclick = () => {
        scan.versionOverride = b.dataset.ver === readV ? null : b.dataset.ver;
        touch();
      }));
      const vu = $("#ver-undo");
      if (vu) vu.onclick = (e) => { e.preventDefault(); scan.versionOverride = null; touch(); };
      const vok = $("#ver-ok");
      if (vok) vok.onclick = () => { scan.versionOverride = g.version; touch(); };
      const okAll = $("#ok-all");
      if (okAll) okAll.onclick = () => {
        scan.confirmed = scan.confirmed || {};
        for (let i = 0; i < scan.flags.length; i++) if (St.shownFlag(scan, g, i)) scan.confirmed[i] = true;
        if (g.versionInferred) scan.versionOverride = g.version;
        touch();
      };
      $$(".ov-row").forEach((row) => {
        const i = +row.dataset.i;
        $$(".ob[data-c]", row).forEach((b) => (b.onclick = (e) => {
          const c = b.dataset.c;
          const cur = St.effectiveResponse(scan, i);
          let next;
          if (!c) next = "";
          else if (e.shiftKey || e.metaKey || e.ctrlKey) next = (cur.includes(c) ? cur.replace(c, "") : cur + c).split("").sort().join("");
          else next = cur === c ? "" : c;
          if (manual) scan.responses[i] = next;
          else if (next === (scan.responses[i] || "")) delete ov[i]; else ov[i] = next;
          touch();
        }));
        const u = $("[data-undo]", row);
        if (u) u.onclick = (e) => { e.preventDefault(); delete ov[i]; touch(); };
        const ok = $("[data-ok]", row);
        if (ok) ok.onclick = () => { (scan.confirmed = scan.confirmed || {})[i] = true; touch(); };
        const unok = $("[data-unok]", row);
        if (unok) unok.onclick = (e) => { e.preventDefault(); delete scan.confirmed[i]; touch(); };
      });
    };
    render();
    m.onclick = (e) => { if (e.target === m) done(); };
  }
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#modal").classList.contains("hidden")) $("#m-done") ? $("#m-done").click() : closeModal(); });

  /* ================================================================
   * COURSES (each with one or more sections; a section has the roster)
   * ================================================================ */

  function viewClasses(selId) {
    const courses = St.sortedCourses();
    const active = courses.filter((c) => !c.archived), archived = courses.filter((c) => c.archived);
    // A link can name a section or a course (its first section).
    const sel = St.getClass(selId) || St.sectionsOf(St.getCourse(selId))[0] || St.sectionsOf(active[0] || courses[0])[0];
    const selCourse = sel && St.courseOf(sel);
    // Courses under school-year headings (newest first; no year last).
    const byYear = (list) => {
      const gs = [];
      for (const c of list) {
        const y = c.year || "";
        if (!gs.length || gs[gs.length - 1].year !== y) gs.push({ year: y, courses: [] });
        gs[gs.length - 1].courses.push(c);
      }
      return gs;
    };
    const anyYear = courses.some((c) => c.year);
    const courseNav = (c) => {
      const secs = St.sectionsOf(c);
      const name = anyYear ? esc(c.name) : courseHTML(c);
      if (secs.length === 1) return `<a href="#/courses/${secs[0].id}" class="course-link ${sel === secs[0] ? "active" : ""}"><span>${name}</span> <span class="muted">${secs[0].students.length}</span></a>`;
      return `<div class="course-head">${name}</div>` + secs.map((s) => `<a href="#/courses/${s.id}" class="section-link ${sel === s ? "active" : ""}">${esc(s.name || "(unnamed section)")} <span class="muted">${s.students.length}</span></a>`).join("");
    };
    const yearHead = (g, btn) => anyYear ? `<div class="year-head"><span>${g.year ? esc(St.shortYear(g.year)) : "No school year"}</span>${g.year ? btn(g.year) : ""}</div>` : "";
    const archYears = byYear(archived);
    main.innerHTML = `
      <div class="page-head"><h1>Courses</h1><button class="btn primary" id="c-new">+ New course</button></div>
      <section class="card new-course ${courses.length ? "hidden" : ""}" id="c-new-form">
        ${courses.length ? "" : `<p>Add a course (e.g. AB Calculus), then enter its roster manually or by uploading a screenshot. A course taught to several groups can have sections (e.g. D Block, E Block), each with its own roster.</p>`}
        <div class="form-row">
          <label class="grow">Course name <input id="nc-name" placeholder="e.g. AB Calculus"/></label>
          <label>School year <select id="nc-year">${yearOptionsHTML("")}</select></label>
        </div>
        <p class="muted small">You can add sections, like E Block, afterwards.</p>
        <div class="btn-row"><button class="btn primary" id="nc-create">Create course</button>${courses.length ? `<button class="btn ghost" id="nc-cancel">Cancel</button>` : ""}</div>
      </section>
      ${courses.length === 0 ? "" : `
      <div class="classes-grid">
        <nav class="class-list card">
          ${byYear(active).map((g) => yearHead(g, (y) => `<button type="button" class="link-btn" data-arch-year="${y}" title="Hide this year's courses from the course lists and move their tests to Archived tests">Archive year</button>`) + g.courses.map(courseNav).join("")).join("")}
          ${active.length ? "" : `<p class="muted small nav-empty">Every course is archived.</p>`}
          ${archived.length ? `<details class="archived-years" ${selCourse && selCourse.archived ? "open" : ""}>
            <summary>Archived years (${archYears.length})</summary>
            ${archYears.map((g) => yearHead(g, (y) => `<button type="button" class="link-btn" data-restore-year="${y}">Restore</button>`) + g.courses.map(courseNav).join("")).join("")}
          </details>` : ""}
        </nav>
        <section class="card" id="class-editor"></section>
      </div>`}`;
    const form = $("#c-new-form");
    $("#c-new").onclick = () => { form.classList.remove("hidden"); $("#nc-name").focus(); };
    if ($("#nc-cancel")) $("#nc-cancel").onclick = () => { form.classList.add("hidden"); $("#nc-name").value = ""; };
    const create = () => {
      const name = $("#nc-name").value.trim();
      if (!name) { $("#nc-name").focus(); return; }
      // A year typed into the name ("AB Calculus 2026-27") wins over the dropdown.
      const typed = St.splitYear(name);
      const c = St.addCourse(name, typed.year && typed.name ? undefined : $("#nc-year").value);
      track("class-created");
      location.hash = `#/courses/${St.sectionsOf(c)[0].id}`;
    };
    $("#nc-create").onclick = create;
    wireYearSelect($("#nc-year"));
    if (sel) renderClassEditor(sel);
    $$("[data-arch-year]").forEach((b) => (b.onclick = () => {
      const y = b.dataset.archYear, sy = St.shortYear(y);
      const cs = St.db.courses.filter((c) => c.year === y && !c.archived);
      const nT = St.db.tests.filter((t) => !t.archived && cs.includes(St.testCourse(t))).length;
      if (!confirm(`Archive ${sy}? Its ${cs.length} course${cs.length === 1 ? "" : "s"} leave the course lists (they're kept under Archived years on this page)${nT ? `, and ${nT} test${nT === 1 ? " moves" : "s move"} to Archived tests` : ""}. Results and rosters are kept, sheets still scan, and you can restore the year.`)) return;
      const r = St.archiveYear(y);
      track("year-archived");
      toast(`Archived ${sy}: ${r.courses} course${r.courses === 1 ? "" : "s"}, ${r.tests} test${r.tests === 1 ? "" : "s"}.`);
      location.hash = "#/courses";
      viewClasses();
    }));
    $$("[data-restore-year]").forEach((b) => (b.onclick = (e) => {
      e.preventDefault();
      const y = b.dataset.restoreYear;
      const r = St.restoreYear(y);
      track("year-restored");
      toast(`Restored ${St.shortYear(y)}: ${r.courses} course${r.courses === 1 ? "" : "s"}, ${r.tests} test${r.tests === 1 ? "" : "s"}.`);
      viewClasses(sel && sel.id);
    }));
    $("#nc-name").onkeydown = (e) => { if (e.key === "Enter") create(); if (e.key === "Escape" && $("#nc-cancel")) $("#nc-cancel").click(); };
  }

  function renderClassEditor(cls) {
    const el = $("#class-editor");
    const students = St.sortedStudents(cls);
    const course = St.courseOf(cls);
    const secs = St.sectionsOf(course);
    const multi = secs.length > 1;
    const others = St.sortedCourses().filter((c) => c !== course && !c.archived);
    el.innerHTML = `
      ${course.archived ? `<p class="archived-note small">Archived with ${esc(St.shortYear(course.year))}: hidden from the course lists. <button type="button" class="btn small" data-restore-year="${esc(course.year)}">Restore ${esc(St.shortYear(course.year))}</button></p>` : ""}
      <div class="form-row">
        <label class="grow">Course <input id="c-course-name" value="${esc(course.name)}"/></label>
        <label>School year <select id="c-year">${yearOptionsHTML(course.year || "")}</select></label>
        ${multi ? `<label class="grow">Section <input id="c-name" value="${esc(cls.name)}" placeholder="e.g. E Block"/></label>` : ""}
      </div>
      <p class="section-bar muted small">${multi ? `${secs.length} sections: ${secs.map((s) => esc(s.name || "(unnamed)")).join(", ")}` : "One section"} <button class="btn small" id="c-add-sec">+ Add section</button></p>
      ${others.length ? `<p class="move-row small"><label class="move-sec">Move ${multi ? "this section" : "this course's roster"} to <select id="c-move"><option value="">— choose a course —</option>${others.map((c) => `<option value="${c.id}">${esc(St.courseTitle(c))}</option>`).join("")}</select></label></p>` : ""}
      <h2>Roster${multi ? ` · ${esc(cls.name || "(unnamed section)")}` : ""} <span class="muted small">(${students.length})</span></h2>
      ${students.length ? `<div class="table-wrap"><table class="table roster">
        <thead><tr><th>First</th><th>Last</th><th class="form-col">Form <span class="muted">(optional)</span></th><th></th></tr></thead>
        <tbody>${students.map((s) => `<tr data-sid="${s.id}"><td><input class="s-first" value="${esc(s.first)}"/></td><td><input class="s-last" value="${esc(s.last)}"/></td><td class="form-col"><input class="s-form" value="${esc(s.form || "")}" placeholder="–"/></td><td><button class="icon-btn danger" data-rm title="Remove">✕</button></td></tr>`).join("")}</tbody>
      </table></div>` : `<p class="muted">No students yet.</p>`}
      <div class="import-box" id="c-import">
        <h3>Add students</h3>
        <p class="muted small">Paste a screenshot of your roster, drag and drop an image file on this box, or paste text (one student per line). Adding a Form or grade in parentheses is optional.</p>
        <div class="btn-row">
          <label class="btn" for="c-img">Choose a screenshot…</label>
          <input type="file" id="c-img" accept="image/*" class="visually-hidden" />
        </div>
        <textarea id="c-paste" rows="4" placeholder="Garcia, Maria (IV)&#10;Chen, David (V)&#10;Sam Okafor"></textarea>
        <div id="c-status" class="small"></div>
        <div id="c-preview"></div>
      </div>
      <div class="danger-zone">
        ${multi ? `<button class="btn ghost danger small" id="c-del">Delete section</button>` : ""}
        <button class="btn ghost danger small" id="c-del-course">Delete course</button>
      </div>`;
    $("#c-course-name").oninput = (e) => { course.name = e.target.value; course.updatedAt = St.now(); saveSoon(); };
    $("#c-course-name").onchange = () => { if (!course.name.trim()) course.name = "Untitled course"; St.save(); viewClasses(cls.id); };
    wireYearSelect($("#c-year"), (y) => { course.year = y; course.updatedAt = St.now(); St.save(); viewClasses(cls.id); });
    if ($("#c-name")) {
      $("#c-name").oninput = (e) => { cls.name = e.target.value; cls.updatedAt = St.now(); saveSoon(); };
      $("#c-name").onchange = () => { cls.name = cls.name.trim(); St.save(); viewClasses(cls.id); };
    }
    $("#c-add-sec").onclick = () => {
      // A course's only section has no name yet: name it first.
      if (secs.length === 1 && !secs[0].name) {
        const cur = prompt(`First, a name for the section you already have (its ${students.length} student${students.length === 1 ? "" : "s"}), e.g. “D Block”`);
        if (!cur || !cur.trim()) return;
        secs[0].name = cur.trim(); secs[0].updatedAt = St.now();
      }
      const name = prompt(`Name of the new section of ${course.name} (e.g. “E Block”)`);
      if (!name || !name.trim()) { St.save(); viewClasses(cls.id); return; }
      const s = St.addSection(course, name.trim());
      track("section-created");
      location.hash = `#/courses/${s.id}`;
    };
    const mv = $("#c-move");
    if (mv) mv.onchange = () => {
      const to = St.getCourse(mv.value);
      if (!to) return;
      const nTests = St.db.tests.filter((t) => St.testCourse(t) === course).length;
      const msg = multi
        ? `Move ${St.sectionLabel(cls)} to ${St.courseTitle(to)}? It becomes a section of ${to.name} and takes ${to.name}'s tests instead of ${course.name}'s. Scanned results are kept.`
        : `Move ${course.name}'s roster into ${St.courseTitle(to)} as a section? ${course.name} has no other sections, so it's merged into ${to.name}${nTests ? `, and its ${nTests} test${nTests === 1 ? "" : "s"} move too` : ""}.`;
      if (!confirm(msg)) { mv.value = ""; return; }
      if (!multi && !cls.name) cls.name = course.name; // keep a name for the merged-in section
      St.moveSection(cls, to);
      viewClasses(cls.id);
    };
    $$("tr[data-sid]", el).forEach((tr) => {
      const s = cls.students.find((x) => x.id === tr.dataset.sid);
      $(".s-first", tr).oninput = (e) => { s.first = e.target.value.trim(); cls.updatedAt = St.now(); saveSoon(); };
      $(".s-last", tr).oninput = (e) => { s.last = e.target.value.trim(); cls.updatedAt = St.now(); saveSoon(); };
      $(".s-form", tr).oninput = (e) => { s.form = e.target.value.trim(); cls.updatedAt = St.now(); saveSoon(); };
      $("[data-rm]", tr).onclick = () => {
        if (!confirm(`Remove ${St.studentName(s)} from ${St.sectionLabel(cls)}? Their scanned results stay in your tests.`)) return;
        cls.students = cls.students.filter((x) => x !== s); cls.updatedAt = St.now(); St.save(); viewClasses(cls.id);
      };
    });

    // ---- import: text or screenshot → preview → add ----
    let rows = [];
    const key = (f, l) => `${f} ${l}`.toLowerCase().replace(/\s+/g, " ").trim();
    const existing = new Set(cls.students.map((s) => key(s.first, s.last)));
    const status = (html, kind) => { $("#c-status").innerHTML = html; $("#c-status").className = "small " + (kind || ""); };
    const setRows = (list, fromImage) => {
      const seen = new Set();
      rows = list.map((p) => {
        const k = key(p.first, p.last);
        const dup = existing.has(k) || seen.has(k);
        seen.add(k);
        return { first: p.first, last: p.last, form: p.form || "", include: !dup, dup };
      });
      renderPreview(fromImage);
    };
    const renderPreview = (fromImage) => {
      const box = $("#c-preview");
      if (!rows.length) { box.innerHTML = ""; return; }
      const n = rows.filter((r) => r.include && (r.first || r.last)).length;
      box.innerHTML = `
        <p class="small ${fromImage ? "warn-txt" : "muted"}">${fromImage ? "Check the names against your roster: text recognition can misread letters or drop accents (e.g. Román → Roman)." : "Check the names, then add them."} Uncheck anyone you don't want; click a name to fix it.</p>
        <div class="table-wrap"><table class="table roster import-preview">
          <thead><tr><th><input type="checkbox" id="imp-all" ${rows.every((r) => r.include) ? "checked" : ""} title="All"/></th><th>First</th><th>Last</th><th class="form-col">Form</th><th></th></tr></thead>
          <tbody>${rows.map((r, i) => `<tr data-i="${i}" class="${r.dup ? "dup" : ""}">
            <td><input type="checkbox" data-inc ${r.include ? "checked" : ""}/></td>
            <td><input data-f="first" value="${esc(r.first)}"/></td>
            <td><input data-f="last" value="${esc(r.last)}"/></td>
            <td class="form-col"><input data-f="form" value="${esc(r.form)}" placeholder="–"/></td>
            <td class="muted small">${r.dup ? "already in this roster" : ""}</td></tr>`).join("")}</tbody>
        </table></div>
        <div class="btn-row">
          <button class="btn primary" id="imp-add" ${n ? "" : "disabled"}>Add ${n} student${n === 1 ? "" : "s"}</button>
          <button class="btn" id="imp-swap" title="If first and last names came out reversed">Swap first ↔ last</button>
          <button class="btn ghost" id="imp-clear">Clear</button>
        </div>`;
      $$("tr[data-i]", box).forEach((tr) => {
        const r = rows[+tr.dataset.i];
        $("[data-inc]", tr).onchange = (e) => { r.include = e.target.checked; renderPreview(fromImage); };
        $$("[data-f]", tr).forEach((inp) => (inp.oninput = () => { r[inp.dataset.f] = inp.value.trim(); }));
      });
      $("#imp-all").onchange = (e) => { rows.forEach((r) => (r.include = e.target.checked)); renderPreview(fromImage); };
      $("#imp-swap").onclick = () => { rows.forEach((r) => ([r.first, r.last] = [r.last, r.first])); renderPreview(fromImage); };
      $("#imp-clear").onclick = () => { rows = []; $("#c-paste").value = ""; status(""); renderPreview(); };
      $("#imp-add").onclick = () => {
        track("roster-imported");
        const add = rows.filter((r) => r.include && (r.first || r.last));
        for (const r of add) cls.students.push({ id: St.uid(), first: r.first, last: r.last, ...(r.form ? { form: r.form } : {}) });
        cls.updatedAt = St.now(); St.save();
        toast(`Added ${add.length} student${add.length === 1 ? "" : "s"}.`);
        viewClasses(cls.id);
      };
    };
    let parseTimer;
    $("#c-paste").oninput = () => {
      clearTimeout(parseTimer);
      parseTimer = setTimeout(() => setRows(St.parseRoster($("#c-paste").value)), 250);
    };
    const readImage = async (file) => {
      if (!file || !/^image\//.test(file.type)) return;
      if (!window.MGOcr) { status("Text recognition isn't available here.", "bad-txt"); return; }
      status(`<span class="spinner"></span> Loading text recognition (first time only)…`);
      try {
        const text = await MGOcr.readText(file, (label, frac) => status(`<span class="spinner"></span> ${esc(label)} ${frac ? Math.round(frac * 100) + "%" : ""}`));
        const list = St.parseRoster(text);
        $("#c-paste").value = text.replace(/\n{2,}/g, "\n").trim();
        if (!list.length) { status("No names found in that image. Try a sharper or larger screenshot, or paste the names as text.", "warn-txt"); setRows([]); return; }
        status(`Found ${list.length} name${list.length === 1 ? "" : "s"} in the screenshot.`, "good-txt");
        setRows(list, true);
      } catch (e) {
        console.error(e);
        status("Couldn't read that image: " + esc(e.message || String(e)), "bad-txt");
      }
    };
    $("#c-img").onchange = (e) => { readImage(e.target.files[0]); e.target.value = ""; };
    const box = $("#c-import");
    box.ondragover = (e) => { e.preventDefault(); box.classList.add("drag"); };
    box.ondragleave = () => box.classList.remove("drag");
    box.ondrop = (e) => { e.preventDefault(); box.classList.remove("drag"); readImage([...e.dataTransfer.files].find((f) => /^image\//.test(f.type))); };
    classPasteHandler = (e) => {
      const img = [...(e.clipboardData && e.clipboardData.files || [])].find((f) => /^image\//.test(f.type));
      if (img) { e.preventDefault(); readImage(img); }
    };

    if ($("#c-del")) $("#c-del").onclick = () => {
      if (!confirm(`Delete the section ${St.sectionLabel(cls)} and its roster? Tests and scanned results are kept.`)) return;
      St.deleteSection(cls);
      location.hash = `#/courses/${course.id}`;
    };
    $("#c-del-course").onclick = () => {
      const nTests = St.db.tests.filter((t) => St.testCourse(t) === course).length;
      if (!confirm(`Delete the course ${course.name}${multi ? ` and its ${secs.length} sections` : ""}, with ${multi ? "their rosters" : "its roster"}? ${nTests ? `Its ${nTests} test${nTests === 1 ? "" : "s"} and scanned results are kept (not assigned to a course).` : "Scanned results are kept."}`)) return;
      St.deleteCourse(course);
      location.hash = "#/courses";
    };
  }

  // A screenshot pasted anywhere on a course page goes to the roster import.
  let classPasteHandler = null;
  document.addEventListener("paste", (e) => {
    if (classPasteHandler && $("#c-import")) classPasteHandler(e);
  });

  /* ================================================================
   * SCAN
   * ================================================================ */

  const cam = { stream: null, running: false, timer: null, lastSig: null, committed: null, lastSeen: 0, audio: null, busy: false };
  const session = []; // scans made since the page was opened

  /* Scan page. With a test (from its 3 · Scan tab) it stays inside that test,
   * showing its progress; any test's sheets are still recorded. */
  let scanTest = null;
  function viewScan(t) {
    scanTest = t || null;
    const secure = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    main.innerHTML = `
      ${t ? `${testHeader(t, "scan")}
        <div class="scan-progress-row"><span id="scan-progress"></span><span class="spacer"></span><a class="btn" href="#/test/${t.id}/results">See results →</a></div>`
        : `<div class="page-head"><h1>Scan</h1></div>`}
      <div class="scan-grid">
        <section class="card scan-cam">
          <div class="scan-controls">
            <button class="btn primary" id="cam-start" ${secure ? "" : "disabled"}>Start camera</button>
            <button class="btn hidden" id="cam-stop">Stop</button>
            <select id="cam-select" class="hidden"></select>
            <div class="spacer"></div>
            <label class="btn" for="photo-in">Scan photos…</label>
            <input type="file" id="photo-in" accept="image/*" multiple class="visually-hidden" />
          </div>
          ${secure ? "" : `<div class="notice">The camera needs the app to be opened over https (e.g. the GitHub Pages link). You can still scan photos.</div>`}
          <div class="video-wrap hidden" id="video-wrap">
            <video id="video" playsinline muted></video>
            <canvas id="overlay"></canvas>
            <div id="flash" class="flash"></div>
          </div>
          <div id="scan-status" class="scan-status">${t ? `Scan the sheets for <strong>${esc(ttl(t))}</strong>, in any order.` : "Any sheet from any of your tests can be scanned here, in any order; each sheet's code tells MultiGrader which test and student it is."}</div>
          ${secure && window.RTCPeerConnection && phoneCameraOn() ? `<p class="phone-row"><button type="button" class="linkish small" id="phone-pair">Use a phone as the camera</button></p><div id="phone-panel" class="phone-panel hidden"></div>` : ""}
          <details class="help">
            <summary>Tips for clean scans</summary>
            <ul>
              <li>Lay the sheet flat on a darker surface with even light; avoid strong shadows across the bubbles.</li>
              <li>All four corner squares must be in view. Sideways or upside-down is fine.</li>
              <li>Hold still for a moment; the sheet is recorded when two frames agree, then you'll hear a beep.</li>
              <li>Phone: open this page in the browser and tap <em>Start camera</em> (uses the back camera). Or take photos with the camera app and use <em>Scan photos…</em> to grade a whole stack at once.</li>
              <li>Scanning a sheet again replaces its earlier result.</li>
            </ul>
          </details>
        </section>
        <section class="card scan-log">
          <h2>Scanned this session</h2>
          <div id="scan-list"></div>
        </section>
      </div>`;
    $("#cam-start").onclick = () => startCamera();
    $("#cam-stop").onclick = () => { stopCamera(); viewScanControls(false); };
    $("#cam-select").onchange = (e) => startCamera(e.target.value);
    $("#photo-in").onchange = (e) => scanFiles([...e.target.files]).then(() => (e.target.value = ""));
    const pp = $("#phone-pair");
    if (pp) pp.onclick = () => pairPhone();
    renderSessionList();
  }

  /* ---------------- a phone as the camera ----------------
   * Laptop: shows a QR code with a link for the phone, reads the phone's
   * reply QR code with the webcam, then grades the frames the phone sends.
   * Phone (#/phone/…): its own camera view; sheets it reads are sent to the
   * laptop, which saves and grades them and sends back who it was. The
   * phone keeps nothing. See js/remote.js. */
  // Hidden for now: the link shows only when this device's storage has
  // multigrader.phoneCamera = "1" (the tests set it). To offer it to
  // everyone again, make this return true.
  function phoneCameraOn() {
    try { return localStorage.getItem("multigrader.phoneCamera") === "1"; } catch (e) { return false; }
  }
  let pairing = null;   // laptop side
  let phoneSide = null; // phone side
  const qrCanvas = document.createElement("canvas");
  const qrCtx = qrCanvas.getContext("2d", { willReadFrequently: true });

  function closePairing() {
    if (pairing) {
      if (pairing.conn) pairing.conn.close();
      if (pairing.host) pairing.host.close();
      pairing = null;
    }
    if (phoneSide) {
      if (phoneSide.conn) phoneSide.conn.close();
      if (phoneSide.join) phoneSide.join.close();
      phoneSide = null;
    }
  }

  function phonePanel(html) {
    const panel = $("#phone-panel"), link = $("#phone-pair");
    if (!panel) return;
    panel.classList.toggle("hidden", !html);
    if (link) link.classList.toggle("hidden", !!html);
    panel.innerHTML = html || "";
    const c = $("#phone-cancel", panel);
    if (c) c.onclick = () => { closePairing(); phonePanel(""); };
  }

  async function pairPhone() {
    phonePanel(`<p class="muted small">Getting ready…</p>`);
    try {
      // The webcam reads the phone's reply (and lets the connection use this
      // computer's network address directly).
      if (!cam.running) await startCamera();
      if (!cam.running) { phonePanel(""); return; }
      await MGRemote.loadQR();
      closePairing();
      const host = await MGRemote.host();
      pairing = { host, waiting: true };
      const url = location.href.split("#")[0] + "#/phone/" + encodeURIComponent(host.code);
      phonePanel(`<div class="phone-pair">
          <div class="qr">${MGRemote.qrSVG(url)}</div>
          <div><ol class="small">
            <li>On your phone (on the same Wi-Fi as this computer), point the camera at this code and open the link.</li>
            <li>Tap <strong>Connect</strong>, then hold the phone's screen up to this computer's webcam.</li>
          </ol>
          <button type="button" class="btn small ghost" id="phone-cancel">Cancel</button></div>
        </div>`);
      $("#phone-panel").scrollIntoView({ block: "nearest", behavior: "smooth" });
      const mine = pairing;
      host.open.then((conn) => { if (pairing === mine) phoneConnected(conn); }).catch(() => {
        if (pairing === mine) phonePanel(`<div class="notice small">Couldn't connect to the phone. Both need to be on the same Wi-Fi, and some school networks don't allow devices to connect to each other. <button type="button" class="btn small ghost" id="phone-cancel">OK</button></div>`);
      });
    } catch (e) {
      phonePanel(`<div class="notice small">Couldn't set up the phone link: ${esc(e.message || e.name)} <button type="button" class="btn small ghost" id="phone-cancel">OK</button></div>`);
    }
  }

  // The phone's reply, read by the webcam (or handed in by a test).
  async function phoneReply(text) {
    if (!pairing || !pairing.waiting || !text || !text.startsWith(MGRemote.PREFIX)) return;
    pairing.waiting = false;
    phonePanel(`<p class="small">Phone found. Connecting… <button type="button" class="btn small ghost" id="phone-cancel">Cancel</button></p>`);
    try { await pairing.host.accept(text); } catch (e) {
      pairing.waiting = true;
      phonePanel(`<div class="notice small">That code didn't work. Open the link on the phone again. <button type="button" class="btn small ghost" id="phone-cancel">Cancel</button></div>`);
    }
  }
  window.addEventListener("mg-phone-reply", (e) => phoneReply(e.detail));

  function phoneConnected(conn) {
    pairing.conn = conn;
    track("phone-paired");
    // The phone needs only each test's bubble layout to read sheets.
    conn.send({ type: "tests", tests: St.db.tests.map((x) => ({ code: x.code, versionCount: x.versionCount, sections: x.sections.map((sec) => ({ count: sec.count, type: sec.type, custom: sec.custom })) })) });
    phonePanel(`<p class="small good-txt"><strong>Phone connected.</strong> Scan sheets with the phone; each one is graded here. <button type="button" class="btn small ghost" id="phone-cancel">Disconnect</button></p>`);
    conn.onMessage(async (m) => {
      if (m.type !== "frame" || !m.blob) return;
      let out;
      try {
        const bmp = await createImageBitmap(m.blob);
        const c = document.createElement("canvas");
        c.width = bmp.width; c.height = bmp.height;
        const x = c.getContext("2d", { willReadFrequently: true });
        x.drawImage(bmp, 0, 0);
        const r = await commitScan(x.getImageData(0, 0, c.width, c.height), "phone");
        if (!r.ok) out = { ok: false, text: r.msg.charAt(0).toUpperCase() + r.msg.slice(1) + "." };
        else if (r.keyCheck) out = { ok: !/differs/.test(r.msg), text: r.msg };
        else {
          const e = r.entry;
          out = { ok: true, text: `✓ ${e.who} · ${fmtPts(e.g.score)}/${fmtPts(e.g.possible)} (${pct(e.g.pct)})${e.nflag ? ` · ${e.nflag} to check` : ""}${e.replaced ? " · replaced earlier scan" : ""}` };
        }
      } catch (e) {
        out = { ok: false, text: "The computer couldn't read that picture. Try again." };
      }
      conn.send({ type: "result", id: m.id, ...out });
    });
    conn.onClose(() => {
      if (!pairing || pairing.conn !== conn) return;
      pairing = null;
      phonePanel(`<div class="notice small">The phone disconnected. <button type="button" class="btn small ghost" id="phone-cancel">OK</button></div>`);
    });
  }

  // Look for the phone's reply QR code in a webcam frame (a smaller copy).
  function readPhoneReply(v) {
    const k = Math.min(1, 960 / v.videoWidth);
    const w = Math.round(v.videoWidth * k), h = Math.round(v.videoHeight * k);
    if (qrCanvas.width !== w || qrCanvas.height !== h) { qrCanvas.width = w; qrCanvas.height = h; }
    qrCtx.drawImage(v, 0, 0, w, h);
    const text = MGRemote.readQR(qrCtx.getImageData(0, 0, w, h));
    if (text) phoneReply(text);
  }

  /* The phone's page. */
  function viewPhone(code) {
    main.innerHTML = `
      <div class="phone-view">
        <h1>Phone camera</h1>
        <p class="muted small" id="ph-intro">Scan answer sheets with this phone. They're graded and saved on your computer; nothing is kept on the phone.</p>
        <button class="btn primary" id="ph-connect">Connect</button>
        <div id="ph-qr" class="ph-qr hidden"></div>
        <div class="video-wrap hidden" id="video-wrap">
          <video id="video" playsinline muted></video>
          <canvas id="overlay"></canvas>
          <div id="flash" class="flash"></div>
        </div>
        <div id="scan-status" class="scan-status"></div>
        <div class="hidden"><button id="cam-start"></button><button id="cam-stop"></button><select id="cam-select"></select></div>
      </div>`;
    $("#ph-connect").onclick = async () => {
      const btn = $("#ph-connect");
      btn.disabled = true;
      setStatus("Starting the camera…");
      phoneSide = { ready: false, tests: new Map(), n: 0 };
      // Camera first: it also lets the phone connect over the local network directly.
      await startCamera();
      if (!cam.running) { btn.disabled = false; return; }
      $("#video-wrap").classList.add("hidden");
      try {
        await MGRemote.loadQR();
        const j = await MGRemote.join(code);
        phoneSide.join = j;
        btn.classList.add("hidden");
        $("#ph-qr").innerHTML = `<p><strong>Hold this screen up to your computer's webcam.</strong></p>${MGRemote.qrSVG(j.reply)}`;
        $("#ph-qr").classList.remove("hidden");
        setStatus("");
        const late = setTimeout(() => setStatus("Not connected yet. The phone and the computer need to be on the same Wi-Fi; some school networks don't allow devices to connect to each other.", "warn"), 45000);
        const conn = await j.open;
        clearTimeout(late);
        phoneSide.conn = conn;
        conn.onMessage((m) => {
          if (m.type === "tests") {
            phoneSide.tests = new Map(m.tests.map((x) => [x.code, x]));
            phoneSide.ready = true;
            $("#ph-qr").classList.add("hidden");
            $("#ph-intro").classList.add("hidden");
            $("#video-wrap").classList.remove("hidden");
            cam.lastSig = null; cam.committed = null;
            setStatus("Connected. Hold a sheet in view.", "good");
          } else if (m.type === "result") {
            setStatus(`${esc(m.text)}<br><span class="muted small">Next sheet…</span>`, m.ok ? "good" : "warn");
            beep(m.ok); flash(m.ok);
          }
        });
        conn.onClose(() => {
          if (!phoneSide || phoneSide.conn !== conn) return;
          phoneSide.ready = false;
          stopCamera();
          setStatus("Disconnected from the computer. To reconnect, scan the code on the computer again.", "bad");
        });
      } catch (e) {
        setStatus(`Couldn't connect: ${esc(e.message || e.name)}. Scan the code on the computer again.`, "bad");
      }
    };
  }

  // Phone: send an accepted frame to the computer.
  function sendFrame() {
    const id = ++phoneSide.n;
    setStatus("Sending to the computer…");
    work.toBlob((b) => { if (b && phoneSide && phoneSide.conn) phoneSide.conn.sendBlob(b, { type: "frame", id }); }, "image/jpeg", 0.92);
  }

  /* "12 of 24 students scanned" for the test whose Scan tab is open. */
  function updateScanProgress() {
    const el = $("#scan-progress");
    if (!el || !scanTest) return;
    const t = St.getTest(scanTest.id);
    if (!t) return;
    const roster = testRoster(t);
    const scans = St.scansFor(t);
    const done = new Set(scans.map((s) => s.studentId).filter(Boolean));
    const unmatched = scans.filter((s) => !s.studentId).length;
    el.innerHTML = roster.length
      ? `<strong>${roster.filter((x) => done.has(x.student.id)).length} of ${roster.length}</strong> students scanned${unmatched ? ` · <span class="warn-txt">${unmatched} unmatched blank sheet${unmatched === 1 ? "" : "s"}</span>` : ""}`
      : `<strong>${scans.length}</strong> sheet${scans.length === 1 ? "" : "s"} scanned`;
  }

  function viewScanControls(on) {
    const s = $("#cam-start"), x = $("#cam-stop"), w = $("#video-wrap");
    if (!s) return;
    s.classList.toggle("hidden", on); x.classList.toggle("hidden", !on); w.classList.toggle("hidden", !on);
    $("#cam-select").classList.toggle("hidden", !on || $("#cam-select").options.length < 2);
  }

  function setStatus(html, kind) {
    const el = $("#scan-status");
    if (el) { el.innerHTML = html; el.className = "scan-status " + (kind || ""); }
  }

  async function startCamera(deviceId) {
    stopCamera();
    try {
      if (!cam.audio) { try { cam.audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* no audio */ } }
      if (cam.audio && cam.audio.state === "suspended") cam.audio.resume();
      const video = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } };
      Object.assign(video, { width: { ideal: 1920 }, height: { ideal: 1080 } });
      cam.stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
      const v = $("#video");
      if (!v) { stopCamera(); return; }
      // Show the video before playing: Safari may not deliver frames from a
      // video that's hidden when it starts.
      viewScanControls(true);
      v.muted = true;
      v.setAttribute("playsinline", "");
      v.srcObject = cam.stream;
      await v.play();
      // Wait until the first frame's size is known.
      for (let i = 0; i < 50 && !v.videoWidth; i++) await new Promise((r) => setTimeout(r, 100));
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      const cur = cam.stream.getVideoTracks()[0].getSettings().deviceId;
      $("#cam-select").innerHTML = devs.map((d, i) => `<option value="${d.deviceId}" ${d.deviceId === cur ? "selected" : ""}>${esc(d.label || "Camera " + (i + 1))}</option>`).join("");
      viewScanControls(true);
      if (v.videoWidth) $("#video-wrap").style.aspectRatio = `${v.videoWidth} / ${v.videoHeight}`;
      cam.res = v.videoWidth ? `${v.videoWidth}×${v.videoHeight}` : "";
      cam.running = true;
      cam.lastSig = null; cam.committed = null;
      setStatus("Looking for a sheet…");
      loop();
    } catch (e) {
      setStatus(`Couldn't start the camera: ${esc(e.message || e.name)}. Check the browser's camera permission.`, "bad");
    }
  }

  function stopCamera() {
    cam.running = false;
    clearTimeout(cam.timer);
    if (cam.stream) { cam.stream.getTracks().forEach((t) => t.stop()); cam.stream = null; }
  }

  const work = document.createElement("canvas");
  const wctx = work.getContext("2d", { willReadFrequently: true });

  function loop() {
    if (!cam.running) return;
    const v = $("#video");
    if (!v) { stopCamera(); return; }
    if (v.readyState >= 2 && v.videoWidth && !cam.busy) {
      cam.busy = true;
      try {
        if (pairing && pairing.waiting && (cam.tick = (cam.tick || 0) + 1) % 3 === 0) readPhoneReply(v);
        if (!phoneSide || phoneSide.ready) processFrame(v);
      } catch (e) { console.error(e); }
      cam.busy = false;
    }
    cam.timer = setTimeout(loop, 90);
  }

  function processFrame(v) {
    const w = v.videoWidth, h = v.videoHeight;
    if (work.width !== w || work.height !== h) { work.width = w; work.height = h; }
    wctx.drawImage(v, 0, 0, w, h);
    const data = wctx.getImageData(0, 0, w, h);
    const phone = !!(phoneSide && phoneSide.ready);
    const res = S.scan(data, { getTest: phone ? (c) => phoneSide.tests.get(c) || null : St.testByCode });
    drawOverlay(res, w, h);
    const nowMs = Date.now();
    if (res.status === "ok") {
      const key = res.testCode + ":" + res.sheetCode;
      cam.lastSeen = nowMs;
      if (cam.committed === key) { return; }
      // Two reads that agree exactly (not necessarily back to back: a blurry
      // frame in between doesn't start the wait over).
      const sig = key + "|" + res.version + "|" + res.responses.join(",");
      if (cam.lastSig === sig) {
        cam.committed = key;
        cam.lastSig = null;
        if (phone) sendFrame(); else commitScan(data, "camera");
      } else {
        cam.lastSig = sig;
        cam.lastSigAt = nowMs;
        setStatus("Reading… hold steady");
      }
      return;
    }
    if (cam.lastSig && nowMs - cam.lastSigAt > 2000) cam.lastSig = null;
    if (nowMs - cam.lastSeen > 1200) cam.committed = null;
    if (cam.committed) return; // keep the last result on screen until the sheet is removed
    if (cam.lastSig) return; // still "Reading… hold steady"
    if (res.status === "unknown-test") setStatus(phone ? `This sheet is for a test that isn't on the computer (test ${res.testCode}).` : `This sheet is for a test that isn't on this device (test ${res.testCode}). Import it from <a href="#/data">Import/export</a>.`, "warn");
    else if (res.status === "no-code") setStatus("Sheet found. Hold it flat, steady and fully in view…");
    else if (res.status === "layout-error") setStatus("This test's format can't be laid out on a sheet.", "bad");
    else {
      // Say how many corner squares it can see, so it's clear what to adjust.
      const n = Math.min(4, (res.markers || []).length);
      setStatus(`Looking for a sheet… <span class="muted small">corner squares seen: ${n} of 4${cam.res ? ` · camera ${cam.res}` : ""}</span><br><span class="muted small">${n === 0
        ? "Hold the sheet so it fills most of the picture, with even light (no glare)."
        : "Make sure all four corner squares are in the picture, then hold it still."}</span>`);
    }
  }

  function drawOverlay(res, w, h) {
    const c = $("#overlay");
    if (!c) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, w, h);
    const lw = Math.max(2, w / 400);
    ctx.lineWidth = lw;
    for (const m of res.markers || []) {
      ctx.strokeStyle = "rgba(255,170,0,.9)";
      ctx.beginPath(); ctx.arc(m.x, m.y, m.size * 0.7, 0, Math.PI * 2); ctx.stroke();
    }
    if (res.corners) {
      ctx.strokeStyle = res.status === "ok" ? "rgba(26,155,84,.95)" : "rgba(255,170,0,.9)";
      ctx.lineWidth = lw * 1.5;
      ctx.beginPath();
      res.corners.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath(); ctx.stroke();
    }
    if (res.status === "ok") {
      const lay = L.computeLayout(res.test);
      ctx.fillStyle = "rgba(36,87,197,.8)";
      if (lay.versionRow && res.version) {
        const [dx, dy] = res.versionOffset;
        for (const b of lay.versionRow.bubbles) {
          if (!res.version.includes(b.label)) continue;
          const [x, y] = S.project(res.H, b.cx + dx, b.cy + dy);
          ctx.beginPath(); ctx.arc(x, y, lw * 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
      for (const q of lay.questions) {
        const [dx, dy] = res.offsets[q.index];
        for (const b of q.bubbles) {
          if (!res.responses[q.index].includes(b.label)) continue;
          const [x, y] = S.project(res.H, b.cx + dx, b.cy + dy);
          ctx.beginPath(); ctx.arc(x, y, lw * 2.2, 0, Math.PI * 2); ctx.fill();
        }
      }
    }
  }

  function beep(ok) {
    if (navigator.vibrate) navigator.vibrate(ok ? 60 : [40, 60, 40]);
    const a = cam.audio;
    if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.value = ok ? 880 : 330;
    g.gain.setValueAtTime(0.15, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.18);
    o.connect(g); g.connect(a.destination);
    o.start(); o.stop(a.currentTime + 0.2);
  }

  /* Full-quality read of an accepted frame or photo, then save it. */
  let persistAsked = false;
  async function commitScan(data, source, fileName) {
    const res = S.scan(data, { getTest: St.testByCode, rectifyWidth: 850 });
    if (res.status !== "ok") {
      return { ok: false, msg: { "unknown-test": `sheet for a test that isn't on this device (test ${res.testCode})`, "no-code": "found the sheet but couldn't read its code strip", "layout-error": "this test's format can't be laid out" }[res.status] || "no answer sheet found" };
    }
    const t = res.test;
    if (res.sheetCode === L.SHEET_KEY) {
      const labels = L.versionLabels(t);
      const v = labels.length > 1 && labels.includes(res.version) ? res.version : "A";
      const vk = St.versionKey(t, v);
      const diffs = vk.map((k, i) => (St.keyInfo(k).letters !== res.responses[i].split("").sort().join("") ? qnum(t, i) : null)).filter(Boolean);
      const name = labels.length > 1 ? `Version ${v} answer key sheet` : "Answer key sheet";
      const msg = diffs.length ? `${name}: differs from the saved key on Q${diffs.join(", Q")}` : `${name} matches your saved key ✓`;
      if (source === "camera" || source === "phone") { setStatus(msg, diffs.length ? "warn" : "good"); flash(!diffs.length); if (source === "camera") beep(!diffs.length); }
      return { ok: true, msg, keyCheck: true };
    }
    const { scan, replaced } = St.saveScan(t, res);
    track("sheet-scanned");
    // Once there are results to lose, ask the browser to keep this site's
    // storage (it may otherwise clear it after weeks without a visit).
    if (!persistAsked && navigator.storage && navigator.storage.persist) { persistAsked = true; navigator.storage.persist().catch(() => {}); }
    if (res.rectified) grayToBlob(res.rectified).then((b) => b && St.putImage(scan.id, b));
    const g = St.grade(t, scan);
    const f = scan.studentId ? St.findStudent(scan.studentId) : null;
    const who = f ? St.studentName(f.student) : `Blank sheet #${scan.sheetCode}`;
    const nflag = St.flagCount(scan, g);
    const ver = L.versionLabels(t).length > 1 ? ` · version ${g.version}${g.versionInferred ? "?" : ""}` : "";
    const entry = { scanId: scan.id, who, test: ttl(t) + ver, g, nflag, replaced, at: Date.now(), source: fileName || source };
    session.unshift(entry);
    if (source === "camera" || source === "phone") {
      setStatus(`${source === "phone" ? "📱 " : ""}<strong>✓ ${esc(who)}</strong> · ${esc(ttl(t) + ver)} · ${fmtPts(g.score)}/${fmtPts(g.possible)} (${pct(g.pct)})${nflag ? ` · <span class="warn-txt">${nflag} to check</span>` : ""}${replaced ? " · replaced earlier scan" : ""}<br><span class="muted small">Next sheet…</span>`, "good");
      if (source === "camera") beep(true);
      flash(true);
    }
    renderSessionList();
    return { ok: true, entry };
  }

  function flash(ok) {
    const f = $("#flash");
    if (!f) return;
    f.className = "flash " + (ok ? "ok" : "warn");
    setTimeout(() => (f.className = "flash"), 350);
  }

  async function scanFiles(files) {
    if (!files.length) return;
    let okN = 0;
    const fails = [];
    for (let i = 0; i < files.length; i++) {
      setStatus(`Scanning photo ${i + 1} of ${files.length}…`);
      await new Promise((r) => setTimeout(r, 0));
      try {
        const bmp = await createImageBitmap(files[i]);
        const k = Math.min(1, 2600 / Math.max(bmp.width, bmp.height));
        const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
        work.width = w; work.height = h;
        wctx.drawImage(bmp, 0, 0, w, h);
        const r = await commitScan(wctx.getImageData(0, 0, w, h), "photo", files[i].name);
        if (r.ok) { okN++; if (r.keyCheck) fails.push(`${files[i].name}: ${r.msg}`); } else fails.push(`${files[i].name}: ${r.msg}`);
      } catch (e) {
        fails.push(`${files[i].name}: couldn't open this image (${e.message || e.name})`);
      }
    }
    setStatus(`Scanned ${okN} of ${files.length} photo${files.length > 1 ? "s" : ""}.` + (fails.length ? `<ul class="small">${fails.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""), fails.length ? "warn" : "good");
  }

  function renderSessionList() {
    updateScanProgress();
    const el = $("#scan-list");
    if (!el) return;
    el.innerHTML = session.length ? `<ul class="scan-items">${session.map((e) => `
      <li><button class="linkish" data-review="${e.scanId}"><strong>${esc(e.who)}</strong></button>
        <span class="muted small">${esc(e.test)}</span>
        <span class="score">${fmtPts(e.g.score)}/${fmtPts(e.g.possible)} · ${pct(e.g.pct)}</span>
        ${e.nflag ? `<span class="pill warn">${e.nflag} to check</span>` : ""}${e.replaced ? `<span class="pill">rescanned</span>` : ""}</li>`).join("")}</ul>`
      : `<p class="muted">Sheets you scan appear here. Click one to review it or fix a misread bubble.</p>`;
    $$("[data-review]", el).forEach((b) => (b.onclick = () => {
      const wasRunning = cam.running;
      if (!St.db.scans.some((x) => x.id === b.dataset.review)) return;
      cam.running = false;
      openReview(b.dataset.review, () => {
        const e = session.find((x) => x.scanId === b.dataset.review);
        const scan = St.db.scans.find((s) => s.id === b.dataset.review);
        if (e && scan) { e.g = St.grade(St.getTest(scan.testId), scan); e.nflag = St.flagCount(scan, e.g); }
        if (e && !scan) session.splice(session.indexOf(e), 1);
        renderSessionList();
        if (wasRunning && cam.stream) { cam.running = true; loop(); }
      });
    }));
  }

  /* ================================================================
   * DATA (backup / move between devices)
   * ================================================================ */

  function viewData() {
    const d = St.db;
    const size = new Blob([localStorage.getItem("multigrader.db.v1") || ""]).size;
    main.innerHTML = `
      <div class="page-head"><h1>Import/export</h1></div>
      <section class="card">
        <p>All data (courses, tests, keys, results) is stored <strong>only in this browser on this device</strong>.
          You have ${d.courses.length} course${d.courses.length === 1 ? "" : "s"}, ${d.tests.length} test${d.tests.length === 1 ? "" : "s"}, and ${d.scans.length} scanned sheet${d.scans.length === 1 ? "" : "s"} (${(size / 1024).toFixed(0)} KB).</p>
      </section>
      <section class="card">
        <h2>Back up or move to another device or browser</h2>
        <p class="muted">Export here, then import to new device or browser. Multiple imports will merge.</p>
        <label class="check"><input type="checkbox" id="d-images" checked /> Include scanned sheet images <span class="muted small" id="d-images-size"></span></label>
        <p class="muted small">With images, Review and graded copies on the other device show the real scanned sheets. Without them the file is much smaller, and copies are drawn instead.</p>
        <div class="btn-row">
          <button class="btn primary" id="d-export">Export backup</button>
          <label class="btn" for="d-import">Import / merge…</label>
          <input type="file" id="d-import" accept=".json,application/json" class="visually-hidden"/>
        </div>
        <p class="muted small">Backups contain student names and scores (and, with images, their answer sheets); treat the file like a gradebook.</p>
      </section>
      <section class="card">
        <h2>Start over</h2>
        <button class="btn danger ghost" id="d-erase">Erase everything on this device…</button>
      </section>`;
    St.imageStats().then(({ count, bytes }) => {
      const el = $("#d-images-size");
      if (el) el.textContent = count ? `(${count} image${count === 1 ? "" : "s"}, about ${Math.max(0.1, Math.round((bytes * 1.37) / 1e5) / 10)} MB)` : "(none on this device)";
    });
    $("#d-export").onclick = async () => {
      const btn = $("#d-export");
      btn.disabled = true;
      try {
        const text = await St.exportBackup({ images: $("#d-images").checked });
        track("backup-exported");
        download(`multigrader-backup-${St.today()}.json`, text, "application/json");
      } finally { btn.disabled = false; }
    };
    $("#d-import").onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const c = await St.importBackup(await f.text());
        toast(`Imported: ${c.courses} course(s), ${c.classes} section(s), ${c.tests} test(s), ${c.scans} scan(s)${c.images ? ` and ${c.images} scanned image${c.images === 1 ? "" : "s"}` : ""} added or updated.`, "good");
        viewData();
      } catch (err) { alert("Import failed: " + err.message); }
      e.target.value = "";
    };
    $("#d-erase").onclick = () => {
      if (prompt('This deletes all courses, tests and results on this device. Type ERASE to confirm.') === "ERASE") { St.eraseAll(); toast("All data erased."); viewData(); }
    };
  }

  route();
})();
