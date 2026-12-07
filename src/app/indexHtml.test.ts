import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Tauri adds a hash of every inline <style> and <script> in index.html to the CSP of the built app.
// With a hash present the webview ignores 'unsafe-inline', and the styles Mantine and the app add at
// run time are blocked: the built app loses its layout (D-122). The dev server does not show this.
describe("index.html", () => {
  const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");

  it("has no inline style block", () => {
    expect(html).not.toMatch(/<style[\s>]/i);
  });

  it("has no inline script", () => {
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    expect(scripts.length).toBeGreaterThan(0);
    for (const tag of scripts) expect(tag).toMatch(/\ssrc=/);
  });
});
