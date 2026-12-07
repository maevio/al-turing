// Restoring a version (OFF-03, D-21, DS-T17): the state before is stored as a version "before
// restore" first, then the old content is written as a new change. History is never rewritten, so
// this works the same once devices sync, and the restore itself can be undone by restoring again.
import * as Y from "yjs";
import { createVersion, loadVersion } from "../../core/ipc";
import { CONTENT_FRAGMENT, documents } from "../../core/ydoc";

/** How long to wait for pending changes before giving up (a failing disk keeps them pending). */
const SAVE_TIMEOUT_MS = 10_000;

type Content = (Y.XmlElement | Y.XmlText)[];

/**
 * Copies of a version's content, ready to insert: they keep every attribute and formatting (block
 * ids, marks, links, images). Page content has no hooks; should a version have one, it cannot be
 * restored rather than restored in part.
 */
export function versionContent(versionState: Uint8Array): Content {
  const version = new Y.Doc();
  Y.applyUpdate(version, versionState);
  const copies = version
    .getXmlFragment(CONTENT_FRAGMENT)
    .toArray()
    .map((node) => {
      if (node instanceof Y.XmlHook) {
        throw new Error("the version contains content that cannot be copied");
      }
      return node.clone();
    });
  version.destroy();
  return copies;
}

/** Replaces the page content, as one change of the page document. */
export function replaceContent(doc: Y.Doc, content: Content): void {
  const target = doc.getXmlFragment(CONTENT_FRAGMENT);
  doc.transact(() => {
    target.delete(0, target.length);
    target.insert(0, content);
  });
}

function savedWithin(pageId: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("pending changes could not be saved")), ms);
    documents.flush(pageId).then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Names the current state of an open page as a version, including what was just typed. */
export async function saveNamedVersion(pageId: string, name: string): Promise<void> {
  await savedWithin(pageId, SAVE_TIMEOUT_MS);
  await createVersion(pageId, "named", name);
}

/** Stores the state of an open page as a version "before restore", including what was just typed. */
export async function keepStateBeforeRestore(pageId: string): Promise<void> {
  await savedWithin(pageId, SAVE_TIMEOUT_MS);
  await createVersion(pageId, "pre-restore");
}

/** How a version of a kind of page comes back: reads it first, then writes it into the document. */
export type PrepareRestore = (versionState: Uint8Array) => (doc: Y.Doc) => void;

export const restoringBlocks: PrepareRestore = (versionState) => {
  const content = versionContent(versionState);
  return (doc) => replaceContent(doc, content);
};

/** Restores a version of an open page; nothing changes if the state before cannot be kept. */
export async function restoreVersion(
  pageId: string,
  doc: Y.Doc,
  versionId: number,
  prepare: PrepareRestore = restoringBlocks,
): Promise<void> {
  const write = prepare(await loadVersion(pageId, versionId));
  await keepStateBeforeRestore(pageId);
  write(doc);
}
