// One entry for every file that can become page content (docs/IMPORT.md): PDF, Word, web pages and
// web archives, Markdown and text, note exports. Each format is turned into clean HTML (or Markdown)
// that the editor then takes in like a paste, so the result looks as if it had been typed. Pictures
// are stored in the attachment store first and referred to by their address.
import { attachmentHash, uploadFile } from "../../editor/attachments";
import { cleanHtml, dataUrlBlob } from "./cleanHtml";
import { docxToHtml } from "./docx";
import { readEnex } from "./enex";
import { splitFrontMatter, yamlBlock } from "./frontMatter";
import { DOCUMENT_LIMIT, DocumentError, documentKind, titleOf } from "./kinds";
import { archivePart, readWebArchive } from "./mht";
import { escapeHtml } from "./pdfLayout";
import type { PdfMode } from "./pdfReader";

export interface AttachedFile {
  address: string;
  name: string;
}

/** One page's worth of content: a file, or one note of a note export. */
export interface ImportedPart {
  title: string;
  content: { kind: "html"; html: string } | { kind: "markdown"; text: string };
  /** Files to attach at the end (the original PDF, files of a note). */
  files: AttachedFile[];
  /** Names of its tags (D-144), from a note or the front matter of a Markdown file. */
  tags?: string[];
}

export type DocumentFinding =
  | { code: "scanned"; pages: number[] }
  | { code: "encrypted"; title: string }
  | { code: "missingPictures"; count: number };

export interface DocumentResult {
  parts: ImportedPart[];
  findings: DocumentFinding[];
}

export interface DocumentOptions {
  pdfMode: PdfMode;
  /** Attaches the original file (PDF) after its content. */
  keepOriginal: boolean;
  password?: string;
}

export interface DocumentHooks {
  progress?(done: number, total: number): void;
  signal?: AbortSignal;
}

/** Stores a file in the attachment store; the address and the content hash come back. */
async function store(blob: Blob, name: string): Promise<{ address: string; key: string }> {
  try {
    const address = await uploadFile(new File([blob], name, { type: blob.type }));
    return { address, key: attachmentHash(address) ?? address };
  } catch (error) {
    // Saving failed: that is said as such, never hidden behind "file not readable".
    throw new DocumentError("storage", error);
  }
}

/** Errors of a converter: those of saving and cancelling stay, everything else means unreadable. */
function unreadable(error: unknown, signal?: AbortSignal): never {
  if (error instanceof DocumentError || signal?.aborted) throw error;
  throw new DocumentError("unreadable", error);
}

/**
 * Pictures in HTML: embedded ones are stored, web addresses stay (never loaded), others go.
 * `stored`: addresses this import has stored itself already (the pictures of a text document).
 */
function pictureResolver(resolve?: (src: string) => Blob | null, stored?: Set<string>) {
  let missing = 0;
  return {
    get missing() {
      return missing;
    },
    async image(src: string): Promise<string | null> {
      if (/^https?:/i.test(src) || stored?.has(src)) return src;
      const blob = src.startsWith("data:") ? dataUrlBlob(src) : (resolve?.(src) ?? null);
      if (!blob?.type.startsWith("image/")) {
        missing++;
        return null;
      }
      const extension = blob.type.split("/")[1] ?? "png";
      return (await store(blob, `bild.${extension}`)).address;
    },
  };
}

