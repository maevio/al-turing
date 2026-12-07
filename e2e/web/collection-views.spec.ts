import { expect, type Page, test } from "@playwright/test";

// Views of a collection (M7-6: DB-25, DB-26, DB-28, CONCEPTS 3.6).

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
const headers = (page: Page) =>
  records(page)
    .getByRole("columnheader")
    .evaluateAll((cells) => cells.map((one) => one.getAttribute("aria-label") ?? ""));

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
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(records(page).locator(`input[value="${title}"]`)).toBeVisible();
}

async function typeInto(page: Page, property: string, record: string, text: string) {
  const field = cell(page, property, record);
  await field.click();
  await field.fill(text);
  await field.press("Enter");
}

async function pickOption(page: Page, property: string, record: string, name: string) {
  await cell(page, property, record).click();
  const search = page.getByRole("textbox", { name: "Option suchen oder anlegen" });
  await search.fill(name);
  await page.getByRole("option").first().click();
  await expect(cell(page, property, record)).toContainText(name);
}

const filterButton = (page: Page) => view(page).getByRole("button", { name: /^Filter \(/ });
const filterPanel = (page: Page) => page.getByRole("group", { name: "Filter", exact: true });

/** Adds a filter in the open panel: on this field, with this condition. */
async function addFilter(page: Page, field: string, condition: string) {
  await filterPanel(page).getByRole("button", { name: "Filter hinzufügen" }).click();
  const row = filterPanel(page).locator('input[aria-label="Eigenschaft des Filters"]').last();
  await row.click();
  await filterPanel(page).getByRole("option", { name: field, exact: true }).click();
  const op = filterPanel(page).locator('input[aria-label="Bedingung"]').last();
  await op.click();
  await filterPanel(page).getByRole("option", { name: condition, exact: true }).click();
}

async function prepare(page: Page) {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await addProperty(page, "Preis", "Zahl");
  await addProperty(page, "Laden", "Auswahl");
  await addProperty(page, "Tag", "Datum");
  await addProperty(page, "Fertig", "Checkbox");
  for (const title of ["Äpfel", "Birnen", "Kirschen"]) await newRecord(page, title);
  await typeInto(page, "Notiz", "Äpfel", "Bio und süß");
  await typeInto(page, "Notiz", "Birnen", "Konventionell");
  await typeInto(page, "Preis", "Äpfel", "3");
  await typeInto(page, "Preis", "Birnen", "12");
  await pickOption(page, "Laden", "Äpfel", "Markt");
  await pickOption(page, "Laden", "Birnen", "Bäcker");
  await cell(page, "Fertig", "Birnen").check();
  await expect(cell(page, "Fertig", "Birnen")).toBeChecked();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-25 several named views, each with its own settings", async ({ page }) => {
  await prepare(page);
  const tabs = view(page).getByRole("tablist", { name: "Ansichten" });
  await expect(tabs.getByRole("tab")).toHaveText(["Tabelle"]);

  // A second table with a filter of its own.
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neue Tabelle" }).click();
  await expect(tabs.getByRole("tab")).toHaveText(["Tabelle", "Tabelle 2"]);
  await expect(tabs.getByRole("tab", { name: "Tabelle 2" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await view(page).getByRole("button", { name: "Ansicht bearbeiten" }).click();
  await page.getByRole("menuitem", { name: "Umbenennen" }).click();
  const name = view(page).getByRole("textbox", { name: "Name der Ansicht" });
  await name.fill("Fertige");
  await name.press("Enter");
  await expect(tabs.getByRole("tab")).toHaveText(["Tabelle", "Fertige"]);

  await filterButton(page).click();
  await addFilter(page, "Fertig", "ist angehakt");
  await filterButton(page).click();
  await expect.poll(() => titles(page)).toEqual(["Birnen"]);
  await expect(filterButton(page)).toHaveText("Filter (1)");

  // The first view is untouched; each view comes back as it was.
  await tabs.getByRole("tab", { name: "Tabelle" }).click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);
  await expect(filterButton(page)).toHaveText("Filter (0)");
  await tabs.getByRole("tab", { name: "Fertige" }).click();
  await expect.poll(() => titles(page)).toEqual(["Birnen"]);

  // The chosen view is remembered on this computer.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  await expect(tabs.getByRole("tab", { name: "Fertige" })).toHaveAttribute("aria-selected", "true");

  // Moving and deleting; deleting can be undone with everything in it.
  await view(page).getByRole("button", { name: "Ansicht bearbeiten" }).click();
  await page.getByRole("menuitem", { name: "Nach links" }).click();
  await expect(tabs.getByRole("tab")).toHaveText(["Fertige", "Tabelle"]);
  await view(page).getByRole("button", { name: "Ansicht bearbeiten" }).click();
  await page.getByRole("menuitem", { name: "Ansicht löschen" }).click();
  await expect(tabs.getByRole("tab")).toHaveText(["Tabelle"]);
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);
  await tabs.getByRole("tab", { name: "Tabelle" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(tabs.getByRole("tab")).toHaveText(["Fertige", "Tabelle"]);
  await tabs.getByRole("tab", { name: "Fertige" }).click();
  await expect.poll(() => titles(page)).toEqual(["Birnen"]);

  // The last view cannot be deleted.
  await tabs.getByRole("tab", { name: "Tabelle" }).click();
  await view(page).getByRole("button", { name: "Ansicht bearbeiten" }).click();
  await page.getByRole("menuitem", { name: "Ansicht löschen" }).click();
  await view(page).getByRole("button", { name: "Ansicht bearbeiten" }).click();
  await expect(page.getByRole("menuitem", { name: "Ansicht löschen" })).toBeDisabled();
});

test("DB-26 filters by type, and several must all apply", async ({ page }) => {
  await prepare(page);
  await filterButton(page).click();

  // Text: without regard to case and accents is the core's work; here plain words.
  await addFilter(page, "Notiz", "enthält");
  const value = filterPanel(page).locator('input[aria-label="Wert des Filters"]');
  await value.last().fill("bio");
  await value.last().press("Enter");
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);

  const remove = () => filterPanel(page).getByRole("button", { name: "Filter entfernen" }).first();
  await remove().click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);

  // Numbers.
  await addFilter(page, "Preis", ">");
  await value.last().fill("5");
  await value.last().press("Enter");
  await expect.poll(() => titles(page)).toEqual(["Birnen"]);
  await remove().click();

  // Empty.
  await addFilter(page, "Preis", "ist leer");
  await expect.poll(() => titles(page)).toEqual(["Kirschen"]);
  await remove().click();

  // Options.
  await addFilter(page, "Laden", "ist eine von");
  await filterPanel(page).locator('[class*="filterOperand"]').click();
  await filterPanel(page).getByRole("option", { name: "Markt" }).click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);
  await remove().click();

  // Checkbox.
  await addFilter(page, "Fertig", "ist nicht angehakt");
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Kirschen"]);

  // A second filter narrows it further.
  await addFilter(page, "Preis", "ist nicht leer");
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);
  await expect(filterButton(page)).toHaveText("Filter (2)");
  // The header row, one record and the row of calculations at the foot.
  await expect(records(page)).toHaveAttribute("aria-rowcount", "3");
});

