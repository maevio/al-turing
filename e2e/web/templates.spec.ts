import { expect, type Page, test } from "@playwright/test";

// Page templates (M16-2, TPL-01, D-108): a page is saved as a template, new pages come from it (at
// the top and as a subpage), the template opens with its band, stays out of the tree, goes to the
// trash and comes back. Canvases work the same way.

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
  await item(page, title).hover();
  await page.getByRole("button", { name: `Aktionen für „${title}“` }).click();
  await page.getByRole("menuitem", { name: action }).click();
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
const picker = (page: Page) => page.getByRole("dialog", { name: "Seite aus Vorlage anlegen" });
const overview = (page: Page) => page.getByRole("region", { name: "Vorlagen" });
const band = (page: Page) => page.getByText("Vorlage – Änderungen wirken nur auf neue Seiten");
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("TPL-01 a page becomes a template, and new pages come from it", async ({ page }) => {
  await newPage(page, "Besprechung");
  await editor(page).click();
  await page.keyboard.type("Tagesordnung");
  await saved(page);
  await pageAction(page, "Besprechung", "Als Vorlage speichern");
  await expect(page.getByRole("status", { name: "Hinweis" })).toHaveText(
    "Als Vorlage gespeichert: „Besprechung“",
  );
  // The template is not in the tree.
  await expect.poll(() => order(page)).toEqual(["Besprechung"]);

  // A new page at the top, with the template's title and content.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Besprechung" }).click();
  await expect(picker(page)).toBeHidden();
  await expect.poll(() => order(page)).toEqual(["Besprechung", "Besprechung"]);
  await expect(title(page)).toHaveValue("Besprechung");
  await expect(editor(page)).toContainText("Tagesordnung");
  await title(page).fill("Montag");
  await title(page).press("Enter");
  await page.keyboard.type(" für Montag");
  await saved(page);
  await expect.poll(() => order(page)).toEqual(["Besprechung", "Montag"]);

  // The template opens from the overview, with its band; the new page's edits did not reach it.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "„Besprechung“ bearbeiten" }).click();
  await expect(band(page)).toBeVisible();
  await expect(editor(page)).toContainText("Tagesordnung");
  await expect(editor(page)).not.toContainText("Montag");
  // Renaming the template leaves the tree alone.
  await title(page).fill("Wochenrunde");
  await title(page).press("Enter");
  await saved(page);
  await expect.poll(() => order(page)).toEqual(["Besprechung", "Montag"]);

  // A subpage from the template, from the row menu.
  await pageAction(page, "Montag", "Unterseite aus Vorlage …");
  await picker(page).getByRole("button", { name: "Wochenrunde" }).click();
  await expect.poll(() => order(page)).toEqual(["Besprechung", "Montag", "Wochenrunde"]);
  await expect(item(page, "Wochenrunde")).toHaveAttribute("aria-level", "2");
  await expect(band(page)).toBeHidden();
  await expect(editor(page)).toContainText("Tagesordnung");
});

test("TPL-01 templates in the overview: empty, new, trash and back", async ({ page }) => {
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await expect(picker(page)).toContainText("Noch keine Vorlagen.");
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await expect(overview(page)).toContainText("Noch keine Vorlagen.");

  // An empty template opens to be filled.
  await overview(page).getByRole("button", { name: "Neue Vorlage" }).click();
  await page.getByRole("menuitem", { name: "Seite" }).click();
  await expect(band(page)).toBeVisible();
  // Keys go to the text only once the editor is there.
  await expect(editor(page)).toBeVisible();
  await title(page).fill("Leseliste");
  await title(page).press("Enter");
  await page.keyboard.type("Buch, Autor");
  await saved(page);
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();

  // In the overview: a new page from it, then into the trash and back.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "Seite aus „Leseliste“ anlegen" }).click();
  await expect.poll(() => order(page)).toEqual(["Leseliste"]);
  await expect(editor(page)).toContainText("Buch, Autor");
  await expect(band(page)).toBeHidden();

  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "Aktionen für „Leseliste“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect(overview(page)).toContainText("Noch keine Vorlagen.");
  await expect.poll(() => order(page)).toEqual(["Leseliste"]);

  await page.getByRole("button", { name: "Papierkorb (1)" }).click();
  const trash = page.getByRole("dialog", { name: "Papierkorb" });
  await expect(trash.getByRole("group", { name: "Leseliste" })).toContainText("Vorlage");
  await trash.getByRole("button", { name: "Wiederherstellen" }).click();
  await page.keyboard.press("Escape");
  await expect(
    overview(page).getByRole("button", { name: "„Leseliste“ bearbeiten" }),
  ).toBeVisible();
  await expect.poll(() => order(page)).toEqual(["Leseliste"]);
});

