import test from 'node:test';
import assert from 'node:assert/strict';
import { buildItems, Session, spreadDiagrams, classify, countNewToday, nextReviews, unitTerms } from '../../../js/session.js';
import { recordAnswer, isMissed, isDifficult, missedSpots } from '../../../js/progress.js';
import { buildOutline } from '../../../js/content.js';
import { studyDay, CONFIG } from '../../../js/srs.js';

const NOW = new Date(2026, 8, 1, 18).getTime();
const MIN = 60_000, DAY = 86_400_000;
const card = (id, topic = 't') => ({ id, type: 'text', topic, category: 'c', front: id, back: id });
const diagram = {
  id: 'd', topic: 't', category: 'c', title: 'D', exercises: ['label', 'occlusion'],
  hotspots: ['a', 'b', 'c'].map((id) => ({ id, answers: [id], mask: { x: 0, y: 0, w: 0.1, h: 0.1 } })),
};
const unit = { id: 'u', title: 'U', source: 'site', topics: [{ id: 't', title: 'T' }], cards: ['1', '2', '3', '4', '5', '6'].map((x) => card(x)), diagrams: [diagram] };
const own = { id: 'local:x', unitId: 'u', unitTitle: 'U', topicId: 't', topicTitle: 'T', category: 'c', front: 'f', back: 'b', answers: ['mine'], createdAt: 1 };
const build = (units, cards = []) => buildItems(units, cards, buildOutline(units, cards));
const items = build([unit], [own]);
const text = items.filter((i) => i.type === 'text' && i.source === 'site');

/** Drive a session the way the app does, saving each record. */
function step(s, progress, rating, now, spots) {
  const item = s.current(now);
  progress.set(item.key, { key: item.key, ...s.answer(item, rating, now, spots) });
  return item.key;
}

test('keys are stable and unique, one per occlusion label, and mark local cards', () => {
  const keys = items.map((i) => i.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(keys.includes('u:1') && keys.includes('u:d') && keys.includes('u:d#b') && keys.includes('local:x'));
  assert.equal(items.find((i) => i.key === 'local:x').source, 'local');
  assert.deepEqual(unitTerms(items, 'u').sort(), ['a', 'b', 'c', 'mine']);
});

test('items follow the outline, with your own cards first in their topic and in the order you wrote them', () => {
  const u = (n) => ({ id: `u${n}`, title: `Unit ${n}`, source: 'site', topics: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], cards: [card('2', 'b'), card('1', 'a')], diagrams: [] });
  const mine = (id, topicId, createdAt) => ({ ...own, id: `local:${id}`, unitId: 'u2', topicId, createdAt });
  const units = [u(10), u(2)].sort((x, y) => x.title.localeCompare(y.title, undefined, { numeric: true }));
  const keys = build(units, [mine('z', 'b', 1), mine('late', 'a', 9), mine('early', 'a', 5)]).map((i) => i.key);
  assert.deepEqual(keys, ['local:early', 'local:late', 'u2:1', 'local:z', 'u2:2', 'u10:1', 'u10:2']);
});

test('review session: daily limit on new cards, and learning cards come back', () => {
  const progress = new Map();
  const s = new Session({ mode: 'review', items: text, progress, newLimit: 3, now: NOW });
  assert.equal(s.remaining, 3);
  assert.equal(step(s, progress, 'good', NOW), 'u:1');
  step(s, progress, 'easy', NOW + MIN);
  step(s, progress, 'easy', NOW + 2 * MIN);
  assert.equal(s.current(NOW + 3 * MIN).key, 'u:1'); // shown early: nothing else is left
  step(s, progress, 'good', NOW + 3 * MIN);
  assert.equal(s.current(NOW + 4 * MIN), null);
  assert.equal(countNewToday(progress, NOW + 5 * MIN), 3);
  assert.equal(new Session({ mode: 'review', items: text, progress, newLimit: 3, now: NOW + 5 * MIN }).remaining, 0);
  assert.equal(new Session({ mode: 'review', items: text, progress, newLimit: 3, now: NOW + DAY }).remaining, 4); // 1 due + 3 new
});

test('a card left in its learning steps counts as due at once, so an interrupted session is not hidden', () => {
  const progress = new Map();
  const s = new Session({ mode: 'review', items: text, progress, newLimit: 1, now: NOW });
  step(s, progress, 'good', NOW); // due in 10 minutes
  assert.equal(classify(text, progress, NOW + MIN).due.length, 1);
  assert.equal(new Session({ mode: 'review', items: text, progress, newLimit: 1, now: NOW + MIN }).remaining, 1);
});

test('the next reviews are announced by day', () => {
  const progress = new Map();
  assert.equal(nextReviews(text, progress, NOW), null);
  const s = new Session({ mode: 'review', items: text, progress, now: NOW });
  for (const r of ['easy', 'easy', 'good', 'good']) step(s, progress, r, NOW);
  assert.deepEqual(nextReviews(text, progress, NOW), { day: studyDay(NOW, CONFIG.easyDays), count: 2 });
});

