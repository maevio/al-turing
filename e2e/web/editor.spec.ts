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

const item = (page: Page, name: string) =>
  page.getByRole("tree", { name: "Seitenbaum" }).getByRole("treeitem", { name, exact: true });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("text survives switching pages (stored and loaded again)", async ({ page }) => {
  await newPage(page, "Einkauf");
  await editor(page).click();
  await page.keyboard.type("Milch, Brot und Äpfel");
  await newPage(page, "Andere Seite");
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Andere Seite");
  await expect(editor(page)).not.toContainText("Milch");

  await item(page, "Einkauf").click();
  await expect(editor(page)).toContainText("Milch, Brot und Äpfel");
});

test("the title field renames the page in the tree", async ({ page }) => {
  await newPage(page, "Alt");
  // Keys go to the text only once the editor is there (it loads with the first page).
  await expect(editor(page)).toBeVisible();
  const title = page.getByRole("textbox", { name: "Seitentitel" });
  await title.fill("Neuer Name");
  await expect(item(page, "Neuer Name")).toBeVisible();
  await title.press("Enter");
  await page.keyboard.type("weiter im Text");
  await expect(editor(page)).toContainText("weiter im Text");
});

test("a long title wraps instead of being cut off and stays one line of text", async ({ page }) => {
  await page.setViewportSize({ width: 760, height: 800 });
  await newPage(page, "Kurz");
  await expect(editor(page)).toBeVisible();
  const title = page.getByRole("textbox", { name: "Seitentitel" });
  const oneLine = (await title.boundingBox())?.height ?? 0;
  await title.fill("Besprechungsnotizen zum Quartalsabschluss\nmit allen offenen Punkten");
  // A pasted line break becomes a space: a title is one line of text, shown on as many as it needs.
  await expect(title).toHaveValue(
    "Besprechungsnotizen zum Quartalsabschluss mit allen offenen Punkten",
  );
  await expect(
    item(page, "Besprechungsnotizen zum Quartalsabschluss mit allen offenen Punkten"),
  ).toBeVisible();
  await expect
    .poll(async () => (await title.boundingBox())?.height ?? 0)
    .toBeGreaterThan(oneLine * 1.5);
  expect(await title.evaluate((field) => field.scrollWidth <= field.clientWidth)).toBe(true);
  await title.press("Enter");
  await page.keyboard.type("weiter");
  await expect(editor(page)).toContainText("weiter");
  await expect(title).toHaveValue(
    "Besprechungsnotizen zum Quartalsabschluss mit allen offenen Punkten",
  );
});

test("mod+N creates a page even while typing in the editor", async ({ page }) => {
  await newPage(page, "Erste");
  await editor(page).click();
  await page.keyboard.type("Inhalt");
  await page.keyboard.press("ControlOrMeta+n");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill("Per Tastatur");
  await input.press("Enter");
  await expect(item(page, "Per Tastatur")).toBeVisible();
  await item(page, "Erste").click();
  await expect(editor(page)).toHaveText("Inhalt");
});
