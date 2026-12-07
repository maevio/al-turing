// Paste rules (BH-CP-03, -07, -08, -09, -10). The library already handles internal copies, files,
// code blocks (raw text) and HTML from browsers; this module adds what it lacks.
import { TextSelection } from "prosemirror-state";
import type { schema } from "./schema";

type Editor = typeof schema.BlockNoteEditor;

/** Tab-separated lines with the same number of columns (spreadsheet cells, BH-CP-08). */
export function tableFromTsv(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const rows = lines.map((line) => line.split("\t"));
  const columns = rows[0]?.length ?? 0;
  if (columns < 2 || rows.some((row) => row.length !== columns)) return null;
  return rows;
}

const MARKDOWN_LINES = [
  /^#{1,6} \S/, // heading
  /^\s*[-*+] \S/, // bullet list
  /^\s*\d+[.)] \S/, // numbered list
  /^\s*- \[[ xX]\] /, // task
  /^> \S/, // quote
  /^(```|~~~)/, // code fence
];

/** Multi-line text with unmistakable Markdown block syntax (BH-CP-10). */
export function looksLikeMarkdown(text: string): boolean {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length < 2) return false;
  const marked = lines.filter((line) => MARKDOWN_LINES.some((pattern) => pattern.test(line)));
  const fences = lines.filter((line) => /^(```|~~~)/.test(line)).length;
  return fences >= 2 || marked.some((line) => /^#{1,6} /.test(line)) || marked.length >= 2;
}

/** HTML written by a word processor of the Office family (recognised by its markup). */
export function isWordHtml(html: string): boolean {
  return /urn:schemas-microsoft-com:office|class="?Mso|mso-list:/i.test(html);
}

const ORDERED_BULLET = /^\s*([0-9]+|[a-zA-Z]|[ivxlcIVXLC]+)[.)]/;
const LIST_STYLE = /mso-list:\s*l\d+\s+level(\d+)/i;

/**
 * Word processors write list items as paragraphs with "mso-list: l<list> level<n>" and a typed
 * bullet. Turns runs of such paragraphs into real nested lists without the typed bullets, so the
 * editor's HTML import sees ordinary lists (BH-CP-07).
 */
export function normalizeWordHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const element of doc.querySelectorAll("style, meta, link, xml, script")) element.remove();
  const runs: HTMLElement[][] = [];
  for (const paragraph of doc.body.querySelectorAll("p")) {
    if (!LIST_STYLE.test(paragraph.getAttribute("style") ?? "")) continue;
    const run = runs.at(-1);
    if (run && run.at(-1)?.nextElementSibling === paragraph) run.push(paragraph);
    else runs.push([paragraph]);
  }
  for (const run of runs) convertListRun(doc, run);
  return doc.body.innerHTML;
}

function convertListRun(doc: Document, run: HTMLElement[]): void {
  const anchor = doc.createComment("");
  run[0]?.before(anchor);
  const stack: { level: number; list: HTMLElement }[] = [];
  for (const paragraph of run) {
    const level = Number(LIST_STYLE.exec(paragraph.getAttribute("style") ?? "")?.[1] ?? "1");
    const bullets = [...paragraph.querySelectorAll('[style*="mso-list:Ignore" i]')];
    const ordered = ORDERED_BULLET.test(bullets.map((bullet) => bullet.textContent).join(""));
    for (const bullet of bullets) bullet.remove();
    while ((stack.at(-1)?.level ?? 0) > level) stack.pop();
    let top = stack.at(-1);
    if (!top || top.level < level) {
      const list = doc.createElement(ordered ? "ol" : "ul");
      if (top) (top.list.lastElementChild ?? top.list).append(list);
      else anchor.before(list);
      top = { level, list };
      stack.push(top);
    }
    const item = doc.createElement("li");
    item.append(...paragraph.childNodes);
    top.list.append(item);
    paragraph.remove();
  }
  anchor.remove();
}

/**
 * Pastes Markdown as two undo steps (BH-CP-10): first the raw text, then the conversion. The
 * first undo therefore brings back the text exactly as it was copied. In an empty line the raw
 * blocks are replaced as a whole, so a heading stays a heading; inside text the converted content
 * joins the text around it like any paste (BH-CP-13).
 */
function pasteMarkdownInTwoSteps(editor: Editor, text: string): void {
  const start = editor.getTextCursorPosition().block;
  const startsEmpty = Array.isArray(start.content) && start.content.length === 0;
  const from = editor.prosemirrorState.selection.from;
  editor.pasteText(text);
  const end = editor.getTextCursorPosition().block;
  const raw = startsEmpty ? siblingsBetween(editor, start.id, end.id) : null;
  if (raw) {
    editor.replaceBlocks(raw, editor.tryParseMarkdownToBlocks(text));
    return;
  }
  const to = editor.prosemirrorState.selection.to;
  editor.transact((tr) => tr.setSelection(TextSelection.create(tr.doc, from, to)));
  editor.pasteMarkdown(text);
}

/** Ids of the blocks from `first` to `last` if both are siblings, in document order. */
function siblingsBetween(editor: Editor, first: string, last: string): string[] | null {
  const parent = editor.getParentBlock(first);
  const siblings = parent ? parent.children : editor.document;
  const ids = siblings.map((block) => block.id);
  const [start, end] = [ids.indexOf(first), ids.indexOf(last)];
  return start >= 0 && end >= start ? ids.slice(start, end + 1) : null;
}

function pasteTable(editor: Editor, rows: string[][]): void {
  const current = editor.getTextCursorPosition().block;
  const table = {
    type: "table" as const,
    content: { type: "tableContent" as const, rows: rows.map((cells) => ({ cells })) },
  };
  const empty = Array.isArray(current.content) && current.content.length === 0;
  editor.transact(() => {
    if (empty) editor.replaceBlocks([current], [table]);
    else editor.insertBlocks([table], current, "after");
  });
}

/** Set by the "paste as plain text" shortcut for the paste event that follows it (KB-09). */
export const plainPaste = { requestedAt: 0 };
const PLAIN_PASTE_WINDOW_MS = 1000;

export function handlePaste({
  event,
  editor,
  defaultPasteHandler,
}: {
  event: ClipboardEvent;
  editor: Editor;
  defaultPasteHandler: (context?: {
    prioritizeMarkdownOverHTML?: boolean;
    plainTextAsMarkdown?: boolean;
  }) => boolean | undefined;
}): boolean | undefined {
  const data = event.clipboardData;
  const text = data?.getData("text/plain") ?? "";
  const html = data?.getData("text/html") ?? "";
  if (Date.now() - plainPaste.requestedAt < PLAIN_PASTE_WINDOW_MS) {
    plainPaste.requestedAt = 0;
    if (text) editor.pasteText(text);
    return true;
  }
  const types = [...(data?.types ?? [])];
  const inCode = editor.getTextCursorPosition().block.type === "codeBlock";
  const own = types.includes("blocknote/html") || types.includes("Files");
  if (!own && !inCode && !html && text) {
    const rows = tableFromTsv(text);
    if (rows) pasteTable(editor, rows);
    else if (looksLikeMarkdown(text)) pasteMarkdownInTwoSteps(editor, text);
    else editor.pasteText(text);
    return true;
  }
  if (!own && !inCode && isWordHtml(html)) {
    editor.pasteHTML(normalizeWordHtml(html));
    return true;
  }
  // HTML wins over a Markdown-looking plain text: it carries the real structure (BH-CP-03).
  return defaultPasteHandler({ prioritizeMarkdownOverHTML: false, plainTextAsMarkdown: false });
}
