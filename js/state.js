// Content and derived lists shared by the views.
import { store } from './store.js';
import { loadSiteUnits, combineUnits, buildOutline } from './content.js';
import { buildItems, Session } from './session.js';

export const SITE_VERSION = '2 (December 24, 2026)'; // shown on the Units & backup page

export const state = {
  siteFiles: [], problems: [],
  units: [], outline: [], items: [],
  session: null,               // the study session in progress, if any
};

export async function loadContent() {
  const { files, problems } = await loadSiteUnits();
  state.siteFiles = files;
  state.problems = problems;
  derive();
}

/** Recompute lists after units, local cards or corrections change. */
export function derive() {
  state.units = combineUnits(state.siteFiles, store.units, store.corrections, (unit, name) => store.picture(unit, name));
  state.outline = buildOutline(state.units, store.cards);
  state.items = buildItems(state.units, store.cards, state.outline);
  state.session?.refresh(state.items);
}

/** The session that was open when the page closed, if it still makes sense to continue it. */
export const savedSession = () => Session.resume(store.get('session'), state.items, store.progress);

/** Remember another accepted answer for a card, or for one label of a diagram (`spot`). */
export async function acceptAnswer(item, spot, text) {
  const updatedAt = Date.now();
  if (item.source === 'local') {
    await store.saveCards([{ ...item.card, answers: [...item.card.answers, text], updatedAt }]);
  } else {
    const key = spot ? `${item.unitId}:${item.diagram.id}#${spot.id}` : item.key;
    const old = store.corrections.get(key) ?? { place: null, answers: [] };
    await store.saveCorrection({ ...old, key, answers: [...old.answers, text], updatedAt });
  }
  derive();
}

export function placeName(unitId, topicId) {
  const u = state.outline.find((x) => x.id === unitId);
  const t = u?.topics.find((x) => x.id === topicId);
  return { unit: u?.title ?? unitId, topic: t?.title ?? topicId };
}

export const TYPE_NAMES = {
  text: 'Text', image: 'Image identification', label: 'Diagram labeling', occlusion: 'Image occlusion',
};
export const SOURCE_NAMES = { site: 'Course', imported: 'Imported', local: 'My card' };
