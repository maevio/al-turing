import { expect, type Page, test } from "@playwright/test";

// The table of a collection (M7-4: DB-18, BH-BIG-07, BH-UR-01, BH-UR-03, BH-UR-05).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const scroller = (page: Page) => records(page).locator("xpath=..");
const cell = (page: Page, property: string, record: string) =>
  records(page).getByLabel(`${property} von „${record}“`, { exact: true });
const titles = (page: Page) =>
  records(page)
    .getByLabel("Titel des Datensatzes")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const header = (page: Page, name: string) =>
  records(page).getByRole("columnheader", { name, exact: true });

async function newCollection(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill(name);
  await field.press("Enter");
  await expect(view(page)).toBeVisible();
}

async function newRecord(page: Page, title: string) {
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).locator("input:focus");
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(records(page).locator(`input[value="${title}"]`)).toBeVisible();
}

async function bulkRecords(page: Page, count: number) {
  await page.evaluate((amount) => localStorage.setItem("fake.bulkRecords", String(amount)), count);
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  // The header row, the records and the row of calculations at the foot (DB-30).
  await expect(records(page)).toHaveAttribute("aria-rowcount", String(count + 2));
}

async function addProperty(page: Page, name: string, type: string) {
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  await schema(page).getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await schema(page).getByRole("button", { name: "Hinzufügen" }).click();
  await expect(header(page, name)).toBeVisible();
}

async function typeInto(page: Page, property: string, record: string, text: string) {
  const field = cell(page, property, record);
  await field.click();
  await field.fill(text);
  await field.press("Enter");
}

async function leaveAndReturn(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name }).click();
  await expect(view(page)).toBeVisible();
}

const undo = (page: Page) => page.keyboard.press("ControlOrMeta+z");
const redo = (page: Page) => page.keyboard.press("ControlOrMeta+Shift+z");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("BH-BIG-07 only the rows in sight exist, the others load while scrolling", async ({
  page,
}) => {
  await newCollection(page, "Groß");
  await bulkRecords(page, 5000);
  await expect.poll(async () => (await titles(page)).length).toBeGreaterThan(5);
  expect((await titles(page)).length).toBeLessThan(100);

  await scroller(page).evaluate((area) => {
    area.scrollTop = 38 * 3000;
  });
  await expect.poll(() => titles(page)).toContain("Eintrag 03000");
  expect((await titles(page)).length).toBeLessThan(100);
  await expect(records(page).locator('tr[aria-busy="true"]')).toHaveCount(0);

  await scroller(page).evaluate((area) => {
    area.scrollTop = area.scrollHeight;
  });
  await expect.poll(() => titles(page)).toContain("Eintrag 04999");
});

test("BH-BIG-07 what is being typed survives scrolling away", async ({ page }) => {
  await newCollection(page, "Groß");
  await addProperty(page, "Notiz", "Text");
  await bulkRecords(page, 2000);
  await scroller(page).evaluate((area) => {
    area.scrollTop = 0;
  });
  const field = cell(page, "Notiz", "Eintrag 00001");
  await field.click();
  await page.keyboard.type("noch nicht gespeichert");

  await scroller(page).evaluate((area) => {
    area.scrollTop = 38 * 1500;
  });
  await expect.poll(() => titles(page)).toContain("Eintrag 01500");
  // The row being edited stays, with what was typed, and saves when leaving the field.
  await expect(field).toHaveValue("noch nicht gespeichert");
  await page.keyboard.press("Enter");

  await scroller(page).evaluate((area) => {
    area.scrollTop = 0;
  });
  await expect(cell(page, "Notiz", "Eintrag 00001")).toHaveValue("noch nicht gespeichert");
  await leaveAndReturn(page, "Groß");
  await expect(cell(page, "Notiz", "Eintrag 00001")).toHaveValue("noch nicht gespeichert");
});

test("DB-18 a click on a header sorts, the order stays with the collection", async ({ page }) => {
  await newCollection(page, "Obst");
  await addProperty(page, "Preis", "Zahl");
  await newRecord(page, "Birne");
  await newRecord(page, "apfel");
  await newRecord(page, "Quitte");
  await typeInto(page, "Preis", "Birne", "2");
  await typeInto(page, "Preis", "apfel", "30");

  await header(page, "Titel").getByRole("button").click();
  await expect(header(page, "Titel")).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(() => titles(page)).toEqual(["apfel", "Birne", "Quitte"]);
  await header(page, "Titel").getByRole("button").click();
  await expect(header(page, "Titel")).toHaveAttribute("aria-sort", "descending");
  await expect.poll(() => titles(page)).toEqual(["Quitte", "Birne", "apfel"]);

  // Numbers, with the empty value at the end in both directions.
  await header(page, "Preis").getByRole("button").click();
  await expect(header(page, "Titel")).toHaveAttribute("aria-sort", "none");
  await expect.poll(() => titles(page)).toEqual(["Birne", "apfel", "Quitte"]);
  await header(page, "Preis").getByRole("button").click();
  await expect.poll(() => titles(page)).toEqual(["apfel", "Birne", "Quitte"]);

  await leaveAndReturn(page, "Obst");
  await expect(header(page, "Preis")).toHaveAttribute("aria-sort", "descending");
  await expect.poll(() => titles(page)).toEqual(["apfel", "Birne", "Quitte"]);

  // A third click: back to the order of creation.
  await header(page, "Preis").getByRole("button").click();
  await expect.poll(() => titles(page)).toEqual(["Birne", "apfel", "Quitte"]);
});

