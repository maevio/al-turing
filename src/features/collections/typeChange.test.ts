// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createDoc,
  createRecords,
  listVersions,
  queryView,
  setRecordValue,
  typeChangePreview,
} from "../../core/ipc";
import { documents } from "../../core/ydoc";
import { installFakeBackend, uninstallFakeBackend } from "../../test/fake-backend";
import { addProperty, properties } from "./schema";
import { applyTypeChange } from "./typeChange";

/** The records of a collection in use, oldest first, as a view without sorts lists them. */
const recordsOf = async (id: string) =>
  (await queryView(id, { sorts: [], filters: [], trashed: false }, 0, 500)).rows;

describe("changing a property's type (DB-33, DS-05)", () => {
  beforeEach(() => installFakeBackend());
  afterEach(() => uninstallFakeBackend());

  async function setup() {
    const id = await createDoc("database");
    const doc = await documents.acquire(id);
    const property = addProperty(doc, "Preis", "text");
    const [good, bad] = await createRecords(id, ["Gut", "Schlecht"]);
    await setRecordValue(good?.id ?? "", property, { t: "text", v: "12,5" });
    await setRecordValue(bad?.id ?? "", property, { t: "text", v: "zwölf" });
    return { id, doc, property };
  }

  it("stores a version first and keeps what cannot be converted", async () => {
    const { id, doc, property } = await setup();
    await documents.flush(id);
    expect(await typeChangePreview(id, property, "number")).toMatchObject({
      values: 2,
      notConvertible: 1,
      examples: ["zwölf"],
    });

    await applyTypeChange(doc, id, property, "number", [], "Vor Artwechsel");
    expect((await listVersions(id)).map((version) => version.label)).toEqual(["Vor Artwechsel"]);
    expect(properties(doc)[0]?.type).toBe("number");
    const after = await recordsOf(id);
    expect(after.map((row) => row.values[property])).toEqual([
      { t: "number", v: 12.5 },
      { t: "raw", text: "zwölf" },
    ]);

    // Changing back: every value as it was.
    await applyTypeChange(doc, id, property, "text", [], "Zurück");
    const back = await recordsOf(id);
    expect(back.map((row) => row.values[property])).toEqual([
      { t: "text", v: "12,5" },
      { t: "text", v: "zwölf" },
    ]);
    await documents.release(id);
  });

  it("changes nothing if the version cannot be stored", async () => {
    const { id, doc, property } = await setup();
    // The fake refuses a named version without a name; the real core can fail in its own ways.
    await expect(applyTypeChange(doc, id, property, "number", [], " ")).rejects.toBeTruthy();
    expect(properties(doc)[0]?.type).toBe("text");
    expect(await listVersions(id)).toEqual([]);
    await documents.release(id);
  });

  it("turns texts into options in the same step", async () => {
    const { id, doc, property } = await setup();
    await documents.flush(id);
    const preview = await typeChangePreview(id, property, "select");
    expect(preview.newOptions).toEqual(["12,5", "zwölf"]);
    expect(preview.notConvertible).toBe(0);
    const names = preview.newOptions.map((name) => ({ name }));
    await applyTypeChange(doc, id, property, "select", names, "Vor Artwechsel");
    const [first] = properties(doc)[0]?.options ?? [];
    const rows = await recordsOf(id);
    expect(rows[0]?.values[property]).toEqual({ t: "select", v: first?.id });
    await documents.release(id);
  });
});
