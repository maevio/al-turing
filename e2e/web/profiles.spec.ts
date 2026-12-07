import { expect, type Page, test } from "@playwright/test";

// Profiles (D-136): the people who use the app on this device, each with a name, a picture and
// workspaces of their own, from the menu at the top of the sidebar and in the settings. Opening the
// other workspace is the core's job (crates/notiz-core, src-tauri); here the fake backend reports the
// change in the console and keeps the profiles across the reload that follows it.

const switcher = (page: Page) => page.getByRole("button", { name: "Arbeitsbereich wechseln" });
const greeting = (page: Page) =>
  page.getByRole("region", { name: "Startseite" }).getByRole("heading", { level: 1 });

function profileChanged(page: Page) {
  return page.waitForEvent("console", (message) =>
    message.text().includes("[fake] switch_profile"),
  );
}

/** A picture of 300 × 200 pixels, drawn in the page. */
async function landscapePng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 300;
    canvas.height = 200;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#008040";
    context.fillRect(0, 0, 300, 200);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  return Buffer.from(base64, "base64");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("D-136 the first profile gets a name, an emoji and a color; the start page greets with the name", async ({
  page,
}) => {
  await expect(greeting(page)).toHaveText(/^Gut(en|e) (Morgen|Tag|Abend|Nacht)$/);
  await switcher(page).click();
  await expect(page.getByRole("menuitem", { name: "Mein Profil" })).toBeDisabled();
  await page.getByRole("menuitem", { name: "Profil bearbeiten …" }).click();

  const dialog = page.getByRole("dialog", { name: "Profil bearbeiten" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Alex");
  await dialog
    .getByRole("group", { name: "Farbe" })
    .getByRole("button", { name: "Petrol" })
    .click();
  await dialog.getByText("Emoji", { exact: true }).click();
  await dialog.getByPlaceholder("Emoji suchen").fill("fuchs");
  const fox = dialog
    .getByRole("group", { name: "Profilbild" })
    .getByRole("button", { name: "Fuchs", exact: true });
  await fox.click();
  await expect(fox).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toBeHidden();

  await expect(greeting(page)).toHaveText(/^Gut(en|e) (Morgen|Tag|Abend|Nacht), Alex$/);
  await switcher(page).click();
  const item = page.getByRole("menuitem", { name: "Alex" });
  await expect(item).toBeDisabled();
  await expect(item.locator("span[data-round]")).toHaveText("🦊");

  // A picture of one's own is kept in the profile, made small.
  await page.getByRole("menuitem", { name: "Profil bearbeiten …" }).click();
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Eigenes Bild …" }).click();
  await (await chooser).setFiles({
    name: "portrait.png",
    mimeType: "image/png",
    buffer: await landscapePng(page),
  });
  const preview = dialog.locator("span[data-round] img");
  await expect(preview).toHaveAttribute("src", /^data:image\/jpeg;base64,/);
  await expect
    .poll(() => preview.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(200);
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await expect(dialog).toBeHidden();
  await switcher(page).click();
  await expect(page.getByRole("menuitem", { name: "Alex" }).locator("img")).toBeVisible();
});

test("D-136 a new profile starts on its own; switching back and removing it keep the first one", async ({
  page,
}) => {
  await switcher(page).click();
  await page.getByRole("menuitem", { name: "Neues Profil …" }).click();
  const dialog = page.getByRole("dialog", { name: "Neues Profil" });
  const create = dialog.getByRole("button", { name: "Anlegen und wechseln" });
  await expect(create).toBeDisabled();
  await dialog.getByRole("textbox", { name: "Name" }).fill("Gast");
  const created = profileChanged(page);
  await create.click();
  await created;

  // The app reloads into the new profile.
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await expect(greeting(page)).toHaveText(/, Gast$/);
  await switcher(page).click();
  await expect(page.getByRole("menuitem", { name: "Gast" })).toBeDisabled();
  const back = profileChanged(page);
  await page.getByRole("menuitem", { name: "Mein Profil" }).click();
  await back;
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await expect(greeting(page)).toHaveText(/^Gut(en|e) (Morgen|Tag|Abend|Nacht)$/);

  // In the settings: the active profile cannot be removed, another one only after asking.
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: "Profile" }).click();
  const list = settings.getByRole("list", { name: "Profile" });
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await expect(list.getByRole("button", { name: "„Mein Profil“ entfernen" })).toHaveCount(0);
  await list.getByRole("button", { name: "„Gast“ entfernen" }).click();
  const ask = page.getByRole("dialog", { name: "Profil entfernen" });
  await expect(ask).toContainText("Seine Arbeitsbereiche bleiben erhalten");
  await ask.getByRole("button", { name: "Abbrechen" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  await list.getByRole("button", { name: "„Gast“ entfernen" }).click();
  await ask.getByRole("button", { name: "Profil entfernen" }).click();
  await expect(ask).toBeHidden();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  await expect(list).toContainText("Mein Profil");
  await expect(list).toContainText("Aktiv");
});
