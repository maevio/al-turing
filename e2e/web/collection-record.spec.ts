import { expect, type Page, test } from "@playwright/test";

// A record as a page (M7-7: DB-32; docs/DATABASES.md §10, D-75).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor:visible");
const searchField = (page: Page) => page.getByRole("combobox", { name: "Suchen" });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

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

async function prepare(page: Page) {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await addProperty(page, "Preis", "Zahl");
  await newRecord(page, "Milch");
}

const openPeek = async (page: Page, title: string) => {
  await records(page)
    .getByRole("button", { name: `„${title}“ öffnen` })
    .click();
  await expect(peek(page)).toBeVisible();
};

async function openFullPage(page: Page, title: string) {
  await openPeek(page, title);
  await peek(page).getByRole("button", { name: "Als ganze Seite öffnen" }).click();
  await expect(peek(page)).toBeHidden();
  await expect(page.getByRole("region", { name: "Datensatz" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-32 a record opens beside the view with its values and blocks", async ({ page }) => {
  await prepare(page);
  await openPeek(page, "Milch");
  const head = peek(page).getByRole("region", { name: "Datensatz" });
  await expect(head.getByLabel("Titel des Datensatzes")).toHaveValue("Milch");

  // A value set here shows in the table behind it.
  const note = head.getByLabel("Notiz von „Milch“");
  await note.fill("Hafer");
  await note.press("Enter");
  await expect(records(page).getByLabel("Notiz von „Milch“")).toHaveValue("Hafer");

  // Blocks of its own.
  await peek(page).locator(".bn-editor").click();
  await page.keyboard.type("Steht im Kühlregal");
  await saved(page);

  // The editor's menus work inside the peek, above it and not behind it.
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Überschrift");
  const heading = page.getByRole("option", { name: /Überschrift 1/ }).first();
  await expect(heading).toBeVisible();
  await heading.click();
  await page.keyboard.type("Oben");
  await expect(peek(page).locator(".bn-editor h1")).toHaveText("Oben");
  await saved(page);

  // A new title shows in the table too, and undo takes it back while the focus is in the head.
  const title = head.getByLabel("Titel des Datensatzes");
  await title.fill("Hafermilch");
  await title.press("Enter");
  await expect(records(page).locator('input[value="Hafermilch"]')).toBeVisible();
  await title.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(title).toHaveValue("Milch");
  await expect(records(page).locator('input[value="Milch"]')).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await openPeek(page, "Milch");
  await expect(peek(page).locator(".bn-editor")).toContainText("Steht im Kühlregal");
  await expect(peek(page).getByLabel("Notiz von „Milch“")).toHaveText("Hafer");
});

test("DB-32 a record opens as a full page, and the way back is there", async ({ page }) => {
  await prepare(page);
  await openFullPage(page, "Milch");
  const head = page.getByRole("region", { name: "Datensatz" });
  await expect(head.getByLabel("Titel des Datensatzes")).toHaveValue("Milch");
  await editor(page).click();
  await page.keyboard.type("Auf der Seite");
  await saved(page);

  await head.getByLabel("Preis von „Milch“").fill("2");
  await head.getByLabel("Preis von „Milch“").press("Enter");
  await expect(head.getByLabel("Preis von „Milch“")).toHaveValue("2");

  await head.getByRole("button", { name: "Zurück zu „Einkauf“" }).click();
  await expect(view(page)).toBeVisible();
  // The table shows what changed on the page.
  await expect(records(page).getByLabel("Preis von „Milch“")).toHaveValue("2");

  // Back and forward know it like any page.
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(head.getByLabel("Titel des Datensatzes")).toHaveValue("Milch");
  await expect(editor(page)).toContainText("Auf der Seite");
});

test("DB-32 from a card too", async ({ page }) => {
  await prepare(page);
  await addProperty(page, "Stand", "Auswahl");
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neues Board" }).click();
  await view(page).getByRole("button", { name: "„Milch“ öffnen" }).click();
  await expect(peek(page).getByLabel("Titel des Datensatzes")).toHaveValue("Milch");
});

test("the search finds records with their collection as their place", async ({ page }) => {
  await prepare(page);
  await records(page).getByLabel("Notiz von „Milch“").fill("ungesüßt");
  await records(page).getByLabel("Notiz von „Milch“").press("Enter");
  await expect(records(page).getByLabel("Notiz von „Milch“")).toHaveValue("ungesüßt");

  await page.keyboard.press("ControlOrMeta+Shift+f");
  await searchField(page).fill("ungesüßt");
  const hit = page.getByRole("listbox", { name: "Treffer" }).getByRole("option").first();
  await expect(hit).toContainText("Milch");
  await expect(hit).toContainText("Einkauf");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Datensatz" })).toBeVisible();

  // In the trash, it is no longer found.
  await page
    .getByRole("region", { name: "Datensatz" })
    .getByRole("button", { name: "„Milch“ in den Papierkorb" })
    .click();
  await expect(page.getByRole("region", { name: "Datensatz" })).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await searchField(page).fill("ungesüßt");
  await expect(page.getByRole("listbox", { name: "Treffer" }).getByRole("option")).toHaveCount(0);
});

test("SR-07 on a record's page, the search can keep to its collection", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Milch kaufen");
  await title.press("Enter");
  await prepare(page);
  await newRecord(page, "Milchreis");
  await openFullPage(page, "Milch");

  await page.keyboard.press("ControlOrMeta+Shift+f");
  await searchField(page).fill("milch");
  const hits = page.getByRole("listbox", { name: "Treffer" }).getByRole("option");
  await expect(hits).toHaveCount(3);
  await page.getByRole("combobox", { name: "Ort" }).click();
  await page
    .getByRole("listbox", { name: "Ort" })
    .getByRole("option", { name: "In „Einkauf“" })
    .click();
  await expect(hits).toHaveCount(2);
  await expect(hits.filter({ hasText: "Milch kaufen" })).toHaveCount(0);
});

test("a page links to a record; the link follows it", async ({ page }) => {
  await prepare(page);
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Notizen");
  await input.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Siehe [[Mil");
  await expect(page.getByRole("listbox").getByRole("option", { name: /^Milch/ })).toBeVisible();
  await page.keyboard.press("Enter");
  const link = editor(page).locator("[data-page-ref]");
  await expect(link).toHaveText("Milch");

  await link.click();
  const head = page.getByRole("region", { name: "Datensatz" });
  await expect(head.getByLabel("Titel des Datensatzes")).toHaveValue("Milch");

  // A new title shows when coming back; in the trash, the link says so and stays.
  await head.getByLabel("Titel des Datensatzes").fill("Hafermilch");
  await head.getByLabel("Titel des Datensatzes").press("Enter");
  await expect(head.getByLabel("Titel des Datensatzes")).toHaveValue("Hafermilch");
  await tree(page).getByRole("treeitem", { name: "Notizen" }).click();
  await expect(editor(page).locator("[data-page-ref]")).toHaveText("Hafermilch");

  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  await records(page).getByRole("button", { name: "„Hafermilch“ in den Papierkorb" }).click();
  await expect(records(page).getByLabel("Titel des Datensatzes")).toHaveCount(0);
  await tree(page).getByRole("treeitem", { name: "Notizen" }).click();
  await expect(editor(page).locator("[data-page-ref]")).toHaveAttribute("data-state", "trashed");
});

test("the trash lists records with their collection; deleting asks first", async ({ page }) => {
  await prepare(page);
  await newRecord(page, "Brot");
  await records(page).getByRole("button", { name: "„Milch“ in den Papierkorb" }).click();
  await records(page).getByRole("button", { name: "„Brot“ in den Papierkorb" }).click();
  await expect(records(page).getByLabel("Titel des Datensatzes")).toHaveCount(0);

  await page.getByRole("button", { name: /^Papierkorb \(/ }).click();
  const dialog = page.getByRole("dialog", { name: "Papierkorb" });
  await expect(dialog.getByRole("group", { name: "Milch" })).toContainText("Aus „Einkauf“");

  // Restored here, it is back in the open table at once.
  await dialog
    .getByRole("group", { name: "Milch" })
    .getByRole("button", { name: "Wiederherstellen" })
    .click();
  await expect(dialog.getByRole("group", { name: "Milch" })).toHaveCount(0);
  await expect(records(page).locator('input[value="Milch"]')).toBeAttached();

  // Deleting for good asks first; cancelling keeps it.
  await dialog
    .getByRole("group", { name: "Brot" })
    .getByRole("button", { name: /löschen/i })
    .click();
  const confirm = page.getByRole("dialog", { name: /Endgültig/ });
  await confirm.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog.getByRole("group", { name: "Brot" })).toBeVisible();
  await dialog
    .getByRole("group", { name: "Brot" })
    .getByRole("button", { name: /löschen/i })
    .click();
  await page.getByRole("button", { name: "Endgültig löschen" }).last().click();
  await expect(dialog.getByRole("group", { name: "Brot" })).toHaveCount(0);
  await expect(dialog).toContainText("Der Papierkorb ist leer.");
});

test("DB-04 a text value can be formatted on the record's page, and shows so in the table", async ({
  page,
}) => {
  await prepare(page);
  await openPeek(page, "Milch");
  const note = peek(page).getByRole("textbox", { name: "Notiz von „Milch“" });
  await note.click();
  await page.keyboard.type("sehr kalt");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("ControlOrMeta+b");
  await page.keyboard.press("Enter");
  await expect(note.locator("strong, b")).toHaveText("sehr kalt");

  // In the table behind it too.
  const inTable = records(page).getByRole("textbox", { name: "Notiz von „Milch“" });
  await expect(inTable.locator("strong")).toHaveText("sehr kalt");

  // Undo on the page takes it back, redo brings it again with its formatting.
  await note.click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(note).toHaveText("");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(note.locator("strong")).toHaveText("sehr kalt");

  // Still there after opening again.
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await openPeek(page, "Milch");
  await expect(note.locator("strong")).toHaveText("sehr kalt");
});

test("BH-UR-01 a record trashed from its page can be undone in the collection", async ({
  page,
}) => {
  await prepare(page);
  await openPeek(page, "Milch");
  await peek(page).getByRole("button", { name: "„Milch“ in den Papierkorb" }).click();
  await expect(peek(page)).toBeHidden();
  await expect(records(page).getByLabel("Titel des Datensatzes")).toHaveCount(0);
  await view(page).getByRole("tab", { name: "Tabelle" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(records(page).locator('input[value="Milch"]')).toBeAttached();

  // From the full page too: back in the collection, undo brings it back.
  await openFullPage(page, "Milch");
  await page
    .getByRole("region", { name: "Datensatz" })
    .getByRole("button", { name: "„Milch“ in den Papierkorb" })
    .click();
  await expect(view(page)).toBeVisible();
  await expect(records(page).getByLabel("Titel des Datensatzes")).toHaveCount(0);
  await view(page).getByRole("tab", { name: "Tabelle" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(records(page).locator('input[value="Milch"]')).toBeAttached();
});

test("DB-04 the caret stays while typing back to what is stored", async ({ page }) => {
  await prepare(page);
  await openPeek(page, "Milch");
  const note = peek(page).getByRole("textbox", { name: "Notiz von „Milch“" });
  await note.click();
  await page.keyboard.type("ab");
  await page.keyboard.press("Enter");
  await expect(records(page).getByLabel("Notiz von „Milch“")).toHaveValue("ab");
  await note.click();
  await page.keyboard.press("End");
  await page.keyboard.type("c");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("d");
  await expect(note).toHaveText("abd");
});
