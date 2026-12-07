import { expect, type Page, test } from "@playwright/test";

// Deep links (NAV-23, D-107, BH-FOC-09): "Link kopieren" for a page, a record and a paragraph; a
// link from outside opens the page or the paragraph, only opens, and says what cannot be opened.
// Registering the scheme with the system and handing links to the running app are the shell's
// (src-tauri/src/commands/links.rs); here links "arrive" through the fake backend.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const paragraph = (page: Page, text: string) =>
  editor(page).locator(".bn-block-content", { hasText: text });
const notice = (page: Page) => page.getByRole("status", { name: "Hinweis" });

const LINK =
  /^alturing:\/\/open\?workspace=fake-workspace&page=[0-9a-f-]{36}(&block=[0-9a-f-]{36})?$/;

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(openTitle(page)).toHaveValue(title);
}

/** The text last put into the clipboard (captured in the page, see beforeEach). */
function copied(page: Page) {
  return page.evaluate(() => (window as unknown as { copiedText?: string }).copiedText ?? "");
}

/** A link "arrives" from outside, as the shell hands it over. */
async function arrive(page: Page, url: string) {
  await page.evaluate((link) => {
    localStorage.setItem("fake.deepLinks", JSON.stringify([link]));
    window.dispatchEvent(new Event("fake:deep-link"));
  }, url);
}

async function openHandleMenu(page: Page, text: string) {
  const menu = page.getByRole("menu");
  await expect(async () => {
    const box = await paragraph(page, text).first().boundingBox();
    if (!box) throw new Error(`block "${text}" not visible`);
    await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 5 });
    if ((await menu.count()) === 0) {
      await page.getByRole("button", { name: "Blockmenü öffnen" }).click({ timeout: 2000 });
    }
    await expect(menu.first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return menu.first();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("fake.workspaces");
    // The clipboard cannot be read back in every browser; the text is kept here instead.
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: (text: string) => {
          (window as unknown as { copiedText?: string }).copiedText = text;
          return Promise.resolve();
        },
      },
    });
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("links to a page and a paragraph are copied and open the page at the paragraph", async ({
  page,
}) => {
  await newPage(page, "Ziel");
  await editor(page).click();
  await page.keyboard.type("Erster Absatz");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Zweiter Absatz");
  await expect(paragraph(page, "Zweiter Absatz")).toBeVisible();

  // The page: from its menu in the tree.
  await tree(page).getByRole("treeitem", { name: "Ziel" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Ziel“" }).click();
  await page.getByRole("menuitem", { name: "Link kopieren" }).click();
  await expect(notice(page)).toHaveText(/Link kopiert/);
  const pageLink = await copied(page);
  expect(pageLink).toMatch(LINK);
  expect(pageLink).not.toContain("block=");

  // The paragraph: from its block menu.
  const menu = await openHandleMenu(page, "Zweiter Absatz");
  await menu.getByRole("menuitem", { name: "Link zum Absatz kopieren" }).click();
  await expect(notice(page)).toHaveText("Link zum Absatz kopiert.");
  const blockLink = await copied(page);
  expect(blockLink).toMatch(LINK);
  expect(blockLink).toContain("block=");

  // From elsewhere in the app the link opens the page, the cursor in the paragraph.
  await page.getByRole("button", { name: "Startseite" }).click();
  await expect(openTitle(page)).toHaveCount(0);
  await arrive(page, blockLink);
  await expect(openTitle(page)).toHaveValue("Ziel");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.getSelection()?.anchorNode?.parentElement?.closest(".bn-block-content")
            ?.textContent,
      ),
    )
    .toBe("Zweiter Absatz");

  await page.getByRole("button", { name: "Startseite" }).click();
  await arrive(page, pageLink);
  await expect(openTitle(page)).toHaveValue("Ziel");
});

test("what a link cannot open is said, and nothing changes", async ({ page }) => {
  await newPage(page, "Ziel");
  await tree(page).getByRole("treeitem", { name: "Ziel" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Ziel“" }).click();
  await page.getByRole("menuitem", { name: "Link kopieren" }).click();
  const link = await copied(page);

  // A paragraph that is gone: the page opens with a notice (BH-FOC-09).
  await page.getByRole("button", { name: "Startseite" }).click();
  await arrive(page, `${link}&block=00000000-0000-4000-8000-000000000000`);
  await expect(openTitle(page)).toHaveValue("Ziel");
  await expect(notice(page)).toContainText("Der Absatz dieses Links ist nicht mehr da.");

  await arrive(page, "alturing://loeschen?workspace=fake-workspace&page=x");
  await expect(notice(page)).toHaveText("Dieser Link ist kein gültiger Link von al:turing.");
  await arrive(page, link.replace("fake-workspace", "unbekannter-arbeitsbereich"));
  await expect(notice(page)).toHaveText(
    "Der Arbeitsbereich dieses Links ist auf diesem Rechner nicht bekannt.",
  );
  await arrive(page, link.replace(/page=[0-9a-f-]+/, "page=00000000-0000-4000-8000-000000000001"));
  await expect(notice(page)).toHaveText("Die Seite dieses Links gibt es nicht mehr.");

  // A page in the trash stays there.
  await tree(page).getByRole("treeitem", { name: "Ziel" }).hover();
  await page.getByRole("button", { name: "Aktionen für „Ziel“" }).click();
  await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
  await expect(tree(page).getByRole("treeitem", { name: "Ziel" })).toHaveCount(0);
  await arrive(page, link);
  await expect(notice(page)).toHaveText("Die Seite dieses Links liegt im Papierkorb.");
  await expect(page.getByRole("button", { name: "Papierkorb (1)" })).toBeVisible();
});

test("a link into another workspace asks before switching", async ({ page }) => {
  await page.evaluate(() =>
    localStorage.setItem(
      "fake.workspaces",
      JSON.stringify([
        { id: "arbeit-id", path: "/fake/Arbeit", name: "Arbeit", current: false, available: true },
      ]),
    ),
  );
  const link = "alturing://open?workspace=arbeit-id&page=00000000-0000-4000-8000-000000000002";
  await arrive(page, link);
  const dialog = page.getByRole("dialog", { name: "Anderer Arbeitsbereich" });
  await expect(dialog).toContainText("Der Link gehört zum Arbeitsbereich „Arbeit“.");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await expect(dialog).toHaveCount(0);

  await arrive(page, link);
  const switched = page.waitForEvent("console", (message) =>
    message.text().includes("[fake] switch_workspace /fake/Arbeit"),
  );
  await dialog.getByRole("button", { name: "Wechseln" }).click();
  await switched;
});
