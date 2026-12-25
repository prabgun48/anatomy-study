// Units & backup: add units, save and restore backups, settings.
import { h, plural, toast, dialog, download } from '../dom.js';
import { store, explain } from '../store.js';
import { state, derive, SITE_VERSION } from '../state.js';
import { embedUnit } from '../content.js';
import { unitKeys } from '../schema.js';
import { buildBackup, readFile, mergeChanges, replaceChanges, missingUnits, backupStatus, unitChanges } from '../transfer.js';
import { backupText } from './session.js';

/** Safari in a normal window. The site opened as its own app is not affected. */
const isSafari = () => /^((?!chrom|crios|fxios|edg|android).)*safari/i.test(navigator.userAgent)
  && !matchMedia('(display-mode: standalone)').matches;

const stamp = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};

// ---------- saving backups ----------

/** Download a backup, and say whether that worked. Units are large and can be imported again, so they are left out unless asked for. */
export async function saveBackup({ withUnits = false } = {}) {
  try {
    const units = withUnits ? await Promise.all(store.units.map((u) => store.unitFile(u.unit.id))) : [];
    const name = `anatomy-${withUnits ? 'everything' : 'backup'}-${stamp()}.json`;
    download(name, buildBackup({
      contents: 'full', progress: [...store.progress.values()], cards: store.cardRecords, corrections: [...store.corrections.values()],
      units, unitList: store.units.map((u) => ({ id: u.unit.id, title: u.unit.title, version: u.unit.version })),
      settings: { newPerDay: store.get('newPerDay') },
    }));
    store.set('lastBackup', Date.now());
    toast(`Saved ${name} to your downloads.`);
    return true;
  } catch (e) {
    toast(`No backup was saved: ${explain(e)}`);
    return false;
  }
}

const saveMyCards = () => download(`anatomy-my-cards-${stamp()}.json`, buildBackup({ contents: 'cards', cards: store.cards }));

// ---------- the page ----------

export function dataView({ redraw, refresh }) {
  // Every imported file is listed, even one the published version currently overrides.
  const inUse = (id, source) => state.units.some((u) => u.id === id && u.source === source);
  const rows = [
    ...state.siteFiles.map((f) => ({ ...f.data, source: 'site' })),
    ...store.units.map((d) => ({ ...d, source: 'imported' })),
  ].map((d) => ({ ...d, active: inUse(d.unit.id, d.source) }));
  const backup = backupStatus({ lastBackup: store.get('lastBackup'), progress: store.progress, cardRecords: store.cardRecords });
  const last = store.get('lastBackup');
  // Progress whose unit is not here, for example after restoring a backup without the unit files.
  const waiting = new Map();
  for (const key of store.progress.keys()) {
    const id = key.split(':')[0];
    if (id !== 'local' && !state.units.some((u) => u.id === id)) waiting.set(id, (waiting.get(id) ?? 0) + 1);
  }

  const kept = h('p', { class: 'tip' });
  if (isSafari()) {
    kept.className = 'warn';
    kept.textContent = 'Safari erases a site’s data after seven days of browsing without a visit to it. Use Chrome on this device, or add the site to the Dock or Home Screen and open it from there.';
  } else navigator.storage?.persisted?.().then((safe) => {
    kept.textContent = safe ? 'This browser has agreed not to clear this site by itself.'
      : 'If this device runs out of space, the browser may clear this site by itself. Bookmarking or installing the site makes that less likely.';
  });

  return h('div', { class: 'page' },
    h('h1', {}, 'Units & backup'),
    state.problems.length > 0 && h('section', { class: 'problems', role: 'alert' },
      h('h2', {}, 'Some published units did not load'),
      h('ul', {}, state.problems.slice(0, 20).map((p) => h('li', {}, h('strong', {}, p.unit), ` ${p.message}`)))),

    h('section', {}, h('h2', {}, 'Add units or restore a backup'),
      h('p', {}, 'Choose unit files, backup files, or several at once. You will see what is inside before anything changes.'),
      h('button', { type: 'button', class: 'primary', id: 'choose-files', onclick: () => chooseFiles(refresh) }, 'Choose files')),

    h('section', {}, h('h2', {}, 'Back up'),
      h('p', {}, 'Your progress and cards exist only in this browser. A backup is a small file you can keep in Google Drive.'),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'primary', id: 'save-backup', onclick: async () => { await saveBackup(); redraw(); } }, 'Save a backup'),
        h('span', { class: 'tip' }, last ? `Last backup: ${new Date(last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.` : backup.due ? '' : 'No backup from this device yet.')),
      backup.due && h('p', { class: 'warn' }, backupText(backup)),
      h('details', { class: 'more' }, h('summary', {}, 'Other exports'),
        h('div', { class: 'other-files' },
          h('button', { type: 'button', class: 'secondary', id: 'save-everything', disabled: !store.units.length, onclick: async () => { await saveBackup({ withUnits: true }); redraw(); } }, 'Save everything, with imported units'),
          h('p', { class: 'tip' }, 'One large file that sets up another device completely.'),
          h('button', { type: 'button', class: 'secondary', id: 'save-cards', disabled: !store.cards.length, onclick: saveMyCards }, 'Save only my cards'),
          h('p', { class: 'tip' }, 'The cards you wrote, without progress. Good for sharing.'))),
      kept),

    h('section', {}, h('h2', {}, 'Units'),
      h('ul', { class: 'unit-list' }, rows.map((d) => h('li', {},
        h('div', {}, h('strong', {}, d.unit.title),
          h('span', { class: `badge ${d.source}` }, d.source === 'site' ? 'Published with this site' : 'Imported on this device'),
          h('p', { class: 'tip' }, `Version ${d.unit.version}. ${plural(d.cards?.length ?? 0, 'card')}, ${plural(d.diagrams?.length ?? 0, 'diagram')}.`
            + (d.active ? '' : ' Not in use: the other copy of this unit is newer.'))),
        h('div', { class: 'actions' },
          d.active && h('button', { type: 'button', class: 'secondary', onclick: () => exportUnit(d.unit.id) }, 'Export'),
          d.source === 'imported' && h('button', { type: 'button', class: 'danger', onclick: () => removeUnit(d.unit, redraw) }, 'Remove'))))),
      waiting.size > 0 && h('p', { class: 'warn' }, `Progress is kept for ${plural(waiting.size, 'unit')} not on this device: `
        + `${[...waiting].map(([id, n]) => `${id} (${plural(n, 'card')})`).join(', ')}. Add the unit again to continue it.`),
      h('p', { class: 'tip' }, `Cards you wrote yourself: ${store.cards.length}. They are stored separately and are not part of any unit.`)),

    h('section', {}, h('h2', {}, 'Settings'),
      h('label', { class: 'field inline' }, 'New cards per day', h('input', {
        type: 'number', min: '0', max: '999', id: 'new-per-day', value: String(store.get('newPerDay')),
        onchange: async (e) => {
          const n = Math.min(999, Math.max(0, Math.round(Number(e.target.value) || 0)));
          e.target.value = String(n);
          await store.set('newPerDay', n);
          toast('Setting saved.');
        },
      })),
      h('p', { class: 'tip' }, `Site version ${SITE_VERSION}. `, h('a', { href: 'guide.html' }, 'Set-up and care guide'))));
}

