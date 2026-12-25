import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateUnit, mergeIncludes, toUnit, unitKeys } from '../../../js/schema.js';
import { loadSiteUnits, combineUnits, buildOutline, slug, parseUnitList, applyCorrections } from '../../../js/content.js';
import {
  buildBackup, readFile, mergeChanges, replaceChanges, unitChanges, splitPictures, missingUnits, backupStatus,
} from '../../../js/transfer.js';
import { parseCards } from '../../../js/paste.js';

const text = (f) => readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
const read = (f) => JSON.parse(text(f));
const none = new Map(); // no corrections
const demo = () => {
  const main = read('content/units/demo/unit.json');
  return mergeIncludes(main, main.include.map((f) => read(`content/units/demo/${f}`)));
};

test('the demo unit is valid, has no warnings, and covers all four exercise types', () => {
  const d = demo();
  assert.deepEqual(validateUnit(d), { errors: [], warnings: [] });
  assert.ok(d.cards.some((c) => c.type === 'text') && d.cards.some((c) => c.type === 'image'));
  assert.ok(d.diagrams.some((x) => x.exercises.includes('label')) && d.diagrams.some((x) => x.exercises.includes('occlusion')));
});

test('every JSON example in the format documentation is valid', () => {
  const blocks = [...text('docs/CONTENT_SCHEMA.md').matchAll(/```json\n([\s\S]*?)```/g)].map((m) => JSON.parse(m[1]));
  const unit = {
    format: 'anatomy-study-unit', schemaVersion: 1, unit: { id: 'x', title: 'X', version: 1 },
    topics: [{ id: 'flower', title: 'Flower' }, { id: 'leaf', title: 'Leaf' }],
    cards: blocks.filter((b) => b.type), diagrams: blocks.filter((b) => b.hotspots),
  };
  assert.ok(unit.cards.length >= 2 && unit.diagrams.length >= 1);
  assert.deepEqual(validateUnit(unit), { errors: [], warnings: [] });
});

// Each edit breaks the demo unit in one way.
const broken = [
  ['wrong format', (d) => { d.format = 'x'; }],
  ['future schema version', (d) => { d.schemaVersion = 2; }],
  ['reserved unit id', (d) => { d.unit.id = 'local'; }],
  ['bad unit id', (d) => { d.unit.id = 'Unit 1'; }],
  ['version zero', (d) => { d.unit.version = 0; }],
  ['no topics', (d) => { d.topics = []; }],
  ['unknown topic', (d) => { d.cards[0].topic = 'nope'; }],
  ['duplicate card id', (d) => { d.cards[1].id = d.cards[0].id; }],
  ['card and diagram share an id', (d) => { d.diagrams[0].id = d.cards[0].id; }],
  ['duplicate hotspot id', (d) => { d.diagrams[0].hotspots[1].id = 'petal'; }],
  ['blank question', (d) => { d.cards[0].front = '  '; }],
  ['unknown card type', (d) => { d.cards[0].type = 'video'; }],
  ['image card without answers', (d) => { delete d.cards[4].answers; }],
  ['answer with no letters', (d) => { d.cards[0].answers = ['??']; }],
  ['web image', (d) => { d.cards[4].image = 'https://example.com/x.png'; }],
  ['image outside the folder', (d) => { d.cards[4].image = '../demo/x.png'; }],
  ['pixel coordinates', (d) => { d.diagrams[0].hotspots[0].target = { x: 120, y: 260 }; }],
  ['coordinate as text', (d) => { d.diagrams[0].hotspots[0].target = { x: '0.1', y: 0.2 }; }],
  ['mask past the edge', (d) => { d.diagrams[1].hotspots[0].mask = { x: 0.9, y: 0.1, w: 0.2, h: 0.1 }; }],
  ['zero-size mask', (d) => { d.diagrams[1].hotspots[0].mask.w = 0; }],
  ['hotspot with no position', (d) => { delete d.diagrams[0].hotspots[0].target; }],
  ['occlusion with no masks', (d) => { d.diagrams[0].exercises = ['occlusion']; }],
  ['no exercises', (d) => { d.diagrams[0].exercises = []; }],
  ['cards is not a list', (d) => { d.cards = {}; }],
  ['hotspot is null', (d) => { d.diagrams[0].hotspots[0] = null; }],
  ['image data that is not an image', (d) => { d.images = { a: 'data:text/html;base64,AAAA' }; }],
];
for (const [name, edit] of broken) {
  test(`rejects: ${name}`, () => {
    const d = demo();
    edit(d);
    assert.ok(validateUnit(d).errors.length > 0);
  });
}

