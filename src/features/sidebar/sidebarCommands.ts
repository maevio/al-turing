// What other parts of the window can ask the sidebar to do (D-127): the sidebar owns creating pages
// (with naming them in the tree), today's note and the trash dialog; the command palette and the
// start page ask for them with an event instead of sharing its state – like openSettings.

export const SIDEBAR_COMMANDS = [
  "newPage",
  "newCollection",
  "newCanvas",
  "newFromTemplate",
  "newArea",
  "todayNote",
  "trash",
] as const;
export type SidebarCommand = (typeof SIDEBAR_COMMANDS)[number];

const EVENT = "notiz:sidebar-command";

const isCommand = (value: unknown): value is SidebarCommand =>
  SIDEBAR_COMMANDS.some((known) => known === value);

export function runSidebarCommand(command: SidebarCommand): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: command }));
}

/** Calls `run` whenever some part of the window asks; returns the unsubscribe. */
export function onSidebarCommand(run: (command: SidebarCommand) => void): () => void {
  const listener = (event: Event) => {
    const command: unknown = event instanceof CustomEvent ? event.detail : null;
    if (isCommand(command)) run(command);
  };
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
