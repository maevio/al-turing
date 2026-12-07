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

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });

async function order(page: Page): Promise<(string | null)[]> {
  return tree(page)
    .getByRole("treeitem")
    .evaluateAll((items) => items.map((element) => element.getAttribute("aria-label")));
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  for (const title of ["Eins", "Zwei", "Drei"]) await newPage(page, title);
  await expect.poll(() => order(page)).toEqual(["Eins", "Zwei", "Drei"]);
  // Let the undo manager close its capture window so the next change is a step of its own.
  await page.waitForTimeout(600);
});

test("reorders by dropping on the upper edge of a row", async ({ page }) => {
  await item(page, "Drei").dragTo(item(page, "Eins"), { targetPosition: { x: 40, y: 2 } });
  await expect.poll(() => order(page)).toEqual(["Drei", "Eins", "Zwei"]);
});

test("nests by dropping on the middle of a row and undoes in one step", async ({ page }) => {
  await item(page, "Zwei").dragTo(item(page, "Drei"), { targetPosition: { x: 40, y: 14 } });
  await expect(item(page, "Zwei")).toHaveAttribute("aria-level", "2");

  await item(page, "Eins").focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(item(page, "Zwei")).toHaveAttribute("aria-level", "1");
  await expect.poll(() => order(page)).toEqual(["Eins", "Zwei", "Drei"]);
});

test("a page cannot be dropped into its own subpage", async ({ page }) => {
  await item(page, "Zwei").dragTo(item(page, "Eins"), { targetPosition: { x: 40, y: 14 } });
  await expect(item(page, "Zwei")).toHaveAttribute("aria-level", "2");
  await item(page, "Eins").dragTo(item(page, "Zwei"), { targetPosition: { x: 40, y: 14 } });
  await expect(item(page, "Eins")).toHaveAttribute("aria-level", "1");
  await expect(item(page, "Zwei")).toHaveAttribute("aria-level", "2");
});
