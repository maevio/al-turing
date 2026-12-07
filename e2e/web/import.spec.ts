import { expect, type Page, test } from "@playwright/test";

// The frame of an import (M9-1: IO-10, BH-BIG-10, BH-UR-12; D-83). What a file holds is the core's part
// (crates/notiz-core/tests/import.rs); here the fake backend plays it.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const importStatus = (page: Page) =>
  page.getByRole("contentinfo").getByRole("status", { name: "Import" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor:visible");

async function startImport(page: Page) {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const dialog = page.getByRole("dialog", { name: "Einstellungen" });
  await dialog.getByRole("tab", { name: "Export und Import" }).click();
  await dialog.getByRole("button", { name: /Markdown-Archiv importieren/ }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    // A second per step: long enough to watch, write and cancel even on a slow CI machine.
    localStorage.setItem("fake.importStepMs", "1000");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = tree(page).getByRole("textbox");
  await title.fill("Notiz");
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();
});

test("BH-BIG-10 one writes on while it runs; it lands below its own page with the report", async ({
  page,
}) => {
  await startImport(page);
  await expect(importStatus(page)).toContainText(/von 5 gelesen/);
  await editor(page).click();
  await page.keyboard.type("Geschrieben während des Imports");
  await expect(importStatus(page)).toContainText(/Import fertig: 1 Seiten, 1 Hinweise/, {
    timeout: 30_000,
  });

  // It does not push itself in front of what one is writing.
  const root = tree(page).getByRole("treeitem", { name: /Import: Beispiel\.zip/ });
  await expect(root).toBeVisible();
  await expect(editor(page)).toContainText("Geschrieben während des Imports");
  await importStatus(page).getByRole("button", { name: "Öffnen" }).click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue(
    "Import: Beispiel.zip",
  );
  await expect(editor(page)).toContainText("Nicht oder nur teilweise übernommen");
  await expect(editor(page)).toContainText("Seite.md: Bild fehlt");
  await tree(page).getByText("Notiz").click();
  await expect(editor(page)).toContainText("Geschrieben während des Imports");
});

test("cancelling leaves nothing behind", async ({ page }) => {
  await startImport(page);
  await importStatus(page).getByRole("button", { name: "Abbrechen" }).click();
  await expect(importStatus(page)).toContainText("Import abgebrochen", { timeout: 30_000 });
  await expect(tree(page).getByRole("treeitem")).toHaveCount(1);
  await importStatus(page).getByRole("button", { name: "Schließen" }).click();
  await expect(importStatus(page)).toHaveCount(0);
});

test("a failed import says so, and nothing has changed", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("fake.importFails", "1"));
  await startImport(page);
  const alert = page.getByRole("contentinfo").getByRole("alert", { name: "Import" });
  await expect(alert).toContainText("fehlgeschlagen", { timeout: 10_000 });
  await expect(alert).toContainText("archive: damaged");
  await expect(tree(page).getByRole("treeitem")).toHaveCount(1);
});

test("BH-UR-12 undoing asks first, puts the whole import into the trash, and it can come back", async ({
  page,
}) => {
  await startImport(page);
  await expect(importStatus(page)).toContainText("Import fertig", { timeout: 10_000 });
  const root = tree(page).getByRole("treeitem", { name: /Import: Beispiel\.zip/ });
  await expect(root).toBeVisible();
  await importStatus(page).getByRole("button", { name: "Öffnen" }).click();

  await page.getByRole("button", { name: "Diesen Import rückgängig machen" }).click();
  const asking = page.getByRole("dialog", { name: "Import rückgängig machen?" });
  await asking.getByRole("button", { name: "Behalten" }).click();
  await expect(root).toBeVisible();

  await page.getByRole("button", { name: "Diesen Import rückgängig machen" }).click();
  await asking.getByRole("button", { name: "In den Papierkorb" }).click();
  await expect(root).toHaveCount(0);
  await expect(tree(page).getByRole("treeitem", { name: "Notiz" })).toBeVisible();
  await expect(tree(page).getByRole("treeitem")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Papierkorb \(1\)/ })).toBeVisible();

  await page.getByRole("button", { name: /Papierkorb/ }).click();
  await page
    .getByRole("button", { name: /wiederherstellen/i })
    .first()
    .click();
  await page.keyboard.press("Escape");
  await expect(root).toBeVisible();
});

test("an ordinary page offers no undoing of an import", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Diesen Import rückgängig machen" })).toHaveCount(
    0,
  );
});
