// Links the app hands to the system (ED-22). Must match `external::openable` in Rust.
const OPENABLE = /^(https?:\/\/|mailto:|tel:)/i;

export function isOpenableUrl(url: string): boolean {
  return OPENABLE.test(url.trim());
}

/** Cmd+click on macOS, Ctrl+click elsewhere: open the link instead of placing the cursor. */
export function wantsToOpen(event: Pick<MouseEvent, "metaKey" | "ctrlKey">): boolean {
  return event.metaKey || event.ctrlKey;
}
