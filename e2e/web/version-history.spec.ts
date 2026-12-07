import { expect, type Page, test } from "@playwright/test";

// Version history (OFF-03, BH-SAVE-08, D-21, DS-T17).

async function newPage(page: Page, title: string, text: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(text);
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const dialog = (page: Page) => page.getByRole("dialog", { name: "Versionsverlauf" });
const entries = (page: Page) =>
  dialog(page).getByRole("navigation", { name: "Versionen" }).getByRole("button");
const preview = (page: Page) => dialog(page).getByRole("region", { name: "Vorschau" });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const openHistory = (page: Page) => page.getByRole("button", { name: "Versionsverlauf" }).click();

/**
 * Puts the cursor at the end of a line. Set through the page's selection, because the keys for
 * "end of line" differ between macOS, Windows and Linux.
 */
async function cursorToEnd(page: Page, text: string) {
  await editor(page)
    .getByText(text, { exact: true })
    .evaluate((line) => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let last: Node | null = null;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) last = node;
      if (!last?.textContent) throw new Error("no text in the line");
      line.closest<HTMLElement>("[contenteditable=true]")?.focus();
      window.getSelection()?.collapse(last, last.textContent.length);
    });
  // The editor takes over the page's selection on the next "selectionchange" event.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DS-T17 a named version is previewed and restored; the state before stays", async ({
  page,
}) => {
  await newPage(page, "Bericht", "Erste Fassung");
  await saved(page);
  await openHistory(page);
  await expect(entries(page)).toHaveText(["Aktueller Stand"]);
  await expect(dialog(page).getByText(/Noch keine früheren Versionen/)).toBeVisible();
  await dialog(page).getByRole("textbox", { name: "Aktuellen Stand benennen" }).fill("Entwurf 1");
  await dialog(page).getByRole("button", { name: "Als Version speichern" }).click();
  await expect(entries(page).nth(1)).toContainText("Entwurf 1");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toBeHidden();

  // A later change that is not saved yet when the restore starts.
  // Clicking right of the text puts the cursor at the end of the line.
  const line = editor(page).getByText("Erste Fassung");
  const box = await line.boundingBox();
  if (!box) throw new Error("text not visible");
  await line.click({ position: { x: box.width - 2, y: box.height / 2 } });
  await page.keyboard.type(" mit Nachtrag");
  await expect(editor(page)).toHaveText("Erste Fassung mit Nachtrag");
  await openHistory(page);
  await entries(page).filter({ hasText: "Entwurf 1" }).click();
  await expect(preview(page)).toContainText("Erste Fassung");
  await expect(preview(page)).not.toContainText("Nachtrag");
  await dialog(page).getByRole("button", { name: "Diese Version wiederherstellen" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(editor(page)).toHaveText("Erste Fassung");
  await saved(page);

  await openHistory(page);
  await expect(entries(page).nth(1)).toContainText("Vor einer Wiederherstellung");
  await entries(page).nth(1).click();
  await expect(preview(page)).toContainText("Erste Fassung mit Nachtrag");
});

test("BH-SAVE-08 leaving a changed page stores an automatic version", async ({ page }) => {
  await newPage(page, "Einkauf", "Milch");
  await saved(page);
  await newPage(page, "Garten", "Beete");
  await saved(page);
  const einkauf = page.getByRole("treeitem", { name: "Einkauf" });
  await einkauf.click();
  await openHistory(page);
  await expect(entries(page)).toHaveCount(2);
  await expect(entries(page).nth(1)).toContainText("Automatisch gesichert");
  await page.keyboard.press("Escape");

  // Leaving again without a change stores nothing new.
  await page.getByRole("treeitem", { name: "Garten" }).click();
  await einkauf.click();
  await openHistory(page);
  await expect(entries(page)).toHaveCount(2);
});

test("OFF-03 two states are compared side by side and single blocks come back", async ({
  page,
}) => {
  await newPage(page, "Umzug", "Der Umzug ist am Dienstag.");
  for (const line of ["Kartons besorgen", "Helfer fragen", "Schlüssel abgeben"]) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await saved(page);
  await openHistory(page);
  await dialog(page).getByRole("textbox", { name: "Aktuellen Stand benennen" }).fill("Plan");
  await dialog(page).getByRole("button", { name: "Als Version speichern" }).click();
  await expect(entries(page).nth(1)).toContainText("Plan");
  await page.keyboard.press("Escape");

  // Later: one word changed, one block gone, one new block. Typed key by key, like a person.
  await cursorToEnd(page, "Der Umzug ist am Dienstag.");
  for (let k = 0; k < "Dienstag.".length; k++) await page.keyboard.press("Backspace");
  await page.keyboard.type("Mittwoch.");
  await cursorToEnd(page, "Helfer fragen");
  // The text, then the empty block itself.
  for (let k = 0; k <= "Helfer fragen".length; k++) await page.keyboard.press("Backspace");
  await cursorToEnd(page, "Schlüssel abgeben");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Umzugswagen mieten");
  await expect(editor(page)).toHaveText(
    "Der Umzug ist am Mittwoch.Kartons besorgenSchlüssel abgebenUmzugswagen mieten",
  );
  await saved(page);

  await openHistory(page);
  // The switch's radio buttons are hidden behind their labels, as in every segmented control.
  await dialog(page).getByText("Vergleichen", { exact: true }).click();
  await expect(dialog(page).getByRole("radio", { name: "Vergleichen" })).toBeChecked();
  // Comparing starts with the newest version against the current state.
  await expect(entries(page).nth(1)).toHaveAttribute("aria-pressed", "true");
  const table = dialog(page).getByRole("table", { name: "Vergleich zweier Stände" });
  await expect(dialog(page).getByRole("status")).toHaveText("1 geändert · 1 entfernt · 1 neu");
  const changed = table.locator('tr[data-status="changed"]');
  await expect(changed.locator("del")).toHaveText("Dienstag");
  await expect(changed.locator("ins")).toHaveText("Mittwoch");
  await expect(table.locator('tr[data-status="added"]')).toContainText("Umzugswagen mieten");
  const removed = table.locator('tr[data-status="removed"]');
  await expect(removed).toContainText("Helfer fragen");
  await page.screenshot({ path: test.info().outputPath("compare.png") });

  // Bringing the removed block back puts it where it was; the state before stays as a version.
  await removed.getByRole("button", { name: "Zurückholen" }).click();
  await expect(dialog(page).getByRole("status")).toHaveText("1 geändert · 1 neu");
  await expect(entries(page).nth(1)).toContainText("Vor einer Wiederherstellung");
  await changed.getByRole("button", { name: "Zurückholen" }).click();
  await expect(dialog(page).getByRole("status")).toHaveText("1 neu");
  // Only one version "before restore" for both blocks.
  await expect(entries(page)).toHaveCount(3);

  // Two older states can be compared too; bringing back only goes into the current state.
  await entries(page).filter({ hasText: "Plan" }).click();
  await dialog(page).getByLabel("Vergleichen mit").click();
  await page.getByRole("option", { name: /Vor einer Wiederherstellung/ }).click();
  await expect(dialog(page).getByRole("status")).toHaveText("1 geändert · 1 entfernt · 1 neu");
  await expect(table.getByRole("button", { name: "Zurückholen" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveText(
    [
      "Der Umzug ist am Dienstag.",
      "Kartons besorgen",
      "Helfer fragen",
      "Schlüssel abgeben",
      "Umzugswagen mieten",
    ].join(""),
  );
  await saved(page);
});
