// Imported documents become blocks the way a paste does (docs/IMPORT.md, D-119): the editor's own
// HTML and Markdown import reads what the converters in features/import/documents wrote, so
// headings, lists, tables and pictures turn out exactly as if they had been typed or pasted. Into
// the open page at the cursor, or – for a file with several notes – into new pages whose content is
// stored before they appear in the tree.
import { BlockNoteEditor } from "@blocknote/core";
import { blocksToYXmlFragment } from "@blocknote/core/yjs";
import { useEffect, useState } from "react";
import type * as Y from "yjs";
import type { ImportedPart } from "../import/documents/readDocument";
import { CONTENT_FRAGMENT, schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;
type PartialBlock = typeof schema.PartialBlock;
type Block = typeof schema.Block;

let headless: Editor | null = null;

/** An editor that is never shown, for reading HTML into blocks of pages that are not open. */
function headlessEditor(): Editor {
  headless ??= BlockNoteEditor.create({ schema }) as Editor;
  return headless;
}

/** The blocks of an imported part, with its files attached at the end. */
export function partBlocks(part: ImportedPart, editor: Editor = headlessEditor()): PartialBlock[] {
  const blocks: PartialBlock[] =
    part.content.kind === "html"
      ? editor.tryParseHTMLToBlocks(part.content.html)
      : withoutLocalPictures(editor.tryParseMarkdownToBlocks(part.content.text));
  const files: PartialBlock[] = part.files.map((file) => ({
    type: "file",
    props: { url: file.address, name: file.name },
  }));
  return [...blocks, ...files];
}

/**
 * A single Markdown file comes without its folder, so pictures beside it cannot be found: their
 * path stays as text instead of a picture that never shows. Web pictures stay (never loaded,
 * BH-CP-18).
 */
function withoutLocalPictures(blocks: PartialBlock[]): PartialBlock[] {
  return blocks.map((block) => {
    const children = block.children && withoutLocalPictures(block.children);
    if (block.type !== "image") return { ...block, children };
    const url = block.props?.url ?? "";
    if (/^https?:/i.test(url)) return { ...block, children };
    return { type: "paragraph", content: url, children };
  });
}

/** Fills a new page's content document with a part (for `createPage({ fill })`). */
export function fillWithPart(part: ImportedPart): (content: Y.Doc) => void {
  const blocks = partBlocks(part);
  // The conversion completes partial blocks (ids, default props) like inserting does.
  return (content) =>
    blocksToYXmlFragment(
      headlessEditor(),
      blocks as Block[],
      content.getXmlFragment(CONTENT_FRAGMENT),
    );
}

/**
 * Puts imported blocks at the cursor of an open page: in place of the empty line the cursor is in,
 * otherwise after the block. One step for undo.
 */
export function insertImported(editor: Editor, blocks: PartialBlock[], at?: string): void {
  if (blocks.length === 0) return;
  const reference = (at ? editor.getBlock(at) : undefined) ?? editor.getTextCursorPosition().block;
  const empty =
    reference.type === "paragraph" &&
    Array.isArray(reference.content) &&
    reference.content.length === 0;
  if (empty) editor.replaceBlocks([reference], blocks);
  else editor.insertBlocks(blocks, reference, "after");
}

/**
 * Puts what was read into the open page: one part at the cursor; several parts (the notes of a note
 * export) as subpages, with a list of links to them at the cursor. A subpage gets the tags of its
 * part (D-144); a part taken into the open page keeps them as a line above its text, since the page
 * has tags of its own.
 */
export async function placeImport(
  editor: Editor,
  parts: ImportedPart[],
  at: string | undefined,
  createSubpage: (title: string, fill: (content: Y.Doc) => void, tags: string[]) => Promise<string>,
  tagsLine: (tags: string) => string,
): Promise<void> {
  const [only] = parts;
  if (parts.length === 1 && only) {
    const blocks = partBlocks(only, editor);
    if (only.tags && only.tags.length > 0) {
      const line = tagsLine(only.tags.join(", "));
      blocks.unshift({
        type: "paragraph",
        content: [{ type: "text", text: line, styles: { italic: true } }],
      });
    }
    insertImported(editor, blocks, at);
    return;
  }
  const links: PartialBlock[] = [];
  for (const part of parts) {
    const id = await createSubpage(part.title, fillWithPart(part), part.tags ?? []);
    links.push({ type: "bulletListItem", content: [{ type: "pageRef", props: { pageId: id } }] });
  }
  insertImported(editor, links, at);
}

/** Whether the page holds nothing but one empty line (a new page). */
function isEmpty(editor: Editor): boolean {
  // The ProseMirror document, not `editor.document`: no conversion of a large page on each change.
  const group = editor.prosemirrorState.doc.firstChild;
  if (group?.childCount !== 1) return false;
  const container = group.firstChild;
  const content = container?.firstChild;
  return (
    container?.childCount === 1 && content?.type.name === "paragraph" && content.content.size === 0
  );
}

/** Follows whether the page is empty, e.g. to offer an import on a new page. */
export function useIsEmpty(editor: Editor): boolean {
  const [empty, setEmpty] = useState(() => isEmpty(editor));
  useEffect(() => {
    setEmpty(isEmpty(editor));
    return editor.onChange(() => setEmpty(isEmpty(editor)));
  }, [editor]);
  return empty;
}
