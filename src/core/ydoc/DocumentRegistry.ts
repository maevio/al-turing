// Loads and unloads Yjs documents (ARCHITECTURE §4.2). Every local change of an open document is
// handed to its write queue; changes applied while loading are not sent back.
import * as Y from "yjs";
import { appendUpdate, loadDoc } from "../ipc";
import { DocumentQueue, type QueueOptions, type Send } from "../persistence/DocumentQueue";
import { SaveStatusStore } from "../persistence/saveStatus";

/** Origin used when applying stored state; such updates must not be persisted again. */
export const LOAD_ORIGIN = Symbol("load");

interface OpenDocument {
  doc: Y.Doc;
  queue: DocumentQueue;
  users: number;
}

export interface RegistryOptions extends Omit<QueueOptions, "onState"> {
  send?: Send;
  load?: (docId: string) => Promise<Uint8Array>;
}

export class DocumentRegistry {
  readonly status = new SaveStatusStore();
  private readonly open = new Map<string, Promise<OpenDocument>>();

  constructor(private readonly options: RegistryOptions = {}) {}

  /** Opens (or shares) a document; call release() once per acquire(). */
  async acquire(docId: string): Promise<Y.Doc> {
    let entry = this.open.get(docId);
    if (!entry) {
      entry = this.load(docId);
      this.open.set(docId, entry);
      entry.catch(() => this.open.delete(docId));
    }
    const opened = await entry;
    opened.users++;
    return opened.doc;
  }

  /** Releases a document; the last release flushes pending writes before unloading. */
  async release(docId: string): Promise<void> {
    const entry = this.open.get(docId);
    if (!entry) return;
    const opened = await entry;
    opened.users--;
    if (opened.users > 0) return;
    await opened.queue.flush();
    if (opened.users > 0) return; // acquired again while flushing
    this.open.delete(docId);
    this.status.remove(docId);
    opened.doc.destroy();
  }

  /** All loaded documents, e.g. to save them to a rescue file when storing fails (BH-SAVE-05). */
  async openDocuments(): Promise<{ docId: string; doc: Y.Doc }[]> {
    const settled = await Promise.allSettled(
      [...this.open.entries()].map(async ([docId, entry]) => ({ docId, doc: (await entry).doc })),
    );
    return settled.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  }

  /** Waits until the document has written all its changes (e.g. before a version of it is stored). */
  async flush(docId: string): Promise<void> {
    const entry = this.open.get(docId);
    if (entry) await (await entry).queue.flush();
  }

  /** Applies what the core stored meanwhile (e.g. an import) to an open document. */
  async refresh(docId: string): Promise<void> {
    const entry = this.open.get(docId);
    if (!entry) return;
    const opened = await entry;
    const state = await (this.options.load ?? loadDoc)(docId);
    // A merge: changes made here in the meantime stay; nothing loaded is written back.
    Y.applyUpdate(opened.doc, state, LOAD_ORIGIN);
  }

  /** Applies what the core holds to every open document (another program changed it). */
  async refreshAll(): Promise<void> {
    await Promise.all([...this.open.keys()].map((docId) => this.refresh(docId)));
  }

  /**
   * Sends the full state of every open document once more. After the database file was replaced,
   * saves acknowledged shortly before may have gone into the old file; the core merges, so
   * nothing is doubled, and everything shown here is stored again.
   */
  async resendAll(): Promise<void> {
    const settled = await Promise.allSettled(this.open.values());
    for (const result of settled) {
      if (result.status === "fulfilled") {
        result.value.queue.enqueue(Y.encodeStateAsUpdate(result.value.doc));
      }
    }
    await this.flushAll();
  }

  /** Waits until every open document has written all its changes (e.g. before closing, M2-7). */
  async flushAll(): Promise<void> {
    const entries = await Promise.all(this.open.values());
    await Promise.all(entries.map((entry) => entry.queue.flush()));
  }

  private async load(docId: string): Promise<OpenDocument> {
    const state = await (this.options.load ?? loadDoc)(docId);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state, LOAD_ORIGIN);
    const queue = new DocumentQueue(docId, this.options.send ?? appendUpdate, {
      ...this.options,
      onState: (saveState) => this.status.set(docId, saveState),
    });
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin !== LOAD_ORIGIN) queue.enqueue(update);
    });
    return { doc, queue, users: 0 };
  }
}
