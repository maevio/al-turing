import { expect, type Page, test } from "@playwright/test";

// The calendar connected with the rest (M19-3): a collection shown as a calendar (DB-21) where
// dragging moves the date (BH-DND-13); whole days and times switched on a record's page; events
// linked from pages, with the links listed on the event's page.

const isMac = process.platform === "darwin";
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

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const calendar = (page: Page) => view(page).getByRole("region", { name: "Kalender der Sammlung" });
const workspaceCalendar = (page: Page) => page.getByRole("region", { name: "Kalender" });
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });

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

async function addDateProperty(page: Page, name: string) {
  const schema = view(page).getByRole("group", { name: "Eigenschaften" });
  await schema.getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  await schema.getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: "Datum", exact: true }).click();
  await schema.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(records(page).getByRole("columnheader", { name, exact: true })).toBeVisible();
}

async function newRecord(page: Page, title: string, property: string, day: string) {
  const before = await records(page).getByLabel("Titel des Datensatzes").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(
    records(page).locator(`input[aria-label="Titel des Datensatzes"][value="${title}"]`),
  ).toBeVisible();
  const date = records(page).getByLabel(`${property} von „${title}“`, { exact: true });
  await date.fill(day);
  await date.blur();
  await expect(date).toHaveValue(day);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.calendar.mode");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M19-3 DB-21 a collection as a calendar: records by date, drag, undo, new record", async ({
  page,
}) => {
  const today = new Date();
  const tomorrow = addDays(today, 1);
  const cell = (date: Date) => calendar(page).getByRole("cell", { name: cellName(date) });
  const chipOn = (date: Date, title: string) =>
    cell(date).getByRole("button", { name: new RegExp(title) });

  await newCollection(page, "Aufgaben");
  await addDateProperty(page, "Fällig");
  await newRecord(page, "Steuer", "Fällig", dayText(today));

  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neuer Kalender" }).click();
  await expect(view(page).getByRole("tab", { name: "Kalender" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(calendar(page).getByRole("heading", { level: 2 })).toHaveText(
    new Intl.DateTimeFormat("de", { month: "long", year: "numeric" }).format(today),
  );
  await expect(calendar(page).getByRole("combobox", { name: "Datum aus" })).toHaveValue("Fällig");
  // Sorting and columns do not apply to a calendar; filters do.
  await expect(view(page).getByRole("button", { name: /^Filter/ })).toBeVisible();
  await expect(view(page).getByRole("button", { name: /^Sortier/ })).toHaveCount(0);

  // Dragging changes the date; the page's undo takes it back. Tomorrow may start the next row, partly
  // below the view: a drag that has to scroll on its way breaks off, so both days are in view first.
  await cell(tomorrow).scrollIntoViewIfNeeded();
  await chipOn(today, "Steuer").dragTo(cell(tomorrow));
  await expect(chipOn(tomorrow, "Steuer")).toBeVisible();
  await expect(chipOn(today, "Steuer")).toHaveCount(0);
  await page.keyboard.press(isMac ? "Meta+z" : "Control+z");
  await expect(chipOn(today, "Steuer")).toBeVisible();
  await expect(chipOn(tomorrow, "Steuer")).toHaveCount(0);

  // A double click on a day adds a record there, opened beside the view for its title.
  await cell(tomorrow).dblclick({ position: { x: 60, y: 70 } });
  const title = peek(page).getByLabel("Titel des Datensatzes");
  await title.fill("Arzt");
  await title.press("Enter");
  await expect(peek(page).getByLabel("Fällig von „Arzt“", { exact: true })).toHaveValue(
    dayText(tomorrow),
  );
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await expect(chipOn(tomorrow, "Arzt")).toBeVisible();

  // The week, and the choice of month or week stays with the view.
  await calendar(page).getByText("Woche", { exact: true }).click();
  await expect(calendar(page).getByRole("button", { name: /Steuer/ })).toBeVisible();
  await view(page).getByRole("tab", { name: "Tabelle" }).click();
  await expect(records(page).getByLabel("Fällig von „Steuer“", { exact: true })).toHaveValue(
    dayText(today),
  );
  await view(page).getByRole("tab", { name: "Kalender" }).click();
  await expect(calendar(page).getByRole("radio", { name: "Woche" })).toBeChecked();
});

test("M19-3 an event switches between whole days and times on its page", async ({ page }) => {
  const today = new Date();
  await page.getByRole("button", { name: "Kalender", exact: true }).click();
  await workspaceCalendar(page).getByRole("button", { name: "Neuer Termin" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuer Termin" });
  await expect(dialog.getByLabel("Titel")).toBeFocused();
  await dialog.getByLabel("Titel").fill("Zahnarzt");
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog).toBeHidden();
  await workspaceCalendar(page)
    .getByRole("cell", { name: cellName(today) })
    .getByRole("button", { name: /Zahnarzt/ })
    .click();

  const start = page.getByLabel("Zeit von „Zahnarzt“", { exact: true });
  const end = page.getByLabel("Ende von Zeit von „Zahnarzt“");
  const allDay = page.getByRole("switch", { name: "„Zeit“ ganztägig" });
  await expect(start).toHaveValue(`${dayText(today)}T09:00`);
  await expect(allDay).not.toBeChecked();
  await allDay.click();
  await expect(allDay).toBeChecked();
  await expect(start).toHaveValue(dayText(today));
  await expect(end).toHaveValue("");
  await allDay.click();
  await expect(allDay).not.toBeChecked();
  await expect(start).toHaveValue(`${dayText(today)}T09:00`);
  await expect(end).toHaveValue(`${dayText(today)}T10:00`);
});

test("M19-3 a page links to an event; the event's page lists the link", async ({ page }) => {
  const today = new Date();
  await page.getByRole("button", { name: "Kalender", exact: true }).click();
  await workspaceCalendar(page).getByRole("button", { name: "Neuer Termin" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuer Termin" });
  await expect(dialog.getByLabel("Titel")).toBeFocused();
  await dialog.getByLabel("Titel").fill("Elternabend");
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog).toBeHidden();

  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const name = page.getByRole("textbox", { name: "Neuer Titel" });
  await name.fill("Schule");
  await name.press("Enter");
  const editor = page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
  await expect(editor).toBeFocused();
  await page.keyboard.type("Fragen für den ");
  await page.keyboard.type("[[Elter");
  await page
    .getByRole("listbox")
    .getByRole("option", { name: /^Elternabend/ })
    .click();

  await page.getByRole("button", { name: "Kalender", exact: true }).click();
  await workspaceCalendar(page)
    .getByRole("cell", { name: cellName(today) })
    .getByRole("button", { name: /Elternabend/ })
    .click();
  await expect(page.getByLabel("Titel des Datensatzes")).toHaveValue("Elternabend");
  const links = page.getByRole("region", { name: "Rückverweise" });
  await expect(links).toContainText("Schule");
  await expect(links).toContainText("Fragen für den");
});
