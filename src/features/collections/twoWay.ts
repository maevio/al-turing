// Two-way relations (DB-15, D-145): a relation shows in its target collection too, as a property
// there that lists the records linking to each record. The link itself stays in the owning record.
import type * as Y from "yjs";
import { refreshCollection } from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { useI18n } from "../../i18n/I18nProvider";
import { useWorkspace } from "../workspace/WorkspaceProvider";
import {
  addReverseRelation,
  initCollection,
  type Property,
  properties,
  RELATION,
  setPropertyConfig,
} from "./schema";
import { syncSchema } from "./typeChange";

/** The reverse properties in `doc` that show the relation `ownerId` of `collectionId`. */
export const reversesOf = (doc: Y.Doc, collectionId: string, ownerId: string): Property[] =>
  properties(doc).filter(
    (property) =>
      property.type === RELATION &&
      property.config.reverseOf === ownerId &&
      property.config.target === collectionId,
  );

/**
 * The name a reverse property gets unless another is typed: the title of the owning collection, or
 * for a relation within one collection the relation's own name, marked as its reverse side.
 */
export function useReverseName(collectionId: string, target: string | null, ownerName: string) {
  const { t } = useI18n();
  const { pages } = useWorkspace();
  if (target === collectionId) return t("collection.relationReverseDefault", { name: ownerName });
  return pages.get(collectionId)?.title || t("sidebar.untitled");
}

/**
 * Adds the reverse property `name` for the relation `ownerId` of the collection in `doc`. The
 * reverse comes first: until the owning property names it, the relation simply stays one-way.
 */
export async function showInTarget(
  doc: Y.Doc,
  collectionId: string,
  ownerId: string,
  name: string,
): Promise<void> {
  const target = properties(doc).find((property) => property.id === ownerId)?.config.target;
  if (!target) throw new Error(`property ${ownerId} links no collection`);
  if (target === collectionId) {
    doc.transact(() => {
      const reverseId = addReverseRelation(doc, name, collectionId, ownerId);
      setPropertyConfig(doc, ownerId, "reverse", reverseId);
    });
    await syncSchema(collectionId);
    return;
  }
  const other = await documents.acquire(target);
  let reverseId: string;
  try {
    initCollection(other);
    reverseId = addReverseRelation(other, name, collectionId, ownerId);
    await documents.flush(target);
  } finally {
    await documents.release(target);
  }
  await refreshCollection(target);
  setPropertyConfig(doc, ownerId, "reverse", reverseId);
  await syncSchema(collectionId);
}
