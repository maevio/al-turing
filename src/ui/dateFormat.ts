// How days and times are written in the interface (SET-12, D-137): in one place, so that a day reads
// the same in the text of a page and in the rest of the app. Date and time format are a choice of this
// device, like the language; "auto" writes them as the language does, exactly as before the choice
// existed. A day without a time is stored as "2026-12-24" (ISO 8601, the local calendar day).
import { useSyncExternalStore } from "react";

export const DATE_FORMATS = ["auto", "dmy", "dmy-slash", "mdy", "ymd", "long"] as const;
export type DateFormat = (typeof DATE_FORMATS)[number];
export const TIME_FORMATS = ["auto", "24h", "12h"] as const;
export type TimeFormat = (typeof TIME_FORMATS)[number];

/** The formats chosen on this device. */
export interface DateFormats {
  date: DateFormat;
  time: TimeFormat;
}

export const DEFAULT_DATE_FORMATS: DateFormats = { date: "auto", time: "auto" };

const KEYS = { date: "ui.dateFormat", time: "ui.timeFormat" } as const;

export const isDateFormat = (value: unknown): value is DateFormat =>
  (DATE_FORMATS as readonly unknown[]).includes(value);

export const isTimeFormat = (value: unknown): value is TimeFormat =>
  (TIME_FORMATS as readonly unknown[]).includes(value);

function stored(key: string): string | null {
  try {
    return globalThis.localStorage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function load(): DateFormats {
  const date = stored(KEYS.date);
  const time = stored(KEYS.time);
  return {
    date: isDateFormat(date) ? date : DEFAULT_DATE_FORMATS.date,
    time: isTimeFormat(time) ? time : DEFAULT_DATE_FORMATS.time,
  };
}

let current: DateFormats | null = null;
const listeners = new Set<() => void>();

/** The formats as they stand, for code outside of components. */
export function dateFormatsNow(): DateFormats {
  current ??= load();
  return current;
}

function keep(next: DateFormats, key: string, value: string): void {
  current = next;
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // Without storage the next start writes dates as the language does again.
  }
  for (const listener of listeners) listener();
}

export function setDateFormat(value: DateFormat): void {
  const now = dateFormatsNow();
  if (isDateFormat(value) && value !== now.date) keep({ ...now, date: value }, KEYS.date, value);
}

export function setTimeFormat(value: TimeFormat): void {
  const now = dateFormatsNow();
  if (isTimeFormat(value) && value !== now.time) keep({ ...now, time: value }, KEYS.time, value);
}

// One function for all components, so that React keeps their subscription between renders.
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The formats for a component, which draws again when they change. */
export function useDateFormats(): DateFormats {
  return useSyncExternalStore(subscribe, dateFormatsNow, dateFormatsNow);
}

/** For tests: forget what was read, so the next reader starts from the storage again. */
export function resetDateFormats(): void {
  current = null;
}

const pad = (value: number) => String(value).padStart(2, "0");

/**
 * Writes calendar days given by their numbers (month 1–12): "24.12.2026", "2026-12-24", … Built once
 * for many days (tables), as the language's formatter is slow to make.
 */
export function dayWriter(
  language: string,
  format: DateFormat = dateFormatsNow().date,
): (year: number, month: number, date: number) => string {
  switch (format) {
    case "dmy":
      return (year, month, date) => `${pad(date)}.${pad(month)}.${year}`;
    case "dmy-slash":
      return (year, month, date) => `${pad(date)}/${pad(month)}/${year}`;
    case "mdy":
      return (year, month, date) => `${pad(month)}/${pad(date)}/${year}`;
    case "ymd":
      // ISO 8601 writes the year with at least four digits.
      return (year, month, date) => `${String(year).padStart(4, "0")}-${pad(month)}-${pad(date)}`;
    default: {
      const dateStyle = format === "long" ? "long" : "medium";
      const style = new Intl.DateTimeFormat(language, { dateStyle });
      return (year, month, date) => {
        // Noon of that day in local time: no time zone moves it to another day.
        const day = new Date(2000, 0, 1, 12);
        day.setFullYear(year, month - 1, date);
        return style.format(day);
      };
    }
  }
}

/** A calendar day given by its numbers (month 1–12): "24.12.2026", "2026-12-24", … */
export function writeDay(
  year: number,
  month: number,
  date: number,
  language: string,
  format: DateFormat = dateFormatsNow().date,
): string {
  return dayWriter(language, format)(year, month, date);
}

/** A day as the interface shows it: "04.12.2026", "Dec 4, 2026" or as chosen. */
export function formatDay(
  day: Date,
  language: string,
  format: DateFormat = dateFormatsNow().date,
): string {
  return writeDay(day.getFullYear(), day.getMonth() + 1, day.getDate(), language, format);
}

/** A day with its weekday, for menus and labels: "Freitag, 4. Dezember 2026". Always in words. */
export function formatDayLong(day: Date, language: string): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "full" }).format(day);
}

