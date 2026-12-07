// The notices the app shows in "About" (M11-2, D-87): every shipped package with its license texts, as
// the packages bring them. A package without a license file gets the standard text of its license from
// the SPDX list (scripts/licenses/texts/); its copyright lines are then only in the package itself.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cargoCrates, licenseFilesOf, npmPackages } from "./inventory.mjs";

/** The license names in an SPDX expression: "MIT OR Apache-2.0" → MIT, Apache-2.0. */
export function licenseIds(expression) {
  return (expression ?? "")
    .split(/\s+(?:OR|AND|WITH)\s+|[()/]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Text deduplication: the same Apache license is shipped hundreds of times. */
export function collector() {
  const texts = [];
  const index = new Map();
  return {
    texts,
    add(text) {
      const key = text.replace(/\r\n/g, "\n").trim();
      if (!index.has(key)) {
        index.set(key, texts.length);
        texts.push(key);
      }
      return index.get(key);
    },
  };
}

// The fonts on the canvas are files, not a package: they come with Excalidraw (THIRD_PARTY_LICENSES.md).
const FONTS = [
  {
    name: "Excalifont, Virgil, Nunito, Lilita One, Assistant, Cascadia Code, Liberation Sans",
    version: "",
    license: "OFL-1.1",
  },
  { name: "Comic Shanns", version: "", license: "MIT" },
];

// Files pdf.js ships beside its code and the app serves for it (scripts/vite-pdfjs.ts, D-117); each
// folder brings its own license files. The Liberation fonts there are left out (GPL-2.0).
const PDFJS_FILES = [
  { name: "pdf.js CMaps (Adobe)", license: "BSD-3-Clause", files: ["cmaps/LICENSE"] },
  {
    name: "pdf.js standard fonts (Foxit, PDFium)",
    license: "BSD-3-Clause",
    files: ["standard_fonts/LICENSE_FOXIT"],
  },
  {
    name: "pdf.js OpenJPEG decoder",
    license: "BSD-2-Clause",
    files: ["wasm/LICENSE_OPENJPEG", "wasm/LICENSE_PDFJS_OPENJPEG"],
  },
  {
    name: "pdf.js JBIG2 decoder (PDFium)",
    license: "BSD-3-Clause AND Apache-2.0",
    files: ["wasm/LICENSE_JBIG2", "wasm/LICENSE_PDFJS_JBIG2"],
  },
  {
    name: "pdf.js qcms colour management",
    license: "MIT",
    files: ["wasm/LICENSE_QCMS", "wasm/LICENSE_PDFJS_QCMS"],
  },
];

// The grammars that color code blocks (D-134) ship inside @shikijs/langs, whose license file names only
// that package's authors. Each grammar keeps the license of its source, given here with its authors
// (THIRD_PARTY_LICENSES.md); `grammars` lists the names the highlighter knows them by.
export const GRAMMAR_NOTICES = [
  {
    name: "Code grammars from microsoft/vscode",
    license: "MIT",
    source: "https://github.com/microsoft/vscode",
    copyright: ["Copyright (c) 2015 - present Microsoft Corporation"],
    grammars: [
      "bat",
      "c",
      "csharp",
      "css",
      "diff",
      "docker",
      "go",
      "html",
      "ini",
      "java",
      "javascript",
      "json",
      "jsx",
      "lua",
      "make",
      "markdown",
      "perl",
      "php",
      "powershell",
      "python",
      "rust",
      "scss",
      "shellscript",
      "sql",
      "tsx",
      "typescript",
      "xml",
    ],
  },
  {
    name: "Code grammar for Kotlin (fwcd/vscode-kotlin)",
    license: "MIT",
    source: "https://github.com/fwcd/vscode-kotlin",
    copyright: ["Copyright (c) 2016 George Fraser", "Copyright (c) 2018 fwcd"],
    grammars: ["kotlin"],
  },
  {
    name: "Code grammar for log files (emilast/vscode-logfile-highlighter)",
    license: "MIT",
    source: "https://github.com/emilast/vscode-logfile-highlighter",
    copyright: ["Copyright (c) 2015 emilast"],
    grammars: ["log"],
  },
  {
    name: "Code grammar for Swift (jtbandes/swift-tmlanguage)",
    license: "MIT",
    source: "https://github.com/jtbandes/swift-tmlanguage",
    copyright: ["Copyright 2023 Jacob Bandes-Storch"],
    grammars: ["swift"],
  },
  {
    name: "Code grammar for systemd units (hangxingliu/vscode-systemd)",
    license: "MIT",
    source: "https://github.com/hangxingliu/vscode-systemd",
    copyright: ["Copyright (c) 2021 Liu Yue"],
    grammars: ["systemd"],
  },
  {
    name: "Code grammar for Terraform (hashicorp/syntax)",
    license: "MPL-2.0",
    source: "https://github.com/hashicorp/syntax",
    copyright: ["Copyright IBM Corp. 2026"],
    grammars: ["terraform"],
  },
  {
    name: "Code grammar for TOML (textmate/toml.tmbundle)",
    license: "TextMate bundle license",
    source: "https://github.com/textmate/toml.tmbundle",
    grammars: ["toml"],
  },
  {
    name: "Code grammar for YAML (textmate/yaml.tmbundle)",
    license: "TextMate bundle license",
    source: "https://github.com/textmate/yaml.tmbundle",
    grammars: ["yaml"],
  },
];

// The TextMate bundles state their license in their read-me rather than in a license file; in short:
const TEXTMATE_BUNDLE_LICENSE =
  "TextMate bundle license: permission is granted to copy, use, modify, sell and distribute this " +
  "grammar, with no further conditions. It comes as is, without warranty of any kind and with no " +
  "claim as to its suitability for any purpose. The full wording is in the read-me of its source.";

const MIT_PLACEHOLDER = "Copyright (c) <year> <copyright holders>";

// Where each package's source can be had: MPL-2.0 asks to say so for the files it covers (§3.2).
const SOURCES = {
  npm: (name) => `https://www.npmjs.com/package/${name}`,
  cargo: (name) => `https://crates.io/crates/${name}`,
  font: () => "https://www.npmjs.com/package/@excalidraw/excalidraw",
  file: () => "https://www.npmjs.com/package/pdfjs-dist",
};

// The emoji selection (D-136) ships names and search words taken from emojibase-data when the data file
// is written (scripts/emoji-data.mjs), not the package itself; the words come from Unicode CLDR.
export const EMOJI_NOTICES = [
  {
    name: "Emoji names and search words (emojibase-data)",
    license: "MIT",
    source: "https://github.com/milesj/emojibase",
    file: "node_modules/emojibase-data/LICENSE",
  },
  {
    name: "Emoji names and search words (Unicode CLDR annotations)",
    license: "Unicode-3.0",
    source: "https://cldr.unicode.org",
  },
];

export function buildNotices(root) {
  const { texts, add } = collector();
  const standard = (id) => {
    const path = join(root, "scripts/licenses/texts", `${id}.txt`);
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  };
  // The standard text of the grammar's license with its authors' copyright lines in it.
  const grammarText = (grammar) => {
    if (!grammar.copyright) return TEXTMATE_BUNDLE_LICENSE;
    const text = standard(grammar.license) ?? "";
    const owners = grammar.copyright.join("\n");
    return text.includes(MIT_PLACEHOLDER)
      ? text.replace(MIT_PLACEHOLDER, owners)
      : `${owners}\n\n${text}`;
  };
  const entry = (kind, pkg, files) => {
    const own = files.map(add);
    const fallback = own.length
      ? []
      : licenseIds(pkg.license)
          .map(standard)
          .filter((text) => text !== null)
          .map(add);
    return {
      kind,
      name: pkg.name,
      version: pkg.version,
      license: pkg.license ?? "?",
      texts: own.length ? own : fallback,
      standardText: own.length === 0,
      source: pkg.source ?? SOURCES[kind]?.(pkg.name) ?? null,
    };
  };
  const packages = [
    ...npmPackages(root)
      .filter((pkg) => pkg.runtime)
      .map((pkg) => entry("npm", pkg, licenseFilesOf(pkg.dir))),
    ...cargoCrates(root).map((pkg) =>
      entry("cargo", pkg, licenseFilesOf(pkg.dir, pkg.licenseFile)),
    ),
    ...FONTS.map((font) => entry("font", font, [])),
    ...PDFJS_FILES.map((file) =>
      entry(
        "file",
        { ...file, version: "" },
        file.files
          .map((path) => join(root, "node_modules/pdfjs-dist", path))
          .filter(existsSync)
          .map((path) => readFileSync(path, "utf8")),
      ),
    ),
    ...GRAMMAR_NOTICES.map((grammar) =>
      entry("file", { ...grammar, version: "" }, [grammarText(grammar)]),
    ),
    ...EMOJI_NOTICES.map((notice) => {
      const path = notice.file ? join(root, notice.file) : null;
      const own = path && existsSync(path) ? [readFileSync(path, "utf8")] : [];
      return entry("file", { ...notice, version: "" }, own);
    }),
  ];
  return { texts, packages: withoutCopies(packages) };
}

/** npm lays out the same version of a package in several places; the list names it once. Only entries
 *  equal in everything (license, texts, source) fold together, so no notice is lost. */
function withoutCopies(packages) {
  const seen = new Set();
  return packages.filter((pkg) => {
    const whole = JSON.stringify(pkg);
    if (seen.has(whole)) return false;
    seen.add(whole);
    return true;
  });
}
