import { describe, expect, it } from "vitest";
import {
  barWidth,
  dayPart,
  editableNumber,
  formatDate,
  formatNumber,
  momentOf,
  momentPart,
  parseNumber,
  toggledAllDay,
} from "./cellValues";
import type { PropertyConfig } from "./schema";

const config = (changes: Partial<PropertyConfig> = {}): PropertyConfig => ({
  numberStyle: "plain",
  decimals: null,
  bar: false,
  withTime: false,
  range: false,
  target: null,
  reverse: null,
  reverseOf: null,
  ...changes,
});
// Number formats use a non-breaking space before the unit.
const plain = (text: string) => text.replace(/\s/g, " ");

describe("cell values", () => {
  it("reads numbers with comma or point, like the core", () => {
    expect(parseNumber("12,5")).toBe(12.5);
    expect(parseNumber(" -3 ")).toBe(-3);
    expect(parseNumber("1.5")).toBe(1.5);
    expect(parseNumber("+7")).toBe(7);
    expect(parseNumber(",5")).toBe(0.5);
    expect(parseNumber("zwölf")).toBeNull();
    expect(parseNumber("1.234,5")).toBeNull();
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("1e999")).toBeNull();
  });

  it("shows numbers in their format (DB-05)", () => {
    expect(formatNumber(1234.5, config(), "de")).toBe("1.234,5");
    expect(formatNumber(12.5, config({ decimals: 2 }), "de")).toBe("12,50");
    expect(plain(formatNumber(12.5, config({ numberStyle: "EUR", decimals: 2 }), "de"))).toBe(
      "12,50 €",
    );
    expect(plain(formatNumber(42, config({ numberStyle: "percent" }), "de"))).toBe("42 %");
    expect(plain(formatNumber(12.5, config({ numberStyle: "percent" }), "de"))).toBe("12,5 %");
    expect(plain(formatNumber(33.3, config({ numberStyle: "percent" }), "de"))).toBe("33,3 %");
    expect(formatNumber(12.5, config({ numberStyle: "USD" }), "en")).toBe("$12.50");
    expect(editableNumber(1234.5, "de")).toBe("1234,5");
    expect(editableNumber(1234.5, "en")).toBe("1234.5");
    expect(barWidth(42)).toBe(42);
    expect(barWidth(-1)).toBe(0);
    expect(barWidth(500)).toBe(100);
  });

  it("keeps a moment's time zone and a day without one (DB-09, G6)", () => {
    expect(momentOf("2026-10-28T14:30", 60)).toBe("2026-10-28T14:30:00+01:00");
    expect(momentOf("2026-10-28T14:30", 0)).toBe("2026-10-28T14:30:00+00:00");
    expect(momentOf("2026-10-28T14:30", -330)).toBe("2026-10-28T14:30:00-05:30");
    expect(momentPart("2026-10-28T14:30:00+01:00")).toBe("2026-10-28T14:30");
    expect(momentPart("2026-10-28")).toBe("2026-10-28T00:00");
    expect(dayPart("2026-10-28T14:30:00+01:00")).toBe("2026-10-28");
    expect(dayPart("2026-10-28")).toBe("2026-10-28");
  });

  it("shows dates for reading, whatever the time zone of this computer", () => {
    expect(formatDate({ t: "date", start: "2026-10-28" }, "de")).toBe("28.10.2026");
    expect(formatDate({ t: "date", start: "2026-10-28T14:30:00+01:00" }, "de")).toBe(
      "28.10.2026 14:30",
    );
    expect(formatDate({ t: "date", start: "2026-10-28", end: "2026-10-30" }, "de")).toBe(
      "28.10.2026 – 30.10.2026",
    );
  });

  it("shows dates in the format chosen on this device (SET-12)", () => {
    const moment = { t: "date", start: "2026-10-28T14:30:00+01:00" } as const;
    expect(formatDate(moment, "de", { date: "ymd", time: "auto" })).toBe("2026-10-28 14:30");
    expect(formatDate(moment, "de", { date: "mdy", time: "12h" })).toMatch(
      /^10\/28\/2026 2:30\sPM$/,
    );
    expect(
      formatDate({ t: "date", start: "2026-10-28", end: "2026-10-30" }, "en", {
        date: "long",
        time: "24h",
      }),
    ).toBe("October 28, 2026 – October 30, 2026");
  });

  it("switches a value between whole days and times (M19-3)", () => {
    // Times → days: the days the moments show, an end only if it is a later day.
    expect(
      toggledAllDay(
        { t: "date", start: "2026-11-10T09:00:00+01:00", end: "2026-11-10T10:00:00+01:00" },
        true,
        true,
        "Europe/Berlin",
      ),
    ).toEqual({ t: "date", start: "2026-11-10" });
    expect(
      toggledAllDay(
        { t: "date", start: "2026-11-10T22:00:00-05:00", end: "2026-11-12T08:00:00-05:00" },
        true,
        true,
        "America/New_York",
      ),
    ).toEqual({ t: "date", start: "2026-11-10", end: "2026-11-12" });
    // Days → times: 09:00 to 10:00 in this time zone; without "range" no end is added.
    const timed = toggledAllDay({ t: "date", start: "2026-11-10" }, false, true, "Zone/Here");
    expect(timed.start.slice(0, 16)).toBe("2026-11-10T09:00");
    expect(timed.end?.slice(0, 16)).toBe("2026-11-10T10:00");
    expect(timed.tz).toBe("Zone/Here");
    expect(new Date(timed.start).getHours()).toBe(9);
    const single = toggledAllDay({ t: "date", start: "2026-11-10" }, false, false, "Zone/Here");
    expect(single.end).toBeUndefined();
    const trip = toggledAllDay(
      { t: "date", start: "2026-11-10", end: "2026-11-12" },
      false,
      false,
      "Zone/Here",
    );
    expect(trip.end?.slice(0, 16)).toBe("2026-11-12T10:00");
  });
});
