import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { SaveResult } from "../ipc";
import { DocumentRegistry } from "./DocumentRegistry";

function storage() {
  const docs = new Map<string, Uint8Array[]>();
  return {
    docs,
    send: async (docId: string, update: Uint8Array): Promise<SaveResult> => {
      docs.set(docId, [...(docs.get(docId) ?? []), update]);
      return { status: "saved", lastSeq: 1 };
    },
    load: async (docId: string) => Y.mergeUpdates(docs.get(docId) ?? []),
  };
}

describe("DocumentRegistry", () => {
  it("loads, persists local edits and reloads them", async () => {
    const store = storage();
    const registry = new DocumentRegistry(store);
    const doc = await registry.acquire("d");
    doc.getText("t").insert(0, "Notiz");
    await registry.release("d");

    const again = await new DocumentRegistry(store).acquire("d");
    expect(again.getText("t").toString()).toBe("Notiz");
  });

  it("does not send loaded state back", async () => {
    const store = storage();
    const seed = new Y.Doc();
    seed.getText("t").insert(0, "alt");
    store.docs.set("d", [Y.encodeStateAsUpdate(seed)]);
    const registry = new DocumentRegistry(store);
    await registry.acquire("d");
    await registry.flushAll();
    expect(store.docs.get("d")).toHaveLength(1);
  });

  it("refresh merges what the core stored meanwhile, without writing it back", async () => {
    const store = storage();
    const registry = new DocumentRegistry(store);
    const doc = await registry.acquire("d");
    doc.getMap("pages").set("mine", "bleibt");
    await registry.flushAll();
    // Stored behind the frontend's back, as an import does.
    const elsewhere = new Y.Doc();
    Y.applyUpdate(elsewhere, Y.mergeUpdates(store.docs.get("d") ?? []));
    elsewhere.getMap("pages").set("imported", "neu");
    store.docs.set("d", [Y.encodeStateAsUpdate(elsewhere)]);

    await registry.refresh("d");
    expect(doc.getMap("pages").toJSON()).toEqual({ mine: "bleibt", imported: "neu" });
    await registry.flushAll();
    expect(store.docs.get("d")).toHaveLength(1);
  });

  it("resendAll stores the full state again; merging it changes nothing", async () => {
    const store = storage();
    const registry = new DocumentRegistry(store);
    const doc = await registry.acquire("d");
    doc.getText("t").insert(0, "alles");
    await registry.flushAll();
    // The core lost the last save (it went into a replaced file).
    store.docs.set("d", []);
    await registry.resendAll();
    const stored = new Y.Doc();
    Y.applyUpdate(stored, Y.mergeUpdates(store.docs.get("d") ?? []));
    expect(stored.getText("t").toString()).toBe("alles");
    await registry.refreshAll();
    expect(doc.getText("t").toString()).toBe("alles");
  });

  it("shares one document between users and unloads after the last release", async () => {
    const registry = new DocumentRegistry(storage());
    const first = await registry.acquire("d");
    const second = await registry.acquire("d");
    expect(first).toBe(second);
    await registry.release("d");
    first.getText("t").insert(0, "still open");
    await registry.release("d");
    const reopened = await registry.acquire("d");
    expect(reopened).not.toBe(first);
    expect(reopened.getText("t").toString()).toBe("still open");
  });
});
