// Unit format: constants and validation. Used by the app, the tests and dev/unit-tool.mjs.
// This file decides what is valid. The explanation of each field is docs/CONTENT_SCHEMA.md.
import { normalize } from './answers.js';

export const UNIT_FORMAT = 'anatomy-study-unit';
export const UNIT_SCHEMA_VERSION = 1;

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DATA_IMAGE = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

const FIELDS = {
  root: ['$schema', 'format', 'schemaVersion', 'unit', 'topics', 'cards', 'diagrams', 'images', 'include'],
  unit: ['id', 'title', 'description', 'version'],
  topic: ['id', 'title'],
  text: ['id', 'type', 'topic', 'category', 'front', 'back', 'answers', 'note', 'source'],
  image: ['id', 'type', 'topic', 'category', 'prompt', 'image', 'alt', 'answers', 'note', 'marker', 'masks', 'source'],
  diagram: ['id', 'topic', 'category', 'title', 'image', 'alt', 'exercises', 'occlusionStyle', 'hotspots', 'note', 'source'],
  hotspot: ['id', 'answers', 'target', 'mask', 'hint'],
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';
const isFraction = (v) => typeof v === 'number' && v >= 0 && v <= 1;

/**
 * Check a complete unit (after its `include` files are merged in).
 * Returns { errors, warnings }: lists of { path, message }. A unit with errors is not loaded.
 * `requireEmbedded` is used for in-app imports, which cannot see image files on disk.
 */
export function validateUnit(data, { requireEmbedded = false } = {}) {
  const errors = [], warnings = [];
  const err = (path, message) => errors.push({ path, message });
  const warn = (path, message) => warnings.push({ path, message });

  if (!isObj(data)) return { errors: [{ path: '', message: 'The file is not a JSON object.' }], warnings };
  if (data.format !== UNIT_FORMAT) err('format', `Must be "${UNIT_FORMAT}".`);
  if (data.schemaVersion !== UNIT_SCHEMA_VERSION) {
    err('schemaVersion', `Must be ${UNIT_SCHEMA_VERSION}; found ${JSON.stringify(data.schemaVersion)}.`);
  }
  if (errors.length) return { errors, warnings };

  const extra = (path, obj, kind) => Object.keys(obj).filter((k) => !FIELDS[kind].includes(k))
    .forEach((k) => warn(`${path}.${k}`, 'Unknown field, ignored. Check the spelling.'));
  const id = (path, v, seen) => {
    if (typeof v !== 'string' || !ID.test(v)) err(path, 'Must be lowercase letters, digits and single hyphens.');
    else if (seen?.has(v)) err(path, `Duplicate id "${v}".`);
    seen?.add(v);
  };
  const text = (path, v) => { if (!isText(v)) err(path, 'Required text is missing.'); };
  const optText = (path, v) => { if (v !== undefined && typeof v !== 'string') err(path, 'Must be text.'); };
  const list = (path, v) => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) { err(path, 'Must be a list.'); return []; }
    return v;
  };
  const answers = (path, v, required) => {
    if (v === undefined && !required) return;
    if (!Array.isArray(v) || !v.length || !v.every(isText)) return err(path, 'Must list at least one answer, all text.');
    const folded = v.map(normalize);
    if (folded.some((a) => !a)) err(path, 'An answer has no letters or digits, so it can never be matched.');
    if (new Set(folded).size < folded.length) warn(path, 'Two answers are the same once case and punctuation are ignored.');
  };
  const point = (path, v) => {
    if (!isObj(v) || !isFraction(v.x) || !isFraction(v.y)) err(path, 'x and y must be fractions from 0 to 1.');
  };
  const rect = (path, v) => {
    if (!isObj(v) || ![v.x, v.y, v.w, v.h].every(isFraction) || v.w === 0 || v.h === 0) {
      return err(path, 'x, y, w and h must be fractions from 0 to 1, with w and h above 0.');
    }
    if (v.x + v.w > 1.001 || v.y + v.h > 1.001) err(path, 'The box extends past the edge of the image.');
  };
  const image = (path, v) => {
    if (!isText(v)) return err(path, 'An image is required.');
    if (Object.hasOwn(images, v)) return;
    if (/^[a-z][a-z0-9+.-]*:|^[/\\]|\\|(^|\/)\.\.(\/|$)/i.test(v)) {
      return err(path, 'Must be a path inside the unit folder, not a web address or absolute path.');
    }
    if (requireEmbedded) err(path, `"${v}" is not embedded in the file's "images" section.`);
  };
  const altLeak = (path, alt, names) => {
    const a = ` ${normalize(alt ?? '')} `;
    const leak = names.find((n) => normalize(n) && a.includes(` ${normalize(n)} `));
    if (leak) warn(path, `Gives away the answer "${leak}". Describe the picture without naming it.`);
  };

  const images = isObj(data.images) ? data.images : {};
  if (data.images !== undefined && !isObj(data.images)) err('images', 'Must be an object of name: data URI.');
  for (const [name, uri] of Object.entries(images)) {
    if (typeof uri !== 'string' || !DATA_IMAGE.test(uri)) {
      err(`images.${name}`, 'Must be a base64 data URI for a PNG, JPEG, WebP, GIF or SVG.');
    }
  }

  extra('file', data, 'root');
  if (requireEmbedded && data.include?.length) {
    err('include', 'An imported file must contain everything itself; "include" works only for published units.');
  }
  if (!isObj(data.unit)) { err('unit', 'Missing.'); return { errors, warnings }; }
  extra('unit', data.unit, 'unit');
  id('unit.id', data.unit.id);
  if (data.unit.id === 'local') err('unit.id', '"local" is reserved for cards made in the app.');
  text('unit.title', data.unit.title);
  optText('unit.description', data.unit.description);
  if (!Number.isInteger(data.unit.version) || data.unit.version < 1) err('unit.version', 'Must be a whole number, 1 or higher.');

  const topicIds = new Set();
  const topics = list('topics', data.topics);
  if (!topics.length) err('topics', 'At least one topic is required.');
  topics.forEach((t, i) => {
    const p = `topics[${i}]`;
    if (!isObj(t)) return err(p, 'Must be an object.');
    extra(p, t, 'topic');
    id(`${p}.id`, t.id, topicIds);
    text(`${p}.title`, t.title);
  });
  const placed = (p, x) => {
    if (!topicIds.has(x.topic)) err(`${p}.topic`, `No topic has the id ${JSON.stringify(x.topic)}.`);
    text(`${p}.category`, x.category);
    optText(`${p}.note`, x.note);
    optText(`${p}.source`, x.source);
  };

  const ids = new Set(); // cards and diagrams share one id space
  const cards = list('cards', data.cards);
  cards.forEach((c, i) => {
    let p = `cards[${i}]`;
    if (!isObj(c)) return err(p, 'Must be an object.');
    if (isText(c.id)) p += ` (${c.id})`;
    if (c.type !== 'text' && c.type !== 'image') return err(`${p}.type`, 'Must be "text" or "image".');
    extra(p, c, c.type);
    id(`${p}.id`, c.id, ids);
    placed(p, c);
    if (c.type === 'text') {
      text(`${p}.front`, c.front);
      text(`${p}.back`, c.back);
      answers(`${p}.answers`, c.answers, false);
    } else {
      optText(`${p}.prompt`, c.prompt);
      optText(`${p}.alt`, c.alt);
      image(`${p}.image`, c.image);
      answers(`${p}.answers`, c.answers, true);
      if (c.marker !== undefined) point(`${p}.marker`, c.marker);
      list(`${p}.masks`, c.masks).forEach((m, j) => rect(`${p}.masks[${j}]`, m));
      if (Array.isArray(c.answers)) altLeak(`${p}.alt`, c.alt, c.answers);
    }
  });

  const diagrams = list('diagrams', data.diagrams);
  diagrams.forEach((d, i) => {
    let p = `diagrams[${i}]`;
    if (!isObj(d)) return err(p, 'Must be an object.');
    if (isText(d.id)) p += ` (${d.id})`;
    extra(p, d, 'diagram');
    id(`${p}.id`, d.id, ids);
    placed(p, d);
    text(`${p}.title`, d.title);
    optText(`${p}.alt`, d.alt);
    image(`${p}.image`, d.image);
    const ex = Array.isArray(d.exercises) ? d.exercises : [];
    if (!ex.length || !ex.every((e) => e === 'label' || e === 'occlusion')) {
      err(`${p}.exercises`, 'Must list "label", "occlusion" or both.');
    }
    if (d.occlusionStyle !== undefined && !['hide-one', 'hide-all'].includes(d.occlusionStyle)) {
      err(`${p}.occlusionStyle`, 'Must be "hide-one" or "hide-all".');
    }
    const spots = list(`${p}.hotspots`, d.hotspots);
    if (!spots.length) err(`${p}.hotspots`, 'At least one hotspot is required.');
    const spotIds = new Set(), targets = [];
    spots.forEach((h, j) => {
      const q = `${p}.hotspots[${j}]`;
      if (!isObj(h)) return err(q, 'Must be an object.');
      extra(q, h, 'hotspot');
      id(`${q}.id`, h.id, spotIds);
      answers(`${q}.answers`, h.answers, true);
      optText(`${q}.hint`, h.hint);
      if (h.target !== undefined) {
        point(`${q}.target`, h.target);
        const twin = targets.find((t) => Math.hypot(t.x - h.target?.x, t.y - h.target?.y) < 0.01);
        if (twin) warn(`${q}.target`, `Almost the same place as "${twin.id}". Check both on the picture.`);
        targets.push({ ...h.target, id: h.id });
      }
      if (h.mask !== undefined) rect(`${q}.mask`, h.mask);
      if (h.target === undefined && h.mask === undefined) err(q, 'Needs a target point, a mask box, or both.');
      else if (ex.includes('occlusion') && h.mask === undefined) {
        warn(q, 'Has no mask, so it makes no image-occlusion card.');
      }
    });
    if (ex.includes('occlusion') && !spots.some((h) => h?.mask)) err(`${p}.hotspots`, 'Image occlusion needs at least one mask.');
    altLeak(`${p}.alt`, d.alt, spots.flatMap((h) => (Array.isArray(h?.answers) ? h.answers : [])));
  });

  if (!cards.length && !diagrams.length) warn('cards', 'This unit has no cards or diagrams.');
  return { errors, warnings };
}

/** Append the cards, diagrams and topics of included files to the main file. */
export function mergeIncludes(main, parts) {
  const out = { ...main };
  delete out.include;
  for (const key of ['topics', 'cards', 'diagrams']) {
    out[key] = [...(main[key] ?? []), ...parts.flatMap((p) => p[key] ?? [])];
  }
  return out;
}

/**
 * Shape a valid unit file into what the app uses. `pictureOf(name)` gives a picture's address,
 * or a function that fetches it when it is first shown.
 */
export function toUnit(data, source, pictureOf) {
  const withPicture = (x) => (x.image ? { ...x, picture: pictureOf(x.image) } : x);
  return {
    ...data.unit,
    source, // 'site' or 'imported'
    raw: data,
    topics: data.topics,
    cards: (data.cards ?? []).map(withPicture),
    diagrams: (data.diagrams ?? []).map(withPicture),
  };
}

/** Permanent ids of everything studied in a unit file; used to describe an update. */
export function unitKeys(data) {
  return [
    ...(data.cards ?? []).map((c) => c.id),
    ...(data.diagrams ?? []).flatMap((d) => d.hotspots.map((h) => `${d.id}#${h.id}`)),
  ];
}
