// Formulas (ED-16, D-135): KaTeX turns the LaTeX source a page stores into a drawn formula. It is
// loaded the first time a page shows a formula, with its styles and fonts, never at start.
import type { KatexOptions } from "katex";

type Katex = typeof import("katex")["default"];

let loading: Promise<Katex> | null = null;
let loaded: Katex | null = null;

/** KaTeX, once it is there; until then formulas show their source. */
export function loadedKatex(): Katex | null {
  return loaded;
}

export function loadKatex(): Promise<Katex> {
  loading ??= Promise.all([import("katex"), import("katex/dist/katex.min.css")]).then(
    ([module]) => {
      loaded = module.default;
      return loaded;
    },
    (error: unknown) => {
      // The next formula tries again rather than staying without its drawing for good.
      loading = null;
      throw error;
    },
  );
  return loading;
}

/**
 * No links, no HTML of its own and no files (`trust` stays off); limits keep a pasted formula from
 * growing without end or expanding macros for ever. Unknown commands are errors, shown with the
 * source, never a blank spot.
 */
export const FORMULA_OPTIONS = {
  throwOnError: true,
  trust: false,
  strict: "ignore",
  maxSize: 20,
  maxExpand: 500,
  output: "htmlAndMathml",
} as const satisfies KatexOptions;

export type Drawn = { html: string } | { error: string };

export function drawFormula(katex: Katex, source: string, display: boolean): Drawn {
  try {
    return { html: katex.renderToString(source, { ...FORMULA_OPTIONS, displayMode: display }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}
