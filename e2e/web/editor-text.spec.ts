import { expect, type Locator, type Page, test } from "@playwright/test";

// Page text on this device (D-134): typeface, size and width of pages, and whether spelling is
// checked – never inside code (ED-36).

const content = (page: Page) => page.getByRole("region", { name: "Seiteninhalt" });
const editor = (page: Page) => content(page).locator(".bn-editor");
const margin = (page: Page) =>
  page.getByRole("complementary").getByRole("navigation", { name: "Gliederung" });
const outlineButton = (page: Page) => page.getByRole("button", { name: "Gliederung", exact: true });
const fontOf = (element: Locator) => element.evaluate((node) => getComputedStyle(node).fontFamily);
const widthOf = async (element: Locator) => Math.round((await element.boundingBox())?.width ?? 0);

/** Puts Markdown into the page the way pasting from the clipboard does. */
async function paste(page: Page, text: string) {
  await page.evaluate((plain) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", plain);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, text);
}

async function newPage(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill(name);
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();
}

async function openEditorSettings(page: Page) {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: "Editor" }).click();
  return settings;
}

async function closeSettings(page: Page) {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Einstellungen" })).toHaveCount(0);
}

// Pages of the web mode live only until a reload; the settings of this device stay.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("D-134 page text takes the typeface, size and width chosen on this device", async ({
  page,
}) => {
  await newPage(page, "Handbuch");
  await paste(page, "# Anfang\n\nErster Absatz.\n\n## Mitte\n\nZweiter Absatz.");
  await expect(content(page).getByRole("heading", { name: "Mitte" })).toBeAttached();

  // As always: the system's font, 16 pixels, the measure for reading with the outline beside it.
  await expect(editor(page)).toHaveCSS("font-size", "16px");
  expect(await fontOf(editor(page))).toContain("Segoe UI");
  expect(await widthOf(content(page))).toBe(820);
  await expect(margin(page)).toBeVisible();

  const settings = await openEditorSettings(page);
  await settings.getByText("Mit Serifen", { exact: true }).click();
  await settings.getByText("Sehr groß", { exact: true }).click();
  await settings.getByText("Breit", { exact: true }).click();
  await closeSettings(page);
  await expect(editor(page)).toHaveCSS("font-size", "20px");
  expect(await fontOf(editor(page))).toContain("Georgia");
  // Headings keep their typeface and grow with the text.
  const heading = content(page).locator('[data-content-type="heading"][data-level="2"]');
  await expect(heading).toHaveCSS("font-size", `${1.5 * 20}px`);
  expect(await widthOf(content(page))).toBe(1040);
  await expect(margin(page)).toBeVisible();

  // Across the full width the outline waits behind its button.
  await openEditorSettings(page);
  await page.getByRole("dialog").getByText("Volle Breite", { exact: true }).click();
  await closeSettings(page);
  await expect(margin(page)).toHaveCount(0);
  await expect(outlineButton(page)).toBeVisible();
  expect(await widthOf(content(page))).toBeGreaterThan(1100);

  // The choice holds over a restart, and one click brings back the usual look.
  await page.reload();
  await newPage(page, "Nach dem Neustart");
  await expect(editor(page)).toHaveCSS("font-size", "20px");
  await openEditorSettings(page);
  await page.getByRole("dialog").getByRole("button", { name: "Standard wiederherstellen" }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Standard wiederherstellen" }),
  ).toBeDisabled();
  await closeSettings(page);
  await expect(editor(page)).toHaveCSS("font-size", "16px");
  expect(await widthOf(content(page))).toBe(820);
});

