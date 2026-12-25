// Each feature on its own, in Chromium. Set-up: npm install && npx playwright install chromium
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  stop, site, device, visit, home, headline, topic, unit, only, settle, unitFile, asFile, importFiles, importUnit,
  saved, backup, writeCard, showAnswer, rate, study, db, schedules, travel,
} from './helpers.mjs';

after(stop);

const label = (page, id) => page.locator(`.stage [data-spot="${id}"]`);
/** The answer box that belongs to a pin or box, found through its number as a student would. */
async function boxFor(page, id) {
  await page.waitForSelector('.frame.ready');
  const number = Number(await label(page, id).first().innerText());
  assert.ok(number > 0, `${id} has a number`);
  return page.locator('.rows li').nth(number - 1).locator('input[type=text]');
}

test('card creation: new unit, several in a row, edit, delete, and all of it survives a reload', async (t) => {
  const page = await device(t);
  await writeCard(page, { unit: 'Unit 1', topic: 'Directional terms', front: 'Opposite of proximal?', back: 'Distal', typed: true, others: 'distally' });
  assert.equal(await page.locator('select').nth(0).inputValue(), 'unit-1', 'the unit is remembered');
  assert.equal(await page.evaluate(() => document.activeElement === document.querySelector('.card-form textarea')), true, 'ready for the next question');
  await page.keyboard.type('<img src=x onerror=alert(1)>');
  await page.keyboard.press('Tab');
  await page.keyboard.type('<b>not bold</b>');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.recent li:nth-child(2)');
  await page.reload();
  await visit(page, 'cards', '.card-list');
  assert.equal(await page.locator('.badge.local').count(), 2);
  assert.equal(await page.locator('.card-list img[src=x]').count(), 0, 'card text is never treated as HTML');

  const row = page.locator('details', { hasText: 'Opposite of proximal?' });
  await row.locator('summary').click();
  await row.getByText('Edit').click();
  assert.equal(await page.getByLabel('Other answers to accept').inputValue(), 'distally');
  await page.getByLabel('Question').fill('What is the opposite of proximal?');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await page.waitForSelector('.card-list');
  const cards = await db(page, 'cards');
  assert.equal(new Set(cards.map((c) => c.id)).size, 2);
  assert.deepEqual(cards.find((c) => c.front === 'What is the opposite of proximal?').answers, ['Distal', 'distally']);

  const edited = page.locator('details', { hasText: 'What is the opposite' });
  if (!await edited.evaluate((d) => d.open)) await edited.locator('summary').click();
  await edited.getByText('Delete').click();
  await page.locator('dialog button', { hasText: 'Delete card' }).click();
  await edited.waitFor({ state: 'detached' });
  await page.reload();
  await page.waitForSelector('.card-list');
  assert.equal(await page.locator('.badge.local').count(), 1);
});

test('the card form refuses blank fields and points out a question you already have', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'What is a sarcomere?', back: 'The unit of contraction' });
  await page.getByLabel('Question').fill('   ');
  await page.getByLabel('Answer', { exact: true }).fill('a');
  await page.getByRole('button', { name: 'Save card' }).click();
  assert.equal((await db(page, 'cards')).length, 1);
  await page.getByLabel('Question').fill('what is a Sarcomere');
  await page.getByText('You already have a card with this question').waitFor();
});

test('pressing Ctrl+Enter twice, or holding it, adds a card once', async (t) => {
  const page = await device(t);
  await visit(page, 'cards/new', '.card-form');
  await page.getByLabel('Question').fill('Once?');
  await page.getByLabel('Answer', { exact: true }).fill('Once');
  await page.evaluate(() => {
    const press = (repeat) => document.querySelector('.card-form textarea').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, repeat, bubbles: true, cancelable: true }));
    press(false); press(false); press(true); press(true);
  });
  await page.waitForSelector('.recent');
  await page.waitForTimeout(200);
  assert.equal((await db(page, 'cards')).length, 1);
});

test('Enter in a dialog never deletes anything', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'Keep me', back: 'x' });
  await visit(page, 'cards', '.card-list');
  await page.locator('details', { hasText: 'Keep me' }).locator('summary').click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.keyboard.press('Enter');
  await page.locator('dialog').waitFor({ state: 'detached' });
  assert.equal(await page.locator('details', { hasText: 'Keep me' }).count(), 1);
  await page.click('#help');
  await page.keyboard.press('Enter');
  await page.locator('dialog').waitFor({ state: 'detached' });
  assert.ok(!page.url().includes('guide'), 'and Help just closes');
});

test('many cards from notes: preview, repeats, swapping, and typed answers', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'Distal', back: 'farther from the trunk' });
  await page.getByRole('button', { name: 'Many from notes' }).click();
  const notes = page.getByLabel('Your notes');
  await notes.fill('Proximal = closer to the trunk\nMedial\ttoward the midline\n• Prone - face down\nChapter 1\ndistal = Farther from the trunk.');
  assert.match(await page.locator('.preview-cards').innerText(), /3 cards ready\. 1 line without a separator will be left out\. 1 card you already have will be left out\./);
  await page.getByLabel('Swap question and answer').check();
  await page.getByLabel('I will type the answer').check();
  assert.equal(await page.locator('.preview-cards tbody tr').first().innerText(), 'closer to the trunk\tProximal');
  await page.getByRole('button', { name: 'Add 4 cards' }).click(); // swapped, the repeated one is a different card
  await page.waitForSelector('.recent');
  const cards = (await db(page, 'cards')).sort((a, b) => a.createdAt - b.createdAt).slice(1);
  assert.deepEqual(cards.map((c) => [c.front, c.back, c.answers]), [
    ['closer to the trunk', 'Proximal', ['Proximal']], ['toward the midline', 'Medial', ['Medial']],
    ['face down', 'Prone', ['Prone']], ['Farther from the trunk.', 'distal', ['distal']]]);
  assert.equal(await notes.inputValue(), '', 'ready for more');
  assert.ok(await page.getByRole('button', { name: 'Add 0 cards' }).isDisabled());
});

