// Placeholders in a template's title and text (TPL-03, docs/TEMPLATES.md §5): `{{datum}}`, `{{date}}` and
// friends become the date and time of the moment the page is made, in the language of the interface
// and the date and time format of this device (SET-12).
// German and English names both work, in any case; anything else between braces stays as it is.
import type { Language } from "../../i18n/messages";
import { type DateFormats, dateFormatsNow, formatDay, formatTime } from "../../ui/dateFormat";
import type { TextChange } from "./copy";

type Part = "date" | "weekday" | "time" | "week" | "year";

const NAMES: Record<string, Part> = {
  datum: "date",
  date: "date",
  wochentag: "weekday",
  weekday: "weekday",
  uhrzeit: "time",
  time: "time",
  woche: "week",
  week: "week",
  jahr: "year",
  year: "year",
};

/** The names a template can use, German first, as the overview lists them. */
export const PLACEHOLDERS: { de: string; en: string; part: Part }[] = [
  { de: "datum", en: "date", part: "date" },
  { de: "wochentag", en: "weekday", part: "weekday" },
  { de: "uhrzeit", en: "time", part: "time" },
  { de: "woche", en: "week", part: "week" },
  { de: "jahr", en: "year", part: "year" },
];

const PATTERN = /\{\{\s*([a-zA-Z]+)\s*\}\}/g;

export const LOCALES: Record<Language, string> = { de: "de-DE", en: "en-US" };

/** The calendar week after ISO 8601: weeks start on Monday, week 1 holds the year's first Thursday. */
export function isoWeek(date: Date): number {
  const day = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const weekday = day.getUTCDay() || 7;
  // The Thursday of this week decides the year the week belongs to.
  day.setUTCDate(day.getUTCDate() + 4 - weekday);
  const firstOfYear = Date.UTC(day.getUTCFullYear(), 0, 1);
  return Math.ceil(((day.getTime() - firstOfYear) / 86_400_000 + 1) / 7);
}

/** What a placeholder stands for at `now`, in `language` and the date formats of this device. */
export function placeholderValue(
  part: Part,
  now: Date,
  language: Language,
  formats: DateFormats = dateFormatsNow(),
): string {
  const locale = LOCALES[language];
  switch (part) {
    case "date":
      if (formats.date !== "auto") return formatDay(now, locale, formats.date);
      return language === "de"
        ? new Intl.DateTimeFormat(locale, {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
          }).format(now)
        : new Intl.DateTimeFormat(locale, {
            day: "numeric",
            month: "short",
            year: "numeric",
          }).format(now);
    case "weekday":
      return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(now);
    case "time":
      return formatTime(now, locale, formats.time, { hour: "numeric", minute: "2-digit" });
    case "week":
      return String(isoWeek(now));
    case "year":
      return String(now.getFullYear());
  }
}

/** Replaces the known placeholders in a text; the moment is fixed, so title and text agree. */
export function fillPlaceholders(
  now: Date,
  language: Language,
  formats: DateFormats = dateFormatsNow(),
): TextChange {
  return (text) =>
    text.replace(PATTERN, (whole, name: string) => {
      const part = NAMES[name.toLowerCase()];
      return part ? placeholderValue(part, now, language, formats) : whole;
    });
}
