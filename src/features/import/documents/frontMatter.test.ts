import { describe, expect, it } from "vitest";
import { splitFrontMatter, yamlBlock } from "./frontMatter";

const tagsOf = (text: string) => splitFrontMatter(text)?.tags ?? [];

// The same cases as crates/notiz-core/src/import/front_matter.rs (D-144).
describe("front matter of a Markdown file", () => {
  it("reads the tags the export writes and what is below", () => {
    const matter = splitFrontMatter(
      '---\ntags:\n  - "Projekt \\"A\\""\n  - "C:\\\\Pfad"\n---\n\n# Titel\n\nText',
    );
    expect(matter).toEqual({
      tags: ['Projekt "A"', "C:\\Pfad"],
      rest: null,
      body: "\n# Titel\n\nText",
    });
  });

  it("reads the other ways tags are written", () => {
    expect(tagsOf("---\ntags: [eins, \"zwei, drei\", 'vier''s']\n---\n")).toEqual([
      "eins",
      "zwei, drei",
      "vier's",
    ]);
    expect(tagsOf("---\ntags: eins, zwei # Kommentar\n---\n")).toEqual(["eins", "zwei"]);
    expect(tagsOf('---\nTags:\n- "#Projekt"\n- projekt\n-   Reise   Rom\n---\n')).toEqual([
      "Projekt",
      "Reise Rom",
    ]);
    expect(tagsOf("---\ntags: [lang,\n  liste]\n---\n")).toEqual(["lang", "liste"]);
    expect(tagsOf('---\ntags: ["\\u00c4rger"]\n---\n')).toEqual(["Ärger"]);
    expect(tagsOf("---\ntitle: Ohne\n---\n")).toEqual([]);
  });

  it("keeps every other field as text", () => {
    const matter = splitFrontMatter(
      "---\ntitle: Reise\ntags:\n  - Urlaub\naliases:\n  - Rom\n\n---\nText",
    );
    expect(matter?.tags).toEqual(["Urlaub"]);
    expect(matter?.rest).toBe("title: Reise\naliases:\n  - Rom");
    expect(matter?.body).toBe("Text");
  });

  it("is no front matter unless it starts the text, closes and looks like YAML", () => {
    expect(splitFrontMatter("Text\n---\ntags: [a]\n---\n")).toBeNull();
    expect(splitFrontMatter("---\ntags: [a]\n")).toBeNull();
    expect(splitFrontMatter("---\nEin Absatz zwischen Linien.\n---\n")).toBeNull();
    expect(splitFrontMatter("---\n\n---\nText")).toBeNull();
    expect(splitFrontMatter("---\n- Punkt\n---\nText")).toBeNull();
    expect(splitFrontMatter("\uFEFF---\r\ntags: [a]\r\n---\r\nText")).toEqual({
      tags: ["a"],
      rest: null,
      body: "Text",
    });
  });

  it("fences the other fields so that backticks in them cannot end the block", () => {
    expect(yamlBlock("a: 1")).toBe("```yaml\na: 1\n```\n\n");
    expect(yamlBlock("code: ````x````")).toBe("`````yaml\ncode: ````x````\n`````\n\n");
  });
});
