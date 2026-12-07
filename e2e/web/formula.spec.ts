import { expect, type Page, test } from "@playwright/test";

// Formulas (ED-16, D-135): a formula block and a formula within text from the insert menu. Both open
// their source at once, draw it with KaTeX as one types, show a formula that cannot be read with its
// source and why. (Pages of the web mode do not outlive a reload; the core's tests cover storing.)

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const block = (page: Page) => editor(page).locator('[data-content-type="math"]');
const source = (page: Page) => page.getByRole("textbox", { name: "Formel (LaTeX)" });

async function insert(page: Page, name: RegExp) {
  await page.keyboard.type("/formel");
  await page.getByRole("listbox").getByRole("option", { name }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("ED-16 a formula block opens its source and is drawn as one types", async ({ page }) => {
  await newPage(page, "Mathe");
  await editor(page).click();
  await insert(page, /^Formel Mathematische/);
  await expect(source(page)).toBeFocused();
  await page.keyboard.type("\\frac{a}{b} + x^2");
  await expect(block(page).locator(".katex-display")).toBeVisible();
  // The drawing comes with a machine-readable copy for screen readers.
  await expect(block(page).locator("annotation")).toHaveText("\\frac{a}{b} + x^2");
  await page.keyboard.press("Escape");
  await expect(source(page)).toBeHidden();

  // A formula KaTeX cannot read keeps its source in view and says why.
  await block(page).getByRole("button", { name: "Formel (LaTeX)" }).click();
  await expect(source(page)).toBeFocused();
  await page.keyboard.type(" \\unknowncommand");
  await expect(block(page).getByText(/Formel nicht lesbar/)).toBeVisible();
  await expect(block(page).locator("code")).toContainText("\\unknowncommand");
  await page.keyboard.press("Backspace");
  for (let i = 0; i < " \\unknowncommand".length - 1; i++) await page.keyboard.press("Backspace");
  await expect(block(page).locator(".katex-display")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(block(page).locator("annotation")).toHaveText("\\frac{a}{b} + x^2");
});

test("ED-16 a formula within text sits in the sentence and the text goes on after it", async ({
  page,
}) => {
  await newPage(page, "Kreis");
  await editor(page).click();
  await page.keyboard.type("Fläche ");
  await insert(page, /^Formel im Text/);
  await expect(source(page)).toBeFocused();
  await page.keyboard.type("\\pi r^2");
  await page.keyboard.press("Escape");
  await expect(source(page)).toBeHidden();
  const paragraph = editor(page).locator('[data-content-type="paragraph"]').first();
  await expect(paragraph.locator(".katex")).toBeVisible();
  await expect(paragraph.locator(".katex-display")).toHaveCount(0);

  // The keyboard is back in the text, right after the formula.
  await page.keyboard.type(" ist rund");
  await expect(paragraph).toContainText("ist rund");
  await expect(paragraph.locator("annotation")).toHaveText("\\pi r^2");

  // An empty formula shows a hint instead of nothing.
  await page.keyboard.type(" und ");
  await insert(page, /^Formel im Text/);
  await page.keyboard.press("Escape");
  await expect(paragraph.getByText("Leere Formel")).toBeVisible();
});
