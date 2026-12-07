import { describe, expect, it } from "vitest";
import { APP_VERSION, buildDateText, platformName } from "./buildInfo";

describe("build info", () => {
  it("knows the version of package.json", () => {
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("names the desktop system", () => {
    expect(
      platformName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15"),
    ).toBe("macOS");
    expect(platformName("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36")).toBe(
      "Windows",
    );
    expect(platformName("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36")).toBe("Linux");
    expect(platformName("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)")).toBe("macOS");
    expect(platformName("")).toBeNull();
  });

  it("writes the build day in the reader's language", () => {
    expect(buildDateText("de", "2026-11-16")).toBe("16.11.2026");
    expect(buildDateText("en", "2026-11-16")).toBe("11/16/2026");
    expect(buildDateText("de", "unknown")).toBe("unknown");
    expect(buildDateText("en", "2026-11-16", "ymd")).toBe("2026-11-16");
    expect(buildDateText("de", "2026-11-16", "long")).toBe("16. November 2026");
  });
});
