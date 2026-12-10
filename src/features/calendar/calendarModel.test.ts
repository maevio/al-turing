import { describe, expect, it } from "vitest";
import type { CalendarItem } from "../../core/ipc";
import {
  addDays,
  byDay,
  type CalendarEvent,
  daysBetween,
  fromExternal,
  monthGrid,
  onDay,
  outsideArchive,
  placeTimed,
  shiftDate,
  step,
  toEvent,
  upcoming,
  weekDays,
  windowOf,
} from "./calendarModel";

const item = (fields: Partial<CalendarItem>): CalendarItem => ({
  recordId: "r",
  collectionId: "c",
  collectionTitle: "Termine",
  propertyId: "p",
  propertyName: "Zeit",
  title: "Termin",
  start: "2026-11-10",
  end: null,
  tz: null,
  ...fields,
});

const event = (fields: Partial<CalendarItem>): CalendarEvent => {
  const made = toEvent(item(fields));
  if (!made) throw new Error("no event");
  return made;
};

describe("calendar model (M19-2)", () => {
  it("reads whole days as floating days and moments as instants", () => {
    const day = event({ start: "2026-11-10" });
    expect(day.allDay).toBe(true);
    expect(day.start).toEqual(new Date(2026, 10, 10));
    expect(day.end).toEqual(new Date(2026, 10, 11));
    const trip = event({ start: "2026-11-12", end: "2026-11-14" });
    expect(trip.end).toEqual(new Date(2026, 10, 15));
    const moment = event({ start: "2026-11-10T09:30:00+01:00", end: "2026-11-10T10:30:00+01:00" });
    expect(moment.allDay).toBe(false);
    expect(moment.end.getTime() - moment.start.getTime()).toBe(60 * 60_000);
    expect(toEvent(item({ start: "kaputt" }))).toBeNull();
    // An end before the start (typed wrongly) is not a negative length.
    expect(event({ start: "2026-11-10T10:00:00Z", end: "2026-11-10T09:00:00Z" }).end).toEqual(
      new Date("2026-11-10T10:00:00Z"),
    );
  });

  it("lays out months in six weeks from Monday, and steps through months, weeks and the list", () => {
    const grid = monthGrid(new Date(2026, 10, 18), "monday");
    expect(grid).toHaveLength(42);
    expect(grid[0]).toEqual(new Date(2026, 9, 26));
    expect(grid[0]?.getDay()).toBe(1);
    expect(weekDays(new Date(2026, 10, 15), "monday").map((day) => day.getDate())).toEqual([
      9, 10, 11, 12, 13, 14, 15,
    ]);
    expect(windowOf("week", new Date(2026, 10, 12), "monday")).toEqual({
      from: new Date(2026, 10, 9),
      to: new Date(2026, 10, 16),
    });
    expect(step("month", new Date(2026, 10, 30), 1)).toEqual(new Date(2026, 11, 1));
    expect(step("week", new Date(2026, 10, 12, 15), -1)).toEqual(new Date(2026, 10, 5));
    expect(addDays(new Date(2026, 2, 28, 12), 1)).toEqual(new Date(2026, 2, 29, 12));
  });

  it("begins weeks and months on Sunday when that is the first day of the week (D-134)", () => {
    // 1 November 2026 is a Sunday: the month needs no days of October before it.
    const grid = monthGrid(new Date(2026, 10, 18), "sunday");
    expect(grid[0]).toEqual(new Date(2026, 10, 1));
    expect(grid.every((day, at) => day.getDay() === at % 7)).toBe(true);
    // A Sunday starts its own week instead of ending the one before.
    expect(weekDays(new Date(2026, 10, 15), "sunday").map((day) => day.getDate())).toEqual([
      15, 16, 17, 18, 19, 20, 21,
    ]);
    expect(windowOf("week", new Date(2026, 10, 14), "sunday")).toEqual({
      from: new Date(2026, 10, 8),
      to: new Date(2026, 10, 15),
    });
    expect(windowOf("month", new Date(2026, 1, 10), "sunday").from).toEqual(new Date(2026, 1, 1));
    expect(windowOf("list", new Date(2026, 10, 18), "sunday").from).toEqual(new Date(2026, 10, 18));
  });

  it("puts events on the days they take place, whole days first", () => {
    const trip = event({ start: "2026-11-12", end: "2026-11-14", title: "Urlaub" });
    const dentist = event({ start: "2026-11-13T09:30:00+01:00", title: "Zahnarzt", recordId: "z" });
    expect(onDay(trip, new Date(2026, 10, 14))).toBe(true);
    expect(onDay(trip, new Date(2026, 10, 15))).toBe(false);
    const days = byDay([dentist, trip], new Date(2026, 10, 12), 5);
    expect(days.map(({ day, events }) => [day.getDate(), events.map((one) => one.title)])).toEqual([
      [12, ["Urlaub"]],
      [13, ["Urlaub", "Zahnarzt"]],
      [14, ["Urlaub"]],
    ]);
  });

  it("places timed events in the week view, overlapping ones side by side", () => {
    const at = (time: string, end: string, title: string) =>
      event({
        start: `2026-11-10T${time}:00`,
        end: `2026-11-10T${end}:00`,
        title,
        recordId: title,
      });
    const placed = placeTimed(
      [at("09:00", "10:00", "A"), at("09:30", "11:00", "B"), at("12:00", "12:00", "C")],
      new Date(2026, 10, 10),
    );
    const [a, b, c] = placed;
    expect([a?.top, a?.height, a?.column, a?.columns]).toEqual([540, 60, 0, 2]);
    expect([b?.column, b?.columns]).toEqual([1, 2]);
    // A moment gets the shortest drawn length and the whole width.
    expect([c?.height, c?.column, c?.columns]).toEqual([30, 0, 1]);
  });

  it("moves dates by whole days: the time of day and the length stay (BH-DND-13)", () => {
    expect(daysBetween(new Date(2026, 9, 24, 23), new Date(2026, 9, 26, 1))).toBe(2);
    // Whole days, also across months and with an end.
    expect(shiftDate({ t: "date", start: "2026-11-30", end: "2026-12-01" }, 3, "UTC")).toEqual({
      t: "date",
      start: "2026-12-03",
      end: "2026-12-04",
    });
    // A moment from elsewhere keeps its offset and its seconds.
    expect(
      shiftDate({ t: "date", start: "2026-10-24T09:00:00+02:00", tz: "Asia/Tokyo" }, 2, "UTC"),
    ).toEqual({ t: "date", start: "2026-10-26T09:00:00+02:00", tz: "Asia/Tokyo" });
    expect(shiftDate({ t: "date", start: "2026-11-10T08:15:30.5Z" }, -1, "UTC")).toEqual({
      t: "date",
      start: "2026-11-09T08:15:30.5Z",
    });
    // Something unreadable is left alone.
    expect(shiftDate({ t: "date", start: "morgen" }, 1, "UTC")).toBeNull();
    expect(shiftDate({ t: "date", start: "2026-11-10", end: "bald" }, 1, "UTC")).toBeNull();
  });

  it("keeps the wall clock of a moment from this time zone across a daylight saving change", () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = "2026-10-24T09:00";
    const start = new Date(local);
    const offset = -start.getTimezoneOffset();
    const sign = offset < 0 ? "-" : "+";
    const two = (value: number) => String(Math.abs(value)).padStart(2, "0");
    const stored = `${local}:00${sign}${two(Math.trunc(offset / 60))}:${two(offset % 60)}`;
    const moved = shiftDate({ t: "date", start: stored, tz: zone }, 3, zone);
    // 09:00 local three days later, whatever the clocks did in between.
    expect(new Date(moved?.start ?? "").getHours()).toBe(9);
    expect(new Date(moved?.start ?? "").getDate()).toBe(27);
    expect(moved?.start.slice(0, 16)).toBe("2026-10-27T09:00");
  });

  it("lists what is still to come, each event once, under the day it shows up first (M19-4)", () => {
    const now = new Date(2026, 10, 10, 12, 0);
    const at = (start: string, end: string | null, title: string) =>
      event({ start, end, title, recordId: title });
    const groups = upcoming(
      [
        at("2026-11-10T09:00:00", "2026-11-10T10:00:00", "Vorbei"),
        at("2026-11-10T11:00:00", "2026-11-10T13:00:00", "Läuft"),
        at("2026-11-10T08:00:00", null, "Moment vorbei"),
        at("2026-11-09", "2026-11-11", "Urlaub"),
        at("2026-11-11T09:00:00", null, "Zahnarzt"),
        at("2026-11-17", null, "Zu spät"),
      ],
      now,
      7,
    );
    expect(
      groups.map(({ day, events }) => [day.getDate(), events.map((one) => one.title)]),
    ).toEqual([
      [10, ["Urlaub", "Läuft"]],
      [11, ["Zahnarzt"]],
    ]);
  });

  it("reads occurrences from calendar files with their exclusive ends (M19-5)", () => {
    const base = { sourceId: "s", sourceName: "Feiertage", uid: "u", location: null };
    const holiday = fromExternal({
      ...base,
      title: "Feiertag",
      start: "2026-12-31",
      end: "2027-01-01",
    });
    expect(holiday?.allDay).toBe(true);
    expect(holiday?.end).toEqual(new Date(2027, 0, 1));
    expect(holiday?.collectionId).toBe("ics:s");
    expect(holiday?.external).toEqual({ sourceId: "s", location: null });
    const call = fromExternal({
      ...base,
      title: "Anruf",
      start: "2026-11-10T08:00:00Z",
      end: "2026-11-10T08:30:00Z",
      location: "Telefon",
    });
    expect(call && call.end.getTime() - call.start.getTime()).toBe(30 * 60_000);
    // A day without a later end lasts that day; nonsense is left out.
    expect(
      fromExternal({ ...base, title: "Tag", start: "2026-11-10", end: "2026-11-10" })?.end,
    ).toEqual(new Date(2026, 10, 11));
    expect(fromExternal({ ...base, title: "Kaputt", start: "bald", end: "" })).toBeNull();
  });

  it("leaves out the events of collections in the archive, never those of calendar files", () => {
    const base = toEvent(item({}));
    if (!base) throw new Error("no event");
    const archived = { ...base, key: "a", collectionId: "c-archived" };
    const file = {
      ...base,
      key: "f",
      collectionId: "c-archived",
      external: { sourceId: "s", location: null },
    };
    const owners = new Map([["c-archived", "c-archived"]]);
    expect(outsideArchive([base, archived, file], owners).map((event) => event.key)).toEqual([
      base.key,
      "f",
    ]);
  });
});
