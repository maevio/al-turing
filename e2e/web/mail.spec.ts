import { expect, type Page, test } from "@playwright/test";

// Mail (M26-4): accounts in the password manager, reading in a sealed frame with warnings about
// the sender, the trash, writing with drafts and attachments. Connections, TLS and the encrypted
// store are the core's (crates/notiz-core/tests/mail.rs); here the interface runs against the
// fake backend (src/test/fakeMail.ts).

const MASTER = "Korrekt-Pferd-Batterie-9";

const area = (page: Page) => page.getByRole("region", { name: "Mail", exact: true });
const folders = (page: Page) => area(page).getByRole("navigation", { name: "Ordner" });
const mailList = (page: Page) => area(page).getByRole("list", { name: "Mails" });
const reader = (page: Page) => area(page).getByRole("article", { name: "Geöffnete Mail" });
const composer = (page: Page) =>
  page.getByRole("dialog").filter({ has: page.getByLabel("Betreff") });

async function openMail(page: Page) {
  await page.getByRole("button", { name: "Mail", exact: true }).click();
}

async function createVault(page: Page) {
  const form = page.getByRole("form", { name: "Tresor anlegen" });
  await form.getByLabel("Master-Passwort", { exact: true }).fill(MASTER);
  await form.getByLabel("Master-Passwort wiederholen").fill(MASTER);
  await form.getByRole("checkbox").check();
  await form.getByRole("button", { name: "Tresor anlegen" }).click();
}

async function fillAccount(page: Page, address: string) {
  const form = page.getByRole("form", { name: "Mail-Konto hinzufügen" });
  await form.getByLabel("E-Mail-Adresse").fill(address);
  await form.getByLabel("Passwort", { exact: true }).fill("nur-ein-test");
  await form.getByLabel("Dein Name").fill("Ada Lovelace");
  return form;
}

/** A vault and an account with the three mails the fake backend puts into the inbox. */
async function setUp(page: Page) {
  await openMail(page);
  await createVault(page);
  await area(page).getByRole("button", { name: "Konto hinzufügen" }).click();
  const form = await fillAccount(page, "ada@gmx.de");
  await form.getByRole("button", { name: "Prüfen und speichern" }).click();
  await expect(mailList(page).getByRole("button")).toHaveCount(3);
}

const row = (page: Page, text: string) =>
  mailList(page).getByRole("button").filter({ hasText: text });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.collapsed");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M26 keeps accounts in the password manager and checks them before saving", async ({
  page,
}) => {
  await openMail(page);
  await expect(area(page).getByText(/Dafür zuerst einen Tresor anlegen/)).toBeVisible();
  await createVault(page);
  await expect(area(page).getByText(/Verbindungen nur verschlüsselt/)).toBeVisible();
  await area(page).getByRole("button", { name: "Konto hinzufügen" }).click();

  // A provider that only takes its own sign-in page cannot be saved.
  let form = await fillAccount(page, "ada@outlook.com");
  await expect(form.getByRole("combobox", { name: "Anbieter" })).toHaveValue(
    "Outlook.com / Hotmail",
  );
  await expect(form.getByText(/keine Passwörter mehr an/)).toBeVisible();
  await expect(form.getByRole("button", { name: "Prüfen und speichern" })).toBeDisabled();

  // A refused sign-in keeps the dialog open with a clear reason.
  form = await fillAccount(page, "ada@gmx.de");
  await expect(form.getByRole("combobox", { name: "Anbieter" })).toHaveValue("GMX");
  await expect(form.getByText(/IMAP\/SMTP zuerst/)).toBeVisible();
  await page.evaluate(() => localStorage.setItem("fake.mailFail", "mailAuth"));
  await form.getByRole("button", { name: "Prüfen und speichern" }).click();
  await expect(form.getByRole("alert")).toContainText("Der Server hat die Anmeldung abgelehnt");
  await page.evaluate(() => localStorage.removeItem("fake.mailFail"));
  await form.getByRole("button", { name: "Prüfen und speichern" }).click();
  await expect(form).toHaveCount(0);

  await expect(mailList(page).getByRole("button")).toHaveCount(3);
  await expect(folders(page).getByRole("button", { name: /Posteingang/ })).toContainText("2");
  // The password never comes back to the interface.
  const accounts = await page.evaluate(() => localStorage.getItem("fake.mail"));
  expect(accounts).toContain("ada@gmx.de");
  await expect(page.locator("body")).not.toContainText("nur-ein-test");
});

