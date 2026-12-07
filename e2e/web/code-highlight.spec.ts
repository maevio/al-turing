import { expect, type Locator, type Page, test } from "@playwright/test";

// Syntax highlighting (ED-12, D-134): a code block colors its code by the language it stores, which
// ```name sets when the block is created and the picker at its top left changes. A language without
// colors shows as plain text in the picker and stays stored as typed.

const KEYWORD = "rgb(195, 169, 242)";
const CONSTANT = "rgb(235, 164, 92)";
const COMMENT = "rgb(155, 162, 177)";
const TEXT = "rgb(232, 234, 239)";
const PYTHON = "def f(): return None  # Kommentar";
const UNKNOWN = "+[-->-[>>+>-----<<]<--<---]>-.";

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

async function openPage(page: Page, title: string) {
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: title })
    .click();
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const codeBlock = (page: Page, text: string) =>
  editor(page)
    .locator('.bn-block-content[data-content-type="codeBlock"]')
    .filter({ hasText: text });
const picker = (block: Locator) => block.getByRole("combobox", { name: "Sprache des Codes" });
/** The code itself, without the names in the picker. */
const code = (block: Locator) => block.locator("pre > code");
/** The colored piece of code that holds the text. */
const piece = (block: Locator, text: string) =>
  block.locator("span.shiki").filter({ hasText: text });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("ED-12 code is colored by its language, which the picker changes and undo takes back", async ({
  page,
}) => {
  await newPage(page, "Code");
  await editor(page).click();
  await page.keyboard.type("```python ");
  await page.keyboard.type(PYTHON);
  const block = codeBlock(page, PYTHON);
  await expect(block).toHaveAttribute("data-language", "python");
  await expect(picker(block)).toHaveValue("python");
  await expect(piece(block, "def")).toHaveCSS("color", KEYWORD);
  await expect(piece(block, "None")).toHaveCSS("color", CONSTANT);
  await expect(piece(block, "Kommentar")).toHaveCSS("color", COMMENT);
  // A dark plate in light mode too, so the same inks serve both.
  await expect(block).toHaveCSS("background-color", "rgb(20, 24, 32)");

  // Typing and the change of language become separate steps of undo.
  await page.waitForTimeout(700);
  await picker(block).selectOption({ label: "JavaScript" });
  await expect(block).toHaveAttribute("data-language", "javascript");
  await expect(picker(block)).toHaveValue("javascript");
  await expect(piece(block, "return")).toHaveCSS("color", KEYWORD);
  await expect(piece(block, "Kommentar")).toHaveCSS("color", TEXT);

  // The caret is back on the page, so undo takes back exactly the change of language.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(block).toHaveAttribute("data-language", "python");
  await expect(picker(block)).toHaveValue("python");
  await expect(piece(block, "Kommentar")).toHaveCSS("color", COMMENT);
  await expect(code(block)).toHaveText(PYTHON);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(block).toHaveCSS("background-color", "rgb(11, 13, 17)");
  await expect(piece(block, "def")).toHaveCSS("color", KEYWORD);
});

test("ED-12 another name of a language colors too, an unknown one stays plain; both stay stored", async ({
  page,
}) => {
  await newPage(page, "Sprachen");
  await editor(page).click();
  await page.keyboard.type("```Py ");
  await page.keyboard.type(PYTHON);
  // Shift+Enter leaves a code block for a new paragraph.
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("```befunge ");
  await page.keyboard.type(UNKNOWN);

  const known = codeBlock(page, PYTHON);
  const unknown = codeBlock(page, UNKNOWN);
  const check = async () => {
    await expect(known).toHaveAttribute("data-language", "Py");
    await expect(picker(known)).toHaveValue("python");
    await expect(piece(known, "def")).toHaveCSS("color", KEYWORD);
    await expect(unknown).toHaveAttribute("data-language", "befunge");
    await expect(picker(unknown)).toHaveValue("text");
    await expect(picker(unknown).locator("option:checked")).toHaveText("Nur Text");
    // Colored by now if it were colored at all: the block above it already is.
    await expect(unknown.locator("span.shiki")).toHaveCount(0);
    await expect(code(unknown)).toHaveText(UNKNOWN);
  };
  await check();

  // Stored as typed: switch to another page and back.
  await newPage(page, "Andere");
  await openPage(page, "Sprachen");
  await check();
});