test('never throws on nonsense', () => {
  for (const x of [null, 1, 'x', [], {}, { format: 'anatomy-study-unit', schemaVersion: 1 },
    { format: 'anatomy-study-unit', schemaVersion: 1, unit: {}, topics: [null], cards: [null], diagrams: [{}] }]) {
    assert.ok(validateUnit(x).errors.length > 0);
  }
});

test('warns about misspelled fields and alt text that gives the answer away', () => {
  const d = demo();
  d.cards[0].anwsers = ['x'];
  d.cards[4].alt = 'A stamen';
  assert.equal(validateUnit(d).warnings.length, 2);
});

test('warns when two pins sit on the same spot', () => {
  const d = demo();
  d.diagrams[0].hotspots[1].target = { x: 0.2085, y: 0.368 };
  assert.match(validateUnit(d).warnings[0].message, /Almost the same place as "petal"/);
});

test('the list of units forgives how people type', () => {
  const list = '\uFEFF# my units\r\n\r\ndemo\r\n  "unit-1",  \nunit-2.json # the new one\n/unit-3/\ndemo\n';
  assert.deepEqual(parseUnitList(list), ['demo', 'unit-1', 'unit-2.json', 'unit-3']);
  assert.deepEqual(parseUnitList(''), []);
  assert.deepEqual(parseUnitList(text('content/units.txt')), ['demo']);
});

test('a published unit loads as a file or a folder, however it is listed, with or without a connection', async (t) => {
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  /** Offline, only files that were saved earlier arrive. Every other request fails, even for files that never existed. */
  const load = (files, online) => {
    globalThis.fetch = async (url) => {
      if (url in files) return new Response(files[url]);
      if (online) return new Response('', { status: 404 });
      throw new TypeError('Failed to fetch');
    };
    return loadSiteUnits();
  };
  const unit = JSON.stringify(demo());
  for (const path of ['content/units/unit-1.json', 'content/units/unit-1/unit.json']) {
    for (const entry of ['unit-1', 'unit-1.json']) {
      for (const online of [true, false]) {
        const { files, problems } = await load({ 'content/units.txt': entry, [path]: unit }, online);
        assert.deepEqual([files.length, problems], [1, []], `${path} listed as ${entry}, ${online ? 'online' : 'offline'}`);
      }
    }
  }
  const { problems } = await load({ 'content/units.txt': 'unit-1' }, false);
  assert.equal(problems[0].offline, true, 'a unit that was never saved is a connection problem, not a spelling mistake');
});

test('imports must embed their images', () => {
  assert.ok(validateUnit(demo(), { requireEmbedded: true }).errors.length > 0);
});

const titled = (id, title, version = 1) => { const d = demo(); d.unit = { id, title, version }; return d; };
const site = (...files) => files.map((data) => ({ data, pictureOf: (n) => `folder/${n}` }));

test('the higher version wins between a published and an imported copy; ties go to published', () => {
  const v = (n) => titled('demo', 'Demo', n);
  assert.equal(combineUnits(site(v(1)), [v(1)], none)[0].source, 'site');
  assert.equal(combineUnits(site(v(1)), [v(2)], none)[0].source, 'imported');
  assert.equal(combineUnits(site(v(1)), [v(2)], none).length, 1);
});

test('units are in number order however they were added', () => {
  const units = combineUnits(site(titled('unit-2', 'Unit 2')), [titled('unit-10', 'Unit 10: Heart'), titled('unit-1', 'Unit 1')], none);
  assert.deepEqual(units.map((u) => u.title), ['Unit 1', 'Unit 2', 'Unit 10: Heart']);
});

