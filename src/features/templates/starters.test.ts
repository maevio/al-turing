import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { LANGUAGES, translate } from "../../i18n/messages";
import { copyPage } from "./copy";
import { fillPlaceholders } from "./placeholders";
import { STARTERS, starterContent, writeBlocks } from "./starters";

interface Read {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
  text: string;
}

/** The blocks of a page as the editor stores them: block group → block container → content. */
function blocksOf(doc: Y.Doc): Read[] {
  const [group] = doc.getXmlFragment(CONTENT_FRAGMENT).toArray();
  if (!(group instanceof Y.XmlElement)) return [];
  return group.toArray().flatMap((container) => {
    if (!(container instanceof Y.XmlElement)) return [];
    const [content] = container.toArray();
    if (!(content instanceof Y.XmlElement)) return [];
    return [
      {
        id: String(container.getAttribute("id")),
        type: content.nodeName,
        attributes: content.getAttributes() as Record<string, unknown>,
        text: content.toArray().join(""),
      },
    ];
  });
}

const starter = (id: string) => {
  const found = STARTERS.find((entry) => entry.id === id);
  if (!found) throw new Error(`no starter ${id}`);
  return found;
};

describe("starter templates (TPL-07)", () => {
  it("offers a task list, a daily note, a meeting and a reading list with texts in every language", () => {
    expect(STARTERS.map((entry) => entry.id)).toEqual(["tasks", "daily", "meeting", "reading"]);
    for (const language of LANGUAGES) {
      for (const entry of STARTERS) {
        const { title, blocks } = starterContent(entry, (key) => translate(language, key));
        expect(title).not.toBe("");
        expect(blocks.some((block) => block.type === "heading" && block.text !== "")).toBe(true);
      }
    }
  });

  it("writes the blocks as the editor stores them, each with its own id", () => {
    const doc = new Y.Doc();
    const { blocks } = starterContent(starter("meeting"), (key) => translate("de", key));
    writeBlocks(doc, blocks);
    const read = blocksOf(doc);
    expect(read.map((block) => block.type)).toEqual(blocks.map((block) => block.type));
    expect(new Set(read.map((block) => block.id)).size).toBe(read.length);
    const agenda = read.find((block) => block.text === "Tagesordnung");
    expect(agenda?.type).toBe("heading");
    expect(agenda?.attributes.level).toBe(2);
    const task = read.find((block) => block.type === "checkListItem");
    expect(task?.attributes.checked).toBe(false);
    expect(read[0]?.text).toBe("{{wochentag}}, {{datum}}, {{uhrzeit}} Uhr");
  });

  it("gives a page with placeholders filled in when it is used like any template", () => {
    const template = new Y.Doc();
    const { title, blocks } = starterContent(starter("meeting"), (key) => translate("en", key));
    writeBlocks(template, blocks);
    const now = new Date(2026, 10, 16, 9, 30);
    const change = fillPlaceholders(now, "en");
    const page = new Y.Doc();
    copyPage(template, page, change);
    expect(change(title)).toBe(`Meeting ${change("{{date}}")}`);
    expect(change(title)).not.toContain("{{");
    const [when] = blocksOf(page);
    expect(when?.text).toContain("Monday");
    expect(when?.text).not.toContain("{{");
    expect(blocksOf(page).map((block) => block.type)).toEqual(blocks.map((block) => block.type));
  });
});
