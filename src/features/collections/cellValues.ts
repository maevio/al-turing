// Turning values into what a cell shows and what someone typed into values (DB-05, DB-09). The
// core converts between types (D-71); this is only about one value and its display settings.
import type { CellValue } from "../../core/ipc";
import { type DateFormats, dateFormatsNow, formatClock, writeDay } from "../../ui/dateFormat";
import type { NumberStyle, PropertyConfig } from "./schema";

/** "12,5" or "1.5" as a number; `null` if it is none (like `parse_number` in the core). */
export function parseNumber(text: string): number | null {
  const cleaned = text.replace(/\s/g, "").replace(",", ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const number = Number(cleaned);
  return Number.isFinite(number) ? number : null;
}

const CURRENCIES: readonly NumberStyle[] = ["EUR", "USD", "GBP", "CHF"];

/** A number as its property shows it; percent values are stored as entered (42 is "42 %"). */
export function formatNumber(value: number, config: PropertyConfig, language: string): string {
  const digits =
    config.decimals === null
      ? {}
      : { minimumFractionDigits: config.decimals, maximumFractionDigits: config.decimals };
  if (config.numberStyle === "percent") {
    return new Intl.NumberFormat(language, {
      style: "percent",
      maximumFractionDigits: 20,
      ...digits,
      // Dividing leaves floating point noise (33.3 would show as 33.299999999999996 %).
    }).format(Number((value / 100).toPrecision(15)));
  }
  if (CURRENCIES.includes(config.numberStyle)) {
    return new Intl.NumberFormat(language, {
      style: "currency",
      currency: config.numberStyle,
      ...digits,
    }).format(value);
  }
  return new Intl.NumberFormat(language, { maximumFractionDigits: 20, ...digits }).format(value);
}

/** The number while it is being edited: no grouping, the language's decimal mark. */
export function editableNumber(value: number, language: string): string {
  return new Intl.NumberFormat(language, {
    useGrouping: false,
    maximumFractionDigits: 20,
  }).format(value);
}

/** Width of the optional bar in percent: values count from 0 to 100. */
export function barWidth(value: number): number {
  return Math.max(0, Math.min(100, value));
}

const two = (value: number) => String(Math.abs(value)).padStart(2, "0");

/**
 * A moment from a `datetime-local` field as ISO with the local offset, e.g.
 * "2026-10-28T14:30:00+01:00" (spec G6: moments keep their time zone, D-71).
 */
export function momentOf(local: string, offsetMinutes: number): string {
  const sign = offsetMinutes < 0 ? "-" : "+";
  const hours = two(Math.trunc(offsetMinutes / 60));
  return `${local.slice(0, 16)}:00${sign}${hours}:${two(offsetMinutes % 60)}`;
}

/** What a `date` field shows for a stored date (a moment shows its day). */
export const dayPart = (stored: string): string => stored.slice(0, 10);

/**
 * What a `datetime-local` field shows for a stored date: the wall clock where it was entered. A
 * day without a time starts at midnight.
 */
export const momentPart = (stored: string): string =>
  stored.length >= 16 ? stored.slice(0, 16) : `${stored.slice(0, 10)}T00:00`;

/** A whole day ("2026-11-10") at a time of day, as a moment in this time zone. */
function atTime(day: string, time: string): string {
  const local = `${day.slice(0, 10)}T${time}`;
  return momentOf(local, -new Date(local).getTimezoneOffset());
}

/**
 * Switches a value between whole days and times (M19-3): days keep the dates the moments show;
 * times start at 09:00 and, with an end, end at 10:00 (as a new event in the calendar does).
 */
export function toggledAllDay(
  value: Extract<CellValue, { t: "date" }>,
  allDay: boolean,
  range: boolean,
  zone: string,
): Extract<CellValue, { t: "date" }> {
  if (allDay) {
    const start = dayPart(value.start);
    const end = value.end ? dayPart(value.end) : undefined;
    return { t: "date", start, ...(end && end > start ? { end } : {}) };
  }
  const endDay = value.end ?? (range ? value.start : undefined);
  return {
    t: "date",
    start: atTime(value.start, "09:00"),
    ...(endDay ? { end: atTime(endDay, "10:00") } : {}),
    tz: zone,
  };
}

/**
 * A date for reading, as on a card: days as days, moments with their time where they were entered
 * (the stored wall clock, not converted), both in the format of this device (SET-12).
 */
export function formatDate(
  value: Extract<CellValue, { t: "date" }>,
  language: string,
  formats: DateFormats = dateFormatsNow(),
): string {
  const one = (stored: string) => {
    const [year, month, day] = dayPart(stored).split("-").map(Number);
    const date = writeDay(year ?? 1970, month ?? 1, day ?? 1, language, formats.date);
    if (stored.length <= 10) return date;
    return `${date} ${formatClock(stored.slice(11, 16), language, formats.time)}`;
  };
  return value.end ? `${one(value.start)} – ${one(value.end)}` : one(value.start);
}
