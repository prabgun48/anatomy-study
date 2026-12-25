// Home: what is waiting, what to study, and practice.
import { h, plural } from '../dom.js';
import { store } from '../store.js';
import { state, savedSession, TYPE_NAMES } from '../state.js';
import { classify, countNewToday, nextReviews, Session } from '../session.js';
import { studyDay } from '../srs.js';
import { backupStatus } from '../transfer.js';
import { saveBackup, chooseFiles } from './data.js';
import { MODE_NAMES, backupText } from './session.js';

const MORE_NEW = 10;   // extra new cards offered after the daily limit
const FOLD_ABOVE = 3;  // with more units than this, they start folded

// Filters hold what is switched OFF, so new categories start switched on. They reset on reload.
const off = { categories: new Set(), types: new Set() };
let filtersOpen = false;
const pathOf = (unitId, topicId) => `${unitId}/${topicId}`;

export function studyView({ go, redraw, refresh }) {
  if (!state.items.length) return emptyView();

  const now = Date.now();
  const { progress } = store;
  const unselected = new Set(store.get('unselected'));
  const save = () => { store.set('unselected', [...unselected]); redraw(); };

  const allPaths = state.outline.flatMap((u) => u.topics.map((t) => pathOf(u.id, t.id)));
  const inTopics = state.items.filter((i) => !unselected.has(pathOf(i.unitId, i.topicId)));
  const chosen = inTopics.filter((i) => !off.categories.has(i.category) && !off.types.has(i.type));
  const groups = classify(chosen, progress, now);
  const due = groups.due.length;
  const learnedToday = countNewToday(progress, now);
  const fresh = Math.min(groups.fresh.length, Math.max(0, store.get('newPerDay') - learnedToday));
  const more = Math.min(MORE_NEW, groups.fresh.length - fresh);

  const begin = (session) => { if (session?.remaining) { state.session = session; go('#/session'); } };
  const start = (mode, newLimit = store.get('newPerDay')) =>
    begin(new Session({ mode, items: chosen, progress, newLimit, now: Date.now() }));
  const includeAll = () => { unselected.clear(); off.categories.clear(); off.types.clear(); save(); };

  // ----- what is waiting -----
  const startButton = (label, onclick) => h('button', { type: 'button', class: 'primary big', id: 'mode-review', onclick }, label, h('kbd', {}, 'S'));
  let title, detail, action;
  if (!chosen.length) {
    [title, detail] = ['Nothing selected', 'Tick a unit or topic below.'];
  } else if (due + fresh) {
    title = `${plural(due + fresh, 'card')} to review`;
    detail = !fresh ? 'All due now.' : !due ? 'All new.' : `${due} due and ${fresh} new.`;
    action = startButton('Start review', () => start('review'));
  } else {
    title = more ? 'Done for today' : 'All caught up';
    const next = nextReviews(chosen, progress, now);
    detail = [
      more && `You have learned ${plural(learnedToday, 'new card')} today. ${groups.fresh.length} more are waiting.`,
      next && `${plural(next.count, 'card')} ${next.count === 1 ? 'comes' : 'come'} back ${dayName(next.day, now)}.`,
    ].filter(Boolean).join(' ');
    if (more) action = startButton(`Learn ${more} more`, () => start('review', learnedToday + more));
  }
  const hiddenDue = classify(state.items, progress, now).due.length - due;
  const onTopics = allPaths.filter((p) => !unselected.has(p)).length;
  const filtered = off.categories.size + off.types.size > 0;
  const backup = backupStatus({ lastBackup: store.get('lastBackup'), progress, cardRecords: store.cardRecords, now });

  const band = h('section', { class: 'band' },
    h('div', {}, h('h1', {}, title),
      h('p', { class: 'panel-sum' }, detail,
        chosen.length > 0 && onTopics < allPaths.length && ` From ${onTopics} of ${allPaths.length} topics.`,
        filtered && ' Some categories or exercises are switched off.')),
    action);
  const notes = [
    hiddenDue > 0 && note(`${plural(hiddenDue, 'more card is', 'more cards are')} due outside your selection.`, 'Include everything', includeAll),
    store.isNew && note('New on this device? If you have studied somewhere else, restore your backup first.', 'Restore a backup', () => chooseFiles(refresh)),
    backup.due && note(backupText(backup), 'Save a backup', async () => { await saveBackup(); redraw(); }),
  ];

  // ----- outline -----
  const counts = (items) => {
    const c = classify(items, progress, now);
    return h('span', { class: 'counts' }, [
      ['due', c.due.length], ['new', c.fresh.length], ['missed', c.missed.length],
    ].map(([name, n]) => h('span', { class: `count ${name} ${n ? '' : 'zero'}` }, h('b', {}, String(n)), ` ${name}`)));
  };
  const only = (name, paths) => h('button', {
    type: 'button', class: 'quiet only', 'aria-label': `Study only ${name}`,
    onclick: () => {
      allPaths.forEach((p) => unselected.add(p));
      paths.forEach((p) => unselected.delete(p));
      save();
      document.getElementById('mode-review')?.focus(); // the next thing to do, so Enter starts it
    },
  }, 'Only');
  const folds = store.get('folds');
  const outline = state.outline.map((u) => {
    const items = state.items.filter((i) => i.unitId === u.id);
    const paths = u.topics.map((t) => pathOf(u.id, t.id));
    const on = paths.filter((p) => !unselected.has(p)).length;
    const box = h('input', {
      type: 'checkbox', checked: on > 0, 'aria-label': `Study ${u.title}`,
      onchange: () => { paths.forEach((p) => (box.checked ? unselected.delete(p) : unselected.add(p))); save(); },
    });
    box.indeterminate = on > 0 && on < paths.length;
    const open = folds[u.id] ?? state.outline.length <= FOLD_ABOVE;
    return h('section', { class: 'unit' },
      h('div', { class: 'unit-head' }, box,
        h('button', {
          type: 'button', class: 'fold', 'aria-expanded': String(open),
          onclick: () => { store.set('folds', { ...folds, [u.id]: !open }); redraw(); },
        }, h('h2', {}, u.title)),
        counts(items), only(u.title, paths)),
      open && h('ul', { class: 'topics' }, u.topics.map((t) => {
        const path = pathOf(u.id, t.id);
        return h('li', {}, h('label', {},
          h('input', {
            type: 'checkbox', checked: !unselected.has(path),
            onchange: (e) => { if (e.target.checked) unselected.delete(path); else unselected.add(path); save(); },
          }),
          h('span', { class: 'topic-name' }, t.title),
          h('span', { class: 'leader' }),
          counts(items.filter((i) => i.topicId === t.id))), only(t.title, [path]));
      })));
  });

  // ----- practice and filters -----
  const unfinished = savedSession();
  const mode = (id, key, label, n) => h('button', {
    type: 'button', class: 'mode', id: `mode-${id}`, disabled: !n, onclick: () => start(id),
  }, h('span', {}, label), h('span', { class: 'mode-n' }, String(n)), h('kbd', {}, key));
  const chips = (name, set, values, label = (v) => v) => values.length > 1 && h('fieldset', { class: 'chips' },
    h('legend', {}, name),
    values.map((v) => h('label', { class: 'chip' }, h('input', {
      type: 'checkbox', checked: !set.has(v),
      onchange: (e) => { if (e.target.checked) set.delete(v); else set.add(v); redraw(); },
    }), h('span', {}, label(v)))));
  const categories = [...new Set(inTopics.map((i) => i.category))].sort();
  const types = Object.keys(TYPE_NAMES).filter((t) => inTopics.some((i) => i.type === t));

  const el = h('div', { class: 'study' },
    band,
    h('div', { class: 'notes' }, notes),
    h('div', { class: 'outline' },
      h('div', { class: 'outline-head' }, h('h2', {}, 'What to study'),
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'quiet', onclick: () => { unselected.clear(); save(); } }, 'Select all'),
          h('button', { type: 'button', class: 'quiet', onclick: () => { allPaths.forEach((p) => unselected.add(p)); save(); } }, 'Clear'))),
      outline),
    h('aside', { class: 'panel' },
      h('h2', {}, 'Practice'),
      h('p', { class: 'tip' }, 'Never changes when a card is due.'),
      unfinished && unfinished.mode !== 'review' && h('button', { type: 'button', class: 'mode continue', id: 'continue', onclick: () => begin(unfinished) },
        h('span', {}, `Continue: ${MODE_NAMES[unfinished.mode].toLowerCase()}`), h('span', { class: 'mode-n' }, `${unfinished.remaining} left`)),
      mode('cram', 'C', 'Cram everything selected', chosen.length),
      mode('missed', 'M', 'Missed cards', groups.missed.length),
      mode('difficult', 'D', 'Difficult cards', groups.difficult.length),
      h('details', { class: 'filters', open: filtersOpen || filtered, ontoggle: (e) => { filtersOpen = e.target.open; } },
        h('summary', {}, filtered ? 'Filters (on)' : 'Filters'),
        chips('Categories', off.categories, categories),
        chips('Exercises', off.types, types, (t) => TYPE_NAMES[t]))));

  return {
    el,
    focus: () => (action ?? document.getElementById('view')).focus({ preventScroll: true }), // Enter starts the review
    onkey: (e) => {
      const id = { s: 'review', c: 'cram', m: 'missed', d: 'difficult' }[e.key.toLowerCase()];
      if (id) { el.querySelector(`#mode-${id}`)?.click(); return true; }
      return false;
    },
    /** Called every minute and when the tab is looked at again. */
    tick: () => { if (classify(chosen, progress, Date.now()).due.length !== due || studyDay(Date.now()) !== studyDay(now)) redraw(); },
  };
}

const note = (text, label, onclick) => h('p', { class: 'warn' }, `${text} `, h('button', { type: 'button', class: 'link', onclick }, label));

function dayName(day, now) {
  if (day === studyDay(now, 1)) return 'tomorrow';
  return `on ${new Date(day).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}`;
}

function emptyView() {
  if (state.problems.length) {
    return h('div', { class: 'empty' }, h('h1', {}, 'Your units did not load'),
      h('p', {}, state.problems.some((p) => p.offline) ? 'The connection dropped. ' : `${state.problems[0].message} `,
        'Your progress and your own cards are safe on this device.'),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'primary', onclick: () => location.reload() }, 'Try again'),
        h('a', { class: 'button secondary', href: '#/data' }, 'See what is wrong')));
  }
  return h('div', { class: 'empty' }, h('h1', {}, 'Nothing to study yet'),
    h('p', {}, 'Add a unit, restore a backup, or write your first card.'),
    h('div', { class: 'actions' }, h('a', { class: 'button primary', href: '#/data' }, 'Add a unit or restore a backup'),
      h('a', { class: 'button secondary', href: '#/cards/new' }, 'Write a card')));
}