test("DB-18 columns change their width, the first column stays in sight", async ({ page }) => {
  await newCollection(page, "Breit");
  for (const name of ["Eins", "Zwei", "Drei", "Vier", "Fünf", "Sechs"]) {
    await addProperty(page, name, "Text");
  }
  await newRecord(page, "Erster");

  const width = async () => (await header(page, "Eins").boundingBox())?.width ?? 0;
  const before = await width();
  const handle = records(page).getByRole("separator", { name: "Breite der Spalte „Eins“" });
  const box = await handle.boundingBox();
  if (!box) throw new Error("no handle");
  await page.mouse.move(box.x + 2, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 82, box.y + 5, { steps: 4 });
  await page.mouse.up();
  await expect.poll(width).toBeCloseTo(before + 80, -1);

  // With the keyboard too.
  await handle.focus();
  await page.keyboard.press("ArrowLeft");
  await expect.poll(width).toBeCloseTo(before + 64, -1);

  await leaveAndReturn(page, "Breit");
  await expect.poll(width).toBeCloseTo(before + 64, -1);

  // Scrolled sideways, the title stays where it was and the other columns pass behind it.
  const title = records(page).getByLabel("Titel des Datensatzes").first();
  const left = (await title.boundingBox())?.x ?? 0;
  await scroller(page).evaluate((area) => {
    area.scrollLeft = 400;
  });
  await expect
    .poll(async () => (await cell(page, "Eins", "Erster").boundingBox())?.x ?? 0)
    .toBeLessThan(left);
  expect((await title.boundingBox())?.x).toBe(left);
});

test("BH-UR-01 values, titles, new records and the trash can be undone and redone", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await addProperty(page, "Preis", "Zahl");
  await newRecord(page, "Milch");

  await typeInto(page, "Notiz", "Milch", "Hafer");
  await typeInto(page, "Preis", "Milch", "2");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("2");

  // Step by step, newest first.
  await undo(page);
  await expect(cell(page, "Preis", "Milch")).toHaveValue("");
  await undo(page);
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("");
  await redo(page);
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("Hafer");
  await redo(page);
  await expect(cell(page, "Preis", "Milch")).toHaveValue("2");

  // A title.
  const title = records(page).getByLabel("Titel des Datensatzes").first();
  await title.fill("Hafermilch");
  await title.press("Enter");
  await expect(cell(page, "Notiz", "Hafermilch")).toHaveValue("Hafer");
  await undo(page);
  await expect.poll(() => titles(page)).toEqual(["Milch"]);

  // A new change ends what could be redone (BH-UR-05).
  await typeInto(page, "Preis", "Milch", "3");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("3");
  await redo(page);
  await expect.poll(() => titles(page)).toEqual(["Milch"]);

  // The trash, and a new record: never deleted, only put back.
  await records(page).getByRole("button", { name: "„Milch“ in den Papierkorb" }).click();
  await expect.poll(() => titles(page)).toEqual([]);
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).focus();
  await undo(page);
  await expect.poll(() => titles(page)).toEqual(["Milch"]);
  await newRecord(page, "Brot");
  // Undoing "typed the title" and "created" leaves the record in the collection's trash.
  await undo(page);
  await undo(page);
  await expect.poll(() => titles(page)).toEqual(["Milch"]);
  await expect(
    view(page).getByRole("button", { name: "Papierkorb der Sammlung (1)" }),
  ).toBeVisible();
  await redo(page);
  await expect.poll(async () => (await titles(page)).length).toBe(2);
});

