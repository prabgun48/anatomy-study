// Turns content into study items and runs a study session. No storage, no UI.
import { schedule, isDue, studyDay } from './srs.js';
import { recordAnswer, isMissed, isDifficult, missedSpots } from './progress.js';

const LEARN_AHEAD = 20 * 60_000;       // show a waiting learning card early when nothing else is left
const UNDO_STEPS = 20;
const RESUME_WITHIN = 48 * 3_600_000;  // how long unfinished practice can be continued

/**
 * Flatten units and local cards into study items, in the order of the outline.
 * Within a topic, the student's own cards come first.
 * Keys are the permanent identity of a card's progress:
 *   unit:card            text and image cards
 *   unit:diagram         labeling exercise (the whole diagram)
 *   unit:diagram#spot    one image-occlusion card per hidden label
 *   local:uuid           cards made in the app
 */
export function buildItems(units, localCards, outline) {
  const items = [];
  for (const u of units) {
    const base = { unitId: u.id, source: u.source };
    for (const c of u.cards) {
      items.push({ ...base, key: `${u.id}:${c.id}`, type: c.type, topicId: c.topic, category: c.category, card: c });
    }
    for (const d of u.diagrams) {
      const common = { ...base, topicId: d.topic, category: d.category, diagram: d };
      if (d.exercises.includes('label')) items.push({ ...common, key: `${u.id}:${d.id}`, type: 'label' });
      if (d.exercises.includes('occlusion')) {
        for (const h of d.hotspots.filter((x) => x.mask)) {
          items.push({ ...common, key: `${u.id}:${d.id}#${h.id}`, type: 'occlusion', hotspot: h });
        }
      }
    }
  }
  for (const c of [...localCards].sort((a, b) => a.createdAt - b.createdAt)) {
    items.push({ key: c.id, type: 'text', unitId: c.unitId, topicId: c.topicId, category: c.category, source: 'local', card: c });
  }
  const place = new Map(outline.flatMap((u, i) => u.topics.map((t, j) => [`${u.id}/${t.id}`, i * 1000 + j])));
  const rank = (x) => place.get(`${x.unitId}/${x.topicId}`) + (x.source === 'local' ? 0 : 0.5);
  return items.sort((a, b) => rank(a) - rank(b));
}

/** Every accepted answer in a unit, used to spot answers that name a different structure. */
export function unitTerms(items, unitId) {
  const terms = new Set();
  for (const i of items) {
    if (i.unitId !== unitId) continue;
    (i.card?.answers ?? []).forEach((a) => terms.add(a));
    (i.diagram?.hotspots ?? []).forEach((h) => h.answers.forEach((a) => terms.add(a)));
  }
  return [...terms];
}

