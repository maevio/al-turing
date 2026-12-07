#!/usr/bin/env node
// Checks the built frontend in dist/ against D-05: Excalidraw is not part of what every start of the
// app loads, its CDN address is gone, and its fonts are there, without the 12 MB of Xiaolai.
//
//   npm run check:bundle   build, then check; exit code 1 on any violation

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DIST = process.argv[2] ?? "dist";
const ASSETS = join(DIST, "assets");
// Strings only Excalidraw's own code and style sheet contain.
const EXCALIDRAW_CODE = "layer-ui__search-inputWrapper";
const EXCALIDRAW_STYLE = "App-menu_top";

const read = (file) => readFileSync(join(ASSETS, file), "utf8");
const files = readdirSync(ASSETS);
const scripts = files.filter((file) => file.endsWith(".js"));
const html = readFileSync(join(DIST, "index.html"), "utf8");

/** The chunk files in `text` matching `pattern`, whose first group is a file name. */
const namesIn = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);

/** What the page loads at start: its scripts and everything they import statically. */
function loadedAtStart() {
  const seen = new Set(namesIn(html, /assets\/([^"']+\.js)["']/g));
  for (const file of seen) {
    for (const name of namesIn(read(file), /(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)) {
      seen.add(name);
    }
  }
  return [...seen];
}

const problems = [];
const atStart = loadedAtStart();
if (atStart.length === 0) problems.push("no script found in index.html");
if (!scripts.some((file) => read(file).includes(EXCALIDRAW_CODE))) {
  problems.push(`marker "${EXCALIDRAW_CODE}" not found: does this check still see Excalidraw?`);
}
for (const file of atStart) {
  if (read(file).includes(EXCALIDRAW_CODE)) problems.push(`Excalidraw in the start chunk ${file}`);
}
for (const file of namesIn(html, /assets\/([^"']+\.css)["']/g)) {
  if (read(file).includes(EXCALIDRAW_STYLE)) problems.push(`Excalidraw's styles in ${file}`);
}
for (const file of scripts) {
  if (read(file).includes("esm.sh")) problems.push(`CDN address in ${file}`);
}
const fonts = join(DIST, "excalidraw-assets", "fonts");
if (!existsSync(join(fonts, "Excalifont"))) problems.push("Excalifont is missing");
if (existsSync(join(fonts, "Xiaolai"))) problems.push("Xiaolai is in the build");

if (problems.length > 0) {
  for (const problem of problems) console.error(`canvas bundle: ${problem}`);
  process.exit(1);
}
console.log(`canvas bundle ok (${atStart.length} chunks at start, Excalidraw loaded on demand).`);
