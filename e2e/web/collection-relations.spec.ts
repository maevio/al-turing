import { expect, type Page, test } from "@playwright/test";

// Relations between records (M41-3 to M41-5: DB-15, D-145): a relation links records of a
// collection chosen when it is added. The cell shows them as chips that open them, cards show them
// too, and filters ask whether and whom a record links. A two-way relation shows in its target too,
// and the links can be changed from either side; a duplicate keeps its links. How the core stores,
// orders and hides links is tested in crates/notiz-core/tests/record_relations.rs (DS-T71).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const shown = (page: Page) => view(page).getByRole("list", { name: "Datensätze" });
const filterPanel = (page: Page) => page.getByRole("group", { name: "Filter", exact: true });
const search = (page: Page) => page.getByRole("textbox", { name: "Datensatz suchen" });
const pickerName = (record: string, property: string) => `${property} von „${record}“`;
/** The button that opens the picker of a cell. */
const picker = (page: Page, record: string, property = "Leute") =>
  records(page).getByRole("button", { name: pickerName(record, property), exact: true });
/** The titles of the chips in a record's cell, in their order. */
const chips = (page: Page, record: string, property = "Leute") =>
  records(page)
    .getByRole("cell")
    .filter({ has: page.getByRole("button", { name: pickerName(record, property), exact: true }) })
    .getByRole("button", { name: /^Verknüpften Datensatz „.*“ öffnen$/ })
    .evaluateAll((buttons) => buttons.map((button) => button.textContent?.trim() ?? ""));
const titles = (page: Page) =>
  records(page)
    .getByLabel("Titel des Datensatzes")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));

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
  const before = await records(page).getByLabel("Titel des Datensatzes").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(records(page).locator(`input[value="${title}"]`)).toBeVisible();
}

/**
 * Adds a relation (by default "Leute") to the records of a collection; with `reverse` it shows in
 * the target too, under that name ("" keeps the name offered).
 */
async function addRelation(
  page: Page,
  target: string,
  options: { name?: string; reverse?: string } = {},
) {
  const name = options.name ?? "Leute";
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  const add = schema(page).getByRole("button", { name: "Hinzufügen" });
  const type = schema(page).getByLabel("Art", { exact: true });
  // After a relation, the next new property is offered as one again.
  if ((await type.inputValue()) !== "Beziehung") {
    await type.click();
    await page.getByRole("option", { name: "Beziehung", exact: true }).click();
    // Without a collection to link to, there is nothing to add yet.
    await expect(add).toBeDisabled();
  }
  await schema(page).getByLabel("Verknüpfte Sammlung", { exact: true }).click();
  await page.getByRole("option", { name: target, exact: true }).click();
  if (options.reverse !== undefined) {
    await schema(page)
      .getByRole("checkbox", { name: /^Auch in „.*“ anzeigen$/ })
      .check();
    if (options.reverse) {
      await schema(page).getByRole("textbox", { name: "Name dort" }).fill(options.reverse);
    }
  }
  await add.click();
  await expect(records(page).getByRole("columnheader", { name, exact: true })).toBeVisible();
}

