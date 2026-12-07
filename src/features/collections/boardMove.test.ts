import { describe, expect, it } from "vitest";
import { type Card, positionOf, positionsForDrop } from "./boardMove";

const cards: Card[] = [
  { id: "a", createdAt: 1000 },
  { id: "b", createdAt: 2000 },
  { id: "c", createdAt: 3000 },
];

/** The order after a drop, by the written positions. */
function order(list: Card[], moved: Card, index: number, manual: Record<string, number> = {}) {
  const written = { ...manual, ...positionsForDrop(list, moved.id, index, manual) };
  return [...list, moved]
    .sort((x, y) => positionOf(x, written) - positionOf(y, written))
    .map((card) => card.id);
}

describe("moving a card by hand (BH-DND-12)", () => {
  const moved = { id: "m", createdAt: 9000 };

  it("goes between its neighbors, and only it is written", () => {
    expect(positionsForDrop(cards, "m", 1, {})).toEqual({ m: 1500 });
    expect(order(cards, moved, 1)).toEqual(["a", "m", "b", "c"]);
    expect(order(cards, moved, 2)).toEqual(["a", "b", "m", "c"]);
  });

  it("goes before the first and after the last", () => {
    expect(order(cards, moved, 0)).toEqual(["m", "a", "b", "c"]);
    expect(order(cards, moved, 3)).toEqual(["a", "b", "c", "m"]);
  });

  it("writes nothing in an empty column", () => {
    expect(positionsForDrop([], "m", 0, {})).toEqual({});
  });

  it("uses where others were moved to", () => {
    const manual = { c: 1200 };
    const list = [cards[0], cards[2], cards[1]] as Card[];
    expect(positionsForDrop(list, "m", 1, manual)).toEqual({ m: 1100 });
  });

  it("many moves to the same place keep working when the numbers run out", () => {
    let manual: Record<string, number> = {};
    let list = [...cards];
    for (let round = 0; round < 60; round++) {
      const card = { id: `m${round}`, createdAt: 9000 + round };
      manual = { ...manual, ...positionsForDrop(list, card.id, 1, manual) };
      list = [...list, card].sort((x, y) => positionOf(x, manual) - positionOf(y, manual));
      expect(list[1]?.id).toBe(card.id);
    }
    expect(list.at(0)?.id).toBe("a");
    expect(list.slice(-2).map((card) => card.id)).toEqual(["b", "c"]);
  });

  it("gives cards created in the same millisecond an order", () => {
    const tied: Card[] = [
      { id: "a", createdAt: 1000 },
      { id: "b", createdAt: 1000 },
      { id: "c", createdAt: 1000 },
    ];
    expect(order(tied, moved, 1)).toEqual(["a", "m", "b", "c"]);
    expect(order(tied, moved, 2)).toEqual(["a", "b", "m", "c"]);
  });
});
