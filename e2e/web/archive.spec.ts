import { expect, type Page, test } from "@playwright/test";

// Archive (NAV-27): an archived page leaves the tree, the favourites, quick open, the link
// suggestions and the default search with its subpages; links still lead to it, a band says that it
// is archived, and the list "Archiv" brings it back.

async function newPage(page: Page, title: string, lines: string[] = []) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(editor(page)).toBeFocused();
  for (const [index, line] of lines.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
}

async function pageAction(page: Page, title: string, action: string) {
  await item(page, title).hover();
  await page.getByRole("button", { name: `Aktionen für „${title}“` }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

async function addSubpage(page: Page, parent: string, title: string) {
  await pageAction(page, parent, "Unterseite anlegen");
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

/** Runs a command of the command palette by typing part of its name. */
async function command(page: Page, typed: string, name: string) {
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("combobox", { name: "Befehle und Seiten" });
  await expect(palette).toBeFocused();
  await palette.fill(typed);
  await page
    .getByRole("listbox", { name: "Befehle und Seiten" })
    .getByRole("group", { name: "Befehle" })
    .getByRole("option", { name: name })
    .click();
}

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const item = (page: Page, name: string) => tree(page).getByRole("treeitem", { name, exact: true });
const favorites = (page: Page) => page.getByRole("navigation", { name: "Favoriten" });
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const archiveButton = (page: Page) =>
  page.getByRole("navigation", { name: "Seitenleiste" }).getByRole("button", { name: /^Archiv/ });
const searchField = (page: Page) => page.getByRole("combobox", { name: "Suchen" });
const hits = (page: Page) => page.getByRole("listbox", { name: "Treffer" }).getByRole("option");
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("NAV-27 archived: out of tree, favourites, quick open, link menu and search; back from the link", async ({
  page,
}) => {
  await newPage(page, "Umzug 2024", ["Kartons beim Nachbarn abholen"]);
  await addSubpage(page, "Umzug 2024", "Adressen");
  await pageAction(page, "Umzug 2024", "Zu Favoriten hinzufügen");
  await newPage(page, "Aktuell", ["Siehe "]);
  await page.keyboard.type("[[Umzug");
  await page
    .getByRole("listbox")
    .getByRole("option", { name: /^Umzug 2024/ })
    .click();
  await saved(page);
  await expect(archiveButton(page)).toHaveCount(0);

  await pageAction(page, "Umzug 2024", "Archivieren");
  await expect(page.getByRole("status", { name: "Hinweis" })).toHaveText(
    "„Umzug 2024“ ist jetzt im Archiv.",
  );
  await expect(item(page, "Umzug 2024")).toHaveCount(0);
  await expect(item(page, "Adressen")).toHaveCount(0);
  await expect(favorites(page)).toHaveCount(0);
  await expect(archiveButton(page)).toHaveText("Archiv (1)");

  // Quick open finds neither the page nor its subpage.
  await page.keyboard.press("ControlOrMeta+o");
  const switcher = page.getByRole("combobox", { name: "Befehle und Seiten" });
  await expect(switcher).toBeFocused();
  await switcher.fill("Umzug");
  await expect(
    page.getByRole("listbox", { name: "Befehle und Seiten" }).getByRole("option", {
      name: /Umzug 2024/,
    }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The link menu offers only to make a new page.
  await editor(page).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" [[Umzug");
  const suggestions = page.getByRole("listbox").getByRole("option");
  await expect(suggestions.first()).toBeVisible();
  await expect(suggestions.filter({ hasText: /^Umzug 2024/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The search leaves the archive out until it is included.
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchField(page)).toBeFocused();
  await searchField(page).fill("Kartons");
  await expect(page.getByText("Keine Treffer")).toBeVisible();
  await page.getByRole("checkbox", { name: "Archiv einbeziehen" }).check();
  await expect(hits(page)).toHaveCount(1);
  await expect(hits(page).first()).toContainText("Umzug 2024");
  await page.keyboard.press("Escape");

  // The link still leads there; the page says that it is archived and can be pinned no more.
  await editor(page).locator("[data-page-ref]").first().click();
  await expect(openTitle(page)).toHaveValue("Umzug 2024");
  await expect(
    page.getByText("Diese Seite ist archiviert: Sie fehlt im Seitenbaum und in der Suche."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Aus Favoriten entfernen" })).toHaveCount(0);

  await page.getByRole("button", { name: "Zurückholen", exact: true }).click();
  await expect(page.getByText(/Diese Seite ist archiviert/)).toHaveCount(0);
  await expect(item(page, "Umzug 2024")).toBeVisible();
  // Back with its subpages, and still a favourite.
  await expect(item(page, "Adressen")).toBeVisible();
  await expect(favorites(page).getByRole("button", { name: "Umzug 2024" })).toBeVisible();
  await expect(archiveButton(page)).toHaveCount(0);
});

test("NAV-27 the archive lists its pages; a subpage names the page it lies there with", async ({
  page,
}) => {
  await newPage(page, "Projekt Alpha", ["Abschlussbericht schreiben"]);
  await addSubpage(page, "Projekt Alpha", "Protokolle");
  await newPage(page, "Projekt Beta");
  await item(page, "Projekt Alpha").click();
  await expect(openTitle(page)).toHaveValue("Projekt Alpha");

  // From the command palette: the page stays open and says where it is now.
  await command(page, "archivieren", "Seite archivieren");
  await expect(item(page, "Projekt Alpha")).toHaveCount(0);
  await expect(openTitle(page)).toHaveValue("Projekt Alpha");
  await expect(page.getByText(/Diese Seite ist archiviert/)).toBeVisible();

  await item(page, "Projekt Beta").click();
  await archiveButton(page).click();
  const dialog = page.getByRole("dialog", { name: "Archiv" });
  const entry = dialog.getByRole("group", { name: "Projekt Alpha" });
  await expect(entry).toContainText("Archiviert am");
  await expect(entry).toContainText("mit 1 Unterseiten");
  await entry.getByRole("button", { name: "Öffnen" }).click();
  await expect(dialog).toBeHidden();
  await expect(openTitle(page)).toHaveValue("Projekt Alpha");

  // The subpage, found with the archive included, names the page it lies there with.
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await page.getByRole("checkbox", { name: "Archiv einbeziehen" }).check();
  await searchField(page).fill("Protokolle");
  await expect(hits(page).first()).toContainText("Protokolle");
  await page.keyboard.press("Enter");
  await expect(openTitle(page)).toHaveValue("Protokolle");
  await expect(page.getByText("Diese Seite liegt mit „Projekt Alpha“ im Archiv.")).toBeVisible();

  // Bringing it back from the palette brings back the page it lies there with.
  await command(page, "zurückholen", "Seite aus dem Archiv zurückholen");
  await expect(page.getByText("Diese Seite liegt mit „Projekt Alpha“ im Archiv.")).toHaveCount(0);
  await expect(item(page, "Projekt Alpha")).toBeVisible();
  await expect(item(page, "Protokolle")).toBeVisible();
  await expect(archiveButton(page)).toHaveCount(0);
});
