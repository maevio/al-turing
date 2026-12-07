// Which files can become page content, by their extension. Kept apart from the converters so the
// dialogs can offer the file types without loading any of them.

export type DocumentKind = "pdf" | "docx" | "html" | "mht" | "markdown" | "text" | "enex";

const EXTENSIONS: Record<string, DocumentKind> = {
  pdf: "pdf",
  docx: "docx",
  html: "html",
  htm: "html",
  xhtml: "html",
  mht: "mht",
  mhtml: "mht",
  md: "markdown",
  markdown: "markdown",
  txt: "text",
  text: "text",
  enex: "enex",
};

/** The file types offered in the file dialog. */
export const DOCUMENT_ACCEPT = Object.keys(EXTENSIONS)
  .map((extension) => `.${extension}`)
  .join(",");

/** Largest file that is read (PDFs with many scans can be big; everything is held in memory). */
export const DOCUMENT_LIMIT = 512 * 1024 * 1024;

export function documentKind(name: string): DocumentKind | null {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  return EXTENSIONS[extension] ?? null;
}

/** The name of a file without its extension: the title of what it becomes. */
export function titleOf(name: string): string {
  return name.replace(/\.[^.]+$/, "").trim();
}

export type DocumentErrorCode =
  | "unknownType"
  | "tooLarge"
  | "unreadable"
  | "password"
  | "wrongPassword"
  | "storage";

/** A file that cannot become content; the code says why, in words for the dialog. */
export class DocumentError extends Error {
  constructor(
    readonly code: DocumentErrorCode,
    cause?: unknown,
  ) {
    super(code, { cause });
    this.name = "DocumentError";
  }
}
