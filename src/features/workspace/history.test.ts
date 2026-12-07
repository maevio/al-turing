import { describe, expect, it } from "vitest";
import { emptyHistory, step, visit } from "./history";

const all = () => true;

describe("page history", () => {
  it("goes back and forward like a browser", () => {
    let history = ["a", "b", "c"].reduce(visit, emptyHistory);
    const back = step(history, -1, all);
    expect(back?.pageId).toBe("b");
    history = back?.history ?? history;
    expect(step(history, 1, all)?.pageId).toBe("c");
    expect(step(history, -1, all)?.pageId).toBe("a");
  });

  it("drops the forward entries when a new page is opened after going back", () => {
    let history = ["a", "b", "c"].reduce(visit, emptyHistory);
    history = step(history, -1, all)?.history ?? history;
    history = visit(history, "d");
    expect(history.entries).toEqual(["a", "b", "d"]);
    expect(step(history, 1, all)).toBeNull();
  });

  it("does not record the same page twice in a row", () => {
    const history = ["a", "a", "b", "b"].reduce(visit, emptyHistory);
    expect(history.entries).toEqual(["a", "b"]);
  });

  it("skips pages that are gone", () => {
    const history = ["a", "b", "c"].reduce(visit, emptyHistory);
    expect(step(history, -1, (id) => id !== "b")?.pageId).toBe("a");
    expect(step(history, -1, () => false)).toBeNull();
  });

  it("keeps at most 100 entries", () => {
    const ids = Array.from({ length: 150 }, (_, index) => `p${index}`);
    const history = ids.reduce(visit, emptyHistory);
    expect(history.entries).toHaveLength(100);
    expect(history.entries[0]).toBe("p50");
    expect(history.index).toBe(99);
  });
});
