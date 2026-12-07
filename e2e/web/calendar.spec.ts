import { expect, type Page, test } from "@playwright/test";

// The calendar (M19-2, D-93): own events are records of the collection "Termine"; the dates of every
// collection show too; month, week and list; a click opens the record. Dates are relative to today,
// so the test holds on any day.

const pad = (value: number) => String(value).padStart(2, "0");
const dayText = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const addDays = (date: Date, count: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
const cellName = (date: Date) =>
  new Intl.DateTimeFormat("de", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
const listName = (date: Date) =>
  new Intl.DateTimeFormat("de", { weekday: "long", day: "numeric", month: "long" }).format(date);

const isMac = process.platform === "darwin";
const calendar = (page: Page) => page.getByRole("region", { name: "Kalender" });
const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Neuer Termin" });
const mode = (page: Page, name: "Monat" | "Woche" | "Liste") =>
  calendar(page).getByText(name, { exact: true }).click();

async function openCalendar(page: Page) {
  await page.getByRole("button", { name: "Kalender", exact: true }).click();
  await expect(calendar(page)).toBeVisible();
}

async function startEvent(page: Page, title: string) {
  await calendar(page).getByRole("button", { name: "Neuer Termin" }).click();
  const field = dialog(page).getByLabel("Titel");
  await expect(field).toBeFocused();
  await field.fill(title);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.calendar.mode");
    localStorage.removeItem("ui.calendar.hidden");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M19-2 own events: month, week and list; a click opens the record", async ({ page }) => {
  const today = new Date();
  await openCalendar(page);
  await expect(page.getByRole("button", { name: "Kalender", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await expect(calendar(page).getByRole("heading", { level: 1 })).toHaveAccessibleName(
    new Intl.DateTimeFormat("de", { month: "long", year: "numeric" }).format(today),
  );

  // An end before the start is refused with a reason.
  await startEvent(page, "Falsch");
  await dialog(page).getByLabel("Ende (Uhrzeit)").fill("08:00");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page).getByRole("alert")).toHaveText("Das Ende liegt vor dem Beginn.");
  await dialog(page).getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog(page)).toBeHidden();

  // A timed event today (the dialog starts on today, 09:00 to 10:00).
  await startEvent(page, "Zahnarzt");
  await dialog(page).getByLabel("Ort").fill("Praxis am Markt");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(tree(page).getByRole("treeitem", { name: "Termine" })).toBeVisible();
  const todayCell = calendar(page).getByRole("cell", { name: cellName(today) });
  await expect(todayCell.getByRole("button", { name: /Zahnarzt/ })).toContainText("09:00");

  // A whole-day event over three days, from tomorrow on.
  await startEvent(page, "Urlaub");
  await dialog(page).getByLabel("Ganztägig").check();
  await expect(dialog(page).getByLabel("Beginn (Uhrzeit)")).toHaveCount(0);
  // Required fields carry a star in their label, so they are found by their name.
  await dialog(page)
    .getByRole("textbox", { name: "Beginn", exact: true })
    .fill(dayText(addDays(today, 1)));
  await dialog(page)
    .getByRole("textbox", { name: "Ende", exact: true })
    .fill(dayText(addDays(today, 3)));
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page)).toBeHidden();

  await mode(page, "Woche");
  await expect(calendar(page).getByRole("button", { name: /Zahnarzt/ })).toBeVisible();

  await mode(page, "Liste");
  await expect(calendar(page).getByRole("heading", { level: 1 })).toHaveAccessibleName(
    `Ab ${new Intl.DateTimeFormat("de", { day: "numeric", month: "long" }).format(today)}`,
  );
  const first = calendar(page).getByRole("region", { name: listName(today) });
  await expect(first.getByRole("heading")).toHaveText("Heute");
  await expect(first.getByRole("button", { name: /Zahnarzt/ })).toContainText("09:00–10:00");
  for (const offset of [1, 2, 3]) {
    const day = calendar(page).getByRole("region", { name: listName(addDays(today, offset)) });
    await expect(day.getByRole("button", { name: /Urlaub/ })).toContainText("ganztägig");
  }
  await expect(
    calendar(page).getByRole("region", { name: listName(addDays(today, 4)) }),
  ).toHaveCount(0);

  // The record holds the event: time with the time of day and an end, and the place.
  await first.getByRole("button", { name: /Zahnarzt/ }).click();
  await expect(page.getByLabel("Titel des Datensatzes")).toHaveValue("Zahnarzt");
  await expect(page.getByLabel("Zeit von „Zahnarzt“", { exact: true })).toHaveValue(
    `${dayText(today)}T09:00`,
  );
  await expect(page.getByLabel("Ende von Zeit von „Zahnarzt“")).toHaveValue(
    `${dayText(today)}T10:00`,
  );
  // Text on a record page is rich text, not an input.
  await expect(page.getByLabel("Ort von „Zahnarzt“")).toHaveText("Praxis am Markt");

  // Back returns to the calendar as it was.
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(calendar(page).getByRole("region", { name: listName(today) })).toBeVisible();

  // Events are records, so the search finds them by title and place.
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(page.getByRole("combobox", { name: "Suchen" })).toBeFocused();
  await page.keyboard.type("Markt");
  const hits = page.getByRole("listbox", { name: "Treffer" }).getByRole("option");
  await expect(hits).toHaveCount(1);
  await expect(hits.first()).toContainText("Zahnarzt");
  await page.keyboard.press("Escape");

  // A whole day stays a day on its record (not midnight).
  await calendar(page)
    .getByRole("region", { name: listName(addDays(today, 1)) })
    .getByRole("button", { name: /Urlaub/ })
    .click();
  await expect(page.getByLabel("Zeit von „Urlaub“", { exact: true })).toHaveValue(
    dayText(addDays(today, 1)),
  );
  await expect(page.getByLabel("Ende von Zeit von „Urlaub“")).toHaveValue(
    dayText(addDays(today, 3)),
  );
});

