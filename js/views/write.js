// Write your own text cards: one at a time, many at once from notes, or edit one.
import { h, plural, toast } from '../dom.js';
import { store, newCardId, explain } from '../store.js';
import { state, derive } from '../state.js';
import { slug } from '../content.js';
import { normalize } from '../answers.js';
import { parseCards } from '../paste.js';

const NEW = '\u0000new';
const added = []; // ids of cards written since the page was opened, newest first

/** `id` is the card to edit, if any, and `returnTo` the page to go back to afterwards. */
export function writeView({ go, redraw }, id, returnTo = '#/cards') {
  const editing = id ? store.card(id) : null;
  if (id && !editing) {
    return h('div', { class: 'empty' }, h('h1', {}, 'That card is not on this device'),
      h('a', { class: 'button primary', href: '#/cards' }, 'See all cards'));
  }
  // The draft keeps unfinished text if the tab closes, and the place and options for the next card.
  const draft = editing
    ? { ...editing, typed: editing.answers.length > 0, others: editing.answers.filter((a) => normalize(a) !== normalize(editing.back)).join('\n') }
    : { category: 'Terminology', front: '', back: '', others: '', paste: '', ...store.get('draft') };
  const many = !editing && draft.many;

  // ----- where the card goes -----
  // A list of existing places plus "New…", which opens a text field.
  const picker = (label, noun) => {
    const sel = h('select', {});
    const input = h('input', { type: 'text', 'aria-label': `New ${noun} name`, placeholder: `New ${noun} name`, hidden: true });
    const sync = () => { input.hidden = sel.value !== NEW; input.required = !input.hidden; };
    sel.addEventListener('change', () => { sync(); if (!input.hidden) input.focus(); });
    return {
      sel, input, el: h('div', { class: 'field' }, h('label', {}, label, sel), input),
      fill(options, value, typed = '') {
        sel.replaceChildren(...options.map((o) => h('option', { value: o.id }, o.title)), h('option', { value: NEW }, `New ${noun}…`));
        sel.value = value === NEW || options.some((o) => o.id === value) ? value : options[0]?.id ?? NEW;
        input.value = typed;
        sync();
      },
    };
  };
  const unit = picker('Unit', 'unit'), topic = picker('Topic', 'topic');
  const topicsOf = (unitId) => state.outline.find((u) => u.id === unitId)?.topics ?? [];
  unit.fill(state.outline, draft.unitId, draft.newUnit);
  topic.fill(topicsOf(unit.sel.value), draft.topicId, draft.newTopic);
  unit.sel.addEventListener('change', () => topic.fill(topicsOf(unit.sel.value), ''));
  const categories = [...new Set([...state.items.map((i) => i.category), 'Terminology', 'Structure', 'Function'])].sort();
  const category = h('input', { type: 'text', required: true, list: 'categories', autocomplete: 'off', value: draft.category });

  /** Reuse an existing unit or topic when the typed name matches one. */
  const resolve = (pick, options) => {
    if (pick.sel.value !== NEW) return options.find((o) => o.id === pick.sel.value);
    const title = pick.input.value.trim();
    return options.find((o) => o.title.toLowerCase() === title.toLowerCase() || o.id === slug(title)) ?? { id: slug(title), title, topics: [] };
  };

  // ----- one card -----
  const front = h('textarea', { required: !many, rows: 3 }, draft.front);
  const back = h('textarea', { required: !many, rows: 3 }, draft.back);
  const typed = h('input', { type: 'checkbox', checked: Boolean(draft.typed), onchange: () => { if (others.parentElement) others.parentElement.hidden = !typed.checked; } });
  const others = h('textarea', { rows: 2, spellcheck: 'false' }, draft.others);
  const twin = h('p', { class: 'warn', hidden: true }, 'You already have a card with this question in this unit.');

  // ----- many cards -----
  const paste = h('textarea', { required: many, rows: 6, spellcheck: 'false', placeholder: 'Proximal = closer to the trunk\nDistal = farther from the trunk' }, draft.paste);
  const swap = h('input', { type: 'checkbox', checked: Boolean(draft.swap) });
  const preview = h('div', { class: 'preview-cards', role: 'status' });
  const mine = (unitId) => store.cards.filter((c) => c.unitId === unitId && c.id !== editing?.id);
  const pasted = () => {
    const have = new Set(mine(resolve(unit, state.outline).id).map((c) => `${normalize(c.front)}|${normalize(c.back)}`));
    return parseCards(paste.value).map((c) => {
      if (c.line) return c;
      const card = swap.checked ? { front: c.back, back: c.front } : c;
      const key = `${normalize(card.front)}|${normalize(card.back)}`;
      const repeated = have.has(key);
      have.add(key);
      return { ...card, repeated };
    });
  };
  const showPasted = () => {
    const rows = pasted();
    const good = rows.filter((r) => r.front && !r.repeated).length;
    submit.textContent = `Add ${plural(good, 'card')}`;
    submit.disabled = !good;
    const skipped = rows.filter((r) => r.line).length, repeated = rows.filter((r) => r.repeated).length;
    preview.replaceChildren(...(!rows.length ? [h('p', { class: 'tip' }, 'Your cards will appear here as you type or paste.')] : [
      h('p', { class: 'tip' }, [`${plural(good, 'card')} ready.`,
        skipped && `${plural(skipped, 'line')} without a separator will be left out.`,
        repeated && `${plural(repeated, 'card')} you already have will be left out.`].filter(Boolean).join(' ')),
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Question'), h('th', {}, 'Answer'))),
        h('tbody', {}, rows.slice(0, 100).map((r) => h('tr', { class: r.line || r.repeated ? 'out' : '' },
          r.line ? h('td', { colspan: '2' }, r.line) : [h('td', {}, r.front), h('td', {}, r.back)])))),
    ]));
  };

  // ----- saving -----
  const submit = h('button', { class: 'primary' }, editing ? 'Save changes' : 'Save card');
  const text = (el) => el.value.trim();
  const remember = () => {
    if (editing) return;
    store.set('draft', {
      many, unitId: unit.sel.value, topicId: topic.sel.value, newUnit: unit.input.value, newTopic: topic.input.value,
      category: category.value, front: front.value, back: back.value, typed: typed.checked, others: others.value,
      paste: paste.value, swap: swap.checked,
    });
  };

  let saving = false; // a second Ctrl+Enter must not add the card twice
  async function save() {
    if (saving) return;
    for (const el of form.querySelectorAll('input, textarea')) el.setCustomValidity(el.required && !text(el) ? 'Please fill this in.' : '');
    if (!form.reportValidity()) return;
    const u = resolve(unit, state.outline), t = resolve(topic, u.topics);
    const now = Date.now();
    const place = { unitId: u.id, unitTitle: u.title, topicId: t.id, topicTitle: t.title, category: text(category) };
    const accepted = (answer, more = []) => (typed.checked ? [answer, ...more] : []);
    const cards = many
      ? pasted().filter((c) => c.front && !c.repeated).map(({ front: f, back: b }, i) => (
        { id: newCardId(), ...place, front: f, back: b, answers: accepted(b), createdAt: now + i, updatedAt: now }))
      : [{
        id: editing?.id ?? newCardId(), ...place, front: text(front), back: text(back),
        answers: accepted(text(back), text(others).split('\n').map((a) => a.trim()).filter(Boolean)),
        createdAt: editing?.createdAt ?? now, updatedAt: now,
      }];
    if (!cards.length) return;
    saving = true;
    try {
      await store.saveCards(cards);
    } catch (e) {
      saving = false;
      return toast(`Not saved: ${explain(e)}`);
    }
    derive();
    if (editing) {
      toast('Changes saved.');
      return go(returnTo);
    }
    added.unshift(...cards.map((c) => c.id).reverse());
    front.value = back.value = others.value = paste.value = '';
    unit.fill(state.outline, u.id);
    topic.fill(topicsOf(u.id), t.id);
    remember();
    toast(`${plural(cards.length, 'card')} saved.`);
    redraw();
    document.querySelector('.card-form textarea')?.focus(); // ready for the next one
  }

  const placeRow = h('div', { class: 'three' }, unit.el, topic.el, h('label', { class: 'field' }, 'Category', category),
    h('datalist', { id: 'categories' }, categories.map((c) => h('option', { value: c }))));
  const typedRow = h('label', { class: 'check' }, typed, 'I will type the answer when I study');
  const form = h('form', {
    class: 'card-form',
    onchange: remember,
    onsubmit: (e) => { e.preventDefault(); save(); },
    oninput: (e) => {
      e.target.setCustomValidity?.('');
      remember();
      if (many) showPasted();
      else twin.hidden = !text(front) || !mine(resolve(unit, state.outline).id).some((c) => normalize(c.front) === normalize(front.value));
    },
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } },
  }, placeRow, many ? [
    h('div', { class: 'two' }, h('label', { class: 'field' }, 'Your notes, one card per line', paste), preview),
    h('p', { class: 'tip' }, 'Put = or a tab between question and answer. A spaced dash, a colon, | or :: work too, and so does text copied from a spreadsheet or Quizlet.'),
    h('div', { class: 'options' }, typedRow, h('label', { class: 'check' }, swap, 'Swap question and answer')),
  ] : [
    h('div', { class: 'two' }, h('label', { class: 'field' }, 'Question', front), h('label', { class: 'field' }, 'Answer', back)),
    twin,
    typedRow,
    h('label', { class: 'field', hidden: !typed.checked }, 'Other answers to accept (optional, one per line)', others),
  ],
  h('div', { class: 'actions' }, submit, h('span', { class: 'tip' }, h('kbd', {}, 'Ctrl Enter')),
    h('a', { class: 'button quiet', href: returnTo }, editing ? 'Cancel' : 'Done')));
  if (many) showPasted();

  const tab = (label, value) => h('button', {
    type: 'button', class: 'tab', 'aria-pressed': String(Boolean(many) === value),
    onclick: () => { store.set('draft', { ...store.get('draft'), many: value }); redraw(); },
  }, label);
  const recent = added.map((x) => store.card(x)).filter(Boolean);
  const el = h('div', { class: 'page' },
    h('div', { class: 'page-head' }, h('h1', {}, editing ? 'Edit card' : 'New card'),
      !editing && h('div', { class: 'tabs' }, tab('One card', false), tab('Many from notes', true))),
    form,
    !editing && recent.length > 0 && h('section', {}, h('h2', {}, 'Just added'),
      h('ul', { class: 'recent' }, recent.slice(0, 10).map((c) => h('li', {},
        h('span', {}, h('strong', {}, c.front), ` ${c.back}`),
        h('a', { href: `#/cards/edit/${encodeURIComponent(c.id)}`, 'aria-label': `Edit ${c.front}` }, 'Edit')))),
      recent.length > 10 && h('p', { class: 'tip' }, `and ${recent.length - 10} more`)));
  return { el, focus: () => (many ? paste : front).focus() };
}