export function shuffle(list, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Avoid back-to-back cards from one diagram, whose visible labels would give answers away. */
export function spreadDiagrams(list) {
  const rest = [...list], out = [];
  while (rest.length) {
    const last = out.at(-1)?.diagram;
    const i = last ? rest.findIndex((x) => x.diagram !== last) : 0;
    out.push(...rest.splice(Math.max(i, 0), 1));
  }
  return out;
}

export function countNewToday(progress, now) {
  const start = studyDay(now);
  let n = 0;
  for (const p of progress.values()) if (p.sched?.introduced >= start) n++;
  return n;
}

/** Due now. Cards in the short learning steps count a little early, because a session shows them early. */
const isReady = (s, now) => isDue(s, s?.state === 'review' ? now : now + LEARN_AHEAD);

/** Split items into what each study mode would use. */
export function classify(items, progress, now) {
  const get = (i) => progress.get(i.key);
  return {
    due: items.filter((i) => isReady(get(i)?.sched, now)),
    fresh: items.filter((i) => !get(i)?.sched),
    missed: items.filter((i) => isMissed(get(i)?.stats, i.diagram)),
    difficult: items.filter((i) => isDifficult(get(i)?.stats)),
  };
}

/** The next day that has reviews, and how many: { day, count }, or null when nothing is scheduled. */
export function nextReviews(items, progress, now) {
  const days = items.map((i) => progress.get(i.key)?.sched)
    .filter((s) => s && !isReady(s, now)).map((s) => studyDay(s.due));
  if (!days.length) return null;
  const day = Math.min(...days);
  return { day, count: days.filter((d) => d === day).length };
}

/**
 * mode: 'review' follows and updates the schedule.
 *       'cram' | 'missed' | 'difficult' are practice: they never touch it.
 * The queue holds keys, so content can change under a running session and the
 * whole state can be saved as plain data.
 */
export class Session {
  constructor({ mode, items, progress, newLimit = 20, now = Date.now(), random = Math.random }) {
    this.mode = mode;
    this.id = now;
    this.newLimit = newLimit;
    this.progress = progress;       // Map key -> { sched, stats }, owned by the store
    this.items = new Map(items.map((i) => [i.key, i]));
    this.answered = 0;
    this.tally = { again: 0, hard: 0, good: 0, easy: 0 };
    this.missed = new Set();        // keys missed in this session
    this.retry = new Map();         // diagram key -> labels still wrong in this session
    this.history = [];
    this.forced = null;             // key to show again right after an undo
    this.waiting = [];              // review mode: [{ key, due }] cards in learning steps

    const mix = (list) => spreadDiagrams(shuffle(list, random));
    const groups = classify(items, progress, now);
    let queue;
    if (mode === 'review') {
      const sched = (i) => progress.get(i.key)?.sched;
      const inSteps = (i) => sched(i) && sched(i).state !== 'review';
      this.waiting = items.filter(inSteps).map((i) => ({ key: i.key, due: sched(i).due }));
      const room = Math.max(0, newLimit - countNewToday(progress, now));
      queue = [
        ...mix(groups.due.filter((i) => !inSteps(i))),
        ...spreadDiagrams(groups.fresh.slice(0, room)), // new cards keep the unit's order
      ];
    } else {
      queue = mix(mode === 'cram' ? items : groups[mode]);
    }
    this.queue = queue.map((i) => i.key);
    this.total = this.remaining;
  }

  get remaining() { return this.queue.length + this.waiting.length; }

  /** The item to show now, or null when the session is finished. Does not change any state. */
  current(now = Date.now()) {
    const soonest = this.waiting.reduce((a, b) => (!a || b.due < a.due ? b : a), null);
    const key = this.forced
      ?? (soonest && soonest.due <= now ? soonest.key : null)
      ?? this.queue[0]
      ?? (soonest && soonest.due <= now + LEARN_AHEAD ? soonest.key : null);
    return key ? this.items.get(key) : null;
  }

  /**
   * Labels to ask for in a labeling exercise. A diagram that comes back in the same session asks
   * only for the labels that were still wrong, and missed review only for the missed ones.
   */
  spotsFor(item) {
    const all = item.diagram.hotspots;
    const ids = this.retry.get(item.key)
      ?? (this.mode === 'missed' ? missedSpots(this.progress.get(item.key)?.stats, item.diagram) : []);
    const some = all.filter((h) => ids.includes(h.id));
    return some.length ? some : all;
  }

  /** Apply a rating. Returns the new { sched, stats } record for the caller to save. */
  answer(item, rating, now = Date.now(), spots = null) {
    const { key } = item;
    const prev = this.progress.get(key) ?? { sched: null, stats: null };
    this.history.push({
      key, prev, queue: [...this.queue], waiting: [...this.waiting], tally: { ...this.tally },
      retry: new Map(this.retry), missed: new Set(this.missed),
    });
    if (this.history.length > UNDO_STEPS) this.history.shift();
    this.forced = null;
    this.queue = this.queue.filter((k) => k !== key);
    this.waiting = this.waiting.filter((w) => w.key !== key);
    this.answered += 1;
    this.tally[rating] += 1;
    const wrong = Object.keys(spots ?? {}).filter((id) => !spots[id]);
    if (wrong.length) this.retry.set(key, wrong); else this.retry.delete(key);
    if (rating === 'again' || wrong.length) this.missed.add(key);

    const next = {
      sched: prev.sched,
      stats: recordAnswer(prev.stats, rating, this.id, now, spots),
    };
    if (this.mode === 'review') {
      next.sched = schedule(prev.sched, rating, now);
      if (next.sched.state !== 'review') this.waiting.push({ key, due: next.sched.due });
    } else if (rating === 'again') {
      this.queue.splice(Math.min(4, this.queue.length), 0, key); // back after a few cards
    } else if (rating === 'hard') {
      this.queue.push(key);                                      // back at the end
    }
    return next;
  }

  /** Reverse the last answer. Returns { key, prev } so the caller can restore storage. */
  undo() {
    const h = this.history.pop();
    if (!h) return null;
    this.queue = h.queue.filter((k) => this.items.has(k));
    this.waiting = h.waiting.filter((w) => this.items.has(w.key));
    this.forced = h.key; // show it again right away, whatever else is waiting
    this.tally = h.tally;
    this.retry = h.retry;
    this.missed = h.missed;
    this.answered -= 1;
    return { key: h.key, prev: h.prev };
  }

  /** Take over changed content, for example after a card was edited or deleted. */
  refresh(items) {
    const latest = new Map(items.map((i) => [i.key, i]));
    const exists = (key) => latest.has(key);
    this.items = new Map([...this.items.keys()].filter(exists).map((k) => [k, latest.get(k)]));
    this.queue = this.queue.filter(exists);
    this.waiting = this.waiting.filter((w) => exists(w.key));
    this.history = this.history.filter((h) => exists(h.key));
    if (this.forced && !exists(this.forced)) this.forced = null;
  }

  /** Plain data for continuing later. A review needs only its scope; the rest follows from progress. */
  save() {
    const { mode, id, newLimit, answered, tally, total } = this;
    return { mode, id, newLimit, answered, tally, total, keys: mode === 'review' ? [...this.items.keys()] : this.queue };
  }

  /** Rebuild a saved session, or return null when it is too old or nothing is left of it. */
  static resume(saved, items, progress, now = Date.now()) {
    if (!saved) return null;
    const recent = saved.mode === 'review' ? studyDay(saved.id) === studyDay(now) : now - saved.id < RESUME_WITHIN;
    if (!recent) return null;
    const keys = new Set(saved.keys);
    const { mode, newLimit, id, answered, tally, total } = saved;
    const s = new Session({ mode, newLimit, progress, now, items: items.filter((i) => keys.has(i.key)) });
    if (mode !== 'review') s.queue = saved.keys.filter((k) => s.items.has(k));
    Object.assign(s, { id, answered, tally: { ...tally }, total: Math.max(total, s.remaining) });
    return s.remaining ? s : null;
  }
}
