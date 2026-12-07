import { defineConfig, devices } from "@playwright/test";

const LARGE = /large-page\.spec\.ts/;
const CI = Boolean(process.env.CI);
// The interface as a built bundle (with the fake backend, like the measurements in TESTING.md §3):
// every test starts a fresh browser, which then loads a few files instead of hundreds of modules
// that the dev server transforms on demand – too slow for the two-core runners of private repos.
const BUILT = Boolean(process.env.E2E_BUILT);
// The browsers to test (default both). CI tests Chromium only: WebKit on Linux is a different build
// (WPE), the slowest on the small runners, and the Mac runs the real WebKit before every commit.
const DEVICES = { chromium: "Desktop Chrome", webkit: "Desktop Safari" } as const;
type Browser = keyof typeof DEVICES;
const BROWSERS = (Object.keys(DEVICES) as Browser[]).filter(
  (browser) => !process.env.E2E_BROWSERS || process.env.E2E_BROWSERS.split(",").includes(browser),
);

// Web mode: the UI runs in Vite with the in-memory fake backend instead of Rust (docs/TESTING.md §1).
export default defineConfig({
  testDir: "e2e/web",
  fullyParallel: true,
  // More parallel browsers overload an 8 GB Mac and make timing-sensitive editor tests flaky; the
  // CI runners have two cores.
  workers: CI ? 2 : 3,
  // A slower machine gets more time; the steps of a test stay the same.
  timeout: CI ? 60_000 : 30_000,
  expect: { timeout: CI ? 10_000 : 5_000 },
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? "github" : "list",
  use: {
    baseURL: "http://localhost:1420",
    trace: "retain-on-failure",
  },
  // WebKit is the closest stand-in for the macOS webview (WKWebView).
  projects: [
    ...BROWSERS.map((browser) => ({
      name: browser,
      use: { ...devices[DEVICES[browser]] },
      testIgnore: LARGE,
    })),
    // Pages with thousands of blocks load the machine; they run after the others, not beside them.
    ...BROWSERS.map((browser) => ({
      name: `${browser}-large`,
      use: { ...devices[DEVICES[browser]] },
      testMatch: LARGE,
      dependencies: BROWSERS,
    })),
  ],
  webServer: {
    command: BUILT
      ? "npx vite build -c scripts/vite-measure.config.mts && npx vite preview -c scripts/vite-measure.config.mts --port 1420 --strictPort"
      : "npm run dev",
    url: "http://localhost:1420",
    reuseExistingServer: !CI,
    timeout: BUILT ? 300_000 : 60_000,
  },
});
