import { describe, expect, it } from "vitest";
import { isInside, lassoSelection, type Selectable } from "./lasso";

const square = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 100 },
  { x: 0, y: 100 },
];

function element(fields: Partial<Selectable>): Selectable {
  return {
    id: "e",
    type: "rectangle",
    x: 10,
    y: 10,
    width: 20,
    height: 20,
    angle: 0,
    isDeleted: false,
    locked: false,
    ...fields,
  };
}

/** A stroke along y = 50 with points every 10 from x to x + 90. */
function stroke(id: string, x: number): Selectable {
  const points = Array.from({ length: 10 }, (_, at) => [at * 10, 0]);
  return element({ id, type: "freedraw", x, y: 50, width: 90, height: 0, points });
}

describe("the lasso (BH-SEL-09)", () => {
  it("knows inside from outside, also in a bent outline", () => {
    expect(isInside({ x: 50, y: 50 }, square)).toBe(true);
    expect(isInside({ x: 150, y: 50 }, square)).toBe(false);
    const bent = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 50, y: 20 },
      { x: 0, y: 100 },
    ];
    expect(isInside({ x: 50, y: 50 }, bent)).toBe(false);
    expect(isInside({ x: 10, y: 50 }, bent)).toBe(true);
  });

  it("takes a stroke when at least 60 % of its points are inside", () => {
    const caught = lassoSelection(
      [stroke("ganz", 5), stroke("sechzig", 45), stroke("fuenfzig", 55), stroke("draussen", 200)],
      square,
    );
    expect(caught).toEqual(["ganz", "sechzig"]);
  });

  it("takes anything else only when it is inside completely", () => {
    const caught = lassoSelection(
      [
        element({ id: "innen" }),
        element({ id: "halb", x: 90 }),
        element({ id: "breit", width: 200 }),
      ],
      square,
    );
    expect(caught).toEqual(["innen"]);
  });

  it("looks at a turned element as it is on screen", () => {
    // A long thin bar, standing upright inside the square when turned by a quarter.
    const bar = element({ id: "balken", x: -30, y: 45, width: 160, height: 10 });
    expect(lassoSelection([bar], square)).toEqual([]);
    const tall = [
      { x: 30, y: -40 },
      { x: 70, y: -40 },
      { x: 70, y: 140 },
      { x: 30, y: 140 },
    ];
    expect(lassoSelection([{ ...bar, angle: Math.PI / 2 }], tall)).toEqual(["balken"]);
  });

  it("leaves out what is deleted, locked or part of a shape; a line is no outline", () => {
    const caught = lassoSelection(
      [
        element({ id: "weg", isDeleted: true }),
        element({ id: "gesperrt", locked: true }),
        element({ id: "beschriftung", type: "text", containerId: "form" }),
      ],
      square,
    );
    expect(caught).toEqual([]);
    expect(lassoSelection([element({})], square.slice(0, 2))).toEqual([]);
  });
});
