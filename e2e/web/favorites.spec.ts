import { expect, type Page, test } from "@playwright/test";

// Favorites (M14-2, NAV-06): pin and unpin (star, row menu, shortcut), an order of their own (drag,
// Alt+arrows), pages in the trash hidden until they come back.

const isMac = process.platform === "darwin";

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
const favorites = (page: Page) => page.getByRole("navigation", { name: "Favoriten" });
const order = (page: Page) => favorites(page).getByRole("listitem").allTextContents();

async function openPage(page: Page, title: string) {
  await tree(page).getByRole("treeitem", { name: title, exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue(title);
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

test("NAV-06 favorites: pin, own order, unpin, trash", async ({ page }) => {
  for (const title of ["Projekte", "Einkauf", "Reisen"]) await newPage(page, title);
  await expect(favorites(page)).toHaveCount(0);

  // The star next to the title.
  await openPage(page, "Reisen");
  await page.getByRole("button", { name: "Zu Favoriten hinzufügen" }).click();
  await expect(page.getByRole("button", { name: "Aus Favoriten entfernen" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The row menu in the tree.
  const row = tree(page).getByRole("treeitem", { name: "Projekte", exact: true });
  await row.hover();
  await page.getByRole("button", { name: "Aktionen für „Projekte“" }).click();
  await page.getByRole("menuitem", { name: "Zu Favoriten hinzufügen" }).click();
  // The shortcut, on the open page.
  await openPage(page, "Einkauf");
  await page.keyboard.press(isMac ? "Meta+Shift+D" : "Control+Shift+D");
  await expect.poll(() => order(page)).toEqual(["Reisen", "Projekte", "Einkauf"]);

  // Alt+arrows move the focused favorite.
  await favorites(page).getByRole("button", { name: "Einkauf" }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => order(page)).toEqual(["Reisen", "Einkauf", "Projekte"]);
  await expect(favorites(page).getByRole("button", { name: "Einkauf" })).toBeFocused();
  // Dragging onto the upper half of the first row puts it in front.
  await favorites(page)
    .getByRole("button", { name: "Projekte" })
    .dragTo(favorites(page).getByRole("button", { name: "Reisen" }), {
      targetPosition: { x: 20, y: 4 },
    });
  await expect.poll(() => order(page)).toEqual(["Projekte", "Reisen", "Einkauf"]);

  // A click opens the page.
  await favorites(page).getByRole("button", { name: "Reisen" }).click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Reisen");

  // In the trash it is not shown; restored, it is back in its place.
  const travel = tree(page).getByRole("treeitem", { name: "Reisen", exact: true });
  await travel.hover();
  await page.getByRole("button", { name: "Aktionen für „Reisen“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect.poll(() => order(page)).toEqual(["Projekte", "Einkauf"]);
  await page.getByRole("button", { name: /Papierkorb \(1\)/ }).click();
  await page.getByRole("button", { name: "Wiederherstellen" }).first().click();
  await expect.poll(() => order(page)).toEqual(["Projekte", "Reisen", "Einkauf"]);
  await page.keyboard.press("Escape");

  // Unpinned with the shortcut again.
  await openPage(page, "Einkauf");
  await page.keyboard.press(isMac ? "Meta+Shift+D" : "Control+Shift+D");
  await expect.poll(() => order(page)).toEqual(["Projekte", "Reisen"]);
});