async function pageAction(page: Page, title: string, action: string) {
  await tree(page).getByRole("treeitem", { name: title, exact: true }).hover();
  await page.getByRole("button", { name: `Aktionen für „${title}“` }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function openPage(page: Page, title: string) {
  await tree(page).getByRole("treeitem", { name: title, exact: true }).click();
  await expect(view(page).getByRole("textbox", { name: "Seitentitel" })).toHaveValue(title);
}

/** Links or unlinks a record in a cell through its picker, optionally searching for it first. */
async function toggle(page: Page, record: string, title: string, typed = "", property = "Leute") {
  await picker(page, record, property).click();
  await expect(search(page)).toBeFocused();
  if (typed) await search(page).fill(typed);
  await page.getByRole("option", { name: title }).click();
  await page.keyboard.press("Escape");
  await expect(search(page)).toBeHidden();
}

async function prepare(page: Page) {
  await newCollection(page, "Personen");
  for (const title of ["Anna", "Ben", "Carla"]) await newRecord(page, title);
  await newCollection(page, "Projekte");
  await addRelation(page, "Personen");
  await newRecord(page, "Umzug");
  await newRecord(page, "Garten");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-15 a relation links records of another collection in the order they were linked", async ({
  page,
}) => {
  await prepare(page);
  // The relation keeps its type and says what it links to.
  await expect(schema(page).getByLabel("Art von „Leute“", { exact: true })).toBeDisabled();
  await expect(schema(page)).toContainText("Verknüpft Datensätze aus „Personen“");
  // A column of linked records gives no order.
  await expect(
    records(page).getByRole("columnheader", { name: "Leute", exact: true }).getByRole("button"),
  ).toBeDisabled();

  // The picker lists the records of the linked collection by title.
  await picker(page, "Umzug").click();
  await expect(page.getByRole("option")).toHaveText(["Anna", "Ben", "Carla"]);
  await page.keyboard.press("Escape");
  await toggle(page, "Umzug", "Ben");
  await toggle(page, "Umzug", "Anna");
  await expect.poll(() => chips(page, "Umzug")).toEqual(["Ben", "Anna"]);
  // Searching narrows the list by title, without regard to case.
  await toggle(page, "Umzug", "Carla", "CAR");
  await expect.poll(() => chips(page, "Umzug")).toEqual(["Ben", "Anna", "Carla"]);

  // Linked records come first in the picker, ready to be taken out again.
  await picker(page, "Umzug").click();
  await expect(page.getByRole("option", { selected: true })).toHaveText(["Ben", "Anna", "Carla"]);
  await page.getByRole("option", { name: "Ben" }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => chips(page, "Umzug")).toEqual(["Anna", "Carla"]);

  // Cards show the linked records as well.
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neue Galerie" }).click();
  const card = shown(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: "„Umzug“ öffnen", exact: true }) });
  await expect(card).toContainText("Anna");
  await expect(card).toContainText("Carla");
  await view(page).getByRole("tab", { name: "Tabelle" }).click();

  // A chip opens its record as a page.
  await records(page)
    .getByRole("button", { name: "Verknüpften Datensatz „Carla“ öffnen", exact: true })
    .click();
  const head = page.getByRole("region", { name: "Datensatz" });
  await expect(head.getByLabel("Titel des Datensatzes")).toHaveValue("Carla");
});

