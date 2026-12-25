import test from 'node:test';
import assert from 'node:assert/strict';
import { schedule, studyDay, previewLabels, isDue, CONFIG, RATINGS } from '../../../js/srs.js';

const MIN = 60_000;
const at = (d, h = 18, m = 0) => new Date(2026, 8, d, h, m).getTime(); // September 2026, local time
const learn = (now) => schedule(schedule(null, 'good', now), 'good', now + 10 * MIN);

test('new card: Good, Good graduates to one day, due at 4:00 the next morning', () => {
  const a = schedule(null, 'good', at(1));
  assert.equal(a.state, 'learning');
  assert.equal(a.due, at(1) + 10 * MIN);
  const b = schedule(a, 'good', a.due);
  assert.equal(b.state, 'review');
  assert.equal(b.interval, 1);
  assert.equal(b.due, at(2, 4));
});

test('new card: Again waits 1 min, Hard 6 min (5.5), Easy skips to 4 days', () => {
  assert.equal(schedule(null, 'again', at(1)).due, at(1) + MIN);
  assert.equal(schedule(null, 'hard', at(1)).due, at(1) + 5.5 * MIN);
  const e = schedule(null, 'easy', at(1));
  assert.deepEqual([e.state, e.interval, e.due], ['review', 4, at(5, 4)]);
});

test('Hard in learning repeats the step; Again returns to the first', () => {
  const second = schedule(null, 'good', at(1));
  const hard = schedule(second, 'hard', at(1));
  assert.deepEqual([hard.step, hard.due], [1, at(1) + 10 * MIN]);
  assert.equal(schedule(second, 'again', at(1)).step, 0);
});

test('review: intervals grow in the order Hard < Good < Easy, and by the documented amounts', () => {
  const s = { ...learn(at(1)), interval: 10, due: at(11, 4) };
  const [hard, good, easy] = ['hard', 'good', 'easy'].map((r) => schedule(s, r, at(11)));
  assert.deepEqual([hard.interval, good.interval, easy.interval], [12, 25, 33]);
  assert.deepEqual([hard.ease, good.ease, easy.ease], [2.35, 2.5, 2.65]);
});

test('ordering holds for every small interval at minimum ease', () => {
  for (let i = 1; i < 60; i++) {
    const s = { ...learn(at(1)), interval: i, ease: CONFIG.minEase, due: at(1) };
    const [h, g, e] = ['hard', 'good', 'easy'].map((r) => schedule(s, r, at(1)).interval);
    assert.ok(i < h && h < g && g < e, `interval ${i}: ${h} ${g} ${e}`);
  }
});

test('forgetting: 10 minute relearning step, interval back to 1 day, ease down once', () => {
  const s = { ...learn(at(1)), interval: 40, due: at(11, 4) };
  const lapse = schedule(s, 'again', at(11));
  assert.deepEqual([lapse.state, lapse.lapses, lapse.ease, lapse.due], ['relearning', 1, 2.3, at(11) + 10 * MIN]);
  const again = schedule(lapse, 'again', at(11, 18, 10));
  assert.deepEqual([again.lapses, again.ease], [1, 2.3]);
  const back = schedule(again, 'good', at(11, 18, 20));
  assert.deepEqual([back.state, back.interval, back.due], ['review', 1, at(12, 4)]);
});

test('ease never drops below the minimum and intervals never pass the cap', () => {
  let s = { ...learn(at(1)), interval: 5 };
  for (let i = 0; i < 20; i++) s = schedule({ ...s, state: 'review' }, 'again', at(2));
  assert.equal(s.ease, CONFIG.minEase);
  const big = { ...learn(at(1)), interval: 170, due: at(1) };
  assert.equal(schedule(big, 'easy', at(1)).interval, CONFIG.maxIntervalDays);
});

test('late reviews get credit for the extra days', () => {
  const s = { ...learn(at(1)), interval: 4, due: at(5, 4) };
  assert.equal(schedule(s, 'good', at(5)).interval, 10);
  assert.equal(schedule(s, 'good', at(9)).interval, 15); // (4 + 4/2) * 2.5
});

test('study day rolls over at 4:00, including across a clock change', () => {
  assert.equal(studyDay(at(2, 3, 59)), at(1, 4));
  assert.equal(studyDay(at(2, 4)), at(2, 4));
  const beforeChange = new Date(2026, 9, 31, 20).getTime(); // US clocks change 1 Nov 2026
  assert.equal(new Date(studyDay(beforeChange, 3)).getHours(), 4);
});

test('input is not modified, isDue handles new cards, bad ratings throw', () => {
  const s = Object.freeze(learn(at(1)));
  RATINGS.forEach((r) => schedule(s, r, at(2)));
  assert.equal(isDue(null, at(1)), false);
  assert.throws(() => schedule(null, 'perfect', at(1)));
  assert.deepEqual(previewLabels(null, at(1)), { again: '1 min', hard: '6 min', good: '10 min', easy: '4 days' });
});
