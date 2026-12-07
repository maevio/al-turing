import { describe, expect, it } from "vitest";
import {
  layoutPdf,
  type PdfFont,
  type PdfImage,
  type PdfPage,
  type PdfTextItem,
} from "./pdfLayout";

// Synthetic pages: an A4 page in points, text from x = 72 with an average glyph half as wide as the
// font size, body text at 11 pt with a line every 13.2 pt.
const REGULAR: PdfFont = { bold: false, italic: false, mono: false };
const LEFT = 72;
const STEP = 13.2;
const LONG =
  "Dieser Satz ist so lang, dass er fast die ganze Breite der Seite füllt und dann umbricht";

function item(
  text: string,
  y: number,
  options: { x?: number; size?: number; font?: Partial<PdfFont>; href?: string } = {},
): PdfTextItem {
  const size = options.size ?? 11;
  return {
    text,
    x: options.x ?? LEFT,
    y,
    width: text.length * size * 0.5,
    size,
    font: { ...REGULAR, ...options.font },
    href: options.href,
  };
}

/** Pieces of one line written one after the other. */
function pieces(y: number, parts: [string, Partial<PdfFont>?, string?][], x = LEFT): PdfTextItem[] {
  let at = x;
  return parts.map(([text, font, href]) => {
    const piece = item(text, y, { x: at, font, href });
    at += piece.width;
    return piece;
  });
}

function page(items: PdfTextItem[], images: PdfImage[] = []): PdfPage {
  return { width: 595, height: 842, items, images };
}

function html(pages: PdfPage[]): string {
  return layoutPdf(pages).html;
}

