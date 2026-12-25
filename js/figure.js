// A picture with pins and masks laid over it. Positions are fractions of the picture,
// applied as percentages of a frame that always hugs it, so they stay aligned at every
// size. Only the direction of a pin's numbered head is worked out in code.
import { h } from './dom.js';

const pct = (n) => `${n * 100}%`;

/**
 * picture: an address, or a function that fetches one (pictures of imported units)
 * pins:  [{ x, y, label, status, onclick, id }]   the dot sits exactly on x, y
 * masks: [{ x, y, w, h, label, status, onclick, id }]
 * status: undefined | 'active' | 'right' | 'close' | 'wrong' | 'outline'
 */
export function figure(picture, alt, { pins = [], masks = [] } = {}) {
  const img = h('img', { alt: alt || 'Study picture', draggable: 'false' });
  const frame = h('div', { class: 'frame' }, img,
    masks.map((m) => part('mask', m, { left: pct(m.x), top: pct(m.y), width: pct(m.w), height: pct(m.h) })),
    pins.map((p) => part('pin', p, { left: pct(p.x), top: pct(p.y) })));
  const box = h('div', { class: 'figure' }, frame);
  const fail = () => box.replaceChildren(h('p', { class: 'missing' },
    'This picture could not be loaded. If you are offline, try again with a connection. Otherwise it may be missing from the unit.'));

  img.addEventListener('load', () => frame.classList.add('ready')); // overlays stay hidden until there is a picture
  img.addEventListener('error', fail);
  if (pins.length) new ResizeObserver(() => aimPins(frame)).observe(img);
  if (typeof picture === 'function') picture().then((url) => { img.src = url; }, fail);
  else img.src = picture;
  return box;
}

function part(cls, p, style) {
  const props = { class: `${cls} ${p.status ?? ''}`, style, 'data-spot': p.id };
  const text = h('span', {}, p.label ?? '');
  return p.onclick
    ? h('button', { ...props, type: 'button', tabindex: '-1', 'aria-label': `Label ${p.label}`, onclick: p.onclick }, text)
    : h('div', props, text);
}

/**
 * Point each pin's numbered head away from the other targets, so that heads do not
 * cover neighbouring structures. The dot never moves.
 */
export function aimPins(frame) {
  const { offsetWidth: width, offsetHeight: height } = frame;
  const pins = [...frame.querySelectorAll('.pin')];
  const dots = pins.map((el) => ({ x: (parseFloat(el.style.left) / 100) * width, y: (parseFloat(el.style.top) / 100) * height }));
  const heads = [];
  const REACH = 28;
  pins.forEach((el, i) => {
    let best = null;
    for (let turn = 0; turn < 8; turn++) {
      const angle = turn * 45; // 0 is straight up, then clockwise
      const rad = (angle * Math.PI) / 180;
      const head = { x: dots[i].x + REACH * Math.sin(rad), y: dots[i].y - REACH * Math.cos(rad) };
      const near = (o, gap) => Math.max(0, gap - Math.hypot(o.x - head.x, o.y - head.y));
      let cost = Math.min(turn, 8 - turn) * 0.1; // prefer upright when nothing is in the way
      dots.forEach((d, j) => { if (j !== i) cost += 2 * near(d, 22); });
      heads.forEach((o) => { cost += near(o, 32); });
      if (head.x < 14 || head.y < 14 || head.x > width - 14 || head.y > height - 14) cost += 40;
      if (!best || cost < best.cost) best = { cost, head, angle };
    }
    heads.push(best.head);
    el.style.setProperty('--dx', `${best.head.x - dots[i].x}px`);
    el.style.setProperty('--dy', `${best.head.y - dots[i].y}px`);
    el.style.setProperty('--turn', `${best.angle}deg`);
  });
}

/** A button that enlarges the picture inside the space it already has; scroll or swipe to look around. */
export function zoomButton(box) {
  const label = h('span', {}, 'Enlarge picture');
  const toggle = () => {
    const img = box.querySelector('img');
    if (!img) return;
    const { width } = img.getBoundingClientRect(), { height } = box.getBoundingClientRect(); // before anything changes
    const on = box.classList.toggle('zoomed');
    if (on) {
      const times = Math.min(3, Math.max(2, img.naturalWidth / width)); // at least double, up to full detail
      box.style.height = `${height}px`;
      // Set here rather than in the style sheet: a leftover size limit would distort the picture and uncover labels.
      Object.assign(img.style, { width: `${width * times}px`, maxWidth: 'none', maxHeight: 'none' });
      const spot = box.querySelector('.active[data-spot]');
      if (spot) centerOn(box, spot);
      else box.scrollTo((box.scrollWidth - box.clientWidth) / 2, (box.scrollHeight - box.clientHeight) / 2);
    } else {
      box.style.height = '';
      Object.assign(img.style, { width: '', maxWidth: '', maxHeight: '' });
    }
    label.textContent = on ? 'Fit picture' : 'Enlarge picture';
    button.setAttribute('aria-pressed', String(on));
  };
  const button = h('button', {
    type: 'button', class: 'quiet zoom', 'aria-pressed': 'false', onclick: toggle,
    onmousedown: (e) => e.preventDefault(), // leave the cursor in the answer box
  }, label, h('kbd', {}, 'Alt Z'));
  return button;
}

/** In an enlarged picture, bring one pin or mask to the middle. */
export function centerOn(box, el) {
  if (!el || !box.classList.contains('zoomed')) return;
  const a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollBy(a.left + a.width / 2 - b.left - b.width / 2, a.top + a.height / 2 - b.top - b.height / 2);
}
