// @vitest-environment happy-dom
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYDoc } from "@blocknote/core/yjs";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { RECOVERY_MARKER, rescueMarkdown } from "./rescue";
import { CONTENT_FRAGMENT, schema } from "./schema";

const texts = { heading: "Gesicherte Änderungen", created: "Erstellt am heute", hint: "Hinweis" };

describe("rescue file", () => {
  it("contains readable text and the complete state of every document", () => {
    const editor = BlockNoteEditor.create({ schema });
    const page = blocksToYDoc(
      editor,
      [
        { type: "heading", props: { level: 1 }, content: "Ideen" },
        { type: "bulletListItem", content: "nicht verlieren" },
        { type: "callout", props: { kind: "tip" }, content: "Notizbox bleibt lesbar" },
        { type: "math", props: { source: "a^2+b^2=c^2" } },
        {
          type: "paragraph",
          content: ["Kreis ", { type: "inlineMath", props: { source: "\\pi r^2" } }],
        },
        {
          type: "paragraph",
          content: ["Abgabe am ", { type: "date", props: { day: "2026-12-04" } }],
        },
      ],
      CONTENT_FRAGMENT,
    );
    document.documentElement.lang = "de";
    const tree = new Y.Doc();
    tree.getMap("pages").set("p1", "Ideen");

    const file = rescueMarkdown(
      [
        { docId: "tree", title: "Seitenbaum", doc: tree },
        { docId: "p1", title: "Ideen", doc: page },
      ],
      texts,
    );
    expect(file).toContain("# Gesicherte Änderungen");
    expect(file).toContain("## Ideen");
    expect(file).toContain("# Ideen");
    expect(file).toContain("* nicht verlieren");
    // A notice box is drawn by the app's own block; outside it, it stays readable as a quote.
    expect(file).toContain("> Notizbox bleibt lesbar");
    // Formulas keep their source between dollars, as Markdown writes them (ED-16).
    expect(file).toContain("$$a^2+b^2=c^2$$");
    expect(file).toContain("Kreis $\\pi r^2$");
    // A date as the interface writes it (ED-25).
    expect(file).toContain("Abgabe am 04.12.2026");
    document.documentElement.lang = "";

    // The machine-readable part restores exactly the same document.
    const match = new RegExp(`${RECOVERY_MARKER} doc=p1 state=([A-Za-z0-9+/=]+)`).exec(file);
    const restored = new Y.Doc();
    Y.applyUpdate(
      restored,
      Uint8Array.from(atob(match?.[1] ?? ""), (char) => char.charCodeAt(0)),
    );
    expect(restored.getXmlFragment(CONTENT_FRAGMENT).toString()).toBe(
      page.getXmlFragment(CONTENT_FRAGMENT).toString(),
    );
    expect(file).toContain(`${RECOVERY_MARKER} doc=tree state=`);
  });
});
