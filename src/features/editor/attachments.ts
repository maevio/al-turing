// Images and other files live in the attachment store, byte for byte (MED-03). The page document
// keeps only "attachment:<sha256>". In the desktop app images are shown through the app's own
// address (D-66: previews for large photos, loaded by the webview only when visible); in web mode
// (tests) the bytes are loaded once per session and shown via a blob: address. The strict CSP
// allows both – nothing is ever fetched from the network.
import {
  attachmentImageUrl,
  loadAttachment,
  putAttachment,
  putAttachmentInPieces,
  UPLOAD_PIECE_BYTES,
} from "../../core/ipc";

const PREFIX = "attachment:";

export function attachmentUrl(hash: string): string {
  return `${PREFIX}${hash}`;
}

/** The hash inside an attachment address, or null for any other address. */
export function attachmentHash(url: string): string | null {
  return url.startsWith(PREFIX) ? url.slice(PREFIX.length) : null;
}

/**
 * Stores a file the user inserted (file dialog, clipboard, drop) and returns its address. Large
 * files travel in pieces (D-68), small ones in one message.
 */
export async function uploadFile(file: File): Promise<string> {
  const meta = { mime: file.type || "application/octet-stream", name: file.name };
  const stored =
    file.size > UPLOAD_PIECE_BYTES
      ? await putAttachmentInPieces(file, meta)
      : await putAttachment(new Uint8Array(await file.arrayBuffer()), meta);
  return attachmentUrl(stored.hash);
}

// Attachments never change (the address is the content hash), so one display address per session
// is enough; failed loads are forgotten so that the next attempt tries again.
const displayUrls = new Map<string, Promise<string>>();

/**
 * Display address for a stored address. Web addresses (e.g. from pasted HTML) are kept in the
 * document but never loaded (BH-CP-18); downloading them needs the network setting (BH-CP-05).
 */
export function resolveFileUrl(url: string): Promise<string> {
  const hash = attachmentHash(url);
  if (!hash) return Promise.resolve(/^https?:/i.test(url) ? "" : url);
  const direct = attachmentImageUrl(hash);
  if (direct) return Promise.resolve(direct);
  let display = displayUrls.get(hash);
  if (!display) {
    display = loadAttachment(hash).then(({ mime, bytes }) =>
      URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime })),
    );
    display.catch(() => displayUrls.delete(hash));
    displayUrls.set(hash, display);
  }
  return display;
}
