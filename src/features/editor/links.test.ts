import { describe, expect, it } from "vitest";
import { isOpenableUrl, wantsToOpen } from "./links";

describe("links", () => {
  it("hands only web, e-mail and phone links to the system (same rule as Rust)", () => {
    expect(isOpenableUrl("https://example.org/a")).toBe(true);
    expect(isOpenableUrl("http://example.org")).toBe(true);
    expect(isOpenableUrl("mailto:someone@example.org")).toBe(true);
    expect(isOpenableUrl("tel:+4930123456")).toBe(true);
    for (const refused of [
      "javascript:alert(1)",
      "file:///etc/passwd",
      "attachment:ab",
      "/relative",
    ]) {
      expect(isOpenableUrl(refused)).toBe(false);
    }
  });

  it("opens on Cmd+click or Ctrl+click only", () => {
    expect(wantsToOpen({ metaKey: true, ctrlKey: false })).toBe(true);
    expect(wantsToOpen({ metaKey: false, ctrlKey: true })).toBe(true);
    expect(wantsToOpen({ metaKey: false, ctrlKey: false })).toBe(false);
  });
});
