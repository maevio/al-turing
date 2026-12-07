// Actions of the open page that menus rendered by the editor library (block handle) can trigger.
import { createContext } from "react";
import type { InsertResult } from "./contentButton";
import type { schema } from "./schema";

export interface EditorActions {
  splitPageAt: (block: typeof schema.Block) => void;
  /** Opens the marker menu for a block (M14-6). */
  openMarkers: (block: typeof schema.Block) => void;
  /** Copies a deep link to the block (NAV-23); null in a text container on a canvas. */
  copyBlockLink: ((block: typeof schema.Block) => void) | null;
  /** Puts the content of a block template below a content button (TPL-06); null without templates. */
  insertTemplate: ((blockId: string, templateId: string) => Promise<InsertResult>) | null;
  /** Opens a link of the text after asking, in the system browser (ED-22). */
  openLink: (url: string) => void;
}

export const EditorActionsContext = createContext<EditorActions | null>(null);
