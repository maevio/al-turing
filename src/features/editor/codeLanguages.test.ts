import { describe, expect, it } from "vitest";
import { CODE_LANGUAGES, codeGrammar, codeLanguageKey, PLAIN_TEXT } from "./codeLanguages";

describe("languages of code blocks (ED-12)", () => {
  it("finds the entry for a key or an alias, in any case and with spaces around it", () => {
    expect(codeLanguageKey("python")).toBe("python");
    expect(codeLanguageKey("py")).toBe("python");
    expect(codeLanguageKey(" JavaScript ")).toBe("javascript");
    expect(codeLanguageKey("JS")).toBe("javascript");
    expect(codeLanguageKey("zsh")).toBe("bash");
    expect(codeLanguageKey("Dockerfile")).toBe("dockerfile");
    expect(codeLanguageKey("C#")).toBe("csharp");
  });

  it("shows everything else as plain text", () => {
    expect(codeLanguageKey(PLAIN_TEXT)).toBe(PLAIN_TEXT);
    expect(codeLanguageKey("")).toBe(PLAIN_TEXT);
    expect(codeLanguageKey("befunge")).toBe(PLAIN_TEXT);
    // Left out for their grammars' licenses (D-134).
    expect(codeLanguageKey("cpp")).toBe(PLAIN_TEXT);
    expect(codeLanguageKey("nginx")).toBe(PLAIN_TEXT);
  });

  it("names the grammar that colors a language, none for plain text", () => {
    expect(codeGrammar("sh")).toBe("shellscript");
    expect(codeGrammar("docker")).toBe("docker");
    expect(codeGrammar("Makefile")).toBe("make");
    expect(codeGrammar("yml")).toBe("yaml");
    expect(codeGrammar(PLAIN_TEXT)).toBeUndefined();
    expect(codeGrammar("befunge")).toBeUndefined();
  });

  it("gives every name to exactly one language", () => {
    const names = Object.entries(CODE_LANGUAGES).flatMap(([key, language]) =>
      [key, ...("aliases" in language ? language.aliases : [])].map((name) => name.toLowerCase()),
    );
    expect(new Set(names).size).toBe(names.length);
    expect(names).not.toContain(PLAIN_TEXT);
  });

  it("lists the languages by name, as the picker shows them", () => {
    const shown = Object.values(CODE_LANGUAGES).map((language) => language.name);
    expect(shown).toEqual([...shown].sort((a, b) => a.localeCompare(b, "en")));
  });
});
