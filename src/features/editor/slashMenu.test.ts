// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { filterSuggestionItems, getDefaultSlashMenuItems } from "@blocknote/core/extensions";
import { describe, expect, it } from "vitest";
import { schema } from "./schema";
import { editorDictionary, groupedItems } from "./slashMenu";

function menu(language: "de" | "en") {
  const editor = BlockNoteEditor.create({ schema, dictionary: editorDictionary(language) });
  return groupedItems(getDefaultSlashMenuItems(editor));
}

describe("insert menu", () => {
  it.each(["de", "en"] as const)("shows every group as one piece (%s)", (language) => {
    const groups = menu(language).map((item) => item.group);
    const runs = groups.filter((group, index) => group !== groups[index - 1]);
    expect(runs).toEqual([...new Set(groups)]);
  });

  it("files the toggle headings under the headings", () => {
    const items = menu("de");
    const headingGroup = items.find((item) => item.key === "heading")?.group;
    const toggles = items.filter((item) => item.key.startsWith("toggle_heading"));
    expect(toggles).toHaveLength(3);
    for (const item of toggles) expect(item.group).toBe(headingGroup);
  });

  it("offers only the MVP block types", () => {
    const keys = menu("de").map((item) => item.key);
    for (const missing of ["heading_4", "heading_5", "heading_6", "video", "audio"]) {
      expect(keys).not.toContain(missing);
    }
    for (const present of [
      "paragraph",
      "heading",
      "bullet_list",
      "check_list",
      "quote",
      "code_block",
      "table",
      "image",
      "file",
    ]) {
      expect(keys).toContain(present);
    }
  });

  it("filters by German title and alias", () => {
    const titles = (query: string) =>
      filterSuggestionItems(menu("de"), query).map((item) => item.title);
    expect(titles("tabelle")).toEqual(["Tabelle"]);
    expect(titles("h2")).toContain("Überschrift 2");
  });

  it("leaves the shared dictionaries untouched", () => {
    editorDictionary("de");
    const editor = BlockNoteEditor.create({ schema });
    const plain = getDefaultSlashMenuItems(editor);
    const toggle = plain.find((item) => item.key === "toggle_heading");
    const heading = plain.find((item) => item.key === "heading");
    expect(toggle?.group).not.toBe(heading?.group);
  });
});
