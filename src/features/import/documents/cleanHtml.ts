// HTML from other programs, reduced to what a page can hold (docs/IMPORT.md §4): headings,
// paragraphs, lists, tasks, tables, quotes, code, links and pictures with bold, italic, underline,
// strikethrough, superscript, subscript and alignment. Everything else goes – scripts, styles,
// forms, frames, event handlers, foreign addresses for anything but links. The HTML is read in a
// document without a window (DOMParser), so nothing in it runs or loads while it is cleaned.
import { isWordHtml, normalizeWordHtml } from "../../editor/paste";
import { escapeHtml } from "./pdfLayout";

export interface CleanOptions {
  /**
   * The address a picture gets in the page ("attachment:<hash>"), or null to leave it out. Web
   * addresses may stay: the page keeps them but never loads them (BH-CP-18).
   */
  image(src: string): Promise<string | null>;
}

/** Left out with everything inside. */
const DROPPED = new Set([
  "script",
  "style",
  "head",
  "title",
  "meta",
  "link",
  "noscript",
  "template",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "svg",
  "math",
  "canvas",
  "audio",
  "video",
  "select",
  "textarea",
  "button",
  "xml",
]);

const RENAMED: Record<string, string> = {
  b: "strong",
  strong: "strong",
  i: "em",
  em: "em",
  cite: "em",
  dfn: "em",
  var: "em",
  u: "u",
  ins: "u",
  s: "s",
  strike: "s",
  del: "s",
  sup: "sup",
  sub: "sub",
  code: "code",
  kbd: "code",
  samp: "code",
  tt: "code",
  h1: "h1",
  h2: "h2",
  h3: "h3",
  h4: "h3",
  h5: "h3",
  h6: "h3",
  p: "p",
  pre: "pre",
  blockquote: "blockquote",
  ul: "ul",
  ol: "ol",
  li: "li",
  table: "table",
  thead: "thead",
  tbody: "tbody",
  tfoot: "tbody",
  tr: "tr",
  th: "th",
  td: "td",
};

const BLOCKS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "center",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "form",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "nav",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "ul",
]);

const ALIGNED = new Set(["p", "h1", "h2", "h3", "li", "td", "th"]);
const ALIGNMENTS = new Set(["left", "center", "right", "justify"]);

/** Addresses a link may open: web and mail. */
export function safeHref(href: string | null): string | null {
  const value = href?.trim() ?? "";
  return /^(https?:|mailto:)/i.test(value) ? value : null;
}

function style(element: Element, property: string): string {
  return (element as HTMLElement).style?.getPropertyValue(property).trim().toLowerCase() ?? "";
}

/** Inline formatting written as CSS (common in word processor and web exports). */
function styleTags(element: Element): string[] {
  const tags: string[] = [];
  const weight = style(element, "font-weight");
  if (weight === "bold" || weight === "bolder" || Number(weight) >= 600) tags.push("strong");
  if (style(element, "font-style") === "italic") tags.push("em");
  const decoration = `${style(element, "text-decoration")} ${style(element, "text-decoration-line")}`;
  if (decoration.includes("underline")) tags.push("u");
  if (decoration.includes("line-through")) tags.push("s");
  const alignment = style(element, "vertical-align");
  if (alignment === "super") tags.push("sup");
  if (alignment === "sub") tags.push("sub");
  return tags;
}

function hasBlockChild(element: Element): boolean {
  return [...element.children].some(
    (child) =>
      BLOCKS.has(child.localName) || (child.localName === "img" && element.children.length > 1),
  );
}

/** Cleans HTML from another program for the editor's HTML import. */
export async function cleanHtml(html: string, options: CleanOptions): Promise<string> {
  const source = isWordHtml(html) ? normalizeWordHtml(html) : html;
  const doc = new DOMParser().parseFromString(source, "text/html");
  const images = new Map<string, string | null>();
  for (const image of doc.querySelectorAll("img[src]")) {
    const src = image.getAttribute("src") ?? "";
    if (!images.has(src)) images.set(src, await options.image(src));
  }
  return walk(doc.body, images).trim();
}

