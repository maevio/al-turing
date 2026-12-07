import { expect, type Page, test } from "@playwright/test";

// Collections (M7-2: DB-01, DB-02, DB-13, DB-33; docs/DATABASES.md).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const titles = (page: Page) =>
  records(page)
    .getByRole("textbox", { name: "Titel des Datensatzes" })
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const propertyNames = (page: Page) =>
  schema(page)
    .getByRole("textbox", { name: "Name der Eigenschaft" })
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));

async function newRecord(page: Page, title: string) {
  const before = await records(page).getByRole("textbox").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).getByRole("textbox").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
}

async function addProperty(page: Page, name: string, type: string) {
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  await schema(page).getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await schema(page).getByRole("button", { name: "Hinzufügen" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-01 a collection holds records with title, created and changed", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const name = tree(page).getByRole("textbox");
  await name.fill("Einkauf");
  await name.press("Enter");
  await expect(view(page)).toBeVisible();
  await expect(view(page).getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Einkauf");
  await expect(view(page)).toContainText("Noch keine Datensätze.");

  await newRecord(page, "Milch");
  await newRecord(page, "Brot");
  await expect.poll(() => titles(page)).toEqual(["Milch", "Brot"]);
  await expect(records(page).getByRole("columnheader")).toHaveText([
    "Titel",
    "Erstellt",
    "Geändert",
    "",
  ]);

  // The trash of the collection.
  await records(page).getByRole("button", { name: "„Brot“ in den Papierkorb" }).click();
  await expect.poll(() => titles(page)).toEqual(["Milch"]);
  await view(page).getByRole("button", { name: "Papierkorb der Sammlung (1)" }).click();
  const trash = view(page).getByRole("list", { name: "Datensätze im Papierkorb" });
  await expect(trash).toContainText("Brot");
  await trash.getByRole("button", { name: "Wiederherstellen" }).click();
  await expect.poll(() => titles(page)).toEqual(["Milch", "Brot"]);

  // Renamed in place.
  const first = records(page).getByRole("textbox").first();
  await first.fill("Hafermilch");
  await first.press("Enter");
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  await expect.poll(() => titles(page)).toEqual(["Hafermilch", "Brot"]);
});

test("DB-33 properties are added, renamed, reordered, deleted and restored", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const name = tree(page).getByRole("textbox");
  await name.fill("Ausgaben");
  await name.press("Enter");
  await expect(schema(page)).toContainText("Noch keine Eigenschaften.");

  await addProperty(page, "Preis", "Zahl");
  await addProperty(page, "Laden", "Text");
  await addProperty(page, "Bezahlt", "Checkbox");
  await expect.poll(() => propertyNames(page)).toEqual(["Preis", "Laden", "Bezahlt"]);
  await expect(schema(page).getByLabel("Art von „Preis“", { exact: true })).toHaveValue("Zahl");

  await schema(page).getByRole("button", { name: "„Laden“ nach oben" }).click();
  await expect.poll(() => propertyNames(page)).toEqual(["Laden", "Preis", "Bezahlt"]);
  const field = schema(page).getByRole("textbox", { name: "Name der Eigenschaft" }).first();
  await field.fill("Geschäft");
  await field.press("Enter");
  await expect.poll(() => propertyNames(page)).toEqual(["Geschäft", "Preis", "Bezahlt"]);

  await schema(page).getByRole("button", { name: "„Preis“ löschen" }).click();
  await expect.poll(() => propertyNames(page)).toEqual(["Geschäft", "Bezahlt"]);
  await expect(schema(page)).toContainText("Gelöschte Eigenschaften");
  await schema(page).getByRole("button", { name: "„Preis“ wiederherstellen" }).click();
  await expect.poll(() => propertyNames(page)).toEqual(["Geschäft", "Preis", "Bezahlt"]);

  // Stored in the collection document: still there after switching pages.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name: "Ausgaben" }).click();
  await expect.poll(() => propertyNames(page)).toEqual(["Geschäft", "Preis", "Bezahlt"]);
  await newRecord(page, "Wocheneinkauf");
  await view(page).screenshot({ path: test.info().outputPath("collection.png") });
});
