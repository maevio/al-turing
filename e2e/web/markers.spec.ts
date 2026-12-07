import { expect, type Locator, type Page, test } from "@playwright/test";

// Paragraph markers (M14-6, NAV-20, D-99): set by Cmd/Ctrl+J or the block menu, several per paragraph,
// ticked off with a click, undone with the page, kept when a paragraph moves, not copied with a
// duplicate, renamed and deleted in one place for the whole workspace.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const openTitle = (page: Page) => page.getByRole("textbox", { name: "Seitentitel" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");
const paragraph = (page: Page, text: string) =>
  editor(page).locator(".bn-block-content", { hasText: text });
const markerMenu = (page: Page) => page.getByRole("menu", { name: "Markierungen" });

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
  await expect(openTitle(page)).toHaveValue(title);
}

/** The texts of the paragraphs in document order. */
function texts(page: Page) {
  return editor(page)
    .locator(".bn-block-content")
    .evaluateAll((all) => all.map((one) => one.textContent ?? ""));
}

/** The names of the markers shown at a paragraph, e.g. ["Aufgabe (offen)", "Wichtig"]. */
function markersAt(block: Locator) {
  return block
    .locator("[data-markers] [aria-label]")
    .evaluateAll((all) => all.map((one) => one.getAttribute("aria-label") ?? ""));
}

async function cursorAtEnd(page: Page, text: string) {
  await paragraph(page, text).first().getByText(text).click();
  await page.keyboard.press("End");
}

/** Switches one marker at the cursor by its digit in the Cmd/Ctrl+J menu. */
async function toggleByKey(page: Page, digit: string) {
  await page.keyboard.press("ControlOrMeta+j");
  await expect(markerMenu(page)).toBeVisible();
  await page.keyboard.press(digit);
  await expect(markerMenu(page)).toHaveCount(0);
}

