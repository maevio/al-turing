import { expect, type Page, test } from "@playwright/test";

// Text containers and media on a canvas (M8-5: CV-02, CV-03, CV-04; D-77, D-81).

interface Placed {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fileId?: string;
  index: string;
}

const surface = (page: Page) => page.getByRole("region", { name: "Leinwand" });
const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const editor = (page: Page) => surface(page).locator(".bn-editor");
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const stored = async (page: Page) =>
  (await page.evaluate(
    () => window.notizFake?.canvasElements("Skizze") ?? [],
  )) as unknown as Placed[];
const texts = (page: Page) => page.evaluate(() => window.notizFake?.canvasTexts("Skizze") ?? []);

async function middle(page: Page) {
  const box = await surface(page).boundingBox();
  if (!box) throw new Error("no canvas on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Clicks free space and types: a container takes the text (BH-CV-01). */
async function containerWith(page: Page, text: string, dx = 0, dy = 0) {
  const { x, y } = await middle(page);
  await page.mouse.click(x + dx, y + dy);
  await page.keyboard.type(text.slice(0, 1));
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(text.slice(1));
  await expect(editor(page)).toContainText(text);
}

async function leave(page: Page) {
  await page.keyboard.press("Escape");
  await expect(editor(page)).toHaveCount(0);
}

async function drag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from);
  await page.mouse.down();
  for (let step = 1; step <= 8; step++) {
    const part = step / 8;
    await page.mouse.move(from[0] + (to[0] - from[0]) * part, from[1] + (to[1] - from[1]) * part);
    await page.waitForTimeout(20);
  }
  await page.mouse.up();
}

