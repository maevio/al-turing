// Where a page lands when it is dropped on a row of the visible tree (NAV-12, BH-DND).
import type { Row } from "./flatten";

/** Part of the row under the pointer: upper quarter, middle or lower quarter. */
export type DropZone = "before" | "inside" | "after";

export interface DropTarget {
  parentId: string | null;
  /** Position among the new siblings, counted without the dragged page. */
  index: number;
}

export function zoneFor(offsetY: number, rowHeight: number): DropZone {
  if (offsetY < rowHeight * 0.25) return "before";
  if (offsetY > rowHeight * 0.75) return "after";
  return "inside";
}

/** True if `candidateId` is `draggedId` or lies below it in the visible rows. */
function isSelfOrBelow(rows: Row[], draggedId: string, candidateId: string | null): boolean {
  const parentOf = new Map(rows.map((row) => [row.node.page.id, row.parentId]));
  for (let current = candidateId; current !== null; current = parentOf.get(current) ?? null) {
    if (current === draggedId) return true;
  }
  return false;
}

function siblingIds(rows: Row[], parentId: string | null, excludeId: string): string[] {
  if (parentId === null) {
    return rows
      .filter((row) => row.parentId === null && row.node.page.id !== excludeId)
      .map((row) => row.node.page.id);
  }
  const parent = rows.find((row) => row.node.page.id === parentId);
  return (parent?.node.children ?? [])
    .map((child) => child.page.id)
    .filter((id) => id !== excludeId);
}

/** Target for dropping `draggedId` on `rows[overIndex]` in `zone`; null if not allowed. */
export function dropTarget(
  rows: Row[],
  draggedId: string,
  overIndex: number,
  zone: DropZone,
): DropTarget | null {
  const over = rows[overIndex];
  if (!over) return null;
  const overId = over.node.page.id;
  if (overId === draggedId) return null;

  let parentId: string | null;
  let index: number;
  if (zone === "inside") {
    parentId = overId;
    index = siblingIds(rows, overId, draggedId).length;
  } else if (zone === "after" && over.expanded) {
    // Below an open page means: first child of that page.
    parentId = overId;
    index = 0;
  } else {
    parentId = over.parentId;
    const siblings = siblingIds(rows, parentId, draggedId);
    const position = siblings.indexOf(overId);
    index = zone === "before" ? position : position + 1;
  }
  if (isSelfOrBelow(rows, draggedId, parentId)) return null;
  return { parentId, index };
}
