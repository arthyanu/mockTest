# Placement Mock Test Portal
**Kamaraj College of Engineering & Technology, Virudhunagar**
© Dr. R. Arthy, Associate Professor, Department of Information Technology

Students log in and take timed, full-screen MCQ mock tests. Faculty log in to schedule tests and see results and analysis.
The **website** runs on GitHub Pages (free). All **data** (students, faculty, questions, tests, results) is kept in one **Google Sheet**.

```
Browser ──► GitHub Pages site ──► Google Apps Script (Code.gs) ──► Google Sheet
```

Correct answers stay in the Google Sheet. They are never sent to the student's browser, and they are never shown to students, during or after the test.

---

## 1. One-time setup (about 15 minutes)

### Step 1: Google Sheet and backend
1. Create a new Google Sheet, for example **"KCET Mock Test DB"**.
2. Open **Extensions → Apps Script**. Delete the existing code, paste in the whole of `apps-script/Code.gs`, and click **Save**.
3. Select **`setup`** in the function dropdown, click **Run**, and allow the permissions it asks for.
   This creates 7 tabs (Students, Faculty, Questions, Tests, Attempts, Results, Answers) and loads:
   - the **100-question sample bank** (C Programming 5, OOPS 10, Find the Output 10, Code Debugging 10, Data Structures 25, Normalization 10, SQL 20, Operating Systems 10)
   - 3 sample students, 1 faculty account and 1 sample test
4. Click **Deploy → New deployment**, click ⚙️ and choose **Web app**, then set:
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Click **Deploy** and copy the **Web app URL** (it ends in `/exec`).

### Step 2: Connect the website
Open `config.js` and paste the URL:
```js
API_URL: "https://script.google.com/macros/s/AKfy..../exec",
```

### Step 3: Publish on GitHub Pages
1. Create a GitHub repository, for example `kcet-mock-test`.
2. Upload `index.html`, `styles.css`, `app.js`, `config.js` and the `assets` folder (with `logo.png`).
3. Go to **Settings → Pages**, under Source pick **Deploy from a branch**, choose `main` and `/ (root)`, then **Save**.
4. After 1–2 minutes the site is live at `https://<your-username>.github.io/kcet-mock-test/`.

**Sample logins:**
| Role | ID | Password |
|---|---|---|
| Faculty | `FAC001` | `arthy@123` |
| Student | `22IT001` | `asha@123` |

⚠️ **Change the faculty password** in the Faculty tab before you share the site.

---

## 2. Before a test (in the Google Sheet)

### Students tab
| RollNo | Name | Password | Batch | Active |
|---|---|---|---|---|
| 22IT001 | Asha Kumar | asha@123 | IT-A | Yes |

You can paste the full student list from Excel. **Batch** decides which tests a student can see. Set **Active** to `No` to block a student.

### Faculty tab
| FacultyID | Name | Password | Active |
|---|---|---|---|

Add one row for each faculty member who needs to schedule tests or see results.

### Questions tab (question bank)
| QID | Bank | Topic | Difficulty | Question | OptionA–D | Answer | Marks | Explanation |
|---|---|---|---|---|---|---|---|---|
| DS26 | Mock1 | Data Structures | Medium | … | … | `B` | 1 | (faculty only) |

- **QID** must be unique across the whole sheet.
- **Bank** groups questions into sets (e.g. `Mock1`, `Mock2`). Each test uses one bank, or all banks.
- **Topic** is the section name. Spell it the same way every time.
- **Difficulty** is `Easy`, `Medium` or `Difficult`. A blank cell counts as Medium.
- **Answer** is the letter A, B, C or D.
- **Code in a question:** write the question line, press **Ctrl+Enter twice** to leave a blank line, then type the code. Everything after the blank line is shown in a code box.

---

## 3. Faculty portal (on the website)

Log in with the **Faculty** tab.

**Schedule new test**
- Title, start and end date & time (India time), and duration
- Batches allowed (tick none to allow all students)
- **Question paper table:** for each section, how many **Easy / Medium / Difficult** questions to include, or how many at **Any level**. It starts filled with the whole bank (100 questions). If you ask for fewer questions than the bank has, each student gets a different random set.
- Negative marking, pass mark %, auto-submit after N violations, shuffle order, and whether students see their score (answers are never shown)
- **Duplicate** copies a test so you can reschedule it for another batch.

**Results & analysis** (Results button)
- Eligible / submitted / in-progress / absent counts, average, highest, lowest, pass rate and average time
- Score distribution chart
- Section-wise and difficulty-wise accuracy
- Top performers
- Question-wise analysis: % correct and how many chose each option, which shows the most confusing questions
- Student table with rank, section-wise scores, time taken, violations and pass/fail, with search and filters
- **Export to Excel (CSV)** and **Print**

The raw data is also in the Google Sheet (**Results** and **Answers** tabs) if you want pivot tables.

---

## 4. What students experience
1. Log in and see their scheduled tests (Upcoming / Open / Submitted / Closed).
2. Read the instructions and click **Start test in full screen**. The browser switches to full screen.
3. Sections appear as tabs, with a question palette, mark for review and a countdown timer.
4. **Leaving full screen or switching tabs/windows** blocks the test until they return to full screen, and it is recorded as a violation. If you set a limit, the test is submitted automatically when the limit is reached.
5. Copy, paste and right-click are disabled.
6. Refreshing or losing the connection does not lose answers. The timer keeps running and they can resume.
7. The test is submitted automatically when time runs out or the end time passes.
8. After submitting they see only a confirmation, or their score if you enabled that. They never see the correct answers.

---

## Good to know
- **After editing `Code.gs`**, go to Deploy → Manage deployments → ✏️ → Version: **New version** → Deploy. The URL stays the same.
- **Letting a student retake a test:** delete their rows for that TestID in **Results**, **Answers** and **Attempts**.
- **Full screen** works in Chrome, Edge and Firefox on laptops/desktops and on Android Chrome. iPhones don't support full-screen web pages, so on an iPhone only tab switching is recorded. Labs with desktop browsers are best.
- **Capacity:** a free Google account comfortably handles about 30 students clicking Start or Submit at the same second. For a 100+ student lab, start batches a minute or two apart. While students are answering, the site doesn't contact the server.
- **Font:** the site uses **Bookman Old Style**, which is installed on Windows. On other devices it falls back to the closest similar serif font. Code snippets use a monospace font so they're easy to read.
- Passwords are stored as plain text in the sheet, so share the sheet only with faculty.
