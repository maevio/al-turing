import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// On macOS the window lets the desktop show through the frame (D-129): tauri.macos.conf.json
// replaces the list of windows as a whole, so it repeats the main window. This keeps the copy
// from drifting away from tauri.conf.json – it may only add the translucency.
describe("macOS window configuration", () => {
  const read = (name: string) =>
    JSON.parse(readFileSync(new URL(`../../src-tauri/${name}`, import.meta.url), "utf8")) as {
      app: { windows: Record<string, unknown>[] };
    };
  const [base] = read("tauri.conf.json").app.windows;
  const [mac] = read("tauri.macos.conf.json").app.windows;

  it("repeats the main window and only adds translucency", () => {
    const { transparent, windowEffects, ...rest } = mac ?? {};
    expect(rest).toEqual(base);
    expect(transparent).toBe(true);
    expect(windowEffects).toEqual({ effects: ["sidebar"], state: "followsWindowActiveState" });
  });
});
