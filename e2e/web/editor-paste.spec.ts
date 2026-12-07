import { expect, type Page, test } from "@playwright/test";

// Table-driven tests for the paste rules (BH-CP-…), undo steps (BH-UR-…) and select all (BH-SEL-04).

async function newPage(page: Page, title: string) {
  await page
    .getByRole("navigation", { name: "Seitenleiste" })
    .getByRole("button", { name: "Neue Seite" })
    .click();
  const input = page.getByRole("textbox", { name: "Neuer Titel" });
  await input.fill(title);
  await input.press("Enter");
}

const editor = (page: Page) =>
  page.getByRole("region", { name: "Seiteninhalt" }).locator(".bn-editor");

/** Blocks as "depth:type:text"; a heading also shows its level, e.g. "0:heading2:Titel". */
function lines(page: Page) {
  return editor(page)
    .locator(".bn-block-outer")
    .evaluateAll((outers) =>
      outers.map((outer) => {
        let depth = -1;
        for (let node: Element | null = outer; node; node = node.parentElement) {
          if (node.classList.contains("bn-block-group")) depth++;
        }
        const content = outer.querySelector(":scope > .bn-block > .bn-block-content");
        const type = content?.getAttribute("data-content-type") ?? "";
        const level = content?.querySelector("h1, h2, h3")?.tagName.slice(1) ?? "";
        // A code block's text is its code, not the names in its language picker.
        const text = (content?.querySelector("pre > code") ?? content)?.textContent ?? "";
        return `${depth}:${type}${type === "heading" ? level : ""}:${text}`;
      }),
    );
}

type Clipboard = Record<string, string>;

/** Dispatches a paste the way the system does, with the given clipboard formats. */
async function paste(page: Page, clipboard: Clipboard) {
  await page.evaluate((formats) => {
    const transfer = new DataTransfer();
    for (const [type, value] of Object.entries(formats)) transfer.setData(type, value);
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
  }, clipboard);
}

/** Copies the current selection the way the system does and returns the clipboard formats. */
async function copy(page: Page): Promise<Clipboard> {
  return page.evaluate(() => {
    const transfer = new DataTransfer();
    document.activeElement?.dispatchEvent(
      new ClipboardEvent("copy", { clipboardData: transfer, bubbles: true, cancelable: true }),
    );
    return Object.fromEntries(transfer.types.map((type) => [type, transfer.getData(type)]));
  });
}

async function undo(page: Page) {
  await page.keyboard.press("ControlOrMeta+z");
}

/** Undo merges changes within 0.5 s; tests wait so that set-up typing is a step of its own. */
const pause = (page: Page) => page.waitForTimeout(700);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("ui.language", "de");
    localStorage.removeItem("ui.sidebar.expanded");
  });
  await page.goto("/");
  await expect(page.getByText("Noch keine Seiten.")).toBeVisible();
  await newPage(page, "Einfügen");
  await editor(page).click();
});

interface PasteCase {
  rule: string;
  /** Typed before pasting (keys pressed with page.keyboard.type/press). */
  before?: (page: Page) => Promise<void>;
  clipboard: Clipboard;
  expected: string[];
}

const BROWSER_HTML = `
<meta charset="utf-8"><h1>Titel</h1>
<p style="font-family: Fantasy; color: red; font-size: 40px">Ein <strong>fetter</strong>, <em>kursiver</em>,
<s>alter</s> <a href="https://example.org/">Link</a>.</p>
<ul><li>Eins<ul><li>Unter</li></ul></li><li>Zwei</li></ul>
<ol><li>Erstens</li></ol>
<blockquote>Zitat</blockquote>
<pre><code>let x = 1;</code></pre>
<table><tr><td>A</td><td>B</td></tr></table>
<script>window.__pasted = "script"</script>
<iframe src="https://example.org/frame"></iframe>
<form><input value="Formular"></form>
<p onclick="window.__pasted = 'handler'">Ende</p>`;