test("TPL-01 TPL-08 a canvas becomes a template and new canvases come from it, with its background", async ({
  page,
}) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill("Skizze");
  await field.press("Enter");
  const surface = page.getByRole("region", { name: "Leinwand" }).filter({ visible: true });
  await expect(surface.locator("canvas").first()).toBeVisible();
  // One rectangle, drawn at a human pace (Excalidraw handles one movement per frame).
  const box = await surface.boundingBox();
  if (!box) throw new Error("no canvas on screen");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await surface.locator('[data-testid="toolbar-rectangle"]').click({ force: true });
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 6; step++) {
    await page.mouse.move(x + (100 * step) / 6, y + (60 * step) / 6);
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
  await expect
    .poll(() => page.evaluate(() => window.notizFake?.canvasElements("Skizze").length ?? 0))
    .toBe(1);

  // A background on lined paper comes along with the template (TPL-08).
  await surface.getByRole("button", { name: "Hintergrund der Leinwand" }).click();
  await page.getByRole("menuitem", { name: "Liniert" }).click();
  await expect(surface.locator("[data-background]")).toHaveAttribute("data-background", "lines");
  await saved(page);

  await pageAction(page, "Skizze", "Als Vorlage speichern");
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Skizze" }).click();
  await expect.poll(() => order(page)).toEqual(["Skizze", "Skizze"]);
  await expect(surface.locator("canvas").first()).toBeVisible();
  await expect(band(page)).toBeHidden();
  await title(page).fill("Kopie");
  await title(page).press("Enter");
  await expect
    .poll(() => page.evaluate(() => window.notizFake?.canvasElements("Kopie").length ?? 0))
    .toBe(1);
  await expect(surface.locator("[data-background]")).toHaveAttribute("data-background", "lines");
  expect(await page.evaluate(() => window.notizFake?.canvasBackground("Kopie"))).toEqual({
    pattern: "lines",
    spacing: 24,
  });

  // The template opens as a canvas with its band.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "„Skizze“ bearbeiten" }).click();
  await expect(band(page)).toBeVisible();
  await expect(surface.locator("canvas").first()).toBeVisible();
});

test("TPL-03 placeholders in title and text are filled when a page is made", async ({ page }) => {
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await expect(overview(page).getByRole("region", { name: "Platzhalter" })).toContainText(
    "{{datum}}",
  );
  await overview(page).getByRole("button", { name: "Neue Vorlage" }).click();
  await page.getByRole("menuitem", { name: "Seite" }).click();
  await expect(editor(page)).toBeVisible();
  await title(page).fill("Besprechung {{datum}}");
  await title(page).press("Enter");
  await page.keyboard.type("KW {{Woche}}, {{unbekannt}}");
  await saved(page);

  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
      new Date(),
    ),
  );
  await page.getByRole("button", { name: "Seite daraus anlegen" }).click();
  await expect(band(page)).toBeHidden();
  await expect(title(page)).toHaveValue(`Besprechung ${today}`);
  await expect(editor(page)).toContainText(/KW \d{1,2}, \{\{unbekannt\}\}/);
  await expect.poll(() => order(page)).toEqual([`Besprechung ${today}`]);
});

