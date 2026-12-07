import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";

// Light and dark design and the version in the status bar (D-114).

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };
const scheme = (page: Page) => page.locator("html").getAttribute("data-mantine-color-scheme");

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
});

test("D-114 switches between light and dark and keeps the choice", async ({ page }) => {
  await page.goto("/");
  const bar = page.getByRole("contentinfo");
  await expect.poll(() => scheme(page)).toBe("light");

  await bar.getByRole("button", { name: "Dunkles Design einschalten" }).click();
  await expect.poll(() => scheme(page)).toBe("dark");
  await expect(bar.getByRole("button", { name: "Helles Design einschalten" })).toBeVisible();

  // The choice holds over a restart and is applied before the app's code has run.
  await page.reload();
  await expect.poll(() => scheme(page)).toBe("dark");

  // The shortcut works while typing too.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Suchen", exact: true })
    .focus();
  await page.keyboard.press("ControlOrMeta+Shift+l");
  await expect.poll(() => scheme(page)).toBe("light");
});

test("D-114 hands the design back to the system in the settings", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("contentinfo")
    .getByRole("button", { name: "Dunkles Design einschalten" })
    .click();
  await expect.poll(() => scheme(page)).toBe("dark");

  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: "Darstellung" }).click();
  await settings.getByText("Wie das System").click();
  await expect.poll(() => scheme(page)).toBe("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => scheme(page)).toBe("dark");

  await settings.getByRole("tab", { name: "Sprache und Region" }).click();
  await settings.getByText("English", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
});

test("D-114 shows the version in the middle and names the build exactly", async ({ page }) => {
  await page.goto("/");
  const badge = page.getByRole("button", { name: `Version ${version}, Angaben anzeigen` });
  await expect(badge).toHaveText(`al:turing${version}Dev`);
  await badge.click();
  const details = page.getByRole("definition");
  await expect(page.getByRole("term")).toHaveText([
    "Version",
    "Ausgabe",
    "Erstellt am",
    "System",
    "Kern",
  ]);
  await expect(details.first()).toHaveText(version);
  await expect(details.nth(1)).toHaveText("Entwicklung");
  // The core of the same build answers over IPC with the same number.
  await expect(details.last()).toHaveText(version);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("term").first()).toBeHidden();
});
