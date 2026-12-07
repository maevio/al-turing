// Opens the settings from anywhere, e.g. from the backup warning in the status bar. The sidebar owns the
// dialog, so other parts of the window ask for it with an event instead of sharing its state.

/**
 * The categories of the settings in their order (D-134): first this device and the keys of the app,
 * then the profiles of this device (D-136) and the workspace.
 */
export const SETTINGS_TABS = [
  "appearance",
  "editor",
  "sidebar",
  "language",
  "shortcuts",
  "profiles",
  "workspace",
  "backups",
  "data",
  "network",
  "about",
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

const OPEN_SETTINGS_EVENT = "notiz:open-settings";

const isSettingsTab = (value: unknown): value is SettingsTab =>
  SETTINGS_TABS.some((known) => known === value);

export function openSettings(tab: SettingsTab): void {
  window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_EVENT, { detail: tab }));
}

/** Calls `open` whenever some part of the window asks for the settings; returns the unsubscribe. */
export function onOpenSettings(open: (tab: SettingsTab) => void): () => void {
  const listener = (event: Event) => {
    const tab: unknown = event instanceof CustomEvent ? event.detail : null;
    if (isSettingsTab(tab)) open(tab);
  };
  window.addEventListener(OPEN_SETTINGS_EVENT, listener);
  return () => window.removeEventListener(OPEN_SETTINGS_EVENT, listener);
}
