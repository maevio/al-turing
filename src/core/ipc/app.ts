// App and window: version, theme, closing, start-up report, outside changes, integrity check, deep links.
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

export interface AppInfo {
  coreVersion: string;
  /** When the app process started (ms since 1970), for the start-time measurement (OFF-14). */
  startedAtMs: number;
}

export interface WorkspaceInfo {
  workspaceId: string;
  /** Document that holds the page tree. */
  workspaceDocId: string;
}

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

/**
 * Lets the window's own frame (title bar, scroll bars of the system) follow the light or dark
 * design (D-114); null follows the system again. Outside the app there is no frame to change.
 */
export async function setWindowTheme(theme: "light" | "dark" | null): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTheme(theme);
}

/**
 * Shows the window once the app has drawn (D-146). On Windows it opens hidden
 * (src-tauri/tauri.windows.conf.json), so the webview's white start never shows; elsewhere it is
 * visible already and is left as it is, so it does not jump to the front.
 */
export async function showWindow(): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const window = getCurrentWindow();
  if (!(await window.isVisible())) await window.show();
}

/**
 * Whether the window frame can let the desktop show through (D-129): only on macOS, where the
 * window is created transparent with the system's sidebar material behind it
 * (src-tauri/tauri.macos.conf.json). Windows and Linux keep an opaque frame.
 */
export function windowTranslucencySupported(): boolean {
  return typeof navigator !== "undefined" && /Mac/.test(navigator.platform);
}

/**
 * Zooms the whole content of the window as a browser does (D-134): text, symbols, menus and the
 * canvas grow alike. In a plain browser (web mode, for the UI tests) the setting changes, but the page
 * keeps its size.
 */
export async function applyInterfaceZoom(factor: number): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().setZoom(factor);
}

export function workspaceInfo(): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("workspace_info");
}

/** Opens a web or e-mail link with the system's default app (only after the user confirmed). */
export function openExternal(url: string): Promise<void> {
  return invoke("open_external", { url });
}

/** Lets the user choose a place and saves the rescue file there; null if cancelled (BH-SAVE-05). */
export function saveRescueFile(name: string, contents: string): Promise<string | null> {
  return invoke<string | null>("save_rescue_file", { name, contents });
}

/** Lets the user choose a place and saves the changed keyboard shortcuts there (D-149); null if cancelled. */
export function saveShortcutsFile(contents: string): Promise<string | null> {
  return invoke<string | null>("save_shortcuts_file", { contents });
}

/** Lets the user choose a file of keyboard shortcuts and returns its text (D-149); null if cancelled. */
export function openShortcutsFile(): Promise<string | null> {
  return invoke<string | null>("open_shortcuts_file");
}

/** Debug builds only: the self-test scenario requested via NOTIZ_SELFTEST, or null. */
export function selftestScenario(): Promise<string | null> {
  return invoke<string | null>("selftest_scenario");
}

/** Debug builds only: an intermediate self-test line; the app keeps running. */
export function selftestMark(json: string): Promise<void> {
  return invoke("selftest_mark", { json });
}

export function selftestReport(json: string): Promise<void> {
  return invoke("selftest_report", { json });
}

/** True inside the desktop app, false in a plain browser (web mode with the fake backend). */
export function runsInDesktopApp(): boolean {
  return isTauri();
}

/** Tells Rust that closing must wait for confirmClose() (BH-SAVE-06). Desktop app only. */
export function registerCloseGuard(): Promise<void> {
  return invoke("register_close_guard");
}

/** Everything is written (or the user chose to quit anyway): let the app quit. */
export function confirmClose(): Promise<void> {
  return invoke("confirm_close");
}

/** Another program changed the database file (BH-SAVE-09); see crates/notiz-core/src/watch.rs. */
export interface OutsideChangeEvent {
  /** written: merged by SQLite; replaced: reopened and merged, own state kept; replacedFailed. */
  kind: "written" | "replaced" | "replacedFailed" | "replacedAgain";
  /** Copy of the own state from before the file was replaced. */
  ownCopy: string | null;
  message: string | null;
}

