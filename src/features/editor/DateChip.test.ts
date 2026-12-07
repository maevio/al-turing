// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { afterEach, describe, expect, it } from "vitest";
import { schema } from "./schema";

const editor = BlockNoteEditor.create({ schema });

describe("a date within text outside the editor (ED-25)", () => {
  afterEach(() => {
    document.documentElement.lang = "";
  });

  it("is copied as a <time> element with the day as the interface writes it", () => {
    document.documentElement.lang = "de";
    const html = editor.blocksToHTMLLossy([
      {
        type: "paragraph",
        content: ["Abgabe am ", { type: "date", props: { day: "2026-12-04" } }],
      },
    ]);
    expect(html).toContain('<time datetime="2026-12-04">04.12.2026</time>');
  });

  it("comes back from a pasted <time> element with a day, and only from such", () => {
    const [block] = editor.tryParseHTMLToBlocks(
      '<p>Abgabe <time datetime="2026-12-04">Freitag</time> und <time datetime="2026-12-04T10:00">später</time></p>',
    );
    expect(block?.content).toEqual([
      { type: "text", text: "Abgabe ", styles: {} },
      { type: "date", props: { day: "2026-12-04" } },
      { type: "text", text: " und später", styles: {} },
    ]);
  });
});
