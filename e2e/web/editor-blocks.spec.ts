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

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

/** Block structure as [type, extra, depth, text]: what a user sees, independent of styling. */
function structure(page: Page) {
  return editor(page)
    .locator(".bn-block-content")
    .evaluateAll((blocks) =>
      blocks.map((block) => {
        let depth = -1;
        for (let node: Element | null = block; node; node = node.parentElement) {
          if (node.classList.contains("bn-block-group")) depth++;
        }
        const type = block.getAttribute("data-content-type");
        const level = block.querySelector("h1, h2, h3, h4, h5, h6")?.tagName.slice(1) ?? "";
        const extra = type === "heading" ? level : "";
        // A code block's text is its code, not the names in its language picker.
        const text = (block.querySelector("pre > code") ?? block).textContent ?? "";
        return [type, extra, depth, text];
      }),
    );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    // Storage checks reopen pages from the backend; keep no hidden pages (BH-UR-06) around.
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("all MVP block types can be created with the keyboard and are stored", async ({ page }) => {
  await newPage(page, "Blöcke");
  await editor(page).click();
  const type = (text: string) => page.keyboard.type(text);
  const press = (key: string) => page.keyboard.press(key);

  await type("# Kapitel");
  await press("Enter");
  await type("## Abschnitt");
  await press("Enter");
  await type("### Teil");
  await press("Enter");
  await type("- Punkt eins");
  await press("Enter");
  await type("Unterpunkt");
  await press("Tab");
  await press("Enter");
  await press("Shift+Tab");
  await type("Punkt zwei");
  await press("Enter");
  await press("Enter");
  await type("1. Erstens");
  await press("Enter");
  await type("Zweitens");
  await press("Enter");
  await press("Enter");
  await type("[] Aufgabe");
  await press("Enter");
  await press("Enter");
  await type("Ein Zitat");
  await press("ControlOrMeta+Alt+q");
  // Enter after a quote already starts a normal paragraph.
  await press("Enter");
  await type("``` ");
  await type("let x = 1");

  const expected = [
    ["heading", "1", 0, "Kapitel"],
    ["heading", "2", 0, "Abschnitt"],
    ["heading", "3", 0, "Teil"],
    ["bulletListItem", "", 0, "Punkt eins"],
    ["bulletListItem", "", 1, "Unterpunkt"],
    ["bulletListItem", "", 0, "Punkt zwei"],
    ["numberedListItem", "", 0, "Erstens"],
    ["numberedListItem", "", 0, "Zweitens"],
    ["checkListItem", "", 0, "Aufgabe"],
    ["quote", "", 0, "Ein Zitat"],
    ["codeBlock", "", 0, "let x = 1"],
  ];
  await expect.poll(() => structure(page)).toEqual(expected);

  // Stored and loaded again: switch to another page and back.
  await newPage(page, "Andere");
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: "Blöcke" })
    .click();
  await expect.poll(() => structure(page)).toEqual(expected);
});

test("bold, italic, underline, strikethrough and inline code via shortcuts", async ({ page }) => {
  await newPage(page, "Format");
  await editor(page).click();
  const styled = async (shortcut: string, text: string) => {
    await page.keyboard.press(shortcut);
    await page.keyboard.type(text);
    await page.keyboard.press(shortcut);
    await page.keyboard.type(" ");
  };
  await styled("ControlOrMeta+b", "fett");
  await styled("ControlOrMeta+i", "kursiv");
  await styled("ControlOrMeta+u", "unterstrichen");
  await styled("ControlOrMeta+Shift+s", "durch");
  await styled("ControlOrMeta+e", "code");

  const paragraph = editor(page).locator(".bn-block-content").first();
  await expect(paragraph.locator("strong")).toHaveText("fett");
  await expect(paragraph.locator("em")).toHaveText("kursiv");
  await expect(paragraph.locator("u")).toHaveText("unterstrichen");
  await expect(paragraph.locator("s")).toHaveText("durch");
  await expect(paragraph.locator("code")).toHaveText("code");
});
