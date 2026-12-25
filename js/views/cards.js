// Browse everything, delete your own cards, and correct diagrams.
import { h, plural, toast, dialog } from '../dom.js';
import { store, explain } from '../store.js';
import { state, derive, placeName, TYPE_NAMES, SOURCE_NAMES } from '../state.js';
import { samePlace } from '../content.js';
import { figure, aimPins } from '../figure.js';
import { badge } from './session.js';

const MAX_ROWS = 300; // keeps the page quick on a Chromebook
const filters = { q: '', unit: '', source: '' };
const openRows = new Set();

export function cardsView({ redraw }) {
  // One row per card or diagram; a diagram's occlusion cards are not listed separately.
  const rows = new Map();
  for (const i of state.items) {
    const id = i.diagram ? `${i.unitId}:${i.diagram.id}` : i.key;
    if (!rows.has(id)) rows.set(id, { ...i, id });
  }
  const textOf = (r) => (r.diagram ? [r.diagram.title, ...r.diagram.hotspots.flatMap((x) => x.answers)]
    : [r.card.front, r.card.back, r.card.prompt, ...(r.card.answers ?? [])]).join(' ').toLowerCase();

  const listEl = h('ul', { class: 'card-list' });
  const countEl = h('p', { class: 'tip', role: 'status' });
  const draw = () => {
    const q = filters.q.trim().toLowerCase();
    const show = [...rows.values()].filter((r) => (!filters.unit || r.unitId === filters.unit)
      && (!filters.source || r.source === filters.source) && (!q || textOf(r).includes(q)));
    countEl.textContent = plural(show.length, 'item')
      + (show.length > MAX_ROWS ? `. Showing the first ${MAX_ROWS}; search or filter to see others.` : '');
    listEl.replaceChildren(...show.slice(0, MAX_ROWS).map((r) => h('li', {}, cardRow(r, redraw))));
  };
  const select = (label, key, options) => h('label', { class: 'field' }, label,
    h('select', { onchange: (e) => { filters[key] = e.target.value; draw(); } },
      h('option', { value: '' }, 'All'),
      options.map(([v, t]) => h('option', { value: v, selected: filters[key] === v }, t))));

  draw();
  return h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Cards'), h('a', { class: 'button primary', href: '#/cards/new' }, 'New card')),
    h('div', { class: 'filters' },
      h('label', { class: 'field grow' }, 'Search', h('input', {
        type: 'search', value: filters.q, oninput: (e) => { filters.q = e.target.value; draw(); },
      })),
      select('Unit', 'unit', state.outline.map((u) => [u.id, u.title])),
      select('Source', 'source', Object.entries(SOURCE_NAMES))),
    countEl, listEl);
}

function cardRow(r, redraw) {
  const p = placeName(r.unitId, r.topicId);
  const title = r.diagram ? r.diagram.title : r.card.front ?? (r.card.prompt || 'Name this structure.');
  const kind = r.diagram ? r.diagram.exercises.map((x) => TYPE_NAMES[x]).join(' and ') : TYPE_NAMES[r.type];
  const body = h('div', { class: 'card-body' });
  const fill = () => { if (!body.childElementCount) body.append(...detail(r, redraw)); };
  if (openRows.has(r.id)) fill();
  return h('details', {
    'data-id': r.id, open: openRows.has(r.id),
    ontoggle: (e) => { if (e.target.open) { openRows.add(r.id); fill(); } else openRows.delete(r.id); },
  },
  h('summary', {}, h('span', { class: 'card-title' }, title), badge(r.source),
    h('span', { class: 'card-meta' }, `${kind}, ${r.category}. ${p.unit}, ${p.topic}.`)), body);
}

const update = (redraw, message) => { derive(); redraw(); toast(message); };

function detail(r, redraw) {
  const c = r.card;
  if (r.diagram) return [diagramDetail(r, redraw)];
  const parts = [];
  if (r.type === 'image') {
    parts.push(figure(c.picture, c.alt, {
      pins: c.marker ? [{ ...c.marker, status: 'active', label: '?' }] : [],
      masks: (c.masks ?? []).map((m) => ({ ...m, status: 'outline' })),
    }));
  }
  parts.push(h('p', { class: 'back' }, c.back ?? c.answers[0]));
  if (c.answers?.length) {
    parts.push(h('p', { class: 'also' }, `Accepted when typed: ${c.answers.filter((a) => !c.added?.includes(a)).join(', ')}`),
      addedAnswers(r.key, c.added, redraw));
  }
  if (c.note) parts.push(h('p', { class: 'note' }, c.note));
  if (c.source) parts.push(h('p', { class: 'also' }, `From: ${c.source}`));
  if (r.source === 'local') {
    parts.push(h('div', { class: 'actions' },
      h('a', { class: 'button secondary', href: `#/cards/edit/${encodeURIComponent(c.id)}` }, 'Edit'),
      h('button', {
        type: 'button', class: 'danger',
        onclick: async () => {
          const ok = await dialog('Delete this card?', h('p', {}, `“${c.front}” and its progress will be removed from this device.`),
            [{ label: 'Delete card', value: true, kind: 'danger' }, { label: 'Cancel', value: false }]);
          if (!ok) return;
          await store.deleteCard(c.id);
          update(redraw, 'Card deleted.');
        },
      }, 'Delete')));
  }
  return parts.filter(Boolean);
}

