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

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });

async function openPage(page: Page, title: string) {
  await tree(page).getByRole("treeitem", { name: title }).click();
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

/** Links the fake backend was asked to open (it logs them, web mode cannot open anything). */
function openedLinks(page: Page): string[] {
  const opened: string[] = [];
  page.on("console", (message) => {
    const match = /^\[fake\] open_external (.+)$/.exec(message.text());
    if (match?.[1]) opened.push(match[1]);
  });
  return opened;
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

test("links: set with Cmd/Ctrl+K, open only after confirming, never inside the app", async ({
  page,
}) => {
  const opened = openedLinks(page);
  await newPage(page, "Links");
  await editor(page).click();
  await page.keyboard.type("Webseite");
  await editor(page).getByText("Webseite").dblclick();
  // The shortcut belongs to the formatting toolbar, which appears with the selection.
  await expect(page.getByRole("button", { name: /Link erstellen/ })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  const address = page.getByPlaceholder("URL bearbeiten");
  await expect(address).toBeFocused();
  await address.pressSequentially("https://example.org/");
  await address.press("Enter");
  const link = editor(page).locator('a[href="https://example.org/"]');
  await expect(link).toHaveText("Webseite");

  // A plain click only places the cursor.
  await link.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The toolbar button asks first; cancelling opens nothing. (The toolbar is checked before the
  // first dialog: in headless WebKit under load it sometimes stays away after a dialog closed –
  // checklist point 43 looks at that in the real app.)
  const dialog = page.getByRole("dialog", { name: "Link öffnen?" });
  const openButton = page.getByRole("button", { name: "Im Browser öffnen" });
  await expect(async () => {
    await page.mouse.move(0, 0);
    await link.hover();
    await expect(openButton).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await openButton.click();
  await expect(dialog).toContainText("https://example.org/");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toBeHidden();
  expect(opened).toEqual([]);

  // Cmd/Ctrl+click asks the same way; confirming hands the link to the system.
  await link.click({ modifiers: ["ControlOrMeta"] });
  await expect(dialog).toContainText("https://example.org/");
  await dialog.getByRole("button", { name: "Öffnen" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => opened).toEqual(["https://example.org/"]);
  expect(new URL(page.url()).host).toBe("localhost:1420");
});

test("links: typed web addresses become links automatically", async ({ page }) => {
  await newPage(page, "Auto");
  await editor(page).click();
  await page.keyboard.type("siehe https://example.com/pfad weiter");
  await expect(editor(page).locator('a[href="https://example.com/pfad"]')).toHaveText(
    "https://example.com/pfad",
  );
});

test("page link: shows the current title, survives rename and move, opens the page", async ({
  page,
}) => {
  await newPage(page, "Ziel");
  await newPage(page, "Ordner");
  await newPage(page, "Quelle");
  await editor(page).click();
  await page.keyboard.type("Siehe [[Zi");
  const menu = page.getByRole("listbox");
  await expect(menu.getByRole("option", { name: /^Ziel/ })).toBeVisible();
  await page.keyboard.press("Enter");
  const ref = editor(page).locator("[data-page-ref]");
  await expect(ref).toHaveText("Ziel");
  await expect(editor(page).locator(".bn-block-content").first()).not.toContainText("[[");

  // Rename in the tree: the link follows immediately.
  const target = tree(page).getByRole("treeitem", { name: "Ziel", exact: true });
  await target.hover();
  await target.getByRole("button", { name: "Aktionen für „Ziel“" }).click();
  await page.getByRole("menuitem", { name: "Umbenennen" }).click();
  const rename = page.getByRole("textbox", { name: "Neuer Titel" });
  await rename.fill("Neues Ziel");
  await rename.press("Enter");
  await expect(ref).toHaveText("Neues Ziel");

  // Move it into another page (drop on the middle of the row): still the same target.
  await tree(page)
    .getByRole("treeitem", { name: "Neues Ziel", exact: true })
    .dragTo(tree(page).getByRole("treeitem", { name: "Ordner", exact: true }), {
      targetPosition: { x: 40, y: 14 },
    });
  await expect(
    tree(page).getByRole("treeitem", { name: "Neues Ziel", exact: true }),
  ).toHaveAttribute("aria-level", "2");
  await expect(ref).toHaveText("Neues Ziel");

  await ref.click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Neues Ziel");

  // Stored: the link is still there when the source page opens again.
  await openPage(page, "Quelle");
  await expect(editor(page).locator("[data-page-ref]")).toHaveText("Neues Ziel");
});

test("page link: creating a new page from the menu", async ({ page }) => {
  await newPage(page, "Start");
  await editor(page).click();
  await page.keyboard.type("/seitenverweis");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Brandneu");
  await page.getByRole("option", { name: /Neue Seite „Brandneu“ anlegen/ }).click();

  await expect(editor(page).locator("[data-page-ref]")).toHaveText("Brandneu");
  // The new page is a subpage of the current one and does not open by itself.
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Start");
  const start = tree(page).getByRole("treeitem", { name: "Start" });
  await expect(start).toHaveAttribute("aria-expanded", "false");
  await start.getByRole("button", { name: "Aufklappen" }).click();
  await expect(tree(page).getByRole("treeitem", { name: "Brandneu" })).toHaveAttribute(
    "aria-level",
    "2",
  );
});