test('an unfinished card survives leaving the page and closing the tab, and the place is remembered', async (t) => {
  const page = await device(t);
  await writeCard(page, { unit: 'Unit 3', topic: 'Bones', category: 'Structure', front: 'First', back: 'Card', typed: true });
  await page.getByLabel('Question').fill('Half a question');
  await page.click('nav a:text("Study")');
  await page.waitForSelector('.band');
  await page.keyboard.press('n');
  await page.waitForSelector('.card-form');
  assert.equal(await page.getByLabel('Question').inputValue(), 'Half a question');
  await page.reload();
  await page.waitForSelector('.card-form');
  assert.equal(await page.getByLabel('Question').inputValue(), 'Half a question');
  assert.deepEqual(await page.locator('.card-form select').evaluateAll((s) => s.map((x) => x.value)), ['unit-3', 'bones']);
  assert.equal(await page.getByLabel('Category').inputValue(), 'Structure');
  assert.ok(await page.getByLabel('I will type the answer').isChecked());
});

test('importing: preview, source labels, invalid files, and updates that keep progress', async (t) => {
  const page = await device(t);
  const first = unitFile('imported-unit', 'Imported unit');
  assert.match(await importUnit(page, first), /4 text cards, 2 image cards, 2 diagrams/);
  await page.waitForSelector('.unit-list .badge.imported');

  // Study one of its cards, then import version 2 with a card changed, one removed and one added.
  await home(page);
  await unit(page, 'Demo unit: plant anatomy').uncheck();
  await only(page, 'Text');
  await page.click('#mode-review');
  await study(page, 4);
  const before = await db(page, 'progress');
  assert.equal(before.length, 4);
  const v2 = unitFile('imported-unit', 'Imported unit', 2, (u) => {
    u.cards[0].back = 'The anther (updated)';
    u.cards.splice(1, 1);
    u.cards.push({ ...u.cards[0], id: 'brand-new' });
  });
  assert.match(await importUnit(page, v2), /Replaces version 1: 1 added, 1 removed, 19 kept/);
  await page.waitForSelector('.unit-list :text("Version 2")');
  assert.deepEqual(await db(page, 'progress'), before, 'progress is untouched');
  await page.reload();
  await visit(page, 'cards', '.card-list');
  assert.ok(await page.locator('.badge.imported').count() > 0 && await page.locator('.badge.site').count() > 0);

  const bad = unitFile('imported-unit', 'Imported unit', 3, (u) => { u.diagrams[0].hotspots[0].target.x = 220; });
  assert.match(await importUnit(page, bad, 'Close'), /Nothing here can be imported[\s\S]*fractions from 0 to 1/);
  assert.match(await importFiles(page, [asFile('x.json', '{nope')], 'Close'), /not valid JSON/);
  const renamed = unitFile('imported-unit', 'Imported unit', 3, (u) => {
    u.cards.forEach((c, i) => { c.id = `new-${i}`; });
    u.diagrams.forEach((d, i) => { d.id = `figure-${i}`; });
  });
  assert.match(await importUnit(page, renamed, 'Cancel'), /its card ids were changed, and progress on those cards would not carry over/);
  assert.equal((await db(page, 'units'))[0].data.unit.version, 2);

  await visit(page, 'data', '.unit-list');
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.locator('dialog button', { hasText: 'Remove unit' }).click();
  await page.waitForFunction(() => !document.querySelector('.unit-list .badge.imported'));
  assert.deepEqual(await db(page, 'progress'), before, 'removing a unit keeps progress');
  assert.equal((await db(page, 'images')).length, 0, 'and frees the space its pictures used');
});

test('several files at once, good and bad together', async (t) => {
  const page = await device(t);
  const text = await importFiles(page, [
    asFile('unit-10.json', unitFile('unit-10', 'Unit 10')), asFile('unit-2.json', unitFile('unit-2', 'Unit 2')),
    asFile('unit-2-new.json', unitFile('unit-2', 'Unit 2', 2)), asFile('notes.json', '{"a":1}'),
  ], 'Import units');
  assert.match(text, /notes\.json[\s\S]*Will be skipped\. This is not a study unit or a backup/);
  assert.deepEqual((await db(page, 'units')).map((u) => [u.id, u.data.unit.version]), [['unit-10', 1], ['unit-2', 2]], 'the newest copy wins');
  await home(page);
  await page.reload();
  await page.waitForSelector('.unit');
  assert.deepEqual(await page.locator('.unit h2').allInnerTexts(), ['Demo unit: plant anatomy', 'Unit 2', 'Unit 10']);
});

test('a unit exported from the app can be imported on another device, images included', async (t) => {
  const a = await device(t);
  await visit(a, 'data', '.unit-list');
  const file = JSON.parse((await saved(a, () => a.getByRole('button', { name: 'Export' }).click())).text);
  assert.equal(Object.keys(file.images).length, 3);
  file.unit.id = 'copy';
  const b = await device(t);
  await importUnit(b, file);
  await visit(b, 'cards', '.card-list');
  await b.locator('details[data-id="copy:leaf-parts"] summary').click();
  await b.waitForFunction(() => document.querySelector('details[data-id="copy:leaf-parts"] img')?.naturalWidth === 960);
});

test('scheduling: ratings set due dates, cards return on the right day, cram changes nothing', async (t) => {
  const page = await device(t);
  await only(page, 'Text');
  await page.click('#mode-review');
  await page.waitForSelector('.stage input');
  await page.keyboard.press('Enter');
  assert.deepEqual(await page.locator('.rating-when').allInnerTexts(), ['1 min', '6 min', '10 min', '4 days']);
  await rate(page, 3);
  await study(page, 3);
  const after = await schedules(page);
  assert.equal(after.length, 4);
  for (const s of after) assert.deepEqual([s.state, s.interval, s.due], ['review', 1, new Date(2026, 8, 2, 4).getTime()]);

  await home(page);
  await page.click('#mode-cram');
  await study(page, 4);
  assert.deepEqual(await schedules(page), after, 'cram leaves the schedule alone');

  await home(page);
  assert.match(await headline(page), /All caught up 4 cards come back tomorrow\./);
  await travel(page, 2026, 8, 2, 8);
  await page.reload();
  await page.waitForSelector('#mode-review');
  await only(page, 'Text');
  assert.match(await headline(page), /4 cards to review All due now\./);
  await page.click('#mode-review');
  await study(page, 3);
  assert.deepEqual((await schedules(page)).map((s) => s.interval), [3, 3, 3, 3]);
});

