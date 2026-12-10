import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { readElements, writeElement } from "../canvas/canvasDoc";
import { defaultTemplateId, setDefaultTemplate } from "../collections/recordTemplates";
import { addProperty, initCollection, properties } from "../collections/schema";
import { createView, setManualPositions, viewState } from "../collections/view";
import { buildLink, parseLink } from "../links/deepLink";
import {
  type CopyStore,
  canDuplicate,
  copyContents,
  type DuplicatePlan,
  insertCopies,
  planDuplicate,
} from "./duplicate";
import { assignedMap, pageTagIds, tagDefs, tagPageByName } from "./tags";
import {
  allPages,
  buildTree,
  createPage,
  findNode,
  initWorkspace,
  movePage,
  setArea,
  setCover,
  setIcon,
  setReadOnly,
  type TreeNode,
  trashPage,
} from "./tree";

const titles = (nodes: TreeNode[]): unknown[] =>
  nodes.map((node) =>
    node.children.length ? [node.page.title, titles(node.children)] : node.page.title,
  );

/**
 * Projekt with Aufgaben (Notizen below it), the canvas Termine and Alt in the trash; Archiv beside it
 * with the collection Tabelle.
 */
function sample(): Y.Doc {
  const doc = new Y.Doc();
  initWorkspace(doc, "Privat", 1);
  createPage(doc, { id: "projekt", parentId: null, title: "Projekt", now: 1 });
  createPage(doc, { id: "aufgaben", parentId: "projekt", title: "Aufgaben", now: 1 });
  createPage(doc, { id: "notizen", parentId: "aufgaben", title: "Notizen", now: 1 });
  createPage(doc, { id: "termine", parentId: "projekt", title: "Termine", kind: "canvas", now: 1 });
  createPage(doc, { id: "alt", parentId: "projekt", title: "Alt", now: 1 });
  trashPage(doc, "alt", 2);
  createPage(doc, { id: "archiv", parentId: null, title: "Archiv", now: 1 });
  createPage(doc, {
    id: "tabelle",
    parentId: "archiv",
    title: "Tabelle",
    kind: "database",
    now: 1,
  });
  return doc;
}

const node = (doc: Y.Doc, id: string): TreeNode => {
  const found = findNode(buildTree(doc), id);
  if (!found) throw new Error(`no page ${id}`);
  return found;
};

const planOf = (doc: Y.Doc, id: string, withSubpages: boolean): DuplicatePlan => {
  const plan = planDuplicate(buildTree(doc), id, withSubpages);
  if (!plan) throw new Error(`cannot duplicate ${id}`);
  return plan;
};

const COPIES = new Map([
  ["projekt", "projekt-2"],
  ["aufgaben", "aufgaben-2"],
  ["notizen", "notizen-2"],
  ["termine", "termine-2"],
]);

describe("planning a duplicate (NAV-14)", () => {
  it("takes the page alone, or with its subpages in the tree, each before its own subpages", () => {
    const doc = sample();
    expect(planOf(doc, "projekt", false).pages.map(({ page }) => page.id)).toEqual(["projekt"]);
    const plan = planOf(doc, "projekt", true);
    // The page in the trash stays out.
    expect(plan.pages.map(({ page, parentId }) => [page.id, parentId])).toEqual([
      ["projekt", null],
      ["aufgaben", "projekt"],
      ["notizen", "aufgaben"],
      ["termine", "projekt"],
    ]);
    expect(planDuplicate(buildTree(doc), "alt", false)).toBeNull();
    expect(planDuplicate(buildTree(doc), "nirgends", false)).toBeNull();
  });

  it("offers subpages only where there are some, collections like any page", () => {
    const doc = sample();
    expect(canDuplicate(node(doc, "projekt"), true)).toBe(true);
    expect(canDuplicate(node(doc, "notizen"), false)).toBe(true);
    expect(canDuplicate(node(doc, "notizen"), true)).toBe(false);
    expect(canDuplicate(node(doc, "tabelle"), false)).toBe(true);
    expect(canDuplicate(node(doc, "tabelle"), true)).toBe(false);
    expect(planDuplicate(buildTree(doc), "notizen", true)).toBeNull();
    expect(planOf(doc, "archiv", true).pages.map(({ page }) => page.kind)).toEqual([
      "flow",
      "database",
    ]);
  });
});

