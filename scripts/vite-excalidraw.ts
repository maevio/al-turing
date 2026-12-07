// Excalidraw for an app that goes online for nothing (D-05): its fonts are served by the app, and the
// address on a public CDN it adds to every font is taken out of its code. Xiaolai (CJK, 12 MB) stays
// out: such text falls back to the system's font.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Plugin } from "vite";

/** Where the app serves the fonts; `EXCALIDRAW_ASSET_PATH` in features/canvas points here. */
const ASSET_FOLDER = "excalidraw-assets";

const FONTS = join(process.cwd(), "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
const LEFT_OUT = "Xiaolai";
// In both the minified and the readable build of the pinned version (a new one fails the build below).
const FALLBACK_PUSH = /\w+\.push\(new URL\(\w+,\s*\w+\.ASSETS_FALLBACK_URL\)\)/g;
const FALLBACK_ADDRESS = /`https:\/\/esm\.sh\/\$\{.*\}\/dist\/prod\/`/g;

// A text container needs a link to count as embedded, but it is no link to anyone: no icon, no tooltip (D-81).
const LINK_ICON = /(\w+)\.link\s*&&\s*!(\w+)\.selectedElementIds\[\1\.id\]/g;
const LINK_HIT = /(\w+)\.link\s*&&\s*(\w+)\s*>=\s*(\w+)\s*&&/g;

/** Excalidraw's code without the CDN address it adds to every font, and without link icons on containers. */
export function adapted(code: string, file: string): string {
  const cleaned = code
    .replace(FALLBACK_PUSH, "void 0")
    .replace(FALLBACK_ADDRESS, '""')
    .replace(LINK_ICON, '$1.link&&$1.type!=="embeddable"&&!$2.selectedElementIds[$1.id]')
    .replace(LINK_HIT, '$1.link&&$1.type!=="embeddable"&&$2>=$3&&');
  if (cleaned.includes("esm.sh")) throw new Error(`CDN address left in ${file}`);
  return cleaned;
}

function fontFiles(folder = FONTS): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) return name === LEFT_OUT ? [] : fontFiles(path);
    return [path];
  });
}

/**
 * The rewriting, also for Vite's pre-bundling in development. After changing it, start once with
 * `npx vite --force`: Vite does not notice a change here and would keep what it bundled before.
 */
export const excalidrawCode = {
  name: "excalidraw-without-cdn",
  transform(code: string, id: string) {
    if (!id.includes("@excalidraw/excalidraw") || !/\.js(\?|$)/.test(id)) return null;
    return { code: adapted(code, id), map: null };
  },
};

export function excalidrawAssets(): Plugin {
  return {
    ...excalidrawCode,
    name: "excalidraw-assets",
    configureServer(server) {
      server.middlewares.use(`/${ASSET_FOLDER}/fonts`, (request, response, next) => {
        const path = join(FONTS, decodeURIComponent((request.url ?? "").split("?")[0] ?? ""));
        const inside = relative(FONTS, path);
        // Xiaolai as in the built app: development should not hide that it is missing.
        const servable =
          !inside.startsWith("..") && !inside.startsWith(LEFT_OUT) && existsSync(path);
        if (!servable || !statSync(path).isFile()) {
          next();
          return;
        }
        response.setHeader("Content-Type", "font/woff2");
        createReadStream(path).pipe(response);
      });
    },
    generateBundle() {
      for (const path of fontFiles()) {
        this.emitFile({
          type: "asset",
          fileName: `${ASSET_FOLDER}/fonts/${relative(FONTS, path)}`,
          source: readFileSync(path),
        });
      }
    },
  };
}
