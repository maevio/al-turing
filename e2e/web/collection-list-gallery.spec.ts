import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Page, test } from "@playwright/test";

// The list and the gallery of a collection (M34-5: DB-20, DB-22, D-135): a line or a card per record,
// opened beside the view. A card shows the first stored image of the record's content.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const table = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const shown = (page: Page) => view(page).getByRole("list", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });
const cell = (page: Page, property: string, record: string) =>
  table(page).getByLabel(`${property} von „${record}“`, { exact: true });
const opener = (page: Page, title: string) =>
  shown(page).getByRole("button", { name: `„${title}“ öffnen`, exact: true });
/** The line or the card of a record. */
const item = (page: Page, title: string) =>
  shown(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: `„${title}“ öffnen`, exact: true }) });
/** The titles of the lines or cards, in their order. */
const titles = (page: Page) =>
  shown(page)
    .getByRole("button", { name: /^„.*“ öffnen$/ })
    .evaluateAll((buttons) => buttons.map((button) => button.textContent?.trim() ?? ""));
/** The groups of the list, in their order, with how many records each holds. */
const groups = (page: Page) =>
  shown(page)
    .locator("li[data-group]")
    .evaluateAll((lines) =>
      lines.map((line) => {
        const name = line
          .querySelector("button[aria-expanded]")
          ?.getAttribute("aria-label")
          ?.match(/„(.+)“/)?.[1];
        return `${name} ${line.querySelector("[data-count]")?.textContent ?? ""}`;
      }),
    );
const grouping = (page: Page) => page.getByRole("group", { name: "Gruppierung" });
const saved = (page: Page) =>
  expect(page.getByRole("contentinfo").getByRole("status")).toHaveText(
    "Alle Änderungen gespeichert",
  );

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

async function newCollection(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Sammlung" })
    .click();
  const field = tree(page).getByRole("textbox");
  await field.fill(name);
  await field.press("Enter");
  await expect(view(page)).toBeVisible();
}

async function addProperty(page: Page, name: string, type: string) {
  await schema(page).getByRole("textbox", { name: "Neue Eigenschaft" }).fill(name);
  await schema(page).getByLabel("Art", { exact: true }).click();
  await page.getByRole("option", { name: type, exact: true }).click();
  await schema(page).getByRole("button", { name: "Hinzufügen", exact: true }).click();
  await expect(table(page).getByRole("columnheader", { name, exact: true })).toBeVisible();
}

async function newRecord(page: Page, title: string) {
  const before = await table(page).getByLabel("Titel des Datensatzes").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz", exact: true }).click();
  const field = table(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(table(page).locator(`input[value="${title}"]`)).toBeVisible();
}

/** Chooses an option in a cell of the table, or creates it by typing its name. */
async function pick(page: Page, property: string, record: string, name: string) {
  await cell(page, property, record).first().click();
  await page.getByRole("textbox", { name: "Option suchen oder anlegen" }).fill(name);
  await page.getByRole("option").first().click();
  await page.keyboard.press("Escape");
  await expect(cell(page, property, record).first()).toContainText(name);
}

async function newView(page: Page, menuItem: "Neue Liste" | "Neue Galerie", tab: string) {
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: menuItem }).click();
  await expect(view(page).getByRole("tab", { name: tab })).toHaveAttribute("aria-selected", "true");
}

/** The title of a record just made in the view: it opened beside it, ready for typing. */
async function nameNewRecord(page: Page, title: string) {
  const field = peek(page).getByLabel("Titel des Datensatzes");
  await expect(field).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
  await expect(opener(page, title)).toBeVisible();
  await field.press("Escape");
  await expect(peek(page)).toBeHidden();
}

/** Pastes an image into the content of the record beside the view. */
async function pasteImage(page: Page, bytes: Buffer) {
  const target = peek(page).locator(".bn-editor .bn-block-content").last();
  await target.evaluate(
    (element, data) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(data)], "Foto.png", { type: "image/png" }));
      element.dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
      );
    },
    [...bytes],
  );
  await expect(peek(page).locator("[data-content-type=image]")).toHaveCount(1);
}