describe("putting a duplicate into the tree (NAV-14)", () => {
  it("places the copy right after the page, its subpages in their order, as one step to undo", () => {
    const doc = sample();
    setIcon(doc, "aufgaben", "check", 1);
    const cover = { url: `attachment:${"ab".repeat(32)}`, y: 30 };
    setCover(doc, "projekt", cover, 1);
    setReadOnly(doc, "projekt", true);
    const undo = new Y.UndoManager(doc.getMap("pages"));
    const copyId = insertCopies(doc, planOf(doc, "projekt", true), COPIES, "Projekt (Kopie)", 5);
    expect(copyId).toBe("projekt-2");
    const copied = [["Aufgaben", ["Notizen"]], "Termine"];
    expect(titles(buildTree(doc))).toEqual([
      ["Projekt", copied],
      ["Projekt (Kopie)", copied],
      ["Archiv", ["Tabelle"]],
    ]);
    const pages = allPages(doc);
    expect(pages.get("aufgaben-2")?.icon).toBe("check");
    expect(pages.get("projekt-2")?.cover).toEqual(cover);
    expect(pages.get("aufgaben-2")?.cover).toBeNull();
    expect(pages.get("termine-2")?.kind).toBe("canvas");
    expect(pages.get("projekt-2")?.createdAt).toBe(5);
    // A copy is no favorite and starts unprotected (ED-40); the page in the trash did not come along.
    expect(pages.get("projekt-2")?.favoriteKey ?? null).toBeNull();
    expect(pages.get("projekt-2")?.readOnly).toBe(false);
    expect(pages.size).toBe(11);

    undo.undo();
    expect(titles(buildTree(doc))).toEqual([
      ["Projekt", copied],
      ["Archiv", ["Tabelle"]],
    ]);
  });

  it("gives the copies the tags of their originals, as part of the same step (D-144)", () => {
    const doc = sample();
    tagPageByName(doc, "projekt", "Wichtig", 1);
    tagPageByName(doc, "aufgaben", "Arbeit", 1);
    const undo = new Y.UndoManager([doc.getMap("pages"), assignedMap(doc)]);
    insertCopies(doc, planOf(doc, "projekt", true), COPIES, "Projekt (Kopie)", 5);
    const names = (id: string) =>
      (pageTagIds(doc).get(id) ?? []).map(
        (tagId) => tagDefs(doc).find((def) => def.id === tagId)?.name,
      );
    expect(names("projekt-2")).toEqual(["Wichtig"]);
    expect(names("aufgaben-2")).toEqual(["Arbeit"]);
    expect(names("projekt")).toEqual(["Wichtig"]);
    undo.undo();
    expect(pageTagIds(doc).has("projekt-2")).toBe(false);
    expect(names("projekt")).toEqual(["Wichtig"]);
  });

  it("makes the copy of an area an area beside it", () => {
    const doc = sample();
    setArea(doc, "archiv", { color: "blue", symbol: "briefcase" }, 1);
    insertCopies(doc, planOf(doc, "archiv", false), new Map([["archiv", "archiv-2"]]), "Kopie", 5);
    expect(titles(buildTree(doc))).toEqual([
      ["Projekt", [["Aufgaben", ["Notizen"]], "Termine"]],
      ["Archiv", ["Tabelle"]],
      "Kopie",
    ]);
    expect(allPages(doc).get("archiv-2")?.area).toEqual({ color: "blue", symbol: "briefcase" });
  });

  it("follows the page where it went meanwhile, and changes nothing once it is gone", () => {
    const doc = sample();
    const plan = planOf(doc, "aufgaben", true);
    movePage(doc, "aufgaben", "archiv", 0, 2);
    insertCopies(doc, plan, COPIES, "Aufgaben (Kopie)", 5);
    expect(titles(buildTree(doc))).toEqual([
      ["Projekt", ["Termine"]],
      ["Archiv", [["Aufgaben", ["Notizen"]], ["Aufgaben (Kopie)", ["Notizen"]], "Tabelle"]],
    ]);

    const later = sample();
    const gone = planOf(later, "projekt", true);
    trashPage(later, "projekt", 3);
    const before = allPages(later).size;
    expect(() => insertCopies(later, gone, COPIES, "Projekt (Kopie)", 5)).toThrow();
    expect(allPages(later).size).toBe(before);
  });
});

/** A page with one paragraph per entry: text, or a page link (`@id`), or a link (`[text](href)`). */
function pageDoc(blocks: [id: string, parts: (string | Y.XmlElement | Y.XmlText)[]][]): Y.Doc {
  const doc = new Y.Doc();
  const group = new Y.XmlElement("blockGroup");
  group.insert(
    0,
    blocks.map(([id, parts]) => {
      const container = new Y.XmlElement("blockContainer");
      container.setAttribute("id", id);
      const paragraph = new Y.XmlElement("paragraph");
      paragraph.insert(
        0,
        parts.map((part) => (typeof part === "string" ? new Y.XmlText(part) : part)),
      );
      container.insert(0, [paragraph]);
      return container;
    }),
  );
  doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group]);
  return doc;
}

