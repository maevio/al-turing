// What the ENIGMA list shows (M23-3): filtering, searching and sorting entries, and small texts
// made from them. Pure functions; the entries here hold nothing secret.
import type { VaultEntry } from "../../core/ipc";
import type { MessageKey } from "../../i18n/messages";

/** "all", "favorites", "check" (weak, reused or old passwords), "trash" or `tag:<name>`. */
export type VaultFilter = string;

export const TAG_PREFIX = "tag:";
/** A password older than this is worth a look. */
const OLD_AFTER_MS = 365 * 24 * 60 * 60 * 1000;

export function isWeak(entry: VaultEntry): boolean {
  return entry.strength !== null && entry.strength <= 1;
}

export function isOld(entry: VaultEntry, now: number): boolean {
  return entry.strength !== null && now - entry.passwordChangedAt > OLD_AFTER_MS;
}

/** Whether the password of an entry should be looked at: weak, used twice or old. */
export function needsCheck(entry: VaultEntry, now: number): boolean {
  return entry.deletedAt === null && (isWeak(entry) || entry.reused || isOld(entry, now));
}

function matchesFilter(entry: VaultEntry, filter: VaultFilter, now: number): boolean {
  if (filter === "trash") return entry.deletedAt !== null;
  if (entry.deletedAt !== null) return false;
  if (filter === "favorites") return entry.favorite;
  if (filter === "check") return needsCheck(entry, now);
  if (filter.startsWith(TAG_PREFIX)) return entry.tags.includes(filter.slice(TAG_PREFIX.length));
  return true;
}

/** Every word of the query must occur in the title, user name, address or a tag. */
function matchesQuery(entry: VaultEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = [entry.title, entry.username, entry.url, ...entry.tags].join("\n").toLowerCase();
  return words.every((word) => text.includes(word));
}

/** The entries of a filter that match the search, favorites first, then by title. */
export function visibleEntries(
  entries: VaultEntry[],
  filter: VaultFilter,
  query: string,
  now: number,
  locale?: string,
): VaultEntry[] {
  const collator = new Intl.Collator(locale, { sensitivity: "base", numeric: true });
  return entries
    .filter((entry) => matchesFilter(entry, filter, now) && matchesQuery(entry, query))
    .sort(
      (a, b) =>
        Number(b.favorite) - Number(a.favorite) ||
        collator.compare(a.title, b.title) ||
        collator.compare(a.username, b.username),
    );
}

export interface VaultCounts {
  all: number;
  favorites: number;
  check: number;
  trash: number;
}

export function countEntries(entries: VaultEntry[], now: number): VaultCounts {
  const kept = entries.filter((entry) => entry.deletedAt === null);
  return {
    all: kept.length,
    favorites: kept.filter((entry) => entry.favorite).length,
    check: kept.filter((entry) => needsCheck(entry, now)).length,
    trash: entries.length - kept.length,
  };
}

/** The tags in use outside the trash, sorted. */
export function tagsOf(entries: VaultEntry[], locale?: string): string[] {
  const tags = new Set(
    entries.filter((entry) => entry.deletedAt === null).flatMap((entry) => entry.tags),
  );
  return [...tags].sort(new Intl.Collator(locale, { sensitivity: "base" }).compare);
}

/** 125 → "2:05". */
export function formatCountdown(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "123456" → "123 456", easier to read and type. */
export function groupCode(code: string): string {
  const half = Math.ceil(code.length / 2);
  return `${code.slice(0, half)} ${code.slice(half)}`;
}

/**
 * The address as a link that may be opened: http and https only, "example.org" counts as https.
 * Anything else (javascript:, file: ...) gives null and is shown as text.
 */
export function openableUrl(url: string): string | null {
  const text = url.trim();
  if (!text) return null;
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/** The translation key for a failed vault command. */
export function errorKey(error: unknown): MessageKey {
  const kind = (error as { kind?: unknown } | null)?.kind;
  const message = String((error as { message?: unknown } | null)?.message ?? "");
  switch (kind) {
    case "wrongPassword":
      return "enigma.error.wrongPassword";
    case "vaultWait":
      return "enigma.error.wait";
    case "vaultLocked":
      return "enigma.error.locked";
    case "vaultChanged":
      return "enigma.error.changedOutside";
    case "damaged":
      return "enigma.error.damaged";
    case "newerVersion":
      return "enigma.error.newerVersion";
    case "diskFull":
      return "enigma.error.diskFull";
    case "permissionDenied":
      return "enigma.error.permissionDenied";
    default:
      if (message.includes("too short")) return "enigma.error.tooShort";
      if (message.includes("too easy to guess")) return "enigma.error.tooWeak";
      if (message.includes("one-time code")) return "enigma.error.totp";
      if (message.includes("no password column")) return "enigma.error.noPasswordColumn";
      if (message.includes("too large")) return "enigma.error.tooLarge";
      if (message.includes("entry of the file is not valid")) return "enigma.error.invalidEntry";
      return "enigma.error.other";
  }
}
