import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

// Settings (SET-01, SET-06, SET-10). Folder dialogs and file operations are the core's (tested in
// crates/notiz-core/tests/settings_storage.rs); here the UI flows run against the fake backend.

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const settings = (page: Page) => page.getByRole("dialog", { name: "Einstellungen" });
const backupList = (page: Page) =>
  settings(page).getByRole("list", { name: "Vorhandene Backups" }).getByRole("listitem");

async function openTab(page: Page, tab: string) {
  await settings(page).getByRole("tab", { name: tab }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
    localStorage.removeItem("fake.locationCheck");
    localStorage.removeItem("fake.inventory");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("SET-01 the storage location is shown and a cloud folder is warned about before moving", async ({
  page,
}) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "fake.locationCheck",
      JSON.stringify({
        path: "/Users/test/Dropbox/alturing",
        location: { kind: "cloudSync", service: "Dropbox" },
        problem: null,
      }),
    ),
  );
  await page.keyboard.press("ControlOrMeta+,");
  await expect(settings(page)).toBeVisible();
  await openTab(page, "Arbeitsbereich");
  await expect(settings(page)).toContainText("/fake/Application Support/workspaces/default");
  await expect(settings(page)).toContainText("Ordner auf diesem Computer");

  await settings(page).getByRole("button", { name: "Speicherort ändern …" }).click();
  const check = settings(page).getByRole("group", { name: "Neuer Speicherort" });
  await expect(check).toContainText("/Users/test/Dropbox/alturing");
  await expect(check).toContainText("Ordner von Dropbox");
  await expect(check).toContainText("Achtung: Ein Sync-Dienst");
  await check.getByRole("button", { name: "Hierhin verschieben" }).click();
  await expect(settings(page).getByRole("status")).toContainText(
    "liegt jetzt in /fake/Neuer Ort/alturing",
  );
  await expect(settings(page).getByRole("status")).toContainText("ist unverändert");
  await expect(
    settings(page).getByRole("button", { name: "Arbeitsbereich neu laden" }),
  ).toBeVisible();
});

test("SET-01 a folder that already holds data is refused", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "fake.locationCheck",
      JSON.stringify({
        path: "/Users/test/Notizen/alturing",
        location: { kind: "local" },
        problem: "notEmpty",
      }),
    ),
  );
  await page.getByRole("button", { name: "Einstellungen" }).click();
  await openTab(page, "Arbeitsbereich");
  await settings(page).getByRole("button", { name: "Speicherort ändern …" }).click();
  await expect(settings(page).getByRole("alert")).toContainText("schon einen Ordner");
  await expect(settings(page).getByRole("button", { name: "Hierhin verschieben" })).toHaveCount(0);
});

test("SET-06 back up now, check a backup, second place, interval and restore", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Wichtig");
  await title.press("Enter");

  await page.getByRole("button", { name: "Einstellungen" }).click();
  await openTab(page, "Backups");
  await expect(settings(page)).toContainText("Noch keine Backups.");
  await settings(page).getByRole("button", { name: "Jetzt sichern" }).click();
  await expect(settings(page).getByRole("status")).toContainText("Gesichert:");
  await expect(backupList(page)).toHaveCount(1);
  await expect(page.getByRole("contentinfo")).not.toContainText("Noch kein Backup");

  await backupList(page).first().getByRole("button", { name: "Prüfen" }).click();
  await expect(backupList(page).first()).toContainText("In Ordnung");

  await settings(page).getByRole("button", { name: "Zweiten Ort wählen …" }).click();
  await expect(settings(page)).toContainText("/Volumes/Backup-Platte");
  await settings(page).getByRole("button", { name: "Jetzt sichern" }).click();
  await expect(settings(page).getByRole("status")).toHaveText(
    "Seit dem letzten Backup hat sich nichts geändert. Auch an den zweiten Ort kopiert.",
  );

  await settings(page).getByLabel("Automatisch sichern").click();
  await page.getByRole("option", { name: "täglich" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Einstellungen" }).click();
  await openTab(page, "Backups");
  await expect(settings(page).getByLabel("Automatisch sichern")).toHaveValue("täglich");

  // Restoring asks first and reloads the app afterwards.
  const restored = page.waitForEvent("console", (message) =>
    message.text().includes("[fake] restore_backup"),
  );
  await backupList(page).first().getByRole("button", { name: "Wiederherstellen …" }).click();
  const confirm = page.getByRole("dialog", { name: "Backup wiederherstellen?" });
  await expect(confirm).toContainText("Der jetzige Stand wird vorher selbst als Backup gesichert");
  await confirm.getByRole("button", { name: "Wiederherstellen" }).click();
  await restored;
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("SET-10 every network feature is off and explained", async ({ page }) => {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  await openTab(page, "Netzwerk und Datenschutz");
  await expect(settings(page)).toContainText("keine Telemetrie");
  for (const name of [
    "Link-Vorschau",
    "Bilder aus dem Internet nachladen",
    "Nach Updates suchen",
  ]) {
    const toggle = settings(page).getByRole("switch", { name });
    await expect(toggle).not.toBeChecked();
    await expect(toggle).toBeDisabled();
  }
});

test("M6-3 unused attachments are deleted only after confirming", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "fake.unusedAttachments",
      JSON.stringify({
        due: 3,
        dueBytes: 5 * 1024 * 1024,
        waiting: 2,
        waitingBytes: 2048,
        scannedAt: Date.UTC(2026, 9, 27, 10, 0),
      }),
    ),
  );
  await page.keyboard.press("ControlOrMeta+,");
  await openTab(page, "Arbeitsbereich");
  const area = settings(page).getByRole("group", { name: "Nicht mehr verwendete Anhänge" });
  await expect(area).toContainText("3 Anhänge (5 MB) kommen seit über 90 Tagen nirgends mehr vor");
  await expect(area).toContainText("2 weitere (2 kB)");
  await expect(area).toContainText("Zuletzt geprüft: 27.10.2026");

  // Cancelling deletes nothing.
  await area.getByRole("button", { name: "Löschen …" }).click();
  const confirm = page.getByRole("dialog", { name: "Anhänge endgültig löschen?" });
  await expect(confirm).toContainText("3 Anhänge (5 MB) werden endgültig gelöscht.");
  await confirm.getByRole("button", { name: "Abbrechen" }).click();
  await expect(confirm).toBeHidden();
  await expect(area).toContainText("3 Anhänge (5 MB)");

  await area.getByRole("button", { name: "Löschen …" }).click();
  await confirm.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(area.getByRole("status")).toHaveText("3 Anhänge gelöscht, 5 MB frei.");
  await expect(area).toContainText(
    "Keine Anhänge, die seit über 90 Tagen nirgends mehr vorkommen.",
  );
  await expect(area.getByRole("button", { name: "Löschen …" })).toBeDisabled();

  await area.getByRole("button", { name: "Jetzt prüfen" }).click();
  await expect(area).not.toContainText("27.10.2026");
});

