import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  allPages,
  buildTree,
  createPage,
  createTemplate,
  dailySetup,
  initWorkspace,
  setDailySetup,
  trashPage,
} from "../workspace/tree";
import { dailyTemplate, dayKey, findDailyNote, journalPage } from "./dailyNote";

function workspace(): Y.Doc {
  const doc = new Y.Doc();
  initWorkspace(doc, "Privat", 1);
  return doc;
}

/** Ids of the pages shown in the tree, as the workspace provides them. */
function visible(doc: Y.Doc): Set<string> {
  const ids = new Set<string>();
  const walk = (nodes: ReturnType<typeof buildTree>) => {
    for (const node of nodes) {
      ids.add(node.page.id);
      walk(node.children);
    }
  };
  walk(buildTree(doc));
  return ids;
}

describe("daily notes (TPL-05)", () => {
  it("keys a day in local time", () => {
    expect(dayKey(new Date(2026, 10, 15, 23, 59))).toBe("2026-11-15");
    expect(dayKey(new Date(2027, 0, 3, 0, 0))).toBe("2027-01-03");
  });

  it("finds the day's note in the tree; of two, the smaller id on every device", () => {
    const doc = workspace();
    createPage(doc, { id: "j", parentId: null, title: "Journal", now: 1 });
    createPage(doc, { id: "n2", parentId: "j", title: "B", dailyNote: "2026-11-15", now: 2 });
    createPage(doc, { id: "n1", parentId: "j", title: "A", dailyNote: "2026-11-15", now: 3 });
    createPage(doc, { id: "old", parentId: "j", title: "C", dailyNote: "2026-11-14", now: 4 });
    // Not a day: never written as one.
    createPage(doc, { id: "x", parentId: null, title: "X", dailyNote: "morgen", now: 5 });
    expect(allPages(doc).get("x")?.dailyNote).toBeNull();

    const pages = () => allPages(doc).values();
    expect(findDailyNote(pages(), visible(doc), "2026-11-15")?.id).toBe("n1");
    expect(findDailyNote(pages(), visible(doc), "2026-11-14")?.id).toBe("old");
    expect(findDailyNote(pages(), visible(doc), "2026-11-16")).toBeNull();
    // In the trash, also through its parent, it does not count.
    trashPage(doc, "n1", 6);
    expect(findDailyNote(pages(), visible(doc), "2026-11-15")?.id).toBe("n2");
    trashPage(doc, "j", 7);
    expect(findDailyNote(pages(), visible(doc), "2026-11-15")).toBeNull();
  });

  it("remembers journal and template while they exist", () => {
    const doc = workspace();
    expect(dailySetup(doc)).toEqual({ journalPage: null, dailyTemplate: null });
    createPage(doc, { id: "j", parentId: null, title: "Journal", now: 1 });
    createTemplate(doc, { id: "t", title: "Tag", icon: null, kind: "flow", now: 2 });
    setDailySetup(doc, { journalPage: "j" });
    setDailySetup(doc, { dailyTemplate: "t" });
    const setup = dailySetup(doc);
    expect(setup).toEqual({ journalPage: "j", dailyTemplate: "t" });
    const templates = () => [...allPages(doc).values()].filter((page) => page.template);
    expect(journalPage(setup, visible(doc))).toBe("j");
    expect(dailyTemplate(setup, templates())?.id).toBe("t");

    trashPage(doc, "j", 3);
    expect(journalPage(setup, visible(doc))).toBeNull();
    setDailySetup(doc, { dailyTemplate: null });
    expect(dailySetup(doc)).toEqual({ journalPage: "j", dailyTemplate: null });
    expect(dailyTemplate(dailySetup(doc), templates())).toBeNull();
  });
});
