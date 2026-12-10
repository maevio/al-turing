// Changed keyboard shortcuts (SET-08, D-149): a preference of this device, like the sidebar entries
// (D-131), because keyboard and system belong to the device. Only changed shortcuts are kept, each
// with its keys (none for "no key"). Reading – from the device's storage or from a file – checks every
// key by the rules (shortcutRules.ts) and against the other shortcuts, so a key that is not allowed on
// this system, or taken, is left out. Every place that shows or registers a key reads it from here.
import { getHotkeyHandler, type HotkeyItem, type HotkeyItemOptions } from "@mantine/hooks";
import { useSyncExternalStore } from "react";
import { zoomKey } from "./interfaceZoom";
import {
  defaultKeys,
  hotkeyName,
  isBracket,
  isChangeable,
  SHORTCUT_IDS,
  type ShortcutId,
  usesPhysicalKey,
} from "./shortcutCatalog";
import { problemOf, sameShortcut } from "./shortcutRules";
import { isMac, type Shortcut } from "./shortcuts";

const STORAGE_KEY = "ui.shortcuts";
export const SHORTCUTS_FILE_FORMAT = "notiz-shortcuts";
const VERSION = 1;

/** The changed shortcuts: id → its keys. */
export type ShortcutBindings = Readonly<Partial<Record<ShortcutId, readonly Shortcut[]>>>;

export interface ReadShortcuts {
  bindings: ShortcutBindings;
  /** Keys taken over. */
  taken: number;
  /** Keys left out: unknown, not allowed on this system, or taken by another shortcut. */
  skipped: number;
}

const isShortcutId = (id: string): id is ShortcutId => (SHORTCUT_IDS as string[]).includes(id);

function asShortcut(value: unknown): Shortcut | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.key !== "string" || record.key === "") return null;
  const shortcut: Shortcut = { key: record.key };
  for (const flag of ["mod", "ctrl", "alt", "shift"] as const) {
    const set = record[flag];
    if (set === true) shortcut[flag] = true;
    else if (set !== undefined && set !== false) return null;
  }
  return shortcut;
}

const includes = (keys: readonly Shortcut[], shortcut: Shortcut, mac: boolean) =>
  keys.some((key) => sameShortcut(key, shortcut, mac));

/**
 * Reads changed shortcuts (`{ keys: { id: [shortcut, …] } }`) and checks each key: it must be allowed
 * on this system (or be a default of its own shortcut) and must not be another shortcut's. A key two
 * changed shortcuts ask for goes to the later one in the list.
 */
export function readShortcutBindings(raw: unknown, mac = isMac): ReadShortcuts {
  const record = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  const given =
    typeof record.keys === "object" && record.keys !== null && !Array.isArray(record.keys)
      ? (record.keys as Record<string, unknown>)
      : {};
  let taken = 0;
  let skipped = 0;
  const asked = new Map<ShortcutId, Shortcut[]>();
  for (const [id, value] of Object.entries(given)) {
    if (!isShortcutId(id) || !isChangeable(id) || !Array.isArray(value)) {
      skipped += Array.isArray(value) ? value.length : 1;
      continue;
    }
    const keys: Shortcut[] = [];
    for (const item of value) {
      const shortcut = asShortcut(item);
      const allowed =
        shortcut !== null &&
        (problemOf(shortcut, mac) === null || includes(defaultKeys(id, mac), shortcut, mac)) &&
        !includes(keys, shortcut, mac);
      if (shortcut && allowed) keys.push(shortcut);
      else skipped += 1;
    }
    asked.set(id, keys);
  }
  const bindings: Partial<Record<ShortcutId, Shortcut[]>> = {};
  const keysOf = (id: ShortcutId) => bindings[id] ?? asked.get(id) ?? defaultKeys(id, mac);
  for (const id of SHORTCUT_IDS) {
    const keys = asked.get(id);
    if (!keys) continue;
    const ownDefaults = defaultKeys(id, mac);
    bindings[id] = keys.filter((shortcut) => {
      // A default of its own may share its key with a fixed shortcut, like ⌘K of the palette and of
      // links (the palette leaves ⌘K to the text being written).
      const own = includes(ownDefaults, shortcut, mac);
      const clash = SHORTCUT_IDS.some(
        (other) =>
          other !== id && (!own || isChangeable(other)) && includes(keysOf(other), shortcut, mac),
      );
      if (clash) skipped += 1;
      else taken += 1;
      return !clash;
    });
  }
  return { bindings, taken, skipped };
}

