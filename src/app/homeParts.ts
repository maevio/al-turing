// Parts of the start page that need no React (D-141): when a page was changed, in the few words a
// list has room for, and the days of this month as the dots of the date card.
import { type DateFormats, formatDay, timeFormatter } from "../ui/dateFormat";
import { daysIntoWeek, type WeekStart } from "../ui/weekStart";

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** Calendar days from `earlier` to `later` in local time: 0 on the same day, negative backwards. */
function daysBetween(earlier: Date, later: Date): number {
  // Rounded, as a day with a change of the clock has 23 or 25 hours.
  return Math.round((startOfDay(later).getTime() - startOfDay(earlier).getTime()) / 86_400_000);
}

/**
 * When a page was changed, for the list of recent pages: the time today, `yesterday` for the day
 * before, the weekday within the week, otherwise the day ("20. Nov." or as chosen in the settings).
 * A moment after today (the clock of another device) is written as its day.
 */
export function editedWhen(
  at: number,
  now: Date,
  language: string,
  formats: DateFormats,
  yesterday: string,
): string {
  const moment = new Date(at);
  const days = daysBetween(moment, now);
  if (days === 0) {
    return timeFormatter(language, formats.time, { hour: "2-digit", minute: "2-digit" }).format(
      moment,
    );
  }
  if (days === 1) return yesterday;
  if (days > 1 && days < 7) {
    return new Intl.DateTimeFormat(language, { weekday: "long" }).format(moment);
  }
  if (formats.date !== "auto") return formatDay(moment, language, formats.date);
  const sameYear = moment.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(language, {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(moment);
}

/**
 * The cells of the month of `today` for the date card, in rows of seven from the chosen first day
 * of the week: numbers below 1 are the empty cells before the first, then the days 1 to 28–31.
 */
export function monthDots(today: Date, start: WeekStart): { cells: number[]; today: number } {
  const first = new Date(today.getFullYear(), today.getMonth(), 1);
  const lead = daysIntoWeek(first, start);
  const days = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  return {
    cells: Array.from({ length: lead + days }, (_, at) => at - lead + 1),
    today: today.getDate(),
  };
}
