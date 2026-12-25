// Mistake tracking. Kept apart from the schedule so practice modes can record
// mistakes without changing when a card is next due. Pure functions.

const RECENT = 8;           // answers remembered per card
const DIFFICULT_AT = 3;     // this many Again/Hard among them makes a card "difficult"

/**
 * Return updated stats after one answer.
 * A miss is stored as the id of the session it happened in, and is cleared by
 * Good/Easy in a *different* session, so getting a card right a minute after
 * missing it does not hide it.
 * `spots` is { hotspotId: wasRight } for labeling exercises.
 */
export function recordAnswer(prev, rating, sessionId, now, spots = null) {
  const s = {
    seen: (prev?.seen ?? 0) + 1,
    again: (prev?.again ?? 0) + (rating === 'again' ? 1 : 0),
    recent: [...(prev?.recent ?? []), rating].slice(-RECENT),
    missed: prev?.missed ?? null,
    spots: { ...(prev?.spots ?? {}) },
    updatedAt: now,
  };
  if (rating === 'again') s.missed = sessionId;
  else if ((rating === 'good' || rating === 'easy') && s.missed !== sessionId) s.missed = null;

  for (const [id, right] of Object.entries(spots ?? {})) {
    if (!right) s.spots[id] = sessionId;
    else if (s.spots[id] !== sessionId) delete s.spots[id];
  }
  return s;
}

/** Missed labels of a diagram, ignoring any that a later version of the unit removed. */
export const missedSpots = (stats, diagram) =>
  (diagram?.hotspots ?? []).map((h) => h.id).filter((id) => id in (stats?.spots ?? {}));
export const isMissed = (stats, diagram) => Boolean(stats?.missed) || missedSpots(stats, diagram).length > 0;
export const isDifficult = (stats) =>
  (stats?.recent ?? []).filter((r) => r === 'again' || r === 'hard').length >= DIFFICULT_AT;
