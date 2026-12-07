import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

test.describe("layout", () => {
  test("shows sidebar, content and status bar in German by default", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
    await page.goto("/");
    await expect(page.getByRole("navigation", { name: "Seitenleiste" })).toBeVisible();
    // With no page open, the start page greets (M18-3).
    await expect(
      page.getByRole("heading", { level: 1, name: /^Gut(en|e) (Morgen|Tag|Abend|Nacht)$/ }),
    ).toBeVisible();
    // The save status in the status bar (notices have a status region of their own above it).
    await expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
      "Alle Änderungen gespeichert",
    );
  });

  test("talks to the (fake) backend over IPC", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
    await page.goto("/");
    await page.getByRole("button", { name: /^Version .*, Angaben anzeigen$/ }).click();
    // The row of the core appears only once the backend has answered app_info.
    await expect(page.getByRole("term").last()).toHaveText("Kern");
    await expect(page.getByRole("definition").last()).toHaveText(version);
  });

  test("switches to English and remembers the choice", async ({ page }) => {
    await page.addInitScript(() => {
      if (!sessionStorage.getItem("seeded")) {
        localStorage.setItem("ui.language", "de");
        sessionStorage.setItem("seeded", "1");
      }
    });
    await page.goto("/");
    // The language is a setting; the command palette switches it without a detour. The start page
    // first, so the shortcut meets a window that listens.
    await expect(
      page.getByRole("heading", { level: 1, name: /^Gut(en|e) (Morgen|Tag|Abend|Nacht)$/ }),
    ).toBeVisible();
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Befehle und Seiten" })).toBeVisible();
    await page.keyboard.type("Sprache");
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening|night)$/ }),
    ).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");

    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: /^Good (morning|afternoon|evening|night)$/ }),
    ).toBeVisible();
  });
});
