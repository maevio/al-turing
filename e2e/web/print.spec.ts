import { expect, type Page, test } from "@playwright/test";

// Printing a page (M40-5, IO-14, D-144): ⌘P/Ctrl+P, the page's menu in the sidebar and the command
// palette lay out a print sheet and open the system's print dialog (here a stand-in that counts). On
// paper only the sheet shows: the title and the blocks, dark on white, without the app around them.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const sheet = (page: Page) => page.locator("[data-print-sheet]");
const printed = (page: Page) =>
  page.evaluate(() => (window as unknown as { printed: number }).printed);
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

async function newPage(page: Page, name: string, button = "Neue Seite") {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: button })
    .click();
  const input = tree(page).getByRole("textbox");
  await input.fill(name);
  await input.press("Enter");
}

/** Opens the menu of a page in the tree. */
async function rowMenu(page: Page, name: string) {
  await tree(page).getByRole("treeitem", { name, exact: true }).hover();
  await page.getByRole("button", { name: `Aktionen für „${name}“` }).click();
  return page.getByRole("menu");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    const counted = window as unknown as { printed: number; titles: string[] };
    counted.printed = 0;
    counted.titles = [];
    window.print = () => {
      counted.printed += 1;
      counted.titles.push(document.title);
    };
  });
  // Dark on screen: the paper stays white all the same.
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("IO-14 ⌘P prints the open page: title and blocks, dark on white, without the app", async ({
  page,
}) => {
  await newPage(page, "Umzugsplan");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("# Vorbereitung");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Kartons besorgen und beschriften.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Nachsendeauftrag stellen");
  await saved(page);

  await page.keyboard.press("ControlOrMeta+p");
  await expect.poll(() => printed(page)).toBe(1);
  // The dialog names the PDF after the page (D-146); afterwards the window has its name back.
  expect(await page.evaluate(() => (window as unknown as { titles: string[] }).titles)).toEqual([
    "Umzugsplan",
  ]);
  await expect(page).toHaveTitle("al:turing");
  // On screen nothing changes.
  await expect(sheet(page)).toBeHidden();
  await expect(editor(page)).toBeVisible();

  await page.emulateMedia({ media: "print", colorScheme: "dark" });
  await expect(sheet(page)).toBeVisible();
  await expect(page.locator("#root")).toBeHidden();
  await expect(sheet(page).locator("h1").first()).toHaveText("Umzugsplan");
  await expect(sheet(page).getByRole("heading", { name: "Vorbereitung" })).toBeVisible();
  await expect(sheet(page).getByText("Kartons besorgen und beschriften.")).toBeVisible();
  await expect(sheet(page).getByRole("checkbox")).toHaveCount(1);
  await expect(sheet(page).getByText("Nachsendeauftrag stellen")).toBeVisible();
  // The light text color of the tokens (palette.light.text), not the dark mode's.
  await expect(sheet(page)).toHaveCSS("color", "rgb(19, 23, 41)");
  await page.screenshot({ path: test.info().outputPath("print-sheet.png"), fullPage: true });
});

test("IO-14 the page's menu and the command palette print; a canvas offers no printing", async ({
  page,
  browserName,
}) => {
  await newPage(page, "Rezept");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Zwei Eier, ein Becher Mehl.");
  await saved(page);
  await newPage(page, "Skizze", "Neue Leinwand");

  // From the sidebar, without opening the page.
  await (await rowMenu(page, "Rezept")).getByRole("menuitem", { name: "Drucken …" }).click();
  await expect.poll(() => printed(page)).toBe(1);
  // Hidden on screen: read without asking for visibility.
  await expect(sheet(page).locator("h1").first()).toHaveText("Rezept");
  await expect(sheet(page).getByText("Zwei Eier, ein Becher Mehl.")).toHaveCount(1);

  const canvasMenu = await rowMenu(page, "Skizze");
  await expect(canvasMenu.getByRole("menuitem", { name: "Umbenennen" })).toBeVisible();
  await expect(canvasMenu.getByRole("menuitem", { name: "Drucken …" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  // ⌘P on a canvas does nothing yet.
  await page.keyboard.press("ControlOrMeta+p");
  await page.waitForTimeout(300);
  expect(await printed(page)).toBe(1);

  // The command palette prints the open page; a new print replaces the sheet.
  await tree(page).getByRole("treeitem", { name: "Rezept", exact: true }).click();
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Befehle und Seiten" }).fill("drucken");
  await page
    .getByRole("listbox", { name: "Befehle und Seiten" })
    .getByRole("option", { name: /Seite drucken/ })
    .click();
  await expect.poll(() => printed(page)).toBe(2);
  await expect(sheet(page)).toHaveCount(1);

  // A PDF from the print layout (the browser engine of the Windows app does the same).
  if (browserName === "chromium") {
    const pdf = await page.pdf({ format: "A4" });
    expect(pdf.byteLength).toBeGreaterThan(1000);
  }
});
