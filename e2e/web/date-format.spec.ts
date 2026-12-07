import { expect, type Page, test } from "@playwright/test";

// The date and time format of this device (SET-12, D-137): "like the language" writes as before; a
// chosen format applies at once to dates in the text and to moments such as the time a page went to
// the trash, and the choice outlives a reload. (Pages of the web mode do not; the choice does.)

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const chip = (page: Page) => editor(page).getByRole("button", { name: /^Datum .* ändern$/ });
const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const settings = (page: Page) => page.getByRole("dialog", { name: "Einstellungen" });

async function openRegion(page: Page) {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  await settings(page).getByRole("tab", { name: "Sprache und Region" }).click();
}

async function chooseFormats(page: Page, date: RegExp, time: string) {
  await openRegion(page);
  await settings(page).getByLabel("Datumsformat").click();
  await page.getByRole("option", { name: date }).click();
  await settings(page)
    .getByRole("radiogroup", { name: "Uhrzeit" })
    .getByText(time, { exact: false })
    .click();
  await page.keyboard.press("Escape");
  await expect(settings(page)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  // Wednesday, 2 December 2026, 14:30; the clock stands still, timers keep running.
  await page.clock.setFixedTime(new Date(2026, 11, 2, 14, 30));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("SET-12 dates and times follow the format chosen on this device", async ({ page }) => {
  await newPage(page, "Termine");
  await editor(page).click();
  await page.keyboard.type("/datum");
  await page
    .getByRole("listbox")
    .getByRole("option", { name: /^Datum Heute einfügen/ })
    .click();
  await page.keyboard.press("Escape");
  await expect(chip(page)).toHaveText("02.12.2026");

  await newPage(page, "Entwurf");
  await tree(page).getByRole("treeitem", { name: "Entwurf", exact: true }).hover();
  await page.getByRole("button", { name: "Aktionen für „Entwurf“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await page.getByRole("button", { name: "Papierkorb (1)" }).click();
  const trash = page.getByRole("dialog", { name: "Papierkorb" });
  await expect(trash.getByText("Gelöscht am 02.12.2026, 14:30")).toBeVisible();
  await page.keyboard.press("Escape");

  // The examples in the choice show today in each format.
  await openRegion(page);
  await settings(page).getByLabel("Datumsformat").click();
  await expect(page.getByRole("option", { name: "Wie die Sprache (02.12.2026)" })).toBeVisible();
  await expect(page.getByRole("option", { name: "12/02/2026 (Monat/Tag/Jahr)" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  await chooseFormats(page, /^2026-12-02/, "12 Stunden");
  await tree(page).getByRole("treeitem", { name: "Termine", exact: true }).click();
  await expect(chip(page)).toHaveText("2026-12-02");
  await page.getByRole("button", { name: "Papierkorb (1)" }).click();
  await expect(trash.getByText(/^Gelöscht am 2026-12-02, 2:30\sPM$/)).toBeVisible();
  await page.keyboard.press("Escape");

  // In words, and back to the language.
  await chooseFormats(page, /ausgeschrieben/, "Wie die Sprache");
  await expect(chip(page)).toHaveText("2. Dezember 2026");

  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await openRegion(page);
  await expect(settings(page).getByLabel("Datumsformat")).toHaveValue(
    "2. Dezember 2026 (ausgeschrieben)",
  );
});
