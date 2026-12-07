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

async function pageAction(page: Page, title: string, action: string) {
  await item(page, title).hover();
  await page.getByRole("button", { name: `Aktionen für „${title}“` }).click();
  await page.getByRole("menuitem", { name: action }).click();
}

async function addSubpage(page: Page, parent: string, title: string) {
  await pageAction(page, parent, "Unterseite anlegen");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
const order = (page: Page) =>
  tree(page)
    .getByRole("treeitem")
    .evaluateAll((items) => items.map((element) => element.getAttribute("aria-label")));

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

// DS-T16: trash → restore → same place in the tree, subpages included.
test("restores a trashed page with its subpages at the old place", async ({ page }) => {
  await newPage(page, "Haus");
  await addSubpage(page, "Haus", "Garten");
  await addSubpage(page, "Garten", "Beete");
  await addSubpage(page, "Haus", "Keller");
  await expect.poll(() => order(page)).toEqual(["Haus", "Garten", "Beete", "Keller"]);

  await pageAction(page, "Garten", "In den Papierkorb");
  await expect.poll(() => order(page)).toEqual(["Haus", "Keller"]);

  await page.getByRole("button", { name: "Papierkorb (1)" }).click();
  const dialog = page.getByRole("dialog", { name: "Papierkorb" });
  await expect(dialog.getByText("mit 1 Unterseiten")).toBeVisible();
  await dialog.getByRole("button", { name: "Wiederherstellen" }).click();
  await expect(dialog.getByText("Der Papierkorb ist leer.")).toBeVisible();
  await page.keyboard.press("Escape");

  await expect.poll(() => order(page)).toEqual(["Haus", "Garten", "Beete", "Keller"]);
  await expect(item(page, "Beete")).toHaveAttribute("aria-level", "3");
});

test("permanent deletion needs a confirmation and can be cancelled", async ({ page }) => {
  await newPage(page, "Entwurf");
  await pageAction(page, "Entwurf", "In den Papierkorb");
  await page.getByRole("button", { name: "Papierkorb (1)" }).click();

  const trashDialog = page.getByRole("dialog", { name: "Papierkorb" });
  await trashDialog.getByRole("button", { name: "Endgültig löschen" }).click();
  const confirm = page.getByRole("dialog", { name: "Endgültig löschen?" });
  await expect(confirm).toContainText("„Entwurf“");
  await confirm.getByRole("button", { name: "Abbrechen" }).click();
  await expect(trashDialog.getByText("Entwurf")).toBeVisible();

  await trashDialog.getByRole("button", { name: "Endgültig löschen" }).click();
  await page
    .getByRole("dialog", { name: "Endgültig löschen?" })
    .getByRole("button", { name: "Endgültig löschen" })
    .click();
  await expect(
    page.getByRole("dialog", { name: "Papierkorb" }).getByText("Der Papierkorb ist leer."),
  ).toBeVisible();
});
