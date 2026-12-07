// The licenses of everything the app ships, as a module of the app (D-87): loaded with `import()` only
// when "About" opens. A file fetched at run time would not pass the CSP, which allows no `fetch` of its own.
import type { Plugin } from "vite";
import { buildNotices } from "./licenses/notices.mjs";

const ID = "virtual:third-party-notices";
const RESOLVED = `\0${ID}`;

export function thirdPartyNotices(): Plugin {
  return {
    name: "third-party-notices",
    resolveId: (id) => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      return `export default ${JSON.stringify(buildNotices(process.cwd()))};`;
    },
  };
}
