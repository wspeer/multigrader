// End-to-end test: uploading a test file on the Build tab sets up the
// question format from its multiple-choice questions (free response left
// out), and the teacher can still change it.
//   node tests/e2e-upload.js [screenshot-dir]
const path = require("path");
const fs = require("fs");
const http = require("http");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const FIX = path.join(__dirname, "fixtures");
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

// A LaTeX test with a free-response part between two multiple-choice parts.
const MIXED_TEX = String.raw`\documentclass{exam}
\begin{document}
\begin{questions}
\uplevel{Part I. True or False}
\question A square is a rectangle.
\question Every rhombus is a square.
\uplevel{Part II. Multiple choice}
\question Pick one.
\begin{choices} \choice 1 \CorrectChoice 2 \choice 3 \end{choices}
\question Pick another.
\begin{choices} \CorrectChoice 1 \choice 2 \choice 3 \end{choices}
\uplevel{Part III. Free response. Show your work below.}
\question Prove that the angles of a triangle add to $180^\circ$.
\vspace{2in}
\uplevel{Part IV. Multiple choice}
\question Pick a letter.
\begin{choices} \choice a \choice b \choice c \CorrectChoice d \choice e \end{choices}
\end{questions}
\end{document}
`;


// Runs in the page: a small test as a PDF (MultiGrader's PDF writer), or as a
// scan of that PDF (page images only, no text).
async function makeTestPdf(scan, keyed) {
  const lines = [
    ["Part 1: True or False", 1], ["1.  A square is a rectangle.", 0], ["2.  Every rhombus is a square.", 0],
    ["Part 2: Multiple choice", 1], ["3.  What is 2 + 2?", 0], ["a) 3", 2], ["b) 4", 2], ["c) 5", 2], ["d) 6", 2],
    ["4.  What is 3 x 3?", 0], ["a) 6", 2], ["b) 9", 2], ["c) 12", 2], ["d) 15", 2],
    ["5.  What is 10 - 4?", 0], ["a) 4", 2], ["b) 5", 2], ["c) 6", 2], ["d) 7", 2],
    ["Part 3: Free response. Show all work.", 1], ["6.  Prove that the angles of a triangle add to 180 degrees.", 0],
    ["Part 4: Multiple choice", 1], ["7.  Which is prime?", 0], ["a) 4    b) 6    c) 7    d) 8    e) 9", 2],
    ["8.  Which is even?", 0], ["a) 1    b) 3    c) 5    d) 8    e) 9", 2],
  ];
  const ops = [];
  let y = 24;
  ops.push({ t: "text", x: 18, y: 14, size: 4.5, text: "Unit Quiz - Version A", bold: true });
  for (const [text, kind] of lines) {
    if (kind === 1) y += 4;
    // An answer key: Q3's answer highlighted in green (as in a scoring guide),
    // Q4's given on an "Answer B" line, Q8's highlighted in yellow.
    if (keyed && (text === "b) 4" || text.startsWith("a) 1    b) 3"))) ops.push({ t: "rect", x: 16, y: y - 4.2, w: 150, h: 6, fill: text === "b) 4" ? "#e6ffe6" : "#ffff66" });
    ops.push({ t: "text", x: kind === 2 ? 26 : 18, y, size: 4.2, text, bold: kind === 1 });
    if (keyed && text === "d) 15") { y += 7.5; ops.push({ t: "text", x: 22, y, size: 4.2, text: "Answer B", bold: true }); }
    y += kind === 0 && /^6\./.test(text) ? 30 : 7.5;
  }
  let blob = await MGPdf.sheetsToPDF([ops], { title: "quiz" });
  if (scan) {
    // Draw the page and keep only the picture, as a scanner would.
    const L = await (async () => { if (!window.pdfjsLib) await MGPdfRead.readLines(await blob.arrayBuffer()); return window.pdfjsLib; })();
    const pdf = await L.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
    const page = await pdf.getPage(1);
    const vp = page.getViewport({ scale: 3 });
    const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
    const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    const jpeg = new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9))).arrayBuffer());
    blob = await MGPdf.sheetsToPDF([[{ t: "image", x: 0, y: 0, w: 215.9, h: 279.4, jpeg }]], { title: "scan" });
  }
  const b = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}

