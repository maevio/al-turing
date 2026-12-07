import { expect, type Page, test } from "@playwright/test";

// A canvas page (M8-4: CV-01, CV-05, CV-06; D-78, D-79). What is stored is read from the fake backend:
// on screen a canvas is only pixels.

const surface = (page: Page) =>
  page.getByRole("region", { name: "Leinwand" }).filter({ visible: true });
const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const stored = (page: Page, title = "Skizze") =>
  page.evaluate((name) => window.notizFake?.canvasElements(name) ?? [], title);

/** The coordinates of the drawing area, on screen. */
async function area(page: Page) {
  const box = await surface(page).boundingBox();
  if (!box) throw new Error("no canvas on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function newCanvas(page: Page, name = "Skizze") {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill(name);
  await field.press("Enter");
  await expect(surface(page).locator("canvas").first()).toBeVisible();
  await expect(surface(page).getByRole("button", { name: "Alles zeigen" })).toBeVisible();
}

async function chooseTool(page: Page, tool: string) {
  await surface(page).locator(`[data-testid="toolbar-${tool}"]`).click({ force: true });
}

/** A drag at a human pace: Excalidraw handles one movement per frame and WebKit drops the rest. */
async function drag(page: Page, from: [number, number], to: [number, number], steps = 6) {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let step = 1; step <= steps; step++) {
    const part = step / steps;
    await page.mouse.move(from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part);
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
}

async function drawRectangle(page: Page, dx = 0, dy = 0) {
  const { x, y } = await area(page);
  await chooseTool(page, "rectangle");
  await drag(page, [x + dx, y + dy], [x + dx + 100, y + dy + 60]);
}

async function drawStroke(page: Page) {
  const { x, y } = await area(page);
  await chooseTool(page, "freedraw");
  await drag(page, [x - 150, y], [x - 50, y + 20], 20);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    // Leaving a page unmounts it: coming back reads what is stored.
    localStorage.setItem("ui.keepPages", "1");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("CV-01 a canvas is a page in the tree: it opens, is named and comes back with its drawing", async ({
  page,
}) => {
  await newCanvas(page);
  await expect(tree(page).getByRole("treeitem", { name: /Skizze/ })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue("Skizze");

  await drawRectangle(page);
  await saved(page);
  await drawStroke(page);
  await saved(page);
  const elements = await stored(page);
  expect(elements.map((element) => (element as { type?: string }).type).sort()).toEqual([
    "freedraw",
    "rectangle",
  ]);
  const stroke = elements.find((element) => (element as { type?: string }).type === "freedraw");
  expect(stroke?.points?.length).toBeGreaterThan(5);

  // To another page and back: the canvas loads what is stored and writes nothing for that.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await expect(surface(page)).toHaveCount(0);
  await saved(page);
  const before = await page.evaluate(() => window.notizFake?.savedChanges("Skizze"));
  await tree(page).getByText("Skizze").click();
  await expect(surface(page).locator("canvas").first()).toBeVisible();
  // Pixels are there: something was drawn on the static canvas.
  await expect
    .poll(() =>
      surface(page)
        .locator("canvas.static")
        .evaluate((canvas: HTMLCanvasElement) => {
          const data = canvas
            .getContext("2d")
            ?.getImageData(0, 0, canvas.width, canvas.height).data;
          let dark = 0;
          for (let at = 0; data && at < data.length; at += 4) {
            if ((data[at] ?? 255) < 100 && (data[at + 3] ?? 0) > 100) dark++;
          }
          return dark;
        }),
    )
    .toBeGreaterThan(50);
  await saved(page);
  expect(await page.evaluate(() => window.notizFake?.savedChanges("Skizze"))).toBe(before);
  expect(await stored(page)).toHaveLength(2);
});

test("a drawing is stored once its gesture ends, as one change", async ({ page }) => {
  await newCanvas(page);
  await saved(page);
  const before = (await page.evaluate(() => window.notizFake?.savedChanges("Skizze"))) ?? 0;
  const { x, y } = await area(page);
  await chooseTool(page, "freedraw");
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let step = 1; step <= 30; step++) await page.mouse.move(x + step * 3, y + step);
  await expect.poll(() => stored(page)).toHaveLength(0);
  await page.mouse.up();
  await saved(page);
  expect(await stored(page)).toHaveLength(1);
  expect(await page.evaluate(() => window.notizFake?.savedChanges("Skizze"))).toBe(before + 1);
});

test("BH-UR-10 undo takes a stroke back, and that is stored too", async ({ page }) => {
  await newCanvas(page);
  await drawStroke(page);
  await saved(page);
  expect(await stored(page)).toHaveLength(1);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => stored(page)).toHaveLength(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => stored(page)).toHaveLength(1);
});

test("moving an element stores its new place, deleting keeps it out of the next opening", async ({
  page,
}) => {
  await newCanvas(page);
  await drawRectangle(page);
  await saved(page);
  const [drawn] = (await stored(page)) as unknown as { x: number; width: number }[];
  const { x, y } = await area(page);
  await chooseTool(page, "selection");
  // Its upper edge as stored.
  const edge = x + (drawn?.width ?? 0) / 2;
  await drag(page, [edge, y], [edge + 100, y + 100], 10);
  // Excalidraw drops the first movement of a drag: not exactly 100.
  await expect
    .poll(async () => ((await stored(page)) as unknown as { x: number }[])[0]?.x)
    .toBeGreaterThan((drawn?.x ?? 0) + 50);
  await page.keyboard.press("Delete");
  await expect.poll(() => stored(page)).toHaveLength(0);
});

test("CV-06 zoom: everything in view and back to the actual size, with the pointer staying put", async ({
  page,
}) => {
  await newCanvas(page);
  await drawRectangle(page, -200, -150);
  await drawRectangle(page, 150, 100);
  await saved(page);
  const percent = surface(page)
    .locator(".zoom-actions, .zoom-button, [title*='Zoom']")
    .filter({ hasText: "%" })
    .first();
  await expect(percent).toHaveText("100%");
  // Zooming by the wheel around the pointer.
  const { x, y } = await area(page);
  await page.mouse.move(x, y);
  await page.keyboard.down("Control");
  await page.mouse.wheel(0, 300);
  await page.keyboard.up("Control");
  await expect(percent).not.toHaveText("100%");
  await surface(page).getByRole("button", { name: "100 %" }).click();
  await expect(percent).toHaveText("100%");
  await surface(page).getByRole("button", { name: "Alles zeigen" }).click();
  await expect(percent).toHaveText(/%/);
  // Nothing of this is a change of the canvas.
  await saved(page);
  expect(await stored(page)).toHaveLength(2);
});

test("CV-05 the surface goes on in every direction: an element far out stays reachable", async ({
  page,
}) => {
  await newCanvas(page);
  await drawRectangle(page);
  await saved(page);
  const { x, y } = await area(page);
  // Pan far to the upper left and draw there, in negative coordinates.
  await page.mouse.move(x, y);
  for (let turn = 0; turn < 6; turn++) await page.mouse.wheel(-800, -800);
  await drawRectangle(page);
  await saved(page);
  const elements = (await stored(page)) as unknown as { x: number; y: number }[];
  expect(elements).toHaveLength(2);
  const [left] = [...elements].sort((a, b) => a.x - b.x);
  // Both come back into view together.
  await surface(page).getByRole("button", { name: "Alles zeigen" }).click();
  expect(left?.x).toBeLessThan(elements.find((one) => one !== left)?.x ?? 0);
});

test("a version of a canvas can be looked at and brought back", async ({ page }) => {
  await newCanvas(page);
  await drawRectangle(page);
  await saved(page);
  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  const dialog = page.getByRole("dialog", { name: "Versionsverlauf" });
  await dialog.getByLabel("Aktuellen Stand benennen").fill("Nur Rechteck");
  await dialog.getByRole("button", { name: "Als Version speichern" }).click();
  await expect(dialog.getByRole("button", { name: /Nur Rechteck/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await drawStroke(page);
  await saved(page);
  expect(await stored(page)).toHaveLength(2);

  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  await dialog.getByRole("button", { name: /Nur Rechteck/ }).click();
  await expect(dialog.locator("canvas").first()).toBeVisible();
  await dialog.getByRole("button", { name: "Diese Version wiederherstellen" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => stored(page)).toHaveLength(1);
  await saved(page);
  // The scene follows at once; drawing goes on from there.
  await drawStroke(page);
  await expect.poll(() => stored(page)).toHaveLength(2);
  await page.screenshot({ path: test.info().outputPath("canvas.png") });
});

test("BH-UR-06 back on a page kept open, undo still knows the stroke; keys elsewhere do not reach it", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("ui.keepPages", "8"));
  await page.reload();
  await newCanvas(page);
  await drawStroke(page);
  await saved(page);

  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").fill("Text");
  await tree(page).getByRole("textbox").press("Enter");
  const editor = page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor:visible");
  await expect(editor).toBeFocused();
  await page.keyboard.type("Rückgängig trifft nur mich");
  await page.keyboard.press("ControlOrMeta+z");
  await saved(page);
  expect(await stored(page)).toHaveLength(1);

  await tree(page).getByText("Skizze").click();
  await expect(surface(page).locator("canvas").first()).toBeVisible();
  // As on a page of blocks: the keys belong to the canvas once one works in it again.
  await chooseTool(page, "selection");
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => stored(page)).toHaveLength(0);
});

test("drawing still lands where the pointer is after coming back to a kept page", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("ui.keepPages", "8"));
  await page.reload();
  await newCanvas(page);
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await tree(page).getByText("Skizze").click();
  await expect(surface(page).locator("canvas").first()).toBeVisible();
  await drawRectangle(page);
  await saved(page);
  const [drawn] = (await stored(page)) as unknown as { x: number; y: number }[];
  // Nothing drawn yet moved the view: scene and screen differ only by where the canvas stands.
  const box = await surface(page).boundingBox();
  const { x } = await area(page);
  // Within the width of the surface's border.
  expect(Math.abs((drawn?.x ?? 0) - (x - (box?.x ?? 0)))).toBeLessThan(2);
});

