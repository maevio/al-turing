// Saving a page as a template and making a page from one (D-108, docs/TEMPLATES.md §3–4). The source
// document is held while its content is copied; the copy is stored before the new entry appears.
import * as Y from "yjs";
import { documents } from "../../core/ydoc";
import type { PageRecord } from "../workspace/tree";
import type { WorkspaceContextValue } from "../workspace/WorkspaceProvider";
import { copyCanvas, copyPage, type TextChange } from "./copy";

export type TemplateKind = "flow" | "canvas";

/** Block pages and canvases can become templates; collections not (docs/TEMPLATES.md §3). */
export function canBeTemplate(page: PageRecord): boolean {
  return page.kind === "flow" || page.kind === "canvas";
}

async function withSource<T>(id: string, use: (source: Y.Doc) => Promise<T>): Promise<T> {
  const source = await documents.acquire(id);
  try {
    return await use(source);
  } finally {
    await documents.release(id);
  }
}

const copierFor = (kind: PageRecord["kind"]) => (kind === "canvas" ? copyCanvas : copyPage);

/** A new template with a copy of the page's title, symbol, cover and content (not its subpages). */
export function saveAsTemplate(
  workspace: Pick<WorkspaceContextValue, "createTemplate">,
  page: PageRecord,
): Promise<string> {
  const kind: TemplateKind = page.kind === "canvas" ? "canvas" : "flow";
  return withSource(page.id, (source) =>
    workspace.createTemplate({
      title: page.title,
      icon: page.icon,
      cover: page.cover,
      kind,
      fill: (content) => copierFor(kind)(source, content),
    }),
  );
}

/** An empty template, opened to be filled. */
export function emptyTemplate(
  workspace: Pick<WorkspaceContextValue, "createTemplate">,
  kind: TemplateKind,
  title: string,
): Promise<string> {
  return workspace.createTemplate({ title, icon: null, kind, fill: () => {}, open: true });
}

export interface FromTemplate {
  parentId: string | null;
  index?: number;
  /** Opens the new page (default). */
  open?: boolean;
  /** Changes title and texts on the way (placeholders, TPL-03). */
  change?: TextChange;
  /** Makes the page the daily note of this day (TPL-05). */
  dailyNote?: string;
  /** Marks the page as made by a schedule (TPL-04). */
  scheduled?: string;
}

/** A new page with a copy of the template's title, symbol, cover and content; returns its id. */
export function pageFromTemplate(
  workspace: Pick<WorkspaceContextValue, "createPage">,
  template: PageRecord,
  options: FromTemplate,
): Promise<string> {
  const change = options.change ?? ((text: string) => text);
  return withSource(template.id, (source) =>
    workspace.createPage(options.parentId, {
      title: change(template.title),
      icon: template.icon,
      cover: template.cover,
      kind: template.kind,
      index: options.index,
      open: options.open,
      dailyNote: options.dailyNote,
      scheduled: options.scheduled,
      fill: (content) => copierFor(template.kind)(source, content, change),
    }),
  );
}

/** A copy of a template's blocks in a document of its own, texts changed on the way (TPL-06). */
export function blockCopy(source: Y.Doc, change: TextChange): Y.Doc {
  const copy = new Y.Doc();
  copyPage(source, copy, change);
  return copy;
}

/**
 * A fresh copy of the content of the block template `templateId` for a content button (TPL-06,
 * D-111); null when it is no template any more, in the trash or a canvas.
 */
export function templateContent(
  templates: readonly PageRecord[],
  templateId: string,
  change: TextChange,
): Promise<Y.Doc | null> {
  const template = templates.find((page) => page.id === templateId && page.kind === "flow");
  if (!template) return Promise.resolve(null);
  return withSource(template.id, async (source) => blockCopy(source, change));
}
