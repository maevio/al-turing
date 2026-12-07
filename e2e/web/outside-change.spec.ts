import { expect, type Page, test } from "@playwright/test";

// Changes by other programs (BH-SAVE-09). Detecting them and merging the database is the core's
// job (crates/notiz-core/tests/outside_change.rs, with a real second process); here the fake
// backend plays the other program and the UI's reaction is checked.

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const notice = (page: Page) => page.getByRole("alert", { name: "Datenbestand von außen geändert" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = page.getByRole("textbox", { name: "Neuer Titel" });
  await title.fill("Notiz");
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("Eigener Text");
  await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
});

test("BH-SAVE-09 what another program wrote appears in the open page, nothing is lost", async ({
  page,
}) => {
  await page.evaluate(() => window.notizFake?.outsideWrite("Notiz", "Von außen geschrieben"));
  await expect(notice(page)).toContainText(
    "Ein anderes Programm hat in den Datenbestand geschrieben",
  );
  await expect(editor(page)).toContainText("Eigener Text");
  await expect(editor(page)).toContainText("Von außen geschrieben");

  // Writing goes on as before.
  await editor(page).getByText("Eigener Text").click();
  await page.keyboard.type(" und mehr");
  await expect(editor(page)).toContainText("und mehr");
  await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
  await notice(page).getByRole("button", { name: "Verstanden" }).click();
  await expect(notice(page)).toBeHidden();
});

test("BH-SAVE-09 after a replaced file the notice names where the own state is kept", async ({
  page,
}) => {
  await page.evaluate(() =>
    dispatchEvent(
      new CustomEvent("fake:outside-change", {
        detail: {
          kind: "replaced",
          ownCopy: "/fake/recovered/2026-10-28_10-00-00-000-own-state.sqlite",
          message: null,
        },
      }),
    ),
  );
  await expect(notice(page)).toContainText("Beide Stände sind zusammengeführt");
  await expect(notice(page)).toContainText("own-state.sqlite");
  await expect(notice(page)).toContainText("Sync-Ordner");
  await expect(editor(page)).toContainText("Eigener Text");
});
