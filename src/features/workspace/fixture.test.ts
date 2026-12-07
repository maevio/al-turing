// Contract between frontend and Rust core: this test builds a workspace document with the real
// tree code and stores it as a binary fixture that crates/notiz-core/tests/projection.rs reads.
// If the format changes, regenerate with UPDATE_FIXTURES=1 npx vitest run src/features/workspace/fixture.test.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createPage, initWorkspace, renamePage, setIcon, trashPage } from "./tree";

const FIXTURE = new URL(
  "../../../crates/notiz-core/tests/fixtures/workspace-v1.bin",
  import.meta.url,
);

function buildFixture(): Uint8Array {
  const doc = new Y.Doc();
  doc.clientID = 1; // deterministic bytes
  initWorkspace(doc, "Privat", 1_000);
  createPage(doc, { id: "p-projekte", parentId: null, title: "Projekte", now: 2_000 });
  createPage(doc, { id: "p-garten", parentId: "p-projekte", title: "Garten", now: 3_000 });
  createPage(doc, { id: "p-kuehl", parentId: null, title: "Kühlschrank-Liste", now: 4_000 });
  createPage(doc, { id: "p-alt", parentId: null, title: "Alt", now: 5_000 });
  renamePage(doc, "p-garten", "Gartenplanung", 6_000);
  setIcon(doc, "p-projekte", "folder", 7_000);
  trashPage(doc, "p-alt", 8_000);
  return Y.encodeStateAsUpdate(doc);
}

describe("workspace fixture for the Rust projection", () => {
  it("matches the committed fixture", () => {
    const bytes = buildFixture();
    if (process.env.UPDATE_FIXTURES === "1" || !existsSync(FIXTURE)) {
      writeFileSync(FIXTURE, bytes);
    }
    expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(bytes);
  });
});
