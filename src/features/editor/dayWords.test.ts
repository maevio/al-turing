import { describe, expect, it } from "vitest";
import { dayKey } from "../../ui/dateFormat";
import { dayFromWords, startsLikeDay } from "./dayWords";

// A Wednesday.
const today = new Date(2026, 11, 2, 15, 30);
const key = (text: string, from: Date = today) => {
  const found = dayFromWords(text, from);
  return found ? dayKey(found) : null;
};

describe("days from words (ED-25)", () => {
  it("know today, tomorrow and yesterday in German and English", () => {
    expect(key("heute")).toBe("2026-12-02");
    expect(key("  Morgen ")).toBe("2026-12-03");
    expect(key("übermorgen")).toBe("2026-12-04");
    expect(key("uebermorgen")).toBe("2026-12-04");
    expect(key("gestern")).toBe("2026-12-01");
    expect(key("vorgestern")).toBe("2026-11-30");
    expect(key("today")).toBe("2026-12-02");
    expect(key("Tomorrow")).toBe("2026-12-03");
    expect(key("day after  tomorrow")).toBe("2026-12-04");
    expect(key("yesterday")).toBe("2026-12-01");
  });

  it("take a weekday from today on, the next one after today or the last one before it", () => {
    expect(key("Freitag")).toBe("2026-12-04");
    expect(key("mittwoch")).toBe("2026-12-02");
    expect(key("am Montag")).toBe("2026-12-07");
    expect(key("nächsten Mittwoch")).toBe("2026-12-09");
    expect(key("naechsten freitag")).toBe("2026-12-04");
    expect(key("next friday")).toBe("2026-12-04");
    expect(key("letzten Freitag")).toBe("2026-11-27");
    expect(key("last wednesday")).toBe("2026-11-25");
    expect(key("on sunday")).toBe("2026-12-06");
  });

  it("count days, weeks, months and years from today", () => {
    expect(key("in 3 Tagen")).toBe("2026-12-05");
    expect(key("in einer Woche")).toBe("2026-12-09");
    expect(key("in 2 Wochen")).toBe("2026-12-16");
    expect(key("in 1 Monat")).toBe("2027-01-02");
    expect(key("vor 2 Tagen")).toBe("2026-11-30");
    expect(key("in a week")).toBe("2026-12-09");
    expect(key("3 days ago")).toBe("2026-11-29");
    expect(key("in 2 years")).toBe("2028-12-02");
    // The 31st becomes the last day of a shorter month.
    expect(key("in 1 Monat", new Date(2027, 0, 31))).toBe("2027-02-28");
  });

  it("read dates with and without a year", () => {
    expect(key("24.12.")).toBe("2026-12-24");
    expect(key("24.12.2027")).toBe("2027-12-24");
    expect(key("1.2.27")).toBe("2027-02-01");
    expect(key("2027-03-12")).toBe("2027-03-12");
    expect(key("24. Dezember")).toBe("2026-12-24");
    expect(key("3. März 2027")).toBe("2027-03-03");
    expect(key("24 december 2027")).toBe("2027-12-24");
    expect(key("December 24")).toBe("2026-12-24");
    expect(key("dec 24, 2027")).toBe("2027-12-24");
  });

  it("find no day in anything else", () => {
    for (const text of [
      "",
      "do",
      "mo",
      "fr",
      "freitagabend",
      "morgen früh",
      "in tagen",
      "in 0 Tagen",
      "in 1000 Tagen",
      "30.02.2027",
      "32.1.",
      "2027-13-01",
      "24. Brumaire",
      "übernächsten Freitag",
      "tabelle",
    ]) {
      expect(key(text), text).toBeNull();
    }
  });

  it("tell while typing whether a day may still come of the words", () => {
    for (const text of ["nä", "nächsten", "nächsten Fr", "mo", "he", "24.", "in 3", "dez", "on"]) {
      expect(startsLikeDay(text), text).toBe(true);
    }
    for (const text of ["", "x", "t", "tab", "tabelle", "datei", "bild", "zitat 2"]) {
      expect(startsLikeDay(text), text).toBe(false);
    }
  });
});
