// @vitest-environment happy-dom
import { BlockNoteEditor, nodeToBlock } from "@blocknote/core";
import { blocksToYDoc } from "@blocknote/core/yjs";
import { describe, expect, it } from "vitest";
import {
  numbersOf,
  offsetIn,
  type PmJson,
  placeholderHosts,
  readModel,
  withPlaceholders,
} from "./readModel";
import { CONTENT_FRAGMENT, schema } from "./schema";

const editor = BlockNoteEditor.create({ schema });

function stored(blocks: Parameters<typeof editor.replaceBlocks>[1]) {
  editor.replaceBlocks(editor.document, blocks);
  return blocksToYDoc(editor, editor.document, CONTENT_FRAGMENT).getXmlFragment(CONTENT_FRAGMENT);
}

/** A row as the read view makes it: the block's HTML with the marks put in. */
function row(json: PmJson) {
  const block = nodeToBlock<
    typeof schema.blockSchema,
    typeof schema.inlineContentSchema,
    typeof schema.styleSchema
  >(editor.pmSchema.nodeFromJSON(json), editor.prosemirrorState.doc);
  const { block: shown, placeholders } = withPlaceholders(block);
  const element = document.createElement("div");
  element.innerHTML = editor.blocksToFullHTML([shown]);
  return { element, hosts: placeholderHosts(element, placeholders) };
}

