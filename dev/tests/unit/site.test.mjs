// Is the folder ready to be uploaded to GitHub Pages, and does the guide match the site?
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnitList } from '../../../js/content.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', '.DS_Store'].includes(f.name)) continue;
    if (f.isDirectory()) walk(join(dir, f.name)); else files.push(relative(ROOT, join(dir, f.name)));
  }
})(ROOT);
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const published = files.filter((f) => !f.startsWith('dev/'));

test('it fits GitHub’s limits for uploading in the browser', () => {
  assert.ok(files.length <= 100, `${files.length} files; GitHub takes 100 at a time`);
  for (const f of files) assert.ok(statSync(join(ROOT, f)).size < 25 * 1024 * 1024, `${f} is over 25 MB`);
});

test('nothing is lost if the hidden .nojekyll file is not uploaded', () => {
  // GitHub’s default builder skips names that start with _ and treats these marks as instructions.
  for (const f of published) assert.ok(!f.split('/').some((part) => part.startsWith('_') || part.endsWith('~')), f);
  for (const f of published.filter((x) => /\.(md|html)$/.test(x))) {
    assert.doesNotMatch(read(f), /\{\{|\{%/, `${f} contains template marks`);
    assert.doesNotMatch(read(f), /^---\r?\n/, `${f} starts with front matter`);
  }
});

test('every link, script, style, picture and import exists, spelled exactly, and is relative', () => {
  const have = new Set(files);
  assert.equal(new Set(files.map((f) => f.toLowerCase())).size, files.length, 'names that differ only in capitals');
  const check = (from, to) => {
    if (/^(#|data:|mailto:)/.test(to)) return;
    assert.doesNotMatch(to, /^(\/|[a-z]+:)/i, `${from} refers to ${to}`);
    const path = join(dirname(from), to.split(/[?#]/)[0]);
    assert.ok(path === './' || path === '.' || have.has(path), `${from} refers to ${to}, which does not exist`);
  };
  for (const f of ['index.html', 'guide.html']) for (const [, to] of read(f).matchAll(/(?:href|src)="([^"]+)"/g)) check(f, to);
  for (const [, to] of read('css/style.css').matchAll(/url\("([^"]+)"\)/g)) check('css/style.css', to);
  for (const f of published.filter((x) => extname(x) === '.js')) for (const [, to] of read(f).matchAll(/(?:from|import) '([^']+)'/g)) check(f, to);
  for (const f of published.filter((x) => extname(x) === '.md')) for (const [, to] of read(f).matchAll(/\]\(([^)]+)\)/g)) check(f, to);
  const app = JSON.parse(read('app.webmanifest'));
  app.icons.forEach((i) => check('app.webmanifest', i.src));
});

test('the site asks no other server for anything', () => {
  for (const f of published.filter((x) => /\.(js|css|webmanifest)$/.test(x) || x === 'index.html')) assert.doesNotMatch(read(f), /https?:\/\//, f);
});

test('every listed unit exists', () => {
  for (const name of parseUnitList(read('content/units.txt'))) {
    assert.ok(existsSync(join(ROOT, `content/units/${name}/unit.json`)) || existsSync(join(ROOT, `content/units/${name}.json`)), name);
  }
});

test('the guide calls things what the site calls them', () => {
  const guide = read('guide.html').replace(/&amp;/g, '&');
  const app = published.filter((f) => f.startsWith('js/') || f === 'index.html').map(read).join('\n').replace(/&amp;/g, '&');
  for (const name of [
    'Units & backup', 'Choose files', 'Import unit', 'Export', 'Restore a backup', 'Restore', 'Combine with this device', 'Save a backup',
    'Only', 'Cram', 'Missed cards', 'Select all', 'Always accept', 'Count as right', 'Move pins', 'Done moving', 'Many from notes',
    'I will type the answer', 'New unit…', 'Edit', 'Help', 'Try again', 'Cancel',
  ]) {
    assert.ok(guide.includes(`<b>${name}</b>`), `the guide does not mention ${name}`);
    const inApp = name === 'Import unit' ? '`Import ${' : name === 'New unit…' ? 'New ${noun}…' : name;
    assert.ok(app.includes(inApp), `the site has no ${name}`);
  }
});