test('daily limit for new cards is applied and saved, and more can be learned on request', async (t) => {
  const page = await device(t);
  await visit(page, 'data', '#new-per-day');
  await page.fill('#new-per-day', '3');
  await page.locator('#new-per-day').blur();
  await page.waitForSelector('#toast.on');
  await page.reload();
  await home(page);
  assert.match(await headline(page), /3 cards to review All new\./);
  assert.match(await page.locator('#mode-cram').innerText(), /14/);
  await page.click('#mode-review');
  await study(page, 4);
  await home(page);
  assert.match(await headline(page), /Done for today You have learned 3 new cards today\. 11 more are waiting\. 3 cards come back on Saturday, September 5\. Learn 10 more/);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.session');
  assert.equal(await page.locator('.left').innerText(), '10 left');
});

test('pins and masks stay on target at every size, enlarged or not, and after a live resize', async (t) => {
  const { diagrams } = unitFile('x', 'x');
  const spots = Object.fromEntries(diagrams.flatMap((d) => d.hotspots.map((x) => [x.id, x])));
  const measure = (page) => page.evaluate(() => {
    const picture = document.querySelector('.stage img');
    const img = picture.getBoundingClientRect(), box = document.querySelector('.figure').getBoundingClientRect();
    return {
      img, box, ratio: (img.width / img.height) / (picture.naturalWidth / picture.naturalHeight),
      parts: [...document.querySelectorAll('.stage [data-spot]')].map((el) => {
        const r = el.getBoundingClientRect();
        return { id: el.dataset.spot, pin: el.classList.contains('pin'), x: (r.left - img.left) / img.width, y: (r.top - img.top) / img.height, w: r.width / img.width, h: r.height / img.height };
      }),
    };
  });
  const sizes = [[1366, 600], [1366, 688], [1920, 1000], [1024, 700], [768, 1024], [390, 760], [320, 568], [844, 390]];
  const seen = new Set();
  for (const deviceScaleFactor of [1, 2]) {
    const page = await device(t, { deviceScaleFactor });
    await only(page, 'Diagram labeling');
    await page.click('#mode-cram');
    for (let card = 0; card < 2; card++) {
      await page.waitForSelector('.frame.ready');
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        for (const enlarged of [false, true]) {
          const where = `${width}x${height}${enlarged ? ' enlarged' : ''}`;
          if (enlarged) await page.keyboard.press('Alt+z');
          const { img, box, ratio, parts } = await measure(page);
          assert.ok(Math.abs(ratio - 1) < 0.01, `the picture is not distorted at ${where}`);
          if (enlarged) assert.ok(img.width > box.width * 1.2 || img.height > box.height * 1.2, `it is larger than its space at ${where}`);
          else assert.ok(img.width > 100 && img.width <= width, `it fits at ${where}`);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `no sideways scrolling at ${where}`);
          for (const p of parts) {
            const want = p.pin ? spots[p.id].target : spots[p.id].mask;
            assert.ok(Math.abs(p.x - want.x) * img.width < 1 && Math.abs(p.y - want.y) * img.height < 1, `${p.id} at ${where}`);
            if (!p.pin) assert.ok(Math.abs(p.w - want.w) * img.width < 1 && Math.abs(p.h - want.h) * img.height < 1, `${p.id} size at ${where}`);
            seen.add(p.id);
          }
          if (enlarged) await page.keyboard.press('Alt+z');
        }
      }
      await page.setViewportSize({ width: 1366, height: 600 });
      await showAnswer(page);
      await rate(page, 3);
    }
  }
  assert.equal(seen.size, 14, 'all hotspots of both diagrams were measured');
});

test('an enlarged diagram follows the label you are on', async (t) => {
  const page = await device(t);
  await only(page, 'Diagram labeling');
  await topic(page, 'Leaf structure').uncheck();
  await page.click('#mode-cram');
  await page.waitForSelector('.frame.ready');
  await page.getByRole('button', { name: 'Enlarge picture' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.type), 'text', 'the cursor stays in the answer box');
  for (let i = 0; i < 8; i++) {
    const seen = await page.evaluate(() => {
      const box = document.querySelector('.figure').getBoundingClientRect(), pin = document.querySelector('.pin.active').getBoundingClientRect();
      return pin.left >= box.left && pin.left <= box.right && pin.top >= box.top && pin.top <= box.bottom;
    });
    assert.ok(seen, `label ${i + 1} is in view`);
    await page.keyboard.press('ArrowDown');
  }
});

test('labeling: accepted synonyms, close spellings, corrections, missed labels only in missed review', async (t) => {
  const page = await device(t);
  await only(page, 'Diagram labeling');
  await topic(page, 'Leaf structure').uncheck();
  await page.click('#mode-review');
  await page.waitForSelector('.rows');
  const typed = { petal: 'petals', stigma: 'STIGMA', style: 'style', anther: 'anthr', filament: 'anther', ovary: 'the ovary', receptacle: 'torus', pedicel: '' };
  for (const [id, text] of Object.entries(typed)) await (await boxFor(page, id)).fill(text);
  // Clicking a pin moves to its field.
  await label(page, 'ovary').locator('span').click();
  assert.equal(await page.evaluate(() => document.activeElement.value), 'the ovary');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.rate.on');
  assert.match(await page.locator('.verdict').innerText(), /5 of 8/);
  const status = Object.fromEntries(await page.locator('.pin').evaluateAll((els) => els.map((el) => [el.dataset.spot, ['right', 'close', 'wrong'].find((c) => el.classList.contains(c))])));
  assert.deepEqual(status, { petal: 'right', stigma: 'right', style: 'right', ovary: 'right', receptacle: 'right', anther: 'close', filament: 'wrong', pedicel: 'wrong' });
  assert.equal(await page.locator('.suggested').getAttribute('data-rating'), 'again');
  await page.locator('.row.close').getByText('Count as right').click();
  assert.match(await page.locator('.verdict').innerText(), /6 of 8/);
  await rate(page, 2);
  await page.getByRole('button', { name: 'End' }).click();
  await page.getByRole('button', { name: 'Back to units' }).click();
  await page.click('#mode-missed');
  await page.waitForSelector('.rows');
  assert.equal(await page.locator('.rows input').count(), 2);
});

