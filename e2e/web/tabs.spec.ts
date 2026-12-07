import { expect, type Page, test } from "@playwright/test";

// Tabs above the page (M21-1, NAV-18, KB-25): Cmd/Ctrl+click and the middle button open in a new tab,
// each tab has its own back/forward, Ctrl+Tab switches, Cmd/Ctrl+W and the middle button close,
// Cmd/Ctrl+T opens a new tab with the quick switcher, tabs can be dragged.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
const tabs = (page: Page) => page.getByRole("tablist", { name: "Reiter" });
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const names = (page: Page) => tabs(page).getByRole("tab").allTextContents();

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
    localStorage.removeItem("ui.tabs");
    localStorage.removeItem("ui.lastPage");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M21-1 tabs: open, own history, switch, close, new tab, reorder", async ({ page }) => {
  for (const title of ["Alpha", "Beta", "Gamma"]) await newPage(page, title);
  // One tab: no tab row yet, only the button for a new one.
  await expect(tabs(page)).toHaveCount(0);
  await item(page, "Alpha").click();
  await expect(openTitle(page)).toHaveValue("Alpha");

  // Cmd/Ctrl+click opens in a new tab after the active one.
  await item(page, "Beta").click({ modifiers: ["ControlOrMeta"] });
  await expect.poll(() => names(page)).toEqual(["Alpha", "Beta"]);
  await expect(tabs(page).getByRole("tab", { name: "Beta" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(openTitle(page)).toHaveValue("Beta");

  // Each tab has its own history.
  await item(page, "Gamma").click();
  await expect.poll(() => names(page)).toEqual(["Alpha", "Gamma"]);
  await page.getByRole("button", { name: "Zurück", exact: true }).click();
  await expect(openTitle(page)).toHaveValue("Beta");
  await tabs(page).getByRole("tab", { name: "Alpha" }).click();
  await expect(openTitle(page)).toHaveValue("Alpha");
  await expect(page.getByRole("button", { name: "Zurück", exact: true })).toBeEnabled();

  // Ctrl+Tab switches; the middle button opens another one.
  await page.keyboard.press("Control+Tab");
  await expect(openTitle(page)).toHaveValue("Beta");
  await item(page, "Gamma").click({ button: "middle" });
  await expect.poll(() => names(page)).toEqual(["Alpha", "Beta", "Gamma"]);
  await expect(openTitle(page)).toHaveValue("Gamma");

  // Dragging reorders.
  await tabs(page)
    .getByRole("tab", { name: "Gamma" })
    .dragTo(tabs(page).getByRole("tab", { name: "Alpha" }));
  await expect.poll(() => names(page)).toEqual(["Gamma", "Alpha", "Beta"]);

  // Cmd/Ctrl+W closes the active tab; its neighbour takes over. The middle button closes too.
  await page.keyboard.press("ControlOrMeta+w");
  await expect.poll(() => names(page)).toEqual(["Alpha", "Beta"]);
  await expect(openTitle(page)).toHaveValue("Alpha");
  await tabs(page).getByRole("tab", { name: "Beta" }).click({ button: "middle" });
  await expect(tabs(page)).toHaveCount(0);
  await expect(openTitle(page)).toHaveValue("Alpha");

  // Cmd/Ctrl+T: a new tab with the start page and the quick switcher.
  await page.keyboard.press("ControlOrMeta+t");
  const switcher = page.getByRole("combobox", { name: "Befehle und Seiten" });
  await expect(switcher).toBeFocused();
  await expect.poll(() => names(page)).toEqual(["Alpha", "Startseite"]);
  await switcher.fill("Gam");
  await page.keyboard.press("Enter");
  await expect(openTitle(page)).toHaveValue("Gamma");
  await expect.poll(() => names(page)).toEqual(["Alpha", "Gamma"]);
  await tabs(page).getByRole("button", { name: "Reiter „Gamma“ schließen" }).click();
  await expect(tabs(page)).toHaveCount(0);
  await expect(openTitle(page)).toHaveValue("Alpha");
});

test("M21-1 a page in the trash leaves its tabs", async ({ page }) => {
  for (const title of ["Alpha", "Beta"]) await newPage(page, title);
  await item(page, "Alpha").click({ modifiers: ["ControlOrMeta"] });
  await expect.poll(() => names(page)).toEqual(["Beta", "Alpha"]);
  await item(page, "Alpha").hover();
  await page.getByRole("button", { name: "Aktionen für „Alpha“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect.poll(() => names(page)).toEqual(["Beta", "Startseite"]);
  await expect(page.getByRole("region", { name: "Startseite" })).toBeVisible();
});
