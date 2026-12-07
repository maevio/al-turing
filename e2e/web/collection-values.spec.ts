import { expect, type Page, test } from "@playwright/test";

// Values of records (M7-3: DB-04…07, DB-09…11, DB-33; docs/DATABASES.md §4, §7).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const cell = (page: Page, property: string, record: string) =>
  records(page).getByLabel(`${property} von „${record}“`, { exact: true });

async function newCollection(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill(name);
  await field.press("Enter");
  await expect(view(page)).toBeVisible();
}

async function newRecord(page: Page, title: string) {
  const before = await records(page).getByLabel("Titel des Datensatzes").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(cellTitle(page, title)).toBeVisible();
}

// A record is known by its title only once the core has confirmed it.
const cellTitle = (page: Page, title: string) =>
  records(page).locator(`input[aria-label="Titel des Datensatzes"][value="${title}"]`);

async function addProperty(page: Page, name: string, type: string) {
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  await schema(page).getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await schema(page).getByRole("button", { name: "Hinzufügen" }).click();
  await expect(records(page).getByRole("columnheader", { name, exact: true })).toBeVisible();
}

async function typeInto(page: Page, property: string, record: string, text: string) {
  const field = cell(page, property, record);
  await field.click();
  await field.fill(text);
  await field.press("Enter");
}

async function pickOption(page: Page, property: string, record: string, name: string) {
  await cell(page, property, record).click();
  await page.getByRole("textbox", { name: "Option suchen oder anlegen" }).fill(name);
  await page.getByRole("option").first().click();
}

