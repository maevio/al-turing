import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

/** A small, valid PNG whose pixels depend on `seed`, so every test has its own content. */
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

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

async function openPage(page: Page, title: string) {
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: title })
    .click();
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

/** SHA-256 of what an image in the editor actually shows: the stored bytes, end to end. */
function shownImageHash(page: Page) {
  return editor(page)
    .locator("img")
    .first()
    .evaluate(async (img: HTMLImageElement) => {
      const bytes = await (await fetch(img.src)).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    });
}

/** Sends a file to the editor the way the system does for paste or drop. */
async function sendFile(page: Page, kind: "paste" | "drop", bytes: Buffer, name: string) {
  const target = editor(page).locator(".bn-block-content").last();
  await target.evaluate(
    (element, { kind, data, name }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(data)], name, { type: "image/png" }));
      const box = element.getBoundingClientRect();
      const at = { clientX: box.left + 10, clientY: box.top + box.height / 2 };
      if (kind === "paste") {
        element.dispatchEvent(
          new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
        );
      } else {
        const init = { dataTransfer: transfer, bubbles: true, cancelable: true, ...at };
        element.dispatchEvent(new DragEvent("dragover", init));
        element.dispatchEvent(new DragEvent("drop", init));
      }
    },
    { kind, data: [...bytes], name },
  );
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

test("image from the file dialog is stored byte for byte and shown after reopening", async ({
  page,
}) => {
  const image = png(4, 3, 1);
  await newPage(page, "Bilder");
  await editor(page).click();
  await page.keyboard.type("/bild");
  await page.keyboard.press("Enter");

  const panel = page.locator(".bn-panel");
  await expect(panel.getByRole("tab", { name: "Hochladen" })).toBeVisible();
  await expect(panel.getByRole("tab", { name: "Einbetten" })).toHaveCount(0);
  const chooser = page.waitForEvent("filechooser");
  await panel.locator(".bn-file-input").click();
  await (await chooser).setFiles({ name: "Foto.png", mimeType: "image/png", buffer: image });

  const shown = editor(page).locator("img").first();
  await expect(shown).toHaveAttribute("src", /^blob:/);
  await expect.poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(4);
  await expect(shown).toHaveAttribute("alt", "Foto.png");
  expect(await shownImageHash(page)).toBe(sha256(image));

  await newPage(page, "Andere");
  await openPage(page, "Bilder");
  await expect.poll(() => shownImageHash(page)).toBe(sha256(image));
});

for (const kind of ["paste", "drop"] as const) {
  test(`image by ${kind} becomes an image block with the original bytes`, async ({ page }) => {
    const image = png(5, 2, kind === "paste" ? 2 : 3);
    await newPage(page, `Bild ${kind}`);
    await editor(page).click();
    await page.keyboard.type("Vorher");
    await sendFile(page, kind, image, `${kind}.png`);

    await expect(editor(page).locator("[data-content-type=image]")).toHaveCount(1);
    await expect.poll(() => shownImageHash(page)).toBe(sha256(image));
    await expect(editor(page).locator(".bn-block-content", { hasText: "Vorher" })).toHaveCount(1);
  });
}

test("table: cells by keyboard, add a row, stored", async ({ page }) => {
  await newPage(page, "Tabelle");
  await editor(page).click();
  await page.keyboard.type("/tabelle");
  await page.keyboard.press("Enter");
  for (const [index, text] of ["A1", "B1", "C1", "A2"].entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    await page.keyboard.type(text);
  }
  const cells = () =>
    editor(page)
      .locator("[data-content-type=table] tr")
      .evaluateAll((rows) =>
        rows.map((row) => Array.from(row.querySelectorAll("td, th"), (cell) => cell.textContent)),
      );
  await expect.poll(cells).toEqual([
    ["A1", "B1", "C1"],
    ["A2", "", ""],
  ]);

  // Row handle of the first row → add a row below.
  const first = editor(page).locator("[data-content-type=table] td").first();
  const box = await first.boundingBox();
  if (!box) throw new Error("table not visible");
  await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 5 });
  // The library's table handles have no accessible name; the row handle is the unrotated one.
  await page.locator(".bn-table-handle:not([style*='rotate'])").click();
  await page.getByRole("menuitem", { name: "Zeile unterhalb hinzufügen" }).click();
  await expect.poll(cells).toEqual([
    ["A1", "B1", "C1"],
    ["", "", ""],
    ["A2", "", ""],
  ]);

  await newPage(page, "Andere");
  await openPage(page, "Tabelle");
  await expect.poll(cells).toEqual([
    ["A1", "B1", "C1"],
    ["", "", ""],
    ["A2", "", ""],
  ]);
});

test("BH-BIG-09 an image far down the page loads only when it comes into view", async ({
  page,
}) => {
  await newPage(page, "Lange Seite");
  await editor(page).click();
  await page.keyboard.type("Oben");
  await sendFile(page, "drop", png(6, 4, 11), "oben.png");
  await expect
    .poll(() =>
      editor(page)
        .locator("img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(6);
  // Many lines push the next image far below the visible part of the page – farther than the
  // browser looks ahead for lazy images (about 2,500 pixels).
  await editor(page).locator(".bn-block-content").last().click();
  // The click selects the picture; Enter may come only once the editor has taken that over, or the
  // new lines would go in front of the picture.
  await expect(editor(page).locator(".ProseMirror-selectednode")).toHaveCount(1);
  // Enter on the selected picture starts a paragraph after it. No End before: with the picture
  // selected, End moves the browser's cursor to the end of the text above.
  await page.keyboard.press("Enter");
  const lines = Array.from({ length: 300 }, (_, line) => `Zeile ${line}`).join("\n");
  await editor(page).evaluate((element, text) => {
    const transfer = new DataTransfer();
    transfer.setData("text/plain", text);
    element.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, lines);
  await expect(editor(page)).toContainText("Zeile 299");
  await sendFile(page, "drop", png(7, 3, 12), "unten.png");
  await expect(editor(page).locator("img")).toHaveCount(2);
  // Back to the top and away; the page opens again where the cursor was: at the top.
  await editor(page).locator(".bn-block-content").first().click();
  // The editor takes the click over with the browser's next selection event; leave only then, or
  // the page remembers the cursor where it was before.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.getSelection()?.anchorNode?.parentElement?.closest(".bn-block-content")
            ?.textContent,
      ),
    )
    .toBe("Oben");
  await page.waitForTimeout(300);
  await newPage(page, "Andere");
  await openPage(page, "Lange Seite");
  const below = editor(page).locator("img").last();
  await expect(below).not.toHaveAttribute("src");
  await expect
    .poll(() =>
      editor(page)
        .locator("img")
        .first()
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(6);
  expect(await below.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(0);
  await below.scrollIntoViewIfNeeded();
  await expect.poll(() => below.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(7);
  // Far away again, the image is let go and keeps its place.
  const height = await below.evaluate(
    (img: HTMLImageElement) => img.getBoundingClientRect().height,
  );
  await editor(page).locator(".bn-block-content").first().scrollIntoViewIfNeeded();
  await expect(below).not.toHaveAttribute("src");
  expect(
    await below.evaluate((img: HTMLImageElement) => img.getBoundingClientRect().height),
  ).toBeCloseTo(height, 0);
});