test("M26 shows mails in a sealed frame and warns about doubtful senders", async ({ page }) => {
  await setUp(page);
  await row(page, "Programm für Freitag").click();
  await expect(reader(page).getByRole("heading", { name: "Programm für Freitag" })).toBeVisible();
  const frame = reader(page).locator('iframe[title="Inhalt der Mail"]');
  await expect(frame).toHaveAttribute("sandbox", "allow-same-origin");
  await expect(
    reader(page).getByText("2 Bilder von außen nicht geladen", { exact: false }),
  ).toBeVisible();

  // Links inside the frame are inert; the list below shows the real addresses and warns when
  // the text names another one. Opening asks first, with the full address.
  const mailFrame = page.frameLocator('iframe[title="Inhalt der Mail"]');
  await expect(mailFrame.getByText("example.org/programm")).toBeVisible();
  await expect(mailFrame.locator("a[href]")).toHaveCount(0);
  const links = reader(page).getByRole("list", { name: "Links in dieser Mail" });
  await expect(links.getByRole("listitem")).toHaveCount(2);
  await expect(
    links.getByRole("listitem").filter({ hasText: "anmeldung.example.net" }),
  ).toContainText("Text zeigt eine andere Adresse");
  await expect(
    links.getByRole("listitem").filter({ hasText: "https://example.org/programm" }),
  ).not.toContainText("Text zeigt eine andere Adresse");
  await links.getByRole("button", { name: /example\.org\/programm/ }).click();
  const ask = page.getByRole("dialog", { name: "Link öffnen?" });
  await expect(ask).toContainText("https://example.org/programm");
  await ask.getByRole("button", { name: "Abbrechen" }).click();

  // Programs are only saved, never opened.
  const files = reader(page).getByRole("list", { name: "Anhänge" });
  await expect(files.getByRole("button", { name: "„einrichten.exe“ öffnen" })).toBeDisabled();
  await expect(files.getByText("Kann Programme ausführen")).toBeVisible();
  await files.getByRole("button", { name: "„Programm.pdf“ öffnen" }).click();
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("fake.mailOpened")))
    .toBe("Programm.pdf");
  await files.getByRole("button", { name: "„einrichten.exe“ speichern" }).click();
  await expect(reader(page).getByText("Gespeichert: /Downloads/einrichten.exe")).toBeVisible();

  await row(page, "Ihr Konto wurde gesperrt").click();
  await expect(reader(page).getByText(/kommt tatsächlich von x9@fremd.example/)).toBeVisible();
  await expect(reader(page).getByText(/Antworten gehen nicht an den Absender/)).toBeVisible();
});

test("M26 moves mails to the trash and deletes them for good only after asking", async ({
  page,
}) => {
  await setUp(page);
  await row(page, "Willkommen").click();
  await reader(page).getByRole("button", { name: "In den Papierkorb" }).click();
  await expect(row(page, "Willkommen")).toHaveCount(0);
  await expect(mailList(page).getByRole("button")).toHaveCount(2);

  await folders(page).getByRole("button", { name: "Papierkorb", exact: true }).click();
  await row(page, "Willkommen").click();
  await reader(page).getByRole("button", { name: "Endgültig löschen" }).click();
  const ask = page.getByRole("dialog", { name: "Mail endgültig löschen?" });
  await ask.getByRole("button", { name: "Abbrechen" }).click();
  await expect(row(page, "Willkommen")).toHaveCount(1);
  await reader(page).getByRole("button", { name: "Endgültig löschen" }).click();
  await ask.getByRole("button", { name: "Endgültig löschen" }).click();
  await expect(area(page).getByText("Keine Mails in diesem Ordner.")).toBeVisible();
});

