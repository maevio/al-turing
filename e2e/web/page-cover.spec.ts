import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Locator, type Page, test } from "@playwright/test";

// The cover of a page (M34-6, ED-35, D-135): a stored picture across the head of a page, a collection
// or a record. Which part shows moves with the keyboard or by dragging; it is changed, removed and
// brought back with undo. A record's cover is its picture in a gallery.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const band = (page: Page) => page.getByRole("group", { name: "Titelbild" });
const addButton = (page: Page) => page.getByRole("button", { name: "Titelbild hinzufügen" });
const slider = (page: Page) => band(page).getByRole("slider", { name: "Ausschnitt verschieben" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });
const shown = (page: Page) => view(page).getByRole("list", { name: "Datensätze" });
const card = (page: Page, title: string) =>
  shown(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: `„${title}“ öffnen`, exact: true }) });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );
const position = async (page: Page) => Number(await slider(page).getAttribute("aria-valuenow"));

/** A small, valid PNG whose pixels depend on `seed`. */
function png(width: number, height: number, seed: number): Buffer {
  const rows: number[] = [];
  for (let y = 0; y < height; y++) {
    rows.push(0);
    for (let x = 0; x < width; x++) {
      rows.push((x * 40 + seed) % 256, (y * 60 + seed * 3) % 256, (x * y * 20 + seed * 7) % 256);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.from(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** SHA-256 of what an image shows: the stored bytes, end to end. */
function shownHash(image: Locator) {
  return image.evaluate(async (img: HTMLImageElement) => {
    const bytes = await (await fetch(img.src)).arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  });
}

async function choose(page: Page, button: Locator, file: { name: string; buffer: Buffer }) {
  const chooser = page.waitForEvent("filechooser");
  await button.click();
  await (await chooser).setFiles({
    ...file,
    mimeType: file.name.endsWith(".png") ? "image/png" : "text/plain",
  });
}

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue(title);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("ED-35 a page gets a cover across the view: moved, changed, removed and back with undo", async ({
  page,
}) => {
  await newPage(page, "Reise");
  await expect(band(page)).toHaveCount(0);
  // Something that is no picture is refused with a reason.
  await choose(page, addButton(page), { name: "notiz.txt", buffer: Buffer.from("kein Bild") });
  await expect(page.getByRole("status", { name: "Hinweis" })).toHaveText(
    "Als Titelbild eignen sich nur Bilder.",
  );
  await expect(band(page)).toHaveCount(0);

  const first = png(300, 300, 1);
  await choose(page, addButton(page), { name: "berge.png", buffer: first });
  const picture = band(page).locator("img");
  await expect(picture).toBeVisible();
  expect(await shownHash(picture)).toBe(sha256(first));
  await expect(addButton(page)).toHaveCount(0);
  await saved(page);
  // Across the whole view, up to the bar above it.
  const [cover, main] = [
    await band(page).boundingBox(),
    await page.getByRole("main").boundingBox(),
  ];
  if (!cover || !main) throw new Error("no layout");
  expect(Math.abs(cover.y - main.y)).toBeLessThan(2);
  expect(main.width - cover.width).toBeLessThan(20);

  // The middle shows first; the arrow keys move the part shown.
  await expect(slider(page)).toHaveAttribute("aria-valuenow", "50");
  await slider(page).focus();
  await page.keyboard.press("ArrowDown");
  await expect(slider(page)).toHaveAttribute("aria-valuenow", "55");
  await page.keyboard.press("Home");
  await expect(slider(page)).toHaveAttribute("aria-valuenow", "0");
  await expect(picture).toHaveCSS("object-position", "50% 0%");

  // Dragging the picture up brings more of its lower part into the band.
  const box = await band(page).boundingBox();
  if (!box) throw new Error("no band");
  const x = box.x + box.width / 3;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height / 2 - 120, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => position(page)).toBeGreaterThan(5);
  const dragged = await position(page);
  await expect(picture).toHaveCSS("object-position", `50% ${dragged}%`);
  await saved(page);

  // Another picture shows its middle again.
  const second = png(240, 320, 2);
  await band(page).hover();
  await choose(page, band(page).getByRole("button", { name: "Anderes Bild wählen" }), {
    name: "see.png",
    buffer: second,
  });
  await expect.poll(() => shownHash(picture)).toBe(sha256(second));
  await expect(slider(page)).toHaveAttribute("aria-valuenow", "50");
  await saved(page);

  // Removed, the button to add one takes the focus, and undo brings the cover back.
  await band(page).hover();
  await band(page).getByRole("button", { name: "Titelbild entfernen" }).click();
  await expect(band(page)).toHaveCount(0);
  await expect(addButton(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(band(page).locator("img")).toBeVisible();
  expect(await shownHash(band(page).locator("img"))).toBe(sha256(second));
  // The focus moved on to the band: redo takes it away again.
  await expect(slider(page)).toBeFocused();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(band(page)).toHaveCount(0);
  await saved(page);

  // Each page has its own: a second page has none.
  await newPage(page, "Notizen");
  await expect(band(page)).toHaveCount(0);
  await expect(addButton(page)).toHaveCount(1);
  await expect(tree(page).getByRole("treeitem")).toHaveCount(2);
});

test("ED-35 a record's cover stands at its head and is its picture in the gallery", async ({
  page,
}) => {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill("Reisen");
  await field.press("Enter");
  await expect(view(page)).toBeVisible();
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neue Galerie" }).click();
  await expect(view(page).getByRole("tab", { name: "Galerie" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // A new record opens beside the gallery; its cover stays inside the panel.
  await view(page).getByRole("button", { name: "Neuer Datensatz", exact: true }).click();
  const title = peek(page).getByLabel("Titel des Datensatzes");
  await expect(title).toBeFocused();
  await page.keyboard.type("Rom");
  await page.keyboard.press("Enter");
  const cover = png(300, 300, 3);
  await choose(page, peek(page).getByRole("button", { name: "Titelbild hinzufügen" }), {
    name: "rom.png",
    buffer: cover,
  });
  const head = peek(page).getByRole("group", { name: "Titelbild" });
  await expect(head.locator("img")).toBeVisible();
  expect(await shownHash(head.locator("img"))).toBe(sha256(cover));
  const [inPanel, panel] = [await head.boundingBox(), await peek(page).boundingBox()];
  if (!inPanel || !panel) throw new Error("no layout");
  expect(inPanel.x).toBeGreaterThan(panel.x);
  expect(inPanel.x + inPanel.width).toBeLessThan(panel.x + panel.width);
  await head.getByRole("slider", { name: "Ausschnitt verschieben" }).focus();
  // A run of arrow keys is one step to undo: the picture stays, in the middle again.
  for (let press = 0; press < 3; press++) await page.keyboard.press("ArrowDown");
  await expect(head.getByRole("slider")).toHaveAttribute("aria-valuenow", "65");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(head.getByRole("slider")).toHaveAttribute("aria-valuenow", "50");
  await expect(head.locator("img")).toBeVisible();
  await saved(page);
  // Closed right away, the record still keeps the part chosen last.
  await page.keyboard.press("End");
  await expect(head.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();

  // The card shows the cover, the same part as at the record's head.
  const picture = card(page, "Rom").locator("img");
  await expect(picture).toBeVisible();
  expect(await shownHash(picture)).toBe(sha256(cover));
  await expect(picture).toHaveCSS("object-position", "50% 100%");

  // Removed in the record, undo there brings it back.
  await card(page, "Rom").getByRole("button", { name: "„Rom“ öffnen", exact: true }).click();
  await expect(head).toBeVisible();
  await head.hover();
  await head.getByRole("button", { name: "Titelbild entfernen" }).click();
  await expect(head).toHaveCount(0);
  const add = peek(page).getByRole("button", { name: "Titelbild hinzufügen" });
  await expect(add).toBeFocused();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(head.locator("img")).toBeVisible();
  await expect(head.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");
  await saved(page);
});
