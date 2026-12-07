import { expect, type Locator, type Page, test } from "@playwright/test";

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

const blockContent = (page: Page, text: string) =>
  editor(page).locator(".bn-block-content", { hasText: text });

/** Blocks as "depth:type:text" plus their ids, in document order. */
function blocks(page: Page) {
  return editor(page)
    .locator(".bn-block-outer")
    .evaluateAll((outers) =>
      outers.map((outer) => {
        let depth = -1;
        for (let node: Element | null = outer; node; node = node.parentElement) {
          if (node.classList.contains("bn-block-group")) depth++;
        }
        const content = outer.querySelector(":scope > .bn-block > .bn-block-content");
        return {
          line: `${depth}:${content?.getAttribute("data-content-type")}:${content?.textContent ?? ""}`,
          id: outer.getAttribute("data-id") ?? "",
        };
      }),
    );
}

async function lines(page: Page) {
  return (await blocks(page)).map((block) => block.line);
}

async function typeBlocks(page: Page, texts: string[]) {
  await editor(page).click();
  for (const [index, text] of texts.entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(text);
  }
  // Separate the typing from the next action so that undo can tell them apart.
  await page.waitForTimeout(700);
}

/**
 * Moves the mouse onto a block in small steps, like a real mouse, and waits until the handle sits
 * next to it (the handle lingers briefly while the mouse heads towards it).
 */
async function pointAt(page: Page, text: string) {
  const block = blockContent(page, text).first();
  const box = await block.boundingBox();
  if (!box) throw new Error(`block "${text}" not visible`);
  await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 5 });
  const handle = page.getByRole("button", { name: "Blockmenü öffnen" });
  await expect
    .poll(async () => {
      const [at, target] = [await handle.boundingBox(), await block.boundingBox()];
      return !!at && !!target && at.y < target.y + target.height && at.y + at.height > target.y;
    })
    .toBe(true);
}

/** Chooses a menu item by keyboard: independent of where the (repositioning) menu currently is. */
async function choose(item: Locator) {
  await item.focus();
  await item.press("Enter");
}