test("TPL-05 today's note: made in the journal, opened again, then from the chosen template", async ({
  page,
}) => {
  const [today, weekday] = await page.evaluate(() => [
    new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
      new Date(),
    ),
    new Intl.DateTimeFormat("de-DE", { weekday: "long" }).format(new Date()),
  ]);
  const todayButton = page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Heutige Notiz" });

  // Without a journal, the shortcut makes the area at the top and the note in it, opened in the tree.
  await newPage(page, "Andere");
  await page.keyboard.press("ControlOrMeta+Shift+J");
  await expect(title(page)).toHaveValue(`${weekday}, ${today}`);
  await expect.poll(() => order(page)).toEqual(["Journal", `${weekday}, ${today}`, "Andere"]);
  await expect(todayButton).toHaveAttribute("aria-current", "page");
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.type("Erster Gedanke");
  await saved(page);

  // Elsewhere, the button opens the same note: no second one.
  await item(page, "Andere").click();
  await expect(todayButton).not.toHaveAttribute("aria-current", "page");
  await todayButton.click();
  await expect(title(page)).toHaveValue(`${weekday}, ${today}`);
  await expect(editor(page)).toContainText("Erster Gedanke");
  await expect.poll(() => order(page)).toEqual(["Journal", `${weekday}, ${today}`, "Andere"]);

  // A template for daily notes; with today's note in the trash, the next one comes from it.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "Neue Vorlage" }).click();
  await page.getByRole("menuitem", { name: "Seite" }).click();
  await expect(editor(page)).toBeVisible();
  await title(page).fill("Tag {{wochentag}}");
  await title(page).press("Enter");
  await page.keyboard.type("Aufgaben");
  await saved(page);
  await page.getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByLabel("Vorlage für Tagesnotizen").click();
  await page.getByRole("option", { name: "Tag {{wochentag}}" }).click();
  await expect(overview(page).getByLabel("Vorlage für Tagesnotizen")).toHaveValue(
    "Tag {{wochentag}}",
  );

  await pageAction(page, `${weekday}, ${today}`, "In den Papierkorb");
  await expect.poll(() => order(page)).toEqual(["Journal", "Andere"]);
  await page.keyboard.press("ControlOrMeta+Shift+J");
  await expect(title(page)).toHaveValue(`Tag ${weekday}`);
  await expect(editor(page)).toContainText("Aufgaben");
  await expect.poll(() => order(page)).toEqual(["Journal", `Tag ${weekday}`, "Andere"]);
});

test("TPL-07 a starter template becomes an ordinary template, and pages come from it", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await expect(overview(page)).toContainText("füge eine Startvorlage hinzu");
  await overview(page).getByRole("button", { name: "Startvorlage hinzufügen" }).click();
  await expect(page.getByRole("menuitem")).toHaveText([
    "Aufgabenliste",
    "Tagesnotiz",
    "Besprechung",
    "Leseliste",
  ]);
  await page.getByRole("menuitem", { name: "Besprechung" }).click();
  await expect(page.getByRole("status", { name: "Hinweis" })).toHaveText(
    "Startvorlage angelegt: „Besprechung {{datum}}“",
  );

  // Opened, it is a template like any other: headings and a check list, placeholders kept.
  await overview(page).getByRole("button", { name: "„Besprechung {{datum}}“ bearbeiten" }).click();
  await expect(band(page)).toBeVisible();
  await expect(editor(page).locator("h2")).toHaveText([
    "Wer ist dabei",
    "Tagesordnung",
    "Notizen",
    "Beschlüsse",
    "Aufgaben",
  ]);
  await expect(editor(page).locator('input[type="checkbox"]')).toHaveCount(1);
  await expect(editor(page)).toContainText("{{wochentag}}, {{datum}}, {{uhrzeit}} Uhr");

  // A page from it has today's date and the same blocks.
  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
      new Date(),
    ),
  );
  await page.getByRole("button", { name: "Seite daraus anlegen" }).click();
  await expect(band(page)).toBeHidden();
  await expect(title(page)).toHaveValue(`Besprechung ${today}`);
  await expect(editor(page)).toContainText(today);
  await expect(editor(page).locator("h2")).toHaveCount(5);
  await editor(page).locator('input[type="checkbox"]').check();
  await saved(page);
  await expect.poll(() => order(page)).toEqual([`Besprechung ${today}`]);
});

