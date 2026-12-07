import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type DateFormat,
  dateFormatsNow,
  dayKey,
  dayOfKey,
  dayText,
  formatClock,
  formatDay,
  formatDayLong,
  formatMoment,
  formatMomentLong,
  formatTime,
  momentFormatter,
  resetDateFormats,
  setDateFormat,
  setTimeFormat,
  type TimeFormat,
  writeDay,
} from "./dateFormat";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    values,
    writes,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push(key);
      values.set(key, value);
    },
  };
}

// Friday, 4 December 2026: 08:05 in the morning and 14:30 in the afternoon, local time.
const day = new Date(2026, 11, 4);
const morning = new Date(2026, 11, 4, 8, 5);
const afternoon = new Date(2026, 11, 4, 14, 30);

afterEach(() => {
  vi.unstubAllGlobals();
  resetDateFormats();
});

describe("days in the interface (SET-12, ED-25)", () => {
  it("store a day as its ISO date and read it back", () => {
    expect(dayKey(new Date(2027, 0, 5, 23, 59))).toBe("2027-01-05");
    expect(dayOfKey("2027-01-05")).toEqual(new Date(2027, 0, 5));
    expect(dayOfKey("2028-02-29")).toEqual(new Date(2028, 1, 29));
    for (const key of [
      "2027-02-29",
      "2027-02-30",
      "2027-13-01",
      "0999-01-01",
      "5.1.2027",
      "2027-01-05T10:00",
    ]) {
      expect(dayOfKey(key), key).toBeNull();
    }
  });

  it("write a day in the language of the interface", () => {
    expect(formatDay(day, "de")).toBe("04.12.2026");
    expect(formatDay(day, "en")).toBe("Dec 4, 2026");
    expect(formatDayLong(day, "de")).toBe("Freitag, 4. Dezember 2026");
    expect(dayText("2026-12-04", "de")).toBe("04.12.2026");
    expect(dayText("kaputt", "de")).toBe("kaputt");
  });

  it("write a day in each chosen format, whatever the language", () => {
    const shown: Record<DateFormat, [string, string]> = {
      auto: ["04.12.2026", "Dec 4, 2026"],
      dmy: ["04.12.2026", "04.12.2026"],
      "dmy-slash": ["04/12/2026", "04/12/2026"],
      mdy: ["12/04/2026", "12/04/2026"],
      ymd: ["2026-12-04", "2026-12-04"],
      long: ["4. Dezember 2026", "December 4, 2026"],
    };
    for (const [format, [de, en]] of Object.entries(shown) as [DateFormat, [string, string]][]) {
      expect(formatDay(day, "de", format), format).toBe(de);
      expect(formatDay(day, "en", format), format).toBe(en);
      expect(writeDay(2026, 12, 4, "de", format), format).toBe(de);
    }
    // ISO 8601 writes four digits for the year.
    expect(writeDay(999, 1, 5, "de", "ymd")).toBe("0999-01-05");
    expect(dayText("2026-12-04", "en", "ymd")).toBe("2026-12-04");
  });
});

describe("times in the interface (SET-12)", () => {
  it("write a time as the language does, or with 24 or 12 hours", () => {
    expect(formatTime(morning, "de", "auto")).toBe("08:05");
    expect(formatTime(morning, "en", "auto")).toMatch(/^8:05\sAM$/);
    expect(formatTime(morning, "en", "24h")).toBe("08:05");
    expect(formatTime(afternoon, "en", "24h")).toBe("14:30");
    expect(formatTime(morning, "de", "12h")).toMatch(/^8:05\sAM$/);
    expect(formatTime(afternoon, "de", "12h")).toMatch(/^2:30\sPM$/);
    // "auto" keeps the form a place used before the choice existed.
    const twoDigits: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
    expect(formatTime(morning, "en", "auto", twoDigits)).toMatch(/^08:05\sAM$/);
    expect(formatTime(morning, "en", "24h", twoDigits)).toBe("08:05");
  });

  it("write a stored wall clock time, unchanged until a format is chosen", () => {
    expect(formatClock("14:05", "en", "auto")).toBe("14:05");
    expect(formatClock("14:05", "de", "12h")).toMatch(/^2:05\sPM$/);
    expect(formatClock("08:05", "en", "24h")).toBe("08:05");
    expect(formatClock("kaputt", "de", "12h")).toBe("kaputt");
  });

  it("write moments with day and time", () => {
    const auto = { date: "auto", time: "auto" } as const;
    expect(formatMoment(afternoon, "de", auto)).toBe(
      new Intl.DateTimeFormat("de", { dateStyle: "medium", timeStyle: "short" }).format(afternoon),
    );
    expect(formatMoment(afternoon, "de", auto)).toBe("04.12.2026, 14:30");
    expect(formatMoment(afternoon, "en", { date: "ymd", time: "12h" })).toMatch(
      /^2026-12-04, 2:30\sPM$/,
    );
    expect(formatMoment(afternoon.getTime(), "en", { date: "auto", time: "24h" })).toBe(
      "Dec 4, 2026, 14:30",
    );
    expect(formatMoment(afternoon, "de", { date: "long", time: "auto" })).toBe(
      "4. Dezember 2026, 14:30",
    );
    const many = momentFormatter("en", { date: "mdy", time: "24h" });
    expect([morning, afternoon].map(many)).toEqual(["12/04/2026, 08:05", "12/04/2026, 14:30"]);
  });

  it("keep the weekday of long moments in words; only their time follows the choice", () => {
    expect(formatMomentLong(afternoon, "de", "auto")).toBe(
      new Intl.DateTimeFormat("de", { dateStyle: "full", timeStyle: "short" }).format(afternoon),
    );
    expect(formatMomentLong(afternoon, "de", "12h")).toMatch(
      /^Freitag, 4\. Dezember 2026, 2:30\sPM$/,
    );
  });
});

describe("date and time format of this device (SET-12)", () => {
  it("writes as the language does until a format is chosen, and keeps the choice", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    expect(dateFormatsNow()).toEqual({ date: "auto", time: "auto" });
    expect(formatDay(day, "de")).toBe("04.12.2026");

    setDateFormat("ymd");
    setTimeFormat("12h");
    expect(storage.values.get("ui.dateFormat")).toBe("ymd");
    expect(storage.values.get("ui.timeFormat")).toBe("12h");
    expect(formatDay(day, "de")).toBe("2026-12-04");
    expect(formatMoment(afternoon, "de")).toMatch(/^2026-12-04, 2:30\sPM$/);

    // A new start reads the choice back.
    resetDateFormats();
    expect(dateFormatsNow()).toEqual({ date: "ymd", time: "12h" });
  });

  it("ignores what is no choice, also from an edited storage", () => {
    const storage = memoryStorage({ "ui.dateFormat": "yyyy-mm-dd", "ui.timeFormat": "13h" });
    vi.stubGlobal("localStorage", storage);
    expect(dateFormatsNow()).toEqual({ date: "auto", time: "auto" });
    setDateFormat("bogus" as DateFormat);
    setTimeFormat("auto" as TimeFormat);
    expect(storage.writes).toEqual([]);
    expect(dateFormatsNow()).toEqual({ date: "auto", time: "auto" });
  });

  it("works without a storage, for this session", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(dateFormatsNow()).toEqual({ date: "auto", time: "auto" });
    setDateFormat("dmy-slash");
    expect(formatDay(day, "en")).toBe("04/12/2026");
  });
});
