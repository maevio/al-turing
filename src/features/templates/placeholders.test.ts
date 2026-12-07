import { describe, expect, it } from "vitest";
import { fillPlaceholders, isoWeek } from "./placeholders";

// Sunday, 15 November 2026, 14:30 local time.
const now = new Date(2026, 10, 15, 14, 30);

describe("placeholders (TPL-03)", () => {
  it("fills German and English names in the interface's language", () => {
    const de = fillPlaceholders(now, "de");
    expect(de("Besprechung {{datum}}")).toBe("Besprechung 15.11.2026");
    expect(de("{{Wochentag}}, {{date}} um {{uhrzeit}}")).toBe("Sonntag, 15.11.2026 um 14:30");
    expect(de("KW {{woche}} / {{JAHR}}")).toBe("KW 46 / 2026");

    const en = fillPlaceholders(now, "en");
    expect(en("Meeting {{date}}")).toBe("Meeting Nov 15, 2026");
    expect(en("{{weekday}} at {{time}}")).toMatch(/^Sunday at 2:30\sPM$/);
    expect(en("Week {{ week }} of {{year}}")).toBe("Week 46 of 2026");
  });

  it("writes date and time in the formats of this device (SET-12)", () => {
    const de = fillPlaceholders(now, "de", { date: "ymd", time: "12h" });
    expect(de("{{datum}} um {{uhrzeit}}")).toMatch(/^2026-11-15 um 2:30\sPM$/);
    const en = fillPlaceholders(now, "en", { date: "dmy", time: "24h" });
    expect(en("{{weekday}}, {{date}} at {{time}}")).toBe("Sunday, 15.11.2026 at 14:30");
  });

  it("leaves unknown placeholders and other braces alone", () => {
    const fill = fillPlaceholders(now, "de");
    expect(fill("{{name}} und {{ datum }} und {datum} und {{}}")).toBe(
      "{{name}} und 15.11.2026 und {datum} und {{}}",
    );
    expect(fill("ohne Platzhalter")).toBe("ohne Platzhalter");
  });

  it("counts calendar weeks after ISO 8601 across the turn of the year", () => {
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1); // a Thursday
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53); // a Friday: still the last week of 2026
    expect(isoWeek(new Date(2025, 11, 29))).toBe(1); // a Monday: week 1 of 2026
    expect(isoWeek(new Date(2026, 11, 31))).toBe(53);
    expect(isoWeek(new Date(2024, 11, 30))).toBe(1);
  });
});