test('labeling: Enter goes to the next blank and checks only when nothing was skipped by accident', async (t) => {
  const page = await device(t);
  await only(page, 'Diagram labeling');
  await topic(page, 'Flower structure').uncheck();
  await page.click('#mode-cram');
  await page.waitForSelector('.rows');
  const at = () => page.evaluate(() => [...document.querySelectorAll('.rows input')].indexOf(document.activeElement));
  for (const i of [0, 1, 3, 4, 5]) { // number 3 is left for later
    await page.locator('.rows input').nth(i).focus();
    await page.keyboard.type('x');
    await page.keyboard.press('Enter');
  }
  assert.equal(await at(), 2, 'back to the one that was skipped');
  assert.equal(await page.locator('.rate.on').count(), 0);
  await page.keyboard.press('Enter'); // leaving it blank on purpose
  await page.waitForSelector('.rate.on');
});

test('image identification and occlusion: marking, suggestions, and hidden labels', async (t) => {
  const page = await device(t);
  await only(page, 'Image occlusion');
  await page.click('#mode-cram');
  await page.waitForSelector('.mask.active');
  const check = async (id, value, cls, suggested) => {
    for (let i = 0; i < 8 && await page.locator('.mask.active').getAttribute('data-spot') !== id; i++) {
      await showAnswer(page);
      await rate(page, 2); // Hard: back at the end
    }
    await page.locator('.stage input').fill(value);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.rate.on');
    assert.equal(await page.locator(`.answer-form.${cls}`).count(), 1, `${value} is ${cls}`);
    assert.equal(await page.locator('.suggested').getAttribute('data-rating'), suggested);
    assert.equal(await page.locator('.mask.outline').innerText(), '', 'the label is uncovered');
    await settle(page);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mask.active');
  };
  await check('blade', ' lamina ', 'correct', 'good');
  await check('petiole', 'petoile', 'close', 'hard');
  await check('midrib', 'vein', 'wrong', 'again');

  await home(page);
  await only(page, 'Image identification');
  await page.click('#mode-cram');
  await page.waitForSelector('.stage img');
  assert.equal(await study(page, 3), 2);
});

test('occlusion covers every label unless a unit asks to cover one at a time', async (t) => {
  const page = await device(t);
  await importUnit(page, unitFile('one', 'Hide one', 1, (u) => { u.diagrams[1].occlusionStyle = 'hide-one'; }));
  for (const [other, covered] of [['Hide one', 6], ['Demo unit: plant anatomy', 1]]) {
    await home(page);
    await page.getByRole('button', { name: 'Select all' }).click();
    await unit(page, other).uncheck();
    await only(page, 'Image occlusion');
    await page.click('#mode-cram');
    await page.waitForSelector('.mask.active');
    assert.equal(await page.locator('.mask').count(), covered);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.mask.outline');
    assert.equal(await page.locator('.mask:not(.outline)').count(), covered - 1, 'the others stay covered after the answer');
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Back to units' }).click();
  }
});

test('an answer can be accepted from now on, in cards and diagrams, and taken back', async (t) => {
  const page = await device(t);
  await importUnit(page, unitFile('unit-1', 'Unit 1'));
  await home(page);
  await unit(page, 'Demo unit: plant anatomy').uncheck();
  await only(page, 'Image identification');
  await page.click('#mode-cram');
  await page.waitForSelector('.stage img');
  while (!(await page.locator('.prompt').innerText()).includes('whole')) { await showAnswer(page); await rate(page, 2); }
  await page.keyboard.type('male part');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('.suggested').getAttribute('data-rating'), 'again');
  await page.getByRole('button', { name: 'Always accept “male part”' }).click();
  await page.waitForSelector('.answer-form.correct');
  assert.equal(await page.locator('.suggested').getAttribute('data-rating'), 'good');
  await page.locator('.prompt').click(); // focus is lost, Enter still rates
  await page.keyboard.press('Enter');

  await home(page);
  await only(page, 'Diagram labeling');
  await topic(page, 'Flower structure').last().uncheck();
  await page.click('#mode-cram');
  await page.waitForSelector('.rows');
  await (await boxFor(page, 'midrib')).fill('central rib');
  await (await boxFor(page, 'vein')).fill('blade');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.rate.on');
  for (const row of await page.locator('.override').all()) await row.click();
  assert.equal(await page.locator('.accept:visible').count(), 1, 'the name of another structure cannot be accepted for good');
  await page.locator('.accept:visible').click();
  await page.getByText('Accepted from now on').waitFor();

  // It now counts everywhere that label is asked, survives a reload, and a newer unit keeps it.
  await importUnit(page, unitFile('unit-1', 'Unit 1', 2));
  await page.reload();
  await home(page);
  await only(page, 'Image occlusion');
  await page.click('#mode-cram');
  await page.waitForSelector('.mask.active');
  for (let i = 0; i < 8 && await page.locator('.mask.active').getAttribute('data-spot') !== 'midrib'; i++) { await showAnswer(page); await rate(page, 2); }
  await page.keyboard.type('Central Rib');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.answer-form.correct');

  await visit(page, 'cards', '.card-list');
  await page.locator('details[data-id="unit-1:leaf-parts"] summary').click();
  await page.getByRole('button', { name: 'Stop accepting central rib' }).click();
  await page.waitForFunction(() => !document.body.innerText.includes('You added: central rib'));
  assert.deepEqual((await db(page, 'corrections')).find((c) => c.key.endsWith('#midrib')).answers, []);
});

