// What the calendar draws (M19-2, D-93), from the stored date values: whole days are floating days
// (spec G6, shown on that day everywhere), moments are instants shown in the local time zone. Weeks
// start on the day chosen on this device (SET-12, D-134). Pure functions, so they are easy to test.
import type { CalendarItem, CellValue, ExternalEvent } from "../../core/ipc";
import { daysIntoWeek, type WeekStart } from "../../ui/weekStart";
import { momentOf } from "../collections/cellValues";

export type DateValue = Extract<CellValue, { t: "date" }>;

export interface CalendarEvent {
  /** Record and property: a record with two dates shows twice. */
  key: string;
  recordId: string;
  propertyId: string;
  /** The value as stored, for moving it. */
  value: DateValue;
  collectionId: string;
  collectionTitle: string;
  title: string;
  start: Date;
  /** Exclusive: a whole day ends at midnight after it; a moment without end ends where it starts. */
  end: Date;
  allDay: boolean;
  /** From a calendar file (M19-5): read only, no record behind it. */
  external?: { sourceId: string; location: string | null };
}

/** The legend's key for a calendar from outside, beside the collection ids. */
export const sourceKey = (sourceId: string) => `ics:${sourceId}`;

export type CalendarMode = "month" | "week" | "list";

const DAY_MS = 86_400_000;
/** Days the list shows from its first day on. */
export const LIST_DAYS = 30;

/** Midnight of a floating day ("2026-11-10") in local time. */
function localDay(text: string): Date | null {
  const [year, month, day] = text.slice(0, 10).split("-").map(Number);
  if (!year || !month || !day) return null;
  return new Date(year, month - 1, day);
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The same wall-clock time `count` days later (stays right across daylight saving changes). */
export function addDays(date: Date, count: number): Date {
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + count,
    date.getHours(),
    date.getMinutes(),
  );
}

export function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function startOfWeek(date: Date, start: WeekStart): Date {
  const day = startOfDay(date);
  return addDays(day, -daysIntoWeek(day, start));
}

export function toEvent(item: CalendarItem): CalendarEvent | null {
  const allDay = item.start.length === 10;
  const start = allDay ? localDay(item.start) : new Date(item.start);
  if (!start || Number.isNaN(start.getTime())) return null;
  let end: Date;
  if (allDay) {
    const last = (item.end ? localDay(item.end) : null) ?? start;
    end = addDays(new Date(Math.max(last.getTime(), start.getTime())), 1);
  } else {
    const until = item.end ? new Date(item.end) : start;
    end = Number.isNaN(until.getTime()) || until < start ? start : until;
  }
  return {
    key: `${item.recordId}:${item.propertyId}`,
    recordId: item.recordId,
    propertyId: item.propertyId,
    value: {
      t: "date",
      start: item.start,
      ...(item.end ? { end: item.end } : {}),
      ...(item.tz ? { tz: item.tz } : {}),
    },
    collectionId: item.collectionId,
    collectionTitle: item.collectionTitle,
    title: item.title,
    start,
    end,
    allDay,
  };
}

/** An occurrence from a calendar file; its end is exclusive, as calendar files write it. */
export function fromExternal(item: ExternalEvent): CalendarEvent | null {
  const allDay = item.start.length === 10;
  const start = allDay ? localDay(item.start) : new Date(item.start);
  if (!start || Number.isNaN(start.getTime())) return null;
  const given = allDay ? localDay(item.end) : new Date(item.end);
  const end =
    given && !Number.isNaN(given.getTime()) && given > start
      ? given
      : allDay
        ? addDays(start, 1)
        : start;
  return {
    key: `${sourceKey(item.sourceId)}:${item.uid}:${item.start}`,
    recordId: "",
    propertyId: "",
    value: { t: "date", start: item.start },
    collectionId: sourceKey(item.sourceId),
    collectionTitle: item.sourceName,
    title: item.title,
    start,
    end,
    allDay,
    external: { sourceId: item.sourceId, location: item.location },
  };
}

/** The 42 days (six weeks from the first day of a week) that show the month of `anchor`. */
export function monthGrid(anchor: Date, start: WeekStart): Date[] {
  const first = startOfWeek(new Date(anchor.getFullYear(), anchor.getMonth(), 1), start);
  return Array.from({ length: 42 }, (_, at) => addDays(first, at));
}

export function weekDays(anchor: Date, start: WeekStart): Date[] {
  const first = startOfWeek(anchor, start);
  return Array.from({ length: 7 }, (_, at) => addDays(first, at));
}

/** The time a mode shows around `anchor`, as [from, to). */
export function windowOf(
  mode: CalendarMode,
  anchor: Date,
  start: WeekStart,
): { from: Date; to: Date } {
  if (mode === "month") {
    const days = monthGrid(anchor, start);
    return { from: days[0] ?? startOfDay(anchor), to: addDays(days[41] ?? anchor, 1) };
  }
  if (mode === "week") {
    const first = startOfWeek(anchor, start);
    return { from: first, to: addDays(first, 7) };
  }
  const first = startOfDay(anchor);
  return { from: first, to: addDays(first, LIST_DAYS) };
}

/** The anchor one step further: a month, a week, or the length of the list. */
export function step(mode: CalendarMode, anchor: Date, direction: 1 | -1): Date {
  if (mode === "month") return new Date(anchor.getFullYear(), anchor.getMonth() + direction, 1);
  return addDays(startOfDay(anchor), direction * (mode === "week" ? 7 : LIST_DAYS));
}

