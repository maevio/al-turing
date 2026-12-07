import { expect, type Page, test } from "@playwright/test";

// The notice box (ED-09, D-134): inserted from the insert menu, sub-blocks with Enter, its kind chosen
// with its symbol, turned back into a paragraph with Backspace.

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
const box = (page: Page) => editor(page).locator('[data-content-type="callout"]');

/** Blocks as "depth:type:text" in document order; a box's content sits in one more wrapper. */
const lines = (page: Page) =>
  editor(page)
    .locator(".bn-block-outer")
    .evaluateAll((outers) =>
      outers.map((outer) => {
        let depth = -1;
        for (let node: Element | null = outer; node; node = node.parentElement) {
          if (node.classList.contains("bn-block-group")) depth++;
        }
        const content = outer.querySelector(
          ":scope > .bn-block > .bn-block-content, :scope > .bn-block > * > .bn-block-content",
        );
        return `${depth}:${content?.getAttribute("data-content-type")}:${content?.textContent ?? ""}`;
      }),
    );

/** The caret's offset in the box's text, or null when it is anywhere else. */
const caretInBox = (page: Page) =>
  box(page)
    .locator(".bn-inline-content")
    .evaluate((text) => {
      const selection = window.getSelection();
      const node = selection?.anchorNode;
      if (!selection || !node || !text.contains(node)) return null;
      return node.nodeType === Node.TEXT_NODE || selection.anchorOffset === 0
        ? selection.anchorOffset
        : null;
    });

async function insertBox(page: Page) {
  await page.keyboard.type("/hinweis");
  await page
    .getByRole("listbox")
    .getByRole("option", { name: /Hinweisbox/ })
    .click();
  await expect(box(page)).toHaveCount(1);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("ED-09 Enter in the box starts its sub-blocks, Enter in an empty one leaves it", async ({
  page,
}) => {
  await newPage(page, "Hinweise");
  await editor(page).click();
  await insertBox(page);
  await page.keyboard.type("Bitte beachten");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Erster Punkt");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Danach");
  await expect
    .poll(() => lines(page))
    .toEqual(["0:callout:Bitte beachten", "1:paragraph:Erster Punkt", "0:paragraph:Danach"]);

  // At the very start of the page the caret stops at the start of the text, not before the box:
  // typing goes into the box instead of starting a new block before it. (Home does not move the
  // caret on macOS, hence the arrow keys.)
  // One arrow at a time, each after a look at the caret: on a slow machine the editor may still be
  // settling the caret from the click, and a burst of keys could race it.
  await box(page).getByText("Bitte beachten").click();
  await expect
    .poll(
      async () => {
        await page.keyboard.press("ArrowLeft");
        return caretInBox(page);
      },
      { intervals: [50] },
    )
    .toBe(0);
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowLeft");
  await expect.poll(() => caretInBox(page)).toBe(0);
  await page.keyboard.type("Z");
  await expect
    .poll(() => lines(page))
    .toEqual(["0:callout:ZBitte beachten", "1:paragraph:Erster Punkt", "0:paragraph:Danach"]);

  // Backspace at the start makes it a paragraph again, with its text and its sub-blocks.
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Backspace");
  await expect
    .poll(() => lines(page))
    .toEqual(["0:paragraph:Bitte beachten", "1:paragraph:Erster Punkt", "0:paragraph:Danach"]);
});

test("ED-09 the symbol picks the kind of the box, which is kept", async ({ page }) => {
  await newPage(page, "Arten");
  await editor(page).click();
  await insertBox(page);
  await page.keyboard.type("Vorsicht, heiß");
  // The default kind is not written down: a box without one is a note.
  await expect(box(page)).not.toHaveAttribute("data-kind");

  await page.getByRole("button", { name: "Art der Hinweisbox: Hinweis" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Hinweis",
    "Tipp",
    "Wichtig",
    "Warnung",
    "Vorsicht",
  ]);
  await expect(menu.getByRole("menuitem", { name: "Hinweis" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await menu.getByRole("menuitem", { name: "Warnung" }).click();
  await expect(box(page)).toHaveAttribute("data-kind", "warning");
  await expect(page.getByRole("button", { name: "Art der Hinweisbox: Warnung" })).toBeVisible();
  // Back in the text: typing goes on where it was.
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("!");
  await expect(box(page)).toHaveText("Vorsicht, heiß!");

  // Stored: switch pages and come back.
  await newPage(page, "Andere");
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: "Arten" })
    .click();
  await expect(box(page)).toHaveAttribute("data-kind", "warning");
  await expect(box(page)).toHaveText("Vorsicht, heiß!");
});
