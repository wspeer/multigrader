/* MultiGrader — data storage.
 *
 * Courses (each with one or more sections, a section being a class roster),
 * tests and scan results live in localStorage as one JSON document.
 * In the data a section is stored in `classes` (its course in `courseId`;
 * its name may be blank when the course has just one section), since a
 * test's `sections` are the parts of its question format.
 * Straightened sheet images (for reviewing a scan) live in IndexedDB, since
 * they are too big for localStorage. Nothing ever leaves this browser except
 * through an explicit Export.
 */
(function (root) {
  "use strict";
  const L = root.MGLayout;
  const KEY = "multigrader.db.v1";

  function empty() {
    return { v: 1, courses: [], classes: [], tests: [], scans: [] };
  }

  let db = empty();
  let loadedRaw = null;
  try {
    const raw = (loadedRaw = localStorage.getItem(KEY));
    if (raw) db = Object.assign(empty(), JSON.parse(raw));
  } catch (e) {
    console.warn("Could not load saved data", e);
  }

  const listeners = [];
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      alert("Could not save — browser storage may be full. Export a backup and delete old tests.\n\n" + e.message);
    }
    listeners.forEach((f) => f());
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const now = () => new Date().toISOString();
  const today = () => new Date().toISOString().slice(0, 10);

  /* ---------------- courses, sections & students ---------------- */

  function getClass(id) { return db.classes.find((c) => c.id === id); }
  function getCourse(id) { return id ? db.courses.find((c) => c.id === id) : null; }
  const natural = (a, b) => (a.name || "").localeCompare(b.name || "", undefined, { numeric: true, sensitivity: "base" });
  /* A course's sections, in name order (Period 2 before Period 10). */
  function sectionsOf(course) {
    return course ? db.classes.filter((c) => c.courseId === course.id).sort(natural) : [];
  }
  function courseOf(cls) { return cls ? getCourse(cls.courseId) : null; }
  /* "AB Calculus · Period 3", or just "AB Calculus" for an unnamed section. */
  function sectionLabel(cls) {
    if (!cls) return "";
    const c = courseOf(cls);
    if (!c) return cls.name || "";
    return cls.name ? `${c.name} · ${cls.name}` : c.name;
  }
  /* The section's own name ("Period 3"), or the course's if it has none. */
  function sectionName(cls) {
    if (!cls) return "";
    return cls.name || (courseOf(cls) || {}).name || "";
  }

  /* Split an old class name into course and section:
   * "Algebra II – Period 3", "AB Calc: Block A", "Geometry (P5)",
   * "Biology Period 2" → course + section; anything else is all course. */
  function splitClassName(name) {
    const n = String(name || "").trim();
    const SEC = /^(?:period|per\.?|pd\.?|p|block|blk|section|sec\.?|hour|hr|mod|group|grp)\s*\.?\s*[\w-]+$/i;
    let m = /^(.+?)\s+[–—-]\s+(.+)$/.exec(n) || /^(.+?)\s*:\s*(.+)$/.exec(n) || /^(.+?)\s*\(([^()]+)\)$/.exec(n);
    if (m) return { course: m[1].trim(), section: m[2].trim() };
    m = /^(.+?),\s*(.+)$/.exec(n);
    if (m && SEC.test(m[2].trim())) return { course: m[1].trim(), section: m[2].trim() };
    m = /^(.+?)\s+((?:period|per\.?|pd\.?|block|blk|section|sec\.?|hour|hr)\s*\.?\s*[\w-]+)$/i.exec(n);
    if (m) return { course: m[1].trim(), section: m[2].trim() };
    return { course: n || "New course", section: "" };
  }
  function findOrAddCourse(name, year) {
    const key = name.trim().toLowerCase();
    year = year || "";
    let c = db.courses.find((x) => x.name.trim().toLowerCase() === key && (x.year || "") === year);
    if (!c) { c = { id: uid(), name: name.trim(), year, updatedAt: now() }; db.courses.push(c); }
    return c;
  }

  /* School years, stored as "2026–2027" (shown as "2026–27"). A new school
   * year starts in July. */
  function schoolYearNow(d) {
    d = d || new Date();
    const y = d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1;
    return `${y}–${y + 1}`;
  }
  function shortYear(year) {
    const m = /^(\d{4})–(\d{4})$/.exec(year || "");
    return m ? `${m[1]}–${m[2].slice(2)}` : year || "";
  }
  /* A school year typed into a name: "AB Calculus 2026-27", "AB Calculus
   * (2026–2027)", "SY 2026-27 Geometry" → { name: "AB Calculus", year: "2026–2027" }. */
  const YR = String.raw`\(?\s*(?:SY\s*)?(?<!\d)(20\d\d)\s*[-–—/]\s*((?:20)?\d\d)(?!\d)\s*\)?`;
  const YR_END = new RegExp(String.raw`^(.*?)[\s,:;·|–—-]*` + YR + "$", "i");
  const YR_START = new RegExp("^" + YR + String.raw`[\s,:;·|–—-]*(.*)$`, "i");
  function splitYear(text) {
    const n = String(text || "").trim();
    let m = YR_END.exec(n), name, a, b;
    if (m) [, name, a, b] = m;
    else if ((m = YR_START.exec(n))) [, a, b, name] = m;
    if (!m) return { name: n, year: "" };
    const y1 = +a;
    const ok = b.length === 2 ? +b === (y1 + 1) % 100 : +b === y1 + 1;
    if (!ok) return { name: n, year: "" };
    return { name: name.trim(), year: `${y1}–${y1 + 1}` };
  }
  /* "AB Calculus (2026–27)", for plain text such as a dropdown. */
  function courseTitle(c) {
    if (!c) return "";
    return c.year ? `${c.name} (${shortYear(c.year)})` : c.name;
  }
  /* Courses, the latest school year first (no year last), then A–Z. */
  function sortedCourses() {
    return db.courses.slice()
      .sort((a, b) => (b.year || "").localeCompare(a.year || "") || natural(a, b));
  }
  /* Courses in use (not archived with their school year). */
  function activeCourses() { return db.courses.filter((c) => !c.archived); }
  /* Archive a school year: its courses leave the course lists and its tests go
   * to Archived tests (results kept; sheets still scan). Restoring the year
   * brings back the courses and the tests archived with it (not tests
   * archived on their own before). */
  function archiveYear(year) {
    const cs = db.courses.filter((c) => c.year && c.year === year && !c.archived);
    const ids = new Set(cs.map((c) => c.id));
    let nTests = 0;
    for (const c of cs) { c.archived = true; c.updatedAt = now(); }
    for (const t of db.tests) {
      const c = testCourse(t);
      if (!c || !ids.has(c.id) || t.archived) continue;
      t.archived = true; t.archivedWithYear = year; t.updatedAt = now(); nTests++;
    }
    save();
    return { courses: cs.length, tests: nTests };
  }
  function restoreYear(year) {
    let nCourses = 0, nTests = 0;
    for (const c of db.courses) if (c.archived && c.year === year) { c.archived = false; c.updatedAt = now(); nCourses++; }
    for (const t of db.tests) if (t.archived && t.archivedWithYear === year) { t.archived = false; delete t.archivedWithYear; t.updatedAt = now(); nTests++; }
    save();
    return { courses: nCourses, tests: nTests };
  }

  /* School years to offer: this one and any in use (more via "Add year…"). */
  function yearOptions() {
    const ys = new Set([schoolYearNow()]);
    for (const c of db.courses) if (c.year) ys.add(c.year);
    return [...ys].sort().reverse();
  }

  /* The sections taking a test: its course's, less any left out. (A test
   * made before courses existed may still list its classes instead.) */
  function testSections(t) {
    const c = getCourse(t.courseId);
    if (c) {
      const skip = t.skipSections || [];
      return sectionsOf(c).filter((s) => !skip.includes(s.id));
    }
    return (t.classIds || []).map(getClass).filter(Boolean);
  }
  function testCourse(t) {
    const c = getCourse(t.courseId);
    if (c) return c;
    const first = (t.classIds || []).map(getClass).find(Boolean);
    return first ? courseOf(first) : null;
  }
  /* Assign a test to a course (all its sections), or to none. */
  function setTestCourse(t, courseId) {
    t.courseId = courseId || null;
    t.skipSections = [];
    delete t.classIds;
    t.updatedAt = now();
  }

  /* Bring data from before courses (or from an older backup) up to date:
   * every section belongs to a course, every test to at most one course. */
  function normalize() {
    if (!Array.isArray(db.courses)) db.courses = [];
    let changed = false;
    for (const cls of db.classes) {
      if (cls.courseId && getCourse(cls.courseId)) continue;
      const sy = splitYear(cls.name);
      const { course, section } = splitClassName(sy.name || cls.name);
      cls.courseId = findOrAddCourse(course, sy.year).id;
      cls.name = section;
      changed = true;
    }
    // Courses from before school years: take one from the name, if it has one
    // ("AB Calculus 2026-27"), or from a section's name ("Period 1 (2026-27)").
    for (const c of db.courses) {
      if (c.year !== undefined) continue;
      const sy = splitYear(c.name);
      if (sy.name) c.name = sy.name;
      c.year = sy.year;
      for (const s of db.classes) {
        if (s.courseId !== c.id || !s.name) continue;
        const ss = splitYear(s.name);
        if (!ss.year) continue;
        s.name = ss.name;
        if (!c.year) c.year = ss.year;
      }
      changed = true;
    }
    for (const t of db.tests) {
      if (t.courseId !== undefined && !t.classIds) continue; // already converted
      const secs = (t.classIds || []).map(getClass).filter(Boolean);
      // The course most of its classes are in; the test keeps only that one.
      const tally = new Map();
      for (const s of secs) tally.set(s.courseId, (tally.get(s.courseId) || 0) + 1);
      const best = [...tally.entries()].sort((a, b) => b[1] - a[1])[0];
      const cid = best ? best[0] : null;
      t.courseId = cid;
      t.skipSections = cid ? sectionsOf(getCourse(cid)).filter((s) => !secs.includes(s)).map((s) => s.id) : [];
      delete t.classIds;
      changed = true;
    }
    // A course with no sections left gets an (unnamed) one.
    for (const c of db.courses) {
      if (!db.classes.some((s) => s.courseId === c.id)) { db.classes.push({ id: uid(), courseId: c.id, name: "", students: [], updatedAt: now() }); changed = true; }
    }
    return changed;
  }

  function studentName(s) { return s ? `${s.first} ${s.last}`.trim() : ""; }
  function sortName(s) { return `${s.last} ${s.first}`.toLowerCase(); }

  function sortedStudents(cls) {
    return (cls ? cls.students : []).slice().sort((a, b) => sortName(a).localeCompare(sortName(b)));
  }

  function findStudent(id) {
    for (const c of db.classes) {
      const s = c.students.find((x) => x.id === id);
      if (s) return { student: s, cls: c };
    }
    return null;
  }

  /* Pasted or recognized roster text → [{ first, last, form }] (see js/roster.js). */
  function parseRoster(text) {
    return root.MGRoster.parse(text);
  }

  /* A new course with one (unnamed) section; returns the course. */
  function addCourse(name, year) {
    // A year typed into the name ("AB Calculus 2026-27") becomes the course's year.
    const sy = splitYear(name);
    if (sy.year && sy.name) { name = sy.name; if (year === undefined) year = sy.year; }
    if (year === undefined) year = schoolYearNow();
    const c = { id: uid(), name: (name || "").trim() || "New course", year: year || "", updatedAt: now() };
    db.courses.push(c);
    db.classes.push({ id: uid(), courseId: c.id, name: "", students: [], updatedAt: now() });
    save();
    return c;
  }
  /* A new section of a course; returns the section. */
  function addSection(course, name) {
    const s = { id: uid(), courseId: course.id, name: (name || "").trim(), students: [], updatedAt: now() };
    db.classes.push(s);
    course.updatedAt = now();
    save();
    return s;
  }
  /* Older form: a section from a class name ("Algebra II – Period 3"), its
   * course found or made from the name. Returns the section. */
  function addClass(name) {
    const { course, section } = splitClassName(name || "New class");
    const c = findOrAddCourse(course);
    const lone = sectionsOf(c);
    // A brand-new course's placeholder section is used rather than adding another.
    const blank = lone.length === 1 && !lone[0].name && !lone[0].students.length ? lone[0] : null;
    const s = blank || { id: uid(), courseId: c.id, name: "", students: [], updatedAt: now() };
    s.name = section;
    if (!blank) db.classes.push(s);
    save();
    return s;
  }
  /* Delete a section; tests keep their scans. The last section of a course
   * can't be deleted (delete the course instead). */
  function deleteSection(s) {
    db.classes = db.classes.filter((x) => x !== s);
    for (const t of db.tests) if (t.skipSections) t.skipSections = t.skipSections.filter((id) => id !== s.id);
    save();
  }
  /* Delete a course and its sections; its tests become unassigned (scans kept). */
  function deleteCourse(c) {
    const ids = new Set(sectionsOf(c).map((s) => s.id));
    db.classes = db.classes.filter((s) => !ids.has(s.id));
    db.courses = db.courses.filter((x) => x !== c);
    for (const t of db.tests) if (t.courseId === c.id) { t.courseId = null; t.skipSections = []; t.updatedAt = now(); }
    save();
  }
  /* Move a section to another course. A course left with no sections is
   * merged into the other one (its tests move too). */
  function moveSection(s, toCourse) {
    const from = courseOf(s);
    if (!from || from === toCourse) return;
    s.courseId = toCourse.id;
    s.updatedAt = now();
    if (!sectionsOf(from).length) {
      for (const t of db.tests) if (t.courseId === from.id) { t.courseId = toCourse.id; t.updatedAt = now(); }
      db.courses = db.courses.filter((x) => x !== from);
    }
    save();
  }

  /* ---------------- tests ---------------- */

  function getTest(id) { return db.tests.find((t) => t.id === id); }
  function testByCode(code) { return db.tests.find((t) => t.code === code) || null; }

  function newTestCode() {
    let c;
    do { c = 1 + Math.floor(Math.random() * 65534); } while (db.tests.some((t) => t.code === c));
    return c;
  }

  function addTest() {
    const t = {
      id: uid(),
      code: newTestCode(),
      title: "",
      date: today(),
      courseId: activeCourses().length === 1 ? activeCourses()[0].id : null,
      skipSections: [],
      sections: [{ id: uid(), count: 10, type: "AE", points: 1, key: [] }],
      sheets: [],
      nextSheet: 1,
      createdAt: now(),
      updatedAt: now(),
    };
    db.tests.unshift(t);
    save();
    return t;
  }

  function duplicateTest(src) {
    const t = JSON.parse(JSON.stringify(src));
    Object.assign(t, { id: uid(), code: newTestCode(), title: (src.title || "Untitled test") + " (copy)", sheets: [], nextSheet: 1, createdAt: now(), updatedAt: now() });
    const orders = t.versionOrders || {};
    t.versionOrders = {};
    t.sections.forEach((s) => {
      const old = s.id;
      s.id = uid();
      for (const v of Object.keys(orders)) if (orders[v][old]) (t.versionOrders[v] = t.versionOrders[v] || {})[s.id] = orders[v][old];
    });
    db.tests.unshift(t);
    save();
    return t;
  }

  function deleteTest(t) {
    const ids = db.scans.filter((s) => s.testId === t.id).map((s) => s.id);
    db.scans = db.scans.filter((s) => s.testId !== t.id);
    db.tests = db.tests.filter((x) => x.id !== t.id);
    ids.forEach(deleteImage);
    deleteImage("file:" + t.id); // the test's uploaded Word/LaTeX file
    save();
  }

  /* The answer key lives on each section (so inserting a section never shifts
   * later answers). flatKey() gives one accepted-letters string per question,
   * dropping letters that are no longer valid choices. */
  /* Key strings: "B" one answer; "AC" either A or C earns credit;
   * "&AC" both A and C must be bubbled (and nothing else), no partial credit. */
  function keyInfo(k) {
    k = k || "";
    const all = k[0] === "&";
    const letters = all ? k.slice(1) : k;
    return { letters, all: all && letters.length > 1 };
  }
  function makeKey(letters, all) {
    const l = [...new Set(letters.split(""))].sort().join("");
    return all && l.length > 1 ? "&" + l : l;
  }
  function keyCorrect(k, resp) {
    const { letters, all } = keyInfo(k);
    if (!letters) return null;
    if (all) return resp.split("").sort().join("") === letters;
    return resp.length === 1 && letters.includes(resp);
  }
  /* Human-readable: "B", "A or C", "A + C". */
  function keyText(k) {
    const { letters, all } = keyInfo(k);
    return letters.split("").join(all ? " + " : " or ");
  }

  function flatKey(t) {
    const out = [];
    for (const s of t.sections) {
      const ch = L.sectionChoices(s);
      const n = Math.max(0, parseInt(s.count, 10) || 0);
      for (let i = 0; i < n; i++) {
        const { letters, all } = keyInfo(s.key && s.key[i]);
        out.push(makeKey(letters.split("").filter((c) => ch.includes(c)).join(""), all));
      }
    }
    return out;
  }

  /* ---------------- versions ---------------- */

  /* Order of one section on a version: list of Version-A positions (0-based,
   * within the section). Invalid or missing entries are repaired. */
  function sectionOrder(t, label, s) {
    const n = Math.max(0, parseInt(s.count, 10) || 0);
    const base = Array.from({ length: n }, (_, i) => i);
    if (label === "A") return base;
    const saved = (t.versionOrders && t.versionOrders[label] && t.versionOrders[label][s.id]) || [];
    const seen = new Set();
    const out = [];
    for (const x of saved) if (Number.isInteger(x) && x >= 0 && x < n && !seen.has(x)) { seen.add(x); out.push(x); }
    for (const x of base) if (!seen.has(x)) out.push(x);
    return out;
  }

  function setSectionOrder(t, label, s, order) {
    if (t.versionLocks && t.versionLocks[label]) return; // locked versions never change
    t.versionOrders = t.versionOrders || {};
    t.versionOrders[label] = t.versionOrders[label] || {};
    t.versionOrders[label][s.id] = order;
  }

  /* perm[sheet position] = Version-A question index, for the whole test. */
  function versionMap(t, label) {
    const perm = [];
    let start = 0;
    for (const s of t.sections) {
      const o = sectionOrder(t, label, s);
      for (const x of o) perm.push(start + x);
      start += o.length;
    }
    return perm;
  }

  /* The key in a version's own question order. */
  function versionKey(t, label) {
    const fk = flatKey(t);
    return versionMap(t, label).map((m) => fk[m]);
  }

  function questionPoints(t) {
    const out = [];
    for (const s of t.sections) {
      const n = Math.max(0, parseInt(s.count, 10) || 0);
      const p = parseFloat(s.points);
      for (let i = 0; i < n; i++) out.push(isFinite(p) && p >= 0 ? p : 1);
    }
    return out;
  }

  function isPrinted(t) { return t.sheets && t.sheets.length > 0; }

  /* Changing the bubble format invalidates printed sheets: give the test a new
   * code so old sheets are rejected instead of being mis-read. */
  function resetFormat(t) {
    t.code = newTestCode();
    t.sheets = [];
    t.nextSheet = 1;
    t.updatedAt = now();
    save();
  }

  /* The sheet code for a student on a test (created on first print). */
  function sheetFor(t, studentId, classId) {
    let s = t.sheets.find((x) => x.studentId === studentId);
    if (!s) {
      s = { code: t.nextSheet++, studentId, classId, printedAt: now() };
      t.sheets.push(s);
    }
    return s;
  }

  function newBlankSheet(t, classId) {
    const s = { code: t.nextSheet++, studentId: null, classId: classId || null, printedAt: now() };
    t.sheets.push(s);
    return s;
  }

  function sheetInfo(t, code) { return t.sheets.find((s) => s.code === code) || null; }

  /* ---------------- scans & grading ---------------- */

  function scansFor(t) { return db.scans.filter((s) => s.testId === t.id); }

  function effectiveResponse(scan, i) {
    const o = scan.overrides && scan.overrides[i];
    return o != null ? o : scan.responses[i] || "";
  }

  /* Grade a scan as a given version. items[] is in Version-A order (for
   * stats); byPos[] is in the order printed on this student's version. */
  function gradeAs(t, scan, label) {
    const pts = questionPoints(t);
    const fk = flatKey(t);
    const perm = versionMap(t, label);
    let score = 0, possible = 0;
    const items = new Array(fk.length);
    const byPos = perm.map((m, pos) => {
      const resp = effectiveResponse(scan, pos);
      const key = fk[m];
      const correct = keyCorrect(key, resp);
      const it = { pos, q: m, resp, key, correct, points: correct ? pts[m] : 0 };
      if (correct !== null) possible += pts[m];
      if (correct) score += pts[m];
      items[m] = it;
      return it;
    });
    return { score, possible, pct: possible ? (100 * score) / possible : 0, items, byPos };
  }

  /* Which version a scan is: the bubbled one (or the teacher's override);
   * if it's blank or unclear, the version whose key fits best (flagged). */
  function scanVersion(t, scan) {
    const labels = L.versionLabels(t);
    if (labels.length < 2) return { label: "A", inferred: false };
    const v = scan.versionOverride != null ? scan.versionOverride : scan.version || "";
    if (v.length === 1 && labels.includes(v)) return { label: v, inferred: false, read: scan.version };
    let best = labels[0], bestScore = -1;
    for (const l of labels) {
      const sc = gradeAs(t, scan, l).score;
      if (sc > bestScore) { best = l; bestScore = sc; }
    }
    return { label: best, inferred: true, read: scan.version || "" };
  }

  function grade(t, scan) {
    const v = scanVersion(t, scan);
    const g = gradeAs(t, scan, v.label);
    g.version = v.label;
    g.versionInferred = v.inferred;
    return g;
  }

  /* Flag to show for a sheet position, hiding "two bubbles" when the key
   * actually requires several answers, and anything the teacher corrected or
   * confirmed as read. A blank answer is flagged too (a skipped question, or
   * a mark too light to read). */
  function shownFlag(scan, g, pos) {
    if (scan.manual) return null; // typed in by the teacher: nothing to check
    if (scan.overrides && scan.overrides[pos] != null) return null;
    if (scan.confirmed && scan.confirmed[pos]) return null;
    const f = scan.flags[pos];
    if (f === "multiple" && keyInfo(g.byPos[pos] && g.byPos[pos].key).all) return null;
    if (f) return f;
    const it = g.byPos && g.byPos[pos];
    if (it && !it.resp && it.key) return "blank";
    return null;
  }
  function flagCount(scan, g) {
    let n = 0;
    for (let i = 0; i < scan.flags.length; i++) if (shownFlag(scan, g, i)) n++;
    if (g.versionInferred) n++;
    return n;
  }

  /* Store a scanner result. Re-scanning the same sheet replaces the old scan. */
  function saveScan(t, result) {
    const sheet = sheetInfo(t, result.sheetCode);
    let scan = db.scans.find((s) => s.testId === t.id && s.sheetCode === result.sheetCode);
    const replaced = !!scan;
    if (!scan) {
      scan = { id: uid(), testId: t.id, sheetCode: result.sheetCode, studentId: sheet ? sheet.studentId : null };
      db.scans.push(scan);
    }
    Object.assign(scan, {
      responses: result.responses,
      flags: result.flags,
      darkness: result.darkness,
      offsets: result.offsets,
      version: result.version,
      versionFlag: result.versionFlag,
      versionOffset: result.versionOffset,
      versionOverride: null,
      overrides: {},
      confirmed: {}, // flagged questions the teacher checked and accepted as read
      scannedAt: now(),
      updatedAt: now(),
    });
    if (sheet && sheet.studentId && !scan.studentId) scan.studentId = sheet.studentId;
    delete scan.manual; // the sheet turned up: its scan replaces answers typed in by hand
    save();
    return { scan, replaced };
  }

  /* Answers typed in by the teacher for a student whose sheet wasn't
   * scanned (a lost sheet): stored like a scan with no picture, so it counts
   * in the scores and item analysis. It takes the student's printed sheet
   * code, if there is one, so scanning that sheet later replaces it. */
  function addManualScan(t, studentId) {
    const n = L.questionChoices(t).length;
    const sheet = t.sheets.find((s) => s.studentId === studentId);
    const scan = {
      id: uid(), testId: t.id, sheetCode: sheet ? sheet.code : null, studentId, manual: true,
      responses: new Array(n).fill(""), flags: new Array(n).fill(null), darkness: [], offsets: [],
      version: "", versionFlag: null, versionOffset: null, versionOverride: null,
      overrides: {}, confirmed: {}, scannedAt: now(), updatedAt: now(),
    };
    db.scans.push(scan);
    save();
    return scan;
  }

  function deleteScan(scan) {
    db.scans = db.scans.filter((s) => s.id !== scan.id);
    deleteImage(scan.id);
    save();
  }
  /* Every scanned sheet of a test (the test, its key and printed sheets stay). */
  function deleteScansFor(t) {
    const ids = scansFor(t).map((s) => s.id);
    db.scans = db.scans.filter((s) => s.testId !== t.id);
    ids.forEach(deleteImage);
    save();
    return ids.length;
  }

  /* ---------------- images (IndexedDB) ---------------- */

  let idbP = null;
  function idb() {
    if (!idbP) {
      idbP = new Promise((res, rej) => {
        if (!root.indexedDB) return rej(new Error("no IndexedDB"));
        const r = indexedDB.open("multigrader", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("images");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
    }
    return idbP;
  }
  async function putImage(id, blob) {
    try {
      const d = await idb();
      await new Promise((res, rej) => { const tx = d.transaction("images", "readwrite"); tx.objectStore("images").put(blob, id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    } catch (e) { console.warn("image not saved", e); }
  }
  async function getImage(id) {
    try {
      const d = await idb();
      return await new Promise((res, rej) => { const r = d.transaction("images").objectStore("images").get(id); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); });
    } catch (e) { return null; }
  }
  async function deleteImage(id) {
    try {
      const d = await idb();
      d.transaction("images", "readwrite").objectStore("images").delete(id);
    } catch (e) { /* ignore */ }
  }

  /* ---------------- backup ---------------- */

  function exportJSON() {
    return JSON.stringify({ app: "multigrader", exportedAt: now(), ...db }, null, 1);
  }

  const blobToDataURL = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
  const dataURLToBlob = async (u) => (await fetch(u)).blob();

  /* Saved scan images for the scans on this device: { count, bytes }. */
  async function imageStats() {
    let count = 0, bytes = 0;
    for (const sc of db.scans) {
      const b = await getImage(sc.id);
      if (b) { count++; bytes += b.size; }
    }
    return { count, bytes };
  }

  /* Backup file contents. With images, the scanned sheets are included as
   * data URLs under "images" (scan id → image). */
  async function exportBackup({ images = true } = {}) {
    const out = { app: "multigrader", exportedAt: now(), ...db };
    if (images) {
      out.images = {};
      for (const sc of db.scans) {
        const b = await getImage(sc.id);
        if (b) out.images[sc.id] = await blobToDataURL(b);
      }
    }
    return JSON.stringify(out, null, 1);
  }

  const newer = (a, b) => (a.updatedAt || "") >= (b.updatedAt || "");

  /* Merge a backup into this device. Newer edits win; scans of the same sheet keep the latest. */
  function importJSON(text) {
    const inc = JSON.parse(text);
    if (!inc || !Array.isArray(inc.tests) || !Array.isArray(inc.classes)) throw new Error("This doesn't look like a MultiGrader backup.");
    const counts = { courses: 0, classes: 0, tests: 0, scans: 0 };
    for (const c of inc.courses || []) {
      const i = db.courses.findIndex((x) => x.id === c.id);
      if (i < 0) { db.courses.push(c); counts.courses++; } else if (newer(c, db.courses[i])) { db.courses[i] = c; counts.courses++; }
    }
    const imageIds = []; // imported scans: their image comes from the backup
    const fillIds = []; // scans kept from this device: use the backup's image only if missing
    const dropImages = []; // local images of scans replaced by a different one
    for (const c of inc.classes) {
      const i = db.classes.findIndex((x) => x.id === c.id);
      if (i < 0) { db.classes.push(c); counts.classes++; } else if (newer(c, db.classes[i])) { db.classes[i] = c; counts.classes++; }
    }
    for (const t of inc.tests) {
      const i = db.tests.findIndex((x) => x.id === t.id);
      if (i < 0) { db.tests.push(t); counts.tests++; continue; }
      const cur = db.tests[i];
      const win = newer(t, cur) ? t : cur, lose = win === t ? cur : t;
      // Keep every printed sheet either device knows about.
      if (win.code === lose.code) {
        for (const s of lose.sheets || []) if (!win.sheets.some((x) => x.code === s.code)) win.sheets.push(s);
        win.nextSheet = Math.max(win.nextSheet || 1, lose.nextSheet || 1);
      }
      db.tests[i] = win;
      if (win === t) counts.tests++;
    }
    for (const s of inc.scans || []) {
      const i = db.scans.findIndex((x) => x.id === s.id || (x.testId === s.testId && x.sheetCode === s.sheetCode));
      if (i < 0) { db.scans.push(s); counts.scans++; imageIds.push(s.id); }
      else if (newer(s, db.scans[i])) {
        if (db.scans[i].id !== s.id) dropImages.push(db.scans[i].id);
        db.scans[i] = s; counts.scans++; imageIds.push(s.id);
      } else if (db.scans[i].id === s.id) fillIds.push(s.id);
    }
    normalize(); // a backup from before courses
    save();
    counts.imageIds = imageIds;
    counts.fillIds = fillIds;
    counts.dropImages = dropImages;
    return counts;
  }

  /* Import a backup, including any scanned images it contains. */
  async function importBackup(text) {
    const inc = JSON.parse(text);
    const counts = importJSON(text);
    counts.images = 0;
    for (const id of counts.dropImages) await deleteImage(id);
    if (inc && inc.images) {
      const ok = (u) => typeof u === "string" && /^data:image\/(jpeg|png);base64,/.test(u);
      for (const id of counts.imageIds) {
        if (!ok(inc.images[id])) continue;
        await putImage(id, await dataURLToBlob(inc.images[id]));
        counts.images++;
      }
      for (const id of counts.fillIds) {
        if (!ok(inc.images[id]) || (await getImage(id))) continue;
        await putImage(id, await dataURLToBlob(inc.images[id]));
        counts.images++;
      }
    }
    return counts;
  }

  function eraseAll() {
    db = empty();
    save();
    idb().then((d) => d.transaction("images", "readwrite").objectStore("images").clear()).catch(() => {});
  }

  // Saved data from before courses: convert it once, when loaded.
  // The data as it was is kept once, under its own key, just in case.
  try {
    if (normalize()) {
      // (Data already converted to courses gets a copy from before school years.)
      const BEFORE = KEY + (localStorage.getItem(KEY + ".before-courses") ? ".before-school-years" : ".before-courses");
      try { if (loadedRaw && !localStorage.getItem(BEFORE)) localStorage.setItem(BEFORE, loadedRaw); } catch (e) { /* storage full: convert anyway */ }
      localStorage.setItem(KEY, JSON.stringify(db));
    }
  } catch (e) { console.warn("Could not convert classes to courses", e); }

  root.MGStore = {
    get db() { return db; },
    save, uid, now, today, onChange: (f) => listeners.push(f),
    getClass, studentName, sortedStudents, findStudent, parseRoster, addClass,
    getCourse, sectionsOf, schoolYearNow, shortYear, splitYear, courseTitle, sortedCourses, yearOptions, activeCourses, archiveYear, restoreYear, courseOf, sectionLabel, sectionName, splitClassName, testSections, testCourse, setTestCourse,
    addCourse, addSection, deleteSection, deleteCourse, moveSection, normalize,
    getTest, testByCode, addTest, duplicateTest, deleteTest, flatKey, questionPoints,
    keyInfo, makeKey, keyCorrect, keyText, sectionOrder, setSectionOrder, versionMap, versionKey,
    gradeAs, scanVersion, shownFlag, flagCount,
    isPrinted, resetFormat, sheetFor, newBlankSheet, sheetInfo,
    scansFor, effectiveResponse, grade, saveScan, addManualScan, deleteScan, deleteScansFor,
    putImage, getImage, deleteImage, exportJSON, importJSON, exportBackup, importBackup, imageStats, eraseAll,
  };
})(window);
