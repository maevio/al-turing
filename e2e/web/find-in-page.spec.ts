import { expect, type Page, test } from "@playwright/test";

// Search in the page (SR-02, KB-04, BH-BIG-04, BH-FOC-10).

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const findField = (page: Page) => page.getByRole("textbox", { name: "In der Seite suchen" });
const count = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).getByRole("status");
const current = (page: Page) => editor(page).locator('[data-find="current"]');
const marks = (page: Page) => editor(page).locator("[data-find]");
const selection = (page: Page) => page.evaluate(() => window.getSelection()?.toString() ?? "");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Lager");
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();

  const lines = ["Kühlschrank kaufen", ...Array.from({ length: 40 }, (_, i) => `Zeile ${i + 1}`)];
  for (const line of [...lines, "Der Kuehlschrank ist kaputt"]) {
    await page.keyboard.type(line);
    await page.keyboard.press("Enter");
  }
  // A collapsed toggle whose sub-block holds the third hit.
  await page.keyboard.type("/Aufklappbare Liste");
  await page.getByRole("option", { name: /Aufklappbare Liste/ }).click();
  await page.keyboard.type("Keller");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Alter Kühlschrank");
  await expect(editor(page).getByText("Alter Kühlschrank")).toBeVisible();
  await editor(page).getByRole("button", { name: "Aufklappen oder zuklappen" }).first().click();
  await expect(editor(page).getByText("Alter Kühlschrank")).toBeHidden();
});

test("KB-04 marks all hits and steps through them, also into a collapsed block", async ({
  page,
}) => {
  // The search starts at the first hit after the cursor: here the start of the page.
  await editor(page)
    .getByText("Kühlschrank kaufen")
    .click({ position: { x: 1, y: 4 } });
  await page.keyboard.press("ControlOrMeta+f");
  await expect(findField(page)).toBeFocused();
  await page.keyboard.type("kühlschrank");
  await expect(count(page)).toHaveText("1 von 3");
  await expect(marks(page)).toHaveCount(3);
  await expect(current(page)).toHaveText("Kühlschrank");

  await page.keyboard.press("Enter");
  await expect(count(page)).toHaveText("2 von 3");
  await expect(current(page)).toHaveText("Kuehlschrank");
  await expect(current(page)).toBeInViewport();

  // BH-BIG-04: the hit in the collapsed toggle opens it.
  await page.keyboard.press("ControlOrMeta+g");
  await expect(count(page)).toHaveText("3 von 3");
  await expect(editor(page).getByText("Alter Kühlschrank")).toBeVisible();
  await expect(current(page)).toBeInViewport();

  await page.keyboard.press("F3");
  await expect(count(page)).toHaveText("1 von 3");
  await page.keyboard.press("Shift+Enter");
  await expect(count(page)).toHaveText("3 von 3");
  await page.keyboard.press("ControlOrMeta+Shift+g");
  await expect(count(page)).toHaveText("2 von 3");

  // Escape closes the bar; the current hit stays selected in the text.
  await page.keyboard.press("Escape");
  await expect(findField(page)).toBeHidden();
  await expect(marks(page)).toHaveCount(0);
  await expect(editor(page)).toBeFocused();
  await expect.poll(() => selection(page)).toBe("Kuehlschrank");
});

test("hits follow typing in the page; without hits the focus goes back", async ({ page }) => {
  await editor(page).getByText("Zeile 3", { exact: true }).click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(findField(page)).toBeFocused();
  await page.keyboard.type("gefrier");
  await expect(count(page)).toHaveText("Keine Treffer");
  await page.keyboard.press("Escape");
  await expect(editor(page)).toBeFocused();

  // Reopening shows the last query again, selected for typing over it.
  await page.keyboard.press("ControlOrMeta+f");
  await expect(findField(page)).toBeFocused();
  await expect(findField(page)).toHaveValue("gefrier");
  await page.keyboard.type("kaputt");
  await expect(count(page)).toHaveText("1 von 1");

  await editor(page).getByText("Zeile 3", { exact: true }).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" kaputt");
  await expect(count(page)).toHaveText("2 von 2");
  await expect(marks(page)).toHaveCount(2);
});