describe("layoutPdf", () => {
  it("finds headings by size and paragraphs by line spacing and short last lines", () => {
    const result = html([
      page([
        item("Projektbericht", 100, { size: 24 }),
        item("Kapitel eins", 130, { size: 16 }),
        item(LONG, 160),
        item("in die nächste Zeile.", 160 + STEP),
        item(LONG, 160 + 2 * STEP),
        item("und endet hier.", 160 + 3 * STEP),
      ]),
    ]);
    expect(result).toBe(
      [
        "<h1>Projektbericht</h1>",
        "<h2>Kapitel eins</h2>",
        `<p>${LONG} in die nächste Zeile.</p>`,
        `<p>${LONG} und endet hier.</p>`,
      ].join("\n"),
    );
  });

  it("keeps bold, italic, code and links inside a line", () => {
    const result = html([
      page(
        pieces(100, [
          ["Das ist "],
          ["wichtig", { bold: true }],
          [" und "],
          ["kursiv", { italic: true }],
          [", siehe "],
          ["Beispiel", {}, "https://example.org"],
          [" und "],
          ["npm test", { mono: true }],
          ["."],
        ]),
      ),
    ]);
    expect(result).toBe(
      '<p>Das ist <strong>wichtig</strong> und <em>kursiv</em>, siehe <a href="https://example.org">Beispiel</a> und <code>npm test</code>.</p>',
    );
  });

  it("turns bullets, numbers and boxes into lists, nested by the bullets' position", () => {
    const result = html([
      page([
        item("Zu tun:", 100),
        ...pieces(100 + STEP, [["•"], [" Erster Punkt"]]),
        ...pieces(100 + 2 * STEP, [["•"], [" Unterpunkt"]], LEFT + 18),
        ...pieces(100 + 3 * STEP, [["•"], [" Zweiter Punkt"]]),
        item("3. Drei", 100 + 5 * STEP),
        item("4. Vier", 100 + 6 * STEP),
        item("☑ Erledigt", 100 + 8 * STEP),
        item("☐ Offen", 100 + 9 * STEP),
      ]),
    ]);
    expect(result).toBe(
      [
        "<p>Zu tun:</p>",
        "<ul><li>Erster Punkt<ul><li>Unterpunkt</li></ul></li><li>Zweiter Punkt</li></ul>" +
          '<ol start="3"><li>Drei</li><li>Vier</li></ol>' +
          '<ul><li><input type="checkbox" checked>Erledigt</li><li><input type="checkbox">Offen</li></ul>',
      ].join("\n"),
    );
  });

  it("does not take a date at the start of a wrapped line for a list", () => {
    const result = html([
      page([item(`${LONG} am`, 100), item("15. November ging es weiter.", 100 + STEP)]),
    ]);
    expect(result).toBe(`<p>${LONG} am 15. November ging es weiter.</p>`);
  });

  it("joins hyphenated words but keeps the hyphen before 'und'", () => {
    const result = html([
      page([
        item(`${LONG} Zusammen-`, 100),
        item("arbeit mit der Haus-", 100 + STEP),
        item("und Gartenarbeit.", 100 + 2 * STEP),
      ]),
    ]);
    expect(result).toBe(`<p>${LONG} Zusammenarbeit mit der Haus- und Gartenarbeit.</p>`);
  });

  it("turns lines whose pieces line up in columns into a table with a header", () => {
    const row = (y: number, cells: string[], bold = false) =>
      cells.map((text, index) => item(text, y, { x: LEFT + index * 150, font: { bold } }));
    const result = html([
      page([
        ...row(100, ["Name", "Menge", "Preis"], true),
        ...row(100 + STEP, ["Äpfel", "3", "2,50 €"]),
        ...row(100 + 2 * STEP, ["Birnen", "5", "4,00 €"]),
      ]),
    ]);
    expect(result).toBe(
      "<table><tbody>" +
        "<tr><th><strong>Name</strong></th><th><strong>Menge</strong></th><th><strong>Preis</strong></th></tr>" +
        "<tr><td>Äpfel</td><td>3</td><td>2,50 €</td></tr>" +
        "<tr><td>Birnen</td><td>5</td><td>4,00 €</td></tr>" +
        "</tbody></table>",
    );
  });

  it("leaves out repeated headers, footers and page numbers", () => {
    const pages = [1, 2, 3].map((number) =>
      page([
        item("Firma Beispiel – Vertraulich", 40),
        item(`Inhalt der Seite ${number}.`, 100),
        item(`Seite ${number} von 3`, 810),
      ]),
    );
    expect(html(pages)).toBe(
      [
        "<p>Inhalt der Seite 1.</p>",
        "<p>Inhalt der Seite 2.</p>",
        "<p>Inhalt der Seite 3.</p>",
      ].join("\n"),
    );
  });

  it("carries a sentence on across a page break", () => {
    const result = html([
      page([item(LONG, 700), item(`${LONG} und dann`, 700 + STEP)]),
      page([item("ging es auf der nächsten Seite weiter.", 100)]),
    ]);
    expect(result).toBe(`<p>${LONG} ${LONG} und dann ging es auf der nächsten Seite weiter.</p>`);
  });

  it("keeps centered and right-aligned lines apart", () => {
    const centered = "Zentriert";
    const right = "Rechtsbündig";
    const result = html([
      page([
        item(LONG, 100),
        item(LONG, 100 + STEP),
        item(centered, 100 + 3 * STEP, { x: LEFT + ((LONG.length - centered.length) * 5.5) / 2 }),
        item(right, 100 + 5 * STEP, { x: LEFT + LONG.length * 5.5 - right.length * 5.5 }),
      ]),
    ]);
    expect(result).toContain('<p style="text-align: center">Zentriert</p>');
    expect(result).toContain('<p style="text-align: right">Rechtsbündig</p>');
  });

  it("keeps code in monospace as a code block with its indentation", () => {
    const mono = { mono: true };
    const result = html([
      page([
        item(LONG, 100),
        item("function eins() {", 140, { size: 10, font: mono }),
        item("return 1;", 152, { x: LEFT + 12, size: 10, font: mono }),
        item("}", 164, { size: 10, font: mono }),
      ]),
    ]);
    expect(result).toBe(
      `<p>${LONG}</p>\n<pre><code>function eins() {\n  return 1;\n}</code></pre>`,
    );
  });

  it("puts pictures between the paragraphs and leaves out tiny and repeated ones", () => {
    const logo = (index: number): PdfImage => ({
      index,
      key: "logo",
      x0: 480,
      y0: 20,
      x1: 560,
      y1: 60,
    });
    const pages = [
      page(
        [item("Vor dem Bild.", 100), item("Nach dem Bild.", 400)],
        [
          logo(0),
          { index: 1, key: "foto", x0: LEFT, y0: 130, x1: LEFT + 300, y1: 330 },
          { index: 2, key: "strich", x0: LEFT, y0: 360, x1: LEFT + 8, y1: 364 },
        ],
      ),
      page([item("Zweite Seite.", 100)], [logo(3)]),
      page([item("Dritte Seite.", 100)], [logo(4)]),
    ];
    const result = layoutPdf(pages);
    expect(result.images).toEqual([1]);
    expect(result.html.split("\n").slice(0, 3)).toEqual([
      "<p>Vor dem Bild.</p>",
      expect.stringMatching(/^<img src="pdf-image:1" alt="" width="\d+">$/),
      "<p>Nach dem Bild.</p>",
    ]);
  });

  it("reports pages without text", () => {
    const result = layoutPdf([
      page([item("Text.", 100)]),
      page([], [{ index: 0, key: "scan", x0: 0, y0: 0, x1: 595, y1: 842 }]),
    ]);
    expect(result.pagesWithoutText).toEqual([2]);
    expect(result.images).toEqual([0]);
  });

  it("escapes markup in the text", () => {
    expect(html([page([item("a < b & <script>", 100)])])).toBe(
      "<p>a &lt; b &amp; &lt;script&gt;</p>",
    );
  });
});
