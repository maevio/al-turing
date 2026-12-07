// Built by scripts/vite-licenses.ts when the app is built (D-87).
declare module "virtual:third-party-notices" {
  interface Notice {
    kind: "npm" | "cargo" | "font" | "file";
    name: string;
    version: string;
    license: string;
    /** Indices into `texts`. */
    texts: number[];
    /** No license file of its own: the standard text of its license stands in. */
    standardText: boolean;
    /** Where its source can be had. */
    source: string | null;
  }
  const notices: { texts: string[]; packages: Notice[] };
  export default notices;
}
