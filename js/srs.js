// Spaced repetition scheduler: SM-2 with short learning steps.
// Pure functions, no storage and no UI. Documented in docs/SCHEDULING.md.

export const CONFIG = {
  learningSteps: [1, 10],   // minutes, for new cards
  relearningSteps: [10],    // minutes, after forgetting a review card
  graduatingDays: 1,        // first interval after finishing the steps with Good
  easyDays: 4,              // first interval when a new card is rated Easy
  startEase: 2.5,
  minEase: 1.3,
  hardFactor: 1.2,
  easyBonus: 1.3,
  easeChange: { again: -0.2, hard: -0.15, good: 0, easy: 0.15 },
  maxIntervalDays: 180,     // keeps every card returning within a school year
  rolloverHour: 4,          // a study "day" starts at 4:00 local time
};

export const RATINGS = ['again', 'hard', 'good', 'easy'];

const MIN = 60_000;

/** Timestamp of the start of the study day containing `ts`, moved by `offset` days. */
export function studyDay(ts, offset = 0) {
  const d = new Date(ts);
  if (d.getHours() < CONFIG.rolloverHour) d.setDate(d.getDate() - 1);
  d.setDate(d.getDate() + offset); // calendar arithmetic, so clock changes are safe
  d.setHours(CONFIG.rolloverHour, 0, 0, 0);
  return d.getTime();
}

const daysBetween = (a, b) => Math.round((studyDay(b) - studyDay(a)) / 86_400_000);
const clampDays = (n) => Math.min(CONFIG.maxIntervalDays, Math.max(1, Math.round(n)));

/**
 * Return the next schedule for a card. `prev` is null for a card never studied.
 * The input object is never modified.
 */
export function schedule(prev, rating, now) {
  if (!RATINGS.includes(rating)) throw new Error(`Unknown rating: ${rating}`);
  const s = prev ? { ...prev } : {
    state: 'learning', step: 0, due: now, interval: 0,
    ease: CONFIG.startEase, reps: 0, lapses: 0, introduced: now,
  };
  s.reps += 1;
  s.lastReview = now;
  s.updatedAt = now;

  if (s.state === 'review') return reviewStep(s, rating, now);
  return learningStep(s, rating, now);
}

function learningStep(s, rating, now) {
  const relearning = s.state === 'relearning';
  const steps = relearning ? CONFIG.relearningSteps : CONFIG.learningSteps;
  if (rating === 'again') {
    s.step = 0;
    s.due = now + steps[0] * MIN;
  } else if (rating === 'hard') {
    // Repeat this step. On the first of several steps, wait halfway to the next one.
    const wait = s.step === 0 && steps.length > 1 ? (steps[0] + steps[1]) / 2 : steps[s.step];
    s.due = now + wait * MIN;
  } else if (rating === 'good' && s.step + 1 < steps.length) {
    s.step += 1;
    s.due = now + steps[s.step] * MIN;
  } else {
    const base = relearning ? s.interval : CONFIG.graduatingDays;
    const easy = relearning ? s.interval + 1 : CONFIG.easyDays;
    toReview(s, rating === 'easy' ? easy : base, now);
  }
  return s;
}

function reviewStep(s, rating, now) {
  const oldEase = s.ease;
  s.ease = Math.max(CONFIG.minEase, +(s.ease + CONFIG.easeChange[rating]).toFixed(2));
  if (rating === 'again') {
    s.state = 'relearning';
    s.step = 0;
    s.lapses += 1;
    s.interval = 1;
    s.due = now + CONFIG.relearningSteps[0] * MIN;
    return s;
  }
  const late = Math.max(0, daysBetween(s.due, now)); // credit for remembering while overdue
  const hard = Math.max(s.interval + 1, Math.round(s.interval * CONFIG.hardFactor));
  const good = Math.max(hard + 1, Math.round((s.interval + late / 2) * oldEase));
  const easy = Math.max(good + 1, Math.round((s.interval + late) * oldEase * CONFIG.easyBonus));
  toReview(s, { hard, good, easy }[rating], now);
  return s;
}

function toReview(s, days, now) {
  s.state = 'review';
  s.step = 0;
  s.interval = clampDays(days);
  s.due = studyDay(now, s.interval);
}

export const isDue = (s, now) => Boolean(s) && s.due <= now;

/** Text such as "10 min" or "3 days" for each rating button. */
export function previewLabels(prev, now) {
  return Object.fromEntries(RATINGS.map((r) => {
    const next = schedule(prev, r, now);
    if (next.state === 'review') return [r, next.interval === 1 ? '1 day' : `${next.interval} days`];
    return [r, `${Math.max(1, Math.round((next.due - now) / MIN))} min`];
  }));
}