test('pictures: published units use the folder, imported ones are read when shown', async () => {
  const [a] = combineUnits(site(titled('a', 'A')), [], none);
  assert.equal(a.cards[4].picture, 'folder/images/stamen.svg');
  const [b] = combineUnits([], [titled('b', 'B')], none, async (unit, name) => `${unit}|${name}`);
  assert.equal(await b.cards[4].picture(), 'b|images/stamen.svg');
});

// ---------- corrections ----------
const spot = (data, id) => applyCorrections(data[0], data[1]).diagrams[0].hotspots.find((h) => h.id === id);
const petal = { x: 0.2083, y: 0.3681 };

test('a moved pin applies until the unit itself moves that pin', () => {
  const fix = new Map([['demo:flower-parts#petal', { key: 'demo:flower-parts#petal', answers: [], place: { from: { target: petal }, target: { x: 0.3, y: 0.4 } }, updatedAt: 1 }]]);
  assert.deepEqual(spot([demo(), fix], 'petal').target, { x: 0.3, y: 0.4 });
  assert.deepEqual(spot([demo(), fix], 'petal').original, { target: petal });
  assert.deepEqual(spot([demo(), fix], 'stigma').original, undefined);
  const v2 = demo();
  v2.diagrams[0].hotspots[0].target = { x: 0.25, y: 0.36 };
  assert.deepEqual(spot([v2, fix], 'petal').target, { x: 0.25, y: 0.36 });
});

test('added answers join the unit’s own, without repeats, and leave the file alone', () => {
  const data = demo();
  const before = JSON.stringify(data);
  const fix = new Map([['demo:flower-parts#petal', { key: '', answers: ['Corolla leaf', 'PETALS'], place: null, updatedAt: 1 }],
    ['demo:img-stamen', { key: '', answers: ['Male part'], place: null, updatedAt: 1 }]]);
  const out = applyCorrections(data, fix);
  assert.deepEqual(out.diagrams[0].hotspots[0].answers, ['Petal', 'Petals', 'Corolla leaf']);
  assert.deepEqual(out.diagrams[0].hotspots[0].added, ['Corolla leaf']);
  assert.deepEqual(out.cards.find((c) => c.id === 'img-stamen').answers.at(-1), 'Male part');
  assert.equal(JSON.stringify(data), before);
});

test('local cards create their own unit until a real one with that id arrives', () => {
  const c = { unitId: slug('Unit 1'), unitTitle: 'Unit 1', topicId: 'bones', topicTitle: 'Bones' };
  assert.deepEqual(buildOutline([], [c])[0], { id: 'unit-1', title: 'Unit 1', source: 'local', topics: [{ id: 'bones', title: 'Bones', local: true }] });
  const d = demo();
  d.unit.id = 'unit-1';
  const merged = buildOutline([toUnit(d, 'imported', String)], [c]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].topics.length, 3);
});

// ---------- backups ----------
const sched = (updatedAt, interval = 1) => ({ state: 'review', step: 0, due: 1, interval, ease: 2.5, reps: 1, lapses: 0, introduced: 1, updatedAt });
const stats = (updatedAt, seen = 1) => ({ seen, again: 0, recent: ['good'], missed: null, spots: {}, updatedAt });
const mine = (id, updatedAt, front = 'f') => ({
  id: `local:${id}`, unitId: 'u', unitTitle: 'U', topicId: 't', topicTitle: 'T', category: 'c', front, back: 'b', answers: [], updatedAt,
});
const parse = (b) => readFile(JSON.stringify(b));
const device = ({ progress = new Map(), cardRecords = [], corrections = new Map(), units = [] } = {}) => ({ progress, cardRecords, corrections, units });
const backup = (parts) => ({ progress: [], cards: [], corrections: [], units: [], unitList: [], ...parts });
const embedded = (id, version = 1) => {
  const d = titled(id, id, version);
  d.images = Object.fromEntries(['images/stamen.svg', 'images/flower.svg', 'images/leaf-labeled.svg'].map((n) => [n, 'data:image/png;base64,AAAA']));
  return d;
};