/**
 * Writes times of day: "14:05" or "2:05 PM". With "auto" in the form the caller used before the choice
 * existed (`auto`), so nothing changes for those who never choose. A formatter, for lists of times.
 */
export function timeFormatter(
  language: string,
  format: TimeFormat = dateFormatsNow().time,
  auto: Intl.DateTimeFormatOptions = { timeStyle: "short" },
): Intl.DateTimeFormat {
  // 24 hours always with two digits ("08:05", as German writes it everywhere); 12 hours without
  // ("8:05 AM", as English writes it).
  const options: Intl.DateTimeFormatOptions =
    format === "auto"
      ? auto
      : format === "24h"
        ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
        : { hour: "numeric", minute: "2-digit", hourCycle: "h12" };
  return new Intl.DateTimeFormat(language, options);
}

/** A time of day: "14:05" or "2:05 PM" (see timeFormatter). */
export function formatTime(
  moment: Date | number,
  language: string,
  format: TimeFormat = dateFormatsNow().time,
  auto?: Intl.DateTimeFormatOptions,
): string {
  return timeFormatter(language, format, auto).format(moment);
}

/** A time stored as "14:05" (collections). With "auto" it stays as stored. */
export function formatClock(
  hhmm: string,
  language: string,
  format: TimeFormat = dateFormatsNow().time,
): string {
  const [hours, minutes] = hhmm.split(":").map(Number);
  if (format === "auto" || !Number.isInteger(hours) || !Number.isInteger(minutes)) return hhmm;
  return formatTime(new Date(2000, 0, 1, hours, minutes), language, format);
}

/**
 * Writes moments with day and time, for versions, backups and the like: "04.12.2026, 14:05". Built
 * once for many moments (tables, lists).
 */
export function momentFormatter(
  language: string,
  formats: DateFormats = dateFormatsNow(),
): (moment: Date | number) => string {
  if (formats.date === "auto" && formats.time === "auto") {
    const both = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" });
    return (moment) => both.format(moment);
  }
  const day = dayWriter(language, formats.date);
  const time = timeFormatter(language, formats.time);
  return (moment) => {
    const at = new Date(moment);
    return `${day(at.getFullYear(), at.getMonth() + 1, at.getDate())}, ${time.format(at)}`;
  };
}

/** A moment with day and time: "04.12.2026, 14:05" (see momentFormatter). */
export function formatMoment(
  moment: Date | number,
  language: string,
  formats: DateFormats = dateFormatsNow(),
): string {
  return momentFormatter(language, formats)(moment);
}

/** A moment with its weekday in words ("Freitag, 4. Dezember 2026 um 14:05"); its time as chosen. */
export function formatMomentLong(
  moment: Date | number,
  language: string,
  time: TimeFormat = dateFormatsNow().time,
): string {
  if (time === "auto") {
    return new Intl.DateTimeFormat(language, { dateStyle: "full", timeStyle: "short" }).format(
      moment,
    );
  }
  const at = new Date(moment);
  return `${formatDayLong(at, language)}, ${formatTime(at, language, time)}`;
}

/** How a day is stored: "2026-12-24". */
export const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

/** The day of a stored key at midnight local time, or null if the key is no day ("2026-02-30"). */
export function dayOfKey(key: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const day = new Date(year, month - 1, date);
  const exists =
    year >= 1000 &&
    day.getFullYear() === year &&
    day.getMonth() === month - 1 &&
    day.getDate() === date;
  return exists ? day : null;
}

/** The language of the interface, also where its provider is not around (copies, previews). */
export const interfaceLanguage = (): string =>
  globalThis.document?.documentElement.lang || globalThis.navigator?.language || "en";

/** A stored day as the interface shows it; the key itself if it is no day. */
export function dayText(
  key: string,
  language: string = interfaceLanguage(),
  format: DateFormat = dateFormatsNow().date,
): string {
  const day = dayOfKey(key);
  return day ? formatDay(day, language, format) : key;
}
