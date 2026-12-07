import { expect, type Page, test } from "@playwright/test";

// Calculations at the foot of a table (M34-4: DB-30, D-135): one per column, chosen from a menu, worked
// out by the core over everything the view shows, also what is not in sight.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const cell = (page: Page, property: string, record: string) =>
  records(page).getByLabel(`${property} von „${record}“`, { exact: true });
/** The button at the foot of a column; its name says the result. */
const foot = (page: Page, column: string) =>
  records(page)
    .locator("tfoot")
    .getByRole("button", { name: new RegExp(`^Berechnung für „${column}“`) });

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

async function typeInto(page: Page, property: string, record: string, text: string) {
  const field = cell(page, property, record);
  await field.click();
  await field.fill(text);
  await field.press("Enter");
}

async function pick(page: Page, property: string, record: string, name: string) {
  await cell(page, property, record).first().click();
  await page.getByRole("textbox", { name: "Option suchen oder anlegen" }).fill(name);
  await page.getByRole("option").first().click();
  await page.keyboard.press("Escape");
  await expect(cell(page, property, record).first()).toContainText(name);
}

async function choose(page: Page, column: string, calculation: string) {
  await foot(page, column).click();
  await page.getByRole("menuitem", { name: calculation, exact: true }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-30 the foot of a table counts and adds up, and follows every change", async ({ page }) => {
  await newCollection(page, "Ausgaben");
  await addProperty(page, "Betrag", "Zahl");
  await addProperty(page, "Bezahlt", "Checkbox");
  for (const title of ["Miete", "Strom", "Brot"]) await newRecord(page, title);
  await typeInto(page, "Betrag", "Miete", "800");
  await typeInto(page, "Betrag", "Strom", "60,5");
  await cell(page, "Bezahlt", "Miete").check();

  // Without a calculation, a column offers one.
  await expect(foot(page, "Betrag")).toHaveAccessibleName("Berechnung für „Betrag“ wählen");
  await choose(page, "Titel", "Anzahl");
  await expect(foot(page, "Titel")).toHaveAccessibleName("Berechnung für „Titel“: Anzahl 3");
  await choose(page, "Betrag", "Summe");
  await expect(foot(page, "Betrag")).toHaveAccessibleName("Berechnung für „Betrag“: Summe 860,5");
  await expect(foot(page, "Betrag")).toContainText("860,5");
  await choose(page, "Betrag", "Durchschnitt");
  await expect(foot(page, "Betrag")).toHaveAccessibleName(
    "Berechnung für „Betrag“: Durchschnitt 430,25",
  );
  await choose(page, "Bezahlt", "Angehakt in %");
  await expect(foot(page, "Bezahlt")).toHaveAccessibleName(/: Angehakt in % 33\s%$/);

  // A changed value and a record in the trash count at once.
  await typeInto(page, "Betrag", "Strom", "100");
  await expect(foot(page, "Betrag")).toHaveAccessibleName(/: Durchschnitt 450$/);
  await records(page).getByRole("button", { name: "„Miete“ in den Papierkorb" }).click();
  await expect(foot(page, "Titel")).toHaveAccessibleName(/: Anzahl 2$/);
  await expect(foot(page, "Betrag")).toHaveAccessibleName(/: Durchschnitt 100$/);
  await expect(foot(page, "Bezahlt")).toHaveAccessibleName(/: Angehakt in % 0\s%$/);

  // "No calculation" takes it away again.
  await choose(page, "Betrag", "Keine Berechnung");
  await expect(foot(page, "Betrag")).toHaveAccessibleName("Berechnung für „Betrag“ wählen");
});

test("DB-30 the share done of a status counts all groups of a grouped table", async ({ page }) => {
  await newCollection(page, "Aufgaben");
  await addProperty(page, "Stand", "Status");
  for (const title of ["Eins", "Zwei", "Drei", "Vier"]) await newRecord(page, title);
  await pick(page, "Stand", "Eins", "Erledigt");
  await pick(page, "Stand", "Zwei", "Erledigt");
  await pick(page, "Stand", "Drei", "Offen");
  await choose(page, "Stand", "Erledigt in %");
  await expect(foot(page, "Stand")).toHaveAccessibleName(/: Erledigt in % 50\s%$/);

  await view(page)
    .getByRole("button", { name: /^Gruppie/ })
    .click();
  const grouping = page.getByRole("group", { name: "Gruppierung" });
  await grouping.getByRole("combobox", { name: "Gruppieren nach" }).click();
  await grouping.getByRole("option", { name: "Stand", exact: true }).click();
  await page.keyboard.press("Escape");
  await records(page).getByRole("button", { name: "Gruppe „Ohne Auswahl“ einklappen" }).click();
  // Folded away or not: the foot counts everything the view shows.
  await expect(foot(page, "Stand")).toHaveAccessibleName(/: Erledigt in % 50\s%$/);
  await pick(page, "Stand", "Drei", "Erledigt");
  await expect(foot(page, "Stand")).toHaveAccessibleName(/: Erledigt in % 75\s%$/);
});
