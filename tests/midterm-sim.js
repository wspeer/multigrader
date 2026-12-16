// Midterm dress rehearsal, through the app: 50 students in 3 sections of a course, a
// 50-question test (T/F, A/S/N, A–E, a few worth 2 points, an "either" and an
// "all required" answer) with 4 shuffled versions. Prints all named sheets,
// photographs 50 filled-in sheets (phone and webcam, tilted, upside down,
// fingers, blur, uneven light), scans them with "Scan photos…", and checks
// every score against the truth, then results, item analysis, the CSV,
// graded copies and a backup round trip with images.
//   node tests/midterm-sim.js [students] [seed]     (needs poppler-utils)
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const N = +process.argv[2] || 50, SEED = +process.argv[3] || 1;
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
function assert(c, m) { if (!c) throw new Error("ASSERT: " + m); console.log("  ok  " + m); }
const secs = (t0) => ((Date.now() - t0) / 1000).toFixed(1) + " s";
let s0 = SEED * 99991 + 7;
const R = () => ((s0 = (s0 * 1664525 + 1013904223) >>> 0) / 4294967296);
const pick = (a) => a[Math.floor(R() * a.length)];

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mg-mid-"));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(base + "/index.html");

  // ---- classes, test, key, versions ----
  const firsts = ["Ava", "Liam", "Noah", "Emma", "Mia", "Zoë", "José", "Aiden", "Chloe", "Mateo", "Priya", "Kenji", "Fatima", "Owen", "Sofia", "Lucas", "Nora"];
  const lasts = ["Smith", "García", "Nguyen", "O'Brien", "Kowalski", "Patel", "Kim", "Müller", "Rossi", "Okafor", "Silva", "Cohen", "Haddad", "Novak", "Larsen", "Ito", "Diaz"];
  const roster = Array.from({ length: N }, (_, i) => ({ first: firsts[i % firsts.length], last: lasts[(i * 7) % lasts.length] + (i >= lasts.length ? " " + String.fromCharCode(65 + Math.floor(i / lasts.length)) : "") }));
  const setup = await page.evaluate(([roster, seed]) => {
    let s = seed;
    const R = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const St = MGStore, L = MGLayout;
    // One course, three sections.
    const course = St.addCourse("Precalculus");
    St.sectionsOf(course)[0].name = "Period 1";
    St.addSection(course, "Period 3");
    St.addSection(course, "Period 6");
    const classes = St.sectionsOf(course);
    roster.forEach((p, i) => classes[i % 3].students.push({ id: St.uid(), first: p.first, last: p.last }));
    const t = St.addTest();
    t.title = "Precalculus Midterm";
    St.setTestCourse(t, course.id);
    t.versionCount = 4;
    const sec = (count, type, points) => ({ id: St.uid(), count, type, points, key: [] });
    t.sections = [sec(10, "TF", 1), sec(5, "ASN", 1), sec(30, "AE", 1), sec(5, "AE", 2)];
    for (const x of t.sections) {
      const ch = L.sectionChoices(x);
      x.key = Array.from({ length: x.count }, () => ch[Math.floor(R() * ch.length)]);
    }
    t.sections[2].key[3] = "AC";  // Q19: A or C (either)
    t.sections[2].key[7] = "&BD"; // Q23: B and D (all required)
    for (const v of ["B", "C", "D"]) for (const x of t.sections) {
      const o = Array.from({ length: x.count }, (_, i) => i);
      for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; }
      St.setSectionOrder(t, v, x, o);
    }
    St.save();
    const sheets = [];
    for (const c of classes) for (const st of c.students) {
      const sh = St.sheetFor(t, st.id, c.id);
      sheets.push({ sid: st.id, name: St.studentName(st), cls: c.name, code: sh.code });
    }
    St.save();
    const keys = {};
    for (const v of ["A", "B", "C", "D"]) keys[v] = St.versionKey(t, v);
    return { testId: t.id, test: t, sheets, keys, choices: L.questionChoices(t), perm: Object.fromEntries(["A", "B", "C", "D"].map((v) => [v, St.versionMap(t, v)])), points: St.questionPoints(t) };
  }, [roster, SEED]);
  const nq = setup.choices.length;
  assert(setup.sheets.length === N && nq === 50, `${N} students in 3 sections; a ${nq}-question test with 4 versions`);

  // ---- print: all named sheets in one PDF ----
  await page.goto(base + `/#/test/${setup.testId}/print`);
  await page.waitForSelector("#p-pdf");
  await page.check("#p-key");
  let t0 = Date.now();
  const [pdl] = await Promise.all([page.waitForEvent("download"), page.click("#p-pdf")]);
  const pdfFile = path.join(tmp, "sheets.pdf");
  await pdl.saveAs(pdfFile);
  const pages = +(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [pdfFile]).toString()) || [])[1];
  assert(pages === N + 4, `answer-sheet PDF: ${pages} pages (${N} students + 4 version keys), ${(fs.statSync(pdfFile).size / 1024).toFixed(0)} KB, made in ${secs(t0)}`);
  execFileSync("pdftoppm", ["-r", "100", "-png", pdfFile, path.join(tmp, "pg")]);
  const pngs = fs.readdirSync(tmp).filter((f) => /^pg.*\.png$/.test(f)).sort();
  const pageCodes = [];
  for (const png of pngs) {
    pageCodes.push(await page.evaluate(async ([u, test]) => {
      const img = new Image(); img.src = u; await img.decode();
      const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
      const x = c.getContext("2d"); x.drawImage(img, 0, 0);
      const r = MGScanner.scan(x.getImageData(0, 0, c.width, c.height), { getTest: (code) => (code === test.code ? test : null) });
      return r.status === "ok" ? r.sheetCode : r.status;
    }, ["data:image/png;base64," + fs.readFileSync(path.join(tmp, png)).toString("base64"), setup.test]));
  }
  const want = setup.sheets.map((s) => s.code).sort((a, b) => a - b).join();
  assert(pageCodes.slice(0, N).slice().sort((a, b) => a - b).join() === want && pageCodes.slice(N).every((c) => c === 4095), "every printed page scans as its own student's sheet (and the 4 key sheets)");

  // ---- the students fill in their sheets ----
  const truth = setup.sheets.map((s, i) => {
    const v = pick(["A", "B", "C", "D"]);
    const skill = 0.45 + R() * 0.5;
    const key = setup.keys[v];
    const answers = setup.choices.map((ch, q) => {
      const k = key[q];
      const letters = k.replace("&", "");
      const r = R();
      if (r < 0.03) return "";
      if (k.startsWith("&")) return R() < skill ? letters : letters[0];
      if (R() < skill) return letters.length > 1 ? letters[Math.floor(R() * letters.length)] : letters;
      const others = ch.filter((c) => !letters.includes(c));
      return others[Math.floor(R() * others.length)];
    });
    // Score as the teacher would: an "either" key accepts any one of its
    // letters, "all required" only exactly those letters.
    let score = 0;
    answers.forEach((a, q) => {
      const k = key[q];
      const ok = k.startsWith("&") ? a.split("").sort().join("") === k.slice(1).split("").sort().join("") : a.length === 1 && k.includes(a);
      if (ok) score += setup.points[setup.perm[v][q]];
    });
    return { ...s, v, answers, score };
  });
  const helper = await ctx.newPage();
  await helper.goto(base + "/tests/scanner-test.html");
  t0 = Date.now();
  const files = [];
  for (let i = 0; i < truth.length; i++) {
    const s = truth[i];
    const svg = await page.evaluate(([id, sh]) => MGLayout.renderSheetSVG(MGStore.getTest(id), { testCode: MGStore.getTest(id).code, sheetCode: sh.code, studentName: sh.name, className: sh.cls }), [setup.testId, s]);
    const phone = R() < 0.7;
    const cs = phone
      ? { seed: SEED * 1000 + i, outW: 2250, outH: 3000, fill: 0.8 + R() * 0.12, tilt: (R() - 0.5) * 12, rotate: R() < 0.15 ? 2 : 0, noise: 4 + R() * 5, blur: R() * 1.2, light: R() * 0.35, bow: R() < 0.4 ? R() * 3 : 0, finger: R() < 0.3, version: s.v }
      : { seed: SEED * 1000 + i, outW: 1280, outH: 720, fill: 0.6 + R() * 0.3, tilt: (R() - 0.5) * 8, noise: 5 + R() * 4, blur: R() * 0.8, light: R() * 0.3, version: s.v };
    const url = await helper.evaluate(([svg, t, a, cs]) => window.makePhoto(svg, t, a, cs), [svg, setup.test, s.answers, cs]);
    files.push({ name: `IMG_${1000 + i}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from(url.split(",")[1], "base64") });
  }
  await helper.close();
  console.log(`     ${N} photos made in ${secs(t0)} (${files.filter((f) => f.buffer.length > 400000).length} phone-sized)`);

  // ---- scan them all with "Scan photos…" ----
  await page.goto(base + `/#/test/${setup.testId}/scan`);
  await page.waitForSelector("#photo-in", { state: "attached" });
  t0 = Date.now();
  await page.setInputFiles("#photo-in", files);
  await page.waitForFunction((n) => new RegExp(`Scanned \\d+ of ${n} photos`).test(document.querySelector("#scan-status").textContent), N, { timeout: 600000 });
  const scanMsg = (await page.textContent("#scan-status")).replace(/\s+/g, " ");
  console.log(`     ${scanMsg.trim().slice(0, 200)} (${secs(t0)})`);
  assert(new RegExp(`Scanned ${N} of ${N} photos`).test(scanMsg), `all ${N} photos read`);
  assert(new RegExp(`${N} of ${N}`).test(await page.textContent("#scan-progress")), `progress: ${N} of ${N} students scanned`);

  // ---- every result against the truth ----
  const got = await page.evaluate((id) => {
    const t = MGStore.getTest(id);
    return MGStore.scansFor(t).map((s) => { const g = MGStore.grade(t, s); return { sid: s.studentId, v: g.version, inferred: !!g.versionInferred, score: g.score, flags: MGStore.flagCount(s, g), responses: s.responses, shown: s.responses.map((_, i) => MGStore.shownFlag(s, g, i)) }; });
  }, setup.testId);
  assert(got.length === N && new Set(got.map((g) => g.sid)).size === N, `${N} scans, one per student, each matched to the right student`);
  let wrongV = 0, wrongScore = 0, wrongQ = 0, silentQ = 0, flagged = 0;
  const notes = [];
  for (const s of truth) {
    const g = got.find((x) => x.sid === s.sid);
    if (g.v !== s.v) { wrongV++; notes.push(`${s.name}: version ${g.v}, bubbled ${s.v}`); }
    flagged += g.flags;
    s.answers.forEach((a, q) => {
      if ((g.responses[q] || "") !== a) { wrongQ++; if (!g.shown[q]) { silentQ++; notes.push(`${s.name} Q${q + 1}: read "${g.responses[q]}", bubbled "${a}", not flagged`); } }
    });
    if (g.score !== s.score) { wrongScore++; if (notes.length < 12) notes.push(`${s.name}: score ${g.score}, should be ${s.score}`); }
  }
  for (const n of notes.slice(0, 12)) console.log("     " + n);
  console.log(`     ${N * nq} answers: ${wrongQ} misread (${silentQ} not flagged); ${flagged} flagged "to check" in all`);
  assert(wrongV === 0, "every version read correctly");
  assert(silentQ === 0, "no misread answer goes unflagged");
  assert(wrongScore <= wrongQ, `scores: ${N - wrongScore} of ${N} exactly right before review${wrongScore ? ` (the other ${wrongScore} have a flagged answer to check)` : ""}`);

  // ---- results page, item analysis, CSV, graded copies ----
  t0 = Date.now();
  await page.goto(base + `/#/test/${setup.testId}/results`);
  await page.waitForSelector(".items tbody tr");
  console.log(`     results page shown in ${secs(t0)}`);
  assert((await page.$$(".items tbody tr")).length === nq, `item analysis: ${nq} questions`);
  // Item analysis counts in Version A numbering match the truth.
  const ia = await page.evaluate((id) => { const t = MGStore.getTest(id); return MGStore.scansFor(t).map((s) => ({ sid: s.studentId, items: MGStore.grade(t, s).items.map((it) => it.resp) })); }, setup.testId);
  let iaBad = 0;
  for (const s of truth) {
    const row = ia.find((x) => x.sid === s.sid);
    s.answers.forEach((a, pos) => { const qa = setup.perm[s.v][pos]; if (row.items[qa] !== a && (got.find((x) => x.sid === s.sid).responses[pos] || "") === a) iaBad++; });
  }
  assert(iaBad === 0, "item analysis puts every answer under its Version A question");
  const [csvDl] = await Promise.all([page.waitForEvent("download"), page.click("#r-csv")]);
  const csv = fs.readFileSync(await csvDl.path(), "utf8").trim().split("\n");
  assert(csv.length === N + 2, `CSV: header, ${N} students and the key row`);
  t0 = Date.now();
  const [gdl] = await Promise.all([page.waitForEvent("download", { timeout: 300000 }), page.click("#r-graded")]);
  const gfile = path.join(tmp, "graded.pdf");
  await gdl.saveAs(gfile);
  const gpages = +(/Pages:\s+(\d+)/.exec(execFileSync("pdfinfo", [gfile]).toString()) || [])[1];
  assert(gpages === N, `graded copies: ${gpages} pages from the scanned photos, ${(fs.statSync(gfile).size / 1024 / 1024).toFixed(1)} MB, made in ${secs(t0)}`);

  // ---- storage, and a backup with images restored on another device ----
  await page.goto(base + "/#/data");
  await page.waitForSelector("#d-images");
  const storeKB = await page.evaluate(() => Math.round(new Blob([localStorage.getItem("multigrader.db.v1")]).size / 1024));
  t0 = Date.now();
  const [bdl] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.click("#d-export")]);
  const bfile = path.join(tmp, "backup.json");
  await bdl.saveAs(bfile);
  const bMB = fs.statSync(bfile).size / 1024 / 1024;
  console.log(`     saved data ${storeKB} KB (browser limit about 5 MB); backup with images ${bMB.toFixed(1)} MB in ${secs(t0)}`);
  assert(storeKB < 1500, "saved data stays well under the browser's storage limit");
  const other = await browser.newContext({ acceptDownloads: true });
  const op = await other.newPage();
  op.on("pageerror", (e) => errors.push("other device: " + e.message));
  await op.goto(base + "/#/data");
  await op.waitForSelector("#d-import", { state: "attached" });
  op.once("dialog", (d) => d.accept());
  await op.setInputFiles("#d-import", bfile);
  await op.waitForFunction((n) => window.MGStore && MGStore.db.scans.length === n, N, { timeout: 120000 });
  // Images are written after the scans; give it time.
  const imgs = await op.evaluate(async (n) => {
    let k = 0;
    for (let tries = 0; tries < 100; tries++) {
      k = 0;
      for (const s of MGStore.db.scans) if (await MGStore.getImage(s.id)) k++;
      if (k === n) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    return k;
  }, N);
  assert(imgs === N, `backup imported on another device: ${N} scans and ${imgs} images`);

  assert(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
  await browser.close();
  srv.close();
  console.log("\nMidterm rehearsal passed");
})().catch((e) => { console.error(e); process.exit(1); });