test("BH-UR-03 undo also takes back the schema and the view, in the order things happened", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await newRecord(page, "Milch");
  await typeInto(page, "Notiz", "Milch", "Hafer");
  await header(page, "Titel").getByRole("button").click();
  await expect(header(page, "Titel")).toHaveAttribute("aria-sort", "ascending");

  await view(page).getByRole("button", { name: "Neuer Datensatz" }).focus();
  await undo(page);
  await expect(header(page, "Titel")).toHaveAttribute("aria-sort", "none");
  await undo(page);
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("");
  await redo(page);
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("Hafer");

  // A renamed property comes back with its old name, the value stays.
  const name = schema(page).getByRole("textbox", { name: "Name der Eigenschaft" });
  await name.fill("Bemerkung");
  await name.press("Enter");
  await expect(header(page, "Bemerkung")).toBeVisible();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).focus();
  await undo(page);
  await expect(header(page, "Notiz")).toBeVisible();
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("Hafer");
  await redo(page);
  await expect(header(page, "Bemerkung")).toBeVisible();

  // A change of type, too.
  await schema(page).getByLabel("Art von „Bemerkung“", { exact: true }).click();
  await page.getByRole("option", { name: "Zahl", exact: true }).click();
  await page.getByRole("button", { name: "Art ändern" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(records(page)).toContainText("Alter Wert: Hafer");
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).focus();
  await undo(page);
  await expect(cell(page, "Bemerkung", "Milch")).toHaveValue("Hafer");
});

test("BH-UR-04 undo brings the row of the change back into sight", async ({ page }) => {
  await newCollection(page, "Groß");
  await addProperty(page, "Notiz", "Text");
  await bulkRecords(page, 2000);
  await scroller(page).evaluate((area) => {
    area.scrollTop = 0;
  });
  await typeInto(page, "Notiz", "Eintrag 00002", "Wichtig");
  await expect(cell(page, "Notiz", "Eintrag 00002")).toHaveValue("Wichtig");
  await scroller(page).evaluate((area) => {
    area.scrollTop = 38 * 1500;
  });
  await expect.poll(() => titles(page)).toContain("Eintrag 01500");
  await expect(cell(page, "Notiz", "Eintrag 00002")).toHaveCount(0);

  await undo(page);
  await expect(cell(page, "Notiz", "Eintrag 00002")).toBeVisible();
  await expect(cell(page, "Notiz", "Eintrag 00002")).toHaveValue("");
});

test("BH-UR-03 while typing in a field, undo belongs to the field", async ({ page }) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await newRecord(page, "Milch");
  await typeInto(page, "Notiz", "Milch", "Hafer");
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("Hafer");

  const field = cell(page, "Notiz", "Milch");
  await field.click();
  await page.keyboard.press("End");
  await page.keyboard.type("milch");
  await expect(field).toHaveValue("Hafermilch");
  // First the typing goes; the saved value stays.
  await undo(page);
  await expect(field).toHaveValue("Hafer");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("Hafer");
  // Then, with nothing typed, undo takes back the saved change.
  await undo(page);
  await expect(field).toHaveValue("");
  await redo(page);
  await expect(field).toHaveValue("Hafer");
});

test("BH-UR-03 undo with the focus in a field does not bring an old text back later", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await newRecord(page, "Milch");
  await typeInto(page, "Notiz", "Milch", "Hafer");
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("Hafer");

  // Focus in the field, nothing typed: undo takes back the saved value, and leaving must not
  // write the old text again.
  const field = cell(page, "Notiz", "Milch");
  await field.click();
  await undo(page);
  await expect(field).toHaveValue("");
  await page.keyboard.press("Enter");
  await leaveAndReturn(page, "Einkauf");
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("");
});

test("a new record gets the focus wherever the order puts it", async ({ page }) => {
  await newCollection(page, "Einkauf");
  await newRecord(page, "Milch");
  await newRecord(page, "Brot");
  await header(page, "Erstellt").getByRole("button").click();
  await header(page, "Erstellt").getByRole("button").click();
  await expect(header(page, "Erstellt")).toHaveAttribute("aria-sort", "descending");
  await expect.poll(() => titles(page)).toEqual(["Brot", "Milch"]);

  // Newest first: it stands on top, not at the end.
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const first = records(page).getByLabel("Titel des Datensatzes").first();
  await expect(first).toBeFocused();
  await expect(first).toHaveValue("");
});

test("a half-typed date does not delete the stored one", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "WebKit's date field has no parts to leave half-filled here");
  await newCollection(page, "Termine");
  await addProperty(page, "Tag", "Datum");
  await newRecord(page, "Besuch");
  const day = cell(page, "Tag", "Besuch");
  await day.fill("2026-10-28");
  await day.blur();
  await expect(day).toHaveValue("2026-10-28");
  await leaveAndReturn(page, "Termine");

  await cell(page, "Tag", "Besuch").focus();
  await page.keyboard.press("Backspace");
  expect(
    await cell(page, "Tag", "Besuch").evaluate(
      (input) => (input as HTMLInputElement).validity.badInput,
    ),
  ).toBe(true);
  await page.keyboard.press("Tab");
  await leaveAndReturn(page, "Termine");
  await expect(cell(page, "Tag", "Besuch")).toHaveValue("2026-10-28");
});
