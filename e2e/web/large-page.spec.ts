import { expect, type Page, test } from "@playwright/test";

// Large pages (D-19, BH-BIG-05, BH-BIG-06): split from here, the size hint, and measurements.

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });

function lines(page: Page) {
  return editor(page)
    .locator(".bn-block-outer")
    .evaluateAll((outers) =>
      outers.map((outer) => {
        let depth = -1;
        for (let node: Element | null = outer; node; node = node.parentElement) {
          if (node.classList.contains("bn-block-group")) depth++;
        }
        const text = outer.querySelector(":scope > .bn-block > .bn-block-content")?.textContent;
        return `${depth}:${text ?? ""}`;
      }),
    );
}

/** Puts text into the focused page the way pasting from the clipboard does. */
async function paste(page: Page, text: string) {
  await page.evaluate((plain) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", plain);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, text);
}

/** Pastes `count` lines into the open, empty page; it then has exactly `count` blocks. */
async function fillLines(page: Page, count: number) {
  await paste(page, Array.from({ length: count }, (_, index) => `Zeile ${index + 1}`).join("\n"));
  await expect(editor(page).locator(".bn-block-content")).toHaveCount(count, { timeout: 30_000 });
}

/** Moves the mouse onto a block in steps and opens its block handle menu. */
async function openHandleMenu(page: Page, text: string) {
  // The handle follows the mouse only once a previous menu has closed.
  await expect(page.getByRole("menu")).toHaveCount(0);
  const block = editor(page).locator(".bn-block-content", { hasText: new RegExp(`^${text}$`) });
  const handle = page.getByRole("button", { name: "Blockmenü öffnen" });
  const menu = page.getByRole("menu");
  // Under load the handle sometimes misses the click; point and click again then.
  await expect(async () => {
    const box = await block.boundingBox();
    if (!box) throw new Error(`block "${text}" not visible`);
    await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 5 });
    await expect
      .poll(async () => {
        const [at, target] = [await handle.boundingBox(), await block.boundingBox()];
        return !!at && !!target && at.y < target.y + target.height && at.y + at.height > target.y;
      })
      .toBe(true);
    if ((await menu.count()) === 0) await handle.click();
    await expect(menu).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return menu;
}

/**
 * Opens the block menu of a block and chooses an entry. The click is dispatched, so the pointer does
 * not cross other blocks on its way; and if the menu closed under it (the editor closes it when the
 * pointer moves over the text while it is open), everything is tried again.
 */
async function choose(page: Page, text: string, name: string) {
  await expect(async () => {
    const menu = await openHandleMenu(page, text);
    await menu.getByRole("menuitem", { name }).dispatchEvent("click", undefined, { timeout: 2000 });
  }).toPass({ timeout: 20_000 });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    // Opening times must include loading; keep no hidden pages (BH-UR-06) around.
    localStorage.setItem("ui.keepPages", "1");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("split page from here: moves the rest to a new page; one undo step brings it back", async ({
  page,
}) => {
  await newPage(page, "Groß");
  await expect(editor(page)).toBeFocused();
  for (const [index, text] of ["Eins", "Zwei", "Kind", "Drei"].entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(text);
    if (text === "Kind") await page.keyboard.press("Tab");
    if (text === "Drei") await page.keyboard.press("Shift+Tab");
  }
  await page.waitForTimeout(700);
  const original = ["0:Eins", "0:Zwei", "1:Kind", "0:Drei"];
  await expect.poll(() => lines(page)).toEqual(original);

  // Not offered for the first block or a nested one.
  let menu = await openHandleMenu(page, "Eins");
  await expect(menu.getByRole("menuitem", { name: "Seite ab hier aufteilen" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  menu = await openHandleMenu(page, "Kind");
  await expect(menu.getByRole("menuitem", { name: "Seite ab hier aufteilen" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await choose(page, "Zwei", "Seite ab hier aufteilen");
  await expect.poll(() => lines(page)).toEqual(["0:Eins"]);
  const order = () =>
    tree(page)
      .getByRole("treeitem")
      .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")));
  await expect.poll(order).toEqual(["Groß", "Groß (Teil 2)"]);

  // One undo step: the blocks come back and the new page goes to the trash.
  await page.waitForTimeout(700);
  await editor(page).getByText("Eins").click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => lines(page)).toEqual(original);
  await expect.poll(order).toEqual(["Groß"]);
  await expect(page.getByRole("button", { name: "Papierkorb (1)" })).toBeVisible();

  // Redo splits again.
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => lines(page)).toEqual(["0:Eins"]);
  await expect.poll(order).toEqual(["Groß", "Groß (Teil 2)"]);
  await tree(page).getByRole("treeitem", { name: "Groß (Teil 2)" }).click();
  await expect(openTitle(page)).toHaveValue("Groß (Teil 2)");
  await expect.poll(() => lines(page)).toEqual(["0:Zwei", "1:Kind", "0:Drei"]);
});

test("BH-BIG-06 / D-19 a very large page shows a hint with the offer to split", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await newPage(page, "Riesig");
  await expect(editor(page)).toBeFocused();
  const hint = page.getByText(/Diese Seite ist sehr groß/);
  await fillLines(page, 5100);
  await expect(hint).toContainText("5100 Blöcke", { timeout: 10_000 });
  await expect(hint).toContainText("Seite ab hier aufteilen");

  // Below the threshold there is no hint.
  await newPage(page, "Normal");
  await expect(editor(page)).toBeFocused();
  await fillLines(page, 2000);
  await page.waitForTimeout(1500);
  await expect(hint).toHaveCount(0);
});

test("BH-BIG-05 and timings with 2,000 blocks", async ({ page }) => {
  test.setTimeout(90_000);
  const writes: number[] = [];
  page.on("console", (message) => {
    const match = /^\[fake\] append_update (\d+)$/.exec(message.text());
    if (match) writes.push(Number(match[1]));
  });
  await page.evaluate(() => localStorage.setItem("fake.logWrites", "1"));

  /** Bytes written for typing a single character at the end of the first block. */
  const bytesForOneKey = async () => {
    await editor(page).locator(".bn-block-content").first().click();
    await page.keyboard.press("End");
    await page.waitForTimeout(700);
    writes.length = 0;
    await page.keyboard.type("x");
    await expect.poll(() => writes.length).toBeGreaterThan(0);
    await page.waitForTimeout(300);
    return writes.reduce((sum, size) => sum + size, 0);
  };

  await newPage(page, "Klein");
  await expect(editor(page)).toBeFocused();
  await fillLines(page, 10);
  const small = await bytesForOneKey();

  await newPage(page, "Mittel");
  await expect(editor(page)).toBeFocused();
  await fillLines(page, 2000);
  const large = await bytesForOneKey();
  // Independent of the page size: a keystroke writes only the change (hard limit).
  expect(large).toBeLessThan(small + 64);
  expect(large).toBeLessThan(200);

  // Opening the page again (TESTING.md §3: < 300 ms on the Mac; CI only reports).
  await tree(page).getByRole("treeitem", { name: "Klein" }).click();
  await expect(openTitle(page)).toHaveValue("Klein");
  const started = Date.now();
  await tree(page).getByRole("treeitem", { name: "Mittel" }).click();
  await expect(editor(page).locator(".bn-block-content")).toHaveCount(2000);
  const openMs = Date.now() - started;

  // Typing latency: key down until the text in the page changed.
  await editor(page).locator(".bn-block-content").nth(1000).click();
  await page.evaluate(() => {
    const target = document.querySelector(".bn-editor");
    const samples: number[] = [];
    let pressed: number | null = null;
    target?.addEventListener(
      "keydown",
      () => {
        pressed = performance.now();
      },
      true,
    );
    new MutationObserver(() => {
      if (pressed !== null) {
        samples.push(performance.now() - pressed);
        pressed = null;
      }
    }).observe(target as Node, { subtree: true, characterData: true, childList: true });
    (window as unknown as { latency: number[] }).latency = samples;
  });
  await page.keyboard.type("abcdefghijklmnopqrst", { delay: 30 });
  const samples = await page.evaluate(() => (window as unknown as { latency: number[] }).latency);
  const sorted = [...samples].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] ?? 0;
  test.info().annotations.push({
    type: "measurement",
    description: `2,000 blocks: open ${openMs} ms, typing median ${median.toFixed(1)} ms, bytes per key ${large} (small page ${small})`,
  });
  console.log(
    `MEASURE open=${openMs}ms typing-median=${median.toFixed(1)}ms bytes=${large}/${small}`,
  );
  // Generous limits for shared machines; the strict values are checked on the Mac before releases.
  expect(openMs).toBeLessThan(5000);
  expect(median).toBeLessThan(100);
});

test("split page: an edit while the new page is still being stored is never lost", async ({
  page,
}) => {
  await newPage(page, "Wettlauf");
  await expect(editor(page)).toBeFocused();
  for (const [index, text] of ["Eins", "Zwei", "Drei"].entries()) {
    if (index > 0) await page.keyboard.press("Enter");
    await page.keyboard.type(text);
  }
  await page.waitForTimeout(700);

  // Storing fails for now, so the split waits for the new page to be stored.
  await page.evaluate(() => localStorage.setItem("fake.saveFailure", "diskFull"));
  await choose(page, "Zwei", "Seite ab hier aufteilen");
  const drei = editor(page).locator(".bn-block-content", { hasText: /^Drei$/ });
  const box = await drei.boundingBox();
  if (!box) throw new Error("block not visible");
  await drei.click({ position: { x: box.width - 4, y: box.height / 2 } });
  await page.keyboard.type("!");

  await page.evaluate(() => localStorage.removeItem("fake.saveFailure"));
  await expect(page.getByText(/während des Aufteilens geändert/)).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => lines(page)).toEqual(["0:Eins", "0:Zwei", "0:Drei!"]);
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: "Wettlauf (Teil 2)" })
    .click();
  await expect.poll(() => lines(page)).toEqual(["0:Zwei", "0:Drei"]);
});

// The read view of very large pages (D-88, BH-BIG-01, BH-BIG-03).
const readView = (page: Page) => page.locator("[data-read-view]");
const editing = (page: Page) => page.locator('.bn-editor[contenteditable="true"]');
const savedChanges = (page: Page, title: string) =>
  page.evaluate((name) => window.notizFake?.savedChanges(name) ?? 0, title);

/** A page with 2,500 lines, not open: another page is (only one page is kept, see beforeEach). */
async function largeClosedPage(page: Page, title: string) {
  await newPage(page, title);
  await expect(editor(page)).toBeFocused();
  await fillLines(page, 2500);
  await newPage(page, "Klein");
  await expect(openTitle(page)).toHaveValue("Klein");
}

test("BH-BIG-01 / D-88 a very large page opens in the read view; a click edits right there", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await largeClosedPage(page, "Riesig");
  const saved = await savedChanges(page, "Riesig");

  await tree(page).getByRole("treeitem", { name: "Riesig" }).click();
  await expect(readView(page)).toContainText("2500 Blöcke");
  await expect(readView(page).getByText("Zeile 1", { exact: true })).toBeVisible();
  await expect(editing(page)).toHaveCount(0);
  // Only what is on screen is built.
  expect(await readView(page).locator(".bn-block-outer").count()).toBeLessThan(100);

  // Further down the page, a click starts editing in that line, which stays where it was.
  await page.locator("main[data-scroll-container]").evaluate((area) => {
    area.scrollTop = 30_000;
  });
  // Rows above and below the visible part are built too: take a line well inside it, by its text
  // (rows are rebuilt while scrolling), so the click does not have to scroll.
  let text = "";
  await expect
    .poll(async () => {
      text = await readView(page).evaluate((view) => {
        const area = view.closest("[data-scroll-container]")?.getBoundingClientRect();
        const inside = [...view.querySelectorAll(".bn-block-content")].find((content) => {
          const box = content.getBoundingClientRect();
          return area && box.top > area.top + 150 && box.bottom < area.top + 450;
        });
        return inside?.textContent ?? "";
      });
      return text;
    })
    .toMatch(/^Zeile \d+$/);
  const line = readView(page).locator(".bn-block-content", { hasText: new RegExp(`^${text}$`) });
  const before = (await line.boundingBox())?.y ?? 0;
  // Reading wrote nothing.
  expect(await savedChanges(page, "Riesig")).toBe(saved);
  await line.click({ position: { x: 4, y: 8 } });

  const block = editing(page).locator(".bn-block-content", { hasText: new RegExp(`^${text}$`) });
  await expect(block).toBeVisible({ timeout: 60_000 });
  await expect(readView(page)).toHaveCount(0);
  await expect(editing(page)).toBeFocused();
  expect(Math.abs(((await block.boundingBox())?.y ?? 0) - before)).toBeLessThan(4);
  // Typing lands in the clicked line (where exactly in it depends on the font).
  await page.keyboard.type("!");
  const typedIn = editing(page).locator(".bn-block-content", { hasText: "!" });
  await expect(typedIn).toHaveCount(1);
  expect((await typedIn.textContent())?.replace("!", "")).toBe(text);
  await expect.poll(() => savedChanges(page, "Riesig")).toBeGreaterThan(saved);
});

