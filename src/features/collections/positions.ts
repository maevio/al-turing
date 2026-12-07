// Writing where records were moved by hand: into the collection document, and right away into the
// projection the view sorts by.
import type * as Y from "yjs";
import { syncSchema } from "./typeChange";
import { setManualPositions } from "./view";

export async function writePositions(
  doc: Y.Doc,
  collectionId: string,
  viewId: string,
  positions: Record<string, number | null>,
): Promise<void> {
  if (Object.keys(positions).length === 0) return;
  setManualPositions(doc, viewId, positions);
  await syncSchema(collectionId);
}

/** What a set of positions was before, to go back to. */
export function positionsBefore(
  positions: Record<string, number>,
  manual: Record<string, number>,
): Record<string, number | null> {
  return Object.fromEntries(Object.keys(positions).map((id) => [id, manual[id] ?? null]));
}