async function dropFiles(
  page: Page,
  files: { name: string; type: string; base64: string }[],
  at: { x: number; y: number },
) {
  await page.evaluate(
    ({ files, at }) => {
      const transfer = new DataTransfer();
      for (const file of files) {
        const bytes = Uint8Array.from(atob(file.base64), (char) => char.charCodeAt(0));
        transfer.items.add(new File([bytes], file.name, { type: file.type }));
      }
      const target = document.elementFromPoint(at.x, at.y);
      target?.dispatchEvent(
        new DragEvent("drop", {
          dataTransfer: transfer,
          clientX: at.x,
          clientY: at.y,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
    { files, at },
  );
}

// One red pixel, as a picture to put on the canvas.
const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.setItem("ui.keepPages", "1");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill("Skizze");
  await field.press("Enter");
  await expect(surface(page).getByRole("button", { name: "Alles zeigen" })).toBeVisible();
});

test("BH-CV-01 clicking free space and typing makes a container there, and it comes back", async ({
  page,
}) => {
  const { x, y } = await middle(page);
  // Letters that are shortcuts of the canvas, a space that would move it.
  await containerWith(page, "rad und Text");
  await saved(page);
  const [container] = await stored(page);
  const box = await surface(page).boundingBox();
  expect(container?.type).toBe("embeddable");
  expect(Math.abs((container?.x ?? 0) - (x - (box?.x ?? 0)))).toBeLessThan(3);
  expect(Math.abs((container?.y ?? 0) - (y - (box?.y ?? 0)))).toBeLessThan(3);
  expect(await texts(page)).toEqual(["rad und Text"]);

  // Without the editor it shows its text.
  await leave(page);
  await expect(surface(page).getByText("rad und Text")).toBeVisible();

  // Another page and back: read from what is stored.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await expect(surface(page)).toHaveCount(0);
  await tree(page).getByText("Skizze").click();
  await expect(surface(page).getByText("rad und Text")).toBeVisible();
});

test("BH-CV-03 a container left empty goes away; the tool and T place one", async ({ page }) => {
  const { x, y } = await middle(page);
  await surface(page)
    .getByRole("button", { name: /Textcontainer/ })
    .click();
  await page.mouse.click(x, y);
  await expect(editor(page)).toBeFocused();
  await leave(page);
  await saved(page);
  await expect.poll(() => stored(page)).toHaveLength(0);

  // A keyboard shortcut for the same thing; the canvas has the focus once one worked on it.
  await containerWith(page, "erst etwas", 0, -100);
  await leave(page);
  await page.keyboard.press("t");
  await expect(surface(page).getByRole("button", { name: /Textcontainer/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.mouse.click(x, y + 100);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("per Taste");
  await leave(page);
  await saved(page);
  expect((await texts(page)).sort()).toEqual(["erst etwas", "per Taste"]);
});

test("a double click opens free space and a container; it grows with its text (BH-CV-02)", async ({
  page,
}) => {
  const { x, y } = await middle(page);
  await page.mouse.dblclick(x, y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("erste Zeile");
  await saved(page);
  const before = (await stored(page))[0]?.height ?? 0;
  for (const line of ["zweite", "dritte", "vierte"]) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await saved(page);
  await expect.poll(async () => (await stored(page))[0]?.height ?? 0).toBeGreaterThan(before + 40);
  await leave(page);
  await saved(page);
  expect(await texts(page)).toEqual(["erste Zeile\nzweite\ndritte\nvierte"]);

  // Opening again: the text is there and goes on at its end.
  await page.mouse.dblclick(x + 20, y + 10);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(" und mehr");
  await saved(page);
  expect(await texts(page)).toEqual(["erste Zeile\nzweite\ndritte\nvierte und mehr"]);
});

test("CV-03 a container moves and changes its width, its text follows", async ({ page }) => {
  await containerWith(page, "Wandert mit über die Fläche und bricht bei schmaler Breite um");
  await leave(page);
  await saved(page);
  const [before] = await stored(page);
  const box = await surface(page).boundingBox();
  const left = (box?.x ?? 0) + (before?.x ?? 0);
  const top = (box?.y ?? 0) + (before?.y ?? 0);

  // It is selected. Dragged from inside, it moves.
  await drag(page, [left + 40, top + 15], [left + 140, top + 115]);
  await saved(page);
  await expect
    .poll(async () => (await stored(page))[0]?.x ?? 0)
    .toBeGreaterThan((before?.x ?? 0) + 60);
  const [moved] = await stored(page);
  await expect(surface(page).getByText("Wandert mit")).toBeVisible();

  // Its right edge, in the middle: only the width changes, and the height follows the text.
  const right = (box?.x ?? 0) + (moved?.x ?? 0) + (moved?.width ?? 0);
  const middleY = (box?.y ?? 0) + (moved?.y ?? 0) + (moved?.height ?? 0) / 2;
  await drag(page, [right + 5, middleY], [right - 200, middleY]);
  await saved(page);
  await expect
    .poll(async () => (await stored(page))[0]?.width ?? 0)
    .toBeLessThan((moved?.width ?? 0) - 100);
  await expect
    .poll(async () => (await stored(page))[0]?.height ?? 0)
    .toBeGreaterThan(moved?.height ?? 0);
});

test("undo takes a new container back and redo brings it with its text", async ({ page }) => {
  await containerWith(page, "bleibt erhalten");
  await leave(page);
  await saved(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => stored(page)).toHaveLength(0);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => stored(page)).toHaveLength(1);
  await expect(surface(page).getByText("bleibt erhalten")).toBeVisible();
});

test("a copied container has its own text", async ({ page }) => {
  await containerWith(page, "Vorlage");
  await leave(page);
  await saved(page);
  await page.keyboard.press("ControlOrMeta+d");
  await expect.poll(() => stored(page)).toHaveLength(2);
  await saved(page);
  await expect.poll(() => texts(page)).toEqual(["Vorlage", "Vorlage"]);
  const elements = await stored(page);
  expect(new Set(elements.map((one) => one.index)).size).toBe(2);
});

test("BH-DND-10 CV-04 dropped pictures and files land at the pointer, none covering another", async ({
  page,
}) => {
  const at = await middle(page);
  await dropFiles(
    page,
    [
      { name: "eins.png", type: "image/png", base64: PNG },
      { name: "zwei.png", type: "image/png", base64: PNG },
      { name: "Plan.pdf", type: "application/pdf", base64: "JVBERi0xLjQK" },
    ],
    at,
  );
  await expect.poll(() => stored(page)).toHaveLength(3);
  await saved(page);
  const elements = await stored(page);
  const pictures = elements.filter((one) => one.type === "image");
  expect(pictures).toHaveLength(2);
  expect(pictures.every((one) => one.fileId?.startsWith("attachment:"))).toBe(true);
  expect(new Set(elements.map((one) => one.x)).size).toBe(3);
  expect(await texts(page)).toEqual(["Plan.pdf"]);
  await expect(surface(page).getByText("Plan.pdf")).toBeVisible();
  // On top of what was there, each in its own place in the order.
  expect(new Set(elements.map((one) => one.index)).size).toBe(3);

  // Stored as attachments: they come back after the page is opened again.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await expect(surface(page)).toHaveCount(0);
  await tree(page).getByText("Skizze").click();
  await expect(surface(page).getByText("Plan.pdf")).toBeVisible();
  expect(await stored(page)).toHaveLength(3);
});

test("BH-CP-15 text pasted on the canvas becomes a container", async ({ page }) => {
  const { x, y } = await middle(page);
  await page.mouse.click(x, y);
  await page.evaluate(() => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", "Eingefügt\nzweite Zeile");
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  });
  await expect.poll(() => texts(page)).toEqual(["Eingefügt\nzweite Zeile"]);
  await expect(editor(page)).toBeFocused();
});

test("a version brings the text of its containers back", async ({ page }) => {
  await containerWith(page, "alter Stand");
  await leave(page);
  await saved(page);
  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  const dialog = page.getByRole("dialog", { name: "Versionsverlauf" });
  await dialog.getByLabel("Aktuellen Stand benennen").fill("Fassung");
  await dialog.getByRole("button", { name: "Als Version speichern" }).click();
  await expect(dialog.getByRole("button", { name: /Fassung/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  const [container] = await stored(page);
  const box = await surface(page).boundingBox();
  await page.mouse.dblclick(
    (box?.x ?? 0) + (container?.x ?? 0) + 20,
    (box?.y ?? 0) + (container?.y ?? 0) + 15,
  );
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type(" geändert");
  await leave(page);
  await saved(page);
  expect(await texts(page)).toEqual(["alter Stand geändert"]);

  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  await dialog.getByRole("button", { name: /Fassung/ }).click();
  await expect(dialog.getByText("alter Stand")).toBeVisible();
  await dialog.getByRole("button", { name: "Diese Version wiederherstellen" }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => texts(page)).toEqual(["alter Stand"]);
  await expect(surface(page).getByText("alter Stand")).toBeVisible();
});

test("undo on another page leaves a container on a hidden canvas alone", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.keepPages", "8"));
  await page.reload();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Leinwand" })
    .click();
  await tree(page).getByRole("textbox").fill("Skizze");
  await tree(page).getByRole("textbox").press("Enter");
  await expect(surface(page).getByRole("button", { name: "Alles zeigen" })).toBeVisible();
  await containerWith(page, "bleibt stehen");
  await saved(page);
  // Still working in it, off to another page, with nothing focused there.
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").press("Enter");
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("ControlOrMeta+z");
  await page.waitForTimeout(200);
  await saved(page);
  expect(await texts(page)).toEqual(["bleibt stehen"]);
});

test("a link on a shape asks before it leaves the app", async ({ page }) => {
  const { x, y } = await middle(page);
  await surface(page).locator('[data-testid="toolbar-rectangle"]').click({ force: true });
  await drag(page, [x, y], [x + 120, y + 80]);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("https://beispiel.invalid/");
  await page.keyboard.press("Enter");
  const before = page.url();
  await surface(page).locator(".excalidraw-hyperlinkContainer-link").click();
  await expect(page.getByRole("dialog").getByText("https://beispiel.invalid/")).toBeVisible();
  expect(page.url()).toBe(before);
  expect(page.context().pages()).toHaveLength(1);
});

test("the preview of a version offers no menu of the canvas library either", async ({ page }) => {
  await containerWith(page, "Vorschaumarke");
  await leave(page);
  await saved(page);
  await page.getByRole("button", { name: "Versionsverlauf" }).click();
  const dialog = page.getByRole("dialog", { name: "Versionsverlauf" });
  await expect(dialog.getByText("Vorschaumarke")).toBeVisible();
  await expect(dialog.locator(".main-menu-trigger")).toBeHidden();
  await expect(dialog.locator(".help-icon")).toBeHidden();
});

test("a container with only a link to a page or a line is not empty", async ({ page }) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await tree(page).getByRole("textbox").fill("Ziel");
  await tree(page).getByRole("textbox").press("Enter");
  await tree(page).getByText("Skizze").click();
  await expect(surface(page).getByRole("button", { name: "Alles zeigen" })).toBeVisible();
  const { x, y } = await middle(page);
  await page.mouse.dblclick(x, y);
  await expect(editor(page)).toBeFocused();
  await page.keyboard.type("[[Ziel");
  await page.getByRole("option", { name: /Ziel/ }).first().click();
  await saved(page);
  await page.keyboard.press("Backspace");
  await leave(page);
  await saved(page);
  await expect.poll(() => stored(page)).toHaveLength(1);
});

test("a bad file does not stop the others, and is named", async ({ page }) => {
  await dropFiles(
    page,
    [
      { name: "gut.png", type: "image/png", base64: PNG },
      { name: "kaputt.png", type: "image/png", base64: "AAAA" },
      { name: "Plan.pdf", type: "application/pdf", base64: "JVBERi0xLjQK" },
    ],
    await middle(page),
  );
  await expect.poll(() => stored(page)).toHaveLength(2);
  await expect(surface(page).getByText(/kaputt\.png/)).toBeVisible();
});

test("choosing a pen ends placing a container", async ({ page }) => {
  const { x, y } = await middle(page);
  const tool = surface(page).getByRole("button", { name: /Textcontainer/ });
  await tool.click();
  await page.getByRole("button", { name: "Stift 1" }).click();
  await expect(tool).toHaveAttribute("aria-pressed", "false");
  await drag(page, [x - 50, y], [x + 50, y]);
  await saved(page);
  expect((await stored(page)).map((one) => one.type)).toEqual(["freedraw"]);
});

test("BH-CV-02 dragged shorter than its text, a container keeps the height of its text", async ({
  page,
}) => {
  await containerWith(page, "erste");
  for (const line of ["zweite", "dritte", "vierte"]) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(line);
  }
  await leave(page);
  await saved(page);
  const [before] = await stored(page);
  const box = await surface(page).boundingBox();
  const bottom = (box?.y ?? 0) + (before?.y ?? 0) + (before?.height ?? 0);
  const center = (box?.x ?? 0) + (before?.x ?? 0) + (before?.width ?? 0) / 2;
  await drag(page, [center, bottom + 5], [center, bottom - 60]);
  await saved(page);
  const [after] = await stored(page);
  // Four lines of 30 points: it may lose the room the editor kept below them, never a line.
  expect(after?.height).toBeGreaterThan(115);
});

test("the page of a canvas fits the window: the content area does not scroll", async ({ page }) => {
  const overflow = await page
    .getByRole("main", { name: "Inhalt" })
    .evaluate((main) => main.scrollHeight - main.clientHeight);
  expect(overflow).toBeLessThanOrEqual(0);
});
