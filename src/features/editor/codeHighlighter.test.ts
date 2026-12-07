import type { HighlighterGeneric } from "@shikijs/core";
import { beforeAll, describe, expect, it } from "vitest";
import { codeInks } from "../../ui/tokens";
import {
  codeRegexEngine,
  codeTheme,
  createCodeHighlighter,
  MAX_COLORED_CHARS,
} from "./codeHighlighter";
import { CODE_LANGUAGES, type CodeGrammar, codeGrammar } from "./codeLanguages";

/** A few typical lines per language: each must come out in more than one ink. */
const samples: Record<CodeGrammar, string> = {
  bat: "@echo off\nset NAME=Welt\necho Hallo %NAME%",
  c: "#include <stdio.h>\nint main(void) { return 0; }",
  csharp: 'public class Greeter { string Name = "Welt"; }',
  css: "body { color: red; } /* Farbe */",
  diff: "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-alt\n+neu",
  docker: "FROM debian:12\nRUN apt-get update",
  go: 'package main\nfunc main() { fmt.Println("hi") }',
  html: '<p class="x">Hallo</p>',
  ini: "[server]\nport = 8080 ; Kommentar",
  java: "public class A { int x = 1; }",
  javascript: "const x = 1; // Kommentar",
  json: '{"a": 1, "b": "c"}',
  jsx: 'const a = <div className="x">Hallo</div>;',
  kotlin: "fun main() { val x = 1 }",
  log: "2026-11-30 12:00:00 ERROR Verbindung fehlgeschlagen",
  lua: "local x = 1 -- Kommentar",
  make: "all: build\n\tcc -o app main.c # Kommentar",
  markdown: "# Titel\n\nText mit `code`",
  perl: "my $x = 1; # Kommentar",
  php: '<?php echo "Hallo"; ?>',
  powershell: "Get-ChildItem -Path C:\\ # Kommentar",
  python: "def f(x):\n    return x  # Kommentar",
  rust: "fn main() { let x = 1; }",
  scss: "$farbe: red;\n.a { color: $farbe; }",
  shellscript: 'echo "Hallo" # Kommentar',
  sql: "SELECT name FROM users WHERE id = 1;",
  swift: "let x = 1 // Kommentar",
  systemd: "[Unit]\nDescription=Dienst",
  terraform: 'resource "aws_instance" "web" {\n  ami = "x"\n}',
  toml: '[server]\nport = 8080\nname = "x"',
  tsx: "const a: number = 1;\nconst b = <div>x</div>;",
  typescript: "const x: number = 1;",
  xml: '<a href="x">Text</a>',
  yaml: "name: Wert # Kommentar\nliste:\n  - eins",
};

const grammars = Object.keys(CODE_LANGUAGES).map(
  (key) => codeGrammar(key) as CodeGrammar,
) satisfies CodeGrammar[];

const RULE_PATTERNS = ["match", "begin", "end", "while"];

/** Every regular expression in a grammar, and in the grammars it brings along for embedded code. */
function patternsOf(rule: unknown, found: string[] = []): string[] {
  if (typeof rule !== "object" || rule === null) return found;
  for (const [key, value] of Object.entries(rule)) {
    if (RULE_PATTERNS.includes(key) && typeof value === "string") found.push(value);
    else patternsOf(value, found);
  }
  return found;
}

describe("colors for code blocks (ED-12)", () => {
  let highlighter: HighlighterGeneric<CodeGrammar, never>;
  beforeAll(async () => {
    highlighter = await createCodeHighlighter();
  });

  // Without the editor's time limit per line: a large grammar (PHP brings HTML, CSS and JavaScript
  // along) can take longer than that on its first line while the machine is busy, and the line then
  // stays plain. Here only the colors count.
  const colorsOf = (code: string, lang: CodeGrammar) => {
    const { tokens } = highlighter.codeToTokens(code, {
      lang,
      theme: codeTheme,
      tokenizeTimeLimit: 0,
    });
    return new Set(tokens.flat().map((token) => token.color?.toLowerCase()));
  };

  it.each(grammars)("colors %s with our inks only", async (grammar) => {
    await highlighter.loadLanguage(grammar);
    // The editor loads a grammar until the highlighter lists it; a name it never lists would be
    // loaded again on every change.
    expect(highlighter.getLoadedLanguages()).toContain(grammar);
    const colors = colorsOf(samples[grammar], grammar);
    expect(colors.size).toBeGreaterThan(1);
    const inks = new Set<string | undefined>(Object.values(codeInks));
    for (const color of colors) expect(inks).toContain(color);
  });

  // The editor's engine skips what it cannot translate, so a grammar would lose colors silently;
  // the strict engine names each such pattern instead (worth a look after every update).
  it.each(grammars)("translates every pattern of %s", async (grammar) => {
    const strict = codeRegexEngine(false);
    const patterns = patternsOf(await import(/* @vite-ignore */ `@shikijs/langs/${grammar}`));
    expect(patterns.length).toBeGreaterThan(0);
    const refused = patterns.filter((pattern) => {
      try {
        strict.createScanner([pattern]).findNextMatchSync("", 0, 0);
        return false;
      } catch {
        return true;
      }
    });
    expect(refused).toEqual([]);
  });

  it("leaves very long code plain", async () => {
    await highlighter.loadLanguage("javascript");
    const long = "const x = 1;\n".repeat(Math.ceil(MAX_COLORED_CHARS / 13) + 1);
    const { tokens } = highlighter.codeToTokens(long, { lang: "javascript", theme: codeTheme });
    expect(tokens).toEqual([]);
  });
});
