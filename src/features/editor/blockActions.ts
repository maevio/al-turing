// Block actions of the block handle (ED-28). They leave the focus alone: moving it into the editor
// while the menu closes leaves the handle stuck on the old block (Chromium). Undo still works,
// because the editor routes Cmd/Ctrl+Z from the handle and its menu to itself (historyKeys.ts).
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;
type Block = typeof schema.Block;
type PartialBlock = typeof schema.PartialBlock;

/** A copy of the block and its children without ids, so the editor gives every copy fresh ids. */
export function copyWithoutIds(block: Block): PartialBlock {
  return {
    type: block.type,
    props: block.props,
    content: block.content,
    children: block.children.map(copyWithoutIds),
  } as PartialBlock;
}

/**
 * The blocks an action from the handle applies to: the whole selection if the handle's block is
 * part of it (BH-DND-05 applies the same rule to dragging), otherwise just that block.
 */
export function targetBlocks(editor: Editor, block: Block): Block[] {
  const selected = editor.getSelection()?.blocks;
  return selected?.some((candidate) => candidate.id === block.id) ? selected : [block];
}

/** Inserts copies right after the last target block in one undo step and returns the new ids. */
export function duplicateBlocks(editor: Editor, block: Block): string[] {
  const blocks = targetBlocks(editor, block);
  const last = blocks[blocks.length - 1] ?? block;
  return editor.transact(() =>
    editor.insertBlocks(blocks.map(copyWithoutIds), last, "after").map((inserted) => inserted.id),
  );
}

export function deleteBlocks(editor: Editor, block: Block): void {
  editor.removeBlocks(targetBlocks(editor, block));
}

/** Changes the type of the target blocks; text, formatting and children stay (ED-29). */
export function turnInto(
  editor: Editor,
  block: Block,
  type: string,
  props: Record<string, boolean | number | string> | undefined,
): void {
  const blocks = targetBlocks(editor, block);
  editor.transact(() => {
    for (const target of blocks) editor.updateBlock(target, { type, props } as PartialBlock);
  });
}
