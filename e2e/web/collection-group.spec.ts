import { expect, type Page, test } from "@playwright/test";

// Grouping a table (M34-3: DB-29, D-135): one group per option, folded groups only count, empty ones
// can be hidden. Each group asks the core on its own, with the questions the board already uses.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const cell = (page: Page, property: string, record: string) =>
  records(page).getByLabel(`${property} von „${record}“`, { exact: true });
const titles = (page: Page) =>
  records(page)
    .getByLabel("Titel des Datensatzes")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
/** The groups of the table, in their order, with how many records each holds. */
const groups = (page: Page) =>
  records(page)
    .locator("tr[data-group]")
    .evaluateAll((rows) =>
      rows.map((row) => {
        const name = row
          .querySelector("button[aria-expanded]")
          ?.getAttribute("aria-label")
          ?.match(/„(.+)“/)?.[1];
        return `${name} ${row.querySelector("[data-count]")?.textContent ?? ""}`;
      }),
    );
const grouping = (page: Page) => page.getByRole("group", { name: "Gruppierung" });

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

async function addProperty(page: Page, name: string, type: string) {
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  await schema(page).getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await schema(page).getByRole("button", { name: "Hinzufügen" }).click();
  await expect(records(page).getByRole("columnheader", { name, exact: true })).toBeVisible();
}

async function newRecord(page: Page, title: string) {
  const before = await records(page).getByLabel("Titel des Datensatzes").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz", exact: true }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(records(page).locator(`input[value="${title}"]`)).toBeVisible();
}

/** Chooses options in a cell, or creates them by typing their names. */
async function pick(page: Page, property: string, record: string, ...names: string[]) {
  for (const name of names) {
    await cell(page, property, record).first().click();
    await page.getByRole("textbox", { name: "Option suchen oder anlegen" }).fill(name);
    await page.getByRole("option").first().click();
    await page.keyboard.press("Escape");
    await expect(cell(page, property, record).first()).toContainText(name);
  }
}

async function groupBy(page: Page, property: string) {
  await view(page)
    .getByRole("button", { name: /^Gruppie/ })
    .click();
  await grouping(page).getByRole("combobox", { name: "Gruppieren nach" }).click();
  await grouping(page).getByRole("option", { name: property, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-29 a table groups by a status: folded groups only count, empty ones can be hidden", async ({
  page,
}) => {
  await newCollection(page, "Aufgaben");
  await addProperty(page, "Stand", "Status");
  for (const title of ["Eins", "Zwei", "Drei", "Vier"]) await newRecord(page, title);
  await pick(page, "Stand", "Eins", "Erledigt");
  await pick(page, "Stand", "Zwei", "Offen");
  await pick(page, "Stand", "Drei", "Offen");

  await groupBy(page, "Stand");
  await expect(view(page).getByRole("button", { name: "Gruppiert: Stand" })).toBeVisible();
  await expect
    .poll(() => groups(page))
    .toEqual(["Ohne Auswahl 1", "Offen 2", "In Arbeit 0", "Erledigt 1"]);
  await expect.poll(() => titles(page)).toEqual(["Vier", "Zwei", "Drei", "Eins"]);

  await grouping(page).getByLabel("Leere Gruppen ausblenden").check();
  await expect.poll(() => groups(page)).toEqual(["Ohne Auswahl 1", "Offen 2", "Erledigt 1"]);
  await page.keyboard.press("Escape");
  await expect(grouping(page)).toBeHidden();

  // Folded, a group keeps its count; the others stay as they are.
  await records(page).getByRole("button", { name: "Gruppe „Offen“ einklappen" }).click();
  await expect(
    records(page).getByRole("button", { name: "Gruppe „Offen“ aufklappen" }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => titles(page)).toEqual(["Vier", "Eins"]);
  await expect.poll(() => groups(page)).toEqual(["Ohne Auswahl 1", "Offen 2", "Erledigt 1"]);

  // A value changed in a cell moves the record to its group; "Ohne Auswahl" is empty then.
  await pick(page, "Stand", "Vier", "In Arbeit");
  await expect.poll(() => groups(page)).toEqual(["Offen 2", "In Arbeit 1", "Erledigt 1"]);

  // A new record in a group gets the group's value and its title field.
  await records(page).getByRole("button", { name: "Neuer Datensatz in „Erledigt“" }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").last();
  await expect(field).toBeFocused();
  await field.fill("Fünf");
  await field.press("Enter");
  await expect.poll(() => groups(page)).toEqual(["Offen 2", "In Arbeit 1", "Erledigt 2"]);
  await expect(cell(page, "Stand", "Fünf")).toContainText("Erledigt");

  // A new record in a folded group unfolds it.
  await records(page).getByRole("button", { name: "Neuer Datensatz in „Offen“" }).click();
  await expect(
    records(page).getByRole("button", { name: "Gruppe „Offen“ einklappen" }),
  ).toBeVisible();
  await expect.poll(() => groups(page)).toEqual(["Offen 3", "In Arbeit 1", "Erledigt 2"]);

  // The board of the same collection is not grouped by the table's settings.
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neues Board" }).click();
  await expect(view(page).getByRole("region", { name: "Board" })).toBeVisible();
  await expect(view(page).getByRole("button", { name: /^Gruppie/ })).toHaveCount(0);
});

test("DB-29 a checkbox and a multiple selection group too; without grouping, rows move by hand again", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Gekauft", "Checkbox");
  await addProperty(page, "Läden", "Mehrfachauswahl");
  for (const title of ["Milch", "Brot", "Käse"]) await newRecord(page, title);
  await cell(page, "Gekauft", "Brot").check();
  await pick(page, "Läden", "Milch", "Markt", "Hofladen");
  await pick(page, "Läden", "Käse", "Hofladen");

  await groupBy(page, "Gekauft");
  await page.keyboard.press("Escape");
  await expect.poll(() => groups(page)).toEqual(["Nicht angehakt 2", "Angehakt 1"]);
  await expect.poll(() => titles(page)).toEqual(["Milch", "Käse", "Brot"]);
  // Rows of a grouped table are not moved by hand.
  await records(page).getByLabel("Titel des Datensatzes").first().press("Alt+ArrowDown");
  await expect(view(page).getByText(/in einer gruppierten Tabelle/i)).toBeVisible();

  // A record with two options stands in both groups.
  await groupBy(page, "Läden");
  await page.keyboard.press("Escape");
  await expect.poll(() => groups(page)).toEqual(["Ohne Auswahl 1", "Markt 1", "Hofladen 2"]);
  await expect.poll(() => titles(page)).toEqual(["Brot", "Milch", "Milch", "Käse"]);

  await groupBy(page, "Nicht gruppieren");
  await page.keyboard.press("Escape");
  await expect(records(page).locator("tr[data-group]")).toHaveCount(0);
  await expect.poll(() => titles(page)).toEqual(["Milch", "Brot", "Käse"]);
  await expect(view(page).getByRole("button", { name: "Gruppieren", exact: true })).toBeVisible();
});
