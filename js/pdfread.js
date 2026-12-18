/* MultiGrader — read a test from a PDF, to set up the question format.
 *
 * Uses the bundled pdf.js (vendor/pdfjs), loaded the first time a PDF is
 * uploaded; the file never leaves the device. Each page's text is put back
 * into lines in reading order (two-column pages are read one column at a
 * time), and larger pictures are noted as lines of their own. The lines are
 * then handed to the Word-file question finder (MGDocx.findItems) as if they
 * were paragraphs, so numbering, answer choices and headings are read the
 * same way. A PDF with no text (a scan) is read with the bundled OCR instead.
 *
 * A PDF can't be rearranged, so it is used for the question format only;
 * reordered versions need the Word or LaTeX file.
 */
(function (root) {
  "use strict";
  const BASE = "vendor/pdfjs/";
  let loading = null;

  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = res;
      s.onerror = () => rej(new Error("couldn't load " + src));
      document.head.appendChild(s);
    });
  }
  async function lib() {
    if (root.pdfjsLib) return root.pdfjsLib;
    if (!loading) {
      loading = loadScript(BASE + "pdf.min.js").then(() => {
        const l = root.pdfjsLib;
        l.GlobalWorkerOptions.workerSrc = new URL(BASE + "pdf.worker.min.js", location.href).href;
        return l;
      });
      loading.catch(() => { loading = null; });
    }
    return loading;
  }

  /* ---------- text items → lines ---------- */

  // One page's items {x, y (top, downwards), w, h, str} → lines of text.
  // Lines starting with a question number.
  const QSTART = /^\s*(?:\(?\d{1,3}\s*[.):]|(?:question|problem|q)\s*\d)/i;
  function pageLines(items, pageW) {
    if (!items.length) return [];
    // Two columns: a vertical strip near the middle that (almost) no text
    // crosses. Gaps left by equations or pictures in a single column can look
    // like one too, so the page is read both ways and the reading with more
    // lines starting with a question number wins.
    const cols = splitColumns(items, pageW);
    const one = linesOf([items]);
    if (cols.length < 2) return one;
    const two = linesOf(cols);
    const score = (ls) => ls.filter((l) => QSTART.test(l.text)).length;
    return score(two) > score(one) ? two : one;
  }

  function linesOf(cols) {
    const out = [];
    for (const col of cols) {
      const rows = [];
      for (const it of col.slice().sort((a, b) => a.y - b.y || a.x - b.x)) {
        const r = rows.find((row) => Math.abs(row.y - it.y) <= Math.max(2, 0.45 * Math.min(row.h, it.h || row.h)));
        if (r) { r.items.push(it); r.h = Math.max(r.h, it.h); } else rows.push({ y: it.y, h: it.h || 10, items: [it] });
      }
      rows.sort((a, b) => a.y - b.y);
      for (const row of rows) {
        const its = row.items.sort((a, b) => a.x - b.x);
        let text = "", end = null, pic = false;
        for (const it of its) {
          if (it.pic) { pic = true; continue; }
          if (end != null) {
            const gap = it.x - end;
            if (gap > 1.6 * row.h) text += "\t";
            else if (gap > 0.15 * row.h && !/\s$/.test(text) && !/^\s/.test(it.str)) text += " ";
          }
          text += it.str;
          end = it.x + it.w;
        }
        out.push({ text: text.replace(/[ \u00a0]+/g, " "), pic: pic && !text.trim(), x: its[0].x, x2: end == null ? its[0].x : end, y: row.y, h: row.h });
      }
    }
    return out;
  }

  function splitColumns(items, pageW) {
    const text = items.filter((it) => !it.pic && it.str.trim());
    if (text.length < 12 || !pageW) return [items];
    const bin = 2, n = Math.ceil(pageW / bin);
    const cover = new Array(n).fill(0);
    for (const it of text) for (let b = Math.max(0, Math.floor(it.x / bin)); b <= Math.min(n - 1, Math.floor((it.x + it.w) / bin)); b++) cover[b]++;
    // The widest stretch in the middle 30–70% crossed by at most 3% of the text.
    const lim = Math.max(1, Math.floor(text.length * 0.03));
    let best = null;
    for (let a = Math.floor((0.3 * pageW) / bin); a < (0.7 * pageW) / bin; a++) {
      if (cover[a] > lim) continue;
      let b = a;
      while (b + 1 < n && cover[b + 1] <= lim && b + 1 < (0.7 * pageW) / bin) b++;
      if (!best || b - a > best.b - best.a) best = { a, b };
      a = b;
    }
    if (!best || (best.b - best.a + 1) * bin < 10) return [items];
    const mid = ((best.a + best.b + 1) / 2) * bin;
    const left = items.filter((it) => it.x + (it.w || 0) / 2 < mid), right = items.filter((it) => it.x + (it.w || 0) / 2 >= mid);
    const lt = left.filter((it) => !it.pic).length, rt = right.filter((it) => !it.pic).length;
    if (!lt || !rt) return [items];
    return [left, right];
  }

  /* Pictures drawn on a page, and highlight boxes (light green or yellow
   * fills behind a line, as in a scoring guide or a highlighted key), as
   * boxes in page coordinates (top-left origin). */
  async function pageGraphics(lib, page, vp) {
    const ops = await page.getOperatorList();
    const OPS = lib.OPS;
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    let ctm = [1, 0, 0, 1, 0, 0], fill = null, path = null;
    const stack = [];
    const pics = [], marks = [], imgs = [];
    const boxOf = (pts) => {
      const vs = pts.map(([u, v]) => vp.convertToViewportPoint(ctm[0] * u + ctm[2] * v + ctm[4], ctm[1] * u + ctm[3] * v + ctm[5]));
      const xs = vs.map((p) => p[0]), ys = vs.map((p) => p[1]);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    const rgbOf = (args) => {
      if (!args) return null;
      if (typeof args[0] === "string" && /^#[0-9a-f]{6}$/i.test(args[0])) return [1, 3, 5].map((i) => parseInt(args[0].slice(i, i + 2), 16));
      return [args[0], args[1], args[2]].map(Number);
    };
    const highlight = (c) => c && ((c[1] > 190 && c[1] - c[0] > 12 && c[1] - c[2] > 12) || (c[0] > 200 && c[1] > 200 && c[2] < 150));
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i], args = ops.argsArray[i];
      if (fn === OPS.save) stack.push({ ctm, fill });
      else if (fn === OPS.restore) { const st = stack.pop(); if (st) ({ ctm, fill } = st); }
      else if (fn === OPS.transform) ctm = mul(ctm, args);
      else if (fn === OPS.paintFormXObjectBegin && args && args[0]) { stack.push({ ctm, fill }); ctm = mul(ctm, args[0]); }
      else if (fn === OPS.paintFormXObjectEnd) { const st = stack.pop(); if (st) ({ ctm, fill } = st); }
      else if (fn === OPS.setFillRGBColor) fill = rgbOf(args);
      else if (fn === OPS.setFillGray) fill = [args[0] * 255, args[0] * 255, args[0] * 255];
      else if (fn === OPS.constructPath) path = args && args[2];
      else if ((fn === OPS.fill || fn === OPS.eoFill) && path && highlight(fill)) {
        const [x0, x1, y0, y1] = path;
        const box = boxOf([[x0, y0], [x1, y0], [x0, y1], [x1, y1]]);
        if (box.w > 8 && box.h > 6 && box.h < 72) marks.push(box);
      } else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintJpegXObject) {
        const box = boxOf([[0, 0], [1, 0], [0, 1], [1, 1]]);
        // Big enough to be a figure or a screenshot (not an inline symbol).
        if (box.w > 72 && box.h > 54) pics.push(box);
        // Any picture with room for a line of text (a row of answer choices
        // pasted in under a graph), for reading with OCR.
        if (box.w > 30 && box.h > 8) imgs.push(box);
      }
    }
    return { pics, marks, imgs };
  }

  /* ---------- the PDF → lines ---------- */

  async function readLines(buf, onProgress) {
    const L = await lib();
    const pdf = await L.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true }).promise;
    const pages = [];
    let chars = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress && onProgress("Reading the PDF…", (p - 1) / pdf.numPages);
      const page = await pdf.getPage(p);
      const vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = [];
      for (const it of tc.items) {
        if (!it.str) continue;
        const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
        const h = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10;
        items.push({ x, y: y - h * 0.8, w: it.width, h, str: it.str });
        chars += it.str.trim().length;
      }
      let g = { pics: [], marks: [], imgs: [] };
      try { g = await pageGraphics(L, page, vp); } catch (e) { /* optional */ }
      for (const b of g.pics) items.push({ x: b.x, y: b.y, w: b.w, h: 12, str: "", pic: true });
      const lines = pageLines(items, vp.width);
      // Each line knows its page; a picture line its box (to read it with OCR).
      for (const l of lines) {
        l.pg = p - 1;
        if (!l.pic) continue;
        const b = g.pics.slice().sort((a, c) => Math.abs(a.y - l.y) - Math.abs(c.y - l.y))[0];
        if (b) { l.pg = p - 1; l.box = b; }
      }
      // A line inside a highlight box is highlighted (a marked answer).
      for (const l of lines) {
        const mid = l.y + (l.h || 10) / 2;
        if (l.text.trim() && g.marks.some((m) => mid >= m.y - 1 && mid <= m.y + m.h + 1 && l.x <= m.x + m.w && (l.x2 || l.x) >= m.x)) l.hl = true;
      }
      pages.push({ page, vp, items, lines, height: vp.height, imgs: g.imgs });
    }
    let ocr = false;
    // No text at all: a scanned test. Read it with OCR.
    if (chars < 20 * pdf.numPages && root.MGOcr && root.MGOcr.readLines) {
      ocr = true;
      for (let p = 0; p < pages.length; p++) {
        const { page } = pages[p];
        const vp = page.getViewport({ scale: 2.5 });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const lines = await root.MGOcr.readLines(c, (label, f) => onProgress && onProgress(`Reading page ${p + 1} of ${pages.length} with text recognition…`, (p + (f || 0)) / pages.length));
        pages[p].lines = lines.map((l) => ({ text: l.text, pic: false, x: l.bbox.x0 / 2.5, y: l.bbox.y0 / 2.5, h: (l.bbox.y1 - l.bbox.y0) / 2.5 }));
      }
    }
    onProgress && onProgress("Reading the PDF…", 1);
    // Page headers and footers (the same line, at the same height, at the top
    // or bottom of most pages) are dropped. A line starting with a question
    // number never is.
    // Words in any order: a footer may swap sides on odd and even pages
    // ("Course   Page 1 of 9" / "Page 2 of 9   Course").
    const norm = (t) => t.replace(/\d+/g, "#").split(/\s+/).filter(Boolean).sort().join(" ");
    const edge = (pg, l) => (l.y < pg.height * 0.1 || l.y > pg.height * 0.9) && l.text.trim() && !QSTART.test(l.text);
    const key = (pg, l) => norm(l.text) + "@" + Math.round(l.y / 6);
    const seen = {};
    for (const pg of pages) for (const k of new Set(pg.lines.filter((l) => edge(pg, l)).map((l) => key(pg, l)))) seen[k] = (seen[k] || 0) + 1;
    const lines = [];
    // Each page's area between its header and footer (to cut questions from).
    const pageBox = pages.map((pg) => ({ top: 0, bot: pg.height, w: pg.vp.width, h: pg.height }));
    pages.forEach((pg, p) => {
      for (const l of pg.lines) {
        if (pages.length >= 3 && edge(pg, l) && seen[key(pg, l)] >= Math.ceil(pages.length * 0.6)) {
          if (l.y < pg.height / 2) pageBox[p].top = Math.max(pageBox[p].top, l.y + (l.h || 10) + 2);
          else pageBox[p].bot = Math.min(pageBox[p].bot, l.y - 2);
        } else lines.push(l);
      }
    });
    return { pages: pdf.numPages, lines, ocr, chars, pdfPages: pages, pageBox };
  }

  /* Questions pasted in as pictures (a screenshot under a typed "1.)"): the
   * text has the number but not the answer choices. A question with a
   * picture and no choices of its own gets the pictures between its number
   * and the next question read with OCR (a graph, and its choices perhaps
   * pasted in as a separate strip), and the lines read are added after its
   * first picture. */
  const LABELS = (t) => new Set([...t.matchAll(/(?:^|\s)[(\[{]?([A-Ea-e©])[)\]}.]/g)].map((m) => (m[1] === "©" ? "c" : m[1].toLowerCase()))).size;
  async function readPictures(r, onProgress) {
    if (r.ocr || !root.MGOcr || !root.MGOcr.readLines || !root.MGDocx) return false;
    const L = r.lines;
    const found = root.MGDocx.findItems(toDoc(L));
    const todo = [];
    found.items.forEach((it, n) => {
      if (it.choices >= 2) return;
      let j0 = -1;
      for (let j = it.start; j < it.bodyEnd; j++) if (L[j].pic && L[j].box) { j0 = j; break; }
      if (j0 < 0) return;
      const pg = L[j0].pg, top = L[it.start].pg === pg ? L[it.start].y : 0;
      const nx = found.items[n + 1] && L[found.items[n + 1].start];
      const bottom = nx && nx.pg === pg ? nx.y : r.pdfPages[pg].height;
      const imgs = (r.pdfPages[pg].imgs || []).filter((b) => b.y + b.h / 2 >= top - 2 && b.y + b.h / 2 <= bottom + 2);
      if (!imgs.length) return;
      const x = Math.min(...imgs.map((b) => b.x)), y = Math.min(...imgs.map((b) => b.y));
      todo.push({ j0, pg, box: { x, y, w: Math.max(...imgs.map((b) => b.x + b.w)) - x, h: Math.max(...imgs.map((b) => b.y + b.h)) - y } });
    });
    if (!todo.length) return false;
    const renders = {};
    const add = {};
    const S = 4; // screenshots in a PDF are often small: read them larger
    for (let n = 0; n < todo.length; n++) {
      const { j0, pg: p, box: b } = todo[n];
      const pg = r.pdfPages[p];
      if (!renders[p]) {
        const vp = pg.page.getViewport({ scale: S });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        await pg.page.render({ canvasContext: ctx, viewport: vp }).promise;
        renders[p] = c;
      }
      const pad = 4;
      const x0 = Math.max(0, Math.floor((b.x - pad) * S)), y0 = Math.max(0, Math.floor((b.y - pad) * S));
      const w = Math.min(renders[p].width - x0, Math.ceil((b.w + 2 * pad) * S)), h = Math.min(renders[p].height - y0, Math.ceil((b.h + 2 * pad) * S));
      if (w < 20 || h < 20) continue;
      const crop = document.createElement("canvas");
      crop.width = w; crop.height = h;
      crop.getContext("2d").drawImage(renders[p], x0, y0, w, h, 0, 0, w, h);
      const prog = (label, f) => onProgress && onProgress(`Reading question pictures with text recognition (${n + 1} of ${todo.length})…`, (n + (f || 0)) / todo.length);
      const asLines = (got) => got.filter((g) => g.text.trim()).map((g) => ({ text: g.text, pic: false, ocr: true, pg: p, x: b.x + g.bbox.x0 / S, y: b.y + g.bbox.y0 / S, h: (g.bbox.y1 - g.bbox.y0) / S }));
      let lines = [];
      try {
        // As a block of text first; if that finds few choice labels (they
        // label a row of tables or graphs, say), also as scattered text.
        lines = asLines(await root.MGOcr.readLines(crop, prog, { psm: "6" }));
        if (LABELS(lines.map((l) => l.text).join(" ")) < 3) lines.push(...asLines(await root.MGOcr.readLines(crop, prog, { psm: "11" })));
      } catch (e) { continue; }
      add[j0] = lines;
    }
    const out = [];
    L.forEach((l, j) => { out.push(l); if (add[j]) out.push(...add[j]); });
    r.lines = out;
    return Object.values(add).some((a) => a.length);
  }

  /* Lines as the paragraphs MGDocx.findItems reads. */
  function toDoc(lines) {
    const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const kids = lines.map((l) => {
      const xml = "<w:p>" + l.text.split("\t").map((part, i) => (i ? "<w:r><w:tab/></w:r>" : "") + (part ? `<w:r><w:t xml:space="preserve">${esc(part)}</w:t></w:r>` : "")).join("") + (l.pic ? "<w:r><w:drawing/></w:r>" : "") + "</w:p>";
      // Where the line is on its page (to show the question as a picture).
      const at = l.pg != null ? { pg: l.pg, y: l.y, h: l.h, x: l.x, x2: l.x2, box: l.box || null } : {};
      return { kind: "p", xml, text: l.text, pic: !!l.pic, hl: !!l.hl, ocr: !!l.ocr, ...at, hasContent: !!l.text.trim() || !!l.pic, breakOnly: false, sect: false, leadBreak: false, trailBreak: false, pbBefore: false, leadN: 0, trailN: 0 };
    });
    return { kids, docXml: "", entries: [], extra: [], fmt: () => undefined, nums: {}, absStart: {}, restart: {} };
  }

  async function open(buf, onProgress) {
    const r = await readLines(buf, onProgress);
    const picOcr = await readPictures(r, onProgress);
    return { doc: toDoc(r.lines), ocr: r.ocr, picOcr, pages: r.pages, pageBox: r.pageBox, hasText: r.lines.some((l) => l.text.trim()) };
  }

  /* A picture of parts of a PDF's pages (a question, perhaps continued on
   * the next page), stacked: parts are { pg (from 0), x, y, w, h } in page
   * points. The PDF and its drawn pages are kept for the next picture. */
  let snapDoc = null;
  // A crop without the blank paper around it, or a header's or footer's
  // rule (a lone thin line across the page) at its top or bottom.
  function trim(c) {
    const d = c.src.getContext("2d").getImageData(c.x, c.y, c.w, c.h).data;
    const ink = new Array(c.h).fill(0);
    let x0 = c.w, x1 = -1;
    for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
      const i = (y * c.w + x) * 4;
      if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { ink[y]++; if (x < x0) x0 = x; if (x > x1) x1 = x; }
    }
    if (x1 < 0) return c;
    // Runs of rows with ink.
    const runs = [];
    for (let y = 0; y < c.h; y++) if (ink[y]) { const r = runs[runs.length - 1]; if (r && r.b === y - 1) r.b = y; else runs.push({ a: y, b: y }); }
    const rule = (r) => r.b - r.a <= 5 && Math.max(...ink.slice(r.a, r.b + 1)) > 0.5 * c.w;
    while (runs.length > 1 && rule(runs[runs.length - 1])) runs.pop();
    while (runs.length > 1 && rule(runs[0])) runs.shift();
    let y0 = runs[0].a, y1 = runs[runs.length - 1].b;
    // Columns again, within the rows kept.
    x0 = c.w; x1 = -1;
    for (let y = y0; y <= y1; y++) for (let x = 0; x < c.w; x++) {
      const i = (y * c.w + x) * 4;
      if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    }
    const pad = 10;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(c.w - 1, x1 + pad); y1 = Math.min(c.h - 1, y1 + pad);
    return { src: c.src, x: c.x + x0, y: c.y + y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  async function snapshot(buf, parts, scale = 2) {
    const L = await lib();
    if (!snapDoc || snapDoc.buf !== buf) snapDoc = { buf, pdf: await L.getDocument({ data: new Uint8Array(buf.slice(0)), isEvalSupported: false }).promise, pages: {} };
    const crops = [];
    for (const p of parts) {
      if (!snapDoc.pages[p.pg]) {
        const page = await snapDoc.pdf.getPage(p.pg + 1);
        const vp = page.getViewport({ scale });
        const c = document.createElement("canvas");
        c.width = Math.round(vp.width); c.height = Math.round(vp.height);
        const ctx = c.getContext("2d");
        ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        snapDoc.pages[p.pg] = c;
      }
      const src = snapDoc.pages[p.pg];
      const x = Math.max(0, Math.round(p.x * scale)), y = Math.max(0, Math.round(p.y * scale));
      const w = Math.min(src.width - x, Math.round(p.w * scale)), h = Math.min(src.height - y, Math.round(p.h * scale));
      if (w > 4 && h > 4) crops.push(trim({ src, x, y, w, h }));
    }
    if (!crops.length) return null;
    const out = document.createElement("canvas");
    out.width = Math.max(...crops.map((c) => c.w));
    out.height = crops.reduce((a, c) => a + c.h, 0) + 8 * (crops.length - 1);
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, out.width, out.height);
    let y = 0;
    for (const c of crops) { ctx.drawImage(c.src, c.x, c.y, c.w, c.h, 0, y, c.w, c.h); y += c.h + 8; }
    return out.toDataURL("image/png");
  }

  root.MGPdfRead = { open, readLines, toDoc, snapshot, _internal: { pageLines, splitColumns } };
})(typeof window !== "undefined" ? window : globalThis);