const WORD_HTML = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body>
<h1>Bericht</h1>
<p class=MsoListParagraphCxSpFirst style='margin-left:36pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol;mso-list:Ignore'>·<span style='font:7pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>Punkt A<o:p></o:p></p>
<p class=MsoListParagraphCxSpMiddle style='margin-left:72pt;mso-list:l0 level2 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>o<span>&nbsp;</span></span><![endif]>Unterpunkt<o:p></o:p></p>
<p class=MsoListParagraphCxSpLast style='margin-left:36pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>·<span>&nbsp;</span></span><![endif]>Punkt B<o:p></o:p></p>
<p class=MsoNormal>Danach<o:p></o:p></p>
<p class=MsoListParagraph style='mso-list:l1 level1 lfo2'><![if !supportLists]><span style='mso-list:Ignore'>1.<span>&nbsp;</span></span><![endif]>Schritt eins<o:p></o:p></p>
</body></html>`;

const cases: PasteCase[] = [
  {
    rule: "BH-CP-03 HTML from a browser becomes blocks; styles, scripts, frames and forms go",
    clipboard: { "text/html": BROWSER_HTML, "text/plain": "# kein Markdown\n- bitte" },
    expected: [
      "0:heading1:Titel",
      "0:paragraph:Ein fetter, kursiver, alter Link.",
      "0:bulletListItem:Eins",
      "1:bulletListItem:Unter",
      "0:bulletListItem:Zwei",
      "0:numberedListItem:Erstens",
      "0:quote:Zitat",
      "0:codeBlock:let x = 1;",
      "0:table:AB",
      "0:paragraph:Ende",
    ],
  },
  {
    rule: "BH-CP-07 word processor lists become nested lists without typed bullets",
    clipboard: { "text/html": WORD_HTML, "text/plain": "Bericht" },
    expected: [
      "0:heading1:Bericht",
      "0:bulletListItem:Punkt A",
      "1:bulletListItem:Unterpunkt",
      "0:bulletListItem:Punkt B",
      "0:paragraph:Danach",
      "0:numberedListItem:Schritt eins",
    ],
  },
  {
    rule: "BH-CP-08 tab-separated text becomes a table",
    clipboard: { "text/plain": "Name\tAlter\nAnna\t31\nBen\t28\n" },
    expected: ["0:table:NameAlterAnna31Ben28"],
  },
  {
    rule: "BH-CP-11 text pasted into a code block stays raw",
    before: async (page) => {
      await page.keyboard.type("``` ");
    },
    clipboard: { "text/plain": "  a\tb\n\n# keine Überschrift\n  c" },
    expected: ["0:codeBlock:  a\tb\n\n# keine Überschrift\n  c"],
  },
  {
    rule: "BH-CP-13 several blocks pasted into the middle of a paragraph join its two halves",
    before: async (page) => {
      await page.keyboard.type("AnfangEnde");
      await pause(page);
      for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
      // The editor picks up caret moves asynchronously.
      await page.waitForTimeout(150);
    },
    clipboard: {
      "text/html": "<p>eins</p><p>zwei</p><p>drei</p>",
      "text/plain": "eins\nzwei\ndrei",
    },
    expected: ["0:paragraph:Anfangeins", "0:paragraph:zwei", "0:paragraph:dreiEnde"],
  },
  {
    rule: "BH-CP-12 a single address pasted onto selected text makes it a link",
    before: async (page) => {
      await page.keyboard.type("Webseite");
      await editor(page).getByText("Webseite").dblclick();
      await expect(page.getByRole("button", { name: /Link erstellen/ })).toBeVisible();
    },
    clipboard: { "text/plain": "https://example.org/" },
    expected: ["0:paragraph:Webseite"],
  },
];

for (const item of cases) {
  test(item.rule, async ({ page }) => {
    await item.before?.(page);
    await paste(page, item.clipboard);
    await expect.poll(() => lines(page)).toEqual(item.expected);
  });
}

test("BH-CP-03 extra checks: formatting kept, nothing executed or embedded", async ({ page }) => {
  await paste(page, { "text/html": BROWSER_HTML });
  await expect(editor(page).locator("strong")).toHaveText("fetter");
  await expect(editor(page).locator("em")).toHaveText("kursiver");
  await expect(editor(page).locator("s")).toHaveText("alter");
  await expect(editor(page).locator('a[href="https://example.org/"]')).toHaveText("Link");
  await expect(editor(page).locator("script, iframe, form, input, [onclick]")).toHaveCount(0);
  expect(await page.evaluate(() => (window as { __pasted?: string }).__pasted)).toBeUndefined();
  const styled = editor(page).locator(
    "[style*='Fantasy'], [style*='font-size: 40px'], [style*='color: red']",
  );
  await expect(styled).toHaveCount(0);
});

test("BH-CP-12 link on selected text", async ({ page }) => {
  await page.keyboard.type("Webseite");
  await editor(page).getByText("Webseite").dblclick();
  await expect(page.getByRole("button", { name: /Link erstellen/ })).toBeVisible();
  await paste(page, { "text/plain": "https://example.org/" });
  await expect(editor(page).locator('a[href="https://example.org/"]')).toHaveText("Webseite");
});

test("BH-CP-18 images with web addresses are kept but never loaded", async ({ page }) => {
  const external: string[] = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("http://localhost:1420")) external.push(request.url());
  });
  await paste(page, { "text/html": '<p>Bild:</p><img src="https://example.org/bild.png">' });
  await expect(editor(page).locator("[data-content-type=image]")).toHaveCount(1);
  await page.waitForTimeout(500);
  expect(external).toEqual([]);
});

