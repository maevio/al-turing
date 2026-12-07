import { expect, type Page, test } from "@playwright/test";

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

async function addSubpage(page: Page, parent: string, title: string) {
  await page.getByRole("treeitem", { name: parent }).hover();
  await page.getByRole("button", { name: `Aktionen für „${parent}“` }).click();
  await page.getByRole("menuitem", { name: "Unterseite anlegen" }).click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("creates pages on three levels and renames one", async ({ page }) => {
  await newPage(page, "Projekte");
  await addSubpage(page, "Projekte", "Garten");
  await addSubpage(page, "Garten", "Beete");

  const tree = page.getByRole("tree", { name: "Seitenbaum" });
  await expect(tree.getByRole("treeitem", { name: "Projekte" })).toHaveAttribute("aria-level", "1");
  await expect(tree.getByRole("treeitem", { name: "Garten" })).toHaveAttribute("aria-level", "2");
  await expect(tree.getByRole("treeitem", { name: "Beete" })).toHaveAttribute("aria-level", "3");

  await tree.getByRole("treeitem", { name: "Garten" }).click();
  await page.keyboard.press("F2");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Gartenplanung");
  await input.press("Enter");
  await expect(tree.getByRole("treeitem", { name: "Gartenplanung" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Gartenplanung");
});

test("keyboard: arrows move, left collapses, right expands", async ({ page }) => {
  await newPage(page, "Eins");
  await addSubpage(page, "Eins", "Kind");
  await newPage(page, "Zwei");

  const tree = page.getByRole("tree", { name: "Seitenbaum" });
  await tree.getByRole("treeitem", { name: "Eins" }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(tree.getByRole("treeitem", { name: "Kind" })).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(tree.getByRole("treeitem", { name: "Kind" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Kind");
});

test("moving a page to the trash hides it", async ({ page }) => {
  await newPage(page, "Weg damit");
  await page.getByRole("treeitem", { name: "Weg damit" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Weg damit“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect(page.getByRole("treeitem", { name: "Weg damit" })).toHaveCount(0);
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  // The trashed page does not stay open.
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveCount(0);
});

test("renaming through the actions menu keeps the rename field open", async ({ page }) => {
  await newPage(page, "Alt");
  await newPage(page, "Offen");
  const tree = page.getByRole("tree", { name: "Seitenbaum" });
  await tree.getByRole("treeitem", { name: "Alt" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Alt“" }).click();
  await page.getByRole("menuitem", { name: "Umbenennen" }).click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await expect(input).toBeFocused();
  await input.fill("Neu");
  await input.press("Enter");
  await expect(tree.getByRole("treeitem", { name: "Neu" })).toBeVisible();
  // Using the menu of another page does not open that page.
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Offen");
});

test("Escape cancels renaming and keeps the old title", async ({ page }) => {
  await newPage(page, "Original");
  const tree = page.getByRole("tree", { name: "Seitenbaum" });
  await tree.getByRole("treeitem", { name: "Original" }).click();
  await page.keyboard.press("F2");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Verworfen");
  await input.press("Escape");
  await expect(tree.getByRole("treeitem", { name: "Original" })).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: "Verworfen" })).toHaveCount(0);
});

test("switching the language keeps the tree", async ({ page }) => {
  await newPage(page, "Bleibt");
  // Keys go to the palette only once the new page's editor is there (it takes the focus when it loads).
  await expect(page.locator(".bn-editor")).toBeVisible();
  // The language is a setting; the command palette switches it without a detour.
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("Sprache");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("tree", { name: "Page tree" }).getByRole("treeitem", { name: "Bleibt" }),
  ).toBeVisible();
});

test("M18-2 sidebar: the search field opens the palette; sections fold and stay folded", async ({
  page,
}) => {
  await newPage(page, "Notizen");
  // The search field at the top opens the command palette; its last row leads on to the search
  // through all text.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Suchen", exact: true })
    .click();
  await expect(page.getByRole("dialog", { name: "Befehle und Seiten" })).toBeVisible();
  await page.keyboard.type("noti");
  await page.getByRole("option", { name: /In allen Seiten nach „noti“ suchen/ }).click();
  await expect(page.getByRole("combobox", { name: "Suchen" })).toHaveValue("noti");
  await page.keyboard.press("Escape");

  const pagesHeading = page.getByRole("button", { name: "Seiten", exact: true });
  const tree = page.getByRole("tree", { name: "Seitenbaum" });
  await expect(pagesHeading).toHaveAttribute("aria-expanded", "true");
  await expect(tree).toBeVisible();
  await pagesHeading.click();
  await expect(pagesHeading).toHaveAttribute("aria-expanded", "false");
  await expect(tree).toHaveCount(0);

  // Remembered on this device (web mode starts with an empty workspace again).
  await page.reload();
  await expect(pagesHeading).toHaveAttribute("aria-expanded", "false");
  await pagesHeading.click();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});
