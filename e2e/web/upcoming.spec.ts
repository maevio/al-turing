import { expect, type Page, test } from "@playwright/test";

// "Anstehend" in the sidebar (M19-4): the next events from every collection the calendar shows,
// grouped by day; it follows the calendar's legend and changes to records at once. A whole-day
// event today and an event tomorrow keep the test independent of the time of day.

const pad = (value: number) => String(value).padStart(2, "0");
const dayText = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const calendar = (page: Page) => page.getByRole("region", { name: "Kalender" });
const upcoming = (page: Page) =>
  page.getByRole("navigation", { name: "Seitenleiste" }).getByRole("region", { name: "Anstehend" });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Neuer Termin" });

async function newEvent(page: Page, title: string, fields: { allDay?: boolean; day?: string }) {
  await calendar(page).getByRole("button", { name: "Neuer Termin" }).click();
  await expect(dialog(page).getByLabel("Titel")).toBeFocused();
  await dialog(page).getByLabel("Titel").fill(title);
  if (fields.allDay) await dialog(page).getByLabel("Ganztägig").check();
  if (fields.day) {
    await dialog(page).getByRole("textbox", { name: "Beginn", exact: true }).fill(fields.day);
  }
  await dialog(page).getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.calendar.hidden");
    localStorage.removeItem("ui.sidebar.collapsed");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M19-4 upcoming events in the sidebar: by day, legend, open, trash", async ({ page }) => {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  // Nothing planned, no calendar in use: no section.
  await expect(upcoming(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Kalender", exact: true }).click();
  await newEvent(page, "Geburtstag", { allDay: true });
  await newEvent(page, "Zahnarzt", { day: dayText(tomorrow) });

  const today = upcoming(page).getByRole("region", { name: "Heute" });
  const next = upcoming(page).getByRole("region", { name: "Morgen" });
  await expect(today.getByRole("button", { name: /Geburtstag/ })).toContainText("ganztägig");
  await expect(next.getByRole("button", { name: /Zahnarzt/ })).toContainText("09:00");
  await expect(page.getByRole("button", { name: /^Anstehend/ })).toContainText("2");

  // The calendar's legend decides what shows here too.
  const legend = calendar(page).getByRole("group", { name: "Angezeigte Kalender" });
  await legend.getByRole("button", { name: "Termine" }).click();
  await expect(upcoming(page)).toContainText("Keine Termine in den nächsten 7 Tagen.");
  await legend.getByRole("button", { name: "Termine" }).click();
  await expect(next.getByRole("button", { name: /Zahnarzt/ })).toBeVisible();

  // A click opens the event; in the trash, it leaves the list at once.
  await next.getByRole("button", { name: /Zahnarzt/ }).click();
  await expect(page.getByLabel("Titel des Datensatzes")).toHaveValue("Zahnarzt");
  await page.getByRole("button", { name: "„Zahnarzt“ in den Papierkorb" }).click();
  await expect(upcoming(page).getByRole("button", { name: /Zahnarzt/ })).toHaveCount(0);
  await expect(today.getByRole("button", { name: /Geburtstag/ })).toBeVisible();

  // The section folds away like the others.
  await page.getByRole("button", { name: /^Anstehend/ }).click();
  await expect(upcoming(page)).toHaveCount(0);
});
