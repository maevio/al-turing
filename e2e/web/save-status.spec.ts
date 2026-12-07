import { expect, type Page, test } from "@playwright/test";

// Save status and failures (OFF-12, BH-SAVE-04, BH-SAVE-05) with the fake backend's failure mode.

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const status = (page: Page) => page.getByRole("contentinfo").getByRole("status");
const problem = (page: Page) => page.getByRole("alert");

/** Makes the fake backend fail every save with this error kind ("journal": journal-only). */
async function failSaves(page: Page, kind: string | null) {
  await page.evaluate((value) => {
    if (value) localStorage.setItem("fake.saveFailure", value);
    else localStorage.removeItem("fake.saveFailure");
  }, kind);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    // Storage checks reopen pages from the backend; keep no hidden pages (BH-UR-06) around.
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
});

test("OFF-12 the status bar shows the save state and the last backup", async ({ page }) => {
  await page.goto("/");
  await expect(status(page)).toHaveText("Alle Änderungen gespeichert");
  await expect(page.getByRole("contentinfo")).toContainText("Noch kein Backup");

  await page.evaluate(() =>
    localStorage.setItem("fake.lastBackupAt", String(Date.UTC(2026, 9, 26, 18, 30))),
  );
  await page.reload();
  await expect(page.getByRole("contentinfo")).toContainText("Letztes Backup: 26.10.2026");
});

test("D-125 a failed backup shows in the status bar and leads to the backup settings", async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem("fake.backupProblem", "Der zweite Ort ist nicht erreichbar."),
  );
  await page.goto("/");
  // The save state stays as it is: the data itself is saved.
  await expect(status(page)).toHaveText("Alle Änderungen gespeichert");
  const warning = page
    .getByRole("contentinfo")
    .getByRole("button", { name: /^Backup fehlgeschlagen: Der zweite Ort ist nicht erreichbar\./ });
  await expect(warning).toHaveText("Backup fehlgeschlagen");

  await warning.click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await expect(settings.getByRole("tab", { name: "Backups" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(settings.getByRole("alert")).toHaveText(
    "Letztes automatisches Backup: Der zweite Ort ist nicht erreichbar.",
  );
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();

  // Backup works again: the warning gives way to the date of the last backup.
  await page.evaluate(() => localStorage.removeItem("fake.backupProblem"));
  await page.keyboard.press("ControlOrMeta+,");
  await expect(settings.getByRole("tab", { name: "Darstellung" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await settings.getByRole("tab", { name: "Backups" }).click();
  await settings.getByRole("button", { name: "Jetzt sichern" }).click();
  await page.keyboard.press("Escape");
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole("contentinfo")).toContainText("Letztes Backup:");
});

test("BH-SAVE-05 a failing save shows cause and remedy until it works again", async ({ page }) => {
  await page.goto("/");
  await newPage(page, "Wichtig");
  await expect(editor(page)).toBeFocused();
  await failSaves(page, "diskFull");
  await page.keyboard.type("Nicht verlieren");

  await expect(status(page)).toHaveText("Speichern fehlgeschlagen – neuer Versuch läuft");
  await expect(problem(page)).toContainText("Änderungen konnten nicht gespeichert werden");
  await expect(problem(page)).toContainText("Ursache: Der Datenträger ist voll.");
  await expect(problem(page)).toContainText("Abhilfe: Gib Speicherplatz frei");
  // It cannot be closed while saving still fails.
  await expect(problem(page).getByRole("button", { name: "Schließen" })).toHaveCount(0);
  await page.waitForTimeout(1500);
  await expect(problem(page)).toBeVisible();

  // Space freed: the next automatic attempt succeeds, nothing was lost.
  await failSaves(page, null);
  await expect(status(page)).toHaveText("Alle Änderungen gespeichert", { timeout: 15_000 });
  await expect(problem(page)).toContainText("Speichern funktioniert wieder.");
  await problem(page).getByRole("button", { name: "Schließen" }).click();
  await expect(problem(page)).toHaveCount(0);

  await newPage(page, "Andere");
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: "Wichtig" })
    .click();
  await expect(editor(page)).toContainText("Nicht verlieren");
});

test("BH-SAVE-05 a journal-only save is reported and stays visible", async ({ page }) => {
  await page.goto("/");
  await newPage(page, "Journal");
  await expect(editor(page)).toBeFocused();
  await failSaves(page, "journal");
  await page.keyboard.type("Gesichert");
  await expect(status(page)).toHaveText("Im Notfall-Journal gesichert");
  await expect(problem(page)).toContainText("Notfall-Journal");
  await expect(problem(page)).toContainText("beim nächsten Start übernommen");

  // Switching pages does not make the notice disappear.
  await newPage(page, "Weiter");
  await expect(problem(page)).toBeVisible();
});

test("BH-SAVE-05 unsaved changes can be saved to a file", async ({ page }) => {
  const files: string[] = [];
  page.on("console", (message) => {
    if (message.text().startsWith("[fake] save_rescue_file ")) files.push(message.text());
  });
  await page.goto("/");
  await newPage(page, "Rettung");
  await expect(editor(page)).toBeFocused();
  await failSaves(page, "permissionDenied");
  await page.keyboard.type("Wertvoller Text");
  await expect(problem(page)).toContainText("Die App darf nicht in ihren Datenordner schreiben.");

  await problem(page)
    .getByRole("button", { name: "Ungespeicherte Änderungen als Datei sichern" })
    .click();
  await expect(problem(page)).toContainText("Gesichert in /fake/alturing-Sicherung");
  expect(files).toHaveLength(1);
  const file = files[0] ?? "";
  expect(file).toMatch(/alturing-Sicherung \d{4}-\d{2}-\d{2} \d{2}-\d{2}\.md/);
  expect(file).toContain("## Rettung");
  expect(file).toContain("Wertvoller Text");
  expect(file).toContain("blattwerk-recovery v1");
});