test("DB-26 dates by day and relative to today", async ({ page }) => {
  await prepare(page);
  const today = await page.evaluate(() => {
    const now = new Date();
    const two = (value: number) => String(value).padStart(2, "0");
    return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  });
  await cell(page, "Tag", "Äpfel").fill(today);
  await cell(page, "Tag", "Äpfel").blur();
  await cell(page, "Tag", "Birnen").fill("2020-02-03");
  await cell(page, "Tag", "Birnen").blur();
  await expect(cell(page, "Tag", "Birnen")).toHaveValue("2020-02-03");

  await filterButton(page).click();
  await addFilter(page, "Tag", "heute");
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);
  await filterPanel(page).getByRole("button", { name: "Filter entfernen" }).click();

  await addFilter(page, "Tag", "vor");
  const day = filterPanel(page).locator('input[aria-label="Wert des Filters"]');
  await day.fill("2021-01-01");
  await day.press("Enter");
  await expect.poll(() => titles(page)).toEqual(["Birnen"]);
  await filterPanel(page).getByRole("button", { name: "Filter entfernen" }).click();

  await addFilter(page, "Tag", "am");
  await day.fill("2020-02-03");
  await day.press("Enter");
  await expect.poll(() => titles(page)).toEqual(["Birnen"]);
});

test("CONCEPTS 3.6 a filter on a deleted property is switched off, not lost", async ({ page }) => {
  await prepare(page);
  await filterButton(page).click();
  await addFilter(page, "Preis", "ist nicht leer");
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen"]);
  await filterButton(page).click();

  await schema(page).getByRole("button", { name: "„Preis“ löschen" }).click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);
  await filterButton(page).click();
  await expect(filterPanel(page)).toContainText("ist gelöscht");
  await filterButton(page).click();

  await schema(page).getByRole("button", { name: "„Preis“ wiederherstellen" }).click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen"]);
});

