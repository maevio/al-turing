import { expect, type Page, test } from "@playwright/test";

// Status properties (M34-2: DB-08, D-135): options in three fixed phases. Sorting, the board and
// filters by phase follow the phases; how the core stores, sorts and converts the values is tested in
// crates/notiz-core/tests/record_status.rs.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const board = (page: Page) => view(page).getByRole("region", { name: "Board" });
const cell = (page: Page, property: string, record: string) =>
  records(page).getByLabel(`${property} von „${record}“`, { exact: true });
const titles = (page: Page) =>
  records(page)
    .getByLabel("Titel des Datensatzes")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const columns = (page: Page) =>
  board(page)
    .getByRole("region")
    .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")?.slice(7)));
const filterPanel = (page: Page) => page.getByRole("group", { name: "Filter", exact: true });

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

/** Chooses an option in a status cell, or creates it by typing its name. */
async function pick(page: Page, record: string, name: string) {
  await cell(page, "Stand", record).click();
  await page.getByRole("textbox", { name: "Option suchen oder anlegen" }).fill(name);
  await page.getByRole("option").first().click();
  await expect(cell(page, "Stand", record)).toContainText(name);
}

/** Moves an option of "Stand" to another phase in the property's settings. */
async function movePhase(page: Page, option: string, phase: string) {
  await schema(page)
    .getByRole("button", { name: `Option „${option}“ bearbeiten` })
    .click();
  const phases = page.getByRole("radiogroup", { name: "Phase" });
  await phases.getByText(phase, { exact: true }).click();
  // The option now stands with its new phase, and its editor is open there.
  await expect(
    schema(page)
      .getByRole("group", { name: `Optionen in „${phase}“` })
      .getByRole("button", { name: `Option „${option}“ bearbeiten` }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(phases.getByRole("radio", { name: phase })).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(phases).toBeHidden();
}

async function prepare(page: Page) {
  await newCollection(page, "Aufgaben");
  await addProperty(page, "Stand", "Status");
  for (const title of ["Eins", "Zwei", "Drei", "Vier"]) await newRecord(page, title);
  await pick(page, "Eins", "Erledigt");
  await pick(page, "Zwei", "Offen");
  await pick(page, "Drei", "In Arbeit");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-08 a status starts with three phases, sorts by them and shows the progress on the board", async ({
  page,
}) => {
  await prepare(page);
  for (const [phase, option] of [
    ["Offen", "Offen"],
    ["In Arbeit", "In Arbeit"],
    ["Erledigt", "Erledigt"],
  ]) {
    await expect(
      schema(page)
        .getByRole("group", { name: `Optionen in „${phase}“` })
        .getByRole("button", { name: `Option „${option}“ bearbeiten` }),
    ).toBeVisible();
  }
  // Each phase takes options of its own.
  await schema(page).getByRole("button", { name: "Option in „In Arbeit“ hinzufügen" }).click();
  const fresh = page.getByRole("textbox", { name: "Name der neuen Option" });
  await expect(fresh).toBeFocused();
  await fresh.fill("Prüfung");
  await fresh.press("Enter");
  await expect(
    schema(page)
      .getByRole("group", { name: "Optionen in „In Arbeit“" })
      .getByRole("button", { name: "Option „Prüfung“ bearbeiten" }),
  ).toBeVisible();

  // Typed into a cell, a new option is not begun yet: it sorts with "Offen", after it.
  await pick(page, "Vier", "Später");
  await expect(
    schema(page)
      .getByRole("group", { name: "Optionen in „Offen“" })
      .getByRole("button", { name: "Option „Später“ bearbeiten" }),
  ).toBeVisible();
  await records(page)
    .getByRole("columnheader", { name: "Stand", exact: true })
    .getByRole("button")
    .click();
  await expect.poll(() => titles(page)).toEqual(["Zwei", "Vier", "Drei", "Eins"]);

  // The board groups by the status, in the order of its phases, and says how much is done.
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neues Board" }).click();
  await expect
    .poll(() => columns(page))
    .toEqual(["Ohne Auswahl", "Offen", "Später", "In Arbeit", "Prüfung", "Erledigt"]);
  const progress = view(page).getByRole("progressbar", { name: "Fortschritt" });
  await expect(view(page)).toContainText("1 von 4 erledigt");
  await expect(progress).toHaveAttribute("aria-valuenow", "1");

  // Moving an option to another phase moves its cards along.
  await movePhase(page, "Später", "Erledigt");
  await expect(view(page)).toContainText("2 von 4 erledigt");
  await expect
    .poll(() => columns(page))
    .toEqual(["Ohne Auswahl", "Offen", "In Arbeit", "Prüfung", "Erledigt", "Später"]);
});

test("DB-08 a filter by phase takes the phase's options as they are when it asks", async ({
  page,
}) => {
  await prepare(page);
  await view(page)
    .getByRole("button", { name: /^Filter \(/ })
    .click();
  await filterPanel(page).getByRole("button", { name: "Filter hinzufügen" }).click();
  await filterPanel(page).locator('input[aria-label="Eigenschaft des Filters"]').click();
  await filterPanel(page).getByRole("option", { name: "Stand", exact: true }).click();
  await filterPanel(page).locator('input[aria-label="Bedingung"]').click();
  await filterPanel(page).getByRole("option", { name: "Phase ist nicht", exact: true }).click();
  await filterPanel(page).locator('[class*="filterOperand"]').click();
  await filterPanel(page).getByRole("option", { name: "Erledigt" }).click();
  // Without a value is not done either.
  await expect.poll(() => titles(page)).toEqual(["Zwei", "Drei", "Vier"]);

  await filterPanel(page).locator('input[aria-label="Bedingung"]').click();
  await filterPanel(page).getByRole("option", { name: "Phase ist", exact: true }).click();
  await expect.poll(() => titles(page)).toEqual(["Eins"]);
  await view(page)
    .getByRole("button", { name: /^Filter \(/ })
    .click();
  await expect(filterPanel(page)).toBeHidden();

  // An option moved into the phase counts at once.
  await movePhase(page, "In Arbeit", "Erledigt");
  await expect.poll(() => titles(page)).toEqual(["Eins", "Drei"]);
});

test("DB-08 a checkbox becomes a status: checked is done, nothing is lost on the way back", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Stand", "Checkbox");
  await newRecord(page, "Milch");
  await newRecord(page, "Brot");
  await cell(page, "Stand", "Milch").check();
  await cell(page, "Stand", "Brot").check();
  await cell(page, "Stand", "Brot").uncheck();

  await schema(page).getByLabel("Art von „Stand“", { exact: true }).click();
  await page.getByRole("option", { name: "Status", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "„Stand“ zu „Status“ ändern?" });
  await expect(dialog).toContainText("Alle 2 Werte lassen sich umwandeln.");
  await expect(dialog).toContainText("Neue Optionen: Offen, In Arbeit, Erledigt");
  await dialog.getByRole("button", { name: "Art ändern" }).click();
  await expect(dialog).toBeHidden();
  await expect(cell(page, "Stand", "Milch")).toContainText("Erledigt");
  await expect(cell(page, "Stand", "Brot")).toContainText("Offen");

  await schema(page).getByLabel("Art von „Stand“", { exact: true }).click();
  await page.getByRole("option", { name: "Checkbox", exact: true }).click();
  await page
    .getByRole("dialog", { name: "„Stand“ zu „Checkbox“ ändern?" })
    .getByRole("button", { name: "Art ändern" })
    .click();
  await expect(cell(page, "Stand", "Milch")).toBeChecked();
  await expect(cell(page, "Stand", "Brot")).not.toBeChecked();
});
