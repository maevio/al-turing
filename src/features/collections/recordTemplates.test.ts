// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  createDoc,
  createRecordTemplate,
  queryView,
  recordTemplates,
  setRecordValue,
  trashRecords,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { CONTENT_FRAGMENT } from "../../core/ydoc/pageFormat";
import { installFakeBackend, uninstallFakeBackend } from "../../test/fake-backend";
import { assignedMap } from "../markers/markers";
import {
  defaultTemplate,
  defaultTemplateId,
  makeRecord,
  saveRecordAsTemplate,
  setDefaultTemplate,
} from "./recordTemplates";
import { addProperty } from "./schema";

/** The records of a collection in use, oldest first, as a view without sorts lists them. */
const recordsOf = async (id: string) =>
  (await queryView(id, { sorts: [], filters: [], trashed: false }, 0, 500)).rows;

/** Writes one paragraph with a block id into a record document. */
function writeParagraph(doc: Y.Doc, blockId: string, text: string): void {
  doc.transact(() => {
    const group = new Y.XmlElement("blockGroup");
    const container = new Y.XmlElement("blockContainer");
    container.setAttribute("id", blockId);
    const paragraph = new Y.XmlElement("paragraph");
    paragraph.insert(0, [new Y.XmlText(text)]);
    container.insert(0, [paragraph]);
    group.insert(0, [container]);
    doc.getXmlFragment(CONTENT_FRAGMENT).insert(0, [group]);
  });
}

function paragraphs(doc: Y.Doc): { id: string; text: string }[] {
  const found: { id: string; text: string }[] = [];
  for (const group of doc.getXmlFragment(CONTENT_FRAGMENT).toArray()) {
    if (!(group instanceof Y.XmlElement)) continue;
    for (const container of group.toArray()) {
      if (!(container instanceof Y.XmlElement)) continue;
      const id = String(container.getAttribute("id"));
      const text = container.toArray()[0];
      found.push({ id, text: text instanceof Y.XmlElement ? text.toArray().join("") : "" });
    }
  }
  return found;
}

describe("record templates (TPL-02, D-109)", () => {
  beforeEach(() => installFakeBackend());
  afterEach(() => uninstallFakeBackend());

  async function setup() {
    const id = await createDoc("database");
    const doc = await documents.acquire(id);
    const note = addProperty(doc, "Notiz", "text");
    const template = await createRecordTemplate(id, "Bericht {{datum}}");
    await setRecordValue(template.id, note, { t: "text", v: "Schritte" });
    const blocks = await documents.acquire(template.id);
    writeParagraph(blocks, "b1", "Gemeldet am {{datum}}");
    assignedMap(blocks).set("b1", new Y.Map<number | null>([["todo", null]]));
    return { id, doc, note, template };
  }

  it("remembers the default template while it is one of the collection's", async () => {
    const { id, doc, template } = await setup();
    expect(defaultTemplateId(doc)).toBeNull();
    setDefaultTemplate(doc, template.id);
    expect(defaultTemplateId(doc)).toBe(template.id);
    expect(defaultTemplate(doc, await recordTemplates(id))?.id).toBe(template.id);

    // In the trash it no longer counts, but the choice is kept for when it comes back.
    await trashRecords([template.id], true);
    expect(defaultTemplate(doc, await recordTemplates(id))).toBeNull();
    await trashRecords([template.id], false);
    expect(defaultTemplate(doc, await recordTemplates(id))?.id).toBe(template.id);

    setDefaultTemplate(doc, null);
    expect(defaultTemplateId(doc)).toBeNull();
  });

  it("makes an empty record without a default and a filled copy with one", async () => {
    const { id, doc, note, template } = await setup();
    const empty = await makeRecord(id, doc, "de");
    expect(empty?.title).toBe("");
    expect(empty?.values[note]).toBeUndefined();

    setDefaultTemplate(doc, template.id);
    const today = new Date().toLocaleDateString("de-DE", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
    const copy = await makeRecord(id, doc, "de");
    expect(copy?.template).toBe(false);
    expect(copy?.title).toBe(`Bericht ${today}`);
    expect(copy?.values[note]).toEqual({ t: "text", v: "Schritte" });

    // The blocks came along with new ids and their markers; the template is unchanged.
    const blocks = await documents.acquire(copy?.id ?? "");
    const [copied] = paragraphs(blocks);
    expect(copied?.text).toBe(`Gemeldet am ${today}`);
    expect(copied?.id).not.toBe("b1");
    expect(
      assignedMap(blocks)
        .get(copied?.id ?? "")
        ?.get("todo"),
    ).toBeNull();
    expect(paragraphs(await documents.acquire(template.id))[0]?.text).toBe("Gemeldet am {{datum}}");
    expect((await recordsOf(id)).map((row) => row.id)).toEqual([empty?.id, copy?.id]);
  });

  it("saves a record as a new template that no view lists", async () => {
    const { id, doc, note } = await setup();
    const record = await makeRecord(id, doc, "de");
    if (!record) throw new Error("no record");
    await setRecordValue(record.id, note, { t: "text", v: "Nur unter Windows" });
    writeParagraph(await documents.acquire(record.id), "r1", "Version des Systems");

    const saved = await saveRecordAsTemplate({ ...record, title: "Windows-Fehler" });
    expect(saved.template).toBe(true);
    expect(saved.values[note]).toEqual({ t: "text", v: "Nur unter Windows" });
    expect((await recordTemplates(id)).map((row) => row.title)).toEqual([
      "Bericht {{datum}}",
      "Windows-Fehler",
    ]);
    expect((await recordsOf(id)).map((row) => row.id)).toEqual([record.id]);
    expect(paragraphs(await documents.acquire(saved.id))[0]?.text).toBe("Version des Systems");
  });
});
