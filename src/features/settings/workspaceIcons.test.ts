import { describe, expect, it } from "vitest";
import de from "../../i18n/de.json";
import en from "../../i18n/en.json";
import { WORKSPACE_ICON_GROUPS, workspaceIcon } from "./workspaceIcons";

describe("workspace symbols (D-129)", () => {
  const icons = WORKSPACE_ICON_GROUPS.flatMap((group) => group.icons);

  it("offers a large selection with unique ids in kebab-case", () => {
    expect(icons.length).toBeGreaterThanOrEqual(120);
    expect(new Set(icons.map((icon) => icon.id)).size).toBe(icons.length);
    for (const icon of icons) expect(icon.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it("names every symbol and group in every language", () => {
    const keys = [
      ...icons.map((icon) => icon.label),
      ...WORKSPACE_ICON_GROUPS.map((group) => group.label),
    ];
    for (const key of keys) {
      expect(de[key], key).toBeTruthy();
      expect(en[key], key).toBeTruthy();
    }
  });

  it("shows the letter for none or an unknown id", () => {
    expect(workspaceIcon(null)).toBeNull();
    expect(workspaceIcon("from-a-later-version")).toBeNull();
    expect(workspaceIcon("rocket")?.id).toBe("rocket");
  });
});
