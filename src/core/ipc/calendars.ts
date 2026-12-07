// Calendars from outside (M19-5, D-93): calendar files the app keeps a copy of, read only.
import { invoke } from "@tauri-apps/api/core";
import { announced, calendarSourceWrites } from "./announce";

/** A calendar from outside on this device (M19-5, D-93): a calendar file the app keeps a copy of. */
export interface CalendarSource {
  id: string;
  name: string;
  /** Where the file came from, for reading it again. */
  original: string | null;
  readAt: number;
}

/** One occurrence from a calendar from outside: read only. */
export interface ExternalEvent {
  sourceId: string;
  sourceName: string;
  uid: string;
  title: string;
  /** "2026-11-10" for a day, an instant otherwise; the end is exclusive. */
  start: string;
  end: string;
  location: string | null;
}

export function calendarSources(): Promise<CalendarSource[]> {
  return invoke<CalendarSource[]>("calendar_sources");
}

/** Lets the user choose a calendar file; `null` if nothing was chosen. */
export function addCalendarFile(): Promise<CalendarSource | null> {
  return announced(invoke<CalendarSource | null>("add_calendar_file"), calendarSourceWrites);
}

export function readCalendarAgain(id: string): Promise<CalendarSource> {
  return announced(invoke<CalendarSource>("read_calendar_again", { id }), calendarSourceWrites);
}

/** Removes a calendar from the app after the confirmation in the app; its file stays untouched. */
export function removeCalendar(id: string): Promise<void> {
  return announced(invoke("remove_calendar", { id }), calendarSourceWrites);
}

/** What the calendars from outside hold between two moments; `zone` is this device's time zone. */
export function externalEvents(
  fromMs: number,
  toMs: number,
  zone: string,
): Promise<ExternalEvent[]> {
  return invoke<ExternalEvent[]>("external_events", { fromMs, toMs, zone });
}
