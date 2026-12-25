# Audit of 24 December 2026

The first version was used the way a student would use it, in a window the size of a school Chromebook's (1366 × 600 pixels after tabs, address bar and shelf). Every problem below was reproduced there before anything was changed, unless marked *review*, which means it was found by reading the code or during testing. All of them are fixed, and each has a test.

## Problems that could lose work

| Found in the first version | Now |
|---|---|
| Restoring a backup with "Replace" deleted all imported units if the backup had been saved without them | A restore never removes a unit. Before replacing, a backup of the device is saved |
| The Data page advised regular backups, but nothing ever reminded you. A wiped or swapped Chromebook would have lost the year | Offered at the end of a session after the first real work, then about weekly. Enter saves it. It is a small file (1.3 MB after a full simulated year) |
| After a wipe, unit files had to be imported one at a time, and nothing said that a backup should come first | An empty device offers **Restore a backup**. Backup and unit files can be chosen together |
| A half-written card, typed labels and the place in a cram were lost when Chrome closed a background tab, on Escape, or after a two-finger swipe back | All three are kept |
| Typing "ulna" without clicking the answer box undid the last rating, because U meant undo | Letters go into the answer box. Undo is Alt+U, or Ctrl+Z in an empty box |
| Pressing Enter twice on a wrong answer rated it before the correction could be read. Double-tapping a rating typed a digit into the next answer | Accidental repeats are ignored |
| Enter on "Delete this card?" deleted it | Enter chooses Cancel there |
| Ctrl+Enter pressed twice saved a card twice | Saved once |
| If the browser dropped its database connection, ratings failed (*review*) | It reconnects and saves |
| Safari erases a site's data after seven days of browsing without a visit (*review*) | The site says so in Safari, and the guide recommends Chrome |

## Problems in daily use

| Found | Now |
|---|---|
| Diagrams were 300 × 360 pixels and could not be enlarged | 353 × 424, or 427 × 512 when the site is installed as an app. **Enlarge picture** (Alt+Z) doubles that or more and follows the label you are on |
| A diagram that came back in the same session asked for every label again | Only the labels that were still wrong |
| Enter on the last label checked the diagram even if you had skipped one to come back to it | Enter goes to the skipped label first |
| Unticked topics and filters hid due cards without a word | "9 more cards are due outside your selection", with a button to include them |
| A page left open overnight still said nothing was due | It updates by itself, and reloads after a few hours to pick up new units |
| After the daily new cards, it said "Nothing is due" although more were waiting | "Done for today", what comes back when, and **Learn 10 more** |
| Studying one unit meant clearing everything, then ticking it | **Only**, next to each unit and topic. Enter then starts |
| Units were listed 1, 10, 2, and always unfolded | Number order. With more than three units they start folded, and your choice is remembered |
| Writing a card to be typed meant entering the answer twice. Save left the page, and a reload forgot the unit, topic and category | One tick mark. Save stays, ready for the next card, and everything is remembered |
| Making many cards took one form per card | **Many from notes** turns pasted lines into cards, with a preview |
| New cards you wrote waited until every course card had been introduced, which could take days | They come first in their topic |
| A typo noticed while studying meant leaving the session | **Edit** on the card, then back to the same place |
| "The A band" did not match "A band". Neither did an answer with an explanation in parentheses, "&" for "and", or a missing hyphen | They match |
| If your teacher's term was not in the unit, it was marked wrong every time | **Always accept** |
| Labels left visible in image occlusion gave away the next cards | Units cover all labels unless they ask otherwise |
| A missed label that an update removed kept its diagram on the missed list forever (*review*) | It is ignored |
| Clicking a tab while the site was loading showed empty lists (*review*) | Nothing is drawn until your data is there |

## Problems in running the site

| Found | Now |
|---|---|
| One extra comma in the list of units made every published unit vanish, with the message "Nothing to study yet" | The list is a plain text file, `content/units.txt`, that tolerates commas, quotes and blank lines |
| A dropped connection showed the same message, as if everything were gone | It says that the units did not load, that progress is safe, and offers to try again |
| Publishing a unit meant editing a JSON list, and the file you imported could not be published as it was | One line of plain text. The same file works in both places, though a folder is better for a published unit with many pictures (see below) |
| A misplaced pin meant reading off coordinates, editing JSON and importing again | Drag it. The correction survives updates and is included when you export the unit |
| The site did not open without a connection | It does, after one visit. On a dead connection it opens after three seconds |
| After an update, browsers could keep old files for ten minutes. If one file was missing, the page said "Loading" forever | Updates appear on the next visit after publishing, and a failed start explains itself |
| A year of imported pictures was read into memory at every start, and again in every open tab for every rating | Pictures are read when shown. Opening went from 825 to 440 ms, memory from 312 to 134 MB (240 pictures, processor slowed four times) |

