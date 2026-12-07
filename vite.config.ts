import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { excalidrawAssets, excalidrawCode } from "./scripts/vite-excalidraw.ts";
import { thirdPartyNotices } from "./scripts/vite-licenses.ts";
import { pdfjsAssets } from "./scripts/vite-pdfjs.ts";

// Tauri expects a fixed dev port and must not watch its own Rust sources.
const host = process.env.TAURI_DEV_HOST;

// The version shown in the status bar is the one of package.json, kept in step with Cargo.toml and
// tauri.conf.json by scripts/release.mjs; the build day goes with it (D-114).
const { version } = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8"),
) as {
  version: string;
};

export default defineConfig({
  plugins: [react(), excalidrawAssets(), pdfjsAssets(), thirdPartyNotices()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    ...(host ? { hmr: { protocol: "ws", host, port: 1421 } } : {}),
    watch: { ignored: ["**/src-tauri/**", "**/crates/**", "**/target/**"] },
  },
  // The editor is loaded lazily; pre-bundle its dependencies at start-up so the first page that
  // opens does not trigger a dependency re-optimization and a full reload during development.
  optimizeDeps: {
    include: [
      "@excalidraw/excalidraw",
      "@blocknote/core",
      "@blocknote/core/extensions",
      "@blocknote/core/yjs",
      "@blocknote/core/locales",
      "@blocknote/react",
      "@blocknote/mantine",
      "prosemirror-model",
      "prosemirror-state",
      "prosemirror-transform",
      "prosemirror-view",
      "y-prosemirror",
      "yjs",
      // The document import (docs/IMPORT.md), loaded when a file is read.
      "pdfjs-dist",
      "mammoth",
      // Formulas (ED-16), loaded with the first formula on a page.
      "katex",
    ],
    rolldownOptions: { plugins: [excalidrawCode] },
  },
  build: {
    target: "es2022",
    sourcemap: true,
    rolldownOptions: {
      output: {
        // The UI kit serves the window from the start and the views that load later. Left alone it
        // splits into a few dozen tiny shared files, and the webview reads each one separately.
        codeSplitting: {
          groups: [{ name: "ui-kit", test: /[\\/]node_modules[\\/](@mantine|@floating-ui)[\\/]/ }],
        },
      },
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
    environment: "node",
  },
});
