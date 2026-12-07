import { describe, expect, it } from "vitest";
import { CODE_LANGUAGES, codeGrammar } from "../../src/features/editor/codeLanguages.ts";
import { buildNotices, collector, EMOJI_NOTICES, GRAMMAR_NOTICES, licenseIds } from "./notices.mjs";

describe("the notices of the shipped packages (M11-2)", () => {
  it("reads the license names of an expression", () => {
    expect(licenseIds("MIT OR Apache-2.0")).toEqual(["MIT", "Apache-2.0"]);
    expect(licenseIds("(MIT AND Zlib) OR Apache-2.0 WITH LLVM-exception")).toEqual([
      "MIT",
      "Zlib",
      "Apache-2.0",
      "LLVM-exception",
    ]);
    expect(licenseIds("MIT/Apache-2.0")).toEqual(["MIT", "Apache-2.0"]);
    expect(licenseIds(undefined)).toEqual([]);
  });

  it("keeps each text once", () => {
    const { texts, add } = collector();
    expect(add("Text\r\n")).toBe(0);
    expect(add("Text")).toBe(0);
    expect(add("Anderer")).toBe(1);
    expect(texts).toEqual(["Text", "Anderer"]);
  });

  it("gives every shipped package a license text", { timeout: 60_000 }, () => {
    const { texts, packages } = buildNotices(process.cwd());
    expect(packages.length).toBeGreaterThan(300);
    const without = packages.filter((pkg) => pkg.texts.length === 0);
    expect(without.map((pkg) => `${pkg.name} (${pkg.license})`)).toEqual([]);
    const names = packages.map((pkg) => pkg.name);
    for (const name of ["yjs", "@excalidraw/excalidraw", "@blocknote/core", "yrs", "rusqlite"]) {
      expect(names).toContain(name);
    }
    const fonts = packages.find((pkg) => pkg.license === "OFL-1.1");
    expect(texts[fonts?.texts[0] ?? -1]).toContain("SIL OPEN FONT LICENSE");
    // The same version laid out in several places by npm is named once: each entry has a key of its
    // own in the list of "About".
    const keys = packages.map((pkg) => `${pkg.kind}:${pkg.name}@${pkg.version}`);
    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([]);
    // Below what makes a window slow to open: texts are kept once.
    expect(JSON.stringify({ texts, packages }).length).toBeLessThan(4_000_000);
  });

  it("names the authors and license of every grammar that colors code (D-134)", async () => {
    const shipped = new Set();
    for (const key of Object.keys(CODE_LANGUAGES)) {
      // A grammar brings along those of the code it embeds (CSS and JavaScript in HTML, ...).
      const module = await import(/* @vite-ignore */ `@shikijs/langs/${codeGrammar(key)}`);
      for (const registration of module.default) shipped.add(registration.name);
    }
    const named = GRAMMAR_NOTICES.flatMap((notice) => notice.grammars);
    expect(new Set(named).size).toBe(named.length);
    expect([...shipped].sort()).toEqual([...named].sort());

    const { texts, packages } = buildNotices(process.cwd());
    const textOf = (name) => {
      const notice = packages.find((pkg) => pkg.name.includes(name));
      return notice?.texts.map((at) => texts[at]).join("\n") ?? "";
    };
    expect(textOf("microsoft/vscode")).toMatch(
      /^MIT License\n\nCopyright \(c\) 2015 - present Microsoft/,
    );
    expect(textOf("microsoft/vscode")).not.toContain("<copyright holders>");
    expect(textOf("hashicorp/syntax")).toContain("Mozilla Public License Version 2.0");
    expect(textOf("yaml.tmbundle")).toContain("TextMate bundle license");
  });

  it("names where the names of the emoji come from (D-136)", () => {
    const { texts, packages } = buildNotices(process.cwd());
    for (const notice of EMOJI_NOTICES) {
      const found = packages.find((pkg) => pkg.name === notice.name);
      const text = found?.texts.map((at) => texts[at]).join("\n") ?? "";
      expect(text, notice.name).toContain(notice.license === "MIT" ? "Miles Johnson" : "Unicode");
    }
  });
});