describe("the read view's model of a page (D-88)", () => {
  it("reads every top-level block with its nested ones, in order", () => {
    const fragment = stored([
      { type: "heading", content: "Titel" },
      {
        type: "bulletListItem",
        content: "Liste",
        children: [{ type: "paragraph", content: "innen" }],
      },
      { type: "paragraph", content: "Ende" },
    ]);
    const { blocks } = readModel(fragment);
    expect(blocks).toHaveLength(3);
    expect(blocks.map((block) => block.content?.[0]?.type)).toEqual([
      "heading",
      "bulletListItem",
      "paragraph",
    ]);
    expect(blocks[1]?.content?.[1]?.type).toBe("blockGroup");
    expect(blocks.every((block) => typeof block.attrs?.id === "string")).toBe(true);
  });

  it("numbers numbered lists as the editor does: on in a run, from the start after a break", () => {
    const item = (start?: number): PmJson => ({
      type: "blockContainer",
      content: [{ type: "numberedListItem", attrs: start ? { start } : {} }],
    });
    const other: PmJson = { type: "blockContainer", content: [{ type: "paragraph" }] };
    expect(
      numbersOf([item(), item(), item(), other, item(), item(), other, item(5), item()]),
    ).toEqual([1, 2, 3, null, 1, 2, null, 5, 6]);
  });

  it("numbers a numbered list nested in another block on its own", () => {
    const fragment = stored([
      {
        type: "bulletListItem",
        content: "Oben",
        children: [
          { type: "numberedListItem", content: "a" },
          { type: "numberedListItem", content: "b" },
          { type: "numberedListItem", content: "c" },
        ],
      },
    ]);
    const [json] = readModel(fragment).blocks;
    if (!json) throw new Error("no block");
    const numbers = [
      ...row(json).element.querySelectorAll('[data-content-type="numberedListItem"]'),
    ].map((item) => item.getAttribute("data-index"));
    expect(numbers).toEqual(["1", "2", "3"]);
  });

  it("shows standard blocks as the editor's HTML and keeps the block ids for clicks", () => {
    const fragment = stored([
      { type: "checkListItem", props: { checked: true }, content: "erledigt" },
    ]);
    const [json] = readModel(fragment).blocks;
    if (!json) throw new Error("no block");
    const { element, hosts } = row(json);
    expect(hosts).toEqual([]);
    expect(element.querySelector('[data-content-type="checkListItem"]')?.textContent).toBe(
      "erledigt",
    );
    expect(element.querySelector(".bn-block-outer")?.getAttribute("data-id")).toBe(json.attrs?.id);
  });

  it("puts places for page links, images and files where they stand, also inside nested blocks and tables", () => {
    const fragment = stored([
      {
        type: "paragraph",
        content: ["Siehe ", { type: "pageRef", props: { pageId: "p1" } }, " und mehr"],
        children: [{ type: "image", props: { url: "attachment:abc", name: "foto.jpg" } }],
      },
      {
        type: "table",
        content: {
          type: "tableContent",
          rows: [{ cells: [[{ type: "pageRef", props: { pageId: "p2" } }], ["B"]] }],
        },
      },
      { type: "file", props: { url: "attachment:def", name: "brief.pdf" } },
    ]);
    const [first, table, file] = readModel(fragment).blocks;
    if (!first || !table || !file) throw new Error("blocks missing");

    const one = row(first);
    expect(one.hosts.map(({ placeholder }) => placeholder)).toEqual([
      { kind: "pageRef", pageId: "p1" },
      {
        kind: "image",
        props: expect.objectContaining({ url: "attachment:abc", name: "foto.jpg" }),
      },
    ]);
    // The link sits in the text, between its neighbours; no mark is left anywhere.
    const paragraph = one.element.querySelector(
      '[data-content-type="paragraph"] .bn-inline-content',
    );
    expect(paragraph?.childNodes[1]).toBe(one.hosts[0]?.host);
    expect(paragraph?.textContent).toBe("Siehe  und mehr");
    expect(one.element.textContent).not.toMatch(
      new RegExp(`[${String.fromCharCode(0xe000)}${String.fromCharCode(0xe001)}]`),
    );
    // The image takes over its block, which says what kind it is.
    const image = one.hosts[1]?.host.closest(".bn-block-content");
    expect(image?.getAttribute("data-content-type")).toBe("image");
    expect(image?.children).toHaveLength(1);

    expect(row(table).hosts.map(({ placeholder }) => placeholder)).toEqual([
      { kind: "pageRef", pageId: "p2" },
    ]);
    expect(row(file).hosts[0]?.placeholder).toEqual({
      kind: "file",
      props: expect.objectContaining({ name: "brief.pdf" }),
    });
  });

  it("puts a place for a content button, which takes over its block without counting as a file (TPL-06)", () => {
    const fragment = stored([
      { type: "contentButton", props: { label: "Neuer Tag", templateId: "t1" } },
    ]);
    const [json] = readModel(fragment).blocks;
    if (!json) throw new Error("block missing");
    const { hosts } = row(json);
    expect(hosts.map(({ placeholder }) => placeholder)).toEqual([
      { kind: "contentButton", props: { label: "Neuer Tag", templateId: "t1" } },
    ]);
    const content = hosts[0]?.host.closest(".bn-block-content");
    expect(content?.getAttribute("data-content-type")).toBe("contentButton");
    expect(content?.hasAttribute("data-file-block")).toBe(false);
  });

  it("shows a notice box with its kind and its sub-blocks outside the app (ED-09)", () => {
    const fragment = stored([
      {
        type: "callout",
        props: { kind: "warning" },
        content: "Vorsicht",
        children: [{ type: "paragraph", content: "innen" }],
      },
    ]);
    const [json] = readModel(fragment).blocks;
    if (!json) throw new Error("block missing");
    const { element, hosts } = row(json);
    expect(hosts).toEqual([]);
    const content = element.querySelector('[data-content-type="callout"]');
    expect(content?.getAttribute("data-kind")).toBe("warning");
    expect(content?.textContent).toBe("Vorsicht");
    // Without the app's texts the symbol says nothing to a screen reader.
    expect(content?.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(element.querySelector('[data-content-type="paragraph"]')?.textContent).toBe("innen");
  });

  it("puts places for formulas: a block of its own and one within text (ED-16)", () => {
    const fragment = stored([
      { type: "math", props: { source: "e^{i\\pi}" } },
      {
        type: "paragraph",
        content: ["Fläche ", { type: "inlineMath", props: { source: "\\pi r^2" } }, " gesamt"],
      },
    ]);
    const [block, paragraph] = readModel(fragment).blocks;
    if (!block || !paragraph) throw new Error("blocks missing");
    const formula = row(block).hosts;
    expect(formula.map(({ placeholder }) => placeholder)).toEqual([
      { kind: "math", props: { source: "e^{i\\pi}" } },
    ]);
    const content = formula[0]?.host.closest(".bn-block-content");
    expect(content?.getAttribute("data-content-type")).toBe("math");
    expect(content?.hasAttribute("data-file-block")).toBe(false);
    const { element, hosts } = row(paragraph);
    expect(hosts.map(({ placeholder }) => placeholder)).toEqual([
      { kind: "inlineMath", source: "\\pi r^2" },
    ]);
    expect(hosts[0]?.host.tagName).toBe("SPAN");
    expect(element.querySelector(".bn-inline-content")?.textContent).toBe("Fläche  gesamt");
  });

  it("puts a place for a date within text (ED-25)", () => {
    const fragment = stored([
      {
        type: "paragraph",
        content: ["Abgabe am ", { type: "date", props: { day: "2026-12-04" } }, " oder später"],
      },
    ]);
    const [paragraph] = readModel(fragment).blocks;
    if (!paragraph) throw new Error("block missing");
    const { element, hosts } = row(paragraph);
    expect(hosts.map(({ placeholder }) => placeholder)).toEqual([
      { kind: "date", day: "2026-12-04" },
    ]);
    expect(hosts[0]?.host.tagName).toBe("SPAN");
    expect(element.querySelector(".bn-inline-content")?.textContent).toBe("Abgabe am  oder später");
  });

  it("keeps text that looks like a mark", () => {
    const lookalike = `${String.fromCharCode(0xe000)}0${String.fromCharCode(0xe001)}`;
    const fragment = stored([
      {
        type: "paragraph",
        content: [lookalike, { type: "pageRef", props: { pageId: "p1" } }],
      },
    ]);
    const [json] = readModel(fragment).blocks;
    if (!json) throw new Error("no block");
    const { element, hosts } = row(json);
    expect(hosts).toHaveLength(1);
    expect(element.querySelector(".bn-inline-content")?.firstChild?.textContent).toBe(lookalike);
  });

  it("counts a click's position in the text as the editor does: a page link is one position", () => {
    const inline = document.createElement("p");
    inline.innerHTML =
      "Ab<strong>cd</strong><span data-read-slot=''><button>Titel</button></span>ef";
    const [ab, strong, slot, ef] = [...inline.childNodes];
    const cd = strong?.firstChild;
    if (!ab || !cd || !slot || !ef) throw new Error("markup");
    expect(offsetIn(inline, ab, 1)).toBe(1);
    expect(offsetIn(inline, cd, 2)).toBe(4);
    expect(offsetIn(inline, slot.firstChild?.firstChild ?? slot, 3)).toBe(5);
    expect(offsetIn(inline, ef, 1)).toBe(6);
    // A position given as "between children of an element".
    expect(offsetIn(inline, inline, 2)).toBe(4);
  });
});
