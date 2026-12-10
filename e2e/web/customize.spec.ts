import { expect, type Page, test } from "@playwright/test";

// Customize (D-129, D-134): the accent color and the translucent frame under "Appearance", the workspace's
// symbol under "Workspace".

const accentVar = (page: Page) =>
  page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue("--bw-accent").trim().toLowerCase(),
  );

async function openSettingsAt(page: Page, category: "Darstellung" | "Arbeitsbereich") {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: category }).click();
  return settings;
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
});

test("D-129 changes the accent color and keeps it on this device", async ({ page }) => {
  await page.goto("/");
  await expect.poll(() => accentVar(page)).toBe("#2145c4");
  const settings = await openSettingsAt(page, "Darstellung");
  const accents = settings.getByRole("group", { name: "Akzentfarbe" });
  await expect(accents.getByRole("button")).toHaveCount(16);

  await accents.getByRole("button", { name: "Petrol" }).click();
  await expect(accents.getByRole("button", { name: "Petrol" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect.poll(() => accentVar(page)).toBe("#005d57");

  // A custom color is tuned so text stays readable: same hue, a brightness of its own.
  const custom = settings.getByLabel("Eigene Farbe");
  await custom.fill("#ffd400");
  await custom.press("Tab");
  await expect.poll(() => accentVar(page)).not.toBe("#005d57");
  expect(await page.evaluate(() => localStorage.getItem("ui.accent"))).toBe("#ffd400");
  expect(await accentVar(page)).not.toBe("#ffd400");

  await page.reload();
  await expect.poll(() => accentVar(page)).not.toBe("#2145c4");
  expect(await page.evaluate(() => localStorage.getItem("ui.accent"))).toBe("#ffd400");
});

test("D-129 gives the workspace a symbol and a tile color", async ({ page }) => {
  await page.goto("/");
  const switcher = page.getByRole("button", { name: "Arbeitsbereich wechseln" });
  // Without a picture the logo of the app (D-141): an image, so only the chevron is drawn as a symbol.
  await expect(switcher.locator("img[data-brand-logo]")).toBeVisible();
  await expect(switcher.locator("svg")).toHaveCount(1);

  const settings = await openSettingsAt(page, "Arbeitsbereich");
  const symbols = settings.getByRole("group", { name: "Bild des Arbeitsbereichs" });
  await expect(symbols.getByRole("button", { name: "Logo von al:turing" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    symbols.getByRole("button", { name: "Anfangsbuchstabe des Namens" }),
  ).toHaveAttribute("aria-pressed", "false");
  expect(await symbols.getByRole("button").count()).toBeGreaterThan(120);
  // The logo has colors of its own: the tile color waits for a letter, symbol or emoji.
  const colors = settings.getByRole("group", { name: "Farbe der Kachel" });
  await expect(colors.getByRole("button", { name: "Koralle" })).toBeDisabled();

  await settings.getByPlaceholder("Symbol suchen").fill("rake");
  await expect(symbols.getByRole("button")).toHaveCount(1);
  await symbols.getByRole("button", { name: "Rakete" }).click();
  await expect(symbols.getByRole("button", { name: "Rakete" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(switcher.locator("svg")).toHaveCount(2);

  await settings.getByPlaceholder("Symbol suchen").fill("nichts dergleichen");
  await expect(settings.getByText("Kein Symbol gefunden.")).toBeVisible();

  await colors.getByRole("button", { name: "Koralle" }).click();
  await expect(colors.getByRole("button", { name: "Koralle" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const tile = switcher.locator("span[aria-hidden]").first();
  await expect(tile).toHaveCSS("background-color", "rgb(145, 52, 0)");
});

test("D-129 lets the desktop show through the sidebar on macOS", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" }),
  );
  await page.goto("/");
  const html = page.locator("html");
  await expect(html).not.toHaveAttribute("data-translucent");

  const settings = await openSettingsAt(page, "Darstellung");
  const slider = settings.getByRole("slider");
  await slider.focus();
  await page.keyboard.press("End");
  await expect(slider).toHaveAttribute("aria-valuenow", "100");
  await expect(html).toHaveAttribute("data-translucent", "");
  await expect(html).toHaveCSS("--bw-frame-cover", "25%");

  await page.keyboard.press("Home");
  await expect(html).not.toHaveAttribute("data-translucent");
});

test("D-146 Windows draws its own scroll bars; elsewhere the app's thin ones show", async ({
  page,
}) => {
  const scrollbars = () =>
    page.evaluate(() => getComputedStyle(document.body).getPropertyValue("scrollbar-width"));
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-platform", "windows");
  expect(await scrollbars()).toBe("thin");

  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Win32" }),
  );
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-platform", "windows");
  // Left alone, so the webview keeps the system's overlay scroll bars.
  expect(await scrollbars()).toBe("auto");
});

test("D-129 keeps the frame opaque where the system cannot show through", async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "platform", { get: () => "Win32" }),
  );
  await page.addInitScript(() => localStorage.setItem("ui.translucency", "80"));
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-translucent");
  const settings = await openSettingsAt(page, "Darstellung");
  await expect(settings.getByRole("slider")).toHaveCount(0);
  await expect(
    settings.getByText("Transparenz gibt es nur unter macOS.", { exact: false }),
  ).toBeVisible();
});