async function changeType(page: Page, property: string, type: string) {
  await schema(page).getByLabel(`Art von „${property}“`, { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  return page.getByRole("dialog", { name: `„${property}“ zu „${type}“ ändern?` });
}

async function leaveAndReturn(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name }).click();
  await expect(view(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-04 DB-05 DB-09 DB-10 text, number, date and checkbox are stored", async ({ page }) => {
  await newCollection(page, "Ausgaben");
  await addProperty(page, "Notiz", "Text");
  await addProperty(page, "Preis", "Zahl");
  await addProperty(page, "Tag", "Datum");
  await addProperty(page, "Bezahlt", "Checkbox");
  await newRecord(page, "Milch");

  await typeInto(page, "Notiz", "Milch", "Hafer, ungesüßt");
  await typeInto(page, "Preis", "Milch", "12,5");
  await cell(page, "Tag", "Milch").fill("2026-10-28");
  await cell(page, "Tag", "Milch").blur();
  await cell(page, "Bezahlt", "Milch").check();

  await expect(cell(page, "Preis", "Milch")).toHaveValue("12,5");
  await leaveAndReturn(page, "Ausgaben");
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("Hafer, ungesüßt");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("12,5");
  await expect(cell(page, "Tag", "Milch")).toHaveValue("2026-10-28");
  await expect(cell(page, "Bezahlt", "Milch")).toBeChecked();

  // Clearing removes the value again.
  await typeInto(page, "Notiz", "Milch", "");
  await cell(page, "Bezahlt", "Milch").uncheck();
  await leaveAndReturn(page, "Ausgaben");
  await expect(cell(page, "Notiz", "Milch")).toHaveValue("");
  await expect(cell(page, "Bezahlt", "Milch")).not.toBeChecked();
});

test("DB-05 a number shows in its format; what is no number is not saved", async ({ page }) => {
  await newCollection(page, "Preise");
  await addProperty(page, "Preis", "Zahl");
  await newRecord(page, "Milch");
  await typeInto(page, "Preis", "Milch", "1234,5");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("1.234,5");

  await schema(page).getByLabel("Darstellung von „Preis“").click();
  await page.getByRole("option", { name: "Euro" }).click();
  await schema(page).getByLabel("Dezimalstellen von „Preis“").click();
  await page.getByRole("option", { name: "2", exact: true }).click();
  await expect(cell(page, "Preis", "Milch")).toHaveValue(/^1\.234,50\s€$/);

  // Editing shows the plain number.
  await cell(page, "Preis", "Milch").click();
  await expect(cell(page, "Preis", "Milch")).toHaveValue("1234,5");
  await cell(page, "Preis", "Milch").fill("zwölf");
  await cell(page, "Preis", "Milch").blur();
  await expect(records(page)).toContainText("Das ist keine Zahl.");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("zwölf");

  await cell(page, "Preis", "Milch").fill("12");
  await cell(page, "Preis", "Milch").press("Enter");
  await expect(cell(page, "Preis", "Milch")).toHaveValue(/^12,00\s€$/);
  await expect(records(page)).not.toContainText("Das ist keine Zahl.");

  await schema(page).getByLabel("Als Balken").check();
  await expect(records(page).locator('[class*="barTrack"]')).toHaveCount(1);
});

test("DB-09 a date can have a time and be a range", async ({ page }) => {
  await newCollection(page, "Termine");
  await addProperty(page, "Wann", "Datum");
  await newRecord(page, "Besuch");
  await schema(page).getByLabel("Mit Uhrzeit").check();
  await schema(page).getByLabel("Zeitraum").check();
  const start = cell(page, "Wann", "Besuch");
  const end = records(page).getByLabel("Ende von Wann von „Besuch“");
  await start.fill("2026-10-28T14:30");
  await start.blur();
  await end.fill("2026-10-29T09:15");
  await end.blur();
  await leaveAndReturn(page, "Termine");
  await expect(cell(page, "Wann", "Besuch")).toHaveValue("2026-10-28T14:30");
  await expect(records(page).getByLabel("Ende von Wann von „Besuch“")).toHaveValue(
    "2026-10-29T09:15",
  );
  // Without the time, the same value shows its days; the time stays until someone edits.
  await schema(page).getByLabel("Mit Uhrzeit").uncheck();
  await expect(cell(page, "Wann", "Besuch")).toHaveValue("2026-10-28");
});

test("DB-06 DB-07 options appear by typing, in colors, and deleted ones are marked", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Laden", "Auswahl");
  await addProperty(page, "Listen", "Mehrfachauswahl");
  await newRecord(page, "Milch");
  await newRecord(page, "Brot");

  // New by typing; the second record finds it.
  await cell(page, "Laden", "Milch").click();
  const search = page.getByRole("textbox", { name: "Option suchen oder anlegen" });
  await search.fill("Markt");
  await page.getByRole("option", { name: "„Markt“ anlegen" }).click();
  await expect(cell(page, "Laden", "Milch")).toHaveText("Markt");
  await cell(page, "Laden", "Brot").click();
  await expect(page.getByRole("option", { name: "Markt" })).toBeVisible();
  await page.getByRole("option", { name: "Markt" }).click();
  await expect(cell(page, "Laden", "Brot")).toHaveText("Markt");

  // Only one option at a time.
  await pickOption(page, "Laden", "Brot", "Bäcker");
  await expect(cell(page, "Laden", "Brot")).toHaveText("Bäcker");

  // Several at once, shown in the order of the schema.
  await cell(page, "Listen", "Milch").click();
  await search.fill("Woche");
  await page.getByRole("option", { name: "„Woche“ anlegen" }).click();
  await search.fill("Vorrat");
  await page.getByRole("option", { name: "„Vorrat“ anlegen" }).click();
  await expect(cell(page, "Listen", "Milch")).toHaveText("WocheVorrat");
  await page.keyboard.press("Escape");

  await leaveAndReturn(page, "Einkauf");
  await expect(cell(page, "Laden", "Milch")).toHaveText("Markt");
  await expect(cell(page, "Listen", "Milch")).toHaveText("WocheVorrat");

  // Choosing again takes it out.
  await cell(page, "Listen", "Milch").click();
  await page.getByRole("option", { name: "Woche" }).click();
  await expect(cell(page, "Listen", "Milch")).toHaveText("Vorrat");
  await page.keyboard.press("Escape");

  // Options have colors and can be edited in the schema.
  const options = schema(page).getByRole("group", { name: "Optionen von „Laden“" });
  await options.getByRole("button", { name: "Option „Markt“ bearbeiten" }).click();
  const before = await cell(page, "Laden", "Milch")
    .locator("span")
    .first()
    .evaluate((chip) => getComputedStyle(chip).backgroundColor);
  await page.getByRole("button", { name: "Farbe Blau" }).click();
  await expect
    .poll(() =>
      cell(page, "Laden", "Milch")
        .locator("span")
        .first()
        .evaluate((chip) => getComputedStyle(chip).backgroundColor),
    )
    .not.toBe(before);

  // Deleting an option keeps the value, marked; restoring brings the name back.
  await page.getByRole("button", { name: "Option löschen" }).click();
  await expect(cell(page, "Laden", "Milch")).toContainText("gelöschte Option");
  await options.getByRole("button", { name: "Option „Markt“ wiederherstellen" }).click();
  await expect(cell(page, "Laden", "Milch")).toHaveText("Markt");
  await view(page).screenshot({ path: test.info().outputPath("collection-values.png") });
});