function walk(node: Node, images: Map<string, string | null>): string {
  let html = "";
  for (const child of node.childNodes) html += convert(child, images);
  return html;
}

function wrap(tags: string[], inner: string): string {
  if (!inner) return "";
  return tags.reduceRight((text, tag) => `<${tag}>${text}</${tag}>`, inner);
}

function convert(node: Node, images: Map<string, string | null>): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.textContent ?? "");
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  const name = element.localName;
  if (DROPPED.has(name) || name.includes(":")) {
    // Office's own tags ("o:p") hold nothing but spacing.
    return name.includes(":") ? walk(element, images) : "";
  }
  if (name === "br") return "<br>";
  if (name === "hr") return "<hr>";
  if (name === "img") {
    const address = images.get(element.getAttribute("src") ?? "");
    if (!address) return "";
    const width = Number(element.getAttribute("width"));
    const size = Number.isFinite(width) && width > 0 ? ` width="${Math.round(width)}"` : "";
    return `<img src="${escapeHtml(address)}" alt="${escapeHtml(element.getAttribute("alt") ?? "")}"${size}>`;
  }
  if (name === "input") {
    if (element.getAttribute("type")?.toLowerCase() !== "checkbox") return "";
    return `<input type="checkbox"${element.hasAttribute("checked") ? " checked" : ""}>`;
  }
  const inner = walk(element, images);
  const formatting = styleTags(element);
  if (name === "a") {
    const href = safeHref(element.getAttribute("href"));
    const text = wrap(formatting, inner);
    return href && text ? `<a href="${escapeHtml(href)}">${text}</a>` : text;
  }
  const renamed = RENAMED[name];
  if (renamed) {
    const attributes = attributesOf(element, renamed);
    // Block elements carry inline formatting on their content.
    const content = ["ul", "ol", "table", "thead", "tbody", "tr"].includes(renamed)
      ? inner
      : wrap(formatting, inner);
    if (!content && !["td", "th", "li", "p"].includes(renamed)) return "";
    return `<${renamed}${attributes}>${content}</${renamed}>`;
  }
  if (BLOCKS.has(name)) {
    // Containers: those with blocks inside are left out around them, the others become paragraphs.
    if (hasBlockChild(element)) return walk(element, images);
    const content = wrap(formatting, inner);
    return content.trim() ? `<p${attributesOf(element, "p")}>${content}</p>` : "";
  }
  return wrap(formatting, inner);
}

function attributesOf(element: Element, tag: string): string {
  let attributes = "";
  if (ALIGNED.has(tag)) {
    const align =
      style(element, "text-align") || element.getAttribute("align")?.toLowerCase() || "";
    if (ALIGNMENTS.has(align) && align !== "left" && align !== "justify")
      attributes += ` style="text-align: ${align}"`;
  }
  if (tag === "ol") {
    const start = Number(element.getAttribute("start"));
    if (Number.isInteger(start) && start > 1) attributes += ` start="${start}"`;
  }
  if (tag === "td" || tag === "th") {
    for (const span of ["colspan", "rowspan"]) {
      const value = Number(element.getAttribute(span));
      if (Number.isInteger(value) && value > 1 && value < 100) attributes += ` ${span}="${value}"`;
    }
  }
  return attributes;
}

/** The bytes and type of a picture written into the HTML as a data: address. */
export function dataUrlBlob(src: string): Blob | null {
  const match = /^data:([\w.+-]+\/[\w.+-]+)?(;[^,]*)?,(.*)$/s.exec(src);
  if (!match) return null;
  const type = match[1] ?? "application/octet-stream";
  const base64 = (match[2] ?? "").includes(";base64");
  const data = match[3] ?? "";
  try {
    if (base64) {
      const binary = atob(data.replace(/\s+/g, ""));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type });
    }
    return new Blob([decodeURIComponent(data)], { type });
  } catch {
    return null;
  }
}