test('a pin or box that is off can be moved, on this device, until the unit itself moves it', async (t) => {
  const page = await device(t);
  const openDiagram = async (id) => {
    await visit(page, 'cards', '.card-list');
    const row = page.locator(`details[data-id="${id}"]`);
    if (!await row.evaluate((d) => d.open)) await row.locator('summary').click();
    await row.locator('.frame.ready').waitFor();
    return row;
  };
  const fraction = (row, spot, cls = '') => row.evaluate((el, [id, c]) => {
    const img = el.querySelector('img').getBoundingClientRect(), r = el.querySelector(`${c}[data-spot="${id}"]`).getBoundingClientRect();
    return { x: (r.left - img.left) / img.width, y: (r.top - img.top) / img.height, w: r.width / img.width, h: r.height / img.height };
  }, [spot, cls]);

  let row = await openDiagram('demo:flower-parts');
  await row.getByRole('button', { name: 'Move pins' }).click();
  const img = await row.locator('img').boundingBox();
  const dot = await row.locator('[data-spot="petal"] span').boundingBox();
  await page.mouse.move(dot.x + 13, dot.y + 13);
  await page.mouse.down();
  await page.mouse.move(dot.x + 13 + img.width * 0.1, dot.y + 13 + img.height * 0.05, { steps: 5 });
  await page.mouse.up();
  let now = await fraction(row, 'petal');
  assert.ok(Math.abs(now.x - 0.3083) < 0.01 && Math.abs(now.y - 0.4181) < 0.01, JSON.stringify(now));
  await page.keyboard.press('ArrowRight');
  await row.getByRole('button', { name: 'Done moving' }).click();
  const [saved1] = await db(page, 'corrections');
  assert.equal(saved1.key, 'demo:flower-parts#petal');
  assert.ok(Math.abs(saved1.place.target.x - 0.3103) < 0.01);

  // The exercise uses the new place, also after a reload.
  await page.reload();
  await home(page);
  await only(page, 'Diagram labeling');
  await topic(page, 'Leaf structure').uncheck();
  await page.click('#mode-cram');
  await page.waitForSelector('.frame.ready');
  now = await page.evaluate(() => { const i = document.querySelector('.stage img').getBoundingClientRect(); return (document.querySelector('[data-spot="petal"]').getBoundingClientRect().left - i.left) / i.width; });
  assert.ok(Math.abs(now - saved1.place.target.x) < 0.005);

  // Boxes move and resize too.
  row = await openDiagram('demo:leaf-parts');
  await row.getByRole('button', { name: 'Move pins' }).click();
  await row.locator('img').scrollIntoViewIfNeeded();
  const before = await fraction(row, 'apex');
  const grip = await row.locator('[data-spot="apex"] .grip').boundingBox();
  await page.mouse.move(grip.x + 7, grip.y + 7);
  await page.mouse.down();
  await page.mouse.move(grip.x + 7 - 15, grip.y + 7 + 10, { steps: 4 });
  await page.mouse.up();
  const resized = await fraction(row, 'apex');
  assert.ok(resized.w < before.w && resized.h > before.h && Math.abs(resized.x - before.x) < 0.002);
  await row.getByRole('button', { name: 'Done moving' }).click();

  // An exported unit contains the new positions; a published version that moves the pin takes over.
  await visit(page, 'data', '.unit-list');
  const file = JSON.parse((await saved(page, () => page.getByRole('button', { name: 'Export' }).click())).text);
  assert.deepEqual(file.diagrams[0].hotspots[0], { id: 'petal', answers: ['Petal', 'Petals'], target: saved1.place.target });
  file.unit.version += 1;
  file.diagrams[0].hotspots[0].target = { x: 0.2, y: 0.35 };
  await importUnit(page, file);
  row = await openDiagram('demo:flower-parts');
  assert.ok(Math.abs((await fraction(row, 'petal')).x - 0.2) < 0.005);
});

test('moved pins can be put back', async (t) => {
  const page = await device(t);
  await visit(page, 'cards', '.card-list');
  const row = page.locator('details[data-id="demo:flower-parts"]');
  await row.locator('summary').click();
  await row.getByRole('button', { name: 'Move pins' }).click();
  await row.locator('[data-spot="ovary"]').focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  await row.getByRole('button', { name: 'Done moving' }).click();
  await row.getByRole('button', { name: 'Undo moves (1)' }).click();
  await row.getByRole('button', { name: 'Undo moves' }).waitFor({ state: 'detached' });
  assert.equal((await db(page, 'corrections'))[0].place, null);
});

test('keyboard only: open and press Enter to start, undo while typing, Escape pauses', async (t) => {
  const page = await device(t);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.session');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Back to units' }).click();
  await only(page, 'Text');
  await page.locator('h1').click();
  await page.keyboard.press('s');
  await page.waitForSelector('.stage input');
  await page.keyboard.type('anther');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  assert.equal(await page.locator('.rate.on').count(), 1, 'a held Enter still waits for a rating');
  assert.equal((await db(page, 'progress')).length, 0);
  await page.keyboard.press('Enter'); // accept the suggestion
  await page.waitForFunction(() => document.querySelector('.stage').innerText.includes('two parts'));
  assert.equal((await schedules(page))[0].step, 1);
  for (const keys of ['Alt+u', 'Control+z']) {
    await page.keyboard.press(keys);
    await page.waitForFunction(() => document.querySelector('.stage').innerText.includes('pollen'));
    assert.equal((await db(page, 'progress')).length, 0, 'undo removes the record');
    if (keys === 'Alt+u') { await showAnswer(page); await rate(page, 3); }
  }
  await settle(page);
  await page.keyboard.type('u1'); // letters and digits go into the answer
  assert.equal(await page.locator('.stage input').inputValue(), 'u1');
  await page.keyboard.press('Control+z');
  assert.equal(await page.locator('.stage').innerText().then((x) => x.includes('pollen')), true, 'with text in the box, Ctrl+Z belongs to the text');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.summary');
  await page.keyboard.press('Enter'); // Keep going
  await page.waitForSelector('.stage input');
});