test("DB-28 sorting in several steps, by header and in the panel", async ({ page }) => {
  await prepare(page);
  await typeInto(page, "Preis", "Kirschen", "3");
  await expect(cell(page, "Preis", "Kirschen")).toHaveValue("3");

  const price = records(page).getByRole("columnheader", { name: "Preis", exact: true });
  const title = records(page).getByRole("columnheader", { name: "Titel", exact: true });
  await price.getByRole("button").click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Kirschen", "Birnen"]);

  // Shift adds the title as the second step: equal prices by title, descending after two clicks.
  await title.getByRole("button").click({ modifiers: ["Shift"] });
  await title.getByRole("button").click({ modifiers: ["Shift"] });
  await expect(title).toHaveAttribute("aria-sort", "descending");
  await expect(price).toHaveAttribute("aria-sort", "ascending");
  await expect.poll(() => titles(page)).toEqual(["Kirschen", "Äpfel", "Birnen"]);
  await expect(view(page).getByRole("button", { name: "Sortierung (2)" })).toBeVisible();

  // In the panel: the second step goes first.
  await view(page).getByRole("button", { name: "Sortierung (2)" }).click();
  await page.getByRole("button", { name: "„Titel“ nach oben" }).click();
  await expect.poll(() => titles(page)).toEqual(["Kirschen", "Birnen", "Äpfel"]);
  await page.getByRole("button", { name: "Sortierung nach „Titel“ entfernen" }).click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Kirschen", "Birnen"]);
});

test("DB-18 columns are shown, hidden and moved per view; the title can stop being fixed", async ({
  page,
}) => {
  await prepare(page);
  const columns = () => page.getByRole("group", { name: "Spalten" });
  await view(page).getByRole("button", { name: "Spalten" }).click();

  await columns().getByRole("checkbox", { name: "Geändert" }).uncheck();
  await columns().getByRole("checkbox", { name: "Notiz" }).uncheck();
  await expect
    .poll(() => headers(page))
    .toEqual(["Titel", "Preis", "Laden", "Tag", "Fertig", "Erstellt", ""]);

  await columns().getByRole("button", { name: "„Fertig“ nach oben" }).click();
  await expect
    .poll(() => headers(page))
    .toEqual(["Titel", "Preis", "Laden", "Fertig", "Tag", "Erstellt", ""]);

  // The title is fixed until switched off.
  const titleCell = records(page).locator("td").first();
  await expect
    .poll(() => titleCell.evaluate((cell) => getComputedStyle(cell).position))
    .toBe("sticky");
  await columns().getByRole("checkbox", { name: "Titelspalte fixieren" }).uncheck();
  await expect
    .poll(() => titleCell.evaluate((cell) => getComputedStyle(cell).position))
    .not.toBe("sticky");

  // Another view shows all columns.
  await view(page).getByRole("button", { name: "Spalten" }).click();
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neue Tabelle" }).click();
  await expect
    .poll(() => headers(page))
    .toEqual(["Titel", "Notiz", "Preis", "Laden", "Tag", "Fertig", "Erstellt", "Geändert", ""]);
  await view(page).getByRole("tab", { name: "Tabelle", exact: true }).click();
  await expect
    .poll(() => headers(page))
    .toEqual(["Titel", "Preis", "Laden", "Fertig", "Tag", "Erstellt", ""]);
});

test("DB-28 rows move by hand, unless the view has an order", async ({ page }) => {
  await prepare(page);
  const row = (name: string) =>
    records(page).locator("tr", { has: page.locator(`input[value="${name}"]`) });
  await row("Kirschen")
    .locator('[draggable="true"]')
    .dragTo(row("Äpfel"), { targetPosition: { x: 40, y: 2 } });
  await expect.poll(() => titles(page)).toEqual(["Kirschen", "Äpfel", "Birnen"]);

  // With the keyboard, and undone in one step.
  await records(page).getByLabel("Titel des Datensatzes").nth(2).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => titles(page)).toEqual(["Kirschen", "Birnen", "Äpfel"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => titles(page)).toEqual(["Kirschen", "Äpfel", "Birnen"]);

  // The order stays with the view.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  await expect.poll(() => titles(page)).toEqual(["Kirschen", "Äpfel", "Birnen"]);

  // With an order set: no handle, and the keys say why not.
  await records(page)
    .getByRole("columnheader", { name: "Titel", exact: true })
    .getByRole("button")
    .click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);
  await expect(records(page).locator('[draggable="true"]')).toHaveCount(0);
  await records(page).getByLabel("Titel des Datensatzes").first().focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(view(page).getByRole("status")).toContainText("Die Zeilen sind sortiert");
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);
});

test("DB-26 a new record outside the filter opens beside the view and says so", async ({
  page,
}) => {
  await prepare(page);
  await filterButton(page).click();
  await addFilter(page, "Preis", "ist nicht leer");
  await filterButton(page).click();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen"]);
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  await expect(view(page).getByRole("status")).toContainText("passt nicht zu Filter oder Suche");
  // Its title can be typed right away, beside the table.
  const peek = page.getByRole("dialog", { name: "Datensatz" });
  const title = peek.getByLabel("Titel des Datensatzes");
  await expect(title).toBeFocused();
  await page.keyboard.type("Pflaumen");
  await page.keyboard.press("Enter");
  await title.press("Escape");
  await expect(peek).toBeHidden();
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen"]);
});
