import { expect, type Page, test } from "@playwright/test";

// The overview of the keyboard shortcuts (SET-08 in part, D-134) and the editor keys added with it
// (KB-12, KB-15, KB-17).

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const settings = (page: Page) => page.getByRole("dialog", { name: "Einstellungen" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const blocks = (page: Page) =>
  editor(page)
    .locator(".bn-block-content")
    .evaluateAll((all) =>
      all.map((block) => {
        const level = block.querySelector("h1, h2, h3")?.tagName.slice(1) ?? "";
        return `${block.getAttribute("data-content-type")}${level}:${block.textContent ?? ""}`;
      }),
    );
/** The keys shown in the overview for an action. */
const keysOf = (page: Page, label: string) =>
  settings(page)
    .getByRole("listitem")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("kbd");

async function openOverview(page: Page) {
  await page.keyboard.press("ControlOrMeta+,");
  await settings(page).getByRole("tab", { name: "Tastenkürzel" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("SET-08 lists every key by area and finds one by its action or its key", async ({ page }) => {
  await openOverview(page);
  await expect(settings(page).getByRole("heading", { level: 3 })).toHaveText([
    "Allgemein",
    "Reiter und Verlauf",
    "Text",
    "Blöcke",
    "Seitenleiste",
    "Tabellen, Kalender und Mail",
    "Leinwand",
  ]);
  await expect(keysOf(page, "Fett")).toHaveText([/^(⌘B|Strg\+B)$/]);
  // Several keys for one action: any of them works.
  await expect(keysOf(page, "Nächster Treffer")).toHaveText([/^(⌘G|Strg\+G)$/, "F3"]);

  const filter = settings(page).getByRole("searchbox", { name: "Tastenkürzel suchen" });
  await filter.fill("fett");
  await expect(settings(page).getByRole("listitem")).toHaveCount(1);
  await expect(settings(page).getByRole("heading", { level: 3 })).toHaveText(["Text"]);
  // By the key as it is written.
  await filter.fill("f3");
  await expect(settings(page).getByRole("listitem")).toHaveText([
    /^Nächster Treffer/,
    /^Vorheriger Treffer/,
  ]);
  await filter.fill("gibt es nicht");
  await expect(settings(page).getByRole("listitem")).toHaveCount(0);
  await expect(settings(page).getByText("Kein Tastenkürzel gefunden.")).toBeVisible();
});

test("SET-08 the command palette opens the overview", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("combobox", { name: "Befehle und Seiten" }).fill("tastenkürzel");
  await page
    .getByRole("listbox", { name: "Befehle und Seiten" })
    .getByRole("group", { name: "Befehle" })
    .getByRole("option", { name: /Tastenkürzel anzeigen/ })
    .click();
  await expect(settings(page).getByRole("tab", { name: "Tastenkürzel" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(
    settings(page).getByRole("searchbox", { name: "Tastenkürzel suchen" }),
  ).toBeVisible();
});

test("KB-12 KB-17 text type, strikethrough and ticking a task off with the keyboard", async ({
  page,
}) => {
  await newPage(page, "Tasten");
  await editor(page).click();
  await page.keyboard.type("Titel");
  await page.keyboard.press("ControlOrMeta+Alt+Digit1");
  await page.keyboard.press("Enter");
  await page.keyboard.press("ControlOrMeta+Shift+x");
  await page.keyboard.type("weg");
  await page.keyboard.press("ControlOrMeta+Shift+x");
  await page.keyboard.type(" bleibt");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Aufgabe");
  await expect
    .poll(() => blocks(page))
    .toEqual(["heading1:Titel", "paragraph:weg bleibt", "checkListItem:Aufgabe"]);
  await expect(editor(page).locator("s")).toHaveText("weg");

  const box = editor(page).locator('[data-content-type="checkListItem"] input[type="checkbox"]');
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(box).toBeChecked();
  await page.keyboard.press("ControlOrMeta+Shift+Enter");
  await expect(box).not.toBeChecked();
  // The key changes the box only, the text stays where it was.
  await expect
    .poll(() => blocks(page))
    .toEqual(["heading1:Titel", "paragraph:weg bleibt", "checkListItem:Aufgabe"]);
});

test("KB-15 on Windows the text types use Alt+Shift and the overview writes Strg", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Win32" }),
  );
  await page.goto("/");
  await newPage(page, "Windows");
  await editor(page).click();
  await page.keyboard.type("Abschnitt");
  // Ctrl+Alt is AltGr there and types "²"; Alt+Shift leaves it alone.
  await page.keyboard.press("Alt+Shift+Digit2");
  await expect.poll(() => blocks(page)).toEqual(["heading2:Abschnitt"]);
  await page.keyboard.press("Alt+Shift+KeyQ");
  await expect.poll(() => blocks(page)).toEqual(["quote:Abschnitt"]);
  await page.keyboard.press("Alt+Shift+Digit0");
  await expect.poll(() => blocks(page)).toEqual(["paragraph:Abschnitt"]);

  await page.keyboard.press("Control+,");
  await settings(page).getByRole("tab", { name: "Tastenkürzel" }).click();
  await expect(keysOf(page, "Überschrift 2")).toHaveText(["Alt+Umschalt+2"]);
  await expect(keysOf(page, "Fett")).toHaveText(["Strg+B"]);
  await expect(keysOf(page, "Zurück zur vorigen Seite")).toHaveText(["Alt+←"]);
});
