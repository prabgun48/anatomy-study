// A study session: one exercise at a time, then a rating.
import { h, plural, toast } from '../dom.js';
import { store, explain } from '../store.js';
import { state, placeName, acceptAnswer, SOURCE_NAMES } from '../state.js';
import { previewLabels, RATINGS } from '../srs.js';
import { unitTerms, Session } from '../session.js';
import { backupStatus } from '../transfer.js';
import { renderExercise } from '../exercises.js';
import { saveBackup } from './data.js';

export const MODE_NAMES = { review: 'Review', cram: 'Cram', missed: 'Missed cards', difficult: 'Difficult cards' };
const PRACTICE_LABELS = { again: 'in a few cards', hard: 'at the end', good: 'done', easy: 'done' };
const NAMES = { again: 'Again', hard: 'Hard', good: 'Good', easy: 'Easy' };
const BOUNCE = 250; // ms in which a repeated keypress is taken for an accident

export function sessionView({ go }) {
  let s = state.session;
  let item = null, revealed = null, busy = false;
  let shownAt = 0, revealedAt = 0;

  const mode = h('strong', {});
  const left = h('span', { class: 'left' });
  const bar = h('div', { class: 'progress' }, h('i', {}));
  const place = h('div', { class: 'place' });
  const stage = h('div', { class: 'stage' });
  const rate = h('div', { class: 'rate', role: 'group', 'aria-label': 'Rate this card' });
  const undo = h('button', { type: 'button', class: 'quiet', title: 'Undo the last rating (Alt U)', onclick: () => undoLast() }, 'Undo');
  const end = h('button', { type: 'button', class: 'secondary', title: 'Pause (Esc)', onclick: () => summary() }, 'End');
  const el = h('div', { class: 'session' },
    h('div', { class: 'session-bar' }, mode, left, place, bar, undo, end), stage, rate);

  /** Keep what is needed to continue after the tab was closed or discarded. */
  const remember = () => store.set('session', s.remaining ? s.save() : null);

  function start() {
    mode.textContent = MODE_NAMES[s.mode];
    remember();
    show();
  }

  function show() {
    item = s.current();
    revealed = null;
    if (!item) return summary();
    rate.replaceChildren();
    rate.classList.remove('on');
    end.hidden = false;
    header();
    const p = placeName(item.unitId, item.topicId);
    place.replaceChildren(h('span', { class: 'place-name', title: `${p.unit}, ${p.topic}` }, `${p.topic}, ${p.unit}`), badge(item.source),
      item.source === 'local' ? h('a', { class: 'button quiet', href: `#/cards/edit/${encodeURIComponent(item.key)}/session` }, 'Edit') : '');
    const current = item;
    const typed = store.get('typed');
    const ex = renderExercise(item, {
      terms: unitTerms(state.items, item.unitId),
      spots: item.type === 'label' ? s.spotsFor(item) : null,
      typed: typed?.key === item.key ? typed.values : {},
      remember: (values) => store.set('typed', { key: current.key, values }),
      accept: (text, spot) => acceptAnswer(current, spot, text),
      reveal,
    });
    stage.replaceChildren(ex.el);
    window.scrollTo(0, 0);
    ex.focus();
    shownAt = performance.now();
  }

  function header() {
    const done = Math.max(0, 1 - s.remaining / Math.max(s.total, s.remaining, 1));
    left.textContent = item ? `${s.remaining} left` : '';
    bar.firstChild.style.width = `${done * 100}%`;
    undo.disabled = !s.history.length;
  }

  function reveal(info) {
    const first = !revealed;
    revealed = info;
    const labels = s.mode === 'review' ? previewLabels(store.progress.get(item.key)?.sched ?? null, Date.now()) : PRACTICE_LABELS;
    rate.replaceChildren(...RATINGS.map((r, i) => h('button', {
      type: 'button', class: `rating ${r} ${info.suggest === r ? 'suggested' : ''}`, 'data-rating': r,
      onclick: (e) => {
        // A second Enter right after checking a wrong answer would skip past the correction.
        const bounced = e.detail === 0 && info.suggest !== 'good' && performance.now() - revealedAt < BOUNCE;
        if (!bounced) answer(r);
      },
    }, h('kbd', {}, String(i + 1)), h('span', { class: 'rating-name' }, NAMES[r]), h('span', { class: 'rating-when' }, labels[r]))));
    rate.classList.add('on');
    if (!first) return; // the student is correcting the marking; leave focus alone
    revealedAt = performance.now();
    if (info.suggest) rate.querySelector('.suggested').focus({ preventScroll: true });
    else document.getElementById('view').focus({ preventScroll: true });
  }

  async function answer(rating) {
    if (!revealed || busy) return;
    busy = true;
    const next = s.answer(item, rating, Date.now(), revealed.spots);
    try {
      await store.saveProgress(item.key, next);
    } catch (e) {
      s.undo();
      toast(`That rating was not saved: ${explain(e)}`);
    }
    store.set('typed', null);
    if (s.mode !== 'review') remember();
    busy = false;
    show();
  }

  async function undoLast() {
    if (busy || !s.history.length) return;
    const u = s.undo();
    busy = true;
    try {
      await store.saveProgress(u.key, { sched: u.prev.sched, stats: u.prev.stats });
      toast('Last rating undone.');
    } catch (e) {
      toast(`That was not undone: ${explain(e)}`);
    }
    if (s.mode !== 'review') remember();
    busy = false;
    show();
  }

  /** Shown when the session is finished or paused. */
  function summary() {
    const finished = !s.current();
    item = null;
    revealed = null;
    header();
    place.replaceChildren();
    rate.replaceChildren();
    rate.classList.remove('on');
    end.hidden = true;
    if (finished) store.set('session', null);

    const leave = h('button', { type: 'button', class: 'secondary', onclick: leaveSession }, 'Back to units');
    const missed = finished ? [...s.missed].map((k) => s.items.get(k)).filter(Boolean) : [];
    const backup = finished && backupStatus({ lastBackup: store.get('lastBackup'), progress: store.progress, cardRecords: store.cardRecords });
    const actions = [];
    if (!finished) actions.push(h('button', { type: 'button', onclick: show }, 'Keep going'), leave);
    else {
      if (backup.due) {
        actions.push(h('button', { type: 'button', onclick: async () => { await saveBackup(); summary(); } }, 'Save a backup'));
      }
      actions.push(leave);
      if (missed.length) {
        actions.push(h('button', { type: 'button', class: 'secondary', onclick: () => practice(missed) },
          `Practice the ${plural(missed.length, 'card')} you missed`));
      }
    }
    actions[0].className = 'primary';
    stage.replaceChildren(h('div', { class: 'summary' },
      h('h1', {}, finished ? 'Session finished' : 'Session paused'),
      h('p', {}, `${plural(s.answered, 'answer')} given. Every rating is already saved.`),
      h('ul', { class: 'tally' }, RATINGS.map((r) => h('li', { class: r }, h('b', {}, String(s.tally[r])), ` ${NAMES[r]}`))),
      backup?.due && h('p', { class: 'warn' }, backupText(backup)),
      h('div', { class: 'actions' }, actions)));
    actions[0].focus();
  }

  function practice(items) {
    s = state.session = new Session({ mode: 'missed', items, progress: store.progress });
    start();
  }

  function leaveSession() {
    if (s.mode === 'review') store.set('session', null); // the study page offers what is left of a review anyway
    state.session = null;
    go('#/');
  }

  const typingBox = () => stage.querySelector('.row.active input:not([readonly]), input[type=text]:not([readonly])');
  return {
    el,
    start, // called once the element is on the page, so focus works
    /** Keys that work even while typing. Returning true means the key was used. */
    onkeyAlways: (e) => {
      const digit = '1234'.includes(e.key) && e.key.length === 1;
      if (e.repeat && (digit || e.key === 'Enter')) return true; // a held key must not run on into the next card
      if (digit && !e.ctrlKey && s.history.length && !revealed && performance.now() - shownAt < BOUNCE) return true; // double tap
      if (e.key === 'Escape' && item) { summary(); return true; }
      if (e.altKey && e.code === 'KeyU') { undoLast(); return true; }
      if (e.altKey && e.code === 'KeyZ') { stage.querySelector('.zoom')?.click(); return true; }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'Enter' && !revealed) { stage.querySelector('.check-all')?.click(); return true; }
        if (e.key.toLowerCase() === 'z' && !e.target.value) { undoLast(); return true; }
      }
      return false;
    },
    onkey: (e) => {
      if (revealed && '1234'.includes(e.key)) { answer(RATINGS[Number(e.key) - 1]); return true; }
      if (e.key === 'Enter' && !e.target.closest('button, a, summary, input')) { // focus was lost by clicking elsewhere
        const next = revealed ? rate.querySelector('.suggested') : typingBox() ?? stage.querySelector('.primary');
        if (next?.matches('input')) next.focus(); else next?.click();
        return true;
      }
      // Typing without first clicking the box: the letters belong in the answer.
      if (!revealed && e.key.length === 1 && e.key !== ' ' && typingBox()) typingBox().focus();
      return false;
    },
  };
}

export const badge = (source) => h('span', { class: `badge ${source}` }, SOURCE_NAMES[source]);

export const backupText = ({ changed, days }) => (days === null
  ? 'Nothing on this device is backed up yet. A cleared or broken Chromebook would lose it.'
  : `${plural(changed, 'card')} changed since your last backup, ${plural(days, 'day')} ago.`);
