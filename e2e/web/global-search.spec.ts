import { expect, type Page, test } from "@playwright/test";

// Global search (SR-01, SR-03, SR-04, SR-06, SR-07, KB-03, BH-FOC-10).

async function newPage(page: Page, title: string, lines: string[]) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(editor(page)).toBeFocused();
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
}

async function pageAction(page: Page, title: string, action: string) {
  await tree(page).getByRole("treeitem", { name: title, exact: true }).hover();
  await page.getByRole("button", { name: `Aktionen für „${title}“` }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

/** Chooses in one of the filters under the search field; the focus goes back to the field. */
async function chooseFilter(page: Page, filter: string, option: string) {
  await page.getByRole("combobox", { name: filter }).click();
  await page.getByRole("listbox", { name: filter }).getByRole("option", { name: option }).click();
  await expect(searchField(page)).toBeFocused();
}

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const searchField = (page: Page) => page.getByRole("combobox", { name: "Suchen" });
const options = (page: Page) => page.getByRole("listbox", { name: "Treffer" }).getByRole("option");
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const selection = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  // The hit lies far below the start of the page, out of view when the page opens.
  const filler = Array.from({ length: 40 }, (_, index) => `Zeile ${index + 1}`);
  await newPage(page, "Einkauf", ["Milch und Brot", ...filler, "Neuer Kühlschrank für die Küche"]);
  await newPage(page, "Kühlschrank reparieren", ["Techniker anrufen"]);
  await newPage(page, "Alt", ["Kühlschrank aus dem Keller"]);
  await saved(page);
});

test("KB-03 finds words in titles and text and opens the page at the hit", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("kuehlschrank");

  // Title hits first (SR-03); every result with path and excerpt, hits marked (SR-04 spellings).
  await expect(options(page)).toHaveCount(3);
  await expect(options(page).first()).toContainText("Kühlschrank reparieren");
  const einkauf = options(page).filter({ hasText: "Einkauf" });
  await expect(einkauf).toContainText("Neuer Kühlschrank für die Küche");
  await expect(einkauf.locator('[class*="mark"]')).toHaveText(["Kühlschrank"]);

  await einkauf.hover();
  await page.keyboard.press("Enter");
  await expect(searchField(page)).toBeHidden();
  await expect(openTitle(page)).toHaveValue("Einkauf");
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selection(page)).toBe("Kühlschrank");
  await expect(editor(page).getByText("Neuer Kühlschrank für die Küche")).toBeInViewport();
});

test("SR-06 a minus leaves out pages, titel: searches titles only", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchField(page)).toBeFocused();
  await expect(page.getByRole("listbox", { name: "Treffer" })).toContainText("-Wort lässt");
  const titles = options(page).locator('[class*="optionTitle"]');

  await page.keyboard.type("kuehlschrank -keller");
  await expect(titles).toHaveText(["Kühlschrank reparieren", "Einkauf"]);
  await searchField(page).fill("kuehlschrank -„aus dem Keller“");
  await expect(titles).toHaveText(["Kühlschrank reparieren", "Einkauf"]);
  await searchField(page).fill("titel:kuehlschrank");
  await expect(titles).toHaveText(["Kühlschrank reparieren"]);

  // Left out by title only: "Alt" stays although its text names the cellar, which is not marked.
  await searchField(page).fill("kuehlschrank -titel:keller");
  await expect(options(page)).toHaveCount(3);
  const alt = options(page).filter({ hasText: "Keller" });
  await expect(alt.locator('[class*="mark"]')).toHaveText(["Kühlschrank"]);
  await alt.hover();
  await page.keyboard.press("Enter");
  await expect(openTitle(page)).toHaveValue("Alt");
  await expect.poll(() => selection(page)).toBe("Kühlschrank");
});

test("SR-07 filters narrow the search to a place, a kind or a period", async ({ page }) => {
  await pageAction(page, "Kühlschrank reparieren", "Unterseite anlegen");
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Ersatzteile Kühlschrank");
  await title.press("Enter");
  await expect(openTitle(page)).toHaveValue("Ersatzteile Kühlschrank");
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  const canvasTitle = tree(page).getByRole("textbox");
  await canvasTitle.fill("Kühlschrank Skizze");
  await canvasTitle.press("Enter");
  await saved(page);

  // The places offered are the open page and the pages above it.
  await tree(page).getByRole("treeitem", { name: "Ersatzteile Kühlschrank" }).click();
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await page.keyboard.type("kuehlschrank");
  await expect(options(page)).toHaveCount(5);
  await chooseFilter(page, "Ort", "In „Kühlschrank reparieren“");
  const titles = options(page).locator('[class*="optionTitle"]');
  await expect(titles).toHaveCount(2);
  await expect(titles.filter({ hasText: /^Ersatzteile Kühlschrank$/ })).toHaveCount(1);
  await expect(titles.filter({ hasText: /^Kühlschrank reparieren$/ })).toHaveCount(1);

  await chooseFilter(page, "Ort", "Überall");
  await chooseFilter(page, "Art", "Leinwände");
  await expect(titles).toHaveText(["Kühlschrank Skizze"]);
  // Everything here was made today.
  await chooseFilter(page, "Art", "Alle Arten");
  await chooseFilter(page, "Zeitraum", "Erstellt: heute");
  await expect(options(page)).toHaveCount(5);

  // No hits with filters: the way back is right there.
  await chooseFilter(page, "Art", "Sammlungen");
  await expect(page.getByText("Keine Treffer mit diesen Filtern")).toBeVisible();
  await page.getByRole("button", { name: "Filter zurücksetzen" }).click();
  await expect(searchField(page)).toBeFocused();
  await expect(options(page)).toHaveCount(5);
  await expect(page.getByRole("combobox", { name: "Zeitraum" })).toHaveValue("Jederzeit");

  // Every search starts without filters.
  await chooseFilter(page, "Art", "Seiten");
  await expect(options(page)).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(searchField(page)).toBeHidden();
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(page.getByRole("combobox", { name: "Art" })).toHaveValue("Alle Arten");
});

test("Enter right after typing opens the best hit", async ({ page }) => {
  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("Techn");
  await page.keyboard.press("Enter");
  await expect(openTitle(page)).toHaveValue("Kühlschrank reparieren");
  await expect.poll(() => selection(page)).toBe("Techniker");
});

test("pages in the trash stay out; Escape returns the focus", async ({ page }) => {
  const alt = tree(page).getByRole("treeitem", { name: "Alt" });
  await alt.hover();
  await page.getByRole("button", { name: "Aktionen für „Alt“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await saved(page);

  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("keller");
  await expect(page.getByText("Keine Treffer")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(searchField(page)).toBeHidden();
  await expect(editor(page)).toBeFocused();

  // The command palette offers the same search as a command.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("durchsuchen");
  await page.keyboard.press("Enter");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("kuehl");
  await expect(options(page)).toHaveCount(2);
});
