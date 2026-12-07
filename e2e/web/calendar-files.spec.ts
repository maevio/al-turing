import { expect, type Page, test } from "@playwright/test";

// Calendar files (M19-5, D-93): add one, see its events read only (details on click, not movable),
// switch it off in the legend, read it again, remove it after asking; a file that is no calendar is
// refused with a reason. Web mode has no file dialog: the test puts the "chosen file" into
// localStorage, the fake backend reads it (the real reader is tested in Rust, tests/ics_calendars.rs).

const pad = (value: number) => String(value).padStart(2, "0");
const ics = (date: Date) =>
  `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
const addDays = (date: Date, count: number) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + count);
const cellName = (date: Date) =>
  new Intl.DateTimeFormat("de", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);

const calendar = (page: Page) => page.getByRole("region", { name: "Kalender" });
const legend = (page: Page) => calendar(page).getByRole("group", { name: "Angezeigte Kalender" });

function file(events: string[]): string {
  const blocks = events.map((event) => `BEGIN:VEVENT\r\n${event}\r\nEND:VEVENT\r\n`).join("");
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nX-WR-CALNAME:Feiertage\r\n${blocks}END:VCALENDAR\r\n`;
}

async function choose(page: Page, name: string, text: string) {
  await page.evaluate(
    (chosen) => localStorage.setItem("fake.calendarFile", JSON.stringify(chosen)),
    { name, text },
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.calendar.mode");
    localStorage.removeItem("ui.calendar.hidden");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page.getByRole("button", { name: "Kalender", exact: true }).click();
});

test("M19-5 a calendar file shows read only, follows the legend, is read again and removed", async ({
  page,
}) => {
  const today = new Date();
  const tomorrow = addDays(today, 1);
  const day = (date: Date) => calendar(page).getByRole("cell", { name: cellName(date) });
  await choose(
    page,
    "feiertage.ics",
    file([
      `UID:b\r\nDTSTART;VALUE=DATE:${ics(today)}\r\nDTEND;VALUE=DATE:${ics(tomorrow)}\r\nSUMMARY:Brückentag`,
    ]),
  );
  await calendar(page).getByRole("button", { name: "Kalenderdatei hinzufügen" }).click();
  const entry = legend(page).getByRole("button", { name: "Feiertage", exact: true });
  await expect(entry).toHaveAttribute("aria-pressed", "true");
  const chip = day(today).getByRole("button", { name: /Brückentag/ });
  await expect(chip).toHaveAttribute("draggable", "false");

  // A click shows what it is; it cannot be changed here.
  await chip.click();
  const details = page.getByRole("dialog", { name: "Brückentag" });
  await expect(details).toContainText("Nur lesbar – stammt aus der Kalenderdatei „Feiertage“.");
  await details.getByRole("button", { name: "Schließen" }).click();
  await expect(details).toBeHidden();
  // "Anstehend" shows it too.
  const sidebar = page.getByRole("navigation", { name: "Seitenleiste" });
  await expect(sidebar.getByRole("region", { name: "Anstehend" })).toContainText("Brückentag");

  await entry.click();
  await expect(chip).toHaveCount(0);
  await entry.click();
  await expect(chip).toBeVisible();

  // Reading again takes the changed file.
  await choose(
    page,
    "feiertage.ics",
    file([
      `UID:b\r\nDTSTART;VALUE=DATE:${ics(today)}\r\nDTEND;VALUE=DATE:${ics(tomorrow)}\r\nSUMMARY:Brückentag`,
      `UID:w\r\nDTSTART;VALUE=DATE:${ics(tomorrow)}\r\nSUMMARY:Werkstatt`,
    ]),
  );
  await legend(page).getByRole("button", { name: "Optionen für „Feiertage“" }).click();
  await page.getByRole("menuitem", { name: "Neu einlesen" }).click();
  await expect(day(tomorrow).getByRole("button", { name: /Werkstatt/ })).toBeVisible();

  // Removing asks first and leaves no trace in the calendar.
  await legend(page).getByRole("button", { name: "Optionen für „Feiertage“" }).click();
  await page.getByRole("menuitem", { name: "Entfernen …" }).click();
  const confirm = page.getByRole("dialog", { name: "„Feiertage“ entfernen?" });
  await expect(confirm).toContainText("Die Kalenderdatei selbst bleibt unverändert");
  await confirm.getByRole("button", { name: "Entfernen", exact: true }).click();
  await expect(entry).toHaveCount(0);
  await expect(calendar(page).getByRole("button", { name: /Brückentag|Werkstatt/ })).toHaveCount(0);
});

test("M19-5 a file that is no calendar is refused with a reason", async ({ page }) => {
  await choose(page, "einkauf.txt", "Milch, Brot");
  await calendar(page).getByRole("button", { name: "Kalenderdatei hinzufügen" }).click();
  await expect(calendar(page).getByRole("alert")).toContainText(
    "Die Kalenderdatei ließ sich nicht hinzufügen",
  );
  await expect(calendar(page).getByRole("alert")).toContainText("not a calendar file");
  await expect(legend(page)).toHaveCount(0);
});
