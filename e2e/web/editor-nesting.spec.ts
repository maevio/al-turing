import { expect, type Page, test } from "@playwright/test";

// Nesting by drag (BH-DND-02, BH-DND-03, ED-30).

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
const content = (page: Page, text: string) =>
  editor(page).locator(".bn-block-content", { hasText: new RegExp(`^${text}$`) });

function blocks(page: Page) {
  return editor(page)
    .locator(".bn-block-outer")
    .evaluateAll((outers) =>
      outers.map((outer) => {
        let depth = -1;
        for (let node: Element | null = outer; node; node = node.parentElement) {
          if (node.classList.contains("bn-block-group")) depth++;
        }
        // A notice box's content sits in one more wrapper (a block drawn with React).
        const text = outer.querySelector(
          ":scope > .bn-block > .bn-block-content, :scope > .bn-block > * > .bn-block-content",
        )?.textContent;
        return { line: `${depth}:${text ?? ""}`, id: outer.getAttribute("data-id") ?? "" };
      }),
    );
}

const lines = async (page: Page) => (await blocks(page)).map((block) => block.line);

/** Moves the mouse onto a block in steps until its handle sits next to it. */
async function pointAt(page: Page, text: string) {
  const block = content(page, text);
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

/**
 * Drags block `from` at its handle to a point on block `to`: `x` pixels right of its text start,
 * at `y` (0 = top, 1 = bottom) of its height. Returns whether the nesting marker showed.
 */
async function drag(page: Page, from: string, to: string, x: number, y: number) {
  // The handle can leave again before it is measured (under load): point and measure once more then.
  type Box = { x: number; y: number; width: number; height: number };
  const measured: { handle?: Box; target?: Box } = {};
  await expect(async () => {
    await pointAt(page, from);
    measured.handle =
      (await page.getByRole("button", { name: "Blockmenü öffnen" }).boundingBox()) ?? undefined;
    measured.target = (await content(page, to).boundingBox()) ?? undefined;
    if (!measured.handle || !measured.target) throw new Error("block not visible");
  }).toPass({ timeout: 15_000 });
  const { handle, target } = measured;
  if (!handle || !target) throw new Error("block not visible");
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + x, target.y + target.height * y, { steps: 10 });
  await page.mouse.move(target.x + x + 1, target.y + target.height * y, { steps: 2 });
  const marker = await page.evaluate(() => document.body.classList.contains("bw-nesting"));
  await page.mouse.up();
  return marker;
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await newPage(page, "Verschachteln");
  await expect(editor(page)).toBeFocused();
  for (const [index, text] of ["Alpha", "Beta", "Kind", "Gamma"].entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(text);
    if (text === "Kind") await page.keyboard.press("Tab");
    if (text === "Gamma") await page.keyboard.press("Shift+Tab");
  }
  await page.waitForTimeout(700);
  await expect.poll(() => lines(page)).toEqual(["0:Alpha", "0:Beta", "1:Kind", "0:Gamma"]);
});

test("BH-DND-03 dropped indented below a block, it becomes the last sub-block", async ({
  page,
}) => {
  const before = await blocks(page);
  const marker = await drag(page, "Gamma", "Beta", 60, 0.75);
  expect(marker).toBe(true);
  await expect.poll(() => lines(page)).toEqual(["0:Alpha", "0:Beta", "1:Kind", "1:Gamma"]);
  const gammaId = (list: { line: string; id: string }[]) =>
    list.find((block) => block.line.endsWith(":Gamma"))?.id;
  expect(gammaId(await blocks(page))).toBe(gammaId(before));

  // One undo step.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => blocks(page)).toEqual(before);
});

test("BH-DND-03 a block dropped into a notice box becomes one of its sub-blocks (ED-09)", async ({
  page,
}) => {
  await page.keyboard.press("Enter");
  await page.keyboard.type("/hinweis");
  await page
    .getByRole("listbox")
    .getByRole("option", { name: /Hinweisbox/ })
    .click();
  await page.keyboard.type("Box");
  await page.waitForTimeout(700);
  const marker = await drag(page, "Alpha", "Box", 60, 0.75);
  expect(marker).toBe(true);
  await expect.poll(() => lines(page)).toEqual(["0:Beta", "1:Kind", "0:Gamma", "0:Box", "1:Alpha"]);
});

test("BH-DND-03 a block without sub-blocks gets its first one", async ({ page }) => {
  await drag(page, "Gamma", "Alpha", 60, 0.75);
  await expect.poll(() => lines(page)).toEqual(["0:Alpha", "1:Gamma", "0:Beta", "1:Kind"]);
});

test("BH-DND-02 without indent the block stays on the same level", async ({ page }) => {
  const marker = await drag(page, "Gamma", "Alpha", 4, 0.2);
  expect(marker).toBe(false);
  await expect.poll(() => lines(page)).toEqual(["0:Gamma", "0:Alpha", "0:Beta", "1:Kind"]);
});

test("BH-DND-03 a block cannot become a sub-block of its own sub-block", async ({ page }) => {
  await drag(page, "Beta", "Kind", 60, 0.75);
  await page.waitForTimeout(300);
  await expect.poll(() => lines(page)).toEqual(["0:Alpha", "0:Beta", "1:Kind", "0:Gamma"]);
});