function pageRef(pageId: string): Y.XmlElement {
  const ref = new Y.XmlElement("pageRef");
  ref.setAttribute("pageId", pageId);
  return ref;
}

function link(text: string, href: string): Y.XmlText {
  const run = new Y.XmlText();
  run.applyDelta([{ insert: text, attributes: { link: { href } } }]);
  return run;
}

const xml = (doc: Y.Doc) => doc.getXmlFragment(CONTENT_FRAGMENT).toString();
const hrefs = (doc: Y.Doc): string[] =>
  [...xml(doc).matchAll(/href="([^"]+)"/g)].map(
    (match) => match[1]?.replaceAll("&amp;", "&") ?? "",
  );
const firstBlockId = (doc: Y.Doc) => /id="([^"]+)"/.exec(xml(doc))?.[1];

/**
 * Documents in memory. `records`: the records the core copies of a collection (those not in the
 * trash); the copy of record `r` of the collection copied into `c` is `c/r`. A record without a
 * document among the sources has no blocks.
 */
function memoryStore(
  sources: Map<string, Y.Doc>,
  failOn?: string,
  records: Record<string, string[]> = {},
) {
  const made = new Map<string, Y.Doc>();
  const log: string[] = [];
  const store: CopyStore = {
    createDoc: async (kind) => {
      const id = `copy-${made.size + 1}`;
      made.set(id, new Y.Doc());
      log.push(`create ${kind}`);
      return id;
    },
    fill: async (sourceId, id, write) => {
      const source = sources.get(sourceId);
      const content = made.get(id);
      if (!source || !content || sourceId === failOn) throw new Error(`cannot copy ${sourceId}`);
      write(source, content);
      log.push(`fill ${sourceId}`);
    },
    copyRecords: async (sourceId, id) => {
      log.push(`records ${sourceId}`);
      return (records[sourceId] ?? []).map((recordId) => {
        made.set(`${id}/${recordId}`, new Y.Doc());
        return { sourceId: recordId, id: `${id}/${recordId}`, hasBlocks: sources.has(recordId) };
      });
    },
  };
  const docOf = (id: string | undefined): Y.Doc => {
    const found = made.get(id ?? "");
    if (!found) throw new Error(`no document ${id}`);
    return found;
  };
  return { store, made, log, docOf };
}

describe("copying the content of a duplicate (NAV-14)", () => {
  const sources = () =>
    new Map([
      [
        "projekt",
        pageDoc([
          ["p-1", ["Siehe ", pageRef("aufgaben"), " und ", pageRef("archiv")]],
          [
            "p-2",
            [
              link("Notiz", buildLink({ workspaceId: "w", pageId: "notizen", blockId: "n-1" })),
              link("Archiv", buildLink({ workspaceId: "w", pageId: "archiv", blockId: null })),
              link("Fremd", buildLink({ workspaceId: "anders", pageId: "notizen", blockId: null })),
              link("Web", "https://example.org/"),
            ],
          ],
        ]),
      ],
      ["aufgaben", pageDoc([["a-1", ["Zurück zu ", pageRef("projekt")]]])],
      ["notizen", pageDoc([["n-1", ["Gedanken"]]])],
      ["termine", canvasDoc()],
    ]);

  function canvasDoc(): Y.Doc {
    const doc = new Y.Doc();
    writeElement(doc, {
      id: "pfeil",
      version: 1,
      versionNonce: 1,
      isDeleted: false,
      index: "a0",
      link: buildLink({ workspaceId: "w", pageId: "aufgaben", blockId: null }),
    } as Parameters<typeof writeElement>[1]);
    return doc;
  }

  it("makes every document first, then copies each page, references pointing at the copies", async () => {
    const doc = sample();
    const { store, made, log } = memoryStore(sources());
    const ids = await copyContents(planOf(doc, "projekt", true), store, "w");
    expect(log).toEqual([
      "create flow",
      "create flow",
      "create flow",
      "create canvas",
      "fill projekt",
      "fill aufgaben",
      "fill notizen",
      "fill termine",
    ]);
    const copyOf = (id: string) => {
      const copy = made.get(ids.get(id) ?? "");
      if (!copy) throw new Error(`no copy of ${id}`);
      return copy;
    };

    // Page links into the copy point to the copies; the one to a page outside stays.
    expect(xml(copyOf("projekt"))).toContain(`pageId="${ids.get("aufgaben")}"`);
    expect(xml(copyOf("projekt"))).toContain('pageId="archiv"');
    expect(xml(copyOf("aufgaben"))).toContain(`pageId="${ids.get("projekt")}"`);
    // A link to a block of a page of the copy points to the copied block, though it came first.
    const [toNote, ...others] = hrefs(copyOf("projekt"));
    expect(parseLink(toNote ?? "")).toEqual({
      workspaceId: "w",
      pageId: ids.get("notizen"),
      blockId: firstBlockId(copyOf("notizen")),
    });
    expect(firstBlockId(copyOf("notizen"))).not.toBe("n-1");
    expect(others).toEqual([
      buildLink({ workspaceId: "w", pageId: "archiv", blockId: null }),
      buildLink({ workspaceId: "anders", pageId: "notizen", blockId: null }),
      "https://example.org/",
    ]);
    // A shape's link on a canvas too.
    const [arrow] = readElements(copyOf("termine")) as { link?: string }[];
    expect(parseLink(arrow?.link ?? "")?.pageId).toBe(ids.get("aufgaben"));
  });

  it("fails as a whole when a page cannot be copied", async () => {
    const doc = sample();
    const { store } = memoryStore(sources(), "notizen");
    await expect(copyContents(planOf(doc, "projekt", true), store, "w")).rejects.toThrow(
      "cannot copy notizen",
    );
  });
});

