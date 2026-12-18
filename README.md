# MultiGrader

Build multiple-choice tests with the answer sheet built in, print a **named sheet
for every student**, and grade them with a phone or webcam.

No accounts, no server, no build step. It's a static web page, and everything is
stored in your browser on your device.

Click **MultiGrader** (or its icon) at the top left to go back to the Tests page.

## How it works

1. **Courses.** Create a course (e.g. *AB Calculus*) and add its roster. A
   course can have a **school year**: the dropdown starts blank and offers
   this year (2026–2027) and any year already in use, with **Add year…** at
   the bottom for another (e.g. 2027-2028). It's shown small and grey after
   the course name on the Tests page and in course lists; on the Courses page, courses are listed under
   year headings, newest first, A–Z within each year. **Archive year** (beside a year's heading)
   hides that year's courses from the course lists, keeping them under
   **Archived years** at the bottom of the list, where you can still open
   their rosters, and moves their tests to **Archived tests**. Results are
   kept and sheets still scan. **Restore** brings the courses back, with the
   tests archived along with them; a test you'd archived on its own stays
   archived. A year
   typed into a name ("AB Calculus 2026-27", "(2025–2026)", "SY 2026-27") is
   taken out of the name and used as the year, including in names saved
   before school years existed. It isn't printed on the sheets. A
   course taught to several groups can have **sections** (*D Block*,
   *E Block*, *Period 3*: any names), each with its own roster: **+ Add
   section** on the course. A section can be renamed, moved to another
   course (moving a one-section course's roster into another course merges
   the two, tests included) or deleted. You can paste a
   **screenshot** of the roster (Ctrl+V / ⌘V), drop an image file, or paste text:
   one student per line (`Last, First` or `First Last`), or rows copied from a
   spreadsheet or CSV export, with or without a header row. A form or grade in
   brackets, such as `(IV)` or `(11)`, or a Form/Grade/Year column, is saved as
   the student's optional **Form**. Other tags like "Advanced" or "AP", and
   numbering, emails and IDs, are dropped. You check and edit the names in a
   preview before they're added, and students already in the roster are skipped.
   Screenshots are read in the browser with the bundled Tesseract OCR engine
   (`vendor/tesseract`). Nothing is uploaded, but it can drop accents
   (Román → Roman), so check the preview.
2. **Build.** Create a test and choose its course (a test belongs to one
   course). For a course with sections, every section takes it unless you
   untick one, and a section added later takes it too. If you have it as a Word (`.docx`), LaTeX
   (`.tex`) or PDF file, upload it under **Upload your Word, LaTeX or PDF file
   here**:
   MultiGrader sets up the question format from its multiple-choice questions
   (see [Setting up from your test file](#setting-up-from-your-test-file)).
   Or list the sections yourself, for example *5 × True/False,
   4 × Always/Sometimes/Never, 16 × A–E*, with points per question. The answer
   sheet is generated from that format, so there's no separate sheet to set up
   and no library of old sheets. Enter the key by typing letters into each
   section's box (`TFFTF`, `CADBE`…) or by clicking bubbles. For more than one
   letter, shift-click or type:
   - `(AC)`: **either**. Bubbling A alone or C alone earns full credit.
   - `[AC]`: **all required**. The student must bubble exactly A and C; there's
     no partial credit.

   A tag on each multi-letter row switches between the two.

   Numbering starts at 1. **Question numbers** (under the sections) takes a
   first number, say 19, for a test that continues another part's numbering,
   or a list with gaps, such as `1-10, 15, 18`, when the multiple-choice
   questions are mixed with free-response ones (numbering goes on counting up
   after the last number listed). The answer sheet, key, versions, results
   and CSV all use these numbers. An uploaded file sets them from its
   answer-sheet questions, so the sheet's numbers match the file's (1–10, 15,
   18), including LaTeX that starts the count with `\setcounter{question}{18}`,
   `\setcounter{enumi}{18}` or `\begin{enumerate}[start=19]`. Any section can
   be removed, even the only one, to start the format over.

   To reuse a layout, **Copy the format of another test** (under the format;
   not shown once a test file is uploaded)
   copies its sections, points and number of versions; the key stays empty.
   **Duplicate** on the Tests page copies a whole test, key included. The
   Tests page lists tests under each course, A–Z (with a count), tests not yet
   assigned to a course first. **Archive** takes a test you're done with off
   the list (under **Archived tests** at the bottom, with **Restore**); its
   results stay and its sheets still scan.
3. **Print.** **⬇ Download PDF** gives one Letter-size page per sheet: one for
   each student with their name on it, plus optional blank sheets (the student
   writes a name, and you match it after scanning) and an answer-key sheet you
   can scan to double-check the key. Print the PDF at *Actual size*, or send it
   to your copy room. The PDF is made in the browser, with no upload.
4. **Scan.** In the test, open the **3 · Scan** tab. Use *Start camera* (webcam, or
   a phone's back camera) and hold up sheets one after another. Each sheet beeps
   when it's recorded, and a counter shows how many students are done. Or take photos
   with the phone's camera app and grade a whole stack with *Scan photos…*.
   Sheets can be scanned in any order, sideways or upside down, and mixed across
   tests: each sheet's code strip says which test and which student it is.
   A somewhat blurry picture (a moving hand, a camera refocusing, dim light) is
   still read, and a blurry frame in between doesn't restart the wait; any
   answer it isn't sure of is marked "to check".
5. **Results.** Scores, mean/median/high/low, who hasn't been scanned, and an
   item analysis: how often each answer was chosen, with low-scoring questions
   highlighted. Headers marked ⇅ sort when clicked (once ascending, again
   descending, a third time back to normal): **Student** (by last name) and
   **Score** in the student list, and **Q** and **Correct** in the item
   analysis. Click any
   response (an answer, "blank" or "multiple") to see which students gave it;
   click a name to open that student's sheet.
   - **See the question**: when the test has an uploaded file whose questions
     match the answer sheet, hover over a question number in the item analysis
     (or tap it, or tab to it) to see that question. A PDF shows a picture cut
     from its pages, graphs included; a Word file shows the text and its
     pictures; a LaTeX file shows the source text. PDFs uploaded before this
     feature show text until they're uploaded again.
   - **Section** buttons (when the students come from more than one section)
     show one section at a time: its scores, statistics and item analysis.
     Blank sheets not yet matched to a student are left out until you pick
     **All sections**.
   - **Review** shows the scanned sheet with every mark outlined. Click a
     letter to fix anything misread. For a question marked "to check", click
     **✓ Confirm** if the scanner read it correctly, or **Confirm all as
     read**. The "to check" count then goes away.
   - **manual entry** (a small link in the row of a student who hasn't been
     scanned), for a lost sheet: type the student's answers in order (e.g.
     `ABDC-A`, with `-` for a blank) or click the letters, and pick the
     version if the test has versions. The student then counts in the scores,
     statistics, item analysis and downloads; their row says "entered by
     hand", with **Edit** to change the answers. Closing it with nothing
     entered keeps nothing. If the student's printed sheet turns up and is
     scanned, the scan replaces the typed answers. Their graded copy is drawn
     (there's no scan to use).
   - Changing the key regrades everything.
   - **⬇ Graded copies of all bubble sheets (PDF)** makes one page per
     student to hand back instead of their marked-up sheet. It uses the
     student's own scanned sheet (their actual pencil marks), brightened to
     white paper, with a ring around each correct answer, ✓/✗, and their score.
     Only the header and answer area of the scan are shown, so fingers holding
     the sheet in the margins don't appear. Answers you corrected in Review
     are noted ("graded as F"). The corner squares and code strip are covered,
     so a copy can't be scanned (or altered and resubmitted). If a scan's image
     isn't on this device (it was scanned elsewhere), a clean drawn copy is used
     for that student instead.
   - The small **copy** link beside the **Score** header copies each student's raw score, one per line in
     alphabetical order by last name (a blank line for anyone not scanned),
     ready to paste into a spreadsheet column beside the same roster. It
     copies only the section shown.
   - **Download individual results (CSV/Excel)**: one row per student with
     their score and every answer. It opens in Excel (accented names included).
   - **Download item analysis (CSV/Excel)** and **Download item analysis (PDF)**: per
     question, the key, the percent correct and how many chose each answer,
     left blank or marked more than one. The PDF is a printable table with
     low-scoring questions shaded. Both follow the section (and version)
     shown, contain no student names, and are available with individual
     scores hidden.
   - **Delete all scans** (between Students and Item analysis) removes every scanned
     sheet of the test, after asking, e.g. after a practice run. The test,
     its key and the printed sheets stay, so the sheets can be scanned again.
   - **Hide individual scores**, for showing the page to the class (on a
     board or projector): hides the student list, every individual score,
     and the high and low, and stops responses from listing who chose them.
     The number scanned, mean, median and the full item analysis stay. It
     stays on (even after reloading the page) until you click
     **Show individual scores**.

### Setting up from your test file

On the Build tab, under Details, **Upload your Word, LaTeX or PDF file here**
takes your test (Version A) as `.docx`, `.tex` or `.pdf`:

- MultiGrader picks out the **multiple-choice questions** and leaves out
  free-response ones. It uses answer choices, question macros
  (`\TFQuestion`, `\MCQuestion`…) and headings such as "True or False",
  "Always, Sometimes, or Never", "Multiple choice", "Free response" or
  "Show all work". The list is shown as file numbers (for example
  `1–8, 16–22`), and you can change it.
- For a new test (no key yet), it **sets up the question format**: one bubble
  type per question from its choices (a–d → A–D, True/False, Always/Sometimes/
  Never), with questions of the same type grouped into a section. Lettered
  questions in the same part share the widest range, so a few four-choice
  questions among five-choice ones make one A–E section (a spare bubble does
  no harm). Choosing other questions updates the format while it's still the
  file's.
- You can still change the format by hand. The upload card then shows what the
  file suggests, with **Use the format from the file** to go back to it. A test
  that already has a key keeps its format when you upload; the file is matched
  to it instead.
- **Saying it exactly (LaTeX):** a comment line `% multigrader: …` before a
  question sets the bubbles for it and every question after it, until the
  next such line, overriding any guess. It's a comment, so the printed test
  doesn't change, and it stays in place when versions are shuffled.

  | Comment | Answer sheet |
  |---|---|
  | `% multigrader: A-C` (or `A-B` … `A-F`, `4 choices`) | lettered bubbles |
  | `% multigrader: T/F` | True / False |
  | `% multigrader: ASN` | Always / Sometimes / Never |
  | `% multigrader: Y/N` | Yes / No |
  | `% multigrader: custom ABCDEFZ` | other single-character choices (up to 8) |
  | `% multigrader: A-E, 2 points` | with points per question (any of the above) |
  | `% multigrader: free response` | not on the answer sheet (stays in place) |
- Where a file doesn't write out each question's choices (a LaTeX macro with
  the answer only), the letters listed in that part's instructions are used
  ("bubble (A) if…, (B) if…, or (C) if…" → A–C; "arrows labeled A–E" → A–E);
  failing that, enough letters for the answers, at least A–D. Parts separated
  by headings or instructions keep their own ranges.
- **PDF:** the text is read with the bundled pdf.js (`vendor/pdfjs`), one
  column at a time on two-column pages, without page headers and footers.
  Larger pictures count as lines of their own, so a screenshot question with
  its number inside is still found. A scanned PDF (no text) is read with the
  bundled text recognition, which is slower and less exact, so check the list.
  A question pasted in as a picture (a screenshot under a typed "1.)", with
  its choices inside the picture) has the pictures between its number and
  the next question read with text recognition too (a graph, and a strip of
  choices pasted under it), so its (A)–(E) are found, even when they label a
  row of tables or graphs; the upload card then says so.
  A PDF can't be reliably rearranged, so it sets up the format only: the
  **Versions** card is greyed out with a reminder to upload the Word or LaTeX
  file instead, and uploading a PDF to a test with versions sets it back to
  one (unless sheets were already printed in versions; those are kept, so
  they still scan). The text read from the PDF is kept on this device, so it
  isn't read again after reloading.
- **✕ Remove uploaded file** (beside the upload button) takes the file off the
  test and, after asking, clears the question format, answer key and version
  orders it set up, so you can start over. If answer sheets were already
  printed, only the file is removed: the format and key stay so those sheets
  still scan. (Uploading a different file also replaces the old one.)
- A letter with a period counts as a choice ("a. 5") only at the start of a
  line or on a line of choices, so "…the graph of the function f. Which…"
  doesn't add an F.

### Versions

Under **Build → Versions**, choose 2–6 versions (A–F). Version A uses the
question order you built. For each other version, type the Version A question
numbers in the order they appear on that version (for example `3 1 2 6 4 5`), or
click **Shuffle**. Each version's key is worked out automatically and shown so
you can check it against your printed test.

- Questions move only within their own section, so every version uses the
  same answer sheet. The sheet gets a **VERSION** bubble row at the top.
- Each sheet is graded with its version's key. Results, item analysis and the
  CSV use **Version A numbering**, so a question's statistics combine every
  version.
- If a student leaves the version blank (or bubbles two), the sheet is graded as
  the version that fits best and flagged. You can change the version in Review.
- The answer-key sheet option prints one key sheet per version.
- **(Optional) Keep these questions in the same position:** Version A question numbers listed here never move when
  shuffling, for example questions that share a figure.
- **Shuffle, Undo, Lock:** every Shuffle gives a new order, and **↶ Undo**
  goes back one step. When you're happy with a version, click **Lock order**.
  Downloading a version's reordered file locks its order automatically, so
  the file and the key it's graded with always match.
  Shuffle, "Same as A" and editing are then turned off for that version (you
  can still download its `.tex`). **Unlock…** asks for confirmation and warns
  you if scanned sheets already use that version.

#### Making the versions from your LaTeX file

Upload Version A under **Upload your Word, LaTeX or PDF file here** (Build tab; choose the file or drag it onto the box). MultiGrader finds the
questions: `\question` (also `\titledquestion` and `\bonusquestion`) inside
`questions` in the exam class, or `\item` in top-level numbered `enumerate`
lists, which may be spread over several lists. Click **Shuffle**, then
**⬇ Version B .tex** to get the reordered file. That version's answer key is
already set, and it's written as a comment at the top of the file.

- Answer choices, figures, `solution` blocks, same-line comments and anything
  else inside a question move with it. Everything between questions stays where
  it is: headings and instructions (`\fullwidth{…}`, `\uplevel{…}`,
  `\section{…}`), spacing (`\setlength…`), page breaks, comment-only lines, and
  environment boundaries such as `\begin{multicols}`.
- **Groups:** questions separated by a heading or instructions in the file form
  a group. Shuffle never moves a question out of its group, even when two parts
  share one MultiGrader section. For example, two A–C parts can be one section
  without being mixed. Page breaks and spacing (`\newpage`, `\vfill`,
  `\vspace`…) stay in place but don't make groups, so questions can move
  across pages.
- **Labels:** a `\label{…}` right after `\question` stays with the position, so
  "problems `\ref{first}` through `\ref{last}`" stays correct.
- **Answers in the file** (`\CorrectChoice`, or a question macro whose first
  argument is the answer, such as `\TFQuestion{F}{…}` or `\CAQuestion{A, C}{…}`)
  move with their questions. With `\printanswers` on, the reordered file
  prints the new version's key.
- "Version A" in the text, and `\newcommand{\version}{A}`, become the new
  version letter. Tip: define `\newcommand{\version}{A}` and put
  `Version \version` in your header.
- The number of questions found must match the test's format; the list of
  what was found is shown so you can check it. Answer choices aren't shuffled,
  only questions.
- The uploaded file is kept with the test on this device (not in backups), so
  you can come back later and download more versions. Comments, `verbatim`
  and `\verb` are ignored when looking for questions. Questions pulled in with
  `\input{…}` aren't seen, so upload a single combined file.

#### Making the versions from your Word file

The same upload takes a Word **.docx** file. MultiGrader finds the questions,
and for each version **⬇ Version B .docx** gives you a copy of your file with
the questions in that version's order. That version's key is set in
MultiGrader.

- **Pictures and equations** move with their question untouched: screenshots,
  MathType, the old Equation Editor, and Word's own equations. The file is
  rearranged, not converted, and everything else in it is kept as it was.
- **Questions** are found by Word's automatic numbering, or by numbers typed
  at the start of a line (`1.`, `2)`, `(3)`, `4` then a tab, `Question 5`,
  `Q6.`), starting from any number (a second part may start at 16). A
  repeated number such as "12. (continued)" stays part of question 12. If
  numbers are skipped and the question before ends with that many pictures on
  their own lines, those pictures are taken to be the missing questions
  (screenshots with their numbers inside them).
- **Which questions are on the answer sheet:** a test often has multiple-choice
  and written parts. MultiGrader guesses the multiple-choice questions from the
  answer choices and from headings such as "Essay section" or "Show all work",
  and shows them as file numbers (for example `1–8, 16–22`). A question with
  four or more lettered answer choices (typed, or from Word's automatic
  lettering) is multiple choice even if the instructions at the top mention
  free response; a short heading between questions ("Part III: Free
  Response") makes the questions after it written ones. Lettered parts that
  are tasks ("a) Find…", "b) Write…", or ones that ask a question) make a
  written question, not answer choices. Change the list if
  needed; the count must match the test. The other questions stay where they
  are. The answer sheet uses the file's numbers. If you've numbered it
  differently, the difference is shown (file 16 is Q9), with a button to
  number the sheet as in the file.
- **What stays in place:** page breaks, section breaks, headings ("Part
  Two…", lines in capitals, "End of test", "Check your work"), and the blank
  lines after each question, so each page keeps its spacing. Text boxes,
  tables of answer choices, lettered choice lists, tracked changes and
  comments move with their question. Questions never move across a
  heading or a written question.
- **Numbers:** automatic numbering renumbers itself, and typed numbers are
  rewritten, so every version reads 1, 2, 3… A number that is part of a
  picture can't be changed, so that question is kept in place when shuffling.
- "Version A" in the text or the header becomes the new version letter.
- **Check the page breaks** in Word before printing: a longer question can push
  a page over, which can leave a nearly empty page.
- Older `.doc` files must be saved as `.docx` first (**File → Save As → Word
  Document**); equations and pictures are kept. The file is read in the browser
  and kept with the test on this device.

- Results can be filtered by version.

### Question types

True/False, Always/Sometimes/Never, Yes/No, A–B through A–F, or any custom set of
up to 8 single-character choices. One sheet holds up to 108 questions (fewer when
questions have six choices).

### Things to know

- **Format lock.** Once sheets are printed, the bubble layout of that test is locked
  so printed sheets stay readable. (Points and the key can still change.) Choosing
  *Change format anyway* gives the test a new code, so old sheets are rejected
  instead of misread, and you reprint.
- **Flags.** The scanner flags questions it isn't sure about: two bubbles filled (unless the key requires several),
  a likely erasure, a very light mark, a smudged area, or a question left blank
  (skipped, or marked too lightly to read). Flagged questions are
  highlighted in Review and counted as "to check" in Results.
- **Camera access** needs the page to be served over `https` (GitHub Pages is fine)
  or from `localhost`. Opening `index.html` directly from disk works for
  everything except the live camera; *Scan photos…* still works.

## Data and privacy

Everything (rosters, tests, keys, results, and the scanned images used for review)
stays in this browser's storage on this device. Student data never leaves your
device. The site counts anonymous visits and feature use with
[GoatCounter](https://www.goatcounter.com) (no cookies; no names, scores, titles or
files, only events such as "sheet scanned").

To scan on a phone with tests made on a laptop, use **Import/export → Export backup**, send
the file to the phone (AirDrop, email, Drive), and **Import** it there. Do the
same in reverse to bring results back. Imports merge: newer edits win, and
nothing is deleted. By default a backup also includes the scanned sheet images
(about 0.1 MB per sheet), so Review and graded copies on the other device show
the real sheets. Untick **Include scanned sheet images** for a much smaller file.
Backups contain student names and scores (and, with images, their answer
sheets), so treat the file like a gradebook.

## How the scanner works

`js/scanner.js` is plain JavaScript with no libraries:

1. Finds the four QR-style corner squares (adaptive threshold → connected
   components → "ring with a solid centre" test), then refines their centres at
   full resolution.
2. Tries each of the four possible orientations, maps page millimetres to image
   pixels with a homography, and reads the 38-cell ID strip (test code, sheet
   code, CRC-8). A valid checksum gives the orientation and identifies the
   sheet.
3. Aligns each column, then each block of rows, against the printed bubble
   outlines. This handles paper that isn't perfectly flat. Because every
   bubble looks the same, the likeliest mistake is reading the whole grid one
   bubble to the left or right, so the alignment also checks that there's no
   outline just before the first and just after the last bubble of each row.
   It also compares the columns with each other. A block it can't place with
   confidence is flagged instead of guessed.
4. Measures how dark each bubble is compared with the paper right next to it
   (so shadows don't count as marks), then decides blank / answer / multiple and
   flags uncertain questions. A light mark that clearly stands out in its row
   is read as the answer, but still flagged "faint" to check.

The sheet layout lives in `js/layout.js` and is used by both the printer and the
scanner, so the two can't disagree.

## Development

```
index.html        app shell
styles.css
js/layout.js      sheet geometry, ID code, shapes for SVG and PDF
js/scanner.js     image → answers
js/store.js       localStorage / IndexedDB data, grading, backup merge
js/latex.js       find and reorder questions in a LaTeX file
js/docx.js        find and reorder questions in a Word .docx file (zip + XML, no libraries)
js/pdfread.js     read a test PDF into lines (bundled pdf.js; OCR for scans) for the question finder
js/remote.js      a phone as the laptop's camera (direct WebRTC link, paired with QR codes)
vendor/qr/        QR code maker (qrcode-generator, MIT) and reader (jsQR, Apache-2.0)
vendor/pdfjs/     PDF.js 3.11.174 (Apache-2.0), loaded only when a PDF is uploaded
js/pdf.js         answer sheets as a PDF (vector, built-in Helvetica, no libraries)
js/roster.js      pasted / recognized roster text → names (+ optional Form)
js/ocr.js         read a roster screenshot (bundled Tesseract, loaded on demand)
vendor/tesseract/ OCR engine + English model (Apache-2.0; see its README)
js/app.js         UI
tests/            synthetic scanner tests + end-to-end test (Playwright)
```

Run the tests (needs Node and Playwright):

```bash
node tests/run-scanner-tests.js   # 21 synthetic photos: tilt, rotation, curl, shadow, blur, blurry webcam…
node tests/run-stress-tests.js    # 60 random sheets × marking styles × photo conditions; no unflagged misreads
node tests/e2e.js                 # course → test → print → fill + photograph → scan → results
node tests/e2e-courses.js         # courses, sections, school years; old classes converted; archive tests and years
node tests/e2e-versions.js        # versions, either / all-required keys, missing version bubble
node tests/latex-test.js          # finding and reordering questions in .tex files
node tests/e2e-latex.js           # upload .tex → key from \CorrectChoice → shuffle → download
node tests/e2e-docx.js            # upload .docx → answer-sheet questions → shuffle → download
node tests/e2e-upload.js          # upload sets up the question format (Word, LaTeX, PDF, scanned PDF)
node tests/pdf-read-test.js       # 120 random test PDFs (one/two columns, parts, pictures) read back correctly
node tests/docx-stress-test.js    # 300 random Word tests × structures; shuffled files complete and correct
node tests/docx-detect-test.js    # which Word questions are multiple choice (instructions, Word lettering, parts)
node tests/pdf-test.js            # PDF download: page size, text, every page scans (needs poppler-utils)
node tests/roster-test.js         # roster text formats (CSV/spreadsheet/OCR lines, Form)
node tests/e2e-roster.js          # roster import: text, duplicates, screenshot via file and paste
node tests/camera-test.js         # live camera scanning with a fake webcam (needs ffmpeg)
node tests/phone-test.js          # phone as camera: pair two browsers, scan on one, graded on the other
node tests/midterm-sim.js         # dress rehearsal: 50 students, 50 questions, 4 versions, print → scan → results → backup
```

## Deploying

Pushing to `main` deploys to GitHub Pages via `.github/workflows/pages.yml`. If
Pages isn't enabled yet, turn it on under **Settings → Pages → Source: GitHub
Actions**.
