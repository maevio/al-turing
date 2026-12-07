// When a schedule of a template is due (TPL-04, D-112, docs/TEMPLATES.md §11): the days to make,
// missed ones included, and the next day. The schedules themselves live in the workspace document
// (features/workspace/schedules.ts).
import type { Schedule, ScheduleSettings } from "../workspace/schedules";
import { dayKey } from "./dailyNote";

/** At most this many missed days are made per schedule at once; older ones are left out. */
export const MAX_CATCH_UP = 31;
// Days further back than this are not looked at (a schedule left alone for years).
const LOOK_BACK_DAYS = 1000;

/** "YYYY-MM-DD" as a local date at midnight. */
export function parseDay(day: string): Date {
  const [year = 1970, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date);
}

export function addDays(day: string, count: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + count);
  return dayKey(date);
}

/** ISO day of the week: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: Date): number {
  return date.getDay() === 0 ? 7 : date.getDay();
}

/** Whether something is due on `day` (not looking at `from` or `lastDone`). */
export function matches(
  settings: Pick<ScheduleSettings, "repeat" | "weekdays" | "monthDay">,
  day: string,
): boolean {
  const date = parseDay(day);
  if (settings.repeat === "day") return true;
  if (settings.repeat === "week") return settings.weekdays.includes(isoWeekday(date));
  const lastOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return date.getDate() === Math.min(settings.monthDay, lastOfMonth);
}

/**
 * The days still to be made up to and including `today`, oldest first: at most MAX_CATCH_UP, the
 * newest ones. `skipped` says whether older due days were left out.
 */
export function dueDays(schedule: Schedule, today: string): { days: string[]; skipped: boolean } {
  let first = schedule.lastDone ? addDays(schedule.lastDone, 1) : schedule.from;
  let skipped = false;
  const earliest = addDays(today, -LOOK_BACK_DAYS);
  if (first < earliest) {
    first = earliest;
    skipped = true;
  }
  const days: string[] = [];
  for (let day = first; day <= today; day = addDays(day, 1)) {
    if (matches(schedule, day)) days.push(day);
  }
  if (days.length > MAX_CATCH_UP) {
    days.splice(0, days.length - MAX_CATCH_UP);
    skipped = true;
  }
  return { days, skipped };
}

/** The next day something will be made, from `today` on (null if none within a year and a bit). */
export function nextDay(
  schedule: Pick<Schedule, "repeat" | "weekdays" | "monthDay" | "lastDone">,
  today: string,
): string | null {
  let day = schedule.lastDone && schedule.lastDone >= today ? addDays(schedule.lastDone, 1) : today;
  for (let step = 0; step < 400; step++, day = addDays(day, 1)) {
    if (matches(schedule, day)) return day;
  }
  return null;
}

/** The mark of a page made for a day, so that the day is never made twice. */
export function scheduleMark(templateId: string, day: string): string {
  return `${templateId}/${day}`;
}
