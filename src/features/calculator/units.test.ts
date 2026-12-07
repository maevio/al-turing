import { describe, expect, it } from "vitest";
import { convert, RATE_UNITS, SIZE_UNITS, splitDuration, transferSeconds, unitOf } from "./units";

const size = (symbol: string) => {
  const unit = unitOf(SIZE_UNITS, symbol);
  if (!unit) throw new Error(symbol);
  return unit;
};

describe("data units", () => {
  it("converts between decimal and binary prefixes, bits and bytes", () => {
    expect(convert(1, size("KiB"), size("B"))).toBe(1024);
    expect(convert(1, size("GB"), size("MB"))).toBe(1000);
    expect(convert(1, size("B"), size("bit"))).toBe(8);
    expect(convert(1, size("GiB"), size("GB"))).toBeCloseTo(1.073741824);
    // The "500 GB" disk in the system's GiB.
    expect(convert(500, size("GB"), size("GiB"))).toBeCloseTo(465.661, 3);
    expect(convert(100, size("Mbit"), size("MB"))).toBe(12.5);
  });

  it("knows every unit only once", () => {
    for (const units of [SIZE_UNITS, RATE_UNITS]) {
      expect(new Set(units.map((unit) => unit.symbol)).size).toBe(units.length);
    }
    expect(unitOf(SIZE_UNITS, "XB")).toBeNull();
  });

  it("computes transfer times", () => {
    const rate = unitOf(RATE_UNITS, "Mbit/s");
    // 1 GB at 100 Mbit/s: 8000 Mbit / 100 Mbit/s = 80 s.
    expect(transferSeconds(convert(1, size("GB"), size("bit")), 100 * (rate?.bits ?? 0))).toBe(80);
    expect(transferSeconds(1000, 0)).toBeNull();
  });

  it("splits durations into days, hours, minutes and seconds", () => {
    expect(splitDuration(80)).toEqual({ days: 0, hours: 0, minutes: 1, seconds: 20 });
    expect(splitDuration(90061.5)).toEqual({ days: 1, hours: 1, minutes: 1, seconds: 1.5 });
  });
});
