import { describe, expect, it } from "vitest";
import { CHECKLIST, LINK_MARK, type MarkerPlace } from "../../core/ipc";
import { findMarked, parseMarkerQuery, tagOf } from "./markerSearch";

const MARKERS = [
  { id: CHECKLIST, name: "Aufgaben (Checklisten)" },
  { id: "todo", name: "Aufgabe" },
  { id: "important", name: "Wichtig" },
  { id: "m1", name: "Später lesen" },
];

const place = (blockId: string, markerId: string, context: string): MarkerPlace => ({
  pageId: "p1",
  title: "Plan",
  path: [],
  blockId,
  markerId,
  doneAt: null,
  context,
  editedAt: null,
});

describe("search by marker (M14-7, SR-10)", () => {
  it("writes names as tags", () => {
    expect(tagOf("Später lesen")).toBe("spater-lesen");
  });

  it("reads #names, by the start of the name, and keeps unknown hashtags as text", () => {
    const query = parseMarkerQuery("#wichtig Angebot", MARKERS);
    expect([...(query?.markerIds ?? [])]).toEqual(["important"]);
    expect(query?.words).toEqual(["angebot"]);
    expect([...(parseMarkerQuery("#aufgabe", MARKERS)?.markerIds ?? [])]).toEqual([
      CHECKLIST,
      "todo",
    ]);
    expect([...(parseMarkerQuery("#später-l", MARKERS)?.markerIds ?? [])]).toEqual(["m1"]);
    expect(parseMarkerQuery("#urlaub Strand", MARKERS)).toBeNull();
    expect(parseMarkerQuery("Angebot", MARKERS)).toBeNull();
  });

  it("finds the marked paragraphs holding all words, once each, with page titles in the text", () => {
    const places = [
      place("b1", "important", "Angebot prüfen"),
      place("b1", "todo", "Angebot prüfen"),
      place("b2", "important", `Siehe ${LINK_MARK}p9${LINK_MARK}`),
      place("b3", "todo", "Rechnung"),
    ];
    const query = parseMarkerQuery("#wichtig #aufgabe prufen", MARKERS);
    if (!query) throw new Error("no marker query");
    const hits = findMarked(places, query, (id) => (id === "p9" ? "Garten" : ""));
    expect(hits.map((hit) => [hit.place.blockId, hit.text, hit.marks])).toEqual([
      ["b1", "Angebot prüfen", [[8, 14]]],
    ]);
    const all = parseMarkerQuery("#wichtig", MARKERS);
    if (!all) throw new Error("no marker query");
    expect(findMarked(places, all, () => "Garten").map((hit) => hit.text)).toEqual([
      "Angebot prüfen",
      "Siehe Garten",
    ]);
  });
});
