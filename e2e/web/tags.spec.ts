import { expect, type Page, test } from "@playwright/test";

// Page tags (M40-2, NAV-22, D-144): added through the tag button above a page with suggestions, a row
// below the title only when there are some, the overview with the pages of a tag, renaming, colors,
// deleting after a question and bringing a tag back; on collections and canvases as well. In the
// search (M40-3): tag: and -tag:, a tag alone lists its pages, and the tag filter.

async function newPage(page: Page, title: string, button = "Neue Seite") {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: button })
    .click();
  const input = page.getByRole("tree", { name: "Seitenbaum" }).getByRole("textbox");
  await input.fill(title);
  await input.press("Enter");
}

async function openPage(page: Page, title: string) {
  await page
    .getByRole("tree", { name: "Seitenbaum" })
    .getByRole("treeitem", { name: title, exact: true })
    .click();
  await expect(page.getByRole("textbox", { name: "Seitentitel" }).first()).toHaveValue(title);
}

/** Opens the tag field of the open page through the button above it. */
async function openPicker(page: Page) {
  await page.getByRole("button", { name: "Tags …" }).click();
  const field = page.getByRole("combobox", { name: "Tags der Seite" });
  await expect(field).toBeFocused();
  return field;
}

/** A new page with these tags. */
async function taggedPage(page: Page, title: string, tags: string[]) {
  await newPage(page, title);
  await expect(page.getByRole("textbox", { name: "Seitentitel" }).first()).toHaveValue(title);
  if (tags.length === 0) return;
  const field = await openPicker(page);
  for (const tag of tags) {
    await field.fill(tag);
    await field.press("Enter");
  }
  await page.keyboard.press("Escape");
  await expect(chips(page)).toHaveCount(tags.length + 1);
}

const searchField = (page: Page) => page.getByRole("combobox", { name: "Suchen" });
const hits = (page: Page) => page.getByRole("listbox", { name: "Treffer" }).getByRole("option");
/** The titles of the hits, in order. */
const hitTitles = (page: Page) =>
  hits(page).evaluateAll((found) =>
    found.map((hit) => hit.querySelector("span span")?.textContent ?? ""),
  );

const row = (page: Page) => page.getByRole("list", { name: "Tags der Seite" });
const chips = (page: Page) => row(page).getByRole("listitem");
const overview = (page: Page) => page.getByRole("region", { name: "Tags" });

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.setItem("ui.keepPages", "1");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
});

test("NAV-22 tags: added with suggestions, shown below the title, taken off again", async ({
  page,
}) => {
  await newPage(page, "Reise");
  // Without tags there is no row: the head of the page stays calm.
  await expect(row(page)).toHaveCount(0);
  const field = await openPicker(page);
  await field.fill("Urlaub");
  await field.press("Enter");
  await field.fill("Projekt");
  await field.press("Enter");
  await page.keyboard.press("Escape");
  await expect(chips(page)).toHaveText(["Projekt", "Urlaub", ""]);

  await newPage(page, "Arbeit");
  const second = await openPicker(page);
  await second.fill("pro");
  await page.getByRole("option", { name: "Projekt" }).click();
  // The same name in another case is the same tag, not a second one.
  await second.fill("PROJEKT");
  await second.press("Enter");
  await page.keyboard.press("Escape");
  await expect(chips(page)).toHaveText(["Projekt", ""]);

  await row(page).getByRole("button", { name: "Tag „Projekt“ entfernen" }).click();
  await expect(row(page)).toHaveCount(0);
  await openPage(page, "Reise");
  await expect(chips(page)).toHaveText(["Projekt", "Urlaub", ""]);
});

