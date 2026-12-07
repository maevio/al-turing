import { expect, type Page, test } from "@playwright/test";

// Backlinks (M14-1, NAV-16): what links to a page, with the block's text and a jump to it;
// mentions without a link, turned into a link with one click; pages in the trash stay out.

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
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const panel = (page: Page) => page.getByRole("region", { name: "Rückverweise" });

async function openPage(page: Page, title: string) {
  await tree(page).getByRole("treeitem", { name: title, exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue(title);
}

/** Types a link to `target` into the page, through the `[[` menu. */
async function typeLink(page: Page, target: string) {
  await page.keyboard.type(`[[${target.slice(0, 5)}`);
  await page
    .getByRole("listbox")
    .getByRole("option", { name: new RegExp(`^${target}`) })
    .click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("NAV-16 backlinks: the linking blocks, a jump to them, and linking a mention", async ({
  page,
}) => {
  await newPage(page, "Gartenhaus");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Holz bestellen");

  await newPage(page, "Plan");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Erste Zeile");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Dach für das ");
  await typeLink(page, "Gartenhaus");
  await page.keyboard.type("decken");

  await newPage(page, "Notizen");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Das Gartenhaus braucht ein neues Dach.");

  // A link from a page in the trash does not count.
  await newPage(page, "Alt");
  await expect(editor(page)).toBeFocused();
  await typeLink(page, "Gartenhaus");
  const old = tree(page).getByRole("treeitem", { name: "Alt", exact: true });
  await old.hover();
  await page.getByRole("button", { name: "Aktionen für „Alt“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();

  await openPage(page, "Gartenhaus");
  await expect(panel(page)).toContainText("Verweise auf diese Seite (1)");
  const place = panel(page).getByRole("button", { name: /Dach für das/ });
  await expect(place).toHaveText("Dach für das Gartenhaus decken");
  await expect(panel(page)).toContainText("Erwähnt ohne Verweis (1)");
  await expect(panel(page)).toContainText("Das Gartenhaus braucht ein neues Dach.");
  await expect(panel(page)).not.toContainText("Alt");

  // The jump puts the cursor into the linking block.
  await place.click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Plan");
  await expect(editor(page)).toBeFocused();
  // On a slow machine the cursor reaches the block a moment after the focus: type only then.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.getSelection()?.anchorNode?.parentElement?.closest(".bn-block-content")
            ?.textContent,
      ),
    )
    .toBe("Dach für das Gartenhaus decken");
  await page.keyboard.type("Neu: ");
  await expect(editor(page).locator(".bn-block-content").nth(1)).toHaveText(
    "Neu: Dach für das Gartenhaus decken",
  );

  // Linking the mention makes it a link in the other page.
  await openPage(page, "Gartenhaus");
  await panel(page).getByRole("button", { name: "Verknüpfen" }).click();
  await expect(panel(page)).toContainText("Verweise auf diese Seite (2)");
  await expect(panel(page)).not.toContainText("Erwähnt ohne Verweis");
  await openPage(page, "Notizen");
  await expect(editor(page).locator("[data-page-ref]")).toHaveText("Gartenhaus");
  await expect(editor(page).locator(".bn-block-content").first()).toHaveText(
    "Das Gartenhaus braucht ein neues Dach.",
  );
});

test("NAV-16 a page nobody links to or names shows no backlinks", async ({ page }) => {
  await newPage(page, "Allein");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Nur Text");
  await newPage(page, "Anderes");
  await openPage(page, "Allein");
  await expect(editor(page)).toContainText("Nur Text");
  await expect(panel(page)).toHaveCount(0);
});