test("OFF-06 the workspace check reports a sound workspace and names what is damaged", async ({
  page,
}) => {
  await page.keyboard.press("ControlOrMeta+,");
  await openTab(page, "Arbeitsbereich");
  const area = settings(page).getByRole("group", { name: "Bestand prüfen" });
  await area.getByRole("button", { name: "Prüfung starten" }).click();
  await expect(area.getByRole("status")).toHaveText(
    "Alles in Ordnung: Datenbank fehlerfrei, Anhänge geprüft: 0 (0 Byte), alle unverändert.",
  );
  await expect(area).toContainText("Geprüft am");

  await page.evaluate(() =>
    localStorage.setItem(
      "fake.inventory",
      JSON.stringify({
        databaseProblems: [],
        attachmentsChecked: 4,
        attachmentBytes: 2048,
        damaged: [
          { hash: "a".repeat(64), name: "Plan.pdf", pages: [{ id: "p1", title: "Reise" }] },
        ],
        missing: [{ hash: "b".repeat(64), name: null, pages: [] }],
      }),
    ),
  );
  await area.getByRole("button", { name: "Prüfung starten" }).click();
  const findings = area.getByRole("alert");
  await expect(findings).toContainText("Verändert oder nicht lesbar: 1");
  await expect(findings).toContainText("Plan.pdf – auf Reise");
  await expect(findings).toContainText("Fehlende Anhänge: 1");
  await expect(findings).toContainText("Anhang ohne Namen – auf keiner Seite");
  await expect(findings).toContainText("auf den genannten Seiten neu einfügen");
  await expect(area.getByRole("status")).toHaveCount(0);

  await page.evaluate(() =>
    localStorage.setItem(
      "fake.inventory",
      JSON.stringify({
        databaseProblems: ["row 3 missing from index page_parent"],
        attachmentsChecked: 4,
        attachmentBytes: 2048,
        damaged: [],
        missing: [],
      }),
    ),
  );
  await area.getByRole("button", { name: "Prüfung starten" }).click();
  await expect(findings).toContainText("Die Datenbank meldet Fehler:");
  await expect(findings).toContainText("row 3 missing from index page_parent");
  await expect(findings).toContainText(
    "Unter „Backups“ lässt sich ein früherer Stand wiederherstellen.",
  );
});

test("M11-2 About lists what ships with the app, with its license texts", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const dialog = page.getByRole("dialog", { name: "Einstellungen" });
  await dialog.getByRole("tab", { name: "Über" }).click();
  // The app's own version, as in the status bar, not a number of the web mode's stand-in.
  await expect(dialog.getByText(`al:turing ${version}`, { exact: true })).toBeVisible();
  // What the GPL asks an interactive program to show (D-143).
  await expect(dialog.getByText(/GPL-3\.0-only.*ohne jede Gewährleistung/)).toBeVisible();
  await expect(
    dialog.getByText(/Quelltext: https:\/\/github\.com\/maevio\/al-turing/),
  ).toBeVisible();
  await expect(dialog.getByText(/\d{3} Pakete, Bibliotheken und Schriften/)).toBeVisible({
    timeout: 30_000,
  });
  await dialog.getByLabel("Suchen nach Name oder Lizenz").fill("yjs");
  const list = dialog.getByRole("list", { name: "Software von Dritten" });
  await list.getByRole("button", { name: /^yjs/ }).first().click();
  await expect(list).toContainText("Permission is hereby granted");
  await expect(list).toContainText("Quelltext: https://www.npmjs.com/package/yjs");
  await dialog.getByLabel("Suchen nach Name oder Lizenz").fill("OFL");
  await list.getByRole("button", { name: /Excalifont/ }).click();
  await expect(list).toContainText("SIL OPEN FONT LICENSE");
});