function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Older exports and text files are often in the Windows code page.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Plain text: paragraphs at blank lines, single line breaks kept. */
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** Reads one file into page content. */
export async function readDocument(
  file: File,
  options: DocumentOptions,
  hooks: DocumentHooks = {},
): Promise<DocumentResult> {
  const kind = documentKind(file.name);
  if (!kind) throw new DocumentError("unknownType");
  if (file.size > DOCUMENT_LIMIT) throw new DocumentError("tooLarge");
  const title = titleOf(file.name);
  const findings: DocumentFinding[] = [];
  const bytes = await file.arrayBuffer();
  hooks.signal?.throwIfAborted();
  const original = async (): Promise<AttachedFile[]> =>
    options.keepOriginal
      ? [{ address: (await store(file, file.name)).address, name: file.name }]
      : [];
  const single = (
    content: ImportedPart["content"],
    files: AttachedFile[] = [],
  ): DocumentResult => ({
    parts: [{ title, content, files }],
    findings,
  });

  switch (kind) {
    case "pdf": {
      const { PdfPasswordError, readPdf } = await import("./pdfReader");
      const result = await readPdf(
        new Uint8Array(bytes),
        { mode: options.pdfMode, password: options.password, name: title },
        { storeImage: store, progress: hooks.progress, signal: hooks.signal },
      ).catch((error: unknown) => {
        if (error instanceof PdfPasswordError)
          throw new DocumentError(error.wrong ? "wrongPassword" : "password");
        unreadable(error, hooks.signal);
      });
      if (result.pagesWithoutText.length > 0)
        findings.push({ code: "scanned", pages: result.pagesWithoutText });
      return single({ kind: "html", html: result.html }, await original());
    }
    case "docx": {
      const stored = new Set<string>();
      const result = await docxToHtml(bytes, async (image, name) => {
        const { address } = await store(image, name);
        stored.add(address);
        return address;
      }).catch((error: unknown) => unreadable(error, hooks.signal));
      const pictures = pictureResolver(undefined, stored);
      const html = await cleanHtml(result.html, pictures);
      if (pictures.missing > 0) findings.push({ code: "missingPictures", count: pictures.missing });
      return single({ kind: "html", html });
    }
    case "html": {
      const pictures = pictureResolver();
      const html = await cleanHtml(decodeText(bytes), pictures);
      if (pictures.missing > 0) findings.push({ code: "missingPictures", count: pictures.missing });
      return single({ kind: "html", html });
    }
    case "mht": {
      const archive = readWebArchive(new Uint8Array(bytes));
      if (!archive) throw new DocumentError("unreadable");
      const pictures = pictureResolver((src) => archivePart(archive, src));
      const html = await cleanHtml(archive.html, pictures);
      if (pictures.missing > 0) findings.push({ code: "missingPictures", count: pictures.missing });
      return single({ kind: "html", html });
    }
    case "markdown": {
      const text = decodeText(bytes);
      // Front matter gives the page its tags; its other fields stay text at the start (D-144).
      const matter = splitFrontMatter(text);
      if (!matter) return single({ kind: "markdown", text });
      const fields = matter.rest === null ? "" : yamlBlock(matter.rest);
      const content = { kind: "markdown" as const, text: fields + matter.body };
      return { parts: [{ title, content, files: [], tags: matter.tags }], findings };
    }
    case "text":
      return single({ kind: "html", html: textToHtml(decodeText(bytes)) });
    case "enex":
      return readNotes(decodeText(bytes), hooks, findings);
  }
}

async function readNotes(
  xml: string,
  hooks: DocumentHooks,
  findings: DocumentFinding[],
): Promise<DocumentResult> {
  const notes = readEnex(xml);
  if (!notes) throw new DocumentError("unreadable");
  const parts: ImportedPart[] = [];
  let missing = 0;
  for (const [index, note] of notes.entries()) {
    hooks.signal?.throwIfAborted();
    const pictures = pictureResolver((src) =>
      src.startsWith("enex:") ? (note.pictures.get(src.slice(5))?.blob ?? null) : null,
    );
    const html = await cleanHtml(note.html, pictures);
    missing += pictures.missing;
    const files: AttachedFile[] = [];
    for (const file of note.files) {
      const name = file.name || "datei";
      files.push({ address: (await store(file.blob, name)).address, name });
    }
    if (note.encrypted) findings.push({ code: "encrypted", title: note.title });
    parts.push({ title: note.title, content: { kind: "html", html }, files, tags: note.tags });
    hooks.progress?.(index + 1, notes.length);
  }
  if (missing > 0) findings.push({ code: "missingPictures", count: missing });
  return { parts, findings };
}