/** Moves the mouse onto a block and opens its handle menu (the handle follows the mouse). */
async function openHandleMenu(page: Page, text: string) {
  const menu = page.getByRole("menu");
  await expect(async () => {
    const box = await paragraph(page, text).first().boundingBox();
    if (!box) throw new Error(`block "${text}" not visible`);
    await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 5 });
    if ((await menu.count()) === 0) {
      await page.getByRole("button", { name: "Blockmenü öffnen" }).click({ timeout: 2000 });
    }
    await expect(menu.first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  return menu.first();
}

async function chooseInHandleMenu(page: Page, text: string, item: string) {
  const menu = await openHandleMenu(page, text);
  const entry = menu.getByRole("menuitem", { name: item });
  await entry.focus();
  await entry.press("Enter");
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("M14-6 NAV-20 paragraph markers: set, tick off, undo, move, duplicate", async ({ page }) => {
  await newPage(page, "Markiert");
  await editor(page).click();
  await page.keyboard.type("Rechnung bezahlen");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Angebot prüfen");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Notiz");
  await page.waitForTimeout(700);

  // Keyboard: the first menu brings the base set; 1 = Aufgabe, 2 = Wichtig; both on one paragraph.
  await cursorAtEnd(page, "Rechnung bezahlen");
  await page.keyboard.press("ControlOrMeta+j");
  await expect(markerMenu(page).locator("[aria-keyshortcuts]")).toHaveCount(8);
  await page.keyboard.press("1");
  await expect(markerMenu(page)).toHaveCount(0);
  await toggleByKey(page, "2");
  const bill = paragraph(page, "Rechnung bezahlen");
  await expect.poll(() => markersAt(bill)).toEqual(["Aufgabe (offen)", "Wichtig"]);
  // The text itself is unchanged: the symbols are only drawn beside it.
  expect(await texts(page)).toEqual(["Rechnung bezahlen", "Angebot prüfen", "Notiz"]);

  // The menu shows what is set; pressing the digit again removes it.
  await page.keyboard.press("ControlOrMeta+j");
  await expect(markerMenu(page).getByRole("menuitem", { name: "Wichtig (gesetzt)" })).toBeVisible();
  await expect(markerMenu(page).getByRole("menuitem", { name: "Frage" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(markerMenu(page)).toHaveCount(0);

  // Tick off with a click; the cursor stays in the text.
  await bill.getByRole("checkbox", { name: "Aufgabe (offen)" }).click();
  await expect(bill.getByRole("checkbox", { name: "Aufgabe (erledigt)" })).toHaveAttribute(
    "aria-checked",
    "true",
  );

  // Cmd/Ctrl+Enter in the paragraph switches the first checkable marker too.
  await cursorAtEnd(page, "Rechnung bezahlen");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(bill.getByRole("checkbox", { name: "Aufgabe (offen)" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(bill.getByRole("checkbox", { name: "Aufgabe (erledigt)" })).toBeVisible();
  expect(await texts(page)).toEqual(["Rechnung bezahlen", "Angebot prüfen", "Notiz"]);
  await page.keyboard.press("ControlOrMeta+z");
  await page.keyboard.press("ControlOrMeta+z");

  // Undo goes back step by step with the page: ticked off → set → not set.
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => markersAt(bill)).toEqual(["Aufgabe (offen)", "Wichtig"]);
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(() => markersAt(bill)).toEqual(["Aufgabe (offen)"]);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect.poll(() => markersAt(bill)).toEqual(["Aufgabe (offen)", "Wichtig"]);

  // The block menu opens the same choice.
  await chooseInHandleMenu(page, "Angebot prüfen", "Markierung …");
  await expect(markerMenu(page)).toBeVisible();
  await markerMenu(page).getByRole("menuitem", { name: "Frage" }).click();
  await expect(markerMenu(page)).toHaveCount(0);
  await expect.poll(() => markersAt(paragraph(page, "Angebot prüfen"))).toEqual(["Frage"]);

  // Moving a paragraph keeps its markers.
  await page.waitForTimeout(700);
  await cursorAtEnd(page, "Angebot prüfen");
  await page.keyboard.press("ControlOrMeta+Shift+ArrowUp");
  await expect.poll(() => texts(page)).toEqual(["Angebot prüfen", "Rechnung bezahlen", "Notiz"]);
  await expect.poll(() => markersAt(paragraph(page, "Angebot prüfen"))).toEqual(["Frage"]);
  await expect.poll(() => markersAt(bill)).toEqual(["Aufgabe (offen)", "Wichtig"]);

  // A duplicate is a new paragraph without markers.
  await page.waitForTimeout(700);
  await chooseInHandleMenu(page, "Rechnung bezahlen", "Duplizieren");
  await expect
    .poll(() => texts(page))
    .toEqual(["Angebot prüfen", "Rechnung bezahlen", "Rechnung bezahlen", "Notiz"]);
  await expect(bill).toHaveCount(2);
  await expect.poll(() => markersAt(bill.nth(0))).toEqual(["Aufgabe (offen)", "Wichtig"]);
  await expect.poll(() => markersAt(bill.nth(1))).toEqual([]);

  // Stored with the page: open another page and come back.
  await newPage(page, "Andere");
  await tree(page).getByRole("treeitem", { name: "Markiert", exact: true }).click();
  await expect(openTitle(page)).toHaveValue("Markiert");
  await expect.poll(() => markersAt(paragraph(page, "Angebot prüfen"))).toEqual(["Frage"]);
  await expect
    .poll(() => markersAt(paragraph(page, "Rechnung bezahlen").first()))
    .toEqual(["Aufgabe (offen)", "Wichtig"]);

  // Splitting the page takes the markers along to the new page.
  await chooseInHandleMenu(page, "Rechnung bezahlen", "Seite ab hier aufteilen");
  await expect.poll(() => texts(page)).toEqual(["Angebot prüfen"]);
  await tree(page).getByRole("treeitem", { name: "Markiert (Teil 2)", exact: true }).click();
  await expect(openTitle(page)).toHaveValue("Markiert (Teil 2)");
  await expect.poll(() => texts(page)).toEqual(["Rechnung bezahlen", "Rechnung bezahlen", "Notiz"]);
  await expect
    .poll(() => markersAt(paragraph(page, "Rechnung bezahlen").first()))
    .toEqual(["Aufgabe (offen)", "Wichtig"]);
});

test("M14-6 NAV-20 managing markers: rename, own marker, delete and restore", async ({ page }) => {
  await newPage(page, "Verwalten");
  await editor(page).click();
  await page.keyboard.type("Wichtiger Absatz");
  await page.waitForTimeout(700);
  await toggleByKey(page, "2");
  await toggleByKey(page, "3");
  const block = paragraph(page, "Wichtiger Absatz");
  await expect.poll(() => markersAt(block)).toEqual(["Wichtig", "Frage"]);

  await page.keyboard.press("ControlOrMeta+j");
  await markerMenu(page).getByRole("menuitem", { name: "Markierungen verwalten …" }).click();
  const dialog = page.getByRole("dialog", { name: "Markierungen verwalten" });
  await expect(dialog).toBeVisible();

  // Renaming works everywhere at once: paragraphs carry only the id.
  const name = dialog.getByRole("textbox", { name: "Name von „Wichtig“" });
  await name.fill("Dringend");
  await name.press("Enter");
  await expect(dialog.getByRole("textbox", { name: "Name von „Dringend“" })).toBeVisible();

  // A marker of one's own, checkable, at the end of the list.
  await dialog.getByRole("textbox", { name: "Neue Markierung" }).fill("Anrufen");
  await dialog.getByRole("switch", { name: "Neue Markierung abhakbar" }).check();
  await dialog.getByRole("button", { name: "Hinzufügen" }).click();
  await expect(dialog.getByRole("textbox", { name: "Name von „Anrufen“" })).toBeVisible();

  // Deleting hides it everywhere; restoring brings it back on the same paragraphs.
  await dialog.getByRole("button", { name: "„Frage“ löschen" }).click();
  await expect(dialog.getByText("Gelöscht", { exact: true })).toBeVisible();
  await expect.poll(() => markersAt(block)).toEqual(["Dringend"]);
  await dialog.getByRole("button", { name: "„Frage“ wiederherstellen" }).click();
  await expect(dialog.getByText("Gelöscht", { exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Schließen" }).first().click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => markersAt(block)).toEqual(["Dringend", "Frage"]);

  // The new marker is the ninth entry of the menu.
  await cursorAtEnd(page, "Wichtiger Absatz");
  await page.keyboard.press("ControlOrMeta+j");
  const own = markerMenu(page).locator("[aria-keyshortcuts]").nth(8);
  await expect(own).toContainText("Anrufen");
  await page.keyboard.press("9");
  await expect.poll(() => markersAt(block)).toEqual(["Dringend", "Frage", "Anrufen (offen)"]);
});

test("M14-7 NAV-21 SR-10 overview of markers and tasks, ticking off, jumping, #search", async ({
  page,
}) => {
  // Two pages, the overview, the page and the search: more steps than most tests.
  test.setTimeout(90_000);
  await newPage(page, "Einkauf");
  await editor(page).click();
  await page.keyboard.type("Rechnung bezahlen");
  await page.waitForTimeout(500);
  await toggleByKey(page, "1");
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[] Milch kaufen");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Frage an Anna");
  await page.waitForTimeout(500);
  await toggleByKey(page, "3");
  await newPage(page, "Projekt");
  await editor(page).click();
  await page.keyboard.type("Angebot prüfen");
  await page.waitForTimeout(500);
  await toggleByKey(page, "2");

  // The overview: tasks of check lists first, then the markers in their order.
  await page.getByRole("button", { name: "Markierungen", exact: true }).click();
  const view = page.getByRole("region", { name: "Markierungen" });
  await expect(view.getByRole("heading", { level: 1 })).toHaveAccessibleName("Markierungen");
  const group = (name: string) => view.getByRole("region", { name, exact: true });
  await expect(group("Aufgaben (Checklisten)")).toContainText("Milch kaufen");
  await expect(group("Aufgabe")).toContainText("Rechnung bezahlen");
  await expect(group("Wichtig")).toContainText("Angebot prüfen");
  await expect(group("Frage")).toContainText("Frage an Anna");
  await expect(view.getByRole("heading", { level: 2 })).toHaveText([
    /Aufgaben \(Checklisten\)/,
    /Aufgabe/,
    /Wichtig/,
    /Frage/,
  ]);

  // Ticking off: gone from the open ones, back with "Erledigte zeigen".
  await view
    .getByRole("checkbox", { name: "Aufgaben (Checklisten) erledigt: Milch kaufen" })
    .click();
  await expect(group("Aufgaben (Checklisten)")).toHaveCount(0);
  // Clicked, not "checked": the row leaves the list right away.
  await view.getByRole("checkbox", { name: "Aufgabe erledigt: Rechnung bezahlen" }).click();
  await expect(group("Aufgabe")).toHaveCount(0);
  await view.getByRole("switch", { name: "Erledigte zeigen" }).check();
  await expect(
    view.getByRole("checkbox", { name: "Aufgaben (Checklisten) erledigt: Milch kaufen" }),
  ).toBeChecked();
  await expect(
    view.getByRole("checkbox", { name: "Aufgabe erledigt: Rechnung bezahlen" }),
  ).toBeChecked();

  // Grouped by page.
  await view.getByText("Seite", { exact: true }).click();
  await expect(view.getByRole("heading", { level: 2 })).toHaveText([/Einkauf/, /Projekt/]);

  // A click on the text jumps to the paragraph; the page shows what was ticked off here.
  await view.getByRole("button", { name: /Milch kaufen/ }).click();
  await expect(openTitle(page)).toHaveValue("Einkauf");
  await expect(
    editor(page).locator('[data-content-type="checkListItem"] input[type="checkbox"]'),
  ).toBeChecked();
  await expect
    .poll(() => markersAt(paragraph(page, "Rechnung bezahlen")))
    .toEqual(["Aufgabe (erledigt)"]);

  // The search: "#wichtig" finds the marked paragraph, and opens the page there.
  await page.keyboard.press("ControlOrMeta+Shift+f");
  const search = page.getByRole("dialog", { name: "Suchen" });
  await search.getByRole("combobox", { name: "Suchen" }).fill("#wichtig angebot");
  const hit = search.getByRole("option");
  await expect(hit).toHaveCount(1);
  await expect(hit).toContainText("Angebot prüfen");
  await expect(hit).toContainText("Projekt");
  await hit.click();
  await expect(openTitle(page)).toHaveValue("Projekt");
  // A hashtag that names no marker searches the text as usual.
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await search.getByRole("combobox", { name: "Suchen" }).fill("#urlaub");
  await expect(search.getByText("Keine Treffer")).toBeVisible();
});
