import { expect, type Page, test } from "@playwright/test";

// First start and several workspaces (M5-5, NAV-25). Opening another database is the core's job
// (crates/notiz-core/tests); here the fake backend reports the switch in the console.

const welcome = (page: Page) => page.getByRole("region", { name: "Willkommen bei al:turing" });
const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });

function switchLogged(page: Page, path: string) {
  return page.waitForEvent("console", (message) =>
    message.text().includes(`[fake] switch_workspace ${path}`),
  );
}

test.describe("first start", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("ui.language", "de");
      localStorage.setItem("fake.firstStart", "1");
    });
    await page.goto("/");
  });

  test("the welcome explains where notes live and starts with a first page", async ({ page }) => {
    await expect(welcome(page)).toBeVisible();
    await expect(welcome(page)).toContainText("Speicherort: /fake/Application Support");
    await welcome(page).getByRole("button", { name: "Erste Seite anlegen" }).click();
    await expect(tree(page).getByRole("treeitem", { name: "Erste Seite" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Erste Seite");
    await expect(welcome(page)).toBeHidden();

    // Done for good: even with the only page in the trash it does not come back.
    await tree(page).getByRole("treeitem", { name: "Erste Seite" }).hover();
    await page.getByRole("button", { name: "Aktionen für „Erste Seite“" }).click();
    await page.getByRole("menuitem", { name: "In den Papierkorb" }).click();
    await expect(page.getByText("Wähle links eine Seite aus")).toBeVisible();
    await expect(welcome(page)).toBeHidden();
  });

  test("“Later” leaves the usual empty view", async ({ page }) => {
    await welcome(page).getByRole("button", { name: "Später" }).click();
    await expect(welcome(page)).toBeHidden();
    await expect(page.getByText("Wähle links eine Seite aus")).toBeVisible();
  });
});

test.describe("workspaces", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("ui.language", "de");
      localStorage.removeItem("fake.firstStart");
      localStorage.setItem(
        "fake.workspaces",
        JSON.stringify([
          { path: "/fake/Beruf", name: "Beruf", current: false, available: true },
          { path: "/Volumes/Stick/Archiv", name: "Archiv", current: false, available: false },
        ]),
      );
    });
    await page.goto("/");
    await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  });

  test("NAV-25 the menu lists workspaces and switches to another one", async ({ page }) => {
    const switcher = page.getByRole("button", { name: "Arbeitsbereich wechseln" });
    await expect(switcher).toContainText("Mein Arbeitsbereich");
    await switcher.click();
    await expect(page.getByRole("menuitem", { name: "Mein Arbeitsbereich" })).toBeDisabled();
    await expect(page.getByRole("menuitem", { name: "Archiv (nicht erreichbar)" })).toBeDisabled();
    const switched = switchLogged(page, "/fake/Beruf");
    await page.getByRole("menuitem", { name: "Beruf" }).click();
    await switched;
  });

  test("NAV-25 a new workspace gets a name, then a place", async ({ page }) => {
    await page.getByRole("button", { name: "Arbeitsbereich wechseln" }).click();
    await page.getByRole("menuitem", { name: "Neuer Arbeitsbereich …" }).click();
    const dialog = page.getByRole("dialog", { name: "Neuer Arbeitsbereich" });
    await expect(dialog.getByRole("button", { name: "Ort wählen …" })).toBeDisabled();
    await dialog.getByRole("textbox", { name: "Name" }).fill("Privat");
    const switched = switchLogged(page, "/fake/Privat");
    await dialog.getByRole("button", { name: "Ort wählen …" }).click();
    await switched;
  });
});
