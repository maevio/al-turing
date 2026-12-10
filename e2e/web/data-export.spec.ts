import { expect, type Page, test } from "@playwright/test";

// Export and import of the whole workspace (IO-15) through the UI. The archive format itself and
// the byte-identical round trip (DS-T18) are tested in the Rust core (crates/notiz-core/tests).

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const dialog = (page: Page) => page.getByRole("dialog", { name: "Export und Import" });

/** Export and import live in the settings (M5-4). */
async function useMenu(
  page: Page,
  item:
    | "Alles exportieren …"
    | "Export importieren …"
    | "Alles als Markdown exportieren …"
    | "Alles als HTML exportieren …",
) {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: "Export und Import" }).click();
  await settings.getByRole("button", { name: item }).click();
}

/** Closes the result and then the settings below it. */
async function closeResult(page: Page) {
  await dialog(page).getByRole("button", { name: "Schließen" }).click();
  // Escape belongs to the dialog on top until it has gone (the focus is still in it until then).
  await expect(dialog(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Einstellungen" })).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
});

test("IO-15 an export imported into an empty workspace brings the pages back", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("fake.lastExport"));
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Rezept");
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Kürbissuppe mit Ingwer");
  await expect(editor(page)).toHaveText("Kürbissuppe mit Ingwer");
  await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

  await useMenu(page, "Alles exportieren …");
  await expect(dialog(page)).toContainText("Export gespeichert – Seiten: 1, Anhänge: 0");
  await expect(dialog(page)).toContainText(/alturing-Export-\d{4}-\d{2}-\d{2}\.zip/);
  await closeResult(page);

  // While the workspace has pages, importing is refused before anything happens.
  await useMenu(page, "Export importieren …");
  await expect(dialog(page)).toContainText("nur in einen leeren Arbeitsbereich");
  await closeResult(page);

  // Web mode forgets everything on reload: an empty workspace, as on a new computer.
  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await useMenu(page, "Export importieren …");
  await expect(dialog(page)).toContainText("Import abgeschlossen – Seiten: 1, Anhänge: 0");
  await closeResult(page);
  await page.getByRole("treeitem", { name: "Rezept" }).click();
  await expect(editor(page)).toHaveText("Kürbissuppe mit Ingwer");
});

test("IO-11 IO-13 Markdown and HTML of everything or of one page with its sub-pages", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  for (const title of ["Haushalt", "Garten"]) {
    await page
      .getByRole("navigation", { name: "Seitenleiste" })
      .getByRole("button", { name: "Neue Seite" })
      .click();
    const input = page.getByRole("textbox", { name: "Neuer Titel" });
    await input.fill(title);
    await input.press("Enter");
  }
  const tree = page.getByRole("tree", { name: "Seitenbaum" });
  await tree.getByRole("treeitem", { name: "Haushalt" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Haushalt“" }).click();
  await page.getByRole("menuitem", { name: "Unterseite anlegen" }).click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Küche");
  await input.press("Enter");

  await useMenu(page, "Alles als Markdown exportieren …");
  await expect(dialog(page)).toContainText("Markdown gespeichert – Seiten: 3");
  await expect(dialog(page)).toContainText(/alturing-Markdown-\d{4}-\d{2}-\d{2}\.zip/);
  await closeResult(page);

  await tree.getByRole("treeitem", { name: "Haushalt" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Haushalt“" }).click();
  await page.getByRole("menuitem", { name: "Als Markdown exportieren …" }).click();
  await expect(dialog(page)).toContainText("Markdown gespeichert – Seiten: 2");
  await expect(dialog(page)).toContainText(/Haushalt-Markdown-/);
  await closeResult(page);

  // The HTML export (IO-13, D-147) is offered in the same places.
  await useMenu(page, "Alles als HTML exportieren …");
  await expect(dialog(page)).toContainText("HTML gespeichert – Seiten: 3");
  await expect(dialog(page)).toContainText(/alturing-HTML-\d{4}-\d{2}-\d{2}\.zip/);
  await closeResult(page);
  await tree.getByRole("treeitem", { name: "Haushalt" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Haushalt“" }).click();
  await page.getByRole("menuitem", { name: "Als HTML exportieren …" }).click();
  await expect(dialog(page)).toContainText("HTML gespeichert – Seiten: 2");
  await expect(dialog(page)).toContainText(/Haushalt-HTML-/);
});
