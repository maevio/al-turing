// Content buttons (TPL-06, D-111): a block with a label that puts the content of a block template
// below itself when clicked. The editor does not know templates (they build on the editor, not the
// other way round): the app hands it a function that copies a template's content, placeholders
// filled, into a fresh document.
import { createContext } from "react";
import type * as Y from "yjs";

/**
 * A copy of the content of the block template `templateId`, made just now: new block ids, filled
 * placeholders, the markers of its blocks. Null when the template is gone, in the trash or a canvas.
 */
export type TemplateContent = (templateId: string) => Promise<Y.Doc | null>;

export const TemplateContentContext = createContext<TemplateContent | null>(null);

/** What a click on a content button did. */
export type InsertResult = "inserted" | "missing" | "empty";

// Buttons just made from the insert menu open their settings once. The editor may show the new
// block before or after the menu marks it, so a button watches for its mark from the start.
const fresh = new Set<string>();
const watchers = new Set<() => void>();

export function markFresh(blockId: string): void {
  fresh.add(blockId);
  for (const watcher of watchers) watcher();
}

/** Calls `onFresh` once if the button `blockId` was (or is about to be) made from the insert menu. */
export function watchFresh(blockId: string, onFresh: () => void): () => void {
  const check = () => {
    if (fresh.delete(blockId)) onFresh();
  };
  watchers.add(check);
  check();
  return () => {
    watchers.delete(check);
  };
}
