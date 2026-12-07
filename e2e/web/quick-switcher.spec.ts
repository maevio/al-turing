import { expect, type Page, test } from "@playwright/test";

// Opening pages from the command palette (NAV-09, KB-02, D-127).

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const switcher = (page: Page) => page.getByRole("combobox", { name: "Befehle und Seiten" });
// The pages among the choices; commands follow in a group of their own.
const options = (page: Page) =>
  page
    .getByRole("listbox", { name: "Befehle und Seiten" })
    .getByRole("group", { name: "Seiten" })
    .getByRole("option");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  for (const title of ["Kühlschrank reparieren", "Projektplan", "Plan B", "Alt"]) {
    await newPage(page, title);
  }
});

test("Cmd/Ctrl+O finds pages by parts of their title and opens one with the keyboard", async ({
  page,
}) => {
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+o");
  await expect(switcher(page)).toBeFocused();
  // Without input: the pages opened recently, newest first.
  await expect(options(page).first()).toContainText("Alt");

  await page.keyboard.type("kschr");
  await expect(options(page)).toHaveText(["Kühlschrank reparieren"]);
  await page.keyboard.press("Enter");
  await expect(switcher(page)).toBeHidden();
  await expect(openTitle(page)).toHaveValue("Kühlschrank reparieren");
  await expect(editor(page)).toBeFocused();

  // Umlaut spellings count as equal; arrows choose among several hits.
  await page.keyboard.press("ControlOrMeta+o");
  await expect(switcher(page)).toBeFocused();
  await page.keyboard.type("plan");
  await expect(options(page)).toHaveText(["Plan B", "Projektplan"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(openTitle(page)).toHaveValue("Projektplan");
});

test("Escape closes and keeps the open page; pages in the trash are not offered", async ({
  page,
}) => {
  const alt = tree(page).getByRole("treeitem", { name: "Alt" });
  await alt.hover();
  await page.getByRole("button", { name: "Aktionen für „Alt“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await tree(page).getByRole("treeitem", { name: "Plan B" }).click();

  await page.keyboard.press("ControlOrMeta+o");
  await expect(switcher(page)).toBeFocused();
  await page.keyboard.type("alt");
  await expect(page.getByText("Keine passende Seite")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(switcher(page)).toBeHidden();
  await expect(openTitle(page)).toHaveValue("Plan B");

  await page.keyboard.press("ControlOrMeta+o");
  await expect(switcher(page)).toBeFocused();
  await page.keyboard.type("kuehl");
  await expect(options(page)).toHaveText(["Kühlschrank reparieren"]);
  await options(page).first().click();
  await expect(openTitle(page)).toHaveValue("Kühlschrank reparieren");
});
