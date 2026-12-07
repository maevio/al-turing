import { expect, type Page, test } from "@playwright/test";

// File attachments as blocks (MED-02, BH-DND-09, D-65).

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
const fileBlock = (page: Page) => editor(page).locator("[data-content-type=file]");
const fakeSetting = (page: Page, key: string) =>
  page.evaluate((key) => localStorage.getItem(key), key);

/** Drops a file on the editor the way the system does. */
async function dropFile(page: Page, bytes: Buffer, name: string, mime: string) {
  const target = editor(page).locator(".bn-block-content").last();
  await target.evaluate(
    (element, { data, name, mime }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(data)], name, { type: mime }));
      const box = element.getBoundingClientRect();
      const init = {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
        clientX: box.left + 10,
        clientY: box.top + box.height / 2,
      };
      element.dispatchEvent(new DragEvent("dragover", init));
      element.dispatchEvent(new DragEvent("drop", init));
    },
    { data: [...bytes], name, mime },
  );
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
    localStorage.removeItem("fake.lastOpened");
    localStorage.removeItem("fake.lastRevealed");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("MED-02 a dropped file becomes a file block with name, type and size and opens", async ({
  page,
}) => {
  await newPage(page, "Unterlagen");
  await editor(page).click();
  await page.keyboard.type("Rechnungen");
  await dropFile(page, Buffer.alloc(2048, 7), "Rechnung März.pdf", "application/pdf");

  await expect(fileBlock(page)).toHaveCount(1);
  const card = fileBlock(page);
  await expect(card).toContainText("Rechnung März.pdf");
  await expect(card).toContainText("PDF · 2 kB");
  await editor(page).screenshot({ path: test.info().outputPath("file-block.png") });

  await card.getByRole("button", { name: "Öffnen" }).click();
  await expect.poll(() => fakeSetting(page, "fake.lastOpened")).toBe("Rechnung März.pdf");
  await card.getByRole("button", { name: "Im Ordner zeigen" }).click();
  await expect.poll(() => fakeSetting(page, "fake.lastRevealed")).toBe("Rechnung März.pdf");

  // Stored: the block is there after switching pages.
  await newPage(page, "Andere");
  await openPage(page, "Unterlagen");
  await expect(fileBlock(page)).toContainText("PDF · 2 kB");
});

test("MED-02 a file that would run a program is only shown in its folder", async ({ page }) => {
  await newPage(page, "Programme");
  await editor(page).click();
  await page.keyboard.type("/datei");
  await page.keyboard.press("Enter");
  const panel = page.locator(".bn-panel");
  const chooser = page.waitForEvent("filechooser");
  await panel.locator(".bn-file-input").click();
  await (await chooser).setFiles({
    name: "start.command",
    mimeType: "application/octet-stream",
    buffer: Buffer.from("echo hallo"),
  });

  const card = fileBlock(page);
  await expect(card).toContainText("start.command");
  await card.getByRole("button", { name: "Öffnen" }).click();
  await expect(card.getByRole("alert")).toContainText("können Programme starten");
  await card.screenshot({ path: test.info().outputPath("unsafe-file-block.png") });
  expect(await fakeSetting(page, "fake.lastOpened")).toBeNull();
  await card.getByRole("button", { name: "Im Ordner zeigen" }).click();
  await expect.poll(() => fakeSetting(page, "fake.lastRevealed")).toBe("start.command");
});

test("M6-4 a large file travels in pieces and is stored whole", async ({ page }) => {
  await newPage(page, "Film");
  await editor(page).click();
  // 20 MB made in the page itself: a file this size is sent in three pieces.
  await editor(page)
    .locator(".bn-block-content")
    .last()
    .evaluate((element) => {
      const bytes = new Uint8Array(20 * 1024 * 1024).map((_, index) => index % 251);
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], "Urlaub.mp4", { type: "video/mp4" }));
      const box = element.getBoundingClientRect();
      const init = {
        dataTransfer: transfer,
        bubbles: true,
        cancelable: true,
        clientX: box.left + 10,
        clientY: box.top + box.height / 2,
      };
      element.dispatchEvent(new DragEvent("dragover", init));
      element.dispatchEvent(new DragEvent("drop", init));
    });
  await expect(fileBlock(page)).toContainText("Urlaub.mp4");
  await expect(fileBlock(page)).toContainText("MP4 · 20 MB");
  expect(await fakeSetting(page, "fake.lastUploadPieces")).toBe("3");
});
