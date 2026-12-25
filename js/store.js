// Everything saved on this device, in IndexedDB. Reads come from memory; writes go to both.
//   progress     { key, sched, stats }    one record per card, separate from content
//   cards        the student's own cards, and { id, deleted: true, updatedAt } for deleted ones
//   corrections  { key, answers, place, updatedAt }  changes laid over course content
//   units        { id, data }             imported unit files, without their pictures
//   images       { id: 'unit/picture', uri }  pictures of imported units, read when shown
//   meta         { key, value }           settings, and unfinished work to continue
import { splitPictures, unitChanges, unitRemoval } from './transfer.js';

const DB_NAME = 'anatomy-study';
const DB_VERSION = 2;
const STORES = { progress: 'key', cards: 'id', corrections: 'key', units: 'id', images: 'id', meta: 'key' };
const IN_MEMORY = ['progress', 'cards', 'corrections', 'units', 'meta'];
const DEFAULTS = { newPerDay: 20, unselected: [], folds: {}, lastBackup: null, session: null, typed: null, draft: null };

let db = null; // a promise for the open connection
const mem = Object.fromEntries(IN_MEMORY.map((name) => [name, new Map()]));
const pictures = new Map(); // used only when the browser refuses storage
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(DB_NAME) : null;

function connect() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => upgrade(req.result, req.transaction, e.oldVersion);
    req.onblocked = () => store.onBlocked?.(); // another tab still uses the previous version
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const opened = req.result;
      opened.onclose = () => { db = null; }; // the browser dropped the connection; the next use reconnects
      opened.onversionchange = () => { opened.close(); location.reload(); }; // a newer site opened in another tab
      resolve(opened);
    };
  });
}

/** Bring the database up to date. Add steps here; never change what an old step did. */
function upgrade(d, tx, from) {
  for (const [name, keyPath] of Object.entries(STORES)) {
    if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath });
  }
  if (from === 1) { // version 1 kept pictures inside the unit record
    tx.objectStore('units').openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (!cursor) return;
      const { data, pictures: found } = splitPictures(cursor.value.data);
      cursor.update({ id: cursor.value.id, data });
      found.forEach((p) => tx.objectStore('images').put(p));
      cursor.continue();
    };
  }
}

/** Run one all-or-nothing transaction. Reconnects once if the browser had dropped the connection. */
async function transaction(names, mode, work) {
  for (let again = false; ; again = true) {
    try {
      const opened = await (db ??= connect());
      return await new Promise((resolve, reject) => {
        const tx = opened.transaction(names, mode);
        let request;
        tx.oncomplete = () => resolve(request?.result);
        tx.onabort = tx.onerror = (e) => reject(tx.error ?? e.target.error ?? new Error('Saving failed.'));
        request = work(tx);
        if (mode === 'readwrite') tx.commit?.(); // finish even if the tab is closed in the next instant
      });
    } catch (e) {
      db = null; // never keep a connection that has just failed
      if (again || e.name !== 'InvalidStateError') throw e;
    }
  }
}

function load(name, records) {
  mem[name].clear();
  records.forEach((r) => mem[name].set(r[STORES[name]], r));
}

