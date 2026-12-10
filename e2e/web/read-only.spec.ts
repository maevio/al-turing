import { expect, type Page, test } from "@playwright/test";

// Read-only pages (M40-4, ED-40, D-144): protected from the page's menu or the command palette, the
// content and the title stay as they are; the badge above the page opens it for editing until the
// page is left. Versions, the overview of tasks and canvases keep to the protection as well.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const title = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" }).first();
const badge = (page: Page) => page.getByRole("button", { name: "Schreibgeschützt" });
const opened = (page: Page) => page.getByRole("button", { name: "Vorübergehend bearbeitbar" });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

async function newPage(page: Page, name: string, button = "Neue Seite") {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: button })
    .click();
  const input = tree(page).getByRole("textbox");
  await input.fill(name);
  await input.press("Enter");
}

async function openPage(page: Page, name: string) {
  await tree(page).getByRole("treeitem", { name, exact: true }).click();
  await expect(title(page)).toHaveValue(name);
}

/** Opens the menu of a page in the tree. */
async function rowMenu(page: Page, name: string) {
  await tree(page).getByRole("treeitem", { name, exact: true }).hover();
  await page.getByRole("button", { name: `Aktionen für „${name}“` }).click();
  return page.getByRole("menu");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.setItem("ui.keepPages", "1");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("ED-40 a protected page keeps text and title; the badge opens it until it is left", async ({
  page,
}) => {
  await newPage(page, "Vertrag");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Erster Absatz");
  await saved(page);
  await newPage(page, "Notizen");
  await openPage(page, "Vertrag");

  // Protected from the page's menu: the badge appears, nothing can be typed.
  await (await rowMenu(page, "Vertrag"))
    .getByRole("menuitem", { name: "Schreibschutz einschalten" })
    .click();
  await expect(badge(page)).toBeVisible();
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");
  await expect(title(page)).toHaveAttribute("readonly", "");
  await editor(page).getByText("Erster Absatz").click();
  await page.keyboard.type("xyz");
  await expect(editor(page)).toHaveText("Erster Absatz");
  // Its title stays too: no renaming in the tree.
  await tree(page).getByRole("treeitem", { name: "Vertrag", exact: true }).dblclick();
  await expect(tree(page).getByRole("textbox")).toHaveCount(0);
  const menu = await rowMenu(page, "Vertrag");
  await expect(menu.getByRole("menuitem", { name: "Umbenennen" })).toBeDisabled();
  await page.keyboard.press("Escape");

  // "Edit temporarily": the text can be changed while the page stays open.
  await badge(page).click();
  await expect(opened(page)).toBeVisible();
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await editor(page).getByText("Erster Absatz").click();
  // All of it replaced: the keys for the end of a line differ between the systems.
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("Neuer Absatz");
  await expect(editor(page)).toHaveText("Neuer Absatz");
  await saved(page);

  // Leaving the page protects it again.
  await openPage(page, "Notizen");
  await openPage(page, "Vertrag");
  await expect(badge(page)).toBeVisible();
  await expect(editor(page)).toHaveAttribute("contenteditable", "false");

  // Lifted for good through the command palette.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Befehle und Seiten" }).fill("schreibschutz");
  await page
    .getByRole("listbox", { name: "Befehle und Seiten" })
    .getByRole("option", { name: /Schreibschutz aufheben/ })
    .click();
  await expect(badge(page)).toHaveCount(0);
  await expect(editor(page)).toHaveAttribute("contenteditable", "true");
  await expect(title(page)).not.toHaveAttribute("readonly", "");
});

test("ED-40 versions and the overview of tasks keep to the protection", async ({ page }) => {
  await newPage(page, "Umzug");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("[] Kartons holen");
  await saved(page);
  await (await rowMenu(page, "Umzug"))
    .getByRole("menuitem", { name: "Schreibschutz einschalten" })
    .click();
  await expect(badge(page)).toBeVisible();

  // A version can be looked at, not brought back.
  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  const history = page.getByRole("dialog", { name: "Versionsverlauf" });
  await expect(
    history.getByRole("button", { name: "Diese Version wiederherstellen" }),
  ).toBeDisabled();
  await expect(history.getByText(/Schreibgeschützt – zum Wiederherstellen/)).toBeVisible();
  await page.keyboard.press("Escape");

  // In the overview the task cannot be ticked off.
  await page.getByRole("button", { name: "Markierungen", exact: true }).click();
  const view = page.getByRole("region", { name: "Markierungen" });
  await expect(
    view.getByRole("checkbox", { name: "Aufgaben (Checklisten) erledigt: Kartons holen" }),
  ).toBeDisabled();
});

test("ED-40 a protected canvas can be looked at, not drawn on", async ({ page }) => {
  await newPage(page, "Skizze", "Neue Leinwand");
  const tools = page.getByRole("group", { name: "Stifte und Werkzeuge" });
  await expect(tools).toBeVisible();
  await (await rowMenu(page, "Skizze"))
    .getByRole("menuitem", { name: "Schreibschutz einschalten" })
    .click();
  await expect(badge(page)).toBeVisible();
  await expect(tools).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Textcontainer/ })).toHaveCount(0);
  await expect(title(page)).toHaveAttribute("readonly", "");

  await badge(page).click();
  await expect(tools).toBeVisible();
  await expect(title(page)).not.toHaveAttribute("readonly", "");
});
