// End-to-end test: courses with sections. Data saved before courses existed
// (and old backups) is converted; courses and sections are created, renamed,
// moved and deleted; a test belongs to one course and some or all of its
// sections; sheets and the Tests page show course and section.
//   node tests/e2e-courses.js
const path = require("path");
const fs = require("fs");
const http = require("http");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, resp) => {
      const f = path.join(ROOT, decodeURIComponent(req.url.split("?")[0]).replace(/\/$/, "/index.html"));
      if (!f.startsWith(ROOT) || !fs.existsSync(f)) { resp.writeHead(404); return resp.end(); }
      resp.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" });
      fs.createReadStream(f).pipe(resp);
    }).listen(0, () => res(srv));
  });
}
function assert(cond, msg) { if (!cond) throw new Error("ASSERT: " + msg); console.log("  ok  " + msg); }

// Saved data from before courses: classes, and tests listing classes.
const OLD = {
  v: 1,
  classes: [
    { id: "c1", name: "AB Calculus – Period 1", students: [{ id: "s1", first: "Ava", last: "Smith" }, { id: "s2", first: "Liam", last: "Ng" }] },
    { id: "c2", name: "AB Calculus – Period 3", students: [{ id: "s3", first: "Mia", last: "Cole" }] },
    { id: "c3", name: "Multivariable", students: [{ id: "s4", first: "Noah", last: "Kim" }] },
  ],
  tests: [
    { id: "t1", code: 101, title: "Unit 1 Test", date: "2026-12-01", classIds: ["c1", "c2"], sections: [{ id: "q1", count: 5, type: "AE", points: 1, key: [] }], sheets: [], nextSheet: 1 },
    { id: "t2", code: 102, title: "Make-up Quiz", date: "2026-12-02", classIds: ["c2"], sections: [{ id: "q2", count: 5, type: "AE", points: 1, key: [] }], sheets: [], nextSheet: 1 },
    { id: "t3", code: 103, title: "Vectors Quiz", date: "2026-12-03", classIds: ["c3"], sections: [{ id: "q3", count: 5, type: "AE", points: 1, key: [] }], sheets: [], nextSheet: 1 },
    { id: "t4", code: 104, title: "Draft", date: "2026-12-04", classIds: [], sections: [{ id: "q4", count: 5, type: "AE", points: 1, key: [] }], sheets: [], nextSheet: 1 },
  ],
  scans: [],
};

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  const dialogs = [];
  page.on("dialog", (d) => { const v = dialogs.length ? dialogs.shift() : undefined; d.accept(typeof v === "string" ? v : undefined); });
  const navText = () => page.$$eval(".class-list > *", (els) => els.map((e) => (e.classList.contains("course-head") ? "#" : e.classList.contains("section-link") ? "  " : "") + e.childNodes[0].textContent.trim()).join(" / "));
  const groups = () => page.$$eval(".test-group", (gs) => gs.map((g) => g.querySelector(".test-group-h").textContent.replace(/\s+/g, " ").trim() + ": " + [...g.querySelectorAll(".tc-title")].map((a) => a.textContent).join(", ")).join(" | "));

  // ---- saved data from before courses is converted ----
  // (Planted before the app's scripts run, once.)
  await ctx.addInitScript((old) => {
    if (!sessionStorage.getItem("seeded")) { localStorage.setItem("multigrader.db.v1", JSON.stringify(old)); sessionStorage.setItem("seeded", "1"); }
  }, OLD);
  await page.goto(base + "/#/courses");
  await page.waitForSelector(".class-list");
  assert((await page.textContent(".nav [data-nav='courses']")).trim() === "Courses" && (await page.$eval(".nav [data-nav='courses']", (a) => a.classList.contains("active"))), "nav: Courses");
  assert((await navText()) === "#AB Calculus /   Period 1 /   Period 3 / Multivariable", "classes became courses: AB Calculus (Period 1, Period 3) and Multivariable: " + (await navText()));
  const conv = await page.evaluate(() => {
    const St = MGStore;
    const saved = JSON.parse(localStorage.getItem("multigrader.db.v1"));
    return { saved: Array.isArray(saved.courses) && saved.courses.length === 2, tests: St.db.tests.map((t) => `${t.title}: ${(St.testCourse(t) || { name: "-" }).name} [${St.testSections(t).map(St.sectionName).join(", ")}]`).join("; "), leftover: St.db.tests.some((t) => "classIds" in t) };
  });
  assert(conv.saved && !conv.leftover, "converted data saved, tests no longer list classes");
  assert(await page.evaluate((old) => localStorage.getItem("multigrader.db.v1.before-courses") === JSON.stringify(old), OLD), "the data as it was is kept under its own key");
  assert(conv.tests === "Unit 1 Test: AB Calculus [Period 1, Period 3]; Make-up Quiz: AB Calculus [Period 3]; Vectors Quiz: Multivariable [Multivariable]; Draft: - []", "tests keep their course and sections: " + conv.tests);
  await page.goto(base + "/#/tests");
  await page.waitForSelector(".test-group");
  assert((await groups()) === "Not assigned to a course 1 test: Draft | AB Calculus 2 tests: Unit 1 Test, Make-up Quiz | Multivariable 1 test: Vectors Quiz", "Tests page grouped by course: " + (await groups()));
  const cardNotes = await page.$$eval(".test-card .tc-main > .muted", (x) => x.map((e) => e.textContent.trim()));
  assert(cardNotes.some((n) => /all 2 sections/.test(n)) && cardNotes.some((n) => /· Period 3$/.test(n)), "test cards say which sections: " + cardNotes.join(" | "));

  // ---- a new course, then sections ----
  await page.goto(base + "/#/courses");
  dialogs.push("Physics");
  await page.click("#c-new");
  await page.waitForSelector("#c-course-name");
  assert((await page.inputValue("#c-course-name")) === "Physics" && !(await page.$("#c-name")) && /One section/.test(await page.textContent(".section-bar")), "new course: one (unnamed) section, no section name to fill in");
  await page.fill("#c-paste", "Garcia, Maria\nChen, David");
  await page.waitForSelector("#imp-add:not([disabled])");
  await page.click("#imp-add");
  await page.waitForSelector("tr[data-sid]");
  dialogs.push("Period 2", "Period 4");
  await page.click("#c-add-sec");
  await page.waitForSelector("#c-name");
  assert((await navText()).endsWith("#Physics /   Period 2 /   Period 4") && (await page.inputValue("#c-name")) === "Period 4", "+ Add section: names the current section (Period 2), then adds Period 4: " + (await navText()));
  assert(/2 sections: Period 2, Period 4/.test(await page.textContent(".section-bar")), "the course lists its sections");
  await page.fill("#c-paste", "Okafor, Sam");
  await page.waitForSelector("#imp-add:not([disabled])");
  await page.click("#imp-add");
  await page.waitForSelector("tr[data-sid]");
  const ids = await page.evaluate(() => { const c = MGStore.db.courses.find((x) => x.name === "Physics"); return { course: c.id, secs: MGStore.sectionsOf(c).map((s) => ({ id: s.id, name: s.name, n: s.students.length })) }; });
  assert(JSON.stringify(ids.secs.map((s) => `${s.name}:${s.n}`)) === '["Period 2:2","Period 4:1"]', "Period 2 kept the roster; Period 4 has its own");

  // ---- a test for Physics: course, then sections ----
  await page.goto(base + "/#/tests");
  await page.click("#new-test");
  await page.waitForSelector("#t-course");
  const tid = await page.evaluate(() => MGStore.db.tests[0].id);
  assert((await page.inputValue("#t-course")) === "", "with several courses, a new test starts with no course");
  await page.selectOption("#t-course", { label: "Physics" });
  await page.waitForSelector("[data-sec]");
  assert((await page.$$eval("[data-sec]", (x) => x.map((c) => c.checked).join())) === "true,true", "choosing Physics: both sections ticked");
  await page.uncheck(`[data-sec='${ids.secs[1].id}']`);
  await page.waitForTimeout(300);
  const secsNow = () => page.evaluate((id) => MGStore.testSections(MGStore.getTest(id)).map(MGStore.sectionName).join(","), tid);
  assert((await secsNow()) === "Period 2", "unticking Period 4 leaves Period 2");
  // A section added later takes the test unless left out.
  await page.evaluate((cid) => { MGStore.addSection(MGStore.getCourse(cid), "Period 6"); }, ids.course);
  assert((await secsNow()) === "Period 2,Period 6", "a section added later takes the test too");
  await page.goto(base + `/#/test/${tid}/print`);
  await page.waitForSelector("[data-pc]");
  assert((await page.$$eval("[data-pc]", (x) => x.map((c) => c.parentElement.textContent.replace(/\s+/g, " ").trim()).join(" | "))) === "Period 2 (2) | Period 6 (0)", "Print: named sheets by section");
  assert(/Physics · Period 2/.test(await page.textContent("#preview")), "the sheet says Physics · Period 2");
  await page.goto(base + `/#/test/${tid}/build`);
  await page.waitForSelector("#t-course");
  await page.selectOption("#t-course", { label: "AB Calculus" });
  await page.waitForTimeout(300);
  assert((await secsNow()) === "Period 1,Period 3", "changing the course: all of its sections");

  // ---- archive a test: off the main list, under "Archived tests" ----
  await page.goto(base + "/#/tests");
  await page.waitForSelector(".test-group");
  const t1 = await page.evaluate(() => MGStore.db.tests.find((t) => t.title === "Make-up Quiz").id);
  const order = await page.$eval(`[data-arch='${t1}']`, (b) => [...b.parentElement.children].map((x) => x.textContent.trim()).join("|"));
  assert(order === "Edit|Print|Results|Duplicate|Archive|Delete", "Archive sits between Duplicate and Delete: " + order);
  await page.click(`[data-arch='${t1}']`);
  await page.waitForSelector("#archived");
  assert(!(await page.$(`.test-group [data-arch='${t1}']:not(#archived *)`)) || (await page.$eval(`[data-arch='${t1}']`, (b) => !!b.closest("#archived"))), "archived: gone from the main list");
  assert(/Archived tests \(1\)/.test(await page.textContent("#archived summary")) && !(await page.$eval("#archived", (d) => d.open)), "under a closed “Archived tests (1)”");
  assert(!/Make-up Quiz/.test(await page.$$eval(".test-group", (gs) => gs.filter((g) => !g.closest("#archived")).map((g) => g.textContent).join(" "))), "not counted in its course's group");
  assert((await page.evaluate(() => { const t = MGStore.db.tests.find((x) => x.title === "Make-up Quiz"); return MGStore.testByCode(t.code) === t; })), "its sheets still scan (found by code)");
  await page.goto(base + `/#/test/${t1}/results`);
  await page.waitForSelector(".archived-note");
  await page.click("[data-unarchive]");
  await page.waitForFunction((id) => !MGStore.getTest(id).archived && !document.querySelector(".archived-note"), t1);
  assert(true, "Restore on the test's own page");
  await page.goto(base + "/#/tests");
  await page.waitForSelector(".test-group");
  assert(!(await page.$("#archived")), "nothing archived: no Archived section");

  // ---- move a section; merge a one-section course into another ----
  await page.goto(base + `/#/courses/${ids.secs[1].id}`);
  await page.waitForSelector("#c-move");
  dialogs.push(true);
  await page.selectOption("#c-move", { label: "AB Calculus" });
  await page.waitForFunction(() => /AB Calculus/.test(document.querySelector("#c-course-name").value));
  assert((await navText()).startsWith("#AB Calculus /   Period 1 /   Period 3 /   Period 4"), "Period 4 moved to AB Calculus: " + (await navText()));
  const mv = await page.evaluate(() => MGStore.db.classes.find((c) => c.id && c.name === "Period 4").students.length);
  assert(mv === 1, "with its roster");
  const mvId = await page.evaluate(() => MGStore.sectionsOf(MGStore.db.courses.find((c) => c.name === "Multivariable"))[0].id);
  await page.goto(base + `/#/courses/${mvId}`);
  await page.waitForSelector("#c-move");
  dialogs.push(true);
  await page.selectOption("#c-move", { label: "Physics" });
  await page.waitForFunction(() => !MGStore.db.courses.some((c) => c.name === "Multivariable"));
  const merged = await page.evaluate(() => { const t = MGStore.db.tests.find((x) => x.title === "Vectors Quiz"); return { course: MGStore.testCourse(t).name, secs: MGStore.testSections(t).map(MGStore.sectionName).join(",") }; });
  assert(merged.course === "Physics" && /Multivariable/.test(merged.secs), "Multivariable merged into Physics as a section; its test moved too: " + JSON.stringify(merged));

  // ---- delete a section, then a course ----
  const p6 = await page.evaluate(() => MGStore.db.classes.find((c) => c.name === "Period 6").id);
  await page.goto(base + `/#/courses/${p6}`);
  await page.waitForSelector("#c-del");
  await page.click("#c-del");
  await page.waitForFunction(() => !MGStore.db.classes.some((c) => c.name === "Period 6"));
  assert(true, "Delete section");
  await page.waitForSelector("#c-del-course");
  const phys = await page.evaluate(() => MGStore.db.courses.find((c) => c.name === "Physics").id);
  await page.goto(base + `/#/courses/${phys}`);
  await page.waitForSelector("#c-del-course");
  await page.click("#c-del-course");
  await page.waitForFunction(() => !MGStore.db.courses.some((c) => c.name === "Physics"));
  const orphan = await page.evaluate(() => { const t = MGStore.db.tests.find((x) => x.title === "Vectors Quiz"); return !!t && !MGStore.testCourse(t); });
  assert(orphan, "Delete course: its tests stay, not assigned to a course");

  // ---- an old backup is converted on import ----
  const counts = await page.evaluate((old) => {
    MGStore.eraseAll();
    return MGStore.importJSON(JSON.stringify({ app: "multigrader", ...old }));
  }, OLD);
  const after = await page.evaluate(() => MGStore.db.courses.map((c) => `${c.name}[${MGStore.sectionsOf(c).map((s) => s.name || "-").join(",")}]`).join(" "));
  assert(counts.tests === 4 && after === "AB Calculus[Period 1,Period 3] Multivariable[-]", "old backup imported as courses: " + after);

  assert(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await browser.close();
  srv.close();
  console.log("\nCourses E2E passed");
})().catch((e) => { console.error(e); process.exit(1); });
