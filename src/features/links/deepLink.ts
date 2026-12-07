// Deep links (NAV-23, D-107): `alturing://open?workspace=…&page=…[&block=…]`. A link only names
// where to go; opening it never changes anything (useDeepLinks.ts).

export const LINK_SCHEME = "alturing";

export interface LinkTarget {
  workspaceId: string;
  /** A page, a collection, a canvas or a record (an event is a record). */
  pageId: string;
  blockId: string | null;
}

/** Ids are UUIDs; nothing else is taken from a link. */
const ID = /^[A-Za-z0-9-]{1,64}$/;

export function buildLink(target: LinkTarget): string {
  const params = new URLSearchParams({ workspace: target.workspaceId, page: target.pageId });
  if (target.blockId) params.set("block", target.blockId);
  return `${LINK_SCHEME}://open?${params.toString()}`;
}

/** The target of a link, or null if it is not a valid link of this app. */
export function parseLink(url: string): LinkTarget | null {
  const match = /^([a-z][a-z0-9+.-]*):\/\/open\/?\?(.*)$/is.exec(url.trim());
  if (!match || match[1]?.toLowerCase() !== LINK_SCHEME) return null;
  const params = new URLSearchParams(match[2] ?? "");
  const workspaceId = params.get("workspace") ?? "";
  const pageId = params.get("page") ?? "";
  const blockId = params.get("block");
  if (!ID.test(workspaceId) || !ID.test(pageId) || (blockId !== null && !ID.test(blockId))) {
    return null;
  }
  return { workspaceId, pageId, blockId };
}

/** The open workspace's id, known once the app started; links are built with it. */
let currentWorkspace: string | null = null;

export function rememberWorkspaceId(id: string): void {
  currentWorkspace = id;
}

export function currentWorkspaceId(): string | null {
  return currentWorkspace;
}

/**
 * Puts `text` into the clipboard. Synchronous at its start, so it still counts as the user's
 * click; falls back to the older copy command where the clipboard interface is missing.
 */
export async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch {
    // Fall back below.
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  if (!copied) throw new Error("the clipboard is not available");
}
