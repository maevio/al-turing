// Changing a property's type (DB-33, BH-SAVE-08; docs/DATABASES.md §7): the steps without any UI.
import type * as Y from "yjs";
import { createVersion, refreshCollection } from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { changePropertyType, type NewOption, type PropertyType } from "./schema";

/** The schema the core converts by is the one saved and projected (the indexer may still wait). */
export async function syncSchema(collectionId: string): Promise<void> {
  await documents.flush(collectionId);
  await refreshCollection(collectionId);
}

/**
 * Stores a version first: if that fails, nothing has changed. Values in the records are not
 * rewritten, so changing back brings them back.
 */
export async function applyTypeChange(
  doc: Y.Doc,
  collectionId: string,
  propertyId: string,
  newType: PropertyType,
  newOptions: NewOption[],
  versionLabel: string,
): Promise<void> {
  await documents.flush(collectionId);
  await createVersion(collectionId, "named", versionLabel);
  changePropertyType(doc, propertyId, newType, newOptions);
  await syncSchema(collectionId);
}
