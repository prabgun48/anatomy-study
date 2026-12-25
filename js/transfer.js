// Backup and unit files. Pure functions: they describe changes, and the store applies them.
import { UNIT_FORMAT, validateUnit } from './schema.js';

export const BACKUP_FORMAT = 'anatomy-study-backup';
export const BACKUP_VERSION = 1;
const WEEK = 7 * 86_400_000;
const FIRST_BACKUP_AFTER = 10; // changed cards, before the first reminder

// ---------- units ----------

/** Pictures are stored one by one, apart from their unit, and read only when shown. */
export function splitPictures(file) {
  const { images = {}, ...data } = file;
  return { data, pictures: Object.entries(images).map(([name, uri]) => ({ id: `${data.unit.id}/${name}`, uri })) };
}

/** Changes that install a unit file in place of any earlier version. Progress is not involved. */
export function unitChanges(file) {
  const { data, pictures } = splitPictures(file);
  const { id } = data.unit;
  return [
    { store: 'units', put: { id, data } },
    { store: 'images', removePrefix: `${id}/` },
    ...pictures.map((put) => ({ store: 'images', put })),
  ];
}

export const unitRemoval = (id) => [{ store: 'units', remove: id }, { store: 'images', removePrefix: `${id}/` }];

// ---------- backups ----------

/** contents: 'full' (progress, cards, corrections, and optionally whole units) or 'cards'. */
export function buildBackup({
  contents, progress = [], cards = [], corrections = [], units = [], unitList = [], settings = {}, now = Date.now(),
}) {
  return {
    format: BACKUP_FORMAT, version: BACKUP_VERSION, contents, exportedAt: new Date(now).toISOString(),
    settings, progress, cards, corrections,
    unitList, // imported units on this device: [{ id, title, version }], so a restore can say what is missing
    units,    // whole unit files, only when asked for
  };
}

const num = Number.isFinite;
const strings = (list) => Array.isArray(list) && list.every((x) => typeof x === 'string');
const isObj = (x) => x !== null && typeof x === 'object';
const RATINGS = ['again', 'hard', 'good', 'easy'];

const goodSched = (s) => s === null || (isObj(s) && ['learning', 'review', 'relearning'].includes(s.state)
  && [s.step, s.due, s.interval, s.ease, s.reps, s.lapses, s.introduced, s.updatedAt].every(num));
const goodStats = (s) => s === null || (isObj(s) && [s.seen, s.again, s.updatedAt].every(num)
  && Array.isArray(s.recent) && s.recent.every((r) => RATINGS.includes(r)) && isObj(s.spots));
const goodProgress = (p) => typeof p?.key === 'string' && goodSched(p.sched) && goodStats(p.stats);

function goodCard(c) {
  if (typeof c?.id !== 'string' || !c.id.startsWith('local:') || !num(c.updatedAt)) return false;
  if (c.deleted === true) return true;
  return ['unitId', 'unitTitle', 'topicId', 'topicTitle', 'category', 'front', 'back'].every((k) => typeof c[k] === 'string')
    && strings(c.answers);
}

const goodSpot = (s) => s === undefined || (isObj(s) && Object.values(s).every((n) => num(n) && n >= 0 && n <= 1));
const goodCorrection = (c) => typeof c?.key === 'string' && num(c.updatedAt) && strings(c.answers)
  && (c.place === null || (isObj(c.place) && isObj(c.place.from) && goodSpot(c.place.target) && goodSpot(c.place.mask)));

const CHECKS = {
  progress: goodProgress, cards: goodCard, corrections: goodCorrection,
  units: (u) => validateUnit(u, { requireEmbedded: true }).errors.length === 0,
};

/**
 * Work out what a chosen file is.
 * Returns { kind: 'unit', data, errors, warnings } | { kind: 'backup', data, skipped }
 * or throws an Error whose message can be shown as is.
 */
