import { expect, type Locator, type Page, test } from "@playwright/test";

// ENIGMA, the password vault (M23-3, M23-4): making and unlocking a vault, entries with their
// secrets covered, copying, the trash, the generator, the idle lock and the lock on leaving,
// imports, export and changing the master password. The vault itself (encryption, file) is the
// core's (crates/notiz-core/tests/enigma.rs); here the interface runs against the fake backend.

const MASTER = "Korrekt-Pferd-Batterie-9";

const area = (page: Page) => page.getByRole("region", { name: "Passwortmanager" });
const unlockForm = (page: Page) => page.getByRole("form", { name: "Tresor entsperren" });
const entryList = (page: Page) => area(page).getByRole("list", { name: "Einträge" });
const notice = (page: Page) => area(page).getByRole("status");

async function openEnigma(page: Page) {
  await page.getByRole("button", { name: "Passwortmanager" }).click();
}

async function createVault(page: Page, master = MASTER) {
  await openEnigma(page);
  const form = page.getByRole("form", { name: "Tresor anlegen" });
  await form.getByLabel("Master-Passwort", { exact: true }).fill(master);
  await form.getByLabel("Master-Passwort wiederholen").fill(master);
  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Tresor anlegen" }).click();
  await expect(area(page).getByRole("button", { name: "Neuer Eintrag" })).toBeVisible();
}

async function unlock(page: Page, master = MASTER) {
  await unlockForm(page).getByLabel("Master-Passwort").fill(master);
  await unlockForm(page).getByRole("button", { name: "Entsperren" }).click();
}

interface NewEntry {
  title: string;
  username?: string;
  password?: string;
  url?: string;
  totp?: string;
}

async function addEntry(page: Page, entry: NewEntry) {
  await area(page).getByRole("button", { name: "Neuer Eintrag" }).click();
  const form = page.getByRole("form", { name: "Neuer Eintrag" });
  await form.getByLabel("Titel").fill(entry.title);
  if (entry.username) await form.getByLabel("Benutzername").fill(entry.username);
  if (entry.password) await form.getByLabel("Passwort", { exact: true }).fill(entry.password);
  if (entry.url) await form.getByLabel("Adresse").fill(entry.url);
  if (entry.totp) await form.getByLabel("Einmalcode").fill(entry.totp);
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("article", { name: entry.title })).toBeVisible();
}

