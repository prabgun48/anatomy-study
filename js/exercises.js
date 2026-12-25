// The four exercise types. Each returns { el, focus }.
// ctx: {
//   terms:    every accepted answer in the unit
//   spots:    hotspots to ask for (labeling only)
//   typed:    { hotspotId: text } typed earlier and not checked yet (labeling only)
//   remember: (typed) => void   keep unfinished labels
//   accept:   (text, hotspot) => Promise   accept this answer from now on
//   reveal:   ({ suggest, spots }) => void   called when the answer is shown, and again
//                                            if the student corrects the marking
// }
import { h } from './dom.js';
import { figure, zoomButton, centerOn } from './figure.js';
import { shuffle } from './session.js';
import { checkAnswer, suggestForAnswer, suggestForLabels } from './answers.js';

export function renderExercise(item, ctx) {
  return { text: textCard, image: imageCard, label: labelDiagram, occlusion: occlusionCard }[item.type](item, ctx);
}

const INPUT = { type: 'text', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' };
const MARK = { correct: '✓', close: '≈', wrong: '✗', blank: '–' };

const stay = (e) => e.preventDefault(); // for buttons beside an answer box: clicking them leaves the cursor in the box
const noteEl = (note) => (note ? h('p', { class: 'note' }, note) : null);
const hintEl = (hint) => (hint ? h('details', { class: 'hint' }, h('summary', { onmousedown: stay }, 'Show hint'), h('p', {}, hint)) : null);

const sideHead = (prompt, fig) => h('div', { class: 'side-head' }, h('p', { class: 'prompt' }, prompt), zoomButton(fig));

/** Input for one answer. `onResult` runs when the answer may be shown. */
function answerForm(answers, ctx, spot, onResult) {
  const input = h('input', { ...INPUT, 'aria-label': 'Your answer', placeholder: 'Type your answer' });
  const verdict = h('p', { class: 'verdict', role: 'status' });
  const button = h('button', { class: 'primary' }, 'Check');
  const tip = h('p', { class: 'tip' }, 'Leave it blank to see the answer and grade yourself.');
  const slot = h('div', {});
  const el = h('form', {
    class: 'answer-form',
    onsubmit: (e) => {
      e.preventDefault();
      if (input.readOnly) return;
      const typed = input.value.trim();
      const { result, confusedWith } = checkAnswer(typed, answers, ctx.terms);
      input.readOnly = true;
      button.remove();
      tip.remove();
      el.classList.add(result);
      verdict.textContent = {
        correct: 'Correct.',
        close: 'Close, but not an accepted spelling. One letter can be a different structure, so compare them.',
        wrong: confusedWith ? `Not this one. “${confusedWith}” is the answer to something else in this unit.` : 'Not a match.',
        blank: '',
      }[result];
      if (result === 'blank') input.remove();
      onResult();
      ctx.reveal({ suggest: suggestForAnswer(result) });
      if ((result === 'close' || result === 'wrong') && !confusedWith) slot.append(acceptButton(typed));
    },
  }, h('div', { class: 'answer-row' }, input, button), verdict, tip, slot);

  function acceptButton(typed) {
    return h('button', {
      type: 'button', class: 'quiet accept',
      onclick: async () => {
        await ctx.accept(typed, spot);
        el.classList.remove('close', 'wrong');
        el.classList.add('correct');
        verdict.textContent = `“${typed}” counts as correct from now on.`;
        slot.replaceChildren();
        ctx.reveal({ suggest: 'good' });
      },
    }, `Always accept “${typed}”`);
  }
  return { el, focus: () => input.focus() };
}

function answerBlock(back, answers, note) {
  const also = (answers ?? []).filter((a) => a !== back);
  return h('div', { class: 'answer' },
    h('p', { class: 'back' }, back),
    also.length ? h('p', { class: 'also' }, `Also accepted: ${also.join(', ')}`) : null,
    noteEl(note));
}

// ---------- 1. Text question and answer ----------
function textCard({ card }, ctx) {
  const slot = h('div', {});
  const prompt = h('p', { class: 'prompt' }, card.front);
  const showAnswer = () => slot.append(answerBlock(card.back, null, card.note));
  if (card.answers?.length) {
    const form = answerForm(card.answers, ctx, null, showAnswer);
    return { el: h('div', { class: 'ex ex-text' }, prompt, form.el, slot), focus: form.focus };
  }
  const show = h('button', {
    type: 'button', class: 'primary',
    onclick: () => { show.remove(); showAnswer(); ctx.reveal({ suggest: null }); },
  }, 'Show answer');
  return { el: h('div', { class: 'ex ex-text' }, prompt, show, slot), focus: () => show.focus() };
}

// ---------- 2. Image identification ----------
function imageCard({ card }, ctx) {
  const fig = figure(card.picture, card.alt, {
    pins: card.marker ? [{ ...card.marker, status: 'active', label: '?' }] : [],
    masks: card.masks ?? [],
  });
  const slot = h('div', {});
  const form = answerForm(card.answers, ctx, null, () => {
    fig.querySelectorAll('.mask').forEach((m) => m.remove());
    slot.append(answerBlock(card.answers[0], card.answers.slice(1), card.note));
  });
  return {
    el: h('div', { class: 'ex ex-image' }, fig,
      h('div', { class: 'side' }, sideHead(card.prompt || 'Name this structure.', fig), form.el, slot)),
    focus: form.focus,
  };
}

// ---------- 3. Interactive diagram labeling ----------
function labelDiagram({ diagram }, ctx) {
  // Numbers are dealt afresh each time, so "3 is the ovary" cannot be memorized.
  const rows = shuffle(ctx.spots).map((spot, i) => ({ spot, n: i + 1, result: null, override: false }));
  const others = diagram.hotspots.filter((x) => !ctx.spots.includes(x));
  let checked = false;

  const partsOf = (row) => el.querySelectorAll(`[data-spot="${row.spot.id}"]`);
  const activate = (row) => {
    if (checked) return;
    el.querySelectorAll('[data-spot].active, .row.active').forEach((x) => x.classList.remove('active'));
    partsOf(row).forEach((x) => x.classList.add('active'));
    row.li.classList.add('active');
    centerOn(fig, partsOf(row)[0]);
  };
  const pins = [], masks = others.filter((x) => x.mask).map((x) => ({ ...x.mask }));
  for (const row of rows) {
    const { target, mask } = row.spot;
    const base = { id: row.spot.id, onclick: () => row.input.focus() };
    if (mask) masks.push({ ...mask, ...base, label: target ? '' : String(row.n) });
    if (target) pins.push({ ...target, ...base, label: String(row.n) });
  }
  const fig = figure(diagram.picture, diagram.alt, { pins, masks });

  /** Enter moves to the next blank label. It checks only once every label was filled in or passed over. */
  const advance = (i) => {
    const blank = (r) => !r.input.value.trim();
    const next = rows.find((r, j) => j > i && blank(r)) ?? (blank(rows[i]) ? null : rows.find(blank));
    if (next) next.input.focus(); else check();
  };
  rows.forEach((row, i) => {
    row.input = h('input', {
      ...INPUT, 'aria-label': `Label ${row.n}`, value: ctx.typed[row.spot.id] ?? '',
      onfocus: () => activate(row),
      oninput: () => ctx.remember(Object.fromEntries(rows.map((r) => [r.spot.id, r.input.value]))),
      onkeydown: (e) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
        if (step) { e.preventDefault(); rows[i + step]?.input.focus(); }
        if (e.key === 'Enter' && !e.repeat && !e.ctrlKey && !e.metaKey) { e.preventDefault(); advance(i); }
      },
    });
    row.out = h('div', { class: 'row-out' });
    row.li = h('li', { class: 'row' }, h('span', { class: 'num' }, String(row.n)),
      h('div', { class: 'row-main' }, row.input, hintEl(row.spot.hint), row.out));
  });

  const score = h('p', { class: 'verdict', role: 'status' });
  const button = h('button', { type: 'button', class: 'primary check-all', onclick: () => check() }, 'Check labels', h('kbd', {}, 'Ctrl Enter'));
  const isRight = (row) => row.result === 'correct' || row.override;

  function check() {
    if (checked) return;
    checked = true;
    button.replaceWith(...[noteEl(diagram.note)].filter(Boolean));
    for (const row of rows) {
      const { result, confusedWith } = checkAnswer(row.input.value, row.spot.answers, ctx.terms);
      row.result = result;
      row.input.readOnly = true;
      row.li.querySelector('.hint')?.remove();
      if (result === 'correct') continue;
      const [first, ...rest] = row.spot.answers;
      row.out.append(h('p', {}, h('strong', {}, first), rest.length ? h('span', { class: 'also' }, ` or ${rest.join(', ')}`) : null));
      if (result !== 'blank') row.out.append(...correcting(row, confusedWith));
    }
    mark();
  }

  /** "Count as right" for this time; then, unless the answer names another structure, "Always accept". */
  function correcting(row, confusedWith) {
    const always = h('button', {
      type: 'button', class: 'quiet accept', hidden: true,
      onclick: async () => {
        await ctx.accept(row.input.value.trim(), row.spot);
        always.replaceWith(h('span', { class: 'also' }, 'Accepted from now on'));
      },
    }, 'Always accept');
    const box = h('input', {
      type: 'checkbox',
      onchange: () => { row.override = box.checked; always.hidden = !box.checked || Boolean(confusedWith); mark(); },
    });
    return [h('label', { class: 'override' }, box, 'Count as right'), always];
  }

  function mark() {
    for (const row of rows) {
      const status = isRight(row) ? 'right' : row.result === 'close' ? 'close' : 'wrong';
      row.li.className = `row ${status}`;
      row.li.querySelector('.num').textContent = `${row.n} ${isRight(row) ? MARK.correct : MARK[row.result]}`;
      partsOf(row).forEach((x) => {
        x.classList.remove('active', 'right', 'close', 'wrong');
        x.classList.add(status);
      });
    }
    const right = rows.filter(isRight).length;
    score.textContent = `${right} of ${rows.length} correct.`;
    ctx.reveal({
      suggest: suggestForLabels(right, rows.length),
      spots: Object.fromEntries(rows.map((r) => [r.spot.id, isRight(r)])),
    });
  }

  const el = h('div', { class: 'ex ex-label' }, fig,
    h('div', { class: 'side' },
      sideHead(diagram.title, fig),
      score,
      h('ol', { class: 'rows' }, rows.map((r) => r.li)),
      button));
  return { el, focus: () => (rows.find((r) => !r.input.value) ?? rows[0]).input.focus() };
}

// ---------- 4. Image occlusion ----------
function occlusionCard({ diagram, hotspot }, ctx) {
  const hideAll = diagram.occlusionStyle !== 'hide-one';
  const fig = figure(diagram.picture, diagram.alt, {
    masks: diagram.hotspots.filter((x) => x.mask && (x === hotspot || hideAll)).map((x) => ({
      ...x.mask, id: x.id, label: x === hotspot ? '?' : '', status: x === hotspot ? 'active' : undefined,
    })),
  });
  const slot = h('div', {});
  const form = answerForm(hotspot.answers, ctx, hotspot, () => {
    const mask = fig.querySelector('.mask.active');
    mask?.classList.replace('active', 'outline');
    mask?.replaceChildren();
    slot.append(answerBlock(hotspot.answers[0], hotspot.answers.slice(1), diagram.note));
  });
  return {
    el: h('div', { class: 'ex ex-image' }, fig,
      h('div', { class: 'side' },
        sideHead('What label is hidden?', fig),
        h('p', { class: 'context' }, diagram.title),
        hintEl(hotspot.hint), form.el, slot)),
    focus: form.focus,
  };
}
