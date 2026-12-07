import { describe, expect, it, vi } from "vitest";
import { SaveStatusStore } from "./saveStatus";

describe("SaveStatusStore", () => {
  it("shows the most serious state of all documents", () => {
    const store = new SaveStatusStore();
    store.set("a", { kind: "saving" });
    store.set("b", { kind: "error", errorKind: "diskFull", message: "full", retryInMs: 100 });
    expect(store.get().kind).toBe("error");
    store.set("b", { kind: "saved" });
    expect(store.get().kind).toBe("saving");
    store.remove("a");
    expect(store.get()).toEqual({ kind: "saved" });
  });

  it("notifies only on real changes", () => {
    const store = new SaveStatusStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.set("a", { kind: "saved" });
    store.set("a", { kind: "saving" });
    store.set("a", { kind: "saving" });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