test('stray keys do no harm: typing without clicking the box, double taps, a bounced Enter', async (t) => {
  const page = await device(t);
  await only(page, 'Text');
  await page.click('#mode-review');
  await page.waitForSelector('.stage input');
  await showAnswer(page);
  await rate(page, 3);
  await settle(page);
  await showAnswer(page); // the flip card
  await rate(page, 3);
  await settle(page);
  const before = await schedules(page);
  await page.mouse.click(12, 560); // the cursor leaves the box
  await page.keyboard.type('ulna', { delay: 20 });
  assert.equal(await page.locator('.stage input').inputValue(), 'ulna');
  assert.deepEqual(await schedules(page), before, 'nothing was undone or rated');

  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // bounced: the answer was wrong and has not been read yet
  assert.equal(await page.locator('.rate.on').count(), 1);
  assert.equal((await schedules(page)).length, 2);
  await page.keyboard.press('1');
  await page.keyboard.press('1');
  await page.keyboard.press('1');
  await page.waitForFunction(() => document.querySelector('.stage input:not([readonly])'));
  assert.equal(await page.locator('.stage input').inputValue(), '', 'extra taps do not reach the next answer');
  assert.equal((await schedules(page)).length, 3);
});

test('persistence: progress, selection and cards survive a reload mid-session', async (t) => {
  const page = await device(t);
  await topic(page, 'Leaf structure').uncheck();
  await page.keyboard.press('s');
  await page.waitForSelector('.stage');
  await showAnswer(page);
  await rate(page, 4);
  assert.equal(await page.locator('.left').innerText(), '5 left');
  await page.reload();
  await page.waitForSelector('.stage');
  assert.equal(await page.locator('.left').innerText(), '5 left', 'the review goes on');
  await home(page);
  assert.equal(await topic(page, 'Leaf structure').isChecked(), false);
  assert.match(await headline(page), /5 cards to review All new\. From 1 of 2 topics\./);
});

test('typed labels survive Escape, a swipe back, and a closed tab; checked ones do not come back', async (t) => {
  const page = await device(t);
  await only(page, 'Diagram labeling');
  await topic(page, 'Leaf structure').uncheck();
  await page.click('#mode-cram');
  await page.waitForSelector('.rows');
  await (await boxFor(page, 'ovary')).fill('ovary');
  await (await boxFor(page, 'style')).fill('style');
  const kept = async (how) => {
    await page.waitForSelector('.rows');
    assert.equal(await (await boxFor(page, 'ovary')).inputValue(), 'ovary', how);
    assert.equal(await (await boxFor(page, 'style')).inputValue(), 'style', how);
  };
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await kept('after Escape');
  await page.goBack();
  await page.waitForSelector('.band');
  await page.goForward();
  await kept('after back and forward');
  await page.reload();
  await kept('after a reload');
  await showAnswer(page);
  await rate(page, 2);
  await page.waitForSelector('.rows');
  assert.equal(await page.locator('.rows input').count(), 6, 'the two that were right are not asked again');
  assert.equal((await page.locator('.rows input').evaluateAll((els) => els.map((e) => e.value))).join(''), '');
});

test('practice can be continued after the tab was closed, from the study page or in place', async (t) => {
  const page = await device(t);
  await page.click('#mode-cram');
  await study(page, 3, 5);
  const left = await page.locator('.left').innerText();
  assert.equal(left, '9 left');
  await page.reload();
  await page.waitForSelector('.stage');
  assert.equal(await page.locator('.left').innerText(), left);
  await page.goto('about:blank');
  await page.goto(site.url);
  await page.waitForSelector('#continue');
  assert.match(await page.locator('#continue').innerText(), /Continue: cram\s*9 left/);
  await page.click('#continue');
  assert.equal(await study(page, 3), 9);
  assert.match(await page.locator('.summary').innerText(), /Session finished\s+14 answers given/);
  await page.getByRole('button', { name: 'Back to units' }).click();
  await page.waitForSelector('.band');
  assert.equal(await page.locator('#continue').count(), 0);
});

test('the study page: what is left out, choosing one topic, folding, and a page left open overnight', async (t) => {
  const page = await device(t);
  await importFiles(page, [1, 2, 3].map((n) => asFile(`${n}.json`, unitFile(`unit-${n}`, `Unit ${n}`))), 'Import units');
  await home(page);
  assert.equal(await page.locator('.topics').count(), 0, 'with many units they start folded');
  await page.getByRole('button', { name: 'Unit 2' }).first().click();
  await page.reload();
  await page.waitForSelector('.topics');
  assert.equal(await page.locator('.topics').count(), 1, 'the unfolded one is remembered');

  await page.getByRole('button', { name: 'Study only Unit 2' }).click();
  await only(page, 'Text');
  await page.click('#mode-review');
  await study(page, 3); // four cards, due tomorrow
  await home(page);
  await page.getByRole('button', { name: 'Study only Unit 3' }).click();
  await travel(page, 2026, 8, 2, 8);
  await page.clock.runFor(61_000); // the tab stayed open; nobody reloaded it
  await page.getByText('4 more cards are due outside your selection.').waitFor();
  await page.getByRole('button', { name: 'Include everything' }).click();
  assert.match(await headline(page), /24 cards to review 4 due and 20 new\./);
  assert.equal(await unit(page, 'Demo unit: plant anatomy').isChecked(), true);

  await page.getByRole('button', { name: 'Clear' }).click();
  assert.match(await headline(page), /Nothing selected/);
});

test('your own cards come up first in their topic', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'My own question', back: 'My own answer' });
  await home(page);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.stage');
  assert.match(await page.locator('.stage').innerText(), /My own question/);
});

