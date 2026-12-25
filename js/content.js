// Loads published units, combines them with units imported on this device, and lays
// the student's corrections over them.
import { validateUnit, mergeIncludes, toUnit } from './schema.js';
import { normalize } from './answers.js';

const ROOT = 'content/';
const byTitle = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare; // Unit 2 before Unit 10

// ---------- published units ----------

/** Read a file. Errors carry `missing` (no such file) or `offline` (no connection). */
async function read(url) {
  let res;
  try {
    res = await fetch(url, { cache: 'no-cache' }); // always check for a newer version
  } catch {
    throw Object.assign(new Error(`${url} could not be downloaded. Check the connection.`), { offline: true });
  }
  if (res.status === 404) throw Object.assign(new Error(`${url} does not exist.`), { missing: true });
  if (!res.ok) throw new Error(`${url} could not be loaded (${res.status}).`);
  return res.text();
}

async function readJson(url) {
  const text = await read(url);
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`${url} is not valid JSON: ${e.message}`);
  }
}

/** One unit per line. Blank lines, # comments, stray quotes, commas and slashes do no harm. */
export function parseUnitList(text) {
  const names = text.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').replace(/^[\s"'/]+|[\s"',/]+$/g, ''));
  return [...new Set(names.filter(Boolean))];
}

/** content/units/NAME/unit.json with separate files and pictures. */
async function loadFolder(name) {
  const base = `${ROOT}units/${name}/`;
  const main = await readJson(`${base}unit.json`);
  const parts = await Promise.all((main.include ?? []).map((f) => readJson(base + f).catch((e) => {
    throw new Error(e.message, { cause: e }); // a missing part must not look like a missing unit
  })));
  return { data: mergeIncludes(main, parts), base };
}

/** content/units/NAME.json, the same single file that can be imported in the app. */
async function loadSingle(name) {
  return { data: await readJson(`${ROOT}units/${name}.json`), base: `${ROOT}units/${name}/` };
}

async function loadUnit(entry) {
  const name = entry.replace(/\.json$/i, '');
  const [first, second] = name === entry ? [loadFolder, loadSingle] : [loadSingle, loadFolder];
  const { data, base } = await first(name).catch((e) => {
    // Offline, the form that does not exist fails like one that was never saved, so always try the other.
    if (!e.missing && !e.offline) throw e;
    return second(name).catch((e2) => {
      if (e.missing && e2.missing) {
        throw new Error(`No unit named "${name}" was found in content/units. `
          + 'Check that it was uploaded, and that content/units.txt spells it the same way, including capital letters.');
      }
      throw e2.missing ? e : e2;
    });
  });
  const { errors, warnings } = validateUnit(data);
  if (errors.length) return { problems: errors.map((e) => ({ unit: name, message: `${e.path}: ${e.message}` })) };
  warnings.forEach((w) => console.warn(`[${name}] ${w.path}: ${w.message}`));
  return { data, pictureOf: (image) => data.images?.[image] ?? base + image };
}

/** Read content/units.txt and every unit in it. One broken unit does not stop the others. */
export async function loadSiteUnits() {
  const files = [], problems = [];
  let names;
  try {
    names = parseUnitList(await read(`${ROOT}units.txt`));
  } catch (e) {
    return { files, problems: [{ unit: 'units.txt', message: e.message, offline: e.offline }] };
  }
  const loaded = await Promise.all(names.map((name) =>
    loadUnit(name).catch((e) => ({ problems: [{ unit: name, message: e.message, offline: e.offline }] }))));
  for (const r of loaded) {
    if (r.problems) problems.push(...r.problems);
    else if (files.some((f) => f.data.unit.id === r.data.unit.id)) {
      problems.push({ unit: r.data.unit.id, message: 'Two published units use this id. Only the first was loaded.' });
    } else files.push(r);
  }
  return { files, problems };
}

// ---------- combining ----------