test("NAV-22 tag overview: pages of a tag, rename, color, delete after a question, restore", async ({
  page,
}) => {
  await newPage(page, "Reise");
  const field = await openPicker(page);
  for (const name of ["Urlaub", "Projekt"]) {
    await field.fill(name);
    await field.press("Enter");
  }
  await page.keyboard.press("Escape");

  await row(page).getByRole("button", { name: "Seiten mit dem Tag „Urlaub“ zeigen" }).click();
  await expect(overview(page).getByRole("heading", { level: 1 })).toHaveText("Tags");
  const all = overview(page).getByRole("list", { name: "Alle Tags" });
  await expect(all.getByRole("listitem")).toHaveText(["Projekt1", "Urlaub1"]);
  await expect(all.getByRole("button", { name: /Urlaub/ })).toHaveAttribute("aria-pressed", "true");
  await expect(overview(page).getByRole("button", { name: "Reise" })).toBeVisible();

  const name = overview(page).getByRole("textbox", { name: "Name von „Urlaub“" });
  await name.fill("projekt");
  await name.press("Enter");
  await expect(overview(page).getByText("Diesen Namen hat schon ein anderer Tag.")).toBeVisible();
  await name.fill("Ferien");
  await name.press("Enter");
  await expect(all.getByRole("listitem")).toHaveText(["Ferien1", "Projekt1"]);

  await overview(page).getByRole("button", { name: "Farbe von „Ferien“" }).click();
  await page.getByRole("menuitem", { name: "Blau" }).click();
  await expect(all.getByRole("listitem").first().locator("span").first()).toHaveAttribute(
    "style",
    /--bw-option-blue/,
  );

  await overview(page).getByRole("button", { name: "„Ferien“ löschen …" }).click();
  const question = page.getByRole("dialog", { name: "Tag „Ferien“ löschen?" });
  await expect(question).toContainText("derzeit 1");
  await question.getByRole("button", { name: "Löschen", exact: true }).click();
  await expect(all.getByRole("listitem")).toHaveText(["Projekt1"]);
  const deleted = overview(page).getByRole("region", { name: "Gelöschte Tags" });
  await expect(deleted).toContainText("Ferien");

  await openPage(page, "Reise");
  await expect(chips(page)).toHaveText(["Projekt", ""]);

  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Tags", exact: true })
    .click();
  await deleted.getByRole("button", { name: "„Ferien“ zurückholen" }).click();
  await expect(all.getByRole("listitem")).toHaveText(["Ferien1", "Projekt1"]);
  await openPage(page, "Reise");
  await expect(chips(page)).toHaveText(["Ferien", "Projekt", ""]);
});

test("NAV-22 collections and canvases carry tags too", async ({ page }) => {
  await newPage(page, "Aufgaben", "Neue Sammlung");
  let field = await openPicker(page);
  await field.fill("Arbeit");
  await field.press("Enter");
  await page.keyboard.press("Escape");
  await expect(chips(page)).toHaveText(["Arbeit", ""]);

  await newPage(page, "Skizze", "Neue Leinwand");
  field = await openPicker(page);
  await field.fill("arb");
  await page.getByRole("option", { name: "Arbeit" }).click();
  await page.keyboard.press("Escape");
  await expect(chips(page)).toHaveText(["Arbeit", ""]);

  await row(page).getByRole("button", { name: "Seiten mit dem Tag „Arbeit“ zeigen" }).click();
  await expect(overview(page).getByRole("button", { name: /Aufgaben|Skizze/ })).toHaveCount(2);
});

test("NAV-22 search: tag: narrows, -tag: leaves out, a tag alone lists its pages, the tag filter", async ({
  page,
}) => {
  await taggedPage(page, "Reise nach Rom", ["Urlaub"]);
  await taggedPage(page, "Reise nach Paris", ["Urlaub", "Projekt"]);
  await taggedPage(page, "Reise zur Messe", ["Projekt"]);
  await taggedPage(page, "Reiseplanung", []);

  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(searchField(page)).toBeFocused();
  await searchField(page).fill("reise tag:urlaub ");
  await expect
    .poll(async () => (await hitTitles(page)).sort())
    .toEqual(["Reise nach Paris", "Reise nach Rom"]);
  await searchField(page).fill("reise -tag:Urlaub ");
  await expect
    .poll(async () => (await hitTitles(page)).sort())
    .toEqual(["Reise zur Messe", "Reiseplanung"]);
  // A tag alone lists its pages, the last changed first; a name being typed stands for longer ones.
  await searchField(page).fill("tag:Projekt");
  await expect.poll(() => hitTitles(page)).toEqual(["Reise zur Messe", "Reise nach Paris"]);
  await searchField(page).fill("tag:Urlaub tag:Pro");
  await expect.poll(() => hitTitles(page)).toEqual(["Reise nach Paris"]);
  await searchField(page).fill("tag:Unbekannt ");
  await expect(page.getByText("Keine Treffer", { exact: true })).toBeVisible();
  // Only a tag to leave out: every other page is listed, untagged ones too.
  await searchField(page).fill("-tag:Urlaub ");
  await expect
    .poll(async () => (await hitTitles(page)).sort())
    .toEqual(["Reise zur Messe", "Reiseplanung"]);

  // The tag filter lists the pages of its tag without any word typed.
  await searchField(page).fill("");
  await page.getByRole("combobox", { name: "Tag", exact: true }).click();
  await page.getByRole("listbox", { name: "Tag" }).getByRole("option", { name: "Urlaub" }).click();
  await expect(searchField(page)).toBeFocused();
  await expect
    .poll(async () => (await hitTitles(page)).sort())
    .toEqual(["Reise nach Paris", "Reise nach Rom"]);
  await page.keyboard.type("rom");
  await expect.poll(() => hitTitles(page)).toEqual(["Reise nach Rom"]);
  // Choosing a hit opens the page.
  await page.keyboard.press("Enter");
  await expect(searchField(page)).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Seitentitel" }).first()).toHaveValue(
    "Reise nach Rom",
  );
});
