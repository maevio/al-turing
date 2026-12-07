import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { adapted } from "./vite-excalidraw";

const DIST = "node_modules/@excalidraw/excalidraw/dist";

function chunkHolding(build, text) {
  const folder = join(DIST, build);
  for (const name of readdirSync(folder)) {
    if (!name.endsWith(".js")) continue;
    const code = readFileSync(join(folder, name), "utf8");
    if (code.includes(text)) return code;
  }
  throw new Error(`no ${text} in ${build}: check the plugin against this version`);
}

describe("Excalidraw without its CDN address (D-05)", () => {
  it.each(["prod", "dev"])("takes it out of the %s build of the pinned version", (build) => {
    const code = chunkHolding(build, "esm.sh");
    const cleaned = adapted(code, build);
    expect(cleaned).not.toContain("esm.sh");
    expect(cleaned).not.toMatch(/\.push\(new URL\(\w+,\s*\w+\.ASSETS_FALLBACK_URL\)\)/);
    // Only these two places change.
    expect(cleaned.length).toBeGreaterThan(code.length - 400);
  });

  it.each(["prod", "dev"])("draws no link icon on containers in the %s build", (build) => {
    const drawing = adapted(chunkHolding(build, ".selectedElementIds["), build);
    expect(drawing).toContain('.type!=="embeddable"&&!');
    const hitting = adapted(chunkHolding(build, "getElementLinkAtPosition"), build);
    expect(hitting).toContain('.type!=="embeddable"&&');
  });

  it("stops the build when a new version adds the address elsewhere", () => {
    expect(() => adapted('fetch("https://esm.sh/x")', "new.js")).toThrow("new.js");
  });
});