test('a card can be fixed in the middle of a session', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'Whta is the femur?', back: 'The thigh bone' });
  await home(page);
  await page.click('#mode-review');
  await page.waitForSelector('.stage');
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByLabel('Question').fill('What is the femur?');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.stage');
  assert.match(await page.locator('.stage').innerText(), /What is the femur\?/);
  assert.equal(await page.locator('.left').innerText(), '15 left');
});

test('leaving a session with a swipe back does not pull you into it again from the Cards pages', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'Femur?', back: 'Thigh bone' });
  await home(page);
  await page.click('#mode-review');
  await page.waitForSelector('.stage');
  await page.goBack();
  await page.waitForSelector('.band');
  await page.keyboard.press('n');
  await page.getByRole('link', { name: 'Done' }).click();
  await page.waitForSelector('.card-list');
  const row = page.locator('.card-list li', { hasText: 'Femur?' });
  await row.locator('summary').click();
  await row.getByText('Edit').click();
  await page.waitForSelector('.card-form');
  await page.keyboard.press('Control+Enter');
  await page.waitForSelector('.card-list');
});

test('after a session, the missed cards can be practiced at once', async (t) => {
  const page = await device(t);
  await only(page, 'Text');
  await page.click('#mode-review');
  await study(page, 1, 2);
  await study(page, 4);
  const before = await schedules(page);
  await page.getByRole('button', { name: 'Practice the 2 cards you missed' }).click();
  assert.equal(await page.locator('.left').innerText(), '2 left');
  await study(page, 3);
  assert.deepEqual(await schedules(page), before);
});

test('backup: replace makes a second device identical; combine keeps the newer of each', async (t) => {
  const a = await device(t);
  await writeCard(a, { front: 'A side?', back: 'A' });
  await home(a);
  await only(a, 'Text');
  await a.click('#mode-review');
  await study(a, 4);
  const file = asFile('backup.json', (await backup(a)).text);

  const b = await device(t);
  await writeCard(b, { front: 'Only on B', back: 'B' }); // not empty, so replacing is offered
  await importUnit(b, unitFile('unit-7', 'Unit 7'));
  const text = await importFiles(b, [file], 'Replace this device');
  assert.match(text, /progress on 5 cards, 1 card you wrote/);
  const before = await db(b, 'cards');
  await b.evaluate(() => { window.real = URL.createObjectURL; URL.createObjectURL = () => { throw new Error('no space'); }; });
  await b.getByRole('button', { name: 'Save a backup, then replace' }).click();
  await b.waitForFunction(() => document.querySelector('#toast').textContent.includes('No backup was saved'));
  assert.deepEqual(await db(b, 'cards'), before, 'without the safety backup, nothing is replaced');
  await b.evaluate(() => { URL.createObjectURL = window.real; });
  await importFiles(b, [file], 'Replace this device');
  const safety = await saved(b, () => b.getByRole('button', { name: 'Save a backup, then replace' }).click());
  assert.equal(JSON.parse(safety.text).cards[0].front, 'Only on B', 'what is replaced is saved first');
  await b.waitForFunction(() => document.querySelector('#toast').textContent.includes('now matches'));
  for (const s of ['progress', 'cards']) assert.deepEqual(await db(b, s), await db(a, s));
  assert.equal((await db(b, 'units')).length, 1, 'imported units are never removed by a restore');
  assert.equal((await db(b, 'images')).length, 3);

  // Later, study on A only and add a card on B only, then combine A into B.
  await travel(a, 2026, 8, 6, 9);
  await a.reload();
  await home(a);
  await only(a, 'Text');
  await a.click('#mode-review');
  await study(a, 3);
  await writeCard(b, { front: 'B side?', back: 'B' });
  const later = asFile('later.json', (await backup(a)).text);
  await importFiles(b, [later], 'Combine with this device');
  await b.waitForFunction(() => document.querySelector('#toast').textContent.includes('updated'));
  assert.deepEqual(await schedules(b), await schedules(a));
  assert.equal((await db(b, 'cards')).length, 2);

  // The older backup must not undo any of that.
  const state = [await db(b, 'progress'), await db(b, 'cards')];
  await importFiles(b, [file], 'Combine with this device');
  await b.waitForFunction(() => document.querySelector('#toast').textContent.includes('up to date'));
  assert.deepEqual([await db(b, 'progress'), await db(b, 'cards')], state);
});

test('the reminder to back up comes at the end of a session, where Enter is enough', async (t) => {
  const page = await device(t);
  await page.keyboard.press('Enter');
  await study(page, 4);
  assert.match(await page.locator('.summary').innerText(), /Nothing on this device is backed up yet/);
  const file = await saved(page, () => page.keyboard.press('Enter'));
  assert.equal(file.name, 'anatomy-backup-2026-09-01.json');
  await page.waitForFunction(() => document.activeElement.textContent === 'Back to units');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.band');
  assert.equal(await page.getByRole('button', { name: 'Save a backup' }).count(), 0);

  await travel(page, 2026, 8, 5, 8); // four days later nothing is said
  await page.reload();
  await page.waitForSelector('.band');
  await page.keyboard.press('Enter');
  await study(page, 3);
  assert.equal(await page.getByRole('button', { name: 'Save a backup' }).count(), 0);
  await travel(page, 2026, 8, 9, 8); // after a week it is, also on the study page
  await home(page);
  await page.reload();
  await page.getByText('14 cards changed since your last backup, 7 days ago.').waitFor();
  await saved(page, () => page.getByRole('button', { name: 'Save a backup' }).click());
  await page.waitForFunction(() => !document.body.innerText.includes('since your last backup'));
});

