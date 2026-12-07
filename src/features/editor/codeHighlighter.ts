// Colors for code blocks (ED-12, D-134), computed on this device. The editor loads this module only when
// a page shows code (BlockEditor), and a language's grammar the first time a block uses it. The
// grammars' regular expressions run as plain JavaScript: the app's content policy allows no WebAssembly.
import {
  createBundledHighlighter,
  type HighlighterGeneric,
  type LanguageInput,
  type ThemeRegistration,
  type TokensResult,
} from "@shikijs/core";
import { createJavaScriptRegexEngine } from "@shikijs/engine-javascript";
import { codeInks as ink } from "../../ui/tokens";
import type { CodeGrammar } from "./codeLanguages";

const grammars: Record<CodeGrammar, LanguageInput> = {
  bat: () => import("@shikijs/langs/bat"),
  c: () => import("@shikijs/langs/c"),
  csharp: () => import("@shikijs/langs/csharp"),
  css: () => import("@shikijs/langs/css"),
  diff: () => import("@shikijs/langs/diff"),
  docker: () => import("@shikijs/langs/docker"),
  go: () => import("@shikijs/langs/go"),
  html: () => import("@shikijs/langs/html"),
  ini: () => import("@shikijs/langs/ini"),
  java: () => import("@shikijs/langs/java"),
  javascript: () => import("@shikijs/langs/javascript"),
  json: () => import("@shikijs/langs/json"),
  jsx: () => import("@shikijs/langs/jsx"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  log: () => import("@shikijs/langs/log"),
  lua: () => import("@shikijs/langs/lua"),
  make: () => import("@shikijs/langs/make"),
  markdown: () => import("@shikijs/langs/markdown"),
  perl: () => import("@shikijs/langs/perl"),
  php: () => import("@shikijs/langs/php"),
  powershell: () => import("@shikijs/langs/powershell"),
  python: () => import("@shikijs/langs/python"),
  rust: () => import("@shikijs/langs/rust"),
  scss: () => import("@shikijs/langs/scss"),
  shellscript: () => import("@shikijs/langs/shellscript"),
  sql: () => import("@shikijs/langs/sql"),
  swift: () => import("@shikijs/langs/swift"),
  systemd: () => import("@shikijs/langs/systemd"),
  terraform: () => import("@shikijs/langs/terraform"),
  toml: () => import("@shikijs/langs/toml"),
  tsx: () => import("@shikijs/langs/tsx"),
  typescript: () => import("@shikijs/langs/typescript"),
  xml: () => import("@shikijs/langs/xml"),
  yaml: () => import("@shikijs/langs/yaml"),
};

/**
 * Which part of code takes which ink, by the scope names grammars share; anything else is plain text.
 * A longer scope wins over a shorter one, wherever it stands. Only colors: the editor takes no font
 * style from a theme.
 */
export const codeTheme: ThemeRegistration = {
  name: "code",
  type: "dark",
  fg: ink.text,
  tokenColors: [
    {
      scope: ["comment", "punctuation.definition.comment", "markup.quote"],
      settings: { foreground: ink.comment },
    },
    {
      scope: ["keyword", "storage", "variable.language", "punctuation.section.embedded"],
      settings: { foreground: ink.keyword },
    },
    // Operators read as text; the ones spelled as words are keywords.
    { scope: ["keyword.operator", "punctuation.separator"], settings: { foreground: ink.text } },
    {
      scope: [
        "keyword.operator.new",
        "keyword.operator.expression",
        "keyword.operator.logical.python",
        "keyword.operator.word",
      ],
      settings: { foreground: ink.keyword },
    },
    {
      scope: [
        "string",
        "punctuation.definition.string",
        "markup.inline.raw",
        "markup.fenced_code",
        "markup.inserted",
      ],
      settings: { foreground: ink.string },
    },
    {
      scope: [
        "constant",
        "support.constant",
        "variable.other.constant",
        "variable.other.enummember",
        "keyword.other.unit",
        "markup.changed",
      ],
      settings: { foreground: ink.constant },
    },
    {
      scope: ["entity.name.function", "support.function", "markup.heading", "entity.name.section"],
      settings: { foreground: ink.function },
    },
    {
      scope: [
        "entity.name.type",
        "entity.name.class",
        "entity.name.namespace",
        "entity.other.inherited-class",
        "entity.other.attribute-name",
        "support.type",
        "support.class",
        "meta.diff.header",
        "meta.diff.range",
      ],
      settings: { foreground: ink.type },
    },
    {
      scope: [
        "entity.name.tag",
        "support.type.property-name",
        "variable.other.key",
        "keyword.other.definition.ini",
        "markup.underline.link",
        "string.other.link",
      ],
      settings: { foreground: ink.tag },
    },
    { scope: ["markup.deleted", "invalid"], settings: { foreground: ink.removed } },
  ],
};

/**
 * Longer code stays plain: the editor colors a block anew after every change in it, and this much text
 * would slow typing down noticeably.
 */
export const MAX_COLORED_CHARS = 100_000;

/**
 * The engine that runs the grammars' patterns as regular expressions of the browser. They are written
 * in the form of 2018 (flag `u`): WebKit, the app's window on macOS and Linux, builds those with the
 * newer flag `v` some forty times slower, and the first block of JavaScript took most of a second, too
 * long for the colors of its first line. The editor's engine skips a pattern it cannot translate
 * (`forgiving`) rather than failing; the tests use the strict one to name such patterns.
 */
export const codeRegexEngine = (forgiving: boolean) =>
  createJavaScriptRegexEngine({ forgiving, target: "ES2018" });

const createHighlighter = createBundledHighlighter<CodeGrammar, never>({
  langs: grammars,
  themes: {},
  engine: () => codeRegexEngine(true),
});

const PLAIN: TokensResult = { tokens: [] };

/** The highlighter the editor's syntax highlighting asks for; one for all editors (the library keeps it). */
export async function createCodeHighlighter(): Promise<HighlighterGeneric<CodeGrammar, never>> {
  const highlighter = await createHighlighter({ themes: [codeTheme], langs: [] });
  return {
    ...highlighter,
    // Code that cannot be colored stays plain, rather than putting an error in the log on every change.
    codeToTokens(code, options) {
      if (code.length > MAX_COLORED_CHARS) return PLAIN;
      try {
        return highlighter.codeToTokens(code, options);
      } catch {
        return PLAIN;
      }
    },
  };
}
