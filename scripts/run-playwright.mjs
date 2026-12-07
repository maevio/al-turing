#!/usr/bin/env node
// Runs Playwright, with its browsers in the local tool cache when there is one (D-22, scripts/toolcache.mjs).
//
//   node scripts/run-playwright.mjs test           run the web E2E tests
//   node scripts/run-playwright.mjs install        download Chromium and WebKit

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { withLocalBrowsers } from "./toolcache.mjs";

// fileURLToPath, not URL.pathname: the latter breaks on Windows ("/C:/…") and with spaces ("%20").
const root = fileURLToPath(new URL("..", import.meta.url));
const env = withLocalBrowsers(process.env, root);

const args = process.argv.slice(2);
const playwrightArgs =
  args[0] === "install" ? ["install", "chromium", "webkit", ...args.slice(1)] : args;
const result = spawnSync("npx", ["playwright", ...playwrightArgs], {
  cwd: root,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
process.exit(result.status ?? 1);
