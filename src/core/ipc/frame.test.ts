import { describe, expect, it } from "vitest";
import { frame, frameUpdate, splitFrame } from "./frame";

describe("binary frames", () => {
  it("round-trips header and payload", () => {
    const data = frameUpdate("019a-äöü", new Uint8Array([1, 2, 3]));
    expect(splitFrame(data)).toEqual({ header: "019a-äöü", payload: new Uint8Array([1, 2, 3]) });
  });

  it("uses the same layout as the Rust side", () => {
    expect(Array.from(frame("abc", new Uint8Array([9, 8, 7])))).toEqual([
      3, 0, 97, 98, 99, 9, 8, 7,
    ]);
  });

  it("rejects empty headers, empty payloads and malformed frames", () => {
    expect(() => frameUpdate("", new Uint8Array([1]))).toThrow();
    expect(() => frameUpdate("a", new Uint8Array())).toThrow();
    expect(splitFrame(new Uint8Array([5, 0, 97]))).toBeNull();
    expect(splitFrame(new Uint8Array([2, 0, 0xff, 0xfe, 1]))).toBeNull();
  });
});