## Is the architecture more complicated than it needs to be?

**The core was sound and is unchanged:** plain files, no build step, no library, content separate from progress, one module per job. None of the modules could be merged without mixing two jobs.

**The parts around it were too complicated, and were simplified:**

- The unit format was described three times: in a document, in a JSON Schema file and in the checking code. The schema file and the library that tested it are gone. A test checks the document's examples against the code.
- Tests, tools and their settings moved from the top level into `dev/`. `content/` is the only folder you edit.
- Two documents on deployment and testing became one guide for you and this report.

**The application has more code than before:** about 2,960 lines instead of 2,050. That pays for the offline copy, corrections, cards from notes, kept drafts and safer storage. I judged this worth it because it removes steps you would repeat all year, but it is a real cost to whoever changes the code.

**Changed on purpose, in case you look for them:** "Save and add another" is now simply Save. Clicking a diagram to read coordinates became **Move pins**. The category and exercise filters are under **Filters**. The Data page is called **Units & backup**.

**Single file or folder?** Importing one file is easiest, and the browser stores its pictures separately. A *published* single file, however, has to be read completely each time the site opens. Twelve published units with 20 pictures each opened in 2.5 seconds and took 610 MB as single files, but 0.5 seconds and 136 MB as folders. So the guide and the unit prompt use a file for importing and a folder for publishing. The site still accepts a published single file, which is fine for small units.

**Considered and left out:**

- *Syncing devices by itself* needs accounts and a server.
- *Writing backups straight into Google Drive* works only in Chrome, asks for permission again and again, and schools can switch it off. It could not be tested here either.
- *Finding published units without a list* would mean asking GitHub, which limits requests per school network.
- *A newer scheduling method, statistics, streaks:* more to maintain, without a clear gain for passing a course.

## Where to look hardest

If you review this version, start with what it added: `sw.js` (offline copy), `paste.js` (cards from notes), corrections in `content.js`, and the import and backup flow in `views/data.js`. After all tests passed, I read every file once more and still found five mistakes, all in these new parts:

- A unit published as a single file disappeared when the site was opened without a connection.
- "Replace this device" would have gone ahead even if its safety backup could not be made.
- Indented bullets in pasted notes ended up in the question.
- After undoing a mistaken Again, the card was still offered for practice at the end.
- After leaving a session with a swipe back, editing another card led back into it.

They are fixed, and each now has a test that fails without the fix.

## Tests

Run with Node 22.24 and Chromium 159 from a clean unpacked copy of the ZIP file. **All 158 passed.**

- **Logic (98 tests):** scheduling, answers, sessions, unit format, corrections, backups, notes. They also check that the folder can be uploaded to GitHub, that every file it refers to exists, and that this site's guide uses the same button names as the site.
- **Browser (60 tests):** the real site, served as GitHub Pages serves it, with its ten-minute cache. Any page error or request to another server fails the test.
- **Complete workflows**, among the browser tests: the first week at school, including a closed lid and a bus ride without a connection; a wiped Chromebook; two devices taking turns; the night before a test; a unit updated mid-year; a site update; the upgrade from the first version; dead Wi-Fi and a blocked-site page; a year with 12 units and 240 pictures.
- **A careless student:** hundreds of random clicks, keys, reloads and swipes, checking that nothing crashes, sticks or damages a record. 3,200 actions were run before release; 750 are part of the suite.

All 81 checks of the first version are still included, eight of them extended. To make sure the tests notice mistakes, a copy of the site was broken on purpose in 28 ways, such as shifting pins by one percent or letting an old backup overwrite new work. In an earlier round two breaks went unnoticed, so those tests were tightened. Now the matching test fails for all 28.

The upgrade was also tried for real: the first version was used in a browser, this version was published over it, and all progress and cards were identical afterwards.

## What is still limited

**Not tested, because it was not possible here:**

- A physical Chromebook, and what your school allows on it. Steps 1 and 3 of the guide check the two things that matter: whether `github.io` opens, and whether data survives signing out.
- A live GitHub Pages site. Its address layout and caching were imitated.
- Safari and Firefox.
- Real class figures. The demo pictures are simple drawings.

**By design:**

- Progress lives in one browser. Moving it takes a file, and two devices do not sync. When the same card was studied on both, the later result counts, by each device's own clock.
- Published units are public. Private ones have to be imported on each device.
- The site cannot tell whether a backup really arrived in your downloads.
- Clearing "Cookies and other site data" erases everything on that device.
- Typed answers are compared as whole phrases. For "name all four", flip the card and grade yourself.
- Card text is plain, without bold, tables or formulas.
- Corrections to a unit stay on the device where you made them, until you export the unit or restore a backup elsewhere.
- Reloading in the middle of a session clears the undo history.

No open bugs are known.