test("M19-2 dates of every collection show; the legend hides a collection", async ({ page }) => {
  const today = new Date();
  // A collection of its own with a date property.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const name = tree(page).getByRole("textbox");
  await name.fill("Aufgaben");
  await name.press("Enter");
  const view = page.getByRole("region", { name: "Sammlung" });
  const schema = view.getByRole("group", { name: "Eigenschaften" });
  await schema.getByRole("textbox", { name: "Neue Eigenschaft" }).fill("Fällig");
  await schema.getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: "Datum", exact: true }).click();
  await schema.getByRole("button", { name: "Hinzufügen" }).click();
  const records = view.getByRole("table", { name: "Datensätze" });
  await view.getByRole("button", { name: "Neuer Datensatz" }).click();
  const title = records.getByLabel("Titel des Datensatzes").first();
  await expect(title).toBeFocused();
  await title.fill("Steuer");
  await title.press("Enter");
  await expect(
    records.locator('input[aria-label="Titel des Datensatzes"][value="Steuer"]'),
  ).toBeVisible();
  const due = records.getByLabel("Fällig von „Steuer“", { exact: true });
  await due.fill(dayText(today));
  await due.blur();
  await expect(due).toHaveValue(dayText(today));

  await openCalendar(page);
  const chip = calendar(page)
    .getByRole("cell", { name: cellName(today) })
    .getByRole("button", { name: /Steuer/ });
  await expect(chip).toBeVisible();
  const legend = calendar(page).getByRole("group", { name: "Angezeigte Kalender" });
  const toggle = legend.getByRole("button", { name: "Aufgaben" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(chip).toHaveCount(0);
  // The choice stays when coming back (web mode keeps no data across a reload).
  await tree(page).getByRole("treeitem", { name: "Aufgaben" }).click();
  await expect(view).toBeVisible();
  await openCalendar(page);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(chip).toBeVisible();
  // A click on the chip opens the record.
  await chip.click();
  await expect(page.getByLabel("Titel des Datensatzes")).toHaveValue("Steuer");
});

test("M19-2 BH-DND-13 events move to another day: drag, Alt+arrows, undo", async ({ page }) => {
  const today = new Date();
  const tomorrow = addDays(today, 1);
  const cell = (date: Date) => calendar(page).getByRole("cell", { name: cellName(date) });
  const chipOn = (date: Date) => cell(date).getByRole("button", { name: /Zahnarzt/ });
  await openCalendar(page);
  await startEvent(page, "Zahnarzt");
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page)).toBeHidden();

  // Tomorrow may start the next row, partly below the view: a drag that has to scroll on its way
  // breaks off, so both days are in view first (as in calendar-connected.spec.ts).
  await cell(tomorrow).scrollIntoViewIfNeeded();
  await chipOn(today).dragTo(cell(tomorrow));
  await expect(chipOn(tomorrow)).toContainText("09:00");
  await expect(chipOn(today)).toHaveCount(0);
  // Only the date changed: the time of day and the length stay.
  await chipOn(tomorrow).click();
  await expect(page.getByLabel("Zeit von „Zahnarzt“", { exact: true })).toHaveValue(
    `${dayText(tomorrow)}T09:00`,
  );
  await expect(page.getByLabel("Ende von Zeit von „Zahnarzt“")).toHaveValue(
    `${dayText(tomorrow)}T10:00`,
  );
  await page.getByRole("button", { name: "Zurück", exact: true }).click();

  // Alt+arrow keys move the focused event, which keeps the focus.
  await chipOn(tomorrow).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(chipOn(today)).toBeFocused();
  // Undo takes the last move back, redo does it again.
  await page.keyboard.press(isMac ? "Meta+z" : "Control+z");
  await expect(chipOn(tomorrow)).toBeVisible();
  await expect(chipOn(today)).toHaveCount(0);
  await page.keyboard.press(isMac ? "Meta+Shift+z" : "Control+Shift+z");
  await expect(chipOn(today)).toBeVisible();
});
