import { expect, type Page, test } from "@playwright/test";

// The search of a view (M36-4: DB-35, D-137): every word in the title or in a text the view shows,
// without regard to case and accents; it is not saved with the view.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const view = (page: Page) => page.getByRole("region", { name: "Sammlung" });
const records = (page: Page) => view(page).getByRole("table", { name: "Datensätze" });
const schema = (page: Page) => view(page).getByRole("group", { name: "Eigenschaften" });
const search = (page: Page) => view(page).getByRole("searchbox", { name: "Ansicht durchsuchen" });
const peek = (page: Page) => page.getByRole("dialog", { name: "Datensatz" });
const board = (page: Page) => view(page).getByRole("region", { name: "Board" });
const cell = (page: Page, property: string, record: string) =>
  records(page).getByLabel(`${property} von „${record}“`, { exact: true });
const titles = (page: Page) =>
  records(page)
    .getByLabel("Titel des Datensatzes")
    .evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const cards = (page: Page) =>
  board(page)
    .getByRole("listitem", { name: /^Karte / })
    .evaluateAll((items) => items.map((item) => item.getAttribute("aria-label")?.slice(6)));
const OUTSIDE =
  "Der neue Datensatz passt nicht zu Filter oder Suche dieser Ansicht und ist darum daneben geöffnet.";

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
  await expect(records(page).getByRole("columnheader", { name, exact: true })).toBeVisible();
}

async function newRecord(page: Page, title: string) {
  const before = await records(page).getByLabel("Titel des Datensatzes").count();
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  const field = records(page).getByLabel("Titel des Datensatzes").nth(before);
  await expect(field).toBeFocused();
  await field.fill(title);
  await field.press("Enter");
  await expect(records(page).locator(`input[value="${title}"]`)).toBeVisible();
}

async function typeInto(page: Page, property: string, record: string, text: string) {
  const field = cell(page, property, record);
  await field.click();
  await field.fill(text);
  await field.press("Enter");
}

/** Names the record that opened beside the view, ready for typing, and closes it again. */
async function nameInPeek(page: Page, title: string) {
  const field = peek(page).getByLabel("Titel des Datensatzes");
  await expect(field).toBeFocused();
  await page.keyboard.type(title);
  await page.keyboard.press("Enter");
  await field.press("Escape");
  await expect(peek(page)).toBeHidden();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("DB-35 the search of a view finds every word in the title or in the texts the view shows", async ({
  page,
}) => {
  await newCollection(page, "Einkauf");
  await addProperty(page, "Notiz", "Text");
  await addProperty(page, "Seite", "URL");
  await addProperty(page, "Preis", "Zahl");
  for (const title of ["Äpfel", "Birnen", "Kirschen"]) await newRecord(page, title);
  await typeInto(page, "Notiz", "Äpfel", "Bio und süß");
  await typeInto(page, "Notiz", "Birnen", "Konventionell");
  await typeInto(page, "Seite", "Kirschen", "obst.example/kirschen");
  await typeInto(page, "Preis", "Birnen", "12");

  // Case, accents and "ß" do not matter; the words may stand in the title or in a text.
  await search(page).fill("apfel");
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);
  await search(page).fill("BIO süss");
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);
  await search(page).fill("obst");
  await expect.poll(() => titles(page)).toEqual(["Kirschen"]);

  // Every word must be found in the same record; numbers are not searched.
  await search(page).fill("bio konventionell");
  await expect.poll(() => titles(page)).toEqual([]);
  await expect(view(page).getByText("Keine Datensätze passen zur Suche.")).toBeVisible();
  await search(page).fill("12");
  await expect.poll(() => titles(page)).toEqual([]);

  // Escape empties the field and shows all records again.
  await search(page).press("Escape");
  await expect(search(page)).toHaveValue("");
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Birnen", "Kirschen"]);

  // Cmd/Ctrl+F puts the cursor in the field, as the search in a page does.
  await cell(page, "Notiz", "Birnen").focus();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(search(page)).toBeFocused();

  // A new record does not match the search: it opens beside the view, and the view says why.
  await search(page).fill("bio");
  await expect.poll(() => titles(page)).toEqual(["Äpfel"]);
  await view(page).getByRole("button", { name: "Neuer Datensatz" }).click();
  await expect(view(page).getByRole("status").filter({ hasText: OUTSIDE })).toBeVisible();
  await nameInPeek(page, "Bio-Brot");
  await expect.poll(() => titles(page)).toEqual(["Äpfel", "Bio-Brot"]);
});

test("DB-35 the search stays while switching views and narrows a board too", async ({ page }) => {
  await newCollection(page, "Aufgaben");
  await addProperty(page, "Stand", "Auswahl");
  for (const title of ["Brot backen", "Rad putzen", "Brief schreiben"]) {
    await newRecord(page, title);
  }
  await search(page).fill("br");
  await expect.poll(() => titles(page)).toEqual(["Brot backen", "Brief schreiben"]);

  await view(page).getByRole("button", { name: "Neue Ansicht" }).click();
  await page.getByRole("menuitem", { name: "Neues Board" }).click();
  await expect(view(page).getByRole("tab", { name: "Board" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(search(page)).toHaveValue("br");
  await expect.poll(() => cards(page)).toEqual(["Brot backen", "Brief schreiben"]);

  // A new card that does not match opens beside the board.
  await board(page).getByRole("button", { name: "Neuer Datensatz in Ohne Auswahl" }).click();
  await expect(view(page).getByText(OUTSIDE)).toBeVisible();
  await nameInPeek(page, "Brötchen holen");
  await expect
    .poll(() => cards(page))
    .toEqual(["Brot backen", "Brief schreiben", "Brötchen holen"]);

  // The search is no filter of the view: the filters stay as they were.
  await expect(view(page).getByRole("button", { name: "Filter (0)" })).toBeVisible();
  await search(page).press("Escape");
  await expect
    .poll(() => cards(page))
    .toEqual(["Brot backen", "Rad putzen", "Brief schreiben", "Brötchen holen"]);
});