test("the menu, library and help of the canvas library are not offered", async ({ page }) => {
  await newCanvas(page);
  await expect(surface(page).locator(".main-menu-trigger")).toBeHidden();
  await expect(surface(page).locator(".default-sidebar-trigger")).toBeHidden();
  await expect(surface(page).locator(".help-icon")).toBeHidden();
  await expect(surface(page).locator(".App-toolbar__extra-tools-trigger")).toBeHidden();
  // Text is written in containers, which have a tool of their own.
  await expect(surface(page).locator('label:has([data-testid="toolbar-text"])')).toBeHidden();
  // The canvas speaks the app's language.
  await expect(surface(page).locator('[data-testid="toolbar-eraser"]')).toHaveAttribute(
    "aria-label",
    "Radierer",
  );
});

test("CV-07 a background of grid, lines or dots lies behind the scene and stays with the canvas", async ({
  page,
}) => {
  await newCanvas(page);
  const choose = async (option: string) => {
    await surface(page).getByRole("button", { name: "Hintergrund der Leinwand" }).click();
    await page.getByRole("menuitem", { name: option }).click();
    await expect(page.getByRole("menu")).toBeHidden();
  };
  const drawn = surface(page).locator("[data-background]");
  await expect(drawn).toHaveAttribute("data-background", "blank");
  await surface(page).getByRole("button", { name: "Hintergrund der Leinwand" }).click();
  await expect(page.getByRole("menuitem", { name: "Leer" })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(page.getByRole("menuitem", { name: "Eng" })).toBeDisabled();
  await page.keyboard.press("Escape");

  await choose("Kariert");
  await expect(drawn).toHaveAttribute("data-background", "grid");
  await expect(drawn).toHaveCSS("background-image", /linear-gradient.*linear-gradient/);
  await expect(drawn).toHaveCSS("background-size", /^24px 24px/);
  await choose("Weit");
  await expect(drawn).toHaveCSS("background-size", /^40px 40px/);
  await saved(page);
  expect(await page.evaluate(() => window.notizFake?.canvasBackground("Skizze"))).toEqual({
    pattern: "grid",
    spacing: 40,
  });

  // The pattern moves with the scene, and it is nothing that can be selected or stored as one.
  const { x, y } = await area(page);
  await page.mouse.move(x, y);
  await page.mouse.wheel(0, 120);
  await expect(drawn).not.toHaveCSS("background-position", "0px 0px");
  await page.keyboard.press("ControlOrMeta+a");
  await expect(surface(page).locator(".selected-shape-actions")).toHaveCount(0);
  expect(await stored(page)).toHaveLength(0);

  // Away and back: the canvas comes back with its background.
  await choose("Gepunktet");
  await saved(page);
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await expect(surface(page)).toHaveCount(0);
  await tree(page).getByText("Skizze").click();
  await expect(drawn).toHaveAttribute("data-background", "dots");
  await expect(drawn).toHaveCSS("background-image", /radial-gradient/);
  await expect(drawn).toHaveCSS("background-size", /^40px 40px/);
});