test("TPL-06 a content button puts the content of a template below it, placeholders filled", async ({
  page,
}) => {
  await newPage(page, "Tagesblock");
  await editor(page).click();
  await page.keyboard.type("Notiz vom {{datum}}");
  await saved(page);
  await pageAction(page, "Tagesblock", "Als Vorlage speichern");
  await expect(page.getByRole("status", { name: "Hinweis" })).toHaveText(
    "Als Vorlage gespeichert: „Tagesblock“",
  );

  // From the insert menu: the new button asks for its label and template at once.
  await newPage(page, "Journal");
  await editor(page).click();
  await page.keyboard.type("/inhalts-schalt");
  await page.keyboard.press("Enter");
  const label = page.getByRole("textbox", { name: "Beschriftung" });
  await expect(label).toBeFocused();
  await label.fill("Tag beginnen");
  await page.getByRole("combobox", { name: "Vorlage" }).click();
  await page.getByRole("option", { name: "Tagesblock" }).click();
  await page.getByRole("button", { name: "Fertig" }).click();
  const button = editor(page).getByRole("button", { name: "Tag beginnen" });
  await expect(button).toBeVisible();

  const today = await page.evaluate(() =>
    new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }).format(
      new Date(),
    ),
  );
  const inserted = editor(page).getByText(`Notiz vom ${today}`);
  await button.click();
  await expect(inserted).toHaveCount(1);
  await saved(page);
  await button.click();
  await expect(inserted).toHaveCount(2);
  // One click is one step of undo; the button stays.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(inserted).toHaveCount(1);
  await expect(button).toBeVisible();
  await saved(page);

  // With its template in the trash the button says so and puts nothing in.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "Aktionen für „Tagesblock“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect(overview(page)).toContainText("Noch keine Vorlagen.");
  await item(page, "Journal").click();
  await button.click();
  await expect(page.getByRole("status", { name: "Hinweis" })).toHaveText(
    "Die Vorlage dieser Schaltfläche gibt es nicht mehr oder sie liegt im Papierkorb.",
  );
  await expect(inserted).toHaveCount(1);
});

test("TPL-04 a template makes pages on its schedule, and missed days are made up", async ({
  page,
}) => {
  // Monday, 16 November 2026; the clock stands still, timers keep running.
  await page.clock.setFixedTime(new Date(2026, 10, 16, 9, 0));
  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await newPage(page, "Rückblicke");
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page).getByRole("button", { name: "Startvorlage hinzufügen" }).click();
  await page.getByRole("menuitem", { name: "Besprechung" }).click();

  // Daily, below "Rückblicke": today's page comes at once.
  await overview(page)
    .getByRole("button", { name: "Aktionen für „Besprechung {{datum}}“" })
    .click();
  await page.getByRole("menuitem", { name: "Zeitplan …" }).click();
  const dialog = page.getByRole("dialog", { name: "Zeitplan für „Besprechung {{datum}}“" });
  await dialog.getByText("Täglich", { exact: true }).click();
  await dialog.getByRole("combobox", { name: "Anlegen unter" }).click();
  await page.getByRole("option", { name: "Rückblicke" }).click();
  await expect(dialog).toContainText("Nächster Termin: heute");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  const notice = page.getByRole("status", { name: "Hinweis" });
  await expect(notice).toHaveText("Nach Zeitplan aus Vorlagen angelegt: 1");
  await expect(overview(page)).toContainText("Zeitplan: Täglich");
  await item(page, "Rückblicke").focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => order(page)).toEqual(["Rückblicke", "Besprechung 16.11.2026"]);

  // Three days later (the computer slept): the missed days come, the newest at the top.
  await page.clock.setFixedTime(new Date(2026, 10, 19, 8, 0));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(notice).toHaveText("Nach Zeitplan aus Vorlagen angelegt: 3");
  await expect
    .poll(() => order(page))
    .toEqual([
      "Rückblicke",
      "Besprechung 19.11.2026",
      "Besprechung 18.11.2026",
      "Besprechung 17.11.2026",
      "Besprechung 16.11.2026",
    ]);
  await item(page, "Besprechung 17.11.2026").click();
  await expect(editor(page)).toContainText("Dienstag, 17.11.2026");

  // The dialog names the next day; without the schedule nothing more comes.
  await page.getByRole("button", { name: "Seite aus Vorlage …" }).click();
  await picker(page).getByRole("button", { name: "Alle Vorlagen" }).click();
  await overview(page)
    .getByRole("button", { name: "Aktionen für „Besprechung {{datum}}“" })
    .click();
  await page.getByRole("menuitem", { name: "Zeitplan …" }).click();
  await expect(dialog).toContainText("Nächster Termin: Freitag, 20. November 2026");
  await dialog.getByRole("button", { name: "Zeitplan entfernen" }).click();
  await expect(overview(page)).not.toContainText("Zeitplan:");
  await page.clock.setFixedTime(new Date(2026, 10, 20, 8, 0));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(500);
  await expect(tree(page).getByRole("treeitem")).toHaveCount(5);
});