test('cram, missed and difficult never change the schedule, and ignore the new-card limit', () => {
  const progress = new Map();
  const r = new Session({ mode: 'review', items: text, progress, newLimit: 2, now: NOW });
  step(r, progress, 'again', NOW);
  step(r, progress, 'good', NOW);
  const before = JSON.stringify([...progress.values()].map((p) => p.sched));
  const s = new Session({ mode: 'cram', items: text, progress, newLimit: 0, now: NOW + MIN });
  assert.equal(s.remaining, text.length);
  let n = 0;
  while (s.current()) { step(s, progress, n++ % 3 ? 'good' : 'again', NOW + MIN); assert.ok(n < 200); }
  assert.equal(JSON.stringify([...progress.values()].map((p) => p.sched).filter(Boolean)), before);
});

test('cram: Again returns after a few cards, Hard at the end, Good and Easy finish', () => {
  const s = new Session({ mode: 'cram', items: text, progress: new Map(), now: NOW, random: () => 0.99 });
  const { progress } = s;
  const first = step(s, progress, 'again', NOW);
  assert.equal(s.queue[4], first);
  const second = step(s, progress, 'hard', NOW);
  assert.equal(s.queue.at(-1), second);
  const n = s.remaining;
  step(s, progress, 'good', NOW);
  assert.equal(s.remaining, n - 1);
  assert.deepEqual([...s.missed], [first]);
});

test('a miss stays listed until the card is right in a later session', () => {
  let st = recordAnswer(null, 'again', 100, 100);
  st = recordAnswer(st, 'good', 100, 101);
  assert.ok(isMissed(st));
  st = recordAnswer(st, 'hard', 200, 200);
  assert.ok(isMissed(st));
  st = recordAnswer(st, 'good', 200, 201);
  assert.equal(isMissed(st), false);
});

test('difficult means 3 Again or Hard in the last 8 answers', () => {
  let st = null;
  for (const r of ['again', 'hard', 'good']) st = recordAnswer(st, r, 1, 1);
  assert.equal(isDifficult(st), false);
  st = recordAnswer(st, 'hard', 1, 1);
  assert.equal(isDifficult(st), true);
  for (let i = 0; i < 6; i++) st = recordAnswer(st, 'good', 1, 1);
  assert.equal(isDifficult(st), false);
});

test('missed review of a diagram asks only for the labels that were missed', () => {
  const progress = new Map();
  const label = items.filter((i) => i.type === 'label');
  const r = new Session({ mode: 'review', items: label, progress, now: NOW });
  step(r, progress, 'hard', NOW, { a: true, b: false, c: false });
  assert.deepEqual(missedSpots(progress.get('u:d').stats, diagram), ['b', 'c']);
  assert.deepEqual([...r.missed], ['u:d']);
  const m = new Session({ mode: 'missed', items: label, progress, now: NOW + MIN });
  assert.deepEqual(m.spotsFor(m.current()).map((h) => h.id), ['b', 'c']);
  step(m, progress, 'again', NOW + MIN, { b: true, c: false });
  assert.deepEqual(m.spotsFor(m.current()).map((h) => h.id), ['c']);
});

test('a diagram that comes back in the same session asks only for what was still wrong', () => {
  const label = items.filter((i) => i.type === 'label');
  for (const mode of ['review', 'cram']) {
    const progress = new Map();
    const s = new Session({ mode, items: label, progress, now: NOW });
    const asks = () => s.spotsFor(s.current(NOW + MIN)).map((h) => h.id);
    assert.deepEqual(asks(), ['a', 'b', 'c']);
    step(s, progress, 'again', NOW, { a: true, b: false, c: false });
    assert.deepEqual(asks(), ['b', 'c']);
    step(s, progress, 'again', NOW, { b: true, c: false });
    assert.deepEqual(asks(), ['c']);
    s.undo();
    assert.deepEqual(asks(), ['b', 'c'], 'undo goes back a step');
    step(s, progress, 'hard', NOW, { b: true, c: true });
    assert.deepEqual(asks(), ['a', 'b', 'c'], 'once everything was right, the next round is a full one');
  }
});

test('a missed label that a unit update removed does not keep the diagram on the missed list', () => {
  const progress = new Map();
  const label = (d) => build([{ ...unit, cards: [], diagrams: [d] }]).filter((i) => i.type === 'label');
  step(new Session({ mode: 'review', items: label(diagram), progress, now: NOW }), progress, 'hard', NOW, { a: true, b: true, c: false });
  assert.equal(classify(label(diagram), progress, NOW).missed.length, 1);
  assert.equal(classify(label({ ...diagram, hotspots: diagram.hotspots.slice(0, 2) }), progress, NOW).missed.length, 0);
});

test('undo restores the card, the counts and the previous record', () => {
  for (const mode of ['review', 'cram']) {
    const progress = new Map();
    const s = new Session({ mode, items: text, progress, now: NOW });
    const n = s.remaining;
    const key = step(s, progress, 'again', NOW);
    const u = s.undo();
    assert.deepEqual([u.key, u.prev.sched, u.prev.stats], [key, null, null]);
    assert.deepEqual([s.remaining, s.tally.again, s.answered, s.current(NOW).key], [n, 0, 0, key]);
    assert.equal(s.missed.size, 0, 'a mistaken Again is not offered for practice at the end');
    assert.equal(s.undo(), null);
  }
});