test('exporting only cards gives a file without progress, and deleted cards are not in it', async (t) => {
  const page = await device(t);
  await writeCard(page, { front: 'Q?', back: 'A' });
  await visit(page, 'data', '.more');
  await page.locator('.more summary').click();
  const { text } = await saved(page, () => page.click('#save-cards'));
  const file = JSON.parse(text);
  assert.deepEqual([file.contents, file.cards.length, file.progress.length], ['cards', 1, 0]);
  const other = await device(t);
  await writeCard(other, { front: 'Something', back: 'here' });
  const shown = await importFiles(other, [asFile('cards.json', text)], 'Combine with this device');
  assert.doesNotMatch(shown, /Replace this device/);
  await other.waitForFunction(() => document.querySelector('#toast').textContent.includes('1 record updated'));
  assert.equal((await db(other, 'cards')).length, 2);
});

test('one broken published unit is reported and does not stop the others', async (t) => {
  site.changed.set('content/units.txt', 'demo\nmissing\nbroken\nunit-9\nUnit-9\n');
  site.changed.set('content/units/broken/unit.json', '{ "format": ');
  site.changed.set('content/units/unit-9.json', JSON.stringify(unitFile('unit-9', 'Unit 9')));
  t.after(() => site.changed.clear());
  const page = await device(t);
  assert.match(await page.locator('#notice').innerText(), /did not load/);
  assert.deepEqual(await page.locator('.unit h2').allInnerTexts(), ['Demo unit: plant anatomy', 'Unit 9'], 'a single-file unit works too');
  await visit(page, 'data', '.problems');
  const text = await page.locator('.problems').innerText();
  assert.match(text, /No unit named "missing" was found/);
  assert.match(text, /broken\/unit\.json is not valid JSON/);
  assert.match(text, /No unit named "Unit-9" was found.*capital letters/);
});

test('when nothing loads, the page says so and that progress is safe', async (t) => {
  const page = await device(t, { serviceWorkers: 'block' });
  await page.keyboard.press('Enter');
  await study(page, 3, 1);
  await page.route('**/content/**', (r) => r.abort());
  await page.goto(site.url);
  await page.waitForSelector('.empty');
  assert.match(await page.locator('main').innerText(), /Your units did not load\s+The connection dropped\. Your progress and your own cards are safe/);
  await page.unroute('**/content/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForSelector('.band');
});

test('clicking around while the site is still loading never shows empty lists', async (t) => {
  const page = await device(t, { serviceWorkers: 'block' });
  await writeCard(page, { front: 'Still here', back: 'Yes' });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/content/**', async (r) => { await held; await r.continue(); }); // the app runs, the units are still on their way
  await page.goto('about:blank');
  await Promise.all([page.waitForRequest('**/content/units.txt'), page.goto(site.url)]);
  await page.locator('nav a:text("Cards")').click();
  await page.waitForTimeout(200);
  assert.match(await page.locator('main').innerText(), /Loading your units/);
  release();
  await page.waitForSelector('.card-list');
  assert.match(await page.locator('main').innerText(), /Still here/);
});

test('if part of the app does not arrive, the page explains itself', async (t) => {
  const page = await device(t, { open: false, serviceWorkers: 'block' });
  await page.route('**/js/srs.js', (r) => r.abort());
  await page.goto(site.url);
  await page.getByText('did not finish loading. Your progress is safe').waitFor();
  await page.unroute('**/js/srs.js');
  await page.getByRole('button', { name: 'Reload' }).click();
  await page.waitForSelector('.band');
});

test('a browser that blocks storage shows a warning and still works, imported pictures included', async (t) => {
  const page = await device(t, {
    before: (p) => p.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { value: { open() { throw new Error('blocked'); } } });
    }),
  });
  assert.match(await page.locator('#notice').innerText(), /will be lost/);
  await importUnit(page, unitFile('unit-1', 'Unit 1'));
  await home(page);
  await only(page, 'Diagram labeling');
  await unit(page, 'Demo unit: plant anatomy').uncheck();
  await page.click('#mode-cram');
  await page.waitForSelector('.frame.ready');
});

test('Safari is told that it erases sites it has not visited for a week', async (t) => {
  const text = async (userAgent) => {
    const page = await device(t, { userAgent });
    await visit(page, 'data', '#save-backup');
    await page.waitForTimeout(100);
    return page.locator('main').innerText();
  };
  assert.match(await text('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'), /Safari erases/);
  assert.doesNotMatch(await text('Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36'), /Safari erases/);
});

test('two tabs: a card added in one appears in the other', async (t) => {
  const page = await device(t);
  const second = await page.context().newPage();
  await second.goto(site.url);
  await second.waitForSelector('.band');
  await writeCard(page, { unit: 'Unit 1', topic: 'Bones', front: 'From the first tab?', back: 'Yes' });
  await second.waitForSelector('.unit h2:text("Unit 1")');
});

test('a rating is saved even if the tab closes at that very moment', async (t) => {
  let page = await device(t);
  for (let i = 1; i <= 5; i++) {
    await page.keyboard.press('Enter');
    await page.waitForSelector('.stage');
    await showAnswer(page);
    await page.keyboard.press('4');
    const next = await page.context().newPage();
    await page.close();
    page = next;
    await page.goto(site.url);
    await page.waitForSelector('.band');
    assert.equal((await schedules(page)).length, i);
  }
});

test('a dropped database connection is reopened without losing the rating', async (t) => {
  const page = await device(t, {
    before: (p) => p.addInitScript(() => {
      const open = IDBDatabase.prototype.transaction;
      window.dropNext = false;
      IDBDatabase.prototype.transaction = function (...args) {
        if (window.dropNext) { window.dropNext = false; this.close(); }
        return open.apply(this, args);
      };
    }),
  });
  await page.keyboard.press('Enter');
  await page.waitForSelector('.stage');
  await showAnswer(page);
  await page.evaluate(() => { window.dropNext = true; });
  await rate(page, 3);
  assert.equal((await schedules(page)).length, 1);
});

test('a missing image shows a message, not an unusable card', async (t) => {
  site.changed.set('content/units/demo/images/stamen.svg', null);
  t.after(() => site.changed.clear());
  const page = await device(t);
  await visit(page, 'cards', '.card-list');
  await page.locator('details[data-id="demo:img-stamen"] summary').click();
  await page.waitForSelector('.missing');
});
