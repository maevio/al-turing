import { expect, type Page, test } from "@playwright/test";

// The outline of a page (NAV-17): its headings in the margin or behind a button, a jump per click,
// the heading one reads marked.

const content = (page: Page) => page.getByRole("region", { name: "Seiteninhalt" });
const editor = (page: Page) => content(page).locator(".bn-editor");
const outlineButton = (page: Page) => page.getByRole("button", { name: "Gliederung", exact: true });
const margin = (page: Page) =>
  page.getByRole("complementary").getByRole("navigation", { name: "Gliederung" });
const entry = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Gliederung" }).getByRole("button", { name });
const scroller = (page: Page) => page.locator("main[data-scroll-container]");

const FILLER =
  "Ein Absatz, der die Seite füllt, damit sie länger als das Fenster wird und sich die Gliederung beim Scrollen prüfen lässt. Er sagt nichts Neues und steht nur zwischen den Überschriften.";
const section = (heading: string, paragraphs: number) =>
  [heading, ...Array.from({ length: paragraphs }, () => FILLER)].join("\n\n");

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

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.outline.hidden");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Handbuch");
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();
});

async function fillPage(page: Page) {
  await paste(
    page,
    [
      section("# Einleitung", 4),
      section("## Grundlagen", 5),
      section("### Einzelheiten", 5),
      section("# Anhang", 3),
    ].join("\n\n"),
  );
  await expect(content(page).getByRole("heading", { name: "Anhang" })).toBeAttached();
}

test("NAV-17 the outline stands beside the text, jumps and marks where one reads", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await fillPage(page);
  await expect(margin(page).getByRole("button")).toHaveText([
    "Einleitung",
    "Grundlagen",
    "Einzelheiten",
    "Anhang",
  ]);

  // The last heading cannot reach the top; one jumped to is still the one marked.
  await entry(page, "Anhang").click();
  await expect(content(page).getByRole("heading", { name: "Anhang" })).toBeInViewport();
  await expect(entry(page, "Anhang")).toHaveAttribute("aria-current", "location");

  await scroller(page).evaluate((element) => element.scrollTo({ top: 0 }));
  await expect(entry(page, "Einleitung")).toHaveAttribute("aria-current", "location");
  await expect(entry(page, "Anhang")).not.toHaveAttribute("aria-current", "location");

  // Hidden and shown again with the button in the bar; the choice stays on this device.
  await expect(outlineButton(page)).toHaveAttribute("aria-pressed", "true");
  await outlineButton(page).click();
  await expect(margin(page)).toBeHidden();
  await expect(outlineButton(page)).toHaveAttribute("aria-pressed", "false");
  expect(await page.evaluate(() => localStorage.getItem("ui.outline.hidden"))).toBe("1");
  await outlineButton(page).click();
  await expect(margin(page)).toBeVisible();

  // A little narrower the text moves left to make room; nothing reaches past the view.
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect(margin(page)).toBeVisible();
  const text = await editor(page).boundingBox();
  const outline = await margin(page).boundingBox();
  expect(text && outline && outline.x >= text.x + text.width - 1).toBe(true);
  expect(await scroller(page).evaluate((view) => view.scrollWidth - view.clientWidth)).toBe(0);
});

test("NAV-17 in a narrow window the outline opens as a menu", async ({ page }) => {
  await fillPage(page);
  await expect(margin(page)).toBeHidden();
  await outlineButton(page).click();
  await expect(outlineButton(page)).toHaveAttribute("aria-expanded", "true");
  await entry(page, "Grundlagen").click();
  await expect(outlineButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(content(page).getByRole("heading", { name: "Grundlagen" })).toBeInViewport();
  await outlineButton(page).click();
  await expect(entry(page, "Grundlagen")).toHaveAttribute("aria-current", "location");
});

test("NAV-17 the outline appears from two headings on and follows the typing", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.keyboard.type("# Erster Teil");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Text");
  await page.keyboard.press("Enter");
  await expect(content(page).getByRole("heading", { name: "Erster Teil" })).toBeVisible();
  await expect(outlineButton(page)).toBeHidden();
  await expect(margin(page)).toBeHidden();

  await page.keyboard.type("## Zweiter Teil");
  await expect(margin(page).getByRole("button")).toHaveText(["Erster Teil", "Zweiter Teil"]);
  await expect(outlineButton(page)).toBeVisible();
});
