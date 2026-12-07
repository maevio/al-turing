import { expect, type Locator, type Page, test } from "@playwright/test";

// Duplicating a page (M32, NAV-14, D-133): the copy right below the original, alone or with its
// subpages; page links between the copied pages point to the copies, the originals stay as they
// were; one step to undo in the tree; from the row menu and the command palette. A collection comes
// along with its schema, records (values and blocks) and record templates.

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

async function pageAction(page: Page, title: string, action: string) {
  await item(page, title).first().hover();
  await page
    .getByRole("button", { name: `Aktionen für „${title}“` })
    .first()
    .click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function addSubpage(page: Page, parent: string, title: string) {
  await pageAction(page, parent, "Unterseite anlegen");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

/** Types a link to `target` into the page, through the `[[` menu. */
async function typeLink(page: Page, target: string) {
  await page.keyboard.type(`[[${target.slice(0, 5)}`);
  await page
    .getByRole("listbox")
    .getByRole("option", { name: new RegExp(`^${target}`) })
    .click();
}

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
const order = (page: Page) =>
  tree(page)
    .getByRole("treeitem")
    .evaluateAll((items) => items.map((element) => element.getAttribute("aria-label")));
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const title = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const pageLink = (page: Page) => editor(page).locator("[data-page-ref]");
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const recordTitles = (page: Page) => records(page).getByLabel("Titel des Datensatzes");
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });
const templates = (page: Page) =>
  page
    .getByRole("dialog")
    .filter({ hasText: "Datensatz-Vorlagen" })
    .getByRole("list", { name: "Vorlagen dieser Sammlung" });
