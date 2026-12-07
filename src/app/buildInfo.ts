// What this build is (D-114): the version of package.json and the day of the build, both written in
// by Vite (vite.config.ts), whether it is a development build, and the system it runs on.

import { type DateFormat, dateFormatsNow, writeDay } from "../ui/dateFormat";

declare const __APP_VERSION__: string;
declare const __BUILD_DATE__: string;

export const APP_VERSION: string = __APP_VERSION__;
/** The day of the build as YYYY-MM-DD. */
export const BUILD_DATE: string = __BUILD_DATE__;
export const IS_DEVELOPMENT: boolean = import.meta.env.DEV;

export type PlatformName = "macOS" | "Windows" | "Linux" | null;

/** The desktop system from the browser's own description; null where it is none of the three. */
export function platformName(
  userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent,
): PlatformName {
  if (/Mac OS X|Macintosh/.test(userAgent)) return "macOS";
  if (/Windows/.test(userAgent)) return "Windows";
  if (/Linux|X11/.test(userAgent)) return "Linux";
  return null;
}

/** The build date in the reader's language, e.g. "16.11.2026" or "11/16/2026", or as chosen. */
export function buildDateText(
  locale: string,
  date = BUILD_DATE,
  format: DateFormat = dateFormatsNow().date,
): string {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !month || !day) return date;
  if (format !== "auto") return writeDay(year, month, day, locale, format);
  return new Date(year, month - 1, day).toLocaleDateString(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}
