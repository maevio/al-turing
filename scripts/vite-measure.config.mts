// Only for measuring (docs/TESTING.md §3): the production build of the interface, so React runs
// without its development checks as in a release, but with the self-test still in it. Never used for
// a release; the Rust side runs self-tests in debug builds only anyway.
import { mergeConfig } from "vite";
import base from "../vite.config.ts";

export default mergeConfig(base, {
  root: process.cwd(),
  define: { "import.meta.env.DEV": "true" },
  build: { outDir: "target/measure-dist", emptyOutDir: true },
});
