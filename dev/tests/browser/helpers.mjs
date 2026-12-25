// Shared set-up for the browser tests. The server behaves like GitHub Pages: a sub-path,
// ETags and a ten-minute browser cache. It can also go offline, slow down, or serve changed
// files, which stands for publishing a new version.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

export const ROOT = normalize(join(fileURLToPath(import.meta.url), '../../../..'));
export const START = new Date(2026, 8, 1, 18, 0); // 1 September 2026, 6 pm local time
const PREFIX = '/anatomy-study/';
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.md': 'text/markdown',
};

/** The published site. `changed` maps a path to new content; null means the file is gone. */
export const site = { url: '', online: true, delay: 0, changed: new Map(), requests: [] };
let server, browser, started;

/** Runs when the first test needs it, so that a run filtered by name does not start what no test will stop. */
const start = () => (started ??= launch());

async function launch() {
  server = createServer(async (req, res) => {
    if (!site.online) return req.socket.destroy();
    for (const until = Date.now() + site.delay; site.delay && Date.now() < until;) await new Promise((r) => setTimeout(r, 20));
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    path = path.startsWith(PREFIX) ? path.slice(PREFIX.length) : '\u0000';
    if (path === '' || path.endsWith('/')) path += 'index.html';
    site.requests.push(path);
    try {
      const change = site.changed.get(path);
      if (change === null) throw new Error('gone');
      const body = change !== undefined ? Buffer.from(change) : await readFile(join(ROOT, path));
      const etag = `"${createHash('md5').update(body).digest('hex')}"`;
      const head = { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': 'max-age=600', etag };
      const same = req.headers['if-none-match'] === etag;
      res.writeHead(same ? 304 : 200, head);
      res.end(same ? undefined : body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/html' });
      res.end('<h1>404</h1>');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  site.url = `http://127.0.0.1:${server.address().port}${PREFIX}`;
  browser = await chromium.launch();
}

export async function stop() {
  if (!started) return;
  await browser.close();
  server.closeAllConnections();
  server.close();
}

const dir = mkdtempSync(join(tmpdir(), 'anatomy-'));
const bundlePath = join(dir, 'demo.json');
execFileSync(process.execPath, [join(ROOT, 'dev/unit-tool.mjs'), 'bundle', join(ROOT, 'content/units/demo'), bundlePath]);
const bundle = readFileSync(bundlePath, 'utf8');

/** The demo unit as a single importable file, under another name. */
export function unitFile(id, title, version = 1, edit = () => {}) {
  const u = JSON.parse(bundle);
  u.unit = { id, title, version };
  edit(u);
  return u;
}
export const asFile = (name, content) => ({
  name, mimeType: 'application/json', buffer: Buffer.from(typeof content === 'string' ? content : JSON.stringify(content)),
});
export const saveTemp = (name, content) => { const f = join(dir, name); writeFileSync(f, content); return f; };

/**
 * A new browser profile, i.e. a new device, with the site open. The test fails if the page
 * throws or asks another server for anything. `viewport` defaults to a small school Chromebook
 * (1366 x 768) minus the shelf, tabs, address bar and bookmarks. `time: null` leaves the real
 * clock alone; the pretend one also switches off the browser's performance records.
 */
export async function device(t, { before, open = true, time = START, ...options } = {}) {
  await start();
  const context = await browser.newContext({ viewport: { width: 1366, height: 600 }, ...options });
  const problems = [];
  const watch = (page) => {
    page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
    page.on('request', (r) => {
      if (!/^(data|blob):/.test(r.url()) && !r.url().startsWith(site.url)) problems.push(`outside request: ${r.url()}`);
    });
  };
  context.on('page', watch);
  const page = await context.newPage();
  if (time) await page.clock.install({ time });
  await before?.(page, context);
  t.after(async () => { await context.close(); assert.deepEqual(problems, []); });
  if (open) {
    await page.goto(site.url);
    await page.waitForSelector('#mode-review, .empty, .band');
  }
  return page;
}

// ---------- doing things the way a student does ----------

export const visit = async (page, hash, wait) => { await page.goto(`${site.url}#/${hash}`); await page.waitForSelector(wait); };
export const home = (page) => visit(page, '', '.band, .empty');
export const headline = async (page) => (await page.locator('.band').innerText()).replace(/\s+/g, ' ');
export const topic = (page, name) => page.locator('.topics li', { hasText: name }).locator('input');
export const unit = (page, title) => page.getByLabel(`Study ${title}`, { exact: true });
export const settle = (page) => page.waitForTimeout(280); // longer than the guard against bounced keys

/** Leave only these exercise types switched on. */
export async function only(page, ...types) {
  const filters = page.locator('.filters');
  if (!await filters.evaluate((d) => d.open)) await filters.locator('summary').click();
  for (const box of await page.locator('.chips').last().locator('.chip').all()) {
    await box.locator('input').setChecked(types.includes((await box.textContent()).trim()));
  }
}

/** Choose files on the Units & backup page. Returns the text of the first dialog after pressing `buttons` in turn. */
export async function importFiles(page, files, ...buttons) {
  await visit(page, 'data', '#choose-files');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#choose-files')]);
  await chooser.setFiles(files);
  let first;
  for (const label of buttons) {
    const box = page.locator('dialog[open]');
    await box.waitFor();
    first ??= await box.innerText();
    await box.getByRole('button', { name: label }).click();
    await page.waitForTimeout(60);
  }
  return first;
}
export const importUnit = (page, u, button = 'Import unit') => importFiles(page, [asFile(`${u.unit.id}.json`, u)], button);

/** Press a button that downloads a file, and return the file's name and text. */
export async function saved(page, press) {
  const [d] = await Promise.all([page.waitForEvent('download'), press()]);
  return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') };
}
export async function backup(page) {
  await visit(page, 'data', '#save-backup');
  return saved(page, () => page.click('#save-backup'));
}

export async function writeCard(page, { unit: unitName, topic: topicName, category, front, back, typed, others }) {
  await visit(page, 'cards/new', '.card-form');
  await page.getByRole('button', { name: 'One card' }).click();
  if (unitName) {
    await page.locator('select').nth(0).selectOption({ label: 'New unit…' });
    await page.getByLabel('New unit name').fill(unitName);
    await page.getByLabel('New topic name').fill(topicName);
  }
  if (category) await page.getByLabel('Category').fill(category);
  if (typed !== undefined) await page.getByLabel('I will type the answer').setChecked(typed);
  if (others) await page.getByLabel('Other answers to accept').fill(others);
  await page.getByLabel('Question').fill(front);
  await page.getByLabel('Answer', { exact: true }).fill(back);
  await page.keyboard.press('Control+Enter');
  await page.waitForFunction(() => document.querySelector('.card-form textarea').value === '');
}

/** Show the answer of the current card without typing one. */
export async function showAnswer(page) {
  if (await page.locator('.rows').count()) await page.keyboard.press('Control+Enter');
  else await page.keyboard.press('Enter');
  await page.waitForSelector('.rate.on');
}

/** Rate with a number key and wait for whatever comes next. */
export async function rate(page, key) {
  const before = await page.locator('.stage > *').elementHandle();
  await page.keyboard.press(String(key));
  await page.waitForFunction((el) => !el.isConnected, before);
}

/** Answer cards until the session ends or `count` is reached. Returns how many were answered. */
export async function study(page, key, count = 200) {
  await page.waitForSelector('.session');
  for (let i = 0; i < count; i++) {
    if (await page.locator('.summary').count()) return i;
    await showAnswer(page);
    await rate(page, key);
  }
  return count;
}

// ---------- looking inside ----------

export const db = (page, name) => page.evaluate((s) => new Promise((resolve, reject) => {
  const open = indexedDB.open('anatomy-study');
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const read = open.result.transaction(s).objectStore(s).getAll();
    read.onsuccess = () => { open.result.close(); resolve(read.result); };
  };
}), name);
export const schedules = async (page) => (await db(page, 'progress')).map((p) => p.sched);
export const setting = async (page, key) => (await db(page, 'meta')).find((m) => m.key === key)?.value;
export const travel = async (page, ...date) => { await page.clock.setSystemTime(new Date(...date)); };
