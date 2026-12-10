import { expect, type Page, test } from "@playwright/test";

// The entries between the start page and the page tree (D-131): dragged, moved with the keyboard,
// hidden from their context menu and listed in the settings.

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Seitenleiste" });

/** The names of the movable entries, top to bottom (the rows with Alt+arrow keys). */
async function entries(page: Page): Promise<string[]> {
  const rows = sidebar(page).locator(
    'button[aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"][draggable="true"]',
  );
  // After a start or reload the sidebar may still be drawing: wait for its first entry.
  await expect(rows.first()).toBeVisible();
  return rows.evaluateAll((list) =>
    list.map((row) => row.querySelector("span:not([aria-hidden])")?.textContent ?? ""),
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
});

test("D-131 the things one makes stand in the sidebar and work there", async ({ page }) => {
  expect((await entries(page)).slice(0, 7)).toEqual([
    "Heutige Notiz",
    "Kalender",
    "Markierungen",
    "Tags",
    "Neue Seite",
    "Neue Sammlung",
    "Neue Leinwand",
  ]);
  await sidebar(page).getByRole("button", { name: "Neue Leinwand" }).click();
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("tree", { name: "Seitenbaum" }).getByRole("treeitem").first(),
  ).toBeVisible();
});

test("D-131 moves an entry by dragging and with Alt+arrow keys, on this device", async ({
  page,
}) => {
  const nav = sidebar(page);
  await nav
    .getByRole("button", { name: "Rechner" })
    .dragTo(nav.getByRole("button", { name: "Heutige Notiz" }), {
      targetPosition: { x: 40, y: 2 },
    });
  expect((await entries(page))[0]).toBe("Rechner");

  await nav.getByRole("button", { name: "Mail" }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  const order = await entries(page);
  expect(order.indexOf("Mail")).toBeLessThan(order.indexOf("Neue Leinwand"));
  await expect(nav.getByRole("button", { name: "Mail" })).toBeFocused();

  await page.reload();
  expect(await entries(page)).toEqual(order);
});

test("D-131 hides an entry from its menu and shows it again in the settings", async ({ page }) => {
  const nav = sidebar(page);
  await nav.getByRole("button", { name: "Passwortmanager" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Ausblenden" }).click();
  await expect(nav.getByRole("button", { name: "Passwortmanager" })).toHaveCount(0);
  await expect(page.getByText("„Passwortmanager“ ausgeblendet.", { exact: false })).toBeVisible();

  // A second menu right after the first one opens as well.
  await nav.getByRole("button", { name: "Rechner" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Seitenleiste anpassen …" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await expect(settings.getByRole("tab", { name: "Seitenleiste" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  const list = settings.getByRole("list", { name: "Einträge der Seitenleiste" });
  await expect(list).toBeInViewport();
  const box = list.getByRole("checkbox", { name: "Passwortmanager" });
  await expect(box).not.toBeChecked();
  await box.check();
  await expect(nav.getByRole("button", { name: "Passwortmanager" })).toBeVisible();

  await list.getByRole("button", { name: "„Heutige Notiz“ nach unten" }).click();
  expect((await entries(page))[0]).toBe("Kalender");
  await settings.getByRole("button", { name: "Standard wiederherstellen" }).click();
  expect((await entries(page))[0]).toBe("Heutige Notiz");
  await expect(settings.getByRole("button", { name: "Standard wiederherstellen" })).toBeDisabled();
});
