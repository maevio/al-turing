#!/usr/bin/env node
// Turns the supplied artwork in assets/ into the app icons (D-140):
// - desktop-icon.png (1024 px, transparent) becomes, through `tauri icon`, the PNG icons for Linux and
//   the tiles of Windows. On macOS the logo sits on a dark tile, as macOS 26 puts app icons that are not
//   a tile small on a grey one (D-138).
// - desktop-icon.ico is the icon of the app on Windows (program, shortcut, taskbar), taken as supplied.
// - installer-icon.png becomes the icon of the Windows setup (NSIS); its uninstaller shows the app.
// Only the desktop files land in src-tauri/icons, none for Android or iOS (D-105).
//
//   npm run icons
//
// Draws the macOS tile with the Chromium of the UI tests (npm run e2e:install). Intermediate files:
// target/icons.

import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { withLocalBrowsers } from "./toolcache.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
// The same browsers as the UI tests (scripts/run-playwright.mjs); set before Playwright loads.
const browsers = withLocalBrowsers(process.env, root).PLAYWRIGHT_BROWSERS_PATH;
if (browsers) process.env.PLAYWRIGHT_BROWSERS_PATH = browsers;
const { chromium } = await import("@playwright/test");

const assets = join(root, "assets");
const icons = join(root, "src-tauri", "icons");
const work = join(root, "target", "icons");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

// The tile keeps the outline macOS shows without a grey tile behind it (D-105, D-138): 896 px with
// round corners on 1024 px, transparent around it. Dark blue with a soft light behind the logo, like
// the tile of the installer icon; the logo fills about 70 % of it.
const GLOW = "radial-gradient(circle at 50% 46%, rgb(150 145 255 / 0.3), rgb(150 145 255 / 0) 58%)";
const TILE = [
  "position:absolute;left:64px;top:64px;width:896px;height:896px;border-radius:200px",
  `background:${GLOW}, linear-gradient(180deg, #262b4d, #0c0f21)`,
  "box-shadow:inset 0 0 0 3px rgb(255 255 255 / 0.1)",
].join(";");

async function drawMacTile(pngFile) {
  const logo = readFileSync(join(assets, "desktop-icon.png")).toString("base64");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
    await page.setContent(`<body style="margin:0;background:transparent">
      <div id="icon" style="position:relative;width:1024px;height:1024px">
        <div style="${TILE}"></div>
        <img src="data:image/png;base64,${logo}"
          style="position:absolute;left:112px;top:112px;width:800px;height:800px">
      </div>
    </body>`);
    await page.locator("#icon img").evaluate((img) => img.decode());
    await page.locator("#icon").screenshot({ path: pngFile, omitBackground: true });
  } finally {
    await browser.close();
  }
}

function tauriIcon(input, outDir) {
  const result = spawnSync("npx", ["tauri", "icon", input, "-o", outDir], {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

await drawMacTile(join(work, "macos.png"));
tauriIcon(join(assets, "desktop-icon.png"), join(work, "desktop"));
tauriIcon(join(work, "macos.png"), join(work, "macos"));
tauriIcon(join(assets, "installer-icon.png"), join(work, "installer"));

for (const name of readdirSync(join(work, "desktop"))) {
  if (name.endsWith(".png")) copyFileSync(join(work, "desktop", name), join(icons, name));
}
copyFileSync(join(assets, "desktop-icon.ico"), join(icons, "icon.ico"));
copyFileSync(join(work, "macos", "icon.icns"), join(icons, "icon.icns"));
// Both come out of `tauri icon` with the same sizes: NSIS writes the uninstaller's icon in place of the
// installer's, and older versions refused icons of different sizes.
copyFileSync(join(work, "installer", "icon.ico"), join(icons, "installer.ico"));
copyFileSync(join(work, "desktop", "icon.ico"), join(icons, "uninstaller.ico"));
console.log("App icons renewed in src-tauri/icons.");
