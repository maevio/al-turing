import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withLocalBrowsers } from "./toolcache.mjs";

const root = join("work", "app");
const cache = join("work", ".toolcache");

describe("the Playwright browsers (D-22)", () => {
  it("go into the tool cache next to the checkout when it exists", () => {
    const env = withLocalBrowsers({ PATH: "x" }, root, (path) => path === cache);
    expect(env).toEqual({ PATH: "x", PLAYWRIGHT_BROWSERS_PATH: join(cache, "ms-playwright") });
  });

  it("keep the default location without a tool cache, in CI or when a path is set", () => {
    const none = () => false;
    const always = () => true;
    expect(withLocalBrowsers({ PATH: "x" }, root, none)).toEqual({ PATH: "x" });
    expect(withLocalBrowsers({ CI: "true" }, root, always)).toEqual({ CI: "true" });
    expect(withLocalBrowsers({ PLAYWRIGHT_BROWSERS_PATH: "p" }, root, always)).toEqual({
      PLAYWRIGHT_BROWSERS_PATH: "p",
    });
  });
});
