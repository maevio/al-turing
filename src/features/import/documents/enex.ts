// Note exports in the ENEX format (XML, IO-09): many notes in one file, each with its content as
// XHTML (ENML) and its files base64-encoded. The content refers to a file by the MD5 of its bytes.
// Tasks become task list items, pictures stay in their place, other files are attached at the end
// of the note. Encrypted passages cannot be read and are reported.
import { md5Hex } from "./md5";

export interface NoteFile {
  blob: Blob;
  name: string;
}

export interface ExportedNote {
  title: string;
  /** HTML with pictures as "enex:<md5>" addresses. */
  html: string;
  pictures: Map<string, NoteFile>;
  /** Files that are not pictures, to be attached. */
  files: NoteFile[];
  tags: string[];
  encrypted: boolean;
}

function text(element: Element | null | undefined): string {
  return element?.textContent?.trim() ?? "";
}

function childrenNamed(parent: Element, name: string): Element[] {
  return [...parent.children].filter((child) => child.localName === name);
}

function childNamed(parent: Element | undefined, name: string): Element | undefined {
  return parent ? childrenNamed(parent, name)[0] : undefined;
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Reads the notes of an ENEX file; null if the file is not one. */
export function readEnex(xml: string): ExportedNote[] | null {
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.querySelector("parsererror") || doc.documentElement.localName !== "en-export")
    return null;
  return [...doc.documentElement.children]
    .filter((child) => child.localName === "note")
    .map(readNote);
}

function readNote(note: Element): ExportedNote {
  const pictures = new Map<string, NoteFile>();
  const others = new Map<string, NoteFile>();
  for (const resource of childrenNamed(note, "resource")) {
    const data = childNamed(resource, "data");
    if (!data) continue;
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = decodeBase64(data.textContent ?? "");
    } catch {
      continue;
    }
    const mime = text(childNamed(resource, "mime")) || "application/octet-stream";
    const name = text(childNamed(childNamed(resource, "resource-attributes"), "file-name"));
    const file = { blob: new Blob([bytes], { type: mime }), name };
    (mime.startsWith("image/") ? pictures : others).set(md5Hex(bytes), file);
  }
  const content = childNamed(note, "content")?.textContent ?? "";
  const converted = convertEnml(content, pictures);
  return {
    title: text(childNamed(note, "title")),
    html: converted.html,
    pictures,
    files: [...others.values()],
    tags: childrenNamed(note, "tag")
      .map((tag) => text(tag))
      .filter(Boolean),
    encrypted: converted.encrypted,
  };
}

const BLOCK = "div, p, li, h1, h2, h3, h4, h5, h6, td, th";

/** ENML to HTML: files, tasks and encrypted passages become ordinary markup. */
function convertEnml(
  enml: string,
  pictures: Map<string, NoteFile>,
): { html: string; encrypted: boolean } {
  // Read as HTML (named entities like &nbsp; are only declared in the format's DTD), with the
  // format's empty elements closed, which HTML would otherwise leave open.
  const source = enml
    .replace(/<\?xml[^>]*\?>/i, "")
    .replace(/<!DOCTYPE[^>]*>/i, "")
    .replace(/<(en-media|en-todo)\b([^>]*?)\/>/gi, "<$1$2></$1>");
  const doc = new DOMParser().parseFromString(source, "text/html");
  let encrypted = false;
  for (const crypt of doc.querySelectorAll("en-crypt")) {
    encrypted = true;
    crypt.remove();
  }
  for (const media of doc.querySelectorAll("en-media")) {
    const hash = (media.getAttribute("hash") ?? "").toLowerCase();
    if (pictures.has(hash)) {
      const image = doc.createElement("img");
      image.setAttribute("src", `enex:${hash}`);
      const width = media.getAttribute("width");
      if (width) image.setAttribute("width", width);
      media.replaceWith(image);
    } else {
      // Other files are attached at the end of the note.
      media.remove();
    }
  }
  for (const todo of doc.querySelectorAll("en-todo")) {
    const box = doc.createElement("input");
    box.setAttribute("type", "checkbox");
    if (todo.getAttribute("checked") === "true") box.setAttribute("checked", "");
    const block = todo.closest(BLOCK);
    todo.replaceWith(box);
    if (!block || block.localName === "li") continue;
    // A task in a line of its own becomes a task list item.
    const list = doc.createElement("ul");
    const item = doc.createElement("li");
    item.append(...block.childNodes);
    list.append(item);
    block.replaceWith(list);
  }
  const root = doc.querySelector("en-note") ?? doc.body;
  return { html: root.innerHTML, encrypted };
}