/**
 * When a unit is both published and imported, the higher version is used, and a tie
 * goes to the published one. Progress is keyed by card id, so it applies to either.
 */
export function combineUnits(siteFiles, importedFiles, corrections, readPicture) {
  const chosen = siteFiles.map((f) => ({ ...f, source: 'site' }));
  for (const data of importedFiles) {
    const file = { data, source: 'imported', pictureOf: (image) => () => readPicture(data.unit.id, image) };
    const i = chosen.findIndex((f) => f.data.unit.id === data.unit.id);
    if (i < 0) chosen.push(file);
    else if (data.unit.version > chosen[i].data.unit.version) chosen[i] = file;
  }
  return chosen.map((f) => toUnit(applyCorrections(f.data, corrections), f.source, f.pictureOf))
    .sort((a, b) => byTitle(a.title, b.title));
}

export const samePlace = (a, b) => ['x', 'y', 'w', 'h'].every((k) => a?.[k] === b?.[k]);

/**
 * Lay the student's corrections over a unit file, which itself is never changed:
 *   answers  extra accepted answers, added to the unit's own
 *   place    a moved pin or mask. It applies only while the unit still has the position it
 *            corrected (`from`), so a later version that moves the pin is not overruled.
 * `added` and `original` mark what was changed, for the Cards page.
 */
export function applyCorrections(data, corrections) {
  const fix = (key, x) => {
    const c = corrections.get(key);
    if (!c) return x;
    const out = { ...x };
    const known = new Set((x.answers ?? []).map(normalize));
    const added = c.answers.filter((a) => !known.has(normalize(a)));
    if (added.length) Object.assign(out, { answers: [...(x.answers ?? []), ...added], added });
    const point = x.marker ? 'marker' : 'target';
    if (c.place && samePlace(c.place.from.target, x[point]) && samePlace(c.place.from.mask, x.mask)) {
      if (c.place.target) out[point] = c.place.target;
      if (c.place.mask) out.mask = c.place.mask;
      out.original = c.place.from;
    }
    return out;
  };
  const id = data.unit.id;
  return !corrections.size ? data : {
    ...data,
    cards: (data.cards ?? []).map((c) => fix(`${id}:${c.id}`, c)),
    diagrams: (data.diagrams ?? []).map((d) => ({
      ...d, hotspots: d.hotspots.map((h) => fix(`${id}:${d.id}#${h.id}`, h)),
    })),
  };
}

/**
 * Units and topics to list, including ones that exist only because a local card uses them.
 * Later importing a unit with the same id picks those local cards up automatically.
 */
export function buildOutline(units, localCards) {
  const outline = units.map((u) => ({ id: u.id, title: u.title, source: u.source, topics: u.topics.map((t) => ({ ...t })) }));
  for (const c of localCards) {
    let u = outline.find((x) => x.id === c.unitId);
    if (!u) outline.push(u = { id: c.unitId, title: c.unitTitle, source: 'local', topics: [] });
    if (!u.topics.some((t) => t.id === c.topicId)) u.topics.push({ id: c.topicId, title: c.topicTitle, local: true });
  }
  return outline.sort((a, b) => byTitle(a.title, b.title));
}

export const slug = (title) => title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'untitled';

// ---------- exporting a unit ----------

/** A single self-contained unit file: pictures embedded, corrections written in. */
export async function embedUnit(unit) {
  const marks = ['added', 'original', 'images', '$schema'];
  const data = JSON.parse(JSON.stringify(unit.raw, (k, v) => (marks.includes(k) ? undefined : v)));
  data.images = {};
  for (const x of [...unit.cards, ...unit.diagrams]) {
    if (!x.picture || data.images[x.image]) continue;
    const url = typeof x.picture === 'function' ? await x.picture() : x.picture;
    data.images[x.image] = url.startsWith('data:') ? url : await asDataUri(url);
  }
  return data;
}

async function asDataUri(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} could not be loaded (${res.status}).`);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
