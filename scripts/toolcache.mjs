// Tool caches (D-22): a development machine may keep its tool caches in one folder, `.toolcache`, next
// to the checkout. When that folder exists and PLAYWRIGHT_BROWSERS_PATH is not set, the Playwright
// browsers live there; otherwise, and always in CI, Playwright keeps its default location.

import { existsSync } from "node:fs";
import { join } from "node:path";

/** The environment for Playwright: unchanged, or with the browsers in the local tool cache. */
export function withLocalBrowsers(env, root, exists = existsSync) {
  const toolcache = join(root, "..", ".toolcache");
  if (env.CI || env.PLAYWRIGHT_BROWSERS_PATH || !exists(toolcache)) return env;
  return { ...env, PLAYWRIGHT_BROWSERS_PATH: join(toolcache, "ms-playwright") };
}
