// Whole stretches of a school year, done the way a student would do them.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import {
  ROOT, START, stop, site, device, visit, home, headline, topic, unit, only, settle, unitFile, asFile, importFiles, importUnit,
  saved, backup, writeCard, showAnswer, rate, study, db, schedules, setting, travel, saveTemp,
} from './helpers.mjs';

after(stop);

const everything = async (page) => Object.fromEntries(await Promise.all(['progress', 'cards', 'corrections'].map(async (s) => [s, await db(page, s)])));

/**
 * Wait until the site has saved its offline copy. With the pretend clock the browser keeps no
 * performance records, which the first visit relies on, so a second visit fills the copy instead.
 */
async function offlineReady(page, { visits = 2 } = {}) {
  const check = () => page.evaluate(async () => {
    if (!navigator.serviceWorker.controller) return 'no worker';
    const have = (await (await caches.open('anatomy-study-files')).keys()).map((r) => r.url);
    const missing = ['/anatomy-study/', '/js/app.js', '/js/paste.js', '/css/style.css', '/content/units.txt', '/guide.html', '/images/leaf-labeled.svg']
      .filter((end) => !have.some((u) => u.endsWith(end)));
    return missing.length ? `missing ${missing.join(' ')}` : 'ready';
  });
  const until = async (done) => {
    let state;
    for (let i = 0; i < 100 && !done(state = await check()); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(done(state), state);
  };
  await until((state) => state !== 'no worker');
  if (visits > 1) { await page.reload(); await page.waitForSelector('.band, .page, .session'); }
  await until((state) => state === 'ready');
}

test('the first week at school', async (t) => {
  // Tuesday evening at home: add the unit, turn the notes into cards, do a first review.
  const page = await device(t);
  await importUnit(page, unitFile('unit-1', 'Unit 1: Body organization'));
  await visit(page, 'cards/new', '.card-form');
  await page.locator('select').nth(0).selectOption('unit-1');
  await page.getByRole('button', { name: 'Many from notes' }).click();
  await page.getByLabel('I will type the answer').check();
  await page.getByLabel('Your notes').fill('Closer to the trunk = Proximal\nFarther from the trunk = Distal\nToward the midline = Medial\nAway from the midline = Lateral');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.recent');
  await home(page);
  await page.getByRole('button', { name: 'Study only Unit 1: Body organization' }).click();
  assert.match(await headline(page), /18 cards to review All new\. From 2 of 4 topics\./);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.stage input');
  assert.match(await page.locator('.stage').innerText(), /Closer to the trunk/, 'own cards first');
  await page.keyboard.type('proximal');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.answer-form.correct');
  await page.keyboard.press('Enter'); // accept Good
  await page.waitForFunction(() => document.querySelector('.stage').innerText.includes('Farther'));
  await study(page, 3, 5);

  // Wednesday, between classes: the lid was closed mid-card, and Chrome threw the tab away.
  await travel(page, 2026, 8, 2, 10, 5);
  await page.goto(site.url);
  await page.waitForSelector('.band');
  const [due, fresh] = (await page.locator('.unit').nth(1).locator('.unit-head .count b').allInnerTexts()).map(Number);
  assert.equal(due, 6, 'the cards left in their learning steps are waiting');
  assert.equal(fresh, 12);
  await page.keyboard.press('Enter');
  await study(page, 3, 4);
  await page.reload(); // the bell, and the tab is gone again
  await page.waitForSelector('.stage');
  await study(page, 3);
  assert.match(await page.locator('.summary').innerText(), /Session finished/);
  assert.equal((await schedules(page)).length, 18);

  // The reminder appears because nothing is backed up yet. One Enter saves it, one more goes home.
  const first = await saved(page, () => page.keyboard.press('Enter'));
  assert.equal(JSON.parse(first.text).progress.length, 18);
  await page.waitForFunction(() => document.activeElement.textContent === 'Back to units');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.band');
  assert.match(await headline(page), /All caught up 18 cards come back tomorrow\./);

  // Thursday on the bus, no connection.
  await offlineReady(page);
  site.online = false;
  t.after(() => { site.online = true; });
  await travel(page, 2026, 8, 3, 7, 40);
  await page.goto(site.url);
  await page.waitForSelector('.band');
  assert.match(await headline(page), /18 cards to review All due now\./);
  await page.keyboard.press('Enter');
  await study(page, 3, 10);
  await writeCard(page, { front: 'Written on the bus', back: 'Saved anyway' });
  site.online = true;

  // Friday: everything done on the bus is there.
  await travel(page, 2026, 8, 4, 10, 5);
  await page.goto(site.url);
  await page.waitForSelector('.band');
  assert.match(await headline(page), /9 cards to review 8 due and 1 new\./);
  assert.equal(await page.getByText('since your last backup').count(), 0, 'no nagging two days after a backup');
});

test('the Chromebook is wiped: two files bring everything back', async (t) => {
  const page = await device(t);
  const unit1 = unitFile('unit-1', 'Unit 1');
  await importUnit(page, unit1);
  await writeCard(page, { unit: 'Unit 2', topic: 'Cells', front: 'Own card', back: 'Own answer' });
  await home(page);
  await page.keyboard.press('Enter');
  await study(page, 3, 12);
  await study(page, 1, 3);
  await visit(page, 'cards', '.card-list');
  const row = page.locator('details[data-id="unit-1:flower-parts"]');
  await row.locator('summary').click();
  await row.getByRole('button', { name: 'Move pins' }).click();
  await row.locator('[data-spot="style"]').focus();
  await page.keyboard.press('ArrowLeft');
  await row.getByRole('button', { name: 'Done moving' }).click();
  const before = await everything(page);
  const file = await backup(page);
  assert.ok(file.text.length < 100_000, 'a backup is small');
  await home(page);
  const shown = await page.locator('main').innerText();

  // A new or cleared device offers to restore before anything is studied.
  const wiped = await device(t);
  const [chooser] = await Promise.all([wiped.waitForEvent('filechooser'), wiped.getByRole('button', { name: 'Restore a backup' }).click()]);
  await chooser.setFiles([asFile(file.name, file.text)]);
  const box = wiped.locator('dialog[open]');
  await box.waitFor();
  assert.match(await box.innerText(), /progress on 15 cards, 1 card you wrote[\s\S]*It also has progress for Unit 1\. Import that unit too/);
  await box.getByRole('button', { name: 'Restore' }).click();
  await visit(wiped, 'data', '.unit-list'); // moving on at once must not leave an old page on screen
  await wiped.getByText('Progress is kept for').waitFor();
  assert.match(await wiped.locator('main').innerText(), /Progress is kept for 1 unit not on this device: unit-1 \(4 cards\)/);
  await importFiles(wiped, [asFile(file.name, file.text), asFile('unit-1.json', unit1)], 'Combine with this device');
  await wiped.waitForFunction(() => document.querySelector('#toast').textContent.includes('1 unit imported'));
  assert.deepEqual(await everything(wiped), before);
  await home(wiped);
  assert.equal(await wiped.locator('main').innerText(), shown, 'the study page looks the same, without asking for a backup of what was just restored');
});

test('two devices, taking turns', async (t) => {
  const chromebook = await device(t), mac = await device(t, { viewport: { width: 1440, height: 800 } });
  const carry = async (from, to) => {
    const { name, text } = await backup(from);
    await importFiles(to, [asFile(name, text)], /^(Restore|Combine with this device)$/);
    await to.waitForSelector('#toast.on');
  };
  await chromebook.keyboard.press('Enter');
  await study(chromebook, 4);
  await carry(chromebook, mac);
  for (const d of [chromebook, mac]) { await travel(d, 2026, 8, 5, 19); await d.goto(site.url); await d.waitForSelector('.band'); }
  await writeCard(mac, { front: 'Written on the Mac', back: 'Yes' });
  await home(mac);
  await mac.keyboard.press('Enter');
  await study(mac, 3);
  await carry(mac, chromebook);
  assert.deepEqual(await everything(chromebook), await everything(mac));
  await home(chromebook);
  assert.match(await headline(chromebook), /All caught up/);
});

test('the night before a test: one unit only, cram, then the mistakes', async (t) => {
  const page = await device(t);
  await importFiles(page, [asFile('1.json', unitFile('unit-1', 'Unit 1')), asFile('2.json', unitFile('unit-2', 'Unit 2'))], 'Import units');
  await home(page);
  await page.getByRole('button', { name: 'Study only Unit 2' }).click();
  await only(page, 'Text', 'Image identification', 'Image occlusion');
  await page.locator('h1').click();
  await page.keyboard.press('c');
  await page.waitForSelector('.session');
  assert.equal(await page.locator('.left').innerText(), '12 left');
  await study(page, 1, 3);  // three misses come back within the same cram
  await study(page, 3);
  assert.equal((await schedules(page)).filter(Boolean).length, 0, 'cramming does not schedule anything');
  const missed = Number((await page.getByRole('button', { name: /^Practice the/ }).innerText()).match(/\d+/)[0]);
  assert.equal(missed, 3);
  await page.getByRole('button', { name: /^Practice the/ }).click();
  assert.equal(await page.locator('.left').innerText(), `${missed} left`);
  await study(page, 3);
  await home(page);
  assert.equal(await page.locator('#mode-missed .mode-n').innerText(), '0', 'right in a later session clears them');
  assert.match(await headline(page), /12 cards to review All new\. From 2 of 6 topics\./, 'the planned reviews are still there');
});

test('a unit is updated in the middle of the year', async (t) => {
  const page = await device(t);
  await importUnit(page, unitFile('unit-1', 'Unit 1'));
  await writeCard(page, { front: 'My card in Unit 1', back: 'x' });
  await visit(page, 'cards/new', '.card-form');
  await page.locator('select').nth(0).selectOption('unit-1');
  await page.getByLabel('Question').fill('Mine');
  await page.getByLabel('Answer', { exact: true }).fill('Too');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.recent li:nth-child(2)');
  await home(page);
  await page.getByRole('button', { name: 'Study only Unit 1' }).click();
  await page.click('#mode-cram');
  await study(page, 3, 5);
  await page.keyboard.press('Escape');
  await page.click('text=Back to units');
  await page.click('#mode-review');
  await study(page, 4);
  const before = await everything(page);

  // Version 2 fixes an answer, moves a pin, adds a label and drops a card that is still in the unfinished cram.
  const v2 = unitFile('unit-1', 'Unit 1', 2, (u) => {
    u.cards = u.cards.filter((c) => c.id !== 'img-sepal');
    u.cards[0].back = 'The anther, at the tip of the stamen';
    u.diagrams[0].hotspots.push({ id: 'ovule', answers: ['Ovule', 'Ovules'], target: { x: 0.52, y: 0.63 } });
  });
  await importUnit(page, v2);
  assert.deepEqual(await everything(page), before);
  await home(page);
  assert.match(await headline(page), /All caught up|come back/);
  await page.click('#mode-cram');
  await page.waitForSelector('.session');
  await study(page, 3);
  await visit(page, 'cards', '.card-list');
  await page.getByLabel('Search').fill('tip of the stamen');
  assert.match(await page.locator('.card-list').innerText(), /Which part of a flower produces pollen/);
  await page.getByLabel('Search').fill('');
  assert.equal(await page.locator('.badge.local').count(), 2, 'own cards stay where they were');
});

test('the site is updated: the next visit has the new version, and nothing is lost', async (t) => {
  t.after(() => site.changed.clear());
  const page = await device(t);
  await writeCard(page, { front: 'Mine', back: 'Kept' });
  await home(page);
  await page.keyboard.press('Enter');
  await study(page, 3, 3);
  await page.reload();
  await offlineReady(page);
  const before = await everything(page);

  // Published a minute later, well inside the ten minutes in which browsers reuse old files.
  site.changed.set('js/state.js', readFileSync(`${ROOT}/js/state.js`, 'utf8').replace(/SITE_VERSION = '[^']*'/, "SITE_VERSION = '99'"));
  site.changed.set('content/units.txt', 'demo\nunit-1\n');
  site.changed.set('content/units/unit-1.json', JSON.stringify(unitFile('unit-1', 'Unit 1')));
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('.unit h2:text("Unit 1")');
  await visit(page, 'data', '.unit-list');
  assert.match(await page.locator('main').innerText(), /Site version 99/);
  assert.deepEqual(await everything(page), before);

  // Offline afterwards, it is the new version that opens.
  await offlineReady(page);
  site.online = false;
  t.after(() => { site.online = true; });
  await page.goto('about:blank');
  await page.goto(`${site.url}#/data`);
  await page.waitForSelector('.unit-list');
  assert.match(await page.locator('main').innerText(), /Site version 99/);
  await home(page);
  assert.deepEqual(await page.locator('.unit h2').allInnerTexts(), ['Demo unit: plant anatomy', 'Unit 1'], 'so does the new unit');
  assert.equal(await page.locator('#notice').innerText(), '');
  site.online = true;
});

test('a tab that was left open for a day picks up a new unit by itself', async (t) => {
  t.after(() => site.changed.clear());
  const page = await device(t);
  await offlineReady(page);
  site.changed.set('content/units.txt', 'demo\nunit-1.json\n');
  site.changed.set('content/units/unit-1.json', JSON.stringify(unitFile('unit-1', 'Unit 1')));
  await travel(page, 2026, 8, 2, 8);
  await page.clock.runFor(61_000);
  await page.waitForSelector('.unit h2:text("Unit 1")');
});

test('the first version of the site is upgraded in place, imported pictures and all', async (t) => {
  // Exactly what version 1 stored: a unit with its pictures inside, progress, a card, a setting.
  const old = unitFile('unit-1', 'Unit 1');
  const sched = { state: 'review', step: 0, due: new Date(2026, 8, 1, 4).getTime(), interval: 8, ease: 2.5, reps: 4, lapses: 0, introduced: 1, lastReview: 1, updatedAt: 1 };
  const progress = [{ key: 'unit-1:img-stamen', sched, stats: { seen: 4, again: 1, recent: ['again', 'good'], missed: 5, spots: {}, updatedAt: 1 } },
    { key: 'unit-1:flower-parts', sched, stats: { seen: 1, again: 0, recent: ['hard'], missed: null, spots: { ovary: 5 }, updatedAt: 1 } }];
  const card = { id: 'local:1', unitId: 'unit-1', unitTitle: 'Unit 1', topicId: 'flower', topicTitle: 'Flower structure', category: 'Function', front: 'Old card', back: 'Old answer', answers: [], createdAt: 1, updatedAt: 1 };
  const page = await device(t, { open: false });
  await page.goto(`${site.url}README.md`);
  await page.evaluate(([u, p, c]) => new Promise((resolve, reject) => {
    const open = indexedDB.open('anatomy-study', 1);
    open.onupgradeneeded = () => { for (const [n, k] of [['progress', 'key'], ['cards', 'id'], ['units', 'id'], ['meta', 'key']]) open.result.createObjectStore(n, { keyPath: k }); };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction(['progress', 'cards', 'units', 'meta'], 'readwrite');
      p.forEach((x) => tx.objectStore('progress').put(x));
      tx.objectStore('cards').put(c);
      tx.objectStore('units').put({ id: 'unit-1', data: u });
      tx.objectStore('meta').put({ key: 'newPerDay', value: 5 });
      tx.oncomplete = () => { open.result.close(); resolve(); };
    };
  }), [old, progress, card]);

  await page.goto(site.url);
  await page.waitForSelector('.band');
  assert.deepEqual(await db(page, 'progress'), progress.sort((a, b) => (a.key < b.key ? -1 : 1)));
  assert.deepEqual(await db(page, 'cards'), [card]);
  assert.equal(await setting(page, 'newPerDay'), 5);
  assert.equal((await db(page, 'units'))[0].data.images, undefined);
  assert.deepEqual((await db(page, 'images')).map((i) => [i.id, i.uri === old.images[i.id.slice('unit-1/'.length)]]), Object.keys(old.images).sort().map((n) => [`unit-1/${n}`, true]));
  assert.match(await headline(page), /7 cards to review 2 due and 5 new\./);
  await page.keyboard.press('m');
  await page.waitForSelector('.frame.ready');
  assert.equal(await page.locator('.rows input').count() <= 1, true, 'the missed label is still known');
});

test('upgrading waits for a tab that still runs the old version', async (t) => {
  const old = await device(t, { open: false });
  await old.goto(`${site.url}README.md`);
  await old.evaluate(() => new Promise((resolve) => {
    const open = indexedDB.open('anatomy-study', 1);
    open.onupgradeneeded = () => { for (const [n, k] of [['progress', 'key'], ['cards', 'id'], ['units', 'id'], ['meta', 'key']]) open.result.createObjectStore(n, { keyPath: k }); };
    open.onsuccess = () => { window.held = open.result; resolve(); };
  }));
  const page = await old.context().newPage();
  await page.goto(site.url);
  await page.getByText('An older version of this site is open in another tab. Close that tab to continue.').waitFor();
  await old.close();
  await page.waitForSelector('.band');
  assert.equal(await page.locator('#notice').innerText(), '');
});

test('one visit is enough to open the site without a connection', async (t) => {
  t.after(() => { site.online = true; });
  const page = await device(t, { time: null });
  await offlineReady(page, { visits: 1 });
  site.online = false;
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('.band');
  await only(page, 'Diagram labeling');
  await page.click('#mode-cram');
  await page.waitForSelector('.frame.ready'); // pictures too
  await page.goto(`${site.url}guide.html`);
  await page.getByRole('heading', { name: 'Set-up and care guide' }).waitFor();
  await page.getByRole('link', { name: 'Open the site' }).first().click(); // index.html is the same page
  await page.waitForSelector('.band');
});

test('an old saved copy of the site does not pretend that storage is blocked', async (t) => {
  const page = await device(t, { open: false });
  await page.goto(`${site.url}README.md`);
  await page.evaluate(() => new Promise((resolve) => { indexedDB.open('anatomy-study', 99).onsuccess = (e) => { e.target.result.close(); resolve(); }; }));
  await page.goto(site.url);
  await page.getByText('This is an old copy of the site').waitFor();
});

test('school Wi-Fi: a dead connection opens the saved copy, and a blocked-site page is never kept', async (t) => {
  t.after(() => { site.delay = 0; site.changed.clear(); });
  const page = await device(t, { time: null });
  await offlineReady(page);
  site.delay = 60_000; // connected, but nothing comes through
  const begun = Date.now();
  await page.goto('about:blank');
  await page.goto(site.url, { waitUntil: 'commit' });
  await page.waitForSelector('.band');
  assert.ok(Date.now() - begun < 6000, `opened after ${Date.now() - begun} ms`);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.stage');
  site.delay = 0;

  site.changed.set('index.html', '<!DOCTYPE html><title>Blocked</title><h1>This site is blocked by your school</h1>');
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.getByText('blocked by your school').waitFor(); // the school’s decision is shown, not worked around
  site.changed.clear();
  site.online = false;
  t.after(() => { site.online = true; });
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('.band');
  site.online = true;
});

test('the site can be installed as an app', async (t) => {
  const page = await device(t);
  await offlineReady(page);
  const cdp = await page.context().newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  assert.deepEqual(installabilityErrors.filter((e) => e.errorId !== 'in-incognito'), []);
});

/** A real PNG of about 300 KB, filled with noise. */
function noisePng(seed) {
  const size = 320;
  const raw = Buffer.alloc((size * 3 + 1) * size);
  let x = seed + 1;
  for (let i = 0; i < raw.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; raw[i] = i % (size * 3 + 1) ? x >> 16 : 0; }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

test('a full school year on one Chromebook: 12 units, 240 pictures, a year of progress', async (t) => {
  const page = await device(t);
  const files = [];
  for (let n = 1; n <= 12; n++) {
    const u = unitFile(`unit-${n}`, `Unit ${n}`);
    u.images = {};
    u.topics = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, title: `Topic ${i + 1}` }));
    u.cards = Array.from({ length: 40 }, (_, i) => ({ id: `c${i}`, type: 'text', topic: `t${i % 6}`, category: 'Function', front: `Question ${n}.${i}`, back: `Answer ${i}`, answers: [`Answer ${i}`] }));
    u.diagrams = Array.from({ length: 20 }, (_, i) => {
      u.images[`images/f${i}.png`] = `data:image/png;base64,${noisePng(n * 100 + i).toString('base64')}`;
      return {
        id: `d${i}`, topic: `t${i % 6}`, category: 'Identification', title: `Figure ${n}.${i}`, image: `images/f${i}.png`, exercises: ['label', 'occlusion'],
        hotspots: Array.from({ length: 8 }, (_, k) => ({ id: `h${k}`, answers: [`Structure ${n} ${i} ${k}`], target: { x: 0.1 + k * 0.1, y: 0.5 }, mask: { x: 0.1 * k, y: 0.1, w: 0.08, h: 0.05 } })),
      };
    });
    files.push(saveTemp(`unit-${n}.json`, JSON.stringify(u)));
  }
  await importFiles(page, files, 'Import units');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('12 units imported'), null, { timeout: 60_000 });

  // A year of progress on every card, restored from a backup as it would be on a new device.
  const now = START.getTime();
  const progress = [];
  for (let n = 1; n <= 12; n++) {
    const keys = [...Array.from({ length: 40 }, (_, i) => `c${i}`), ...Array.from({ length: 20 }, (_, i) => [`d${i}`, ...Array.from({ length: 8 }, (_, k) => `d${i}#h${k}`)]).flat()];
    keys.forEach((k, i) => progress.push({
      key: `unit-${n}:${k}`,
      sched: { state: 'review', step: 0, due: now + ((i % 60) - 2) * 86_400_000, interval: 30, ease: 2.5, reps: 9, lapses: 1, introduced: 1, lastReview: 1, updatedAt: now },
      stats: { seen: 12, again: 2, recent: ['good', 'good', 'again', 'good', 'good', 'hard', 'good', 'good'], missed: null, spots: {}, updatedAt: now },
    }));
  }
  await importFiles(page, [asFile('year.json', { format: 'anatomy-study-backup', version: 1, contents: 'full', exportedAt: new Date(now).toISOString(), settings: {}, progress, cards: [], units: [] })], 'Combine with this device');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('updated'), null, { timeout: 30_000 });

  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); // roughly a school Chromebook
  const timed = async (act) => { const a = Date.now(); await act(); return Date.now() - a; };
  const open = await timed(async () => { await page.goto('about:blank'); await page.goto(site.url); await page.waitForSelector('.band'); });
  assert.deepEqual((await page.locator('.unit h2').allInnerTexts()).slice(1), Array.from({ length: 12 }, (_, i) => `Unit ${i + 1}`));
  const select = await timed(async () => { await page.getByRole('button', { name: 'Study only Unit 12' }).click(); await page.waitForFunction(() => document.querySelector('.band').innerText.includes('From 6 of')); });

  // Pictures (100 MB here) are read only when shown: not at the start, and not in a second tab for every rating in the first.
  const second = await page.context().newPage();
  await second.addInitScript(() => {
    window.reads = [];
    const get = IDBObjectStore.prototype.getAll;
    IDBObjectStore.prototype.getAll = function (...a) { window.reads.push(this.name); return get.apply(this, a); };
  });
  await second.goto(site.url);
  await second.waitForSelector('.band');
  assert.deepEqual((await second.evaluate(() => window.reads.splice(0))).sort(), ['cards', 'corrections', 'meta', 'progress', 'units']);
  await page.bringToFront();
  await page.locator('#mode-cram').click();
  const start_ = await timed(() => page.waitForSelector('.session'));
  await page.waitForSelector('.stage input');
  const answer = await timed(async () => { await showAnswer(page); await rate(page, 3); });
  await study(page, 3, 5);
  await page.waitForTimeout(300);
  assert.deepEqual([...new Set(await second.evaluate(() => window.reads))], ['progress']);

  const file = await backup(page);
  t.diagnostic(`opens in ${open} ms, changes the selection in ${select} ms, starts in ${start_} ms, next card in ${answer} ms (4x slower processor); backup ${(file.text.length / 1e6).toFixed(1)} MB`);
  assert.ok(open < 3000 && select < 1500 && answer < 1500, `open ${open}, select ${select}, answer ${answer}`);
});