/** Whether an event takes place on (some part of) a day. A moment counts on the day it falls on. */
export function onDay(event: CalendarEvent, day: Date): boolean {
  const from = startOfDay(day);
  const to = addDays(from, 1);
  if (event.end.getTime() === event.start.getTime()) return event.start >= from && event.start < to;
  return event.start < to && event.end > from;
}

/** Whole days first, then by start; equal starts by title. */
export function byStart(a: CalendarEvent, b: CalendarEvent): number {
  if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
  return a.start.getTime() - b.start.getTime() || a.title.localeCompare(b.title);
}

/** The days from `from` on that have events, each with its events (an event shows on every day it lasts). */
export function byDay(
  events: CalendarEvent[],
  from: Date,
  days: number,
): { day: Date; events: CalendarEvent[] }[] {
  const groups = [];
  for (let at = 0; at < days; at++) {
    const day = addDays(startOfDay(from), at);
    const today = events.filter((event) => onDay(event, day)).sort(byStart);
    if (today.length > 0) groups.push({ day, events: today });
  }
  return groups;
}

/**
 * Events still to come from `now` on, within `days` days (M19-4): each one once, under the day it
 * shows up first (an event that began earlier and still goes on stands under today).
 */
export function upcoming(
  events: CalendarEvent[],
  now: Date,
  days: number,
): { day: Date; events: CalendarEvent[] }[] {
  const today = startOfDay(now);
  const until = addDays(today, days);
  const groups = new Map<number, CalendarEvent[]>();
  for (const event of events) {
    const moment = event.end.getTime() === event.start.getTime();
    const over = moment ? event.start < now : event.end <= now;
    if (over || event.start >= until) continue;
    const first = event.start < today ? today : startOfDay(event.start);
    groups.set(first.getTime(), [...(groups.get(first.getTime()) ?? []), event]);
  }
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([day, list]) => ({ day: new Date(day), events: list.sort(byStart) }));
}

/** Where a timed event stands in a day of the week view: minutes from midnight, and its column. */
export interface Placement {
  event: CalendarEvent;
  top: number;
  height: number;
  column: number;
  columns: number;
}

/** Shortest drawn length of an event in the week view, in minutes (a moment stays clickable). */
export const MIN_MINUTES = 30;

export function placeTimed(events: CalendarEvent[], day: Date): Placement[] {
  const from = startOfDay(day).getTime();
  const minutes = (time: number) => Math.min(24 * 60, Math.max(0, (time - from) / 60_000));
  const timed = events
    .filter((event) => !event.allDay && onDay(event, day))
    .sort(byStart)
    .map((event) => {
      const top = minutes(event.start.getTime());
      const bottom = Math.max(top + MIN_MINUTES, minutes(event.end.getTime()));
      return { event, top, height: Math.min(bottom, 24 * 60) - top, column: 0, columns: 1 };
    });
  // Events that overlap share the width; each group of overlapping ones gets as many columns as it needs.
  let group: Placement[] = [];
  let groupEnd = -1;
  const close = () => {
    const columns = Math.max(1, ...group.map((placement) => placement.column + 1));
    for (const placement of group) placement.columns = columns;
    group = [];
  };
  for (const placement of timed) {
    if (placement.top >= groupEnd) close();
    const busy = new Set(
      group
        .filter((other) => other.top + other.height > placement.top)
        .map((other) => other.column),
    );
    let column = 0;
    while (busy.has(column)) column++;
    placement.column = column;
    group.push(placement);
    groupEnd = Math.max(groupEnd, placement.top + placement.height);
  }
  close();
  return timed;
}

/** Whole days from one day to another (days with a daylight saving change count as one). */
export function daysBetween(from: Date, to: Date): number {
  return Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY_MS);
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function shiftDay(text: string, days: number): string | null {
  if (!DAY.test(text)) return null;
  const [year = 1970, month = 1, day = 1] = text.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * A moment moved by whole days at the same time of day. Entered in this time zone, its offset follows
 * daylight saving (09:00 stays 09:00 after the clocks change); otherwise it keeps its offset.
 */
function shiftMoment(text: string, days: number, sameZone: boolean): string | null {
  const parts = MOMENT.exec(text);
  const day = parts?.[1] && shiftDay(parts[1], days);
  if (!parts || !day) return null;
  const [, , clock = "00:00", seconds = "", offset = "Z"] = parts;
  if (!sameZone) return `${day}T${clock}${seconds}${offset}`;
  const local = `${day}T${clock}`;
  return momentOf(local, -new Date(local).getTimezoneOffset());
}

/**
 * A date value moved by whole days (BH-DND-13): only the date changes, the time of day and the
 * length stay. Null if a part of it is not a date this app can read (it is then left alone).
 */
export function shiftDate(value: DateValue, days: number, localZone: string): DateValue | null {
  const sameZone = value.tz === localZone;
  const shift = (text: string) =>
    text.length === 10 ? shiftDay(text, days) : shiftMoment(text, days, sameZone);
  const start = shift(value.start);
  const end = value.end === undefined ? undefined : shift(value.end);
  if (start === null || end === null) return null;
  return { ...value, start, ...(end === undefined ? {} : { end }) };
}

/** Milliseconds of a whole day; exported for the views' arithmetic. */
export { DAY_MS };

/**
 * The events the calendar shows: none of collections in the archive (NAV-27), which rest like their
 * schedules; calendar files are never archived.
 */
export function outsideArchive(
  events: readonly CalendarEvent[],
  archiveOwners: ReadonlyMap<string, string>,
): CalendarEvent[] {
  return events.filter((event) => event.external || !archiveOwners.has(event.collectionId));
}