test('backup survives a round trip', () => {
  const correction = { key: 'u:d#a', answers: ['x'], place: { from: { target: { x: 0.1, y: 0.1 } }, target: { x: 0.2, y: 0.2 } }, updatedAt: 5 };
  const b = buildBackup({
    contents: 'full', progress: [{ key: 'u:1', sched: sched(5), stats: stats(5) }], cards: [mine('a', 5)], corrections: [correction],
    unitList: [{ id: 'u', title: 'U', version: 1 }], settings: { newPerDay: 7 },
  });
  const r = parse(b);
  assert.deepEqual([r.kind, r.skipped], ['backup', 0]);
  assert.deepEqual(r.data, b);
  assert.ok(replaceChanges(r.data, device()).some((c) => c.put?.key === 'newPerDay' && c.put.value === 7));
});

test('a backup made by the first version of the site can still be read', () => {
  const old = { format: 'anatomy-study-backup', version: 1, contents: 'full', exportedAt: '2026-12-24T00:00:00.000Z', settings: { newPerDay: 20 }, progress: [{ key: 'demo:img-stamen', sched: sched(5), stats: stats(5) }], cards: [mine('a', 5)], units: [] };
  const r = parse(old);
  assert.equal(r.skipped, 0);
  assert.equal(mergeChanges(r.data, device()).length, 2);
});

test('replacing never removes or downgrades an imported unit', () => {
  const units = [splitPictures(embedded('kept')).data, splitPictures(embedded('newer-here', 3)).data];
  const stores = (b) => replaceChanges(backup(b), device({ units })).filter((c) => c.store === 'units' || c.store === 'images');
  assert.deepEqual(stores({}), []);
  assert.deepEqual(stores({ units: [embedded('newer-here', 2)] }), []);
  assert.deepEqual(stores({ units: [embedded('extra')] }).filter((c) => c.store === 'units').map((c) => c.put.id), ['extra']);
});

test('installing a unit replaces its pictures and touches nothing else', () => {
  const changes = unitChanges(embedded('unit-1'));
  assert.deepEqual([...new Set(changes.map((c) => c.store))], ['units', 'images']);
  assert.equal(changes[0].put.data.images, undefined);
  assert.equal(changes[1].removePrefix, 'unit-1/'); // not "unit-1", which would match unit-10
  assert.equal(changes.filter((c) => c.put?.uri).length, 3);
});

test('a restore names the units that still have to be imported', () => {
  const b = backup({ unitList: [{ id: 'a', title: 'Unit 1' }, { id: 'b', title: 'Unit 2' }, { id: 'c', title: 'Unit 3' }], units: [embedded('c')] });
  assert.deepEqual(missingUnits(b, ['a', 'demo']), ['Unit 2']);
});

test('the backup reminder: after the first real work, then weekly, and only when something changed', () => {
  const DAY = 86_400_000;
  const progress = (n, at) => new Map(Array.from({ length: n }, (_, i) => [`k${i}`, { sched: sched(at), stats: null }]));
  const due = (args) => backupStatus({ cardRecords: [], now: 100 * DAY, ...args }).due;
  assert.equal(due({ lastBackup: null, progress: progress(9, 5) }), false);
  assert.equal(due({ lastBackup: null, progress: progress(10, 5) }), true);
  assert.equal(due({ lastBackup: null, progress: new Map(), cardRecords: Array(10).fill({ updatedAt: 5 }) }), true);
  assert.equal(due({ lastBackup: 95 * DAY, progress: progress(50, 99 * DAY) }), false);
  assert.equal(due({ lastBackup: 90 * DAY, progress: progress(50, 99 * DAY) }), true);
  assert.equal(due({ lastBackup: 90 * DAY, progress: progress(50, 80 * DAY) }), false);
});

test('combining keeps the newer schedule and the newer mistakes separately', () => {
  const progress = new Map([['u:1', { key: 'u:1', sched: sched(10, 3), stats: stats(50, 9) }]]);
  const changes = mergeChanges(backup({ progress: [{ key: 'u:1', sched: sched(20, 8), stats: stats(20, 4) }, { key: 'u:2', sched: sched(1), stats: null }] }), device({ progress }));
  assert.equal(changes.length, 2);
  assert.deepEqual([changes[0].put.sched.interval, changes[0].put.stats.seen], [8, 9]);
  const same = backup({ progress: [{ key: 'u:1', sched: sched(10, 3), stats: stats(50, 9) }] });
  assert.equal(mergeChanges(same, device({ progress })).length, 0);
});