test("D-134 the read view shows page text as chosen; a click edits in the same place", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.evaluate(() => {
    localStorage.setItem("ui.textSize", "larger");
    localStorage.setItem("ui.textFont", "serif");
  });
  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await largeClosedPage(page, "Riesig");

  await tree(page).getByRole("treeitem", { name: "Riesig" }).click();
  const rows = readView(page).locator(".bn-editor");
  await expect(rows).toHaveCSS("font-size", "20px");
  expect(await rows.evaluate((node) => getComputedStyle(node).fontFamily)).toContain("Georgia");

  // Read view and editor set the text alike, so a line further down stays where it was clicked.
  await page.locator("main[data-scroll-container]").evaluate((area) => {
    area.scrollTop = 30_000;
  });
  let text = "";
  await expect
    .poll(async () => {
      text = await readView(page).evaluate((view) => {
        const area = view.closest("[data-scroll-container]")?.getBoundingClientRect();
        const inside = [...view.querySelectorAll(".bn-block-content")].find((content) => {
          const box = content.getBoundingClientRect();
          return area && box.top > area.top + 150 && box.bottom < area.top + 450;
        });
        return inside?.textContent ?? "";
      });
      return text;
    })
    .toMatch(/^Zeile \d+$/);
  const line = readView(page).locator(".bn-block-content", { hasText: new RegExp(`^${text}$`) });
  const before = (await line.boundingBox())?.y ?? 0;
  await line.click({ position: { x: 4, y: 8 } });
  const block = editing(page).locator(".bn-block-content", { hasText: new RegExp(`^${text}$`) });
  await expect(block).toBeVisible({ timeout: 60_000 });
  await expect(editing(page)).toHaveCSS("font-size", "20px");
  expect(Math.abs(((await block.boundingBox())?.y ?? 0) - before)).toBeLessThan(4);
});

