// Binary message: u16 little-endian header length | header (UTF-8) | payload. The header is a
// document id (updates) or a short type/JSON header (attachments).
// Must match src-tauri/src/commands/frame.rs.

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function frame(header: string, payload: Uint8Array): Uint8Array {
  const head = encoder.encode(header);
  if (head.length === 0 || head.length > 0xffff) throw new Error("invalid frame header");
  if (payload.length === 0) throw new Error("empty frame payload");
  const result = new Uint8Array(2 + head.length + payload.length);
  result[0] = head.length & 0xff;
  result[1] = head.length >> 8;
  result.set(head, 2);
  result.set(payload, 2 + head.length);
  return result;
}

/** Inverse of frame; null for malformed frames. */
export function splitFrame(data: Uint8Array): { header: string; payload: Uint8Array } | null {
  if (data.length < 2) return null;
  const length = (data[0] ?? 0) | ((data[1] ?? 0) << 8);
  if (length === 0 || data.length <= 2 + length) return null;
  try {
    return {
      header: decoder.decode(data.subarray(2, 2 + length)),
      payload: data.subarray(2 + length),
    };
  } catch {
    return null;
  }
}

/** One Yjs update for a document. */
export function frameUpdate(docId: string, update: Uint8Array): Uint8Array {
  return frame(docId, update);
}
