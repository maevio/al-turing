import { describe, expect, it } from "vitest";
import { timeLimit } from "../../test/timing";
import { fold, foldWithPositions } from "./fold";
import { prepare, rank, type SwitcherPage } from "./switcherRanking";

const page = (id: string, title: string): SwitcherPage => ({ id, title, path: [] });

const pages = prepare([
  page("1", "Kühlschrank reparieren"),
  page("2", "Projektplan"),
  page("3", "Plan B"),
  page("4", "Alter Plan für den Garten"),
  page("5", "Rezepte Küche"),
  page("6", "Straßenfest"),
]);

const ids = (query: string) => rank(pages, query).map((hit) => hit.page.id);

describe("fold", () => {
  it("joins umlaut spellings and keeps original positions", () => {
    expect(fold("Kühlschrank")).toBe("kuhlschrank");
    expect(fold("Kuehlschrank")).toBe("kuhlschrank");
    expect(fold("Straße")).toBe("strasse");
    const { positions } = foldWithPositions("Straße");
    expect(positions.slice(4, 6)).toEqual([4, 4]);
  });

  it("keeps a position for every UTF-16 unit, also behind an emoji", () => {
    const original = "🍀 Größe";
    const { text, positions } = foldWithPositions(original);
    expect(positions).toHaveLength(text.length);
    expect(original.slice(positions[text.indexOf("grosse")])).toBe("Größe");
  });
});

describe("quick switcher ranking", () => {
  it("prefers exact, then title start, then word start, then contained, then letters in order", () => {
    expect(ids("plan")).toEqual(["3", "4", "2"]);
    expect(ids("plan b")).toEqual(["3"]);
    expect(ids("kschr")).toEqual(["1"]);
    expect(ids("kuehl")).toEqual(["1"]);
    expect(ids("strasse")).toEqual(["6"]);
    expect(ids("xyz")).toEqual([]);
    expect(ids("  ")).toEqual([]);
  });

  it("marks the matched characters in the original title", () => {
    const [hit] = rank(pages, "kuehl");
    expect(hit?.marks).toEqual([[0, 4]]);
    const [strasse] = rank(pages, "strasse");
    expect(strasse?.marks).toEqual([[0, 6]]);
    const [garden] = rank(prepare([page("7", "🍀 Garten")]), "garten");
    expect(garden?.marks).toEqual([[3, 9]]);
  });

  it("answers within 50 ms for 20,000 pages (PF-02)", () => {
    const many = prepare(
      Array.from({ length: 20_000 }, (_, index) =>
        page(String(index), `Seite ${index} Notiz Projekt`),
      ),
    );
    const started = performance.now();
    for (const query of ["s", "se", "sei", "seite 19", "proj", "nzp"]) rank(many, query);
    const perQuery = (performance.now() - started) / 6;
    expect(perQuery).toBeLessThan(timeLimit(50));
  });
});
