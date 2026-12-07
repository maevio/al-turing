// Keys of the search in the page (KB-04): Cmd/Ctrl+F opens it; Cmd/Ctrl+G or F3 goes to the next
// hit, with Shift to the previous one. Shift+Cmd/Ctrl+F is the global search and stays out.

export type FindAction = "open" | "next" | "previous";

type Keys = Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

export function findAction(event: Keys): FindAction | null {
  if (event.altKey) return null;
  const mod = event.metaKey || event.ctrlKey;
  if (event.key === "F3" && !mod) return event.shiftKey ? "previous" : "next";
  if (!mod) return null;
  const key = event.key.toLowerCase();
  if (key === "f" && !event.shiftKey) return "open";
  if (key === "g") return event.shiftKey ? "previous" : "next";
  return null;
}
