import { expect, type Page, test } from "@playwright/test";

// The start page "Heute" (M18-3): a greeting with today's date when no page is open, and under
// "Startseite" in the sidebar; cards with what is coming up, the pages used last and the favorites.

const home = (page: Page) => page.getByRole("region", { name: "Startseite" });
const card = (page: Page, name: string) => home(page).getByRole("region", { name });
const startRow = (page: Page) => page.getByRole("button", { name: "Startseite", exact: true });

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue(title);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.collapsed");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M18-3 the start page greets, lists what comes up, recent pages and favorites", async ({
  page,
}) => {
  const today = new Intl.DateTimeFormat("de", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  await expect(home(page).getByRole("heading", { level: 1 })).toHaveText(
    /^Gut(en|e) (Morgen|Tag|Abend|Nacht)$/,
  );
  // Today on its card, which leads to the calendar (D-141).
  await expect(home(page).getByRole("button", { name: `${today}, Kalender öffnen` })).toBeVisible();
  await expect(home(page)).toContainText("Wähle links eine Seite aus");
  await expect(startRow(page)).toHaveAttribute("aria-current", "page");
  await expect(card(page, "Anstehend")).toContainText("Keine Termine in den nächsten 7 Tagen.");

  await newPage(page, "Projektplan");
  await expect(home(page)).toHaveCount(0);
  await expect(startRow(page)).not.toHaveAttribute("aria-current", "page");
  await newPage(page, "Einkauf");
  await page.getByRole("button", { name: "Zu Favoriten hinzufügen" }).click();

  // The start page like a page: opened from the sidebar, left and found again with "back".
  await startRow(page).click();
  await expect(startRow(page)).toHaveAttribute("aria-current", "page");
  const recent = card(page, "Zuletzt verwendet");
  await expect(recent.getByRole("button")).toHaveText(["Einkauf", "Projektplan"]);
  await expect(card(page, "Favoriten").getByRole("button")).toHaveText(["Einkauf"]);
  await recent.getByRole("button", { name: "Projektplan" }).click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Projektplan");
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(home(page)).toBeVisible();

  // What comes up, with the way to the calendar.
  await card(page, "Anstehend").getByRole("button", { name: "Kalender öffnen" }).click();
  const calendar = page.getByRole("region", { name: "Kalender" });
  await calendar.getByRole("button", { name: "Neuer Termin" }).click();
  const dialog = page.getByRole("dialog", { name: "Neuer Termin" });
  await expect(dialog.getByLabel("Titel")).toBeFocused();
  await dialog.getByLabel("Titel").fill("Geburtstag");
  await dialog.getByLabel("Ganztägig").check();
  await dialog.getByRole("button", { name: "Anlegen" }).click();
  await expect(dialog).toBeHidden();
  await startRow(page).click();
  await expect(
    card(page, "Anstehend")
      .getByRole("region", { name: "Heute" })
      .getByRole("button", { name: /Geburtstag/ }),
  ).toContainText("ganztägig");
});

test("M28-3 the start buttons and the command palette create pages", async ({ page }) => {
  // Reached through an event to the sidebar (sidebarCommands.ts), which must act on the loaded
  // workspace, not on the state it had when it began to listen.
  await home(page)
    .getByRole("group", { name: "Schnellzugriff" })
    .getByRole("button", { name: /Neue Seite/ })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Vom Start");
  await input.press("Enter");
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Vom Start");

  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Befehle und Seiten" });
  await palette.getByRole("combobox").fill("Neue Sammlung");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await page.getByRole("textbox", { name: "Neuer Titel" }).press("Enter");
  await expect(
    page.getByRole("navigation", { name: "Seitenleiste" }).getByRole("treeitem"),
  ).toHaveCount(2);
});
