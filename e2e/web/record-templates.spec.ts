import { expect, type Page, test } from "@playwright/test";

// Record templates (M16-5, TPL-02, D-109): a template of a collection is made and filled in the peek,
// stays out of the table, becomes the default for "Neuer Datensatz" (values, blocks and placeholders
// come along), a record is saved as a new template, and a template goes to the trash.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });
const head = (page: Page) => peek(page).getByRole("region", { name: "Datensatz" });
const menu = (page: Page) => page.getByRole("dialog").filter({ hasText: "Datensatz-Vorlagen" });
const list = (page: Page) => menu(page).getByRole("list", { name: "Vorlagen dieser Sammlung" });
const band = (page: Page) =>
  peek(page).getByText("Datensatz-Vorlage – Änderungen wirken nur auf neue Datensätze");
const titles = (page: Page) => records(page).getByLabel("Titel des Datensatzes");
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const today = new Date().toLocaleDateString("de-DE", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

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

async function openMenu(page: Page) {
  await view(page).getByRole("button", { name: "Vorlagen", exact: true }).click();
  await expect(menu(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("TPL-02 a record template fills new records and stays out of the table", async ({ page }) => {
  await newCollection(page, "Fehler");
  await addProperty(page, "Notiz", "Text");

  // A new template opens in the peek with its band; title, value and blocks are filled there.
  await openMenu(page);
  await expect(menu(page).getByText("Noch keine Vorlagen in dieser Sammlung.")).toBeVisible();
  await menu(page).getByRole("button", { name: "Neue Vorlage" }).click();
  await expect(band(page)).toBeVisible();
  const title = head(page).getByLabel("Titel des Datensatzes");
  await title.fill("Bericht {{datum}}");
  await title.press("Enter");
  const note = head(page).getByLabel("Notiz von „Bericht {{datum}}“");
  await note.fill("Schritte");
  await note.press("Enter");
  await peek(page).locator(".bn-editor").click();
  await page.keyboard.type("Erwartet und beobachtet");
  await saved(page);
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await expect(titles(page)).toHaveCount(0);

  // As the default, "Neuer Datensatz" starts from it, with today's date in the title.
  await openMenu(page);
  await expect(
    list(page).getByRole("button", { name: "„Bericht {{datum}}“ bearbeiten" }),
  ).toBeVisible();
  await menu(page).getByRole("combobox", { name: "Standard für „Neuer Datensatz“" }).click();
  await page.getByRole("option", { name: "Bericht {{datum}}" }).click();
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  await expect(titles(page)).toHaveCount(1);
  await expect(titles(page).first()).toHaveValue(`Bericht ${today}`);
  await expect(records(page).getByLabel(`Notiz von „Bericht ${today}“`)).toHaveValue("Schritte");

  // The copy has the blocks and no band; it can become a template of its own.
  await records(page)
    .getByRole("button", { name: `„Bericht ${today}“ öffnen` })
    .click();
  await expect(peek(page).locator(".bn-editor")).toContainText("Erwartet und beobachtet");
  await expect(band(page)).toBeHidden();
  await head(page).getByRole("button", { name: "Als Vorlage speichern" }).click();
  await expect(page.getByText(`Als Vorlage gespeichert: „Bericht ${today}“`)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(titles(page)).toHaveCount(1);

  // From the list: a record from the first template, and the second into the trash.
  await openMenu(page);
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  await list(page)
    .getByRole("button", { name: `„Bericht ${today}“ in den Papierkorb` })
    .click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  await list(page).getByRole("button", { name: "Neuer Datensatz aus „Bericht {{datum}}“" }).click();
  await expect(peek(page)).toBeVisible();
  await expect(head(page).getByLabel("Titel des Datensatzes")).toHaveValue(`Bericht ${today}`);
  await page.keyboard.press("Escape");
  await expect(titles(page)).toHaveCount(2);
});

test("TPL-04 a record template makes records on its schedule, missed weeks made up", async ({
  page,
}) => {
  // Monday, 16 November 2026; the clock stands still, timers keep running.
  await page.clock.setFixedTime(new Date(2026, 10, 16, 9, 0));
  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await newCollection(page, "Aufgaben");
  await openMenu(page);
  await menu(page).getByRole("button", { name: "Neue Vorlage" }).click();
  const title = head(page).getByLabel("Titel des Datensatzes");
  await title.fill("Wochenplan {{datum}}");
  await title.press("Enter");
  await saved(page);
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();

  // Weekly on Mondays (today's day is chosen at first): this Monday's record comes at once.
  await openMenu(page);
  await menu(page).getByRole("button", { name: "Zeitplan für „Wochenplan {{datum}}“" }).click();
  const dialog = page.getByRole("dialog", { name: "Zeitplan für „Wochenplan {{datum}}“" });
  await expect(dialog.getByRole("checkbox", { name: "Mo" })).toBeChecked();
  await expect(dialog).toContainText("Nächster Termin: heute");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  const notice = page.getByRole("status", { name: "Hinweis" });
  await expect(notice).toHaveText("Nach Zeitplan aus Vorlagen angelegt: 1");
  await expect(titles(page)).toHaveCount(1);
  await expect(titles(page).first()).toHaveValue("Wochenplan 16.11.2026");

  // A week and a day later: the missed Monday is made up, the template still stays out of the table.
  await page.clock.setFixedTime(new Date(2026, 10, 24, 8, 0));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(notice).toHaveText("Nach Zeitplan aus Vorlagen angelegt: 1");
  await expect(titles(page)).toHaveCount(2);
  await expect
    .poll(() =>
      titles(page).evaluateAll((inputs) =>
        inputs.map((input) => (input as HTMLInputElement).value).sort(),
      ),
    )
    .toEqual(["Wochenplan 16.11.2026", "Wochenplan 23.11.2026"]);
});
