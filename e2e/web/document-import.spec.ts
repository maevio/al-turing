import { expect, type Page, test } from "@playwright/test";
import { sampleDocx, sampleEnex, samplePdf, TINY_PNG } from "../support/documents";

// Documents taken over as page content (M27, docs/IMPORT.md): the converters write HTML that the
// editor reads like a paste, so the blocks are the ones typing would have made.

const tree = (page: Page) => page.getByRole("tree", { name: "Seitenbaum" });
const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor:visible");
const dialog = (page: Page) => page.getByRole("dialog", { name: "Dokument importieren" });
const blocks = (page: Page) =>
  editor(page)
    .locator(".bn-block-content")
    .evaluateAll((elements) =>
      elements.map((element) => {
        const type = element.getAttribute("data-content-type") ?? "";
        const level = element.getAttribute("data-level") ?? "";
        const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
        // A file block shows its name with type, size and buttons: the name is what counts.
        const name = element.querySelector("[data-attachment] span")?.textContent ?? text;
        return `${type}${level}:${type === "file" ? name : text}`;
      }),
    );

async function chooseFile(page: Page, name: string, buffer: Buffer, mimeType: string) {
  await dialog(page).locator('input[type="file"]').setInputFiles({ name, mimeType, buffer });
  await expect(dialog(page)).toContainText(name);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ui.language", "de"));
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const title = tree(page).getByRole("textbox");
  await title.fill("Bericht");
  await title.press("Enter");
  await expect(editor(page)).toBeFocused();
});

test("a PDF on an empty page becomes headings, paragraphs, lists, a table and its picture", async ({
  page,
}) => {
  await page.getByRole("button", { name: "PDF oder Dokument importieren" }).click();
  await chooseFile(page, "Quartalsbericht.pdf", samplePdf(), "application/pdf");
  await expect(dialog(page).getByRole("radio", { name: /Text und Bilder/ })).toBeChecked();
  await dialog(page).getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 });

  await expect
    .poll(() => blocks(page))
    .toEqual([
      "heading:Quartalsbericht",
      "paragraph:Dieser Bericht fasst die wichtigsten Zahlen des dritten Quartals zusammen und zeigt, wie sich Umsatz und Kosten entwickelt haben.",
      "bulletListItem:Erster Punkt",
      "bulletListItem:Zweiter Punkt",
      "numberedListItem:Planung abschließen",
      "numberedListItem:Team erweitern",
      "table:BereichUmsatzKostenNord12080Süd9570",
      "image:",
      "paragraph:Unter dem Bild steht dieser Satz.",
      "heading2:Ausblick",
      "paragraph:Im nächsten Quartal wächst das Team.",
      "file:Quartalsbericht.pdf",
    ]);
  await expect(editor(page).locator("strong")).toContainText(["Umsatz"]);
  // The page numbers at the bottom are not content.
  await expect(editor(page)).not.toContainText("Seite 1 von 2");
  // The empty page's offer is gone once there is content.
  await expect(page.getByRole("button", { name: "PDF oder Dokument importieren" })).toHaveCount(0);

  // One step back takes the whole import out again.
  await editor(page).click();
  await page.keyboard.press("ControlOrMeta+z");
  await expect.poll(async () => (await blocks(page)).length).toBe(1);
});

test("a PDF as pictures of its pages, from the insert menu, without the original", async ({
  page,
}) => {
  await page.keyboard.type("Davor");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/Dokument importieren");
  await page.getByRole("option", { name: /Dokument importieren/ }).click();
  await chooseFile(page, "Quartalsbericht.pdf", samplePdf(), "application/pdf");
  await dialog(page)
    .getByRole("radio", { name: /Seiten als Bilder/ })
    .check();
  await dialog(page)
    .getByRole("checkbox", { name: /Original-PDF/ })
    .uncheck();
  await dialog(page).getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 });
  await expect.poll(() => blocks(page)).toEqual(["paragraph:Davor", "image:", "image:"]);
});

test("a text document keeps its heading, bold text, table and picture", async ({ page }) => {
  await page.keyboard.type("/Dokument importieren");
  await page.getByRole("option", { name: /Dokument importieren/ }).click();
  await chooseFile(
    page,
    "Protokoll.docx",
    await sampleDocx(),
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
  // The choices for PDFs are not offered for other files.
  await expect(dialog(page).getByRole("radio")).toHaveCount(0);
  await dialog(page).getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 });
  await expect
    .poll(() => blocks(page))
    .toEqual([
      "heading:Protokoll",
      "paragraph:Wichtig: Termin am Freitag.",
      "table:NameAufgabeKimEinladung",
      "image:",
    ]);
  await expect(editor(page).locator("strong")).toHaveText("Wichtig:");
});

