// The languages a code block shows in color (ED-12, D-134). Each grammar, and every grammar it pulls in,
// carries a permissive license (THIRD_PARTY_LICENSES.md); languages whose grammar does not stay out
// (C++ and Ruby pull in one without a license, Nginx is GPL, Apache has none that is clear).
//
// The key is what the language picker stores in the block: the name Markdown fences use most, so an
// export reads well in other programs. A block may hold anything else as well (typed after ```, or
// from an import); it keeps it, and it shows in color when it is one of the aliases.

export interface CodeLanguage {
  /** Shown in the picker. Names of languages stay as they are in every interface language. */
  readonly name: string;
  /** The grammar's name in the package of grammars, where it differs from the key. */
  readonly grammar?: string;
  readonly aliases?: readonly string[];
}

/** What a block stores for code without a language; the picker shows it first. */
export const PLAIN_TEXT = "text";

// Ordered by name, as the picker lists them.
export const CODE_LANGUAGES = {
  bat: { name: "Batch", aliases: ["batch", "cmd"] },
  c: { name: "C", aliases: ["h"] },
  csharp: { name: "C#", aliases: ["cs", "c#"] },
  css: { name: "CSS" },
  diff: { name: "Diff", aliases: ["patch"] },
  dockerfile: { name: "Dockerfile", grammar: "docker", aliases: ["docker", "containerfile"] },
  go: { name: "Go", aliases: ["golang"] },
  html: { name: "HTML", aliases: ["htm"] },
  ini: { name: "INI", aliases: ["properties", "cfg"] },
  java: { name: "Java" },
  javascript: { name: "JavaScript", aliases: ["js", "cjs", "mjs"] },
  json: { name: "JSON" },
  jsx: { name: "JSX" },
  kotlin: { name: "Kotlin", aliases: ["kt", "kts"] },
  log: { name: "Log" },
  lua: { name: "Lua" },
  makefile: { name: "Makefile", grammar: "make", aliases: ["make", "mk"] },
  markdown: { name: "Markdown", aliases: ["md"] },
  perl: { name: "Perl", aliases: ["pl"] },
  php: { name: "PHP" },
  powershell: { name: "PowerShell", aliases: ["ps1", "pwsh", "ps"] },
  python: { name: "Python", aliases: ["py", "python3"] },
  rust: { name: "Rust", aliases: ["rs"] },
  scss: { name: "SCSS" },
  bash: { name: "Shell", grammar: "shellscript", aliases: ["sh", "shell", "zsh", "shellscript"] },
  sql: { name: "SQL", aliases: ["mysql", "postgresql", "pgsql", "sqlite"] },
  swift: { name: "Swift" },
  systemd: { name: "systemd" },
  terraform: { name: "Terraform", aliases: ["tf", "tfvars", "hcl"] },
  toml: { name: "TOML" },
  tsx: { name: "TSX" },
  typescript: { name: "TypeScript", aliases: ["ts", "cts", "mts"] },
  xml: { name: "XML", aliases: ["svg", "xsd"] },
  yaml: { name: "YAML", aliases: ["yml"] },
} as const satisfies Record<string, CodeLanguage>;

export type CodeLanguageKey = keyof typeof CODE_LANGUAGES;

/** The grammars the languages above need, by their name in the package. */
export type CodeGrammar = {
  [Key in CodeLanguageKey]: (typeof CODE_LANGUAGES)[Key] extends { grammar: infer Grammar }
    ? Grammar
    : Key;
}[CodeLanguageKey];

const entries = Object.entries(CODE_LANGUAGES) as [CodeLanguageKey, CodeLanguage][];

const keyByName = new Map<string, CodeLanguageKey>(
  entries.flatMap(([key, language]) =>
    [key, ...(language.aliases ?? [])].map((name) => [name.toLowerCase(), key] as const),
  ),
);

/** The picker's entry for what a block stores: a key or an alias in any case; plain text otherwise. */
export function codeLanguageKey(stored: string): CodeLanguageKey | typeof PLAIN_TEXT {
  return keyByName.get(stored.trim().toLowerCase()) ?? PLAIN_TEXT;
}

/** The grammar that colors what a block stores; none for plain text and for languages not offered. */
export function codeGrammar(stored: string): CodeGrammar | undefined {
  const key = codeLanguageKey(stored);
  if (key === PLAIN_TEXT) return undefined;
  const language: CodeLanguage = CODE_LANGUAGES[key];
  return (language.grammar ?? key) as CodeGrammar;
}
