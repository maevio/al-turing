import { afterEach, describe, expect, it, vi } from "vitest";
import {
  daysIntoWeek,
  isoWeekOrder,
  resetWeekStart,
  setWeekStart,
  weekStartNow,
} from "./weekStart";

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

describe("first day of the week on this device (D-134, SET-12)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetWeekStart();
  });

  it("begins on Monday until Sunday is chosen, and keeps the choice", () => {
    const storage = memoryStorage();
    vi.stubGlobal("localStorage", storage);
    expect(weekStartNow()).toBe("monday");
    setWeekStart("sunday");
    expect(storage.values.get("ui.weekStart")).toBe("sunday");
    resetWeekStart();
    expect(weekStartNow()).toBe("sunday");
  });

  it("ignores what is no choice, also from an edited storage", () => {
    const storage = memoryStorage({ "ui.weekStart": "friday" });
    vi.stubGlobal("localStorage", storage);
    expect(weekStartNow()).toBe("monday");
    setWeekStart("saturday" as never);
    setWeekStart("monday");
    expect(storage.writes).toEqual([]);
  });

  it("keeps working without a storage", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(weekStartNow()).toBe("monday");
    expect(() => setWeekStart("sunday")).not.toThrow();
    expect(weekStartNow()).toBe("sunday");
  });

  it("counts the days from the first day of the week", () => {
    // 29 November 2026 is a Sunday, the days after it Monday to Saturday.
    const week = Array.from({ length: 7 }, (_, at) => new Date(2026, 10, 29 + at));
    expect(week.map((day) => daysIntoWeek(day, "monday"))).toEqual([6, 0, 1, 2, 3, 4, 5]);
    expect(week.map((day) => daysIntoWeek(day, "sunday"))).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("lists the days of a week from its first day", () => {
    expect(isoWeekOrder("monday")).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(isoWeekOrder("sunday")).toEqual([7, 1, 2, 3, 4, 5, 6]);
  });
});