test("a web page loses its scripts and foreign links but keeps its formatting", async ({
  page,
}) => {
  const html = [
    "<html><head><title>Seite</title><style>p{color:red}</style></head><body>",
    "<script>window.hacked = true</script>",
    "<h2>Abschnitt</h2>",
    '<p onclick="alert(1)"><b>Fett</b>, <i>kursiv</i> und <a href="javascript:alert(1)">kein Link</a>',
    ' und <a href="https://example.org">ein Link</a>.</p>',
    "<ul><li>Eins</li><li>Zwei</li></ul>",
    `<p><img src="data:image/png;base64,${TINY_PNG.toString("base64")}"></p>`,
    "</body></html>",
  ].join("");
  await page.keyboard.type("/Dokument importieren");
  await page.getByRole("option", { name: /Dokument importieren/ }).click();
  await chooseFile(page, "seite.html", Buffer.from(html), "text/html");
  await dialog(page).getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 });
  await expect
    .poll(() => blocks(page))
    .toEqual([
      "heading2:Abschnitt",
      "paragraph:Fett, kursiv und kein Link und ein Link.",
      "bulletListItem:Eins",
      "bulletListItem:Zwei",
      "image:",
    ]);
  await expect(editor(page).locator("a")).toHaveCount(1);
  await expect(editor(page).locator("a")).toHaveAttribute("href", "https://example.org");
  expect(await page.evaluate(() => (window as { hacked?: boolean }).hacked)).toBeUndefined();
});

test("a Markdown file keeps its structure; a picture beside it stays as its path", async ({
  page,
}) => {
  const markdown = [
    // Front matter (D-144): taken into an open page, its tags stay a line, its other fields text.
    "---",
    "title: Notiz",
    "tags: [Reise, Rom]",
    "---",
    "# Notiz",
    "",
    "Ein **wichtiger** Satz.",
    "",
    "- [x] Erledigt",
    "- [ ] Offen",
    "",
    "![Foto](bilder/foto.png)",
  ].join("\n");
  await page.keyboard.type("/Dokument importieren");
  await page.getByRole("option", { name: /Dokument importieren/ }).click();
  await chooseFile(page, "notiz.md", Buffer.from(markdown), "text/markdown");
  await dialog(page).getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 });
  await expect
    .poll(() => blocks(page))
    .toEqual([
      "paragraph:Schlagwörter: Reise, Rom",
      // The text of a code block comes after the names in its language menu.
      expect.stringMatching(/^codeBlock:.*title: Notiz$/),
      "heading:Notiz",
      "paragraph:Ein wichtiger Satz.",
      "checkListItem:Erledigt",
      "checkListItem:Offen",
      "paragraph:bilder/foto.png",
    ]);
  await expect(editor(page).locator("strong")).toHaveText("wichtiger");
});

test("a note export from the import chooser: one subpage per note, below a page with undo", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Einstellungen" }).click();
  const settings = page.getByRole("dialog", { name: "Einstellungen" });
  await settings.getByRole("tab", { name: "Export und Import" }).click();
  await settings.getByRole("button", { name: "Aus anderen Programmen übertragen …" }).click();
  const chooser = page.getByRole("dialog", { name: "Aus anderen Programmen übertragen" });
  await chooser.getByRole("button", { name: "Notiz-Programme mit Export als .enex" }).click();
  await chooser.getByRole("button", { name: "Datei importieren …" }).click();
  await chooseFile(page, "notizen.enex", Buffer.from(sampleEnex()), "application/xml");
  await dialog(page).getByRole("button", { name: "Importieren", exact: true }).click();
  await expect(dialog(page)).toBeHidden({ timeout: 20_000 });

  const root = tree(page).getByRole("treeitem", { name: /Import: notizen\.enex/ });
  await expect(root).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Seitentitel" })).toHaveValue(
    "Import: notizen.enex",
  );
  await expect(editor(page)).toContainText("2 Seiten aus notizen.enex");
  await root.getByRole("button", { name: "Aufklappen" }).click();
  await expect(tree(page).getByRole("treeitem", { name: "Einkauf" })).toBeVisible();
  await expect(tree(page).getByRole("treeitem", { name: "Idee" })).toBeVisible();

  await tree(page).getByRole("treeitem", { name: "Einkauf" }).click();
  // The tags of a note are the tags of its page (D-144).
  await expect(page.getByRole("list", { name: "Tags der Seite" }).getByRole("listitem")).toHaveText(
    ["Haushalt", ""],
  );
  await expect
    .poll(() => blocks(page))
    .toEqual(["checkListItem:Milch", "checkListItem:Brot", "image:"]);
  await expect(editor(page).locator('input[type="checkbox"]').first()).toBeChecked();
  await expect(editor(page).locator('input[type="checkbox"]').nth(1)).not.toBeChecked();

  // The whole import goes into the trash in one go.
  await root.click();
  await page.getByRole("button", { name: "Diesen Import rückgängig machen" }).click();
  await page
    .getByRole("dialog", { name: "Import rückgängig machen?" })
    .getByRole("button", { name: "In den Papierkorb" })
    .click();
  await expect(root).toHaveCount(0);
  await expect(tree(page).getByRole("treeitem")).toHaveCount(1);
});

test("a file of an unknown kind is refused before anything is read", async ({ page }) => {
  await page.getByRole("button", { name: "PDF oder Dokument importieren" }).click();
  await dialog(page)
    .locator('input[type="file"]')
    .setInputFiles({
      name: "tabelle.xlsx",
      mimeType: "application/zip",
      buffer: Buffer.from("PK"),
    });
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Diese Dateiart kann nicht importiert werden.",
  );
  await expect(
    dialog(page).getByRole("button", { name: "Importieren", exact: true }),
  ).toBeDisabled();
});