test('undo history stays short in a very long cram', () => {
  const progress = new Map();
  const s = new Session({ mode: 'cram', items: text, progress, now: NOW });
  for (let i = 0; i < 60; i++) step(s, progress, 'again', NOW);
  assert.equal(s.history.length, 20);
});

test('occlusion cards of one diagram are kept apart when other cards are available', () => {
  const occ = items.filter((i) => i.type === 'occlusion');
  const out = spreadDiagrams([...occ, ...text]);
  assert.equal(out.length, occ.length + text.length);
  for (let i = 1; i < 5; i++) assert.ok(!(out[i].diagram && out[i].diagram === out[i - 1].diagram));
});

test('classify ignores progress for cards that no longer exist', () => {
  const progress = new Map([['u:gone', { sched: { due: 0, state: 'review' }, stats: null }]]);
  assert.equal(classify(items, progress, NOW).due.length, 0);
});

test('practice can be saved as plain data and continued exactly where it stopped', () => {
  const progress = new Map();
  const s = new Session({ mode: 'cram', items, progress, now: NOW });
  for (const r of ['good', 'again', 'hard']) step(s, progress, r, NOW);
  const saved = JSON.parse(JSON.stringify(s.save()));
  const back = Session.resume(saved, items, progress, NOW + 60 * MIN);
  assert.deepEqual([back.queue, back.answered, back.tally, back.id], [s.queue, 3, s.tally, s.id]);
  assert.equal(Session.resume(saved, items, progress, NOW + 3 * DAY), null, 'too old');
  assert.equal(Session.resume({ ...saved, keys: ['u:gone'] }, items, progress, NOW), null, 'nothing left of it');
  assert.equal(Session.resume(null, items, progress, NOW), null);
});

test('a review continues with its own cards on the same day only', () => {
  const progress = new Map();
  const s = new Session({ mode: 'review', items: text.slice(0, 3), progress, now: NOW });
  const saved = JSON.parse(JSON.stringify(s.save()));
  step(s, progress, 'easy', NOW);
  const back = Session.resume(saved, items, progress, NOW + MIN);
  assert.deepEqual(back.queue, ['u:2', 'u:3']);
  assert.equal(Session.resume(saved, items, progress, NOW + DAY), null);
});

test('content can change under a running session', () => {
  const progress = new Map();
  const s = new Session({ mode: 'cram', items: text, progress, now: NOW, random: () => 0.99 });
  const [first, second] = s.queue;
  step(s, progress, 'again', NOW);
  const changed = text.filter((i) => i.key !== second).map((i) => (i.key === first ? { ...i, card: { ...i.card, back: 'new text' } } : i));
  s.refresh(changed);
  assert.equal(s.queue.includes(second), false, 'a deleted card leaves the queue');
  assert.equal(s.items.get(first).card.back, 'new text');
  const u = s.undo();
  assert.equal(u.key, first);
  assert.equal(s.queue.includes(second), false, 'undo does not bring a deleted card back');
});

test('half a school year: every card stays in rotation and the daily load stays reasonable', () => {
  // Six units of 100 cards, a new one every three weeks, 20 new cards a day, no studying at
  // weekends, and a student who forgets about one card in eight.
  const unitNo = (n) => ({ ...unit, id: `u${n}`, title: `Unit ${n}`, diagrams: [], cards: Array.from({ length: 100 }, (_, i) => card(`c${i}`)) });
  let seed = 7;
  const random = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const progress = new Map(), loads = [];
  for (let day = 0; day < 126; day++) {
    if (day % 7 > 4) continue;
    const have = build(Array.from({ length: 1 + Math.floor(day / 21) }, (_, i) => unitNo(i + 1)));
    let now = new Date(2026, 8, 1 + day, 16).getTime();
    const s = new Session({ mode: 'review', items: have, progress, now, random });
    let n = 0;
    for (let item = s.current(now); item; item = s.current(now)) {
      const r = random();
      progress.set(item.key, { key: item.key, ...s.answer(item, r < 0.12 ? 'again' : r < 0.2 ? 'hard' : r < 0.92 ? 'good' : 'easy', now) });
      now += 8000;
      assert.ok(++n < 1500, `day ${day} does not end`);
    }
    loads.push(n);
    assert.equal(classify(have, progress, now).due.length, 0, 'a finished day leaves nothing due');
  }
  assert.equal(progress.size, 600);
  const horizon = studyDay(new Date(2026, 8, 127, 16).getTime(), CONFIG.maxIntervalDays);
  for (const p of progress.values()) assert.ok(p.sched.due <= horizon && p.sched.interval >= 1);
  loads.sort((a, b) => a - b);
  assert.ok(loads[loads.length >> 1] < 80 && loads.at(-1) < 200, `typical ${loads[loads.length >> 1]}, heaviest ${loads.at(-1)}`);
});