export const store = {
  /** False when storage cannot be used: the app still works, but nothing is kept. `problem` says why. */
  persistent: true,
  problem: '',
  onBlocked: null,

  async open() {
    try {
      await this.reload(IN_MEMORY);
      navigator.storage?.persist?.().catch(() => {}); // ask not to be cleared when disk space is low
    } catch (e) {
      console.error('Storage unavailable', e);
      this.persistent = false;
      this.problem = e.name === 'VersionError'
        ? 'This is an old copy of the site, and nothing you do in it is saved. Your progress is safe. Reload the page to get the current version.'
        : 'This browser is blocking storage, so progress and cards will be lost when you close the tab. Leave private browsing or allow site data.';
    }
  },

  async reload(names) {
    await Promise.all(names.map(async (name) =>
      load(name, await transaction([name], 'readonly', (tx) => tx.objectStore(name).getAll()))));
  },

  /** Runs after another tab saved something and this tab has read it. */
  onOtherTab(fn) {
    if (channel) channel.onmessage = async (e) => { if (Array.isArray(e.data)) { await this.reload(e.data); fn(); } };
  },

  /**
   * Save several records in one all-or-nothing step. Each change names a store and one of:
   * put: record | remove: key | removePrefix: start of keys | clear: true
   */
  async write(changes) {
    const names = [...new Set(changes.map((c) => c.store))];
    if (!names.length) return;
    if (this.persistent) {
      await transaction(names, 'readwrite', (tx) => {
        for (const c of changes) {
          const s = tx.objectStore(c.store);
          if (c.clear) s.clear();
          else if (c.put) s.put(c.put);
          else if (c.removePrefix) s.delete(IDBKeyRange.bound(c.removePrefix, `${c.removePrefix}\uffff`));
          else s.delete(c.remove);
        }
      });
    }
    for (const c of changes) {
      const m = mem[c.store] ?? (this.persistent ? null : pictures);
      if (!m) continue;
      if (c.clear) m.clear();
      else if (c.put) m.set(c.put[STORES[c.store]], c.put);
      else if (c.removePrefix) [...m.keys()].filter((k) => k.startsWith(c.removePrefix)).forEach((k) => m.delete(k));
      else m.delete(c.remove);
    }
    const shared = names.filter((n) => n !== 'meta' && n !== 'images'); // settings and drafts are this tab's own
    if (shared.length) channel?.postMessage(shared);
  },

  get progress() { return mem.progress; },
  saveProgress(key, record) {
    return this.write([record.sched || record.stats
      ? { store: 'progress', put: { key, ...record } }
      : { store: 'progress', remove: key }]);
  },

  get cards() { return [...mem.cards.values()].filter((c) => !c.deleted); },
  get cardRecords() { return [...mem.cards.values()]; }, // including deletion markers
  card: (id) => (mem.cards.get(id)?.deleted ? undefined : mem.cards.get(id)),
  saveCards(cards) { return this.write(cards.map((put) => ({ store: 'cards', put }))); },
  deleteCard(id, now = Date.now()) {
    // The marker stops an older backup from bringing the card back.
    return this.write([
      { store: 'cards', put: { id, deleted: true, updatedAt: now } },
      { store: 'progress', remove: id },
    ]);
  },

  get corrections() { return mem.corrections; },
  saveCorrection(put) { return this.write([{ store: 'corrections', put }]); },

  /** Imported unit files, without pictures. */
  get units() { return [...mem.units.values()].map((r) => r.data); },
  saveUnit(file) { return this.write(unitChanges(file)); },
  removeUnit(id) { return this.write(unitRemoval(id)); },
  async picture(unitId, name) {
    const id = `${unitId}/${name}`;
    const found = this.persistent
      ? await transaction(['images'], 'readonly', (tx) => tx.objectStore('images').get(id)) : pictures.get(id);
    if (!found) throw new Error(`The picture ${name} is missing.`);
    return found.uri;
  },

  /** A complete imported unit file again, pictures included. */
  async unitFile(id) {
    const { data } = mem.units.get(id);
    const names = new Set([...(data.cards ?? []), ...(data.diagrams ?? [])].map((x) => x.image).filter(Boolean));
    const images = {};
    for (const name of names) images[name] = await this.picture(id, name);
    return { ...data, images };
  },

  /** Nothing has ever been saved here: a new device, or one that was cleared. */
  get isNew() {
    return !mem.progress.size && !mem.cards.size && !mem.units.size && !this.get('lastBackup');
  },

  get: (key) => mem.meta.get(key)?.value ?? DEFAULTS[key],
  /** Settings apply at once, without waiting for the disk. */
  set(key, value) {
    mem.meta.set(key, { key, value });
    return this.write([{ store: 'meta', put: { key, value } }]).catch((e) => console.error('Setting not saved', e));
  },
};

export function newCardId() {
  if (crypto.randomUUID) return `local:${crypto.randomUUID()}`;
  const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `local:${hex}`;
}

/** Wording for a failed save. */
export const explain = (e) => (e?.name === 'QuotaExceededError'
  ? 'this device is out of storage space. Delete some files or downloads and try again.' : e?.message ?? 'unknown error');
