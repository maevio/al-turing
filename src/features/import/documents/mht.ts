// Web archives (.mht/.mhtml, MIME "multipart/related", RFC 2557): one file holding an HTML page and
// the pictures it shows. Word processors and note programs export single pages this way. The
// archive is read as MIME: each part has its headers, its encoding (base64 or quoted-printable)
// and an address under which the HTML refers to it.

export interface WebArchive {
  html: string;
  /** The archive's other parts, by every address they can be referred to with. */
  resources: Map<string, Blob>;
  /** Address of the HTML part: relative references are resolved against it. */
  base: string;
}

interface Part {
  headers: Map<string, string>;
  body: string;
}

/** Bytes as a string with one character per byte, so the MIME structure can be searched. */
function binaryString(bytes: Uint8Array): string {
  let text = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    text += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return text;
}

function bytesOf(binary: string): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i) & 0xff;
  return bytes;
}

function parseHeaders(block: string): Map<string, string> {
  const headers = new Map<string, string>();
  // Folded header lines continue with white space.
  for (const line of block.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0)
      headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
}

function parameter(header: string, name: string): string | null {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*(?:"([^"]*)"|([^;\\s]*))`, "i").exec(header);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

function splitPart(text: string): Part {
  const end = text.search(/\r?\n\r?\n/);
  if (end < 0) return { headers: new Map(), body: text };
  const separator = /\r?\n\r?\n/.exec(text.slice(end))?.[0].length ?? 2;
  return { headers: parseHeaders(text.slice(0, end)), body: text.slice(end + separator) };
}

function decodeQuotedPrintable(body: string): string {
  return body
    .replace(/=\r?\n/g, "")
    .replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
}

function decodeBody(part: Part): Uint8Array<ArrayBuffer> {
  const encoding = (part.headers.get("content-transfer-encoding") ?? "").toLowerCase();
  if (encoding === "base64") {
    try {
      return bytesOf(atob(part.body.replace(/[^A-Za-z0-9+/=]/g, "")));
    } catch {
      return new Uint8Array();
    }
  }
  if (encoding === "quoted-printable") return bytesOf(decodeQuotedPrintable(part.body));
  return bytesOf(part.body);
}

function decodeText(bytes: Uint8Array, contentType: string): string {
  const charset = parameter(contentType, "charset") ?? "utf-8";
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

/** Reads a web archive; null if the file is not one. */
export function readWebArchive(bytes: Uint8Array): WebArchive | null {
  const text = binaryString(bytes);
  const top = splitPart(text);
  const contentType = top.headers.get("content-type") ?? "";
  const boundary = parameter(contentType, "boundary");
  const parts: Part[] = [];
  if (boundary) {
    for (const piece of top.body.split(`--${boundary}`).slice(1)) {
      if (piece.startsWith("--")) break;
      // The line break before a boundary belongs to the boundary (RFC 2046).
      parts.push(splitPart(piece.replace(/^\r?\n/, "").replace(/\r?\n$/, "")));
    }
  } else if (/text\/html/i.test(contentType)) {
    parts.push(top);
  }
  const main = parts.find((part) => /text\/html/i.test(part.headers.get("content-type") ?? ""));
  if (!main) return null;
  const base = main.headers.get("content-location") ?? "";
  const resources = new Map<string, Blob>();
  for (const part of parts) {
    if (part === main) continue;
    const type = (part.headers.get("content-type") ?? "application/octet-stream")
      .split(";")[0]
      ?.trim();
    const blob = new Blob([decodeBody(part)], { type: type || "application/octet-stream" });
    const location = part.headers.get("content-location");
    if (location) {
      resources.set(location, blob);
      try {
        resources.set(new URL(location, base || undefined).href, blob);
      } catch {
        // A relative address without a base: the plain one is enough.
      }
    }
    const id = part.headers.get("content-id")?.replace(/^<|>$/g, "");
    if (id) resources.set(`cid:${id}`, blob);
  }
  return {
    html: decodeText(decodeBody(main), main.headers.get("content-type") ?? ""),
    resources,
    base,
  };
}

/** The part an address in the archive's HTML refers to. */
export function archivePart(archive: WebArchive, src: string): Blob | null {
  const direct = archive.resources.get(src);
  if (direct) return direct;
  try {
    const resolved = new URL(src, archive.base || undefined).href;
    const found = archive.resources.get(resolved);
    if (found) return found;
  } catch {
    // Not resolvable: try the file name below.
  }
  const name = src.split(/[\\/]/).pop()?.split("?")[0];
  if (!name) return null;
  for (const [location, blob] of archive.resources) {
    if (location.split(/[\\/]/).pop() === name) return blob;
  }
  return null;
}