async function openHandleMenu(page: Page, text: string) {
  await expect(page.getByRole("menu")).toHaveCount(0);
  const menu = page.getByRole("menu");
  // Under load the handle sometimes misses the click; point and click again then.
  await expect(async () => {
    await pointAt(page, text);
    if ((await menu.count()) === 0) {
      await page.getByRole("button", { name: "Blockmenü öffnen" }).click();
    }
    await expect(menu.first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return menu;
}

/** Drags the block with `from` at its handle and drops it at the top edge of the block with `to`. */
async function dragBlock(page: Page, from: string, to: string) {
  const button = page.getByRole("button", { name: "Blockmenü öffnen" });
  // Under load the handle sometimes misses the pointer or leaves again before it is measured;
  // point again then.
  type Box = { x: number; y: number; width: number; height: number };
  const measured: { handle?: Box; target?: Box } = {};
  await expect(async () => {
    await pointAt(page, from);
    await expect(button).toBeVisible({ timeout: 2000 });
    measured.handle = (await button.boundingBox()) ?? undefined;
    measured.target = (await blockContent(page, to).first().boundingBox()) ?? undefined;
    if (!measured.handle || !measured.target) throw new Error("block not visible");
  }).toPass({ timeout: 15_000 });
  const { handle, target } = measured;
  if (!handle || !target) throw new Error("block not visible");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + 4, target.y + 4, { steps: 10 });
  await page.mouse.move(target.x + 5, target.y + 4, { steps: 2 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    // Storage checks reopen pages from the backend; keep no hidden pages (BH-UR-06) around.
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("insert menu: German entries, filter search, one group per kind", async ({ page }) => {
  await newPage(page, "Menü");
  await editor(page).click();
  await page.keyboard.type("/über");
  const menu = page.getByRole("listbox");
  await expect(menu.getByRole("option", { name: /Überschrift 1/ }).first()).toBeVisible();
  await expect(menu.getByRole("option", { name: /Aufklappbare Überschrift 3/ })).toBeVisible();
  await expect(menu.getByRole("option", { name: /Überschrift 4/ })).toHaveCount(0);
  const labels = await menu.locator(".bn-suggestion-menu-label").allTextContents();
  expect(labels).toEqual(["Überschriften"]);

  // Escape closes the menu and leaves the typed text alone.
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(blockContent(page, "/über")).toBeVisible();

  for (let i = 0; i < "/über".length; i++) await page.keyboard.press("Backspace");
  await page.keyboard.type("/tabelle");
  await expect(menu.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(editor(page).locator("[data-content-type=table]")).toHaveCount(1);
});

test("insert menu turns the current block into the chosen type", async ({ page }) => {
  await newPage(page, "Typen");
  await editor(page).click();
  await page.keyboard.type("/h2");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Abschnitt");
  await expect.poll(() => lines(page)).toEqual(["0:heading:Abschnitt"]);
  await expect(editor(page).locator("h2")).toHaveText("Abschnitt");
});

test("the add button next to a block opens the insert menu", async ({ page }) => {
  await newPage(page, "Plus");
  await typeBlocks(page, ["Erster"]);
  await blockContent(page, "Erster").hover();
  await page.getByRole("button", { name: "Block hinzufügen" }).click();
  await expect(page.getByRole("listbox").getByRole("option").first()).toBeVisible();
});

test("block handle: turn into, duplicate and delete", async ({ page }) => {
  await newPage(page, "Griff");
  await typeBlocks(page, ["Eins", "Zwei"]);

  // Hovering opens the submenu; a click on an already open submenu trigger would close it again.
  // By keyboard (BH-FOC-14): mouse paths across a menu and its submenu are timing-sensitive.
  const trigger = page.getByRole("menu").getByRole("menuitem", { name: "Umwandeln in" });
  const heading2 = page.getByRole("menuitem", { name: "Überschrift 2", exact: true });
  // Under load the submenu sometimes closes again before its item takes the key: try again then
  // (turning into the same type twice changes nothing).
  await expect(async () => {
    if ((await page.getByRole("menu").count()) === 0) await openHandleMenu(page, "Eins");
    await trigger.focus({ timeout: 2000 });
    await page.keyboard.press("ArrowRight");
    await heading2.focus({ timeout: 2000 });
    await page.keyboard.press("Enter");
    await expect
      .poll(() => lines(page), { timeout: 2000 })
      .toEqual(["0:heading:Eins", "0:paragraph:Zwei"]);
  }).toPass({ timeout: 30_000 });
  // The handle stays put for a moment after its menu closed (the library's grace period).
  await page.waitForTimeout(700);

  let menu = await openHandleMenu(page, "Zwei");
  await choose(menu.getByRole("menuitem", { name: "Duplizieren" }));
  await expect
    .poll(() => lines(page))
    .toEqual(["0:heading:Eins", "0:paragraph:Zwei", "0:paragraph:Zwei"]);
  const ids = (await blocks(page)).map((block) => block.id);
  expect(new Set(ids).size).toBe(3);

  // The focus is back in the editor, so undo reverts exactly the duplication.
  await page.waitForTimeout(700);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(["0:heading:Eins", "0:paragraph:Zwei"]);

  menu = await openHandleMenu(page, "Eins");
  await choose(menu.getByRole("menuitem", { name: "Löschen" }));
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:Zwei"]);

  // Stored: switch pages and come back.
  await newPage(page, "Andere");
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: "Griff" })
    .click();
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:Zwei"]);
});

test("an open block menu stays as it is while the editor draws again", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await newPage(page, "Griff");
  await typeBlocks(page, ["Eins", "Zwei"]);
  const menu = (await openHandleMenu(page, "Eins")).first();
  // A mark on the open menu: a menu that was built again would not carry it.
  await menu.evaluate((element) => element.setAttribute("data-kept", ""));
  // The system turns dark, so the editor renders with the other theme.
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-mantine-color-scheme", "dark");
  await expect(page.locator("[role=menu][data-kept]")).toBeVisible();
  await choose(menu.getByRole("menuitem", { name: "Duplizieren" }));
  await expect
    .poll(() => lines(page))
    .toEqual(["0:paragraph:Eins", "0:paragraph:Eins", "0:paragraph:Zwei"]);
});

test("BH-DND-01: dragging moves a block with its id and children in one undo step", async ({
  page,
}) => {
  await newPage(page, "Ziehen");
  await editor(page).click();
  for (const text of ["Alpha", "Beta"]) {
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  }
  await page.keyboard.type("Kind");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("Gamma");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Delta");
  await page.waitForTimeout(700);
  const before = await blocks(page);
  expect(before.map((block) => block.line)).toEqual([
    "0:paragraph:Alpha",
    "0:paragraph:Beta",
    "1:paragraph:Kind",
    "0:paragraph:Gamma",
    "0:paragraph:Delta",
  ]);

  await dragBlock(page, "Beta", "Delta");
  await expect
    .poll(() => lines(page))
    .toEqual([
      "0:paragraph:Alpha",
      "0:paragraph:Gamma",
      "0:paragraph:Beta",
      "1:paragraph:Kind",
      "0:paragraph:Delta",
    ]);
  const idOf = (list: { line: string; id: string }[], text: string) =>
    list.find((block) => block.line.endsWith(`:${text}`))?.id;
  const after = await blocks(page);
  expect(idOf(after, "Beta")).toBe(idOf(before, "Beta"));
  expect(idOf(after, "Kind")).toBe(idOf(before, "Kind"));

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => blocks(page)).toEqual(before);
  // The handle keeps following the mouse after a drag.
  await pointAt(page, "Gamma");
});

test("BH-DND-05: selected blocks move together and keep their order", async ({ page }) => {
  await newPage(page, "Mehrere");
  await typeBlocks(page, ["Alpha", "Beta", "Gamma", "Delta"]);
  const before = await blocks(page);

  await blockContent(page, "Alpha").click({ position: { x: 2, y: 8 } });
  await blockContent(page, "Beta").click({ position: { x: 20, y: 8 }, modifiers: ["Shift"] });
  await dragBlock(page, "Alpha", "Delta");
  await expect
    .poll(() => lines(page))
    .toEqual(["0:paragraph:Gamma", "0:paragraph:Alpha", "0:paragraph:Beta", "0:paragraph:Delta"]);

  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => blocks(page)).toEqual(before);
});