test("DB-15 filters ask whether and whom a record links", async ({ page }) => {
  await prepare(page);
  await newRecord(page, "Keller");
  await toggle(page, "Umzug", "Anna");
  await toggle(page, "Garten", "Ben");

  await view(page)
    .getByRole("button", { name: /^Filter \(/ })
    .click();
  await filterPanel(page).getByRole("button", { name: "Filter hinzufügen" }).click();
  await filterPanel(page).locator('input[aria-label="Eigenschaft des Filters"]').click();
  await filterPanel(page).getByRole("option", { name: "Leute", exact: true }).click();
  // On linked records, the conditions are about their titles and whether there are any.
  await filterPanel(page).locator('input[aria-label="Bedingung"]').click();
  await expect(filterPanel(page).getByRole("option")).toHaveText([
    "enthält",
    "enthält nicht",
    "ist leer",
    "ist nicht leer",
  ]);
  await filterPanel(page).getByRole("option", { name: "enthält", exact: true }).click();
  const value = filterPanel(page).getByLabel("Wert des Filters");
  await value.fill("ann");
  await value.press("Tab");
  await expect.poll(() => titles(page)).toEqual(["Umzug"]);

  await filterPanel(page).locator('input[aria-label="Bedingung"]').click();
  await filterPanel(page).getByRole("option", { name: "ist leer", exact: true }).click();
  await expect.poll(() => titles(page)).toEqual(["Keller"]);
});

test("DB-15 a two-way relation shows in its target and is changed from either side", async ({
  page,
}) => {
  await prepare(page);
  await toggle(page, "Umzug", "Anna");
  // An existing relation can show in its target later; the name offered is this collection's.
  await schema(page).getByRole("button", { name: "Auch dort anzeigen" }).click();
  await expect(page.getByRole("textbox", { name: "Name dort" })).toHaveAttribute(
    "placeholder",
    "Projekte",
  );
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(schema(page)).toContainText("Auch in „Personen“ sichtbar, als „Projekte“");
  await expect(schema(page).getByRole("button", { name: "Auch dort anzeigen" })).toHaveCount(0);

  // The other side lists who links each record, without storing anything of its own.
  await openPage(page, "Personen");
  await expect(schema(page)).toContainText(
    "Gegenrichtung: zeigt die Datensätze aus „Projekte“, die hierher verknüpfen",
  );
  await expect.poll(() => chips(page, "Anna", "Projekte")).toEqual(["Umzug"]);
  await expect.poll(() => chips(page, "Ben", "Projekte")).toEqual([]);
  // Linking and unlinking there changes the records that own the links.
  await toggle(page, "Ben", "Garten", "", "Projekte");
  await toggle(page, "Anna", "Umzug", "", "Projekte");
  await expect.poll(() => chips(page, "Ben", "Projekte")).toEqual(["Garten"]);
  await expect.poll(() => chips(page, "Anna", "Projekte")).toEqual([]);

  await openPage(page, "Projekte");
  await expect.poll(() => chips(page, "Garten")).toEqual(["Ben"]);
  await expect.poll(() => chips(page, "Umzug")).toEqual([]);
});

test("DB-15 a relation within one collection can show its other side there too", async ({
  page,
}) => {
  await newCollection(page, "Personen");
  for (const title of ["Anna", "Ben"]) await newRecord(page, title);
  await addRelation(page, "Personen (diese Sammlung)", { name: "Chef", reverse: "Team" });
  await expect(
    records(page).getByRole("columnheader", { name: "Team", exact: true }),
  ).toBeVisible();
  await expect(schema(page)).toContainText("Auch in „Personen“ sichtbar, als „Team“");

  await toggle(page, "Anna", "Ben", "", "Chef");
  await expect.poll(() => chips(page, "Ben", "Team")).toEqual(["Anna"]);
  await toggle(page, "Ben", "Anna", "", "Team");
  await expect.poll(() => chips(page, "Anna", "Chef")).toEqual([]);
  await expect.poll(() => chips(page, "Ben", "Team")).toEqual([]);
});

test("DB-15 a duplicate links the copies of its own records and the same records elsewhere", async ({
  page,
}) => {
  await prepare(page);
  await addRelation(page, "Projekte (diese Sammlung)", { name: "Vorher" });
  await schema(page).getByRole("button", { name: "Auch dort anzeigen" }).first().click();
  await page.getByRole("button", { name: "Anlegen" }).click();
  await expect(schema(page)).toContainText("Auch in „Personen“ sichtbar, als „Projekte“");
  await toggle(page, "Umzug", "Anna");
  await toggle(page, "Garten", "Umzug", "", "Vorher");

  await pageAction(page, "Projekte", "Duplizieren");
  await expect(view(page).getByRole("textbox", { name: "Seitentitel" })).toHaveValue(
    "Projekte (Kopie)",
  );
  await expect.poll(() => chips(page, "Umzug")).toEqual(["Anna"]);
  await expect.poll(() => chips(page, "Garten", "Vorher")).toEqual(["Umzug"]);
  // Within the duplicate the link points to the copy: renamed there, the chip follows.
  await expect.poll(() => titles(page)).toEqual(["Umzug", "Garten"]);
  const copied = records(page).getByLabel("Titel des Datensatzes").first();
  await copied.fill("Umzug 2");
  await copied.press("Enter");
  await expect.poll(() => chips(page, "Garten", "Vorher")).toEqual(["Umzug 2"]);
  // The duplicate shows in no other collection: its relation to the persons is one-way.
  await expect(schema(page)).not.toContainText("Auch in „Personen“ sichtbar");
  await expect(schema(page).getByRole("button", { name: "Auch dort anzeigen" })).toHaveCount(2);

  await openPage(page, "Projekte");
  await expect.poll(() => chips(page, "Garten", "Vorher")).toEqual(["Umzug"]);
  await openPage(page, "Personen");
  await expect.poll(() => chips(page, "Anna", "Projekte")).toEqual(["Umzug"]);
});
