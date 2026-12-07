// License policy (docs/DECISIONS.md D-15). Keep ALLOWED in sync with deny.toml; policy.test.mjs enforces that.

export const ALLOWED = new Set([
  "MIT",
  "MIT-0",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "ISC",
  "MPL-2.0",
  "Zlib",
  "0BSD",
  "CC0-1.0",
  "Unlicense",
  "Unicode-3.0",
  "Unicode-DFS-2016",
  "BSL-1.0",
]);

/** Exceptions that only add permissions to an otherwise allowed license. */
export const ALLOWED_EXCEPTIONS = new Set(["LLVM-exception"]);

/** Allowed only for packages that contain fonts, never for code. */
export const FONT_ONLY = new Set(["OFL-1.1"]);

/**
 * Tokenizes an SPDX expression such as "(MIT OR Apache-2.0) AND Unicode-3.0".
 * Legacy npm spellings like "MIT/Apache-2.0" are treated as OR.
 */
function tokenize(expression) {
  return expression
    .replace(/\//g, " OR ")
    .replace(/\(/g, " ( ")
    .replace(/\)/g, " ) ")
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Evaluates an SPDX expression against the policy.
 * Returns { ok, reason }. Unknown, missing or non-SPDX values are never ok ("unclear" is forbidden).
 */
export function evaluate(expression, { isFontPackage = false } = {}) {
  if (typeof expression !== "string" || expression.trim() === "") {
    return { ok: false, reason: "missing license" };
  }
  if (/^SEE LICEN[CS]E/i.test(expression.trim()) || /^UNLICENSED$/i.test(expression.trim())) {
    return { ok: false, reason: `unclear license: ${expression}` };
  }
  const tokens = tokenize(expression);
  let position = 0;

  const parseLicense = () => {
    const token = tokens[position++];
    if (token === undefined) throw new Error("unexpected end");
    if (token === "(") {
      const inner = parseOr();
      if (tokens[position++] !== ")") throw new Error("missing )");
      return inner;
    }
    // "GPL-2.0+" style suffixes do not change whether a family is allowed.
    const id = token.replace(/\+$/, "");
    const allowed = ALLOWED.has(id) || (isFontPackage && FONT_ONLY.has(id));
    if (tokens[position] === "WITH") {
      position++;
      return allowed && ALLOWED_EXCEPTIONS.has(tokens[position++] ?? "");
    }
    return allowed;
  };
  const parseAnd = () => {
    let result = parseLicense();
    while (tokens[position]?.toUpperCase() === "AND") {
      position++;
      result = parseLicense() && result;
    }
    return result;
  };
  const parseOr = () => {
    let result = parseAnd();
    while (tokens[position]?.toUpperCase() === "OR") {
      position++;
      result = parseAnd() || result;
    }
    return result;
  };

  try {
    const ok = parseOr();
    if (position !== tokens.length) throw new Error("trailing tokens");
    return ok ? { ok: true, reason: "" } : { ok: false, reason: `not allowed: ${expression}` };
  } catch (error) {
    return { ok: false, reason: `unparsable license "${expression}" (${error.message})` };
  }
}

/** Reads the license expression from a package.json object, including the deprecated array form. */
export function licenseOf(packageJson) {
  const { license, licenses } = packageJson;
  if (typeof license === "string") return license;
  if (license && typeof license.type === "string") return license.type;
  if (Array.isArray(licenses)) {
    return licenses.map((entry) => (typeof entry === "string" ? entry : entry?.type)).join(" OR ");
  }
  return undefined;
}