const values = (page: Page) =>
  recordTitles(page).evaluateAll((fields) =>
    fields.map((field) => (field as HTMLInputElement).value),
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

async function newRecord(page: Page, title: string) {
  const before = await recordTitles(page).count();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = recordTitles(page).nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(records(page).locator(`input[value="${title}"]`)).toBeVisible();
}

/** Fills a field and leaves it with Enter. */
async function enter(field: Locator, text: string) {
  await field.fill(text);
  await field.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("NAV-14 a page with its subpages is duplicated below itself, links inside point to the copies", async ({
  page,
}) => {
  await newPage(page, "Projekt");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Ziele");
  await addSubpage(page, "Projekt", "Aufgaben");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Zurück zu ");
  await typeLink(page, "Projekt");
  await item(page, "Projekt").click();
  await expect(title(page)).toHaveValue("Projekt");
  await editor(page).click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Mehr unter ");
  await typeLink(page, "Aufgaben");
  await saved(page);
  await newPage(page, "Danach");
  await expect.poll(() => order(page)).toEqual(["Projekt", "Aufgaben", "Danach"]);

  await pageAction(page, "Projekt", "Mit Unterseiten duplizieren");
  // The copy opens, right below the original.
  await expect(title(page)).toHaveValue("Projekt (Kopie)");
  await expect(editor(page)).toContainText("Ziele");
  await expect
    .poll(() => order(page))
    .toEqual(["Projekt", "Aufgaben", "Projekt (Kopie)", "Danach"]);
  await item(page, "Projekt (Kopie)").getByRole("button", { name: "Aufklappen" }).click();
  await expect
    .poll(() => order(page))
    .toEqual(["Projekt", "Aufgaben", "Projekt (Kopie)", "Aufgaben", "Danach"]);
  await expect(item(page, "Aufgaben").nth(1)).toHaveAttribute("aria-level", "2");

  // The copy's link leads to the copied subpage, whose link leads back to the copy.
  await expect(pageLink(page)).toHaveText("Aufgaben");
  await pageLink(page).click();
  await expect(title(page)).toHaveValue("Aufgaben");
  await expect(item(page, "Aufgaben").nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(editor(page)).toContainText("Zurück zu");
  await expect(pageLink(page)).toHaveText("Projekt (Kopie)");

  // The originals are as they were.
  await item(page, "Aufgaben").first().click();
  await expect(item(page, "Aufgaben").first()).toHaveAttribute("aria-selected", "true");
  await expect(pageLink(page)).toHaveText("Projekt");

  // One step back in the tree takes the whole copy away.
  await item(page, "Danach").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => order(page)).toEqual(["Projekt", "Aufgaben", "Danach"]);
});

test("NAV-14 a page alone from the command palette", async ({ page }) => {
  await newPage(page, "Notiz");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Inhalt");
  await addSubpage(page, "Notiz", "Detail");
  await item(page, "Notiz").click();
  await expect(title(page)).toHaveValue("Notiz");
  await saved(page);

  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("combobox", { name: "Befehle und Seiten" });
  await expect(palette).toBeFocused();
  await palette.fill("duplizieren");
  const commands = page
    .getByRole("listbox", { name: "Befehle und Seiten" })
    .getByRole("group", { name: "Befehle" })
    .getByRole("option");
  await expect(commands).toHaveText(["Seite duplizieren", "Seite mit Unterseiten duplizieren"]);
  await commands.first().click();
  await expect(title(page)).toHaveValue("Notiz (Kopie)");
  await expect(editor(page)).toContainText("Inhalt");
  await expect.poll(() => order(page)).toEqual(["Notiz", "Detail", "Notiz (Kopie)"]);
  // Alone: no subpages below the copy.
  await expect(item(page, "Notiz (Kopie)")).not.toHaveAttribute("aria-expanded");

  // The row menu of a page without subpages offers only the copy alone.
  await item(page, "Detail").hover();
  await page.getByRole("button", { name: "Aktionen für „Detail“" }).click();
  await expect(page.getByRole("menuitem", { name: "Duplizieren", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Mit Unterseiten duplizieren" })).toHaveCount(0);
});

test("NAV-14 a collection is duplicated with its schema, records and templates", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  const schema = view(page).getByRole("group", { name: "Eigenschaften" });
  await schema.getByRole("textbox", { name: "Neue Eigenschaft" }).fill("Notiz");
  await schema.getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: "Text", exact: true }).click();
  await schema.getByRole("button", { name: "Hinzufügen" }).click();
  await newRecord(page, "Milch");
  await newRecord(page, "Brot");
  await enter(records(page).getByLabel("Notiz von „Milch“"), "fettarm");
  await records(page).getByRole("button", { name: "„Milch“ öffnen" }).click();
  await peek(page).locator(".bn-editor").click();
  await page.keyboard.type("Im Kühlregal");
  await saved(page);
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await view(page).getByRole("button", { name: "Vorlagen", exact: true }).click();
  await page.getByRole("button", { name: "Neue Vorlage" }).click();
  await enter(peek(page).getByLabel("Titel des Datensatzes"), "Wocheneinkauf");
  await saved(page);
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();

  await pageAction(page, "Einkauf", "Duplizieren");
  await expect(title(page)).toHaveValue("Einkauf (Kopie)");
  await expect.poll(() => order(page)).toEqual(["Einkauf", "Einkauf (Kopie)"]);
  await expect(records(page).getByRole("columnheader", { name: "Notiz" })).toBeVisible();
  await expect.poll(() => values(page)).toEqual(["Milch", "Brot"]);
  await expect(records(page).getByLabel("Notiz von „Milch“")).toHaveValue("fettarm");
  await records(page).getByRole("button", { name: "„Milch“ öffnen" }).click();
  await expect(peek(page).locator(".bn-editor")).toContainText("Im Kühlregal");
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await view(page).getByRole("button", { name: "Vorlagen", exact: true }).click();
  await expect(templates(page).getByRole("listitem")).toHaveCount(1);
  await expect(
    templates(page).getByRole("button", { name: "„Wocheneinkauf“ bearbeiten" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");

  // The copies are records of their own: changed in the duplicate, the original stays.
  await enter(recordTitles(page).nth(1), "Butter");
  await saved(page);
  await item(page, "Einkauf").click();
  await expect(title(page)).toHaveValue("Einkauf");
  await expect.poll(() => values(page)).toEqual(["Milch", "Brot"]);
});