async function exportUnit(id) {
  try {
    const unit = state.units.find((u) => u.id === id);
    download(`${id}.json`, await embedUnit(unit));
  } catch (e) {
    toast(`The unit was not exported: ${explain(e)}`);
  }
}

async function removeUnit(unit, redraw) {
  const ok = await dialog('Remove this unit?', h('p', {}, `“${unit.title}” will be removed from this device. Your progress is kept and returns if you import the unit again.`),
    [{ label: 'Remove unit', value: true, kind: 'danger' }, { label: 'Cancel', value: false }]);
  if (!ok) return;
  await store.removeUnit(unit.id);
  derive();
  redraw();
  toast('Unit removed.');
}

// ---------- importing ----------

/** Ask for files, show what they contain, and import them once confirmed. */
export function chooseFiles(refresh) {
  document.getElementById('import-file')?.remove();
  const input = h('input', {
    type: 'file', multiple: true, accept: '.json,application/json', id: 'import-file', hidden: true,
    onchange: async () => {
      const files = [...input.files];
      input.remove();
      if (files.length && await importFiles(files)) { derive(); refresh(); }
    },
  });
  document.body.append(input);
  input.click();
}

async function importFiles(files) {
  toast('Reading the files…'); // large units take a moment
  const read = await Promise.all(files.map(async (f) => {
    try {
      return { name: f.name, ...readFile(await f.text()) };
    } catch (e) {
      return { name: f.name, kind: 'none', reason: e.message };
    }
  }));
  // Lower versions first, so that the newest of several copies of a unit is the one that stays.
  const units = read.filter((r) => r.kind === 'unit' && !r.errors.length).sort((a, b) => a.data.unit.version - b.data.unit.version);
  const backups = read.filter((r) => r.kind === 'backup');
  const usable = units.length + backups.length;
  const body = read.map((r) => h('div', { class: 'file' }, h('h3', {}, r.name), describe(r, units)));

  let choice = await dialog(usable ? 'Import this?' : 'Nothing here can be imported', body, usable ? [
    { label: !backups.length ? `Import ${units.length === 1 ? 'unit' : 'units'}` : store.isNew ? 'Restore' : 'Combine with this device', value: 'add', kind: 'primary' },
    ...(read.length === 1 && backups.length && backups[0].data.contents === 'full' && !store.isNew
      ? [{ label: 'Replace this device', value: 'replace', kind: 'danger' }] : []),
    { label: 'Cancel', value: null },
  ] : [{ label: 'Close', value: null }]);
  if (!choice) return false;

  const device = () => ({ progress: store.progress, cardRecords: store.cardRecords, corrections: store.corrections, units: store.units });
  try {
    if (choice === 'replace') {
      const sure = await dialog('Replace your progress and cards?',
        h('p', {}, 'Everything you studied and wrote on this device will be replaced by the file. A backup of this device is saved to your downloads first, in case you change your mind. Imported units stay.'),
        [{ label: 'Save a backup, then replace', value: true, kind: 'danger' }, { label: 'Cancel', value: false }]);
      if (!sure) return false;
      if (!await saveBackup()) return false; // never replace anything without it
      await store.write(replaceChanges(backups[0].data, device()));
      toast('This device now matches the backup.');
      return true;
    }
    const wasEmpty = store.isNew;
    for (const u of units) await store.write(unitChanges(u.data));
    let updated = 0;
    for (const b of backups) {
      const changes = mergeChanges(b.data, device());
      await store.write(changes);
      updated += changes.filter((c) => c.put && c.store !== 'images').length;
    }
    // A device filled from a backup is already backed up.
    if (wasEmpty && backups.length) store.set('lastBackup', Math.max(...backups.map((b) => Date.parse(b.data.exportedAt) || 0)));
    toast([units.length && `${plural(units.length, 'unit')} imported.`,
      backups.length && (updated ? `${plural(updated, 'record')} updated.` : 'This device was already up to date.')].filter(Boolean).join(' '));
    return true;
  } catch (e) {
    await dialog('Import stopped', h('p', {}, `Not everything could be saved: ${explain(e)}`), [{ label: 'Close', value: null }]);
    return true;
  }
}