export function readFile(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`This file is not valid JSON, so it may be damaged or incomplete. ${e.message}`);
  }
  if (data?.format === UNIT_FORMAT) {
    return { kind: 'unit', data, ...validateUnit(data, { requireEmbedded: true }) };
  }
  if (data?.format !== BACKUP_FORMAT) {
    throw new Error('This is not a study unit or a backup from this site.');
  }
  if (data.version !== BACKUP_VERSION) {
    throw new Error(`This backup uses format version ${data.version}; this site reads version ${BACKUP_VERSION}.`);
  }
  const clean = { ...data };
  let skipped = 0;
  for (const [name, isGood] of Object.entries(CHECKS)) {
    const list = Array.isArray(data[name]) ? data[name] : [];
    clean[name] = list.filter(isGood);
    skipped += list.length - clean[name].length;
  }
  clean.unitList = Array.isArray(data.unitList) ? data.unitList.filter((u) => typeof u?.id === 'string' && typeof u.title === 'string') : [];
  return { kind: 'backup', data: clean, skipped };
}

const newer = (a, b) => (!a ? b ?? null : !b ? a : b.updatedAt > a.updatedAt ? b : a);

/** Units in the backup that this device lacks or has in an older version. Units never go backwards. */
const unitsToAdd = (backup, units) => backup.units.filter((u) => {
  const mine = units.find((x) => x.unit.id === u.unit.id);
  return !mine || u.unit.version > mine.unit.version;
});

/**
 * Changes that combine a backup with what is on this device. For each card the most recent
 * schedule, the most recent stats and the most recent edit win, each on its own.
 * device: { progress: Map, cardRecords: [], corrections: Map, units: [] }
 */
export function mergeChanges(backup, device) {
  const changes = [];
  for (const p of backup.progress) {
    const mine = device.progress.get(p.key);
    const sched = newer(mine?.sched, p.sched), stats = newer(mine?.stats, p.stats);
    if (sched !== (mine?.sched ?? null) || stats !== (mine?.stats ?? null)) {
      changes.push({ store: 'progress', put: { key: p.key, sched, stats } });
    }
  }
  const localCards = new Map(device.cardRecords.map((c) => [c.id, c]));
  for (const c of backup.cards) {
    if (newer(localCards.get(c.id), c) === c) changes.push({ store: 'cards', put: c });
  }
  for (const c of backup.corrections) {
    if (newer(device.corrections.get(c.key), c) === c) changes.push({ store: 'corrections', put: c });
  }
  return [...changes, ...unitsToAdd(backup, device.units).flatMap(unitChanges)];
}

/**
 * Changes that make this device's progress and cards match a backup exactly.
 * Imported units are never removed: they are not progress, and a backup may leave them out.
 */
export function replaceChanges(backup, device) {
  return [
    ...['progress', 'cards', 'corrections'].flatMap((store) => [
      { store, clear: true }, ...backup[store].map((put) => ({ store, put })),
    ]),
    ...unitsToAdd(backup, device.units).flatMap(unitChanges),
    ...(num(backup.settings?.newPerDay) ? [{ store: 'meta', put: { key: 'newPerDay', value: backup.settings.newPerDay } }] : []),
  ];
}

/** Units that a backup has progress for but that are neither in it nor on this device. */
export function missingUnits(backup, unitIds) {
  const have = new Set([...unitIds, ...backup.units.map((u) => u.unit.id)]);
  return backup.unitList.filter((u) => !have.has(u.id)).map((u) => u.title);
}

/** How much is not in a backup yet, and whether it is time to remind the student. */
export function backupStatus({ lastBackup, progress, cardRecords, now = Date.now() }) {
  const since = lastBackup ?? 0;
  const changed = [...progress.values()].filter((p) => Math.max(p.sched?.updatedAt ?? 0, p.stats?.updatedAt ?? 0) > since).length
    + cardRecords.filter((c) => c.updatedAt > since).length;
  const due = changed > 0 && (lastBackup ? now - lastBackup >= WEEK : changed >= FIRST_BACKUP_AFTER);
  return { due, changed, days: lastBackup ? Math.floor((now - lastBackup) / 86_400_000) : null };
}