test('combining keeps the newer edit, and an old backup cannot bring back a deleted card', () => {
  const cardRecords = [mine('a', 10, 'new'), { id: 'local:b', deleted: true, updatedAt: 10 }];
  const run = (cards) => mergeChanges(backup({ cards }), device({ cardRecords }));
  assert.equal(run([mine('a', 5, 'old'), mine('b', 5)]).length, 0);
  assert.equal(run([mine('a', 15, 'newer')])[0].put.front, 'newer');
});

test('combining keeps the newer correction', () => {
  const fix = (updatedAt, answers) => ({ key: 'k', answers, place: null, updatedAt });
  const run = (c) => mergeChanges(backup({ corrections: [c] }), device({ corrections: new Map([['k', fix(10, ['b'])]]) }));
  assert.equal(run(fix(5, ['a'])).length, 0);
  assert.deepEqual(run(fix(15, [])).map((c) => c.put.answers), [[]]); // a removal counts as a change too
});

test('damaged records are skipped and counted; wrong files are refused with a reason', () => {
  const b = buildBackup({ contents: 'full', progress: [{ key: 'u:1', sched: { ...sched(1), due: null }, stats: null }, { key: 'u:2', sched: sched(1), stats: null }], cards: [{ id: 'x' }] });
  const r = parse(b);
  assert.deepEqual([r.skipped, r.data.progress.length, r.data.cards.length], [2, 1, 0]);
  assert.throws(() => readFile('{oops'), /not valid JSON/);
  assert.throws(() => readFile('{"a":1}'), /not a study unit or a backup/);
  assert.throws(() => parse({ ...b, version: 9 }), /version 9/);
});

test('unit keys describe every study point', () => {
  assert.equal(unitKeys(demo()).length, 20);
});

// ---------- pasted notes ----------

test('notes become cards, whichever separator they use', () => {
  const cases = {
    'Proximal = closer to the trunk': ['Proximal', 'closer to the trunk'],
    'Distal\tfarther from the trunk': ['Distal', 'farther from the trunk'],
    'Medial | toward the midline': ['Medial', 'toward the midline'],
    'Lateral :: away from the midline': ['Lateral', 'away from the midline'],
    'Superior - above': ['Superior', 'above'],
    'Inferior – below': ['Inferior', 'below'],
    'Function of osteoclasts: break down bone': ['Function of osteoclasts', 'break down bone'],
    '• Prone: face down': ['Prone', 'face down'],
    '- Supine - face up': ['Supine', 'face up'],
    '3. Femur = thigh bone': ['Femur', 'thigh bone'],
    'T-tubule = carries signals: deep into the fiber': ['T-tubule', 'carries signals: deep into the fiber'],
    'Intervertebral disc - cushions T1 - L5': ['Intervertebral disc', 'cushions T1 - L5'],
  };
  for (const [line, [front, back]] of Object.entries(cases)) assert.deepEqual(parseCards(line), [{ front, back }], line);
});

test('list markers are removed at any indentation, as Word, Google Docs and PDF files paste them', () => {
  for (const marker of ['- ', '  * ', '\t• ', '•\t', '   1. ', '12) ', '\u2013 ', '\uf0b7 ', '\u00a0\u25aa\u00a0', 'o\t']) {
    assert.deepEqual(parseCards(`${marker}Distal - farther from the trunk`), [{ front: 'Distal', back: 'farther from the trunk' }], JSON.stringify(marker));
  }
  assert.deepEqual(parseCards('•\n  -  \n'), [], 'an empty list item is nothing');
  assert.deepEqual(parseCards('E. coli = a bacterium'), [{ front: 'E. coli', back: 'a bacterium' }], 'a letter and a period can be a name');
  assert.deepEqual(parseCards('os coxae = hip bone'), [{ front: 'os coxae', back: 'hip bone' }]);
});

test('lines that cannot be split are reported, not guessed', () => {
  assert.deepEqual(parseCards('Skeletal system\n\n  \nT-tubule\nFemur =\n= thigh bone'), [
    { line: 'Skeletal system' }, { line: 'T-tubule' }, { line: 'Femur =' }, { line: '= thigh bone' }]);
});
