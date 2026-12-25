// A careless student: hundreds of random clicks, keys, reloads and swipes back. Nothing may
// crash, get stuck or leave damaged records. The same seeds give the same behavior every time.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { stop, site, device, unitFile, importUnit, writeCard, home, db, travel } from './helpers.mjs';
import { buildBackup, readFile } from '../../../js/transfer.js';

after(stop);

const ACTIONS = Number(process.env.ACTIONS ?? 250);
const SEEDS = (process.env.SEEDS ?? '1,2,3').split(',').map(Number);
const WORDS = ['anther', 'ovary', 'ulna', '3', '1', 'x', 'the style', 'petiole', '  ', '<b>', 'A = B\nC = D'];

for (const seed of SEEDS) {
  test(`${ACTIONS} careless actions, seed ${seed}`, async (t) => {
    let s = seed * 7919;
    const random = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor((s / 2147483648) * n); };
    const pick = (list) => list[random(list.length)];
    const page = await device(t, { viewport: pick([{ width: 1366, height: 600 }, { width: 390, height: 780 }]) });
    await importUnit(page, unitFile('unit-1', 'Unit 1'));
    await writeCard(page, { front: 'Seed card', back: 'Seed answer', typed: true });
    await home(page);
    const log = [];
    let day = 1;
    const has = (selector) => page.evaluate((x) => Boolean(document.querySelector(x)?.getClientRects().length), selector);
    const act = {
      // Half the time the student does something sensible for the page that is open.
      sensible: async () => {
        if (await has('dialog[open]')) { await page.keyboard.press(pick(['Enter', 'Escape'])); return 'dialog'; }
        if (await has('.rate.on')) { const k = pick(['1', '2', '3', '3', '4', 'Enter']); await page.keyboard.press(k); return `rate ${k}`; }
        if (await has('.stage')) { await page.keyboard.insertText(pick(WORDS)); const k = pick(['Enter', 'Enter', 'Control+Enter']); await page.keyboard.press(k); return `answer ${k}`; }
        if (await has('.band')) { const k = pick(['s', 's', 's', 'c', 'm', 'd', 'n']); await page.keyboard.press(k); return `study page ${k}`; }
        if (await has('.card-form')) {
          await page.keyboard.insertText(pick(WORDS));
          await page.keyboard.press('Tab');
          await page.keyboard.insertText(pick(WORDS));
          await page.keyboard.press('Control+Enter');
          if (!random(3)) await page.click('nav a >> nth=0', { timeout: 1000 }).catch(() => {});
          return 'write a card';
        }
        if (await has('.moving')) { await page.evaluate((r) => { const l = document.querySelectorAll('.moving [data-spot]'); l[Math.floor(r * l.length)].focus(); }, random(100) / 100); await page.keyboard.press('ArrowLeft'); return 'move a pin'; }
        if (await has('.card-list')) { await page.locator('.card-list details').nth(random(8)).evaluate((d) => { d.open = true; }, null, { timeout: 500 }).catch(() => {}); await page.getByRole('button', { name: 'Move pins' }).first().click({ timeout: 500 }).catch(() => {}); return 'open a card'; }
        await page.click('nav a >> nth=0', { timeout: 1000 }).catch(() => {});
        return 'to the study page';
      },
      click: async () => {
        // Any visible control except ones that open a file dialog or leave the site.
        const target = await page.evaluateHandle((r) => {
          const box = document.querySelector('dialog[open]') ?? document;
          const list = [...box.querySelectorAll('button, a, input, select, summary, [data-spot]')].filter((el) => {
            const b = el.getBoundingClientRect();
            return b.width && b.height && !el.disabled && !/Choose files|Restore a backup|guide/i.test(el.textContent) && !/guide/.test(el.getAttribute('href') ?? '');
          });
          return list[Math.floor(r * list.length)] ?? null;
        }, random(1000) / 1000);
        const el = target.asElement();
        if (!el) return 'nothing to click';
        const name = await el.evaluate((e) => (e.textContent || e.getAttribute('aria-label') || e.type || '').trim().slice(0, 30));
        await el.click({ timeout: 1500 }).catch(() => {}); // may have moved or been covered
        return name;
      },
      type: async () => { const w = pick(WORDS); await page.keyboard.insertText(w).catch(() => {}); return w; },
      key: async () => { const k = pick(['Enter', 'Enter', 'Enter', 'Escape', '1', '2', '3', '4', 'Tab', 'Alt+u', 'Alt+z', 'Control+Enter', 's', 'c', 'm', 'n', ' ', 'ArrowDown', '?']); await page.keyboard.press(k); return k; },
      reload: async () => { await page.reload(); return ''; },
      back: async () => { await page.goBack({ timeout: 1500 }).catch(() => {}); if (!page.url().startsWith(site.url)) await page.goto(site.url); return ''; },
      nextDay: async () => { day += 1 + random(3); await travel(page, 2026, 8, day, 8 + random(10)); return `day ${day}`; },
    };
    const kinds = ['click', 'click', 'click', 'key', 'key', 'key', 'type', 'reload', 'back', 'nextDay'];
    for (let i = 0; i < ACTIONS; i++) {
      const kind = random(2) ? 'sensible' : pick(kinds);
      try {
        log.push(`${kind} ${await act[kind]()}`);
      } catch (e) { // the site may be reloading itself after a jump in time, just when the test acts
        if (!/navigation|ERR_ABORTED|destroyed|detached|interrupted/.test(e.message)) throw e;
        log.push(`${kind} (during a reload)`);
        await page.waitForLoadState().catch(() => {});
      }
      if (page.url().includes('guide.html')) await page.goto(site.url);
      if (i % 10 === 9) {
        await page.waitForFunction(() => !document.getElementById('loading') && document.querySelector('#view > *')?.textContent.trim(), null, { timeout: 5000 })
          .catch(() => assert.fail(`stuck after: ${log.slice(-12).join(' | ')}`));
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) > 0, false, `sideways scrolling after: ${log.slice(-12).join(' | ')}`);
      }
    }
    // Everything stored still passes the checks a backup has to pass.
    const [progress, cards, corrections] = await Promise.all(['progress', 'cards', 'corrections'].map((n) => db(page, n)));
    const { skipped } = readFile(JSON.stringify(buildBackup({ contents: 'full', progress, cards, corrections })));
    assert.equal(skipped, 0, 'no damaged records');
    // And the site still opens and studies.
    await page.goto('about:blank');
    await page.goto(site.url);
    await page.waitForSelector('.band, .empty');
    t.diagnostic(`${progress.length} cards studied, ${cards.length} cards written or deleted, ${corrections.length} corrections`);
  });
}