/** Answers the student chose to always accept, each with a way to take it back. */
function addedAnswers(key, added, redraw) {
  if (!added?.length) return null;
  return h('p', { class: 'also' }, 'You added: ', added.map((a) => h('span', { class: 'added' }, a, ' ', h('button', {
    type: 'button', class: 'link', 'aria-label': `Stop accepting ${a}`,
    onclick: async () => {
      const old = store.corrections.get(key);
      await store.saveCorrection({ ...old, answers: old.answers.filter((x) => x !== a), updatedAt: Date.now() });
      update(redraw, 'Answer removed.');
    },
  }, 'Remove'))));
}

// ---------- diagrams ----------

/** Every hotspot with its answers, and a way to move pins and boxes that are off. */
function diagramDetail({ unitId, diagram: d }, redraw) {
  const keyOf = (x) => `${unitId}:${d.id}#${x.id}`;
  const number = (x) => String(d.hotspots.indexOf(x) + 1);
  const fig = figure(d.picture, d.alt, {
    pins: d.hotspots.filter((x) => x.target).map((x) => ({ ...x.target, id: x.id, label: number(x) })),
    masks: d.hotspots.filter((x) => x.mask).map((x) => ({ ...x.mask, id: x.id, status: 'outline', label: x.target ? '' : number(x) })),
  });
  const moved = d.hotspots.filter((x) => x.original);
  const help = h('p', { class: 'tip', hidden: true },
    'Drag a pin or a box to where it belongs. Drag a box’s corner to resize it. Arrow keys move the one you touched last. Changes are saved as you make them, on this device.');
  const move = h('button', {
    type: 'button', class: 'secondary',
    onclick: () => {
      help.hidden = false;
      move.replaceWith(h('button', { type: 'button', class: 'primary', onclick: () => update(redraw, 'Diagram updated.') }, 'Done moving'));
      letMove(fig, d, keyOf);
    },
  }, 'Move pins');
  const reset = moved.length > 0 && h('button', {
    type: 'button', class: 'quiet',
    onclick: async () => {
      for (const x of moved) await store.saveCorrection({ ...store.corrections.get(keyOf(x)), place: null, updatedAt: Date.now() });
      update(redraw, 'Original positions restored.');
    },
  }, `Undo moves (${moved.length})`);
  return h('div', { class: 'preview' }, fig,
    h('div', {}, h('div', { class: 'actions' }, move, reset), help,
      h('ol', {}, d.hotspots.map((x) => h('li', {}, x.answers.filter((a) => !x.added?.includes(a)).join(' / '),
        addedAnswers(keyOf(x), x.added, redraw)))),
      d.source && h('p', { class: 'also' }, `From: ${d.source}`)));
}

const round = (n) => Math.round(n * 10000) / 10000;
const clamp = (n, max = 1) => round(Math.min(max, Math.max(0, n)));

/** Make pins and boxes draggable. Each change is saved as a correction laid over the unit. */
function letMove(fig, diagram, keyOf) {
  const frame = fig.querySelector('.frame');
  fig.classList.add('moving');
  for (const el of frame.querySelectorAll('[data-spot]')) {
    const spot = diagram.hotspots.find((x) => x.id === el.dataset.spot);
    const isMask = el.classList.contains('mask');
    const at = { ...(isMask ? spot.mask : spot.target) };
    if (isMask) el.append(h('i', { class: 'grip' }));
    el.tabIndex = 0;

    const place = (next) => {
      Object.assign(at, next);
      for (const [css, k] of [['left', 'x'], ['top', 'y'], ['width', 'w'], ['height', 'h']]) if (k in at) el.style.setProperty(css, `${at[k] * 100}%`);
      aimPins(frame);
    };
    const save = () => {
      const { target, mask, original } = spot;
      const from = original ?? { target, mask };
      const old = store.corrections.get(keyOf(spot));
      // The other part of this hotspot may have been moved already; an outdated correction does not count.
      const kept = old?.place && samePlace(old.place.from.target, from.target) && samePlace(old.place.from.mask, from.mask) ? old.place : { target, mask };
      const position = JSON.parse(JSON.stringify( // leaves out whichever part this hotspot does not have
        { from, target: kept.target, mask: kept.mask, [isMask ? 'mask' : 'target']: { ...at } }));
      store.saveCorrection({ key: keyOf(spot), answers: old?.answers ?? [], place: position, updatedAt: Date.now() })
        .catch((e) => toast(`Not saved: ${explain(e)}`));
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.focus();
      el.setPointerCapture(e.pointerId);
      const { width, height } = frame.getBoundingClientRect();
      const from = { ...at }, resize = e.target.classList.contains('grip');
      const drag = (m) => {
        const dx = (m.clientX - e.clientX) / width, dy = (m.clientY - e.clientY) / height;
        if (resize) place({ w: Math.max(0.01, clamp(from.w + dx, 1 - at.x)), h: Math.max(0.01, clamp(from.h + dy, 1 - at.y)) });
        else place({ x: clamp(from.x + dx, 1 - (at.w ?? 0)), y: clamp(from.y + dy, 1 - (at.h ?? 0)) });
      };
      const drop = () => { el.removeEventListener('pointermove', drag); save(); };
      el.addEventListener('pointermove', drag);
      el.addEventListener('pointerup', drop, { once: true });
      el.addEventListener('pointercancel', drop, { once: true });
    });
    el.addEventListener('keydown', (e) => {
      const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key] ?? [];
      if (dx === undefined) return;
      e.preventDefault();
      place({ x: clamp(at.x + dx * 0.002, 1 - (at.w ?? 0)), y: clamp(at.y + dy * 0.002, 1 - (at.h ?? 0)) });
      save();
    });
  }
}