async function openMenu(page: Page, item: string) {
  await area(page).getByRole("button", { name: "Weitere Aktionen" }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

const row = (page: Page, title: string): Locator =>
  entryList(page).getByRole("button", { name: title });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("a vault needs a good master password; locked it shows nothing; it survives a reload", async ({
  page,
}) => {
  await openEnigma(page);
  const setup = page.getByRole("form", { name: "Tresor anlegen" });
  const create = setup.getByRole("button", { name: "Tresor anlegen" });
  await setup.getByRole("checkbox").check();

  // Too short, too easy to guess, or typed differently: no vault.
  await setup.getByLabel("Master-Passwort", { exact: true }).fill("kurz");
  await setup.getByLabel("Master-Passwort wiederholen").fill("kurz");
  await expect(create).toBeDisabled();
  await setup.getByLabel("Master-Passwort", { exact: true }).fill("passwort123");
  await setup.getByLabel("Master-Passwort wiederholen").fill("passwort123");
  await expect(setup.getByText("zu leicht zu erraten")).toBeVisible();
  await expect(create).toBeDisabled();
  await setup.getByLabel("Master-Passwort", { exact: true }).fill(MASTER);
  await expect(setup.getByText("Die beiden Eingaben sind verschieden.")).toBeVisible();
  await expect(create).toBeDisabled();
  await setup.getByLabel("Master-Passwort wiederholen").fill(MASTER);
  await expect(setup.getByRole("img", { name: "Stärke: sehr stark" })).toBeVisible();
  await create.click();

  await addEntry(page, {
    title: "Hausbank",
    username: "ada.lovelace",
    password: "Zx9!streng-geheim",
    url: "https://bank.example/login",
  });
  const entry = page.getByRole("article", { name: "Hausbank" });
  await expect(notice(page)).toHaveText("Gespeichert.");
  await expect(entry.getByText("ada.lovelace")).toBeVisible();

  // The password is covered until it is asked for.
  await expect(entry.getByText("Zx9!streng-geheim")).toHaveCount(0);
  await entry.getByRole("button", { name: "Anzeigen" }).click();
  await expect(entry.getByText("Zx9!streng-geheim")).toBeVisible();
  await entry.getByRole("button", { name: "Verbergen" }).click();
  await expect(entry.getByText("Zx9!streng-geheim")).toHaveCount(0);

  // Copying says when the clipboard is cleared again.
  await entry.getByRole("button", { name: "Passwort kopieren" }).click();
  await expect(notice(page)).toHaveText("Kopiert. Die Zwischenablage wird in 30 Sekunden geleert.");
  expect(await page.evaluate(() => localStorage.getItem("fake.enigmaCopied"))).toBe(
    "Zx9!streng-geheim",
  );
  await entry.getByRole("button", { name: "Benutzernamen kopieren" }).click();
  await expect(notice(page)).toHaveText("Kopiert.");

  // Locked: nothing of the vault is on the page any more.
  await area(page).getByRole("button", { name: "Sperren" }).click();
  await expect(unlockForm(page)).toBeVisible();
  await expect(page.getByText("Hausbank")).toHaveCount(0);
  await expect(page.getByText("ada.lovelace")).toHaveCount(0);

  await unlock(page, "Falsches-Kennwort-123");
  await expect(unlockForm(page).getByRole("alert")).toHaveText("Das Master-Passwort stimmt nicht.");
  await unlock(page);
  await expect(row(page, "Hausbank")).toBeVisible();

  // After a restart the vault is there and locked.
  await page.reload();
  await openEnigma(page);
  await expect(unlockForm(page)).toBeVisible();
  await unlock(page);
  await expect(row(page, "Hausbank")).toBeVisible();
});

test("the vault locks itself after the idle time and when the area is left", async ({ page }) => {
  await createVault(page);
  await addEntry(page, { title: "Hausbank", password: "Zx9!streng-geheim" });
  await expect(area(page).getByText(/Sperrt in \d:\d\d/)).toBeVisible();

  // Two seconds of idle time instead of five minutes.
  await page.evaluate(() => localStorage.setItem("fake.enigmaIdleSeconds", "2"));
  await expect(unlockForm(page)).toBeVisible({ timeout: 12_000 });
  await expect(page.getByText("Hausbank")).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("fake.enigmaIdleSeconds"));
  await unlock(page);
  await expect(row(page, "Hausbank")).toBeVisible();

  // Leaving the area locks it.
  await page.getByRole("button", { name: "Kalender" }).click();
  await expect(page.getByRole("region", { name: "Kalender" })).toBeVisible();
  await openEnigma(page);
  await expect(unlockForm(page)).toBeVisible();
  await unlock(page);

  // Unless the vault's settings say otherwise.
  await openMenu(page, "Einstellungen des Tresors");
  const settings = page.getByRole("dialog", { name: "Einstellungen des Tresors" });
  await settings
    .getByRole("switch", { name: "Beim Verlassen des Passwortmanagers sperren" })
    .uncheck();
  await settings.getByLabel("Sperren nach").fill("15");
  await settings.getByRole("button", { name: "Speichern" }).click();
  await expect(notice(page)).toHaveText("Einstellungen gespeichert.");
  await expect(area(page).getByText(/Sperrt in 1[45]:\d\d/)).toBeVisible();
  await page.getByRole("button", { name: "Kalender" }).click();
  await openEnigma(page);
  await expect(row(page, "Hausbank")).toBeVisible();
});

test("entries go through the trash; removing for good asks first", async ({ page }) => {
  await createVault(page);
  await addEntry(page, { title: "Hausbank", password: "Zx9!streng-geheim" });
  await addEntry(page, { title: "Postfach", password: "Qw7#anderes-Geheimnis" });

  await row(page, "Hausbank").click();
  await page
    .getByRole("article", { name: "Hausbank" })
    .getByRole("button", { name: "In den Papierkorb" })
    .click();
  await expect(notice(page)).toHaveText("In den Papierkorb des Tresors gelegt.");
  await expect(row(page, "Hausbank")).toHaveCount(0);

  const filters = area(page).getByRole("group", { name: "Einträge filtern" });
  await filters.getByRole("button", { name: "Papierkorb 1" }).click();
  await row(page, "Hausbank").click();
  const trashed = page.getByRole("article", { name: "Hausbank" });
  await trashed.getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(notice(page)).toHaveText("Wiederhergestellt.");
  await expect(area(page).getByText("Der Papierkorb des Tresors ist leer.")).toBeVisible();
  await filters.getByRole("button", { name: "Alle 2" }).click();
  await expect(row(page, "Hausbank")).toBeVisible();

  // For good: only from the trash, and only after a question that names the entry.
  await row(page, "Postfach").click();
  await page
    .getByRole("article", { name: "Postfach" })
    .getByRole("button", { name: "In den Papierkorb" })
    .click();
  await filters.getByRole("button", { name: "Papierkorb 1" }).click();
  await row(page, "Postfach").click();
  await page
    .getByRole("article", { name: "Postfach" })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  const question = page.getByRole("dialog", { name: "Endgültig löschen?" });
  await expect(question).toContainText("„Postfach“ wird endgültig aus dem Tresor entfernt.");
  await question.getByRole("button", { name: "Abbrechen" }).click();
  await expect(row(page, "Postfach")).toBeVisible();
  await page
    .getByRole("article", { name: "Postfach" })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  await question.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(notice(page)).toHaveText("Endgültig gelöscht.");
  await expect(filters.getByRole("button", { name: "Papierkorb 0" })).toBeVisible();
});

test("the generator makes a password of the chosen kind and a changed password is kept", async ({
  page,
}) => {
  await createVault(page);
  await area(page).getByRole("button", { name: "Neuer Eintrag" }).click();
  const form = page.getByRole("form", { name: "Neuer Eintrag" });
  await form.getByLabel("Titel").fill("Forum");
  await form.getByRole("button", { name: "Passwort erzeugen" }).click();
  const generator = page.getByRole("group", { name: "Passwort-Generator" });
  const result = generator.getByRole("status", { name: "Erzeugtes Passwort" });
  await expect(result).toHaveText(/^\S{20}$/);
  const first = await result.textContent();
  await generator.getByRole("button", { name: "Neu würfeln" }).click();
  await expect(result).not.toHaveText(first ?? "");

  // Digits only.
  for (const kind of ["Kleinbuchstaben (a–z)", "Großbuchstaben (A–Z)", "Sonderzeichen (!#$ …)"]) {
    await generator.getByRole("switch", { name: kind }).uncheck();
  }
  await expect(result).toHaveText(/^\d{20}$/);
  await generator.getByRole("switch", { name: "Ziffern (0–9)" }).uncheck();
  await expect(result).toHaveText("Wähle mindestens eine Zeichenart.");
  await expect(generator.getByRole("button", { name: "Übernehmen" })).toBeDisabled();
  await generator.getByRole("switch", { name: "Ziffern (0–9)" }).check();
  await expect(result).toHaveText(/^\d{20}$/);
  const generated = (await result.textContent()) ?? "";
  await generator.getByRole("button", { name: "Übernehmen" }).click();
  await expect(form.getByLabel("Passwort", { exact: true })).toHaveValue(generated);
  await form.getByRole("button", { name: "Speichern" }).click();

  // Changing the password keeps the old one in the entry's history.
  const entry = page.getByRole("article", { name: "Forum" });
  await entry.getByRole("button", { name: "Bearbeiten" }).click();
  const edit = page.getByRole("form", { name: "Eintrag bearbeiten" });
  await expect(edit.getByLabel("Passwort", { exact: true })).toHaveValue(generated);
  await edit.getByLabel("Passwort", { exact: true }).fill("Neues-Kennwort-fuers-Forum-4");
  await edit.getByRole("button", { name: "Speichern" }).click();
  await expect(entry.getByText("Frühere Passwörter (1)")).toBeVisible();
  await entry.getByRole("button", { name: /Früheres Passwort anzeigen/ }).click();
  await expect(entry.getByText(generated)).toBeVisible();
});

test("weak and reused passwords are pointed out; a one-time code is shown", async ({ page }) => {
  await createVault(page);
  await addEntry(page, { title: "Shop", password: "Sommer2024!" });
  await addEntry(page, { title: "Verein", password: "Sommer2024!" });
  await addEntry(page, {
    title: "Mail",
    password: "gT7#kQ2!xV9$mN4@wZ6&",
    totp: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
  });
  const filters = area(page).getByRole("group", { name: "Einträge filtern" });
  await filters.getByRole("button", { name: "Prüfen 2" }).click();
  await expect(entryList(page).getByRole("button")).toHaveCount(2);
  await row(page, "Shop").click();
  const shop = page.getByRole("article", { name: "Shop" });
  await expect(shop.getByText("Dieses Passwort ist leicht zu erraten.")).toBeVisible();
  await expect(
    shop.getByText("Dieses Passwort wird auch bei einem anderen Eintrag verwendet."),
  ).toBeVisible();

  await filters.getByRole("button", { name: "Alle 3" }).click();
  await area(page).getByRole("textbox", { name: "Einträge durchsuchen" }).fill("mai");
  await expect(entryList(page).getByRole("button")).toHaveCount(1);
  await row(page, "Mail").click();
  const mail = page.getByRole("article", { name: "Mail" });
  await expect(mail.getByText(/^\d{3} \d{3}$/)).toBeVisible();
  await expect(mail.getByText(/noch \d+ s/)).toBeVisible();
  const code = ((await mail.getByText(/^\d{3} \d{3}$/).textContent()) ?? "").replace(" ", "");
  await mail.getByRole("button", { name: "Einmalcode kopieren" }).click();
  await expect(notice(page)).toContainText("Kopiert.");
  // The code may have just changed; what was copied is six digits either way.
  const copied = await page.evaluate(() => localStorage.getItem("fake.enigmaCopied"));
  expect(copied).toMatch(/^\d{6}$/);
  expect(code).toMatch(/^\d{6}$/);

  // A secret that cannot make codes is refused with an explanation.
  await mail.getByRole("button", { name: "Bearbeiten" }).click();
  const edit = page.getByRole("form", { name: "Eintrag bearbeiten" });
  await edit.getByRole("textbox", { name: "Einmalcode" }).fill("kein base32 !!");
  await edit.getByRole("button", { name: "Speichern" }).click();
  await expect(edit.getByRole("alert")).toContainText("Einmalcode ist ungültig");
});

test("passwords come in from a CSV file and from another vault; the export is a copy", async ({
  page,
}) => {
  await createVault(page);
  await page.evaluate(() => {
    localStorage.setItem(
      "fake.enigmaCsv",
      "name,url,username,password\nShop,https://shop.example,ada,Vb2*aus-dem-Browser\nForum,https://forum.example,ada,Nm5+auch-neu\n",
    );
  });

  // The warning comes before the file dialog.
  await openMenu(page, "Passwörter aus CSV-Datei importieren …");
  const warning = page.getByRole("dialog", { name: "Import aus einer CSV-Datei" });
  await expect(warning).toContainText("enthält alle Passwörter unverschlüsselt");
  await warning.getByRole("button", { name: "Datei wählen …" }).click();
  await expect(notice(page)).toHaveText("Import: 2 neu, 0 aktualisiert, 0 unverändert.");
  await expect(row(page, "Shop")).toBeVisible();
  // The same file again adds nothing twice.
  await openMenu(page, "Passwörter aus CSV-Datei importieren …");
  await warning.getByRole("button", { name: "Datei wählen …" }).click();
  await expect(notice(page)).toHaveText("Import: 0 neu, 0 aktualisiert, 2 unverändert.");

  // Another vault opens with its own master password.
  await page.evaluate(() => {
    const entry = {
      id: "fremd-1",
      title: "Fremdkonto",
      username: "bob",
      password: "Lm3%von-woanders",
      url: "",
      notes: "",
      totp: "",
      tags: [],
      favorite: false,
      createdAt: 1,
      modifiedAt: 1,
      passwordChangedAt: 1,
      history: [],
      deletedAt: null,
    };
    localStorage.setItem(
      "fake.enigmaOtherVault",
      JSON.stringify({ password: "Ganz-anderes-Kennwort-7", entries: [entry], settings: {} }),
    );
  });
  await openMenu(page, "Anderen Tresor importieren …");
  const other = page.getByRole("dialog", { name: "Tresor importieren" });
  await expect(other).toContainText("anderer-tresor.enigma");
  await other.getByLabel("Master-Passwort dieser Datei").fill(MASTER);
  await other.getByRole("button", { name: "Importieren" }).click();
  await expect(other.getByRole("alert")).toHaveText("Das Master-Passwort stimmt nicht.");
  await other.getByLabel("Master-Passwort dieser Datei").fill("Ganz-anderes-Kennwort-7");
  await other.getByRole("button", { name: "Importieren" }).click();
  await expect(notice(page)).toHaveText("Import: 1 neu, 0 aktualisiert, 0 unverändert.");
  await expect(row(page, "Fremdkonto")).toBeVisible();

  await openMenu(page, "Verschlüsselte Kopie exportieren …");
  await expect(notice(page)).toHaveText("Verschlüsselte Kopie gespeichert: alturing-enigma.enigma");
});

test("the master password is changed with the current one; wrong tries are slowed down", async ({
  page,
}) => {
  await createVault(page);
  await addEntry(page, { title: "Hausbank", password: "Zx9!streng-geheim" });
  const next = "Ganz-anderes-Kennwort-7";

  await openMenu(page, "Master-Passwort ändern");
  const dialog = page.getByRole("dialog", { name: "Master-Passwort ändern" });
  const change = dialog.getByRole("button", { name: "Ändern" });
  await expect(dialog).toContainText("weiterhin mit dem bisherigen Master-Passwort öffnen");
  await dialog.getByLabel("Bisheriges Master-Passwort").fill("Falsches-Kennwort-123");
  await dialog.getByLabel("Neues Master-Passwort").fill(next);
  await dialog.getByLabel("Master-Passwort wiederholen").fill(next);
  await change.click();
  await expect(dialog.getByRole("alert")).toHaveText("Das Master-Passwort stimmt nicht.");
  await dialog.getByLabel("Bisheriges Master-Passwort").fill(MASTER);
  await dialog.getByRole("checkbox", { name: /Ältere Sicherungen des Tresors löschen/ }).check();
  await change.click();
  await expect(notice(page)).toHaveText(
    "Das Master-Passwort wurde geändert, 1 ältere Sicherungen wurden gelöscht.",
  );

  await area(page).getByRole("button", { name: "Sperren" }).click();
  // The old password no longer opens the vault – and guessing gets slower.
  for (const _try of [1, 2, 3]) {
    await unlock(page, MASTER);
    await expect(unlockForm(page).getByRole("alert")).toHaveText(
      "Das Master-Passwort stimmt nicht.",
    );
  }
  await expect(unlockForm(page).getByText(/Nächster Versuch in \d+ Sekunden\./)).toBeVisible();
  await unlockForm(page).getByLabel("Master-Passwort").fill(next);
  await expect(unlockForm(page).getByRole("button", { name: "Entsperren" })).toBeDisabled();
  // After the wait the new password opens it.
  await expect(unlockForm(page).getByRole("button", { name: "Entsperren" })).toBeEnabled({
    timeout: 8000,
  });
  await unlockForm(page).getByRole("button", { name: "Entsperren" }).click();
  await expect(row(page, "Hausbank")).toBeVisible();
});

test("an entry being edited is not thrown away by leaving the area", async ({ page }) => {
  await createVault(page);
  // The closed form stays mounted, hidden; it must not keep the command palette from opening.
  const palette = page.getByRole("dialog", { name: "Befehle und Seiten" });
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(palette).toBeHidden();
  await area(page).getByRole("button", { name: "Neuer Eintrag" }).click();
  const form = page.getByRole("form", { name: "Neuer Eintrag" });
  await form.getByLabel("Titel").fill("Noch nicht gespeichert");
  await form.getByLabel("Passwort", { exact: true }).fill("Hj4$frisch-erzeugt-123");

  // The form is a dialog, so the pointer cannot leave the area – a key can: the one for today's
  // note leads to a page. The vault stays open and the form keeps what was typed.
  await page.keyboard.press("ControlOrMeta+Shift+j");
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toBeVisible();
  await expect(form).toBeHidden();
  await page.keyboard.press("ControlOrMeta+o");
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await openEnigma(page);
  await expect(form.getByLabel("Titel")).toHaveValue("Noch nicht gespeichert");
  await expect(form.getByLabel("Passwort", { exact: true })).toHaveValue("Hj4$frisch-erzeugt-123");
  await form.getByRole("button", { name: "Speichern" }).click();
  await expect(page.getByRole("article", { name: "Noch nicht gespeichert" })).toBeVisible();

  // Without a form open, leaving locks as before.
  await page.getByRole("button", { name: "Kalender" }).click();
  await openEnigma(page);
  await expect(unlockForm(page)).toBeVisible();
});
