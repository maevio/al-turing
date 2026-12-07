import { expect, type Page, test } from "@playwright/test";

// CSV for collections (M7-8: IO-06, IO-12; the file itself and its rules are tested in the core).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const dialog = (page: Page) => page.getByRole("dialog", { name: /^CSV importieren/ });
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

async function chooseFile(page: Page, text: string) {
  await page.evaluate((file) => localStorage.setItem("fake.csvFile", file), text);
  await view(page).getByRole("button", { name: "CSV", exact: true }).click();
  await page.getByRole("menuitem", { name: "CSV importieren" }).click();
  await expect(dialog(page)).toBeVisible();
}

const FILE = `Name,Preis,Laden,Unwichtig
Milch,"1,5",Markt,a
Brot,2,Bäcker,b
Eier,3,Markt,c
Käse,4,Markt,d
`;

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("IO-06 a file becomes a collection: types are guessed, columns can be assigned", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await chooseFile(page, FILE);
  await expect(dialog(page)).toContainText("CSV importieren: 4 Zeilen");

  // The first guess: the title, a number, a selection.
  const target = (name: string) => dialog(page).locator(`input[aria-label="„${name}“ wird zu"]`);
  const type = (name: string) => dialog(page).locator(`input[aria-label="Art von „${name}“"]`);
  await expect(target("Name")).toHaveValue("Titel");
  await expect(target("Preis")).toHaveValue("Neue Eigenschaft");
  await expect(type("Preis")).toHaveValue("Zahl");
  await expect(type("Laden")).toHaveValue("Auswahl");
  await expect(dialog(page)).toContainText("Milch · Brot");

  // One column is left out.
  await target("Unwichtig").click();
  await page.getByRole("option", { name: "Nicht übernehmen" }).click();

  await dialog(page).getByRole("button", { name: "4 Datensätze anlegen" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(view(page).getByRole("status")).toContainText("4 Datensätze importiert.");
  await expect.poll(() => titles(page)).toEqual(["Milch", "Brot", "Eier", "Käse"]);
  await expect
    .poll(() => headers(page))
    .toEqual(["Titel", "Preis", "Laden", "Erstellt", "Geändert", ""]);
  await expect(records(page).getByLabel("Preis von „Milch“")).toHaveValue("1,5");
  await expect(records(page).getByLabel("Laden von „Brot“")).toHaveText("Bäcker");
  // Options exist once, in colors.
  await expect(schema(page).getByRole("group", { name: "Optionen von „Laden“" })).toContainText(
    "MarktBäcker",
  );

  // One step: undo puts them all in the trash, redo brings them back.
  await view(page).getByRole("tab", { name: "Tabelle" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => titles(page)).toEqual([]);
  await expect(
    view(page).getByRole("button", { name: "Papierkorb der Sammlung (4)" }),
  ).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => titles(page)).toEqual(["Milch", "Brot", "Eier", "Käse"]);
});

test("IO-06 columns go to properties of the same name; what does not fit is kept", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill("Preis");
  await schema(page).getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: "Zahl", exact: true }).click();
  await schema(page).getByRole("button", { name: "Hinzufügen" }).click();
  await expect(schema(page).getByLabel("Art von „Preis“", { exact: true })).toBeVisible();

  await chooseFile(page, "Sache,Preis\nMilch,2\nBrot,viel\n");
  await expect(dialog(page).locator('input[aria-label="„Preis“ wird zu"]')).toHaveValue("Preis");
  await dialog(page).getByRole("button", { name: "2 Datensätze anlegen" }).click();
  await expect(view(page).getByRole("status")).toContainText("1 Werte passten nicht");
  await expect(records(page).getByLabel("Preis von „Milch“")).toHaveValue("2");
  await expect(records(page)).toContainText("Alter Wert: viel");
  await expect.poll(() => headers(page)).toEqual(["Titel", "Preis", "Erstellt", "Geändert", ""]);
});

test("IO-06 cancelling changes nothing", async ({ page }) => {
  await newCollection(page, "Einkauf");
  await chooseFile(page, FILE);
  await dialog(page).getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect.poll(() => headers(page)).toEqual(["Titel", "Erstellt", "Geändert", ""]);
  await expect.poll(() => titles(page)).toEqual([]);
});

test("IO-12 the export follows the view: its filter, order and columns", async ({ page }) => {
  await newCollection(page, "Einkauf");
  await chooseFile(page, FILE);
  await dialog(page).getByRole("button", { name: "4 Datensätze anlegen" }).click();
  await expect.poll(() => titles(page)).toEqual(["Milch", "Brot", "Eier", "Käse"]);

  await records(page)
    .getByRole("columnheader", { name: "Titel", exact: true })
    .getByRole("button")
    .click();
  await expect.poll(() => titles(page)).toEqual(["Brot", "Eier", "Käse", "Milch"]);
  await view(page).getByRole("button", { name: "Spalten" }).click();
  const columns = page.getByRole("group", { name: "Spalten" });
  for (const name of ["Unwichtig", "Erstellt", "Geändert"]) {
    await columns.getByRole("checkbox", { name }).uncheck();
  }
  await view(page).getByRole("button", { name: "Spalten" }).click();

  await view(page).getByRole("button", { name: "CSV", exact: true }).click();
  await page.getByRole("menuitem", { name: "Diese Ansicht als CSV exportieren" }).click();
  await expect(view(page).getByRole("status")).toContainText("4 Datensätze exportiert");
  const written = await page.evaluate(() => localStorage.getItem("fake.lastCsv"));
  expect(written?.split("\r\n")).toEqual([
    "Titel,Preis,Laden",
    "Brot,2,Bäcker",
    "Eier,3,Markt",
    "Käse,4,Markt",
    "Milch,1.5,Markt",
  ]);
});