/** SHA-256 of what a card's picture shows: the stored bytes, end to end. */
function pictureHash(page: Page, title: string) {
  return item(page, title)
    .locator("img")
    .evaluate(async (img: HTMLImageElement) => {
      const bytes = await (await fetch(img.src)).arrayBuffer();
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-20 a list shows a line per record with its values, opens records beside it and groups", async ({
  page,
}) => {
  await newCollection(page, "Reisen");
  await addProperty(page, "Stand", "Status");
  await addProperty(page, "Gebucht", "Checkbox");
  for (const title of ["Rom", "Oslo", "Lima"]) await newRecord(page, title);
  await pick(page, "Stand", "Rom", "Erledigt");
  await pick(page, "Stand", "Oslo", "Offen");
  await cell(page, "Gebucht", "Rom").check();

  await newView(page, "Neue Liste", "Liste");
  await expect.poll(() => titles(page)).toEqual(["Rom", "Oslo", "Lima"]);
  // The values on a line; a box that is not ticked says nothing. A new list leaves out the moments.
  await expect(item(page, "Rom")).toContainText("Erledigt");
  await expect(item(page, "Rom")).toContainText("✓ Gebucht");
  await expect(item(page, "Oslo")).toContainText("Offen");
  await expect(item(page, "Oslo")).not.toContainText("Gebucht");
  await expect(shown(page).locator('[title="Erstellt"]')).toHaveCount(0);
  await expect(shown(page).locator('[title="Geändert"]')).toHaveCount(0);

  // A click on a line opens the record beside the list.
  await opener(page, "Oslo").click();
  await expect(peek(page).getByLabel("Titel des Datensatzes")).toHaveValue("Oslo");
  await peek(page).getByLabel("Titel des Datensatzes").press("Escape");
  await expect(peek(page)).toBeHidden();

  // A new record opens there as well, its title ready for typing.
  await view(page).getByRole("button", { name: "Neuer Datensatz", exact: true }).click();
  await nameNewRecord(page, "Kairo");
  await expect.poll(() => titles(page)).toEqual(["Rom", "Oslo", "Lima", "Kairo"]);

  // Grouped like a table: a new record in a group has the group's value.
  await view(page)
    .getByRole("button", { name: /^Gruppie/ })
    .click();
  await grouping(page).getByRole("combobox", { name: "Gruppieren nach" }).click();
  await grouping(page).getByRole("option", { name: "Stand", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect
    .poll(() => groups(page))
    .toEqual(["Ohne Auswahl 2", "Offen 1", "In Arbeit 0", "Erledigt 1"]);
  await expect.poll(() => titles(page)).toEqual(["Lima", "Kairo", "Oslo", "Rom"]);
  await shown(page).getByRole("button", { name: "Neuer Datensatz in „In Arbeit“" }).click();
  await nameNewRecord(page, "Bern");
  await expect
    .poll(() => groups(page))
    .toEqual(["Ohne Auswahl 2", "Offen 1", "In Arbeit 1", "Erledigt 1"]);
  await expect(item(page, "Bern")).toContainText("In Arbeit");

  // A folded group only counts.
  await shown(page).getByRole("button", { name: "Gruppe „Ohne Auswahl“ einklappen" }).click();
  await expect.poll(() => titles(page)).toEqual(["Oslo", "Bern", "Rom"]);
  await expect.poll(() => groups(page)).toContain("Ohne Auswahl 2");

  // To the trash from its line.
  await shown(page).getByRole("button", { name: "„Oslo“ in den Papierkorb" }).click();
  await expect.poll(() => titles(page)).toEqual(["Bern", "Rom"]);
  await expect.poll(() => groups(page)).toContain("Offen 0");
});

test("DB-22 a gallery shows a card per record with the first image of its content", async ({
  page,
}) => {
  const image = png(6, 4, 5);
  await newCollection(page, "Rezepte");
  await addProperty(page, "Küche", "Text");
  for (const title of ["Pasta", "Suppe"]) await newRecord(page, title);
  const kitchen = cell(page, "Küche", "Pasta");
  await kitchen.click();
  await kitchen.fill("Italien");
  await kitchen.press("Enter");

  await newView(page, "Neue Galerie", "Galerie");
  await expect.poll(() => titles(page)).toEqual(["Pasta", "Suppe"]);
  await expect(item(page, "Pasta")).toContainText("Küche");
  await expect(item(page, "Pasta")).toContainText("Italien");
  await expect(shown(page).locator("img")).toHaveCount(0);

  // An image in the record's content becomes the picture of its card, byte for byte.
  await opener(page, "Pasta").click();
  await expect(peek(page).getByLabel("Titel des Datensatzes")).toHaveValue("Pasta");
  await peek(page).locator(".bn-editor").click();
  await pasteImage(page, image);
  await saved(page);
  await page.keyboard.press("Escape");
  await expect(peek(page)).toBeHidden();
  await expect
    .poll(() =>
      item(page, "Pasta")
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(6);
  expect(await pictureHash(page, "Pasta")).toBe(sha256(image));
  await expect(item(page, "Suppe").locator("img")).toHaveCount(0);

  // The size of the cards, and cards without pictures.
  await expect(shown(page)).toHaveAttribute("data-size", "medium");
  await view(page).getByRole("button", { name: "Auf den Karten" }).click();
  await page.getByText("Groß", { exact: true }).click();
  await expect(shown(page)).toHaveAttribute("data-size", "large");
  await page.getByLabel("Bild aus dem Inhalt zeigen").uncheck();
  await expect(shown(page).locator("img")).toHaveCount(0);
  await page.getByLabel("Bild aus dem Inhalt zeigen").check();
  await expect(item(page, "Pasta").locator("img")).toHaveCount(1);
  await page.keyboard.press("Escape");

  // A new record opens beside the gallery, its title ready for typing; and it goes to the trash.
  await view(page).getByRole("button", { name: "Neuer Datensatz", exact: true }).click();
  await nameNewRecord(page, "Salat");
  await expect.poll(() => titles(page)).toEqual(["Pasta", "Suppe", "Salat"]);
  await item(page, "Suppe").hover();
  await shown(page).getByRole("button", { name: "„Suppe“ in den Papierkorb" }).click();
  await expect.poll(() => titles(page)).toEqual(["Pasta", "Salat"]);
});

test("DB-22 a large gallery shows its cards in pages", async ({ page }) => {
  await newCollection(page, "Viele");
  await newView(page, "Neue Galerie", "Galerie");
  await page.evaluate(() => localStorage.setItem("fake.bulkRecords", "130"));
  await view(page).getByRole("button", { name: "Neuer Datensatz", exact: true }).click();
  await peek(page).getByLabel("Titel des Datensatzes").press("Escape");
  await expect(peek(page)).toBeHidden();

  const more = view(page).getByRole("button", { name: /^Mehr laden/ });
  await expect(more).toHaveText("Mehr laden (60 von 130)");
  await expect(shown(page).getByRole("listitem")).toHaveCount(60);
  await more.click();
  await expect(more).toHaveText("Mehr laden (120 von 130)");
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(shown(page).getByRole("listitem")).toHaveCount(130);
  await expect(opener(page, "Eintrag 00129")).toBeVisible();
});
