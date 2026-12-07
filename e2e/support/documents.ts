// Synthetic documents for the import tests (D-28): built here byte by byte, so no foreign file and
// no product's output lands in the repository.
import { createHash } from "node:crypto";
import JSZip from "jszip";

/** A 2×2 PNG (red, green, blue, white). */
export const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR42mP4z8DAAMIM/4EAAB/uBfvxq7p3AAAAAElFTkSuQmCC",
  "base64",
);

/** A PDF literal string in the standard Latin encoding (WinAnsi: "•" is 0x95). */
function text(value: string): string {
  const escaped = value.replace(/[\\()]/g, (char) => `\\${char}`).replace(/•/g, "\x95");
  return `(${escaped})`;
}

function line(font: string, size: number, x: number, y: number, ...parts: string[]): string {
  // Several parts: each one in its font, "F1" regular and "F2" bold, after one another.
  const shown = parts
    .map((part, index) => (index % 2 === 0 ? `/${part} ${size} Tf` : `${text(part)} Tj`))
    .join(" ");
  return `BT /${font} ${size} Tf ${x} ${y} Td ${shown} ET`;
}

function build(objects: (string | Buffer)[]): Buffer {
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
  let length = chunks[0]?.length ?? 0;
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(length);
    const chunk = Buffer.concat([
      Buffer.from(`${index + 1} 0 obj\n`, "latin1"),
      typeof body === "string" ? Buffer.from(body, "latin1") : body,
      Buffer.from("\nendobj\n", "latin1"),
    ]);
    chunks.push(chunk);
    length += chunk.length;
  });
  const xref = [
    "xref",
    `0 ${objects.length + 1}`,
    "0000000000 65535 f ",
    ...offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n `),
    "trailer",
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    "startxref",
    String(length),
    "%%EOF",
    "",
  ].join("\n");
  chunks.push(Buffer.from(xref, "latin1"));
  return Buffer.concat(chunks);
}

function stream(dictionary: string, data: Buffer | string): Buffer {
  const bytes = typeof data === "string" ? Buffer.from(data, "latin1") : data;
  return Buffer.concat([
    Buffer.from(`<< ${dictionary} /Length ${bytes.length} >>\nstream\n`, "latin1"),
    bytes,
    Buffer.from("\nendstream", "latin1"),
  ]);
}

/**
 * Two A4 pages: a title, a paragraph over two lines with a bold word, a list, a numbered list, a
 * table, a picture, a second chapter and a page number at the bottom of each page.
 */
export function samplePdf(): Buffer {
  const first = [
    line("F2", 24, 72, 770, "F2", "Quartalsbericht"),
    line(
      "F1",
      11,
      72,
      730,
      "F1",
      "Dieser Bericht fasst die wichtigsten Zahlen des dritten Quartals zusammen und zeigt,",
    ),
    line(
      "F1",
      11,
      72,
      716.8,
      "F1",
      "wie sich ",
      "F2",
      "Umsatz",
      "F1",
      " und Kosten entwickelt haben.",
    ),
    line("F1", 11, 72, 690, "F1", "•  Erster Punkt"),
    line("F1", 11, 72, 676.8, "F1", "•  Zweiter Punkt"),
    line("F1", 11, 72, 650, "F1", "1. Planung abschließen"),
    line("F1", 11, 72, 636.8, "F1", "2. Team erweitern"),
    line("F2", 11, 72, 600, "F2", "Bereich"),
    line("F2", 11, 250, 600, "F2", "Umsatz"),
    line("F2", 11, 400, 600, "F2", "Kosten"),
    line("F1", 11, 72, 586.8, "F1", "Nord"),
    line("F1", 11, 250, 586.8, "F1", "120"),
    line("F1", 11, 400, 586.8, "F1", "80"),
    line("F1", 11, 72, 573.6, "F1", "Süd"),
    line("F1", 11, 250, 573.6, "F1", "95"),
    line("F1", 11, 400, 573.6, "F1", "70"),
    "q 200 0 0 150 72 380 cm /Im1 Do Q",
    line("F1", 11, 72, 350, "F1", "Unter dem Bild steht dieser Satz."),
    line("F1", 9, 260, 30, "F1", "Seite 1 von 2"),
  ].join("\n");
  const second = [
    line("F2", 16, 72, 770, "F2", "Ausblick"),
    line("F1", 11, 72, 740, "F1", "Im nächsten Quartal wächst das Team."),
    line("F1", 9, 260, 30, "F1", "Seite 2 von 2"),
  ].join("\n");
  const pixels = Buffer.from([
    255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255,
  ]);
  const resources = "<< /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im1 5 0 R >> >>";
  return build([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [6 0 R 7 0 R] /Count 2 >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    stream(
      "/Type /XObject /Subtype /Image /Width 4 /Height 2 /ColorSpace /DeviceRGB /BitsPerComponent 8",
      pixels,
    ),
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${resources} /Contents 8 0 R >>`,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources ${resources} /Contents 9 0 R >>`,
    stream("", Buffer.from(first, "latin1")),
    stream("", Buffer.from(second, "latin1")),
  ]);
}

const DOCX_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const DOCX_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const DOCUMENT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rIdImg" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/bild.png"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
</w:styles>`;

const NS = [
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"',
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"',
  'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"',
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"',
  'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"',
].join(" ");

const run = (value: string, bold = false) =>
  `<w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${value}</w:t></w:r>`;
const cell = (value: string) => `<w:tc><w:p>${run(value)}</w:p></w:tc>`;

const PICTURE = `<w:r><w:drawing><wp:inline><wp:extent cx="1905000" cy="1905000"/><wp:docPr id="1" name="Bild"/>
<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic>
<pic:nvPicPr><pic:cNvPr id="0" name="bild.png"/><pic:cNvPicPr/></pic:nvPicPr>
<pic:blipFill><a:blip r:embed="rIdImg"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic>
</wp:inline></w:drawing></w:r>`;

/** A text document with a heading, bold text, a table and a picture. */
export async function sampleDocx(): Promise<Buffer> {
  const body = [
    `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr>${run("Protokoll")}</w:p>`,
    `<w:p>${run("Wichtig:", true)}${run(" Termin am Freitag.")}</w:p>`,
    `<w:tbl><w:tr>${cell("Name")}${cell("Aufgabe")}</w:tr><w:tr>${cell("Kim")}${cell("Einladung")}</w:tr></w:tbl>`,
    `<w:p>${PICTURE}</w:p>`,
  ].join("");
  const zip = new JSZip();
  zip.file("[Content_Types].xml", DOCX_TYPES);
  zip.file("_rels/.rels", DOCX_RELS);
  zip.file("word/_rels/document.xml.rels", DOCUMENT_RELS);
  zip.file("word/styles.xml", STYLES);
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}</w:body></w:document>`,
  );
  zip.file("word/media/bild.png", TINY_PNG);
  return zip.generateAsync({ type: "nodebuffer" });
}

/** A note export with two notes: tasks, a picture and a tag; and a short text. */
export function sampleEnex(): string {
  const hash = createHash("md5").update(TINY_PNG).digest("hex");
  const note = (title: string, content: string, extra = "") =>
    `<note><title>${title}</title><content><![CDATA[<?xml version="1.0" encoding="UTF-8"?><en-note>${content}</en-note>]]></content>${extra}</note>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    "<en-export>",
    note(
      "Einkauf",
      `<div><en-todo checked="true"/>Milch</div><div><en-todo/>Brot</div><div><en-media type="image/png" hash="${hash}"/></div>`,
      `<tag>Haushalt</tag><resource><data encoding="base64">${TINY_PNG.toString("base64")}</data><mime>image/png</mime></resource>`,
    ),
    note("Idee", "<div><b>Fett</b> und normal.</div>"),
    "</en-export>",
  ].join("\n");
}
