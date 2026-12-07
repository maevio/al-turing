import { describe, expect, it } from "vitest";
import type { DateFormats } from "../ui/dateFormat";
import { editedWhen, monthDots } from "./homeParts";

const AUTO: DateFormats = { date: "auto", time: "24h" };
const now = new Date(2026, 11, 7, 15, 30);
const when = (at: Date, formats: DateFormats = AUTO) =>
  editedWhen(at.getTime(), now, "de", formats, "Gestern");

describe("editedWhen", () => {
  it("writes the time for today, in the chosen form", () => {
    expect(when(new Date(2026, 11, 7, 9, 5))).toBe("09:05");
    expect(editedWhen(new Date(2026, 11, 7, 9, 5).getTime(), now, "en", AUTO, "Yesterday")).toBe(
      "09:05",
    );
    expect(when(new Date(2026, 11, 7, 0, 0), { date: "auto", time: "12h" })).toMatch(/^12:00/);
  });

  it("says yesterday for the day before, also just before midnight", () => {
    expect(when(new Date(2026, 11, 6, 23, 59))).toBe("Gestern");
    expect(when(new Date(2026, 11, 6, 0, 1))).toBe("Gestern");
  });

  it("names the weekday within the week", () => {
    expect(when(new Date(2026, 11, 3, 12, 0))).toBe("Donnerstag");
    expect(when(new Date(2026, 11, 1, 8, 0))).toBe("Dienstag");
  });

  it("writes the day for older changes, with the year only when it is another", () => {
    expect(when(new Date(2026, 10, 30, 12, 0))).toBe("30. Nov.");
    expect(when(new Date(2025, 11, 7, 12, 0))).toBe("7. Dez. 2025");
    expect(when(new Date(2026, 10, 20, 12, 0), { date: "dmy", time: "24h" })).toBe("20.11.2026");
  });

  it("writes a moment after today as its day, never as a time", () => {
    expect(when(new Date(2026, 11, 9, 10, 0))).toBe("9. Dez.");
  });

  it("counts days across a change of the clock", () => {
    // Where the clocks go forward on 29 March 2026, that day has only 23 hours.
    const nextMorning = new Date(2026, 2, 30, 1, 0);
    expect(
      editedWhen(new Date(2026, 2, 29, 23, 0).getTime(), nextMorning, "de", AUTO, "Gestern"),
    ).toBe("Gestern");
  });
});

describe("monthDots", () => {
  it("starts the first row on the chosen first day of the week", () => {
    // 1 December 2026 is a Tuesday.
    const monday = monthDots(new Date(2026, 11, 7), "monday");
    expect(monday.cells.slice(0, 3)).toEqual([0, 1, 2]);
    expect(monday.cells.at(-1)).toBe(31);
    expect(monday.cells).toHaveLength(32);
    expect(monday.today).toBe(7);
    expect(monthDots(new Date(2026, 11, 7), "sunday").cells.slice(0, 3)).toEqual([-1, 0, 1]);
  });

  it("knows the length of every month", () => {
    expect(monthDots(new Date(2028, 1, 10), "monday").cells.at(-1)).toBe(29);
    expect(monthDots(new Date(2027, 1, 10), "monday").cells.at(-1)).toBe(28);
    // 1 February 2027 is a Monday: no empty cell before it.
    expect(monthDots(new Date(2027, 1, 10), "monday").cells[0]).toBe(1);
  });
});