test("BH-CP-09 paste as plain text: no formatting, every line a paragraph", async ({ page }) => {
  await page.evaluate(() => {
    const mac = /Mac/.test(navigator.platform);
    document.activeElement?.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "V",
        code: "KeyV",
        shiftKey: true,
        metaKey: mac,
        ctrlKey: !mac,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await paste(page, {
    "text/html": "<h1>Titel</h1><p><b>fett</b></p>",
    "text/plain": "# Titel\nfett",
  });
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:# Titel", "0:paragraph:fett"]);
  await expect(editor(page).locator("strong, b")).toHaveCount(0);
});

test("BH-CP-10 Markdown text becomes blocks; the first undo brings back the raw text", async ({
  page,
}) => {
  await page.keyboard.type("Vorher");
  await page.keyboard.press("Enter");
  await pause(page);
  await paste(page, { "text/plain": "# Überschrift\n\n- eins\n- zwei" });
  await expect
    .poll(() => lines(page))
    .toEqual([
      "0:paragraph:Vorher",
      "0:heading1:Überschrift",
      "0:bulletListItem:eins",
      "0:bulletListItem:zwei",
    ]);
  await undo(page);
  await expect
    .poll(() => lines(page))
    .toEqual([
      "0:paragraph:Vorher",
      "0:paragraph:# Überschrift",
      "0:paragraph:- eins",
      "0:paragraph:- zwei",
    ]);
  await undo(page);
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:Vorher", "0:paragraph:"]);
});

test("BH-CP-01 copying inside the app keeps types and nesting; copies get new ids", async ({
  page,
}) => {
  await page.keyboard.type("## Kapitel");
  await page.keyboard.press("Enter");
  await page.keyboard.type("- Punkt");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Unter");
  await page.keyboard.press("Tab");
  await pause(page);
  const block = (text: string) => editor(page).locator(".bn-block-content", { hasText: text });
  const endOf = async (text: string) => {
    const box = await block(text).boundingBox();
    if (!box) throw new Error(`block "${text}" not visible`);
    return { x: box.width - 4, y: box.height / 2 };
  };
  await block("Kapitel").click({ position: { x: 2, y: 8 } });
  await block("Unter").click({ position: await endOf("Unter"), modifiers: ["Shift"] });
  // The editor picks up the new selection asynchronously.
  await expect
    .poll(() => page.evaluate(() => window.getSelection()?.toString() ?? ""))
    .toContain("Unter");
  await page.waitForTimeout(150);
  const clipboard = await copy(page);
  expect(Object.keys(clipboard)).toEqual(
    expect.arrayContaining(["blocknote/html", "text/html", "text/plain"]),
  );
  // To the end of the selection by key: a click there could land on the formatting toolbar above the
  // selection. The editor takes the collapsed selection over with the browser's next selection event,
  // and only then may Enter come (else it would replace the whole selection): the toolbar leaving is
  // the sign.
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".bn-formatting-toolbar")).toHaveCount(0);
  // New empty paragraph at the top level: outdent the new list item, then turn it into a paragraph.
  await page.keyboard.press("Enter");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Backspace");
  await paste(page, clipboard);
  const copied = ["0:heading2:Kapitel", "0:bulletListItem:Punkt", "1:bulletListItem:Unter"];
  await expect.poll(() => lines(page)).toEqual([...copied, ...copied]);
  const ids = await editor(page)
    .locator(".bn-block-outer")
    .evaluateAll((outers) => outers.map((outer) => outer.getAttribute("data-id")));
  expect(new Set(ids).size).toBe(ids.length);
});

test("BH-UR-09 a paste is one undo step of its own", async ({ page }) => {
  await page.keyboard.type("abc");
  await paste(page, { "text/plain": "XYZ" });
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:abcXYZ"]);
  await undo(page);
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:abc"]);
});

test("BH-UR-08 the first undo after a Markdown shortcut only undoes the conversion", async ({
  page,
}) => {
  await page.keyboard.type("#");
  await page.keyboard.type(" Titel");
  await expect.poll(() => lines(page)).toEqual(["0:heading1:Titel"]);
  await undo(page);
  await expect.poll(() => lines(page)).toEqual(["0:heading1:"]);
  await undo(page);
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:# "]);
});

test("BH-UR-02 typing after a cursor jump is a step of its own", async ({ page }) => {
  await page.keyboard.type("Eins");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Zwei");
  await pause(page);
  await editor(page)
    .getByText("Eins")
    .click({ position: { x: 1, y: 5 } });
  await page.keyboard.type("A");
  await editor(page)
    .getByText("Zwei")
    .click({ position: { x: 1, y: 5 } });
  await page.keyboard.type("B");
  await undo(page);
  await expect.poll(() => lines(page)).toEqual(["0:paragraph:AEins", "0:paragraph:Zwei"]);
});

test("BH-SEL-04 select all: first the block's text, then the whole page", async ({ page }) => {
  await page.keyboard.type("Eins");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Zwei");
  const selected = () => page.evaluate(() => window.getSelection()?.toString() ?? "");
  await page.keyboard.press("ControlOrMeta+a");
  await expect.poll(selected).toBe("Zwei");
  await page.keyboard.press("ControlOrMeta+a");
  await expect.poll(selected).toContain("Eins");
  await expect.poll(selected).toContain("Zwei");
});
