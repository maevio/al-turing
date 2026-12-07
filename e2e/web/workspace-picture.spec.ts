import { expect, type Page, test } from "@playwright/test";

// The picture of the workspace (D-136), chosen right from the menu at the top of the sidebar: an emoji
// found by its German or English name, or a picture of one's own, which is cut to a square, made small
// and kept with the workspace. A file that is no picture is refused with a reason.

const switcher = (page: Page) => page.getByRole("button", { name: "Arbeitsbereich wechseln" });
const tile = (page: Page) => switcher(page).locator("span[aria-hidden]").first();

async function openPicture(page: Page) {
  await switcher(page).click();
  await page.getByRole("menuitem", { name: "Bild des Arbeitsbereichs …" }).click();
  const dialog = page.getByRole("dialog", { name: "Bild des Arbeitsbereichs" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** A picture of 400 × 300 pixels, drawn in the page: left half red, right half blue. */
async function landscapePng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 400;
    canvas.height = 300;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("no canvas");
    context.fillStyle = "#d00000";
    context.fillRect(0, 0, 200, 300);
    context.fillStyle = "#0000d0";
    context.fillRect(200, 0, 200, 300);
    return canvas.toDataURL("image/png").split(",")[1] ?? "";
  });
  return Buffer.from(base64, "base64");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
});

test("D-136 an emoji from the menu at the top left becomes the workspace's picture", async ({
  page,
}) => {
  const dialog = await openPicture(page);
  await dialog.getByText("Emoji", { exact: true }).click();
  const sheet = dialog.getByRole("group", { name: "Bild des Arbeitsbereichs" });
  await expect(
    sheet.getByRole("button", { name: "grinsendes Gesicht", exact: true }),
  ).toBeVisible();
  expect(await sheet.getByRole("button").count()).toBeGreaterThan(1500);

  await dialog.getByPlaceholder("Emoji suchen").fill("rakete");
  await sheet.getByRole("button", { name: "Rakete", exact: true }).click();
  await expect(sheet.getByRole("button", { name: "Rakete", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(tile(page)).toHaveText("🚀");
  // English words find it too.
  await dialog.getByPlaceholder("Emoji suchen").fill("rocket");
  await expect(sheet.getByRole("button", { name: "Rakete", exact: true })).toBeVisible();

  await dialog.getByPlaceholder("Emoji suchen").fill("");
  await sheet.getByRole("button", { name: "Anfangsbuchstabe des Namens" }).click();
  await expect(tile(page)).toHaveAttribute("data-initial", /./);
});

test("D-136 a picture of one's own is cut to a square, made small and shown in the tile", async ({
  page,
}) => {
  const dialog = await openPicture(page);
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Eigenes Bild …" }).click();
  await (await chooser).setFiles({
    name: "urlaub.png",
    mimeType: "image/png",
    buffer: await landscapePng(page),
  });

  const image = tile(page).locator("img");
  await expect(image).toBeVisible();
  // The square from the middle: 300 × 300 of the 400 × 300, made at most 256 pixels wide.
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(256);
  expect(await image.evaluate((element: HTMLImageElement) => element.naturalHeight)).toBe(256);
  const sheet = dialog.getByRole("group", { name: "Bild des Arbeitsbereichs" });
  await expect(sheet.getByRole("button", { name: "Eigenes Bild", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // Something that is no picture is refused, and the picture stays.
  const second = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Eigenes Bild …" }).click();
  await (await second).setFiles({
    name: "notiz.png",
    mimeType: "image/png",
    buffer: Buffer.from("kein Bild"),
  });
  await expect(dialog.getByRole("alert")).toHaveText(
    "Diese Datei lässt sich nicht als Bild lesen.",
  );
  await expect(image).toBeVisible();
});
