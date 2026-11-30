// A phone as the laptop's camera, end to end: two separate browsers (a
// "laptop" whose camera sees nothing, and a "phone" whose camera sees a
// filled-in sheet), paired with the QR codes, the sheet read on the phone,
// graded and saved on the laptop. Needs ffmpeg.
//   node tests/phone-test.js [screenshot-dir]
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const SHOTS = process.argv[2];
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

// In a page: read the QR code in an element's SVG.
const readSvgQR = async (sel) => {
  const svg = document.querySelector(sel + " svg");
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.outerHTML);
  await img.decode();
  const c = document.createElement("canvas");
  c.width = c.height = 600;
  const x = c.getContext("2d");
  x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 600);
  x.drawImage(img, 50, 50, 500, 500);
  return MGRemote.readQR(x.getImageData(0, 0, 600, 600));
};

(async () => {
  try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch (e) { console.log("ffmpeg not installed: skipping"); return; }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mg-phone-"));
  const srv = await serve();
  const base = `http://localhost:${srv.address().port}`;

  // Laptop: a class, a test and its sheet; its camera sees only a grey wall.
  const laptopProfile = path.join(tmp, "laptop");
  let lctx = await chromium.launchPersistentContext(laptopProfile, { viewport: { width: 1280, height: 900 } });
  let lp = await lctx.newPage();
  await lp.goto(base + "/index.html");
  const made = await lp.evaluate(() => {
    const St = MGStore, L = MGLayout;
    const c = St.addClass("Period 1");
    c.students.push({ id: St.uid(), first: "Maria", last: "Garcia" });
    const t = St.addTest();
    t.title = "Phone quiz";
    t.classIds = [c.id];
    t.sections = [{ id: St.uid(), count: 5, type: "TF", points: 1, key: ["T", "F", "T", "T", "F"] }, { id: St.uid(), count: 15, type: "AE", points: 1, key: "ABCDEABCDEABCDE".split("") }];
    const sh = St.sheetFor(t, c.students[0].id, c.id);
    St.save();
    return { test: t, svg: L.renderSheetSVG(t, { testCode: t.code, sheetCode: sh.code, studentName: "Maria Garcia", className: c.name }) };
  });
  const answers = ["T", "F", "F", "T", "F", ..."ABCDEABCDEABCDA".split("")]; // 2 wrong → 18/20
  const helper = await lctx.newPage();
  await helper.goto(base + "/tests/scanner-test.html");
  const photo = await helper.evaluate(([svg, t, a]) => window.makePhoto(svg, t, a, { seed: 5, outW: 1280, outH: 720, fill: 0.62, tilt: 3, noise: 5, blur: 0.6 }), [made.svg, made.test, answers]);
  await lctx.close();
  const sheetJpg = path.join(tmp, "sheet.jpg"), sheetY4m = path.join(tmp, "sheet.y4m"), greyY4m = path.join(tmp, "grey.y4m");
  fs.writeFileSync(sheetJpg, Buffer.from(photo.split(",")[1], "base64"));
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-loop", "1", "-i", sheetJpg, "-t", "4", "-r", "15", "-pix_fmt", "yuv420p", sheetY4m]);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=1280x720:d=2", "-r", "15", "-pix_fmt", "yuv420p", greyY4m]);

  const camArgs = (y4m) => ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${y4m}`];
  lctx = await chromium.launchPersistentContext(laptopProfile, { viewport: { width: 1280, height: 900 }, args: camArgs(greyY4m), permissions: ["camera"] });
  lp = await lctx.newPage();
  const errors = [];
  lp.on("pageerror", (e) => errors.push("laptop: " + e.message));
  await lp.goto(base + `/#/test/${made.test.id}/scan`);
  await lp.waitForSelector("#cam-start");
  assert(!(await lp.$("#phone-pair")), "the phone link is hidden by default");
  // Turned on for this device (hidden switch), then the link shows.
  await lp.evaluate(() => localStorage.setItem("multigrader.phoneCamera", "1"));
  await lp.reload();
  await lp.waitForSelector("#phone-pair");
  assert(/Use a phone as the camera/.test(await lp.textContent("#phone-pair")), "with the switch on: the 'Use a phone as the camera' link");
  await lp.click("#phone-pair");
  await lp.waitForSelector("#phone-panel .qr svg", { timeout: 20000 });
  assert(await lp.evaluate(() => !!(window.MGStore && document.querySelector("#video-wrap:not(.hidden)"))), "the laptop's webcam starts (it reads the phone's reply)");
  const link = await lp.evaluate(readSvgQR, "#phone-panel .qr");
  assert(/#\/phone\/.+/.test(link || ""), "the laptop's QR code is a link for the phone: " + (link || "").slice(0, 60) + "…");
  if (SHOTS) await lp.screenshot({ path: path.join(SHOTS, "phone-pair-laptop.png") });

  // Phone: a fresh browser (no MultiGrader data), its camera sees the sheet.
  const pb = await chromium.launch({ args: camArgs(sheetY4m) });
  const pctx = await pb.newContext({ viewport: { width: 390, height: 844 }, permissions: ["camera"] });
  const pp = await pctx.newPage();
  pp.on("pageerror", (e) => errors.push("phone: " + e.message));
  await pp.goto(link);
  await pp.waitForSelector("#ph-connect");
  assert(await pp.evaluate(() => document.body.classList.contains("phone-mode") && MGStore.db.tests.length === 0), "phone page: no app menu, and no tests on the phone");
  await pp.click("#ph-connect");
  await pp.waitForSelector("#ph-qr svg", { timeout: 20000 });
  if (SHOTS) await pp.screenshot({ path: path.join(SHOTS, "phone-pair-phone.png") });
  const reply = await pp.evaluate(readSvgQR, "#ph-qr");
  assert((reply || "").startsWith("MG1:"), "the phone shows its reply as a QR code");
  // The laptop's webcam would read it; hand it over directly.
  await lp.evaluate((r) => window.dispatchEvent(new CustomEvent("mg-phone-reply", { detail: r })), reply);
  await lp.waitForFunction(() => /Phone connected/.test(document.querySelector("#phone-panel").textContent), null, { timeout: 20000 });
  assert(true, "laptop: phone connected");
  await pp.waitForFunction(() => /Connected|✓/.test(document.querySelector("#scan-status").textContent), null, { timeout: 20000 });
  assert(true, "phone: connected, camera view shown");

  // The phone reads the sheet; the laptop grades and saves it.
  await pp.waitForFunction(() => /✓ Maria Garcia/.test(document.querySelector("#scan-status").textContent), null, { timeout: 30000 });
  const phoneStatus = (await pp.textContent("#scan-status")).replace(/\s+/g, " ");
  assert(/✓ Maria Garcia · 18\/20 \(90%\)/.test(phoneStatus), "phone shows who it was and the score: " + phoneStatus.trim());
  const saved = await lp.evaluate((id) => { const t = MGStore.getTest(id); const s = MGStore.scansFor(t); return s.length ? MGStore.grade(t, s[0]).score : null; }, made.test.id);
  assert(saved === 18, "laptop saved the scan: 18/20");
  await lp.waitForFunction(() => /1 of 1/.test(document.querySelector("#scan-progress").textContent));
  assert(/Maria Garcia/.test(await lp.textContent("#scan-list")), "laptop: progress 1 of 1, and the sheet in 'Scanned this session'");
  const hasImg = await lp.evaluate(async (id) => { const t = MGStore.getTest(id); for (let i = 0; i < 30; i++) { if (await MGStore.getImage(MGStore.scansFor(t)[0].id)) return true; await new Promise((r) => setTimeout(r, 100)); } return false; }, made.test.id);
  assert(hasImg, "the scanned image is kept on the laptop (for Review and graded copies)");
  assert(await pp.evaluate(() => MGStore.db.tests.length === 0 && MGStore.db.scans.length === 0), "nothing saved on the phone");
  if (SHOTS) { await pp.screenshot({ path: path.join(SHOTS, "phone-scanning.png") }); await lp.screenshot({ path: path.join(SHOTS, "phone-laptop-result.png") }); }

  // Disconnect from the laptop: the phone says so.
  await lp.click("#phone-cancel");
  await pp.waitForFunction(() => /Disconnected/.test(document.querySelector("#scan-status").textContent), null, { timeout: 15000 });
  assert(true, "Disconnect on the laptop: the phone shows it's disconnected");

  assert(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join(" | ") : ""));
  await pb.close();
  await lctx.close();
  srv.close();
  console.log("\nPhone camera test passed");
})().catch((e) => { console.error(e); process.exit(1); });