/** In web mode (tests) a deep link "arrives" with this window event (after `fake.deepLinks`). */
export const FAKE_DEEP_LINK_EVENT = "fake:deep-link";

/** Deep links (NAV-23, D-107) that came in since the last call, oldest first. */
export function takeDeepLinks(): Promise<string[]> {
  return invoke<string[]>("take_deep_links");
}

/** Calls `handler` whenever a deep link came in; it then takes them with {@link takeDeepLinks}. */
export async function onDeepLink(handler: () => void): Promise<() => void> {
  if (!isTauri()) {
    globalThis.addEventListener?.(FAKE_DEEP_LINK_EVENT, handler);
    return () => globalThis.removeEventListener?.(FAKE_DEEP_LINK_EVENT, handler);
  }
  return listen("deep-link", () => handler());
}

/** In web mode (tests) the fake backend announces outside changes with this window event. */
export const FAKE_OUTSIDE_CHANGE_EVENT = "fake:outside-change";

export async function onOutsideChange(
  handler: (change: OutsideChangeEvent) => void,
): Promise<() => void> {
  if (!isTauri()) {
    const listener = (event: Event) => handler((event as CustomEvent<OutsideChangeEvent>).detail);
    globalThis.addEventListener?.(FAKE_OUTSIDE_CHANGE_EVENT, listener);
    return () => globalThis.removeEventListener?.(FAKE_OUTSIDE_CHANGE_EVENT, listener);
  }
  return listen<OutsideChangeEvent>("outside-change", (event) => handler(event.payload));
}

/** What the start of the workspace did that the user must know about (BH-SAVE-07, DS-T06). */
export interface StartupNotice {
  /** The database was damaged; it was moved into this folder. */
  damagedFiles: string | null;
  /** Time of the backup put in place of a damaged or missing database (ms since 1970). */
  restoredBackupAt: number | null;
  /** The database file was missing (not damaged). */
  databaseWasMissing: boolean;
  /** Changes from the emergency journal that are now in the database. */
  replayedChanges: number;
  /** The journal could not be taken over yet; it is kept for the next start. */
  replayProblem: string | null;
  /** Pages with newer changes taken over from the damaged file (M5-10). */
  salvagedPages: number;
  /** Pages the damaged file held but that could not be read there. */
  unreadablePages: number;
  /** Their titles, as far as the page tree knows them ("" = untitled). */
  unreadableTitles: string[];
  /** The page tree itself could not be read from the damaged file. */
  treeUnreadable: boolean;
  /** Nothing at all could be read from the damaged file. */
  salvageProblem: string | null;
}

/** The start-up report, once per start or reopening; `null` when there is nothing to tell. */
export function takeStartupNotice(): Promise<StartupNotice | null> {
  return invoke<StartupNotice | null>("take_startup_notice");
}

/**
 * Result of the integrity check that runs in the background after the start (D-63):
 * recovered – damage found, workspace reopened from the newest backup (reload to see it);
 * failed – the check or the recovery did not work; saves go to the emergency journal.
 */
export interface IntegrityEvent {
  kind: "recovered" | "failed";
  message: string | null;
}

/** In web mode (tests) the fake backend announces the check's result with this window event. */
export const FAKE_INTEGRITY_EVENT = "fake:integrity";

export async function onIntegrity(handler: (event: IntegrityEvent) => void): Promise<() => void> {
  if (!isTauri()) {
    const listener = (event: Event) => handler((event as CustomEvent<IntegrityEvent>).detail);
    globalThis.addEventListener?.(FAKE_INTEGRITY_EVENT, listener);
    return () => globalThis.removeEventListener?.(FAKE_INTEGRITY_EVENT, listener);
  }
  return listen<IntegrityEvent>("integrity", (event) => handler(event.payload));
}

/** Calls `handler` whenever the user tries to close the window or quit. Desktop app only. */
export async function onCloseRequested(handler: () => void): Promise<() => void> {
  if (!isTauri()) return () => {};
  return listen("close-requested", handler);
}
