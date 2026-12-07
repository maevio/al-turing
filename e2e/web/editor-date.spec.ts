import { expect, type Page, test } from "@playwright/test";

// A date within text (ED-25, D-137): the insert menu makes one from words such as "nächsten
// Freitag", a click on it changes the day, and "/datum" inserts today with its field open. (Pages of
// the web mode do not outlive a reload; the core's tests cover storing, search and export.)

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
const paragraph = (page: Page) => editor(page).locator('[data-content-type="paragraph"]').first();
const words = (page: Page) => page.getByRole("textbox", { name: "Tag in Worten" });
const preview = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  // Wednesday, 2 December 2026; the clock stands still, timers keep running.
  await page.clock.setFixedTime(new Date(2026, 11, 2, 9, 0));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("ED-25 a day typed in words becomes a date in the text, and a click changes it", async ({
  page,
}) => {
  await newPage(page, "Termine");
  await editor(page).click();
  await page.keyboard.type("Abgabe ");
  // The menu stays open while the words are still on their way to a day.
  await page.keyboard.type("/nächsten Freitag");
  await expect(
    page.getByRole("listbox").getByRole("option", { name: /^Datum: Freitag, 4\. Dezember 2026/ }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  const chip = paragraph(page).getByRole("button", { name: /^Datum .* ändern$/ });
  await expect(chip).toHaveAccessibleName("Datum Freitag, 4. Dezember 2026 ändern");
  await expect(chip).toHaveText("04.12.2026");
  // The keyboard stays in the text, after the date and a space.
  await page.keyboard.type("oder später");
  await expect(paragraph(page)).toHaveText("Abgabe 04.12.2026 oder später");

  await chip.click();
  await expect(words(page)).toBeFocused();
  await page.keyboard.type("24.12.");
  await expect(preview(page, "Donnerstag, 24. Dezember 2026")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(words(page)).toBeHidden();
  await expect(chip).toHaveText("24.12.2026");
  await page.keyboard.type(" ok");
  await expect(paragraph(page)).toHaveText("Abgabe 24.12.2026 oder später ok");
});

test("ED-25 /datum inserts today with its field open; Escape keeps the day", async ({ page }) => {
  await newPage(page, "Heute");
  await editor(page).click();
  await page.keyboard.type("/datum");
  await expect(
    page.getByRole("listbox").getByRole("option", { name: /^Datum Heute einfügen/ }),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(words(page)).toBeFocused();
  const chip = paragraph(page).getByRole("button", { name: /^Datum .* ändern$/ });
  await expect(chip).toHaveText("02.12.2026");

  await page.keyboard.type("morgen");
  await expect(preview(page, "Donnerstag, 3. Dezember 2026")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(words(page)).toBeHidden();
  await expect(chip).toHaveText("02.12.2026");
  // Back in the text, right after the date.
  await page.keyboard.type("Besprechung");
  await expect(paragraph(page)).toHaveText("02.12.2026 Besprechung");
});