/** What one chosen file contains and what importing it would do. */
function describe(r, units) {
  if (r.kind === 'none') return h('p', { class: 'warn' }, `Will be skipped. ${r.reason}`);
  if (r.kind === 'unit') return r.errors.length ? [
    h('p', { class: 'warn' }, `Will be skipped. This unit has ${plural(r.errors.length, 'problem')} to fix:`), issueList(r.errors),
  ] : describeUnit(r);

  const { data, skipped } = r;
  const live = data.cards.filter((c) => !c.deleted).length;
  const missing = missingUnits(data, [...state.units.map((u) => u.id), ...units.map((u) => u.data.unit.id)]);
  return [
    h('p', {}, `Backup from ${new Date(data.exportedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}: progress on ${plural(data.progress.length, 'card')}, `
      + `${plural(live, 'card')} you wrote${data.units.length ? `, ${plural(data.units.length, 'imported unit')}` : ''}. `
      + (store.isNew ? '' : 'Combining keeps whichever is newer for each card.')),
    missing.length > 0 && h('p', { class: 'warn' }, `It also has progress for ${missing.join(', ')}. Import ${missing.length === 1 ? 'that unit' : 'those units'} too to see it.`),
    skipped > 0 && h('p', { class: 'warn' }, `${plural(skipped, 'damaged record')} will be skipped.`),
  ];
}

function describeUnit({ data, warnings }) {
  const { id, title, version } = data.unit;
  const mine = store.units.find((u) => u.unit.id === id);
  const site = state.siteFiles.find((f) => f.data.unit.id === id)?.data;
  const cards = data.cards ?? [];
  const parts = [h('p', {}, h('strong', {}, title), ` version ${version}: `,
    `${plural(cards.filter((c) => c.type === 'text').length, 'text card')}, `,
    `${plural(cards.filter((c) => c.type === 'image').length, 'image card')}, `,
    `${plural(data.diagrams?.length ?? 0, 'diagram')}.`)];
  const current = mine ?? site;
  if (current) {
    const before = new Set(unitKeys(current)), after = unitKeys(data);
    const kept = after.filter((k) => before.has(k)).length;
    parts.push(h('p', {}, `Replaces version ${current.unit.version}: ${after.length - kept} added, ${before.size - kept} removed, ${kept} kept. Your progress on kept cards stays as it is.`));
    if (kept < before.size / 2) parts.push(h('p', { class: 'warn' }, 'Most of the cards you have now are missing from this version. If it is meant to be an update, its card ids were changed, and progress on those cards would not carry over.'));
    if (mine && version <= mine.unit.version) parts.push(h('p', { class: 'warn' }, 'This is not newer than the version you already imported.'));
  }
  if (site && version <= site.unit.version) {
    parts.push(h('p', { class: 'warn' }, `The site publishes version ${site.unit.version} of this unit, which will be used instead. To use this file, raise its version number.`));
  }
  if (warnings.length) parts.push(h('details', {}, h('summary', {}, plural(warnings.length, 'warning')), issueList(warnings)));
  return parts;
}

const issueList = (issues) => h('ul', { class: 'issues' },
  issues.slice(0, 25).map((i) => h('li', {}, h('code', {}, i.path), ` ${i.message}`)),
  issues.length > 25 && h('li', {}, `and ${issues.length - 25} more`));
