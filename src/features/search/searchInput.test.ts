import { describe, expect, it } from "vitest";
import { searchPieces, splitTags } from "./searchInput";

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

  it("takes the tag: pieces out and leaves the rest as typed (D-144)", () => {
    expect(splitTags('plan TAG:Urlaub -tag:"Projekt Alpha" titel:neu')).toEqual({
      text: "plan   titel:neu",
      tags: [
        { name: "Urlaub", excluded: false, growing: false },
        { name: "Projekt Alpha", excluded: true, growing: false },
      ],
    });
    // A tag typed last grows like the last word; one to leave out or in quotes does not.
    expect(splitTags("plan tag:Pro").tags).toEqual([
      { name: "Pro", excluded: false, growing: true },
    ]);
    expect(splitTags("tag:Pro ").tags[0]?.growing).toBe(false);
    expect(splitTags("-tag:Pro").tags[0]?.growing).toBe(false);
    expect(splitTags('tag:"Pro').tags).toEqual([{ name: "Pro", excluded: false, growing: false }]);
  });

  it("keeps tag: as text inside a phrase and without a name", () => {
    expect(splitTags('"mit tag:x drin" titel:"a tag:b"')).toEqual({
      text: '"mit tag:x drin" titel:"a tag:b"',
      tags: [],
    });
    expect(splitTags("tag: -tag:")).toEqual({ text: "tag: -tag:", tags: [] });
  });
});
