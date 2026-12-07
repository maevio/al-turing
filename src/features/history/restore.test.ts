// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { createDoc, createVersion, listVersions, loadDoc, loadVersion } from "../../core/ipc";
import { CONTENT_FRAGMENT, documents } from "../../core/ydoc";
import { installFakeBackend, uninstallFakeBackend } from "../../test/fake-backend";
import { replaceContent, restoreVersion, versionContent } from "./restore";

function paragraph(text: string, bold = false): Y.XmlElement {
  const element = new Y.XmlElement("paragraph");
  element.setAttribute("id", `b-${text}`);
  const content = new Y.XmlText();
  content.insert(0, text, bold ? { bold: true } : {});
  element.insert(0, [content]);
  return element;
}

const textOf = (doc: Y.Doc) => doc.getXmlFragment(CONTENT_FRAGMENT).toString();

describe("restoring a version", () => {
  afterEach(() => uninstallFakeBackend());

  it("puts back the old content exactly, as a new change", () => {
    const doc = new Y.Doc();
    doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [paragraph("Erster Stand", true)]);
    const version = Y.encodeStateAsUpdate(doc);
    const old = textOf(doc);
    doc.getXmlFragment(CONTENT_FRAGMENT).insert(1, [paragraph("Zweiter Stand")]);

    const changes: Uint8Array[] = [];
    doc.on("update", (update: Uint8Array) => changes.push(update));
    replaceContent(doc, versionContent(version));
    expect(textOf(doc)).toBe(old);
    expect(old).toContain("<bold>Erster Stand</bold>");
    expect(old).toContain('id="b-Erster Stand"');
    expect(changes).toHaveLength(1);
  });

  it("DS-T17 keeps the state before as a version 'before restore'", async () => {
    installFakeBackend();
    const pageId = await createDoc("page");
    const doc = await documents.acquire(pageId);
    const fragment = doc.getXmlFragment(CONTENT_FRAGMENT);
    fragment.insert(0, [paragraph("Erster Stand")]);
    await documents.flush(pageId);
    const first = await createVersion(pageId, "named", "Anfang");
    // Not saved yet when the restore starts: the version "before restore" must still have it.
    fragment.insert(1, [paragraph("Zweiter Stand")]);

    await restoreVersion(pageId, doc, first.id);
    await documents.flush(pageId);

    expect(textOf(doc)).not.toContain("Zweiter Stand");
    const versions = await listVersions(pageId);
    expect(versions.map((version) => version.kind)).toEqual(["pre-restore", "named"]);
    const before = new Y.Doc();
    Y.applyUpdate(before, await loadVersion(pageId, versions[0]?.id ?? -1));
    expect(textOf(before)).toContain("Zweiter Stand");
    // The restore is stored: loading the page again shows the old content.
    const reloaded = new Y.Doc();
    Y.applyUpdate(reloaded, await loadDoc(pageId));
    expect(textOf(reloaded)).toBe(textOf(doc));
    await documents.release(pageId);
  });
});
