import { describe, expect, it } from "vitest";
import { collectionColor } from "./parts";

describe("calendar colors (M19-4)", () => {
  it("gives a collection the same color everywhere, own events in light ink", () => {
    expect(collectionColor("own", "own")).toBe("var(--bw-accent-soft)");
    const first = collectionColor("0b5e1c2a-aufgaben", "own");
    expect(first).toMatch(/^var\(--bw-option-[a-z]+\)$/);
    expect(collectionColor("0b5e1c2a-aufgaben", null)).toBe(first);
    const colors = new Set(
      Array.from({ length: 40 }, (_, at) => collectionColor(`collection-${at}`, null)),
    );
    expect(colors.size).toBeGreaterThan(4);
  });
});
