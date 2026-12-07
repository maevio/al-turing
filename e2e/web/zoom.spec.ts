import { expect, type Page, test } from "@playwright/test";

// Size of the window's content (D-134, SET-03): steps in the settings, Cmd/Ctrl + / − / 0 and the
// command palette. In web mode the keys change the setting only and the page keeps its size; what
// is checked here is the setting the desktop app hands to its webview.

const settings = (page: Page) => page.getByRole("dialog", { name: "Einstellungen" });
const size = (page: Page) =>
  settings(page)
    .getByRole("group", { name: "Größe der Oberfläche" })
    .getByText(/^\d+ %$/);

async function openAppearance(page: Page) {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  await settings(page).getByRole("tab", { name: "Darstellung" }).click();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("D-134 the size of the interface goes in steps and stays", async ({ page }) => {
  await openAppearance(page);
  await expect(size(page)).toHaveText("100 %");
  const reset = settings(page).getByRole("button", { name: "Zurücksetzen" });
  await expect(reset).toBeDisabled();

  await settings(page).getByRole("button", { name: "Größer" }).click();
  await expect(size(page)).toHaveText("110 %");
  await page.keyboard.press("ControlOrMeta+Equal");
  await expect(size(page)).toHaveText("125 %");
  await page.keyboard.press("ControlOrMeta+Minus");
  await page.keyboard.press("ControlOrMeta+Minus");
  await page.keyboard.press("ControlOrMeta+Minus");
  await expect(size(page)).toHaveText("90 %");
  await page.keyboard.press("ControlOrMeta+Minus");
  await page.keyboard.press("ControlOrMeta+Minus");
  await expect(size(page)).toHaveText("80 %");
  await expect(settings(page).getByRole("button", { name: "Kleiner" })).toBeDisabled();

  await page.reload();
  await openAppearance(page);
  await expect(size(page)).toHaveText("80 %");
  await page.keyboard.press("ControlOrMeta+Digit0");
  await expect(size(page)).toHaveText("100 %");
  await expect(settings(page).getByRole("button", { name: "Zurücksetzen" })).toBeDisabled();
});

test("D-134 the command palette changes the size too", async ({ page }) => {
  await page.keyboard.press("ControlOrMeta+k");
  const palette = page.getByRole("dialog", { name: "Befehle und Seiten" });
  await palette.getByRole("combobox").fill("Oberfläche vergrößern");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await openAppearance(page);
  await expect(size(page)).toHaveText("110 %");
});
