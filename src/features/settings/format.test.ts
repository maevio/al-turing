import { describe, expect, it } from "vitest";
import { localDate } from "./format";

describe("display helpers", () => {
  it("writes the local date for file names", () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });
});
