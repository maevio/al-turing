import { describe, expect, it } from "vitest";
import { keepingCenter } from "./zoom";

describe("zoom to a fixed value", () => {
  it("keeps the point in the middle of the view", () => {
    const view = { width: 800, height: 600, scrollX: -120, scrollY: 75, zoom: { value: 0.25 } };
    // Scene coordinates: position on screen / zoom - scroll.
    const middle = (of: { zoom: number; scrollX: number; scrollY: number }) => [
      400 / of.zoom - of.scrollX,
      300 / of.zoom - of.scrollY,
    ];
    const before = middle({ zoom: 0.25, scrollX: -120, scrollY: 75 });
    const after = keepingCenter(view, 1);
    expect(after.zoom).toBe(1);
    expect(middle(after)).toEqual(before);
  });
});
