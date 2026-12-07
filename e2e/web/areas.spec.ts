import { expect, type Page, test } from "@playwright/test";

// Areas in the sidebar (M20-1, NAV-03): a page at the top with a color and a symbol; pages below it;
// an existing page made an area and dissolved again; hidden on this device and shown again.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
const dialog = (page: Page, name: "Neuer Bereich" | "Bereich bearbeiten") =>
  page.getByRole("dialog", { name });

/** Opens the row menu and chooses an entry; opens it again if a click came while it was closing. */
async function rowMenu(page: Page, name: string, entry: string) {
  const choice = page.getByRole("menuitem", { name: entry });
  await expect(async () => {
    if (!(await choice.isVisible())) {
      await item(page, name).hover();
      await page.getByRole("button", { name: `Aktionen für „${name}“` }).click();
    }
    await expect(choice).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await choice.click();
}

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
    localStorage.removeItem("ui.sidebar.hiddenAreas");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M20-1 areas: create, pages below, make and dissolve, hide and show", async ({ page }) => {
  // A new area: name, color and symbol.
  await page.getByRole("button", { name: "Neuer Bereich" }).click();
  const create = dialog(page, "Neuer Bereich");
  await expect(create.getByLabel("Name")).toBeFocused();
  await expect(create.getByRole("button", { name: "Anlegen" })).toBeDisabled();
  await create.getByLabel("Name").fill("Privat");
  await create.getByRole("radio", { name: "Blau" }).check();
  await create.getByRole("radio", { name: "Zuhause" }).check();
  await create.getByRole("button", { name: "Anlegen" }).click();
  await expect(create).toBeHidden();
  await expect(item(page, "Privat")).toBeVisible();
  // It is a page: it opens, and pages go below it.
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Privat");
  await rowMenu(page, "Privat", "Unterseite anlegen");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Einkauf");
  await input.press("Enter");
  await expect(item(page, "Privat")).toHaveAttribute("aria-expanded", "true");
  await expect(item(page, "Einkauf")).toHaveAttribute("aria-level", "2");

  // Its menu shows what it is, and editing keeps the choice.
  await rowMenu(page, "Privat", "Bereich bearbeiten …");
  const edit = dialog(page, "Bereich bearbeiten");
  await expect(edit.getByLabel("Name")).toHaveValue("Privat");
  await expect(edit.getByRole("radio", { name: "Blau" })).toBeChecked();
  await expect(edit.getByRole("radio", { name: "Zuhause" })).toBeChecked();
  await edit.getByLabel("Name").fill("Zuhause");
  await edit.getByRole("radio", { name: "Grün" }).check();
  await edit.getByRole("button", { name: "Speichern" }).click();
  await expect(item(page, "Zuhause")).toBeVisible();

  // An existing page becomes an area, and is dissolved again; its subpages stay.
  await newPage(page, "Projekte");
  await rowMenu(page, "Projekte", "Als Bereich gestalten …");
  const make = dialog(page, "Bereich bearbeiten");
  await expect(make.getByLabel("Name")).toHaveValue("Projekte");
  await make.getByRole("button", { name: "Speichern" }).click();
  await item(page, "Projekte").hover();
  await page.getByRole("button", { name: "Aktionen für „Projekte“" }).click();
  await expect(page.getByRole("menuitem", { name: "Bereich auflösen" })).toBeVisible();
  // Escape belongs to the menu once it has the focus (a keyboard user is there too).
  await page.getByRole("menuitem", { name: "Bereich auflösen" }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // Hidden on this device: out of the tree until shown for the moment.
  await rowMenu(page, "Projekte", "Bereich ausblenden");
  await expect(item(page, "Projekte")).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "1 ausgeblendet – anzeigen" });
  await toggle.click();
  await expect(item(page, "Projekte")).toBeVisible();
  await rowMenu(page, "Projekte", "Wieder einblenden");
  await expect(page.getByRole("button", { name: /ausgeblendet/ })).toHaveCount(0);
  await expect(item(page, "Projekte")).toBeVisible();

  await rowMenu(page, "Projekte", "Bereich auflösen");
  await item(page, "Projekte").hover();
  await page.getByRole("button", { name: "Aktionen für „Projekte“" }).click();
  await expect(page.getByRole("menuitem", { name: "Als Bereich gestalten …" })).toBeVisible();
  // Escape belongs to the menu once it has the focus; an open menu would cover the next row.
  await page.getByRole("menuitem", { name: "Als Bereich gestalten …" }).focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  // A page below another one is never an area.
  await item(page, "Einkauf").hover();
  await page.getByRole("button", { name: "Aktionen für „Einkauf“" }).click();
  await expect(page.getByRole("menuitem", { name: /Bereich/ })).toHaveCount(0);
});
