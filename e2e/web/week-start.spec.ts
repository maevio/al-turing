import { expect, type Page, test } from "@playwright/test";

// The first day of the week on this device (D-134, SET-12): the calendar begins its months and weeks
// there. Dates are relative to today, so the test holds on any day.

const addDays = (date: Date, count: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
const shortDay = (date: Date) => new Intl.DateTimeFormat("de", { weekday: "short" }).format(date);
const weekTitle = (first: Date) =>
  new Intl.DateTimeFormat("de", { day: "numeric", month: "long", year: "numeric" }).formatRange(
    first,
    addDays(first, 6),
  );

const calendar = (page: Page) => page.getByRole("region", { name: "Kalender" });
const firstColumn = (page: Page) => calendar(page).getByRole("columnheader").first();
const firstCell = (page: Page) => calendar(page).getByRole("row").nth(1).getByRole("cell").first();

async function chooseWeekStart(page: Page, day: "Montag" | "Sonntag") {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: "Sprache und Region" }).click();
  await settings
    .getByRole("radiogroup", { name: "Erster Tag der Woche" })
    .getByText(day, { exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(settings).toHaveCount(0);
}

async function openCalendar(page: Page) {
  await page.getByRole("button", { name: "Kalender", exact: true }).click();
  await expect(calendar(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.calendar.mode");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("D-134 weeks begin on Monday or on Sunday, as chosen on this device", async ({ page }) => {
  const today = new Date();
  const monday = addDays(today, -((today.getDay() + 6) % 7));
  const sunday = addDays(today, -today.getDay());

  // As before: the month begins its weeks on Monday.
  await openCalendar(page);
  await expect(firstColumn(page)).toHaveText(shortDay(monday));
  await expect(firstCell(page)).toHaveAccessibleName(/^Montag/);

  await chooseWeekStart(page, "Sonntag");
  await expect(firstColumn(page)).toHaveText(shortDay(sunday));
  await expect(firstCell(page)).toHaveAccessibleName(/^Sonntag/);
  await calendar(page).getByText("Woche", { exact: true }).click();
  await expect(calendar(page).getByRole("heading", { level: 1 })).toHaveAccessibleName(
    weekTitle(sunday),
  );

  // The choice holds over a restart (the calendar opens on the month again) and can be taken back.
  await page.reload();
  await openCalendar(page);
  await expect(firstColumn(page)).toHaveText(shortDay(sunday));
  await calendar(page).getByText("Woche", { exact: true }).click();
  await expect(calendar(page).getByRole("heading", { level: 1 })).toHaveAccessibleName(
    weekTitle(sunday),
  );
  await chooseWeekStart(page, "Montag");
  await expect(calendar(page).getByRole("heading", { level: 1 })).toHaveAccessibleName(
    weekTitle(monday),
  );
});
