import { expect, type Page, test } from "@playwright/test";

// "Zuletzt" (NAV-07, M14-3): the pages visited last and the ones changed last, in the sidebar and in
// the quick switcher; the choice of list is remembered on this device.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
// The pages used last stand on the start page (D-127), not in the sidebar as well.
const recent = (page: Page) =>
  page
    .getByRole("region", { name: "Startseite" })
    .getByRole("region", { name: "Zuletzt verwendet" });
const openHome = (page: Page) =>
  page.getByRole("button", { name: "Startseite", exact: true }).click();
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(openTitle(page)).toHaveValue(title);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.recent");
    localStorage.removeItem("ui.home.recentMode");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M14-3 NAV-07 visited and edited pages on the start page and in the command palette", async ({
  page,
}) => {
  for (const title of ["Alpha", "Beta", "Gamma"]) await newPage(page, title);
  await item(page, "Alpha").click();
  await expect(openTitle(page)).toHaveValue("Alpha");
  await item(page, "Gamma").click();
  await expect(openTitle(page)).toHaveValue("Gamma");

  // Visited: newest first.
  await openHome(page);
  await expect(recent(page).getByRole("button")).toHaveText(["Gamma", "Alpha", "Beta"]);

  // Edited: a change in Beta puts it first.
  await item(page, "Beta").click();
  await expect(editor(page)).toBeVisible();
  await editor(page).click();
  await page.keyboard.type("Neue Zeile");
  await item(page, "Gamma").click();
  await openHome(page);
  await recent(page).getByText("Bearbeitet", { exact: true }).click();
  // Beside each title when it was changed (D-141): today the time; just after midnight "Gestern".
  await expect(recent(page).getByRole("button").first()).toHaveText(/^Beta(\d{2}:\d{2}|Gestern)$/, {
    timeout: 10_000,
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("ui.home.recentMode")))
    .toBe("edited");

  // The quick switcher starts with the pages visited last.
  await page.keyboard.press("ControlOrMeta+o");
  const options = page.getByRole("listbox", { name: "Befehle und Seiten" }).getByRole("option");
  await expect(options.first()).toContainText("Gamma");
  await expect(options.nth(1)).toContainText("Beta");
  await expect(options.nth(2)).toContainText("Alpha");
  await page.keyboard.press("Escape");

  // A page in the trash leaves the lists.
  await item(page, "Alpha").hover();
  await page.getByRole("button", { name: "Aktionen für „Alpha“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await recent(page).getByText("Besucht", { exact: true }).click();
  await expect(recent(page).getByRole("button", { name: "Alpha" })).toHaveCount(0);
});
