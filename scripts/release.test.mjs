import { describe, expect, it } from "vitest";
import { isNewer, withCargoVersion, withJsonVersion, withReleaseHeading } from "./release.mjs";

describe("a release (M10-1)", () => {
  it("compares versions by numbers", () => {
    expect(isNewer("0.10.0", "0.9.0")).toBe(true);
    expect(isNewer("1.0.0", "0.99.99")).toBe(true);
    expect(isNewer("0.1.0", "0.1.0")).toBe(false);
    expect(isNewer("0.1.0", "0.2.0")).toBe(false);
  });

  it("puts what was unreleased under the version, with an empty section above", () => {
    const before = "# Changelog\n\nText.\n\n## [Unreleased]\n\n- New\n\n## [0.1.0]\n\n- Old\n";
    expect(withReleaseHeading(before, "0.2.0")).toBe(
      "# Changelog\n\nText.\n\n## [Unreleased]\n\n## [0.2.0]\n\n- New\n\n## [0.1.0]\n\n- Old\n",
    );
    expect(withReleaseHeading("## [Unreleased]\n\n- New\n", "0.2.0")).toBe(
      "## [Unreleased]\n\n## [0.2.0]\n\n- New\n",
    );
  });

  it("refuses a version without changes, or a changelog without the section", () => {
    expect(() => withReleaseHeading("## [Unreleased]\n\n## [0.1.0]\n", "0.2.0")).toThrow(
      "says nothing",
    );
    expect(() => withReleaseHeading("# Changelog\n", "0.2.0")).toThrow("no heading");
  });

  it("changes the version and nothing else", () => {
    expect(
      withJsonVersion('{\n  "name": "a",\n  "version": "0.1.0",\n  "b": "1.2.3"\n}\n', "0.2.0"),
    ).toBe('{\n  "name": "a",\n  "version": "0.2.0",\n  "b": "1.2.3"\n}\n');
    expect(() => withJsonVersion('{"name": "a"}', "0.2.0")).toThrow("no version");
    const cargo =
      '[workspace]\nmembers = []\n\n[workspace.package]\nedition = "2024"\nversion = "0.1.0"\n\n[workspace.dependencies]\nyrs = { version = "0.28.0" }\n';
    expect(withCargoVersion(cargo, "0.2.0")).toBe(
      cargo.replace('version = "0.1.0"', 'version = "0.2.0"'),
    );
  });
});
