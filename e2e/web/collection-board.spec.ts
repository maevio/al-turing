import { expect, type Locator, type Page, test } from "@playwright/test";

// The board of a collection (M7-5: DB-19, BH-DND-12).

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const board = (page: Page) => view(page).getByRole("region", { name: "Board" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const column = (page: Page, name: string) =>
  board(page).getByRole("region", { name: `Spalte ${name}`, exact: true });
const card = (page: Page, title: string) =>
  board(page).getByRole("listitem", { name: `Karte ${title}`, exact: true });
const cards = (page: Page, name: string) =>
  column(page, name)
    .getByRole("listitem")
    .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")?.slice(6)));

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
  await schema(page).getByRole("button", { name: "Hinzufügen" }).click();
  await expect(schema(page).getByLabel(`Art von „${name}“`, { exact: true })).toBeVisible();
}

const showBoard = (page: Page) => view(page).getByRole("tab", { name: "Board" }).click();
const showTable = (page: Page) => view(page).getByRole("tab", { name: "Tabelle" }).click();

async function newBoard(page: Page) {
  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neues Board" }).click();
  await expect(view(page).getByRole("tab", { name: "Board" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

async function addColumn(page: Page, name: string) {
  const field = board(page).getByRole("textbox", { name: "Neue Spalte" });
  await field.fill(name);
  await field.press("Enter");
  await expect(column(page, name)).toBeVisible();
}

async function addCard(page: Page, columnName: string, title: string) {
  await board(page)
    .getByRole("button", { name: `Neuer Datensatz in ${columnName}` })
    .click();
  // A new card has no title yet and has the focus.
  const fresh = column(page, columnName).getByRole("listitem", { name: "Karte Ohne Titel" });
  await expect(fresh).toBeFocused();
  await fresh.getByText("Ohne Titel", { exact: true }).click();
  const field = column(page, columnName).getByLabel("Titel des Datensatzes");
  await field.fill(title);
  await field.press("Enter");
  await expect(card(page, title)).toBeVisible();
}

/** Drags a card and drops it at the top edge of `target`. */
async function drag(_page: Page, from: Locator, target: Locator) {
  await from.dragTo(target, { targetPosition: { x: 40, y: 3 } });
}

async function prepare(page: Page) {
  await newCollection(page, "Aufgaben");
  await addProperty(page, "Stand", "Auswahl");
  await addProperty(page, "Aufwand", "Zahl");
  await newBoard(page);
  await addColumn(page, "Offen");
  await addColumn(page, "Fertig");
  await addCard(page, "Offen", "Eins");
  await addCard(page, "Offen", "Zwei");
  await addCard(page, "Offen", "Drei");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-19 cards are grouped by a selection, and the board says what it needs", async ({
  page,
}) => {
  await newCollection(page, "Leer");
  await newBoard(page);
  await expect(view(page)).toContainText("braucht die Sammlung eine Eigenschaft der Art „Auswahl“");
  await addProperty(page, "Stand", "Auswahl");
  await expect(column(page, "Ohne Auswahl")).toBeVisible();

  await addColumn(page, "Offen");
  await addCard(page, "Offen", "Eins");
  await addCard(page, "Ohne Auswahl", "Zwei");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Eins"]);
  await expect.poll(() => cards(page, "Ohne Auswahl")).toEqual(["Zwei"]);
  await expect(column(page, "Offen")).toContainText("1");

  // The table shows the same records with the same values.
  await showTable(page);
  await expect(
    view(page).getByRole("table", { name: "Datensätze" }).getByLabel("Stand von „Eins“"),
  ).toHaveText("Offen");
  // The board stays chosen for this collection.
  await showBoard(page);
  await page.reload();
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("BH-DND-12 dragging to another column changes the value, and it can be undone", async ({
  page,
}) => {
  await prepare(page);
  await drag(page, card(page, "Zwei"), card(page, "Eins"));
  await expect.poll(() => cards(page, "Offen")).toEqual(["Zwei", "Eins", "Drei"]);

  await drag(page, card(page, "Eins"), column(page, "Fertig"));
  await expect.poll(() => cards(page, "Fertig")).toEqual(["Eins"]);
  await expect.poll(() => cards(page, "Offen")).toEqual(["Zwei", "Drei"]);
  await expect(column(page, "Fertig")).toContainText("1");

  // The table shows the new value.
  await showTable(page);
  await expect(
    view(page).getByRole("table", { name: "Datensätze" }).getByLabel("Stand von „Eins“"),
  ).toHaveText("Fertig");
  await showBoard(page);

  // One step, value and place together.
  await view(page).getByRole("tab", { name: "Board" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Zwei", "Eins", "Drei"]);
  await expect.poll(() => cards(page, "Fertig")).toEqual([]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Eins", "Zwei", "Drei"]);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Zwei", "Eins", "Drei"]);
});

test("BH-DND-12 the order by hand stays with the board", async ({ page }) => {
  await prepare(page);
  await drag(page, card(page, "Drei"), card(page, "Eins"));
  await expect.poll(() => cards(page, "Offen")).toEqual(["Drei", "Eins", "Zwei"]);
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  await page.keyboard.press("Escape");
  await tree(page).getByRole("treeitem", { name: "Aufgaben" }).click();
  await expect.poll(() => cards(page, "Offen")).toEqual(["Drei", "Eins", "Zwei"]);

  // The table has an order of its own.
  await showTable(page);
  await expect
    .poll(() =>
      view(page)
        .getByRole("table", { name: "Datensätze" })
        .getByLabel("Titel des Datensatzes")
        .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value)),
    )
    .toEqual(["Eins", "Zwei", "Drei"]);
});

test("BH-DND-12 with a set order, moving within a column only says why not", async ({ page }) => {
  await prepare(page);
  await view(page).getByRole("button", { name: "Sortierung (0)" }).click();
  await page.getByRole("button", { name: "Sortierung hinzufügen" }).click();
  await view(page).getByRole("button", { name: "Sortierung (1)" }).click();
  await expect.poll(() => cards(page, "Offen")).toEqual(["Drei", "Eins", "Zwei"]);

  await drag(page, card(page, "Zwei"), card(page, "Drei"));
  await expect(view(page).getByRole("status")).toContainText("Die Karten sind sortiert");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Drei", "Eins", "Zwei"]);

  // To another column it still works; the set order decides the place.
  await addCard(page, "Fertig", "Alpha");
  await addCard(page, "Fertig", "Zeta");
  await drag(page, card(page, "Zwei"), card(page, "Alpha"));
  await expect.poll(() => cards(page, "Fertig")).toEqual(["Alpha", "Zeta", "Zwei"]);
  await expect(view(page).getByRole("status")).toHaveCount(0);

  // Back to "by hand": moving works again.
  await view(page).getByRole("button", { name: "Sortierung (1)" }).click();
  await page.getByRole("button", { name: "Sortierung nach „Titel“ entfernen" }).click();
  await view(page).getByRole("button", { name: "Sortierung (0)" }).click();
  await drag(page, card(page, "Zeta"), card(page, "Alpha"));
  await expect.poll(() => cards(page, "Fertig")).toEqual(["Zwei", "Zeta", "Alpha"]);
});

test("BH-DND-12 cards move with the keyboard too", async ({ page }) => {
  await prepare(page);
  await card(page, "Zwei").focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Zwei", "Eins", "Drei"]);
  await expect(card(page, "Zwei")).toBeFocused();
  await page.keyboard.press("Alt+ArrowRight");
  await expect.poll(() => cards(page, "Fertig")).toEqual(["Zwei"]);
  await expect(card(page, "Zwei")).toBeFocused();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Eins", "Drei", "Zwei"]);
  await expect(card(page, "Zwei")).toBeFocused();
  // All the way to the left: the value is gone, the card is not.
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(() => cards(page, "Ohne Auswahl")).toEqual(["Zwei"]);
});

test("DB-19 a card shows values, its title can be changed, and it goes to the trash", async ({
  page,
}) => {
  await prepare(page);
  await showTable(page);
  const table = view(page).getByRole("table", { name: "Datensätze" });
  await table.getByLabel("Aufwand von „Eins“").fill("5");
  await table.getByLabel("Aufwand von „Eins“").press("Enter");
  await expect(table.getByLabel("Aufwand von „Eins“")).toHaveValue("5");
  await showBoard(page);
  await expect(card(page, "Eins")).toContainText("Aufwand");
  await expect(card(page, "Eins")).toContainText("5");

  await card(page, "Eins").getByText("Eins", { exact: true }).click();
  const field = card(page, "Eins").getByLabel("Titel des Datensatzes");
  await field.fill("Erstens");
  await field.press("Enter");
  await expect(card(page, "Erstens")).toBeVisible();
  // With the keyboard: Enter on the card, Enter again, and the focus is back on the card.
  await card(page, "Drei").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Dritt");
  await page.keyboard.press("Enter");
  await expect(card(page, "DreiDritt")).toBeFocused();

  await card(page, "Zwei").getByRole("button", { name: "„Zwei“ in den Papierkorb" }).click();
  await expect.poll(() => cards(page, "Offen")).toEqual(["Erstens", "DreiDritt"]);
  await view(page).getByRole("tab", { name: "Board" }).focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => cards(page, "Offen")).toEqual(["Erstens", "Zwei", "DreiDritt"]);
});

test("DB-19 'load more' goes on past what one answer of the core holds", async ({ page }) => {
  await newCollection(page, "Viele");
  await addProperty(page, "Stand", "Auswahl");
  await newBoard(page);
  await page.evaluate(() => localStorage.setItem("fake.bulkRecords", "560"));
  await board(page).getByRole("button", { name: "Neuer Datensatz in Ohne Auswahl" }).click();
  const more = column(page, "Ohne Auswahl").getByRole("button", { name: /^Mehr laden/ });
  for (let shown = 50; shown < 560; shown += 50) {
    await expect(more).toContainText(`(${shown} von`);
    await more.click();
  }
  await expect(more).toHaveCount(0);
  await expect(column(page, "Ohne Auswahl").getByRole("listitem")).toHaveCount(560);
});
