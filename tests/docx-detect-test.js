// Which questions in a Word file are multiple choice. A made-up mixed test
// shaped like real ones: general instructions that mention free response,
// a choice lettered by Word's automatic list ("151 days   b) 95 days…"),
// free-response questions with lettered parts ("a) Find…"), and a
// "Part III: Free Response" heading.
//   node tests/docx-detect-test.js
require("../js/docx.js");
const D = globalThis.MGDocx;
const { packDoc } = require("./docx-stress-test.js");

const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const runs = (t) => t.split(/(\t)/).filter(Boolean).map((x) => (x === "\t" ? "<w:r><w:tab/></w:r>" : `<w:r><w:t xml:space="preserve">${esc(x)}</w:t></w:r>`)).join("");
const P = (t, ppr = "") => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${runs(t)}</w:p>`;
const Q = (t) => P(t, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'); // automatic 19. 20. …
const L = (t) => P(t, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'); // automatic a) b) …

const body = [
  P("Precalculus Midterm, Part II"),
  P("Instructions"),
  P("You may start working on this section without a calculator."),
  P("For the free-response questions, show all work leading to any use of a calculator."),
  P("Show all work."),
  // 19: first choice lettered by Word, the rest typed
  Q("A substance has a half-life of 40 days. How long until 20 mg decays to 3 mg?"),
  L("109.5 days\t\tb) 95.9 days\tc) 11.8 days"),
  P("d) 138.4 days\t\te) 0.05 days"),
  // 20: typed choices
  Q("Which of these is a polynomial with roots 0 and -3?"),
  P("\ta) x^2+3x\tb) x^2-3x\tc) x^3+3\td) x+3\te) 3x"),
  // 21: free response with lettered parts
  Q("The point P is on the parabola shown, and a rectangle is drawn under it."),
  L("Express the area, A, of the rectangle as a function of x."),
  L("Find the maximum area of the rectangle, rounded to three decimals."),
  // 22: free response, no choices
  Q("$4,500 is invested with interest compounded continuously. Find the rate."),
  P(""), P(""),
  // 23: multiple choice after a free-response question, with no heading
  Q("If f(x) = 2x + 1, find f(3)."),
  P("a) 5\tb) 6\tc) 7\td) 8\te) 9"),
  // 24: a question ending in "?" parts
  Q("A can has a volume of 250 cubic cm."),
  P("a) What radius makes the cost of the can as small as possible?"),
  P("b) What is the height of that can, rounded to three decimals?"),
  // 25: "…the function f. Which…" in the question isn't a sixth choice "f."
  Q("The figure above shows the graph of the function f. Which of the following statements are true?"),
  P("I. f is continuous at x = 2"), P("II. f is defined at x = 2"), P("III. the limit exists at x = 2"),
  P("(A) II only"), P("(B) III only"), P("(C) I and II only"), P("(D) II and III only"), P("(E) I, II, and III"),
  P("Part III: Free Response"),
  // 26: under a free-response heading, short lettered items are parts, not choices
  Q("Simplify each expression."),
  P("a) 2x+3x\tb) x(x+1)\tc) (x+1)^2\td) 4x/2x"),
  P("THE END"),
];

function assert(cond, msg) { if (!cond) { console.error("FAIL " + msg); process.exit(1); } console.log("  ok  " + msg); }

(async () => {
  const buf = await (await packDoc({ body, start: 19 })).arrayBuffer();
  const doc = await D.open(buf);
  const f = D.findItems(doc);
  const got = f.items.map((it) => `${it.num}:${it.mc ? "MC" + it.choices : "free"}`).join(" ");
  console.log("  " + got);
  assert(f.items.map((it) => it.num).join() === "19,20,21,22,23,24,25,26", "questions 19–26 found");
  const by = Object.fromEntries(f.items.map((it) => [it.num, it]));
  assert(by[19].mc && by[19].choices === 5, "19: a choice lettered by Word counts (5 choices), multiple choice despite instructions mentioning free response");
  assert(by[20].mc && by[20].choices === 5, "20: typed choices, multiple choice");
  assert(!by[21].mc && by[21].parts === 2, "21: lettered parts (“Express…”, “Find…”) make a free-response question");
  assert(!by[22].mc, "22: no choices, free response");
  assert(by[23].mc, "23: five choices after a free-response question: multiple choice");
  assert(!by[24].mc && by[24].parts === 2, "24: parts that ask questions: free response");
  assert(by[25].mc && by[25].choices === 5, "25: “…the function f. Which…” isn't a sixth choice: 5 choices (A–E)");
  assert(!by[26].mc, "26: under “Part III: Free Response”: free response");
  assert(D.guessSelection(f.items, 4).join() === "19,20,23,25", "the answer sheet gets 19, 20, 23 and 25");
  console.log("\nWord question-type detection passed");
})().catch((e) => { console.error(e); process.exit(1); });
