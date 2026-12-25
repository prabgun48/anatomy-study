// Start-up, page routing, keyboard handling and the offline copy.
import { h, dialog } from './dom.js';
import { store } from './store.js';
import { state, loadContent, derive, savedSession } from './state.js';
import { studyView } from './views/study.js';
import { sessionView } from './views/session.js';
import { cardsView } from './views/cards.js';
import { writeView } from './views/write.js';
import { dataView } from './views/data.js';

const RELOAD_AFTER = 6 * 3_600_000; // a tab open this long is reloaded when it is next looked at
const openedAt = Date.now();

const main = document.getElementById('view');
const notice = document.getElementById('notice');
let view = {};
let ready = false; // nothing is drawn before saved cards and units are loaded, or it would look as if they were gone
let drawn = 0; // counts page draws, so a late redraw request from an old page is ignored

const page = () => location.hash.replace(/^#\/?/, '').split('/');
const onStudyPage = () => page()[0] === '';

/** Change page at once. (Setting location.hash would redraw a moment later and could drop a fast keypress.) */
const go = (hash) => {
  if (location.hash !== hash) history.pushState(null, '', hash);
  render();
};

function render({ keepScroll = false } = {}) {
  if (!ready) return;
  const [name = '', action, id, from] = page();
  if (name === 'session' && !(state.session ??= savedSession())) { // nothing to continue: go home without trapping Back
    history.replaceState(null, '', '#/');
    return render();
  }
  const mine = ++drawn;
  const refresh = () => render({ keepScroll: true }); // whatever page is open by then
  const ctx = { go, refresh, redraw: () => { if (mine === drawn) refresh(); } };
  const scroll = window.scrollY;
  // Redrawing replaces the page, so put keyboard focus back on the same control.
  const controls = () => [...main.querySelectorAll('button, input, select, summary, a')];
  const focused = keepScroll ? controls().indexOf(document.activeElement) : -1;

  let next;
  if (name === 'session') next = sessionView(ctx);
  else if (name === 'cards' && action === 'new') next = writeView(ctx);
  else if (name === 'cards' && action === 'edit') next = writeView(ctx, decodeURIComponent(id), from === 'session' ? '#/session' : '#/cards');
  else if (name === 'cards') next = cardsView(ctx);
  else if (name === 'data') next = dataView(ctx);
  else next = studyView(ctx);
  view = next instanceof Node ? { el: next } : next;

  document.body.classList.toggle('in-session', name === 'session');
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.getAttribute('href') === `#/${name}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  main.replaceChildren(view.el);
  window.scrollTo(0, keepScroll ? scroll : 0);
  if (view.start) view.start();
  else if (focused >= 0) controls()[focused]?.focus();
  else if (view.focus) view.focus();
  else main.focus({ preventScroll: true });
}

function showHelp() {
  const keys = (title, list) => h('section', {}, h('h3', {}, title),
    h('dl', { class: 'keys' }, list.map(([k, v]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, v)])));
  dialog('Help', [
    h('p', {}, h('a', { href: 'guide.html' }, 'Set-up and care guide'), ': adding units, backups, updates and problems.'),
    h('div', { class: 'help' },
      h('div', {},
        keys('Study page', [['Enter or S', 'Start review'], ['C', 'Cram'], ['M', 'Missed cards'], ['D', 'Difficult cards'], ['N', 'New card, from any page']]),
        keys('Writing cards', [['Ctrl Enter', 'Save, ready for the next']])),
      keys('During a session', [
        ['Enter', 'Check the answer, or accept the outlined rating'], ['1 2 3 4', 'Again, Hard, Good, Easy'], ['↑ ↓', 'Move between labels'],
        ['Ctrl Enter', 'Check all labels now'], ['Alt Z', 'Enlarge the picture'], ['Alt U', 'Undo the last rating'], ['Esc', 'Pause']])),
  ], [{ label: 'Close', value: null }]);
}

document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return;
  if (view.onkeyAlways?.(e)) return e.preventDefault();
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  const typing = t.matches('textarea, select') || (t.matches('input') && !t.readOnly && !['checkbox', 'radio'].includes(t.type));
  if (typing) return;
  if (view.onkey?.(e)) return e.preventDefault();
  if (e.key === '?') { e.preventDefault(); showHelp(); }
  if (e.key.toLowerCase() === 'n' && page()[0] !== 'session') { e.preventDefault(); go('#/cards/new'); }
});
document.getElementById('help').addEventListener('click', showHelp);
window.addEventListener('hashchange', () => render()); // links, Back and Forward

store.onOtherTab(() => {
  derive();
  if (!['session', 'cards'].includes(page()[0])) render({ keepScroll: true }); // do not disturb studying or writing
});
store.onBlocked = () => {
  notice.textContent = 'An older version of this site is open in another tab. Close that tab to continue.';
};

/** A Chromebook tab can stay open for weeks: keep the numbers current, and pick up new units and site updates. */
const lookAgain = () => {
  if (document.visibilityState !== 'visible' || !onStudyPage()) return;
  if (Date.now() - openedAt > RELOAD_AFTER && navigator.serviceWorker?.controller) location.reload();
  else view.tick?.();
};
document.addEventListener('visibilitychange', lookAgain);
setInterval(lookAgain, 60_000);

/** Save a copy of the site and its published pictures, so that it opens without a connection (see sw.js). */
async function keepOfflineCopy() {
  if (!navigator.serviceWorker || !globalThis.caches) return;
  await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  await navigator.serviceWorker.ready;
  const here = new URL('./', location.href).href;
  const used = performance.getEntriesByType('resource').map((r) => r.name).filter((url) => url.startsWith(here) && !url.endsWith('/sw.js'));
  const pictures = state.units.filter((u) => u.source === 'site').flatMap((u) => [...u.cards, ...u.diagrams])
    .map((x) => x.picture).filter((p) => p && !p.startsWith('data:'));
  const files = new Set([here, ...used, ...['guide.html', ...pictures].map((f) => new URL(f, here).href)]);
  const cache = await caches.open('anatomy-study-files');
  for (const url of files) if (!await cache.match(url)) await cache.add(url).catch(() => {});
}

await store.open();
notice.textContent = store.problem;
await loadContent();
if (state.problems.length && state.items.length) {
  notice.append(h('a', { href: '#/data' }, 'Some published units did not load. See what is wrong.'));
}
ready = true;
render();
keepOfflineCopy().catch((e) => console.warn('No offline copy', e));
