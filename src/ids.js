// In-memory ids for quests and cards (never saved: they are made fresh on every load).
//
// The counter lives here rather than in the components' modules so that hot-reloading a
// component in development doesn't restart it while the quests on screen keep their ids; the
// random tag guards the same way if this module itself is reloaded. Either restart would
// otherwise give a new quest or card the id of an existing one.

const TAG = Math.random().toString(36).slice(2, 8);
let next = 0;

/** A new id like "quest-k3x9f2-12", unique for as long as the page is open. */
export function newId(kind) {
  next += 1;
  return `${kind}-${TAG}-${next}`;
}