test("D-134 spelling can be switched off for the window and is never checked in code", async ({
  page,
}) => {
  await newPage(page, "Code");
  await paste(page, "Ein Satz.\n\n```\nlet wrold = 1;\n```");
  const code = editor(page).locator('[data-content-type="codeBlock"]');
  await expect(code).toHaveAttribute("spellcheck", "false");
  await expect(editor(page).locator('[data-content-type="paragraph"]').first()).not.toHaveAttribute(
    "spellcheck",
    /.*/,
  );
  await expect(page.locator("html")).not.toHaveAttribute("spellcheck", /.*/);

  // A block turned into code while typing is covered at once. The cursor goes to the end of the
  // line through the page's selection: the keys for that differ between the systems.
  await editor(page)
    .getByText("Ein Satz.", { exact: true })
    .evaluate((line) => {
      const text = line.lastChild ?? line;
      line.closest<HTMLElement>("[contenteditable=true]")?.focus();
      window.getSelection()?.collapse(text, text.textContent?.length ?? 0);
    });
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await page.keyboard.press("Enter");
  await page.keyboard.type("``` ");
  await page.keyboard.type("x = 2");
  await expect(code).toHaveCount(2);
  for (const block of await code.all()) await expect(block).toHaveAttribute("spellcheck", "false");

  const settings = await openEditorSettings(page);
  await settings.getByRole("switch", { name: "Rechtschreibung prüfen" }).click({ force: true });
  await expect(page.locator("html")).toHaveAttribute("spellcheck", "false");
  await closeSettings(page);

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("spellcheck", "false");
  await openEditorSettings(page);
  await page
    .getByRole("dialog")
    .getByRole("switch", { name: "Rechtschreibung prüfen" })
    .click({ force: true });
  await expect(page.locator("html")).not.toHaveAttribute("spellcheck", /.*/);
});

test("D-134 the preview of a version shows the page text as chosen", async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem("ui.textSize", "large");
    localStorage.setItem("ui.textFont", "mono");
  });
  await page.reload();
  await newPage(page, "Bericht");
  await page.keyboard.type("Erste Fassung");
  await expect(editor(page)).toHaveCSS("font-size", "18px");
  expect(await fontOf(editor(page))).toContain("IBM Plex Mono");
  await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  const history = page.getByRole("dialog", { name: "Versionsverlauf" });
  await history.getByRole("textbox", { name: "Aktuellen Stand benennen" }).fill("Entwurf");
  await history.getByRole("button", { name: "Als Version speichern" }).click();
  await history
    .getByRole("navigation", { name: "Versionen" })
    .getByRole("button")
    .filter({ hasText: "Entwurf" })
    .click();
  const preview = history.getByRole("region", { name: "Vorschau" }).locator(".bn-editor");
  await expect(preview).toContainText("Erste Fassung");
  await expect(preview).toHaveCSS("font-size", "18px");
  expect(await fontOf(preview)).toContain("IBM Plex Mono");
});

/** Puts HTML into the page the way pasting from a browser or a word processor does. */
async function pasteHtml(page: Page, html: string, text: string) {
  await page.evaluate(
    ([markup, plain]) => {
      const transfer = new DataTransfer();
      transfer.setData("text/html", markup);
      transfer.setData("text/plain", plain);
      document.activeElement?.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
      );
    },
    [html, text] as const,
  );
}

test("ED-19 superscript and subscript come from the formatting toolbar and from pasted HTML", async ({
  page,
}) => {
  await newPage(page, "Formeln");
  await page.keyboard.type("E = mc2");
  await page.keyboard.press("Shift+ArrowLeft");
  const toolbar = page.locator(".bn-formatting-toolbar");
  const raise = toolbar.getByRole("button", { name: "Hochgestellt" });
  const lower = toolbar.getByRole("button", { name: "Tiefgestellt" });
  await raise.click();
  await expect(editor(page).locator("sup")).toHaveText("2");
  // Text is raised or lowered, never both: one style takes the place of the other.
  await lower.click();
  await expect(editor(page).locator("sup")).toHaveCount(0);
  await expect(editor(page).locator("sub")).toHaveText("2");
  await lower.click();
  await expect(editor(page).locator("sub")).toHaveCount(0);
  await expect(editor(page)).toContainText("E = mc2");

  // Pasted text keeps both, written as elements or as CSS.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await pasteHtml(
    page,
    '<p>H<sub>2</sub>O und 10<span style="vertical-align: super">3</span></p>',
    "H2O und 103",
  );
  await expect(editor(page).locator("sub")).toHaveText("2");
  await expect(editor(page).locator("sup")).toHaveText("3");
});