// A test whose multiple-choice questions are pasted in as pictures: typed
// "1.)" numbers, each followed by a screenshot holding the question and its
// choices; then a misspelled "FREE RESONSE" heading and a typed question
// with parts.
async function makePicturePdf() {
  const shot = async (q, choices) => {
    const c = document.createElement("canvas"); c.width = 1400; c.height = 210;
    const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#000"; x.font = "34px Times New Roman, serif";
    x.fillText(q, 20, 60);
    choices.forEach((ch, i) => x.fillText(`(${"ABCDE"[i]})  ${ch}`, 20 + i * 270, 160));
    return new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92))).arrayBuffer());
  };
  const qs = [["What is the derivative of x squared at x = 3?", ["3", "6", "9", "12", "0"]],
    ["Which value of k makes the function continuous?", ["1", "2", "3", "4", "5"]],
    ["Evaluate the limit of (x - 1)/(x - 1) as x approaches 1.", ["0", "1", "2", "-1", "none"]]];
  const ops = [{ t: "text", x: 18, y: 14, size: 4.5, text: "Midyear Exam    Non-Calculator Section", bold: true }];
  let y = 26;
  for (const [i, [q, ch]] of qs.entries()) {
    ops.push({ t: "text", x: 18, y, size: 4.2, text: `${i + 1}.)` });
    ops.push({ t: "image", x: 20, y: y + 3, w: 150, h: 22.5, jpeg: await shot(q, ch) });
    y += 40;
  }
  // 4: a graph with its question, and the choices pasted in under it as a
  // separate thin strip (too short to count as a picture on its own).
  const graph = document.createElement("canvas"); graph.width = 1400; graph.height = 420;
  const gx = graph.getContext("2d"); gx.fillStyle = "#fff"; gx.fillRect(0, 0, 1400, 420);
  gx.strokeStyle = "#000"; gx.lineWidth = 3; gx.beginPath(); gx.moveTo(300, 200); gx.lineTo(1100, 200); gx.moveTo(700, 20); gx.lineTo(700, 300);
  gx.moveTo(400, 280); gx.lineTo(600, 60); gx.lineTo(900, 260); gx.stroke();
  gx.fillStyle = "#000"; gx.font = "34px Times New Roman, serif"; gx.fillText("The graph of f' is shown above. The function f has a local minimum when x =", 20, 390);
  const strip = document.createElement("canvas"); strip.width = 1400; strip.height = 70;
  const sx = strip.getContext("2d"); sx.fillStyle = "#fff"; sx.fillRect(0, 0, 1400, 70); sx.fillStyle = "#000"; sx.font = "34px Times New Roman, serif";
  ["-3", "-1", "1", "3", "4"].forEach((ch, i) => sx.fillText(`(${"ABCDE"[i]})  ${ch}`, 20 + i * 270, 48));
  const jpg = async (c) => new Uint8Array(await (await new Promise((r) => c.toBlob(r, "image/jpeg", 0.92))).arrayBuffer());
  ops.push({ t: "text", x: 18, y, size: 4.2, text: "4.)" });
  ops.push({ t: "image", x: 20, y: y + 3, w: 150, h: 45, jpeg: await jpg(graph) });
  ops.push({ t: "image", x: 20, y: y + 50, w: 150, h: 7.5, jpeg: await jpg(strip) });
  y += 68;
  ops.push({ t: "text", x: 80, y, size: 4.5, text: "FREE RESONSE", bold: true });
  y += 10;
  ops.push({ t: "text", x: 18, y, size: 4.2, text: "5.) The graph of f'(x) is given below." });
  ops.push({ t: "text", x: 24, y: y + 30, size: 4.2, text: "a) For what values of x is f(x) increasing? Briefly explain how you got your answer." });
  ops.push({ t: "text", x: 24, y: y + 50, size: 4.2, text: "b) Identify the x-values of all relative maximums and minimums of f(x), and explain why." });
  const b = new Uint8Array(await (await MGPdf.sheetsToPDF([ops], { title: "pictures" })).arrayBuffer());
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}

