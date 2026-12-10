import { describe, expect, it, vi } from "vitest";
import { canPrint, onPrintRequest, requestPrint } from "./printRequest";
import type { PageRecord } from "./tree";

const page = (kind: PageRecord["kind"]) => ({ id: "p", kind }) as PageRecord;

describe("print requests (IO-14)", () => {
  it("prints block pages; canvases and collections not yet", () => {
    expect(canPrint(page("flow"))).toBe(true);
    expect(canPrint(page("canvas"))).toBe(false);
    expect(canPrint(page("database"))).toBe(false);
  });

  it("hands every request to the listeners until they stop listening", () => {
    const listener = vi.fn();
    const stop = onPrintRequest(listener);
    requestPrint("a");
    stop();
    requestPrint("b");
    expect(listener.mock.calls).toEqual([["a"]]);
  });
});
