import { expect, type Page, test } from "@playwright/test";

// What the start did (BH-SAVE-07, DS-T06) and the integrity check in the background (D-63).

const notice = (page: Page) => page.getByRole("alert", { name: "Beim Start wiederhergestellt" });
const check = (page: Page) => page.getByRole("alert", { name: "Prüfung der Datenbank" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("BH-SAVE-07 the start tells once what was restored", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "fake.startupNotice",
      JSON.stringify({
        damagedFiles: "/Notizen/recovered/2026-10-28T06-00-00-damaged",
        restoredBackupAt: Date.UTC(2026, 9, 28, 5, 0),
        databaseWasMissing: false,
        replayedChanges: 3,
        replayProblem: null,
        salvagedPages: 4,
        unreadablePages: 2,
        unreadableTitles: ["Reiseplan", ""],
        treeUnreadable: false,
        salvageProblem: null,
      }),
    ),
  );
  await page.reload();
  await expect(notice(page)).toContainText("war beschädigt");
  await expect(notice(page)).toContainText("Backup vom 28.10.2026");
  await expect(notice(page)).toContainText("Änderungen aus dem Notfall-Journal übernommen: 3.");
  // M5-10: what was still readable in the damaged file, and what was not.
  await expect(notice(page)).toContainText("Aus der beschädigten Datei gerettet: 4 Seiten");
  await expect(notice(page)).toContainText("In der beschädigten Datei nicht lesbar: 2 Seiten.");
  await expect(notice(page)).toContainText("Betroffen: „Reiseplan“, „Ohne Titel“.");
  await expect(notice(page)).toContainText("/Notizen/recovered/2026-10-28T06-00-00-damaged");
  await notice(page).getByRole("button", { name: "Verstanden" }).click();
  await expect(notice(page)).toBeHidden();
  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await expect(notice(page)).toBeHidden();
});

test("D-63 damage found after the start: the window reloads with the restored state", async ({
  page,
}) => {
  const reloaded = page.waitForEvent("load");
  await page.evaluate(() => window.notizFake?.integrity("recovered"));
  await reloaded;
  await expect(notice(page)).toContainText("war beschädigt");
  await expect(notice(page)).toContainText("Änderungen aus dem Notfall-Journal übernommen: 2.");
});

test("D-63 a check that fails is shown and asks for a restart", async ({ page }) => {
  await page.evaluate(() => window.notizFake?.integrity("failed"));
  await expect(check(page)).toContainText("disk I/O error");
  await expect(check(page)).toContainText("Bitte starte al:turing neu.");
});