test("M26 writes mails, keeps drafts and sends with attachments", async ({ page }) => {
  await setUp(page);
  await area(page).getByRole("button", { name: "Neue Mail" }).click();
  const dialog = composer(page);
  await dialog.getByRole("textbox", { name: "An", exact: true }).fill("bert@example.org");
  await dialog.getByRole("textbox", { name: "Betreff", exact: true }).fill("Treffen");
  // Enter in a field never sends.
  await dialog.getByRole("textbox", { name: "Betreff", exact: true }).press("Enter");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("textbox", { name: "Text", exact: true })
    .fill("Hallo Bert,\n\nbis Freitag.");
  await dialog.getByRole("button", { name: "Schließen und als Entwurf behalten" }).click();
  await expect(
    area(page).getByRole("status").filter({ hasText: "Entwurf gespeichert" }),
  ).toBeVisible();

  await folders(page)
    .getByRole("button", { name: /Nicht gesendet/ })
    .click();
  await area(page)
    .getByRole("list", { name: "Nicht gesendet" })
    .getByRole("button", { name: /Treffen/ })
    .click();
  await expect(dialog.getByRole("textbox", { name: "Text", exact: true })).toHaveValue(
    "Hallo Bert,\n\nbis Freitag.",
  );

  // A wrong address is named before anything is sent.
  await dialog.getByRole("textbox", { name: "An", exact: true }).fill("bert@example.org, kaputt");
  await dialog.getByRole("button", { name: "Senden" }).click();
  await expect(dialog.getByRole("alert")).toContainText("„kaputt“ ist keine gültige Adresse.");
  await dialog.getByRole("textbox", { name: "An", exact: true }).fill("bert@example.org");

  await page.evaluate(() =>
    localStorage.setItem("fake.mailPick", JSON.stringify([{ name: "plan.pdf", size: 2048 }])),
  );
  await dialog.getByRole("button", { name: "Datei anhängen" }).click();
  await expect(dialog.getByRole("list", { name: "Anhänge" })).toContainText("plan.pdf");
  await dialog.getByRole("button", { name: "Senden" }).click();
  await expect(area(page).getByRole("status").filter({ hasText: "Mail gesendet." })).toBeVisible();

  const sent = await page.evaluate(() => JSON.parse(localStorage.getItem("fake.mailSent") ?? "[]"));
  expect(sent).toHaveLength(1);
  expect(sent[0].draft.to).toEqual(["bert@example.org"]);
  expect(sent[0].files).toHaveLength(1);
  await expect(area(page).getByText("Keine angefangenen Mails.")).toBeVisible();
  await folders(page).getByRole("button", { name: "Gesendet", exact: true }).click();
  await expect(row(page, "Treffen")).toBeVisible();
});

test("M26 answers all and asks before sending without a subject", async ({ page }) => {
  await setUp(page);
  await row(page, "Programm für Freitag").click();
  await reader(page).getByRole("button", { name: "Allen antworten" }).click();
  const dialog = composer(page);
  await expect(dialog.getByRole("textbox", { name: "An", exact: true })).toHaveValue(
    "Anna Beispiel <anna@example.org>",
  );
  await expect(dialog.getByRole("textbox", { name: "Cc", exact: true })).toHaveValue(
    "Bert <bert@example.org>",
  );
  await expect(dialog.getByRole("textbox", { name: "Betreff", exact: true })).toHaveValue(
    "Re: Programm für Freitag",
  );
  await expect(dialog.getByRole("textbox", { name: "Text", exact: true })).toHaveValue(
    /schrieb Anna Beispiel <anna@example.org>:\n> Hallo,/,
  );

  await dialog.getByRole("textbox", { name: "Betreff", exact: true }).fill("");
  await dialog.getByRole("button", { name: "Senden" }).click();
  await expect(dialog.getByRole("alert")).toContainText("keinen Betreff");
  await dialog.getByRole("button", { name: "Ohne Betreff senden" }).click();
  await expect(area(page).getByRole("status").filter({ hasText: "Mail gesendet." })).toBeVisible();
  await expect(row(page, "Programm für Freitag").getByLabel("Beantwortet")).toBeVisible();
});

test("M26 drops every mail shown when the password manager locks", async ({ page }) => {
  await setUp(page);
  await row(page, "Programm für Freitag").click();
  await expect(reader(page)).toBeVisible();
  await page.evaluate(() => localStorage.setItem("fake.enigmaIdleSeconds", "2"));
  await expect(page.getByRole("form", { name: "Tresor entsperren" })).toBeVisible({
    timeout: 12_000,
  });
  await expect(area(page).getByText("Programm für Freitag")).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem("fake.enigmaIdleSeconds"));

  // Leaving the area does not lock: mail only uses the vault for its keys.
  const form = page.getByRole("form", { name: "Tresor entsperren" });
  await form.getByLabel("Master-Passwort").fill(MASTER);
  await form.getByRole("button", { name: "Entsperren" }).click();
  await expect(mailList(page).getByRole("button")).toHaveCount(3);
  await page.getByRole("button", { name: "Kalender" }).click();
  await openMail(page);
  await expect(mailList(page).getByRole("button")).toHaveCount(3);
});
