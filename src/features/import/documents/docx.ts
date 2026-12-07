// Word documents (.docx, Office Open XML, IO-08) with mammoth (D-117), loaded only when needed.
// mammoth writes semantic HTML – headings from paragraph styles, lists, tables, links, footnotes,
// pictures – and leaves out the look (fonts, colours), which is what a page should take over.

export interface DocxResult {
  html: string;
}

/** Paragraph styles beyond mammoth's own list; style names are matched without case. */
const STYLE_MAP = [
  "u => u",
  "p[style-name='Title'] => h1:fresh",
  "p[style-name='Subtitle'] => h2:fresh",
  "p[style-name='Titel'] => h1:fresh",
  "p[style-name='Untertitel'] => h2:fresh",
  "p[style-name='Quote'] => blockquote:fresh",
  "p[style-name='Zitat'] => blockquote:fresh",
  "p[style-name='Intense Quote'] => blockquote:fresh",
];

type Mammoth = typeof import("mammoth");

/** Converts a Word document; pictures go through `storeImage` and come back as addresses. */
export async function docxToHtml(
  bytes: ArrayBuffer,
  storeImage: (image: Blob, name: string) => Promise<string | null>,
): Promise<DocxResult> {
  const module = (await import("mammoth")) as Mammoth & { default?: Mammoth };
  const mammoth = module.default ?? module;
  let count = 0;
  const result = await mammoth.convertToHtml(
    { arrayBuffer: bytes },
    {
      styleMap: STYLE_MAP,
      convertImage: mammoth.images.imgElement(async (image) => {
        const data = await image.readAsArrayBuffer();
        count++;
        const extension = image.contentType.split("/")[1] ?? "bin";
        const address = await storeImage(
          new Blob([data], { type: image.contentType }),
          `bild-${count}.${extension}`,
        );
        return { src: address ?? "" };
      }),
    },
  );
  return { html: result.value };
}