function load(): ShortcutBindings {
  try {
    const stored = globalThis.localStorage?.getItem(STORAGE_KEY);
    return stored ? readShortcutBindings(JSON.parse(stored)).bindings : {};
  } catch {
    return {};
  }
}

let current: ShortcutBindings | null = null;
const listeners = new Set<() => void>();

export function currentShortcutBindings(): ShortcutBindings {
  current ??= load();
  return current;
}

function store(next: ShortcutBindings): void {
  current = next;
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify({ version: VERSION, keys: next }));
  } catch {
    // Without storage the changed keys last until the app is closed.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The changed shortcuts; a component using it shows and registers a changed key at once. */
export function useShortcutBindings(): ShortcutBindings {
  return useSyncExternalStore(subscribe, currentShortcutBindings, currentShortcutBindings);
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetShortcutStore(): void {
  current = null;
}

/** The keys of a shortcut on this system, changed or not; the first is shown next to a command. */
export function shortcutKeys(
  id: ShortcutId,
  mac = isMac,
  bindings = currentShortcutBindings(),
): readonly Shortcut[] {
  return (isChangeable(id) ? bindings[id] : undefined) ?? defaultKeys(id, mac);
}

/** The key shown next to a command; none for a shortcut without a key. */
export function mainShortcut(
  id: ShortcutId,
  mac = isMac,
  bindings = currentShortcutBindings(),
): Shortcut | undefined {
  return shortcutKeys(id, mac, bindings)[0];
}

type Handler = (event: KeyboardEvent) => void;

function hotkeyItem(
  shortcut: Shortcut,
  handler: Handler,
  options: HotkeyItemOptions | undefined,
  mac: boolean,
): HotkeyItem {
  const name = hotkeyName(shortcut, mac);
  if (!usesPhysicalKey(shortcut, mac)) return [name, handler, options];
  if (!isBracket(shortcut.key)) return [name, handler, { ...options, usePhysicalKeys: true }];
  // Where a layout types "+" at the bracket's place (German, Italian, Spanish), that press is the
  // zoom key: it must not count as the bracket, nor keep the zoom from seeing it.
  const prevent = options?.preventDefault ?? true;
  const unlessZoom: Handler = (event) => {
    if (zoomKey(event, mac)) return;
    if (prevent) event.preventDefault();
    handler(event);
  };
  return [name, unlessZoom, { ...options, preventDefault: false, usePhysicalKeys: true }];
}

/** The entries for one key; a digit counts on the number pad too, where it can also be recorded. */
function hotkeyItems(
  shortcut: Shortcut,
  handler: Handler,
  options: HotkeyItemOptions | undefined,
  mac: boolean,
): HotkeyItem[] {
  const item = hotkeyItem(shortcut, handler, options, mac);
  if (!/^[0-9]$/.test(shortcut.key)) return [item];
  const [name, run, itemOptions] = item;
  // Without NumLock the pad's keys are End, Home, the arrows …: only a typed digit counts.
  const prevent = itemOptions?.preventDefault ?? true;
  const digitOnly: Handler = (event) => {
    if (event.key !== shortcut.key) return;
    if (prevent) event.preventDefault();
    run(event);
  };
  return [
    item,
    [
      name.replace(/Digit(?=[0-9]$)/, "Numpad"),
      digitOnly,
      { ...itemOptions, preventDefault: false },
    ],
  ];
}

/** Entries for `useHotkeys`: each key of the shortcut runs `handler`. */
export function hotkeys(
  id: ShortcutId,
  handler: Handler,
  options?: HotkeyItemOptions,
  mac = isMac,
  bindings = currentShortcutBindings(),
): HotkeyItem[] {
  return shortcutKeys(id, mac, bindings).flatMap((shortcut) =>
    hotkeyItems(shortcut, handler, options, mac),
  );
}

/** Whether a key press is this shortcut, matched as the window matches it. */
export function isShortcutPress(
  event: KeyboardEvent,
  shortcut: Shortcut | undefined,
  mac = isMac,
): boolean {
  if (!shortcut) return false;
  let hit = false;
  const found = () => {
    hit = true;
  };
  getHotkeyHandler(hotkeyItems(shortcut, found, { preventDefault: false }, mac))(event);
  return hit;
}

export interface ShortcutConflict {
  id: ShortcutId;
  /** A fixed shortcut keeps its key; a changeable one gives it up. */
  fixed: boolean;
}

/** The other shortcut with this key on this system, a fixed one first. */
export function conflictOf(
  id: ShortcutId,
  shortcut: Shortcut,
  mac = isMac,
  bindings = currentShortcutBindings(),
): ShortcutConflict | null {
  const own = includes(defaultKeys(id, mac), shortcut, mac);
  const holder = (fixed: boolean) =>
    SHORTCUT_IDS.find(
      (other) =>
        other !== id &&
        isChangeable(other) !== fixed &&
        includes(shortcutKeys(other, mac, bindings), shortcut, mac),
    );
  const fixedHolder = own ? undefined : holder(true);
  if (fixedHolder) return { id: fixedHolder, fixed: true };
  const changeableHolder = holder(false);
  return changeableHolder ? { id: changeableHolder, fixed: false } : null;
}

type Changes = Partial<Record<ShortcutId, readonly Shortcut[]>>;

// Keys equal to the defaults are no change, so the overview does not call them changed.
function setKeys(next: Changes, id: ShortcutId, keys: readonly Shortcut[], mac: boolean): void {
  const defaults = defaultKeys(id, mac);
  const same =
    keys.length === defaults.length &&
    keys.every((key, index) => sameShortcut(key, defaults[index] as Shortcut, mac));
  if (same) delete next[id];
  else next[id] = keys;
}

/** Gives a shortcut this key; another changeable one that had it loses it, and is returned. */
export function assignShortcut(id: ShortcutId, shortcut: Shortcut, mac = isMac): ShortcutId | null {
  const bindings = currentShortcutBindings();
  const conflict = conflictOf(id, shortcut, mac, bindings);
  if (conflict?.fixed) return null;
  const next: Changes = { ...bindings };
  setKeys(next, id, [shortcut], mac);
  if (conflict) {
    const kept = shortcutKeys(conflict.id, mac, bindings).filter(
      (key) => !sameShortcut(key, shortcut, mac),
    );
    setKeys(next, conflict.id, kept, mac);
  }
  store(next);
  return conflict?.id ?? null;
}

export function removeShortcut(id: ShortcutId, mac = isMac): void {
  const next: Changes = { ...currentShortcutBindings() };
  setKeys(next, id, [], mac);
  store(next);
}

/**
 * Gives a shortcut its default keys again; a changed shortcut that took one of them meanwhile loses
 * it. Returns the ones that lost a key. (Defaults never share a key with each other.)
 */
export function resetShortcut(id: ShortcutId, mac = isMac): ShortcutId[] {
  const next: Changes = { ...currentShortcutBindings() };
  delete next[id];
  const losers: ShortcutId[] = [];
  for (const other of SHORTCUT_IDS) {
    const keys = next[other];
    if (!keys) continue;
    const kept = keys.filter((key) => !includes(defaultKeys(id, mac), key, mac));
    if (kept.length < keys.length) {
      next[other] = kept;
      losers.push(other);
    }
  }
  store(next);
  return losers;
}

export function resetAllShortcuts(): void {
  store({});
}

export function replaceShortcuts(bindings: ShortcutBindings): void {
  store(bindings);
}

/** The changed shortcuts as a file to keep or to take to another device. */
export function shortcutsFile(bindings = currentShortcutBindings()): string {
  const file = { format: SHORTCUTS_FILE_FORMAT, version: VERSION, keys: bindings };
  return `${JSON.stringify(file, null, 2)}\n`;
}

export type ShortcutsFileProblem = "format" | "newer";

/** Reads a file of `shortcutsFile`, checking every key like the device's own storage. */
export function readShortcutsFile(
  text: string,
  mac = isMac,
): ReadShortcuts | { problem: ShortcutsFileProblem } {
  let raw: unknown;
  try {
    // Some editors start a UTF-8 file with a byte order mark.
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { problem: "format" };
  }
  const file = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {};
  if (file.format !== SHORTCUTS_FILE_FORMAT || typeof file.version !== "number") {
    return { problem: "format" };
  }
  if (file.version > VERSION) return { problem: "newer" };
  return readShortcutBindings(file, mac);
}