describe("duplicating a collection (NAV-14, D-133)", () => {
  /** Tabelle: a property, a board with records moved by hand ("r-alt" is in the trash), a default template. */
  function collection(): { doc: Y.Doc; board: string; done: string } {
    const doc = new Y.Doc();
    initCollection(doc);
    const done = addProperty(doc, "Erledigt", "checkbox");
    const board = createView(doc, "board", "Tafel");
    setManualPositions(doc, board, { "r-1": 2, "r-2": 1, "r-alt": 3 });
    setDefaultTemplate(doc, "t-1");
    return { doc, board, done };
  }

  it("copies the records first, then schema and views, then their blocks, links pointing at the copies", async () => {
    const tree = sample();
    const table = collection();
    const toPlan = buildLink({ workspaceId: "w", pageId: "r-1", blockId: "b-1" });
    const sources = new Map([
      ["archiv", pageDoc([["x-1", [link("Planen", toPlan)]]])],
      ["tabelle", table.doc],
      ["r-1", pageDoc([["b-1", ["Zurück zu ", pageRef("archiv")]]])],
      ["r-2", pageDoc([["b-2", ["Bauen"]]])],
      ["t-1", pageDoc([["b-3", ["Vorlage"]]])],
    ]);
    const { store, log, docOf } = memoryStore(sources, undefined, {
      tabelle: ["r-1", "r-leer", "r-2", "t-1"],
    });
    const ids = await copyContents(planOf(tree, "archiv", true), store, "w");
    // "r-leer" has no blocks: nothing to fill.
    expect(log).toEqual([
      "create flow",
      "create database",
      "records tabelle",
      "fill archiv",
      "fill tabelle",
      "fill r-1",
      "fill r-2",
      "fill t-1",
    ]);

    const copy = ids.get("tabelle");
    const copied = docOf(copy);
    expect(properties(copied).map(({ id, name }) => [id, name])).toEqual([
      [table.done, "Erledigt"],
    ]);
    expect(viewState(copied, table.board).manualOrder).toEqual({
      [`${copy}/r-1`]: 2,
      [`${copy}/r-2`]: 1,
    });
    expect(defaultTemplateId(copied)).toBe(`${copy}/t-1`);
    // Records are pages: a link to one (here to a block of it) points to its copy, and the page
    // link in the record to the copy of Archiv.
    const plan = docOf(`${copy}/r-1`);
    expect(hrefs(docOf(ids.get("archiv")))).toEqual([
      buildLink({ workspaceId: "w", pageId: `${copy}/r-1`, blockId: firstBlockId(plan) ?? null }),
    ]);
    expect(firstBlockId(plan)).not.toBe("b-1");
    expect(xml(plan)).toContain(`pageId="${ids.get("archiv")}"`);
    expect(xml(docOf(`${copy}/t-1`))).toContain("Vorlage");
  });

  it("fails as a whole when a record cannot be copied", async () => {
    const tree = sample();
    const sources = new Map([
      ["tabelle", collection().doc],
      ["r-1", pageDoc([["b-1", ["Planen"]]])],
    ]);
    const { store } = memoryStore(sources, "r-1", { tabelle: ["r-1"] });
    await expect(copyContents(planOf(tree, "tabelle", false), store, "w")).rejects.toThrow(
      "cannot copy r-1",
    );
  });
});
