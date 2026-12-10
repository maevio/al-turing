// Read-only pages (ED-40, D-144). The editor's own read-only mode stops typing, pasting and dropping,
// hides the block handle and switches off the controls inside blocks – without rebuilding the editor,
// which would end its undo history. Whatever would still change the blocks by itself while a page is
// protected (an action on the page, a control drawn before the protection came) is held back here.
// What arrives through the page's document still shows: a version brought back, another device.
import { type BlockNoteEditor, createExtension } from "@blocknote/core";
import { ReadOnlyExtension } from "@blocknote/core/extensions";
import { Plugin, type Transaction } from "prosemirror-state";
import { useSyncExternalStore } from "react";
import { ySyncPluginKey } from "y-prosemirror";

/** What the protection needs of an editor, whatever blocks it has. */
type LockableEditor = Pick<BlockNoteEditor, "getExtension">;

/** The editor's reason to be read-only for a protected page; other reasons may stand beside it. */
const PAGE_LOCK = "page-protection";

interface ReadOnlyState {
  isEditable: boolean;
  enabledSet: Set<string>;
}

const editableIn = (state: ReadOnlyState) => state.isEditable && state.enabledSet.size === 0;

/** True if a change may reach a protected page: only what comes from its document does. */
export function passesLock(tr: Transaction): boolean {
  return !tr.docChanged || tr.getMeta(ySyncPluginKey) !== undefined;
}

export const PageLockExtension = createExtension(({ editor }) => ({
  key: "pageLock",
  prosemirrorPlugins: [
    new Plugin({
      filterTransaction: (tr) =>
        !editor.getExtension(ReadOnlyExtension)?.store.state.enabledSet.has(PAGE_LOCK) ||
        passesLock(tr),
    }),
  ],
}));

/** Protects the blocks of a page, or lets them be changed again. */
export function setPageLock(editor: LockableEditor, locked: boolean): void {
  editor.getExtension(ReadOnlyExtension)?.setReadOnly(locked, PAGE_LOCK);
}

const noStore = () => () => {};

/**
 * Whether the blocks can be changed right now. The controls inside a block go by this rather than by
 * the editor's flag alone: switching the protection does not draw the blocks again, this does.
 */
export function useEditable(editor: LockableEditor): boolean {
  const store = editor.getExtension(ReadOnlyExtension)?.store;
  return useSyncExternalStore(store?.subscribe ?? noStore, () =>
    store ? editableIn(store.state) : true,
  );
}

/** The same for a block drawn without React: `use` hears it now and after every change. */
export function watchEditable(
  editor: LockableEditor,
  use: (editable: boolean) => void,
): () => void {
  const store = editor.getExtension(ReadOnlyExtension)?.store;
  if (!store) {
    use(true);
    return () => {};
  }
  use(editableIn(store.state));
  return store.subscribe(() => use(editableIn(store.state)));
}
