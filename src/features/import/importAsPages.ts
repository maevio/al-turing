// A file taken over outside a page (the import chooser): it becomes a new page; a note export with
// several notes becomes a page with the report and one subpage per note, which the import's undo
// puts into the trash together (IO-10, ImportRootBar). The tags of a note go with its page (D-144).
import type { NewPageOptions } from "../workspace/WorkspaceProvider";
import { escapeHtml } from "./documents/pdfLayout";
import type { DocumentResult, ImportedPart } from "./documents/readDocument";

export interface PageMaker {
  createPage: (parentId: string | null, options?: NewPageOptions) => Promise<string>;
}

export interface ImportTexts {
  /** Title of the page holding several notes. */
  rootTitle: string;
  /** Its content: how many pages came from where. */
  report: string;
}

export async function importAsPages(
  result: DocumentResult,
  workspace: PageMaker,
  texts: ImportTexts,
): Promise<string> {
  // The editor's HTML import loads only now (it is large and not needed at the start).
  const { fillWithPart } = await import("../editor/documentImport");
  const [only] = result.parts;
  if (result.parts.length === 1 && only) {
    return workspace.createPage(null, {
      title: only.title,
      open: true,
      fill: fillWithPart(only),
      tags: only.tags,
    });
  }
  const report: ImportedPart = {
    title: texts.rootTitle,
    content: { kind: "html", html: `<p>${escapeHtml(texts.report)}</p>` },
    files: [],
  };
  // Opened at once; the notes then appear below it one by one.
  const root = await workspace.createPage(null, {
    title: texts.rootTitle,
    open: true,
    importRoot: true,
    fill: fillWithPart(report),
  });
  for (const part of result.parts) {
    await workspace.createPage(root, {
      title: part.title,
      open: false,
      fill: fillWithPart(part),
      tags: part.tags,
    });
  }
  return root;
}
