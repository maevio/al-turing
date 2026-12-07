import { describe, expect, it } from "vitest";
import { searchPieces } from "./searchInput";

describe("search input (SR-06)", () => {
  it("reads words, phrases, what to leave out and what counts in the title", () => {
    expect(searchPieces('tomaten -bohnen TITEL:"neue Pläne" -title:alt')).toEqual([
      { text: "tomaten", phrase: false, excluded: false, titleOnly: false },
      { text: "bohnen", phrase: false, excluded: true, titleOnly: false },
      { text: "neue Pläne", phrase: true, excluded: false, titleOnly: true },
      { text: "alt", phrase: false, excluded: true, titleOnly: true },
    ]);
  });

  it("keeps signs without anything after them, and dashes inside words, as text; knows typographic quotes", () => {
    expect(searchPieces("- titel: E-Mail *")).toEqual([
      { text: "titel:", phrase: false, excluded: false, titleOnly: false },
      { text: "E-Mail", phrase: false, excluded: false, titleOnly: false },
    ]);
    expect(searchPieces("„alte Sorte“ “grüne Bohne” -„gelb")).toEqual([
      { text: "alte Sorte", phrase: true, excluded: false, titleOnly: false },
      { text: "grüne Bohne", phrase: true, excluded: false, titleOnly: false },
      { text: "gelb", phrase: true, excluded: true, titleOnly: false },
    ]);
    expect(searchPieces('"offen')).toEqual([
      { text: "offen", phrase: true, excluded: false, titleOnly: false },
    ]);
  });
});
