// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { appendUpdate, appInfo, createDoc, loadDoc } from "../core/ipc";
import { FAKE_CORE_VERSION, installFakeBackend, uninstallFakeBackend } from "./fake-backend";

describe("fake backend", () => {
  afterEach(() => uninstallFakeBackend());

  it("answers app_info like the Rust command", async () => {
    installFakeBackend();
    await expect(appInfo()).resolves.toEqual({
      coreVersion: FAKE_CORE_VERSION,
      startedAtMs: expect.any(Number),
    });
  });

  it("stores binary updates and loads the merged document", async () => {
    installFakeBackend();
    const docId = await createDoc("page");
    const doc = new Y.Doc();
    doc.on("update", (update: Uint8Array) => {
      void appendUpdate(docId, update);
    });
    doc.getText("t").insert(0, "Hallo");
    doc.getText("t").insert(5, " Welt");
    await Promise.resolve();

    const loaded = new Y.Doc();
    Y.applyUpdate(loaded, await loadDoc(docId));
    expect(loaded.getText("t").toString()).toBe("Hallo Welt");
  });

  it("rejects updates for unknown documents", async () => {
    installFakeBackend();
    await expect(appendUpdate("missing", new Uint8Array([0, 0]))).rejects.toMatchObject({
      kind: "other",
    });
  });
});
