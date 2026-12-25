# Anatomy study

A study site for Honors Anatomy & Physiology: text cards, image identification, diagram labeling and image occlusion, with spaced repetition, cramming and mistake review. It is made of plain files. There is no server, account, API key, build step or library.

**Start with [guide.html](guide.html).** It covers putting the site on GitHub, the Chromebook, adding units, backups and updates. Double-click it on your computer, or open Help on the site.

| For more | Read |
|---|---|
| The JSON format of units and backups | [docs/CONTENT_SCHEMA.md](docs/CONTENT_SCHEMA.md) |
| The prompt that has Claude build a unit | [docs/UNIT_PROMPT.md](docs/UNIT_PROMPT.md) |
| When cards come back, what counts as missed | [docs/SCHEDULING.md](docs/SCHEDULING.md) |
| What the audit found, changed and tested, and what is still limited | [docs/AUDIT.md](docs/AUDIT.md) |

## What is where

| Folder | Whose | Contents |
|---|---|---|
| `content/` | Yours | Published units, and `units.txt`, the list of them |
| `index.html`, `js/`, `css/`, `fonts/`, `icons/`, `sw.js`, `app.webmanifest` | The site's | The application |
| `guide.html`, `docs/` | The site's | Instructions |
| `dev/` | The site's | Tests and tools. The site does not use this folder |

**When handing over a new version of the site, leave `content/` out of the ZIP file.** It belongs to the owner, and uploading it would replace the list of units.

## How it works

Content, progress and code are separate. Units are JSON files, either published in `content/` or imported into one browser. Progress is stored in the browser under a permanent key for each card, such as `unit-1:femur-parts#greater-trochanter`. Nothing that loads or imports a unit writes to the progress store, so updating content cannot erase progress. This depends on ids staying the same.

What a browser stores, in IndexedDB:

| Store | Contents |
|---|---|
| `progress` | One record per card: its schedule and mistake history |
| `cards` | Cards the student wrote |
| `corrections` | Moved pins and extra accepted answers, laid over units without changing them |
| `units`, `images` | Imported units, and their pictures one by one, read only when shown |
| `meta` | Settings, the unfinished card, session and diagram |

| File in `js/` | Job |
|---|---|
| `srs.js`, `progress.js`, `answers.js`, `paste.js` | Scheduling, mistake tracking, answer checking, notes to cards. Pure functions |
| `session.js` | Turns content into study items and runs a session. No storage or screen |
| `schema.js` | The unit format and its validation |
| `content.js` | Loads units, combines published and imported ones, applies corrections |
| `transfer.js` | Backup and unit files: reading, combining, replacing. Pure functions |
| `store.js` | IndexedDB, including upgrades from earlier versions |
| `state.js`, `app.js` | Shared lists; start-up, pages, keyboard, offline copy |
| `figure.js`, `exercises.js` | Pictures with pins and masks; the four exercise types |
| `views/` | One file per page |

Things worth knowing before changing something:

- **Three sources, always labeled.** *Course* is published, *Imported* was loaded in this browser, *My card* was written there. If a unit is both published and imported, the higher version is used.
- **Offline copy.** `sw.js` asks the network first and falls back to a saved copy after three seconds. It never stores progress. The first lines of the file say how to switch it off.
- **Database changes** need a higher `DB_VERSION` and a new step in `upgrade()` in `store.js`. Never edit an old step.
- **A new exercise type** needs an entry in `exercises.js`, an item in `buildItems()` in `session.js`, and validation in `schema.js`.
- **Each release:** change `SITE_VERSION` in `state.js`, which is shown at the bottom of Units & backup.

## Working on it

The site needs nothing installed. To preview it, run one of these in this folder and open http://localhost:8000:

```
python3 -m http.server 8000
node dev/serve.mjs
```

The tests need Node 22.7 or later:

```
cd dev
npm install
npx playwright install chromium
npm test               # logic, a second
npm run test:browser   # the real site in Chromium, about two minutes
node unit-tool.mjs check ../content/units/demo
```

The typeface is Atkinson Hyperlegible Next, which keeps similar letters distinct. It is included under the SIL Open Font License (`fonts/OFL-LICENSE.txt`).
