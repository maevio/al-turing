import { describe, expect, it } from "vitest";
import { formatSize } from "./format";

describe("file sizes", () => {
  it("are written in the user's language", () => {
    expect(formatSize(512, "de")).toBe("512 Byte");
    expect(formatSize(2048, "de")).toBe("2 kB");
    expect(formatSize(1.5 * 1024 * 1024, "de")).toBe("1,5 MB");
    expect(formatSize(1.5 * 1024 * 1024, "en")).toBe("1.5 MB");
    // Some units come with a non-breaking space.
    expect(formatSize(2.25 * 1024 ** 3, "de")).toMatch(/^2,3\sGB$/);
  });
});
