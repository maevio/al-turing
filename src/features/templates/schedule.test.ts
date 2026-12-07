import { describe, expect, it } from "vitest";
import type { Schedule } from "../workspace/schedules";
import { addDays, dueDays, MAX_CATCH_UP, matches, nextDay, scheduleMark } from "./schedule";

const schedule = (change: Partial<Schedule>): Schedule => ({
  templateId: "t",
  repeat: "day",
  weekdays: [],
  monthDay: 1,
  target: { kind: "page", parentId: null },
  from: "2026-11-01",
  lastDone: null,
  ...change,
});

describe("schedule days (TPL-04)", () => {
  it("adds days across months, years and the change to winter time", () => {
    expect(addDays("2026-10-24", 1)).toBe("2026-10-25");
    expect(addDays("2026-10-25", 1)).toBe("2026-10-26");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });

  it("matches days of the week (ISO, Monday = 1) and days of the month", () => {
    // 16 November 2026 is a Monday, 22 November a Sunday.
    const week = { repeat: "week" as const, weekdays: [1, 7], monthDay: 1 };
    expect(matches(week, "2026-11-16")).toBe(true);
    expect(matches(week, "2026-11-17")).toBe(false);
    expect(matches(week, "2026-11-22")).toBe(true);
    const month = { repeat: "month" as const, weekdays: [], monthDay: 31 };
    expect(matches(month, "2026-11-30")).toBe(true);
    expect(matches(month, "2026-11-29")).toBe(false);
    expect(matches(month, "2026-12-31")).toBe(true);
    expect(matches(month, "2028-02-29")).toBe(true);
    expect(matches(month, "2027-02-28")).toBe(true);
  });

  it("is due from its first day on, and again only after the last day handled", () => {
    expect(dueDays(schedule({ from: "2026-11-15" }), "2026-11-15").days).toEqual(["2026-11-15"]);
    expect(dueDays(schedule({ from: "2026-11-16" }), "2026-11-15").days).toEqual([]);
    expect(dueDays(schedule({ lastDone: "2026-11-15" }), "2026-11-15").days).toEqual([]);
    // A clock set back never makes days again.
    expect(dueDays(schedule({ lastDone: "2026-11-20" }), "2026-11-15").days).toEqual([]);
  });

  it("makes up missed days, oldest first", () => {
    const weekly = schedule({ repeat: "week", weekdays: [1], lastDone: "2026-11-02" });
    expect(dueDays(weekly, "2026-11-25")).toEqual({
      days: ["2026-11-09", "2026-11-16", "2026-11-23"],
      skipped: false,
    });
  });

  it("makes up at most MAX_CATCH_UP days, the newest, and says that older ones were left out", () => {
    const { days, skipped } = dueDays(schedule({ lastDone: "2026-01-01" }), "2026-11-15");
    expect(days).toHaveLength(MAX_CATCH_UP);
    expect(days.at(-1)).toBe("2026-11-15");
    expect(days[0]).toBe(addDays("2026-11-15", -(MAX_CATCH_UP - 1)));
    expect(skipped).toBe(true);
    // Years without the app: only the last stretch is looked at.
    const old = dueDays(
      schedule({ repeat: "month", monthDay: 1, lastDone: "2001-01-01" }),
      "2026-11-15",
    );
    expect(old.days.at(-1)).toBe("2026-11-01");
    expect(old.skipped).toBe(true);
  });

  it("names the next day, today included unless it was handled", () => {
    const weekly = { repeat: "week" as const, weekdays: [1], monthDay: 1 };
    expect(nextDay({ ...weekly, lastDone: null }, "2026-11-16")).toBe("2026-11-16");
    expect(nextDay({ ...weekly, lastDone: "2026-11-16" }, "2026-11-16")).toBe("2026-11-23");
    expect(nextDay({ ...weekly, weekdays: [], lastDone: null }, "2026-11-16")).toBeNull();
  });

  it("marks a page with template and day", () => {
    expect(scheduleMark("t-1", "2026-11-15")).toBe("t-1/2026-11-15");
  });
});
