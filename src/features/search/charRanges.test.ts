import { describe, expect, it } from "vitest";
import { searchWords, toCharRanges, toUtf16Ranges } from "./charRanges";

describe("hit ranges", () => {
  it("are the same without characters outside the basic plane", () => {
    expect(toUtf16Ranges("Neuer Kühlschrank", [[6, 17]])).toEqual([[6, 17]]);
  });

  it("shift behind an emoji", () => {
    const text = "🍀 Garten";
    expect(toUtf16Ranges(text, [[2, 8]])).toEqual([[3, 9]]);
    expect(text.slice(3, 9)).toBe("Garten");
    expect(toCharRanges(text, [[3, 9]])).toEqual([[2, 8]]);
  });

  it("stay inside the text when the range is too long", () => {
    expect(toUtf16Ranges("ab", [[1, 9]])).toEqual([[1, 2]]);
  });
});

describe("search words", () => {
  it("drops quotes and operators, and what is left out (SR-06)", () => {
    expect(searchWords('"verteilte Datenbank" -alt *')).toEqual(["verteilte", "Datenbank"]);
    expect(searchWords('titel:Plan -"alte Sorte" E-Mail')).toEqual(["Plan", "E", "Mail"]);
    expect(searchWords("- titel:")).toEqual(["titel"]);
    expect(searchWords("   ")).toEqual([]);
  });
});
