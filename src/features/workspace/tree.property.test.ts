// DS-T12: random tree operations on two devices, partly offline, then full sync:
// both devices show the same tree, there is no cycle and no page is lost.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  allPages,
  buildTree,
  createPage,
  effectiveParents,
  initWorkspace,
  movePage,
  renamePage,
  restorePage,
  type TreeNode,
  trashedPages,
  trashPage,
} from "./tree";

type Operation =
  | { type: "create"; parent: number; index: number }
  | { type: "move"; page: number; parent: number; index: number }
  | { type: "trash"; page: number }
  | { type: "restore"; page: number }
  | { type: "rename"; page: number; title: string };

const operation: fc.Arbitrary<Operation> = fc.oneof(
  fc.record({ type: fc.constant("create" as const), parent: fc.nat(), index: fc.nat(5) }),
  fc.record({
    type: fc.constant("move" as const),
    page: fc.nat(),
    parent: fc.nat(),
    index: fc.nat(5),
  }),
  fc.record({ type: fc.constant("trash" as const), page: fc.nat() }),
  fc.record({ type: fc.constant("restore" as const), page: fc.nat() }),
  fc.record({
    type: fc.constant("rename" as const),
    page: fc.nat(),
    title: fc.string({ maxLength: 4 }),
  }),
);

const step = fc.record({
  device: fc.integer({ min: 0, max: 1 }),
  operation,
  syncAfter: fc.boolean(),
});

function pick<T>(items: T[], index: number): T | undefined {
  return items.length === 0 ? undefined : items[index % items.length];
}

function apply(doc: Y.Doc, device: number, op: Operation, counter: { value: number }, now: number) {
  const ids = [...allPages(doc).keys()].sort();
  // Parent choice: index 0 means "top level".
  const parentOf = (index: number) =>
    index % (ids.length + 1) === 0 ? null : (pick(ids, index - 1) ?? null);
  try {
    switch (op.type) {
      case "create":
        createPage(doc, {
          id: `d${device}-${counter.value++}`,
          parentId: parentOf(op.parent),
          index: op.index,
          now,
        });
        break;
      case "move": {
        const page = pick(ids, op.page);
        if (page) movePage(doc, page, parentOf(op.parent), op.index, now);
        break;
      }
      case "trash": {
        const page = pick(ids, op.page);
        if (page) trashPage(doc, page, now);
        break;
      }
      case "restore": {
        const page = pick(trashedPages(doc), op.page);
        if (page) restorePage(doc, page.id, now);
        break;
      }
      case "rename": {
        const page = pick(ids, op.page);
        if (page) renamePage(doc, page, op.title, now);
        break;
      }
    }
  } catch {
    // Refused operations (e.g. moving into a subpage) are fine; the UI never offers them.
  }
}

function sync(a: Y.Doc, b: Y.Doc) {
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b, Y.encodeStateVector(a)));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)));
}

function visibleIds(nodes: TreeNode[], seen: Set<string>): void {
  for (const node of nodes) {
    expect(seen.has(node.page.id), "page appears twice (cycle)").toBe(false);
    seen.add(node.page.id);
    visibleIds(node.children, seen);
  }
}

describe("DS-T12 tree merge", () => {
  it("two devices converge without cycles or lost pages", () => {
    fc.assert(
      fc.property(fc.array(step, { minLength: 1, maxLength: 40 }), (steps) => {
        const base = new Y.Doc();
        initWorkspace(base, "W", 0);
        const devices = [new Y.Doc(), new Y.Doc()] as const;
        for (const device of devices) Y.applyUpdate(device, Y.encodeStateAsUpdate(base));
        const counter = { value: 0 };
        steps.forEach((current, time) => {
          apply(
            current.device === 0 ? devices[0] : devices[1],
            current.device,
            current.operation,
            counter,
            time + 1,
          );
          if (current.syncAfter) sync(devices[0], devices[1]);
        });
        sync(devices[0], devices[1]);

        const [one, two] = devices;
        expect(buildTree(one)).toEqual(buildTree(two));

        // Every page is either visible or hidden by a trashed page on its way up.
        const pages = allPages(one);
        const parents = effectiveParents(pages);
        const visible = new Set<string>();
        visibleIds(buildTree(one), visible);
        for (const page of pages.values()) {
          if (visible.has(page.id)) continue;
          let hiddenByTrash = false;
          for (
            let current: string | null = page.id;
            current !== null;
            current = parents.get(current) ?? null
          ) {
            if (pages.get(current)?.trashedAt !== null) hiddenByTrash = true;
          }
          expect(hiddenByTrash, `page ${page.id} is neither visible nor in the trash`).toBe(true);
        }
      }),
      { numRuns: 200 },
    );
  });
});
