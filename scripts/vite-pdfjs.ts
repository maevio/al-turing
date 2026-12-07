// pdf.js for an app that goes online for nothing (D-05, D-117): the files it loads while reading a PDF
// (character maps for Asian scripts, the standard fonts, the image decoders) are served by the app
// itself, each folder with its license files. Two things stay out: the decoder for scripts inside
// PDFs (QuickJS), as the app never runs a PDF's scripts, and the Liberation fonts, which come under
// GPL-2.0 with exceptions (not allowed, D-15). pdf.js only loads them in place of Helvetica when it
// may not use the system's fonts; the app lets it (the default), so they are never asked for.
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative } from "node:path";
import type { Plugin } from "vite";

/** Where the app serves the files; `PDF_ASSET_PATH` in features/import points here. */
export const PDF_ASSET_FOLDER = "pdfjs-assets";

const PACKAGE = join(process.cwd(), "node_modules/pdfjs-dist");
const FOLDERS = ["cmaps", "standard_fonts", "wasm"] as const;
const LEFT_OUT = /quickjs|liberation/i;

const TYPES: Record<string, string> = {
  ".bcmap": "application/octet-stream",
  ".pfb": "application/octet-stream",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".js": "text/javascript",
};

/** The files of one folder that ship with the app. */
export function shippedFiles(folder: (typeof FOLDERS)[number]): string[] {
  const base = join(PACKAGE, folder);
  return readdirSync(base)
    .filter((name) => !LEFT_OUT.test(name))
    .map((name) => join(base, name))
    .filter((path) => statSync(path).isFile());
}

export function pdfjsAssets(): Plugin {
  return {
    name: "pdfjs-assets",
    configureServer(server) {
      server.middlewares.use(`/${PDF_ASSET_FOLDER}`, (request, response, next) => {
        const path = join(PACKAGE, decodeURIComponent((request.url ?? "").split("?")[0] ?? ""));
        const inside = relative(PACKAGE, path);
        const folder = inside.split(/[\\/]/)[0] ?? "";
        const servable =
          !inside.startsWith("..") &&
          (FOLDERS as readonly string[]).includes(folder) &&
          !LEFT_OUT.test(inside) &&
          existsSync(path) &&
          statSync(path).isFile();
        if (!servable) {
          next();
          return;
        }
        response.setHeader("Content-Type", TYPES[extname(path)] ?? "text/plain");
        createReadStream(path).pipe(response);
      });
    },
    generateBundle() {
      for (const folder of FOLDERS) {
        for (const path of shippedFiles(folder)) {
          this.emitFile({
            type: "asset",
            fileName: `${PDF_ASSET_FOLDER}/${relative(PACKAGE, path).replaceAll("\\", "/")}`,
            source: readFileSync(path),
          });
        }
      }
    },
  };
}