test("DB-33 a type change shows a preview and keeps what cannot be converted", async ({ page }) => {
  await newCollection(page, "Ausgaben");
  await addProperty(page, "Preis", "Text");
  await newRecord(page, "Milch");
  await newRecord(page, "Brot");
  await typeInto(page, "Preis", "Milch", "12,5");
  await typeInto(page, "Preis", "Brot", "zwölf");
  await expect(cell(page, "Preis", "Brot")).toHaveValue("zwölf");

  // Cancel changes nothing.
  let dialog = await changeType(page, "Preis", "Zahl");
  await expect(dialog).toContainText("1 von 2 Werten lassen sich nicht umwandeln");
  await expect(dialog).toContainText("Zum Beispiel: zwölf");
  await expect(dialog).toContainText("Vorher wird eine Version der Sammlung gespeichert");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(schema(page).getByLabel("Art von „Preis“", { exact: true })).toHaveValue("Text");
  await expect(cell(page, "Preis", "Brot")).toHaveValue("zwölf");

  dialog = await changeType(page, "Preis", "Zahl");
  await dialog.getByRole("button", { name: "Art ändern" }).click();
  await expect(dialog).toBeHidden();
  await expect(schema(page).getByLabel("Art von „Preis“", { exact: true })).toHaveValue("Zahl");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("12,5");
  await expect(records(page)).toContainText("Alter Wert: zwölf");

  // Nothing is lost: back to text, every value is as it was.
  dialog = await changeType(page, "Preis", "Text");
  await expect(dialog).toContainText("Alle 2 Werte lassen sich umwandeln.");
  await dialog.getByRole("button", { name: "Art ändern" }).click();
  await expect(dialog).toBeHidden();
  await expect(cell(page, "Preis", "Brot")).toHaveValue("zwölf");
  await expect(records(page)).not.toContainText("Alter Wert");
  await expect(cell(page, "Preis", "Milch")).toHaveValue("12,5");

  // An old value becomes a value of the new type once someone edits it.
  dialog = await changeType(page, "Preis", "Zahl");
  await dialog.getByRole("button", { name: "Art ändern" }).click();
  await expect(records(page)).toContainText("Alter Wert: zwölf");
  await typeInto(page, "Preis", "Brot", "12");
  await expect(records(page)).not.toContainText("Alter Wert");
  await expect(cell(page, "Preis", "Brot")).toHaveValue("12");
});

test("DB-33 texts become options when a text property becomes a selection", async ({ page }) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Laden", "Text");
  await newRecord(page, "Milch");
  await newRecord(page, "Brot");
  await typeInto(page, "Laden", "Milch", "Markt");
  await typeInto(page, "Laden", "Brot", "markt");
  await expect(cell(page, "Laden", "Brot")).toHaveValue("markt");

  const dialog = await changeType(page, "Laden", "Auswahl");
  await expect(dialog).toContainText("Neue Optionen: Markt");
  await dialog.getByRole("button", { name: "Art ändern" }).click();
  await expect(dialog).toBeHidden();
  await expect(cell(page, "Laden", "Milch")).toHaveText("Markt");
  await expect(cell(page, "Laden", "Brot")).toHaveText("Markt");
});

/** Links the fake backend was asked to open (it logs them, web mode cannot open anything). */
function openedLinks(page: Page): string[] {
  const opened: string[] = [];
  page.on("console", (message) => {
    const match = /^\[fake\] open_external (.+)$/.exec(message.text());
    if (match?.[1]) opened.push(match[1]);
  });
  return opened;
}

test("DB-11 web addresses, e-mail addresses and phone numbers open after a question", async ({
  page,
}) => {
  const opened = openedLinks(page);
  await newCollection(page, "Kontakte");
  await addProperty(page, "Webseite", "URL");
  await addProperty(page, "Mail", "E-Mail");
  await addProperty(page, "Telefon", "Telefon");
  await newRecord(page, "Bäckerei");

  // What does not look like an address is kept, but there is nothing to open.
  await typeInto(page, "Mail", "Bäckerei", "fragt nach");
  await expect(cell(page, "Mail", "Bäckerei")).toHaveValue("fragt nach");
  await expect(records(page).getByRole("button", { name: /^E-Mail an/ })).toHaveCount(0);

  await typeInto(page, "Webseite", "Bäckerei", "example.com/laden");
  await typeInto(page, "Mail", "Bäckerei", " bestellung@krume.example ");
  await typeInto(page, "Telefon", "Bäckerei", "+49 (0)30 1234567");
  await expect(cell(page, "Mail", "Bäckerei")).toHaveValue("bestellung@krume.example");

  // Each opens with the link the system understands, and only after the question (ED-22).
  const dialog = page.getByRole("dialog", { name: "Link öffnen?" });
  for (const [button, link] of [
    ["Link „example.com/laden“ öffnen", "https://example.com/laden"],
    ["E-Mail an „bestellung@krume.example“ schreiben", "mailto:bestellung@krume.example"],
    ["„+49 (0)30 1234567“ anrufen", "tel:+49301234567"],
  ] as const) {
    await records(page).getByRole("button", { name: button, exact: true }).click();
    await expect(dialog).toContainText(link);
    await dialog.getByRole("button", { name: "Abbrechen" }).click();
    await expect(dialog).toBeHidden();
  }
  expect(opened).toEqual([]);
  await records(page).getByRole("button", { name: "„+49 (0)30 1234567“ anrufen" }).click();
  await dialog.getByRole("button", { name: "Öffnen" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => opened).toEqual(["tel:+49301234567"]);

  await leaveAndReturn(page, "Kontakte");
  await expect(cell(page, "Webseite", "Bäckerei")).toHaveValue("example.com/laden");
  await expect(cell(page, "Telefon", "Bäckerei")).toHaveValue("+49 (0)30 1234567");

  // On the record's page in the peek, Escape closes only the question.
  await records(page).getByRole("button", { name: "„Bäckerei“ öffnen" }).click();
  const peek = page.getByRole("dialog", { name: "Datensatz" });
  await peek.getByRole("button", { name: "Link „example.com/laden“ öffnen" }).click();
  await expect(dialog).toContainText("https://example.com/laden");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(peek).toBeVisible();
});
