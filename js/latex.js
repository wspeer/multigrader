/* MultiGrader — find the questions in a LaTeX test and reorder them.
 *
 * Supported layouts:
 *   • exam class:  \begin{questions} \question … \end{questions}
 *     (also \titledquestion and \bonusquestion; questions may sit inside
 *     environments such as multicols within the questions list)
 *   • any class:   a numbered list \begin{enumerate} \item … \end{enumerate}
 *     (only items of top-level enumerate lists; nested lists stay inside
 *     their question, so answer choices move with it)
 *
 * Reordering swaps question *contents* between the existing slots. Anything
 * between questions stays where it is: headings and instructions such as
 * \fullwidth{…} / \uplevel{…}, \setlength…, page breaks, comment-only lines,
 * and environment boundaries (e.g. \begin{multicols}). Questions are also
 * grouped into "blocks": consecutive questions with nothing but blank lines or
 * comments between them. A question never moves outside its block, so it
 * never crosses a heading.
 *
 * A \label placed right after \question stays with the *position* (so ranges
 * like "problems \ref{first} through \ref{last}" stay correct).
 *
 * Answers are read from the file when it marks them:
 *   • \CorrectChoice or \correctchoice (exam class), or
 *   • a question macro whose first argument is the answer, e.g.
 *     \TFQuestion{F}{…}, \MCQuestion{B}{…}, \CAQuestion{A, C}{…}
 *     (several letters = all required).
 */