(async () => {
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const secs = () => page.evaluate(() => MGStore.db.tests[0].sections.map((s) => `${s.count}${s.type}`).join(","));
  const keyCount = () => page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0]).filter(Boolean).length);
  const card = async () => (await page.textContent("#upload-card")).replace(/\s+/g, " ");
  const newTest = async () => {
    await page.goto(base + "/#/tests");
    await page.click("#new-test");
    await page.waitForSelector("#upload-card #tex-in");
  };

  // ---- Word: a new test takes its format from the file ----
  await newTest();
  const order = await page.$$eval(".build-main > section", (els) => els.map((e) => e.id || e.querySelector("h2").textContent));
  assert(order[0] === "Details" && order[1] === "upload-card" && order[2] === "Question format", "upload card sits under Details, above Question format: " + order.join(", "));
  await page.setInputFiles("#tex-in", path.join(FIX, "word-typed-sample.docx"));
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "9AD", "format set from the file: 9 × A–D (free-response 7 and 8 left out)");
  assert(/Question format set from the file: 9 × A–D/.test(await page.textContent("#toast")), "toast says what was set");
  assert((await page.inputValue("#src-sel")) === "1–6, 9–11", "answer-sheet questions: 1–6, 9–11");
  assert(/the 2 free-response stay where they are/.test(await card()), "free-response questions mentioned");
  assert((await page.$$(".sec-row")).length === 1 && (await page.inputValue(".sec-row .sec-count")) === "9", "Question format card shows it");

  // changing the list of questions updates the format while it's still the file's
  await page.fill("#src-sel", "1-6");
  await page.dispatchEvent("#src-sel", "change");
  await page.waitForFunction(() => /found all 6 questions/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "6AD", "format follows the chosen questions: 6 × A–D");

  // the teacher changes the format by hand: the file's format is offered back
  await page.fill(".sec-row .sec-count", "8");
  await page.dispatchEvent(".sec-row .sec-count", "change");
  await page.waitForSelector("#use-detected");
  assert(/Found in the file: 6 × A–D. The question format below is different/.test(await card()), "a hand-made format is kept, and the difference shown");
  await page.click("#use-detected");
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "6AD", "Use the format from the file restores it");

  // with a key typed in, choosing other questions doesn't change the format
  await (await page.$$(".key-quick"))[0].fill("ABCDAB");
  await page.waitForTimeout(200);
  await page.fill("#src-sel", "1-6, 9-11");
  await page.dispatchEvent("#src-sel", "change");
  await page.waitForSelector("#upload-card .notice.bad");
  assert((await secs()) === "6AD" && (await keyCount()) === 6, "with a key entered, the format and key stay");
  page.once("dialog", (d) => d.accept());
  await page.click("#use-detected");
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "9AD" && (await keyCount()) === 0, "after confirming, the file's format replaces it (key cleared)");

  if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], "upload-card.png"), fullPage: true });

  // ---- drag and drop a file onto the upload card ----
  await newTest();
  assert(/or drag and drop the file here/.test(await card()), "upload card: drop zone");
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.items.add(new File([text], "dropped.tex", { type: "text/x-tex" }));
    const el = document.querySelector("#upload-card");
    el.dispatchEvent(new DragEvent("dragover", { dataTransfer: dt, bubbles: true, cancelable: true }));
    if (!el.classList.contains("drag")) throw new Error("no highlight while dragging");
    el.dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
  }, MIXED_TEX);
  await page.waitForFunction(() => /dropped\.tex/.test(document.querySelector("#upload-card").textContent) && /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "2TF,2AC,1AE" && !(await page.$("#upload-card.drag")), "a dropped .tex file sets up the format (highlight shown while dragging, then cleared)");
  if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], "upload-drop.png") });

  // ---- a test that already has a key keeps its format ----
  await newTest();
  await page.selectOption(".sec-row[data-i='0'] .sec-type", "AE");
  await (await page.$$(".key-quick"))[0].fill("ABCDEABCDE");
  await page.waitForTimeout(200);
  assert(!!(await page.$("#copy-fmt")), "before an upload: Copy the format of another test is offered");
  await page.setInputFiles("#tex-in", path.join(FIX, "word-typed-sample.docx"));
  await page.waitForSelector("#use-detected");
  assert(!(await page.$("#copy-fmt")) && !/Copy the format of another test/.test(await page.textContent("main")), "after an upload: Copy the format line is gone");
  assert((await secs()) === "10AE" && (await keyCount()) === 10, "existing format and key untouched by an upload");

  // ---- a test whose sheets were already printed: the file's format can still be used ----
  await newTest();
  await page.evaluate(() => { const t = MGStore.db.tests[0]; t.sections = [{ id: MGStore.uid(), count: 12, type: "AE", points: 1, key: [] }]; t.sheets = [{ code: 1, studentId: null, classId: null, printedAt: "x" }]; t.nextSheet = 2; MGStore.save(); });
  await page.reload();
  await page.waitForSelector("#tex-in", { state: "attached" });
  const oldCode = await page.evaluate(() => MGStore.db.tests[0].code);
  await page.setInputFiles("#tex-in", path.join(FIX, "word-typed-sample.docx"));
  await page.waitForSelector("#use-detected-unlock");
  assert((await secs()) === "12AE" && /already printed for this test, so its question format is locked/.test(await card()), "printed test: format kept, and the card says why");
  page.once("dialog", (d) => d.accept());
  await page.click("#use-detected-unlock");
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "9AD" && (await page.evaluate(() => MGStore.db.tests[0].sheets.length)) === 0 && (await page.evaluate(() => MGStore.db.tests[0].code)) !== oldCode, "'Use the file's format anyway': format from the file, sheets to be printed again (new test code)");
  assert(!(await page.$("#format .notice")) && (await page.$$eval(".sec-row input:disabled, .sec-row select:disabled", (x) => x.length)) === 0, "and the question format can be edited again");

  // ---- LaTeX: question macros; the file's answers fill the key ----
  await newTest();
  await page.setInputFiles("#tex-in", path.join(FIX, "exam-macros-sample.tex"));
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "3TF,9AD", "macros: 3 × True/False, 9 × A–D");
  assert((await keyCount()) === 12 && !/key/i.test(await page.textContent("#toast")), "key filled in from the file, without announcing it");
  assert((await page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0])[11])) === "&AC", "all-required answer kept");

  // ---- LaTeX: a "True or False" heading, choices, and a free-response part ----
  await newTest();
  await page.setInputFiles("#tex-in", { name: "mixed.tex", mimeType: "text/x-tex", buffer: Buffer.from(MIXED_TEX) });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "2TF,2AC,1AE", "heading, choices and free response: 2 × T/F, 2 × A–C, 1 × A–E");
  assert((await page.inputValue("#src-sel")) === "1–4, 6", "the free-response question (5) is left out");
  assert((await page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0]).join(","))) === ",,B,A,D", "\\CorrectChoice answers filled in");
  assert((await page.evaluate(() => MGLayout.computeLayout(MGStore.db.tests[0]).questions.map((q) => q.num).join(","))) === "1,2,3,4,6" && !/Numbering on the answer sheet/.test(await card()), "the answer sheet is numbered as in the file (1–4, 6), so no numbering note");
  // Numbered differently by hand: the note offers the file's numbers again.
  await page.fill("#t-start", "1");
  await page.dispatchEvent("#t-start", "change");
  await page.waitForSelector("#use-file-nums");
  assert(/Numbering on the answer sheet: Q1–4 = file 1–4, Q5 = file 6/.test(await card()), "file and answer-sheet numbering shown when they differ");
  await page.click("#use-file-nums");
  await page.waitForFunction(() => !document.querySelector("#use-file-nums"));
  assert((await page.evaluate(() => MGLayout.computeLayout(MGStore.db.tests[0]).questions.map((q) => q.num).join(","))) === "1,2,3,4,6", "“Number the sheet as in the file”");

  // ---- LaTeX: "% multigrader: ..." comments say exactly what each part is ----
  const DIRECTIVE_TEX = String.raw`\documentclass{exam}
\newcommand\MCQuestion[2]{#2}
\begin{document}
\begin{questions}
% multigrader: T/F
\question\MCQuestion{T}{A square is a rectangle.}
\question\MCQuestion{F}{Every rhombus is a square.}
% multigrader: A-C, 2 points
\fullwidth{Choose (A) positive, (B) negative, (C) zero, (D) undefined.}
\question\MCQuestion{B}{$f_x(R)$}
\question\MCQuestion{A}{$f_y(T)$}
% multigrader: free response
\question Prove the theorem.
% multigrader: A-E
\question\MCQuestion{D}{the direction of $\nabla g$}
% multigrader: custom PQR
\question\MCQuestion{Q}{Pick one}
\end{questions}
\end{document}
`;
  await newTest();
  await page.setInputFiles("#tex-in", { name: "directives.tex", mimeType: "text/x-tex", buffer: Buffer.from(DIRECTIVE_TEX) });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  const dsecs = await page.evaluate(() => MGStore.db.tests[0].sections.map((x) => `${x.count}${x.type === "custom" ? x.custom : x.type}@${x.points}`).join(","));
  assert(dsecs === "2TF@1,2AC@2,1AE@1,1PQR@1", "directives set the sections exactly (A–C despite '(D) undefined' in the text; 2 points; custom PQR): " + dsecs);
  assert((await page.inputValue("#src-sel")) === "1–4, 6–7", "'free response' leaves question 5 off the answer sheet");
  assert((await page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0]).join(","))) === "T,F,B,A,D,Q", "key filled from the macros");

  // ---- LaTeX: answer-only macros, choices listed once in each part's instructions ----
  const PARTS_TEX = String.raw`\documentclass{exam}
\newcommand\MCQuestion[2]{#2}
\begin{document}
\begin{questions}
\fullwidth{\textbf{Part I.} For each quantity, bubble \textbf{(A)} if it is positive, \textbf{(B)} if it is negative, or \textbf{(C)} if it is zero.}
\question\MCQuestion{B}{$f_x(R)$}
\question\MCQuestion{A}{$f_y(T)$}
\question\MCQuestion{B}{$f_x(P)$}
\fullwidth{\textbf{Part II.} Five arrows labeled \textbf{A}--\textbf{E} start at the point $Z$. Which arrow points in}
\question\MCQuestion{D}{the direction of $\nabla g(Z)$}
\question\MCQuestion{A}{a direction with $D_u g(Z)=0$}
\end{questions}
\end{document}
`;
  await newTest();
  await page.setInputFiles("#tex-in", { name: "parts.tex", mimeType: "text/x-tex", buffer: Buffer.from(PARTS_TEX) });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) === "3AC,2AE", "parts keep their own letters from their instructions: 3 × A–C, 2 × A–E (not A–D)");
  assert((await page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0]).join(""))) === "BABDA", "and the key comes from the macros");

  // ---- versions: download still works from the Versions card ----
  await page.selectOption("#v-count", "2");
  await page.waitForSelector(".ver-block[data-v='B'] [data-texdl]:not([disabled])");
  assert(/\.tex/.test(await page.textContent(".ver-block[data-v='B'] [data-texdl]")) && !!(await page.$("#tex-fixed")), "Versions card: download button and keep-in-place box");


  // ---- the uploaded file is remembered: after a reload, versions can still be downloaded ----
  await page.reload();
  await page.waitForSelector(".ver-block[data-v='B'] [data-texdl]:not([disabled])", { timeout: 15000 });
  await page.selectOption("#v-count", "4");
  await page.waitForSelector(".ver-block[data-v='D'] [data-texdl]:not([disabled])");
  assert(/parts\.tex: found 5 numbered questions/.test(await card()) && (await page.inputValue("#src-sel")) === "1–5", "after reloading: the file and its question list are back, and Version D can be downloaded");
  const [dlD] = await Promise.all([page.waitForEvent("download"), page.click(".ver-block[data-v='D'] [data-texdl]")]);
  assert(dlD.suggestedFilename() === "parts-version-D.tex", "Version D downloads: " + dlD.suggestedFilename());

  // ---- removing the uploaded file clears the question format it set up ----
  assert(/Remove uploaded file/.test(await card()), "with a file uploaded: a Remove uploaded file button");
  let rmMsg = "";
  page.once("dialog", (d) => { rmMsg = d.message(); d.dismiss(); });
  await page.click("#src-remove");
  assert(/Remove parts\.tex/.test(rmMsg) && /question format and answer key are cleared/.test(rmMsg) && /parts\.tex/.test(await card()) && (await secs()) !== "", "Remove asks first; Cancel keeps the file and format");
  page.once("dialog", (d) => d.accept());
  await page.click("#src-remove");
  await page.waitForFunction(() => !/parts\.tex/.test(document.querySelector("#upload-card").textContent));
  const afterRm = await page.evaluate(() => { const t = MGStore.db.tests[0]; return { n: t.sections.length, src: !!t.srcFile, orders: !!t.versionOrders, start: MGLayout.firstNumber(t), qNums: !!t.qNums }; });
  assert(afterRm.n === 0 && !afterRm.src && !afterRm.orders && afterRm.start === 1 && !afterRm.qNums, "after removing: no question format, no stored file, no version orders (" + JSON.stringify(afterRm) + ")");
  assert(/Upload your test \(\.docx, \.tex or \.pdf\)/.test(await card()) && !(await page.$("#src-remove")) && (await page.$$(".sec-row")).length === 0, "the upload card is back to its start, and the Question format card is empty");
  assert(/Removed parts\.tex and cleared the question format/.test(await page.textContent("#toast")), "toast says what happened");
  await page.reload();
  await page.waitForSelector("#tex-in", { state: "attached" });
  await page.waitForTimeout(500);
  assert(!/parts\.tex/.test(await card()), "after reloading, the removed file stays gone");
  // a new file can then set the format up again
  await page.setInputFiles("#tex-in", { name: "parts.tex", mimeType: "text/x-tex", buffer: Buffer.from(PARTS_TEX) });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await secs()) !== "", "uploading again sets up the format again");
  // with sheets printed, removing the file keeps the format (so they still scan)
  await page.evaluate(() => { const t = MGStore.db.tests[0]; t.sheets = [{ code: 1, studentId: null, classId: null, printedAt: "x" }]; t.nextSheet = 2; MGStore.save(); });
  await page.reload();
  await page.waitForSelector("#src-remove", { timeout: 15000 });
  const lockedSecs = await secs();
  page.once("dialog", (d) => { rmMsg = d.message(); d.accept(); });
  await page.click("#src-remove");
  await page.waitForFunction(() => !/parts\.tex/.test(document.querySelector("#upload-card").textContent));
  assert(/already printed/.test(rmMsg) && (await secs()) === lockedSecs && !(await page.evaluate(() => !!MGStore.db.tests[0].srcFile)), "printed test: the file is removed, the format stays");

  // ---- numbering that starts at 19: from the file, or typed in ----
  const START_TEX = String.raw`\documentclass{exam}
\begin{document}
\begin{questions}
\setcounter{question}{18}
\question Pick one.
\begin{choices} \choice 1 \CorrectChoice 2 \choice 3 \choice 4 \end{choices}
\question Pick another.
\begin{choices} \CorrectChoice 1 \choice 2 \choice 3 \choice 4 \end{choices}
\question And one more.
\begin{choices} \choice 1 \choice 2 \choice 3 \CorrectChoice 4 \end{choices}
\end{questions}
\end{document}
`;
  const sheetNums = () => page.evaluate(() => MGLayout.computeLayout(MGStore.db.tests[0]).questions.map((q) => q.num).join(","));
  const keyNums = () => page.$$eval("#key-grid .qn", (x) => x.map((e) => e.textContent.trim()).join(","));
  await newTest();
  await page.setInputFiles("#tex-in", { name: "part2.tex", mimeType: "text/x-tex", buffer: Buffer.from(START_TEX) });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  assert((await page.inputValue("#src-sel")) === "19–21", "\\setcounter{question}{18}: the file's questions are 19–21");
  assert((await page.inputValue("#t-start")) === "19" && (await sheetNums()) === "19,20,21", "the answer sheet starts at 19");
  assert((await keyNums()) === "19,20,21" && (await page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0]).join(""))) === "BAD", "key rows numbered 19–21, filled from the file");
  assert(!/Numbering on the answer sheet/.test(await card()), "numbers match the file, so no numbering note");
  assert(/19–21/.test(await page.textContent("#format")), "question format shows 19–21");
  await page.selectOption("#v-count", "2");
  await page.waitForSelector(".ver-block[data-v='B'] .ver-order");
  assert(/19/.test(await page.inputValue(".ver-block[data-v='B'] .ver-order")) && !/\b1\b/.test(await page.inputValue(".ver-block[data-v='B'] .ver-order")), "version order uses 19–21: " + (await page.inputValue(".ver-block[data-v='B'] .ver-order")));
  await page.fill(".ver-block[data-v='B'] .ver-order", "21, 19, 20");
  await page.dispatchEvent(".ver-block[data-v='B'] .ver-order", "input");
  await page.waitForTimeout(300);
  const vB = await page.evaluate(() => JSON.stringify(Object.values((MGStore.db.tests[0].versionOrders || {}).B || {})[0]));
  assert(vB === "[2,0,1]", "typing 21, 19, 20 gives the order (stored from 0): " + vB);
  const [dl19] = await Promise.all([page.waitForEvent("download"), page.click(".ver-block[data-v='B'] [data-texdl]")]);
  const tex19 = fs.readFileSync(await dl19.path(), "utf8");
  assert(/\\setcounter\{question\}\{18\}/.test(tex19) && tex19.indexOf("And one more") < tex19.indexOf("Pick one"), "Version B's file keeps the count at 19 and has the new order");
  // Typed in, for a test without a file.
  await newTest();
  await page.fill("#t-start", "31");
  await page.dispatchEvent("#t-start", "change");
  assert((await page.evaluate(() => MGStore.db.tests[0].startNum)) === 31 && (await sheetNums()).startsWith("31,32"), "typing 31: the answer sheet starts at 31");
  assert((await keyNums()).startsWith("31,32"), "and the key rows too");
  await page.fill("#t-start", "0");
  await page.dispatchEvent("#t-start", "change");
  assert((await page.inputValue("#t-start")) === "1" && (await sheetNums()).startsWith("1,2"), "0 is not allowed: back to 1");
  // A list with gaps: numbered as typed, counting on after the last.
  await page.fill("#t-start", "1-3, 7, 9");
  await page.dispatchEvent("#t-start", "change");
  await page.waitForTimeout(200);
  assert((await sheetNums()).startsWith("1,2,3,7,9,10,11") && (await keyNums()).startsWith("1,2,3,7,9,10") && /^1–3, 7, 9–\d+$/.test(await page.inputValue("#t-start")), "typing 1-3, 7, 9: sheet and key numbered 1, 2, 3, 7, 9, 10…: " + (await page.inputValue("#t-start")));
  assert(/^Q1–3, 7, 9–\d+$/.test(await page.textContent(".sec-range")), "the section shows Q1–3, 7, 9–…");
  await page.fill("#t-start", "5");
  await page.dispatchEvent("#t-start", "change");
  await page.waitForTimeout(200);
  assert((await sheetNums()).startsWith("5,6,7") && !(await page.evaluate(() => "qNums" in MGStore.db.tests[0])), "typing 5: back to counting up from 5");
  // Removing the only section leaves no questions; adding one works again.
  while (await page.$("[data-rm]")) { await page.click("[data-rm]"); await page.waitForTimeout(150); }
  assert((await page.evaluate(() => MGStore.db.tests[0].sections.length)) === 0 && /Add at least one question/.test(await page.textContent("#format")), "the only section can be removed");
  await page.click("[data-add='AE']");
  await page.waitForSelector(".sec-row");
  assert((await page.evaluate(() => MGStore.db.tests[0].sections.map((x) => x.count + x.type).join())) === "5AE", "then + A–E adds one");

  // A Word file whose multiple-choice questions skip numbers (1, 2, 4): the sheet uses the file's numbers.
  {
    const { packDoc } = require("./docx-stress-test.js");
    const esc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const P = (x, ppr = "") => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}<w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r></w:p>`;
    const Q = (x) => P(x, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>');
    const body = [P("Quiz"), Q("Which is prime?"), P("a) 4 b) 6 c) 7 d) 9"), Q("Which is even?"), P("a) 3 b) 5 c) 8 d) 9"),
      Q("Explain why the square root of 2 is irrational."), P(""), Q("Which is a square?"), P("a) 5 b) 9 c) 11 d) 13")];
    const docx = Buffer.from(await (await packDoc({ body, start: 1 })).arrayBuffer());
    await newTest();
    await page.setInputFiles("#tex-in", { name: "gaps.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: docx });
    await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
    assert((await page.inputValue("#src-sel")) === "1–2, 4" && /the 1 free-response stays where it is/.test(await card()), "file questions 1–2, 4; the free-response one stays");
    assert((await sheetNums()) === "1,2,4" && (await keyNums()) === "1,2,4" && (await page.inputValue("#t-start")) === "1–2, 4", "sheet and key numbered 1, 2, 4, as in the file");
    assert(!/Numbering on the answer sheet/.test(await card()), "numbers match the file: no numbering note");
  }
  // enumerate with start=19
  const ENUM_TEX = String.raw`\documentclass{article}
