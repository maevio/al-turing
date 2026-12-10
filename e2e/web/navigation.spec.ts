import { expect, type Page, test } from "@playwright/test";

// Back/forward history (NAV-08, KB-23) and the cursor/focus rules (BH-FOC-…).

const isMac = process.platform === "darwin";
const BACK = isMac ? "Meta+BracketLeft" : "Alt+ArrowLeft";
const FORWARD = isMac ? "Meta+BracketRight" : "Alt+ArrowRight";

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
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

function lines(page: Page) {
  return editor(page)
    .locator(".bn-block-content")
    .evaluateAll((blocks) =>
      blocks.map((block) => {
        const type = block.getAttribute("data-content-type") ?? "";
        const level = block.querySelector("h1, h2, h3")?.tagName.slice(1) ?? "";
        return `${type}${type === "heading" ? level : ""}:${block.textContent ?? ""}`;
      }),
    );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("NAV-08 back and forward through opened pages, with buttons and shortcuts", async ({
  page,
}) => {
  const back = page.getByRole("button", { name: "Zurück" });
  const forward = page.getByRole("button", { name: "Vor", exact: true });
  await expect(back).toBeDisabled();
  for (const title of ["Alpha", "Beta", "Gamma"]) await newPage(page, title);
  await expect(openTitle(page)).toHaveValue("Gamma");
  await expect(forward).toBeDisabled();

  await back.click();
  await expect(openTitle(page)).toHaveValue("Beta");
  await page.keyboard.press(BACK);
  await expect(openTitle(page)).toHaveValue("Alpha");
  await expect(back).toBeDisabled();
  await forward.click();
  await expect(openTitle(page)).toHaveValue("Beta");
  await page.keyboard.press(FORWARD);
  await expect(openTitle(page)).toHaveValue("Gamma");

  // Opening a page after going back drops the forward entries, as in a browser.
  await back.click();
  await tree(page).getByRole("treeitem", { name: "Alpha" }).click();
  await expect(forward).toBeDisabled();
});

test("NAV-08 the side buttons of a mouse go back and forward (D-146)", async ({ page }) => {
  const side = (button: 3 | 4) =>
    page.evaluate((pressed) => {
      const init = { button: pressed, bubbles: true, cancelable: true };
      document.body.dispatchEvent(new MouseEvent("mousedown", init));
      return document.body.dispatchEvent(new MouseEvent("mouseup", init));
    }, button);
  for (const title of ["Alpha", "Beta"]) await newPage(page, title);
  await expect(openTitle(page)).toHaveValue("Beta");

  // Taken by the app: the webview does not go through its own history as well.
  expect(await side(3)).toBe(false);
  await expect(openTitle(page)).toHaveValue("Alpha");
  await side(4);
  await expect(openTitle(page)).toHaveValue("Beta");
});

test("NAV-08 pages in the trash are skipped", async ({ page }) => {
  for (const title of ["Alpha", "Beta", "Gamma"]) await newPage(page, title);
  const beta = tree(page).getByRole("treeitem", { name: "Beta" });
  await beta.hover();
  await page.getByRole("button", { name: "Aktionen für „Beta“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect(openTitle(page)).toHaveValue("Gamma");
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(openTitle(page)).toHaveValue("Alpha");
});

test("BH-FOC-01 Enter after naming a new page continues in its text", async ({ page }) => {
  await newPage(page, "Frisch");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Los geht's");
  await expect.poll(() => lines(page)).toEqual(["paragraph:Los geht's"]);

  // Enter in the page title does the same.
  await openTitle(page).click();
  await openTitle(page).press("Enter");
  await expect(editor(page)).toBeFocused();
});

test("BH-FOC-07 cursor and scroll position come back with the page", async ({ page }) => {
  await newPage(page, "Lang");
  await expect(editor(page)).toBeFocused();
  const text = Array.from({ length: 80 }, (_, index) => `Zeile ${index + 1}`).join("\n");
  await page.evaluate((plain) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", plain);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, text);
  await expect(editor(page).locator(".bn-block-content")).toHaveCount(80);

  // Cursor at the end of line 40, page scrolled.
  const line = editor(page).locator(".bn-block-content", { hasText: /^Zeile 40$/ });
  const box = await line.boundingBox();
  if (!box) throw new Error("line not visible");
  await line.click({ position: { x: box.width - 4, y: box.height / 2 } });
  const scroller = page.locator("[data-scroll-container]");
  await scroller.evaluate((element) => {
    element.scrollTop = 600;
  });
  await page.waitForTimeout(500);

  await newPage(page, "Andere");
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(openTitle(page)).toHaveValue("Lang");
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(600);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("!");
  await expect(editor(page).locator(".bn-block-content", { hasText: "Zeile 40!" })).toHaveCount(1);
});

test("BH-FOC-02 to -05 Enter and Backspace at block boundaries", async ({ page }) => {
  await newPage(page, "Blöcke");
  await editor(page).click();
  const type = (text: string) => page.keyboard.type(text);
  const press = (key: string) => page.keyboard.press(key);

  // BH-FOC-02: Enter at the end of a list item continues the list.
  await type("- eins");
  await press("Enter");
  await type("zwei");
  await expect.poll(() => lines(page)).toEqual(["bulletListItem:eins", "bulletListItem:zwei"]);

  // BH-FOC-03: Enter in an empty top-level list item makes it a paragraph.
  await press("Enter");
  await press("Enter");
  await expect
    .poll(() => lines(page))
    .toEqual(["bulletListItem:eins", "bulletListItem:zwei", "paragraph:"]);

  // BH-FOC-05: Enter in the middle splits; the second part keeps the type.
  await type("## Mitte");
  for (let i = 0; i < 3; i++) await press("ArrowLeft");
  await page.waitForTimeout(150);
  await press("Enter");
  await expect
    .poll(() => lines(page))
    .toEqual(["bulletListItem:eins", "bulletListItem:zwei", "heading2:Mi", "heading2:tte"]);

  // BH-FOC-04: Backspace at the start first turns the block into a paragraph, then joins.
  await press("Backspace");
  await expect
    .poll(() => lines(page))
    .toEqual(["bulletListItem:eins", "bulletListItem:zwei", "heading2:Mi", "paragraph:tte"]);
  await press("Backspace");
  await expect
    .poll(() => lines(page))
    .toEqual(["bulletListItem:eins", "bulletListItem:zwei", "heading2:Mitte"]);
});

test("BH-UR-06 coming back to a page keeps its undo history", async ({ page }) => {
  await newPage(page, "Erste");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("eins");
  await page.waitForTimeout(700);
  await page.keyboard.type(" zwei");
  await page.waitForTimeout(700);

  await newPage(page, "Zweite");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("anderes");
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(openTitle(page)).toHaveValue("Erste");
  await expect(editor(page)).toBeFocused();

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(["paragraph:eins"]);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => lines(page)).toEqual(["paragraph:eins zwei"]);
  // The other page was not touched by this undo.
  await page.getByRole("button", { name: "Vor", exact: true }).click();
  await expect.poll(() => lines(page)).toEqual(["paragraph:anderes"]);
});