(function (root) {
  "use strict";

  const VERBATIM = new Set(["verbatim", "verbatim*", "lstlisting", "minted", "comment", "Verbatim"]);
  const LISTS = new Set(["enumerate", "itemize", "description", "questions", "parts", "subparts", "subsubparts", "choices", "oneparchoices", "checkboxes", "oneparcheckboxes"]);
  const QUESTION_CMDS = new Set(["question", "titledquestion", "bonusquestion"]);
  const FIXED_CMDS = new Set([
    "newpage", "clearpage", "cleardoublepage", "pagebreak", "uplevel", "fullwidth",
    "section", "subsection", "subsubsection", "section*", "subsection*", "subsubsection*",
    "setlength", "addtolength", "setcounter", "addtocounter",
  ]);

  /* Walk the source, skipping comments and verbatim, calling visit(kind, info). */
  function walk(src, from, to, visit) {
    let i = from;
    while (i < to) {
      const c = src[i];
      if (c === "%") {
        const j = src.indexOf("\n", i);
        i = j < 0 || j > to ? to : j + 1;
        continue;
      }
      if (c === "\\") {
        const m = /^\\([A-Za-z]+\*?|.)/.exec(src.slice(i, i + 64));
        if (!m) { i++; continue; }
        const name = m[1];
        if (name === "begin" || name === "end") {
          const mm = /^\\(begin|end)\s*\{([^}]*)\}/.exec(src.slice(i, i + 96));
          if (mm) {
            const env = mm[2];
            if (name === "begin" && VERBATIM.has(env)) {
              const endTok = "\\end{" + env + "}";
              const j = src.indexOf(endTok, i + mm[0].length);
              i = j < 0 ? to : j + endTok.length;
              continue;
            }
            visit(name, { pos: i, env, len: mm[0].length });
            i += mm[0].length;
            continue;
          }
        }
        if (name === "verb" || name === "verb*") {
          const d = src[i + 1 + name.length];
          const j = src.indexOf(d, i + 2 + name.length);
          i = j < 0 ? to : j + 1;
          continue;
        }
        visit("cmd", { pos: i, name, len: m[0].length });
        i += m[0].length;
        continue;
      }
      if (c === "{" || c === "}") visit(c, { pos: i });
      i++;
    }
  }

  /* End of a command's arguments: optional *, then [..] and {..} groups.
   * Also accepts a bare control-sequence argument (\setlength\foo{..}). */
  function argsEnd(src, i, limit) {
    let j = i;
    for (;;) {
      let k = j;
      while (k < limit && /[ \t]/.test(src[k])) k++;
      if (src[k] === "[" || src[k] === "{") {
        const open = src[k], close = open === "[" ? "]" : "}";
        let depth = 0, p = k;
        for (; p < limit; p++) {
          if (src[p] === "\\") { p++; continue; }
          if (src[p] === open) depth++;
          else if (src[p] === close && --depth === 0) break;
        }
        if (p >= limit) return j;
        j = p + 1;
      } else if (src[k] === "\\" && /[A-Za-z]/.test(src[k + 1] || "") && j === i) {
        const m = /^\\[A-Za-z]+/.exec(src.slice(k, k + 64));
        j = k + m[0].length;
      } else return j;
    }
  }

  const blankish = (s) => s.replace(/(^|[^\\])%.*$/gm, "$1").trim() === "";
  // Only page breaks and spacing between two questions: they stay in place,
  // but don't separate parts (questions may still move across them).
  const layoutOnly = (s) => blankish(s.replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\\(?:newpage|clearpage|cleardoublepage|pagebreak(?:\[\d\])?|vfill|medskip|bigskip|smallskip|noindent|par|hfill)\b/g, "")
    .replace(/\\vspace\*?\s*\{[^{}]*\}/g, "").replace(/\\\\(?:\[[^\]]*\])?/g, ""));

  /**
   * Parse a LaTeX test. Returns { mode, questions, error }. Each question has
   *   start..bodyEnd  the question itself (moves),
   *   headEnd         end of "\question[2]" (always travels with the question),
   *   labelStart/End  a \label right after the head (stays with the slot),
   *   bodyEnd..end    trailing material that stays in the slot,
   *   block           questions only move within their block,
   *   key             answer letters found in the file (or null), keyAll,
   *   choices         number of answer choices found (0 if none),
   *   preview         short plain-text preview.
   */
  function parse(src) {
    const envEnd = new Map();
    const open = [];
    const qStarts = [], itemStarts = [];
    walk(src, 0, src.length, (kind, info) => {
      if (kind === "begin") open.push({ name: info.env, pos: info.pos });
      else if (kind === "end") {
        for (let k = open.length - 1; k >= 0; k--) {
          if (open[k].name === info.env) {
            for (let q = open.length - 1; q >= k; q--) envEnd.set(open[q], info.pos);
            open.length = k;
            break;
          }
        }
      } else if (kind === "cmd") {
        const top = open[open.length - 1];
        if (QUESTION_CMDS.has(info.name) && open.some((e) => e.name === "questions")) {
          qStarts.push({ pos: info.pos, name: info.name, chain: open.slice() });
        } else if (info.name === "item" && top && top.name === "enumerate" && open.filter((e) => LISTS.has(e.name)).length === 1) {
          itemStarts.push({ pos: info.pos, name: info.name, chain: open.slice() });
        }
      }
    });
    const mode = qStarts.length ? "exam" : "enumerate";
    const starts = qStarts.length ? qStarts : itemStarts;
    if (!starts.length) {
      return { mode, questions: [], error: "No questions found. MultiGrader looks for \\question inside \\begin{questions} (exam class), or \\item in a numbered \\begin{enumerate} list. If your questions are in separate files pulled in with \\input, upload a single combined file." };
    }

    // A question ends at the next question, at the start of an environment
    // that holds the next question (e.g. \begin{multicols}), or at the end
    // of its own environment.
    const questions = starts.map((s, k) => {
      const P = s.chain[s.chain.length - 1];
      let end = envEnd.has(P) ? envEnd.get(P) : src.length;
      const nx = starts[k + 1];
      if (nx) {
        const idx = nx.chain.indexOf(P);
        if (idx === nx.chain.length - 1) end = Math.min(end, nx.pos);
        else if (idx >= 0) end = Math.min(end, nx.chain[idx + 1].pos);
      }
      return { start: s.pos, end, cmd: s.name };
    });

    for (const q of questions) {
      // Trailing headings / spacing commands stay in the slot.
      const spans = [];
      let braces = 0, envs = 0;
      walk(src, q.start, q.end, (kind, info) => {
        if (kind === "{") braces++;
        else if (kind === "}") braces--;
        else if (kind === "begin") envs++;
        else if (kind === "end") envs--;
        else if (kind === "cmd" && braces === 0 && envs === 0 && FIXED_CMDS.has(info.name)) {
          spans.push({ start: info.pos, end: argsEnd(src, info.pos + info.len, q.end) });
        }
      });
      let t = q.end;
      for (let k = spans.length - 1; k >= 0; k--) {
        if (spans[k].start <= q.start) break;
        if (blankish(src.slice(spans[k].end, t))) t = spans[k].start;
        else break;
      }
      // Then trailing whitespace and whole-line comments (not a comment on
      // the question's own last line).
      let b = t;
      for (;;) {
        while (b > q.start && /\s/.test(src[b - 1])) b--;
        const ls = src.lastIndexOf("\n", b - 1) + 1;
        if (ls > q.start && /^[ \t]*%/.test(src.slice(ls, b))) { b = ls; continue; }
        break;
      }
      q.bodyEnd = b;

      // Head (\question[pts]) and a \label right after it.
      const body = src.slice(q.start, q.bodyEnd);
      const head = q.cmd === "titledquestion"
        ? /^\\titledquestion\*?\s*\{[^{}]*\}(\s*\[[^\]]*\])?/.exec(body)
        : /^\\[A-Za-z]+\*?(\s*\[[^\]]*\])?/.exec(body);
      q.headEnd = q.start + (head ? head[0].length : 0);
      const lab = /^\s*(\\label\s*\{[^}]*\}\s*)+/.exec(src.slice(q.headEnd, q.bodyEnd));
      q.labelStart = q.headEnd;
      q.labelEnd = q.headEnd + (lab ? lab[0].length : 0);

      // Answers marked in the file.
      const choices = [];
      walk(body, 0, body.length, (kind, info) => {
        // \CorrectChoice and \correctchoice (the exam class accepts both)
        if (kind === "cmd" && /^(?:choice|CorrectChoice|correctchoice)$/.test(info.name)) choices.push(info.name !== "choice");
      });
      q.key = null;
      q.keyAll = false;
      if (choices.length) {
        q.choices = choices.length;
        q.correctIdx = choices.map((c, i) => (c ? i : -1)).filter((i) => i >= 0);
      } else {
        q.choices = mode === "enumerate" ? countItemChoices(body) : 0;
        q.correctIdx = [];
      }
      const mk = /^\s*\\([A-Za-z]*Question)\s*\{([^{}]*)\}/.exec(src.slice(q.labelEnd, q.bodyEnd));
      if (mk) {
        const letters = mk[2].split(/[\s,;]+/).filter(Boolean);
        if (letters.length && letters.every((x) => /^[A-Za-z0-9]$/.test(x))) {
          q.key = letters.map((x) => x.toUpperCase());
          q.keyAll = letters.length > 1;
          q.keyMacro = mk[1];
        }
      }

      let text = src.slice(q.labelEnd, q.bodyEnd);
      if (mk && q.key) text = text.slice(mk[0].length);
      text = text.replace(/%.*$/gm, "").replace(/\\(makebox|parbox)\s*(\[[^\]]*\])*/g, "").replace(/\s+/g, " ").trim();
      if (mk && q.key) text = text.replace(/^\{/, "").replace(/\}$/, "").trim();
      q.preview = text.length > 90 ? text.slice(0, 88) + "…" : text;
    }

    // Blocks: consecutive questions with only blank lines, comments, page
    // breaks or spacing between them (a heading or instructions start a new one).
    let block = 0;
    questions.forEach((q, k) => {
      if (k > 0 && !layoutOnly(src.slice(questions[k - 1].bodyEnd, q.start))) block++;
      q.block = block;
    });
    return { mode, questions, error: null };
  }

  function countItemChoices(body) {
    let depth = 0, n = 0, list = 0, inChoices = false;
    walk(body, 0, body.length, (kind, info) => {
      if (kind === "begin" && LISTS.has(info.env)) {
        depth++;
        if (depth === 1) { list++; inChoices = list === 1 && info.env === "enumerate"; }
      } else if (kind === "end" && LISTS.has(info.env)) depth--;
      else if (kind === "cmd" && info.name === "item" && depth === 1 && inChoices) n++;
    });
    return n;
  }

  /* Rebuild the document with question perm[k] in slot k. */
  function reorder(src, parsed, perm) {
    const qs = parsed.questions;
    let out = "", prev = 0;
    qs.forEach((slot, k) => {
      const q = qs[perm[k]];
      out += src.slice(prev, slot.start) +
        src.slice(q.start, q.headEnd) + // \question[pts] of the moved question
        src.slice(slot.labelStart, slot.labelEnd) + // the slot's own \label
        src.slice(q.labelEnd, q.bodyEnd) + // the moved question's content
        src.slice(slot.bodyEnd, slot.end); // what follows the slot
      prev = slot.end;
    });
    return out + src.slice(prev);
  }

  /* Change visible "Version A" labels (and \newcommand{\version}{A}) to another version. */
  function relabel(src, v) {
    let count = 0;
    let text = src.replace(/(\bVersion\s*[:\-]?\s*)A\b/g, (m, a) => { count++; return a + v; });
    text = text.replace(/(\\(?:re)?newcommand\s*\{?\\(?:version|testversion|examversion|ver)\}?\s*\{\s*)A(\s*\})/g, (m, a, b) => { count++; return a + v + b; });
    text = text.replace(/(\\def\s*\\(?:version|testversion|examversion|ver)\s*\{\s*)A(\s*\})/g, (m, a, b) => { count++; return a + v + b; });
    return { text, count };
  }

  /* Which questions look like answer-sheet (multiple-choice) questions, and
   * their kind: "TF", "ASN" or "YN" from the question macro, its answers, or
   * a heading such as "True or False" before it; otherwise lettered choices.
   * Headings such as "Free response" or "Show your work" mark written
   * questions. If nothing marks any question, all of them count. */
  const ESSAY_RE = /free[- ]response|short answer|long answer|show (?:all |your )*work (?:below|in the space)|essay|constructed response/i;
  const MC_RE = /multiple[- ]choice|circle (?:the |your )?(?:best |correct )?answers?|choose the|bubble/i;
  const TF_RE = /\btrue\s*(?:or|\/|-|,)\s*false\b/i;
  const ASN_RE = /\balways\b[\s\S]{0,40}\bsometimes\b[\s\S]{0,40}\bnever\b/i;
  const YN_RE = /\byes\s*(?:or|\/|-|,)\s*no\b/i;
  // The answer letters a part's instructions list: "(A) … (B) … (C)" or
  // "labeled A–E". Returns how many (A–C → 3), or 0.
  function instructionLetters(t) {
    const plain = t.replace(/\\(?:textbf|textit|emph|textsf|mathbf|mathrm|text)\s*\{([^{}]*)\}/g, "$1").replace(/[{}$]/g, "");
    let n = 0;
    const listed = [...plain.matchAll(/\(([A-F])\)/g)].map((m) => m[1]);
    if (listed.length >= 2 && listed.includes("A")) n = Math.max(...listed.map((x) => "ABCDEF".indexOf(x) + 1));
    const range = plain.match(/\b[Aa]\s*(?:--|–|—|-|through|to)\s*([B-F])\b/);
    if (range) n = Math.max(n, "ABCDEF".indexOf(range[1]) + 1);
    return n >= 2 ? n : 0;
  }

  /* Exact instructions in a comment line before the questions they apply to
   * (until the next one):
   *   % multigrader: A-C              lettered choices A–C (A-B … A-F)
   *   % multigrader: T/F              true/false (also ASN, Y/N)
   *   % multigrader: custom PQR       other single-character choices
   *   % multigrader: A-E, 2 points    points per question
   *   % multigrader: free response    not on the answer sheet
   * Returns null if the line isn't one. */
  function directive(line) {
    const m = line.match(/^\s*%+\s*multigrader\s*:\s*(.*)$/i);
    if (!m) return null;
    let t = m[1].trim();
    const d = { kind: null, letters: 0, custom: null, skip: false, points: null };
    const pts = t.match(/[,;]?\s*(\d+(?:\.\d+)?)\s*(?:points?|pts?)\b/i);
    if (pts) { d.points = +pts[1]; t = t.replace(pts[0], "").trim(); }
    if (/^(?:free[- ]?response|written|skip|none|not on (?:the )?(?:answer )?sheet|essay)\b/i.test(t)) d.skip = true;
    else if (/^(?:t\s*\/?\s*f|true\s*(?:\/|or|-)\s*false)\b/i.test(t)) d.kind = "TF";
    else if (/^(?:a\s*\/?\s*s\s*\/?\s*n|always\b.*\bnever)\b/i.test(t)) d.kind = "ASN";
    else if (/^(?:y\s*\/?\s*n|yes\s*(?:\/|or|-)\s*no)\b/i.test(t)) d.kind = "YN";
    else if (/^custom\s+[A-Za-z0-9]{2,8}$/i.test(t)) d.custom = t.match(/^custom\s+([A-Za-z0-9]{2,8})/i)[1].toUpperCase();
    else {
      const r = t.match(/^(?:\(?A\)?\s*(?:-+|–|—|through|to)\s*\(?([B-F])\)?|(\d)\s*choices?)\b/i);
      if (r) d.letters = r[1] ? "ABCDEF".indexOf(r[1].toUpperCase()) + 1 : Math.min(6, Math.max(2, +r[2]));
      else return { invalid: m[1].trim() }; // a multigrader line it can't read
    }
    return d;
  }

  function classify(src, parsed) {
    const qs = parsed.questions || [];
    let ctx = null, kind = null, letters = 0, dir = null;
    // The last directive comment between the previous question and this one.
    let bad = null;
    const readDirective = (text) => {
      bad = null;
      for (const line of text.split("\n")) {
        const d = directive(line);
        if (d && d.invalid != null) bad = d.invalid;
        else if (d) dir = d;
      }
    };
    const read = (text) => {
      const t = text.replace(/%.*$/gm, "");
      if (!t.trim()) return;
      // The letters instructions list apply until instructions list others,
      // or a part of another kind (written, true/false…) starts.
      const n = instructionLetters(t);
      if (n) letters = n;
      else if (ESSAY_RE.test(t) || TF_RE.test(t) || ASN_RE.test(t) || YN_RE.test(t)) letters = 0;
      if (ESSAY_RE.test(t)) { ctx = "essay"; kind = null; }
      else if (TF_RE.test(t)) { ctx = "mc"; kind = "TF"; }
      else if (ASN_RE.test(t)) { ctx = "mc"; kind = "ASN"; }
      else if (YN_RE.test(t)) { ctx = "mc"; kind = "YN"; }
      else if (MC_RE.test(t)) { ctx = "mc"; kind = null; }
    };
    const out = qs.map((q, i) => {
      const between = src.slice(i ? qs[i - 1].bodyEnd : 0, q.start);
      read(between);
      readDirective(between);
      // An exact instruction wins over every guess.
      if (dir) return { exact: true, kind: dir.kind, letters: dir.letters, custom: dir.custom, points: dir.points, mc: !dir.skip, marked: !dir.skip, ctx, bad };
      const macro = q.keyMacro || "";
      const keys = q.key || [];
      let k = /^(?:TF|TrueFalse)/i.test(macro) ? "TF" : /ASN|AlwaysSometimesNever/i.test(macro) ? "ASN" : /^(?:YN|YesNo)/i.test(macro) ? "YN" : null;
      if (!k && !q.choices && keys.length && keys.every((x) => x === "T" || x === "F")) k = "TF";
      if (!k && !q.choices) k = kind;
      const marked = !!(q.choices || keys.length || q.correctIdx.length || k);
      return { kind: k, ctx, marked, letters: k ? 0 : letters, bad };
    });
    const any = out.some((x) => x.marked);
    return out.map((x) => ({ ...(x.exact
      ? { kind: x.kind, letters: x.letters, custom: x.custom, points: x.points, exact: true, mc: x.mc }
      : { kind: x.kind, letters: x.letters, mc: x.ctx === "essay" ? false : any ? x.marked || x.ctx === "mc" : true }), badDirective: x.bad }));
  }

  /* The number of the first question: 1, unless the file starts the count
   * elsewhere before it (\setcounter{question}{18} in the exam class,
   * \setcounter{enumi}{18} or \begin{enumerate}[start=19]). */
  function firstNumber(src, parsed) {
    const q = (parsed.questions || [])[0];
    if (!q) return 1;
    const before = src.slice(0, q.start).replace(/(^|[^\\])%.*$/gm, "$1");
    let n = 1;
    for (const m of before.matchAll(/\\setcounter\s*\{\s*(?:question|enumi)\s*\}\s*\{\s*(\d+)\s*\}|\\begin\s*\{enumerate\}\s*\[[^\]]*\bstart\s*=\s*(\d+)/g)) {
      n = m[1] != null ? +m[1] + 1 : +m[2];
    }
    return n >= 1 && n <= 999 ? n : 1;
  }

  root.MGLatex = { parse, reorder, relabel, classify, directive, firstNumber };
})(typeof window !== "undefined" ? window : globalThis);