\begin{document}
\begin{enumerate}[start=19]
\item Pick one. (A) 1 (B) 2 (C) 3 (D) 4
\item Pick another. (A) 1 (B) 2 (C) 3 (D) 4
\end{enumerate}
\end{document}
`;
  await newTest();
  await page.setInputFiles("#tex-in", { name: "enum.tex", mimeType: "text/x-tex", buffer: Buffer.from(ENUM_TEX) });
  await page.waitForFunction(() => /found/.test(document.querySelector("#upload-card").textContent));
  assert((await page.inputValue("#t-start")) === "19" && (await sheetNums()) === "19,20", "\\begin{enumerate}[start=19]: the sheet starts at 19");

  // ---- PDF: the question format from a PDF's text ----
  await page.evaluate(`window.__makeTestPdf = ${makeTestPdf.toString()}`);
  const pdfB64 = await page.evaluate(() => window.__makeTestPdf(false));
  await newTest();
  assert(/Upload your Word, LaTeX or PDF file here/.test(await card()), "upload card mentions PDF");
  await page.setInputFiles("#tex-in", { name: "quiz.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfB64, "base64") });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent), null, { timeout: 60000 });
  assert((await secs()) === "2TF,3AD,2AE", "PDF: 2 × True/False, 3 × A–D, 2 × A–E");
  assert((await page.inputValue("#src-sel")) === "1–5, 7–8", "PDF: the free-response question (6) is left out");
  // Versions are greyed out, with the reason, for a test uploaded as a PDF.
  const verState = () => page.evaluate(() => { const c = document.querySelector("#versions-card"); return { off: c.classList.contains("off"), inert: !!c.querySelector(".ver-body[inert]"), note: (c.querySelector(".ver-pdf") || {}).textContent || "", n: MGLayout.versionLabels(MGStore.db.tests[0]).length }; });
  let vs = await verState();
  assert(vs.off && vs.inert && /Versions aren't available for a test uploaded as a PDF/.test(vs.note) && /Word \(\.docx\) or LaTeX \(\.tex\)/.test(vs.note), "PDF: the Versions card is greyed out, saying to upload the Word or LaTeX file");
  assert(!(await page.$("[data-texdl]")), "PDF: no reordered download");
  await page.reload();
  await page.waitForFunction(() => /quiz\.pdf/.test(document.querySelector("#upload-card").textContent), null, { timeout: 15000 });
  vs = await verState();
  assert(vs.off && vs.inert && (await page.inputValue("#src-sel")) === "1–5, 7–8", "after reloading: the PDF is still shown (not read again) and Versions stay greyed out");
  page.once("dialog", (d) => d.accept());
  await page.click("#src-remove");
  await page.waitForFunction(() => !document.querySelector("#versions-card").classList.contains("off"));
  assert(!(await page.$("#versions-card .ver-pdf")) && !(await page.$("#versions-card [inert]")), "removing the PDF turns Versions back on");
  // a test with versions set up (nothing printed): uploading a PDF turns them off
  await page.selectOption("#v-count", "3");
  await page.waitForSelector(".ver-block[data-v='C']");
  await page.setInputFiles("#tex-in", { name: "quiz.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdfB64, "base64") });
  await page.waitForFunction(() => document.querySelector("#versions-card").classList.contains("off"), null, { timeout: 60000 });
  vs = await verState();
  assert(vs.n === 1 && !(await page.$(".ver-block")) && /Versions are turned off: a PDF can't be rearranged/.test(await page.textContent("#toast")), "uploading a PDF to a test with versions: back to 1 version, and the toast says why");
  // with sheets printed in 2 versions, a PDF keeps them (so the sheets scan), shown greyed out
  await page.evaluate(() => { const t = MGStore.db.tests[0]; t.versionCount = 2; t.sheets = [{ code: 1, studentId: null, classId: null, printedAt: "x" }]; t.nextSheet = 2; MGStore.save(); });
  await page.reload();
  await page.waitForSelector(".ver-block[data-v='B']");
  await page.waitForFunction(() => document.querySelector("#versions-card").classList.contains("off"), null, { timeout: 15000 });
  vs = await verState();
  assert(vs.n === 2 && vs.inert && /set up before the PDF and are kept/.test(vs.note), "printed with versions: they're kept, greyed out, and the note says why");
  if (process.argv[2]) await (await page.$("#versions-card")).screenshot({ path: path.join(process.argv[2], "versions-pdf.png") });
  await page.evaluate(`window.__makeTestPdf = ${makeTestPdf.toString()}`);


  // ---- a PDF whose questions are pictures: the pictures are read with OCR ----
  await page.evaluate(`window.__makePicturePdf = ${makePicturePdf.toString()}`);
  const picB64 = await page.evaluate(() => window.__makePicturePdf());
  await newTest();
  await page.setInputFiles("#tex-in", { name: "pictures.pdf", mimeType: "application/pdf", buffer: Buffer.from(picB64, "base64") });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent), null, { timeout: 120000 });
  assert((await secs()) === "4AE" && (await page.inputValue("#src-sel")) === "1–4", "questions pasted in as pictures: their choices are read, including choices pasted as a separate strip under a graph (4 × A–E); the question with parts a) b) under “FREE RESONSE” is left out (" + (await secs()) + ")");
  assert(/questions pasted in as pictures were read with text recognition, so check the list/.test(await card()), "the card says the pictures were read with text recognition");
  await page.evaluate(`window.__makeTestPdf = ${makeTestPdf.toString()}`);

  // ---- a PDF answer key: highlighted answers and "Answer B" lines fill the key ----
  const keyB64 = await page.evaluate(() => window.__makeTestPdf(false, true));
  await newTest();
  await page.setInputFiles("#tex-in", { name: "key.pdf", mimeType: "application/pdf", buffer: Buffer.from(keyB64, "base64") });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent), null, { timeout: 60000 });
  assert((await page.evaluate(() => MGStore.flatKey(MGStore.db.tests[0]).join(","))) === ",,B,B,,,", "PDF key: Q3 from a green highlight, Q4 from \"Answer B\"; Q8's choices are on one line, so its highlight can't say which");

  // ---- a scanned PDF (no text) is read with OCR ----
  const scanB64 = await page.evaluate(() => window.__makeTestPdf(true));
  await newTest();
  await page.setInputFiles("#tex-in", { name: "scan.pdf", mimeType: "application/pdf", buffer: Buffer.from(scanB64, "base64") });
  await page.waitForFunction(() => /as found in the file|found all|No numbered/.test(document.querySelector("#upload-card").textContent), null, { timeout: 180000 });
  assert(/text recognition/.test(await card()), "scan: read with text recognition (and says so)");
  assert((await secs()) === "2TF,3AD,2AE", "scan: same format found: " + (await secs()));

  // ---- item analysis: hovering a question number shows the question from the file ----
  const toResults = async () => {
    await page.waitForTimeout(600); // the file is saved on this device
    const id = await page.evaluate(() => { const t = MGStore.db.tests[0]; const n = MGLayout.questionChoices(t).length; MGStore.saveScan(t, { sheetCode: 900 + n, responses: new Array(n).fill("A"), flags: new Array(n).fill(null), darkness: [], offsets: [], version: "" }); return t.id; });
    await page.goto(base + `/#/test/${id}/results`);
    await page.reload();
    await page.waitForSelector(".items tbody tr");
  };
  const peek = async (i) => {
    await page.mouse.move(2, 2);
    await page.hover(`[data-qv='${i}']`);
    await page.waitForFunction(() => { const p = document.querySelector("#q-pop"); return p && !p.classList.contains("hidden") && !/Loading/.test(p.textContent) && [...p.querySelectorAll("img")].every((im) => im.complete); }, null, { timeout: 30000 });
    return page.evaluate(() => { const p = document.querySelector("#q-pop"); return { text: p.textContent.replace(/\s+/g, " ").trim(), imgs: [...p.querySelectorAll("img")].map((im) => ({ src: im.src.slice(0, 15), w: im.naturalWidth, h: im.naturalHeight })) }; });
  };
  // A test without a file: plain numbers.
  await newTest();
  await page.evaluate(() => { const t = MGStore.db.tests[0]; t.sections = [{ id: MGStore.uid(), count: 3, type: "AD", points: 1, key: [] }]; MGStore.save(); });
  await toResults();
  assert(!(await page.$("[data-qv]")), "no test file: question numbers aren't hoverable");
  // Word: the question's text and choices, and its picture.
  await newTest();
  await page.setInputFiles("#tex-in", path.join(FIX, "word-typed-sample.docx"));
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  await toResults();
  let pk = await peek(0);
  assert(/^Question 1/.test(pk.text) && /Which number is prime\?/.test(pk.text) && /a\) 4/.test(pk.text) && !/^Question 1 ?1\./.test(pk.text), "Word: hovering Q1 shows its text and choices (" + pk.text + ")");
  pk = await peek(3);
  assert(pk.imgs.length === 1 && pk.imgs[0].src.startsWith("blob:") && pk.imgs[0].w > 0, "Word: a question that's a picture shows the picture");
  await page.mouse.move(2, 2);
  await page.waitForFunction(() => document.querySelector("#q-pop").classList.contains("hidden"));
  assert(true, "moving away hides it");
  // LaTeX: the question's source, a line per choice.
  await newTest();
  await page.setInputFiles("#tex-in", { name: "mixed.tex", mimeType: "text/x-tex", buffer: Buffer.from(MIXED_TEX) });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent));
  await toResults();
  const texQ = await page.evaluate(() => MGStore.db.tests[0].sections.map((x) => x.count + x.type).join());
  pk = await peek(2);
  assert(/^Question 3/.test(pk.text) && /\(A\)/.test(pk.text) && /\(B\)/.test(pk.text), "LaTeX: hovering shows the question with its choices as (A), (B)… (" + texQ + ": " + pk.text.slice(0, 120) + ")");
  // PDF: a picture of the question cut from the page.
  await page.evaluate(`window.__makeTestPdf = ${makeTestPdf.toString()}`);
  const peekPdf = await page.evaluate(() => window.__makeTestPdf(false));
  await newTest();
  await page.setInputFiles("#tex-in", { name: "quiz.pdf", mimeType: "application/pdf", buffer: Buffer.from(peekPdf, "base64") });
  await page.waitForFunction(() => /as found in the file/.test(document.querySelector("#upload-card").textContent), null, { timeout: 60000 });
  await toResults();
  pk = await peek(2);
  assert(pk.imgs.length === 1 && pk.imgs[0].src.startsWith("data:image/png") && pk.imgs[0].w > 100 && pk.imgs[0].h > 30 && pk.imgs[0].h < 400, "PDF: hovering Q3 shows a picture of that question cut from the page (" + JSON.stringify(pk.imgs) + ")");
  if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], "question-peek.png") });
  // Keyboard: tabbing to a number shows it too.
  await page.mouse.move(2, 2);
  await page.focus("[data-qv='0']");
  await page.waitForFunction(() => !document.querySelector("#q-pop").classList.contains("hidden"));
  assert(true, "focusing a question number (keyboard) shows the question");
  await page.keyboard.press("Escape");

  assert(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await browser.close();
  srv.close();
  console.log("\nUpload E2E passed");
})().catch((e) => { console.error(e); process.exit(1); });
