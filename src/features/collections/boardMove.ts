// Where a card goes when it is moved by hand (BH-DND-12). A position is a number on the same scale
// as a record's creation time, so that only moved cards need one: a card goes halfway between its
// new neighbors.
export interface Card {
  id: string;
  createdAt: number;
}

/** Room left at the ends of a column. */
const STEP = 1000;
/** Below this, numbers between two neighbors are about to run out. */
const NO_ROOM = 0.001;
/** Between cards created in the same millisecond (from before they got an order of their own). */
const TIGHT_STEP = 0.01;

export function positionOf(card: Card, manual: Record<string, number>): number {
  return manual[card.id] ?? card.createdAt;
}

/**
 * The positions to write for `moved` dropped at `index` among `cards` (a column without the moved
 * card): one for the moved card, or if there is no room between its neighbors, for all of the
 * column as far as it is loaded.
 */
export function positionsForDrop(
  cards: Card[],
  moved: string,
  index: number,
  manual: Record<string, number>,
): Record<string, number> {
  const before = cards[index - 1];
  const after = cards[index];
  if (!before && !after) return {};
  if (!before && after) return { [moved]: positionOf(after, manual) - STEP };
  if (before && !after) return { [moved]: positionOf(before, manual) + STEP };
  const low = positionOf(before as Card, manual);
  const high = positionOf(after as Card, manual);
  if (high - low > NO_ROOM) return { [moved]: (low + high) / 2 };

  const ids = cards.map((card) => card.id);
  ids.splice(index, 0, moved);
  const first = positionOf(cards[0] as Card, manual);
  const last = positionOf(cards.at(-1) as Card, manual);
  const even = (last - first) / (ids.length - 1);
  const step = even > NO_ROOM ? even : TIGHT_STEP;
  return Object.fromEntries(ids.map((id, at) => [id, first + at * step]));
}
