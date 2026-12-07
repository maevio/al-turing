// Rescue file (BH-SAVE-05): when storing fails, every open page can be saved to a file the user
// chooses – readable Markdown, and per document its complete state for a later restore.
import { BlockNoteEditor } from "@blocknote/core";
import { yDocToBlocks } from "@blocknote/core/yjs";
import * as Y from "yjs";
import { CONTENT_FRAGMENT, schema } from "./schema";

export interface RescueDocument {
  docId: string;
  title: string;
  doc: Y.Doc;
}

export interface RescueTexts {
  heading: string;
  created: string;
  hint: string;
}

/** Marks the machine-readable part of each section (a Yjs update, base64). */
export const RECOVERY_MARKER = "blattwerk-recovery v1";

function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

export function rescueMarkdown(documents: RescueDocument[], texts: RescueTexts): string {
  const editor = BlockNoteEditor.create({ schema });
  const parts = [`# ${texts.heading}`, texts.created, texts.hint];
  for (const { docId, title, doc } of documents) {
    // The page tree has no page content, only its state.
    const blocks = doc.share.has(CONTENT_FRAGMENT)
      ? yDocToBlocks(editor, doc, CONTENT_FRAGMENT)
      : [];
    parts.push(`## ${title}`);
    if (blocks.length > 0) parts.push(editor.blocksToMarkdownLossy(blocks).trim());
    const state = base64(Y.encodeStateAsUpdate(doc));
    parts.push(`<!-- ${RECOVERY_MARKER} doc=${docId} state=${state} -->`);
  }
  return `${parts.join("\n\n")}\n`;
}