test("D-88 from the read view, Cmd/Ctrl+F and Enter in the title go to the editor", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await largeClosedPage(page, "Riesig");

  // Searching the whole page needs the editor (BH-BIG-04): the find bar is open when it is there.
  await tree(page).getByRole("treeitem", { name: "Riesig" }).click();
  await expect(readView(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+f");
  const find = page.getByRole("textbox", { name: "In der Seite suchen" });
  await expect(find).toBeFocused({ timeout: 60_000 });
  await find.fill("Zeile 2499");
  await expect(page.getByRole("region", { name: "Seiteninhalt" }).getByRole("status")).toHaveText(
    "1 von 1",
  );

  // Enter in the title puts the cursor into the page (BH-FOC-01), also when it opens for reading.
  await tree(page).getByRole("treeitem", { name: "Klein" }).click();
  await tree(page).getByRole("treeitem", { name: "Riesig" }).click();
  await expect(readView(page)).toBeVisible();
  await openTitle(page).click();
  await openTitle(page).press("Enter");
  await expect(editing(page)).toBeFocused({ timeout: 60_000 });
});

test("D-88 going back to a very large page keeps the read view", async ({ page }) => {
  test.setTimeout(120_000);
  await largeClosedPage(page, "Riesig");
  await tree(page).getByRole("treeitem", { name: "Riesig" }).click();
  await expect(readView(page)).toBeVisible();
  await tree(page).getByRole("treeitem", { name: "Klein" }).click();
  await expect(openTitle(page)).toHaveValue("Klein");

  // Back/forward only arrive at the page: no editor is built (that would freeze the window).
  await page.getByRole("button", { name: "Zurück" }).click();
  await expect(openTitle(page)).toHaveValue("Riesig");
  await expect(readView(page)).toBeVisible();
  await page.waitForTimeout(1000);
  await expect(readView(page)).toBeVisible();
  await expect(editing(page)).toHaveCount(0);
});

test("NAV-17 the outline of a very large page jumps to headings the read view has not built", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1600, height: 900 });
  await newPage(page, "Riesig");
  await expect(editor(page)).toBeFocused();
  // Markdown: three headings among 2,497 lines, 2,500 blocks in all.
  const filler = Array.from({ length: 2497 }, (_, index) => `Zeile ${index + 1}`);
  const parts = [
    "# Anfang",
    ...filler.slice(0, 1200),
    "# Mitte",
    ...filler.slice(1200, 2400),
    "# Ende",
    ...filler.slice(2400),
  ];
  await paste(page, parts.join("\n\n"));
  await expect(editor(page).locator(".bn-block-content")).toHaveCount(2500, { timeout: 30_000 });
  await newPage(page, "Klein");
  await expect(openTitle(page)).toHaveValue("Klein");

  await tree(page).getByRole("treeitem", { name: "Riesig" }).click();
  await expect(readView(page)).toBeVisible();
  const outline = page.getByRole("complementary").getByRole("navigation", { name: "Gliederung" });
  const entry = (name: string) => outline.getByRole("button", { name });
  await expect(outline.getByRole("button")).toHaveText(["Anfang", "Mitte", "Ende"]);

  // Far below what is built: the read view builds the heading's block, the jump goes there.
  await entry("Mitte").click();
  await expect(readView(page).getByRole("heading", { name: "Mitte" })).toBeInViewport();
  await expect(entry("Mitte")).toHaveAttribute("aria-current", "location");
  await entry("Ende").click();
  await expect(readView(page).getByRole("heading", { name: "Ende" })).toBeInViewport();
  await expect(entry("Ende")).toHaveAttribute("aria-current", "location");
  await expect(editing(page)).toHaveCount(0);

  // Back near the top by hand, where the first heading is no longer built: it is the one marked.
  await page.locator("main[data-scroll-container]").evaluate((area) => {
    area.scrollTop = 3000;
  });
  await expect(entry("Anfang")).toHaveAttribute("aria-current", "location");
});
