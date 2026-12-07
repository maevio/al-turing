import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ALLOWED, ALLOWED_EXCEPTIONS, evaluate, licenseOf } from "./policy.mjs";

describe("evaluate", () => {
  it.each([
    "MIT",
    "Apache-2.0",
    "(MIT OR Apache-2.0)",
    "MIT/Apache-2.0",
    "(MIT OR Apache-2.0) AND Unicode-3.0",
    "Apache-2.0 WITH LLVM-exception",
    "MPL-2.0 OR Apache-2.0",
    "MIT OR GPL-3.0",
    "Unlicense",
    "CC0-1.0",
  ])("allows %s", (expression) => {
    expect(evaluate(expression).ok).toBe(true);
  });

  it.each([
    "GPL-3.0",
    "GPL-3.0 OR PROPRIETARY",
    "MIT AND GPL-3.0",
    "AGPL-3.0-only",
    "LGPL-2.1-or-later",
    "SSPL-1.0",
    "BUSL-1.1",
    "SEE LICENSE IN LICENSE.md",
    "UNLICENSED",
    "",
    "MIT OR",
    "GPL-2.0 WITH Classpath-exception-2.0",
  ])("rejects %s", (expression) => {
    expect(evaluate(expression).ok).toBe(false);
  });

  it("rejects a missing license", () => {
    expect(evaluate(undefined).ok).toBe(false);
  });

  it("allows OFL only for font packages", () => {
    expect(evaluate("OFL-1.1").ok).toBe(false);
    expect(evaluate("OFL-1.1", { isFontPackage: true }).ok).toBe(true);
  });
});

describe("licenseOf", () => {
  it("reads string, object and deprecated array forms", () => {
    expect(licenseOf({ license: "MIT" })).toBe("MIT");
    expect(licenseOf({ license: { type: "ISC" } })).toBe("ISC");
    expect(licenseOf({ licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] })).toBe(
      "MIT OR Apache-2.0",
    );
    expect(licenseOf({})).toBeUndefined();
  });
});

describe("deny.toml", () => {
  it("allows exactly the same licenses as the npm policy", () => {
    const toml = readFileSync(new URL("../../deny.toml", import.meta.url), "utf8");
    const allowBlock = toml.match(/^allow = \[([\s\S]*?)\]/m)?.[1] ?? "";
    const cargoAllowed = new Set([...allowBlock.matchAll(/"([^"]+)"/g)].map((match) => match[1]));
    const expected = new Set([
      ...ALLOWED,
      ...[...ALLOWED_EXCEPTIONS].map((exception) => `Apache-2.0 WITH ${exception}`),
    ]);
    expect(cargoAllowed).toEqual(expected);
  });
});
