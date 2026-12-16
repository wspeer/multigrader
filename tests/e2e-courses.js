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
// This school year, as the app works it out (a new one starts in July).
function St_yearNow() { const d = new Date(); const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; return `${y}–${y + 1}`; }
const PHYS = `Physics (${St_yearNow().slice(0, 5)}${St_yearNow().slice(7)})`; // "Physics (2026–27)"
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
  const navText = () => page.$$eval(".class-list > .course-head, .class-list > a", (els) => els.map((e) => (e.classList.contains("course-head") ? "#" : e.classList.contains("section-link") ? "  " : "") + (() => { const x = e.cloneNode(true); x.querySelectorAll(".yr, .muted").forEach((y) => y.remove()); return x.textContent.trim(); })()).join(" / "));
  const yearHeads = () => page.$$eval(".class-list > .year-head > span", (x) => x.map((e) => e.textContent).join(" | "));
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
  await page.click("#c-new");
  const yopts = await page.$$eval("#nc-year option", (o) => o.map((x) => x.textContent).join(" | "));
  assert(await page.isVisible("#c-new-form") && (await page.inputValue("#nc-year")) === "" && yopts === ` | ${St_yearNow()} | Add year…`, "new course form: school year blank; offers this year, then Add year…: " + yopts);
  await page.fill("#nc-name", "Physics");
  await page.selectOption("#nc-year", St_yearNow());
  await page.click("#nc-create");
  await page.waitForFunction(() => document.querySelector("#c-course-name") && document.querySelector("#c-course-name").value === "Physics");
  assert((await page.inputValue("#c-year")) === St_yearNow() && (await yearHeads()) === St_yearNow().slice(0, 5) + St_yearNow().slice(7) + " | No school year", "new course has this school year; the course list is under year headings: " + (await yearHeads()));
  assert((await navText()).startsWith("Physics / "), "this year's courses listed first (the converted ones have no school year)");
  assert(await page.evaluate(() => { const bar = document.querySelector(".section-bar"), mv = document.querySelector("#c-move"), h = document.querySelector("#class-editor h2"); return !!(bar.compareDocumentPosition(mv) & 4) && !!(mv.compareDocumentPosition(h) & 4) && !mv.closest(".danger-zone"); }), "“Move … to” sits between + Add section and the Roster");
  assert((await page.inputValue("#c-course-name")) === "Physics" && !(await page.$("#c-name")) && /One section/.test(await page.textContent(".section-bar")), "new course: one (unnamed) section, no section name to fill in");
  await page.fill("#c-paste", "Garcia, Maria\nChen, David");
  await page.waitForSelector("#imp-add:not([disabled])");
  await page.click("#imp-add");
  await page.waitForSelector("tr[data-sid]");
  dialogs.push("Period 2", "Period 4");
  await page.click("#c-add-sec");
  await page.waitForSelector("#c-name");
  assert((await navText()).startsWith("#Physics /   Period 2 /   Period 4 / ") && (await page.inputValue("#c-name")) === "Period 4", "+ Add section: names the current section (Period 2), then adds Period 4: " + (await navText()));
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
  await page.selectOption("#t-course", { label: PHYS });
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
  assert((await navText()).includes("#AB Calculus /   Period 1 /   Period 3 /   Period 4"), "Period 4 moved to AB Calculus: " + (await navText()));
  const mv = await page.evaluate(() => MGStore.db.classes.find((c) => c.id && c.name === "Period 4").students.length);
  assert(mv === 1, "with its roster");
  const mvId = await page.evaluate(() => MGStore.sectionsOf(MGStore.db.courses.find((c) => c.name === "Multivariable"))[0].id);
  await page.goto(base + `/#/courses/${mvId}`);
  await page.waitForSelector("#c-move");
  dialogs.push(true);
  await page.selectOption("#c-move", { label: PHYS });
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

  // ---- school years ----
  // A year typed into the new course's name becomes its school year.
  await page.goto(base + "/#/courses");
  await page.click("#c-new");
  await page.fill("#nc-name", "Chemistry 2025-26");
  await page.press("#nc-name", "Enter");
  await page.waitForFunction(() => document.querySelector("#c-course-name") && document.querySelector("#c-course-name").value === "Chemistry");
  assert((await page.inputValue("#c-year")) === "2025–2026", "“Chemistry 2025-26” → Chemistry, school year 2025–2026");
  // Choosing another year in the form.
  await page.click("#c-new");
  await page.fill("#nc-name", "Statistics");
  await page.selectOption("#nc-year", "");
  await page.click("#nc-create");
  await page.waitForFunction(() => document.querySelector("#c-course-name") && document.querySelector("#c-course-name").value === "Statistics");
  assert((await page.inputValue("#c-year")) === "", "No school year chosen");
  // "Add year…": asks for one and chooses it.
  dialogs.push("2024-25");
  await page.selectOption("#c-year", "add");
  await page.waitForFunction(() => /2024–25/.test(document.querySelector(".class-list").textContent));
  assert((await page.inputValue("#c-year")) === "2024–2025" && (await page.evaluate(() => MGStore.db.courses.find((c) => c.name === "Statistics").year)) === "2024–2025", "Add year…: 2024-25 added and chosen");
  dialogs.push("next year");
  await page.selectOption("#c-year", "add");
  await page.waitForTimeout(200);
  assert((await page.inputValue("#c-year")) === "2024–2025", "Add year… with something that isn't a year: nothing changes");
  await page.selectOption("#c-year", "2025–2026");
  await page.waitForFunction(() => /2025–26/.test(document.querySelector(".class-list").textContent));
  assert((await page.evaluate(() => MGStore.db.courses.find((c) => c.name === "Statistics").year)) === "2025–2026", "changing the school year in the course editor");
  const navOrder = (await navText()).split(" / ").filter((x) => !x.startsWith("  ")).map((x) => x.replace("#", ""));
  assert(navOrder.indexOf("Chemistry") < navOrder.indexOf("AB Calculus") && navOrder.indexOf("Chemistry") > -1 && (await yearHeads()) === "2025–26 | No school year", "older years after newer, courses with no year last: " + navOrder.join(", ") + " / " + (await yearHeads()));
  assert((await page.$$eval("[data-arch-year]", (b) => b.map((x) => x.dataset.archYear).join())) === "2025–2026", "an Archive year button on each year (none for No school year)");
  const chem = await page.evaluate(() => MGStore.db.courses.find((c) => c.name === "Chemistry").id);
  await page.evaluate((cid) => { const t = MGStore.db.tests.find((x) => x.title === "Unit 1 Test"); MGStore.setTestCourse(t, cid); MGStore.save(); }, chem);
  await page.goto(base + "/#/tests");
  await page.waitForSelector(".test-group .yr");
  assert(/^Not assigned to a course .* \| AB Calculus 2 tests: .* \| Chemistry 2025–26 1 test: Unit 1 Test$/.test(await groups()), "Tests page: courses A–Z (unassigned first), the year after the course name: " + (await groups()));
  const t1b = await page.evaluate(() => MGStore.db.tests.find((x) => x.title === "Unit 1 Test").id);
  await page.goto(base + `/#/test/${t1b}/build`);
  await page.waitForSelector("#t-course");
  assert((await page.$eval("#t-course", (s) => s.selectedOptions[0].textContent)) === "Chemistry (2025–26)", "Build: “Chemistry (2025–26)” in the course list");
  await page.goto(base + `/#/test/${t1b}/print`);
  await page.waitForSelector("#preview svg");
  assert(!/2025/.test(await page.textContent("#preview")), "no school year on the printed sheets");

  // ---- archive a whole school year ----
  // A Statistics test archived on its own beforehand stays archived after a restore.
  const own = await page.evaluate(() => { const t = MGStore.addTest(); t.title = "Old Stats Quiz"; MGStore.setTestCourse(t, MGStore.db.courses.find((c) => c.name === "Statistics").id); t.archived = true; MGStore.save(); return t.id; });
  await page.goto(base + "/#/courses");
  await page.waitForSelector("[data-arch-year='2025–2026']");
  let archMsg = "";
  page.once("dialog", (d) => { archMsg = d.message(); });
  dialogs.push(true);
  await page.click("[data-arch-year='2025–2026']");
  await page.waitForSelector(".archived-years");
  assert(/Archive 2025–26\? Its 2 courses/.test(archMsg) && /1 test move/.test(archMsg), "asks first: " + archMsg);
  const navAfter = await navText();
  assert(!/Chemistry|Statistics/.test(navAfter) && !/2025–26/.test(await yearHeads()), "2025–26's courses leave the course list: " + navAfter);
  assert(/Archived years \(1\)/.test(await page.textContent(".archived-years summary")) && !(await page.$eval(".archived-years", (d) => d.open)), "under a closed “Archived years (1)”");
  const st = await page.evaluate(() => { const t = MGStore.db.tests.find((x) => x.title === "Unit 1 Test"); return { archived: t.archived, course: MGStore.testCourse(t).name }; });
  assert(st.archived && st.course === "Chemistry", "its test is archived, still in Chemistry");
  await page.goto(base + "/#/tests");
  await page.waitForSelector("#archived");
  assert(/Archived tests \(2\)/.test(await page.textContent("#archived summary")), "Tests page: under Archived tests");
  const t1c = await page.evaluate(() => MGStore.db.tests.find((x) => x.title === "Make-up Quiz").id);
  await page.goto(base + `/#/test/${t1c}/build`);
  await page.waitForSelector("#t-course");
  const opts = await page.$$eval("#t-course option", (o) => o.map((x) => x.textContent).join(" | "));
  assert(!/Chemistry|Statistics/.test(opts), "Build: archived courses aren't offered: " + opts);
  const chemSec = await page.evaluate(() => MGStore.sectionsOf(MGStore.db.courses.find((c) => c.name === "Chemistry"))[0].id);
  await page.goto(base + `/#/courses/${chemSec}`);
  await page.waitForSelector(".archived-note [data-restore-year]");
  assert(await page.$eval(".archived-years", (d) => d.open) && (await page.$eval(".class-list .active", (a) => !!a.closest(".archived-years"))), "an archived course still opens (its roster), its year open in the list");
  await page.click(".archived-note [data-restore-year]");
  await page.waitForFunction(() => !document.querySelector(".archived-years"));
  const rs = await page.evaluate((id) => ({ unit1: MGStore.db.tests.find((x) => x.title === "Unit 1 Test").archived, own: MGStore.getTest(id).archived, courses: MGStore.db.courses.filter((c) => c.archived).length }), own);
  assert(!rs.unit1 && rs.own && rs.courses === 0 && /Chemistry/.test(await navText()), "Restore: courses back, the year's tests back; a test archived on its own stays archived: " + JSON.stringify(rs));

  // ---- an old backup is converted on import ----
  const counts = await page.evaluate((old) => {
    MGStore.eraseAll();
    return MGStore.importJSON(JSON.stringify({ app: "multigrader", ...old }));
  }, OLD);
  const after = await page.evaluate(() => MGStore.db.courses.map((c) => `${c.name}[${MGStore.sectionsOf(c).map((s) => s.name || "-").join(",")}]`).join(" "));
  assert(counts.tests === 4 && after === "AB Calculus[Period 1,Period 3] Multivariable[-]", "old backup imported as courses: " + after);

  // ---- courses saved before school years: the year comes out of the name ----
  const ctx2 = await browser.newContext();
  const COURSES = {
    v: 1,
    courses: [{ id: "k1", name: "AB Calculus 2026-27" }, { id: "k2", name: "Geometry" }, { id: "k3", name: "(2025-2026) Precalculus" }],
    classes: [
      { id: "x1", courseId: "k1", name: "D Block", students: [] }, { id: "x2", courseId: "k1", name: "E Block", students: [] },
      { id: "x3", courseId: "k2", name: "Block E (2025-26)", students: [] }, { id: "x4", courseId: "k3", name: "", students: [] },
    ],
    tests: [], scans: [],
  };
  await ctx2.addInitScript((d) => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.setItem("multigrader.db.v1", JSON.stringify(d));
      localStorage.setItem("multigrader.db.v1.before-courses", "{}");
      sessionStorage.setItem("seeded", "1");
    }
  }, COURSES);
  const p2 = await ctx2.newPage();
  p2.on("pageerror", (e) => errors.push(e.message));
  await p2.goto(base + "/#/courses");
  await p2.waitForSelector(".class-list");
  const yrs = await p2.evaluate(() => MGStore.db.courses.map((c) => `${c.name}|${c.year}|${MGStore.sectionsOf(c).map((s) => s.name).join(",")}`).join("; "));
  assert(yrs === "AB Calculus|2026–2027|D Block,E Block; Geometry|2025–2026|Block E; Precalculus|2025–2026|", "school years taken out of course and section names: " + yrs);
  assert(await p2.evaluate((d) => localStorage.getItem("multigrader.db.v1.before-school-years") === JSON.stringify(d) && localStorage.getItem("multigrader.db.v1.before-courses") === "{}", COURSES), "the data as it was is kept (the earlier copy left alone)");
  const p2list = await p2.$$eval(".class-list > *", (els) => els.map((e) => e.textContent.replace(/\s+/g, " ").trim()).join(" / "));
  assert(p2list === "2026–27Archive year / AB Calculus / D Block 0 / E Block 0 / 2025–26Archive year / Geometry 0 / Precalculus 0", "listed under year headings: " + p2list);
  await ctx2.close();

  assert(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await browser.close();
  srv.close();
  console.log("\nCourses E2E passed");
})().catch((e) => { console.error(e); process.exit(1); });
